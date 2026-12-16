/** `[MCP.62]` El comprobante en el rollo de 80 mm dice lo mismo que la carta: mismas cuentas, avisos, texto que se firma y firmas. */
import { htmlLiquidacion, htmlLiquidacionTicket, type LiquidationSnapshot } from './load-guide-liquidation.pdf';

const s: LiquidationSnapshot = {
  version: 1, empresa: 'Mega Dulces', folio: 'LQP-2026-90001', sucursal: '01', sucursal_nombre: 'Sucursal Prueba', repartidor: 'Vendedor Prueba',
  liquidada_por: 'Cajera Prueba', liquidada_en: '2026-12-15T20:00:00Z', fecha: '2026-12-15', guias: [{ folio: 'GDC-A', ruta: 'RUTA 1' }, { folio: 'GDC-B', ruta: 'RUTA 2' }],
  pedidos: [
    { guia: 'GDC-A', code: 'PD-1', cliente: 'A <i>x</i>', folio_digital: '01UD1003-0000001', estado: 'entregado', resultado: 'completo', document_total: 1000, efectivo: 700, transferencia: 300, referencia: 'SPEI 1', nota: null },
    { guia: 'GDC-A', code: 'PD-3', cliente: 'C', folio_digital: '01UD1003-0000003', estado: 'entregado', resultado: 'con_diferencia', document_total: 500, efectivo: 450, transferencia: 0, referencia: null, nota: 'Faltó una caja' },
    { guia: 'GDC-A', code: 'PD-9', cliente: 'X', folio_digital: '01UD1003-0000009', estado: 'no_entregado', resultado: null, document_total: 742, efectivo: null, transferencia: null, referencia: null, nota: 'Local cerrado' },
    { guia: 'GDC-B', code: 'PD-9', cliente: 'X', folio_digital: '01UD1003-0000009', estado: 'no_entregado', resultado: null, document_total: 742, efectivo: null, transferencia: null, referencia: null, nota: 'No estaba' },
    { guia: 'GDC-B', code: 'PD-4', cliente: 'D', folio_digital: null, estado: 'regreso', resultado: null, document_total: null, pedido_total: 100, efectivo: null, transferencia: null, referencia: null, nota: 'Sin dinero' },
  ],
  documents_total: 1500, documentos_sin_total: 1, declared_cash: 1150, declared_transfer: 300, counted_cash: 1120, cash_difference: -30, por_cobrar: 50, sin_explicar: 12.5,
  conteo: [{ label: '$1,000', piezas: 1, importe: 1000 }, { label: '$20', piezas: 6, importe: 120 }, { label: '$500', piezas: 0, importe: 0 }], notas: 'Repone mañana',
  por_sucursal: [
    { sucursal: '01', sucursal_nombre: 'Sucursal Prueba', documents_total: 1400, documentos_sin_total: 0, entregados: 1 },
    { sucursal: '08', sucursal_nombre: null, documents_total: 100, documentos_sin_total: 1, entregados: 1 },
  ],
};
const plano = (h: string): string => h.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const T = { reimpresion: false, sello: 'S' };

describe('[MCP.62] comprobante de liquidación en ticket', () => {
  it('⭐ toda cifra y todo aviso de la carta está en el ticket', () => {
    const c = plano(htmlLiquidacion(s, { reimpresion: false })), t = plano(htmlLiquidacionTicket(s, T));
    const cifras = [...new Set(c.match(/\$[\d,]+\.\d{2}/g))];
    expect(cifras.length).toBeGreaterThan(12);
    for (const x of [...cifras, 'LQP-2026-90001', 'GDC-A, GDC-B', 'Pendientes: regresan a la sucursal (2)', 'Entregados y liquidados (2)', 'Valor de lo que regresa', 'Local cerrado · No estaba',
      'Con diferencia', 'Faltó una caja', 'ref. SPEI 1', 'sin total en el sistema: no se suman', 'Sin explicar por pedido', 'Efectivo: Faltante $30.00', 'Repone mañana',
      'Cobrado en el Kepler de 08 (1) · 1 sin total', 'Ambas partes reconocen las cifras', 'Nombre y firma de quien entregó', 'Nombre y firma de quien recibe (caja)', 'van a devolución y nota de crédito']) {
      expect(c).toContain(x);
      expect(t).toContain(x);
    }
  });
  it('lo que volvió en dos guías cuenta UNA vez: 742 + 100', () => {
    expect(plano(htmlLiquidacionTicket(s, T))).toContain('Valor de lo que regresa $842.00');
  });
  it('lo que regresa va arriba de lo cobrado, y «Cuadra» o «Sobrante» según el conteo', () => {
    const t = htmlLiquidacionTicket(s, T);
    expect(t.indexOf('PD-9')).toBeLessThan(t.indexOf('PD-1<'));
    expect(htmlLiquidacionTicket({ ...s, cash_difference: 0 }, T)).toContain('Efectivo: Cuadra');
    expect(htmlLiquidacionTicket({ ...s, cash_difference: 5 }, T)).toContain('Efectivo: Sobrante $5.00');
  });
  it('NEGATIVO: sin pendientes, sin efectivo ni diferencias no inventa bloques; y escapa lo que viene de la base', () => {
    const t = htmlLiquidacionTicket({ ...s, pedidos: [], conteo: [], documentos_sin_total: 0, sin_explicar: 0, notas: null, por_sucursal: undefined }, T);
    for (const x of ['Pendientes', 'Subtotal entregado', 'Sin explicar', 'no se suman', 'Notas:', 'Cobrado en el Kepler', 'REIMPRESIÓN']) expect(t).not.toContain(x);
    expect(t).toContain('Ningún pedido entregado.');
    expect(t).toContain('Sin efectivo.');
    expect(htmlLiquidacionTicket(s, T)).not.toContain('<i>x</i>');
    expect(htmlLiquidacionTicket(s, { ...T, reimpresion: true })).toContain('REIMPRESIÓN');
  });
});
