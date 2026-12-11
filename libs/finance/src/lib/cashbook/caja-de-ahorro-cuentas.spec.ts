import { CUENTA } from '@megadulces/contracts';

/**
 * `[CAH.0.3]` — **Las dos cuentas de la caja de ahorro, y por qué son dos.**
 *
 * El hallazgo que abrió este item: `cashbook_cuenta_fisica_no_negativa` obliga, para `custodia`,
 * `allows_negative = false`; y `cashbook_saldo_no_negativo` lo vuelve a exigir sobre el saldo. Un
 * préstamo deja a la persona debiendo, así que **ahorro y préstamo no pueden compartir cuenta**:
 * el primer préstamo mayor al ahorrado violaría el CHECK y el asiento se caería.
 *
 * Los casos que importan son los negativos: si alguien «simplifica» a una sola cuenta, o le pone
 * `allows_negative` al ahorro para que quepa el préstamo, esto se pone rojo antes de que la base
 * lo rechace en prod.
 *
 * ⚠️ Lo que este archivo NO prueba: que la base acepte estas formas. Eso se ejerce contra Postgres
 * real en `caja-de-ahorro-cuentas.libro-real.spec.ts`, porque leer un CHECK no es ejercerlo.
 *
 * Sin nombres ni importes: este repositorio es público.
 */
describe('[CAH.0.3] las cuentas de la caja de ahorro', () => {
  const EMP = 'E0123';
  const ahorro = CUENTA.cajaDeAhorro(EMP, 'Persona de prueba');
  const prestamo = CUENTA.prestamoDeCajaDeAhorro(EMP, 'Persona de prueba');

  it('el ahorro es custodia y NUNCA negativa — lo exige cashbook_cuenta_fisica_no_negativa', () => {
    expect(ahorro.class).toBe('custodia');
    expect(ahorro.allows_negative).toBe(false);
  });

  it('el préstamo admite saldo, va aparte y es por_rendir', () => {
    expect(prestamo.class).toBe('por_rendir');
    expect(prestamo.allows_negative).toBe(true);
  });

  // ── la negativa que define el item ───────────────────────────────────────────
  it('⛔ NO son la misma cuenta: compartirla rompería el CHECK al primer préstamo', () => {
    expect(prestamo.code).not.toBe(ahorro.code);
  });

  it('⛔ ninguna de las dos se confunde con CUSTODIA:, que significa lo contrario', () => {
    const custodiaCaos = CUENTA.custodia(EMP, 'Persona de prueba');
    expect(ahorro.code).not.toBe(custodiaCaos.code);
    expect(prestamo.code).not.toBe(custodiaCaos.code);
    expect(ahorro.witness).not.toBe(custodiaCaos.witness);
  });

  it('⛔ una cuenta custodia con allows_negative sería rechazada por la base: el contrato no la produce', () => {
    const custodias = [ahorro, CUENTA.custodia(EMP, 'x')];
    for (const c of custodias) {
      const violaElCheck = (c.class === 'custodia' || c.class === 'fisica' || c.class === 'transito') && c.allows_negative;
      expect(violaElCheck).toBe(false);
    }
  });

  it('las dos tienen titular empleado, y el titular es el código de nómina sin tocar', () => {
    expect(ahorro.holder_kind).toBe('empleado');
    expect(prestamo.holder_kind).toBe('empleado');
    expect(ahorro.holder_ref).toBe(EMP);
    expect(prestamo.holder_ref).toBe(EMP);
  });

  it('cada una dice contra qué se arbitra, y no es el mismo concepto', () => {
    expect(ahorro.witness).toContain('056');
    expect(prestamo.witness).toContain('057');
  });

  it('el código cabe en el formato que exige la base, con las formas reales de código de nómina', () => {
    // Medidos en prod el 2026-12-10: los 149 ahorradores de 2026 tienen estas tres formas.
    for (const emp of ['E0123', '000013', 'SA0116']) {
      for (const c of [CUENTA.cajaDeAhorro(emp, 'x'), CUENTA.prestamoDeCajaDeAhorro(emp, 'x')]) {
        expect(c.code).toMatch(/^[A-Z][A-Z0-9_:.-]*$/);
      }
    }
  });

  it('pedir la misma cuenta dos veces da exactamente la misma forma', () => {
    expect(CUENTA.cajaDeAhorro(EMP, 'Persona de prueba')).toEqual(ahorro);
  });

  it('⛔ ninguna lleva piezas: cashbook_cuenta_piezas_solo_fisica lo prohíbe fuera de fisica', () => {
    expect(ahorro.tracks_pieces).toBe(false);
    expect(prestamo.tracks_pieces).toBe(false);
  });
});
