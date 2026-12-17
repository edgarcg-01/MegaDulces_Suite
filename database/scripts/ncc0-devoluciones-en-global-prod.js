/**
 * `[NCC.0.2]` Las devoluciones de contado y la factura global, renglón por renglón, contra PROD y sólo lectura.
 *
 *   node database/scripts/ncc0-devoluciones-en-global-prod.js [desde] [hasta]   (default: 2026-10-01 a ayer en México)
 *
 * La cadena: nota `U-A-21`/`U-A-25` → factura `U-D-5`/`U-D-12` → ticket `U-D-10` → global `U-D-6` viva. Se arma por los
 * renglones (`kdm2.c19`–`c23`); una nota sin liga no se ve y se cuenta aparte. Antes de oct-2026 casi ninguna traía liga.
 * ⛔ El repo es público: imprime conteos y folios, nunca importes ni nombres.
 *
 * Controles (ley 4). Sale con 2 si uno falla y con 3 si uno se quedó sin qué comparar:
 *  1. La cadena cierra: cada renglón devuelto lo tomó una global, sigue abierto en su ticket o se volvió a facturar.
 *  2. El mecanismo (`[NCC.0.3]`): en el que sigue abierto, lo pendiente del ticket (`kdm2.c24`) es lo devuelto en ese renglón, sumando todas sus notas; y en los
 *     convertidos SIN devolución es cero. Es la comparación de los dos grupos, no una foto antes y después.
 *  3. El testigo: en el XML timbrado de la global, los conceptos de ese ticket suman, con impuestos, lo que su factura no
 *     cubre MÁS lo devuelto. Lo esperado sale del ticket, su factura y la nota, nunca de la global.
 *  4. (negativo) El ticket devuelto que ninguna global tomó NO aparece en el XML de la global de su día.
 *  5. El cruce: los mismos tickets salen por la consulta de `[CSU.GL.1]` (la pantalla Factura global), que los busca al revés.
 * Dos causas conocidas se apartan por su condición, no por tolerancia, y se nombran: la global que llevó el renglón más
 * veces de las que se vendió (control 3) y la factura fechada fuera de la ventana de la pantalla (control 5).
 * Candados: clúster de prod por `system_identifier`, READ ONLY, statement_timeout, ROLLBACK. Imprime el host, nunca la URL.
 */
const path = require('path');

const REPO = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(REPO, '.env'), quiet: true });
const { Client } = require('pg');
const { urlDeProd, PROD_CLUSTER_ID } = require('./lib/destino-prod.js');
const jiti = require(path.join(REPO, 'node_modules/jiti'))(__filename, { alias: { '@megadulces/contracts': path.join(REPO, 'libs/contracts/src/index.ts') } });
const L = path.join(REPO, 'libs/finance/src/lib/cortes-sucursales');
const S = jiti(path.join(L, 'factura-global.sql.ts'));
const T = jiti(path.join(L, 'factura-global.ts'));

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const SUCURSALES = ['01', '02', '03', '04', '05', '06', '07', '08'];
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const restar = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const desde = process.argv[2] || '2026-10-01';
const hasta = process.argv[3] || restar(hoy, 1);
const pg = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };
const igual = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-6;

/** Los renglones devueltos de una sucursal, con lo que tomó la global, lo que sigue pendiente y las facturas vivas del ticket. */
const SQL_CADENA = `
WITH n AS MATERIALIZED (
  SELECT h.c4::int AS tipo_n, h.c5, h.c6, btrim(h.c6) AS nota, h.c9::date AS dia, btrim(h.c67) AS quien FROM kepler_ods.kdm1 h
   WHERE h.sucursal = $1 AND h.c1 = $1 AND h.c2 = 'U' AND h.c3 = 'A' AND h.c4 IN (21, 25) AND coalesce(h.c43, '') <> 'C' AND h.c9::date BETWEEN $2 AND $3
),
nl AS MATERIALIZED (
  SELECT n.tipo_n, n.nota, n.dia, n.quien, l.c9::numeric AS devuelto, l.c20::int AS tipo_f,
         l.c20::int || '|' || l.c21::int || '|' || btrim(l.c22) || '|' || l.c23::int AS kf
    FROM n JOIN kepler_ods.kdm2 l ON l.sucursal = $1 AND l.c1 = $1 AND l.c2 = 'U' AND l.c3 = 'A' AND l.c4 = n.tipo_n AND l.c5 = n.c5 AND l.c6 = n.c6
   WHERE btrim(l.c19) = 'D' AND l.c20 IN (5, 12)
),
f AS MATERIALIZED (
  SELECT x.c4::int || '|' || x.c5::int || '|' || btrim(x.c6) || '|' || x.c7::int AS kf, x.c21::int || '|' || btrim(x.c22) AS ticket, x.c23::int AS renglon
    FROM kepler_ods.kdm2 x
   WHERE x.sucursal = $1 AND x.c1 = $1 AND x.c2 = 'U' AND x.c3 = 'D' AND x.c4 IN (5, 12) AND btrim(x.c19) = 'D' AND x.c20 = 10
     AND x.c4::int || '|' || x.c5::int || '|' || btrim(x.c6) || '|' || x.c7::int IN (SELECT kf FROM nl)
),
x AS MATERIALIZED (SELECT nl.*, f.ticket, f.renglon FROM nl LEFT JOIN f USING (kf)),
d AS MATERIALIZED (   -- toda factura viva (global o no) que llevó un renglón de esos tickets
  SELECT l.c21::int || '|' || btrim(l.c22) AS ticket, l.c23::int AS renglon, l.c4::int AS tipo, btrim(l.c6) AS folio, h.c9::date AS dia, l.c9::numeric AS cantidad
    FROM kepler_ods.kdm2 l JOIN kepler_ods.kdm1 h
      ON h.sucursal = l.sucursal AND h.c1 = l.c1 AND h.c2 = l.c2 AND h.c3 = l.c3 AND h.c4 = l.c4 AND h.c5 = l.c5 AND h.c6 = l.c6
   WHERE l.sucursal = $1 AND l.c1 = $1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 IN (3, 5, 6, 12) AND btrim(l.c19) = 'D' AND l.c20 = 10
     AND btrim(l.c22) IN (SELECT split_part(ticket, '|', 2) FROM x) AND l.c21::int || '|' || btrim(l.c22) IN (SELECT ticket FROM x)
     AND coalesce(h.c43, '') <> 'C'
),
g AS (SELECT ticket, renglon, sum(cantidad) AS tomado, array_agg(DISTINCT folio) AS globales FROM d WHERE tipo = 6 GROUP BY 1, 2),
o AS (SELECT ticket, renglon, count(*)::int AS facturas, sum(cantidad) AS cubierto, max(dia) AS dia FROM d WHERE tipo <> 6 GROUP BY 1, 2),
dev AS (SELECT ticket, renglon, sum(devuelto) AS devuelto FROM x GROUP BY 1, 2),
t AS MATERIALIZED (
  SELECT h.c5::int || '|' || btrim(h.c6) AS ticket, l.c7::int AS renglon, l.c24::numeric AS pendiente, h.c9::date AS dia, h.c10 = 'CONTADO' AS contado,
         l.c9::numeric AS cantidad, l.c13::numeric AS importe
    FROM kepler_ods.kdm1 h JOIN kepler_ods.kdm2 l
      ON l.sucursal = h.sucursal AND l.c1 = h.c1 AND l.c2 = h.c2 AND l.c3 = h.c3 AND l.c4 = h.c4 AND l.c5 = h.c5 AND l.c6 = h.c6
   WHERE h.sucursal = $1 AND h.c1 = $1 AND h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 10
     AND btrim(h.c6) IN (SELECT split_part(ticket, '|', 2) FROM x) AND h.c5::int || '|' || btrim(h.c6) IN (SELECT ticket FROM x)
),
e AS (   -- por ticket: lo que debe llevar la global si sólo suma lo no facturado más lo devuelto, y qué le pasó a sus renglones
  SELECT t.ticket, sum(t.importe * (1 - least(1, coalesce(o.cubierto, 0) / t.cantidad) + coalesce(dev.devuelto, 0) / t.cantidad)) AS esperado,
         bool_and(coalesce(o.cubierto, 0) >= t.cantidad) AS completa, bool_or(coalesce(g.tomado, 0) > t.cantidad) AS repetido, max(o.dia) AS dia_factura
    FROM t LEFT JOIN g USING (ticket, renglon) LEFT JOIN o USING (ticket, renglon) LEFT JOIN dev USING (ticket, renglon)
   WHERE t.cantidad > 0 GROUP BY 1
)
SELECT $1::text AS sucursal, x.tipo_n, x.tipo_f, x.nota, to_char(x.dia, 'YYYY-MM-DD') AS dia_nota, x.quien, x.devuelto, x.ticket, x.renglon,
       g.tomado, g.globales, coalesce(o.facturas, 0) AS facturas, t.pendiente, to_char(t.dia, 'YYYY-MM-DD') AS dia_ticket, t.contado,
       e.esperado, e.completa, e.repetido, to_char(e.dia_factura, 'YYYY-MM-DD') AS dia_factura, dev.devuelto AS devuelto_renglon
  FROM x LEFT JOIN g USING (ticket, renglon) LEFT JOIN o USING (ticket, renglon) LEFT JOIN t USING (ticket, renglon) LEFT JOIN e USING (ticket)
       LEFT JOIN dev USING (ticket, renglon)`;

/** El grupo de control del mecanismo: renglones convertidos en un día que sigue sin global, sin ninguna devolución. */
const SQL_SIN_DEVOLUCION = `
WITH f AS MATERIALIZED (
  SELECT f.sucursal, f.c4, f.c5, f.c6, f.c9::date AS dia FROM kepler_ods.kdm1 f
   WHERE f.sucursal = ANY($1) AND f.c1 = f.sucursal AND f.c2 = 'U' AND f.c3 = 'D' AND f.c4 IN (5, 12) AND coalesce(f.c43, '') <> 'C'
     AND btrim(f.c36) = 'D' AND f.c37 = 10 AND f.c9::date >= $2::date - 3
     AND NOT EXISTS (SELECT 1 FROM kepler_ods.kdm1 g WHERE g.sucursal = f.sucursal AND g.c1 = f.sucursal AND g.c2 = 'U' AND g.c3 = 'D' AND g.c4 = 6
                        AND coalesce(g.c43, '') <> 'C' AND g.c9::date = f.c9::date)
     AND NOT EXISTS (SELECT 1 FROM kepler_ods.kdm1 n WHERE n.sucursal = f.sucursal AND n.c1 = f.sucursal AND n.c2 = 'U' AND n.c3 = 'A' AND n.c4 IN (21, 25)
                        AND btrim(n.c36) = 'D' AND n.c37 = f.c4 AND n.c38 = f.c5 AND btrim(n.c39) = btrim(f.c6))
)
SELECT count(*)::int AS renglones, count(*) FILTER (WHERE t.c24::numeric = 0)::int AS en_cero
  FROM f JOIN kepler_ods.kdm2 x ON x.sucursal = f.sucursal AND x.c1 = f.sucursal AND x.c2 = 'U' AND x.c3 = 'D' AND x.c4 = f.c4 AND x.c5 = f.c5 AND x.c6 = f.c6
                               AND btrim(x.c19) = 'D' AND x.c20 = 10
  JOIN kepler_ods.kdm2 t ON t.sucursal = f.sucursal AND t.c1 = f.sucursal AND t.c2 = 'U' AND t.c3 = 'D' AND t.c4 = 10 AND t.c5 = x.c21 AND t.c6 = x.c22 AND t.c7 = x.c23`;

const SQL_XML = `SELECT xml FROM fiscal.cfdis WHERE tenant_id = public.current_tenant_id() AND rol = 'emitidas' AND tipo_comprobante = 'I'
   AND serie = $1 AND btrim(folio) = $2 AND xml IS NOT NULL LIMIT 1`;

/** Lo que lleva cada ticket en el XML de una global, con impuestos. El concepto es `UD10cc-folio-nn`. */
function ticketsDelXml(xml) {
  const por = new Map();
  for (const [c] of xml.matchAll(/<cfdi:Concepto\b[\s\S]*?<\/cfdi:Concepto>/g)) {
    const id = /NoIdentificacion="UD10(\d{2})-(\d+)-\d+"/.exec(c);
    if (!id) continue;
    const importe = Number(/\sImporte="([^"]*)"/.exec(c)[1]);
    const impuestos = [...c.matchAll(/<cfdi:Traslado\b[^>]*\sImporte="([^"]*)"/g)].reduce((s, m) => s + Number(m[1]), 0);
    const k = `${Number(id[1])}|${id[2]}`;
    por.set(k, (por.get(k) || 0) + importe + impuestos);
  }
  return por;
}

let mal = 0; let sinMedir = 0;
const control = (n, ok, detalle = '', hay = true) => {
  if (!hay) sinMedir++; else if (!ok) mal++;
  console.log(`${!hay ? 'SIN MEDIR' : ok ? 'BIEN' : 'MAL '} ${n}${detalle ? ` · ${detalle}` : ''}`);
};

(async () => {
  const u = urlDeProd() || process.env.DATABASE_URL_NEW;
  if (!u) throw new Error('Falta la URL de prod en .env');
  const c = new Client({ connectionString: u, statement_timeout: 90000, application_name: 'ncc0-devoluciones-en-global-prod' });
  await c.connect();
  console.log(`host ${c.host} · notas del ${desde} al ${hasta}\n`);
  try {
    const { rows: [{ s }] } = await c.query('SELECT system_identifier::text s FROM pg_control_system()');
    if (s !== PROD_CLUSTER_ID) throw new Error('el destino no es el clúster de prod');
    await c.query('BEGIN READ ONLY');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT]);

    const filas = [];
    for (const suc of SUCURSALES) filas.push(...(await c.query(SQL_CADENA, [suc, desde, hasta])).rows);
    const destino = (r) => (!r.ticket ? 'factura sin ticket' : r.tomado !== null ? 'la tomó la global'
      : Number(r.pendiente) > 0 ? 'sigue abierto en el ticket' : r.facturas > 1 ? 'se volvió a facturar' : 'SIN EXPLICAR');

    const tabla = {};
    for (const r of filas) {
      const o = (tabla[`U-A-${r.tipo_n} → U-D-${r.tipo_f} · ${destino(r)}`] ??= { renglones: 0, notas: new Set(), tickets: new Set() });
      o.renglones++; o.notas.add(`${r.sucursal}${r.tipo_n}${r.nota}`); o.tickets.add(`${r.sucursal}|${r.ticket}`);
    }
    console.table(Object.fromEntries(Object.entries(tabla).sort().map(([k, o]) => [k, { renglones: o.renglones, notas: o.notas.size, tickets: o.tickets.size }])));

    const { rows: reparto } = await c.query(`
      SELECT coalesce(sucursal, 'todas') AS sucursal, count(*) FILTER (WHERE c4 = 25)::int AS no_fiscales, count(*) FILTER (WHERE c4 = 21)::int AS fiscales,
             count(*) FILTER (WHERE btrim(coalesce(c39::text, '')) IN ('', '0'))::int AS sin_liga, count(DISTINCT btrim(c67))::int AS personas,
             count(*) FILTER (WHERE c16::numeric < 100)::int AS "< 100", count(*) FILTER (WHERE c16::numeric >= 100 AND c16::numeric < 1000)::int AS "100–999",
             count(*) FILTER (WHERE c16::numeric >= 1000 AND c16::numeric < 5000)::int AS "1,000–4,999", count(*) FILTER (WHERE c16::numeric >= 5000)::int AS "5,000 o más"
        FROM kepler_ods.kdm1 WHERE sucursal = ANY($1) AND c1 = sucursal AND c2 = 'U' AND c3 = 'A' AND c4 IN (21, 25) AND coalesce(c43, '') <> 'C' AND c9::date BETWEEN $2 AND $3
       GROUP BY ROLLUP (sucursal) ORDER BY sucursal NULLS LAST`, [SUCURSALES, desde, hasta]);
    console.log('Todas las notas del periodo, con liga o sin ella (NCC.0.5):');
    console.table(reparto);

    const sinExplicar = filas.filter((r) => destino(r) === 'SIN EXPLICAR');
    control('1 · cada renglón devuelto tiene destino', !sinExplicar.length,
      `${filas.length} renglones${sinExplicar.length ? ` · sin explicar ${sinExplicar.map((r) => `${r.sucursal} ${r.ticket}|${r.renglon}`).join(', ')}` : ''}`, filas.length > 0);

    // Un renglón puede tener varias devoluciones (07, 16-dic: 55 y 6 piezas, pendiente 61): se compara contra la suma del renglón.
    const unaPorRenglon = (rs) => [...new Map(rs.map((r) => [`${r.sucursal}|${r.ticket}|${r.renglon}`, r])).values()];
    const abiertos = unaPorRenglon(filas.filter((r) => destino(r) === 'sigue abierto en el ticket'));
    const exactos = abiertos.filter((r) => igual(r.pendiente, r.devuelto_renglon));
    const { rows: [otros] } = await c.query(SQL_SIN_DEVOLUCION, [SUCURSALES, hoy]);
    control('2a · lo pendiente del ticket = lo devuelto', exactos.length === abiertos.length, `${exactos.length} de ${abiertos.length}`, abiertos.length > 0);
    control('2b · convertido sin devolución: pendiente cero', otros.en_cero === otros.renglones, `${otros.en_cero} de ${otros.renglones}, días sin global todavía`, otros.renglones > 0);

    const tomadas = filas.filter((r) => r.tomado !== null);
    const tomados = unaPorRenglon(tomadas);
    const distintas = tomados.filter((r) => !igual(r.tomado, r.devuelto_renglon));
    console.log(`     la global tomó la cantidad devuelta en ${tomados.length - distintas.length} de ${tomados.length} renglones${distintas.length ? ` · distinta en ${distintas.map((r) => `${r.sucursal} ${r.ticket}|${r.renglon}`).join(', ')}` : ''}`);

    // El XML de cada global se lee una vez: pesan hasta medio mega.
    const leidos = new Map();
    const xmlDe = async (suc, folio) => {
      const k = `${suc}|${folio}`;
      if (!leidos.has(k)) { const { rows: [r] } = await c.query(SQL_XML, [`${suc}UD0601`, folio]); leidos.set(k, r ? ticketsDelXml(r.xml) : null); }
      return leidos.get(k);
    };
    const porTicket = new Map();
    for (const r of tomadas) {
      const k = `${r.sucursal}|${r.ticket}`;
      const o = porTicket.get(k) ?? { ...r, globales: new Set() };
      r.globales.forEach((g) => o.globales.add(g)); porTicket.set(k, o);
    }
    const conversion = {};
    for (const o of porTicket.values()) { const f = (conversion[o.sucursal] ??= { 'todo el ticket': 0, 'sólo una parte': 0 }); f[o.completa ? 'todo el ticket' : 'sólo una parte']++; }
    console.log('Lo que la caja convirtió antes de devolver (lo convertido y no devuelto se queda sin CFDI; el resto del ticket va a la global):');
    console.table(conversion);

    let cuadran = 0; let sinXml = 0; const noCuadran = []; const repetidos = [];
    for (const o of porTicket.values()) {
      const xmls = [];
      for (const g of o.globales) xmls.push(await xmlDe(o.sucursal, g));
      if (xmls.some((x) => !x)) { sinXml++; continue; }
      if (o.repetido) { repetidos.push(`${o.sucursal} ${o.ticket} en la ${[...o.globales].join('+')}`); continue; }
      const enXml = xmls.reduce((n, x) => n + (x.get(o.ticket) || 0), 0);
      if (Math.abs(enXml - Number(o.esperado)) <= 0.05) cuadran++; else noCuadran.push(`${o.sucursal} ${o.ticket}`);
    }
    const medidos = cuadran + noCuadran.length;
    control('3 · el XML de la global lleva lo no facturado más lo devuelto', !noCuadran.length,
      `${cuadran} de ${medidos} tickets, ${sinXml} sin XML en la Suite${noCuadran.length ? ` · no cuadran ${noCuadran.join(', ')}` : ''}`, medidos > 0);
    if (repetidos.length) console.log(`     ⚠ la global llevó el renglón más veces de las que se vendió: ${repetidos.join(', ')}`);

    const fuera = new Map();
    for (const r of filas) if (r.ticket && r.tomado === null && r.dia_ticket && !porTicket.has(`${r.sucursal}|${r.ticket}`)) fuera.set(`${r.sucursal}|${r.ticket}`, r);
    let ausentes = 0; const colados = []; let sinGlobal = 0;
    for (const r of fuera.values()) {
      const { rows } = await c.query(`SELECT btrim(c6) AS folio FROM kepler_ods.kdm1 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 6 AND coalesce(c43, '') <> 'C' AND c9::date = $2`, [r.sucursal, r.dia_ticket]);
      const xmls = [];
      for (const g of rows) { const x = await xmlDe(r.sucursal, g.folio); if (x) xmls.push(x); }
      if (!xmls.length) { sinGlobal++; continue; }
      if (xmls.some((x) => x.has(r.ticket))) colados.push(`${r.sucursal} ${r.ticket}`); else ausentes++;
    }
    control('4 · (negativo) el que ninguna global tomó no está en su XML', !colados.length,
      `${ausentes} ausentes, ${sinGlobal} sin XML de ese día${colados.length ? ` · están ${colados.join(', ')}` : ''}`, ausentes + colados.length > 0);

    // La consulta de la pantalla parte de los tickets del día y busca qué sobró; ésta parte de las notas. Por fecha del ticket, y sólo contado.
    const enRango = tomadas.filter((r) => r.contado && r.dia_ticket >= desde && r.dia_ticket <= hasta);
    const tardia = (r) => r.dia_factura < restar(r.dia_ticket, S.FACTURA_DIAS_ANTES);
    const aqui = new Set(enRango.filter((r) => !tardia(r)).map((r) => `${r.sucursal}|${r.ticket}`));
    const noVe = new Set(enRango.filter(tardia).map((r) => `${r.sucursal} ${r.ticket} (factura del ${r.dia_factura}, ticket del ${r.dia_ticket})`));
    const alla = new Set();
    for (const suc of SUCURSALES) {
      for (let a = desde; a <= hasta; a = restar(a, -28)) {
        const b = restar(a, -27) < hasta ? restar(a, -27) : hasta;
        for (const t of (await c.query(pg(S.SQL_TICKETS_FACTURA_GLOBAL), T.parametrosFacturaGlobal([suc], a, b))).rows) {
          if (Number(t.exceso) > 0 && t.notas) alla.add(`${t.sucursal}|${t.caja}|${t.folio}`);
        }
      }
    }
    const soloAqui = [...aqui].filter((k) => !alla.has(k)); const soloAlla = [...alla].filter((k) => !aqui.has(k));
    control('5 · los mismos tickets que la pantalla Factura global', !soloAqui.length && !soloAlla.length,
      `${aqui.size} aquí, ${alla.size} allá${soloAqui.length ? ` · sólo aquí ${soloAqui.join(', ')}` : ''}${soloAlla.length ? ` · sólo allá ${soloAlla.join(', ')}` : ''}`, aqui.size + alla.size > 0);
    if (noVe.size) console.log(`     ⚠ la pantalla no los ve, por la fecha de su factura: ${[...noVe].join(', ')}`);
  } finally {
    await c.query('ROLLBACK').catch(() => undefined);
    await c.end();
  }
  console.log(mal ? `\n${mal} controles en rojo` : sinMedir ? `\n${sinMedir} sin medir` : '\nLos controles pasan');
  process.exit(mal ? 2 : sinMedir ? 3 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
