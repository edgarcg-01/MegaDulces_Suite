'use strict';
/**
 * `[PAM.1.7]` R1.3 · C0 — **El plan del proveedor**: lo que cada proveedor compromete con Mercadotecnia para su
 * año, de febrero a enero, renglón por renglón, y la liga de cada acuerdo MKTN001 a su renglón. Ficha R1.3 de
 * `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md` §3, firmada por Edgar el 2026-12-23 (D40–D52).
 *
 * ── Lo medido antes (sólo lectura, el repo y una base local) ─────────────────────────────────
 *  · `catalog.suppliers`, `catalog.seasons` y `budget.campaigns` tienen `UNIQUE (tenant_id, id)`: las llaves
 *    compuestas de los renglones caben sin tocarlas.
 *  · `commercial.promo_agreements` se descarta con `deleted_at` (nunca se borra) y su `monto` es antes de IVA,
 *    numeric(14,2), vacío si no se pactó (D41). El renglón guarda la misma base: se pueden comparar.
 *  · La máquina de estados compartida (`analytics.state_machine_transitions` + `analytics.log_state_transition`,
 *    [ICR.R3]) ya la usa CPK.1.1: el estado del plan y el del renglón pasan por ahí (ley 3, ley 9).
 *
 * ── Por qué tablas nuevas, habiendo buscado antes (ley 9) ────────────────────────────────────
 *  · El Plan de trabajo de Compras (PQ.3.11) no tiene tabla: es una reunión `work_plan` en Citas, sin montos ni
 *    meses, por año de calendario y con dueño de Compras. D40 (Edgar): tabla propia de Mercadotecnia; Compras lee
 *    el avance por la vista, sin montos.
 *
 * ── Qué crea ──────────────────────────────────────────────────────────────────────────────────
 *  1. `mkt_supplier_plans`: uno vigente por proveedor del catálogo y año (un cancelado no ocupa el lugar), con
 *     versión para que dos personas no se pisen el borrador y con quién lo comprometió, cerró o canceló.
 *  2. `mkt_supplier_plan_lines`: el mes (uno de los doce del año del plan, D45), la temporada o la campaña, la
 *     activación, el canal (D46), el tipo de apoyo y el valor en pesos antes de IVA (D42, D43). Un plan
 *     comprometido no se edita: se ajusta con motivo y llave de idempotencia (D47); lo frena la base.
 *  3. `mkt_supplier_plan_files`: la evidencia del plan (el correo del proveedor al comprometer; la del ajuste,
 *     opcional, D52). Registro propio: el guardado de Acuerdos está atado al acuerdo.
 *  4. En el acuerdo, `supplier_plan_line_id`: cada acuerdo va completo a un renglón (D51). La base frena una liga
 *     de otro proveedor o de otro año (el año sale de la fecha de inicio) y anota cada cambio de liga con quién y
 *     por qué en `mkt_supplier_plan_link_log`, por el camino que sea.
 *  5. `v_mkt_supplier_plan_progress`: el avance por plan para Compras, con conteos y porcentajes, sin montos.
 *  6. La llave `MKT_SUPPLIER_PLANS_AUTORIZAR`, sólo para `jefe_marketing` (D48).
 *
 * Lo que NO hace: no toca el calendario (R1.1) ni la clasificación de R1.2; el candado por proveedor y año es
 * `pg_advisory_xact_lock` en el servicio (C2), no un objeto de la base.
 *
 * Idempotente paso por paso. Liviana: tablas vacías, una columna NULL y un CHECK que todas las filas cumplen.
 *
 * @param { import("knex").Knex } knex
 */

const A = 'commercial.promo_agreements';
const PLAN = 'commercial.mkt_supplier_plans';
const RENGLON = 'commercial.mkt_supplier_plan_lines';
const EVIDENCIA = 'commercial.mkt_supplier_plan_files';
const LIGAS = 'commercial.mkt_supplier_plan_link_log';
const VISTA = 'commercial.v_mkt_supplier_plan_progress';
const MAPA = 'analytics.state_machine_transitions';
const DUENO = 'PAM.R1.3 · firmada por Edgar el 2026-12-23';
const LLAVE = 'MKT_SUPPLIER_PLANS_AUTORIZAR';
/** D48: sólo la jefatura. `superadmin` pasa todo por god-mode, no hace falta repartírsela. */
const JEFATURA = ['jefe_marketing'];

// ⛔ La misma lista va en el mapa y en el CHECK: si cambia una, cae la verificación del final.
const MAQUINAS = {
  mkt_supplier_plan: {
    estados: ['borrador', 'comprometido', 'cerrado', 'cancelado'],
    transiciones: [
      [null, 'borrador'],
      ['borrador', 'comprometido'], ['borrador', 'cancelado'],
      ['comprometido', 'cerrado'], ['comprometido', 'cancelado'],
    ],
  },
  mkt_supplier_plan_line: {
    estados: ['activo', 'cancelado'],
    transiciones: [[null, 'activo'], ['activo', 'cancelado']],
  },
};
const CANALES = ['punto_venta', 'rd_vecinal', 'mayoreo', 'todos'];
const APOYOS = ['dinero', 'producto', 'promocional'];
const EVIDENCIAS = ['aceptacion', 'ajuste'];

const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

const AUDITORIA = `
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid,
  deleted_at  timestamptz,
  deleted_by  uuid`;

async function addColumn(knex, tabla, columna, ddl) {
  const [schema, table] = tabla.split('.');
  if (!(await knex.schema.withSchema(schema).hasColumn(table, columna))) {
    await knex.raw(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${ddl}`);
  }
}

async function dropColumn(knex, tabla, columna) {
  const [schema, table] = tabla.split('.');
  if (await knex.schema.withSchema(schema).hasColumn(table, columna)) {
    await knex.raw(`ALTER TABLE ${tabla} DROP COLUMN ${columna}`);
  }
}

/** Reemplaza un CHECK por nombre (DROP IF EXISTS + ADD): re-correrla deja lo mismo. */
async function ponerCheck(knex, tabla, nombre, expr) {
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

/** Agrega una llave foránea sólo si no existe (no se re-valida en cada corrida). */
async function ponerFk(knex, tabla, nombre, ddl) {
  const { rows } = await knex.raw(
    `SELECT 1 FROM pg_constraint WHERE conname = ? AND conrelid = ?::regclass`,
    [nombre, tabla],
  );
  if (!rows.length) await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} ${ddl}`);
}

/**
 * RLS por tenant y los permisos exactos de la app. ⛔ No conceder NO es quitar: el esquema puede dar todo por
 * omisión (lección de [ALC.7.13b]), así que lo que no va se revoca.
 */
async function rlsPorTenant(knex, tabla, concede, revoca) {
  await knex.raw(`ALTER TABLE ${tabla} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${tabla} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${tabla}`);
  await knex.raw(`
    CREATE POLICY tenant_isolation ON ${tabla}
      USING (tenant_id = public.current_tenant_id())
      WITH CHECK (tenant_id = public.current_tenant_id())`);
  await knex.raw(`GRANT ${concede} ON ${tabla} TO app_runtime`);
  await knex.raw(`REVOKE ${revoca} ON ${tabla} FROM app_runtime`);
}

async function disparador(knex, tabla, nombre, cuando, funcion) {
  await knex.raw(`DROP TRIGGER IF EXISTS ${nombre} ON ${tabla}`);
  await knex.raw(`CREATE TRIGGER ${nombre} ${cuando} ON ${tabla} FOR EACH ROW EXECUTE FUNCTION ${funcion}`);
}

/** Suma la llave sólo donde nunca se tocó (`IS NULL`): un `false` es una decisión de alguien y no se pisa. */
async function otorgar(knex, clave, roles) {
  const { rows } = await knex.raw(
    `SELECT role_name, permissions -> ?::text AS valor
       FROM identity.role_permissions
      WHERE role_name = ANY(?) AND deleted_at IS NULL`,
    [clave, roles],
  );
  const puestos = rows.filter((r) => r.valor === null).map((r) => r.role_name);
  const respetados = rows.filter((r) => r.valor !== null).map((r) => `${r.role_name}=${JSON.stringify(r.valor)}`);
  if (puestos.length) {
    await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE role_name = ANY(?) AND deleted_at IS NULL`,
      [clave, puestos],
    );
  }
  const faltan = roles.filter((r) => !rows.some((x) => x.role_name === r));
  return { puestos, respetados, faltan };
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // El rastro y el mapa de la máquina compartida tienen que existir: sin ellos el estado saldría mudo.
  for (const t of [MAPA, 'analytics.state_transitions', 'commercial.mkt_activities']) {
    const { rows } = await knex.raw(`SELECT to_regclass(?) AS r`, [t]);
    if (!rows[0].r) throw new Error(`[PAM.1.7] falta ${t} (ICR.R3 o PAM R1.2): aplicalas antes`);
  }
  const { rows: fn } = await knex.raw(`SELECT to_regprocedure('analytics.log_state_transition()') AS f`);
  if (!fn[0].f) throw new Error('[PAM.1.7] falta analytics.log_state_transition() ([ICR.R3a])');

  // ── 0 · El año del plan sale de la fecha de inicio, en un solo lugar (D45) ───────────────────
  // «Plan 2027» va del 1-feb-2027 al 31-ene-2028: restar un mes deja el año del plan.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.mkt_plan_year(d date) RETURNS integer
      LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS
    $$ SELECT EXTRACT(YEAR FROM (d - interval '1 month'))::integer $$`);
  await knex.raw(`COMMENT ON FUNCTION commercial.mkt_plan_year(date) IS
    '[PAM.1.7] D45: el año del plan de Mercadotecnia al que pertenece una fecha. El plan N va de febrero de N a enero de N+1. La misma regla vive en libs/commercial (C1) y una prueba las compara.'`);

  // ── 1 · El plan ───────────────────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${PLAN} (
      id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id              uuid NOT NULL REFERENCES identity.tenants (id),
      supplier_id            uuid NOT NULL,
      plan_year              smallint NOT NULL,
      status                 varchar(16) NOT NULL DEFAULT 'borrador',
      version                integer NOT NULL DEFAULT 1,
      committed_by           uuid,
      committed_by_username  varchar(80),
      committed_at           timestamptz,
      closed_by              uuid,
      closed_by_username     varchar(80),
      closed_at              timestamptz,
      cancelled_by           uuid,
      cancelled_by_username  varchar(80),
      cancelled_at           timestamptz,
      cancel_reason          varchar(300),${AUDITORIA},
      CONSTRAINT mkt_supplier_plans_tenant_id_uk UNIQUE (tenant_id, id),
      CONSTRAINT mkt_supplier_plans_tenant_id_year_uk UNIQUE (tenant_id, id, plan_year)
    )`);
  await ponerCheck(knex, PLAN, 'mkt_supplier_plans_status_chk',
    `status IN (${lista(MAQUINAS.mkt_supplier_plan.estados)})`);
  await ponerCheck(knex, PLAN, 'mkt_supplier_plans_year_chk', `plan_year BETWEEN 2020 AND 2100`);
  await ponerCheck(knex, PLAN, 'mkt_supplier_plans_version_chk', `version >= 1`);
  // Cada estado con sus campos, ni uno de más: comprometido dice quién y cuándo; cancelado, por qué.
  await ponerCheck(knex, PLAN, 'mkt_supplier_plans_estado_chk', `
    (status = 'borrador' AND committed_at IS NULL AND closed_at IS NULL AND cancelled_at IS NULL)
    OR (status = 'comprometido' AND committed_at IS NOT NULL AND committed_by IS NOT NULL
        AND closed_at IS NULL AND cancelled_at IS NULL)
    OR (status = 'cerrado' AND committed_at IS NOT NULL AND closed_at IS NOT NULL AND closed_by IS NOT NULL
        AND cancelled_at IS NULL)
    OR (status = 'cancelado' AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL AND closed_at IS NULL)`);
  await ponerCheck(knex, PLAN, 'mkt_supplier_plans_motivo_chk', `
    (status = 'cancelado') = (cancel_reason IS NOT NULL AND btrim(cancel_reason) <> '')`);
  // RESTRICT: un proveedor con plan no se borra del catálogo.
  await ponerFk(knex, PLAN, 'mkt_supplier_plans_supplier_fk',
    `FOREIGN KEY (tenant_id, supplier_id) REFERENCES catalog.suppliers (tenant_id, id) ON DELETE RESTRICT`);
  // Uno vigente por proveedor y año; un plan cancelado no ocupa el lugar.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_mkt_supplier_plans_vigente
                    ON ${PLAN} (tenant_id, supplier_id, plan_year)
                    WHERE status <> 'cancelado' AND deleted_at IS NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_mkt_supplier_plans_year ON ${PLAN} (tenant_id, plan_year)`);
  await rlsPorTenant(knex, PLAN, 'SELECT, INSERT, UPDATE', 'DELETE, TRUNCATE');

  // Lo que identifica al plan no cambia, y quién lo comprometió, cerró o canceló se escribe una sola vez.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.mkt_supplier_plans_guard() RETURNS trigger
      LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.supplier_id IS DISTINCT FROM OLD.supplier_id
         OR NEW.plan_year IS DISTINCT FROM OLD.plan_year OR NEW.created_at IS DISTINCT FROM OLD.created_at
         OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
        RAISE EXCEPTION 'PLAN_IDENTIDAD_FIJA: el proveedor y el año de un plan no cambian; se cancela y se abre otro'
          USING ERRCODE = '23514';
      END IF;
      IF (OLD.committed_at IS NOT NULL AND (NEW.committed_at IS DISTINCT FROM OLD.committed_at
            OR NEW.committed_by IS DISTINCT FROM OLD.committed_by
            OR NEW.committed_by_username IS DISTINCT FROM OLD.committed_by_username))
         OR (OLD.closed_at IS NOT NULL AND (NEW.closed_at IS DISTINCT FROM OLD.closed_at
            OR NEW.closed_by IS DISTINCT FROM OLD.closed_by))
         OR (OLD.cancelled_at IS NOT NULL AND (NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at
            OR NEW.cancelled_by IS DISTINCT FROM OLD.cancelled_by OR NEW.cancel_reason IS DISTINCT FROM OLD.cancel_reason)) THEN
        RAISE EXCEPTION 'PLAN_SELLADO: quién y cuándo se comprometió, cerró o canceló un plan no se reescribe'
          USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END $$`);
  await disparador(knex, PLAN, 'trg_mkt_supplier_plans_guard', 'BEFORE UPDATE',
    'commercial.mkt_supplier_plans_guard()');

  // ── 2 · Los renglones ─────────────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${RENGLON} (
      id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id              uuid NOT NULL REFERENCES identity.tenants (id),
      plan_id                uuid NOT NULL,
      plan_year              smallint NOT NULL,
      month                  date NOT NULL,
      season_id              uuid,
      campaign_id            uuid,
      activity_id            uuid NOT NULL,
      channel                varchar(16) NOT NULL,
      support_type           varchar(16) NOT NULL,
      description            varchar(300),
      amount_mxn_before_vat  numeric(14,2) NOT NULL,
      status                 varchar(12) NOT NULL DEFAULT 'activo',
      adjust_reason          varchar(300),
      idempotency_key        uuid,
      cancelled_by           uuid,
      cancelled_by_username  varchar(80),
      cancelled_at           timestamptz,
      cancel_reason          varchar(300),${AUDITORIA},
      CONSTRAINT mkt_supplier_plan_lines_tenant_id_uk UNIQUE (tenant_id, id)
    )`);
  await knex.raw(`COMMENT ON COLUMN ${RENGLON}.amount_mxn_before_vat IS
    '[PAM.1.7] Pesos mexicanos, antes de IVA (D41, D42): la misma base que promo_agreements.monto. El producto, a su costo de compra; el promocional, al valor de su factura.'`);
  await ponerCheck(knex, RENGLON, 'mkt_supplier_plan_lines_status_chk',
    `status IN (${lista(MAQUINAS.mkt_supplier_plan_line.estados)})`);
  await ponerCheck(knex, RENGLON, 'mkt_supplier_plan_lines_channel_chk', `channel IN (${lista(CANALES)})`);
  await ponerCheck(knex, RENGLON, 'mkt_supplier_plan_lines_support_chk', `support_type IN (${lista(APOYOS)})`);
  await ponerCheck(knex, RENGLON, 'mkt_supplier_plan_lines_amount_chk', `amount_mxn_before_vat > 0`);
  // D45: uno de los doce meses del año del plan, de febrero a enero, siempre el día primero.
  await ponerCheck(knex, RENGLON, 'mkt_supplier_plan_lines_month_chk', `
    EXTRACT(DAY FROM month) = 1
    AND month BETWEEN make_date(plan_year, 2, 1) AND make_date(plan_year + 1, 1, 1)`);
  await ponerCheck(knex, RENGLON, 'mkt_supplier_plan_lines_temporada_chk',
    `season_id IS NULL OR campaign_id IS NULL`);
  // D43: lo que no es dinero se describe; una descripción nunca va en blanco.
  await ponerCheck(knex, RENGLON, 'mkt_supplier_plan_lines_description_chk', `
    (description IS NULL OR btrim(description) <> '') AND (support_type = 'dinero' OR description IS NOT NULL)`);
  await ponerCheck(knex, RENGLON, 'mkt_supplier_plan_lines_adjust_chk',
    `adjust_reason IS NULL OR btrim(adjust_reason) <> ''`);
  await ponerCheck(knex, RENGLON, 'mkt_supplier_plan_lines_estado_chk', `
    (status = 'activo' AND cancelled_at IS NULL AND cancel_reason IS NULL)
    OR (status = 'cancelado' AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL
        AND cancel_reason IS NOT NULL AND btrim(cancel_reason) <> '')`);
  // El año viaja en la llave: un renglón no puede decir un año y su plan otro.
  await ponerFk(knex, RENGLON, 'mkt_supplier_plan_lines_plan_fk',
    `FOREIGN KEY (tenant_id, plan_id, plan_year) REFERENCES ${PLAN} (tenant_id, id, plan_year) ON DELETE RESTRICT`);
  // RESTRICT, no SET NULL: en una llave compuesta, SET NULL vaciaría también `tenant_id`.
  await ponerFk(knex, RENGLON, 'mkt_supplier_plan_lines_season_fk',
    `FOREIGN KEY (tenant_id, season_id) REFERENCES catalog.seasons (tenant_id, id) ON DELETE RESTRICT`);
  await ponerFk(knex, RENGLON, 'mkt_supplier_plan_lines_campaign_fk',
    `FOREIGN KEY (tenant_id, campaign_id) REFERENCES budget.campaigns (tenant_id, id) ON DELETE RESTRICT`);
  await ponerFk(knex, RENGLON, 'mkt_supplier_plan_lines_activity_fk',
    `FOREIGN KEY (tenant_id, activity_id) REFERENCES commercial.mkt_activities (tenant_id, id)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_mkt_supplier_plan_lines_plan ON ${RENGLON} (tenant_id, plan_id)`);
  // Ley 6: repetir un ajuste no duplica el renglón.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_mkt_supplier_plan_lines_idempotency
                    ON ${RENGLON} (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL`);
  // DELETE sólo para quitar renglones de un borrador; la guarda de abajo lo frena en lo demás.
  await rlsPorTenant(knex, RENGLON, 'SELECT, INSERT, UPDATE, DELETE', 'TRUNCATE');

  // D47: un plan comprometido no se edita, se ajusta. Lo frena la base por cualquier camino (ley 16).
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.mkt_supplier_plan_lines_guard() RETURNS trigger
      LANGUAGE plpgsql AS $$
    DECLARE
      v_estado text;
    BEGIN
      SELECT p.status INTO v_estado FROM commercial.mkt_supplier_plans p
       WHERE p.id = COALESCE(NEW.plan_id, OLD.plan_id) AND p.tenant_id = COALESCE(NEW.tenant_id, OLD.tenant_id);

      IF TG_OP = 'DELETE' THEN
        IF v_estado IS DISTINCT FROM 'borrador' THEN
          RAISE EXCEPTION 'RENGLON_ASENTADO: sólo se quitan renglones de un plan en borrador (el plan está «%»); se cancela con motivo', v_estado
            USING ERRCODE = '23514';
        END IF;
        RETURN OLD;
      END IF;

      IF TG_OP = 'INSERT' THEN
        IF v_estado = 'comprometido' THEN
          IF NEW.adjust_reason IS NULL OR NEW.idempotency_key IS NULL THEN
            RAISE EXCEPTION 'RENGLON_AJUSTE: a un plan comprometido sólo se agrega un renglón por ajuste, con motivo y llave de idempotencia'
              USING ERRCODE = '23514';
          END IF;
        ELSIF v_estado IS DISTINCT FROM 'borrador' THEN
          RAISE EXCEPTION 'RENGLON_PLAN_CERRADO: el plan está «%» y no recibe renglones', coalesce(v_estado, 'sin plan')
            USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END IF;

      IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.plan_id IS DISTINCT FROM OLD.plan_id
         OR NEW.plan_year IS DISTINCT FROM OLD.plan_year OR NEW.created_at IS DISTINCT FROM OLD.created_at
         OR NEW.created_by IS DISTINCT FROM OLD.created_by
         OR (OLD.idempotency_key IS NOT NULL AND NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key) THEN
        RAISE EXCEPTION 'RENGLON_IDENTIDAD_FIJA: un renglón no cambia de plan' USING ERRCODE = '23514';
      END IF;
      IF v_estado IS DISTINCT FROM 'borrador' AND (
           NEW.month IS DISTINCT FROM OLD.month OR NEW.season_id IS DISTINCT FROM OLD.season_id
           OR NEW.campaign_id IS DISTINCT FROM OLD.campaign_id OR NEW.activity_id IS DISTINCT FROM OLD.activity_id
           OR NEW.channel IS DISTINCT FROM OLD.channel OR NEW.support_type IS DISTINCT FROM OLD.support_type
           OR NEW.description IS DISTINCT FROM OLD.description
           OR NEW.amount_mxn_before_vat IS DISTINCT FROM OLD.amount_mxn_before_vat
           OR NEW.adjust_reason IS DISTINCT FROM OLD.adjust_reason) THEN
        RAISE EXCEPTION 'RENGLON_ASENTADO: el plan está «%»; un renglón comprometido no se edita, se cancela con motivo y se agrega otro', v_estado
          USING ERRCODE = '23514';
      END IF;
      IF v_estado NOT IN ('borrador', 'comprometido') AND NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION 'RENGLON_PLAN_CERRADO: el plan está «%» y sus renglones ya no cambian', v_estado
          USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END $$`);
  await disparador(knex, RENGLON, 'trg_mkt_supplier_plan_lines_guard', 'BEFORE INSERT OR UPDATE OR DELETE',
    'commercial.mkt_supplier_plan_lines_guard()');

  // ── 3 · La evidencia del plan ─────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${EVIDENCIA} (
      id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id             uuid NOT NULL REFERENCES identity.tenants (id),
      plan_id               uuid NOT NULL,
      line_id               uuid,
      kind                  varchar(16) NOT NULL,
      file_name             varchar(200) NOT NULL,
      storage_key           text NOT NULL,
      mime_type             varchar(100) NOT NULL,
      size_bytes            integer NOT NULL,
      note                  varchar(300),
      uploaded_by           uuid,
      uploaded_by_username  varchar(80),
      uploaded_at           timestamptz NOT NULL DEFAULT now(),
      deleted_at            timestamptz,
      deleted_by            uuid,
      CONSTRAINT mkt_supplier_plan_files_tenant_id_uk UNIQUE (tenant_id, id)
    )`);
  await ponerCheck(knex, EVIDENCIA, 'mkt_supplier_plan_files_kind_chk', `kind IN (${lista(EVIDENCIAS)})`);
  await ponerCheck(knex, EVIDENCIA, 'mkt_supplier_plan_files_size_chk', `size_bytes > 0`);
  await ponerCheck(knex, EVIDENCIA, 'mkt_supplier_plan_files_texto_chk',
    `btrim(file_name) <> '' AND btrim(storage_key) <> ''`);
  await ponerFk(knex, EVIDENCIA, 'mkt_supplier_plan_files_plan_fk',
    `FOREIGN KEY (tenant_id, plan_id) REFERENCES ${PLAN} (tenant_id, id) ON DELETE RESTRICT`);
  await ponerFk(knex, EVIDENCIA, 'mkt_supplier_plan_files_line_fk',
    `FOREIGN KEY (tenant_id, line_id) REFERENCES ${RENGLON} (tenant_id, id) ON DELETE RESTRICT`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_mkt_supplier_plan_files_plan
                    ON ${EVIDENCIA} (tenant_id, plan_id) WHERE deleted_at IS NULL`);
  // Se retira con `deleted_at`, nunca se borra.
  await rlsPorTenant(knex, EVIDENCIA, 'SELECT, INSERT, UPDATE', 'DELETE, TRUNCATE');

  // ── 4 · La liga del acuerdo a su renglón, y su historial ───────────────────────────────────
  await addColumn(knex, A, 'supplier_plan_line_id', 'uuid');
  await ponerFk(knex, A, 'promo_agreements_supplier_plan_line_fk',
    `FOREIGN KEY (tenant_id, supplier_plan_line_id) REFERENCES ${RENGLON} (tenant_id, id) ON DELETE RESTRICT`);
  // D50: un acuerdo ligado nace del plan y trae su proveedor del catálogo.
  await ponerCheck(knex, A, 'promo_agreements_plan_link_chk', `
    supplier_plan_line_id IS NULL OR (origin = 'plan_proveedor' AND supplier_id IS NOT NULL)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_promo_agreements_supplier_plan_line
                    ON ${A} (tenant_id, supplier_plan_line_id) WHERE supplier_plan_line_id IS NOT NULL`);

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${LIGAS} (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id     uuid NOT NULL REFERENCES identity.tenants (id),
      agreement_id  uuid NOT NULL,
      from_line_id  uuid,
      to_line_id    uuid,
      reason        varchar(300),
      actor         text,
      actor_source  text,
      db_role       text NOT NULL DEFAULT current_user,
      changed_at    timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT mkt_supplier_plan_link_log_agreement_fk FOREIGN KEY (tenant_id, agreement_id)
        REFERENCES ${A} (tenant_id, id) ON DELETE RESTRICT,
      CONSTRAINT mkt_supplier_plan_link_log_from_fk FOREIGN KEY (tenant_id, from_line_id)
        REFERENCES ${RENGLON} (tenant_id, id) ON DELETE RESTRICT,
      CONSTRAINT mkt_supplier_plan_link_log_to_fk FOREIGN KEY (tenant_id, to_line_id)
        REFERENCES ${RENGLON} (tenant_id, id) ON DELETE RESTRICT,
      CONSTRAINT mkt_supplier_plan_link_log_cambio_chk CHECK (from_line_id IS DISTINCT FROM to_line_id),
      CONSTRAINT mkt_supplier_plan_link_log_motivo_chk CHECK (
        from_line_id IS NULL OR (reason IS NOT NULL AND btrim(reason) <> ''))
    )`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_mkt_supplier_plan_link_log_agreement
                    ON ${LIGAS} (tenant_id, agreement_id, changed_at)`);
  // El historial sólo crece (ley 3).
  await rlsPorTenant(knex, LIGAS, 'SELECT, INSERT', 'UPDATE, DELETE, TRUNCATE');

  // La liga tiene sentido o no se guarda: mismo proveedor, mismo año (por la fecha de inicio) y, al ligar, un
  // renglón activo. Corregir una liga exige motivo (`app.reason`). Si cambian el proveedor, la fecha o el origen
  // de un acuerdo ligado, se revisa otra vez (ficha R1.3, «Por dónde pasa cada camino que escribe»).
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.promo_agreements_plan_link_guard() RETURNS trigger
      LANGUAGE plpgsql AS $$
    DECLARE
      v_proveedor uuid;
      v_anio      integer;
      v_renglon   text;
      v_liga_nueva boolean := TG_OP = 'INSERT' OR NEW.supplier_plan_line_id IS DISTINCT FROM OLD.supplier_plan_line_id;
    BEGIN
      IF TG_OP = 'UPDATE' AND OLD.supplier_plan_line_id IS NOT NULL AND v_liga_nueva
         AND NULLIF(btrim(current_setting('app.reason', true)), '') IS NULL THEN
        RAISE EXCEPTION 'PLAN_LIGA_SIN_MOTIVO: cambiar el renglón de un acuerdo ya ligado pide motivo'
          USING ERRCODE = '23514';
      END IF;
      IF NEW.supplier_plan_line_id IS NULL THEN RETURN NEW; END IF;

      SELECT p.supplier_id, p.plan_year, l.status INTO v_proveedor, v_anio, v_renglon
        FROM commercial.mkt_supplier_plan_lines l
        JOIN commercial.mkt_supplier_plans p ON p.tenant_id = l.tenant_id AND p.id = l.plan_id
       WHERE l.tenant_id = NEW.tenant_id AND l.id = NEW.supplier_plan_line_id;

      IF NEW.supplier_id IS NULL THEN
        RAISE EXCEPTION 'PLAN_LIGA_SIN_PROVEEDOR: un acuerdo del plan trae su proveedor del catálogo (D50)'
          USING ERRCODE = '23514';
      END IF;
      IF NEW.supplier_id IS DISTINCT FROM v_proveedor THEN
        RAISE EXCEPTION 'PLAN_LIGA_OTRO_PROVEEDOR: el renglón es del plan de otro proveedor'
          USING ERRCODE = '23514';
      END IF;
      IF commercial.mkt_plan_year(NEW.vigencia_desde) IS DISTINCT FROM v_anio THEN
        RAISE EXCEPTION 'PLAN_LIGA_OTRO_ANIO: el acuerdo empieza en el plan % y el renglón es del plan %',
          commercial.mkt_plan_year(NEW.vigencia_desde), v_anio
          USING ERRCODE = '23514';
      END IF;
      IF v_liga_nueva AND v_renglon IS DISTINCT FROM 'activo' THEN
        RAISE EXCEPTION 'PLAN_LIGA_RENGLON_CANCELADO: no se liga un acuerdo a un renglón cancelado'
          USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END $$`);
  await disparador(knex, A, 'trg_promo_agreements_plan_link_guard',
    'BEFORE INSERT OR UPDATE OF supplier_plan_line_id, supplier_id, vigencia_desde, origin',
    'commercial.promo_agreements_plan_link_guard()');

  // Cada cambio de liga deja quién y por qué, por el camino que sea (ley 3). Quién: `app.actor` o, si no lo
  // pusieron, quien creó el acuerdo; por qué: `app.reason`. Mismo criterio que `analytics.log_state_transition`.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.promo_agreements_plan_link_log() RETURNS trigger
      LANGUAGE plpgsql AS $$
    DECLARE
      v_de     uuid := CASE WHEN TG_OP = 'UPDATE' THEN OLD.supplier_plan_line_id END;
      v_actor  text := NULLIF(current_setting('app.actor', true), '');
      v_origen text := 'app.actor';
    BEGIN
      IF NEW.supplier_plan_line_id IS NOT DISTINCT FROM v_de THEN RETURN NULL; END IF;
      IF v_actor IS NULL AND NEW.created_by IS NOT NULL THEN
        v_actor := NEW.created_by::text; v_origen := 'created_by';
      ELSIF v_actor IS NULL THEN
        v_origen := NULL;
      END IF;
      INSERT INTO commercial.mkt_supplier_plan_link_log
        (tenant_id, agreement_id, from_line_id, to_line_id, reason, actor, actor_source)
      VALUES (NEW.tenant_id, NEW.id, v_de, NEW.supplier_plan_line_id,
              NULLIF(btrim(current_setting('app.reason', true)), ''), v_actor, v_origen);
      RETURN NULL;
    END $$`);
  await disparador(knex, A, 'trg_promo_agreements_plan_link_log',
    'AFTER INSERT OR UPDATE OF supplier_plan_line_id',
    'commercial.promo_agreements_plan_link_log()');

  // ── 5 · Las dos máquinas de estado, en el mapa compartido (ley 3, ley 5) ─────────────────────
  const { rows: tenants } = await knex.raw(`SELECT id FROM identity.tenants`);
  for (const { id: tenant } of tenants) {
    for (const [maquina, { transiciones }] of Object.entries(MAQUINAS)) {
      for (const [de, a] of transiciones) {
        await knex.raw(
          `INSERT INTO ${MAPA} (tenant_id, machine, from_status, to_status, owner)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, machine, coalesce(from_status, ''), to_status) DO NOTHING`,
          [tenant, maquina, de, a, DUENO],
        );
      }
    }
  }
  // ⚠️ El nombre NO es `trg_state_transitions`: `estado-del-folio.it.spec.ts` (ICR.R3a) cuenta ese nombre en toda
  // la base (lección de CPK.1.1, PR #847). La función es la misma.
  await disparador(knex, PLAN, 'trg_msp_state_transitions', 'AFTER INSERT OR UPDATE OF status',
    `analytics.log_state_transition('mkt_supplier_plan')`);
  await disparador(knex, RENGLON, 'trg_mspl_state_transitions', 'AFTER INSERT OR UPDATE OF status',
    `analytics.log_state_transition('mkt_supplier_plan_line')`);

  // ── 6 · El avance para Compras: conteos y porcentajes, sin montos (D40) ─────────────────────
  // Firmado = acuerdos ligados autorizados, vigentes o cerrados; cumplido = cerrados; «no cumplió» aparte; los
  // firmados sin monto se cuentan aparte y no entran al porcentaje (D49). Un acuerdo cuenta una vez: no se cruza
  // con sus canales. El porcentaje sólo existe para un plan comprometido o cerrado con renglones.
  await knex.raw(`
    CREATE OR REPLACE VIEW ${VISTA} WITH (security_invoker = true) AS
    WITH renglones AS (
      SELECT l.tenant_id, l.plan_id,
             count(*) FILTER (WHERE l.status = 'activo') AS lines_active,
             sum(l.amount_mxn_before_vat) FILTER (WHERE l.status = 'activo') AS comprometido
        FROM ${RENGLON} l
       WHERE l.deleted_at IS NULL
       GROUP BY l.tenant_id, l.plan_id
    ), acuerdos AS (
      SELECT l.tenant_id, l.plan_id,
             count(*) FILTER (WHERE a.status IN ('autorizado', 'vigente', 'cerrado')) AS agreements_signed,
             count(*) FILTER (WHERE a.status IN ('autorizado', 'vigente', 'cerrado') AND a.monto IS NULL)
               AS agreements_signed_without_amount,
             count(*) FILTER (WHERE a.status = 'cerrado') AS agreements_fulfilled,
             count(*) FILTER (WHERE a.status = 'no_cumplio') AS agreements_not_fulfilled,
             sum(a.monto) FILTER (WHERE a.status IN ('autorizado', 'vigente', 'cerrado')) AS firmado,
             sum(a.monto) FILTER (WHERE a.status = 'cerrado') AS cumplido
        FROM ${A} a
        JOIN ${RENGLON} l ON l.tenant_id = a.tenant_id AND l.id = a.supplier_plan_line_id
       WHERE a.deleted_at IS NULL
       GROUP BY l.tenant_id, l.plan_id
    )
    SELECT p.tenant_id,
           p.id AS plan_id,
           p.supplier_id,
           p.plan_year,
           p.status,
           COALESCE(r.lines_active, 0)::integer AS lines_active,
           COALESCE(x.agreements_signed, 0)::integer AS agreements_signed,
           COALESCE(x.agreements_signed_without_amount, 0)::integer AS agreements_signed_without_amount,
           COALESCE(x.agreements_fulfilled, 0)::integer AS agreements_fulfilled,
           COALESCE(x.agreements_not_fulfilled, 0)::integer AS agreements_not_fulfilled,
           CASE WHEN p.status IN ('comprometido', 'cerrado') AND r.comprometido > 0
                THEN round(100 * COALESCE(x.firmado, 0) / r.comprometido, 1) END AS signed_pct,
           CASE WHEN p.status IN ('comprometido', 'cerrado') AND r.comprometido > 0
                THEN round(100 * COALESCE(x.cumplido, 0) / r.comprometido, 1) END AS fulfilled_pct
      FROM ${PLAN} p
      LEFT JOIN renglones r ON r.tenant_id = p.tenant_id AND r.plan_id = p.id
      LEFT JOIN acuerdos x ON x.tenant_id = p.tenant_id AND x.plan_id = p.id
     WHERE p.deleted_at IS NULL`);
  await knex.raw(`COMMENT ON VIEW ${VISTA} IS
    '[PAM.1.7] El avance de cada plan de proveedor para otros módulos (Compras, Plan de trabajo): conteos y porcentajes, SIN montos (D40). Los montos sólo los da la API de Mercadotecnia con la llave de gestionar Acuerdos.'`);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);

  for (const [t, c] of [
    [PLAN, '[PAM.1.7] El plan anual que un proveedor compromete con Mercadotecnia, de febrero a enero (D45). Uno vigente por proveedor y año. Estado por cambiarEstado(), máquina mkt_supplier_plan.'],
    [RENGLON, '[PAM.1.7] Un renglón del plan: mes, activación, canal, tipo de apoyo y valor antes de IVA. Comprometido no se edita: se ajusta (D47, trg_mkt_supplier_plan_lines_guard).'],
    [EVIDENCIA, '[PAM.1.7] La evidencia del plan: el correo del proveedor al comprometer y, opcional, la del ajuste (D52).'],
    [LIGAS, '[PAM.1.7] Cada vez que cambia el renglón al que va un acuerdo: de cuál a cuál, quién y por qué. Lo escribe trg_promo_agreements_plan_link_log.'],
  ]) {
    await knex.raw(`COMMENT ON TABLE ${t} IS '${c}'`);
  }

  // ── 7 · La llave de la jefatura (D48) ─────────────────────────────────────────────────────
  const r = await otorgar(knex, LLAVE, JEFATURA);

  // ── Lo que quedó, dicho en voz alta ──────────────────────────────────────────────────────
  for (const [maquina, { estados, transiciones }] of Object.entries(MAQUINAS)) {
    const fuera = await knex.raw(
      `SELECT DISTINCT to_status FROM ${MAPA} WHERE machine = ? AND to_status <> ALL (?::text[])`, [maquina, estados]);
    if (fuera.rows.length) throw new Error(`[PAM.1.7] el mapa de ${maquina} nombra estados que el CHECK no permite`);
    const m = await knex.raw(`SELECT count(*)::int AS n FROM ${MAPA} WHERE machine = ?`, [maquina]);
    console.log(`[PAM.1.7] mapa de ${maquina}: ${m.rows[0].n} transiciones (${transiciones.length} por tenant, ${tenants.length} tenant(s))`);
  }
  const d = await knex.raw(
    `SELECT table_name FROM information_schema.role_table_grants
      WHERE grantee = 'app_runtime' AND privilege_type = 'DELETE' AND table_schema = 'commercial'
        AND table_name IN ('mkt_supplier_plans', 'mkt_supplier_plan_files', 'mkt_supplier_plan_link_log')`);
  if (d.rows.length) throw new Error(`[PAM.1.7] app_runtime conserva DELETE sobre ${d.rows.map((x) => x.table_name).join(', ')}`);
  console.log(`[PAM.1.7] ${LLAVE}: otorgada a (${r.puestos.length}) ${r.puestos.join(', ') || '—'}`);
  if (r.respetados.length) console.log(`  ya tenían valor, NO se pisan: ${r.respetados.join(', ')}`);
  if (r.faltan.length) console.log(`  ⚠️ roles que no existen en esta base: ${r.faltan.join(', ')}`);
  console.log('  ⚠️ los permisos viajan en el JWT: la jefatura tiene que volver a entrar.');
};

/** Deshace EXACTAMENTE lo que hizo el `up`. ⛔ En prod el rastro de `analytics.state_transitions` no se borra. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // ⚠️ `permissions -> 'KEY' IS NOT NULL`, nunca el operador `?` de JSONB (knex lo toma por parámetro).
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE permissions -> ?::text IS NOT NULL`,
    [LLAVE, LLAVE],
  );
  await knex.raw(`DELETE FROM ${MAPA} WHERE machine = ANY(?)`, [Object.keys(MAQUINAS)]);
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
  await knex.raw(`DROP TRIGGER IF EXISTS trg_promo_agreements_plan_link_log ON ${A}`);
  await knex.raw(`DROP TRIGGER IF EXISTS trg_promo_agreements_plan_link_guard ON ${A}`);
  await knex.raw(`DROP TABLE IF EXISTS ${LIGAS}`);
  await knex.raw(`ALTER TABLE ${A} DROP CONSTRAINT IF EXISTS promo_agreements_plan_link_chk`);
  await knex.raw(`ALTER TABLE ${A} DROP CONSTRAINT IF EXISTS promo_agreements_supplier_plan_line_fk`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_promo_agreements_supplier_plan_line`);
  await dropColumn(knex, A, 'supplier_plan_line_id');
  await knex.raw(`DROP TABLE IF EXISTS ${EVIDENCIA}`);
  await knex.raw(`DROP TABLE IF EXISTS ${RENGLON}`);
  await knex.raw(`DROP TABLE IF EXISTS ${PLAN}`);
  for (const f of ['promo_agreements_plan_link_log()', 'promo_agreements_plan_link_guard()',
    'mkt_supplier_plan_lines_guard()', 'mkt_supplier_plans_guard()', 'mkt_plan_year(date)']) {
    await knex.raw(`DROP FUNCTION IF EXISTS commercial.${f}`);
  }
};
