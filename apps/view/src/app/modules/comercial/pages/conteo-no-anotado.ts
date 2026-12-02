/**
 * ⭐ `[ICR.Z1.3]` (auditoría visual del PM, pm-11) **«Lo cuenta otro» NUNCA dice «Anotado».**
 *
 * Cuando a quien contó un producto en el primer conteo la cola le da el segundo conteo de un anaquel
 * donde también vive ese producto, su captura NO entra al folio: queda para otra persona. La pantalla
 * decía «✓ Anotado: Japonés 800 g granel · 4 bolsas» (mentira), sumaba un aviso efímero abajo y
 * tachaba la captura como «deshecha». Ahora: una tarjeta neutral que dice que NO se anotó y por qué,
 * sin aviso efímero, y la captura sale de «lo anotado».
 *
 * El teléfono lo sabe ANTES de mandar cuando la captura del primer conteo está en este teléfono; si
 * no, lo dice el servidor (`lo_cuenta_otro`) y la tarjeta se corrige en cuanto llega.
 */

/** Lo que la regla necesita de una captura propia de este teléfono. */
export interface CapturaPropiaMin {
  count_id: string | null;
  product_id: string | null;
  barcode: string | null;
  capture_pass: number | null;
  deshecha: boolean;
}

/** El texto de la tarjeta (contrato de pantalla §4, «Lo contaste en el primer conteo»). */
export function textoNoSeAnoto(nombre: string | null | undefined): string {
  return `No se anotó: ${nombre?.trim() || 'este producto'} — lo contaste en el primer conteo; déjalo, lo cuenta otra persona`;
}

/**
 * ¿Esta captura del SEGUNDO conteo es de un producto que esta persona contó en el primero (en este
 * teléfono)? Entonces no se anota: lo cuenta otra persona. Sin `product_id` se compara el código.
 */
export function loContasteEnElPrimero(
  capturas: readonly CapturaPropiaMin[],
  nueva: { count_id: string | null; product_id: string | null; barcode: string | null; capture_pass: number | null },
): boolean {
  if (nueva.capture_pass !== 2) return false;
  return capturas.some(
    (c) =>
      !c.deshecha &&
      c.count_id === nueva.count_id &&
      c.capture_pass === 1 &&
      (nueva.product_id ? c.product_id === nueva.product_id : !!nueva.barcode && c.barcode === nueva.barcode),
  );
}
