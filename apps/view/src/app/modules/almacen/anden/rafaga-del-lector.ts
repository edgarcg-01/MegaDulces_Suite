/**
 * El lector escribe donde esté el foco. En un campo de cantidad o de fecha, el código de la siguiente caja se volvía la
 * cantidad (`83403` piezas) y la caja no se contaba (auditoría de «Recibir compra», 2026-12-24).
 *
 * Una ráfaga del lector se distingue por la velocidad: sus teclas llegan casi juntas y termina con Enter. Nadie teclea así.
 */
/** Entre dos teclas del lector pasan unos milisegundos; entre dos de una persona, más de 80. */
export const MS_ENTRE_TECLAS = 45;
/** Del último número al Enter del lector. */
const MS_AL_ENTER = 150;
/** El código más corto que se lee es la clave de un producto, de 5 letras. */
const MIN_CODIGO = 5;

export class RafagaDelLector {
  private texto = '';
  private ultima = Number.NEGATIVE_INFINITY;
  private antes = '';

  /** Lo que está por escribirse, con lo que el campo decía antes. Devuelve si viene a velocidad de lector. */
  entra(texto: string | null, valor: string, ahora = performance.now()): boolean {
    const seguido = ahora - this.ultima <= MS_ENTRE_TECLAS;
    if (!seguido) { this.texto = ''; this.antes = valor; }
    this.texto += texto ?? '';
    this.ultima = ahora;
    return seguido;
  }

  /** Con Enter: el código que leyó el lector y lo que decía el campo antes, o null si lo tecleó una persona. */
  enter(ahora = performance.now()): { codigo: string; antes: string } | null {
    const codigo = this.texto.trim();
    const es = codigo.length >= MIN_CODIGO && ahora - this.ultima <= MS_AL_ENTER;
    const r = es ? { codigo, antes: this.antes } : null;
    this.texto = '';
    this.ultima = Number.NEGATIVE_INFINITY;
    return r;
  }
}
