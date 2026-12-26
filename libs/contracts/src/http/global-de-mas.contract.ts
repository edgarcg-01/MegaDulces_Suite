/**
 * `[NCC.R1]` — **Lo que la factura global de contado facturó de más por piezas devueltas, y si ya tiene una nota que lo
 * compense** (`GET finance/cortes-sucursales/global-de-mas`). Sólo lee.
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_NCC_NOTAS_CREDITO_CLIENTES.md §3 (R1) y D3: Contabilidad hace en Kepler las notas de
 * compensación con esta lista. Permiso: `FINANCE_CORTES_VER`, con el alcance por sucursal de Cortes (CSU.6), como la pestaña
 * Factura global, que lee los mismos documentos.
 *
 * Lo de más es **el precio de la pieza en la global**, no el importe de la nota: la parte del total del ticket (con impuestos)
 * que le toca a cada pieza, como la cuenta `[CSU.GL.1]` y como la lleva el XML timbrado de la global. Los periodos son los días
 * de la GLOBAL, porque la nota de compensación cita su folio fiscal.
 */

import type { CortesAlcance } from './cortes-sucursales.contract';

/**
 * Lo de más con unas mismas tasas, desglosado como lo haría Kepler a partir de la base: IEPS sobre la base e IVA sobre base
 * más IEPS. Tasas en por ciento (16, 8, 0). `null` en las tasas y la base = un renglón con una tasa que no es de la casa: su
 * dinero se sabe (`total`), su desglose no.
 */
export interface TasaDeMasDto {
  iva: number | null;
  ieps: number | null;
  base: number | null;
  impuesto_ieps: number | null;
  impuesto_iva: number | null;
  total: number;
}

/** Un CFDI de egreso vivo (no cancelado) que cita la global en `CfdiRelacionados`. */
export interface NotaQueCitaDto {
  serie: string;
  folio: string;
  uuid: string;
  fecha: string;
  /** El de TODO el CFDI, que puede citar otras globales. */
  total: number;
  /**
   * Los comprobantes que cita y no están en esta lista (globales de otros días, o de días sin devoluciones, u otras facturas).
   * Con alguno, parte de su total puede ser de ellos: su grupo sólo mira lo de esta lista y puede cambiar al ampliar el rango.
   */
  cita_fuera: number;
}

/**
 * Las globales de esta lista y las notas vivas que se citan entre sí (una nota por mes cita varias globales; una nota que se
 * completa con otra suma con ella). Se compensan juntas: alcanza si la suma de sus notas, cada una una vez, cubre lo de más de
 * sus globales con 5 centavos más 1 por global de holgura (Kepler calcula los impuestos desde la base).
 */
export interface GrupoDeNotasDto {
  /** Los folios fiscales de sus notas, ordenados: la misma llave en cada global del grupo. */
  id: string;
  globales: number;
  /** Lo de más de sus globales, con impuestos. */
  importe: number;
  notas: number;
  /** La suma de sus notas, cada una una vez. */
  total: number;
  /** Lo que les falta a sus notas para cubrir `importe`; 0 = compensadas. */
  falta: number;
}

/**
 * `falta` = ninguna nota la cita: va en una nota nueva · `no_alcanza` = la citan notas que entre todas no cubren lo de más (no va
 * en una nota nueva por todo su importe: se completa con otra nota que la cite, o se rehace) · `compensada` · `cfdi_cancelado` =
 * su único CFDI está cancelado en el SAT: ninguna nota puede citarla, y no va en la nota.
 */
export type EstadoGlobalDeMas = 'falta' | 'no_alcanza' | 'compensada' | 'cfdi_cancelado';

/** Una global con algo de más. */
export interface GlobalDeMasDto {
  sucursal: string;
  folio: string;
  /** La fecha del documento en Kepler. */
  fecha: string;
  /** Su folio fiscal vigente; `null` = su CFDI no ha llegado a la Suite, o está cancelado (`cfdi_cancelado`). */
  uuid: string | null;
  /** Su único CFDI en la Suite está cancelado en el SAT: una nota no puede citarlo (`estado: 'cfdi_cancelado'`). */
  cfdi_cancelado: boolean;
  tickets: number;
  /** Con impuestos: la suma de sus tickets. */
  importe: number;
  /** El mismo dinero por tasas. Cada desglose se redondea aparte: puede diferir del importe por centavos. */
  por_tasa: TasaDeMasDto[];
  estado: EstadoGlobalDeMas;
  /** Las notas de crédito vivas que ya la citan. Sin folio fiscal no se buscan: vacío no quiere decir que no haya. */
  notas: NotaQueCitaDto[];
  /** Con quién se compensa; `null` = ninguna nota la cita. */
  grupo: GrupoDeNotasDto | null;
}

/** Un ticket devuelto que una global facturó de más. */
export interface TicketDeMasDto {
  sucursal: string;
  caja: number;
  folio: string;
  /** El día de la venta. */
  fecha: string;
  /** Las devoluciones de caja (`UA25…`, `UA21…`) que apuntan a su factura. */
  notas: string[];
  /** Las facturas vivas que lo cubren (`UD12…`, `UD05…`). */
  facturas: string[];
  /** El folio de la global a la que se le carga lo de más (la más reciente que tomó cada renglón). */
  global: string;
  /** Lo devuelto que esa global facturó, con impuestos, redondeado por ticket como `[CSU.GL.1]`: lo que lleva la nota. */
  importe: number;
  /** Lo que esa global además repitió (no es devolución: va aparte, `[NCC.0.6]`). `importe + importe_repetido` = `[CSU.GL.1]`. */
  importe_repetido: number;
  /** Una global llevó algún renglón más veces de las que se vendió. */
  repetido: boolean;
}

/**
 * Por sucursal, mes de la global y estado, un renglón por estado. El de `falta` es lo que lleva una nota si el contador escoge
 * una por mes (D3), con su desglose; los de `no_alcanza` y `cfdi_cancelado` no van en esa nota.
 */
export interface MesDeMasDto {
  sucursal: string;
  /** `AAAA-MM` de la fecha de la global. */
  mes: string;
  estado: EstadoGlobalDeMas;
  globales: number;
  tickets: number;
  /** Con impuestos: la suma de sus globales. */
  importe: number;
  por_tasa: TasaDeMasDto[];
}

export interface GlobalDeMasListaDto {
  alcance: CortesAlcance;
  /** Las sucursales con venta de contado que se leyeron (las del alcance, sin CEDIS). Vacío = no se leyó nada: no es «todo en orden». */
  sucursales: string[];
  /** Días de la GLOBAL. */
  periodo: { from: string; to: string };
  /** Hasta cuándo llegaron los comprobantes emitidos (ISO): una nota posterior todavía no se ve. `null` = no se pudo saber. */
  comprobantes_al: string | null;
  meses: MesDeMasDto[];
  globales: GlobalDeMasDto[];
  tickets: TicketDeMasDto[];
}
