'use strict';
/**
 * `[GP.ST.10]` — La UNIDAD y la PARADA de cada pedido `U-D-40`, ANTES de que se embarque.
 *
 * ── El problema ─────────────────────────────────────────────────────────────────────────────
 * Para acomodar el camión en el orden de la ruta (GP.ST.12: la primera parada pegada a la puerta)
 * hace falta saber, por pedido, en qué unidad va y en qué lugar de la ruta queda su cliente. Hoy
 * eso sólo existe YA EMBARCADO (`analytics.erp_shipment_stops.orden_visita`, EMB.12), cuando el
 * camión ya salió. Esta vista lo da para el pedido mientras sigue en el almacén.
 *
 * ── De dónde sale (derive-no-copy sobre `kepler_ods`, ley 1: sin importer, sin copia) ───────
 *  · Unidad: `kdm1.c83` (D-T10 a, «sí» de Edgar 2026-12-14: la de Kepler es la de partida y
 *    Embarques la puede cambiar). `'0'`, `'00000'` o vacío = SIN unidad (NULL, no se inventa):
 *    el Surtido de Kepler la pone en `'0'` (`ERP_KEPLER.md` §3.y.3, GP.12.0a).
 *    ⚠️ La clave se compara EXACTA: en una misma sucursal `09` y `00009` pueden ser cosas
 *    distintas (`ERP_KEPLER.md` §3.y, trampa 2). Normalizar es del consumidor, y declarado.
 *  · Domicilio de entrega: mientras el pedido no se embarca `c85 = '0'` y el domicilio va en
 *    `c115` (`ERP_KEPLER.md` §3.y, COT.37); al embarcar Kepler iguala `c85` a `c115`. Por eso
 *    `c115` primero, luego `c85`, y si ninguno: domicilio `1`, DECLARADO en `domicilio_metodo`.
 *  · Ruta: (cliente `c10`, domicilio) → `kdudent.c13` → `kdm_rutas` — el mismo camino que
 *    `erp_shipment_stops` (100 % medido en suc 01 y 06, 2026-10-05).
 *  · Orden de visita: `kdm_rutas2.c4` por (ruta, cliente, domicilio) — D-T11 («sí» de Edgar).
 *    Es una clave de orden (`9.50` va entre `9` y `10`), no kilómetros.
 *  · Estatus VIGENTE: la misma regla de `estatusVigenteSql` (`libs/contracts`, GP.10.0): un
 *    cancelado (`c43 = 'C'`) sale CANCELADO aunque su `c11` diga otra cosa.
 *
 * ── Rendimiento ─────────────────────────────────────────────────────────────────────────────
 * Sin DISTINCT ON sobre `kdm1` (como `erp_shipment_stops`): así el filtro por sucursal / serie /
 * folio / fecha baja al índice `ix_kdm1_venta_doc` / `ix_kdm1_venta_fecha`, porque la vista
 * expone EXACTAMENTE esas expresiones. La llave `(sucursal, c1, c2, c3, c4, c5, c6)` es única en
 * `kepler_ods.kdm1`; si el ODS trajera dos versiones del mismo pedido, el servicio se queda con la
 * de fecha más reciente (el mismo criterio de `cabeceraVigenteSql`). NO MEDIDO en prod.
 *
 * ── Tenant (ley 8) ──────────────────────────────────────────────────────────────────────────
 * `security_invoker` y el tenant sale del almacén (`commercial.warehouses`, con RLS) cuyo
 * `kepler_code` es la sucursal: con un segundo tenant, quien no tiene ese almacén no ve nada.
 *
 * ── Arbitraje (ADR-059) — el testigo es la parada YA embarcada ──────────────────────────────
 * El embarque `U-D-41` apunta a su pedido (`c37 = '40'`, `c38` serie, `c39` folio). Para esos
 * pares, el orden de esta vista (leído del PEDIDO) tiene que dar el mismo `orden_visita` que
 * `erp_shipment_stops` (leído del EMBARQUE). ⚠️ Los dos leen `kdm_rutas2`: el arbitraje prueba
 * que el domicilio del pedido abierto (`c115`) llega a la misma parada que el del embarque
 * (`c85`), no que el chofer siga ese orden (eso es D-T11 contra rutas entregadas).
 *
 *   WITH par AS (
 *     SELECT btrim(e.sucursal) AS sucursal, (e.c5)::int AS emb_serie, btrim(e.c6) AS emb_folio,
 *            NULLIF(btrim(e.c38::text), '')::numeric::int AS ped_serie, btrim(e.c39) AS ped_folio,
 *            NULLIF(btrim(e.c83), '') AS emb_unidad
 *       FROM kepler_ods.kdm1 e
 *      WHERE e.c2 = 'U' AND e.c3 = 'D' AND (e.c4)::int = 41 AND btrim(e.c1) = btrim(e.sucursal)
 *        AND btrim(e.c37::text) = '40' AND (e.c9)::date >= current_date - 60)
 *   SELECT par.sucursal, count(*) AS pares,
 *          count(o.folio) AS pedido_encontrado,
 *          count(*) FILTER (WHERE s.orden_visita IS NOT NULL) AS testigo_con_orden,
 *          count(*) FILTER (WHERE s.orden_visita IS NOT NULL AND o.orden_visita = s.orden_visita) AS coinciden,
 *          count(*) FILTER (WHERE o.orden_visita IS DISTINCT FROM s.orden_visita) AS difieren,
 *          count(*) FILTER (WHERE o.unidad IS NOT DISTINCT FROM par.emb_unidad) AS misma_unidad
 *     FROM par
 *     JOIN analytics.erp_shipment_stops s ON s.sucursal = par.sucursal AND s.serie = par.emb_serie AND s.folio = par.emb_folio
 *     LEFT JOIN analytics.erp_order_stops o ON o.sucursal = par.sucursal AND o.serie = par.ped_serie AND o.folio = par.ped_folio
 *    GROUP BY par.sucursal ORDER BY 1;
 *
 * Idempotente: `DROP VIEW IF EXISTS` + `CREATE VIEW` (nada depende todavía de esta vista).
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'analytics.erp_order_stops';
const txt = (col) => `NULLIF(btrim(${col}::text),'')`;
/** Vacío o puros ceros = sin dato (`'0'` lo pone el Surtido de Kepler). */
const sinCeros = (col) => `CASE WHEN NULLIF(ltrim(btrim(${col}::text),'0'),'') IS NULL THEN NULL ELSE btrim(${col}::text) END`;

const V_ORDER_STOPS = `
  CREATE VIEW ${VISTA} WITH (security_invoker = true) AS
  WITH ped AS (
    SELECT
      btrim(h.sucursal)                                     AS sucursal,
      (h.c5)::int                                           AS serie,
      btrim(h.c6)                                           AS folio,
      'UD40' || lpad((h.c5)::int::text, 2, '0') || '-' || btrim(h.c6) AS order_code,
      (h.c9)::date                                          AS fecha,
      CASE WHEN btrim(coalesce(h.c43::text, '')) = 'C' THEN 'CANCELADO'
           ELSE upper(NULLIF(btrim(h.c11::text), '')) END   AS estatus,
      ${txt('h.c43')}                                       AS facturacion,
      ${txt('h.c10')}                                       AS cliente_code,
      ${txt('h.c32')}                                       AS destino_nombre,
      ${sinCeros('h.c83')}                                  AS unidad,
      ${txt('h.c83')}                                       AS unidad_kepler,
      COALESCE(${sinCeros('h.c115')}, ${sinCeros('h.c85')}, '1') AS domicilio,
      CASE WHEN ${sinCeros('h.c115')} IS NOT NULL THEN 'c115'
           WHEN ${sinCeros('h.c85')}  IS NOT NULL THEN 'c85'
           ELSE 'supuesto' END                              AS domicilio_metodo
    FROM kepler_ods.kdm1 h
    WHERE h.c2 = 'U' AND h.c3 = 'D' AND (h.c4)::int = 40
      AND btrim(h.c1) = btrim(h.sucursal)
  ),
  dom AS (
    SELECT DISTINCT ON (btrim(sucursal), btrim(c1), btrim(c2))
      btrim(sucursal) AS sucursal, btrim(c1) AS cliente, btrim(c2) AS domicilio,
      ${txt('c13')} AS ruta_clave
    FROM kepler_ods.kdudent
    WHERE btrim(coalesce(c1,'')) <> ''
    ORDER BY btrim(sucursal), btrim(c1), btrim(c2)
  ),
  ruta AS (
    SELECT DISTINCT ON (btrim(sucursal), btrim(c1))
      btrim(sucursal) AS sucursal, btrim(c1) AS clave, ${txt('c2')} AS nombre
    FROM kepler_ods.kdm_rutas
    WHERE btrim(coalesce(c1,'')) <> ''
    ORDER BY btrim(sucursal), btrim(c1)
  ),
  orden AS (
    SELECT btrim(sucursal) AS sucursal, btrim(c1) AS ruta, btrim(c2) AS cliente,
           COALESCE(${txt('c3')}, '1') AS domicilio, min(c4) AS orden
    FROM kepler_ods.kdm_rutas2
    WHERE btrim(coalesce(c2,'')) <> ''
    GROUP BY 1, 2, 3, 4
  )
  SELECT
    w.tenant_id,
    p.sucursal, p.serie, p.folio, p.order_code, p.fecha, p.estatus, p.facturacion,
    p.cliente_code, p.destino_nombre,
    p.unidad, p.unidad_kepler,
    p.domicilio, p.domicilio_metodo,
    d.ruta_clave,
    r.nombre                         AS ruta_nombre,
    o.orden                          AS orden_visita,
    CASE WHEN p.cliente_code IS NULL THEN 'sin_cliente'
         WHEN d.cliente IS NULL      THEN 'sin_domicilio'
         WHEN d.ruta_clave IS NULL   THEN 'domicilio_sin_ruta'
         WHEN r.clave IS NULL        THEN 'ruta_fuera_de_catalogo'
         WHEN o.orden IS NULL        THEN 'cliente_sin_orden'
         ELSE 'domicilio' END        AS parada_metodo
  FROM ped p
  JOIN LATERAL (
    SELECT wh.tenant_id FROM commercial.warehouses wh
     WHERE wh.kepler_code = p.sucursal AND wh.deleted_at IS NULL
     ORDER BY wh.created_at, wh.id
     LIMIT 1
  ) w ON true
  LEFT JOIN dom   d ON d.sucursal = p.sucursal AND d.cliente = p.cliente_code AND d.domicilio = p.domicilio
  LEFT JOIN ruta  r ON r.sucursal = p.sucursal AND r.clave = d.ruta_clave
  LEFT JOIN orden o ON o.sucursal = p.sucursal AND o.ruta = d.ruta_clave
                   AND o.cliente = p.cliente_code AND o.domicilio = p.domicilio
`;

const COMENTARIO =
  'GP.ST.10 — Unidad y parada de cada pedido U-D-40 ANTES de embarcar: unidad = kdm1.c83 (D-T10; vacío o ceros = NULL, el Surtido de Kepler la pone en 0), domicilio = c115 → c85 → 1 (declarado en domicilio_metodo), ruta = kdudent.c13 → kdm_rutas, orden = kdm_rutas2.c4 (D-T11). parada_metodo dice por qué falta. Testigo: analytics.erp_shipment_stops.orden_visita de los ya embarcados. Derive-no-copy sobre kepler_ods; tenant por commercial.warehouses (security_invoker).';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
  await knex.raw(V_ORDER_STOPS);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);
  // dev_ro existe en prod (SEG.4) y no en todas las bases de desarrollo.
  await knex.raw(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
      EXECUTE 'GRANT SELECT ON ${VISTA} TO dev_ro';
    END IF; END $$`);
  await knex.raw(`COMMENT ON VIEW ${VISTA} IS '${COMENTARIO.replace(/'/g, "''")}'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
};
