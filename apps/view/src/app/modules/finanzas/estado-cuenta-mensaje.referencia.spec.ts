import { describe, expect, it } from 'vitest';
import { mensajeEstadoCuenta, mensajeVendedor } from './estado-cuenta-mensaje';
import type { CarteraDetalle } from './cartera.service';

/**
 * `[CAU.3.7]` El WhatsApp del estado de cuenta le pide al cliente la referencia con la que su pago se aplica solo
 * (`MD` + sucursal + código, la misma regla que lee el banco, de contracts).
 */
const DET = (saldo: number, cliente_code = 'C3040') => ({
  hoy: '2026-12-17',
  cliente: { sucursal: '06', cliente_nombre: 'CLIENTE DE PRUEBA', cliente_code, vendedor: '501', vendedor_nombre: '501 Vendedor Prueba' },
  saldo, vencido: 0, saldo_a_favor: 0, partidas: [],
}) as unknown as CarteraDetalle;

describe('[CAU.3.7] referencia de pago en el WhatsApp', () => {
  it('al cliente, con saldo, le pide escribirla', () => {
    expect(mensajeEstadoCuenta(DET(1000))).toContain('escriba en la referencia o el concepto: *MD06C3040*');
    expect(mensajeEstadoCuenta(DET(1000), 'https://x.test/deposito/abc')).toContain('*MD06C3040*');
  });

  it('al vendedor también, para que se la pase al cliente', () => {
    expect(mensajeVendedor(DET(1000))).toContain('Su referencia de pago: *MD06C3040*');
  });

  it('sin saldo, o con un código que no cabe, no pide ninguna', () => {
    expect(mensajeEstadoCuenta(DET(0))).not.toContain('MD06');
    expect(mensajeEstadoCuenta(DET(1000, 'AAAA 99'))).not.toContain('referencia');
    expect(mensajeVendedor(DET(0))).not.toContain('referencia de pago');
  });
});
