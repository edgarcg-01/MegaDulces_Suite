'use strict';
/**
 * `[PQ.3.10.2]` — Un acuerdo de Mercadotecnia que sale de una reunión con el proveedor (Citas) se LIGA a su MKTN001 (el
 * acuerdo promocional que lleva Mercadotecnia en `commercial.promo_agreements`, `[MKT.1]`).
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_CALENDARIO_COMPRAS.md` §10.24 (DC12, DC46 segundo tramo, DC55, DC56).
 *
 * ── Por qué la liga vive en NUESTRA tabla (DC55) ──────────────────────────────────────────────────────────────────
 *  · `commercial.promo_agreements` es del módulo de Mercadotecnia (`[MKT.32]`–`[MKT.44]`, otro dev): no se le agrega
 *    nada. La liga es una columna de `commercial.supplier_agreements`, que es de Compras.
 *  · Un MKTN001 cumple a lo más UN acuerdo (índice único parcial); un acuerdo se liga a lo más a UN MKTN001 (es una
 *    columna). Si una reunión pacta tres promociones, son tres acuerdos.
 *  · Sólo un acuerdo de Mercadotecnia se liga (CHECK). Cambiarle el área a uno ligado lo ataja el dominio con su mensaje;
 *    el CHECK es la última palabra.
 *  · Quién ligó y cuándo (`promo_linked_by`, `promo_linked_at`): ligar es una decisión de una persona.
 *  · La llave a `promo_agreements` NO le pone candado al módulo de Mercadotecnia: si un día se BORRA de verdad un
 *    MKTN001 (hoy sólo se marca `deleted_at`), la liga queda en NULL y se conserva quién la hizo. El borrado suave se
 *    lee y se dice en la pantalla («ya no existe en Mercadotecnia»).
 *  · DC56: el acuerdo de Mercadotecnia se cumple A MANO, con nota (como cualquier acuerdo); la liga se ve, no se exige.
 *
 * ── Lo medido antes (sólo lectura, pg-prod 7688376744939610156, 2026-12-01) ───────────────────────────────────────
 *  · `commercial.supplier_agreements`: 2 acuerdos (1 de Mercadotecnia, 1 de Dirección), ninguno ligado: no hay columna.
 *  · `commercial.promo_agreements`: 0 filas; `supplier_id` sin llave y sin escritor (el alta de MKT.1 guarda el
 *    proveedor sólo como texto). Las 9 claves de proveedor de Citas existen en `catalog.suppliers`.
 *
 * Columnas nuevas, nulas y sin valor por omisión: ningún camino que inserta en la tabla cambia (regla 14). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const hay = (await knex.raw(`SELECT to_regclass('commercial.supplier_agreements') IS NOT NULL AS a,
                                      to_regclass('commercial.promo_agreements') IS NOT NULL AS p`)).rows[0];
  if (!hay.a || !hay.p) throw new Error('[PQ.3.10.2] Faltan commercial.supplier_agreements o commercial.promo_agreements: aplica antes sus migraciones.');

  await knex.raw(`
    ALTER TABLE commercial.supplier_agreements
      ADD COLUMN IF NOT EXISTS promo_agreement_id uuid,
      ADD COLUMN IF NOT EXISTS promo_linked_by    uuid,
      ADD COLUMN IF NOT EXISTS promo_linked_at    timestamptz`);

  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_supplier_agreements_promo'
                       AND conrelid = 'commercial.supplier_agreements'::regclass) THEN
        ALTER TABLE commercial.supplier_agreements
          ADD CONSTRAINT fk_supplier_agreements_promo FOREIGN KEY (tenant_id, promo_agreement_id)
          REFERENCES commercial.promo_agreements (tenant_id, id) ON DELETE SET NULL (promo_agreement_id);
      END IF;
      -- Sólo un acuerdo de Mercadotecnia se liga a un MKTN001.
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_agreements_promo_area_chk'
                       AND conrelid = 'commercial.supplier_agreements'::regclass) THEN
        ALTER TABLE commercial.supplier_agreements
          ADD CONSTRAINT supplier_agreements_promo_area_chk CHECK (COALESCE(promo_agreement_id IS NULL OR area = 'marketing', false));
      END IF;
      -- Una liga dice quién y cuándo. (Sin liga pueden quedar: un borrado de verdad del MKTN001 deja la huella.)
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_agreements_promo_liga_chk'
                       AND conrelid = 'commercial.supplier_agreements'::regclass) THEN
        ALTER TABLE commercial.supplier_agreements
          ADD CONSTRAINT supplier_agreements_promo_liga_chk CHECK (COALESCE(
            promo_agreement_id IS NULL OR (promo_linked_by IS NOT NULL AND promo_linked_at IS NOT NULL), false));
      END IF;
    END $$`);

  // Un MKTN001 cumple a lo más un acuerdo. También es el índice de «¿de qué acuerdo nace este MKTN001?».
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_supplier_agreements_promo
      ON commercial.supplier_agreements (tenant_id, promo_agreement_id) WHERE promo_agreement_id IS NOT NULL`);

  await knex.raw(`COMMENT ON COLUMN commercial.supplier_agreements.promo_agreement_id IS
    '[PQ.3.10.2] El MKTN001 (commercial.promo_agreements) que cumple este acuerdo de Mercadotecnia (DC55). Sólo area=marketing; un MKTN001 cumple a lo más un acuerdo. La liga se ve, no se exige para cumplir (DC56).'`);

  const { rows: [n] } = await knex.raw(`
    SELECT count(*) FILTER (WHERE area = 'marketing')::int AS mkt, count(promo_agreement_id)::int AS ligados
      FROM commercial.supplier_agreements`);
  // eslint-disable-next-line no-console
  console.log(`[PQ.3.10.2] commercial.supplier_agreements: ${n.mkt} acuerdo(s) de Mercadotecnia, ${n.ligados} ligado(s) a su MKTN001`);
};

/**
 * Deshace lo que hizo el `up` sin borrar decisiones humanas (regla 5): con alguna liga hecha, todo se conserva y se
 * dice; sin ligas se quitan el índice, las reglas y las columnas.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasColumn('supplier_agreements', 'promo_agreement_id'))) return;
  const n = Number((await knex.raw(`SELECT count(*)::int AS n FROM commercial.supplier_agreements
                                     WHERE promo_agreement_id IS NOT NULL OR promo_linked_by IS NOT NULL`)).rows[0].n);
  if (n > 0) {
    // eslint-disable-next-line no-console
    console.log(`[PQ.3.10.2] ${n} acuerdo(s) con su liga a un MKTN001 hecha por una persona: se conserva (regla 5).`);
    return;
  }
  await knex.raw(`DROP INDEX IF EXISTS commercial.ux_supplier_agreements_promo`);
  await knex.raw(`
    ALTER TABLE commercial.supplier_agreements
      DROP CONSTRAINT IF EXISTS supplier_agreements_promo_liga_chk,
      DROP CONSTRAINT IF EXISTS supplier_agreements_promo_area_chk,
      DROP CONSTRAINT IF EXISTS fk_supplier_agreements_promo,
      DROP COLUMN IF EXISTS promo_linked_at,
      DROP COLUMN IF EXISTS promo_linked_by,
      DROP COLUMN IF EXISTS promo_agreement_id`);
};
