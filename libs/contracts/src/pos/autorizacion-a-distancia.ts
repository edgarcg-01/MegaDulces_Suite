/**
 * `[PDV.DIS]` DL — Autorizar en la caja sin estar en la tienda (decisiones D1–D5 de Edgar, 2026-12-26).
 *
 * La caja pide, al jefe de zona le llega qué se pide, dónde y cuánto, y contesta con su teléfono registrado. La respuesta
 * va FIRMADA con la misma llave que firma el QR de `[PDV.QR]`, sobre el texto exacto que la pantalla le mostró: si alguien
 * cambia el monto o los renglones después de pedir, la firma ya no corresponde.
 *
 * El contenido se guarda y se firma como TEXTO, no como objeto: `jsonb` reordena las llaves y la firma dejaría de cuadrar.
 */
import type { ActoAutorizable } from './autorizacion-caja';

/** D1 — Todo menos el retiro, donde alguien se lleva el efectivo y tiene que estar presente. Lista CERRADA, igual a la de la base: tampoco lo que firma la caja de ruta (`carga`, `regreso`). */
export const ACTOS_A_DISTANCIA = ['quitar', 'bajar', 'cancelar', 'devolver', 'apertura', 'corte'] as const satisfies readonly ActoAutorizable[];
export type ActoADistancia = (typeof ACTOS_A_DISTANCIA)[number];
export const seAutorizaADistancia = (a: string): a is ActoADistancia => (ACTOS_A_DISTANCIA as readonly string[]).includes(a);

/** D3 — Lo que dura una solicitud sin respuesta. */
export const VIGENCIA_SOLICITUD_S = 300;
/** D2 — Al jefe de zona le llega de inmediato; a Dirección General, pasado este tiempo. */
export const ESCALA_A_DIRECCION_S = 60;

export const MAX_RENGLONES_SOLICITUD = 30;

/** Lo que la caja cuenta de lo que pide. El monto es en pesos y CON impuestos (en apertura y corte, el efectivo contado). */
export interface DetalleSolicitud {
  monto: number;
  motivo: string | null;
  folio: string | null;
  /** Un texto por renglón: cantidad con su unidad, producto e importe con impuestos. */
  renglones: string[];
  /** El ticket estuvo en espera: Prevención lo revisa aparte. */
  de_espera: boolean;
}

/** Lo que se firma y lo que ve quien autoriza. La sucursal, la cajera y la hora las pone la central, no la caja. */
export interface ContenidoSolicitud extends DetalleSolicitud {
  v: 1;
  acto: ActoADistancia;
  warehouse_code: string;
  caja: string | null;
  cajera: string;
  /** Su nombre, si la Suite lo tiene: el usuario no siempre dice quién es. */
  cajera_nombre: string | null;
  /** Los renglones que no cupieron en la lista: se dice, no se esconde. */
  renglones_de_mas: number;
}

export type DecisionADistancia = 'autorizar' | 'rechazar';

/** Lo que firma el teléfono. `contenido` va tal cual llegó de la central. */
export const mensajeDeRespuesta = (id: string, decision: DecisionADistancia, contenido: string): string =>
  ['MDR1', id.toLowerCase(), decision, contenido].join('|');

export function leerContenido(texto: string): ContenidoSolicitud | null {
  try {
    const c = JSON.parse(texto) as ContenidoSolicitud;
    return c?.v === 1 && seAutorizaADistancia(c.acto) && typeof c.monto === 'number' && Array.isArray(c.renglones) ? c : null;
  } catch { return null; }
}

/** Ningún estado se queda sin salida: `pendiente` termina en cualquiera de los otros cuatro, por sí sola a los 5 minutos. */
export type EstadoSolicitud = 'pendiente' | 'autorizada' | 'rechazada' | 'anulada' | 'vencida';

export const MOTIVOS_NO_PIDE = ['apagada', 'acto_presencial', 'sin_quien'] as const;
export type MotivoNoPide = (typeof MOTIVOS_NO_PIDE)[number];
export const TEXTO_NO_PIDE: Record<MotivoNoPide, string> = {
  apagada: 'En esta sucursal todavía no se autoriza a distancia. Usa el QR o el PIN de quien autoriza.',
  acto_presencial: 'El retiro lo recibe alguien en la tienda: usa su QR o su PIN.',
  sin_quien: 'Ni el jefe de zona ni Dirección han registrado su teléfono. Usa el QR o el PIN de quien autoriza en la tienda.',
};

export const MOTIVOS_NO_CONTESTA = ['no_existe', 'vencida', 'ya_contestada', 'sin_telefono', 'firma_mala', 'misma_persona', 'no_te_toca'] as const;
export type MotivoNoContesta = (typeof MOTIVOS_NO_CONTESTA)[number];
export const TEXTO_NO_CONTESTA: Record<MotivoNoContesta, string> = {
  no_existe: 'Esa solicitud ya no existe.',
  vencida: 'La solicitud ya venció. Si todavía la necesitan, la caja la pide otra vez.',
  ya_contestada: 'Esa solicitud ya se cerró.',
  sin_telefono: 'Este teléfono no está registrado para autorizar. Regístralo en «Autorizar en caja».',
  firma_mala: 'La respuesta no corresponde a lo que pidió la caja. Actualiza la lista y vuelve a revisarla.',
  misma_persona: 'Tú pediste esta autorización: la contesta otra persona.',
  no_te_toca: 'Esta solicitud no te toca: es de otra zona o ya no tienes el permiso.',
};

// ── Lo que viaja ──
export interface PedirADistancia {
  /** Lo pone la caja: repetir el envío no abre otra solicitud. */
  id: string;
  warehouse_code: string;
  device_id: string | null;
  acto: ActoAutorizable;
  detalle: DetalleSolicitud;
}
/** La solicitud como la ve la caja que la pidió. */
export interface SolicitudEnCaja {
  id: string;
  estado: EstadoSolicitud;
  /** A quién le llegó hasta ahora, por su nombre. */
  a_quien: string[];
  /** Quién contestó, cuando ya contestaron. */
  contesto: { username: string; nombre: string | null } | null;
  /** Con la hora de la central: la caja cuenta lo que falta sin depender de su reloj. */
  vence_en_s: number;
}
export type RespuestaPedir = ({ ok: true } & SolicitudEnCaja) | { ok: false; motivo: MotivoNoPide; mensaje: string };

/** La solicitud como la ve quien puede contestarla. */
export interface SolicitudPorContestar {
  id: string;
  contenido: string;
  estado: EstadoSolicitud;
  pedida_at: string;
  vence_en_s: number;
  /** Cuántas autorizaciones a distancia ha pedido hoy esa cajera, con ésta. */
  pedidas_hoy: number;
  contesto: { username: string; nombre: string | null; at: string } | null;
}
export interface SolicitudesDeCaja {
  pendientes: SolicitudPorContestar[];
  cerradas_hoy: SolicitudPorContestar[];
  /** De qué sucursales me llegan, por mi puesto, entre las que ya lo tienen prendido. Vacío: a mí no me llega ninguna. */
  me_llegan_de: string[];
  generated_at: string;
  /** De cuándo es la lista: se lee directo de la central, sin copia. */
  data_as_of: string;
}

/** Autorizar a distancia en una sucursal: prendido o apagado, quién lo cambió y a quién le llegarían hoy las solicitudes. */
export interface InterruptorADistancia {
  warehouse_code: string;
  enabled: boolean;
  desde: string | null;
  por: string | null;
  motivo: string | null;
  /** Con su teléfono registrado y permiso vigente. Vacío: nadie podría contestar. */
  zona: string[];
  direccion: string[];
}
export interface CambiarInterruptor { warehouse_code: string; enabled: boolean; motivo: string }

export interface ContestarADistancia {
  decision: DecisionADistancia;
  key_code: string;
  /** Firma ECDSA P-256 (r‖s) de `mensajeDeRespuesta`, en base 32. */
  firma: string;
}
export type RespuestaContestar =
  | { ok: true; estado: 'autorizada' | 'rechazada' }
  | { ok: false; motivo: MotivoNoContesta; mensaje: string; contesto?: { username: string; nombre: string | null } | null; estado?: EstadoSolicitud };

// ── Lo que ve Prevención ──
/** Qué anotó la caja con esa autorización. `sin_acto`: todavía nada; una caja sin internet sube su libro después. */
export type EnElLibro = 'igual' | 'otro_importe' | 'otro_acto' | 'repetida' | 'sin_acto';
export interface AutorizacionADistancia {
  id: string;
  warehouse_code: string;
  pedida_at: string;
  acto: ActoADistancia;
  cajera: string;
  cajera_nombre: string | null;
  caja: string | null;
  /** Lo que se pidió autorizar: con impuestos si es mercancía; efectivo contado si es apertura o corte. */
  monto: number;
  motivo: string | null;
  folio: string | null;
  renglones: string[];
  renglones_de_mas: number;
  de_espera: boolean;
  estado: EstadoSolicitud;
  contesto: { username: string; nombre: string | null } | null;
  tardo_s: number | null;
  /** Sólo en las autorizadas: contra el libro de la caja, renglón por renglón. */
  en_el_libro: { que: EnElLibro; importe: number | null } | null;
}
/** Un acto que la caja dice autorizado a distancia y que ninguna solicitud autorizada respalda. */
export interface ActoSinSolicitud { warehouse_code: string; occurred_at: string; acto: string; cajera: string; importe: number | null; folio: string | null }
export interface TelefonoRegistrado { username: string; nombre: string | null; telefono: string; registrado_at: string; reemplazo: boolean }
export const TOPE_REPORTE_A_DISTANCIA = 500;
export interface ReporteADistancia {
  desde: string;
  hasta: string;
  solicitudes: AutorizacionADistancia[];
  /** `false`: hubo más de `TOPE_REPORTE_A_DISTANCIA` y la pantalla lo dice. */
  completas: boolean;
  sin_solicitud: ActoSinSolicitud[];
  telefonos: TelefonoRegistrado[];
  generated_at: string;
  /** Lo último que subieron las cajas de esas sucursales: contra eso se coteja. `null`: ninguna ha subido nada. */
  data_as_of: string | null;
}
