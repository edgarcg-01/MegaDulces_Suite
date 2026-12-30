/**
 * `[CSU.GL.1]` La factura global de contado por su camino real, contra PROD, sólo lectura (anexo TF §8i).
 *
 *   node database/scripts/csugl1-factura-global-prod.js [desde] [hasta] [--semanal=SUC:LUNES]   (default: los 7 días que terminan ayer en México)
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
 *
 * `[CSU.GL.6.3]` Por periodo, como la pestaña: la sucursal que timbra por semana (`finance.global_invoice_periodicity`) se lee con
 * cada semana completa aunque el rango empiece o acabe a media semana (`lecturasPorPeriodo`), y cada control compara la semana
 * entera. Así, el control pedido desde el miércoles no inventa diferencias contra una global de toda la semana.
 * `--semanal=04:2027-01-04` es un ensayo: lee esa sucursal como semanal desde ese lunes, además de lo que diga la base, sin escribir
 * nada. Sirve para juzgar una semana timbrada en Kepler antes de que la sucursal pase a semanal.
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
const ayer = restar(hoy, 1);
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const ENSAYO = process.argv.slice(2).filter((a) => a.startsWith('--semanal=')).map((a) => {
  const [sucursal, valid_from] = a.slice('--semanal='.length).split(':');
  if (!/^0[1-9]$/.test(sucursal) || !/^\d{4}-\d{2}-\d{2}$/.test(valid_from ?? '') || new Date(`${valid_from}T12:00:00Z`).getUTCDay() !== 1) throw new Error(`--semanal=SUC:LUNES, p. ej. --semanal=04:2027-01-04 (${a})`);
  return { sucursal, valid_from, periodicity: 'semanal' };
});
const hasta = args[1] || restar(hoy, 1);
const desde = args[0] || restar(hasta, 6);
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
    const { rows: [{ hay }] } = await c.query(`SELECT to_regclass('finance.global_invoice_periodicity') IS NOT NULL AS hay`);
    const vigencias = hay ? (await c.query(`SELECT sucursal, to_char(valid_from, 'YYYY-MM-DD') AS valid_from, periodicity FROM finance.global_invoice_periodicity
        WHERE tenant_id = $1 ORDER BY sucursal, valid_from`, [TENANT])).rows : [];
    vigencias.push(...ENSAYO);
    if (ENSAYO.length) console.log(`ensayo: ${ENSAYO.map((v) => `${v.sucursal} semanal desde el ${v.valid_from}`).join(", ")} (no se escribe nada)`);
    const lecturas = T.lecturasPorPeriodo(SUCURSALES, desde, hasta, vigencias, ayer);
    const porPeriodo = { periodo: (s, f) => T.periodoDelDia(vigencias, s, f), hoy };
    for (const l of lecturas) if (l.desde !== desde || l.hasta !== hasta) console.log(`por semana: ${l.sucursales.join(', ')} se lee del ${l.desde} al ${l.hasta}`);
    /** La lectura de una sucursal: su rango, ampliado a sus semanas. */
    const lecturaDe = (s) => lecturas.find((l) => l.sucursales.includes(s));
    const leer = async (sql, params) => (await Promise.all(lecturas.map(async (l) => (await c.query(pg(sql), params(l))).rows))).flat();
    const t0 = Date.now();
    const grupos = await leer(S.SQL_GRUPOS_FACTURA_GLOBAL, (l) => T.parametrosFacturaGlobal(l.sucursales, l.desde, l.hasta));
    const t1 = Date.now();
    const globales = await leer(S.SQL_GLOBALES, (l) => T.parametrosGlobales(l.sucursales, l.desde, l.hasta));
    console.log(`lista ${t1 - t0} ms (${grupos.length} grupos) · globales ${Date.now() - t1} ms (${globales.length})\n`);
    const enElRango = (ds) => ds.filter((d) => T.tocaElRango(d, desde, hasta));
    const dias = enElRango(T.armarDias(grupos, globales, porPeriodo));
    /** El renglón de un día: el de su semana en una sucursal semanal. */
    const llaveDe = (s, f) => { const p = porPeriodo.periodo(s, f); return `${s}|${p.periodicidad === 'semanal' ? p.hasta : f}`; };
    const llaveDelRenglon = (d) => `${d.sucursal}|${d.semana ? d.semana.hasta : d.fecha}`;

    const tabla = {};
    for (const d of dias) { const f = (tabla[d.sucursal] ??= {}); f[d.estado] = (f[d.estado] || 0) + 1; }
    console.table(tabla);
    console.table(dias.filter((d) => !['cuadra', 'sin_venta'].includes(d.estado)).map((d) => ({
      sucursal: d.sucursal, dia: d.semana ? `${d.semana.desde} a ${d.fecha}` : d.fecha, estado: d.estado, globales: d.globales.map((g) => g.folio).join(' '), deben: d.deben.tickets, esperan: d.esperan.tickets, difiere: d.difiere,
      de_mas: d.de_mas.tickets, de_menos: d.de_menos.tickets, cortes: `${d.cortes.cerrados}/${d.cortes.total}`,
    })));

    // La suma por otro camino, día por día, y juntada por periodo como la pestaña: la semana contra la suma de sus días.
    const directo = new Map();
    for (const r of await leer(`SELECT sucursal, to_char(c9::date, 'YYYY-MM-DD') AS fecha, count(*)::int AS tickets, sum(round(c16::numeric, 2)) AS importe
        FROM kepler_ods.kdm1 WHERE sucursal = ANY(?) AND c1 = sucursal AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c10 = 'CONTADO'
         AND c43 IS DISTINCT FROM 'C' AND c9::date BETWEEN ? AND ? GROUP BY 1, 2`, (l) => [l.sucursales, l.desde, l.hasta])) {
      const k = llaveDe(r.sucursal, r.fecha);
      const p = porPeriodo.periodo(r.sucursal, r.fecha);
      if (!T.tocaElRango(p.periodicidad === 'semanal' ? { fecha: r.fecha, semana: p } : { fecha: r.fecha }, desde, hasta)) continue;
      const x = directo.get(k) ?? { tickets: 0, importe: 0 };
      x.tickets += r.tickets; x.importe += cent(r.importe); directo.set(k, x);
    }
    const noSuman = dias.filter((d) => {
      const r = directo.get(llaveDelRenglon(d));
      return !r || r.tickets !== d.deben.tickets + d.esperan.tickets + d.fuera.tickets - d.partidos
        || r.importe !== cent(d.deben.importe) + cent(d.esperan.importe) + cent(d.fuera.importe);
    });
    control('1 · el contado leído aparte = debe entrar + espera + ya con factura', !noSuman.length && directo.size === dias.length,
      `${directo.size} días o semanas${noSuman.length ? ` · no suman ${noSuman.map((d) => `${d.sucursal} ${d.fecha}`).join(', ')}` : ''}`, directo.size > 0);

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
    // Los bordes de lo leído no cuentan: una global de dos días antes puede llevar tickets que no se leyeron. En una sucursal que se
    // leyó por semanas, la global nunca va fechada antes que sus tickets (D17), así que el borde de arriba es el último día leído.
    const dentro = [...porGlobal.values()].filter((p) => {
      const l = lecturaDe(p.g.sucursal);
      const porSemana = l.desde !== desde || l.hasta !== hasta;
      return p.g.fecha >= restar(l.desde, -2) && p.g.fecha <= (porSemana ? l.hasta : restar(l.hasta, 2));
    });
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
    const sin = enElRango(T.armarDias(await leer(ciega, (l) => T.parametrosFacturaGlobal(l.sucursales, l.desde, l.hasta)), globales, porPeriodo));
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
