#!/usr/bin/env node
'use strict';
/**
 * [PGP.216.1] La plantilla de Kepler de cada renglón de un contrato de cargo — el SERVICIO REAL (`ChargeContractsService`,
 * ts-node) contra base real, con los cuerpos que manda la pantalla (regla 13), todo dentro de una transacción que se revierte
 * y, si la conexión puede, como el rol de prod (`app_runtime`: permisos y RLS de verdad).
 *
 * Siembra un contrato de cinco cargos mensuales y, en `kepler_ods`, la historia de cada uno, un eslabón distinto por cargo:
 *   1. casado a su pago con sucursal → gasto de forma A;
 *   2. casado a su pago con sucursal → gasto de forma A;
 *   3. casado SIN sucursal (el casado viejo) → se resuelve por la cuenta del pago → gasto de forma A;
 *   4. SIN casar → su candidato ÚNICO (mismo importe, ± 7 días, la cuenta del contrato) → gasto de forma B. Junto a él, tres
 *      señuelos que NO deben contar: uno de otra cuenta, uno cancelado y uno ya casado a otro movimiento;
 *   5. casado a un pago por OTRO importe → ilegible, con su motivo.
 * Verifica:
 *   0. La migración: up dos veces; el CHECK rechaza una plantilla confirmada a medias; el down con una confirmada la conserva.
 *   1. GET: forma A firme (3 de 4), B como la otra forma, el ilegible con su motivo, los nombres del catálogo y el tipo que
 *      sugiere la cuenta (602-001 → arrendamiento). El contrato sin historia en Kepler dice «sin historia», sin propuesta;
 *      NEGATIVA: un cargo sin casar con DOS pagos candidatos no toma ninguno.
 *   2. PUT con el cuerpo de la pantalla: se guarda con quién y cuándo. NEGATIVAS en llano: concepto sin cuenta, concepto,
 *      acreedor y proyecto que no existen, sucursal de un dígito, renglón de otro contrato, contrato rechazado (409), contrato
 *      que no existe (404). `abono`: a un gasto cancelado no; a uno vivo sí, sin concepto.
 *   3. El catálogo de una sucursal; NEGATIVA: sucursal de un dígito.
 *   4. Sin el ODS: GET dice `medido: false` (nunca «sin historia») y PUT no guarda (503).
 * ⚠️ Sin las tablas de PGP.209–212: NO MEDIDO. Si la base no trae el ODS (CI), crea las tablas de `kepler_ods` que usa en la
 * transacción (con los tipos y llaves de prod). ⛔ Escribe (aunque revierta): exige `assert-safe-target`.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp2161-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
let pass = 0, fail = 0, nm = 0;
const avisos = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

let Servicio, aHttp, MOTIVO;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  ({ ChargeContractsService: Servicio, aHttp } = require(path.join(__dirname, '../../libs/finance/src/lib/charge-contracts/charge-contracts.service.ts')));
  ({ MOTIVO } = require(path.join(__dirname, '../../libs/finance/src/lib/charge-contracts/plantilla-kepler.sql.ts')));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}
const MIG = require('../migrations-newdb/20261209121013_pgp2161_plantilla_kepler_de_cargo.js');
const MIG_CG146 = require('../migrations-newdb/20261204130951_cg146_vista_pago_salda_gasto.js');

const DST = process.env.DATABASE_URL_NEW || (() => { throw new Error('falta DATABASE_URL_NEW'); })();
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp2161-plantilla-kepler', { url: DST });
const knex = require('knex')({ client: 'pg', connection: { connectionString: DST }, pool: { min: 1, max: 2 } });
const salir = async () => {
  await knex.destroy();
  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : (pass ? 0 : 2));
};

function servicio(trx) {
  const s = new Servicio({ run: (fn) => trx.transaction((sp) => fn(sp)) }, { requireTenantId: () => T }, undefined);
  s.logger = { log() { /* informativo */ }, warn(m) { avisos.push(String(m)); }, error(m) { avisos.push(String(m)); }, debug() { /* ídem */ } };
  return s;
}

async function rechazo(fn) {
  try { await fn(); return null; } catch (e) {
    const h = aHttp(e);
    return { status: h?.getStatus?.() ?? h?.status, msg: String(h?.message ?? e?.message) };
  }
}

function haceMeses(k, dia) {
  const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - k); d.setUTCDate(dia);
  return d.toISOString().slice(0, 10);
}
const masDias = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Las tablas del ODS que usa la plantilla, con los tipos y llaves de prod (medidos el 2026-12-09), si la base no las trae. */
const ODS = {
  kdm1: `(sucursal text NOT NULL, c1 text NOT NULL, c2 text NOT NULL, c3 text NOT NULL, c4 numeric NOT NULL, c5 numeric NOT NULL, c6 text NOT NULL,
          c9 timestamp, c10 text, c16 numeric, c43 text, c45 text, PRIMARY KEY (sucursal, c1, c2, c3, c4, c5, c6))`,
  kdm6: `(sucursal text NOT NULL, c1 text NOT NULL, c2 text NOT NULL, c3 text NOT NULL, c4 numeric NOT NULL, c5 numeric NOT NULL, c6 text NOT NULL,
          c7 numeric NOT NULL, c8 text, c11 numeric, c12 text, c13 text, c16 text, PRIMARY KEY (sucursal, c1, c2, c3, c4, c5, c6, c7))`,
  kdxf: `(sucursal text NOT NULL, c1 text NOT NULL, c2 text NOT NULL, c3 timestamp NOT NULL, c4 numeric NOT NULL, c5 numeric NOT NULL, c6 text NOT NULL,
          c7 numeric NOT NULL, c8 numeric NOT NULL, c9 text NOT NULL, c10 numeric, PRIMARY KEY (sucursal, c1, c2, c4, c5, c6, c3, c7, c8, c9))`,
  kdco: '(sucursal text NOT NULL, c1 text NOT NULL, c2 text, c3 text, PRIMARY KEY (sucursal, c1))',
  kdcp: '(sucursal text NOT NULL, c1 text NOT NULL, c2 text, c3 text, PRIMARY KEY (sucursal, c1))',
  kdc3: '(sucursal text NOT NULL, c1 text NOT NULL, c2 text, c3 text, PRIMARY KEY (sucursal, c1))',
  kdxd: '(sucursal text NOT NULL, c1 text, c2 text NOT NULL, c3 text, PRIMARY KEY (sucursal, c2))',
};

const CUENTA = '9216';
const ACR = 'GPR216';
const FORMA_A = { concepto: '115', cuenta: '602-001', proyecto: '1-20-26-02', departamento: '1-01-10-20' };
const FORMA_B = { ...FORMA_A, proyecto: '1-20-26-03' };

(async () => {
  console.log('\n[PGP.216.1] la plantilla de Kepler de cada renglón — servicio real, cuerpos de la pantalla, transacción que se revierte\n');
  let hay;
  try {
    hay = (await knex.raw(`SELECT to_regclass('finance.charge_contracts') IS NOT NULL AND to_regclass('finance.v_automatic_bank_charges') IS NOT NULL
                                  AND to_regclass('finance.bank_recon_matches') IS NOT NULL AS t`)).rows[0].t;
  } catch (e) { noMedido(`no hay Postgres: ${e.message}`); return salir(); }
  if (!hay) { noMedido('faltan las tablas o vistas de PGP.209–212 o la conciliación (migraciones sin aplicar)'); return salir(); }

  const trx = await knex.transaction();
  try {
    // ── Preparación como el dueño: el ODS que falte, la vista de CG.146 y la migración de 216.1 si no está ──
    await trx.raw(`SET LOCAL app.tenant_id = '${T}'`);
    await trx.raw('CREATE SCHEMA IF NOT EXISTS kepler_ods');
    const creadas = [];
    for (const [t, ddl] of Object.entries(ODS)) {
      if (!(await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS t`, [`kepler_ods.${t}`])).rows[0].t) {
        await trx.raw(`CREATE TABLE kepler_ods.${t} ${ddl}`);
        creadas.push(t);
      }
    }
    await trx.raw('GRANT USAGE ON SCHEMA kepler_ods TO app_runtime').catch(() => undefined);
    for (const t of Object.keys(ODS)) await trx.raw(`GRANT SELECT ON kepler_ods.${t} TO app_runtime`).catch(() => undefined);
    if (creadas.length) console.log(`  (la base no traía ${creadas.join(', ')} de kepler_ods: se crearon en la transacción)`);
    await trx.raw('CREATE SCHEMA IF NOT EXISTS analytics');
    if (!(await trx.raw(`SELECT to_regclass('analytics.v_pago_salda_gasto') IS NOT NULL AS t`)).rows[0].t) {
      const l = console.log; console.log = () => undefined;
      try { await MIG_CG146.up(trx); } finally { console.log = l; }
      await trx.raw('GRANT USAGE ON SCHEMA analytics TO app_runtime').catch(() => undefined);
    }

    console.log(' 0. La migración: idempotente, el CHECK y el down que conserva');
    const columnas = async () => Number((await trx.raw(`SELECT count(*)::int AS n FROM information_schema.columns
      WHERE table_schema = 'finance' AND table_name = 'charge_contract_lines' AND column_name LIKE 'kepler\\_%'`)).rows[0].n);
    await MIG.up(trx);
    await MIG.up(trx);
    ok(await columnas() === 9, `up dos veces: las 9 columnas kepler_* (${await columnas()})`);

    // ── La siembra: dos cuentas, la historia del banco y la de Kepler ──
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const cuenta = async (etiqueta) => (await trx.raw(`INSERT INTO finance.bank_accounts (tenant_id, bank, account_label, kind) VALUES (?, 'BANCO PRUEBA', ?, 'bank') RETURNING id::text`, [T, etiqueta])).rows[0].id;
    const cta = await cuenta(CUENTA);
    const cta2 = await cuenta('9217');
    const estado = async (c) => (await trx.raw(`INSERT INTO finance.bank_statements (tenant_id, bank_account_id, period) VALUES (?, ?, 'prueba-pgp2161') RETURNING id::text`, [T, c])).rows[0].id;
    const est = await estado(cta);
    const est2 = await estado(cta2);
    let n = 0;
    const mov = async (e, c, fecha, importe, concepto) => (await trx.raw(`INSERT INTO finance.bank_movements (tenant_id, statement_id, bank_account_id, movement_date, client_uuid, concept, amount_in, amount_out, sync_source)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'upload') RETURNING id::text`, [T, e, c, fecha, `pgp2161-${++n}`, concepto, importe])).rows[0].id;
    const RENTA = 11600;
    const fechas = [5, 4, 3, 2, 1].map((k) => haceMeses(k, 5));
    const movs = [];
    for (const f of fechas) movs.push(await mov(est, cta, f, RENTA, 'DOMICILIACION PAGO SERVICIO'));
    for (const k of [3, 2, 1]) await mov(est, cta, haceMeses(k, 2), 830, 'COM SERV BBVA');
    const ajeno = await mov(est2, cta2, fechas[3], RENTA, 'OTRO CARGO');

    const kdm1 = (suc, c3, c4, folio, fecha, acr, total, c45, c43 = null) => trx.raw(`INSERT INTO kepler_ods.kdm1 (sucursal, c1, c2, c3, c4, c5, c6, c9, c10, c16, c43, c45)
      VALUES (?, ?, 'X', ?, ?, 1, ?, ?::timestamp, ?, ?, ?, ?)`, [suc, suc, c3, c4, folio, fecha, acr, total, c43, c45]);
    const gasto = async (folio, fecha, forma, c43 = null) => {
      await kdm1('00', 'A', 10, folio, fecha, ACR, RENTA, null, c43);
      await trx.raw(`INSERT INTO kepler_ods.kdm6 (sucursal, c1, c2, c3, c4, c5, c6, c7, c8, c11, c12, c13, c16) VALUES ('00', '00', 'X', 'A', 10, 1, ?, 1, ?, ?, ?, ?, ?)`,
        [folio, forma.cuenta, RENTA / 1.16, forma.concepto, forma.proyecto, forma.departamento]);
    };
    const aplica = (pago, gastoFolio, fecha, importe) => trx.raw(`INSERT INTO kepler_ods.kdxf (sucursal, c1, c2, c3, c4, c5, c6, c7, c8, c9, c10)
      VALUES ('00', '00', 'x', ?::timestamp, 26, 1, ?, 10, 1, ?, ?)`, [fecha, pago, gastoFolio, importe]);
    const casa = (m, suc, folio) => trx.raw(`INSERT INTO finance.bank_recon_matches (tenant_id, bank_movement_id, kepler_sucursal, kepler_doc_tipo, kepler_doc_folio, match_type, matched_by)
      VALUES (?, ?, ?, 'X-D-26', ?, 'manual', 'prueba-pgp2161')`, [T, m, suc, folio]);
    const pagoConGasto = async (i, forma, opts = {}) => {
      const f = fechas[i];
      const pago = `P216${i + 1}`;
      const g = `G216${i + 1}`;
      await kdm1('00', 'D', 26, pago, opts.fechaPago ?? f, ACR, opts.total ?? RENTA, CUENTA);
      await gasto(g, f, forma);
      await aplica(pago, g, f, opts.total ?? RENTA);
      return pago;
    };
    await casa(movs[0], '00', await pagoConGasto(0, FORMA_A));
    await casa(movs[1], '00', await pagoConGasto(1, FORMA_A));
    await casa(movs[2], null, await pagoConGasto(2, FORMA_A));                     // el casado viejo, sin sucursal
    await pagoConGasto(3, FORMA_B, { fechaPago: masDias(fechas[3], 2) });           // sin casar: el candidato único
    await kdm1('00', 'D', 26, 'S216A', masDias(fechas[3], 1), ACR, RENTA, '9999');  // señuelo: otra cuenta
    await kdm1('00', 'D', 26, 'S216B', masDias(fechas[3], 1), ACR, RENTA, CUENTA, 'C'); // señuelo: cancelado
    await kdm1('00', 'D', 26, 'S216C', masDias(fechas[3], -1), ACR, RENTA, CUENTA); // señuelo: ya casado a otro movimiento
    await casa(ajeno, '00', 'S216C');
    await casa(movs[4], '00', await pagoConGasto(4, FORMA_A, { total: 5800 }));      // el pago es por otro importe
    await gasto('0021690', fechas[0], FORMA_A);                                         // un gasto vivo para el abono
    await gasto('0021699', fechas[0], FORMA_A, 'C');                                    // y uno cancelado
    // La comisión del mes pasado, sin casar y con DOS pagos vivos que le quedan (misma cuenta, importe y semana): no es
    // un candidato ÚNICO, así que no vota por ninguno (mutante de 2026-12-09: con «xs.length >= 1» tomaba uno a ciegas).
    await kdm1('00', 'D', 26, 'S216D', masDias(haceMeses(1, 2), 1), ACR, 830, CUENTA);
    await kdm1('00', 'D', 26, 'S216E', masDias(haceMeses(1, 2), 2), ACR, 830, CUENTA);
    await trx.raw(`INSERT INTO kepler_ods.kdxd (sucursal, c1, c2, c3) VALUES ('00', '1', ?, 'ARRENDADORA PRUEBA 216')`, [ACR]);
    // El catálogo (borrar e insertar: la base de CI puede no traer la llave primaria que pide un ON CONFLICT).
    const catalogo = async (tabla, filas) => {
      await trx.raw(`DELETE FROM kepler_ods.${tabla} WHERE sucursal = '00' AND btrim(c1) = ANY(?::text[])`, [filas.map((f) => f[0])]);
      for (const f of filas) await trx.raw(`INSERT INTO kepler_ods.${tabla} (sucursal, c1, c2${f.length > 2 ? ', c3' : ''}) VALUES ('00', ?, ?${f.length > 2 ? ', ?' : ''})`, f);
    };
    await catalogo('kdco', [['115', 'ARRENDAMIENTO VEHICULAR PRUEBA', '602-001'], ['9216', 'SIN CUENTA PRUEBA', '']]);
    await catalogo('kdcp', [[FORMA_A.proyecto, 'PRESUPUESTO PRUEBA A'], [FORMA_B.proyecto, 'PRESUPUESTO PRUEBA B']]);
    await catalogo('kdc3', [[FORMA_A.departamento, 'DEPARTAMENTO PRUEBA']]);

    let comoRuntime = false;
    try { await trx.raw('SET LOCAL ROLE app_runtime'); comoRuntime = (await trx.raw('SELECT current_user AS u')).rows[0].u === 'app_runtime'; } catch { /* se declara */ }
    if (!comoRuntime) noMedido('esta conexión no puede volverse app_runtime: los permisos y la RLS no se prueban como el rol de prod');
    const s = servicio(trx);

    await s.proponer('prueba-pgp2161');
    const lista = await s.listar();
    const domi = lista.contratos.find((c) => c.cuenta.id === cta && /^DOMICILIACION/.test(c.acreedor));
    const comision = lista.contratos.find((c) => c.cuenta.id === cta && /COM SERV/.test(c.acreedor));
    ok(!!domi && !!comision, `proponer da los dos contratos de la cuenta (${lista.contratos.filter((c) => c.cuenta.id === cta).map((c) => c.acreedor).join(' · ')})`);
    if (!domi || !comision) throw new Error('sin los contratos no hay qué medir');
    const renglon = domi.renglones[0].id;

    console.log('\n 1. GET: la plantilla que dice la historia');
    const p = await s.plantillaKepler(domi.id);
    const h = p.renglones.find((r) => r.renglon_id === renglon)?.historia;
    ok(p.medido === true && p.cargos_sin_renglon === 0 && !!h, `medido, los 5 cargos en su renglón (sin renglón: ${p.cargos_sin_renglon})`);
    ok(h?.cargos === 5 && h.legibles === 4 && h.sin_documento === 0, `5 cargos: 4 legibles, 0 sin documento (${h?.cargos}/${h?.legibles}/${h?.sin_documento})`);
    ok(h?.calidad === 'firme' && h.formas[0]?.veces === 3 && h.formas.length === 2, `firme: la forma A 3 de 4, y 2 formas (${h?.calidad} ${h?.formas.map((f) => f.veces).join('/')})`);
    const pr = h?.propuesta;
    ok(pr?.acreedor === ACR && pr.sucursal === '00' && pr.modo === 'gasto' && pr.concepto === '115' && pr.cuenta === '602-001' && pr.proyecto === FORMA_A.proyecto && pr.departamento === FORMA_A.departamento && pr.documento === null,
      `la propuesta es la forma A, completa (${JSON.stringify(pr)})`);
    ok(h?.formas[1]?.forma.proyecto === FORMA_B.proyecto, 'el cargo SIN casar votó por su candidato único (la forma B), y no por un señuelo');
    ok(h?.formas[0]?.gasto?.folio === 'G2163' && h.formas[0].gasto.sucursal === '00' && h.formas[1]?.gasto?.folio === 'G2164',
      `cada forma dice su gasto más reciente, para ubicarlo en Kepler (${JSON.stringify(h?.formas.map((f) => f.gasto))})`);
    ok(h?.ilegibles.length === 1 && h.ilegibles[0].motivo === MOTIVO.pagoOtroImporte && h.ilegibles[0].cargos === 1, `NEGATIVA: el pago por otro importe no vota, se declara (${JSON.stringify(h?.ilegibles)})`);
    ok(p.nombres.acreedores[`00|${ACR}`] === 'ARRENDADORA PRUEBA 216' && p.nombres.conceptos['00|115'] === 'ARRENDAMIENTO VEHICULAR PRUEBA' && p.nombres.proyectos[`00|${FORMA_B.proyecto}`] === 'PRESUPUESTO PRUEBA B',
      'los nombres del catálogo de esa sucursal, también los de la otra forma');
    ok(p.tipo_sugerido?.tipo === 'arrendamiento', `la cuenta 602-001 sugiere arrendamiento (${JSON.stringify(p.tipo_sugerido)})`);
    ok(p.renglones.every((r) => r.guardada === null), 'nadie la ha confirmado: guardada = null');
    const pc = await s.plantillaKepler(comision.id);
    const hc = pc.renglones[0]?.historia;
    ok(hc?.calidad === 'sin_historia' && hc.propuesta === null && hc.sin_documento === 3 && pc.tipo_sugerido === null,
      `NEGATIVA: el contrato sin nada en Kepler dice «sin historia», sin propuesta ni tipo (${hc?.calidad}, sin documento ${hc?.sin_documento})`);
    ok(hc?.sin_documento === 3 && hc.ilegibles.length === 0 && hc.formas.length === 0,
      `NEGATIVA: el cargo con DOS pagos candidatos no toma ninguno: sigue «sin documento» (${hc?.sin_documento}, ilegibles ${JSON.stringify(hc?.ilegibles)})`);

    console.log('\n 2. PUT: Tesorería confirma, con el cuerpo de la pantalla');
    const cuerpo = { renglon_id: renglon, acreedor: pr.acreedor, sucursal: pr.sucursal, modo: pr.modo, concepto: pr.concepto, proyecto: pr.proyecto, departamento: pr.departamento, documento: null };
    const neg = async (cambios, patron, nombre, status = 400) => {
      const e = await rechazo(() => s.guardarPlantillaKepler(domi.id, { ...cuerpo, ...cambios }, 'tesoreria'));
      ok(e?.status === status && patron.test(e.msg), `NEGATIVA: ${nombre} → ${status} (${e?.status} ${e?.msg})`);
    };
    await neg({ concepto: '9216' }, /no tiene cuenta contable/, 'un concepto sin cuenta');
    await neg({ concepto: '7777' }, /concepto 7777 no está en el catálogo/, 'un concepto que no existe');
    await neg({ acreedor: 'GZZ999' }, /no tiene al acreedor GZZ999/, 'un acreedor que no existe');
    await neg({ proyecto: '9-99-99-99' }, /proyecto 9-99-99-99 no está/, 'un proyecto que no existe');
    await neg({ sucursal: '0' }, /Elige la sucursal de Kepler/, 'una sucursal de un dígito');
    await neg({ renglon_id: comision.renglones[0].id }, /no es de este contrato/, 'el renglón de otro contrato');
    await neg({ renglon_id: 'no-es-uuid' }, /concepto del contrato/, 'un renglón que no es un id');
    await neg({ modo: 'abono', documento: '0021699' }, /no está vivo en Kepler/, 'abonar a un gasto cancelado');
    let e = await rechazo(() => s.guardarPlantillaKepler('00000000-0000-0000-0000-000000216216', cuerpo, 'tesoreria'));
    ok(e?.status === 404, `NEGATIVA: un contrato que no existe → 404 (${e?.status} ${e?.msg})`);
    const ver = async () => (await trx.raw(`SELECT kepler_creditor, kepler_branch, kepler_mode, kepler_concept, kepler_project, kepler_department, kepler_document,
      kepler_confirmed_by, kepler_confirmed_at IS NOT NULL AS hay FROM finance.charge_contract_lines WHERE id = ?`, [renglon])).rows[0];
    ok((await ver()).hay === false, 'ningún rechazo dejó nada escrito');

    const g = await s.guardarPlantillaKepler(domi.id, cuerpo, 'tesoreria');
    const gg = g.renglones.find((r) => r.renglon_id === renglon)?.guardada;
    const fila = await ver();
    ok(gg?.confirmada.por === 'tesoreria' && gg.concepto === '115' && gg.modo === 'gasto' && !!gg.confirmada.el, 'la respuesta trae la plantilla guardada, con quién y cuándo');
    ok(fila.hay && fila.kepler_creditor === ACR && fila.kepler_branch === '00' && fila.kepler_concept === '115' && fila.kepler_project === FORMA_A.proyecto
      && fila.kepler_department === FORMA_A.departamento && fila.kepler_document === null && fila.kepler_confirmed_by === 'tesoreria', 'en la base: las 7 columnas y la firma');
    ok(g.renglones.find((r) => r.renglon_id === renglon)?.historia?.calidad === 'firme', 'guardar no borra la historia: la pantalla sigue viendo de dónde salió');

    const ab = await s.guardarPlantillaKepler(domi.id, { renglon_id: renglon, acreedor: ACR, sucursal: '00', modo: 'abono', documento: '21690' }, 'tesoreria');
    const fa = await ver();
    ok(ab.renglones.find((r) => r.renglon_id === renglon)?.guardada?.documento === '0021690' && fa.kepler_document === '0021690' && fa.kepler_mode === 'abono' && fa.kepler_concept === null && fa.kepler_project === null,
      'abono a un gasto vivo tecleado sin los ceros (21690): guarda el folio como lo escribe Kepler (0021690) y deja el concepto, proyecto y departamento en nulo');

    await s.rechazar(comision.id, { motivo: 'prueba: no es un contrato' }, 'tesoreria');
    e = await rechazo(() => s.guardarPlantillaKepler(comision.id, { ...cuerpo, renglon_id: comision.renglones[0].id }, 'tesoreria'));
    ok(e?.status === 409 && /rechazado/.test(e.msg), `NEGATIVA: la plantilla de un contrato rechazado → 409 (${e?.status} ${e?.msg})`);

    let ck = '';
    await trx.raw('SAVEPOINT ck');
    try { await trx.raw(`UPDATE finance.charge_contract_lines SET kepler_mode = NULL WHERE id = ?`, [renglon]); } catch (x) { ck = x.constraint || x.message; }
    await trx.raw('ROLLBACK TO SAVEPOINT ck');
    ok(/kepler_template_ck/.test(ck), `NEGATIVA (la base): una plantilla confirmada sin forma no entra (${ck})`);
    await trx.raw('SAVEPOINT ck2');
    ck = '';
    try { await trx.raw(`UPDATE finance.charge_contract_lines SET kepler_mode = 'gasto' WHERE id = ?`, [renglon]); } catch (x) { ck = x.constraint || x.message; }
    await trx.raw('ROLLBACK TO SAVEPOINT ck2');
    ok(/kepler_template_ck/.test(ck), `NEGATIVA (la base): un gasto confirmado sin concepto ni proyecto no entra (${ck})`);
    // Revisión del PR (2026-12-10): `kepler_branch ~ '^[0-9]{2}$'` con NULL da NULL, y un CHECK con NULL PASA.
    // Sin el coalesce, una plantilla confirmada sin sucursal entraba. Lo mismo un acreedor en blanco.
    await trx.raw('SAVEPOINT ck3');
    ck = '';
    try { await trx.raw(`UPDATE finance.charge_contract_lines SET kepler_branch = NULL WHERE id = ?`, [renglon]); } catch (x) { ck = x.constraint || x.message; }
    await trx.raw('ROLLBACK TO SAVEPOINT ck3');
    ok(/kepler_template_ck/.test(ck), `NEGATIVA (la base): una plantilla confirmada sin sucursal no entra (${ck})`);
    await trx.raw('SAVEPOINT ck4');
    ck = '';
    try { await trx.raw(`UPDATE finance.charge_contract_lines SET kepler_creditor = '  ' WHERE id = ?`, [renglon]); } catch (x) { ck = x.constraint || x.message; }
    await trx.raw('ROLLBACK TO SAVEPOINT ck4');
    ok(/kepler_template_ck/.test(ck), `NEGATIVA (la base): una plantilla confirmada con el acreedor en blanco no entra (${ck})`);

    console.log('\n 3. El catálogo de una sucursal');
    const cat = await s.catalogoKepler('00');
    ok(cat.medido && cat.conceptos.some((c) => c.codigo === '115' && c.cuenta === '602-001') && cat.proyectos.some((x) => x.codigo === FORMA_B.proyecto)
      && cat.departamentos.some((x) => x.codigo === FORMA_A.departamento) && cat.acreedores.some((x) => x.codigo === ACR && x.nombre === 'ARRENDADORA PRUEBA 216'),
      'acreedores por nombre, conceptos con su cuenta, proyectos y departamentos de la 00');
    e = await rechazo(() => s.catalogoKepler('0'));
    ok(e?.status === 400, `NEGATIVA: una sucursal de un dígito → 400 (${e?.msg})`);

    console.log('\n 4. Sin el ODS: se declara, no se inventa');
    if (comoRuntime) await trx.raw('RESET ROLE');
    await trx.raw('SAVEPOINT sin_ods');
    let renombrada = true;
    try { await trx.raw('ALTER TABLE kepler_ods.kdxd RENAME TO kdxd_prueba_pgp2161'); } catch (x) { renombrada = false; noMedido(`sin permiso para esconder kdxd (${x.message}): «sin el ODS» no se ejerce`); }
    if (comoRuntime) await trx.raw('SET LOCAL ROLE app_runtime');
    if (renombrada) {
    const so = await s.plantillaKepler(domi.id);
    ok(so.medido === false && !!so.motivo && so.renglones.every((r) => r.historia === null), `GET: medido = false y cada historia en null, nunca «sin historia» (${so.motivo})`);
    ok(so.renglones.find((r) => r.renglon_id === renglon)?.guardada?.documento === '0021690', '…y la plantilla guardada se sigue viendo');
    e = await rechazo(() => s.guardarPlantillaKepler(domi.id, cuerpo, 'tesoreria'));
    ok(e?.status === 503, `NEGATIVA: PUT sin el ODS no guarda → 503 (${e?.msg})`);
    }
    await trx.raw('ROLLBACK TO SAVEPOINT sin_ods');
    if (comoRuntime) await trx.raw('RESET ROLE');

    console.log('\n 5. El down con una plantilla confirmada la conserva; sin ninguna, quita las columnas');
    const l = console.log; console.log = () => undefined;
    try { await MIG.down(trx); } finally { console.log = l; }
    ok(await columnas() === 9, 'NEGATIVA: con una plantilla confirmada, el down no quita nada (regla 5)');
    await trx.raw(`UPDATE finance.charge_contract_lines SET kepler_confirmed_at = NULL, kepler_confirmed_by = NULL WHERE kepler_confirmed_at IS NOT NULL`);
    await MIG.down(trx);
    ok(await columnas() === 0, 'sin plantillas confirmadas, el down quita las 9 columnas');
    await MIG.up(trx);
    ok(await columnas() === 9, 'y el up las vuelve a poner');

    ok(avisos.length === 0, `ningún aviso inesperado en el log (${avisos.join(' | ')})`);
  } catch (e) {
    ok(false, `la prueba tronó: ${e.stack || e.message}`);
  } finally {
    await trx.rollback().catch(() => undefined);
  }
  return salir();
})();
