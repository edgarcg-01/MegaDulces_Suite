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
 * ⛔⛔ La ÚNICA excepción al rojo de arriba, y existe porque la autorizó Edgar el 2026-12-07
 * («yo apruebo que se use prod») para el preconteo de bodega `[ICR.PB.4]`: con
 * `TP_IT_PROD_ROLLBACK=revertir` la suite corre también contra una base que NO es local, TODO
 * en UNA transacción que se revierte y fuera de horario hábil.
 *
 * Son dos permisos distintos y no se confunden:
 *
 * | Opción | Qué hace | Para qué suite |
 * |---|---|---|
 * | `admiteProdRevertida` | local SIEMPRE mide; una base no local mide **sólo** con la bandera, y si no, LANZA | la que corre en local y además puede ir a prod |
 * | `exigeProdRevertida` | mide **sólo** con la bandera; sin ella NO mide y lo declara, nunca lanza | la que sólo tiene sentido contra prod |
 *
 * ⛔ Ninguna de las dos abre nada nuevo: sin la bandera, el comportamiento es exactamente el de
 * arriba. Y cuando la bandera sí está, se **declara en voz alta por stderr** contra qué host se
 * va a escribir — antes eso pasaba sin una sola línea.
 */
export interface OpcionesBaseReal {
  /**
   * `[CAH.2.2]` De qué variable de entorno sale la URL. Por omisión `TP_IT_DB`. Como atajo, el 3er
   * parámetro acepta directamente el NOMBRE de la variable: `baseRealDisponible(q, e, 'CAH_IT_DB')`.
   */
  variable?: string;
  /** Una base no local se acepta con `TP_IT_PROD_ROLLBACK=revertir`; sin la bandera, lanza. */
  admiteProdRevertida?: boolean;
  /** La suite SÓLO corre con `TP_IT_PROD_ROLLBACK=revertir`; sin la bandera, no mide y lo declara. */
  exigeProdRevertida?: boolean;
}

/**
 * @param queNoSeMide Qué queda sin medir, EN LA FRASE COMPLETA que irá tras «sin TP_IT_DB,» —
 *   «el buscador del folio no se ejerce contra base real», «la simulación no corre». Se imprime
 *   tal cual, sin recortarle nada, para que el aviso sirva leído suelto en el log.
 * @param etiqueta Código del tracker, para poder rastrear el aviso.
 * @param opciones El NOMBRE de la variable de entorno (atajo de `[CAH.2.2]`) o un
 *   `OpcionesBaseReal`. Las dos formas conviven a propósito: `[CAH.2.2]` ya llamaba con el
 *   nombre suelto y ese contrato no se rompe.
 */
export function baseRealDisponible(
  queNoSeMide: string,
  etiqueta?: string,
  opciones: string | OpcionesBaseReal = {},
): BaseReal {
  const o: OpcionesBaseReal = typeof opciones === 'string' ? { variable: opciones } : opciones;
  const variable = o.variable ?? 'TP_IT_DB';
  const URL = process.env[variable] ?? '';
  const marca = etiqueta ? `${etiqueta} ` : '';
  const revertida = process.env.TP_IT_PROD_ROLLBACK === 'revertir';
  const avisoDeEscritura = (): void =>
    void process.stderr.write(
      `${marca}⚠️ corriendo contra «${hostDe(URL)}» con TP_IT_PROD_ROLLBACK=revertir: ESCRIBE, en una transacción que se revierte.\n`,
    );

  if (URL && o.exigeProdRevertida) {
    if (!revertida) {
      process.stderr.write(`${marca}NO MEDIDO: sin TP_IT_PROD_ROLLBACK=revertir, ${queNoSeMide}.\n`);
      return { medir: false, URL };
    }
    avisoDeEscritura();
    return { medir: true, URL };
  }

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
    if (o.admiteProdRevertida && revertida) {
      avisoDeEscritura();
      return { medir: true, URL };
    }
    throw new Error(
      `${marca}${variable} apunta a «${hostDe(URL)}», que no es localhost ni 127.0.0.1.\n` +
        `Estas pruebas ESCRIBEN: contra esa base no se corren.\n` +
        `Antes esto se saltaba en silencio y la corrida se leía verde; ahora es un rojo a propósito.\n` +
        `Para saltarlas, quita ${variable} del entorno; para correrlas, apúntala a un Postgres local.`,
    );
  }
  return { medir: true, URL };
}
