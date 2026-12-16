/* eslint-disable no-console */
/**
 * `[CSU.GL.1]` C0 — La consulta de la factura global de contado (`factura-global.sql.ts`) contra un Postgres real, con su
 * regla (`factura-global.ts`), cargadas tal cual con jiti (anexo TF §8i).
 *
 * Siembra en una transacción que se revierte tres días de 2099 de dos sucursales que no existen (`Z7` y `Z8`), con un
 * ticket por caso, y afirma lo que se calculó A MANO (la tabla de `CASOS` y la de `DIAS`): cuánto lleva la global, cuánto su
 * factura, qué se facturó dos veces y qué faltó. Lo que cada caso cuida:
 *
 *   · la global trae sus renglones SIN impuestos: ningún importe sale de ahí (todos traen 1.00 a propósito);
 *   · el ticket partido entre su factura y la global no está facturado dos veces, aunque los dos apunten al mismo renglón;
 *   · una factura o una global canceladas no cubren; una factura que sólo apunta desde la cabecera cubre todo;
 *   · la devolución se ve por la factura que nació del ticket; una devolución cancelada no cuenta;
 *   · dos facturas vivas del mismo ticket lo cubren una vez: no es «de más» de la global;
 *   · un ticket cuyos renglones no han llegado va entero con quien lo tomó;
 *   · una factura puede llevar fecha anterior a su ticket, y una global, dos semanas después;
 *   · el mismo folio en otra caja o en otra sucursal es otro ticket;
 *   · una fila que la réplica trae de otra sucursal (`c1` distinto) no cuenta;
 *   · la global que no suma lo que llevan sus tickets, o cuyos renglones no han llegado, no «cuadra»;
 *   · un ticket cancelado o de un cliente con nombre no es del contado;
 *   · el corte es el del turno del ticket: la caja sin corte espera.
 *
 * Corre como `app_runtime` con su tenant; con otro tenant no se ve el CFDI (RLS). Sin el ODS en el destino: NO MEDIDO.
 *
 *   DATABASE_URL_NEW=… node database/tests/test-newdb-csugl1-factura-global.js
 */
const path = require('path');
const { Client } = require('pg');

const URL = process.env.DATABASE_URL_NEW || process.env.DST_URL
  || (() => { throw new Error('falta la URL de la DB destino: exporta DATABASE_URL_NEW'); })();
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-csugl1-factura-global', { url: URL });
const { noMedido, correr } = require('./_lib/no-medido');

const REPO = path.resolve(__dirname, '../..');
const jiti = require(path.join(REPO, 'node_modules/jiti'))(__filename, { alias: { '@megadulces/contracts': path.join(REPO, 'libs/contracts/src/index.ts') } });
const L = path.join(REPO, 'libs/finance/src/lib/cortes-sucursales');
const S = jiti(path.join(L, 'factura-global.sql.ts'));
const T = jiti(path.join(L, 'factura-global.ts'));
const pg = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ff';
const SUC = 'Z7';
const SUC2 = 'Z8';
const DESDE = '2099-03-09';
const DIA = '2099-03-10';
const HASTA = '2099-03-11';

let ok = 0; let fail = 0;
const check = (label, cond, detail = '') => {
  if (cond) { ok++; console.log(`  ✔ ${label}`); }
  else { fail++; console.log(`  ✖ ${label}${detail ? ` — ${detail}` : ''}`); }
};
const igual = (label, real, esperado) => check(label, JSON.stringify(real) === JSON.stringify(esperado),
  `esperado ${JSON.stringify(esperado)}, dio ${JSON.stringify(real)}`);

/**
 * Cada ticket: sus renglones `[renglón, cantidad, importe con impuestos]`, y qué parte (en cantidad) lleva cada documento.
 * Lo esperado se escribió a mano: `[motivo de quedar fuera, cubierto, tomado, de más, de menos]`.
 */
const CASOS = [
  { folio: 'A', r: [[1, 2, 60], [2, 1, 40]], global: { G1: [[1, 2], [2, 1]] }, espera: [null, 0, 100, 0, 0] },
  { folio: 'B', r: [[1, 1, 100]], factura: { tipo: 5, folio: 'F-B', r: [[1, 1]], nota: 'N-B' }, global: { G1: [[1, 1]] }, espera: ['devuelto', 100, 100, 100, 0] },
  // Igual que B: en la lista caen en el mismo grupo y sus importes se suman.
  { folio: 'B2', r: [[1, 1, 50]], factura: { tipo: 5, folio: 'F-B2', r: [[1, 1]], nota: 'N-B2' }, global: { G1: [[1, 1]] }, espera: ['devuelto', 50, 50, 50, 0] },
  // Partido: la factura lleva el renglón 1 y la mitad del 2 (200 + 150); la global, la otra mitad y el 3 (150 + 500).
  { folio: 'C', r: [[1, 10, 200], [2, 10, 300], [3, 10, 500]], factura: { tipo: 12, folio: 'F-C', r: [[1, 10], [2, 5]] }, global: { G1: [[2, 5], [3, 10]] }, espera: [null, 350, 650, 0, 0] },
  { folio: 'D', r: [[1, 1, 100]], espera: [null, 0, 0, 0, 100] },
  // El mismo folio en otra caja es otro ticket. Kepler ya lo tomó completo: su corte, que no se ve cerrado, deja de importar.
  { folio: 'D', caja: 2, r: [[1, 1, 100]], global: { G2: [[1, 1]] }, espera: [null, 0, 100, 0, 0] },
  { folio: 'E', r: [[1, 1, 100]], factura: { tipo: 5, folio: 'F-E', r: null }, espera: ['facturado', 100, 0, 0, 0] },
  { folio: 'F', r: [[1, 1, 100]], factura: { tipo: 5, folio: 'F-F', r: [[1, 1]], cancelada: true }, global: { G1: [[1, 1]] }, espera: [null, 0, 100, 0, 0] },
  { folio: 'G', caja: 2, r: [[1, 1, 100]], espera: ['sin_corte', 0, 0, 0, 0] },
  { folio: 'H', r: [[1, 1, 100]], cancelado: true, espera: null },
  { folio: 'I', r: [[1, 1, 100]], cliente: '20625', espera: null },
  { folio: 'J', r: [[1, 1, 100]], global: { GX: [[1, 1]] }, espera: [null, 0, 0, 0, 100] },
  { folio: 'K', r: [[1, 1, 100]], global: { G1: [[1, 1]], G2: [[1, 1]] }, espera: [null, 0, 200, 100, 0] },
  // Sin factura y la global tomó el renglón 1 y la mitad del 2 (200 + 150): falta la otra mitad.
  { folio: 'L', r: [[1, 10, 200], [2, 10, 300]], global: { G1: [[1, 10], [2, 5]] }, espera: [null, 0, 350, 0, 150] },
  { folio: 'M', r: [[1, 1, 100]], factura: { tipo: 5, folio: 'F-M', r: [[1, 1]], fecha: '2099-03-05' }, espera: ['facturado', 100, 0, 0, 0] },
  { folio: 'N', r: [[1, 1, 100]], factura: { tipo: 5, folio: 'F-N', r: [[1, 1]], nota: 'N-N', notaCancelada: true }, espera: ['facturado', 100, 0, 0, 0] },
  { folio: 'O', r: [[1, 1, 100]], factura: { tipo: 12, folio: 'F-O', r: [[1, 1]], nota: 'N-O', notaTipo: 21 }, espera: ['devuelto', 100, 0, 0, 0] },
  // Los renglones del ticket no han llegado: entero con quien lo tomó.
  { folio: 'P', r: [], total: 100, factura: { tipo: 5, folio: 'F-P', r: null }, espera: ['facturado', 100, 0, 0, 0] },
  { folio: 'Q', r: [], total: 100, global: { G1: [[1, 1]] }, espera: [null, 0, 100, 0, 0] },
  { folio: 'R', r: [[1, 1, 100]], factura: { tipo: 5, folio: 'F-R', r: [[1, 1]], otra: { tipo: 12, folio: 'F-R2', r: [[1, 1]] } }, espera: ['facturado', 100, 0, 0, 0] },
  // El día anterior, con su global; el siguiente, timbrado dos semanas tarde.
  { folio: 'S', dia: DESDE, r: [[1, 1, 100]], global: { G4: [[1, 1]] }, espera: [null, 0, 100, 0, 0] },
  { folio: 'T', dia: HASTA, r: [[1, 1, 100]], global: { G5: [[1, 1]] }, espera: [null, 0, 100, 0, 0] },
  // La otra sucursal: una global que trae más que sus tickets; una cuyos renglones no llegan; y el folio A otra vez, sin global.
  { folio: 'U', suc: SUC2, dia: DESDE, r: [[1, 1, 100]], global: { G6: [[1, 1]] }, espera: [null, 0, 100, 0, 0] },
  { folio: 'V', suc: SUC2, r: [[1, 1, 100]], espera: [null, 0, 0, 0, 0] },
  { folio: 'A', suc: SUC2, dia: HASTA, r: [[1, 1, 70]], espera: [null, 0, 0, 0, 0] },
];

const GLOBALES = [
  { suc: SUC, folio: 'G1', total: 1550.4 }, { suc: SUC, folio: 'G2', total: 200 }, { suc: SUC, folio: 'GX', total: 100, cancelada: true },
  { suc: SUC, folio: 'G4', fecha: DESDE, total: 100 }, { suc: SUC, folio: 'G5', fecha: '2099-03-25', total: 100 },
  { suc: SUC2, folio: 'G6', fecha: DESDE, total: 500 }, { suc: SUC2, folio: 'G7', total: 100 },
];

const c = (tickets, importe) => ({ tickets, importe });
/** Los seis días, sumados a mano de `CASOS`: del más nuevo al más viejo. */
const DIAS = [
  { sucursal: SUC, fecha: HASTA, estado: 'cuadra', cortes: { cerrados: 1, total: 1 }, vendidos: c(1, 100), deben: c(1, 100), esperan: c(0, 0), fuera: c(0, 0), partidos: 0,
    tomados: c(1, 100), de_mas: c(0, 0), de_menos: c(0, 0), difiere: 0, globales: ['G5'] },
  { sucursal: SUC2, fecha: HASTA, estado: 'por_timbrar', cortes: { cerrados: 1, total: 1 }, vendidos: c(1, 70), deben: c(1, 70), esperan: c(0, 0), fuera: c(0, 0), partidos: 0,
    tomados: c(0, 0), de_mas: c(0, 0), de_menos: c(0, 0), difiere: 0, globales: [] },
  { sucursal: SUC, fecha: DIA, estado: 'de_mas', cortes: { cerrados: 1, total: 2 }, vendidos: c(18, 3050), deben: c(9, 1850), esperan: c(1, 100), fuera: c(9, 1100), partidos: 1,
    tomados: c(9, 1750), de_mas: c(3, 250), de_menos: c(3, 350), difiere: 0, globales: ['G1', 'G2'] },
  { sucursal: SUC2, fecha: DIA, estado: 'difiere', cortes: { cerrados: 1, total: 1 }, vendidos: c(1, 100), deben: c(1, 100), esperan: c(0, 0), fuera: c(0, 0), partidos: 0,
    tomados: c(0, 0), de_mas: c(0, 0), de_menos: c(0, 0), difiere: 100, globales: ['G7'] },
  { sucursal: SUC, fecha: DESDE, estado: 'cuadra', cortes: { cerrados: 1, total: 1 }, vendidos: c(1, 100), deben: c(1, 100), esperan: c(0, 0), fuera: c(0, 0), partidos: 0,
    tomados: c(1, 100), de_mas: c(0, 0), de_menos: c(0, 0), difiere: 0, globales: ['G4'] },
  { sucursal: SUC2, fecha: DESDE, estado: 'difiere', cortes: { cerrados: 1, total: 1 }, vendidos: c(1, 100), deben: c(1, 100), esperan: c(0, 0), fuera: c(0, 0), partidos: 0,
    tomados: c(1, 100), de_mas: c(0, 0), de_menos: c(0, 0), difiere: 400, globales: ['G6'] },
];

async function sembrar(db) {
  const en = (suc, c1 = suc) => {
    const meter = (tabla, fila) => {
      const cols = Object.keys(fila);
      const marcas = cols.map((_, i) => `$${i + 3}`).join(', ');
      return db.query(`INSERT INTO kepler_ods.${tabla} (sucursal, c1, ${cols.join(', ')}) VALUES ($1, $2, ${marcas})`, [suc, c1, ...Object.values(fila)]);
    };
    return { meter, doc: (c4, c5, c6, extra) => meter('kdm1', { c2: 'U', c3: 'D', c4, c5, c6, c9: DIA, c43: 'F', ...extra }) };
  };
  // Un turno por día en la caja 1, con su corte; el 9 de la caja 2 de Z7, abierto.
  const turno = { [DESDE]: 24, [DIA]: 25, [HASTA]: 26 };
  for (const suc of [SUC, SUC2]) {
    const { meter, doc } = en(suc);
    for (const [dia, n] of Object.entries(turno)) {
      await meter('kdpv_folio_caja', { c2: '1', c3: n, c4: 0, c5: dia, c10: dia });
      await doc(23, 1, `CORTE${n}`, { c9: dia });
      await meter('kdue', { c2: 'CONTADO', c3: 'D', c4: 23, c5: 1, c6: `CORTE${n}`, c7: dia, c16: `Caja 1-${n}`, c29: 'C' });
    }
  }
  for (const g of GLOBALES) {
    await en(g.suc).doc(6, 1, g.folio, { c9: g.fecha ?? DIA, c10: 'CONTADO', c16: g.total, c43: g.cancelada ? 'C' : 'F', c67: '07', c68: '2099-03-11', c69: '16:40' });
  }
  let renglon = 0;
  for (const t of CASOS) {
    const { meter, doc } = en(t.suc ?? SUC);
    const ligar = async (c4, c6, caja, folio, rs) => {
      for (const [r, q] of rs) {
        await meter('kdm2', { c2: 'U', c3: 'D', c4, c5: 1, c6, c7: ++renglon, c9: q, c13: 1, c19: 'D', c20: 10, c21: caja, c22: folio, c23: r });
      }
    };
    const caja = t.caja ?? 1, dia = t.dia ?? DIA;
    const total = t.total ?? t.r.reduce((s, x) => s + x[2], 0);
    await doc(10, caja, t.folio, { c9: dia, c10: t.cliente ?? 'CONTADO', c16: total, c80: caja === 1 ? String(turno[dia]) : '9', c43: t.cancelado ? 'C' : 'F' });
    for (const [r, q, importe] of t.r) await meter('kdm2', { c2: 'U', c3: 'D', c4: 10, c5: caja, c6: t.folio, c7: r, c9: q, c13: importe });
    for (const [g, rs] of Object.entries(t.global ?? {})) await ligar(6, g, caja, t.folio, rs);
    for (const f of [t.factura, t.factura?.otra]) {
      if (!f) continue;
      await doc(f.tipo, 1, f.folio, { c9: f.fecha ?? dia, c10: 'CONTADO', c36: 'D', c37: 10, c38: caja, c39: t.folio, c43: f.cancelada ? 'C' : 'F' });
      if (f.r) await ligar(f.tipo, f.folio, caja, t.folio, f.r);
      if (f.nota) await doc(f.notaTipo ?? 25, 1, f.nota, { c3: 'A', c36: 'D', c37: f.tipo, c38: 1, c39: f.folio, c43: f.notaCancelada ? 'C' : 'F' });
    }
  }
  // Lo que la réplica de Z7 trae de Z8: un ticket, la factura del ticket D y una global. Nada de esto es de Z7.
  const ajena = en(SUC, SUC2);
  await ajena.doc(10, 1, 'AJENO', { c10: 'CONTADO', c16: 999, c80: '25' });
  await ajena.doc(5, 1, 'F-AJENA', { c10: 'CONTADO', c36: 'D', c37: 10, c38: 1, c39: 'D' });
  await ajena.doc(6, 1, 'G-AJENA', { c10: 'CONTADO', c16: 100 });
  await ajena.meter('kdm2', { c2: 'U', c3: 'D', c4: 6, c5: 1, c6: 'G-AJENA', c7: ++renglon, c9: 1, c13: 1, c19: 'D', c20: 10, c21: 1, c22: 'D', c23: 1 });
  await db.query(`INSERT INTO fiscal.cfdis (tenant_id, uuid, rol, serie, folio, total, fecha)
     VALUES ($1, 'UUID-DE-PRUEBA-G1', 'emitidas', $2, 'G1', 1550.43, '2099-03-11')`, [TENANT, `${SUC}UD0601`]);
}

correr(async () => {
  const db = new Client({ connectionString: URL, application_name: 'test-csugl1' });
  await db.connect();
  try {
    const { rows: [hay] } = await db.query(`SELECT to_regclass('kepler_ods.kdm1') IS NOT NULL AND to_regclass('kepler_ods.kdm2') IS NOT NULL
      AND to_regclass('kepler_ods.kdpv_folio_caja') IS NOT NULL AND to_regclass('kepler_ods.kdue') IS NOT NULL
      AND to_regclass('fiscal.cfdis') IS NOT NULL AS si, EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') AS rol`);
    if (!hay.si) noMedido('el destino no tiene kepler_ods (kdm1, kdm2, kdue, kdpv_folio_caja) o fiscal.cfdis');
    if (!hay.rol) noMedido('el destino no tiene el rol app_runtime');
    await db.query('BEGIN');
    await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT]);
    await sembrar(db);
    await db.query('SET LOCAL ROLE app_runtime');

    const AMBAS = [SUC, SUC2];
    const crudos = (await db.query(pg(S.SQL_TICKETS_FACTURA_GLOBAL), T.parametrosFacturaGlobal(AMBAS, DESDE, HASTA))).rows;
    const globales = (await db.query(pg(S.SQL_GLOBALES), T.parametrosGlobales(AMBAS, DESDE, HASTA))).rows;
    const grupos = (await db.query(pg(S.SQL_GRUPOS_FACTURA_GLOBAL), T.parametrosFacturaGlobal(AMBAS, DESDE, HASTA))).rows;

    console.log('\nCada ticket, contra lo calculado a mano');
    const por = new Map(crudos.map((t) => [`${t.sucursal}|${t.caja}|${t.folio}`, T.ticketFacturaGlobal(t, t.fecha === DIA && t.sucursal === SUC)]));
    for (const k of CASOS) {
      const t = por.get(`${k.suc ?? SUC}|${k.caja ?? 1}|${k.folio}`);
      igual(`ticket ${k.folio} de la caja ${k.caja ?? 1} de ${k.suc ?? SUC}`, t ? [t.fuera, t.cubierto, t.tomado, t.de_mas, t.de_menos] : null, k.espera);
    }
    igual('no sale ningún otro ticket', crudos.length, CASOS.filter((k) => k.espera).length);
    igual('el devuelto dice su factura y su nota', [por.get('Z7|1|B')?.facturas, por.get('Z7|1|B')?.devoluciones], [['UD0501-F-B'], ['UA2501-N-B']]);
    igual('las dos facturas de un ticket salen las dos; la nota cancelada no', [por.get('Z7|1|R')?.facturas, por.get('Z7|1|N')?.devoluciones], [['UD0501-F-R', 'UD1201-F-R2'], []]);

    console.log('\nLos días, sumados a mano');
    const forma = (d) => Object.fromEntries(Object.keys(DIAS[0]).map((k) => [k, k === 'globales' ? d.globales.map((g) => g.folio) : d[k]]));
    const lista = T.armarDias(grupos, globales).map(forma), detalle = T.armarDias(crudos, globales).map(forma);
    igual('la lista trae los seis días, del más nuevo al más viejo', lista.map((d) => `${d.fecha} ${d.sucursal}`), DIAS.map((d) => `${d.fecha} ${d.sucursal}`));
    DIAS.forEach((d, i) => {
      igual(`${d.sucursal} del ${d.fecha}, en la lista (por grupos)`, lista[i], d);
      igual(`${d.sucursal} del ${d.fecha}, en el detalle (ticket por ticket)`, detalle[i], d);
    });
    // La suma por otro camino: el contado vivo, directo de la cabecera de los tickets.
    const { rows: [directo] } = await db.query(`SELECT count(*)::int AS tickets, sum(c16)::float AS importe FROM kepler_ods.kdm1
      WHERE sucursal = ANY($1) AND c1 = sucursal AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c10 = 'CONTADO' AND c43 <> 'C' AND c9::date BETWEEN $2 AND $3`, [AMBAS, DESDE, HASTA]);
    igual('vendido = la suma de los tickets leída aparte', lista.reduce((s, d) => c(s.tickets + d.vendidos.tickets, s.importe + d.vendidos.importe), c(0, 0)), directo);

    console.log('\nLa global y su CFDI');
    igual('viva, con su total, quién, cuándo y su CFDI',
      globales.filter((g) => ['G1', 'G2'].includes(g.folio)).map((g) => [g.folio, g.total, g.usuario, g.capturada, g.hora, g.uuid, g.total_cfdi]), [
        ['G1', '1550.40', '07', '2099-03-11', '16:40', 'UUID-DE-PRUEBA-G1', '1550.43'],
        ['G2', '200.00', '07', '2099-03-11', '16:40', null, null]]);
    igual('la cancelada y la ajena no salen; la que no tiene renglones lo dice', globales.map((g) => [g.folio, g.con_tickets]),
      [['G1', true], ['G2', true], ['G4', true], ['G5', true], ['G6', true], ['G7', false]]);
    await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [OTRO]);
    const ajeno = (await db.query(pg(S.SQL_GLOBALES), T.parametrosGlobales([SUC], DIA, DIA))).rows;
    check('con otro tenant, el CFDI no se ve', ajeno.length === 4 && ajeno.every((g) => g.uuid === null), JSON.stringify(ajeno));
  } finally {
    await db.query('ROLLBACK').catch(() => null);
    await db.end();
  }
  console.log(`\n${ok} bien, ${fail} mal`);
  process.exit(fail ? 1 : 0);
});
