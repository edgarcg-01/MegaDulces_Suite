#!/usr/bin/env node
'use strict';
/**
 * `[LE4.E7]` — **La compuerta de la vigilancia: un detector que no puede ponerse rojo no es un
 * control, es un adorno.**
 *
 * El módulo de caja ya pagó esta lección: cinco tablas en cero que se leían como «todo bien»
 * cuando en realidad nadie las había encendido, y una cola de excepciones con renglones esperando
 * desde hace días sin destinatario. Por eso esta compuerta no mide que los detectores devuelvan
 * cero: mide que **puedan devolver otra cosa**, y que lo que encuentren **tenga a quién avisarle**.
 *
 * Revisa, sin tocar ninguna base (corre en cualquier máquina y en el CI):
 *
 *   1. Cada detector del catálogo tiene su función `vigila_*` y sale en `cashbook.vigilar()`.
 *   2. Cada detector declara **a qué rol** le avisa y en cuántos días (`finding_routing`).
 *   3. Cada función `vigila_*` reporta su **universo**: cuántas filas miró. Sin eso, «0 hallazgos»
 *      y «no miré nada» son indistinguibles.
 *   4. Cada detector pasa por `abrir_hallazgo`: una sola puerta, con dueño derivado.
 *   5. ⭐ Cada detector tiene, en la prueba contra base real, **un caso que lo pone en rojo**.
 *      Una prueba que sólo verifica que no hay hallazgos la pasa cualquier función que devuelva 0.
 *   6. ⛔ Ninguna función que lea `identity` nace bajo `SET LOCAL ROLE cashbook_owner`.
 *      *Cifra (2026-12-06): `cashbook_owner` NO tiene SELECT sobre `identity.users` ni sobre
 *      `identity.position_responsibilities`. Una SECURITY DEFINER suya que las leyera daría
 *      «permission denied» dentro de `close_day`, y la jornada no se podría cerrar. Las dos
 *      funciones de `cashbook` que ya leen `identity` tienen `owner = postgres` por esto mismo.*
 *
 * Uso:
 *   node scripts/check-vigilancia.js
 *   node scripts/check-vigilancia.js --self-test    # la prueba negativa de la compuerta
 */
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const MIGRACION = 'database/migrations-newdb/20261206145407_le4_e7_vigilancia_con_destinatario.js';
const PRUEBA = 'database/tests/test-newdb-cashbook-vigilancia.js';
const ORIGENES = 'database/migrations-newdb/20261206162741_le4_e7_origenes_de_hallazgo.js';

function leerRepo() {
  const textos = {};
  for (const r of [MIGRACION, PRUEBA, ORIGENES]) {
    const p = path.join(RAIZ, r);
    textos[r] = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
  }
  return textos;
}

/** Los detectores, leídos del catálogo de la migración — que es DATO, no un `switch`. */
function detectoresDe(mig) {
  const bloque = /const RUTEO = \[([\s\S]*?)\n\];/.exec(mig);
  if (!bloque) return [];
  const out = [];
  for (const m of bloque[1].matchAll(
    /source:\s*'([^']+)'\s*,\s*owner_role:\s*([A-Z_]+|'[^']*')\s*,\s*sla_days:\s*(\d+)/g)) {
    out.push({ source: m[1], owner_role: m[2], sla_days: Number(m[3]) });
  }
  return out;
}

function revisar(textos) {
  const hallazgos = [];
  const mig = textos[MIGRACION];
  const prueba = textos[PRUEBA];

  if (!mig) { hallazgos.push(`falta la migración ${MIGRACION}`); return hallazgos; }
  if (!prueba) { hallazgos.push(`falta la prueba ${PRUEBA}: un detector sin prueba negativa es una intención`); return hallazgos; }

  const detectores = detectoresDe(mig);
  if (detectores.length === 0) {
    hallazgos.push('el catálogo RUTEO está vacío o no se pudo leer: sin catálogo no hay a quién avisarle');
    return hallazgos;
  }

  for (const d of detectores) {
    // (2) ¿a quién le avisa?
    if (!d.owner_role || d.owner_role === "''") {
      hallazgos.push(`el detector «${d.source}» no declara owner_role: su rojo no tiene destinatario`);
    }
    // (1) ¿sale en el pase completo?
    if (!new RegExp(`detector\\s*:=\\s*'${d.source}'`).test(mig)) {
      hallazgos.push(`el detector «${d.source}» está en el catálogo pero NO sale en cashbook.vigilar(): nunca corre`);
    }
    // (5) ¿tiene un caso que lo pone en rojo?
    const enRojo = new RegExp(`${d.source}\\.abiertos\\s*===\\s*[1-9]|${d.source}\\.abiertos\\s*>\\s*0`).test(prueba);
    if (!enRojo) {
      hallazgos.push(`el detector «${d.source}» no tiene en la prueba un caso que lo ponga EN ROJO: `
        + 'una prueba que sólo ve 0 hallazgos la pasa cualquier función que devuelva 0');
    }
  }

  // (3) toda función vigila_* reporta su universo
  for (const m of mig.matchAll(/FUNCTION cashbook\.(vigila_[a-z_]+)\(([^)]*)\)/g)) {
    if (!/OUT universo/.test(m[2])) {
      hallazgos.push(`«cashbook.${m[1]}» no reporta universo: «0 hallazgos» y «no miré nada» se verían igual`);
    }
  }

  // (4) una sola puerta para abrir hallazgos
  const defs = [...mig.matchAll(/FUNCTION cashbook\.(vigila_[a-z_]+)\(/g)].map((m) => m[1]);
  for (const f of defs) {
    const cuerpo = mig.slice(mig.indexOf(`FUNCTION cashbook.${f}(`));
    const fin = cuerpo.indexOf('$fn$;');
    if (!/cashbook\.abrir_hallazgo\(/.test(cuerpo.slice(0, fin > 0 ? fin : 4000))) {
      hallazgos.push(`«cashbook.${f}» no pasa por abrir_hallazgo: se saltaría el dueño derivado y la idempotencia`);
    }
  }

  // (6) ninguna función que lea identity puede nacer con el rol dueño del esquema
  for (const m of mig.matchAll(/const ([A-Z_]+) = `([\s\S]*?)\n`;/g)) {
    if (!/\bidentity\./.test(m[2])) continue;
    // Sin regex: el nombre del bloque es texto plano y así no hay que escaparlo.
    const usos = []; const llamada = 'knex.raw(' + m[1] + ')';
    for (let i = mig.indexOf(llamada); i >= 0; i = mig.indexOf(llamada, i + 1)) usos.push({ index: i });
    if (usos.length === 0) {
      hallazgos.push(`el bloque «${m[1]}» lee identity pero no se aplica en ningún lado`);
      continue;
    }
    for (const u of usos) {
      const antes = mig.slice(0, u.index);
      const rol = antes.lastIndexOf('SET LOCAL ROLE cashbook_owner');
      const libre = Math.max(antes.lastIndexOf('RESET ROLE'), antes.lastIndexOf('exports.up'));
      if (rol > libre) {
        hallazgos.push(`«${m[1]}» lee identity y se aplica bajo SET LOCAL ROLE cashbook_owner: `
          + 'ese rol NO tiene SELECT sobre identity.users ni identity.position_responsibilities, '
          + 'y el permission denied saldría recién dentro de close_day, con la jornada trabada');
      }
    }
  }


  // (7) ⛔ cada detector del RUTEO tiene que estar admitido por el CHECK de cashbook.findings
  //     Cifra (2026-12-06): los cinco detectores entraron a prod con un CHECK que sólo admitía
  //     seis orígenes heredados. close_day llama a vigilar(), vigilar() levantaba la excepción y
  //     se llevaba la transacción: la jornada no se podía cerrar. Lo salvó que llevaba 40 días
  //     abierta. El vocabulario vive en dos lugares; esto es lo único que los mantiene de acuerdo.
  if (!textos[ORIGENES]) {
    hallazgos.push(`falta ${ORIGENES}: sin él, abrir un hallazgo de los cinco detectores rompe close_day`);
  } else {
    const texto = textos[ORIGENES];
    const bloque = /const DETECTORES = \[([^\]]*)\]/.exec(texto);
    const admitidos = bloque ? [...bloque[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]) : [];
    for (const d of detectores) {
      if (!admitidos.includes(d.source)) {
        hallazgos.push(`el detector «${d.source}» no está admitido por el CHECK cashbook_hallazgo_origen `
          + `(${ORIGENES}): abrir su hallazgo levantaría una excepción dentro de close_day y la `
          + 'jornada no se podría cerrar');
      }
    }
  }
  // el control positivo de la propia prueba: tiene que haber un caso limpio
  if (!/abiertos === 0/.test(prueba)) {
    hallazgos.push('la prueba no tiene control negativo (un libro sano con 0 hallazgos): '
      + 'sin él, un detector que siempre dispara también pasaría');
  }
  if (!/universo > 0/.test(prueba)) {
    hallazgos.push('la prueba no verifica que el detector MIRÓ algo (universo > 0) en el caso limpio');
  }

  return hallazgos;
}

// ── La prueba negativa de la compuerta ────────────────────────────────────────────────────────
function selfTest() {
  let fallas = 0;
  const caso = (ok, msg) => { if (ok) console.log('  ✓ ' + msg); else { console.error('  ✖ ' + msg); fallas++; } };
  const textos = leerRepo();
  const base = revisar(textos);
  caso(base.length === 0, `el repo tal cual pasa (${base.length} hallazgo(s)${base.length ? ': ' + base[0] : ''})`);

  const mut = (desc, cambiar, espera) => {
    const t = { ...textos };
    cambiar(t);
    const r = revisar(t);
    caso(r.some((x) => espera.test(x)), `${desc} → rojo`);
  };

  mut('un detector que no sale del pase completo',
    (t) => { t[MIGRACION] = t[MIGRACION].replace("detector := 'suspenso_con_saldo'", "detector := 'otro_nombre'"); },
    /suspenso_con_saldo.*NO sale en cashbook\.vigilar/);
  mut('un detector sin caso en rojo en la prueba',
    (t) => { t[PRUEBA] = t[PRUEBA].replace(/hueco_externo\.abiertos === [1-9]/g, 'hueco_externo.abiertos === 0'); },
    /hueco_externo.*EN ROJO/);
  mut('una función que no reporta universo',
    (t) => { t[MIGRACION] = t[MIGRACION].replace('FUNCTION cashbook.vigila_cadena(OUT universo bigint, OUT abiertos integer)',
      'FUNCTION cashbook.vigila_cadena(OUT abiertos integer)'); },
    /vigila_cadena.*universo/);
  mut('un detector que se salta abrir_hallazgo',
    (t) => { t[MIGRACION] = t[MIGRACION].replace(/abiertos := abiertos \+ cashbook\.abrir_hallazgo\(\s*\n?\s*'cashbook', 'hueco_externo'/,
      "abiertos := abiertos + 0; -- ('cashbook', 'hueco_externo'"); },
    /vigila_hueco_externo.*abrir_hallazgo/);
  mut('una función que lee identity nace bajo el rol dueño del esquema',
    (t) => {
      t[MIGRACION] = t[MIGRACION].replace(
        'await knex.raw(`RESET ROLE`);\n  await knex.raw(DUENO_DE);',
        'await knex.raw(DUENO_DE);');
    },
    /DUENO_DE.*identity.*SET LOCAL ROLE cashbook_owner/);
  mut('un detector que el CHECK de cashbook.findings no admite',
    (t) => { t[ORIGENES] = t[ORIGENES].replace("'hueco_externo',", ''); },
    /hueco_externo.*cashbook_hallazgo_origen/);
  mut('se borra la migración que ensancha el CHECK',
    (t) => { t[ORIGENES] = null; },
    /rompe close_day/);
  mut('la prueba se queda sin control negativo',
    (t) => { t[PRUEBA] = t[PRUEBA].replace(/abiertos === 0/g, 'abiertos >= 0'); },
    /control negativo/);
  mut('se borra la prueba entera',
    (t) => { t[PRUEBA] = null; },
    /un detector sin prueba negativa es una intención/);

  if (fallas) { console.error(`\n✖ self-test: ${fallas} caso(s) fallaron — la compuerta no sirve.`); process.exit(1); }
  console.log('\n✓ self-test: la compuerta marca lo que debe y deja pasar lo que debe.');
}

// ── Entrada ───────────────────────────────────────────────────────────────────────────────────
if (process.argv.includes('--self-test')) { selfTest(); process.exit(0); }

const hallazgos = revisar(leerRepo());
if (hallazgos.length) {
  console.error('\n✖ check:vigilancia — un detector que no puede ponerse rojo no es un control:\n');
  for (const h of hallazgos) console.error('  • ' + h);
  console.error('');
  process.exit(1);
}
const n = detectoresDe(leerRepo()[MIGRACION]).length;
console.log(`✓ check:vigilancia — los ${n} detectores salen en el pase, reportan su universo, `
  + 'pasan por una sola puerta con dueño derivado, y cada uno tiene un caso que lo pone en rojo.');
