import type { PresaleReviewLine } from '@megadulces/contracts';
import { alEscanear, aplicar, cuentaPiezaPorPieza, cuerpoDeCierre, progresoInicial, resuelto } from './revision-caja';
import { ticketPedidoHtml } from './pedido-etiqueta-impresion';
import { textoLugar } from './pages/almacen-revision-preventa.component';

/**
 * `[MCP.54]` Lo corto se cuenta pieza por pieza (Dirección, vía el dev, 2026-12-14): si el pedido dice 3 paquetes de
 * mazapán, se escanean los 3. Cada lectura del código suma una pieza; lo que se manda al cerrar lleva cuántas veces
 * se escaneó, y el servidor rechaza el cierre si no coincide con lo contado.
 */
const L = (key: string, ordered: number, picked: number, extra: Partial<PresaleReviewLine> = {}): PresaleReviewLine => ({
  key, product_id: `p-${key}`, product_name: `Producto ${key}`, unit: 'PAQ', factor: 20,
  ordered, picked, restorable: true, stock: { state: 'con_existencia', qty: 65, checked_at: null },
  codes: [{ code: `750000005400${key === 'a' ? 1 : 2}`, factor: 1 }], count_mode: 'pieza_por_pieza', ...extra,
});

describe('pieza por pieza', () => {
  const a = L('a', 3, 3);

  it('sólo aplica si el servidor lo dice Y el producto tiene código de barras', () => {
    expect(cuentaPiezaPorPieza(a)).toBe(true);
    expect(cuentaPiezaPorPieza(L('a', 3, 3, { count_mode: 'una_pasada' }))).toBe(false);
    expect(cuentaPiezaPorPieza(L('a', 3, 3, { count_mode: undefined }))).toBe(false);
    expect(cuentaPiezaPorPieza(L('a', 3, 3, { codes: [] }))).toBe(false);
    expect(cuentaPiezaPorPieza(L('a', 3, 3, { codes: undefined }))).toBe(false);
  });

  it('cada escaneo suma una pieza; con 2 de 3 falta y el código sigue identificándolo', () => {
    let p = progresoInicial([a]);
    p = aplicar(p, a, { tipo: 'pieza' });
    p = aplicar(p, a, { tipo: 'pieza' });
    expect(p.marcas['a']).toMatchObject({ estado: 'falta', contado: 2, escaneos: 2, por: 'codigo' });
    expect(resuelto(p.marcas['a'])).toBe(false);
    expect(alEscanear([a], p, '7500000054001').escaneo.tipo).toBe('identificado');
  });

  it('con las 3 queda bien y el cierre manda scans = counted', () => {
    let p = progresoInicial([a]);
    for (let i = 0; i < 3; i++) p = aplicar(p, a, { tipo: 'pieza' });
    expect(p.marcas['a']).toMatchObject({ estado: 'bien', contado: 3, escaneos: 3 });
    expect(resuelto(p.marcas['a'])).toBe(true);
    const c = cuerpoDeCierre([a], p);
    expect(c.lines[0]).toMatchObject({ key: 'a', counted: 3, identified_by: 'codigo', scans: 3 });
  });

  it('si el surtidor dejó 2 de 3 y se escanean 3, queda «completo» (repuesto), no «bien»', () => {
    const c = L('a', 3, 2);
    let p = progresoInicial([c]);
    for (let i = 0; i < 3; i++) p = aplicar(p, c, { tipo: 'pieza' });
    expect(p.marcas['a']).toMatchObject({ estado: 'completo', contado: 3, escaneos: 3 });
  });

  it('un renglón que no es pieza por pieza ignora el escaneo de pieza y no manda scans', () => {
    const b = L('b', 3, 3, { count_mode: 'una_pasada' });
    const p0 = progresoInicial([b]);
    expect(aplicar(p0, b, { tipo: 'pieza' })).toBe(p0);
    const p = aplicar(p0, b, { tipo: 'contar', vienen: 3, por: 'codigo' });
    expect(cuerpoDeCierre([b], p).lines[0].scans).toBeUndefined();
  });

  it('«no vino» (0 tecleado) se manda sin scans', () => {
    let p = aplicar(progresoInicial([a]), a, { tipo: 'contar', vienen: 0, por: 'busqueda' });
    p = aplicar(p, a, { tipo: 'nohay' });
    const linea = cuerpoDeCierre([a], p).lines[0];
    expect(linea.counted).toBe(0);
    expect(linea.scans).toBeUndefined();
  });
});

describe('el lugar del pedido revisado', () => {
  it('se escribe «N<nivel> · <código> · piso|repisa»; sin código o sin nivel no hay lugar', () => {
    expect(textoLugar({ tier: 'piso', code: 'E01', nivel: 1 })).toBe('N1 · E01 · piso');
    expect(textoLugar({ tier: 'repisa', code: 'E05', nivel: 2 })).toBe('N2 · E05 · repisa');
    expect(textoLugar({ tier: 'repisa', code: null, nivel: null, note: 'x' })).toBeNull();
    expect(textoLugar(null)).toBeNull();
    expect(textoLugar(undefined)).toBeNull();
  });

  it('la etiqueta lo imprime cuando lo hay, y no imprime nada cuando no', () => {
    const base = { folio: 'PD-2026-95401', cliente: 'Cliente', vendedor: 'Vendedor', entrega: null };
    const c = { qr: null, barras: null } as never;
    expect(ticketPedidoHtml({ ...base, lugar: 'N1 · E01 · piso' }, c)).toContain('pt-lugar');
    expect(ticketPedidoHtml({ ...base, lugar: 'N1 · E01 · piso' }, c)).toContain('N1 · E01 · piso');
    expect(ticketPedidoHtml({ ...base, lugar: null }, c)).not.toContain('class="pt-lugar"');
  });
});
