'use strict';
/**
 * `[RD.CAJA.6]` La caja de ruta anota en su libro lo que sube al camión y lo que baja al regresar.
 *  · `commercial.pos_events.kind` acepta `carga_recibida` y `mercancia_regresada`.
 *  · `commercial.pos_approvals.act` acepta `carga` y `regreso`: los firma quien supervisa, con su teléfono o su PIN.
 *
 * Las dos listas son CERRADAS a propósito (`TIPOS_EVENTO_CAJA` y `ACTOS_AUTORIZABLES` en el contrato, y estos CHECK). Sólo
 * se amplían; ningún acto existente cambia y no se crea ninguna tabla.
 *
 * Va ANTES que el código: con el CHECK viejo la base rechaza el acto nuevo. El código que ya está en prod no manda estos
 * actos, así que el CHECK nuevo no le cambia nada. Idempotente.
 *
 * ⛔ La lista vigente se LEE de la base y se le agrega lo nuevo: si otra migración agregó un acto, no se pierde.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[rd_caja_carga_y_regreso_del_camion]';
const LISTAS = [
  { tabla: 'commercial.pos_events', columna: 'kind', check: 'commercial_pos_events_kind_chk', nuevos: ['carga_recibida', 'mercancia_regresada'], minimo: 17 },
  { tabla: 'commercial.pos_approvals', columna: 'act', check: 'pos_approvals_act_chk', nuevos: ['carga', 'regreso'], minimo: 7 },
];

async function vigentes(knex, l) {
  const { rows } = await knex.raw(
    `SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = ?::regclass AND conname = ?`, [l.tabla, l.check]);
  const xs = [...String(rows[0]?.d ?? '').matchAll(/'([a-z_]+)'::/g)].map((m) => m[1]);
  if (xs.length < l.minimo) throw new Error(`${TAG} ${l.check}: se leyeron ${xs.length} valores y debía haber al menos ${l.minimo}. No se toca.`);
  return xs;
}

async function poner(knex, l, valores) {
  await knex.raw(`ALTER TABLE ${l.tabla} DROP CONSTRAINT IF EXISTS ${l.check}, ADD CONSTRAINT ${l.check} CHECK (${l.columna} IN (${valores.map((v) => `'${v}'`).join(', ')}))`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const l of LISTAS) {
    const antes = await vigentes(knex, l);
    const faltan = l.nuevos.filter((n) => !antes.includes(n));
    if (!faltan.length) { console.log(`${TAG} ${l.check}: ya acepta ${l.nuevos.join(' y ')}.`); continue; }
    await poner(knex, l, [...antes, ...faltan]);
    const ahora = await vigentes(knex, l);
    if (ahora.length !== antes.length + faltan.length || antes.some((a) => !ahora.includes(a))) throw new Error(`${TAG} ${l.check}: la lista nueva perdió valores.`);
    console.log(`${TAG} ${l.check}: ${antes.length} → ${ahora.length} (nuevos: ${faltan.join(', ')}).`);
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`, sólo si nadie usó los valores nuevos: lo asentado no se borra. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const l of LISTAS) {
    const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${l.tabla} WHERE ${l.columna} = ANY(?::text[])`, [l.nuevos]);
    if (rows[0].n) throw new Error(`${TAG} hay ${rows[0].n} filas con ${l.nuevos.join(' o ')} en ${l.tabla}: no se borran para volver atrás.`);
  }
  for (const l of LISTAS) await poner(knex, l, (await vigentes(knex, l)).filter((v) => !l.nuevos.includes(v)));
};
