import { Logger } from '@nestjs/common';

const MB = 1024 * 1024;

/** Lo mínimo que tiene que ocupar la petición para que valga la pena anotarla. */
export interface UmbralesDePeticionPesada {
  /** Cuánto crece el RSS del proceso durante UNA petición, en MB. */
  creceMb: number;
  /** Cuánto pesa la respuesta, en MB. */
  respuestaMb: number;
  /** A partir de qué RSS el proceso está en zona de peligro y se anota TODA petición que entra, en MB. */
  peligroMb: number;
}

export function umbralesDelEntorno(env: NodeJS.ProcessEnv = process.env): UmbralesDePeticionPesada {
  const num = (k: string, porOmision: number) => {
    const v = Number(env[k]);
    return Number.isFinite(v) && v > 0 ? v : porOmision;
  };
  return {
    creceMb: num('PETICION_PESADA_CRECE_MB', 64),
    respuestaMb: num('PETICION_PESADA_RESPUESTA_MB', 8),
    // El contenedor muere en 1536 Mi. 1000 deja margen para ver varias entrando antes del final.
    peligroMb: num('PETICION_PESADA_PELIGRO_MB', 1000),
  };
}

/** La ruta SIN los parámetros de consulta: ahí viajan datos del negocio y esto va a un log. */
export function rutaSinDatos(req: { originalUrl?: string; url?: string }): string {
  const u = req.originalUrl ?? req.url ?? '';
  const corte = u.indexOf('?');
  return corte === -1 ? u : u.slice(0, corte);
}

type Peticion = { method?: string; originalUrl?: string; url?: string };
type Respuesta = {
  statusCode?: number;
  getHeader(nombre: string): unknown;
  on(evento: 'finish', escucha: () => void): unknown;
};

/**
 * `[OPS.CD.7]` Anota qué petición se está comiendo la memoria del proceso.
 *
 * ⛔ Por qué hacen falta DOS señales y no una. Lo natural es medir el RSS al empezar y al terminar y anotar la
 * petición que creció mucho — pero **la petición que mata al proceso nunca termina**, así que es justo la única que
 * esa señal no puede ver. Por eso, cuando el RSS ya pasó `peligroMb`, se anota **toda petición al ENTRAR**: el
 * renglón sale por stdout en ese momento y sobrevive al OOM. La última anotada antes de la muerte es la sospechosa.
 *
 * *Cifra: medido en prod el 2026-12-29. Las réplicas de la API mueren OOMKilled contra un techo de 1536 Mi, y las
 * conexiones NO lo explican: una réplica con 162 conexiones tenía un pico de 530 Mi y otra con 126 llegó a 1038 Mi;
 * la que murió a las 11:03:55 tenía 10 conexiones. O sea que no es carga acumulada sino un pico de golpe, y hasta
 * hoy no había forma de saber de qué petición: Caddy no escribe registro de accesos.*
 *
 * ⚠️ Lo que este instrumento NO puede afirmar: el RSS es del proceso entero, así que con peticiones en paralelo el
 * crecimiento que anota puede ser de otra. Señala **candidatas**, no culpables; la ruta que se repita entre varias
 * muertes es la que hay que mirar. Y no anota nada de lo que viaja en la consulta, a propósito.
 */
export function anotarPeticionPesada(opciones?: {
  logger?: Logger;
  umbrales?: UmbralesDePeticionPesada;
  /** El RSS del proceso en bytes. Se inyecta para poder probarlo. */
  rss?: () => number;
}) {
  const logger = opciones?.logger ?? new Logger('PeticionPesada');
  const umbrales = opciones?.umbrales ?? umbralesDelEntorno();
  const rss = opciones?.rss ?? (() => process.memoryUsage.rss());

  return function middleware(req: Peticion, res: Respuesta, next: () => void): void {
    const antes = rss();
    const t0 = Date.now();
    const ruta = rutaSinDatos(req);

    // Señal 1 — la que sobrevive al OOM: si ya estamos en zona de peligro, decir QUÉ entra.
    if (antes / MB >= umbrales.peligroMb) {
      logger.warn(`ENTRA en zona de peligro · ${req.method ?? '?'} ${ruta} · rss ${(antes / MB).toFixed(0)} MB`);
    }

    res.on('finish', () => {
      const despues = rss();
      const crecio = (despues - antes) / MB;
      const bytes = Number(res.getHeader('content-length')) || 0;
      if (crecio >= umbrales.creceMb || bytes / MB >= umbrales.respuestaMb) {
        logger.warn(
          `${req.method ?? '?'} ${ruta} · creció ${crecio.toFixed(0)} MB` +
            ` · rss ${(despues / MB).toFixed(0)} MB · respuesta ${(bytes / MB).toFixed(1)} MB` +
            ` · ${Date.now() - t0} ms · ${res.statusCode ?? '?'}`,
        );
      }
    });

    next();
  };
}
