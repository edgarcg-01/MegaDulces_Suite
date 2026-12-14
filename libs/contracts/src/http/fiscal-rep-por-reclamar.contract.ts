/**
 * `[PGP.259]` **REP por reclamar, por proveedor** — `GET /fiscal/conciliacion/rep-por-reclamar`.
 *
 * Una factura recibida PPD vigente que **ya se pagó** y no tiene su complemento de pago (REP) en
 * ninguna de las dos fuentes: la réplica de ContPAQi (`analytics.v_rep_de_factura`, sin cancelar) y la
 * descarga del SAT de la Suite (`fiscal.cfdi_payment_links`). Sin REP, el IVA y el IEPS de esa factura
 * no se acreditan. La reclama Contabilidad (decisión de Edgar, 2026-12-14).
 *
 * «Pagada» = la factura está ligada a su documento de Kepler (`analytics.mv_supplier_invoice_application`)
 * y ese documento ya no tiene saldo en `analytics.v_supplier_payables`. Una factura **sin ligar** no se
 * sabe si se pagó: viaja aparte y nunca se suma a lo pagado (ley 12). Una **abierta** todavía no se debe.
 *
 * Montos en pesos, tal como los timbró el proveedor: `total` lleva impuestos; `iva` e `ieps` son los
 * trasladados de la factura (`null` = la factura no trae el desglose). Sólo se suman facturas en MXN.
 */

/** Dónde está la factura respecto de su pago en Kepler. */
export type FiscalEstadoRepDto = 'pagada' | 'sin_ligar';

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
}

export interface FiscalRepPorReclamarDto {
  desde: string;
  hoy: string;
  /** Pagadas sin REP, por proveedor: el de más impuestos en juego primero. */
  proveedores: FiscalProveedorRepDto[];
  /** Sin REP y sin ligar a Kepler: no se sabe si se pagaron. Mismo formato, aparte. */
  sin_ligar: FiscalProveedorRepDto[];
  /** Sin REP pero con saldo en Kepler: todavía no se deben. Sólo se cuentan. */
  abiertas: number;
  /** Hasta cuándo sabe cada fuente de REP (`YYYY-MM-DD`); `null` = la fuente no existe en esta base. */
  fuentes: { replica_contpaqi_hasta: string | null; descarga_sat_hasta: string | null };
}
