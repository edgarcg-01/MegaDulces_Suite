import {
  abonoDeLaSemana, cobroDelPrestamo, pagaUnPrestamoDeFuera, revisarSaldar,
  type PrestamoEnCobro, type SemanaDelRecibo,
} from './abonos-de-prestamo';

/**
 * `[CAH.1.4d]` — Los abonos por nómina. El valor esperado sale del calendario que el préstamo fijó al
 * pedirse (total 1,000.01 en 4 abonos: 250.01 el primero y 250.00 los demás, el reparto exacto de
 * `repartirAbonos`), no de lo que este archivo calcula.
 */
const P: PrestamoEnCobro = { folio: 'CAH-PR-000009', estado: 'entregado', totalMinor: 100001n, weeks: 4, primerAbono: '2027-01-09' };
const S1 = '2027-01-09', S2 = '2027-01-16', S3 = '2027-01-23', S4 = '2027-01-30', S5 = '2027-02-06';
const cobro = (sabado: string, c: bigint | null, conflicto: string | null = null): SemanaDelRecibo => ({ sabado, cobradoMinor: c, conflicto });

describe('[CAH.1.4d] el cobro de un préstamo contra el recibo', () => {
  it('sin dato del recibo, nada se esperaba y todo el calendario queda «sin dato»', () => {
    const c = cobroDelPrestamo(P, [], null);
    expect(c.estado).toMatchObject({ abonadoMinor: 0n, pendienteMinor: 100001n, esperadoMinor: 0n, atrasoMinor: 0n, saldado: false });
    expect(c.semanas.map((s) => [s.n, s.esperadoMinor, s.senal])).toEqual([
      [1, 25001n, 'sin_dato'], [2, 25000n, 'sin_dato'], [3, 25000n, 'sin_dato'], [4, 25000n, 'sin_dato'],
    ]);
    expect(c.proximoAbono).toEqual({ n: 1, sabado: S1, importeMinor: 25001n });
  });

  it('al corriente: lo cobrado es lo esperado, y el próximo abono es el que sigue al último dato', () => {
    const c = cobroDelPrestamo(P, [cobro(S1, 25001n), cobro(S2, 25000n)], S2);
    expect(c.estado).toMatchObject({ abonadoMinor: 50001n, pendienteMinor: 50000n, esperadoMinor: 50001n, atrasoMinor: 0n });
    expect(c.semanas.slice(0, 2).map((s) => s.senal)).toEqual(['completo', 'completo']);
    expect(c.proximoAbono?.sabado).toBe(S3);
  });

  it('una semana con dato y sin descuento es «no cobrado», y cuenta como atraso', () => {
    const c = cobroDelPrestamo(P, [cobro(S1, 25001n)], S2);
    expect(c.semanas[1]).toMatchObject({ sabado: S2, senal: 'no_cobrado', cobradoMinor: 0n, esperadoMinor: 25000n });
    expect(c.estado.atrasoMinor).toBe(25000n);
  });

  it('de menos y de más se distinguen del completo', () => {
    const c = cobroDelPrestamo(P, [cobro(S1, 20000n), cobro(S2, 30001n)], S2);
    expect(c.semanas.slice(0, 2).map((s) => s.senal)).toEqual(['de_menos', 'de_mas']);
  });

  it('⛔ un 057 ANTES del primer abono no es de este préstamo: no suma y se avisa', () => {
    const c = cobroDelPrestamo(P, [cobro('2027-01-02', 40000n), cobro(S1, 25001n)], S1);
    expect(c.estado.abonadoMinor).toBe(25001n);
    expect(c.antesDelPrimerAbono).toEqual([{ sabado: '2027-01-02', cobradoMinor: 40000n }]);
  });

  it('⛔ una semana con conflicto no se cuenta, se declara', () => {
    const c = cobroDelPrestamo(P, [cobro(S1, 25001n), cobro(S2, null, 'dos importes distintos')], S2);
    expect(c.estado.abonadoMinor).toBe(25001n);
    expect(c.semanasConConflicto).toBe(1);
    expect(c.semanas[1]).toMatchObject({ senal: 'conflicto', cobradoMinor: null, conflicto: 'dos importes distintos' });
  });

  it('un cobro tardío, después del calendario, cuenta y se marca fuera de calendario', () => {
    const c = cobroDelPrestamo(P, [cobro(S1, 25001n), cobro(S2, 25000n), cobro(S3, 25000n), cobro(S5, 25000n)], S5);
    expect(c.semanas.find((s) => s.sabado === S4)?.senal).toBe('no_cobrado');
    expect(c.semanas.find((s) => s.sabado === S5)).toMatchObject({ n: null, senal: 'fuera_de_calendario', esperadoMinor: 0n });
    expect(c.estado.saldado).toBe(true);
    expect(c.saldadoEnLaSemana).toBe(S5);
    expect(c.proximoAbono).toBeNull();
  });

  it('cobrado de más: el sobrepago se dice, el pendiente no baja de cero', () => {
    const c = cobroDelPrestamo(P, [S1, S2, S3, S4, S5].map((s) => cobro(s, 25001n)), S5);
    expect(c.estado).toMatchObject({ pendienteMinor: 0n, sobrepagoMinor: 25004n, saldado: true });
    expect(c.saldadoEnLaSemana).toBe(S4);
  });
});

describe('[CAH.1.4d] dar por saldado', () => {
  it('sólo cuando el recibo cubrió el total, y dice en qué semana', () => {
    const lleno = cobroDelPrestamo(P, [S1, S2, S3, S4].map((s, i) => cobro(s, i === 0 ? 25001n : 25000n)), S4);
    expect(revisarSaldar(P, lleno)).toEqual({ ok: true, semana: S4 });
  });

  it('⛔ con pendiente no, y dice cuánto falta', () => {
    const r = revisarSaldar(P, cobroDelPrestamo(P, [cobro(S1, 25001n)], S1));
    expect(r).toMatchObject({ ok: false, motivo: 'tiene_pendiente' });
    expect(!r.ok && r.razon).toContain('$750.00');
  });

  it('⛔ un préstamo que no se está cobrando no se salda', () => {
    const c = cobroDelPrestamo(P, [], null);
    expect(revisarSaldar({ folio: P.folio, estado: 'autorizado' }, c)).toMatchObject({ ok: false, motivo: 'no_entregado' });
    expect(revisarSaldar({ folio: P.folio, estado: 'saldado' }, c)).toMatchObject({ ok: false, motivo: 'no_entregado' });
  });
});

describe('[CAH.1.4d] lo que Nóminas captura y el préstamo de fuera', () => {
  it('el abono de la semana es el del calendario; fuera de él, o saldado, nada', () => {
    const c = cobroDelPrestamo(P, [], null);
    expect(abonoDeLaSemana(P, c, S1)).toEqual({ n: 1, sabado: S1, importeMinor: 25001n });
    expect(abonoDeLaSemana(P, c, S5)).toBeNull();
    const saldado = cobroDelPrestamo(P, [cobro(S1, 100001n)], S1);
    expect(abonoDeLaSemana(P, saldado, S2)).toBeNull();
  });

  it('⛔ quien sigue pagando préstamo en las últimas semanas sin préstamo de la Suite, paga uno de fuera', () => {
    expect(pagaUnPrestamoDeFuera([cobro('2026-12-19', 30000n)], '2026-12-19', [])).toBe('2026-12-19');
    expect(pagaUnPrestamoDeFuera([cobro('2026-12-12', 30000n), cobro('2026-12-19', 30000n)], '2026-12-19', [])).toBe('2026-12-19');
    expect(pagaUnPrestamoDeFuera([cobro('2026-12-12', 30000n)], '2026-12-19', [])).toBe('2026-12-12');
    expect(pagaUnPrestamoDeFuera([cobro('2026-12-05', 30000n)], '2026-12-19', [])).toBeNull();
    expect(pagaUnPrestamoDeFuera([], '2026-12-19', [])).toBeNull();
    expect(pagaUnPrestamoDeFuera([cobro('2026-12-19', 30000n)], null, [])).toBeNull();
  });

  it('un descuento que explica un préstamo de la Suite que se está cobrando no es de fuera', () => {
    expect(pagaUnPrestamoDeFuera([cobro(S2, 25000n)], S2, [{ primerAbono: S1, estado: 'entregado' }])).toBeNull();
    expect(pagaUnPrestamoDeFuera([cobro(S2, 25000n)], S2, [{ primerAbono: S1, estado: 'saldado' }])).toBe(S2);
    expect(pagaUnPrestamoDeFuera([cobro(S1, 25000n)], S2, [{ primerAbono: S2, estado: 'entregado' }])).toBe(S1);
  });

  it('una semana con conflicto también cuenta como que el recibo descontó', () => {
    expect(pagaUnPrestamoDeFuera([cobro('2026-12-19', null, 'x')], '2026-12-19', [])).toBe('2026-12-19');
  });
});
