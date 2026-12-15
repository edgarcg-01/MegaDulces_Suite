/**
 * `[GP.16]` La devolución de un pedido cancelado a medio camino (FASE_GP D25; absorbe GP.4.3; UI.6 «Por regresar»).
 *
 * Kepler cancela un `U-D-40` (`kdm1.c43 = 'C'`) y borra sus renglones, pero si el pedido ya estaba en el piso de la
 * Suite (surtido, en carreta, checado con etiquetas, en posición de embarque o subiendo a una unidad), la mercancía
 * se queda ahí. «Por regresar» lista esos pedidos; la devolución los resuelve:
 *   abrir → regresar cada renglón a su lugar (o «todo regresado») → retirar etiquetas → cerrar (firma de quien lo
 *   regresó). Al cerrar se liberan la carreta y la posición y, si subía a una unidad abierta, se baja de ella.
 * Nada de esto escribe en Kepler.
 */

/** Por qué un pedido «por regresar» todavía no se puede abrir como devolución. `null` = se puede. */
export type DevolucionBloqueo =
  /** La ola sigue en surtido: quien coordina la cancela en la Fila de surtido primero. */
  | 'ola_en_surtido'
  /** Alguien lo está checando: que lo suelte o lo termine primero. */
  | 'en_checado';

/** Lo que el pedido cancelado tiene hoy en el piso. */
export interface DevolucionEnPiso {
  /** La ola de surtido y su estado (`en_surtido`, `surtida`, `cancelada`). */
  ola: { id: string; code: string; status: string } | null;
  /** Carretas ocupadas por el pedido (códigos `C07`…). */
  carretas: string[];
  /** El checado: su estado y cuántos bultos (etiquetas) tiene. */
  checado: { id: string; status: 'en_checado' | 'checado'; bultos: number; por: string | null } | null;
  /** Posiciones de embarque donde esperan sus bultos (`E01`…). */
  posiciones: string[];
  /** La unidad (carga abierta) a la que está asignado y cuántos bultos ya subieron. */
  unidad: { load_id: string; etiqueta: string; arriba: number } | null;
}

export interface DevolucionPorRegresar {
  order_id: string;
  order_code: string;
  kepler_sucursal: string;
  kepler_serie: number;
  kepler_folio: string;
  destino: string | null;
  /** Desde cuándo hay trabajo en piso (la ola o el checado más reciente). */
  desde: string | null;
  en_piso: DevolucionEnPiso;
  bloqueo: DevolucionBloqueo | null;
  /** El motivo del bloqueo, en palabras para el piso. */
  bloqueo_texto: string | null;
}

export interface DevolucionResumen {
  id: string;
  order_code: string;
  destino: string | null;
  status: 'abierta' | 'cerrada';
  abierta_por: string;
  abierta_at: string;
  renglones: number;
  resueltos: number;
  cerrada_por: string | null;
  cerrada_at: string | null;
}

export interface DevolucionPorRegresarResponse {
  warehouse: { id: string; code: string; nombre: string };
  /** Ventana: sólo trabajo en piso de los últimos N días. */
  dias: number;
  /** Hasta cuándo trae el ODS los pedidos de Kepler; `null` = no se pudo medir (la cancelación puede no verse aún). */
  kepler_al: string | null;
  pendientes: DevolucionPorRegresar[];
  abiertas: DevolucionResumen[];
  /** Las cerradas hoy (hora de México), para ver lo que ya se regresó. */
  cerradas_hoy: DevolucionResumen[];
}

export type DevolucionRenglonOrigen = 'checado' | 'surtido' | 'levantado' | 'sin_reparto';

export interface DevolucionRenglon {
  id: string;
  product_id: string;
  sku: string | null;
  producto: string | null;
  /** En la unidad base del surtido. `null` = no se sabe cuánto le tocaba a este pedido (tanda sin reparto). */
  cantidad: number | null;
  unidad: string | null;
  /** A dónde regresa (donde lo tomó el surtidor). `null` = sin lugar registrado. */
  lugar: string | null;
  origen: DevolucionRenglonOrigen;
  resultado: 'regresado' | 'faltante' | null;
  nota: string | null;
  resuelto_por: string | null;
  resuelto_at: string | null;
}

export interface DevolucionEtiqueta {
  etiqueta: string;
  codigo: string;
  /** Dónde espera hoy ese bulto (posición), o `null`. */
  posicion: string | null;
}

export interface Devolucion {
  id: string;
  warehouse_id: string;
  order_id: string;
  order_code: string;
  destino: string | null;
  status: 'abierta' | 'cerrada';
  abierta_por: string;
  abierta_at: string;
  en_piso: DevolucionEnPiso;
  renglones: DevolucionRenglon[];
  /** Las etiquetas que hay que retirar (los bultos del checado). Vacío = no se etiquetó. */
  etiquetas: DevolucionEtiqueta[];
  etiquetas_retiradas_por: string | null;
  etiquetas_retiradas_at: string | null;
  cerrada_por: string | null;
  cerrada_at: string | null;
  /** Si ya se puede cerrar y, si no, qué falta (en palabras). */
  puede_cerrar: boolean;
  faltan: string[];
}

export interface DevolucionAbrirDto {
  warehouse_id: string;
  order_id: string;
}

export interface DevolucionResolverDto {
  resultado: 'regresado' | 'faltante';
  /** Obligatoria para `faltante` (3+ letras): qué pasó con lo que no estaba. */
  nota?: string | null;
}

/** Lo que regresa el cierre: la devolución y lo que se liberó en la misma transacción. */
export interface DevolucionCerrarResponse {
  devolucion: Devolucion;
  carretas_liberadas: string[];
  posiciones_liberadas: number;
  /** La unidad de la que se bajó el pedido, o `null`. */
  bajado_de: string | null;
}
