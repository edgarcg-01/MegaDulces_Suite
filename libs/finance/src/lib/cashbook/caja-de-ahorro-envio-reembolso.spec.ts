import { ReglaInvalida, envioAlFondoDeCajaAhorro, type Contexto, type Propuesta } from './reglas';

/**
 * `[CAH.1.4f]` — **El envío semanal descuenta lo que el fondo le debe a la empresa.**
 *
 * Decisión de Edgar (2026-12-29): la empresa adelanta los préstamos desde su cuenta y el fondo se los
 * paga descontándolos del envío semanal. Lo que estos casos defienden:
 *  · el fondo recibe TODO el ahorro de la semana, aunque al banco salga menos: los tres controles del
 *    libro de caja de ahorro siguen leyendo el envío entero;
 *  · lo descontado baja la deuda del fondo (negativo sobre `FONDO_CAJA_AHORRO_DEBE`) y el banco pierde
 *    sólo lo que de verdad salió;
 *  · un solo asiento, que cuadra en cero: deshacer el envío devuelve también la deuda;
 *  · sin descuento, el asiento y su huella son los de siempre.
 */

const TESORERIA: Contexto = {
  actor: { kind: 'persona', user_id: 'u-tesoreria' },
  valueAt: '2027-01-08T12:00:00-06:00',
};
const base = { semana: '2027-01-02', cuentaBanco: 'STDR 2169', centavos: '4244000', movimiento: 'm-1' };
const linea = (p: Propuesta, code: string) => p.asiento.lines.find((l) => l.account === code)?.amount_minor;
const suma = (p: Propuesta) => p.asiento.lines.reduce((a, l) => a + BigInt(l.amount_minor), 0n);

describe('[CAH.1.4f] el envío con descuento de la deuda del fondo', () => {
  it('el fondo recibe todo el ahorro; el banco pierde lo que salió y la deuda baja lo descontado', () => {
    const p = envioAlFondoDeCajaAhorro({ ...base, reembolso: '1000000' }, TESORERIA);
    expect(linea(p, 'FONDO_CAJA_AHORRO')).toBe('4244000');
    expect(linea(p, 'BANCO:STDR_2169')).toBe('-3244000');
    expect(linea(p, 'FONDO_CAJA_AHORRO_DEBE')).toBe('-1000000');
    expect(suma(p)).toBe(0n);
    expect(p.asiento.meta?.['reembolso']).toBe('1000000');
  });

  it('si el descuento cubre todo, no hay línea de banco ni hace falta movimiento', () => {
    const p = envioAlFondoDeCajaAhorro({ semana: '2027-01-02', cuentaBanco: '', centavos: '4244000', reembolso: '4244000' }, TESORERIA);
    expect(p.asiento.lines.map((l) => l.account).sort()).toEqual(['FONDO_CAJA_AHORRO', 'FONDO_CAJA_AHORRO_DEBE']);
    expect(linea(p, 'FONDO_CAJA_AHORRO_DEBE')).toBe('-4244000');
    expect(p.asiento.meta?.['origen']).toBe('reembolso');
    expect(suma(p)).toBe(0n);
  });

  it('⛔ sin descuento, el asiento es el de siempre: dos líneas y la misma huella', () => {
    const sin = envioAlFondoDeCajaAhorro(base, TESORERIA);
    const cero = envioAlFondoDeCajaAhorro({ ...base, reembolso: '0' }, TESORERIA);
    expect(sin.asiento.lines).toHaveLength(2);
    expect(cero.asiento.event_hash).toBe(sin.asiento.event_hash);
    expect(sin.asiento.meta?.['reembolso']).toBeUndefined();
  });

  it('⛔ la misma semana con OTRO descuento es otro hecho: otra huella', () => {
    const a = envioAlFondoDeCajaAhorro({ ...base, reembolso: '1000000' }, TESORERIA);
    const b = envioAlFondoDeCajaAhorro({ ...base, reembolso: '1000001' }, TESORERIA);
    expect(a.asiento.event_ref).toBe(b.asiento.event_ref);
    expect(a.asiento.event_hash).not.toBe(b.asiento.event_hash);
  });

  it('⛔ el descuento no puede pasar del ahorro ni ser negativo', () => {
    expect(() => envioAlFondoDeCajaAhorro({ ...base, reembolso: '4244001' }, TESORERIA)).toThrow(ReglaInvalida);
    expect(() => envioAlFondoDeCajaAhorro({ ...base, reembolso: '-1' }, TESORERIA)).toThrow(ReglaInvalida);
  });

  it('⛔ con descuento parcial, el envío dice qué salida del banco fue', () => {
    expect(() => envioAlFondoDeCajaAhorro({ semana: '2027-01-02', cuentaBanco: 'STDR 2169', centavos: '4244000', reembolso: '1000000' }, TESORERIA))
      .toThrow(/qué salida del banco/);
  });
});
