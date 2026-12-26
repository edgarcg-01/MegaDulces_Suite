/**
 * `[MCP.71] F2b` El corte del turno, antes de hacerlo (anexo TK §22). Los números se hicieron a mano, no con el código.
 */
import { corteDelTurno, motivosParaCortar, SIN_CONTEO, SIN_TICKETS, type ConteoDeCierre, type TurnoParaCorte } from './caja-ruta.corte';

// Tres tickets: $1,000 en efectivo, $300 a crédito y $200 a débito. Se retiraron $600 y hubo una nota de $50.
const turno = (mas: Partial<TurnoParaCorte['tickets']> = {}, resto: Partial<TurnoParaCorte> = {}): TurnoParaCorte => ({
  montoInicial: 0, retirado: 600, notas: { n: 1, total: 50 },
  tickets: { n: 3, total: 1500, sinForma: 0, cancelados: 0, efectivo: 1000, credito: 300, debito: 200, cheque: 0, transferencia: 0, nota: 0, ...mas },
  ...resto,
});
const conteo = (mas: Partial<ConteoDeCierre> = {}): ConteoDeCierre => ({
  capturado: '2026-12-18T20:01:00.000Z', quien: 'prueba.cajera', cajon: 400, retiros: 600, medios: { tarjeta: 500 }, ...mas,
});
const linea = (c: ReturnType<typeof corteDelTurno>, form: string) => c.lines.find((l) => l.form === form);

describe('[MCP.71] F2b corteDelTurno', () => {
  it('cuadra: $600 retirados + $400 en el cajón = $1,000 de efectivo; la tarjeta junta crédito y débito', () => {
    const c = corteDelTurno(turno(), conteo());
    expect(linea(c, 'cash')).toEqual({ form: 'cash', expected: 1000, counted: 1000, difference: 0 });
    expect(linea(c, 'card')).toEqual({ form: 'card', expected: 500, counted: 500, difference: 0 });
    expect(c.verdict).toEqual({ measured: true, difference: 0, reason: null });
    expect(c.withdrawals).toEqual({ kepler: 600, counted: 600, unverified: 0 });
    // Lo contado ($1,000 + $500) menos la nota de $50.
    expect(c.kepler_cut_amount).toBe(1450);
    expect(c.tickets).toEqual({ count: 3, total: 1500, without_form: 0, cancelled: 0 });
  });

  it('faltan $20 en el cajón: la diferencia sale negativa, como la ve la encargada', () => {
    const c = corteDelTurno(turno(), conteo({ cajon: 380 }));
    expect(linea(c, 'cash')).toEqual({ form: 'cash', expected: 1000, counted: 980, difference: -20 });
    expect(c.verdict).toEqual({ measured: true, difference: -20, reason: null });
    expect(c.kepler_cut_amount).toBe(1430);
  });

  it('un retiro que no se contó se toma de Kepler, pero se dice aparte', () => {
    const c = corteDelTurno(turno(), conteo({ retiros: 0 }));
    expect(c.withdrawals).toEqual({ kepler: 600, counted: 0, unverified: 600 });
    expect(c.verdict.difference).toBe(0);
  });

  it('el monto inicial de Kepler (c9) se suma a lo esperado; los retiros no se restan', () => {
    const c = corteDelTurno(turno({}, { montoInicial: 100 }), conteo({ cajon: 500 }));
    expect(linea(c, 'cash')).toMatchObject({ expected: 1100, counted: 1100, difference: 0 });
  });

  it('sin conteo de la cajera no hay diferencia: se dice por qué, nunca se pinta 0', () => {
    const c = corteDelTurno(turno(), null);
    expect(c.verdict).toEqual({ measured: false, difference: null, reason: SIN_CONTEO });
    expect(linea(c, 'cash')).toEqual({ form: 'cash', expected: 1000, counted: null, difference: null });
    expect(linea(c, 'card')?.counted).toBeNull();
    expect(c.kepler_cut_amount).toBeNull();
    expect(c.count).toBeNull();
  });

  it('si Kepler no contestó no se inventa ningún esperado', () => {
    const c = corteDelTurno(null, conteo());
    expect(c.lines).toEqual([]);
    expect(c.tickets).toBeNull();
    expect(c.verdict).toEqual({ measured: false, difference: null, reason: SIN_TICKETS });
    expect(c.count?.drawer).toBe(400);
  });

  it('tarjeta esperada que la cajera no declaró: queda sin diferencia y el U-D-23 no se puede anticipar', () => {
    const c = corteDelTurno(turno(), conteo({ medios: {} }));
    expect(linea(c, 'card')).toEqual({ form: 'card', expected: 500, counted: null, difference: null });
    expect(c.kepler_cut_amount).toBeNull();
    // El efectivo sí se puede afirmar.
    expect(c.verdict.measured).toBe(true);
  });

  it('una forma declarada que nadie esperaba se muestra con toda su diferencia', () => {
    const c = corteDelTurno(turno(), conteo({ medios: { tarjeta: 500, transferencia: 120 } }));
    expect(linea(c, 'transfer')).toEqual({ form: 'transfer', expected: 0, counted: 120, difference: 120 });
    expect(linea(c, 'check')).toBeUndefined();
  });

  it('turno sólo con tarjeta: el efectivo no tiene contra qué compararse', () => {
    const c = corteDelTurno(turno({ efectivo: 0, total: 500 }, { retirado: 0 }), conteo({ cajon: 0, retiros: 0 }));
    expect(c.verdict.measured).toBe(false);
    expect(c.verdict.reason).toMatch(/no tiene efectivo esperado/);
  });

  it('centavos: no se acumula el error del punto flotante', () => {
    const c = corteDelTurno(turno({ efectivo: 0.1 + 0.2, credito: 0, debito: 0, total: 0.3 }, { retirado: 0, notas: { n: 0, total: 0 } }), conteo({ cajon: 0.3, retiros: 0, medios: {} }));
    expect(linea(c, 'cash')).toEqual({ form: 'cash', expected: 0.3, counted: 0.3, difference: 0 });
    expect(c.kepler_cut_amount).toBe(0.3);
  });
});

describe('[MCP.71] F2b motivosParaCortar', () => {
  it('siempre dice que el corte se hace en Kepler; además, lo que falta', () => {
    expect(motivosParaCortar(corteDelTurno(turno(), conteo()))).toEqual(['Haz el corte en Kepler']);
    const m = motivosParaCortar(corteDelTurno(turno({ sinForma: 2 }), null));
    expect(m).toContain(SIN_CONTEO);
    expect(m.join(' ')).toMatch(/2 ticket\(s\) del turno no dicen con qué se pagó/);
  });

  it('avisa de cancelados que conservan su importe: la copia del programa no los descarta', () => {
    expect(motivosParaCortar(corteDelTurno(turno({ cancelados: 1 }), conteo()))).toContain('1 ticket(s) cancelados del turno conservan su importe: revisa en Kepler si el corte los suma');
  });
});
