import 'reflect-metadata';
import { EstadoCuentaClienteDocument, type DetalleEC } from './estado-cuenta-cliente.document';

/**
 * `[CAU.3.7]` Visto en el PDF real de prod (2026-12-17): la referencia y el QR salían al final de la página 2, después de
 * trece facturas pagadas; la nota de cierre pedía el comprobante que la referencia vuelve innecesario; y la flecha
 * de cada abono (U+21B3) salía como un cuadro vacío, porque la fuente del PDF no la tiene.
 */

const DET = (over: Partial<DetalleEC> = {}): DetalleEC => ({
  hoy: '2026-12-17',
  cliente: { sucursal: '06', cliente_code: 'C3040', cliente_nombre: 'CLIENTE DE PRUEBA', rfc: null, vendedor: null,
    vendedor_nombre: null, limite_credito: null, dias_credito: null },
  saldo: 1000, vencido: 0, saldo_a_favor: 0, sin_documento: 0,
  partidas: [
    { doc_label: 'Venta crédito', folio_digital: '0000580', fecha: '2026-12-01', vencimiento: '2026-12-31',
      importe: 1000, saldo_documento: 1000, dias_vencido: null, vencida: false, saldada: false },
    { doc_label: 'Venta crédito', folio_digital: '0000500', fecha: '2026-11-20', vencimiento: '2026-11-30',
      importe: 700, saldo_documento: 0, dias_vencido: null, vencida: false, saldada: true, pagada_el: '2026-12-02',
      aplicaciones: [{ label: 'Cobro CFDI', folio: '0000956', fecha: '2026-12-02', monto: 700 }] },
  ],
  ...over,
} as DetalleEC);
const doc = new EstadoCuentaClienteDocument(null as never, null as never, null as never);
const EMISOR = { nombre: 'EMISOR', rfc: 'MDU000000AAA' };
const cuerpo = (h: string) => h.replace(/<style>[\s\S]*?<\/style>/, '');
const texto = (h: string) => cuerpo(h).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('[CAU.3.7] cómo pagar va junto a lo que se debe', () => {
  it('la referencia sale después de las abiertas y ANTES de las pagadas', () => {
    const t = texto(doc.html(DET(), EMISOR));
    const ref = t.indexOf('Referencia de pago');
    expect(ref).toBeGreaterThan(t.indexOf('Detalle de facturas abiertas'));
    expect(ref).toBeLessThan(t.indexOf('Facturas pagadas'));
  });

  it('con referencia, la nota no pide el comprobante a quien la escribió; sin ella, lo pide como antes', () => {
    expect(texto(doc.html(DET(), EMISOR))).toContain('Si ya realizó su pago sin escribir su referencia, le pedimos enviarnos su comprobante');
    expect(texto(doc.html(DET({ saldo: 0 }), EMISOR))).toContain('Si ya realizó su pago, le pedimos enviarnos su comprobante');
  });

  it('la flecha del abono se dibuja con CSS, no con un carácter que la fuente no tiene', () => {
    const h = doc.html(DET(), EMISOR);
    expect(cuerpo(h)).toMatch(/<span class="fl">↳<\/span> Cobro CFDI 0000956/);
    expect(cuerpo(h)).not.toMatch(/<td[^>]*>↳/);
    expect(h).toMatch(/\.fl\{[^}]*font-size:0/);
  });
});
