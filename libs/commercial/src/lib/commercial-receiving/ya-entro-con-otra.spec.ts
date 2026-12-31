/** `[PQ.112.23]` ¿Ya había entrado con otra orden? (DR46). Los casos son órdenes reales de Padre Hidalgo, medidas el 2026-12-31. */
import { conCuales, conQueEntro, type EntradaDeOtraOrden } from './ya-entro-con-otra';

const e = (sku: string, base: number, oc: string, fecha: string, escaneado_alli = false): EntradaDeOtraOrden => ({ sku, base, oc, fecha, escaneado_alli, entrada: `E${oc}` });
const p = (...x: Array<[string, number]>) => x.map(([sku, base]) => ({ sku, base }));
const ocs = (m: Map<string, EntradaDeOtraOrden> | null) => (m ? conCuales(m).map((c) => `${c.oc}:${c.productos}`) : null);

describe('[PQ.112.23] La misma mercancía con otra orden', () => {
  it('⭐ Fábricas Selectas 0000922: todos entraron once días antes, casi todos con la misma cantidad', () => {
    const productos = p(['A', 60], ['B', 48], ['C', 36], ['D', 100], ['E', 107]);
    const entradas = [e('A', 60, '1279', '2026-12-17'), e('B', 48, '1279', '2026-12-17'), e('C', 36, '1169', '2026-12-17', true), e('D', 100, '1169', '2026-12-17'), e('E', 170, '1169', '2026-12-17')];
    expect(ocs(conQueEntro(productos, '2026-12-28', entradas, true))).toEqual(['1169:3', '1279:2']);
    // Con vale propio también: es cuando la Suite la escribiría dos veces.
    expect(conQueEntro(productos, '2026-12-28', entradas, false)).not.toBeNull();
  });
  it('⛔ un proveedor que surte lo mismo cada semana, en otras cantidades, no se señala', () => {
    const productos = p(['A', 60], ['B', 48], ['C', 36], ['D', 100]);
    const semanaPasada = [e('A', 20, '1', '2026-12-21'), e('B', 48, '1', '2026-12-21'), e('C', 12, '1', '2026-12-21'), e('D', 100, '1', '2026-12-21')];
    expect(conQueEntro(productos, '2026-12-28', semanaPasada, false)).toBeNull();
  });
  it('falta uno solo: no es la misma mercancía', () => {
    expect(conQueEntro(p(['A', 1], ['B', 2], ['C', 3]), '2026-12-28', [e('A', 1, '1', '2026-12-28'), e('B', 2, '1', '2026-12-28')], false)).toBeNull();
    expect(conQueEntro([], '2026-12-28', [e('A', 1, '1', '2026-12-28')], false)).toBeNull();
  });
  it('Cabadas 0001273: el mismo día, y nadie los escaneó en la otra', () => {
    const productos = p(['A', 5], ['B', 9]);
    const otra = [e('A', 7, '1265', '2026-12-18'), e('B', 9, '1265', '2026-12-18')];
    expect(ocs(conQueEntro(productos, '2026-12-17', otra, false))).toEqual(['1265:2']);
    // ⛔ Con su propio vale es otra entrega del mismo proveedor (el que surte diario).
    expect(conQueEntro(productos, '2026-12-17', otra, true)).toBeNull();
    // Si allá sí los escanearon, cada orden tiene lo suyo.
    expect(conQueEntro(productos, '2026-12-17', otra.map((x) => ({ ...x, escaneado_alli: true })), false)).toBeNull();
    expect(conQueEntro(productos, '2026-12-15', otra, false)).toBeNull();
  });
  it('pasados quince días ya no se compara', () => {
    const productos = p(['A', 1], ['B', 2], ['C', 3]);
    const con = (fecha: string) => conQueEntro(productos, '2026-12-28', productos.map((x) => e(x.sku, x.base, '1', fecha)), true);
    expect(con('2026-12-13')).not.toBeNull();
    expect(con('2026-12-12')).toBeNull();
  });
  it('entre dos entradas del mismo producto manda la de la misma cantidad', () => {
    const r = conQueEntro(p(['A', 10], ['B', 5], ['C', 5]), '2026-12-28', [e('A', 4, '1', '2026-12-28'), e('A', 10, '2', '2026-12-20'), e('B', 5, '1', '2026-12-28'), e('C', 5, '1', '2026-12-28')], true);
    expect(r?.get('A')?.oc).toBe('2');
  });
});
