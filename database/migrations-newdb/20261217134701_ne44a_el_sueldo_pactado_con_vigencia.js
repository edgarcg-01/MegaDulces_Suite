'use strict';
/**
 * `[NE.4.4]` R4a · C0 — **el sueldo pactado vive en la Suite, con vigencia y dueño RH**.
 *
 * Decisiones de Edgar del 2026-12-17: la llave es el usuario de la Suite (quien no ligue queda en la
 * cola para RH); la llave `HR_SUELDO_GESTIONAR` la tienen `tania_solorio` (RH cambia) y
 * `jesus_carrillo` (Dirección ve); y se autoriza **una sola carga** desde el Access, que es R4b y NO
 * vive en esta migración (el repo es público: aquí no entra un solo sueldo).
 *
 * ── Lo medido antes (sólo lectura, 2026-12-17) ─────────────────────────────────────────────────
 *  · En el Access, el recibo de la semana copia el catálogo tal cual: el sueldo a recibir y el
 *    importe de banco son iguales al del catálogo en los 259 recibos de la semana del 4-dic.
 *  · RH cambia unos 16 sueldos al mes (oct-nov): el sueldo NO es un dato fijo, por eso va con
 *    vigencia y se cambia cerrando una y abriendo otra, nunca editando.
 *  · `hr.agreed_salaries` no existe en prod; `HR_SUELDO_GESTIONAR` no la tiene nadie.
 *
 * ── Qué es cada importe (ley 2) ───────────────────────────────────────────────────────────────
 * Centavos enteros en MXN. `weekly_pay_minor` es lo que la persona **recibe a la semana**, sumando
 * banco y efectivo (`basis = 'a_recibir_semanal'`): no es el salario fiscal de NomiPAQ ni lleva o
 * causa impuestos. El desglose (sueldo base, despensa, puntualidad, asistencia) se guarda tal como
 * lo trae el origen, sin derivarlo: la regla del 10 % es de Dirección y no se escribe aquí (ley 5).
 *
 * ── Lo que la base garantiza ──────────────────────────────────────────────────────────────────
 *  · Una persona no tiene dos sueldos el mismo día (exclusión por vigencia).
 *  · Un código del Access no tiene dos renglones abiertos.
 *  · Cerrar una vigencia exige el motivo; el importe no lo puede cambiar la app (no tiene UPDATE
 *    sobre esas columnas): se cambia abriendo otra vigencia.
 *  · Un renglón que ya es de una persona no cambia de persona (disparador).
 *  · Sin RLS y sin `dev_ro`: es sueldo por persona, sólo lo lee la app detrás de la llave.
 *
 * Las pruebas negativas corren aquí mismo y se deshacen. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[ne44a_sueldo_pactado]';
const T_ = 'agreed_salaries';
const TABLA = `hr.${T_}`;
const CLAVE = 'HR_SUELDO_GESTIONAR';
const PERSONAS = ['jesus_carrillo', 'tania_solorio'];
const MARCA = 'migracion_20261217134701';
const NOTA = '[NE.4.4] Sueldo pactado: RH lo cambia (tania_solorio) y Dirección lo ve (jesus_carrillo). Edgar, 2026-12-17.';
const COLUMNAS_QUE_CAMBIAN = ['valid_to', 'ended_note', 'user_id', 'linked_by', 'linked_at', 'updated_at', 'updated_by'];

async function alcanzan(knex, clave) {
  const r = await knex.raw(
    `SELECT u.username
       FROM identity.users u
      WHERE u.activo AND u.deleted_at IS NULL AND COALESCE(
        (SELECT up.allow FROM identity.user_permissions up
          WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
        EXISTS (
          SELECT 1 FROM (
            SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            UNION SELECT u.role_name) roles
          JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))
      ORDER BY 1`,
    [clave, clave],
  );
  return r.rows.map((x) => x.username);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE EXTENSION IF NOT EXISTS btree_gist`);

  // ── 1. La tabla ────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('hr').hasTable(T_))) {
    await knex.schema.withSchema('hr').createTable(T_, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('user_id');                       // la persona en la Suite; NULL = espera que RH la ligue
      t.text('access_code');                   // el número con que el Access la nombra (carga única)
      t.text('access_name');                   // el nombre tal como lo escribe el Access, para ligarla
      t.bigInteger('weekly_pay_minor').notNullable();
      t.bigInteger('base_minor').notNullable();
      t.bigInteger('pantry_minor').notNullable();
      t.bigInteger('punctuality_minor').notNullable();
      t.bigInteger('attendance_minor').notNullable();
      t.text('currency').notNullable().defaultTo('MXN');
      t.text('basis').notNullable().defaultTo('a_recibir_semanal');
      t.text('source').notNullable();          // access | suite
      t.text('authority').notNullable();       // quién decidió este sueldo
      t.date('valid_from').notNullable();
      t.date('valid_to');
      t.text('ended_note');
      t.uuid('idempotency_key');
      t.uuid('linked_by');
      t.timestamp('linked_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.timestamp('deleted_at', { useTz: true });
      t.uuid('deleted_by');
    });
  }
  const ck = async (nombre, def) => {
    await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ${T_}_${nombre}`);
    await knex.raw(`ALTER TABLE ${TABLA} ADD CONSTRAINT ${T_}_${nombre} CHECK (${def})`);
  };
  await ck('importes_ck', `weekly_pay_minor > 0 AND base_minor >= 0 AND pantry_minor >= 0
                           AND punctuality_minor >= 0 AND attendance_minor >= 0`);
  await ck('moneda_ck', `currency = 'MXN' AND basis = 'a_recibir_semanal'`);
  await ck('source_ck', `source IN ('access','suite')`);
  await ck('quien_ck', `user_id IS NOT NULL OR (source = 'access' AND btrim(coalesce(access_code,'')) <> '')`);
  await ck('autoridad_ck', `btrim(authority) <> ''`);
  await ck('vigencia_ck', 'valid_to IS NULL OR valid_to >= valid_from');
  await ck('cierre_ck', `valid_to IS NULL OR btrim(coalesce(ended_note,'')) <> ''`);
  await ck('liga_ck', `(linked_by IS NULL) = (linked_at IS NULL)`);

  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ${T_}_user_fk`);
  await knex.raw(`ALTER TABLE ${TABLA} ADD CONSTRAINT ${T_}_user_fk
                    FOREIGN KEY (tenant_id, user_id) REFERENCES identity.users (tenant_id, id)`);
  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ${T_}_sin_solape`);
  await knex.raw(`
    ALTER TABLE ${TABLA} ADD CONSTRAINT ${T_}_sin_solape
      EXCLUDE USING gist (
        tenant_id WITH =,
        user_id WITH =,
        daterange(valid_from, COALESCE(valid_to, 'infinity'::date), '[]') WITH &&
      ) WHERE (deleted_at IS NULL AND user_id IS NOT NULL)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${T_}_access_abierto_ux
                    ON ${TABLA} (tenant_id, access_code) WHERE valid_to IS NULL AND deleted_at IS NULL AND access_code IS NOT NULL`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${T_}_idempotencia_ux
                    ON ${TABLA} (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ${T_}_user_ix ON ${TABLA} (tenant_id, user_id, valid_from)`);

  // Un renglón que ya es de una persona no cambia de persona: corregir es cerrar y abrir otro.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION hr.agreed_salaries_persona_fija() RETURNS trigger LANGUAGE plpgsql AS $fn$
    BEGIN
      IF OLD.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id THEN
        RAISE EXCEPTION 'agreed_salaries_persona_fija: el sueldo % ya es de otra persona', OLD.id USING ERRCODE = 'check_violation';
      END IF;
      RETURN NEW;
    END $fn$`);
  await knex.raw(`DROP TRIGGER IF EXISTS ${T_}_persona_fija ON ${TABLA}`);
  await knex.raw(`CREATE TRIGGER ${T_}_persona_fija BEFORE UPDATE ON ${TABLA}
                    FOR EACH ROW EXECUTE FUNCTION hr.agreed_salaries_persona_fija()`);
  await knex.raw(`COMMENT ON TABLE ${TABLA} IS '[NE.4.4] El sueldo pactado de cada persona: lo que recibe a la semana (banco + efectivo), en centavos MXN, con su desglose tal como lo trae el origen. Cambiar = cerrar la vigencia y abrir otra. user_id NULL = viene del Access y espera que RH la ligue. Sueldo por persona: sin dev_ro.'`);

  // ── 2. Aislamiento y permisos (ley 8) ──────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE ${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${T_}_tenant ON ${TABLA}`);
  await knex.raw(`CREATE POLICY ${T_}_tenant ON ${TABLA}
                    USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  for (const rol of ['app_runtime', 'dev_ro']) {
    const { rows } = await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname = ?`, [rol]);
    if (!rows.length) continue;
    await knex.raw(`REVOKE ALL ON ${TABLA} FROM ${rol}`);
    if (rol === 'app_runtime') {
      await knex.raw(`GRANT SELECT, INSERT ON ${TABLA} TO app_runtime`);
      await knex.raw(`GRANT UPDATE (${COLUMNAS_QUE_CAMBIAN.join(', ')}) ON ${TABLA} TO app_runtime`);
    }
  }

  // ── 3. Pruebas negativas contra esta base, y se deshacen ───────────────────────────────
  const T = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id
    ?? '00000000-0000-0000-0000-00000000d01c';
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
  await knex.raw('SAVEPOINT pruebas_ne44a');
  const debeFallar = async (nombre, sql, params, patron) => {
    await knex.raw(`SAVEPOINT ${nombre}`);
    let err = null;
    try { await knex.raw(sql, params); } catch (e) { err = e; }
    await knex.raw(`ROLLBACK TO SAVEPOINT ${nombre}`);
    if (!err) throw new Error(`${TAG} ⛔ la base ACEPTÓ ${nombre}`);
    if (!patron.test(String(err.message))) throw new Error(`${TAG} ⛔ ${nombre} falló por otra cosa: ${String(err.message).split('\n')[0]}`);
    return nombre;
  };
  const ins = `INSERT INTO ${TABLA} (tenant_id, access_code, weekly_pay_minor, base_minor, pantry_minor, punctuality_minor,
                 attendance_minor, source, authority, valid_from) VALUES (?, ?, ?, 0, 0, 0, 0, 'access', 'prueba', ?)`;
  await knex.raw(ins, [T, 'PRUEBA-NE44', 100000, '2030-01-01']);
  const r = [];
  r.push(await debeFallar('access_doble', ins, [T, 'PRUEBA-NE44', 120000, '2030-02-01'], /access_abierto_ux|duplicate key/i));
  r.push(await debeFallar('importe_cero', ins, [T, 'PRUEBA-NE44-B', 0, '2030-01-01'], /importes_ck/i));
  r.push(await debeFallar('sin_persona_ni_codigo',
    `INSERT INTO ${TABLA} (tenant_id, weekly_pay_minor, base_minor, pantry_minor, punctuality_minor, attendance_minor, source, authority, valid_from)
     VALUES (?, 100000, 0, 0, 0, 0, 'suite', 'prueba', '2030-01-01')`, [T], /quien_ck/i));
  r.push(await debeFallar('sin_autoridad',
    `INSERT INTO ${TABLA} (tenant_id, access_code, weekly_pay_minor, base_minor, pantry_minor, punctuality_minor, attendance_minor, source, authority, valid_from)
     VALUES (?, 'PRUEBA-NE44-C', 100000, 0, 0, 0, 0, 'access', '  ', '2030-01-01')`, [T], /autoridad_ck/i));
  r.push(await debeFallar('cierre_sin_motivo',
    `UPDATE ${TABLA} SET valid_to = '2030-12-31' WHERE access_code = 'PRUEBA-NE44'`, [], /cierre_ck/i));
  r.push(await debeFallar('otra_moneda',
    `INSERT INTO ${TABLA} (tenant_id, access_code, weekly_pay_minor, base_minor, pantry_minor, punctuality_minor, attendance_minor, currency, source, authority, valid_from)
     VALUES (?, 'PRUEBA-NE44-D', 100000, 0, 0, 0, 0, 'USD', 'access', 'prueba', '2030-01-01')`, [T], /moneda_ck/i));
  // Con una persona real de esta base (si la hay): el solape y la persona fija.
  const persona = (await knex.raw(`SELECT id FROM identity.users WHERE tenant_id = ? ORDER BY id LIMIT 1`, [T])).rows[0]?.id;
  if (persona) {
    const insU = `INSERT INTO ${TABLA} (tenant_id, user_id, weekly_pay_minor, base_minor, pantry_minor, punctuality_minor,
                    attendance_minor, source, authority, valid_from) VALUES (?, ?, 100000, 0, 0, 0, 0, 'suite', 'prueba', ?) RETURNING id`;
    const { rows: [u] } = await knex.raw(insU, [T, persona, '2031-01-01']);
    r.push(await debeFallar('dos_sueldos_el_mismo_dia', insU, [T, persona, '2031-06-01'], /sin_solape|exclusion constraint/i));
    const otra = (await knex.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND id <> ? ORDER BY id LIMIT 1`, [T, persona])).rows[0]?.id;
    if (otra) {
      r.push(await debeFallar('cambiar_de_persona', `UPDATE ${TABLA} SET user_id = ? WHERE id = ?`, [otra, u.id], /persona_fija/i));
    }
    // Control: cerrar con motivo se acepta y deja la fecha libre para otra vigencia.
    await knex.raw(`UPDATE ${TABLA} SET valid_to = '2031-03-31', ended_note = 'prueba' WHERE id = ?`, [u.id]);
    await knex.raw(insU, [T, persona, '2031-04-01']);
  }
  await knex.raw('ROLLBACK TO SAVEPOINT pruebas_ne44a');
  const { rows: [quedo] } = await knex.raw(`SELECT count(*)::int AS n FROM ${TABLA} WHERE authority = 'prueba'`);
  if (quedo.n !== 0) throw new Error(`${TAG} las pruebas dejaron ${quedo.n} fila(s) en ${TABLA}`);
  console.log(`${TAG} ${TABLA} · ${r.length} rechazos probados en rojo: ${r.join(', ')}`);
  if (persona) console.log(`${TAG}   ✓ control: cerrar con motivo se acepta y la fecha queda libre`);

  // ── 4. La llave, por persona (decisión de Edgar del 2026-12-17) ────────────────────────
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) {
    console.log(`${TAG} sin el tenant mega_dulces en esta base: la llave no se reparte aquí`);
    return;
  }
  const hayCuentas = (await knex.raw(`SELECT count(*)::int AS n FROM identity.users WHERE tenant_id = ? AND username = ANY(?)`, [tenant, PERSONAS])).rows[0].n;
  if (hayCuentas === 0) {
    console.log(`${TAG} las cuentas no existen en esta base (no es prod): la llave no se reparte aquí`);
    return;
  }
  for (const username of PERSONAS) {
    const u = (await knex.raw(
      `SELECT id FROM identity.users WHERE tenant_id = ? AND username = ? AND activo AND deleted_at IS NULL`,
      [tenant, username],
    )).rows[0];
    if (!u) throw new Error(`${TAG} No existe o está inactiva la cuenta '${username}'.`);
    await knex.raw(
      `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
            VALUES (?, ?, ?, true, ?, ?, now(), now())
       ON CONFLICT (tenant_id, user_id, permission_key)
       DO UPDATE SET allow = true, nota = EXCLUDED.nota, granted_by_username = EXCLUDED.granted_by_username, updated_at = now()`,
      [tenant, u.id, CLAVE, NOTA, MARCA],
    );
  }
  const quienes = await alcanzan(knex, CLAVE);
  console.log(`${TAG} ${CLAVE}: la alcanzan ${quienes.length} persona(s): ${quienes.join(', ')}`);
  const sobran = quienes.filter((x) => !PERSONAS.includes(x));
  const faltan = PERSONAS.filter((x) => !quienes.includes(x));
  if (sobran.length || faltan.length) {
    throw new Error(`${TAG} El reparto no quedó en ${PERSONAS.join(' y ')}. Sobran: ${sobran.join(', ') || '-'} · faltan: ${faltan.join(', ') || '-'}`);
  }
};

/** Deshace lo que hizo el `up`, y sólo si la tabla sigue vacía: un sueldo cargado no se borra. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (tenant) {
    await knex.raw(`DELETE FROM identity.user_permissions WHERE tenant_id = ? AND permission_key = ? AND granted_by_username = ?`, [tenant, CLAVE, MARCA]);
  }
  if (!(await knex.schema.withSchema('hr').hasTable(T_))) return;
  const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM ${TABLA}`);
  if (c.n > 0) throw new Error(`${TAG} ${TABLA} tiene ${c.n} sueldo(s): no se borran`);
  await knex.raw(`DROP TABLE IF EXISTS ${TABLA}`);
  await knex.raw(`DROP FUNCTION IF EXISTS hr.agreed_salaries_persona_fija()`);
};
