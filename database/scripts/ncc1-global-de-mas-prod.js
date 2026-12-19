/**
 * `[NCC.R1]` Lo que la factura global facturó de más por piezas devueltas (`global-de-mas.*`), contra sus dos testigos. PROD,
 * sólo lectura.
 *
 *   node database/scripts/ncc1-global-de-mas-prod.js [desde] [hasta]   (días de la GLOBAL; default: el mes anterior completo)
 *
 * Corre la misma consulta y la misma regla que la API y las compara con:
 *  1. `[CSU.GL.1]` (la pantalla Factura global), que busca al revés —todos los tickets de los días— con su propia cuenta:
 *     los mismos tickets devueltos con algo de más. Sólo los vendidos de `desde + 2` a `hasta - 1`, cuya global cae seguro en
 *     el periodo (la global toma un ticket de 2 días antes a 1 después: medido en `factura-global.sql.ts`).
 *  2. El mismo dinero, ticket por ticket, a 5 centavos (el redondeo de impuestos de Kepler por ticket).
 *  3. El XML timbrado de la global (`fiscal.cfdis.xml`), el testigo externo: donde TODO lo que esa global tomó del ticket es
 *     de más, el XML lleva de ese ticket exactamente lo de R1 (importe menos descuento más traslados, a 5 centavos).
 * Imprime también lo que tarda la consulta de R1: sin `ix_ncc1_kdm2_origen_ticket`, un mes son minutos.
 * Sale con 2 si un control falla y con 3 si uno se quedó sin qué comparar.
 * ⛔ El repo es público: imprime conteos y folios, nunca importes ni nombres.
 * Candados: clúster de prod por `system_identifier`, READ ONLY, ROLLBACK. Imprime el host, nunca la URL.
 */
const path = require('path');

const REPO = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(REPO, '.env'), quiet: true });
const { Client } = require('pg');
const { urlDeProd, PROD_CLUSTER_ID } = require('./lib/destino-prod.js');
// La norma fiscal se importa por su subruta, como la mapea tsconfig.base.json.
const jiti = require(path.join(REPO, 'node_modules/jiti'))(__filename, { alias: {
  '@megadulces/contracts/finance/norma-fiscal-cfdi': path.join(REPO, 'libs/contracts/src/finance/norma-fiscal-cfdi.contract.ts'),
  '@megadulces/contracts': path.join(REPO, 'libs/contracts/src/index.ts'),
} });
const L = path.join(REPO, 'libs/finance/src/lib/cortes-sucursales');
const FG = jiti(path.join(L, 'factura-global.sql.ts'));
const FGT = jiti(path.join(L, 'factura-global.ts'));
const S = jiti(path.join(L, 'global-de-mas.sql.ts'));
const R = jiti(path.join(L, 'global-de-mas.ts'));

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const SUCURSALES = ['01', '02', '03', '04', '05', '06', '07', '08'];
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const sumar = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const mesAnterior = () => { const d = new Date(`${hoy.slice(0, 7)}-01T12:00:00Z`); const fin = sumar(d.toISOString().slice(0, 10), -1); return [`${fin.slice(0, 7)}-01`, fin]; };
const [desde, hasta] = process.argv[2] ? [process.argv[2], process.argv[3] || hoy] : mesAnterior();
const pg = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };

/** Lo que lleva cada ticket en el XML de una global, con impuestos. El concepto es `UD10cc-folio-nn`. */
function ticketsDelXml(xml) {
  const por = new Map();
  for (const [c] of xml.matchAll(/<cfdi:Concepto\b[\s\S]*?<\/cfdi:Concepto>/g)) {
    const id = /NoIdentificacion="UD10(\d{2})-(\d+)-\d+"/.exec(c);
    if (!id) continue;
    const importe = Number(/\sImporte="([^"]*)"/.exec(c)[1]) - Number((/\sDescuento="([^"]*)"/.exec(c) || [0, 0])[1]);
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
  const c = new Client({ connectionString: u, application_name: 'ncc1-global-de-mas-prod' });
  await c.connect();
  console.log(`host ${c.host} · globales del ${desde} al ${hasta}\n`);
  try {
    const { rows: [{ s }] } = await c.query('SELECT system_identifier::text s FROM pg_control_system()');
    if (s !== PROD_CLUSTER_ID) throw new Error('el destino no es el clúster de prod');
    await c.query('BEGIN READ ONLY');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT]);
    await c.query('SET LOCAL statement_timeout = 900000');

    const { rows: [ix] } = await c.query(`SELECT i.indisvalid AS valido FROM pg_index i WHERE i.indexrelid = to_regclass('kepler_ods.ix_ncc1_kdm2_origen_ticket')`);
    console.log(`índice ix_ncc1_kdm2_origen_ticket: ${!ix ? 'NO EXISTE' : ix.valido ? 'válido' : 'INVALID'}`);
    let t0 = Date.now();
    const { rows: crudos } = await c.query(pg(S.SQL_TICKETS_DEVUELTOS), R.parametrosGlobalDeMas(SUCURSALES, desde, hasta));
    const tarda = Date.now() - t0;
    const partes = R.partesDeMas(crudos, desde, hasta);
    const documentos = [...new Set(partes.map((p) => R.documentoFiscal(p.ticket.sucursal, p.global)))];
    t0 = Date.now();
    const notas = documentos.length ? (await c.query(pg(S.SQL_NOTAS_DE_LAS_GLOBALES), R.parametrosNotasDeGlobales(documentos, desde, hasta))).rows : [];
    const lista = R.armarListaDeMas(partes, notas);
    console.log(`R1: ${crudos.length} tickets devueltos leídos en ${tarda} ms (y las notas en ${Date.now() - t0} ms) · ${lista.tickets.length} con algo de más en`
      + ` ${lista.globales.length} globales · compensadas ${lista.globales.filter((g) => g.estado === 'compensada').length}, con una nota que no alcanza ${lista.globales.filter((g) => g.estado === 'no_alcanza').length}`
      + ` · ${lista.globales.filter((g) => !g.uuid && !g.cfdi_cancelado).length} sin CFDI en la Suite · ${lista.globales.filter((g) => g.cfdi_cancelado).length} con el CFDI cancelado`
      + ` · ${lista.globales.flatMap((g) => g.notas).filter((n) => n.cita_fuera > 0).length} citas de notas que citan más comprobantes · ${lista.tickets.filter((t) => t.repetido).length} con un renglón repetido`
      + ` · ${lista.tickets.filter((t) => t.importe_repetido > 0).length} con repetición aparte · ${partes.filter((p) => p.piezas <= 1e-9).length} partes de pura repetición fuera de la lista`);
    console.table(lista.meses.map((m) => ({ sucursal: m.sucursal, mes: m.mes, estado: m.estado, globales: m.globales, tickets: m.tickets })));

    // 1 y 2 · contra [CSU.GL.1], por los días de venta cuya global cae seguro en el periodo. [CSU.GL.1] cuenta todo lo de más:
    // lo devuelto más lo repetido, así que se compara la suma, de todas las partes (también las de pura repetición).
    const [a, b] = [sumar(desde, 2), sumar(hasta, -1) < hoy ? sumar(hasta, -1) : sumar(hoy, -1)];
    const dentro = (f) => f >= a && f <= b;
    const r1 = new Map();
    for (const p of partes) {
      const t = p.ticket;
      if (dentro(t.fecha)) { const k = `${t.sucursal}|${t.caja}|${t.folio}`; r1.set(k, (r1.get(k) || 0) + Math.round((p.importe + p.importeRepetido) * 100)); }
    }
    const gl = new Map();
    for (let x = a; x <= b; x = sumar(x, 28)) {
      const y = sumar(x, 27) < b ? sumar(x, 27) : b;
      const { rows } = await c.query(pg(`SELECT * FROM (${FG.SQL_TICKETS_FACTURA_GLOBAL}) q WHERE q.exceso > 0 AND q.notas IS NOT NULL`), FGT.parametrosFacturaGlobal(SUCURSALES, x, y));
      for (const t of rows) gl.set(`${t.sucursal}|${t.caja}|${t.folio}`, Math.round(Number(t.exceso) * 100));
    }
    const soloR1 = [...r1.keys()].filter((k) => !gl.has(k)); const soloGl = [...gl.keys()].filter((k) => !r1.has(k));
    control('1 · los mismos tickets que la pantalla Factura global', !soloR1.length && !soloGl.length,
      `vendidos del ${a} al ${b}: ${r1.size} aquí, ${gl.size} allá${soloR1.length ? ` · sólo aquí ${soloR1.join(', ')}` : ''}${soloGl.length ? ` · sólo allá ${soloGl.join(', ')}` : ''}`, r1.size + gl.size > 0);
    const comunes = [...r1.keys()].filter((k) => gl.has(k));
    const difieren = comunes.filter((k) => Math.abs(r1.get(k) - gl.get(k)) > 5);
    control('2 · el mismo dinero, ticket por ticket', !difieren.length,
      `${comunes.length - difieren.length} de ${comunes.length} a 5 centavos o menos${difieren.length ? ` · difieren ${difieren.join(', ')}` : ''}`, comunes.length > 0);

    // 3 · contra el XML timbrado, donde todo lo que esa global tomó del ticket es de más.
    const xmls = new Map();
    let cuadran = 0; let sinXml = 0; let conParteLegitima = 0; const noCuadran = [];
    for (const p of partes) {
      const todo = p.ticket.renglones.every((r) => {
        const tomado = r.tomas.filter((o) => o.documento === p.global.documento).reduce((n, o) => n + Number(o.cantidad), 0);
        const deMas = R.deMasDelRenglon(r).enGlobales.filter((e) => e.toma.documento === p.global.documento).reduce((n, e) => n + e.piezas, 0);
        return Math.abs(tomado - deMas) < 1e-9;
      });
      if (!todo) { conParteLegitima++; continue; }
      const k = R.documentoFiscal(p.ticket.sucursal, p.global);
      if (!xmls.has(k)) {
        const { rows: [x] } = await c.query(`SELECT xml FROM fiscal.cfdis WHERE tenant_id = public.current_tenant_id() AND rol = 'emitidas' AND tipo_comprobante = 'I'
           AND serie || '-' || btrim(folio) = $1 AND xml IS NOT NULL LIMIT 1`, [k]);
        xmls.set(k, x ? ticketsDelXml(x.xml) : null);
      }
      const x = xmls.get(k);
      if (!x) { sinXml++; continue; }
      const enXml = Math.round((x.get(`${p.ticket.caja}|${p.ticket.folio}`) || 0) * 100);
      if (Math.abs(enXml - Math.round((p.importe + p.importeRepetido) * 100)) <= 5) cuadran++; else noCuadran.push(`${p.ticket.sucursal} ${p.ticket.caja}|${p.ticket.folio} en la ${p.global.folio}`);
    }
    control('3 · el XML timbrado lleva lo de más de cada ticket', !noCuadran.length,
      `${cuadran} de ${cuadran + noCuadran.length} tickets, ${sinXml} sin XML en la Suite, ${conParteLegitima} con una parte que sí debía ir (no se comparan)${noCuadran.length ? ` · no cuadran ${noCuadran.join(', ')}` : ''}`,
      cuadran + noCuadran.length > 0);
  } finally {
    await c.query('ROLLBACK').catch(() => undefined);
    await c.end();
  }
  console.log(mal ? `\n${mal} controles en rojo` : sinMedir ? `\n${sinMedir} sin medir` : '\nLos controles pasan');
  process.exit(mal ? 2 : sinMedir ? 3 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
