/**
 * `[PDV.AGT]` T1 (D1, D2) — El ticket de mostrador al ancho de su impresora. El caso es el ticket que imprimió la Star de
 * red el 2026-12-17 (P-000001, Yurécuaro): armado a 45 caracteres, la impresora (42) partió cada renglón lleno y dejó
 * «/26», «001» y «.96» solos en el renglón de abajo. Lo esperado sale de esa venta, a mano:
 *   · 4 PZA PALOMITA a 58.49 (escalón desde 3; lista 59.41) = 233.96
 *   · 2 PAQ CACAHUATE a 75.16, IEPS 8 % = 150.32; IEPS 150.32 × 8 ÷ 108 = 11.13
 *   total 384.28 · efectivo 500.00 · cambio 115.72 · ahorro 3.68
 */
import { cuerpoTicketVenta } from '../../comercial/ticket-venta';
import type { LineaCaja } from '../caja-motor';
import { ticketDeCaja, type DatosTicketCaja } from './ticket-de-caja';

const ln = (o: Partial<LineaCaja>): LineaCaja => ({
  codigo: '00038', nombre: 'PALOMITA JUMBO QUESO 800GR FROCKITAS', unidad: 'PZA', lista: 59.41, escalera: [], ivaPct: 0,
  iepsPct: 0, granel: false, cantidad: 1, quitado: null, presentaciones: [], ...o,
});

const datos = (): DatosTicketCaja => ({
  folio: 'P-000001', fecha: '2026-12-17', sucursal: '06', sucursalNombre: 'Yurécuaro', cajero: 'SUPEROOT',
  cliente: { id: 'alta-1', clave: '25019', nombre: 'ABARROTES DE PRUEBA', rfc: 'XAXX010101000' },
  lineas: [
    ln({ cantidad: 4, escalera: [{ desde: 3, precio: 58.49 }] }),
    ln({ codigo: '83522', nombre: 'CACAHUATE 1KG / KURUMAYA', unidad: 'PAQ', lista: 75.16, cantidad: 2, iepsPct: 8 }),
  ],
  pagos: [{ forma: 'Efectivo', recibido: 500, referencia: null, cambio: 115.72 }],
});

const AHORA = new Date('2026-12-17T21:44:00Z'); // 15:44 en México
const mostrador = (ancho: number) => cuerpoTicketVenta(ticketDeCaja(datos()), AHORA, { ancho, mostrador: true }).split('\n');

describe('[PDV.AGT] T1 — el ticket de mostrador', () => {
  it('a 42 ningún renglón pasa del ancho de la Star', () => {
    const papel = mostrador(42);
    expect(papel.filter((l) => l.length > 42)).toEqual([]);
    expect(papel.some((l) => l.length === 42)).toBe(true);
  });

  it('la fecha y el folio en un renglón, sin «Venta» repetida', () => {
    const papel = mostrador(42);
    expect(papel).toContain('17/12/26 15:44' + ' '.repeat(42 - 14 - 14) + 'Folio P-000001');
    expect(papel.some((l) => l.includes('Venta '))).toBe(false);
  });

  it('cada partida en dos renglones: el nombre, y cuántas a cuánto con su importe; sin código ni impuesto', () => {
    const papel = mostrador(42);
    const i = papel.indexOf('PALOMITA JUMBO QUESO 800GR FROCKITAS');
    expect(i).toBeGreaterThan(0);
    expect(papel[i + 1]).toBe('  4 PZA x $58.49 (antes $59.41)    $233.96');
    expect(papel[i + 2]).toBe('CACAHUATE 1KG / KURUMAYA');
    expect(papel[i + 3]).toBe('  2 PAQ x $75.16' + ' '.repeat(42 - 16 - 7) + '$150.32');
    expect(papel.some((l) => l.includes('00038') || l.includes('83522') || l.includes('s/imp'))).toBe(false);
  });

  it('los totales: el impuesto, el total, el pago, el cambio y el ahorro', () => {
    const papel = mostrador(42).map((l) => l.trim());
    for (const r of ['IEPS                                $11.13', 'TOTAL                              $384.28',
      'Efectivo                           $500.00', 'Cambio                             $115.72', 'AHORRASTE $3.68 (0.9%)']) {
      expect(papel).toContain(r.trim());
    }
    expect(papel.some((l) => l.startsWith('Precio de lista') || l.startsWith('Descuento en precio'))).toBe(false);
  });

  it('el ticket de siempre no cambia: sin opciones sigue a 45 y con su desglose, aun después de uno de mostrador', () => {
    mostrador(42);
    const papel = cuerpoTicketVenta(ticketDeCaja(datos()), AHORA).split('\n');
    expect(papel.filter((l) => l.length > 45)).toEqual([]);
    expect(papel.some((l) => l.length === 45)).toBe(true);
    expect(papel.some((l) => l.includes('Venta 17/12/26'))).toBe(true);
    expect(papel.some((l) => l.includes('s/imp'))).toBe(true);
  });
});
