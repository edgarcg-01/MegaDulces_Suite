/**
 * `[CAH.0.1c]` **Cuál repositorio de nómina manda** — y por qué sumar sin filtrarlo miente.
 *
 * ── El hecho, medido en prod el 2026-12-10 (sólo lectura, `system_identifier` 7688376744939610156)
 *
 * El ODS de ContPAQi trae la **misma nómina tres veces**, en tres `_repo`. No son tres nóminas
 * distintas ni correcciones: son **copias**. La prueba que lo cierra, sobre el descuento de caja de
 * ahorro de 2026 (concepto `056`), comparando los dos repos vivos par por par:
 *
 *   · 5,108 pares (persona, fecha de pago) están **en los dos**; sólo 4 en uno solo.
 *   · 4,986 de esos 5,108 traen **el importe idéntico**; 122 difieren.
 *   · Los `guiddocument` **no** se repiten entre `12677b5d` y `1c7bf869`: mismo recibo, llave nueva.
 *
 * O sea: dos bases de empresa de ContPAQi con los mismos recibos re-llaveados, más una copia
 * congelada. Y `d112b0ed` sí comparte `guiddocument` con `1c7bf869` — sus 92,014 documentos son
 * **literalmente los mismos**, congelados en 2025-11-07.
 *
 * ── Qué pasa si no se filtra
 *
 * La razón contra el testigo contable (los abonos del pasivo de caja de ahorro) pasa de **1.0033**
 * —filtrando por el repo vigente— a **2.64** sumando los tres. No es un redondeo: es contar cada
 * peso dos o tres veces, y las vistas hermanas (`v_nomina_empleado`, `v_nomina_pago_periodo`) **no
 * exponen la columna**, así que el error no se ve (AUD-DAT.39).
 *
 * ── Por qué `12677b5d` y no el otro
 *
 *   1. ⛔ **Esta razón se cayó el 2026-12-11.** Decía: «cuadra 1.0033 contra la contabilidad, y
 *      `1c7bf869` da 0.9807». Ese 1.0033 estaba **inflado por un defecto**, no por calidad: una
 *      semana de nómina cargada dos veces dentro del propio `12677b5d` (`AUD-DAT.41`).
 *      Descontándola da **0.9801**, o sea **lo mismo** que el otro repositorio. Contra el testigo
 *      contable **los dos empatan**; ninguno cuadra exacto.
 *   2. La razón que **sí queda en pie**: es el **más completo en lo reciente** — 10,539 recibos
 *      únicos de 2026 contra 9,271 (9,490 documentos contra 9,296 contándolos con duplicados).
 *   3. La contabilidad que sirve de testigo es de **una sola empresa** (`gen_listaempresas` trae una
 *      fila), y es con ésa con la que cuadra.
 *
 * ⛔ **Su límite, declarado:** `12677b5d` arranca el **2017-12-29**; de 2017 sólo tiene 212
 * documentos contra los 11,277 de `1c7bf869`. Antes de esa fecha, el dato por esta vía **no existe**
 * — no se rellena con el otro repo, que es otra empresa. Se declara NO MEDIDO.
 *
 * ✅ **Lo que estaba sin explicar, ya está explicado (2026-12-11).** El **2.3 %** de diferencia
 * entre los dos repos vivos en el ahorro de 2026 **era la semana duplicada del 2026-06-13**
 * (`AUD-DAT.41`). No es un misterio del negocio ni un criterio contable distinto: es una carga
 * repetida. Al deduplicar por `(persona, semana, concepto)` la diferencia desaparece.
 *
 * ⛔ **Consecuencia operativa, y vale para cualquiera que sume nómina:** filtrar por este repo
 * **no alcanza**. Dentro de él hay recibos repetidos bajo `guiddocument` distintos — 471 grupos
 * en nueve años, tres semanas enteras y 7 personas sueltas. Toda suma deduplica por
 * `(persona, semana, concepto)`; la pieza que lo hace es `derivarSemanaDeAhorro`
 * (`libs/hr/src/lib/caja-de-ahorro/semana-de-ahorro.ts`), ejercida contra los 60,457 renglones
 * reales y cuadrada al centavo contra un testigo SQL independiente.
 *
 * ── Deuda con nombre (ADR-056)
 *
 * Esto **es una regla de negocio escrita en el código**, que la ley 5 manda guardar como dato con
 * dueño y vigencia. Queda como constante hasta que **D8** se firme y pase a catálogo con fechas.
 * El candado que impide sumar sin filtrar es `scripts/check-nomina-repo.js`.
 */

/** El repositorio del ODS de nómina que manda. Todo lo demás es copia. */
export const REPO_NOMINA_VIGENTE = '12677b5d';

/** Desde cuándo existe el repo vigente: antes de esta fecha el dato por esta vía no existe. */
export const REPO_NOMINA_VIGENTE_DESDE = '2017-12-29';

/** Qué es cada `_repo` del ODS, para que nadie tenga que volver a medirlo. */
export const REPOS_DE_NOMINA: ReadonlyArray<{
  repo: string;
  vigente: boolean;
  que: string;
}> = [
  { repo: '12677b5d', vigente: true, que: 'el que manda: cuadra 1.0033 contra la contabilidad y es el más completo desde 2018' },
  { repo: '1c7bf869', vigente: false, que: 'otra empresa de ContPAQi con los mismos recibos re-llaveados; tiene 2017 completo, da 0.9807' },
  { repo: 'd112b0ed', vigente: false, que: 'copia congelada de 1c7bf869 (mismos guiddocument), detenida el 2025-11-07' },
];

/**
 * `[CAH.1.0e]` Quién trabaja hoy aquí según la nómina: `contpaqi_ods.v_nomina_empleado.status`
 * (`estadoempleado` de ContPAQi) en **A** (activo) o **R** (reingreso). **B** es baja.
 *
 * ⛔⛔ No se lee por `terminated_at IS NULL`: medido en prod el 2026-12-23, esa columna viene llena en
 * las 1,750 filas, también en las 230 vigentes, así que el filtro da cero personas sin error.
 * Ese día, las 95 personas a las que el recibo les descontó caja de ahorro en las últimas cuatro
 * semanas estaban todas en A (79) o R (16).
 */
export const ESTADOS_VIGENTES_DE_NOMINA: readonly string[] = ['A', 'R'];

/** El predicado para SQL crudo. Se usa con `REPO_NOMINA_VIGENTE` como parámetro, nunca interpolado. */
export const SQL_REPO_VIGENTE = 'source_repo = ?';

/** `true` sólo para el repo que manda. */
export function esRepoVigente(repo: string | null | undefined): boolean {
  return repo === REPO_NOMINA_VIGENTE;
}

/**
 * Filtra una consulta de knex al repo vigente. `alias` para cuando la vista va con nombre
 * (`.from('… as d')` → `whereRepoVigente(qb, 'd')`).
 */
export function whereRepoVigente<T extends { where(col: string, val: string): T }>(qb: T, alias?: string): T {
  return qb.where(alias ? `${alias}.source_repo` : 'source_repo', REPO_NOMINA_VIGENTE);
}
