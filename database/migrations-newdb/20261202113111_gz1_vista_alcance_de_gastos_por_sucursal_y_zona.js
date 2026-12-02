'use strict';
/**
 * `[GZ.1]` — **El mapa sucursal → zona del que cuelga el alcance de Gastos**, como VISTA
 * derivada de `commercial.warehouses`. Nadie copia el catálogo: si Compras da de alta una
 * sucursal o le cambia la zona, el alcance de Gastos se entera solo.
 *
 * Nace porque el gasto SÍ sabe dónde ocurrió y la persona NO sabía a qué sucursal pertenece su
 * permiso: no había ninguna agrupación de sucursales en la plataforma. `users.zona_id` NO sirve
 * para esto — apunta a `public.zones`, que son zonas COMERCIALES de venta (LA PIEDAD RD, ZAMORA
 * VECINAL, OFICINAS), no una agrupación de sucursales.
 *
 * ── Lo medido antes, en prod (sólo lectura, `system_identifier 7688376744939610156`) ─────────
 *  · `finance.expense_proofs`: 2,743 de 2,743 vales de los últimos 90 días traen `sucursal`.
 *  · `commercial.warehouses` vivas con `kepler_code` de dos dígitos: **9** (`00`…`08`), ninguna
 *    duplicada, y las 4 zonas de `purchase_zone` las cubren: Corporativo (00), La Piedad
 *    (01–04), Zamora (05–06), Morelia (07–08).
 *  · **0** sucursales de gasto de 90 días quedan fuera del mapa (control de huérfanos).
 *  · ⚠️ `kepler_code` NO es único en la tabla entera: `MD-32` también lleva `'07'`, pero está
 *    borrada (`deleted_at` 2026-09-11). Por eso la vista poda por `deleted_at IS NULL`; sin esa
 *    poda la 07 se duplicaría y cada gasto suyo se contaría dos veces.
 *
 * ⛔ La vista NO decide quién ve qué: sólo publica el mapa. El alcance por persona es `[GZ.2]`.
 *
 * Idempotente (`CREATE OR REPLACE`).
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE SCHEMA IF NOT EXISTS finance`);
  await knex.raw(`
    CREATE OR REPLACE VIEW finance.v_expense_scope AS
    SELECT w.tenant_id,
           w.kepler_code                         AS sucursal,
           w.name                                AS sucursal_nombre,
           w.short_label                         AS sucursal_etiqueta,
           w.purchase_zone                       AS zona,
           w.display_order                       AS orden
      FROM commercial.warehouses w
     WHERE w.deleted_at IS NULL
       AND w.active = true
       AND w.kepler_code ~ '^[0-9]{2}$'
  `);
  await knex.raw(`COMMENT ON VIEW finance.v_expense_scope IS
    '[GZ.1] Mapa sucursal (kepler_code) -> zona (purchase_zone) para el alcance de Gastos. Derivada de commercial.warehouses; no se materializa.'`);

  // Medido: el único rol con SELECT sobre `finance.*` en prod es `dev_ro` (106 tablas), así que
  // la vista se le da para que lo que se consulta a mano siga viéndose igual que las tablas de
  // las que deriva. ⚠️ Con qué rol se conecta la API dentro de k3s está en el secreto del
  // clúster: **NO MEDIDO** — hoy lee el resto de `finance.*` sin grant propio, así que no se
  // inventa uno acá; si un día deja de leer la vista, el grant que falta se agrega medido.
  await knex.raw(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
        EXECUTE 'GRANT SELECT ON finance.v_expense_scope TO dev_ro';
      END IF;
    END $$;
  `);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS finance.v_expense_scope`);
};
