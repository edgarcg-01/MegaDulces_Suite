/**
 * ⭐⭐ `[ICR.Z1.27]` **La zona de un supervisor es zona + pasillo** (`TA`, `TB`, …, `BA`, `BB`, `BC`).
 *
 * Edgar, 2-dic: *«adaptemos el sistema a los supervisores que son necesarios (4): pasillo A, B, C,
 * uno por supervisor, y uno en bodega»*. Medido en prod (Yurécuaro): tienda `T` pasillos A(15 racks)
 * B(15) C(9) D(4) E(4); bodega `B` pasillos A(4) B(4) C(1). Con la llave sólo de `zona` ('T'/'B') no
 * se podía repartir por pasillo. Un supervisor puede tener VARIAS (la bodega: BA+BB+BC).
 *
 * Sin pasillo → la zona sola; sin zona ni pasillo → `null` (quien llama lo publica como '-').
 * ⚠️ Es la MISMA llave en todos lados (mapa de la compuerta, muestra por zona, panel, sin nombre,
 * lectura del supervisor): si cambia aquí, cambia en todos.
 */
export function zonaDelSupervisor(zona: string | null | undefined, pasillo: string | null | undefined): string | null {
  const k = `${String(zona ?? '').trim()}${String(pasillo ?? '').trim()}`;
  return k || null;
}

/** La misma llave en SQL, sobre el alias de una fila de `commercial.warehouse_bins`. */
export const zonaDelSupervisorSql = (alias: string): string =>
  `NULLIF(btrim(COALESCE(${alias}.zona, '')) || btrim(COALESCE(${alias}.pasillo, '')), '')`;

/** El rótulo en palabras: 'TA' → «Tienda · pasillo A», 'B' → «Bodega», '-' → «Sin zona». */
export function rotuloDeZona(z: string): string {
  if (z === '-') return 'Sin zona';
  const area = z.charAt(0) === 'T' ? 'Tienda' : z.charAt(0) === 'B' ? 'Bodega' : null;
  if (!area) return z;
  return z.length > 1 ? `${area} · pasillo ${z.slice(1)}` : area;
}
