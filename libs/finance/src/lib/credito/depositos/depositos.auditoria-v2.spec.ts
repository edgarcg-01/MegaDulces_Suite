import { describe, expect, it } from 'vitest';
import type { EvidenciaCruda } from '../../cortes-sucursales/llegada-al-banco';
import { armarDepositos, clasificarCobros, rangoDe, type CobroCrudo, type Rango } from './depositos.armado';

/**
 * `[CAU.8.3]` Lo que corrigió la segunda auditoría de «Depósitos» (2026-12-21, v2), por el camino real
 * `clasificarCobros` → `armarDepositos` (la prueba de `depositos.armado.spec.ts` arma el mapa a mano y no lo recorre).
 * Archivo aparte para no tocar las pruebas que ya estaban en `main`.
 */

const HOY = '2026-12-21';
function ev(p: Partial<EvidenciaCruda> & { folio: string }): EvidenciaCruda {
  return {
    sucursal: '06', c4: 7, c5: 1, fecha: '2026-12-01', total: '1000.00', cuenta: '4176',
    renglones: [], asientos: [], cuenta_bancos: 'BBVA 4176', libro_hasta: '2026-12-18', ...p,
  };
}
const renglon = { cuenta: 'BBVA 4176', fecha: '2026-12-02', monto: '1000.00', concepto: 'DEPOSITO', pareo: 'motor-tes', ligado_en: '2026-12-03T10:00' };
function cobro(p: Partial<CobroCrudo> & { folio: string }): CobroCrudo {
  return {
    sucursal: '06', fecha: '2026-12-01', cliente_code: 'C1', cliente_nombre: 'Cliente uno', monto: '1000.00',
    medio_cobro: 'banco', cuenta_tesoreria: 'BBVA 4176', ...p,
  };
}
const rango: Rango = rangoDe({}, HOY);
const FRESCO = { data_as_of: '2026-12-21T16:00:00.000Z', status: 'fresh', stale: false, age_human: '1 min', inputs: [] } as const;

describe('[CAU.8.3] auditoría del 2026-12-21 (v2): la frontera clasificarCobros → armarDepositos, sin mapa hecho a mano', () => {
  const armarReal = (cobros: CobroCrudo[], evs: EvidenciaCruda[], r: Rango = rango, no_medido?: Array<'vendedores' | 'posibles'>) =>
    armarDepositos({
      rango: r, calculado_en: '2026-12-21T16:00:00.000Z', freshness: FRESCO, cobros, llegadas: clasificarCobros(cobros, evs),
      vendedores: new Map(), posibles: [], no_medido,
    });

  it('un cobro sin evidencia en la conciliación es «todavía no se sabe · sin documento», nunca «sin cuenta de banco»', () => {
    const r = armarReal([cobro({ folio: 'S' }), cobro({ folio: 'E' })], [ev({ folio: 'E', renglones: [renglon] })]);
    expect(r.cobros.find((c) => c.folio === 'S')).toMatchObject({ clase: 'no_se_sabe', motivo: 'sin_documento' });
    expect(r.cobros.find((c) => c.folio === 'E')?.clase).toBe('en_banco');
    expect(r.rango.otro.cobros).toBe(0);
  });

  it('un cobro que entró a Caja General no está «en el banco»: es otra cuenta', () => {
    const c = cobro({ folio: 'CG', medio_cobro: 'caja' });
    const asiento = { entrada: 'E1', fecha: '2026-12-02', monto: '1000.00', estado: 'posted', corte: null, corte_estado: null };
    const r = armarReal([c], [ev({ folio: 'CG', asientos: [asiento] })]);
    expect(r.cobros[0]).toMatchObject({ clase: 'otro', estado: 'en_caja_general' });
    expect(r.rango.en_banco.cobros).toBe(0);
  });

  it('lo de antes del periodo que entró a otra cuenta también sube (no está confirmado en el banco)', () => {
    const r = armarReal([cobro({ folio: 'P', fecha: '2026-09-10', medio_cobro: 'puente' })], [ev({ folio: 'P', fecha: '2026-09-10' })]);
    expect(r.antes_del_rango.otro).toEqual({ cobros: 1, monto: 1000 });
    expect(r.cobros.map((c) => c.folio)).toEqual(['P']);
  });

  it('las lecturas que fallaron viajan en la respuesta; sin fallas, la lista va vacía', () => {
    expect(armarReal([cobro({ folio: '1' })], [], rango, ['vendedores']).no_medido).toEqual(['vendedores']);
    expect(armarReal([cobro({ folio: '1' })], []).no_medido).toEqual([]);
  });

  it('un rango entero antes de que Bancos conciliara los cobros se rechaza con el porqué, no da «sin cobros»', () => {
    expect(() => rangoDe({ desde: '2026-06-01', hasta: '2026-06-30' }, HOY)).toThrow(/1 de agosto de 2026/);
    expect(rangoDe({ desde: '2026-06-01', hasta: '2026-08-05' }, HOY)).toMatchObject({ desde: '2026-08-01', hasta: '2026-08-05' });
  });
});
