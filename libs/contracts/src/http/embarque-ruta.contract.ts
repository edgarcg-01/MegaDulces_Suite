/**
 * `[GP.ST.10]` / `[GP.ST.12]` La parada de cada pedido abierto y el plan de carga de una unidad
 * (`FASE_GP_ANEXO_SURTIDO_TLMK_2026-12-09.md` §9).
 *
 * La parada sale de `analytics.erp_order_stops` (derive-no-copy sobre `kepler_ods`): unidad =
 * `kdm1.c83` (D-T10 a), orden de visita = `kdm_rutas2.c4` (D-T11). Lo que no se sabe viaja como
 * `null` con su motivo, nunca como 0.
 */

/** De dónde salió la parada: del pedido de Kepler, o no se encontró el pedido. */
export type FuenteParada = 'kepler_pedido' | 'sin_dato';

/**
 * La parada de UN pedido. ⚠️ Forma acordada con la carga por escaneo (GP.14/GP.15/GP.5/GP.ST.6):
 * no se cambia sin avisar.
 */
export interface ParadaDePedido {
  /** `UD4001-0002781` (`documentoKepler`). */
  order_code: string;
  /** Sucursal Kepler de dos dígitos. `''` sólo si el pedido no se encontró y no se dio sucursal. */
  sucursal: string;
  /** Clave de la unidad tal como la escribe Kepler (`kdm1.c83`, sin normalizar). `null` = sin unidad. */
  unidad: string | null;
  /** Orden de visita (`kdm_rutas2.c4`): una clave de orden (`9.5` va entre `9` y `10`), no km. */
  parada: number | null;
  /** Clave de la ruta del domicilio de entrega (`kdudent.c13`). */
  ruta: string | null;
  fuente: FuenteParada;
}

/** Por qué un pedido no tiene parada (columna `parada_metodo` de la vista). `domicilio` = sí la tiene. */
export type ParadaMetodo =
  | 'domicilio'
  | 'sin_cliente'
  | 'sin_domicilio'
  | 'domicilio_sin_ruta'
  | 'ruta_fuera_de_catalogo'
  | 'cliente_sin_orden';

/** De dónde salen los bultos de un pedido: el checado de la Suite, o todavía no se sabe. */
export type BultosEstado = 'checado' | 'en_checado' | 'sin_checado_suite';

/** Un pedido dentro del plan de carga de una unidad. */
export interface PlanCargaPedido {
  /** 1 = se carga PRIMERO (al fondo: la última parada). La última secuencia queda en la puerta. */
  secuencia: number;
  order_code: string;
  sucursal: string;
  ruta: string | null;
  ruta_nombre: string | null;
  parada: number | null;
  parada_metodo: ParadaMetodo;
  destino: string | null;
  /** Estatus vigente en Kepler (`SURTIDO`, `CHECADO`, `EMBARCADO`). */
  estatus: string | null;
  /** Bultos según el checado de la Suite. `null` = no medido (ver `bultos_estado`), nunca 0. */
  bultos: number | null;
  bultos_estado: BultosEstado;
  /** Sin parada: va al final de la carga (junto a la puerta) y se declara. */
  sin_parada: boolean;
  /** Comparte parada con otro pedido de la misma ruta: el orden entre ellos no lo dice Kepler. */
  empate: boolean;
}

export interface PlanCargaResponse {
  warehouse_id: string;
  sucursal: string;
  unidad: string;
  /** Desde qué fecha de pedido se buscó (YYYY-MM-DD, hora de México). */
  desde: string;
  pedidos: PlanCargaPedido[];
  /** Suma de los bultos medidos. Si algún pedido no tiene bultos, la suma es parcial: ver `pedidos_sin_bultos`. */
  bultos_medidos: number;
  pedidos_sin_bultos: number;
  /** Pedidos sin parada, en el orden en que van al final. */
  sin_parada: string[];
  /** Grupos de pedidos empatados en la misma ruta y parada. */
  empates: string[][];
  /** Rutas distintas que lleva la unidad. Más de una = el orden ENTRE rutas no lo dice Kepler. */
  rutas: string[];
  /** Lo que el coordinador tiene que saber antes de cargar, en palabras. */
  avisos: string[];
}
