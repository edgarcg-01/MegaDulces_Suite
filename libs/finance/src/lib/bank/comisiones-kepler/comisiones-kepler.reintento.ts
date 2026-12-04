/**
 * `[CB.62.35]` C1 — **El reintento tiene freno, y lo que se agota se DECLARA con dueño.**
 *
 * ⛔ **El defecto que arregla, medido en prod el 2026-12-04:** la bitácora
 * `finance.bank_commission_kepler_days` nació con una columna `next_at` **y hasta con su índice**
 * `(tenant_id, estado, next_at)` — y **ningún renglón de código la escribía ni la leía nunca**. El
 * resultado: los cuatro días detenidos tenían `next_at` en NULL y entre **22 y 26 intentos**,
 * porque el motor los volvía a reclamar cada 60 s para siempre. Dos de ellos **no pueden cuadrar
 * solos** (el ODS dice $457.98 y Kepler $581.91; el ODS dice 2026-11-28 y Kepler 2026-11-30): sin
 * tope, su reintento no tiene final.
 *
 * ⭐ **Y con D3 firmada («finanzas ya no se encarga de esto, sólo observa»), agotar los intentos NO
 * puede terminar en «lo reintenta una persona»**: nadie va a entrar a reintentarlo. Termina en un
 * día **declarado**, que dice **a quién espera**. Es lo que `[CB.62.42]` publica en la pantalla.
 *
 * ⚠️ **Deuda con nombre (ADR-056, `[CB.62.43]`):** el carril de vales ya tiene esta misma política
 * dentro de `expense-proofs/comprobacion-kepler/comprobacion-gasto.service.ts`
 * (`ESPERAS_GASTO_MIN`), sin extraer. Ésta es la **segunda copia**, con una diferencia de fondo —
 * allá el final es `stuck`/«lo reintenta una persona», acá es `declarado`/«espera a X» — así que no
 * se podían unificar sin decidir cuál gana. Unificarlas en `libs/` queda como item propio.
 *
 * Todo lo de este archivo es **puro**: se prueba sin base y sin Kepler.
 */

/**
 * Minutos de espera antes de cada reintento. El índice es el número de intentos YA gastados.
 * Agotada la escalera, el día ya no se reintenta solo: se **declara**.
 */
export const ESPERAS_COMISION_MIN = [5, 15, 60, 60, 60, 60] as const;

/** Cuántos intentos admite un día antes de declararse. */
export const TOPE_INTENTOS = ESPERAS_COMISION_MIN.length;

/** El estado terminal de un día que agotó sus intentos: no se reintenta, espera a alguien con nombre. */
export const ESTADO_DECLARADO = 'declarado';

/**
 * Minutos hasta el siguiente intento, según los que ya se gastaron.
 * `null` = **ya no hay siguiente**: el día se declara.
 */
export function esperaDelIntento(intentos: number): number | null {
  if (!Number.isFinite(intentos) || intentos < 1) return ESPERAS_COMISION_MIN[0];
  return ESPERAS_COMISION_MIN[Math.trunc(intentos) - 1] ?? null;
}

/**
 * La escalera, como una expresión SQL sobre la columna `intentos` de la propia fila.
 * Devuelve minutos, o `NULL` cuando se agotó — y `make_interval(mins => NULL)` es `NULL`, así que
 * `next_at` queda en NULL justo cuando el día deja de reintentarse. **Una sola fuente de verdad**:
 * sale del mismo arreglo que `esperaDelIntento`.
 */
export function escaleraSql(columna = 'intentos'): string {
  const casos = ESPERAS_COMISION_MIN.map((min, i) => `WHEN ${i + 1} THEN ${min}`).join(' ');
  return `(CASE ${columna} ${casos} ELSE NULL END)`;
}

/**
 * A quién espera un día que ya no se reintenta solo. **Sale del motivo**, que es lo único que el
 * motor sabe. ⛔ Nunca devuelve «Finanzas»: con D3 Finanzas observa, no opera.
 *
 * ⭐ Su prueba verifica que devuelve dueños **distintos** para motivos distintos: un clasificador
 * que siempre contesta lo mismo no clasificó nada.
 */
export function duenoDelDiaDeclarado(motivo: string): string {
  const m = (motivo ?? '').toLowerCase();
  if (/permission denied|no tiene permisos|\bgrant\b|kdc\d/.test(m)) return 'Sistemas (el GRANT de Kepler de esa sucursal)';
  if (/tope|l[ií]mite diario/.test(m)) return 'el carril de escritura (tope diario del servidor)';
  // Medido en prod el 2026-12-04: dos de los cuatro dias detenidos caian en «sin clasificar» con
  // este motivo, y 31 intentos cada uno. No espera a una persona: espera a que el motor RELEA.
  if (/cambi[oó] en kepler|se vuelve a revisar/.test(m)) return 'el motor: la solicitud cambió en Kepler después de leerla, hay que releerla [CB.62.34]';
  if (/no cuadra|difiere|importe distinto|otro importe|fecha distinta/.test(m)) return 'Bancos (el cargo y el documento de Kepler no coinciden)';
  if (/plantilla|proyecto|departamento/.test(m)) return 'Compras (la plantilla de gasto de esa sucursal)';
  if (/apagad|encend/.test(m)) return 'quien enciende el interruptor de esa sucursal';
  return 'sin clasificar: lo revisa quien atienda Bancos';
}

/** Lo que se escribe en la bitácora cuando un día agota sus intentos. */
export function notaDeDiaDeclarado(motivo: string, intentos: number): string {
  return `${motivo} · ${intentos} intentos: ya no se reintenta solo, espera a ${duenoDelDiaDeclarado(motivo)}`;
}
