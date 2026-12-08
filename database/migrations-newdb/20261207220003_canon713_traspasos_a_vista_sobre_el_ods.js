'use strict';
/**
 * `[CANON.7.13]` — `analytics.transfers_monthly` deja de ser una COPIA que llenaba un importer y pasa a ser una
 * VISTA sobre `kepler_ods.kdm1`/`kdm2`/`kdud` (regla principal: cero importers, todo del ODS por vista).
 *
 * La copia la llenaba `import-transfers-monthly.js` cada noche, sólo el año en curso, y contaba dos veces lo que
 * una base trae de un almacén ajeno. La vista está al día con el último empuje de Kepler, no con la corrida de las 03:00.
 *
 * ⛔ PISO: 2026-01-01. Antes de esa fecha el ODS trae estos documentos SUELTOS (medido: 2025 suma $25 M en 43
 * documentos de la 00 y 102 de la 02, contra ~$800 M al año en 2026; las bases 04, 05 y 07 empiezan entre febrero y
 * abril de 2026). Publicar 2025 diría un año que no es. La copia tampoco lo tenía.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-07) ────────────────────────────────────────
 *  · tabla: 1,164 filas, sólo 2026. Vista: 1,139 filas en 2026 (ene–dic), las mismas llaves menos los duplicados.
 *  · ene–nov 2026, tabla contra vista: **1,115 renglones iguales al centavo**, y las diferencias son DOS, ambas de la
 *    copia y no de la vista:
 *      - 25 renglones `salida_cedis` de la 01 en may-2026 ($1,641,253.78, 25 documentos): son documentos con almacén
 *        `00-…` que la base de la 01 también trae. Están, completos, en la base de la 00: la copia los contaba dos veces.
 *      - 03 `consolidacion` ene-2026: la copia 28 docs / $4,261,897.99, la vista 23 / $3,874,010.92. Los 5 documentos
 *        de más son el almacén 02 que la base de la 03 trae CLONADO del 2025-01-01 al 2026-01-07 (el mismo defecto
 *        que `[CANON.2.1.6]` le quitó a `sales_daily`). Están en la base de la 02.
 *    Por eso la vista excluye todo documento cuyo almacén (`c1`, antes del guion) no es de la sucursal de la base.
 *  · Las unidades (`kdm2.c9`) son `double precision`: la suma de cada documento se redondea a 4 decimales en
 *    `numeric`, para que no salga 89547.5699999999. Convertir cada renglón a `numeric` antes de sumar (2.7 M por
 *    año) subía la pantalla de 2.5 s a 4.2 s.
 *  · El destino de la salida CEDIS se resuelve contra `kdud` por su llave primaria (sucursal, c2): uno o ninguno.
 *  · Costo: la consulta de la pantalla (un año, todas las sucursales) **2.5–3.1 s** con todo en caché; la vista
 *    entera ~5 s. Ya no se mide su edad con `max(updated_at)` (costaría calcularla entera y el tope de `tableAt` es
 *    2 s): el servicio lee `kepler_ods._sync_status` de kdm1 y kdm2.
 *  · No depende de ella ninguna vista, función ni matvista; ninguna llave foránea apunta a ella. Respaldo de la
 *    tabla antes de borrarla: `md:~/respaldos/canon713/traspasos_y_4_muertas_antes_de_borrar_20261207_215451.dump`.
 *
 * Guardas (no cambia nada si alguna falla): la vista no repite llaves; a la vista no le faltan más de
 * max(25 + 10, 1 %) de los renglones de la copia en los meses que la copia cubre (hoy le faltan 25, los duplicados).
 *
 * Idempotente: si ya es vista, la reemplaza.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = `'00000000-0000-0000-0000-00000000d01c'::uuid`;
const NOMBRE = 'analytics.transfers_monthly';

const CUERPO = `
SELECT md5(g.sucursal || '|' || g.kind || '|' || g.dest_label || '|' || g.mes::text)::uuid AS id,
       ${TENANT} AS tenant_id,
       w.id AS warehouse_id,
       g.kind,
       g.dest_label,
       g.mes AS month,
       g.units,
       g.value,
       g.docs,
       (SELECT s.last_push_at FROM kepler_ods._sync_status s WHERE s.table_name = 'kdm1') AS updated_at
  FROM (
    SELECT h.sucursal,
           CASE
             WHEN h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 13 THEN 'salida_cedis'
             WHEN h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 6  THEN 'consolidacion'
             WHEN h.c2 = 'U' AND h.c3 = 'A' AND h.c4 = 50 THEN 'recepcion'
             WHEN h.c2 = 'N' AND h.c3 = 'D' THEN 'traspaso_salida'
             WHEN h.c2 = 'N' AND h.c3 = 'A' THEN 'traspaso_entrada'
           END AS kind,
           CASE WHEN h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 13
                THEN coalesce((SELECT k.c3 FROM kepler_ods.kdud k WHERE k.sucursal = h.sucursal AND k.c2 = h.c10), h.c10)
                ELSE '' END AS dest_label,
           date_trunc('month', h.c9)::date AS mes,
           count(DISTINCT h.c6)::int AS docs,
           sum(coalesce(h.c16, 0))::numeric AS value,
           coalesce(sum(u.units), 0)::numeric AS units
      FROM kepler_ods.kdm1 h
      LEFT JOIN LATERAL (
        SELECT round(sum(coalesce(d.c9, 0))::numeric, 4) AS units
          FROM kepler_ods.kdm2 d
         WHERE d.sucursal = h.sucursal AND d.c1 = h.c1 AND d.c2 = h.c2 AND d.c3 = h.c3
           AND d.c4 = h.c4 AND d.c5 = h.c5 AND d.c6 = h.c6
           AND d.c8 NOT IN ('00001', '00002') AND btrim(d.c8) <> ''
      ) u ON true
     WHERE ((h.c2 = 'U' AND h.c3 = 'D' AND h.c4 IN (13, 6))
         OR (h.c2 = 'U' AND h.c3 = 'A' AND h.c4 = 50)
         OR (h.c2 = 'N' AND h.c3 IN ('A', 'D') AND h.c4 IN (6, 25)))
       AND h.c9 >= '2026-01-01'
       AND NOT COALESCE(split_part(h.c1, '-', 1) <> h.sucursal, false)
     GROUP BY 1, 2, 3, 4
  ) g
  JOIN commercial.warehouses w ON w.tenant_id = ${TENANT} AND w.code = g.sucursal`;

const COMENTARIO = '[CANON.7.13] VISTA sobre kepler_ods (ya no es copia): movimientos que NO son venta por sucursal x tipo x destino x mes. '
  + 'salida_cedis U/D/13 (destino = nombre del cliente en kdud), consolidacion U/D/6, recepcion U/A/50, traspaso N/D y N/A 6/25. '
  + 'Desde 2026-01-01: antes el ODS trae estos documentos sueltos. Excluye los documentos de un almacen ajeno a la base (la 01 trae salidas del 00; la 03 trae clonado el 02 del 2025-01-01 al 2026-01-07). '
  + 'units = kdm2.c9 sin los renglones 00001/00002; value = kdm1.c16; docs = folios distintos. updated_at = ultimo empuje de kdm1 al ODS.';

const relkind = async (knex) => (await knex.raw(`SELECT relkind FROM pg_class WHERE oid = to_regclass(?)`, [NOMBRE])).rows[0]?.relkind || null;
const permisos = async (knex) => (await knex.raw(`
  SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END AS grantee, a.privilege_type AS priv
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
   WHERE c.oid = to_regclass(?) AND a.grantee <> c.relowner`, [NOMBRE])).rows;
const conceder = async (knex, lista) => { for (const p of lista) await knex.raw(`GRANT ${p.priv} ON ${NOMBRE} TO ${p.grantee}`); };
const dependientes = async (knex) => (await knex.raw(`
  SELECT r.ev_class::regclass::text AS nombre FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
   WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = to_regclass(?) AND r.ev_class <> d.refobjid`, [NOMBRE])).rows;

exports.up = async function up(knex) {
  const hay = (await knex.raw(`SELECT to_regclass('kepler_ods.kdm1') IS NOT NULL AND to_regclass('kepler_ods.kdm2') IS NOT NULL
      AND to_regclass('kepler_ods.kdud') IS NOT NULL AND to_regclass('kepler_ods._sync_status') IS NOT NULL AS ok`)).rows[0].ok;
  if (!hay) {
    console.log(`  · [CANON.7.13] sin kepler_ods en esta base: ${NOMBRE} sigue como está`);
    return;
  }
  await knex.raw(`SET LOCAL lock_timeout = '10s'`);
  await knex.raw(`SET LOCAL statement_timeout = '300s'`);

  const deps = await dependientes(knex);
  if (deps.length) {
    throw new Error(`[CANON.7.13] de ${NOMBRE} dependen ${deps.map((d) => d.nombre).join(', ')}: esta migración no sabe recrearlas. No se cambia nada.`);
  }

  const k = await relkind(knex);
  const [v] = (await knex.raw(`WITH v AS (${CUERPO})
    SELECT count(*) AS filas, count(DISTINCT (warehouse_id, kind, dest_label, month)) AS llaves,
           round(sum(value), 2) AS valor, min(month) AS desde, max(month) AS hasta FROM v`)).rows;
  if (Number(v.filas) !== Number(v.llaves)) {
    throw new Error(`[CANON.7.13] la vista repite llaves (${v.filas} filas, ${v.llaves} llaves distintas): no se cambia nada.`);
  }

  const lista = await permisos(knex);
  if (k === 'v') {
    await knex.raw(`CREATE OR REPLACE VIEW ${NOMBRE} AS ${CUERPO}`);
    console.log(`  · [CANON.7.13] ${NOMBRE} ya era vista; se reemplazó (${v.filas} filas, ${v.desde} a ${v.hasta})`);
  } else if (k === 'r') {
    // La copia contra la vista, en los meses que la copia cubre.
    const [a] = (await knex.raw(`WITH v AS (${CUERPO}),
        t AS (SELECT * FROM ${NOMBRE}),
        rango AS (SELECT min(month) AS d, max(month) AS h FROM t),
        vr AS (SELECT v.* FROM v, rango WHERE v.month BETWEEN rango.d AND rango.h)
      SELECT (SELECT count(*) FROM t) AS filas, (SELECT round(sum(value), 2) FROM t) AS valor,
             count(*) FILTER (WHERE vr.id IS NULL) AS solo_tabla,
             count(*) FILTER (WHERE t.id IS NULL) AS solo_vista,
             count(*) FILTER (WHERE t.id IS NOT NULL AND vr.id IS NOT NULL
                               AND (round(t.value, 2) <> round(vr.value, 2) OR t.docs <> vr.docs)) AS distintas
        FROM t FULL JOIN vr ON vr.warehouse_id = t.warehouse_id AND vr.kind = t.kind
                           AND vr.dest_label = t.dest_label AND vr.month = t.month`)).rows;
    const tope = Math.max(35, Math.ceil(Number(a.filas) * 0.01));
    if (Number(a.solo_tabla) > tope) {
      throw new Error(`[CANON.7.13] a la vista le faltan ${a.solo_tabla} de ${a.filas} renglones de la copia (tope ${tope}):`
        + ' ¿el ODS está vacío o en plena carga completa? No se cambia nada.');
    }
    await knex.raw(`DROP TABLE ${NOMBRE}`);
    await knex.raw(`CREATE VIEW ${NOMBRE} AS ${CUERPO}`);
    console.log(`  ✓ [CANON.7.13] ${NOMBRE}: tabla ${a.filas} filas ($${a.valor}) → vista ${v.filas} filas ($${v.valor}, ${v.desde} a ${v.hasta})`
      + ` · en los meses de la copia: ${a.solo_tabla} sólo en la copia, ${a.solo_vista} sólo en la vista, ${a.distintas} con otro valor o docs`);
  } else if (k === null) {
    await knex.raw(`CREATE VIEW ${NOMBRE} AS ${CUERPO}`);
    await knex.raw(`GRANT SELECT ON ${NOMBRE} TO app_runtime`);
    console.log(`  ✓ [CANON.7.13] ${NOMBRE} no existía: creada como vista (${v.filas} filas)`);
  } else {
    throw new Error(`[CANON.7.13] ${NOMBRE} no es tabla ni vista (relkind=${k}): no se cambia nada.`);
  }
  await conceder(knex, lista);
  await knex.raw(`COMMENT ON VIEW ${NOMBRE} IS '${COMENTARIO.replace(/'/g, "''")}'`);
  await knex.raw(`SELECT 1 FROM ${NOMBRE} WHERE month >= date_trunc('month', now())::date LIMIT 1`); // que conteste, no sólo que exista
};

/**
 * Devuelve la copia a TABLA con lo que el ODS tiene hoy (no hay importer que la vuelva a llenar: se retiró con este
 * cambio), con su llave, su índice único, sus defaults y sus permisos.
 */
exports.down = async function down(knex) {
  if ((await relkind(knex)) !== 'v') return;
  await knex.raw(`SET LOCAL lock_timeout = '10s'`);
  await knex.raw(`SET LOCAL statement_timeout = '300s'`);
  const lista = await permisos(knex);
  await knex.raw(`CREATE TABLE analytics.transfers_monthly__canon713 AS SELECT * FROM ${NOMBRE}`);
  await knex.raw(`DROP VIEW ${NOMBRE}`);
  await knex.raw(`ALTER TABLE analytics.transfers_monthly__canon713 RENAME TO transfers_monthly`);
  await knex.raw(`ALTER TABLE ${NOMBRE} ADD CONSTRAINT transfers_monthly_pkey PRIMARY KEY (id)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS uq_transfers_monthly ON ${NOMBRE} (tenant_id, warehouse_id, kind, dest_label, month)`);
  for (const [col, def] of [['id', 'gen_random_uuid()'], ['dest_label', `''`], ['units', '0'], ['value', '0'], ['docs', '0'], ['updated_at', 'now()']]) {
    await knex.raw(`ALTER TABLE ${NOMBRE} ALTER COLUMN ${col} SET DEFAULT ${def}`);
  }
  for (const col of ['id', 'tenant_id', 'warehouse_id', 'kind', 'dest_label', 'month', 'units', 'value', 'docs', 'updated_at']) {
    await knex.raw(`ALTER TABLE ${NOMBRE} ALTER COLUMN ${col} SET NOT NULL`);
  }
  await conceder(knex, lista);
};
