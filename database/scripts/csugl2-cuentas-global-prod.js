/**
 * `[CSU.GL.2]` Las cuentas de la pantalla «Factura global» de Kepler (`factura-global.calculo.ts`) contra lo que Kepler
 * guardó de cada global ya timbrada, en PROD y sólo lectura (anexo TF §8i).
 *
 *   node database/scripts/csugl2-cuentas-global-prod.js [desde] [hasta]   (default: los 7 días que terminan ayer en México)
 *
 * Parte de los renglones de los TICKETS (precio, cantidad y tasas) y llega a la global: lo esperado sale de la que hizo
 * Kepler, no de este código. No arma ni manda nada. Sale con 2 si falla un control.
 *
 * Controles:
 *  1. Por renglón: precio, importe sin impuestos y tasas de la global = la cuenta hecha desde el renglón del ticket.
 *  2. Por documento: IEPS (`kdm1.c15`), IVA (`c14`) y total (`c16`) de cada global, al centavo.
 *  3. Negativo: la misma cuenta redondeando el IEPS en cada renglón —lo que haría quien no leyó el programa— tiene que fallar.
 *     Si también cuadra, el periodo no distingue las dos y el control 2 no probó nada.
 *  4. El armador completo (`factura-global-docnew.armador.ts`), con la respuesta de Kepler rehecha desde el ODS: llega al mismo
 *     total y no niega ninguna que Kepler sí timbró. Las que mezclaron ventas de varios días van aparte: la Suite no las hace (D4).
 * Aparte se cuentan los casos raros: renglones con descuento, con una cantidad que no es la del ticket, y las tasas que hay.
 * Candados: clúster de prod por `system_identifier`, READ ONLY, statement_timeout, ROLLBACK. Imprime el host, nunca la URL.
 */
const path = require('path');

const REPO = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(REPO, '.env'), quiet: true });
const { Client } = require('pg');
const { urlDeProd, PROD_CLUSTER_ID } = require('./lib/destino-prod.js');
const jiti = require(path.join(REPO, 'node_modules/jiti'))(__filename, { alias: { '@megadulces/platform-core': path.join(__dirname, 'lib/cliente-kepler.js') } });
const { cuentaDelRenglon, descuentoCombinado, totalesDeLaGlobal, redondear } = jiti(path.join(REPO, 'libs/finance/src/lib/cortes-sucursales/factura-global.calculo.ts'));
const { armarDocNewGlobal } = jiti(path.join(REPO, 'libs/finance/src/lib/cortes-sucursales/factura-global-docnew.armador.ts'));
const { campoKepler: campo, atributoDeCampo: atributo, comandosXsp, enmarcar, escribirComandos } = require('./lib/cliente-kepler.js');

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const restar = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const hasta = process.argv[3] || restar(hoy, 1);
const desde = process.argv[2] || restar(hasta, 6);
const num = (v) => Number(v ?? 0) || 0;
const cent = (v) => Math.round(num(v) * 100);

/** La respuesta de `k_docto` con lo que guarda el ODS: las llaves que el armador lee, como las contestó el servidor el 14-dic. */
function armar(x) {
  const tickets = new Map();
  for (const r of x.filas) {
    const k = `${num(r.caja)}|${r.folio}`;
    if (!tickets.has(k)) tickets.set(k, []);
    tickets.get(k).push(r);
  }
  const pedidos = [...tickets.values()].map((f) => ({
    caja: String(num(f[0].caja)), folio: f[0].folio,
    // Lo que R1 diría que falta: la parte de cada renglón que tomó la global, a escala de lo que cobró el ticket.
    importe: f.reduce((t, r) => t + (num(r.importe) * num(r.g_cantidad)) / num(r.cantidad), 0) * (1 - descuentoCombinado([f[0].t1, f[0].t2, f[0].t3].map(num), []) / 100),
  }));
  const tipo = (p) => `UD10${p.caja.padStart(2, '0')}`;
  const c = (o) => Object.entries(o).map(([k, v]) => campo(k, v === null || v === undefined ? '' : String(v)));
  const hijos = [...tickets.values()].flatMap((filas, i) => {
    const [r] = filas;
    return [
      campo(`dat${i}`, '', [
        ...c({ k_moneda: 'PESOS', k_fecha: r.dia.replace(/-/g, '/'), k_clave: r.cliente, k_iva: r.tk_iva, k_ieps: r.tk_ieps, k_monto: r.tk_total, k_desc1: r.t1, k_desc2: r.t2, k_desc3: r.t3, k_paridad: 1, k_status: 'N', k_docto: `${tipo(pedidos[i])}-${r.folio}` }),
        campo('k_mov', '', filas.map((f, n) => campo(`r${n}`, '', c({ k_parte: f.sku, k_precio: f.precio, k_iva: num(f.iva), k_ieps: num(f.ieps), k_moneda: 'PESOS', k_Q: f.g_cantidad, k_QO: f.cantidad, k_paridad: 1, k_desc1: f.d1, k_desc2: f.d2, k_desc3: f.d3 })))),
      ]),
      campo(`dat2${tipo(pedidos[i])}`, '', [atributo('m16', '99')]),
      campo(`cc${i}`, '', [atributo('c80', r.apertura)]),
    ];
  });
  const t0 = Date.now();
  const r = armarDocNewGlobal({
    sucursal: { codigo: x.h.sucursal, nombre: 'SUCURSAL' }, almacen: { codigo: '1', nombre: 'ALMACEN' }, folioSiguiente: `UD0601-${x.h.folio}`, dia: x.filas[0].dia,
    cliente: { nombre: 'CLIENTE', agente: { codigo: '1', nombre: 'AGENTE' } }, regimenes: { 616: 'Sin obligaciones fiscales' }, tickets: pedidos, respuesta: { nombre: '', valor: '', hijos },
    sesion: { usuario: '0', rol: 'R', nombreUsuario: 'N', fechaServidor: x.filas[0].dia },
  });
  const aMedias = [...tickets.values()].filter((f) => f.length < f[0].del_ticket || f.some((r) => num(r.g_cantidad) !== num(r.cantidad))).length;
  if (!r.ok) return { motivo: r.motivo, aMedias };
  const b = escribirComandos(comandosXsp({ libreria: 'libKDoc', funcion: 'DocNew', argumentos: [r.valor.formulario] }));
  return { suma: r.valor.totales.total, deTickets: r.valor.sumaDeTickets, tickets: pedidos.length, renglones: r.valor.renglones, aMedias, bytes: b.length, viaja: enmarcar(b).length, ms: Date.now() - t0 };
}

let mal = 0;
let sinMedir = 0;
const control = (n, ok, detalle, hay) => {
  if (!hay) sinMedir++; else if (!ok) mal++;
  console.log(`${!hay ? 'SIN MEDIR' : ok ? 'BIEN' : 'MAL '} ${n} · ${detalle}`);
};

(async () => {
  const c = new Client({ connectionString: urlDeProd() || process.env.DATABASE_URL_NEW, statement_timeout: 60000, application_name: 'csugl2-cuentas-global-prod' });
  await c.connect();
  console.log(`host ${c.host} · globales del ${desde} al ${hasta}`);
  try {
    const { rows: [{ s }] } = await c.query('SELECT system_identifier::text s FROM pg_control_system()');
    if (s !== PROD_CLUSTER_ID) throw new Error('el destino no es el clúster de prod');
    await c.query('BEGIN READ ONLY');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT]);
    const VIVAS = `h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 6 AND h.c43 IS DISTINCT FROM 'C' AND h.c9::date BETWEEN $1 AND $2`;
    const cabeceras = (await c.query(`SELECT h.sucursal || '/' || h.c6 AS k, h.sucursal, btrim(h.c6) AS folio, h.c14 AS iva, h.c15 AS ieps, h.c16 AS total, h.c19 AS descuento FROM kepler_ods.kdm1 h WHERE ${VIVAS}`, [desde, hasta])).rows;
    const renglones = (await c.query(`SELECT g.sucursal || '/' || g.c6 AS k, g.c7 AS renglon, g.c12 AS g_precio, g.c13 AS g_monto, g.c9 AS g_cantidad, g.c17 AS g_iva, g.c18 AS g_ieps,
             t.c7 IS NOT NULL AS hay, t.c12 AS precio, t.c9 AS cantidad, t.c17 AS iva, t.c18 AS ieps, t.c14 AS d1, t.c15 AS d2, t.c16 AS d3, tk.c19 AS t1, tk.c20 AS t2, tk.c21 AS t3,
             t.c5 AS caja, btrim(t.c6) AS folio, t.c8 AS sku, to_char(tk.c9::date, 'YYYY-MM-DD') AS dia, btrim(tk.c10) AS cliente, tk.c14 AS tk_iva, tk.c15 AS tk_ieps, tk.c16 AS tk_total, btrim(tk.c80::text) AS apertura, t.c13 AS importe,
             (SELECT count(*)::int FROM kepler_ods.kdm2 l WHERE l.sucursal = t.sucursal AND l.c1 = t.c1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = 10 AND l.c5 = t.c5 AND l.c6 = t.c6) AS del_ticket
        FROM kepler_ods.kdm1 h
        JOIN kepler_ods.kdm2 g ON g.sucursal = h.sucursal AND g.c1 = h.c1 AND g.c2 = 'U' AND g.c3 = 'D' AND g.c4 = 6 AND g.c5 = h.c5 AND g.c6 = h.c6
        LEFT JOIN kepler_ods.kdm2 t ON t.sucursal = g.sucursal AND t.c1 = g.c1 AND t.c2 = 'U' AND t.c3 = 'D' AND t.c4 = 10 AND t.c5 = g.c21::int AND t.c6 = g.c22 AND t.c7 = g.c23
        LEFT JOIN kepler_ods.kdm1 tk ON tk.sucursal = t.sucursal AND tk.c1 = t.c1 AND tk.c2 = 'U' AND tk.c3 = 'D' AND tk.c4 = 10 AND tk.c5 = t.c5 AND tk.c6 = t.c6
       WHERE ${VIVAS} ORDER BY g.sucursal, g.c6, g.c7`, [desde, hasta])).rows;

    const por = new Map(cabeceras.map((h) => [h.k, { h, cuentas: [], sinTicket: 0, filas: [] }]));
    const raros = { descuento: 0, parcial: 0, tasas: {} };
    const malos = [];
    const apartan = [];
    for (const r of renglones) {
      const x = por.get(r.k);
      if (!r.hay) { x.sinTicket++; continue; }
      const descuento = descuentoCombinado([r.t1, r.t2, r.t3].map(num), [r.d1, r.d2, r.d3].map(num));
      if (descuento) raros.descuento++;
      if (num(r.cantidad) !== num(r.g_cantidad)) raros.parcial++;
      const tasa = `IVA ${num(r.iva)} / IEPS ${num(r.ieps)}`;
      raros.tasas[tasa] = (raros.tasas[tasa] || 0) + 1;
      // La cantidad es la que tomó la global: lo que se prueba es la cuenta, no cuánto tomó.
      const q = cuentaDelRenglon({ precio: num(r.precio), cantidad: num(r.g_cantidad), iva: num(r.iva), ieps: num(r.ieps), descuento });
      x.cuentas.push(q);
      x.filas.push(r);
      const aparta = cent(num(r.precio) * num(r.g_cantidad) * (1 - descuento / 100)) - cent(q.neto + q.ieps + q.iva);
      apartan.push({ global: r.k, sku: r.sku, precio: num(r.precio), cantidad: num(r.g_cantidad), tasa, centavos: aparta });
      if (cent(q.precio) !== cent(r.g_precio) || cent(q.monto) !== cent(r.g_monto) || num(r.iva) !== num(r.g_iva) || num(r.ieps) !== num(r.g_ieps)) {
        malos.push({ global: r.k, renglon: r.renglon, precio: r.precio, g_precio: r.g_precio, cantidad: r.g_cantidad, tasa, cuenta: q.monto, kepler: r.g_monto, descuento });
      }
    }
    const completas = [...por.values()].filter((x) => x.cuentas.length && !x.sinTicket);
    const comparar = (f) => completas.map((x) => ({ k: x.h.k, n: x.cuentas.length, ...f(x) })).filter((d) => d.ieps || d.iva || d.total);
    const dif = (t, h) => ({ ieps: cent(t.ieps) - cent(h.ieps), iva: cent(t.iva) - cent(h.iva), total: cent(t.total) - cent(h.total) });
    const docs = comparar((x) => dif(totalesDeLaGlobal(x.cuentas), x.h));
    const ingenua = comparar((x) => dif(totalesDeLaGlobal(x.cuentas.map((q) => ({ ...q, ieps: redondear(q.ieps) }))), x.h));

    // El armador completo, con la respuesta de Kepler rehecha desde el ODS: ¿niega alguna que Kepler sí timbró?, ¿llega al mismo total?
    const dias = (x) => new Set(x.filas.map((r) => r.dia)).size;
    const deUnDia = completas.filter((x) => dias(x) === 1);
    const armadas = deUnDia.map((x) => ({ k: x.h.k, total: x.h.total, ...armar(x) }));
    const negadas = armadas.filter((z) => z.motivo);
    const otras = armadas.filter((z) => !z.motivo && cent(z.suma) !== cent(z.total));
    const grande = armadas.reduce((m, z) => ((z.bytes ?? 0) > (m?.bytes ?? 0) ? z : m), null);

    console.log(`${cabeceras.length} globales, ${completas.length} completas · ${renglones.length} renglones · con descuento ${raros.descuento} · cantidad distinta a la del ticket ${raros.parcial}`);
    console.table(raros.tasas);
    if (malos.length) console.table(malos.slice(0, 25));
    if (docs.length) console.table(docs.slice(0, 25));
    control('1 · cada renglón de la global = la cuenta desde su ticket', !malos.length, `${renglones.length - malos.length} de ${renglones.length}`, renglones.length > 0);
    control('2 · IEPS, IVA y total de cada global, al centavo', !docs.length, `${completas.length - docs.length} de ${completas.length} (centavos de diferencia arriba)`, completas.length > 0);
    control('3 · negativo: redondeando el IEPS por renglón ya no cuadra', ingenua.length > docs.length, `fallan ${ingenua.length} de ${completas.length}`, completas.length > 0);
    if (negadas.length) console.table(negadas.map(({ k, motivo, aMedias }) => ({ k, motivo, aMedias })));
    control('4 · el armador completo llega al mismo total y no niega ninguna', !negadas.length && !otras.length, `${armadas.length - negadas.length - otras.length} de ${armadas.length} · niega ${negadas.length} · otro total ${otras.length}`, armadas.length > 0);
    console.log(`globales con ventas de varios días (el armador no las hace: lo firmado es una por sucursal y día): ${completas.length - deUnDia.length}`);
    const lejos = armadas.filter((z) => !z.motivo).reduce((m, z) => Math.max(m, Math.abs(cent(z.suma) - cent(z.deTickets)) / z.tickets), 0);
    console.log(`centavos por ticket entre la global y sus tickets, la que más se aparta: ${lejos.toFixed(2)} · con algún ticket a medias: ${armadas.filter((z) => z.aMedias).length} globales`);
    console.log('los renglones que más se apartan de su ticket (el precio sin impuestos se redondea antes de multiplicar):');
    console.table(apartan.sort((m, n) => Math.abs(n.centavos) - Math.abs(m.centavos)).slice(0, 6));
    if (grande) console.log(`la más grande: ${grande.k} · ${grande.tickets} tickets, ${grande.renglones} renglones · ${(grande.bytes / 1e6).toFixed(1)} MB, ${(grande.viaja / 1e6).toFixed(2)} MB comprimidos · se arma en ${grande.ms} ms`);

    // Lo que el CFDI dice del periodo y del pago, contra el día de la venta (el de los tickets) y el del timbrado.
    const cfdi = (await c.query(`WITH v AS (
        SELECT h.sucursal, btrim(h.c6) AS folio, h.c9::date AS fecha, h.c68::date AS capturada, min(t.c9::date) AS venta, max(t.c9::date) AS venta_fin
          FROM kepler_ods.kdm1 h JOIN kepler_ods.kdm2 g ON g.sucursal = h.sucursal AND g.c1 = h.c1 AND g.c2 = 'U' AND g.c3 = 'D' AND g.c4 = 6 AND g.c5 = h.c5 AND g.c6 = h.c6
               JOIN kepler_ods.kdm1 t ON t.sucursal = g.sucursal AND t.c1 = g.c1 AND t.c2 = 'U' AND t.c3 = 'D' AND t.c4 = 10 AND t.c5 = g.c21::int AND t.c6 = g.c22
         WHERE ${VIVAS} GROUP BY 1, 2, 3, 4)
      SELECT v.capturada - v.venta AS dias_despues, v.fecha - v.venta AS fecha_menos_venta, v.venta_fin - v.venta AS dias_de_venta,
             substring(x.xml FROM 'Periodicidad="([^"]*)"') AS periodo, substring(x.xml FROM 'FormaPago="([^"]*)"') AS forma, substring(x.xml FROM 'MetodoPago="([^"]*)"') AS metodo,
             substring(x.xml FROM 'UsoCFDI="([^"]*)"') AS uso,
             CASE WHEN x.xml IS NULL THEN 'sin XML' WHEN substring(x.xml FROM 'Meses="([^"]*)"') = to_char(v.venta, 'MM') THEN 'el de la venta' ELSE 'OTRO' END AS mes,
             to_char(v.venta, 'YYYYMM') <> to_char(v.capturada, 'YYYYMM') AS cruza_mes, count(*)::int AS globales
        FROM v LEFT JOIN LATERAL (SELECT c.xml::text AS xml FROM fiscal.cfdis c WHERE c.tenant_id = public.current_tenant_id() AND c.rol = 'emitidas'
               AND c.serie = v.sucursal || 'UD0601' AND btrim(c.folio) = v.folio LIMIT 1) x ON true
       GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9 ORDER BY globales DESC`, [desde, hasta])).rows;
    console.table(cfdi);
  } finally {
    await c.query('ROLLBACK').catch(() => null);
    await c.end();
  }
  process.exitCode = mal ? 2 : sinMedir ? 3 : 0;
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
