'use strict';
/**
 * `[EMB.MAS-AYUDANTES]` — «Cierre y pago» del embarque también lista a los ayudantes 3 a 6.
 *
 * ── Qué hace ────────────────────────────────────────────────────────────────────────────────
 * Redefine `logistics.v_trip_pay_items` (nació en 20261012084447_emb_pago_por_viaje_cierre) para que,
 * además del chofer y de los ayudantes 1 y 2, dé un renglón de rol 'ayudante' por cada elemento de
 * `logistics.delivery_guides.extra_helpers` (la columna de 20261230144108_emb_mas_ayudantes), en su orden:
 *   · comisión: la `commission` del elemento (la API la escribe como número; un texto con número también vale);
 *   · viático:  `per_diem_breakdown` con la llave de su lugar (`helper3`…`helper6`), las mismas llaves que lee
 *               el reporte de Pagos de viaje (`viatico_helper3`… en trip-closure.service.ts).
 *
 * ── Por qué ─────────────────────────────────────────────────────────────────────────────────
 * La pestaña «Cierre y pago» del embarque —la que abre por omisión— pinta «Lo que se libera por persona»
 * con esta vista, vía `TripClosureService.cierre()`. Sin esta migración, un viaje con más de dos ayudantes
 * sale ahí sin los extras (ni su comisión ni su viático, y sin aviso), y la página contradice a Pagos de
 * viaje › Por persona, que sí los lista y les paga.
 * ⚠️ El pago real NO sale de esta vista: el vale se arma con el reporte de Pagos de viaje
 * (`solicitudesDelReporte`). Esta vista sólo dice qué tiene cada persona por viaje y si ya se liberó.
 *
 * ── Cómo ────────────────────────────────────────────────────────────────────────────────────
 *  · CREATE OR REPLACE con EXACTAMENTE las mismas columnas (nombre, tipo y orden): Postgres conserva el
 *    mismo objeto, y con él sus GRANT. Borrarla y volver a crearla los perdería.
 *  · Un dato raro en `extra_helpers` no tumba la vista entera: un `driver_id` sin forma de uuid queda fuera,
 *    una `commission` que no es número no da renglón de comisión, y jsonb_array_elements sólo recibe un
 *    arreglo. El viático se lee igual que el de los ayudantes 1 y 2, y que en el reporte.
 *  · Lee `extra_helpers`: su `up` va después del de 20261230144108 (sin la columna se niega y dice qué falta)
 *    y su `down` antes (knex revierte en ese orden).
 *  · Ningún signo de interrogación en el SQL: knex lo toma por parámetro aunque vaya entre comillas
 *    (GOTCHAS §5).
 *
 * ── Entrega ─────────────────────────────────────────────────────────────────────────────────
 * En prod, una por una, después de 20261230144108. El código que cambia este PR nombra la vista, así que la
 * compuerta del despliegue la va a pedir aplicada. Toma un candado breve sobre la vista: con lock_timeout de
 * 5 s, si no lo consigue falla en vez de hacer fila.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'logistics.v_trip_pay_items';

/** Hasta el ayudante 2: los tres renglones de siempre, tal cual 20261012084447. */
const HASTA_EL_AYUDANTE_2 = `
  CREATE OR REPLACE VIEW logistics.v_trip_pay_items WITH (security_invoker = true) AS
  WITH personas AS (
    SELECT t.*, x.rol, x.driver_id, x.comision, x.viatico
      FROM logistics.v_trip_state t
      JOIN logistics.delivery_guides g ON g.tenant_id = t.tenant_id AND g.id = t.guide_id
      CROSS JOIN LATERAL (VALUES
        ('chofer',   g.driver_id,  g.driver_commission,  NULLIF(g.per_diem_breakdown -> 'driver'  ->> 'subtotal','')::numeric),
        ('ayudante', g.helper1_id, g.helper1_commission, NULLIF(g.per_diem_breakdown -> 'helper1' ->> 'subtotal','')::numeric),
        ('ayudante', g.helper2_id, g.helper2_commission, NULLIF(g.per_diem_breakdown -> 'helper2' ->> 'subtotal','')::numeric)`;

/**
 * `[EMB.MAS-AYUDANTES]` Los ayudantes 3 a 6: un renglón por elemento de `extra_helpers`, en su orden
 * (`ord` 1 → helper3 … 4 → helper6, el CHECK topa en 4).
 */
const AYUDANTES_3_A_6 = `
      UNION ALL
      SELECT 'ayudante',
             CASE WHEN btrim(e.elem ->> 'driver_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  THEN btrim(e.elem ->> 'driver_id')::uuid END,
             CASE WHEN btrim(e.elem ->> 'commission') ~ '^[-+]{0,1}[0-9]+([.][0-9]+){0,1}$'
                  THEN btrim(e.elem ->> 'commission')::numeric END,
             NULLIF(g.per_diem_breakdown -> ('helper' || (e.ord + 2)::text) ->> 'subtotal','')::numeric
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(g.extra_helpers) = 'array' THEN g.extra_helpers ELSE '[]'::jsonb END)
             WITH ORDINALITY AS e(elem, ord)`;

/** El resto, sin cambios: cierra la lista de personas y arma los renglones (comisión, viático y maniobra de carga). */
const DE_LAS_PERSONAS_A_LOS_RENGLONES = `
      ) AS x(rol, driver_id, comision, viatico)
     WHERE x.driver_id IS NOT NULL
  ),
  items AS (
    SELECT tenant_id, 'guia'::text AS source, guide_id AS source_id, shipment_id, shipment_folio,
           kepler_sucursal, kepler_guia, shipment_date, guide_number, driver_id, rol,
           'comision'::text AS concept, round(comision, 2) AS amount, estado_viaje,
           paradas, paradas_cerradas, paradas_con_diferencia, paradas_pendientes
      FROM personas WHERE COALESCE(comision, 0) > 0
    UNION ALL
    SELECT tenant_id, 'guia', guide_id, shipment_id, shipment_folio,
           kepler_sucursal, kepler_guia, shipment_date, guide_number, driver_id, rol,
           'viatico', round(viatico, 2), estado_viaje,
           paradas, paradas_cerradas, paradas_con_diferencia, paradas_pendientes
      FROM personas WHERE COALESCE(viatico, 0) > 0
    UNION ALL
    SELECT ld.tenant_id, 'carga', ld.id, ld.shipment_id, s.folio,
           s.kepler_sucursal, s.kepler_guia, s.shipment_date, NULL, ld.driver_id, 'cargador',
           'maniobra_carga', round(ld.rate, 2),
           CASE WHEN s.status = 'cancelado' THEN 'cancelado'
                WHEN s.kepler_guia IS NOT NULL OR s.status <> 'programado' THEN 'cargado'
                ELSE 'sin_salida' END,
           NULL, NULL, NULL, NULL
      FROM logistics.load_details ld
      JOIN logistics.shipments s ON s.tenant_id = ld.tenant_id AND s.id = ld.shipment_id
     WHERE s.deleted_at IS NULL AND COALESCE(ld.rate, 0) > 0
  )
  SELECT
    i.*,
    d.full_name AS persona,
    (i.estado_viaje IN ('cerrado','cerrado_con_diferencia','cargado')) AS liberado,
    CASE i.estado_viaje
      WHEN 'cerrado'                THEN 'Viaje cerrado'
      WHEN 'cerrado_con_diferencia' THEN 'Viaje cerrado; una parada con diferencia (no frena el pago)'
      WHEN 'cargado'                THEN 'Carga registrada en Kepler'
      WHEN 'abierto'                THEN 'Faltan paradas por cerrar'
      WHEN 'guia_incompleta'        THEN 'La guía no está completa'
      WHEN 'sin_paradas'            THEN 'La guía no tiene paradas'
      WHEN 'sin_salida'             THEN 'El embarque todavía no sale'
      WHEN 'cancelado'              THEN 'Viaje cancelado'
      ELSE i.estado_viaje END       AS motivo,
    pl.expense_proof_id,
    ep.status                       AS vale_status,
    ep.folio_solicitud              AS vale_folio,
    (pl.id IS NOT NULL AND COALESCE(ep.status,'') <> 'rechazada') AS en_vale
  FROM items i
  JOIN logistics.drivers d ON d.tenant_id = i.tenant_id AND d.id = i.driver_id
  LEFT JOIN finance.trip_pay_lines pl
         ON pl.tenant_id = i.tenant_id AND pl.source = i.source AND pl.source_id = i.source_id
        AND pl.driver_id = i.driver_id AND pl.concept = i.concept AND pl.vigente
  LEFT JOIN finance.expense_proofs ep ON ep.id = pl.expense_proof_id
`;

/** La de 20261012084447 (su V_PAY_ITEMS), con CREATE OR REPLACE en vez de CREATE: la regresa el `down`. */
const VISTA_ORIGINAL = HASTA_EL_AYUDANTE_2 + DE_LAS_PERSONAS_A_LOS_RENGLONES;
/** La misma, más los ayudantes 3 a 6. Las columnas no cambian: sólo entran renglones a `personas`. */
const VISTA_CON_AYUDANTES_EXTRA = HASTA_EL_AYUDANTE_2 + AYUDANTES_3_A_6 + DE_LAS_PERSONAS_A_LOS_RENGLONES;

/** El COMMENT que le puso 20261012084447, letra por letra. */
const COMENTARIO_ORIGINAL =
  'EMB.26/EMB.29 — Lo que cada persona tiene por viaje (comisión 075, viático 128) o por carga (maniobra 186), si ya se liberó y si ya está en un vale de Gastos. Montos calculados en la guía (EMB.19/22) y en la carga (tarifa_maniobra_carga).';
const COMENTARIO = `${COMENTARIO_ORIGINAL} [EMB.MAS-AYUDANTES] Los ayudantes 3 a 6 salen de delivery_guides.extra_helpers, en su orden: su comisión del elemento y su viático de per_diem_breakdown (helper3 a helper6), igual que los ayudantes 1 y 2. La lee «Cierre y pago» del embarque; lo que se paga sale del reporte de Pagos de viaje.`;

/** Lo que tiene que existir antes: la vista que se redefine y la columna que la nueva lee. */
async function loQueYaExiste(knex) {
  const { rows } = await knex.raw(`
    SELECT to_regclass('logistics.v_trip_pay_items') IS NOT NULL AS vista,
           EXISTS (SELECT 1 FROM pg_attribute
                    WHERE attrelid = to_regclass('logistics.delivery_guides')
                      AND attname = 'extra_helpers' AND NOT attisdropped) AS columna`);
  return rows[0];
}

async function comentar(knex, texto) {
  await knex.raw(`COMMENT ON VIEW ${VISTA} IS '${texto.replace(/'/g, "''")}'`);
}

/** Lectura, igual que `grantLectura` de 20261012084447: app_runtime, y dev_ro donde exista. */
async function grantLectura(knex) {
  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);
  await knex.raw(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
      EXECUTE 'GRANT SELECT ON ${VISTA} TO dev_ro';
    END IF; END $$`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const hay = await loQueYaExiste(knex);
  if (!hay.columna) {
    throw new Error('[EMB.MAS-AYUDANTES] Falta logistics.delivery_guides.extra_helpers: aplica antes 20261230144108_emb_mas_ayudantes.js, porque esta vista la lee.');
  }
  if (!hay.vista) {
    throw new Error('[EMB.MAS-AYUDANTES] Falta logistics.v_trip_pay_items: aplica antes 20261012084447_emb_pago_por_viaje_cierre.js; esta migración sólo la redefine.');
  }
  await knex.raw(VISTA_CON_AYUDANTES_EXTRA);
  await comentar(knex, COMENTARIO);
  await grantLectura(knex);
};

/**
 * Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más: la definición y el COMMENT de 20261012084447.
 * Los GRANT no se tocan: son los de 20261012084447 (`grantLectura`), y el `up` sólo los reafirma.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await loQueYaExiste(knex)).vista) return;
  await knex.raw(VISTA_ORIGINAL);
  await comentar(knex, COMENTARIO_ORIGINAL);
};

// La prueba contra base (database/tests/test-newdb-emb-mas-ayudantes.js) coteja VISTA_ORIGINAL con el texto
// de 20261012084447, leído de su archivo.
exports.VISTA_ORIGINAL = VISTA_ORIGINAL;
exports.VISTA_CON_AYUDANTES_EXTRA = VISTA_CON_AYUDANTES_EXTRA;
