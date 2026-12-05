import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { leerTablero, limitePedidos, rangoLegible, sinCerrados, textoKepler } from './logistica-dashboard.logic';
import type { PendingByRouteRow } from '../logistica.service';

/**
 * `[FCO.R.1]` **El Dashboard de Logística no publica $0 por lo que no se midió.**
 *
 * Medido el 2026-12-04: la Suite nunca ha cerrado un embarque y la página de entrada de Logística
 * publicaba margen, flete, volumen y costo en $0. Kepler registró 1,058 viajes en esos 30 días.
 * Lo que se fija aquí: sin embarques cerrados no hay cifra (se declara, con los viajes de Kepler);
 * con embarques sin flete o sin gasto capturado, la cifra no se publica o se publica diciendo en
 * cuántos está; y la lista de pedidos dice lo que no sabe.
 *
 * ⚠️ Sin `import` de `vitest`: el runner inyecta los globales.
 */
const cob = (realized: number, with_revenue: number, with_expenses: number) => ({ realized, with_revenue, with_expenses });
const fila = (o: Partial<PendingByRouteRow>): PendingByRouteRow => ({
  route_id: 'r1', route_name: 'Ruta', orders_count: 0, orders_confirmed: 0, orders_pending_approval: 0,
  orders_linked_kepler: 0, total_value: 0, oldest_order_at: '2026-06-19T06:00:00Z', ...o,
});

describe('[FCO.R.1] qué publica el Dashboard de Logística', () => {
  it('sin embarques cerrados (hoy en prod): ninguna cifra se da por medida', () => {
    const l = leerTablero(cob(0, 0, 0));
    expect(l.cerrados).toBe(0);
    expect([l.flete.medida, l.gasto.medida, l.margen.medida]).toEqual([false, false, false]);
  });

  it('con embarques cerrados pero sin gasto capturado, el costo y el margen NO se publican (el 0 es un DEFAULT)', () => {
    const l = leerTablero(cob(10, 10, 0));
    expect(l.flete).toEqual({ medida: true, parcial: null });
    expect(l.gasto.medida).toBe(false);
    expect(l.margen.medida).toBe(false);
  });

  it('con gasto en algunos, se publica diciendo en cuántos; el margen hereda la cobertura', () => {
    const l = leerTablero(cob(10, 10, 3));
    expect(l.gasto).toEqual({ medida: true, parcial: 'gasto en 3 de 10' });
    expect(l.margen).toEqual({ medida: true, parcial: 'gasto en 3 de 10' });
    const ambos = leerTablero(cob(1250, 1000, 3));
    expect(ambos.margen.parcial).toBe('flete en 1,000 de 1,250 · gasto en 3 de 1,250');
  });

  it('con flete y gasto en todos, la cifra va entera, sin chip', () => {
    const l = leerTablero(cob(4, 4, 4));
    expect([l.flete.parcial, l.gasto.parcial, l.margen.parcial]).toEqual([null, null, null]);
    expect(l.margen.medida).toBe(true);
  });
});

describe('[FCO.R.1] la declaración sin embarques cerrados', () => {
  it('nombra el periodo y dónde está la operación (los viajes de Kepler)', () => {
    const d = sinCerrados({ from: '2026-11-04', to: '2026-12-04' }, { count: 1058, with_vehicle: 1049, vehicles: 23 });
    expect(d.titulo).toBe('Ningún embarque de la Suite se cerró del 4 nov al 4 dic');
    expect(d.pista).toContain('sin ellos no hay cifra que mostrar');
    expect(d.pista).toContain('Kepler registró 1,058 viajes en el mismo periodo, 1,049 con unidad de Flotilla.');
  });

  it('si los viajes de Kepler no se pudieron contar, lo dice — no los da por cero', () => {
    expect(textoKepler(null)).toBe('Los viajes de Kepler del periodo no se pudieron contar.');
    expect(textoKepler(undefined)).not.toMatch(/\b0\b/);
    expect(textoKepler({ count: 0, with_vehicle: 0, vehicles: 0 })).toBe('Kepler tampoco registró viajes en el periodo.');
    expect(textoKepler({ count: 1, with_vehicle: 1, vehicles: 1 })).toContain('1 viaje en');
  });

  it('el rango no se corre de zona horaria, y dice el año sólo si cambia', () => {
    expect(rangoLegible('2026-12-01', '2026-12-01')).toBe('del 1 dic al 1 dic');
    expect(rangoLegible('2026-12-20', '2027-01-05')).toBe('del 20 dic 2026 al 5 ene 2027');
  });
});

describe('[FCO.R.1] lo que la lista de pedidos no sabe', () => {
  it('con los números de prod del 2026-12-04: 14 de 2,727 ligados a su documento de Kepler', () => {
    const t = limitePedidos([fila({ orders_count: 2700, orders_linked_kepler: 14 }), fila({ orders_count: 27 })]);
    expect(t).toBe('Un pedido sigue aquí mientras no tenga embarque en la Suite, aunque ya haya salido en un viaje de Kepler: sólo 14 de 2,727 están ligados a su documento de Kepler.');
  });

  it('sin ninguno ligado lo dice; con todos ligados aún declara que la lista no cruza con los viajes', () => {
    expect(limitePedidos([fila({ orders_count: 5 })])).toContain('ninguno de los 5 está ligado');
    expect(limitePedidos([fila({ orders_count: 5, orders_linked_kepler: 5 })])).toContain('la lista todavía no lo cruza con los viajes');
  });

  it('lista vacía: no hay nada que declarar', () => {
    expect(limitePedidos([])).toBeNull();
  });
});

describe('[FCO.R.1] la pantalla usa la lectura (no vuelve a pintar $0)', () => {
  const src = readFileSync(join(__dirname, 'logistica-dashboard.component.ts'), 'utf8');

  it('el vacío del tablero lo decide la cobertura y lo explica `sinCerrados`, dentro de app-load-state', () => {
    expect(src).toContain('<app-load-state');
    expect(src).toContain('[isEmpty]="!lectura()?.cerrados"');
    expect(src).toContain('[emptyHint]="vacio().pista"');
  });

  it('ya no hay un `|| 0` que convierta una cifra ausente en $0', () => {
    expect(src).not.toMatch(/\?\.value\s*\|\|/);
    expect(src).not.toMatch(/gross\s*\|\|\s*0/);
  });

  it('las tablas leen los campos que el backend manda', () => {
    expect(src).toContain('v.shipments_realized');
    expect(src).toContain('v.gross_margin');
    expect(src).toContain('r.actual_km');
    expect(src).not.toMatch(/v\.shipments_count|\bv\.margin\b|\br\.km\b/);
  });

  it('el valor de los pedidos dice que lleva impuestos', () => {
    expect(src).toContain('Valor con impuestos');
  });
});
