/* eslint-disable no-console */
/**
 * CP.1 (Fase CP, ADR-040) — Balanza de ContPAQi Contabilidad → analytics.contpaqi_ledger_monthly.
 *
 * Origen (READ-ONLY): la réplica `contpaqi_ods` de ContPAQi Contabilidad (empresa
 * `ctLUIS_FRANCISCO_LOPEZ_GUTIERREZ`), en la misma base que el destino. Lee la balanza pre-agregada:
 *   SaldosCuentas (Tipo 2=cargos / 3=abonos, Importes1..14 = movimiento por periodo;
 *                  Tipo 1 = saldo, de ahí SaldoIni del ejercicio)
 *   ⋈ Cuentas (Codigo/Nombre/Afectable/IdAgrupadorSAT)
 *   ⋈ AgrupadoresSAT (código SAT de contabilidad electrónica)
 *   ⋈ Ejercicios (Id → año fiscal).
 * Pivotea a grano (cuenta × año × periodo) y hace UPSERT idempotente en la nueva DB.
 *
 * Verdad fiscal CONSOLIDADA de la entidad (no por sucursal — la contabilidad casi no usa
 * segmento). Espejo para el diff "libros vs operación" (CP.4) y para que Maat lea los libros.
 *
 *   node database/importers/contpaqi/import-contpaqi-ledger.js            # dry-run
 *   node database/importers/contpaqi/import-contpaqi-ledger.js --apply    # commit
 *
 * ⭐ [CANON.7.7] Desde el 2026-12-07 lee `contpaqi_ods` (`ct_saldoscuentas`, `ct_cuentas`, `ct_agrupadoressat`,
 * `ct_ejercicios`), que la réplica mantiene al día cada ~5 min; ya no abre conexión al SQL Server contable.
 * Origen y destino: DATABASE_URL_NEW (la base de prod). Tenant: CONTPAQI_TENANT_ID (default mega_dulces).
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '..', '.env') });
const { Client } = require('pg');

const TENANT = process.env.CONTPAQI_TENANT_ID || '00000000-0000-0000-0000-00000000d01c';
const DST = process.env.DATABASE_URL_NEW || (() => { throw new Error('falta la URL de la DB destino: exporta DATABASE_URL_NEW — la copia local :5433/postgres_platform fue PURGADA 2026-09-08 (ver reference_prod_db_connection_topology)'); })();
const APPLY = process.argv.includes('--apply');
/** [CANON.7.8] Para un borrado grande que SÍ es real (contabilidad depuró cuentas): salta el tope, a mano. */
const SIN_TOPE = process.argv.includes('--sin-tope');
const BATCH = 1000;

const anioMes = (y, p) => (p <= 12 ? `${y}-${String(p).padStart(2, '0')}` : `${y}-${p}`);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

(async () => {
  console.log(`ContPAQi ledger → ${APPLY ? 'APPLY' : 'DRY-RUN'} · tenant ${TENANT}`);
  const pg = new Client({ connectionString: DST });
  await pg.connect();
  console.log('  origen: contpaqi_ods (la réplica de ContPAQi en la base destino)');

  // Los alias conservan los nombres de columna de ContPAQi: el resto del archivo no cambió de fuente.
  const ejr = (await pg.query(`SELECT id AS "Id", ejercicio AS "Ejercicio" FROM contpaqi_ods.ct_ejercicios`)).rows;
  const yearOf = new Map(ejr.map((e) => [e.Id, e.Ejercicio]));
  console.log(`  ejercicios: ${[...yearOf.values()].sort().join(', ')}`);

  const rows = (await pg.query(`
    SELECT sc.idcuenta AS "IdCuenta", sc.ejercicio AS "EjeId", sc.tipo AS "Tipo", sc.saldoini AS "SaldoIni",
           ${Array.from({ length: 14 }, (_, i) => `sc.importes${i + 1} AS "Importes${i + 1}"`).join(', ')},
           c.codigo AS "Codigo", c.nombre AS "Nombre", c.afectable AS "Afectable", a.codigo AS "SatCod", a.nombre AS "SatNom"
      FROM contpaqi_ods.ct_saldoscuentas sc
      JOIN contpaqi_ods.ct_cuentas c ON c.id = sc.idcuenta
      LEFT JOIN contpaqi_ods.ct_agrupadoressat a ON a.id = c.idagrupadorsat
     WHERE c.afectable = 1`)).rows; // solo cuentas de detalle (hoja); los padres = rollup por prefijo → evita doble conteo
  console.log(`  SaldosCuentas origen: ${rows.length} filas`);

  // Pivot → cuenta × año × periodo
  const meta = new Map();      // cod → {nombre, afectable, familia, sat, satNom}
  const saldoIni = new Map();  // cod|year → number
  const cargos = new Map();    // cod|year|p → number
  const abonos = new Map();
  const kCE = (c, y) => `${c}|${y}`;
  const kP = (c, y, p) => `${c}|${y}|${p}`;
  let noYear = 0;
  for (const r of rows) {
    const year = yearOf.get(r.EjeId);
    if (!year) { noYear++; continue; }
    const cod = String(r.Codigo).trim();
    if (!meta.has(cod)) meta.set(cod, {
      nombre: (r.Nombre || '').trim(),
      afectable: r.Afectable === 1 || r.Afectable === true,
      familia: cod.slice(0, 1),
      sat: r.SatCod ? String(r.SatCod).trim() : null,
      satNom: r.SatNom ? String(r.SatNom).trim() : null,
    });
    if (r.Tipo === 1) { saldoIni.set(kCE(cod, year), round2(r.SaldoIni)); continue; }
    if (r.Tipo !== 2 && r.Tipo !== 3) continue;
    const dest = r.Tipo === 2 ? cargos : abonos;
    for (let p = 1; p <= 14; p++) { const v = round2(r[`Importes${p}`]); if (v !== 0) dest.set(kP(cod, year, p), v); }
  }

  const keys = new Set([...cargos.keys(), ...abonos.keys()]);
  const out = [];
  for (const k of keys) {
    const [cod, yStr, pStr] = k.split('|');
    const year = Number(yStr), per = Number(pStr);
    const c = cargos.get(k) || 0, a = abonos.get(k) || 0;
    const m = meta.get(cod);
    out.push([TENANT, cod, m.nombre, m.afectable, m.familia, m.sat, m.satNom,
      year, per, anioMes(year, per), saldoIni.get(kCE(cod, year)) || 0, c, a, round2(c - a)]);
  }

  const totC = out.reduce((s, r) => s + r[11], 0), totA = out.reduce((s, r) => s + r[12], 0);
  console.log(`  filas destino: ${out.length}  (${noYear} sin año)`);
  console.log(`  Σcargos $${round2(totC).toLocaleString()}  Σabonos $${round2(totA).toLocaleString()}  Δ $${round2(totC - totA)}`);
  console.log(`  muestra:`, out.slice(0, 3).map((r) => `${r[1]} ${r[9]} C:${r[11]} A:${r[12]}`).join(' | '));

  // ── [CANON.7.8] Lo que ContPAQi YA NO TIENE ──────────────────────────────────────────────────
  // Este importer sólo hacía UPSERT: el renglón (cuenta, mes) que contabilidad dejaba en cero se quedaba aquí con su
  // valor viejo, para siempre. Medido el 2026-12-07: 49 renglones de jun–nov 2026, y el grueso era la «Cuenta de
  // Cuadre» con $12.9 M de abonos (jul–oct) que en ContPAQi ya estaba en cero. Lo que no está en `out` se borra.
  // ⛔ Con TOPE: si la réplica viniera vacía o a medias (una recarga completa la deja así mientras corre), «lo que no
  // está» sería casi toda la tabla. Arriba del tope no se borra nada y la corrida termina en error, con el motivo.
  const vivas = new Set(out.map((r) => `${r[1]}|${r[7]}|${r[8]}`));
  const enTabla = (await pg.query(
    'SELECT cuenta, ejercicio, periodo, cargos, abonos FROM analytics.contpaqi_ledger_monthly WHERE tenant_id = $1', [TENANT])).rows;
  const muertas = enTabla.filter((r) => !vivas.has(`${r.cuenta}|${r.ejercicio}|${r.periodo}`));
  const TOPE_BORRADO = Math.max(500, Math.ceil(enTabla.length * 0.01));
  const sumaDe = (k) => round2(muertas.reduce((s, r) => s + Number(r[k] || 0), 0)).toLocaleString();
  console.log(`  ya no están en ContPAQi: ${muertas.length} renglones de ${enTabla.length}`
    + ` (Σcargos $${sumaDe('cargos')} · Σabonos $${sumaDe('abonos')}) · tope de borrado ${TOPE_BORRADO}`);
  if (muertas.length > TOPE_BORRADO && !SIN_TOPE) {
    throw new Error(`${muertas.length} renglones ya no están en la réplica (tope ${TOPE_BORRADO}): ¿la réplica está vacía o`
      + ' recargándose? No se borra ni se escribe nada. Si es real, corre con --sin-tope.');
  }

  if (!APPLY) { console.log('DRY-RUN — nada escrito. Corre con --apply.'); await pg.end(); return; }

  const COLS = 14;
  let done = 0;
  for (let i = 0; i < out.length; i += BATCH) {
    const chunk = out.slice(i, i + BATCH);
    const ph = chunk.map((_, j) => `(${Array.from({ length: COLS }, (_, k) => `$${j * COLS + k + 1}`).join(',')})`).join(',');
    const vals = chunk.flat();
    await pg.query(
      `INSERT INTO analytics.contpaqi_ledger_monthly
         (tenant_id, cuenta, cuenta_nombre, cuenta_afectable, familia, agrupador_sat, agrupador_sat_nombre,
          ejercicio, periodo, anio_mes, saldo_ini, cargos, abonos, neto)
       VALUES ${ph}
       ON CONFLICT (tenant_id, cuenta, ejercicio, periodo) DO UPDATE SET
         cuenta_nombre=EXCLUDED.cuenta_nombre, cuenta_afectable=EXCLUDED.cuenta_afectable,
         familia=EXCLUDED.familia, agrupador_sat=EXCLUDED.agrupador_sat, agrupador_sat_nombre=EXCLUDED.agrupador_sat_nombre,
         anio_mes=EXCLUDED.anio_mes, saldo_ini=EXCLUDED.saldo_ini,
         cargos=EXCLUDED.cargos, abonos=EXCLUDED.abonos, neto=EXCLUDED.neto, computed_at=now()`,
      vals);
    done += chunk.length;
  }
  let borradas = 0;
  if (muertas.length) {
    borradas = (await pg.query(
      `DELETE FROM analytics.contpaqi_ledger_monthly t
        USING unnest($2::text[], $3::int[], $4::int[]) AS k(cuenta, ejercicio, periodo)
        WHERE t.tenant_id = $1 AND (t.cuenta, t.ejercicio, t.periodo) = (k.cuenta, k.ejercicio, k.periodo)`,
      [TENANT, muertas.map((r) => r.cuenta), muertas.map((r) => r.ejercicio), muertas.map((r) => r.periodo)])).rowCount;
  }
  await pg.end();
  console.log(`✅ UPSERT ${done} filas en analytics.contpaqi_ledger_monthly · ${borradas} borradas (ya no están en ContPAQi)`);
})().catch((e) => { console.error('ERROR:', e.message); process.exit(1); });
