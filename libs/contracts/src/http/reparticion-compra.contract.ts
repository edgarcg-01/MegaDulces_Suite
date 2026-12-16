/**
 * `[PQ.196]` **La repartición de una compra**: a qué sucursal le toca cada caja de una compra que llega
 * consolidada a un CEDIS, después de que el pedido ya se limpió.
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md` §22. Decisiones D51–D56 (Edgar,
 * 2026-12-15): hoja aparte y SIN precios (D51); si la orden de Kepler no suma lo mismo, se muestra lo pedido
 * y se avisa, sin recalcular (D52); también en la ficha de la requisición (D53); cajas por sucursal y, en el
 * total, la cantidad en la unidad de Kepler (D56).
 *
 * ⛔ Este contrato no lleva NINGÚN precio ni importe: la hoja es para quien reparte (D51). La prueba de la
 * regla lo comprueba sobre el objeto entero.
 */

/** Qué se puede decir de la repartición de un documento. */
export type EstadoReparticion =
  /** La compra se reparte: hay renglones para otra sucursal además de la que recibe. */
  | 'repartida'
  /** Todo se queda en la sucursal que recibe: no hay nada que repartir (la pantalla no muestra nada nuevo). */
  | 'no_se_reparte'
  /** No hay repartición guardada: orden hecha a mano en Kepler, o requisición anterior al 19-oct-2026. */
  | 'sin_reparticion'
  /** La orden (en Kepler) o la requisición se canceló: no hay hoja que mandar al CEDIS. */
  | 'cancelada';

/** Una columna de la hoja: una sucursal que recibe parte de la compra. */
export interface ReparticionSucursalDto {
  /** Clave de almacén (`commercial.warehouses.code`), o `null` para «Sin sucursal» (no se guardó a cuál va). */
  code: string | null;
  nombre: string;
  /** `true` = es la sucursal donde llega la compra (lo que se queda ahí). */
  recibe: boolean;
}

/** Un producto de la compra, con sus cajas por sucursal. */
export interface ReparticionRenglonDto {
  sku: string;
  nombre: string;
  /** Σ de cajas del producto en la requisición (lo que llega). */
  cajas: number;
  /** Cajas por sucursal; la llave es `code` de la columna (`''` = sin destino guardado). */
  por_sucursal: Record<string, number>;
  /**
   * Unidades por caja y su unidad (de la orden de Kepler si la hay; si no, del plan medido en la unidad base de la
   * ficha). `null` = sin factor. `unidad: null` = la unidad no es conocida: esa cantidad no se suma.
   */
  factor: { unidades_por_caja: number; unidad: string | null; fuente: 'orden' | 'plan' } | null;
  /** Cajas que trae la orden de Kepler para este producto. `null` = no medible (sin orden o sin factor). */
  orden_cajas: number | null;
  /** El aviso de D52 de este renglón, o `null` si cuadra o no se pudo medir. */
  aviso: string | null;
}

/** La cantidad total en la unidad de Kepler, una entrada por unidad (no se suman KG con PZA). */
export interface ReparticionTotalUnidadDto {
  unidad: string;
  cantidad: number;
}

export interface ReparticionCompraDto {
  estado: EstadoReparticion;
  /** Por qué no hay repartición, en palabras (sólo con `estado !== 'repartida'`). */
  motivo: string | null;
  requisicion: { id: string; folio: string | null; recibe: { code: string | null; nombre: string } } | null;
  orden: { sucursal: string; folio: string; estatus_kepler: string | null } | null;
  sucursales: ReparticionSucursalDto[];
  renglones: ReparticionRenglonDto[];
  total: {
    cajas: number;
    por_sucursal: Record<string, number>;
    /** D56: la cantidad en la unidad de Kepler, por unidad. Sólo de los renglones con factor. */
    en_unidad: ReparticionTotalUnidadDto[];
    /** Productos sin factor o sin unidad conocida: su cantidad no entra en `en_unidad` y la hoja lo dice. */
    sin_factor: number;
  };
  /** D52: la repartición contra la orden de Kepler. */
  cuadre: {
    /** `false` = no se pudo comparar (todavía no hay orden, o la orden no está en la réplica). */
    medido: boolean;
    /** `null` si no se midió. */
    cuadra: boolean | null;
    /** Por qué no se midió, en palabras. */
    sin_medir: string | null;
    /** Productos que trae la orden y no están en la repartición. */
    solo_en_orden: Array<{ sku: string; nombre: string | null }>;
    /** La última edición de cantidades hecha desde la Suite (`[PQ.160]`), si la hay. */
    edicion: { motivo: string; por: string | null; en: string } | null;
    /**
     * `[PQ.196.1]` `true` = la orden se cambió desde la Suite y la copia de Kepler que leemos aún trae la cantidad
     * anterior: esos productos no se comparan (`cuadra` nunca es `true`) y `sin_medir` lo dice.
     */
    edicion_sin_reflejar?: boolean;
  };
}
