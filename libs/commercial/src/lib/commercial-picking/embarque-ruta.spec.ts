// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver la nota de `allocation.spec.ts`).
import { aParada, llaveDeOrderCode, planDeCarga, restarDias, type PedidoParaCargar } from './embarque-ruta.reglas';
import { documentoKepler } from './kepler-origen';

const p = (order_code: string, parada: number | null, ruta: string | null = 'R1', bultos: number | null = 3): PedidoParaCargar => ({
  order_code,
  sucursal: '01',
  ruta,
  parada,
  bultos,
});

describe('[GP.ST.12] planDeCarga — orden inverso a las paradas', () => {
  it('la última parada se carga primero y la primera queda junto a la puerta', () => {
    const plan = planDeCarga([p('UD4001-0000001', 1), p('UD4001-0000003', 3), p('UD4001-0000002', 2)]);
    expect(plan.orden.map((x) => x.pedido.order_code)).toEqual(['UD4001-0000003', 'UD4001-0000002', 'UD4001-0000001']);
    expect(plan.orden.map((x) => x.secuencia)).toEqual([1, 2, 3]);
    expect(plan.avisos).toEqual([]);
  });

  it('respeta la clave de orden con decimales (9.5 va entre 9 y 10)', () => {
    const plan = planDeCarga([p('A', 9), p('B', 10), p('C', 9.5)]);
    expect(plan.orden.map((x) => x.pedido.order_code)).toEqual(['B', 'C', 'A']);
  });

  it('paradas empatadas van juntas, por folio, y se marcan', () => {
    const plan = planDeCarga([p('UD4001-0000009', 5), p('UD4001-0000002', 7), p('UD4001-0000004', 5)]);
    expect(plan.orden.map((x) => x.pedido.order_code)).toEqual(['UD4001-0000002', 'UD4001-0000004', 'UD4001-0000009']);
    expect(plan.orden.map((x) => x.empate)).toEqual([false, true, true]);
    expect(plan.empates).toEqual([['UD4001-0000004', 'UD4001-0000009']]);
    expect(plan.avisos.join(' ')).toMatch(/comparte parada/);
  });

  it('la misma parada en rutas distintas NO es empate, pero avisa que hay varias rutas', () => {
    const plan = planDeCarga([p('A', 4, 'R1'), p('B', 4, 'R2')]);
    expect(plan.empates).toEqual([]);
    expect(plan.rutas).toEqual(['R1', 'R2']);
    expect(plan.avisos.join(' ')).toMatch(/2 rutas/);
  });

  it('un pedido sin parada va al final (junto a la puerta) y se declara', () => {
    const plan = planDeCarga([p('UD4001-0000005', null), p('UD4001-0000001', 1), p('UD4001-0000002', 2)]);
    expect(plan.orden.map((x) => x.pedido.order_code)).toEqual(['UD4001-0000002', 'UD4001-0000001', 'UD4001-0000005']);
    expect(plan.orden[2]).toMatchObject({ sin_parada: true, secuencia: 3 });
    expect(plan.sin_parada).toEqual(['UD4001-0000005']);
    expect(plan.avisos.join(' ')).toMatch(/UD4001-0000005/);
  });

  it('una parada no numérica cuenta como sin parada, no como 0', () => {
    const plan = planDeCarga([p('A', Number.NaN), p('B', 0)]);
    expect(plan.orden.map((x) => x.pedido.order_code)).toEqual(['B', 'A']);
    expect(plan.sin_parada).toEqual(['A']);
  });

  it('unidad sin pedidos: plan vacío con su aviso, sin error', () => {
    const plan = planDeCarga([]);
    expect(plan.orden).toEqual([]);
    expect(plan.bultos_medidos).toBe(0);
    expect(plan.avisos).toEqual(['La unidad no tiene pedidos por cargar.']);
  });

  it('bultos sin medir no suman 0: se cuentan aparte y se avisa', () => {
    const plan = planDeCarga([p('A', 2, 'R1', 4), p('B', 1, 'R1', null)]);
    expect(plan.bultos_medidos).toBe(4);
    expect(plan.pedidos_sin_bultos).toBe(1);
    expect(plan.avisos.join(' ')).toMatch(/incompleto/);
  });

  it('no muta la lista que recibe', () => {
    const entrada = [p('A', 1), p('B', 2)];
    planDeCarga(entrada);
    expect(entrada.map((x) => x.order_code)).toEqual(['A', 'B']);
  });
});

describe('[GP.ST.10] llaveDeOrderCode', () => {
  it('lee el código que arma documentoKepler (ida y vuelta)', () => {
    const code = documentoKepler({ serie: 1, folio: '0002781' });
    expect(llaveDeOrderCode(code)).toEqual({ serie: 1, folio: '0002781' });
    expect(llaveDeOrderCode(' ud4002-123 ')).toEqual({ serie: 2, folio: '0000123' });
  });

  it('rechaza lo que no es un U-D-40', () => {
    expect(llaveDeOrderCode('UD4101-0000001')).toBeNull();
    expect(llaveDeOrderCode('PD-000123')).toBeNull();
    expect(llaveDeOrderCode('')).toBeNull();
  });
});

describe('aParada y restarDias', () => {
  it('la parada llega como string numeric; vacío o basura es null', () => {
    expect(aParada('9.50')).toBe(9.5);
    expect(aParada(null)).toBeNull();
    expect(aParada('')).toBeNull();
    expect(aParada('x')).toBeNull();
  });

  it('resta días de calendario cruzando mes y año', () => {
    expect(restarDias('2026-12-14', 7)).toBe('2026-12-07');
    expect(restarDias('2026-03-02', 2)).toBe('2026-02-28');
    expect(restarDias('2027-01-03', 7)).toBe('2026-12-27');
    expect(() => restarDias('14/12/2026', 1)).toThrow();
  });
});
