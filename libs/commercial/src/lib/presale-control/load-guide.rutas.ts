/** Lo que cabe en `commercial.load_guides.sales_route`. */
const MAX = 80;

/**
 * `[MCP.82]` El rótulo de rutas de una guía: sin repetir, en orden y sin pasarse de la columna. Las que no caben se
 * cuentan («y 3 más»), no se cortan a la mitad.
 */
export function etiquetaRutas(rutas: readonly string[]): string {
  const unicas = [...new Set(rutas.map((r) => r.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  for (let n = unicas.length; n > 0; n--) {
    const faltan = unicas.length - n;
    const t = unicas.slice(0, n).join(', ') + (faltan ? ` y ${faltan} más` : '');
    if (t.length <= MAX) return t;
  }
  return (unicas[0] ?? '').slice(0, MAX);
}
