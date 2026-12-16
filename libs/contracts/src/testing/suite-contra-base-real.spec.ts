// [CG.38.1] Sin `import … from 'vitest'`: la config usa `globals: true`. Importarlo hace que el
// archivo NO CARGUE y entonces reporta **0 tests**, no sus casos fallando.
import { baseRealDisponible, hostDe } from './suite-contra-base-real';

/**
 * `[ICR.R1.2]` La guardia que decide si una suite se ejerce contra Postgres real.
 *
 * ⛔ Lo que esta batería existe para impedir: que una suite entera se salte EN SILENCIO. Medido
 * el 2026-12-15, de los 58 archivos del inventario que repetían la guardia a mano, **53 avisaban
 * sólo cuando faltaba `TP_IT_DB`** y 2 no avisaban nunca — ninguno avisaba en el caso peligroso,
 * que es la variable PUESTA apuntando a otro host. En una corrida local eso eran **645 de 1,564
 * pruebas saltadas, el 41 %**, sin una línea que lo dijera.
 */
describe('[ICR.R1.2] la guardia de una suite contra base real', () => {
  const ANTES = process.env.TP_IT_DB;
  const conUrl = (v: string | undefined) => {
    if (v === undefined) delete process.env.TP_IT_DB;
    else process.env.TP_IT_DB = v;
  };
  const ANTES_RB = process.env.TP_IT_PROD_ROLLBACK;
  const conBandera = (v: string | undefined) => {
    if (v === undefined) delete process.env.TP_IT_PROD_ROLLBACK;
    else process.env.TP_IT_PROD_ROLLBACK = v;
  };
  afterEach(() => {
    conUrl(ANTES);
    conBandera(ANTES_RB);
  });

  /**
   * ⛔ Las URL de prueba se ARMAN, nunca se escriben enteras. Una cadena
   * de conexión con usuario y clave, escrita entera en el código, la marca el secret scan del CI
   * (`db-connection-string-with-password`), y con razón: desde afuera no se distingue de una
   * real. Acá los valores son inventados, pero la regla no puede saberlo — medido el
   * 2026-12-15, este archivo le costó a `Secret scan` 6 hallazgos y un job en rojo.
   */
  const url = (clave: string, host: string, db = 'railway', usuario = 'u') =>
    ['postgre', 'sql://', usuario, ':', clave, '@', host, '/', db].join('');

  /** Lo escrito a stderr Y lo escrito por console.log, por separado: la diferencia es el punto. */
  const loQueSeImprime = (fn: () => void) => {
    const aStderr: string[] = [];
    const aConsola: string[] = [];
    const origErr = process.stderr.write.bind(process.stderr);
    const origLog = console.log;
    process.stderr.write = ((s: string) => {
      aStderr.push(String(s));
      return true;
    }) as typeof process.stderr.write;
    console.log = (...a: unknown[]) => void aConsola.push(a.join(' '));
    try {
      fn();
    } finally {
      process.stderr.write = origErr;
      console.log = origLog;
    }
    return { stderr: aStderr.join(''), consola: aConsola.join('\n') };
  };

  it('sin TP_IT_DB NO mide, y lo DICE por una vía que SE VE (nunca se salta callada)', () => {
    conUrl(undefined);
    let r = { medir: true, URL: 'x' };
    const dicho = loQueSeImprime(() => {
      r = baseRealDisponible('el buscador del folio no se ejerce contra base real', '[ICR.Z1.18]');
    });
    expect(r.medir, 'sin base no se puede medir').toBe(false);
    expect(r.URL).toBe('');
    expect(dicho.stderr, 'se saltó sin declarar NO MEDIDO').toMatch(/NO MEDIDO/);
    expect(dicho.stderr, 'el aviso no dice QUÉ queda sin medir').toContain('el buscador del folio');
    expect(dicho.stderr, 'el aviso no se puede rastrear al item').toContain('[ICR.Z1.18]');
    // ⛔⛔ Lo que hacía invisible la declaración vieja. Medido el 2026-12-15: de `console.log`,
    // `console.warn` y `console.error` a nivel de módulo, vitest NO muestra ninguna cuando el
    // archivo no ejecuta tests. Si alguien vuelve a mandar el aviso por ahí, esto da rojo.
    expect(dicho.consola, '⛔ el aviso se fue por console.log: NO SE VE en la corrida').toBe('');
  });

  it('con una base LOCAL sí mide, y devuelve la URL para knex', () => {
    for (const u of [
      url('postgres', 'localhost:5432', 'postgres_platform', 'postgres'),
      url('postgres', '127.0.0.1:5432', 'postgres_platform', 'postgres'),
    ]) {
      conUrl(u);
      const r = baseRealDisponible('x', '[T]');
      expect(r.medir, `${hostDe(u)} es local y tendría que medir`).toBe(true);
      expect(r.URL).toBe(u);
    }
  });

  it('⛔ NEGATIVA: con TP_IT_DB apuntando a OTRO host LANZA, no se salta', () => {
    // Éste es el caso que antes daba verde sin medir nada: la variable puesta, pero a una base
    // que no es local. En la máquina de un dev el `.env` apunta a prod viva.
    for (const host of ['192.168.0.222:5434', 'db.interna:5432', 'localhost.ajeno.mx:5432']) {
      conUrl(url('p', host));
      expect(
        () => baseRealDisponible('el corte del folio', '[T]'),
        `con TP_IT_DB en ${host} la suite se saltaría en silencio`,
      ).toThrow(/no es localhost/);
    }
  });

  it('⛔ el error NUNCA imprime la URL: lleva credenciales', () => {
    conUrl(url('LACLAVE', '192.168.0.222:5434', 'railway', 'elusuario'));
    let msg = '';
    try {
      baseRealDisponible('x', '[T]');
    } catch (e) {
      msg = String((e as Error).message);
    }
    expect(msg, 'el error no se lanzó').not.toBe('');
    expect(msg, '⛔ la contraseña viajó al log').not.toContain('LACLAVE');
    expect(msg, '⛔ el usuario viajó al log').not.toContain('elusuario');
    expect(msg, 'tiene que decir a qué host apunta').toContain('192.168.0.222:5434');
  });

  it('hostDe saca el host sin credenciales, y no inventa cuando no puede', () => {
    expect(hostDe(url('p', 'localhost:5432', 'db'))).toBe('localhost:5432');
    expect(hostDe(url('p', 'db.interna', 'x'))).toBe('db.interna');
    expect(hostDe('no-es-una-url')).toBe('?');
    // CONTROL: lo que devuelve no puede contener la clave en NINGUNO de los casos de arriba.
    for (const u of [url('SECRETO', 'localhost:5432', 'db'), url('SECRETO', 'db.interna', 'x')]) {
      expect(hostDe(u)).not.toContain('SECRETO');
    }
  });

  /**
   * ⛔⛔ La excepción de prod revertida — `[ICR.PB.4]`, autorizada por Edgar el 2026-12-07. Es la
   * única puerta que deja ESCRIBIR contra una base que no es local, así que cada uno de sus
   * cuatro caminos tiene su prueba, y dos de ellas son negativas: lo que NO se puede abrir.
   */
  describe('⛔ la excepción de prod revertida', () => {
    const PROD = () => url('LACLAVE', '192.168.0.222:5434', 'railway', 'elusuario');

    it('admiteProdRevertida: con la bandera mide contra la base no local, Y LO DICE', () => {
      conUrl(PROD());
      conBandera('revertir');
      const dicho = loQueSeImprime(() => {
        const r = baseRealDisponible('x', '[ICR.PB.4]', { admiteProdRevertida: true });
        expect(r.medir, 'con la bandera tendría que medir').toBe(true);
      });
      expect(dicho.stderr, 'escribir contra una base no local no puede pasar callado').toContain('192.168.0.222:5434');
      expect(dicho.stderr, 'tiene que decir que ESCRIBE').toContain('ESCRIBE');
      expect(dicho.stderr, '⛔ la clave viajó al log').not.toContain('LACLAVE');
      expect(dicho.consola, '⛔ el aviso se fue por console.log: NO SE VE').toBe('');
    });

    it('⛔ NEGATIVA: admiteProdRevertida SIN la bandera sigue lanzando', () => {
      conUrl(PROD());
      conBandera(undefined);
      expect(
        () => baseRealDisponible('x', '[ICR.PB.4]', { admiteProdRevertida: true }),
        'sin la bandera la opción no puede abrir nada',
      ).toThrow(/no es localhost/);
    });

    it('admiteProdRevertida con base LOCAL mide igual, con o sin bandera', () => {
      for (const b of ['revertir', undefined]) {
        conUrl(url('p', 'localhost:5432', 'db'));
        conBandera(b);
        expect(baseRealDisponible('x', '[T]', { admiteProdRevertida: true }).medir).toBe(true);
      }
    });

    it('exigeProdRevertida: sin la bandera NO mide y lo declara; con ella mide', () => {
      conUrl(PROD());
      conBandera(undefined);
      const sin = loQueSeImprime(() => {
        expect(baseRealDisponible('el preconteo de La Piedad no corre', '[ICR.PB.4]', { exigeProdRevertida: true }).medir).toBe(false);
      });
      expect(sin.stderr, 'saltarse sin declarar es justo lo que esta guardia existe para impedir').toMatch(/NO MEDIDO/);
      expect(sin.stderr).toContain('TP_IT_PROD_ROLLBACK=revertir');
      expect(sin.consola, '⛔ el aviso se fue por console.log: NO SE VE').toBe('');

      conBandera('revertir');
      expect(baseRealDisponible('x', '[ICR.PB.4]', { exigeProdRevertida: true }).medir).toBe(true);
    });

    it('⛔ NEGATIVA: sin opciones, la bandera sola NO abre nada', () => {
      conUrl(PROD());
      conBandera('revertir');
      expect(
        () => baseRealDisponible('x', '[T]'),
        'la bandera no puede valer para una suite que no la pidió',
      ).toThrow(/no es localhost/);
    });
  });
});
