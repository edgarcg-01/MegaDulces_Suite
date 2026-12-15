/* eslint-disable no-console */
/**
 * `[ALC.10.2f]` — Candado del nombre de una clave de Kepler en los depósitos de cobranza.
 *
 * Un depósito del banco no dice de qué sucursal es, así que el nombre del cliente declarado se busca por
 * la clave sola, y la misma clave vive en varias bases. Antes era `LIMIT 1` sin orden. Medido en prod el
 * 2026-12-08: 166 claves tienen más de un nombre entre bases. La regla, con su prueba negativa cada parte:
 *
 *  1. Una ficha con nombre gana a una ficha sin nombre.
 *  2. Una ficha que no es «NO USAR» gana a una «NO USAR», aunque ésta tenga RFC.
 *  3. Una ficha con RFC gana a una sin RFC, y **sin RFC es vacío**: Kepler nunca lo deja nulo (0 de
 *     24,647 fichas con c10 nulo, 703 con c10 vacío). Mirar sólo `IS NOT NULL` no distingue nada.
 *  4. Si empatan, la sucursal menor.
 *  5. Una clave que sólo existe como «NO USAR» sigue existiendo (la declaración la valida).
 *
 * Carga el SQL del PRODUCTO (`nombre-de-la-clave.ts`, transpilado aquí) y lo corre en las dos formas en
 * que lo usa el servicio: dentro de un LATERAL (la lista) y con un parámetro (al declarar).
 *
 * ⛔ Datos SINTÉTICOS (claves `ZTA10F-…`), dentro de UNA transacción que termina en ROLLBACK. Escribe,
 * así que pasa por `assertSafeTarget`: con el `.env` apuntando a prod, aborta.
 */
'use strict';

const path = require('path');
const fs = require('fs');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); }
catch { /* en el CI la URL viene del entorno */ }
const URL = process.env.DATABASE_URL_NEW;
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-alc10-2f-nombre-de-la-clave', { url: URL });
const { Client } = require('pg');

let pass = 0, fail = 0, nm = 0;
const ok = (c, m, extra) => {
  if (c) { pass++; console.log('  ✓', m); }
  else { fail++; console.log('  ✗', m, extra !== undefined ? JSON.stringify(extra) : ''); }
};
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

// El SQL del producto, del fuente real: si el módulo cambia, este candado mide el módulo nuevo.
let nombreDeLaClaveSql;
try {
  const ts = require('typescript');
  const src = fs.readFileSync(path.join(__dirname, '../../libs/finance/src/lib/collection-deposits/nombre-de-la-clave.ts'), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  new Function('exports', 'module', 'require', js)(mod.exports, mod, require);
  nombreDeLaClaveSql = mod.exports.nombreDeLaClaveSql;
} catch (e) {
  console.log('  ✗ no se pudo cargar el módulo del producto:', e.message);
  process.exit(1);
}

// [sucursal, clave, nombre, rfc]. Se insertan en este orden a propósito: la primera fila que encuentra
// un LIMIT sin orden es la equivocada en cada caso. Sin RFC = vacío, como en Kepler.
const KDUD = [
  ['00', 'ZTA10F-1', '', ''],                                  // 1: sin nombre → al final
  ['01', 'ZTA10F-1', 'NO USAR ZTA10F UNO', 'QQQF990101AA1'],   // 1: NO USAR, aunque traiga RFC → después
  ['02', 'ZTA10F-1', 'ZTA10F UNO SIN RFC', ''],                // 1: sin RFC → pierde contra la 03
  ['03', 'ZTA10F-1', 'ZTA10F UNO CON RFC', 'QQQF990101AA2'],   // 1: GANA
  ['05', 'ZTA10F-2', 'ZTA10F DOS CINCO', ''],                  // 2: empatan → sucursal menor
  ['04', 'ZTA10F-2', 'ZTA10F DOS CUATRO', ''],                 // 2: GANA
  ['01', 'ZTA10F-3', 'NO USAR ZTA10F TRES', ''],               // 3: sólo existe como NO USAR → sigue existiendo
  ['00', 'ZTA10F-5', '   ', 'QQQF990101AA3'],                  // 5: nombre en blanco con RFC → pierde
  ['01', 'ZTA10F-5', 'ZTA10F CINCO', ''],                      // 5: GANA
  ['02', 'ZTA10F-4  ', 'ZTA10F CUATRO', ''],                   // 4: la clave con espacios de Kepler
];
const ESPERADO = [
  ['ZTA10F-1', 'ZTA10F UNO CON RFC', 'regla_rfc', 'con nombre, no «NO USAR», y con RFC: gana la 03 aunque esté al final'],
  ['ZTA10F-2', 'ZTA10F DOS CUATRO', 'regla_sucursal', 'empatan en todo: gana la sucursal menor'],
  ['ZTA10F-3', 'NO USAR ZTA10F TRES', 'no_usar_existe', 'la clave que sólo existe como «NO USAR» sigue existiendo'],
  ['ZTA10F-5', 'ZTA10F CINCO', 'regla_nombre', 'un nombre en blanco pierde aunque traiga RFC'],
  ['  ZTA10F-4', 'ZTA10F CUATRO', 'espacios', 'la clave se compara sin los espacios de Kepler'],
  ['ZTA10F-NO', undefined, 'inexistente', 'una clave que no existe no da fila (la declaración la rechaza)'],
];

/** Corre la regla en las dos formas del servicio y devuelve { id: [nombreLista, nombreParametro] }. */
async function leer(db, frag) {
  const out = {};
  const lista = (await db.query(`SELECT p.cl, n.nombre FROM unnest($1::text[]) AS p(cl)
                                   LEFT JOIN LATERAL (${frag('p.cl')}) n ON true`, [ESPERADO.map((e) => e[0])])).rows;
  for (const [clave, , id] of ESPERADO) {
    const enLista = lista.find((r) => r.cl === clave);
    const param = (await db.query(frag('$1'), [clave])).rows[0];
    out[id] = [enLista ? enLista.nombre : undefined, param ? param.nombre : undefined];
  }
  return out;
}

function comprobar(r) {
  return ESPERADO.map(([, esperado, id, msg]) => {
    const [lista, param] = r[id];
    // En la lista, «no existe» se ve como nombre nulo (LEFT JOIN); con parámetro, como ninguna fila.
    const okLista = esperado === undefined ? lista === null : lista === esperado;
    const okParam = param === esperado;
    return [id, okLista && okParam, `${msg} — lista: ${JSON.stringify(lista)}, al declarar: ${JSON.stringify(param)}`];
  });
}

(async () => {
  const db = new Client({ connectionString: URL, application_name: 'test-alc10-2f' });
  try { await db.connect(); }
  catch (e) { console.log(`  ·  NO MEDIDO — no se pudo conectar: ${e.message}`); process.exit(2); }

  const [t] = (await db.query(`SELECT to_regclass('kepler_ods.kdud') IS NOT NULL AS hay`)).rows;
  if (!t.hay) { noMedido('kepler_ods.kdud no existe en esta base'); await db.end(); process.exit(2); }
  const ajenas = (await db.query(`SELECT count(*)::int n FROM kepler_ods.kdud WHERE btrim(c2::text) LIKE 'ZTA10F-%'`)).rows[0];
  if (ajenas.n) { noMedido(`esta base ya trae ${ajenas.n} fila(s) con claves de la prueba`); await db.end(); process.exit(2); }

  await db.query('BEGIN');
  try {
    for (const [suc, clave, nombre, rfc] of KDUD) {
      await db.query('INSERT INTO kepler_ods.kdud (sucursal, c2, c3, c10) VALUES ($1, $2, $3, $4)', [suc, clave, nombre, rfc]);
    }

    console.log('\n[1] Cada caso, con el SQL del producto');
    for (const [, cond, msg] of comprobar(await leer(db, nombreDeLaClaveSql))) ok(cond, msg);

    console.log('\n[2] Prueba negativa: cada mutante pone rojo SU candado');
    const base = nombreDeLaClaveSql('X');
    const MUTANTES = [
      { id: 'regla_rfc', que: 'la regla vieja: LIMIT 1 sin orden',
        frag: (c) => `SELECT NULLIF(btrim(u.c3), '') AS nombre FROM kepler_ods.kdud u WHERE btrim(u.c2) = btrim(${c}) LIMIT 1` },
      { id: 'regla_rfc', que: 'RFC mirando sólo si es nulo (Kepler nunca lo deja nulo)',
        de: "(NULLIF(btrim(u.c10::text), '') IS NOT NULL) DESC", a: '(u.c10 IS NOT NULL) DESC' },
      { id: 'regla_rfc', que: 'sin poner las «NO USAR» al final',
        de: "(u.c3 ILIKE 'NO USAR%' OR u.c3 ILIKE 'NO USUAR%'),", a: '' },
      { id: 'regla_nombre', que: 'sin poner el nombre en blanco al final',
        de: "ORDER BY (NULLIF(btrim(u.c3), '') IS NULL),", a: 'ORDER BY' },
      { id: 'regla_sucursal', que: 'la sucursal MAYOR en vez de la menor',
        de: 'u.sucursal\n', a: 'u.sucursal DESC\n' },
      { id: 'no_usar_existe', que: 'descartar las «NO USAR» en vez de ponerlas al final',
        de: "WHERE btrim(u.c2) = btrim(X)", a: "WHERE btrim(u.c2) = btrim(X) AND u.c3 NOT ILIKE 'NO USAR%'" },
    ];
    for (const m of MUTANTES) {
      let frag = m.frag;
      if (!frag) {
        if (base.split(m.de).length !== 2) { ok(false, `el mutante «${m.que}» no encontró su texto: la regla cambió y la negativa ya no muerde`); continue; }
        frag = (c) => nombreDeLaClaveSql(c).split(m.de.replace(/X/g, c)).join(m.a.replace(/X/g, c));
      }
      const c = comprobar(await leer(db, frag)).find(([id]) => id === m.id);
      ok(c && c[1] === false, `mutante «${m.que}» → el candado «${m.id}» se pone ROJO`);
    }
  } finally {
    await db.query('ROLLBACK');
  }

  const [queda] = (await db.query(`SELECT count(*)::int n FROM kepler_ods.kdud WHERE btrim(c2::text) LIKE 'ZTA10F-%'`)).rows;
  ok(queda.n === 0, 'ROLLBACK real: no quedó ningún dato de la prueba');
  await db.end();

  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.stack || e.message); process.exit(1); });
