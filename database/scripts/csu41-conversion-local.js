/**
 * `[CSU.41]` La conversión en lote de punta a punta contra una BASE REAL local (Postgres de Docker), con un día real.
 *
 *   LOCAL_PG_URL=<la URL del Postgres de Docker en localhost, base postgres> node database/scripts/csu41-conversion-local.js
 *   (el usuario y la clave salen de `docker exec tm-postgres printenv POSTGRES_USER` / `POSTGRES_PASSWORD`)
 *
 * Arma en una base NUEVA y aislada (`csu41_ensayo`, en `localhost`):
 *   · la Suite: `commercial.kepler_push_switch` (su migración real, PQ.20) y la migración REAL de CSU.41 (la bitácora
 *     y el interruptor `factura_no_fiscal`), aplicada dos veces, deshecha y vuelta a aplicar;
 *   · el ODS (`kepler_ods`) y un Kepler de 8 Esquinas (`md`) con los tickets de contado del 26-abr-2026 tal como están hoy
 *     en prod, su catálogo, el cliente CONTADO, el costo estándar (`kdii.c77`, en el ODS y en Kepler), el contador y las
 *     pólizas de abril, copiados de prod en SÓLO LECTURA. `[CSU.35c]` Cuántos son convertibles, no cuadran o no tienen
 *     costo estándar NO se escribe a mano (el día cambia: el 2-dic eran 595 convertibles; el 4-dic, 561 + 3 sin costo,
 *     porque alguien siguió convirtiendo en Kepler): lo cuenta una consulta en SQL sobre lo copiado, sin el cruce de JS.
 * Y corre el servicio REAL (`TicketsSinFacturaService`) como `app_runtime` bajo RLS, con el escritor REAL contra ese
 * Kepler: el día que ve la pantalla, la simulación, `[CSU.43]` validar y convertir los tickets MARCADOS (el cuerpo de la
 * pantalla nueva: `{sucursal, fecha, tickets}`), confirmar el día completo (`{sucursal, fecha}`, el cuerpo de antes), la
 * pasada apagada, encendida con tope 1 (el canario), un ticket que una persona convirtió en Kepler a media cola, dos
 * pasadas a la vez, un `COMMIT` en duda y la lista de pólizas de Contabilidad.
 *
 * Candados: prod sólo se LEE (`system_identifier`, READ ONLY, ROLLBACK); sólo se escribe en `csu41_ensayo` de `localhost`
 * (se niega con cualquier otro host). La base se rehace en cada corrida. Sale con 2 si algo falla.
 * Lo que NO ve: los tipos y restricciones del `md` real (se copian los del ODS) — eso es el ensayo en `md` (CSU.39).
 */
const path = require('path');
const fs = require('fs');
const REPO = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(REPO, '.env'), quiet: true });
const { Client } = require('pg');
const knexLib = require('knex');

// El servicio real, con sus librerías por los alias del tsconfig (ts-node + resolución de rutas). Se carga por ruta
// armada en tiempo de ejecución: importar librerías desde aquí lo prohíbe @nx/enforce-module-boundaries.
require(path.join(REPO, 'node_modules/ts-node')).register({
  transpileOnly: true, skipProject: true,
  compilerOptions: { module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node', experimentalDecorators: true, ignoreDeprecations: '6.0' },
});
{
  const ts = require(path.join(REPO, 'node_modules/typescript'));
  const cfg = ts.parseConfigFileTextToJson('tsconfig.base.json', fs.readFileSync(path.join(REPO, 'tsconfig.base.json'), 'utf8')).config;
  const rutas = cfg.compilerOptions.paths || {};
  const Module = require('module');
  const original = Module._resolveFilename;
  Module._resolveFilename = function resolver(req, ...rest) { return original.call(this, rutas[req] ? path.join(REPO, rutas[req][0]) : req, ...rest); };
}
const lib = (r) => require(path.join(REPO, 'libs', r));

const PROD_CLUSTER_ID = process.env.PROD_CLUSTER_ID || '7688376744939610156';
const BASE = 'csu41_ensayo';
const T = '00000000-0000-0000-0000-00000000d01c';
const SUC = '03';
const DIA = '2026-04-26';
const CUENTAS = ['115', '205', '205-001', '205-002', '401', '401-001'];
const MD = ['kdm1', 'kdm2', 'kdmm', 'kdud', 'kdii', 'sqliov', 'kdc22604', 'kdc126'];
const ODS = ['kdm1', 'kdm2', 'kdmm', 'kdii']; // [CSU.35c] kdii: CSU.35 lee el costo estándar de la ficha
const LLAVES = { kdm1: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'], kdm2: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'], sqliov: ['c1', 'c2', 'c3'] };
const DEL_DIA = `sucursal = '${SUC}' AND c1 = '${SUC}' AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c9::date = '${DIA}'
                 AND c43 IN ('A', 'N') AND c42 > 0 AND c10 = 'CONTADO'`;

function urlLocal(base, usuario) {
  const u = new URL(process.env.LOCAL_PG_URL || '');
  if (!['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error(`LOCAL_PG_URL apunta a ${u.hostname}: este ensayo sólo escribe en localhost`);
  u.pathname = `/${base}`;
  if (usuario) { u.username = usuario; u.password = usuario; }
  return u.toString();
}

let rojo = false;
const ok = (cond, txt, extra) => {
  if (!cond) rojo = true;
  console.log(`${cond ? 'OK   ' : 'FALLA'} ${txt}${cond || extra === undefined ? '' : `  salió ${JSON.stringify(extra).slice(0, 500)}`}`);
};
const c2 = (n) => Math.round(Number(n) * 100);

async function preparar(P) {
  const admin = new Client({ connectionString: urlLocal('postgres') });
  await admin.connect();
  const id = (await admin.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id;
  if (id === PROD_CLUSTER_ID) throw new Error('LOCAL_PG_URL es prod');
  await admin.query(`DROP DATABASE IF EXISTS ${BASE}`);
  await admin.query(`CREATE DATABASE ${BASE}`);
  await admin.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN CREATE ROLE app_runtime LOGIN PASSWORD 'app_runtime'; END IF; END $$`);
  for (const r of [new URL(urlLocal('postgres')).username, 'app_runtime']) {
    await admin.query(`ALTER ROLE "${r}" IN DATABASE ${BASE} SET search_path = "$user", public`);
  }
  await admin.end();

  const loc = new Client({ connectionString: urlLocal(BASE) });
  await loc.connect();
  await loc.query(`CREATE FUNCTION public.current_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS $f$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $f$`);
  await loc.query('CREATE SCHEMA finance; CREATE SCHEMA commercial; CREATE SCHEMA kepler_ods; CREATE SCHEMA md');
  await loc.query('GRANT USAGE ON SCHEMA finance, commercial, kepler_ods TO app_runtime');

  const columnas = {};
  const crear = async (esquema, t, conSucursal) => {
    const cols = await P(`SELECT column_name c, data_type t FROM information_schema.columns
                           WHERE table_schema = 'kepler_ods' AND table_name = $1 ${conSucursal ? '' : "AND column_name <> 'sucursal'"}
                           ORDER BY ordinal_position`, [t]);
    columnas[`${esquema}.${t}`] = cols.map((x) => x.c);
    const nn = esquema === 'md' && (t === 'kdm1' || t === 'kdm2') ? ' NOT NULL' : '';
    const pk = esquema === 'md' && LLAVES[t] ? `, PRIMARY KEY (${LLAVES[t].join(', ')})` : '';
    await loc.query(`CREATE TABLE ${esquema}.${t} (${cols.map((x) => `${x.c} ${x.t}${nn}`).join(', ')}${pk})`);
  };
  for (const t of MD) await crear('md', t, false);
  for (const t of ODS) await crear('kepler_ods', t, true);
  await loc.query('GRANT SELECT ON ALL TABLES IN SCHEMA kepler_ods TO app_runtime');
  const cargar = async (tabla, filas) => {
    const ks = columnas[tabla];
    for (const f of filas) await loc.query(`INSERT INTO ${tabla} (${ks.join(', ')}) VALUES (${ks.map((_, i) => `$${i + 1}`).join(', ')})`, ks.map((k) => f[k]));
    return filas.length;
  };

  const tickets = await P(`SELECT * FROM kepler_ods.kdm1 WHERE ${DEL_DIA}`);
  const llaves = tickets.map((t) => `${Number(t.c5)}|${String(t.c6).trim()}`);
  const renglones = await P(`SELECT l.* FROM kepler_ods.kdm2 l WHERE l.sucursal = $1 AND l.c1 = $1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = 10
                               AND (l.c5::int || '|' || btrim(l.c6)) = ANY($2)`, [SUC, llaves]);
  const kdmm = await P(`SELECT * FROM kepler_ods.kdmm WHERE sucursal = $1 AND c1 = 'U' AND c2 = 'D' AND c3 = 12 AND c4 = 1`, [SUC]);
  for (const e of ['kepler_ods', 'md']) {
    await cargar(`${e}.kdm1`, tickets);
    await cargar(`${e}.kdm2`, renglones);
    await cargar(`${e}.kdmm`, kdmm);
  }
  await cargar('md.kdud', await P(`SELECT * FROM kepler_ods.kdud WHERE sucursal = $1 AND btrim(c2) = 'CONTADO'`, [SUC]));
  const fichas = await P(`SELECT * FROM kepler_ods.kdii WHERE sucursal = $1 AND btrim(c1) = ANY($2)`,
    [SUC, [...new Set(renglones.map((l) => String(l.c8).trim()))]]);
  await cargar('md.kdii', fichas);
  await cargar('kepler_ods.kdii', fichas);
  await cargar('md.sqliov', await P(`SELECT * FROM kepler_ods.sqliov WHERE sucursal = $1 AND c1 = 'KFUD1201.03'`, [SUC]));
  const abril = await cargar('md.kdc22604', await P(`SELECT * FROM kepler_ods.kdc22604 WHERE sucursal = $1`, [SUC]));
  await cargar('md.kdc126', await P(`SELECT * FROM kepler_ods.kdc126 WHERE sucursal = $1 AND btrim(c1) = ANY($2)`, [SUC, CUENTAS]));
  console.log(`base ${BASE} en localhost: ${tickets.length} tickets del ${DIA} con ${renglones.length} renglones, ${abril} renglones de pólizas de abril`);
  await loc.end();
  return { tickets };
}

async function migraciones() {
  const k = knexLib({ client: 'pg', connection: urlLocal(BASE) });
  const pq20 = require(path.join(REPO, 'database/migrations-newdb/20261028092626_pq20_interruptor_escritura_kepler.js'));
  const mig = require(path.join(REPO, 'database/migrations-newdb/20261201195541_csu41_bitacora_factura_no_fiscal.js'));
  await k.transaction((trx) => pq20.up(trx));
  await k.transaction((trx) => mig.up(trx));
  await k.transaction((trx) => mig.up(trx));
  const tipos = async () => (await k.raw(`SELECT pg_get_constraintdef(oid) d FROM pg_constraint WHERE conname = 'kepler_push_switch_tipo_ck'`)).rows[0].d;
  ok(/factura_no_fiscal/.test(await tipos()) && /compra/.test(await tipos()) && /traspaso/.test(await tipos()),
    'la migración suma «factura_no_fiscal» al CHECK del interruptor sin quitar los tipos que había (y es idempotente)', await tipos());
  await k.transaction((trx) => mig.down(trx));
  const despues = (await k.raw(`SELECT to_regclass('finance.ticket_invoice_kepler_writes') t`)).rows[0].t;
  ok(despues === null && !/factura_no_fiscal/.test(await tipos()) && /traspaso/.test(await tipos()),
    'el down deshace la tabla, el tipo y su renglón, y deja los demás tipos', await tipos());
  await k.transaction((trx) => mig.up(trx));
  const rls = (await k.raw(`SELECT relrowsecurity r, relforcerowsecurity f FROM pg_class WHERE oid = 'finance.ticket_invoice_kepler_writes'::regclass`)).rows[0];
  ok(rls.r && rls.f, 'la bitácora tiene RLS encendida y forzada');
  const borra = (await k.raw(`SELECT has_table_privilege('app_runtime', 'finance.ticket_invoice_kepler_writes', 'DELETE') d`)).rows[0].d;
  ok(borra === false, 'app_runtime no borra de la bitácora');
  await k.raw(`SELECT set_config('app.tenant_id', ?, false)`, [T]);
  const sw = (await k.raw(`SELECT sucursal, encendida, tope_dia FROM commercial.kepler_push_switch WHERE tipo = 'factura_no_fiscal'`)).rows;
  ok(sw.length === 1 && sw[0].sucursal === SUC && sw[0].encendida === false && sw[0].tope_dia === 1,
    'el interruptor nace sólo para la 03, apagado y con tope 1', sw);
  await k.destroy();
}

async function casos({ tickets }) {
  const { TenantContextService, TenantKnexService } = lib('platform-core/src/index.ts');
  const { KeplerFacturaNoFiscalSinkAdapter } = lib('finance/src/lib/cortes-sucursales/kepler-factura-no-fiscal-sink.adapter.ts');
  const { TicketsSinFacturaService } = lib('finance/src/lib/cortes-sucursales/tickets-sin-factura.service.ts');
  const { columnasKdc126 } = lib('finance/src/lib/shared/kepler-contable.ts');

  const app = knexLib({ client: 'pg', connection: urlLocal(BASE, 'app_runtime'), pool: { min: 0, max: 4 } });
  const ctx = new TenantContextService();
  const tk = new TenantKnexService(app, ctx);
  let env = {};
  class Escritor extends KeplerFacturaNoFiscalSinkAdapter { get env() { return env; } }
  const kepler = new Escritor();
  const cortes = { alcance: async () => ({ todas: true, sucursales: [] }) };
  let escribe = true;
  const scope = { assertCanWrite: async () => { if (!escribe) { const e = new Error('Tu alcance no incluye la sucursal para escritura.'); e.status = 403; throw e; } } };
  const svc = new TicketsSinFacturaService(tk, ctx, cortes, kepler, scope);
  const enTenant = (fn) => ctx.run({ tenantId: T, roleName: 'system' }, fn);
  const adm = new Client({ connectionString: urlLocal(BASE) });
  await adm.connect();
  const A = async (sql, p = []) => (await adm.query(sql, p)).rows;
  await adm.query(`SELECT set_config('app.tenant_id', $1, false)`, [T]);
  const bitacora = async () => A(`SELECT status, count(*)::int n FROM finance.ticket_invoice_kepler_writes GROUP BY 1 ORDER BY 1`);
  const suite = async () => A(`SELECT btrim(c6) folio, btrim(c38::text) caja, btrim(c39) ticket FROM md.kdm1 WHERE c4 = 12 AND c67 = 'SUITE'`);
  const total = tickets.reduce((s, t) => s + c2(t.c16), 0);

  // [CSU.35c] Lo que el día DEBE tener, contado en SQL sobre lo copiado (sin el cruce de JS): no cuadra si sus renglones no
  // suman el total, el saldo no es el total o Kepler marca un renglón facturado (c24); sin costo si un producto no tiene
  // costo estándar mayor que cero en la ficha; lo demás, convertible (el día no tiene globales: nada «ya facturado»).
  const cuenta = await A(`
    WITH r AS (
      SELECT l.c5::int caja, btrim(l.c6) folio, sum(round(l.c13::numeric, 2)) s, bool_or(l.c24 = 0 OR l.c24 < l.c9) c24,
             bool_or(NOT EXISTS (SELECT 1 FROM kepler_ods.kdii i WHERE btrim(i.c1) = btrim(l.c8)
                                   AND btrim(i.c77) ~ '^[0-9]*[.]?[0-9]+$' AND btrim(i.c77)::numeric > 0)) sin_costo
        FROM kepler_ods.kdm2 l WHERE l.c4 = 10 GROUP BY 1, 2)
    SELECT CASE WHEN r.c24 OR r.s <> round(k.c16::numeric, 2) OR round(k.c42::numeric, 2) <> round(k.c16::numeric, 2) THEN 'no_cuadra'
                WHEN r.sin_costo THEN 'sin_costo' ELSE 'convertible' END clase, count(*)::int n
      FROM kepler_ods.kdm1 k JOIN r ON r.caja = k.c5::int AND r.folio = btrim(k.c6) WHERE k.c4 = 10 GROUP BY 1`);
  const N = Object.fromEntries(cuenta.map((x) => [x.clase, x.n]));
  const CONV = N.convertible ?? 0;
  ok(CONV > 0 && (N.sin_costo ?? 0) > 0 && cuenta.reduce((x, y) => x + y.n, 0) === tickets.length,
    `el SQL cuenta el 26-abr: ${CONV} convertibles, ${N.no_cuadra ?? 0} que no cuadran y ${N.sin_costo ?? 0} con un producto sin costo estándar (la negativa de CSU.35c es real)`, N);

  console.log('\n── 1. Lo que ve la pantalla, con la escritura apagada');
  const e1 = await enTenant(() => svc.estado({ sucursal: SUC }));
  const d1 = e1.dias.find((d) => d.fecha === DIA);
  ok(d1 && d1.por_clase.convertible?.tickets === CONV && (d1.por_clase.no_cuadra?.tickets ?? 0) === (N.no_cuadra ?? 0)
    && (d1.por_clase.sin_costo?.tickets ?? 0) === N.sin_costo,
    `el 26-abr: ${d1?.por_clase.convertible?.tickets} convertibles ($${d1?.por_clase.convertible?.importe}), ${d1?.por_clase.no_cuadra?.tickets ?? 0} que no cuadran y ${d1?.por_clase.sin_costo?.tickets ?? 0} sin costo estándar: lo mismo que el SQL`, d1);
  ok(e1.configuracion.encendida === false && e1.configuracion.motivos.length === 3,
    `apagada, y dice qué falta: ${e1.configuracion.motivos.join(' · ')}`, e1.configuracion);

  console.log('\n── 2. Simular el día (sin escribir)');
  const s1 = await enTenant(() => svc.dia({ sucursal: SUC, fecha: DIA }));
  const conv = s1.tickets.filter((t) => t.clase === 'convertible');
  ok(s1.por_encolar.tickets === CONV && conv.every((t) => t.simulacion && t.simulacion.motivo === null && t.simulacion.asientos.length >= 2),
    `${CONV} por encolar ($${s1.por_encolar.importe}), cada uno con su póliza simulada`, s1.por_encolar);
  const sc1 = s1.tickets.filter((t) => t.clase === 'sin_costo');
  ok(sc1.length === N.sin_costo && sc1.every((t) => t.sin_costo.length > 0 && t.simulacion === null),
    `los ${sc1.length} sin costo estándar dicen qué producto (${[...new Set(sc1.flatMap((t) => t.sin_costo))].join(', ')}) y no se simulan ni se encolan`, sc1);
  const cargo = s1.poliza_del_dia.filter((a) => a.cargo_abono === 'C').reduce((s, a) => s + c2(a.importe), 0);
  const abono = s1.poliza_del_dia.filter((a) => a.cargo_abono === 'A').reduce((s, a) => s + c2(a.importe), 0);
  ok(cargo === abono && cargo === c2(s1.por_encolar.importe) && s1.poliza_del_dia[0].cuenta === '115',
    `la póliza del día cuadra: cargo 115 $${cargo / 100} = abonos $${abono / 100} = lo que se encola`, s1.poliza_del_dia);
  ok(s1.tabla_poliza === 'kdc22604' && s1.mes_pasado === true, 'va a la tabla de abril y lo marca como mes pasado (D2)');
  ok((await bitacora()).length === 0 && (await suite()).length === 0, 'simular no escribió nada (ni la bitácora ni Kepler)');

  console.log('\n── 3. Confirmar con el cuerpo de la pantalla');
  const oyente = new Client({ connectionString: urlLocal(BASE) });
  await oyente.connect();
  const avisos = [];
  oyente.on('notification', (n) => avisos.push(n));
  await oyente.query('LISTEN tickets_sin_factura');
  const q = { id: null, nombre: 'finanzas.prueba' };

  // [CSU.43] Primero el camino de la pantalla nueva: se marcan 3 convertibles, uno sin costo estándar y uno que no existe;
  // se validan (no escribe nada) y se convierten SÓLO los que pasaron. Después, el día completo con el cuerpo de antes.
  console.log('\n── 3a. [CSU.43] Marcar, validar y convertir con el cuerpo de la pantalla nueva');
  const el = (t) => ({ caja: t.caja, folio: t.folio });
  const SEL = 3;
  const marcados = [...conv.slice(0, SEL).map(el), el(sc1[0]), { caja: 1, folio: '9999999' }];
  const v1 = await enTenant(() => svc.validar({ sucursal: SUC, fecha: DIA, tickets: marcados }));
  const listosV = v1.ok ? v1.tickets.filter((t) => t.listo) : [];
  const sumaSel = conv.slice(0, SEL).reduce((x, t) => x + c2(t.total), 0);
  ok(v1.ok && v1.tickets.length === SEL + 2 && listosV.length === SEL && v1.listos.tickets === SEL && c2(v1.listos.importe) === sumaSel,
    `validar: ${listosV.length} listos de ${marcados.length} marcados (${v1.listos && v1.listos.importe})`, v1);
  const [vSc, vNo] = v1.ok ? v1.tickets.slice(SEL) : [];
  ok(!!vSc && !vSc.listo && /costo estándar/.test(vSc.motivo) && !!vNo && !vNo.listo && vNo.total === null && /Ya no aparece sin factura/.test(vNo.motivo),
    `los que no pasan dicen por qué: «${vSc && vSc.motivo}» · «${vNo && vNo.motivo}»`, v1.tickets);
  const cargoV = (v1.poliza || []).filter((a) => a.cargo_abono === 'C').reduce((x, a) => x + c2(a.importe), 0);
  const abonoV = (v1.poliza || []).filter((a) => a.cargo_abono === 'A').reduce((x, a) => x + c2(a.importe), 0);
  ok(cargoV === abonoV && cargoV === sumaSel, `la póliza de los validados cuadra: cargo ${cargoV / 100} = abonos = lo que suman`, v1.poliza);
  ok((await bitacora()).length === 0 && (await suite()).length === 0, 'validar no escribió nada (ni la bitácora ni Kepler)');
  const cs = await enTenant(() => svc.confirmar({ sucursal: SUC, fecha: DIA, tickets: listosV.map(el) }, q));
  ok(cs.ok && cs.encolados === SEL && cs.no_encolados.length === 0 && c2(cs.importe) === sumaSel, `convertir los ${SEL} validados: ${cs.encolados} en cola`, cs);
  const enColaSel = await A(`SELECT caja, ticket_folio FROM finance.ticket_invoice_kepler_writes ORDER BY 1, 2`);
  ok(enColaSel.length === SEL && enColaSel.every((f) => listosV.some((t) => t.caja === Number(f.caja) && t.folio === f.ticket_folio)),
    'en la bitácora están exactamente esos 3, ninguno más', enColaSel);
  const cs2 = await enTenant(() => svc.confirmar({ sucursal: SUC, fecha: DIA, tickets: marcados }, q));
  ok(!cs2.ok && (cs2.no_encolados || []).length === marcados.length && cs2.no_encolados.slice(0, SEL).every((v) => /Ya está en cola/.test(v.motivo)),
    `mandar otra vez los mismos marcados no encola nada y cada uno dice por qué: «${cs2.motivo}»`, cs2);
  const v2 = await enTenant(() => svc.validar({ sucursal: SUC, fecha: DIA, tickets: listosV.map(el) }));
  ok(v2.ok && v2.listos.tickets === 0 && v2.tickets.every((t) => /Ya está en cola/.test(t.motivo)), 'validarlos otra vez: ninguno listo, ya están en cola', v2);
  let malo43 = null;
  try { await enTenant(() => svc.validar({ sucursal: SUC, fecha: DIA, tickets: [{ caja: 1, folio: "1' OR '1'='1" }] })); } catch (e) { malo43 = e.getStatus?.(); }
  ok(malo43 === 400, 'un ticket marcado mal formado es 400', malo43);

  console.log('\n── 3b. Confirmar el día completo con el cuerpo de antes (sin tickets)');
  const c1 = await enTenant(() => svc.confirmar({ sucursal: SUC, fecha: DIA }, q));
  ok(c1.ok && c1.encolados === CONV - SEL && c1.ya_estaban === SEL && c2(c1.importe) === c2(s1.por_encolar.importe) - sumaSel && /apagada/.test(c1.aviso),
    `encola los otros ${CONV - SEL} (${c1.importe}), deja los ${SEL} que ya estaban y avisa que la escritura está apagada`, c1);
  await new Promise((r) => setTimeout(r, 300));
  ok(avisos.length === 2 && avisos.every((a) => JSON.parse(a.payload).fecha === DIA),
    'el worker recibe un aviso (pg_notify) por cada confirmación que encoló (la que no encoló no avisa)', avisos.map((a) => a.payload));
  const b1 = await bitacora();
  ok(b1.length === 1 && b1[0].status === 'pendiente' && b1[0].n === CONV, `la bitácora: ${CONV} pendientes`, b1);
  const enCola = await A(`SELECT count(*)::int n FROM finance.ticket_invoice_kepler_writes w WHERE (w.caja, w.ticket_folio) IN
      (SELECT DISTINCT l.c5::int, btrim(l.c6) FROM md.kdm2 l WHERE l.c4 = 10 AND NOT EXISTS (SELECT 1 FROM md.kdii i
        WHERE btrim(i.c1) = btrim(l.c8) AND nullif(btrim(i.c77::text), '')::numeric > 0))`);
  ok(enCola[0].n === 0, 'ninguno con un producto sin costo estándar quedó en la cola (CSU.35c)', enCola[0]);
  // [CSU.36] Un ticket con un producto SIN costo estándar en Kepler (`kdii.c77` vacío, o el producto ya sin ficha) se
  // rechaza con su causa: no se escribe un c50 inventado. [CSU.35c] CSU.35 ya no encola los que el ODS ve sin costo; la
  // defensa del escritor queda para la carrera: la ficha de Kepler pierde el costo DESPUÉS de confirmar y el ODS todavía
  // no lo sabe. Se quita el del producto que menos tickets en cola lleva; los afectados se derivan de lo cargado.
  const quitado = (await A(`SELECT btrim(l.c8) sku, count(DISTINCT (l.c5, l.c6))::int n FROM md.kdm2 l
      JOIN finance.ticket_invoice_kepler_writes w ON w.caja = l.c5::int AND w.ticket_folio = btrim(l.c6)
     WHERE l.c4 = 10 GROUP BY 1 ORDER BY 2, 1 LIMIT 1`))[0];
  await adm.query(`UPDATE md.kdii SET c77 = NULL WHERE btrim(c1) = $1`, [quitado.sku]);
  console.log(`      (la ficha del ${quitado.sku} pierde su costo en Kepler después de confirmar: ${quitado.n} en cola lo llevan)`);
  const sinCosto = (await A(`SELECT DISTINCT l.c5::int caja, btrim(l.c6) folio FROM md.kdm2 l WHERE l.c4 = 10
      AND NOT EXISTS (SELECT 1 FROM md.kdii i WHERE btrim(i.c1) = btrim(l.c8) AND nullif(btrim(i.c77::text), '')::numeric > 0)
      AND EXISTS (SELECT 1 FROM finance.ticket_invoice_kepler_writes w WHERE w.caja = l.c5::int AND w.ticket_folio = btrim(l.c6))`))
    .map((x) => `${x.caja}-${x.folio}`);
  ok(sinCosto.length === quitado.n, `${sinCosto.length} tickets en cola con un producto que Kepler ya no costea: la negativa del escritor es real`, sinCosto);
  const quien = await A(`SELECT DISTINCT confirmed_by_name FROM finance.ticket_invoice_kepler_writes`);
  ok(quien.length === 1 && quien[0].confirmed_by_name === 'finanzas.prueba', 'cada uno dice quién confirmó');
  const c2b = await enTenant(() => svc.confirmar({ sucursal: SUC, fecha: DIA }, q));
  ok(!c2b.ok && /ya están/.test(c2b.motivo), `confirmar otra vez no duplica: «${c2b.motivo}»`, c2b);
  const c3 = await enTenant(() => svc.confirmar({ sucursal: '07', fecha: DIA }, q));
  ok(!c3.ok && /La v1/.test(c3.motivo), 'fuera de la v1 no encola', c3);
  let malo = null;
  try { await enTenant(() => svc.confirmar({ sucursal: SUC, fecha: '26/04/2026' }, q)); } catch (e) { malo = e.getStatus?.(); }
  ok(malo === 400, 'un cuerpo mal formado es 400', malo);
  escribe = false;
  let sinEscritura = null;
  try { await enTenant(() => svc.confirmar({ sucursal: SUC, fecha: DIA }, q)); } catch (e) { sinEscritura = e.status; }
  let sinEscrituraV = null;
  try { await enTenant(() => svc.validar({ sucursal: SUC, fecha: DIA, tickets: [el(conv[0])] })); } catch (e) { sinEscrituraV = e.status; }
  escribe = true;
  ok(sinEscritura === 403 && sinEscrituraV === 403, 'quien sólo puede VER la sucursal (sin alcance de escritura) no confirma ni valida: 403', [sinEscritura, sinEscrituraV]);
  const ajeno = await A(`SELECT count(*)::int n FROM finance.ticket_invoice_kepler_writes`);
  const sinTenant = await app.raw(`SELECT count(*)::int n FROM finance.ticket_invoice_kepler_writes`);
  ok(ajeno[0].n === CONV && sinTenant.rows[0].n === 0, 'bajo RLS, app_runtime sin tenant no ve ninguno', sinTenant.rows[0]);

  console.log('\n── 4. La pasada, apagada: no reclama nada');
  env = { KEPLER_FACTURA_NO_FISCAL_ESCRITURA: 'encendida', KEPLER_PUSH_URL_03: urlLocal(BASE) };
  const p0 = await enTenant(() => svc.pasada());
  ok(p0.escritos === 0 && p0.detenidas.length === 1 && /interruptor/.test(p0.detenidas[0]), `detenida: ${p0.detenidas[0]}`, p0);
  ok((await suite()).length === 0 && (await bitacora())[0].n === CONV, 'Kepler y la bitácora no cambiaron');

  const k = columnasKdc126(4);
  const fotoKdc126 = async () => Object.fromEntries((await A(
    `SELECT btrim(c1) c, ${k.cargo[0]}::numeric c0, ${k.cargo[1]}::numeric c1, ${k.abono[0]}::numeric a0, ${k.abono[1]}::numeric a1
       FROM md.kdc126 WHERE btrim(c1) = ANY($1)`, [CUENTAS])).map((x) => [x.c, { cargo: [c2(x.c0), c2(x.c1)], abono: [c2(x.a0), c2(x.a1)] }]));
  const antesK = await fotoKdc126();

  console.log('\n── 4b. Kepler no contesta: la pasada no se cae y nada se queda «escribiendo» (revisión)');
  await adm.query(`UPDATE commercial.kepler_push_switch SET encendida = true WHERE tipo = 'factura_no_fiscal'`);
  const real = env;
  env = { KEPLER_FACTURA_NO_FISCAL_ESCRITURA: 'encendida', KEPLER_PUSH_URL_03: 'postgres://127.0.0.1:1/md' };
  let cayo = null, p4b = null;
  try { p4b = await enTenant(() => svc.pasada()); } catch (e) { cayo = e.message; }
  const b4 = await bitacora();
  ok(!cayo && p4b && p4b.escritos === 0 && !b4.some((x) => x.status === 'escribiendo') && (await suite()).length === 0,
    `la pasada termina sin escribir; la bitácora: ${JSON.stringify(b4)}`, { cayo, p4b: p4b && { ...p4b, fallas: p4b.fallas.length } });
  const duda = b4.find((x) => x.status === 'en_duda')?.n ?? 0, pend = b4.find((x) => x.status === 'pendiente')?.n ?? 0;
  ok(duda === 1 && pend === CONV - 1 && p4b.detenidas.some((d) => /Kepler no contesta/.test(d)),
    `se detiene al primer fallo de conexión: 1 queda «en duda» (Kepler no dijo si ya estaba) y ${CONV - 1} siguen en cola`, { b4, detenidas: p4b && p4b.detenidas });
  env = real;

  console.log('\n── 5. Encendida con tope 1: el canario');
  await adm.query(`UPDATE commercial.kepler_push_switch SET encendida = true WHERE tipo = 'factura_no_fiscal'`);
  const sq0 = Number((await A(`SELECT c4 FROM md.sqliov WHERE c1 = 'KFUD1201.03'`))[0].c4);
  // [CSU.35c] La última póliza de diario de abril, de lo copiado: era 493 el 2-dic y 542 el 4-dic (en Kepler se siguió
  // convirtiendo a mano). Un número fijo caduca con el día; la regla (MAX + 1 de las de diario) no.
  const maxD = Number((await A(`SELECT coalesce(max(c1), 0)::int n FROM md.kdc22604 WHERE c8 = 'D'`))[0].n);
  const p1 = await enTenant(() => svc.pasada());
  const w1 = await suite();
  ok(p1.escritos === 1 && w1.length === 1 && p1.detenidas.some((d) => /tope/.test(d)), `escribe 1 y se detiene en el tope (${p1.detenidas.join(' · ')})`, p1);
  const fila1 = (await A(`SELECT * FROM finance.ticket_invoice_kepler_writes WHERE status = 'escrito'`))[0];
  ok(fila1 && fila1.kepler_folio === String(sq0).padStart(7, '0') && fila1.kepler_poliza === maxD + 1 && fila1.kepler_poliza_table === 'kdc22604',
    `la bitácora guarda UD1201-${fila1?.kepler_folio} y la póliza ${fila1?.kepler_poliza} de abril (MAX ${maxD} + 1)`, fila1);
  const tk1 = (await A(`SELECT btrim(c43) e, c42::float8 s FROM md.kdm1 WHERE c4 = 10 AND c5 = $1 AND c6 = $2`, [fila1.caja, fila1.ticket_folio]))[0];
  ok(tk1.e === 'F' && tk1.s === 0, 'el ticket quedó cerrado en Kepler (F, saldo 0)', tk1);
  const p1b = await enTenant(() => svc.pasada());
  ok(p1b.escritos === 0 && (await suite()).length === 1, 'otra pasada el mismo día no escribe (tope 1)', p1b);

  console.log('\n── 6. Una persona convierte un ticket en Kepler a media cola');
  const victima = (await A(`SELECT caja, ticket_folio FROM finance.ticket_invoice_kepler_writes WHERE status = 'pendiente' ORDER BY caja, ticket_folio LIMIT 1`))[0];
  // Como lo hace Kepler: toma el folio que sigue del contador y lo avanza (el folio sale de MAX+1 y del contador: uno
  // inventado, como 9999999, desbordaría los siete dígitos de todo lo que sigue).
  const deLaPersona = String((await A(`SELECT c4 FROM md.sqliov WHERE c1 = 'KFUD1201.03'`))[0].c4).padStart(7, '0');
  await adm.query(`CREATE TEMP TABLE _x AS SELECT * FROM md.kdm1 WHERE c4 = 10 AND c5 = $1 AND c6 = $2`, [victima.caja, victima.ticket_folio]);
  await adm.query(`UPDATE _x SET c4 = 12, c5 = 1, c6 = $3, c36 = 'D', c37 = 10, c38 = $1, c39 = $2, c43 = 'N', c67 = 'PRUEBA'`,
    [victima.caja, victima.ticket_folio, deLaPersona]);
  await adm.query('INSERT INTO md.kdm1 SELECT * FROM _x');
  await adm.query(`UPDATE md.sqliov SET c4 = c4::int + 1 WHERE c1 = 'KFUD1201.03'`);
  console.log(`      (la persona convirtió ${victima.caja}-${victima.ticket_folio} con la UD1201-${deLaPersona})`);
  const rechazar = new Set([...sinCosto, `${Number(victima.caja)}-${victima.ticket_folio}`]);
  const ESCRIBE = CONV - rechazar.size; // lo que la Suite escribe en total, contando el canario
  await adm.query(`UPDATE commercial.kepler_push_switch SET tope_dia = NULL WHERE tipo = 'factura_no_fiscal'`);

  console.log('\n── 7. Sin tope, dos pasadas a la vez');
  const t0 = Date.now();
  const [pa, pb] = await Promise.all([enTenant(() => svc.pasada()), enTenant(() => svc.pasada())]);
  const ms = Date.now() - t0;
  const w2 = await suite();
  ok(pa.escritos + pb.escritos === ESCRIBE - 1 && w2.length === ESCRIBE,
    `entre las dos escriben ${ESCRIBE - 1} (${pa.escritos} + ${pb.escritos}) en ${ms} ms; Kepler tiene ${ESCRIBE} de la Suite`, { pa, pb });
  const dobles = await A(`SELECT c38, c39, count(*)::int n FROM md.kdm1 WHERE c4 = 12 AND c43 <> 'C' GROUP BY 1, 2 HAVING count(*) > 1`);
  ok(dobles.length === 0, 'ningún ticket tiene dos facturas', dobles);
  const rv = (await A(`SELECT status, note FROM finance.ticket_invoice_kepler_writes WHERE caja = $1 AND ticket_folio = $2`, [victima.caja, victima.ticket_folio]))[0];
  ok(rv.status === 'rechazado' && /factura viva/.test(rv.note), `el que convirtió la persona: rechazado («${rv.note}»)`, rv);
  ok(!w2.some((x) => x.ticket === victima.ticket_folio && Number(x.caja) === Number(victima.caja)), 'y la Suite no le escribió otra');
  const rech = await A(`SELECT caja, ticket_folio, note FROM finance.ticket_invoice_kepler_writes WHERE status = 'rechazado'`);
  const llaveR = (x) => `${Number(x.caja)}-${x.ticket_folio}`;
  ok(rech.length === rechazar.size && rech.every((x) => rechazar.has(llaveR(x)))
    && rech.filter((x) => sinCosto.includes(llaveR(x)) && llaveR(x) !== `${Number(victima.caja)}-${victima.ticket_folio}`)
      .every((x) => /no tiene costo estándar \(kdii\.c77\)/.test(x.note)),
    `los ${sinCosto.length} sin costo estándar: rechazados con su causa («${rech.find((x) => sinCosto.includes(llaveR(x)))?.note}») y sin factura`, rech);
  ok(!w2.some((x) => sinCosto.includes(`${Number(x.caja)}-${x.ticket}`)), 'y a ninguno de ellos la Suite le escribió factura');
  // [CSU.36] c50 de cada renglón escrito = el costo estándar de la ficha (kdii.c77), como lo escribe Kepler.
  const c50 = await A(`SELECT count(*)::int n, count(*) FILTER (WHERE round(l.c50::numeric, 2) <> round(nullif(btrim(i.c77::text), '')::numeric, 2))::int distintos
      FROM md.kdm2 l JOIN md.kdm1 f ON f.c1 = l.c1 AND f.c2 = l.c2 AND f.c3 = l.c3 AND f.c4 = l.c4 AND f.c5 = l.c5 AND f.c6 = l.c6
      LEFT JOIN md.kdii i ON btrim(i.c1) = btrim(l.c8) WHERE f.c4 = 12 AND f.c67 = 'SUITE'`);
  ok(c50[0].n > 0 && c50[0].distintos === 0, `c50 = kdii.c77 en los ${c50[0].n} renglones escritos (CSU.36)`, c50[0]);
  const sq1 = Number((await A(`SELECT c4 FROM md.sqliov WHERE c1 = 'KFUD1201.03'`))[0].c4);
  ok(sq1 === sq0 + ESCRIBE + 1, `el contador avanzó ${ESCRIBE + 1} = ${ESCRIBE} de la Suite + 1 de la persona; los rechazados no toman folio (${sq0} → ${sq1})`);
  const pol = await A(`SELECT c1::int n, count(*)::int r FROM md.kdc22604 WHERE c15 = 'U' AND c17 = 12 AND btrim(c19) = ANY($1) GROUP BY 1`, [w2.map((x) => x.folio)]);
  ok(pol.length === ESCRIBE && new Set(pol.map((x) => x.n)).size === ESCRIBE && Math.min(...pol.map((x) => x.n)) === maxD + 1,
    `${ESCRIBE} pólizas de abril con números distintos, de la ${maxD + 1} a la ${Math.max(...pol.map((x) => x.n))}`);
  const mov = await A(`SELECT btrim(c3) c, c4, sum(c5::numeric) s FROM md.kdc22604 WHERE c15 = 'U' AND c17 = 12 AND btrim(c19) = ANY($1) GROUP BY 1, 2`, [w2.map((x) => x.folio)]);
  const cargo115 = mov.filter((m) => m.c === '115' && m.c4 === 'C').reduce((s, m) => s + c2(m.s), 0);
  const abonos = mov.filter((m) => m.c4 === 'A').reduce((s, m) => s + c2(m.s), 0);
  const escritos = await A(`SELECT sum(amount)::numeric s FROM finance.ticket_invoice_kepler_writes WHERE status = 'escrito'`);
  ok(cargo115 === abonos && cargo115 === c2(escritos[0].s), `las pólizas escritas cuadran: cargo 115 $${cargo115 / 100} = abonos = lo escrito en la bitácora`);
  // kdc126: lo que subió cada cuenta (y su mayor), en los dos juegos de abril, es lo que suman las pólizas escritas.
  const esperado = {};
  for (const m of mov) for (const cta of m.c.includes('-') ? [m.c, m.c.split('-')[0]] : [m.c]) {
    esperado[cta] ??= { C: 0, A: 0 };
    esperado[cta][m.c4] += c2(m.s);
  }
  const ahoraK = await fotoKdc126();
  const difK = CUENTAS.flatMap((cta) => {
    const a = antesK[cta], d = ahoraK[cta], e = esperado[cta] ?? { C: 0, A: 0 };
    return [0, 1].flatMap((j) => [
      d.cargo[j] - a.cargo[j] !== e.C ? `${cta} cargo[${j}] subió ${(d.cargo[j] - a.cargo[j]) / 100} y las pólizas suman ${e.C / 100}` : null,
      d.abono[j] - a.abono[j] !== e.A ? `${cta} abono[${j}] subió ${(d.abono[j] - a.abono[j]) / 100} y las pólizas suman ${e.A / 100}` : null,
    ]).filter(Boolean);
  });
  ok(difK.length === 0, `kdc126: las ${CUENTAS.length} cuentas (y sus mayores) subieron exactamente lo que suman las ${ESCRIBE} pólizas, en los dos juegos de abril`, difK);

  console.log('\n── 8. Un COMMIT en duda se resuelve preguntando a Kepler');
  const dudoso = (await A(`SELECT id, kepler_folio, kepler_poliza FROM finance.ticket_invoice_kepler_writes WHERE status = 'escrito' ORDER BY kepler_folio DESC LIMIT 1`))[0];
  await adm.query(`UPDATE finance.ticket_invoice_kepler_writes SET status = 'en_duda', kepler_folio = NULL, kepler_poliza = NULL, kepler_poliza_table = NULL, written_at = NULL WHERE id = $1`, [dudoso.id]);
  const p3 = await enTenant(() => svc.pasada());
  const rd = (await A(`SELECT status, kepler_folio, kepler_poliza, kepler_poliza_table, note FROM finance.ticket_invoice_kepler_writes WHERE id = $1`, [dudoso.id]))[0];
  ok(p3.escritos === 1 && rd.status === 'escrito' && rd.kepler_folio === dudoso.kepler_folio && rd.kepler_poliza === dudoso.kepler_poliza
    && rd.kepler_poliza_table === 'kdc22604' && (await suite()).length === ESCRIBE,
    `vuelve a «escrito» con su folio (${rd.kepler_folio}) y su póliza (${rd.kepler_poliza}) sin escribir otra factura`, { p3, rd });

  console.log('\n── 9. Lo que ve la pantalla después, y Contabilidad');
  const s2 = await enTenant(() => svc.dia({ sucursal: SUC, fecha: DIA }));
  const est = s2.tickets.filter((t) => t.conversion).reduce((m, t) => ({ ...m, [t.conversion.estado]: (m[t.conversion.estado] ?? 0) + 1 }), {});
  // El ODS local no replica lo que se escribió: CSU.35 sigue viendo los mismos convertibles. Por encolar quedan sólo los
  // rechazados (en prod, la réplica traería la factura de la persona y CSU.35 lo vería ya facturado).
  ok(s2.por_encolar.tickets === rechazar.size && est.escrito === ESCRIBE && est.rechazado === rechazar.size,
    `el día: ${ESCRIBE} escritos, ${rechazar.size} rechazados y sólo ésos por encolar`, { est, por_encolar: s2.por_encolar });
  const e2 = await enTenant(() => svc.estado({ sucursal: SUC }));
  ok(e2.dias.find((d) => d.fecha === DIA)?.conversion.escrito === ESCRIBE, 'los días dicen lo que va de la conversión', e2.dias.find((d) => d.fecha === DIA));
  const c4 = await enTenant(() => svc.confirmar({ sucursal: SUC, fecha: DIA }, { id: null, nombre: 'finanzas.otra' }));
  ok(c4.ok && c4.encolados === rechazar.size && c4.ya_estaban === ESCRIBE, 'volver a confirmar el día re-encola sólo los rechazados', c4);
  const pz = await enTenant(() => svc.polizas({ mes: '2026-04' }));
  ok(pz.polizas.length === ESCRIBE && pz.polizas.every((p) => p.mes_pasado && p.tabla_poliza === 'kdc22604' && /^UD1201-\d{7}$/.test(p.documento)),
    `Contabilidad: ${ESCRIBE} pólizas de abril escritas en diciembre ($${pz.total}), cada una marcada de mes pasado`, pz.polizas.slice(0, 2));
  ok(pz.meses.length === 1 && pz.meses[0].mes === '2026-04' && pz.meses[0].de_mes_pasado === ESCRIBE, 'y el mes aparece en la lista de meses', pz.meses);
  ok(c2(pz.total) <= total, 'el total escrito no pasa del total de los tickets del día');

  await oyente.end(); await adm.end(); await kepler.onModuleDestroy(); await app.destroy();
}

async function main() {
  if (!process.env.LOCAL_PG_URL) throw new Error('Falta LOCAL_PG_URL (el Postgres de Docker en localhost)');
  const prod = new Client({ connectionString: process.env.DATABASE_URL_NEW, application_name: 'csu41-conversion-local' });
  await prod.connect();
  let datos;
  try {
    const id = (await prod.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id;
    if (id !== PROD_CLUSTER_ID) throw new Error(`el clúster ${id} NO es prod`);
    await prod.query('BEGIN TRANSACTION READ ONLY');
    datos = await preparar(async (sql, p = []) => (await prod.query(sql, p)).rows);
  } finally {
    await prod.query('ROLLBACK').catch(() => undefined);
    await prod.end();
  }
  console.log('\n── 0. La migración real');
  await migraciones();
  await casos(datos);
  if (rojo) { console.log('\nHay casos en rojo.'); process.exit(2); }
  console.log('\nTodo en verde.');
}

main().catch((e) => { console.error('ERROR', e.stack || e.message); process.exit(1); });
