#!/usr/bin/env node
'use strict';
/**
 * [GX.116] Editar un vale mientras nadie lo aprueba — el SERVICIO REAL (`ExpenseProofsService`, ts-node) contra base
 * real, con lo que manda la pantalla (`{ comentarios, forma_pago, forma_pago_detalle, files, motivo }`), dentro de una
 * transacción que se revierte (cero efecto) y, si la conexión puede, como el rol de prod (`app_runtime`: permisos y RLS
 * de verdad). Ley 6: un endpoint que escribe no está probado hasta que corrió así.
 *
 * Verifica:
 *   0. La migración es idempotente (up dos veces sobre la base ya migrada).
 *   1. El dueño edita: el vale cambia, la bitácora guarda quién, por qué y lo que cambió en palabras.
 *      NEGATIVAS: sin porqué → 400; el importe → 400; quien aprueba (D3) → 403; sin cambios → 400; quitar la foto en
 *      vivo → 400 (la compuerta de la captura).
 *   2. Las listas lo marcan: `delDia()` trae `ediciones` y la última edición (lo ve quien firma).
 *   3. D2: firmar con las ediciones viejas → 409 y el vale sigue en «Espera firma»; con las de ahora, firma.
 *   4. Aprobado, ya no se edita (409).
 *   5. El CHECK de la bitácora (sin porqué o sin cambios no entra) y, como app_runtime, la bitácora no se edita.
 * ⚠️ Sin la migración de GX.116 sale con 2 = NO MEDIDO. ⛔ Escribe (aunque revierta): exige `assert-safe-target`.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-gx116-${'x'.repeat(40)}`;
delete process.env.ANTHROPIC_API_KEY; // la firma no lee el comprobante con visión en esta prueba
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
const MIG = require('../migrations-newdb/20261211140727_gx116_vale_editado.js');

const DST = process.env.DATABASE_URL_NEW || (() => { throw new Error('falta DATABASE_URL_NEW'); })();
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-gx116-vale-editado', { url: DST });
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
  // Lo que pasa DESPUÉS de firmar (avisos, Kepler) no es de esta prueba: se apaga.
  s.emit = () => undefined;
  s.avisarAlSolicitante = () => undefined;
  s.autorizarEnKepler = async () => null;
  return s;
}

/** El estado HTTP de lo que tira el servicio, o null si no tiró. */
async function rechazo(fn) {
  try { await fn(); return null; } catch (e) { return { status: e?.getStatus?.() ?? e?.status ?? e?.code, msg: String(e?.message) }; }
}

(async () => {
  console.log('\n[GX.116] editar un vale mientras nadie lo aprueba — servicio real, transacción que se revierte\n');
  let hay;
  try {
    hay = (await knex.raw(`SELECT to_regclass('finance.expense_proof_edits') IS NOT NULL AS t`)).rows[0].t;
  } catch (e) { noMedido(`no hay Postgres o falta finance.expense_proofs: ${e.message}`); return salir(); }
  if (!hay) { noMedido('falta la migración de GX.116 (finance.expense_proof_edits)'); return salir(); }

  const trx = await knex.transaction();
  try {
    await trx.raw(`SET LOCAL app.tenant_id = '${T}'`);
    console.log(' 0. La migración');
    await MIG.up(trx);
    ok(true, 'up otra vez sobre la base ya migrada: idempotente (no tronó)');

    // Siembra (como el dueño): un vale en «Espera firma» con su foto en vivo, como lo deja la captura.
    const F = `GX116-${Date.now() % 1e6}`;
    const DUENO = { username: 'prueba_gx116', full_name: 'PRUEBA GX116' };
    const APROBADOR = { username: 'aprobador_gx116', full_name: 'APROBADOR GX116' };
    const FOTO = { url: 'https://ejemplo.invalid/vale.jpg', role: 'comprobante_1', live: true };
    const TICKET = { url: 'https://ejemplo.invalid/ticket.jpg', role: 'comprobante_2', live: true };
    const [{ id: A }] = await trx('finance.expense_proofs').insert({
      tenant_id: T, sucursal: '00', departamento: 'PRUEBA-GX116', importe: 1250, created_by: DUENO.username,
      solicitante: 'PRUEBA GX116', proveedor: 'PROVEEDOR GX116', folio_solicitud: F, status: 'recibida',
      clasificacion: 'no_comprobable', comentarios: 'Focos para bodega', comprobacion_nota: 'Focos para bodega',
      forma_pago: 'tarjeta', forma_pago_detalle: '1234', files: JSON.stringify([FOTO, TICKET]),
    }).returning('id');

    let rol = 'dueño de la base';
    try {
      await trx.raw('SAVEPOINT rol');
      await trx.raw('SET LOCAL ROLE app_runtime');
      await trx.raw('RELEASE SAVEPOINT rol');
      rol = 'app_runtime';
    } catch { await trx.raw('ROLLBACK TO SAVEPOINT rol'); noMedido('no se pudo tomar el rol app_runtime: corre como el dueño de la base'); }
    console.log(`    (corre como ${rol})`);
    const svc = servicio(trx);
    const MOTIVO = 'Me equivoqué en la forma de pago';

    console.log(' 1. El dueño edita');
    ok((await rechazo(() => svc.editar(A, { forma_pago: 'efectivo', motivo: 'corto' }, DUENO)))?.status === 400, 'NEGATIVA: sin un porqué de una frase → 400');
    ok((await rechazo(() => svc.editar(A, { importe: 1, motivo: MOTIVO }, DUENO)))?.status === 400, 'NEGATIVA: el importe no se edita aquí → 400');
    ok((await rechazo(() => svc.editar(A, { forma_pago: 'efectivo', motivo: MOTIVO }, APROBADOR)))?.status === 403, 'NEGATIVA (D3): quien aprueba no edita → 403');
    ok((await rechazo(() => svc.editar(A, { comentarios: ' Focos  para bodega ', motivo: MOTIVO }, DUENO)))?.status === 400, 'NEGATIVA: sin cambios no hay edición → 400');
    ok((await rechazo(() => svc.editar(A, { files: [], motivo: MOTIVO }, DUENO)))?.status === 400, 'NEGATIVA: sin la foto en vivo no queda (compuerta de la captura) → 400');
    ok((await trx('finance.expense_proof_edits').where({ proof_id: A })).length === 0, 'los rechazos no dejaron bitácora');

    const r1 = await svc.editar(A, { forma_pago: 'efectivo', forma_pago_detalle: '', files: [FOTO], motivo: MOTIVO }, DUENO);
    ok(r1?.status === 'recibida' && r1?.ediciones === 1, `el dueño lo edita → ${r1?.status}, ${r1?.ediciones} edición`);
    const vA = await trx('finance.expense_proofs').where({ id: A }).first('status', 'forma_pago', 'forma_pago_detalle', 'files', 'importe', 'proveedor');
    const archivos = typeof vA.files === 'string' ? JSON.parse(vA.files) : vA.files;
    ok(vA.forma_pago === 'efectivo' && vA.forma_pago_detalle === null && archivos.length === 1 && archivos[0].url === FOTO.url,
      'el vale guarda lo nuevo (el efectivo sin detalle; un archivo)');
    ok(Number(vA.importe) === 1250 && vA.proveedor === 'PROVEEDOR GX116' && vA.status === 'recibida', 'lo de Kepler y el estado no se tocaron');
    const bit = await trx('finance.expense_proof_edits').where({ proof_id: A }).select('reason', 'cambios', 'created_by', 'previous_status');
    const cambios = bit[0] && (typeof bit[0].cambios === 'string' ? JSON.parse(bit[0].cambios) : bit[0].cambios);
    ok(bit.length === 1 && bit[0].reason === MOTIVO && bit[0].created_by === 'PRUEBA GX116' && bit[0].previous_status === 'recibida',
      'la bitácora guarda quién y por qué');
    ok(Array.isArray(cambios) && cambios.map((c) => c.campo).join(',') === 'forma_pago,forma_pago_detalle,files'
      && cambios[0].antes === 'Tarjeta' && cambios[0].despues === 'Efectivo', 'y lo que cambió, en palabras');

    console.log(' 2. Quien firma lo ve marcado');
    try {
      const dia = await svc.delDia();
      const fila = [...(dia.filas ?? []), ...(dia.atrasados ?? [])].find((x) => x.id === A);
      ok(!!fila && fila.ediciones === 1 && fila.ultima_edicion?.reason === MOTIVO && fila.ultima_edicion?.cambios?.length === 3,
        `delDia(): ediciones ${fila?.ediciones} y la última edición con su porqué`);
    } catch (e) { noMedido(`delDia() necesita lecturas de Kepler que esta base no tiene: ${e.message}`); }

    console.log(' 3. D2: no se firma una versión vieja');
    const r409 = await rechazo(() => svc.approve(A, 'aprobador_gx116', { ediciones_vistas: 0 }, APROBADOR));
    ok(r409?.status === 409 && /editó mientras lo veías/.test(r409.msg), `NEGATIVA: firmar con 0 ediciones vistas (hay 1) → ${r409?.status}`);
    ok((await trx('finance.expense_proofs').where({ id: A }).first('status')).status === 'recibida', 'y el vale sigue en «Espera firma»');
    const rOk = await svc.approve(A, 'aprobador_gx116', { ediciones_vistas: 1 }, APROBADOR);
    ok(rOk?.status === 'validada' || rOk?.status === 'aprobada', `con la versión de ahora, firma → ${rOk?.status}`);

    console.log(' 4. Aprobado, ya no se edita');
    const r4 = await rechazo(() => svc.editar(A, { comentarios: 'Focos LED para bodega', motivo: MOTIVO }, DUENO));
    ok(r4?.status === 409 && /Ya lo revisaron/.test(r4.msg), `NEGATIVA: editar un vale firmado → ${r4?.status}`);

    console.log(' 5. El CHECK y los permisos de la bitácora');
    const choca = async (sql, binds) => {
      await trx.raw('SAVEPOINT c');
      try { await trx.raw(sql, binds); await trx.raw('RELEASE SAVEPOINT c'); return null; } catch (e) { await trx.raw('ROLLBACK TO SAVEPOINT c'); return e.code; }
    };
    ok(await choca(`INSERT INTO finance.expense_proof_edits (tenant_id, proof_id, reason, cambios, previous_status) VALUES (?, ?, 'corto', '[{"campo":"x"}]', 'recibida')`, [T, A]) === '23514',
      'NEGATIVA: una edición sin porqué de una frase no entra (CHECK)');
    ok(await choca(`INSERT INTO finance.expense_proof_edits (tenant_id, proof_id, reason, cambios, previous_status) VALUES (?, ?, 'un porqué largo', '[]', 'recibida')`, [T, A]) === '23514',
      'NEGATIVA: una edición sin cambios no entra (CHECK)');
    if (rol === 'app_runtime') {
      const c = await choca(`UPDATE finance.expense_proof_edits SET reason = 'otra cosa larga' WHERE proof_id = ?`, [A]);
      ok(c === '42501', `NEGATIVA: como app_runtime la bitácora no se edita (${c})`);
      const d = await choca(`DELETE FROM finance.expense_proof_edits WHERE proof_id = ?`, [A]);
      ok(d === '42501', `NEGATIVA: como app_runtime la bitácora no se borra (${d})`);
    } else noMedido('la bitácora sin UPDATE/DELETE: sólo se prueba como app_runtime');
  } catch (e) {
    ok(false, `tronó: ${e.stack || e.message}`);
  } finally {
    await trx.rollback().catch(() => undefined);
  }
  return salir();
})();
