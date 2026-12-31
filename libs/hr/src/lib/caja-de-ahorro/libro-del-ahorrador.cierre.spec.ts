import { cuadrarLibro, type PersonaDelLibro } from './libro-del-ahorrador';

/**
 * `[CAH.1.5]` — El libro de caja de ahorro a lo largo del cierre del ciclo. El caso, en centavos:
 *  · A ahorró 10,000; B ahorró 20,000 y abonó 3,000 a su préstamo, que todavía debe 5,000.
 *  · La empresa envió 25,000 al fondo: retuvo y no mandó 8,000. El fondo le debe 5,000 a la empresa.
 *  · El reparto: A +100, B +200 (FONDO −300).
 *  · El fondo regresa X = lo que se entrega (25,300) + lo que debe (5,000) − lo retenido (8,000) = 22,300:
 *    REGRESO −17,300, DEBE −5,000.
 *  · Entregas: A recibe 10,100; B recibe 15,200 y se le cobran 5,000 del préstamo. FONDO +25,300, REGRESO +25,300.
 * Al final no queda nada retenido sin enviar, y la suma cero sigue cuadrando.
 */
const persona = (o: Partial<PersonaDelLibro>): PersonaDelLibro => ({
  employeeCode: '0001', nombre: 'Persona', ahorroEnCuenta: 0n, prestamoEnCuenta: 0n,
  ahorroEnAsientos: 0n, prestamoEnAsientos: 0n, enRecibo: 0n, semanas: 10, ultimaSemana: '2027-11-27', ...o,
});
const ENVIADO = 25_000n;

describe('[CAH.1.5] el libro a lo largo del cierre del ciclo', () => {
  it('antes del cierre: lo retenido sin enviar es semanas − envíos', () => {
    const r = cuadrarLibro([
      persona({ employeeCode: 'A', ahorroEnCuenta: 10_000n, ahorroEnAsientos: 10_000n, enRecibo: 10_000n }),
      persona({ employeeCode: 'B', ahorroEnCuenta: 20_000n, ahorroEnAsientos: 20_000n, prestamoEnCuenta: 3_000n, prestamoEnAsientos: 3_000n, enRecibo: 23_000n }),
    ], -33_000n + ENVIADO, 0, ENVIADO, 0n, 0n, 0n);
    expect(r.retenidoNoEnviado).toBe(8_000n);
    expect([r.controles.cuentasContraAsientos.cuadra, r.controles.sumaCero.cuadra]).toEqual([true, true]);
  });

  it('el reparto sube el ahorro de cada quien sin cambiar lo retenido', () => {
    const r = cuadrarLibro([
      persona({ employeeCode: 'A', ahorroEnCuenta: 10_100n, ahorroEnAsientos: 10_000n, ahorroEnCierre: 100n, enRecibo: 10_000n }),
      persona({ employeeCode: 'B', ahorroEnCuenta: 20_200n, ahorroEnAsientos: 20_000n, ahorroEnCierre: 200n, prestamoEnCuenta: 3_000n, prestamoEnAsientos: 3_000n, enRecibo: 23_000n }),
    ], -33_300n + ENVIADO, 0, ENVIADO, 0n, -300n, 0n);
    expect(r.retenidoNoEnviado).toBe(8_000n);
    expect(r.ahorrado).toBe(30_300n);
    expect([r.controles.cuentasContraAsientos.cuadra, r.controles.sumaCero.cuadra]).toEqual([true, true]);
  });

  it('con el regreso del fondo la empresa tiene lo que se va a entregar', () => {
    const r = cuadrarLibro([
      persona({ employeeCode: 'A', ahorroEnCuenta: 10_100n, ahorroEnAsientos: 10_000n, ahorroEnCierre: 100n, enRecibo: 10_000n }),
      persona({ employeeCode: 'B', ahorroEnCuenta: 20_200n, ahorroEnAsientos: 20_000n, ahorroEnCierre: 200n, prestamoEnCuenta: 3_000n, prestamoEnAsientos: 3_000n, enRecibo: 23_000n }),
    ], -33_300n + ENVIADO, 0, ENVIADO, 0n, -300n, -17_300n);
    expect(r.retenidoNoEnviado).toBe(25_300n);
  });

  it('⭐ al terminar de entregar no queda nada retenido, cada cuenta cuadra con sus actos y la suma cero también', () => {
    const r = cuadrarLibro([
      persona({ employeeCode: 'A', ahorroEnCuenta: 0n, ahorroEnAsientos: 10_000n, ahorroEnCierre: -10_000n, enRecibo: 10_000n }),
      persona({
        employeeCode: 'B', ahorroEnCuenta: 0n, ahorroEnAsientos: 20_000n, ahorroEnCierre: -20_000n,
        prestamoEnCuenta: 8_000n, prestamoEnAsientos: 3_000n, prestamoEnCierre: 5_000n, enRecibo: 23_000n,
      }),
    ], -33_300n + ENVIADO + 25_300n, 0, ENVIADO, 0n, -300n + 25_300n, -17_300n + 25_300n);
    expect(r.retenidoNoEnviado).toBe(0n);
    expect([r.controles.cuentasContraAsientos.cuadra, r.controles.sumaCero.cuadra, r.controles.reciboContraLibro.cuadra]).toEqual([true, true, true]);
  });

  it('⛔ si el libro no cuenta lo que movió el cierre, la persona no cuadra con sus actos', () => {
    const r = cuadrarLibro([
      persona({ employeeCode: 'A', ahorroEnCuenta: 0n, ahorroEnAsientos: 10_000n, enRecibo: 10_000n }),
    ], -10_000n + 10_000n, 0, 0n, 0n, 10_000n, 0n);
    expect(r.controles.cuentasContraAsientos.cuadra).toBe(false);
    expect(r.personas[0].cuadraConAsientos).toBe(false);
  });

  it('⛔ si no se cuenta el regreso del fondo, lo retenido sale de más', () => {
    const r = cuadrarLibro([], -33_300n + ENVIADO + 25_300n, 0, ENVIADO, 0n, -300n + 25_300n, 0n);
    expect(r.retenidoNoEnviado).toBe(8_000n);
  });
});
