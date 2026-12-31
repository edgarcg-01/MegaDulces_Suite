import { barrasSvg, anchoBarrasMm, escHtml } from '@megadulces/ui-web';
import { cuerpoEnRollo, type PapelExtra, type TicketVenta } from '../../comercial/ticket-venta';
import { anchoChico, envolver, fila, type Bloque, type EstiloTexto } from '../../tienda/ticket-mostrador';

/**
 * `[MCP.88]` El ticket del cobro de preventa (ruta vecinal) con el diseño de la opción B de la caja de tienda (`[PDV.TKT]`,
 * Edgar, 2026-12-18): la marca grande, TOTAL en doble alto y el folio en código de barras. Usa sus mismas piezas (`Bloque`,
 * `fila`, `envolver`); lo que cambia es que aquí sale por el navegador, así que los bloques se dicen en HTML.
 *
 * Lo que este cobro no sabe NO se imprime: los datos fiscales del emisor, el precio de mayoreo de cada producto, con cuánto
 * pagó y su cambio, y el QR (la página para facturar todavía no existe).
 */
export const ANCHO_B = 42;

const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const pesos = (n: number): string => PESOS.format(n);
const cant = (n: number): string => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3))));

const FECHA = new Intl.DateTimeFormat('es-MX', {
  timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export const fechaHora = (d: Date): string => {
  const p = Object.fromEntries(FECHA.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p['day']}/${p['month']}/${p['year']} ${p['hour']}:${p['minute']}`;
};

/** Las piezas que se lleva: lo que se vende por peso cuenta como un artículo, igual que en la caja de tienda. */
const articulosDe = (t: TicketVenta): number =>
  t.lineas.reduce((s, l) => s + (l.unidad === 'KG' || !Number.isInteger(l.cantidad) ? 1 : l.cantidad), 0);

/**
 * Qué lleva el ticket, en orden. Cada renglón cabe en su letra. `ahora` es cuándo se vendió: al cobrar, el momento; en una
 * reimpresión, el texto ya armado (`[MCP.94]`), porque la hora de la venta puede no saberse.
 */
export function bloquesDelCobro(t: TicketVenta, ahora: Date | string = new Date(), ancho = ANCHO_B): Bloque[] {
  const out: Bloque[] = [];
  const cabe = (e: EstiloTexto): number => (e === 'chico' ? anchoChico(ancho) : e === 'marca' ? Math.floor(ancho / 2) : ancho);
  const tx = (texto: string, estilo: EstiloTexto = 'normal', centro = false): void =>
    envolver(texto, cabe(estilo)).forEach((r) => out.push({ t: 'texto', texto: r, estilo, centro }));
  /** Un renglón ya alineado: no se envuelve, que perdería sus espacios. */
  const par = (izq: string, der: string, estilo: EstiloTexto = 'normal'): void => {
    out.push({ t: 'texto', texto: fila(izq, der, ancho), estilo, centro: false });
  };

  tx('MEGA DULCES', 'marca', true);
  if (t.sucursal_nombre) tx(`Sucursal ${t.sucursal_nombre}`, 'chico', true);
  out.push({ t: 'blanco' });
  if (t.marca) tx(t.marca, 'negrita', true);
  par(typeof ahora === 'string' ? ahora : fechaHora(ahora), `Folio ${t.folio}`);
  const quien = [t.caja == null ? null : `Caja ${t.caja}`, t.atendio ? `Atendió ${t.atendio}` : null].filter(Boolean).join(' - ');
  if (quien) tx(quien);
  if (t.cliente_nombre) tx(`Cliente: ${t.cliente_nombre}`);
  out.push({ t: 'raya' });

  for (const l of t.lineas) {
    tx(l.descripcion || 'PRODUCTO');
    par(`  ${cant(l.cantidad)}${l.unidad ? ` ${l.unidad}` : ''} x ${pesos(l.precio_pagado)}`, pesos(l.importe));
  }
  out.push({ t: 'raya' });

  const c = t.cascada;
  const n = articulosDe(t);
  tx(`${cant(n)} ${n === 1 ? 'artículo' : 'artículos'}`);
  // Los impuestos son los que quedaron escritos en Kepler. Si el servidor no los manda, el papel no los inventa.
  const conImpuestos = c.iva != null && c.ieps != null;
  if (conImpuestos) {
    const iva = c.iva ?? 0, ieps = c.ieps ?? 0;
    if (iva || ieps) par('Sin impuestos', pesos(Math.round((c.total - iva - ieps) * 100) / 100));
    if (iva) par('IVA incluido', pesos(iva));
    if (ieps) par('IEPS incluido', pesos(ieps));
  }
  // [MCP.94] Sólo en la reimpresión: al cobrar, los renglones ya suman el total. Sin esto el papel no cuadraría a mano.
  if (c.descuento_documento > 0) par('Descuento de cliente', `-${pesos(c.descuento_documento)}`);
  if (c.descuento_documento < 0) par('Ajuste', pesos(-c.descuento_documento));
  par('TOTAL', pesos(c.total), 'grande');
  for (const p of t.pagos ?? []) par(p.forma, pesos(p.importe));

  out.push({ t: 'barras', dato: t.folio });
  out.push({ t: 'raya' });
  tx('¿Necesitas factura?', 'negrita', true);
  tx(`Pídela en caja con el folio ${t.folio}.`, 'chico', true);
  out.push({ t: 'blanco' });
  tx('Gracias por tu compra', 'normal', true);
  if (t.pie) tx(t.pie, 'chico', true);
  return out;
}

/**
 * Las letras del rollo, contadas y no «a ojo»: Courier mide 0.6 de su tamaño, y en 72 mm (272.1 px) caben 42 caracteres a
 * 10.7 px y 56 a 8 px. Todo va en negro: es papel térmico. El doble alto estira el renglón sin ensancharlo.
 * `[MCP.93]` Van en `vw`: 10.7 px de un rollo de 80 mm (302.4 px) son 3.539vw. Así llena el papel que haya, sin encogerse.
 */
export const CSS_TICKET_B = `
  .tb { display: block; font-size: 3.539vw; line-height: 1.25; min-height: 1.25em; }
  .tb-c { text-align: center; }
  .tb-negrita { font-weight: 700; }
  .tb-chico { font-size: 2.646vw; }
  .tb-marca { font-size: 7.078vw; font-weight: 700; }
  .tb-grande { font-weight: 700; height: 2.5em; margin: 1.875vw 0 1.25vw; }
  .tb-grande > span { display: block; transform: scaleY(2); transform-origin: top; }
  .tb-barras { display: block; text-align: center; margin: 3.75vw 0 1.25vw; }
  .tb-barras svg { display: block; min-width: var(--barras); max-width: var(--barras); height: 11.25vw; margin: 0 auto; }
`;

/** Los bloques en HTML, dentro del `<pre>` del rollo. Todo texto va escapado: trae nombres de clientes y productos. */
export function htmlDeBloques(bloques: readonly Bloque[], ancho = ANCHO_B): string {
  return bloques.map((b): string => {
    switch (b.t) {
      case 'blanco': return '<span class="tb"></span>';
      case 'raya': return `<span class="tb">${'-'.repeat(ancho)}</span>`;
      case 'barras': {
        // 2 puntos de la impresora por barra. Lo que no se puede representar sale sin barras, pero con su folio legible.
        const mm = anchoBarrasMm(b.dato);
        const svg = mm != null && mm <= 72 ? barrasSvg(b.dato, 'tb-svg', mm) : '';
        return `<span class="tb-barras"${svg && mm != null ? ` style="--barras:${((mm / 80) * 100).toFixed(3)}vw"` : ''}>${svg}<span class="tb tb-c">${escHtml(b.dato)}</span></span>`;
      }
      case 'qr': return '';
      case 'texto': {
        const clase = `tb${b.estilo === 'normal' ? '' : ` tb-${b.estilo}`}${b.centro ? ' tb-c' : ''}`;
        const texto = escHtml(b.texto);
        return `<span class="${clase}">${b.estilo === 'grande' ? `<span>${texto}</span>` : texto}</span>`;
      }
    }
  }).join('');
}

/** Manda el ticket al rollo de 80 mm, con la etiqueta detrás si viene. `false` = el navegador no dejó imprimir. */
export function imprimirTicketDelCobro(t: TicketVenta, despues: PapelExtra | null = null, ahora: Date | string = new Date()): boolean {
  return cuerpoEnRollo(`Ticket ${escHtml(t.folio)}`, `<pre>${htmlDeBloques(bloquesDelCobro(t, ahora))}</pre>`, CSS_TICKET_B, despues);
}
