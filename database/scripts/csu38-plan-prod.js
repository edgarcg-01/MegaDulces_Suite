/**
 * `[CSU.38]` ¿El plan de la Suite reproduce lo que Kepler escribió? Contra PROD, sólo lectura (anexo TF, ADR-129).
 *
 *   node database/scripts/csu38-plan-prod.js [AAAA-MM-DD desde]   (default 2026-10-01: la configuración vigente)
 *
 * Toma cada `U-D-12` viva que nació de un ticket y que es una conversión simple (sin la marca de devolución en `c11`),
 * capturada desde la fecha, en la red. Por cada una arma el plan (`planFacturaNoFiscal`) desde su TICKET y compara:
 *  · la cabecera: el clon del ticket con las columnas del plan, contra la cabecera que escribió Kepler, columna por columna;
 *  · los renglones: el clon de cada renglón del ticket con sus columnas, contra los renglones de Kepler;
 *  · la póliza: sus renglones (cuenta, cargo/abono, importe, documento) contra los de `kdc2AAMM`.
 * Lo que el plan recibe de quien escribe (folio, usuario, fecha y hora de captura, `c50`) se toma de la factura real:
 * se prueba la REGLA, no esos datos. `c14`/`c15`/`c16` se reportan aparte: D5 copia los del ticket y Kepler recalcula.
 * Sale con 2 si alguna otra columna no coincide en el 100 %.
 *
 * `[CSU.46]` (2026-12-11):
 *  · ⛔ Se apartan las facturas que escribió la SUITE (`c67` = `SUITE`, CSU.39/CSU.45): compararlas es medir el plan
 *    contra sí mismo. Medido ese día: 2,924 de las del universo eran suyas, y una falla de `c86` era del plan viejo.
 *  · `c27` del ticket se lee como estaba AL CONVERTIR: el ticket nace sin ella y el corte la llena, así que si la
 *    factura se capturó antes del documento del corte (`U-D-23`) de su apertura, el ticket la tenía vacía.
 *  · `--con-nombre`: los tickets de un cliente con nombre (CSU.46, anexo TF §8f) con fecha desde la fecha, conversión
 *    COMPLETA, con la cuenta de ventas de su grupo (`kduj`) y el nombre del maestro, leídos con `clienteDelTicket` como
 *    los lee la Suite. Un ticket cuyo cliente la Suite no convertiría (sin ficha, dos fichas, sin cuenta) se cuenta aparte.
 *  · Una diferencia que no es de la regla se separa con su CAUSA, y sólo si la evidencia de ESE caso la muestra (si no,
 *    sigue siendo FALLA): el maestro cambió después de convertir; una persona eligió otro vendedor (ni el del ticket ni
 *    quien captura), otra fecha, otro producto en un renglón, u otra referencia (c24) o condición de pago (c30) que la
 *    que el plan copió del ticket; un documento posterior consumió la factura (sus renglones ligados en otro
 *    documento vivo); el corte cambió el ticket después (su nota lo dice y la factura es anterior al corte); Kepler no
 *    escribió la póliza (ni en el mes del documento ni en el de captura); el costo vino vacío; la cuenta es la del
 *    catálogo y no la del grupo (las sueltas que firmó D4).
 * Candados: clúster de prod por `system_identifier`, READ ONLY, statement_timeout, ROLLBACK.
 */
const path = require('path');
const REPO = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(REPO, '.env'), quiet: true });
const { Client } = require('pg');
const jiti = require(path.join(REPO, 'node_modules/jiti'))(__filename, { alias: { '@megadulces/contracts': path.join(REPO, 'libs/contracts/src/index.ts') } });
// [MCP.40.1.2] El plan se mudó a platform-core; jiti no resuelve el alias del puente de finanzas, así que va directo.
const A = jiti(path.join(REPO, 'libs/platform-core/src/lib/kepler/factura-no-fiscal.armador.ts'));
const N = jiti(path.join(REPO, 'libs/finance/src/lib/cortes-sucursales/tickets-con-nombre.ts'));
const K = jiti(path.join(REPO, 'libs/platform-core/src/lib/kepler/kepler-contable.ts'));

const PROD_CLUSTER_ID = process.env.PROD_CLUSTER_ID || '7688376744939610156';
const desde = process.argv.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) || '2026-10-01';
/** D5: la Suite copia los importes del ticket; Kepler recalcula (`c13`–`c16`, `c42` = total, y la póliza). */
const IMPORTES_D5 = new Set(['c13', 'c14', 'c15', 'c16', 'c42']);
/**
 * `--v1`: sólo lo que la v1 convierte — cliente CONTADO, ticket de 3 días o más antes de la captura, y conversión
 * COMPLETA (la factura trae todos los renglones del ticket; las parciales las eligió una persona y la v1 no las hace).
 */
const V1 = process.argv.includes('--v1');
const CON_NOMBRE = process.argv.includes('--con-nombre');
/** Las causas de una diferencia que no es de la regla, con la etiqueta con que se imprimen. Fuera de éstas, es FALLA. */
const MAESTRO = 'MAESTRO posterior';
const VENDEDOR = 'EDICIÓN: vendedor elegido en la factura';
const CONSUMIDA = 'POSTERIOR: un documento consumió la factura';
const CORTE = 'POSTERIOR: el corte cambió el ticket';
const SIN_POLIZA = 'KEPLER no escribió su póliza';
const COSTO = 'ENTRADA: costo vacío en Kepler';
const D4 = 'D4: la cuenta del catálogo, no la del grupo';
const FECHA = 'EDICIÓN: fecha cambiada en la factura';
const CAMPO_LIBRE = 'EDICIÓN: campo libre cambiado en la captura';
const RENGLON = 'EDICIÓN: renglón cambiado en la factura';
const CAUSAS = { D5: 'D5', [MAESTRO]: 'MAEST', [VENDEDOR]: 'EDIC', [FECHA]: 'EDIC', [CAMPO_LIBRE]: 'EDIC', [RENGLON]: 'EDIC', [CONSUMIDA]: 'POST', [CORTE]: 'POST', [SIN_POLIZA]: 'KEPLR', [COSTO]: 'ENTRD', [D4]: 'D4' };
if (V1 && CON_NOMBRE) throw new Error('--v1 y --con-nombre son universos distintos: uno a la vez');

function url() {
  const p = process.env.PROD_DB_URL;
  try { if (p && new URL(p).password) return p; } catch { /* cae a la otra */ }
  return process.env.DATABASE_URL_NEW;
}
const pad = (n) => String(n).padStart(2, '0');
/** pg lee `timestamp` en la hora local del proceso: se devuelve la fecha local, que es la que guardó Kepler. */
const fechaLocal = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const norma = (v) => {
  if (v instanceof Date) return fechaLocal(v);
  if (v === null || v === undefined) return '';
  const s = String(v).trim();
  return s !== '' && Number.isFinite(Number(s)) ? String(Number(s)) : s;
};
const fechaDe = (v) => (v instanceof Date ? fechaLocal(v) : String(v).slice(0, 10));

(async () => {
  const u = url();
  console.log(`host ${new URL(u).host} · conversiones simples capturadas desde ${desde}`);
  const c = new Client({ connectionString: u, application_name: 'csu38-plan-prod' });
  await c.connect();
  let rojo = false;
  try {
    const id = (await c.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id;
    if (id !== PROD_CLUSTER_ID) throw new Error(`el clúster ${id} NO es prod (${PROD_CLUSTER_ID})`);
    await c.query('BEGIN TRANSACTION READ ONLY');
    await c.query("SET LOCAL statement_timeout = '120s'");

    const facturas = (await c.query(`
      SELECT f.* FROM kepler_ods.kdm1 f
       WHERE f.c2 = 'U' AND f.c3 = 'D' AND f.c4 = 12 AND f.c1 = f.sucursal AND coalesce(f.c43, '') <> 'C'
         AND btrim(f.c36) = 'D' AND btrim(f.c37::text) = '10' AND coalesce(btrim(f.c11), '') = '' AND f.c68::date >= $1::date
         AND (NOT $2::boolean OR (btrim(f.c10) = 'CONTADO' AND EXISTS (SELECT 1 FROM kepler_ods.kdm1 t WHERE t.sucursal = f.sucursal AND t.c1 = f.sucursal
               AND t.c2 = 'U' AND t.c3 = 'D' AND t.c4 = 10 AND t.c5 = f.c38::numeric AND t.c6 = f.c39 AND f.c68::date - t.c9::date >= 3)))
         AND (NOT $3::boolean OR EXISTS (SELECT 1 FROM kepler_ods.kdm1 t WHERE t.sucursal = f.sucursal AND t.c1 = f.sucursal
               AND t.c2 = 'U' AND t.c3 = 'D' AND t.c4 = 10 AND t.c5 = f.c38::numeric AND t.c6 = f.c39 AND btrim(t.c10) <> 'CONTADO' AND t.c9::date >= $1::date))
       ORDER BY f.sucursal, f.c6`, [desde, V1, CON_NOMBRE])).rows;
    const suyas = facturas.filter((f) => String(f.c67).trim() === 'SUITE').length;
    facturas.splice(0, facturas.length, ...facturas.filter((f) => String(f.c67).trim() !== 'SUITE'));
    console.log(`${facturas.length} facturas de Kepler · ${suyas} de la Suite apartadas (c67 = SUITE: serían el plan contra sí mismo)`);
    // El documento del corte (U-D-23) de cada apertura, con su hora de captura: antes de él, el ticket no tenía c27.
    const cortes = new Map((await c.query(`
      SELECT e.sucursal || '|' || ltrim(substring(btrim(e.c16) FROM '^Caja ([0-9]+)-'), '0') || '|' || ltrim(substring(btrim(e.c16) FROM '^Caja [0-9]+-([0-9]+)$'), '0') llave,
             to_char(min(h.c68::date + nullif(btrim(h.c69), '')::time), 'YYYY-MM-DD HH24:MI') corte
        FROM kepler_ods.kdue e
        JOIN kepler_ods.kdm1 h ON h.sucursal = e.sucursal AND h.c1 = e.c1 AND h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 23 AND h.c5 = 1 AND h.c6 = e.c6
       WHERE e.c1 = e.sucursal AND e.c2 = 'CONTADO' AND e.c29 = 'C' AND e.c4 = 23 AND e.c5 = 1 AND e.c7 >= $1::date - 10 AND coalesce(h.c43, '') <> 'C'
       GROUP BY 1`, [desde])).rows.map((x) => [x.llave, x.corte]));
    let sinC27 = 0, noConvertibles = 0;
    const cuenta = {}; const ejemplos = {};
    const anotar = (k, ok, ej) => { cuenta[k] ??= [0, 0]; cuenta[k][ok ? 0 : 1]++; if (!ok && !ejemplos[k]) ejemplos[k] = ej; };
    let comparadas = 0, negadas = 0, parciales = 0;
    const polizas = new Map();

    for (const f of facturas) {
      const llave = [f.sucursal, Number(f.c38), String(f.c39).trim()];
      const tk = (await c.query(`SELECT * FROM kepler_ods.kdm1 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c5 = $2 AND c6 = $3`, llave)).rows[0];
      if (!tk) { anotar('(ticket no encontrado)', false, f.c6); continue; }
      const lt = (await c.query(`SELECT * FROM kepler_ods.kdm2 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND c5 = $2 AND c6 = $3 ORDER BY c7`, [f.sucursal, tk.c5, tk.c6])).rows;
      const lf = (await c.query(`SELECT * FROM kepler_ods.kdm2 WHERE sucursal = $1 AND c1 = $1 AND c2 = 'U' AND c3 = 'D' AND c4 = 12 AND c5 = $2 AND c6 = $3 ORDER BY c7`, [f.sucursal, f.c5, f.c6])).rows;
      const cli = (await c.query(`SELECT c3, c4, c5, c6, c27 FROM kepler_ods.kdud WHERE sucursal = $1 AND btrim(c2) = btrim($2) LIMIT 1`, [f.sucursal, tk.c10])).rows[0] || { c3: '', c4: '', c5: '', c6: '', c12: '', c27: '' };
      const cf = Object.fromEntries(lf.map((l) => [Number(l.c7), l]));
      if ((V1 || CON_NOMBRE) && lf.length !== lt.length) { parciales++; continue; }
      let cliente = null;
      if (CON_NOMBRE) {
        const fichas = (await c.query(`SELECT btrim(d.c2) clave, btrim(d.c3) nombre, btrim(d.c10) rfc, btrim(d.c13) grupo,
              (SELECT json_agg(btrim(j.c3)) FROM kepler_ods.kduj j WHERE j.sucursal = d.sucursal AND btrim(j.c1) = btrim(d.c13) AND btrim(d.c13) <> '') cuentas
            FROM kepler_ods.kdud d WHERE d.sucursal = $1 AND btrim(d.c2) = btrim($2) LIMIT 2`, [f.sucursal, tk.c10])).rows;
        cliente = N.clienteDelTicket({ cliente: tk.c10, nombre: tk.c32, clientes: fichas });
        if (cliente.falta) { noConvertibles++; anotar(`(la Suite no lo convertiría: falta ${cliente.falta})`, false, `${f.sucursal} ${f.c6}: ${cliente.motivo}`); continue; }
      }
      const hh = String(f.c69 ?? '').trim().split(':');
      const capturada = `${fechaDe(f.c68)} ${pad(Number(hh[0]))}:${pad(Number(hh[1]))}`;
      const corte = cortes.get(`${f.sucursal}|${Number(tk.c5)}|${String(tk.c80 ?? '').trim().replace(/^0+/, '')}`);
      if (corte && capturada <= corte) { tk.c27 = ''; sinC27++; }

      const ticket = {
        sucursal: f.sucursal, caja: Number(tk.c5), folio: String(tk.c6).trim(), fecha: fechaDe(f.c9), estado: 'N',
        total: Number(tk.c16), iva: Number(tk.c14), ieps: Number(tk.c15), saldo: Number(tk.c16), cliente: String(tk.c32 || '').trim() || 'CONTADO', // como el escritor (kepler-factura-no-fiscal-sink.adapter.ts)
        // [CSU.46] El descuento del ticket (`c19`), tal cual: la factura lo copia y uno vacío va '0'.
        descuento: tk.c19 === null || tk.c19 === undefined ? '' : String(tk.c19),
        renglones: lt.map((l) => ({ renglon: Number(l.c7), sku: String(l.c8).trim(), cantidad: Number(l.c9), pendiente: Number(l.c9), costo: Number(cf[Number(l.c7)]?.c50 || 0) })),
      };
      const cap = { folio: String(f.c6).trim(), usuario: String(f.c67).trim(), fechaCaptura: fechaDe(f.c68), hora: String(f.c69).trim() };
      // [CSU.46] Kepler relee el maestro al convertir: la dirección y, con un cliente con nombre, el nombre (CONTADO se queda el del ticket).
      const maestro = { calle: cli.c4 || '', ciudad: cli.c5 || '', estado: cli.c6 || '', cp: cli.c27 || '', ...(String(tk.c10).trim() !== 'CONTADO' ? { nombre: cliente?.nombre ?? cli.c3 ?? '' } : {}) };
      const r = A.planFacturaNoFiscal(ticket, A.CATALOGO_UD12_MEDIDO, maestro, cap, cliente?.cuenta_ventas ? { cuentaVentas: cliente.cuenta_ventas } : {});
      if (!r.ok) { negadas++; anotar(`(plan negado: ${r.motivo.slice(0, 40)})`, false, `${f.sucursal} ${f.c6}`); continue; }
      comparadas++;
      if (comparadas % 250 === 0) console.log(`  … ${comparadas}`);

      const clon = { ...tk, ...r.plan.cabecera };
      // [CSU.46] Lo que la factura relee del maestro (`kdud`) el testigo sólo lo tiene como está HOY. Si la factura lleva lo
      // del ticket y ningún documento del cliente capturado ANTES de ella trae lo de hoy, el maestro cambió después de
      // convertir: se separa como «MAESTRO posterior», caso por caso y con esa evidencia (medido el 2026-12-11: en 21 nombres
      // y 44 direcciones, ningún documento anterior a la factura traía lo de hoy).
      let primeras = null; let nombrePosterior = false;
      const maestroPosterior = async (k) => {
        const que = { c32: 'nombre', c33: 'dir', c34: 'dir', c35: 'dir' }[k];
        if (!que || norma(f[k]) !== norma(tk[k]) || (k === 'c32' && !('c32' in r.plan.cabecera))) return false;
        primeras ??= (await c.query(`SELECT
               to_char(min(o.c68::date + nullif(btrim(o.c69), '')::time) FILTER (WHERE btrim(o.c32) = $3), 'YYYY-MM-DD HH24:MI') nombre,
               to_char(min(o.c68::date + nullif(btrim(o.c69), '')::time) FILTER (WHERE concat_ws('|', btrim(o.c33), btrim(o.c34), btrim(o.c35)) = $4), 'YYYY-MM-DD HH24:MI') dir
             FROM kepler_ods.kdm1 o WHERE o.sucursal = $1 AND o.c1 = $1 AND btrim(o.c10) = btrim($2) AND o.c2 = 'U' AND o.c3 = 'D' AND o.c68 >= '2025-01-01'`,
          [f.sucursal, tk.c10, String(clon.c32 ?? '').trim(), [clon.c33, clon.c34, clon.c35].map((v) => String(v ?? '').trim()).join('|')])).rows[0];
        const primera = primeras[que];
        return !primera || primera > capturada;
      };
      // Una persona eligió otro vendedor: ni el del ticket ni quien captura. El del maestro ya no se aparta: de las 90
      // conversiones de Kepler (sin la Suite, desde sep) cuyo ticket y maestro tienen vendedores distintos, 89 se quedan
      // con el del ticket y 1 toma el del maestro (medido el 2026-12-11): el maestro no es regla, es la persona.
      const vendedorEditado = norma(f.c12) !== norma(tk.c12) && norma(f.c12) !== norma(f.c67);
      // La fecha de la factura no es la del ticket: la eligió una persona (la Suite usa siempre la del ticket). Kepler deja
      // en `c18` la del ticket en 381 de esas 389, y la de la factura en 8 (medido el 2026-12-11).
      const fechaEditada = fechaDe(f.c9) !== fechaDe(tk.c9);
      // Un documento vivo que liga renglones de esta factura (`kdm2.c19`–`c22`): la consumió después (medido: U-A-25).
      let hijo;
      const consumida = async () => {
        if (hijo === undefined) {
          hijo = (await c.query(`SELECT p.c2 || '-' || p.c3 || '-' || p.c4::int || ' ' || btrim(p.c6) doc FROM kepler_ods.kdm2 h
              JOIN kepler_ods.kdm1 p ON p.sucursal = h.sucursal AND p.c1 = h.c1 AND p.c2 = h.c2 AND p.c3 = h.c3 AND p.c4 = h.c4 AND p.c5 = h.c5 AND p.c6 = h.c6 AND coalesce(p.c43, '') <> 'C'
             WHERE h.sucursal = $1 AND h.c1 = $1 AND btrim(h.c19) = 'D' AND h.c20 = 12 AND h.c21 = $2 AND btrim(h.c22) = $3 LIMIT 1`,
            [f.sucursal, f.c5, String(f.c6).trim()])).rows[0]?.doc ?? null;
        }
        return hijo !== null;
      };
      const causaCabecera = async (k) => {
        if (await maestroPosterior(k)) return MAESTRO;
        if (k === 'c12' && vendedorEditado) return VENDEDOR;
        if (k === 'c18' && fechaEditada && norma(clon.c18) === norma(tk.c18) && norma(f.c18) === norma(f.c9)) return FECHA;
        // `c24` (referencia) y `c30` (condición de pago) se escriben a mano en la captura: Kepler copia el del ticket en
        // 7,620 y 7,978 de 7,980 conversiones; `c24` cambia en 359 (357 escritas sobre vacío) y, de las 61 pagadas sólo
        // con el medio `c87`, 60 se quedan en «Pago de contado» (medido el 2026-12-11).
        if ((k === 'c24' || k === 'c30') && norma(clon[k]) === norma(tk[k])) return CAMPO_LIBRE;
        if (k === 'c43' && await consumida()) return CONSUMIDA;
        if (k === 'c26' && corte && capturada <= corte && /en el corte/i.test(String(tk.c26 ?? ''))) return CORTE;
        return null;
      };
      for (const k of Object.keys(f)) {
        if (k === 'sucursal') continue;
        const ok = norma(clon[k]) === norma(f[k]);
        const causa = IMPORTES_D5.has(k) ? 'D5' : ok ? null : await causaCabecera(k);
        if (causa === MAESTRO && k === 'c32') nombrePosterior = true;
        anotar(causa ? `cabecera ${k} (${causa})` : `cabecera ${k}`, ok, `${f.sucursal} ${f.c6}: plan ${norma(clon[k])} · Kepler ${norma(f[k])}`);
      }
      anotar('renglones: cuántos', lf.length === lt.length, `${f.sucursal} ${f.c6}: ticket ${lt.length} · factura ${lf.length}`);
      for (const p of r.plan.renglones) {
        const base = lt.find((l) => Number(l.c7) === p.renglon); const real = cf[p.renglon];
        if (!real) continue;
        const clonR = { ...base, ...p.columnas };
        // El producto del renglón de la factura no es el del ticket: una persona lo cambió al capturar.
        const renglonEditado = norma(real.c8) !== norma(base?.c8);
        for (const k of Object.keys(real)) {
          if (k === 'sucursal') continue;
          const ok = norma(clonR[k]) === norma(real[k]);
          let causa = null;
          if (!ok && renglonEditado) causa = RENGLON;
          else if (!ok && k === 'c27' && vendedorEditado && norma(real.c27) === norma(f.c12)) causa = VENDEDOR;
          else if (!ok && k === 'c24' && await consumida()) causa = CONSUMIDA;
          else if (!ok && k === 'c50' && norma(real.c50) === '') causa = COSTO;
          anotar(causa ? `renglón ${k} (${causa})` : `renglón ${k}`, ok, `${f.sucursal} ${f.c6}/${p.renglon}: plan ${norma(clonR[k])} · Kepler ${norma(real[k])}`);
        }
      }
      const tabla = r.plan.tablaPoliza;
      if (!polizas.has(tabla)) {
        const m = new Map();
        for (const x of (await c.query(`SELECT * FROM kepler_ods.${tabla} WHERE c15 = 'U' AND c16 = 'D' AND c17 = '12'`)).rows) {
          const k = `${x.sucursal}|${String(x.c19).trim()}`; if (!m.has(k)) m.set(k, []); m.get(k).push(x);
        }
        polizas.set(tabla, m);
      }
      const reales = (polizas.get(tabla).get(`${f.sucursal}|${cap.folio}`) || []).filter((x) => x.c14 === f.sucursal).sort((a, b) => Number(a.c10) - Number(b.c10));
      let sinPoliza = false;
      if (!reales.length) {
        const otra = K.tablaPolizaDelMes(fechaDe(f.c68));
        const existe = otra && otra !== tabla && (await c.query('SELECT to_regclass($1) IS NOT NULL AS hay', [`kepler_ods.${otra}`])).rows[0].hay;
        const enOtra = existe ? Number((await c.query(`SELECT count(*) n FROM kepler_ods.${otra} WHERE c15 = 'U' AND c16 = 'D' AND c17 = '12' AND sucursal = $1 AND c14 = $1 AND btrim(c19) = $2`, [f.sucursal, cap.folio])).rows[0].n) : 0;
        sinPoliza = enOtra === 0;
      }
      anotar(sinPoliza ? `póliza: cuántos renglones (${SIN_POLIZA})` : 'póliza: cuántos renglones', reales.length === r.plan.poliza.renglones.length, `${f.sucursal} ${f.c6}: plan ${r.plan.poliza.renglones.length} · Kepler ${reales.length}`);
      for (const p of r.plan.poliza.renglones) {
        const real = reales.find((x) => Number(x.c10) === p.c10);
        if (!real) continue;
        for (const k of Object.keys(p)) {
          const ok = norma(p[k]) === norma(real[k]);
          // El concepto de la póliza es el nombre de la factura a 40: si ese nombre era el del maestro de antes, también.
          const cortado = String(tk.c32 ?? '').trim().slice(0, A.LARGO_CONCEPTO_POLIZA).trimEnd();
          const d4 = !ok && k === 'c3' && cliente?.cuenta_ventas && norma(real.c3) === norma(A.CATALOGO_UD12_MEDIDO.ventas);
          const d5 = (k === 'c5' || k === 'c9') ? ' (D5)' : (!ok && k === 'c6' && nombrePosterior && norma(real[k]) === norma(cortado)) ? ` (${MAESTRO})` : d4 ? ` (${D4})` : '';
          anotar(`póliza ${k}${d5}`, ok, `${f.sucursal} ${f.c6}/${p.c10}: plan ${norma(p[k])} · Kepler ${norma(real[k])}`);
        }
      }
    }

    console.log(`\n${comparadas} comparadas · ${negadas} con el plan negado · ${parciales} parciales apartadas (--v1/--con-nombre) · ${noConvertibles} que la Suite no convertiría · ${sinC27} capturadas antes del corte de su apertura (el ticket aún sin c27)\n`);
    const filas = Object.entries(cuenta).sort(([a], [b]) => a.localeCompare(b, 'es', { numeric: true }));
    for (const [k, [bien, mal]] of filas) {
      const pct = (100 * bien / (bien + mal)).toFixed(1);
      const causa = Object.keys(CAUSAS).find((x) => k.endsWith(`(${x})`));
      const explicada = Boolean(causa);
      if (mal > 0) console.log(`${(causa ? CAUSAS[causa] : 'FALLA').padEnd(5)} ${k.padEnd(28)} ${bien}/${bien + mal} (${pct} %)  ej. ${ejemplos[k]}`);
      if (mal > 0 && !explicada) rojo = true;
    }
    const perfectas = filas.filter(([, [, mal]]) => mal === 0).length;
    console.log(`\n${perfectas} de ${filas.length} comparaciones al 100 %`);
  } finally {
    await c.query('ROLLBACK').catch(() => undefined);
    await c.end();
  }
  if (rojo) { console.log('\nHay columnas que el plan no reproduce.'); process.exit(2); }
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
