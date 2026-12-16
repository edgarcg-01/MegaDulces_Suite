import knexLib from 'knex';
import { SQL_PISTAS_DE_CUENTA } from './supplier-payment-accounts.service';

/**
 * `[PGP.262]` **La pista no puede convertirse en la cuenta.**
 *
 * ⛔ Por qué existe. Edgar eligió el 2026-12-16, entre tres caminos, que la pantalla **muestre con
 * qué cuenta ya se le pagó a un proveedor, sin proponerla**: quien da de alta sigue tecleando la
 * CLABE mirando el comprobante, y los cuatro dígitos le sirven para verificar lo que tecleó. Toda
 * esa decisión descansa en un detalle de una línea del SQL —`right(b.cuenta, 4)`— que nadie va a
 * recordar dentro de seis meses. Un `b.cuenta AS cuenta` agregado de buena fe para «debuggear»
 * manda la cuenta entera al navegador y convierte la pista en una propuesta, **sin que nada se
 * ponga rojo y sin que la pantalla cambie de aspecto**.
 *
 * ⭐ Esta prueba no necesita base: lee la constante y el formateador de knex, que es donde vive
 * la decisión.
 */
describe('[PGP.262] la pista publica cuatro dígitos, nunca la cuenta', () => {
  const knex = knexLib({ client: 'pg' });

  /**
   * ⛔ El recorte es una afirmación, así que se comprueba antes de usarlo: si `lastIndexOf` o
   * `indexOf` fallaran, `slice` devolvería el SQL entero o una cadena vacía y el control pasaría
   * a medir cualquier cosa — en los dos casos **en verde**.
   */
  const proyeccionFinal = (sql: string): string => {
    const i = sql.lastIndexOf('SELECT DISTINCT ON');
    const j = sql.indexOf('FROM buenas b', i);
    expect(i).toBeGreaterThan(0);
    expect(j).toBeGreaterThan(i);
    const corte = sql.slice(i, j);
    expect(corte).toContain('AS ultimos4');
    expect(corte).not.toContain('WITH ligados');
    return corte;
  };

  /** El control, en una función, para poder correrlo también contra el SQL mutado. */
  const exponeLaCuenta = (sql: string): boolean =>
    /\bb\.cuenta\b/.test(proyeccionFinal(sql).split('right(b.cuenta, 4)').join(''));

  it('formatea con su único binding, el tenant', () => {
    const out = knex.raw(SQL_PISTAS_DE_CUENTA, ['00000000-0000-0000-0000-00000000d01c']).toSQL();
    expect(out.bindings).toEqual(['00000000-0000-0000-0000-00000000d01c']);
  });

  it('no conserva marcadores $n de Postgres, que knex no cuenta', () => {
    expect(SQL_PISTAS_DE_CUENTA).not.toMatch(/\$\d/);
  });

  it('⛔ lo único que sale de la cuenta son sus últimos 4 dígitos', () => {
    expect(exponeLaCuenta(SQL_PISTAS_DE_CUENTA)).toBe(false);
  });

  /**
   * ⛔ **La prueba negativa.** Sin ella, el control de arriba sería una intención: una regex que
   * no casa nunca también devuelve `false`. Acá se reproduce exactamente el cambio peligroso y se
   * exige el rojo.
   */
  it('⛔ y el control SÍ se pone rojo si alguien publica la cuenta entera', () => {
    const mutado = SQL_PISTAS_DE_CUENTA.replace('right(b.cuenta, 4)', 'b.cuenta');
    expect(mutado).not.toEqual(SQL_PISTAS_DE_CUENTA);
    expect(exponeLaCuenta(mutado)).toBe(true);
  });

  it('sólo cuenta comprobantes validados y ligados a un pago real del ERP', () => {
    expect(SQL_PISTAS_DE_CUENTA).toContain("p.status = 'validado'");
    expect(SQL_PISTAS_DE_CUENTA).toContain('JOIN analytics.erp_supplier_payments e');
    expect(SQL_PISTAS_DE_CUENTA).toContain('e.folio = p.folio');
  });

  /**
   * ⭐ Medido el 2026-12-16 en prod: de 873 lecturas validadas, **14 traen la cuenta a medias**.
   * Sin este piso, esas 14 darían cuatro dígitos con la misma pinta que los buenos — un rótulo
   * que afirma lo que no es (ley 12).
   */
  it('descarta las lecturas a medias: pide 10 dígitos o más', () => {
    expect(SQL_PISTAS_DE_CUENTA).toContain('length(cuenta) >= 10');
  });
});
