/**
 * `[PDV.R0]` El protocolo de la caja de mostrador: cómo viaja un evento de la caja al nodo de la sucursal y a la
 * central sin perderse, sin duplicarse y sin poder alterarse en el camino (`FASE_PDV_PUNTO_DE_VENTA.md` §0, DA–DE
 * firmadas por Edgar el 2026-12-12).
 *
 * Son funciones PURAS: las usan la caja (navegador, R1) y el servidor (Node, `libs/commercial/.../pos-libro`), así que
 * no tocan `crypto` ni la red. La huella se calcula afuera —SubtleCrypto en la caja, `node:crypto` en el servidor— sobre
 * el MISMO texto: {@link textoCanonico}.
 *
 * Las reglas, en corto:
 *  1. Todo acto de la caja es un evento que no se edita ni se borra; cancelar también es un evento.
 *  2. Cada dispositivo numera sus eventos 1, 2, 3… sin huecos (`seq`) y encadena cada uno con la huella del anterior
 *     (`prev_hash`): cambiar o quitar uno rompe la cadena y se nota.
 *  3. Se entrega al menos una vez y la central deduplica por `event_id`: repetir un lote no duplica nada.
 *  4. La caja borra su copia de un evento sólo si la central lo confirmó: su resultado fue `nuevo` o `duplicado` (o
 *     ya lo había sido) Y su `seq` está bajo la marca de agua ({@link marcaDeAgua}). ⚠️ La marca sola NO basta: si el
 *     `seq` k lo ocupa OTRO evento (`seq_ocupado`, `cadena_rota`, `mismo_id_otro_contenido`), la marca cubre k y el
 *     evento de la caja sigue rechazado: se conserva y se muestra.
 *  5. `base_rechazo` puede ser pasajero (candado, tiempo de espera): ése sí se reintenta. Todo otro rechazo es una
 *     alarma y no se reintenta solo.
 *
 * ⚠️ Deuda con nombre, para R0b/R1: la huella NO lleva llave. Quien conozca el `device_id` puede rehacerla y, si hay
 * un hueco al lado, el primero en llegar gana. Lo cierra la autenticación del dispositivo (HMAC o firma por caja) antes
 * de que la caja cobre en real; mientras tanto no hay endpoint (R0b) y nadie externo puede subir eventos.
 */
// Sólo el tipo: se borra al compilar, así que este archivo sigue sin pegar nada al bundle de la caja.
import type { Freshness } from '../http/provenance.contract';
import type { EstadoSolicitudAlta, RegimenFiscalOpcion, UsoCfdiOpcion } from '../http/alta-clientes.contract';

/** Sube cuando cambia la forma del evento o del texto canónico. La central rechaza versiones que no conoce. */
export const PROTOCOLO_CAJA_VERSION = 1;

/** Tope de eventos por lote: un lote más grande se parte en la caja. */
export const LOTE_CAJA_MAX = 500;

/**
 * Los actos de la caja. La lista es CERRADA a propósito (la base la repite en un CHECK): un tipo nuevo es un cambio de
 * protocolo, no un texto libre que llega de un dispositivo.
 */
export const TIPOS_EVENTO_CAJA = [
  'turno_abierto',
  'turno_cerrado',
  'renglon_agregado',
  'renglon_cambiado',
  'renglon_quitado',
  'pago_aplicado',
  'ticket_cerrado',
  'ticket_cancelado',
  'retiro',
  'corte',
  'gaveta_abierta',
  'autorizacion',
  // [PDV.SEG] G3: el sensor de la gaveta dejó de avisar o volvió (`payload.estado` y `payload.causa`).
  'gaveta_sensor',
  // [PDV.SEG] D9: la devolución del ticket entero, con supervisor y el dinero en la misma forma en que entró.
  'ticket_devuelto',
  // [PDV.SEG] PDV.25: cada impresión del ticket (`payload.copia`: 0 la original, 1 en adelante las copias).
  'ticket_impreso',
  // [PDV.ESP] El ticket queda en espera mientras se cobra otro, y cuando se retoma (`payload.minutos`).
  'ticket_en_espera',
  'ticket_retomado',
  // [RD.CAJA.6] Lo que subió al camión contra su embarque, y la mercancía que bajó al regresar.
  'carga_recibida',
  'mercancia_regresada',
] as const;
export type TipoEventoCaja = (typeof TIPOS_EVENTO_CAJA)[number];

export interface EventoCaja {
  /** Versión del protocolo con que se armó ({@link PROTOCOLO_CAJA_VERSION}). */
  v: number;
  /** UUID del evento, generado en la caja. Es la llave de idempotencia. */
  event_id: string;
  /** UUID del dispositivo (la caja), generado una vez al registrarla. */
  device_id: string;
  /** Consecutivo del dispositivo: 1, 2, 3… sin huecos. */
  seq: number;
  kind: TipoEventoCaja;
  /** Cuándo pasó, con el reloj de la caja, en ISO-8601 CON zona (`…-06:00` o `…Z`). */
  occurred_at: string;
  /** Sucursal de la caja (código de Kepler, `01`…`09`). */
  warehouse_code: string;
  /** Usuario que hizo el acto en la caja. */
  actor: string;
  /** Quién lo autorizó, cuando el acto lo pide (quitar, cancelar, retiro). */
  authorized_by: string | null;
  /** El contenido del acto. Su forma por tipo la fija R1; aquí sólo se exige que sea un objeto JSON. */
  payload: Record<string, unknown>;
  /** Huella del evento `seq - 1` del mismo dispositivo; `null` sólo en el `seq = 1`. */
  prev_hash: string | null;
  /** SHA-256 en hexadecimal (minúsculas) de {@link textoCanonico} del evento sin este campo. */
  hash: string;
}

export type EventoSinHuella = Omit<EventoCaja, 'hash'>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HUELLA = /^[0-9a-f]{64}$/;
/** ISO-8601 con zona explícita: sin zona, la hora de la caja no se puede ordenar contra la del servidor. */
const ISO_CON_ZONA = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(Z|([+-])(\d{2}):(\d{2}))$/;

/** Los largos que guarda la base (`commercial.pos_events`): pasarse aquí es un rechazo claro, no un `base_rechazo`. */
export const LARGOS_CAJA = { usuario: 80, sucursal: 10 } as const;

/** Las llaves del evento: una de más cambiaría la huella sin que el contrato lo sepa (un nodo que «agrega» algo). */
const LLAVES_EVENTO = ['v', 'event_id', 'device_id', 'seq', 'kind', 'occurred_at', 'warehouse_code', 'actor', 'authorized_by', 'payload', 'prev_hash', 'hash'];

/**
 * Fecha y hora ISO con zona que Postgres acepta igual: el día existe (no 30 de febrero), la hora es real, el desfase no
 * pasa de ±14:00 y el año está entre 2000 y 2999. `Date.parse` acepta cosas que Postgres rechaza; ésta no.
 */
export function esFechaHoraValida(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const m = ISO_CON_ZONA.exec(v);
  if (!m) return false;
  const [anio, mes, dia, hora, min, seg] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? '0'].map(Number);
  if (anio < 2000 || anio > 2999 || mes < 1 || mes > 12 || hora > 23 || min > 59 || seg > 59) return false;
  if (dia < 1 || dia > new Date(Date.UTC(anio, mes, 0)).getUTCDate()) return false;
  if (m[7] !== 'Z') {
    const dh = Number(m[9]), dm = Number(m[10]);
    if (dm > 59 || dh * 60 + dm > 14 * 60) return false;
  }
  return true;
}

/**
 * El texto sobre el que se calcula la huella: JSON con las llaves ordenadas en todos los niveles, sin espacios.
 * Es determinista: el mismo evento da el mismo texto aunque sus llaves lleguen en otro orden (lo que pasa al guardarlo
 * en `jsonb`). Rechaza lo que JSON no representa igual en todos lados (`NaN`, `Infinity`, `undefined`, funciones).
 */
export function textoCanonico(valor: unknown): string {
  return canon(valor, '$');
}

function canon(v: unknown, ruta: string): string {
  if (v === null) return 'null';
  switch (typeof v) {
    case 'string':
    case 'boolean':
      return JSON.stringify(v);
    case 'number':
      if (!Number.isFinite(v)) throw new Error(`${ruta}: número no representable (${v})`);
      return JSON.stringify(v);
    case 'object': {
      if (Array.isArray(v)) return '[' + v.map((x, i) => canon(x, `${ruta}[${i}]`)).join(',') + ']';
      // Un Date, un Map o una clase viajan por JSON distinto de como se ven aquí: sólo objetos simples.
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw new Error(`${ruta}: sólo objetos simples viajan en un evento`);
      const o = v as Record<string, unknown>;
      return '{' + Object.keys(o).sort().map((k) => {
        if (o[k] === undefined) throw new Error(`${ruta}.${k}: undefined no viaja en un evento (usa null)`);
        return JSON.stringify(k) + ':' + canon(o[k], `${ruta}.${k}`);
      }).join(',') + '}';
    }
    default:
      throw new Error(`${ruta}: ${typeof v} no viaja en un evento`);
  }
}

/** El texto canónico de un evento para su huella: todo menos `hash`. */
export function textoParaHuella(e: EventoSinHuella | EventoCaja): string {
  const { hash: _fuera, ...resto } = e as EventoCaja;
  return textoCanonico(resto);
}

/**
 * Lo que está mal en un evento, en palabras; `[]` si está bien formado. No mira la huella (eso pide SHA-256, que vive
 * afuera) ni la cadena (eso pide al vecino, que vive en la base).
 */
export function problemasDelEvento(e: unknown): string[] {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return ['el evento no es un objeto'];
  const x = e as Partial<EventoCaja>;
  const p: string[] = [];
  const sobran = Object.keys(x).filter((k) => !LLAVES_EVENTO.includes(k));
  if (sobran.length) p.push('llaves que el protocolo no conoce: ' + sobran.join(', '));
  const largo = (v: unknown, n: number) => typeof v === 'string' && v.trim().length > n;
  if (x.v !== PROTOCOLO_CAJA_VERSION) p.push(`versión de protocolo desconocida (${String(x.v)})`);
  if (typeof x.event_id !== 'string' || !UUID.test(x.event_id)) p.push('event_id no es un UUID');
  if (typeof x.device_id !== 'string' || !UUID.test(x.device_id)) p.push('device_id no es un UUID');
  if (!Number.isSafeInteger(x.seq) || (x.seq as number) < 1) p.push('seq debe ser un entero desde 1');
  if (!TIPOS_EVENTO_CAJA.includes(x.kind as TipoEventoCaja)) p.push(`tipo de evento desconocido (${String(x.kind)})`);
  if (!esFechaHoraValida(x.occurred_at)) p.push('occurred_at debe ser fecha y hora ISO con zona');
  if (typeof x.warehouse_code !== 'string' || !x.warehouse_code.trim()) p.push('falta la sucursal');
  else if (largo(x.warehouse_code, LARGOS_CAJA.sucursal)) p.push(`la sucursal pasa de ${LARGOS_CAJA.sucursal} caracteres`);
  if (typeof x.actor !== 'string' || !x.actor.trim()) p.push('falta quién hizo el acto');
  else if (largo(x.actor, LARGOS_CAJA.usuario)) p.push(`actor pasa de ${LARGOS_CAJA.usuario} caracteres`);
  if (largo(x.authorized_by, LARGOS_CAJA.usuario)) p.push(`authorized_by pasa de ${LARGOS_CAJA.usuario} caracteres`);
  if (x.authorized_by !== null && (typeof x.authorized_by !== 'string' || !x.authorized_by.trim())) {
    p.push('authorized_by debe ser un usuario o null');
  }
  if (!x.payload || typeof x.payload !== 'object' || Array.isArray(x.payload)) p.push('payload debe ser un objeto');
  if (x.seq === 1 ? x.prev_hash !== null : typeof x.prev_hash !== 'string' || !HUELLA.test(x.prev_hash)) {
    p.push(x.seq === 1 ? 'el primer evento no lleva prev_hash' : 'prev_hash debe ser la huella del evento anterior');
  }
  if (typeof x.hash !== 'string' || !HUELLA.test(x.hash)) p.push('hash debe ser SHA-256 en hexadecimal');
  if (!p.length) {
    try { textoParaHuella(x as EventoCaja); } catch (err) { p.push((err as Error).message); }
  }
  return p;
}

/**
 * La marca de agua: el consecutivo más alto tal que 1…marca están TODOS. Es lo único que la caja puede dar por
 * guardado en la central: un `seq` más alto que llegó antes que sus anteriores no cuenta hasta que llegan los huecos.
 */
export function marcaDeAgua(seqs: Iterable<number>): number {
  const s = new Set(seqs);
  let m = 0;
  while (s.has(m + 1)) m++;
  return m;
}

/** Los consecutivos que faltan entre 1 y el más alto recibido, los primeros `tope`. */
export function huecos(seqs: Iterable<number>, tope = 100): number[] {
  const s = new Set(seqs);
  let max = 0;
  for (const n of s) if (n > max) max = n;
  const out: number[] = [];
  for (let n = 1; n <= max && out.length < tope; n++) if (!s.has(n)) out.push(n);
  return out;
}

/** Cómo quedó cada evento de un lote en la central. */
export type EstadoIngesta = 'nuevo' | 'duplicado' | 'rechazado';

/**
 * Por qué se rechazó. La caja NO tira un evento rechazado: lo conserva y lo muestra, porque un rechazo es una
 * alarma (alguien alteró algo, o dos cajas creen ser la misma), no un error que se reintenta.
 */
export type MotivoRechazoCaja =
  | 'mal_formado'
  | 'huella_no_coincide'
  | 'dispositivo_no_registrado'
  | 'dispositivo_dado_de_baja'
  | 'sucursal_distinta'
  | 'mismo_id_otro_contenido'
  | 'seq_ocupado'
  | 'cadena_rota'
  | 'lote_de_varios_dispositivos'
  /** El `seq` está más allá de lo guardado + un lote: no puede ser de esta caja (envenenaría la marca y los huecos). */
  | 'seq_fuera_de_rango'
  /** La base lo rechazó. Puede ser pasajero (candado, tiempo de espera): éste sí se reintenta. */
  | 'base_rechazo';

export interface ResultadoEventoCaja {
  event_id: string;
  seq: number;
  estado: EstadoIngesta;
  motivo?: MotivoRechazoCaja;
  detalle?: string;
}

export interface RespuestaLoteCaja {
  device_id: string;
  /** Hasta dónde la caja puede borrar su copia: 1…marca están guardados en la central. */
  marca: number;
  /** El `seq` más alto guardado del dispositivo. */
  max: number;
  /** Lo que falta entre 1 y `max`: la caja los reenvía. */
  huecos: number[];
  resultados: ResultadoEventoCaja[];
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// `[PDV.R1]` Lo que la caja necesita para ARMAR su libro. Vive aquí, y no en la app, para que la caja y la central
// armen y lean el mismo evento con el mismo código (los defectos viven en la frontera entre piezas).
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** La huella SHA-256 en hexadecimal de un texto UTF-8. La caja usa WebCrypto; la central, node:crypto. */
export type Sha256Hex = (texto: string) => Promise<string>;

/**
 * La hora del equipo CON SU ZONA (`2026-12-12T10:05:03.120-06:00`). La zona viaja escrita porque la distancia entre el
 * reloj de la caja y el de la central es información (protocolo, regla 2), y `Date.toISOString()` la perdería.
 */
export function fechaHoraConZona(d: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const off = -d.getTimezoneOffset();
  const a = Math.abs(off);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` +
    `.${p(d.getMilliseconds(), 3)}${off >= 0 ? '+' : '-'}${p(Math.floor(a / 60))}:${p(a % 60)}`;
}

export interface DatosDeEvento {
  event_id: string;
  kind: TipoEventoCaja;
  occurred_at: string;
  warehouse_code: string;
  actor: string;
  authorized_by?: string | null;
  payload: Record<string, unknown>;
}

/** El evento que sigue en la cadena de una caja: consecutivo + 1 y la huella del anterior. Sin huella todavía. */
export function siguienteEvento(deviceId: string, ultimo: { seq: number; hash: string } | null, d: DatosDeEvento): EventoSinHuella {
  return {
    v: PROTOCOLO_CAJA_VERSION, event_id: d.event_id, device_id: deviceId, seq: (ultimo?.seq ?? 0) + 1, kind: d.kind,
    occurred_at: d.occurred_at, warehouse_code: d.warehouse_code, actor: d.actor, authorized_by: d.authorized_by ?? null,
    payload: d.payload, prev_hash: ultimo?.hash ?? null,
  };
}

/** Le pone la huella a un evento. Falla (no sella) si el evento no pasaría la forma que exige la central. */
export async function sellarEvento(e: EventoSinHuella, sha256: Sha256Hex): Promise<EventoCaja> {
  const sellado: EventoCaja = { ...e, hash: await sha256(textoParaHuella(e)) };
  const p = problemasDelEvento(sellado);
  if (p.length) throw new Error(`El evento no se puede sellar: ${p.join('; ')}`);
  return sellado;
}

/**
 * Qué hace la caja con su copia de un evento después de una respuesta de la central:
 *  · `confirmado` — guardado y bajo la marca: ya se puede borrar (protocolo, regla 5).
 *  · `guardado`   — está en la central, pero hay un hueco abajo: no se reenvía y todavía no se borra.
 *  · `reintentar` — no llegó o la base lo rechazó de paso (`base_rechazo`): va en el siguiente lote.
 *  · `esperar_registro` — la caja no está registrada: se reenvía cuando la registren, no es alarma.
 *  · `alarma`     — un rechazo de verdad (huella, cadena, consecutivo, baja…): se conserva y se muestra; nunca se tira.
 */
export type DestinoLocal = 'confirmado' | 'guardado' | 'reintentar' | 'esperar_registro' | 'alarma';

export function destinoDelResultado(r: ResultadoEventoCaja, marca: number): DestinoLocal {
  if (r.estado === 'nuevo' || r.estado === 'duplicado') return r.seq <= marca ? 'confirmado' : 'guardado';
  if (r.motivo === 'base_rechazo') return 'reintentar';
  if (r.motivo === 'dispositivo_no_registrado') return 'esperar_registro';
  return 'alarma';
}

// ── `[PDV.VAL]` V1 · Las excepciones de la caja, leídas del libro ─────────────────────────────────────────────────

/**
 * Por qué se abrió la gaveta (`gaveta_abierta.payload.motivo`). Los seis primeros los ordena la caja con su pulso;
 * `sin_orden` es que el sensor la vio pasar de cerrada a abierta sin que la caja la mandara abrir (con la llave, o a
 * mano): es la excepción que se cuenta.
 */
export const MOTIVOS_GAVETA = ['cobro_efectivo', 'apertura_turno', 'retiro', 'arqueo', 'calibracion', 'devolucion', 'sin_orden'] as const;
export type MotivoGaveta = (typeof MOTIVOS_GAVETA)[number];

/**
 * `[PDV.SEG]` G3 — Por qué la caja dice que el sensor de la gaveta no avisa (`gaveta_sensor.payload.causa`, con
 * `estado: 'caido'`): `calibracion`, al conectar la gaveta no avisó al abrirse; `no_confirma`, dos aperturas seguidas que
 * mandó la caja y el sensor no vio; `declarado`, la cajera dijo que estaba cerrada mientras el sensor decía «abierta».
 * Con el sensor caído la gaveta se abre con la llave sin dejar rastro: por eso lo ve la encargada.
 */
export const CAUSAS_SENSOR_GAVETA = ['calibracion', 'no_confirma', 'declarado'] as const;
export type CausaSensorGaveta = (typeof CAUSAS_SENSOR_GAVETA)[number];

/**
 * Lo que una cajera hizo en la caja de la Suite en un periodo, por sucursal. Sólo sale del libro de la caja
 * (`commercial.pos_events`): nada de Kepler. Dinero en MXN con impuestos, como lo cobra la caja.
 *
 * ⚠️ `gaveta_aperturas = 0` no es «cero excepciones»: sin sensor la caja no ve la gaveta. La pantalla lo declara.
 */
export interface ExcepcionesCajera {
  warehouse_code: string;
  /** El usuario de la Suite que operó la caja (como lo guarda el libro, en mayúsculas). */
  actor: string;
  nombre: string | null;
  /** `true`: actos de la caja de práctica. Nunca se suman con los reales. */
  practica: boolean;
  tickets: number;
  vendido_con_impuestos: number;
  /** Renglones quitados o bajados con supervisor (sin las correcciones inmediatas). */
  renglones_quitados: number;
  quitado_con_impuestos: number;
  /** Quitados o bajados en los 15 s del escaneo, sin supervisor. */
  correcciones_inmediatas: number;
  tickets_cancelados: number;
  cancelado_con_impuestos: number;
  /** Aperturas que vio el sensor (las que la caja ordena y anota antes de abrir no cuentan aquí). */
  gaveta_aperturas: number;
  gaveta_sin_orden: number;
  /**
   * `[PDV.SEG]` S2 — Veces que la caja abrió la gaveta para un retiro o un corte que no se hizo (F8 o F7 y Esc, o recargar a
   * medio conteo). No depende del sensor: la caja anota la orden antes de abrir. Ausente = ninguna.
   */
  gaveta_sin_acto?: number;
  /** `[PDV.SEG]` G3 — Veces que la caja anotó que el sensor de la gaveta dejó de avisar. Ausente = ninguna. */
  gaveta_sensor_caido?: number;
  /** `[PDV.SEG]` S15 — Tickets devueltos en la caja (D9, con supervisor) y su importe con impuestos. Ausentes = ninguno. */
  tickets_devueltos?: number;
  devuelto_con_impuestos?: number;
  /** `[PDV.SEG]` S15 — Copias impresas de un ticket (de la segunda impresión en adelante). Ausente = ninguna. */
  reimpresiones?: number;
  /** `[PDV.ESP]` De los cancelados y quitados, cuántos eran de un ticket que estuvo en espera. Ya están contados ahí. Ausente = ninguno. */
  incidentes_de_espera?: number;
  /** `[PDV.ESP]` Tickets que se pusieron en espera y siguen sin cobrarse ni cancelarse. Ausente = ninguno. */
  esperas_sin_cobrar?: number;
  retiros: number;
  retirado: number;
  /** El último acto de la cajera en el periodo (hora de la caja, ISO). */
  ultimo_evento: string;
}

/** Un acto que es excepción, para recorrer las cifras de {@link ExcepcionesCajera} hasta su ticket. */
export interface ExcepcionCaja {
  warehouse_code: string;
  actor: string;
  practica: boolean;
  /** `renglon_quitado` (con supervisor o corrección de 15 s), `ticket_cancelado` o `gaveta_abierta` sin orden o sin su acto. */
  kind: 'renglon_quitado' | 'ticket_cancelado' | 'gaveta_abierta' | 'gaveta_sensor' | 'ticket_devuelto' | 'ticket_impreso' | 'ticket_en_espera';
  occurred_at: string;
  folio: string | null;
  /** El motivo del renglón o del ticket. En la gaveta: `retiro` o `arqueo` si se abrió para eso y no se hizo; `null` si fue sin orden. En el sensor, su causa ({@link CausaSensorGaveta}). */
  motivo: string | null;
  /** `quitar` o `bajar` (uno), en renglones. */
  accion: string | null;
  correccion_inmediata: boolean;
  producto: string | null;
  /** Lo que salió del ticket: el renglón, un precio al bajar uno, o el ticket entero (cancelado o devuelto). `null` en la gaveta y en la copia. */
  importe_con_impuestos: number | null;
  /** `[PDV.SEG]` S15 — En `ticket_impreso`, el número de copia (1 en adelante). Ausente en los demás. */
  copia?: number | null;
  /** `[PDV.ESP]` El renglón o el ticket era de uno que estuvo en espera. Ausente = no. */
  de_espera?: boolean;
  /** `[PDV.QR]` Quién autorizó, por nombre; `null` si nadie lo comprobó. Ausente = el acto no pide autorización. */
  autorizo?: string | null;
  /** Quién comprobó esa autorización: la central, la caja sin red, o nadie. */
  autorizacion_comprobada?: 'central' | 'caja' | 'nadie';
  /** `[PDV.DIS]` La caja dice que se autorizó desde otro lugar. Ausente = no. */
  a_distancia?: boolean;
}

/** Tope de actos de detalle por respuesta; si hay más, `excepciones_completas` es `false` y la pantalla lo dice. */
export const EXCEPCIONES_CAJA_TOPE = 1000;

export interface ExcepcionesCajaRespuesta {
  /** Fechas de México, `YYYY-MM-DD`, inclusivas. */
  desde: string;
  hasta: string;
  cajeras: ExcepcionesCajera[];
  /** Los actos de excepción del periodo, del más nuevo al más viejo, hasta {@link EXCEPCIONES_CAJA_TOPE}. */
  excepciones: ExcepcionCaja[];
  excepciones_completas: boolean;
  generated_at: string;
  /** La edad del libro: cuándo llegó a la central el último evento de las sucursales pedidas. */
  freshness: Freshness;
}

/**
 * `[PDV.AUT]` AUT.2 R2 — Los cortes de la caja de la Suite por cajera, del acto `corte` de su libro. La cajera es quien
 * abrió el turno (`payload.cajera`, DT3), no quien contó. El dinero es EFECTIVO FÍSICO en MXN: lo que hay en la gaveta
 * ya trae dentro el impuesto que se cobró, así que no se separa.
 *
 * La diferencia es contado − esperado: `faltante` suma las negativas (en positivo) y `sobrante` las positivas, por
 * separado. Una suma neta escondería un faltante tapado por un sobrante.
 */
export interface CortesCajera {
  warehouse_code: string;
  actor: string;
  nombre: string | null;
  practica: boolean;
  cortes: number;
  cortes_con_diferencia: number;
  /** Cortes sin lo esperado en el libro: no se pueden comparar, y se dicen, no se cuentan como cuadrados. */
  cortes_sin_esperado: number;
  faltante: number;
  sobrante: number;
  /** El último corte de la cajera en el periodo (hora de la caja, ISO). */
  ultimo_corte: string;
}

/** Un corte, para recorrer las cifras de {@link CortesCajera} hasta el acto. */
export interface CorteCaja {
  warehouse_code: string;
  /** La cajera del turno. */
  actor: string;
  /** Quien contó la gaveta (puede ser otra persona). */
  contado_por: string;
  practica: boolean;
  occurred_at: string;
  contado: number;
  esperado: number | null;
  /** contado − esperado; negativa, faltó dinero. `null` si el corte no trae lo esperado. */
  diferencia: number | null;
  /** `[RD.CAJA.5]` Sólo en el corte de una ruta. Ausente = es de la caja de tienda. */
  ruta?: CorteDeRuta;
}

/** `[RD.CAJA.5]` Lo que el corte de una ruta dice de más: quién lo recibió y si apareció la mercancía devuelta. */
export interface CorteDeRuta {
  /** «Ruta 21». `null` si el equipo no pudo leerla. */
  nombre: string | null;
  /** El usuario de quien supervisa y recibió. `null` = nadie, o un PIN que no se comprobó (`sin_comprobar`). */
  recibio: string | null;
  sin_comprobar: boolean;
  /** Tickets devueltos cuya mercancía no vio quien recibió. */
  devueltos_sin_mercancia: number;
}

/** Tope de cortes de detalle por respuesta; si hay más, `cortes_completos` es `false` y la pantalla lo dice. */
export const CORTES_CAJA_TOPE = 500;

export interface CortesCajaRespuesta {
  /** Fechas de México, `YYYY-MM-DD`, inclusivas, sobre la hora del corte. */
  desde: string;
  hasta: string;
  cajeras: CortesCajera[];
  /** Los cortes del periodo, del más nuevo al más viejo, hasta {@link CORTES_CAJA_TOPE}. */
  cortes: CorteCaja[];
  cortes_completos: boolean;
  generated_at: string;
  freshness: Freshness;
}

/**
 * `[PDV.AUT]` AUT.3 — El aviso y el máximo de efectivo en la gaveta (ley 5: un dato con dueño y vigencia, no un número
 * en el código). Efectivo físico en pesos. El aviso pide un retiro; el máximo frena el siguiente ticket hasta hacerlo.
 */
export interface LimiteGaveta {
  id: string;
  aviso: number;
  maximo: number;
  moneda: 'MXN';
  /** `caja`: la regla de este equipo, que gana sobre la de la sucursal. */
  alcance: 'sucursal' | 'caja';
  /** `YYYY-MM-DD`, inclusivo. */
  vigente_desde: string;
  /** `YYYY-MM-DD`, EXCLUSIVO (el primer día que ya no rige); null = sigue vigente. */
  vigente_hasta: string | null;
}

/** `GET commercial/pos/cash-limits/current`: el límite que rige hoy (México) para un equipo; null si nadie lo ha fijado. */
export interface LimiteGavetaRespuesta {
  device_id: string;
  warehouse_code: string;
  /** El día (México, `YYYY-MM-DD`) para el que se buscó la regla vigente. */
  fecha: string;
  limite: LimiteGaveta | null;
  generated_at: string;
  /** La regla es de la Suite y se lee al momento (no pasa por una ingesta): su edad es la de esta lectura. */
  freshness: Freshness;
}

/**
 * `[PDV.AUT]` AUT.3 R2 — En qué está una regla del límite de gaveta, el día de la consulta (México):
 *  · `rige`: cuenta hoy;
 *  · `termino`: rigió y dejó de regir (se fijó otra, o se quitó);
 *  · `anulada`: se cambió el mismo día en que empezó, así que nunca rigió sola.
 */
export type EstadoReglaGaveta = 'rige' | 'termino' | 'anulada';

/** Una regla del límite de gaveta, con su dueño: para la pantalla que las fija, no para la caja. */
export interface ReglaGaveta {
  id: string;
  /** null: la regla de toda la sucursal. */
  device_id: string | null;
  /** El nombre de la caja («Caja 2»), si la regla es de una caja. */
  caja: string | null;
  aviso: number;
  maximo: number;
  moneda: 'MXN';
  /** `YYYY-MM-DD`, inclusivo. */
  vigente_desde: string;
  /** `YYYY-MM-DD`, EXCLUSIVO; null = sigue vigente. */
  vigente_hasta: string | null;
  estado: EstadoReglaGaveta;
  fijada_por: string;
  motivo: string;
  /** ISO, cuándo se guardó. */
  fijada_el: string;
  terminada_por: string | null;
  anulada_por: string | null;
  motivo_anulacion: string | null;
}

/** Una sucursal que la persona alcanza, con sus cajas vivas y todas sus reglas (la más nueva primero). */
export interface SucursalLimitesGaveta {
  warehouse_code: string;
  nombre: string;
  cajas: Array<{ device_id: string; label: string }>;
  reglas: ReglaGaveta[];
}

/** `GET commercial/pos/cash-limits`: las reglas de las sucursales que la persona alcanza. */
export interface LimitesGavetaRespuesta {
  /** El día (México, `YYYY-MM-DD`) con que se calculó el estado de cada regla. */
  fecha: string;
  sucursales: SucursalLimitesGaveta[];
}

/** `POST commercial/pos/cash-limits`: fija una regla desde hoy. Reemplaza la que regía para el mismo alcance. */
export interface FijarLimiteGaveta {
  /** UUID que genera la pantalla: repetir el envío no crea dos reglas. */
  id: string;
  warehouse_code: string;
  /** null: para toda la sucursal. */
  device_id: string | null;
  aviso: number;
  maximo: number;
  motivo: string;
}

/** Lo que pasó al fijar o quitar una regla. `reemplazo`: la que regía antes y cómo quedó. */
export interface LimiteGavetaGuardado {
  regla: ReglaGaveta | null;
  reemplazo: { id: string; estado: 'termino' | 'anulada' } | null;
  /** false: ese mismo envío ya se había guardado (se devolvió lo guardado). */
  nuevo: boolean;
}

/** El cuerpo JSON de la API tiene tope (2 MB); se deja margen para el sobre. */
export const LOTE_CAJA_MAX_BYTES = 1_500_000;

/**
 * Parte los eventos en lotes de a lo más `LOTE_CAJA_MAX` eventos y `maxBytes` de JSON, en el orden en que vienen. Un
 * evento que solo ya pasa del tope va en un lote propio: la central lo nombrará y la caja lo conservará.
 */
export function partirEnLotes<T>(eventos: T[], maxBytes = LOTE_CAJA_MAX_BYTES, maxEventos = LOTE_CAJA_MAX): T[][] {
  const lotes: T[][] = [];
  let actual: T[] = [];
  let bytes = 2;
  for (const e of eventos) {
    const b = new TextEncoder().encode(JSON.stringify(e)).length + 1;
    if (actual.length && (actual.length >= maxEventos || bytes + b > maxBytes)) { lotes.push(actual); actual = []; bytes = 2; }
    actual.push(e);
    bytes += b;
  }
  if (actual.length) lotes.push(actual);
  return lotes;
}

// ── `[PDV.VAL]` R1b · La factura por QR: lo que la página pública sabe de un ticket ──────────────────────────────

/**
 * La respuesta de la consulta pública por el código del QR. Sólo lo que trae el papel (S4 del anexo de la factura por
 * QR): nunca los artículos, la cajera ni el cliente.
 *
 *  · `practica`: el ticket es de la caja de práctica: no se puede facturar.
 *  · `por_confirmar`: es real, pero la Suite todavía no sabe si Kepler ya lo tiene y si ya tiene factura (R0, C1).
 */
export interface FacturaPorQrTicket {
  /** El nombre de la sucursal, nunca su número. */
  sucursal: string;
  /** `YYYY-MM-DD`, en México. */
  fecha: string;
  total_con_impuestos: number;
  estado: 'practica' | 'por_confirmar';
  /**
   * R1c: `disponible`, `ya_tiene` (ya se pidió; no se dice con qué datos, S4) o `vencida` (pasó el día siguiente, D4 b).
   * S16: `devuelto` = la cajera devolvió el ticket (`ticket_devuelto`): ya no hay venta que facturar. Gana sobre las otras.
   */
  solicitud: 'disponible' | 'ya_tiene' | 'vencida' | 'devuelto';
  /** R1c: la cajera puso a un cliente con RFC en el ticket: basta un botón. No se dice quién (S4). */
  cliente_en_ticket: boolean;
}

/** R1c: lo que manda la página. Vacío (sólo el aviso) = a nombre del cliente del ticket; sólo `rfc` = un RFC que ya facturó. */
export interface PedidoFacturaQrBody {
  /** S9: el aviso de privacidad se mostró y se aceptó antes de enviar. */
  aviso_aceptado: boolean;
  rfc?: string;
  razon_social?: string;
  regimen_fiscal?: string;
  uso_cfdi?: string;
  codigo_postal?: string;
  correo?: string;
  /**
   * R1d: «Guardar mis datos para mis próximas compras». Queda como solicitud en el pedido: el alta la confirma la sucursal
   * (R2/R3), nunca la página sola. Pide `celular`.
   */
  registrar?: boolean;
  /** R1d: el celular del cliente, como lo teclee (10 dígitos de México; se aceptan espacios, guiones y el +52). */
  celular?: string;
}

/**
 * R1c: `recibido` (el pedido quedó; nunca se repiten los datos, S4) o `faltan_datos` (ese RFC no ha facturado con nosotros:
 * hay que escribir los cinco datos).
 */
/**
 * R1d: los catálogos del SAT que la página pública necesita para el cliente nuevo (régimen y uso del CFDI), los mismos de
 * Alta de clientes (`catalogos-sat.ts`). Datos públicos del SAT; sólo se entregan con un código de ticket válido.
 */
export interface FacturaQrCatalogos {
  regimenes: RegimenFiscalOpcion[];
  usos_cfdi: UsoCfdiOpcion[];
}

/**
 * R1d: el celular como lo teclean (`353 123 4567`, `+52 1 353-123-4567`) a sus 10 dígitos de México; `null` si no los tiene.
 * Liberal en la forma (Postel), nunca adivina: con otro largo, no es un celular de México.
 */
export function celularDeMexico(t: unknown): string | null {
  let d = String(t ?? '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('521')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('52')) d = d.slice(2);
  return /^\d{10}$/.test(d) ? d : null;
}

/**
 * F5 por celular (R3 de la factura por QR): la caja encuentra al cliente registrado por su celular sin guardar el número.
 * El servidor manda la huella (SHA-256 de este texto) de cada teléfono de la ficha de Alta de clientes y la caja calcula la
 * de los 10 dígitos que se teclean. La cajera no ve teléfonos (decisión de Edgar, PDV.CLI). ⚠️ Un celular tiene pocos
 * dígitos: la huella lo saca de la vista y del equipo, pero no lo vuelve irrecuperable para quien se proponga adivinarlo.
 */
export const textoHuellaCelular = (celular10: string): string => `celular-v1:${celular10}`;

/** Una huella de celular y el cliente de la caja (`ClienteCaja.id`, el alta de la Suite) al que pertenece. */
export interface CelularDeCliente { huella: string; id: string }

export type PedidoFacturaQrResp =
  | { estado: 'recibido'; a_nombre_de: 'cliente_del_ticket' | 'rfc_conocido' | 'datos_escritos'; practica: boolean }
  | { estado: 'faltan_datos' };

// ── `[PDV.VAL]` R2 · La bandeja de la sucursal: los pedidos de factura que llegan del QR ────────────────────────────

/**
 * El estado de un pedido en la bandeja, DERIVADO (nunca guardado a mano, ley 3): «facturado» lo dice el testigo del SAT
 * (`fiscal.cfdis`), no un clic.
 *  · `por_facturar`: nadie ha dado el folio fiscal de su factura.
 *  · `por_confirmar`: quien factura dio el folio fiscal y el CFDI todavía no llega a la Suite (se carga varias veces al día).
 *  · `facturado`: el CFDI llegó, vigente, emitido al RFC del pedido.
 *  · `no_cuadra`: el CFDI llegó pero es de otro RFC o está cancelado: hay que revisar el folio.
 *  · `vencido`: pasó el plazo (D4 b) sin folio fiscal; se atiende en el mostrador, como hoy.
 *  · `devuelto` (S16): la cajera devolvió el ticket antes de que nadie diera su folio fiscal: ya no se factura.
 *    Si se devolvió DESPUÉS de facturarse, el estado lo sigue diciendo el CFDI y `devuelto: true` avisa que falta la nota
 *    de crédito en Kepler.
 */
export type EstadoPedidoFactura = 'por_facturar' | 'por_confirmar' | 'facturado' | 'no_cuadra' | 'vencido' | 'devuelto';

/** El folio fiscal (UUID) de un CFDI, como lo muestra Kepler o el PDF (mayúsculas o minúsculas). */
export const UUID_CFDI = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lo que dice el testigo del CFDI que dieron, ya leído con la norma fiscal. `null` = todavía no llega a la Suite. */
export interface CfdiDelPedido {
  uuid: string;
  capturado_por: string;
  capturado_at: string;
  /** El CFDI en `fiscal.cfdis`: su receptor, su total y si vale (vigente según `normaFiscalDelCfdi`). */
  testigo: { receptor_rfc: string; total: number; vigente: boolean } | null;
}

export function estadoDelPedidoFactura(
  p: { rfc: string; vence_at: string; cfdi: CfdiDelPedido | null; devuelto?: boolean }, ahora: Date,
): EstadoPedidoFactura {
  if (p.cfdi) {
    if (!p.cfdi.testigo) return 'por_confirmar';
    return p.cfdi.testigo.vigente && p.cfdi.testigo.receptor_rfc.toUpperCase() === p.rfc.toUpperCase() ? 'facturado' : 'no_cuadra';
  }
  if (p.devuelto) return 'devuelto';
  return ahora.getTime() > new Date(p.vence_at).getTime() ? 'vencido' : 'por_facturar';
}

/** Un pedido en la bandeja de la sucursal: el ticket, los datos para facturar y el registro que pidió el cliente. */
export interface PedidoFacturaSucursal {
  id: string;
  warehouse_code: string;
  folio: string;
  /** Fecha del ticket, `YYYY-MM-DD` de México. */
  fecha: string;
  /** Total del ticket, MXN con impuestos. */
  total_con_impuestos: number;
  practica: boolean;
  rfc: string;
  razon_social: string;
  regimen_fiscal: string;
  uso_cfdi: string;
  codigo_postal: string;
  correo: string | null;
  origen_datos: 'cliente_del_ticket' | 'ultimo_cfdi' | 'capturado';
  /** R1d.2: pidió guardar sus datos para sus próximas compras, con su celular. */
  registrar: boolean;
  celular: string | null;
  pedido_at: string;
  vence_at: string;
  cfdi: CfdiDelPedido | null;
  /** S16: el ticket se devolvió en la caja (`ticket_devuelto` del mismo ticket, en el libro). */
  devuelto?: boolean;
  estado: EstadoPedidoFactura;
  /**
   * Mientras está `por_facturar`: los CFDI vigentes que se emitieron a ese RFC desde que llegó el pedido y que no son de otro
   * pedido. La bandeja los propone ("¿es ésta?"): lo que el sistema ya sabe no se teclea. Se elige por su folio fiscal,
   * nunca por el importe; el total va al lado como control.
   */
  candidatos: { uuid: string; total: number; fecha: string }[];
  /**
   * R3 (D3 b): la solicitud de Alta de clientes más reciente de ese RFC que no está cancelada, de cualquier fecha. La
   * bandeja la muestra en vez del botón «Registrar cliente», para no pedir dos veces el alta del mismo RFC. Se liga por
   * el RFC, que es la identidad fiscal; `null` si ese RFC no tiene solicitud viva.
   */
  alta?: { folio: string; estado: EstadoSolicitudAlta; kepler_clave: string | null } | null;
}

/** Cuántos días atrás trae la bandeja lo ya resuelto (facturados y vencidos), para el historial. Lo pendiente, todo. */
export const DIAS_HISTORIAL_PEDIDOS = 7;

export interface PedidosFacturaRespuesta {
  pedidos: PedidoFacturaSucursal[];
  generated_at: string;
  /** La edad del testigo: cuándo llegó a la Suite el último CFDI emitido. Sin esa edad, «por confirmar» no se entiende. */
  freshness: Freshness;
}

/** Lo que manda quien factura: el folio fiscal del CFDI que timbró Kepler para ese pedido. */
export interface CfdiDelPedidoBody {
  uuid: string;
}
