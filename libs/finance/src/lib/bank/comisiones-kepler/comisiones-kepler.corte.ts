import { toMxDateKey } from '@megadulces/platform-core';

/**
 * `[CB.62.38]` **El corte: desde cuándo cada cuenta la escribe la Suite.**
 *
 * ⭐ Vive en su propia pieza —y no dentro del escritor— porque desde `[CB.62.38]` lo necesitan **dos**:
 * el escritor, para no escribir atraso de Finanzas, y la consulta, para que el candado de «Finanzas tiene
 * un documento de ese día» **deje de frenar** después del corte. Tenerlo dos veces sería inventar el mismo
 * primitivo en dos fases (ADR-056), y la segunda copia es la que se olvida de arreglar.
 *
 * Todo acá es **puro**: se prueba sin base y sin Kepler.
 */


/** El dial de D3 de una cuenta: desde cuándo la escribe la Suite. */
export interface DialDeCuenta { account_label: string; comisiones_kepler_desde: string | null }

/**
 * ⛔⛔ **La fecha de D3 tal como la devuelve la base, convertida a `YYYY-MM-DD`.**
 *
 * `pg` entrega una columna `date` como **objeto `Date`**, no como texto. Esto estaba escrito
 * `String(valor).slice(0, 10)`, que sobre un `Date` da **`'Tue Nov 1'`** — y entonces
 * `'2026-11-17' < 'Tue Nov 1'` es **true** (`'2' < 'T'` en ASCII), así que TODO cargo quedaba como
 * «atraso de Finanzas» y **ninguna cuenta podía escribir jamás**, con un motivo que suena legítimo.
 *
 * Lo encontró el canario del 2026-11-26, no una prueba: las 9 de `dialDeD3Cierra` son puras y le
 * pasan strings, así que nunca cruzan la frontera base→código, que es donde estaba el defecto.
 *
 * `toMxDateKey` es el primitivo del repo para esto (ADR-056) y no desplaza el día por zona horaria.
 */
export function fechaDelDial(valor: Date | string | null | undefined): string | null {
  const k = toMxDateKey(valor);
  return k || null;
}

/**
 * ⭐ **D3, el dial que de verdad importa.** ¿Esta cuenta ya pasó a la Suite, y este cargo es posterior al cambio
 * de manos? Devuelve el motivo si no, `null` si pasa. Puro, para probarlo solo.
 *
 * Dos reglas, y las dos nacen de lo mismo —no escribir encima de Finanzas—:
 *  - una cuenta **sin fecha** la sigue capturando Finanzas: no se escribe nada de ella;
 *  - un cargo **anterior** a la fecha es atraso de Finanzas, no trabajo de la Suite. Sin esto, encender BBVA 4885
 *    habría escrito también el atraso que Finanzas tiene a medio capturar, que es justo lo que los tres candados
 *    intentan evitar.
 *
 * ⛔ Un día con cargos de DOS cuentas necesita que las dos hayan pasado: media cuenta no se escribe, porque el
 * gasto es uno solo y no se parte.
 */
export function dialDeD3Cierra(
  cargos: readonly { cuenta: string; fecha: string }[], diales: ReadonlyMap<string, DialDeCuenta>,
): string | null {
  for (const cuenta of [...new Set(cargos.map((c) => String(c.cuenta).trim()))]) {
    const desde = diales.get(cuenta)?.comisiones_kepler_desde ?? null;
    if (!desde) return `La cuenta ${cuenta} todavía la captura Finanzas: no tiene fecha de cambio de manos (D3)`;
    const antes = cargos.filter((c) => String(c.cuenta).trim() === cuenta && c.fecha < desde);
    if (antes.length) return `${antes.length} cargo(s) de la cuenta ${cuenta} son anteriores al cambio de manos (${desde}): son atraso de Finanzas`;
  }
  return null;
}
