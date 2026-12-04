'use strict';
/**
 * `[AU.45]` — **El expediente de una PERSONA de la Suite**: sus documentos (CV, INE, CURP, RFC, NSS, comprobante,
 * acta, cuenta bancaria, aviso de privacidad, licencia, prueba, contrato) ligados a su cuenta (`identity.users`).
 *
 * Pedido de David (2026-12-03) para la ficha de Personas. Los 12 casilleros son los de Reclutamiento
 * (`libs/hr/src/lib/talent/logic/expediente.ts` · `DOCUMENTOS_EXPEDIENTE`): el mismo catálogo, no uno nuevo.
 *
 * ── Lo medido antes (repo y base local, sólo lectura) ───────────────────────────────────────────
 *  · No existe ningún almacén de documentos POR PERSONA: los de Reclutamiento viven en `talent.candidates.documents`
 *    (jsonb del CANDIDATO) y no hay liga candidato → cuenta (ni columna ni código que la haga).
 *  · El expediente que se construyó en local el 2026-11-17 (`hr.person_files`, RH.16.1) nunca se commiteó y salió
 *    del código el 2026-11-23. Ésta es una tabla nueva, no aquella restaurada.
 *
 * Un renglón por documento (no un jsonb): se consulta por persona y casillero, y retirar NO borra (con motivo).
 * El archivo vive en el bucket privado (`storage_key`); aquí sólo su rastro.
 *
 * ⛔ Datos personales sensibles. Se leen y escriben con llaves PROPIAS (`HR_EXPEDIENTE_VER` / `HR_EXPEDIENTE_GESTIONAR`),
 * que nacen SIN repartir: hasta que Edgar decida a quién, sólo los roles de plataforma las pasan.
 * ⛔ Aplicarla en producción la decide Edgar (regla 17: una por una, fuera de horario).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const SLOTS = ['cv', 'ine', 'curp', 'rfc', 'nss', 'comprobante', 'acta', 'banco', 'avisoPrivacidad', 'licencia', 'midot', 'contrato', 'otro'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS hr.person_documents (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id        uuid NOT NULL,
      user_id          uuid NOT NULL,
      slot             text NOT NULL,
      filename         text NOT NULL,
      mime_type        text NOT NULL,
      size_bytes       integer NOT NULL CHECK (size_bytes > 0),
      storage_key      text NOT NULL,
      created_at       timestamptz NOT NULL DEFAULT now(),
      created_by       uuid,
      created_by_name  text,
      updated_at       timestamptz NOT NULL DEFAULT now(),
      updated_by       uuid,
      retired_at       timestamptz,
      retired_by       uuid,
      retired_by_name  text,
      retire_reason    text,
      CONSTRAINT person_documents_user_fk FOREIGN KEY (tenant_id, user_id) REFERENCES identity.users (tenant_id, id) ON DELETE CASCADE,
      CONSTRAINT person_documents_slot_ck CHECK (slot IN (${SLOTS.map((s) => `'${s}'`).join(', ')})),
      CONSTRAINT person_documents_retiro_ck CHECK ((retired_at IS NULL) = (retire_reason IS NULL))
    )`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_person_documents_persona ON hr.person_documents (tenant_id, user_id) WHERE retired_at IS NULL`);
  await knex.raw(`ALTER TABLE hr.person_documents ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE hr.person_documents FORCE ROW LEVEL SECURITY`);
  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='hr' AND tablename='person_documents' AND policyname='tenant_isolation') THEN
        CREATE POLICY tenant_isolation ON hr.person_documents
          USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
      END IF;
    END $$`);
  // Sin DELETE para la app: retirar es UPDATE con motivo (el documento no se borra).
  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        GRANT SELECT, INSERT, UPDATE ON hr.person_documents TO app_runtime;
      END IF;
    END $$`);
  await knex.raw(`COMMENT ON TABLE hr.person_documents IS '[AU.45] Expediente de una persona de la Suite: un renglón por documento; retirar no borra.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP TABLE IF EXISTS hr.person_documents`);
};
