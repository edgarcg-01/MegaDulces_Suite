/**
 * `[ICR.R1.2]` La guardia de una suite que necesita Postgres real — en un solo lugar.
 *
 * ⛔ El problema que resuelve, medido el 2026-12-15: 144 archivos del repo repetían
 *
 *     const URL = process.env.TP_IT_DB ?? '';
 *     const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
 *     const suite = URL && local ? describe : describe.skip;
 *     if (!URL) console.log('NO MEDIDO: …');
 *
 * y esa declaración cubre UN solo caso de los dos. De los 58 del inventario, **53 avisaban
 * sólo cuando faltaba `TP_IT_DB`** y 2 no avisaban nunca; ninguno avisaba cuando la variable
 * SÍ estaba pero apuntaba a otro host. Ése es justo el caso peligroso: en la máquina de un dev
 * el `.env` apunta a **prod viva**, así que una suite entera se saltaba en silencio y la
 * corrida se leía verde. Medido en una corrida local: **645 de 1,564 pruebas saltadas, el
 * 41 %, sin una sola línea que lo dijera**. (En el CI sí corren: ahí `TP_IT_DB` es
 * `127.0.0.1` y se salta 1 de 1,563.)
 *
 * Las dos situaciones NO son la misma y por eso no terminan igual:
 *
 * | Situación | Qué significa | Qué pasa |
 * |---|---|---|
 * | sin `TP_IT_DB` | normal: nadie pidió medir contra base | `medir: false`, **declarando NO MEDIDO** |
 * | `TP_IT_DB` a otro host | **error de configuración**, y el host puede ser prod | **lanza** |
 *
 * Lo segundo es un rojo a propósito: un salto silencioso con la variable puesta es
 * indistinguible de «todo bien», y es así como una suite entera deja de medir sin que nadie
 * se entere.
 *
 * ⚠️ No devuelve `describe` a propósito: ese global sólo existe dentro de un archivo de
 * pruebas, y este módulo no lo es. El spec decide con `medir`:
 *
 *     const { medir, URL } = baseRealDisponible('el buscador del folio', '[ICR.Z1.18]');
 *     const suite = medir ? describe : describe.skip;
 *
 * ⛔ Nunca se imprime la URL: lleva credenciales. Sólo el host.
 */

const PATRON_LOCAL = /@(localhost|127\.0\.0\.1):\d+\//;

/** El host (y puerto) de una URL de Postgres, SIN credenciales. `?` si no se puede leer. */
export function hostDe(url: string): string {
  const m = /@([^@/:]+)(?::(\d+))?\//.exec(url);
  if (!m) return '?';
  return m[2] ? `${m[1]}:${m[2]}` : m[1];
}

export interface BaseReal {
  /** `true` sólo si hay una `TP_IT_DB` que apunta a localhost. */
  medir: boolean;
  /** La URL tal cual, para pasársela a knex. Vacía si no hay. */
  URL: string;
}

/**
 * @param queNoSeMide Qué queda sin medir, EN LA FRASE COMPLETA que irá tras «sin TP_IT_DB,» —
 *   «el buscador del folio no se ejerce contra base real», «la simulación no corre». Se imprime
 *   tal cual, sin recortarle nada, para que el aviso sirva leído suelto en el log.
 * @param etiqueta Código del tracker, para poder rastrear el aviso.
 * @param variable `[CAH.2.2]` De qué variable sale la URL. Por omisión `TP_IT_DB`; las pruebas del job
 *   `caja-db` leen `CAJA_TEST_DB_URL` (el rol de la app) y alguna necesita además otra conexión para
 *   sembrar lo que la app no escribe. La MISMA decisión para todas, en vez de una guardia copiada a mano.
 */
export function baseRealDisponible(queNoSeMide: string, etiqueta?: string, variable = 'TP_IT_DB'): BaseReal {
  const URL = process.env[variable] ?? '';
  const marca = etiqueta ? `${etiqueta} ` : '';

  if (!URL) {
    // ⛔⛔ `process.stderr.write`, NO `console.log`. Medido el 2026-12-15 con un spec que
    // imprimió por cinco vías a nivel de módulo: de `console.log`, `console.warn` y
    // `console.error` **no se ve ninguna**, porque vitest las intercepta y un archivo que no
    // ejecuta ningún test no las muestra. Sólo `process.stdout.write` y `process.stderr.write`
    // llegan a la salida. Los 58 archivos del inventario declaraban con `console.log`: la
    // declaración estaba escrita en el código y era **invisible** para quien corría las
    // pruebas — 645 saltadas sin una línea en pantalla, que se leen como verde.
    process.stderr.write(`${marca}NO MEDIDO: sin ${variable}, ${queNoSeMide}.\n`);
    return { medir: false, URL };
  }
  if (!PATRON_LOCAL.test(URL)) {
    throw new Error(
      `${marca}${variable} apunta a «${hostDe(URL)}», que no es localhost ni 127.0.0.1.\n` +
        `Estas pruebas ESCRIBEN: contra esa base no se corren.\n` +
        `Antes esto se saltaba en silencio y la corrida se leía verde; ahora es un rojo a propósito.\n` +
        `Para saltarlas, quita ${variable} del entorno; para correrlas, apúntala a un Postgres local.`,
    );
  }
  return { medir: true, URL };
}
