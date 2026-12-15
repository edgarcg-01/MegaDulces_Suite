'use strict';
/**
 * `[GP.ST.5]` — **El checador confirma cada cambio del surtido** («Cuadra» / «No cuadra», con motivo).
 *
 * Anexo `FASE_GP_ANEXO_SURTIDO_TLMK_2026-12-09.md` §3 (GP.ST.5). El pedido de Telemarketing llega a Checar
 * «Con cambios (n)»: cada renglón donde lo surtido (`wave_allocations.qty_allocated`) no es lo pedido
 * (`wave_order_lines.qty_requested`) se muestra *pedido → surtido → motivo* (`wave_lines.reason_code`,
 * migración `20261209110108`) y el checador lo confirma antes de poder terminar.
 *
 * ── Qué guarda y qué NO ─────────────────────────────────────────────────────────────────────────────────────
 * Sólo la REVISIÓN del checador: un renglón por (checado, producto) con su veredicto, el motivo si «No cuadra»
 * (clave de `MOTIVOS_CAJA`, `libs/contracts/src/http/order-justification.contract.ts`, el catálogo que ya usa la
 * caja de preventa: se reusa, no se inventa otro), quién y cuándo. El cambio en sí (pedido, surtido, motivo del
 * surtidor) NO se copia: se deriva de la ola cada vez (regla 2).
 *  · Mientras el checado está abierto, el checador puede cambiar su veredicto: queda el último, con `updated_by`
 *    y `updated_at`. Terminado el checado, el servicio ya no lo deja tocar (`checadoMio` exige `en_checado`).
 *  · Sin CHECK contra el catálogo a propósito (como `wave_lines.reason_code`): lo valida el servidor
 *    (`errorDeMotivo`), y una clave que sale del catálogo después no rompe la historia.
 *
 * ── Lo medido antes ─────────────────────────────────────────────────────────────────────────────────────────
 *  · NO MEDIDO en prod (esta sesión no se conecta a `md`). Tabla nueva: no hay caminos de inserción previos.
 *    Escribe sólo `ChecadoService.revisarCambio`.
 *
 * Tabla nueva con `tenant_id` UUID NOT NULL + auditoría + RLS forzado; `app_runtime` no borra. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TABLA = 'order_check_change_reviews';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) {
    await knex.raw(`
      CREATE TABLE commercial.${TABLA} (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id     uuid NOT NULL DEFAULT public.current_tenant_id(),
        check_id      uuid NOT NULL REFERENCES commercial.order_checks(id) ON DELETE CASCADE,
        product_id    uuid NOT NULL,
        verdict       text NOT NULL,
        reason_code   text,
        note          text,
        reviewed_by   uuid NOT NULL,
        reviewed_at   timestamptz NOT NULL DEFAULT now(),
        created_at    timestamptz NOT NULL DEFAULT now(),
        created_by    uuid,
        updated_at    timestamptz NOT NULL DEFAULT now(),
        updated_by    uuid
      )`);
  }

  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${nombre}`);
    await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
  };
  await ck(`${TABLA}_verdict_ck`, `verdict IN ('cuadra', 'no_cuadra')`);
  // «No cuadra» siempre lleva motivo; «Cuadra» no lleva.
  await ck(`${TABLA}_motivo_ck`, `(verdict = 'no_cuadra') = (reason_code IS NOT NULL)`);
  await ck(`${TABLA}_nota_ck`, `note IS NULL OR length(note) <= 200`);

  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${TABLA}_producto ON commercial.${TABLA} (tenant_id, check_id, product_id)`);

  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON commercial.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON commercial.${TABLA}
                    USING (tenant_id = public.current_tenant_id())
                    WITH CHECK (tenant_id = public.current_tenant_id())`);
  await knex.raw(`REVOKE ALL ON commercial.${TABLA} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON commercial.${TABLA} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE commercial.${TABLA} IS
    '[GP.ST.5] La revisión del checador de cada cambio del surtido (pedido ≠ surtido): Cuadra / No cuadra con motivo de MOTIVOS_CAJA. El cambio se deriva de la ola; aquí sólo el veredicto, quién y cuándo.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.${TABLA}`);
};
