/**
 * `[GP.A.3.b]` La autorización automática lleva su autor de servicio: `carril-automatico`.
 *
 * La bitácora (`20261120145451_gpa2_…`) nació exigiendo `created_by IS NULL` en toda decisión
 * automática, y el carril (`autorizarAutomatico`, 2026-12-03) la escribe con `created_by =
 * 'carril-automatico'`, que es lo que su comentario y su prueba fijan. La base rechazaba cada intento:
 * medido el 2026-12-10, 42 rechazos en una hora y 0 autorizaciones automáticas desde que existe la
 * tabla. Fallaba del lado seguro (Kepler no recibió nada), pero el automático nunca autorizó.
 *
 * La regla nueva dice lo mismo que la vieja quería decir —una decisión automática no la firma una
 * persona— nombrando al servicio en vez de dejar el hueco: automática ⇒ autorizar Y autor
 * `carril-automatico`. Un nombre de persona en una fila automática sigue rechazado.
 */
const NUEVA = `CHECK (NOT automatica OR (accion = 'autorizar' AND created_by = 'carril-automatico'))`;
const VIEJA = `CHECK (NOT automatica OR (accion = 'autorizar' AND created_by IS NULL))`;

async function poner(knex, def) {
  await knex.raw(`SET LOCAL lock_timeout = '15s'`);
  await knex.raw(`ALTER TABLE finance.order_authorizations DROP CONSTRAINT IF EXISTS order_authorizations_automatica_ck`);
  await knex.raw(`ALTER TABLE finance.order_authorizations ADD CONSTRAINT order_authorizations_automatica_ck ${def}`);
  const r = await knex.raw(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint
                             WHERE conname = 'order_authorizations_automatica_ck'
                               AND conrelid = 'finance.order_authorizations'::regclass`);
  const d = r.rows[0] && r.rows[0].d;
  const esperado = def.includes("'carril-automatico'") ? /created_by = 'carril-automatico'/ : /created_by IS NULL/;
  if (!d || !esperado.test(d)) throw new Error(`la regla quedó distinta de lo esperado: ${d}`);
  console.log(`[GP.A.3.b] order_authorizations_automatica_ck: ${d}`);
}

exports.up = async function up(knex) {
  const t = await knex.raw(`SELECT to_regclass('finance.order_authorizations') AS r`);
  if (!t.rows[0].r) { console.log('[GP.A.3.b] sin finance.order_authorizations: nada que hacer'); return; }
  await poner(knex, NUEVA);
};

exports.down = async function down(knex) {
  const n = await knex.raw(`SELECT count(*)::int AS n FROM finance.order_authorizations WHERE automatica AND created_by IS NOT NULL`);
  if (n.rows[0].n > 0) throw new Error(`hay ${n.rows[0].n} autorizaciones automáticas con autor: la regla vieja no se puede volver a poner sin perderlas`);
  await poner(knex, VIEJA);
};
