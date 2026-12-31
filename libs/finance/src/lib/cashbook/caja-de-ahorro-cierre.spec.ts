import { ReglaInvalida, cierreDeCajaDeAhorro, entregaDelCierreDeCajaDeAhorro, regresoDelFondoDeCajaAhorro, type Contexto, type Propuesta } from './reglas';

/**
 * `[CAH.1.5]` — **El cierre del ciclo en el libro** (Edgar, 2026-12-29).
 *
 * Lo que estos casos defienden:
 *  · el reparto sube el ahorro de cada socio y el fondo baja lo mismo: la suma cero sigue valiendo;
 *  · el regreso del fondo entra al banco de la empresa, le paga su deuda y el resto baja el fondo;
 *  · la entrega no crea deuda del fondo (el dinero ya lo regresó él), a diferencia de la baja;
 *  · cada asiento cuadra en cero y tiene UNA llave: nada se asienta dos veces.
 */
const TESORERIA: Contexto = { actor: { kind: 'persona', user_id: 'u-tesoreria' }, valueAt: '2027-12-20T12:00:00-06:00' };
const linea = (p: Propuesta, code: string) => p.asiento.lines.find((l) => l.account === code)?.amount_minor;
const suma = (p: Propuesta) => p.asiento.lines.reduce((a, l) => a + BigInt(l.amount_minor), 0n);

describe('[CAH.1.5] cierreDeCajaDeAhorro (el reparto)', () => {
  const partes = [{ empleado: '1', nombre: 'Uno', parte: '700' }, { empleado: '2', nombre: 'Dos', parte: '300' }, { empleado: '3', nombre: 'Tres', parte: '0' }];

  it('sube el ahorro de cada quien y el fondo baja lo mismo; quien no recibe no lleva línea', () => {
    const p = cierreDeCajaDeAhorro({ folio: 'CCA-2027', partes }, TESORERIA);
    expect(p.asiento.event_kind).toBe('cierre_caja_ahorro');
    expect([linea(p, 'AHORRO:1'), linea(p, 'AHORRO:2'), linea(p, 'AHORRO:3')]).toEqual(['700', '300', undefined]);
    expect(linea(p, 'FONDO_CAJA_AHORRO')).toBe('-1000');
    expect(suma(p)).toBe(0n);
    expect(p.asiento.event_ref).toBe('cah:cierre:CCA-2027');
  });

  it('⛔ la huella no depende del orden de las partes, y sí de los importes', () => {
    const a = cierreDeCajaDeAhorro({ folio: 'CCA-2027', partes }, TESORERIA);
    const b = cierreDeCajaDeAhorro({ folio: 'CCA-2027', partes: [...partes].reverse() }, TESORERIA);
    const c = cierreDeCajaDeAhorro({ folio: 'CCA-2027', partes: [{ ...partes[0], parte: '701' }, partes[1]] }, TESORERIA);
    expect(a.asiento.event_hash).toBe(b.asiento.event_hash);
    expect(a.asiento.event_hash).not.toBe(c.asiento.event_hash);
  });

  it('⛔ sin rendimiento, con negativos, repetidos o sin folio, no hay asiento', () => {
    expect(() => cierreDeCajaDeAhorro({ folio: 'CCA-2027', partes: [partes[2]] }, TESORERIA)).toThrow(/no hay rendimiento/);
    expect(() => cierreDeCajaDeAhorro({ folio: 'CCA-2027', partes: [{ ...partes[0], parte: '-1' }, partes[1]] }, TESORERIA)).toThrow(/negativa/);
    expect(() => cierreDeCajaDeAhorro({ folio: 'CCA-2027', partes: [partes[0], partes[0]] }, TESORERIA)).toThrow(/dos veces/);
    expect(() => cierreDeCajaDeAhorro({ folio: ' ', partes }, TESORERIA)).toThrow(ReglaInvalida);
  });
});

describe('[CAH.1.5] regresoDelFondoDeCajaAhorro', () => {
  const base = { folio: 'CCA-2027', cuentaBanco: 'STDR 2169', referencia: 'SPEI 1' };

  it('entra al banco, salda la deuda del fondo con la empresa y el resto queda para entregar, sin tocar el espejo', () => {
    const p = regresoDelFondoDeCajaAhorro({ ...base, centavos: '10000', deuda: '2500' }, TESORERIA);
    expect(linea(p, 'BANCO:STDR_2169')).toBe('10000');
    expect(linea(p, 'FONDO_CAJA_AHORRO_DEBE')).toBe('-2500');
    expect(linea(p, 'FONDO_CAJA_AHORRO_REGRESO')).toBe('-7500');
    expect(linea(p, 'FONDO_CAJA_AHORRO')).toBeUndefined();
    expect(suma(p)).toBe(0n);
    expect(p.asiento.event_ref).toBe('cah:regreso:CCA-2027');
  });

  it('sin deuda no toca la deuda; si todo es deuda no toca el fondo', () => {
    expect(regresoDelFondoDeCajaAhorro({ ...base, centavos: '10000', deuda: '0' }, TESORERIA).asiento.lines.map((l) => l.account).sort())
      .toEqual(['BANCO:STDR_2169', 'FONDO_CAJA_AHORRO_REGRESO']);
    expect(regresoDelFondoDeCajaAhorro({ ...base, centavos: '10000', deuda: '10000' }, TESORERIA).asiento.lines.map((l) => l.account).sort())
      .toEqual(['BANCO:STDR_2169', 'FONDO_CAJA_AHORRO_DEBE']);
  });

  it('si la empresa retuvo más de lo que se entrega, el fondo regresa menos que su deuda y REGRESO queda a su favor', () => {
    const p = regresoDelFondoDeCajaAhorro({ ...base, centavos: '100', deuda: '101' }, TESORERIA);
    expect([linea(p, 'BANCO:STDR_2169'), linea(p, 'FONDO_CAJA_AHORRO_DEBE'), linea(p, 'FONDO_CAJA_AHORRO_REGRESO')]).toEqual(['100', '-101', '1']);
    expect(suma(p)).toBe(0n);
    // Sin nada que transferir: sólo se salda la deuda con lo retenido, sin banco ni referencia.
    const q = regresoDelFondoDeCajaAhorro({ ...base, cuentaBanco: '', referencia: '', centavos: '0', deuda: '300' }, TESORERIA);
    expect(q.asiento.lines.map((l) => l.account).sort()).toEqual(['FONDO_CAJA_AHORRO_DEBE', 'FONDO_CAJA_AHORRO_REGRESO']);
  });

  it('⛔ un importe negativo, nada que asentar, sin cuenta o sin referencia, no se asienta', () => {
    expect(() => regresoDelFondoDeCajaAhorro({ ...base, centavos: '100', deuda: '-1' }, TESORERIA)).toThrow(/negativos/);
    expect(() => regresoDelFondoDeCajaAhorro({ ...base, centavos: '0', deuda: '0' }, TESORERIA)).toThrow(/nada que asentar/);
    expect(() => regresoDelFondoDeCajaAhorro({ ...base, cuentaBanco: '', centavos: '100', deuda: '0' }, TESORERIA)).toThrow(/testigo/);
    expect(() => regresoDelFondoDeCajaAhorro({ ...base, referencia: ' ', centavos: '100', deuda: '0' }, TESORERIA)).toThrow(/referencia/);
  });
});

describe('[CAH.1.5] entregaDelCierreDeCajaDeAhorro', () => {
  const base = { folio: 'CCA-2027', empleado: '1234', nombre: 'Persona', cuentaBanco: 'STDR 2169', referencia: 'SPEI 9' };

  it('⭐ cobra el préstamo de su cuenta y le transfiere el resto, SIN deuda del fondo con la empresa', () => {
    const p = entregaDelCierreDeCajaDeAhorro({ ...base, compensado: '200', entregado: '800' }, TESORERIA);
    expect(p.asiento.event_kind).toBe('entrega_cierre_ahorro');
    expect(linea(p, 'AHORRO:1234')).toBe('-1000');
    expect(linea(p, 'PRESTAMO_AHORRO:1234')).toBe('200');
    expect(linea(p, 'FONDO_CAJA_AHORRO')).toBe('800');
    expect(linea(p, 'BANCO:STDR_2169')).toBe('-800');
    expect(linea(p, 'FONDO_CAJA_AHORRO_REGRESO')).toBe('800');
    expect(linea(p, 'FONDO_CAJA_AHORRO_DEBE')).toBeUndefined();
    expect(suma(p)).toBe(0n);
    expect(p.asiento.event_ref).toBe('cah:cierre:CCA-2027:1234');
  });

  it('si todo se va al préstamo, no hay banco', () => {
    const p = entregaDelCierreDeCajaDeAhorro({ ...base, cuentaBanco: '', referencia: '', compensado: '500', entregado: '0' }, TESORERIA);
    expect(p.asiento.lines.map((l) => l.account).sort()).toEqual(['AHORRO:1234', 'PRESTAMO_AHORRO:1234']);
  });

  it('⛔ sin cuenta, sin referencia, sin importe o en negativo no sale nada', () => {
    expect(() => entregaDelCierreDeCajaDeAhorro({ ...base, cuentaBanco: ' ', compensado: '0', entregado: '1' }, TESORERIA)).toThrow(/testigo/);
    expect(() => entregaDelCierreDeCajaDeAhorro({ ...base, referencia: '', compensado: '0', entregado: '1' }, TESORERIA)).toThrow(/referencia/);
    expect(() => entregaDelCierreDeCajaDeAhorro({ ...base, compensado: '0', entregado: '0' }, TESORERIA)).toThrow(/nada que asentar/);
    expect(() => entregaDelCierreDeCajaDeAhorro({ ...base, compensado: '-1', entregado: '2' }, TESORERIA)).toThrow(/negativos/);
  });
});
