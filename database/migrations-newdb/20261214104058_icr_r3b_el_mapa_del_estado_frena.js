'use strict';
/**
 * `[ICR.R3b]` — El mapa del estado FRENA. Segunda rebanada de R3 («el folio como máquina de estados», ley 3),
 * firmada por Edgar el 2026-12-11 (D29: el candado en la base observa en R3a y rechaza en R3b).
 *
 * Desde aquí, un cambio de estado del folio o de un recuento que no esté en `analytics.state_machine_transitions`
 * (vigente para el tenant de la fila) NO OCURRE: la base lo rechaza con `23514 FUERA_DEL_MAPA`, venga del camino
 * que venga (el servicio, un script, la consola). El servicio ya no llega aquí con algo fuera del mapa: pasa por
 * `cambiarEstado()` (`libs/platform-core`), que pregunta al mismo mapa y contesta un 409 con palabras. Esto es el
 * respaldo para lo que no pase por el método.
 *
 * ── Lo medido antes ─────────────────────────────────────────────────────────────────────────────────
 *  · Prod (sólo lectura, 10.42.0.85): desde que se aplicó R3a, `analytics.state_transitions` sin filas fuera
 *    del mapa. (No hubo inventario: lo que se midió es el código, abajo.)
 *  · La batería «Inventario contra Postgres real» con este rechazo encendido en la copia: ver el commit.
 *
 * Idempotente (CREATE OR REPLACE). Liviana: no toca filas ni candados de tabla; sólo reemplaza la función.
 *
 * @param { import("knex").Knex } knex
 */

const CUERPO = (frena) => `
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
      v_en_mapa boolean;
    BEGIN
      IF v_to IS NULL OR v_from IS NOT DISTINCT FROM v_to THEN RETURN NULL; END IF;
      IF v_tenant IS NULL THEN
        RAISE EXCEPTION 'state_transitions: % sin tenant_id en la fila; no se puede anotar el cambio', TG_TABLE_NAME
          USING ERRCODE = '23502';
      END IF;

      v_en_mapa := EXISTS (SELECT 1 FROM analytics.state_machine_transitions m
                            WHERE m.tenant_id = v_tenant AND m.machine = TG_ARGV[0]
                              AND m.from_status IS NOT DISTINCT FROM v_from AND m.to_status = v_to
                              AND m.valid_from <= current_date);
      ${frena ? `IF NOT v_en_mapa THEN
        RAISE EXCEPTION 'FUERA_DEL_MAPA: % no puede pasar de «%» a «%» (%)', TG_ARGV[0], coalesce(v_from, 'sin estado'), v_to, j_new ->> 'id'
          USING ERRCODE = '23514',
                HINT = 'Las transiciones permitidas están en analytics.state_machine_transitions; el servidor cambia el estado con cambiarEstado().';
      END IF;` : ''}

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
      VALUES (v_tenant, TG_ARGV[0], TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME, j_new ->> 'id', v_from, v_to,
              v_en_mapa, v_actor, v_origen, v_motivo, current_user);
      RETURN NULL;
    END;
    $$ LANGUAGE plpgsql;
`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows } = await knex.raw(`SELECT to_regprocedure('analytics.log_state_transition()') AS f`);
  if (!rows[0].f) throw new Error('[ICR.R3b] falta analytics.log_state_transition(): aplicá antes 20261211132045 (R3a).');
  await knex.raw(CUERPO(true));
  await knex.raw(`COMMENT ON FUNCTION analytics.log_state_transition() IS
    'ICR.R3b — AFTER INSERT OR UPDATE OF status. TG_ARGV[0] = la máquina. RECHAZA (23514 FUERA_DEL_MAPA) el cambio que no está en analytics.state_machine_transitions vigente para el tenant de la fila; el que sí, lo anota en analytics.state_transitions. No se traga errores.'`);
};

/** Vuelve a R3a: la misma función, que anota y no rechaza. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(CUERPO(false));
  await knex.raw(`COMMENT ON FUNCTION analytics.log_state_transition() IS
    'ICR.R3a — AFTER INSERT OR UPDATE OF status. TG_ARGV[0] = la máquina. Anota el cambio en analytics.state_transitions y si estaba en el mapa. No rechaza nada (R3a observa). No se traga errores.'`);
};
