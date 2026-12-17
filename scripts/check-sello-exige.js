#!/usr/bin/env node
/**
 * `[MET.PRECEDENTE.13]` (ADR-134 D5) **El sello exige la batería del inventario: lo rojo no llega a prod.**
 *
 * `sellar` mueve `ci-green`, y `ci-green` es lo único que el vigía despliega. Hasta el 2026-12-09 dependía sólo
 * de `build` + `secret-scan`: la batería «Inventario contra Postgres real» terminó en rojo en 51 de las 83
 * corridas de `main` del 7 al 9 de diciembre, y todo eso llegó a producción igual, con el inventario de una
 * sucursal en curso. Esta compuerta lee `ci.yml` y exige:
 *
 *   1. `sellar` necesita `build`, `secret-scan` y `pruebas-inventario`, y no corre si alguno falla;
 *   2. ni el job de la batería ni su paso «La compuerta del inventario» llevan `continue-on-error`;
 *   3. ese paso corre `check-pruebas-del-inventario.js`, no termina en `|| true` y, como entuba a `tee`, lleva
 *      `shell: bash` (sin él GitHub usa `bash -e` sin `pipefail` y el código que cuenta es el de `tee`, siempre 0:
 *      así estuvo en verde con 19 saltadas y rojas el job que esta compuerta protege).
 *   4. `[ICR.R6b]` (D47) lo mismo para la ESCALA del inventario (`escala-inventario`): en el `needs` del sello, sin
 *      `continue-on-error`, y su paso «La compuerta de la escala» corre la compuerta con `--parcial`, sin `|| true` y
 *      con `shell: bash`; su paso «¿Hay algo del inventario sin sellar?» lo decide `escala-del-inventario.js`.
 *   5. `[ICR.R6a]` (D44) lo mismo para las PANTALLAS del inventario (`e2e-inventario`), SALVO el `needs` del sello
 *      —del que salieron el 2026-12-16, decisión de Edgar, ver abajo—: sin `continue-on-error`, y su paso «La
 *      compuerta de las pantallas» corre la compuerta con `--playwright` y su lista de deuda, sin `|| true` y
 *      con `shell: bash`; su decisión la toma `escala-del-inventario.js --pantallas`.
 *
 * ⚠️ **Por qué las pantallas ya no deciden** (2026-12-16, Edgar). Medido sobre dos corridas de `main` que ejercen
 * el MISMO código —entre `0a36fe118` y `3df165627` sólo cambian un `.spec.ts`, que `apps/view/tsconfig.app.json`
 * excluye del bundle, y un JSON de `scripts/`—: 149 pruebas las dos veces, 71 verdes → ROJO, 70 verdes → VERDE.
 * La corrida con MÁS pruebas pasando es la que frenó el sello, porque la compuerta no mide que el inventario
 * funcione: mide que la lista de deuda esté al día, y se pone roja cuando una prueba declarada rota empieza a
 * funcionar. El job sigue corriendo y avisando; vuelve al `needs` cuando dos corridas del mismo commit den el
 * mismo resultado. Hasta entonces, lo rojo de las pantallas llega a prod y hay que mirarlo a mano.
 *
 * Corre dentro de `build`, que el sello ya exige: si alguien saca la batería del `needs`, lo que se pone rojo es
 * justo lo que frena el sello. Sin dependencias (el YAML se lee como texto: sólo dos bloques, con su sangría).
 *
 *   node scripts/check-sello-exige.js [ruta/a/ci.yml]
 *   node scripts/check-sello-exige.js --self        # prueba negativa: cada regla se rompe a propósito
 */
const fs = require('fs');
const path = require('path');

const CI = path.join(__dirname, '..', '.github', 'workflows', 'ci.yml');
const EXIGE = ['build', 'secret-scan', 'pruebas-inventario', 'escala-inventario'];

function bloque(lineas, job) {
  const i = lineas.findIndex((l) => l === `  ${job}:`);
  if (i < 0) return null;
  let j = i + 1;
  while (j < lineas.length && !/^ {0,2}\S/.test(lineas[j])) j++;
  return lineas.slice(i, j);
}

function needsDe(b) {
  const k = b.findIndex((x) => /^ {4}needs:/.test(x));
  if (k < 0) return [];
  if (b[k].includes('[')) return b[k].replace(/^[^[]*\[/, '').replace(/\].*$/, '').split(',').map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (let m = k + 1; m < b.length && /^ {6}- /.test(b[m]); m++) out.push(b[m].replace(/^ {6}- /, '').trim());
  return out;
}

function revisar(texto) {
  const lineas = texto.split(/\r?\n/);
  const errores = [];
  const sellar = bloque(lineas, 'sellar');
  if (!sellar) errores.push('⛔ no hay job `sellar`');
  else {
    const needs = needsDe(sellar);
    for (const n of EXIGE) if (!needs.includes(n)) errores.push(`⛔ \`sellar\` no necesita \`${n}\`: su rojo llega a prod (needs: ${needs.join(', ') || 'nada'})`);
    const si = sellar.find((x) => /^ {4}if:/.test(x)) || '';
    if (/always\(\)|failure\(\)|cancelled\(\)/.test(si)) errores.push(`⛔ \`sellar\` corre aunque falle lo que necesita: ${si.trim()}`);
  }
  const inv = bloque(lineas, 'pruebas-inventario');
  if (!inv) errores.push('⛔ no hay job `pruebas-inventario`');
  else {
    if (inv.some((x) => /^\s*continue-on-error:\s*(true|\$\{\{)/.test(x))) errores.push('⛔ `pruebas-inventario` lleva continue-on-error: su rojo no frenaría el sello');
    const k = inv.findIndex((x) => /^ {6}- name: La compuerta del inventario\s*$/.test(x));
    if (k < 0) errores.push('⛔ falta el paso «La compuerta del inventario»: sin él, el job no lee el reporte de vitest');
    else {
      const paso = [inv[k]];
      for (let m = k + 1; m < inv.length && !/^ {6}- /.test(inv[m]); m++) paso.push(inv[m]);
      const t = paso.filter((x) => !/^\s*#/.test(x)).join('\n');
      if (!/check-pruebas-del-inventario\.js/.test(t)) errores.push('⛔ el paso de la compuerta no corre check-pruebas-del-inventario.js');
      if (/\|\|\s*(true|:)\s*$/m.test(t)) errores.push('⛔ el paso de la compuerta del inventario termina en `|| true`: su rojo no cuenta');
      if (/\|\s*tee\b/.test(t) && !/^ {8}shell:\s*bash\s*$/m.test(t)) errores.push('⛔ el paso de la compuerta entuba a `tee` sin `shell: bash`: el código que cuenta sería el de `tee`');
    }
  }
  // `[ICR.R6b]` (D47) La escala del inventario: mismo trato que la batería.
  const esc = bloque(lineas, 'escala-inventario');
  if (!esc) errores.push('⛔ no hay job `escala-inventario`');
  else {
    if (esc.some((x) => /^\s*continue-on-error:\s*(true|\$\{\{)/.test(x))) errores.push('⛔ `escala-inventario` lleva continue-on-error: su rojo no frenaría el sello');
    const pasoDe = (re) => {
      const k = esc.findIndex((x) => re.test(x));
      if (k < 0) return null;
      const paso = [esc[k]];
      for (let m = k + 1; m < esc.length && !/^ {6}- /.test(esc[m]); m++) paso.push(esc[m]);
      return paso.filter((x) => !/^\s*#/.test(x)).join('\n');
    };
    const t = pasoDe(/^ {6}- name: La compuerta de la escala\s*$/);
    if (t === null) errores.push('⛔ falta el paso «La compuerta de la escala»: sin él, el job no lee el reporte de vitest');
    else {
      if (!/check-pruebas-del-inventario\.js[^\n]*--parcial/.test(t)) errores.push('⛔ el paso de la compuerta de la escala no corre check-pruebas-del-inventario.js --parcial');
      if (/\|\|\s*(true|:)\s*$/m.test(t)) errores.push('⛔ el paso de la compuerta de la escala termina en `|| true`: su rojo no cuenta');
      if (/\|\s*tee\b/.test(t) && !/^ {8}shell:\s*bash\s*$/m.test(t)) errores.push('⛔ el paso de la compuerta de la escala entuba a `tee` sin `shell: bash`');
    }
    const d = pasoDe(/^ {6}- name: ¿Hay algo del inventario sin sellar\?\s*$/);
    if (d === null || !/escala-del-inventario\.js --compare/.test(d)) errores.push('⛔ la escala no decide con escala-del-inventario.js --compare: no se sabe cuándo mide');
  }
  // `[ICR.R6a]` (D44) Las pantallas del inventario: mismo trato que la escala.
  const e2e = bloque(lineas, 'e2e-inventario');
  if (!e2e) errores.push('⛔ no hay job `e2e-inventario`');
  else {
    if (e2e.some((x) => /^\s*continue-on-error:\s*(true|\$\{\{)/.test(x))) errores.push('⛔ `e2e-inventario` lleva continue-on-error: su rojo no frenaría el sello');
    const pasoDe = (re) => {
      const k = e2e.findIndex((x) => re.test(x));
      if (k < 0) return null;
      const paso = [e2e[k]];
      for (let m = k + 1; m < e2e.length && !/^ {6}- /.test(e2e[m]); m++) paso.push(e2e[m]);
      return paso.filter((x) => !/^\s*#/.test(x)).join('\n');
    };
    const t = pasoDe(/^ {6}- name: La compuerta de las pantallas\s*$/);
    if (t === null) errores.push('⛔ falta el paso «La compuerta de las pantallas»: sin él, el job no lee el reporte de playwright');
    else {
      if (!/check-pruebas-del-inventario\.js[^\n]*--playwright[^\n]*--deuda scripts\/check-e2e-del-inventario\.deuda\.json/.test(t)) errores.push('⛔ el paso de la compuerta de las pantallas no corre check-pruebas-del-inventario.js --playwright con su deuda');
      if (/\|\|\s*(true|:)\s*$/m.test(t)) errores.push('⛔ el paso de la compuerta de las pantallas termina en `|| true`: su rojo no cuenta');
      if (/\|\s*tee\b/.test(t) && !/^ {8}shell:\s*bash\s*$/m.test(t)) errores.push('⛔ el paso de la compuerta de las pantallas entuba a `tee` sin `shell: bash`');
    }
    const d = pasoDe(/^ {6}- name: ¿Hay algo de las pantallas del inventario sin sellar\?\s*$/);
    if (d === null || !/escala-del-inventario\.js --pantallas --compare/.test(d)) errores.push('⛔ las pantallas no deciden con escala-del-inventario.js --pantallas --compare: no se sabe cuándo miden');
  }
  // `[AUD-UI.14]` (2026-12-14) Un TS2339 DENTRO de una plantilla de Angular no lo ve ni `tsc`,
  // ni `check:templates`, ni `check:pantalla`: solo `ngc`. Esa compuerta existia y corria, pero
  // en `verify`, que no esta en el `needs:` del sello y encima lleva `continue-on-error`.
  // Medido: nombro `comercial-customers.component.ts:162` en CUATRO commits seguidos y TRES de
  // ellos movieron `ci-green` igual. Ahora vive en `build`, y esto vigila que siga ahi.
  const bld = bloque(lineas, 'build');
  if (!bld) errores.push('⛔ no hay job `build`');
  else {
    if (bld.some((x) => /^\s*continue-on-error:\s*(true|\$\{\{)/.test(x))) errores.push('⛔ `build` lleva continue-on-error: su rojo no frenaría el sello');
    const k = bld.findIndex((x) => /^ {6}- name: Tipos dentro de plantillas Angular/.test(x));
    if (k < 0) errores.push('⛔ falta el paso «Tipos dentro de plantillas Angular» en `build`: una plantilla rota sellaría igual');
    else {
      const paso = [bld[k]];
      for (let m = k + 1; m < bld.length && !/^ {6}- /.test(bld[m]); m++) paso.push(bld[m]);
      const t = paso.filter((x) => !/^\s*#/.test(x)).join('\n');
      if (!/check-template-types\.js/.test(t)) errores.push('⛔ el paso de plantillas no corre check-template-types.js');
      if (/\|\|\s*(true|:)\s*$/m.test(t)) errores.push('⛔ el paso de plantillas termina en `|| true`: su rojo no cuenta');
      if (/^ {8}continue-on-error:\s*true/m.test(t)) errores.push('⛔ el paso de plantillas lleva continue-on-error: su rojo no cuenta');
    }
  }
  return errores;
}

function autoprueba() {
  // `[AUD-UI.14]` Las mutaciones de abajo estan escritas con `\n`, y en Windows el arbol tiene el
  // ci.yml en CRLF (git lo normaliza a LF al commitear, asi que en el CI coincide). Sin esta
  // linea, en la maquina de un dev las 6 mutaciones no encontraban su objetivo y la prueba
  // negativa se volvia inservible justo donde se la corre a mano. `revisar()` ya es indiferente:
  // parte con /\r?\n/.
  const real = fs.readFileSync(CI, 'utf8').replace(/\r\n/g, '\n');
  const casos = [
    ['CONTROL: el ci.yml de hoy', (t) => t, 0],
    ['sin la batería en el needs del sello', (t) => t.replace(/(\n  sellar:\n(?: {4}.*\n)*? {4}needs: \[)([^\]]*)\]/, (_, a, b) => `${a}${b.split(',').map((s) => s.trim()).filter((s) => s !== 'pruebas-inventario').join(', ')}]`), 1],
    ['el sello corre con always()', (t) => t.replace(/(\n  sellar:\n(?: {4}.*\n)*? {4}if: \$\{\{ )/, '$1always() && '), 1],
    ['continue-on-error en el job de la batería', (t) => t.replace('\n  pruebas-inventario:\n', '\n  pruebas-inventario:\n    continue-on-error: true\n'), 1],
    ['|| true en el paso de la compuerta', (t) => t.replace(/(- name: La compuerta del inventario\n(?: {8}.*\n)*? {8}run: [^\n]*)/, '$1 || true'), 1],
    ['sin shell: bash en el paso de la compuerta', (t) => t.replace(/(- name: La compuerta del inventario\n(?: {8}.*\n)*?) {8}shell: bash\n/, '$1'), 1],
    ['sin el paso de plantillas en build', (t) => t.replace('      - name: Tipos dentro de plantillas Angular (strictTemplates)\n', '      - name: Otra cosa\n'), 1],
    ['|| true en el paso de plantillas', (t) => t.replace(/(- name: Tipos dentro de plantillas Angular[^\n]*\n(?: {8}.*\n)*? {8}run: [^\n]*)/, '$1 || true'), 1],
    ['continue-on-error en el job build', (t) => t.replace('\n  build:\n', '\n  build:\n    continue-on-error: true\n'), 1],
    ['sin el paso de la compuerta', (t) => t.replace('- name: La compuerta del inventario\n', '- name: Otra cosa\n'), 1],
    // `[ICR.R6b]` La escala del inventario.
    ['sin la escala en el needs del sello', (t) => t.replace(/(\n  sellar:\n(?: {4}.*\n)*? {4}needs: \[)([^\]]*)\]/, (_, a, b) => `${a}${b.split(',').map((s) => s.trim()).filter((s) => s !== 'escala-inventario').join(', ')}]`), 1],
    ['continue-on-error en el job de la escala', (t) => t.replace('\n  escala-inventario:\n', '\n  escala-inventario:\n    continue-on-error: true\n'), 1],
    ['|| true en el paso de la compuerta de la escala', (t) => t.replace(/(- name: La compuerta de la escala\n(?: {8}.*\n)*? {8}run: [^\n]*)/, '$1 || true'), 1],
    ['la compuerta de la escala sin --parcial', (t) => t.replace(/(- name: La compuerta de la escala\n(?: {8}.*\n)*? {8}run: [^\n]*) --parcial/, '$1'), 1],
    ['sin el paso de la compuerta de la escala', (t) => t.replace('- name: La compuerta de la escala\n', '- name: Otra cosa\n'), 1],
    ['la escala sin su decisión', (t) => t.replace('escala-del-inventario.js --compare', 'escala-del-inventario.js --nada'), 1],
    // `[ICR.R6a]` Las pantallas del inventario. ⚠️ Sin el caso «sin las pantallas en el needs del sello»: desde el
    // 2026-12-16 NO están en el `needs` (ver la cabecera), así que sacarlas no es un defecto y el caso daría 0 rojos.
    ['continue-on-error en el job de las pantallas', (t) => t.replace('\n  e2e-inventario:\n', '\n  e2e-inventario:\n    continue-on-error: true\n'), 1],
    ['|| true en el paso de la compuerta de las pantallas', (t) => t.replace(/(- name: La compuerta de las pantallas\n(?: {8}.*\n)*? {8}run: [^\n]*)/, '$1 || true'), 1],
    ['la compuerta de las pantallas sin su deuda', (t) => t.replace(' --deuda scripts/check-e2e-del-inventario.deuda.json', ''), 1],
    ['la compuerta de las pantallas sin --playwright', (t) => t.replace(/(- name: La compuerta de las pantallas\n(?: {8}.*\n)*? {8}run: [^\n]*) --playwright/, '$1'), 1],
    ['sin el paso de la compuerta de las pantallas', (t) => t.replace('- name: La compuerta de las pantallas\n', '- name: Otra cosa\n'), 1],
    ['las pantallas sin su decisión', (t) => t.replace('escala-del-inventario.js --pantallas --compare', 'escala-del-inventario.js --compare'), 1],
  ];
  let mal = 0;
  for (const [nombre, mutar, rojas] of casos) {
    const t = mutar(real);
    const errs = revisar(t);
    const ok = rojas === 0 ? errs.length === 0 : errs.length >= 1 && t !== real;
    if (!ok) mal++;
    console.log(`${ok ? '✓' : '✗'} ${nombre}: ${errs.length} rojo(s)${t === real && rojas ? ' — ⛔ la mutación no cambió nada' : ''}${errs.length ? ` · ${errs[0]}` : ''}`);
  }
  console.log(mal ? `⛔ ${mal} caso(s) de la prueba negativa no dieron lo esperado` : '✓ la compuerta del sello dice que no cuando debe');
  return mal === 0;
}

if (process.argv.includes('--self')) process.exit(autoprueba() ? 0 : 1);
const ruta = process.argv.slice(2).find((a) => !a.startsWith('--')) || CI;
const errores = revisar(fs.readFileSync(ruta, 'utf8'));
if (errores.length) {
  for (const e of errores) console.log(e);
  console.log('Lo rojo no llega a prod: el sello (`ci-green`) tiene que esperar la batería del inventario (ADR-134 D5).');
  process.exit(1);
}
console.log(`✓ el sello exige ${EXIGE.join(' + ')}; ni la batería ni la escala del inventario ni los tipos de las plantillas se pueden saltar, y las PANTALLAS siguen midiendo en serio aunque desde el 2026-12-16 no frenen el sello`);
