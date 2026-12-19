#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * `[PROC.4]` — **Un item del tracker no puede aparecer dos veces.**
 *
 * ── El defecto, medido el 2026-12-18 ────────────────────────────────────────────────────────
 *
 * `01_TRACKER_PROGRESO.md` tenía **49 ids ocupados dos o más veces**, sobre 2,727 items. Y
 * ninguno de los pares era idéntico: cada uno eran **dos versiones del MISMO renglón**, una
 * vieja y una nueva, conviviendo. Ejemplos de ese día:
 *
 *   · `[PQ.3.5]`   → una decía «sin validación visual en prod» y la otra «`/api/health` lo sirve»
 *   · `[UB.RF.22]` → idénticas salvo un dígito: `0` contra `1`
 *   · `[SM.33]`    → una citaba GOTCHAS §43/§44 y la otra §44/§45
 *   · `[ALC.7.13]` → **cuatro** versiones, de 1,553 a 4,653 caracteres
 *
 * ⭐ La causa no es que alguien elija mal un número: es **`merge=union`**. El tracker lo lleva a
 * propósito (`.gitattributes`), para que ocho sesiones escribiendo el mismo día no se peleen por
 * conflictos. Pero union no fusiona un renglón: cuando dos sesiones editan EL MISMO renglón,
 * conserva **los dos**, y el viejo queda ahí para siempre.
 *
 * ⛔ Eso no es cosmético. Un renglón dice el estado de un item, y con dos versiones el tablero
 * afirma dos cosas a la vez: el `[PQ.3.5]` de arriba estaba, al mismo tiempo, verificado en prod
 * y sin validación visual. Quien lee el tracker para decidir no tiene manera de saber cuál vale.
 *
 * ── Por qué el arreglo SÍ es local (a diferencia de `check-adr-duplicados`) ──────────────────
 *
 * Un ADR duplicado son dos decisiones DISTINTAS con el mismo número: arreglarlo obliga a
 * renumerar una y a corregir los 40+ archivos que la citan. Acá no: el id es el mismo item, y
 * sobra una versión del renglón. **Borrar la superada no rompe ninguna cita**, porque el id
 * sigue existiendo — una vez. Por eso esta compuerta nace con `HEREDADOS` vacío.
 *
 * ── Qué hace ────────────────────────────────────────────────────────────────────────────────
 *
 * Falla si un id de item aparece más de una vez sin estar en `HEREDADOS`. Es un trinquete: la
 * lista no crece, y se encoge sola cuando alguien limpia un caso.
 *
 *     node scripts/check-tracker-duplicados.js
 *     node scripts/check-tracker-duplicados.js --self-test   # la prueba negativa
 */
'use strict';

const fs = require('fs');
const path = require('path');

const DOC = path.join(__dirname, '..', 'docs', 'IMPLEMENTACION', '01_TRACKER_PROGRESO.md');

/**
 * Los duplicados que ya existían al poner la compuerta, declarados en
 * `check-tracker-duplicados.deuda.json` con su motivo. **No crecen**: la compuerta sólo frena lo
 * NUEVO. Se encogen cuando alguien resuelve uno, y entonces esta compuerta avisa de que sobra.
 *
 * ⛔ No se limpiaron los 43 de un saque, y el motivo está medido: **no son un solo fenómeno**.
 * En `[PGP.157]` y en `[ICR.PB.2]` los dos renglones son items DISTINTOS con el mismo id (restos
 * de centavos contra anticipo en efectivo), que se arregla renumerando y tocando las citas. Y en
 * `[PGP.230]` el renglón que git daba por más reciente era el **vacío** (`⬜`, 98 caracteres) y
 * el superado era el **cerrado** (`✅`, 1,300): elegir por fecha habría borrado el trabajo.
 * Cuál renglón vale lo decide quien es dueño de esa fase, no una compuerta.
 */
const DEUDA = path.join(__dirname, 'check-tracker-duplicados.deuda.json');

function heredados() {
  if (!fs.existsSync(DEUDA)) return new Map();
  const j = JSON.parse(fs.readFileSync(DEUDA, 'utf8'));
  return new Map(Object.entries(j.ids || {}));
}

/** Un renglón de item: `  - [x] **[PQ.3.5]** …` — el id es lo que va entre `**[` y `]**`. */
const RE_ITEM = /^\s*- \[.\] \*\*\[([A-Z0-9][A-Za-z0-9._+-]*)\]\*\*/;

/**
 * Cuenta los ids de item de un texto. Separada de `main` para que el self-test la ejerza.
 *
 * ⛔ Salta lo que está dentro de un bloque de código cercado: la sección «Convención» del tracker
 * enseña el formato con `- [ ] **[A.X.N]** ⬜ Descripción del item` y su versión cerrada, y los
 * dos renglones son EJEMPLOS. Contarlos marcaba `[A.X.N]` como item duplicado — un rojo por algo
 * que está bien escrito. Se midió el 2026-12-18, al estrenar la compuerta.
 */
function contar(txt) {
  const cuenta = new Map();
  const lineas = txt.split('\n');
  let enBloque = false;
  for (let i = 0; i < lineas.length; i++) {
    if (/^\s*(```|~~~)/.test(lineas[i])) { enBloque = !enBloque; continue; }
    if (enBloque) continue;
    const m = RE_ITEM.exec(lineas[i]);
    if (!m) continue;
    if (!cuenta.has(m[1])) cuenta.set(m[1], []);
    cuenta.get(m[1]).push(i + 1);
  }
  return cuenta;
}

/** Los duplicados de verdad: id → renglones donde aparece. */
function duplicados(cuenta) {
  return [...cuenta.entries()].filter(([, ls]) => ls.length > 1);
}

/**
 * La prueba negativa: con un duplicado metido a propósito, `duplicados()` TIENE que verlo; y
 * sobre un texto limpio, TIENE que no ver nada. Sin las dos mitades, un contador que siempre
 * devuelve vacío pasaría por bueno.
 */
function selfTest() {
  const limpio = ['  - [x] **[AA.1]** ✅ uno', '  - [ ] **[AA.2]** ⬜ dos'].join('\n');
  const sucio = `${limpio}\n  - [ ] **[AA.1]** 🧪 uno otra vez`;

  const fallas = [];
  if (contar(limpio).size !== 2) fallas.push(`control positivo: esperaba 2 ids en el texto limpio, conté ${contar(limpio).size}`);
  if (duplicados(contar(limpio)).length !== 0) fallas.push('control negativo: vio un duplicado donde no hay ninguno');
  const d = duplicados(contar(sucio));
  if (d.length !== 1) fallas.push(`prueba negativa: con [AA.1] repetido esperaba 1 duplicado, vi ${d.length}`);
  else if (d[0][1].join(',') !== '1,3') fallas.push(`prueba negativa: esperaba los renglones 1,3 y dio ${d[0][1].join(',')}`);

  // Un ejemplo dentro de un bloque de código NO es un item: si se cuenta, [AA.1] parece duplicado.
  const conEjemplo = `${limpio}\n\`\`\`\n  - [ ] **[AA.1]** ⬜ así se escribe un item\n\`\`\``;
  if (duplicados(contar(conEjemplo)).length !== 0) fallas.push('un ejemplo dentro de ``` se contó como item duplicado');
  if (contar(conEjemplo).size !== 2) fallas.push(`con un bloque de código esperaba 2 ids, conté ${contar(conEjemplo).size}`);

  if (fallas.length) {
    console.error('⛔ SELF-TEST EN ROJO — la compuerta no mide lo que dice medir:');
    for (const f of fallas) console.error(`   · ${f}`);
    process.exit(1);
  }
  console.log('✓ self-test: ve un duplicado cuando lo hay, y no lo ve cuando no lo hay.');
}

function main() {
  if (process.argv.includes('--self-test')) return selfTest();

  if (!fs.existsSync(DOC)) {
    console.error(`⛔ no está ${path.relative(process.cwd(), DOC)} — la compuerta no puede medir. FRENA.`);
    process.exit(1);
  }
  const txt = fs.readFileSync(DOC, 'utf8');
  const cuenta = contar(txt);

  // Control: si no reconoce ni un item, cambió el formato del documento. Callar sería peor.
  if (cuenta.size === 0) {
    console.error('⛔ cero renglones de item reconocidos: o cambió el formato del tracker o se leyó mal. FRENA.');
    process.exit(1);
  }

  const HEREDADOS = heredados();
  const dup = duplicados(cuenta);
  const nuevos = dup.filter(([id]) => !HEREDADOS.has(id));
  const curados = [...HEREDADOS.keys()].filter((id) => !dup.some(([k]) => k === id)).sort();

  console.log(`  ${cuenta.size} items en el tracker`);

  if (curados.length) {
    console.log(`\n  ⭐ ya no están duplicados (sacalos de HEREDADOS en este archivo): ${curados.join(', ')}`);
  }

  if (nuevos.length) {
    console.error(`\n⛔ ITEM DUPLICADO EN EL TRACKER — ${nuevos.length} id(s) con más de un renglón:`);
    for (const [id, ls] of nuevos.slice(0, 12)) {
      console.error(`\n   [${id}] en los renglones ${ls.join(', ')}:`);
      const lineas = txt.split('\n');
      for (const n of ls) console.error(`     ${String(n).padStart(6)}: ${lineas[n - 1].trim().slice(0, 100)}`);
    }
    if (nuevos.length > 12) console.error(`\n   …y ${nuevos.length - 12} más.`);
    console.error('\n   Suele dejarlo `merge=union` al fusionar DOS ediciones del mismo renglón: quedan');
    console.error('   la vieja y la nueva, y el tablero afirma dos estados del mismo item a la vez.');
    console.error('\n   ⛔ LEÉ LOS DOS RENGLONES antes de borrar: no todos son ese caso.');
    console.error('      · Si son el MISMO item, conservá el vigente y borrá el superado. El id queda');
    console.error('        una vez, así que ninguna cita se rompe.');
    console.error('      · Si son items DISTINTOS con el mismo id, hay que renumerar uno y corregir');
    console.error('        a quien lo cite (pasa: [PGP.157] eran restos de centavos y anticipo en efectivo).');
    console.error('\n   ⚠️ NO elijas por fecha. `git log -S` marca el commit donde cambió el número de');
    console.error('      ocurrencias — también uno que BORRÓ la línea en otro lado—, así que señala la');
    console.error('      versión equivocada. Medido en [PGP.230]: daba por más reciente el renglón vacío');
    console.error('      (⬜, 98 caracteres) sobre el cerrado (✅, 1,300). Lo que manda es el contenido.');
    process.exit(1);
  }

  if (dup.length) {
    console.log(`\n  ${dup.length} duplicado(s) HEREDADO(S), declarados — no crecen:`);
    for (const [id] of dup) console.log(`     [${id}]: ${HEREDADOS.get(id)}`);
  }
  console.log('\n✓ ningún item del tracker duplicado.');
}

main();
