/* eslint-disable no-console */
/**
 * `[MX.2.10]` — Una recepción de traspaso sólo cierra el embarque de la sucursal que ELLA declara como origen.
 *
 * Reportado el 2026-12-30 desde `/almacen/movimientos`: el embarque 0002070 de Morelia Abastos a Canindo (23-dic) salía
 * «recibido con diferencia» y en Kepler Canindo lo tiene pendiente. La recepción que le pegaba la Suite (0000481, 8-dic)
 * es la del 0002070 de CEDIS, también a Canindo y también serie 2. Folio, serie, destino y ventana de fechas coinciden;
 * lo único que los separa es el origen, que la recepción trae en `kdm1.c10` y el pareo no miraba.
 *
 * Servicio REAL, con el rol `app_runtime`, sobre un escenario sintético de 2025. Lo esperado sale de los documentos que
 * se siembran, no de correr el código. En una base sin réplica de Kepler se crean `kdm1` y la vista mínimas, con el SQL
 * de su migración. Todo en UNA transacción que se revierte.
 *
 *   embarque A · CEDIS-prueba   · folio F · 5-dic  · 3 productos → recepción R1, 8-dic, declara A, idéntica
 *   embarque B · MORELIA-prueba · folio F · 23-dic · 150 piezas  → nadie lo ha recibido            (el caso reportado)
 *   embarque C · CEDIS-prueba   · folio G · 5-dic  · 40 piezas   → recepción R2, 9-dic, declara A, llegan 35
 *   embarque D · MORELIA-prueba · folio G · 12-dic · 35 piezas   → sin recibir; por CANTIDAD se parece más a R2 que C
 *   embarque E · CEDIS-prueba   · folio H · 5-dic  · 20 piezas   → recepción R3, 6-dic, sin origen reconocible
 *
 * ⛔ NEGATIVA: el mismo escenario con el origen apagado tiene que volver a dar el error reportado. Si no lo da, el
 * escenario no ejerce el defecto y esta prueba no vigila nada.
 */
const path = require('path');
const config = require('../knexfile-newdb.js').development; // carga el .env
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-mx-pareo-origen-declarado', { url: process.env.DATABASE_URL_NEW });
const knex = require('knex')(config);
const vistaDelCorte = require('../migrations-newdb/20261201213233_icr_z_c0_documentos_del_corte_y_transito.js');

const T = '00000000-0000-0000-0000-00000000d01c';
const P = 'TEST-MX210';
const F = `${P}-F`, G = `${P}-G`, H = `${P}-H`, K = `${P}-K`;
const [CA, CB, CD] = [`${P}-A`, `${P}-B`, `${P}-D`];
const RB = '__rb__';

let pass = 0, fail = 0;
const ok = (cond, msg, visto) => {
  if (cond) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg, visto === undefined ? '' : `— se vio: ${JSON.stringify(visto)}`); }
};

/** El servicio REAL; sólo se sustituye la infraestructura (mismo cargador que test-newdb-mx-pareo-folio-repetido.js). */
function cargarServicio() {
  const fs = require('fs');
  const Module = require('module');
  const raiz = path.resolve(__dirname, '..', '..');
  const mapa = {
    '@megadulces/platform-core': path.join(__dirname, '.stub-mx210-platform-core.js'),
    '@megadulces/contracts': path.join(__dirname, '.stub-mx210-contracts.js'),
  };
  fs.writeFileSync(mapa['@megadulces/platform-core'], 'module.exports = { TenantKnexService: class {}, TenantContextService: class {} };');
  fs.writeFileSync(mapa['@megadulces/contracts'], `module.exports = {
    ...require(${JSON.stringify(path.join(raiz, 'libs/contracts/src/money/veredicto-cuadre.ts'))}),
    ...require(${JSON.stringify(path.join(raiz, 'libs/contracts/src/work/excepciones-movimientos.contract.ts'))}),
  };`);
  process.on('exit', () => { for (const f of Object.values(mapa)) { try { fs.unlinkSync(f); } catch { /* ya no está */ } } });
  const orig = Module._resolveFilename;
  Module._resolveFilename = function (req, ...rest) { return mapa[req] || orig.call(this, req, ...rest); };
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: {
      module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node',
      experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0',
    },
  });
  return require(path.join(raiz, 'libs/commercial/src/lib/commercial-movements/commercial-movements.service.ts')).CommercialMovementsService;
}

/** La réplica de Kepler no la crea ninguna migración: lo que falte se arma aquí, dentro de la transacción. */
async function moldesDeKepler(trx) {
  await trx.raw('CREATE SCHEMA IF NOT EXISTS kepler_ods');
  await trx.raw(`CREATE TABLE IF NOT EXISTS kepler_ods.kdm1 (sucursal text NOT NULL, c1 text NOT NULL, c2 text NOT NULL, c3 text NOT NULL,
    c4 numeric NOT NULL, c5 numeric NOT NULL, c6 text NOT NULL, PRIMARY KEY (sucursal, c1, c2, c3, c4, c5, c6))`);
  for (const [col, tipo] of [['c9', 'timestamp'], ['c10', 'text'], ['c37', 'numeric'], ['c38', 'numeric'], ['c39', 'text'],
    ['c43', 'text'], ['c68', 'timestamp'], ['c69', 'text']]) {
    await trx.raw(`ALTER TABLE kepler_ods.kdm1 ADD COLUMN IF NOT EXISTS ${col} ${tipo}`);
  }
  if (!(await trx.raw(`SELECT to_regclass('${vistaDelCorte.VISTA}') AS v`)).rows[0].v) {
    await trx.raw(`CREATE VIEW ${vistaDelCorte.VISTA} WITH (security_invoker = true) AS ${vistaDelCorte.SELECT_SQL}`);
  }
  // Lo que `document()` lee para nombrar la plaza de origen antes del corte de Wincaja; aquí no aporta filas.
  for (const [v, cols] of [['analytics.v_transfer_true_origin', ['sucursal_kepler', 'folio', 'doc_serie', 'origen_veredicto', 'origen_rama_wincaja', 'ticket_ref', 'ticket_tecleado']],
    ['analytics.v_branch_erp_cutover', ['wincaja_source_branch', 'kepler_code']]]) {
    if (!(await trx.raw(`SELECT to_regclass('${v}') AS v`)).rows[0].v) await trx.raw(`CREATE VIEW ${v} AS SELECT ${cols.map((x) => `NULL::text AS ${x}`).join(', ')} WHERE false`);
    await trx.raw(`GRANT SELECT ON ${v} TO app_runtime`);
  }
  await trx.raw('GRANT USAGE ON SCHEMA kepler_ods, analytics, commercial, public TO app_runtime');
  await trx.raw(`GRANT SELECT ON kepler_ods.kdm1, ${vistaDelCorte.VISTA}, analytics.stock_movements, analytics.transfer_dest_map,
    analytics.gl_poliza_lines, commercial.warehouses, commercial.stock_movement_audits, public.products TO app_runtime`);
}

(async () => {
  try {
    const Svc = cargarServicio();
    await knex.transaction(async (trx) => {
      await trx.raw(`SET LOCAL app.tenant_id = '${T}'`);
      await moldesDeKepler(trx);
      const alta = async (code, name) => { const [w] = await trx('commercial.warehouses').insert({ tenant_id: T, code, name, kepler_code: code }).returning('id'); return w.id || w; };
      const cedis = await alta(CA, 'Prueba MX.2.10 CEDIS');
      const morelia = await alta(CB, 'Prueba MX.2.10 Morelia');
      const canindo = await alta(CD, 'Prueba MX.2.10 Canindo');
      await trx('analytics.transfer_dest_map').insert([[CA, cedis], [CB, morelia], [CD, canindo]]
        .map(([c, w]) => ({ tenant_id: T, dest_code: c, dest_label: c, warehouse_id: w })));

      const salida = (wh, folio, fecha, sku, qty) => ({
        tenant_id: T, warehouse_id: wh, doc_date: fecha, genero: 'U', naturaleza: 'D', doc_type: '41', doc_code: 'TrsfShip',
        movement_kind: 'salida', movement_label: 'Traspaso a sucursal', doc_serie: '2', folio, signed_qty: -qty, qty, amount: qty * 10,
        source_branch: 'TEST', sku, dest_code: CD, dest_label: CD,
      });
      const recepcion = (folio, padre, fecha, sku, qty) => ({
        tenant_id: T, warehouse_id: canindo, doc_date: fecha, genero: 'U', naturaleza: 'A', doc_type: '50', doc_code: 'TrsfRcv',
        movement_kind: 'entrada', movement_label: 'Recepción de traspaso', doc_serie: '1', folio, signed_qty: qty, qty, amount: qty * 10,
        source_branch: 'TEST', sku, parent_group: '41', parent_serie: '2', parent_folio: padre,
      });
      const [R1, R2, R3, R4, R5, R6] = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'].map((r) => `${P}-${r}`);
      await trx('analytics.stock_movements').insert([
        salida(cedis, F, '2025-12-05', 'T210-1', 10), salida(cedis, F, '2025-12-05', 'T210-2', 20), salida(cedis, F, '2025-12-05', 'T210-3', 30),
        recepcion(R1, F, '2025-12-08', 'T210-1', 10), recepcion(R1, F, '2025-12-08', 'T210-2', 20), recepcion(R1, F, '2025-12-08', 'T210-3', 30),
        salida(morelia, F, '2025-12-23', 'T210-9', 150),
        salida(cedis, G, '2025-12-05', 'T210-5', 40), recepcion(R2, G, '2025-12-09', 'T210-5', 35),
        salida(morelia, G, '2025-12-12', 'T210-5', 35),
        salida(cedis, H, '2025-12-05', 'T210-6', 20), recepcion(R3, H, '2025-12-06', 'T210-6', 20),
      ]);
      /** La recepción como la guarda Kepler: `c10` = de dónde viene. */
      const enKepler = (folio, padre, fecha, origen) => trx('kepler_ods.kdm1').insert({
        sucursal: CD, c1: CD, c2: 'U', c3: 'A', c4: 50, c5: 1, c6: folio, c9: fecha, c68: fecha, c69: '10:00', c43: 'N', c10: origen, c37: 41, c38: 2, c39: padre,
      });
      await enKepler(R1, F, '2025-12-08', CA);
      await enKepler(R2, G, '2025-12-09', CA);
      await enKepler(R3, H, '2025-12-06', `${P}-DESCONOCIDO`);
      // El mayor 515: la entrada de R1 y SÓLO la póliza de salida de Morelia (la de CEDIS todavía no está).
      const poliza = (wh, suc, tipo, folio, cuenta, cargo) => ({ tenant_id: T, source: 'kepler', sucursal: suc, ejercicio: 2025, periodo: 12, tipo_pol: tipo, folio,
        cuenta, cargo_abono: cargo, importe: 600, anio_mes: '2025-12', warehouse_id: wh });
      await trx('analytics.gl_poliza_lines').insert([
        poliza(canindo, CD, 'UA5001', R1, '515-001-000', 'A'), poliza(morelia, CB, 'UD4102', F, '515-002-000', 'C'),
      ]);
      await trx('analytics.gl_poliza_lines').whereIn('folio', [R1, F]).where({ tenant_id: T }).update({ warehouse_id: trx.raw('CASE WHEN folio = ? THEN ?::uuid ELSE ?::uuid END', [R1, canindo, morelia]) });

      const servicio = () => new Svc({ run: (fn) => fn(trx) }, { requireTenantId: () => T, get: () => ({ username: 'prueba-mx210' }) });
      const comoApp = async (fn) => { await trx.raw('SET LOCAL ROLE app_runtime'); const r = await fn(); await trx.raw('RESET ROLE'); return r; };
      const rango = { from: '2025-12-01', to: '2025-12-31' };
      const doc = (svc, warehouse_id, folio, doc_code = 'TrsfShip', doc_serie = '2') => comoApp(() => svc.document({ folio, warehouse_id, doc_code, doc_serie }));
      const lista = async (svc) => (await comoApp(() => svc.lines({ ...rango, warehouse_ids: [cedis, morelia, canindo].join(','), dest_kinds: 'sucursal,ruta,cliente', pageSize: 200 }))).rows;
      const fila = (rows, wh, folio) => rows.find((r) => r.warehouse_id === wh && r.folio === folio) || {};
      const cuadre = async (svc) => (await comoApp(() => svc.transfersPhysical({ ...rango, transfer_wh_ids: canindo, dest_kinds: 'sucursal,ruta,cliente' }))).check;
      const enCuadre = (c, wh, folio) => c.rows.filter((r) => r.origin_wh_id === wh && r.origin_folio === folio);

      const svc = servicio();
      console.log('\n[1] El caso reportado: dos embarques con el mismo folio, serie y destino; una sola recepción');
      const b = (await doc(svc, morelia, F)).counterpart;
      ok(b.status === 'sin_recepcion' && b.docs.length === 0, 'el documento de Morelia NO tiene recepción', { status: b.status, docs: b.docs.map((d) => d.folio) });
      const a = (await doc(svc, cedis, F)).counterpart;
      ok(a.status === 'ok' && a.docs[0].folio === R1, 'el de CEDIS sigue recibido, con su recepción', { status: a.status });
      const r1 = (await doc(svc, canindo, R1, 'TrsfRcv', '1')).counterpart;
      ok(r1.status === 'ok' && r1.docs[0].warehouse_id === cedis, 'la recepción abierta nombra a CEDIS como origen', { status: r1.status });
      const l = await lista(svc);
      ok(fila(l, morelia, F).transfer_status === 'sin_acuse', 'en la lista del Diario, Morelia sale sin recepción (de 2025: «sin acuse»)', fila(l, morelia, F).transfer_status);
      ok(fila(l, cedis, F).transfer_status === 'completado' && fila(l, canindo, R1).transfer_status === 'completado', 'y CEDIS y su recepción, «completado»');
      const c = await cuadre(svc);
      const bc = enCuadre(c, morelia, F);
      ok(bc.length === 1 && bc[0].status === 'sin_recepcion', 'en el Cuadre, Morelia aparece UNA vez y pendiente (antes no aparecía)', bc.map((r) => r.status));
      ok(enCuadre(c, cedis, F).map((r) => r.status).join() === 'ok', 'en el Cuadre, CEDIS cuadra', enCuadre(c, cedis, F).map((r) => r.status));
      const inc = (await comoApp(() => svc.exceptions({ ...rango, transfer_wh_ids: canindo, pageSize: 200 }))).rows.filter((r) => r.tipo === 'traspaso' && r.documento.folio === F);
      ok(inc.length === 1 && inc[0].documento.warehouse_id === morelia && !inc[0].excepciones.includes('diferencia'), 'Incidencias avisa del de Morelia, y no como diferencia', inc.map((r) => r.excepciones));

      console.log('\n[2] CONTROL: una diferencia verdadera no se tapa con el embarque que se parece más en cantidad');
      const cg = (await doc(svc, cedis, G)).counterpart;
      ok(cg.status === 'diferencia' && Number(cg.delta) === -5, 'CEDIS mandó 40 y llegaron 35: diferencia de −5', { status: cg.status, delta: cg.delta });
      ok((await doc(svc, morelia, G)).counterpart.status === 'sin_recepcion', 'el de Morelia (35 piezas) sigue sin recibirse');
      ok(enCuadre(c, cedis, G).map((r) => r.status).join() === 'diferencia' && enCuadre(c, morelia, G).map((r) => r.status).join() === 'sin_recepcion', 'el Cuadre dice lo mismo',
        [enCuadre(c, cedis, G), enCuadre(c, morelia, G)].map((x) => x.map((r) => r.status)));
      ok(fila(l, cedis, G).transfer_status === 'diferencia' && fila(l, morelia, G).transfer_status === 'sin_acuse', 'y la lista también');

      console.log('\n[3] Una recepción cuyo origen no se reconoce se parea como antes');
      ok((await doc(svc, cedis, H)).counterpart.status === 'ok' && enCuadre(c, cedis, H).map((r) => r.status).join() === 'ok', 'el embarque H sigue recibido');

      console.log('\n[4] El mayor 515 no liga la entrada con la salida de otra sucursal');
      const mayor = (await comoApp(() => svc.transfersLedgerDetail(rango, { search: P }))).entries || [];
      const entrada = mayor.find((r) => r.kind === 'entrada' && r.folio === R1);
      ok(entrada && entrada.bucket === 'sin_rastro', 'la entrada R1 queda sin rastro hasta que esté la póliza de CEDIS', entrada && entrada.bucket);

      console.log('\n[5] ⛔ NEGATIVA: sin mirar el origen vuelve el error reportado');
      const ciego = servicio();
      ciego.hayOrigenDeclarado = async () => false;
      const bn = (await doc(ciego, morelia, F)).counterpart;
      ok(bn.status === 'diferencia' && bn.docs[0].folio === R1, 'Morelia sale «recibido con diferencia» con la recepción de CEDIS', { status: bn.status });
      const cn = await cuadre(ciego);
      ok(enCuadre(cn, morelia, F).length === 0, 'y desaparece del Cuadre', enCuadre(cn, morelia, F).map((r) => r.status));
      ok(enCuadre(cn, morelia, G).map((r) => r.status).join() === 'ok', 'y la diferencia verdadera de CEDIS se tapa con Morelia', enCuadre(cn, morelia, G).map((r) => r.status));
      const en = ((await comoApp(() => ciego.transfersLedgerDetail(rango, { search: P }))).entries || []).find((r) => r.kind === 'entrada' && r.folio === R1);
      ok(en && en.bucket !== 'sin_rastro', 'y el mayor la liga con la póliza de Morelia', en && en.bucket);

      console.log('\n[6] Cuando Canindo captura la de Morelia, los dos quedan cerrados');
      await trx('analytics.stock_movements').insert([recepcion(R4, F, '2025-12-26', 'T210-9', 150)]);
      await enKepler(R4, F, '2025-12-26', CB);
      const c2 = await cuadre(svc);
      ok([cedis, morelia].every((w) => enCuadre(c2, w, F).map((r) => r.status).join() === 'ok'), 'los dos embarques del folio repetido cuadran, cada uno con su recepción');
      ok((await doc(svc, morelia, F)).counterpart.docs[0]?.folio === R4, 'y el documento de Morelia muestra la suya');

      console.log('\n[7] La misma recepción capturada dos veces, la primera con otro origen (Zamora Centro 0000434 y 0000435)');
      await trx('analytics.stock_movements').insert([salida(morelia, K, '2025-12-16', 'T210-7', 24), recepcion(R5, K, '2025-12-23', 'T210-7', 24), recepcion(R6, K, '2025-12-23', 'T210-7', 24)]);
      await enKepler(R5, K, '2025-12-23', CA);
      await enKepler(R6, K, '2025-12-23', CB);
      const rec = (chk, folio) => chk.rows.filter((r) => r.rcv_folio === folio).map((r) => r.status).join();
      const c3 = await cuadre(svc);
      ok(rec(c3, R6) === 'ok' && rec(c3, R5) === 'sin_origen', 'la buena cuadra y la repetida sale «sin origen»', [rec(c3, R6), rec(c3, R5)]);
      ok(rec(await cuadre(ciego), R5) === 'ok', '⛔ NEGATIVA: sin mirar el origen, la repetida también cuadraba');
      throw new Error(RB);
    }).catch((e) => { if (!e.message.includes(RB)) throw e; });
  } catch (e) {
    fail++;
    console.error('\nERROR:', e.message, '\n', e.stack?.split('\n').slice(1, 4).join('\n'));
  } finally {
    await knex.destroy();
  }
  console.log(`\nMX.2.10 pareo por el origen que declara la recepción → ${pass} ✓ · ${fail} ✗`);
  process.exit(fail ? 1 : 0);
})();
