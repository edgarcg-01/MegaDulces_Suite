/**
 * `[CSU.46]` Los tickets de clientes con nombre sin factura, por su camino real, contra PROD, sólo lectura (anexo TF §8f,
 * rebanada 1, C0). Es la forma en que Francisco «sólo ve» esta rebanada: la pestaña es C3.
 *
 *   node database/scripts/csu46-tickets-con-nombre-prod.js [AAAA-MM-DD hoy]   (default: hoy en México)
 *
 * `SQL_TICKETS_CON_NOMBRE_SIN_FACTURA` + `SQL_FACTURAS_DE_LOS_TICKETS` + `armarTicketsConNombre`, cargados tal cual con
 * jiti, sucursal por sucursal (como los lee el servicio). Imprime el universo con su FECHA DE CORTE (el universo se mueve:
 * 575 el 10-dic, 551 el 11-dic; la firma es sobre la regla, no sobre la lista) y sale con 2 si falla un control.
 *
 * Controles:
 *  · El testigo de la consulta: la consulta de CONTADO con el filtro de cliente invertido a mano (como se midió el C0 del
 *    10-dic, antes de que existiera la consulta con nombre) trae los MISMOS tickets, y el clasificador de la pestaña les
 *    da la MISMA clase; la única diferencia permitida es un convertible que el cliente aparta (`sin_cliente`/`sin_cuenta`).
 *  · Los 7 de la 08 del 9-dic que abrieron la auditoría: 6 convertibles y `UD1002-0008313` «no_efectivo» (pago mixto).
 *    Si alguien ya les hizo su factura, salen de la lista o quedan «ya_facturado»: se dice, no es falla.
 *  · ⛔ El filtro `c43 IN ('A','N')` no se amplía: los tickets con nombre en `R` con saldo están TODOS cubiertos por una
 *    factura viva (Edgar, 2026-12-11: 122 de 122). Si uno no lo está, la regla cambió y hay que volver a medirla.
 *  · Cada sucursal en menos de 8 s (la pestaña pide una por una).
 * Candados: clúster de prod por `system_identifier`, READ ONLY, statement_timeout, ROLLBACK. Lee `PROD_DB_URL` (o
 * `DATABASE_URL_NEW` si aquella no trae contraseña). Imprime el host, nunca la URL.
 */
const path = require('path');
const REPO = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(REPO, '.env'), quiet: true });
const { Client } = require('pg');
const jiti = require(path.join(REPO, 'node_modules/jiti'))(__filename, { alias: { '@megadulces/contracts': path.join(REPO, 'libs/contracts/src/index.ts') } });
const T = jiti(path.join(REPO, 'libs/finance/src/lib/cortes-sucursales/tickets-sin-factura.ts'));
const N = jiti(path.join(REPO, 'libs/finance/src/lib/cortes-sucursales/tickets-con-nombre.ts'));

const PROD_CLUSTER_ID = process.env.PROD_CLUSTER_ID || '7688376744939610156';
const SUCURSALES = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];
const hoy = process.argv[2] || new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const pg = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };
const fmt = (n) => (n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const llave = (t) => `${t.sucursal}|${Number(t.caja)}|${String(t.folio).trim()}`;
/** Reemplaza un texto que tiene que existir una sola vez (si la consulta cambió, el testigo no se arma a ciegas). */
const cambiar = (sql, de, a) => {
  if (sql.split(de).length !== 2) throw new Error(`el testigo no encontró una sola vez: ${de}`);
  return sql.replace(de, a);
};
/** El testigo: la consulta de CONTADO con el filtro invertido, sin nada del cliente (así se midió el C0 del 10-dic). */
const SQL_TESTIGO = cambiar(T.SQL_TICKETS_SIN_FACTURA, "AND k.c10 = 'CONTADO'", "AND k.c10 <> 'CONTADO'");
/** Los tickets con nombre en `R` con saldo (el filtro que NO se amplía). */
const SQL_EN_R = cambiar(SQL_TESTIGO, "AND k.c43 IN ('A', 'N')", "AND k.c43 = 'R'");
/**
 * Rebanada 0: ¿la global (`U-D-6`) toma tickets de clientes con nombre? Medido sólo en la 08 el 9-dic (707 tickets, todos
 * CONTADO); en la red, la consulta de una vez excedió el tiempo (10-dic). Aquí va sucursal por sucursal: los tickets que
 * apuntan los renglones de las globales vivas de 2026 (por renglón, `c19`–`c22`), contra los tickets con nombre de 2026.
 * Si son cero, en CSU.46 no existe la carrera con la global que CSU.45 tiene en CONTADO. Es información, no un control.
 */
const SQL_GLOBALES_2026 = `
SELECT DISTINCT (l.c21)::integer || '|' || btrim(l.c22) AS llave
  FROM kepler_ods.kdm1 h
  JOIN kepler_ods.kdm2 l ON l.sucursal = h.sucursal AND l.c1 = h.c1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = h.c4
   AND l.c5 = h.c5 AND l.c6 = h.c6
 WHERE h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 6 AND h.c1 = h.sucursal AND h.sucursal = $1
   AND coalesce(h.c43, '') <> 'C' AND h.c9 >= '2026-01-01' AND l.c19 = 'D' AND l.c20 = 10`;
const SQL_CON_NOMBRE_2026 = `
SELECT (k.c5)::integer || '|' || btrim(k.c6) AS llave
  FROM kepler_ods.kdm1 k
 WHERE k.c2 = 'U' AND k.c3 = 'D' AND k.c4 = 10 AND k.c1 = k.sucursal AND k.sucursal = $1
   AND k.c9 >= '2026-01-01' AND k.c10 <> 'CONTADO'`;
/** El control del instrumento: los de CONTADO, con la MISMA llave, sí tienen que aparecer (si no, el cero no dice nada). */
const SQL_CONTADO_2026 = cambiar(SQL_CON_NOMBRE_2026, "AND k.c10 <> 'CONTADO'", "AND k.c10 = 'CONTADO'");

/** Los 7 del 9-dic en la 08 y la clase esperada. */
const LOS_SIETE = { 'UD1002-0008313': 'no_efectivo', 'UD1004-0011073': 'convertible', 'UD1004-0011135': 'convertible',
  'UD1004-0011136': 'convertible', 'UD1004-0011137': 'convertible', 'UD1004-0011173': 'convertible', 'UD1005-0006287': 'convertible' };

const tipoRfc = (c) => {
  if (c.falta === 'cliente') return 'sin ficha en kdud';
  const r = (c.rfc || '').toUpperCase();
  if (r === 'XAXX010101000') return 'genérico';
  return /^[A-Z&Ñ]{3,4}\d{6}[A-Z0-9]{3}$/.test(r) ? 'real' : 'ilegible';
};

function url() {
  const p = process.env.PROD_DB_URL;
  try { if (p && new URL(p).password) return p; } catch { /* cae a la otra */ }
  return process.env.DATABASE_URL_NEW;
}

function tabla(titulo, tickets, eje) {
  const m = {};
  for (const t of tickets) {
    const k = eje(t);
    m[k] ??= { tickets: 0, importe: 0 };
    m[k].tickets++;
    m[k].importe = Math.round((m[k].importe + T.importeDeClase(t)) * 100) / 100;
  }
  console.log(`\n${titulo}`);
  for (const [k, v] of Object.entries(m).sort()) console.log(`  ${k.padEnd(34)} ${String(v.tickets).padStart(6)} · $${fmt(v.importe)}`);
}

(async () => {
  const u = url();
  if (!u) throw new Error('Falta PROD_DB_URL / DATABASE_URL_NEW en .env');
  console.log(`host ${new URL(u).host} · FECHA DE CORTE ${hoy} · gracia ${T.DIAS_DE_GRACIA} días · ventana de globales −${T.VENTANA_GLOBAL.antes}/+${T.VENTANA_GLOBAL.despues}`);
  const c = new Client({ connectionString: u, application_name: 'csu46-tickets-con-nombre-prod' });
  await c.connect();
  let rojo = false;
  const ok = (cond, txt, extra) => {
    if (!cond) rojo = true;
    console.log(`${cond ? 'OK   ' : 'FALLA'} ${txt}${cond || extra === undefined ? '' : `  salió ${JSON.stringify(extra)}`}`);
  };
  try {
    const id = (await c.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id;
    if (id !== PROD_CLUSTER_ID) throw new Error(`el clúster ${id} NO es prod (${PROD_CLUSTER_ID})`);
    await c.query('BEGIN TRANSACTION READ ONLY');
    await c.query("SET LOCAL statement_timeout = '120s'");

    const tickets = [];
    const testigo = [];
    const tiempos = {};
    for (const s of SUCURSALES) {
      const t0 = Date.now();
      const crudos = (await c.query(pg(T.SQL_TICKETS_CON_NOMBRE_SIN_FACTURA), T.parametrosTicketsSinFactura([s]))).rows;
      const refs = crudos.length
        ? (await c.query(pg(T.SQL_FACTURAS_DE_LOS_TICKETS), T.parametrosFacturasDeLosTickets([s], crudos))).rows : [];
      tiempos[s] = Date.now() - t0;
      tickets.push(...N.armarTicketsConNombre(crudos, refs, hoy));
      // El testigo, con las mismas referencias de facturas (la consulta 2 no depende del cliente).
      const crudosT = (await c.query(pg(SQL_TESTIGO), T.parametrosTicketsSinFactura([s]))).rows;
      const refsT = crudosT.length
        ? (await c.query(pg(T.SQL_FACTURAS_DE_LOS_TICKETS), T.parametrosFacturasDeLosTickets([s], crudosT))).rows : [];
      testigo.push(...T.armarTicketsSinFactura(crudosT, refsT, hoy));
    }

    console.log(`\n${tickets.length} tickets con nombre en A/N con saldo al ${hoy} (10-dic: 575; 11-dic: 551, medido por Edgar)`);
    tabla('Por clase', tickets, (t) => t.clase);
    const conv = tickets.filter((t) => t.clase === 'convertible');
    tabla('Convertibles por sucursal', conv, (t) => t.sucursal);
    tabla('Convertibles por RFC del cliente (D1: todos se convierten)', conv, (t) => tipoRfc(t.cliente));
    tabla('Convertibles por cuenta de ventas (kduj; «catálogo» = cliente sin grupo → la de la UD1201)', conv, (t) => t.cliente.cuenta_ventas || 'catálogo');
    tabla('Convertibles por fecha (D5: todo 2026; los de 2025 se ven y no se convierten)', conv,
      (t) => (t.fecha < '2026-01-01' ? '2025' : t.fecha < '2026-10-01' ? '2026 ene–sep' : '2026 desde el 1-oct'));
    const apartados = tickets.filter((t) => t.clase === 'sin_cliente' || t.clase === 'sin_cuenta');
    if (apartados.length) {
      console.log('\nLos que el cliente aparta:');
      for (const t of apartados) console.log(`  ${t.sucursal} ${t.documento} ${t.fecha} · ${t.clase} · ${t.cliente.motivo}`);
    }
    console.log(`\nTiempo por sucursal (consulta 1 + 2): ${Object.entries(tiempos).map(([s, ms]) => `${s} ${ms} ms`).join(' · ')}`);

    console.log('\nControles:');
    const porLlave = new Map(tickets.map((t) => [llave(t), t]));
    const porLlaveT = new Map(testigo.map((t) => [llave(t), t]));
    const faltan = testigo.filter((t) => !porLlave.has(llave(t))).map((t) => `${t.sucursal} ${t.documento}`);
    const sobran = tickets.filter((t) => !porLlaveT.has(llave(t))).map((t) => `${t.sucursal} ${t.documento}`);
    ok(!faltan.length && !sobran.length, `testigo: la consulta de CONTADO invertida a mano trae los mismos ${testigo.length} tickets`, { faltan: faltan.slice(0, 5), sobran: sobran.slice(0, 5) });
    const distintas = tickets.filter((t) => {
      const x = porLlaveT.get(llave(t));
      if (!x) return false;
      if (x.clase === t.clase) return false;
      return !(x.clase === 'convertible' && (t.clase === 'sin_cliente' || t.clase === 'sin_cuenta'));
    }).map((t) => `${t.sucursal} ${t.documento} ${porLlaveT.get(llave(t)).clase}→${t.clase}`);
    ok(!distintas.length, 'testigo: la misma clase que el clasificador de la pestaña (el cliente sólo aparta convertibles)', distintas.slice(0, 5));

    for (const [doc, esperada] of Object.entries(LOS_SIETE)) {
      const t = tickets.find((x) => x.sucursal === '08' && x.documento === doc);
      if (!t) console.log(`INFO  08 ${doc} ya no está sin factura (alguien la hizo): sale de la lista`);
      else if (t.clase === 'ya_facturado') console.log(`INFO  08 ${doc} ya tiene una factura viva`);
      else ok(t.clase === esperada, `08 ${doc} (9-dic) → ${esperada}`, [t.clase, t.cliente.motivo]);
    }

    const crudosR = [];
    const refsR = [];
    for (const s of SUCURSALES) {
      const cr = (await c.query(pg(SQL_EN_R), T.parametrosTicketsSinFactura([s]))).rows;
      crudosR.push(...cr);
      if (cr.length) refsR.push(...(await c.query(pg(T.SQL_FACTURAS_DE_LOS_TICKETS), T.parametrosFacturasDeLosTickets([s], cr))).rows);
    }
    const enR = T.armarTicketsSinFactura(crudosR, refsR, hoy);
    const rSinFactura = enR.filter((t) => t.en_factura < t.renglones).map((t) => `${t.sucursal} ${t.documento} ${t.en_factura}/${t.renglones}`);
    ok(!rSinFactura.length, `⛔ c43 = 'R': los ${enR.length} tickets con nombre en R con saldo están cubiertos por una factura viva (el filtro no se amplía)`, rSinFactura.slice(0, 5));
    const lento = Object.entries(tiempos).filter(([, ms]) => ms >= 8000);
    ok(!lento.length, 'cada sucursal en menos de 8 s (la pestaña pide una por una)', lento);

    console.log('\nRebanada 0 · ¿la global toma tickets con nombre? (globales vivas de 2026, por renglón; información):');
    let enGlobal = 0;
    let contadoVisto = 0;
    for (const s of SUCURSALES) {
      const t0 = Date.now();
      const deGlobal = new Set((await c.query(SQL_GLOBALES_2026, [s])).rows.map((x) => x.llave));
      const conNombre = (await c.query(SQL_CON_NOMBRE_2026, [s])).rows.map((x) => x.llave);
      const ambos = conNombre.filter((k) => deGlobal.has(k));
      const contado = (await c.query(SQL_CONTADO_2026, [s])).rows.map((x) => x.llave);
      const contadoEnGlobal = contado.filter((k) => deGlobal.has(k)).length;
      enGlobal += ambos.length;
      contadoVisto += contadoEnGlobal;
      console.log(`  ${s}: ${deGlobal.size} tickets en globales · ${conNombre.length} con nombre, ${ambos.length} en una global` +
        `${ambos.length ? ` (p. ej. ${ambos.slice(0, 3).join(', ')})` : ''} · control: ${contadoEnGlobal} de ${contado.length} CONTADO en una global · ${Date.now() - t0} ms`);
    }
    ok(contadoVisto > 0, `el instrumento ve: ${contadoVisto} tickets de CONTADO de 2026 sí aparecen en una global con la misma llave`);
    console.log(`  → ${enGlobal === 0 ? 'ninguna global viva de 2026 toma un ticket con nombre: no hay carrera con la global' : `${enGlobal} tickets con nombre están en una global: la carrera existe`}`);
  } finally {
    await c.query('ROLLBACK').catch(() => undefined);
    await c.end();
  }
  if (rojo) { console.log('\nHay controles en rojo.'); process.exit(2); }
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
