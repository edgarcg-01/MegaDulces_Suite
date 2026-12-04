import { describe, expect, it } from 'vitest';
import { armarPlantilla, CLAVE_CAMIONETA, puestosSinVenta, type VentaDeClave } from './mkt-plantilla-ruta.logic';
import { PREFIJO_CAMIONETA } from './mkt-ranking.service';
import type { FiltroVenta, SucursalInfo } from './mkt-venta.logic';

/**
 * `[MKT.58]` Los vendedores de ruta que no vendieron en su canal salen de la PLANTILLA, no de la venta. Casos tomados de
 * la semana 48 en prod: camionetas 321/322 sin venta; 20005 vendió, pero fuera de vecinal; 1V002 está en la
 * configuración de comisiones y es ruta VECINAL (no una camioneta sin venta).
 */
describe('[MKT.58] puestos de ruta sin venta', () => {
  const sucursales = new Map<string, SucursalInfo>([
    ['01', { nombre: 'Padre Hidalgo', zona: 'LA PIEDAD' }],
    ['07', { nombre: 'Morelia Madero', zona: 'MORELIA' }],
    ['08', { nombre: 'Morelia Abastos', zona: 'MORELIA' }],
  ]);
  const todo: FiltroVenta = { canal: null, sucursal: null, zona: null };
  const plantilla = armarPlantilla(
    [{ suc: '01', codigo: '1V001' }, { suc: '01', codigo: '1V002' }, { suc: '08', codigo: '20005' }, { suc: null, codigo: null }],
    [{ suc: '01', codigo: '1V002' }, { suc: '07', codigo: '321' }, { suc: '07', codigo: '322' }, { suc: '01', codigo: '21' }],
  );
  // La actividad del periodo (lo que ya sale en la lista): 1V001 vendió vecinal y la camioneta 21 vendió.
  const claves = new Set(['preventa|01|01:1V001', 'preventa|01|01:1V002', 'ruta|01|ruta:21']);
  const kepler: VentaDeClave[] = [
    { warehouse_code: '08', vendedor: '08:20005', canal: 'mostrador', tickets: 38 },
    { warehouse_code: '08', vendedor: '08:20005', canal: 'credito', tickets: 29 },
    { warehouse_code: '08', vendedor: '08:20005', canal: 'mayoreo', tickets: 2 },
  ];

  it('la llave de camioneta es la misma que la del servicio', () => {
    expect(CLAVE_CAMIONETA).toBe(PREFIJO_CAMIONETA);
  });

  it('cada código en un solo canal: 1V002 es vecinal, no camioneta; sin código o sin sucursal no entra', () => {
    expect(plantilla.map((p) => `${p.canal}|${p.warehouse_code}|${p.codigo}`).sort()).toEqual([
      'preventa|01|1V001', 'preventa|01|1V002', 'preventa|08|20005', 'ruta|01|21', 'ruta|07|321', 'ruta|07|322',
    ]);
  });

  it('salen sólo los que no aparecen en su canal: 321 y 322 sin venta; 20005 vendió en otro canal', () => {
    const r = puestosSinVenta(plantilla, claves, kepler, todo, sucursales);
    expect(r.map((x) => `${x.codigo}:${x.estado}`)).toEqual(['321:sin_venta', '322:sin_venta', '20005:otro_canal']);
    const g = r.find((x) => x.codigo === '20005')!;
    expect(g.otros_canales).toEqual(['credito', 'mayoreo', 'mostrador']);
    expect(g.tickets_otros).toBe(69);
    expect(g.clave).toBe('preventa|08|08:20005');
    expect(r.find((x) => x.codigo === '321')!.clave).toBe('ruta|07|ruta:321');
  });

  it('respeta el filtro: Ruta vecinal no muestra camionetas; la zona LA PIEDAD no muestra Morelia', () => {
    expect(puestosSinVenta(plantilla, claves, kepler, { ...todo, canal: 'preventa' }, sucursales).map((x) => x.codigo)).toEqual(['20005']);
    expect(puestosSinVenta(plantilla, claves, kepler, { ...todo, zona: 'LA PIEDAD' }, sucursales)).toEqual([]);
    expect(puestosSinVenta(plantilla, claves, kepler, { ...todo, canal: 'mayoreo' }, sucursales)).toEqual([]);
  });
});
