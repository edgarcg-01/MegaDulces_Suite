/**
 * `[ECA.11]` R0 — **Ensayo del escritor de la nota del SAT (`X-D-55`) en una COPIA de la base de la 00**, contra lo que
 * Kepler escribió cuando una persona de Cuentas por pagar capturó esas mismas notas.
 *
 *   LOCAL_PG_URL=<la URL del Postgres de Docker en localhost, base postgres> node database/scripts/eca11-ensayo-local.js \
 *     [--notas 0001570,0001577] [--plantilla 0001566]
 *   LOCAL_PG_URL=… node database/scripts/eca11-ensayo-local.js --entrada /tmp/nota-eca11.json
 *   (el usuario y la clave salen de `docker exec tm-postgres printenv POSTGRES_USER` / `POSTGRES_PASSWORD`)
 *
 * Con `--entrada` ensaya el MISMO archivo que se lleva a `md` (`ops/prod/ensayo-nota-kepler/preparar-entrada.js`): el
 * paquete de `md` contra una copia del estado de HOY de la 00 para ese acreedor (ver `ensayoDeEntrada`). Sin él:
 *
 * Por cada nota testigo (forma A, capturada por una persona en el mes de su fecha, con su póliza = MAX+1):
 *  1. Rehace una base NUEVA y aislada (`eca11_ensayo`, sólo en `localhost`) con el esquema `md` de las tablas que toca
 *     el escritor (la estructura de `kepler_ods`) y el estado de la 00 ANTES de esa captura, leído del ODS de prod:
 *     la nota plantilla con su renglón D y su póliza, el acreedor (`kdxd`) y sus documentos anteriores, cada factura
 *     con el saldo que tenía (el de hoy + lo que la nota le aplicó), la póliza D de número anterior (el MAX), las cuentas
 *     de `kdc126` sin lo que sumó la póliza de la nota, `kdxg` sin el abono y con sus fechas antes de la nota, y el
 *     contador `KFXD5501.00` apuntando al folio de la nota.
 *  2. Crea un rol `kepler_push` LOCAL que sólo tiene `ops/prod/kepler-grants/eca11_nota_sat.sql`, arma el paquete de
 *     `ops/prod/ensayo-nota-kepler/` y lo corre como ese rol (revisión sin fallas, control igual, nada escrito); la
 *     negativa le quita el INSERT de `kdxf` y la revisión lo tiene que nombrar.
 *  3. Corre el escritor REAL (`KeplerNotaSinkAdapter.entregar`, con COMMIT, como `kepler_push`) con la misma nota y
 *     compara cada tabla, columna por columna, contra lo que Kepler escribió (`kdm1`, `kdxe`, `kdxf`, `kdm5`, la póliza,
 *     `kdc126`, `kdxg`, las facturas y el contador).
 *  4. Pruebas negativas: repetir (el UUID), interruptor apagado, sin plantilla, sobreaplicar (D6), una cuenta sin su
 *     fila en `kdc126`, y «otra» nota con el mismo UUID que entra justo antes del candado. Y una segunda nota de la
 *     Suite, que tiene que numerar detrás de la primera (folio y póliza).
 *
 * ⚠️ La nota se arma con los datos de la PROPIA `X-D-55` (total, IVA, IEPS, referencia, concepto, RFC y fecha): aquí se
 *    prueba CÓMO escribe el escritor, no QUÉ decide R6.1 a partir del SAT. Diferencias que se esperan y se declaran:
 *    `kdm1.c24` (`UUID …` en vez de lo que escribió la persona) y `kdm1.c67` (`SUITE` en vez de su usuario).
 *    `kdxg.c4`/`c6` se comparan contra la fecha de la nota (antes de ella se ponen un día atrás): si Kepler hoy trae una
 *    fecha posterior, la movió un documento posterior y se declara.
 * ⚠️ Lo que este ensayo NO ve: los tipos, llaves y disparadores del `md` real (se copia la estructura del ODS, con las
 *    llaves de `kdm1`, `sqliov` y `kdxg`), ni lo que Kepler escriba en tablas que el ODS no replica. Eso es el ensayo
 *    de `md` con ROLLBACK (`ops/prod/ensayo-nota-kepler/`), que corre Sistemas desde `md`.
 *
 * Candados: prod sólo se LEE (`system_identifier`, READ ONLY, ROLLBACK); sólo se escribe en `eca11_ensayo` de
 * `localhost` (se niega con cualquier otro host). La base se rehace en cada nota. Sale con 2 si algo no coincide.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');
const REPO = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(REPO, '.env'), quiet: true });
const pg = require('pg');
// Fechas y horas como texto, sin zona: se comparan tal como las guarda cada base.
for (const oid of [1082, 1114, 1184, 1083]) pg.types.setTypeParser(oid, (v) => v);
const { Client } = pg;
const { urlDeProd, PROD_CLUSTER_ID } = require('./lib/destino-prod.js');

// El escritor usa platform-core por su alias. Un puente efímero fuera del repo: importar librerías por ruta desde aquí lo
// prohíbe @nx/enforce-module-boundaries.
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'eca11-ensayo-'));
const PUENTE = path.join(TMP, 'platform-core.ts');
const KEPLER = path.join(REPO, 'libs/platform-core/src/lib/kepler').split(path.sep).join('/');
fs.writeFileSync(PUENTE, ['kepler-servidor', 'kepler-contable', 'kepler-filas']
  .map((f) => `export * from '${KEPLER}/${f}';`).join('\n') + '\n');
const CONTRATOS = (() => {
  const ts = require(path.join(REPO, 'node_modules/typescript'));
  const cfg = ts.parseConfigFileTextToJson('tsconfig.base.json', fs.readFileSync(path.join(REPO, 'tsconfig.base.json'), 'utf8')).config;
  return Object.fromEntries(Object.entries(cfg.compilerOptions.paths || {}).filter(([k]) => k.startsWith('@megadulces/contracts'))
    .map(([k, v]) => [k, path.join(REPO, v[0]).split(path.sep).join('/')]));
})();
const jiti = require(path.join(REPO, 'node_modules/jiti'))(__filename, { alias: { ...CONTRATOS, '@megadulces/platform-core': PUENTE } });
const W = jiti(path.join(REPO, 'libs/finance/src/lib/creditor-statements/kepler-nota-sink.adapter.ts'));
const K = jiti(path.join(REPO, 'libs/platform-core/src/lib/kepler/kepler-contable.ts'));

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const NOTAS = arg('--notas', '0001570,0001577').split(',').map((x) => x.trim()).filter(Boolean);
const PLANTILLA = arg('--plantilla', '0001566');
const ENTRADA = arg('--entrada', '');
const BASE = 'eca11_ensayo';
const SUC = '00';
const CONTADOR = 'KFXD5501.00';
const CUENTAS_NOTA = ['201', '513', '122', '122-001', '122-002'];
const LLAVES = { kdm1: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'], sqliov: ['c1', 'c2', 'c3'], kdxg: ['c1', 'c2', 'c3'] };
const uuidDe = (n) => `ECA11000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const t = (v) => (v == null ? '' : String(v).trim());
const norma = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v).trim();
  return s !== '' && Number.isFinite(Number(s)) ? String(Number(s)) : s;
};
const dia = (v) => t(v).slice(0, 10);
const diaAntes = (f) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
const cent = (v) => Math.round(Number(v) * 100);

function urlLocal(base, usuario, clave) {
  const u = new URL(process.env.LOCAL_PG_URL || '');
  if (!['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error(`LOCAL_PG_URL apunta a ${u.hostname}: este ensayo sólo escribe en localhost`);
  u.pathname = `/${base}`;
  if (usuario) { u.username = usuario; u.password = clave; }
  return u.toString();
}

let rojo = false;
const ok = (cond, txt, extra) => {
  if (!cond) rojo = true;
  console.log(`${cond ? 'OK   ' : 'FALLA'} ${txt}${cond || extra === undefined ? '' : `  salió ${JSON.stringify(extra).slice(0, 700)}`}`);
};
const declara = (txt) => console.log(`·    ${txt}`);
/** Una nota que no sirve de testigo se declara y se salta; no es una diferencia con Kepler. */
const noSirve = (motivo) => Object.assign(new Error(motivo), { noSirve: true });

/** Una base NUEVA `eca11_ensayo` en localhost con el esquema `md` de esas tablas (la estructura de `kepler_ods`). */
async function baseNueva(P, tablas) {
  const admin = new Client({ connectionString: urlLocal('postgres') });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${BASE}`);
  const CLAVE = crypto.randomBytes(18).toString('hex');
  const hayRol = (await admin.query(`SELECT 1 FROM pg_roles WHERE rolname = 'kepler_push'`)).rowCount;
  await admin.query(`${hayRol ? 'ALTER' : 'CREATE'} ROLE kepler_push LOGIN NOSUPERUSER PASSWORD '${CLAVE}'`);
  await admin.end();
  const loc = new Client({ connectionString: urlLocal(BASE) });
  await loc.connect();
  const L = async (sql, p = []) => (await loc.query(sql, p)).rows;
  await loc.query('CREATE SCHEMA md');
  const columnas = {};
  for (const x of tablas) {
    const cols = await P(`SELECT column_name c, data_type t FROM information_schema.columns
                           WHERE table_schema = 'kepler_ods' AND table_name = $1 AND column_name <> 'sucursal' ORDER BY ordinal_position`, [x]);
    if (!cols.length) throw new Error(`kepler_ods.${x} no existe`);
    columnas[x] = cols.map((y) => y.c);
    const pk = LLAVES[x] ? `, PRIMARY KEY (${LLAVES[x].join(', ')})` : '';
    await loc.query(`CREATE TABLE md.${x} (${cols.map((y) => `${y.c} ${y.t}`).join(', ')}${pk})`);
  }
  const cargar = async (x, filas, cambios = () => ({})) => {
    for (const f of filas) {
      const r = { ...f, ...cambios(f) };
      const ks = columnas[x];
      await loc.query(`INSERT INTO md.${x} (${ks.join(', ')}) VALUES (${ks.map((_, i) => `$${i + 1}`).join(', ')})`, ks.map((k) => r[k]));
    }
    return filas.length;
  };
  return { loc, L, cargar, columnas, CLAVE };
}

/** Las columnas que nunca vienen nulas en lo cargado se vuelven NOT NULL, como en Kepler: un INSERT con un hueco revienta. */
async function notNull(loc, columnas, tablas) {
  let nn = 0;
  for (const x of tablas) {
    for (const col of columnas[x]) {
      const vacias = (await loc.query(`SELECT count(*)::int n FROM md.${x} WHERE ${col} IS NULL`)).rows[0].n;
      const filas = (await loc.query(`SELECT count(*)::int n FROM md.${x}`)).rows[0].n;
      if (filas && !vacias) { await loc.query(`ALTER TABLE md.${x} ALTER COLUMN ${col} SET NOT NULL`); nn++; }
    }
  }
  return nn;
}

const leerPermisos = () => fs.readFileSync(path.join(REPO, 'ops/prod/kepler-grants/eca11_nota_sat.sql'), 'utf8');

/** El `kepler_push` local con SÓLO los permisos de `eca11_nota_sat.sql`; devuelve su URL (con su clave al azar). */
async function conPermisos(loc, CLAVE) {
  const GRANTS = leerPermisos();
  await loc.query('GRANT USAGE ON SCHEMA md TO kepler_push');
  await loc.query(GRANTS);
  const verificar = (GRANTS.match(/^--\s*verificar:\s*(.+)$/m) || [])[1];
  ok(verificar && Object.values((await loc.query(verificar)).rows[0])[0] === true, 'el archivo de permisos se aplica y su «verificar» da true');
  return urlLocal(BASE, 'kepler_push', CLAVE);
}

/**
 * `--entrada <archivo.json>`: el MISMO archivo que se lleva a `md` (`ops/prod/ensayo-nota-kepler/preparar-entrada.js`),
 * contra una copia del estado de HOY de la 00 para ese acreedor (el ODS, minutos detrás de Kepler): la plantilla y su
 * póliza, los documentos del acreedor, las facturas con su saldo de hoy, la última póliza D del mes en curso, `kdc126`,
 * `kdxg` y el contador. Corre el paquete de `md` como un `kepler_push` que sólo tiene el archivo de permisos y exige lo
 * que exige el README: VERDE, sin fallas, control igual y 0 notas con el UUID después. Prueba la ENTRADA y el paquete
 * juntos antes de pedirle a Sistemas que lo corra; no reemplaza el ensayo de `md` (los tipos y disparadores reales).
 */
async function ensayoDeEntrada(P, archivo) {
  const E = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  if (E.sucursal !== SUC) throw new Error(`la entrada es de la ${E.sucursal}; este ensayo copia la ${SUC}`);
  const acr = E.acreedor, serie = Number(E.serie ?? 1);
  console.log(`\n══ La entrada de md: nota del SAT ${E.nota.uuid} de ${acr}, ${E.facturas.length} factura(s), plantilla X-D-55-${serie}-${E.plantilla} ══`);
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
  const tablaHoy = `kdc2${hoy.slice(2, 4)}${hoy.slice(5, 7)}`;
  const doc = `sucursal = $1 AND c1 = $1 AND c2 = 'X' AND c3 = 'D' AND c4 = 55 AND c5 = $2`;
  const [Pl] = await P(`SELECT * FROM kepler_ods.kdm1 WHERE ${doc} AND c6 = $3`, [SUC, serie, E.plantilla]);
  if (!Pl || t(Pl.c43) === 'C' || t(Pl.c31) !== 'Not') throw new Error(`la plantilla ${E.plantilla} no es una X-D-55 viva «Not»`);
  const tablaPl = `kdc2${dia(Pl.c68).slice(2, 4)}${dia(Pl.c68).slice(5, 7)}`;
  const polPl = await P(`SELECT * FROM kepler_ods.${tablaPl} WHERE sucursal = $1 AND c8 = 'D' AND btrim(c15) = 'X' AND btrim(c16) = 'D'
                          AND c17 = 55 AND btrim(c19) = $2`, [SUC, E.plantilla]);
  if (!polPl.length) throw new Error(`la plantilla ${E.plantilla} no tiene póliza D en ${tablaPl}`);
  const maxHoy = await P(`SELECT * FROM kepler_ods.${tablaHoy} WHERE sucursal = $1 AND c8 = 'D'
                           AND c1 = (SELECT max(c1) FROM kepler_ods.${tablaHoy} WHERE sucursal = $1 AND c8 = 'D')`, [SUC]);
  const facturas = [];
  for (const f of E.facturas) {
    const r = await P(`SELECT * FROM kepler_ods.kdxe WHERE sucursal = $1 AND btrim(c2) = $2 AND c3 = 'A' AND c4 = $3 AND c5 = $4 AND btrim(c6) = $5`,
      [SUC, acr, f.tipo, f.subtipo, f.folio]);
    if (r.length !== 1) throw new Error(`la factura ${f.tipo}-${f.subtipo}-${f.folio} aparece ${r.length} veces en kdxe`);
    facturas.push(r[0]);
  }

  const tablas = ['kdm1', 'kdm5', 'kdxe', 'kdxf', 'kdxd', 'kdxg', 'kdc126', 'sqliov', tablaHoy, ...(tablaPl !== tablaHoy ? [tablaPl] : [])];
  const { loc, L, cargar, columnas, CLAVE } = await baseNueva(P, tablas);
  try {
    await cargar('kdm1', [Pl]);
    const previos = await P(`SELECT * FROM kepler_ods.kdm1 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'X' AND c3 = 'D' AND c4 IN (25, 26, 55)
                              AND btrim(c10) = $2 AND NOT (c4 = 55 AND c5 = $3 AND c6 = $4)`, [SUC, acr, serie, E.plantilla]);
    await cargar('kdm1', previos);
    await cargar('kdxe', await P(`SELECT * FROM kepler_ods.kdxe WHERE sucursal = $1 AND btrim(c1) = $1 AND c3 = 'D' AND c4 = 55 AND c5 = $2 AND c6 = $3`,
      [SUC, serie, E.plantilla]));
    await cargar('kdxe', facturas);
    const nKdxd = await cargar('kdxd', await P(`SELECT * FROM kepler_ods.kdxd WHERE sucursal = $1 AND btrim(c2) = $2`, [SUC, acr]));
    await cargar(tablaPl, polPl);
    if (tablaPl !== tablaHoy || !maxHoy.some((m) => polPl.some((p) => Number(p.c1) === Number(m.c1)))) await cargar(tablaHoy, maxHoy);
    const cuentas = [...new Set(polPl.flatMap((p) => K.filasKdc126(t(p.c3))))];
    const kdc126 = await P(`SELECT * FROM kepler_ods.kdc126 WHERE sucursal = $1 AND btrim(c1) = ANY($2::text[]) ORDER BY btrim(c1)`, [SUC, cuentas]);
    await cargar('kdc126', kdc126);
    const nKdxg = await cargar('kdxg', await P(`SELECT * FROM kepler_ods.kdxg WHERE sucursal = $1 AND btrim(c1) = 'PESOS' AND btrim(c2) = $1 AND btrim(c3) = $2`, [SUC, acr]));
    const llave = `KFXD55${String(serie).padStart(2, '0')}.${SUC}`;
    const nCont = await cargar('sqliov', await P(`SELECT * FROM kepler_ods.sqliov WHERE sucursal = $1 AND c1 = $2`, [SUC, llave]));
    const nn = await notNull(loc, columnas, ['kdm1', 'kdm5', 'kdxe', 'kdxf', tablaHoy]);
    console.log(`base ${BASE} en localhost (estado de HOY): ${previos.length} documentos del acreedor, kdxd ${nKdxd}, kdc126 ${kdc126.length} de ${cuentas.length} cuentas, kdxg ${nKdxg}, contador ${nCont}, última póliza D de ${tablaHoy} ${maxHoy[0]?.c1 ?? '(ninguna)'}, ${nn} columnas NOT NULL`);
    const URL_PUSH = await conPermisos(loc, CLAVE);

    const PAQUETE = path.join(TMP, 'ensayo-nota.cjs');
    execFileSync(process.execPath, [path.join(REPO, 'ops/prod/ensayo-nota-kepler/empaquetar.js'), PAQUETE], { stdio: 'inherit' });
    const correr = () => spawnSync(process.execPath, [PAQUETE], { input: `${URL_PUSH}\n${JSON.stringify(E)}\n`, encoding: 'utf8' });
    const e1 = correr();
    const sal1 = `${e1.stdout}${e1.stderr}`;
    ok(e1.status === 0 && /VERDE/.test(sal1) && /"fallas": \[\]/.test(sal1) && /"igual": true/.test(sal1),
      'el paquete de md corre ESTA entrada como kepler_push con sólo esos permisos: revisión sin fallas y control igual', sal1.slice(-1500));
    ok(/después del ensayo = 0/.test(sal1), 'el ensayo no deja nada escrito (control: 0 notas con su UUID)', sal1.slice(-300));
    const avisos = (sal1.match(/"avisos": \[([\s\S]*?)\]/) || [])[1];
    declara(`avisos: ${avisos ? avisos.replace(/\s+/g, ' ').trim() || 'ninguno' : 'ninguno'}`);
    const esc = (sal1.match(/"escritura": (\{[\s\S]*?\n {2}\})/) || [])[1];
    if (esc) declara(`lo que escribiría: ${esc.replace(/\s+/g, ' ').slice(0, 400)}`);
    const [{ n: escritas }] = await L(`SELECT count(*)::int n FROM md.kdm1 WHERE upper(c24) LIKE '%UUID ' || upper($1) || '%'`, [E.nota.uuid]);
    ok(escritas === 0, 'y en la copia tampoco quedó la nota (la cuenta la hace la base, no la salida del paquete)', escritas);
    // PRUEBA NEGATIVA: la misma entrada pidiendo un peso más de lo que la factura debe (D6) tiene que salir en rojo.
    const f0 = Number(facturas[0].c20);
    const sobre = { ...E, nota: { ...E.nota, total: Math.round((f0 + 1) * 100) / 100 },
      facturas: [{ ...E.facturas[0], aplicado: Math.round((f0 + 1) * 100) / 100 }, ...E.facturas.slice(1)] };
    const e2 = spawnSync(process.execPath, [PAQUETE], { input: `${URL_PUSH}\n${JSON.stringify(sobre)}\n`, encoding: 'utf8' });
    const sal2 = `${e2.stdout}${e2.stderr}`;
    ok(e2.status !== 0 && !/VERDE/.test(sal2) && /D6/.test(sal2),
      'PRUEBA NEGATIVA: la misma entrada aplicando un peso más que el saldo de la factura (D6) no sale en verde', sal2.slice(-600));
    try { fs.unlinkSync(PAQUETE); } catch { /* ya no está */ }
  } finally {
    await loc.end();
  }
}

async function caso(P, folio, n) {
  console.log(`\n══ Nota testigo X-D-55-1-${folio} de la ${SUC} (plantilla ${PLANTILLA}) ══`);
  // ── El testigo: lo que Kepler escribió cuando la capturó una persona ─────────────────────────────────────────────
  const doc = `sucursal = $1 AND c1 = $1 AND c2 = 'X' AND c3 = 'D' AND c4 = 55 AND c5 = 1`;
  const [T] = await P(`SELECT * FROM kepler_ods.kdm1 WHERE ${doc} AND c6 = $2`, [SUC, folio]);
  if (!T) throw noSirve(`No existe la X-D-55 ${folio} en la ${SUC}`);
  const acr = t(T.c10), fecha = dia(T.c9), capturada = dia(T.c68), hora = t(T.c69).slice(0, 5);
  if (t(T.c43) === 'C' || t(T.c31) !== 'Not') throw noSirve(`${folio} está cancelada o no es «Not»: no sirve de testigo`);
  if (fecha.slice(0, 7) !== capturada.slice(0, 7)) throw noSirve(`${folio} lleva fecha ${fecha} y se capturó el ${capturada}: la Suite nunca escribe así (D4)`);
  const tabla = `kdc2${capturada.slice(2, 4)}${capturada.slice(5, 7)}`;
  const polReal = await P(`SELECT * FROM kepler_ods.${tabla} WHERE sucursal = $1 AND c8 = 'D' AND btrim(c15) = 'X' AND btrim(c16) = 'D'
                            AND c17 = 55 AND btrim(c19) = $2 ORDER BY c10`, [SUC, folio]);
  if (!polReal.length) throw noSirve(`${folio} no tiene póliza D en ${tabla}`);
  if (polReal.some((p) => t(p.c23) !== '' || cent(p.c9) !== 0)) throw noSirve(`la póliza de ${folio} no es forma A`);
  const POL = Number(polReal[0].c1);
  const [antPol] = await P(`SELECT max(c1)::int m FROM kepler_ods.${tabla} WHERE sucursal = $1 AND c8 = 'D' AND c1 < $2`, [SUC, POL]);
  if (Number(antPol.m) !== POL - 1) throw noSirve(`la póliza ${POL} de ${folio} no fue MAX+1 (la anterior es ${antPol.m}): no sirve de testigo del número`);
  const [eReal] = await P(`SELECT * FROM kepler_ods.kdxe WHERE sucursal = $1 AND btrim(c1) = $1 AND c3 = 'D' AND c4 = 55 AND c6 = $2 AND btrim(c2) = $3`, [SUC, folio, acr]);
  const m5Real = await P(`SELECT * FROM kepler_ods.kdm5 WHERE ${doc} AND c6 = $2 ORDER BY c7`, [SUC, folio]);
  const fReal = await P(`SELECT * FROM kepler_ods.kdxf WHERE sucursal = $1 AND c4 = 55 AND c6 = $2 AND btrim(c2) = $3`, [SUC, folio, acr]);
  const orden = new Map(m5Real.map((k) => [`${norma(k.c9)}|${norma(k.c10)}|${t(k.c11)}`, Number(k.c7)]));
  fReal.sort((a, b) => (orden.get(`${norma(a.c7)}|${norma(a.c8)}|${t(a.c9)}`) ?? 999) - (orden.get(`${norma(b.c7)}|${norma(b.c8)}|${t(b.c9)}`) ?? 999));
  const facturasReal = [];
  for (const f of fReal) {
    const r = await P(`SELECT * FROM kepler_ods.kdxe WHERE sucursal = $1 AND btrim(c2) = $2 AND c3 = 'A' AND c4 = $3 AND c5 = $4 AND c6 = $5`, [SUC, acr, f.c7, f.c8, f.c9]);
    if (r.length !== 1) throw noSirve(`la factura ${norma(f.c7)}-${norma(f.c8)}-${t(f.c9)} aparece ${r.length} veces`);
    facturasReal.push({ fila: r[0], aplicado: Number(f.c10) });
  }
  console.log(`testigo: ${acr}, fecha ${fecha}, capturada ${capturada} ${hora}, ${fReal.length} factura(s), póliza D ${POL} de ${tabla} con ${polReal.length} renglones`);

  // ── La plantilla y su póliza (otra X-D-55 capturada por una persona) ─────────────────────────────────────────────
  const [Pl] = await P(`SELECT * FROM kepler_ods.kdm1 WHERE ${doc} AND c6 = $2`, [SUC, PLANTILLA]);
  if (!Pl || t(Pl.c43) === 'C' || t(Pl.c31) !== 'Not') throw noSirve(`la plantilla ${PLANTILLA} no es una X-D-55 viva «Not»`);
  const tablaPl = `kdc2${dia(Pl.c68).slice(2, 4)}${dia(Pl.c68).slice(5, 7)}`;
  const polPl = await P(`SELECT * FROM kepler_ods.${tablaPl} WHERE sucursal = $1 AND c8 = 'D' AND btrim(c15) = 'X' AND btrim(c16) = 'D'
                          AND c17 = 55 AND btrim(c19) = $2`, [SUC, PLANTILLA]);
  if (tablaPl === tabla && polPl.some((p) => Number(p.c1) >= POL)) throw noSirve(`la póliza de la plantilla es posterior a la del testigo: cambiaría el MAX`);

  // ── La base local, nueva ─────────────────────────────────────────────────────────────────────────────────────────
  const tablas = ['kdm1', 'kdm5', 'kdxe', 'kdxf', 'kdxd', 'kdxg', 'kdc126', 'sqliov', tabla, ...(tablaPl !== tabla ? [tablaPl] : [])];
  const { loc, L, cargar, columnas, CLAVE } = await baseNueva(P, tablas);
  try {
    // ── El estado ANTES de la captura ───────────────────────────────────────────────────────────────────────────────
    await cargar('kdm1', [Pl]);
    const previos = await P(`SELECT * FROM kepler_ods.kdm1 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'X' AND c3 = 'D' AND c4 IN (25, 26, 55)
                              AND btrim(c10) = $2 AND NOT (c4 = 55 AND c5 = 1 AND c6 IN ($3, $4)) AND (c68 < $5 OR (c68 = $5 AND c69 < $6))`,
    [SUC, acr, folio, PLANTILLA, T.c68, T.c69]);
    await cargar('kdm1', previos);
    await cargar('kdxe', await P(`SELECT * FROM kepler_ods.kdxe WHERE sucursal = $1 AND btrim(c1) = $1 AND c3 = 'D' AND c4 = 55 AND c5 = 1 AND c6 = $2`, [SUC, PLANTILLA]));
    // Cada factura con el saldo que tenía: el de hoy + lo que esta nota le aplicó (lo posterior queda igual en las dos).
    for (const f of facturasReal) await cargar('kdxe', [f.fila], (x) => ({ c20: Math.round((Number(x.c20) + f.aplicado) * 100) / 100 }));
    const kdxd = await P(`SELECT * FROM kepler_ods.kdxd WHERE sucursal = $1 AND btrim(c2) = $2`, [SUC, acr]);
    const nKdxd = await cargar('kdxd', kdxd);
    // El RFC: en R1 sale del XML del SAT. Si la persona lo dejó vacío en Kepler, el del catálogo (o el del último documento).
    const ultimo = [...previos].sort((a, b) => String(b.c9).localeCompare(String(a.c9)) || t(b.c6).localeCompare(t(a.c6)))[0];
    const rfc = t(T.c22) || t(kdxd[0]?.c10) || t(ultimo?.c22) || 'XAXX010101000';
    await cargar(tablaPl, polPl);
    await cargar(tabla, await P(`SELECT * FROM kepler_ods.${tabla} WHERE sucursal = $1 AND c8 = 'D' AND c1 = $2`, [SUC, POL - 1]));
    // kdc126 sin lo que sumó la póliza de la nota (cuenta y mayor, los dos juegos de columnas del mes).
    const kc = K.columnasKdc126(Number(capturada.slice(5, 7)));
    const resta = Object.fromEntries(CUENTAS_NOTA.map((c) => [c, { cargo: 0, abono: 0 }]));
    for (const p of polReal) for (const cta of K.filasKdc126(t(p.c3))) {
      resta[cta] = resta[cta] || { cargo: 0, abono: 0 };
      resta[cta][t(p.c4) === 'C' ? 'cargo' : 'abono'] += Number(p.c5);
    }
    const kdc126 = await P(`SELECT * FROM kepler_ods.kdc126 WHERE sucursal = $1 AND btrim(c1) = ANY($2::text[]) ORDER BY btrim(c1)`, [SUC, Object.keys(resta)]);
    await cargar('kdc126', kdc126, (f) => {
      const r = resta[t(f.c1)];
      const o = {};
      for (const c of kc.cargo) o[c] = Math.round((Number(f[c]) - r.cargo) * 100) / 100;
      for (const c of kc.abono) o[c] = Math.round((Number(f[c]) - r.abono) * 100) / 100;
      return o;
    });
    // kdxg sin el abono de la nota (en el mes de su FECHA) y con c4/c6 un día antes de ella.
    const colX = K.columnaAbonoKdxg(Number(fecha.slice(5, 7)));
    const kdxg = await P(`SELECT * FROM kepler_ods.kdxg WHERE sucursal = $1 AND btrim(c1) = 'PESOS' AND btrim(c2) = $1 AND btrim(c3) = $2`, [SUC, acr]);
    const antesX = diaAntes(fecha);
    await cargar('kdxg', kdxg, (f) => ({
      [colX]: Math.round((Number(f[colX]) - Number(T.c16)) * 100) / 100,
      c4: dia(f.c4) >= fecha ? `${antesX} 00:00:00` : f.c4, c6: dia(f.c6) >= fecha ? `${antesX} 00:00:00` : f.c6,
    }));
    // El contador apuntando al folio de la nota: Kepler guarda el SIGUIENTE folio, sin ceros (hoy, 1605 con el último en 1604).
    await cargar('sqliov', await P(`SELECT * FROM kepler_ods.sqliov WHERE sucursal = $1 AND c1 = $2`, [SUC, CONTADOR]), () => ({ c4: String(Number(folio)) }));
    const nn = await notNull(loc, columnas, ['kdm1', 'kdm5', 'kdxe', 'kdxf', tabla]);
    console.log(`base ${BASE} en localhost: ${previos.length} documentos previos del acreedor, kdxd ${nKdxd}, kdc126 ${kdc126.length} cuentas, kdxg ${kdxg.length}, ${nn} columnas NOT NULL`);

    // ── Los permisos y el ensayo de md, con un kepler_push que SÓLO tiene los de eca11_nota_sat.sql ───────────────────
    const URL_PUSH = await conPermisos(loc, CLAVE);

    const entrega = (uuid, extra = {}) => ({
      sucursal: SUC, acreedor: acr, timbrado: fecha, capturadoEn: { fecha: capturada, hora }, concepto: t(T.c12), aprobadoPor: 'ensayo-local',
      nota: { uuid, rfcEmisor: rfc, serie: '', folio: t(T.c11), tipoRelacion: '01', vigente: true, moneda: 'MXN',
        total: Number(T.c16), iva: Number(T.c14), ieps: Number(T.c15) },
      facturas: fReal.map((f) => ({ tipo: Number(f.c7), subtipo: Number(f.c8), folio: t(f.c9), aplicado: Number(f.c10) })),
      facturaOriginal: null, ...extra,
    });

    const PAQUETE = path.join(TMP, 'ensayo-nota.cjs');
    execFileSync(process.execPath, [path.join(REPO, 'ops/prod/ensayo-nota-kepler/empaquetar.js'), PAQUETE], { stdio: 'inherit' });
    const e0 = entrega(uuidDe(n * 10 + 9));
    const jsonMd = JSON.stringify({ sucursal: SUC, plantilla: PLANTILLA, serie: '1', acreedor: acr, timbrado: fecha, concepto: e0.concepto, nota: e0.nota, facturas: e0.facturas });
    const correrPaquete = () => spawnSync(process.execPath, [PAQUETE], { input: `${URL_PUSH}\n${jsonMd}\n`, encoding: 'utf8' });
    const fallasDe = (sal) => ((sal.match(/"fallas": \[([\s\S]*?)\]/) || [])[1] || sal.slice(-600)).replace(/\s+/g, ' ').trim();
    const e1 = correrPaquete();
    const sal1 = `${e1.stdout}${e1.stderr}`;
    ok(e1.status === 0 && /VERDE/.test(sal1) && /"fallas": \[\]/.test(sal1) && /"igual": true/.test(sal1),
      'el ensayo de md (el paquete) corre como kepler_push con SÓLO esos permisos: revisión sin fallas y control igual', sal1.slice(-1500));
    ok(/después del ensayo = 0/.test(sal1), 'el ensayo no deja nada escrito (control: 0 notas con su UUID)', sal1.slice(-300));
    const avisos = (sal1.match(/"avisos": \[([\s\S]*?)\]/) || [])[1];
    declara(`avisos del ensayo de md: ${avisos ? avisos.replace(/\s+/g, ' ').trim() || 'ninguno' : 'ninguno'}`);
    await loc.query('REVOKE INSERT ON md.kdxf FROM kepler_push');
    const e2 = correrPaquete();
    const sal2 = `${e2.stdout}${e2.stderr}`;
    ok(e2.status === 1 && /falta permiso: INSERT md\.kdxf/.test(sal2), 'PRUEBA NEGATIVA: sin el INSERT de kdxf, el ensayo de md sale en rojo y lo nombra', fallasDe(sal2));
    await loc.query(leerPermisos());

    // ── El escritor real, con COMMIT, como kepler_push ──────────────────────────────────────────────────────────────
    const env = { KEPLER_NOTA_ESCRITURA: 'encendida', [`KEPLER_PUSH_URL_${SUC}`]: URL_PUSH, [`KEPLER_NOTA_TEMPLATE_FOLIO_${SUC}`]: PLANTILLA };
    class Ensayo extends W.KeplerNotaSinkAdapter {
      constructor(e, antes) { super(); this.e = e; this.antes = antes; }
      get env() { return this.e; }
      async antesDelCandado(x) { if (this.antes) await this.antes(x); }
    }
    const w = new Ensayo(env);
    const uuid1 = uuidDe(n * 10 + 1);
    const r = await w.entregar(entrega(uuid1));
    ok(r.estado === 'escrito' && r.folio === folio && r.poliza === POL && r.tablaPoliza === tabla,
      `escribe X-D-55-1-${folio} con la póliza D ${POL} de ${tabla}, como Kepler`, r);

    const compara = (txt, mia, real, salvo = new Set()) => {
      if (!mia) return ok(false, `${txt}: la Suite no escribió la fila`);
      const dif = Object.keys(real).filter((k) => k !== 'sucursal' && !salvo.has(k) && norma(mia[k]) !== norma(real[k]))
        .map((k) => `${k}: Suite «${norma(mia[k])}» · Kepler «${norma(real[k])}»`);
      ok(dif.length === 0, txt, dif);
    };
    const [miaH] = await L(`SELECT * FROM md.kdm1 WHERE c1 = $1 AND c2 = 'X' AND c3 = 'D' AND c4 = 55 AND c5 = 1 AND c6 = $2`, [SUC, folio]);
    // Lo que la persona escribió a mano y la Suite no: las observaciones (c24–c26) y, si lo dejó vacío, el RFC (c22).
    const salvo = new Set(['c24', 'c67', ...(t(T.c22) ? [] : ['c22']), ...['c25', 'c26'].filter((c) => t(T[c]))]);
    compara(`la nota (kdm1) es la de Kepler, columna por columna (salvo ${[...salvo].join(', ')}, declaradas)`, miaH, T, salvo);
    ok(t(miaH?.c24) === `UUID ${uuid1}` && t(miaH?.c67) === 'SUITE' && !t(miaH?.c25) && !t(miaH?.c26) && t(miaH?.c22) === rfc,
      'c24 lleva «UUID <uuid>», c67 «SUITE», c25 y c26 vacíos y c22 el RFC', { c22: miaH?.c22, c24: miaH?.c24, c25: miaH?.c25, c26: miaH?.c26, c67: miaH?.c67 });
    declara(`lo que escribió la persona: c24 «${t(T.c24)}»${t(T.c25) ? ` · c25 «${t(T.c25)}»` : ''}${t(T.c26) ? ` · c26 «${t(T.c26)}»` : ''}${t(T.c22) ? '' : ' · c22 vacío (la Suite escribe el RFC)'}`);
    const [miaE] = await L(`SELECT * FROM md.kdxe WHERE c3 = 'D' AND c4 = 55 AND c6 = $1`, [folio]);
    compara('su renglón D de cuentas por pagar (kdxe) es el de Kepler', miaE, eReal);
    const miaF = await L(`SELECT * FROM md.kdxf WHERE c4 = 55 AND c6 = $1`, [folio]);
    ok(miaF.length === fReal.length, `las aplicaciones (kdxf): ${miaF.length} contra ${fReal.length}`);
    for (const x of fReal) compara(`aplicación a ${norma(x.c7)}-${norma(x.c8)}-${t(x.c9)} igual a la de Kepler`, miaF.find((y) => t(y.c9) === t(x.c9) && norma(y.c7) === norma(x.c7)), x);
    const miaM5 = await L(`SELECT * FROM md.kdm5 WHERE c4 = 55 AND c6 = $1 ORDER BY c7`, [folio]);
    ok(miaM5.length === m5Real.length, `los renglones (kdm5): ${miaM5.length} contra ${m5Real.length}`);
    m5Real.forEach((x, i) => compara(`renglón ${norma(x.c7)} (kdm5) igual al de Kepler`, miaM5[i], x));
    const miaP = await L(`SELECT * FROM md.${tabla} WHERE c8 = 'D' AND c1 = $1 ORDER BY c10`, [POL]);
    ok(miaP.length === polReal.length, `la póliza D ${POL}: ${miaP.length} renglones contra ${polReal.length}`);
    polReal.forEach((x, i) => compara(`renglón ${norma(x.c10)} de la póliza (${t(x.c3)} ${t(x.c4)}) igual al de Kepler`, miaP[i], x));
    const miaC = await L(`SELECT * FROM md.kdc126 ORDER BY btrim(c1)`);
    for (const x of kdc126) compara(`kdc126 ${t(x.c1)} quedó como lo dejó Kepler`, miaC.find((y) => t(y.c1) === t(x.c1)), x);
    const miaX = await L(`SELECT * FROM md.kdxg`);
    if (kdxg.length) {
      compara(`kdxg del acreedor quedó como lo dejó Kepler (abono en ${colX}; c4/c6 aparte)`, miaX[0], kdxg[0], new Set(['c4', 'c6']));
      for (const c of ['c4', 'c6']) {
        ok(dia(miaX[0]?.[c]) === fecha, `kdxg.${c} sube a la fecha de la nota (${fecha})`, miaX[0]?.[c]);
        if (dia(kdxg[0][c]) !== fecha) declara(`kdxg.${c} en Kepler hoy es ${dia(kdxg[0][c])}: la movió un documento posterior a la nota`);
      }
    } else {
      ok(miaX.length === 1, 'kdxg: el acumulado del acreedor NACE con la nota (Kepler tampoco tenía fila)', miaX);
    }
    for (const f of facturasReal) {
      const [mia] = await L(`SELECT * FROM md.kdxe WHERE c3 = 'A' AND c4 = $1 AND c5 = $2 AND c6 = $3`, [f.fila.c4, f.fila.c5, f.fila.c6]);
      compara(`la factura ${norma(f.fila.c4)}-${norma(f.fila.c5)}-${t(f.fila.c6)} bajó su saldo como en Kepler`, mia, f.fila);
    }
    const [cont] = await L(`SELECT btrim(c4) c4 FROM md.sqliov WHERE c1 = $1`, [CONTADOR]);
    ok(cont?.c4 === String(Number(folio) + 1), `el contador ${CONTADOR} queda en ${Number(folio) + 1}, como en Kepler después de la nota`, cont);

    // ── Pruebas negativas ───────────────────────────────────────────────────────────────────────────────────────────
    const cuenta = async () => Number((await L(`SELECT count(*)::int n FROM md.kdm1 WHERE c2 = 'X' AND c3 = 'D' AND c4 = 55`))[0].n);
    const antes = await cuenta();
    const r2 = await w.entregar(entrega(uuid1));
    ok(r2.estado === 'ya_estaba' && r2.folio === folio && (await cuenta()) === antes, 'repetir la misma nota no escribe otra: la encuentra por su UUID', r2);
    const r3 = await new Ensayo({ ...env, KEPLER_NOTA_ESCRITURA: 'apagada' }).entregar(entrega(uuidDe(n * 10 + 3)));
    ok(r3.estado === 'apagado' && (await cuenta()) === antes, 'con el interruptor apagado no escribe', r3);
    const sinPlantilla = { ...env };
    delete sinPlantilla[`KEPLER_NOTA_TEMPLATE_FOLIO_${SUC}`];
    const r4 = await new Ensayo(sinPlantilla).entregar(entrega(uuidDe(n * 10 + 4)));
    ok(r4.estado === 'apagado' && /KEPLER_NOTA_TEMPLATE_FOLIO_00/.test(r4.motivo) && (await cuenta()) === antes, 'sin nota plantilla elegida no escribe', r4);
    // Sobreaplicar (D6): a la primera factura, un centavo más de lo que debe hoy.
    const f0 = facturasReal[0].fila;
    const [s0] = await L(`SELECT c20::float8 s FROM md.kdxe WHERE c3 = 'A' AND c4 = $1 AND c5 = $2 AND c6 = $3`, [f0.c4, f0.c5, f0.c6]);
    const mas = Math.round((Number(s0.s) + 0.01) * 100) / 100;
    const sobre = entrega(uuidDe(n * 10 + 5));
    sobre.nota = { ...sobre.nota, total: mas, iva: 0, ieps: 0 };
    sobre.facturas = [{ ...sobre.facturas[0], aplicado: mas }];
    const r5 = await w.entregar(sobre);
    ok(r5.estado === 'rechazado' && /D6/.test(r5.motivo) && (await cuenta()) === antes, 'aplicarle a una factura más de lo que debe no escribe (D6)', r5);
    // Una nota chica válida, para lo que sigue: la factura con saldo de sobra en la copia.
    await loc.query(`UPDATE md.kdxe SET c20 = c20 + 1000 WHERE c3 = 'A' AND c4 = $1 AND c5 = $2 AND c6 = $3`, [f0.c4, f0.c5, f0.c6]);
    const chica = (u) => {
      const x = entrega(u);
      x.nota = { ...x.nota, folio: `ENSAYO${n}`, total: 10, iva: 0, ieps: 0 };
      x.facturas = [{ ...x.facturas[0], aplicado: 10 }];
      return x;
    };
    // Una cuenta sin su fila en kdc126: la Suite no la crea.
    const [f513] = await L(`SELECT * FROM md.kdc126 WHERE btrim(c1) = '513'`);
    await loc.query(`DELETE FROM md.kdc126 WHERE btrim(c1) = '513'`);
    const r6 = await w.entregar(chica(uuidDe(n * 10 + 6)));
    ok(r6.estado === 'rechazado' && /513/.test(r6.motivo) && (await cuenta()) === antes, 'sin la fila de la cuenta 513 en kdc126 no escribe (Kepler la crearía; la Suite no)', r6);
    const ks = Object.keys(f513);
    await loc.query(`INSERT INTO md.kdc126 (${ks.join(', ')}) VALUES (${ks.map((_, i) => `$${i + 1}`).join(', ')})`, ks.map((k) => f513[k]));
    // «Otra» nota con el mismo UUID entra justo antes del candado (otra sesión, ya confirmada): se ve con el candado tomado.
    const uuid7 = uuidDe(n * 10 + 7);
    const carrera = new Ensayo(env, async () => {
      const otra = new Client({ connectionString: urlLocal(BASE) });
      await otra.connect();
      await otra.query(`CREATE TEMP TABLE _otra AS SELECT * FROM md.kdm1 WHERE c2 = 'X' AND c3 = 'D' AND c4 = 55 AND c5 = 1 AND c6 = $1`, [PLANTILLA]);
      await otra.query(`UPDATE _otra SET c6 = '0000001', c24 = $1`, [`UUID ${uuid7}`]);
      await otra.query('INSERT INTO md.kdm1 SELECT * FROM _otra');
      await otra.end();
    });
    const r7 = await carrera.entregar(chica(uuid7));
    ok(r7.estado === 'ya_estaba' && r7.folio === '0000001' && (await cuenta()) === antes + 1, 'si otra nota con el mismo UUID entra justo antes del candado, no escribe otra', r7);
    await carrera.onModuleDestroy();
    // Una segunda nota de la Suite numera detrás de la primera: folio + 1, póliza + 1, contador + 1.
    const r8 = await w.entregar(chica(uuidDe(n * 10 + 8)));
    const folio2 = String(Number(folio) + 1).padStart(7, '0');
    ok(r8.estado === 'escrito' && r8.folio === folio2 && r8.poliza === POL + 1, `una segunda nota de la Suite toma el folio ${folio2} y la póliza ${POL + 1}`, r8);
    const [cont2] = await L(`SELECT btrim(c4) c4 FROM md.sqliov WHERE c1 = $1`, [CONTADOR]);
    ok(cont2?.c4 === String(Number(folio) + 2), `y el contador queda en ${Number(folio) + 2}`, cont2);
    await w.onModuleDestroy();
    try { fs.unlinkSync(PAQUETE); } catch { /* ya no está */ }
  } finally {
    await loc.end();
  }
}

async function main() {
  if (!process.env.LOCAL_PG_URL) throw new Error('Falta LOCAL_PG_URL (el Postgres de Docker en localhost)');
  urlLocal('postgres');
  const prod = new Client({ connectionString: urlDeProd() || process.env.DATABASE_URL_NEW, application_name: 'eca11-ensayo-local', statement_timeout: 300000 });
  await prod.connect();
  try {
    console.log(`prod: ${prod.host} (sólo lectura)`);
    const id = (await prod.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id;
    if (id !== PROD_CLUSTER_ID) throw new Error(`el clúster ${id} NO es prod`);
    await prod.query('BEGIN TRANSACTION READ ONLY');
    const P = async (sql, p = []) => (await prod.query(sql, p)).rows;
    if (ENTRADA) {
      await ensayoDeEntrada(P, ENTRADA);
      console.log(`\n${rojo ? 'La entrada NO está lista para md.' : 'La entrada está lista para md.'}`);
    }
    let n = 0, ensayadas = 0;
    for (const folio of ENTRADA ? [] : NOTAS) {
      try {
        await caso(P, folio, ++n);
        ensayadas++;
      } catch (e) {
        if (!e.noSirve) { rojo = true; console.log(`FALLA X-D-55-1-${folio}: ${e.message}`); continue; }
        declara(`X-D-55-1-${folio} no sirve de testigo: ${e.message}`);
      }
    }
    if (!ENTRADA && !ensayadas) { rojo = true; console.log('FALLA ninguna nota sirvió de testigo'); }
    if (!ENTRADA) console.log(`\n${ensayadas} de ${NOTAS.length} notas ensayadas. ${rojo ? 'Hay diferencias con lo que escribió Kepler.' : 'Todo igual a lo que escribió Kepler.'}`);
  } finally {
    await prod.query('ROLLBACK').catch(() => undefined);
    await prod.end();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  process.exit(rojo ? 2 : 0);
}

main().catch((e) => { console.error('ERROR', e.message); fs.rmSync(TMP, { recursive: true, force: true }); process.exit(1); });
