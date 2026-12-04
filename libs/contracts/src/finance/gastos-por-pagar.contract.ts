/**
 * ⭐ `[PGP.251]` **El gasto que Kepler ya aplicó y nadie pagó**: la forma del boundary REST.
 *
 * Edgar, 2026-12-04, al ver que cinco vales cerrados («Gasto aplicado en Kepler») no salían en la
 * reposición de `/finanzas/caja-general`: no salían porque **no tienen pago**. «Mis gastos» cierra el vale
 * cuando Kepler aplica el gasto (`cicloCerrado`, `[GX.92]`) y la reposición empieza cuando existe el
 * `X-D-26` (`caja-reposicion.query.ts`). Entre los dos no había pantalla: medido ese día, **380 gastos
 * vivos sin pago por ≈ $1.51 M, y 170 de ellos con más de 30 días**.
 *
 * Sólo tipos (ADR-052): el producer (`GastosPorPagarController`) y el consumer
 * (`/finanzas/gastos-por-pagar`) importan lo mismo.
 *
 * ⛔ Todo monto de aquí es **con impuestos**: `importe` es el total del documento de Kepler
 * (`kdm1.c16`) y `iva` es el impuesto **contenido** en él, no un agregado. Medido el 2026-12-04 sobre
 * `XA2001 04/0000139`: $306.03 + $48.97 = $355.00 = `importe`.
 *
 * @see docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_GASTO_APLICADO_SIN_PAGO.md
 */

/** De dónde viene el gasto: del circuito de vales de la Suite, o tecleado directo en Kepler. */
export type OrigenGasto = 'vale_de_la_suite' | 'solo_kepler';

/**
 * ¿La Suite puede escribir su pago (`[PGP.254]`)?
 *  · `si` — el acreedor de esa sucursal se paga SIEMPRE con el efectivo de la caja (`0011`).
 *  · `no_es_de_efectivo` — su historial dice banco, o lo mezcla: el pago vive en el Calendario.
 *  · `sin_historial` — el acreedor no tiene pagos suficientes para afirmar nada. Se DECLARA, no se adivina.
 *  · `apagada` — es de efectivo, pero el dial de esa sucursal está apagado (nace así, GP4).
 */
export type PagableporLaSuite = 'si' | 'no_es_de_efectivo' | 'sin_historial' | 'apagada';

/** El historial que sostiene el veredicto, para que la pantalla lo pueda decir en llano. */
export interface HistorialDelAcreedor {
  /** Pagos del acreedor en esa sucursal dentro de la ventana medida. */
  pagos: number;
  /** De ésos, cuántos salieron del efectivo (`clave_banco = '0011'`). */
  efectivo: number;
}

export interface GastoPorPagar {
  /** `sucursal|XA1001|folio`: la llave del documento en Kepler. */
  ref: string;
  sucursal: string;
  /** El folio del gasto (`XA1001`), el mismo que «Mis gastos» muestra como folio de comprobación. */
  folio: string;
  /** Día del gasto en Kepler. La reposición y el pago se fechan contra él (GP5). */
  fecha: string;
  /** Días desde el gasto hasta hoy. */
  dias: number;
  /** ⛔ Total del documento, **con impuestos**. */
  importe: number;
  /** El IVA **contenido** en `importe`. */
  iva: number;
  /** El acreedor: su clave de Kepler y el nombre del documento. */
  acreedor_clave: string | null;
  acreedor: string | null;
  /** El folio de la solicitud `XA1501` que lo originó, si la hay. */
  solicitud_folio: string | null;
  origen: OrigenGasto;
  /** `[PGP.254]` Si la Suite puede escribir el pago, y por qué sí o por qué no. */
  pagable: PagableporLaSuite;
  historial: HistorialDelAcreedor;
  /** ⚠️ Más viejo que lo que tarda su propia sucursal: la cola lo pone arriba y lo dice. */
  tarde: boolean;
}

/** Cuánto tarda una sucursal en pagar lo que aplica: su propio rasero, no uno inventado. */
export interface RitmoDeSucursal {
  sucursal: string;
  /** Mediana de días entre el gasto y su pago, medida sobre los gastos ya pagados de la ventana. */
  mediana_dias: number | null;
  /** Gastos pagados que sostienen la mediana. `0` = no se pudo medir; entonces `mediana_dias` es `null`. */
  pagados: number;
  /** Lo que espera: cuántos y cuánto. */
  pendientes: number;
  monto_pendiente: number;
}

export interface GastosPorPagar {
  /** Ventana mirada, en días hacia atrás desde hoy. */
  dias: number;
  desde: string;
  hasta: string;
  gastos: GastoPorPagar[];
  /** Total de la cola, **con impuestos**: la cifra del encabezado se recorre renglón por renglón. */
  total: number;
  ritmo: RitmoDeSucursal[];
  /** Edad del dato de Kepler (latido del carril que escribe `kdm1`). `null` = sin medir. */
  datos_al: string | null;
  /** El universo: qué se miró y qué quedó fuera (ADR-056). */
  universo: {
    /** Gastos `XA1001` vivos de la ventana, pagados o no. */
    gastos_vivos: number;
    sucursales: string[];
    /** Sucursales sin un solo gasto en la ventana. */
    sin_gastos: string[];
    /** ⛔ Lo que esta cola NO mira: los cancelados en Kepler (`c43 = 'C'`) nunca entran. */
    nota: string;
  };
}

/** Ventana por defecto y tope: más de un trimestre ya no es una cola de trabajo, es auditoría. */
export const GASTOS_POR_PAGAR_DIAS = 90;
export const GASTOS_POR_PAGAR_DIAS_MAX = 365;

/**
 * Pagos mínimos del acreedor en esa sucursal para afirmar que «se paga en efectivo». Con menos, el
 * veredicto es `sin_historial`: un acreedor con un solo pago no sostiene una regla.
 */
export const HISTORIAL_MINIMO_EFECTIVO = 5;

/**
 * ⭐ `[PGP.254]` **Lo que la Suite escribe cuando paga un gasto de caja chica**: un `X-D-26` contra la
 * cuenta `0011` (CAJA GENERAL), uno por gasto.
 *
 * El pedido es sólo la referencia del gasto: el importe, el acreedor y la fecha NO viajan desde la
 * pantalla —se leen de Kepler en el momento de escribir—, para que nadie pueda pagar un monto distinto
 * del que el gasto dice.
 */
export interface PagoDeGastoPedido {
  /** `ref` del gasto en la cola: `NN|XA1001|folio`. */
  ref: string;
  /** La ventana que la pantalla está mirando, para buscar el gasto en la misma cola que mostró. */
  dias?: number;
}

export type PagoDeGastoResultado =
  | {
    estado: 'escrito';
    sucursal: string;
    /** Folios del `X-D-26` escrito (uno por concepto: un gasto de caja chica siempre da uno). */
    folios: string[];
    /** El gasto que quedó saldado. */
    gasto: string;
    /** Lo aplicado, **con impuestos**. */
    importe: number;
  }
  | { estado: 'rechazado'; motivo: string };
