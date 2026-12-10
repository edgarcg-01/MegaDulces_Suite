/* eslint-disable no-console */
/**
 * PV.1 (Fase PV, ADR-041) — Detalle de pólizas ContPAQi → analytics.gl_polizas + gl_poliza_lines.
 * INCREMENTAL por firma de cambio (RowVersion).
 *
 * ⭐ [CANON.7.7] LEE LA RÉPLICA `contpaqi_ods`, no el SQL Server de ContPAQi (2026-12-07). La réplica
 *   (`ops/k3s/32-contpaqi-replica.deployment.yaml`) ya copia `Polizas`, `MovimientosPoliza`, `Cuentas`,
 *   `AgrupadoresSAT` y `AsocCFDIs` cada ~5 min, con su `RowVersion`, a la MISMA base que este destino; y este carril
 *   corre justo después de cada vuelta buena de la réplica, no con reloj propio. Antes eran 1,440 corridas al día
 *   contra el servidor contable para traer lo que la réplica ya había traído. Medido antes del cambio: 21,001 de
 *   21,001 pólizas con la misma firma en las dos fuentes, y 270,733 de 270,733 patas con la misma llave.
 *   ⚠️ Declarado: la firma NO incluye `AsocCFDIs`. Si contabilidad quita o cambia la asociación de un CFDI sin tocar
 *   la póliza, `cfdi_uuid` se queda con el valor viejo (medido: 8 patas de 1 póliza, 2026-07 tipo 2 folio 116).
 *   Defecto previo, igual con las dos fuentes; `--full` lo corrige.
 *
 * Cómo detecta insert Y update sin re-leer todo:
 *   - ContPAQi trae `RowVersion` (int) por fila en `Polizas` y `MovimientosPoliza`; cambia en
 *     cada insert/update de ESA fila. NO es monotónico global → no sirve de watermark simple,
 *     PERO sí de token de cambio. Firma por póliza = Poliza.RowVersion + SUM(sus movimientos.RowVersion).
 *   - Cada corrida: lee SOLO las firmas (2 agregados ligeros, ~17k filas c/u), las compara contra
 *     `gl_polizas.src_sig` en prod, y trae/UPSERTea la DATA COMPLETA solo del delta (nuevas o
 *     cambiadas). En estado estable el delta es 0-20 pólizas → instantáneo.
 *   - Captura line-edits y line-deletes (la SUMA de RowVersion cambia) → re-fetch header+líneas
 *     del delta y delete+insert de sus líneas (por si se borró/renumeró un movimiento).
 *
 * Flags: --apply · --from <año> (default 2025) · --full (ignora firmas, re-procesa todo).
 * READ-ONLY sobre la réplica. UPSERT idempotente. Env: DATABASE_URL_NEW (origen Y destino: la base de prod).
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '..', '.env') });
const { Client } = require('pg');
const { asegurarColumna } = require('../lib/ensure-column');

const TENANT = process.env.CONTPAQI_TENANT_ID || '00000000-0000-0000-0000-00000000d01c';
const DST = process.env.DATABASE_URL_NEW || (() => { throw new Error('falta la URL de la DB destino: exporta DATABASE_URL_NEW — la copia local :5433/postgres_platform fue PURGADA 2026-09-08 (ver reference_prod_db_connection_topology)'); })();
const APPLY = process.argv.includes('--apply');
const FULL = process.argv.includes('--full');
const fromArg = process.argv.indexOf('--from');
const FROM_YEAR = fromArg !== -1 ? Number(process.argv[fromArg + 1]) : Number(process.env.CONTPAQI_POLIZAS_FROM_YEAR || 2025);
const BATCH = 800;
const FULL_FETCH_THRESHOLD = 3000; // si el delta supera esto (1ª corrida), trae todo sin IN-list

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const iso = (d) => (d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : null);
const anioMes = (y, p) => `${y}-${Number(p) <= 12 ? String(Number(p)).padStart(2, '0') : Number(p)}`;
const keyOf = (ej, pe, tp, fo) => `${Number(ej)}|${Number(pe)}|${String(tp)}|${String(fo)}`;

(async () => {
  console.log(`ContPAQi pólizas (INCREMENTAL, desde la réplica contpaqi_ods) → ${APPLY ? 'APPLY' : 'DRY-RUN'}${FULL ? ' FULL' : ''} · desde ${FROM_YEAR}`);
  const pg = new Client({ connectionString: DST, ssl: /rlwy|railway|proxy/i.test(DST) ? { rejectUnauthorized: false } : false });
  await pg.connect();

  // ── 1) Firmas de cambio (ligero): por póliza = Poliza.RowVersion + Σ(movimientos.RowVersion) ──
  // Los alias conservan los nombres de columna de ContPAQi: el resto del archivo no cambió de fuente.
  const phead = (await pg.query(`
    SELECT id AS "Id", ejercicio AS "Ejercicio", periodo AS "Periodo", tipopol AS "TipoPol", folio AS "Folio", rowversion AS "RowVersion"
      FROM contpaqi_ods.ct_polizas WHERE ejercicio >= $1`, [FROM_YEAR])).rows;
  const pmov = (await pg.query(`
    SELECT idpoliza AS "IdPoliza", sum(rowversion::bigint)::text AS msig
      FROM contpaqi_ods.ct_movimientospoliza WHERE ejercicio >= $1 GROUP BY idpoliza`, [FROM_YEAR])).rows;
  const movSig = new Map(pmov.map((r) => [Number(r.IdPoliza), BigInt(r.msig || 0)]));
  // firma y llave por póliza
  const srcSig = new Map();   // key → sig(bigint como string)
  const keyToId = new Map();  // key → Polizas.Id
  for (const h of phead) {
    const k = keyOf(h.Ejercicio, h.Periodo, h.TipoPol, h.Folio);
    const sig = BigInt(h.RowVersion || 0) + (movSig.get(Number(h.Id)) || 0n);
    srcSig.set(k, sig.toString());
    keyToId.set(k, Number(h.Id));
  }
  console.log(`  fuente: ${phead.length} pólizas · ${pmov.length} con movimientos`);

  // ── 2) Firmas en prod ──
  await asegurarColumna(pg, 'gl_polizas', 'src_sig', 'bigint');
  const prodSig = new Map();
  if (!FULL) {
    const pr = (await pg.query(
      `SELECT ejercicio, periodo, tipo_pol, folio, src_sig FROM analytics.gl_polizas
        WHERE tenant_id=$1 AND source='contpaqi' AND ejercicio>=$2`, [TENANT, FROM_YEAR])).rows;
    for (const r of pr) prodSig.set(keyOf(r.ejercicio, r.periodo, r.tipo_pol, r.folio), r.src_sig == null ? null : String(r.src_sig));
  }

  // ── 3) Delta = nuevas o firma distinta · borrados = en prod pero ya no en la fuente ──
  const deltaKeys = [];
  for (const [k, sig] of srcSig) { if (FULL || prodSig.get(k) !== sig) deltaKeys.push(k); }
  const deltaIds = deltaKeys.map((k) => keyToId.get(k)).filter(Boolean);
  const goneKeys = FULL ? [] : [...prodSig.keys()].filter((k) => !srcSig.has(k));
  console.log(`  delta: ${deltaKeys.length} pólizas (nuevas/cambiadas) · ${goneKeys.length} borradas`);

  if (!deltaKeys.length && !goneKeys.length) {
    console.log('  ✓ sin cambios — nada que traer.');
    await pg.end(); return;
  }
  if (!APPLY) { console.log('  DRY-RUN — no escribe. Corre con --apply.'); await pg.end(); return; }

  // ── 4) Trae la DATA COMPLETA solo del delta ──
  const bigDelta = deltaIds.length > FULL_FETCH_THRESHOLD;
  const heads = [], lines = [];
  const appendAll = (t, s) => { for (const r of s) t.push(r); }; // NO spread (17k+ args revienta el stack)
  // `Fecha` como texto 'YYYY-MM-DD': un `timestamp` llega a Node como Date en hora LOCAL y `toISOString()` lo
  // corre a UTC (medido: 0 de 112,325 pólizas traen hora, pero la fecha no depende de eso).
  const HEAD_Q = (where) => `SELECT p.id AS "Id", p.ejercicio AS "Ejercicio", p.periodo AS "Periodo", p.tipopol AS "TipoPol", p.folio AS "Folio",
      p.fecha::date::text AS "Fecha", p.concepto AS "Concepto", p.cargos AS "Cargos", p.abonos AS "Abonos", p.guid AS "Guid",
      p.tienedoctobancario AS "tieneDoctoBancario"
    FROM contpaqi_ods.ct_polizas p WHERE ${where}`;
  // m.Concepto (LC.15): 100 chars, vacío en el 100% de las patas históricas. Ahí metemos
  // NOSOTROS el UUID del CFDI, porque el layout del TXT no tiene campo propio — y hasta hoy
  // no lo leíamos de vuelta, así que no había forma de verificar que llegara.
  //
  // El CFDI de cada pata, por su GUID: la PRIMERA asociación (menor `Id`) de `AsocCFDIs` con ese GUID, por el índice
  // `ix_cp93_asoc_guid`. Antes se traían las ~1 millón de asociaciones enteras en cada corrida con delta para armar un
  // mapa en memoria. Mismo resultado, medido: 270,725 de 270,733 patas con el mismo UUID (las 8 restantes, arriba).
  const LINE_Q = (where) => `SELECT m.idpoliza AS "IdPoliza", m.ejercicio AS "Ejercicio", m.periodo AS "Periodo", m.tipopol AS "TipoPol",
      m.folio AS "Folio", m.nummovto AS "NumMovto", c.codigo AS "Cuenta", c.nombre AS "CuentaNombre", c.afectable AS "Afectable",
      a.codigo AS "SatCod", m.tipomovto AS "TipoMovto", m.importe AS "Importe", m.referencia AS "Referencia",
      m.concepto AS "MovConcepto", cf.uuid AS "CfdiUuid"
    FROM contpaqi_ods.ct_movimientospoliza m
    JOIN contpaqi_ods.ct_cuentas c ON c.id = m.idcuenta
    LEFT JOIN contpaqi_ods.ct_agrupadoressat a ON a.id = c.idagrupadorsat
    LEFT JOIN LATERAL (SELECT btrim(x.uuid) AS uuid FROM contpaqi_ods.ct_asoccfdis x
                        WHERE btrim(m.guid) <> '' AND upper(btrim(x.guidref)) = upper(btrim(m.guid)) AND x.uuid IS NOT NULL
                        ORDER BY x.id LIMIT 1) cf ON true
    WHERE ${where}`;

  if (bigDelta) {
    appendAll(heads, (await pg.query(HEAD_Q('p.ejercicio >= $1'), [FROM_YEAR])).rows);
    appendAll(lines, (await pg.query(LINE_Q('m.ejercicio >= $1'), [FROM_YEAR])).rows);
  } else {
    for (let i = 0; i < deltaIds.length; i += 2000) {
      const ids = deltaIds.slice(i, i + 2000);
      appendAll(heads, (await pg.query(HEAD_Q('p.id = ANY($1::int[])'), [ids])).rows);
      appendAll(lines, (await pg.query(LINE_Q('m.idpoliza = ANY($1::int[])'), [ids])).rows);
    }
  }

  // ── 5) Ensamblar (mismo shape que la versión full) ──
  const headOut = heads.map((h) => {
    const cargos = round2(h.Cargos), abonos = round2(h.Abonos);
    const k = keyOf(h.Ejercicio, h.Periodo, h.TipoPol, h.Folio);
    return [TENANT, 'contpaqi', '00', Number(h.Ejercicio), Number(h.Periodo), String(h.TipoPol), String(h.Folio),
      anioMes(h.Ejercicio, h.Periodo), iso(h.Fecha), (h.Concepto || '').trim() || null, cargos, abonos, round2(cargos - abonos), 0,
      h.Guid || null, h.tieneDoctoBancario == null ? null : !!h.tieneDoctoBancario, srcSig.get(k) || null];
  });
  const lineOut = lines.filter((l) => round2(l.Importe) !== 0).map((l) => {
    const cuenta = String(l.Cuenta).trim();
    const ca = l.TipoMovto ? 'A' : 'C';
    return [TENANT, 'contpaqi', '00', Number(l.Ejercicio), Number(l.Periodo), String(l.TipoPol), String(l.Folio), Number(l.NumMovto) || 0,
      cuenta, (l.CuentaNombre || '').trim() || null, l.Afectable == null ? null : !!l.Afectable, cuenta.split('-')[0], cuenta.slice(0, 1), ca,
      round2(l.Importe), (l.Referencia || '').trim() || null, l.CfdiUuid || null,
      (l.SatCod || '').trim() || null, anioMes(l.Ejercicio, l.Periodo),
      (l.MovConcepto || '').trim() || null];
  });
  const cnt = new Map();
  for (const r of lineOut) { const k = `${r[3]}|${r[4]}|${r[5]}|${r[6]}`; cnt.set(k, (cnt.get(k) || 0) + 1); }
  for (const h of headOut) { const k = `${h[3]}|${h[4]}|${h[5]}|${h[6]}`; h[13] = cnt.get(k) || 0; }

  // ── 6) Escribir: UPSERT headers · delete+insert líneas del delta ──
  await pg.query('BEGIN');
  try {
    await upsert(pg, 'analytics.gl_polizas',
      ['tenant_id', 'source', 'sucursal', 'ejercicio', 'periodo', 'tipo_pol', 'folio', 'anio_mes', 'fecha', 'concepto', 'cargos', 'abonos', 'neto', 'num_lines', 'guid', 'tiene_doc_bancario', 'src_sig'],
      ['tenant_id', 'source', 'ejercicio', 'periodo', 'tipo_pol', 'folio', 'sucursal'], headOut);
    // borrar líneas de las pólizas del delta (por si se borró/renumeró un movimiento) y reinsertar
    for (let i = 0; i < headOut.length; i += 500) {
      const chunk = headOut.slice(i, i + 500);
      const vals = [], params = [];
      chunk.forEach((h, j) => { vals.push(`($${j * 4 + 1},$${j * 4 + 2},$${j * 4 + 3},$${j * 4 + 4})`); params.push(h[3], h[4], h[5], h[6]); });
      await pg.query(
        `DELETE FROM analytics.gl_poliza_lines WHERE tenant_id='${TENANT}' AND source='contpaqi'
           AND (ejercicio,periodo,tipo_pol,folio) IN (${vals.join(',')})`, params);
    }
    // `concepto` (LC.15) sólo se escribe si la columna YA existe. El runner corre este
    // working tree, así que este archivo llega a producción en cuanto se guarda — y el
    // carril de pólizas corre cada minuto. Sin esta guarda, editarlo antes de aplicar la
    // migración tumba el feed en la siguiente pasada.
    const LINE_COLS = ['tenant_id', 'source', 'sucursal', 'ejercicio', 'periodo', 'tipo_pol', 'folio', 'num_movto', 'cuenta', 'cuenta_nombre', 'cuenta_afectable', 'cuenta_mayor', 'familia', 'cargo_abono', 'importe', 'referencia', 'cfdi_uuid', 'sat_agrupador', 'anio_mes'];
    const { rows: colConcepto } = await pg.query(
      `SELECT 1 FROM information_schema.columns
        WHERE table_schema='analytics' AND table_name='gl_poliza_lines' AND column_name='concepto'`);
    const conConcepto = colConcepto.length > 0;
    if (!conConcepto) console.log('  · sin columna `concepto` todavía (migración 20260903140000 pendiente): se omite.');
    await insert(pg, 'analytics.gl_poliza_lines',
      conConcepto ? [...LINE_COLS, 'concepto'] : LINE_COLS,
      conConcepto ? lineOut : lineOut.map((r) => r.slice(0, LINE_COLS.length)));
    // borradas: pólizas que ya no existen en la fuente → quitar header + líneas
    for (let i = 0; i < goneKeys.length; i += 500) {
      const chunk = goneKeys.slice(i, i + 500).map((k) => k.split('|'));
      const vals = [], params = [];
      chunk.forEach((p, j) => { vals.push(`($${j * 4 + 1},$${j * 4 + 2},$${j * 4 + 3},$${j * 4 + 4})`); params.push(Number(p[0]), Number(p[1]), p[2], p[3]); });
      const tup = `(ejercicio,periodo,tipo_pol,folio) IN (${vals.join(',')})`;
      await pg.query(`DELETE FROM analytics.gl_poliza_lines WHERE tenant_id='${TENANT}' AND source='contpaqi' AND ${tup}`, params);
      await pg.query(`DELETE FROM analytics.gl_polizas WHERE tenant_id='${TENANT}' AND source='contpaqi' AND ${tup}`, params);
    }
    await pg.query('COMMIT');
  } catch (e) { await pg.query('ROLLBACK').catch(() => {}); throw e; }
  await pg.end();
  console.log(`  ✅ ${headOut.length} pólizas + ${lineOut.length} patas actualizadas (delta).`);
})().catch((e) => { console.error('ERROR:', e.message); process.exit(1); });

async function upsert(pg, table, cols, pk, rows) {
  const n = cols.length;
  const upd = cols.filter((c) => !pk.includes(c)).map((c) => `${c}=EXCLUDED.${c}`).join(',');
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const ph = chunk.map((_, j) => `(${Array.from({ length: n }, (_, k) => `$${j * n + k + 1}`).join(',')})`).join(',');
    await pg.query(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${ph}
       ON CONFLICT (${pk.join(',')}) DO UPDATE SET ${upd}, computed_at=now()`, chunk.flat());
  }
}
async function insert(pg, table, cols, rows) {
  const n = cols.length;
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const ph = chunk.map((_, j) => `(${Array.from({ length: n }, (_, k) => `$${j * n + k + 1}`).join(',')})`).join(',');
    await pg.query(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${ph}
       ON CONFLICT (tenant_id, source, ejercicio, periodo, tipo_pol, folio, sucursal, num_movto, cuenta, cargo_abono) DO UPDATE SET computed_at=now()`, chunk.flat());
  }
}
