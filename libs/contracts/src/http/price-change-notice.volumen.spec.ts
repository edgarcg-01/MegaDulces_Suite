import { agruparPorCodigo, resumirCambios, type PriceChangeRow } from './price-change-notice.contract';

/** `[CPK.1.7.6]` Un precio por volumen en la lista y en el aviso: es otro renglón del papel, con su cantidad. */
const lista = (sku: string, unidad: string, antes: number, ahora: number, hora = '10:00:00'): PriceChangeRow =>
  ({ sku, name: `PROD ${sku}`, unidad, precio_anterior: antes, precio_nuevo: ahora, delta: Math.round((ahora - antes) * 100) / 100, es_baja: false, hora });
type P = [desde: number, precio: number] | null;
const vol = (sku: string, antes: P, ahora: P, hora = '10:00:00'): PriceChangeRow => ({
  sku, name: `PROD ${sku}`, unidad: 'PZA', precio_anterior: antes?.[1] ?? null, precio_nuevo: ahora?.[1] ?? null,
  delta: antes && ahora ? Math.round((ahora[1] - antes[1]) * 100) / 100 : null, es_baja: false, hora,
  volumen: { desde_anterior: antes?.[0] ?? null, desde_nuevo: ahora?.[0] ?? null },
});

describe('[CPK.1.7.6] precio por volumen en los cambios de precio', () => {
  it('⭐ siempre cuenta de un lado: cambia de precio, nace, se quita o pide otra cantidad', () => {
    const dir = (a: P, b: P) => agruparPorCodigo([vol('1', a, b)])[0].direccion;
    expect([dir([3, 10], [3, 9]), dir([3, 9], [3, 10])]).toEqual(['baja', 'sube']);
    expect([dir(null, [3, 9]), dir([3, 9], null)]).toEqual(['baja', 'sube']);
    expect([dir([6, 9], [3, 9]), dir([3, 9], [6, 9])]).toEqual(['baja', 'sube']);
    // Los conteos cuadran, que es lo que exige la tabla del aviso.
    expect(resumirCambios([vol('1', null, [3, 9]), vol('2', [3, 9], [6, 9]), lista('3', 'PZA', 5, 6)]))
      .toEqual({ productos: 3, suben: 2, bajan: 1, sin_precio: 0, volvieron: 0 });
  });

  it('⛔ no se encadena con el precio de lista de la misma unidad', () => {
    const [p] = agruparPorCodigo([lista('1', 'PZA', 10, 12, '09:00:00'), vol('1', [3, 9], [3, 11], '10:00:00')]);
    expect(p.filas.map((f) => [f.precio_anterior, f.precio_nuevo, !!f.volumen])).toEqual([[10, 12, false], [9, 11, true]]);
  });

  it('dos cambios el mismo día se leen de punta a punta, con sus cantidades; si volvió, no se avisa', () => {
    const [p] = agruparPorCodigo([vol('1', [5, 9], [5, 8], '12:00:00'), vol('1', [3, 9], [5, 9], '09:00:00')]);
    expect(p.filas).toHaveLength(1);
    expect(p.filas[0]).toMatchObject({ precio_anterior: 9, precio_nuevo: 8, delta: -1, volumen: { desde_anterior: 3, desde_nuevo: 5 } });
    expect(resumirCambios([vol('1', [3, 9], [5, 9], '09:00:00'), vol('1', [5, 9], [3, 9], '12:00:00')])).toMatchObject({ productos: 0, volvieron: 1 });
    expect(resumirCambios([vol('1', null, [5, 9], '09:00:00'), vol('1', [5, 9], null, '12:00:00')])).toMatchObject({ productos: 0, volvieron: 1 });
  });
});
