import {
  VIGENCIA_DE_AUTORIZACION_DIAS, disponibleDelFondo, hoyMxDe, inicioDelCiclo, inicioDelDiaMx, revisarAutorizacion,
} from './autorizacion-de-prestamo';

/** `[CAH.1.4a]` Autorizar: quién, cuánto hay y hasta cuándo vale. Cifras sacadas a mano. */
const AHORA = new Date('2027-02-03T18:00:00Z');
const prestamo = (x: Partial<Parameters<typeof revisarAutorizacion>[0]> = {}) =>
  ({ folio: 'PCA-2027-0001', estado: 'por_autorizar', pedidoPor: 'tesoreria', importeMinor: 500_000n, primerAbono: '2027-02-13', ...x });
const autorizar = (p = prestamo(), disponibleMinor = 1_000_000n, quien = 'finanzas') =>
  revisarAutorizacion(p, { quien, ahora: AHORA, disponibleMinor });

describe('disponibleDelFondo', () => {
  it('lo ahorrado, más lo abonado, menos lo prestado', () => {
    expect(disponibleDelFondo({ ahorradoMinor: 2_000_000n, abonadoMinor: 52_000n, prestadoMinor: 500_000n })).toBe(1_552_000n);
  });
  it('si se prestó más de lo que hay, lo dice negativo: no lo esconde en cero', () => {
    expect(disponibleDelFondo({ ahorradoMinor: 100n, abonadoMinor: 0n, prestadoMinor: 500n })).toBe(-400n);
  });
});

describe('revisarAutorizacion', () => {
  it('autoriza y vence a los siete días', () => {
    const r = autorizar();
    if (!r.ok) throw new Error(r.razon);
    expect(VIGENCIA_DE_AUTORIZACION_DIAS).toBe(7);
    expect(r.venceEl.toISOString()).toBe('2027-02-10T18:00:00.000Z');
  });

  it('se puede autorizar exactamente lo que hay, y un centavo más no', () => {
    expect(autorizar(prestamo(), 500_000n).ok).toBe(true);
    const r = autorizar(prestamo(), 499_999n);
    expect(r).toMatchObject({ ok: false, motivo: 'pasa_del_fondo' });
    if (!r.ok) expect(r.razon).toBe('En el fondo hay $4,999.99, y el préstamo es de $5,000.00.');
  });

  it('con el fondo en cero o negativo dice que no hay dinero', () => {
    const r = autorizar(prestamo(), -10n);
    if (r.ok) throw new Error('no debía autorizar');
    expect(r.razon).toBe('En el fondo no hay dinero disponible, y el préstamo es de $5,000.00.');
  });

  it('⛔ quien pidió no autoriza', () => {
    expect(autorizar(prestamo(), 1_000_000n, 'tesoreria')).toMatchObject({ ok: false, motivo: 'autoriza_quien_pidio' });
  });

  it.each(['autorizado', 'entregado', 'cancelado', 'vencido', 'saldado'])('⛔ un préstamo «%s» ya no se autoriza', (estado) => {
    expect(autorizar(prestamo({ estado }))).toMatchObject({ ok: false, motivo: 'no_por_autorizar' });
  });

  it('el estado se revisa antes que el dinero: lo ya autorizado no dice «no alcanza»', () => {
    expect(autorizar(prestamo({ estado: 'autorizado' }), 0n)).toMatchObject({ motivo: 'no_por_autorizar' });
  });
});

describe('el calendario manda sobre la autorización', () => {
  it('si el primer abono ya pasó, no se autoriza, aunque haya dinero', () => {
    const r = autorizar(prestamo({ primerAbono: '2027-01-30' }));
    expect(r).toMatchObject({ ok: false, motivo: 'primer_abono_paso' });
  });
  it('el primer abono HOY tampoco: la nómina ya descuenta', () => {
    // 2027-02-03 18:00 UTC = 12:00 en México.
    expect(autorizar(prestamo({ primerAbono: '2027-02-03' }))).toMatchObject({ ok: false, motivo: 'primer_abono_paso' });
  });
  it('si el primer abono llega antes de los siete días, vence ese día a las 00:00 de México', () => {
    const r = autorizar(prestamo({ primerAbono: '2027-02-06' }));
    if (!r.ok) throw new Error(r.razon);
    expect(r.venceEl.toISOString()).toBe('2027-02-06T06:00:00.000Z');
  });
  it('el quién va antes que el calendario: quien pidió no autoriza ni con el abono pasado', () => {
    expect(autorizar(prestamo({ primerAbono: '2027-01-30' }), 1_000_000n, 'tesoreria')).toMatchObject({ motivo: 'autoriza_quien_pidio' });
  });
});

describe('el día de México', () => {
  it('a las 23:30 de México todavía es el mismo día aunque en UTC ya sea mañana', () => {
    expect(hoyMxDe(new Date('2027-02-04T05:30:00Z'))).toBe('2027-02-03');
    expect(hoyMxDe(new Date('2027-02-04T06:00:00Z'))).toBe('2027-02-04');
  });
  it('el día empieza a las 06:00 UTC', () => {
    expect(inicioDelDiaMx('2027-02-13').toISOString()).toBe('2027-02-13T06:00:00.000Z');
  });
});

describe('inicioDelCiclo', () => {
  const c = (d: string) => ({ lastDeductionOn: d });
  it('es el sábado siguiente al cierre anterior', () => {
    expect(inicioDelCiclo([c('2027-12-04'), c('2026-12-05'), c('2025-12-06')], c('2027-12-04'))).toBe('2026-12-12');
  });
  it('sin ciclo anterior, null: cuenta desde que la Suite registra', () => {
    expect(inicioDelCiclo([c('2027-12-04')], c('2027-12-04'))).toBeNull();
  });
  it('no toma un ciclo posterior como anterior', () => {
    expect(inicioDelCiclo([c('2028-12-02'), c('2027-12-04')], c('2027-12-04'))).toBeNull();
  });
});
