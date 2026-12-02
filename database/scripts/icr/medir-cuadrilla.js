'use strict';

/**
 * [ICR.Z.A2] Cuánta gente hace falta para un inventario — medido de un conteo REAL.
 *
 * Pensado para el conteo de Yurécuaro del 2026-12-02 (30 personas): de sus capturas sale el ritmo
 * propio, el tiempo por ubicación, la utilización de la cuadrilla y la carga de los supervisores, y
 * con eso la cuadrilla ideal para los siguientes inventarios.
 *
 * SÓLO LECTURA contra PROD_DB_URL (transacción READ ONLY; imprime host y system_identifier).
 * Uso:  node database/scripts/icr/medir-cuadrilla.js <FOLIO> [salida.md]
 *
 * ⚠️ Límite conocido: el servidor guarda la hora en que la captura SUBE (`applied_at`), no la hora en
 * que se hizo. Con el teléfono en línea son casi iguales; sin red, el ritmo sale distorsionado. El
 * script DECLARA cuántas capturas subieron en ráfaga (varias en el mismo segundo de una persona), que
 * es la firma de una cola que se vació al volver la señal.
 * Un hueco de más de 10 minutos entre dos capturas de la misma persona no cuenta como tiempo activo.
 */
const path = require('path');
const fs = require('fs');
const R = path.join(__dirname, '..', '..', '..');
require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
const url = process.env.PROD_DB_URL;
const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 1 } });
const SID_PROD = '7688376744939610156';
const FOLIO = process.argv[2];
if (!FOLIO) { console.error('Uso: node medir-cuadrilla.js <FOLIO> [salida.md]'); process.exit(1); }

const BASE = `
  folio AS (SELECT id, warehouse_id, folio, current_pass, status, created_at FROM commercial.inventory_counts WHERE folio = :folio),
  s AS (
    SELECT s.applied_by, s.applied_at, s.slot, s.aisle_id,
           extract(epoch FROM s.applied_at - lag(s.applied_at) OVER (PARTITION BY s.applied_by ORDER BY s.applied_at)) / 60.0 AS gap_min
      FROM commercial.inventory_count_scan_log s JOIN folio f ON f.id = s.count_id)`;

const Q = [
  {
    id: 'C1', titulo: 'El evento: capturas, personas, duración y vueltas',
    sql: `WITH ${BASE}
      SELECT (SELECT folio FROM folio) AS folio, (SELECT status FROM folio) AS estado, (SELECT current_pass FROM folio) AS vuelta_actual,
             count(*) AS capturas, count(DISTINCT applied_by) AS personas,
             min(applied_at) AS primera, max(applied_at) AS ultima,
             round(extract(epoch FROM max(applied_at) - min(applied_at)) / 3600.0, 2) AS horas_de_principio_a_fin,
             count(*) FILTER (WHERE slot = 'count_1') AS vuelta_1, count(*) FILTER (WHERE slot = 'count_2') AS vuelta_2,
             count(*) FILTER (WHERE slot = 'count_3') AS vuelta_3
        FROM s`,
  },
  {
    id: 'C2', titulo: 'Ritmo por persona (capturas por hora ACTIVA; huecos > 10 min no cuentan)',
    sql: `WITH ${BASE}, p AS (
        SELECT applied_by, count(*) AS capturas,
               sum(gap_min) FILTER (WHERE gap_min <= 10) AS min_activos,
               extract(epoch FROM max(applied_at) - min(applied_at)) / 60.0 AS min_presente
          FROM s GROUP BY 1)
      SELECT count(*) AS personas,
             round(percentile_cont(0.25) WITHIN GROUP (ORDER BY 60.0 * capturas / nullif(min_activos, 0))::numeric, 1) AS ritmo_p25,
             round(percentile_cont(0.5)  WITHIN GROUP (ORDER BY 60.0 * capturas / nullif(min_activos, 0))::numeric, 1) AS ritmo_mediana,
             round(percentile_cont(0.75) WITHIN GROUP (ORDER BY 60.0 * capturas / nullif(min_activos, 0))::numeric, 1) AS ritmo_p75,
             round(100.0 * sum(min_activos) / nullif(sum(min_presente), 0), 1) AS utilizacion_pct
        FROM p WHERE capturas >= 10`,
    nota: 'Sólo personas con 10 o más capturas. Utilización = minutos activos / minutos entre su primera y su última captura.',
  },
  {
    id: 'C3', titulo: 'Ritmo por hora del día (¿cae con el cansancio?)',
    sql: `WITH ${BASE}
      SELECT to_char(applied_at AT TIME ZONE 'America/Mexico_City', 'HH24') AS hora, count(*) AS capturas,
             count(DISTINCT applied_by) AS personas,
             round(count(*)::numeric / nullif(count(DISTINCT applied_by), 0), 1) AS capturas_por_persona
        FROM s GROUP BY 1 ORDER BY 1`,
  },
  {
    id: 'C4', titulo: 'Tiempo por ubicación (rack): de tomarla a terminarla, por zona y vuelta',
    sql: `WITH folio AS (SELECT id FROM commercial.inventory_counts WHERE folio = :folio)
      SELECT coalesce(b.zona, '(sin rack)') AS zona, r.pass AS vuelta, count(*) AS ubicaciones_terminadas,
             round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM r.finished_at - r.taken_at) / 60.0)::numeric, 1) AS min_mediana,
             round(percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM r.finished_at - r.taken_at) / 60.0)::numeric, 1) AS min_p90,
             count(*) FILTER (WHERE r.released_at IS NOT NULL) AS liberadas_por_supervisor
        FROM commercial.inventory_count_rack_state r JOIN folio f ON f.id = r.count_id
        LEFT JOIN commercial.warehouse_bins b ON b.id = r.aisle_id
       WHERE r.finished_at IS NOT NULL AND r.taken_at IS NOT NULL
       GROUP BY 1, 2 ORDER BY 1, 2`,
    nota: '«Liberadas por supervisor» = intervenciones: cada una es trabajo del supervisor.',
  },
  {
    id: 'C5', titulo: 'Avance de la cobertura: ubicaciones por estado y vuelta',
    sql: `WITH folio AS (SELECT id FROM commercial.inventory_counts WHERE folio = :folio)
      SELECT r.pass AS vuelta, r.status AS estado, count(*) AS ubicaciones
        FROM commercial.inventory_count_rack_state r JOIN folio f ON f.id = r.count_id
       GROUP BY 1, 2 ORDER BY 1, 2`,
  },
  {
    id: 'C6', titulo: 'Calidad del dato del ritmo: capturas que subieron en ráfaga (cola sin red que se vació)',
    sql: `WITH ${BASE}, seg AS (SELECT applied_by, date_trunc('second', applied_at) AS t, count(*) AS n FROM s GROUP BY 1, 2)
      SELECT count(*) FILTER (WHERE n >= 3) AS rafagas, coalesce(sum(n) FILTER (WHERE n >= 3), 0) AS capturas_en_rafaga,
             (SELECT count(*) FROM s) AS capturas_total
        FROM seg`,
    nota: 'Una ráfaga = 3 o más capturas de la misma persona en el mismo segundo. Si son muchas, el ritmo de C2 subestima el real.',
  },
  {
    id: 'C7', titulo: 'Equipo asignado al folio',
    sql: `WITH folio AS (SELECT id FROM commercial.inventory_counts WHERE folio = :folio)
      SELECT a.assignment_role AS papel, count(*) AS personas FROM commercial.inventory_count_assignments a JOIN folio f ON f.id = a.count_id GROUP BY 1`,
  },
];

const fmt = (v) => (v instanceof Date ? v.toISOString().slice(0, 16).replace('T', ' ') + 'Z' : v == null ? '—' : String(v));

(async () => {
  const out = [`# Cuadrilla medida — folio ${FOLIO} (generado ${new Date().toISOString().slice(0, 16)}Z)`, ''];
  await knex.transaction(async (trx) => {
    await trx.raw('SET TRANSACTION READ ONLY');
    await trx.raw("SET LOCAL statement_timeout = '120s'");
    const { rows } = await trx.raw('SELECT system_identifier::text AS s FROM pg_control_system()');
    out.push(`system_identifier: \`${rows[0].s}\` ${rows[0].s === SID_PROD ? '(prod viva)' : '⛔ NO es prod viva'}`, '');
    for (const q of Q) {
      out.push(`## ${q.id} · ${q.titulo}`, '');
      if (q.nota) out.push(`> ${q.nota}`, '');
      try {
        await trx.raw('SAVEPOINT q');
        const { rows: rs } = await trx.raw(q.sql, { folio: FOLIO });
        if (!rs.length) { out.push('_Sin filas._', ''); continue; }
        const cols = Object.keys(rs[0]);
        out.push(`| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`);
        for (const r of rs) out.push(`| ${cols.map((c) => fmt(r[c])).join(' | ')} |`);
        out.push('');
      } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT q');
        out.push(`⛔ **NO MEDIDO**: ${e.message.slice(0, 200)}`, '');
      }
    }
  });
  await knex.destroy();
  const txt = out.join('\n');
  if (process.argv[3]) { fs.writeFileSync(process.argv[3], txt, 'utf8'); console.log('escrito', process.argv[3]); } else console.log(txt);
})().catch(async (e) => { console.error('ERR', e.message); await knex.destroy(); process.exit(1); });
