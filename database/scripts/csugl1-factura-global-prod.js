/**
 * `[CSU.GL.1]` La factura global de contado por su camino real, contra PROD, sólo lectura (anexo TF §8i).
 *
 *   node database/scripts/csugl1-factura-global-prod.js [desde] [hasta]   (default: los 7 días que terminan ayer en México)
 *
 * Las consultas de `factura-global.sql.ts` y la regla de `factura-global.ts`, cargadas tal cual con jiti. Imprime los
 * estados por sucursal y los días por atender. Sale con 2 si falla un control.
 *
 * Controles (ley 4: la suma, uno por documento y un testigo externo):
 *  1. La suma por otro camino: el contado de cada día, sumado directo de la cabecera de los tickets, = debe entrar + espera su
 *     corte + ya con factura, en centavos; en tickets, menos los que están en los dos.
 *  2. Por documento: la cabecera de cada global (`kdm1.c16`) contra la suma de lo que llevan sus tickets, con todos los días
 *     que tocó. Tolerancia: 5 centavos por ticket (Kepler redondea los impuestos renglón por renglón) y 1 peso de piso.
 *  3. Ninguna global viva fechada dentro del periodo se queda sin un día (los bordes no cuentan: pueden ser de otro día).
 *  4. El testigo: el total del CFDI de cada global contra su cabecera, a 5 centavos por ticket. Sin CFDI se cuenta aparte.
 *  5. Negativo: si se ignoraran las otras facturas, lo «de más» tiene que desaparecer. Si no cambia, la consulta no las ve.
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
const restar = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const hasta = process.argv[3] || restar(hoy, 1);
const desde = process.argv[2] || restar(hasta, 6);
const pg = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };
const cent = (v) => Math.round(Number(v) * 100);
const tolerancia = (tickets) => Math.max(100, tickets * 5);

let mal = 0;
/** Un control sin nada que comparar no es BIEN ni MAL: dice SIN MEDIR, y el guion no termina en verde. */
let sinMedir = 0;
const control = (n, ok, detalle = '', hay = true) => {
  if (!hay) sinMedir++; else if (!ok) mal++;
  console.log(`${!hay ? 'SIN MEDIR' : ok ? 'BIEN' : 'MAL '} ${n}${detalle ? ` · ${detalle}` : ''}`);
};

(async () => {
  const u = urlDeProd() || process.env.DATABASE_URL_NEW;
  if (!u) throw new Error('Falta la URL de prod en .env');
  const c = new Client({ connectionString: u, statement_timeout: 60000, application_name: 'csugl1-factura-global-prod' });
  await c.connect();
  console.log(`host ${c.host} · del ${desde} al ${hasta}`);
  try {
    const { rows: [{ s }] } = await c.query('SELECT system_identifier::text s FROM pg_control_system()');
    if (s !== PROD_CLUSTER_ID) throw new Error('el destino no es el clúster de prod');
    await c.query('BEGIN READ ONLY');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT]);
    const t0 = Date.now();
    const grupos = (await c.query(pg(S.SQL_GRUPOS_FACTURA_GLOBAL), T.parametrosFacturaGlobal(SUCURSALES, desde, hasta))).rows;
    const t1 = Date.now();
    const globales = (await c.query(pg(S.SQL_GLOBALES), T.parametrosGlobales(SUCURSALES, desde, hasta))).rows;
    console.log(`lista ${t1 - t0} ms (${grupos.length} grupos) · globales ${Date.now() - t1} ms (${globales.length})\n`);
    const dias = T.armarDias(grupos, globales);

    const tabla = {};
    for (const d of dias) { const f = (tabla[d.sucursal] ??= {}); f[d.estado] = (f[d.estado] || 0) + 1; }
    console.table(tabla);
    console.table(dias.filter((d) => !['cuadra', 'sin_venta'].includes(d.estado)).map((d) => ({
      sucursal: d.sucursal, dia: d.fecha, estado: d.estado, globales: d.globales.map((g) => g.folio).join(' '), deben: d.deben.tickets, esperan: d.esperan.tickets, difiere: d.difiere,
      de_mas: d.de_mas.tickets, de_menos: d.de_menos.tickets, cortes: `${d.cortes.cerrados}/${d.cortes.total}`,
    })));

    const directo = new Map((await c.query(`SELECT sucursal, to_char(c9::date, 'YYYY-MM-DD') AS fecha, count(*)::int AS tickets, sum(round(c16::numeric, 2)) AS importe
        FROM kepler_ods.kdm1 WHERE sucursal = ANY($1) AND c1 = sucursal AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c10 = 'CONTADO'
         AND c43 IS DISTINCT FROM 'C' AND c9::date BETWEEN $2 AND $3 GROUP BY 1, 2`, [SUCURSALES, desde, hasta])).rows.map((r) => [`${r.sucursal}|${r.fecha}`, r]));
    const noSuman = dias.filter((d) => {
      const r = directo.get(`${d.sucursal}|${d.fecha}`);
      return !r || r.tickets !== d.deben.tickets + d.esperan.tickets + d.fuera.tickets - d.partidos
        || cent(r.importe) !== cent(d.deben.importe) + cent(d.esperan.importe) + cent(d.fuera.importe);
    });
    control('1 · el contado leído aparte = debe entrar + espera + ya con factura', !noSuman.length && directo.size === dias.length,
      `${directo.size} días${noSuman.length ? ` · no suman ${noSuman.map((d) => `${d.sucursal} ${d.fecha}`).join(', ')}` : ''}`, directo.size > 0);

    // Por documento: lo tomado de cada global. Un grupo tomado por dos globales no se puede repartir: se suman juntas.
    const llevan = new Map();
    for (const g of grupos) {
      if (!g.globales.length) continue;
      const k = `${g.sucursal}|${g.globales.join('+')}`;
      const x = llevan.get(k) ?? { tickets: 0, importe: 0 };
      x.tickets += g.tickets; x.importe += cent(g.tomado); llevan.set(k, x);
    }
    const porGlobal = new Map(globales.map((g) => [`${g.sucursal}|${g.folio}`, { g, tickets: 0, importe: 0, compartida: false }]));
    for (const [k, x] of llevan) {
      const [suc, folios] = k.split('|');
      for (const f of folios.split('+')) {
        const p = porGlobal.get(`${suc}|${f}`);
        if (!p) { control('2 · la cabecera de la global existe', false, `${suc} ${f}`); continue; }
        p.tickets += x.tickets; p.importe += x.importe; if (folios.includes('+')) p.compartida = true;
      }
    }
    const dentro = [...porGlobal.values()].filter((p) => p.g.fecha >= restar(desde, -2) && p.g.fecha <= restar(hasta, 2));
    const medibles = dentro.filter((p) => p.tickets && !p.compartida);
    const difieren = medibles.filter((p) => Math.abs(cent(p.g.total) - p.importe) > tolerancia(p.tickets));
    control('2 · la cabecera de cada global = lo que llevan sus tickets', !difieren.length,
      `${medibles.length} globales${difieren.length ? ` · difieren ${difieren.map((p) => `${p.g.sucursal} ${p.g.folio}`).join(', ')}` : ''}`, medibles.length > 0);
    const sueltas = dentro.filter((p) => !p.tickets);
    control('3 · ninguna global viva se queda sin su día', !sueltas.length, sueltas.map((p) => `${p.g.sucursal} ${p.g.folio}`).join(', '), dentro.length > 0);
    const conCfdi = medibles.filter((p) => p.g.total_cfdi !== null);
    const malCfdi = conCfdi.filter((p) => Math.abs(cent(p.g.total_cfdi) - cent(p.g.total)) > tolerancia(p.tickets));
    control('4 · el CFDI timbrado = la cabecera', !malCfdi.length,
      `${conCfdi.length} con CFDI, ${medibles.length - conCfdi.length} sin CFDI en la Suite${malCfdi.length ? ` · difieren ${malCfdi.map((p) => `${p.g.sucursal} ${p.g.folio}`).join(', ')}` : ''}`, conCfdi.length > 0);

    const suma = (ds, k) => ds.reduce((n, d) => n + d[k].tickets, 0);
    const ciega = S.SQL_GRUPOS_FACTURA_GLOBAL.replace("AND coalesce(f.c43, '') <> 'C'", "AND f.c43 = 'ninguna'");
    if (ciega === S.SQL_GRUPOS_FACTURA_GLOBAL) throw new Error('el control negativo ya no encuentra su ancla en la consulta');
    const sin = T.armarDias((await c.query(pg(ciega), T.parametrosFacturaGlobal(SUCURSALES, desde, hasta))).rows, globales);
    control('5 · (negativo) sin ver las otras facturas, lo de más baja', suma(dias, 'de_mas') === 0 || suma(sin, 'de_mas') < suma(dias, 'de_mas'),
      `de más ${suma(dias, 'de_mas')} → ${suma(sin, 'de_mas')} · quedan fuera ${suma(dias, 'fuera')} → ${suma(sin, 'fuera')}`);
  } finally {
    await c.query('ROLLBACK').catch(() => null);
    await c.end();
  }
  if (sinMedir) console.log(`\n${sinMedir} sin medir: los que comparan globales completas necesitan un rango de 5 días o más`);
  console.log(mal ? `\n${mal} controles en rojo` : sinMedir ? '' : '\nLos controles pasan');
  process.exit(mal ? 2 : sinMedir ? 3 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
