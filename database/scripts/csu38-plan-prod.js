/**
 * `[CSU.38]` ¿El plan de la Suite reproduce lo que Kepler escribió? Contra PROD, sólo lectura (anexo TF, ADR-129).
 *
 *   node database/scripts/csu38-plan-prod.js [AAAA-MM-DD desde]   (default 2026-10-01: la configuración vigente)
 *
 * Toma cada `U-D-12` viva que nació de un ticket y que es una conversión simple (sin la marca de devolución en `c11`),
 * capturada desde la fecha, en la red. Por cada una arma el plan (`planFacturaNoFiscal`) desde su TICKET y compara:
 *  · la cabecera: el clon del ticket con las columnas del plan, contra la cabecera que escribió Kepler, columna por columna;
 *  · los renglones: el clon de cada renglón del ticket con sus columnas, contra los renglones de Kepler;
 *  · la póliza: sus renglones (cuenta, cargo/abono, importe, documento) contra los de `kdc2AAMM`.
 * Lo que el plan recibe de quien escribe (folio, usuario, fecha y hora de captura, `c50`) se toma de la factura real:
 * se prueba la REGLA, no esos datos. `c14`/`c15`/`c16` se reportan aparte: D5 copia los del ticket y Kepler recalcula.
 * Sale con 2 si alguna otra columna no coincide en el 100 %.
 * Candados: clúster de prod por `system_identifier`, READ ONLY, statement_timeout, ROLLBACK.
 */
const path = require('path');
const REPO = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(REPO, '.env'), quiet: true });
const { Client } = require('pg');
const jiti = require(path.join(REPO, 'node_modules/jiti'))(__filename);
// [MCP.40.1.2] El plan se mudó a platform-core; jiti no resuelve el alias del puente de finanzas, así que va directo.
const A = jiti(path.join(REPO, 'libs/platform-core/src/lib/kepler/factura-no-fiscal.armador.ts'));

const PROD_CLUSTER_ID = process.env.PROD_CLUSTER_ID || '7688376744939610156';
const desde = process.argv.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) || '2026-10-01';
/** D5: la Suite copia los importes del ticket; Kepler recalcula (`c13`–`c16`, `c42` = total, y la póliza). */
const IMPORTES_D5 = new Set(['c13', 'c14', 'c15', 'c16', 'c42']);
/**
 * `--v1`: sólo lo que la v1 convierte — cliente CONTADO, ticket de 3 días o más antes de la captura, y conversión
 * COMPLETA (la factura trae todos los renglones del ticket; las parciales las eligió una persona y la v1 no las hace).
 */
const V1 = process.argv.includes('--v1');

function url() {
  const p = process.env.PROD_DB_URL;
  try { if (p && new URL(p).password) return p; } catch { /* cae a la otra */ }
  return process.env.DATABASE_URL_NEW;
}
const pad = (n) => String(n).padStart(2, '0');
/** pg lee `timestamp` en la hora local del proceso: se devuelve la fecha local, que es la que guardó Kepler. */
const fechaLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const norma = (v) => {
  if (v instanceof Date) return fechaLocal(v);
  if (v === null || v === undefined) return '';
  const s = String(v).trim();
  return s !== '' && Number.isFinite(Number(s)) ? String(Number(s)) : s;
};
const fechaDe = (v) => (v instanceof Date ? fechaLocal(v) : String(v).slice(0, 10));

(async () => {
  const u = url();
  console.log(`host ${new URL(u).host} · conversiones simples capturadas desde ${desde}`);
  const c = new Client({ connectionString: u, application_name: 'csu38-plan-prod' });
  await c.connect();
  let rojo = false;
  try {
    const id = (await c.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id;
    if (id !== PROD_CLUSTER_ID) throw new Error(`el clúster ${id} NO es prod (${PROD_CLUSTER_ID})`);
    await c.query('BEGIN TRANSACTION READ ONLY');
    await c.query("SET LOCAL statement_timeout = '120s'");

    const facturas = (await c.query(`
      SELECT f.* FROM kepler_ods.kdm1 f
       WHERE f.c2 = 'U' AND f.c3 = 'D' AND f.c4 = 12 AND f.c1 = f.sucursal AND coalesce(f.c43, '') <> 'C'
         AND btrim(f.c36) = 'D' AND btrim(f.c37::text) = '10' AND coalesce(btrim(f.c11), '') = '' AND f.c68::date >= $1::date
         AND (NOT $2::boolean OR (btrim(f.c10) = 'CONTADO' AND EXISTS (SELECT 1 FROM kepler_ods.kdm1 t WHERE t.sucursal = f.sucursal AND t.c1 = f.sucursal
               AND t.c2 = 'U' AND t.c3 = 'D' AND t.c4 = 10 AND t.c5 = f.c38::numeric AND t.c6 = f.c39 AND f.c68::date - t.c9::date >= 3)))
       ORDER BY f.sucursal, f.c6`, [desde, V1])).rows;
    console.log(`${facturas.length} facturas`);
    const cuenta = {}; const ejemplos = {};
    const anotar = (k, ok, ej) => { cuenta[k] ??= [0, 0]; cuenta[k][ok ? 0 : 1]++; if (!ok && !ejemplos[k]) ejemplos[k] = ej; };
    let comparadas = 0, negadas = 0, parciales = 0;
    const polizas = new Map();

    for (const f of facturas) {
      const llave = [f.sucursal, Number(f.c38), String(f.c39).trim()];
      const tk = (await c.query(`SELECT * FROM kepler_ods.kdm1 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c5 = $2 AND c6 = $3`, llave)).rows[0];
      if (!tk) { anotar('(ticket no encontrado)', false, f.c6); continue; }
      const lt = (await c.query(`SELECT * FROM kepler_ods.kdm2 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c5 = $2 AND c6 = $3 ORDER BY c7`, [f.sucursal, tk.c5, tk.c6])).rows;
      const lf = (await c.query(`SELECT * FROM kepler_ods.kdm2 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 12 AND c5 = $2 AND c6 = $3 ORDER BY c7`, [f.sucursal, f.c5, f.c6])).rows;
      const cli = (await c.query(`SELECT c4, c5, c6, c27 FROM kepler_ods.kdud WHERE sucursal = $1 AND btrim(c2) = btrim($2) LIMIT 1`, [f.sucursal, tk.c10])).rows[0] || { c4: '', c5: '', c6: '', c27: '' };
      const cf = Object.fromEntries(lf.map((l) => [Number(l.c7), l]));
      if (V1 && lf.length !== lt.length) { parciales++; continue; }

      const ticket = {
        sucursal: f.sucursal, caja: Number(tk.c5), folio: String(tk.c6).trim(), fecha: fechaDe(f.c9), estado: 'N',
        total: Number(tk.c16), iva: Number(tk.c14), ieps: Number(tk.c15), saldo: Number(tk.c16), cliente: String(tk.c32 || '').trim(),
        renglones: lt.map((l) => ({ renglon: Number(l.c7), sku: String(l.c8).trim(), cantidad: Number(l.c9), pendiente: Number(l.c9), costo: Number(cf[Number(l.c7)]?.c50 || 0) })),
      };
      const cap = { folio: String(f.c6).trim(), usuario: String(f.c67).trim(), fechaCaptura: fechaDe(f.c68), hora: String(f.c69).trim() };
      const r = A.planFacturaNoFiscal(ticket, A.CATALOGO_UD12_MEDIDO, { calle: cli.c4 || '', ciudad: cli.c5 || '', estado: cli.c6 || '', cp: cli.c27 || '' }, cap);
      if (!r.ok) { negadas++; anotar(`(plan negado: ${r.motivo.slice(0, 40)})`, false, `${f.sucursal} ${f.c6}`); continue; }
      comparadas++;
      if (comparadas % 250 === 0) console.log(`  … ${comparadas}`);

      const clon = { ...tk, ...r.plan.cabecera };
      for (const k of Object.keys(f)) {
        if (k === 'sucursal') continue;
        const ok = norma(clon[k]) === norma(f[k]);
        anotar(IMPORTES_D5.has(k) ? `cabecera ${k} (D5)` : `cabecera ${k}`, ok, `${f.sucursal} ${f.c6}: plan ${norma(clon[k])} · Kepler ${norma(f[k])}`);
      }
      anotar('renglones: cuántos', lf.length === lt.length, `${f.sucursal} ${f.c6}: ticket ${lt.length} · factura ${lf.length}`);
      for (const p of r.plan.renglones) {
        const base = lt.find((l) => Number(l.c7) === p.renglon); const real = cf[p.renglon];
        if (!real) continue;
        const clonR = { ...base, ...p.columnas };
        for (const k of Object.keys(real)) {
          if (k === 'sucursal') continue;
          anotar(`renglón ${k}`, norma(clonR[k]) === norma(real[k]), `${f.sucursal} ${f.c6}/${p.renglon}: plan ${norma(clonR[k])} · Kepler ${norma(real[k])}`);
        }
      }
      const tabla = r.plan.tablaPoliza;
      if (!polizas.has(tabla)) {
        const m = new Map();
        for (const x of (await c.query(`SELECT * FROM kepler_ods.${tabla} WHERE c15 = 'U' AND c16 = 'D' AND c17 = '12'`)).rows) {
          const k = `${x.sucursal}|${String(x.c19).trim()}`; if (!m.has(k)) m.set(k, []); m.get(k).push(x);
        }
        polizas.set(tabla, m);
      }
      const reales = (polizas.get(tabla).get(`${f.sucursal}|${cap.folio}`) || []).filter((x) => x.c14 === f.sucursal).sort((a, b) => Number(a.c10) - Number(b.c10));
      anotar('póliza: cuántos renglones', reales.length === r.plan.poliza.renglones.length, `${f.sucursal} ${f.c6}: plan ${r.plan.poliza.renglones.length} · Kepler ${reales.length}`);
      for (const p of r.plan.poliza.renglones) {
        const real = reales.find((x) => Number(x.c10) === p.c10);
        if (!real) continue;
        for (const k of Object.keys(p)) {
          const d5 = (k === 'c5' || k === 'c9') ? ' (D5)' : '';
          anotar(`póliza ${k}${d5}`, norma(p[k]) === norma(real[k]), `${f.sucursal} ${f.c6}/${p.c10}: plan ${norma(p[k])} · Kepler ${norma(real[k])}`);
        }
      }
    }

    console.log(`\n${comparadas} comparadas · ${negadas} con el plan negado · ${parciales} parciales apartadas (--v1)\n`);
    const filas = Object.entries(cuenta).sort(([a], [b]) => a.localeCompare(b, 'es', { numeric: true }));
    for (const [k, [bien, mal]] of filas) {
      const pct = (100 * bien / (bien + mal)).toFixed(1);
      if (mal > 0) console.log(`${mal && !k.includes('(D5)') ? 'FALLA' : 'D5   '} ${k.padEnd(28)} ${bien}/${bien + mal} (${pct} %)  ej. ${ejemplos[k]}`);
      if (mal > 0 && !k.includes('(D5)')) rojo = true;
    }
    const perfectas = filas.filter(([, [, mal]]) => mal === 0).length;
    console.log(`\n${perfectas} de ${filas.length} comparaciones al 100 %`);
  } finally {
    await c.query('ROLLBACK').catch(() => undefined);
    await c.end();
  }
  if (rojo) { console.log('\nHay columnas que el plan no reproduce.'); process.exit(2); }
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
