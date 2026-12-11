'use strict';
/**
 * `[ICR.R3a]` — El estado del folio y de sus recuentos deja rastro: quién, cuándo, de dónde a dónde y por
 * qué. Primera rebanada de R3 («el folio como máquina de estados», ley 3), firmada por Edgar el 2026-12-11
 * (D23–D29). Esta rebanada OBSERVA: anota cada cambio y marca el que cae fuera del mapa, pero no rechaza
 * ninguno. R3b hace cumplir el mapa con el mismo disparador.
 *
 * ── Lo medido antes (sólo lectura, prod 10.42.0.85, 2026-12-11) ─────────────────────────────────────
 *  · Ningún historial de estados: el motivo de una cancelación se agrega como texto a `notes`
 *    («[Cancelado] superoot · fecha · Motivo: …»). 26 folios; 24 cancelados, 1 conciliado, 1 por conciliar.
 *  · Ocho caminos del servidor escriben el estado del folio, en dos servicios, sin un método común.
 *    `reconcile()` sólo rechaza lo conciliado o cancelado: acepta un folio que todavía se está contando.
 *  · 3,446 recuentos (2,682 cancelados, 629 hechos, 135 tomados), escritos desde al menos seis lugares.
 *  · El ERP tiene tres máquinas de estado hechas a mano (mesa de servicio, contratos de cargo, pedidos) y
 *    ninguna pieza común: ésta es la pieza común (D23, ley 9). Vive en `analytics`, junto a
 *    `master_data_history` (VP.3.1), cuyo patrón sigue: el disparador no se traga errores y el `tenant_id`
 *    sale de la fila. (D23 decía `audit`; ese esquema no existe en prod: medido.)
 *
 * ── Qué crea ────────────────────────────────────────────────────────────────────────────────────────
 *  · `analytics.state_machine_transitions` — EL MAPA, como dato (ley 5): qué estado puede pasar a cuál,
 *    por máquina, con dueño y vigencia. Lo que no está aquí, cae «fuera del mapa».
 *  · `analytics.state_transitions` — EL RASTRO: una fila por cambio de estado. Sólo INSERT y SELECT para la
 *    app: una historia que se puede editar no es una historia.
 *  · `analytics.log_state_transition()` y su disparador en `commercial.inventory_counts` y
 *    `commercial.inventory_count_recounts` (AFTER INSERT OR UPDATE OF status).
 *
 * ── Quién y por qué ─────────────────────────────────────────────────────────────────────────────────
 *  · `actor`: el que declara `app.actor` (R3b lo pone en el método); si nadie lo declara, el `updated_by`
 *    o `created_by` de la fila SÓLO si cambió en este mismo UPDATE (una columna que conserva el valor
 *    viejo miente: VP.3.1). Si no hay ninguno, NULL: no se infiere. `actor_source` dice de dónde salió.
 *  · `reason`: `app.reason` si alguien lo declaró; si no, el `cancel_reason` de la fila cuando cambió.
 *
 * Idempotente. Liviana: dos tablas nuevas, una función y dos disparadores (26 + 3,446 filas, ninguna se
 * reescribe). `CREATE TRIGGER` toma un candado breve sobre las dos tablas: `lock_timeout` de 5 s.
 *
 * @param { import("knex").Knex } knex
 */

const MAPA = 'analytics.state_machine_transitions';
const RASTRO = 'analytics.state_transitions';
const DUENO = 'ICR.R3 · D23–D29, firmadas por Edgar el 2026-12-11';

/** La máquina → la tabla que vigila. Una máquina nueva se suma con su fila aquí, su mapa y su disparador. */
const VIGILADAS = {
  inventory_count: 'commercial.inventory_counts',
  inventory_count_recount: 'commercial.inventory_count_recounts',
};

/**
 * El mapa inicial, leído de los caminos del código de `origin/main` el 2026-12-11 (null = la fila nace).
 * Lo que el tráfico real haga fuera de aquí queda marcado `in_map = false`: R3a lo mide antes de que
 * R3b lo rechace. ⛔ `counting → reconciled` NO está a propósito: D25 (conciliar exige el estado correcto).
 */
const TRANSICIONES = {
  inventory_count: [
    [null, 'open'], [null, 'counting'],
    ['open', 'counting'],
    ['counting', 'review'],
    ['counting', 'ready_to_reconcile'], ['review', 'ready_to_reconcile'],
    ['review', 'reconciled'], ['ready_to_reconcile', 'reconciled'],
    ['open', 'cancelled'], ['counting', 'cancelled'], ['review', 'cancelled'], ['ready_to_reconcile', 'cancelled'],
  ],
  inventory_count_recount: [
    [null, 'pendiente'], [null, 'tomada'], [null, 'hecha'],
    ['pendiente', 'tomada'], ['tomada', 'pendiente'],
    ['tomada', 'hecha'],
    ['pendiente', 'cancelada'], ['tomada', 'cancelada'],
  ],
};

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. El mapa ─────────────────────────────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${MAPA} (
      id          bigserial PRIMARY KEY,
      tenant_id   uuid        NOT NULL,
      machine     text        NOT NULL,
      from_status text,
      to_status   text        NOT NULL,
      owner       text        NOT NULL,
      valid_from  date        NOT NULL DEFAULT current_date,
      note        text,
      created_at  timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT smt_no_a_si_mismo CHECK (from_status IS DISTINCT FROM to_status)
    )`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_smt_transicion
    ON ${MAPA} (tenant_id, machine, coalesce(from_status, ''), to_status)`);

  // ── 2. El rastro ───────────────────────────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${RASTRO} (
      id            bigserial PRIMARY KEY,
      tenant_id     uuid        NOT NULL,
      machine       text        NOT NULL,
      entity_table  text        NOT NULL,
      entity_id     text        NOT NULL,
      from_status   text,
      to_status     text        NOT NULL,
      in_map        boolean     NOT NULL,
      actor         text,
      actor_source  text,
      reason        text,
      db_role       text        NOT NULL,
      changed_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
      CONSTRAINT st_actor_source CHECK (actor_source IS NULL OR actor_source IN ('app.actor', 'updated_by', 'created_by')),
      CONSTRAINT st_actor_con_origen CHECK ((actor IS NULL) = (actor_source IS NULL))
    )`);
  // «¿qué le pasó a ESTE folio?» — el detalle del supervisor (R3d).
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_st_entidad ON ${RASTRO} (tenant_id, entity_id, changed_at DESC)`);
  // «¿qué cayó fuera del mapa?» — la medición de R3a antes de hacer cumplir (R3b).
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_st_fuera ON ${RASTRO} (tenant_id, machine, changed_at DESC) WHERE NOT in_map`);

  // ── 3. Permisos y aislamiento (ley 8) ──────────────────────────────────────────────────────────────
  for (const t of [MAPA, RASTRO]) {
    const nombre = t.split('.')[1];
    await knex.raw(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE ${t} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS ${nombre}_tenant ON ${t}`);
    await knex.raw(`CREATE POLICY ${nombre}_tenant ON ${t}
                      USING (tenant_id = current_tenant_id())
                      WITH CHECK (tenant_id = current_tenant_id())`);
  }
  // El mapa lo lee la app (y el disparador, que corre con su rol); lo escribe sólo una migración.
  await knex.raw(`GRANT SELECT ON ${MAPA} TO app_runtime`);
  // El rastro: sin UPDATE ni DELETE a propósito.
  await knex.raw(`GRANT SELECT, INSERT ON ${RASTRO} TO app_runtime`);
  await knex.raw(`GRANT USAGE, SELECT ON SEQUENCE ${RASTRO}_id_seq TO app_runtime`);

  await knex.raw(`COMMENT ON TABLE ${MAPA} IS
    'ICR.R3a (ley 3, ley 5) — el mapa de cada máquina de estados: qué estado puede pasar a cuál. from_status NULL = la fila nace. Lo que no está aquí queda in_map = false en analytics.state_transitions (R3a observa; R3b rechaza).'`);
  await knex.raw(`COMMENT ON TABLE ${RASTRO} IS
    'ICR.R3a (ley 3) — una fila por cambio de estado: quién, cuándo, de dónde a dónde, por qué y si estaba en el mapa. La escribe analytics.log_state_transition(); app_runtime sólo INSERT/SELECT.'`);
  await knex.raw(`COMMENT ON COLUMN ${RASTRO}.actor IS
    'app.actor si alguien lo declaró; si no, updated_by/created_by de la fila sólo si cambió en este mismo UPDATE. NULL = nadie lo dijo: no se infiere. actor_source dice de dónde salió.'`);

  // ── 4. El mapa inicial, para cada tenant ───────────────────────────────────────────────────────────
  const { rows: tenants } = await knex.raw(`SELECT id FROM identity.tenants`);
  for (const { id: tenant } of tenants) {
    for (const [machine, pares] of Object.entries(TRANSICIONES)) {
      for (const [de, a] of pares) {
        await knex.raw(
          `INSERT INTO ${MAPA} (tenant_id, machine, from_status, to_status, owner)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, machine, coalesce(from_status, ''), to_status) DO NOTHING`,
          [tenant, machine, de, a, DUENO],
        );
      }
    }
  }

  // ── 5. La función ──────────────────────────────────────────────────────────────────────────────────
  // Corre con el rol de quien escribe (no SECURITY DEFINER): las dos tablas vigiladas tienen RLS forzado,
  // así que quien pudo cambiar la fila tiene el tenant de la fila, y el rastro pasa su misma política.
  // NO se traga errores (VP.3.1): si no se puede anotar el cambio, el cambio no pasa.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION analytics.log_state_transition()
    RETURNS trigger AS $$
    DECLARE
      j_old    jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
      j_new    jsonb := to_jsonb(NEW);
      v_from   text  := j_old ->> 'status';
      v_to     text  := j_new ->> 'status';
      v_actor  text;
      v_origen text;
      v_motivo text;
      v_tenant uuid  := (j_new ->> 'tenant_id')::uuid;
    BEGIN
      IF v_to IS NULL OR v_from IS NOT DISTINCT FROM v_to THEN RETURN NULL; END IF;
      IF v_tenant IS NULL THEN
        RAISE EXCEPTION 'state_transitions: % sin tenant_id en la fila; no se puede anotar el cambio', TG_TABLE_NAME
          USING ERRCODE = '23502';
      END IF;

      v_actor := NULLIF(current_setting('app.actor', true), '');
      IF v_actor IS NOT NULL THEN
        v_origen := 'app.actor';
      ELSIF TG_OP = 'UPDATE' AND (j_new ->> 'updated_by') IS NOT NULL
            AND (j_new -> 'updated_by') IS DISTINCT FROM (j_old -> 'updated_by') THEN
        v_actor := j_new ->> 'updated_by'; v_origen := 'updated_by';
      ELSIF TG_OP = 'INSERT' AND (j_new ->> 'created_by') IS NOT NULL THEN
        v_actor := j_new ->> 'created_by'; v_origen := 'created_by';
      END IF;

      v_motivo := NULLIF(current_setting('app.reason', true), '');
      IF v_motivo IS NULL AND (j_new -> 'cancel_reason') IS DISTINCT FROM (j_old -> 'cancel_reason') THEN
        v_motivo := NULLIF(btrim(j_new ->> 'cancel_reason'), '');
      END IF;

      INSERT INTO analytics.state_transitions
        (tenant_id, machine, entity_table, entity_id, from_status, to_status, in_map, actor, actor_source, reason, db_role)
      VALUES (
        v_tenant, TG_ARGV[0], TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME, j_new ->> 'id', v_from, v_to,
        EXISTS (SELECT 1 FROM analytics.state_machine_transitions m
                 WHERE m.tenant_id = v_tenant AND m.machine = TG_ARGV[0]
                   AND m.from_status IS NOT DISTINCT FROM v_from AND m.to_status = v_to
                   AND m.valid_from <= current_date),
        v_actor, v_origen, v_motivo, current_user
      );
      RETURN NULL;
    END;
    $$ LANGUAGE plpgsql;
  `);
  await knex.raw(`COMMENT ON FUNCTION analytics.log_state_transition() IS
    'ICR.R3a — AFTER INSERT OR UPDATE OF status. TG_ARGV[0] = la máquina. Anota el cambio en analytics.state_transitions y si estaba en el mapa. No rechaza nada (R3a observa). No se traga errores.'`);

  // ── 6. Los disparadores, con el candado de que las columnas EXISTEN ─────────────────────────────────
  for (const [machine, tabla] of Object.entries(VIGILADAS)) {
    const [schema, name] = tabla.split('.');
    const { rows } = await knex.raw(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = ? AND table_name = ?`, [schema, name]);
    const hay = new Set(rows.map((r) => r.column_name));
    const faltan = ['id', 'tenant_id', 'status'].filter((c) => !hay.has(c));
    if (faltan.length) throw new Error(`[ICR.R3a] ${tabla}: faltan ${faltan.join(', ')}; el rastro saldría mudo.`);
    await knex.raw(`DROP TRIGGER IF EXISTS trg_state_transitions ON ${tabla}`);
    await knex.raw(`CREATE TRIGGER trg_state_transitions
      AFTER INSERT OR UPDATE OF status ON ${tabla}
      FOR EACH ROW EXECUTE FUNCTION analytics.log_state_transition('${machine}')`);
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`. ⛔ En prod el rastro no se borra (ley 3): esto es para la copia. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const tabla of Object.values(VIGILADAS)) {
    await knex.raw(`DROP TRIGGER IF EXISTS trg_state_transitions ON ${tabla}`);
  }
  await knex.raw(`DROP FUNCTION IF EXISTS analytics.log_state_transition()`);
  await knex.raw(`DROP TABLE IF EXISTS ${RASTRO}`);
  await knex.raw(`DROP TABLE IF EXISTS ${MAPA}`);
};
