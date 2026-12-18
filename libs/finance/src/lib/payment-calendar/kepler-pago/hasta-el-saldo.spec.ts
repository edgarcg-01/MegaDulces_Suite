import { hastaElSaldo, pideRecorte } from './hasta-el-saldo';
import type { FacturaAPagar } from './pago-kepler.armador';

/** `[PGP.264]` R4 — se escribe en Kepler hasta el saldo de cada factura. Vectores con la FORMA de los casos medidos. */
const f = (folio: string, saldo: number, aplicado: number): FacturaAPagar => ({
  almacen: '00', tipo: 20, subtipo: 1, folio, concepto: '', referencia: '', saldo, aplicado, iva: 0, ieps: 0, total: aplicado,
});

describe('[PGP.264] R4 hastaElSaldo', () => {
  it('⭐ Tesorería capturó una factura del SPEI y la otra sigue debiendo: se escribe sólo la otra', () => {
    const r = hastaElSaldo([f('0009890', 0, 36331.77), f('0009775', 42184.99, 42184.99)], 78516.76, [{ folio: '0024281', importe: 36331.77 }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.facturas.map((x) => x.folio)).toEqual(['0009775']);
    expect(r.importe).toBe(42184.99);
    expect(r.diferencia).toBe(0);
    expect(r.nota).toContain('0024281');
  });
  it('⭐ una nota de crédito bajó el saldo y el banco pagó la factura entera: se escribe hasta el saldo y la diferencia se dice', () => {
    const r = hastaElSaldo([f('0001054', 117860.33, 123985.2), f('0001055', 131366.93, 131366.93), f('0001099', 7846.28, 7846.28)], 263198.41, []);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.importe).toBe(257073.54);
    expect(r.facturas.find((x) => x.folio === '0001054')?.aplicado).toBe(117860.33);
    expect(r.diferencia).toBe(6124.87);
    expect(r.nota).toMatch(/6124\.87 del pago queda sin aplicar/);
  });
  it('⛔ Kepler ya tiene el pago completo aplicado a OTRA factura: no se escribe (sería pagar dos veces)', () => {
    const r = hastaElSaldo([f('0009700', 0, 46359), f('0009794', 114689.27, 114689.27)], 327006.41, [{ folio: '0000838', importe: 327006.98 }]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivo).toMatch(/pasa del pago/);
  });
  it('⛔ todas sus facturas ya están saldadas: no queda nada que escribir', () => {
    expect(hastaElSaldo([f('A', 0, 100), f('B', 0.005, 50)], 150, [{ folio: 'X', importe: 150 }])).toEqual({ ok: false, motivo: null });
  });
  it('el candado tolera $1 de redondeo y no más', () => {
    expect(hastaElSaldo([f('A', 100, 100)], 100, [{ folio: 'X', importe: 0.9 }]).ok).toBe(true);
    expect(hastaElSaldo([f('A', 100, 100)], 100, [{ folio: 'X', importe: 1.5 }]).ok).toBe(false);
  });
  it('pideRecorte: sólo si alguna factura debe menos de lo aplicado o Kepler ya tiene parte', () => {
    expect(pideRecorte([{ saldo: 100, aplicado: 100 }], [])).toBe(false);
    expect(pideRecorte([{ saldo: 99, aplicado: 100 }], [])).toBe(true);
    expect(pideRecorte([{ saldo: 100, aplicado: 100 }], [{ folio: 'X', importe: 1 }])).toBe(true);
  });
});
