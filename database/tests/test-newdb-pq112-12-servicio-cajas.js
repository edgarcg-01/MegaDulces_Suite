/* eslint-disable no-console */
/**
 * `[PQ.112.12]` La caja tiene número — el SERVICIO REAL (`ReceivingBoxesService`, ts-node) y la rama del buscador de
 * códigos (`skusDeCodigoDeBarras`) contra Postgres real, como `app_runtime` con el tenant puesto, con el cuerpo que
 * manda la pantalla. Todo en UNA transacción que se revierte (cada `run` del servicio es un SAVEPOINT).
 *
 *   1. Registrar 3 cajas de un producto (dos caducidades y una sin): 3 números del rango, distintos, el día de hoy
 *      en CDMX, el rollo del mes según el cartel, 3 eventos «impresa» y 3 etiquetas.
 *   2. Repetir el MISMO envío devuelve las mismas cajas (repetido) y no crea filas ni eventos (ley 6). La misma llave
 *      con OTRAS cajas → 409. Un pedido mal formado → 400. Otra sucursal fuera del alcance → 403.
 *   3. Por número: la caja se lee; un número fuera del rango → 400; uno que no existe → 404.
 *   4. Reimprimir deja «reimpresa»; corregir la caducidad exige motivo, guarda antes y después y, con la misma fecha,
 *      no deja otro evento; anular exige motivo, dos veces no deja otro evento, y lo anulado no se reimprime ni se corrige.
 *   5. El buscador de códigos encuentra el producto por el número de la caja vigente, y NO por el de la anulada.
 *   6. Otro tenant sin regla de color no imprime (409: no se adivina el rollo) y no ve las cajas de éste.
 *
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`. Sin las tablas o la llave del envío: NO MEDIDO (exit 2).
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pq112-12-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ac';
const SUC = '00';
let pass = 0, fail = 0, nm = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

let Servicio, skusDeCodigoDeBarras;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  ({ ReceivingBoxesService: Servicio } = require(path.join(__dirname, '../../libs/commercial/src/lib/commercial-receiving/receiving-boxes.service.ts')));
  ({ skusDeCodigoDeBarras } = require(path.join(__dirname, '../../libs/platform-core/src/lib/kepler/codigo-de-barras.ts')));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}

const DST = process.env.DATABASE_URL_NEW || (() => { throw new Error('falta DATABASE_URL_NEW'); })();
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq112-12-servicio-cajas', { url: DST });
const knex = require('knex')({ client: 'pg', connection: { connectionString: DST }, pool: { min: 1, max: 2 } });
const salir = async () => {
  await knex.destroy();
  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : (pass ? 0 : 2));
};

/** El cartel del andén, escrito aquí a mano: es el testigo, no la regla del código. */
const CARTEL = { 1: 'verde', 2: 'rosa', 3: 'gris', 4: 'amarillo', 5: 'verde', 6: 'rosa', 7: 'gris', 8: 'amarillo', 9: 'verde', 10: 'rosa', 11: 'gris', 12: 'amarillo' };
const HEX = { verde: '#B9DC7A', rosa: '#F2A7C3', gris: '#B4B4B8', amarillo: '#FFF3A3' };

/** Hoy en la Ciudad de México, calculado por otro camino que el del servicio. */
const hoyMx = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function servicio(trx, tenant, sucursalesPermitidas = [SUC]) {
  const ctx = { requireTenantId: () => tenant, get: () => ({ tenantId: tenant, userId: null, username: 'prueba_pq112_12' }) };
  const scope = {
    assertCanWrite: async (_dim, v) => {
      if (!sucursalesPermitidas.includes(v)) { const e = new Error(`warehouse ${v} fuera de tu alcance`); e.status = 403; throw e; }
    },
  };
  const s = new Servicio({ run: (fn) => trx.transaction((sp) => fn(sp)) }, ctx, scope);
  s.logger = { log() {}, warn() {}, error() {}, debug() {} };
  return s;
}

/** El estado HTTP de lo que tira el servicio, o null si no tiró. */
async function rechazo(fn) {
  try { await fn(); return null; } catch (e) {
    return { status: e?.getStatus?.() ?? e?.status ?? 500, msg: String(e?.message) };
  }
}

const cuerpo = (o = {}) => ({
  request_key: 'pq112-12-prueba-1', sucursal: SUC, sku: '06001', nombre: 'PALETA DE CAJETA 40 PZ CON CHILE Y TAMARINDO SURTIDA',
  unidad: 'CJA', unidad_base: 'PZA', uxc: 40, oc_folio: 'X-A-35 0004512',
  cajas: [{ consecutivo: 1, caducidad: '2027-08-31' }, { consecutivo: 2, caducidad: '2027-11-30' }, { consecutivo: 3, caducidad: null }],
  ...o,
});

(async () => {
  console.log('\n[PQ.112.12] la caja tiene número — servicio real, cuerpos de la pantalla, transacción que se revierte\n');
  let hay;
  try {
    hay = (await knex.raw(`SELECT to_regclass('commercial.receiving_boxes') IS NOT NULL
                                  AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial'
                                              AND table_name = 'receiving_boxes' AND column_name = 'request_key') AS t`)).rows[0].t;
  } catch (e) { noMedido(`no hay Postgres: ${e.message}`); return salir(); }
  if (!hay) { noMedido('faltan las migraciones 20261215123608 o 20261215134056'); return salir(); }

  const trx = await knex.transaction();
  try {
    // Como dueño de la base: el cartel del tenant (si la siembra no lo puso) y el ODS mínimo si el CI no lo trae.
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
    for (const [mes, color] of Object.entries(CARTEL)) {
      await trx.raw(
        `INSERT INTO commercial.label_roll_colors (tenant_id, mes, color, hex, vigente_desde, dueno, origen)
         SELECT ?, ?, ?, ?, DATE '2026-12-01', 'almacen', 'prueba' WHERE NOT EXISTS
           (SELECT 1 FROM commercial.label_roll_colors WHERE tenant_id = ? AND mes = ? AND vigente_desde = DATE '2026-12-01')`,
        [T, Number(mes), color, HEX[color], T, Number(mes)],
      );
    }
    if (!(await trx.raw(`SELECT to_regclass('kepler_ods.kdii') IS NOT NULL AS t`)).rows[0].t) {
      await trx.raw(`CREATE SCHEMA IF NOT EXISTS kepler_ods`);
      await trx.raw(`CREATE TABLE kepler_ods.kdii (sucursal text, c1 text, c7 text, c82 text, c85 text, c93 text, c95 text, c96 text, c102 text)`);
      await trx.raw(`GRANT USAGE ON SCHEMA kepler_ods TO app_runtime`);
      await trx.raw(`GRANT SELECT ON kepler_ods.kdii TO app_runtime`);
    }
    await trx.raw('SET LOCAL ROLE app_runtime');

    const s = servicio(trx, T);
    const dia = hoyMx();
    const colorHoy = CARTEL[Number(dia.slice(5, 7))];

    console.log(' 1. Registrar');
    const r1 = await s.registrar(cuerpo());
    const nums = r1.cajas.map((c) => Number(c.numero));
    ok(r1.cajas.length === 3 && nums.every((n) => n >= 4000000001 && n <= 4999999999), `⭐ 3 cajas con número del rango (${nums.join(', ')})`);
    ok(new Set(nums).size === 3, 'los tres números son distintos');
    ok(r1.cajas.every((c) => c.dia_recepcion === dia), `el día de recepción es hoy en CDMX (${dia})`);
    ok(r1.rollo.color === colorHoy && r1.cajas.every((c) => c.color_rollo === colorHoy), `el rollo es el del mes según el cartel (${colorHoy})`);
    ok(r1.cajas[0].caducidad === '2027-08-31' && r1.cajas[1].caducidad === '2027-11-30' && r1.cajas[2].caducidad === null, 'cada caja con SU caducidad (DR18)');
    ok(r1.etiquetas.length === 3 && r1.etiquetas[0].caducidad === 'AGO 27' && r1.etiquetas[2].caducidad === null && r1.etiquetas[0].numero === r1.cajas[0].numero,
      'las 3 etiquetas, con el número de su caja y sin «CAD» la que no tiene');
    ok(r1.cajas[0].sucursal_nombre && r1.cajas[0].sucursal_nombre !== SUC, `la sucursal va por nombre (${r1.cajas[0].sucursal_nombre})`);
    ok(r1.repetido === false, 'la primera vez no es repetido');
    const eventos = async (evento) => Number((await trx('commercial.receiving_box_events as e').join('commercial.receiving_boxes as b', 'b.id', 'e.box_id')
      .where({ 'b.request_key': 'pq112-12-prueba-1', 'e.evento': evento }).count({ n: '*' }).first()).n);
    ok(await eventos('impresa') === 3, '3 eventos «impresa»');

    console.log(' 2. Repetir el envío');
    const r2 = await s.registrar(cuerpo());
    ok(r2.repetido === true && r2.cajas.map((c) => c.numero).join() === r1.cajas.map((c) => c.numero).join(), '⭐ el mismo envío devuelve LAS MISMAS cajas (repetido)');
    const filas = Number((await trx('commercial.receiving_boxes').where({ request_key: 'pq112-12-prueba-1' }).count({ n: '*' }).first()).n);
    ok(filas === 3 && await eventos('impresa') === 3, '⛔ y no crea filas ni eventos de más');
    ok((await rechazo(() => s.registrar(cuerpo({ cajas: [{ consecutivo: 1, caducidad: null }] }))))?.status === 409, '⛔ la misma llave con otras cajas → 409');
    ok((await rechazo(() => s.registrar(cuerpo({ request_key: 'otra', sucursal: 'CEDIS' }))))?.status === 400, '⛔ la sucursal por nombre → 400');
    ok((await rechazo(() => s.registrar(cuerpo({ request_key: 'otra', sucursal: '08' }))))?.status === 403, '⛔ una sucursal fuera del alcance → 403');

    console.log(' 3. Por número');
    const n1 = r1.cajas[0].numero;
    const leida = await s.caja(n1);
    ok(leida.caja.sku === '06001' && leida.etiqueta.numero === n1, 'la caja se lee por su número, con su etiqueta');
    ok((await rechazo(() => s.caja('2000004716')))?.status === 400, '⛔ un número fuera del rango → 400');
    ok((await rechazo(() => s.caja('4999999997')))?.status === 404, '⛔ un número que no existe → 404');

    console.log(' 4. Reimprimir, corregir, anular');
    await s.reimprimir(n1);
    ok(await eventos('reimpresa') === 1, 'reimprimir deja «reimpresa»');
    ok((await rechazo(() => s.corregirCaducidad(n1, { caducidad: '2027-09-30', motivo: ' ' })))?.status === 400, '⛔ corregir sin motivo → 400');
    const c1 = await s.corregirCaducidad(n1, { caducidad: '2027-09-30', motivo: 'el empaque dice SEP 27' });
    ok(c1.caja.caducidad === '2027-09-30' && c1.etiqueta.caducidad === 'SEP 27', '⭐ la caducidad se corrige y la etiqueta nueva la dice');
    const ev = await trx('commercial.receiving_box_events as e').join('commercial.receiving_boxes as b', 'b.id', 'e.box_id')
      .where({ 'b.numero': n1, 'e.evento': 'caducidad_corregida' }).first('e.antes', 'e.despues', 'e.motivo');
    ok(ev?.antes?.caducidad === '2027-08-31' && ev?.despues?.caducidad === '2027-09-30' && ev?.motivo === 'el empaque dice SEP 27', 'el evento guarda antes, después y por qué');
    await s.corregirCaducidad(n1, { caducidad: '2027-09-30', motivo: 'otra vez' });
    ok(await eventos('caducidad_corregida') === 1, 'con la misma fecha no deja otro evento');
    const n2 = r1.cajas[1].numero;
    ok((await rechazo(() => s.anular(n2, { motivo: '' })))?.status === 400, '⛔ anular sin motivo → 400');
    const a1 = await s.anular(n2, { motivo: 'caja dañada, se devolvió' });
    ok(a1.caja.estado === 'anulada' && a1.caja.anulada_motivo === 'caja dañada, se devolvió', '⭐ la caja se anula con su motivo (no se borra)');
    await s.anular(n2, { motivo: 'doble toque' });
    ok(await eventos('anulada') === 1, 'anular dos veces no deja otro evento');
    ok((await rechazo(() => s.reimprimir(n2)))?.status === 409, '⛔ lo anulado no se reimprime → 409');
    ok((await rechazo(() => s.corregirCaducidad(n2, { caducidad: null, motivo: 'x' })))?.status === 409, '⛔ ni se le corrige la caducidad → 409');

    console.log(' 5. El buscador de códigos');
    ok(JSON.stringify(await skusDeCodigoDeBarras(trx, n1)) === '["06001"]', `⭐ el número de la caja vigente encuentra su producto (${n1} → 06001)`);
    ok(JSON.stringify(await skusDeCodigoDeBarras(trx, n2)) === '[]', '⛔ el de la caja anulada ya no encuentra nada');
    ok(JSON.stringify(await skusDeCodigoDeBarras(trx, n1, '07')) === '[]', '⛔ con otra sucursal tampoco');

    console.log(' 6. Otro tenant');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    const so = servicio(trx, OTRO);
    ok((await rechazo(() => so.registrar(cuerpo({ request_key: 'otro-tenant' }))))?.status === 409, '⛔ sin regla de color para su tenant no imprime: no se adivina el rollo');
    ok((await rechazo(() => so.caja(n1)))?.status === 404, '⛔ y no ve las cajas de otro tenant');
    ok(JSON.stringify(await skusDeCodigoDeBarras(trx, n1)) === '[]', '⛔ ni las encuentra en el buscador');
  } catch (e) {
    ok(false, `EXCEPCIÓN: ${e.message}`);
  } finally {
    await trx.rollback().catch(() => undefined);
  }
  return salir();
})();
