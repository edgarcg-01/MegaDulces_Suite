'use strict';
/**
 * `[ICR.SEG.1.0]` — **Los recuentos que siguen vivos en un folio ya cerrado o cancelado se cancelan**, con el mismo
 * motivo que desde hoy pone el cierre (`cancelarRecuentosVivos` en `trece-mas-trece/reconciliador.ts`).
 *
 * Hasta el 2026-12-09 ningún camino que cierra o cancela un folio cancelaba sus recuentos: quedaban «pendientes» o
 * «tomados» para siempre en un folio donde nadie los puede hacer (tomar y hacer exigen un folio que se está contando).
 * Vivos se leen como trabajo pendiente y se mezclan con el seguimiento después del inventario, que arma su propia lista.
 * El código ya los cancela al cerrar; esta migración limpia los que quedaron de antes.
 *
 * ── Lo medido antes (sólo lectura contra pg-prod, 2026-12-09) ───────────────────────────────
 *  · INV-2026-00027 (cerrado con el 13+13): 2,263 pendientes y 21 tomados.
 *  · INV-2026-00025 (cancelado): 180 pendientes y 1 tomado.
 *  · Ningún otro folio cerrado o cancelado tiene recuentos vivos, y la tabla no tiene disparadores.
 *  · `ck_inv_recounts_13_cancelada` exige motivo (3 caracteres o más) para cancelar: se pone el del cierre.
 *
 * Quién lo tenía tomado se queda en `taken_by` (no se borra quién era); `updated_by` queda vacío porque no lo canceló
 * una persona, y el motivo dice por qué. Imprime cuántos canceló por folio, para que un cero no pase por «hecho».
 *
 * ⚠️ Sólo hace UPDATE: la compuerta del despliegue la clasifica NO_MEDIDO y frena hasta que se aplique.
 *
 * Idempotente: sólo toca recuentos pendientes o tomados.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows } = await knex.raw(`
    WITH cancelados AS (
      UPDATE commercial.inventory_count_recounts r
         SET status = 'cancelada',
             cancel_reason = CASE c.status WHEN 'reconciled' THEN 'el folio se cerró' ELSE 'el folio se canceló' END,
             updated_at = clock_timestamp(),
             updated_by = NULL
        FROM commercial.inventory_counts c
       WHERE c.id = r.count_id
         AND c.tenant_id = r.tenant_id
         AND c.status IN ('reconciled', 'cancelled')
         AND r.status IN ('pendiente', 'tomada')
      RETURNING c.folio, r.taken_by
    )
    SELECT folio, count(*)::int AS cancelados, count(taken_by)::int AS estaban_tomados
      FROM cancelados GROUP BY folio ORDER BY folio`);
  const total = rows.reduce((t, x) => t + x.cancelados, 0);
  console.log(`[ICR.SEG.1.0] ${total} recuentos vivos cancelados en folios cerrados o cancelados.`);
  for (const x of rows) console.log(`  ${x.folio}: ${x.cancelados} (${x.estaban_tomados} estaban tomados)`);
};

/**
 * No revive nada, a propósito: un recuento cancelado es un estado final (ley 3), y devolverlo a «pendiente» en un
 * folio cerrado recrearía exactamente el defecto que esta migración limpia.
 */
exports.down = async function down(knex) {
  void knex;
  console.log('[ICR.SEG.1.0] down: no se reviven recuentos cancelados (estado final).');
};
