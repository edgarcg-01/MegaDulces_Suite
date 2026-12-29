// OTel: DEBE ir PRIMERO de todo (instrumenta al cargar). Inerte sin
// OTEL_EXPORTER_OTLP_ENDPOINT. Ver apps/api/src/otel.ts (INFRA.2, ADR-043).
import './otel';
// `[OPS.ERR.1]` Sentry (contra GlitchTip): va justo despues de OTel y ANTES que Nest, porque
// instrumenta al cargar. Inerte sin SENTRY_DSN. Estuvo SIN importar de 2026-08 a 2026-12-11:
// el DSN apuntaba a GlitchTip y no llegaba ni un error (2 eventos en su vida, los de la prueba).
// La prueba all-exceptions.filter.spec.ts frena si este import se va o se mueve detras de Nest.
import './instrument';
import * as dotenv from 'dotenv';
dotenv.config();
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

/**
 * Handlers globales de errores no capturados. Sin estos, Node mata el
 * proceso silenciosamente ante el menor `unhandledRejection` (default desde
 * Node 15+), Railway lo marca como "Crashed" y nos quedamos sin pistas.
 * Aquí los logueamos prominentemente y NO terminamos el proceso, para que
 * podamos ver qué los provoca en la próxima ocurrencia.
 *
 * Nota: dejar correr tras `uncaughtException` puede dejar al proceso en
 * estado inconsistente — si vemos que los crashes vuelven con un patrón
 * claro de corrupción, conviene volver a matar el proceso aquí (con un
 * `process.exit(1)`) y aceptar el restart.
 */
const fatalLogger = new Logger('FatalErrors');

process.on('unhandledRejection', (reason: unknown, promise: Promise<unknown>) => {
  fatalLogger.error(
    `Unhandled Promise Rejection — reason: ${
      reason instanceof Error ? reason.stack : JSON.stringify(reason)
    }`,
  );
  fatalLogger.error(`Promise: ${promise}`);
});

process.on('uncaughtException', (err: Error) => {
  fatalLogger.error(`Uncaught Exception: ${err.stack || err.message}`);
});
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { swaggerSoloEnLaRed } from './swagger-solo-en-la-red';
import { NestExpressApplication } from '@nestjs/platform-express';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { join } from 'path';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import compression from 'compression';
import { anotarPeticionPesada } from '@megadulces/platform-core';
import { ScheduleModule } from '@nestjs/schedule';
import { INestApplicationContext } from '@nestjs/common';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient, RedisClientType } from 'redis';
// ⛔ `redis` v6 reparte sus comandos en @redis/bloom|json|search|time-series, y cada uno carga
// internos de `@redis/client` de SU MISMA versión. La imagen instala lo que webpack emite en
// dist/apps/api/package.json (generatePackageJson), y eso sale del grafo de imports: `redis`
// aparece, `@redis/client` no, así que npm lo resolvió por una restricción ^5 de otra
// dependencia. Medido en la imagen de `bdd75266e` (2026-10-30): @redis/client 5.12.1 junto a
// @redis/search 6.3.1 → `Cannot find module '@redis/client/dist/lib/commands/reply-utils'` y la
// API en CrashLoopBackOff. El árbol probado tiene los seis paquetes en 6.3.1.
import '@redis/client';

type IoServerOptions = NonNullable<Parameters<IoAdapter['createIOServer']>[1]>;

/**
 * Adapter custom: (1) sirve socket.io en `/reports/socket.io` (no en
 * `/socket.io` default — el SPA y el reverse-proxy esperan ese path),
 * (2) si REDIS_URL está seteado, conecta a Redis y registra el
 * `@socket.io/redis-adapter` para broadcast cross-instance. Sin REDIS_URL
 * sigue funcionando in-memory (single-instance). Necesario para escalar
 * el API horizontalmente sin que un emit en pod A se pierda en pod B.
 *
 * Los dos namespaces (`/reports` y `/alerts`) comparten el mismo io server
 * → con un solo adapter quedan ambos cubiertos.
 */
class ReportsIoAdapter extends IoAdapter {
  private readonly mainLogger = new Logger('SocketIOAdapter');
  private pub?: RedisClientType;
  private sub?: RedisClientType;

  constructor(app: INestApplicationContext) {
    super(app);
  }

  async connectToRedis(): Promise<void> {
    const url = process.env.REDIS_URL;
    if (!url) {
      this.mainLogger.log('REDIS_URL no seteado → socket.io en modo in-memory (single instance).');
      return;
    }
    try {
      this.pub = createClient({ url });
      this.sub = this.pub.duplicate();
      await Promise.all([this.pub.connect(), this.sub.connect()]);
      this.mainLogger.log(`Conectado a Redis (${url.replace(/\/\/[^@]+@/, '//***@')}) — adapter cross-instance ACTIVO.`);
    } catch (err: any) {
      this.mainLogger.error(`Falló conexión a Redis: ${err.message}. Sigo en modo in-memory.`);
      this.pub = undefined;
      this.sub = undefined;
    }
  }

  // `[DEPS.8]` Nest 12 tipó `createIOServer(port, options?: ServerOptions)` con el ServerOptions
  // COMPLETO de socket.io (serveClient, connectTimeout… obligatorios), así que esparcir opciones
  // parciales da TS2345. En runtime Nest y socket.io reciben parciales (`new Server(srv, Partial<…>)`):
  // el `as` sólo alinea el tipo con eso. El tipo sale de IoAdapter para no depender del socket.io
  // que resuelva este archivo.
  override createIOServer(port: number, options?: Partial<IoServerOptions>): any {
    const server = super.createIOServer(port, {
      ...options,
      path: '/reports/socket.io',
    } as IoServerOptions);
    if (this.pub && this.sub) {
      server.adapter(createAdapter(this.pub, this.sub));
      this.mainLogger.log('Redis adapter wired al io server.');
    }
    return server;
  }
}

/**
 * `[AUTHZ-HARD.0]` Postura de fallo: la autenticación GLOBAL (JwtAuthGuard + RolesGuard) sólo
 * se registra en AppModule cuando ENABLE_MULTITENANT==='true'. Si por config esa var quedara
 * fuera en producción, el API arrancaría **sin autenticar** — sin error, sin log. El runbook de
 * rollback dice literalmente "quitar ENABLE_MULTITENANT", así que el procedimiento de emergencia
 * podía apagar la auth. Acá abortamos el arranque antes de servir una sola request.
 */
function assertAuthWiring(): void {
  const isProd = process.env['NODE_ENV'] === 'production';
  if (isProd && process.env['ENABLE_MULTITENANT'] !== 'true') {
    throw new Error(
      '[AUTHZ-HARD] En producción ENABLE_MULTITENANT debe ser "true": de él dependen los guards ' +
        'globales de autenticación y autorización. Abortando arranque para no servir sin auth.',
    );
  }
}

/**
 * `[REP.0.5]` Postura de fallo del lado del dev: **no arrancar contra PRODUCCIÓN
 * en modo desarrollo**.
 *
 * El caso que esto frena no es hipotético. El `.env` del repo tiene el handle de
 * prod (`FLEET_DB_URL`), tres variables distintas llamadas `DATABASE_URL*` que
 * apuntan a tres bases distintas (GOTCHAS §17), y en agosto la suite de tests
 * corrió con ese `.env` contra prod y dejó 5 cuentas y 2 tenants de prueba en el
 * padrón real. Con 51 `@Cron` que hasta REP.0.3 corrían incondicionalmente, una
 * API de dev apuntada a prod no es "una sesión rara": es una segunda instancia
 * borrando fotos de Cloudinary y consumiendo la cola fiscal.
 *
 * La clasificación la hace la MISMA guarda que usan la suite y el espejo
 * (`libs/platform-core/.../target-guard.js`) — no una copia de los patrones.
 *
 * Sólo aplica fuera de producción: en prod, apuntar a prod es lo correcto.
 */
/**
 * `[REP.0.6]` LA EXCEPCIÓN: desarrollo LEYENDO producción, decidida el 2026-09-25.
 *
 * El equipo trabaja contra los datos de prod **sin escribirlos**: se escribe recién cuando el
 * código llega a producción. Eso convierte a `[REP.0.5]` en un muro que ya no corresponde… pero
 * sólo si las tres razones por las que existe están cerradas de verdad. No se afloja el guardián:
 * se le agrega una excepción que **mide**, y que falla cerrada si algo falta.
 *
 * Las tres condiciones, y cada una es una de las razones escritas arriba:
 *   1. ⛔ La cuenta NO puede escribir — comprobado contra la base (`has_table_privilege`), no por
 *      el nombre del rol. Cierra "escribe en el padrón real". Las cuentas de `[SEG.4]` lo cumplen.
 *   2. ⛔ `DISABLE_CRONS=true` — cierra "duplica los 51 cron".
 *   3. ⛔ Sin credenciales de Cloudinary — cierra "borrando fotos de Cloudinary", que es la que
 *      una base de solo lectura NO detiene: es una llamada a un servicio externo, no un UPDATE.
 *      Es justo el agujero que quedaría si uno se conformara con que la base no deje escribir.
 *
 * ⚠️ `default_transaction_read_only` NO alcanza como prueba: la sesión puede apagarlo con un
 * `SET`. Lo que no se puede apagar es no tener el privilegio, y eso es lo que se pregunta.
 */
async function permitirSoloLecturaContraProd(url: string, nombre: string): Promise<void> {
  const faltan: string[] = [];

  if (process.env['DISABLE_CRONS'] !== 'true') {
    faltan.push('DISABLE_CRONS=true (sin esto arrancan 51 cron contra producción)');
  }
  if (process.env['CLOUDINARY_URL'] || process.env['CLOUDINARY_API_SECRET']) {
    faltan.push(
      'quitar CLOUDINARY_URL / CLOUDINARY_API_SECRET del .env — una base de solo lectura NO ' +
        'impide borrar una foto real, porque eso es una llamada externa, no una escritura en la DB',
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Client } = require('pg');
  const c = new Client({ connectionString: url, connectionTimeoutMillis: 10000 });
  try {
    await c.connect();
    const { rows } = await c.query(
      "select current_user as usuario, " +
        "coalesce(has_table_privilege(current_user,'commercial.orders','INSERT'), true) as escribe, " +
        '(select rolsuper from pg_roles where rolname = current_user) as superusuario',
    );
    if (rows[0].escribe || rows[0].superusuario) {
      faltan.push(
        `usar una cuenta de SOLO LECTURA: \`${rows[0].usuario}\` puede escribir en producción ` +
          '(ops/prod/README.md §2.2 — `dev_ro`)',
      );
    }
  } catch (e) {
    faltan.push(`no se pudo comprobar si la cuenta escribe (${(e as Error).message.slice(0, 80)})`);
  } finally {
    await c.end().catch(() => undefined);
  }

  if (faltan.length) {
    throw new Error(
      `[REP.0.6] ${nombre} apunta a PRODUCCIÓN y NODE_ENV no es "production".\n` +
        'Se permite LEER prod en desarrollo, pero falta cerrar:\n' +
        faltan.map((f) => `  · ${f}`).join('\n') +
        '\nAbortando el arranque.',
    );
  }
}

async function assertNoEsProdEnDev(): Promise<void> {
  if (process.env['NODE_ENV'] === 'production') return;

  // La guarda es CJS a propósito (ver su encabezado: es lo primero que corre
  // cada script que escribe, y ts-node cuesta ~1.4 s por proceso). Se pide por
  // ruta relativa y no por el alias `@megadulces/platform-core`, porque el alias
  // apunta al `index.ts` de la lib y arrastraría medio NestJS a esta función,
  // que corre ANTES de crear la app.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { classify } = require('../../../libs/platform-core/src/lib/provenance/target-guard.js');

  const candidatas = ['DATABASE_URL_NEW_RUNTIME', 'DATABASE_URL_NEW', 'DATABASE_URL'];
  for (const nombre of candidatas) {
    const url = process.env[nombre];
    if (!url) continue;
    const r = classify(url);
    if (r.kind === 'prod') {
      // `[REP.0.6]` Ya no es un "no" seco: leer prod en desarrollo está permitido, pero sólo si
      // las tres razones por las que este guardián existe están cerradas. Lo comprueba, no lo
      // supone — y si falta alguna, aborta diciendo cuál.
      // eslint-disable-next-line no-await-in-loop
      await permitirSoloLecturaContraProd(url, nombre);
    }
  }
}

async function bootstrap() {
  assertAuthWiring();
  await assertNoEsProdEnDev();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    // Con LOG_JSON=true, bufferLogs deja que nestjs-pino tome el control (los logs
    // de boot se retienen hasta useLogger). Sin el toggle, comportamiento clásico.
    bufferLogs: process.env.LOG_JSON === 'true',
    // Log level: default PROD-quiet (sin debug/verbose) para no saturar el límite de
    // Railway (500 logs/s → tira mensajes reales) ni la factura de logging. El trace
    // per-request del TenantContextInterceptor y otros debug quedan disponibles con
    // LOG_LEVEL=debug (local/troubleshooting). error/warn/log siempre.
    logger: process.env.LOG_LEVEL === 'debug'
      ? ['error', 'warn', 'log', 'debug', 'verbose']
      : ['error', 'warn', 'log'],
  });

  // INFRA.2: logs JSON estructurados vía pino (feed a Loki). Opt-in por LOG_JSON;
  // default OFF = logger clásico de Nest intacto. app.get(Logger) requiere el
  // LoggerModule de nestjs-pino, que AppModule sólo registra con el mismo toggle.
  if (process.env.LOG_JSON === 'true') {
    const { Logger: PinoLogger } = await import('nestjs-pino');
    app.useLogger(app.get(PinoLogger));
    app.flushLogs();
  }

  // INFRA.2: filtro global que loguea las excepciones >= 500 con stacktrace a
  // nivel error (reemplaza al SentryGlobalFilter removido). Tras el useLogger
  // para que el error salga por pino (stdout Railway + Loki).
  const { HttpAdapterHost } = await import('@nestjs/core');
  const { AllExceptionsFilter } = await import('./all-exceptions.filter');
  app.useGlobalFilters(
    new AllExceptionsFilter(app.get(HttpAdapterHost).httpAdapter),
  );

  // Detrás de nginx (mismo container) y del edge de Railway: confiar en el
  // primer proxy para que `req.ip` use X-Forwarded-For en vez de 127.0.0.1.
  // Sin esto el ThrottlerGuard keyea TODO al loopback (rate-limit = bucket
  // compartido global, inútil) y las IPs de auditoría son las del proxy.
  app.set('trust proxy', 1);

  // Compresión gzip de TODAS las respuestas (JSON de reportes, estático). El JSON de
  // texto baja ~75-85% → recorta egress de Railway directamente. threshold 1KB: no
  // comprime payloads chicos (no vale el CPU). Respeta `x-no-compression` en el request.
  // Va lo más afuera posible (antes de rutas y estático) para envolver todas las salidas.
  app.use(compression({ threshold: 1024 }));

  // [OPS.CD.7] Anota que peticion se come la memoria. Las replicas mueren OOMKilled y las conexiones NO lo
  // explican: medido el 2026-12-29, una replica con 162 conexiones tenia un pico de 530 Mi y otra con 126 llego
  // a 1038 Mi, y la que murio tenia 10. O sea que es un pico de golpe, y hasta hoy no habia forma de saber de
  // cual: Caddy no escribe registro de accesos. Los umbrales se mueven por entorno, sin volver a desplegar.
  app.use(anotarPeticionPesada());

  // Crear carpeta uploads si no existe
  const uploadsPath = join(__dirname, '..', 'uploads');
  app.useStaticAssets(uploadsPath, {
    prefix: '/uploads/',
  });

  // Configuración CORS permisiva para desarrollo y producción (incluye WebSocket)
  app.enableCors({
    origin: '*',
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    allowedHeaders: 'Content-Type, Accept, Authorization, X-Requested-With',
    credentials: true,
    preflightContinue: false,
    optionsSuccessStatus: 204,
  });

  // Body parsers diferenciados:
  // - JSON global: 2mb (suficiente para casi todos los endpoints)
  // - URLEncoded: 2mb
  // - Endpoints de upload (daily-captures multipart): los maneja AnyFilesInterceptor
  //   sin pasar por este middleware, así que el límite del JSON no aplica.
  // - Endpoints con payload grande (base64 photos legacy): override por route si surge necesidad.
  // Comprobación de gasto (GX.7): el comprobante PDF/imagen llega como base64.
  // `[GX.79]` Hasta 20 MB (MAX_ARCHIVO_GASTO_BYTES) → ~27 MB en base64 → 32mb, igual que el
  // `client_max_body_size 32m` de nginx. Parser de mayor límite SOLO para esa ruta,
  // montado antes del global para que gane (express salta el segundo si ya parseó).
  // ⚠️ El candado `limite-archivo-gasto.spec.ts` lee esta línea: si baja, falla.
  app.use('/api/finance/expenses/proofs', json({ limit: '32mb' }));
  // Comprobación de gastos (GX.8): OCR + upload del documento "Gastos" de Kepler (foto/PDF) como base64.
  app.use('/api/finance/expenses/comprobaciones', json({ limit: '16mb' }));
  // Evidencia por foto/PDF (RE.5 recepción, CC cobranza, CC pagos): la remisión/ficha/
  // comprobante llega como base64. Sin esto el global 2mb tira 413 en /ocr, /upload y /attach.
  // Recepción (goods-receipts) admite el PDF COMBINADO (orden+factura+remisión escaneados
  // juntos) hasta 20MB → ~27MB en base64 → 32mb. (nginx client_max_body_size=32m aparte.)
  app.use('/api/finance/goods-receipts', json({ limit: '32mb' }));
  app.use('/api/finance/collections', json({ limit: '16mb' }));
  // `[CC.20]` La ficha de depósito que sube el CLIENTE desde su enlace (pública): foto o PDF en base64, tope 8 MB.
  app.use('/api/finance/deposito', json({ limit: '16mb' }));
  // CBW — captura bancaria por WhatsApp/web: sube la foto del depósito en base64.
  // Era el único módulo de evidencia SIN override → con el global de 2mb tiraba 413
  // (no 504) en cualquier foto de celular. Mismo techo que sus hermanos.
  app.use('/api/finance/bank-captures', json({ limit: '16mb' }));
  app.use('/api/finance/supplier-payments', json({ limit: '16mb' }));
  // `[PGP.213]` El PDF del contrato de un cargo del banco (arrendamiento, crédito, seguro: escaneados de varias hojas) como
  // base64: hasta ~12 MB de archivo. Con el global de 2mb, un contrato escaneado daba 413.
  app.use('/api/finance/charge-contracts', json({ limit: '16mb' }));
  // `[PGP.127]` La cotización del anticipo (PDF o foto, hasta 10 MB → ~14 MB en base64). Sólo la ruta de subida.
  app.use('/api/commercial/supplier-obligations/anticipo/cotizacion', json({ limit: '16mb' }));
  // `[ALC.4]` Alta de clientes: hasta 4 archivos del cliente (constancia, fotos, capturas). La pantalla
  // reduce cada foto a ≤2000 px antes de mandarla; el tope cubre 4 PDF/fotos de ~4 MB en base64. Sólo la ruta de lectura.
  app.use('/api/commercial/customer-onboarding/documentos', json({ limit: '24mb' }));
  // MS — Mesa de Servicio: capturas de pantalla/PDF como base64 en la solicitud y en cada comentario.
  app.use('/api/service-desk', json({ limit: '32mb' }));
  // `[RH.2.2]` Expediente de reclutamiento: un documento (foto de celular o PDF escaneado) hasta 10 MB
  // → ~14 MB en base64. Sólo la ruta de subida.
  app.use('/api/hr/talent/candidates/:id/documents', json({ limit: '16mb' }));
  // `[RH.2.4]` La postulación pública trae el CV (hasta 10 MB) en base64. Sólo esa ruta.
  app.use('/api/hr/talent/public/applications', json({ limit: '16mb' }));
  // `[RH.2.4]` El CV por liga: un PDF o dos fotos de hasta 10 MB → ~27 MB en base64 → 32mb, como la captura de gastos.
  app.use('/api/hr/talent/public/links', json({ limit: '32mb' }));
  // `[RH.15.5]` La hoja de la semana firmada: foto o PDF de hasta 10 MB
  // → ~14 MB en base64. Con el global de 2mb, una foto de celular daba 413. (El trazo del celular de RH.15.11 pesa
  // decenas de KB y cabe en el global.)
  app.use('/api/hr/attendance/signoffs', json({ limit: '16mb' }));
  // Conciliación bancaria (CB.2.1): el workbook Excel llega como base64 (~2-5MB).
  app.use('/api/finance/bank/import', json({ limit: '25mb' }));
  // WhatsApp (F.1): el webhook de Meta necesita el body CRUDO para validar la
  // firma HMAC (X-Hub-Signature-256). `verify` guarda el buffer en req.rawBody
  // antes de que se parsee el JSON. Montado antes del global para que gane.
  app.use(
    '/api/webhooks/whatsapp',
    json({
      limit: '1mb',
      verify: (req: any, _res, buf: Buffer) => {
        if (buf?.length) req.rawBody = buf;
      },
    }),
  );
  app.use(json({ limit: '2mb' }));
  app.use(urlencoded({ extended: true, limit: '2mb' }));

  // Helmet: headers HTTP de seguridad (X-Frame-Options, X-Content-Type-Options,
  // Strict-Transport-Security, X-XSS-Protection, etc.). contentSecurityPolicy
  // deshabilitado por ahora porque rompe Swagger UI; activar después con
  // policy específico que permita Swagger.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false, // para que Swagger UI cargue
    }),
  );

  const apiPrefix = process.env.API_PREFIX || 'api';
  app.setGlobalPrefix(apiPrefix, {
    exclude: ['/reports/socket.io/'],
  });

  const config = new DocumentBuilder()
    .setTitle('Trade Marketing API')
    .setDescription('API RESTful para operaciones de Trade Marketing en campo')
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  // `[OPS.SEC.1]` Swagger no contesta a internet (lo que llega por el tunel de Cloudflare), si a la red.
  app.use(swaggerSoloEnLaRed(apiPrefix));
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup(`${apiPrefix}/docs`, app, document);

  // WebSocket adapter custom — sirve socket.io en `/reports/socket.io` y
  // si REDIS_URL está disponible, conecta el redis-adapter para multi-instance.
  const ioAdapter = new ReportsIoAdapter(app);
  await ioAdapter.connectToRedis();
  app.useWebSocketAdapter(ioAdapter);

  // Habilita lifecycle hooks (onModuleDestroy, onApplicationShutdown).
  // Sin esto los `setInterval` y `setTimeout` de servicios no se limpian
  // al recibir SIGTERM/SIGINT en producción.
  app.enableShutdownHooks();

  // NestJS bindea a API_PORT (interno, fijo) → 127.0.0.1 SOLAMENTE.
  // Nginx (mismo container) le hace proxy desde $PORT (público de Railway).
  // No exponemos NestJS al edge porque:
  //   1. Si Railway por error routea al puerto del API, se exponen las JSON
  //      raw responses (incluyendo el "Cannot GET /" 404 que aterró al user).
  //   2. nginx ya impone headers de seguridad + sirve el SPA estático.
  //   3. WS pasa por el proxy de nginx (location /reports/socket.io/) que
  //      maneja el upgrade correctamente.
  //
  // NO usar fallback a process.env.PORT (Railway lo asigna al edge). Si
  // alguien lo configura como API_PORT por accidente, choca con nginx.
  const port = Number(process.env.API_PORT) || 3334;
  await app.listen(port, '127.0.0.1');
  console.log(`Application running on 127.0.0.1:${port}`);
  console.log(`WebSocket gateway available at /reports namespace`);
  // `[REP.0.3]` — se DICE en voz alta. Un interruptor que apaga 51 cron y no
  // deja rastro en el log es una trampa en las dos direcciones: nadie se entera
  // de que los apagó, y nadie se entera de que se olvidó de apagarlos.
  console.log(
    process.env.DISABLE_CRONS === 'true'
      // [NORM.0] 48 → 51. El número lo verifica `check-schema-conventions.js` contra el código,
      // porque un conteo escrito en prosa no avisa cuando deja de ser cierto: éste decía 48 con
      // 51 reales, y el mismo dato estaba mal en otros 8 lugares del repo con TRES cifras
      // distintas (48, 52, 53).
      ? 'DISABLE_CRONS=true → ScheduleModule NO registrado: los 51 @Cron están inertes en este proceso.'
      : 'Cron in-process ACTIVOS (51 @Cron). Para apagarlos en dev: DISABLE_CRONS=true.',
  );
}

/**
 * Worker-tier (INFRA.3, ADR-043). Mismo binario, distinto modo: con WORKER=true
 * arrancamos un contexto SIN servidor HTTP/WS (createApplicationContext). Los
 * `@Cron` de ScheduleModule siguen disparando en el contexto, y QueueService
 * registra sus consumidores (isWorker()=true). Así el trabajo pesado
 * (crons/IA/refresh) sale del proceso web → deja de competir por RAM con el
 * tráfico HTTP (causa del OOM) y el API se puede escalar horizontal sin duplicar
 * los crons. Deploy: 2º servicio Railway con el mismo Dockerfile + WORKER=true.
 */
async function bootstrapWorker(): Promise<void> {
  const { NestFactory } = await import('@nestjs/core');
  const logger = new Logger('Worker');
  const app = await NestFactory.createApplicationContext(AppModule, {
    bufferLogs: process.env.LOG_JSON === 'true',
    logger:
      process.env.LOG_LEVEL === 'debug'
        ? ['error', 'warn', 'log', 'debug', 'verbose']
        : ['error', 'warn', 'log'],
  });
  if (process.env.LOG_JSON === 'true') {
    const { Logger: PinoLogger } = await import('nestjs-pino');
    app.useLogger(app.get(PinoLogger));
    app.flushLogs();
  }
  app.enableShutdownHooks();
  // `[REP.0.3]` puso una línea que DICE si los cron quedaron apagados, con el motivo
  // exacto: "un interruptor que apaga 51 cron y no deja rastro en el log es una trampa
  // en las dos direcciones". Pero la puso en el arranque HTTP — o sea en el proceso que,
  // desde ADR-043, es justamente el que NO los corre. El worker, que es donde los cron
  // viven de verdad, afirmaba "crons + cola pg-boss activos" SIEMPRE, fuera cierto o no.
  // Medido el 2026-09-22: con `DISABLE_CRONS=true` el worker imprimía esa frase igual.
  // El interruptor existe (`app.module.ts`: sin ScheduleModule los 51 @Cron quedan
  // inertes) — lo que faltaba era que el proceso lo dijera. Ahora el renglón LEE la
  // variable en vez de afirmar de memoria.
  const cronsInertes = process.env.DISABLE_CRONS === 'true';
  logger.log(
    cronsInertes
      ? 'Worker-tier arriba (sin HTTP/WS): cola pg-boss activa. ⛔ DISABLE_CRONS=true → ScheduleModule NO registrado: los 51 @Cron están INERTES en este proceso. Si el API también los tiene apagados, NO corre ningún cron.'
      : 'Worker-tier arriba (sin HTTP/WS): crons + cola pg-boss activos.',
  );
}

if (process.env.WORKER === 'true') {
  bootstrapWorker().catch(console.error);
} else {
  bootstrap().catch(console.error);
}
