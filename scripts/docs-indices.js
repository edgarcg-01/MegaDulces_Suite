#!/usr/bin/env node
/* eslint-disable no-console */
'use strict';
/**
 * `[CSU.12]` — **El generador del índice navegable (`INDICE-AUTO`) de los documentos grandes.**
 *
 *   node scripts/docs-indices.js                  reescribe los bloques de los 7 documentos
 *   node scripts/docs-indices.js --check          exit 1 si alguno está rancio (no escribe)
 *   node scripts/docs-indices.js --probar-negativo   la compuerta se ve en rojo una vez
 *
 * ── Por qué existe, medido el 2026-10-21 ────────────────────────────────────────────────────
 *
 * `package.json` declaraba `docs:indices` y `check:docs-indices` apuntando a ESTE archivo, y el
 * archivo no existía: los dos comandos fallaban, y `CLAUDE.md` le decía a cada sesión que los
 * corriera. Sin generador, cada quien desplazaba las filas a mano —o no—, y git FUSIONA el bloque
 * línea por línea: dos ramas que lo tocaron dejan las dos versiones intercaladas. En `main`, el
 * mismo día, el log quedó con **0 de 452** filas apuntando a su encabezado y el tracker **0 de
 * 141**, dos veces seguidas. Un índice que miente manda a leer el tramo equivocado de un archivo
 * que no cabe en contexto — que es justo para lo que existe.
 *
 * ── Las reglas: las que tenían los índices buenos, no inventadas ────────────────────────────
 *
 * Reproduce IDÉNTICO el índice de los 7 documentos en `ceaa4d6d2` (el último bueno medido), salvo
 * dos cosas que estaban mal ahí y este generador corrige: el encabezado de GOTCHAS (decía 260 KB y
 * medía 263) y una entrada del log (`[CB.52]`) que alguien agregó sin fila. Lo que se aprendió:
 *   · una fila por encabezado de nivel ≤ `niveles` (ERP_KEPLER: 3; el resto: 2), en orden;
 *   · un encabezado dentro de una cerca de código CUENTA (así eran: GOTCHAS y el log tienen uno);
 *   · `Hasta` = la línea antes del siguiente encabezado de esos niveles, tenga fila o no;
 *   · KB = caracteres del tramo / 1024 redondeado, mínimo 1; título cortado a 110, `|` escapado;
 *   · el bloque mide 11 + filas líneas, y las cifras de la cabecera son las del cuerpo sin el bloque;
 *   · `omitir`: encabezados que nunca tuvieron fila (el kanban del tracker, la plantilla del log).
 */
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const DOCS = [
  { archivo: 'docs/ERP_KEPLER.md', niveles: 3, omitir: [] },
  { archivo: 'docs/GOTCHAS.md', niveles: 2, omitir: [] },
  { archivo: 'docs/UNIDADES_DE_MEDIDA.md', niveles: 2, omitir: [] },
  { archivo: 'docs/VERDAD_ABSOLUTA.md', niveles: 2, omitir: [] },
  { archivo: 'docs/IMPLEMENTACION/01_TRACKER_PROGRESO.md', niveles: 2,
    omitir: ['## 👀 EN REVISIÓN', '## ✅ HECHO', '## 📋 BACKLOG — Fases G, H, I'] },
  { archivo: 'docs/IMPLEMENTACION/02_DECISIONES_ARQUITECTURA.md', niveles: 2,
    omitir: ['# Resumen de ADRs movido de CLAUDE.md (2026-10-14)'] },
  { archivo: 'docs/IMPLEMENTACION/03_LOG_REVISIONES.md', niveles: 2, omitir: ['## Plantilla de entrada'] },
  // `[PGP.122]` El anexo S pasó de 40 KB al agregarle el avance de la construcción.
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_SOLICITUD_DE_GASTO.md', niveles: 2, omitir: [] },
  // `[PGP.123]` El anexo G pasó de 40 KB con la prueba visual de la interfaz (§14).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_COMPROBACION_DE_GASTO.md', niveles: 2, omitir: [] },
  // `[PGP.165]` El anexo CH pasó de 40 KB con las medidas del cheque y la póliza (§0 fila 11, DCH10).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_CHEQUES.md', niveles: 2, omitir: [] },
  // `[CSU.31]` El anexo FB pasó de 40 KB con la prueba visual (§10), el diseño de CSU.31 (§11) y lo verificado.
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_FACTURA_AL_BANCO_2026-11-26.md', niveles: 2, omitir: [] },
  // `[ICR.Z]` La investigación del cuadre a cero nace con 65 KB (2026-12-01).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_INVESTIGACION_CUADRE_A_CERO_2026-12-01.md', niveles: 2, omitir: [] },
  // `[ICR.Z]` El plan del cuadre a cero pasó de 40 KB con los dos principios de Edgar (§15).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_ICR_PLAN_CUADRE_A_CERO.md', niveles: 2, omitir: [] },
  // `[ICR.Z]` La capa 4 (diseño por usuario) nace con 106 KB (2026-12-01).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_CAPA4_DISENO_POR_USUARIO_2026-12-01.md', niveles: 2, omitir: [] },
  // `[ICR.Z]` La capa 3 (usuarios e interfaces) nace con 65 KB (2026-12-01).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_CAPA3_USUARIOS_E_INTERFACES_2026-12-01.md', niveles: 2, omitir: [] },
  // `[ICR.Z]` La brecha de decisiones del frente rápido nace con 40 KB (2026-12-01).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_BRECHA_DECISIONES_2026-12-01.md', niveles: 2, omitir: [] },
  // `[ICR.Z]` El plan de fiabilidad (opción C) pasó de 40 KB con los requisitos y su prueba (§13, 2026-12-03).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md', niveles: 2, omitir: [] },
  // `[ICR.Z]` «Todo en lo que fallamos» pasó de 40 KB con el cruce contra inventario-fisico.md (§10, 2026-12-04).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md', niveles: 2, omitir: [] },
  // `[ICR.13+13]` La especificación del 13+13 pasó de 40 KB con el avance de O6 (C0–C3, 2026-12-05). Nivel 3: casi todo
  // el peso está en el §10, que lleva una subsección por objetivo.
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_ICR_ESPECIFICACION_INVENTARIO_13-13.md', niveles: 3, omitir: [] },
  // `[LE.R]` El registro de irregularidades pasó de 40 KB al agregar el análisis del egreso
  // controlado de CAOS (§4.9) que pidió Edgar el 2026-12-06.
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_LE_ANEXO_REGISTRO_DE_IRREGULARIDADES_2026-12-06.md', niveles: 3, omitir: [] },
  // [CAH.0.3] cruzo los 40 KB al documentarse la medicion de cashbook (§1.5).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_RH_FRENTE_CAH_CAJA_DE_AHORRO.md', niveles: 3, omitir: [] },
  // [ECA.11] El anexo de las notas del SAT ya medía 66 KB sin índice; se registra al agregar el C3 de R6.1 (§8.11).
  // Nivel 3: casi todo el peso está en el §8, que lleva una subsección por rebanada.
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.md', niveles: 3, omitir: [] },
  // [PQ.187] El anexo T de traspasos ya medía 48 KB sin índice; se registra al agregarle la recepción desde la
  // Suite (§10, 2026-12-13).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_TRASPASOS.md', niveles: 2, omitir: [] },
  // [UB.PL.26] El anexo del planograma pasó de 40 KB con la ficha de R4 y su auditoría (§11b, 2026-12-17).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_UB_ANEXO_PLANOGRAMA.md', niveles: 2, omitir: [] },
  // [CPK.1.2] La ficha de costos y precios en Kepler pasó de 40 KB con la investigación y R1 (§2, §4.11–§4.12, 2026-12-20).
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md', niveles: 2, omitir: [] },
  // [PAM.1.7] La fase PAM pasó de 40 KB con la ficha de R1.3, el plan del proveedor (§3, 2026-12-23). Nivel 4:
  // casi todo el peso está en R1, que lleva una ficha por tramo.
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md', niveles: 4, omitir: [] },
  // [NCC.CJ] La fase NCC pasó de 40 KB con la ficha del circuito de caja y la crítica de Codex (§0, §1.5, §3.1, 2026-12-30).
  // Nivel 3: §1 y §3 llevan sus subsecciones.
  { archivo: 'docs/IMPLEMENTACION/FASES/FASE_NCC_NOTAS_CREDITO_CLIENTES.md', niveles: 3, omitir: [] },
].map((d) => ({ externo: true, ...d }));
// ⭐ TODOS los indices son externos `[CSU.12b]`: medido el 2026-12-10, el bloque INDICE-AUTO no
// chocaba solo en el tracker -- en el PR #731, de 11 conflictos, 5 eran el indice de TRES
// documentos distintos (tracker, log de revisiones y un anexo de fase). Un solo modo, sin
// excepciones: lo que se REGENERA no se versiona.

const INICIO = '<!-- INDICE-AUTO:INICIO -->';
const FIN = '<!-- INDICE-AUTO:FIN -->';
// ⚠️ Cortar en 110 unidades UTF-16 puede partir un emoji a la mitad: la mitad suelta se guarda como
// «�» y el índice no vuelve a coincidir nunca (2026-11-14, un título del log terminaba en 🧪 justo ahí).
// Sólo se suelta esa mitad: en cualquier otro caso la salida es la de siempre.
const corto = (t) => t.slice(0, 110).replace(/[\uD800-\uDBFF]$/, '').replace(/\|/g, '\\|');

/** El cuerpo del documento, sin su bloque INDICE-AUTO (se descarta entero). */
function cuerpoDe(texto) {
  const lines = texto.split('\n');
  // Se descartan TODOS los pares INICIO..FIN, esten donde esten: `merge=union` deja bloques
  // repetidos mas abajo (vacios o con el indice viejo adentro), y son residuo de una fusion, no
  // contenido. Un INICIO sin su FIN NO se descarta: antes que comerse el resto del documento,
  // se deja tal cual y el `--check` lo marcara rancio.
  const out = [];
  for (let k = 0; k < lines.length; k++) {
    if (lines[k].includes(INICIO)) {
      const fin = lines.findIndex((l, m) => m > k && l.includes(FIN));
      if (fin > 0) { k = fin; continue; }
    }
    out.push(lines[k]);
  }
  return out;
}

/** Las filas del índice. `desplaz` son las líneas que el encabezado agrega ARRIBA del cuerpo. */
function filasDe(cuerpo, cfg, desplaz) {
  const re = new RegExp(`^#{1,${cfg.niveles}} `);
  const omitir = new Set(cfg.omitir);
  const encs = cuerpo.map((l, i) => (re.test(l) ? i : -1)).filter((i) => i >= 0);
  const conFila = encs.filter((i) => !omitir.has(cuerpo[i]));
  const d = typeof desplaz === 'number' ? desplaz : 11 + conFila.length;
  return conFila.map((i) => {
    const sig = encs.find((j) => j > i);
    const hasta = sig === undefined ? cuerpo.length - 1 : sig - 1;
    const kb = Math.max(1, Math.round(cuerpo.slice(i, hasta + 1).join('\n').length / 1024));
    return `| ${i + 1 + d} | ${hasta + 1 + d} | ${kb} | ${corto(cuerpo[i].replace(/^#+ /, ''))} |`;
  });
}

/** Genera el texto completo del documento con su bloque recalculado (LF). */
function generar(texto, cfg) {
  const cuerpo = cuerpoDe(texto);
  const filas = filasDe(cuerpo, cfg);
  const sin = cuerpo.join('\n');
  const bloque = [
    INICIO,
    '',
    `> **Índice navegable** — ${Math.round(sin.length / 1024)} KB, ${sin.split('\n').length - 1} líneas, ${filas.length} secciones.`,
    '> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**',
    `> Buscá tu tema acá y leé sólo ese tramo: \`sed -n 'DESDE,HASTAp' ${cfg.archivo}\`.`,
    '> Lo genera \`npm run docs:indices\` — no lo edites a mano.',
    '',
    '| Desde | Hasta | KB | Sección |',
    '|---:|---:|---:|---|',
    ...filas,
    '',
    FIN,
  ];
  return [...bloque, ...cuerpo].join('\n');
}

// ── Índice EXTERNO `[CSU.12b]` ────────────────────────────────────────────────────────────────
// ⛔ Por qué existe: el índice lleva números de línea, así que CUALQUIER commit que agregue una
// línea corre los de todas las secciones siguientes. Dos ramas que tocan el documento reescriben
// las mismas filas del encabezado → **conflicto de texto puro**, y GitHub NO aplica `merge=union`
// (sólo lo aplica el git de cada quien). Medido el 2026-12-10 sobre los 5 PRs trabados:
// **de 10 conflictos, 9 eran este bloque**; quitándolo, 4 de los 5 fusionan sin un solo conflicto.
// Y union, además, lo CORROMPE: concatena los dos índices en cada fusión — la rama de #726 tenía
// **621 líneas y 8 copias** del rótulo donde van 89 y una.
// La cura es que el derivado no se versione: adentro queda un puntero de 7 líneas que no cambia
// nunca (y por eso no puede chocar), y lo volátil vive en el hermano `*.INDICE.md`, gitignorado.
const indiceDe = (rel) => rel.replace(/\.md$/, '.INDICE.md');
const PUNTERO_LINEAS = 7;

/** Para un doc con `externo: true`: el documento con su puntero fijo, y el índice aparte. */
function generarExterno(texto, cfg) {
  const cuerpo = cuerpoDe(texto);
  const filas = filasDe(cuerpo, cfg, PUNTERO_LINEAS);
  const sin = cuerpo.join('\n');
  const puntero = [
    INICIO,
    '',
    `> **Índice navegable** — está en \`${indiceDe(cfg.archivo)}\`, que NO se versiona.`,
    '> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**',
    '> Si falta, generalo con \`npm run docs:indices\`.',
    '',
    FIN,
  ];
  if (puntero.length !== PUNTERO_LINEAS) throw new Error('el puntero cambió de tamaño: corregí PUNTERO_LINEAS');
  const indice = [
    `# Índice — ${cfg.archivo}`,
    '',
    `> ${Math.round(sin.length / 1024)} KB, ${sin.split('\n').length - 1} líneas, ${filas.length} secciones.`,
    `> Leé sólo tu tramo: \`sed -n 'DESDE,HASTAp' ${cfg.archivo}\`.`,
    '> Lo genera \`npm run docs:indices\`. NO se versiona y NO se edita a mano.',
    '',
    '| Desde | Hasta | KB | Sección |',
    '|---:|---:|---:|---|',
    ...filas,
    '',
  ].join('\n');
  return { doc: [...puntero, ...cuerpo].join('\n'), indice };
}

const leer = (rel) => fs.readFileSync(path.join(RAIZ, rel), 'utf8');
module.exports = { generar, generarExterno, indiceDe, DOCS };

// Sólo como comando: requerirlo desde otro script NO debe reescribir documentos.
if (require.main === module) principal();

function principal() {
if (process.argv.includes('--probar-negativo')) {
  // Un documento con su índice al día tiene que dar "igual"; con una fila corrida, "distinto".
  const doc = ['# Uno', 'a', '## Dos', 'b', '### tres (no cuenta)', '## Cuatro', 'c'].join('\n');
  const cfg = { archivo: 'x.md', niveles: 2, omitir: [] };
  const bueno = generar(doc, cfg);
  let fallas = 0;
  if (generar(bueno, cfg) !== bueno) { console.error('  ✗ regenerar un índice al día lo cambió'); fallas++; }
  const roto = bueno.replace(/^\| (\d+) \|/m, (_, n) => `| ${Number(n) + 1} |`);
  if (generar(roto, cfg) === roto) { console.error('  ✗ NO detectó una fila corrida'); fallas++; }
  const intercalado = bueno.replace('| Desde |', `${bueno.split('\n')[2]}\n| Desde |`); // cabecera duplicada, como dejó la fusión
  if (generar(intercalado, cfg) !== bueno) { console.error('  ✗ un bloque intercalado no se reparó'); fallas++; }
  const filas = bueno.split('\n').filter((l) => /^\| \d/.test(l)).length;
  if (filas !== 3) { console.error(`  ✗ esperaba 3 filas (# Uno, ## Dos, ## Cuatro) y hay ${filas}`); fallas++; }
  // ── Modo EXTERNO: lo que tiene que cumplir para que GitHub no vea un conflicto ──────────────
  const cfgE = { archivo: 'x.md', niveles: 2, omitir: [], externo: true };
  const e1 = generarExterno(doc, cfgE);
  if (generarExterno(e1.doc, cfgE).doc !== e1.doc) { console.error('  ✗ externo: regenerar un doc al día lo cambió'); fallas++; }
  if (generarExterno(e1.doc, cfgE).indice !== e1.indice) { console.error('  ✗ externo: regenerar cambió el índice'); fallas++; }
  // ⭐ LA propiedad que arregla el conflicto: el puntero es el MISMO para dos cuerpos distintos.
  // Si esto se rompe, el bloque vuelve a chocar entre ramas y los PR se traban de nuevo.
  const otro = ['# Uno', 'a', 'b', 'c', '## Dos', 'd', '## Tres', 'e', '## Cuatro', 'f'].join('\n');
  const pun = (s) => s.split('\n').slice(0, PUNTERO_LINEAS).join('\n');
  if (pun(e1.doc) !== pun(generarExterno(otro, cfgE).doc)) { console.error('  ✗ externo: el puntero CAMBIA con el contenido — volvería a chocar'); fallas++; }
  if (e1.indice === generarExterno(otro, cfgE).indice) { console.error('  ✗ externo: el índice NO cambió con otro contenido'); fallas++; }
  if (e1.doc.includes('| Desde |')) { console.error('  ✗ externo: la tabla quedó DENTRO del documento'); fallas++; }
  if (!e1.indice.includes('| Desde |')) { console.error('  ✗ externo: el índice salió sin su tabla'); fallas++; }
  const rotoE = e1.indice.replace(/^\| (\d+) \|/m, (_, n) => `| ${Number(n) + 1} |`);
  if (rotoE === e1.indice) { console.error('  ✗ externo: no pude corromper el índice para probar'); fallas++; }
  if (generarExterno(e1.doc, cfgE).indice === rotoE) { console.error('  ✗ externo: NO detectó una fila corrida'); fallas++; }
  // El índice apunta al documento FINAL: su primera fila cae en la línea real del encabezado.
  const prim = Number((e1.indice.match(/^\| (\d+) \|/m) || [])[1]);
  if (e1.doc.split('\n')[prim - 1] !== '# Uno') { console.error(`  ✗ externo: la fila 1 apunta a la línea ${prim}, que no es su encabezado`); fallas++; }

  // ── El barrido de bloques VACIOS no puede comerse contenido ───────────────────────────────
  const conResiduo = ["# Uno", "a", INICIO, FIN, "## Dos", "b", "## Cuatro", "c"].join("\n");
  const limpio = generarExterno(conResiduo, cfgE).doc;
  if (limpio.split("\n").filter((l) => l.includes(INICIO)).length !== 1) { console.error("  ✗ vacios: quedo mas de un bloque"); fallas++; }
  for (const linea of ["# Uno", "a", "## Dos", "b", "## Cuatro", "c"]) {
    if (!limpio.includes(linea)) { console.error(`  ✗ vacios: se comio la linea ${linea}`); fallas++; }
  }
  // ⛔ un bloque CON texto adentro NO es residuo: se descarta como bloque, nunca a medias.
  const conTexto = ["# Uno", "a", INICIO, "| 1 | 2 | 3 | x |", FIN, "## Dos", "b"].join("\n");
  const r2 = generarExterno(conTexto, cfgE).doc;
  if (r2.includes("| 1 | 2 | 3 | x |")) { console.error("  ✗ vacios: dejo la tabla de un bloque viejo DENTRO del documento"); fallas++; }
  if (!r2.includes("## Dos")) { console.error("  ✗ vacios: se comio contenido despues de un bloque con texto"); fallas++; }

  if (fallas) process.exit(1);
  console.log('✓ prueba negativa: un índice al día no cambia, una fila corrida y un bloque intercalado se detectan y se reparan.');
  process.exit(0);
}

const CHECK = process.argv.includes('--check');
let rancios = 0;
for (const cfg of DOCS) {
  const crudo = leer(cfg.archivo);
  const crlf = crudo.includes('\r\n');
  const actual = crlf ? crudo.split('\r\n').join('\n') : crudo;

  // Índice EXTERNO: se comparan DOS archivos. El hermano no se versiona, así que «no existe» es
  // rancio y no un error — el dev corre `npm run docs:indices` y queda.
  if (cfg.externo) {
    const rel = indiceDe(cfg.archivo);
    const abs = path.join(RAIZ, rel);
    const { doc, indice } = generarExterno(actual, cfg);
    const previo = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8').split('\r\n').join('\n') : null;
    if (doc === actual && previo === indice) { console.log(`·  ${cfg.archivo} — al día (índice en ${rel})`); continue; }
    rancios++;
    if (CHECK) console.log(`⛔ ${cfg.archivo} — ${previo === null ? `falta ${rel}` : 'índice RANCIO'}: corré \`npm run docs:indices\``);
    else {
      if (doc !== actual) fs.writeFileSync(path.join(RAIZ, cfg.archivo), crlf ? doc.split('\n').join('\r\n') : doc);
      fs.writeFileSync(abs, indice);
      console.log(`✓ ${cfg.archivo} — regenerado (índice en ${rel})`);
    }
    continue;
  }

  const nuevo = generar(actual, cfg);
  if (nuevo === actual) { console.log(`·  ${cfg.archivo} — al día`); continue; }
  rancios++;
  if (CHECK) console.log(`⛔ ${cfg.archivo} — índice RANCIO: corré \`npm run docs:indices\``);
  else {
    fs.writeFileSync(path.join(RAIZ, cfg.archivo), crlf ? nuevo.split('\n').join('\r\n') : nuevo);
    console.log(`✓ ${cfg.archivo} — regenerado`);
  }
}
if (CHECK && rancios) { console.log(`\n⛔ ${rancios} índice(s) rancio(s).`); process.exit(1); }
}
