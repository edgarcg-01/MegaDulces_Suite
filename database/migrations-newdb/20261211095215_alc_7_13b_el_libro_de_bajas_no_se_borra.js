'use strict';
/**
 * `[ALC.7.13]` — **El libro de bajas deja de poder borrarse.** Corrige a
 * `20261211092836_alc_7_13_libro_de_bajas_de_cliente.js`, que decía en su comentario «sin DELETE a
 * propósito (ley 3)» y concedía sólo `SELECT, INSERT, UPDATE`.
 *
 * ── Qué estaba mal, medido después de aplicarla ──────────────────────────────────────────────
 * No conceder un permiso **no es quitarlo**. `pg_default_acl` del esquema le da a `app_runtime`
 * `arwd` sobre toda tabla nueva, así que el libro nació con `DELETE` igual: medido en prod el
 * 2026-12-11, `information_schema.role_table_grants` devolvía `DELETE, INSERT, SELECT, UPDATE`.
 * El comentario era una **intención**, no un candado — justo lo que la ley 16 prohíbe.
 *
 * ⭐ El patrón ya existe en la casa: **21 de las 261** tablas de `commercial` tienen el `DELETE`
 * revocado explícitamente (`purchase_review_marks`, `order_stock_notices`, …). Esta se suma.
 *
 * ── Por qué importa en esta tabla y no en cualquiera ─────────────────────────────────────────
 * Es el libro de un acto (ley 3): una baja no se corrige ni se borra, se **revierte** con una
 * reactivación, que es otra fila. Si la app puede borrar la baja, el historial de quién dio de
 * baja a quién y por qué se puede reescribir sin dejar rastro, y el `UPDATE` que sí conserva —el
 * del resultado de Kepler— queda sin su contrapeso.
 *
 * ⚠️ `postgres` sigue pudiendo borrar: esto cierra el camino de la **aplicación**, que es por donde
 * entra la gente. Un superusuario no lo frena ninguna ACL, y eso no se declara como si lo frenara.
 */

const TABLA = 'commercial.customer_status_changes';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const antes = await knex.raw(`SELECT has_table_privilege('app_runtime', ?, 'DELETE') AS d`, [TABLA]);
  console.log(`[ALC.7.13b] antes: app_runtime podía borrar = ${antes.rows[0].d}`);

  await knex.raw(`REVOKE DELETE ON ${TABLA} FROM app_runtime`);
  await knex.raw(`REVOKE TRUNCATE ON ${TABLA} FROM app_runtime`);

  const despues = await knex.raw(
    `SELECT has_table_privilege('app_runtime', ?, 'DELETE') AS d,
            has_table_privilege('app_runtime', ?, 'TRUNCATE') AS t,
            has_table_privilege('app_runtime', ?, 'INSERT') AS i,
            has_table_privilege('app_runtime', ?, 'SELECT') AS s,
            has_table_privilege('app_runtime', ?, 'UPDATE') AS u`,
    [TABLA, TABLA, TABLA, TABLA, TABLA],
  );
  const r = despues.rows[0];
  console.log(`[ALC.7.13b] después: borrar=${r.d} vaciar=${r.t} · insertar=${r.i} leer=${r.s} actualizar=${r.u}`);

  // La compuerta: si el libro sigue borrable, o si el acto dejó de poder asentarse, esto no pasa.
  if (r.d || r.t) throw new Error(`[ALC.7.13b] el libro SIGUE borrable por app_runtime (delete=${r.d}, truncate=${r.t})`);
  if (!r.i || !r.s || !r.u) throw new Error(`[ALC.7.13b] se perdió un permiso que hace falta (insert=${r.i}, select=${r.s}, update=${r.u})`);
};

exports.down = async function down(knex) {
  await knex.raw(`GRANT DELETE ON ${TABLA} TO app_runtime`);
};
