/**
 * `[GP.1]` La FORMA del wire del tablero de pedidos del almacén (`/almacen/pedidos`).
 *
 * El pedido es el documento Kepler `U-D-40` ("Pedido"), el mismo para telemarketing y para
 * sucursal: los separa sólo el **origen** (`kdm1.c27`). La Suite lo LEE del ODS y no lo
 * escribe (ADR-086). Decode en `docs/ERP_KEPLER.md` §3.y.3.
 *
 * La lógica (periodo por defecto, antigüedad, conteos) vive en
 * `libs/commercial/src/lib/warehouse-orders/warehouse-orders.engine.ts`; acá sólo la forma.
 */

/** Estatus de Kepler en el orden en que avanza el pedido. */
export const WAREHOUSE_ORDER_ESTATUS = ['CREADO', 'AUTORIZADO', 'SURTIDO', 'CHECADO', 'EMBARCADO'] as const;
export type WarehouseOrderEstatus = (typeof WAREHOUSE_ORDER_ESTATUS)[number];

/**
 * `[GP.10.0]` Estatus VIGENTE de un pedido cancelado. Kepler cancela con `kdm1.c43 = 'C'`, deja el
 * importe en $0 y borra los renglones, pero **conserva el `c11`** que tenía: sin esto, un cancelado
 * se contaba como vivo en su estatus viejo (medido 2026-11-13: 34 de los 54 «en SURTIDO» de
 * noviembre). No es una etapa del flujo: no va en `WAREHOUSE_ORDER_ESTATUS`.
 */
export const WAREHOUSE_ORDER_CANCELADO = 'CANCELADO' as const;

/**
 * `[PQ.136]` Los estatus en los que un pedido **sigue abierto**: ya se pidió y todavía no salió.
 * Es lo que cuenta como «ya pedido» para no pedir dos veces, y lo que se muestra como «te va a
 * llegar». `EMBARCADO` queda fuera a propósito (lo cuenta el embarque, `AB.23`) y `CANCELADO`
 * tampoco está: no es etapa.
 *
 * ⛔ `CREADO` **sí** cuenta — aunque hoy no haya ninguno. Medido el 2026-11-22: **0 de 5,621**
 * pedidos de sucursal de 365 días están en ese estado (`CREADO` es del carril de telemarketing), y
 * el PM cerró D1 el mismo día: el documento que escribe la Suite nace **`AUTORIZADO`**, como los
 * 4,182 que capturan las sucursales a mano. Esta entrada, por lo tanto, **no mueve ninguna cifra
 * de hoy**.
 *
 * Se queda porque leer y escribir piden lo contrario. **Escribir** un estado que el carril no usa
 * produce un documento que ninguna pantalla sabe mover —por eso el sink sólo admite `AUTORIZADO`
 * (`kepler-doctipo.ts`)—, pero **leer** tiene que ser tolerante: si un `CREADO` llegara a aparecer
 * (alguien lo captura a mano, Kepler cambia), es un pedido que ya se pidió y todavía no sale, y no
 * contarlo haría que la sucursal volviera a pedir lo mismo. Lo que no se ve, se declara: hoy, cero.
 */
export const WAREHOUSE_ORDER_ABIERTOS = ['CREADO', 'AUTORIZADO', 'SURTIDO', 'CHECADO'] as const;

/** La misma lista, como lista de `IN (…)` de SQL. Derivada, para que no se desincronicen. */
export const WAREHOUSE_ORDER_ABIERTOS_SQL = `(${WAREHOUSE_ORDER_ABIERTOS.map((e) => `'${e}'`).join(',')})`;

/**
 * `[GP.10.0]` · `[PQ.137]` El estatus VIGENTE de una cabecera `kdm1`, en SQL: un cancelado sale
 * `CANCELADO` y no con el `c11` viejo que Kepler le conservó.
 *
 * Vive acá —y no en el módulo de surtido, donde nació— porque lo necesitan los dos lados del mismo
 * documento (ADR-056): el pool de pedidos de GP y, desde `[PQ.137]`, «Lo que te va a llegar» y el
 * «ya pedido» de Autoabasto, que decidían por `c11` a secas. *Cifra: de 111 documentos que
 * Autoabasto pintaba para Morelia Madero, 82 estaban cancelados en Kepler.*
 *
 * @param alias el alias de `kepler_ods.kdm1` en la consulta que lo interpola (`h` por omisión).
 */
export function estatusVigenteSql(alias = 'h'): string {
  return `CASE WHEN btrim(coalesce(${alias}.c43::text, '')) = 'C' THEN '${WAREHOUSE_ORDER_CANCELADO}'
              ELSE upper(NULLIF(btrim(${alias}.c11::text), '')) END`;
}

/**
 * `[GP.10.2]` Etapa de ALMACÉN de un pedido, de Kepler (`U-D-40`) o de preventa (`PD-`), en el orden
 * en que avanza (FASE_GP §3, paso 3). `en_cola`, `surtiendo` y `checando` sólo existen en el piso
 * (la Suite); los demás también los registra Kepler. La deriva `etapaDePedido` (warehouse-orders).
 * `[GP.14.2]` `en_posicion` y `cargado` también son sólo del piso: ver `ETAPAS_PEDIDO_EMBARQUE`.
 */
export const ETAPAS_PEDIDO = ['creado', 'autorizado', 'en_cola', 'surtiendo', 'surtido', 'checando', 'checado', 'en_posicion', 'cargado', 'embarcado'] as const;
/**
 * `[GP.14.2]` Lo checado que espera en una posición de embarque (`E01`…) y lo que ya subió completo a la
 * unidad. Sólo existen donde el almacén acomoda y carga escaneando (GP.14/GP.15): en los conteos por etapa
 * van sólo si hay pedidos en ellas (donde no se acomoda serían un cero perpetuo).
 */
export const ETAPAS_PEDIDO_EMBARQUE: readonly EtapaPedido[] = ['en_posicion', 'cargado'];
/** `cancelado` y `sin_dato` (sin cabecera en el ODS: nunca se pinta como «creado») van fuera del flujo. */
export type EtapaPedido = (typeof ETAPAS_PEDIDO)[number] | 'cancelado' | 'sin_dato';
/** Quién sabe la etapa: Kepler (su estatus) o el piso (lo que se registró en la Suite). */
export type FuenteEtapaPedido = 'kepler' | 'piso';

export interface EtapaPedidoResultado {
  etapa: EtapaPedido;
  /** `null` sólo en `sin_dato`. */
  fuente: FuenteEtapaPedido | null;
  /**
   * El piso registró un hito que Kepler todavía no (`piso_adelante`: surtido en la Suite, AUTORIZADO
   * en Kepler), o Kepler avanzó sin pasar por la Suite (`kepler_adelante`). Sólo se compara en los
   * hitos que registran los dos (surtido, checado, embarcado). Se marca, no se esconde.
   */
  desfase: 'piso_adelante' | 'kepler_adelante' | null;
}

export type WarehouseOrderOrigen = 'TELEMARK' | 'SUCURSAL';

/**
 * Cómo se nombra un pedido `U-D-40` en TODAS las pantallas: `UD4001-0002840` (serie a 2 dígitos + folio de
 * Kepler tal cual). Lo usan el Tablero, la ola de Surtir y la carreta (`[GP.11.5]`): un solo nombre.
 */
export const documentoUD40 = (serie: number, folio: string): string => `UD40${String(serie).padStart(2, '0')}-${folio}`;

export interface WarehouseOrderRow {
  /** Llave única en la red: `<sucursal>-<serie>-<folio>`. El folio solo NO es único entre sucursales. */
  clave: string;
  sucursal: string;
  sucursal_nombre: string;
  serie: number;
  folio: string;
  /** Como se ve en Kepler: `UD4001-0002781`. */
  documento: string;
  /** `YYYY-MM-DD`. */
  fecha: string;
  /** `HH:MM` de creación del ticket (`kdm1.c62`); `null` si Kepler no la trae. */
  hora: string | null;
  /**
   * `TELEMARK`, `SUCURSAL`, u otro valor crudo si Kepler trae algo nuevo. `PREVENTA` = pedido de la
   * Suite (`PD-`, `[GP.10.3]`): sólo viene si se pide `preventa=1`.
   */
  origen: string | null;
  /**
   * Estatus VIGENTE: el de Kepler (`kdm1.c11`), o `CANCELADO` si el documento está cancelado
   * (`c43 = 'C'`, `[GP.10.0]`).
   */
  estatus: string | null;
  /** Estatus crudo de Kepler (`kdm1.c11`). En un cancelado es el que tenía al cancelarse. */
  estatus_kepler: string | null;
  /**
   * `[GP.10.3]` Etapa de ALMACÉN (`etapaDePedido`): la más avanzada entre Kepler y el piso, quién la
   * sabe y si uno va adelante del otro. En preventa la sabe siempre el piso.
   */
  etapa: EtapaPedido;
  etapa_fuente: FuenteEtapaPedido | null;
  desfase: EtapaPedidoResultado['desfase'];
  /** `[GP.10.3]` Preventa: id del pedido de la Suite (`commercial.orders`); `null` en los de Kepler. */
  order_id: string | null;
  /** `[GP.11.5]` Las carretas que trae el pedido ahora (`C07`); vacío = ninguna. */
  carretas: string[];
  /**
   * `[GP.14.2]` Las posiciones de embarque donde esperan sus bultos ahora (`E03`); vacío = ninguna. Ausente =
   * NO MEDIDO: la base no tiene posiciones (migración GP.14 sin aplicar) o es un pedido de preventa.
   */
  posiciones?: string[];
  cliente_code: string | null;
  /** Nombre del destino tal como lo trae el pedido (`c32`). */
  destino_nombre: string | null;
  destino_ciudad: string | null;
  vendedor_code: string | null;
  vendedor_nombre: string | null;
  renglones: number;
  /**
   * Volumen del pedido sumado por unidad de presentación (`kdm2.c55`, cantidad `c56`): p. ej.
   * 16 CJA, 164 PAQ, 43.4 KG. Unidad `SIN UNIDAD` = renglón sin unidad capturada (no se usa `?`: knex lo toma como parámetro).
   */
  volumen: Array<{ unidad: string; cantidad: number }>;
  importe: number | null;
  guia: string | null;
  transporte: string | null;
  chofer: string | null;
  /** Claves de Kepler: sus catálogos NO están en el ODS, quedan en código. */
  resp_surtido: string | null;
  resp_checado: string | null;
  resp_embarque: string | null;
  /**
   * Horas desde que se CREÓ el pedido (fecha + hora del ticket, hora de México). `null` si ya
   * está `EMBARCADO` o `CANCELADO`, si falta la hora, o en preventa (su `fecha` es la de ENTREGA). ⚠️ No es el tiempo en la etapa actual: Kepler no guarda
   * cuándo cambió de estatus (ERP_KEPLER §3.y.3), así que ese dato no existe.
   */
  horas_abierto: number | null;
}

export interface WarehouseOrdersAlcance {
  /** `true` = todas las sucursales; si no, sólo `sucursales`. */
  todas: boolean;
  sucursales: Array<{ codigo: string; nombre: string }>;
}

/**
 * `[GP.RF.16]` Pedidos que siguen `AUTORIZADO` en Kepler con fecha ANTERIOR a la ventana de la fila de
 * surtido, en el alcance de quien consulta: nadie los va a surtir y el Tablero no los mostraba. Misma
 * regla que `por_armar.atorados` de la fila (cuadra por sucursal). Sólo lectura.
 */
export interface WarehouseOrdersAtorados {
  /** Primer día que SÍ entra a la fila de surtido. */
  ventana_desde: string;
  /** Último día atorado (`ventana_desde` − 1): con `desde`, el rango que lista el Tablero. */
  hasta: string;
  pedidos: number;
  /** Fecha del más viejo; `null` si no hay ninguno. */
  desde: string | null;
  /** Sólo las sucursales con atorados, por código. */
  sucursales: Array<{ codigo: string; nombre: string; pedidos: number; desde: string | null }>;
}

export interface WarehouseOrdersResponse {
  periodo: { from: string; to: string };
  alcance: WarehouseOrdersAlcance;
  /**
   * Filtros aplicados a `items` (el periodo y el alcance aplican a todo). `[GP.10.3]` `etapa` filtra por
   * etapa de almacén; `preventa` = si se incluyeron los pedidos `PD-`.
   */
  filtros: { estatus: string[]; etapa: string[]; origen: string | null; sucursal: string | null; q: string | null; preventa: boolean };
  /**
   * Pedidos por estatus DE KEPLER en el periodo, con origen/sucursal aplicados pero SIN el filtro de
   * estatus: son los números de los botones de filtro. Incluye `CANCELADO` si hay alguno. Los de
   * preventa no entran: no tienen estatus de Kepler (van en `conteos_etapa`).
   * ⚠️ `[GP.RF.19]` CON filtro de estatus (`status`), la consulta filtra antes de leer renglones: este
   * conteo, `conteos_etapa` y `conteos_origen` quedan DENTRO de ese estatus, y la preventa no viene.
   */
  conteos: Array<{ estatus: string; pedidos: number; renglones: number; mas_antiguo_horas: number | null }>;
  /**
   * `[GP.10.3]` Pedidos por etapa de almacén (Kepler y preventa), con origen/sucursal/búsqueda
   * aplicados pero SIN los filtros de estatus ni de etapa. `con_desfase` = cuántos llevan Kepler y el
   * piso desfasados. En el orden de `ETAPAS_PEDIDO`, y al final `cancelado` y `sin_dato` si hay.
   * `[GP.14.2]` Las de `ETAPAS_PEDIDO_EMBARQUE` van en su lugar del flujo sólo si hay pedidos en ellas.
   */
  conteos_etapa: Array<{ etapa: EtapaPedido; pedidos: number; con_desfase: number }>;
  /**
   * `[GP.RF.21]` Pedidos por origen (`TELEMARK`, `SUCURSAL`, `PREVENTA`…) con sucursal, búsqueda y el
   * mismo filtro de etapa/estatus que `items`, SIN el de origen: el número del botón «Preventa».
   * Opcional: una API anterior no lo manda.
   */
  conteos_origen?: Array<{ origen: string; pedidos: number }>;
  /**
   * `importe` null = quien consulta no ve dinero (`[MCP.3.2]`: el surtidor, sin `ALMACEN_PEDIDOS_VER`).
   * Sin filtro de estatus, los cancelados NO entran (ni aquí ni en `items`): se ven eligiéndolos.
   */
  totales: {
    pedidos: number;
    renglones: number;
    importe: number | null;
    /**
     * `[GP.10.5]` Horas del pedido sin embarcar más antiguo de TODO lo filtrado (no de la página).
     * `null` si ninguno trae hora. Opcional: una API anterior no lo manda.
     */
    mas_antiguo_horas?: number | null;
    /**
     * `[GP.10.5]` D4: `importe` partido por destino del pedido (cliente de Kepler): a clientes,
     * traspaso a sucursal (`TI###`, no se factura) y carga a camión de ruta (`RD`/`RUTA`). Suman
     * `importe`. `null` = quien consulta no ve dinero. Opcional: una API anterior no lo manda.
     */
    importe_por_destino?: { clientes: number; traspaso_sucursal: number; carga_ruta: number } | null;
  };
  /**
   * Los pedidos a pintar, lo más nuevo primero por la fecha de la tabla (`[GP.10.5]`: la preventa
   * intercalada por su fecha de entrega). Con `pagina`, sólo los de esa página.
   */
  items: WarehouseOrderRow[];
  /**
   * `true` si `items` se recortó al tope (sólo SIN página); los conteos y totales NO se recortan.
   * Con página siempre es `false`: ningún pedido queda fuera de todas las páginas.
   */
  truncado: boolean;
  /** `[GP.10.5]` Presente si se pidió página (`limit`): qué tramo es y cuántos hay en total con los filtros. */
  pagina?: { offset: number; limit: number; total: number };
  /** `[GP.10.5]` Sucursales con pedidos en el periodo, antes de los filtros: las opciones del selector. */
  sucursales_periodo?: Array<{ codigo: string; nombre: string }>;
  generado_en: string;
}

export interface WarehouseOrderLine {
  renglon: number;
  sku: string;
  descripcion: string | null;
  /** Cantidad y unidad de venta (`kdm2.c9`, `c11`). */
  cantidad: number | null;
  unidad: string | null;
  /** Unidad de presentación del pedido (`c55`); las cuatro cantidades por etapa van en ella. */
  unidad_presentacion: string | null;
  cant_pedida: number | null;
  cant_surtida: number | null;
  cant_checada: number | null;
  cant_embarcada: number | null;
  /** Ubicación capturada en Kepler por etapa (`c59`/`c60`/`c61`). Hoy casi nadie la llena. */
  ubic_surtido: string | null;
  ubic_checado: string | null;
  ubic_embarque: string | null;
  /** Etapa en que se AGREGÓ el renglón (`c28`); no es su estatus. */
  etapa_alta: string | null;
  importe: number | null;
}

export interface WarehouseOrderShipment {
  documento: string;
  fecha: string;
  estatus: string | null;
  guia: string | null;
}

export interface WarehouseOrderDetail {
  pedido: WarehouseOrderRow;
  lineas: WarehouseOrderLine[];
  /** Embarques `U-D-41` que apuntan a este pedido (`c37='40'` + `c39` = folio). */
  embarques: WarehouseOrderShipment[];
}
