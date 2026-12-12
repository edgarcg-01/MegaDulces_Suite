'use strict';
/**
 * `[RH.26.4]` — LA FECHA REAL DE LAS CHECADAS de un reloj que perdió su fecha. El reloj de Zamora Catedral grabó días
 * enteros ATRÁS del día real del 23-nov al 10-dic de 2026: la persona checaba el martes y la asistencia lo pintaba el
 * domingo. `[RH.26.3]` ya le pone la hora al reloj en adelante; esto corrige lo que ya entró, sin tocar una checada.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-10) ────────────────────────────────────────
 *  · Catedral: 94 checadas con la fecha 1 día atrás (checó el 23–25-nov) y 365 con 2 días (25-nov a 8-dic). Su atraso
 *    de llegada (`imported_at − punched_at`) es de días ENTEROS: 24.04 h y 48.01 h, nunca otra cifra.
 *  · Simulado sobre 120 días y los 12 relojes: sólo Catedral cumple la regla; el CEDIS del 29-nov (22.82 h) no.
 *  · 8 checadas de Catedral (dos lecturas de 4, el 24-nov y el 30-nov) llegaron con 31.9 h y 49.2 h: el lector las
 *    leyó horas tarde y su fecha real no se deduce con certeza. NO se corrigen; las ve RH.
 *  · Rendimiento, la consulta de la asistencia por plaza y semana: corporativo 30 → 50 ms (las mismas 765 checadas),
 *    Catedral 21 → 24 ms. La tabla de checadas (≈260 mil) no tiene índice por `punched_local`: hoy ya se recorre.
 *
 * ── La regla (una sola, aquí) ────────────────────────────────────────────────────────────────
 *  Para un reloj con la corrección ENCENDIDA (`hr.attendance_date_fixes`, vigente), una checada del lector (`source =
 *  'agente'`) se corre `k` días cuando su atraso de llegada está a ±10 min de `k` días enteros (k ≠ 0) y ese mismo día
 *  de llegada (México) entraron al menos 3 checadas de ese reloj con el mismo `k`. Son las constantes de
 *  `periodosFechaCorrida` (`libs/hr/.../logic/relojes.ts`: `TOLERANCIA_DIA_ENTERO_SEG`, `MIN_CHECADAS_DIA`), que
 *  sigue siendo quien AVISA; ésta es quien CORRIGE. Un reloj con la fecha ADELANTE da `k` negativo y se corrige igual.
 *
 * ── Qué crea ─────────────────────────────────────────────────────────────────────────────────
 *  1. `hr.attendance_date_fixes`: en qué relojes está encendida, quién, cuándo y por qué. Se ANULA con motivo, nunca
 *     se borra (sin DELETE para la app). Una sola vigente por reloj.
 *  2. `hr.v_attendance_logs_real`: las columnas de `hr.attendance_logs` con `punched_at`/`punched_local` en su fecha
 *     REAL, más `date_shift_days` y las originales (`punched_at_raw`, `punched_local_raw`). Dos ramas: los relojes
 *     sin corrección pasan tal cual (mismo plan de siempre); los encendidos se recorren solos.
 *  3. `hr.v_site_punches` lee de ella, con EXACTAMENTE sus mismas columnas: así una migración vieja que la vuelva a
 *     declarar (los `.db.spec` de hr reaplican 20261007100000) no choca con «cannot drop columns from view».
 *  4. La enciende para el reloj de Zamora Catedral (decisión de dirección del 2026-12-10, incluidas las pasadas).
 *
 * `hr.attendance_logs` NO se toca (el trigger `checadas_son_evidencia` de RH.15.1 lo impide y así debe ser): apagar
 * la corrección deja todo como estaba.
 *
 * Convención A.0mt: tenant_id + RLS forzado + grants app_runtime + vistas security_invoker. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[RH.26.4]';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const SERIE_CATEDRAL = 'CC5B194760731';
const MOTIVO_CATEDRAL = 'Decisión de dirección (2026-12-10): el reloj de Zamora Catedral grabó la fecha 1 y 2 días atrás del 23-nov al 10-dic; se corrigen también las checadas pasadas.';

/** Las columnas de `hr.attendance_logs` que la vista publica, en su orden. */
const COLS = ['tenant_id', 'device_id', 'device_user_id', 'device_uid', 'verify_mode', 'verify_label', 'punch_type',
  'punch_label', 'work_code', 'employee_id', 'imported_at', 'user_id', 'source'];

const VISTA_REAL = `
  CREATE OR REPLACE VIEW hr.v_attendance_logs_real WITH (security_invoker = true) AS
  SELECT ${COLS.map((c) => `l.${c}`).join(', ')},
         l.punched_at, l.punched_local, 0 AS date_shift_days, l.punched_at AS punched_at_raw, l.punched_local AS punched_local_raw
    FROM hr.attendance_logs l
   WHERE NOT EXISTS (SELECT 1 FROM hr.attendance_date_fixes f
                      WHERE f.tenant_id = l.tenant_id AND f.device_id = l.device_id AND f.voided_at IS NULL)
  UNION ALL
  SELECT ${COLS.map((c) => `c.${c}`).join(', ')},
         c.punched_at + make_interval(days => c.k_ok), c.punched_local + make_interval(days => c.k_ok), c.k_ok,
         c.punched_at, c.punched_local
    FROM (SELECT x.*,
                 CASE WHEN x.k <> 0 AND count(*) OVER (PARTITION BY x.device_id, x.llegada, x.k) >= 3 THEN x.k ELSE 0 END AS k_ok
            FROM (SELECT l.*,
                         (l.imported_at AT TIME ZONE 'America/Mexico_City')::date AS llegada,
                         CASE WHEN l.source = 'agente'
                               AND abs(EXTRACT(EPOCH FROM l.imported_at - l.punched_at)
                                       - 86400 * round(EXTRACT(EPOCH FROM l.imported_at - l.punched_at) / 86400)) <= 600
                              THEN round(EXTRACT(EPOCH FROM l.imported_at - l.punched_at) / 86400)::int
                              ELSE 0 END AS k
                    FROM hr.attendance_logs l
                    JOIN hr.attendance_date_fixes f
                      ON f.tenant_id = l.tenant_id AND f.device_id = l.device_id AND f.voided_at IS NULL) x) c`;

/** `hr.v_site_punches` tal como está en prod (20261007100000), leyendo de la fecha real. Mismas columnas, ninguna nueva. */
const VISTA_SITIO = (origen) => `
  CREATE OR REPLACE VIEW hr.v_site_punches WITH (security_invoker = true) AS
  SELECT
    l.tenant_id,
    d.site_code,
    COALESCE(e.person_code, l.device_user_id)              AS person_code,
    COALESCE(e.user_id, l.user_id)                         AS user_id,
    e.device_name                                          AS person_name,
    d.serial_number,
    l.device_user_id,
    l.punched_at,
    l.punched_local,
    to_char(l.punched_local, 'YYYY-MM-DD')                 AS work_date,
    to_char(l.punched_local, 'HH24:MI:SS')                 AS punch_time,
    l.punch_type,
    l.verify_mode,
    l.source
  FROM ${origen === 'real' ? 'hr.v_attendance_logs_real' : 'hr.attendance_logs'} l
  JOIN hr.attendance_devices d
    ON d.tenant_id = l.tenant_id AND d.id = l.device_id
  LEFT JOIN hr.device_enrollments e
    ON e.tenant_id = l.tenant_id AND e.device_id = l.device_id AND e.device_user_id = l.device_user_id
  WHERE COALESCE(e.match_status, 'pendiente') <> 'ignorado'`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('hr').hasTable('attendance_date_fixes'))) {
    await knex.raw(`
      CREATE TABLE hr.attendance_date_fixes (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id        uuid NOT NULL REFERENCES identity.tenants(id) ON DELETE RESTRICT,
        device_id        uuid NOT NULL REFERENCES hr.attendance_devices(id) ON DELETE RESTRICT,
        reason           text NOT NULL,
        created_by       uuid,
        created_by_name  text,
        created_at       timestamptz NOT NULL DEFAULT now(),
        voided_by        uuid,
        voided_by_name   text,
        voided_at        timestamptz,
        void_reason      text,
        CONSTRAINT attendance_date_fixes_reason_ck CHECK (length(btrim(reason)) >= 5),
        CONSTRAINT attendance_date_fixes_void_ck CHECK ((voided_at IS NULL) = (void_reason IS NULL)),
        UNIQUE (tenant_id, id)
      )`);
  }
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_hr_date_fix_vigente
    ON hr.attendance_date_fixes (tenant_id, device_id) WHERE voided_at IS NULL`);
  await knex.raw(`ALTER TABLE hr.attendance_date_fixes ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE hr.attendance_date_fixes FORCE ROW LEVEL SECURITY`);
  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='hr' AND tablename='attendance_date_fixes' AND policyname='tenant_isolation') THEN
        CREATE POLICY tenant_isolation ON hr.attendance_date_fixes
          USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
      END IF;
    END $$`);
  // Sin DELETE: se anula, no se borra.
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON hr.attendance_date_fixes TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE hr.attendance_date_fixes IS
    '${TAG} Relojes con la corrección de fecha ENCENDIDA: sus checadas se leen en su fecha real (hr.v_attendance_logs_real). Se anula con motivo, no se borra.'`);

  await knex.raw(VISTA_REAL);
  await knex.raw(`GRANT SELECT ON hr.v_attendance_logs_real TO app_runtime`);
  await knex.raw(`COMMENT ON VIEW hr.v_attendance_logs_real IS
    '${TAG} hr.attendance_logs con la fecha REAL de cada checada: corrida date_shift_days días si su reloj tiene la corrección encendida y su atraso de llegada es de días enteros (±10 min, 3+ el mismo día). Derivada, no copia.'`);

  await knex.raw(VISTA_SITIO('real'));
  await knex.raw(`GRANT SELECT ON hr.v_site_punches TO app_runtime`);
  // La lectura de auditoría (dev_ro) ve lo nuevo igual que ya veía v_site_punches.
  await knex.raw(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN GRANT SELECT ON hr.attendance_date_fixes, hr.v_attendance_logs_real TO dev_ro; END IF; END $$`);

  // La decisión de dirección: encendida para el reloj de Zamora Catedral. Sin ese reloj (CI, otra base), no hace nada.
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  const r = await knex.raw(`
    INSERT INTO hr.attendance_date_fixes (tenant_id, device_id, reason, created_by_name)
    SELECT d.tenant_id, d.id, ?, 'migración ${TAG}'
      FROM hr.attendance_devices d
     WHERE d.tenant_id = ?::uuid AND d.serial_number = ?
       AND NOT EXISTS (SELECT 1 FROM hr.attendance_date_fixes f
                        WHERE f.tenant_id = d.tenant_id AND f.device_id = d.id AND f.voided_at IS NULL)`,
  [MOTIVO_CATEDRAL, TENANT, SERIE_CATEDRAL]);
  // eslint-disable-next-line no-console
  console.log(`${TAG} corrección encendida en ${r.rowCount ?? 0} reloj(es) (esperado en prod: 1, Zamora Catedral).`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // La vista del sitio vuelve a leer la tabla cruda. Una columna no se quita con CREATE OR REPLACE: se rehace.
  await knex.raw(`DROP VIEW IF EXISTS hr.v_site_punches`);
  await knex.raw(VISTA_SITIO('cruda'));
  await knex.raw(`GRANT SELECT ON hr.v_site_punches TO app_runtime`);
  // El DROP se llevó los GRANT: vuelven los que tenía (app_runtime y dev_ro, medido en prod el 2026-12-10).
  await knex.raw(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN GRANT SELECT ON hr.v_site_punches TO dev_ro; END IF; END $$`);
  await knex.raw(`DROP VIEW IF EXISTS hr.v_attendance_logs_real`);
  const { rows } = await knex.raw(`SELECT count(*) FILTER (WHERE created_by_name IS DISTINCT FROM 'migración ${TAG}')::int AS n
    FROM hr.attendance_date_fixes`).catch(() => ({ rows: [{ n: 0 }] }));
  if (rows[0].n) throw new Error(`${TAG} hay ${rows[0].n} corrección(es) encendidas por RH: no se tira una tabla con sus decisiones.`);
  await knex.raw(`DROP TABLE IF EXISTS hr.attendance_date_fixes`);
};
