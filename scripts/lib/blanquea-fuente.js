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
 * ⚠️ **Deuda con nombre (ley 9, ADR-056):** esta misma función está copiada hoy en
 * `check-recorte-sin-control.js`, `check-css-tokens.js` y `check-signal-reactivity.js`. Se extrajo
 * acá al escribir `check-guardia-base-real.js` para no sumar una cuarta copia; migrar a las tres
 * existentes queda pendiente y no se hizo en el mismo commit para no tocar compuertas ajenas.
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
