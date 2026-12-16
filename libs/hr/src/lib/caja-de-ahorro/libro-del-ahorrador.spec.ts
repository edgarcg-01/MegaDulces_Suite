import { cuadrarLibro, type PersonaDelLibro } from './libro-del-ahorrador';

/**
 * `[CAH.2.4]` — Los tres controles del libro de caja de ahorro. Cada uno con su caso en ROJO: un
 * control que no puede fallar no controla nada (ley 16).
 */
const persona = (o: Partial<PersonaDelLibro> = {}): PersonaDelLibro => ({
  employeeCode: '0123', nombre: 'Persona', ahorroEnCuenta: 20_000n, prestamoEnCuenta: 0n,
  ahorroEnAsientos: 20_000n, prestamoEnAsientos: 0n, enRecibo: 20_000n, semanas: 1, ultimaSemana: '2026-01-03', ...o,
});

describe('[CAH.2.4] el cuadre del libro de caja de ahorro', () => {
  it('todo cuadra: las cuentas con sus asientos, la suma cero y el recibo', () => {
    const r = cuadrarLibro([persona(), persona({ employeeCode: '0456', prestamoEnCuenta: 5_050n, prestamoEnAsientos: 5_050n, enRecibo: 25_050n })], -45_050n, 0);
    expect([r.ahorrado, r.abonadoAlPrestamo, r.retenidoNoEnviado]).toEqual([40_000n, 5_050n, 45_050n]);
    expect([r.controles.cuentasContraAsientos.cuadra, r.controles.sumaCero.cuadra, r.controles.reciboContraLibro.cuadra]).toEqual([true, true, true]);
    expect(r.personas.every((p) => p.cuadraConAsientos && p.cuadraConRecibo)).toBe(true);
  });

  it('⛔ una cuenta con algo que no está en sus asientos se marca, persona por persona', () => {
    const r = cuadrarLibro([persona({ ahorroEnCuenta: 25_000n })], -25_000n, 0);
    expect(r.controles.cuentasContraAsientos).toMatchObject({ cuadra: false, diferencia: 5_000n });
    expect(r.personas[0].cuadraConAsientos).toBe(false);
  });

  it('⛔ si el fondo no es el espejo de las personas, la suma cero lo dice con la diferencia', () => {
    const r = cuadrarLibro([persona()], -19_000n, 0);
    expect(r.controles.sumaCero).toMatchObject({ cuadra: false, diferencia: 1_000n });
    expect(r.controles.sumaCero.explicacion).toMatch(/\$10\.00/);
  });

  it('⭐ con movimientos ajenos en el fondo, la suma cero NO se pinta verde: no aplica', () => {
    const r = cuadrarLibro([persona()], -5_000n, 3);
    expect(r.controles.sumaCero.cuadra).toBeNull();
    expect(r.controles.sumaCero.explicacion).toMatch(/no aplica/);
  });

  it('⛔ lo registrado contra el recibo: si el recibo cambió después, sale la diferencia de esa persona', () => {
    const r = cuadrarLibro([persona({ enRecibo: 12_000n }), persona({ employeeCode: '0456' })], -40_000n, 0);
    expect(r.controles.reciboContraLibro).toMatchObject({ cuadra: false, diferencia: 8_000n });
    expect(r.personas.map((p) => [p.employeeCode, p.cuadraConRecibo, p.diferenciaConRecibo])).toEqual([['0123', false, 8_000n], ['0456', true, 0n]]);
  });

  it('sin personas ni asientos: todo en cero y cuadra (el libro vacío no es un error)', () => {
    const r = cuadrarLibro([], 0n, 0);
    expect([r.ahorrado, r.retenidoNoEnviado]).toEqual([0n, 0n]);
    expect(r.controles.sumaCero.cuadra).toBe(true);
  });
});
