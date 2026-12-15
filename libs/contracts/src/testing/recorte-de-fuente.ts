/**
 * ⭐⭐ `[ICR.R1.1d]` **Recortar un pedazo de código fuente sin que el recorte mienta.**
 *
 * Decenas de pruebas de este repo afirman cosas sobre el CÓDIGO: leen un archivo, recortan el
 * cuerpo de una función y miran qué hay dentro. Hasta el 2026-12-15 cada una lo hacía a mano, así:
 *
 *     const cuerpo = FUENTE.slice(i, FUENTE.indexOf('\n  }\n', i));
 *
 * ⛔ `indexOf` devuelve **−1** cuando no encuentra, y `slice(i, −1)` **no falla**: devuelve desde
 * `i` hasta el final del archivo. El instrumento, en vez de medir una función, mide todo lo que
 * viene después — y nadie se entera. Dos casos medidos ese día:
 *
 *   · `precedencia-del-factor.spec.ts` acusaba a `resolverFactorVerificado` (1,106 caracteres,
 *     limpio) por algo que estaba 200 líneas más abajo, en otra función: el recorte devolvía
 *     **12,000 de 12,001** caracteres.
 *   · `anden-menu.spec.ts` medía **4,817** caracteres donde el método tiene **368**.
 *
 * ⚠️ Y cómo falla depende de la aserción, que es lo que lo vuelve peor: con `not.toContain` da
 * **falso rojo** (acusa a quien no fue); con `toContain` da **falso VERDE** — encuentra lo que
 * busca en otra función y no se ve nunca.
 *
 * Esta pieza existe para que esa comprobación no se escriba 133 veces (ley 9). Lo que aporta:
 *
 *   1. **Revienta con un mensaje que nombra el ancla que faltó**, en vez de devolver de más.
 *   2. **Lee normalizando `\r\n`**: en Windows los archivos están en CRLF y un ancla con salto de
 *      línea (`'\n  }\n'`) no aparece nunca, así que la prueba salía roja en la máquina de cada
 *      dev y verde en el CI (Linux, LF).
 *   3. **Busca el cierre A PARTIR del inicio del tramo.** Al hacerlo a mano era común escribir
 *      `X.slice(X.indexOf(a), X.indexOf(b))`, donde la `b` se busca desde el principio del
 *      archivo: si hay una `b` ANTES de la `a`, el tramo sale vacío y la prueba pasa sobre la nada.
 *
 * ⛔ Lo que NO hace: no entiende sintaxis. Recorta texto entre dos anclas; si las anclas están mal
 * elegidas, el tramo estará mal — sólo garantiza que **existen** y que el orden es el correcto.
 */
import { readFileSync } from 'node:fs';

/** Lee un archivo de código para inspeccionarlo, con los finales de línea normalizados. */
export function leerFuente(ruta: string): string {
  return readFileSync(ruta, 'utf8').replace(/\r\n/g, '\n');
}

/** La posición de `ancla`, o revienta nombrándola. Nunca devuelve −1. */
export function posicionDe(fuente: string, ancla: string, desde = 0): number {
  const i = fuente.indexOf(ancla, desde);
  if (i < 0) throw new Error(`el recorte no halló «${ancla}»${desde ? ` desde ${desde}` : ''}: la prueba mediría otra cosa`);
  return i;
}

/** La última aparición de `ancla` antes de `hasta`, o revienta nombrándola. */
export function posicionAtras(fuente: string, ancla: string, hasta?: number): number {
  const i = hasta === undefined ? fuente.lastIndexOf(ancla) : fuente.lastIndexOf(ancla, hasta);
  if (i < 0) throw new Error(`el recorte no halló «${ancla}» hacia atrás: la prueba mediría otra cosa`);
  return i;
}

/**
 * El tramo entre dos anclas. Cada una es texto (se busca) o un número (se usa tal cual).
 * Sin `hasta`, va desde `desde` hasta el final.
 */
export function tramoDe(fuente: string, desde: string | number, hasta?: string | number): string {
  const ini = typeof desde === 'number' ? desde : posicionDe(fuente, desde);
  if (hasta === undefined) return fuente.slice(ini);
  const fin = typeof hasta === 'number' ? hasta : posicionDe(fuente, hasta, ini);
  if (fin < ini) throw new Error(`el recorte quedó al revés: el cierre está antes del inicio`);
  return fuente.slice(ini, fin);
}
