/**
 * `[MCP.40.2.1]` Ensayo del escritor del ticket de la preventa contra una BASE REAL local (Postgres de Docker), con el caso
 * real de la prueba en vivo del 2026-12-05 en la caja 4 de Padre Hidalgo.
 *
 *   LOCAL_PG_URL=<la URL del Postgres de Docker en localhost, base postgres> node database/scripts/mcp40-ensayo-local.js
 *   (el usuario y la clave salen de `docker exec tm-postgres printenv POSTGRES_USER` / `POSTGRES_PASSWORD`)
 *
 * Reconstruye en una base NUEVA y aislada (`mcp40_ensayo`, en `localhost`) el esquema `md` con la estructura de las tablas
 * que toca el escritor (tomada de `kepler_ods`), y carga el estado de la 01 ANTES de que Francisco capturara a mano el ticket
 * `UD1004-0004012` (21:37) y su factura `UD1201-0003461` (21:41): la apertura 143 abierta y sin venta, los contadores en 4012
 * y 3461, la existencia y el costo de los dos productos sin la salida, `kdc126` sin lo que sumó la póliza 4741, el ticket
 * plantilla de la caja, el cliente con su historia de facturas y las fichas.
 * Corre el escritor REAL (`KeplerTicketPreventaSinkAdapter.escribir`) con el pedido equivalente y compara lo que escribió contra
 * lo que escribió Kepler (leído del ODS de prod), tabla por tabla. Pruebas negativas: repetir (la marca), la caja cerrada, una
 * apertura de otro día y el interruptor apagado.
 *
 * Diferencias que se esperan y se declaran: `c24` (la marca `PD-` de la Suite; Kepler la deja vacía), `c67` (`SUITE` en vez
 * del usuario de Kepler), `c27` del ticket (la apertura: la escribe el CORTE, que en Kepler ya se hizo) y la hora de la
 * factura (la Suite escribe ticket y factura juntos; Francisco los capturó con cuatro minutos de diferencia).
 *
 * Candados: prod sólo se LEE (`system_identifier`, READ ONLY, ROLLBACK); sólo se escribe en `mcp40_ensayo` de `localhost`
 * (se niega con cualquier otro host). La base se rehace en cada corrida. Sale con 2 si algo no coincide.
 * Lo que este ensayo NO ve: los tipos y restricciones del `md` real (se copian los del ODS) ni lo que Kepler escriba en
 * tablas que no se replican — eso es el ensayo en `md` y la foto del servidor (N1).
 *
 * `[MCP.40.2.3]` Antes de escribir, prueba los PERMISOS y el ENSAYO DE `md`: crea en el Postgres local un rol `kepler_push`
 * que sólo tiene lo que da `ops/prod/kepler-grants/mcp40_ticket_preventa.sql`, arma el paquete de
 * `ops/prod/ensayo-ticket-preventa/` y lo corre como ese rol (revisión sin fallas, nada escrito); la negativa le quita el
 * INSERT de `kdue` y la revisión lo tiene que nombrar. Después, la escritura de verdad también corre como `kepler_push`: si al
 * archivo de permisos le falta algo, el escritor rebota y la comparación sale en rojo.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const REPO = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(REPO, '.env'), quiet: true });
const { Client } = require('pg');

// El escritor usa platform-core por su alias. Un puente efímero fuera del repo: importar librerías por ruta desde aquí lo
// prohíbe @nx/enforce-module-boundaries.
const PUENTE = path.join(os.tmpdir(), 'mcp40-platform-core.ts');
const KEPLER = path.join(REPO, 'libs/platform-core/src/lib/kepler').split(path.sep).join('/');
fs.writeFileSync(PUENTE, ['kepler-servidor', 'kepler-contable', 'factura-no-fiscal.armador', 'factura-no-fiscal.escritor', 'kepler-filas']
  .map((f) => `export * from '${KEPLER}/${f}';`).join('\n') + '\n');
const CONTRATOS = (() => {
  const ts = require(path.join(REPO, 'node_modules/typescript'));
  const cfg = ts.parseConfigFileTextToJson('tsconfig.base.json', fs.readFileSync(path.join(REPO, 'tsconfig.base.json'), 'utf8')).config;
  return Object.fromEntries(Object.entries(cfg.compilerOptions.paths || {}).filter(([k]) => k.startsWith('@megadulces/contracts'))
    .map(([k, v]) => [k, path.join(REPO, v[0]).split(path.sep).join('/')]));
})();
const jiti = require(path.join(REPO, 'node_modules/jiti'))(__filename, { alias: { ...CONTRATOS, '@megadulces/platform-core': PUENTE } });
const W = jiti(path.join(REPO, 'libs/commercial/src/lib/presale-control/ticket-kepler/kepler-ticket-preventa-sink.adapter.ts'));
const K = jiti(path.join(REPO, 'libs/platform-core/src/lib/kepler/kepler-contable.ts'));

const PROD_CLUSTER_ID = process.env.PROD_CLUSTER_ID || '7688376744939610156';
const BASE = 'mcp40_ensayo';
const SUC = '01';
const CAJA = 4;
const TICKET = '0004012';
const FACTURA = '0003461';
const APERTURA = 143;
const PLANTILLA = '0004011';
const CLIENTE = '10449';
const POLIZA = 4741;
const LINEAS = [
  { sku: '83400', cantidad: 3, presentacion: 'PZA', factor: 1, importe: 18.63, costo: 15 },
  { sku: '91100', cantidad: 1, presentacion: 'PZA', factor: 1, importe: 3.01, costo: 2.4 },
];
const TABLAS = ['kdm1', 'kdm2', 'kdij', 'kdue', 'kdil', 'kdik', 'kdii', 'kdud', 'kdmm', 'sqliov', 'kdpv_folio_caja', 'kdc22611', 'kdc22612', 'kdc126'];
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
  const prod = new Client({ connectionString: process.env.DATABASE_URL_NEW, application_name: 'mcp40-ensayo-local' });
  await prod.connect();
  let rojo = false;
  const ok = (cond, txt, extra) => {
    if (!cond) rojo = true;
    console.log(`${cond ? 'OK   ' : 'FALLA'} ${txt}${cond || extra === undefined ? '' : `  salió ${JSON.stringify(extra).slice(0, 500)}`}`);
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
      if (!cols.length) throw new Error(`kepler_ods.${t} no existe`);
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
    const skus = LINEAS.map((l) => l.sku);

    // ── El estado ANTES del ticket, desde el ODS ───────────────────────────────────────────
    const doc = `sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D'`;
    const nPl = await cargar('kdm1', await P(`SELECT * FROM kepler_ods.kdm1 WHERE ${doc} AND c4 = 10 AND c5 = $2 AND c6 = $3`, [SUC, CAJA, PLANTILLA]));
    // El último ticket del cliente antes del de la prueba (su condición de pago) y sus facturas no fiscales de nov–dic (la cuenta).
    await cargar('kdm1', await P(`SELECT * FROM kepler_ods.kdm1 WHERE ${doc} AND c4 = 10 AND btrim(c10) = $2 AND c6 <> $3 AND c6 <> $4
                                   ORDER BY c9 DESC, c6 DESC LIMIT 1`, [SUC, CLIENTE, TICKET, PLANTILLA]));
    const fCli = await P(`SELECT * FROM kepler_ods.kdm1 WHERE ${doc} AND c4 = 12 AND btrim(c10) = $2 AND c6 <> $3 AND c9 >= date '2026-11-01'`, [SUC, CLIENTE, FACTURA]);
    await cargar('kdm1', fCli);
    await cargar('kdm2', await P(`SELECT * FROM kepler_ods.kdm2 WHERE ${doc} AND c4 = 10 AND c5 = $2 AND c6 = $3`, [SUC, CAJA, PLANTILLA]));
    const lPl = await P(`SELECT btrim(c8) sku FROM kepler_ods.kdm2 WHERE ${doc} AND c4 = 10 AND c5 = $2 AND c6 = $3 ORDER BY c7 LIMIT 1`, [SUC, CAJA, PLANTILLA]);
    await cargar('kdij', await P(`SELECT * FROM kepler_ods.kdij WHERE sucursal = $1 AND c1 = $1 AND c2 = 1 AND c3 = $2 AND c4 = 'U' AND c5 = 'D'
                                   AND c6 = 10 AND c7 = $3 AND c8 = $4`, [SUC, lPl[0].sku, CAJA, PLANTILLA]));
    await cargar('kdue', await P(`SELECT * FROM kepler_ods.kdue WHERE sucursal = $1 AND c4::numeric = 10 AND c5::numeric = $2 AND c6 = $3`, [SUC, CAJA, PLANTILLA]));
    await cargar('kdii', await P(`SELECT * FROM kepler_ods.kdii WHERE sucursal = $1 AND btrim(c1) = ANY($2::text[])`, [SUC, skus]));
    await cargar('kdud', await P(`SELECT * FROM kepler_ods.kdud WHERE sucursal = $1 AND btrim(c2) = $2`, [SUC, CLIENTE]));
    await cargar('kdmm', await P(`SELECT * FROM kepler_ods.kdmm WHERE sucursal = $1 AND c1 = 'U' AND c2 = 'D' AND c3 = 12 AND c4 = 1`, [SUC]));
    // Los contadores como estaban antes: el ticket iba a tomar el 4012 y la factura el 3461.
    await cargar('sqliov', await P(`SELECT * FROM kepler_ods.sqliov WHERE sucursal = $1 AND c1 IN ('KFUD1004.01', 'KFUD1201.01')`, [SUC]),
      (f) => ({ c4: f.c1 === 'KFUD1004.01' ? '4012' : '3461' }));
    // La apertura 143 abierta y sin venta (el corte de las 21:42 la cerró).
    await cargar('kdpv_folio_caja', await P(`SELECT * FROM kepler_ods.kdpv_folio_caja WHERE sucursal = $1 AND c1 = $1 AND btrim(c2::text) = $2 AND c3 = $3`,
      [SUC, String(CAJA), APERTURA]), () => ({ c4: 1, c49: 0 }));
    // Existencia y costo sin la salida del ticket.
    const salida = new Map(LINEAS.map((l) => [l.sku, l]));
    await cargar('kdil', await P(`SELECT * FROM kepler_ods.kdil WHERE sucursal = $1 AND c1 = $1 AND btrim(c3) = ANY($2::text[])`, [SUC, skus]),
      (f) => ({ c9: Number(f.c9) - salida.get(String(f.c3).trim()).cantidad }));
    await cargar('kdik', await P(`SELECT * FROM kepler_ods.kdik WHERE sucursal = $1 AND c1 = $1 AND btrim(c2) = ANY($2::text[])`, [SUC, skus]),
      (f) => { const l = salida.get(String(f.c2).trim()); return { c6: Number(f.c6) - l.cantidad, c9: Math.round((Number(f.c9) - l.costo) * 100) / 100 }; });
    // Las pólizas: la historia del cliente (nov–dic, sin la 4741) y la última de diario de diciembre antes de la 4741 (el MAX).
    const folCli = fCli.map((f) => String(f.c6).trim());
    for (const t of ['kdc22611', 'kdc22612']) {
      await cargar(t, await P(`SELECT * FROM kepler_ods.${t} WHERE sucursal = $1 AND c14 = $1 AND c8 = 'D' AND btrim(c15) = 'U' AND btrim(c16) = 'D'
                                AND btrim(c17::text) = '12' AND btrim(c19) = ANY($2::text[])`, [SUC, folCli]));
    }
    await cargar('kdc22612', await P(`SELECT * FROM kepler_ods.kdc22612 WHERE sucursal = $1 AND c8 = 'D'
                                       AND c1 = (SELECT max(c1) FROM kepler_ods.kdc22612 WHERE sucursal = $1 AND c8 = 'D' AND c1::int < $2)`, [SUC, POLIZA]));
    // kdc126 sin lo que sumó la 4741 en diciembre (cada cuenta y su mayor, en los dos juegos de columnas).
    const realPol = await P(`SELECT * FROM kepler_ods.kdc22612 WHERE sucursal = $1 AND c8 = 'D' AND c1::int = $2 AND btrim(c19) = $3 ORDER BY c10`, [SUC, POLIZA, FACTURA]);
    const kc = K.columnasKdc126(12);
    const resta = {};
    for (const p of realPol) for (const cta of K.filasKdc126(String(p.c3).trim())) {
      resta[cta] = resta[cta] || { cargo: 0, abono: 0 };
      resta[cta][String(p.c4).trim() === 'C' ? 'cargo' : 'abono'] += Number(p.c5);
    }
    const kdc126 = await P(`SELECT * FROM kepler_ods.kdc126 WHERE sucursal = $1 AND btrim(c1) = ANY($2::text[])`, [SUC, Object.keys(resta)]);
    await cargar('kdc126', kdc126, (f) => {
      const r = resta[String(f.c1).trim()];
      const o = {};
      for (const c of kc.cargo) o[c] = Math.round((Number(f[c]) - r.cargo) * 100) / 100;
      for (const c of kc.abono) o[c] = Math.round((Number(f[c]) - r.abono) * 100) / 100;
      return o;
    });
    console.log(`base ${BASE} en localhost: plantilla ${nPl}, facturas del cliente ${fCli.length}, póliza real ${realPol.length} renglones, cuentas ${kdc126.length}`);

    // ── [MCP.40.2.3] Los permisos y el ensayo de md, con un kepler_push que SÓLO tiene los de mcp40_ticket_preventa.sql ──
    // El rol es del Postgres LOCAL (nunca de prod), con una clave al azar de esta corrida. En Kepler ya tiene USAGE sobre md
    // (los otros carriles); aquí se le da.
    const CLAVE = require('crypto').randomBytes(18).toString('hex');
    const adm = new Client({ connectionString: urlLocal('postgres') });
    await adm.connect();
    const hayRol = (await adm.query(`SELECT 1 FROM pg_roles WHERE rolname = 'kepler_push'`)).rowCount;
    await adm.query(`${hayRol ? 'ALTER' : 'CREATE'} ROLE kepler_push LOGIN NOSUPERUSER PASSWORD '${CLAVE}'`);
    await adm.end();
    const GRANTS = fs.readFileSync(path.join(REPO, 'ops/prod/kepler-grants/mcp40_ticket_preventa.sql'), 'utf8');
    await loc.query('GRANT USAGE ON SCHEMA md TO kepler_push');
    await loc.query(GRANTS);
    const verificar = (GRANTS.match(/^--\s*verificar:\s*(.+)$/m) || [])[1];
    ok(verificar && Object.values((await loc.query(verificar)).rows[0])[0] === true, 'el archivo de permisos se aplica y su «verificar» da true');
    const uPush = new URL(urlLocal(BASE));
    uPush.username = 'kepler_push';
    uPush.password = CLAVE;
    const URL_PUSH = uPush.toString();

    // El PAQUETE que corre en md (no el código fuente): se arma y se corre como kepler_push, con la apertura de la prueba.
    const { execFileSync, spawnSync } = require('child_process');
    const PAQUETE = path.join(os.tmpdir(), 'mcp40-ensayo-ticket.cjs');
    execFileSync(process.execPath, [path.join(REPO, 'ops/prod/ensayo-ticket-preventa/empaquetar.js'), PAQUETE], { stdio: 'inherit' });
    const correrPaquete = () => spawnSync(process.execPath, [PAQUETE], { input: `${URL_PUSH}\n{"apertura":"ultima"}\n`, encoding: 'utf8' });
    const fallasDe = (sal) => ((sal.match(/"fallas": \[([\s\S]*?)\]/) || [])[1] || sal.slice(-600)).replace(/\s+/g, ' ').trim();
    const e1 = correrPaquete();
    const sal1 = `${e1.stdout}${e1.stderr}`;
    ok(e1.status === 0 && /VERDE/.test(sal1) && /"fallas": \[\]/.test(sal1),
      'el ensayo de md (el paquete) corre como kepler_push con SÓLO esos permisos: revisión sin fallas', sal1.slice(-1500));
    ok(/tickets con la marca PD-2026-99999 en Kepler después del ensayo = 0/.test(sal1), 'el ensayo no deja nada escrito (control: 0 tickets con su marca)', sal1.slice(-400));
    const avisos = (sal1.match(/"avisos": \[([\s\S]*?)\]/) || [])[1];
    console.log(`      avisos que declara (aquí la estructura de md se copió del ODS, sin sus llaves): ${avisos ? avisos.replace(/\s+/g, ' ').trim() : 'ninguno'}`);
    // Negativa: sin el INSERT de la cartera —que el ensayo no ejerce, termina antes— la revisión lo tiene que nombrar.
    await loc.query('REVOKE INSERT ON md.kdue FROM kepler_push');
    const e2 = correrPaquete();
    const sal2 = `${e2.stdout}${e2.stderr}`;
    ok(e2.status === 1 && /sin permiso: INSERT md\.kdue/.test(sal2), 'PRUEBA NEGATIVA: sin el INSERT de kdue, el ensayo sale en rojo y lo nombra', fallasDe(sal2));
    await loc.query(GRANTS);
    // Negativa: una llave única que el folio del contador no ve (la cartera del folio que se va a tomar ya existe) → choque.
    await loc.query(`INSERT INTO md.kdue SELECT * FROM md.kdue WHERE btrim(c6) = $1`, [PLANTILLA]);
    await loc.query(`UPDATE md.kdue SET c6 = $1 WHERE ctid = (SELECT max(ctid) FROM md.kdue WHERE btrim(c6) = $2)`, [TICKET, PLANTILLA]);
    await loc.query('CREATE UNIQUE INDEX mcp40_neg_kdue ON md.kdue (c1, c4, c5, c6)');
    const e3 = correrPaquete();
    const sal3 = `${e3.stdout}${e3.stderr}`;
    ok(e3.status === 1 && /de _tu ya existen en md\.kdue según (md\.)?mcp40_neg_kdue/.test(sal3), 'PRUEBA NEGATIVA: si la fila nueva choca con una llave única del md, la revisión lo nombra', fallasDe(sal3));
    await loc.query(`DELETE FROM md.kdue WHERE btrim(c6) = $1`, [TICKET]);
    await loc.query('DROP INDEX md.mcp40_neg_kdue');
    // Negativa: un disparador en el saldo contaría la salida dos veces (el escritor la suma a mano).
    await loc.query(`CREATE FUNCTION md.mcp40_neg() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$`);
    await loc.query('CREATE TRIGGER mcp40_neg_kdil BEFORE UPDATE ON md.kdil FOR EACH ROW EXECUTE FUNCTION md.mcp40_neg()');
    const e4 = correrPaquete();
    const sal4 = `${e4.stdout}${e4.stderr}`;
    ok(e4.status === 1 && /md\.kdil tiene el disparador o regla «mcp40_neg_kdil»/.test(sal4), 'PRUEBA NEGATIVA: un disparador en las tablas que se tocan sale en rojo', fallasDe(sal4));
    await loc.query('DROP TRIGGER mcp40_neg_kdil ON md.kdil');
    await loc.query('DROP FUNCTION md.mcp40_neg()');
    // La caja ya cortada (de noche): sin `ultima` el ensayo rechaza como el escritor; con `ultima` corre y DECLARA lo que no ejerció.
    await loc.query(`UPDATE md.kdpv_folio_caja SET c4 = 0 WHERE c3 = $1`, [APERTURA]);
    const e5 = spawnSync(process.execPath, [PAQUETE], { input: `${URL_PUSH}\n`, encoding: 'utf8' });
    const sal5 = `${e5.stdout}${e5.stderr}`;
    ok(e5.status === 1 && /no está abierta en Kepler/.test(sal5), 'con la caja cortada y sin «ultima», el ensayo rechaza como el escritor', sal5.slice(-500));
    const e6 = correrPaquete();
    const sal6 = `${e6.stdout}${e6.stderr}`;
    ok(e6.status === 0 && /candado «caja abierta hoy» NO se ejerció/.test(sal6) && /apertura 143 de la caja 4 no está abierta: la suma a c49 tocaría 0 filas/.test(sal6),
      'con «ultima» y la caja cortada corre en verde y DECLARA que la caja no estaba abierta', fallasDe(sal6));
    await loc.query(`UPDATE md.kdpv_folio_caja SET c4 = 1 WHERE c3 = $1`, [APERTURA]);
    try { fs.unlinkSync(PAQUETE); } catch { /* ya no está */ }

    // ── El escritor real (como kepler_push: los permisos alcanzan para escribir de verdad) ──────────────
    const env = { KEPLER_TICKET_PREVENTA_ESCRITURA: 'encendida', KEPLER_PUSH_URL_01: URL_PUSH };
    class Ensayo extends W.KeplerTicketPreventaSinkAdapter {
      constructor(e) { super(); this.e = e; }
      get env() { return this.e; }
      get hoy() { return '2026-12-05'; }
      get hora() { return '21:37'; }
    }
    const entrega = (marca) => ({
      sucursal: SUC, caja: CAJA, marca, vendedor: '1V001', cliente: CLIENTE, descuentoCanasta: 0,
      lineas: LINEAS.map((l) => ({ sku: l.sku, cantidad: l.cantidad, presentacion: l.presentacion, factor: l.factor, importe: l.importe })),
    });
    const w = new Ensayo(env);
    const r = await w.escribir(entrega('PD-2026-99901'));
    ok(r.estado === 'escrito' && r.kepler.ticket === TICKET && r.kepler.factura === FACTURA && r.kepler.poliza === POLIZA,
      `escribe UD1004-${TICKET} y UD1201-${FACTURA} con la póliza ${POLIZA}`, r);

    const L = async (sql, p = []) => (await loc.query(sql, p)).rows;
    const compara = (txt, mia, real, salvo = new Set()) => {
      const dif = Object.keys(real).filter((k) => k !== 'sucursal' && !salvo.has(k) && norma(mia?.[k]) !== norma(real[k]))
        .map((k) => `${k}: Suite ${norma(mia?.[k])} · Kepler ${norma(real[k])}`);
      ok(dif.length === 0, txt, dif);
    };
    const tk = `c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10::numeric AND c5 = $2::numeric AND c6 = $3`;
    const tkO = `sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c5 = $2 AND c6 = $3`;
    const k3 = [SUC, CAJA, TICKET];

    const [miaH] = await L(`SELECT * FROM md.kdm1 WHERE ${tk}`, k3);
    const [realH] = await P(`SELECT * FROM kepler_ods.kdm1 WHERE ${tkO}`, k3);
    compara('el ticket es el de Kepler (salvo c24 la marca, c67 SUITE y c27, que escribe el corte)', miaH, realH, new Set(['c24', 'c67', 'c27']));
    ok(norma(miaH?.c24) === 'PD-2026-99901' && norma(miaH?.c67) === 'SUITE', 'la marca del pedido en c24 y SUITE en c67', { c24: miaH?.c24, c67: miaH?.c67 });
    const miaL = await L(`SELECT * FROM md.kdm2 WHERE ${tk} ORDER BY c7`, k3);
    const realL = await P(`SELECT * FROM kepler_ods.kdm2 WHERE ${tkO} ORDER BY c7`, k3);
    ok(miaL.length === realL.length, `los renglones: ${miaL.length} contra ${realL.length}`);
    realL.forEach((x, i) => compara(`renglón ${x.c7} igual al de Kepler`, miaL[i], x));
    const miaK = await L(`SELECT * FROM md.kdij WHERE c4 = 'U' AND c5 = 'D' AND c6 = 10 AND c7 = $1 AND c8 = $2 ORDER BY c9`, [CAJA, TICKET]);
    const realK = await P(`SELECT * FROM kepler_ods.kdij WHERE sucursal = $1 AND c1 = $1 AND c2 = 1 AND c3 = ANY($4::text[]) AND c4 = 'U' AND c5 = 'D' AND c6 = 10 AND c7 = $2 AND c8 = $3 ORDER BY c9`, [...k3, skus]);
    ok(miaK.length === realK.length, `el kárdex: ${miaK.length} contra ${realK.length}`);
    realK.forEach((x, i) => compara(`kárdex ${x.c9} igual al de Kepler`, miaK[i], x));
    const [miaU] = await L(`SELECT * FROM md.kdue WHERE c4::numeric = 10 AND c5::numeric = $1 AND c6 = $2`, [CAJA, TICKET]);
    const [realU] = await P(`SELECT * FROM kepler_ods.kdue WHERE sucursal = $1 AND c4::numeric = 10 AND c5::numeric = $2 AND c6 = $3`, k3);
    compara('la cartera es la de Kepler', miaU, realU);
    for (const t of ['kdil', 'kdik']) {
      const col = t === 'kdil' ? 'c3' : 'c2';
      const mia = await L(`SELECT * FROM md.${t} ORDER BY btrim(${col})`);
      const real = await P(`SELECT * FROM kepler_ods.${t} WHERE sucursal = $1 AND c1 = $1 AND btrim(${col}) = ANY($2::text[]) ORDER BY btrim(${col})`, [SUC, skus]);
      real.forEach((x, i) => compara(`${t} ${String(x[col]).trim()}: el saldo quedó como lo dejó Kepler`, mia[i], x));
    }
    const [miaA] = await L(`SELECT c49 FROM md.kdpv_folio_caja WHERE c3 = $1`, [APERTURA]);
    ok(norma(miaA?.c49) === '21.64', 'la venta de la apertura 143 sube a $21.64 (c49), como en Kepler', miaA);

    const fk = `c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 12::numeric AND c5 = 1::numeric AND c6 = $2`;
    const fkO = `sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 12 AND c5 = 1 AND c6 = $2`;
    const [miaF] = await L(`SELECT * FROM md.kdm1 WHERE ${fk}`, [SUC, FACTURA]);
    const [realF] = await P(`SELECT * FROM kepler_ods.kdm1 WHERE ${fkO}`, [SUC, FACTURA]);
    compara('la factura es la de Kepler (salvo c67 SUITE y la hora c69)', miaF, realF, new Set(['c67', 'c69']));
    const miaFL = await L(`SELECT * FROM md.kdm2 WHERE ${fk} ORDER BY c7`, [SUC, FACTURA]);
    const realFL = await P(`SELECT * FROM kepler_ods.kdm2 WHERE ${fkO} ORDER BY c7`, [SUC, FACTURA]);
    ok(miaFL.length === realFL.length, `los renglones de la factura: ${miaFL.length} contra ${realFL.length}`);
    realFL.forEach((x, i) => compara(`renglón ${x.c7} de la factura igual al de Kepler`, miaFL[i], x));
    const miaP = await L(`SELECT * FROM md.kdc22612 WHERE c8 = 'D' AND c1::int = $1 ORDER BY c10`, [POLIZA]);
    ok(miaP.length === realPol.length, `la póliza: ${miaP.length} renglones contra ${realPol.length}`);
    realPol.forEach((x, i) => compara(`renglón ${x.c10} de la póliza igual al de Kepler`, miaP[i], x));
    const miaC = await L(`SELECT * FROM md.kdc126 ORDER BY btrim(c1)`);
    const realC = [...kdc126].sort((a, b) => String(a.c1).trim().localeCompare(String(b.c1).trim()));
    realC.forEach((x, i) => compara(`kdc126 ${String(x.c1).trim()} igual al de Kepler`, miaC[i], x));
    const cont = Object.fromEntries((await L(`SELECT btrim(c1) c1, btrim(c4) c4 FROM md.sqliov`)).map((x) => [x.c1, x.c4]));
    ok(cont['KFUD1004.01'] === '4013' && cont['KFUD1201.01'] === '3462', 'los contadores quedan en 4013 y 3462, como en Kepler', cont);

    // ── Pruebas negativas ──────────────────────────────────────────────────────────────────
    const cuenta = async () => Number((await L(`SELECT count(*)::int n FROM md.kdm1 WHERE c4 = 10::numeric AND c5 = $1::numeric`, [CAJA]))[0].n);
    const antes = await cuenta();
    const r2 = await w.escribir(entrega('PD-2026-99901'));
    ok(r2.estado === 'ya_estaba' && r2.folioDigital === `${SUC}UD1004-${TICKET}` && (await cuenta()) === antes, 'repetir el mismo pedido no escribe otro ticket: lo encuentra por su marca', r2);
    // El tope del día se cuenta en Kepler, bajo el candado de la apertura: con el ticket de la Suite ya escrito hoy y tope 1,
    // OTRO pedido no escribe (dos clics de pedidos distintos en el mismo segundo no pasan el canario).
    const r2b = await w.escribir({ ...entrega('PD-2026-99905'), tope: 1 });
    ok(r2b.estado === 'rechazado' && /es el tope del día \(1\)/.test(r2b.motivos.join()) && (await cuenta()) === antes, 'con el tope del día ya alcanzado en Kepler, otro pedido no escribe', r2b);
    await loc.query(`UPDATE md.kdpv_folio_caja SET c4 = 0 WHERE c3 = $1`, [APERTURA]);
    const r3 = await w.escribir(entrega('PD-2026-99902'));
    ok(r3.estado === 'rechazado' && /no está abierta/.test(r3.motivos.join()) && (await cuenta()) === antes, 'con la caja cerrada no escribe', r3);
    await loc.query(`UPDATE md.kdpv_folio_caja SET c4 = 1, c5 = '2026-12-04' WHERE c3 = $1`, [APERTURA]);
    const r4 = await w.escribir(entrega('PD-2026-99903'));
    ok(r4.estado === 'rechazado' && /del 2026-12-04/.test(r4.motivos.join()) && (await cuenta()) === antes, 'con una apertura de otro día no escribe', r4);
    const apagado = new Ensayo({ ...env, KEPLER_TICKET_PREVENTA_ESCRITURA: 'apagada' });
    const r5 = await apagado.escribir(entrega('PD-2026-99904'));
    ok(r5.estado === 'apagado' && (await cuenta()) === antes, 'sin el interruptor encendido no escribe', r5);
    // La otra mitad del tope (que la cuenta no frene siempre): con la caja de hoy otra vez y tope 2, un segundo pedido SÍ
    // escribe —sobre el ticket de la Suite como plantilla— y un tercero ya no.
    await loc.query(`UPDATE md.kdpv_folio_caja SET c4 = 1, c5 = '2026-12-05' WHERE c3 = $1`, [APERTURA]);
    const r6 = await w.escribir({ ...entrega('PD-2026-99906'), tope: 2 });
    ok(r6.estado === 'escrito' && r6.kepler.ticket === '0004013' && (await cuenta()) === antes + 1, 'con tope 2, un segundo pedido del día sí escribe (0004013)', r6.estado === 'escrito' ? r6.kepler : r6);
    const r7 = await w.escribir({ ...entrega('PD-2026-99907'), tope: 2 });
    ok(r7.estado === 'rechazado' && /ya escribió hoy 2 ticket/.test(r7.motivos.join()) && (await cuenta()) === antes + 1, 'y un tercero ya no: la cuenta ve los dos de la Suite', r7);

    await loc.end();
    console.log(rojo ? '\nHay diferencias con lo que escribió Kepler.' : '\nTodo igual a lo que escribió Kepler.');
  } finally {
    await prod.query('ROLLBACK').catch(() => undefined);
    await prod.end();
    try { fs.unlinkSync(PUENTE); } catch { /* ya no está */ }
  }
  process.exit(rojo ? 2 : 0);
}

main().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
