/* eslint-disable no-console */
/**
 * `[PQ.112.12]` La caja tiene número — el SERVICIO REAL (`ReceivingBoxesService`, ts-node) y la rama del buscador de
 * códigos (`skusDeCodigoDeBarras`) contra Postgres real, como `app_runtime` con el tenant puesto, con el cuerpo que
 * manda la pantalla. Todo en UNA transacción que se revierte (cada `run` del servicio es un SAVEPOINT).
 *
 *   0. Buscar el producto en la ficha de la sucursal por código escaneado, por SKU y por nombre, con su caja; uno sin
 *      caja y uno cuya ficha se contradice dicen por qué.
 *   1. Registrar 3 cajas de un producto (dos caducidades y una sin): 3 números del rango, distintos, el día de hoy
 *      en CDMX, el rollo del mes según el cartel, 3 eventos «impresa» y 3 etiquetas. La unidad, las piezas por caja y
 *      el nombre salen de la ficha aunque la pantalla mande otros; sin caja verificada → 409; sin ficha → 404.
 *   2. Repetir el MISMO envío devuelve las mismas cajas (repetido) y no crea filas ni eventos (ley 6). La misma llave
 *      con OTRAS cajas → 409. Un pedido mal formado → 400. Otra sucursal fuera del alcance → 403.
 *   3. Por número: la caja se lee; un número fuera del rango → 400; uno que no existe → 404.
 *   4. Reimprimir deja «reimpresa»; corregir la caducidad exige motivo, guarda antes y después y, con la misma fecha,
 *      no deja otro evento; anular exige motivo, dos veces no deja otro evento, y lo anulado no se reimprime ni se corrige.
 *   5. El buscador de códigos encuentra el producto por el número de la caja vigente, y NO por el de la anulada.
 *   6. Otro tenant sin regla de color no imprime (409: no se adivina el rollo) y no ve las cajas de éste.
 *   7. Lo etiquetado hoy en la sucursal: las cajas de hoy, la más reciente primero, con su total.
 *
 * La ficha de prueba (kdii y la vista de escalera) se arma DENTRO de la transacción si el CI no la trae: la vista se
 * crea con el `up` de su migración real (20261106173448), no con una copia de su SQL.
 *
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`. Sin las tablas o la llave del envío: NO MEDIDO (exit 2).
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pq112-12-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ac';
const SUC = '00';
/** SKUs que no existen en Kepler: la ficha de prueba es el testigo. */
const SKU = 'PQ11212';
const SKU_SIN_CAJA = 'PQ11213';
const SKU_DISPUTA = 'PQ11214';
const CODIGO = '7509990011212';
const KDII_COLS = ['c2', 'c7', 'c11', 'c77', 'c78', 'c79', 'c80', 'c81', 'c82', 'c83', 'c84', 'c85', 'c87', 'c88', 'c89', 'c90', 'c91', 'c92', 'c93', 'c95', 'c96', 'c102'];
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
  const fuera = async (_dim, v) => {
    if (!sucursalesPermitidas.includes(v)) { const e = new Error(`warehouse ${v} fuera de tu alcance`); e.status = 403; throw e; }
  };
  const scope = { assertCanWrite: fuera, assertCanRead: fuera };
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
  request_key: 'pq112-12-prueba-1', sucursal: SUC, sku: SKU, oc_folio: 'X-A-35 0004512',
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
      await trx.raw(`CREATE TABLE kepler_ods.kdii (sucursal text, c1 text)`);
    }
    for (const c of KDII_COLS) await trx.raw(`ALTER TABLE kepler_ods.kdii ADD COLUMN IF NOT EXISTS ${c} text`);
    await trx.raw(`GRANT USAGE ON SCHEMA kepler_ods TO app_runtime`);
    await trx.raw(`GRANT SELECT ON kepler_ods.kdii TO app_runtime`);
    if (!(await trx.raw(`SELECT to_regclass('analytics.v_kepler_unit_ladder') IS NOT NULL AS t`)).rows[0].t) {
      await require(path.join(__dirname, '../migrations-newdb/20261106173448_pq87_ficha_peldanos_que_repiten_la_base.js')).up(trx);
    }
    await trx.raw(`GRANT USAGE ON SCHEMA analytics TO app_runtime`);
    await trx.raw(`GRANT SELECT ON analytics.v_kepler_unit_ladder TO app_runtime`);
    // Las tres fichas de prueba: caja de 40 que el costo confirma ($5 la pieza, $200 la caja), sin caja, y en disputa
    // (capturado 40, el costo dice 24).
    const fichaPrueba = [
      { sucursal: SUC, c1: SKU, c2: 'PALETA DE PRUEBA PQ CAJETA 40 PZ', c7: CODIGO, c11: 'PZA', c83: 'CJA', c84: '40', c77: '5', c79: '200' },
      { sucursal: SUC, c1: SKU_SIN_CAJA, c2: 'DULCE DE PRUEBA PQ SIN CAJA', c11: 'PZA', c77: '3' },
      { sucursal: SUC, c1: SKU_DISPUTA, c2: 'CHICLE DE PRUEBA PQ EN DISPUTA', c11: 'PZA', c83: 'CJA', c84: '40', c77: '5', c79: '120' },
    ];
    for (const fila of fichaPrueba) await trx('kepler_ods.kdii').insert(fila);
    await trx.raw('SET LOCAL ROLE app_runtime');

    const s = servicio(trx, T);
    const dia = hoyMx();
    const colorHoy = CARTEL[Number(dia.slice(5, 7))];

    console.log(' 0. Buscar el producto en la ficha');
    const porCodigo = await s.buscarProducto(SUC, CODIGO);
    ok(porCodigo.por === 'codigo' && porCodigo.productos.length === 1 && porCodigo.productos[0].sku === SKU, `⭐ el código escaneado encuentra el producto (${CODIGO} → ${SKU})`);
    ok(JSON.stringify(porCodigo.productos[0].caja) === JSON.stringify({ unidad: 'CJA', uxc: 40 }) && porCodigo.productos[0].unidad_base === 'PZA',
      '⭐ con su caja de la ficha: CJA de 40 pz, confirmada por el costo');
    const porSku = await s.buscarProducto(SUC, SKU.toLowerCase());
    ok(porSku.por === 'sku' && porSku.productos[0]?.sku === SKU, 'por SKU, aunque se teclee en minúsculas');
    const porNombre = await s.buscarProducto(SUC, 'prueba pq cajeta');
    ok(porNombre.por === 'nombre' && porNombre.productos.length === 1 && porNombre.productos[0].sku === SKU, 'por nombre: todas las palabras, en cualquier orden de mayúsculas');
    const sinCaja = (await s.buscarProducto(SUC, SKU_SIN_CAJA)).productos[0];
    ok(sinCaja?.caja === null && /no tiene caja/.test(sinCaja?.sin_caja ?? ''), '⛔ el producto sin caja vuelve sin caja y dice por qué');
    const disputa = (await s.buscarProducto(SUC, SKU_DISPUTA)).productos[0];
    ok(disputa?.caja === null && /dos cosas/.test(disputa?.sin_caja ?? ''), '⛔ la ficha que se contradice (40 contra 24) no da caja');
    ok((await s.buscarProducto(SUC, 'xqzw-no-existe')).productos.length === 0, 'lo que no está en la ficha no vuelve');
    ok((await s.buscarProducto(SUC, '  ')).por === null, 'una búsqueda vacía no consulta');
    ok((await rechazo(() => s.buscarProducto('08', SKU)))?.status === 403, '⛔ buscar en una sucursal fuera del alcance → 403');

    console.log(' 1. Registrar');
    const r1 = await s.registrar({ ...cuerpo(), unidad: 'PAQ', unidad_base: 'KG', uxc: 999, nombre: 'OTRO' });
    ok(r1.cajas.every((c) => c.uxc === 40 && c.unidad === 'CJA' && c.unidad_base === 'PZA' && c.nombre === 'PALETA DE PRUEBA PQ CAJETA 40 PZ'),
      '⭐⛔ la unidad, las piezas por caja y el nombre salen de la ficha, no de lo que mande la pantalla (999 se ignora)');
    ok(r1.etiquetas[0].contenido === '40 PZA', 'la etiqueta dice 40 PZA');
    ok((await rechazo(() => s.registrar(cuerpo({ request_key: 'sin-caja', sku: SKU_SIN_CAJA }))))?.status === 409, '⛔ un producto sin caja no se etiqueta → 409');
    ok((await rechazo(() => s.registrar(cuerpo({ request_key: 'disputa', sku: SKU_DISPUTA }))))?.status === 409, '⛔ ni uno cuya ficha se contradice → 409');
    ok((await rechazo(() => s.registrar(cuerpo({ request_key: 'sin-ficha', sku: 'NOEXISTE9' }))))?.status === 404, '⛔ un SKU que no está en la ficha → 404');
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
    ok(leida.caja.sku === SKU && leida.etiqueta.numero === n1, 'la caja se lee por su número, con su etiqueta');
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
    ok(JSON.stringify(await skusDeCodigoDeBarras(trx, n1)) === JSON.stringify([SKU]), `⭐ el número de la caja vigente encuentra su producto (${n1} → ${SKU})`);
    ok((await s.buscarProducto(SUC, n1)).productos[0]?.sku === SKU, '⭐ y escanear la etiqueta de una caja en la PC trae su producto');
    ok(JSON.stringify(await skusDeCodigoDeBarras(trx, n2)) === '[]', '⛔ el de la caja anulada ya no encuentra nada');
    ok(JSON.stringify(await skusDeCodigoDeBarras(trx, n1, '07')) === '[]', '⛔ con otra sucursal tampoco');

    console.log(' 7. Lo etiquetado hoy');
    const hoy = await s.cajasDelDia(SUC);
    ok(hoy.dia === dia && hoy.total === 3 && hoy.cajas.length === 3 && !hoy.has_more, `⭐ hoy hay 3 cajas en la sucursal (total ${hoy.total})`);
    ok(hoy.cajas.some((c) => c.estado === 'anulada') && hoy.cajas.every((c) => /^\d{4}-\d{2}-\d{2}T/.test(c.registrada_at)), 'la lista trae la anulada y la hora de cada una');
    ok((await s.cajasDelDia(SUC, '2001-01-01')).total === 0, 'otro día no trae las de hoy');
    ok((await rechazo(() => s.cajasDelDia(SUC, '15/12/2026')))?.status === 400, '⛔ un día mal escrito → 400');
    ok((await rechazo(() => s.cajasDelDia('07')))?.status === 403, '⛔ otra sucursal fuera del alcance → 403');

    console.log(' 8. El número de caja del día lo da el servidor');
    const tanda2 = [{ consecutivo: 1, caducidad: '2027-08-31' }, { consecutivo: 2, caducidad: null }];
    const r3 = await s.registrar(cuerpo({ request_key: 'pq112-12-prueba-2', cajas: tanda2 }));
    ok(r3.cajas.map((c) => c.consecutivo).join() === '4,5',
      `⭐⛔ la segunda tanda del producto sigue en la 4 aunque la pantalla mande 1 y 2 (${r3.cajas.map((c) => c.consecutivo).join()})`);
    ok(r3.cajas[0].caducidad === '2027-08-31' && r3.cajas[1].caducidad === null, 'cada caja conserva su caducidad, en el orden del envío');
    const r3b = await s.registrar(cuerpo({ request_key: 'pq112-12-prueba-2', cajas: tanda2 }));
    ok(r3b.repetido === true && r3b.cajas.map((c) => c.numero).join() === r3.cajas.map((c) => c.numero).join(), 'repetir la tanda devuelve las mismas cajas');
    ok((await rechazo(() => s.registrar(cuerpo({ request_key: 'pq112-12-prueba-2', cajas: [tanda2[1], tanda2[0]].map((c, i) => ({ ...c, consecutivo: i + 1 })) }))))?.status === 409,
      '⛔ la misma llave con las caducidades en otro orden → 409');
    ok((await rechazo(() => s.registrar(cuerpo({ request_key: 'pq112-12-pasada', cajas: [{ consecutivo: 1, caducidad: '2001-01-31' }] }))))?.status === 400,
      '⛔ una caducidad de un mes que ya pasó no se etiqueta, aunque la pantalla la mande → 400');
    ok((await rechazo(() => s.corregirCaducidad(r3.cajas[0].numero, { caducidad: '2001-01-31', motivo: 'prueba' })))?.status === 400,
      '⛔ ni se corrige a un mes que ya pasó → 400');
    const hoy2 = await s.cajasDelDia(SUC);
    ok(hoy2.total === 5 && hoy2.vigentes === 4, `⭐ el día cuenta 5 cajas y 4 vigentes: la anulada no se cuenta como caja etiquetada (${hoy2.total}/${hoy2.vigentes})`);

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
