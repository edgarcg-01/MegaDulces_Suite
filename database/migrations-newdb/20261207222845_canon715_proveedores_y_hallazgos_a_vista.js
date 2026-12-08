'use strict';
/**
 * `[CANON.7.15]` — `analytics.ap_provider` (auxiliar de proveedores, cuenta 201) y `analytics.expense_findings`
 * (hallazgos contables y solicitudes sin aplicar) dejan de ser COPIAS que llenaban dos importers cada noche y pasan
 * a ser VISTAS (regla principal: cero importers, todo del ODS por vista).
 *
 * ── De dónde sale cada una ──────────────────────────────────────────────────────────────────
 *  · `ap_provider` y los hallazgos `prov_203`, `anticipo_107` e `iva_bug` salen de `analytics.gl_poliza_lines` y
 *    `analytics.gl_polizas` (source = 'kepler'). Esas dos tablas NO son copia de un importer: las mantiene un
 *    disparador por sentencia sobre cada `kepler_ods.kdc2YYMM` (`analytics.kepler_poliza_rebuild`), así que están
 *    al día con el último empuje de Kepler. Leer `kdc2YYMM` directo costaba un UNION de 12 tablas por consulta.
 *  · `solicitud_sin_aplicar` sale de `kepler_ods.kdm1` (X-A-15-1 sin un gasto X-A-10-1 que la cite en `c39`), con
 *    el mismo filtro que usaba `import-expense-requests.js`.
 *  · Se retiran `import-ap-findings.js` e `import-expense-requests.js` del nocturno y del repo. El vínculo
 *    gasto→solicitud que el segundo decía mantener ya lo deriva la vista `expense_documents` desde el 2026-08-19
 *    (mig 20260819210000); el importer sólo escribía este hallazgo.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-07) ────────────────────────────────────────
 *  · La copia iba atrás del ODS: los hallazgos (borra e inserta, así que su `computed_at` sí es hora de escritura)
 *    se escribieron por última vez el 2026-12-06 03:27, en la misma transacción que `ap_provider` (cuyo
 *    `computed_at` no sirve de reloj: el UPSERT no lo mueve). Por eso la comparación justa es contra la lógica del
 *    importer corrida AHORA sobre los mismos `kdc2YYMM`: 1,246 de 1,247 proveedores iguales al centavo. Contra la
 *    copia difieren 58: facturas y pagos que la copia no tiene (el primero, DISTRIBUIDORA DE LA ROSA: $90.34 M en
 *    la copia, $92.28 M en el ODS).
 *  · El día y el signo, las dos objeciones de la primera medición: el día sale de `gl_polizas.fecha` (cero pólizas
 *    con más de una fecha en sus renglones) y el ODS no trae importes negativos en 201/203/107 ni en XD5501 (cero en
 *    las 12 `kdc226MM`), así que el `c5 > 0` de `gl_poliza_lines` no le quita nada.
 *  · ⚠️ La que falta, DECLARADA: 12 renglones de enero de la base de la 03 («COMISION Y VIATICOS LOGISTICA», $4,640)
 *    con `c14` de otra sucursal que NO están en su base dueña. El importer los conservaba (H4 / `[CANON.5.12]`:
 *    descartar el renglón ajeno sólo si su base dueña lo trae idéntico); `gl_poliza_lines` descarta TODO renglón
 *    ajeno, y con ella la balanza y la cadena de gasto. El arreglo, si se quiere, va en
 *    `analytics.kepler_poliza_rebuild` (un lugar para toda la contabilidad), no en esta vista: `[CANON.7.15.1]`.
 *  · `expense_findings`, contra la copia: `prov_203` 5,871 → 5,914, `iva_bug` 748 → 756, `anticipo_107` 148 → 148
 *    (la copia guarda 1 de 2025 que su ventana ya no tocaba; la vista empieza en 2026-01), `solicitud_sin_aplicar`
 *    1,058 → 1,053. Lo que sube es lo capturado después de la última escritura de la copia.
 *  · Costo, con las consultas de los lectores tal cual: auxiliar de proveedores ~0.45 s (antes 15 ms sobre la
 *    copia), resumen de hallazgos ~0.18 s, sus renglones ~25 ms. Ningún lector mide su edad con `tableAt`.
 *  · Ensayo en prod con ROLLBACK (2026-12-07): `up` 2.3 s; mismas columnas, tipos y permisos; `app_runtime` lee las
 *    dos; `up` dos veces no falla; `down` devuelve dos tablas con llave, llave foránea, dos índices y el disparador
 *    de `warehouse_id` (probado con un INSERT).
 *  · No depende de ellas ninguna vista, función ni matvista; ninguna llave foránea apunta a ellas. Respaldo de las
 *    dos tablas antes de borrarlas: `md:~/respaldos/canon715/`.
 *
 * Guardas (no cambia nada si alguna falla): ninguna de las dos vistas repite llave; a `ap_provider` no le faltan
 * más de max(10, 1 %) de las llaves de la copia; en `expense_findings`, ningún tipo pierde más de max(10, 2 %) de
 * sus renglones contra la copia.
 *
 * Idempotente: si ya son vistas, las reemplaza.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = `'00000000-0000-0000-0000-00000000d01c'::uuid`;
const AP = 'analytics.ap_provider';
const EF = 'analytics.expense_findings';
const VENTANA = `to_char((date_trunc('month', now() AT TIME ZONE 'America/Mexico_City') - interval '11 months')::date, 'YYYY-MM')`;

// Normaliza la razón social como el importer: mayúsculas, sin acentos, todo lo que no es letra o dígito → espacio.
// (El importer pasaba también '?' a espacio; aquí lo hace el `[^A-Z0-9]+`.)
const NORM = `NULLIF(btrim(regexp_replace(translate(upper(l.referencia), 'ÁÉÍÓÚÜÀÈÌÒÙÂÊÎÔÛÄËÏÖÑÇÃÕ', 'AEIOUUAEIOUAEIOUAEIONCAO'), '[^A-Z0-9]+', ' ', 'g')), '')`;

const CUERPO_AP = `
WITH p AS (
  SELECT l.sucursal, ${NORM} AS k, l.referencia AS benef, h.fecha, l.cargo_abono AS ca, l.tipo_pol AS doc_tipo,
         l.importe AS imp, l.computed_at
    FROM analytics.gl_poliza_lines l
    LEFT JOIN (SELECT h.ejercicio, h.periodo, h.tipo_pol, h.folio, h.sucursal, h.fecha
                 FROM analytics.gl_polizas h
                WHERE h.tenant_id = ${TENANT} AND h.source = 'kepler' AND h.tipo_pol = 'XA2001' AND h.anio_mes >= ${VENTANA}) h
           ON h.ejercicio = l.ejercicio AND h.periodo = l.periodo AND h.tipo_pol = l.tipo_pol AND h.folio = l.folio AND h.sucursal = l.sucursal
   WHERE l.tenant_id = ${TENANT} AND l.source = 'kepler' AND l.cuenta = '201' AND l.anio_mes >= ${VENTANA}
), agg AS (
  SELECT sucursal, k,
         sum(imp) FILTER (WHERE ca = 'A' AND doc_tipo = 'XA2001') AS compra,
         count(*) FILTER (WHERE ca = 'A' AND doc_tipo = 'XA2001') AS fact,
         max(fecha) FILTER (WHERE ca = 'A' AND doc_tipo = 'XA2001') AS ultima,
         sum(imp) FILTER (WHERE ca = 'C' AND doc_tipo IN ('XD2601', 'XD2501')) AS pagos,
         max(computed_at) AS computed_at
    FROM p WHERE k IS NOT NULL GROUP BY 1, 2
), nom AS (
  SELECT DISTINCT ON (sucursal, k) sucursal, k, benef
    FROM (SELECT sucursal, k, benef, sum(imp) AS s FROM p
           WHERE k IS NOT NULL AND ca = 'A' AND doc_tipo = 'XA2001' GROUP BY 1, 2, 3) z
   ORDER BY sucursal, k, s DESC, benef
)
SELECT ${TENANT} AS tenant_id, a.sucursal, a.k AS proveedor_norm, coalesce(n.benef, a.k) AS proveedor,
       round(coalesce(a.compra, 0), 2) AS compra_12m, round(coalesce(a.pagos, 0), 2) AS pagos_12m,
       round(coalesce(a.compra, 0) - coalesce(a.pagos, 0), 2) AS saldo, a.fact::int AS num_facturas,
       a.ultima AS ultima_compra,
       CASE WHEN coalesce(a.compra, 0) > 0 AND round(coalesce(a.compra, 0) - coalesce(a.pagos, 0), 2) > 0
            THEN round(round(coalesce(a.compra, 0) - coalesce(a.pagos, 0), 2) / (a.compra / 365))::int END AS dpo_dias,
       a.computed_at, w.id AS warehouse_id
  FROM agg a
  LEFT JOIN nom n ON n.sucursal = a.sucursal AND n.k = a.k
  LEFT JOIN commercial.warehouses w ON w.tenant_id = ${TENANT} AND w.code = a.sucursal AND w.deleted_at IS NULL
 WHERE coalesce(a.compra, 0) > 0 OR coalesce(a.pagos, 0) > 0`;

const CUERPO_EF = `
SELECT md5('gl|' || f.tipo || '|' || f.sucursal || '|' || f.ejercicio || '|' || f.periodo || '|' || f.doc_tipo || '|' || f.folio || '|' || f.mov)::uuid AS id,
       ${TENANT} AS tenant_id, f.tipo, f.sucursal, f.fecha, f.doc_tipo, NULLIF(f.folio, 'S/F') AS doc_folio, f.beneficiario,
       f.cuenta, f.importe, f.nota, f.computed_at, w.id AS warehouse_id
  FROM (
    SELECT CASE WHEN l.cuenta = '203' THEN 'prov_203' ELSE 'anticipo_107' END AS tipo, l.sucursal, l.ejercicio, l.periodo,
           l.tipo_pol AS doc_tipo, l.folio, l.num_movto::text AS mov, h.fecha, l.referencia AS beneficiario, l.cuenta,
           l.importe, NULL::text AS nota, l.computed_at
      FROM analytics.gl_poliza_lines l
      JOIN analytics.gl_polizas h ON h.tenant_id = l.tenant_id AND h.source = l.source AND h.ejercicio = l.ejercicio
          AND h.periodo = l.periodo AND h.tipo_pol = l.tipo_pol AND h.folio = l.folio AND h.sucursal = l.sucursal
     WHERE l.tenant_id = ${TENANT} AND l.source = 'kepler' AND l.anio_mes >= '2026-01'
       AND ((l.cuenta = '203' AND l.cargo_abono = 'A') OR (l.cuenta = '107' AND l.cargo_abono = 'C'))
    UNION ALL
    SELECT 'iva_bug', h.sucursal, h.ejercicio, h.periodo, h.tipo_pol, h.folio, '', h.fecha, h.concepto, '122-001',
           round(coalesce((SELECT sum(l.importe) FROM analytics.gl_poliza_lines l
                            WHERE l.tenant_id = h.tenant_id AND l.source = h.source AND l.ejercicio = h.ejercicio
                              AND l.periodo = h.periodo AND l.tipo_pol = h.tipo_pol AND l.folio = h.folio
                              AND l.sucursal = h.sucursal AND l.cuenta LIKE '122-001%' AND l.cargo_abono = 'A'), 0), 2),
           'descuadre ' || round(h.neto, 2)::text, h.computed_at
      FROM analytics.gl_polizas h
     WHERE h.tenant_id = ${TENANT} AND h.source = 'kepler' AND h.anio_mes >= '2026-01' AND h.tipo_pol = 'XD5501'
       AND abs(round(h.neto, 2)) >= 0.01
  ) f
  LEFT JOIN commercial.warehouses w ON w.tenant_id = ${TENANT} AND w.code = f.sucursal AND w.deleted_at IS NULL
UNION ALL
SELECT md5('sol|' || s.sucursal || '|' || btrim(s.c6))::uuid, ${TENANT}, 'solicitud_sin_aplicar', s.sucursal, s.c9::date,
       'XA1501', btrim(s.c6), NULLIF(btrim(s.c32), ''), NULL, coalesce(s.c16, 0)::numeric,
       'Solicitud ' || btrim(s.c6) || ' de '
         || coalesce(NULLIF(upper(btrim(regexp_replace(coalesce(s.c48, ''), '\\s+', ' ', 'g'))), ''), '?')
         || ' sin aplicar (estado ' || coalesce(NULLIF(btrim(s.c43), ''), '?') || ')',
       (SELECT ss.last_push_at FROM kepler_ods._sync_status ss WHERE ss.table_name = 'kdm1'), w.id
  FROM kepler_ods.kdm1 s
  LEFT JOIN commercial.warehouses w ON w.tenant_id = ${TENANT} AND w.code = s.sucursal AND w.deleted_at IS NULL
 WHERE s.c2 = 'X' AND s.c3 = 'A' AND s.c4 = 15 AND s.c5 = 1 AND btrim(s.c1) = s.sucursal AND btrim(s.c6) <> ''
   AND coalesce(btrim(s.c43), '') <> 'C' AND s.c9::date <= (now() AT TIME ZONE 'America/Mexico_City')::date
   AND NOT EXISTS (SELECT 1 FROM kepler_ods.kdm1 g
                    WHERE g.c2 = 'X' AND g.c3 = 'A' AND g.sucursal = s.sucursal AND btrim(g.c39) = btrim(s.c6)
                      AND g.c4 = 10 AND g.c5 = 1 AND btrim(g.c1) = g.sucursal)`;

const COMENTARIO_AP = '[CANON.7.15] VISTA (ya no es copia): auxiliar de proveedores, cuenta 201, ultimos 12 meses, por sucursal x proveedor. '
  + 'Sale de analytics.gl_poliza_lines/gl_polizas source=kepler, que mantiene un disparador sobre kepler_ods.kdc2YYMM (sin importer). '
  + 'compra = abonos XA2001; pagos = cargos XD2601/XD2501; saldo = compra - pagos; dpo_dias = saldo / (compra/365). '
  + 'proveedor_norm = referencia (c6) en mayusculas, sin acentos ni puntuacion; proveedor = la referencia con mas compra. '
  + 'Solo renglones propios de cada base (c14 vacio o igual a la base). computed_at = ultima reconstruccion de sus polizas.';
const COMENTARIO_EF = '[CANON.7.15] VISTA (ya no es copia): hallazgos de gasto. prov_203 = abonos a la 203; anticipo_107 = cargos a la 107; '
  + 'iva_bug = polizas XD5501 descuadradas (importe = IVA acreditable 122-001 abonado; nota = descuadre). Las tres desde 2026-01, '
  + 'de analytics.gl_poliza_lines/gl_polizas source=kepler. solicitud_sin_aplicar = X-A-15-1 de kepler_ods.kdm1 no cancelada, '
  + 'con fecha hasta hoy y sin gasto X-A-10-1 que la cite en c39. id = md5 de su llave natural (estable entre consultas).';

const relkind = async (knex, nombre) => (await knex.raw(`SELECT relkind FROM pg_class WHERE oid = to_regclass(?)`, [nombre])).rows[0]?.relkind || null;
const permisos = async (knex, nombre) => (await knex.raw(`
  SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END AS grantee, a.privilege_type AS priv
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
   WHERE c.oid = to_regclass(?) AND a.grantee <> c.relowner`, [nombre])).rows;
const conceder = async (knex, nombre, lista) => { for (const p of lista) await knex.raw(`GRANT ${p.priv} ON ${nombre} TO ${p.grantee}`); };
const dependientes = async (knex, nombre) => (await knex.raw(`
  SELECT r.ev_class::regclass::text AS nombre FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
   WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = to_regclass(?) AND r.ev_class <> d.refobjid`, [nombre])).rows;

/** Cambia `nombre` a vista con `cuerpo`. `comparar(knex)` corre sólo si hoy es tabla, y lanza si la vista no alcanza. */
async function aVista(knex, nombre, cuerpo, comentario, comparar) {
  const deps = await dependientes(knex, nombre);
  if (deps.length) {
    throw new Error(`[CANON.7.15] de ${nombre} dependen ${deps.map((d) => d.nombre).join(', ')}: esta migración no sabe recrearlas. No se cambia nada.`);
  }
  const k = await relkind(knex, nombre);
  const lista = await permisos(knex, nombre);
  if (k === 'v') {
    await knex.raw(`CREATE OR REPLACE VIEW ${nombre} AS ${cuerpo}`);
    console.log(`  · [CANON.7.15] ${nombre} ya era vista; se reemplazó`);
  } else if (k === 'r') {
    const resumen = await comparar(knex);
    await knex.raw(`DROP TABLE ${nombre}`);
    await knex.raw(`CREATE VIEW ${nombre} AS ${cuerpo}`);
    console.log(`  ✓ [CANON.7.15] ${nombre}: tabla → vista · ${resumen}`);
  } else if (k === null) {
    await knex.raw(`CREATE VIEW ${nombre} AS ${cuerpo}`);
    await knex.raw(`GRANT SELECT ON ${nombre} TO app_runtime`);
    console.log(`  ✓ [CANON.7.15] ${nombre} no existía: creada como vista`);
  } else {
    throw new Error(`[CANON.7.15] ${nombre} no es tabla ni vista (relkind=${k}): no se cambia nada.`);
  }
  await conceder(knex, nombre, lista);
  await knex.raw(`COMMENT ON VIEW ${nombre} IS '${comentario.replace(/'/g, "''")}'`);
}

async function compararAp(knex) {
  const [a] = (await knex.raw(`WITH v AS (${CUERPO_AP}), t AS (SELECT * FROM ${AP})
    SELECT (SELECT count(*) FROM t) AS filas_t, (SELECT count(*) FROM v) AS filas_v,
           (SELECT count(DISTINCT (sucursal, proveedor_norm)) FROM v) AS llaves_v,
           (SELECT round(sum(compra_12m), 2) FROM t) AS compra_t, (SELECT round(sum(compra_12m), 2) FROM v) AS compra_v,
           count(*) FILTER (WHERE v.proveedor_norm IS NULL) AS solo_tabla,
           count(*) FILTER (WHERE t.proveedor_norm IS NULL) AS solo_vista,
           count(*) FILTER (WHERE t.proveedor_norm IS NOT NULL AND v.proveedor_norm IS NOT NULL
                             AND (t.compra_12m <> v.compra_12m OR t.pagos_12m <> v.pagos_12m)) AS distintas
      FROM t FULL JOIN v ON v.sucursal = t.sucursal AND v.proveedor_norm = t.proveedor_norm`)).rows;
  if (Number(a.filas_v) !== Number(a.llaves_v)) {
    throw new Error(`[CANON.7.15] la vista de ${AP} repite llaves (${a.filas_v} filas, ${a.llaves_v} llaves): no se cambia nada.`);
  }
  const tope = Math.max(10, Math.ceil(Number(a.filas_t) * 0.01));
  if (Number(a.solo_tabla) > tope) {
    throw new Error(`[CANON.7.15] a la vista de ${AP} le faltan ${a.solo_tabla} de ${a.filas_t} llaves de la copia (tope ${tope}):`
      + ' ¿gl_poliza_lines está vacía o a medio reconstruir? No se cambia nada.');
  }
  return `${a.filas_t} filas ($${a.compra_t} de compra) → ${a.filas_v} ($${a.compra_v}) · ${a.solo_tabla} sólo en la copia, `
    + `${a.solo_vista} sólo en la vista, ${a.distintas} con otra compra o pagos`;
}

async function compararEf(knex) {
  const [u] = (await knex.raw(`WITH v AS (${CUERPO_EF}) SELECT count(*) AS filas, count(DISTINCT id) AS ids FROM v`)).rows;
  if (Number(u.filas) !== Number(u.ids)) {
    throw new Error(`[CANON.7.15] la vista de ${EF} repite id (${u.filas} filas, ${u.ids} distintos): no se cambia nada.`);
  }
  const tipos = (await knex.raw(`WITH v AS (${CUERPO_EF}),
      t AS (SELECT tipo, count(*) AS n, round(sum(importe), 2) AS s FROM ${EF} GROUP BY 1),
      w AS (SELECT tipo, count(*) AS n, round(sum(importe), 2) AS s FROM v GROUP BY 1)
    SELECT coalesce(t.tipo, w.tipo) AS tipo, coalesce(t.n, 0) AS n_t, coalesce(w.n, 0) AS n_v, t.s AS s_t, w.s AS s_v
      FROM t FULL JOIN w ON w.tipo = t.tipo ORDER BY 1`)).rows;
  for (const r of tipos) {
    const tope = Math.max(10, Math.ceil(Number(r.n_t) * 0.02));
    if (Number(r.n_t) - Number(r.n_v) > tope) {
      throw new Error(`[CANON.7.15] la vista de ${EF} pierde ${Number(r.n_t) - Number(r.n_v)} renglones de «${r.tipo}» `
        + `(${r.n_t} en la copia, ${r.n_v} en la vista; tope ${tope}): no se cambia nada.`);
    }
  }
  return tipos.map((r) => `${r.tipo} ${r.n_t}→${r.n_v} ($${r.s_t ?? 0}→$${r.s_v ?? 0})`).join(' · ');
}

exports.up = async function up(knex) {
  const hay = (await knex.raw(`SELECT to_regclass('analytics.gl_poliza_lines') IS NOT NULL AND to_regclass('analytics.gl_polizas') IS NOT NULL
      AND to_regclass('kepler_ods.kdm1') IS NOT NULL AND to_regclass('kepler_ods._sync_status') IS NOT NULL AS ok`)).rows[0].ok;
  if (!hay) {
    console.log(`  · [CANON.7.15] sin gl_poliza_lines o kepler_ods en esta base: ${AP} y ${EF} siguen como están`);
    return;
  }
  await knex.raw(`SET LOCAL lock_timeout = '10s'`);
  await knex.raw(`SET LOCAL statement_timeout = '300s'`);

  await aVista(knex, AP, CUERPO_AP, COMENTARIO_AP, compararAp);
  await aVista(knex, EF, CUERPO_EF, COMENTARIO_EF, compararEf);

  // que contesten, no sólo que existan
  await knex.raw(`SELECT 1 FROM ${AP} LIMIT 1`);
  await knex.raw(`SELECT 1 FROM ${EF} WHERE tipo = 'solicitud_sin_aplicar' LIMIT 1`);
};

/**
 * Devuelve las dos a TABLA con lo que las vistas dan hoy (los importers se retiraron con este cambio: nada las
 * vuelve a llenar), con su llave, índices, llave foránea, defaults, NOT NULL, disparador y permisos.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '10s'`);
  await knex.raw(`SET LOCAL statement_timeout = '300s'`);

  const aTabla = async (nombre, tabla) => {
    const lista = await permisos(knex, nombre);
    await knex.raw(`CREATE TABLE analytics.${tabla}__canon715 AS SELECT * FROM ${nombre}`);
    await knex.raw(`DROP VIEW ${nombre}`);
    await knex.raw(`ALTER TABLE analytics.${tabla}__canon715 RENAME TO ${tabla}`);
    await conceder(knex, nombre, lista);
  };

  if ((await relkind(knex, AP)) === 'v') {
    await aTabla(AP, 'ap_provider');
    for (const col of ['tenant_id', 'sucursal', 'proveedor_norm']) await knex.raw(`ALTER TABLE ${AP} ALTER COLUMN ${col} SET NOT NULL`);
    for (const [col, def] of [['compra_12m', '0'], ['pagos_12m', '0'], ['saldo', '0'], ['num_facturas', '0'], ['computed_at', 'now()']]) {
      await knex.raw(`ALTER TABLE ${AP} ALTER COLUMN ${col} SET DEFAULT ${def}`);
    }
    await knex.raw(`ALTER TABLE ${AP} ADD CONSTRAINT ap_provider_pkey PRIMARY KEY (tenant_id, sucursal, proveedor_norm)`);
    await knex.raw(`ALTER TABLE ${AP} ADD CONSTRAINT fk_ap_provider_warehouse FOREIGN KEY (warehouse_id) REFERENCES commercial.warehouses(id) ON DELETE SET NULL`);
    await knex.raw(`CREATE INDEX IF NOT EXISTS ix_ap_provider_warehouse_id ON ${AP} (warehouse_id)`);
    await knex.raw(`CREATE TRIGGER trg_warehouse_id_al_escribir BEFORE INSERT OR UPDATE ON ${AP} FOR EACH ROW EXECUTE FUNCTION commercial.tg_warehouse_id_por_sucursal()`);
  }

  if ((await relkind(knex, EF)) === 'v') {
    await aTabla(EF, 'expense_findings');
    for (const col of ['id', 'tenant_id', 'tipo']) await knex.raw(`ALTER TABLE ${EF} ALTER COLUMN ${col} SET NOT NULL`);
    for (const [col, def] of [['id', 'gen_random_uuid()'], ['importe', '0'], ['computed_at', 'now()']]) {
      await knex.raw(`ALTER TABLE ${EF} ALTER COLUMN ${col} SET DEFAULT ${def}`);
    }
    await knex.raw(`ALTER TABLE ${EF} ADD CONSTRAINT expense_findings_pkey PRIMARY KEY (id)`);
    await knex.raw(`ALTER TABLE ${EF} ADD CONSTRAINT fk_expense_findings_warehouse FOREIGN KEY (warehouse_id) REFERENCES commercial.warehouses(id) ON DELETE SET NULL`);
    await knex.raw(`CREATE INDEX IF NOT EXISTS ix_finding_tipo ON ${EF} (tenant_id, tipo, fecha)`);
    await knex.raw(`CREATE TRIGGER trg_warehouse_id_al_escribir BEFORE INSERT OR UPDATE ON ${EF} FOR EACH ROW EXECUTE FUNCTION commercial.tg_warehouse_id_por_sucursal()`);
  }
};
