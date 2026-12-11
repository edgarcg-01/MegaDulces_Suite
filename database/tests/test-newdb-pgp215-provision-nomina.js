#!/usr/bin/env node
/**
 * `[PGP.215]` LA NÓMINA PROVISIONADA — `proponerNominaDesdeElBanco` (`contratos-de-cargo.sql.ts`), `programarProvisionesDeNomina`
 * y `cerrarProvisionesDeNomina` (`provision-de-nomina.sql.ts`), TS cargado tal cual, contra Postgres real, como app_runtime.
 *
 * ── QUÉ AFIRMA ───────────────────────────────────────────────────────────────────────────
 *  1. **Propone** la nómina de cada cuenta que la pagó los 4 viernes cerrados (DCR7), y NO la de una cuenta ocasional.
 *     Proponer dos veces no duplica; una propuesta rechazada no se vuelve a proponer.
 *  2. **Provisiona** la semana de hoy y la siguiente de lo confirmado: periodo `YYYY-Www`, subtipo `nomina`, base
 *     `estimado`, importe = suma de los 4 viernes cerrados / 4 (el viernes de hace menos de 7 días NO cuenta), método de
 *     la cuenta (cheque o transferencia a «Dispersión de nómina»), ya autorizado por el contrato y «preparado».
 *     Provisionar dos veces = las mismas filas. El aviso de PGP.218 la cuenta en su cuenta.
 *  3. **Cierra con lo primero (DCR12), y una provisión NO es un pago:** los cheques cobrados antes del viernes reducen lo
 *     que se aparta; el viernes con menos de lo estimado sigue apartando la diferencia; pasado el viernes se RETIRA
 *     (cancelada, con su motivo) y sus salidas del banco NO quedan tomadas (son de los pagos reales); la nota dice qué
 *     sucursal no había pasado su gasto. Con el gasto completo y sin pago del banco, se retira (DCR3). La nómina real que
 *     Tesorería ya programó en el Calendario desde la cuenta deja de apartarse, y si cubre lo estimado la retira. Sin pago
 *     ni gasto, se queda vencida y lo dice. Una marcada pagada a mano se retira.
 *  4. **NEGATIVAS:** el CHECK rechaza la semana 54; `cerrarCargosCobrados` (PGP.211) no toca la provisión; el cargo del
 *     mes omite el contrato semanal con su motivo.
 *  2b. **Lo que encontró la revisión del PR (2026-12-10), NEGATIVAS:** «el banco dispara el pago» (PGP.121) no toma una
 *     provisión; un segundo renglón semanal en la misma cuenta no aparta la nómina otra vez; sólo el `X-A-10` es gasto de nómina.
 *
 * Todo dentro de una transacción que se REVIERTE: no deja filas (tampoco las tablas de `kepler_ods` que cree si faltan).
 * ⚠️ Sin las migraciones de PGP.209, 210, 212, 211 y 215 sale con 2 = NO MEDIDO.
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`, nunca contra producción.
 */
const path = require('path');
const fs = require('fs');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
require('ts-node').register({
  transpileOnly: true, skipProject: true,
  compilerOptions: { module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node', ignoreDeprecations: '6.0' },
});
{
  const ts = require('typescript');
  const RAIZ = path.resolve(__dirname, '..', '..');
  const cfg = ts.parseConfigFileTextToJson('tsconfig.base.json', fs.readFileSync(path.join(RAIZ, 'tsconfig.base.json'), 'utf8')).config;
  const paths = cfg.compilerOptions.paths || {};
  const Module = require('module');
  const orig = Module._resolveFilename;
  Module._resolveFilename = function (req, ...rest) {
    return orig.call(this, paths[req] ? path.join(RAIZ, paths[req][0]) : req, ...rest);
  };
}
const DST = process.env.DATABASE_URL_NEW || (() => { throw new Error('falta DATABASE_URL_NEW'); })();
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp215-provision-nomina', { url: DST });

const LIB = path.resolve(__dirname, '../../libs/finance/src/lib');
const SQL = require(path.join(LIB, 'charge-contracts/contratos-de-cargo.sql.ts'));
const MES = require(path.join(LIB, 'charge-contracts/cargo-del-mes.sql.ts'));
const NOM = require(path.join(LIB, 'charge-contracts/provision-de-nomina.sql.ts'));
const { leerEntradaDeSuficiencia } = require(path.join(LIB, 'payment-calendar/suficiencia-de-cuentas.query.ts'));
const { SQL_SALIDAS_LIGADAS, SQL_PENDIENTES_POR_EL_BANCO } = require(path.join(LIB, 'payment-calendar/pago-por-el-banco.sql.ts'));
const T = '00000000-0000-0000-0000-00000000d01c';
const ACR = 'GNPRUEBA';
const HOY = '2026-11-30'; // lunes: viernes cerrados 20, 13, 6-nov y 30-oct; el 27-nov todavía no cuenta.

let pass = 0, fail = 0, nm = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };
const knex = require('knex')({ client: 'pg', connection: { connectionString: DST }, pool: { min: 1, max: 2 } });
const salir = async () => {
  await knex.destroy();
  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : (pass ? 0 : 2));
};

(async () => {
  console.log('\n[PGP.215] la nómina provisionada — caminos reales, transacción que se revierte\n');
  let hay;
  try {
    hay = (await knex.raw(`SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'financial_commitments_contract_ck'
        AND pg_get_constraintdef(oid) LIKE '%W(0[1-9]%') AS t`)).rows[0].t;
  } catch (e) { noMedido(`no hay Postgres: ${e.message}`); return salir(); }
  if (!hay) { noMedido('falta la migración de PGP.215 (el CHECK no acepta semanas)'); return salir(); }

  const trx = await knex.transaction();
  let comoRuntime = false;
  /** Lo que siembra la prueba (el ODS, los movimientos del banco) se escribe como dueño, no como app_runtime. */
  const comoDueno = async (fn) => { if (comoRuntime) await trx.raw('RESET ROLE'); try { return await fn(); } finally { if (comoRuntime) await trx.raw('SET LOCAL ROLE app_runtime'); } };
  try {
    await trx.raw(`SET LOCAL app.tenant_id = '${T}'`);
    // El gasto de Kepler vive en el ODS: si la base no lo trae (CI), se crea aquí y se va con el ROLLBACK.
    if (!(await trx.raw(`SELECT to_regclass('kepler_ods.kdm1') IS NOT NULL AS t`)).rows[0].t) {
      await trx.raw(`CREATE SCHEMA IF NOT EXISTS kepler_ods`);
      await trx.raw(`CREATE TABLE kepler_ods.kdm1 (sucursal text, c1 text, c2 text, c3 text, c4 numeric, c5 numeric, c6 text, c9 timestamp,
        c10 text, c15 numeric, c16 numeric, c24 text, c25 text, c26 text, c42 numeric, c43 text)`);
      await trx.raw(`GRANT USAGE ON SCHEMA kepler_ods TO app_runtime`);
      await trx.raw(`GRANT SELECT ON kepler_ods.kdm1 TO app_runtime`);
    }
    if (!(await trx.raw(`SELECT to_regclass('kepler_ods.kdxd') IS NOT NULL AS t`)).rows[0].t) {
      await trx.raw(`CREATE TABLE kepler_ods.kdxd (sucursal text, c2 text, c3 text, c13 text)`);
      await trx.raw(`INSERT INTO kepler_ods.kdxd (sucursal, c2, c3) VALUES ('00', ?, 'NOMINA')`, [ACR]);
      await trx.raw(`GRANT SELECT ON kepler_ods.kdxd TO app_runtime`);
    }
    let folio = 0;
    /** Un gasto de nómina (X-A-10) del acreedor de prueba, como lo replica el ODS. Devuelve su folio. */
    const gasto = async (sucursal, fecha, texto) => {
      const f = `P215${String(++folio).padStart(3, '0')}`;
      await trx.raw(`INSERT INTO kepler_ods.kdm1 (sucursal, c1, c2, c3, c4, c5, c6, c9, c10, c15, c16, c24, c42, c43)
        VALUES (?, ?, 'X', 'A', 10, 1, ?, ?, ?, 0, 1000, ?, 1000, 'N')`, [sucursal, sucursal, f, fecha, ACR, texto]);
      return f;
    };
    // Las 4 semanas anteriores: las sucursales Z1 y Z2 pasan su nómina (así se «esperan»).
    for (const [sem, fecha] of [[45, '2026-11-06'], [46, '2026-11-13'], [47, '2026-11-20'], [48, '2026-11-27']]) {
      await gasto('Z1', fecha, `Z1 STAFF NOM SEM: ${sem} (2026)`);
      await gasto('Z2', fecha, `Z2 STAFF NOM SEM: ${sem} (2026)`);
    }

    let cat = (await trx.raw(`SELECT id::text FROM finance.movement_categories WHERE tenant_id = ? AND code = 'nomina'`, [T])).rows[0];
    if (!cat) {
      const cols = new Set((await trx.raw(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'finance' AND table_name = 'movement_categories'`)).rows.map((r) => r.column_name));
      const fila = { tenant_id: T, code: 'nomina', ...(cols.has('name') ? { name: 'Nómina' } : {}), ...(cols.has('flow') ? { flow: 'out' } : {}), ...(cols.has('group_key') ? { group_key: 'gasto' } : {}) };
      cat = (await trx('finance.movement_categories').insert(fila).returning(trx.raw('id::text'))).map((r) => ({ id: r.id }))[0];
    }
    const cuenta = async (label) => (await trx.raw(`INSERT INTO finance.bank_accounts (tenant_id, bank, account_label, kind) VALUES (?, 'BANCO PRUEBA', ?, 'bank') RETURNING id::text`, [T, label])).rows[0].id;
    const N = await cuenta('2151'), C = await cuenta('2152'), V = await cuenta('2153'), S = await cuenta('2154'), R = await cuenta('2155');
    const estados = {};
    for (const c of [N, C, V, S, R]) estados[c] = (await trx.raw(`INSERT INTO finance.bank_statements (tenant_id, bank_account_id, period) VALUES (?, ?, 'prueba-pgp215') RETURNING id::text`, [T, c])).rows[0].id;
    let n = 0;
    const nomina = (cta, fecha, importe, concepto = 'RETIRO DEP ELECTRONICO') => comoDueno(async () => (await trx.raw(`INSERT INTO finance.bank_movements
        (tenant_id, statement_id, bank_account_id, movement_date, client_uuid, concept, amount_in, amount_out, sync_source, category_id)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'banco', ?) RETURNING id::text`, [T, estados[cta], cta, fecha, `pgp215-${++n}`, concepto, importe, cat.id])).rows[0].id);
    // Historia: N por transferencia (300k de promedio), C sobre todo en cheques (100k), V y R transferencias (50k), S ocasional.
    for (const [v, imp] of [['2026-10-30', 300000], ['2026-11-06', 280000], ['2026-11-13', 320000], ['2026-11-20', 300000]]) {
      await nomina(N, v, imp);
      await nomina(C, v, 40000);
      await nomina(C, `2026-${v.slice(5, 7)}-${String(Number(v.slice(8)) - 3).padStart(2, '0')}`, 60000, 'PAGO CHEQUE EFECTIVO');
      await nomina(V, v, 50000);
      await nomina(R, v, 50000);
    }
    await nomina(N, '2026-11-27', 999999); // el viernes de hace 3 días: NO cuenta para estimar
    await nomina(S, '2026-11-13', 50000);

    try { await trx.raw('SET LOCAL ROLE app_runtime'); comoRuntime = (await trx.raw('SELECT current_user AS u')).rows[0].u === 'app_runtime'; } catch { /* se declara */ }
    if (!comoRuntime) noMedido('esta conexión no puede volverse app_runtime: se prueba con otro rol');

    console.log(' 1. Proponer');
    const p1 = await SQL.proponerNominaDesdeElBanco(trx, T, 'sistema', HOY);
    const propuestos = (await trx.raw(`SELECT c.id::text, c.charge_bank_account_id::text AS cuenta, c.kind, c.cadence, c.day_from, c.status, c.kepler_creditor_code,
        c.evidence, l.amount_rule, l.series_key FROM finance.charge_contracts c JOIN finance.charge_contract_lines l ON l.contract_id = c.id
       WHERE c.tenant_id = ? AND c.charge_bank_account_id = ANY(?::uuid[])`, [T, [N, C, V, S, R]])).rows;
    const de = (cta) => propuestos.find((p) => p.cuenta === cta);
    ok(de(N) && de(C) && de(V) && de(R) && !de(S), `propone N, C, V y R (4 de 4 viernes) y NO la cuenta ocasional S (${propuestos.length})`);
    ok(de(N)?.kind === 'nomina' && de(N)?.cadence === 'semanal' && de(N)?.day_from === 5 && de(N)?.status === 'propuesto' && de(N)?.amount_rule === 'estimado',
      'nómina, semanal, el viernes, propuesta, importe estimado');
    ok(de(N)?.series_key === `nomina|${N}` && Number(de(N)?.evidence?.[0]?.promedio) === 300000, `cita la serie de la cuenta y su promedio DCR7 = 300,000 (${de(N)?.evidence?.[0]?.promedio})`);
    const acreedorReal = (await trx.raw(`SELECT DISTINCT btrim(c2) AS c FROM kepler_ods.kdxd WHERE upper(btrim(c3)) = 'NOMINA'`)).rows;
    ok(de(N)?.kepler_creditor_code === (acreedorReal.length === 1 ? acreedorReal[0].c : null), `el acreedor de Kepler sale del catálogo (${de(N)?.kepler_creditor_code})`);
    // Tesorería rechaza la de R (no es nómina de la empresa, digamos): no se vuelve a proponer.
    await SQL.cancelarContrato(trx, T, de(R).id, 'tesoreria', 'prueba: no es nómina');
    const p2 = await SQL.proponerNominaDesdeElBanco(trx, T, 'sistema', HOY);
    ok(p2.contratos === 0 && p2.ya_citadas >= 4 && p1.contratos >= 4, `proponer dos veces no duplica, y la rechazada (R) no vuelve (${p1.contratos} → ${p2.contratos})`);

    // Tesorería confirma N y V con el acreedor de prueba, y C sin acreedor (su gasto no se puede medir).
    await SQL.confirmarContrato(trx, T, de(N).id, 'tesoreria', { kepler_acreedor: ACR });
    await SQL.confirmarContrato(trx, T, de(V).id, 'tesoreria', { kepler_acreedor: ACR });
    await SQL.confirmarContrato(trx, T, de(C).id, 'tesoreria', { kepler_acreedor: null });

    console.log('\n 2. Provisionar');
    const g1 = await NOM.programarProvisionesDeNomina(trx, T, 'sistema', HOY);
    const provs = (await trx.raw(`SELECT fc.id::text AS fc, fc.period, fc.subtype, fc.amount_basis, fc.original_amount::float AS importe, fc.bank_account_id::text AS cuenta,
        to_char(fc.original_due_date, 'YYYY-MM-DD') AS fecha, a.id::text AS a, a.payment_method, a.destination_account_text, a.bank_account_id::text AS origen,
        a.authorized_by, a.status, a.amount_assigned::float AS asignado
      FROM finance.financial_commitments fc JOIN finance.payment_allocation_items i ON i.obligation_id = fc.id
      JOIN finance.payment_allocations a ON a.id = i.allocation_id WHERE fc.tenant_id = ? AND fc.bank_account_id = ANY(?::uuid[])`, [T, [N, C, V]])).rows;
    const prov = (cta, per) => provs.find((p) => p.cuenta === cta && p.period === per);
    const mios = new Set([de(N).id, de(C).id, de(V).id]);
    const generadas = g1.generadas.filter((x) => mios.has(x.contrato_id));
    ok(generadas.length === 6 && prov(N, '2026-W49') && prov(N, '2026-W50'), `la semana de hoy y la siguiente de las 3 cuentas confirmadas: ${generadas.length} provisiones`);
    const nw49 = prov(N, '2026-W49');
    ok(nw49?.fecha === '2026-12-04' && nw49?.importe === 300000 && nw49?.subtype === 'nomina' && nw49?.amount_basis === 'estimado',
      `N, semana 49: el viernes 4-dic, $300,000 (sin el 27-nov de $999,999), subtipo nómina, estimado (${nw49?.importe})`);
    ok(nw49?.payment_method === 'transferencia' && nw49?.destination_account_text === 'Dispersión de nómina' && nw49?.origen === N && nw49?.authorized_by === `contrato:${de(N).id}`,
      'transferencia a «Dispersión de nómina» desde su cuenta, autorizada por el contrato');
    ok(prov(C, '2026-W49')?.payment_method === 'cheque' && prov(C, '2026-W49')?.importe === 100000, `C paga en cheques: método cheque, $100,000 (${prov(C, '2026-W49')?.payment_method})`);
    // La regla de `isPrepared` (TP.16): método, origen, y destino si es transferencia. Así no frena la autorización del día.
    ok(provs.every((p) => p.payment_method && p.origen && (p.payment_method !== 'transferencia' || String(p.destination_account_text ?? '').trim())),
      'todas cuentan como preparadas (método, origen y destino): no frenan la autorización del día');
    const g2 = await NOM.programarProvisionesDeNomina(trx, T, 'sistema', HOY);
    ok(g2.generadas.filter((x) => mios.has(x.contrato_id)).length === 0 && g2.ya_estaban >= 6, `provisionar dos veces = las mismas filas (${g2.ya_estaban} ya estaban)`);
    const suf = await leerEntradaDeSuficiencia(trx, T, HOY);
    ok(suf.pagos.some((p) => p.allocation_id === nw49.a && p.bank_account_id === N && p.importe === 300000), 'el aviso de PGP.218 la cuenta en la cuenta N');

    console.log('\n 2b. Lo que encontró la revisión del PR (2026-12-10)');
    // «El banco dispara el pago» (PGP.121) no toma una provisión: una provisión no es un pago.
    const pendientes = async (sql) => new Set((await trx.raw(sql, [T, '2026-12-11', '2026-12-11'])).rows.map((x) => x.id));
    const sinElFiltro = SQL_PENDIENTES_POR_EL_BANCO.replace(/\n\s*AND NOT EXISTS[\s\S]*$/, '');
    const conTodo = await pendientes(sinElFiltro), sinProvisiones = await pendientes(SQL_PENDIENTES_POR_EL_BANCO);
    ok(conTodo.has(nw49.a) && !sinProvisiones.has(nw49.a),
      `NEGATIVA: PGP.121 no toma la provisión como un pago pendiente (control, sin el filtro sí la toma: ${conTodo.has(nw49.a)})`);
    // Un segundo renglón semanal en la cuenta de N no aparta la nómina otra vez.
    const extra = (await comoDueno(() => trx.raw(`INSERT INTO finance.charge_contract_lines (tenant_id, contract_id, concept, description, amount_rule, charges_per_period, sort_order, created_by)
        SELECT tenant_id, contract_id, concept, 'IMSS de prueba', 'estimado', 1, 9, 'prueba' FROM finance.charge_contract_lines WHERE contract_id = ? ORDER BY sort_order LIMIT 1
        RETURNING id::text`, [de(N).id]))).rows[0].id;
    const g3 = await NOM.programarProvisionesDeNomina(trx, T, 'sistema', HOY);
    const omitidasExtra = g3.omitidas.filter((o) => o.renglon_id === extra);
    ok(!g3.generadas.some((x) => x.renglon_id === extra) && omitidasExtra.length === 2 && omitidasExtra.every((o) => /ya la aparta/.test(o.motivo)) && g3.ya_estaban >= 6,
      `NEGATIVA: un segundo renglón semanal en la cuenta de N no la aparta dos veces; se omite con su motivo (${omitidasExtra[0]?.motivo ?? 'sin motivo'})`);
    await comoDueno(() => trx.raw('DELETE FROM finance.charge_contract_lines WHERE id = ?', [extra]));
    // Sólo el X-A-10 es el gasto de nómina: otro género del mismo acreedor con «NOM SEM» no cuenta.
    await comoDueno(() => trx.raw(`INSERT INTO kepler_ods.kdm1 (sucursal, c1, c2, c3, c4, c5, c6, c9, c10, c15, c16, c24, c42, c43)
      VALUES ('Z1', 'Z1', 'U', 'A', 10, 1, 'P215U01', '2026-12-26', ?, 0, 1000, 'Z1 STAFF NOM SEM: 52 (2026)', 1000, 'N'),
             ('Z2', 'Z2', 'X', 'A', 10, 1, 'P215X02', '2026-12-26', ?, 0, 1000, 'Z2 STAFF NOM SEM: 52 (2026)', 1000, 'N')`, [ACR, ACR]));
    const w52 = (await NOM.leerGastoDeNomina(trx, [ACR], '2026-12-20'))?.get(ACR)?.get('2026-W52');
    ok(!!w52 && w52.sucursales.has('Z2') && !w52.sucursales.has('Z1'),
      `NEGATIVA: un U-A-10 del acreedor no cuenta como gasto de nómina; el X-A-10 sí (${[...(w52?.sucursales ?? [])].join(', ') || 'ninguna'})`);

    console.log('\n 3. Cerrar con lo primero (DCR12)');
    const estadoDe = async (a) => (await trx.raw(`SELECT a.status, a.amount_assigned::float AS asignado, a.paid_bank_amount::float AS pagado, a.paid_bank_movement_id::text AS mov,
        fc.status AS fc_status, fc.notes FROM finance.payment_allocations a JOIN finance.payment_allocation_items i ON i.allocation_id = a.id
        JOIN finance.financial_commitments fc ON fc.id = i.obligation_id WHERE a.id = ?`, [a])).rows[0];
    const eventos = async (a) => (await trx.raw(`SELECT event FROM finance.payment_allocation_history WHERE allocation_id = ? ORDER BY created_at`, [a])).rows.map((r) => r.event);
    // a) Antes del viernes: un cheque de C cobrado el martes reduce lo que se aparta.
    await nomina(C, '2026-12-01', 30000, 'PAGO CHEQUE EFECTIVO');
    let r = await NOM.cerrarProvisionesDeNomina(trx, T, 'sistema', '2026-12-02');
    ok((await estadoDe(prov(C, '2026-W49').a)).asignado === 70000 && (await eventos(prov(C, '2026-W49').a)).includes('recalculado_por_contrato'),
      `martes: C aparta $100,000 − $30,000 cobrados = $70,000 (${(await estadoDe(prov(C, '2026-W49').a)).asignado})`);
    ok((await estadoDe(nw49.a)).asignado === 300000, 'N sin pagos: sigue apartando $300,000');
    /** El motivo con que se retiró una provisión (la bitácora), o null si sigue viva. */
    const motivo = async (a) => {
      const h = (await trx.raw(`SELECT detail FROM finance.payment_allocation_history WHERE allocation_id = ? AND event = ? ORDER BY created_at DESC LIMIT 1`, [a, NOM.EVENTO_PROVISION_RETIRADA])).rows[0];
      return h ? (typeof h.detail === 'string' ? JSON.parse(h.detail) : h.detail).motivo : null;
    };
    // b) El viernes el banco paga a N menos de lo estimado: aparta la diferencia; el sábado se RETIRA (una provisión no es un pago).
    const m1 = await nomina(N, '2026-12-04', 200000), m2 = await nomina(N, '2026-12-04', 90000);
    await NOM.cerrarProvisionesDeNomina(trx, T, 'sistema', '2026-12-04');
    ok((await estadoDe(nw49.a)).asignado === 10000 && (await estadoDe(nw49.a)).status === 'pending', 'viernes con $290,000 de $300,000: aparta los $10,000 que faltan');
    r = await NOM.cerrarProvisionesDeNomina(trx, T, 'sistema', '2026-12-05');
    let e = await estadoDe(nw49.a);
    ok(e.status === 'cancelled' && e.fc_status === 'cancelled' && e.mov === null && await motivo(nw49.a) === 'pagada_por_el_banco',
      `sábado: el banco ya pagó, la provisión se RETIRA (cancelada, motivo «pagada_por_el_banco»), no se marca pagada (${e.status}, ${e.fc_status})`);
    const ligadas = new Set((await trx.raw(SQL_SALIDAS_LIGADAS, [T])).rows.map((x) => x.id));
    ok(!ligadas.has(m1) && !ligadas.has(m2), 'NEGATIVA: sus salidas NO quedan tomadas por la provisión: son de los pagos reales de la nómina');
    ok(/Retirada el 2026-12-05: el banco ya pagó \$290,000\.00/.test(e.notes ?? '') && /faltan las Z1, Z2/.test(e.notes ?? ''),
      `la nota dice cuánto pagó el banco y qué sucursales no habían pasado su gasto ese día (${(e.notes ?? '').split('\n')[1]})`);
    const suf2 = await leerEntradaDeSuficiencia(trx, T, '2026-12-05');
    ok(!suf2.pagos.some((p) => p.allocation_id === nw49.a), 'el aviso de PGP.218 ya no la cuenta');
    // c) Llega el gasto de la semana 49 (uno por el texto, otro por la fecha): V, sin pago del banco, se retira por el gasto (DCR3).
    await comoDueno(async () => { await gasto('Z1', '2026-12-04', 'Z1 STAFF NOM SEM: 49 (2026)'); await gasto('Z2', '2026-12-05', 'Z2 STAFF'); });
    r = await NOM.cerrarProvisionesDeNomina(trx, T, 'sistema', '2026-12-07');
    e = await estadoDe(prov(V, '2026-W49').a);
    ok(e.status === 'cancelled' && e.fc_status === 'cancelled' && await motivo(prov(V, '2026-W49').a) === 'cubierta_por_el_gasto',
      `V sin pago del banco y con el gasto completo: se retira, la cubre el gasto (${e.status})`);
    // d) C sin acreedor: pasado el viernes con $30,000 cobrados, se retira por el banco; su gasto no se mide.
    e = await estadoDe(prov(C, '2026-W49').a);
    ok(e.status === 'cancelled' && await motivo(prov(C, '2026-W49').a) === 'pagada_por_el_banco' && /no se pudo medir/.test(e.notes ?? ''),
      'C: se retira por los $30,000 que salieron; «el gasto no se pudo medir»');
    // e) La nómina REAL de la semana 50 que Tesorería ya programó desde N deja de apartarse; si cubre lo estimado, la retira.
    const nominaReal = async (cta, fecha, sucursal, folioGasto, importe) => {
      await trx.raw(`INSERT INTO finance.payment_calendar_lots (tenant_id, lot_date) VALUES (?, ?) ON CONFLICT (tenant_id, lot_date) DO NOTHING`, [T, fecha]);
      const lote = await trx('finance.payment_calendar_lots').where({ tenant_id: T, lot_date: fecha }).first('id');
      const [a] = await trx('finance.payment_allocations').insert({ tenant_id: T, lot_id: lote.id, classification: 'gasto', amount_assigned: importe, status: 'pending',
        bank_account_id: cta, created_by: 'prueba_pgp215' }).returning('id');
      const llave = (await trx.raw(`SELECT md5('kepler_payable|' || ? || '|10|1|' || ?)::uuid::text AS k`, [sucursal, folioGasto])).rows[0].k;
      await trx('finance.payment_allocation_items').insert({ tenant_id: T, allocation_id: a.id ?? a, obligation_source: 'kepler_payable', obligation_id: llave, applied_amount: importe });
    };
    // El gasto se pasa el viernes o después, nunca antes (C0 del anexo CR §3.5: 0 de 199): Tesorería lo programa ese viernes,
    // antes de que el banco pague. (Hasta la revisión del PR la prueba lo sembraba el miércoles: un caso que no ocurre.)
    const g50a = await comoDueno(() => gasto('Z1', '2026-12-11', 'Z1 STAFF NOM SEM: 50 (2026)'));
    await nominaReal(N, '2026-12-11', 'Z1', g50a, 120000);
    await NOM.cerrarProvisionesDeNomina(trx, T, 'sistema', '2026-12-11');
    e = await estadoDe(prov(N, '2026-W50').a);
    ok(e.status === 'pending' && e.asignado === 180000, `N, semana 50: Tesorería ya programó $120,000 de la nómina real desde N → aparta $180,000 (${e.asignado})`);
    const g50b = await comoDueno(() => gasto('Z1', '2026-12-11', 'Z1 COMPLEMENTO NOM SEM: 50 (2026)'));
    await nominaReal(N, '2026-12-11', 'Z1', g50b, 200000);
    await NOM.cerrarProvisionesDeNomina(trx, T, 'sistema', '2026-12-11');
    e = await estadoDe(prov(N, '2026-W50').a);
    ok(e.status === 'cancelled' && await motivo(prov(N, '2026-W50').a) === 'cubierta_por_lo_programado' && /ya está programada en el Calendario/.test(e.notes ?? ''),
      'con $320,000 programados (más que lo estimado y sin el gasto de Z2): se retira, la cubre lo programado');
    // f) NEGATIVA: C, semana 50, sin pago ni gasto, pasado su viernes: se queda vencida y lo dice.
    r = await NOM.cerrarProvisionesDeNomina(trx, T, 'sistema', '2026-12-14');
    e = await estadoDe(prov(C, '2026-W50').a);
    ok(e.status === 'pending' && e.asignado === 100000 && /Vencida/.test(e.notes ?? '') && r.vencidas.some((v) => v.allocation_id === prov(C, '2026-W50').a),
      'NEGATIVA: sin pago ni gasto, la provisión se queda (vencida) con lo estimado: nunca se borra sola');
    // g) Marcada pagada a mano: una provisión no se paga, se retira.
    await comoDueno(() => trx.raw(`UPDATE finance.payment_allocations SET status = 'executed', executed_at = now() WHERE id = ?`, [prov(V, '2026-W50').a]));
    await NOM.cerrarProvisionesDeNomina(trx, T, 'sistema', '2026-12-12');
    e = await estadoDe(prov(V, '2026-W50').a);
    ok(e.status === 'cancelled' && await motivo(prov(V, '2026-W50').a) === 'marcada_pagada_a_mano', 'la que una persona marcó pagada se retira: la nómina real va en sus propios pagos');
    const otra = await NOM.cerrarProvisionesDeNomina(trx, T, 'sistema', '2026-12-12');
    ok(otra.cerradas.length === 0 && otra.ajustadas.length === 0, 'cerrar dos veces no cierra dos veces');

    console.log('\n 4. Negativas');
    const cierre211 = await MES.cerrarCargosCobrados(trx, T, 'sistema');
    ok(!cierre211.esperando.some((x) => provs.some((p) => p.a === x.allocation_id)), 'cerrarCargosCobrados (PGP.211) no toma la provisión semanal');
    const mes = await MES.generarCargosDelMes(trx, T, 'sistema', HOY);
    ok(mes.omitidos.some((o) => o.contrato_id === de(N).id && o.motivo === MES.MOTIVO_SEMANAL), 'el cargo del mes omite el contrato semanal, con su motivo');
    let msg = '';
    try {
      await trx.raw('SAVEPOINT w54');
      await trx.raw(`INSERT INTO finance.financial_commitments (tenant_id, concept, subtype, beneficiary, authorized_by, original_amount, original_due_date, created_by, contract_id, contract_line_id, period, amount_basis)
        SELECT ?, 'x', 'nomina', 'Nómina', 'prueba', 10, current_date, 'prueba', contract_id, id, '2026-W54', 'estimado' FROM finance.charge_contract_lines WHERE contract_id = ?`, [T, de(N).id]);
    } catch (x) { msg = x.message; } finally { await trx.raw('ROLLBACK TO SAVEPOINT w54'); }
    ok(/financial_commitments_contract_ck/.test(msg), `NEGATIVA: el CHECK rechaza la semana 54 (${msg.slice(0, 60) || 'no falló'})`);
  } catch (e) {
    fail++;
    console.log('  ✗ la prueba tronó:', e.message);
  } finally {
    await trx.rollback().catch(() => undefined);
  }
  return salir();
})();
