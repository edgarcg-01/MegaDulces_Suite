/**
 * `[ECA.10]` La FORMA del wire de «Notas del SAT» (Finanzas › Deuda con proveedores): las notas de crédito que el
 * proveedor timbró ante el SAT y que Kepler no descontó. Anexo NS de ECA
 * (`docs/IMPLEMENTACION/FASES/FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.md`).
 *
 * La LÓGICA (grupos nota ↔ factura, pareja en Kepler, clases) vive en
 * `libs/finance/src/lib/creditor-statements/notas-sat.engine.ts`; acá sólo la forma.
 *
 * ⛔ Todo importe es **con impuestos**: el total del CFDI y el importe del documento de Kepler (`kdxe.c11`), que es
 * el mismo total. La pantalla lo rotula.
 */

/**
 * Qué pasó en Kepler con las notas de un grupo (las notas del SAT que relacionan las mismas facturas).
 *  · `A1` Kepler aplicó la nota (o devolución) a su factura.
 *  · `A2` Kepler capturó la factura por el neto: la nota ya viene descontada.
 *  · `A3` una parte como nota y otra por el neto.
 *  · `B`  Kepler tiene una nota suelta del mismo importe (aplicada a otra factura o sin aplicar). Probable, no seguro.
 *  · `N`  la nota anula facturas que Kepler nunca registró: no cambia la deuda.
 *  · `E`  Kepler rebajó MÁS que las notas del SAT (notas internas sin CFDI).
 *  · `C1` NO está en Kepler y la factura sigue debiendo la nota (todavía se puede no pagar).
 *  · `C2` NO está en Kepler y la factura se pagó completa.
 *  · `C3` NO está en Kepler: una parte sigue abierta y otra ya se pagó.
 *  · `C4` NO está en Kepler: la nota anula la factura entera y Kepler la pagó con dinero.
 *  · `D0` no se puede decir: el emisor no es acreedor en Kepler (su RFC no casa).
 *  · `D1` no se puede decir: la nota no relaciona ninguna factura.
 *  · `D2` no se puede decir: relaciona un CFDI que no es factura de ingreso.
 *  · `D3` no se puede decir: no tenemos el CFDI de su factura (no está en `fiscal.cfdis`).
 *  · `D4` no se puede decir: su factura (o parte de ellas) no tiene pareja en Kepler.
 */
export type NotaSatClase = 'A1' | 'A2' | 'A3' | 'B' | 'N' | 'E' | 'C1' | 'C2' | 'C3' | 'C4' | 'D0' | 'D1' | 'D2' | 'D3' | 'D4';

/** Lo que una persona dejó dicho de una nota (tabla `finance.sat_credit_note_reviews`). */
export type NotaSatRevisionEstado = 'capturada_en_kepler' | 'reclamada_al_proveedor' | 'no_aplica';

export const NOTA_SAT_REVISION_ESTADOS: readonly NotaSatRevisionEstado[] = ['capturada_en_kepler', 'reclamada_al_proveedor', 'no_aplica'];

export interface NotaSatRevision {
  estado: NotaSatRevisionEstado;
  /** Obligatorio en `no_aplica`. */
  motivo: string | null;
  por: string;
  /** ISO-8601. */
  el: string;
}

/** Una nota de crédito del SAT. */
export interface NotaSat {
  /** UUID del CFDI, en minúsculas. */
  uuid: string;
  serie: string | null;
  folio: string | null;
  /** AAAA-MM-DD, hora de México. */
  fecha: string;
  /** Total del CFDI, con impuestos, en pesos. */
  total: number;
  /** ContPAQi ya la tiene en una póliza (`aso_contabilidad` o su UUID en `analytics.gl_poliza_lines`). */
  en_contpaqi: boolean;
  revision: NotaSatRevision | null;
}

/** Una factura del proveedor (CFDI de ingreso) que la nota relaciona. */
export interface NotaSatFacturaCfdi {
  uuid: string;
  serie: string | null;
  folio: string | null;
  /** AAAA-MM-DD; null si el CFDI no trae fecha. */
  fecha: string | null;
  /** Con impuestos. */
  total: number;
}

/** Cómo se encontró la factura del CFDI en Kepler. */
export type NotaSatForma = 'total' | 'neto' | 'folio' | 'factor';

/** La factura en Kepler (`kdxe`, naturaleza `A`) que casó con un CFDI del grupo. */
export interface NotaSatFacturaKepler {
  /** La clave del acreedor en Kepler que tiene esta factura. */
  acreedor: string;
  sucursal: string;
  /** 20 «Aplica Orden Entrada» · 10 «Gastos». */
  tipo: number;
  /**
   * `[ECA.10.5]` Subtipo (`kdxe.c5`): con sucursal, tipo y folio es la llave del documento en el estado de cuenta
   * (medido 2026-12-05: 0 de 33 facturas abiertas serían ambiguas sin él, pero es la llave entera).
   */
  sub: number;
  folio: string;
  fecha: string;
  referencia: string | null;
  /** Con impuestos. */
  importe: number;
  /** Lo que Kepler dice que se debe hoy: importe − todo lo aplicado (sin cancelados). */
  saldo: number;
  /** Notas de crédito y devoluciones de Kepler aplicadas (`kdxf` cargos 55 y 40). */
  notas_aplicadas: number;
  /** Transferencias, cheques y anticipos aplicados (`kdxf` cargos 26, 25 y 60): lo que salió del banco por ella. */
  pagado_con_dinero: number;
  /** UUID del CFDI con que casó. */
  cfdi_uuid: string;
  forma: NotaSatForma;
}

export interface NotaSatGrupo {
  /** El UUID de la primera nota del grupo: llave estable para la pantalla. */
  id: string;
  clase: NotaSatClase;
  /** El emisor, como lo timbra el SAT. */
  rfc: string;
  emisor: string;
  /** Claves de acreedor en Kepler con ese RFC (puede haber más de una); primero la que tiene la factura. Vacío en `D0`. */
  acreedores: string[];
  /** Nombre en Kepler del primer acreedor (el que tiene la factura); si no hay, el del CFDI. */
  nombre: string;
  notas: NotaSat[];
  facturas_cfdi: NotaSatFacturaCfdi[];
  facturas_kepler: NotaSatFacturaKepler[];
  /** Suma de las notas del grupo (con impuestos). */
  notas_sat: number;
  /** Lo que Kepler rebajó a esas facturas con notas y devoluciones. */
  notas_kepler: number;
  /** Lo que Kepler capturó por debajo del total del CFDI (≥ 0). */
  capturado_de_menos: number;
  /** Sólo en `C*`: lo que el SAT rebajó y Kepler no. */
  falta: number | null;
  /** Sólo en `C*`: de lo que falta, cuánto sigue en saldo abierto de Kepler. */
  en_saldo_abierto: number | null;
  /** Sólo en `B`: la nota de Kepler del mismo importe, «sucursal:tipo-folio». */
  nota_kepler: string | null;
}

/** Totales de una clase. */
export interface NotaSatClaseTotal {
  grupos: number;
  notas: number;
  /** Suma de las notas (con impuestos). */
  monto: number;
  /** Sólo `C*`: lo que falta en Kepler. */
  falta: number;
}

/** Lo que falta, por proveedor. */
export interface NotaSatProveedor {
  /** Clave del primer acreedor (o el RFC si no hay acreedor). */
  codigo: string;
  nombre: string;
  grupos: number;
  /** Suma de `falta` de sus grupos `C*`. */
  falta: number;
  /** Lo que Kepler rebajó de más en sus OTRAS facturas (grupos `E`), hasta lo que falta. */
  rebajado_de_mas: number;
  /** `falta − rebajado_de_mas`. Es la cifra conservadora: una nota aplicada a la factura equivocada se cancela. */
  neto: number;
  /** De lo que falta, cuánto sigue en facturas abiertas. */
  en_saldo_abierto: number;
  /** Notas de sus grupos `C*`. */
  notas: number;
  /** De ésas, las que alguien ya marcó. */
  revisadas: number;
}

export interface NotasSatResponse {
  /** ISO-8601 de la lectura. */
  al: string;
  /** AAAA-MM-DD: primera fecha de timbrado incluida. */
  desde: string;
  universo: { notas: number; monto: number; con_relacion: number };
  clases: Record<NotaSatClase, NotaSatClaseTotal>;
  /** Factores con que Kepler captura a ciertos proveedores, aprendidos en esta lectura. */
  factores: { acreedor: string; factor: number; pares: number }[];
  proveedores: NotaSatProveedor[];
  /** Sólo los grupos que piden revisión: `C*`, `B` y `D*`. Los `A*`, `N` y `E` viajan como totales en `clases`. */
  grupos: NotaSatGrupo[];
}

/**
 * `[ECA.10.5]` `GET /finance/sat-credit-notes/acreedor/:codigo` — las notas de UN acreedor, para su estado de cuenta.
 * Sale de la MISMA lectura que `NotasSatResponse` (no hay un segundo motor): sólo filtra.
 */
export interface NotasSatDeAcreedorResponse {
  /** ISO-8601 de la lectura (la del caché de 3 minutos). */
  al: string;
  /** AAAA-MM-DD: primera fecha de timbrado incluida. */
  desde: string;
  /** La clave de Kepler que se pidió. */
  acreedor: string;
  /**
   * Los RFC de esta clave en Kepler (`analytics.v_supplier_rfc`: el resuelto y el crudo) — con ellos se buscan sus notas.
   * ⛔ Vacío = sus notas NO se pueden buscar: `grupos: []` entonces no quiere decir «ninguna falta» (revisión del PR:
   * medido 2026-12-05, 263 de 723 acreedores con facturas en el año no tienen RFC en Kepler).
   */
  rfcs: string[];
  /**
   * Los grupos `C*`, `B` y `D*` de este acreedor: los que tienen una factura de Kepler de esta clave y, si el grupo no
   * casó ninguna factura, los de un RFC que es de esta clave (un RFC con dos claves sale en las dos).
   */
  grupos: NotaSatGrupo[];
  /** Lo que falta de este acreedor, igual que en la pestaña; `null` si no tiene grupos `C*`. */
  proveedor: NotaSatProveedor | null;
}

/** Cuerpo de `PUT /finance/sat-credit-notes/:uuid/review`. */
export interface NotaSatRevisionBody {
  estado: NotaSatRevisionEstado;
  motivo?: string | null;
}
