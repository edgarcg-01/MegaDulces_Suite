import {
  loQueLeFaltaALaCaja, montoDePiezas, revisarArqueo, revisarCheque, revisarDevolucion, revisarEntregaEnEfectivo,
  type PrestamoPorEntregar, type ValorDePieza,
} from './efectivo-de-prestamo';

/**
 * `[CAH.1.4e]` — La caja de efectivo de la caja de ahorro, aparte de Caja General (Edgar, 2026-12-28).
 * Los valores esperados salen de las decisiones escritas, no del código: el cheque es por EXACTAMENTE
 * lo que suman los préstamos; lo contado es el importe; testigo distinto, con llave y firma; la caja
 * cierra el día en cero y arqueada antes del siguiente cheque.
 */

const V: ValorDePieza = { '1000': 100000, '500': 50000, '200': 20000, '100': 10000, '50': 5000, '20': 2000, '20m': 2000, '10': 1000, '5': 500, '2': 200, '1': 100, '0.5': 50 };
const FIRMA = 'data:image/png;base64,' + 'A'.repeat(120);
const AHORA = new Date('2026-12-28T18:00:00.000Z'); // 12:00 en México
const P: PrestamoPorEntregar = {
  folio: 'CAH-PR-000007', estado: 'autorizado', pedidoPor: 'u-pide', autorizadoPor: 'u-aut',
  venceLaAutorizacion: new Date('2027-01-04T18:00:00.000Z'), principalMinor: 400000n,
};
const CUATRO_MIL = { '1000': 2, '500': 3, '100': 4, '50': 2 };
const TESTIGO = { id: 'u-sp', tieneLlave: true };
const entrega = {
  quien: 'u-tes', ahora: AHORA, motivo: 'No tiene cuenta de nómina todavía', piezas: CUATRO_MIL, valores: V, elChequeLoIncluye: true,
  piezasEnLaCaja: { '1000': 5, '500': 3, '100': 4, '50': 2 }, firmaDeQuienRecibe: FIRMA, testigo: TESTIGO, firmaDelTestigo: FIRMA,
};
const CAJA_VACIA = { saldoMinor: 0n, ultimoMovimientoEl: null, ultimoArqueoEl: null };
const cheque = {
  quien: 'u-tes', ahora: AHORA, folios: ['CAH-PR-000007', 'CAH-PR-000009'],
  prestamos: [{ ...P, yaTieneEfectivo: false }, { ...P, folio: 'CAH-PR-000009', principalMinor: 150000n, yaTieneEfectivo: false }],
  cuentaId: 'cta-1', cuentasDeLaEmpresa: ['cta-1'], referencia: ' ch 004512 ',
  piezas: { '1000': 5, '500': 1 }, valores: V, caja: CAJA_VACIA,
};
const motivo = (r: { ok: boolean }) => (r as { motivo?: string }).motivo;

describe('[CAH.1.4e] entregar en efectivo', () => {
  it('procede con motivo, lo contado igual al importe, las piezas en la caja, las dos firmas y un testigo con llave', () => {
    const r = revisarEntregaEnEfectivo(P, entrega);
    expect(r).toEqual({ ok: true, motivo: 'No tiene cuenta de nómina todavía', piezas: CUATRO_MIL });
  });
  it('⛔ tres personas: no entrega quien pidió ni quien autorizó', () => {
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, quien: 'u-pide' }))).toBe('entrega_quien_pidio');
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, quien: 'u-aut' }))).toBe('entrega_quien_autorizo');
  });
  it('⛔ sólo autorizado y dentro de la vigencia', () => {
    expect(motivo(revisarEntregaEnEfectivo({ ...P, estado: 'por_autorizar' }, entrega))).toBe('no_autorizado');
    expect(motivo(revisarEntregaEnEfectivo({ ...P, venceLaAutorizacion: new Date('2026-12-28T17:59:59.000Z') }, entrega))).toBe('autorizacion_vencida');
  });
  it('⛔ en efectivo sólo con motivo escrito, y que quepa', () => {
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, motivo: '  porque  ' }))).toBe('sin_motivo');
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, motivo: 'x'.repeat(301) }))).toBe('motivo_largo');
  });
  it('⛔ lo contado es exactamente el importe: ni un peso de más ni de menos', () => {
    const r = revisarEntregaEnEfectivo(P, { ...entrega, piezas: { ...CUATRO_MIL, '1': 1 } });
    expect(motivo(r)).toBe('conteo_no_cuadra');
    expect((r as { razon: string }).razon).toContain('sobran $1.00');
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, piezas: { '1000': 3 } }))).toBe('conteo_no_cuadra');
  });
  it('⛔ piezas que no son enteras, negativas o de una denominación que no existe', () => {
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, piezas: { '1000': 4, '3': 0 } }))).toBe('piezas_invalidas');
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, piezas: { '1000': 4.5 } }))).toBe('piezas_invalidas');
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, piezas: { '1000': 6, '500': -4 } }))).toBe('piezas_invalidas');
  });
  it('⛔ no se entrega una pieza que la caja no tiene', () => {
    const r = revisarEntregaEnEfectivo(P, { ...entrega, piezas: { '1000': 4 }, piezasEnLaCaja: { '1000': 3 } });
    expect(motivo(r)).toBe('faltan_piezas_en_la_caja');
  });
  it('⛔ firma quien recibe, y el testigo: otra persona, con la llave, y también firma', () => {
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, firmaDeQuienRecibe: 'data:image/png;base64,AA' }))).toBe('sin_firma_de_quien_recibe');
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, testigo: null }))).toBe('sin_testigo');
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, testigo: { id: 'u-tes', tieneLlave: true } }))).toBe('testigo_es_quien_entrega');
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, testigo: { id: 'u-sp', tieneLlave: false } }))).toBe('testigo_sin_llave');
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, firmaDelTestigo: '' }))).toBe('sin_firma_del_testigo');
  });
  it('⛔ sólo se entrega en efectivo un préstamo cuyo cheque ya entró a la caja', () => {
    expect(motivo(revisarEntregaEnEfectivo(P, { ...entrega, elChequeLoIncluye: false }))).toBe('sin_cheque');
  });
  it('lo que se manda al libro no lleva las piezas en cero', () => {
    const r = revisarEntregaEnEfectivo(P, { ...entrega, piezas: { ...CUATRO_MIL, '200': 0 } });
    expect(r.ok && r.piezas).toEqual(CUATRO_MIL);
  });
});

describe('[CAH.1.4e] cobrar el cheque', () => {
  it('es por exactamente lo que suman los préstamos escogidos, de una cuenta de la empresa', () => {
    const r = revisarCheque(cheque);
    expect(r).toEqual({ ok: true, referencia: 'CH 004512', piezas: { '1000': 5, '500': 1 }, folios: ['CAH-PR-000007', 'CAH-PR-000009'], totalMinor: 550000n });
  });
  it('⛔ sin fondo fijo: contar de más o de menos que los préstamos no procede', () => {
    expect(motivo(revisarCheque({ ...cheque, piezas: { '1000': 6 } }))).toBe('conteo_no_cuadra');
    expect(motivo(revisarCheque({ ...cheque, piezas: { '1000': 5 } }))).toBe('conteo_no_cuadra');
  });
  it('⛔ sin préstamos, repetidos, que no existen o que ya tienen su efectivo en la caja', () => {
    expect(motivo(revisarCheque({ ...cheque, folios: [] }))).toBe('sin_prestamos');
    expect(motivo(revisarCheque({ ...cheque, folios: ['CAH-PR-000007', 'CAH-PR-000007'] }))).toBe('prestamo_repetido');
    expect(motivo(revisarCheque({ ...cheque, folios: ['CAH-PR-000099'] }))).toBe('prestamo_no_existe');
    expect(motivo(revisarCheque({ ...cheque, prestamos: [{ ...P, yaTieneEfectivo: true }], folios: ['CAH-PR-000007'], piezas: CUATRO_MIL }))).toBe('ya_tiene_efectivo');
  });
  it('⛔ cada préstamo autorizado, vigente y de otra persona que quien cobra', () => {
    expect(motivo(revisarCheque({ ...cheque, prestamos: [{ ...P, estado: 'cancelado', yaTieneEfectivo: false }], folios: ['CAH-PR-000007'] }))).toBe('no_autorizado');
    expect(motivo(revisarCheque({ ...cheque, quien: 'u-aut' }))).toBe('entrega_quien_autorizo');
  });
  it('⛔ la cuenta es de la empresa y el cheque dice su número', () => {
    expect(motivo(revisarCheque({ ...cheque, cuentaId: 'otra' }))).toBe('cuenta_no_es_de_la_empresa');
    expect(motivo(revisarCheque({ ...cheque, referencia: ' 1 ' }))).toBe('sin_numero_de_cheque');
    expect(motivo(revisarCheque({ ...cheque, referencia: 'x'.repeat(41) }))).toBe('referencia_larga');
  });
  it('⛔ no se cobra otro cheque con efectivo de otro día en la caja', () => {
    const caja = { saldoMinor: 150000n, ultimoMovimientoEl: new Date('2026-12-26T20:00:00.000Z'), ultimoArqueoEl: null };
    const r = revisarCheque({ ...cheque, caja });
    expect(motivo(r)).toBe('caja_sin_cerrar');
    expect((r as { razon: string }).razon).toBe('La caja tiene efectivo desde el sábado 26 de diciembre: regrésalo al banco y arquéala antes de cobrar otro cheque.');
  });
  it('⛔ ni con la caja en cero si no se arqueó después de su último movimiento', () => {
    const mov = new Date('2026-12-26T20:00:00.000Z');
    expect(motivo(revisarCheque({ ...cheque, caja: { saldoMinor: 0n, ultimoMovimientoEl: mov, ultimoArqueoEl: null } }))).toBe('caja_sin_arqueo');
    expect(motivo(revisarCheque({ ...cheque, caja: { saldoMinor: 0n, ultimoMovimientoEl: mov, ultimoArqueoEl: new Date('2026-12-26T19:00:00.000Z') } }))).toBe('caja_sin_arqueo');
    expect(revisarCheque({ ...cheque, caja: { saldoMinor: 0n, ultimoMovimientoEl: mov, ultimoArqueoEl: new Date('2026-12-26T21:00:00.000Z') } }).ok).toBe(true);
  });
  it('el mismo día sí se cobra otro cheque aunque la caja tenga efectivo (se cierra al final del día)', () => {
    const caja = { saldoMinor: 150000n, ultimoMovimientoEl: new Date('2026-12-28T15:00:00.000Z'), ultimoArqueoEl: null };
    expect(loQueLeFaltaALaCaja(caja, AHORA)).toBeNull();
    // 23:30 del 27 en México ya es 28 en UTC: el día se cuenta en México.
    const anoche = { saldoMinor: 150000n, ultimoMovimientoEl: new Date('2026-12-28T05:30:00.000Z'), ultimoArqueoEl: null };
    expect(loQueLeFaltaALaCaja(anoche, AHORA)?.motivo).toBe('caja_sin_cerrar');
  });
});

describe('[CAH.1.4e] devolver lo que sobró y arquear', () => {
  const dev = {
    folios: ['CAH-PR-000009'], conEfectivo: [{ folio: 'CAH-PR-000009', principalMinor: 100000n }, { folio: 'CAH-PR-000007', principalMinor: 400000n }],
    piezas: { '500': 2 }, valores: V, piezasEnLaCaja: { '500': 3 }, cuentaId: 'cta-1', cuentasDeLaEmpresa: ['cta-1'], referencia: 'ficha 77',
  };
  it('regresa al banco lo contado, con la ficha, y dice de qué préstamos es', () => {
    expect(revisarDevolucion(dev)).toEqual({ ok: true, referencia: 'FICHA 77', piezas: { '500': 2 }, totalMinor: 100000n, folios: ['CAH-PR-000009'] });
  });
  it('⛔ lo que regresa es exactamente lo de esos préstamos, que tienen su efectivo en la caja', () => {
    expect(motivo(revisarDevolucion({ ...dev, folios: [] }))).toBe('sin_prestamos');
    expect(motivo(revisarDevolucion({ ...dev, folios: ['CAH-PR-000009', 'CAH-PR-000009'] }))).toBe('prestamo_repetido');
    expect(motivo(revisarDevolucion({ ...dev, folios: ['CAH-PR-000001'] }))).toBe('sin_efectivo_en_la_caja');
    expect(motivo(revisarDevolucion({ ...dev, folios: ['CAH-PR-000007'] }))).toBe('conteo_no_cuadra');
  });
  it('⛔ nada, más de lo que hay, sin cuenta de la empresa o sin ficha', () => {
    expect(motivo(revisarDevolucion({ ...dev, piezas: { '500': 0 } }))).toBe('nada_que_devolver');
    expect(motivo(revisarDevolucion({ ...dev, piezas: { '500': 4 } }))).toBe('faltan_piezas_en_la_caja');
    expect(motivo(revisarDevolucion({ ...dev, cuentaId: null }))).toBe('cuenta_no_es_de_la_empresa');
    expect(motivo(revisarDevolucion({ ...dev, referencia: '' }))).toBe('sin_ficha');
  });
  it('el arqueo lo atestigua otra persona con la llave; una caja vacía se arquea en cero', () => {
    expect(revisarArqueo({ quien: 'u-tes', piezas: {}, valores: V, testigo: TESTIGO })).toEqual({ ok: true, piezas: {} });
    expect(revisarArqueo({ quien: 'u-tes', piezas: { '500': 0, '100': 2 }, valores: V, testigo: TESTIGO })).toEqual({ ok: true, piezas: { '100': 2 } });
    expect(motivo(revisarArqueo({ quien: 'u-tes', piezas: {}, valores: V, testigo: { id: 'u-tes', tieneLlave: true } }))).toBe('testigo_es_quien_entrega');
    expect(motivo(revisarArqueo({ quien: 'u-tes', piezas: {}, valores: V, testigo: { id: 'u-sp', tieneLlave: false } }))).toBe('testigo_sin_llave');
    expect(motivo(revisarArqueo({ quien: 'u-tes', piezas: { '7': 1 }, valores: V, testigo: TESTIGO }))).toBe('piezas_invalidas');
  });
  it('el monto de las piezas, en centavos', () => {
    expect(montoDePiezas({ '1000': 2, '0.5': 3, '20m': 1 }, V)).toBe(200000n + 150n + 2000n);
  });
});
