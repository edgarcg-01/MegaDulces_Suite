#!/usr/bin/env node
/**
 * `[CB.130.1]` Las cuatro métricas del anexo EC («todo el estado de cuenta, escrito en Kepler y clasificado»), de
 * sólo lectura contra pg-prod. Plan: docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_ESCRITO_Y_CLASIFICADO_2026-12-08.md
 *
 *   node scripts/medir-escrito-y-clasificado.js [desde=primer día del mes pasado] [hasta=último día del mes pasado]
 *   ej: node scripts/medir-escrito-y-clasificado.js 2026-11-01 2026-11-30
 *
 * Universo: los movimientos de la DESCARGA del banco (`finance.bank_movements`, `sync_source = 'banco'`) por día del
 * banco. Quién escribió el documento casado sale de la cabecera en Kepler (`kdm1.c67`: «SUITE» o una persona), por la
 * misma pierna que usa el Cuadre 3 vías (`[CB.120.1]`, `analytics.bank_movement_legs`).
 *
 *   M1  escrito, sin cobranza   — movimientos cuyo documento escribió la Suite / movimientos que no son cobranza
 *   M2  escrito, cobranza       — lo mismo, sólo cobranza
 *   M3  correcto                — documentos de la Suite en la ventana que casan con su renglón del banco
 *   M4  clasificado             — movimientos sin categoría
 *
 * ⚠️ Medir con el MES CERRADO: la cobranza se captura con 1–3 días de atraso, y en la semana en curso parece trabajo
 * perdido lo que es atraso normal. ⛔ Lo que no se pudo leer se dice: un documento sin pierna o sin cabecera no se cuenta
 * como «persona» (ADR-056).
 */
const path = require('path');
const raiz = path.resolve(__dirname, '..');
require(path.join(raiz, 'node_modules/dotenv')).config({ path: path.join(raiz, '.env'), quiet: true });
const { Client } = require(path.join(raiz, 'node_modules/pg'));

const PROD = '7688376744939610156';
const MEGA = '00000000-0000-0000-0000-00000000d01c';
const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** Una fecha que existe (2026-13-01 o 2026-02-30 no). */
const esFecha = (s) => {
  const d = new Date(`${s}T12:00:00Z`);
  return ISO.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

function mesPasado() {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  const [a, m] = hoy.split('-').map(Number);
  const desde = new Date(Date.UTC(a, m - 2, 1));
  const hasta = new Date(Date.UTC(a, m - 1, 0));
  return [desde.toISOString().slice(0, 10), hasta.toISOString().slice(0, 10)];
}

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)} %` : '—');
const pesos = (n) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(Number(n) || 0);

(async () => {
  const [d0, d1] = process.argv[2] ? [process.argv[2], process.argv[3] ?? process.argv[2]] : mesPasado();
  if (!esFecha(d0) || !esFecha(d1) || d0 > d1) { console.error('uso: node scripts/medir-escrito-y-clasificado.js [AAAA-MM-DD] [AAAA-MM-DD]'); process.exit(2); }
  const url = process.env.PROD_DB_URL || process.env.DATABASE_URL_NEW;
  if (!url) { console.error('⛔ Falta PROD_DB_URL (o DATABASE_URL_NEW) en el .env.'); process.exit(2); }
  const c = new Client({ connectionString: url, statement_timeout: 180000 });
  await c.connect();
  try {
    await c.query('BEGIN READ ONLY');
    const id = (await c.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id;
    if (id !== PROD) { console.error(`⛔ No es pg-prod (${id}): no se mide en otra base.`); process.exit(3); }
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [MEGA]);
    console.log(`pg-prod (${id}) · sólo lectura · ventana ${d0} → ${d1} (día del banco)\n`);

    // Por movimiento: su categoría y quién escribió su documento casado (si casó y se pudo leer la cabecera).
    const movs = (await c.query(`
      WITH m AS (
        SELECT bm.id, coalesce(mc.code, 'sin_categoria') AS cat,
               coalesce(bm.amount_in, 0) + coalesce(bm.amount_out, 0) AS imp
          FROM finance.bank_movements bm
          LEFT JOIN finance.movement_categories mc ON mc.id = bm.category_id
         WHERE bm.sync_source = 'banco' AND bm.deleted_at IS NULL AND bm.movement_date BETWEEN $1 AND $2),
      rm AS (
        SELECT DISTINCT ON (r.bank_movement_id) r.bank_movement_id, r.kepler_sucursal, r.kepler_doc_tipo, r.kepler_doc_folio
          FROM finance.bank_recon_matches r ORDER BY r.bank_movement_id, r.created_at),
      lg AS (
        SELECT DISTINCT ON (g.sucursal, g.doc_tipo, g.folio) g.sucursal, g.doc_tipo, g.folio,
               g.src_sucursal, g.src_c1, g.src_c2, g.src_c3, g.src_c4, g.src_c5, g.src_c6
          FROM analytics.bank_movement_legs g WHERE g.fecha_valor BETWEEN ($1::date - 40) AND ($2::date + 40))
      SELECT m.cat,
             count(*)::int AS n, round(sum(m.imp))::bigint AS importe,
             count(*) FILTER (WHERE btrim(h.c67) = 'SUITE')::int AS suite,
             count(*) FILTER (WHERE h.c67 IS NOT NULL AND btrim(h.c67) NOT IN ('', 'SUITE'))::int AS persona,
             count(*) FILTER (WHERE rm.kepler_doc_tipo IS NOT NULL AND (h.c67 IS NULL OR btrim(h.c67) = ''))::int AS casado_sin_autoria,
             count(*) FILTER (WHERE rm.kepler_doc_tipo IS NULL)::int AS sin_documento,
             round(sum(m.imp) FILTER (WHERE btrim(h.c67) = 'SUITE'))::bigint AS importe_suite
        FROM m
        LEFT JOIN rm ON rm.bank_movement_id = m.id
        LEFT JOIN lg ON lg.sucursal = rm.kepler_sucursal AND lg.doc_tipo = rm.kepler_doc_tipo AND lg.folio = rm.kepler_doc_folio
        LEFT JOIN kepler_ods.kdm1 h ON h.sucursal = lg.src_sucursal AND h.c1::text = lg.src_c1 AND h.c2::text = lg.src_c2
             AND h.c3::text = lg.src_c3 AND h.c4::numeric = lg.src_c4 AND h.c5::numeric = lg.src_c5 AND h.c6::text = lg.src_c6
       GROUP BY m.cat ORDER BY count(*) DESC`, [d0, d1])).rows;

    console.log('Por clase (movimientos de la descarga):');
    console.table(movs.map((r) => ({ clase: r.cat, movimientos: r.n, importe: pesos(r.importe), suite: r.suite, persona: r.persona,
      sin_documento: r.sin_documento, casado_sin_autoria: r.casado_sin_autoria })));

    const suma = (xs, k) => xs.reduce((s, x) => s + Number(x[k] || 0), 0);
    const cobranza = movs.filter((r) => r.cat === 'cobranza');
    const resto = movs.filter((r) => r.cat !== 'cobranza');
    const sinCat = movs.find((r) => r.cat === 'sin_categoria') ?? { n: 0, importe: 0 };

    // M3: del lado de Kepler, los documentos de la Suite con pierna en la ventana y si casan con un renglón del banco.
    const m3 = (await c.query(`
      WITH g AS (
        SELECT DISTINCT ON (g.sucursal, g.doc_tipo, g.folio) g.sucursal, g.doc_tipo, g.folio,
               g.src_sucursal, g.src_c1, g.src_c2, g.src_c3, g.src_c4, g.src_c5, g.src_c6
          FROM analytics.bank_movement_legs g WHERE g.tenant_id = $3 AND g.fecha_valor BETWEEN $1 AND $2)
      SELECT count(*)::int AS documentos,
             count(*) FILTER (WHERE EXISTS (SELECT 1 FROM finance.bank_recon_matches r
                                             WHERE r.kepler_sucursal = g.sucursal AND r.kepler_doc_tipo = g.doc_tipo
                                               AND r.kepler_doc_folio = g.folio))::int AS casan
        FROM g JOIN kepler_ods.kdm1 h ON h.sucursal = g.src_sucursal AND h.c1::text = g.src_c1 AND h.c2::text = g.src_c2
             AND h.c3::text = g.src_c3 AND h.c4::numeric = g.src_c4 AND h.c5::numeric = g.src_c5 AND h.c6::text = g.src_c6
       WHERE btrim(h.c67) = 'SUITE'`, [d0, d1, MEGA])).rows[0];

    const nResto = suma(resto, 'n'), nCob = suma(cobranza, 'n');
    console.log('\nLas cuatro métricas del anexo EC:');
    console.table([
      { metrica: 'M1 escrito por la Suite, sin cobranza', valor: pct(suma(resto, 'suite'), nResto), detalle: `${suma(resto, 'suite')} de ${nResto}` },
      { metrica: 'M2 escrito por la Suite, cobranza', valor: pct(suma(cobranza, 'suite'), nCob), detalle: `${suma(cobranza, 'suite')} de ${nCob}` },
      { metrica: 'M3 lo de la Suite que casa con el banco', valor: pct(m3.casan, m3.documentos), detalle: `${m3.casan} de ${m3.documentos} documentos` },
      { metrica: 'M4 sin categoría', valor: String(sinCat.n), detalle: pesos(sinCat.importe) },
    ]);
    const total = suma(movs, 'n');
    console.log(`\nTotal: ${total} movimientos, ${pesos(suma(movs, 'importe'))}; la Suite escribió ${pct(suma(movs, 'suite'), total)} de las piezas y ${pct(suma(movs, 'importe_suite'), suma(movs, 'importe'))} de los pesos.`);
    const sinAutoria = suma(movs, 'casado_sin_autoria');
    if (sinAutoria) console.log(`⚠️ ${sinAutoria} movimientos casados sin cabecera legible en Kepler: no se cuentan ni como Suite ni como persona.`);
    await c.query('ROLLBACK');
  } finally {
    await c.end();
  }
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
