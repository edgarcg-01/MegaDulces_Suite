import { InjectionToken } from '@angular/core';

/**
 * `[ICR.T0]` **Qué hacer con una captura que el servidor no aceptó.**
 *
 * ## El defecto que esto corrige
 *
 * `flush()` mandaba a «reintentar luego» todo lo que no fuera 409: un 4xx volvía cada 15 s, para
 * siempre, contaba como «sin subir» y la pantalla prometía «se suben solas al haber señal».
 *
 * ## Y el error que NO hay que cometer al corregirlo
 *
 * Tratar todo 4xx como definitivo deja capturas fuera del folio PARA SIEMPRE, porque varios 4xx
 * del servidor se arreglan solos o con el supervisor, no cambiando el payload:
 * - 403 «No estás asignado a este conteo. Pídele a quien arma el equipo que te agregue»
 *   (`contar-o-asignado.guard.ts`) y los 403 de pasillo/mapeo (`inventory-count.service.ts`);
 * - 404 «Ese rack no existe en este almacén»: `[ICR.M25]` cuenta que un defecto del servidor se
 *   lo dio a TODA captura con rack;
 * - 403 «Sesión sin usuario»; 409 de segregación («no puedes hacer el segundo conteo…»), que
 *   depende de la vuelta y no se arregla sola; 409 `UNIDAD_NO_DECLARADA`, que pide una respuesta.
 *
 * ## La regla
 *
 * | Respuesta | Destino | Qué pasa después |
 * |---|---|---|
 * | cuerpo que NO es un error de la API (HTML de Cloudflare o de un proxy, vacío, texto) | `reintentar` | es la red, no el servidor de la Suite |
 * | 0, 5xx, 401, 408, 429 | `reintentar` | sesión, tiempo o ritmo: se arreglan solos |
 * | 409 `CODIGO_AMBIGUO` | `ambiguo` | una persona elige el producto (`[ICR.M10]`) |
 * | 404 «Sin producto para el código …» y la captura iba por código | `sin-producto` → `ambiguo` sin candidatos | una persona busca el producto y se reenvía con `resolveAmbiguous` |
 * | 409 «… no admite conteos» (folio cerrado, cancelado, reconciliado) | `descartado` | **el único terminal** (la cola también descarta si la pantalla sabe que el folio ya no está activo) |
 * | 409 `UNIDAD_NO_DECLARADA` | `falta-unidad` | una persona elige la unidad en un toque y se reenvía con el mismo `scan_uuid` |
 * | 409 «No puedes hacer el segundo/tercer conteo…» (segregación) | `segregacion` → `rechazado` SIN reintento automático | «Este producto lo debe contar otra persona en esta vuelta»; sólo «Reenviar» |
 * | cualquier otro 4xx de la API (400, 403, 404, 422…) | `rechazado` | se reintenta SOLO al cambiar la causa posible y con espera creciente (2, 5, 15, 30 min); «Reenviar» en un toque |
 *
 * ⚠️ Dos casos se reconocen por el TEXTO del mensaje, porque el servidor no manda un código
 * propio: «no admite conteos», «Sin producto para» y «No puedes hacer el … conteo». Si el
 * servidor cambia la frase, caen a `rechazado` (se reintentan, no se pierden).
 * Pendiente para otra tanda: códigos `FOLIO_NO_ADMITE_CONTEOS`, `CODIGO_DESCONOCIDO` y
 * `SEGREGACION_POR_VUELTA`.
 */

export type DestinoDelFallo =
  | 'ambiguo' | 'sin-producto' | 'falta-unidad' | 'segregacion' | 'descartado' | 'rechazado' | 'reintentar';

export interface FalloClasificado {
  destino: DestinoDelFallo;
  /** El motivo que se guarda con la captura (`motivo_descarte`). `null` si se reintenta. */
  motivo: string | null;
}

/** Lo que el clasificador necesita saber de la captura: si iba por código o por producto. */
export interface CapturaQueFallo {
  barcode?: string | null;
  product_id?: string | null;
}

export type ClasificadorDeFallos = (e: unknown, captura?: CapturaQueFallo) => FalloClasificado;

/** 4xx que no dependen de nada que una persona o el servidor tengan que arreglar. */
const CUATROCIENTOS_TRANSITORIOS = new Set([401, 408, 429]);

/**
 * ¿El cuerpo es un error de la API de Nest (`{ statusCode, message, … }`)? Un 4xx con HTML de
 * Cloudflare, de un proxy o sin cuerpo NO lo es: lo dijo la red, no el servidor de la Suite.
 */
export function esErrorDeLaApi(cuerpo: unknown): cuerpo is Record<string, unknown> {
  if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) return false;
  const c = cuerpo as Record<string, unknown>;
  const conMensaje = typeof c['message'] === 'string' || Array.isArray(c['message']);
  return typeof c['statusCode'] === 'number' || conMensaje;
}

/** El mensaje del servidor, venga como texto o como la lista de class-validator. */
function mensajeDelServidor(cuerpo: Record<string, unknown>): string | null {
  const m = cuerpo['message'];
  if (typeof m === 'string' && m.trim()) return m.trim();
  if (Array.isArray(m)) {
    const partes = m.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim());
    if (partes.length) return partes.join('; ');
  }
  return null;
}

const NO_ADMITE_CONTEOS = /no admite conteos/i;
const SIN_PRODUCTO_PARA = /^Sin producto para/i;
const SEGREGACION = /No puedes hacer el (segundo|tercer) conteo/i;

/** `[ICR.T0]` Lo que se le dice a la persona cuando la vuelta le toca a otra. */
export const MOTIVO_SEGREGACION = 'Este producto lo debe contar otra persona en esta vuelta.';

export function clasificarFalloDeCaptura(e: unknown, captura?: CapturaQueFallo): FalloClasificado {
  const err = e as { status?: unknown; error?: unknown } | null | undefined;
  const status = typeof err?.status === 'number' ? err.status : null;
  const reintentar: FalloClasificado = { destino: 'reintentar', motivo: null };

  if (status === null || status < 400 || status >= 500) return reintentar;
  if (CUATROCIENTOS_TRANSITORIOS.has(status)) return reintentar;
  // ⛔ d) Sólo un error con forma de la API se clasifica como rechazo.
  if (!esErrorDeLaApi(err?.error)) return reintentar;

  const cuerpo = err!.error as Record<string, unknown>;
  const msg = mensajeDelServidor(cuerpo);

  if (status === 409 && cuerpo['code'] === 'CODIGO_AMBIGUO') {
    return { destino: 'ambiguo', motivo: msg ?? 'El código coincide con más de un producto' };
  }
  // `[ICR.8E.1]` El supervisor ya decidió que no entra: es definitivo, no se reintenta.
  if (status === 409 && cuerpo['code'] === 'CAPTURA_DESCARTADA') {
    return { destino: 'descartado', motivo: msg ?? 'El supervisor la descartó.' };
  }
  if (status === 409 && msg && NO_ADMITE_CONTEOS.test(msg)) {
    return { destino: 'descartado', motivo: msg };
  }
  if (status === 409 && cuerpo['code'] === 'UNIDAD_NO_DECLARADA') {
    return { destino: 'falta-unidad', motivo: msg ?? 'Di en qué unidad contaste.' };
  }
  if (status === 409 && msg && SEGREGACION.test(msg)) {
    return { destino: 'segregacion', motivo: MOTIVO_SEGREGACION };
  }
  // `[ICR.Z1.16]` El nivel lo cuenta otra persona (anaquel partido): no se arregla reintentando, igual
  // que la segregación. El servidor manda «Ese nivel lo cuenta Pedro.» con su código estable.
  if (status === 409 && cuerpo['code'] === 'NIVEL_DE_OTRO') {
    return { destino: 'segregacion', motivo: msg ?? 'Ese nivel lo cuenta otra persona.' };
  }
  const ibaPorCodigo = !!captura?.barcode && !captura?.product_id;
  if (status === 404 && ibaPorCodigo && msg && SIN_PRODUCTO_PARA.test(msg)) {
    return { destino: 'sin-producto', motivo: msg };
  }
  return { destino: 'rechazado', motivo: `El servidor la rechazó (${status})${msg ? `: ${msg}` : ''}` };
}

/** `[ICR.T0]` La regla, inyectable: las pruebas corren la cola con otra regla y la ven fallar. */
export const CLASIFICADOR_DE_FALLOS = new InjectionToken<ClasificadorDeFallos>('CLASIFICADOR_DE_FALLOS', {
  providedIn: 'root',
  factory: () => clasificarFalloDeCaptura,
});

// ───────────────────────── La espera entre intentos de una rechazada ─────────────────────────

/** Minutos de espera tras el rechazo N (1, 2, 3, 4+). Nunca en bucle: el piso son 2 min. */
export const ESPERAS_TRAS_RECHAZO_MIN = [2, 5, 15, 30] as const;

export function esperaTrasRechazoMs(rechazos: number): number {
  const n = Math.max(1, Math.floor(Number(rechazos) || 1));
  const min = ESPERAS_TRAS_RECHAZO_MIN[Math.min(n, ESPERAS_TRAS_RECHAZO_MIN.length) - 1];
  return min * 60_000;
}

/** ¿Ya le toca a esta rechazada su intento automático? Sin fecha guardada, sí. */
export function rechazoVencido(proximoIntento: string | null | undefined, ahora: number): boolean {
  if (!proximoIntento) return true;
  const t = Date.parse(proximoIntento);
  return !Number.isFinite(t) || t <= ahora;
}

/**
 * `[ICR.T0]` Un disparador (sesión, fase, rack, avance) adelanta el intento de una rechazada sólo
 * si su último intento tiene al menos esta antigüedad: la espera creciente se respeta y ningún
 * disparador repetido la convierte en un bucle.
 */
export const PISO_ENTRE_INTENTOS_MS = ESPERAS_TRAS_RECHAZO_MIN[0] * 60_000;

/** Lo mínimo de una captura para ordenarla y saber si otra del mismo producto es más nueva. */
export interface CapturaParaComparar {
  scan_uuid: string;
  count_id: string;
  product_id?: string | null;
  barcode?: string | null;
  aisle_id?: string | null;
  capture_pass?: number | null;
  client_ts: string;
  captured_at?: string;
  estado?: string;
  sincronizado?: boolean;
}

/** `[ICR.T0]` La hora en que se CAPTURÓ (la del teléfono); filas viejas sin ella, `client_ts`. */
export function horaDeCaptura(c: Pick<CapturaParaComparar, 'captured_at' | 'client_ts'>): number {
  const t = Date.parse(c.captured_at ?? c.client_ts);
  return Number.isFinite(t) ? t : 0;
}

/**
 * ⛔⛔ `[ICR.T0]` **El orden de envío es el orden de captura.** Dexie devuelve por llave primaria
 * (`scan_uuid`, un v4 aleatorio) y el servidor se queda con la que llega AL ÚLTIMO por (rack,
 * persona): sin ordenar, una corrección (12) o un «Borrar» (0) hechos sin red perdían contra la
 * captura vieja (10) en la mitad de los casos. Empate: `client_ts`, y al final `scan_uuid` (estable).
 */
export function enOrdenDeCaptura<T extends CapturaParaComparar>(filas: readonly T[]): T[] {
  return [...filas].sort((a, b) =>
    horaDeCaptura(a) - horaDeCaptura(b)
    || (Date.parse(a.client_ts) || 0) - (Date.parse(b.client_ts) || 0)
    || (a.scan_uuid < b.scan_uuid ? -1 : a.scan_uuid > b.scan_uuid ? 1 : 0));
}


/**
 * ⛔ `[ICR.T0]` **¿Ya LLEGÓ al servidor una captura más nueva del mismo producto, en el mismo rack
 * y la misma vuelta?** Es el único caso en que mandar la vieja la haría ganar: el servidor se queda
 * con la que llega al último por (rack, persona).
 *
 * Como el envío va en ORDEN DE CAPTURA, si las dos están pendientes no hace falta guardia: salen
 * las dos, la vieja primero, la nueva gana sola y el servidor devuelve `previous_own_qty`, con lo
 * que la pantalla ofrece el «Sumar» de `[ICR.M33]` (la suma sin red se recupera). En OTRO rack las
 * dos son ciertas y se suman; en otra vuelta son otro conteo.
 *
 * «La misma captura»: el mismo `product_id`; o, si alguna no lo tiene, el mismo código de barras.
 * ⛔ Dos `product_id` DISTINTOS nunca son la misma aunque compartan código (la cuchara y el tenedor
 * de Reyher, los sabores de Canel's: `[ICR.M10]`).
 */
export function hayCapturaMasNuevaSincronizada(c: CapturaParaComparar, todas: readonly CapturaParaComparar[]): boolean {
  const vuelta = (x: CapturaParaComparar) => (Number.isInteger(x.capture_pass) && (x.capture_pass ?? 0) >= 1 ? x.capture_pass : null);
  const t = horaDeCaptura(c);
  return todas.some((o) =>
    o.scan_uuid !== c.scan_uuid
    && o.sincronizado === true
    && o.count_id === c.count_id
    && vuelta(o) !== null
    && vuelta(o) === vuelta(c)
    && (o.aisle_id ?? null) === (c.aisle_id ?? null)
    && mismaCaptura(c, o)
    && horaDeCaptura(o) > t);
}

/** `[ICR.T0]` Mismo producto: por `product_id` si las dos lo tienen; si no, por código de barras. */
export function mismaCaptura(a: CapturaParaComparar, b: CapturaParaComparar): boolean {
  if (a.product_id && b.product_id) return a.product_id === b.product_id;
  return !!a.barcode && a.barcode === b.barcode;
}
