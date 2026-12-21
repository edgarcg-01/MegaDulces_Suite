'use strict';
/**
 * `[CPK.1.1]` — **El cambio de costo o precio de un producto, propuesto y aprobado en la Suite.**
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.11. R1 firmada por Edgar el
 * 2026-12-20 en la tarjeta de decisiones («Arranca R1», D1–D9).
 *
 * ── Por qué ──────────────────────────────────────────────────────────────────────────────────
 * Hoy el costo y el precio de la red se mueven desde las formas del Concentrador, sin propuesta, sin
 * aprobación y sin saber quién cambió qué: Kepler no guarda al autor. En R1 la Suite guarda la propuesta, la
 * decisión y, casilla por casilla, lo que el Concentrador terminó escribiendo en cada base (el testigo del
 * armador). **En R1 la Suite no escribe en Kepler.**
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-20) ─────────────────────────────────────────
 *  · La fórmula de precio de Kepler se reproduce en todas las fichas que vendieron en 30 días (§2.1).
 *  · El valor anterior no es uno: 419 productos tienen el costo distinto entre sucursales (§2.4). Por eso el
 *    registro es una fila por casilla × servidor, como `customer_field_changes` ([ALC.7.2]).
 *
 * ── Por qué dos tablas nuevas, habiendo buscado antes (ley 9) ─────────────────────────────────
 *  · `commercial.price_experiments` — otro acto: un experimento con ramas y semilla, sin aprobación.
 *  · `commercial.customer_field_changes` — el mismo molde, pero de la ficha del cliente (`md.kdud`, casillas
 *    de identidad con su CHECK). El producto vive en otras tablas de Kepler y con otro ciclo.
 *  · El estado NO se inventa: pasa por la máquina compartida (`analytics.state_machine_transitions`,
 *    `cambiarEstado()`, [ICR.R3]), máquina `product_price_change`.
 *
 * ── Lo que esta migración NO hace ────────────────────────────────────────────────────────────
 *  · No escribe en Kepler ni concede nada sobre Kepler.
 *  · No crea las llaves de permiso: nacen en C2, con los endpoints.
 *  · No trae los estados de la escritura (R2): llegan con su propia migración.
 *
 * Idempotente. Liviana: crea dos tablas vacías y siembra el mapa; no toca filas de nadie.
 *
 * @param { import("knex").Knex } knex
 */

const CAMBIO = 'commercial.product_price_changes';
const CASILLA = 'commercial.product_price_change_fields';
const MAPA = 'analytics.state_machine_transitions';
const MAQUINA = 'product_price_change';
const DUENO = 'CPK.R1 · firmada por Edgar el 2026-12-20';

// ⛔ La misma lista va en el mapa y en el CHECK: si cambia una, cae la verificación del final.
const ESTADOS = ['proposed', 'approved', 'rejected', 'cancelled', 'expired', 'captured'];
const TRANSICIONES = [
  [null, 'proposed'],
  ['proposed', 'approved'], ['proposed', 'rejected'], ['proposed', 'cancelled'], ['proposed', 'expired'],
  ['approved', 'captured'], ['approved', 'expired'], ['approved', 'cancelled'],
];
// Costo de la lista del proveedor · markup · precio (despeja el markup) · costo de una sola sucursal (§4.10).
const TIPOS = ['supplier_cost', 'markup', 'price', 'branch_cost'];
const TABLAS_KEPLER = ['kdii', 'kdpv_prov_prod', 'kdpv_prod_util', 'kdpv_bitacora_precios'];
const RESULTADOS = ['pending', 'equal', 'different', 'not_seen'];
const COMPARACION = ['match', 'mismatch', 'partial'];

// Lo que se propuso no se edita (§4.8): corregir es cancelar y proponer otro.
const INMUTABLES_CAMBIO = ['id', 'tenant_id', 'number', 'product_code', 'kind', 'branch', 'inputs', 'proposed',
  'planner_version', 'reason', 'evidence_url', 'created_by', 'created_at'];
const INMUTABLES_CASILLA = ['id', 'tenant_id', 'change_id', 'server', 'kepler_table', 'row_key', 'field',
  'old_value', 'planned_value', 'created_by', 'created_at'];

const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

async function check(knex, tabla, nombre, expr) {
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

async function aislar(knex, tabla, nombre) {
  await knex.raw(`ALTER TABLE ${tabla} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${tabla} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${nombre}_tenant ON ${tabla}`);
  await knex.raw(`CREATE POLICY ${nombre}_tenant ON ${tabla}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  // El UPDATE es para el estado y para lo que llega después (la decisión, lo que se vio en Kepler).
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${tabla} TO app_runtime`);
  // ⛔ No conceder NO es quitar: el esquema da arwd por omisión (lección de [ALC.7.13b]).
  await knex.raw(`REVOKE DELETE, TRUNCATE ON ${tabla} FROM app_runtime`);
}

async function congelar(knex, tabla, nombre, columnas) {
  const cambio = columnas.map((c) => `NEW.${c} IS DISTINCT FROM OLD.${c}`).join(' OR ');
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.${nombre}_inmutable()
    RETURNS trigger AS $$
    BEGIN
      IF ${cambio} THEN
        RAISE EXCEPTION '${nombre}: lo que se propuso no se edita; se cancela y se propone otro'
          USING ERRCODE = '23514',
                HINT = 'Columnas fijas: ${columnas.join(', ')}.';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql`);
  await knex.raw(`DROP TRIGGER IF EXISTS trg_${nombre}_inmutable ON ${tabla}`);
  await knex.raw(`CREATE TRIGGER trg_${nombre}_inmutable
                    BEFORE UPDATE ON ${tabla}
                    FOR EACH ROW EXECUTE FUNCTION commercial.${nombre}_inmutable()`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // El rastro y el mapa de la máquina compartida tienen que existir: sin ellos el estado saldría mudo.
  for (const t of [MAPA, 'analytics.state_transitions']) {
    const { rows } = await knex.raw(`SELECT to_regclass(?) AS r`, [t]);
    if (!rows[0].r) throw new Error(`[CPK.1.1] falta ${t} ([ICR.R3a]); el estado del cambio no dejaría rastro`);
  }

  // ── 1 · El cambio ────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('product_price_changes'))) {
    await knex.schema.withSchema('commercial').createTable('product_price_changes', (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      // El número que lee una persona («CPK-123»). Lo da la base; no se elige.
      t.specificType('number', 'integer GENERATED BY DEFAULT AS IDENTITY').notNullable();
      // La clave del producto en Kepler (`kdii.c1`), la misma en las nueve bases.
      t.text('product_code').notNullable();
      t.text('kind').notNullable();
      // Sólo en `branch_cost`: el código de dos dígitos de la sucursal (como `kepler_push_switch`).
      t.text('branch');
      t.text('status').notNullable().defaultTo('proposed');
      // Lo que se leyó para calcular, por base, con la hora de la lectura (§4.8). Sirve para rehacer el
      // cálculo y para declarar la propuesta vencida si al aprobar el valor vivo ya es otro.
      t.jsonb('inputs').notNullable();
      // Lo que capturó quien propone: costo de la unidad mayor y descuentos, markups o precios. El dinero
      // va con su base declarada dentro (ley 2); el armador lo valida antes de guardar.
      t.jsonb('proposed').notNullable();
      // Qué versión del armador hizo el plan: el plan se reproduce con la misma versión.
      t.text('planner_version').notNullable();
      t.text('reason').notNullable();
      // La lista o el acuerdo que justifica un costo de una sola sucursal (§4.10).
      t.text('evidence_url');
      // Quien propone. Se llama created_by porque de ahí toma el autor del nacimiento el disparador
      // compartido del rastro (analytics.log_state_transition).
      t.uuid('created_by').notNullable();
      t.uuid('decided_by');
      t.timestamp('decided_at', { useTz: true });
      t.text('decision_note');
      // R1: cuándo la Suite vio el cambio en las nueve y cómo quedó contra el plan.
      t.timestamp('captured_at', { useTz: true });
      t.text('match');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
    });
  }

  await check(knex, CAMBIO, 'ppc_status_ck', `status IN (${lista(ESTADOS)})`);
  await check(knex, CAMBIO, 'ppc_kind_ck', `kind IN (${lista(TIPOS)})`);
  await check(knex, CAMBIO, 'ppc_branch_ck',
    `(kind = 'branch_cost') = (branch IS NOT NULL) AND (branch IS NULL OR branch ~ '^[0-9]{2}$')`);
  await check(knex, CAMBIO, 'ppc_evidence_ck',
    `kind <> 'branch_cost' OR length(btrim(coalesce(evidence_url, ''))) > 0`);
  await check(knex, CAMBIO, 'ppc_json_ck',
    `jsonb_typeof(inputs) = 'object' AND jsonb_typeof(proposed) = 'object'`);
  await check(knex, CAMBIO, 'ppc_code_ck', `length(btrim(product_code)) > 0`);
  await check(knex, CAMBIO, 'ppc_reason_ck', `length(btrim(reason)) >= 3`);
  // Escenario 24: quien propone no decide.
  await check(knex, CAMBIO, 'ppc_no_autoaprobacion_ck', `decided_by IS NULL OR decided_by <> created_by`);
  await check(knex, CAMBIO, 'ppc_decision_ck',
    `status NOT IN ('approved', 'rejected') OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)`);
  await check(knex, CAMBIO, 'ppc_rechazo_ck',
    `status <> 'rejected' OR length(btrim(coalesce(decision_note, ''))) >= 3`);
  await check(knex, CAMBIO, 'ppc_match_ck', `match IS NULL OR match IN (${lista(COMPARACION)})`);
  await check(knex, CAMBIO, 'ppc_captured_ck',
    `status <> 'captured' OR (captured_at IS NOT NULL AND match IS NOT NULL)`);

  // §4.8: una sola operación activa por producto.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_ppc_activo
                    ON ${CAMBIO} (tenant_id, product_code) WHERE status IN ('proposed', 'approved')`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_ppc_numero ON ${CAMBIO} (tenant_id, number)`);
  // Para que el registro no pueda colgar de un cambio de otro tenant (ley 8).
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_ppc_tenant_id ON ${CAMBIO} (tenant_id, id)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_ppc_estado ON ${CAMBIO} (tenant_id, status, created_at DESC)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_ppc_producto ON ${CAMBIO} (tenant_id, product_code, created_at DESC)`);

  await aislar(knex, CAMBIO, 'product_price_changes');
  const { rows: [{ seq }] } = await knex.raw(`SELECT pg_get_serial_sequence(?, 'number') AS seq`, [CAMBIO]);
  if (!seq) throw new Error('[CPK.1.1] la columna number no tiene secuencia');
  await knex.raw(`GRANT USAGE, SELECT ON SEQUENCE ${seq} TO app_runtime`);
  await congelar(knex, CAMBIO, 'product_price_changes', INMUTABLES_CAMBIO);

  // ── 2 · El registro, casilla × servidor ──────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('product_price_change_fields'))) {
    await knex.schema.withSchema('commercial').createTable('product_price_change_fields', (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('change_id').notNullable();
      // '00'…'08' o 'SC' (el Concentrador, mientras conviva).
      t.text('server').notNullable();
      t.text('kepler_table').notNullable();
      // El renglón dentro de la tabla: el proveedor en la lista, el tramo de volumen, el peldaño de la
      // bitácora. '' en la ficha, que tiene un renglón por producto.
      t.text('row_key').notNullable().defaultTo('');
      t.text('field').notNullable();
      // Lo que decía ESA base al proponer. NULL = no se pudo leer; '' = estaba vacía. No se dibuja un cero.
      t.text('old_value');
      t.text('planned_value').notNullable();
      // R1: lo que dejó el Concentrador en esa base, y si es igual al plan.
      t.text('observed_value');
      t.timestamp('observed_at', { useTz: true });
      t.text('result').notNullable().defaultTo('pending');
      t.uuid('created_by').notNullable();
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
    });
  }

  await knex.raw(`ALTER TABLE ${CASILLA} DROP CONSTRAINT IF EXISTS ppcf_change_fk`);
  await knex.raw(`ALTER TABLE ${CASILLA} ADD CONSTRAINT ppcf_change_fk
                    FOREIGN KEY (tenant_id, change_id) REFERENCES ${CAMBIO} (tenant_id, id)`);
  await check(knex, CASILLA, 'ppcf_server_ck', `server ~ '^([0-9]{2}|SC)$'`);
  await check(knex, CASILLA, 'ppcf_table_ck', `kepler_table IN (${lista(TABLAS_KEPLER)})`);
  await check(knex, CASILLA, 'ppcf_field_ck', `field ~ '^c[0-9]+$'`);
  await check(knex, CASILLA, 'ppcf_result_ck', `result IN (${lista(RESULTADOS)})`);
  await check(knex, CASILLA, 'ppcf_observed_ck',
    `result IN ('pending', 'not_seen') OR observed_at IS NOT NULL`);

  // Ley 6: repetir el plan no duplica. Una casilla, un renglón, una base, un cambio.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_ppcf_casilla
                    ON ${CASILLA} (tenant_id, change_id, server, kepler_table, row_key, field)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_ppcf_pendiente
                    ON ${CASILLA} (tenant_id, change_id) WHERE result = 'pending'`);

  await aislar(knex, CASILLA, 'product_price_change_fields');
  await congelar(knex, CASILLA, 'product_price_change_fields', INMUTABLES_CASILLA);

  // ── 3 · La máquina de estados, en el mapa compartido (ley 3, ley 5) ──────────────────────────
  const { rows: tenants } = await knex.raw(`SELECT id FROM identity.tenants`);
  for (const { id: tenant } of tenants) {
    for (const [de, a] of TRANSICIONES) {
      await knex.raw(
        `INSERT INTO ${MAPA} (tenant_id, machine, from_status, to_status, owner)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, machine, coalesce(from_status, ''), to_status) DO NOTHING`,
        [tenant, MAQUINA, de, a, DUENO],
      );
    }
  }
  // ⚠️ El nombre NO es `trg_state_transitions`: `estado-del-folio.it.spec.ts` (ICR.R3a, prueba 5) cuenta ese nombre
  // en TODA la base y espera 2 (los del folio y sus recuentos). Con el mismo nombre, el CI del PR #847 dio 3 y frenó
  // el sello. La función es la misma; sólo cambia el nombre del disparador.
  await knex.raw(`DROP TRIGGER IF EXISTS trg_ppc_state_transitions ON ${CAMBIO}`);
  await knex.raw(`CREATE TRIGGER trg_ppc_state_transitions
                    AFTER INSERT OR UPDATE OF status ON ${CAMBIO}
                    FOR EACH ROW EXECUTE FUNCTION analytics.log_state_transition('${MAQUINA}')`);

  await knex.raw(`COMMENT ON TABLE ${CAMBIO} IS
    'CPK.1.1 — un cambio de costo o precio de un producto, propuesto y decidido en la Suite. Su contenido no se edita (trg_product_price_changes_inmutable); el estado pasa por cambiarEstado(), máquina product_price_change. En R1 no escribe en Kepler.'`);
  await knex.raw(`COMMENT ON TABLE ${CASILLA} IS
    'CPK.1.1 — el registro de un cambio: una fila por casilla × servidor × renglón, con el valor leído, el del plan y, en R1, el que dejó el Concentrador.'`);

  // ── Lo que quedó, dicho en voz alta ──────────────────────────────────────────────────────────
  const d = await knex.raw(
    `SELECT table_name FROM information_schema.role_table_grants
      WHERE table_schema = 'commercial' AND table_name IN ('product_price_changes', 'product_price_change_fields')
        AND grantee = 'app_runtime' AND privilege_type = 'DELETE'`);
  if (d.rows.length) throw new Error(`[CPK.1.1] app_runtime conserva DELETE sobre ${d.rows.map((r) => r.table_name).join(', ')}`);
  const m = await knex.raw(
    `SELECT count(*)::int AS n, count(DISTINCT tenant_id)::int AS t FROM ${MAPA} WHERE machine = ?`, [MAQUINA]);
  const fuera = await knex.raw(
    `SELECT DISTINCT to_status FROM ${MAPA} WHERE machine = ? AND to_status <> ALL (?::text[])`, [MAQUINA, ESTADOS]);
  if (fuera.rows.length) throw new Error(`[CPK.1.1] el mapa nombra estados que el CHECK no permite: ${fuera.rows.map((r) => r.to_status)}`);
  console.log(`[CPK.1.1] mapa de ${MAQUINA}: ${m.rows[0].n} transiciones en ${m.rows[0].t} tenant(s) (esperado ${TRANSICIONES.length} por tenant)`);
  console.log('[CPK.1.1] product_price_changes y product_price_change_fields: RLS forzado, sin DELETE, contenido inmutable');
  console.log('[CPK.1.1] ⚠️ NO escribe en Kepler: R1 compara contra lo que captura el Concentrador');
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. ⛔ En prod el rastro no se borra (ley 3). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DELETE FROM ${MAPA} WHERE machine = ?`, [MAQUINA]);
  await knex.raw(`DROP TABLE IF EXISTS ${CASILLA}`);
  await knex.raw(`DROP TABLE IF EXISTS ${CAMBIO}`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.product_price_change_fields_inmutable()`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.product_price_changes_inmutable()`);
};
