/**
 * `[CB.120.1]` QUIÉN ESCRIBIÓ EN KEPLER EL DOCUMENTO QUE EL CUADRE 3 VÍAS CASA, CONTRA POSTGRES REAL — el lector
 * (`libs/finance/src/lib/bank/quien-escribio-en-kepler.ts`), el mismo código que llama `threeWayDetail`, **como
 * `app_runtime` y con el tenant fijado**, sobre `analytics.bank_movement_legs` y `kepler_ods.kdm1` de verdad. Todo en
 * UNA transacción que se revierte.
 *
 *   A. CONTROL: un documento firmado `SUITE` sale «suite»; uno tecleado por una persona sale «persona», con su fecha de
 *      captura. La llave es la del pool del Cuadre (`sucursal|doc_tipo|folio|clave_banco`).
 *   B. Lo que no se puede leer NO se adivina: sin pierna, con pierna y sin cabecera, o con el capturista en blanco, no tiene autoría
 *      (ausente del mapa) — nunca «persona».
 *   C. NEGATIVA: la misma pierna en OTRO tenant no se lee.
 *   D. NEGATIVA: la misma cabecera en otra sucursal (llave física distinta) no se lee — la liga es exacta.
 *   E. Sin llaves, ni consulta: mapa vacío.
 *   Sin las tablas (falta la migración del ODS): NO MEDIDO, nunca verde.
 *
 * Datos inventados (repo público).
 */
const path = require('path');
const fs = require('fs');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
const RAIZ = path.resolve(__dirname, '..', '..');

let pass = 0, fail = 0, nm = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m, extra !== undefined ? JSON.stringify(extra) : ''); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

let lector;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node', ignoreDeprecations: '6.0' },
  });
  lector = require(path.join(RAIZ, 'libs/finance/src/lib/bank/quien-escribio-en-kepler.ts'));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el lector con ts-node: ${e.message}`);
  process.exit(2);
}
const { leerQuienEscribio } = lector;

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cb1201-quien-escribio');

const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000cb120';
const ROLLBACK = new Error('rollback a propósito');

/** Una pierna de Kepler en una cuenta de banco, con su llave física (`src_*`) y su llave del pool. */
function pierna(tenant, suc, folio, clave, c6 = folio, srcSuc = suc) {
  return {
    tenant_id: tenant, src_sucursal: srcSuc, src_c1: srcSuc, src_c2: 'N', src_c3: 'A', src_c4: 26, src_c5: 1, src_c6: c6,
    sucursal: suc, doc_tipo: 'N-A-26', folio, clave_banco: clave, flujo: 'retiro', importe: 1000, es_traspaso: true, pierna: 'origen',
  };
}
function cabecera(suc, folio, capturista, capturado) {
  return { sucursal: suc, c1: suc, c2: 'N', c3: 'A', c4: 26, c5: 1, c6: folio, c67: capturista, c68: capturado };
}

(async () => {
  console.log('[CB.120.1] quién escribió el documento de Kepler del Cuadre 3 vías');
  const existe = (await knex.raw(`select to_regclass('analytics.bank_movement_legs') a, to_regclass('kepler_ods.kdm1') b`)).rows[0];
  if (!existe.a || !existe.b) { noMedido('faltan analytics.bank_movement_legs o kepler_ods.kdm1'); await knex.destroy(); process.exit(2); }
  try {
    await knex.transaction(async (trx) => {
      // Sucursal y folios de mentira, fuera de cualquier dato real.
      await trx('analytics.bank_movement_legs').insert([
        pierna(T, '97', '9900001', 'BX01'),           // A: la Suite
        pierna(T, '97', '9900002', 'BX01'),           // A: una persona
        pierna(T, '97', '9900003', 'BX01'),           // B: pierna sin cabecera
        pierna(OTRO, '97', '9900004', 'BX01'),        // C: otro tenant (con cabecera)
        pierna(T, '97', '9900005', 'BX01', '9900005', '96'), // D: la pierna apunta a la sucursal 96
        pierna(T, '97', '9900006', 'BX01'),           // B: cabecera sin capturista
      ]);
      await trx('kepler_ods.kdm1').insert([
        cabecera('97', '9900001', 'SUITE', '2026-12-02 10:11:12'),
        cabecera('97', '9900002', ' CAJA03 ', '2026-12-05 09:00:00'),
        cabecera('97', '9900004', 'SUITE', '2026-12-02 10:11:12'),
        cabecera('97', '9900005', 'SUITE', '2026-12-02 10:11:12'), // en la 97, pero la pierna dice 96
        cabecera('97', '9900006', '  ', '2026-12-02 10:11:12'),    // capturista en blanco
      ]);
      await trx.raw('set local role app_runtime');
      await trx.raw("select set_config('app.tenant_id', ?, true)", [T]);

      const llaves = ['97|N-A-26|9900001|BX01', '97|N-A-26|9900002|BX01', '97|N-A-26|9900003|BX01',
        '97|N-A-26|9900004|BX01', '97|N-A-26|9900005|BX01', '97|N-A-26|9900006|BX01', '97|N-A-26|9999999|BX01', null, 'no-es-llave'];
      const m = await leerQuienEscribio(trx, T, llaves);

      // A. CONTROL
      ok(m.get('97|N-A-26|9900001|BX01')?.quien === 'suite', 'A. el documento firmado SUITE lo escribió la Suite', m.get('97|N-A-26|9900001|BX01'));
      ok(m.get('97|N-A-26|9900001|BX01')?.capturado === '2026-12-02', 'A. con su fecha de captura');
      ok(m.get('97|N-A-26|9900002|BX01')?.quien === 'persona', 'A. el tecleado por una persona es «persona»', m.get('97|N-A-26|9900002|BX01'));
      ok(m.get('97|N-A-26|9900002|BX01')?.capturado === '2026-12-05', 'A. con su fecha de captura (la de la persona)');
      // B. Lo no legible no se adivina
      ok(!m.has('97|N-A-26|9900003|BX01'), 'B. pierna sin cabecera: sin autoría (no «persona»)');
      ok(!m.has('97|N-A-26|9999999|BX01'), 'B. sin pierna: sin autoría');
      ok(!m.has('97|N-A-26|9900006|BX01'), 'B. cabecera con el capturista en blanco: sin autoría (no «persona»)');
      // C. NEGATIVA: otro tenant
      ok(!m.has('97|N-A-26|9900004|BX01'), 'C. NEGATIVA: la pierna de otro tenant no se lee');
      // D. NEGATIVA: llave física exacta
      ok(!m.has('97|N-A-26|9900005|BX01'), 'D. NEGATIVA: la cabecera de otra sucursal no se toma por la de la pierna');
      ok(m.size === 2, 'sólo las dos llaves medidas están en el mapa', [...m.keys()]);
      // E. Sin llaves
      const vacio = await leerQuienEscribio(trx, T, [null, undefined, 'x|y']);
      ok(vacio.size === 0, 'E. sin llaves válidas: mapa vacío');

      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) { fail++; console.log('  ✗ la prueba reventó:', e.message); }
  }
  const quedo = (await knex('analytics.bank_movement_legs').where('sucursal', '97').whereIn('folio', ['9900001', '9900002']).count('* as n'))[0].n;
  ok(Number(quedo) === 0, 'la transacción se revirtió: no quedó nada');
  await knex.destroy();
  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : nm ? 2 : 0);
})();
