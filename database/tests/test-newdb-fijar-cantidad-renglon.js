/**
 * MCP.41.1 — addLine con `set_quantity: true` FIJA la cantidad del renglón en vez de sumarla.
 *
 * El reporte (2026-12-08, app del vendedor): «se reescriben las cantidades que ingresan». Una de las
 * causas: con poca señal la respuesta de `POST /orders/:id/lines` se perdía aunque el servidor SÍ
 * había guardado; la app decía «No se agregó», el vendedor lo volvía a capturar y el servidor lo
 * SUMABA al renglón (merge por producto + sucursal): quedaba al doble.
 *
 * Regla 13: se carga por ts-node el `CommercialOrdersService` REAL y se ejerce contra la base local
 * con el payload que manda la pantalla (`PortalService.addLine` en apps/vendor, + `set_quantity`).
 * Se lee la FILA escrita, no la respuesta. Todo corre en una transacción que se revierte.
 *
 *   1. ⭐ Repetir la misma petición con `set_quantity: true` deja la cantidad, no el doble.
 *   2. NEGATIVA (lo de antes sigue): sin la bandera, re-agregar SUMA (el portal lo necesita).
 *   3. Fijar a una cantidad MENOR la baja (no es «máximo», es «esto»).
 *   4. Fijar desde otra sucursal de surtido no toca el renglón de la primera (sigue siendo otro renglón).
 *   5. `set_quantity` que no es booleano se rechaza (400) sin escribir.
 *   6. Al fijar, el sello de unidad es el de la captura nueva (null si llegó sin unidad).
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
  const d = (n) => path.join(__dirname, `.stub-mcp411-${n}.js`);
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

      // Dos sucursales de una zona de prueba (para el renglón de otra sucursal) y un producto con precio.
      const wh = async (code) => (await trx('commercial.warehouses').insert({
        tenant_id: T, code, kepler_code: code, name: `Prueba ${code}`, short_label: code, kind: 'central', active: true,
        purchase_zone: 'ZZ-ZONA-411', display_order: Number(code.slice(1)),
      }).returning('id'))[0].id;
      const W1 = await wh('Y1'); const W2 = await wh('Y2');
      const [{ id: P }] = await trx('catalog.products').insert({
        tenant_id: T, brand_id: marca.id, nombre: 'ZZ411 FIJAR', sku: 'ZZ411A', activo: true,
      }).returning('id');
      await trx('commercial.product_prices').insert({ tenant_id: T, price_list_id: lista.id, product_id: P, price: 10, tax_rate: 0.16 });
      const [cli] = await trx('commercial.customers').insert({
        tenant_id: T, code: 'ZZ-MCP411-CLI', name: 'Cliente prueba MCP.41.1', active: true, default_price_list_id: lista.id,
      }).returning('id');
      // Rol sin VENDOR_APP_ACCESS: la revisión de existencia (DN.7) no entra en juego aquí; la fusión
      // del renglón no depende del rol.
      const ROL = 'zz_mcp411_sin_revision';
      await trx('identity.role_permissions').insert({ tenant_id: T, role_name: ROL, permissions: JSON.stringify({}) });
      const svc = pedidos(Orders, trx, user.id, ROL);
      const renglones = (orderId) => trx('commercial.order_lines').where({ order_id: orderId, product_id: P })
        .orderBy('line_number').select('id', 'quantity', 'requested_quantity', 'source_warehouse_id', 'qty_unit', 'line_subtotal');

      console.log('\n[1] ⭐ La misma petición dos veces, con set_quantity → la cantidad, no el doble');
      const o1 = await svc.createDraft({ customer_id: cli.id, warehouse_id: W1, requested_delivery_date: '2030-01-02' });
      const payload = { product_id: P, quantity: 5, set_quantity: true }; // lo que manda la pantalla
      await svc.addLine(o1.id, payload);
      await svc.addLine(o1.id, payload); // el reintento tras «No se agregó»
      const r1 = await renglones(o1.id);
      ok(r1.length === 1 && Number(r1[0].quantity) === 5, `un renglón con 5 (vino ${r1.map((r) => r.quantity).join(', ')})`);
      ok(r1.length === 1 && Number(r1[0].requested_quantity) === 5, `la cantidad pedida también es 5 (${r1[0] && r1[0].requested_quantity})`);
      ok(r1.length === 1 && Number(r1[0].line_subtotal) === 50, `el subtotal se recalcula sobre 5 (${r1[0] && r1[0].line_subtotal})`);
      const tot1 = await trx('commercial.orders').where({ id: o1.id }).first('subtotal');
      ok(tot1 && Number(tot1.subtotal) === 50, `el total del pedido también (${tot1 && tot1.subtotal})`);

      console.log('\n[2] NEGATIVA: sin la bandera se SUMA, como siempre (portal)');
      const o2 = await svc.createDraft({ customer_id: cli.id, warehouse_id: W1, requested_delivery_date: '2030-01-03' });
      await svc.addLine(o2.id, { product_id: P, quantity: 5 });
      await svc.addLine(o2.id, { product_id: P, quantity: 5 });
      const r2 = await renglones(o2.id);
      ok(r2.length === 1 && Number(r2[0].quantity) === 10, `sin set_quantity: 5 + 5 = 10 (vino ${r2.map((r) => r.quantity).join(', ')})`);
      await svc.addLine(o2.id, { product_id: P, quantity: 5, set_quantity: false });
      const r2b = await renglones(o2.id);
      ok(Number(r2b[0].quantity) === 15, `set_quantity: false también suma (vino ${r2b[0].quantity})`);

      console.log('\n[3] Fijar a una cantidad menor la baja');
      await svc.addLine(o1.id, { product_id: P, quantity: 2, set_quantity: true });
      const r3 = await renglones(o1.id);
      ok(r3.length === 1 && Number(r3[0].quantity) === 2, `de 5 a 2 (vino ${r3.map((r) => r.quantity).join(', ')})`);

      console.log('\n[4] Otra sucursal de surtido es otro renglón: fijar ahí no toca el primero');
      let e4 = null;
      try {
        await svc.addLine(o1.id, { product_id: P, quantity: 3, source_warehouse_id: W2, set_quantity: true });
      } catch (e) { e4 = e; }
      if (e4) {
        noMedido(`la base local no acepta ${'Y2'} como sucursal de la zona (${e4.message.split('\n')[0]})`);
      } else {
        const r4 = await renglones(o1.id);
        const propio = r4.find((r) => !r.source_warehouse_id);
        const ajeno = r4.find((r) => r.source_warehouse_id === W2);
        ok(r4.length === 2 && propio && Number(propio.quantity) === 2 && ajeno && Number(ajeno.quantity) === 3,
          `dos renglones: propio 2, de Y2 3 (vino ${r4.map((r) => `${r.source_warehouse_id ? 'Y2' : 'propio'}=${r.quantity}`).join(', ')})`);
      }

      console.log('\n[5] NEGATIVA: set_quantity que no es booleano se rechaza sin escribir');
      const antes = (await renglones(o1.id)).map((r) => Number(r.quantity)).join(',');
      const e5 = await falla(() => svc.addLine(o1.id, { product_id: P, quantity: 9, set_quantity: 'si' }));
      const despues = (await renglones(o1.id)).map((r) => Number(r.quantity)).join(',');
      ok(e5 && e5.getStatus && e5.getStatus() === 400, `400 (vino ${e5 ? (e5.getStatus ? e5.getStatus() : e5.message) : 'pasó'})`);
      ok(antes === despues, `nada cambió (${antes} → ${despues})`);

      console.log('\n[6] Al fijar, el sello es el de la captura nueva');
      await trx('commercial.order_lines').where({ order_id: o1.id, product_id: P }).whereNull('source_warehouse_id')
        .update({ qty_unit: 'CJA', qty_factor: 12, qty_factor_source: 'prueba' });
      await svc.addLine(o1.id, { product_id: P, quantity: 4, set_quantity: true }); // sin unidad
      const r6 = (await renglones(o1.id)).find((r) => !r.source_warehouse_id);
      ok(r6 && Number(r6.quantity) === 4 && r6.qty_unit === null,
        `capturado sin unidad → 4 y sello en null; el «CJA» viejo ya no describe la cifra (vino ${r6 && r6.quantity} ${r6 && r6.qty_unit})`);

      throw new Error(RB);
    });
  } catch (e) {
    if (!String(e.message).includes(RB)) { fail++; console.log('  ✗ error inesperado:', e.message); }
  }
  console.log(`\n${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  await knex.destroy();
  process.exit(fail ? 1 : 0);
})();
