import { identidadDeEnvioAlFondo } from './identidad';
import { envioAlFondoDeCajaAhorro, type Contexto } from './reglas';

/**
 * `[CAH.1.1b]` R1 · **El envío lleva el movimiento del banco que lo atestigua.**
 *
 * Desde noviembre de 2026 el envío al fondo sale como un cheque cobrado en efectivo cuyo concepto
 * no dice qué es: lo único que lo liga a su semana es la persona de Tesorería que lo une. Si la
 * huella no incluyera el movimiento, unir la semana a OTRO cheque del mismo importe devolvería el
 * asiento viejo en silencio, y el libro diría que salió por un cheque que no es.
 */
const TESORERIA: Contexto = {
  actor: { kind: 'persona', user_id: 'u-tesoreria' },
  valueAt: '2026-11-11T12:00:00-06:00',
};
const base = { semana: '2026-10-31', cuentaBanco: 'STDR 2169', centavos: '4244000' };

describe('[CAH.1.1b] R1 el envío y su movimiento del banco', () => {
  it('⛔ la misma semana unida a OTRO movimiento tiene otra huella: el libro la detiene', () => {
    const a = envioAlFondoDeCajaAhorro({ ...base, movimiento: 'm-1' }, TESORERIA);
    const b = envioAlFondoDeCajaAhorro({ ...base, movimiento: 'm-2' }, TESORERIA);
    expect(a.asiento.event_ref).toBe(b.asiento.event_ref);
    expect(a.asiento.event_hash).not.toBe(b.asiento.event_hash);
  });

  it('el mismo movimiento repetido es el mismo hecho: no duplica', () => {
    const a = envioAlFondoDeCajaAhorro({ ...base, movimiento: 'm-1' }, TESORERIA);
    const b = envioAlFondoDeCajaAhorro({ ...base, movimiento: 'm-1' }, TESORERIA);
    expect(a.asiento.event_hash).toBe(b.asiento.event_hash);
  });

  it('el movimiento viaja en meta, para encontrarlo desde el asiento', () => {
    const p = envioAlFondoDeCajaAhorro({ ...base, movimiento: 'm-1' }, TESORERIA);
    expect(p.asiento.meta?.['movimiento']).toBe('m-1');
  });

  it('sin movimiento, la huella es la de antes (nada de lo ya escrito cambia de identidad)', () => {
    const sin = identidadDeEnvioAlFondo({ semana: base.semana, centavos: base.centavos });
    expect(envioAlFondoDeCajaAhorro(base, TESORERIA).asiento.event_hash).toBe(sin.event_hash);
    expect(envioAlFondoDeCajaAhorro(base, TESORERIA).asiento.meta?.['movimiento']).toBeUndefined();
  });

  it('la versión viaja: un envío deshecho se vuelve a registrar como versión 2', () => {
    expect(envioAlFondoDeCajaAhorro({ ...base, movimiento: 'm-1', version: 2 }, TESORERIA).asiento.event_version).toBe(2);
  });
});
