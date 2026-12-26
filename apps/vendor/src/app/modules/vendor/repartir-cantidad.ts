/**
 * `[MCP.41.2]` Un producto con DOS renglones (el mismo producto surtido de dos sucursales de la zona):
 * cómo llevar su TOTAL a lo que el vendedor tecleó sin tocar de más.
 *
 * La fila de Tomar pedido muestra la suma de los renglones del producto. Hasta el 2026-12-09 el
 * volcado le ponía ese total sólo al PRIMER renglón y dejaba el otro igual: con 5 de una sucursal y
 * 3 de otra, la fila decía 8; el vendedor tecleaba 10 y el pedido quedaba en 13. Ése es uno de los
 * «se reescriben las cantidades».
 *
 * Regla: la diferencia se aplica al renglón objetivo (el que la fila trata como suyo: el primero).
 * Si hay que BAJAR más de lo que tiene, el resto se quita de los otros, del último al primero. Nunca
 * se crea un renglón ni se mueve mercancía de sucursal. Sólo devuelve los renglones que cambian; un
 * renglón que queda en 0 se devuelve con 0 (quien llama lo quita).
 */
export interface RenglonDeProducto {
  id: string;
  quantity: number | string;
}

export function repartirTotal(
  renglones: readonly RenglonDeProducto[],
  deseado: number,
): Array<{ id: string; quantity: number }> {
  if (!renglones.length) return [];
  const meta = Math.max(0, Math.floor(Number(deseado) || 0));
  const actual = renglones.map((r) => Math.max(0, Number(r.quantity) || 0));
  const nuevo = [...actual];
  const total = actual.reduce((s, q) => s + q, 0);
  let delta = meta - total;
  if (delta > 0) {
    nuevo[0] += delta;
  } else if (delta < 0) {
    // Primero del objetivo, luego de los demás del último al primero.
    const orden = [0, ...renglones.map((_, i) => i).slice(1).reverse()];
    for (const i of orden) {
      if (delta === 0) break;
      const quita = Math.min(nuevo[i], -delta);
      nuevo[i] -= quita;
      delta += quita;
    }
  }
  return renglones
    .map((r, i) => ({ id: r.id, quantity: nuevo[i], antes: actual[i] }))
    .filter((c) => c.quantity !== c.antes)
    .map(({ id, quantity }) => ({ id, quantity }));
}
