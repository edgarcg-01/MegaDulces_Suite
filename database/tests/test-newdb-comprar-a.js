/**
 * `[PQ.203]` COMPRARLE A QUIEN ENTREGA — corre el SQL REAL de `comprar-a.lectura.ts` y las reglas de `comprar-a.ts`,
 * y la migración `20261224123413` (dos veces y de regreso).
 *
 * ESCRIBE con ROLLBACK, sólo contra una base LOCAL (el CI): documentos `X-A-20` sintéticos en la sucursal `97`, con
 * proveedores propios. Lee con el rol de la app (`app_runtime`), no como superusuario (ley 8). Los valores esperados
 * salen de los documentos sembrados, a mano.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

const T = '00000000-0000-0000-0000-00000000d01c';
const T2 = '00000000-0000-4000-8000-0000000c0203';
const U = '00000000-0000-4000-8000-0000000c0204';
const SUC = '97';
const HOY = '2026-12-24';
let pass = 0, fail = 0, nm = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

const { classify } = require('./_lib/assert-safe-target');
// La del dueño: corre la migración. La lectura baja sola a `app_runtime`.
const url = process.env.DATABASE_URL_NEW || null;

(async () => {
  console.log('\n[PQ.203] Comprarle a quien de verdad entrega\n');
  const kind = classify(url).kind;
  if (kind !== 'local') { noMedido(`destino ${kind}: escribe (con ROLLBACK), sólo corre contra una base local`); process.exit(2); }

  let reglas, lectura;
  try {
    require('ts-node').register({ transpileOnly: true, skipProject: true,
      compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', esModuleInterop: true, ignoreDeprecations: '6.0' } });
    const dir = '../../libs/commercial/src/lib/commercial-replenishment';
    reglas = require(path.resolve(__dirname, dir, 'comprar-a.ts'));
    lectura = require(path.resolve(__dirname, dir, 'comprar-a.lectura.ts'));
  } catch (e) { noMedido(`no se pudo cargar el módulo con ts-node: ${e.message}`); process.exit(2); }
  const mig = require('../migrations-newdb/20261224123413_pq203_comprar_a_quien_entrega.js');

  const knex = require('knex')({ client: 'pg', connection: url });
  try {
    await knex.transaction(async (trx) => {
      const rechaza = async (fn) => {
        await trx.raw('SAVEPOINT s');
        try { await fn(); await trx.raw('RELEASE SAVEPOINT s'); return null; }
        catch (e) { await trx.raw('ROLLBACK TO SAVEPOINT s'); return e.constraint || e.code; }
      };
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);

      console.log('1) La migración');
      await mig.up(trx); await mig.up(trx);
      ok(true, 'corre dos veces');

      const faltan = (await trx.raw(`SELECT x FROM unnest(ARRAY['analytics.erp_goods_receipts','analytics.erp_goods_receipt_lines','kepler_ods.kdxd','kepler_ods.kdm2']) x WHERE to_regclass(x) IS NULL`)).rows;
      if (faltan.length) { noMedido(`la base no trae ${faltan.map((f) => f.x).join(', ')}`); throw new Error('__ROLLBACK__'); }

      const prov = async (code, name, tenant = T) => (await trx('catalog.suppliers').insert({ tenant_id: tenant, code, name }).returning('id'))[0].id;
      const LINEA = await prov('PRB97L', 'LINEA DE PRUEBA');
      const UNO = await prov('PRB97A', 'PROVEEDOR UNO');
      const prods = (await trx.raw(`SELECT id, btrim(sku) sku FROM catalog.products WHERE tenant_id = ? AND btrim(COALESCE(sku,'')) <> '' AND deleted_at IS NULL ORDER BY id LIMIT 3`, [T])).rows;
      if (prods.length < 3) { noMedido('la base sembrada no trae tres productos con clave'); throw new Error('__ROLLBACK__'); }
      const [P1, P2, AJENO] = prods;
      await trx('catalog.products').whereIn('id', [P1.id, P2.id]).update({ supplier_id: LINEA });
      await trx('catalog.products').where({ id: AJENO.id }).update({ supplier_id: UNO });
      for (const [c2, c3] of [['PRB97L', 'LINEA DE PRUEBA'], ['PRB97A', 'PROVEEDOR UNO'], ['PRB97B', 'EL NUEVO DUEÑO']])
        await trx('kepler_ods.kdxd').insert({ sucursal: SUC, c2, c3 });

      let n = 0;
      /** renglones: [producto, cantidad base, costo base, rótulo] */
      const entra = async (fecha, code, nombre, renglones, extra = {}) => {
        const folio = `9${String(++n).padStart(6, '0')}`;
        const llave = { sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 20, c5: 1, c6: folio };
        await trx('kepler_ods.kdm1').insert({ ...llave, c9: fecha, c10: code, c32: nombre, c43: 'N', ...extra });
        let i = 0;
        for (const [p, q, c, u] of renglones)
          await trx('kepler_ods.kdm2').insert({ ...llave, c7: ++i, c8: p.sku, c9: q, c11: u || 'PZA', c12: c, c13: q * c });
        return folio;
      };
      await entra('2026-10-01', 'PRB97A', 'PROVEEDOR UNO', [[P1, 10, 90]]);
      // rotulada CJA con el costo por unidad base, y un renglón de regalo en cero
      const ultima = await entra('2026-12-10', 'PRB97A', 'PROVEEDOR UNO', [[P1, 24, 100, 'CJA'], [P1, 6, 0], [AJENO, 5, 7]]);
      await entra('2026-12-15', 'PRB97A', 'PROVEEDOR UNO', [[P1, 10, 999]], { c43: 'C' });
      await entra('2026-12-16', 'TI001', 'TRASPASO', [[P1, 10, 999]]);
      await entra('2025-12-20', 'PRB97L', 'LINEA DE PRUEBA', [[P1, 10, 80]]);
      // interna: la carga inicial a nombre de la empresa (por su RFC, sin mayúsculas) y un proveedor marcado interno
      if (!(await trx('fiscal.issuer_config').where({ tenant_id: T, rfc: 'PRB970101AA1' }).first()))
        await trx('fiscal.issuer_config').insert({ tenant_id: T, rfc: 'PRB970101AA1', tax_name: 'EMPRESA DE PRUEBA', regimen_fiscal: '612', cp: '00000', pac_provider: 'prueba', active: true, is_default: false });
      await entra('2026-12-18', 'PRB97P', 'LA PROPIA EMPRESA', [[P1, 10, 999]], { c22: ' prb970101aa1 ' });
      // como hasta jul-2026: la entrada sin RFC y la ficha del proveedor con él
      await trx('kepler_ods.kdxd').insert({ sucursal: SUC, c2: 'PRB97Q', c3: 'LA PROPIA EMPRESA', c10: 'PRB970101AA1' });
      await entra('2026-12-17', 'PRB97Q', 'LA PROPIA EMPRESA', [[P1, 10, 999]], { c22: '' });
      await trx('catalog.suppliers').insert({ tenant_id: T, code: 'PRB97I', name: 'INTERNO', is_internal: true, internal_reason: 'prueba' });
      await entra('2026-12-19', 'PRB97I', 'INTERNO', [[P1, 10, 999]]);
      await entra('2026-12-12', 'PRB97B', 'EL DUEÑO VIEJO', [[P2, 10, 50]]);

      console.log('\n2) La lectura, con el rol de la app');
      await trx.raw('SET LOCAL ROLE app_runtime');
      const e = await lectura.entradasDeLineas(trx, T, [LINEA], HOY);
      const mias = e.filter((x) => x.sucursal === SUC);
      ok(mias.length === 3, `sólo las 3 que cuentan: ni la cancelada, ni el traspaso, ni las internas, ni la de hace más de un año, ni el producto de otra línea (${mias.length})`);
      // ley 16: el testigo son las vistas del ERP, que la lectura rápida no usa
      const vistas = (await trx.raw(`
        SELECT r.sucursal, r.folio, l.sku, sum(l.cantidad)::float8 AS cantidad
          FROM analytics.erp_goods_receipts r
          JOIN analytics.erp_goods_receipt_lines l ON l.tenant_id = r.tenant_id AND l.sucursal = r.sucursal AND l.folio = r.folio
         WHERE r.tenant_id = ? AND r.doc_prefix = 'XA2001' AND r.dup_of_sucursal IS NULL AND l.cantidad > 0
           AND l.sku IN (?, ?) AND r.receipt_date > ?::date - 365 AND r.receipt_date <= ?::date
           AND r.proveedor_code !~* '^ *TI[0-9]' AND r.proveedor_code NOT IN ('PRB97P', 'PRB97Q', 'PRB97I')
         GROUP BY 1, 2, 3`, [T, P1.sku, P2.sku, HOY, HOY])).rows;
      const firma = (filas, sku) => filas.map((x) => [x.sucursal, x.folio, sku(x), Number(x.cantidad)].join('|')).sort().join('\n');
      ok(firma(vistas, (x) => x.sku) === firma(e, (x) => (x.product_id === P1.id ? P1.sku : P2.sku)), `dice lo mismo que las vistas del ERP (${vistas.length} renglones)`);
      const u = mias.find((x) => x.folio === ultima);
      ok(u && u.cantidad === 30 && u.costo_base === 100 && u.fecha === '2026-12-10', `suma el producto repetido y el regalo no abarata el costo (${JSON.stringify(u)})`);
      ok(u && u.supplier_name === 'PROVEEDOR UNO' && u.nombre_hoy === 'PROVEEDOR UNO', 'trae el nombre de la entrada y el de hoy');
      ok((await lectura.entradasDeLineas(trx, T, [], HOY)).length === 0, 'sin líneas encendidas no lee nada');

      const deP = (p) => mias.filter((x) => x.product_id === p.id);
      const p1 = reglas.proponerProveedor('PRB97L', deP(P1), HOY);
      ok(p1.supplier_code === 'PRB97A' && p1.porque === 'ultimo_que_entrego', `propone a quien entregó y no a la línea (${p1.supplier_code})`);
      const c1 = reglas.costoDelProveedor(P1.id, 'PRB97A', mias);
      ok(c1.estado === 'ok' && reglas.costoPorCaja(c1.costo_base, 12) === 1200, 'el costo por caja sale del factor, no del rótulo CJA (100 × 12 = 1,200)');
      const p2 = reglas.proponerProveedor('PRB97L', deP(P2), HOY);
      ok(p2.supplier_code === null && p2.porque === 'clave_cambio_de_dueno', 'la clave que cambió de dueño no se propone');

      console.log('\n3) La marca de la línea (D60) y la elección (D58)');
      ok(!(await lectura.lineasEncendidas(trx, T)).includes(LINEA), 'nace apagada');
      const M = 'commercial.purchase_open_supplier_lines';
      const [m] = await trx(M).insert({ tenant_id: T, supplier_id: LINEA, enabled_by: U }).returning('id');
      ok((await lectura.lineasEncendidas(trx, T)).includes(LINEA), 'se enciende');
      ok(await rechaza(() => trx(M).insert({ tenant_id: T, supplier_id: LINEA, enabled_by: U })) === 'purchase_open_supplier_lines_viva_uq', '⛔ dos marcas vivas de la misma línea: rechazada');
      ok(await rechaza(() => trx(M).where({ id: m.id }).update({ disabled_at: trx.fn.now() })) === 'purchase_open_supplier_lines_apagado_ck', '⛔ apagar sin decir quién: rechazado');
      ok(await rechaza(() => trx(M).where({ id: m.id }).del()) === '42501', '⛔ la app no borra la marca');
      await trx(M).where({ id: m.id }).update({ disabled_at: trx.fn.now(), disabled_by: U });
      ok(!(await lectura.lineasEncendidas(trx, T)).includes(LINEA), 'se apaga');
      await trx(M).insert({ tenant_id: T, supplier_id: LINEA, enabled_by: U });
      ok((await trx(M).where({ supplier_id: LINEA })).length === 2, 'volver a encender deja las dos marcas');
      ok(await rechaza(() => trx(M).insert({ tenant_id: T2, supplier_id: LINEA, enabled_by: U })) === '42501', '⛔ RLS: no se escribe en otro tenant');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T2]);
      ok((await trx(M).select('id')).length === 0, '⛔ RLS: otro tenant no ve las marcas');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);

      await trx.raw('RESET ROLE');
      const [wh] = await trx('commercial.warehouses').insert({ tenant_id: T, code: 'PRB97', name: 'Prueba PQ.203', kepler_code: SUC }).returning('id');
      const [rq] = await trx('commercial.purchase_requisitions').insert({ tenant_id: T, warehouse_id: wh.id, supplier_id: UNO, source_type: 'supplier',
        estado: 'pending_approval', target_basis: 'max', folio: 'RQ-TEST-PQ203', total_lines: 1, total_units: 1, total_cost: 0 }).returning('id');
      const R = 'commercial.purchase_requisition_lines';
      const base = { tenant_id: T, requisition_id: rq.id, product_id: P1.id, supplier_id: UNO, final_qty: 1, unit_cost: 1200, line_cost: 1200 };
      const elec = { line_supplier_id: LINEA, supplier_cost_source: 'last_receipt', supplier_choice: JSON.stringify({ proposed: 'PRB97A' }) };
      await trx.raw('SET LOCAL ROLE app_runtime');
      ok(await rechaza(() => trx(R).insert(base)) === null, 'el renglón de siempre, sin elección, entra igual');
      ok(await rechaza(() => trx(R).insert({ ...base, ...elec })) === null, 'el renglón con la elección completa entra');
      const CK = 'chk_purch_req_lines_supplier_choice';
      ok(await rechaza(() => trx(R).insert({ ...base, ...elec, supplier_choice: null })) === CK, '⛔ a medias: rechazado');
      ok(await rechaza(() => trx(R).insert({ ...base, ...elec, supplier_cost_source: 'adivinado' })) === CK, '⛔ un origen de costo desconocido: rechazado');
      ok(await rechaza(() => trx(R).insert({ ...base, ...elec, supplier_id: null })) === CK, '⛔ con elección y sin proveedor: rechazado');
      await trx.raw('RESET ROLE');

      console.log('\n4) De regreso');
      await mig.down(trx);
      const q = (await trx.raw(`SELECT to_regclass('${M}') t, (SELECT count(*)::int FROM information_schema.columns WHERE table_schema='commercial'
        AND table_name='purchase_requisition_lines' AND column_name IN ('line_supplier_id','supplier_cost_source','supplier_choice')) c`)).rows[0];
      ok(q.t === null && q.c === 0, 'el down quita la tabla y las tres columnas');
      throw new Error('__ROLLBACK__');
    });
  } catch (e) {
    if (e.message !== '__ROLLBACK__') { fail++; console.log('  ✗ falló:', e.message); }
  }
  await knex.destroy();
  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : (pass && !nm ? 0 : 2));
})();
