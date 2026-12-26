/* eslint-disable no-console */
/**
 * `[TLS.R0]` MEDIR HOY: de los pedidos de Telemarketing (`U-D-40`, `kdm1.c27 = 'TELEMARK'`) de los últimos días, cuántos
 * llegaron a cada paso en Kepler y en cuántos ese paso lo hizo la Suite. SÓLO LEE.
 *
 * Es la métrica de la propuesta TLS (`docs/IMPLEMENTACION/FASES/PROPUESTA_TLS_TELEMARKETING_SOLO_EN_SUITE.md`):
 * pasos del pedido capturados en la Suite ÷ pasos totales, por sucursal.
 *
 * Qué cuenta como «lo hizo la Suite», paso por paso (la llave es sucursal + serie + folio del pedido en Kepler):
 *   alta       commercial.quotes con kepler_folio (COT.7) — sin serie: se empareja por sucursal + folio
 *   autorizar  finance.order_authorizations, accion 'autorizar' (GP.A)
 *   surtir     commercial.wave_orders con stage distinto de 'en_ola' (GP.3)
 *   checar     commercial.order_checks con status 'checado' (GP.4)
 *   cargar     commercial.vehicle_load_orders con loaded_at y sin removed_at (GP.15)
 * Qué cuenta como «llegó al paso en Kepler»: el estatus `c11` (CREADO→AUTORIZADO→SURTIDO→CHECADO→EMBARCADO) o el
 * estado `c43` A/F (ya embarcado). Los cancelados (`c43 = 'C'`) no cuentan.
 *
 * Lo que NO afirma:
 *   · que la Suite haya ESCRITO el paso en Kepler: sólo que la persona lo hizo en la Suite. Lo escrito se ve en las
 *     bandejas de GP.12, que el script también cuenta.
 *   · «cargar» de la Suite contra EMBARCADO de Kepler: cargar la unidad no es la salida por embarque (D26).
 *   · una tabla que no existe en la base sale como «no existe», nunca como cero.
 *
 * Privacidad: imprime conteos por sucursal. Ningún nombre, cliente ni importe.
 *
 * Uso:
 *   node database/scripts/medir-tls-r0.js --self
 *   DEV_RO_URL=<cuenta de sólo lectura> node database/scripts/medir-tls-r0.js [--dias=30]
 */
const assert = require('assert');

const TENANT = '00000000-0000-0000-0000-00000000d01c';
/** El `system_identifier` de pg-prod en `md` (no el de Railway, que tiene el mismo nombre de base). */
const SID_PROD = '7688376744939610156';
const PASOS = ['alta', 'autorizar', 'surtir', 'checar', 'cargar'];

/** «x de y (z %)»; sin pedidos no hay porcentaje (no es 0 %). */
function proporcion(suite, kepler) {
  if (suite === null) return 'no existe';
  if (!kepler) return `${suite} de 0 (sin pedidos)`;
  return `${suite} de ${kepler} (${((100 * suite) / kepler).toFixed(1)} %)`;
}

/** Junta las filas por sucursal en la tabla que se imprime. `null` en suite = la tabla no existe. */
function armarTabla(filas, existe) {
  return filas.map((f) => {
    const r = { sucursal: f.sucursal, pedidos: Number(f.pedidos) };
    for (const p of PASOS) r[p] = proporcion(existe[p] ? Number(f[`suite_${p}`]) : null, Number(f[`kepler_${p}`]));
    return r;
  });
}

function self() {
  assert.strictEqual(proporcion(3, 4), '3 de 4 (75.0 %)');
  assert.strictEqual(proporcion(0, 0), '0 de 0 (sin pedidos)');
  assert.strictEqual(proporcion(null, 9), 'no existe');
  assert.strictEqual(proporcion(0, 5), '0 de 5 (0.0 %)');
  const f = { sucursal: '01', pedidos: '10' };
  for (const p of PASOS) { f[`suite_${p}`] = '2'; f[`kepler_${p}`] = '8'; }
  const t = armarTabla([f], { alta: true, autorizar: true, surtir: false, checar: true, cargar: true });
  assert.strictEqual(t[0].surtir, 'no existe');
  assert.strictEqual(t[0].alta, '2 de 8 (25.0 %)');
  assert.strictEqual(t[0].pedidos, 10);
  console.log('self: 7 controles en verde');
}

const ALCANZA = {
  alta: `true`,
  autorizar: `(k.est IN ('AUTORIZADO','SURTIDO','CHECADO','EMBARCADO') OR k.c43 IN ('A','F'))`,
  surtir: `(k.est IN ('SURTIDO','CHECADO','EMBARCADO') OR k.c43 IN ('A','F'))`,
  checar: `(k.est IN ('CHECADO','EMBARCADO') OR k.c43 IN ('A','F'))`,
  cargar: `(k.est = 'EMBARCADO' OR k.c43 IN ('A','F'))`,
};
const HIZO_SUITE = {
  alta: ['commercial.quotes', `EXISTS (SELECT 1 FROM commercial.quotes q WHERE q.tenant_id = '${TENANT}'
            AND btrim(q.kepler_sucursal) = k.suc AND btrim(q.kepler_folio) = k.folio)`],
  autorizar: ['finance.order_authorizations', `EXISTS (SELECT 1 FROM finance.order_authorizations a WHERE a.tenant_id = '${TENANT}'
            AND a.accion = 'autorizar' AND a.sucursal = k.suc AND a.serie::text = k.serie AND btrim(a.folio) = k.folio)`],
  surtir: ['commercial.wave_orders', `EXISTS (SELECT 1 FROM commercial.wave_orders w WHERE w.tenant_id = '${TENANT}'
            AND w.stage <> 'en_ola' AND w.kepler_sucursal = k.suc AND w.kepler_serie::text = k.serie AND btrim(w.kepler_folio) = k.folio)`],
  checar: ['commercial.order_checks', `EXISTS (SELECT 1 FROM commercial.order_checks c WHERE c.tenant_id = '${TENANT}'
            AND c.status = 'checado' AND c.kepler_sucursal = k.suc AND c.kepler_serie::text = k.serie AND btrim(c.kepler_folio) = k.folio)`],
  cargar: ['commercial.vehicle_load_orders', `EXISTS (SELECT 1 FROM commercial.vehicle_load_orders lo
            JOIN commercial.order_checks c ON c.id = lo.check_id
           WHERE lo.tenant_id = '${TENANT}' AND lo.loaded_at IS NOT NULL AND lo.removed_at IS NULL
             AND c.kepler_sucursal = k.suc AND c.kepler_serie::text = k.serie AND btrim(c.kepler_folio) = k.folio)`],
};

async function existe(c, tabla) {
  return (await c.query('SELECT to_regclass($1) IS NOT NULL AS ok', [tabla])).rows[0].ok === true;
}

async function main() {
  if (process.argv.includes('--self')) return self();
  const m = process.argv.find((a) => a.startsWith('--dias='));
  const dias = m ? Number(m.split('=')[1]) : 30;
  if (!(Number.isInteger(dias) && dias > 0 && dias <= 365)) throw new Error('--dias tiene que ser un entero entre 1 y 365');
  const url = process.env.DEV_RO_URL;
  if (!url) { console.error('Falta DEV_RO_URL (la cuenta de sólo lectura de producción).'); process.exitCode = 2; return; }

  const { Client } = require('pg');
  const c = new Client({ connectionString: url, options: '-c default_transaction_read_only=on -c statement_timeout=120000' });
  await c.connect();
  try {
    const { rows: [q] } = await c.query(`SELECT current_setting('default_transaction_read_only') ro, inet_server_addr()::text host,
      (SELECT system_identifier::text FROM pg_control_system()) sid`);
    if (q.ro !== 'on') throw new Error('La conexión no quedó en sólo lectura: no sigo.');
    if (q.sid !== SID_PROD) throw new Error(`system_identifier ${q.sid} no es el de producción (${SID_PROD}): no sigo.`);
    console.log(`Servidor ${q.host} · system_identifier ${q.sid} (prod) · sólo lectura · últimos ${dias} días\n`);
    await c.query(`SELECT set_config('app.tenant_id', $1, false)`, [TENANT]);

    const hay = {};
    for (const p of PASOS) hay[p] = await existe(c, HIZO_SUITE[p][0]);
    const cols = PASOS.flatMap((p) => [
      `count(*) FILTER (WHERE ${ALCANZA[p]}) AS kepler_${p}`,
      hay[p] ? `count(*) FILTER (WHERE ${ALCANZA[p]} AND ${HIZO_SUITE[p][1]}) AS suite_${p}` : `NULL AS suite_${p}`,
    ]);
    const { rows } = await c.query(`
      WITH k AS (
        SELECT h.sucursal AS suc, btrim(h.c5::text) AS serie, btrim(h.c6::text) AS folio,
               upper(btrim(h.c11::text)) AS est, btrim(h.c43::text) AS c43
          FROM kepler_ods.kdm1 h
         WHERE h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 40 AND upper(btrim(h.c27::text)) = 'TELEMARK'
           AND h.c9 >= current_date - $1::int AND coalesce(btrim(h.c43::text), '') <> 'C')
      SELECT k.suc AS sucursal, count(*) AS pedidos, ${cols.join(',\n             ')}
        FROM k GROUP BY k.suc ORDER BY k.suc`, [dias]);
    console.log('1 · Pedidos de Telemarketing: paso hecho en la Suite ÷ pedidos que llegaron a ese paso en Kepler');
    console.table(armarTabla(rows, hay));

    console.log('2 · Interruptores de escritura en Kepler (commercial.kepler_push_switch)');
    if (await existe(c, 'commercial.kepler_push_switch')) {
      const { rows: sw } = await c.query(`SELECT sucursal, tipo, encendida, tope_dia FROM commercial.kepler_push_switch
        WHERE tenant_id = $1 ORDER BY tipo, sucursal`, [TENANT]);
      console.table(sw.length ? sw : [{ nota: 'sin filas: todo apagado' }]);
    } else console.log('   no existe');

    console.log('3 · Bandejas de estatus de GP.12 (lo que la Suite intentó escribir en Kepler)');
    for (const t of ['commercial.order_pick_kepler_writes', 'commercial.order_check_kepler_writes', 'commercial.order_ship_kepler_writes']) {
      if (!(await existe(c, t))) { console.log(`   ${t}: no existe`); continue; }
      const { rows: b } = await c.query(`SELECT branch, status, count(*)::int n FROM ${t} WHERE tenant_id = $1 GROUP BY 1, 2 ORDER BY 1, 2`, [TENANT]);
      console.log(`   ${t}: ${b.length ? b.map((r) => `${r.branch} ${r.status} ${r.n}`).join(' · ') : 'sin filas'}`);
    }

    console.log('\n4 · Catálogo de choferes en el ODS (kepler_ods.kdm_chofer)');
    if (await existe(c, 'kepler_ods.kdm_chofer')) {
      const { rows: ch } = await c.query('SELECT sucursal, count(*)::int choferes FROM kepler_ods.kdm_chofer GROUP BY 1 ORDER BY 1');
      console.table(ch.length ? ch : [{ nota: 'sin filas' }]);
    } else console.log('   no existe en el ODS');
  } finally {
    await c.end().catch(() => undefined);
  }
}

module.exports = { proporcion, armarTabla };
if (require.main === module) main().catch((e) => { console.error(e.message.replace(/postgres(ql)?:\/\/\S+/g, '(url)')); process.exitCode = 1; });
