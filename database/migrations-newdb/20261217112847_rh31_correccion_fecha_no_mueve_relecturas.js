'use strict';
/**
 * `[RH.31.8]` — LA CORRECCIÓN DE FECHA NO MUEVE LO QUE SÓLO LLEGÓ TARDE POR UNA CAÍDA.
 *
 * `[RH.26.4]` corre `k` días una checada de un reloj con la corrección encendida cuando su atraso de llegada está a
 * ±10 min de `k` días enteros y ese día entraron 3 o más así. `[RH.31.1]` hace que el lector RELEA la memoria del reloj
 * al volver de una caída: lo checado alrededor de la misma hora del día anterior llega con ≈ 24 h de atraso, en UN
 * lote, y la regla lo tomaba por fecha corrida y lo pintaba un día después (el día anterior quedaba sin esas checadas).
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-17) ────────────────────────────────────────
 *  · Una sola corrección vigente: Zamora Catedral (encendida el 2026-12-11 por la migración RH.26.4).
 *  · (Código, 20260817220000) `imported_at` es `DEFAULT now()`: las checadas de un lote comparten la hora de llegada.
 *  · NO MEDIDO: si alguna checada de Catedral llegada DESPUÉS del 11-dic en un lote de relectura hoy sale corrida (esa
 *    cambiaría de día con esta migración). La consulta va en el PR; se corre antes de aplicarla.
 *
 * ── La regla nueva (una sola, aquí) ─────────────────────────────────────────────────────────
 *  No se corre una checada que llegó DESPUÉS de que se encendió la corrección de su reloj y en un lote de RELECTURA:
 *  uno cuyas checadas abarcan más de 30 min. Un reloj con la fecha corrida avisa cada checada al momento (lotes de una
 *  o dos, abarcan segundos): ése se sigue corrigiendo igual. Lo que llegó ANTES de encender la corrección (la historia
 *  de Catedral, 23-nov a 10-dic) no cambia en nada: la decisión de dirección sigue intacta.
 *
 * Mismas columnas, `CREATE OR REPLACE` (los GRANT se conservan). `hr.v_site_punches` no cambia: lee de ésta.
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const COLS = ['tenant_id', 'device_id', 'device_user_id', 'device_uid', 'verify_mode', 'verify_label', 'punch_type',
  'punch_label', 'work_code', 'employee_id', 'imported_at', 'user_id', 'source'];

/** Lo que abarca, como mínimo, un lote para tomarlo por relectura de la memoria del reloj. */
const RELECTURA_ABARCA = "interval '30 minutes'";

const vista = (conRelectura) => `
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
                 CASE WHEN x.k <> 0 AND count(*) OVER (PARTITION BY x.device_id, x.llegada, x.k) >= 3
                       ${conRelectura ? `AND NOT (x.imported_at > x.fix_desde AND x.lote_abarca > ${RELECTURA_ABARCA})` : ''}
                      THEN x.k ELSE 0 END AS k_ok
            FROM (SELECT l.*,
                         ${conRelectura ? `f.created_at AS fix_desde,
                         max(l.punched_at) OVER (PARTITION BY l.device_id, l.imported_at)
                           - min(l.punched_at) OVER (PARTITION BY l.device_id, l.imported_at) AS lote_abarca,` : ''}
                         (l.imported_at AT TIME ZONE 'America/Mexico_City')::date AS llegada,
                         CASE WHEN l.source = 'agente'
                               AND abs(EXTRACT(EPOCH FROM l.imported_at - l.punched_at)
                                       - 86400 * round(EXTRACT(EPOCH FROM l.imported_at - l.punched_at) / 86400)) <= 600
                              THEN round(EXTRACT(EPOCH FROM l.imported_at - l.punched_at) / 86400)::int
                              ELSE 0 END AS k
                    FROM hr.attendance_logs l
                    JOIN hr.attendance_date_fixes f
                      ON f.tenant_id = l.tenant_id AND f.device_id = l.device_id AND f.voided_at IS NULL) x) c`;

exports.vista = vista;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(vista(true));
  await knex.raw(`COMMENT ON VIEW hr.v_attendance_logs_real IS
    '[RH.26.4][RH.31.8] hr.attendance_logs con la fecha REAL de cada checada: corrida date_shift_days días si su reloj tiene la corrección encendida y su atraso de llegada es de días enteros (±10 min, 3+ el mismo día), salvo lo que llegó tras encenderla en un lote de relectura (abarca más de 30 min). Derivada, no copia.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la vista de RH.26.4, tal cual. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(vista(false));
  await knex.raw(`COMMENT ON VIEW hr.v_attendance_logs_real IS
    '[RH.26.4] hr.attendance_logs con la fecha REAL de cada checada: corrida date_shift_days días si su reloj tiene la corrección encendida y su atraso de llegada es de días enteros (±10 min, 3+ el mismo día). Derivada, no copia.'`);
};
