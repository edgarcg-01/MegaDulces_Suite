import { describe, expect, it } from 'vitest';
import type { CobroClienteDto, OpenInvoiceDto } from '@megadulces/contracts';

import { pagoEnPalabras, pagosDelBanco } from './cartera-pagos-banco';
import { cambiarMonto, cuentaDelReparto, iniciarReparto, marcarFactura, repartoParaEnviar } from './cartera-reparto';

/** `[CAU.4.5]` Repartir un depósito entre facturas, en el detalle del cliente. Datos inventados. */

const f = (folio: string, balance: number, date = '2026-11-20'): OpenInvoiceDto =>
  ({ docto: `UD0801-${folio}`, folio, date, due_date: '2026-12-05', amount: balance, balance });
const FACTURAS = [f('0000101', 6000), f('0000102', 7300.5), f('0000103', 2500)];

describe('[CAU.4.5] el reparto en la pantalla', () => {
  it('al marcar, cada factura se llena con lo que falta, hasta su saldo: la última queda parcial', () => {
    let l = iniciarReparto(FACTURAS);
    l = marcarFactura(l, 'UD0801-0000101', true, 10000);
    expect(cuentaDelReparto(l, 10000).texto).toMatch(/^Faltan .*4,000\.00 por repartir$/);
    l = marcarFactura(l, 'UD0801-0000102', true, 10000);
    expect(l.map((x) => x.monto)).toEqual([6000, 4000, null]);
    expect(cuentaDelReparto(l, 10000)).toMatchObject({ falta: 0, listo: true, texto: 'Cuadra con el depósito', error: null });
  });

  it('marcar cuando ya no falta nada deja la factura en cero y no se puede mandar', () => {
    let l = iniciarReparto(FACTURAS);
    l = marcarFactura(l, 'UD0801-0000101', true, 6000);
    l = marcarFactura(l, 'UD0801-0000103', true, 6000);
    expect(l[2].monto).toBe(0);
    expect(cuentaDelReparto(l, 6000)).toMatchObject({ listo: false, error: 'La factura 0000103 no lleva monto' });
  });

  it('corregir un monto: si sobra lo dice, si pasa del saldo lo dice, vacío la desmarca', () => {
    let l = marcarFactura(iniciarReparto(FACTURAS), 'UD0801-0000101', true, 6000);
    l = cambiarMonto(l, 'UD0801-0000101', 5000);
    expect(cuentaDelReparto(l, 6000).texto).toMatch(/^Faltan .*1,000\.00/);
    l = cambiarMonto(l, 'UD0801-0000101', 6500);
    expect(cuentaDelReparto(l, 6000)).toMatchObject({ listo: false, error: expect.stringMatching(/^A la factura 0000101 le quedan/) });
    expect(cuentaDelReparto(l, 6000).texto).toMatch(/^Sobran/);
    l = cambiarMonto(l, 'UD0801-0000101', null);
    expect(cuentaDelReparto(l, 6000)).toMatchObject({ marcadas: 0, listo: false });
  });

  it('los centavos no se pierden: 0.10 + 0.20 cuadra con 0.30', () => {
    let l = iniciarReparto([f('1', 0.1), f('2', 0.2)]);
    l = marcarFactura(l, 'UD0801-1', true, 0.3);
    l = marcarFactura(l, 'UD0801-2', true, 0.3);
    expect(cuentaDelReparto(l, 0.3).listo).toBe(true);
  });

  it('lo que se manda: sólo las marcadas, con su docto y su monto', () => {
    let l = marcarFactura(iniciarReparto(FACTURAS), 'UD0801-0000102', true, 2000);
    l = cambiarMonto(l, 'UD0801-0000102', 2000);
    expect(repartoParaEnviar(l, '06', 'C1001')).toEqual({ branch: '06', customer: 'C1001', invoices: [{ docto: 'UD0801-0000102', amount: 2000 }] });
  });
});

describe('[CAU.4.5] «por repartir» en Pagos del banco', () => {
  const r = (o: Partial<CobroClienteDto>): CobroClienteDto => ({
    renglon_banco: 'A', fecha_banco: '2026-12-10', importe: 10000, evidencia: 'C1001', estado: 'a_mano', motivo: 'sin_factura_exacta', por: 'codigo',
    sucursal: null, cliente: null, cliente_nombre: null, cuentas: [], factura: null, forma_pago: null, testigo: null, cobro_kepler: null, registro: null,
    registrable: false, bloqueo: null, ...o,
  });

  it('el que se puede repartir lo dice, y va después de lo listo y antes de lo que va a mano', () => {
    expect(pagoEnPalabras(r({ splittable: true }), true)).toMatchObject({ toca: 'repartir', texto: 'No cuadra con una sola factura: repártelo entre sus facturas' });
    expect(pagoEnPalabras(r({ splittable: true }), false).texto).toMatch(/quien tiene la llave/);
    expect(pagoEnPalabras(r({}), true).toca).toBe('a_mano');
    const orden = pagosDelBanco([r({ renglon_banco: 'M' }), r({ renglon_banco: 'R', splittable: true })], true).pagos.map((p) => p.x.renglon_banco);
    expect(orden).toEqual(['R', 'M']);
  });
});
