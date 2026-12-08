'use strict';
/**
 * `[CB.62.46]` — **Regresa a la cola los días del grupo «terminal» que se quedaron con los folios del grupo «depósito».**
 *
 * Desde `[CB.62.45]` un mismo día de comisiones puede tener dos grupos de cargos —los que tienen su depósito capturado
 * (`deposito`) y los que ubica la terminal (`terminal`)—, cada uno con su renglón en la bitácora. Pero la MARCA de la
 * solicitud se armaba sólo con sucursal, día y acreedor: el grupo `terminal` buscaba su solicitud en Kepler, encontraba
 * la del grupo `deposito` (misma marca), recibía su gasto («ya estaba») e intentaba pagar un gasto YA pagado. Kepler
 * contestaba «la factura debe 0.00», y a los 6 intentos el día quedaba declarado con folios que no son suyos.
 *
 * El código de este mismo commit le da al grupo `terminal` su propia marca (`llaveDelGrupo`). Esto es el acto de UNA
 * vez que deshace el castigo: les quita los folios ajenos y los intentos, para que el motor los escriba solo.
 *
 * ── Lo medido antes (prod, sólo lectura, `system_identifier 7688376744939610156`, 2026-12-07) ───────────
 *  · **7 de 7** días con los dos grupos: el `terminal` en `declarado` con la MISMA solicitud y el MISMO gasto que el
 *    `deposito` (`escrito`) de su día, sin un solo pago; en Kepler esos gastos son del grupo del depósito y están
 *    pagados (saldo 0, pagos `X-D-26` de la Suite). Lo que suman los 7: **≈ $1.7 mil**, lo que la pantalla ofrecía
 *    «listo para escribir».
 *  · ⭐ Control de que el criterio discrimina: el único día `terminal` sin grupo `deposito` está `escrito` y NO se
 *    toca; los 2 `deposito` declarados (esperan el GRANT de Kepler, Sistemas) tampoco.
 *
 * ⚠️ No crea objetos de esquema: la compuerta del despliegue la clasifica `NO_MEDIDO` y frena, así que se aplica antes de
 * soltar. Si se aplicara antes de desplegar el código nuevo, el peor caso es que el día vuelva a fallar igual que hoy.
 *
 * Idempotente: sólo toca renglones `terminal` cuyos folios son los del grupo `deposito` de su día; la segunda corrida
 * encuentra 0 porque la primera les borró los folios.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'finance.bank_commission_kepler_days';

/** Los días `terminal` que se quedaron con la solicitud y el gasto del grupo `deposito` del mismo día. */
const CON_FOLIOS_AJENOS = `
  b.origen = 'terminal'
  AND b.solicitud_folio IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM ${TABLA} d
     WHERE d.tenant_id = b.tenant_id AND d.sucursal = b.sucursal AND d.dia_venta = b.dia_venta AND d.acreedor = b.acreedor
       AND d.origen = 'deposito'
       AND btrim(d.solicitud_folio) = btrim(b.solicitud_folio)
       AND coalesce(btrim(d.gasto_folio), '') = coalesce(btrim(b.gasto_folio), '')
  )`;
const DETENIDO = `b.estado IN ('pendiente', 'reintento', 'rechazado', 'declarado')`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.raw(`SELECT to_regclass(?) AS t`, [TABLA])).rows[0].t) {
    console.log(`[CB.62.46] ${TABLA} no existe en esta base: nada que hacer`);
    return;
  }
  if (!(await knex.schema.withSchema('finance').hasColumn('bank_commission_kepler_days', 'origen'))) {
    console.log('[CB.62.46] la bitácora todavía no distingue el origen ([CB.62.45]): nada que hacer');
    return;
  }

  const a = (await knex.raw(
    `SELECT count(*)::int AS n, coalesce(sum(total), 0)::numeric AS monto FROM ${TABLA} b WHERE ${DETENIDO} AND ${CON_FOLIOS_AJENOS}`)).rows[0];
  // Control: los detenidos que NO cumplen el criterio (deben quedarse como están).
  const ctrl = (await knex.raw(`SELECT count(*)::int AS n FROM ${TABLA} b WHERE ${DETENIDO} AND NOT (${CON_FOLIOS_AJENOS})`)).rows[0];
  console.log(`[CB.62.46] días «terminal» con los folios del grupo «depósito»: ${a.n} ($${Number(a.monto).toFixed(2)}) · otros detenidos que no se tocan: ${ctrl.n}`);
  if (!a.n) { console.log('[CB.62.46] ninguno: nada que devolver'); return; }

  // Lo que traía cada renglón se guarda en la nota, para que el `down` lo restaure exacto.
  const r = await knex.raw(
    `UPDATE ${TABLA} b
        SET nota = concat('[CB.62.46] devuelto a la cola: tenía la solicitud ', btrim(b.solicitud_folio),
                          ' y el gasto ', coalesce(btrim(b.gasto_folio), '-'), ' del grupo del depósito (misma marca) · venía de ',
                          b.intentos, ' intentos, ', b.estado),
            estado = 'pendiente', intentos = 0, next_at = NULL, solicitud_folio = NULL, gasto_folio = NULL, pagos = '[]'::jsonb,
            updated_at = now()
      WHERE ${DETENIDO} AND ${CON_FOLIOS_AJENOS}`);
  console.log(`[CB.62.46] devueltos a la cola: ${r.rowCount} día(s) · esperado ${a.n}`);
  if (r.rowCount !== a.n) throw new Error(`[CB.62.46] movió ${r.rowCount} y la medición decía ${a.n}: no cuadra, se revierte`);
};

/** Deshace EXACTAMENTE lo que hizo el `up` en los renglones que todavía no se volvieron a intentar. */
exports.down = async function down(knex) {
  if (!(await knex.raw(`SELECT to_regclass(?) AS t`, [TABLA])).rows[0].t) return;
  const r = await knex.raw(
    `UPDATE ${TABLA} b
        SET solicitud_folio = substring(b.nota from 'tenía la solicitud ([0-9]+)'),
            gasto_folio = nullif(substring(b.nota from 'y el gasto ([0-9-]+) '), '-'),
            intentos = substring(b.nota from 'venía de ([0-9]+) intentos')::int,
            estado = substring(b.nota from 'intentos, ([a-z_]+)$'),
            updated_at = now()
      WHERE b.estado = 'pendiente' AND b.intentos = 0 AND b.nota LIKE '[CB.62.46] devuelto a la cola:%'`);
  console.log(`[CB.62.46] down: ${r.rowCount} día(s) regresados a como estaban`);
};
