/**
 * `[CB.118]` QUÉ TARJETA ES CADA UNA, DE QUÉ SUCURSAL Y QUIÉN LA TRAE, CONTRA POSTGRES REAL — el repositorio que corre la API
 * (`compras-tarjeta.tarjetas.repo.ts`), **como `app_runtime` y con el tenant fijado**, contra `finance.bank_card_assignments`,
 * la descarga del banco y la nómina. Todo en UNA transacción que se revierte.
 *
 *   A. Confirmar: queda guardado, con el nombre de la nómina; el mismo intento dos veces no duplica.
 *   B. Cambiar de persona: la compra de antes sigue siendo de quien la traía ese día.
 *   C. Corregir la fecha de un cambio: lo anterior queda anulado (no borrado) y nadie la trae dos veces el mismo día.
 *   D. Dar de baja; y si el banco trae una compra después, se dice.
 *   E. NEGATIVAS: quien ya es baja en la nómina, una clave que no existe, una tarjeta que el banco no trae.
 *   F. NEGATIVAS del aislamiento: la app no edita ni borra lo confirmado, y otro tenant ni lo ve ni lo escribe.
 *   Sin la tabla (falta la migración): NO MEDIDO, nunca verde.
 *
 * Si a la base le falta el espejo de Kepler o la nómina (el CI), se crean vacíos dentro de la transacción, con las columnas de
 * producción: aquí no se prueba lo que dicen, sino lo que se guarda.
 */
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('crypto');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
const RAIZ = path.resolve(__dirname, '..', '..');

let pass = 0, fail = 0, nm = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m, extra !== undefined ? JSON.stringify(extra) : ''); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

let repo, asig, reglas;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node', ignoreDeprecations: '6.0',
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
  const LIB = path.join(RAIZ, 'libs/finance/src/lib/bank/compras-tarjeta');
  repo = require(path.join(LIB, 'compras-tarjeta.tarjetas.repo.ts'));
  asig = require(path.join(LIB, 'compras-tarjeta.asignaciones.ts'));
  reglas = require(path.join(LIB, 'compras-tarjeta.tarjetas.ts'));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el repositorio con ts-node: ${e.message}`);
  process.exit(2);
}
const { asignarTarjeta, darDeBaja, leerPersonas, leerTarjetas } = repo;
const { leerAsignaciones, TABLA_TARJETAS } = asig;

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cb118-tarjetas-de-la-empresa');

const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000cb118';
const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const diasAntes = (n) => { const d = new Date(`${HOY}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
// Datos inventados: el repo es público.
const CUENTA = '9418';
const TARJETA = '0118';
const QUIEN = { id: null, nombre: 'finanzas_prueba' };
/** El renglón como lo imprime el banco (sin la fecha de la compra: vale la del cargo). La tarjeta es inventada. */
const CONCEPTO = (imp) => `Compra - Disposicion por POS por (${imp.toFixed(2)}) mxn en GASOLINERA DE PRUEBA | RFC GDC 010101AB1 Tarjeta 400000000000${TARJETA} | Recibo # 1`;

/** Lo que a una base sin el ODS le falta, con las columnas de producción. */
const FALTANTES = {
  'kepler_ods.kdm1': 'CREATE TABLE kepler_ods.kdm1 (sucursal text, c2 text, c3 text, c4 numeric, c6 text, c24 text, c43 text)',
  'analytics.kepler_kdm5_vigente': 'CREATE TABLE analytics.kepler_kdm5_vigente (sucursal text, c2 text, c3 text, c4 numeric, c6 text, c8 text, c9 numeric, c11 text)',
  'contpaqi_nom.nom_nom10001': `CREATE TABLE contpaqi_nom.nom_nom10001 (codigoempleado text, nombrelargo text, estadoempleado text, fechaalta timestamp, fechabaja timestamp, formapago text, rfc text, cuentapagoelectronico text)`,
  'contpaqi_ods.v_nomina_empleado': 'CREATE VIEW contpaqi_ods.v_nomina_empleado AS SELECT codigoempleado AS employee_code, nombrelargo AS full_name, estadoempleado AS status FROM contpaqi_nom.nom_nom10001 e',
};

(async () => {
  try {
    console.log('\n[CB.118] Qué tarjeta es cada una y quién la trae — el repositorio REAL contra Postgres, como app_runtime\n');
    const id = (await knex.raw('SELECT system_identifier::text sid, current_database() db FROM pg_control_system()')).rows[0];
    console.log(`   base ${id.db} · system_identifier ${id.sid}`);
    if (!(await knex.raw('SELECT to_regclass(?) t', [TABLA_TARJETAS])).rows[0].t) { noMedido(`la base no tiene ${TABLA_TARJETAS}`); return; }

    await knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      for (const [objeto, ddl] of Object.entries(FALTANTES)) {
        if ((await trx.raw('SELECT to_regclass(?) t', [objeto])).rows[0].t) continue;
        const esquema = objeto.split('.')[0];
        await trx.raw(`CREATE SCHEMA IF NOT EXISTS ${esquema}`);
        await trx.raw(ddl);
        await trx.raw(`GRANT USAGE ON SCHEMA ${esquema} TO app_runtime`);
        if (esquema !== 'contpaqi_nom') await trx.raw(`GRANT SELECT ON ${objeto} TO app_runtime`);
      }
      await trx('contpaqi_nom.nom_nom10001').insert([
        { codigoempleado: 'CB118-1', nombrelargo: 'PRUEBA UNO ANA', estadoempleado: 'A' },
        { codigoempleado: 'CB118-2', nombrelargo: 'PRUEBA OTRO LUIS', estadoempleado: 'R' },
        { codigoempleado: 'CB118-3', nombrelargo: 'PRUEBA TRES EVA', estadoempleado: 'B' },
      ]);
      const [cta] = await trx('finance.bank_accounts').insert({ tenant_id: T, bank: 'BANBAJIO', account_label: CUENTA, alias: 'PRUEBA CB118' }).returning('id');
      const ctaId = cta.id ?? cta;
      const [arch] = await trx('finance.bank_statement_files').insert({
        tenant_id: T, bank_account_id: ctaId, bank: 'BANBAJIO', file_sha1: randomUUID(), date_from: diasAntes(60), date_to: HOY,
        lines_in_file: 3, lines_new: 3, opening_balance: 0, closing_balance: 0, total_in: 0, total_out: 0, balance_ok: true, account_check: 'en_archivo',
      }).returning('id');
      const archId = arch.id ?? arch;
      let n = 0;
      const compra = async (dias, imp) => {
        await trx('finance.bank_statement_lines').insert({
          id: randomUUID(), tenant_id: T, file_id: archId, bank_account_id: ctaId, line_no: ++n, seq: n, movement_date: diasAntes(dias), amount_out: imp, running_balance: 0, line_key: `cb118-prueba-${randomUUID()}`,
          concept: CONCEPTO(imp),
        });
      };
      await compra(40, 500); await compra(20, 300.25);
      if (!(await trx('commercial.kepler_push_switch').where({ tenant_id: T, tipo: 'compras_tarjeta', sucursal: '06' }).first())) {
        await trx('commercial.kepler_push_switch').insert({ tenant_id: T, sucursal: '06', tipo: 'compras_tarjeta', encendida: false, tope_dia: 1 });
      }
      await trx.raw('SET LOCAL ROLE app_runtime');

      const solo = { cuenta: CUENTA, tarjeta: TARJETA };
      const lee = async () => (await leerTarjetas(trx, T, HOY, solo)).tarjetas[0];
      const cuerpo = (x = {}) => ({ account: CUENTA, card: TARJETA, usage: 'Ruta de prueba', kepler_branch: '06', holder: { employee_code: 'CB118-1' }, valid_from: diasAntes(40), idempotency_key: randomUUID(), ...x });
      const filas = async () => Number((await trx(TABLA_TARJETAS).where({ account_label: CUENTA }).count('* as n').first()).n);

      // ── A. Confirmar ───────────────────────────────────────────────────────────────────────────────────────────────
      const antes = await lee();
      ok(antes && antes.estado === 'por_confirmar' && antes.compras === 2 && antes.importe_con_iva === 800.25 && antes.primera === diasAntes(40), 'A. la tarjeta aparece sola con las compras que trae el banco, por confirmar', antes);
      const b1 = cuerpo();
      const a1 = await asignarTarjeta(trx, T, b1, QUIEN, HOY);
      ok(a1.ok && a1.tarjeta.estado === 'confirmada' && a1.tarjeta.vigente.nombre === 'Prueba Uno Ana' && a1.tarjeta.vigente.desde === diasAntes(40) && a1.tarjeta.vigente.confirmada_por === 'finanzas_prueba', 'A. ⭐ confirmada: el nombre sale de la nómina, y dice desde cuándo y quién lo confirmó', a1);
      const a2 = await asignarTarjeta(trx, T, b1, QUIEN, HOY);
      ok(a2.ok && (await filas()) === 1, 'A. el mismo intento dos veces deja un solo renglón', await filas());
      await asignarTarjeta(trx, T, cuerpo(), QUIEN, HOY);
      ok((await filas()) === 1, 'A. y volver a guardar lo mismo, tampoco agrega', await filas());

      // ── E. Lo que no se acepta ─────────────────────────────────────────────────────────────────────────────────────
      const no = async (x, patron, m) => { const r = await asignarTarjeta(trx, T, cuerpo({ valid_from: diasAntes(10), ...x }), QUIEN, HOY); ok(!r.ok && patron.test(r.motivos.join(' ')) && (await filas()) === 1, m, r); };
      await no({ holder: { employee_code: 'CB118-3' } }, /ya es baja en la nómina/, 'E. ⛔ quien ya es baja en la nómina no puede traerla');
      await no({ holder: { employee_code: 'CB118-9' } }, /no está en la nómina/, 'E. ⛔ una clave que no existe se rechaza');
      await no({ card: '0119' }, /no trae ninguna compra/, 'E. ⛔ una tarjeta que el banco no trae se rechaza');
      await no({ kepler_branch: '77' }, /sucursal/, 'E. ⛔ una sucursal que no existe se rechaza');
      const personas = (await leerPersonas(trx)).filter((p) => p.codigo.startsWith('CB118'));
      ok(personas.length === 2 && !personas.some((p) => p.codigo === 'CB118-3') && Object.keys(personas[0]).sort().join() === 'codigo,nombre', 'E. la lista para elegir sólo trae a quien trabaja hoy, con su clave y su nombre', personas);

      // ── B. Cambiar de persona ──────────────────────────────────────────────────────────────────────────────────────
      const b = await asignarTarjeta(trx, T, cuerpo({ holder: { employee_code: 'CB118-2' }, valid_from: diasAntes(15) }), QUIEN, HOY);
      ok(b.ok && b.tarjeta.vigente.nombre === 'Prueba Otro Luis' && b.tarjeta.anteriores.length === 1 && b.tarjeta.anteriores[0].hasta === diasAntes(16) && b.tarjeta.anteriores[0].cierre === 'cambio', 'B. el cambio cierra al anterior el día antes, y los dos se ven', b);
      const quienEl = async (dias) => (reglas.asignacionDelDia((await leerAsignaciones(trx, T, solo)).filter((x) => !x.anulada), CUENTA, TARJETA, diasAntes(dias)) || {}).nombre;
      ok((await quienEl(20)) === 'Prueba Uno Ana' && (await quienEl(5)) === 'Prueba Otro Luis', 'B. ⭐ la compra de antes del cambio sigue siendo de quien la traía ese día', [await quienEl(20), await quienEl(5)]);

      // ── C. Corregir la fecha ───────────────────────────────────────────────────────────────────────────────────────
      const c = await asignarTarjeta(trx, T, cuerpo({ holder: { employee_code: 'CB118-2' }, valid_from: diasAntes(25) }), QUIEN, HOY);
      ok(c.ok && c.tarjeta.vigente.desde === diasAntes(25) && c.tarjeta.anteriores[0].hasta === diasAntes(26) && (await quienEl(20)) === 'Prueba Otro Luis', 'C. el cambio fue antes de lo que se anotó: se corrige y la compra de en medio pasa a quien la traía', c);
      const anulada = (await leerAsignaciones(trx, T, solo)).filter((x) => x.anulada);
      ok(anulada.length === 1 && anulada[0].cierre === 'correccion' && (await filas()) === 3, 'C. lo que estaba mal queda anulado, no borrado', anulada);

      // ── D. Quien la trae deja la empresa ───────────────────────────────────────────────────────────────────────────
      await trx.raw('RESET ROLE');
      await trx('contpaqi_nom.nom_nom10001').where({ codigoempleado: 'CB118-2' }).update({ estadoempleado: 'B' });
      await trx.raw('SET LOCAL ROLE app_runtime');
      ok((await lee()).estado === 'sin_persona', 'D. si quien la trae causa baja en la nómina, la tarjeta lo dice', (await lee()).estado);

      // ── D. Dar de baja ─────────────────────────────────────────────────────────────────────────────────────────────
      const kb = { account: CUENTA, card: TARJETA, last_day: diasAntes(12), idempotency_key: randomUUID() };
      const d1 = await darDeBaja(trx, T, kb, QUIEN, HOY);
      ok(d1.ok && d1.tarjeta.estado === 'baja' && !d1.tarjeta.vigente && (await darDeBaja(trx, T, kb, QUIEN, HOY)).ok, 'D. dada de baja; el segundo clic no falla ni repite', d1);
      await trx.raw('RESET ROLE'); await compra(3, 99); await trx.raw('SET LOCAL ROLE app_runtime');
      ok((await lee()).estado === 'usada_tras_baja', 'D. ⭐ el banco trae una compra posterior a la baja: se señala', (await lee()).estado);
      const re = await asignarTarjeta(trx, T, cuerpo({ holder: 'branch', valid_from: diasAntes(11) }), QUIEN, HOY);
      ok(re.ok && re.tarjeta.estado === 'confirmada' && re.tarjeta.vigente.nombre === null, 'D. y tiene salida: se vuelve a confirmar, esta vez sin persona (se queda en la sucursal)', re);

      // ── F. El aislamiento ──────────────────────────────────────────────────────────────────────────────────────────
      const debeFallar = async (sql, args, patron, m) => {
        await trx.raw('SAVEPOINT f'); let err = null;
        try { await trx.raw(sql, args); } catch (e) { err = e; }
        await trx.raw('ROLLBACK TO SAVEPOINT f');
        ok(err && patron.test(err.message), m, err ? err.message.split('\n')[0] : 'la base lo ACEPTÓ');
      };
      await debeFallar(`UPDATE ${TABLA_TARJETAS} SET usage_label = 'otra cosa' WHERE account_label = ?`, [CUENTA], /permission denied|permiso denegado/i, 'F. ⛔ la app no puede editar lo confirmado');
      await debeFallar(`DELETE FROM ${TABLA_TARJETAS} WHERE account_label = ?`, [CUENTA], /permission denied|permiso denegado/i, 'F. ⛔ ni borrarlo');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
      ok((await trx(TABLA_TARJETAS).where({ account_label: CUENTA })).length === 0, 'F. ⛔ otro tenant no lo ve');
      await debeFallar(`INSERT INTO ${TABLA_TARJETAS} (tenant_id, account_label, card_last4, usage_label, kepler_branch, valid_from, confirmed_by_name, idempotency_key) VALUES (?, ?, '0001', 'x', '06', now(), 'x', gen_random_uuid())`, [T, CUENTA], /row-level security|seguridad a nivel de registro|seguridad de registros/i, 'F. ⛔ ni escribe a nombre de éste');

      throw new Error('__ROLLBACK__');
    }).catch((e) => { if (e.message !== '__ROLLBACK__') throw e; });

    const quedo = (await knex.raw(`SELECT count(*)::int n FROM finance.bank_accounts WHERE alias = 'PRUEBA CB118'`)).rows[0].n;
    ok(quedo === 0, 'todo se revirtió: no quedó la cuenta de prueba', quedo);
  } catch (e) {
    fail++;
    console.log('  ✗ la prueba reventó:', e.message);
  } finally {
    console.log(`\n${fail === 0 ? (nm ? '⚠️' : '✅') : '❌'} CB.118 las tarjetas de la empresa: ${pass} ✓ / ${fail} ✗${nm ? ` · ${nm} NO MEDIDO` : ''}\n`);
    await knex.destroy();
    process.exit(fail ? 1 : nm ? 2 : 0);
  }
})();
