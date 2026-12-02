'use strict';

/**
 * [ICR.Z1.12] HOJA DE RECUENTO de «pasan a cero» (etapa 5 del plan FASE_ICR_PLAN_CUADRE_A_CERO.md).
 *
 * Lista los renglones del folio con teórico > 0 que siguen SIN CONTAR o contados en 0: con cuadre a
 * cero, si nadie los encuentra, su existencia se borra. Antes, OTRA persona los busca en todas sus
 * ubicaciones posibles.
 *
 * Orden (plan §5 y decisión ICR.UI.5 del §17): primero lo que SÍ se vendió desde el último conteo
 * (haberse vendido prueba que la mercancía existía: es lo más probablemente saltado), luego lo que no
 * se sabe, al final lo que no se vendió (lo más probablemente fantasma). Dentro de cada grupo, por
 * valor a costo de mayor a menor; sin costo, al final del grupo.
 *
 * Cada pieza sale de donde ya vive, con la MISMA regla que la compuerta
 * (libs/commercial/src/lib/commercial-inventory/compuerta/compuerta.sql.ts):
 *  · Contado = COALESCE(final_qty, count_3, count_2, count_1) del renglón («al momento»), o el
 *    count_N de la vuelta pedida con --vuelta=N.
 *  · Vendió desde el último conteo = kepler_ods.kdil.c7 (última venta) contra la fecha del último
 *    acta N-A-45 viva de la sucursal (kdm1), copia textual de la compuerta. Sin acta o sin renglón
 *    en kdil = «no se sabe».
 *  · Valor (SÓLO para ordenar; NO se imprime por renglón) = expected_qty × COALESCE(unit_cost,
 *    analytics.v_erp_unit_cost.costo_unitario), el resolvedor KE.3 del servicio.
 *  · Ubicaciones = commercial.v_product_bin_location del almacén del folio (todas, cualquier papel).
 *  · «No lo recuente» = quien lo capturó (counted_by_N y autores de sus capturas en el scan_log) y
 *    quien tuvo o cerró (holder, held_by, finished_by) los racks donde vive, en cualquier vuelta.
 *
 * ⛔ La hoja es CIEGA: no lleva teórico, ni valor por renglón, ni lo contado antes.
 *
 * SÓLO LECTURA contra PROD_DB_URL (transacción READ ONLY, statement_timeout, app.tenant_id fijado:
 * las tablas tienen RLS forzado). Imprime el system_identifier (prod viva = 7688376744939610156);
 * nunca la URL ni el host.
 *
 * Uso:  node database/scripts/icr/pasan-a-cero.js <FOLIO> [salida.md] [--vuelta=N]
 *       p. ej. node database/scripts/icr/pasan-a-cero.js INV-2026-00018 recuento.md
 *
 * Límites, declarados:
 *  · La hoja es una FOTO al generarse: si se sigue capturando, hay que volver a sacarla.
 *  · Un producto sin ubicación en el mapa sale «sin ubicación: buscar en toda la tienda». La bodega
 *    no tiene ubicaciones en el catálogo (0 con zona B al 2026-11-27): un producto de bodega sale así.
 *  · «Quién lo tuvo» va por rack (el grano de la cola de hoy), no por nivel.
 *  · El teórico es el del folio (expected_qty, la foto al abrir), no la existencia de hoy.
 *  · La Suite todavía no registra el recuento dirigido (compuerta: PIEZAS_QUE_FALTAN.recuentos): lo
 *    que se anote en esta hoja se captura aparte; esta hoja no escribe nada.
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
  console.error('Uso: node database/scripts/icr/pasan-a-cero.js <FOLIO> [salida.md] [--vuelta=1|2|3]');
  process.exit(1);
}
const CONTADO = VUELTA ? `i.count_${VUELTA}` : 'COALESCE(i.final_qty, i.count_3, i.count_2, i.count_1)';

const SQL_FOLIO = `
  SELECT c.id, c.folio, c.type, c.status, c.current_pass, c.warehouse_id, c.created_at,
         to_char(c.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') AS abierto,
         w.kepler_code, coalesce(w.name, w.code) AS almacen
    FROM commercial.inventory_counts c
    LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id AND w.tenant_id = c.tenant_id
   WHERE c.folio = :folio`;

const SQL_LISTA = `
  WITH it AS (
    SELECT i.id, i.tenant_id, i.product_id, coalesce(p.sku, i.product_sku) AS sku, p.nombre,
           ${CONTADO} AS contado, i.counted_by_1, i.counted_by_2, i.counted_by_3,
           (i.expected_qty * COALESCE(i.unit_cost, uc.costo_unitario))::float8 AS valor
      FROM commercial.inventory_count_items i
      LEFT JOIN catalog.products p ON p.id = i.product_id
      LEFT JOIN analytics.v_erp_unit_cost uc
        ON uc.tenant_id = i.tenant_id AND uc.product_id = i.product_id AND uc.warehouse_id = :wh
     WHERE i.count_id = :cid AND i.expected_qty > 0),
  lista AS (SELECT * FROM it WHERE contado IS NULL OR contado = 0),
  -- Vendió desde el último conteo: COPIA de compuerta.sql.ts (regla de [A3]).
  ult AS (
    SELECT max(m.c9::date) AS fecha
      FROM kepler_ods.kdm1 m
     WHERE m.sucursal = :suc AND m.c1 = m.sucursal
       AND m.c2 = 'N' AND m.c3 = 'A' AND m.c4 = 45 AND m.c43 = 'N'
       AND m.c9::date <= (CAST(:abierto AS timestamptz) AT TIME ZONE 'America/Mexico_City')::date),
  venta AS (
    SELECT li.id,
           CASE WHEN ult.fecha IS NULL OR count(l.c3) = 0 THEN NULL
                ELSE COALESCE(bool_or(l.c7::date >= ult.fecha), false) END AS vendio
      FROM lista li
      CROSS JOIN ult
      LEFT JOIN kepler_ods.kdil l ON l.sucursal = :suc AND l.c1 = l.sucursal AND btrim(l.c3) = li.sku
     GROUP BY li.id, ult.fecha),
  ubic AS (
    SELECT v.product_id, string_agg(DISTINCT v.bin_code, ', ' ORDER BY v.bin_code) AS ubicaciones
      FROM commercial.v_product_bin_location v
     WHERE v.warehouse_id = :wh AND v.product_id IN (SELECT product_id FROM lista)
     GROUP BY v.product_id),
  racks AS (
    SELECT r.id, rb.zona, rb.pasillo, rb.rack
      FROM commercial.v_warehouse_racks r
      JOIN commercial.warehouse_bins rb ON rb.id = r.id AND rb.tenant_id = r.tenant_id
     WHERE r.warehouse_id = :wh AND r.active),
  tuvieron AS (
    SELECT v.product_id, array_agg(DISTINCT x.u) AS quienes
      FROM commercial.v_product_bin_location v
      JOIN racks k ON k.zona IS NOT DISTINCT FROM v.zona AND k.pasillo IS NOT DISTINCT FROM v.pasillo AND k.rack = v.rack
      JOIN commercial.inventory_count_rack_state s ON s.count_id = :cid AND s.aisle_id = k.id
      CROSS JOIN LATERAL unnest(coalesce(s.held_by, '{}'::uuid[]) || ARRAY[s.holder_id, s.finished_by]) x(u)
     WHERE v.warehouse_id = :wh AND v.rack IS NOT NULL AND x.u IS NOT NULL
       AND v.product_id IN (SELECT product_id FROM lista)
     GROUP BY v.product_id),
  capturaron AS (
    SELECT l.item_id, array_agg(DISTINCT l.applied_by) AS quienes
      FROM commercial.inventory_count_scan_log l
     WHERE l.count_id = :cid AND l.item_id IN (SELECT id FROM lista) AND l.applied_by IS NOT NULL
     GROUP BY l.item_id)
  SELECT li.sku, li.nombre, li.contado::float8 AS contado, li.valor, ve.vendio, u.ubicaciones,
         array_remove(ARRAY[li.counted_by_1, li.counted_by_2, li.counted_by_3], NULL)
           || coalesce(ca.quienes, '{}'::uuid[]) || coalesce(t.quienes, '{}'::uuid[]) AS quienes
    FROM lista li
    LEFT JOIN venta ve ON ve.id = li.id
    LEFT JOIN ubic u ON u.product_id = li.product_id
    LEFT JOIN tuvieron t ON t.product_id = li.product_id
    LEFT JOIN capturaron ca ON ca.item_id = li.id
   ORDER BY CASE ve.vendio WHEN true THEN 1 WHEN false THEN 3 ELSE 2 END,
            li.valor DESC NULLS LAST, li.sku`;

const SQL_RESUMEN = `
  SELECT count(*)::int AS renglones,
         count(*) FILTER (WHERE i.expected_qty > 0)::int AS con_teorico,
         count(*) FILTER (WHERE i.expected_qty > 0 AND ${CONTADO} IS NULL)::int AS sin_contar,
         count(*) FILTER (WHERE i.expected_qty > 0 AND ${CONTADO} = 0)::int AS contados_en_cero
    FROM commercial.inventory_count_items i WHERE i.count_id = :cid`;

const md = (v) => (v == null ? '—' : String(v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' '));
const pesos = (n) => (n == null ? '—' : `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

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
    const p = { cid: fo.id, wh: fo.warehouse_id, suc: fo.kepler_code, abierto: fo.created_at.toISOString() };

    out.push(`# Hoja de recuento · «pasan a cero» · ${fo.folio} · ${fo.almacen} (sucursal ${fo.kepler_code})`, '');
    out.push(`Generada ${new Date().toISOString().slice(0, 16)}Z · base \`${sid[0].s}\` ${sid[0].s === SID_PROD ? '(prod viva)' : '⛔ NO es prod viva'} · folio ${fo.type}, ${fo.status}, vuelta actual ${fo.current_pass}, abierto ${fo.abierto} · contado = ${VUELTA ? `vuelta ${VUELTA}` : 'al momento (la cifra más reciente del renglón)'}.`, '');

    const { rows: rs } = await trx.raw(SQL_RESUMEN, { cid: fo.id });
    const r0 = rs[0];
    const { rows: lista } = await trx.raw(SQL_LISTA, p);

    // Nombres de las personas (una sola consulta).
    const ids = [...new Set(lista.flatMap((x) => x.quienes || []))];
    const nombres = new Map();
    if (ids.length) {
      const { rows: us } = await trx.raw(
        `SELECT id::text AS id, coalesce(nullif(btrim(nombre), ''), username) AS n FROM identity.users WHERE id = ANY(?::uuid[])`, [ids]);
      for (const u of us) nombres.set(u.id, u.n);
    }
    const quien = (arr) => {
      const n = [...new Set((arr || []).map((id) => nombres.get(id) || `usuario ${String(id).slice(0, 8)}`))];
      return n.length ? n.join(', ') : 'nadie lo capturó ni tuvo su anaquel';
    };

    const grupos = [
      [true, '1 · SÍ se vendió desde el último conteo — buscar primero (la mercancía existía)'],
      [null, '2 · No se sabe si se vendió'],
      [false, '3 · NO se vendió desde el último conteo — buscar al final (lo más probable es que no exista)'],
    ];
    const enGrupo = (g) => lista.filter((x) => (x.vendio ?? null) === g);

    out.push('## Resumen (para el capitán; NO se entrega a quien recuenta)', '');
    out.push(`- Renglones del folio: **${r0.renglones}**; con teórico > 0: **${r0.con_teorico}**.`);
    out.push(`- Pasan a cero si nadie los encuentra: **${lista.length}** (sin contar ${r0.sin_contar} · contados en 0 ${r0.contados_en_cero}).`);
    for (const [g, t] of grupos) {
      const xs = enGrupo(g);
      const conCosto = xs.filter((x) => x.valor != null);
      out.push(`- Grupo ${t.split(' — ')[0]}: **${xs.length}** renglones · valor a costo **sin IVA** ${pesos(conCosto.reduce((s, x) => s + x.valor, 0))} (${conCosto.length} con costo; ${xs.length - conCosto.length} sin costo, no sumados).`);
    }
    out.push(`- Sin ubicación en el mapa: **${lista.filter((x) => !x.ubicaciones).length}**.`, '');
    out.push('> Orden: grupo 1 → 2 → 3; dentro de cada grupo, por valor a costo de mayor a menor (sin costo al final). La hoja es ciega: no lleva teórico ni valor por renglón.', '');

    let n = 0;
    for (const [g, t] of grupos) {
      const xs = enGrupo(g);
      out.push(`## ${t}`, '');
      if (!xs.length) { out.push('_Ninguno._', ''); continue; }
      out.push('| # | SKU | Descripción | Dónde buscar | No lo recuente (lo contó o tuvo su anaquel) | Encontrado: cantidad | No está | Recontó |',
        '|---:|---|---|---|---|---|---|---|');
      for (const x of xs) {
        n += 1;
        out.push(`| ${n} | ${md(x.sku)} | ${md(x.nombre)} | ${md(x.ubicaciones || 'sin ubicación: buscar en toda la tienda')} | ${md(quien(x.quienes))} |  | ☐ |  |`);
      }
      out.push('');
    }
  });
  await knex.destroy();

  out.push('---', '', '| Papel | Nombre | Firma | Hora |', '|---|---|---|---|', '| Recontó |  |  |  |', '| Supervisor |  |  |  |', '');
  const txt = out.join('\n');
  if (SALIDA) { fs.writeFileSync(SALIDA, txt, 'utf8'); console.log('escrito', SALIDA); } else console.log(txt);
})().catch(async (e) => { console.error('ERR', String(e.message).slice(-300)); await knex.destroy(); process.exit(1); });
