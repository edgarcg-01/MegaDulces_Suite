'use strict';
/**
 * `[ICR.PB.4]` — **El sello del anaquel preconteado.** Anexo:
 * `docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md` §3 y §10.
 *
 * Pedido de Edgar (2026-12-07): «necesito que ya se construya la pre-captura de bodega». La bodega se cuenta el
 * día anterior, con el folio abierto SIN corte (`status = 'open'`), y cada anaquel cerrado se sella. El día del
 * inventario, otra persona dice si el sello sigue intacto (vale lo preconteado) o roto (se deshace lo preconteado
 * de ese anaquel y vuelve a la cola).
 *
 * ── Qué cambia ──────────────────────────────────────────────────────────────────────────────
 *  `inventory_count_rack_state`, la fila de la cola de ESE anaquel en ESA vuelta (regla 2: se extiende, no se copia):
 *   · `seal_status text`  — NULL = nadie lo ha revisado · `intacto` · `roto`.
 *   · `seal_by uuid`      — quién lo revisó (nunca quien lo preconteó: lo niega el servicio).
 *   · `seal_at timestamptz`.
 *  «Preconteado» no se guarda: se DERIVA (cerrado en la vuelta 1 antes de `inventory_counts.cut_at`).
 *
 *  El estado `open` del folio ya existía en el índice de folio vivo y en `VIVOS`, y nunca se escribía
 *  (`20260627150000`); el preconteo lo usa: abierto, sin foto y sin corte. No hay CHECK de estado que cambiar.
 *
 * ⚠️ Tres columnas NULL y un CHECK que toda fila de hoy cumple: compatible con la API desplegada, que no las nombra.
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'commercial.inventory_count_rack_state';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tiene = (c) => knex.schema.withSchema('commercial').hasColumn('inventory_count_rack_state', c);
  if (!(await tiene('seal_status'))) await knex.raw(`ALTER TABLE ${T} ADD COLUMN seal_status text`);
  if (!(await tiene('seal_by'))) await knex.raw(`ALTER TABLE ${T} ADD COLUMN seal_by uuid`);
  if (!(await tiene('seal_at'))) await knex.raw(`ALTER TABLE ${T} ADD COLUMN seal_at timestamptz`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_rack_state_seal`);
  await knex.raw(
    `ALTER TABLE ${T} ADD CONSTRAINT ck_inv_rack_state_seal CHECK (
       (seal_status IS NULL AND seal_by IS NULL AND seal_at IS NULL)
       OR (seal_status IN ('intacto', 'roto') AND seal_by IS NOT NULL AND seal_at IS NOT NULL))`,
  );
  await knex.raw(
    `COMMENT ON COLUMN ${T}.seal_status IS '[ICR.PB.4] El sello de un anaquel preconteado (cerrado antes del corte): NULL = sin revisar, intacto = vale lo preconteado, roto = lo preconteado se deshizo y el anaquel volvió a la cola.'`,
  );
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ck_inv_rack_state_seal`);
  for (const c of ['seal_at', 'seal_by', 'seal_status']) {
    if (await knex.schema.withSchema('commercial').hasColumn('inventory_count_rack_state', c)) await knex.raw(`ALTER TABLE ${T} DROP COLUMN ${c}`);
  }
};
