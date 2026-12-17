'use strict';
/**
 * `[PGP.263]` R3 (D6), adelantado para UN pago: **el pago que la regla del banco dio por pagado con una comisión vuelve
 * a pendiente, para que Tesorería lo pueda volver a agendar.**
 *
 * ── Por qué una migración y no la acción de la pantalla ───────────────────────────────────────────────────────────
 * D6 dice que los mal casados no se corrigen por la base: los regresa Tesorería con «No era esta salida». Esa acción
 * todavía no existe. Edgar autorizó el 2026-12-17, por escrito en la sesión, corregir ESTE pago con una migración
 * mientras la acción llega a prod («podemos sacarla con una migración, mientras se sube a prod»), porque la factura
 * está vencida y no se puede volver a programar. Tesorería confirmó por él que el pago no se hizo.
 *
 * ── Medido en prod antes (2026-12-17 13:20, sólo lectura, `system_identifier 7688376744939610156`) ───────────────
 *  · El pago (un gasto de la sucursal 08, día 2026-12-07) pasó a `executed` el 7-dic a las 16:54 por
 *    `pagado_por_el_banco` (PGP.121), con una salida del mismo día y $0.83 menos. Esa salida es una COMISIÓN de la
 *    terminal (el concepto empieza «COMISION … TASAS DE DESCUENTO DE DEBITO»). R1 (`13495643d`) ya no casa
 *    comisiones, pero no regresa lo que ya estaba casado: de los cinco de la ficha, es el único que sigue así por
 *    una comisión.
 *  · La comisión está conciliada con su propio X-D-26 de Kepler, capturado ese día antes de que se casara el pago
 *    (`bank_recon_matches.matched_by = 'suite-escritura'`). Esa conciliación es de la comisión y NO se toca.
 *  · La Suite nunca escribió su X-D-26: `kepler_no_escrito` el 7-dic, y el 8-dic quedó un reclamo a medio camino
 *    (`kepler_payment_linked_by = 'sistema:banco:escribiendo'`, sin folio) que nada vuelve a intentar. Kepler no tiene
 *    ningún pago de ese acreedor en la 08 y la factura no tiene aplicaciones: debe su importe entero.
 *  · No hay otra salida del banco de ±$1 entre el 4-dic y hoy: al volver a pendiente, el motor no tiene con qué
 *    volver a casarlo.
 *
 * ── Qué hace ──────────────────────────────────────────────────────────────────────────────────────────────────────
 * `executed` → `pending` (D6), sin la salida, sin el reclamo de escritura y con una fila en la bitácora
 * (`no_era_esta_salida`, el evento que usará la acción R3) que guarda lo que había, la salida y quién lo autorizó.
 * El origen de la factura es `kepler_payable`: no tiene tabla propia que recalcular (`recalcularObligacion`).
 * Al quedar pendiente con su día vencido, la regla de la semana (`[PGP.204]`) lo libera sola o Tesorería lo mueve.
 *
 * Antes de cambiar, comprueba que el pago siga exactamente como se midió; si algo difiere, **aborta** (no corrige a
 * ciegas). Idempotente: si ya está hecho, sólo verifica el estado final.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const PAGO = '17c6eefc-1bc1-40b7-8d1c-a8f6be5a2ac7';
const SALIDA = 'b24cbe13-374b-4050-ad4f-b420ef5be67b';
const EVENTO = 'no_era_esta_salida';
const AUTOR = 'migracion:PGP.263-R3';
/** El mismo patrón de `comision-o-tarjeta.ts` (`RX_COMISION` sin `RX_RECIBO_DE_LUZ`), reducido a lo que trae esta salida. */
const RX_COMISION = '^ *"{0,1}comisi[oó]n';
const RX_RECIBO_DE_LUZ = '^ *"{0,1}comisi[oó]n federa';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

  const pago = await knex('finance.payment_allocations').where({ tenant_id: TENANT, id: PAGO }).forUpdate().first();
  if (!pago) throw new Error(`[PGP.263] No existe el pago ${PAGO}.`);

  const hecho = await knex('finance.payment_allocation_history').where({ tenant_id: TENANT, allocation_id: PAGO, event: EVENTO }).first();
  if (!hecho) {
    // ── Que siga exactamente como se midió ──────────────────────────────────────────────────────────────────────
    const falla = [];
    if (pago.status !== 'executed') falla.push(`status = ${pago.status}`);
    if (pago.paid_bank_movement_id !== SALIDA) falla.push(`paid_bank_movement_id = ${pago.paid_bank_movement_id}`);
    if (pago.kepler_payment_folio) falla.push(`ya tiene X-D-26 ${pago.kepler_payment_doc_prefix}-${pago.kepler_payment_folio}`);
    if (pago.paid_proof_id) falla.push('lo prueba un comprobante');
    const salida = (await knex.raw(
      `SELECT id::text, to_char(movement_date, 'YYYY-MM-DD') AS fecha, amount_out::float8 AS importe, concept AS concepto,
              (coalesce(concept, '') ~* ? AND coalesce(concept, '') !~* ?) AS es_comision
         FROM finance.bank_movements WHERE tenant_id = ? AND id = ?::uuid`,
      [RX_COMISION, RX_RECIBO_DE_LUZ, TENANT, SALIDA],
    )).rows[0];
    if (!salida) falla.push('la salida ya no existe');
    else if (!salida.es_comision) falla.push(`la salida no es una comisión: «${salida.concepto}»`);
    // Ningún pago con dinero de sus facturas en Kepler: si alguien lo capturó, no se regresa.
    const aplicado = (await knex.raw(
      `SELECT coalesce(sum(f.c10), 0)::float8 AS aplicado, count(*)::int AS aplicaciones
         FROM finance.payment_allocation_items i
         JOIN kepler_ods.kdxe x ON md5('kepler_payable|' || x.sucursal || '|' || x.c4 || '|' || x.c5 || '|' || btrim(x.c6))::uuid = i.obligation_id
                               AND btrim(x.c1) = x.sucursal AND x.c3 = 'A'
         JOIN kepler_ods.kdxf f ON f.sucursal = x.sucursal AND f.c1 = x.c1 AND f.c2 = x.c2 AND f.c7 = x.c4 AND f.c8 = x.c5 AND f.c9 = x.c6
        WHERE i.allocation_id = ?::uuid AND i.obligation_source = 'kepler_payable'`,
      [PAGO],
    )).rows[0];
    // Sin la factura en el ODS, «cero aplicaciones» no prueba nada: se exige encontrarla.
    const halladas = (await knex.raw(
      `SELECT count(*)::int AS n FROM finance.payment_allocation_items i
         JOIN kepler_ods.kdxe x ON md5('kepler_payable|' || x.sucursal || '|' || x.c4 || '|' || x.c5 || '|' || btrim(x.c6))::uuid = i.obligation_id
                               AND btrim(x.c1) = x.sucursal AND x.c3 = 'A'
        WHERE i.allocation_id = ?::uuid AND i.obligation_source = 'kepler_payable'`,
      [PAGO],
    )).rows[0];
    const renglones = await knex('finance.payment_allocation_items').where({ allocation_id: PAGO }).count({ n: '*' }).first();
    if (Number(halladas.n) !== Number(renglones.n) || Number(renglones.n) === 0) falla.push(`de ${renglones.n} factura(s) sólo ${halladas.n} se encuentran en Kepler`);
    if (Number(aplicado.aplicaciones) > 0) falla.push(`su factura ya tiene ${aplicado.aplicaciones} aplicación(es) en Kepler por ${aplicado.aplicado}`);
    if (falla.length) throw new Error(`[PGP.263] El pago ${PAGO} ya no está como se midió; no se toca: ${falla.join('; ')}`);

    // ── El cambio ───────────────────────────────────────────────────────────────────────────────────────────────
    await knex('finance.payment_allocations').where({ tenant_id: TENANT, id: PAGO, status: 'executed' }).update({
      status: 'pending',
      executed_at: null,
      paid_bank_movement_id: null,
      paid_bank_date: null,
      paid_bank_amount: null,
      paid_validated_at: null,
      kepler_payment_linked_at: null,
      kepler_payment_linked_by: null,
      updated_by: AUTOR,
      updated_at: knex.fn.now(),
    });
    await knex('finance.payment_allocation_history').insert({
      tenant_id: TENANT, allocation_id: PAGO, event: EVENTO, status_from: 'executed', status_to: 'pending', created_by: AUTOR,
      detail: JSON.stringify({
        regla: 'PGP.263 R3 (D6)',
        motivo: 'No se pagó: la salida que lo marcó pagado es una comisión del banco por cobros con tarjeta.',
        autorizo: 'Edgar, 2026-12-17, por migración mientras la acción «No era esta salida» llega a prod',
        banco: { movimiento: salida.id, fecha: salida.fecha, importe: salida.importe, concepto: salida.concepto },
        antes: {
          executed_at: pago.executed_at, paid_bank_date: pago.paid_bank_date, paid_bank_amount: pago.paid_bank_amount,
          paid_validated_at: pago.paid_validated_at, kepler_payment_linked_at: pago.kepler_payment_linked_at,
          kepler_payment_linked_by: pago.kepler_payment_linked_by,
        },
        kepler: { estado: 'sin_documento' },
      }),
    });
  }

  // ── La verificación, sobre el ESTADO FINAL ────────────────────────────────────────────────────────────────────
  const fin = await knex('finance.payment_allocations').where({ tenant_id: TENANT, id: PAGO }).first();
  const bitacora = await knex('finance.payment_allocation_history').where({ tenant_id: TENANT, allocation_id: PAGO, event: EVENTO }).count({ n: '*' }).first();
  if (fin.status !== 'pending' || fin.paid_bank_movement_id || fin.kepler_payment_linked_by || Number(bitacora.n) !== 1) {
    throw new Error(`[PGP.263] El pago ${PAGO} no quedó pendiente y limpio: status=${fin.status}, salida=${fin.paid_bank_movement_id}, reclamo=${fin.kepler_payment_linked_by}, bitácora=${bitacora.n}`);
  }
  console.log(`[PGP.263] Pago ${PAGO}: pendiente, sin la comisión y con su fila «${EVENTO}» en la bitácora.`);
};

/** No se deshace: volver a darlo por pagado con una comisión es justo el defecto. */
exports.down = async function down() {};
