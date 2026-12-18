import type { CierreKeplerPago, PagoKeplerDelCierre } from '@megadulces/contracts';
import { decidirPagoEnKepler, ligarPorImporte, llaveDocKepler } from './pago-en-kepler';

/** `[PGP.132]` Lo que Kepler ya pagó se marca pagado en la Suite. Vectores SINTÉTICOS. */
const doc = (o: Partial<PagoKeplerDelCierre> = {}): PagoKeplerDelCierre => ({
  sucursal: '00', doc_prefix: 'XD2601', folio: '0024276', tipo: 'transferencia', fecha: '2026-11-12', aplicado: 1000,
  cuenta: '102', cuenta_nombre: 'BBVA 4176', comprobante_id: null, comprobante_estado: null, ...o,
});
const cierre = (o: Partial<CierreKeplerPago> = {}): CierreKeplerPago => ({
  estado: 'pagado', desfase_dias: 0, pagado: 1000,
  facturas: { pagada: 1, saldada_sin_dinero: 0, en_parte: 0, sin_pagar: 0, sin_medir: 0 }, pagos: [doc()], ...o,
});

describe('[PGP.132] decidirPagoEnKepler', () => {
  it('⭐ todas sus facturas pagadas con dinero: se da por pagado, ligado al pago de Kepler y con su método', () => {
    expect(decidirPagoEnKepler(cierre())).toEqual({ doc: doc(), metodo: 'transferencia' });
  });
  it('liga al pago con DINERO, no a la nota de crédito que también tocó la factura', () => {
    const nc = doc({ doc_prefix: 'XD5501', folio: 'NC1', tipo: 'nota_credito' });
    const ch = doc({ doc_prefix: 'XD2501', folio: 'CH9', tipo: 'cheque' });
    expect(decidirPagoEnKepler(cierre({ pagos: [nc, ch] }))).toEqual({ doc: ch, metodo: 'cheque' });
  });
  it('«pago por banco» de Kepler cuenta como transferencia; un anticipo, sin método', () => {
    expect(decidirPagoEnKepler(cierre({ pagos: [doc({ tipo: 'banco' })] }))?.metodo).toBe('transferencia');
    expect(decidirPagoEnKepler(cierre({ pagos: [doc({ tipo: 'anticipo' })] }))?.metodo).toBeNull();
  });
  it('⛔ pagado en parte o sin pagar: sigue pendiente', () => {
    expect(decidirPagoEnKepler(cierre({ estado: 'en_parte', facturas: { pagada: 1, saldada_sin_dinero: 0, en_parte: 1, sin_pagar: 0, sin_medir: 0 } }))).toBeNull();
    expect(decidirPagoEnKepler(cierre({ estado: 'sin_pagar', pagos: [], facturas: { pagada: 0, saldada_sin_dinero: 0, en_parte: 0, sin_pagar: 1, sin_medir: 0 } }))).toBeNull();
  });
  it('⛔ saldado SÓLO con notas o devoluciones: no salió dinero, no se da por pagado', () => {
    expect(decidirPagoEnKepler(cierre({ estado: 'saldado_sin_dinero', pagos: [doc({ tipo: 'devolucion' })],
      facturas: { pagada: 0, saldada_sin_dinero: 1, en_parte: 0, sin_pagar: 0, sin_medir: 0 } }))).toBeNull();
  });
  it('⛔ con alguna factura que Kepler no puede medir, no se adivina', () => {
    expect(decidirPagoEnKepler(cierre({ facturas: { pagada: 1, saldada_sin_dinero: 0, en_parte: 0, sin_pagar: 0, sin_medir: 1 } }))).toBeNull();
    expect(decidirPagoEnKepler(null)).toBeNull();
  });
});

describe('[PGP.264] ligarPorImporte — Tesorería ya lo capturó y la factura sigue debiendo', () => {
  const enParte = (pagos: PagoKeplerDelCierre[]) => cierre({ estado: 'en_parte', pagos,
    facturas: { pagada: 0, saldada_sin_dinero: 0, en_parte: 1, sin_pagar: 0, sin_medir: 0 } });
  const nadie = new Set<string>();
  it('⭐ un solo documento con dinero por el importe del pago: se liga a él', () => {
    const d = doc({ folio: '0000314', aplicado: 3435 });
    expect(ligarPorImporte(enParte([d]), 3435, nadie)).toEqual({ doc: d, metodo: 'transferencia' });
  });
  it('⭐ pago partido: cada parte se liga al documento de SU importe, no al más reciente', () => {
    const a = doc({ folio: '0001011', aplicado: 118783.6, fecha: '2026-12-10' });
    const b = doc({ folio: '0001012', aplicado: 62454.6, fecha: '2026-12-12' });
    expect(ligarPorImporte(enParte([b, a]), 118783.6, nadie)?.doc).toBe(a);
    expect(ligarPorImporte(enParte([b, a]), 62454.6, nadie)?.doc).toBe(b);
  });
  it('tolera hasta $1 de diferencia, y no más', () => {
    expect(ligarPorImporte(enParte([doc({ aplicado: 999.01 })]), 1000, nadie)).not.toBeNull();
    expect(ligarPorImporte(enParte([doc({ aplicado: 998.5 })]), 1000, nadie)).toBeNull();
  });
  it('⛔ el documento ya está ligado a otro pago: no se liga dos veces', () => {
    const d = doc({ aplicado: 1000 });
    expect(ligarPorImporte(enParte([d]), 1000, new Set([llaveDocKepler(d)]))).toBeNull();
  });
  it('⛔ dos documentos por el mismo importe: no se adivina', () => {
    expect(ligarPorImporte(enParte([doc({ folio: 'A' }), doc({ folio: 'B' })]), 1000, nadie)).toBeNull();
  });
  it('⛔ sólo notas o devoluciones por ese importe: no salió dinero, no se liga', () => {
    expect(ligarPorImporte(enParte([doc({ tipo: 'nota_credito' })]), 1000, nadie)).toBeNull();
  });
  it('⛔ el documento cubre sólo una parte del pago (otra factura sin pagar): no se liga', () => {
    expect(ligarPorImporte(enParte([doc({ aplicado: 212317.14 })]), 327006.41, nadie)).toBeNull();
  });
  it('⛔ fuera de «en parte» no aplica: lo pagado entero lo decide decidirPagoEnKepler; sin cierre, nada', () => {
    expect(ligarPorImporte(cierre(), 1000, nadie)).toBeNull();
    expect(ligarPorImporte(null, 1000, nadie)).toBeNull();
    expect(ligarPorImporte(enParte([doc()]), 0, nadie)).toBeNull();
  });
});
