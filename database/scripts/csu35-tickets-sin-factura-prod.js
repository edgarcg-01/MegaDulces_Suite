/**
 * `[CSU.35]` Los tickets de contado sin factura, por su camino real, contra PROD, sólo lectura (anexo TF).
 *
 *   node database/scripts/csu35-tickets-sin-factura-prod.js [AAAA-MM-DD hoy]   (default: hoy en México)
 *
 * `SQL_TICKETS_SIN_FACTURA` + `ticketSinFactura` + `resumirTicketsSinFactura`, cargados tal cual con jiti. Imprime el
 * resumen por clase, por sucursal y los días con algo que hacer. Sale con 2 si falla un control.
 *
 * Controles (respuesta conocida, 2026-12-01):
 *  · «Documentos previos» de Kepler (capturas de Francisco, pruebas del 1-dic): muestra 17 tickets y oculta 6. Kepler
 *    muestra ⇔ ninguna factura viva apunta al ticket: los 17 sin factura, los 6 con factura.
 *  · `03 UD1001-0020447` convertible (Francisco la convirtió en `UD1201-0000436` y la dio de baja → volvió a `A`).
 *  · `03 UD1002-0045164` ya facturado: la global `0000374` apunta sus dos renglones aunque el ticket siga `N`.
 *  · `03 UD1002-0047172` ya facturado: las globales apuntan sus 3 renglones (su `c24` sólo marcaba el 3).
 *  · `03 UD1001-0020448` ausente (se convirtió con la fecha del ticket: `UD1201-0000437`).
 *  · Sin ventana: ninguna global viva de 2026, de cualquier fecha, apunta a un ticket `convertible` (la ventana de ±5
 *    días de la consulta del servicio no pierde nada).
 *  · `[CSU.35c]` (2026-12-04) `03 UD1001-0033139` y `03 UD1003-0013874` sin costo estándar (`40216` y `17178`: sin ficha en
 *    la 03), y un testigo en SQL —sin el cruce de JS— de qué tickets tienen un producto sin `kdii.c77` mayor que cero:
 *    ninguno sale convertible y todos los `sin_costo` están en él.
 * Candados: clúster de prod por `system_identifier`, READ ONLY, statement_timeout, ROLLBACK. Lee `PROD_DB_URL` (o
 * `DATABASE_URL_NEW` si aquella no trae contraseña). Imprime el host, nunca la URL.
 */
const path = require('path');
const REPO = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(REPO, '.env'), quiet: true });
const { Client } = require('pg');
const jiti = require(path.join(REPO, 'node_modules/jiti'))(__filename, { alias: { '@megadulces/contracts': path.join(REPO, 'libs/contracts/src/index.ts') } });
const T = jiti(path.join(REPO, 'libs/finance/src/lib/cortes-sucursales/tickets-sin-factura.ts'));

const PROD_CLUSTER_ID = process.env.PROD_CLUSTER_ID || '7688376744939610156';
const SUCURSALES = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];
const hoy = process.argv[2] || new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const pg = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };
const fmt = (n) => (n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Lo que mostró «Documentos previos» en la 03 (capturas del 1-dic). Los 3 de hoy salen como `reciente`. */
// La captura mostraba 17; tres eran del mismo día (2026-12-01: UD1003-0042088, UD1006-0000712, UD1006-0000686) y su global
// salió después (medido el 2026-12-02: F, saldo 0). Un control que depende del día caduca: quedan los 14 de días viejos.
const KEPLER_MUESTRA = ['UD1001-0020687', 'UD1003-0013793', 'UD1002-0022251', 'UD1002-0022024', 'UD1002-0021969',
  'UD1002-0022196', 'UD1001-0033100', 'UD1001-0033165', 'UD1001-0033013', 'UD1003-0030398', 'UD1002-0018966',
  'UD1003-0014530', 'UD1002-0021471', 'UD1002-0021459'];
const KEPLER_OCULTA = ['UD1002-0045164', 'UD1002-0047172', 'UD1002-0045380', 'UD1004-0017940', 'UD1004-0017929',
  'UD1004-0018037'];

/**
 * `[CSU.35c]` Testigo en SQL: los tickets con un renglón cuyo producto no tiene costo estándar mayor que cero en la ficha
 * de la sucursal (sin ficha, vacío o cero). El número se lee en SQL, no con `costoUtil`.
 */
const SQL_SIN_COSTO = `
SELECT DISTINCT l.sucursal || '|' || (l.c5)::integer || '|' || btrim(l.c6) AS llave
  FROM kepler_ods.kdm1 k
  JOIN kepler_ods.kdm2 l ON l.sucursal = k.sucursal AND l.c1 = k.c1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = 10
   AND l.c5 = k.c5 AND l.c6 = k.c6
 WHERE k.c2 = 'U' AND k.c3 = 'D' AND k.c4 = 10 AND k.c1 = k.sucursal AND k.sucursal = ANY($1::text[])
   AND k.c43 IN ('A', 'N') AND k.c42 > 0 AND k.c10 = 'CONTADO'
   AND NOT EXISTS (SELECT 1 FROM kepler_ods.kdii i WHERE i.sucursal = l.sucursal AND btrim(i.c1) = btrim(l.c8)
                     AND btrim(i.c77) ~ '^[0-9]*[.]?[0-9]+$' AND btrim(i.c77)::numeric > 0)`;

/** Sin ventana de fechas: qué tickets apunta CUALQUIER global viva de 2026 de esas sucursales (lento; sólo control). */
const SQL_GLOBALES_SIN_VENTANA = `
SELECT DISTINCT l.sucursal || '|' || (l.c21)::integer || '|' || btrim(l.c22) AS llave
  FROM kepler_ods.kdm1 h
  JOIN kepler_ods.kdm2 l ON l.sucursal = h.sucursal AND l.c1 = h.c1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = h.c4
   AND l.c5 = h.c5 AND l.c6 = h.c6
 WHERE h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 6 AND h.c1 = h.sucursal AND h.sucursal = ANY($1::text[])
   AND coalesce(h.c43, '') <> 'C' AND h.c9 >= '2026-01-01' AND l.c19 = 'D' AND l.c20 = 10`;

function url() {
  const p = process.env.PROD_DB_URL;
  try { if (p && new URL(p).password) return p; } catch { /* cae a la otra */ }
  return process.env.DATABASE_URL_NEW;
}

(async () => {
  const u = url();
  if (!u) throw new Error('Falta PROD_DB_URL / DATABASE_URL_NEW en .env');
  console.log(`host ${new URL(u).host} · hoy ${hoy} · gracia ${T.DIAS_DE_GRACIA} días · ventana de globales −${T.VENTANA_GLOBAL.antes}/+${T.VENTANA_GLOBAL.despues}`);
  const c = new Client({ connectionString: u, application_name: 'csu35-tickets-sin-factura-prod' });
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

    const t0 = Date.now();
    const crudos = (await c.query(pg(T.SQL_TICKETS_SIN_FACTURA), T.parametrosTicketsSinFactura(SUCURSALES))).rows;
    const ms1 = Date.now() - t0;
    const refs = (await c.query(pg(T.SQL_FACTURAS_DE_LOS_TICKETS), T.parametrosFacturasDeLosTickets(SUCURSALES, crudos))).rows;
    const ms = Date.now() - t0;
    const tickets = T.armarTicketsSinFactura(crudos, refs, hoy);
    const r = T.resumirTicketsSinFactura(tickets, hoy);
    console.log(`\n${tickets.length} tickets CONTADO en A/N con saldo · ${refs.length} referencias de facturas vivas · ${ms1} + ${ms - ms1} ms\n`);

    const clases = ['convertible', 'sin_costo', 'parcial', 'ya_facturado', 'no_cuadra', 'sin_renglones', 'reciente'];
    console.log('clase'.padEnd(14), 'red'.padStart(22), ...Object.keys(r.por_sucursal).map((s) => s.padStart(20)));
    for (const k of clases) {
      const celda = (m) => (m && m[k] ? `${m[k].tickets} · $${fmt(m[k].importe)}` : '—');
      console.log(k.padEnd(14), celda(r.por_clase).padStart(22), ...Object.keys(r.por_sucursal).map((s) => celda(r.por_sucursal[s]).padStart(20)));
    }

    console.log('\nDías con 5 o más tickets (sin recientes):');
    for (const d of r.dias) {
      const n = Object.values(d.por_clase).reduce((s, v) => s + v.tickets, 0);
      if (n >= 5) console.log(`  ${d.sucursal} ${d.fecha} · ${Object.entries(d.por_clase).map(([k, v]) => `${k} ${v.tickets} $${fmt(v.importe)}`).join(' · ')}`);
    }

    console.log('\nControles:');
    const de = (s, doc) => tickets.find((t) => t.sucursal === s && t.documento === doc);
    const muestra = KEPLER_MUESTRA.map((doc) => de('03', doc));
    const oculta = KEPLER_OCULTA.map((doc) => de('03', doc));
    ok(muestra.every((t) => t && t.en_factura === 0), `Kepler MUESTRA ${KEPLER_MUESTRA.length}: ninguna factura viva los apunta`,
      muestra.filter((t) => !t || t.en_factura > 0).map((t) => t && t.documento));
    ok(oculta.every((t) => t && t.en_factura > 0), `Kepler OCULTA ${KEPLER_OCULTA.length}: una factura viva apunta a cada uno`,
      oculta.filter((t) => !t || t.en_factura === 0).map((t) => t && t.documento));
    const a = de('03', 'UD1001-0020447');
    ok(a && a.clase === 'convertible' && a.estado === 'A' && a.total === 179.1, '03 UD1001-0020447 convertible, A, $179.10', a && [a.clase, a.estado, a.total]);
    const b = de('03', 'UD1002-0045164');
    ok(b && b.clase === 'ya_facturado' && b.en_factura === 2, '03 UD1002-0045164 ya facturado (global 0000374, 2 de 2 renglones)', b && [b.clase, b.en_factura]);
    const p = de('03', 'UD1002-0047172');
    ok(p && p.clase === 'ya_facturado' && p.en_factura === 3 && p.renglones === 3,
      '03 UD1002-0047172 ya facturado: las globales apuntan sus 3 renglones (c24 sólo decía el 3)', p && [p.clase, p.en_factura, p.renglones]);
    ok(!de('03', 'UD1001-0020448'), '03 UD1001-0020448 ya no está (UD1201-0000437)');
    // [CSU.35c] Los que tienen un producto sin costo estándar en la ficha de la sucursal.
    const sc = (doc, sku) => {
      const t = de('03', doc);
      ok(t && t.clase === 'sin_costo' && t.sin_costo.join() === sku, `03 ${doc} sin costo estándar: el ${sku} no tiene ficha en la 03 (CSU.35c)`,
        t && [t.clase, t.sin_costo]);
    };
    sc('UD1001-0033139', '40216');
    sc('UD1003-0013874', '17178');
    const llave = (t) => `${t.sucursal}|${t.caja}|${t.folio}`;
    const testigo = new Set((await c.query(SQL_SIN_COSTO, [SUCURSALES])).rows.map((x) => x.llave));
    const convSinCosto = tickets.filter((t) => t.clase === 'convertible' && testigo.has(llave(t)));
    const sinCostoFuera = tickets.filter((t) => t.clase === 'sin_costo' && !testigo.has(llave(t)));
    ok(convSinCosto.length === 0 && sinCostoFuera.length === 0,
      `testigo en SQL: ${testigo.size} tickets con un producto sin costo estándar; ninguno convertible, y los ${tickets.filter((t) => t.clase === 'sin_costo').length} sin_costo están en él`,
      { convertibles: convSinCosto.map((t) => t.documento), fuera: sinCostoFuera.map((t) => t.documento) });
    ok(ms < 8000, `las dos consultas de la red en menos de 8 s (${ms} ms; la pantalla pide por sucursal; deuda CSU.35b)`);

    const conv = tickets.filter((t) => t.clase === 'convertible');
    const t1 = Date.now();
    const llaves = new Set((await c.query(SQL_GLOBALES_SIN_VENTANA, [SUCURSALES])).rows.map((x) => x.llave));
    const fugas = conv.filter((t) => llaves.has(`${t.sucursal}|${t.caja}|${t.folio}`));
    ok(fugas.length === 0, `sin ventana: ninguna global viva de 2026 apunta a los ${conv.length} convertibles (${Date.now() - t1} ms)`,
      fugas.slice(0, 5).map((t) => `${t.sucursal} ${t.documento}`));
  } finally {
    await c.query('ROLLBACK').catch(() => undefined);
    await c.end();
  }
  if (rojo) { console.log('\nHay controles en rojo.'); process.exit(2); }
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
