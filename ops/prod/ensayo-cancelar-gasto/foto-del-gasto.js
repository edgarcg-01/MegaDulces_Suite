#!/usr/bin/env node
/**
 * `[PGP.265]` R0 — **Qué deshace Kepler cuando una persona cancela un gasto `X-A-10`**, fila por fila.
 *
 * Sólo lee. Saca una foto de las filas que escribió el gasto (las 9 escrituras de G.7, `kepler-gasto-sink.adapter.ts`)
 * y de su solicitud, en el Kepler VIVO: el ODS no ve los `DELETE` (GOTCHAS §22). Una foto antes de cancelar, otra
 * después; `comparar` dice qué fila se borró, cuál nació y qué columna cambió. Va con `foto-contadores.js`, que dice
 * QUÉ TABLAS tocó Kepler (las 360); esta dice QUÉ FILAS.
 *
 *   node foto-del-gasto.js foto <sucursal> <folio-gasto>             > antes.json
 *   (una persona cancela ESE gasto en Kepler)
 *   node foto-del-gasto.js foto <sucursal> <folio-gasto> antes.json  > despues.json
 *   node foto-del-gasto.js comparar antes.json despues.json
 *
 * La segunda foto recibe la primera porque al cancelar Kepler puede borrar los renglones y la póliza, y con ellos
 * las cuentas y los conceptos que dicen qué acumulados mirar: se miran los de antes y los de ahora.
 * ⛔ Las fotos llevan importes y nombres: se guardan fuera del repo (es público).
 */
const fs = require('node:fs');
const { correrEnMd } = require('../ensayo-pago-kepler/foto-contadores.js');

const SUCURSAL = /^\d{2}$/;
const FOLIO = /^\d{1,7}$/;
// Cuentas, conceptos y acreedores: cualquier texto sin controles ni diagonal invertida; la comilla se duplica.
const CLAVE = { test: (s) => s.length >= 1 && s.length <= 60 && !s.includes('\\') && [...s].every((ch) => ch.charCodeAt(0) >= 32) };
const TABLA_POLIZA = /^kdc2\d{4}$/;
const MARCA = '§';

const lit = (v, re, que) => {
  const s = String(v ?? '').trim();
  if (!re.test(s)) throw new Error(`${que} fuera de formato: «${s}»`);
  return `'${s.replace(/'/g, "''")}'`;
};
const lista = (vs, re, que) => [...new Set(vs.map((v) => String(v ?? '').trim()).filter(Boolean))].map((v) => lit(v, re, que)).join(', ');
const hoyEnMexico = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
const tablaDelMes = (fecha) => `kdc2${fecha.slice(2, 4)}${fecha.slice(5, 7)}`;

const CABEZA = `SET default_transaction_read_only = on;
SET statement_timeout = '20s';`;

/** Una consulta que sale en UNA línea: `§etiqueta<TAB>[filas en JSON]`. Si falla (p. ej. sin permiso), la línea no sale. */
const linea = (etiqueta, select, orden = '1') =>
  `SELECT '${MARCA}${etiqueta}' || chr(9) || coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY ${orden})::text FROM (${select}) t), '[]');`;

function correr(suc, sql) {
  const r = correrEnMd(suc, `${CABEZA}\n${sql}`, '-A -t');
  const salida = {};
  for (const l of r.stdout.split(/\r?\n/)) {
    if (!l.startsWith(MARCA)) continue;
    const tab = l.indexOf('\t');
    salida[l.slice(1, tab)] = JSON.parse(l.slice(tab + 1));
  }
  return { salida, errores: (r.stderr || '').split(/\r?\n/).filter((x) => /ERROR|FATAL/.test(x)) };
}

function foto(suc, folioCrudo, antesArchivo) {
  const S = lit(suc, SUCURSAL, 'Sucursal');
  const folio = String(folioCrudo ?? '').trim().padStart(7, '0');
  const F = lit(folio, FOLIO, 'Folio del gasto');
  const antes = antesArchivo ? JSON.parse(fs.readFileSync(antesArchivo, 'utf8')) : null;
  if (antes && (antes.sucursal !== suc || antes.folio !== folio)) throw new Error(`La foto de antes es de ${antes.sucursal}/${antes.folio}, no de ${suc}/${folio}`);

  // 1ª vuelta: el gasto (sigue en kdm1 aunque se cancele) dice su solicitud, su acreedor y el mes de su póliza.
  const g = correr(suc, linea('gasto', `SELECT to_char(c9::date, 'YYYY-MM-DD') AS fecha, lpad(btrim(c39::text), 7, '0') AS solicitud,
      btrim(c10::text) AS acreedor, btrim(c43::text) AS estado
    FROM md.kdm1 WHERE c1 = ${S} AND c2 = 'X' AND c3 = 'A' AND c4 = 10 AND c5 = 1 AND c6 = ${F}`));
  const gasto = g.salida.gasto?.[0];
  if (!gasto) throw new Error(`Kepler ${suc} no tiene el gasto X-A-10 ${folio}${g.errores.length ? `: ${g.errores.join(' · ')}` : ''}`);
  const SOL = lit(gasto.solicitud, FOLIO, 'Folio de la solicitud');
  const ACR = lit(gasto.acreedor, CLAVE, 'Acreedor');
  const tablas = [...new Set([tablaDelMes(gasto.fecha), tablaDelMes(hoyEnMexico())])];
  tablas.forEach((t) => lit(t, TABLA_POLIZA, 'Tabla de pólizas'));
  const periodos = tablas.map((t) => t.slice(4));
  const [T1] = tablas;
  const AA = T1.slice(4, 6); // [PGP.267] los acumulados son de UNA tabla por año: la de la póliza del gasto

  const doc = `c1 = ${S} AND c2 = 'X' AND c3 = 'A' AND c5 = 1 AND ((c4 = 10 AND c6 = ${F}) OR (c4 = 15 AND c6 = ${SOL}))`;
  const delGasto = `btrim(c15) = 'X' AND btrim(c16) = 'A' AND c17 = 10 AND btrim(c19) = ${F}`;
  const cuentasAntes = lista(antes?.llaves.cuentas ?? [], CLAVE, 'Cuenta');
  // Los conceptos salen de las filas de antes, con el vacío incluido: es el acumulado general, y sin él «se borraba».
  const conceptosAntes = [...new Set((antes?.filas.kdcn26 ?? []).map((x) => String(x.c1 ?? '').trim()))].map((v) => (v ? lit(v, CLAVE, 'Concepto') : "''")).join(', ');

  const q = [
    linea('kdm1', `SELECT * FROM md.kdm1 WHERE ${doc}`, 't.c4, t.c6'),
    linea('kdm6', `SELECT * FROM md.kdm6 WHERE ${doc}`, 't.c4, t.c6, t.c7'),
    linea('kdxe', `SELECT * FROM md.kdxe WHERE btrim(c1) = ${S} AND btrim(c3) = 'A' AND c4 = 10 AND c5 = 1 AND btrim(c6) = ${F}`, 't.c2'),
    linea('kdxf', `SELECT * FROM md.kdxf WHERE btrim(c1) = ${S} AND c7 = 10 AND c8 = 1 AND btrim(c9) = ${F}`, 't.c4, t.c6'),
    linea('kdxg', `SELECT * FROM md.kdxg WHERE btrim(c1) = 'PESOS' AND btrim(c2) = ${S} AND btrim(c3) = ${ACR}`),
    linea('sqliov', `SELECT * FROM md.sqliov WHERE c1 IN ('KFXA1001.${suc}', 'KFXA1501.${suc}') AND c2 = 0 AND c3 = 0`, 't.c1'),
    // La cuenta de cada renglón de la póliza y sus cuentas padre (`601` de `601-01-001`), por si Kepler también las mueve.
    linea('kdc126', `WITH cuentas(a) AS (SELECT btrim(c3) FROM md.${T1} WHERE ${delGasto} UNION SELECT unnest(ARRAY[${cuentasAntes}]::text[]))
      SELECT k.* FROM md.kdc1${AA} k WHERE btrim(k.c1) <> '' AND EXISTS (SELECT 1 FROM cuentas WHERE cuentas.a LIKE btrim(k.c1) || '%')`, 't.c1'),
    linea('kdcn26', `SELECT * FROM md.kdcn${AA} WHERE btrim(c4) IN (${periodos.map((p) => `'${p}'`).join(', ')}) AND (
        btrim(c1) IN (SELECT btrim(c12) FROM md.kdm6 WHERE ${doc})
        OR btrim(c1) IN (SELECT btrim(c20) FROM md.${T1} WHERE ${delGasto})${conceptosAntes ? `\n        OR btrim(c1) IN (${conceptosAntes})` : ''})`, 't.c1, t.c2, t.c3, t.c4'),
  ];
  for (const t of tablas) {
    // Al cancelar, Kepler le quita a la póliza el folio del gasto (`c19`): la de antes se busca también por su número.
    const suyas = [...new Set((antes?.filas[`poliza:${t}`] ?? []).map((x) => `(btrim(c8) = ${lit(x.c8, /^[A-Z]{1,2}$/, 'Tipo de póliza')} AND c1 = ${Number(x.c1)})`))];
    q.push(linea(`poliza:${t}`, `SELECT * FROM md.${t} WHERE (${delGasto})${suyas.map((x) => ` OR ${x}`).join('')}`, 't.c8, t.c1, t.c10'));
    q.push(linea(`maximo:${t}`, `SELECT btrim(c8) AS tipo, max(c1) AS maximo FROM md.${t} GROUP BY 1`, 't.tipo'));
    const max = antes?.filas[`maximo:${t}`];
    if (max) {
      // Las pólizas que nacieron entre una foto y otra, de cualquier tipo: ahí sale una póliza de cancelación, si la hay.
      const nuevas = max.map((m) => `(btrim(c8) = ${lit(m.tipo, /^[A-Z]{1,2}$/, 'Tipo de póliza')} AND c1 > ${Number(m.maximo)})`);
      const tipos = lista(max.map((m) => m.tipo), /^[A-Z]{1,2}$/, 'Tipo de póliza');
      q.push(linea(`nuevas:${t}`, `SELECT * FROM md.${t} WHERE ${nuevas.join(' OR ')}${tipos ? ` OR btrim(c8) NOT IN (${tipos})` : ''}`, 't.c8, t.c1, t.c10'));
    }
  }

  const r = correr(suc, q.join('\n'));
  const poliza = r.salida[`poliza:${T1}`] ?? [];
  const renglones = (r.salida.kdm6 ?? []).filter((x) => Number(x.c4) === 10);
  console.log(JSON.stringify({
    sucursal: suc, folio, cuando: new Date().toISOString(),
    llaves: {
      solicitud: gasto.solicitud, acreedor: gasto.acreedor, fecha: gasto.fecha, estado: gasto.estado, tablas, periodos,
      cuentas: [...new Set([...(antes?.llaves.cuentas ?? []), ...poliza.map((x) => String(x.c3).trim())])],
      conceptos: [...new Set([...(antes?.llaves.conceptos ?? []), ...renglones.map((x) => String(x.c12).trim()), ...poliza.map((x) => String(x.c20 ?? '').trim())].filter(Boolean))],
    },
    filas: r.salida,
    errores: r.errores,
  }));
}

// ── comparar ─────────────────────────────────────────────────────────────────────────────────────────────────────
const LLAVES = {
  kdm1: ['c4', 'c6'], kdm6: ['c4', 'c6', 'c7'], kdxe: ['c2', 'c6'], kdxf: null, kdxg: ['c1', 'c2', 'c3'], sqliov: ['c1'],
  kdc126: ['c1'], kdcn26: ['c1', 'c2', 'c3', 'c4'], poliza: ['c8', 'c1', 'c10'], nuevas: ['c8', 'c1', 'c10'], maximo: ['tipo'],
};
const llaveDe = (etiqueta, fila) => {
  const k = LLAVES[etiqueta.split(':')[0]];
  return k ? k.map((c) => String(fila[c] ?? '').trim()).join(' / ') : JSON.stringify(fila);
};
const corto = (v) => (v === null || v === undefined ? '∅' : typeof v === 'string' ? `«${v.trim()}»` : String(v));

function compararFilas(etiqueta, a = [], b = []) {
  const A = new Map(a.map((f) => [llaveDe(etiqueta, f), f]));
  const B = new Map(b.map((f) => [llaveDe(etiqueta, f), f]));
  const lineas = [];
  for (const [k, f] of A) {
    if (!B.has(k)) { lineas.push(`  − borrada  ${k}`); continue; }
    const g = B.get(k);
    const cambios = Object.keys({ ...f, ...g }).filter((c) => JSON.stringify(f[c]) !== JSON.stringify(g[c]));
    if (cambios.length) lineas.push(`  ~ cambió   ${k}: ${cambios.map((c) => `${c} ${corto(f[c])} → ${corto(g[c])}`).join(' · ')}`);
  }
  for (const k of B.keys()) if (!A.has(k)) lineas.push(`  + nació    ${k}`);
  return lineas;
}

function comparar(antesArchivo, despuesArchivo) {
  const A = JSON.parse(fs.readFileSync(antesArchivo, 'utf8'));
  const B = JSON.parse(fs.readFileSync(despuesArchivo, 'utf8'));
  if (A.sucursal !== B.sucursal || A.folio !== B.folio) throw new Error('Las dos fotos no son del mismo gasto');
  console.log(`Gasto X-A-10 ${A.folio} de la ${A.sucursal} (solicitud ${A.llaves.solicitud}), de ${A.cuando} a ${B.cuando}:`);
  console.log(`  estado del gasto: ${A.llaves.estado} → ${B.llaves.estado}`);
  const esperadas = ['kdm1', 'kdm6', 'kdxe', 'kdxf', 'kdxg', 'sqliov', 'kdc126', 'kdcn26', ...A.llaves.tablas.flatMap((t) => [`poliza:${t}`, `maximo:${t}`])];
  const etiquetas = [...new Set([...esperadas, ...Object.keys(A.filas), ...Object.keys(B.filas)])].filter((e) => !e.startsWith('nuevas:'));
  for (const e of etiquetas) {
    const falta = [!(e in A.filas) && 'antes', !(e in B.filas) && 'después'].filter(Boolean);
    if (falta.length) { console.log(`⚠️ ${e}: NO SE LEYÓ en la foto de ${falta.join(' ni en la de ')} (ver los errores: ¿permiso?); no se compara`); continue; }
    const l = compararFilas(e, A.filas[e], B.filas[e]);
    console.log(`${e} (${A.filas[e].length} → ${B.filas[e].length} filas): ${l.length ? '' : 'sin cambios'}`);
    l.forEach((x) => console.log(x));
  }
  for (const e of Object.keys(B.filas).filter((x) => x.startsWith('nuevas:'))) {
    const n = B.filas[e];
    console.log(`${e}: ${n.length ? `${n.length} renglones de pólizas que nacieron entre las dos fotos (pueden ser de otras personas)` : 'ninguna póliza nueva'}`);
    n.forEach((f) => console.log(`  + ${llaveDe(e, f)}: cuenta ${corto(f.c3)} ${corto(f.c4)} ${corto(f.c5)} · documento ${corto(f.c15)}-${corto(f.c16)}-${corto(f.c17)} ${corto(f.c19)}`));
  }
  if (!Object.keys(B.filas).some((x) => x.startsWith('nuevas:'))) console.log('⚠️ No se buscaron pólizas nuevas: la foto de después no recibió la de antes, o esa consulta falló');
  for (const [que, f] of [['antes', A], ['después', B]]) if (f.errores?.length) console.log(`⚠️ Errores en la foto de ${que}: ${f.errores.join(' · ')}`);
}

module.exports = { foto, comparar, compararFilas, llaveDe };

if (require.main === module) {
  const [, , cmd, x, y, z] = process.argv;
  if (cmd === 'foto') foto(x, y, z);
  else if (cmd === 'comparar') comparar(x, y);
  else { console.error('Uso: foto <sucursal> <folio-gasto> [antes.json] | comparar <antes.json> <despues.json>'); process.exit(1); }
}
