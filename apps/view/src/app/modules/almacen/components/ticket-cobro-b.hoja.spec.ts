import { imprimirTicketDelCobro } from './ticket-cobro-b';
import { ticketDeLoCobrado } from './ticket-de-lo-cobrado';
import { imprimirTicketVenta, type TicketVenta } from '../../comercial/ticket-venta';

/**
 * `[MCP.93]` El ticket del cobro sale pegado arriba y al ancho del papel. El defecto: con `size: 80mm <alto>` y un papel más
 * largo, el navegador centraba el ticket y dejaba blanco arriba y abajo. Pedido de EJEMPLO, con precios inventados.
 */
const ticket = (): TicketVenta => ticketDeLoCobrado(
  { order_id: 'p1', order_code: 'PD-2026-00001', can_write: true, reasons: [], branch: '01', register: 4, opening: { number: 1, opened_on: '2026-12-30' },
    linked_document: null, total_with_taxes: 6.15,
    lines: [{ sku: '10002', description: 'CHICLE BOLA', quantity: 3, unit: null, unit_factor: null, amount_with_taxes: 6.15 }] },
  { status: 'escrito', order_id: 'p1', folio_digital: '01UD1004-0001234', invoice: 'UD1201-0000001', total_with_taxes: 6.15, journal_entry: 1, journal_table: 'kdc00000' },
  'CLIENTE DE EJEMPLO', '2026-12-30') as TicketVenta;

describe('[MCP.93] la hoja del ticket del cobro', () => {
  const doc = (): Document => { const m = document.querySelectorAll('iframe'); return m[m.length - 1].contentDocument as Document; };
  const estilos = (): string => Array.from(doc().querySelectorAll('style')).map((s) => s.textContent ?? '').join('\n');
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    document.querySelectorAll('iframe').forEach((m) => m.remove());
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const imprimir = (f: () => boolean): string => {
    expect(f()).toBe(true);
    const w = doc().defaultView as Window;
    w.print = () => undefined;
    // jsdom no pinta: el alto medido del ticket se le dice (960 px = 254 mm).
    doc().documentElement.getBoundingClientRect = () => ({ height: 960 }) as DOMRect;
    vi.advanceTimersByTime(130);
    return estilos();
  };

  it('⭐ sin margen y sin tamaño de hoja, ni al armarse ni al imprimir: así no la centra', () => {
    const css = imprimir(() => imprimirTicketDelCobro(ticket()));
    expect(css.match(/@page[^}]*}/g)).toEqual(['@page { margin: 0; }']);
  });

  it('con la etiqueta detrás, igual', () => {
    const css = imprimir(() => imprimirTicketDelCobro(ticket(), { html: '<b>ETIQUETA</b>', css: '.pt{width:72mm}' }));
    expect(css.match(/@page[^}]*}/g)).toEqual(['@page { margin: 0; }']);
  });

  it('las letras y las barras van en ancho de papel, no en px ni en mm', () => {
    const css = imprimir(() => imprimirTicketDelCobro(ticket()));
    const tb = css.split('\n').filter((l) => l.trim().startsWith('.tb'));
    expect(tb.length).toBeGreaterThan(5);
    expect(tb.filter((l) => /[\d.](px|mm)\b/.test(l))).toEqual([]);
    expect(doc().querySelector<HTMLElement>('.tb-barras')?.style.getPropertyValue('--barras')).toMatch(/^\d+(\.\d+)?vw$/);
  });

  it('⛔ los demás tickets (caja de tienda, reimpresión) conservan su hoja', () => {
    const css = imprimir(() => imprimirTicketVenta(ticket(), { mostrador: true }));
    expect(css).toContain('@page { size: 80mm 256mm; margin: 0; }');
  });
});
