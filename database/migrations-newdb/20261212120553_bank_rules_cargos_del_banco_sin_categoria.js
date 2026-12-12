'use strict';
/**
 * `[CB.133]` — **Tres cargos del banco que el motor dejaba sin categoría.**
 *
 * ── Lo medido antes, en prod, sólo lectura (2026-12-12, `system_identifier` 7688376744939610156) ─────────────
 *  · Del 1 al 11 de diciembre, **50 renglones de la descarga** quedaron sin categoría. Casi todos esperan un
 *    documento de Kepler (cheques en efectivo, SPEI a proveedores): ésos los resuelve la captura, no una regla.
 *  · Tres conceptos no tienen documento que esperar y se leen sin duda por su texto: el cobro automático de un
 *    préstamo, la chequera con protección de cheques y la penalización por baja facturación de la terminal.
 *    En todo 2026, ningún movimiento con esos textos está en otra categoría (los del libro, sin categoría; uno
 *    de la penalización, ya en `comision_bancaria` por su documento).
 *
 * ⛔ **Lo que NO entra, medido:**
 *  · «CREDITO LIQUIDO DISP… COBRO DEL PERIODO»: el MISMO texto es un interés de miles (Tesorería lo pone en
 *    `comision_bancaria`, 32 veces) y un movimiento de capital de 1 a 2.5 millones (`traspaso_entre_cuentas`, 6).
 *    Sólo el importe los separa, y una regla no lo mira: lo resuelve el documento de Kepler.
 *  · «TELEFONOS DE ME…»: Tesorería pone 38 en `nomina` y 4 en `servicios`. No se adivina.
 *  · «VENTA CHEQUE CERTIFICADO»: es el VALOR del cheque, no una comisión.
 *
 * Van por concepto, sin tipo ni código (la descarga sólo trae el concepto), en `175`–`177`: después de las
 * reglas por concepto `160`–`174` y antes de la `880`. El motor de categoría las usa sólo cuando Kepler no
 * decide (el documento va primero), y recalcula los renglones de la descarga en la siguiente conciliación: no
 * hace falta `UPDATE`.
 *
 * ⚠️ No crea objetos de esquema (INSERT de 3 reglas): la compuerta de despliegue la clasifica NO_MEDIDO.
 * Se aplica a prod ANTES de soltar. Idempotente por `ON CONFLICT (tenant_id, priority)`.
 *
 * Candado: `libs/finance/src/lib/bank/bank-rules-cb133.spec.ts`.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';

const REGLAS = [
  {
    priority: 175, match_type: null, match_code: null,
    match_concept: 'COBRO AUTOMATICO RECIBO.*PREST',
    category_code: 'pago_credito',
    note: 'CB.133: el cobro automático del recibo de un préstamo',
  },
  {
    priority: 176, match_type: null, match_code: null,
    match_concept: 'PROTECCION DE CHEQUES|EMISION DE CHEQUERA',
    category_code: 'comision_bancaria',
    note: 'CB.133: la chequera y su protección son cargos del banco (no el valor de un cheque certificado)',
  },
  {
    priority: 177, match_type: null, match_code: null,
    match_concept: 'PENALIZACION POR BAJA FACTURACION',
    category_code: 'comision_bancaria',
    note: 'CB.133: la penalización de la terminal por baja facturación',
  },
];

exports.REGLAS = REGLAS;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const r of REGLAS) {
    await knex.raw(
      `INSERT INTO finance.bank_classify_rules
         (tenant_id, priority, match_type, match_code, match_concept, category_code, note, active)
       VALUES (?, ?, NULL, NULL, ?, ?, ?, true)
       ON CONFLICT (tenant_id, priority) DO UPDATE
         SET match_type = NULL, match_code = NULL,
             match_concept = EXCLUDED.match_concept, category_code = EXCLUDED.category_code,
             note = EXCLUDED.note, active = true, updated_at = now()`,
      [TENANT, r.priority, r.match_concept, r.category_code, r.note],
    );
  }
  console.log(`[CB.133] ${REGLAS.length} reglas en su lugar (175–177)`);
};

/** Retira exactamente las tres reglas de esta migración. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(
    `DELETE FROM finance.bank_classify_rules
      WHERE tenant_id = ? AND priority IN (175, 176, 177) AND note LIKE 'CB.133:%'`,
    [TENANT],
  );
};
