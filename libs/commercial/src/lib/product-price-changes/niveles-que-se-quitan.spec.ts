import { armarPlanDeVolumen, type EstadoDePrecioEnServidor, normalizarVolumen, type TramoKepler } from '@megadulces/platform-core';
import { escalasDelPlan } from './precio-publicado';

// `[CPK.1.9.8]` «Se quita 1 nivel de hoy» sólo cuando de veras quedan menos. Kepler numera los niveles desde 0 al guardar y muchos vienen
// numerados desde 1: cambiar de número no es quitarlo. Datos inventados: pieza con costo 40.00.
const NIVELES = [['3', '5', '15.0000', '46.00'], ['6', '9', '12.0000', '44.80'], ['10', '999999', '10.0000', '44.00']] as const;
const estado = (servidor: string, desdeNumero: number, cuantos: number): EstadoDePrecioEnServidor => ({
  servidor,
  ficha: { clave: 'X1', descripcion: 'PRUEBA', proveedor: 'P1', iva: '0', ieps: '0', unidades: ['PZA', null, null], factores: ['1', '0', '0'], costos: ['40.00', '0', '0'], markups: ['20.0000', '0', '0'], precios: ['48.00', '0', '0'] },
  lista: [{ proveedor: 'P1', costo: '40.00', descuentos: ['0', '0', null], totales: ['40.00', '0', '0'] }],
  tramos: NIVELES.slice(0, cuantos).map(([desde, hasta, markup, precio], i): TramoKepler => ({ unidad: 'PZA', nivel: String(i + desdeNumero), desde, hasta: i === cuantos - 1 ? '999999' : hasta, markup, precio })),
});
const quita = (estados: EstadoDePrecioEnServidor[], ...desdes: string[]) => {
  const niveles = desdes.map((desde, i) => ({ desde, hasta: i === desdes.length - 1 ? null : String(Number(desdes[i + 1]) - 1), markup: String(14 - i) }));
  const v = normalizarVolumen([{ unidad: 'PZA', niveles }]);
  const planes = armarPlanDeVolumen(estados, v.propuesta);
  expect([v.errores, planes.flatMap((p) => p.motivos)]).toEqual([[], []]);
  const [s] = escalasDelPlan(planes);
  return [s.levels.length, s.removed];
};

describe('cuántos niveles se quitan [CPK.1.9.8]', () => {
  it.each([0, 1])('numerados desde %i: si quedan los mismos, ninguno; si queda uno menos, uno', (desde) => {
    const e = [estado('01', desde, 3)];
    expect(quita(e, '3', '6', '10')).toEqual([3, 0]);
    expect(quita(e, '4', '8', '12')).toEqual([3, 0]); // otras cantidades, los mismos tres
    expect(quita(e, '3', '6')).toEqual([2, 1]);
    expect(quita(e, '3')).toEqual([1, 2]);
  });
  it('agregar un nivel no quita ninguno', () => {
    expect(quita([estado('01', 1, 2)], '3', '6', '10')).toEqual([3, 0]);
  });
  it('con sucursales distintas dice la que más pierde, y las demás no la tapan', () => {
    const red = [estado('01', 1, 2), estado('03', 1, 3), estado('05', 0, 1)];
    expect(quita(red, '3', '6')).toEqual([2, 1]);
    expect(quita([...red].reverse(), '3', '6')).toEqual([2, 1]);
  });
});
