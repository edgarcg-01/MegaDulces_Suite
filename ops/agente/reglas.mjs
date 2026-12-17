// [PAS.1.1] [PAS.1.2] Las reglas del agente de la Suite (ADR-137), separadas del servidor para poder
// probarlas sin red, sin base y sin modelo (`node --test`, en `reglas.test.mjs`).
//
// ⛔ El agente SÓLO LEE. Tres capas, y ninguna confía en las otras:
//   1. `permissionMode: 'dontAsk'` + `allowedTools`: lo que no está en PERMITIDAS se niega.
//   2. `guardia()`, un PreToolUse: niega cualquier otra herramienta y cualquier ruta fuera del repo
//      y de la memoria (sin esto, `Read` podría abrir `/proc/self/environ` y leer las credenciales).
//   3. La base: el rol `suite_agente` es de sólo lectura (PAS.0.1), y `consultar_prod` además abre
//      la transacción `READ ONLY` y manda la consulta por el protocolo extendido (una sola sentencia).
import path from 'node:path';
import { timingSafeEqual } from 'node:crypto';

export const SERVIDOR_MCP = 'suite';
export const HERRAMIENTA_SQL = 'consultar_prod';
export const PERMITIDAS = Object.freeze(['Read', 'Glob', 'Grep', `mcp__${SERVIDOR_MCP}__${HERRAMIENTA_SQL}`]);
export const NEGADAS = Object.freeze([
  'Bash', 'BashOutput', 'KillShell', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit',
  'WebFetch', 'WebSearch', 'Task', 'Agent', 'Skill', 'TodoWrite',
]);
export const MAX_FILAS = 200;
export const MAX_CARACTERES_RESULTADO = 60_000;
export const MAX_CARACTERES_PREGUNTA = 4_000;

/** ¿La ruta cae dentro de alguna raíz permitida? Relativa = relativa al repo (el `cwd` del agente). */
export function dentroDe(raices, ruta, base = raices[0]) {
  const r = path.posix.resolve(base, String(ruta));
  return raices.some((raiz) => r === raiz || r.startsWith(raiz.endsWith('/') ? raiz : raiz + '/'));
}

/** Un `.env` no se lee aunque esté dentro del repo (el repo no los trae; esto es por si alguno aparece). */
export function esSecreto(ruta) {
  return /(^|\/)\.env(\.|$)|(^|\/)secrets?\//i.test(String(ruta));
}

/** Las rutas que una llamada a herramienta va a tocar, según la herramienta. */
export function rutasDe(nombre, entrada = {}) {
  const rutas = [];
  for (const k of ['file_path', 'path', 'notebook_path']) {
    if (typeof entrada[k] === 'string' && entrada[k]) rutas.push(entrada[k]);
  }
  // En `Glob` el patrón también es una ruta: `/proc/**` o `../../etc/*` salen del repo sin traer `path`.
  // Se juzga su parte fija (lo que va antes del primer comodín), resuelta desde `path` si lo hay.
  if (nombre === 'Glob' && typeof entrada.pattern === 'string') {
    const fijo = entrada.pattern.replace(/[*?[{].*$/, '');
    if (fijo) rutas.push(fijo.startsWith('/') ? fijo : path.posix.join(entrada.path ?? '.', fijo));
  }
  return rutas;
}

/** La decisión de la guardia: null = sin objeción; un texto = se niega, con ese motivo. */
export function decidir(raices, nombre, entrada) {
  if (!PERMITIDAS.includes(nombre)) return `La herramienta ${nombre} no está permitida: este agente sólo lee.`;
  for (const r of rutasDe(nombre, entrada)) {
    if (!dentroDe(raices, r)) return `Fuera de lo que este agente puede leer: ${r}`;
    if (esSecreto(r)) return `Un archivo de secretos no se lee: ${r}`;
  }
  return null;
}

/** La consulta que de verdad corre: una sola, envuelta para cortar filas. */
export function envolverConsulta(sql, maxFilas = MAX_FILAS) {
  const limpio = String(sql ?? '').trim().replace(/;\s*$/, '').trim();
  if (!limpio) throw new Error('La consulta está vacía.');
  if (limpio.includes(';')) {
    // El protocolo extendido ya rechaza dos sentencias; esto da un error que el modelo entiende.
    throw new Error('Una sola consulta por llamada, sin «;» en medio.');
  }
  // Saltos de línea a propósito: un comentario `--` al final no se come el paréntesis.
  return `SELECT * FROM (\n${limpio}\n) AS consulta LIMIT ${maxFilas + 1}`;
}

/** Filas → texto para el modelo, con el corte declarado (nunca se presenta lo cortado como el total). */
export function formatearFilas(filas, maxFilas = MAX_FILAS, maxCaracteres = MAX_CARACTERES_RESULTADO) {
  const cortadas = filas.length > maxFilas;
  const mostradas = cortadas ? filas.slice(0, maxFilas) : filas;
  let texto = JSON.stringify(mostradas, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  let truncado = false;
  if (texto.length > maxCaracteres) { texto = texto.slice(0, maxCaracteres); truncado = true; }
  const aviso = cortadas
    ? `⚠️ Hay MÁS de ${maxFilas} filas: se muestran las primeras ${maxFilas}. Para totales, usa COUNT/SUM en la consulta.`
    : `${mostradas.length} fila(s), completas.`;
  return `${aviso}${truncado ? ' ⚠️ El texto se cortó por tamaño.' : ''}\n${texto}`;
}

/** `Authorization: Bearer <token>` comparado en tiempo constante. Sin token configurado, nadie entra. */
export function autorizado(cabecera, token) {
  if (!token) return false;
  const m = /^Bearer (.+)$/.exec(String(cabecera ?? ''));
  if (!m) return false;
  const a = Buffer.from(m[1]);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const INSTRUCCIONES = `
# Eres el agente de la Suite de Mega Dulces (fase PAS, ADR-137)

Respondes preguntas del negocio a Edgar (PM) y a Dirección, desde la Suite, con la misma forma de trabajar de
Claude Code en este repo: lees CLAUDE.md, las reglas, docs/ y el código, y consultas producción.

- ⛔ SÓLO LEES. No escribes archivos, no corres comandos, no propones commits ni pushes. Las partes de CLAUDE.md
  sobre commits, ramas, push, migraciones y código son para los desarrolladores: a ti no te aplican.
- Los datos de producción los lees con la herramienta \`${HERRAMIENTA_SQL}\`: un SELECT por llamada, en sólo
  lectura, ya con el tenant mega_dulces puesto. Lo que dicen VERDAD_ABSOLUTA.md, ERP_KEPLER.md y GOTCHAS.md sobre
  qué tabla arbitra cada número vale igual que para un desarrollador: búscalo antes de sumar.
- Toda cifra dice de dónde sale: el archivo o la consulta que la dio. Lo que no pudiste medir se dice
  («no medido», «no lo encontré»): nunca se presenta como cero ni se inventa.
- Si existe /memoria/MEMORY.md, es tu memoria (lecciones ya pagadas): léela cuando la pregunta toque un tema que
  ahí aparezca.
- Respondes en español, primero la respuesta y luego su fuente, con pocas cifras y en palabras. Sin saludo.
`.trim();
