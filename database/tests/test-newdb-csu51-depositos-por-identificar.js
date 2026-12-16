/* eslint-disable no-console */
/**
 * `[CSU.51]` R1 — **Depósitos por identificar, contra Postgres real**: el servicio de verdad
 * (`depositos-por-identificar.service.ts`, con su consulta, su armador y el motor), **como `app_runtime` y con el tenant
 * fijado**. Siembra en UNA transacción que se revierte; sólo la carrera de dos personas (K) escribe de verdad, en un tenant
 * inventado que se borra al terminar. Sucursales, cuentas, clientes y folios inventados (repositorio público).
 *
 *   A. Cada quien ve su lista y nada más; el saldo de la cuenta no sale en ninguna respuesta.
 *   B. Un clic identifica varios depósitos; repetirlo no escribe nada.
 *   C. Otra persona con otra respuesta: gana la primera, y la segunda recibe quién y qué. Corregir anula e inserta.
 *   D. Un depósito que junta dos días de venta se parte, y las partes suman; si no suman, o el día es posterior, no se guarda.
 *   E. Deshacer devuelve el depósito a su lista; deshacerlo otra vez no hace nada.
 *   F. Telemarketing: el cliente llega al renglón del libro y se quita al deshacer. Toma uno de las sucursales por su importe.
 *   G. Tesorería: «no es venta» llega como categoría puesta a mano; al deshacer la vuelve a decidir el motor.
 *   H. Nadie contesta lo que no es de su lista.
 *   I. Pasarlo a otra lista, con su nota, y regresarlo. Sale en «lo último» hasta que alguien lo contesta.
 *   J. Kepler: coincide, dice otra cosa (se ven las dos, ninguna se pisa), falta, y de quién es el cobro de un cliente.
 *   K. Dos personas a la vez en dos conexiones: se guarda una sola respuesta.
 *   M. Hasta dónde llega el estado de cuenta de cada cuenta, y cuáles le avisan a cada lista.
 *   L. La tabla: sin DELETE, RLS de lectura y escritura, y las restricciones de cada clase de respuesta.
 *   Sin la tabla o sin el ODS en el destino: NO MEDIDO, nunca verde.
 */
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('crypto');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
const RAIZ = path.resolve(__dirname, '..', '..');

let pass = 0, fail = 0, nm = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m, extra !== undefined ? JSON.stringify(extra) : ''); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

let Servicio, consulta;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', target: 'es2021', esModuleInterop: true, moduleResolution: 'node', ignoreDeprecations: '6.0',
      experimentalDecorators: true, emitDecoratorMetadata: true },
  });
  require('reflect-metadata');
  const ts = require('typescript');
  const cfg = ts.parseConfigFileTextToJson('tsconfig.base.json', fs.readFileSync(path.join(RAIZ, 'tsconfig.base.json'), 'utf8')).config;
  const paths = cfg.compilerOptions.paths || {};
  const Module = require('module');
  const orig = Module._resolveFilename;
  Module._resolveFilename = function (req, ...rest) {
    return orig.call(this, paths[req] ? path.join(RAIZ, paths[req][0]) : req, ...rest);
  };
  const DIR = path.join(RAIZ, 'libs/finance/src/lib/bank/depositos-por-identificar');
  Servicio = require(path.join(DIR, 'depositos-por-identificar.service.ts')).DepositosPorIdentificarService;
  consulta = require(path.join(DIR, 'depositos-por-identificar.query.ts'));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio con ts-node: ${e.message}`);
  process.exit(2);
}

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-csu51-depositos-por-identificar');

const TABLA = 'finance.bank_deposit_identifications';
const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000c5051';
const masDias = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
const D = masDias(HOY, -3), V = masDias(D, -1), V2 = masDias(D, -2);
const SALDO = 98765432.1;

const ana = { id: '00000000-0000-0000-0000-0000000c51a1', nombre: 'Ana', colas: ['tiendas'] };
const beto = { id: '00000000-0000-0000-0000-0000000c51b2', nombre: 'Beto', colas: ['tiendas'] };
const tere = { id: '00000000-0000-0000-0000-0000000c51c3', nombre: 'Tere', colas: ['telemarketing'] };
const tomas = { id: '00000000-0000-0000-0000-0000000c51d4', nombre: 'Tomás', colas: ['tiendas', 'telemarketing', 'tesoreria'] };

/** Una cuenta con su archivo, sus renglones de la descarga y sus renglones del libro, casados con Kepler si se pide. */
async function sembrarCuenta(db, tenant, etiqueta, renglones, hasta = D) {
  const cuenta = (await db('finance.bank_accounts').insert({ tenant_id: tenant, bank: 'BBVA', account_label: etiqueta }).returning('id'))[0].id;
  const estado = (await db('finance.bank_statements').insert({ tenant_id: tenant, bank_account_id: cuenta, period: D.slice(0, 7) }).returning('id'))[0].id;
  const archivo = (await db('finance.bank_statement_files').insert({
    tenant_id: tenant, bank_account_id: cuenta, bank: 'bbva', file_sha1: `csu51-${etiqueta}-${tenant.slice(-4)}`, date_from: masDias(D, -40), date_to: hasta, lines_in_file: renglones.length,
    lines_new: renglones.length, opening_balance: 0, closing_balance: 0, total_in: 0, total_out: 0, balance_ok: true, account_check: 'en_archivo',
  }).returning('id'))[0].id;
  const ids = {};
  let n = 0;
  for (const r of renglones) {
    const llave = `csu51|${etiqueta}|${r.k}`;
    ids[r.k] = (await db('finance.bank_statement_lines').insert({
      tenant_id: tenant, file_id: archivo, bank_account_id: cuenta, line_no: ++n, seq: n, movement_date: r.fecha || D, concept: r.concepto, amount_in: r.importe, amount_out: 0,
      running_balance: SALDO, line_key: llave, reference: r.referencia || null,
    }).returning('id'))[0].id;
    if (r.sinLibro) continue; // la cuenta todavía no se concilia con Kepler
    const mov = (await db('finance.bank_movements').insert({
      tenant_id: tenant, statement_id: estado, bank_account_id: cuenta, movement_date: r.fecha || D, concept: r.concepto, amount_in: r.importe, client_uuid: `banco:${llave}`,
      sync_source: 'banco', classified_by: 'banco',
    }).returning('id'))[0].id;
    if (r.kepler) {
      await db('finance.bank_recon_matches').insert({
        tenant_id: tenant, bank_movement_id: mov, kepler_sucursal: r.kepler.suc, kepler_doc_tipo: r.kepler.doc, kepler_doc_folio: r.kepler.folio, kepler_amount: r.importe, match_type: 'exact',
      });
    }
  }
  return ids;
}

const sembrarArqueo = (db, suc, dia, caja, turno) => db('kepler_ods.kdpv_folio_caja').insert({ sucursal: suc, c1: suc, c2: String(caja), c3: turno, c5: dia });

async function principal() {
  const hay = (await knex.raw(`SELECT to_regclass(?) t, to_regclass('kepler_ods.kdm1') k, to_regclass('kepler_ods.kdpv_folio_caja') a, to_regclass('kepler_ods.kdud') c,
    to_regclass('analytics.kepler_kdm5_vigente') v, to_regclass('analytics.kepler_bank_movements') b`, [TABLA])).rows[0];
  if (!hay.t) return noMedido(`la base no tiene ${TABLA} (falta la migración 20261216015451)`);
  if (!hay.k || !hay.a || !hay.c || !hay.v || !hay.b) return noMedido('la base no tiene el ODS de Kepler');

  await knex.transaction(async (trx) => {
    // ── Siembra, como dueño de la base (los disparadores del ODS no son de esta prueba). ──
    await trx.raw(`SET LOCAL session_replication_role = replica`);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
    await sembrarArqueo(trx, 'Z6', V, 1, 901);
    await sembrarArqueo(trx, 'Z8', V2, 2, 902);
    for (const [suc, clave, nombre] of [['Z6', 'C9001', 'ABARROTES  UNO\r\n'], ['Z8', 'C9001', 'DULCERIA DOS'], ['Z6', 'C9002', 'TIENDITA TRES'], ['Z6', 'C9003', 'NO USAR VIEJA']]) {
      await trx('kepler_ods.kdud').insert({ sucursal: suc, c2: clave, c3: nombre });
    }
    const doc = (suc, c3, c4, folio, x = {}) => trx('kepler_ods.kdm1').insert({ sucursal: suc, c1: suc, c2: 'U', c3, c4, c5: 1, c6: folio, c9: V, c43: '', ...x });
    // El corte Z6 de la caja 1-901 (venta de V, aunque Kepler lo fechó un día después) y el cobro que lo pagó.
    await doc('Z6', 'D', 23, '0000501', { c9: D, c11: 'Caja 1-901' });
    await doc('Z6', 'A', 5, '0000701', { c9: D, c16: 700 });
    await trx('kepler_ods.kdm5').insert({ sucursal: 'Z6', c1: 'Z6', c2: 'U', c3: 'A', c4: 5, c5: 1, c6: '0000701', c7: 1, c8: 'D', c9: 23, c10: 1, c11: '0000501', c13: 700 });
    await doc('Z8', 'A', 7, '0000801', { c9: D, c10: 'C9001', c16: 800 });

    const historia = (documento, serie = 'H') => Array.from({ length: 20 }, (_, i) => ({
      k: `h${i}`, fecha: masDias(D, -35), concepto: `DEPOSITO EN EFECTIVO/${String(i).padStart(7, '0')}`, importe: 10 + i, kepler: { doc: documento, suc: 'Z6', folio: `${serie}${i}` },
    }));
    const e = (k, importe, concepto, kepler) => ({ k, importe, concepto: concepto || `DEPOSITO EN EFECTIVO/${String(Math.round(importe)).padStart(7, '0')}`, kepler });
    const s = await sembrarCuenta(trx, T, 'ZT51', [...historia('U-A-5'), e('a', 100), e('b', 200), e('dos', 300), e('c', 450.25), e('paso', 500), e('kep', 700, null, { doc: 'U-A-5', suc: 'Z6', folio: '0000701' })]);
    const c = await sembrarCuenta(trx, T, 'ZC51', [...historia('U-A-7'), e('x', 600, 'DEPOSITO EN EFECTIVO/0000600000C9001'), e('y', 800, null, { doc: 'U-A-7', suc: 'Z8', folio: '0000801' }), e('z', 333),
      // El banco dice que es de un cliente y Kepler que es de una tienda; y uno de una cuenta que no se concilia.
      e('cruce', 640, 'DEPOSITO EN EFECTIVO/0000640000C9002', { doc: 'U-A-5', suc: 'Z6', folio: '0000777' }), { ...e('libre', 655, 'DEPOSITO EN EFECTIVO/0000655000C9002'), sinLibro: true }]);
    const r = await sembrarCuenta(trx, T, 'ZR51', [e('p', 900, 'DEPOSITOS DIVERSOS/0000900')]);
    await sembrarCuenta(trx, T, 'ZA51', historia('U-A-5', 'A'), masDias(D, -20));
    consulta.olvidarHistoria();

    // ── Desde aquí, la aplicación. ──
    await trx.raw(`SET LOCAL session_replication_role = origin`);
    await trx.raw('SET LOCAL ROLE app_runtime');
    const svc = new Servicio({ run: (_t, fn) => trx.transaction(async (sp) => fn(sp)) }, { requireTenantId: () => T });
    svc.logger = { log: () => undefined, warn: () => undefined, error: () => undefined };
    const filas = async (id) => (await trx.raw(`SELECT kind, branch, to_char(sale_date,'YYYY-MM-DD') d, customer_code, category_code, queue, amount::float8 a, created_by_name q, void_reason v, act_id::text act
      FROM ${TABLA} WHERE statement_line_id = ? ORDER BY (voided_at IS NULL), part_no`, [id])).rows;
    const libro = async (id) => (await trx.raw(`SELECT bm.customer_code, bm.customer_nota, bm.customer_declared_by, bm.classified_by, bm.category_reason, mc.code FROM finance.bank_statement_lines l
      JOIN finance.bank_movements bm ON bm.client_uuid = 'banco:' || l.line_key LEFT JOIN finance.movement_categories mc ON mc.id = bm.category_id WHERE l.id = ?`, [id])).rows[0];
    const rango = { desde: D, hasta: D };
    const enLista = async (q, cola) => (await svc.lista(q, { ...rango, cola })).depositos.map((x) => x.id);
    const tienda = (sucursal, ...dias) => ({ tipo: 'tienda', sucursal, dias });
    const falla = async (fn) => { try { await fn(); return ''; } catch (x) { return x.message; } };

    console.log('\nA. Cada quien, su lista');
    const la = await svc.lista(ana, rango);
    ok(JSON.stringify(la.depositos.map((x) => x.importe).sort((x, y) => x - y)) === '[100,200,300,450.25,500]', 'la gestora ve los cinco de las sucursales que nadie ha identificado', la.depositos.map((x) => x.importe));
    ok(la.colas.length === 1 && la.colas[0].faltan === 5 && la.solos === 1 && la.por_persona === 0, 'cuántos faltan, cuántos salieron solos (el que ya está en Kepler) y cuántos dijo alguien', [la.colas, la.solos, la.por_persona]);
    const lt = await svc.lista(tere, rango);
    ok(JSON.stringify(lt.depositos.map((x) => x.importe).sort((x, y) => x - y)) === '[333,600]', 'telemarketing no recibe depósitos de las sucursales', lt.depositos.map((x) => x.importe));
    ok(lt.solos === 3, 'el que el banco dice que es de un cliente se cuenta en la de telemarketing aunque Kepler diga una tienda: ahí es donde se ve', lt.solos);
    const pista = lt.depositos.find((x) => x.importe === 600)?.pista;
    ok(pista && pista.texto === 'C9001' && pista.clientes.map((x) => `${x.sucursal} ${x.nombre}`).sort().join() === 'Z6 ABARROTES UNO,Z8 DULCERIA DOS', 'la clave que existe en dos sucursales sale como pista, con el nombre de cada una', pista);
    const li = await svc.lista(tomas, rango);
    ok(li.colas.map((x) => x.faltan).join() === '5,2,1', 'Tesorería ve las tres listas', li.colas);
    ok(/tuya/.test(await falla(() => svc.lista(ana, { ...rango, cola: 'telemarketing' }))), 'pedir la lista de otra área se niega');
    const todo = JSON.stringify([la, lt, li, await svc.identificados(tomas, rango)]);
    ok(!todo.includes('98765432') && !/saldo|balance/i.test(todo), '⛔ el saldo de la cuenta no sale en ninguna respuesta');

    console.log('\nB. Un clic, varios depósitos');
    const r1 = await svc.identificar(ana, { ids: [s.a, s.b], respuesta: tienda('Z6', { dia_venta: V }) });
    const fa = await filas(s.a), fb = await filas(s.b);
    ok(r1.guardados.length === 2 && fa.length === 1 && fb.length === 1 && fa[0].act === fb[0].act && fa[0].act === r1.act_id, 'los dos quedan con el mismo clic', r1);
    ok(fa[0].a === 100 && fb[0].a === 200 && fa[0].branch === 'Z6' && fa[0].d === V && fa[0].q === 'Ana', 'cada uno con su importe entero, la sucursal, el día de la venta y quién lo dijo', fa[0]);
    const r1b = await svc.identificar(ana, { ids: [s.a, s.b], respuesta: tienda('Z6', { dia_venta: V }) });
    ok(r1b.guardados.length === 2 && (await filas(s.a)).length === 1 && r1b.act_id === r1.act_id, 'repetir el clic no escribe nada y contesta que está guardado', r1b);
    const l2 = await svc.lista(ana, rango);
    ok(l2.depositos.length === 3 && l2.por_persona === 2 && l2.ultimos.length === 1 && l2.ultimos[0].ids.length === 2 && l2.ultimos[0].importe === 300, 'salen de la lista y aparecen en «lo último», con su suma', l2.ultimos);
    ok((await svc.lista(beto, rango)).ultimos.length === 0, '«lo último» es de cada quien: Beto no ve el clic de Ana');

    const otroDia = await svc.identificar(tomas, { ids: [s.c], respuesta: tienda('Z6', { dia_venta: V }) });
    ok((await svc.lista(tomas, { ...rango, cola: 'tesoreria' })).ultimos[0]?.act_id === otroDia.act_id, 'Tesorería ve lo último que hizo, esté en la lista que esté');
    await svc.deshacer(tomas, { act_id: otroDia.act_id });

    console.log('\nC. Dos personas');
    const r2 = await svc.identificar(beto, { ids: [s.a], respuesta: tienda('Z8', { dia_venta: V }) });
    ok(r2.act_id === null && r2.no_guardados[0]?.motivo === 'ya_identificado' && r2.no_guardados[0].actual.por === 'Ana' && r2.no_guardados[0].actual.destino.partes[0].sucursal === 'Z6', 'gana la primera y la segunda recibe quién y qué dijo', r2);
    ok((await filas(s.a)).length === 1, 'y no se escribió nada');
    const r3 = await svc.identificar(beto, { ids: [s.a], respuesta: tienda('Z8', { dia_venta: V }), corrige: r1.act_id });
    const f3 = await filas(s.a);
    ok(r3.guardados.length === 1 && f3.length === 2 && f3[0].v === 'corregido' && f3[1].v === null && f3[1].branch === 'Z8' && f3[1].q === 'Beto', 'corregir anula la anterior e inserta la nueva: las dos quedan', f3);
    ok((await svc.identificar(ana, { ids: [s.a], respuesta: tienda('Z6', { dia_venta: V }), corrige: r1.act_id })).no_guardados[0]?.motivo === 'ya_identificado', 'corregir viendo una respuesta vieja no pisa la nueva');

    console.log('\nD. Dos días de venta en un depósito');
    const mal = await svc.identificar(ana, { ids: [s.dos], respuesta: tienda('Z6', { dia_venta: V, importe: 100 }, { dia_venta: V2, importe: 199.99 }) });
    ok(mal.no_guardados[0]?.motivo === 'invalido' && /no suman/.test(mal.no_guardados[0].detalle), 'si las partes no suman al centavo, no se guarda', mal);
    const razon = async (respuesta) => (await svc.identificar(ana, { ids: [s.dos], respuesta })).no_guardados[0]?.detalle ?? 'se guardó';
    ok(/posterior/.test(await razon(tienda('Z6', { dia_venta: masDias(D, 1) }))), 'una venta posterior al depósito no se guarda');
    ok(/Falta el día/.test(await razon(tienda('Z6', { dia_venta: '2026-02-31' }))), 'un día que no existe no llega a la base');
    ok(/no existe/.test(await razon(tienda('Z7', { dia_venta: V }))), 'una sucursal que no existe tampoco');
    ok(/un solo día/.test(await falla(() => svc.identificar(ana, { ids: [s.dos, s.c], respuesta: tienda('Z6', { dia_venta: V, importe: 1 }, { dia_venta: V2, importe: 1 }) }))), 'con varios depósitos a la vez no se parten días');
    const bien = await svc.identificar(ana, { ids: [s.dos], respuesta: tienda('Z6', { dia_venta: V, importe: 100.01 }, { dia_venta: V2, importe: 199.99 }) });
    const fd = await filas(s.dos);
    ok(bien.guardados.length === 1 && fd.length === 2 && fd[0].d === V && fd[1].d === V2 && Math.round((fd[0].a + fd[1].a) * 100) === 30000, 'partido, las partes suman el depósito', fd);

    console.log('\nE. Deshacer');
    ok((await svc.deshacer(ana, { act_id: bien.act_id })).deshechos.length === 1 && (await filas(s.dos)).every((f) => f.v === 'deshecho'), 'se anulan todas sus partes');
    ok((await enLista(ana)).includes(s.dos), 'y el depósito vuelve a su lista');
    ok((await svc.deshacer(ana, { act_id: bien.act_id })).deshechos.length === 0, 'deshacerlo otra vez no hace nada');
    ok((await svc.deshacer(ana, { act_id: r1.act_id, ids: [s.b] })).deshechos.join() === s.b && (await filas(s.b))[0].v === 'deshecho' && (await filas(s.a))[1].v === null, 'se puede deshacer uno solo del clic');

    console.log('\nF. Telemarketing');
    const cli = { tipo: 'cliente', sucursal: 'Z8', cliente: 'C9001' };
    const rx = await svc.identificar(tere, { ids: [c.x], respuesta: cli });
    const bx = await libro(c.x);
    ok(rx.guardados.length === 1 && bx.customer_code === 'C9001' && bx.customer_declared_by === 'Tere', 'el cliente llega al renglón del libro, con quién lo dijo', bx);
    ok((await svc.lista(tere, rango)).ultimos[0]?.cliente_nombre === 'DULCERIA DOS', 'y sale con su nombre en «lo último»');
    ok(/no existe en esa sucursal/.test((await svc.identificar(tere, { ids: [c.z], respuesta: { tipo: 'cliente', sucursal: 'Z8', cliente: 'C9002' } })).no_guardados[0]?.detalle), 'la clave de otra sucursal no vale');
    await svc.deshacer(tere, { act_id: rx.act_id });
    ok((await libro(c.x)).customer_code === null, 'al deshacer se quita del libro');
    const bus = await svc.porImporte(tere, '$450.25');
    ok(bus.total === 1 && bus.depositos.length === 1 && bus.depositos[0].id === s.c && bus.depositos[0].cola === 'tiendas', 'encuentra por su importe exacto el que está en la lista de las sucursales', bus);
    const rt = await svc.identificar(tere, { ids: [s.c], respuesta: cli });
    ok(rt.guardados.length === 1 && !(await enLista(ana)).includes(s.c), 'lo toma, y deja de estar en la de las sucursales');
    const tomado = await svc.identificar(ana, { ids: [s.c], respuesta: tienda('Z6', { dia_venta: V }) });
    ok(tomado.no_guardados[0]?.motivo === 'ya_identificado' && tomado.no_guardados[0].actual?.cliente_nombre === 'DULCERIA DOS', 'si la gestora llega después, se le dice quién y de qué cliente', tomado);
    ok(/no está en tu lista/.test((await svc.identificar(tere, { ids: [s.kep], respuesta: cli, corrige: null })).no_guardados[0]?.detalle), 'pero no toma uno de las sucursales que ya está identificado');
    const busca = await svc.clientes('tiendíta');
    ok(busca.length === 1 && busca[0].cliente === 'C9002', 'buscar cliente ignora acentos y mayúsculas', busca);
    ok((await svc.clientes('c900')).map((x) => `${x.sucursal}${x.cliente}`).sort().join() === 'Z6C9001,Z6C9002,Z8C9001', 'por clave, en todas las sucursales y sin las dadas de baja', await svc.clientes('c900'));

    console.log('\nG. Tesorería');
    const rp = await svc.identificar(tomas, { ids: [r.p], respuesta: { tipo: 'no_es_venta', categoria: 'prestamo_recibido' } });
    const bp = await libro(r.p);
    ok(rp.guardados.length === 1 && bp.code === 'prestamo_recibido' && bp.classified_by === 'manual', '«no es venta» llega al libro como categoría puesta a mano', [rp, bp]);
    ok(/Elige qué es/.test((await svc.identificar(tomas, { ids: [s.b], respuesta: { tipo: 'no_es_venta', categoria: 'inventada' } })).no_guardados[0]?.detalle), 'una categoría inventada no se guarda');
    await svc.deshacer(tomas, { act_id: rp.act_id });
    const bp2 = await libro(r.p);
    ok(bp2.classified_by !== 'manual' && bp2.code !== 'prestamo_recibido' && (bp2.code || bp2.category_reason), 'al deshacer, la categoría la vuelve a decidir el motor', bp2);

    console.log('\nH. Lo que no es de su lista');
    const niega = async (q, id, respuesta) => /no está en tu lista/.test((await svc.identificar(q, { ids: [id], respuesta })).no_guardados[0]?.detalle);
    ok(await niega(ana, c.z, tienda('Z6', { dia_venta: V })), 'la gestora no contesta uno de telemarketing');
    ok(await niega(ana, s.b, cli), 'ni dice de qué cliente es');
    ok(await niega(tere, s.b, tienda('Z6', { dia_venta: V })), 'telemarketing no dice de qué sucursal es');
    ok(await niega(tere, c.z, { tipo: 'no_es_venta', categoria: 'prestamo_recibido' }), '«no es venta» sólo lo dice Tesorería');
    ok(/no es de tu lista/.test(await falla(() => svc.deshacer(ana, { act_id: rt.act_id }))), 'ni deshace la respuesta de otra lista');

    console.log('\nI. Pasarlo');
    const pa = await svc.pasar(ana, { ids: [s.paso], a: 'telemarketing', nota: ' La señora dijo que es de la ruta ' });
    const enTere = (await svc.lista(tere, rango)).depositos.find((x) => x.id === s.paso);
    ok(pa.guardados.length === 1 && enTere?.pasado?.por === 'Ana' && enTere.pasado.nota === 'La señora dijo que es de la ruta' && !(await enLista(ana)).includes(s.paso), 'cambia de lista, con quién y su nota', [pa, enTere]);
    ok(/no está en tu lista/.test((await svc.pasar(ana, { ids: [s.paso], a: 'tesoreria' })).no_guardados[0]?.detalle), 'ya no es suyo para volver a pasarlo');
    ok((await svc.pasar(tere, { ids: [s.paso], a: 'tiendas' })).guardados.length === 1 && (await enLista(ana)).includes(s.paso), 'telemarketing lo regresa');
    ok((await svc.pasar(ana, { ids: [s.a], a: 'telemarketing' })).no_guardados[0]?.motivo === 'ya_identificado', 'uno ya identificado no se pasa');
    ok((await filas(s.paso)).filter((f) => f.v === null).length === 1, 'sólo un turno vigente', await filas(s.paso));

    const p3 = await svc.pasar(ana, { ids: [s.paso], a: 'telemarketing' });
    const u3 = (await svc.lista(ana, rango)).ultimos[0];
    ok(u3?.act_id === p3.act_id && u3.pasado_a === 'telemarketing' && u3.destino === null && u3.importe === 500, 'lo que pasó sale en «lo último», también después de recargar', u3);
    await svc.identificar(tere, { ids: [s.paso], respuesta: cli });
    ok(!(await svc.lista(ana, rango)).ultimos.some((x) => x.act_id === p3.act_id), 'ya contestado, deja de ofrecerse: deshacerlo no cambiaría nada');
    ok((await svc.deshacer(ana, { act_id: p3.act_id })).deshechos.length === 0 && (await filas(s.paso)).filter((f) => f.v === null).length === 2, 'y si de todos modos se pide, no se dice que se deshizo', await filas(s.paso));

    console.log('\nM. Hasta dónde llega el estado de cuenta');
    const nuestras = (x) => x.atrasadas.filter((a) => /^Z.51$/.test(a.cuenta)).map((a) => `${a.cuenta} ${a.hasta}`).join();
    const [ma, mt, mi] = [await svc.lista(ana, rango), await svc.lista(tere, rango), await svc.lista(tomas, { ...rango, cola: 'tesoreria' })];
    ok(ma.descarga_hasta === D && nuestras(ma) === `ZA51 ${masDias(D, -20)}`, 'la cuenta de las sucursales que se quedó atrás sale con su último día, aunque otra esté al día', ma.atrasadas);
    ok(nuestras(mt) === '' && nuestras(mi) === `ZA51 ${masDias(D, -20)}`, 'a telemarketing no se le avisa de una cuenta que no es suya; a Tesorería, sí', [mt.atrasadas, mi.atrasadas]);
    const antes = { desde: masDias(D, -60), hasta: masDias(D, -55) };
    ok((await svc.lista(ana, { ...antes })).descarga_hasta === null && (await svc.identificados(ana, antes)).descarga_hasta === null, 'de unos días sin ningún archivo no se dice que no falta ninguno');

    console.log('\nJ. Contra Kepler');
    let k = (await svc.identificados(tomas, rango)).depositos;
    const deKep = k.find((x) => x.id === s.kep);
    ok(deKep?.en_kepler === 'capturado' && deKep.destino?.partes[0].dia_venta === V && deKep.destino.partes[0].sucursal === 'Z6' && deKep.destino.partes[0].importe === 700, 'el cobro de la tienda trae el día de la venta de su caja, no el del documento', deKep);
    const deCli = k.find((x) => x.id === c.y);
    ok(deCli?.destino?.cliente === 'C9001' && deCli.cliente_nombre === 'DULCERIA DOS' && deCli.kepler.documento === 'U-A-7', 'el cobro de un cliente trae de quién es', deCli);
    ok(k.find((x) => x.id === s.a)?.en_kepler === 'falta', 'lo que dijo una persona y Kepler no tiene: falta capturarlo');
    ok(k.find((x) => x.id === c.libre)?.en_kepler === 'sin_dato', '⛔ de una cuenta que no se concilia no se dice que falta: no se sabe', k.find((x) => x.id === c.libre));
    const cruce = (await svc.identificados(tere, rango)).depositos.find((x) => x.id === c.cruce);
    const arregla = await svc.identificar(tere, { ids: [c.cruce], respuesta: cli, corrige: null });
    ok(cruce?.cola === 'telemarketing' && cruce.en_kepler === 'distinto' && arregla.guardados.length === 1, 'el que se ve en su lista se puede corregir, aunque Kepler diga que es de una tienda', [cruce, arregla]);
    ok((await svc.identificar(ana, { ids: [s.kep], respuesta: tienda('Z6', { dia_venta: V }) })).no_guardados[0]?.motivo === 'ya_identificado', 'lo que ya está en Kepler no se vuelve a pedir');
    await svc.identificar(ana, { ids: [s.kep], respuesta: tienda('Z6', { dia_venta: V }), corrige: null });
    k = (await svc.identificados(ana, rango)).depositos;
    ok(k.find((x) => x.id === s.kep)?.en_kepler === 'coincide' && k.every((x) => x.cola === 'tiendas'), 'la persona dice lo mismo: coincide; y la gestora sólo ve lo de las sucursales', k.map((x) => [x.importe, x.en_kepler, x.cola]));
    await svc.identificar(ana, { ids: [s.kep], respuesta: tienda('Z8', { dia_venta: V2 }), corrige: k.find((x) => x.id === s.kep)?.persona?.act_id });
    const dist = (await svc.identificados(ana, rango)).depositos.find((x) => x.id === s.kep);
    ok(dist?.en_kepler === 'distinto' && dist.destino.partes[0].sucursal === 'Z8' && dist.kepler.destino.partes[0].sucursal === 'Z6', 'dicen cosas distintas: se ven las dos y ninguna se pisa', dist);

    console.log('\nL. La tabla');
    const intenta = async (fn) => { try { await trx.transaction(async (sp) => { await fn(sp); }); return 'entró'; } catch (x) { return x.code || x.message; } };
    const base = { tenant_id: T, statement_line_id: s.b, act_id: randomUUID(), created_by_name: 'X' };
    const mete = (x) => intenta((sp) => sp(TABLA).insert({ ...base, ...x }));
    ok((await intenta((sp) => sp.raw(`DELETE FROM ${TABLA}`))) === '42501', 'la aplicación no puede borrar');
    ok((await mete({ kind: 'tienda', branch: 'Z6', amount: 1 })) === '23514', 'una venta sin su día no entra');
    ok((await mete({ kind: 'cliente', branch: 'Z6', amount: 1 })) === '23514', 'un cliente sin su clave no entra');
    ok((await mete({ kind: 'otra', amount: 1 })) === '23514', 'ni una clase que no existe');
    ok((await mete({ statement_line_id: s.a, kind: 'cliente', branch: 'Z6', customer_code: 'C9001' })) === '23505', 'dos respuestas vigentes del mismo depósito no caben');
    ok((await mete({ tenant_id: OTRO, kind: 'cliente', branch: 'Z6', customer_code: 'C9001' })) === '42501', 'ni una fila de otro tenant');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    ok(Number((await trx(TABLA).count('* as n'))[0].n) === 0, 'con otro tenant no se ve ninguna');
    await trx.raw('RESET ROLE');
    throw new Error('__revertir__');
  }).catch((x) => { if (x.message !== '__revertir__') throw x; });
  ok(Number((await knex('finance.bank_accounts').where({ account_label: 'ZT51' }).count('* as n'))[0].n) === 0, 'todo se revirtió');
}

/** K. Dos conexiones de verdad. Escribe en un tenant inventado y lo borra. */
async function carrera() {
  console.log('\nK. Dos personas a la vez, en dos conexiones');
  const limpiar = async () => {
    for (const t of [TABLA, 'finance.bank_movements', 'finance.bank_statement_lines', 'finance.bank_statement_files', 'finance.bank_statements', 'finance.bank_accounts']) {
      await knex.transaction(async (x) => { await x.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]); await x(t).where({ tenant_id: OTRO }).del(); });
    }
    await knex('kepler_ods.kdpv_folio_caja').whereIn('sucursal', ['Z6', 'Z8']).whereIn('c3', [911, 912]).del();
  };
  await limpiar();
  try {
    let ids;
    await knex.transaction(async (x) => {
      await x.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
      await sembrarArqueo(x, 'Z6', V, 1, 911);
      await sembrarArqueo(x, 'Z8', V, 1, 912);
      ids = await sembrarCuenta(x, OTRO, 'ZK51', [1, 2, 3, 4, 5].map((n) => ({ k: `k${n}`, importe: n * 100, concepto: `DEPOSITO EN EFECTIVO/000000${n}` })));
    });
    const tk = { run: (t, fn) => knex.transaction(async (x) => { await x.raw('SET LOCAL ROLE app_runtime'); await x.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]); return fn(x); }) };
    const svc = () => { const s = new Servicio(tk, { requireTenantId: () => OTRO }); s.logger = { log: () => undefined }; return s; };
    const todas = Object.values(ids);
    const deResto = (q) => ({ ...q, colas: ['tiendas', 'telemarketing', 'tesoreria'] });
    const [x, y] = await Promise.all([
      svc().identificar(deResto(ana), { ids: todas, respuesta: { tipo: 'tienda', sucursal: 'Z6', dias: [{ dia_venta: V }] } }),
      svc().identificar(deResto(beto), { ids: [...todas].reverse(), respuesta: { tipo: 'tienda', sucursal: 'Z8', dias: [{ dia_venta: V }] } }),
    ]);
    const vig = await knex.transaction(async (z) => {
      await z.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
      return z(TABLA).where({ tenant_id: OTRO }).whereNull('voided_at').select('statement_line_id', 'branch');
    });
    ok(vig.length === 5 && x.guardados.length + y.guardados.length === 5 && x.no_guardados.length + y.no_guardados.length === 5, 'cada depósito se queda con una sola respuesta', [vig.length, x, y]);
    ok([...x.no_guardados, ...y.no_guardados].every((n) => n.motivo === 'ya_identificado' && n.actual), 'y quien llegó después supo quién le ganó', [x, y]);
  } finally { await limpiar(); }
}

(async () => {
  try {
    console.log('\n[CSU.51] R1 — Depósitos por identificar: el servicio real como app_runtime\n');
    const id = (await knex.raw('SELECT system_identifier::text sid, current_database() db FROM pg_control_system()')).rows[0];
    console.log(`   base ${id.db} · system_identifier ${id.sid}`);
    await principal();
    if (!nm) await carrera();
  } catch (e) { fail++; console.error('  ✗ se cayó:', e.stack || e.message); } finally {
    await knex.destroy();
    console.log(`\n${pass} bien · ${fail} mal · ${nm} no medidos`);
    process.exit(fail ? 1 : nm ? 2 : 0);
  }
})();
