/**
 * Deja un fuente TypeScript/JavaScript con la **misma longitud** pero con el contenido de las
 * cadenas y los comentarios en blanco, para que una compuerta pueda buscar un patrón sin que la
 * engañe el mismo patrón CITADO dentro de una cadena o de un comentario.
 *
 * ⛔ Por qué importa: las pruebas de este repo citan código como texto todo el tiempo, y un spec
 * que documenta en su cabecera la forma que la compuerta persigue se marcaría a sí mismo. Medido
 * el 2026-12-15 en `check-recorte-sin-control`: sin blanquear, 8 de sus 14 casos daban falso rojo.
 *
 * Conservar la longitud es lo que permite seguir reportando la línea real del hallazgo.
 *
 * ── ⛔⛔ Una comilla dentro de un literal de expresión regular ──────────────────────────────
 * Este lector **no entiende** `/…/` como literal de regex: no se puede sin parsear TypeScript, y
 * `/` es ambiguo (división o regex) sin saber el contexto. Así que un `s.replace(/"/g, '&quot;')`
 * le parece el comienzo de una cadena.
 *
 * ⭐ Lo que **sí** se puede, y es la regla real del lenguaje: una cadena con `'` o `"` **no cruza
 * el salto de línea** —sólo los template literals con `` ` `` lo hacen—, así que el estrago se
 * acota a esa línea en vez de llevarse el resto del archivo.
 *
 * Medido el 2026-12-16 sobre los 7,297 `.ts`/`.js` de `apps/` y `libs/`: **94 archivos** tienen una
 * regex con comilla, y sin esta regla se borraban **349,217 caracteres de código**; el peor,
 * `libs/trade/src/lib/reports/reports.service.ts`, perdía **35,326** y quedaba ciego casi entero.
 * Una compuerta que lee este texto no encuentra nada ahí y lo reporta como limpio.
 *
 * ⛔ **Lo que sigue sin cubrir, declarado:** tras `/"/g` el resto de ESA línea se blanquea igual, y
 * un `` ` `` dentro de una regex sí puede llevarse varias líneas. Para eso hace falta un parser.
 *
 * ⚠️ `check-css-tokens.js` tiene su propia `sinComentarios()` y **no es esta función**: es para
 * CSS, no toca cadenas (a propósito, para no romper un `https://`) y borra líneas enteras, así que
 * no conserva offsets. No se migra: son dos actos distintos, no dos copias (ley 9).
 */
function blanqueaCadenasYComentarios(src) {
  const out = src.split('');
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      while (i < src.length && src[i] !== '\n') out[i++] = ' ';
      continue;
    }
    if (c === '/' && d === '*') {
      const fin = src.indexOf('*/', i + 2);
      const hasta = fin < 0 ? src.length : fin + 2;
      for (; i < hasta; i++) if (src[i] !== '\n') out[i] = ' ';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      out[i] = ' ';
      i++;
      while (i < src.length) {
        if (src[i] === '\\') {
          out[i] = ' ';
          if (i + 1 < src.length && src[i + 1] !== '\n') out[i + 1] = ' ';
          i += 2;
          continue;
        }
        if (src[i] === c) {
          out[i] = ' ';
          i++;
          break;
        }
        // ⛔ Una cadena con `'` o `"` NO cruza el salto de línea. Sin esto, la comilla de un
        // `/"/g` abre una «cadena» que se come el resto del archivo: 349,217 caracteres en 94
        // archivos, medido el 2026-12-16. El backtick sí puede, y por eso se excluye.
        if (src[i] === '\n' && c !== '`') break;
        if (src[i] !== '\n') out[i] = ' ';
        i++;
      }
      continue;
    }
    i++;
  }
  return out.join('');
}

module.exports = { blanqueaCadenasYComentarios };
