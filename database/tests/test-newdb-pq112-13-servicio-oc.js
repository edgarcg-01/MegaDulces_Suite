/* eslint-disable no-console */
/**
 * `[PQ.112.13]` Recibir contra la OC, en sombra (E2a C2) — el SERVICIO REAL (`RecepcionPorOcService` con el
 * `ReceivingBoxesService` real, ts-node) contra Postgres real, como `app_runtime` con el tenant puesto, con el cuerpo
 * que manda la pantalla. Todo en UNA transacción que se revierte (cada `run` del servicio es un SAVEPOINT).
 *
 *   0. Las OC abiertas de la sucursal: la abierta sí; la cerrada, la cancelada y la de hace 200 días no; otro tenant
 *      no ve ninguna; fuera del alcance → 403.
 *   1. Una OC: sus productos SIN la cantidad pedida (conteo ciego, DR13); la cerrada en Kepler sí se abre (en sombra
 *      Recepción puede cerrarla antes de terminar de escanear); la cancelada → 404.
 *   2. Lo escaneado, dentro de la OC: el código de la ficha da el producto; el de un producto que no viene en la OC
 *      da `fuera_de_oc`; un código que nadie conoce, `desconocido`; el número de una caja, `caja_etiquetada`.
 *   3. Ligar un código desconocido a un producto de la OC: queda pendiente y el andén ya lo reconoce; ligarlo otra vez
 *      igual no duplica; a otro producto → 409; a un producto que no es de la OC → 400; uno que la ficha ya conoce → 409.
 *   4. Registrar lo recibido de un producto y sus cajas en UN acto: la línea y 3 cajas ligadas a ella (FK), con el
 *      nombre de la ficha; repetir el envío no crea nada (ley 6); la misma llave con otro producto → 409; 12.5 kg se
 *      guardan 12.5 (el Andén de hoy guardaba 125); kilos a un producto que no va por kilo → 400; lo que no venía
 *      en la OC se registra y se marca; una caducidad de un mes que ya pasó → 400.
 *   5. La OC después: cajas y kilos recibidos por producto, y lo que no venía en la OC aparte.
 *   6. Anular lo recibido: exige motivo; anula la línea y sus cajas vigentes con su evento; dos veces no deja otro
 *      evento; la OC deja de contarlas.
 *   8. Dos personas en la misma OC (Edgar, 2026-12-16): lo de cada una se suma; sus cajas del mismo producto siguen la
 *      numeración del día sin chocar; lo recibido sale renglón por renglón con quién y cuándo; «recibiendo» nombra a
 *      las dos; la caja ya etiquetada vuelve con su producto, su OC y quién la registró; cada quien anula lo suyo, lo
 *      de otra persona → 403, y quien supervisa la recepción sí lo anula.
 *   7. Otro tenant no ve lo recibido ni las ligas.
 *
 * ⚠️ Las dos personas se ejercen en serie, en la misma transacción: esto prueba la regla, no la carrera de dos envíos
 * simultáneos (eso lo cuidan los candados consultivos del servicio, sin prueba concurrente todavía).
 *
 * Las OC son sintéticas y de respuesta conocida: si la base trae las vistas de Kepler, se apartan con un RENAME dentro
 * de la transacción y se ponen tablas con sus columnas (todo se revierte). La ficha (kdii y la vista de escalera) se
 * arma igual que en la prueba de cajas de `[PQ.112.12]`.
 *
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`. Sin las tablas de la migración 20261215170923: NO MEDIDO (exit 2).
 */
const path = require('path');
const crypto = require('crypto');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pq112-13-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ac';
const SUC = '00';
/** SKUs y folios que no existen en Kepler: la siembra es el testigo. */
const SKU_CAJA = 'PQ11331';
const SKU_KILO = 'PQ11332';
const SKU_FUERA = 'PQ11333';
const SKU_OTRO_DE_LA_OC = 'PQ11334';
const COD_CAJA = '7509990011331';
const COD_FUERA = '7509990011333';
const COD_NUEVO = '7509990099999';
const OC = 'PQ13A01';
const OC_CERRADA = 'PQ13A02';
const OC_CANCELADA = 'PQ13A03';
const OC_VIEJA = 'PQ13A04';
const KDII_COLS = ['c2', 'c7', 'c11', 'c77', 'c78', 'c79', 'c80', 'c81', 'c82', 'c83', 'c84', 'c85', 'c87', 'c88', 'c89', 'c90', 'c91', 'c92', 'c93', 'c95', 'c96', 'c97', 'c98', 'c102'];
let pass = 0, fail = 0, nm = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

let Servicio, Cajas;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  ({ RecepcionPorOcService: Servicio } = require(path.join(__dirname, '../../libs/commercial/src/lib/commercial-receiving/recepcion-por-oc.service.ts')));
  ({ ReceivingBoxesService: Cajas } = require(path.join(__dirname, '../../libs/commercial/src/lib/commercial-receiving/receiving-boxes.service.ts')));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}

const DST = process.env.DATABASE_URL_NEW || (() => { throw new Error('falta DATABASE_URL_NEW'); })();
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq112-13-servicio-oc', { url: DST });
const knex = require('knex')({ client: 'pg', connection: { connectionString: DST }, pool: { min: 1, max: 2 } });
const salir = async () => {
  await knex.destroy();
  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : (pass ? 0 : 2));
};

/** El cartel del andén, a mano: es el testigo, no la regla del código. */
const CARTEL = { 1: 'verde', 2: 'rosa', 3: 'gris', 4: 'amarillo', 5: 'verde', 6: 'rosa', 7: 'gris', 8: 'amarillo', 9: 'verde', 10: 'rosa', 11: 'gris', 12: 'amarillo' };
const HEX = { verde: '#B9DC7A', rosa: '#F2A7C3', gris: '#B4B4B8', amarillo: '#FFF3A3' };

const YO = 'prueba_pq112_13';
const OTRA = 'prueba_pq112_13_otra';
const NO_SUPERVISA = { supervisa: false };
const SUPERVISA = { supervisa: true };

function servicio(trx, tenant, sucursalesPermitidas = [SUC], usuario = YO) {
  const ctx = { requireTenantId: () => tenant, get: () => ({ tenantId: tenant, userId: null, username: usuario }) };
  const fuera = async (_dim, v) => {
    if (!sucursalesPermitidas.includes(v)) { const e = new Error(`warehouse ${v} fuera de tu alcance`); e.status = 403; throw e; }
  };
  const scope = { assertCanWrite: fuera, assertCanRead: fuera };
  const tk = { run: (fn) => trx.transaction((sp) => fn(sp)) };
  const cajas = new Cajas(tk, ctx, scope);
  cajas.logger = { log() {}, warn() {}, error() {}, debug() {} };
  const s = new Servicio(tk, ctx, scope, cajas);
  s.logger = { log() {}, warn() {}, error() {}, debug() {} };
  return s;
}

async function rechazo(fn) {
  try { await fn(); return null; } catch (e) {
    return { status: e?.getStatus?.() ?? e?.status ?? 500, msg: String(e?.message) };
  }
}

const llave = () => crypto.randomUUID();
const recibido = (o = {}) => ({
  request_key: llave(), sucursal: SUC, sku: SKU_CAJA, codigo_escaneado: COD_CAJA, conteo: 'escaneado',
  cajas: [{ consecutivo: 1, caducidad: '2027-08-31' }, { consecutivo: 2, caducidad: '2027-08-31' }, { consecutivo: 3, caducidad: null }],
  ...o,
});

/** Si la base trae la vista de Kepler, se aparta (dentro de la transacción) y se pone una tabla con sus columnas. */
async function tablaDePrueba(trx, nombre, ddl) {
  const r = (await trx.raw(`SELECT relkind FROM pg_class WHERE oid = to_regclass(?)`, [`analytics.${nombre}`])).rows[0];
  if (r?.relkind === 'v') await trx.raw(`ALTER VIEW analytics.${nombre} RENAME TO ${nombre}__pq112_13`);
  else if (r?.relkind === 'm') await trx.raw(`ALTER MATERIALIZED VIEW analytics.${nombre} RENAME TO ${nombre}__pq112_13`);
  else if (r) await trx.raw(`ALTER TABLE analytics.${nombre} RENAME TO ${nombre}__pq112_13`);
  await trx.raw(`CREATE TABLE analytics.${nombre} (${ddl})`);
  await trx.raw(`GRANT SELECT ON analytics.${nombre} TO app_runtime`);
}

(async () => {
  console.log('\n[PQ.112.13] recibir contra la OC — servicio real, cuerpos de la pantalla, transacción que se revierte\n');
  let hay;
  try {
    hay = (await knex.raw(`SELECT to_regclass('commercial.receiving_scan_lines') IS NOT NULL
                                  AND to_regclass('commercial.receiving_barcode_links') IS NOT NULL AS t`)).rows[0].t;
  } catch (e) { noMedido(`no hay Postgres: ${e.message}`); return salir(); }
  if (!hay) { noMedido('falta la migración 20261215170923'); return salir(); }

  const trx = await knex.transaction();
  try {
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
    for (const [mes, color] of Object.entries(CARTEL)) {
      await trx.raw(
        `INSERT INTO commercial.label_roll_colors (tenant_id, mes, color, hex, vigente_desde, dueno, origen)
         SELECT ?, ?, ?, ?, DATE '2026-12-01', 'almacen', 'prueba' WHERE NOT EXISTS
           (SELECT 1 FROM commercial.label_roll_colors WHERE tenant_id = ? AND mes = ? AND vigente_desde = DATE '2026-12-01')`,
        [T, Number(mes), color, HEX[color], T, Number(mes)],
      );
    }
    // La ficha mínima, como en [PQ.112.12].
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
    const ficha = [
      { sucursal: SUC, c1: SKU_CAJA, c2: 'PALETA DE PRUEBA PQ13 CAJA 40', c7: COD_CAJA, c11: 'PZA', c83: 'CJA', c84: '40', c77: '5', c79: '200' },
      { sucursal: SUC, c1: SKU_KILO, c2: 'GOMITA DE PRUEBA PQ13 A GRANEL', c11: 'KG', c77: '60' },
      { sucursal: SUC, c1: SKU_FUERA, c2: 'CHICLE DE PRUEBA PQ13 FUERA', c7: COD_FUERA, c11: 'PZA', c83: 'CJA', c84: '40', c77: '5', c79: '200' },
      { sucursal: SUC, c1: SKU_OTRO_DE_LA_OC, c2: 'MAZAPAN DE PRUEBA PQ13', c11: 'PZA', c77: '2' },
    ];
    for (const f of ficha) await trx('kepler_ods.kdii').insert(f);

    // Las OC de respuesta conocida.
    await tablaDePrueba(trx, 'erp_purchase_orders',
      'tenant_id uuid, sucursal text, folio text, doc_date date, proveedor_nombre text, cerrada boolean, estatus text, dias_abierta int');
    await tablaDePrueba(trx, 'erp_purchase_doc_lines',
      'tenant_id uuid, doctype text, sucursal text, folio text, linea text, sku text, nombre text, cantidad numeric, unidad text, unidades_por_caja numeric');
    const oc = (folio, dias, cerrada, estatus) => ({ tenant_id: T, sucursal: SUC, folio, proveedor_nombre: 'PROVEEDOR DE PRUEBA PQ13', cerrada, estatus, dias_abierta: dias,
      doc_date: trx.raw(`CURRENT_DATE - ?::int`, [dias]) });
    await trx('analytics.erp_purchase_orders').insert([oc(OC, 3, false, 'A'), oc(OC_CERRADA, 5, true, 'F'), oc(OC_CANCELADA, 4, false, 'C'), oc(OC_VIEJA, 200, false, 'A')]);
    const linea = (folio, n, sku, unidad, cantidad) => ({ tenant_id: T, doctype: 'XA3501', sucursal: SUC, folio, linea: String(n), sku, nombre: `RENGLON ${sku}`, cantidad, unidad, unidades_por_caja: 40 });
    await trx('analytics.erp_purchase_doc_lines').insert([
      // Renglón 10 antes que el 2 sólo si se ordena como texto: el orden tiene que salir 2, 10.
      linea(OC, 10, SKU_KILO, 'KG', 25), linea(OC, 2, SKU_CAJA, 'CJA', 12), linea(OC, 3, SKU_OTRO_DE_LA_OC, 'PZA', 100),
      linea(OC_CERRADA, 1, SKU_CAJA, 'CJA', 5), linea(OC_CANCELADA, 1, SKU_CAJA, 'CJA', 5),
      // Un renglón de una entrada (no OC) del mismo folio no cuenta como producto de la OC.
      { ...linea(OC, 4, SKU_FUERA, 'CJA', 9), doctype: 'XA3701' },
    ]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    const s = servicio(trx, T);

    console.log(' 0. Las OC abiertas');
    const lista = await s.ocs(SUC);
    const folios = lista.ocs.map((o) => o.folio);
    ok(folios.includes(OC), `⭐ la OC abierta aparece (${OC})`);
    ok(!folios.includes(OC_CERRADA) && !folios.includes(OC_CANCELADA) && !folios.includes(OC_VIEJA), '⛔ la cerrada, la cancelada y la de hace 200 días no');
    const la = lista.ocs.find((o) => o.folio === OC);
    ok(la?.productos === 3 && la?.recibidos === 0, `con sus 3 productos y 0 recibidos (${la?.productos}/${la?.recibidos}); la entrada del mismo folio no cuenta`);
    ok(lista.tope > 0 && lista.has_more === false, 'declara su tope y que no hay más');
    ok((await rechazo(() => s.ocs('08')))?.status === 403, '⛔ otra sucursal fuera del alcance → 403');
    ok((await rechazo(() => s.ocs('CEDIS')))?.status === 400, '⛔ la sucursal por nombre → 400');

    console.log(' 1. Una OC, a ciegas');
    const d = await s.oc(OC, SUC);
    ok(d.productos.map((p) => p.sku).join() === [SKU_CAJA, SKU_OTRO_DE_LA_OC, SKU_KILO].join(), `⭐ sus productos en el orden de sus renglones (2, 3, 10): ${d.productos.map((p) => p.sku).join()}`);
    ok(d.productos.every((p) => !('cantidad' in p) && !('cantidad_pedida' in p)) && !JSON.stringify(d).includes('"cantidad"'),
      '⭐⛔ SIN la cantidad pedida (conteo ciego, DR13)');
    ok(d.productos.find((p) => p.sku === SKU_KILO)?.unidad_pedida === 'KG', 'cada producto dice en qué unidad se pidió');
    ok(d.fuera_de_oc.length === 0 && d.proveedor_nombre === 'PROVEEDOR DE PRUEBA PQ13', 'con su proveedor, y nada fuera de la OC todavía');
    ok((await s.oc(OC_CERRADA, SUC)).productos.length === 1, '⭐ la cerrada en Kepler sí se abre (en sombra)');
    ok((await rechazo(() => s.oc(OC_CANCELADA, SUC)))?.status === 404, '⛔ la cancelada → 404');
    ok((await rechazo(() => s.oc('NOEXISTE', SUC)))?.status === 404, '⛔ una que no existe → 404');
    ok((await rechazo(() => s.oc('X/../1', SUC)))?.status === 400, '⛔ un folio mal formado → 400');

    console.log(' 2. Lo escaneado, dentro de la OC');
    const l1 = await s.leer(OC, SUC, COD_CAJA);
    ok(l1.tipo === 'producto' && l1.sku === SKU_CAJA && !l1.fuera_de_oc && !l1.liga_pendiente, `⭐ el código de la ficha da su producto (${COD_CAJA} → ${l1.sku})`);
    ok(l1.tipo === 'producto' && JSON.stringify(l1.caja) === JSON.stringify({ unidad: 'CJA', uxc: 40 }) && l1.unidad_base === 'PZA' && l1.unidad_pedida === 'CJA',
      'con su caja de la ficha (CJA de 40) y la unidad en que se pidió');
    const l2 = await s.leer(OC, SUC, COD_FUERA);
    ok(l2.tipo === 'producto' && l2.sku === SKU_FUERA && l2.fuera_de_oc === true, '⭐ un producto que no viene en la OC se reconoce y se marca fuera de la OC (DR26)');
    const l3 = await s.leer(OC, SUC, COD_NUEVO);
    ok(l3.tipo === 'desconocido' && l3.codigo === COD_NUEVO, '⭐ un código que nadie conoce: desconocido');
    const l4 = await s.leer(OC, SUC, '4000000123');
    ok(l4.tipo === 'caja_etiquetada' && l4.caja === null, 'el número de una caja que no existe: caja etiquetada, sin datos (no se inventan)');
    ok((await rechazo(() => s.leer(OC, SUC, 'a b')))?.status === 400, '⛔ un código con espacios → 400');

    console.log(' 3. Ligar un código desconocido');
    const lg = await s.ligar(OC, { sucursal: SUC, codigo: COD_NUEVO, sku: SKU_OTRO_DE_LA_OC });
    ok(lg.tipo === 'producto' && lg.sku === SKU_OTRO_DE_LA_OC && lg.liga_pendiente === true, '⭐ el código queda ligado y pendiente de Compras, y el andén ya lo reconoce');
    await s.ligar(OC, { sucursal: SUC, codigo: COD_NUEVO, sku: SKU_OTRO_DE_LA_OC });
    const ligas = Number((await trx('commercial.receiving_barcode_links').where({ barcode: COD_NUEVO }).count({ n: '*' }).first()).n);
    ok(ligas === 1, '⛔ ligarlo otra vez igual no duplica');
    ok((await rechazo(() => s.ligar(OC, { sucursal: SUC, codigo: COD_NUEVO, sku: SKU_CAJA })))?.status === 409, '⛔ el mismo código a otro producto → 409');
    ok((await rechazo(() => s.ligar(OC, { sucursal: SUC, codigo: '7509990088888', sku: SKU_FUERA })))?.status === 400, '⛔ a un producto que no es de la OC → 400');
    ok((await rechazo(() => s.ligar(OC, { sucursal: SUC, codigo: COD_CAJA, sku: SKU_OTRO_DE_LA_OC })))?.status === 409, '⛔ un código que la ficha ya conoce → 409');
    ok((await rechazo(() => s.ligar(OC, { sucursal: '08', codigo: '7509990077777', sku: SKU_CAJA })))?.status === 403, '⛔ fuera del alcance → 403');

    console.log(' 4. Registrar lo recibido');
    const cuerpo1 = recibido();
    const r1 = await s.registrar(OC, cuerpo1);
    ok(r1.recibido.sku === SKU_CAJA && !r1.recibido.fuera_de_oc && r1.recibido.nombre === 'PALETA DE PRUEBA PQ13 CAJA 40', '⭐ la línea queda, con el nombre de la ficha');
    ok(r1.cajas.length === 3 && r1.etiquetas.length === 3 && r1.cajas.every((c) => c.oc_folio === OC), '⭐ y sus 3 cajas con su etiqueta, de esta OC');
    const ligadas = Number((await trx('commercial.receiving_boxes').where({ scan_line_id: r1.recibido.id }).count({ n: '*' }).first()).n);
    ok(ligadas === 3, '⭐ las 3 cajas dicen de qué línea salieron (scan_line_id)');
    const r1b = await s.registrar(OC, cuerpo1);
    const lineas = Number((await trx('commercial.receiving_scan_lines').where({ request_key: cuerpo1.request_key }).count({ n: '*' }).first()).n);
    const cajasDeLaLlave = Number((await trx('commercial.receiving_boxes').where({ request_key: cuerpo1.request_key }).count({ n: '*' }).first()).n);
    ok(r1b.repetido === true && r1b.recibido.id === r1.recibido.id && r1b.cajas.map((c) => c.numero).join() === r1.cajas.map((c) => c.numero).join(),
      '⭐ repetir el envío devuelve lo mismo (repetido)');
    ok(lineas === 1 && cajasDeLaLlave === 3, `⛔ y no crea líneas ni cajas de más (${lineas} línea, ${cajasDeLaLlave} cajas)`);
    ok((await rechazo(() => s.registrar(OC, { ...cuerpo1, sku: SKU_OTRO_DE_LA_OC })))?.status === 409, '⛔ la misma llave con otro producto → 409');

    const rk = await s.registrar(OC, recibido({ sku: SKU_KILO, codigo_escaneado: null, cajas: [], kilos: 12.5 }));
    const kg = (await trx('commercial.receiving_scan_lines').where({ id: rk.recibido.id }).first('kilos')).kilos;
    ok(rk.recibido.kilos === 12.5 && Number(kg) === 12.5, `⭐⛔ 12.5 kg se guardan 12.5 (en la base: ${kg}); el Andén de hoy guardaba 125`);
    ok((await rechazo(() => s.registrar(OC, recibido({ sku: SKU_OTRO_DE_LA_OC, cajas: [], kilos: 3 }))))?.status === 400, '⛔ kilos a un producto que no va por kilo → 400');
    const rs = await s.registrar(OC, recibido({ sku: SKU_OTRO_DE_LA_OC, codigo_escaneado: COD_NUEVO, cajas: [], sueltas: 24 }));
    ok(rs.recibido.sueltas === 24 && rs.cajas.length === 0, 'piezas sueltas sin cajas también se registran');
    const rf = await s.registrar(OC, recibido({ sku: SKU_FUERA, codigo_escaneado: COD_FUERA, cajas: [{ consecutivo: 1, caducidad: null }] }));
    ok(rf.recibido.fuera_de_oc === true && rf.cajas.length === 1, '⭐ lo que no venía en la OC se registra y se marca (lo decide el servidor)');
    ok((await rechazo(() => s.registrar(OC, recibido({ cajas: [{ consecutivo: 1, caducidad: '2001-01-31' }] }))))?.status === 400,
      '⛔ una caducidad de un mes que ya pasó → 400');
    ok((await rechazo(() => s.registrar(OC, recibido({ conteo: 'tecleado' }))))?.status === 400, '⛔ teclear el total con 10 cajas o menos → 400 (DR12)');
    ok((await rechazo(() => s.registrar(OC_CANCELADA, recibido())))?.status === 404, '⛔ contra una OC cancelada → 404');
    ok((await rechazo(() => s.registrar(OC, recibido({ sucursal: '08' }))))?.status === 403, '⛔ fuera del alcance → 403');

    console.log(' 5. La OC después');
    const d2 = await s.oc(OC, SUC);
    const p = (sku) => d2.productos.find((x) => x.sku === sku);
    ok(p(SKU_CAJA)?.cajas_recibidas === 3 && p(SKU_KILO)?.kilos_recibidos === 12.5, `⭐ cuenta 3 cajas y 12.5 kg (${p(SKU_CAJA)?.cajas_recibidas} · ${p(SKU_KILO)?.kilos_recibidos})`);
    ok(d2.fuera_de_oc.length === 1 && d2.fuera_de_oc[0].sku === SKU_FUERA && d2.fuera_de_oc[0].cajas_recibidas === 1, 'lo que no venía en la OC, aparte');
    ok((await s.ocs(SUC)).ocs.find((o) => o.folio === OC)?.recibidos === 3, 'la lista dice 3 productos de la OC recibidos (el de fuera no cuenta)');

    console.log(' 8. Dos personas en la misma OC');
    const sOtra = servicio(trx, T, [SUC], OTRA);
    const rOtra = await sOtra.registrar(OC, recibido({ cajas: [{ consecutivo: 1, caducidad: '2027-09-30' }, { consecutivo: 2, caducidad: null }] }));
    ok(rOtra.cajas.map((c) => c.consecutivo).join() === '4,5', `⭐ la otra persona recibe el mismo producto y sus cajas siguen en la 4 y la 5, sin chocar (${rOtra.cajas.map((c) => c.consecutivo).join()})`);
    ok((await s.oc(OC, SUC)).productos.find((x) => x.sku === SKU_CAJA)?.cajas_recibidas === 5, '⭐ la OC suma lo de las dos: 5 cajas');
    const lr = await s.recibido(OC, SUC, NO_SUPERVISA);
    ok(lr.total === 5 && lr.renglones.length === 5 && !lr.has_more, `⭐ lo recibido sale renglón por renglón (${lr.total})`);
    // En una sola transacción now() es el mismo para todas las filas: se mide que el orden no suba, no quién va primero.
    ok(lr.renglones.every((x, i, xs) => /^\d{4}-\d{2}-\d{2}T/.test(x.recibido_at) && (i === 0 || xs[i - 1].recibido_at >= x.recibido_at)),
      'lo más reciente primero, cada renglón con su hora');
    ok(lr.renglones.find((x) => x.id === rOtra.recibido.id)?.recibido_por === OTRA, 'cada renglón dice quién lo recibió');
    const mio = lr.renglones.find((x) => x.id === r1.recibido.id);
    const suyo = lr.renglones.find((x) => x.id === rOtra.recibido.id);
    ok(mio?.cajas === 3 && mio?.recibido_por === YO && mio?.puede_anular === true, 'mi renglón: 3 cajas, mío, lo puedo anular');
    ok(suyo?.cajas === 2 && suyo?.puede_anular === false, '⛔ el de la otra persona: no lo puedo anular');
    ok((await s.recibido(OC, SUC, SUPERVISA)).renglones.find((x) => x.id === rOtra.recibido.id)?.puede_anular === true, '⭐ quien supervisa sí puede anularlo');
    const gente = lr.recibiendo.map((g) => `${g.usuario}${g.soy_yo ? '*' : ''}`).sort().join();
    ok(gente === [`${YO}*`, OTRA].sort().join(), `⭐ «recibiendo» nombra a las dos, y marca a quien pide (${gente})`);
    ok((await rechazo(() => s.recibido(OC, '08', NO_SUPERVISA)))?.status === 403, '⛔ lo recibido de otra sucursal fuera del alcance → 403');
    const lc = await sOtra.leer(OC, SUC, r1.cajas[0].numero);
    ok(lc.tipo === 'caja_etiquetada' && lc.caja?.sku === SKU_CAJA && lc.caja?.oc_folio === OC && lc.caja?.registrada_por === YO && lc.caja?.estado === 'vigente',
      '⭐ escanear una caja ya etiquetada dice qué producto es, de qué OC y quién la registró: no se cuenta otra vez');
    const ajeno = await rechazo(() => sOtra.anular(r1.recibido.id, 'no es mío', NO_SUPERVISA));
    ok(ajeno?.status === 403 && ajeno.msg.includes(YO), `⛔ anular lo que registró otra persona → 403, y dice quién lo registró (${ajeno?.status})`);
    const sup = await s.anular(rOtra.recibido.id, 'lo contó dos veces', SUPERVISA);
    ok(sup.estado === 'anulada', '⭐ quien supervisa anula lo de la otra persona');
    ok((await s.recibido(OC, SUC, NO_SUPERVISA)).renglones.find((x) => x.id === rOtra.recibido.id)?.anulada_por === YO,
      'lo anulado sigue en la lista, con quién lo anuló');

    console.log(' 6. Anular lo recibido');
    ok((await rechazo(() => s.anular(r1.recibido.id, ' ', NO_SUPERVISA)))?.status === 400, '⛔ anular sin motivo → 400');
    const a1 = await s.anular(r1.recibido.id, 'se escaneó el producto equivocado', NO_SUPERVISA);
    ok(a1.estado === 'anulada', '⭐ la línea se anula (no se borra)');
    const vivas = Number((await trx('commercial.receiving_boxes').where({ scan_line_id: r1.recibido.id, estado: 'vigente' }).count({ n: '*' }).first()).n);
    const evAnul = async () => Number((await trx('commercial.receiving_box_events as e').join('commercial.receiving_boxes as b', 'b.id', 'e.box_id')
      .where({ 'b.scan_line_id': r1.recibido.id, 'e.evento': 'anulada' }).count({ n: '*' }).first()).n);
    ok(vivas === 0 && await evAnul() === 3, '⭐ y sus 3 cajas, cada una con su evento «anulada»');
    await s.anular(r1.recibido.id, 'doble toque', NO_SUPERVISA);
    ok(await evAnul() === 3, 'anular dos veces no deja otro evento');
    ok((await s.oc(OC, SUC)).productos.find((x) => x.sku === SKU_CAJA)?.cajas_recibidas === 0, 'la OC deja de contarlas (las dos líneas del producto, anuladas)');
    ok((await rechazo(() => s.anular('no-es-un-id', 'x', NO_SUPERVISA)))?.status === 400, '⛔ un id mal formado → 400');

    console.log(' 7. Otro tenant');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    const so = servicio(trx, OTRO);
    ok((await so.ocs(SUC)).ocs.length === 0, '⛔ no ve las OC de este tenant');
    ok((await rechazo(() => so.oc(OC, SUC)))?.status === 404, '⛔ ni abre una por folio');
    ok(Number((await trx('commercial.receiving_scan_lines').count({ n: '*' }).first()).n) === 0, '⛔ no ve lo recibido');
    ok(Number((await trx('commercial.receiving_barcode_links').count({ n: '*' }).first()).n) === 0, '⛔ ni las ligas');
  } catch (e) {
    ok(false, `EXCEPCIÓN: ${e.message}`);
  } finally {
    await trx.rollback().catch(() => undefined);
  }
  return salir();
})();
