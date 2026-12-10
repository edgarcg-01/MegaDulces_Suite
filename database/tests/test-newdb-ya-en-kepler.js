/* eslint-disable no-console */
/**
 * `[PQ.70]` + `[PQ.174]` EL FRENO CONTRA EL DUPLICADO Y SU SALIDA — corre el SQL REAL de `ya-en-kepler.ts`
 * y la ruta REAL que liga (`POST requisitions/:id/ligar-oc-kepler`), con el cuerpo que manda la ficha.
 *
 * ── Por qué existe, medido en prod el 2026-12-08 ────────────────────────────────────────────
 *
 * RQ-2026-04230 se frenó contra tres OC capturadas a mano el 7-dic y el aviso decía «si es la misma
 * compra, no hay que hacer nada más»: se quedaba aprobada, en rojo y sin seguimiento para siempre.
 * RQ-2026-04220 se frenó contra 00/0007573, la OC que la propia Suite mandó y que ya se recibía a medias.
 *
 * ── Las dos mitades ─────────────────────────────────────────────────────────────────────────
 *
 *   1. **SÓLO LECTURA**, contra la base configurada. Cada documento que el freno devuelve se verifica
 *      APARTE: mismo proveedor y sucursal, comparte un producto, no está cancelado, y una OC recibida a
 *      medias sólo si se capturó desde la aprobación. `ligada_a` se contrasta contra la requisición que
 *      de verdad tiene esa OC. Sin compras aprobadas esperando Kepler: NO MEDIDO.
 *   2. **CASOS SINTÉTICOS — ESCRIBEN, con ROLLBACK, sólo contra una base LOCAL** (el CI), en una
 *      sucursal de prueba (`96`), cada caso con su propio proveedor para que no se crucen.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

const T = '00000000-0000-0000-0000-00000000d01c';
const U = '00000000-0000-4000-8000-0000000c0174';
let pass = 0, fail = 0, nm = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };
const fin = async (knexes) => {
  for (const k of knexes) { try { await k.destroy(); } catch { /* nada */ } }
  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : (pass ? 0 : 2));
};

let mod, Servicio, Controlador;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', esModuleInterop: true, experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  mod = require(path.resolve(__dirname, '../../libs/commercial/src/lib/commercial-replenishment/ya-en-kepler.ts'));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar ya-en-kepler.ts con ts-node: ${e.message}`);
  process.exit(2);
}
try {
  ({ CommercialReplenishmentService: Servicio } = require(path.resolve(__dirname, '../../libs/commercial/src/lib/commercial-replenishment/commercial-replenishment.service.ts')));
  ({ CommercialReplenishmentController: Controlador } = require(path.resolve(__dirname, '../../libs/commercial/src/lib/commercial-replenishment/commercial-replenishment.controller.ts')));
} catch (e) {
  console.log(`  ·  (la ruta no se pudo cargar: ${e.message}; se prueba sólo el módulo)`);
}
const { docsYaEnKepler, docsYaEnKeplerSql, motivoYaEnKepler, ligarAOcDeKepler } = mod;

(async () => {
  const knexes = [];
  console.log('\n[PQ.70][PQ.174] El freno contra el duplicado y su salida\n');

  // ── 1. Sólo lectura ───────────────────────────────────────────────────────────────────────
  console.log('1) Cada documento que frena, verificado aparte (sólo lectura)');
  const ro = require('knex')(require('../knexfile-newdb.js').development);
  knexes.push(ro);
  try {
    await ro.transaction(async (trx) => {
      await trx.raw('SET TRANSACTION READ ONLY');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const ids = (await trx.raw(
        `SELECT r.id FROM commercial.purchase_requisitions r
          WHERE r.tenant_id = ? AND r.source_type = 'supplier' AND r.estado = 'approved'
            AND r.kepler_folio IS NULL AND r.oc_folio IS NULL
          ORDER BY r.approved_at DESC NULLS LAST LIMIT 300`, [T])).rows.map((x) => x.id);
      if (!ids.length) { noMedido('sin compras aprobadas esperando Kepler en esta base'); throw new Error('__ROLLBACK__'); }
      let frenadas = 0, docsN = 0, bien = 0, ligables = 0, ligadaBien = 0, ligadaN = 0;
      for (const id of ids) {
        const docs = await docsYaEnKepler(trx, T, id);
        if (docs.length) frenadas++;
        for (const d of docs) {
          docsN++;
          if (d.tipo === 'oc' && !d.ligada_a) ligables++;
          const v = (await trx.raw(
            `SELECT k.c43, k.c9::date >= r.approved_at::date AS desde_aprobacion,
                    (btrim(k.c10) = s.code OR upper(btrim(k.c32)) = upper(s.name)) AS proveedor,
                    EXISTS (SELECT 1 FROM kepler_ods.kdm2 kl
                              JOIN commercial.purchase_requisition_lines rl ON rl.requisition_id = r.id AND rl.final_qty > 0
                              JOIN catalog.products p ON p.id = rl.product_id
                             WHERE kl.sucursal = k.sucursal AND kl.c2 = 'X' AND kl.c3 = 'A' AND kl.c4 = k.c4 AND kl.c6 = k.c6
                               AND btrim(kl.c8) = btrim(p.sku)) AS producto
               FROM commercial.purchase_requisitions r
               JOIN commercial.warehouses w ON w.id = r.warehouse_id
               LEFT JOIN catalog.suppliers s ON s.id = r.supplier_id
               JOIN kepler_ods.kdm1 k ON k.sucursal = w.kepler_code AND k.c2 = 'X' AND k.c3 = 'A'
                                      AND k.c4 = ? AND btrim(k.c6) = ?
              WHERE r.id = ?`, [d.tipo === 'oc' ? 35 : 30, d.folio, id])).rows[0];
          const c43 = String(v?.c43 ?? '').trim();
          // de antes de aprobar sólo frena lo que no es de otra requisición (la captura a mano)
          if (v && v.proveedor && v.producto && c43 !== 'C' && (v.desde_aprobacion || d.ligada_a === null)) bien++;
          // El dueño, medido APARTE por sus cuatro llaves (no con el SQL del módulo).
          ligadaN++;
          const duenos = (await trx.raw(
            `SELECT o.folio FROM commercial.purchase_requisitions o
               JOIN kepler_ods.kdm1 k ON k.sucursal = ? AND k.c2 = 'X' AND k.c3 = 'A' AND k.c4 = ? AND btrim(k.c6) = ?
              WHERE o.tenant_id = ? AND o.id <> ?
                AND ((k.c4 = 35 AND o.oc_sucursal = k.sucursal AND o.oc_folio = btrim(k.c6))
                  OR (k.c4 = 35 AND k.c36 = 'A' AND k.c37 = 30 AND o.kepler_sucursal = k.sucursal
                      AND ltrim(k.c39, '0') = ltrim(o.kepler_folio, '0'))
                  OR (k.c4 = 30 AND o.kepler_sucursal = k.sucursal AND o.kepler_folio = btrim(k.c6)))`,
            [d.sucursal, d.tipo === 'oc' ? 35 : 30, d.folio, T, id])).rows.map((x) => x.folio);
          const folioRq = (await trx.raw('SELECT folio FROM commercial.purchase_requisitions WHERE id = ?', [id])).rows[0].folio;
          if (d.suite && /^RQ-/.test(d.referencia || '') && d.referencia !== folioRq) duenos.push(d.referencia);
          if (duenos.length ? duenos.includes(d.ligada_a) : d.ligada_a === null) ligadaBien++;
        }
      }
      console.log(`   ${ids.length} compra(s) esperando Kepler · ${frenadas} frenadas · ${docsN} documento(s) · ${ligables} OC ligable(s)`);
      if (!docsN) noMedido('ningún documento frena hoy: la detección positiva no se ejerció con datos reales');
      else {
        ok(bien === docsN, `cada documento casa APARTE: proveedor, producto, no cancelado, y de antes de aprobar sólo si no es de otra requisición (${bien} de ${docsN})`);
        ok(ligadaBien === ligadaN, `«de qué requisición es» casa con sus cuatro llaves medidas aparte (${ligadaBien} de ${ligadaN})`);
      }
      throw new Error('__ROLLBACK__');
    });
  } catch (e) {
    if (!/__ROLLBACK__/.test(e.message)) {
      if (/ETIMEDOUT|ECONNREFUSED|ENOTFOUND|timeout/i.test(e.message)) noMedido(`la base configurada no contesta (${e.message.slice(0, 80)})`);
      else { fail++; console.log('  ✗ la lectura falló:', e.message); }
    }
  }

  // ── 2. Casos sintéticos: escriben, con rollback, sólo en base local ───────────────────────
  console.log('\n2) Casos sintéticos (escriben con ROLLBACK, sólo base local)');
  const { classify } = require('./_lib/assert-safe-target');
  const url = process.env.DATABASE_URL_NEW_RUNTIME || process.env.DATABASE_URL_NEW || null;
  const kind = classify(url).kind;
  if (kind !== 'local') {
    noMedido(`destino ${kind}: los casos que escriben sólo corren contra una base local (el CI)`);
    return fin(knexes);
  }
  const rw = require('knex')({ client: 'pg', connection: url });
  knexes.push(rw);
  try {
    await rw.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const SUC = '96';
      const prods = (await trx.raw(`SELECT id, btrim(sku) sku FROM catalog.products WHERE tenant_id = ? AND btrim(COALESCE(sku, '')) <> '' ORDER BY id LIMIT 3`, [T])).rows;
      if (prods.length < 3) { noMedido('la base sembrada no trae tres productos con SKU'); throw new Error('__ROLLBACK__'); }
      const [P1, P2, P3] = prods;
      const [wh] = await trx('commercial.warehouses').insert({ tenant_id: T, code: 'PRB96', name: 'Prueba PQ.174', kepler_code: SUC }).returning('id');
      const W = wh.id || wh;
      let ns = 0;
      const proveedor = async () => {
        const code = `PRB96${String.fromCharCode(65 + ns++)}`;
        const [sp] = await trx('catalog.suppliers').insert({ tenant_id: T, code, name: `PROVEEDOR PRUEBA ${code}` }).returning('id');
        return { id: sp.id || sp, code };
      };
      const dia = (base, d) => new Date(new Date(base).getTime() + d * 86400000);
      const HOY = new Date();
      const req = async (o) => {
        const [r] = await trx('commercial.purchase_requisitions').insert({
          tenant_id: T, warehouse_id: W, supplier_id: o.prov.id, source_type: 'supplier', estado: o.estado || 'approved', target_basis: 'max',
          folio: `RQ-TEST-${Math.random().toString(36).slice(2, 9)}`, total_lines: o.lineas.length, total_units: 1, total_cost: 0,
          created_at: o.creada || dia(HOY, -2), approved_at: o.estado === 'pending_approval' ? null : (o.aprobada || dia(HOY, -1)),
          kepler_error: o.error || null, oc_sucursal: o.oc ? SUC : null, oc_folio: o.oc || null,
          kepler_sucursal: o.keplerFolio ? SUC : null, kepler_folio: o.keplerFolio || null,
        }).returning('id');
        const id = r.id || r;
        for (const p of o.lineas) {
          await trx('commercial.purchase_requisition_lines').insert({ tenant_id: T, requisition_id: id, product_id: p.id, final_qty: 1, suggested_qty: 1, unit_cost: 10, line_cost: 10 });
        }
        return id;
      };
      let n = 0;
      const doc = async (o) => {
        const folio = `T${String(++n).padStart(6, '0')}`;
        await trx('kepler_ods.kdm1').insert({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: o.c4 || 35, c5: 1, c6: folio, c10: o.prov.code,
          c9: o.fecha || HOY, c68: o.fecha || HOY, c16: o.total ?? 1160, c42: o.saldo ?? 1000, c43: o.estado || 'N', c67: o.suite ? 'SUITE' : '42ABC',
          c11: o.ref || null,
          // la OC que Kepler convirtió de una X-A-30: su origen, la llave de [PQ.25]
          ...(o.deRequisicion ? { c36: 'A', c37: 30, c39: o.deRequisicion } : {}) });
        let i = 0;
        for (const p of o.productos) {
          await trx('kepler_ods.kdm2').insert({ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: o.c4 || 35, c5: 1, c6: folio, c7: ++i, c8: p.sku, c9: 1, c13: 10, c32: o.fecha || HOY });
        }
        return folio;
      };
      const fila = async (id) => trx('commercial.purchase_requisitions').where({ id })
        .first('folio', 'estado', 'oc_sucursal', 'oc_folio', 'kepler_error', 'oc_capturada_por', 'ordered_by', 'ordered_at');
      const folios = (docs) => docs.map((d) => d.folio).sort().join(',');

      // A: dos OC del mismo proveedor desde la aprobación (el caso de RQ-2026-04230).
      const SA = await proveedor();
      const A = await req({ prov: SA, lineas: [P1, P2], error: 'No se envió: Kepler ya tiene … (aviso viejo)' });
      const oa1 = await doc({ prov: SA, productos: [P1] });
      const oa2 = await doc({ prov: SA, productos: [P2], total: 2320.5 });
      const dA = await docsYaEnKepler(trx, T, A);
      ok(folios(dA) === [oa1, oa2].sort().join(','), `frena con sus dos OC desde la aprobación (${folios(dA)})`);
      const a1 = dA.find((d) => d.folio === oa1);
      ok(a1 && a1.tipo === 'oc' && a1.sucursal === SUC && a1.en_comun === 1 && a1.ligada_a === null && a1.suite === false && a1.estado === 'N' && a1.total_ci === 1160,
        `cada documento trae tipo, sucursal, productos en común, total con impuestos y dueño (${JSON.stringify(a1)})`);
      ok(/^No se envió: Kepler ya tiene OC T\d+ del \d\d-\d\d \(capturada en Kepler\), OC T\d+ /.test(motivoYaEnKepler(dA)), 'el motivo conserva el principio que leen las pantallas');

      // B: OC abierta de antes de aprobar que la Suite mandó con OTRA requisición (RQ-2026-04220 contra
      // 00/0007573, de la RQ-2026-04045) — ya no frena. B3: la MISMA, capturada a mano — sí frena.
      const SB = await proveedor();
      const B = await req({ prov: SB, lineas: [P1], creada: dia(HOY, -3), aprobada: HOY });
      const ob = await doc({ prov: SB, productos: [P1], fecha: dia(HOY, -5), estado: 'R', saldo: 500, suite: true, ref: 'RQ-2026-04045' });
      ok((await docsYaEnKepler(trx, T, B)).length === 0, '⭐ la OC que la Suite mandó con otra requisición, abierta y de antes de aprobar, ya no frena');
      const SB3 = await proveedor();
      const B3 = await req({ prov: SB3, lineas: [P1], creada: dia(HOY, -3), aprobada: HOY });
      const ob3 = await doc({ prov: SB3, productos: [P1], fecha: dia(HOY, -2), estado: 'R', saldo: 500 });
      ok(folios(await docsYaEnKepler(trx, T, B3)) === ob3,
        '⛔ la capturada a mano y recibida a medias, de antes de aprobar, SÍ frena: es la compra repetida (revisión del PR)');
      const SB4 = await proveedor();
      const ob4 = await doc({ prov: SB4, productos: [P1], fecha: dia(HOY, -5), estado: 'N', saldo: 500 });
      await req({ prov: SB4, lineas: [P1], estado: 'ordered', oc: ob4 });
      const B4 = await req({ prov: SB4, lineas: [P1], creada: dia(HOY, -3), aprobada: HOY });
      ok((await docsYaEnKepler(trx, T, B4)).length === 0, 'la OC abierta de antes de aprobar ya ligada a otra requisición no frena');
      const SC = await proveedor();
      const C = await req({ prov: SC, lineas: [P1], creada: dia(HOY, -3), aprobada: HOY });
      const oc = await doc({ prov: SC, productos: [P1], fecha: dia(HOY, -5), estado: 'N', saldo: 500 });
      ok(folios(await docsYaEnKepler(trx, T, C)) === oc, 'CONTROL: la misma OC sin recibir, abierta, sí frena');
      const SB2 = await proveedor();
      const B2 = await req({ prov: SB2, lineas: [P1] });
      const ob2 = await doc({ prov: SB2, productos: [P1], estado: 'R', saldo: 500 });
      ok(folios(await docsYaEnKepler(trx, T, B2)) === ob2, 'CONTROL: recibida a medias pero capturada desde la aprobación sí frena (rama sin cambio)');

      // D: cancelada en Kepler — la salida que promete el aviso. E: mismo proveedor, otros productos.
      const SD = await proveedor();
      const D = await req({ prov: SD, lineas: [P1] });
      await doc({ prov: SD, productos: [P1], estado: 'C', saldo: 0 });
      ok((await docsYaEnKepler(trx, T, D)).length === 0, 'una OC cancelada en Kepler no frena');
      const SE = await proveedor();
      const E = await req({ prov: SE, lineas: [P1] });
      await doc({ prov: SE, productos: [P3] });
      ok((await docsYaEnKepler(trx, T, E)).length === 0, 'NEGATIVA: el mismo proveedor con otros productos no frena');

      // F: la OC ya es de otra requisición.
      const SF = await proveedor();
      const of = await doc({ prov: SF, productos: [P1] });
      const F2 = await req({ prov: SF, lineas: [P1], estado: 'ordered', oc: of });
      const F = await req({ prov: SF, lineas: [P1] });
      const dF = await docsYaEnKepler(trx, T, F);
      const f2 = await fila(F2);
      ok(dF.length === 1 && dF[0].ligada_a === f2.folio, `la OC de otra requisición dice de cuál (${dF[0] && dF[0].ligada_a})`);

      // H: la OC que Kepler convirtió de la X-A-30 que la Suite escribió para H2. [PQ.25] se la asocia
      // sola a H2; si H pudiera ligarla primero, el UPDATE de [PQ.25] chocaría con el índice único en
      // cada corrida y dejaría de asociar para todo el tenant (revisión del PR).
      const SH = await proveedor();
      const H2 = await req({ prov: SH, lineas: [P1], keplerFolio: 'K000777' });
      const oh = await doc({ prov: SH, productos: [P1], deRequisicion: 'K000777' });
      const H = await req({ prov: SH, lineas: [P1] });
      const dH = await docsYaEnKepler(trx, T, H);
      const h2 = await fila(H2);
      ok(dH.length === 1 && dH[0].folio === oh && dH[0].ligada_a === h2.folio,
        `la OC convertida de la requisición de otra dice de cuál, aunque nadie la haya ligado (${dH[0] && dH[0].ligada_a})`);

      // La subconsulta correlaciona bien en una consulta de muchas filas (como el reintento automático).
      const varias = (await trx.raw(
        `SELECT r.id, ${docsYaEnKeplerSql()} AS ya
           FROM commercial.purchase_requisitions r
           JOIN commercial.warehouses w ON w.tenant_id = r.tenant_id AND w.id = r.warehouse_id
           LEFT JOIN catalog.suppliers s ON s.tenant_id = r.tenant_id AND s.id = r.supplier_id
          WHERE r.tenant_id = ? AND r.id = ANY(?::uuid[])`, [T, [A, B, B3, B4, C, D, E, F, H]])).rows;
      const conDocs = varias.filter((x) => x.ya).map((x) => x.id).sort().join(',');
      ok(conDocs === [A, B3, C, F, H].sort().join(','), 'en una consulta de varias filas cada requisición ve sólo sus documentos');

      // ── La ruta que liga, con el cuerpo de la ficha ─────────────────────────────────────────
      const avisos = [];
      const sv = Servicio ? Object.create(Servicio.prototype) : null;
      if (sv) {
        Object.assign(sv, {
          logger: { log: () => undefined, warn(m) { avisos.push(String(m)); }, error(m) { avisos.push(String(m)); }, debug: () => undefined },
          tenantCtx: { requireTenantId: () => T, get: () => ({ tenantId: T, userId: U }) },
          tk: { run: (fn) => trx.transaction(fn) }, // cada llamada en su punto de guardado, como una petición
        });
      }
      const ctrl = Controlador && sv ? Object.assign(Object.create(Controlador.prototype), { svc: sv }) : null;
      const ligar = async (id, oc_sucursal, oc_folio) => {
        if (ctrl) return ctrl.ligarOcDeKepler(id, { oc_sucursal, oc_folio });
        const r = await trx.transaction((t) => ligarAOcDeKepler(t, T, id, { sucursal: oc_sucursal, folio: oc_folio }, U));
        if (!r.ok) { const e = new Error(r.mensaje); e.status = r.codigo === 'ligada' ? 409 : r.codigo === 'no_existe' ? 404 : 400; throw e; }
        return { ...r, estado: 'ordered' };
      };
      const estado = (e) => (e && typeof e.getStatus === 'function') ? e.getStatus() : (e && e.status);
      if (!ctrl) noMedido('la ruta (controlador + servicio) no cargó: se ejerce el módulo directo');

      const r1 = await ligar(A, SUC, oa1);
      const a = await fila(A);
      ok(r1.estado === 'ordered' && a.estado === 'ordered' && a.oc_sucursal === SUC && a.oc_folio === oa1,
        `⭐ «Ligar a la OC» la deja ordenada con esa OC (${a.estado} ${a.oc_sucursal}/${a.oc_folio})`);
      ok(a.kepler_error === null, 'y sin el aviso del freno');
      ok(a.oc_capturada_por === U && a.ordered_by === U && a.ordered_at != null, 'con quién la ligó y cuándo');
      ok((await docsYaEnKepler(trx, T, A)).length === 0, 'ya ligada, el freno no la vuelve a mirar');

      const err = async (p) => { try { await p; return null; } catch (e) { return e; } };
      let e = await err(ligar(A, SUC, oa2));
      ok(e && estado(e) === 400 && /ya está ligada a la OC/.test(e.message), `NEGATIVA: ligarla otra vez se rechaza (${estado(e)}: ${e && e.message})`);
      e = await err(ligar(F, SUC, of));
      ok(e && estado(e) === 409 && /ya es de la RQ-TEST-/.test(e.message), `NEGATIVA: la OC de otra requisición da 409 y dice de cuál (${estado(e)})`);
      ok((await fila(F)).estado === 'approved', '…y la requisición no cambió');
      e = await err(ligar(H, SUC, oh));
      ok(e && estado(e) === 409 && new RegExp(`ya es de la ${h2.folio}`).test(e.message),
        `⭐ NEGATIVA: la OC convertida de la requisición de otra no se liga, aunque nadie la haya asociado todavía (${estado(e)})`);
      if (sv) {
        avisos.length = 0;
        // Las tres tareas que el lazo lanza sin esperar (`void`) se apagan en esta instancia: una
        // reintentaría escribir en Kepler, y las otras correrían después del ROLLBACK.
        const apagada = async () => undefined;
        Object.assign(sv, { marcarRecibidasSegunKepler: apagada, reintentarKepler: apagada, limpiarComprasSinDocumento: apagada });
        await sv.asociarOcDeKepler(T);
        const h2d = await fila(H2);
        ok(h2d.estado === 'ordered' && h2d.oc_folio === oh && !avisos.some((m) => /PQ\.25/.test(m)),
          `…y [PQ.25] se la asocia a su dueña sin chocar (${h2d.estado} ${h2d.oc_folio}${avisos.length ? ' · ' + avisos.join(' | ') : ''})`);
      } else noMedido('[PQ.25] no se ejerció: el servicio no cargó');
      e = await err(ligar(B, SUC, ob));
      ok(e && estado(e) === 400 && /no es una de las que detienen el envío/.test(e.message), `NEGATIVA: una OC que no la frena no se liga, aunque sea del proveedor (${estado(e)})`);
      e = await err(ligar(E, SUC, oc));
      ok(e && estado(e) === 400, `NEGATIVA: la OC de otro proveedor no se liga (${estado(e)})`);
      const SG = await proveedor();
      const G = await req({ prov: SG, lineas: [P1], estado: 'pending_approval' });
      const og = await doc({ prov: SG, productos: [P1] });
      e = await err(ligar(G, SUC, og));
      ok(e && estado(e) === 400 && /sólo una requisición aprobada/.test(e.message), `NEGATIVA: una por aprobar no se liga (${estado(e)})`);
      e = await err(ligar(C, SUC, ''));
      ok(e && estado(e) === 400, `NEGATIVA: sin folio no se liga (${estado(e)})`);
      ok((await fila(C)).estado === 'approved', '…y no cambió');
      noMedido('la carrera de dos requisiciones por la misma OC (23505 → 409) no se ejerce en serie: la cubre el índice único');
      throw new Error('__ROLLBACK__');
    });
  } catch (e) {
    if (!/__ROLLBACK__/.test(e.message)) { fail++; console.log('  ✗ los casos sintéticos fallaron:', e.message); }
  }
  return fin(knexes);
})().catch(async (e) => { console.error('  ✗', e.message); process.exit(1); });
