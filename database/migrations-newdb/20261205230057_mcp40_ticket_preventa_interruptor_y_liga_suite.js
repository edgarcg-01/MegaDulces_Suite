'use strict';
/**
 * `[MCP.40.2.2]` — El interruptor para que la Suite escriba en Kepler el ticket de la preventa revisada (anexo TK,
 * ADR-132), y el origen `suite` de la liga pedido ↔ documento de Kepler.
 *
 * ── 1. El interruptor: tipo `ticket_preventa`, sólo la 01, APAGADO y con tope 1 ──────────────────────────────────
 * Nace apagado: encender es un acto aparte de Edgar (ADR-132: «el encendido es suyo»), con nombre y fecha, no un efecto de
 * desplegar. Sólo la 01 porque la v1 escribe sólo en Padre Hidalgo, caja 4 de la ruta vecinal (D13). Tope 1: el canario.
 *
 * ── 2. La liga con origen `suite` ─────────────────────────────────────────────────────────────────────────────────
 * Cuando la Suite escribe el ticket, la liga nace con él (D14). `order_kepler_documents_source_ck` sólo aceptaba `mesa` y
 * `celular`.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-05) ─────────────────────────────────────────────────────────────
 *  · `kepler_push_switch_tipo_ck` enumera 17 tipos y ninguno es `ticket_preventa`.
 *  · `order_kepler_documents_source_ck`: `link_source IN ('mesa', 'celular')`. 25 ligas vivas de preventa en toda la historia.
 *  · Las dos tablas tienen RLS forzada; el aplicador conecta como `postgres`, que la saltea, pero se fija el tenant igual.
 *
 * ⚠️ Cambia restricciones y siembra una fila: la compuerta del despliegue puede clasificarla NO_MEDIDO. Aplicarla ANTES de
 *    soltar, con `aplicar-migracion.sh`.
 *
 * Idempotente: los tipos se LEEN de la restricción viva (no se copian aquí), y la fila no se pisa si ya existe (no vuelve a
 * apagar lo que alguien encendió a propósito).
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TIPO = 'ticket_preventa';
const SUCURSALES = ['01'];
const NOTA = '[MCP.40] Escribir en Kepler el ticket de la preventa revisada y su factura no fiscal (anexo TK, ADR-132): nace apagado; lo enciende Edgar. Tope 1 = canario.';
const ORIGEN = 'suite';

/** Los valores entre comillas de una restricción CHECK viva, o null si no existe. */
async function valoresDe(knex, tabla, restriccion) {
  const { rows } = await knex.raw(
    `SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = ?::regclass AND conname = ?`, [tabla, restriccion]);
  if (!rows.length) return null;
  return [...rows[0].d.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
}
const lista = (xs) => xs.map((x) => `'${x}'`).join(',');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

  // ── 1. El interruptor ──────────────────────────────────────────────────────────────────────────────────────────
  const tipos = await valoresDe(knex, 'commercial.kepler_push_switch', 'kepler_push_switch_tipo_ck');
  if (!tipos) throw new Error('[MCP.40] no existe kepler_push_switch_tipo_ck: falta la migración que crea el interruptor.');
  if (!tipos.includes(TIPO)) {
    await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT kepler_push_switch_tipo_ck`);
    await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck CHECK (tipo IN (${lista([...tipos, TIPO])}))`);
    console.log(`[MCP.40] el CHECK del interruptor pasó de ${tipos.length} a ${tipos.length + 1} tipos (agregado '${TIPO}').`);
  }
  let nuevas = 0;
  for (const sucursal of SUCURSALES) {
    const r = await knex.raw(
      `INSERT INTO commercial.kepler_push_switch (tenant_id, sucursal, tipo, encendida, tope_dia, nota)
       VALUES (?, ?, ?, false, 1, ?) ON CONFLICT DO NOTHING`, [TENANT, sucursal, TIPO, NOTA]);
    nuevas += r.rowCount || 0;
  }

  // ── 2. La liga con origen `suite` ──────────────────────────────────────────────────────────────────────────────
  const origenes = await valoresDe(knex, 'commercial.order_kepler_documents', 'order_kepler_documents_source_ck');
  if (!origenes) throw new Error('[MCP.40] no existe order_kepler_documents_source_ck: falta la migración de la liga (MCP.4).');
  if (!origenes.includes(ORIGEN)) {
    await knex.raw(`ALTER TABLE commercial.order_kepler_documents DROP CONSTRAINT order_kepler_documents_source_ck`);
    await knex.raw(`ALTER TABLE commercial.order_kepler_documents ADD CONSTRAINT order_kepler_documents_source_ck
                      CHECK (link_source::text = ANY (ARRAY[${lista([...origenes, ORIGEN])}]::text[]))`);
    console.log(`[MCP.40] la liga acepta ahora ${[...origenes, ORIGEN].join(', ')}.`);
  }

  const t = (await knex.raw(
    `SELECT count(*) FILTER (WHERE encendida) AS encendidas, count(*) AS filas FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ?`,
    [TENANT, TIPO])).rows[0] || {};
  console.log(`[MCP.40] interruptor '${TIPO}': ${nuevas} fila(s) nueva(s); quedan ${t.filas} fila(s), ${t.encendidas} encendida(s).`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  // ⛔ Si hay ligas con origen `suite`, quitar el origen las dejaría violando la restricción: no se baja, se dice.
  const ligas = Number((await knex.raw(`SELECT count(*)::int AS n FROM commercial.order_kepler_documents WHERE link_source = ?`, [ORIGEN])).rows[0].n);
  if (ligas) throw new Error(`[MCP.40] hay ${ligas} liga(s) con origen '${ORIGEN}': no se baja la migración sin decidir qué hacer con ellas.`);
  const origenes = await valoresDe(knex, 'commercial.order_kepler_documents', 'order_kepler_documents_source_ck');
  if (origenes && origenes.includes(ORIGEN)) {
    await knex.raw(`ALTER TABLE commercial.order_kepler_documents DROP CONSTRAINT order_kepler_documents_source_ck`);
    await knex.raw(`ALTER TABLE commercial.order_kepler_documents ADD CONSTRAINT order_kepler_documents_source_ck
                      CHECK (link_source::text = ANY (ARRAY[${lista(origenes.filter((x) => x !== ORIGEN))}]::text[]))`);
  }
  // Sólo las filas que siguen apagadas: si alguien encendió la escritura, bajar la migración no se la quita sin que se note.
  await knex.raw(`DELETE FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ? AND NOT encendida`, [TENANT, TIPO]);
  const quedan = Number((await knex.raw(`SELECT count(*)::int AS n FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ?`, [TENANT, TIPO])).rows[0].n);
  if (!quedan) {
    const tipos = await valoresDe(knex, 'commercial.kepler_push_switch', 'kepler_push_switch_tipo_ck');
    if (tipos && tipos.includes(TIPO)) {
      await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT kepler_push_switch_tipo_ck`);
      await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck CHECK (tipo IN (${lista(tipos.filter((x) => x !== TIPO))}))`);
    }
  }
};
