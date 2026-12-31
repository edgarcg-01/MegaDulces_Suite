import { cuadrarLibro, type PersonaDelLibro } from './libro-del-ahorrador';

/**
 * `[CAH.1.1c]` El cuadre del libro con liquidaciones de baja. La baja saca dinero de la cuenta de la
 * persona: sin contarla, la persona «no cuadra con sus asientos» y lo retenido sin enviar sale negativo.
 */
const persona = (o: Partial<PersonaDelLibro> = {}): PersonaDelLibro => ({
  employeeCode: '0123', nombre: 'Persona', ahorroEnCuenta: 100_000n, prestamoEnCuenta: 0n,
  ahorroEnAsientos: 100_000n, prestamoEnAsientos: 0n, enRecibo: 100_000n, semanas: 2, ultimaSemana: '2022-11-12', ...o,
});

describe('[CAH.1.1c] el cuadre del libro con bajas', () => {
  // Ahorró $1,000; su ahorro pagó $412.80 de préstamo y se le transfirieron $587.20.
  const liquidada = persona({ ahorroEnCuenta: 0n, prestamoEnCuenta: 41_280n, ahorroEnBaja: -100_000n, prestamoEnBaja: 41_280n });

  it('la cuenta cuadra contra sus semanas más su baja; el recibo, sólo contra sus semanas', () => {
    const r = cuadrarLibro([liquidada], -100_000n + 58_720n, 0, 0n, 58_720n);
    expect(r.personas[0].cuadraConAsientos).toBe(true);
    expect(r.personas[0].cuadraConRecibo).toBe(true);
    expect(r.controles.cuentasContraAsientos.cuadra).toBe(true);
    expect(r.controles.sumaCero.cuadra).toBe(true);
  });

  it('lo retenido sin enviar no cuenta lo pagado en bajas', () => {
    const r = cuadrarLibro([liquidada], -100_000n + 58_720n, 0, 0n, 58_720n);
    expect(r.retenidoNoEnviado).toBe(100_000n);
  });

  it('⛔ sin contar la baja, la persona no cuadra con sus asientos', () => {
    const r = cuadrarLibro([persona({ ahorroEnCuenta: 0n })], 0n, 0);
    expect(r.personas[0].cuadraConAsientos).toBe(false);
    expect(r.controles.cuentasContraAsientos.cuadra).toBe(false);
  });

  it('⛔ una baja que movió otra cosa que lo que dice su cuenta, no cuadra', () => {
    const r = cuadrarLibro([persona({ ahorroEnCuenta: 0n, ahorroEnBaja: -90_000n })], 0n, 0);
    expect(r.personas[0].cuadraConAsientos).toBe(false);
    expect(r.controles.cuentasContraAsientos.diferencia).toBe(-10_000n);
  });
});
