/**
 * `[PQ.112.19]` **Lo que no cuadra con el vale al recibir una compra se pasa a Compras** (Edgar, 2026-12-29: «si no cuadra
 * se pasa a compras para ver qué hacer: nota de crédito, devolución, etc., o avisar que no llegó todo y se haga el reporte»).
 *
 * Se reutiliza la bandeja que ya existe, `commercial.receiving_claims` (ley 9). Hasta aquí sólo aceptaba renglones de un vale
 * de la Suite (`receiving_sessions`); una compra recibida por su OC no tiene ninguno: su origen es el cierre
 * (`commercial.purchase_entry_kepler_writes`).
 *
 *  · `entry_write_id`: el cierre de la OC. Un reclamo sale de un renglón de vale O de un cierre, nunca de los dos ni de ninguno.
 *  · `kind = 'sobrante'`: llegó de más, o llegó algo que el vale no trae. No es dinero que nos deban.
 *  · `decision`: lo que Compras decidió hacer. `decisions`: todas, en orden, con quién y cuándo (ley 3: cambiar de decisión no
 *    borra la anterior).
 *  · `amount_source = 'con_impuesto'`: el importe lleva impuestos, desde los renglones del vale. `erp_line` sigue siendo el del
 *    documento SIN impuestos: no se suman juntos.
 *  · `purchase_entry_kepler_writes.compared_at`: cuándo se comparó el cierre con su vale. En NULL, la pasada lo compara cuando
 *    Recepción lo capture. Lo cerrado antes de esto nace comparado: ya se atendió a mano, y no se le mandan a Compras
 *    diferencias viejas. Lo que sigue esperando su vale no.
 *
 * Idempotente. En prod la tabla tenía 0 filas el 2026-12-29.
 *
 * @param { import("knex").Knex } knex
 */
const T = 'commercial.receiving_claims';
const CIERRES = 'commercial.purchase_entry_kepler_writes';
const DECISIONES = `'nota_credito','devolucion','entrega_pendiente','vale_mal','aceptar_sobrante'`;

const check = async (knex, nombre, expresion) => {
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${nombre} CHECK (${expresion})`);
};

exports.up = async function (knex) {
  const tiene = (c) => knex.schema.withSchema('commercial').hasColumn('receiving_claims', c);
  if (!(await tiene('entry_write_id'))) {
    await knex.raw(`ALTER TABLE ${T} ADD COLUMN entry_write_id uuid
      CONSTRAINT fk_commercial_recv_claims_entry REFERENCES commercial.purchase_entry_kepler_writes (id)`);
  }
  if (!(await tiene('decision'))) await knex.raw(`ALTER TABLE ${T} ADD COLUMN decision text`);
  if (!(await tiene('decisions'))) await knex.raw(`ALTER TABLE ${T} ADD COLUMN decisions jsonb NOT NULL DEFAULT '[]'::jsonb`);
  await knex.raw(`ALTER TABLE ${T} ALTER COLUMN session_id DROP NOT NULL, ALTER COLUMN receiving_line_id DROP NOT NULL`);

  await check(knex, 'commercial_recv_claims_origen_chk', `
    CASE WHEN entry_write_id IS NULL THEN session_id IS NOT NULL AND receiving_line_id IS NOT NULL
         ELSE session_id IS NULL AND receiving_line_id IS NULL END`);
  await check(knex, 'commercial_recv_claims_kind_chk', `kind IN ('faltante','dañado','producto_incorrecto','caducidad_corta','sobrante')`);
  await check(knex, 'commercial_recv_claims_amount_src_chk', `amount_source IN ('erp_line','sin_dato','con_impuesto')`);
  await check(knex, 'commercial_recv_claims_decision_chk', `decision IS NULL OR decision IN (${DECISIONES})`);
  await check(knex, 'commercial_recv_claims_decisions_chk', `jsonb_typeof(decisions) = 'array'`);

  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_recv_claims_entry ON ${T} (entry_write_id) WHERE entry_write_id IS NOT NULL`);
  if (!(await knex.schema.withSchema('commercial').hasColumn('purchase_entry_kepler_writes', 'compared_at'))) {
    await knex.raw(`ALTER TABLE ${CIERRES} ADD COLUMN compared_at timestamptz`);
    await knex.raw(`UPDATE ${CIERRES} SET compared_at = now() WHERE status NOT IN ('pendiente','apagado','en_duda','escribiendo')`);
  }
  await knex.raw(`COMMENT ON COLUMN ${CIERRES}.compared_at IS
    '[PQ.112.19] Cuando se comparo lo recibido con el vale. NULL: falta (sin vale capturado, o con varios vivos). Lo cerrado antes del 2026-12-29 nace comparado: no se revisa hacia atras.'`);
  await knex.raw(`COMMENT ON COLUMN ${T}.entry_write_id IS
    '[PQ.112.19] El cierre de la recepción de una OC del que sale (excluye session_id y receiving_line_id).'`);
  await knex.raw(`COMMENT ON COLUMN ${T}.decision IS
    '[PQ.112.19] Lo que Compras decidió: nota_credito, devolucion, entrega_pendiente, vale_mal o aceptar_sobrante. La vigente; todas en decisions.'`);
  await knex.raw(`COMMENT ON COLUMN ${T}.decisions IS
    '[PQ.112.19] Todas las decisiones en orden: [{decision, by, at, note}]. Sólo se agrega.'`);
};

exports.down = async function (knex) {
  const { rows } = await knex.raw(
    `SELECT count(*)::int AS n FROM ${T} WHERE entry_write_id IS NOT NULL OR kind = 'sobrante' OR amount_source = 'con_impuesto' OR decision IS NOT NULL`);
  if (rows[0].n > 0) throw new Error(`Hay ${rows[0].n} diferencia(s) de recepción ya pasadas a Compras: esta migración no se revierte sin decidir qué hacer con ellas.`);
  await knex.raw(`ALTER TABLE ${CIERRES} DROP COLUMN IF EXISTS compared_at`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_recv_claims_entry`);
  for (const c of ['commercial_recv_claims_origen_chk', 'commercial_recv_claims_decision_chk', 'commercial_recv_claims_decisions_chk']) {
    await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${c}`);
  }
  await check(knex, 'commercial_recv_claims_kind_chk', `kind IN ('faltante','dañado','producto_incorrecto','caducidad_corta')`);
  await check(knex, 'commercial_recv_claims_amount_src_chk', `amount_source IN ('erp_line','sin_dato')`);
  await knex.raw(`ALTER TABLE ${T} DROP COLUMN IF EXISTS entry_write_id, DROP COLUMN IF EXISTS decision, DROP COLUMN IF EXISTS decisions`);
  await knex.raw(`ALTER TABLE ${T} ALTER COLUMN session_id SET NOT NULL, ALTER COLUMN receiving_line_id SET NOT NULL`);
};
