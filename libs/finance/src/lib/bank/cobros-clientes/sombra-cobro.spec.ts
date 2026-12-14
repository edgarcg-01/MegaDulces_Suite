import { describe, expect, it } from 'vitest';

import { saldoAlDia, testigoDeKepler, type CobroKepler } from './sombra-cobro';

describe('saldoAlDia', () => {
  it('suma lo aplicado desde 3 días antes del depósito: la factura que la persona ya saldó vuelve a tener su saldo', () => {
    const f = { fecha: '2026-12-01', saldo: 0, aplicaciones: [{ fecha: '2026-12-09', monto: 1500 }] };
    expect(saldoAlDia(f, '2026-12-08')).toBe(1500);
  });

  it('no suma lo aplicado antes del corte', () => {
    const f = { fecha: '2026-11-01', saldo: 200, aplicaciones: [{ fecha: '2026-11-20', monto: 800 }, { fecha: '2026-12-06', monto: '50.25' }] };
    expect(saldoAlDia(f, '2026-12-08')).toBe(250.25);
  });

  it('una factura emitida después del depósito no existía', () => {
    expect(saldoAlDia({ fecha: '2026-12-09', saldo: 100 }, '2026-12-08')).toBeNull();
  });

  it('sin aplicaciones, el saldo de hoy; las aplicaciones sin fecha no cuentan', () => {
    expect(saldoAlDia({ fecha: '2026-12-01', saldo: 99.99, aplicaciones: null }, '2026-12-08')).toBe(99.99);
    expect(saldoAlDia({ fecha: '2026-12-01', saldo: 10, aplicaciones: [{ fecha: null, monto: 5 }] }, '2026-12-08')).toBe(10);
  });
});

describe('testigoDeKepler', () => {
  const k = (o: Partial<CobroKepler>): CobroKepler => ({ sucursal: '06', folio: '0000100', cliente: 'C1001', total: 1500, fecha_pago: '2026-12-09', forma_pago: '03', facturas: ['0000951'], ...o });
  const p = { sucursal: '06', cliente: 'C1001', factura: '0000951', importe: 1500, dia: '2026-12-08' };

  it('coincide: ese cliente, esa factura, ese importe, dentro de ±5 días', () => {
    expect(testigoDeKepler(p, [k({})]).testigo).toBe('coincide');
  });

  it('otra_factura: ese cliente y ese importe, aplicado a otra factura', () => {
    expect(testigoDeKepler(p, [k({ facturas: ['0000777'] })]).testigo).toBe('otra_factura');
  });

  it('otro_cliente: ese importe en esas fechas, a otro cliente o en otra sucursal', () => {
    expect(testigoDeKepler(p, [k({ cliente: 'C2003' })]).testigo).toBe('otro_cliente');
    expect(testigoDeKepler(p, [k({ sucursal: '08' })]).testigo).toBe('otro_cliente');
  });

  it('sin_cobro: fuera de la ventana o con otro importe, no atestigua', () => {
    expect(testigoDeKepler(p, [k({ fecha_pago: '2026-12-14' }), k({ fecha_pago: '2026-12-02' }), k({ total: 1500.02 })]).testigo).toBe('sin_cobro');
    expect(testigoDeKepler(p, [k({ fecha_pago: '2026-12-13T10:00:00' })]).testigo).toBe('coincide');
  });

  it('prefiere el cobro con esa factura aunque otro del mismo cliente llegue antes en la lista', () => {
    const r = testigoDeKepler(p, [k({ folio: '0000099', facturas: ['0000777'] }), k({})]);
    expect(r.testigo).toBe('coincide');
    expect(r.cobro?.folio).toBe('0000100');
  });

  it('un cobro no atestigua dos depósitos iguales', () => {
    const usados = new Set<string>();
    expect(testigoDeKepler(p, [k({})], usados).testigo).toBe('coincide');
    expect(testigoDeKepler(p, [k({})], usados).testigo).toBe('sin_cobro');
  });
});
