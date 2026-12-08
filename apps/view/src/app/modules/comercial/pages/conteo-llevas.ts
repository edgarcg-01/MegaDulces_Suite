import { acumuladoPropio, type CapturaPropia } from './conteo-anaquel';

/**
 * ⛔ `[EA.1.5]` (EA-C4) «Llevas N productos» se deriva de lo que ESTA persona anotó en ESTE teléfono, sin lo deshecho.
 *
 * Antes publicaba `mine` de `GET :id/count-progress`: renglones del folio donde `counted_by_1` es la persona, o sea donde
 * fue la ÚLTIMA en capturar (`patch.counted_by_1 = uid`). En un 13+13 varios cuentan el mismo producto en anaqueles
 * distintos: el número bajaba cuando otro anotaba «su» producto, y el rótulo decía «Hoy» sin filtrar fecha.
 *
 * Un producto cuenta una vez aunque se haya anotado en varios anaqueles o niveles (la llave es el producto, o el código
 * si se anotó sin nombre).
 */
export function productosAnotados(capturas: readonly CapturaPropia[]): number {
  const productos = new Set<string>();
  for (const c of capturas) {
    if (c.deshecha) continue;
    const llave = c.product_id ?? (c.barcode ? `codigo:${c.barcode}` : null);
    if (!llave || productos.has(llave)) continue;
    if (acumuladoPropio(capturas, c)) productos.add(llave);
  }
  return productos.size;
}

export function textoDeLlevas(n: number): string {
  return n === 1 ? 'Llevas 1 producto anotado en este teléfono' : `Llevas ${n} productos anotados en este teléfono`;
}
