'use strict';
/**
 * `[PQ.3.9]` — Compras › Proveedores › **Revisión**: la periodicidad de la revisión de negocio por proveedor, sólo
 * donde se sale de la regla.
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_CALENDARIO_COMPRAS.md` §10.21 (DC10, DC47). La periodicidad la fija
 * la gerencia de compras (DC10) y no tenía casa: las reglas del Calendario (`purchase_review_rules`) son de revisión de
 * PEDIDO, otra cosa. Esta tabla guarda SÓLO las excepciones:
 *
 *   · `commercial.supplier_review_cadence`:
 *       - `supplier_code` (la clave de Kepler, la misma de las reglas y de las citas) y `period`: quarter · semester ·
 *         year · on_request («a pedido»: sale de la lista aunque pese). Los periodos son de CALENDARIO (DC47).
 *       - una VIVA por proveedor; se quita con fecha (`deleted_at`/`deleted_by`), nunca con DELETE.
 *       - `note`: por qué (opcional).
 *   · **Sin fila, manda el peso** (lo decide el dominio, C1): el 80 % de la compra de 12 meses es trimestral (DC10) y el
 *     resto, a pedido. Por eso la tabla nace vacía y la lista ya sirve.
 *
 * ── Lo medido antes (sólo lectura, pg-prod 7688376744939610156, 2026-11-29) ───────────────────────────────────────
 *  · El 80 % de la compra de 12 meses son 48 proveedores de 341 claves; 0 revisiones de negocio en
 *    `commercial.supplier_meetings` (Citas salió el 2026-11-26).
 *  · La llave que la escribe (`COMPRAS_CALENDARIO_CICLO`, la del ciclo) la tiene sólo `gerente_compras`: sin llaves nuevas.
 *
 * RLS forzado por tenant. `app_runtime`: SELECT/INSERT/UPDATE; el DELETE de los privilegios por defecto del esquema
 * `commercial` se REVOCA. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE SCHEMA IF NOT EXISTS commercial`);

  if (!(await knex.schema.withSchema('commercial').hasTable('supplier_review_cadence'))) {
    await knex.raw(`
      CREATE TABLE commercial.supplier_review_cadence (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id      uuid NOT NULL,
        supplier_code  text NOT NULL,
        period         text NOT NULL,
        note           text,
        created_by     text NOT NULL,
        created_at     timestamptz NOT NULL DEFAULT now(),
        updated_by     text,
        updated_at     timestamptz NOT NULL DEFAULT now(),
        deleted_at     timestamptz,
        deleted_by     text,
        CONSTRAINT supplier_review_cadence_tenant_id_key UNIQUE (tenant_id, id),
        CONSTRAINT supplier_review_cadence_supplier_chk CHECK (btrim(supplier_code) <> '' AND char_length(supplier_code) <= 20),
        CONSTRAINT supplier_review_cadence_period_chk CHECK (period IN ('quarter', 'semester', 'year', 'on_request')),
        -- ⚠️ Un CHECK que da NULL DEJA PASAR la fila (la trampa de PQ.3.2): COALESCE(…, false) lo vuelve rechazo.
        CONSTRAINT supplier_review_cadence_note_chk CHECK (COALESCE(
          note IS NULL OR (btrim(note) <> '' AND char_length(note) <= 300), false)),
        CONSTRAINT supplier_review_cadence_deleted_chk CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
      )`);
  }
  // Una periodicidad VIVA por proveedor: cambiarla es actualizarla; quitarla (volver a la regla del peso) es fecharla.
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_supplier_review_cadence_viva
      ON commercial.supplier_review_cadence (tenant_id, supplier_code) WHERE deleted_at IS NULL`);

  await knex.raw(`ALTER TABLE commercial.supplier_review_cadence ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.supplier_review_cadence FORCE ROW LEVEL SECURITY`);
  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'commercial' AND tablename = 'supplier_review_cadence' AND policyname = 'tenant_isolation') THEN
        CREATE POLICY tenant_isolation ON commercial.supplier_review_cadence
          USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
      END IF;
    END $$`);
  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        GRANT SELECT, INSERT, UPDATE ON commercial.supplier_review_cadence TO app_runtime;
        -- Los privilegios POR DEFECTO del esquema commercial le dan a app_runtime también DELETE (PQ.3.5):
        -- sin este REVOKE, «se quita con fecha, no se borra» sería una intención.
        REVOKE DELETE, TRUNCATE ON commercial.supplier_review_cadence FROM app_runtime;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
        GRANT SELECT ON commercial.supplier_review_cadence TO dev_ro;
      END IF;
    END $$`);
  await knex.raw(`COMMENT ON TABLE commercial.supplier_review_cadence IS
    '[PQ.3.9] Compras › Proveedores › Revisión: la periodicidad de la revisión de negocio por proveedor, sólo donde se sale de la regla (sin fila, el 80 % de la compra es trimestral y el resto a pedido; DC10). Periodos de calendario (DC47). La escribe la gerencia de compras (COMPRAS_CALENDARIO_CICLO).'`);

  const { rows: [n] } = await knex.raw(`SELECT count(*)::int AS filas FROM commercial.supplier_review_cadence`);
  // eslint-disable-next-line no-console
  console.log(`[PQ.3.9] commercial.supplier_review_cadence: ${n.filas} periodicidad(es) fijada(s)`);
};

/**
 * Deshace lo que hizo el `up` sin borrar decisiones humanas (regla 5): con periodicidades fijadas la tabla se conserva
 * y se dice; sólo vacía se quita.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasTable('supplier_review_cadence'))) return;
  const n = Number((await knex.raw(`SELECT count(*)::int AS n FROM commercial.supplier_review_cadence`)).rows[0].n);
  if (n > 0) {
    // eslint-disable-next-line no-console
    console.log(`[PQ.3.9] commercial.supplier_review_cadence tiene ${n} periodicidad(es) fijada(s) por personas: se conserva (regla 5).`);
    return;
  }
  await knex.raw(`DROP TABLE commercial.supplier_review_cadence`);
};
