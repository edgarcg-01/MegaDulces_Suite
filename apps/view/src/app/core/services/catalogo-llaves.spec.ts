import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { llavesDelCatalogo, type FilaDeCatalogo } from './catalogo-llaves';

/**
 * ⛔⛔ `[EA.1.8]` Un código de barras de dos productos no se reconoce en el teléfono: se pregunta (con señal) o se
 * anota por código (sin señal). CONTROL: el guardado de antes, una entrada por código pisada por la última.
 */

const fila = (barcode: string, product_id: string, sku: string | null = null): FilaDeCatalogo =>
  ({ barcode, product_id, sku, product_name: product_id });

/** El de antes: un mapa por llave; la última fila gana. */
function guardadoDeAntes(rows: FilaDeCatalogo[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of rows) if (r.barcode) m.set(r.barcode, r.product_id ?? '');
  return m;
}

const mapa = (rows: FilaDeCatalogo[]) => new Map(llavesDelCatalogo(rows).entradas.map(([k, r]) => [k, r.product_id]));

describe('[EA.1.8] el catálogo del teléfono no adivina un código compartido', () => {
  it('⛔ dos productos con el mismo código: la llave no se guarda y se pide borrar', () => {
    const rows = [fila('7501', 'cuchara'), fila('7501', 'tenedor')];
    expect(guardadoDeAntes(rows).get('7501'), 'CONTROL: antes el teléfono decía «tenedor»').toBe('tenedor');
    const { ambiguas } = llavesDelCatalogo(rows);
    expect(mapa(rows).has('7501')).toBe(false);
    expect(ambiguas).toEqual(['7501']);
  });

  it('el SKU de cada uno sigue: es su puerta propia', () => {
    const m = mapa([fila('7501', 'cuchara', 'C1'), fila('7501', 'tenedor', 'T1')]);
    expect(m.get('sku:C1')).toBe('cuchara');
    expect(m.get('sku:T1')).toBe('tenedor');
  });

  it('el MISMO producto con el código en dos unidades no es ambiguo', () => {
    const rows = [fila('7501', 'cuchara'), fila('7501', 'cuchara')];
    expect(mapa(rows).get('7501')).toBe('cuchara');
    expect(llavesDelCatalogo(rows).ambiguas).toEqual([]);
  });

  it('el código exacto gana al normalizado, como en el servidor', () => {
    // «07501» de B se normaliza a «7501», que es el código exacto de A: el teléfono dice A, no se vuelve ambiguo.
    const rows = [fila('75010001', 'A'), fila('075010001', 'B')];
    const m = mapa(rows);
    expect(m.get('75010001')).toBe('A');
    expect(m.get('075010001')).toBe('B');
    expect(llavesDelCatalogo(rows).ambiguas).toEqual([]);
  });

  it('⛔ dos productos cuyo código normalizado coincide (sin dueño exacto): el normalizado no se guarda', () => {
    const rows = [fila('075010001', 'A'), fila('0075010001', 'B')];
    const m = mapa(rows);
    expect(m.get('075010001')).toBe('A');
    expect(m.get('0075010001')).toBe('B');
    expect(m.has('75010001')).toBe(false);
    expect(llavesDelCatalogo(rows).ambiguas).toEqual(['75010001']);
  });

  it('sin código entra por SKU', () => {
    expect(mapa([fila('', 'x', 'S9')]).get('sku:S9')).toBe('x');
  });

  it('el servicio usa estas llaves y borra las ambiguas que dejó un catálogo anterior', () => {
    const fuente = readFileSync(join(__dirname, 'inventory-offline.service.ts'), 'utf8');
    expect(fuente).toContain('const { entradas, ambiguas } = llavesDelCatalogo(rows);');
    expect(fuente).toContain('await this.db.inventoryCatalog.bulkDelete(ambiguas.map((k) => `${countId}:${k}`));');
    expect(fuente).not.toContain('entries.push({ id: `${countId}:${r.barcode}`, ...base });');
  });
});
