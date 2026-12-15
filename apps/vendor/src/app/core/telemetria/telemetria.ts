/**
 * `[VTK.29]` Lo que la app del vendedor reporta cuando algo le falla — la regla, sin Angular.
 *
 * Hasta el 2026-11-23 la app del vendedor no reportaba NADA: en 14 días, `commercial.portal_telemetry_events`
 * tenía eventos de la suite (`/projects`, `/almacen/...`) y del portal, y cero del vendedor. Cuando un
 * vendedor llamaba para decir «el catálogo no sirve, al iniciar el login y así», no había con qué
 * saber cuál de las fallas le pasó. Esto lo vuelve medible (ADR-056: lo que no se mide se declara).
 *
 * Reglas:
 *  - Se reporta lo que el vendedor PADECE: sin respuesta (0), sesión vencida (401), sin permiso (403),
 *    límite de peticiones (429) y falla del servidor (5xx). Un 400/404/409 es una respuesta del
 *    negocio («ya se surtió», «no existe») y no se reporta desde aquí.
 *  - La ruta va SIN dominio, sin query y sin ids (`commercial/customers/:id`): agrupa, y no viaja
 *    lo que el vendedor buscó ni a qué cliente.
 *  - Sin señal, cada petición falla: la misma falla en la misma ruta se cuenta (`veces`) dentro de
 *    un minuto en vez de encolarse otra vez, y hay un tope por minuto. La telemetría nunca debe
 *    gastar la batería ni el límite de peticiones que necesita el vendedor para trabajar.
 */

export const ENV_VENDOR = 'vendor';
/** Eventos NUEVOS aceptados por minuto; lo repetido no cuenta (sólo suma `veces`). */
export const TOPE_POR_MINUTO = 30;
/** Dentro de esta ventana, la misma falla en la misma ruta se cuenta en vez de encolarse. */
export const VENTANA_REPETIDO_MS = 60_000;
/** Lo que se guarda si no se pudo enviar (sin señal). Lo más viejo se descarta primero. */
export const MAX_PENDIENTES = 100;

export type NombreFallaHttp =
  | 'sin_respuesta'
  | 'sesion_vencida'
  | 'sin_permiso'
  | 'limite_de_peticiones'
  | 'servidor_fallo';

export interface EventoVendor {
  kind: 'error' | 'event';
  name: string;
  /** Duración en ms cuando aplica (cuánto tardó en fallar). */
  value?: number;
  props: Record<string, unknown>;
  url?: string;
  ts: number;
  env: string;
  release: string;
  session_id: string;
  /** Atribución tomada AL MOMENTO de la falla: después del 401 la sesión ya no existe. */
  tenant_id: string | null;
  user_id: string | null;
}

export interface ColaTelemetria {
  pendientes: EventoVendor[];
  /** Cuándo se aceptó cada evento nuevo (para el tope por minuto). */
  aceptados: number[];
  /** Llave de repetido → cuándo se vio por primera vez en la ventana. */
  vistos: Map<string, number>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `https://x/api/commercial/customers/<uuid>?q=1` → `commercial/customers/:id`. */
export function rutaApi(url: string): string {
  let ruta = String(url ?? '');
  try {
    ruta = new URL(ruta, 'http://local').pathname;
  } catch {
    ruta = ruta.split('?')[0];
  }
  const sinApi = ruta.includes('/api/') ? ruta.slice(ruta.indexOf('/api/') + 5) : ruta.replace(/^\/+/, '');
  return sinApi
    .split('/')
    .filter((s) => s !== '')
    .map((s) => (UUID_RE.test(s) || /^\d+$/.test(s) ? ':id' : s))
    .join('/')
    .slice(0, 120);
}

/** Qué se reporta de un estado HTTP. `null` = es una respuesta del negocio, no una falla. */
export function nombreDeFallaHttp(status: number): NombreFallaHttp | null {
  if (status === 0) return 'sin_respuesta';
  if (status === 401) return 'sesion_vencida';
  if (status === 403) return 'sin_permiso';
  if (status === 429) return 'limite_de_peticiones';
  if (status >= 500 && status <= 599) return 'servidor_fallo';
  return null;
}

export function crearCola(): ColaTelemetria {
  return { pendientes: [], aceptados: [], vistos: new Map() };
}

function llave(ev: EventoVendor): string {
  return `${ev.name}|${String(ev.props['ruta'] ?? '')}|${String(ev.props['status'] ?? '')}|${ev.user_id ?? ''}`;
}

/**
 * Mete un evento a la cola. `repetido`: ya había uno igual en la ventana y se le sumó una vez.
 * `tope`: ya entraron `TOPE_POR_MINUTO` en el último minuto y éste se descarta.
 */
export function encolar(cola: ColaTelemetria, ev: EventoVendor, ahora: number): 'encolado' | 'repetido' | 'tope' {
  for (const [k, t] of cola.vistos) if (ahora - t >= VENTANA_REPETIDO_MS) cola.vistos.delete(k);
  cola.aceptados = cola.aceptados.filter((t) => ahora - t < 60_000);

  const k = llave(ev);
  if (cola.vistos.has(k)) {
    const igual = cola.pendientes.find((p) => llave(p) === k);
    if (igual) igual.props['veces'] = Number(igual.props['veces'] ?? 1) + 1;
    return 'repetido';
  }
  if (cola.aceptados.length >= TOPE_POR_MINUTO) return 'tope';

  cola.vistos.set(k, ahora);
  cola.aceptados.push(ahora);
  cola.pendientes.push({ ...ev, props: { ...ev.props, veces: 1 } });
  if (cola.pendientes.length > MAX_PENDIENTES) cola.pendientes.splice(0, cola.pendientes.length - MAX_PENDIENTES);
  return 'encolado';
}

/** Saca todo lo pendiente para enviarlo, agrupado por quién (el endpoint atribuye por lote). */
export function tomarLotes(cola: ColaTelemetria): Array<{ tenant_id: string | null; user_id: string | null; events: EventoVendor[] }> {
  const lotes = new Map<string, { tenant_id: string | null; user_id: string | null; events: EventoVendor[] }>();
  for (const ev of cola.pendientes.splice(0)) {
    const k = `${ev.tenant_id ?? ''}|${ev.user_id ?? ''}`;
    if (!lotes.has(k)) lotes.set(k, { tenant_id: ev.tenant_id, user_id: ev.user_id, events: [] });
    lotes.get(k)!.events.push(ev);
  }
  return [...lotes.values()];
}

/** Si el envío falló (sin señal), lo devuelve al frente sin pasar de `MAX_PENDIENTES`. */
export function devolver(cola: ColaTelemetria, eventos: EventoVendor[]): void {
  cola.pendientes.unshift(...eventos);
  if (cola.pendientes.length > MAX_PENDIENTES) cola.pendientes.splice(MAX_PENDIENTES);
}
