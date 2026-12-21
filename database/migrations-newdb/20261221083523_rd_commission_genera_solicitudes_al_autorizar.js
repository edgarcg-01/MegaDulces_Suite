'use strict';
/**
 * `[RD.C1.7]` — **Autorizar la catorcena genera y firma sus solicitudes de gasto.** Quinta rebanada del paso de
 * pago (`FASE_RD_CIERRE.md`). Decisiones de Edgar el 2026-12-21:
 *   - «autorizar ya es firmar»: cada solicitud nace firmada por quien autorizó, y la firma la escribe en Kepler
 *     por el escritor que ya existe (interruptor `solicitud_gasto`);
 *   - «encendida desde la Q26»: la catorcena que se paga el 2027-01-02 ya no la teclea Prevención;
 *   - «se autoriza igual»: lo que no se pueda generar (sin destino, presupuesto de otro año…) queda dicho y lo
 *     teclea Prevención.
 *
 * ── La bandeja (ley 6) ──────────────────────────────────────────────────────────────────────
 * `commercial.commission_request_generations`: una fila por corrida y grupo (zona|tipo), escrita en la MISMA
 * transacción que aprueba. Después del commit, un proceso la lee y pide cada solicitud por el puerto de Finanzas.
 * Es una bandeja, no un libro: su estado cambia (pendiente → procesando → creada | fallo), por eso la app tiene
 * UPDATE; DELETE no. `id_cliente` es estable por corrida y grupo: repetir el pedido devuelve la misma solicitud.
 *
 * ── Desde cuándo (ley 5: la regla es un dato) ───────────────────────────────────────────────
 * `commission_periods.genera_solicitudes`: verdadero por omisión para las catorcenas que vengan, falso para las que
 * se pagaron antes del 2027-01-02 (ésas ya las tecleó Prevención; generarlas duplicaría el pago).
 *
 * ── Anular no deja un gasto sin corrida (ley 3) ─────────────────────────────────────────────────
 * Un disparador en `commission_runs`: con una solicitud ya pedida (`creada` o `procesando`), la corrida no se
 * anula; lo que aún no se pidió pasa a `no_generada`. Vale para todo camino que escriba, no sólo para la pantalla.
 *
 * ── Apagable por sucursal (ley 15) ──────────────────────────────────────────────────────────
 * Interruptor `comisiones_solicitudes` en `commercial.kepler_push_switch`, encendido en las 9 sucursales. Apagado
 * en una sucursal, su grupo queda «no generada» con el motivo, y lo teclea Prevención.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TABLA = 'commission_request_generations';
const TIPO = 'comisiones_solicitudes';
const SUCURSALES = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];
const DESDE_PAGO = '2027-01-02';
// ⛔ La misma lista que `ESTADOS_GENERACION` en commission-generacion.logic.ts; la prueba las cruza.
const ESTADOS = ['pendiente', 'procesando', 'creada', 'no_generada', 'fallo'];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

/** Los tipos que hoy acepta el CHECK del interruptor, leídos de la propia restricción: no se reescribe una lista de memoria. */
async function tiposActuales(knex) {
  const { rows } = await knex.raw(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = 'commercial.kepler_push_switch'::regclass AND conname = 'kepler_push_switch_tipo_ck'`);
  if (!rows.length) return [];
  return [...rows[0].def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);
}

async function rehacerCheck(knex, tipos) {
  const l = tipos.map((t) => `'${t.replace(/[^a-z_]/g, '')}'`).join(',');
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT IF EXISTS kepler_push_switch_tipo_ck`);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck CHECK (tipo IN (${l}))`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── Desde cuándo ─────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasColumn('commission_periods', 'genera_solicitudes'))) {
    await knex.raw(`ALTER TABLE commercial.commission_periods ADD COLUMN genera_solicitudes boolean NOT NULL DEFAULT true`);
    const r = await knex.raw(
      `UPDATE commercial.commission_periods SET genera_solicitudes = false WHERE pay_date < ?::date RETURNING id`, [DESDE_PAGO]);
    console.log(`  [RD.C1.7] genera_solicitudes = false en ${r.rows.length} catorcena(s) pagadas antes del ${DESDE_PAGO}`);
  }
  await knex.raw(`COMMENT ON COLUMN commercial.commission_periods.genera_solicitudes IS
    '[RD.C1.7] Al autorizar esta catorcena, la Suite genera y firma sus solicitudes de gasto. Falso en las pagadas antes del ${DESDE_PAGO}: ésas las tecleó Prevención.'`);

  // ── La bandeja ───────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) {
    await knex.schema.withSchema('commercial').createTable(TABLA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('period_id').notNullable().references('id').inTable('commercial.commission_periods');
      // Sin FK: la corrida aprobada no se borra, pero una anulada sí puede desaparecer al recalcular.
      t.uuid('run_id').notNullable();
      t.text('group_key').notNullable();
      t.text('sucursal');
      t.text('project_code');
      t.text('department_code');
      // Pesos sin impuestos (una comisión no lleva IVA).
      t.decimal('total', 14, 2).notNullable();
      t.integer('renglones').notNullable();
      // Lo que se pidió, tal cual: [{route_code, persona, importe}].
      t.jsonb('detalle').notNullable();
      t.uuid('id_cliente').notNullable();
      t.text('status').notNullable();
      t.text('motivo');
      t.uuid('expense_proof_id');
      t.text('kepler_request_status');
      t.integer('attempts').notNullable().defaultTo(0);
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by').notNullable();
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
    });
  }
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_status_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_status_ck CHECK (status IN (${lista(ESTADOS)}))`);
  // Lo que no se generó dice por qué; lo creado dice cuál vale es.
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_motivo_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_motivo_ck
                    CHECK ((status NOT IN ('no_generada', 'fallo') OR length(btrim(coalesce(motivo, ''))) > 0)
                           AND (status <> 'creada' OR expense_proof_id IS NOT NULL))`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${TABLA}_grupo ON commercial.${TABLA} (tenant_id, run_id, group_key)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${TABLA}_cliente ON commercial.${TABLA} (tenant_id, id_cliente)`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON commercial.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON commercial.${TABLA}
                    USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON commercial.${TABLA} TO app_runtime`);
  await knex.raw(`REVOKE DELETE, TRUNCATE ON commercial.${TABLA} FROM app_runtime`);
  const p = await knex.raw(`SELECT has_table_privilege('app_runtime', 'commercial.${TABLA}', 'DELETE') AS d`);
  if (p.rows[0].d) throw new Error(`[RD.C1.7] app_runtime conserva DELETE sobre ${TABLA}`);

  // ── Anular no deja un gasto sin corrida ──────────────────────────────────────────────────
  // SECURITY INVOKER: lee y marca la bandeja con el tenant de la sesión. El texto lleva el prefijo que la API
  // devuelve como 409 tal cual (`rechazoDeRevision`).
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.tg_commission_run_anula_solicitudes()
    RETURNS trigger LANGUAGE plpgsql
    SET search_path = pg_catalog, commercial
    AS $fn$
    DECLARE
      v_pedidas int;
    BEGIN
      IF NEW.status IS DISTINCT FROM 'anulado' OR OLD.status IS NOT DISTINCT FROM 'anulado' THEN
        RETURN NEW;
      END IF;
      SELECT count(*) INTO v_pedidas FROM commercial.${TABLA} g
       WHERE g.tenant_id = NEW.tenant_id AND g.run_id = NEW.id AND g.status IN ('creada', 'procesando');
      IF v_pedidas > 0 THEN
        RAISE EXCEPTION 'RD_REVISION: Esta catorcena ya generó % solicitud(es) de gasto. Cancélalas primero en Aprobación de gastos; después se puede anular la corrida.', v_pedidas;
      END IF;
      UPDATE commercial.${TABLA} g
         SET status = 'no_generada', motivo = 'La corrida se anuló antes de pedirla', updated_at = now(), updated_by = NEW.updated_by
       WHERE g.tenant_id = NEW.tenant_id AND g.run_id = NEW.id AND g.status IN ('pendiente', 'fallo');
      RETURN NEW;
    END
    $fn$`);
  await knex.raw(`DROP TRIGGER IF EXISTS tg_commission_run_anula_solicitudes ON commercial.commission_runs`);
  await knex.raw(`CREATE TRIGGER tg_commission_run_anula_solicitudes
                    BEFORE UPDATE OF status ON commercial.commission_runs
                    FOR EACH ROW EXECUTE FUNCTION commercial.tg_commission_run_anula_solicitudes()`);

  // ── El interruptor, encendido (decisión de Edgar: «encendida desde la Q26») ──────────────
  const tipos = await tiposActuales(knex);
  if (tipos.length && !tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch')
    .insert(SUCURSALES.map((s) => ({
      tenant_id: TENANT, sucursal: s, tipo: TIPO, encendida: true,
      nota: 'RD.C1.7: al autorizar la catorcena, la Suite genera y firma la solicitud de gasto de comisiones de esta sucursal. Apagado, la teclea Prevención.',
    })))
    .onConflict(['tenant_id', 'sucursal', 'tipo']).ignore();
  const { rows: [sw] } = await knex.raw(
    `SELECT count(*)::int n, count(*) FILTER (WHERE encendida)::int encendidas FROM commercial.kepler_push_switch WHERE tipo = ?`, [TIPO]);
  console.log(`  [RD.C1.7] interruptor '${TIPO}': ${sw.n} sucursal(es), ${sw.encendidas} encendida(s)`);
};

/** Con solicitudes ya creadas, quitar la bandeja borraría de qué corrida salió cada una: se dice y no se hace. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (await knex.schema.withSchema('commercial').hasTable(TABLA)) {
    const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${TABLA} WHERE expense_proof_id IS NOT NULL`);
    if (rows[0].n > 0) throw new Error(`[RD.C1.7] hay ${rows[0].n} solicitud(es) generadas: la bandeja es su procedencia`);
  }
  await knex.raw(`DROP TRIGGER IF EXISTS tg_commission_run_anula_solicitudes ON commercial.commission_runs`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.tg_commission_run_anula_solicitudes()`);
  await knex('commercial.kepler_push_switch').where({ tenant_id: TENANT, tipo: TIPO }).del();
  const tipos = (await tiposActuales(knex)).filter((t) => t !== TIPO);
  if (tipos.length) await rehacerCheck(knex, tipos);
  await knex.schema.withSchema('commercial').dropTableIfExists(TABLA);
  if (await knex.schema.withSchema('commercial').hasColumn('commission_periods', 'genera_solicitudes')) {
    await knex.raw(`ALTER TABLE commercial.commission_periods DROP COLUMN genera_solicitudes`);
  }
};
