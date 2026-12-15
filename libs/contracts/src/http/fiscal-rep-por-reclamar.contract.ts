/**
 * `[PGP.259]` **REP por reclamar, por proveedor** — `GET /fiscal/conciliacion/rep-por-reclamar`.
 *
 * Una factura recibida PPD vigente que **ya se pagó** y no tiene su complemento de pago (REP) en
 * ninguna de las dos fuentes: la réplica de ContPAQi (`analytics.v_rep_de_factura`, sin cancelar) y la
 * descarga del SAT de la Suite (`fiscal.cfdi_payment_links`). Sin REP, el IVA y el IEPS de esa factura
 * no se acreditan. La reclama Contabilidad (decisión de Edgar, 2026-12-14).
 *
 * **R2 (2026-12-14):** el pago se lee de Kepler: las aplicaciones (`kepler_ods.kdxf`) de un pago `X-D-25/26/60`
 * no cancelado a la entrada `X-A-20` ligada a la factura. Basta un pago, aunque sea parcial, para que se deba un
 * REP, y se debe hasta el día 5 del mes siguiente (`limiteDelRep`). Testigo: de las facturas que SÍ traen REP, a
 * 94 % se les encuentra el pago y en casi todas a menos de 7 días de la fecha que dice el propio REP (mediana 0).
 * - **vencida**: con pago y ya pasó su límite → se reclama.
 * - **por_vencer**: con pago, todavía dentro del plazo → se ve, no se reclama.
 * - **sin_ligar**: no está ligada a Kepler ni tiene egreso en ContPAQi: no se sabe si se pagó (ley 12), viaja aparte.
 * - sin pago (con saldo, o saldada sólo con notas de crédito): no se debe REP; sólo se cuenta.
 *
 * **R3 (2026-12-15):** segundo testigo del pago, la póliza de EGRESO de ContPAQi que trae asociado el UUID de la
 * factura. Cubre lo que Kepler no ve (gastos que no entran como X-A-20, facturas que la liga no alcanza). Donde hay
 * los dos, coinciden a 7 días o menos en 236 de 237 (mediana 0). Kepler manda cuando existe; `pago_fuente` dice cuál.
 *
 * Montos en pesos, tal como los timbró el proveedor: `total` lleva impuestos; `iva` e `ieps` son los
 * trasladados de la factura (`null` = la factura no trae el desglose). Sólo se suman facturas en MXN.
 */

/** Dónde está la factura respecto de su pago en Kepler. */
export type FiscalEstadoRepDto = 'vencida' | 'por_vencer' | 'sin_ligar';

export interface FiscalFacturaSinRepDto {
  uuid: string;
  /** Fecha de la factura, `YYYY-MM-DD` en hora de México. */
  fecha: string;
  /** Días desde la fecha de la factura hasta hoy. */
  dias: number;
  serie_folio: string | null;
  moneda: string;
  /** Con impuestos. */
  total: number;
  iva: number | null;
  ieps: number | null;
  estado: FiscalEstadoRepDto;
  /** Documentos de Kepler ligados, `sucursal-subtipo-folio`; `null` si no está ligada. */
  documentos: string | null;
  /** Primer pago (`YYYY-MM-DD`): el de Kepler o, si Kepler no lo ve, el egreso de ContPAQi; `null` si está sin ligar. */
  primer_pago: string | null;
  /** De dónde sale `primer_pago`; `null` si está sin ligar. */
  pago_fuente: 'kepler' | 'contpaqi' | null;
  /** Hasta cuándo debe el proveedor el REP de ese pago; `null` si está sin ligar. */
  limite_rep: string | null;
  /** Día del último reclamo vivo que incluyó esta factura; `null` = nunca se reclamó. */
  reclamada_el: string | null;
}

/** El último reclamo vivo a un proveedor (`fiscal.rep_claims`). */
export interface FiscalReclamoRepDto {
  id: string;
  claimed_on: string;
  /** Usuario que lo marcó; `null` si ya no existe. */
  claimed_by: string | null;
  /** Cuántas facturas pidió ese reclamo. */
  facturas: number;
}

export interface FiscalProveedorRepDto {
  emisor_rfc: string;
  emisor_nombre: string | null;
  /** Fecha del último REP que se le vio a este proveedor, en cualquiera de las dos fuentes; `null` = nunca. */
  ultimo_rep: string | null;
  /** Facturas pagadas sin REP, la más vieja primero. */
  facturas: FiscalFacturaSinRepDto[];
  /** Suma de las facturas en MXN; las de otra moneda se cuentan en `fuera_de_suma`. */
  total: number;
  iva: number;
  ieps: number;
  /** Facturas sin desglose de impuestos (su IVA/IEPS no entra en la suma). */
  sin_desglose: number;
  fuera_de_suma: number;
  dias_mas_vieja: number;
  /** El último reclamo vivo; `null` = nunca se le reclamó. */
  reclamo: FiscalReclamoRepDto | null;
  /** Facturas de la lista que ningún reclamo vivo ha pedido todavía. */
  sin_reclamar: number;
}

export interface FiscalRepPorReclamarDto {
  desde: string;
  hoy: string;
  /** Vencidas sin REP, por proveedor: el de más impuestos en juego primero. Es lo que se reclama. */
  proveedores: FiscalProveedorRepDto[];
  /** Con pago y todavía dentro del plazo: se ven, no se reclaman. */
  por_vencer: FiscalProveedorRepDto[];
  /** Sin REP, sin ligar a Kepler y sin egreso en ContPAQi: no se sabe si se pagaron. Mismo formato, aparte. */
  sin_ligar: FiscalProveedorRepDto[];
  /** Sin REP, sin pago en Kepler ni egreso en ContPAQi (con saldo, o saldadas con notas): no se debe REP. Sólo se cuentan. */
  sin_pago: number;
  /** Hasta cuándo sabe cada fuente de REP (`YYYY-MM-DD`); `null` = la fuente no existe en esta base. */
  fuentes: {
    replica_contpaqi_hasta: string | null;
    descarga_sat_hasta: string | null;
    /** `false` = la base no tiene las pólizas de ContPAQi: el pago se leyó sólo de Kepler (se declara, ley 12). */
    egresos_contpaqi: boolean;
  };
}

/** `POST /fiscal/conciliacion/rep-por-reclamar/reclamar` — permiso `FISCAL_REP_RECLAMAR`. */
export interface FiscalReclamarRepDto {
  emisor_rfc: string;
  /** Las facturas que se le piden, como las muestra la lista. */
  uuids: string[];
  note?: string | null;
}

/** `POST /fiscal/conciliacion/rep-por-reclamar/deshacer` — permiso `FISCAL_REP_RECLAMAR`. */
export interface FiscalDeshacerReclamoRepDto {
  id: string;
  /** Por qué se deshace; obligatorio. */
  note: string;
}

export interface FiscalReclamoHechoDto {
  reclamo: FiscalReclamoRepDto;
  /** `true` si ese proveedor ya estaba reclamado hoy: no se duplicó. */
  ya_existia: boolean;
}
