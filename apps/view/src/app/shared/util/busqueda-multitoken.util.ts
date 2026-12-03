/**
 * `[BU.6]` **Una sola forma de buscar en una lista que ya está en el navegador.**
 *
 * El motor del servidor es `applySmartSearch` (multi-token, cualquier orden, acentos aparte).
 * Cuando la lista ya viene entera —la propuesta de comisiones, por ejemplo, llega completa en una
 * sola llamada— no hay a quién preguntarle: se filtra acá. ⛔ Y ahí es donde cada pantalla se
 * inventaba su `.includes()`, que falla con dos palabras en otro orden, con acentos y con un monto
 * escrito con comas (`check:pantalla` D.8 lo marca en 13 pantallas).
 *
 * Esto es ese motor del lado del navegador, **con la misma regla**: la consulta se parte en
 * palabras y **todas** tienen que aparecer, en cualquier orden. Vive en `shared/util` y no en la
 * pantalla que lo estrenó, porque un primitivo inventado en una fase no cierra la fase (ADR-056).
 *
 * ⛔ No hace fuzzy ni corrige dedazos: eso sí es del servidor, que tiene el índice. Acá lo que
 * importa es que «delicias 396» encuentre «396 · DELICIAS» y que «02/12» encuentre un 2026-12-02,
 * para lo cual **quien llama arma el texto buscable con todas las formas del dato** (el código y el
 * nombre de la sucursal, la fecha en sus dos escrituras, el monto con y sin comas).
 */

/** Minúsculas, sin acentos y sin la puntuación que separa un monto o una fecha de su búsqueda. */
export function normalizarBusqueda(s: string): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[$,]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Las palabras de la consulta, ya normalizadas. Vacío = no hay filtro, y eso lo decide quien llama. */
export function tokensDeBusqueda(consulta: string): string[] {
  const n = normalizarBusqueda(consulta);
  return n ? n.split(' ') : [];
}

/**
 * ¿El texto contiene **todas** las palabras de la consulta? Una consulta vacía coincide con todo,
 * que es lo que hace que «sin filtro» no sea un caso especial para quien llama.
 */
export function coincideMultiToken(texto: string, consulta: string): boolean {
  const tokens = tokensDeBusqueda(consulta);
  if (!tokens.length) return true;
  const t = normalizarBusqueda(texto);
  return tokens.every((k) => t.includes(k));
}
