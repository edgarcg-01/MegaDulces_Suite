import type { PresaleKeplerTicketPreview, PresaleKeplerTicketResponse } from '@megadulces/contracts';
import { ticketDeLoCobrado } from './ticket-de-lo-cobrado';
import { bloquesDelCobro, htmlDeBloques, imprimirTicketDelCobro } from './ticket-cobro-b';
import type { Bloque } from '../../tienda/ticket-mostrador';
import type { TicketVenta } from '../../comercial/ticket-venta';

/**
 * `[MCP.88]` El ticket de la ruta vecinal con el diseño de la opción B. Lo esperado sale a mano, con los importes del ticket
 * que Edgar vio (`ticket-mostrador-b.spec.ts`): 4 × 58.49 = 233.96 y 2 × 75.16 = 150.32 → 384.28; IEPS 8 % de 150.32 =
 * 11.13; sin impuestos 373.15. Nombres de ejemplo.
 */
const PREVIA: PresaleKeplerTicketPreview = {
  order_id: 'p1', order_code: 'PD-2026-00001', can_write: true, reasons: [], branch: '05', register: 2,
  opening: { number: 1, opened_on: '2026-12-28' }, linked_document: null,
  lines: [
    { sku: '00038', description: 'PALOMITA JUMBO QUESO', quantity: 4, unit: 'PZA', unit_factor: 1, amount_with_taxes: 233.96 },
    { sku: '83522', description: 'CACAHUATE 1KG', quantity: 20, unit: 'PAQ', unit_factor: 10, amount_with_taxes: 150.32 },
  ],
  total_with_taxes: 384.28,
};
type Escrito = Extract<PresaleKeplerTicketResponse, { status: 'escrito' }>;
const ESCRITO: Escrito = {
  status: 'escrito', order_id: 'p1', folio_digital: '05UD1002-0001234', invoice: 'UD1201-0000001', total_with_taxes: 384.28,
  vat_total: 0, excise_total: 11.13, journal_entry: 1, journal_table: 'kdc00000',
};
const AHORA = new Date('2026-12-28T18:05:00Z'); // 12:05 en México
const ticket = (p = PREVIA, r: Escrito = ESCRITO, medio: string | null = 'Efectivo', cliente = 'ABARROTES DE EJEMPLO'): TicketVenta =>
  ticketDeLoCobrado(p, r, cliente, '2026-12-28', medio) as TicketVenta;
const textos = (bs: Bloque[]) => bs.filter((b): b is Extract<Bloque, { t: 'texto' }> => b.t === 'texto');
const de = (t: TicketVenta, estilo: string): string[] => textos(bloquesDelCobro(t, AHORA)).filter((b) => b.estilo === estilo).map((b) => b.texto);
/** `izq` y `der` en un renglón de 42. */
const r42 = (izq: string, der: string): string => izq + ' '.repeat(42 - izq.length - der.length) + der;

describe('[MCP.88] el ticket de la ruta vecinal con la opción B', () => {
  it('⭐ encabezado: marca grande, sucursal por nombre, fecha con folio, caja y cliente', () => {
    expect(de(ticket(), 'marca')).toEqual(['MEGA DULCES']);
    expect(de(ticket(), 'chico')[0]).toMatch(/^Sucursal \D+$/);
    expect(de(ticket(), 'normal')).toEqual(expect.arrayContaining([r42('28/12/26 12:05', 'Folio 05UD1002-0001234'), 'Caja 2', 'Cliente: ABARROTES DE EJEMPLO']));
  });

  it('⭐ productos, artículos, impuestos, pago y TOTAL son los del cobro', () => {
    const n = de(ticket(), 'normal');
    expect(n).toEqual(expect.arrayContaining([
      '00038 PALOMITA JUMBO QUESO', r42('  4 PZA     x 58.49', '$233.96'), '83522 CACAHUATE 1KG', r42('  2 PAQ     x 75.16', '$150.32'),
      '6 artículos', r42('Subtotal sin impuestos', '$373.15'), r42('IEPS incluido', '$11.13'), r42('Efectivo', '$384.28'),
    ]));
    expect(n.some((x) => x.startsWith('IVA'))).toBe(false);
    expect(de(ticket(), 'grande')).toEqual([r42('TOTAL', '$384.28')]);
  });

  it('con IVA e IEPS salen los dos; dice el medio que eligió la cajera', () => {
    const n = de(ticket(PREVIA, { ...ESCRITO, vat_total: 32.27 }, 'Tarjeta de crédito'), 'normal');
    expect(n).toEqual(expect.arrayContaining([r42('Subtotal sin impuestos', '$340.88'), r42('IVA incluido', '$32.27'), r42('Tarjeta de crédito', '$384.28')]));
  });

  it('⛔ no inventa: sin impuestos del servidor no salen; ni datos fiscales por llenar, ni cambio, ni ahorro, ni QR', () => {
    const viejo: Escrito = { ...ESCRITO, vat_total: undefined, excise_total: undefined };
    const bs = bloquesDelCobro(ticket(PREVIA, viejo, null), AHORA);
    const todo = textos(bs).map((b) => b.texto).join('\n');
    expect(todo).not.toMatch(/sin impuestos|IVA|IEPS|\[|RFC|Cambio|Ahorraste|Efectivo|PRÁCTICA/);
    expect(todo).toContain('Los precios ya incluyen impuestos.');
    expect(bs.some((b) => b.t === 'qr')).toBe(false);
  });

  it('un solo dato de impuestos no alcanza: no se pinta el otro en cero', () => {
    expect(de(ticket(PREVIA, { ...ESCRITO, vat_total: undefined }), 'normal').some((x) => /impuestos|IEPS/.test(x))).toBe(false);
  });

  it('el granel cuenta como un artículo y sale con sus kilos', () => {
    const p = { ...PREVIA, total_with_taxes: 1221.77, lines: [{ sku: '17067', description: 'GOMITA A GRANEL', quantity: 20.86, unit: 'KG', unit_factor: 1, amount_with_taxes: 1221.77 }] };
    const n = de(ticket(p, { ...ESCRITO, total_with_taxes: 1221.77, excise_total: 0 }), 'normal');
    expect(n).toEqual(expect.arrayContaining([r42('  20.86 KG  x 58.57  IVA 0%', '$1,221.77'), '1 artículo']));
  });

  it('ningún renglón se sale de su letra: 42, 56 en la chica y 21 en la marca', () => {
    const p = { ...PREVIA, lines: PREVIA.lines.map((l) => ({ ...l, description: 'NOMBRE LARGO '.repeat(12) + 'X'.repeat(80) })) };
    for (const b of textos(bloquesDelCobro(ticket(p, ESCRITO, 'Transferencia', 'CLIENTE '.repeat(20)), AHORA))) {
      expect(b.texto.length, b.texto).toBeLessThanOrEqual(b.estilo === 'chico' ? 56 : b.estilo === 'marca' ? 21 : 42);
    }
  });
});

describe('[MCP.88] el papel en HTML', () => {
  it('⭐ el folio sale en código de barras y legible, y cabe en los 72 mm', () => {
    const html = htmlDeBloques(bloquesDelCobro(ticket(), AHORA));
    const ancho = Number(/<svg[^>]*width:([\d.]+)mm/.exec(html)?.[1]);
    expect(ancho).toBeGreaterThan(30);
    expect(ancho).toBeLessThanOrEqual(72);
    expect(html).toContain('<span class="tb tb-c">05UD1002-0001234</span>');
  });

  it('⛔ un nombre con código no se ejecuta: sale como texto', () => {
    const html = htmlDeBloques(bloquesDelCobro(ticket(PREVIA, ESCRITO, 'Efectivo', '<img src=x onerror=a()>'), AHORA));
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });

  it('sale en una sola hoja, y la etiqueta va detrás del ticket', () => {
    const antes = document.querySelectorAll('iframe').length;
    expect(imprimirTicketDelCobro(ticket(), { html: '<b>ETIQUETA</b>', css: '.pt{width:72mm}' })).toBe(true);
    const marcos = Array.from(document.querySelectorAll('iframe'));
    expect(marcos).toHaveLength(antes + 1);
    const doc = marcos[marcos.length - 1].contentDocument as Document;
    expect(doc.body.innerHTML.indexOf('TOTAL')).toBeLessThan(doc.body.innerHTML.indexOf('ETIQUETA'));
    expect(doc.head.innerHTML).toContain('.tb-grande');
    marcos.forEach((m) => m.remove());
  });
});
