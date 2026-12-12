/* eslint-disable no-console */
/**
 * `[AUD-DAT.43]` R1 — La venta de camionetas (push) lleva el costo estándar DEL DÍA en que se vendió
 * (`20261211012154`).
 *
 * Siembra, en una transacción que se revierte, renglones de push en fechas de 2099 (ninguna venta
 * real cae ahí) y la historia de costo de la sucursal emisora de la ruta, y afirma:
 *
 *   1. El costo del día = Σ cantidad × costo vigente ESE día, por sku Y unidad:
 *        · pieza y caja del mismo SKU, cada una con su costo (unido sólo por sku daría otro número);
 *        · el día en que el costo cambia ya usa el nuevo (tramo [valid_from, siguiente));
 *        · un SKU sin historia deja el día `estandar_del_dia_incompleto` con el costo parcial, nunca 0;
 *        · un día anterior a la historia da costo NULL y `sin_dato_en_la_fuente`, nunca 0;
 *        · una ruta sin sucursal emisora (sin identidad) da costo NULL.
 *   2. Con el rol de la app (`app_runtime`) y su tenant, el mismo costo; con otro tenant, la
 *      historia no se ve (RLS forzado): la prueba no pasa sólo por correr como superusuario.
 *   3. La prueba distingue: con la vista anterior (`VISTA_DIARIA_ANTES`) el mismo día sale sin costo.
 *   4. ⭐ Las comisiones no cambian: `v_rd_commission_sales` da exactamente las mismas filas con la
 *      vista nueva y con la anterior (sólo suma el costo de wincaja y el vecinal).
 *   5. El margen de rutas de «Mi trabajo» (`me-zona.ts`, su regla y sus sumas tomadas del archivo):
 *      sólo días con costo completo, sobre el subtotal sin impuestos, y la cobertura con la venta
 *      con impuestos de esos mismos días.
 *
 * La ruta: si la identidad de rutas ya tiene una de este tenant, se usa (sus fechas reales no se
 * tocan). Si la identidad está vacía (la base del CI), se siembra un camión con su almacén madre y
 * su embarque y se refresca la identidad dentro de la transacción.
 *
 * Sin la migración en el destino, o sin con qué sembrar la ruta: NO MEDIDO (exit 2), no verde.
 *
 *   DATABASE_URL_NEW=… node database/tests/test-newdb-auddat41-push-costo-del-dia.js
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const URL = process.env.DATABASE_URL_NEW || process.env.DST_URL
  || (() => { throw new Error('falta la URL de la DB destino: exporta DATABASE_URL_NEW'); })();
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-auddat41-push-costo-del-dia', { url: URL });
const { noMedido, correr } = require('./_lib/no-medido');

const MIG = require(path.join(__dirname, '..', 'migrations-newdb', '20261211012154_auddat41_push_costo_estandar_del_dia.js'));

let ok = 0; let fail = 0; let nm = 0;
const check = (label, cond, detail = '') => {
  if (cond) { ok++; console.log(`  ✔ ${label}`); }
  else { fail++; console.log(`  ✖ ${label}${detail ? ` — ${detail}` : ''}`); }
};
const nota = (label, motivo) => { nm++; console.log(`  ⓘ NO MEDIDO · ${label} — ${motivo}`); };

// Los datos sembrados. Fechas de 2099: ninguna venta ni costo real cae ahí.
const SKU_A = 'ZZAUD41A';      // con historia: pieza 10 → 12 desde el 15-mar; caja 200
const SKU_B = 'ZZAUD41B';      // sin historia
const RUTA_SIN_IDENTIDAD = '9942';
const D_ANTES = '2099-02-01';  // antes de la historia
const D1 = '2099-03-10';       // pieza a 10, caja a 200
const D_CAMBIO = '2099-03-15'; // el día del cambio: pieza a 12
const D_PARCIAL = '2099-03-20';// A con costo + B sin historia

/** Corre `fn` en un SAVEPOINT; si falla, vuelve al savepoint y devuelve el error (o null). */
async function enSavepoint(db, fn) {
  await db.query('SAVEPOINT p');
  try { await fn(); await db.query('RELEASE SAVEPOINT p'); return null; }
  catch (e) { await db.query('ROLLBACK TO SAVEPOINT p'); return e; }
}

/** La ruta de prueba: una existente de la identidad, o una sembrada si la identidad está vacía. */
async function laRuta(db, tenantId) {
  const { rows: [pob] } = await db.query(`SELECT ispopulated FROM pg_matviews
     WHERE schemaname = 'analytics' AND matviewname = 'mv_rd_route_identity'`);
  if (!pob) return { motivo: 'el destino no tiene analytics.mv_rd_route_identity' };
  if (pob.ispopulated) {
    const { rows: [r] } = await db.query(`SELECT route_no, suc_emisor FROM analytics.mv_rd_route_identity
       WHERE tenant_id = $1 AND suc_emisor IS NOT NULL ORDER BY route_no LIMIT 1`, [tenantId]);
    if (r) return { ruta: r.route_no, suc: r.suc_emisor, sembrada: false };
    const { rows: [t] } = await db.query(`SELECT count(*)::int n FROM analytics.mv_rd_route_identity`);
    if (t.n > 0) return { motivo: 'la identidad tiene rutas de otro tenant y ninguna de éste; no se refresca una identidad con datos' };
  }
  // Identidad vacía (o sin poblar): un camión, su almacén madre y su embarque, y se refresca.
  const RUTA = '9941'; const SUC = 'Z4';
  const err = await enSavepoint(db, async () => {
    const { rows: [m] } = await db.query(`INSERT INTO commercial.warehouses (tenant_id, code, name, kepler_code)
       VALUES ($1, 'ZZAUD41-M', 'Almacén madre de prueba AUD-DAT.43', $2) RETURNING id`, [tenantId, SUC]);
    const { rows: [w] } = await db.query(`INSERT INTO commercial.warehouses (tenant_id, code, name, kind, source_warehouse_id)
       VALUES ($1, $2, 'Camión de prueba AUD-DAT.43', 'truck', $3) RETURNING id`, [tenantId, `RUTA-${RUTA}`, m.id]);
    await db.query(`INSERT INTO analytics.transfer_dest_map (tenant_id, dest_code, dest_label, warehouse_id)
       VALUES ($1, $2, 'prueba AUD-DAT.43', $3)`, [tenantId, `RUTA ${RUTA}`, w.id]);
    await db.query(`INSERT INTO kepler_ods.kdm1 (sucursal, c1, c2, c3, c4, c5, c6, c9, c10)
       VALUES ($1, '01', 'U', 'D', 41, 1, 'ZZAUD41', '2099-01-01', $2)`, [SUC, `RUTA ${RUTA}`]);
    await db.query('REFRESH MATERIALIZED VIEW analytics.mv_rd_route_identity');
  });
  if (err) return { motivo: `no se pudo sembrar la ruta: ${err.code || ''} ${err.message}` };
  const { rows: [r] } = await db.query(`SELECT route_no, suc_emisor FROM analytics.mv_rd_route_identity
     WHERE tenant_id = $1 AND route_no = $2`, [tenantId, RUTA]);
  if (!r || r.suc_emisor !== SUC) return { motivo: `la ruta sembrada no salió en la identidad (${JSON.stringify(r)})` };
  return { ruta: r.route_no, suc: r.suc_emisor, sembrada: true };
}

const fila = async (db, tenantId, ruta, dia) => (await db.query(`
  SELECT costo::text AS costo, costo_status, lineas FROM analytics.v_rd_route_daily
   WHERE tenant_id = $1 AND route_code = $2 AND business_date = $3::date AND source = 'push'`,
[tenantId, ruta, dia])).rows;

const comisiones = async (db, tenantId, rutas) => (await db.query(`
  SELECT * FROM analytics.v_rd_commission_sales
   WHERE tenant_id = $1 AND route_code = ANY($2::text[])
     AND business_date BETWEEN DATE '2099-01-01' AND DATE '2099-12-31'
   ORDER BY route_code, business_date`, [tenantId, rutas])).rows;

correr(async () => {
  const db = new Client({ connectionString: URL, statement_timeout: 120000 });
  await db.connect();
  console.log(`\n=== [AUD-DAT.43] push con el costo estándar del día · ${URL.replace(/:\/\/[^@]*@/, '://***@')} ===`);

  console.log('\n— 0. la migración');
  const { rows: [def] } = await db.query(`SELECT to_regclass('analytics.v_rd_route_daily') IS NOT NULL AS hay,
      CASE WHEN to_regclass('analytics.v_rd_route_daily') IS NOT NULL
           THEN pg_get_viewdef('analytics.v_rd_route_daily'::regclass) END AS d`);
  if (!def.hay || !String(def.d).includes('product_cost_history')) {
    await db.end();
    noMedido('el destino no tiene 20261211012154 (v_rd_route_daily no lee product_cost_history)');
  }
  check('v_rd_route_daily lee product_cost_history', true);
  const { rows: [opc] } = await db.query(`SELECT 'security_invoker=true' = ANY(reloptions) AS invoker
     FROM pg_class WHERE oid = 'analytics.v_rd_route_daily'::regclass`);
  check('la vista conserva security_invoker', opc.invoker === true);

  await db.query('BEGIN');
  try {
    await db.query(`SET LOCAL lock_timeout = '5s'`);
    const { rows: [ten] } = await db.query(`SELECT id FROM identity.tenants ORDER BY created_at LIMIT 1`);
    if (!ten) { nota('todo', 'el destino no tiene ningún tenant'); throw new Error('_salir'); }
    await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [ten.id]);

    console.log('\n— 1. la ruta');
    const r = await laRuta(db, ten.id);
    if (!r.ruta) { nota('el costo del día', r.motivo); throw new Error('_salir'); }
    console.log(`  · ruta ${r.ruta}, sucursal emisora ${r.suc} (${r.sembrada ? 'sembrada' : 'existente'})`);
    check(`la ruta sin identidad (${RUTA_SIN_IDENTIDAD}) de verdad no está en la identidad`,
      !(await db.query(`SELECT 1 FROM analytics.mv_rd_route_identity WHERE tenant_id = $1 AND route_no = $2`,
        [ten.id, RUTA_SIN_IDENTIDAD])).rowCount);

    // La historia: una fila sólo cuando el costo cambia.
    await db.query(`INSERT INTO analytics.product_cost_history (tenant_id, sucursal, sku, unidad, costo_sin_impuesto, valid_from)
       VALUES ($1, $2, $3, 'PZA', 10.00, '2099-03-01'), ($1, $2, $3, 'PZA', 12.00, $4::date),
              ($1, $2, $3, 'CJA', 200.00, '2099-03-01')`, [ten.id, r.suc, SKU_A, D_CAMBIO]);
    // El push. La llave es (tenant, ruta, día, folio, sku): pieza y caja del mismo SKU van en folios distintos.
    const linea = `INSERT INTO analytics.route_push_lines (tenant_id, route_no, business_date, folio, sku, producto, qty, importe, unidad)
       VALUES ($1, $2, $3::date, $4, $5, 'prueba AUD-DAT.43', $6, $7, $8)`;
    await db.query(linea, [ten.id, r.ruta, D_ANTES, 'ZZ41-0', SKU_A, 1, 15, 'PZA']);
    await db.query(linea, [ten.id, r.ruta, D1, 'ZZ41-1', SKU_A, 3, 45, 'pza']);   // la unidad llega en minúsculas
    await db.query(linea, [ten.id, r.ruta, D1, 'ZZ41-2', SKU_A, 2, 500, 'CJA']);
    await db.query(linea, [ten.id, r.ruta, D_CAMBIO, 'ZZ41-3', SKU_A, 4, 60, 'PZA']);
    await db.query(linea, [ten.id, r.ruta, D_PARCIAL, 'ZZ41-4', SKU_A, 1, 15, 'PZA']);
    await db.query(linea, [ten.id, r.ruta, D_PARCIAL, 'ZZ41-5', SKU_B, 5, 50, 'PZA']);
    await db.query(linea, [ten.id, RUTA_SIN_IDENTIDAD, D1, 'ZZ41-6', SKU_A, 1, 15, 'PZA']);

    console.log('\n— 2. el costo del día, por sku y unidad');
    const [d1] = await fila(db, ten.id, r.ruta, D1);
    check(`pieza y caja, cada una con su costo: 3×10 + 2×200 = 430.00 (dio ${d1?.costo})`, d1?.costo === '430.00',
      'unido sólo por sku daría 1050.00');
    check(`con todos los renglones costeados el día es estandar_del_dia (dio ${d1?.costo_status})`, d1?.costo_status === 'estandar_del_dia');
    const [dc] = await fila(db, ten.id, r.ruta, D_CAMBIO);
    check(`el día del cambio ya usa el costo nuevo: 4×12 = 48.00 (dio ${dc?.costo})`, dc?.costo === '48.00',
      '40.00 = el costo anterior; 88.00 = los dos tramos');
    const [dp] = await fila(db, ten.id, r.ruta, D_PARCIAL);
    check(`un SKU sin historia: costo parcial 12.00, nunca 0 (dio ${dp?.costo})`, dp?.costo === '12.00');
    check(`…y el día lo declara estandar_del_dia_incompleto (dio ${dp?.costo_status})`, dp?.costo_status === 'estandar_del_dia_incompleto');
    const [da] = await fila(db, ten.id, r.ruta, D_ANTES);
    check(`antes de la historia: costo NULL, no 0 (dio ${da?.costo})`, da && da.costo === null);
    check(`…y sin_dato_en_la_fuente (dio ${da?.costo_status})`, da?.costo_status === 'sin_dato_en_la_fuente');
    const [sn] = await fila(db, ten.id, RUTA_SIN_IDENTIDAD, D1);
    check(`ruta sin sucursal emisora: costo NULL (dio ${sn?.costo}, ${sn?.costo_status})`,
      sn && sn.costo === null && sn.costo_status === 'sin_dato_en_la_fuente');
    check(`el join no duplica renglones: el día de pieza y caja cuenta 2 líneas (dio ${d1?.lineas})`, d1?.lineas === 2);

    console.log('\n— 3. con el rol de la app');
    const rolErr = await enSavepoint(db, async () => {
      await db.query('SET LOCAL ROLE app_runtime');
      const [propio] = await fila(db, ten.id, r.ruta, D1);
      check(`app_runtime con su tenant ve el mismo costo, 430.00 (dio ${propio?.costo})`, propio?.costo === '430.00');
      await db.query(`SELECT set_config('app.tenant_id', '00000000-0000-0000-0000-0000000a0d41', true)`);
      const { rows: [h] } = await db.query(`SELECT count(*)::int n FROM analytics.product_cost_history WHERE sku = $1`, [SKU_A]);
      check(`con otro tenant la historia no se ve (RLS forzado): ${h.n} filas`, h.n === 0);
      await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [ten.id]);
      await db.query('RESET ROLE');
    });
    if (rolErr) {
      if (rolErr.code === '22023' || /role .* does not exist/i.test(rolErr.message)) nota('el rol de la app', 'el destino no tiene app_runtime');
      else check('app_runtime lee la vista', false, `${rolErr.code} ${rolErr.message}`);
      await db.query('RESET ROLE');
      await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [ten.id]);
    }

    console.log('\n— 4. el margen de rutas de «Mi trabajo», con la regla y las sumas de me-zona.ts');
    // El SQL se toma del archivo, no se reescribe aquí: lo que se prueba es lo que corre.
    const srcZ = fs.readFileSync(path.join(__dirname, '..', '..', 'libs', 'trade', 'src', 'lib', 'users', 'me-zona.ts'), 'utf8');
    const regla = (srcZ.match(/export const RUTA_COSTO_USABLE =\s*"([^"]+)";/) || [])[1];
    const sumas = {};
    for (const x of srcZ.matchAll(/sum\((\w+)\) filter \(where business_date between \? and \? and \$\{RUTA_COSTO_USABLE\}\) as (\w+)/g)) sumas[x[2]] = x[1];
    if (!regla || !sumas.costo || !sumas.venta_cc || !sumas.venta_cc_monto) {
      check('me-zona.ts trae RUTA_COSTO_USABLE y sus tres sumas', false, JSON.stringify({ regla: !!regla, sumas }));
    } else {
      // La tasa de Kepler de los dos SKU (IVA 16 %, sin IEPS): sin ella el subtotal del push es incompleto.
      // Con las dos, el día parcial tiene el subtotal COMPLETO y sólo el costo incompleto: lo que lo
      // aparta es la regla del costo, no la del subtotal.
      const tasaErr = await enSavepoint(db, () => db.query(`INSERT INTO kepler_ods.kdii (sucursal, c1, c2, c3, c18, c19)
         VALUES ('00', $1, 'prueba AUD-DAT.43', 'ZZ41', 16, 0), ('00', $2, 'prueba AUD-DAT.43', 'ZZ41', 16, 0)`, [SKU_A, SKU_B]));
      if (tasaErr) nota('el margen de Mi trabajo', `no se pudo sembrar la tasa: ${tasaErr.code} ${tasaErr.message}`);
      else {
        const { rows: [z] } = await db.query(`
          SELECT sum(${sumas.costo}) FILTER (WHERE ${regla})::text AS costo,
                 sum(${sumas.venta_cc}) FILTER (WHERE ${regla})::text AS venta_cc,
                 sum(${sumas.venta_cc_monto}) FILTER (WHERE ${regla})::text AS venta_cc_monto
            FROM analytics.v_rd_route_daily
           WHERE tenant_id = $1 AND route_code = $2 AND business_date BETWEEN $3::date AND $4::date`,
        [ten.id, r.ruta, D_ANTES, D_PARCIAL]);
        const { rows: [p] } = await db.query(`SELECT subtotal_origen, costo_status FROM analytics.v_rd_route_daily
           WHERE tenant_id = $1 AND route_code = $2 AND business_date = $3::date AND source = 'push'`, [ten.id, r.ruta, D_PARCIAL]);
        check(`el día parcial tiene el subtotal completo y el costo incompleto (dio ${p?.subtotal_origen}, ${p?.costo_status})`,
          p?.subtotal_origen === 'derivado_tasa_kepler' && p?.costo_status === 'estandar_del_dia_incompleto');
        check(`costo: sólo los días con costo completo, 430 + 48 = 478.00 (dio ${z.costo})`, z.costo === '478.00',
          '490.00 = sumando el día incompleto');
        check(`base del margen: el subtotal sin IVA de esos días, 469.83 + 51.72 = 521.55 (dio ${z.venta_cc})`,
          z.venta_cc === '521.55', '605.00 = la venta con impuestos');
        check(`cobertura: la venta con impuestos de esos mismos días, 545 + 60 = 605.00 (dio ${z.venta_cc_monto})`,
          z.venta_cc_monto === '605.00');
      }
    }

    console.log('\n— 5. la prueba distingue, y 6. las comisiones no cambian');
    const rutas = [r.ruta, RUTA_SIN_IDENTIDAD];
    const conNueva = await comisiones(db, ten.id, rutas);
    const swapErr = await enSavepoint(db, async () => {
      await db.query(MIG.VISTA_DIARIA_ANTES);
      const [antes] = await fila(db, ten.id, r.ruta, D1);
      check(`con la vista anterior el mismo día sale sin costo (dio ${antes?.costo}, ${antes?.costo_status})`,
        antes && antes.costo === null && antes.costo_status === 'sin_dato_en_la_fuente');
      const conAnterior = await comisiones(db, ten.id, rutas);
      if (!conNueva.length) {
        nota('las comisiones', 'v_rd_commission_sales no ve las fechas de prueba (la copia de 200 días las tapa)');
      } else {
        check(`v_rd_commission_sales: ${conNueva.length} filas de prueba, idénticas con la vista nueva y con la anterior`,
          JSON.stringify(conNueva) === JSON.stringify(conAnterior),
          `nueva ${JSON.stringify(conNueva)} · anterior ${JSON.stringify(conAnterior)}`);
        // `== null`: una base sin RD.103.2 no tiene la columna costo_vecinal.
        check('…y no traen costo del push (costo_wincaja y costo_vecinal vacíos)',
          conNueva.every((x) => x.costo_wincaja == null && x.costo_vecinal == null));
      }
    });
    if (swapErr) nota('la vista anterior y las comisiones', `no se pudo reemplazar la vista: ${swapErr.code} ${swapErr.message}`);
  } catch (e) {
    if (e.message !== '_salir') throw e;
  } finally {
    await db.query('ROLLBACK');
  }

  console.log(`\n  ${ok} ✔ · ${fail} ✖ · ${nm} ⓘ\n`);
  await db.end();
  // Un caso que se salta no cuenta como verde (ley 16): con algo sin medir, la suite es NO MEDIDO.
  process.exit(fail ? 1 : nm ? 2 : 0);
});
