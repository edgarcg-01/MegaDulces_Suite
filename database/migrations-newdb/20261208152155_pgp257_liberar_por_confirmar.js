'use strict';
/**
 * `[PGP.257]` — **Liberar a mano una factura «por confirmar»**, con su motivo, y que la misma deuda no se pague dos
 * veces. Crea `finance.cutoff_releases` y reparte la clave `FINANCE_CORTE_LIBERAR` (regla 20).
 *
 * El pedido (Francisco, 2026-12-08): «vamos desbloqueando manualmente como van apareciendo para evitar pagos dobles».
 * Lo libera Tesorería o Finanzas desde la lista de «por confirmar» del Calendario; al liberarla, sus copias de Oficinas
 * sin pagar quedan bloqueadas (`blocked_obligation_ids`), y el servidor las rechaza al agendar.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-08) ────────────────────────────────────────────────
 *  · El caso: Bolsas de los Altos, Padre Hidalgo `0000456` ($247,035.89) tiene su copia en Oficinas `0009302` (ref
 *    `10-456`) por el mismo importe y TAMBIÉN sin pagar: una sola deuda en dos bases, ninguna en el Calendario.
 *  · `FINANCE_CORTE_LIBERAR` no la tiene nadie; los 3 puestos que la reciben tienen `FINANCE_PAYMENTS_VER`:
 *    finanzas 3 personas · finanzas_operativo 8 · tesoreria 1.
 *
 * Una liberación VIVA por factura (índice único con `revoked_at IS NULL`); las columnas de revocar quedan para deshacer
 * una por error. Sólo AGREGA la clave donde falta (`permissions -> 'KEY' IS NULL`, nunca el operador `?`).
 *
 * ⚠️ Se aplica antes de soltar, con `apply-one-migration-prod.js`. Después esas personas vuelven a entrar: el permiso
 *    viaja en el JWT armado al login.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'finance.cutoff_releases';
const CLAVE = 'FINANCE_CORTE_LIBERAR';
const ROLES = ['tesoreria', 'finanzas_operativo', 'finanzas'];

exports.TABLA = T;
exports.CLAVE = CLAVE;
exports.ROLES = ROLES;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${T} (
      id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id               uuid NOT NULL,
      entity_ref              text NOT NULL,
      obligation_id           uuid NOT NULL,
      blocked_entity_refs     text[] NOT NULL DEFAULT '{}',
      blocked_obligation_ids  uuid[] NOT NULL DEFAULT '{}',
      reason                  text NOT NULL,
      evidence                jsonb NOT NULL DEFAULT '{}'::jsonb,
      confirmed_unpaid        boolean NOT NULL DEFAULT false,
      created_at              timestamptz NOT NULL DEFAULT now(),
      created_by              text NOT NULL,
      created_by_name         text,
      updated_at              timestamptz NOT NULL DEFAULT now(),
      updated_by              text,
      revoked_at              timestamptz,
      revoked_by              text,
      revoke_reason           text
    )`);

  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS cutoff_releases_${nombre}`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT cutoff_releases_${nombre} CHECK (${expr})`);
  };
  await ck('entity_ref_ck', `entity_ref ~ '^oblig:[0-9]{2}\\|[0-9]{1,3}\\|[0-9]{1,3}\\|[^|[:space:]]{1,20}$' AND left(entity_ref, 9) <> 'oblig:00|'`);
  await ck('reason_ck', `length(btrim(reason)) BETWEEN 10 AND 500`);
  await ck('blocked_ck', `cardinality(blocked_entity_refs) = cardinality(blocked_obligation_ids)`);
  await ck('revoke_ck', `(revoked_at IS NULL AND revoked_by IS NULL AND revoke_reason IS NULL)
                      OR (revoked_at IS NOT NULL AND revoked_by IS NOT NULL AND length(btrim(coalesce(revoke_reason, ''))) >= 3)`);

  // El nombre de quien la desbloqueó (lo que se pinta); `created_by` guarda su usuario (la huella).
  await knex.raw(`ALTER TABLE ${T} ADD COLUMN IF NOT EXISTS created_by_name text`);

  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_cutoff_releases_viva ON ${T} (tenant_id, entity_ref) WHERE revoked_at IS NULL`);

  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS cutoff_releases_tenant ON ${T}`);
  await knex.raw(`CREATE POLICY cutoff_releases_tenant ON ${T} USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
      REVOKE ALL ON ${T} FROM app_runtime;
      GRANT SELECT, INSERT, UPDATE ON ${T} TO app_runtime;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN GRANT SELECT ON ${T} TO dev_ro; END IF;
  END $$`);

  await knex.raw(`COMMENT ON TABLE ${T} IS
    $$[PGP.257] Una factura de sucursal «por confirmar» (corte del 1-oct) que Tesoreria o Finanzas libero a mano, con su
    motivo y la evidencia que vio. Sus copias de Oficinas sin pagar quedan bloqueadas (blocked_obligation_ids): el
    servidor no las deja agendar, para que la misma deuda no se pague dos veces.$$`);

  // La clave, a los 3 puestos (sólo donde falta).
  const r = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || jsonb_build_object(?::text, true)
      WHERE role_name = ANY(?) AND deleted_at IS NULL
        AND permissions -> ?::text IS NULL`,
    [CLAVE, ROLES, CLAVE],
  );
  const { rows } = await knex.raw(
    `SELECT count(DISTINCT rp.role_name)::int AS roles, count(DISTINCT u.id)::int AS personas
       FROM identity.role_permissions rp
       LEFT JOIN identity.users u ON u.tenant_id = rp.tenant_id AND u.role_name = rp.role_name
                                 AND u.activo IS TRUE AND u.deleted_at IS NULL
      WHERE rp.role_name = ANY(?) AND rp.deleted_at IS NULL
        AND (rp.permissions ->> ?::text)::boolean IS TRUE`,
    [ROLES, CLAVE],
  );
  console.log(`  [PGP.257] ${CLAVE}: ${r.rowCount} fila(s) tocadas · ${rows[0].roles} rol(es) con la clave · ${rows[0].personas} persona(s) activa(s)`);
  const existen = await knex('identity.role_permissions').whereIn('role_name', ROLES).whereNull('deleted_at').first('role_name');
  if (existen && rows[0].roles === 0) throw new Error(`[PGP.257] ${CLAVE} no quedó en ningún rol: revisar identity.role_permissions.`);
};

/**
 * Deshace lo del `up`: quita la clave en esos puestos y borra la tabla SÓLO si no tiene liberaciones (una liberación
 * es la huella de quién soltó un candado contra el pago doble: no se pierde con un rollback).
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text
      WHERE role_name = ANY(?) AND (permissions ->> ?::text)::boolean IS TRUE`,
    [CLAVE, ROLES, CLAVE],
  );
  const hay = await knex.raw(`SELECT to_regclass(?) IS NOT NULL AS existe`, [T]);
  if (!hay.rows[0].existe) return;
  // ⛔ Con FORCE ROW LEVEL SECURITY, quien no es superusuario ni salta RLS contaría 0 filas y borraría liberaciones
  // reales: en ese caso la tabla se conserva.
  const ve = (await knex.raw(`SELECT (rolsuper OR rolbypassrls) AS todo FROM pg_roles WHERE rolname = current_user`)).rows[0];
  if (!ve?.todo) { console.log(`  [PGP.257] el rol de la migración no ve todas las filas de ${T} (RLS): se conserva.`); return; }
  const n = (await knex.raw(`SELECT count(*)::int AS n FROM ${T}`)).rows[0].n;
  if (n > 0) { console.log(`  [PGP.257] ${T} tiene ${n} liberación(es): se conserva.`); return; }
  await knex.raw(`DROP TABLE ${T}`);
};
