#!/usr/bin/env node
/**
 * `[ICR.13+13.TZ]` COMPUERTA — a Angular no se le pasa un nombre de zona IANA.
 *
 * ────────────────────────────────────────────────────────────────────────────────────────────
 * QUÉ FALLA, MEDIDO EL 2026-12-14
 *
 * El pipe `date` de Angular —y `formatDate()`, que es el mismo motor— **ignora un nombre de zona
 * IANA** y cae en silencio a la zona del reloj de la máquina. Sobre `2026-12-08T18:30:00.000Z`:
 *
 *     lo que se le pasa            TZ=UTC    TZ=America/Mexico_City
 *     (nada)                        18:30           12:30
 *     'America/Mexico_City'         18:30           12:30     ← lo ignora
 *     '-0600'                       12:30           12:30     ← lo respeta
 *     'UTC' / 'GMT-6'               18:30 / 12:30   18:30 / 12:30
 *
 * O sea que escribir `: 'America/Mexico_City'` **no fija nada**: pinta la hora del reloj de quien
 * mira. `Intl.DateTimeFormat` sí respeta el nombre IANA, y por eso los ayudantes del proyecto
 * (`core/utils/mx-date.ts` y el pipe `mxFecha`) están hechos sobre `Intl`, no sobre el pipe.
 *
 * ⛔ **Lo peor del defecto es que es invisible donde se desarrolla**: con el reloj en hora de
 * México el valor sale bien, y nadie lo ve. Lo delató el CI, cuyo runner corre en UTC: la prueba
 * E14 del 13+13 estuvo roja días mientras en la laptop daba verde.
 *
 * El reemplazo existe y hay que usarlo, no reescribirlo:
 *   · en una plantilla  → `| mxFecha` / `| mxFecha: 'hora'` / `| mxFecha: 'diaMesHora'`
 *   · en TypeScript     → `horaMx()`, `fechaHoraMx()`, `diaMesHoraMx()` de `core/utils/mx-date`
 *
 * ────────────────────────────────────────────────────────────────────────────────────────────
 * ⛔ LO QUE ESTA COMPUERTA **NO** MIRA, Y POR QUÉ
 *
 * Marca el nombre IANA, que **siempre** es un error. NO marca el pipe `date` sin zona, que es
 * mucho más común y sólo a veces está mal: medido el mismo día en `apps/view`, de 362 usos del
 * pipe hay **346 sin zona**, y de ésos **113 reciben un sello de tiempo** (`*_at`, `*_en`), que
 * son los que pueden pintar la hora —o el día— del reloj de quien mira. Los otros 233 reciben
 * una fecha pura o una hora suelta, donde el pipe sin zona es correcto.
 *
 * Marcar los 346 enseñaría a ignorar la compuerta en la primera corrida; separar los 113 exige
 * saber el tipo de cada campo, uno por uno. Así que ese barrido queda **DECLARADO como no
 * cubierto, con su número**, en vez de cubierto con un criterio que no se puede defender.
 */

const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const APPS = ['apps/view/src', 'apps/vendor/src', 'apps/portal/src', 'apps/ruta/src', 'libs'];

/**
 * ⛔ El aguijón es `Region/Ciudad` como argumento de zona, no la cadena suelta.
 *
 * `'America/Mexico_City'` aparece a propósito en ~130 archivos dentro de `Intl.DateTimeFormat`,
 * donde **sí** se respeta y está bien. Marcar la cadena a secas daría ~130 falsos positivos.
 * Por eso cada patrón ancla en quién la recibe: el pipe `date` o `formatDate()`.
 */
/**
 * ⛔ `Region/Ciudad` a secas NO sirve: lo encontro la propia prueba de esta compuerta.
 * En `{{ x ? (x | date:'yyyy-MM-dd') : 's/d' }}` el `'s/d'` del ternario tiene esa forma y se
 * marcaba como zona. Por eso la region se ancla contra la lista real de la base IANA.
 */
const REGIONES = 'Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc';
const IANA = `['"](?:${REGIONES})\\/[A-Za-z_+-]{3,}['"]`;
const RE_PIPE = new RegExp(`\\|\\s*date\\s*:[^|]*?:\\s*${IANA}`);
const RE_FORMAT_DATE = new RegExp(`formatDate\\s*\\([^)]*${IANA}`);
const RE_COMENTARIO = /^\s*(\*|\/\/|\/\*|<!--)/;

function analizar(src) {
  const hallazgos = [];
  const lineas = src.split(/\r?\n/);
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    // Un ejemplo dentro de un comentario documenta el defecto; no lo comete.
    if (RE_COMENTARIO.test(l)) continue;
    if (RE_PIPE.test(l)) {
      hallazgos.push({
        linea: i + 1,
        motivo:
          "el pipe `date` recibe un nombre de zona IANA, que Angular IGNORA: pinta la hora del " +
          "reloj de quien mira. Usar `| mxFecha` (shared/pipes/mx-fecha.pipe), que va por Intl.",
      });
    } else if (RE_FORMAT_DATE.test(l)) {
      hallazgos.push({
        linea: i + 1,
        motivo:
          "formatDate() recibe un nombre de zona IANA, que Angular IGNORA: devuelve la hora del " +
          "reloj de la maquina. Usar horaMx/fechaHoraMx/diaMesHoraMx de core/utils/mx-date.",
      });
    }
  }
  return hallazgos;
}

// ── Prueba negativa ────────────────────────────────────────────────────────────────────────
if (process.argv.includes('--self-test')) {
  const casos = [
    ['pipe con IANA', "{{ x.en | date: 'HH:mm' : 'America/Mexico_City' }}", true],
    ['pipe con IANA, sin espacios', "{{ a|date:'dd/MM/yy HH:mm':'America/Mexico_City' }}", true],
    ['pipe con otra IANA', "{{ a | date: 'HH:mm' : 'Asia/Tokyo' }}", true],
    ['formatDate con IANA', "formatDate(v, 'HH:mm', 'es-MX', 'America/Mexico_City')", true],
    // ⛔ Las formas que Angular SI respeta: no se marcan.
    ['pipe con desfase', "{{ a | date: 'dd/MM/yy HH:mm' : '-0600' }}", false],
    ['pipe con UTC', "{{ a | date: 'fullDate' : 'UTC' }}", false],
    ['pipe con GMT', "{{ a | date: 'HH:mm' : 'GMT-6' }}", false],
    ['pipe sin zona', "{{ a | date: 'HH:mm' }}", false],
    // La cadena IANA donde SI se respeta: Intl. Es el uso correcto y abunda.
    ['Intl con IANA', "new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City' })", false],
    ['constante del proyecto', "export const MX_TZ = 'America/Mexico_City';", false],
    ['el reemplazo', "{{ a | mxFecha: 'hora' }}", false],
    // Un ejemplo citado en un comentario documenta el defecto; no lo comete.
    ['dentro de un comentario', " * `{{ a | date: 'HH:mm' : 'America/Mexico_City' }}` ya no va", false],
    ['archivo sin fechas', 'const x = 1;', false],
    // ⛔ Lo encontro esta misma prueba: el ternario de un `@for` tiene la forma `a/b`.
    ['ternario que parece zona', "{{ s.d ? (s.d | date:'yyyy-MM-dd') : 's/d' }}", false],
    ['ternario con n/a', "{{ v ? (v | date: 'HH:mm') : 'n/a' }}", false],
  ];
  let fallos = 0;
  for (const [nombre, src, debeFallar] of casos) {
    const fallo = analizar(src).length > 0;
    if (fallo !== debeFallar) {
      console.error(`  ❌ self-test "${nombre}": esperaba ${debeFallar ? 'ROJO' : 'verde'} y dio ${fallo ? 'ROJO' : 'verde'}`);
      fallos++;
    } else {
      console.log(`  ✅ self-test "${nombre}": ${debeFallar ? 'rojo' : 'verde'}, como debe`);
    }
  }
  if (fallos) {
    console.error(`\n❌ La compuerta no detecta ${fallos} caso(s) que deberia.\n`);
    process.exit(1);
  }
  console.log(`\n✅ ${casos.length} casos: la compuerta se pone roja exactamente donde debe.\n`);
  process.exit(0);
}

function recorrer(dir, salida) {
  let entradas;
  try { entradas = fs.readdirSync(dir, { withFileTypes: true }); } catch { return salida; }
  for (const e of entradas) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'dist') recorrer(p, salida); }
    else if (/\.(ts|html)$/.test(e.name)) salida.push(p);
  }
  return salida;
}

const archivos = [];
for (const a of APPS) recorrer(path.join(RAIZ, a), archivos);

const malos = [];
for (const f of archivos) {
  const hs = analizar(fs.readFileSync(f, 'utf8'));
  if (!hs.length) continue;
  const rel = path.relative(RAIZ, f).replace(/\\/g, '/');
  for (const h of hs) malos.push({ rel, ...h });
}

if (malos.length) {
  console.error('');
  for (const m of malos) {
    console.error(`❌ ${m.rel}:${m.linea}`);
    console.error(`   ${m.motivo}`);
  }
  console.error(`\n${malos.length} lugar(es) le pasan a Angular una zona que ignora.\n`);
  process.exit(1);
}

console.log(
  `✅ ${archivos.length} archivo(s) · ninguna zona IANA pasada a Angular.\n` +
  `   ⛔ NO cubierto, medido el 2026-12-14 en apps/view: de 362 usos del pipe \`date\`, 346 van\n` +
  `      sin zona y 113 de esos reciben un sello de tiempo (*_at, *_en). Tracker: [ICR.13+13.TZ].`,
);
