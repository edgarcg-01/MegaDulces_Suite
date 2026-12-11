#!/usr/bin/env node
'use strict';
/**
 * [GX.115] Borrar un vale repetido y restaurarlo — el SERVICIO REAL (`ExpenseProofsService`, ts-node) contra base real,
 * con lo que manda la pantalla (`{ motivo }`), dentro de una transacción que se revierte (cero efecto) y, si la conexión
 * puede, como el rol de prod (`app_runtime`: permisos y RLS de verdad). Ley 6: un endpoint que escribe no está probado
 * hasta que corrió así.
 *
 * Verifica:
 *   0. La migración es idempotente (up dos veces sobre la base ya migrada).
 *   1. Borrar: el vale queda `rechazada` + deleted_at/by/reason, «Borrado: …» en motivo_rechazo, y la bitácora guarda
 *      la fila `borrado`. NEGATIVAS: sin porqué → 400; alguien ajeno → 403; borrarlo dos veces → 409.
 *   2. Lo borrado desaparece: `proofByFolio` y `statusByFolio` dan el vale vivo (o nada), y `list()` no lo lista ni lo
 *      cuenta. `borrados()` lo trae con su importe de la VISTA.
 *   3. El repetido se recaptura (el índice único lo deja: el borrado está muerto); restaurar el borrado con el otro vivo → 409.
 *   4. Rechazado el otro, restaurar → vuelve a `recibida` sin rastro del borrado; la bitácora queda con 2 filas.
 *   5. Validar un borrado no lo revive (400).
 *   6. Los CHECK: deleted_at en un vale vivo, o un borrado sin porqué, rebotan; como app_runtime la bitácora no se edita.
 * ⚠️ Sin las columnas de GX.115 sale con 2 = NO MEDIDO. ⛔ Escribe (aunque revierta): exige `assert-safe-target`.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-gx115-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
let pass = 0, fail = 0, nm = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

let Servicio;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  ({ ExpenseProofsService: Servicio } = require(path.join(__dirname, '../../libs/finance/src/lib/expense-proofs/expense-proofs.service.ts')));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}
const MIG = require('../migrations-newdb/20261210170719_gx115_vale_borrado_y_restaurado.js');

const DST = process.env.DATABASE_URL_NEW || (() => { throw new Error('falta DATABASE_URL_NEW'); })();
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-gx115-vale-borrado', { url: DST });
const knex = require('knex')({ client: 'pg', connection: { connectionString: DST }, pool: { min: 1, max: 2 } });
const salir = async () => {
  await knex.destroy();
  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : (pass ? 0 : 2));
};

/** El servicio real sobre la transacción de la prueba (cada `tk.run` es un SAVEPOINT); sin almacenamiento ni Kepler. */
function servicio(trx) {
  const s = Object.create(Servicio.prototype);
  Object.assign(s, {
    tk: { run: (fn) => trx.transaction((sp) => fn(sp)) },
    tenantCtx: { requireTenantId: () => T },
    storage: { signFiles: async (l) => l },
    logger: { log() { /* informativo */ }, warn() { /* ídem */ }, error() { /* ídem */ }, debug() { /* ídem */ } },
  });
  return s;
}

/** El estado HTTP de lo que tira el servicio, o null si no tiró. */
async function rechazo(fn) {
  try { await fn(); return null; } catch (e) { return { status: e?.getStatus?.() ?? e?.status ?? e?.code, msg: String(e?.message) }; }
}

(async () => {
  console.log('\n[GX.115] borrar un vale repetido y restaurarlo — servicio real, transacción que se revierte\n');
  let hay;
  try {
    hay = (await knex.raw(`SELECT to_regclass('finance.expense_proof_deletions') IS NOT NULL
                                  AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'finance.expense_proofs'::regclass
                                              AND attname = 'deleted_at' AND NOT attisdropped) AS t`)).rows[0].t;
  } catch (e) { noMedido(`no hay Postgres o falta finance.expense_proofs: ${e.message}`); return salir(); }
  if (!hay) { noMedido('falta la migración de GX.115 (columnas deleted_* y finance.expense_proof_deletions)'); return salir(); }

  const trx = await knex.transaction();
  try {
    await trx.raw(`SET LOCAL app.tenant_id = '${T}'`);
    console.log(' 0. La migración');
    await MIG.up(trx);
    ok(true, 'up otra vez sobre la base ya migrada: idempotente (no tronó)');

    // Siembra (como el dueño): el vale y su folio de prueba, levantado hoy.
    const F = `GX115-${Date.now() % 1e6}`;
    const DUENO = { username: 'prueba_gx115', full_name: 'PRUEBA GX115' };
    const APROBADOR = { username: 'aprobador_gx115', full_name: 'APROBADOR GX115' };
    const AJENO = { username: 'ajeno_gx115', full_name: 'AJENO GX115' };
    const base = {
      tenant_id: T, sucursal: '00', departamento: 'PRUEBA-GX115', importe: 123.45, created_by: DUENO.username,
      solicitante: 'PRUEBA GX115', proveedor: 'PROVEEDOR GX115', folio_solicitud: F, status: 'recibida',
    };
    const [{ id: A }] = await trx('finance.expense_proofs').insert(base).returning('id');

    let rol = 'dueño de la base';
    try {
      await trx.raw('SAVEPOINT rol');
      await trx.raw('SET LOCAL ROLE app_runtime');
      await trx.raw('RELEASE SAVEPOINT rol');
      rol = 'app_runtime';
    } catch { await trx.raw('ROLLBACK TO SAVEPOINT rol'); noMedido('no se pudo tomar el rol app_runtime: corre como el dueño de la base'); }
    console.log(`    (corre como ${rol})`);
    const svc = servicio(trx);
    const MOTIVO = 'Está repetido con el que capturé en la mañana';

    console.log(' 1. Borrar');
    ok((await rechazo(() => svc.borrar(A, 'repetido', DUENO, false)))?.status === 400, 'NEGATIVA: sin un porqué de una frase → 400');
    ok((await rechazo(() => svc.borrar(A, MOTIVO, AJENO, false)))?.status === 403, 'NEGATIVA: alguien ajeno que no aprueba → 403');
    const r1 = await svc.borrar(A, MOTIVO, DUENO, false);
    ok(r1?.status === 'rechazada', `el dueño lo borra → ${r1?.status}`);
    const vA = await trx('finance.expense_proofs').where({ id: A }).first('status', 'deleted_at', 'deleted_by', 'delete_reason', 'motivo_rechazo');
    ok(vA.status === 'rechazada' && vA.deleted_at && vA.deleted_by === 'PRUEBA GX115' && vA.delete_reason === MOTIVO,
      'queda rechazada con quién, cuándo y por qué');
    ok(vA.motivo_rechazo === `Borrado: ${MOTIVO}`, 'el rincón que lo muestre como rechazo dice que se borró');
    const bit1 = await trx('finance.expense_proof_deletions').where({ proof_id: A }).select('action', 'reason', 'previous_status', 'created_by');
    ok(bit1.length === 1 && bit1[0].action === 'borrado' && bit1[0].previous_status === 'recibida' && bit1[0].created_by === 'PRUEBA GX115',
      'la bitácora guarda el borrado');
    ok((await rechazo(() => svc.borrar(A, MOTIVO, APROBADOR, true)))?.status === 409, 'NEGATIVA: borrarlo dos veces → 409');

    console.log(' 2. Lo borrado desaparece');
    ok((await svc.proofByFolio(F, '00')) === null, 'proofByFolio: la captura ya no encuentra el vale borrado');
    const mapa = await svc.statusByFolio();
    ok(!Object.values(mapa).some((v) => v.id === A), 'statusByFolio: el borrado no está en el mapa');
    try {
      const lista = await svc.list({ folio_solicitud: F });
      ok(!lista.rows.some((r) => r.id === A) && lista.kpis.total === 0, `list(): ni se lista ni se cuenta (total ${lista.kpis.total})`);
    } catch (e) { noMedido(`list() necesita lecturas de Kepler que esta base no tiene: ${e.message}`); }
    const hist = await svc.borrados(DUENO, false);
    const h = hist.find((x) => x.id === A);
    ok(!!h && h.delete_reason === MOTIVO && Number(h.importe) === 123.45 && !('evidencia_por' in h),
      'borrados(): el dueño lo ve con su porqué y su importe (de la vista)');
    ok(!(await svc.borrados(AJENO, false)).some((x) => x.id === A), 'NEGATIVA: alguien ajeno no lo ve en el historial');

    console.log(' 3. El repetido se recaptura; restaurar con el otro vivo, no');
    const [{ id: B }] = await trx('finance.expense_proofs').insert(base).returning('id');
    ok(!!B, 'el índice único deja recapturar el folio: el borrado está muerto');
    ok((await rechazo(() => svc.restaurar(A, DUENO, false)))?.status === 409, 'NEGATIVA: con otro vivo de la misma solicitud → 409');

    console.log(' 4. Restaurar');
    await svc.reject(B, 'aprobador_gx115', 'Se capturó dos veces por error', APROBADOR);
    const r2 = await svc.restaurar(A, DUENO, false);
    ok(r2?.status === 'recibida', `vuelve a «Espera firma» → ${r2?.status}`);
    const vA2 = await trx('finance.expense_proofs').where({ id: A }).first('status', 'deleted_at', 'deleted_by', 'delete_reason', 'motivo_rechazo');
    ok(vA2.deleted_at === null && vA2.deleted_by === null && vA2.delete_reason === null && vA2.motivo_rechazo === null,
      'sin rastro del borrado en el vale');
    // Las dos filas nacen en la misma transacción (misma hora): se compara el conjunto, no el orden.
    const bit2 = await trx('finance.expense_proof_deletions').where({ proof_id: A }).select('action');
    ok(bit2.map((b) => b.action).sort().join(',') === 'borrado,restaurado', 'la bitácora conserva las dos');
    ok((await svc.proofByFolio(F, '00'))?.id === A, 'la captura vuelve a encontrarlo (el vivo gana al repetido rechazado, más nuevo)');
    const mapa2 = Object.values(await svc.statusByFolio());
    ok(mapa2.some((v) => v.id === A) && !mapa2.some((v) => v.id === B), 'el mapa por folio también da el vivo, no el rechazado');

    console.log(' 5. Validar no revive un borrado');
    await svc.borrar(A, MOTIVO, APROBADOR, true);
    ok((await rechazo(() => svc.validate(A, 'aprobador_gx115', {}, APROBADOR)))?.status === 400, 'validar un borrado → 400');
    ok((await trx('finance.expense_proofs').where({ id: A }).first('status')).status === 'rechazada', 'y sigue borrado');

    console.log(' 6. Los CHECK y los permisos');
    const choca = async (sql, binds) => {
      await trx.raw('SAVEPOINT c');
      try { await trx.raw(sql, binds); await trx.raw('RELEASE SAVEPOINT c'); return null; } catch (e) { await trx.raw('ROLLBACK TO SAVEPOINT c'); return e.code; }
    };
    ok(await choca(`UPDATE finance.expense_proofs SET deleted_at = now(), delete_reason = 'corto' WHERE id = ?`, [B]) === '23514',
      'NEGATIVA: un borrado sin porqué de una frase no entra al vale (CHECK)');
    ok(await choca(`UPDATE finance.expense_proofs SET status = 'recibida' WHERE id = ?`, [A]) === '23514',
      'NEGATIVA: un borrado no puede volver a recibida sin limpiar el borrado (CHECK)');
    ok(await choca(`INSERT INTO finance.expense_proof_deletions (tenant_id, proof_id, action, reason, previous_status) VALUES (?, ?, 'borrado', 'corto', 'recibida')`, [T, A]) === '23514',
      'NEGATIVA: un borrado sin porqué no entra a la bitácora (CHECK)');
    if (rol === 'app_runtime') {
      const c = await choca(`UPDATE finance.expense_proof_deletions SET reason = 'otra cosa larga' WHERE proof_id = ?`, [A]);
      ok(c === '42501', `NEGATIVA: como app_runtime la bitácora no se edita (${c})`);
    } else noMedido('la bitácora sin UPDATE: sólo se prueba como app_runtime');
  } catch (e) {
    ok(false, `tronó: ${e.stack || e.message}`);
  } finally {
    await trx.rollback().catch(() => undefined);
  }
  return salir();
})();
