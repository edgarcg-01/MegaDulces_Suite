import { ReglaInvalida, retiroDeCajaDeAhorro, type Contexto, type Propuesta } from './reglas';

/**
 * `[CAH.1.1c]` — **La liquidación de quien se da de baja** (Edgar, 2026-12-29).
 *
 * Lo que estos casos defienden:
 *  · su ahorro paga primero su préstamo: sale de `AHORRO:` y entra a `PRESTAMO_AHORRO:`, sin mover dinero;
 *  · lo que se le transfiere sale de la cuenta de la empresa y el fondo le queda debiendo ese importe;
 *  · un solo asiento que cuadra en cero, con UNA llave por folio: la baja se liquida una vez;
 *  · sin cuenta o sin referencia no sale dinero.
 */
const TESORERIA: Contexto = { actor: { kind: 'persona', user_id: 'u-tesoreria' }, valueAt: '2027-03-10T12:00:00-06:00' };
const base = { folio: 'CAH-B-2027-00001', empleado: '1234', nombre: 'Persona de prueba', cuentaBanco: 'STDR 2169', referencia: 'REF123' };
const linea = (p: Propuesta, code: string) => p.asiento.lines.find((l) => l.account === code)?.amount_minor;
const suma = (p: Propuesta) => p.asiento.lines.reduce((a, l) => a + BigInt(l.amount_minor), 0n);

describe('[CAH.1.1c] retiroDeCajaDeAhorro', () => {
  it('cobra el préstamo de su ahorro y le transfiere el resto', () => {
    const p = retiroDeCajaDeAhorro({ ...base, compensado: '20000', entregado: '30000' }, TESORERIA);
    expect(p.asiento.event_kind).toBe('retiro_caja_ahorro');
    expect(linea(p, 'AHORRO:1234')).toBe('-50000');
    expect(linea(p, 'PRESTAMO_AHORRO:1234')).toBe('20000');
    expect(linea(p, 'FONDO_CAJA_AHORRO')).toBe('30000');
    expect(linea(p, 'BANCO:STDR_2169')).toBe('-30000');
    expect(linea(p, 'FONDO_CAJA_AHORRO_DEBE')).toBe('30000');
    expect(suma(p)).toBe(0n);
    expect(p.asiento.event_ref).toBe('cah:retiro:CAH-B-2027-00001');
  });

  it('si su ahorro sólo alcanza para el préstamo, no hay banco ni deuda del fondo', () => {
    const p = retiroDeCajaDeAhorro({ ...base, cuentaBanco: '', referencia: '', compensado: '15000', entregado: '0' }, TESORERIA);
    expect(p.asiento.lines.map((l) => l.account).sort()).toEqual(['AHORRO:1234', 'PRESTAMO_AHORRO:1234']);
    expect(suma(p)).toBe(0n);
  });

  it('sin préstamo, todo su ahorro sale por el banco', () => {
    const p = retiroDeCajaDeAhorro({ ...base, compensado: '0', entregado: '50000' }, TESORERIA);
    expect(linea(p, 'PRESTAMO_AHORRO:1234')).toBeUndefined();
    expect(linea(p, 'AHORRO:1234')).toBe('-50000');
    expect(suma(p)).toBe(0n);
  });

  it('sin cuenta o sin referencia no sale dinero', () => {
    expect(() => retiroDeCajaDeAhorro({ ...base, cuentaBanco: ' ', compensado: '0', entregado: '1' }, TESORERIA)).toThrow(ReglaInvalida);
    expect(() => retiroDeCajaDeAhorro({ ...base, referencia: '', compensado: '0', entregado: '1' }, TESORERIA)).toThrow(/referencia/);
  });

  it('sin importe, en negativo o sin folio, no hay asiento', () => {
    expect(() => retiroDeCajaDeAhorro({ ...base, compensado: '0', entregado: '0' }, TESORERIA)).toThrow(/nada que asentar/);
    expect(() => retiroDeCajaDeAhorro({ ...base, compensado: '-1', entregado: '2' }, TESORERIA)).toThrow(/negativos/);
    expect(() => retiroDeCajaDeAhorro({ ...base, folio: ' ', compensado: '0', entregado: '2' }, TESORERIA)).toThrow(/folio/);
  });

  it('la huella cambia con lo cobrado o lo entregado: repetir con otro importe es otro hecho', () => {
    const a = retiroDeCajaDeAhorro({ ...base, compensado: '100', entregado: '200' }, TESORERIA);
    const b = retiroDeCajaDeAhorro({ ...base, compensado: '200', entregado: '100' }, TESORERIA);
    expect(a.asiento.event_ref).toBe(b.asiento.event_ref);
    expect(a.asiento.event_hash).not.toBe(b.asiento.event_hash);
  });
});
