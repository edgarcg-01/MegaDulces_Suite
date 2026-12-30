// @megadulces/platform-core — barrel público.
// Infra compartida por todos los dominios. Es infra leaf: no depende de
// ningún dominio. Los dominios importan SIEMPRE desde aquí (nunca deep import).

// ── database ──
export * from './lib/database/database.module';
export * from './lib/database/new-database.module';
export * from './lib/database/tenant-knex.service';
export * from './lib/database/vector-database.module';
export * from './lib/database/neo4j.module';
// ⛔ RETIRADO 2026-09-28 [VSO.12]: `kepler-database.module` (`KNEX_KEPLER_RO`) — provider
// global sin un solo consumidor, cuyo único efecto observable era una advertencia falsa
// sobre el Sell-Out en cada arranque. Ver el comentario en `apps/api/src/app.module.ts`.
export * from './lib/database/pg-listen.service';
export * from './lib/database/mirada-al-aviso';

// ── queue (worker-tier, pg-boss) ──
export * from './lib/queue/queue.module';
export * from './lib/queue/queue.service';
export * from './lib/queue/scheduler-owner';
export * from './lib/queue/cron-single-flight';

// ── tenant ──
export * from './lib/tenant/tenant.module';
export * from './lib/tenant/tenant-context.service';
export * from './lib/tenant/tenant-context.interceptor';
export * from './lib/tenant/legacy-tx.als';
export * from './lib/tenant/require-tenant';

// ── cache (tenant-aware) ──
export * from './lib/cache/tenant-cache.service';
export * from './lib/cache/tenant-cache.module';

// ── ability / permisos ──
export * from './lib/ability/ability.module';
export * from './lib/ability/permiso-efectivo';
export * from './lib/ability/platform-admin';
export * from './lib/ability/data-scope';
export * from './lib/ability/permissions-cache.service';
// [ID.29] Al token sólo viajan las claves concedidas: los `false` no cargan
// información en ningún nivel y son el 96% del header en el peor rol.
export * from './lib/ability/granted-permissions';
export * from './lib/ability/permiso-efectivo';

// ── auth ──
export * from './lib/auth/jwt-auth.guard';
export * from './lib/auth/public.decorator';
export * from './lib/auth/jwt-secret';
export * from './lib/auth/token-ttl';
// `[ID.37]` LA regla de login, una sola para las dos puertas (`/auth/login` y
// `/auth-mt/login`). Vive en libs porque copiada en dos servicios se desincronizó.
export * from './lib/auth/login-core';

// ── guards ──
export * from './lib/guards/require-auth.guard';
export * from './lib/guards/roles.guard';
export * from './lib/guards/limitador-de-peticiones.guard';
export * from './lib/observability/peticion-pesada.middleware';

// ── decorators ──
export * from './lib/decorators/permissions.decorator';
export * from './lib/decorators/req-user.decorator';
export * from './lib/decorators/skip-tenant-tx.decorator';
export * from './lib/decorators/limites-de-peticiones';
// roles.decorator.ts deprecado (sin exports) — no se re-exporta.

// ── ai ──
export * from './lib/ai/anthropic.service';
export * from './lib/ai/speech-to-text.service';
// [RH.3.3.3] El Chromium compartido para PDFs (subió desde libs/finance/shared; puppeteer se carga al primer PDF).
export * from './lib/pdf/chromium-pdf';
export * from './lib/ai/embeddings.service';
export * from './lib/ai/llm-extractor.service';
export * from './lib/ai/ocr-readings.service';
export * from './lib/ai-product-matcher/ai-product-matcher.module';
export * from './lib/ai-product-matcher/ai-product-matcher.service';
// [DP.2.1] Definiciones de negocio: la regla que falta se pregunta en el sistema (Fase DP).
export * from './lib/definitions/business-definitions.module';
export * from './lib/definitions/business-definitions.service';
// [MDT.2] Motor de checklist / tareas por puesto (Fase MDT, migración de MDTask).
export * from './lib/checklists/checklists.module';
export * from './lib/checklists/checklists.service';
// [MDT.2.3] Vale de servicio (Fase MDT, D8/D8b).
export * from './lib/work-orders/work-orders.module';
export * from './lib/work-orders/work-orders.service';

// ── cloudinary ──
export * from './lib/cloudinary/cloudinary.module';
export * from './lib/cloudinary/cloudinary.service';
// ── object storage (Railway Bucket / S3) ──
export * from './lib/storage/object-storage.service';
export * from './lib/storage/attachment-signature';
export * from './lib/storage/jpeg-metadata';

// ── constants / schemas / date ──
export * from './lib/constants/permissions';
export * from './lib/constants/branches';
export * from './lib/schemas/jsonb-schemas';
export * from './lib/date/mx-date';
// [PQ.3.12] Un evento de calendario (iCalendar, RFC 5545): invitaciones y «agregar a mi calendario».
export * from './lib/calendar/ics';
export * from './lib/http/request-origin';
// [PGP.71] Qué conexión abre qué servidor Kepler: requisición (commercial) y pago (finance).
export * from './lib/kepler/kepler-servidor';
// [BU.4.2] Todo buscador de producto encuentra por código de barras (7 casillas de kdii).
export * from './lib/kepler/codigo-de-barras';
// [MCP.40.1.2] La contabilidad interna de Kepler (póliza, kdc126, kdxg, kdcn26) y el plan de la factura no fiscal
// desde un ticket: los usan finanzas (pagos, gastos, CSU) y la preventa de comercial.
export * from './lib/kepler/kepler-contable';
export * from './lib/kepler/factura-no-fiscal.armador';
// [CPK.1.2] El plan de un cambio de costo o precio, igual al que haría Kepler.
export * from './lib/kepler/precio-producto.armador';
export * from './lib/kepler/precio-por-volumen.armador';
export * from './lib/kepler/ficha-unica.armador'; // [CPK.1.8.2]
// [MCP.40.2] Clonar una fila que Kepler ya aceptó y pisarle columnas (ADR-092): finanzas y la preventa de comercial.
export * from './lib/kepler/kepler-filas';
// [ALC.7.1] El UNICO primitivo que escribe casillas de la ficha de un cliente en Kepler (ADR-056):
// el alta lo usa con todas, el cambio con las que cambian, el telefono con una.
export * from './lib/kepler/ficha-cliente.sink';
export * from './lib/kepler/cliente/lzo1x';
export * from './lib/kepler/cliente/mensaje';
export * from './lib/kepler/cliente/conexion';
export * from './lib/kepler/cliente/formulario';
export * from './lib/kepler/cliente/consultas';
// [MCP.40.2] La factura no fiscal ESCRITA (preparar en temporales y escribir, sin COMMIT): CSU y la preventa.
export * from './lib/kepler/factura-no-fiscal.escritor';
// [MCP.40.2.3] Lo que la factura está a punto de escribir, revisado antes del COMMIT (los ensayos con ROLLBACK).
export * from './lib/kepler/factura-no-fiscal.revision';
export * from './lib/phone/mx-phone';
// `[ALC.1.1]`/`[ALC.1.2]` Identidad fiscal (RFC y CURP con verificador) y lector de la constancia del SAT.
export * from './lib/sat/identidad-fiscal';
export * from './lib/sat/pdf-texto';
export * from './lib/sat/constancia-situacion-fiscal';
// `[CSU.GL.5.2]` El sello de un CFDI 4.0, verificado con el propio comprobante (la factura global recién timbrada).
export * from './lib/sat/cfdi-sello';

// ── scope (alcance de datos — ADR-050) ──
export * from './lib/scope/scope.module';
export * from './lib/scope/scope.service';
export * from './lib/scope/scope.types';
export * from './lib/scope/scope-params';
export * from './lib/scope/alcance-de-gastos';
// `[PVI.17]` El filtro del ejercicio de prueba, en un solo lugar: lo consumen `libs/finance` y
// `libs/trade`, que no se pueden importar entre sí. Copiarlo publicaba el doble.
export * from './lib/budget/ejercicio-prueba.sql';
// `[CGA-A.49]` La cola de captura de Caja General, por la misma razón: bandeja y sensor
// (`libs/finance`) y «Mi trabajo» (`libs/trade`) contaban tres universos distintos.
export * from './lib/caja/caja-cola.sql';
// `[CSU.16]` La identidad del turno de caja y la liga conteo ↔ turno: el arqueo de tienda
// (`libs/reconciliation`) y Cortes/Sucursales (`libs/finance`) no se pueden importar entre sí.
export * from './lib/caja/cash-cut-identity';
export * from './lib/caja/ligar-conteos';

// ── search (motor de búsqueda compartido) ──
export * from './lib/search/smart-search';

// ── pipes (validacion Zod del boundary — ADR-052) ──
export * from './lib/pipes/zod-validation.pipe';

// ── provenance (VP.2.2 — el primitivo de procedencia, ADR-056) ──
// Vivía en `libs/commercial/src/lib/shared/`, que es un DOMINIO y no algo compartido: el briefing de
// Horus (`libs/trade`, deliberadamente desacoplado del motor comercial) no podía declarar su
// frescura sin acoplar dos dominios o copiar la lógica. `platform-core` ya es dependencia de los dos.
export * from './lib/provenance/freshness';
// [CC.10] El otro lado del mismo par: `freshness` LEE `analytics.cron_runs`, esto lo ESCRIBE.
// Estaba copiado a mano en 7 servicios cuando el octavo iba a nacer.
export * from './lib/provenance/cron-heartbeat';
// [UX.0] Qué pantallas se usan. Vive acá y no en `apps/api` porque es un primitivo de la
// plataforma —lo consumen todas las apps por el mismo interceptor global— y porque ADR-056 pide
// que un mecanismo genérico viva en `libs/` compartido, no adentro de la fase que lo inventó.
export * from './lib/observability/usage-metrics.interceptor';
// [CPU.2] «Preferí la copia materializada y declará su edad». Mismo patrón que los dos de arriba:
// estaba bien resuelto en UN servicio (`commercial-bi-almacen`) mientras el de al lado tenía la
// vista viva clavada a mano en tres lugares, quemando el 16.4 % del SQL de prod.
export * from './lib/provenance/materialized';
export * from './lib/state-machine/cambiar-estado';
export * from './lib/state-machine/historial-de-estados';
// [OBS.0.3] De qué buzón sale un correo de la Suite. Vive acá y no dentro de Mesa de Servicio porque lo
// necesitan tres frentes a la vez: los avisos de Mesa de Servicio, las invitaciones de Citas y las
// alarmas de Salud BD. El correo de la empresa está organizado por PUESTO y por SUCURSAL —37 de sus 50
// buzones son de función—, así que «el correo de cada usuario» se resuelve por área, no por persona.
export * from './lib/mail/remitente';
export * from './lib/mail/remitente.service';
// [OBS.0.5] La pantalla que dice de qué buzón sale el correo de cada quien. Vive junto al
// resolvedor y no en `apps/api` para que asignar y resolver no puedan divergir de regla.
export * from './lib/mail/buzones-admin.service';
export * from './lib/mail/buzones-admin.controller';
export * from './lib/mail/buzones-admin.module';

// `[ICR.13+13.Q3]` Estadística de muestreo: intervalo de Wilson y sorteo con semilla registrada.
export * from './lib/estadistica/intervalo-wilson';
export * from './lib/estadistica/sorteo-con-semilla';

// `[MCP.72]` Código de un solo uso con que una persona autoriza un asunto y otra lo teclea.
export * from './lib/authorization-code/authorization-code';
