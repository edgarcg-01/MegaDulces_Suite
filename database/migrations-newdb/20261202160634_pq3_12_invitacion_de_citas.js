'use strict';
/**
 * `[PQ.3.12]` — Compras › Proveedores › Citas › **la invitación de calendario por correo** (anexo C §9.5 y §10.26; DC13,
 * DC42, DC61–DC64).
 *
 *   · `commercial.supplier_meeting_participants.email` — el correo de quien va POR EL PROVEEDOR (DC62). Nulo y sin valor
 *     por omisión: ningún camino que inserta participantes cambia (regla 14). El de Mega Dulces NO se copia aquí: sale de
 *     su usuario (`identity.users.email`, DC63), y un CHECK lo impide del lado interno.
 *   · `commercial.supplier_meeting_invitations` — cada intento de invitación (agendar, cambiar, confirmar, cancelar,
 *     avisar a quien se quitó, mandarla otra vez): a quién (con el correo, para poder mandarle la cancelación después), a
 *     quién no le llegó por no tener correo, la secuencia del `.ics` y qué contestó el correo. Sólo se agrega: no se
 *     cambia ni se borra (es el testigo de que se avisó, o de por qué no).
 *
 * ── Lo medido antes (sólo lectura, pg-prod 7688376744939610156, 2026-12-02) ───────────────────────────────────────
 *  · El correo de la Suite NUNCA ha salido: 143 intentos, 143 fallas (`534-5.7.9 Application-specific password
 *    required`, también hoy). La contraseña de aplicación es credencial: la pone Edgar (regla 7).
 *  · 1 de las 18 personas que entran a Citas tiene correo en su usuario (2 de 302 activos). Las 18 tienen
 *    `SERVICIO_REPORTAR`: registran su correo en la pantalla de Mesa de Servicio que ya existe.
 *  · 10 reuniones en Citas; del proveedor se guarda nombre y puesto, sin correo.
 *
 * Tabla nueva: `tenant_id` + auditoría + RLS forzado (regla 18). `app_runtime`: SELECT/INSERT; el UPDATE y el DELETE
 * que dan los privilegios por omisión del esquema se REVOCAN. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const T = 'supplier_meeting_invitations';
const CORREO = `'^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$'`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const hay = (await knex.raw(`SELECT to_regclass('commercial.supplier_meetings') IS NOT NULL AS m,
                                      to_regclass('commercial.supplier_meeting_participants') IS NOT NULL AS p`)).rows[0];
  if (!hay.m || !hay.p) throw new Error('[PQ.3.12] Faltan las tablas de Citas (commercial.supplier_meetings y participantes): aplica antes su migración.');

  await knex.raw(`ALTER TABLE commercial.supplier_meeting_participants ADD COLUMN IF NOT EXISTS email text`);
  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_meeting_participants_email_chk'
                       AND conrelid = 'commercial.supplier_meeting_participants'::regclass) THEN
        -- ⚠️ Un CHECK que da NULL deja pasar la fila (la trampa de PQ.3.2): COALESCE(…, false) lo vuelve rechazo.
        ALTER TABLE commercial.supplier_meeting_participants ADD CONSTRAINT supplier_meeting_participants_email_chk CHECK (COALESCE(
          email IS NULL OR (side = 'supplier' AND char_length(email) <= 200 AND email ~* ${CORREO}), false));
      END IF;
    END $$`);
  await knex.raw(`COMMENT ON COLUMN commercial.supplier_meeting_participants.email IS '[PQ.3.12] Correo de quien va por el PROVEEDOR, para su invitacion (DC62). El de Mega Dulces sale de identity.users.email (DC63).'`);

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS commercial.${T} (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      -- El orden de los intentos: created_at es el mismo para todo lo que se escribe en una transacción (now()), y el
      -- orden decide la última versión y a quién se le manda la cancelación.
      orden       bigint GENERATED ALWAYS AS IDENTITY,
      tenant_id   uuid NOT NULL,
      meeting_id  uuid NOT NULL,
      reason      text NOT NULL,
      method      text NOT NULL,
      sequence    integer NOT NULL,
      status      text NOT NULL,
      recipients  jsonb NOT NULL DEFAULT '[]'::jsonb,
      missing     jsonb NOT NULL DEFAULT '[]'::jsonb,
      error       text,
      created_by  text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT fk_${T}_meeting FOREIGN KEY (tenant_id, meeting_id)
        REFERENCES commercial.supplier_meetings (tenant_id, id) ON DELETE RESTRICT,
      CONSTRAINT ${T}_reason_chk CHECK (reason IN ('agendada', 'reprogramada', 'confirmada', 'cancelada', 'quitado', 'reenvio')),
      CONSTRAINT ${T}_method_chk CHECK (COALESCE((method = 'CANCEL') = (reason IN ('cancelada', 'quitado')) AND method IN ('REQUEST', 'CANCEL'), false)),
      CONSTRAINT ${T}_sequence_chk CHECK (sequence >= 0),
      CONSTRAINT ${T}_status_chk CHECK (status IN ('sent', 'failed', 'off', 'no_recipients', 'timeout')),
      -- El porqué del servidor de correo sólo cuando lo rechazó o no contestó; si lo rechazó, siempre.
      CONSTRAINT ${T}_error_chk CHECK (COALESCE((status IN ('failed', 'timeout') OR error IS NULL) AND (status <> 'failed' OR btrim(coalesce(error, '')) <> ''), false)),
      CONSTRAINT ${T}_listas_chk CHECK (jsonb_typeof(recipients) = 'array' AND jsonb_typeof(missing) = 'array'),
      CONSTRAINT ${T}_vacia_chk CHECK ((status = 'no_recipients') = (jsonb_array_length(recipients) = 0))
    )`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${T}_reunion ON commercial.${T} (tenant_id, meeting_id, orden)`);

  await knex.raw(`ALTER TABLE commercial.${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'commercial' AND tablename = '${T}' AND policyname = 'tenant_isolation') THEN
        CREATE POLICY tenant_isolation ON commercial.${T}
          USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
      END IF;
    END $$`);
  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        GRANT SELECT, INSERT ON commercial.${T} TO app_runtime;
        -- Los privilegios POR OMISIÓN del esquema commercial dan también UPDATE y DELETE (PQ.3.5): el registro sólo crece.
        REVOKE UPDATE, DELETE, TRUNCATE ON commercial.${T} FROM app_runtime;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
        GRANT SELECT ON commercial.${T} TO dev_ro;
      END IF;
    END $$`);
  await knex.raw(`COMMENT ON TABLE commercial.${T} IS '[PQ.3.12] Cada intento de invitacion de Citas por correo (.ics): a quien, a quien no le llego, la secuencia y que contesto el correo. Solo se agrega.'`);

  const n = (await knex.raw(`SELECT (SELECT count(*) FROM commercial.supplier_meetings)::int m,
    (SELECT count(*) FROM commercial.supplier_meeting_participants WHERE email IS NOT NULL)::int c,
    (SELECT count(*) FROM commercial.${T})::int i`)).rows[0];
  console.log(`[PQ.3.12] reuniones: ${n.m} · participantes del proveedor con correo: ${n.c} · invitaciones registradas: ${n.i}`);
};

/** Deshace lo que hizo el `up` sin borrar lo que escribieron personas (regla 5): con filas, se conserva y se dice. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const n = (await knex.raw(`SELECT
      CASE WHEN to_regclass('commercial.${T}') IS NULL THEN 0 ELSE (SELECT count(*) FROM commercial.${T})::int END AS i,
      CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial'
                         AND table_name = 'supplier_meeting_participants' AND column_name = 'email')
           THEN (SELECT count(*) FROM commercial.supplier_meeting_participants WHERE email IS NOT NULL)::int ELSE 0 END AS c`)).rows[0];
  if (n.i > 0) console.log(`[PQ.3.12] ${n.i} invitación(es) registradas: la tabla se conserva (regla 5).`);
  else await knex.raw(`DROP TABLE IF EXISTS commercial.${T}`);
  if (n.c > 0) {
    console.log(`[PQ.3.12] ${n.c} correo(s) de gente del proveedor: la columna se conserva (regla 5).`);
    return;
  }
  await knex.raw(`ALTER TABLE commercial.supplier_meeting_participants DROP CONSTRAINT IF EXISTS supplier_meeting_participants_email_chk`);
  await knex.raw(`ALTER TABLE commercial.supplier_meeting_participants DROP COLUMN IF EXISTS email`);
};
