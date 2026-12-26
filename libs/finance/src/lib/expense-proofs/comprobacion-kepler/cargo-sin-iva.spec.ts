import { cierreDelVale, gastoDelVale, gastoGuardado } from '../solicitud-kepler/cancelacion-con-gasto';
import { decidirCancelacionGasto, type EntradaCancelacionGasto } from './gasto-kepler.cancelacion';
import { cargoSinIva, movimientoDelAcreedor, type EscrituraGastoKepler } from './kepler-gasto-sink.adapter';

/**
 * `[PGP.265]` D8 — El gasto suma su cargo sin IVA al acreedor, el vale guarda cuánto, y cancelar resta justo eso.
 * Lo esperado sale de lo medido (anexo de cancelación de gasto §3, punto 10): `kdxe.c11 − c13`, en `c10 + mes`.
 */
const plan = (total: number, iva: number, mes = 12) => ({
  total, iva, acumulados: { mes, periodo: '2612', kdc126: [], kdcn26: [], kdxg: { acreedor: 'GG006', cargo: total, fecha: '2026-12-22' } },
}) as unknown as EscrituraGastoKepler['plan'];

describe('[PGP.265] D8 · lo que el escritor suma', () => {
  it.each([[1160, 160, 1000], [845.07, 116.56, 728.51], [500, 0, 500], [0.3, 0.1, 0.2]])('total %d con IVA %d → %d sin IVA, al centavo', (t, i, esperado) => {
    expect(cargoSinIva(plan(t, i))).toBe(esperado);
  });

  it('diciembre va en c58 (cargo) y c22 (sin IVA); enero, en c47 y c11', () => {
    expect(movimientoDelAcreedor({ sucursal: '00', plan: plan(1160, 160) })).toEqual({
      sucursal: '00', acreedor: 'GG006', columna: 'c58', importe: 1160, fecha: '2026-12-22', fechas: ['c4', 'c6'], ademas: { columna: 'c22', importe: 1000 },
    });
    expect(movimientoDelAcreedor({ sucursal: '00', plan: plan(1160, 160, 1) })).toMatchObject({ columna: 'c47', ademas: { columna: 'c11' } });
  });
});

const VALE = {
  sucursal: '00', folio_solicitud: '11537', created_by: 'Dueña del vale', kepler_expense_folio: '10428', kepler_expense_policy: 'kdc22612/D/33478',
  kepler_expense_date: '2026-12-22', kepler_request_mark: 'SUITE-ABC',
};
const gastoDe = (extra: Record<string, unknown>) => {
  const r = gastoDelVale({ ...VALE, ...extra });
  if (!r.ok) throw new Error(r.motivo);
  return r.gasto;
};

describe('[PGP.265] D8 · del vale a la petición', () => {
  it('lo que guarda el vale (pg lo da como texto) llega como número', () => {
    expect(gastoDe({ kepler_expense_net_amount: '1000.00' }).sin_iva).toBe(1000);
  });
  it('⛔ un gasto de antes de D8 no lo lleva: no se resta lo que no se sumó', () => {
    expect(gastoDe({ kepler_expense_net_amount: null })).not.toHaveProperty('sin_iva');
    expect(gastoDe({})).not.toHaveProperty('sin_iva');
  });
  it('un reintento lee el mismo de la petición guardada', () => {
    const ida = (g: unknown) => gastoGuardado(JSON.parse(JSON.stringify({ gasto: g })));
    expect(ida(gastoDe({ kepler_expense_net_amount: '1000.00' }))?.sin_iva).toBe(1000);
    expect(ida(gastoDe({}))).not.toHaveProperty('sin_iva');
  });
  it('al cerrar, el vale lo suelta junto con la póliza', () => {
    expect(cierreDelVale(gastoDe({ kepler_expense_net_amount: '1000.00' }), 'Q', 'm', 'r')).toMatchObject({ kepler_expense_policy: null, kepler_expense_net_amount: null });
  });
});

const entrada = (sinIva?: number | null): EntradaCancelacionGasto => ({
  sucursal: '00', hoy: '2026-12-23', autoriza: 'u-tesoreria', coincidencias: 1,
  vale: { folio: '0010428', solicitud: '0011537', tablaPoliza: 'kdc22612', poliza: 33478, marca: 'SUITE-ABC', dueno: 'u-dueno' },
  gasto: {
    folio: '0010428', estado: 'N', capturista: 'SUITE', origen: 'A-15-1', solicitud: '0011537', acreedor: 'ACR01',
    total: '1160.0000', saldo: '1160.0000', fecha: '2026-12-22', renglones: 1,
  },
  cargos: [{ c11: '1160.00', c13: '160.00', c17: '1160.00', c20: '1160.00' }], aplicaciones: 0, pagosEnLaSuite: [],
  poliza: [
    { c2: '2026-12-22', c3: '201', c4: 'A', c5: '1160.00' }, { c2: '2026-12-22', c3: '122-001', c4: 'C', c5: '160.00' },
    { c2: '2026-12-22', c3: '602-008', c4: 'C', c5: '1000.00', c13: '1-02', c20: '240', c21: '2-15' },
  ],
  solicitud: { folio: '0011537', estado: 'F', total: '1160.0000', saldo: '0.0000', marca: 'SUITE-ABC' }, otrosGastosVivos: [], filasAcreedor: 1,
  ...(sinIva === undefined ? {} : { sinIva }),
});

describe('[PGP.265] D8 · la regla compara el vale contra la cuenta por pagar viva', () => {
  it('coincide, o el gasto es de antes de D8 → se cancela', () => {
    for (const x of [1000, null, undefined]) expect(decidirCancelacionGasto(entrada(x))).toEqual({ ok: true });
  });
  it.each([999.99, 1160, 0, Number.NaN])('⛔ el vale dice %d y Kepler 1000 → no se cancela a ciegas', (x) => {
    expect(decidirCancelacionGasto(entrada(x))).toMatchObject({ ok: false, motivo: expect.stringMatching(/sin IVA.*a ciegas/) });
  });
});
