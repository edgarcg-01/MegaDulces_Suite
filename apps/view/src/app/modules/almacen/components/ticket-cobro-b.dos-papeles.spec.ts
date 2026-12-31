import { bloquesDelCobro, imprimirTicketDelCobro } from './ticket-cobro-b';
import type { TicketVenta } from '../../comercial/ticket-venta';

/** `[MCP.96]` El ticket y la etiqueta con QR salen en dos envíos (la impresora corta entre los dos), y lleva las columnas de la caja. */
const TICKET = {
  id: '05UD1002-0001234', folio: '05UD1002-0001234', sucursal_nombre: 'Centro', caja: 2, cliente_nombre: 'CLIENTE DE EJEMPLO',
  lineas: [{ descripcion: 'GOMITA A GRANEL', cantidad: 20.86, unidad: 'KG', precio_pagado: 1058.57, importe: 22081.77 }],
  cascada: { total: 22081.77, descuento_documento: 0, iva: null, ieps: null }, pagos: [],
} as unknown as TicketVenta;
const ETIQUETA = { html: '<b>ETIQUETA</b>', css: '.pt{width:72mm}' };

describe('[MCP.96] dos papeles', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { document.querySelectorAll('iframe').forEach((m) => m.remove()); vi.useRealTimers(); });

  /** Qué se ve en el papel cada vez que se imprime. `avisa` = el navegador dice que terminó. */
  function mandar(etiqueta: typeof ETIQUETA | null, avisa: boolean): string[][] {
    const envios: string[][] = [];
    expect(imprimirTicketDelCobro(TICKET, etiqueta)).toBe(true);
    const doc = document.querySelector('iframe')?.contentDocument as Document;
    const win = doc.defaultView as Window;
    const seVe = (s: string): boolean => { const e = doc.querySelector(s); return !!e && win.getComputedStyle(e).display !== 'none'; };
    win.print = () => {
      envios.push([seVe('pre') ? 'ticket' : '', seVe('.papel-extra') ? 'etiqueta' : ''].filter(Boolean));
      if (avisa) win.dispatchEvent(new Event('afterprint'));
    };
    vi.advanceTimersByTime(10_000);
    return envios;
  }

  it('⭐ primero el ticket solo y después la etiqueta sola, una vez cada uno', () => {
    expect(mandar(ETIQUETA, true)).toEqual([['ticket'], ['etiqueta']]);
    expect(document.querySelectorAll('iframe')).toHaveLength(0);
  });

  it('⛔ si el navegador no avisa que terminó, la etiqueta sale igual y no se repite', () => {
    expect(mandar(ETIQUETA, false)).toEqual([['ticket'], ['etiqueta']]);
  });

  it('sin etiqueta es un solo envío', () => {
    expect(mandar(null, true)).toEqual([['ticket']]);
  });
});

/** El mismo renglón que el Punto de venta: 2 + 8 + 9 + 2 + 11, y el importe al borde de 42. */
const r = (cantidad: string, pu: string, impuesto: string, importe: string): string =>
  `  ${cantidad.padEnd(8)}${pu.padStart(9)}  ${impuesto.padEnd(11)}`.padEnd(42 - importe.length) + importe;

describe('[MCP.96] las columnas del Punto de venta', () => {
  const linea = (sku: string, descripcion: string, cantidad: number, unidad: string, precio_pagado: number, importe: number, iva_tasa = 0, ieps_tasa = 0) =>
    ({ sku, descripcion, cantidad, unidad, precio_pagado, importe, iva_tasa, ieps_tasa });
  const LINEAS = [linea('00038', 'PALOMITA JUMBO QUESO', 4, 'PZA', 58.49, 233.96), linea('83522', 'CACAHUATE 1KG', 2, 'PAQ', 75.16, 150.32, 0, 0.08)];
  const papel = (cascada: object, lineas: object[] = LINEAS): string[] =>
    bloquesDelCobro({ ...TICKET, lineas, cascada: { total: 384.28, descuento_documento: 0, ...cascada } } as unknown as TicketVenta, new Date('2026-12-28T18:05:00Z'))
      .flatMap((b) => (b.t === 'texto' ? [b.texto] : []));

  it('⭐ código y descripción; cantidad, P.U., impuesto e importe', () => {
    expect(papel({ iva: 0, ieps: 11.13, impuesto_desglosado: true })).toEqual(expect.arrayContaining([
      'CÓD.  DESCRIPCIÓN', r('CANT', 'P.U.', 'IMPUESTO', 'IMPORTE'),
      '00038 PALOMITA JUMBO QUESO', r('4 PZA', 'x 58.49', 'IVA 0%', '$233.96'),
      '83522 CACAHUATE 1KG', r('2 PAQ', 'x 75.16', 'IEPS 8%', '$150.32'),
      'Subtotal sin impuestos'.padEnd(35) + '$373.15', 'IEPS 8% incluido'.padEnd(36) + '$11.13',
    ]));
  });

  it('⛔ al cobrar no se sabe de qué producto es el impuesto: la columna no sale, ni como IVA 0%', () => {
    const p = papel({ iva: 0, ieps: 11.13, impuesto_desglosado: false });
    expect(p).toContain(r('CANT', 'P.U.', '', 'IMPORTE'));
    expect(p).toContain(r('4 PZA', 'x 58.49', '', '$233.96'));
    expect(p.join('\n')).not.toMatch(/IMPUESTO|IVA \d|IEPS \d/);
    expect(p).toContain('IEPS incluido'.padEnd(36) + '$11.13');
  });

  it('si el ticket no lleva impuestos, cada producto dice IVA 0%', () => {
    expect(papel({ iva: 0, ieps: 0, impuesto_desglosado: false }, LINEAS.map((l) => ({ ...l, ieps_tasa: 0 }))).filter((x) => x.includes('IVA 0%'))).toHaveLength(2);
  });

  it('una cantidad y un precio largos no se pegan ni se recortan', () => {
    const granel = [linea('17067', 'GOMITA A GRANEL', 20.86, 'KG', 1058.57, 22081.77, 0, 0.08)];
    expect(papel({ iva: 0, ieps: 1, impuesto_desglosado: true }, granel)).toContain('  20.86 KG x 1,058.57  IEPS 8%  $22,081.77');
    expect(papel({ iva: 0, ieps: 1, impuesto_desglosado: false }, granel)).toContain('  20.86 KG x 1,058.57'.padEnd(32) + '$22,081.77');
  });

  it('un nombre largo baja de renglón completo, con su sangría', () => {
    const p = papel({ iva: null, ieps: null }, [linea('83522', 'CACAHUATE JAPONES NATURAL BOLSA GRANDE DE UN KILO', 1, 'PZA', 384.28, 384.28)]);
    const i = p.findIndex((x) => x.startsWith('83522'));
    expect((p[i] + ' ' + p[i + 1].trim())).toBe('83522 CACAHUATE JAPONES NATURAL BOLSA GRANDE DE UN KILO');
    expect(p[i + 1]).toMatch(/^ {6}\S/);
    expect(Math.max(...p.map((x) => x.length))).toBeLessThanOrEqual(56);
  });
});
