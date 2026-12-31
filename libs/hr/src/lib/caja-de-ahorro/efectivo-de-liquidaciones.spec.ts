import {
  claveDeBaja, claveDeCierre, esClaveDeLiquidacion, revisarCheque, revisarDevolucion, revisarEfectivoQueSale,
  type LiquidacionPorEntregar, type PrestamoPorEntregar, type ValorDePieza,
} from './efectivo-de-prestamo';

/**
 * `[CAH.1.7]` — La baja y el cierre también se entregan en efectivo, desde la MISMA caja de la caja de
 * ahorro que los préstamos (Edgar, 2026-12-29). Los valores esperados salen de las reglas escritas del
 * efectivo (`[CAH.1.4e]`): el cheque es por exactamente lo que suman las entregas escogidas; lo contado
 * es lo que se entrega; y una baja cuyo importe cambió desde el cheque no se entrega con ese efectivo.
 */
const V: ValorDePieza = { '1000': 100000, '500': 50000, '200': 20000, '100': 10000, '50': 5000 };
const FIRMA = 'data:image/png;base64,' + 'A'.repeat(120);
const AHORA = new Date('2027-03-10T18:00:00.000Z');
const CAJA_VACIA = { saldoMinor: 0n, ultimoMovimientoEl: null, ultimoArqueoEl: null };
const P: PrestamoPorEntregar = {
  folio: 'CAH-PR-000007', estado: 'autorizado', pedidoPor: 'u-pide', autorizadoPor: 'u-aut',
  venceLaAutorizacion: new Date('2027-03-14T18:00:00.000Z'), principalMinor: 100000n,
};
const BAJA: LiquidacionPorEntregar = { clave: 'baja:BCA-2027-0001', importeMinor: 35000n, yaTieneEfectivo: false, porQueNo: null };
const CIERRE: LiquidacionPorEntregar = { clave: 'cierre:CCA-2027-0001|1234', importeMinor: 15000n, yaTieneEfectivo: false, porQueNo: null };
const cheque = {
  quien: 'u-tes', ahora: AHORA, folios: ['baja:BCA-2027-0001', 'cierre:CCA-2027-0001|1234'],
  prestamos: [{ ...P, yaTieneEfectivo: false }], liquidaciones: [BAJA, CIERRE],
  cuentaId: 'cta-1', cuentasDeLaEmpresa: ['cta-1'], referencia: 'CH 1',
  piezas: { '500': 1 }, valores: V, caja: CAJA_VACIA,
};
const sale = {
  quien: 'u-tes', de: 'de la baja BCA-2027-0001', es: 'la baja es de', importeMinor: 35000n, importeDelCheque: 35000n,
  motivo: 'Cobra su nómina en efectivo', piezas: { '100': 3, '50': 1 }, valores: V, piezasEnLaCaja: { '100': 3, '50': 1 },
  firmaDeQuienRecibe: FIRMA, testigo: { id: 'u-sp', tieneLlave: true }, firmaDelTestigo: FIRMA,
};
const motivo = (r: { ok: boolean }) => (r as { motivo?: string }).motivo;

describe('[CAH.1.7] las claves de la caja', () => {
  it('una baja y lo de un socio en el cierre tienen su clave; un préstamo no', () => {
    expect(claveDeBaja('BCA-2027-0001')).toBe('baja:BCA-2027-0001');
    expect(claveDeCierre('CCA-2027-0001', '1234')).toBe('cierre:CCA-2027-0001|1234');
    expect(esClaveDeLiquidacion('baja:BCA-2027-0001')).toBe(true);
    expect(esClaveDeLiquidacion('cierre:CCA-2027-0001|1234')).toBe(true);
    expect(esClaveDeLiquidacion('CAH-PR-000007')).toBe(false);
    expect(esClaveDeLiquidacion('cierre:CCA-2027-0001')).toBe(false);
    expect(esClaveDeLiquidacion('baja:A,B')).toBe(false);
  });
});

describe('[CAH.1.7] el cheque por bajas y cierres', () => {
  it('es por exactamente lo que suman, y dice cuáles con su importe', () => {
    expect(revisarCheque(cheque)).toEqual({
      ok: true, referencia: 'CH 1', piezas: { '500': 1 }, folios: [], totalMinor: 50000n,
      liquidaciones: [{ clave: 'baja:BCA-2027-0001', importeMinor: 35000n }, { clave: 'cierre:CCA-2027-0001|1234', importeMinor: 15000n }],
    });
  });
  it('mezcla un préstamo y una baja', () => {
    const r = revisarCheque({ ...cheque, folios: ['CAH-PR-000007', 'baja:BCA-2027-0001'], piezas: { '1000': 1, '100': 3, '50': 1 } });
    expect(r.ok && r.folios).toEqual(['CAH-PR-000007']);
    expect(r.ok && r.totalMinor).toBe(135000n);
  });
  it('⛔ lo contado no es lo que suman', () => {
    const r = revisarCheque({ ...cheque, piezas: { '500': 1, '50': 1 } });
    expect(motivo(r)).toBe('conteo_no_cuadra');
    expect((r as { razon: string }).razon).toContain('las entregas suman $500.00');
  });
  it('⛔ una que no está por entregarse, que no está lista, que ya tiene su efectivo o que no entrega dinero', () => {
    expect(motivo(revisarCheque({ ...cheque, folios: ['baja:BCA-2027-0099'] }))).toBe('prestamo_no_existe');
    const noLista = { ...BAJA, porQueNo: 'Tú registraste esta baja: la entrega la hace otra persona de Tesorería.' };
    const r = revisarCheque({ ...cheque, liquidaciones: [noLista, CIERRE] });
    expect(motivo(r)).toBe('liquidacion_no_lista');
    expect((r as { razon: string }).razon).toBe(noLista.porQueNo);
    expect(motivo(revisarCheque({ ...cheque, liquidaciones: [{ ...BAJA, yaTieneEfectivo: true }, CIERRE] }))).toBe('ya_tiene_efectivo');
    expect(motivo(revisarCheque({ ...cheque, liquidaciones: [{ ...BAJA, importeMinor: 0n }, CIERRE] }))).toBe('sin_importe');
    expect(motivo(revisarCheque({ ...cheque, folios: ['baja:BCA-2027-0001', 'baja:BCA-2027-0001'] }))).toBe('prestamo_repetido');
  });
});

describe('[CAH.1.7] lo que sale en efectivo', () => {
  it('procede con su efectivo en la caja por el mismo importe, motivo, conteo, firmas y testigo', () => {
    expect(revisarEfectivoQueSale(sale)).toEqual({ ok: true, motivo: 'Cobra su nómina en efectivo', piezas: { '100': 3, '50': 1 } });
  });
  it('⛔ sin cheque, o si el importe cambió desde el cheque', () => {
    expect(motivo(revisarEfectivoQueSale({ ...sale, importeDelCheque: null }))).toBe('sin_cheque');
    const r = revisarEfectivoQueSale({ ...sale, importeDelCheque: 30000n });
    expect(motivo(r)).toBe('importe_cambio');
    expect((r as { razon: string }).razon).toContain('regresa ese efectivo al banco');
  });
  it('⛔ lo contado no es lo que se entrega', () => {
    const r = revisarEfectivoQueSale({ ...sale, piezas: { '100': 3 } });
    expect((r as { razon: string }).razon).toBe('Contaste $300.00 y la baja es de $350.00: faltan $50.00.');
  });
  it('⛔ sin firma de quien recibe o sin testigo distinto', () => {
    expect(motivo(revisarEfectivoQueSale({ ...sale, firmaDeQuienRecibe: null }))).toBe('sin_firma_de_quien_recibe');
    expect(motivo(revisarEfectivoQueSale({ ...sale, testigo: { id: 'u-tes', tieneLlave: true } }))).toBe('testigo_es_quien_entrega');
  });
});

describe('[CAH.1.7] regresar al banco el efectivo de una baja', () => {
  it('dice de cuáles es, por clave', () => {
    const r = revisarDevolucion({
      folios: ['baja:BCA-2027-0001'], conEfectivo: [{ folio: 'baja:BCA-2027-0001', principalMinor: 35000n }],
      piezas: { '100': 3, '50': 1 }, valores: V, piezasEnLaCaja: { '100': 3, '50': 1 },
      cuentaId: 'cta-1', cuentasDeLaEmpresa: ['cta-1'], referencia: 'FICHA 9',
    });
    expect(r.ok && r.folios).toEqual(['baja:BCA-2027-0001']);
  });
});
