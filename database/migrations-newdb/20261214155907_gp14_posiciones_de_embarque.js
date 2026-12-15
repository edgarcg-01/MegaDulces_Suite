'use strict';
/**
 * `[GP.14.1]` `[GP.14.2]` — Posiciones de embarque y qué bulto espera en cada una (FASE_GP paso 6, D16).
 *
 * ── GP.14.1 · la posición ───────────────────────────────────────────────────────────────────
 * La familia `espera` YA existe en el catálogo de ubicaciones (`commercial.warehouse_bins`, UB.1, CHECK
 * `ck_wh_bins_familia`); FASE_UB D8 le dio su código: `E01`, `E02`… No se crea otra tabla (regla 2): se agrega
 * la regla de su forma, igual que `ck_wh_bins_carreta` hizo con las carretas (GP.11.1):
 *  · `ck_wh_bins_espera`: una fila de familia `espera` tiene código `E01`–`E99` y ninguna parte de ubicación
 *    (zona, pasillo, rack, nivel) ni tipo.
 * Va `NOT VALID`: lo nuevo se exige y lo que ya hubiera en prod con otra forma no tumba la migración
 * (NO MEDIDO cuántas `espera` hay en prod: sin conexión desde el 2026-12-13; en UB.1 se midieron 0).
 *
 * ── GP.14.2 · qué bulto espera en qué posición ──────────────────────────────────────────────
 * `commercial.staging_placements`: una fila = un bulto (la etiqueta del checado) dejado en una posición. Es dato
 * de piso que no existe en Kepler (`kdm2.c60` «ubicación de checado» nadie la llena: FASE_GP paso 6), así que es
 * tabla propia (regla 1). El bulto se nombra como su etiqueta: el checado (`check_id`), el tipo (`C` cerrada,
 * `P` caja de paquetería) y su número (`codigoEtiqueta` de `checado-etiquetas.ts`).
 * Lo que garantiza la BASE:
 *  · un bulto está en UNA posición a la vez (índice único parcial mientras `moved_at` es NULL);
 *  · una posición puede tener varios pedidos (D16): no hay índice por posición;
 *  · la posición es de familia `espera` y del MISMO almacén (FK compuesta + trigger de familia);
 *  · mover o cargar el bulto no borra: cierra la fila (`moved_at`, `moved_reason`); sin DELETE.
 *
 * Tabla nueva: sin caminos de inserción previos. Compatible con la API desplegada (no la conoce). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const BINS = 'commercial.warehouse_bins';
const T = 'commercial.staging_placements';
const ESPERA_RE = '^E(0[1-9]|[1-9][0-9])$';

async function existeConstraint(knex, tabla, nombre) {
  const r = await knex.raw(`SELECT 1 FROM pg_constraint WHERE conrelid = ?::regclass AND conname = ?`, [tabla, nombre]);
  return r.rows.length > 0;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── GP.14.1 ─────────────────────────────────────────────────────────────────────────────────
  if (!(await existeConstraint(knex, BINS, 'ck_wh_bins_espera'))) {
    await knex.raw(`ALTER TABLE ${BINS} ADD CONSTRAINT ck_wh_bins_espera CHECK (familia <> 'espera' OR coalesce(
        code ~ '${ESPERA_RE}' AND tipo IS NULL
        AND zona IS NULL AND pasillo IS NULL AND rack IS NULL AND nivel IS NULL, false)) NOT VALID`);
    await knex.raw(`COMMENT ON CONSTRAINT ck_wh_bins_espera ON ${BINS} IS
      '[GP.14.1] Posición de embarque (familia espera, FASE_UB D8): código E01-E99, sin tipo ni zona/pasillo/rack/nivel. NOT VALID: se exige a lo nuevo.'`);
  }

  // ── GP.14.2 ─────────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('staging_placements'))) {
    await knex.raw(`
      CREATE TABLE ${T} (
        tenant_id        uuid NOT NULL DEFAULT public.current_tenant_id(),
        id               uuid NOT NULL DEFAULT gen_random_uuid(),
        warehouse_id     uuid NOT NULL,
        bin_id           uuid NOT NULL,
        check_id         uuid NOT NULL REFERENCES commercial.order_checks(id),
        order_code       varchar(40) NOT NULL,
        bulto_tipo       char(1) NOT NULL CHECK (bulto_tipo IN ('C', 'P')),
        bulto_numero     smallint NOT NULL CHECK (bulto_numero > 0),
        codigo           varchar(12) NOT NULL CHECK (codigo ~ '^[0-9]{12}$'),
        placed_at        timestamptz NOT NULL DEFAULT now(),
        placed_by        uuid NOT NULL,
        placed_by_name   varchar(160) NOT NULL,
        moved_at         timestamptz,
        moved_reason     varchar(10),
        created_at       timestamptz NOT NULL DEFAULT now(),
        created_by       uuid NOT NULL,
        updated_at       timestamptz NOT NULL DEFAULT now(),
        updated_by       uuid NOT NULL,
        PRIMARY KEY (tenant_id, id),
        CONSTRAINT staging_placements_bin_fk FOREIGN KEY (tenant_id, warehouse_id, bin_id)
          REFERENCES commercial.warehouse_bins (tenant_id, warehouse_id, id),
        -- Cerrar la fila es coherente o no es: fecha y motivo juntos. ⛔ coalesce: un IN con NULL pasa el CHECK.
        CONSTRAINT staging_placements_mover_ck CHECK (coalesce(
          CASE WHEN moved_at IS NULL THEN moved_reason IS NULL
               ELSE moved_reason IN ('movido', 'cargado') AND moved_at >= placed_at END, false))
      )`);
    // Un bulto, una posición a la vez.
    await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_staging_placements_bulto_vivo
      ON ${T} (tenant_id, check_id, bulto_tipo, bulto_numero) WHERE moved_at IS NULL`);
    // Qué hay en cada posición (la pantalla y la consola).
    await knex.raw(`CREATE INDEX IF NOT EXISTS idx_staging_placements_posicion
      ON ${T} (tenant_id, bin_id) WHERE moved_at IS NULL`);
  }

  // La posición es una `espera` activa: la familia vive en warehouse_bins, así que la revisa un trigger.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.staging_placements_es_espera() RETURNS trigger
    LANGUAGE plpgsql AS $$
    DECLARE fam text; est text;
    BEGIN
      SELECT familia, estado INTO fam, est FROM commercial.warehouse_bins
       WHERE tenant_id = NEW.tenant_id AND id = NEW.bin_id;
      IF fam IS DISTINCT FROM 'espera' THEN
        RAISE EXCEPTION 'La ubicación % no es una posición de embarque.', NEW.bin_id USING ERRCODE = '23514';
      END IF;
      IF est IS DISTINCT FROM 'activa' THEN
        RAISE EXCEPTION 'La posición no está activa (%).', est USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END $$`);
  await knex.raw(`DROP TRIGGER IF EXISTS trg_staging_placements_es_espera ON ${T}`);
  await knex.raw(`CREATE TRIGGER trg_staging_placements_es_espera
    BEFORE INSERT OR UPDATE OF bin_id ON ${T}
    FOR EACH ROW EXECUTE FUNCTION commercial.staging_placements_es_espera()`);

  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS staging_placements_tenant ON ${T}`);
  await knex.raw(`CREATE POLICY staging_placements_tenant ON ${T}
    USING (tenant_id = public.current_tenant_id())
    WITH CHECK (tenant_id = public.current_tenant_id())`);
  // Sin DELETE: la historia de dónde esperó cada bulto no se borra. Los privilegios por omisión de `commercial`
  // ya dan DELETE a toda tabla nueva (GP.11.2): se quita explícito.
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${T} TO app_runtime`);
  await knex.raw(`REVOKE DELETE, TRUNCATE ON ${T} FROM app_runtime`);
  await knex.raw(`COMMENT ON TABLE ${T} IS
    '[GP.14.2] Qué bulto del checado espera en qué posición de embarque (familia espera, D16). Una fila viva por bulto; varios pedidos por posición. Al moverlo o cargarlo se cierra (moved_at, moved_reason). Dato propio; nunca se borra.'`);

  // ── COMPUERTA: RLS habilitado y forzado ──────────────────────────────────────────────────────
  const { rows } = await knex.raw(`
    SELECT c.relrowsecurity AS on, c.relforcerowsecurity AS forced
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'commercial' AND c.relname = 'staging_placements'`);
  if (!rows[0]?.on || !rows[0]?.forced) throw new Error('[GP.14.2] RLS no quedó habilitado y forzado en staging_placements.');
};

/** Deshace lo que hizo el `up`. Lo acomodado es trabajo de piso: sólo se deshace vacío. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL row_security = off`);
  if (await knex.schema.withSchema('commercial').hasTable('staging_placements')) {
    const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${T}`);
    if (rows[0].n > 0) throw new Error(`[GP.14.2] down abortado: ${T} tiene ${rows[0].n} fila(s).`);
  }
  await knex.raw(`DROP TABLE IF EXISTS ${T}`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.staging_placements_es_espera()`);
  await knex.raw(`ALTER TABLE ${BINS} DROP CONSTRAINT IF EXISTS ck_wh_bins_espera`);
};
