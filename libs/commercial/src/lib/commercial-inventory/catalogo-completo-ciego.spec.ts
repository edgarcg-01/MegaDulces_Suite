import { CAMPOS_DEL_CATALOGO_CIEGO } from '@megadulces/contracts';
import { catalogoCompletoCiego, filaCiega, presentacionesDeLosCodigos } from './catalogo-completo-ciego';

/**
 * ⭐⭐ `[ICR.13+13.E7]` El catálogo completo que baja el teléfono para buscar sin red: CIEGO (lista blanca) y con el
 * mismo universo que la búsqueda del servidor (`public.products` sin borrar).
 */

/** Una transacción falsa que contesta las dos lecturas y guarda el SQL que se le pidió. */
function trxFalsa(productos: Record<string, unknown>[], codigos: Record<string, unknown>[]) {
  const sql: string[] = [];
  const trx = {
    raw: async (q: string) => {
      sql.push(q);
      return { rows: q.includes('catalog.product_barcodes') ? codigos : productos };
    },
  };
  return { trx: trx as never, sql };
}

describe('[ICR.13+13.E7] catálogo completo ciego', () => {
  it('⛔ NEGATIVA: un campo que no está en la lista blanca NO viaja (existencia, teórico, precio, costo)', () => {
    const conDeMas = {
      product_id: 'p1', sku: '20011', product_name: 'PAL ESCOBON', brand_name: 'Mara', barcodes: ['7501'], presentaciones: [],
      existencia: 40, expected_qty: 38, precio: 12.5, costo: 9.1,
    };
    const f = filaCiega(conDeMas as never);
    expect(Object.keys(f).sort()).toEqual([...CAMPOS_DEL_CATALOGO_CIEGO].sort());
    expect(JSON.stringify(f)).not.toMatch(/existencia|expected_qty|precio|costo|38|12\.5|9\.1/);
  });

  it('CONTROL: lo que sí es de la lista blanca llega completo; los códigos sin repetir ni vacíos', () => {
    const f = filaCiega({ product_id: 'p1', sku: 'S1', product_name: 'CHOC KINDER', brand_name: null, barcodes: ['7502', '', '7502', ' 7503 '], presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }] });
    expect(f).toEqual({ product_id: 'p1', sku: 'S1', product_name: 'CHOC KINDER', brand_name: null, barcodes: ['7502', '7503'], presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }] });
  });

  it('presentaciones: una por unidad, la primaria es la nativa y va primero; la de menor factor gana el empate', () => {
    expect(presentacionesDeLosCodigos([
      { unit: 'CJA', factor: 40, is_primary: false },
      { unit: 'CJA', factor: 24, is_primary: false },
      { unit: 'PZA', factor: 1, is_primary: true },
      { unit: 'PAQ', factor: null, is_primary: false },
      { unit: null, factor: 3, is_primary: false },
    ])).toEqual([
      { unidad: 'PZA', factor: 1, es_nativa: true },
      { unidad: 'CJA', factor: 24, es_nativa: false },
      { unidad: 'PAQ', factor: null, es_nativa: false },
    ]);
  });

  it('arma cada producto con sus códigos y presentaciones; el SQL sólo lee el universo vivo y nada de existencia', async () => {
    const { trx, sql } = trxFalsa(
      [
        { product_id: 'p1', sku: '20011', product_name: 'PAL ESCOBON', brand_name: 'Mara', barcode: '7501' },
        { product_id: 'p2', sku: '30022', product_name: 'CHOC KINDER', brand_name: null, barcode: null },
      ],
      [
        { product_id: 'p1', barcode: '7501', unit: 'PZA', factor: 1, is_primary: true },
        { product_id: 'p1', barcode: '17501', unit: 'CJA', factor: 40, is_primary: false },
        { product_id: 'p2', barcode: '7502', unit: 'PZA', factor: 1, is_primary: true },
      ],
    );
    const filas = await catalogoCompletoCiego(trx);
    expect(filas.map((f) => [f.product_id, f.barcodes])).toEqual([['p1', ['7501', '17501']], ['p2', ['7502']]]);
    expect(filas[0].presentaciones.map((p) => p.unidad)).toEqual(['PZA', 'CJA']);
    expect(sql).toHaveLength(2);
    expect(sql[0]).toMatch(/FROM public\.products p[\s\S]*WHERE p\.deleted_at IS NULL/);
    // ⛔ Ninguna de las dos lecturas toca lo que haría el conteo NO ciego.
    for (const q of sql) expect(q).not.toMatch(/stock|existencia|expected|precio|price|cost|inventory_count/i);
  });

  it('sin productos no pide los códigos', async () => {
    const { trx, sql } = trxFalsa([], []);
    expect(await catalogoCompletoCiego(trx)).toEqual([]);
    expect(sql).toHaveLength(1);
  });
});
