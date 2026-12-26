/**
 * `[PQ.174]` La salida del freno contra el duplicado (`[PQ.70]`).
 *
 * Cuando Kepler ya tiene una OC del mismo proveedor, en la misma sucursal y con productos de la
 * requisición, la Suite no la vuelve a escribir. Hasta el 2026-12-08 el aviso decía «si es la misma
 * compra, no hay que hacer nada más», y la requisición se quedaba aprobada, con el aviso en rojo y
 * sin seguimiento, para siempre (RQ-2026-04230, contra tres OC capturadas a mano el 7-dic).
 *
 * `GET /commercial/replenishment/requisitions/:id` trae `ya_en_kepler` (los documentos que la frenan)
 * y `POST /commercial/replenishment/requisitions/:id/ligar-oc-kepler` la liga a una de esas OC.
 */

/** Un documento de Kepler que frena el envío de una requisición de compra. */
export interface RequisicionDocYaEnKeplerDto {
  /** `oc` = orden de compra (`X-A-35`); `requisicion` = requisición de compra (`X-A-30`). */
  tipo: 'oc' | 'requisicion';
  /** Clave de la sucursal en Kepler (`00`…`08`): se muestra con su nombre. */
  sucursal: string;
  folio: string;
  /** Fecha del documento en Kepler (`c9`), `YYYY-MM-DD`. */
  fecha: string;
  /** La escribió la Suite (`c67 = 'SUITE'`); si no, se capturó a mano en Kepler. */
  suite: boolean;
  /** Referencia del documento (`c11`): si lo mandó la Suite, el folio de su requisición. */
  referencia: string | null;
  /** Estado en Kepler (`c43`): `N` nada recibido, `R` recibido a medias, `F` completo. */
  estado: string | null;
  /** Total del documento en Kepler, con IVA e IEPS (`c16`). `null` si Kepler no lo trae. */
  total_ci: number | null;
  /** Cuántos productos de esta requisición trae el documento. */
  en_comun: number;
  /**
   * Folio de la OTRA requisición de la Suite de la que ya es este documento; `null` si de ninguna.
   * Es suya si la tiene ligada (`oc_folio`), si Kepler la convirtió de su X-A-30 (`c39`), si la Suite
   * la escribió para ella (`kepler_folio`) o si va firmada `SUITE` con su folio de referencia. Lo que
   * es de otra no se liga (409) ni frena por la rama «abierta».
   */
  ligada_a: string | null;
}

/** Inicio del motivo del freno contra el duplicado (`kepler_error`). Las pantallas lo reconocen por él. */
export const MOTIVO_YA_EN_KEPLER = 'No se envió: Kepler ya tiene';

/**
 * `[PQ.202]` Lo que separa el aviso del duplicado del rechazo que ya traía la requisición. Lo escribe el
 * servidor al final de `kepler_error` y lo lee la ficha con `rechazoPrevio`.
 */
export const MARCA_RECHAZO_PREVIO = ' Además, un envío anterior no salió: ';

/** `[PQ.202]` El rechazo que el aviso del duplicado conserva, o `null` si no es del freno o no traía ninguno. */
export function rechazoPrevio(keplerError: string | null | undefined): string | null {
  const m = keplerError ?? '';
  if (!m.startsWith(MOTIVO_YA_EN_KEPLER)) return null;
  const i = m.indexOf(MARCA_RECHAZO_PREVIO);
  return i < 0 ? null : m.slice(i + MARCA_RECHAZO_PREVIO.length).trim() || null;
}

/** Cuerpo de `POST …/requisitions/:id/ligar-oc-kepler`: la OC de Kepler, con sus dos coordenadas. */
export interface RequisicionLigarOcInputDto {
  oc_sucursal: string;
  oc_folio: string;
}

/** Respuesta de `POST …/requisitions/:id/ligar-oc-kepler`. */
export interface RequisicionLigadaOcDto {
  id: string;
  folio: string;
  estado: 'ordered';
  oc_sucursal: string;
  oc_folio: string;
}
