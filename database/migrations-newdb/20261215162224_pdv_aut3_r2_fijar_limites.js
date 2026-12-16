'use strict';
/**
 * `[PDV.AUT]` AUT.3 R2 — **Quien supervisa fija el límite de la gaveta desde la Suite.** Plan:
 * `docs/IMPLEMENTACION/FASES/FASE_PDV_PUNTO_DE_VENTA.md` §0.1f, decisiones DL1–DL4 de Edgar (2026-12-15).
 *
 * R1 dejó `commercial.pos_cash_limits` de sólo lectura para la app. Esta migración abre lo justo para dos actos, y nada
 * más (ley 3: lo asentado no se edita):
 *
 *  · **Fijar** una regla: se INSERTA, siempre desde hoy. Si ya regía otra para el mismo alcance, termina hoy
 *    (`valid_to`, con quién y cuándo); si esa otra empezó HOY MISMO —un error de dedo que se corrige en el día—, no hay
 *    día en que haya regido sola, y se **anula** (`cancelled_*`, con por qué). Una regla anulada no cuenta para el
 *    `EXCLUDE` ni para la caja, pero queda en la tabla con su dueño.
 *  · **Quitar** una regla: lo mismo sin una nueva (la caja vuelve a la regla de su sucursal, o a «sin límite»).
 *
 * ── Lo que la app puede tocar, columna por columna ───────────────────────────────────────────
 * `INSERT`, y `UPDATE` sólo de las columnas del cierre y de la anulación. Aviso, máximo, alcance, vigencia de inicio y
 * dueño no se pueden cambiar: ni con el permiso de columna, ni con un trigger que lo impide también al dueño de la
 * tabla. Un cierre o una anulación no se rehacen (el trigger lo frena). `DELETE`, nunca.
 *
 * ── La llave (DL2) ───────────────────────────────────────────────────────────────────────────
 * `STORE_POS_LIMITE_FIJAR` a `supervisor`, `direccion` y `superadmin`; no a la encargada. Medido en prod el
 * 2026-12-15 (clúster `7688376744939610156`): `supervisor` tiene 1 persona viva y `direccion` 3. Idempotente: sólo pone
 * la llave donde no existe (`-> ? IS NULL`), así que un `false` puesto a mano se respeta y se reporta. Quien la recibe
 * tiene que volver a entrar: el JWT trae los permisos.
 *
 * ── Probado aquí mismo (ley 16) ──────────────────────────────────────────────────────────────
 * Dentro de un savepoint que se revierte: una regla anulada deja entrar otra para el mismo día; cambiar el aviso, volver
 * a cerrar o volver a anular una regla, y borrarla, los frena la base. Si la base aceptara cualquiera, la migración
 * falla y no se registra. Los permisos de `app_runtime` se verifican columna por columna.
 *
 * Idempotente. Tabla con pocas filas (las reglas que se hayan fijado). No escribe en Kepler.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_aut3_r2_fijar_limites]';
const TABLA = 'pos_cash_limits';
const SIN_EQUIPO = '00000000-0000-0000-0000-000000000000';
const LLAVE = 'STORE_POS_LIMITE_FIJAR';
const ROLES = ['supervisor', 'direccion', 'superadmin'];
/** Lo que la app puede cambiar de una regla: su cierre y su anulación. Nada más. */
const COLUMNAS_DEL_CIERRE = ['valid_to', 'closed_by', 'closed_at', 'cancelled_at', 'cancelled_by', 'cancel_reason'];

/** Las PERSONAS vivas que alcanzan la llave por las TRES vías: rol de la ficha, roles complementarios y override. */
async function cuantas(knex, tenant) {
  const r = await knex.raw(
    `SELECT count(*)::int AS n
       FROM identity.users u
      WHERE u.tenant_id = ? AND u.activo AND u.deleted_at IS NULL AND COALESCE(
        (SELECT up.allow FROM identity.user_permissions up
          WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
        EXISTS (
          SELECT 1 FROM (
            SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            UNION SELECT u.role_name) roles
          JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))`,
    [tenant, LLAVE, LLAVE],
  );
  return r.rows[0].n;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) {
    throw new Error(`${TAG} falta commercial.${TABLA}: se aplica después de 20261215140907_pdv_aut3_limites_de_la_gaveta`);
  }

  // ── La anulación ──────────────────────────────────────────────────────────────────────────
  for (const [col, tipo] of [['cancelled_at', 'timestamptz'], ['cancelled_by', 'varchar(80)'], ['cancel_reason', 'text']]) {
    if (!(await knex.schema.withSchema('commercial').hasColumn(TABLA, col))) {
      await knex.raw(`ALTER TABLE commercial.${TABLA} ADD COLUMN ${col} ${tipo}`);
    }
  }
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_anulacion_chk`);
  await knex.raw(`
    ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_anulacion_chk CHECK (
      (cancelled_at IS NULL) = (cancelled_by IS NULL)
      AND (cancelled_at IS NULL) = (cancel_reason IS NULL)
      AND (cancel_reason IS NULL OR btrim(cancel_reason) <> '')
      -- Una regla termina o se anula, no las dos cosas.
      AND NOT (cancelled_at IS NOT NULL AND closed_at IS NOT NULL))`);
  await knex.raw(`COMMENT ON COLUMN commercial.${TABLA}.cancelled_at IS
    '[PDV.AUT] AUT.3 R2 La regla se anulo (se cambio el mismo dia en que empezo): no cuenta para la caja ni para el solape.'`);

  // ── El solape, ahora sin las anuladas ─────────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_sin_solape`);
  await knex.raw(`
    ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_sin_solape
      EXCLUDE USING gist (
        tenant_id WITH =,
        warehouse_code WITH =,
        (COALESCE(device_id, '${SIN_EQUIPO}'::uuid)) WITH =,
        daterange(valid_from, valid_to, '[)') WITH &&
      ) WHERE (cancelled_at IS NULL)`);

  // ── Lo asentado no se edita (ley 3), tampoco por el dueño de la tabla ─────────────────────
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.pos_cash_limits_inmutable() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Una regla del límite de gaveta no se borra: se termina o se anula.' USING ERRCODE = '55000';
      END IF;
      IF (NEW.tenant_id, NEW.id, NEW.warehouse_code, NEW.device_id, NEW.warn_at, NEW.max_at, NEW.currency,
          NEW.valid_from, NEW.set_by, NEW.reason, NEW.created_at)
         IS DISTINCT FROM
         (OLD.tenant_id, OLD.id, OLD.warehouse_code, OLD.device_id, OLD.warn_at, OLD.max_at, OLD.currency,
          OLD.valid_from, OLD.set_by, OLD.reason, OLD.created_at) THEN
        RAISE EXCEPTION 'Una regla del límite de gaveta no se edita: se fija otra.' USING ERRCODE = '55000';
      END IF;
      IF OLD.valid_to IS NOT NULL AND NEW.valid_to IS DISTINCT FROM OLD.valid_to THEN
        RAISE EXCEPTION 'Esa regla ya terminó.' USING ERRCODE = '55000';
      END IF;
      IF OLD.closed_at IS NOT NULL AND (NEW.closed_at, NEW.closed_by) IS DISTINCT FROM (OLD.closed_at, OLD.closed_by) THEN
        RAISE EXCEPTION 'Esa regla ya terminó.' USING ERRCODE = '55000';
      END IF;
      IF OLD.cancelled_at IS NOT NULL AND (NEW.cancelled_at, NEW.cancelled_by, NEW.cancel_reason)
         IS DISTINCT FROM (OLD.cancelled_at, OLD.cancelled_by, OLD.cancel_reason) THEN
        RAISE EXCEPTION 'Esa regla ya se anuló.' USING ERRCODE = '55000';
      END IF;
      RETURN NEW;
    END
    $fn$`);
  await knex.raw(`DROP TRIGGER IF EXISTS ${TABLA}_inmutable ON commercial.${TABLA}`);
  await knex.raw(`
    CREATE TRIGGER ${TABLA}_inmutable BEFORE UPDATE OR DELETE ON commercial.${TABLA}
      FOR EACH ROW EXECUTE FUNCTION commercial.pos_cash_limits_inmutable()`);

  // ── Lo que la app puede escribir ──────────────────────────────────────────────────────────
  await knex.raw(`REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON commercial.${TABLA} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT ON commercial.${TABLA} TO app_runtime`);
  await knex.raw(`GRANT UPDATE (${COLUMNAS_DEL_CIERRE.join(', ')}) ON commercial.${TABLA} TO app_runtime`);
  const { rows: [p] } = await knex.raw(`
    SELECT has_table_privilege('app_runtime', 'commercial.${TABLA}', 'SELECT') AS sel,
           has_table_privilege('app_runtime', 'commercial.${TABLA}', 'INSERT') AS ins,
           has_table_privilege('app_runtime', 'commercial.${TABLA}', 'UPDATE') AS upd_tabla,
           has_table_privilege('app_runtime', 'commercial.${TABLA}', 'DELETE') AS del,
           has_column_privilege('app_runtime', 'commercial.${TABLA}', 'valid_to', 'UPDATE') AS upd_cierre,
           has_column_privilege('app_runtime', 'commercial.${TABLA}', 'cancelled_at', 'UPDATE') AS upd_anula,
           has_column_privilege('app_runtime', 'commercial.${TABLA}', 'warn_at', 'UPDATE') AS upd_aviso,
           has_column_privilege('app_runtime', 'commercial.${TABLA}', 'max_at', 'UPDATE') AS upd_maximo,
           has_column_privilege('app_runtime', 'commercial.${TABLA}', 'valid_from', 'UPDATE') AS upd_desde,
           has_column_privilege('app_runtime', 'commercial.${TABLA}', 'warehouse_code', 'UPDATE') AS upd_sucursal`);
  const bien = p.sel && p.ins && !p.upd_tabla && !p.del && p.upd_cierre && p.upd_anula
    && !p.upd_aviso && !p.upd_maximo && !p.upd_desde && !p.upd_sucursal;
  if (!bien) throw new Error(`${TAG} los permisos de app_runtime no quedaron como se esperaba: ${JSON.stringify(p)}`);

  // ── La PRUEBA NEGATIVA, contra esta misma base ────────────────────────────────────────────
  const T = '00000000-0000-0000-0000-00000000d01c';
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
  await knex.raw('SAVEPOINT prueba_r2');
  const meter = async (desde) => (await knex.raw(
    `INSERT INTO commercial.${TABLA} (tenant_id, warehouse_code, warn_at, max_at, valid_from, set_by, reason)
     VALUES (?, 'ZZPRUEBA', 100, 200, ?::date, 'prueba de la migración', 'AUT.3 R2') RETURNING id`, [T, desde])).rows[0].id;
  const rechaza = async (fn) => {
    await knex.raw('SAVEPOINT intento');
    // El código de Postgres, no el texto: knex antepone el SQL al mensaje (lección de R1, 2026-12-15).
    try { await fn(); } catch (e) { await knex.raw('ROLLBACK TO SAVEPOINT intento'); return String(e.code); }
    await knex.raw('ROLLBACK TO SAVEPOINT intento');
    return null;
  };
  const a = await meter('2030-01-01');
  // Anular la del mismo día deja entrar la que la corrige; sin anularla, no entra (el control).
  const sinAnular = await rechaza(() => meter('2030-01-01'));
  await knex.raw(
    `UPDATE commercial.${TABLA} SET cancelled_at = now(), cancelled_by = 'prueba', cancel_reason = 'se corrigió' WHERE tenant_id = ? AND id = ?`, [T, a]);
  const trasAnular = await rechaza(() => meter('2030-01-01'));
  const reAnular = await rechaza(() => knex.raw(
    `UPDATE commercial.${TABLA} SET cancel_reason = 'otra' WHERE tenant_id = ? AND id = ?`, [T, a]));
  const editarAviso = await rechaza(() => knex.raw(
    `UPDATE commercial.${TABLA} SET warn_at = 150 WHERE tenant_id = ? AND id = ?`, [T, a]));
  const b = await meter('2031-01-01');
  await knex.raw(
    `UPDATE commercial.${TABLA} SET valid_to = '2031-02-01', closed_by = 'prueba', closed_at = now() WHERE tenant_id = ? AND id = ?`, [T, b]);
  const reCerrar = await rechaza(() => knex.raw(
    `UPDATE commercial.${TABLA} SET valid_to = '2031-03-01' WHERE tenant_id = ? AND id = ?`, [T, b]));
  const terminarYAnular = await rechaza(() => knex.raw(
    `UPDATE commercial.${TABLA} SET cancelled_at = now(), cancelled_by = 'prueba', cancel_reason = 'x' WHERE tenant_id = ? AND id = ?`, [T, b]));
  const borrar = await rechaza(() => knex.raw(`DELETE FROM commercial.${TABLA} WHERE tenant_id = ? AND id = ?`, [T, b]));
  await knex.raw('ROLLBACK TO SAVEPOINT prueba_r2');

  const esperado = { sinAnular: '23P01', trasAnular: null, reAnular: '55000', editarAviso: '55000', reCerrar: '55000', terminarYAnular: '23514', borrar: '55000' };
  const visto = { sinAnular, trasAnular, reAnular, editarAviso, reCerrar, terminarYAnular, borrar };
  if (JSON.stringify(visto) !== JSON.stringify(esperado)) {
    throw new Error(`${TAG} ⛔ la base no frenó lo que tenía que frenar. Esperado ${JSON.stringify(esperado)}, visto ${JSON.stringify(visto)}`);
  }
  const { rows: [quedan] } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${TABLA} WHERE warehouse_code = 'ZZPRUEBA'`);
  if (quedan.n !== 0) throw new Error(`${TAG} la prueba dejó ${quedan.n} fila(s): el rollback no limpió`);

  // ── El reparto de la llave (ley 8) ────────────────────────────────────────────────────────
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) {
    console.log(`${TAG} reglas: anular, cerrar e insertar abiertos a la app; lo demás frenado · sin el tenant mega_dulces: nada que repartir.`);
    return;
  }
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
  const puestas = [];
  for (const rol of ROLES) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
        RETURNING role_name`,
      [LLAVE, tenant, rol, LLAVE],
    );
    if (r.rows.length) puestas.push(rol);
  }
  const existen = (await knex('identity.role_permissions').where({ tenant_id: tenant }).whereNull('deleted_at')
    .whereIn('role_name', ROLES).select('role_name')).map((x) => x.role_name);
  const faltan = ROLES.filter((r) => !existen.includes(r));
  if (faltan.length) console.log(`  ⚠️ ${TAG} ${LLAVE}: roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);
  const conFalse = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
    [tenant, ROLES, LLAVE],
  );
  if (conFalse.rows.length) console.log(`  ⚠️ ${TAG} ${LLAVE}: siguen en false explícito: ${conFalse.rows.map((x) => x.role_name).join(', ')}`);
  const n = await cuantas(knex, tenant);
  const enRoles = (await knex.raw(
    `SELECT count(*)::int AS n FROM identity.users WHERE tenant_id = ? AND activo AND deleted_at IS NULL AND lower(role_name) = ANY(?::text[])`,
    [tenant, ROLES],
  )).rows[0].n;
  // ⛔ Ley 8: si hay gente viva en esos roles y nadie alcanza la llave, la pantalla nace sin quién la use.
  if (enRoles > 0 && n === 0) throw new Error(`${TAG} hay ${enRoles} persona(s) en esos roles y NADIE alcanza ${LLAVE}. Revisa el reparto.`);
  console.log(`${TAG} reglas: anular, cerrar e insertar abiertos a la app; editar, re-cerrar y borrar frenados · ${LLAVE} puesta en ${puestas.length ? puestas.join(', ') : '(ninguno: ya la tenían)'} · la alcanzan ${n} persona(s) viva(s).`);
};

/**
 * Quita la llave y vuelve la tabla a sólo lectura. La anulación y su solape se quedan si ya hay reglas anuladas: sin la
 * condición, dos reglas (la anulada y su corrección) chocarían y la base no volvería a aceptar el `EXCLUDE`.
 */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (tenant) {
    await knex.raw(
      `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
        WHERE tenant_id = ? AND (permissions -> ?)::text = 'true'`,
      [LLAVE, tenant, LLAVE],
    );
  }
  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) return;
  await knex.raw(`REVOKE INSERT, UPDATE ON commercial.${TABLA} FROM app_runtime`);
  await knex.raw(`GRANT SELECT ON commercial.${TABLA} TO app_runtime`);
};
