import {
  dejarDeOfrecer, esSabado, fijarCierre, fijarTasa, fijarTope, loQueFaltaParaPrestar, tasaDelPlazoEnPpm, vigenteEl,
  type TasaRegistrada, type TopeRegistrado,
} from './reglas-del-prestamo';

/**
 * `[CAH.1.4r]` C1 — fijar tasas y tope. Las cifras salen del formato (0.4 % y 0.8 % por semana;
 * 10, 15, 20 y 25 semanas) y del tope que dio Edgar el 2026-12-26 (monto fijo). Son datos de prueba.
 */
const HOY = '2026-12-29';
const tasa = (x: Partial<TasaRegistrada> = {}): TasaRegistrada => ({
  id: 't1', condicion: 'socio', weeks: 10, ratePct: '0.4000', rateBasis: 'semanal', validFrom: '2026-12-29', validTo: null, ...x,
});
const tope = (x: Partial<TopeRegistrado> = {}): TopeRegistrado => ({
  id: 'l1', maxAmountMinor: 1_000_000n, validFrom: '2026-12-29', validTo: null, ...x,
});
const pedido = (x: Partial<Parameters<typeof fijarTasa>[1]> = {}) => ({
  condicion: 'socio', weeks: 10, ratePct: '0.4', rateBasis: 'semanal', desde: HOY, authority: 'Dirección', ...x,
});

describe('tasaDelPlazoEnPpm', () => {
  it('0.4 % por semana a 10 semanas es 4 % del plazo', () => {
    expect(tasaDelPlazoEnPpm('0.4', 'semanal', 10)).toBe(40_000n);
  });
  it('del plazo no se multiplica', () => {
    expect(tasaDelPlazoEnPpm('6', 'del_plazo', 15)).toBe(60_000n);
  });
  it('anual y basura no se convierten', () => {
    expect(tasaDelPlazoEnPpm('12', 'anual', 10)).toBeNull();
    expect(tasaDelPlazoEnPpm('cuatro', 'semanal', 10)).toBeNull();
  });
});

describe('fijarTasa', () => {
  it('la primera tasa de un plazo entra sin cerrar nada', () => {
    const r = fijarTasa([], pedido(), HOY);
    expect(r).toEqual({
      ok: true,
      valor: { cierre: null, alta: { condicion: 'socio', weeks: 10, ratePct: '0.4', rateBasis: 'semanal', validFrom: HOY, authority: 'Dirección', decisionRef: null } },
    });
  });
  it('cambiarla cierra la vigente el día antes', () => {
    const r = fijarTasa([tasa()], pedido({ ratePct: '0.5', desde: '2027-02-01' }), HOY);
    expect(r.ok && r.valor.cierre).toEqual({ id: 't1', validTo: '2027-01-31' });
  });
  it('socio y no socio del mismo plazo son reglas distintas', () => {
    const r = fijarTasa([tasa()], pedido({ condicion: 'no_socio', ratePct: '0.8' }), HOY);
    expect(r.ok && r.valor.cierre).toBeNull();
  });
  it('nunca hacia atrás', () => {
    expect(fijarTasa([], pedido({ desde: '2026-12-28' }), HOY)).toMatchObject({ ok: false, motivo: 'fecha_pasada' });
  });
  it('el mismo día que empieza la vigente no se puede relevar', () => {
    expect(fijarTasa([tasa()], pedido({ ratePct: '0.5', desde: HOY }), HOY)).toMatchObject({ ok: false, motivo: 'fecha_no_posterior' });
  });
  it('una tasa igual a la que rige no es un cambio, aunque se escriba en otra base', () => {
    expect(fijarTasa([tasa()], pedido({ ratePct: '4', rateBasis: 'del_plazo', desde: '2027-02-01' }), HOY))
      .toMatchObject({ ok: false, motivo: 'sin_cambio' });
  });
  it('rechaza un plazo fuera de rango, una base rara y la tasa que pasa de 100 %', () => {
    expect(fijarTasa([], pedido({ weeks: 0 }), HOY)).toMatchObject({ motivo: 'plazo_invalido' });
    expect(fijarTasa([], pedido({ weeks: 53 }), HOY)).toMatchObject({ motivo: 'plazo_invalido' });
    expect(fijarTasa([], pedido({ weeks: 10.5 }), HOY)).toMatchObject({ motivo: 'plazo_invalido' });
    expect(fijarTasa([], pedido({ rateBasis: 'anual' }), HOY)).toMatchObject({ motivo: 'tasa_invalida' });
    expect(fijarTasa([], pedido({ ratePct: '10', weeks: 10 }), HOY)).toMatchObject({ motivo: 'tasa_invalida' });
    expect(fijarTasa([], pedido({ ratePct: '0.12345' }), HOY)).toMatchObject({ motivo: 'tasa_invalida' });
  });
  it('sin quién la dictó, no entra', () => {
    expect(fijarTasa([], pedido({ authority: '  ' }), HOY)).toMatchObject({ motivo: 'autoridad_vacia' });
  });
  it('no pisa una tasa programada para después', () => {
    const programada = tasa({ id: 't2', validFrom: '2027-03-01' });
    expect(fijarTasa([tasa({ validTo: '2027-02-28' }), programada], pedido({ ratePct: '0.5', desde: '2027-02-01' }), HOY))
      .toMatchObject({ ok: false, motivo: 'fecha_no_posterior' });
  });
  it('vuelve a ofrecer un plazo que se había cerrado, sin cerrar nada', () => {
    const r = fijarTasa([tasa({ validTo: '2027-01-31' })], pedido({ desde: '2027-03-01' }), HOY);
    expect(r.ok && r.valor.cierre).toBeNull();
  });
});

describe('dejarDeOfrecer', () => {
  it('cierra la tasa el día antes', () => {
    expect(dejarDeOfrecer([tasa()], { condicion: 'socio', weeks: 10, desde: '2027-02-01' }, HOY))
      .toEqual({ ok: true, valor: { id: 't1', validTo: '2027-01-31' } });
  });
  it('no cierra lo que no existe ni lo que todavía no empieza', () => {
    expect(dejarDeOfrecer([], { condicion: 'socio', weeks: 10, desde: '2027-02-01' }, HOY)).toMatchObject({ motivo: 'sin_tasa_vigente' });
    expect(dejarDeOfrecer([tasa()], { condicion: 'socio', weeks: 10, desde: HOY }, HOY)).toMatchObject({ motivo: 'no_ha_empezado' });
  });
  it('nunca hacia atrás', () => {
    expect(dejarDeOfrecer([tasa({ validFrom: '2026-01-01' })], { condicion: 'socio', weeks: 10, desde: '2026-12-01' }, HOY))
      .toMatchObject({ motivo: 'fecha_pasada' });
  });
});

describe('fijarTope', () => {
  it('el primero entra sin cerrar nada', () => {
    const r = fijarTope([], { maxAmountMinor: 1_000_000n, desde: HOY, authority: 'Dirección' }, HOY);
    expect(r).toEqual({ ok: true, valor: { cierre: null, alta: { maxAmountMinor: 1_000_000n, validFrom: HOY, authority: 'Dirección', decisionRef: null } } });
  });
  it('cambiarlo cierra el vigente el día antes', () => {
    const r = fijarTope([tope()], { maxAmountMinor: 1_500_000n, desde: '2027-02-01', authority: 'Dirección' }, HOY);
    expect(r.ok && r.valor.cierre).toEqual({ id: 'l1', validTo: '2027-01-31' });
  });
  it('rechaza cero, el mismo tope, sin autoridad y hacia atrás', () => {
    expect(fijarTope([], { maxAmountMinor: 0n, desde: HOY, authority: 'D' }, HOY)).toMatchObject({ motivo: 'tope_invalido' });
    expect(fijarTope([tope()], { maxAmountMinor: 1_000_000n, desde: '2027-02-01', authority: 'D' }, HOY)).toMatchObject({ motivo: 'sin_cambio' });
    expect(fijarTope([], { maxAmountMinor: 1n, desde: HOY, authority: '' }, HOY)).toMatchObject({ motivo: 'autoridad_vacia' });
    expect(fijarTope([], { maxAmountMinor: 1n, desde: '2026-01-01', authority: 'D' }, HOY)).toMatchObject({ motivo: 'fecha_pasada' });
  });
});

describe('loQueFaltaParaPrestar', () => {
  it('sin tope ni tasa de socio, falta todo', () => {
    expect(loQueFaltaParaPrestar([], [], HOY)).toEqual(['el tope por persona', 'al menos una tasa para socios']);
  });
  it('una tasa sólo de no socio no alcanza', () => {
    expect(loQueFaltaParaPrestar([tasa({ condicion: 'no_socio' })], [tope()], HOY)).toEqual(['al menos una tasa para socios']);
  });
  it('lo programado para después no cuenta hoy', () => {
    expect(loQueFaltaParaPrestar([tasa({ validFrom: '2027-01-05' })], [tope({ validFrom: '2027-01-05' })], HOY)).toHaveLength(2);
  });
  it('con tope y tasa de socio vigentes, no falta nada', () => {
    expect(loQueFaltaParaPrestar([tasa()], [tope()], HOY)).toEqual([]);
  });
  it('vigenteEl respeta el último día', () => {
    expect(vigenteEl('2027-01-31', [tope({ validTo: '2027-01-31' })])?.id).toBe('l1');
    expect(vigenteEl('2027-02-01', [tope({ validTo: '2027-01-31' })])).toBeNull();
  });
});

describe('[CAH.1.4p] el cierre del ciclo', () => {
  // 2027-12-11 es sábado (2027-01-02 lo es, más 49 semanas). HOY = 2026-12-29.
  const cierre = (x: Partial<{ id: string; year: number; lastDeductionOn: string; enUso: boolean }> = {}) => ({
    id: 'c27', year: 2027, lastDeductionOn: '2027-12-11', enUso: false, ...x,
  });
  const fijar = (x: Record<string, unknown> = {}, cierres = [] as ReturnType<typeof cierre>[]) =>
    fijarCierre(cierres, { year: 2027, ultimoSabado: '2027-12-11', authority: 'Finanzas', ...x }, HOY);
  const motivo = (r: ReturnType<typeof fijar>) => (r.ok ? 'ok' : r.motivo);

  it('se fija un sábado del mismo año, de hoy en adelante, con quién lo dictó', () => {
    const r = fijar({ decisionRef: ' Acta 3 ' });
    expect(r).toEqual({ ok: true, valor: { corrige: null, year: 2027, lastDeductionOn: '2027-12-11', authority: 'Finanzas', decisionRef: 'Acta 3' } });
  });

  it.each([
    ['no es sábado', { ultimoSabado: '2027-12-10' }, 'no_es_sabado'],
    ['es de otro año', { year: 2028 }, 'anio_invalido'],
    ['año que no es año', { year: 'dos mil' }, 'anio_invalido'],
    ['fecha que no es fecha', { ultimoSabado: '11/12/2027' }, 'fecha_invalida'],
    ['ya pasó', { year: 2026, ultimoSabado: '2026-12-12' }, 'fecha_pasada'],
    ['sin quién lo dictó', { authority: '  ' }, 'autoridad_vacia'],
  ] as const)('%s', (_n, x, esperado) => {
    expect(motivo(fijar(x))).toBe(esperado);
  });

  it('se corrige mientras ningún préstamo lo use, y después ya no', () => {
    const r = fijar({ ultimoSabado: '2027-12-04' }, [cierre()]);
    expect(r.ok && r.valor.corrige).toBe('c27');
    expect(motivo(fijar({ ultimoSabado: '2027-12-04' }, [cierre({ enUso: true })]))).toBe('cierre_en_uso');
    expect(motivo(fijar({}, [cierre()]))).toBe('sin_cambio');
  });

  it('sin cierre que no haya pasado, falta para prestar; sin pasar la lista, no se mira', () => {
    expect(loQueFaltaParaPrestar([], [], HOY, [])).toContain('el cierre del ciclo');
    expect(loQueFaltaParaPrestar([], [], HOY, [cierre({ year: 2026, lastDeductionOn: '2026-12-12' })])).toContain('el cierre del ciclo');
    expect(loQueFaltaParaPrestar([], [], HOY, [cierre()])).not.toContain('el cierre del ciclo');
    expect(loQueFaltaParaPrestar([], [], HOY)).not.toContain('el cierre del ciclo');
  });

  it('esSabado', () => {
    expect(esSabado('2027-12-11')).toBe(true);
    expect(esSabado('2027-12-12')).toBe(false);
  });
});
