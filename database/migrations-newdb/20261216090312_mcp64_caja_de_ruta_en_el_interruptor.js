'use strict';
/**
 * `[MCP.64]` — La caja de la ruta vecinal de cada sucursal pasa del código al interruptor `ticket_preventa`, y quedan
 * registradas Zamora Centro (05, caja 2) y Morelia Madero (07, caja 4), APAGADAS y con tope 1.
 *
 * Por qué: la caja vivía en `ticket-kepler.compuerta.ts` (`CAJA_RUTA_V1 = { '01': 4 }`): dar el permiso en otra sucursal no
 * servía de nada y abrirla pedía desplegar código. Es un dato con dueño (ley 5). Anexo TK §16, D-64.2 y D-64.4; autorizado de
 * palabra por Edgar, vía el dev, el 2026-12-16.
 *
 * ── Lo medido (copia local del ODS, 27-may a 9-oct-2026; §16.1) ──────────────────────────────────────────────────
 *  · 05, vendedor 3V001: 90 de 92 tickets de ruta en la caja 2.  · 07, vendedores 2V001 y 2V003: 123 de 123 en la caja 4.
 *  ⚠️ NO MEDIDO: noviembre y diciembre en prod. Se confirma con la consulta de §16.1 ANTES de encender.
 *
 * ⛔ No enciende nada ni cambia `encendida` o `tope_dia` de una fila que ya existe: la 01 sigue como esté. Sólo llena su caja.
 * ⚠️ Va ANTES de soltar el código: el servicio lee `caja`, y sin la columna «Cobrar en Kepler» fallaría también en la 01.
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TIPO = 'ticket_preventa';
const CAJAS = [['01', 4], ['05', 2], ['07', 4]];
const NUEVAS = ['05', '07'];
const NOTA = '[MCP.64] Cobrar en Kepler la preventa de la ruta vecinal: nace apagado y con tope 1; lo enciende Edgar después del ensayo con ROLLBACK (anexo TK §16).';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  if (!(await knex.schema.withSchema('commercial').hasColumn('kepler_push_switch', 'caja'))) {
    await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD COLUMN caja integer`);
  }
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT IF EXISTS kepler_push_switch_caja_ck`);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_caja_ck CHECK (caja IS NULL OR caja BETWEEN 1 AND 99)`);
  await knex.raw(`COMMENT ON COLUMN commercial.kepler_push_switch.caja IS
    'Caja de Kepler donde escribe este interruptor. Sólo la usa ticket_preventa: la caja de la ruta vecinal de la sucursal. NULL = sin registrar: no se escribe. [MCP.64]'`);

  for (const sucursal of NUEVAS) {
    await knex.raw(
      `INSERT INTO commercial.kepler_push_switch (tenant_id, sucursal, tipo, encendida, tope_dia, nota)
       VALUES (?, ?, ?, false, 1, ?) ON CONFLICT DO NOTHING`, [TENANT, sucursal, TIPO, NOTA]);
  }
  for (const [sucursal, caja] of CAJAS) {
    await knex.raw(
      `UPDATE commercial.kepler_push_switch SET caja = ?, updated_at = now()
        WHERE tenant_id = ? AND sucursal = ? AND tipo = ? AND caja IS NULL`, [caja, TENANT, sucursal, TIPO]);
  }
  const { rows } = await knex.raw(
    `SELECT sucursal, caja, encendida, tope_dia FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ? ORDER BY sucursal`, [TENANT, TIPO]);
  for (const r of rows) console.log(`[MCP.64] ${r.sucursal}: caja ${r.caja ?? 'sin registrar'} · ${r.encendida ? 'ENCENDIDA' : 'apagada'} · tope ${r.tope_dia ?? 'sin tope'}`);
};

/** Quita la columna y las dos filas sembradas, sólo si siguen apagadas. ⛔ El código que lee `caja` se regresa antes. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex.raw(
    `DELETE FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ? AND sucursal = ANY(?::text[]) AND NOT encendida AND nota = ?`,
    [TENANT, TIPO, NUEVAS, NOTA]);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT IF EXISTS kepler_push_switch_caja_ck`);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP COLUMN IF EXISTS caja`);
};
