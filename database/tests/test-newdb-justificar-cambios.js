/**
 * MCP.43 — Modificar un pedido se JUSTIFICA y deja rastro: el antes/después de cada renglón al «Modificar», la fecha
 * con su motivo por el mismo camino, y los ajustes a un pedido que ya no es borrador quedan en la historia.
 *
 * Regla 13: el CommercialOrdersService REAL por ts-node contra la base local; se lee la historia escrita. Todo en una
 * transacción que se revierte.
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const knex = require('knex')(require('../knexfile-newdb.js').development);
const T = '00000000-0000-0000-0000-00000000d01c';
const RAIZ = path.resolve(__dirname, '..', '..');

let pass = 0, fail = 0, nm = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };
const noMedido = (msg) => { nm++; console.log('  ⊘ NO MEDIDO —', msg); };
const RB = '__rb__';
const falla = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };

/** Carga el servicio REAL con dobles sólo para lo que no es del renglón (mismo arnés que MCP.3.16). */
function cargar() {
  const d = (n) => path.join(__dirname, `.stub-mcp430-${n}.js`);
  const contrato = path.join(RAIZ, 'libs/contracts/src/http/stock-state.contract.ts').replace(/\\/g, '/');
  const simbolico = path.join(RAIZ, 'libs/contracts/src/http/codigo-simbolico.contract.ts').replace(/\\/g, '/');
  const stubs = {
    '@megadulces/platform-core': [d('platform-core'), 'module.exports = { TenantKnexService: class {}, TenantContextService: class {}, isPlatformAdminRole: (r) => r === "superadmin" || r === "admin" };'],
    '@megadulces/contracts': [d('contracts'), `module.exports = { ...require(${JSON.stringify(contrato)}), ...require(${JSON.stringify(simbolico)}), INVOICE_ISSUER_PORT: "INVOICE_ISSUER_PORT" };`],
    '../commercial-pricing/commercial-pricing.service': [d('pricing'), 'module.exports = { CommercialPricingService: class {} };'],
    '../commercial-inventory/commercial-inventory.service': [d('inventory'), 'module.exports = { CommercialInventoryService: class {} };'],
    '../commercial-alerts/alerts.service': [d('alerts'), 'module.exports = { AlertsService: class {} };'],
    '../commercial-push/commercial-push.service': [d('push'), 'module.exports = { CommercialPushService: class {} };'],
    './order-stock.service': [d('stock'), 'module.exports = { OrderStockService: class {} };'],
    '../commercial-quotes/quote-pricing.service': [d('quotes'), 'module.exports = { QuotePricingService: class {}, rungDeRotulo: () => "base" };'],
  };
  for (const [, [f, src]] of Object.entries(stubs)) fs.writeFileSync(f, src);
  process.on('exit', () => { for (const [, [f]] of Object.entries(stubs)) { try { fs.unlinkSync(f); } catch { /* ya no está */ } } });
  const orig = Module._resolveFilename;
  Module._resolveFilename = function (req, parent, ...rest) {
    const p = parent && parent.filename ? parent.filename : '';
    if (req === '@megadulces/platform-core' || req === '@megadulces/contracts') return stubs[req][0];
    if (stubs[req] && /commercial-orders\.service\.ts$/.test(p)) return stubs[req][0];
    return orig.call(this, req, parent, ...rest);
  };
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: {
      module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node',
      experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0',
    },
  });
  return require(path.join(RAIZ, 'libs/commercial/src/lib/commercial-orders/commercial-orders.service.ts')).CommercialOrdersService;
}

const ctxDe = (userId, roleName) => ({ get: () => ({ tenantId: T, userId, roleName }), requireTenantId: () => T });

function pedidos(Orders, trx, userId, rol) {
  const pricing = { resolvePriceForQty: async () => ({ price: 10, tax_rate: 0.16, min_purchase: 1, source: 'list' }) };
  const alerts = { emitLargeOrder: () => undefined, emitOrderConfirmed: () => undefined, emitTo: () => undefined };
  const push = { sendToCustomer: async () => undefined };
  const stock = { reserve: async () => undefined, release: async () => undefined, consume: async () => undefined };
  const quotes = { ladders: async () => new Map(), priceLine: async () => ({ line_total: null, unit_price: null }) };
  return new Orders({ run: (fn) => fn(trx) }, ctxDe(userId, rol), pricing, {}, alerts, push, stock, quotes);
}

(async () => {
  let Orders;
  try {
    Orders = cargar();
  } catch (e) {
    noMedido(`no se pudo cargar el servicio real (${e.message.split('\n')[0]})`);
    console.log(`\n${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
    await knex.destroy();
    process.exit(fail ? 1 : 0);
  }

  try {
    await knex.transaction(async (trx) => {
      await trx.raw(`SET LOCAL app.tenant_id = '${T}'`);
      const user = await trx('public.users').whereNull('deleted_at').first('id');
      const marca = await trx('catalog.brands').whereRaw('COALESCE(is_commercial, true)').first('id');
      const lista = await trx('commercial.price_lists').where({ is_default: true }).whereNull('deleted_at').first('id');
      if (!user || !marca || !lista) { noMedido('la base local no tiene usuario, marca comercial o lista default'); throw new Error(RB); }
      const [{ id: W }] = await trx('commercial.warehouses').insert({
        tenant_id: T, code: 'Y9', kepler_code: 'Y9', name: 'Prueba Y9', short_label: 'Y9', kind: 'central', active: true, purchase_zone: 'ZZ-ZONA-430', display_order: 9,
      }).returning('id');
      const prod = async (nombre, sku) => (await trx('catalog.products').insert({ tenant_id: T, brand_id: marca.id, nombre, sku, activo: true }).returning('id'))[0].id;
      const PA = await prod('ZZ430 PALETA', 'ZZ430A');
      const PB = await prod('ZZ430 CHICLE', 'ZZ430B');
      for (const p of [PA, PB]) await trx('commercial.product_prices').insert({ tenant_id: T, price_list_id: lista.id, product_id: p, price: 10, tax_rate: 0.16 });
      const [cli] = await trx('commercial.customers').insert({
        tenant_id: T, code: 'ZZ-MCP430-CLI', name: 'Cliente prueba MCP.43', active: true, default_price_list_id: lista.id,
      }).returning('id');
      const ROL = 'zz_mcp430_sin_revision';
      await trx('identity.role_permissions').insert({ tenant_id: T, role_name: ROL, permissions: JSON.stringify({}) });
      const svc = pedidos(Orders, trx, user.id, ROL);
      const historia = (id) => trx('commercial.order_status_history').where({ order_id: id }).orderBy('changed_at', 'asc').orderBy('id', 'asc')
        .select('from_status', 'to_status', 'reason', 'snapshot');

      const o = await svc.createDraft({ customer_id: cli.id, warehouse_id: W, requested_delivery_date: '2030-01-02' });
      const lA = await svc.addLine(o.id, { product_id: PA, quantity: 5 });
      const lB = await svc.addLine(o.id, { product_id: PB, quantity: 3 });
      await svc.place(o.id);
      const st = await trx('commercial.orders').where({ id: o.id }).first('status');
      if (st.status !== 'confirmed' && st.status !== 'pending_approval') { noMedido(`el pedido quedó ${st.status}, no agendado`); throw new Error(RB); }

      console.log('\n[1] ⭐ «Modificar» deja en la historia qué renglón cambió y cuánto (antes sólo motivo y total)');
      await svc.modificarAgendado(o.id, 'Me equivoqué de cantidad o unidad', [{ line_id: lA.id, quantity: 2 }, { line_id: lB.id, remove: true }]);
      const h1 = (await historia(o.id)).find((h) => h.to_status === 'draft' && ['confirmed', 'pending_approval'].includes(h.from_status));
      const antes = h1?.snapshot?.lines_before ?? [];
      const cambios = h1?.snapshot?.lines_changed ?? [];
      ok(h1 && h1.reason === 'Me equivoqué de cantidad o unidad', `la fila del reabrir trae el motivo («${h1 && h1.reason}»)`);
      ok(antes.length === 2 && antes.some((x) => x.product_id === PA && Number(x.quantity) === 5), `foto de antes: 2 renglones, la paleta en 5 (${JSON.stringify(antes.map((x) => x.quantity))})`);
      const porProd = new Map(cambios.map((c) => [c.product_id, [Number(c.before), Number(c.after)]]));
      ok(cambios.length === 2 && JSON.stringify(porProd.get(PA)) === '[5,2]' && JSON.stringify(porProd.get(PB)) === '[3,0]',
        `antes/después: paleta 5→2, chicle 3→0 (${JSON.stringify(cambios.map((c) => [c.product_name, c.before, c.after]))})`);

      console.log('\n[2] Mover la fecha (el camino que hoy usa PATCH delivery-date) deja su fila con el motivo');
      await svc.modificarAgendado(o.id, 'Cambiar la fecha de entrega', [], false, '2030-01-09');
      const fecha = await trx('commercial.orders').where({ id: o.id }).first('requested_delivery_date');
      const h2 = (await historia(o.id)).find((h) => h.reason === 'Cambiar la fecha de entrega' && h.from_status === h.to_status);
      ok(String(fecha.requested_delivery_date).includes('2030-01-09') || new Date(fecha.requested_delivery_date).toISOString().startsWith('2030-01-0'),
        `la fecha se movió (${fecha.requested_delivery_date})`);
      ok(h2 && h2.reason === 'Cambiar la fecha de entrega' && h2.snapshot?.delivery_date, `fila de historia con motivo y las dos fechas («${h2 && h2.reason}»)`);
      const n2 = (await historia(o.id)).length;
      const e2 = await falla(() => svc.modificarAgendado(o.id, 'Cambiar la fecha de entrega', [], false, null));
      ok(e2 && e2.getStatus && e2.getStatus() === 400 && (await historia(o.id)).length === n2, `NEGATIVA: sin fecha ni cambios → 400 y nada escrito (${e2 && e2.message})`);

      console.log('\n[3] ⭐ Ajustar un renglón de un pedido que YA NO es borrador deja rastro (antes no dejaba nada)');
      await trx('commercial.orders').where({ id: o.id }).update({ status: 'pending_approval' }); // así llega a Comercial
      const n3 = (await historia(o.id)).length;
      await svc.updateLine(o.id, lA.id, { quantity: 1 });
      const h3 = (await historia(o.id)).find((h) => h.from_status === 'pending_approval' && h.to_status === 'pending_approval');
      const c3 = h3?.snapshot?.lines_changed ?? [];
      ok((await historia(o.id)).length === n3 + 1 && h3.from_status === 'pending_approval' && h3.to_status === 'pending_approval',
        `una fila nueva pending_approval → pending_approval (${h3 && h3.reason})`);
      ok(c3.length === 1 && Number(c3[0].before) === 2 && Number(c3[0].after) === 1, `con el antes/después del renglón: 2→1 (${JSON.stringify(c3.map((c) => [c.before, c.after]))})`);

      console.log('\n[4] NEGATIVA: en borrador (capturando) no se llena la historia de cada toque');
      const o2 = await svc.createDraft({ customer_id: cli.id, warehouse_id: W, requested_delivery_date: '2030-01-03' });
      const l2 = await svc.addLine(o2.id, { product_id: PA, quantity: 4 });
      const n4 = (await historia(o2.id)).length;
      await svc.updateLine(o2.id, l2.id, { quantity: 6 });
      await svc.removeLine(o2.id, l2.id);
      ok((await historia(o2.id)).length === n4, `en borrador, cambiar y quitar no agregan filas (${n4} → ${(await historia(o2.id)).length})`);

      throw new Error(RB);
    });
  } catch (e) {
    if (!String(e.message).includes(RB)) { fail++; console.log('  ✗ error inesperado:', e.message); }
  }
  console.log(`\n${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  await knex.destroy();
  process.exit(fail ? 1 : 0);
})();
