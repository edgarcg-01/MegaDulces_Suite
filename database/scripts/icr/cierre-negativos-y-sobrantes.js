'use strict';

/**
 * [ICR.Z1] CIERRE: negativos que pasan a cero y sobrantes a revisar (etapas 5 y 7 del plan
 * FASE_ICR_PLAN_CUADRE_A_CERO.md).
 *
 *  (a) NEGATIVOS que el conteo no tocó. Con cuadre a cero lo no contado queda en 0, y un −5 que nadie
 *      encontró sube a 0: es una ENTRADA por |negativo| (documento Kepler N-A-30, entrada de
 *      inventario físico). Tres casos, separados porque no se calculan igual:
 *       a1 · con existencia negativa en analytics.v_inventory_count_book y SIN renglón en el folio:
 *            cantidad = el libro AL GENERAR este reporte (no hay foto del corte para ellos).
 *       a2 · en el folio, SIN captura, con foto (expected_qty) negativa: cantidad = |foto|, porque el
 *            ajuste se calcula contra la foto del corte (etapa 7). Se muestra también el libro de hoy.
 *       a3 · en el folio, SIN captura, foto = 0 y libro negativo: cantidad = |libro al generar|. ⛔ Es
 *            el caso NORMAL hoy: la siembra del folio (openCount) lee v_erp_stock_on_hand, que aplasta
 *            los negativos a 0, así que un negativo con ubicación entra con foto 0 falsa (medido el
 *            2026-12-01: 0 renglones con foto negativa en los folios 00012, 00016 y 00017).
 *       a4 · en el folio, SIN captura, foto > 0 y libro de hoy negativo: NO entran a la N-A-30 (manda
 *            la foto; están en la hoja de «pasan a cero»). Se listan para que nadie los sume dos veces.
 *       a5 · CAPTURADOS con foto 0 y libro negativo: el ajuste normal `conteo − foto` se queda corto
 *            por |libro|. SÍ entran a la N-A-30 por |libro| (decisión del PM, 2026-12-01: en el cuadre
 *            a cero la existencia final es lo contado).
 *      Los demás negativos capturados los ajusta el cálculo normal `conteo − foto`; aquí sólo se cuentan.
 *  (b) SOBRANTES: renglones del folio con foto ≤ 0 y contado > 0, para revisión (otra persona va y lo
 *      confirma). Un renglón contado en caja o paquete sin equivalencia se marca «no comparable»: su
 *      cantidad está en la unidad tecleada, no en piezas, y no se valúa.
 *
 * Valores: a COSTO, SIN IVA. Costo = COALESCE(inventory_count_items.unit_cost,
 * analytics.v_erp_unit_cost.costo_unitario), el resolvedor KE.3 del servicio; en Kepler es kdik.c16,
 * costo unitario NETO (sin impuestos) en el peldaño base, promedio móvil por sucursal (ERP_KEPLER.md
 * §2.1). Sin costo = «—», nunca 0, y no se suma: el total dice cuántos renglones quedaron fuera.
 * Cantidades en la unidad base de Kepler (la de kdil: piezas o la unidad de existencia del producto).
 *
 * SÓLO LECTURA contra PROD_DB_URL (transacción READ ONLY, statement_timeout, app.tenant_id fijado:
 * RLS forzado y vistas security_invoker). Imprime el system_identifier (prod viva =
 * 7688376744939610156); nunca la URL ni el host. NO escribe en Kepler ni en la Suite: el documento
 * N-A-30 lo captura una persona con esta lista.
 *
 * Uso:  node database/scripts/icr/cierre-negativos-y-sobrantes.js <FOLIO> [salida.md] [--vuelta=N]
 *       Contado = COALESCE(final_qty, count_3, count_2, count_1) («al momento»), o count_N con --vuelta.
 *
 * Límites, declarados:
 *  · a1 usa el libro VIVO (kdil), no la foto del corte: si se genera horas después del corte, las
 *    ventas posteriores ya movieron esos negativos. Generarlo con el folio cerrado y antes de reabrir,
 *    o tomar la cifra como indicio y recalcular contra la foto.
 *  · v_inventory_count_book deja fuera los pseudo-SKU (00001/00002/00022) y los SKU de kdil sin ficha
 *    en catalog.products (en Yurécuaro, 2 negativos al 2026-12-01): no aparecen aquí y hay que
 *    ajustarlos a mano en Kepler si se quieren en cero.
 *  · En un folio CÍCLICO (sólo algunos productos) casi todos los negativos de la tienda salen en a1:
 *    eso es correcto para un total, no para un cíclico. El reporte dice el tipo del folio.
 *  · El costo kdik.c16 vive en el peldaño base en el 95.83 % de los productos (VERDAD_ABSOLUTA): el
 *    veredicto de v_erp_unit_cost se publica al lado como segundo testigo, no como árbitro.
 */
const path = require('path');
const fs = require('fs');
const R = path.join(__dirname, '..', '..', '..');
require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
const pgTypes = require(path.join(R, 'node_modules/pg')).types;
pgTypes.setTypeParser(1082, (s) => s);
const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: process.env.PROD_DB_URL, pool: { min: 0, max: 1 } });

const SID_PROD = '7688376744939610156';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const args = process.argv.slice(2);
const flagVuelta = args.find((a) => a.startsWith('--vuelta='));
const pos = args.filter((a) => !a.startsWith('--'));
const FOLIO = pos[0];
const SALIDA = pos[1];
const VUELTA = flagVuelta ? Number(flagVuelta.split('=')[1]) : 0;
if (!FOLIO || ![0, 1, 2, 3].includes(VUELTA)) {
  console.error('Uso: node database/scripts/icr/cierre-negativos-y-sobrantes.js <FOLIO> [salida.md] [--vuelta=1|2|3]');
  process.exit(1);
}
const CONTADO = VUELTA ? `i.count_${VUELTA}` : 'COALESCE(i.final_qty, i.count_3, i.count_2, i.count_1)';

// COPIA TEXTUAL de SIN_EQUIVALENCIA (libs/commercial/src/lib/commercial-inventory/inventory-count.service.ts).
// Si allá cambia, cambiar aquí.
const SIN_EQUIVALENCIA = `(
  (i.count_1 IS NOT NULL AND i.count_1_unit IS NOT NULL AND i.count_1_factor IS NULL)
  OR (i.count_2 IS NOT NULL AND i.count_2_unit IS NOT NULL AND i.count_2_factor IS NULL)
  OR (i.count_3 IS NOT NULL AND i.count_3_unit IS NOT NULL AND i.count_3_factor IS NULL)
  OR EXISTS (
    SELECT 1
      FROM (SELECT DISTINCT ON (l.slot, l.aisle_id, l.applied_by) l.unit, l.unit_factor
              FROM commercial.inventory_count_scan_log l
             WHERE l.tenant_id = i.tenant_id AND l.count_id = i.count_id AND l.item_id = i.id
               AND l.quantity_native IS NOT NULL
             ORDER BY l.slot, l.aisle_id, l.applied_by, l.applied_at DESC, l.scan_uuid DESC) viva
     WHERE viva.unit IS NOT NULL AND viva.unit_factor IS NULL)
)`;

const SQL_FOLIO = `
  SELECT c.id, c.folio, c.type, c.status, c.current_pass, c.warehouse_id,
         to_char(c.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') AS abierto,
         w.kepler_code, coalesce(w.name, w.code) AS almacen
    FROM commercial.inventory_counts c
    LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id AND w.tenant_id = c.tenant_id
   WHERE c.folio = :folio`;

const BASE = `
  libro AS (SELECT b.product_id, b.qty_stock_units::float8 AS libro
              FROM analytics.v_inventory_count_book b WHERE b.warehouse_id = :wh),
  it AS (SELECT i.id, i.product_id, coalesce(p.sku, i.product_sku) AS sku, p.nombre, i.unit_label,
                i.expected_qty::float8 AS foto, (${CONTADO})::float8 AS contado, i.unit_cost,
                array_remove(ARRAY[i.counted_by_1, i.counted_by_2, i.counted_by_3], NULL) AS contadores,
                ${SIN_EQUIVALENCIA} AS no_comparable
           FROM commercial.inventory_count_items i
           LEFT JOIN catalog.products p ON p.id = i.product_id
          WHERE i.count_id = :cid),
  costo AS (SELECT uc.product_id, uc.costo_unitario::float8 AS costo, uc.costo_source, uc.veredicto
              FROM analytics.v_erp_unit_cost uc WHERE uc.warehouse_id = :wh)`;

const SQL_CONTROL = `
  WITH ${BASE}
  SELECT (SELECT count(*) FROM libro WHERE libro < 0)::int AS negativos_libro,
         (SELECT count(*) FROM libro l WHERE l.libro < 0 AND NOT EXISTS (SELECT 1 FROM it WHERE it.product_id = l.product_id))::int AS fuera_del_folio,
         (SELECT count(*) FROM libro l JOIN it ON it.product_id = l.product_id WHERE l.libro < 0 AND it.contado IS NULL)::int AS en_folio_sin_captura,
         (SELECT count(*) FROM libro l JOIN it ON it.product_id = l.product_id WHERE l.libro < 0 AND it.contado IS NOT NULL)::int AS en_folio_capturados,
         (SELECT count(*) FROM it WHERE foto < 0)::int AS foto_negativa,
         (SELECT count(*) FROM it WHERE foto < 0 AND contado IS NOT NULL)::int AS foto_negativa_capturada,
         (SELECT count(*) FROM it)::int AS renglones_folio`;

const SQL_A = `
  WITH ${BASE},
  a1 AS (SELECT 'a1'::text AS caso, l.product_id, p.sku, p.nombre, NULL::text AS unit_label,
                NULL::float8 AS foto, l.libro, -l.libro AS cantidad, NULL::numeric AS unit_cost
           FROM libro l JOIN catalog.products p ON p.id = l.product_id
          WHERE l.libro < 0 AND NOT EXISTS (SELECT 1 FROM it WHERE it.product_id = l.product_id)),
  a2 AS (SELECT 'a2'::text, it.product_id, it.sku, it.nombre, it.unit_label, it.foto, l.libro, -it.foto, it.unit_cost
           FROM it LEFT JOIN libro l ON l.product_id = it.product_id
          WHERE it.contado IS NULL AND it.foto < 0),
  a3 AS (SELECT 'a3'::text, it.product_id, it.sku, it.nombre, it.unit_label, it.foto, l.libro, -l.libro, it.unit_cost
           FROM it JOIN libro l ON l.product_id = it.product_id
          WHERE it.contado IS NULL AND it.foto = 0 AND l.libro < 0),
  a4 AS (SELECT 'a4'::text, it.product_id, it.sku, it.nombre, it.unit_label, it.foto, l.libro, NULL::float8, it.unit_cost
           FROM it JOIN libro l ON l.product_id = it.product_id
          WHERE it.contado IS NULL AND it.foto > 0 AND l.libro < 0),
  a5 AS (SELECT 'a5'::text, it.product_id, it.sku, it.nombre, it.unit_label, it.foto, l.libro, -l.libro, it.unit_cost
           FROM it JOIN libro l ON l.product_id = it.product_id
          WHERE it.contado IS NOT NULL AND it.foto = 0 AND l.libro < 0),
  x AS (SELECT * FROM a1 UNION ALL SELECT * FROM a2 UNION ALL SELECT * FROM a3 UNION ALL SELECT * FROM a4 UNION ALL SELECT * FROM a5)
  SELECT x.caso, x.sku, x.nombre, x.unit_label, x.foto, x.libro, x.cantidad,
         COALESCE(x.unit_cost::float8, c.costo) AS costo,
         CASE WHEN x.unit_cost IS NOT NULL THEN 'renglón del folio' ELSE c.costo_source END AS costo_fuente, c.veredicto,
         (x.cantidad * COALESCE(x.unit_cost::float8, c.costo)) AS valor
    FROM x LEFT JOIN costo c ON c.product_id = x.product_id
   ORDER BY x.caso, (x.cantidad * COALESCE(x.unit_cost::float8, c.costo)) DESC NULLS LAST, x.sku`;

const SQL_B = `
  WITH ${BASE}
  SELECT it.sku, it.nombre, it.unit_label, it.foto, it.contado, it.no_comparable,
         (it.contado - it.foto) AS diferencia,
         COALESCE(it.unit_cost::float8, c.costo) AS costo,
         CASE WHEN it.unit_cost IS NOT NULL THEN 'renglón del folio' ELSE c.costo_source END AS costo_fuente, c.veredicto,
         CASE WHEN it.no_comparable THEN NULL ELSE (it.contado - it.foto) * COALESCE(it.unit_cost::float8, c.costo) END AS valor,
         it.contadores,
         (SELECT string_agg(DISTINCT v.bin_code, ', ' ORDER BY v.bin_code) FROM commercial.v_product_bin_location v
           WHERE v.warehouse_id = :wh AND v.product_id = it.product_id) AS ubicaciones
    FROM it LEFT JOIN costo c ON c.product_id = it.product_id
   WHERE it.foto <= 0 AND it.contado > 0
   ORDER BY it.no_comparable, valor DESC NULLS LAST, it.sku`;

const md = (v) => (v == null ? '—' : String(v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' '));
const num = (v) => (v == null ? '—' : Number(v).toLocaleString('es-MX', { maximumFractionDigits: 3 }));
const pesos = (v) => (v == null ? '—' : `$${Number(v).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const suma = (xs) => {
  const con = xs.filter((x) => x.valor != null);
  return `${pesos(con.reduce((s, x) => s + Number(x.valor), 0))} sin IVA (${con.length} con costo; ${xs.length - con.length} sin costo, no sumados)`;
};

(async () => {
  const out = [];
  await knex.transaction(async (trx) => {
    await trx.raw('SET TRANSACTION READ ONLY');
    await trx.raw("SET LOCAL statement_timeout = '120s'");
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const { rows: sid } = await trx.raw('SELECT system_identifier::text AS s FROM pg_control_system()');
    const { rows: fs0 } = await trx.raw(SQL_FOLIO, { folio: FOLIO });
    const fo = fs0[0];
    if (!fo) throw new Error(`el folio ${FOLIO} no existe`);
    const p = { cid: fo.id, wh: fo.warehouse_id };

    out.push(`# Cierre · negativos que pasan a cero y sobrantes · ${fo.folio} · ${fo.almacen} (sucursal ${fo.kepler_code})`, '');
    out.push(`Generado ${new Date().toISOString().slice(0, 16)}Z · base \`${sid[0].s}\` ${sid[0].s === SID_PROD ? '(prod viva)' : '⛔ NO es prod viva'} · folio **${fo.type}**, ${fo.status}, vuelta actual ${fo.current_pass}, abierto ${fo.abierto} · contado = ${VUELTA ? `vuelta ${VUELTA}` : 'al momento'}.`, '');
    out.push('> ⛔ **Todos los valores son a COSTO y SIN IVA** (kdik.c16, costo neto de Kepler, vía `analytics.v_erp_unit_cost`). Sin costo = «—» y no se suma. Cantidades en la unidad base de Kepler.', '');
    if (fo.type !== 'full') out.push(`> ⚠️ El folio es **${fo.type}**, no total: los negativos «fuera del folio» (a1) no pasarían a cero en un conteo cíclico. Esta salida sirve de ensayo del cálculo.`, '');

    const { rows: [c] } = await trx.raw(SQL_CONTROL, p);
    out.push('## Control: los negativos del libro, repartidos', '');
    out.push('| Negativos en el libro (v_inventory_count_book) | fuera del folio | en el folio sin captura | en el folio capturados | renglones del folio con foto negativa | …de ellos capturados |', '|---:|---:|---:|---:|---:|---:|');
    out.push(`| ${c.negativos_libro} | ${c.fuera_del_folio} | ${c.en_folio_sin_captura} | ${c.en_folio_capturados} | ${c.foto_negativa} | ${c.foto_negativa_capturada} |`, '');
    const cuadra = c.fuera_del_folio + c.en_folio_sin_captura + c.en_folio_capturados === c.negativos_libro;
    out.push(cuadra ? '✅ fuera + sin captura + capturados = negativos del libro.' : '⛔ **El reparto no cuadra con el total**: no usar esta salida.', '');

    const { rows: a } = await trx.raw(SQL_A, p);
    const a1 = a.filter((x) => x.caso === 'a1');
    const a2 = a.filter((x) => x.caso === 'a2');
    const a3 = a.filter((x) => x.caso === 'a3');
    const a4 = a.filter((x) => x.caso === 'a4');
    const a5 = a.filter((x) => x.caso === 'a5');
    // a5 entra (decisión del PM, 2026-12-01): en el cuadre a cero la existencia final ES lo contado; el ajuste
    // del folio hace `conteo − 0` (foto aplastada) y le falta |libro| para llegar desde el negativo.
    const n30 = [...a1, ...a2, ...a3, ...a5];

    out.push('## (a) Negativos que pasan a cero → ENTRADA por |negativo| (documento Kepler N-A-30)', '');
    out.push(`- Renglones de la N-A-30: **${n30.length}** (a1 fuera del folio: ${a1.length} · a2 en el folio sin captura, foto negativa: ${a2.length} · a3 en el folio sin captura, foto aplastada a 0: ${a3.length} · a5 capturados, foto aplastada a 0: ${a5.length}).`);
    out.push(`- Unidades que entran: **${num(n30.reduce((s, x) => s + Number(x.cantidad), 0))}**.`);
    out.push(`- Valor de la entrada: **${suma(n30)}**.`);
    out.push(`- Aparte, NO entran a la N-A-30: a4 (foto > 0, sin captura, libro de hoy negativo): ${a4.length}.`);
    if (a5.length) out.push(`- a5 · **${a5.length}** capturados con foto 0 y libro negativo: el ajuste del folio hace \`conteo − 0\`; la N-A-30 les suma |libro| para que la existencia final sea lo contado. Ya van sumados arriba.`);
    out.push('');

    const tablaA = (xs, conFoto) => {
      out.push(`| # | SKU | Descripción | ${conFoto ? 'Foto del corte | ' : ''}Libro al generar | Entrada (cantidad) | Costo unitario sin IVA | Valor sin IVA | Fuente del costo | Veredicto del costo |`,
        `|---:|---|---|${conFoto ? '---:|' : ''}---:|---:|---:|---:|---|---|`);
      xs.forEach((x, k) => out.push(`| ${k + 1} | ${md(x.sku)} | ${md(x.nombre)} | ${conFoto ? `${num(x.foto)} | ` : ''}${num(x.libro)} | ${num(x.cantidad)} | ${pesos(x.costo)} | ${pesos(x.valor)} | ${md(x.costo_fuente)} | ${md(x.veredicto)} |`));
      out.push('');
    };
    out.push('### a1 · Negativos del libro que NO están en el folio (cantidad = libro al generar)', '');
    if (a1.length) tablaA(a1, false); else out.push('_Ninguno._', '');
    out.push('### a2 · En el folio, sin captura, con foto negativa (cantidad = |foto|)', '');
    if (a2.length) tablaA(a2, true); else out.push('_Ninguno._', '');
    out.push('### a3 · En el folio, sin captura, foto = 0 y libro negativo (cantidad = libro al generar)', '');
    out.push('> La siembra del folio lee `v_erp_stock_on_hand`, que aplasta los negativos a 0: un negativo con ubicación entra al folio con foto 0, falsa. Su existencia real es el libro.', '');
    if (a3.length) tablaA(a3, true); else out.push('_Ninguno._', '');
    out.push('### a4 · En el folio, sin captura, foto > 0 y libro de hoy negativo — NO van a la N-A-30', '');
    out.push('> Manda la foto: están en la hoja de «pasan a cero» y su ajuste es −foto (lo vendido después del corte ya movió el libro).', '');
    if (a4.length) {
      out.push('| # | SKU | Descripción | Foto del corte | Libro al generar |', '|---:|---|---|---:|---:|');
      a4.forEach((x, k) => out.push(`| ${k + 1} | ${md(x.sku)} | ${md(x.nombre)} | ${num(x.foto)} | ${num(x.libro)} |`));
      out.push('');
    } else out.push('_Ninguno._', '');
    if (a5.length) {
      out.push('### a5 · Capturados con foto 0 y libro negativo — van en la N-A-30 por |libro|', '');
      out.push('> El ajuste del folio (`conteo − foto`, con la foto aplastada a 0) no sube el negativo; esta entrada por |libro| lo completa y la existencia final queda igual a lo contado. Ya sumada arriba. ⚠️ Generar con la tienda todavía cerrada: el libro es el del corte sólo mientras no haya ventas.', '');
      tablaA(a5, true);
    }

    // (b) Sobrantes
    const { rows: b } = await trx.raw(SQL_B, p);
    const ids = [...new Set(b.flatMap((x) => x.contadores || []))];
    const nombres = new Map();
    if (ids.length) {
      const { rows: us } = await trx.raw(
        `SELECT id::text AS id, coalesce(nullif(btrim(nombre), ''), username) AS n FROM identity.users WHERE id = ANY(?::uuid[])`, [ids]);
      for (const u of us) nombres.set(u.id, u.n);
    }
    out.push('## (b) Sobrantes para revisión (foto ≤ 0 y contado > 0)', '');
    out.push('> Que los confirme una persona DISTINTA de quien los contó, en el anaquel. «No comparable» = se contó en caja o paquete sin equivalencia: la cantidad está en la unidad tecleada y no se valúa hasta fijarla.', '');
    out.push(`- Renglones: **${b.length}** (no comparables: ${b.filter((x) => x.no_comparable).length}) · valor de la diferencia: **${suma(b)}**.`, '');
    if (b.length) {
      out.push('| # | SKU | Descripción | Foto | Contado | Diferencia | Unidad | Costo unitario sin IVA | Valor sin IVA | Contó | Ubicaciones | Revisó | Confirmado ☐ |',
        '|---:|---|---|---:|---:|---:|---|---:|---:|---|---|---|---|');
      b.forEach((x, k) => out.push(`| ${k + 1} | ${md(x.sku)} | ${md(x.nombre)} | ${num(x.foto)} | ${num(x.contado)}${x.no_comparable ? ' ⚠️ no comparable' : ''} | ${x.no_comparable ? '—' : num(x.diferencia)} | ${md(x.unit_label)} | ${pesos(x.costo)} | ${pesos(x.valor)} | ${md((x.contadores || []).map((id) => nombres.get(id) || id.slice(0, 8)).join(', ') || null)} | ${md(x.ubicaciones || 'sin ubicación')} |  | ☐ |`));
      out.push('');
    }
  });
  await knex.destroy();

  out.push('---', '', '| Papel | Nombre | Firma | Fecha y hora |', '|---|---|---|---|', '| Elaboró |  |  |  |', '| Aprobó (no contó) |  |  |  |', '| Capturó en Kepler (N-A-30) |  |  |  |', '');
  const txt = out.join('\n');
  if (SALIDA) { fs.writeFileSync(SALIDA, txt, 'utf8'); console.log('escrito', SALIDA); } else console.log(txt);
})().catch(async (e) => { console.error('ERR', String(e.message).slice(-300)); await knex.destroy(); process.exit(1); });
