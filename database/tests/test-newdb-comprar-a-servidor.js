/**
 * `[PQ.203]` Comprarle a quien de verdad entrega — EL SERVIDOR (FASE_PQ §23.6), con los servicios reales y el rol de
 * la app (`app_runtime`): qué ofrece, qué acepta al generar, con qué costo se refresca y qué frena.
 *
 * Los costos esperados se sacan a mano: la entrada trae 100 por unidad base y la caja 12 → 1,200 por caja.
 * Escribe SÓLO en una base local y todo se revierte. La lectura y la migración se prueban en `test-newdb-comprar-a.js`.
 */
const path = require('path');
const T = '00000000-0000-0000-0000-00000000d01c';
const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
const dia = (n) => { const d = new Date(`${HOY}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let pass = 0, fail = 0, nm = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

const RAIZ = path.resolve(__dirname, '..', '..');
const { classify } = require('./_lib/assert-safe-target');
const url = process.env.DATABASE_URL_NEW || null;
if (classify(url).kind !== 'local') { noMedido(`destino ${classify(url).kind}: esta prueba escribe y sólo corre en una base local (el CI)`); process.exit(2); }

// Los servicios arrastran el módulo de sesión, que no carga sin una clave de firma. Aquí no se firma nada.
process.env.JWT_SECRET ||= 'sólo-para-cargar-los-servicios-en-la-prueba';
let Servicio, ComprarA, Flujo, repoCal, yaEnKepler;
try {
  require('ts-node').register({ transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', esModuleInterop: true, experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' } });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  require('reflect-metadata');
  const D = path.join(RAIZ, 'libs/commercial/src/lib');
  ({ CommercialReplenishmentService: Servicio } = require(path.join(D, 'commercial-replenishment/commercial-replenishment.service.ts')));
  ({ ComprarAService: ComprarA } = require(path.join(D, 'commercial-replenishment/comprar-a.service.ts')));
  ({ PurchaseFlowService: Flujo } = require(path.join(D, 'commercial-replenishment/purchase-flow.service.ts')));
  repoCal = require(path.join(D, 'purchase-calendar/purchase-calendar.repo.ts'));
  yaEnKepler = require(path.join(D, 'commercial-replenishment/ya-en-kepler.ts'));
} catch (e) { console.log(`  ✗ no se pudieron cargar los servicios con ts-node: ${e.message}`); process.exit(1); }
const mig = require('../migrations-newdb/20261224123413_pq203_comprar_a_quien_entrega.js');

(async () => {
  console.log('\n[PQ.203] Comprarle a quien de verdad entrega — el servidor\n');
  const knex = require('knex')({ client: 'pg', connection: url, pool: { min: 1, max: 1 } });
  try {
    await knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const user = (await trx.raw(`SELECT id FROM identity.users LIMIT 1`)).rows[0];
      if (!user) { noMedido('la base sembrada no trae ningún usuario'); throw new Error('__ROLLBACK__'); }
      const brand_id = (await trx('catalog.brands').insert({ tenant_id: T, nombre: 'MARCA PRB97' }).returning('id'))[0].id;
      const prods = [];
      for (const sku of ['PRB97-1', 'PRB97-2', 'PRB97-3', 'PRB97-4', 'PRB97-5', 'PRB97-6', 'PRB97-7']) prods.push((await trx('catalog.products').insert({ tenant_id: T, brand_id, sku, nombre: `PRODUCTO ${sku}` }).returning(['id', 'sku']))[0]);
      const [P1, P2, SIN, NORMAL, IVA1, IVA2, XCAJA] = prods;
      const U = user.id, OTRO = '00000000-0000-4000-8000-0000000c0203';

      // ── La escena ──
      const prov = async (code, name) => (await trx('catalog.suppliers').insert({ tenant_id: T, code, name }).returning('id'))[0].id;
      const LINEA = await prov('PRB97L', 'LINEA DE PRUEBA'), UNO = await prov('PRB97A', 'PROVEEDOR UNO'), DOS = await prov('PRB97B', 'PROVEEDOR DOS');
      const SOLO97 = await prov('PRB97C', 'SOLO EN UNA'), CAMBIADO = await prov('PRB97D', 'EL DE ANTES'), PROPIA = await prov('PRB97P', 'LA PROPIA EMPRESA');
      await trx('catalog.products').whereIn('id', [P1.id, P2.id, SIN.id, IVA1.id, IVA2.id, XCAJA.id]).update({ supplier_id: LINEA });
      await trx('catalog.products').where({ id: NORMAL.id }).update({ supplier_id: UNO });
      const alm = async (code, suc) => (await trx('commercial.warehouses').insert({ tenant_id: T, code, name: `Prueba ${suc}`, kepler_code: suc }).returning('id'))[0].id;
      const W7 = await alm('97', '97'), W8 = await alm('98', '98');
      for (const suc of ['97', '98']) {
        for (const [c2, c3] of [['PRB97L', 'LINEA DE PRUEBA'], ['PRB97A', 'PROVEEDOR UNO'], ['PRB97B', 'PROVEEDOR DOS'], ['PRB97E', 'CON IMPUESTOS'], ['PRB97D', 'OTRA EMPRESA']]) await trx('kepler_ods.kdxd').insert({ sucursal: suc, c2, c3 });
        await trx('kepler_ods.kdxd').insert({ sucursal: suc, c2: 'PRB97P', c3: 'LA PROPIA EMPRESA', c10: 'PRB970101AA1' });
      }
      await trx('kepler_ods.kdxd').insert({ sucursal: '97', c2: 'PRB97C', c3: 'SOLO EN UNA' });
      await trx('fiscal.issuer_config').insert({ tenant_id: T, rfc: 'PRB970101AA1', tax_name: 'EMPRESA DE PRUEBA', regimen_fiscal: '612', cp: '00000', pac_provider: 'prueba', active: true, is_default: false });
      // La caja de 12, en la relación que el código prefiere.
      await trx.raw('DROP MATERIALIZED VIEW IF EXISTS analytics.mv_warehouse_box_factor CASCADE');
      await trx.raw('CREATE TABLE analytics.mv_warehouse_box_factor (tenant_id uuid, warehouse_id uuid, product_id uuid, box_factor numeric)');
      await trx.raw('GRANT SELECT ON analytics.mv_warehouse_box_factor TO app_runtime');
      for (const w of [W7, W8]) for (const p of prods) {
        await trx('analytics.mv_warehouse_box_factor').insert({ tenant_id: T, warehouse_id: w, product_id: p.id, box_factor: 12 });
        await trx('analytics.replenishment_plan').insert({ tenant_id: T, warehouse_id: w, product_id: p.id, caja_cost: p === XCAJA && w === W8 ? 0 : 1000, bf: 12 });
      }
      let n = 0;
      const documento = async (c4, code, nombre, fecha, renglones, suc = '97', extra = {}) => {
        const folio = `9${String(++n).padStart(6, '0')}`;
        const llave = { sucursal: suc, c1: suc, c2: 'X', c3: 'A', c4, c5: 1, c6: folio };
        await trx('kepler_ods.kdm1').insert({ ...llave, c9: fecha, c10: code, c32: nombre, c43: 'N', c42: 1000, ...extra });
        let i = 0;
        for (const [p, q, c] of renglones) await trx('kepler_ods.kdm2').insert({ ...llave, c7: ++i, c8: p.sku, c9: q, c11: 'PZA', c12: c, c13: q * c });
        return folio;
      };
      const comoDueno = async (fn) => { await trx.raw('RESET ROLE'); try { return await fn(); } finally { await trx.raw('SET LOCAL ROLE app_runtime'); } };
      await documento(20, 'PRB97A', 'PROVEEDOR UNO', dia(-20), [[P1, 24, 100]]);
      await documento(20, 'PRB97B', 'PROVEEDOR DOS', dia(-30), [[P1, 24, 90], [P2, 24, 50]]);
      // IVA1 delata al documento (50 → 58); IVA2 sólo viene ahí y nadie más lo contradice.
      await documento(20, 'PRB97E', 'CON IMPUESTOS', dia(-40), [[IVA1, 24, 50]]);
      await documento(20, 'PRB97E', 'CON IMPUESTOS', dia(-5), [[IVA1, 24, 58], [IVA2, 24, 58]]);
      // Capturado por caja: 1,000 donde la unidad cuesta 83.33. En la 98 la mesa no trae costo; en la 97 sí.
      await documento(20, 'PRB97A', 'PROVEEDOR UNO', dia(-12), [[XCAJA, 2, 1000]]);

      const tk = { run: (fn) => trx.transaction(fn) };
      const quien = { userId: U };
      const ctx = { requireTenantId: () => T, get: () => ({ userId: quien.userId, tenantId: T }) };
      const nada = () => undefined;
      const svc = new Servicio(tk, ctx, null, null, undefined, undefined);
      const api = new ComprarA(tk, ctx);
      for (const s of [svc, api]) s.logger = { log: nada, warn: nada, error: nada, debug: nada };
      const ren = (p, o = {}) => ({ product_id: p.id, supplier_id: LINEA, source_type: 'supplier', final_qty: 2, unit_cost: 1000, ...o });
      const de = (l) => ({ warehouse_id: W7, supplier_id: l[0].supplier_id, source_type: 'supplier', target_basis: 'max', lines: l });
      const elige = (p, s, costo, fuente = 'last_receipt', o = {}) => ren(p, { supplier_id: s, unit_cost: costo, supplier_cost_source: fuente, ...o });
      const crea = async (...docs) => { const r = await svc.createRequisitionBatch({ requisitions: docs, allow_duplicate: true }); return trx('commercial.purchase_requisitions').whereIn('folio', r.folios).orderBy('folio'); };
      const lineas = (id) => trx('commercial.purchase_requisition_lines').where({ requisition_id: id }).orderBy('final_qty');
      const cuantas = async () => Number((await trx('commercial.purchase_requisitions').where({ tenant_id: T }).count('* as c').first()).c);
      const rechaza = async (dice, ...docs) => {
        const antes = await cuantas(); let msg = null;
        try { await crea(...docs); } catch (e) { msg = `${e.getStatus?.() ?? 'sin código'} ${e.message}`; }
        const bien = !!msg && /^400 /.test(msg) && dice.test(msg) && (await cuantas()) === antes;
        return { bien, msg };
      };

      console.log('1) Control: sin la migración, y con la línea apagada, sale como siempre');
      await mig.down(trx);
      await trx.raw('SET LOCAL ROLE app_runtime');
      ok((await api.options({ items: [{ product_id: P1.id, warehouse_id: W7 }] })).enabled === false && (await api.lines()).available === false, 'sin la migración no ofrece nada y lo dice');
      let sin503 = null; try { await api.setLine(LINEA, true); } catch (e) { sin503 = e.getStatus?.(); }
      ok(sin503 === 503, 'sin la migración no se enciende: 503');
      const [c0] = await crea(de([ren(P1)]));
      ok(c0.supplier_id === LINEA && Number(c0.total_cost) === 2000, 'sin la migración se genera a la línea, con el costo de la mesa');
      ok((await svc.recalcularCostos(c0.id)).vigencia.vigente === true && (await svc.getRequisition(c0.id)).lines[0].costo_hoy === 1000, 'sin la migración, refrescar y abrir la ficha funcionan');
      ok(Array.isArray(await yaEnKepler.docsYaEnKepler(trx, T, c0.id)), 'sin la migración, el freno «ya está en Kepler» funciona');
      ok((await repoCal.leerRequisiciones(trx, { hoy: HOY, desde: dia(-5), codes: ['PRB97L'], fichas: [] })).length === 1, 'sin la migración, el Calendario cuenta la requisición');
      await comoDueno(() => mig.up(trx));
      const [c1] = await crea(de([ren(P1)]));
      const l1 = (await lineas(c1.id))[0];
      ok(l1.supplier_id === LINEA && Number(l1.unit_cost) === 1000 && l1.line_supplier_id === null && l1.supplier_choice === null, 'escenario 1: apagada, sale a la línea y no guarda elección');
      ok((await rechaza(/se apagó para esta línea/, de([elige(P1, UNO, 1200)]))).bien, '⛔ una elección con la línea apagada se rechaza, no se guarda callada');

      console.log('\n2) Encender (D60) y lo que ofrece');
      await api.setLine(LINEA, true);
      quien.userId = OTRO; await api.setLine(LINEA, true); quien.userId = U;
      const marca = await trx('commercial.purchase_open_supplier_lines').where({ tenant_id: T, supplier_id: LINEA });
      ok(marca.length === 1 && marca[0].enabled_by === U, 'encender dos veces deja una marca, la de quien la encendió primero');
      ok((await api.lines()).lines.some((x) => x.code === 'PRB97L' && x.enabled_at), 'la lista dice qué línea está encendida y desde cuándo');
      const of = await api.options({ items: [P1, P2, SIN, NORMAL, IVA1, IVA2].map((p) => ({ product_id: p.id, warehouse_id: W7 })) });
      const o = (p) => of.products.find((x) => x.product_id === p.id);
      ok(of.enabled && o(P1).proposed.code === 'PRB97A' && o(P1).proposed.reason === 'last_supplier', 'escenario 3: propone al último que entregó');
      ok([IVA1, IVA2].every((p) => o(p).options[0].cost.issue === 'looks_taxed'), '⛔ escenario 5: si el DOCUMENTO parece traer impuestos se frena también el producto que sólo viene ahí');
      const soloSin = await api.options({ items: [{ product_id: SIN.id, warehouse_id: W7 }] });
      ok(soloSin.suppliers.map((s) => s.name).join() === 'PROVEEDOR DOS,PROVEEDOR UNO' && soloSin.suppliers.every((s) => s.line_supplier_id === LINEA), `quien entrega la línea se ofrece aunque el producto no tenga entradas; sin ficha, no (${soloSin.suppliers.map((s) => s.name)})`);
      const xc = await api.options({ items: [W7, W8].map((w) => ({ product_id: XCAJA.id, warehouse_id: w })) });
      ok(xc.products.length === 2 && xc.products.every((p) => p.options[0].cost.issue === 'looks_other_unit'), '⛔ escenario 6: una entrada capturada por caja se frena también donde la mesa no trae costo');
      const costos = Object.fromEntries(o(P1).options.map((x) => [x.code, x.cost.box_cost]));
      ok(costos.PRB97A === 1200 && costos.PRB97B === 1080, `cada proveedor con SU costo por caja: 1,200 y 1,080 (${JSON.stringify(costos)})`);
      ok(o(SIN).proposed.code === null && o(SIN).proposed.reason === 'no_receipts' && !o(SIN).options.length, 'escenario 8: sin entradas no propone');
      ok(o(NORMAL) === undefined, 'el producto de otra línea no se ofrece');

      console.log('\n3) Generar');
      let r = await rechaza(/hay que elegir a quién se le compra/, de([ren(P1)]));
      ok(r.bien, `⛔ una pantalla vieja, sin elección: 400 y no se crea nada (${r.msg})`);
      ok((await rechaza(/Falta elegir proveedor/, { ...de([elige(P1, null, 1200)]), supplier_id: UNO })).bien, '⛔ sin proveedor elegido');
      ok((await rechaza(/no es el elegido en sus renglones/, { ...de([elige(P1, UNO, 1200)]), supplier_id: DOS })).bien, '⛔ el encabezado (lo que va a Kepler) con otro proveedor');
      ok((await rechaza(/un solo proveedor/, de([elige(P1, UNO, 1200), elige(P2, DOS, 600)]))).bien, '⛔ dos proveedores en una requisición');
      ok((await rechaza(/el costo cambió/, de([elige(P1, UNO, 1000)]))).bien, '⛔ el costo de la línea no pasa como el del elegido');
      ok((await rechaza(/el costo cambió/, de([elige(P1, UNO, undefined)]))).bien, '⛔ sin costo no pasa');
      r = await rechaza(/falta capturar el costo \(no ha entregado/, de([elige(P2, UNO, 600)]));
      ok(r.bien, `⛔ escenario 15: no toma el costo de otro proveedor (${r.msg})`);
      ok((await rechaza(/ya hay un costo de su última entrada/, de([elige(P1, UNO, 900, 'captured')]))).bien, '⛔ capturar no sirve para cambiar un costo que sí se conoce');
      ok((await rechaza(/mayor que cero/, de([elige(SIN, UNO, 0, 'captured')]))).bien, '⛔ costo capturado en cero');
      ok((await rechaza(/no está dado de alta en Kepler de Prueba 98/, { ...de([elige(SIN, SOLO97, 700, 'captured')]), warehouse_id: W8 })).bien, '⛔ escenario 7: proveedor sin alta en la sucursal, y dice cuál');
      ok((await crea(de([elige(SIN, SOLO97, 700, 'captured')]))).length === 1, 'control: el mismo proveedor donde sí está dado de alta, pasa');
      ok((await rechaza(/la orden saldría a otra empresa/, de([elige(SIN, CAMBIADO, 700, 'captured')]))).bien, '⛔ la clave es de otra empresa en esa sucursal');
      ok((await rechaza(/es la propia empresa/, de([elige(SIN, PROPIA, 700, 'captured')]))).bien, '⛔ comprarle a la propia empresa');

      // Escenario 4 y 16: tres renglones a dos proveedores y dos puntos de entrega.
      const lote = await crea(
        de([elige(P1, UNO, 1205, 'last_receipt', { final_qty: 2 }), elige(SIN, UNO, 333, 'captured', { final_qty: 3 }), ren(NORMAL, { supplier_id: UNO, final_qty: 4 })]),
        de([elige(P2, DOS, 600, 'last_receipt', { final_qty: 5 })]),
        { ...de([elige(P1, UNO, 1200, 'last_receipt', { final_qty: 1 })]), warehouse_id: W8 });
      ok(lote.length === 3 && lote.map((x) => Number(x.total_cost)).join() === '7399,3000,1200', `escenarios 4 y 16: una requisición por proveedor y punto, y la suma cuadra (${lote.map((x) => x.total_cost)})`);
      const RQ = lote[0].id;
      const [a, b, c] = await lineas(RQ);
      ok(a.supplier_id === UNO && a.line_supplier_id === LINEA && Number(a.unit_cost) === 1200, 'guarda al elegido, la línea y el costo del SERVIDOR (mandaron 1,205)');
      ok(a.supplier_choice.chosen.code === 'PRB97A' && a.supplier_choice.options.length === 2 && a.supplier_choice.proposed.code === 'PRB97A', 'D58: guarda qué eligió, qué se propuso y las opciones');
      ok(b.supplier_cost_source === 'captured' && Number(b.unit_cost) === 333, 'el costo capturado se guarda como capturado');
      ok(c.line_supplier_id === null && Number(c.unit_cost) === 1000, 'el producto de otra línea, en la misma requisición, queda como siempre');
      let doble = null;
      try { await svc.createRequisitionBatch({ requisitions: [de([elige(P2, DOS, 600, 'last_receipt', { final_qty: 5 })])] }); } catch (e) { doble = e.getStatus?.(); }
      ok(doble === 409, `escenario 11: el mismo pedido otra vez, 409 (${doble})`);
      const suc = await trx.transaction((sp) => svc.insertRequisition(sp, T, de([ren(P1)]), { deSucursal: true }));
      ok(!!suc.id, 'lo que manda una sucursal desde Autoabasto sigue saliendo a la línea');

      console.log('\n3b) El costo capturado se propone 30 días, y la última entrada se enseña (Edgar, 2026-12-29)');
      await trx.raw('SAVEPOINT recuerda');
      const recuerda = async (p = SIN) => (await api.options({ items: [{ product_id: p.id, warehouse_id: W7 }] })).products[0].captured;
      const teclea = async (costo) => (await crea(de([elige(SIN, UNO, costo, 'captured')])))[0].id;
      const envejece = (id, d) => comoDueno(() => trx.raw(`UPDATE commercial.purchase_requisition_lines SET supplier_choice = jsonb_set(supplier_choice, '{captured,on}', to_jsonb(?::text)) WHERE requisition_id = ?`, [dia(d), id]));
      const m = await recuerda();
      const deUno = (xs) => xs.find((x) => x.supplier_id === UNO);
      ok(m.length === 2 && deUno(m).box_cost === 333 && deUno(m).date === HOY && !!deUno(m).by && !('by_id' in deUno(m)), `propone lo capturado, uno por proveedor, con su fecha y quién (${JSON.stringify(m)})`);
      ok((await recuerda(P2)).length === 0, 'control: el producto que nadie capturó no propone nada');
      ok((await rechaza(/falta capturar el costo/, de([elige(SIN, UNO, 333)]))).bien, '⛔ lo recordado no pasa solo: sin capturarlo o confirmarlo no se genera');
      const vieja = await teclea(350);
      ok(deUno(await recuerda()).box_cost === 350, 'el último que se tecleó gana');
      await envejece(vieja, -30);
      ok(deUno(await recuerda())?.date === dia(-30), 'a los 30 días todavía se propone');
      const otra = await teclea(350);
      ok((await lineas(otra))[0].supplier_choice.captured.on === dia(-30), '⛔ confirmarlo no lo rejuvenece: conserva la fecha en que se tecleó');
      await envejece(otra, -31);
      ok(!deUno(await recuerda()), '⛔ a los 31 ya no se propone, ni regresa el anterior');
      const nuevo = await teclea(360);
      ok(deUno(await recuerda()).box_cost === 360 && deUno(await recuerda()).date === HOY, 'uno distinto empieza de nuevo, con la fecha de hoy');
      await trx('commercial.purchase_requisitions').where({ id: nuevo }).update({ estado: 'cancelled' });
      ok(deUno(await recuerda())?.box_cost !== 360, '⛔ el de una requisición cancelada no se propone');
      await teclea(370);
      await comoDueno(() => documento(20, 'PRB97A', 'PROVEEDOR UNO', dia(-1), [[SIN, 24, 31]]));
      const conEntrada = (await api.options({ items: [{ product_id: SIN.id, warehouse_id: W7 }] })).products[0].options.find((x) => x.code === 'PRB97A');
      ok(conEntrada.cost.status === 'ok' && conEntrada.cost.box_cost === 372, 'con una entrada buena manda la entrada: 31 × 12 = 372');
      ok(o(IVA1).options[0].cost.last_box_cost === 696, 'la que parece traer impuestos se enseña de referencia: 58 × 12 = 696');
      ok(xc.products.every((p) => p.options[0].cost.last_box_cost === null), '⛔ la que está en otra unidad no se enseña como costo por caja');
      await trx.raw('ROLLBACK TO SAVEPOINT recuerda');

      console.log('\n4) El costo de hoy es el del elegido (escenario 9)');
      await comoDueno(() => trx('analytics.replenishment_plan').where({ tenant_id: T }).whereIn('product_id', [P1.id, SIN.id]).update({ caja_cost: 1100 }));
      let v = (await svc.getRequisition(RQ));
      ok(v.vigencia.vigente === true && v.vigencia.sin_medir === 1, `se movió el costo de la línea y no hay aviso; el capturado no se mide (${JSON.stringify(v.vigencia)})`);
      const hoyDe = (x, p) => x.lines.find((l) => l.product_id === p.id);
      ok(hoyDe(v, P1).costo_hoy === 1200 && hoyDe(v, SIN).costo_hoy === null && hoyDe(v, NORMAL).costo_hoy === 1000, 'la ficha: el del elegido, «no medido» en el capturado y el del plan en el normal');
      await svc.recalcularCostos(RQ);
      ok((await lineas(RQ)).map((l) => Number(l.unit_cost)).join() === '1200,333,1000', 'refrescar no borra el costo del elegido ni el capturado');
      await comoDueno(() => documento(20, 'PRB97A', 'PROVEEDOR UNO', dia(-1), [[P1, 24, 150]]));
      let freno = null; try { await svc.approve(RQ, false); } catch (e) { freno = e.message; }
      ok(/1 de 2 renglones ya no tienen el costo de hoy/.test(freno || ''), `el elegido subió de precio: aprobar se detiene (${freno})`);
      await svc.recalcularCostos(RQ);
      const tras = await trx('commercial.purchase_requisitions').where({ id: RQ }).first();
      ok((await lineas(RQ)).map((l) => Number(l.unit_cost)).join() === '1800,333,1000' && Number(tras.total_cost) === 8599, `refrescar trae el nuevo del elegido, 150 × 12 = 1,800, y la suma cuadra (${tras.total_cost})`);
      ok((await svc.approve(RQ, false)).estado === 'approved', 'y entonces se aprueba');

      console.log('\n5) «Ya está en Kepler» por la línea y por el elegido (escenario 10)');
      const yaDocs = async () => (await yaEnKepler.docsYaEnKepler(trx, T, RQ)).map((d) => d.folio);
      ok((await yaDocs()).length === 0, 'control: sin documento en Kepler no frena');
      await comoDueno(() => documento(35, 'PRB97B', 'PROVEEDOR DOS', dia(0), [[P1, 1, 100]]));
      ok((await yaDocs()).length === 0, 'control: una orden a un tercero no frena');
      const porClave = await comoDueno(() => documento(35, 'PRB97L', 'NOMBRE RECORTADO', dia(0), [[P1, 1, 100]]));
      ok((await yaDocs()).join() === porClave, '⛔ una orden a mano con la CLAVE de la línea frena');
      const porNombre = await comoDueno(() => documento(35, 'PRB97Z', 'LINEA DE PRUEBA', dia(0), [[P1, 1, 100]]));
      ok((await yaDocs()).sort().join() === [porClave, porNombre].sort().join(), '⛔ y con otra clave pero el NOMBRE de la línea también');
      const aUno = await comoDueno(() => documento(35, 'PRB97A', 'PROVEEDOR UNO', dia(0), [[P1, 1, 100]]));
      ok((await yaDocs()).sort().join() === [porClave, porNombre, aUno].sort().join(), '⛔ y a nombre del elegido también');

      console.log('\n6) El Calendario (D63) y apagar (escenario 13)');
      const cal = async (codes) => (await repoCal.leerRequisiciones(trx, { hoy: HOY, desde: dia(-5), codes, fichas: [] })).map((f) => `${f.supplier_code}/${f.plaza}`).sort().join();
      ok(await cal(['PRB97B']) === 'PRB97B/97', 'la compra atiende al proveedor elegido');
      await trx('commercial.purchase_requisitions').whereIn('id', [c0.id, c1.id, suc.id]).update({ estado: 'cancelled' });
      ok(await cal(['PRB97L']) === 'PRB97L/97,PRB97L/98', `y a la línea, en cada sucursal (${await cal(['PRB97L'])})`);
      await api.setLine(LINEA, false); await api.setLine(LINEA, false);
      ok((await api.options({ items: [{ product_id: P1.id, warehouse_id: W7 }] })).enabled === false, 'apagada, ya no ofrece');
      v = await svc.getRequisition(RQ);
      ok(v.supplier_id === UNO && hoyDe(v, P1).costo_hoy === 1800, 'la requisición viva conserva su proveedor y su costo');
      const [nueva] = await crea(de([ren(P1)]));
      ok(nueva.supplier_id === LINEA, 'y la nueva sale a la línea');

      console.log('\n7) El seguimiento (escenario 14): la entrada llega de un tercero');
      const flujo = new Flujo(tk, ctx, { readParam: async () => null });
      const pedida = async () => { const [r] = await crea({ ...de([ren(NORMAL, { supplier_id: UNO })]), warehouse_id: W8 }); return r; };
      const sigue = async (r) => (await flujo.flow({ dias: 7 })).requisiciones.find((x) => x.folio === r.folio);
      // La cadena de Kepler: la orden ← el vale ← la orden de entrada ← la entrada.
      const recibe = (oc, code, nombre, p, monto) => comoDueno(async () => {
        const vale = await documento(37, code, nombre, dia(0), [], '98', { c39: oc });
        const entrada = await documento(40, code, nombre, dia(0), [], '98', { c39: vale });
        return documento(20, code, nombre, dia(0), [[p, 24, 100]], '98', { c39: entrada, c16: monto });
      });
      const rqT = await pedida();
      const ocT = await comoDueno(() => documento(35, 'PRB97A', 'PROVEEDOR UNO', dia(0), [[NORMAL, 24, 100]], '98', { c16: 2400 }));
      let s = await sigue(rqT);
      ok(s?.oc?.folio === ocT && s.etapa === 'en_oc' && s.entrada_de_otro === null, `control: con la orden y sin entrada no avisa (${s?.etapa})`);
      await recibe(ocT, 'PRB97E', 'CON IMPUESTOS', P1, 999);
      s = await sigue(rqT);
      ok(s.etapa === 'en_oc' && s.entrada_de_otro === null, '⛔ una entrada ajena que sólo comparte el folio no se avisa');
      await recibe(ocT, 'PRB97B', 'PROVEEDOR DOS', NORMAL, 1800);
      s = await sigue(rqT);
      ok(s.entrada_de_otro?.proveedores.join() === 'PROVEEDOR DOS' && s.entrada_de_otro.n === 1 && s.entrada_de_otro.monto === 1800, 'la del tercero se avisa, con su nombre y su importe');
      ok(s.etapa === 'con_entrada' && s.entrada === null && /llegó a nombre de PROVEEDOR DOS/.test(s.motivo), 'ya no dice «sin entrada», y no cuenta como surtido');
      await recibe(ocT, 'PRB97A', 'PROVEEDOR UNO', NORMAL, 600);
      s = await sigue(rqT);
      ok(s.entrada?.surtido_pct === 25 && s.entrada_de_otro?.monto === 1800, 'lo que sí entregó el pedido se cuenta aparte: 600 de 2,400');
      throw new Error('__ROLLBACK__');
    });
  } catch (e) {
    if (e.message !== '__ROLLBACK__') { fail++; console.log('  ✗ la prueba se cayó:', e.stack?.slice(0, 900)); }
  } finally { await knex.destroy(); }
  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : pass ? 0 : 2);
})();
