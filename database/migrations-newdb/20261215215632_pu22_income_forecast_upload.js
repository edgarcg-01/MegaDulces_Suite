'use strict';
/**
 * `[PU.22]` — **El estimado de ingresos se sube desde la pantalla: borrador, vigente y reemplazado.** Ficha en
 * `docs/IMPLEMENTACION/FASES/FASE_PU_PRESUPUESTOS.md`, firmada por Edgar el 2026-12-15. ⛔ Sin montos: el repo es público.
 *
 * Hasta hoy una versión sólo entraba por migración (`[PU.13]`) y la vigente termina el 2026-12-31. De ella salen el tope
 * del Calendario de pagos (`[PU.14]`) y los días inhábiles de los depósitos de terminal (`[CB.102.3]`).
 *
 * ── 1. `budget.income_forecasts`: la versión tiene estado ───────────────────────────────────────────────────
 *  · `status`: `draft` (no mueve nada) → `active` (una sola) → `replaced`; o `draft` → `discarded`. Una `replaced` puede
 *    volver a `active`: ningún estado se queda sin salida salvo el descartado, que se vuelve a subir.
 *  · ⛔ `es_vigente` se queda porque lo leen tres consumidores; un CHECK impide que se contradiga con `status`.
 *  · un solo borrador por tenant (índice único parcial): dos personas no revisan archivos distintos sin saberlo.
 *  · de qué archivo salió (nombre, huella y rango) y sobre qué versión se armó: los días fuera del archivo se
 *    conservan de ésa, y si cambió mientras tanto el borrador no se puede poner vigente.
 *  · `status_history`: `[{at, status, by, note}]`, quién, cuándo y por qué (ley 3).
 *
 * ── 2. `budget.income_forecast_days.cap_amount`: con qué trabaja el tope ─────────────────────────────────────
 * La parte baja del rango de ese día. NULL = la versión no la trae y el tope trabaja con `monto`: las versiones viejas no
 * cambian. Nunca mayor que el estimado.
 *
 * ── 3. La llave `PRESUPUESTOS_INGRESOS_SUBIR`, a `finanzas` ─────────────────────────────────────────────────
 * Sólo sube o descarta un borrador: no pone vigente (eso pide `PRESUPUESTOS_APROBAR`, de `direccion`) ni cambia topes.
 * Las personas de `finanzas` tienen que volver a entrar: el JWT trae los permisos.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const V = 'budget.income_forecasts';
const D = 'budget.income_forecast_days';
const ESTADOS = ['draft', 'active', 'replaced', 'discarded'];
const CLAVE = 'PRESUPUESTOS_INGRESOS_SUBIR';
/** `superadmin` pasa por el nombre del rol (ADR-054); se le pone para que medir «quién puede» no mienta. */
const REPARTO = ['finanzas', 'superadmin'];

exports.CLAVE = CLAVE;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. La versión ────────────────────────────────────────────────────────────────────────────────────────
  const nueva = !(await knex.schema.withSchema('budget').hasColumn('income_forecasts', 'status'));
  await knex.raw(`
    ALTER TABLE ${V}
      ADD COLUMN IF NOT EXISTS status             text  NOT NULL DEFAULT 'draft',
      ADD COLUMN IF NOT EXISTS status_history     jsonb NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS source_file_name   text,
      ADD COLUMN IF NOT EXISTS source_file_sha256 text,
      ADD COLUMN IF NOT EXISTS source_from        date,
      ADD COLUMN IF NOT EXISTS source_to          date,
      ADD COLUMN IF NOT EXISTS base_forecast_id   uuid`);
  if (nueva) {
    const { rowCount } = await knex.raw(`
      UPDATE ${V} SET status = CASE WHEN es_vigente THEN 'active' ELSE 'replaced' END,
             status_history = jsonb_build_array(jsonb_build_object('at', created_at,
               'status', CASE WHEN es_vigente THEN 'active' ELSE 'replaced' END, 'by', coalesce(created_by, 'migracion'),
               'note', 'Entró por migración, antes de [PU.22]'))`);
    console.log(`  · [PU.22] ${rowCount} versión(es) que ya existían toman su estado de es_vigente.`);
  }
  const ck = async (tabla, nombre, expr) => {
    await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
    await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
  };
  await ck(V, 'income_forecasts_status_ck', `status IN (${ESTADOS.map((e) => `'${e}'`).join(', ')})`);
  await ck(V, 'income_forecasts_vigente_ck', `es_vigente = (status = 'active')`);
  // Un borrador siempre viene de un archivo. `IS NOT NULL` explícito: un CHECK que da NULL pasa.
  await ck(V, 'income_forecasts_source_ck', `status <> 'draft' OR (source_file_sha256 IS NOT NULL AND source_from IS NOT NULL
    AND source_to IS NOT NULL AND source_from >= desde AND source_to <= hasta AND source_to >= source_from)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_budget_income_forecasts_draft ON ${V} (tenant_id) WHERE status = 'draft'`);

  // ── 2. El día ────────────────────────────────────────────────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE ${D} ADD COLUMN IF NOT EXISTS cap_amount numeric(14,2)`);
  await ck(D, 'income_forecast_days_cap_ck', `cap_amount IS NULL OR (cap_amount >= 0 AND cap_amount <= monto)`);
  await knex.raw(`COMMENT ON COLUMN ${D}.cap_amount IS
    '[PU.22] Con cuánto de este día trabaja el tope de pago: la parte baja del rango. NULL = trabaja con monto.'`);

  // ── 3. La llave ──────────────────────────────────────────────────────────────────────────────────────────
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) { console.log('  ⚠️ [PU.22] no está el tenant mega_dulces en esta base: la llave no se reparte.'); return; }
  for (const rol of REPARTO) {
    const { rows } = await knex.raw(
      `UPDATE identity.role_permissions SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL RETURNING role_name`,
      [CLAVE, tenant, rol, CLAVE]);
    console.log(`  · [PU.22] ${rol} → ${rows.length ? CLAVE : '(no existe el rol, ya la tenía o está en false explícito)'}`);
  }
};

/** Quita la llave sólo donde está en `true`: un `false` puesto a mano se respeta. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
     WHERE (permissions -> ?)::text = 'true'`, [CLAVE, CLAVE]);
  await knex.raw(`ALTER TABLE ${D} DROP COLUMN IF EXISTS cap_amount`);
  await knex.raw(`DROP INDEX IF EXISTS budget.ux_budget_income_forecasts_draft`);
  await knex.raw(`
    ALTER TABLE ${V} DROP CONSTRAINT IF EXISTS income_forecasts_status_ck, DROP CONSTRAINT IF EXISTS income_forecasts_vigente_ck,
      DROP CONSTRAINT IF EXISTS income_forecasts_source_ck,
      DROP COLUMN IF EXISTS status, DROP COLUMN IF EXISTS status_history, DROP COLUMN IF EXISTS source_file_name,
      DROP COLUMN IF EXISTS source_file_sha256, DROP COLUMN IF EXISTS source_from, DROP COLUMN IF EXISTS source_to,
      DROP COLUMN IF EXISTS base_forecast_id`);
};
