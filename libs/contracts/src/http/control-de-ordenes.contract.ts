/**
 * `[PQ.112.23]` **El control de las órdenes dentro de «Recibir compra»** (DR45, Edgar 2026-12-30): en qué va cada orden de
 * compra de la sucursal, vista por quien recibe. Viaja en `GET commercial/receiving/oc`; el detalle de lo ya hecho, en
 * `GET commercial/receiving/oc/:folio/entry`.
 */
import type { CantidadPorContar, CajasConFecha } from './recepcion-por-oc.contract';

/** En el orden en que se enseñan. */
export const ESTADOS_DE_LA_ORDEN = ['por_llegar', 'recibiendo', 'detenida', 'completada', 'cancelada'] as const;
export type EstadoDeLaOrden = (typeof ESTADOS_DE_LA_ORDEN)[number];

/**
 * Qué la detiene, o por qué ya se está recibiendo sin que nadie haya escaneado.
 *  · `con_vale`: Recepción ya capturó su vale; falta recibirla en la Suite.
 *  · `sin_vale`: se cerró la recepción y falta capturar su vale en Kepler.
 *  · `por_escribir`: se cerró y tiene vale; falta que su orden de entrada llegue a Kepler, y la Suite lo sigue intentando.
 *  · `a_mano`: se cerró y la Suite no escribe su orden de entrada (o Kepler la rechazó): la captura Recepción.
 *  · `vale_sin_entrada`: llegó con su vale hace días y no tiene orden de entrada.
 *  · `entrada_cancelada`: su orden de entrada se canceló en Kepler y la compra sigue viva.
 *  · `entro_con_otra`: su mercancía parece haber entrado ya con otras órdenes. Lo contesta Compras (DR46).
 * De las que se están recibiendo, qué falta para terminarlas (DR46):
 *  · `cambiar_de_orden`: lo escaneado entró con otra orden; se pasa a ésa.
 *  · `espera_a_otra`: comparte productos escaneados con una detenida por `entro_con_otra`.
 *  · `falta_escanear`: ya entró a Kepler y aquí faltan productos.
 *  · `falta_cerrar`: todo está escaneado.
 */
export type MotivoDeLaOrden =
  | 'con_vale' | 'sin_vale' | 'por_escribir' | 'a_mano' | 'vale_sin_entrada' | 'entrada_cancelada' | 'entro_con_otra'
  | 'cambiar_de_orden' | 'espera_a_otra' | 'falta_escanear' | 'falta_cerrar';

/** A quién le toca el siguiente paso. `tu`: a quien pregunta. `suite`: a nadie, el sistema lo sigue intentando. */
export interface LeTocaA {
  a: 'tu' | 'persona' | 'compras' | 'recepcion' | 'suite';
  /** De la persona, nombre e inicial: «Juan Carlos P.». */
  nombre: string | null;
}

/**
 * Cuánto va de lo que se espera, que es lo que dice su vale; sin vale, lo que entró a Kepler; sin eso, lo que se pidió. Un
 * producto cuenta cuando está COMPLETO: con una caja de 138 no va «1 de 1» (Edgar, 2026-12-30).
 */
export interface AvanceDeLaOrden {
  completos: number;
  productos: number;
  /** Los que tienen algo escaneado, completos o no, vengan o no en la orden. */
  escaneados: number;
  /** Los que están completos o de menos no cuentan aquí: se escaneó más de lo que se espera. */
  de_mas: number;
  /** En cajas, sólo si todo lo que se espera se cuenta en cajas completas. */
  cajas: { van: number; de: number } | null;
}

/** Lo que llegó contra lo que se pidió. Lo que no se puede comparar se cuenta aparte: no se da por igual. */
export interface ContraLoPedido {
  /** De los pedidos, cuántos llegaron con lo pedido o más. */
  llegaron: number;
  pedidos: number;
  de_menos: number;
  de_mas: number;
  sin_comparar: number;
}

/** Cuántos días atrás se ven las compras (lo mismo que se puede abrir para recibir). */
export const DIAS_DEL_CONTROL = 120;
/** De las completadas y las canceladas se cuentan y se listan las de estos días; las demás se encuentran buscando. */
export const DIAS_DE_LAS_CERRADAS = 30;

export type CuentaPorEstado = Record<EstadoDeLaOrden, number>;

/**
 * Por qué salió una orden al buscar: «Orden de entrada 0001163», «Trae Bombón», «Caja 4000000012: Bombón, caduca abr 2030».
 * ⛔ El mismo folio suele ser de una compra y de la orden de entrada de OTRA (569 de 648 en Padre Hidalgo, 2026-12-30): por eso
 * también se dice cuando fue el de la compra.
 */
export interface CoincidenciaDeLaOrden {
  con: 'compra' | 'vale' | 'entrada' | 'producto' | 'caja';
  texto: string;
  /** El folio del documento que coincidió. Ausente: no fue un documento, o contestó el servidor anterior. */
  folio?: string;
}

/** La orden de entrada de una compra completada. */
export interface EntradaDeLaOrden {
  folio: string;
  /** `AAAA-MM-DD`. */
  fecha: string;
  /** `true` si la escribió la Suite al cerrar la recepción; `false` si la capturó una persona en Kepler, aunque se recibiera aquí. */
  de_la_suite: boolean;
}

/** Un documento de Kepler de la compra. */
export interface DocumentoDeLaOrden {
  folio: string;
  /** `AAAA-MM-DD`. */
  fecha: string;
}

export interface ProductoDeLaEntrada {
  sku: string;
  nombre: string | null;
  /** Lo que entró, como lo cuenta quien recibe. `null` si la ficha no dice cómo se cuenta: queda `base`. */
  cantidad: CantidadPorContar | null;
  /** Lo que entró, en `unidad_base`. `null` en una compra cancelada: no entró nada. */
  base: number | null;
  unidad_base: string | null;
  /** Las cajas etiquetadas en la Suite, por fecha. Vacío si se recibió sin la Suite. */
  caducidades: CajasConFecha[];
}

/** Un producto que llegó distinto a lo pedido. */
export interface DiferenciaConLoPedido {
  sku: string;
  nombre: string | null;
  unidad_base: string | null;
  /** En unidad base. */
  pedido: number;
  llego: number;
  /** Como lo cuenta quien recibe; `null` si la ficha no lo permite. */
  pedido_en: CantidadPorContar | null;
  llego_en: CantidadPorContar | null;
  /** Lo que dice el vale, en unidad base; `null` si no lo trae. */
  en_vale: number | null;
}

/** Otra orden viva del mismo proveedor, para quien tiene el camión enfrente y su orden está cancelada. */
export interface OtraDelProveedor {
  folio: string;
  estado: EstadoDeLaOrden;
  dias: number;
  productos: number;
  avance: AvanceDeLaOrden | null;
  /** Por qué no avanza, y con cuáles órdenes tiene que ver: su botón es el mismo que en la lista. */
  motivo?: MotivoDeLaOrden | null;
  con?: string[];
  /** Los primeros productos que pide. */
  trae: string[];
}

/** `GET commercial/receiving/oc/:folio/entry?sucursal=` — una compra completada o cancelada, sólo para verla. Sin precios. */
export interface OrdenDeEntradaDetalle {
  sucursal: string;
  folio: string;
  doc_date: string;
  proveedor_nombre: string | null;
  estado: EstadoDeLaOrden;
  /** Los vales sin cancelar, del más viejo al más nuevo. */
  vales: DocumentoDeLaOrden[];
  /** Las órdenes de entrada sin cancelar. Una compra que llegó en partes tiene varias. */
  entradas: EntradaDeLaOrden[];
  /** Quién escaneó en la Suite; vacío si se recibió sin ella. */
  recibio: string[];
  /** Quién cerró la recepción en la Suite y cuándo (ISO-8601 en UTC). `null` con `recibio` lleno: se escaneó y nadie la cerró. */
  cerrada: { por: string; at: string } | null;
  productos: ProductoDeLaEntrada[];
  // [PQ.112.23] DR46. Ausentes: servidor anterior.
  contra_lo_pedido?: ContraLoPedido | null;
  de_menos?: DiferenciaConLoPedido[];
  de_mas?: DiferenciaConLoPedido[];
  /** Compras ya sabe que llegó distinta. */
  avisada?: boolean;
  /** Sólo de una cancelada: cuándo se canceló en Kepler, en hora de México (`AAAA-MM-DD HH:MM`), y las otras vivas del proveedor. */
  cancelada_at?: string | null;
  otras_del_proveedor?: OtraDelProveedor[];
}

// ── Una orden que no avanza: qué pasó y qué sigue (DR46, Edgar 2026-12-31) ───────────────────────────────────────

/** Un producto de esta orden que ya había entrado a Kepler con otra. */
export interface ProductoQueYaEntro {
  sku: string;
  nombre: string | null;
  unidad_base: string | null;
  /** Lo escaneado aquí. `null` si nadie lo escaneó: se compara lo que se pidió. */
  escaneado: { base: number; cajas: number; por_caja: number | null; sueltas: number } | null;
  /** Lo que entró con la otra orden, en unidad base. */
  en_kepler: number;
  oc: string;
  entrada: string;
  /** La orden donde también está escaneado, si lo está: es la misma mercancía contada dos veces. */
  repetido_en: string | null;
  /** Esta orden no lo pide. */
  fuera_de_oc: boolean;
}

/** `GET commercial/receiving/oc/:folio/stopped?sucursal=` */
export interface OrdenDetenidaDetalle {
  sucursal: string;
  folio: string;
  doc_date: string;
  proveedor_nombre: string | null;
  estado: EstadoDeLaOrden;
  motivo: MotivoDeLaOrden | null;
  /** Desde cuándo está así, ISO-8601 en UTC. */
  desde: string | null;
  le_toca: LeTocaA | null;
  /** Compras ya tiene el aviso. */
  avisada: boolean;
  vale: DocumentoDeLaOrden | null;
  cerrada: { por: string; at: string } | null;
  avance: AvanceDeLaOrden | null;
  /** Con qué órdenes entró, la que trae más productos primero. */
  con: Array<{ oc: string; entrada: string; fecha: string; productos: number }>;
  ya_entraron: ProductoQueYaEntro[];
  /** Lo que pide esta orden y no está entre lo escaneado. */
  pide: { total: number; escaneados: number; faltan: Array<{ sku: string; nombre: string | null }> };
  /** Quien pregunta puede contestar si es la misma mercancía. */
  puede_contestar: boolean;
}

/** `misma`: lo escaneado pasa a las órdenes con las que entró. `aparte`: es mercancía nueva y sigue su camino. */
export type RespuestaDeLaMercancia = 'misma' | 'aparte';

/**
 * `POST commercial/receiving/oc/:folio/same-goods` — ¿es la misma mercancía que ya entró? De una recepción cerrada contesta
 * Compras; de una abierta, quien la recibe.
 */
export interface MismaMercanciaRequest {
  sucursal: string;
  respuesta: RespuestaDeLaMercancia;
  request_key: string;
}
export interface MismaMercanciaResponse {
  respuesta: RespuestaDeLaMercancia;
  /** A qué órdenes pasó, y cuántos productos hay que contar otra vez en cada una porque no son los de Kepler. */
  a: Array<{ oc: string; productos: number; por_contar: number }>;
  /** Escaneados dos veces: se quitó el de esta orden. */
  repetidos: number;
}

/** `POST commercial/receiving/oc/:folio/later` — lo que falta viene después: la orden sigue abierta. */
export interface VieneDespuesRequest {
  sucursal: string;
  request_key: string;
}

/** `POST commercial/receiving/oc/notices` — llegó un camión y su orden no está. */
export interface AvisarCamionSinOrdenRequest {
  sucursal: string;
  /** De quién es, como lo diga quien recibe. */
  proveedor: string;
  request_key: string;
}
export const MAX_PROVEEDOR_DEL_AVISO = 80;

/** Algo de la recepción que espera a Compras. */
export interface EsperaACompras {
  /** La llave del renglón: el aviso, o la orden. */
  id: string;
  clase: 'entro_con_otra' | 'detenida' | 'no_llegaron' | 'llego_distinta' | 'camion_sin_orden';
  sucursal: string;
  oc_folio: string | null;
  proveedor_nombre: string | null;
  motivo: MotivoDeLaOrden | null;
  /** «faltan 68 cajas», «entró con las OC 0001169 y 0001279». */
  texto: string;
  /** ISO-8601 en UTC. */
  desde: string;
  /** Quién avisó; `null` si lo vio la Suite. */
  aviso_de: string | null;
}
export interface EsperanAComprasResponse {
  casos: EsperaACompras[];
}

/** `GET commercial/receiving/oc/:folio/document?sucursal=&kind=&document=` — un documento de la compra, sin precios. */
export type ClaseDeDocumento = 'compra' | 'vale' | 'entrada';
export interface DocumentoDeLaCompra {
  clase: ClaseDeDocumento;
  folio: string;
  fecha: string;
  proveedor_nombre: string | null;
  renglones: Array<{ sku: string; nombre: string | null; cantidad: CantidadPorContar | null; base: number | null; unidad_base: string | null; como_dice: string }>;
}
