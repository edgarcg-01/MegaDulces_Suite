'use strict';
/**
 * `[PDV.DIS]` DL — **Autorizar en la caja sin estar en la tienda** (D1–D5, firmadas por Edgar el 2026-12-26). Plan:
 * `docs/IMPLEMENTACION/FASES/FASE_PDV_PUNTO_DE_VENTA.md` §0.1.
 *
 * ── Por qué existe ───────────────────────────────────────────────────────────────────────────
 * Abrir y cortar caja piden a quien autoriza, y hay sucursales con una sola persona que puede: el día que descansa, dicta
 * su PIN por teléfono y la cajera se lo queda.
 *
 * ── La forma ─────────────────────────────────────────────────────────────────────────────────
 *  · `commercial.pos_approval_requests` — lo que pidió una caja, con su texto exacto y su hora de vencer. No se edita.
 *  · `commercial.pos_approval_answers` — cómo terminó: autorizada, rechazada o anulada. ⭐ Su llave es la solicitud, así
 *    que la primera respuesta gana aunque lleguen dos a la vez. Sin renglón aquí, está pendiente o ya venció.
 *  · `commercial.pos_remote_switch` — prendido o apagado por sucursal. Manda el último renglón; sin ninguno, apagado.
 *  · `commercial.pos_approvals` acepta el método `remote`: la autorización queda en el mismo libro que las del QR y el PIN.
 *
 * Lo que la base impide por sí sola: autorizar un retiro a distancia, autorizar una solicitud vencida, autorizarse uno
 * mismo, contestar dos veces y autorizar sin firma.
 *
 * Tablas nuevas y vacías; en `pos_approvals` sólo se ensancha lo que se acepta: el código que ya está en prod sigue
 * escribiendo igual. No escribe en Kepler. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_dis_autorizar_a_distancia]';
const PIDE = 'pos_approval_requests';
const CONTESTA = 'pos_approval_answers';
const PRENDE = 'pos_remote_switch';
const USOS = 'pos_approvals';
const CRED = 'pos_approver_credentials';
const ACTOS = `'quitar', 'bajar', 'cancelar', 'devolver', 'apertura', 'corte'`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS commercial.${PIDE} (
      tenant_id      uuid         NOT NULL,
      -- Lo pone la caja: repetir el envío no abre otra.
      id             uuid         NOT NULL,
      warehouse_code varchar(10)  NOT NULL,
      device_id      uuid,
      act            varchar(20)  NOT NULL,
      -- El texto exacto que se muestra y se firma. Texto y no jsonb: jsonb reordena las llaves.
      content        text         NOT NULL,
      asked_by       uuid         NOT NULL,
      created_at     timestamptz  NOT NULL DEFAULT clock_timestamp(),
      expires_at     timestamptz  NOT NULL,
      PRIMARY KEY (tenant_id, id),
      -- Para que la respuesta herede quién pidió y cuándo vence, y la base pueda compararlos.
      CONSTRAINT ux_${PIDE}_hereda UNIQUE (tenant_id, id, asked_by, expires_at),
      CONSTRAINT ${PIDE}_act_chk CHECK (act IN (${ACTOS})),
      CONSTRAINT ${PIDE}_vence_chk CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes'),
      CONSTRAINT ${PIDE}_content_chk CHECK (length(content) BETWEEN 2 AND 12000),
      CONSTRAINT fk_${PIDE}_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants (id) ON DELETE RESTRICT,
      CONSTRAINT fk_${PIDE}_user FOREIGN KEY (tenant_id, asked_by) REFERENCES identity.users (tenant_id, id) ON DELETE RESTRICT
    )`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${PIDE}_reciente ON commercial.${PIDE} (tenant_id, created_at DESC)`);
  await knex.raw(`COMMENT ON TABLE commercial.${PIDE} IS
    '[PDV.DIS] Lo que una caja pidio autorizar a distancia, con su texto exacto y su hora de vencer. Solo se agrega.'`);

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS commercial.${CONTESTA} (
      tenant_id      uuid         NOT NULL,
      request_id     uuid         NOT NULL,
      outcome        varchar(12)  NOT NULL,
      answered_by    uuid         NOT NULL,
      -- Heredados de la solicitud por la llave foránea.
      asked_by       uuid         NOT NULL,
      expires_at     timestamptz  NOT NULL,
      credential_id  uuid,
      -- La firma del teléfono sobre la decisión y el texto (base 32): se puede volver a comprobar.
      signature      varchar(110),
      created_at     timestamptz  NOT NULL DEFAULT clock_timestamp(),
      PRIMARY KEY (tenant_id, request_id),
      CONSTRAINT ${CONTESTA}_outcome_chk CHECK (outcome IN ('approved', 'rejected', 'cancelled')),
      -- Quien contesta firma y no es quien pidió; quien anula es quien pidió.
      CONSTRAINT ${CONTESTA}_quien_chk CHECK (
        (outcome IN ('approved', 'rejected') AND answered_by <> asked_by AND credential_id IS NOT NULL AND signature IS NOT NULL)
        OR (outcome = 'cancelled' AND answered_by = asked_by)),
      CONSTRAINT ${CONTESTA}_a_tiempo_chk CHECK (outcome <> 'approved' OR created_at <= expires_at),
      CONSTRAINT fk_${CONTESTA}_pide FOREIGN KEY (tenant_id, request_id, asked_by, expires_at)
        REFERENCES commercial.${PIDE} (tenant_id, id, asked_by, expires_at) ON DELETE RESTRICT,
      CONSTRAINT fk_${CONTESTA}_cred FOREIGN KEY (tenant_id, credential_id) REFERENCES commercial.${CRED} (tenant_id, id) ON DELETE RESTRICT,
      CONSTRAINT fk_${CONTESTA}_user FOREIGN KEY (tenant_id, answered_by) REFERENCES identity.users (tenant_id, id) ON DELETE RESTRICT
    )`);
  await knex.raw(`COMMENT ON TABLE commercial.${CONTESTA} IS
    '[PDV.DIS] Como termino cada solicitud: autorizada, rechazada o anulada. Una por solicitud: la primera gana. Solo se agrega.'`);

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS commercial.${PRENDE} (
      tenant_id      uuid         NOT NULL,
      id             uuid         NOT NULL DEFAULT gen_random_uuid(),
      warehouse_code varchar(10)  NOT NULL,
      enabled        boolean      NOT NULL,
      reason         text         NOT NULL,
      set_by         varchar(80)  NOT NULL,
      created_at     timestamptz  NOT NULL DEFAULT clock_timestamp(),
      PRIMARY KEY (tenant_id, id),
      CONSTRAINT ${PRENDE}_reason_chk CHECK (btrim(reason) <> ''),
      CONSTRAINT fk_${PRENDE}_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants (id) ON DELETE RESTRICT
    )`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${PRENDE}_ultimo ON commercial.${PRENDE} (tenant_id, warehouse_code, created_at DESC)`);
  await knex.raw(`COMMENT ON TABLE commercial.${PRENDE} IS
    '[PDV.DIS] Autorizar a distancia, prendido o apagado por sucursal. Manda el ultimo renglon; sin ninguno, apagado. Solo se agrega.'`);

  for (const t of [PIDE, CONTESTA, PRENDE]) {
    await knex.raw(`ALTER TABLE commercial.${t} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE commercial.${t} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON commercial.${t}`);
    await knex.raw(`
      CREATE POLICY tenant_isolation ON commercial.${t}
        USING (tenant_id = public.current_tenant_id())
        WITH CHECK (tenant_id = public.current_tenant_id())`);
    await knex.raw(`REVOKE ALL ON commercial.${t} FROM app_runtime`);
    await knex.raw(`GRANT SELECT, INSERT ON commercial.${t} TO app_runtime`);
  }

  // El libro de autorizaciones acepta las que llegan a distancia, nunca para un retiro.
  await knex.raw(`
    ALTER TABLE commercial.${USOS}
      ALTER COLUMN method TYPE varchar(8),
      DROP CONSTRAINT IF EXISTS ${USOS}_method_chk,
      ADD CONSTRAINT ${USOS}_method_chk CHECK (method IN ('qr', 'pin', 'remote') AND NOT (method = 'remote' AND act = 'retiro'))`);

  for (const t of [PIDE, CONTESTA, PRENDE]) {
    const { rows: [p] } = await knex.raw(`
      SELECT has_table_privilege('app_runtime', 'commercial.${t}', 'SELECT') AS lee, has_table_privilege('app_runtime', 'commercial.${t}', 'INSERT') AS agrega,
             has_table_privilege('app_runtime', 'commercial.${t}', 'UPDATE') AS edita, has_table_privilege('app_runtime', 'commercial.${t}', 'DELETE') AS borra`);
    if (!p.lee || !p.agrega || p.edita || p.borra) throw new Error(`${TAG} los permisos de ${t} no quedaron como se esperaba: ${JSON.stringify(p)}`);
  }
  console.log(`${TAG} solicitudes, respuestas e interruptor listos · la app agrega, no edita ni borra · apagado en todas las sucursales`);
};

/** Con solicitudes, respuestas o autorizaciones a distancia dentro no se vuelve atrás. */
exports.down = async function down(knex) {
  const { rows: [u] } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${USOS} WHERE method = 'remote'`);
  if (u.n > 0) throw new Error(`${TAG} hay ${u.n} autorización(es) a distancia en el libro: no se borran`);
  for (const t of [CONTESTA, PIDE, PRENDE]) {
    if (!(await knex.schema.withSchema('commercial').hasTable(t))) continue;
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${t}`);
    if (c.n > 0) throw new Error(`${TAG} commercial.${t} tiene ${c.n} fila(s): no se borra`);
    await knex.raw(`DROP TABLE commercial.${t}`);
  }
  await knex.raw(`
    ALTER TABLE commercial.${USOS}
      DROP CONSTRAINT IF EXISTS ${USOS}_method_chk,
      ADD CONSTRAINT ${USOS}_method_chk CHECK (method IN ('qr', 'pin')),
      ALTER COLUMN method TYPE varchar(4)`);
};
