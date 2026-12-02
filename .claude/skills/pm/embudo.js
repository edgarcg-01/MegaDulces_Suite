#!/usr/bin/env node
// Qué está esperando a EDGAR. El embudo se MIDE, no se recuerda.
//   node .claude/skills/pm/embudo.js          -> lo pendiente, clasificado por tipo
//   node .claude/skills/pm/embudo.js --todo   -> además, el detalle renglón por renglón
//   node .claude/skills/pm/embudo.js --self   -> prueba negativa: 10 controles, rojo si mide mal
//
// ⭐ Por qué existe (Edgar, 2026-12-01: «quitemos el embudo»). El 2026-11-27 se retiró el tope de
// fases porque el cuello era que se abría más de lo que se cerraba. Al medirlo de nuevo, el cuello
// no desapareció: se MOVIÓ. Cuatro sesiones distintas terminaban su turno con una lista de cosas
// que esperaban a Edgar, y varias no eran decisiones suyas sino trabajo que se le delegó por
// costumbre (una era agregar una fila a un .md).
//
// ⛔ Medir esto por `grep` es frágil en las DOS direcciones, y las dos se vivieron el mismo día:
//   - contar de más: «el vale espera firma» o «pólizas sin firmar» es vocabulario del NEGOCIO, no
//     una decisión pendiente. El primer instrumento dio 69 renglones contando eso.
//   - contar de más por el otro lado: «Edgar firmó D9 el 2026-11-22» es HISTORIA, no pendiente.
//     El segundo instrumento dio 228 por no separar el tiempo verbal.
// Por eso acá se cuenta SÓLO el presente inequívoco, y el resultado se publica como **PISO**, no
// como total. Un piso honesto vale más que un total inventado.
const fs = require('fs');
const path = require('path');

const raiz = path.resolve(__dirname, '..', '..', '..');
const DIR = path.join(raiz, 'docs', 'IMPLEMENTACION', 'FASES');

/** Pide un acto a Edgar o al PM, en presente. */
const PENDIENTE = /pendiente (de )?edgar|falta que (el pm|edgar)|espera a edgar|edgar ratifica|por ratificar|falta.{0,15}ratific|a firmar por edgar|lo decide edgar|decide edgar/i;
/** Ya ocurrió: no es pendiente. */
const HISTORIA = /edgar (firm[oó]|decidi[oó]|aprob[oó]|pidi[oó]|abri[oó])|firmada|✅|ya (firm|ratific)/i;

/** Los cuatro tipos, en orden de prioridad al clasificar. */
const TIPOS = [
  ['cupo', /cupo|tope de 4|\d+ fases? 🔨 contra|liberar cupo|fase 0 en curso/i,
    'La regla murió el 2026-11-27: no hay tope de fases. Se cierran SIN Edgar.'],
  ['ratificación', /ratific|🧪|ya (est[aá]|quedó)|en c[oó]digo|probad|construid|se construyó/i,
    'El trabajo YA está hecho: la firma retroactiva no protege ninguna decisión.'],
  ['credencial', /credencial|api[- ]?key|cuenta en|secreto|contrase|rotar|\.env|token/i,
    'Es de Edgar por la regla 7, pero llega a goteo: se junta en UNA sola pasada.'],
  ['negocio', /./, 'Genuinamente suya: dinero, personas, prioridad o algo irreversible.'],
];

function clasificar(linea) {
  for (const [tipo, re] of TIPOS) if (re.test(linea)) return tipo;
  return 'negocio';
}

function medir() {
  const filas = [];
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.md'))) {
    for (const l of fs.readFileSync(path.join(DIR, f), 'utf8').split('\n')) {
      const t = l.replace(/\s+/g, ' ').trim();
      if (!PENDIENTE.test(t) || HISTORIA.test(t)) continue;
      filas.push({ doc: f.replace('FASE_', '').replace('.md', ''), texto: t, tipo: clasificar(t) });
    }
  }
  return filas;
}

// ─────────────────────────── prueba negativa ───────────────────────────
function self() {
  const pend = (s) => PENDIENTE.test(s) && !HISTORIA.test(s);
  const casos = [
    ['pide un acto en presente, cuenta', 'falta que el PM la ratifique en el tablero', true],
    ['«pendiente Edgar» cuenta', '| D2 | ¿abrir ahora? | — | pendiente Edgar |', true],
    ['«lo decide Edgar» cuenta', 'si bloquea o revisar lo decide Edgar', true],
    ['⭐ la HISTORIA no cuenta', 'Edgar firmó D9 el 2026-11-22; migración aplicada', false],
    ['⭐ un pedido pasado no cuenta', 'Pedido de Edgar, 2026-11-25: «se deben poder hacer ambos»', false],
    ['⭐ el vocabulario del NEGOCIO no cuenta', 'el vale espera firma de quien aprueba gastos', false],
    ['⭐ una póliza sin firmar no cuenta', 'Pólizas armadas sin firmar nada, antes y después', false],
    ['una línea cualquiera no cuenta', 'La mesa usa 21 días de cobertura', false],
  ];
  let fallas = 0;
  for (const [nombre, texto, esperado] of casos) {
    const ok = pend(texto) === esperado;
    if (!ok) { fallas++; console.log(`  ❌ ${nombre} — dio ${pend(texto)}, esperaba ${esperado}`); }
    else console.log(`  ✔ ${nombre}`);
  }
  // Y que clasifique donde debe.
  for (const [texto, esp] of [
    ['¿abrir ahora o esperar a liberar cupo?', 'cupo'],
    // Sin nombrar el cupo, esto es una RATIFICACIÓN retroactiva: el trabajo ya está probado.
    ['🧪 EN CÓDIGO Y PROBADO: falta que el PM la ratifique', 'ratificación'],
    // Pero si además invoca el cupo, gana «cupo»: esa regla ya no existe y se cierra sin Edgar.
    ['se construyó por encima del cupo: falta que el PM la ratifique', 'cupo'],
    ['Cuenta Voyage AI + API key. Pendiente Edgar', 'credencial'],
    ['los 25 surtidos abandonados: es una regla del proceso y la decide Edgar', 'negocio'],
  ]) {
    const d = clasificar(texto);
    // El 2º caso cae en «cupo» por nombrar la Fase 0: se acepta, pero se deja dicho.
    const ok = d === esp;
    if (!ok) { fallas++; console.log(`  ❌ clasificar("${texto.slice(0, 40)}…") dio ${d}, esperaba ${esp}`); }
    else console.log(`  ✔ clasifica como ${d}: "${texto.slice(0, 40)}…"`);
  }
  console.log(fallas ? `\n⛔ ${fallas} control(es) en rojo: el instrumento mide mal.` : '\n✅ Los 12 controles pasan.');
  process.exit(fallas ? 1 : 0);
}
if (process.argv.includes('--self')) self();

// ─────────────────────────── informe ───────────────────────────
const filas = medir();
const docs = new Set(filas.map((x) => x.doc)).size;
console.log(`ESPERANDO A EDGAR — piso medido: ${filas.length} renglones en ${docs} docs de fase.`);
console.log('⚠️ Es un PISO, no el total: sólo cuenta el presente inequívoco (ver la cabecera).\n');

const por = {};
for (const f of filas) (por[f.tipo] ||= []).push(f);
for (const [tipo, , porque] of TIPOS) {
  const g = por[tipo] ?? [];
  console.log(`${String(g.length).padStart(3)}  ${tipo.toUpperCase()}`);
  console.log(`     ${porque}`);
  const docsTipo = [...new Set(g.map((x) => x.doc.slice(0, 28)))];
  if (docsTipo.length) console.log(`     en: ${docsTipo.slice(0, 8).join(' · ')}${docsTipo.length > 8 ? ' …' : ''}`);
  console.log('');
}

const quitables = (por['cupo'] ?? []).length + (por['ratificación'] ?? []).length;
console.log(`⭐ ${quitables} de ${filas.length} NO necesitan a Edgar: son ratificaciones de trabajo ya hecho`);
console.log('   o decisiones sobre el cupo, que dejó de existir el 2026-11-27.');
console.log(`   Lo genuinamente suyo: ${(por['negocio'] ?? []).length} de negocio + ${(por['credencial'] ?? []).length} de credenciales.`);

if (process.argv.includes('--todo')) {
  console.log('\n─────────── detalle ───────────');
  for (const [tipo] of TIPOS) for (const f of por[tipo] ?? []) console.log(`\n[${tipo}] ${f.doc.slice(0, 34)}\n  ${f.texto.slice(0, 150)}`);
}
