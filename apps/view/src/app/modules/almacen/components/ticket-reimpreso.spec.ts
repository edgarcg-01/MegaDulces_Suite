import type { PresaleTicketReprint } from '@megadulces/contracts';
import type { TicketVenta } from '../../comercial/ticket-venta';
import { bloquesDelCobro } from './ticket-cobro-b';
import { imprimirReimpresion, ticketReimpreso } from './ticket-reimpreso';

/**
 * `[MCP.94]` El papel de la reimpresión. Lo esperado sale a mano: 4 × 58.49 = 233.96 y 20 × 7.516 = 150.32 → 384.28;
 * IEPS 11.13; sin impuestos 373.15.
 */
const AHORA = new Date('2026-12-30T17:02:00Z'); // 11:02 en México
const monto = (n: number) => ({ lista: null, descuento: 0, con_descuento: n, sin_impuestos: null, iva: null, ieps: null, neto: n });
const linea = (n: number, descripcion: string, cantidad: number, unidad: string, precio: number, importe: number, equivalencia: string | null = null): TicketVenta['lineas'][number] => ({
  linea: n, sku: String(n), descripcion, unidad, cantidad, precio_lista: precio, lista_conocida: true, precio_pagado: precio, descuento_unitario: 0,
  descuento_linea: 0, importe, equivalencia, iva: 0, ieps: 0, impuesto_tipo: null, iva_tasa: 0, ieps_tasa: 0, precio_neto: null, precio_neto_desc: null,
  desglose: { unitario: monto(precio), partida: monto(importe), descuento_cliente: 0 },
});
const DOC: TicketVenta = {
  id: '05UD1002-0001234', origen: 'mostrador', origen_label: 'Ticket de mostrador', doc_label: 'Ticket Contado Caja 2', sucursal: '05', sucursal_nombre: 'Otra forma del nombre',
  caja: 2, folio: '0001234', fecha: '2026-12-28', hora: null, hora_motivo: 'x', cliente_nombre: 'ABARROTES DE EJEMPLO', cliente_rfc: null, atendio: 'CLAVE DE VENDEDOR',
  atendio_rol: 'Cajero', impuestos_incluidos: true, lineas: [linea(1, 'PALOMITA JUMBO', 4, 'PZA', 58.49, 233.96), linea(2, 'CACAHUATE 1KG', 20, 'PZA', 7.52, 150.32, '2 PAQ')],
  cascada: {
    importe_lista: 384.28, descuento_precio: 0, subtotal: 384.28, descuento_documento: 0, descuento_documento_pct_erp: null, iva: 0, ieps: 11.13, total: 384.28,
    descuento_total: 0, descuento_total_pct: 0, lineas_con_lista: 2, lineas_sin_lista: 0, impuesto_desglosado: true, iva_lineas: 0, ieps_lineas: 11.13, importe_neto: 373.15,
    desglose_total: monto(384.28),
  },
  cuadra: true, aviso: null,
};
const R = (row: Partial<PresaleTicketReprint<TicketVenta>['row']> = {}, doc: Partial<TicketVenta> = {}): PresaleTicketReprint<TicketVenta> => ({
  row: { ticket: DOC.id, order_code: 'PD-2026-00138', customer_name: 'CLIENTE DEL PEDIDO', branch: '05', date: '2026-12-28', charged_at: '2026-12-28T18:05:00.000Z', total_with_taxes: 384.28, payment_method: 'cash', ...row },
  document: { ...DOC, ...doc },
});
const papel = (r = R()): string[] => {
  const { ticket, vendido } = ticketReimpreso(r, AHORA);
  return bloquesDelCobro(ticket, vendido).map((b) => (b.t === 'texto' ? b.texto : b.t === 'barras' ? `[${b.dato}]` : ''));
};
const r42 = (izq: string, der: string): string => izq + ' '.repeat(42 - izq.length - der.length) + der;

describe('[MCP.94] el papel de la reimpresión', () => {
  it('⭐ dice REIMPRESIÓN con la hora de hoy, y la fecha y hora en que se cobró van aparte', () => {
    expect(papel()).toEqual(expect.arrayContaining(['REIMPRESIÓN 30/12/26 11:02', r42('28/12/26 12:05', 'Folio 05UD1002-0001234'), 'Caja 2', '[05UD1002-0001234]']));
    expect(papel().join('\n')).not.toMatch(/TICKET DE VENTA|Atendió|CLAVE DE VENDEDOR/);
  });
  it('⭐ los importes son los de Kepler, sin recalcular', () => {
    expect(papel()).toEqual(expect.arrayContaining([
      r42('  4 PZA     x 58.49  IVA 0%', '$233.96'), '2 CACAHUATE 1KG (2 PAQ)', r42('  20 PZA     x 7.52  IVA 0%', '$150.32'), r42('Subtotal sin impuestos', '$373.15'), r42('IEPS incluido', '$11.13'),
      r42('TOTAL', '$384.28'), r42('Efectivo', '$384.28'), 'Pedido PD-2026-00138. Los precios ya incluyen impuestos.',
    ]));
  });
  it('sin hora conocida sale sólo el día: nunca la hora de la reimpresión como si fuera la de la venta', () => {
    expect(papel(R({ charged_at: null }))).toContain(r42('28/12/26', 'Folio 05UD1002-0001234'));
  });
  it('sin medio de pago conocido no se inventa ninguno', () => {
    expect(papel(R({ payment_method: null })).join('\n')).not.toMatch(/Efectivo|Tarjeta|Transferencia/);
  });
  it('a CONTADO sale el nombre del pedido; con cliente, el de Kepler', () => {
    expect(papel()).toContain('Cliente: ABARROTES DE EJEMPLO');
    expect(papel(R({}, { cliente_nombre: 'CONTADO' }))).toContain('Cliente: CLIENTE DEL PEDIDO');
    expect(papel(R({}, { cliente_nombre: null }))).toContain('Cliente: CLIENTE DEL PEDIDO');
  });
  it('con descuento del documento lo dice, para que la cuenta dé: 384.28 − 14.28 = 370.00', () => {
    const p = papel(R({}, { cascada: { ...DOC.cascada, descuento_documento: 14.28, total: 370 } }));
    expect(p).toEqual(expect.arrayContaining([r42('Descuento de cliente', '-$14.28'), r42('TOTAL', '$370.00')]));
    expect(papel(R({}, { cascada: { ...DOC.cascada, descuento_documento: -0.02, total: 384.3 } }))).toContain(r42('Ajuste', '$0.02'));
    expect(papel().join('\n')).not.toMatch(/Descuento|Ajuste/);
  });
  it('manda UN papel al rollo, sin tamaño de hoja (sale al ancho)', () => {
    vi.useFakeTimers();
    expect(imprimirReimpresion(R())).toBe(true);
    const marcos = document.querySelectorAll('iframe');
    expect(marcos).toHaveLength(1);
    expect(marcos[0].contentDocument?.body.textContent).toContain('REIMPRESIÓN');
    expect(marcos[0].contentDocument?.head.innerHTML).not.toMatch(/@page\s*{[^}]*size:/);
    vi.clearAllTimers(); vi.useRealTimers(); marcos[0].remove();
  });
});
