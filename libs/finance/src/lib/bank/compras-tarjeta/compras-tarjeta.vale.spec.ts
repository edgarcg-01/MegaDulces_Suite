import { comprasDelVale, textoDeLaCompraConTarjeta, type CompraYaEscrita, type ValeAComparar } from './compras-tarjeta.vale';

/**
 * `[CB.115]` El vale que llega después de que la tarjeta ya registró la compra. ⛔ El repo es público: acreedores, folios,
 * importes y UUID son INVENTADOS; las formas (folio solo, con serie, la cola del UUID) son las medidas en prod el 2026-12-31.
 */
const uuid = (n: number): string => `aaaaaaaa-bbbb-4ccc-8ddd-0000000000${String(n).padStart(2, '0')}`;
const escrita = (n: number, o: Partial<CompraYaEscrita> = {}): CompraYaEscrita => ({
  sucursal: '00', acreedor: 'G0042', importe: 500, fecha: '2026-11-10', solicitud: '0000200', gasto: '0000100',
  factura: { uuid: uuid(n), serie: 'B', folio: `100${n}`, total: 500, fecha: '2026-11-10' }, ...o,
});
const vale = (o: Partial<ValeAComparar> = {}): ValeAComparar => ({ acreedor: 'G0042', total: 500, uuid: null, folio: 'B1001', fecha: '2026-11-12', ...o });

describe('[CB.115] ¿la compra de este vale ya la registró la tarjeta?', () => {
  it('⭐ sin UUID, por el folio del ticket: con serie, sin serie, como se haya tecleado', () => {
    for (const folio of ['B1001', '1001', 'b 1001', 'B-1001']) expect(comprasDelVale(vale({ folio }), [escrita(1)])).toHaveLength(1);
  });
  it('⭐ por la cola del UUID: con cinco caracteres basta aunque el importe difiera; con cuatro, sólo si cuadra', () => {
    const x = escrita(1, { factura: { ...escrita(1).factura, uuid: 'aaaaaaaa-bbbb-4ccc-8ddd-0000000bf3a7', folio: '' } });
    const con = (folio: string, total: number) => comprasDelVale(vale({ folio, total }), [x]).length;
    expect([con('bf3a7', 580), con('f3a7', 500), con('f3a7', 580)]).toEqual([1, 1, 0]);
  });
  it('por el UUID, en mayúsculas o minúsculas, sin mirar el folio ni el acreedor', () => {
    expect(comprasDelVale(vale({ uuid: uuid(1).toUpperCase(), folio: null, acreedor: 'G0099' }), [escrita(1)])).toHaveLength(1);
  });
  it('⛔ CONTROL: otro folio, otro acreedor, sin folio, o fuera de fechas no lo frenan', () => {
    for (const o of [{ folio: 'B1002' }, { acreedor: 'G0043' }, { folio: null }, { fecha: '2027-06-01' }]) expect(comprasDelVale(vale(o), [escrita(1)])).toEqual([]);
    expect(comprasDelVale(vale(), [])).toEqual([]);
  });
  it('⭐ la salida: quien pide otra compra elige SU factura del SAT y pasa, aunque teclee un folio que choca', () => {
    expect(comprasDelVale(vale({ uuid: uuid(2) }), [escrita(1)])).toEqual([]);
  });
  it('una factura de casetas deja pasar el cruce que falta, y frena el que ya no cabe', () => {
    const f = { uuid: uuid(1), serie: 'P', folio: '900', total: 348, fecha: '2026-11-15' };
    const cruce = escrita(1, { importe: 116, factura: f });
    expect(comprasDelVale(vale({ uuid: uuid(1), total: 232 }), [cruce])).toEqual([]);
    expect(comprasDelVale(vale({ uuid: uuid(1), total: 348 }), [cruce])).toHaveLength(1);
    expect(comprasDelVale(vale({ uuid: uuid(1), total: 116 }), [cruce, escrita(1, { importe: 232, factura: f })])).toHaveLength(2);
  });
});

describe('[CB.115] lo que se le contesta a quien pide', () => {
  it('dice qué documento es, dónde está (por su nombre), cuánto, de cuándo, y la salida', () => {
    const t = textoDeLaCompraConTarjeta(escrita(1, { sucursal: '06', importe: 1500.5 }));
    expect(t).toContain('el gasto 0000100 de ');
    expect(t).not.toMatch(/ de 06\b/);
    expect(t).toContain('$1,500.50 del 10/11/2026, factura B1001');
    expect(t).toContain('elige su factura del SAT');
  });
  it('si el gasto todavía no nace, nombra la solicitud; si se está escribiendo, lo dice', () => {
    expect(textoDeLaCompraConTarjeta(escrita(1, { gasto: null }))).toContain('la solicitud 0000200 de ');
    expect(textoDeLaCompraConTarjeta(escrita(1, { gasto: null, solicitud: null }))).toContain('que se está escribiendo');
  });
});
