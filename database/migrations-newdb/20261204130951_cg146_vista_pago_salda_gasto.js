'use strict';
/**
 * `[CG.146]` — **Qué gasto pagó cada salida de efectivo**: la liga que une el libro de Caja
 * General (`/finanzas/caja-general`) con el trámite del gasto (`/finanzas/gastos`).
 *
 * ── El hueco, medido contra prod el 2026-12-04 (sólo lectura) ───────────────────────────────
 *
 * Las dos pantallas ya se tocan por tres costuras (la cola `[CG.145]`, la hoja de zona y el
 * autollenado), pero **ninguna guarda con qué gasto se fue el efectivo**:
 *
 *  · De los pagos en efectivo que saldan un gasto `XA1001` en 60 días, **538 de 670 YA están en
 *    el libro** ($3.04 M de $3.46 M). O sea el dinero SÍ se captura — entra por la bandeja de
 *    pagables, rotulado `origen_tipo = 'pago_proveedor'`.
 *  · Lo que el libro guarda es la llave del PAGO (`NN|X-D-26|folio|0011`), nunca la del GASTO
 *    (`NN|XA1001|folio`). Por eso el expediente del gasto no puede decir con qué billetes salió,
 *    ni «Por pagar» puede decir que ya se pagó en caja.
 *  · El dato existe en Kepler desde siempre: `kdxf` dice qué documento salda a qué otro. Esta
 *    vista sólo le pone nombre. **Cero importers, cero tablas, cero escrituras** (regla 1).
 *
 * ── Lo que la vista NO hace, a propósito ────────────────────────────────────────────────────
 *
 * ⛔ **No lee `finance.cash_ledger`.** Una vista sobre una tabla con RLS corre con los permisos
 * de SU DUEÑO, no de quien consulta: si el dueño es `postgres`, devuelve las filas de todos los
 * tenants y el filtro de la pantalla no se entera. El cruce con el libro se hace en el servicio,
 * dentro de `TenantKnexService`, que corre con el rol de la app y su `app.tenant_id`.
 *
 * ⛔ **No se acota a la cuenta `0011`.** El mismo hecho —este pago saldó este gasto— sirve para
 * los pagos por banco del Calendario. Acotarla al efectivo sería meter en el dato una pregunta
 * que es de quien lo consume.
 *
 * ⛔ **No agrega.** Un pago puede saldar VARIOS gastos: medido, 563 de 652 renglones del libro
 * saldan uno, y 89 saldan entre 2 y 9. Una fila por aplicación; quien quiera el total, que sume.
 *
 * ── Medido con esta definición exacta, contra prod ──────────────────────────────────────────
 *  · La vista entera: **24,827 filas, 43 ms** (2025-11-21 → 2026-12-10). A 60 días: 5,362 / 18 ms.
 *  · Control positivo: `CG-2026-01230` del libro, $1,292.63, se descompone **exacto** en los tres
 *    gastos que pagó: `0000299` $20.00 + `0000312` $201.00 + `0000313` $1,071.63.
 *  · Control negativo: los pagos de mercancía (PAPAS JOAQUIN, PRODUCTOS NIMAR) NO aparecen —
 *    saldan facturas de compra, no gastos.
 *  · ⛔ El cruce con el libro en UN join cuesta **7,023 ms** (`split_part` sobre `origen_ref` no
 *    es indexable). Partido en dos viajes, como `[PGP.252]`: **104 ms**. El servicio va partido.
 *
 * ── El mapa de `kdxf` (2026-12-01) ──────────────────────────────────────────────────────────
 *   `c4/c5/c6` = el documento que **PAGA** (`26` = `X-D-26`) · `c7/c8/c9` = el **PAGADO**
 *   (`10`/`1` = el gasto `XA1001`) · `c10` = lo aplicado · `c3` = la fecha.
 *   ⚠️ `c7` es numérico: `btrim(...::text)`, como el resto del repo.
 *
 * ⚠️ El saldo de `kdxe` sigue siendo el árbitro de «¿se debe?» (GOTCHAS §22: el ODS no ve los
 * DELETE de Kepler y las aplicaciones se acumulan rancias). Esta vista contesta otra pregunta:
 * **qué pagó este renglón**, no cuánto falta.
 *
 * Idempotente (`CREATE OR REPLACE` con el mismo cuerpo).
 *
 * @param { import("knex").Knex } knex
 */

exports.config = { transaction: false };

const TENANT = '00000000-0000-0000-0000-00000000d01c';

/**
 * El CUERPO de la vista, aparte del DDL: la prueba lo corre como subconsulta cuando la base no
 * deja crear nada (la conexión a prod es `read-only`). Así el control mide **este** predicado y no
 * una copia que puede divergir.
 */
const CUERPO = `SELECT '${TENANT}'::uuid AS tenant_id,
         x.sucursal,
         btrim(x.c6::text)        AS pago_folio,
         btrim(x.c9::text)        AS gasto_folio,
         round(x.c10::numeric, 2) AS aplicado,
         x.c3::date               AS fecha_aplicacion
    FROM kepler_ods.kdxf x
   WHERE btrim(x.c4::text) = '26'
     AND btrim(x.c7::text) = '10'
     AND btrim(x.c8::text) = '1'`;

const VISTA = `CREATE OR REPLACE VIEW analytics.v_pago_salda_gasto AS\n  ${CUERPO}`;

/** El cuerpo, para que la prueba mida ESTE predicado y no una copia suya. */
exports.CUERPO = CUERPO;

exports.up = async function up(knex) {
  // `kepler_ods.kdxf` no existe en una base levantada desde cero (CI, local): ahí no hay nada que
  // ligar y la vista no se crea. En prod existe desde el primer día del ODS.
  const fuente = await knex.raw(`SELECT to_regclass('kepler_ods.kdxf') AS t`);
  if (!fuente.rows[0]?.t) {
    console.log('  ⤷ [CG.146] sin `kepler_ods.kdxf` (base sin ODS): la vista no se crea.');
    return;
  }

  // DDL corto y con `lock_timeout`: un CREATE OR REPLACE encolado detrás de una lectura larga ya
  // dejó una vista con candado 45 min (lección de IG.15).
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(VISTA);
  await knex.raw(`GRANT SELECT ON analytics.v_pago_salda_gasto TO PUBLIC`);

  // La verificación va DESPUÉS del DDL, sin candado: que la vista exista no dice que mida.
  const n = await knex.raw(`SELECT count(*)::int AS n FROM analytics.v_pago_salda_gasto`);
  console.log(`  ⤷ [CG.146] analytics.v_pago_salda_gasto lista · ${n.rows[0].n} aplicaciones pago→gasto`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS analytics.v_pago_salda_gasto`);
};
