import { armarPlanDeFichaUnica, type UnidadDeFicha } from './ficha-unica.armador';
import type { EstadoDePrecioEnServidor } from './precio-producto.armador';

/** `[CPK.1.9.5]` Un nivel en $0.00 de una unidad sin tocar frena; el freno dice con qué se quita, sólo si de veras se quita. Datos inventados. */
const estado = (preciosPaq: string): EstadoDePrecioEnServidor => ({
  servidor: '01',
  ficha: { sku: 'P1', proveedor: 'PR1', iva: '0', ieps: '0', unidades: ['PAQ', 'CJA', null], factores: [null, '10', '0'], costos: ['40.00', '400.00', '0'], markups: ['20.0000', '10.0000', '0'], precios: [preciosPaq, '440.00', '0'] },
  lista: [{ proveedor: 'PR1', costo: '40.00', descuentos: ['0', '0'], totales: ['40.00', '400.00', '0'] }],
  tramos: [{ unidad: 'PAQ', nivel: '1', desde: '3', hasta: '999999', markup: '15.0000', precio: '0.00' }],
} as unknown as EstadoDePrecioEnServidor);
const toca = (unidad: string, x: Partial<UnidadDeFicha>): UnidadDeFicha => ({ unidad, markup: null, precio: null, redondear: false, niveles: null, ...x });
const plan = (e: EstadoDePrecioEnServidor, ...u: UnidadDeFicha[]) => armarPlanDeFichaUnica([e], u, null, 'prueba').planes[0];

describe('[CPK.1.9.5] la salida de un nivel que no sale de su costo', () => {
  it('dice qué unidad falta tocar, y al tocarla ya no frena', () => {
    const e = estado('48.00');
    expect(plan(e, toca('CJA', { markup: '12' })).motivos).toEqual(['un precio por volumen no sale de su costo y su markup: redondea o teclea también el precio de paquete']);
    expect(plan(e, toca('CJA', { markup: '12' }), toca('PAQ', { redondear: true }))).toMatchObject({ motivos: [] });
  });
  it('CONTROL: si tocarla no lo arregla, no lo promete', () => {
    // El paquete cuesta distinto en la otra sucursal: tampoco se puede tocar, y eso se queda dicho como antes.
    const a = estado('48.00'), b = estado('49.20');
    Object.assign(b, { servidor: '02' }); b.ficha.costos = ['41.00', '400.00', '0']; b.lista[0].totales = ['41.00', '400.00', '0'];
    const dos = (...u: UnidadDeFicha[]) => armarPlanDeFichaUnica([a, b], u, null, 'prueba').planes.flatMap((p) => p.motivos).join();
    expect(dos(toca('CJA', { markup: '12' }), toca('PAQ', { redondear: true }))).toContain('son distintos entre sucursales');
    expect(dos(toca('CJA', { markup: '12' }))).toContain('este producto todavía no se cambia desde aquí');
  });
});
