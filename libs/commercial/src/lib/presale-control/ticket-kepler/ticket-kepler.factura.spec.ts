/**
 * `[MCP.40.1.2]` + `[MCP.40.1.3]` La factura no fiscal del ticket armado por la Suite, y la cuenta de ventas.
 *
 * Control con respuesta conocida: la prueba en vivo del 2026-12-05 en la caja 4 de la 01. El ticket `0004012`
 * (cliente 10449, ruta 1V001, $21.64) se convirtió en Kepler en `UD1201-0003461` a las 21:41, con la póliza de
 * diario 4741: `115` C $21.64 · `205-002` A $1.38 · `401-004` A $20.26; renglones con `c24` = `c31` = cantidad
 * (3 y 1) y `c50` = costo estándar ($5.00 y $2.40); el ticket quedó `F` con saldo 0 y pendiente 0.
 */
import { CATALOGO_UD12_MEDIDO, planFacturaNoFiscal } from '@megadulces/platform-core';

import { armarTicket, type CapturaTicket, type ClienteTicket, type FichaTicket } from './ticket-kepler.armador';
import { CUENTA_VENTAS_RUTA_01, cuentaDeVentas, facturaDelTicket, type EntradaFactura } from './ticket-kepler.factura';

const fichas = new Map<string, FichaTicket>([
  ['83400', { nombre: 'PAPA', unidadBase: 'PZA', iva: 0, ieps: -8, costoEstandar: 5, costoPresentacion: 5, factorPresentacion: 1, precioLista: 6.75, costoPromedio: 5, existencia: 286 }],
  ['91100', { nombre: 'BEBIDA', unidadBase: 'PZA', iva: 0, ieps: 0, costoEstandar: 2.4, costoPresentacion: 2.4, factorPresentacion: 1, precioLista: 3.01, costoPromedio: 2.4, existencia: 631 }],
]);
const cliente: ClienteTicket = {
  clave: '10449', nombre: 'CLIENTE 10449', rfc: 'XAXX010101000', c33: 'CALLE 40', c34: 'MEXICO, LA PIEDAD', c35: 'MICHOACAN 59340',
  condicion: 'Pago de contado', diasCredito: 0, c19: '0',
};
const capTicket: CapturaTicket = { caja: 4, apertura: 143, folio: '0004012', fecha: '2026-12-05', hora: '21:37', usuario: '61', vendedor: '1V001', marca: 'PD-2026-02937' };
const entrada = (cambios: Partial<EntradaFactura> = {}): EntradaFactura => ({
  sucursal: '01', catalogo: { ...CATALOGO_UD12_MEDIDO }, cuentaVentas: '401-004',
  captura: { folio: '0003461', usuario: '61', fechaCaptura: '2026-12-05', hora: '21:41' }, ...cambios,
});

const ticket = () => {
  const r = armarTicket({
    lineas: [
      { sku: '83400', cantidad: 3, presentacion: 'PZA', factor: 1, importe: 18.63 },
      { sku: '91100', cantidad: 1, presentacion: 'PZA', factor: 1, importe: 3.01 },
    ],
    descuentoCanasta: 0,
  }, fichas, cliente, capTicket);
  if (!r.ok) throw new Error(r.motivos.join('; '));
  return r.plan;
};

describe('[MCP.40.1.2] facturaDelTicket — contra la factura UD1201-0003461 de la prueba en vivo', () => {
  const plan = () => {
    const r = facturaDelTicket(ticket(), cliente, capTicket, entrada());
    if (!r.ok) throw new Error(r.motivo);
    return r.plan;
  };

  it('la cabecera apunta al ticket y nace con saldo, sin apertura', () => {
    expect(plan().cabecera).toMatchObject({
      c4: 12, c5: 1, c6: '0003461', c9: '2026-12-05', c31: 'Fac', c36: 'D', c37: 10, c38: 4, c39: '0004012',
      c42: 21.64, c43: 'N', c63: 'UD1201-', c67: '61', c68: '2026-12-05', c69: '21:41', c80: '',
      c33: 'CALLE 40', c34: 'MEXICO, LA PIEDAD', c35: 'MICHOACAN 59340',
    });
  });

  it('no hereda la marca del pedido: la c24 de la factura va vacía, como la de Kepler', () => {
    expect(plan().cabecera.c24).toBe('');
  });

  it('los renglones se ligan al ticket con el pendiente = la cantidad y el costo estándar', () => {
    expect(plan().renglones.map((r) => [r.renglon, r.columnas.c22, r.columnas.c23, r.columnas.c24, r.columnas.c31, r.columnas.c50])).toEqual([
      [1, '0004012', 1, 3, 3, 5],
      [2, '0004012', 2, 1, 1, 2.4],
    ]);
  });

  it('cierra el ticket: F, saldo 0 y pendiente 0, sólo si sigue N con saldo = total', () => {
    expect(plan().cierreTicket).toEqual({
      cabecera: { c42: 0, c43: 'F' },
      esperado: { c43: 'N', c42: 21.64 },
      renglones: [{ renglon: 1, c24: 0, esperado_c24: 3 }, { renglon: 2, c24: 0, esperado_c24: 1 }],
    });
  });

  it('la póliza es la 4741 que escribió Kepler: 115 C 21.64 · 205-002 A 1.38 · 401-004 A 20.26', () => {
    const p = plan();
    expect(p.tablaPoliza).toBe('kdc22612');
    expect(p.poliza.tipo).toBe('D');
    expect(p.poliza.renglones.map((r) => [r.c3, r.c4, r.c5])).toEqual([['115', 'C', 21.64], ['205-002', 'A', 1.38], ['401-004', 'A', 20.26]]);
  });

  it('control negativo: sin la cuenta del cliente, la póliza saldría a 401-001 (la del catálogo), que NO es lo que escribió Kepler', () => {
    const r = facturaDelTicket(ticket(), cliente, capTicket, entrada({ cuentaVentas: undefined as unknown as string }));
    if (!r.ok) throw new Error(r.motivo);
    expect(r.plan.poliza.renglones.map((x) => x.c3)).toContain('401-001');
  });

  it('CSU no cambia: el plan sin opciones usa la cuenta del catálogo', () => {
    const t = { sucursal: '03', caja: 1, folio: '0001000', fecha: '2026-03-13', estado: 'N', total: 116, iva: 16, ieps: 0, saldo: 116, cliente: 'CONTADO',
      renglones: [{ renglon: 1, sku: 'X', cantidad: 1, pendiente: 1, costo: 50 }] };
    const r = planFacturaNoFiscal(t, { ...CATALOGO_UD12_MEDIDO }, { calle: '', ciudad: '', estado: '', cp: '' }, { folio: '0000437', usuario: 'SUITE', fechaCaptura: '2026-12-05', hora: '10:00' });
    if (!r.ok) throw new Error(r.motivo);
    expect(r.plan.poliza.renglones.map((x) => [x.c3, x.c5])).toEqual([['115', 116], ['205-001', 16], ['401-001', 100]]);
  });

  it('se niega con un catálogo que no es el medido o una cuenta ilegible', () => {
    const r1 = facturaDelTicket(ticket(), cliente, capTicket, entrada({ catalogo: { ...CATALOGO_UD12_MEDIDO, cargo: '116' } }));
    expect(r1.ok ? '' : r1.motivo).toMatch(/no es el medido/);
    const r2 = facturaDelTicket(ticket(), cliente, capTicket, entrada({ cuentaVentas: 'ventas' }));
    expect(r2.ok ? '' : r2.motivo).toMatch(/Cuenta de ventas inválida/);
  });
});

describe('[MCP.40.1.3] cuentaDeVentas — por cliente, como la usa Kepler en la 01', () => {
  it('sin facturas previas, la de la ruta (762 de 788)', () => {
    expect(cuentaDeVentas([])).toEqual({ ok: true, cuenta: CUENTA_VENTAS_RUTA_01 });
  });

  it('con historia, la del cliente (los tres que van siempre a 401-001)', () => {
    expect(cuentaDeVentas(['401-001', '401-001', ' 401-001 '])).toEqual({ ok: true, cuenta: '401-001' });
    expect(cuentaDeVentas(['401-004'])).toEqual({ ok: true, cuenta: '401-004' });
  });

  it('con dos cuentas distintas no adivina, y una cuenta ilegible tampoco pasa', () => {
    const dos = cuentaDeVentas(['401-004', '401-001']);
    expect(dos.ok ? '' : dos.motivo).toMatch(/401-001 y 401-004: no se sabe cuál usar/);
    const mala = cuentaDeVentas(['VENTAS']);
    expect(mala.ok ? '' : mala.motivo).toMatch(/ilegible/);
  });
});
