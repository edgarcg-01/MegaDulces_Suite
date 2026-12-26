/**
 * ⛔ `[ICR.UI.18]` Después de un toque, ¿el foco vuelve al campo del lector?
 *
 * El lector de códigos es un TECLADO: escribe donde está el foco y termina con Enter. Auditoría del 2026-12-08: ocho
 * botones del conteo (Entendido, Sumar, elegir de la lista, Reintentar, Volver, Cancelar, el chip «Falta que hagas
 * algo» y «Ver/Ocultar» de un nivel) dejaban el foco fuera del campo. Si el botón desaparecía, el foco caía a la
 * página y el siguiente escaneo se perdía sin aviso; si se quedaba, el Enter del lector lo volvía a apretar.
 * `[ICR.MOVIL.1]` lo había arreglado sólo para «Deshacer». La regla vive aquí, una vez, para cualquier botón.
 *
 * No vuelve cuando el foco tiene otro trabajo legítimo: una ventana encima (que contiene su propio foco), la cantidad
 * del producto en pantalla, o un campo de texto donde la persona está escribiendo.
 */
export interface EstadoDelFoco {
  /** El toque fue en un botón o enlace. Un toque en espacio vacío no mueve el foco: con el teclado del teléfono
   *  activo para el código, lo abriría a cada toque. */
  readonly tocoUnBoton: boolean;
  /** `tagName` del elemento con el foco; `null` si es la página (`body`) o nada. */
  readonly etiqueta: string | null;
  /** El elemento con el foco se edita como texto (`contenteditable`). */
  readonly editable: boolean;
  /** Hay una ventana encima: `<dialog open>`, la cámara, una pregunta o el buscador. */
  readonly hayVentana: boolean;
  /** El campo del lector existe y se ve (plegado = no hay qué escanear). */
  readonly campoVisible: boolean;
  /** Hay un producto en pantalla esperando su cantidad: el foco es de la cantidad. */
  readonly cantidadEnPantalla: boolean;
}

const DE_TEXTO = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function debeVolverAlCampo(e: EstadoDelFoco): boolean {
  if (!e.tocoUnBoton || !e.campoVisible || e.cantidadEnPantalla || e.hayVentana) return false;
  if (e.etiqueta === null) return true;
  if (DE_TEXTO.has(e.etiqueta.toUpperCase()) || e.editable) return false;
  return true;
}

/** Una tecla que llegó a la pantalla, y quién tenía el foco. */
export interface TeclaSuelta {
  readonly tecla: string;
  /** Ctrl, Alt o Meta: es un atajo, no un código. */
  readonly conModificador: boolean;
  /** `tagName` de lo que tiene el foco; `null` si es la página. */
  readonly etiqueta: string | null;
  readonly editable: boolean;
}

/**
 * ⛔ `[ICR.FL.E4]` ¿Esta tecla se perdería? Tocar un espacio vacío saca el foco del campo y el lector sigue tecleando a la
 * página: el código se pierde sin aviso (medido en una PDA el 2026-12-26, todos los escaneos hasta volver a tocar el campo).
 * Regresar el foco en cada toque abriría el teclado; regresarlo con la primera tecla no, y la tecla cae ya en el campo.
 * El espacio y el Enter quedan fuera: aprietan el botón que tenga el foco.
 */
export function teclaSinCampo(e: TeclaSuelta): boolean {
  if (e.conModificador || e.tecla === ' ' || [...e.tecla].length !== 1) return false;
  return e.etiqueta === null || !(DE_TEXTO.has(e.etiqueta.toUpperCase()) || e.editable);
}
