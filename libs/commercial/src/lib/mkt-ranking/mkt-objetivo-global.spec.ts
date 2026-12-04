import { describe, expect, it } from 'vitest';
import { armarRankings, type LineaVenta, type ObjetivoParticipante, type PromoBase, type SucursalInfo } from './mkt-venta.logic';

/**
 * `[MKT.71]` El objetivo GLOBAL de una promoción (aparte de sus renglones sucursal × canal × ruta): sin filtros manda el
 * global; con un filtro de canal, sucursal o zona no se puede partir y manda la suma de los renglones. Se ven los dos.
 */
describe('[MKT.71] objetivo global de la promoción', () => {
  const SUC = new Map<string, SucursalInfo>([
    ['01', { nombre: 'Padre Hidalgo', zona: 'LA PIEDAD' }],
    ['06', { nombre: 'Canindo', zona: 'CANINDO' }],
  ]);
  const L = (x: Partial<LineaVenta> & Pick<LineaVenta, 'ticket' | 'sku'>): LineaVenta => ({
    canal: 'mostrador', warehouse_code: '01', qty: 0, importe: 0, vendedor: null, ...x,
  });
  const lineas: LineaVenta[] = [
    L({ ticket: 'T1', sku: 'P1', qty: 30 }),
    L({ ticket: 'T2', sku: 'P1', qty: 20, warehouse_code: '06' }),
  ];
  const objetivos: ObjetivoParticipante[] = [
    { promo_id: 'A', canal: 'mostrador', warehouse_code: '01', objetivo: 40, semanal: 40, fijo: true },
    { promo_id: 'A', canal: 'mostrador', warehouse_code: '06', objetivo: 10, semanal: 10, fijo: false },
  ];
  const promo = (global: PromoBase['objetivo_global']): PromoBase => ({ promo_id: 'A', code: 'P1', nombre: 'PROMO', productos: [], objetivo_global: global });
  const armar = (global: PromoBase['objetivo_global'], filtro = {}) =>
    armarRankings({ lineas, promos: [promo(global)], objetivos, sucursales: SUC, filtro });

  it('sin global: el objetivo es la suma de los renglones (como siempre)', () => {
    const p = armar(null).promos[0];
    expect([p.objetivo, p.objetivo_fuente, p.objetivo_renglones, p.objetivo_global_semanal]).toEqual([50, 'renglones', 50, null]);
    expect(p.avance).toBe(1);
  });

  it('con global y sin filtros: manda el global (y el total de la página lo suma); los renglones se siguen viendo', () => {
    const r = armar({ semanal: 100, periodo: 100 });
    const p = r.promos[0];
    expect([p.objetivo, p.objetivo_fuente, p.objetivo_renglones, p.objetivo_global_semanal]).toEqual([100, 'global', 50, 100]);
    expect(p.avance).toBe(0.5);
    expect(r.totales.objetivo).toBe(100);
  });

  it('en un rango manda el global PRORRATEADO (periodo), y se sigue viendo el semanal guardado', () => {
    const p = armar({ semanal: 100, periodo: 200 }).promos[0];
    expect([p.objetivo, p.objetivo_global_semanal]).toEqual([200, 100]);
  });

  it('con filtro de sucursal, canal o zona el global no se parte: manda la suma de los renglones de ese filtro', () => {
    const g = { semanal: 100, periodo: 100 };
    const s = armar(g, { sucursal: '01' }).promos[0];
    expect([s.objetivo, s.objetivo_fuente, s.objetivo_global_semanal]).toEqual([40, 'renglones', 100]);
    expect(armar(g, { zona: 'CANINDO' }).promos[0].objetivo).toBe(10);
    expect(armar(g, { canal: 'mostrador' }).promos[0].objetivo_fuente).toBe('renglones');
  });
});
