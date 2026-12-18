/**
 * `[PQ.190]` La carga de traspaso en el Andén (anexo T §10.9, DT23–DT26 firmadas el 2026-12-15).
 *
 * Una carga son los vales de traspaso abiertos del mismo origen y el mismo destino: se cuentan juntos, porque bajan juntos
 * del camión, y cada uno conserva su cierre y su recepción en Kepler. No es una tabla: la identifican sus `session_ids`,
 * que viajan en el cuerpo (en la dirección, junto con la credencial, 23 identificadores no caben).
 *
 * ⛔ **Se cuenta a ciegas (DT11).** Nada de lo que se contesta antes de «Terminé de contar» (`ResultadoDeCarga`) dice
 * cuánto venía, cuántos productos trae, ni que lo leído sobra o no viene en el embarque. Un campo así agregado a
 * `CargaAbierta`, `ConteoDeCarga` o `LecturaEnCarga` rompe el conteo: hay una prueba que lo busca.
 */
import type { EtiquetasParaLaPc } from './recepcion-por-oc.contract';

/** Una carga por recibir, en la lista de la sucursal. */
export interface CargaPorRecibir {
  /** Sucursal que embarcó. */
  origin: string;
  origin_name: string;
  /** Día del embarque más viejo que sigue pendiente (`AAAA-MM-DD`, hora de México). */
  since: string;
  /** Alguien ya la está contando. */
  counting: boolean;
}

export interface CargasPorRecibirResponse {
  warehouse_code: string;
  warehouse_name: string;
  /** Aquí los traspasos se reciben por carga. Donde no, siguen como hasta hoy: un vale por embarque, en el Andén. */
  by_load: boolean;
  loads: CargaPorRecibir[];
}

/** Un embarque pendiente de un origen, para decir si viene en el camión (DT29): folio y día, nada de lo que trae. */
export interface EmbarquePorRecibir {
  /** Lo que se manda en `shipments` al abrir la carga. El folio solo no basta: Kepler lo repite entre series. */
  ref: string;
  /** Folio del embarque en Kepler, el del papel del chofer. */
  shipment: string;
  /** Día en que salió (`AAAA-MM-DD`, hora de México). */
  day: string;
  /** Ya está en una carga que alguien empezó a contar. */
  counting: boolean;
}

export interface EmbarquesPorRecibirResponse {
  warehouse_code: string;
  warehouse_name: string;
  origin: string;
  origin_name: string;
  /** Del más viejo al más nuevo. */
  shipments: EmbarquePorRecibir[];
}

export interface AbrirCargaRequest {
  /** Sucursal que recibe (2 dígitos). */
  warehouse: string;
  /** Sucursal que embarcó. */
  origin: string;
  /** Los embarques que vienen en el camión (`ref`). Sólo ésos abren vale; sin la lista, todos los pendientes del origen. */
  shipments?: string[];
}

/** Los vales de la carga. Va en el cuerpo de toda llamada después de abrir. */
export interface CargaRequest {
  session_ids: string[];
}

export interface LeerEnCargaRequest extends CargaRequest {
  barcode: string;
  /** Cuántas iguales (DT24), enteras. 1 si no viene. */
  qty?: number;
  /** La cantidad escrita a mano, en `line_unit`, cuando el código no dice cuánto trae (`contar_a_mano`). */
  line_qty?: number;
  /** La unidad que pidió `contar_a_mano`. Obligatoria con `line_qty`: evita sumar cajas donde se pidieron paquetes. */
  line_unit?: string;
  /** Llave de la lectura, puesta por el equipo antes de mandarla: repetirla no suma dos veces. */
  client_uuid: string;
}

/**
 * El 409 `contar_a_mano`: el código no dice cuánto trae y la cantidad se escribe en `unidad_del_renglon`. Sin esa unidad no
 * hay en qué escribirla: el producto viene en el embarque en dos unidades distintas.
 */
export interface CantidadAMano {
  error: 'contar_a_mano';
  sku: string;
  name: string | null;
  unidad_del_renglon: string | null;
}

export interface DeshacerEnCargaRequest extends CargaRequest {
  /** La llave de la lectura. Se deshace entera, aunque haya quedado en varios embarques. */
  client_uuid: string;
}

export interface RecontarEnCargaRequest extends CargaRequest {
  sku: string;
}

export interface CerrarCargaRequest extends CargaRequest {
  /** La de `ResultadoDeCarga`: si alguien contó algo después, no se cierra (409 `conteo_cambio`). */
  revision: string;
  /**
   * `[PQ.199]` DT41: la caducidad de cada producto de `to_label`, que se imprime en sus etiquetas. `expiry: null` = no
   * caduca. Falta uno → 409 `faltan_caducidades` y no se cierra nada.
   */
  expiries?: CaducidadEnCarga[];
}

/** `[PQ.199]` La caducidad de un producto que llegó en cajas sin etiqueta. */
export interface CaducidadEnCarga {
  sku: string;
  /** `AAAA-MM-DD` (el día no importa: el empaque dice el mes), o `null` si no caduca. */
  expiry: string | null;
}

/** `[PQ.199]` Un producto que llegó en cajas contadas por su código: se etiqueta al cerrar, una vez (DT41). */
export interface PorEtiquetarEnCarga {
  sku: string;
  name: string | null;
  /** Cuántas cajas: cuántas etiquetas van a salir. */
  boxes: number;
}

/** Una lectura como la ve quien cuenta: «+1 CJA = 22 PAQ, Paleta X». */
export interface LecturaEnCarga {
  client_uuid: string | null;
  /** Lo que se escaneó. */
  barcode: string;
  sku: string;
  name: string | null;
  /** Cuántas de lo escaneado. */
  qty: number;
  unit: string | null;
  /** Su equivalente en la unidad en que se cuenta el producto. */
  line_qty: number;
  line_unit: string | null;
  /** La cantidad se escribió a mano. */
  by_hand: boolean;
  /** Ya estaba hecho: es un reintento y no cambió nada. */
  repeated: boolean;
  /**
   * `[PQ.199]` La caja, si se leyó su etiqueta de la Suite (DT40): no se le pide caducidad ni se imprime otra vez.
   * `null` u omitido: se leyó un código de producto.
   */
  box?: CajaEnLectura | null;
}

/** `[PQ.199]` La caja de una lectura por etiqueta. */
export interface CajaEnLectura {
  /** El número de la etiqueta (`4` + 9 dígitos). */
  number: string;
  /** El número de la caja en su recepción: «caja 4». */
  consecutive: number;
  /** `AAAA-MM-DD`, o `null` si se recibió sin caducidad. */
  expiry: string | null;
}

/** Un producto contado, en lo que se escaneó. Lo último que se leyó, arriba. */
export interface ProductoEnCarga {
  sku: string;
  name: string | null;
  by_unit: Array<{ unit: string | null; qty: number }>;
  line_qty: number;
  line_unit: string | null;
  last_at: string;
}

export interface ConteoDeCarga {
  products: ProductoEnCarga[];
  /** La última lectura viva de quien pregunta: la que deshace «Deshacer». */
  last: LecturaEnCarga | null;
  /** Alguien ya terminó de contar una vez y vio lo embarcado de esta carga. Dice que se vio, no qué se vio. */
  revealed: boolean;
}

export interface CargaAbierta extends ConteoDeCarga {
  session_ids: string[];
  warehouse_code: string;
  warehouse_name: string;
  origin: string;
  origin_name: string;
}

/** Un embarque de la carga. Sólo se nombra en las diferencias y al cerrar. */
export interface EmbarqueDeCarga {
  session_id: string;
  /** Folio del vale de la Suite. */
  folio: string;
  /** Folio del embarque en Kepler. */
  shipment: string;
}

export interface DiferenciaDeCarga {
  sku: string;
  name: string | null;
  kind: 'faltante' | 'sobrante';
  /** La unidad de `expected` y `counted`. */
  unit: string | null;
  expected: number;
  counted: number;
  /** Con qué se embarcó, si las dos cantidades salen enteras en él: para decir «2 de 5 cajas». */
  pack: { unit: string; factor: number } | null;
  /** El embarque y la ficha del producto no dicen lo mismo de cuánto trae esa presentación (DT18). */
  factor_mismatch: boolean;
  /** Folios de los embarques que lo traen; vacío si no venía en ninguno. */
  shipments: string[];
}

/**
 * Un producto con cajas de más en un embarque y de menos en otro: el total puede cuadrar y aun así, al cerrar, se reclama lo
 * que le falta al segundo.
 */
export interface CruceDeCarga {
  sku: string;
  name: string | null;
  /** La unidad de las cantidades. */
  unit: string | null;
  shipments: Array<{ shipment: string; expected: number; counted: number }>;
}

/** «Terminé de contar»: aquí se destapa lo embarcado, y queda escrito quién fue el primero. */
export interface ResultadoDeCarga {
  revision: string;
  /** Productos que cuadraron. */
  matched: number;
  differences: DiferenciaDeCarga[];
  /** Los que no cuadran embarque por embarque, aparte: pueden estar también en `matched` o en `differences`. */
  crossed: CruceDeCarga[];
  arrived: EmbarqueDeCarga[];
  /** Sin nada suyo contado: no se cierran y siguen pendientes (DT25). */
  not_arrived: EmbarqueDeCarga[];
  /** `[PQ.199]` Lo que llegó en cajas sin etiqueta: pide su caducidad y al cerrar se etiqueta (DT41). */
  to_label?: PorEtiquetarEnCarga[];
  /** `[PQ.199]` Cajas que se contaron por su etiqueta: ya traen caducidad y no se imprimen otra vez (DT40). */
  labeled_boxes?: number;
}

export interface CierreDeCarga {
  /** Cerrados en esta llamada o en un intento anterior. */
  closed: EmbarqueDeCarga[];
  not_arrived: EmbarqueDeCarga[];
  failed: Array<EmbarqueDeCarga & { reason: string }>;
  /** Lo que sobró: se reporta y no va a Kepler (DT13). */
  to_report: DiferenciaDeCarga[];
  /** Cuántos faltantes de los vales cerrados quedaron reclamados a la sucursal que embarcó. */
  claimed: number;
  /** Se recibió y NO entró a la existencia, porque el producto no está en el catálogo de la Suite. */
  not_stocked: Array<{ sku: string; name: string | null }>;
  /**
   * `[PQ.199]` Las etiquetas de lo que llegó sin etiqueta, por producto y vale (DT41). La llave es
   * `pq199:<vale>:<clave>`: la pantalla la conoce antes de cerrar y así la PC no imprime dos veces lo que ella misma imprimió.
   */
  labels?: EtiquetasParaLaPc[];
  /** `[PQ.199]` Cuántas PC de quien cerró recibieron esas etiquetas. */
  pcs_printing?: number;
}

/** `[PQ.199]` La llave del envío de etiquetas de un producto de un vale de la carga. */
export function llaveDeEtiquetasDeCarga(sessionId: string, sku: string): string {
  return `pq199:${String(sessionId).trim()}:${String(sku).trim().toUpperCase()}`;
}
