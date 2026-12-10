// La tabla de estado de las fases, leída en UN solo lugar para tablero.js, caducidad.js y auditar-tablero.js.
//
// Vive entre marcadores arriba de docs/IMPLEMENTACION/00_ROADMAP_FASES_DETALLE.md desde el 2026-12-09
// (ADR-134). Hasta ese día vivía en CLAUDE.md, y la historia de git la sigue teniendo ahí: por eso una
// versión VIEJA de CLAUDE.md se lee entera, sin marcadores.
//
// ⛔ La fuente nueva EXIGE los marcadores. Ese documento trae más abajo la tabla del 2026-10-14, con 59
// renglones de la misma forma y estados viejos («🔥 En curso»): leerlo entero mezclaría las dos y el
// tablero contaría fases que ya no están en curso. Sin marcadores, la tabla sale vacía y quien la pide
// dice NO MEDIDO, en vez de adivinar.
const fs = require('fs');
const path = require('path');

const FUENTE = 'docs/IMPLEMENTACION/00_ROADMAP_FASES_DETALLE.md';
const FUENTE_VIEJA = 'CLAUDE.md';
const INICIO = '<!-- ESTADO-FASES:INICIO -->';
const FIN = '<!-- ESTADO-FASES:FIN -->';
const FILA = /^\| \*\*([^*]+)\*\* \| (.+?) \| (.+?) \|\s*$/;

/** El tramo que trae la tabla: entre los marcadores; sin ellos, el texto entero sólo si no se exigen. */
function tramo(texto, { exigirMarcas = true } = {}) {
  const i = texto.indexOf(INICIO);
  if (i < 0) return exigirMarcas ? '' : texto;
  const f = texto.indexOf(FIN, i);
  return f < 0 ? '' : texto.slice(i, f);
}

/** Map(fase -> estado) de un texto. */
function tabla(texto, opciones) {
  const m = new Map();
  for (const l of tramo(texto, opciones).split('\n')) {
    const x = l.replace(/\r$/, '').match(FILA);
    if (x) m.set(x[1].trim(), x[3].trim());
  }
  return m;
}

/** La tabla vigente, leída del árbol de trabajo. */
function vigente(raiz) {
  return tabla(fs.readFileSync(path.join(raiz, FUENTE), 'utf8'));
}

/** La tabla en un texto de cualquier época: con marcadores si los trae; si no, el CLAUDE.md viejo entero. */
function deCualquierEpoca(textoFuente, textoViejo) {
  const nueva = tabla(textoFuente || '');
  if (nueva.size) return nueva;
  return tabla(textoViejo || '', { exigirMarcas: false });
}

module.exports = { FUENTE, FUENTE_VIEJA, INICIO, FIN, FILA, tramo, tabla, vigente, deCualquierEpoca };
