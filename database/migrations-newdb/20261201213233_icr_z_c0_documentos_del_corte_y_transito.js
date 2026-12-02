'use strict';
/**
 * `[ICR.Z0.4]` — **Los documentos del corte**: `analytics.v_inventory_cut_documents`
 * (`derive-no-copy` sobre `kepler_ods.kdm1`, regla 1 / ADR-056).
 *
 * ── Para qué ─────────────────────────────────────────────────────────────────────────────────
 * Etapa 3 del plan `FASE_ICR_PLAN_CUADRE_A_CERO.md`: al fijar la hora de corte hay que saber, por
 * tipo de documento, **el último folio antes del corte y el primero después**, para que ningún
 * documento se cuente dos veces ni se pierda; y **qué traspasos van en camino** (no cuentan en
 * ninguna de las dos sucursales hasta que se reciben). Una vista no recibe parámetros, así que
 * expone UNA FILA POR DOCUMENTO VIVO que mueve inventario, con su momento de captura, y el
 * servicio pregunta con un `WHERE` simple:
 *
 *   -- último antes del corte, por tipo y serie (caja, en la venta POS)
 *   SELECT DISTINCT ON (doc_type, serie) doc_type, serie, folio, captured_at
 *     FROM analytics.v_inventory_cut_documents
 *    WHERE kepler_code = :suc AND captured_at < :corte AND document_date >= :corte::date - 31
 *    ORDER BY doc_type, serie, captured_at DESC, folio DESC;
 *   -- (el primero después: captured_at >= :corte, ASC)
 *
 *   -- tránsito AL CORTE (salió antes y no se había recibido): hacia :suc o desde :suc
 *   SELECT * FROM analytics.v_inventory_cut_documents
 *    WHERE doc_genre = 'U' AND doc_nature = 'D' AND doc_group = 41      -- deja usar el índice
 *      AND doc_class = 'traspaso_salida' AND (counterpart_kepler_code = :suc OR kepler_code = :suc)
 *      AND document_date >= :corte::date - 90 AND captured_at < :corte
 *      AND (first_receipt_captured_at IS NULL OR first_receipt_captured_at >= :corte);
 *
 * ⛔ Siempre con `kepler_code` (o la contraparte) **y** una cota de `document_date`: sin cota se
 * recorre toda la historia (714,807 documentos desde 2024-08 al medir).
 *
 * ── Qué es «documento que mueve inventario»: lo dice el KARDEX, no una lista a mano ──────────
 * Los doce tipos que aparecen en `kdij` (el kardex de Kepler) del almacén principal en TODO 2026,
 * medidos hoy, y ninguno más: venta POS `U-D-10` (y `U-D-9` ticket crédito, 7 en el año) · embarque
 * `U-D-41` · recepción de traspaso `U-A-50` · orden de entrada (compra física) `X-A-40` · devolución
 * de compra `X-D-40` · notas de crédito/devolución de cliente `U-A-21` y `U-A-25` · entrada/salida
 * por ajuste `N-A-20` / `N-D-5` · entrada/salida de inventario físico `N-A-30` / `N-D-30`.
 * La naturaleza decide la dirección: `A` = entrada, `D` = salida (en el kardex, 12 de 12 tipos así).
 *
 *  · **Vivo = `c43 <> 'C'`.** Testigo independiente, el kardex (90 días, 8 sucursales): de los
 *    documentos vivos de esos tipos (sin la venta POS) 1 embarque y 2 notas no tienen kardex; de los
 *    132 cancelados, 3 sí. En Yurécuaro (30 d) 4,946 de 4,946 tickets vivos tienen kardex.
 *  · ⚠️ Un tipo NUEVO que empiece a mover inventario no aparece aquí hasta agregarlo: el script de
 *    verificación compara la lista contra el kardex y lo dice.
 *
 * ── `captured_at`: el momento de CAPTURA (`c68` fecha + `c69` HH:MM), NO la fecha del documento ──
 *  · El kardex fecha con `c9` (la fecha del documento): en los 329 documentos de 90 días con
 *    `c68 <> c9`, el kardex usa `c9` en 329 de 329. Pero la existencia de `kdil` cambia cuando el
 *    documento SE CAPTURA. Un documento capturado después del corte con fecha anterior movió el libro
 *    DESPUÉS de la foto: es justo el caso «documento previo al corte que aparece después» de la
 *    etapa 6. Por eso se exponen las dos: `document_date` (`c9`) y `captured_at` (`c68 + c69`).
 *  · Testigo de que `captured_at` ordena como Kepler: con folio consecutivo por sucursal × caja, la
 *    venta POS de 30 días retrocede en **0 de 99,803** pares; las órdenes de entrada `X-A-40` de 90
 *    días, en **0 de 3,119** con `c68` contra **265** con `c9`. Embarques: 8 de 7,811; recepciones
 *    de traspaso: 2 de 3,162.
 *  · ⚠️ Precisión de **minuto** (`c69` es HH:MM): dos documentos del mismo minuto del corte no se
 *    distinguen por hora; se desempata por folio. Hora local de la sucursal (America/Mexico_City),
 *    `timestamp without time zone`. En los 714,807 documentos: 0 con `c68` NULL, 0 con `c69` fuera
 *    de formato, 0 con serie NULL, 0 con folio vacío.
 *
 * ── El tránsito: la liga embarque → recepción ya está VERIFICADA (no se inventa aquí) ────────
 * La misma llave de `[IC.26]` (`analytics.v_kepler_transfers_in_transit`, mig `20261111085104`) y
 * de `[DM.20]` (ERP_KEPLER.md §3.y): la recepción `U-A-50` en la sucursal destino apunta a su
 * embarque con `c37 = 41`, `c38` = serie y `c39` = folio, y declara el ORIGEN en `c10` (`TI###`).
 * El folio es por sucursal, así que la llave es **origen + destino + serie + folio**, nunca el folio
 * solo y nunca la fecha (el desfase embarque→recepción va de −2 a +63 días). Medido en IC.26: de
 * 2,391 recepciones, 2,389 casan con un embarque real de ese origen a ese destino; hoy, 3,168 de
 * 3,168 recepciones vivas de 90 días traen `c37 = 41` y un origen que `transfer_dest_map` resuelve.
 *  · `doc_class = 'traspaso_salida'` SÓLO cuando el destino (`c10` → `transfer_dest_map`) es OTRA
 *    sucursal con existencia (`kepler_code` de dos dígitos). La carga a camión es `carga_ruta`; lo
 *    demás (remisión de telemarketing, cliente) es `embarque`: sale, pero no está «en camino» a
 *    ninguna sucursal.
 *  · ⛔ Lo que NO afirma: que la mercancía llegó. `first_receipt_*` dice que existe una recepción
 *    viva que apunta al embarque. Si hay varias (recepción parcial), `receipt_count` lo dice y se
 *    toma la primera captura. Una recepción capturada ANTES que su embarque dejaría al embarque
 *    «recibido» desde su propia captura (DM.20 lo vio por FECHA de documento; por CAPTURA, medido
 *    hoy: 0 de 3,146 recibidos en 90 días).
 *  · Una recepción CANCELADA no recibe: no mueve kardex (de 132 documentos cancelados, 3 lo tienen).
 *  · Cruzado contra IC.26 (otra implementación) hoy, 60 días, por (destino, folio): de los 61 en
 *    camino hacia una sucursal, **60 coinciden**; el 61 (08 → CEDIS, `UD4102-0000824`) sólo lo ve esta
 *    vista porque su única recepción (`UA5001-0000018`) está CANCELADA y IC.26 no filtra canceladas.
 *    IC.26 publica además 320 «en camino» hacia RUTAS (`01-001`…), que nunca tienen `U-A-50`: aquí
 *    son `carga_ruta`, no tránsito. Las dos diferencias son de IC.26, no de esta vista.
 *
 * ── Medido con el SELECT de esta migración como subconsulta (sólo lectura, prod, 2026-12-01) ──
 *  (`database/scripts/icr/verifica-libro-y-documentos-del-corte.js`)
 *  · 30 días: 105,757 filas = 105,757 documentos vivos de la fuente = 105,757 `doc_label` distintos;
 *    0 sin clase, 0 sin hora. Control negativo: quitando un tipo, el control del `up` FALLA.
 *  · Kardex de 180 días contra la lista: 0 tipos que muevan inventario y falten.
 *  · Yurécuaro, corte 2026-12-01 00:00: último antes / primero después por tipo y serie en 77 / 64
 *    ms; tránsito al corte (2 entrantes de Morelia Abastos sin recibir, 2 salientes a Padre Hidalgo,
 *    2 que salieron antes y se recibieron después) en 54 ms con el filtro por los ejes crudos y
 *    1,855 ms sin él.
 *
 * ── Fuera, declarado ─────────────────────────────────────────────────────────────────────────
 *  · Los documentos de RUTA (`kdm1.c1 = '01-001'`…): sólo el almacén principal (`c1 = sucursal`),
 *    el mismo universo que `kdil` en `v_inventory_count_book`. Lo que una sucursal carga a sus
 *    camionetas sí está (`carga_ruta`), porque sale de su almacén.
 *  · Las sucursales sin almacén en `commercial.warehouses` (no hay `tenant_id` que darles).
 *
 * `commercial.warehouses` tiene RLS forzado → `security_invoker`, como las hermanas de ICR.
 * Sin tablas, sin filas, sin índices nuevos (usa `kdm1_pkey` por sucursal y
 * `ix_kdm1_recepcion_traspaso` para la recepción). Idempotente (`CREATE OR REPLACE VIEW`).
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'analytics.v_inventory_cut_documents';

/** HH:MM válido; si no, `captured_at` queda NULL (se declara, no se inventa la hora). */
const HORA = (a) => `CASE WHEN ${a}.c69 ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN ${a}.c68::date + ${a}.c69::time END`;

/** Los doce tipos del kardex (ver cabecera). */
const TIPOS = `(('U','D',10),('U','D',9),('U','D',41),('U','A',50),('X','A',40),('X','D',40),
                ('U','A',21),('U','A',25),('N','A',20),('N','D',5),('N','A',30),('N','D',30))`;

/** Destino del embarque = otra sucursal con existencia. */
const ES_TRASPASO = `(m.c2 = 'U' AND m.c3 = 'D' AND m.c4 = 41::numeric
                     AND cw.kepler_code ~ '^[0-9]{2}$' AND cw.kepler_code <> m.sucursal)`;

const SELECT_SQL = `
 SELECT w.tenant_id,
        w.id                                                     AS warehouse_id,
        m.sucursal                                               AS kepler_code,
        m.c2 || '-' || m.c3 || '-' || m.c4::int                  AS doc_type,
        -- los tres ejes crudos: filtrar por ellos deja al planeador usar los índices parciales de
        -- kdm1 (p. ej. ix_kdm1_venta_fecha, c2='U' AND c3='D'); doc_type/doc_class son expresiones.
        m.c2                                                     AS doc_genre,
        m.c3                                                     AS doc_nature,
        m.c4                                                     AS doc_group,
        m.c5::int                                                AS serie,
        btrim(m.c6)                                              AS folio,
        m.sucursal || m.c2 || m.c3 || m.c4::int || lpad(m.c5::int::text, 2, '0') || '-' || btrim(m.c6) AS doc_label,
        CASE
          WHEN m.c2 = 'U' AND m.c3 = 'D' AND m.c4 IN (10, 9)  THEN 'venta'
          WHEN ${ES_TRASPASO}                                  THEN 'traspaso_salida'
          WHEN m.c2 = 'U' AND m.c3 = 'D' AND m.c4 = 41 AND cw.code LIKE 'RUTA-%' THEN 'carga_ruta'
          WHEN m.c2 = 'U' AND m.c3 = 'D' AND m.c4 = 41         THEN 'embarque'
          WHEN m.c2 = 'U' AND m.c3 = 'A' AND m.c4 = 50         THEN 'traspaso_entrada'
          WHEN m.c2 = 'X' AND m.c3 = 'A' AND m.c4 = 40         THEN 'recepcion_compra'
          WHEN m.c2 = 'X' AND m.c3 = 'D' AND m.c4 = 40         THEN 'devolucion_a_proveedor'
          WHEN m.c2 = 'U' AND m.c3 = 'A' AND m.c4 IN (21, 25)  THEN 'devolucion_de_cliente'
          WHEN m.c2 = 'N' AND m.c4 = 30                        THEN 'inventario_fisico'
          WHEN m.c2 = 'N'                                      THEN 'ajuste'
        END                                                      AS doc_class,
        CASE m.c3 WHEN 'A' THEN 'entrada' ELSE 'salida' END      AS direction,
        m.c9::date                                               AS document_date,
        ${HORA('m')}                                             AS captured_at,
        btrim(coalesce(m.c43, ''))                               AS kepler_status,
        btrim(m.c10)                                             AS counterpart_code,
        cw.kepler_code                                           AS counterpart_kepler_code,
        cw.id                                                    AS counterpart_warehouse_id,
        -- la recepción de traspaso nombra a su embarque (en la sucursal de ORIGEN = contraparte)
        CASE WHEN m.c2 = 'U' AND m.c3 = 'A' AND m.c4 = 50 AND m.c37 = 41 THEN m.c38::int END   AS shipment_serie,
        CASE WHEN m.c2 = 'U' AND m.c3 = 'A' AND m.c4 = 50 AND m.c37 = 41 THEN btrim(m.c39) END AS shipment_folio,
        -- y el embarque a otra sucursal, a su recepción (en la sucursal DESTINO = contraparte)
        CASE WHEN ${ES_TRASPASO} THEN rec.n END                  AS receipt_count,
        CASE WHEN ${ES_TRASPASO} THEN rec.folio END              AS first_receipt_folio,
        CASE WHEN ${ES_TRASPASO} THEN rec.capturada END          AS first_receipt_captured_at,
        CASE WHEN ${ES_TRASPASO} THEN rec.fecha END              AS first_receipt_document_date
   FROM kepler_ods.kdm1 m
   JOIN commercial.warehouses w
     ON w.kepler_code = m.sucursal AND w.deleted_at IS NULL
   LEFT JOIN analytics.transfer_dest_map dm
     ON m.c2 = 'U' AND m.c4 IN (41, 50) AND dm.tenant_id = w.tenant_id AND dm.dest_code = btrim(m.c10)
   LEFT JOIN commercial.warehouses cw
     ON cw.id = dm.warehouse_id AND cw.deleted_at IS NULL
   LEFT JOIN LATERAL (
     SELECT count(*)::int                                        AS n,
            min(btrim(r.c6))                                     AS folio,
            min(${HORA('r')})                                    AS capturada,
            min(r.c9::date)                                      AS fecha
       FROM kepler_ods.kdm1 r
       JOIN analytics.transfer_dest_map om
         ON om.tenant_id = w.tenant_id AND om.dest_code = btrim(r.c10)
       JOIN commercial.warehouses ow
         ON ow.id = om.warehouse_id AND ow.deleted_at IS NULL AND ow.kepler_code = m.sucursal
      WHERE ${ES_TRASPASO}
        AND btrim(r.sucursal) = cw.kepler_code
        AND btrim(r.c39) = btrim(m.c6)
        AND r.c2 = 'U' AND r.c3 = 'A' AND r.c4 = 50::numeric
        AND r.c1 = r.sucursal
        AND r.c37 = 41::numeric AND r.c38 = m.c5
        AND btrim(coalesce(r.c43, '')) <> 'C'
   ) rec ON true
  WHERE m.c1 = m.sucursal
    AND btrim(coalesce(m.c43, '')) <> 'C'
    AND (m.c2, m.c3, m.c4) IN ${TIPOS}`;

exports.VISTA = VISTA;
exports.SELECT_SQL = SELECT_SQL;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SET LOCAL statement_timeout = '180s'`);

  // `kepler_ods.*` lo crea la ingesta, no una migración: sin moldes la vista no compila (base de
  // pruebas vacía). Se omite CON aviso, como `[IC.26]`.
  const [{ ok }] = (
    await knex.raw(`SELECT (to_regclass('kepler_ods.kdm1') IS NOT NULL
                        AND to_regclass('analytics.transfer_dest_map') IS NOT NULL) AS ok`)
  ).rows;
  if (!ok) {
    // eslint-disable-next-line no-console
    console.log(`  ⚠ [ICR.Z0.4] falta kepler_ods.kdm1 o analytics.transfer_dest_map — ${VISTA} omitida`);
    return;
  }

  await knex.raw(`CREATE OR REPLACE VIEW ${VISTA} WITH (security_invoker = true) AS ${SELECT_SQL}`);
  await knex.raw(`COMMENT ON VIEW ${VISTA} IS
    '[ICR.Z0.4] Documentos del corte: una fila por documento VIVO (c43<>C) del almacen principal que mueve inventario segun el kardex (12 tipos: U-D-10/9, U-D-41, U-A-50, X-A-40, X-D-40, U-A-21/25, N-A-20, N-D-5, N-A-30, N-D-30). captured_at = c68 + c69 (captura, minuto, hora local) ordena como el folio; document_date = c9 (la del kardex). traspaso_salida (embarque a otra sucursal) trae su primera recepcion U-A-50 por la llave verificada de IC.26 (origen+destino+serie+folio). Filtrar SIEMPRE por sucursal y cota de document_date. derive-no-copy.'`);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);
  await knex.raw(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
    EXECUTE 'GRANT SELECT ON ${VISTA} TO dev_ro'; END IF; END $$`);

  const [{ opts }] = (
    await knex.raw(`SELECT array_to_string(reloptions, ',') AS opts FROM pg_class WHERE oid = '${VISTA}'::regclass`)
  ).rows;
  if (!opts || !opts.includes('security_invoker=true')) {
    throw new Error(`[ICR.Z0.4] ${VISTA} quedó sin security_invoker`);
  }

  // Control acotado (30 días): la vista no pierde ni duplica documentos contra su fuente, y todo
  // documento tiene clase y momento de captura. Si no, la migración FALLA.
  const [c] = (
    await knex.raw(`
      SELECT (SELECT count(*)::int FROM ${VISTA} v WHERE v.document_date >= current_date - 30)              AS vista,
             (SELECT count(DISTINCT (doc_label))::int FROM ${VISTA} v WHERE v.document_date >= current_date - 30) AS llaves,
             (SELECT count(*)::int FROM kepler_ods.kdm1 m
                JOIN commercial.warehouses w ON w.kepler_code = m.sucursal AND w.deleted_at IS NULL
               WHERE m.c1 = m.sucursal AND btrim(coalesce(m.c43, '')) <> 'C'
                 AND (m.c2, m.c3, m.c4) IN ${TIPOS} AND m.c9::date >= current_date - 30)                   AS fuente,
             (SELECT count(*)::int FROM ${VISTA} v WHERE v.document_date >= current_date - 30
                 AND (v.doc_class IS NULL OR v.captured_at IS NULL))                                       AS sin_clase_u_hora`)
  ).rows;
  if (c.vista !== c.fuente || c.llaves !== c.vista || c.sin_clase_u_hora > 0) {
    throw new Error(`[ICR.Z0.4] la vista no cuadra con kdm1 (30 d): ${JSON.stringify(c)}`);
  }
  // eslint-disable-next-line no-console
  console.log(`  ✓ [ICR.Z0.4] ${VISTA} (security_invoker) · ${c.vista} documentos en 30 días = su fuente`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la vista es nueva y nada dependía de ella antes. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
};
