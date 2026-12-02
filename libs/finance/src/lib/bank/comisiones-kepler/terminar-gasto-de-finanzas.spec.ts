import { gastoDeFinanzasDelDia, pagosQueFaltan, type CargoParaPagar, type GastoDeFinanzas } from './terminar-gasto-de-finanzas';

/**
 * `[CB.62.11]` Terminar el gasto que Finanzas dejó a medias.
 *
 * ⛔ Cada candado tiene acá su **prueba negativa**: se rompe a propósito y se verifica el rojo. Un
 * candado sin eso es una intención, y esta pieza decide si se escribe o no en el Kepler vivo.
 *
 * El caso verde está calcado de uno real medido en prod el 2026-12-01: un gasto de tres comisiones
 * con su IVA, con la CxP entera abierta.
 */

const gasto = (o: Partial<GastoDeFinanzas> = {}): GastoDeFinanzas => ({
  sucursal: '08', folio: '0000443', fecha: '2026-11-16', acreedor: 'GB004',
  renglones: [{ numero: 1, importe: 250.85 }, { numero: 2, importe: 62.52 }, { numero: 3, importe: 18.01 }],
  iva: 53.02, cargo: 384.40, saldo: 384.40, ...o,
});

const c = (id: string, tipo: 'comision' | 'iva', importe: number, o: Partial<CargoParaPagar> = {}): CargoParaPagar =>
  ({ id, tipo, importe, fecha: '2026-11-16', cuenta: '4885', kepler_pago: null, kepler_gasto: 'gasto 0000443', ...o });

const CARGOS: CargoParaPagar[] = [
  c('a', 'comision', 250.85), c('b', 'comision', 62.52), c('c', 'comision', 18.01), c('d', 'iva', 53.02),
];

describe('[CB.62.11] pagosQueFaltan — el caso que sí se escribe', () => {
  it('⭐ un gasto entero de Finanzas: un pago por cargo, idéntico al banco, y la suma cierra la CxP', () => {
    const r = pagosQueFaltan(gasto(), CARGOS, 'BBVA');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pagos).toHaveLength(4);
    expect(r.total).toBeCloseTo(384.40, 2);
    expect(r.pagos.map((p) => p.referencia)).toEqual(['COMISIONES', 'COMISIONES', 'COMISIONES', 'IVA']);
    // Cada pago es el cargo del banco al centavo (CB.62.2, firmado por Edgar el 2026-11-10).
    expect(r.pagos.map((p) => p.importe).sort((x, y) => x - y)).toEqual([18.01, 53.02, 62.52, 250.85]);
    expect(new Set(r.pagos.map((p) => p.cargoId)).size).toBe(4);
    expect(r.pagos.every((p) => p.cuenta === '4885' && p.banco === 'BBVA')).toBe(true);
  });

  it('los cargos que YA tienen pago no se vuelven a pagar, y el saldo refleja sólo lo que falta', () => {
    // Finanzas pagó la de $250.85 a mano; queda el resto, y la CxP quedó en 133.55.
    const cargos = CARGOS.map((x) => (x.id === 'a' ? { ...x, kepler_pago: '0000700' } : x));
    const r = pagosQueFaltan(gasto({ renglones: [{ numero: 2, importe: 62.52 }, { numero: 3, importe: 18.01 }], cargo: 133.55, saldo: 133.55 }), cargos, 'BBVA');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pagos.map((p) => p.cargoId)).toEqual(['b', 'c', 'd']);
    expect(r.total).toBeCloseTo(133.55, 2);
  });
});

describe('[CB.62.11] las pruebas negativas — cada candado, roto a propósito', () => {
  it('⛔ un renglón SIN cargo que lo iguale frena el gasto entero: son los 14 de 42 que no sabemos explicar', () => {
    // El r1 de $250.85 no tiene cargo: es exactamente la forma de los 14 medidos el 2026-12-01.
    const r = pagosQueFaltan(gasto(), CARGOS.filter((x) => x.id !== 'a'), 'BBVA');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivos.join(' · ')).toContain('El renglón 1 del gasto 0000443 ($250.85) no tiene un cargo del banco');
    expect(r.motivos.join(' · ')).toContain('no se adivina');
  });

  it('⛔ y al revés: un cargo que no es ningún renglón del gasto también frena', () => {
    const r = pagosQueFaltan(gasto(), [...CARGOS, c('e', 'comision', 99.99)], 'BBVA');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivos.join(' · ')).toContain('El cargo e ($99.99) no es ningún renglón del gasto 0000443');
  });

  it('⛔ dos renglones del mismo importe exigen DOS cargos, no uno usado dos veces', () => {
    const g = gasto({ renglones: [{ numero: 1, importe: 62.52 }, { numero: 2, importe: 62.52 }], iva: 20.01, cargo: 145.05, saldo: 145.05 });
    const r = pagosQueFaltan(g, [c('b', 'comision', 62.52), c('d', 'iva', 20.01)], 'BBVA');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivos.join(' · ')).toContain('El renglón 2 del gasto 0000443 ($62.52) no tiene un cargo');
  });

  it('⛔ un gasto con pagos a medias no se completa: no sabemos QUÉ renglón se pagó', () => {
    const r = pagosQueFaltan(gasto({ saldo: 300.00 }), CARGOS, 'BBVA');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivos.join(' · ')).toContain('ya tiene pagos: cargo $384.40 y saldo $300.00');
  });

  it('⛔ una CxP ya cerrada no se vuelve a pagar', () => {
    const r = pagosQueFaltan(gasto({ saldo: 0 }), CARGOS, 'BBVA');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivos.join(' · ')).toContain('su CxP está cerrada');
  });

  it('⛔ si el IVA del gasto no es el de los cargos, no se escribe', () => {
    const r = pagosQueFaltan(gasto({ iva: 60.00 }), CARGOS, 'BBVA');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivos.join(' · ')).toContain('El IVA no coincide');
  });

  it('⛔⛔ y el control final: si los pagos no CIERRAN la CxP exactamente, no se escribe ninguno', () => {
    // Todo cuadra renglón por renglón, pero la CxP trae un peso de más: dejaría la cuenta viva.
    const r = pagosQueFaltan(gasto({ cargo: 385.40, saldo: 385.40 }), CARGOS, 'BBVA');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivos.join(' · ')).toContain('no cerraría la CxP');
  });

  it('⛔ un cargo que pertenece a OTRO gasto no se paga contra éste', () => {
    const cargos = CARGOS.map((x) => (x.id === 'c' ? { ...x, kepler_gasto: 'gasto 0000999' } : x));
    const r = pagosQueFaltan(gasto(), cargos, 'BBVA');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivos.join(' · ')).toContain('es renglón del gasto gasto 0000999, no del 0000443');
  });

  it('⛔ sin cuenta de tesorería o sin importe, el cargo no hace pago', () => {
    const sinCuenta = pagosQueFaltan(gasto(), CARGOS.map((x) => (x.id === 'a' ? { ...x, cuenta: '  ' } : x)), 'BBVA');
    expect(sinCuenta.ok).toBe(false);
    const sinImporte = pagosQueFaltan(gasto(), CARGOS.map((x) => (x.id === 'a' ? { ...x, importe: 0 } : x)), 'BBVA');
    expect(sinImporte.ok).toBe(false);
  });

  it('⛔ si ya no falta ningún pago, lo dice en vez de escribir cero pagos', () => {
    const r = pagosQueFaltan(gasto(), CARGOS.map((x) => ({ ...x, kepler_pago: '0000700' })), 'BBVA');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivos.join(' · ')).toContain('no falta nada que escribir');
  });

  it('⛔ un gasto sin renglones en el ODS no se paga a ciegas', () => {
    const r = pagosQueFaltan(gasto({ renglones: [] }), CARGOS, 'BBVA');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.motivos.join(' · ')).toContain('no trae renglones de comisión en el ODS');
  });
});

/**
 * `[CB.62.11b]` **De qué gasto de Finanzas es el día.**
 *
 * ⭐ La correspondencia no se adivina: la propuesta ya publica, en cada cargo, de qué gasto es renglón. Y se
 * midió que el gasto de Finanzas y nuestro día de venta son la MISMA cosa (25 de 25 cierran la CxP al centavo).
 */
const cg = (tipo: 'comision' | 'iva', kepler_gasto: string | null): Pick<CargoParaPagar, 'tipo' | 'kepler_gasto'> =>
  ({ tipo, kepler_gasto });

describe('[CB.62.11b] gastoDeFinanzasDelDia', () => {
  it('⭐ un día cuyas comisiones son renglones de un gasto devuelve su folio', () => {
    const r = gastoDeFinanzasDelDia([cg('comision', 'gasto 0000434'), cg('comision', 'gasto 0000434'), cg('iva', null)]);
    expect(r).toEqual({ folio: '0000434' });
  });

  it('el IVA no decide: aunque no nombre gasto, el día sigue siendo del gasto de sus comisiones', () => {
    expect(gastoDeFinanzasDelDia([cg('comision', 'gasto 0000434'), cg('iva', null)])).toEqual({ folio: '0000434' });
  });

  it('⛔ dos gastos distintos sobre el mismo día: no se escribe', () => {
    const r = gastoDeFinanzasDelDia([cg('comision', 'gasto 0000434'), cg('comision', 'gasto 0000435')]);
    expect(r).toEqual({ motivo: expect.stringContaining('2 gastos distintos') });
  });

  it('⛔ ningún cargo es renglón de un gasto: no hay nada que terminar', () => {
    expect(gastoDeFinanzasDelDia([cg('comision', null), cg('iva', null)]))
      .toEqual({ motivo: 'Ningún cargo del día es renglón de un gasto de Finanzas' });
  });

  it('⛔⛔ el gasto que escribió la SUITE no es de Finanzas: ésa es la otra ruta y no se mezcla', () => {
    const r = gastoDeFinanzasDelDia([cg('comision', 'gasto 0000116')], '0000116');
    expect(r).toEqual({ motivo: expect.stringContaining('lo escribió la Suite') });
  });

  it('⛔ un folio que no se entiende no se adivina', () => {
    expect(gastoDeFinanzasDelDia([cg('comision', 'gasto SIN-FOLIO')]))
      .toEqual({ motivo: expect.stringContaining('No se entiende el folio') });
  });
});
