'use strict';
/**
 * `[GP.A.3.c]` **El aviso a Crédito y cobranza de cada pedido que pasó solo, y su acuse.**
 *
 * ── Por qué NO hay tabla nueva ──────────────────────────────────────────────────────────
 * El hecho ya existe: `finance.order_authorizations` guarda cada decisión, y una automática
 * es la que trae `automatica = true`. Una segunda tabla de «avisos» sería una **segunda
 * verdad que envejece**: el día que una decisión se corrija, el aviso diría otra cosa y
 * nada lo detectaría. Mismo razonamiento que `[VEC.4]` (`commercial.order_notifications`
 * guarda el hecho y el acuse, y deriva lo demás al leer).
 *
 * Así que aquí sólo se agregan **dos cosas que la bitácora todavía no sabe**:
 *
 *  1. **Si el aviso SALIÓ** (`avisado_at`, `aviso_resultado`). ⛔ Mide ENTREGA, no intención
 *     (ADR-053): «sin correo registrado» o «SMTP apagado» se escriben como `omitido` con su
 *     motivo, nunca como un envío fingido.
 *  2. **Si alguien lo VIO** (`visto_at`, `visto_by`). Es el acuse de Crédito y cobranza, y es
 *     lo que distingue «el sistema autorizó» de «alguien de crédito ya se enteró».
 *
 * ⭐ **La cifra que decide el canal, medida en prod hoy (2026-12-03):** de las 13 personas
 * que pueden autorizar pedidos, **11 no tienen correo capturado** — y **las dos de
 * `credito_cobranza` (gloria_vera, paula_alanis) son dos de esas 11**. Un aviso que sólo
 * fuera por correo entregaría **cero** a quien le toca, y se vería entregado. Por eso el
 * canal principal es **la pantalla** (la banda de `/finanzas/por-autorizar` lee estas
 * columnas y no necesita correo de nadie), y el correo es el segundo, que se DECLARA cuando
 * no puede salir. Capturar esos correos es trabajo humano pendiente y queda dicho.
 *
 * ── Idempotente ─────────────────────────────────────────────────────────────────────────
 * `hasColumn` antes de cada `addColumn`; el índice con `IF NOT EXISTS`.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'order_authorizations';
const COLS = [
  ['avisado_at', (t) => t.timestamp('avisado_at', { useTz: true })],
  ['aviso_resultado', (t) => t.jsonb('aviso_resultado')],
  ['visto_at', (t) => t.timestamp('visto_at', { useTz: true })],
  ['visto_by', (t) => t.text('visto_by')],
];

exports.up = async function up(knex) {
  if (!(await knex.schema.withSchema('finance').hasTable(TABLA))) {
    // La bitácora de GP.A.2 todavía no está: no hay nada que extender y no se inventa.
    console.log('[GP.A.3.c] finance.order_authorizations no existe: nada que hacer');
    return;
  }
  for (const [nombre, def] of COLS) {
    if (!(await knex.schema.withSchema('finance').hasColumn(TABLA, nombre))) {
      await knex.schema.withSchema('finance').alterTable(TABLA, def);
      console.log(`[GP.A.3.c] + finance.${TABLA}.${nombre}`);
    } else {
      console.log(`[GP.A.3.c] = finance.${TABLA}.${nombre} ya estaba`);
    }
  }

  // Lo que la banda de la pantalla pregunta todo el tiempo: las automáticas que nadie vio.
  // Parcial a propósito: son pocas filas contra una bitácora que crece con cada decisión.
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_fin_oa_auto_sin_ver
                    ON finance.${TABLA} (tenant_id, created_at DESC)
                  WHERE automatica = true AND visto_at IS NULL`);

  // Lo que el carril pregunta para saber a quién le falta el aviso.
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_fin_oa_auto_sin_avisar
                    ON finance.${TABLA} (tenant_id, created_at)
                  WHERE automatica = true AND avisado_at IS NULL`);

  const n = (await knex.raw(
    `SELECT count(*) AS n FROM finance.${TABLA} WHERE automatica = true`)).rows[0]?.n ?? 0;
  console.log(`[GP.A.3.c] decisiones automáticas en la bitácora hoy: ${n} (si es 0, el carril todavía no escribe)`);
};

/**
 * ⛔ No se borran las columnas: `down` deja el dato. Un acuse borrado no se puede reconstruir,
 * y quitar la columna rompería a la API desplegada que ya la lee.
 *
 * @param { import("knex").Knex } knex
 */
exports.down = async function down(knex) {
  await knex.raw('DROP INDEX IF EXISTS finance.ix_fin_oa_auto_sin_ver');
  await knex.raw('DROP INDEX IF EXISTS finance.ix_fin_oa_auto_sin_avisar');
};
