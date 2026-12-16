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
  loads: CargaPorRecibir[];
}

export interface AbrirCargaRequest {
  /** Sucursal que recibe (2 dígitos). */
  warehouse: string;
  /** Sucursal que embarcó. */
  origin: string;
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
}

/** Una lectura como la ve quien cuenta: «+1 CJA = 22 PAQ, Paleta X». */
export interface LecturaEnCarga {
  client_uuid: string | null;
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

/** «Terminé de contar»: aquí se destapa lo embarcado. */
export interface ResultadoDeCarga {
  revision: string;
  /** Productos que cuadraron. */
  matched: number;
  differences: DiferenciaDeCarga[];
  arrived: EmbarqueDeCarga[];
  /** Sin nada suyo contado: no se cierran y siguen pendientes (DT25). */
  not_arrived: EmbarqueDeCarga[];
}

export interface CierreDeCarga {
  /** Cerrados en esta llamada o en un intento anterior. */
  closed: EmbarqueDeCarga[];
  not_arrived: EmbarqueDeCarga[];
  failed: Array<EmbarqueDeCarga & { reason: string }>;
  /** Lo que sobró: se reporta y no va a Kepler (DT13). */
  to_report: DiferenciaDeCarga[];
}
