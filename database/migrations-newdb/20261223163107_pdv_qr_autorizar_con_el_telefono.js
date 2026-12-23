'use strict';
/**
 * `[PDV.QR]` DH — **Quien supervisa autoriza en la caja con el QR de su teléfono; el PIN queda de respaldo.** Plan:
 * `docs/IMPLEMENTACION/FASES/FASE_PDV_PUNTO_DE_VENTA.md` §0.1b (firmada por Edgar el 2026-12-14; el PIN de respaldo, el
 * 2026-12-23).
 *
 * ── Por qué existe ───────────────────────────────────────────────────────────────────────────
 * Quitar un renglón, cancelar, devolver y recibir un retiro piden a alguien más, pero cualquier número de cuatro dígitos
 * pasaba y el acto quedaba sin nombre (`authorized_by` nulo, `autorizacion: 'pin_sin_validar'`).
 *
 * ── La forma ─────────────────────────────────────────────────────────────────────────────────
 *  · `commercial.pos_approver_credentials` — con qué autoriza cada persona: su teléfono (`phone`, la llave PÚBLICA; la
 *    privada no sale del teléfono) o su PIN de respaldo (`pin`, sólo su huella con sal). Una viva de cada tipo por
 *    persona. Cambiarla es registrar otra: la anterior queda revocada, con quién, cuándo y por qué (ley 3).
 *  · `commercial.pos_approvals` — cada intento, aceptado o no: quién lo pidió, quién autorizó, para qué acto. Sólo se
 *    agrega. ⭐ El índice único sobre `code_ref` es el «un solo uso» para TODAS las cajas a la vez.
 *
 * ── Permisos ─────────────────────────────────────────────────────────────────────────────────
 * El esquema `commercial` regala UPDATE y DELETE a `app_runtime` en toda tabla nueva: se revocan. La app agrega, lee y
 * sólo puede escribir las columnas de la revocación. La tabla de credenciales no la lee ningún otro rol: trae huellas de
 * PIN de seis números, que se podrían adivinar por fuerza bruta.
 *
 * Tablas nuevas y vacías; no toca ninguna existente ni escribe en Kepler. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_qr_autorizar_con_el_telefono]';
const CRED = 'pos_approver_credentials';
const USOS = 'pos_approvals';
const REVOCA = ['revoked_at', 'revoked_by', 'revoked_reason'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS commercial.${CRED} (
      tenant_id      uuid         NOT NULL,
      id             uuid         NOT NULL DEFAULT gen_random_uuid(),
      user_id        uuid         NOT NULL,
      kind           varchar(10)  NOT NULL,
      -- phone: los 10 primeros caracteres de la huella de la llave, y la llave pública (P-256 sin comprimir, base64).
      key_code       varchar(10),
      public_key     varchar(100),
      -- pin: scrypt con sal propia. Nunca los números.
      pin_hash       varchar(200),
      label          varchar(80)  NOT NULL,
      created_at     timestamptz  NOT NULL DEFAULT now(),
      created_by     varchar(80)  NOT NULL,
      revoked_at     timestamptz,
      revoked_by     varchar(80),
      revoked_reason text,
      PRIMARY KEY (tenant_id, id),
      CONSTRAINT ${CRED}_kind_chk CHECK (
        (kind = 'phone' AND key_code IS NOT NULL AND public_key IS NOT NULL AND pin_hash IS NULL)
        OR (kind = 'pin' AND pin_hash IS NOT NULL AND key_code IS NULL AND public_key IS NULL)),
      CONSTRAINT ${CRED}_revoca_chk CHECK (
        (revoked_at IS NULL) = (revoked_by IS NULL) AND (revoked_at IS NULL) = (revoked_reason IS NULL)),
      CONSTRAINT fk_${CRED}_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants (id) ON DELETE RESTRICT,
      CONSTRAINT fk_${CRED}_user FOREIGN KEY (tenant_id, user_id) REFERENCES identity.users (tenant_id, id) ON DELETE RESTRICT
    )`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${CRED}_viva ON commercial.${CRED} (tenant_id, user_id, kind) WHERE revoked_at IS NULL`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${CRED}_key ON commercial.${CRED} (tenant_id, key_code) WHERE key_code IS NOT NULL`);
  await knex.raw(`COMMENT ON TABLE commercial.${CRED} IS
    '[PDV.QR] Con que autoriza en la caja cada persona: su telefono (llave publica) o su PIN de respaldo (huella). Una viva de cada tipo.'`);

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS commercial.${USOS} (
      tenant_id      uuid         NOT NULL,
      -- Lo pone la caja: repetir el envío devuelve lo mismo, no autoriza otra vez.
      id             uuid         NOT NULL,
      warehouse_code varchar(10)  NOT NULL,
      device_id      uuid,
      act            varchar(20)  NOT NULL,
      method         varchar(4)   NOT NULL,
      ok             boolean      NOT NULL,
      -- Por qué no, cuando ok es falso.
      reason         varchar(20),
      -- El mensaje firmado del QR (sin la firma): único entre los aceptados.
      code_ref       varchar(26),
      credential_id  uuid,
      -- De quién era la credencial: quien autorizó, o de quién era la que se rechazó.
      approved_by    uuid,
      asked_by       uuid         NOT NULL,
      created_at     timestamptz  NOT NULL DEFAULT clock_timestamp(),
      PRIMARY KEY (tenant_id, id),
      CONSTRAINT ${USOS}_act_chk CHECK (act IN ('quitar', 'bajar', 'cancelar', 'devolver', 'retiro')),
      CONSTRAINT ${USOS}_method_chk CHECK (method IN ('qr', 'pin')),
      -- Un sí tiene persona y credencial; un no tiene su motivo. Nadie se autoriza a sí mismo.
      CONSTRAINT ${USOS}_ok_chk CHECK (
        (ok AND approved_by IS NOT NULL AND credential_id IS NOT NULL AND reason IS NULL AND approved_by <> asked_by)
        OR (NOT ok AND reason IS NOT NULL)),
      CONSTRAINT ${USOS}_qr_chk CHECK (NOT (ok AND method = 'qr') OR code_ref IS NOT NULL),
      CONSTRAINT fk_${USOS}_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants (id) ON DELETE RESTRICT,
      CONSTRAINT fk_${USOS}_cred FOREIGN KEY (tenant_id, credential_id) REFERENCES commercial.${CRED} (tenant_id, id) ON DELETE RESTRICT
    )`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${USOS}_un_solo_uso ON commercial.${USOS} (tenant_id, code_ref) WHERE ok AND code_ref IS NOT NULL`);
  // El tope de PIN equivocados: por quien lo teclea, en los últimos 15 minutos.
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${USOS}_fallos ON commercial.${USOS} (tenant_id, asked_by, created_at) WHERE NOT ok AND method = 'pin'`);
  await knex.raw(`COMMENT ON TABLE commercial.${USOS} IS
    '[PDV.QR] Cada autorizacion pedida en una caja, aceptada o no: quien la pidio, quien autorizo y para que. Solo se agrega.'`);

  for (const t of [CRED, USOS]) {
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
  await knex.raw(`GRANT UPDATE (${REVOCA.join(', ')}) ON commercial.${CRED} TO app_runtime`);

  // Las huellas de PIN sólo las lee la app: se le quita a cualquier otro rol que las haya heredado por omisión.
  const otros = await knex.raw(`
    SELECT DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END AS rol
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
     WHERE n.nspname = 'commercial' AND c.relname = '${CRED}'
       AND a.grantee <> c.relowner AND a.grantee <> 'app_runtime'::regrole`);
  for (const { rol } of otros.rows) await knex.raw(`REVOKE ALL ON commercial.${CRED} FROM ${rol}`);

  const { rows: [p] } = await knex.raw(`
    SELECT (has_table_privilege('app_runtime', 'commercial.${CRED}', 'SELECT') AND has_table_privilege('app_runtime', 'commercial.${CRED}', 'INSERT')) AS cred_lee,
           has_table_privilege('app_runtime', 'commercial.${CRED}', 'UPDATE') AS cred_upd,
           has_table_privilege('app_runtime', 'commercial.${CRED}', 'DELETE') AS cred_del,
           has_column_privilege('app_runtime', 'commercial.${CRED}', 'revoked_at', 'UPDATE') AS cred_revoca,
           has_column_privilege('app_runtime', 'commercial.${CRED}', 'pin_hash', 'UPDATE') AS cred_pin,
           (has_table_privilege('app_runtime', 'commercial.${USOS}', 'SELECT') AND has_table_privilege('app_runtime', 'commercial.${USOS}', 'INSERT')) AS usos_lee,
           has_table_privilege('app_runtime', 'commercial.${USOS}', 'UPDATE') AS usos_upd,
           has_table_privilege('app_runtime', 'commercial.${USOS}', 'DELETE') AS usos_del`);
  if (!p.cred_lee || !p.cred_revoca || !p.usos_lee || p.cred_upd || p.cred_del || p.cred_pin || p.usos_upd || p.usos_del) {
    throw new Error(`${TAG} los permisos de app_runtime no quedaron como se esperaba: ${JSON.stringify(p)}`);
  }
  console.log(`${TAG} commercial.${CRED} y commercial.${USOS} listas · la app agrega y revoca, no edita ni borra · quitado a ${otros.rows.map((r) => r.rol).join(', ') || 'ningún otro rol'}`);
};

/** Con credenciales o usos dentro no se borra. */
exports.down = async function down(knex) {
  for (const t of [USOS, CRED]) {
    if (!(await knex.schema.withSchema('commercial').hasTable(t))) continue;
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${t}`);
    if (c.n > 0) throw new Error(`${TAG} commercial.${t} tiene ${c.n} fila(s): no se borra`);
    await knex.raw(`DROP TABLE commercial.${t}`);
  }
};
