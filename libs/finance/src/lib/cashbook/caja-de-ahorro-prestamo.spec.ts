import { CUENTA } from '@megadulces/contracts';
import { ReglaInvalida, prestamoDeCajaDeAhorro, type Contexto, type Propuesta } from './reglas';

/**
 * `[CAH.1.4c]` — **La entrega de un préstamo de caja de ahorro en el libro.**
 *
 * Decisión de Edgar (2026-12-28): la transferencia sale de la cuenta de la EMPRESA y el fondo le
 * queda debiendo ese importe. Lo que estos casos defienden:
 *  · el SIGNO: el banco pierde el dinero (negativo, como en el envío al fondo) y la deuda del fondo
 *    crece (positivo = debe);
 *  · que NO toca las cuentas de la persona ni el fondo de lo retenido: mezclar lo prestado con lo
 *    abonado (`057`) rompería los tres controles del libro de caja de ahorro;
 *  · la identidad: un folio se entrega una vez, y otro importe u otra cuenta es otro hecho.
 */

const TESORERIA: Contexto = {
  actor: { kind: 'persona', user_id: 'u-tesoreria' },
  valueAt: '2026-12-28T12:00:00-06:00',
};
const base = { folio: 'CAH-PR-000007', empleado: '0412', cuentaBanco: 'STDR 2169', centavos: '1000000', referencia: 'TRF 88341' };

const linea = (p: Propuesta, code: string) => p.asiento.lines.find((l) => l.account === code);
const suma = (p: Propuesta) => p.asiento.lines.reduce((a, l) => a + BigInt(l.amount_minor), 0n);

describe('[CAH.1.4c] la entrega del préstamo en el libro', () => {
  it('sale del banco de la empresa y el fondo le queda debiendo el mismo importe', () => {
    const p = prestamoDeCajaDeAhorro(base, TESORERIA);
    expect(p.asiento.event_kind).toBe('prestamo_caja_ahorro');
    expect(linea(p, 'BANCO:STDR_2169')?.amount_minor).toBe('-1000000');
    expect(linea(p, 'FONDO_CAJA_AHORRO_DEBE')?.amount_minor).toBe('1000000');
    expect(p.asiento.lines).toHaveLength(2);
  });

  it('⛔ el asiento cuadra en cero', () => {
    expect(suma(prestamoDeCajaDeAhorro(base, TESORERIA))).toBe(0n);
  });

  it('⛔ no toca la cuenta de la persona ni el fondo de lo retenido', () => {
    const codigos = prestamoDeCajaDeAhorro(base, TESORERIA).asiento.lines.map((l) => l.account);
    expect(codigos).not.toContain('FONDO_CAJA_AHORRO');
    expect(codigos.some((c) => c.startsWith('PRESTAMO_AHORRO:') || c.startsWith('AHORRO:'))).toBe(false);
  });

  it('la deuda del fondo es una cuenta propia, que no admite negativo, distinta del fondo de lo retenido', () => {
    const c = CUENTA.deudaDelFondoDeCajaAhorro();
    expect(c.code).not.toBe(CUENTA.fondoDeCajaAhorro().code);
    expect(c.allows_negative).toBe(false);
    expect(c.tracks_pieces).toBe(false);
    const p = prestamoDeCajaDeAhorro(base, TESORERIA);
    expect(p.cuentas.map((x) => x.code).sort()).toEqual(['BANCO:STDR_2169', 'FONDO_CAJA_AHORRO_DEBE']);
  });

  it('la cuenta de banco es la MISMA del libro que usa el envío al fondo', () => {
    const p = prestamoDeCajaDeAhorro(base, TESORERIA);
    expect(p.cuentas.find((x) => x.code.startsWith('BANCO:'))).toEqual(CUENTA.banco('STDR 2169'));
  });

  it('dice quién la registró, el folio, la referencia y la persona', () => {
    const p = prestamoDeCajaDeAhorro(base, TESORERIA);
    expect(p.asiento.actor).toEqual(TESORERIA.actor);
    expect(p.asiento.event_ref).toBe('cah:prestamo:CAH-PR-000007');
    expect(p.asiento.event_version).toBe(1);
    expect(p.asiento.meta).toMatchObject({ origen: 'prestamo', grano: 'CAH-PR-000007', folio: 'TRF 88341', empleado: '0412' });
  });

  it('repetirla no duplica: la misma entrega da la misma llave y la misma huella', () => {
    const a = prestamoDeCajaDeAhorro(base, TESORERIA).asiento;
    const b = prestamoDeCajaDeAhorro(base, TESORERIA).asiento;
    expect([b.event_ref, b.event_hash]).toEqual([a.event_ref, a.event_hash]);
  });

  it('⛔ el mismo folio por otro importe u otra cuenta es otro hecho: la huella cambia', () => {
    const a = prestamoDeCajaDeAhorro(base, TESORERIA).asiento;
    const otroImporte = prestamoDeCajaDeAhorro({ ...base, centavos: '1000001' }, TESORERIA).asiento;
    const otraCuenta = prestamoDeCajaDeAhorro({ ...base, cuentaBanco: 'BBVA 0101' }, TESORERIA).asiento;
    expect(otroImporte.event_ref).toBe(a.event_ref);
    expect(otroImporte.event_hash).not.toBe(a.event_hash);
    expect(otraCuenta.event_hash).not.toBe(a.event_hash);
  });

  it('⛔ sin cuenta de la empresa, sin referencia o sin folio se rechaza', () => {
    expect(() => prestamoDeCajaDeAhorro({ ...base, cuentaBanco: '  ' }, TESORERIA)).toThrow(/testigo/);
    expect(() => prestamoDeCajaDeAhorro({ ...base, referencia: '' }, TESORERIA)).toThrow(ReglaInvalida);
    expect(() => prestamoDeCajaDeAhorro({ ...base, folio: ' ' }, TESORERIA)).toThrow(ReglaInvalida);
  });

  it('⛔ un importe en cero o negativo se rechaza', () => {
    expect(() => prestamoDeCajaDeAhorro({ ...base, centavos: '0' }, TESORERIA)).toThrow();
    expect(() => prestamoDeCajaDeAhorro({ ...base, centavos: -5n }, TESORERIA)).toThrow();
  });
});
