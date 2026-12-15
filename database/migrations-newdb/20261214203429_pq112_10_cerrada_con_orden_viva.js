'use strict';
/**
 * `[PQ.112.10]` R1.a — **«Llegó» es la orden de entrada VIVA**, y «en camino» se dice en un solo lugar.
 * Ficha de R1 firmada por Edgar el 2026-12-13 (anexo R de PQ, `FASE_PQ_ANEXO_RECEPCION_EN_KEPLER.md`).
 *
 * ── Lo que corrige ───────────────────────────────────────────────────────────────────────────
 * 1. `cerrada` (H2 de la ficha). Hasta hoy bastaba que un vale (`X-A-37`) de la OC tuviera CUALQUIER
 *    orden de entrada (`X-A-40`), **también una cancelada**, para dar la OC por recibida. Ahora sólo cuenta
 *    la orden de entrada viva (`c43 <> 'C'`). Sin cambiar de nombre: la leen el plan nocturno, el diálogo
 *    «En camino», el flujo del producto, OC abiertas y la marca de «recibida» de las requisiciones.
 * 2. `en_camino`, columna NUEVA al final (H1). La regla vivía repetida en cuatro lectores
 *    (`estatus NOT IN ('F','C','R')`): en cuanto había vale, Kepler ponía la OC en F o R y salía de «en
 *    camino» aunque nadie hubiera capturado la orden de entrada. Ahora es UNA expresión, aquí:
 *      · no tiene orden de entrada viva (`NOT cerrada`), y
 *      · Kepler no la canceló (`estatus <> 'C'`), y
 *      · si Kepler ya la dio por finalizada o recibida (F o R), tiene un vale vivo que lo sostiene. Una
 *        F/R sin vale vivo sigue fuera (lo decide quien construye; hoy son 0).
 *    ⚠️ `en_camino` no lleva la ventana de días: cada lector conserva la suya (hoy, 120).
 *
 * ── Lo medido antes, en `pg-prod` y en sólo lectura (2026-12-14, la regla vieja y la nueva en UNA sentencia)
 *  · la regla vieja reimplementada contra lo que la vista publica: 0 discrepancias de 3,969 OC (120 días);
 *  · «en camino», 120 días: 234 → 269 OC. +24 F/R con vale vivo sin orden de entrada (20 F, 4 R) y +11
 *    «cerradas» sólo por órdenes de entrada canceladas (7 en A/N, 4 en F/R). 0 salen, 0 sin explicar;
 *  · OC abiertas, 120 días: 258 → 269. Las mismas +11; 0 salen, 0 sin explicar;
 *  · la ficha del 13-dic decía 237 → 286 sobre su corte: desde entonces, 19 OC F/R de esa ventana
 *    recibieron su primera orden de entrada viva (el almacén capturó). Por eso el control corre las dos
 *    reglas sobre la MISMA foto (ajuste de Edgar a D1) y no compara dos días.
 *
 * ── El control de Edgar (D1), aquí mismo y sobre la misma foto ───────────────────────────────
 * Antes del DDL se toma la foto de lo que la vista PUBLICA (sólo ACCESS SHARE). Después del DDL se cruza
 * contra la vista nueva y cada diferencia se explica una por una, o la migración se detiene:
 *   · `cerrada` sólo puede pasar de sí a no si TODAS las órdenes de entrada de la OC están canceladas
 *     (testigo: `kepler_ods.kdm1`, consultado aparte); de no a sí, sólo si llegó una orden viva entre la
 *     foto y el DDL;
 *   · una OC sólo entra a «en camino» por un vale vivo sin orden de entrada (F/R) o por quedarse sólo con
 *     órdenes canceladas. Ninguna sale.
 * Imprime las cifras del antes y el después: es la medición que pidió Edgar, en el momento de soltar.
 *
 * ── El candado del lock, aprendido en `20261002183000` ──────────────────────────────────────
 * `CREATE OR REPLACE VIEW` toma ACCESS EXCLUSIVE sobre la vista hasta el COMMIT: todo lo que se haga
 * después bloquea a las pantallas de Compras (26.8 s medidos con un EXISTS anidado). Por eso la foto va
 * antes, y lo de después es un solo cruce contra una tabla temporal más un EXISTS por OC que cambió.
 * Columnas CRUDAS en los join (`c39 = c6`): el `btrim` mata `ix_ods_kdm1_xa_c39` (de 2 s a 331 s).
 *
 * Sin datos de Kepler (base del CI, desarrollo) los candados no tienen qué medir: lo dice y no se detiene,
 * para que la vista nazca igual y la prueba `test-newdb-pq112-10-llego.js` la ejerza con documentos sembrados.
 *
 * Idempotente: `CREATE OR REPLACE` con las mismas columnas; sólo agrega `en_camino` al final.
 *
 * @param { import("knex").Knex } knex
 */

const V = 'analytics.erp_purchase_orders';
const M = '00000000-0000-0000-0000-00000000d01c';
const EST = (a) => `COALESCE(NULLIF(btrim(${a}.c43::text),''), 'N')`;

/**
 * El cuerpo de la vista. `ordenViva` decide qué orden de entrada cuenta para `cerrada`; `enCamino` es la
 * expresión de la columna nueva (el `down` la deja con la regla vieja de los lectores).
 */
function cuerpo({ ordenViva, enCamino }) {
  return `
    CREATE OR REPLACE VIEW ${V} AS
    SELECT
      '${M}'::uuid                                   AS tenant_id,
      h.sucursal::text                               AS sucursal,
      btrim(h.c6::text)                              AS folio,
      h.c9::date                                     AS doc_date,
      (CURRENT_DATE - h.c9::date)                    AS dias_abierta,
      NULLIF(btrim(h.c10::text),'')                  AS proveedor_code,
      NULLIF(btrim(h.c32::text),'')                  AS proveedor_nombre,
      NULLIF(btrim(h.c22::text),'')                  AS proveedor_rfc,
      NULLIF(btrim(h.c24::text),'')                  AS concepto,
      NULLIF(btrim(h.c30::text),'')                  AS condicion_pago,
      round(coalesce(nullif(regexp_replace(h.c16::text,'[^0-9.-]','','g'),'')::numeric,0),2) AS monto,
      ${EST('h')}                                    AS estatus,
      ('md_'||h.sucursal)::text                      AS source_branch,
      COALESCE(z.tiene_entrada, false)               AS cerrada,
      now()                                          AS computed_at,
      COALESCE(z.vales, 0)                           AS vales,
      COALESCE(z.vales_vivos, 0)                     AS vales_vivos,
      CASE WHEN COALESCE(z.tiene_entrada,false) THEN 'cerrada'
           WHEN COALESCE(z.vales,0) = 0            THEN 'sin_vale'
           WHEN COALESCE(z.vales_vivos,0) = 0      THEN 'vale_cancelado'
           ELSE 'vale_vivo' END                      AS estado_cadena,
      (${EST('h')} = 'N')                            AS pendiente_en_erp,
      ${enCamino}                                    AS en_camino
    FROM kepler_ods.kdm1 h
    LEFT JOIN LATERAL (
      -- Un solo barrido de los vales de esta orden. Columnas CRUDAS: el btrim mata el índice.
      SELECT count(*)::int                                                AS vales,
             count(*) FILTER (WHERE ${EST('v')} <> 'C')::int              AS vales_vivos,
             bool_or(EXISTS (
               SELECT 1 FROM kepler_ods.kdm1 e
                WHERE e.sucursal = v.sucursal AND e.c1 = v.c1
                  AND e.c2 = 'X' AND e.c3 = 'A' AND e.c4 = '40'
                  AND e.c37 = '37' AND e.c39 = v.c6
                  ${ordenViva}))                                          AS tiene_entrada
        FROM kepler_ods.kdm1 v
       WHERE v.sucursal = h.sucursal AND v.c1 = h.c1
         AND v.c2 = 'X' AND v.c3 = 'A' AND v.c4 = '37'
         AND v.c37 = '35' AND v.c39 = h.c6
    ) z ON true
    WHERE h.c2='X' AND h.c3='A' AND h.c4='35' AND h.sucursal=h.c1
  `;
}

/** R1: sólo la orden de entrada viva dice «llegó». */
const NUEVA = {
  ordenViva: `AND ${EST('e')} <> 'C'`,
  enCamino: `(NOT COALESCE(z.tiene_entrada, false)
              AND ${EST('h')} <> 'C'
              AND (${EST('h')} NOT IN ('F','R') OR COALESCE(z.vales_vivos, 0) > 0))`,
};
/** Antes de R1: cualquier orden de entrada; y «en camino» = el filtro que repetían los lectores. */
const VIEJA = {
  ordenViva: '',
  enCamino: `(NOT COALESCE(z.tiene_entrada, false) AND ${EST('h')} NOT IN ('F','C','R'))`,
};

const COMENTARIO = `COMMENT ON VIEW ${V} IS
  'RA-PRO.45.1/67, PQ.112.10 — Ordenes de compra de Kepler (X-A-35). cerrada = algun vale X-A-37 tiene una orden '
  'de entrada X-A-40 VIVA (c43 <> C): una cancelada no cuenta. en_camino = no cerrada, no cancelada en Kepler y, '
  'si Kepler la dio por F o R, con un vale vivo: la regla unica de los lectores de «en camino» (la ventana de dias '
  'la pone cada lector). estado_cadena (sin_vale|vale_cancelado|vale_vivo|cerrada) es el estado DEMOSTRADO por '
  'documento; pendiente_en_erp es la palabra del ERP (c43=N). Son dos testigos distintos: no colapsarlos en uno.'`;

/** ¿Hay Kepler y la vista existe? Si no, no hay nada que reescribir (base sin réplica). */
async function hayVista(knex) {
  const ods = await knex.raw(`SELECT to_regclass('kepler_ods.kdm1') AS t`);
  if (!ods.rows[0]?.t) return 'kepler_ods ausente';
  const cur = await knex.raw(`SELECT relkind FROM pg_class WHERE oid = to_regclass('${V}')`);
  if (cur.rows[0]?.relkind !== 'v') return 'erp_purchase_orders no es vista (corre tras 20260829190000)';
  return null;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const falta = await hayVista(knex);
  if (falta) { console.log(`  [PQ.112.10] ${falta} — no-op.`); return; }

  // ── La foto ANTES del DDL: lo que la vista publica hoy (sólo ACCESS SHARE) ────────────────
  await knex.raw(`
    CREATE TEMP TABLE pq11210_antes ON COMMIT DROP AS
    SELECT sucursal, folio, doc_date, estatus, cerrada
      FROM ${V} WHERE doc_date >= CURRENT_DATE - 365`);
  const { rows: [ant] } = await knex.raw('SELECT count(*)::int n FROM pq11210_antes');

  await knex.raw(cuerpo(NUEVA));
  await knex.raw(`GRANT SELECT ON ${V} TO app_runtime`);
  await knex.raw(COMENTARIO);

  if (!ant.n) {
    console.log('  [PQ.112.10] vista reescrita · NO MEDIDO: 0 órdenes de 365 días en esta base (sin datos de '
      + 'Kepler), los candados no tienen qué comparar. La ejerce test-newdb-pq112-10-llego.js.');
    return;
  }

  // ── Un solo cruce de la foto contra la vista nueva, con el testigo de las órdenes de entrada ──
  // `ordenes` y `vivas` salen de kdm1, aparte de la vista: son el testigo de cada cambio de `cerrada`.
  const { rows: [x] } = await knex.raw(`
    WITH cruce AS (
      SELECT a.sucursal, a.folio, a.doc_date, a.estatus, a.cerrada AS antes, n.folio IS NULL AS perdida,
             n.cerrada AS ahora, n.en_camino, n.vales_vivos, n.estado_cadena
        FROM pq11210_antes a
        -- La MISMA ventana que la foto, del lado de la vista: sin ella el plan calcula la vista para toda la
        -- historia mientras sostiene el candado (medido en seco contra prod: 21.6 s sin ventana).
        LEFT JOIN (SELECT sucursal, folio, cerrada, en_camino, vales_vivos, estado_cadena
                     FROM ${V} WHERE doc_date >= CURRENT_DATE - 365) n
               ON n.sucursal = a.sucursal AND n.folio = a.folio
    ), cambia AS (
      SELECT c.*, t.ordenes, t.vivas
        FROM cruce c
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS ordenes, count(*) FILTER (WHERE ${EST('e')} <> 'C')::int AS vivas
            FROM kepler_ods.kdm1 h
            JOIN kepler_ods.kdm1 v ON v.sucursal = h.sucursal AND v.c1 = h.c1 AND v.c2 = 'X' AND v.c3 = 'A'
                                  AND v.c4 = '37' AND v.c37 = '35' AND v.c39 = h.c6
            JOIN kepler_ods.kdm1 e ON e.sucursal = v.sucursal AND e.c1 = v.c1 AND e.c2 = 'X' AND e.c3 = 'A'
                                  AND e.c4 = '40' AND e.c37 = '37' AND e.c39 = v.c6
           WHERE h.sucursal = c.sucursal AND h.c1 = c.sucursal AND h.c2 = 'X' AND h.c3 = 'A' AND h.c4 = '35'
             AND btrim(h.c6::text) = c.folio) t
       WHERE NOT c.perdida AND c.ahora IS DISTINCT FROM c.antes
    ), v120 AS (
      SELECT c.*,
             (NOT c.antes AND c.estatus NOT IN ('F','C','R')) AS camino_viejo
        FROM cruce c WHERE NOT c.perdida AND c.doc_date >= CURRENT_DATE - 120
    )
    SELECT
      (SELECT count(*) FROM cruce)::int                                              AS n,
      (SELECT count(*) FROM cruce WHERE perdida)::int                                AS perdidas,
      (SELECT count(*) FROM cambia WHERE antes AND NOT ahora)::int                   AS se_abren,
      (SELECT count(*) FROM cambia WHERE antes AND NOT ahora
                                     AND NOT (ordenes > 0 AND vivas = 0))::int       AS se_abren_sin_explicar,
      (SELECT count(*) FROM cambia WHERE NOT antes AND ahora)::int                   AS se_cierran,
      (SELECT count(*) FROM cambia WHERE NOT antes AND ahora AND vivas = 0)::int     AS se_cierran_sin_explicar,
      (SELECT count(*) FROM cruce WHERE NOT perdida
                                    AND ahora <> (estado_cadena = 'cerrada'))::int    AS contradicen,
      (SELECT count(*) FROM v120 WHERE camino_viejo)::int                            AS camino_antes,
      (SELECT count(*) FROM v120 WHERE en_camino)::int                               AS camino_despues,
      (SELECT count(*) FROM v120 WHERE camino_viejo AND NOT en_camino)::int          AS camino_salen,
      (SELECT count(*) FROM v120 WHERE camino_viejo AND NOT en_camino AND ahora)::int AS camino_salen_llego,
      (SELECT count(*) FROM v120 WHERE en_camino AND NOT camino_viejo
                                   AND NOT antes AND estatus = 'F' AND vales_vivos > 0)::int AS entra_f,
      (SELECT count(*) FROM v120 WHERE en_camino AND NOT camino_viejo
                                   AND NOT antes AND estatus = 'R' AND vales_vivos > 0)::int AS entra_r,
      (SELECT count(*) FROM v120 WHERE en_camino AND NOT camino_viejo AND antes AND NOT ahora)::int AS entra_cancelada,
      (SELECT count(*) FROM v120 WHERE en_camino AND NOT camino_viejo
                                   AND NOT (NOT antes AND estatus IN ('F','R') AND vales_vivos > 0)
                                   AND NOT (antes AND NOT ahora))::int               AS entra_sin_explicar,
      (SELECT count(*) FROM v120 WHERE NOT antes AND estatus <> 'C')::int            AS abiertas_antes,
      (SELECT count(*) FROM v120 WHERE NOT ahora AND estatus <> 'C')::int            AS abiertas_despues`);

  // ── Candado 1: el conjunto de FILAS no cambia ───────────────────────────────────────────────
  if (x.n !== ant.n) throw new Error(`[PQ.112.10] el cruce perdió filas: ${x.n} != ${ant.n}`);
  if (x.perdidas) throw new Error(`[PQ.112.10] ${x.perdidas} órdenes desaparecieron de la vista: sólo debía cambiar cerrada.`);

  // ── Candado 2: cada cambio de `cerrada` se explica contra el testigo (kdm1), uno por uno ─────
  if (x.se_abren_sin_explicar) {
    throw new Error(`[PQ.112.10] ${x.se_abren_sin_explicar} de ${x.se_abren} OC dejaron de estar cerradas SIN tener `
      + 'todas sus órdenes de entrada canceladas: la vista nueva no está midiendo lo que dice.');
  }
  if (x.se_cierran_sin_explicar) {
    throw new Error(`[PQ.112.10] ${x.se_cierran_sin_explicar} OC pasaron a cerradas sin orden de entrada viva: `
      + 'la regla nueva no puede cerrar lo que la vieja dejaba abierto.');
  }
  if (x.contradicen) throw new Error(`[PQ.112.10] ${x.contradicen} filas con cerrada y estado_cadena contradiciéndose.`);

  // ── Candado 3: el control de Edgar (D1) — nadie sale de «en camino» y todo lo que entra se explica ──
  if (x.camino_salen !== x.camino_salen_llego) {
    throw new Error(`[PQ.112.10] ${x.camino_salen - x.camino_salen_llego} OC SALIERON de «en camino» sin que les `
      + 'llegara una orden de entrada viva: R1 sólo puede agregar lo que la regla vieja escondía.');
  }
  if (x.entra_sin_explicar) {
    throw new Error(`[PQ.112.10] ${x.entra_sin_explicar} OC entraron a «en camino» sin un vale vivo sin orden `
      + 'ni órdenes sólo canceladas. Se para y se mira (D1).');
  }

  console.log(`  [PQ.112.10] ok — ${x.n} OC/365 d · cerrada: ${x.se_abren} se abren (todas sus órdenes de entrada `
    + `canceladas), ${x.se_cierran} se cierran (orden capturada durante la migración)`);
  console.log(`  [PQ.112.10] en camino 120 d: ${x.camino_antes} → ${x.camino_despues} · +${x.entra_f + x.entra_r} `
    + `F/R con vale vivo sin orden (${x.entra_f} F, ${x.entra_r} R) · +${x.entra_cancelada} sólo órdenes canceladas · `
    + `${x.camino_salen} salen (${x.camino_salen_llego} porque llegó su orden) · 0 sin explicar`);
  console.log(`  [PQ.112.10] OC abiertas 120 d (sin el piso de días): ${x.abiertas_antes} → ${x.abiertas_despues}`);
};

/**
 * Regresa `cerrada` a «cualquier orden de entrada» y deja `en_camino` con el filtro que repetían los
 * lectores: el código nuevo, si se queda, se comporta como antes de R1. La columna NO se quita: quitarla
 * exige `DROP VIEW`, y `commercial.v_purchase_calendar_proposal` depende de esta vista.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const falta = await hayVista(knex);
  if (falta) return;
  await knex.raw(cuerpo(VIEJA));
  await knex.raw(`GRANT SELECT ON ${V} TO app_runtime`);
};
