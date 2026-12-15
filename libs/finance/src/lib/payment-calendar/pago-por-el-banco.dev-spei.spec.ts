import { RX_DEVOLUCION, sqlDescargaNoDevuelta, sqlLibroNoDevuelta } from './pago-por-el-banco.sql';

/**
 * `[PGP.260]` **«DEV.SPEI…» es una devolución.** El 8 y el 11-dic el banco devolvió dos SPEI el mismo día que salieron, con
 * el concepto pegado a la causa («DEV.SPEICUENTA CANCELADA…», «DEV.SPEIESTRUCTURA INF ADIC…»). La regla no los reconocía:
 * `pagarPorElBanco` tomó las salidas como pagos y la Suite escribió sus `X-D-26` en Kepler.
 *
 * Los textos son los del libro y la descarga del banco en prod (leídos el 2026-12-14), con los números de cuenta y los
 * nombres cambiados: el testigo es la forma del concepto, no la persona. La regla corre en Postgres con `~*`; la misma
 * expresión se midió allí antes de este cambio (19 → 22 devoluciones del libro desde el 1-sep; 0 salidas «DEV SPEI»).
 */
const esDevolucion = (concepto: string) => new RegExp(RX_DEVOLUCION, 'i').test(concepto);

describe('[PGP.260] la devolución que el banco escribe «DEV SPEI»', () => {
  it('⭐ las dos devoluciones del 8 y el 11-dic, tal como las trae el banco', () => {
    expect(esDevolucion('DEV.SPEICUENTA CANCELADA REFERENCIA: 081226')).toBe(true);
    expect(esDevolucion('DEV.SPEIESTRUCTURA INF ADIC INREFERENCIA: 111226')).toBe(true);
  });

  it('las que captura una persona en el libro: con espacio, con punto o entre paréntesis', () => {
    for (const c of ['DEV SPEI (PAGO POR ERROR A UNA PERSONA)', 'Dev Spei Proveedor', 'Dev. Spei Proveedor', 'Dev Spei- Persona', 'Dev Spei',
      'Una Persona (DEV SPEI ANTICIPO)']) {
      expect(esDevolucion(c)).toBe(true);
    }
  });

  it('⛔ control: la salida de esos mismos pagos y otras entradas NO son devolución', () => {
    for (const c of [
      'COMPRA ORDEN DE PAGO SPEI 081226 =REFERENCIA CTA/CLABE: 000000000000000000, BXI SPEI BCO:021 BENEF:Proveedor SA',
      'SPEI RECIBIDOBAJIO/0000000000 030 0000000',
      'PAGO CUENTA DE TERCERO/ 0000000000',
      'SPEI ENVIADO CITI MEXICO/0000000000 124 000000000000',
      'DEVENGO DE INTERESES',
    ]) {
      expect(esDevolucion(c)).toBe(false);
    }
  });

  it('⛔ el patrón no lleva «?»: va dentro de consultas que corren con los «?» de knex como parámetros', () => {
    expect(RX_DEVOLUCION).not.toContain('?');
  });

  it('el libro y la descarga descartan la salida devuelta con ESTE patrón', () => {
    expect(sqlLibroNoDevuelta('b')).toContain(`~* '${RX_DEVOLUCION}'`);
    expect(sqlDescargaNoDevuelta('s')).toContain(`~* '${RX_DEVOLUCION}'`);
  });
});
