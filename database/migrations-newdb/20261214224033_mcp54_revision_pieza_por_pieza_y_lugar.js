'use strict';
/**
 * `[MCP.54]` La revisión de preventa cuenta pieza por pieza lo corto, y el pedido revisado sale con su lugar.
 * Ficha en `FASE_MCP_ANEXO_TK_TICKET_EN_KEPLER_2026-12-05.md` §11 («sí» del PM, 2026-12-14).
 *
 * 1) La pregunta a Dirección (ley 5): hasta cuántos paquetes o piezas por renglón se cuentan pieza por pieza. Se
 *    siembra PENDIENTE con lo que pidió Dirección (10) como propuesta; rige cuando se contesta en
 *    /admin/definiciones. Sin respuesta, la revisión cuenta todo de una pasada, como antes. Sólo si existe
 *    `platform.business_definitions` (Fase DP).
 * 2) El lugar del pedido revisado, en la fila que ya tiene la revisión (`commercial.presale_picks`; ley 2: se
 *    extiende, no se copia): la posición de espera (`warehouse_bins` familia `espera`), su código y nivel como se
 *    vieron al revisar, piso o repisa, y la nota cuando no hubo posición. Columnas nuevas, nulas: ningún camino de
 *    inserción existente cambia.
 * 3) Las posiciones de espera pueden tener nivel 1–3 (N1 piso, N2–N3 repisa). GP.14 (`ck_wh_bins_espera`, NOT
 *    VALID) lo prohibía; si esa regla existe se reescribe igual salvo el nivel. Si no existe, no se crea aquí.
 *
 * Idempotente. Compatible con la API desplegada (no conoce las columnas nuevas).
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const PICKS = 'commercial.presale_picks';
const BINS = 'commercial.warehouse_bins';
const KEY = 'preventa.revision_pieza_por_pieza_hasta';
const ESPERA_RE = '^E(0[1-9]|[1-9][0-9])$';

async function existeConstraint(knex, tabla, nombre) {
  const r = await knex.raw(`SELECT 1 FROM pg_constraint WHERE conrelid = ?::regclass AND conname = ?`, [tabla, nombre]);
  return r.rows.length > 0;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 2) El lugar del pedido revisado ─────────────────────────────────────────────────────────
  const cols = [
    ['staging_bin_id', 'uuid'],
    ['staging_tier', 'varchar(6)'],
    ['staging_code', 'varchar(12)'],
    ['staging_nivel', 'smallint'],
    ['staging_note', 'text'],
  ];
  for (const [c, tipo] of cols) {
    if (!(await knex.schema.withSchema('commercial').hasColumn('presale_picks', c))) {
      await knex.raw(`ALTER TABLE ${PICKS} ADD COLUMN ${c} ${tipo}`);
    }
  }
  if (!(await existeConstraint(knex, PICKS, 'presale_picks_staging_tier_ck'))) {
    await knex.raw(`ALTER TABLE ${PICKS} ADD CONSTRAINT presale_picks_staging_tier_ck
      CHECK (staging_tier IS NULL OR staging_tier IN ('piso', 'repisa'))`);
  }
  // Con posición: código y nivel juntos. ⛔ coalesce: una comparación con NULL pasa el CHECK.
  if (!(await existeConstraint(knex, PICKS, 'presale_picks_staging_bin_ck'))) {
    await knex.raw(`ALTER TABLE ${PICKS} ADD CONSTRAINT presale_picks_staging_bin_ck CHECK (coalesce(
      CASE WHEN staging_bin_id IS NULL THEN staging_code IS NULL AND staging_nivel IS NULL
           ELSE staging_tier IS NOT NULL AND staging_code IS NOT NULL AND staging_nivel BETWEEN 1 AND 3 END, false))`);
  }
  if (!(await existeConstraint(knex, PICKS, 'presale_picks_staging_bin_fk'))) {
    await knex.raw(`ALTER TABLE ${PICKS} ADD CONSTRAINT presale_picks_staging_bin_fk
      FOREIGN KEY (tenant_id, staging_bin_id) REFERENCES ${BINS} (tenant_id, id)`);
  }
  // Para contar cuántos pedidos esperan en cada posición.
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_presale_picks_staging_bin ON ${PICKS} (tenant_id, staging_bin_id)
    WHERE staging_bin_id IS NOT NULL`);
  await knex.raw(`COMMENT ON COLUMN ${PICKS}.staging_bin_id IS
    '[MCP.54] La posición de espera (warehouse_bins familia espera) donde se dejó el pedido al revisarlo. NULL = sin posición (staging_note dice por qué) o revisión anterior.'`);

  // ── 3) Las posiciones de espera pueden tener nivel ──────────────────────────────────────────
  if (await existeConstraint(knex, BINS, 'ck_wh_bins_espera')) {
    await knex.raw(`ALTER TABLE ${BINS} DROP CONSTRAINT ck_wh_bins_espera`);
    await knex.raw(`ALTER TABLE ${BINS} ADD CONSTRAINT ck_wh_bins_espera CHECK (familia <> 'espera' OR coalesce(
        code ~ '${ESPERA_RE}' AND tipo IS NULL
        AND zona IS NULL AND pasillo IS NULL AND rack IS NULL AND (nivel IS NULL OR nivel BETWEEN 1 AND 3), false)) NOT VALID`);
    await knex.raw(`COMMENT ON CONSTRAINT ck_wh_bins_espera ON ${BINS} IS
      '[GP.14.1][MCP.54] Posición de embarque (familia espera): código E01-E99, sin tipo ni zona/pasillo/rack; nivel 1-3 (N1 piso, N2-N3 repisa) o sin nivel. NOT VALID: se exige a lo nuevo.'`);
  }

  // ── 1) La pregunta a Dirección ──────────────────────────────────────────────────────────────
  const { rows: [bd] } = await knex.raw(`SELECT to_regclass('platform.business_definitions') AS r`);
  const { rows: [t] } = await knex.raw('SELECT id FROM identity.tenants WHERE id = ?', [TENANT]);
  if (bd.r && t) {
    await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    await knex.raw(
      `INSERT INTO platform.business_definitions
         (tenant_id, key, area, consumer, question, decides, value_type, unit, suggested_value, suggested_source)
       VALUES (?, ?, 'comercial', 'commercial.presale_picks', ?, ?, 'number', 'paquetes o piezas', '10'::jsonb, ?)
       ON CONFLICT (tenant_id, key) DO NOTHING`,
      [TENANT, KEY,
        'En la revisión de preventa, ¿hasta cuántos paquetes o piezas por renglón se cuentan escaneando pieza por pieza? Arriba de eso, o en caja, bulto o cubeta, se escanea una vez y se teclea la cantidad.',
        'Dirección',
        'Dirección vía el dev, 2026-12-14 (MCP.54): «cuando son 10 paquetes o 10 piezas, que pasen uno por uno»'],
    );
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows: [usa] } = await knex.raw(`SELECT count(*)::int AS n FROM ${PICKS} WHERE staging_bin_id IS NOT NULL OR staging_note IS NOT NULL`)
    .catch(() => ({ rows: [{ n: 0 }] }));
  if (usa.n > 0) throw new Error(`[MCP.54] hay ${usa.n} revisiones con lugar: no se deshace sobre datos vivos`);
  const { rows: [bd] } = await knex.raw(`SELECT to_regclass('platform.business_definitions') AS r`);
  if (bd.r) {
    await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    await knex.raw(
      `DELETE FROM platform.business_definitions d WHERE d.tenant_id = ? AND d.key = ?
         AND NOT EXISTS (SELECT 1 FROM platform.business_definition_answers a WHERE a.definition_id = d.id)`,
      [TENANT, KEY],
    );
  }
  if (await existeConstraint(knex, BINS, 'ck_wh_bins_espera')) {
    await knex.raw(`ALTER TABLE ${BINS} DROP CONSTRAINT ck_wh_bins_espera`);
    await knex.raw(`ALTER TABLE ${BINS} ADD CONSTRAINT ck_wh_bins_espera CHECK (familia <> 'espera' OR coalesce(
        code ~ '${ESPERA_RE}' AND tipo IS NULL
        AND zona IS NULL AND pasillo IS NULL AND rack IS NULL AND nivel IS NULL, false)) NOT VALID`);
  }
  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_presale_picks_staging_bin`);
  for (const c of ['presale_picks_staging_bin_fk', 'presale_picks_staging_bin_ck', 'presale_picks_staging_tier_ck']) {
    await knex.raw(`ALTER TABLE ${PICKS} DROP CONSTRAINT IF EXISTS ${c}`);
  }
  for (const c of ['staging_note', 'staging_nivel', 'staging_code', 'staging_tier', 'staging_bin_id']) {
    await knex.raw(`ALTER TABLE ${PICKS} DROP COLUMN IF EXISTS ${c}`);
  }
};
