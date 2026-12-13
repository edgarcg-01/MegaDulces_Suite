import { identidadDeEntregaDeAhorro, identidadDeEnvioAlFondo } from './identidad';
import {
  ReglaInvalida, entregaDeCajaDeAhorro, envioAlFondoDeCajaAhorro, semanaDeCajaDeAhorro,
  type Contexto, type Propuesta,
} from './reglas';

/**
 * `[CAH.1.1b]` `[CAH.1.1c]` — **Los dos pasos que le faltaban al dinero de la caja de ahorro.**
 *
 * El libro tenía el descuento (`[CAH.1.2]`) y nada más, así que `FONDO_CAJA_AHORRO` sólo podía
 * crecer. Acá entran los otros dos: lo que la empresa le manda al fondo cada semana —el único con
 * testigo bancario propio— y lo que el fondo le entrega a quien se da de baja, que **no tiene
 * testigo nuestro** y por eso se declara en vez de prometerse.
 *
 * Lo que estos casos defienden es el SIGNO y el CUADRE. Un signo al revés no rompe nada visible:
 * el asiento entra, el saldo queda al revés y nadie lo nota hasta que alguien reclama su dinero.
 *
 * La dirección del signo sale de prod (2026-12-12, sólo lectura): en `retiro_caos` la cuenta de
 * donde sale el efectivo va en negativo y su contrapartida en positivo. Lo mismo hace
 * `chequeDevuelto` con `BANCO:` cuando el banco paga.
 */

const TESORERIA: Contexto = {
  actor: { kind: 'persona', user_id: 'u-tesoreria', employee_id: 'e-tesoreria' },
  valueAt: '2026-12-12T12:00:00-06:00',
};

const linea = (p: Propuesta, code: string) => p.asiento.lines.find((l) => l.account === code);
const suma = (p: Propuesta) => p.asiento.lines.reduce((a, l) => a + BigInt(l.amount_minor), 0n);

describe('[CAH.1.1b] el envío semanal al fondo', () => {
  const base = { semana: '2026-12-05', cuentaBanco: 'STDR 2169', centavos: '4394000' };

  it('salda el fondo contra el banco, y el banco es el que PIERDE el dinero', () => {
    const p = envioAlFondoDeCajaAhorro(base, TESORERIA);
    expect(linea(p, 'FONDO_CAJA_AHORRO')?.amount_minor).toBe('4394000');
    expect(linea(p, 'BANCO:STDR_2169')?.amount_minor).toBe('-4394000');
  });

  it('⛔ el asiento cuadra en cero', () => {
    expect(suma(envioAlFondoDeCajaAhorro(base, TESORERIA))).toBe(0n);
  });

  it('⛔ un envío sin cuenta de banco se rechaza: sin ella no hay testigo', () => {
    expect(() => envioAlFondoDeCajaAhorro({ ...base, cuentaBanco: '   ' }, TESORERIA)).toThrow(ReglaInvalida);
    expect(() => envioAlFondoDeCajaAhorro({ ...base, cuentaBanco: '' }, TESORERIA)).toThrow(/testigo/);
  });

  it('⛔ una semana que no es fecha se rechaza', () => {
    expect(() => envioAlFondoDeCajaAhorro({ ...base, semana: 'la semana pasada' }, TESORERIA)).toThrow(ReglaInvalida);
  });

  it('⛔ un importe en cero o negativo se rechaza: un envío que no mueve nada no es un envío', () => {
    expect(() => envioAlFondoDeCajaAhorro({ ...base, centavos: '0' }, TESORERIA)).toThrow();
    expect(() => envioAlFondoDeCajaAhorro({ ...base, centavos: '-100' }, TESORERIA)).toThrow();
  });

  it('repetirlo no duplica: la llave es la semana', () => {
    const a = envioAlFondoDeCajaAhorro(base, TESORERIA);
    const b = envioAlFondoDeCajaAhorro(base, TESORERIA);
    expect(a.asiento.event_ref).toBe('cah:envio:2026-12-05');
    expect(a.asiento.event_ref).toBe(b.asiento.event_ref);
    expect(a.asiento.event_hash).toBe(b.asiento.event_hash);
  });

  it('⛔ pero el MISMO envío por otro importe tiene otra huella: se detiene, no se pisa', () => {
    const a = envioAlFondoDeCajaAhorro(base, TESORERIA);
    const b = envioAlFondoDeCajaAhorro({ ...base, centavos: '4394001' }, TESORERIA);
    expect(a.asiento.event_ref).toBe(b.asiento.event_ref);
    expect(a.asiento.event_hash).not.toBe(b.asiento.event_hash);
  });

  it('la identidad es la misma que calcula el ayudante, no una copia suelta', () => {
    const p = envioAlFondoDeCajaAhorro(base, TESORERIA);
    expect(p.asiento.event_ref).toBe(identidadDeEnvioAlFondo({ semana: base.semana, centavos: base.centavos }).event_ref);
  });

  it('⭐ la cuenta de banco viaja en el acto: dos cuentas distintas son dos asientos distintos', () => {
    const a = envioAlFondoDeCajaAhorro(base, TESORERIA);
    const b = envioAlFondoDeCajaAhorro({ ...base, cuentaBanco: 'BBVA 5712' }, TESORERIA);
    expect(linea(a, 'BANCO:STDR_2169')).toBeDefined();
    expect(linea(b, 'BANCO:BBVA_5712')).toBeDefined();
    expect(linea(b, 'BANCO:STDR_2169')).toBeUndefined();
  });
});

describe('[CAH.1.1c] la entrega a quien se da de baja', () => {
  const base = { empleado: '0123', nombre: 'Una Persona', fecha: '2026-12-12', centavos: '1250000' };

  it('vacía la custodia de la persona y el fondo deja de deberle', () => {
    const p = entregaDeCajaDeAhorro(base, TESORERIA);
    expect(linea(p, 'AHORRO:0123')?.amount_minor).toBe('-1250000');
    expect(linea(p, 'FONDO_CAJA_AHORRO')?.amount_minor).toBe('1250000');
  });

  it('⛔ el asiento cuadra en cero', () => {
    expect(suma(entregaDeCajaDeAhorro(base, TESORERIA))).toBe(0n);
  });

  it('⛔⛔ NO toca ninguna cuenta de banco: el pago lo hace el fondo, no Mega Dulces', () => {
    const p = entregaDeCajaDeAhorro(base, TESORERIA);
    const bancos = p.asiento.lines.filter((l) => l.account.startsWith('BANCO:') || l.account === 'TRANSITO_BANCO');
    expect(bancos).toEqual([]);
  });

  it('⛔ tampoco toca el préstamo: su signo no está medido y esta regla no lo adivina', () => {
    const p = entregaDeCajaDeAhorro(base, TESORERIA);
    expect(p.asiento.lines.some((l) => l.account.startsWith('PRESTAMO_AHORRO:'))).toBe(false);
  });

  it('⭐ es exactamente el reverso del descuento: lo que la semana sube, la entrega baja', () => {
    const semana = semanaDeCajaDeAhorro(
      { empleado: '0123', nombre: 'Una Persona', semana: '2026-12-05', concepto: '056', centavos: '1250000' },
      TESORERIA,
    );
    const entrega = entregaDeCajaDeAhorro(base, TESORERIA);
    const ahorroSube = BigInt(linea(semana, 'AHORRO:0123')!.amount_minor);
    const ahorroBaja = BigInt(linea(entrega, 'AHORRO:0123')!.amount_minor);
    expect(ahorroSube + ahorroBaja).toBe(0n);
    const fondoBaja = BigInt(linea(semana, 'FONDO_CAJA_AHORRO')!.amount_minor);
    const fondoSube = BigInt(linea(entrega, 'FONDO_CAJA_AHORRO')!.amount_minor);
    expect(fondoBaja + fondoSube).toBe(0n);
  });

  it('⛔ una fecha que no es fecha se rechaza', () => {
    expect(() => entregaDeCajaDeAhorro({ ...base, fecha: 'ayer' }, TESORERIA)).toThrow(ReglaInvalida);
  });

  it('⛔ una entrega en cero se rechaza: quien no tiene saldo no se le entrega nada', () => {
    expect(() => entregaDeCajaDeAhorro({ ...base, centavos: '0' }, TESORERIA)).toThrow();
  });

  it('repetirla no duplica: la llave es la persona y el día', () => {
    const a = entregaDeCajaDeAhorro(base, TESORERIA);
    expect(a.asiento.event_ref).toBe('cah:entrega:0123:2026-12-12');
    expect(a.asiento.event_ref).toBe(identidadDeEntregaDeAhorro({ empleado: '0123', fecha: '2026-12-12', centavos: '1250000' }).event_ref);
  });

  it('⛔ dos personas distintas nunca comparten llave', () => {
    const a = entregaDeCajaDeAhorro(base, TESORERIA);
    const b = entregaDeCajaDeAhorro({ ...base, empleado: '0124' }, TESORERIA);
    expect(a.asiento.event_ref).not.toBe(b.asiento.event_ref);
  });
});
