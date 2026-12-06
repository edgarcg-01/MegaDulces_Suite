import { diasDesde, fechaCorta, tramoDe, unirVendedores } from './mkt-vistas';
import type { VendedorActividad, VendedorVenta } from './mkt-ranking.service';

const vend = (clave: string, over: Partial<VendedorVenta> = {}): VendedorVenta => ({
  clave, canal: 'mostrador', warehouse_code: '01', warehouse_name: 'Padre Hidalgo', vendedor: 'piso:01:10003', nombre: 'Padre Hidalgo · piso',
  detalle: 'd', fuente: 'piso', paquetes: 10, tickets: 50, total: 0, promos_sin_dato: 0, promos: [{ code: 'A', nombre: 'A', paquetes: 10, precio: null, total: null }], ...over,
});
const act = (clave: string, tickets: number, over: Partial<VendedorActividad> = {}): VendedorActividad => ({
  clave, canal: 'preventa', warehouse_code: '06', warehouse_name: 'Canindo', vendedor: 'x', nombre: clave, detalle: 'd', fuente: 'kepler', tickets, ...over,
});

describe('[MKT.58] vistas de Promociones: lo que la pantalla acomoda', () => {
  it('días y fecha corta', () => {
    expect(diasDesde('2026-11-23', '2026-12-01')).toBe(8);
    expect(diasDesde(null, '2026-12-01')).toBeNull();
    expect(fechaCorta('2026-11-23', '2026-12-01')).toBe('23 nov');
    expect(fechaCorta('2025-05-03', '2026-12-01')).toBe('3 may 2025');
  });

  it('tramos de las no activas por su última venta; sin venta = «nunca», no un tramo inventado', () => {
    const hoy = '2026-12-01';
    expect(tramoDe({ ultima_venta: '2026-10-25' }, hoy)).toBe('meses_1_3');
    expect(tramoDe({ ultima_venta: '2026-07-17' }, hoy)).toBe('meses_3_6');
    expect(tramoDe({ ultima_venta: '2026-05-28' }, hoy)).toBe('mas_6');
    expect(tramoDe({ ultima_venta: null }, hoy)).toBe('nunca');
  });

  it('⭐ une el ranking con la actividad por la clave: tickets totales y %, y aparte los que no vendieron promos', () => {
    const r = unirVendedores([vend('mostrador|01|piso:01:10003')], [act('mostrador|01|piso:01:10003', 200), act('preventa|06|06:1V001', 87), act('preventa|06|06:1V002', 120)]);
    expect(r.con).toHaveLength(1);
    expect(r.con[0]).toMatchObject({ promos: 1, paquetes: 10, tickets_promo: 50, tickets_total: 200, pct: 0.25 });
    expect(r.sin.map((x) => x.clave)).toEqual(['preventa|06|06:1V002', 'preventa|06|06:1V001']);
    expect(r.sin[0]).toMatchObject({ promos: 0, paquetes: 0, pct: 0, venta: null });
  });

  it('[negativa] sin la actividad (aún cargando o falló) NO se pinta 0: el total y el % salen null y no hay «sin promos»', () => {
    const r = unirVendedores([vend('mostrador|01|piso:01:10003')], null);
    expect(r.con[0]).toMatchObject({ tickets_total: null, pct: null });
    expect(r.sin).toEqual([]);
  });

  it('nadie sale dos veces: quien está en el ranking no se repite en «sin promociones»', () => {
    const r = unirVendedores([vend('a'), vend('b')], [act('a', 10), act('b', 10), act('c', 5)]);
    expect([...r.con, ...r.sin].map((x) => x.clave)).toEqual(['a', 'b', 'c']);
  });
});
