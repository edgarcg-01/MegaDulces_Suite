/**
 * `[PDV.AGT]` R1 — El ticket en el lenguaje de la impresora (ESC/POS), para mandarlo por el programa local de la caja.
 *
 * El texto lo arma `cuerpoTicketVenta` al ancho de la impresora (T1: 42 en la Star de red, lo dice el programa de la caja;
 * a 45, el del navegador, cada renglón lleno se partía en dos): aquí sólo se le quita el escape de HTML, se pasa a la
 * tabla de caracteres de la impresora y se le pone el avance y el corte.
 *
 * Lo medido en la Star BSC10 LAN el 2026-12-17 (firmware 1.4, modo ESC/POS, 72 mm útiles):
 *   · NO se manda «avanza y corta» (`GS V 66 n`): los tres tickets que la llevaban no imprimieron nada; los que
 *     cortaron con `GS V 1` sí.
 *   · Con 4 renglones de avance el corte quedó pegado al texto («muy por dentro»): se avanzan {@link AVANCE_ANTES_DEL_CORTE}.
 *   · No se manda `ESC @` (reiniciar): no hace falta y no se probó aislado.
 */

/** Renglones en blanco entre el último texto y el corte, para que el cabezal deje el ticket fuera de la cuchilla. */
export const AVANCE_ANTES_DEL_CORTE = 6;
/** `GS V 1`: corte parcial, sin avance propio. */
export const CORTE = Uint8Array.of(0x1d, 0x56, 0x01);
/** `ESC a 0` (a la izquierda) y `GS ! 0` (tamaño normal): se fijan al empezar, en vez de reiniciar la impresora. */
const INICIO = Uint8Array.of(0x1b, 0x61, 0x00, 0x1d, 0x21, 0x00);

/**
 * Los caracteres de la tabla de fábrica (PC437) que usa un ticket en español. Lo que no está aquí y lleva acento se
 * escribe sin acento (`Á` → `A`); lo demás fuera de ASCII sale como `?`, nunca como basura.
 */
const PC437: Record<string, number> = {
  'á': 0xa0, 'é': 0x82, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5, 'ü': 0x81, 'Ü': 0x9a, 'É': 0x90,
  '¿': 0xa8, '¡': 0xad, '°': 0xf8, '¢': 0x9b,
};

/** Quita el escape de HTML que trae `cuerpoTicketVenta` (sólo `&`, `<` y `>`, los que escapa). */
export const sinEscapeHtml = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Un texto a bytes de la impresora: ASCII tal cual, español a PC437, `…` a `...`, y lo demás a `?`. */
export function aPc437(texto: string): Uint8Array {
  const out: number[] = [];
  for (const ch of texto.replace(/…/g, '...').replace(/\r\n?/g, '\n')) {
    const c = ch.codePointAt(0) ?? 0x3f;
    if (c === 0x0a || (c >= 0x20 && c < 0x7f)) { out.push(c); continue; }
    if (PC437[ch] !== undefined) { out.push(PC437[ch]); continue; }
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const b = base.codePointAt(0) ?? 0x3f;
    out.push(base.length === 1 && b >= 0x20 && b < 0x7f ? b : 0x3f);
  }
  return Uint8Array.from(out);
}

/** El ticket completo: inicio, el texto renglón por renglón, el avance y el corte. */
export function ticketEscPos(cuerpo: string): Uint8Array {
  // `[PDV.SEG]` El «…» de un renglón recortado ocupa UN carácter en el ticket; en la impresora sería «...» y el renglón
  // pasaría del ancho (44 en vez de 42: el importe saltaba de renglón). En el rollo va como un solo punto.
  const texto = sinEscapeHtml(cuerpo).replace(/…/g, '.').replace(/\s+$/, '') + '\n'.repeat(1 + AVANCE_ANTES_DEL_CORTE);
  const t = aPc437(texto);
  const out = new Uint8Array(INICIO.length + t.length + CORTE.length);
  out.set(INICIO, 0);
  out.set(t, INICIO.length);
  out.set(CORTE, INICIO.length + t.length);
  return out;
}
