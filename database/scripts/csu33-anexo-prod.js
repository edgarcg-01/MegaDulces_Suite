/* eslint-disable no-console */
/**
 * `[CSU.33]` La lista con la llegada APARTE, contra PROD, sólo lectura: ¿la lista + su anexo dan la MISMA respuesta?
 *
 *   node database/scripts/csu33-anexo-prod.js [AAAA-MM-DD desde] [AAAA-MM-DD hasta]   (default 2026-11-01 .. 2026-11-30)
 *
 * Arma la respuesta por el camino del servicio (jiti, como `csu29-respuesta-prod.js`): la consulta de cortes y cobros
 * (`_lib/csu-cortes-sql`) → `armarRespuesta` → la COMPLETA con `anexarLlegadaYVenta` (sus dos consultas en paralelo).
 * Después la pantalla: la lista sin anexo (`llegada_aparte`) + `anexoDeLaRespuesta(completa)` colgado con `aplicarAnexo`
 * (el de la vista, tal cual) tiene que ser IGUAL, campo por campo, a la completa. Mide también el peso de cada pedido.
 * Candados: clúster de prod por `system_identifier`, READ ONLY, statement_timeout, ROLLBACK. Lee `PROD_DB_URL`.
 * ⚠️ No arma los conteos del cajero (`completarCajero`): el anexo no los usa y la comparación es sobre la misma base.
 */
const path = require('path');
const zlib = require('zlib');
const { isDeepStrictEqual } = require('util');
const L = require('./_lib/csu-cortes-sql');
require('dotenv').config({ path: path.join(L.REPO, '.env'), quiet: true });
const { Client } = require('pg');
const lib = (p) => path.join(L.REPO, 'libs', p);
const jiti = require(path.join(L.REPO, 'node_modules/jiti'))(__filename, { alias: {
  '@megadulces/contracts': lib('contracts/src/money/denominations.ts'),
  '@megadulces/platform-core': lib('platform-core/src/lib/caja/cash-cut-identity.ts'),
} });
const DIR = 'finance/src/lib/cortes-sucursales/';
const E = jiti(lib(DIR + 'cortes-sucursales.engine.ts'));
const LB = jiti(lib(DIR + 'llegada-al-banco.ts'));
const LC = jiti(lib(DIR + 'llegada-del-corte.ts'));
const V = jiti(path.join(L.REPO, 'apps/view/src/app/modules/finanzas/pages/cortes-sucursales.shared.ts'));
const PROD_CLUSTER_ID = process.env.PROD_CLUSTER_ID || '7688376744939610156';
const [from = '2026-11-01', to = '2026-11-30'] = process.argv.slice(2);
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const pg = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };
const kb = (o) => { const s = JSON.stringify(o); return `${(Buffer.byteLength(s) / 1024).toFixed(0)} KB (gzip ${(zlib.gzipSync(s).length / 1024).toFixed(0)} KB)`; };
const copia = (o) => JSON.parse(JSON.stringify(o));
async function conectar() {
  const c = new Client({ connectionString: process.env.PROD_DB_URL, application_name: 'csu33-anexo-prod' });
  await c.connect();
  const id = (await c.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id;
  if (id !== PROD_CLUSTER_ID) throw new Error(`el clúster ${id} NO es prod (${PROD_CLUSTER_ID})`);
  await c.query('BEGIN TRANSACTION READ ONLY');
  await c.query(`SET LOCAL statement_timeout = '60s'`);
  return c;
}
/** La primera diferencia entre dos objetos, con su ruta (para no tener que adivinar dónde). */
function diferencia(a, b, ruta = '') {
  if (isDeepStrictEqual(a, b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const d = diferencia(a[k], b[k], `${ruta}.${k}`); if (d) return d; }
  }
  return `${ruta}: ${JSON.stringify(a)?.slice(0, 120)} ≠ ${JSON.stringify(b)?.slice(0, 120)}`;
}

(async () => {
  if (!process.env.PROD_DB_URL) throw new Error('Falta PROD_DB_URL en .env');
  const [c, c2, c3] = await Promise.all([conectar(), conectar(), conectar()]);
  let rojo = false;
  const ok = (cond, txt) => { if (!cond) rojo = true; console.log(`${cond ? 'OK   ' : 'FALLA'} ${txt}`); };
  try {
    const { filas } = await L.nueva(c, L.sqlNueva(), from, to);
    const base = E.armarRespuesta(filas, {}, { from, to });
    const lista = { ...copia(base), llegada_aparte: true };
    // La completa: como `anexarFacturaAlBanco`.
    const completa = copia(base);
    const deps = new Map();
    for (const k of completa.cortes) for (const b of k.cobros) {
      const key = `${k.sucursal}|${b.doc_prefix}|${b.folio}`;
      if (!deps.has(key)) deps.set(key, { sucursal: k.sucursal, doc_prefix: b.doc_prefix, folio: b.folio, medio: b.medio_cobro });
    }
    const sucs = [...new Set(completa.cortes.map((k) => k.sucursal))];
    const [ev, ventas] = await Promise.all([
      c2.query(pg(LB.SQL_LLEGADA), LB.parametrosLlegada([...deps.values()], L.TENANT)).then((r) => r.rows),
      c3.query(pg(LC.SQL_VENTA_TURNO), [from, to, sucs]).then((r) => r.rows),
    ]);
    const porLlave = new Map(ev.map((e) => [LB.llaveDeposito(e.sucursal, Number(e.c4), Number(e.c5), e.folio), e]));
    const llegadas = new Map();
    for (const d of deps.values()) {
      const k = LB.llaveDeDocumento(d.doc_prefix);
      llegadas.set(`${d.sucursal}|${d.doc_prefix}|${d.folio}`, LB.clasificarLlegada(d.medio, k ? porLlave.get(LB.llaveDeposito(d.sucursal, k.c4, k.c5, d.folio)) ?? null : null));
    }
    LC.anexarLlegadaYVenta(completa, llegadas, ventas, hoy);
    // La pantalla: la lista + el anexo.
    const anexo = LC.anexoDeLaRespuesta(completa);
    const pantalla = V.aplicarAnexo(copia(lista), copia(anexo));
    console.log(`periodo ${from}..${to} (hoy ${hoy}) · ${completa.cortes.length} cortes · ${deps.size} depósitos`);
    const dif = diferencia(copia(pantalla), copia(completa));
    ok(dif === null, `la lista + su anexo = la respuesta de siempre, campo por campo${dif ? ` — primera diferencia ${dif}` : ''}`);
    ok(lista.llegada === null && lista.cortes.every((k) => k.llegada === null && k.cobros.every((b) => !b.llegada)), 'la lista aparte no trae nada del anexo (todo null)');
    ok(Object.keys(anexo.cortes).length === completa.cortes.length, `el anexo trae los ${completa.cortes.length} cortes`);
    // ⛔ Control negativo: con un depósito quitado del anexo, la comparación TIENE que fallar.
    const roto = copia(anexo);
    const k0 = Object.keys(roto.cortes).find((k) => Object.keys(roto.cortes[k].cobros).length);
    if (k0) {
      roto.cortes[k0].cobros = {};
      ok(diferencia(copia(V.aplicarAnexo(copia(lista), roto)), copia(completa)) !== null, 'CONTROL: si al anexo le falta un depósito, la comparación lo ve');
    }
    console.log(`peso: la de siempre ${kb(completa)} · la lista aparte ${kb(lista)} · el anexo ${kb(anexo)}`);
  } finally {
    for (const x of [c, c2, c3]) { await x.query('ROLLBACK').catch(() => { /* la transacción ya pudo cerrarse con el error: no hay nada que deshacer */ }); await x.end(); }
  }
  if (rojo) { console.log('\n⛔ un control falló'); process.exit(2); }
})().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
