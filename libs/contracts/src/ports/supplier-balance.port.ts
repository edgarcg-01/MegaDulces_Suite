/**
 * `[PQ.3.9]` Puerto de inversión de dependencia: la ficha de la revisión de negocio (Compras › Proveedores › Revisión,
 * `libs/commercial`) pregunta el SALDO de un proveedor sin importar `libs/finance` (la frontera lo prohíbe). Lo contesta
 * el estado de cuenta de acreedores (ECA, `libs/finance/.../creditor-statements`, sobre `kepler_ods.kdxe/kdxf/kdxd`) y
 * los liga el composition root (`apps/api/src/composition/supplier-balance.binding.module.ts`), único lugar que conoce
 * los dos lados.
 *
 * Commercial lo inyecta con `@Optional()`: sin el binding, la ficha declara la cartera NO MEDIDA, nunca la pinta en cero.
 * Sólo totales (DC49: los ve quien ve Citas); el detalle por factura y pago sigue en Finanzas con su llave.
 */
export const SUPPLIER_BALANCE_PORT = 'SUPPLIER_BALANCE_PORT';

/** Los totales del estado de cuenta de un acreedor, CON impuestos (importes de los documentos de Kepler). */
export interface SaldoDelProveedor {
  /** Lo que se le debe en documentos vivos. */
  readonly pendiente: number;
  /** De eso, lo que ya venció. */
  readonly vencido: number;
  /** Pagos hechos que Kepler todavía no aplica a una factura. */
  readonly pagos_sin_aplicar: number;
  /** pendiente (y lo sobreaplicado) − pagos sin aplicar. */
  readonly saldo: number;
  /** Lo programado en el Calendario de Pagos para esos documentos; `null` = el Calendario no se pudo leer. */
  readonly programado: number | null;
  readonly documentos_pendientes: number;
  /** Fecha de México del corte. */
  readonly al: string;
}

export interface SupplierBalancePort {
  /** `null` = la clave no es acreedor en Kepler. Lanza si no se pudo leer (la ficha lo declara no medido). */
  saldoDelProveedor(codigo: string): Promise<SaldoDelProveedor | null>;
}
