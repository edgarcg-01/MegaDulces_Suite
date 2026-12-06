/**
 * `[CSU.39]` Ensayo del escritor de la factura no fiscal contra una BASE REAL local (Postgres de Docker), con un caso real.
 *
 *   LOCAL_PG_URL=<la URL del Postgres de Docker en localhost, base postgres> node database/scripts/csu39-ensayo-local.js
 *   (el usuario y la clave salen de `docker exec tm-postgres printenv POSTGRES_USER` / `POSTGRES_PASSWORD`)
 *
 * Reconstruye en una base NUEVA y aislada (`csu39_ensayo`, en `localhost`) el esquema `md` con la estructura de las tablas
 * que toca el escritor (tomada de `kepler_ods`), y carga el estado de 8 Esquinas (`03`) ANTES de que Francisco convirtiera
 * el ticket `UD1001-0020448` en `UD1201-0000437` (2026-12-01, 12:46, con la fecha del ticket): el ticket en `A` con su saldo y
 * sus renglones pendientes, el contador en 437, las pólizas de marzo hasta la 271 y `kdc126` sin lo que sumó la 437.
 * Corre el escritor REAL (`KeplerFacturaNoFiscalSinkAdapter.convertir`) y compara lo que escribió contra lo que escribió
 * Kepler (leído del ODS de prod): la factura, sus renglones, el ticket cerrado, la póliza 272, `kdc126` y el contador.
 * Pruebas negativas: repetir la conversión, una factura viva que ya apunta al ticket, y el interruptor apagado.
 *
 * Candados: prod sólo se LEE (`system_identifier`, READ ONLY, ROLLBACK); sólo se escribe en `csu39_ensayo` de `localhost`
 * (se niega con cualquier otro host). La base se rehace en cada corrida. Sale con 2 si algo no coincide.
 * Lo que este ensayo NO ve: los tipos y restricciones del `md` real (se copian los del ODS) — eso es el ensayo en `md`.
 */
const path = require('path');
const REPO = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(REPO, '.env'), quiet: true });
const { Client } = require('pg');
const os = require('os');
// El escritor usa dos archivos de platform-core (kepler-servidor y kepler-folio). Un puente efímero fuera del repo: importar
// librerías por ruta desde aquí lo prohíbe @nx/enforce-module-boundaries.
const PUENTE = path.join(os.tmpdir(), 'csu39-platform-core.ts');
const KEPLER = path.join(REPO, 'libs/platform-core/src/lib/kepler').split(path.sep).join('/');
require('fs').writeFileSync(PUENTE, [
  `export { CAPTURISTA_SUITE, urlDeServidor } from '${KEPLER}/kepler-servidor';`,
  `export { reservarFolioKepler } from '${KEPLER}/kepler-folio';`,
  // [MCP.40.1.2]/[MCP.40.2] Lo que se mudó de finanzas a platform-core y el escritor importa por sus puentes: sin estas
  // líneas el puente no lo trae y el ensayo truena con «planFacturaNoFiscal is not a function».
  `export * from '${KEPLER}/kepler-contable';`,
  `export * from '${KEPLER}/factura-no-fiscal.armador';`,
  ...(require('fs').existsSync(`${KEPLER}/kepler-filas.ts`) ? [`export * from '${KEPLER}/kepler-filas';`] : []),
  ...(require('fs').existsSync(`${KEPLER}/factura-no-fiscal.escritor.ts`) ? [`export * from '${KEPLER}/factura-no-fiscal.escritor';`] : []),
  '',
].join('\n'));
// kepler-servidor importa de @megadulces/contracts/http/… (ALC.5): esos alias, tal como los mapea el tsconfig.
const CONTRATOS = (() => {
  const ts = require(path.join(REPO, 'node_modules/typescript'));
  const cfg = ts.parseConfigFileTextToJson('tsconfig.base.json', require('fs').readFileSync(path.join(REPO, 'tsconfig.base.json'), 'utf8')).config;
  return Object.fromEntries(Object.entries(cfg.compilerOptions.paths || {}).filter(([k]) => k.startsWith('@megadulces/contracts'))
    .map(([k, v]) => [k, path.join(REPO, v[0]).split(path.sep).join('/')]));
})();
const jiti = require(path.join(REPO, 'node_modules/jiti'))(__filename, { alias: { ...CONTRATOS, '@megadulces/platform-core': PUENTE } });
const W = jiti(path.join(REPO, 'libs/finance/src/lib/cortes-sucursales/kepler-factura-no-fiscal-sink.adapter.ts'));

const PROD_CLUSTER_ID = process.env.PROD_CLUSTER_ID || '7688376744939610156';
const BASE = 'csu39_ensayo';
const SUC = '03';
const TICKET = { caja: 1, folio: '0020448' };
const FACTURA = '0000437';
const CUENTAS = ['115', '205', '205-001', '205-002', '401', '401-001'];
const TABLAS = ['kdm1', 'kdm2', 'kdmm', 'kdud', 'kdii', 'sqliov', 'kdc22603', 'kdc126'];
const LLAVES = { kdm1: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'], kdm2: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'], sqliov: ['c1', 'c2', 'c3'] };

const pad = (n) => String(n).padStart(2, '0');
const fechaLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const norma = (v) => {
  if (v instanceof Date) return fechaLocal(v);
  if (v === null || v === undefined) return '';
  const s = String(v).trim();
  return s !== '' && Number.isFinite(Number(s)) ? String(Number(s)) : s;
};

function urlLocal(base) {
  const u = new URL(process.env.LOCAL_PG_URL || '');
  if (!['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error(`LOCAL_PG_URL apunta a ${u.hostname}: este ensayo sólo escribe en localhost`);
  u.pathname = `/${base}`;
  return u.toString();
}

async function main() {
  if (!process.env.LOCAL_PG_URL) throw new Error('Falta LOCAL_PG_URL (el Postgres de Docker en localhost)');
  const prod = new Client({ connectionString: process.env.DATABASE_URL_NEW, application_name: 'csu39-ensayo-local' });
  await prod.connect();
  let rojo = false;
  const ok = (cond, txt, extra) => {
    if (!cond) rojo = true;
    console.log(`${cond ? 'OK   ' : 'FALLA'} ${txt}${cond || extra === undefined ? '' : `  salió ${JSON.stringify(extra).slice(0, 400)}`}`);
  };
  try {
    const id = (await prod.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id;
    if (id !== PROD_CLUSTER_ID) throw new Error(`el clúster ${id} NO es prod`);
    await prod.query('BEGIN TRANSACTION READ ONLY');
    const P = async (sql, p = []) => (await prod.query(sql, p)).rows;

    // ── La base local, nueva ───────────────────────────────────────────────────────────────
    const admin = new Client({ connectionString: urlLocal('postgres') });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${BASE}`);
    await admin.query(`CREATE DATABASE ${BASE}`);
    await admin.end();
    const loc = new Client({ connectionString: urlLocal(BASE) });
    await loc.connect();
    await loc.query('CREATE SCHEMA md');
    const columnas = {};
    for (const t of TABLAS) {
      const cols = await P(`SELECT column_name c, data_type t FROM information_schema.columns
                             WHERE table_schema = 'kepler_ods' AND table_name = $1 AND column_name <> 'sucursal' ORDER BY ordinal_position`, [t]);
      columnas[t] = cols.map((x) => x.c);
      const nn = t === 'kdm1' || t === 'kdm2' ? ' NOT NULL' : '';
      const pk = LLAVES[t] ? `, PRIMARY KEY (${LLAVES[t].join(', ')})` : '';
      await loc.query(`CREATE TABLE md.${t} (${cols.map((x) => `${x.c} ${x.t}${nn}`).join(', ')}${pk})`);
    }
    const cargar = async (t, filas, cambios = () => ({})) => {
      for (const f of filas) {
        const r = { ...f, ...cambios(f) };
        const ks = columnas[t];
        await loc.query(`INSERT INTO md.${t} (${ks.join(', ')}) VALUES (${ks.map((_, i) => `$${i + 1}`).join(', ')})`, ks.map((k) => r[k]));
      }
      return filas.length;
    };

    // ── El estado ANTES de la conversión, desde el ODS ─────────────────────────────────────
    const kTicket = [SUC, TICKET.caja, TICKET.folio];
    const tk = await P(`SELECT * FROM kepler_ods.kdm1 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c5 = $2 AND c6 = $3`, kTicket);
    await cargar('kdm1', tk, (f) => ({ c42: f.c16, c43: 'A' }));
    const lt = await P(`SELECT * FROM kepler_ods.kdm2 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c5 = $2 AND c6 = $3`, kTicket);
    await cargar('kdm2', lt, (f) => ({ c24: f.c9 }));
    await cargar('kdmm', await P(`SELECT * FROM kepler_ods.kdmm WHERE sucursal = $1 AND c1 = 'U' AND c2 = 'D' AND c3 = 12 AND c4 = 1`, [SUC]));
    await cargar('kdud', await P(`SELECT * FROM kepler_ods.kdud WHERE sucursal = $1 AND btrim(c2) = 'CONTADO'`, [SUC]));
    await cargar('kdii', await P(`SELECT * FROM kepler_ods.kdii WHERE sucursal = $1 AND btrim(c1) = ANY($2)`, [SUC, lt.map((l) => String(l.c8).trim())]));
    await cargar('sqliov', await P(`SELECT * FROM kepler_ods.sqliov WHERE sucursal = $1 AND c1 = 'KFUD1201.03'`, [SUC]), () => ({ c4: '437' }));
    // [MCP.40.2] Sólo las pólizas de diario que existían ANTES de la conversión (hasta la 271). Después del 2026-12-01 se
    // siguieron convirtiendo a mano tickets de marzo (18 pólizas más, de la 273 a la 290, medido el 2026-12-05) y el ensayo
    // cargaba también ésas: su MAX+1 salía 291 y no 272.
    const marzo = await P(`SELECT * FROM kepler_ods.kdc22603 WHERE sucursal = $1 AND c14 = $1 AND NOT (c15 = 'U' AND c17 = 12 AND btrim(c19) = $2)
                             AND (c8 <> 'D' OR c1::int < 272)`, [SUC, FACTURA]);
    await cargar('kdc22603', marzo);
    const realPol = await P(`SELECT * FROM kepler_ods.kdc22603 WHERE sucursal = $1 AND c14 = $1 AND c15 = 'U' AND c17 = 12 AND btrim(c19) = $2 ORDER BY c10`, [SUC, FACTURA]);
    // kdc126 sin lo que sumó la 437 en marzo (cargo c29/c53, abono c65/c77), cuenta y mayor.
    const resta = {};
    for (const p of realPol) for (const cta of [String(p.c3).trim(), String(p.c3).trim().split('-')[0]]) {
      resta[cta] ??= { c: 0, a: 0 };
      if (p.c4 === 'C') resta[cta].c += Number(p.c5); else resta[cta].a += Number(p.c5);
      if (!String(p.c3).includes('-')) break;
    }
    const kdc126 = await P(`SELECT * FROM kepler_ods.kdc126 WHERE sucursal = $1 AND btrim(c1) = ANY($2)`, [SUC, CUENTAS]);
    const r2 = (n) => Math.round(n * 100) / 100;
    await cargar('kdc126', kdc126, (f) => {
      const x = resta[String(f.c1).trim()] || { c: 0, a: 0 };
      return { c29: r2(Number(f.c29) - x.c), c53: r2(Number(f.c53) - x.c), c65: r2(Number(f.c65) - x.a), c77: r2(Number(f.c77) - x.a) };
    });
    console.log(`base ${BASE} en localhost: ticket ${tk.length}, renglones ${lt.length}, pólizas de marzo ${marzo.length}, cuentas ${kdc126.length}`);

    // ── El escritor real ───────────────────────────────────────────────────────────────────
    const env = { KEPLER_FACTURA_NO_FISCAL_ESCRITURA: 'encendida', KEPLER_PUSH_URL_03: urlLocal(BASE) };
    class Ensayo extends W.KeplerFacturaNoFiscalSinkAdapter {
      constructor(e) { super(); this.e = e; }
      get env() { return this.e; }
      get hoy() { return '2026-12-01'; }
      get hora() { return '12:46'; }
    }
    const w = new Ensayo(env);
    const r = await w.convertir({ sucursal: SUC, ...TICKET });
    ok(r.estado === 'escrito' && r.kepler.folio === FACTURA && r.kepler.poliza === 272, `escribe UD1201-${FACTURA} con la póliza 272 de marzo`, r);

    const L = async (sql, p = []) => (await loc.query(sql, p)).rows;
    const compara = (txt, mia, real, salvo = new Set()) => {
      const dif = Object.keys(real).filter((k) => k !== 'sucursal' && !salvo.has(k) && norma(mia?.[k]) !== norma(real[k]))
        .map((k) => `${k}: Suite ${norma(mia?.[k])} · Kepler ${norma(real[k])}`);
      ok(dif.length === 0, txt, dif);
    };
    const realH = (await P(`SELECT * FROM kepler_ods.kdm1 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 12 AND c5 = 1 AND c6 = $2`, [SUC, FACTURA]))[0];
    const miaH = (await L(`SELECT * FROM md.kdm1 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 12 AND c5 = 1 AND c6 = $2`, [SUC, FACTURA]))[0];
    compara('la cabecera de la factura es la de Kepler (salvo c67: SUITE en vez del usuario)', miaH, realH, new Set(['c67']));
    ok(miaH && miaH.c67 === 'SUITE', 'c67 = SUITE: se sabe qué escribió la Suite', miaH && miaH.c67);
    const realL = await P(`SELECT * FROM kepler_ods.kdm2 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 12 AND c6 = $2 ORDER BY c7`, [SUC, FACTURA]);
    const miaL = await L(`SELECT * FROM md.kdm2 WHERE c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 12 AND c6 = $2 ORDER BY c7`, [SUC, FACTURA]);
    ok(miaL.length === realL.length, `los renglones: ${miaL.length} contra ${realL.length}`);
    realL.forEach((x, i) => compara(`renglón ${x.c7} igual al de Kepler`, miaL[i], x));
    const realT = (await P(`SELECT * FROM kepler_ods.kdm1 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c5 = $2 AND c6 = $3`, kTicket))[0];
    const miaT = (await L(`SELECT * FROM md.kdm1 WHERE c1 = $1 AND c4 = 10 AND c5 = $2 AND c6 = $3`, kTicket))[0];
    compara('el ticket queda como lo dejó Kepler (c42 = 0, c43 = F)', miaT, realT);
    const miaTL = await L(`SELECT c7, c24 FROM md.kdm2 WHERE c1 = $1 AND c4 = 10 AND c5 = $2 AND c6 = $3 ORDER BY c7`, kTicket);
    ok(miaTL.every((x) => Number(x.c24) === 0), 'sus renglones quedan sin pendiente (c24 = 0)', miaTL);
    const miaP = await L(`SELECT * FROM md.kdc22603 WHERE c15 = 'U' AND c17 = 12 AND btrim(c19) = $1 ORDER BY c10`, [FACTURA]);
    ok(miaP.length === realPol.length, `la póliza: ${miaP.length} renglones contra ${realPol.length}`);
    realPol.forEach((x, i) => compara(`renglón ${x.c10} de la póliza igual al de Kepler`, miaP[i], x));
    const realK = await P(`SELECT * FROM kepler_ods.kdc126 WHERE sucursal = $1 AND btrim(c1) = ANY($2) ORDER BY c1`, [SUC, CUENTAS]);
    const miaK = await L(`SELECT * FROM md.kdc126 WHERE btrim(c1) = ANY($1) ORDER BY c1`, [CUENTAS]);
    realK.forEach((x) => compara(`kdc126 ${String(x.c1).trim()} igual al de Kepler`, miaK.find((y) => String(y.c1).trim() === String(x.c1).trim()), x));
    const sq = (await L(`SELECT c4 FROM md.sqliov WHERE c1 = 'KFUD1201.03'`))[0];
    ok(sq && String(sq.c4) === '438', 'el contador queda en 438, como en Kepler', sq);

    // ── Pruebas negativas ──────────────────────────────────────────────────────────────────
    const facturas = async () => Number((await L(`SELECT count(*)::int n FROM md.kdm1 WHERE c4 = 12`))[0].n);
    const antes = await facturas();
    const r2a = await w.convertir({ sucursal: SUC, ...TICKET });
    ok(r2a.estado === 'rechazado' && await facturas() === antes, 'repetir la conversión no escribe una segunda factura', r2a);
    await loc.query(`UPDATE md.kdm1 SET c42 = c16, c43 = 'A' WHERE c1 = $1 AND c4 = 10 AND c5 = $2 AND c6 = $3`, kTicket);
    await loc.query(`UPDATE md.kdm2 SET c24 = c9 WHERE c1 = $1 AND c4 = 10 AND c5 = $2 AND c6 = $3`, kTicket);
    const r3 = await w.convertir({ sucursal: SUC, ...TICKET });
    ok(r3.estado === 'rechazado' && /factura viva/.test(r3.motivo) && await facturas() === antes,
      'con una factura viva que ya apunta al ticket (aunque el ticket diga A), no escribe', r3);
    // Revisión: un producto sin costo se escribía con c50 = 0. Se quita la factura que lo apunta (cancelada) y se deja su
    // costo estándar vacío (`kdii.c77`, como 53 SKUs de la 03 el 2026-12-02): el escritor tiene que rechazar sin escribir.
    await loc.query(`UPDATE md.kdm1 SET c43 = 'C' WHERE c1 = $1 AND c4 = 12 AND c6 = $2`, [SUC, FACTURA]);
    await loc.query(`UPDATE md.kdii SET c77 = '' WHERE btrim(c1) = ANY($1)`, [lt.map((l) => String(l.c8).trim())]);
    const r5 = await w.convertir({ sucursal: SUC, ...TICKET });
    ok(r5.estado === 'rechazado' && /no tiene costo estándar \(kdii\.c77\)/.test(r5.motivo) && await facturas() === antes,
      'un producto sin costo estándar (kdii.c77 vacío): rechaza, no escribe un costo inventado', r5);
    const apagado = new Ensayo({ KEPLER_PUSH_URL_03: urlLocal(BASE) });
    const r4 = await apagado.convertir({ sucursal: SUC, ...TICKET });
    ok(r4.estado === 'apagado', 'sin el interruptor encendido, no escribe', r4);
    await w.onModuleDestroy();
    await apagado.onModuleDestroy();
    await loc.end();
  } finally {
    await prod.query('ROLLBACK').catch(() => undefined);
    await prod.end();
  }
  if (rojo) { console.log('\nHay diferencias con lo que escribió Kepler.'); process.exit(2); }
  console.log('\nTodo igual a lo que escribió Kepler.');
}

main().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
