/**
 * `[PDV.CLI]` El ticket impreso de la caja de práctica, con el cliente. Lo esperado está calculado a mano:
 *   · 4 × 20.00 con escalón «desde 3 a 18.00», IVA 16 % → 72.00; ahorro 8.00; IVA 72 × 16 ÷ 116 = 9.93
 *   · 2 × 12.50 sin escalón, IEPS 8 % → 25.00; IEPS 25 × 8 ÷ 108 = 1.85
 *   · un renglón quitado de 50.00, que no va en el papel
 *   total 97.00 · lista 105.00 · ahorro 8.00 (7.6 %) · sin impuestos 97 − 9.93 − 1.85 = 85.22
 */
import { cuerpoTicketVenta } from '../../comercial/ticket-venta';
import type { LineaCaja } from '../caja-motor';
import { MARCA_PRACTICA, ticketDeCaja, type DatosTicketCaja } from './ticket-de-caja';

const ln = (o: Partial<LineaCaja>): LineaCaja => ({
  codigo: '00038', nombre: 'PALOMITA JUMBO', unidad: 'PZA', lista: 20, escalera: [], ivaPct: 0, iepsPct: 0,
  granel: false, cantidad: 1, quitado: null, presentaciones: [], ...o,
});

const datos = (o: Partial<DatosTicketCaja> = {}): DatosTicketCaja => ({
  folio: 'P-000007', fecha: '2026-12-14', sucursal: '05', sucursalNombre: 'Zamora', cajero: 'CAJERA1',
  cliente: { id: 'alta-1', clave: '10839', nombre: 'ABARROTES LA PIÑA SA DE CV', rfc: 'ALP010101AA1' },
  lineas: [
    ln({ cantidad: 4, escalera: [{ desde: 3, precio: 18 }], ivaPct: 16 }),
    ln({ codigo: '00102', nombre: 'CHICLE MENTA', lista: 12.5, cantidad: 2, iepsPct: 8 }),
    ln({ codigo: '00999', nombre: 'QUITADO', lista: 50, quitado: { motivo: 'Corrección inmediata', quien: 'CAJERA1' } }),
  ],
  pagos: [{ forma: 'Efectivo', recibido: 100, referencia: null, cambio: 3 }],
  ...o,
});

const AHORA = new Date('2026-12-14T21:30:00Z'); // 15:30 en México

describe('[PDV.CLI] ticketDeCaja', () => {
  it('los totales son los de la pantalla y sin el renglón quitado', () => {
    const t = ticketDeCaja(datos());
    expect(t.lineas.map((l) => l.sku)).toEqual(['00038', '00102']);
    expect(t.cascada.total).toBe(97);
    expect(t.cascada.importe_lista).toBe(105);
    expect(t.cascada.descuento_total).toBe(8);
    expect(t.cascada.descuento_total_pct).toBe(7.6);
    expect(t.cascada.desglose_total).toEqual({ lista: 105, descuento: 8, con_descuento: 97, sin_impuestos: 85.22, iva: 9.93, ieps: 1.85, neto: 97 });
  });

  it('cada partida trae su precio de escalón y su impuesto', () => {
    const [a, b] = ticketDeCaja(datos()).lineas;
    expect(a.desglose.partida).toEqual({ lista: 80, descuento: 8, con_descuento: 72, sin_impuestos: 62.07, iva: 9.93, ieps: 0, neto: 72 });
    expect(a.desglose.unitario.con_descuento).toBe(18);
    expect(a.impuesto_tipo).toBe('iva');
    expect(a.iva_tasa).toBe(0.16);
    expect(b.desglose.partida).toEqual({ lista: 25, descuento: 0, con_descuento: 25, sin_impuestos: 23.15, iva: 0, ieps: 1.85, neto: 25 });
    expect(b.impuesto_tipo).toBe('ieps');
  });

  it('el papel dice práctica, el cliente con su clave y RFC, cómo pagó y el cambio', () => {
    const papel = cuerpoTicketVenta(ticketDeCaja(datos()), AHORA);
    expect(papel).toContain(MARCA_PRACTICA + ' 14/12/26 15:30');
    expect(papel).not.toContain('REIMPRESIÓN');
    expect(papel).toContain('Cliente: ABARROTES LA PIÑA SA DE CV (10839)');
    expect(papel).toContain('RFC: ALP010101AA1');
    expect(papel).toContain('Atendió: CAJERA1');
    expect(papel).toContain('Zamora');
    expect(papel).toMatch(/^TOTAL +\$97\.00$/m);
    expect(papel).toMatch(/^Efectivo +\$100\.00$/m);
    expect(papel).toMatch(/^Cambio +\$3\.00$/m);
    expect(papel).toContain('no es comprobante');
    expect(papel).not.toContain('QUITADO');
    for (const r of papel.split('\n')) expect(r.replace(/&amp;|&lt;|&gt;/g, '_').length).toBeLessThanOrEqual(45);
  });

  it('[PDV.AUT] AUT.4: el cliente que espera su clave sale con su nombre y RFC, sin paréntesis vacíos', () => {
    const papel = cuerpoTicketVenta(ticketDeCaja(datos({ cliente: { id: 'alta-2', clave: null, nombre: 'ESPERA SU CLAVE', rfc: 'EEE010101EE1' } })), AHORA);
    expect(papel).toContain('Cliente: ESPERA SU CLAVE');
    expect(papel).not.toContain('(null)');
    expect(papel).not.toMatch(/ESPERA SU CLAVE \(/);
    expect(papel).toContain('RFC: EEE010101EE1');
  });

  it('sin cliente dice público en general; la tarjeta lleva su referencia y no hay cambio', () => {
    const papel = cuerpoTicketVenta(ticketDeCaja(datos({ cliente: null, pagos: [{ forma: 'Tarjeta de débito', recibido: 97, referencia: '123456', cambio: 0 }] })), AHORA);
    expect(papel).toContain('Cliente: Público en general');
    expect(papel).not.toContain('RFC:');
    expect(papel).toMatch(/^Tarjeta de débito ref\. 123456 +\$97\.00$/m);
    expect(papel).not.toContain('Cambio');
  });

  it('una reimpresión de Kepler (sin marca, pagos ni pie) sale como siempre', () => {
    const { marca, pagos, pie, ...kepler } = ticketDeCaja(datos());
    void marca; void pagos; void pie;
    const papel = cuerpoTicketVenta(kepler, AHORA);
    expect(papel).toContain('REIMPRESIÓN 14/12/26 15:30');
    expect(papel).not.toMatch(/^Efectivo/m);
    expect(papel).not.toContain('Cambio');
    expect(papel).not.toContain('no es comprobante');
  });
});
