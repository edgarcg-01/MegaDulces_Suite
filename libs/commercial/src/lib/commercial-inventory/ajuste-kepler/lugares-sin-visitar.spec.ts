/**
 * `[ICR.8E.45]` Un lugar que el recuento no visitó se queda con su primer conteo. Lo esperado se saca a mano de cada caso, y el
 * testigo es Kepler con todos los documentos capturados: tiene que decir lo que hay en el piso.
 */
import { calcularAjusteContraFoto, type RenglonFolioEntrada } from './ajuste-contra-la-foto';
import { enSalidaYEntrada, loRectificado, type ProductoDePrevencion } from './salida-y-entrada';

const FECHA = '2026-12-02';
const calcular = (foto: number, x: Partial<ProductoDePrevencion>) => {
  const folio: RenglonFolioEntrada[] = [{
    product_id: null, sku: 'P1', nombre: 'Producto P1', unidad: 'PZA', foto, contado: x.contado_al_cierre ?? null, no_comparable: false, libro_al_generar: null,
    costo_folio: 10, costo_resuelto: null, costo_fuente_resuelto: null, costo_veredicto: null, ajuste_del_cierre: 0, accion_del_cierre: 'no_ajusta',
  }];
  const neto = calcularAjusteContraFoto(folio, [], { siembra_con_negativos: true, libro_medido: true, fecha_documento: FECHA, fuente: 'adjustment_qty' });
  const p: ProductoDePrevencion = {
    sku: 'P1', recount_id: 'r1', contado: true, recuento: 0, contado_al_cierre: null, lo_fijo_el_cierre: false, sin_ficha: false, movido: 0, kepler_al_recontar: null, ...x,
  };
  return enSalidaYEntrada(folio, neto, new Map([['P1', p]]), { fecha_documento: FECHA, prevencion_termino: true });
};
const kepler = (c: ReturnType<typeof calcular>, foto: number, movido = 0) =>
  c.lotes.flatMap((l) => l.renglones.map((r) => (l.documento === 'N-A-30' ? 1 : -1) * r.cantidad)).reduce((a, b) => a + b, foto + movido);

describe('[ICR.8E.45] con cuánto queda un producto que se recontó sin pasar por todos sus lugares', () => {
  it.each([
    // recontado, sin visitar, primer conteo, movido → queda, sumado, ya estaba
    ['la tienda bajó y la bodega sigue ahí', 70, 2500, 2600, -20, 2570, 2500, false],
    ['no falta ningún lugar', 70, 0, 100, 0, 70, 0, false],
    ['la bodega completa ya está en la tienda', 1176, 600, 1200, -50, 1176, 0, true],
    ['se vendió lo mismo que había en bodega y la tienda se resurtió', 16, 25, 41, -25, 16, 0, true],
    ['en la tienda ya no había, y la bodega no se movió', 0, 414, 417, 0, 414, 414, false],
    ['faltó un anaquel de la misma tienda', 9, 5, 15, -1, 14, 5, false],
  ] as [string, number, number, number, number, number, number, boolean][])('%s', (_n, recuento, falta, alCierre, movido, cantidad, sumado, yaEstaba) => {
    expect(loRectificado({ recuento, sin_visitar: falta, contado_al_cierre: alCierre, movido })).toEqual({ cantidad, sumado, ya_estaba: yaEstaba });
  });
});

describe('[ICR.8E.45] la rectificación con lugares sin visitar', () => {
  it('sale lo viejo y entra lo recontado más lo que faltó visitar; Kepler queda con lo que hay en el piso', () => {
    // 2,600 al cierre (100 en tienda, 2,500 en bodega); se venden 20 y en la tienda se recuentan 70.
    const c = calcular(2650, { contado_al_cierre: 2600, recuento: 70, sin_visitar: 2500, movido: -20 });
    const r = c.lotes.filter((l) => l.seccion === 'prevencion').flatMap((l) => l.renglones.map((x) => [l.documento, x.cantidad, x.contado]));
    expect(r).toEqual([['N-D-30', 2580, 2570], ['N-A-30', 2570, 2570]]);
    expect([kepler(c, 2650, -20), c.bloqueos]).toEqual([2570, []]);
    expect(c.declarado.join(' ')).toMatch(/1 producto\(s\) se recontaron sin pasar por todos los lugares.*P1/);
  });

  it('si lo que faltó visitar ya se había pasado, no se suma, y se dice', () => {
    const c = calcular(600, { contado_al_cierre: 1200, recuento: 1176, sin_visitar: 600, movido: -50 });
    expect([kepler(c, 600, -50), c.bloqueos]).toEqual([1176, []]);
    expect(c.declarado.join(' ')).toMatch(/ya se había pasado: P1/);
    expect(c.declarado.join(' ')).not.toMatch(/sin pasar por todos/);
  });

  it('si no se sabe cuánto había en lo que faltó, bloquea en vez de borrarlo', () => {
    const c = calcular(2650, { contado_al_cierre: 2600, recuento: 70, sin_visitar: null });
    expect(c.bloqueos.map((b) => b.sku)).toEqual(['P1']);
    expect(c.lotes.some((l) => l.seccion === 'prevencion')).toBe(false);
  });
});
