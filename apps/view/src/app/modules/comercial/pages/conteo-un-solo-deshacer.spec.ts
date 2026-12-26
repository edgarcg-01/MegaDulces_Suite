import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ComercialInventoryCountComponent } from './comercial-inventory-count.component';

/** `[ICR.FL.D1]` Una captura, un solo «Deshacer»: mientras su tarjeta está a la vista, el renglón sólo se marca. */
const recien = (anotado: string | null, fila: { ultima: string | null; total: number | null }): boolean =>
  ComercialInventoryCountComponent.prototype.esLaRecien.call(
    { anotado: () => (anotado ? { scan_uuid: anotado } : null) } as never,
    { ultima: fila.ultima ? { scan_uuid: fila.ultima } : null, total: fila.total } as never,
  );

describe('[ICR.FL.D1] [ICR.FL.D2] lo anotado, una sola vez', () => {
  it('es la recién anotada sólo si la tarjeta tiene ESA captura y sigue viva', () => {
    expect(recien('u1', { ultima: 'u1', total: 6 })).toBe(true);
    expect(recien('u1', { ultima: 'u2', total: 6 }), 'otro renglón conserva su «Deshacer»').toBe(false);
    expect(recien(null, { ultima: 'u1', total: 6 }), 'sin tarjeta, el renglón es la única salida').toBe(false);
    expect(recien('u1', { ultima: 'u1', total: null }), 'ya deshecha').toBe(false);
  });
  it('lo del teléfono sale sólo con capturas por subir', () => {
    const f = readFileSync(join(__dirname, 'comercial-inventory-count.component.ts'), 'utf8');
    expect(f).toContain('@if (porSubir() > 0) {<span>{{ textoLlevas() }}</span>}');
  });
});
