'use strict';
/**
 * `[MCP.83]` — Gastos de ruta (gasolina, caseta…) que la vendedora paga con el efectivo que cobró, con la foto de su
 * comprobante. La caja ya los contaba como «Retiros» en el cuadre de MCP.79, pero nadie los declaraba: la cajera los
 * tecleaba de un papel suelto.
 *
 * ── Lo medido antes ────────────────────────────────────────────────
 *  · Tabla nueva: ninguna fila existente cambia. NO MEDIDO en prod cuántas liquidaciones traen retiros.
 *  · `commercial.route_tickets` (cierre de ruta) no sirve: no cuelga de una guía de carga, y su total mezcla venta y carga.
 *
 * ── Qué hace ──────────────────────────────────────────────────
 *  `commercial.load_guide_expenses`: un renglón por gasto, colgado de su guía. El `id` lo pone el celular, así que repetir
 *  el envío no lo duplica. No se borra: se anula (`voided_*`). RLS forzado y sin permiso de DELETE.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'commercial.load_guide_expenses';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE TABLE IF NOT EXISTS ${T} (
    tenant_id uuid NOT NULL,
    id uuid NOT NULL,
    guide_id uuid NOT NULL,
    amount numeric(12,2) NOT NULL,
    concept varchar(120) NOT NULL,
    photo_url text NOT NULL,
    photo_public_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL,
    voided_at timestamptz,
    voided_by uuid,
    PRIMARY KEY (tenant_id, id),
    CONSTRAINT load_guide_expenses_guide_fk FOREIGN KEY (tenant_id, guide_id)
      REFERENCES commercial.load_guides (tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT load_guide_expenses_amount_ck CHECK (amount > 0),
    CONSTRAINT load_guide_expenses_concept_ck CHECK (length(btrim(concept)) >= 3),
    CONSTRAINT load_guide_expenses_voided_ck CHECK ((voided_at IS NULL) = (voided_by IS NULL))
  )`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_load_guide_expenses_guia ON ${T} (tenant_id, guide_id)`);
  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS load_guide_expenses_tenant ON ${T}`);
  await knex.raw(`CREATE POLICY load_guide_expenses_tenant ON ${T}
    USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id())`);
  // Los permisos por defecto del esquema le dan DELETE a app_runtime en toda tabla nueva: hay que quitárselo.
  await knex.raw(`REVOKE ALL ON ${T} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${T} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE ${T} IS
    'MCP.83 — gastos de ruta pagados con el efectivo cobrado, con foto del comprobante. Montos en pesos, con impuestos. Se restan del efectivo que la vendedora entrega; la caja los cuenta como retiros.'`);

  const { rows } = await knex.raw(`SELECT relrowsecurity AS on, relforcerowsecurity AS forced FROM pg_class WHERE oid = '${T}'::regclass`);
  if (!rows[0]?.on || !rows[0]?.forced) throw new Error('[MCP.83] RLS no quedó forzado en load_guide_expenses.');
};

/** Deshace EXACTAMENTE lo que hizo el `up`. Se niega si ya hay gastos: borrarlos pierde dinero declarado. */
exports.down = async function down(knex) {
  const { rows: hay } = await knex.raw(`SELECT to_regclass('${T}') AS t`);
  if (!hay[0].t) return;
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${T}`);
  if (rows[0].n > 0) throw new Error(`[MCP.83] Hay ${rows[0].n} gasto(s) de ruta registrados: bajar la migración los perdería.`);
  await knex.raw(`DROP TABLE ${T}`);
};
