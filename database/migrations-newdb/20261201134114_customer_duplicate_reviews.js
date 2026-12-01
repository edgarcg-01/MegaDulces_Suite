'use strict';
/**
 * `[ALC.6.2]` — **La decisión sobre un grupo de clientes duplicados en Kepler.**
 *
 * La bandeja NO copia el padrón: los grupos se derivan en vivo del ODS (`kepler_ods.kdud` en el
 * concentrador) cada vez que se consulta. Lo único que es dato propio —y por eso vive aquí— es lo
 * que una persona DECIDIÓ sobre un grupo: cuál clave se conserva, cuáles se retiran y por qué.
 *
 * ── Lo medido antes, en sólo lectura (2026-12-01, maestro del concentrador: 2,614 clientes) ──
 *  · **39 grupos de claves comparten un RFC propio válido: 81 claves.** En 22 de esos grupos las
 *    claves comparten también el nombre — duplicado casi seguro.
 *  · ⛔ **En 9 grupos AMBAS claves siguen vendiendo** y **10 claves tienen saldo abierto**: por eso
 *    esto es una bandeja de revisión humana y no una fusión automática. Decisión de Edgar
 *    (2026-12-01): «no tocarlos, sólo reportar».
 *  · La Suite **no tiene hoy camino para dar de baja un cliente en Kepler** (el sink sólo inserta,
 *    y está apagado), así que la baja la ejecuta una persona allá. Esta tabla registra el acuerdo,
 *    no lo aplica.
 *
 * La llave del grupo es el RFC normalizado (sin signos ni `\r`), que es como se agrupa en el ODS.
 * ⛔ Un RFC es un dato fiscal: no se escribe en logs ni en documentación del repo, que es público.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // `CREATE TABLE IF NOT EXISTS` con el esquema explícito: `hasTable` sin esquema depende del
  // search_path y ya mintió antes en este repo.
  await knex.raw(`
      CREATE TABLE IF NOT EXISTS commercial.customer_duplicate_reviews (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id      uuid NOT NULL REFERENCES identity.tenants(id),
        rfc_norm       text NOT NULL,
        estado         text NOT NULL DEFAULT 'pendiente',
        clave_conservar text,
        claves_retirar  text[] NOT NULL DEFAULT '{}',
        nota           text,
        decidido_por   uuid REFERENCES identity.users(id),
        decidido_el    timestamptz,
        created_at     timestamptz NOT NULL DEFAULT now(),
        created_by     uuid REFERENCES identity.users(id),
        updated_at     timestamptz NOT NULL DEFAULT now(),
        updated_by     uuid REFERENCES identity.users(id),
        CONSTRAINT customer_duplicate_reviews_estado_chk
          CHECK (estado IN ('pendiente', 'revisado', 'no_es_duplicado')),
        -- ⛔ «revisado» exige decir cuál se conserva: un estado sin decisión no cierra nada.
        CONSTRAINT customer_duplicate_reviews_decision_chk
          CHECK (estado <> 'revisado' OR (clave_conservar IS NOT NULL AND decidido_por IS NOT NULL)),
        -- Un grupo (un RFC) tiene UNA decisión viva por tenant.
        CONSTRAINT customer_duplicate_reviews_unq UNIQUE (tenant_id, rfc_norm)
      )`);

  await knex.raw(`ALTER TABLE commercial.customer_duplicate_reviews ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.customer_duplicate_reviews FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON commercial.customer_duplicate_reviews`);
  await knex.raw(`
    CREATE POLICY tenant_isolation ON commercial.customer_duplicate_reviews
      USING (tenant_id = public.current_tenant_id())
      WITH CHECK (tenant_id = public.current_tenant_id())`);

  // Sin DELETE: una decisión sobre clientes no se borra, se cambia de estado y queda su rastro.
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON commercial.customer_duplicate_reviews TO app_runtime`);

  await knex.raw(`
    CREATE INDEX IF NOT EXISTS customer_duplicate_reviews_pendientes_idx
      ON commercial.customer_duplicate_reviews (tenant_id, estado)`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP TABLE IF EXISTS commercial.customer_duplicate_reviews`);
};
