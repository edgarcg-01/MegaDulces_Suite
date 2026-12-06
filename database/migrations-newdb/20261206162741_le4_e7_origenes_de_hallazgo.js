'use strict';
/**
 * `[LE4.E7]` — **El catálogo de orígenes de un hallazgo tenía seis valores, y los cinco detectores
 * nuevos no estaban entre ellos.**
 *
 * ── Lo medido contra pg-prod, 2026-12-06 ────────────────────────────────────────────────────
 * `cashbook.findings` lleva un CHECK que cierra el vocabulario de `source`:
 *
 * ```
 * CHECK (source = ANY (ARRAY['conteo','cierre','feed','reconstruccion','otro','permiso']))
 * ```
 *
 * La migración `20261206145407` agregó cinco detectores con orígenes propios y **colgó el pase
 * completo de `close_day`**. Ejercido contra prod dentro de una transacción revertida:
 *
 * ```
 * ERROR: new row for relation "findings" violates check constraint "cashbook_hallazgo_origen"
 *   PL/pgSQL function cashbook.abrir_hallazgo(...) line 21
 *   PL/pgSQL function cashbook.vigila_hueco_externo(integer) line 14
 *   PL/pgSQL function cashbook.vigilar() line 10
 * ```
 *
 * ⛔ **Consecuencia, y por eso esto es urgente: con `20261206145407` aplicada y sin ésta, cerrar
 *    la jornada es imposible** — `close_day` llama a `vigilar()`, `vigilar()` levanta la excepción
 *    y se lleva la transacción entera. Lo que salvó a producción es que la jornada del 27-oct
 *    lleva 40 días abierta y nadie intentó cerrarla en esas dos horas.
 *
 * ── Por qué se ensancha la lista y no se quita el CHECK ─────────────────────────────────────
 * Un `source` libre convierte la bandeja en un cajón: dos detectores escribiendo `'suspenso'` y
 * `'suspenso_con_saldo'` son dos hallazgos distintos para la misma cosa, y el índice de unicidad
 * deja de servir. El vocabulario cerrado es correcto; lo que faltaba era registrar en él lo que
 * `cashbook.finding_routing` ya declara.
 *
 * ⚠️ **Deuda con nombre (ADR-056):** el vocabulario queda escrito en DOS lugares —este CHECK y el
 *    catálogo `finding_routing`— y nada en la base los mantiene en acuerdo. Lo sostiene una
 *    compuerta, `npm run check:vigilancia`, que se pone roja si un detector del `RUTEO` no está
 *    en este CHECK. Lo correcto sería derivar el vocabulario del catálogo, y eso no se hace acá:
 *    exige un disparador sobre `findings` y los 25 hallazgos de `permiso` que hoy no tienen
 *    renglón de ruteo.
 *
 * Idempotente: recrea el CHECK con el conjunto completo.
 *
 * @param { import("knex").Knex } knex
 */

/** Los seis que ya existían, medidos en prod el 2026-12-06. */
const HEREDADOS = ['conteo', 'cierre', 'feed', 'reconstruccion', 'otro', 'permiso'];

/** Los cinco de `[LE4.E7]`. ⛔ Mismo conjunto que el `RUTEO` de `20261206145407`. */
const DETECTORES = ['cadena_rota', 'sin_autorizacion', 'reverso_de_jornada_cerrada',
  'hueco_externo', 'suspenso_con_saldo'];

const lista = (vs) => vs.map((v) => `'${v}'`).join(', ');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const { rows: [h] } = await knex.raw(
    `SELECT to_regclass('cashbook.findings') IS NOT NULL AS hay`);
  if (!h.hay) throw new Error('[LE4.E7] falta cashbook.findings (20261027111930): se aplica después.');

  await knex.raw(`SET LOCAL ROLE cashbook_owner`);
  await knex.raw(`ALTER TABLE cashbook.findings DROP CONSTRAINT IF EXISTS cashbook_hallazgo_origen`);
  await knex.raw(`ALTER TABLE cashbook.findings ADD CONSTRAINT cashbook_hallazgo_origen
    CHECK (source = ANY (ARRAY[${lista([...HEREDADOS, ...DETECTORES])}]))`);
  await knex.raw(`RESET ROLE`);

  // ⭐ La prueba negativa de esta migración, acá mismo: si el CHECK no admitiera uno de los cinco,
  //    `close_day` seguiría sin poder cerrar y nos enteraríamos recién el día del cierre.
  for (const d of DETECTORES) {
    const { rows: [ok] } = await knex.raw(
      `SELECT ?::text = ANY (ARRAY[${lista([...HEREDADOS, ...DETECTORES])}]) AS vale`, [d]);
    if (!ok.vale) throw new Error(`[LE4.E7] el origen «${d}» no quedó admitido por el CHECK`);
  }
};

exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SET LOCAL ROLE cashbook_owner`);
  // ⛔ Volver atrás con hallazgos de los cinco orígenes vivos dejaría el CHECK sin poder validarse.
  const { rows: [n] } = await knex.raw(
    `SELECT count(*)::int AS n FROM cashbook.findings WHERE source = ANY (ARRAY[${lista(DETECTORES)}])`);
  if (n.n > 0) {
    throw new Error(`[LE4.E7] hay ${n.n} hallazgo(s) de los cinco detectores: `
      + 'resolvelos o reclasificalos antes de angostar el vocabulario.');
  }
  await knex.raw(`ALTER TABLE cashbook.findings DROP CONSTRAINT IF EXISTS cashbook_hallazgo_origen`);
  await knex.raw(`ALTER TABLE cashbook.findings ADD CONSTRAINT cashbook_hallazgo_origen
    CHECK (source = ANY (ARRAY[${lista(HEREDADOS)}]))`);
  await knex.raw(`RESET ROLE`);
};
