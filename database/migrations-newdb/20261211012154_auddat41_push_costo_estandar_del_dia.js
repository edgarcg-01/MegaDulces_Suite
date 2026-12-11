'use strict';
/**
 * `[AUD-DAT.43]` R1 — **La venta de camionetas (push) lleva el costo estándar DEL DÍA en que se vendió.**
 *
 * ── Por qué ─────────────────────────────────────────────────────────────────────────────────
 * «Venta al detalle» publicaba el margen sobre el 16.7 % de la venta de ruta: el push llegaba con
 * `costo NULL` / `sin_dato_en_la_fuente` (63 % de la venta de los últimos 30 días). Pero el dato
 * ya está en la Suite: `route_push_lines` trae `unidad` en el 100 % de los renglones y
 * `analytics.product_cost_history` guarda el costo estándar por sucursal, SKU y unidad, con el día
 * desde el que vale (cron nocturno, desde el 2026-10-17). Decisión D1 de la ficha, propuesta por
 * Francisco y validada por Edgar el 2026-12-11: costo estándar del día, el embarque de testigo.
 *
 * ── Lo medido antes (pg-prod, sólo lectura, sid 7688376744939610156, 2026-12-11) ─────────────
 *  · Push 12-nov → 11-dic: 46,325 renglones; con la sucursal emisora de la ruta
 *    (`mv_rd_route_identity.suc_emisor`: 01 y 06) la historia cubre el 100 % del importe.
 *  · Testigo: el costo del embarque (`v_rd_commission_cogs.cogs_ruta`, el de las comisiones)
 *    difiere 0.03 % de la suma, y los dos dan el mismo margen sobre el subtotal.
 *  · Unidades: sólo el 0.007 % del importe queda con un costo > 120 % o < 40 % del subtotal: no se
 *    mezcla caja con pieza (la historia se une por sku Y unidad, nunca sólo por sku).
 *
 * ── Lo que hace ─────────────────────────────────────────────────────────────────────────────
 *  `v_rd_route_daily`, rama push:
 *    costo        = Σ cantidad × costo estándar vigente ESE día (sucursal emisora, sku, unidad)
 *    costo_status = `estandar_del_dia`             todos los renglones tienen costo
 *                   `estandar_del_dia_incompleto`  alguno no (el costo es parcial: se declara)
 *                   `sin_dato_en_la_fuente`        ninguno (p. ej. antes del 17-oct): costo NULL
 *  Vecinal y Wincaja quedan EXACTAMENTE iguales (D3: las comisiones vecinales siguen con el
 *  estándar de hoy). Mismas columnas, mismo orden y tipos: dependen de esta vista
 *  `mv_rd_route_daily_200d`, `v_rd_route_daily_rapido`, `v_rd_commission_universe`,
 *  `v_rd_period_summary` y `v_caja_ingreso_ruta_candidatos`.
 *
 *  ⚠️ Las comisiones NO leen el costo push: `v_rd_commission_sales` sólo suma el de `wincaja` y
 *     el de `kepler_vecinal`, y el motor usa el del embarque. Lo prueba
 *     `test-newdb-auddat41-push-costo-del-dia.js`.
 *  ⚠️ La matview `mv_rd_route_daily_200d` toma el costo en su refresco de 30 min (corre como su
 *     dueño, superusuario: el RLS forzado de `product_cost_history` no la deja en blanco).
 *  ⚠️ Una consulta EN VIVO de la vista con un rol de la app ve la historia de SU tenant
 *     (`security_invoker` + RLS), que es la misma que la de la fila: el join es por `tenant_id`.
 *
 * ── Lo que cuesta (copia local a la escala de prod: 337 mil filas de historia, 180 mil de push) ──
 *  El costo se busca con un LATERAL por la llave primaria de la historia (`valid_from <= día`,
 *  `LIMIT 1`): unos 3 µs por renglón. Mediana de 3, base caliente, vista de hoy → ésta:
 *    · Caja, detalle de una ruta-día           114 → 114 ms
 *    · Caja, una semana de rutas                29 →  47 ms
 *    · Cuadre, push de 30 días                  34 → 150 ms (120 sin JIT)
 *    · Metas, venta por ruta del mes            22 →  51 ms
 *    · 200 días (el refresco de la matview)    262 → 820 ms sin JIT; con JIT 2.5 s, de ellos 1.7 s compilando
 *  La primera forma, una ventana lead() sobre TODA la historia, ponía el detalle de Caja en 449 ms:
 *  Postgres no empuja el filtro de la ruta dentro de una ventana. El refresco de la matview lo anota
 *  `analytics-refresh.service.ts` en 16 s; cada refresco deja su duración en `analytics.mv_refresh_stamps`.
 *
 * Idempotente (CREATE OR REPLACE). `down` restaura la definición de `20261104124524` tal cual.
 *
 * @param { import("knex").Knex } knex
 */

// Sin `?` en el patrón: knex lo tomaría por un parámetro.
const COSTO_VALIDO = `btrim(COALESCE(k.c77, '')) ~ '^[0-9]+([.][0-9]+){0,1}$'`;

const CTES_COMUNES = `
 WITH tasa AS (
         SELECT btrim(k.c1) AS articulo,
            abs(COALESCE(k.c18, 0::numeric)) AS iva_pct,
            abs(COALESCE(k.c19, 0::numeric)) AS ieps_pct
           FROM kepler_ods.kdii k
          WHERE k.sucursal = '00'
        ), tasa_cualquiera AS (
         SELECT DISTINCT ON (btrim(k.c1)) btrim(k.c1) AS articulo,
            abs(COALESCE(k.c18, 0::numeric)) AS iva_pct,
            abs(COALESCE(k.c19, 0::numeric)) AS ieps_pct
           FROM kepler_ods.kdii k
          ORDER BY btrim(k.c1), (k.sucursal = '00') DESC, k.sucursal
        ), costo_std AS (
         SELECT btrim(k.c1) AS articulo,
            btrim(k.c77)::numeric AS costo_u
           FROM kepler_ods.kdii k
          WHERE k.sucursal = '00' AND ${COSTO_VALIDO} AND btrim(k.c77)::numeric > 0
        )`;

const SUBTOTAL_VENTA = `
    round(sum(
        CASE
            WHEN sl.source = 'push'::text THEN sl.importe / ((1::numeric + t.ieps_pct / 100.0) * (1::numeric + t.iva_pct / 100.0))
            WHEN sl.source = 'kepler_vecinal'::text THEN sl.importe / ((1::numeric + tv.ieps_pct / 100.0) * (1::numeric + tv.iva_pct / 100.0))
            ELSE sl.importe
        END), 2) AS subtotal,
        CASE
            WHEN sl.source = 'push'::text THEN
              CASE WHEN bool_and(t.articulo IS NOT NULL) THEN 'derivado_tasa_kepler'::text
                   ELSE 'derivado_tasa_kepler_incompleto'::text END
            WHEN sl.source = 'kepler_vecinal'::text THEN
              CASE WHEN bool_and(tv.articulo IS NOT NULL) THEN 'derivado_tasa_kepler'::text
                   ELSE 'derivado_tasa_kepler_incompleto'::text END
            ELSE 'erp'::text
        END AS subtotal_origen,
    round(sum(
        CASE
            WHEN sl.source = ANY (ARRAY['push'::text, 'kepler_vecinal'::text]) THEN sl.importe
            ELSE sl.importe * (1::numeric + COALESCE(sl.iva, 0::numeric) / 100.0 + COALESCE(sl.ieps, 0::numeric) / 100.0)
        END), 2) AS venta,
        CASE
            WHEN sl.source = ANY (ARRAY['push'::text, 'kepler_vecinal'::text]) THEN 'erp'::text
            ELSE 'derivado_tasa_linea'::text
        END AS venta_origen,`;

const VISTA_DIARIA = `
CREATE OR REPLACE VIEW analytics.v_rd_route_daily AS ${CTES_COMUNES}
 SELECT sl.tenant_id,
    sl.source_branch AS route_code,
    sl.business_date,
    sl.source,${SUBTOTAL_VENTA}
        CASE
            WHEN sl.source = 'push'::text THEN round(sum(sl.qty * cd.costo_u), 2)
            WHEN sl.source = 'kepler_vecinal'::text THEN round(sum(sl.qty * cs.costo_u), 2)
            ELSE round(sum(sl.costo), 2)
        END AS costo,
        CASE
            WHEN sl.source = 'push'::text THEN
              CASE WHEN bool_and(cd.costo_u IS NOT NULL) THEN 'estandar_del_dia'::text
                   WHEN bool_or(cd.costo_u IS NOT NULL) THEN 'estandar_del_dia_incompleto'::text
                   ELSE 'sin_dato_en_la_fuente'::text END
            WHEN sl.source = 'kepler_vecinal'::text THEN
              CASE WHEN bool_and(cs.articulo IS NOT NULL) THEN 'estandar_kepler_hoy'::text
                   ELSE 'estandar_kepler_incompleto'::text END
            ELSE 'erp_reexpresado_cada_corrida'::text
        END AS costo_status,
    count(*)::integer AS lineas,
    count(DISTINCT sl.consecutivo)::integer AS tickets
   FROM analytics.v_route_sales_lines sl
     LEFT JOIN tasa t ON t.articulo = btrim(sl.sku)
     LEFT JOIN tasa_cualquiera tv ON sl.source = 'kepler_vecinal'::text AND tv.articulo = btrim(sl.sku)
     LEFT JOIN costo_std cs ON sl.source = 'kepler_vecinal'::text AND cs.articulo = btrim(sl.sku)
     LEFT JOIN analytics.mv_rd_route_identity ri ON sl.source = 'push'::text
          AND ri.tenant_id = sl.tenant_id AND ri.route_no = sl.source_branch
     LEFT JOIN LATERAL (
         -- [AUD-DAT.43] La historia trae una fila SOLO cuando el costo cambia: vale el último cambio
         -- en o antes del día vendido, de la sucursal emisora, el sku y la unidad. Una búsqueda por la
         -- llave primaria por renglón; una ventana lead() sobre toda la historia hacía la lectura en
         -- vivo de 4 a 9 veces más lenta (medido en una copia a la escala de prod).
         SELECT h.costo_sin_impuesto AS costo_u
           FROM analytics.product_cost_history h
          WHERE sl.source = 'push'::text
            AND h.tenant_id = sl.tenant_id AND h.sucursal = ri.suc_emisor
            AND h.sku = btrim(sl.sku) AND h.unidad = sl.unidad
            AND h.valid_from <= sl.business_date
          ORDER BY h.valid_from DESC
          LIMIT 1
        ) cd ON true
  GROUP BY sl.tenant_id, sl.source_branch, sl.business_date, sl.source`;

/** `[RD.103.2]` `20261104124524`, tal cual: la restaura el down. */
const VISTA_DIARIA_ANTES = `
CREATE OR REPLACE VIEW analytics.v_rd_route_daily AS ${CTES_COMUNES}
 SELECT sl.tenant_id,
    sl.source_branch AS route_code,
    sl.business_date,
    sl.source,${SUBTOTAL_VENTA}
        CASE
            WHEN sl.source = 'push'::text THEN NULL::numeric
            WHEN sl.source = 'kepler_vecinal'::text THEN round(sum(sl.qty * cs.costo_u), 2)
            ELSE round(sum(sl.costo), 2)
        END AS costo,
        CASE
            WHEN sl.source = 'push'::text THEN 'sin_dato_en_la_fuente'::text
            WHEN sl.source = 'kepler_vecinal'::text THEN
              CASE WHEN bool_and(cs.articulo IS NOT NULL) THEN 'estandar_kepler_hoy'::text
                   ELSE 'estandar_kepler_incompleto'::text END
            ELSE 'erp_reexpresado_cada_corrida'::text
        END AS costo_status,
    count(*)::integer AS lineas,
    count(DISTINCT sl.consecutivo)::integer AS tickets
   FROM analytics.v_route_sales_lines sl
     LEFT JOIN tasa t ON t.articulo = btrim(sl.sku)
     LEFT JOIN tasa_cualquiera tv ON sl.source = 'kepler_vecinal'::text AND tv.articulo = btrim(sl.sku)
     LEFT JOIN costo_std cs ON sl.source = 'kepler_vecinal'::text AND cs.articulo = btrim(sl.sku)
  GROUP BY sl.tenant_id, sl.source_branch, sl.business_date, sl.source`;

const COMENTARIO = `'RD.2 / RD.95 / RD.103 / AUD-DAT.43 - venta por ruta y dia. Push y vecinal (kepler_vecinal): subtotal derivado con la tasa de KEPLER (kdii.c18/c19; IEPS sobre la base, IVA sobre base+IEPS); la vecinal toma 00 y si falta, otra sucursal. Costo push (AUD-DAT.43) = cantidad x costo estandar vigente ESE dia (product_cost_history de la sucursal emisora de la ruta, por sku y unidad; desde 2026-10-17): estandar_del_dia / _incompleto / sin_dato_en_la_fuente; testigo: costo del embarque, 0.03 % el 2026-12-11. Costo vecinal (RD.103.2) = cantidad x kdii.c77 de 00, costo estandar de HOY (costo_status estandar_kepler_hoy / _incompleto); medido contra el libro de Comercial: error mediano 0.51 %, 18 de 27 dias dentro de +-1 %.'`;
const COMENTARIO_ANTES = `'RD.2 / RD.95 / RD.103 - venta por ruta y dia. Push y vecinal (kepler_vecinal): subtotal derivado con la tasa de KEPLER (kdii.c18/c19; IEPS sobre la base, IVA sobre base+IEPS); la vecinal toma 00 y si falta, otra sucursal. Costo vecinal (RD.103.2) = cantidad x kdii.c77 de 00, costo estandar de HOY (costo_status estandar_kepler_hoy / _incompleto); medido contra el libro de Comercial: error mediano 0.51 %, 18 de 27 dias dentro de +-1 %.'`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(VISTA_DIARIA);
  // ADR-057: el CREATE OR REPLACE pierde security_invoker; el GRANT se repite por si acaso.
  await knex.raw(`ALTER VIEW analytics.v_rd_route_daily SET (security_invoker = true)`);
  await knex.raw(`GRANT SELECT ON analytics.v_rd_route_daily TO app_runtime`);
  await knex.raw(`COMMENT ON VIEW analytics.v_rd_route_daily IS ${COMENTARIO}`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la vista vuelve a dar el push sin costo. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(VISTA_DIARIA_ANTES);
  await knex.raw(`ALTER VIEW analytics.v_rd_route_daily SET (security_invoker = true)`);
  await knex.raw(`GRANT SELECT ON analytics.v_rd_route_daily TO app_runtime`);
  await knex.raw(`COMMENT ON VIEW analytics.v_rd_route_daily IS ${COMENTARIO_ANTES}`);
};

exports.VISTA_DIARIA = VISTA_DIARIA;
exports.VISTA_DIARIA_ANTES = VISTA_DIARIA_ANTES;
