'use strict';
/**
 * `[CB.118]` R2 · C0 — **qué tarjeta es cada una, de qué sucursal y quién la trae**, con vigencia.
 *
 * Decisión de Edgar del 2026-12-31 (DTJ6): Finanzas lo confirma una vez, prellenado con lo que dice Kepler, y cada cambio
 * lleva su fecha. Plan: `docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md` §6b.
 *
 * ── Lo medido antes (sólo lectura, 2026-12-31) ─────────────────────────────────────────────────
 *  · 28 tarjetas en la descarga del banco, y los últimos 4 dígitos las distinguen todas.
 *  · Ningún sistema dice quién trae cada una: `logistics.vehicle_assignments` está vacía, y de los vehículos dados de alta
 *    pocos tienen nombre. Los textos de Kepler dicen qué unidad es en 8 de las 28.
 *  · Las que más se usan pagan varios camiones y rutas: por eso «qué es» es un texto y no una liga a un vehículo.
 *
 * ── Lo que la base garantiza ──────────────────────────────────────────────────────────────────
 *  · Una tarjeta no tiene dos dueños el mismo día (exclusión por vigencia).
 *  · Cerrar o anular exige decir por qué; lo confirmado no se edita ni se borra: se cierra y se abre otro tramo, y una
 *    corrección lo deja anulado con quién y cuándo (la app no tiene DELETE ni UPDATE sobre lo que se confirmó).
 *  · ⛔ De la tarjeta sólo caben 4 dígitos: el número completo no se puede guardar.
 *  · Repetir el mismo intento no duplica (`idempotency_key` al confirmar, `ended_key` al dar de baja).
 *
 * No siembra nada: las tarjetas salen de la descarga del banco y la persona, de la nómina. No reparte permisos: usa
 * `FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR`, que ya está repartido.
 *
 * Las pruebas negativas corren aquí mismo y se deshacen. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[cb118_tarjetas]';
const T_ = 'bank_card_assignments';
const TABLA = `finance.${T_}`;
/** Lo único que la app puede cambiar de un renglón: cómo y cuándo terminó. */
const COLUMNAS_QUE_CAMBIAN = ['valid_to', 'ended_reason', 'ended_key', 'updated_at', 'updated_by', 'deleted_at', 'deleted_by'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw('CREATE EXTENSION IF NOT EXISTS btree_gist');

  if (!(await knex.schema.withSchema('finance').hasTable(T_))) {
    await knex.schema.withSchema('finance').createTable(T_, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.text('account_label').notNullable();      // la cuenta del banco, como en finance.bank_accounts
      t.text('card_last4').notNullable();
      t.text('usage_label').notNullable();        // qué unidad o ruta es, en palabras
      t.text('kepler_branch').notNullable();      // de qué sucursal es el gasto
      t.text('holder_employee_code');             // quién la trae: su clave de nómina…
      t.text('holder_name');                      // …o su nombre, si no está en ella. Los dos NULL = se queda en la sucursal
      t.date('valid_from').notNullable();
      t.date('valid_to');                         // el último día que valió; NULL = vigente
      t.text('ended_reason');                     // cambio | baja | correccion
      t.text('confirmed_by_name').notNullable();
      t.uuid('idempotency_key').notNullable();
      t.uuid('ended_key');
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
  await ck('tarjeta_ck', `card_last4 ~ '^[0-9]{4}$' AND btrim(account_label) <> ''`);
  await ck('uso_ck', `btrim(usage_label) <> '' AND length(usage_label) <= 60`);
  // ⛔ Un número de tarjeta completo tampoco cabe escrito en el texto libre.
  await ck('sin_numero_ck', `usage_label !~ '([0-9][ -]*){13,}' AND coalesce(holder_name, '') !~ '([0-9][ -]*){13,}'`);
  await ck('sucursal_ck', `kepler_branch ~ '^[0-9]{2}$'`);
  await ck('quien_ck', `(holder_employee_code IS NULL OR holder_name IS NULL)
                        AND (holder_employee_code IS NULL OR btrim(holder_employee_code) <> '')
                        AND (holder_name IS NULL OR (btrim(holder_name) <> '' AND length(holder_name) <= 80))`);
  await ck('vigencia_ck', 'valid_to IS NULL OR valid_to >= valid_from');
  await ck('cierre_ck', `CASE WHEN deleted_at IS NOT NULL THEN ended_reason = 'correccion' AND ended_reason IS NOT NULL
                              WHEN valid_to IS NOT NULL THEN ended_reason IN ('cambio', 'baja') AND ended_reason IS NOT NULL
                              ELSE ended_reason IS NULL END`);
  await ck('confirmo_ck', `btrim(confirmed_by_name) <> ''`);

  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ${T_}_sin_solape`);
  await knex.raw(`
    ALTER TABLE ${TABLA} ADD CONSTRAINT ${T_}_sin_solape
      EXCLUDE USING gist (
        tenant_id WITH =,
        account_label WITH =,
        card_last4 WITH =,
        daterange(valid_from, COALESCE(valid_to, 'infinity'::date), '[]') WITH &&
      ) WHERE (deleted_at IS NULL)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${T_}_intento_ux ON ${TABLA} (tenant_id, idempotency_key)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${T_}_baja_ux ON ${TABLA} (tenant_id, ended_key) WHERE ended_key IS NOT NULL`);
  await knex.raw(`COMMENT ON TABLE ${TABLA} IS '[CB.118] Qué unidad o ruta es cada tarjeta de la empresa, de qué sucursal y quién la trae, del día valid_from al valid_to. Lo confirma una persona de Finanzas. Cambiar = cerrar el tramo y abrir otro; corregir = anular (deleted_at) y abrir otro. Sólo los últimos 4 dígitos.'`);

  // ── Aislamiento y permisos (ley 8) ─────────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE ${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${T_}_tenant ON ${TABLA}`);
  await knex.raw(`CREATE POLICY ${T_}_tenant ON ${TABLA}
                    USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  for (const rol of ['app_runtime', 'dev_ro']) {
    const { rows } = await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [rol]);
    if (!rows.length) continue;
    await knex.raw(`REVOKE ALL ON ${TABLA} FROM ${rol}`);
    if (rol === 'app_runtime') {
      await knex.raw(`GRANT SELECT, INSERT ON ${TABLA} TO app_runtime`);
      await knex.raw(`GRANT UPDATE (${COLUMNAS_QUE_CAMBIAN.join(', ')}) ON ${TABLA} TO app_runtime`);
    } else await knex.raw(`GRANT SELECT ON ${TABLA} TO dev_ro`);
  }

  // ── Pruebas negativas contra esta base, y se deshacen ──────────────────────────────────
  const T = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id
    ?? '00000000-0000-0000-0000-00000000d01c';
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
  await knex.raw('SAVEPOINT pruebas_cb118');
  const rechazos = [];
  const debeFallar = async (nombre, cambios, patron) => {
    await knex.raw(`SAVEPOINT ${nombre}`);
    let err = null;
    try { await cambios(); } catch (e) { err = e; }
    await knex.raw(`ROLLBACK TO SAVEPOINT ${nombre}`);
    if (!err) throw new Error(`${TAG} ⛔ la base ACEPTÓ ${nombre}`);
    if (!patron.test(String(err.message))) throw new Error(`${TAG} ⛔ ${nombre} falló por otra cosa: ${String(err.message).split('\n')[0]}`);
    rechazos.push(nombre);
  };
  const base = { tenant_id: T, account_label: 'PRUEBA-CB118', card_last4: '0000', usage_label: 'Ruta de prueba', kepler_branch: '00', valid_from: '2030-01-01', confirmed_by_name: 'prueba' };
  const nueva = async (x = {}) => (await knex(TABLA).insert({ ...base, idempotency_key: knex.raw('gen_random_uuid()'), ...x }).returning('id'))[0].id;
  const id = await nueva();
  await debeFallar('dos_duenos_el_mismo_dia', () => nueva({ valid_from: '2030-06-01' }), /sin_solape|exclusion constraint/i);
  await debeFallar('numero_completo', () => nueva({ card_last4: '0000000000000000' }), /tarjeta_ck/i);
  await debeFallar('numero_completo_en_el_texto', () => nueva({ card_last4: '0001', usage_label: 'Ruta 0000 0000 0000 0000' }), /sin_numero_ck/i);
  await debeFallar('sin_decir_que_es', () => nueva({ card_last4: '0001', usage_label: '  ' }), /uso_ck/i);
  await debeFallar('dos_formas_de_decir_quien', () => nueva({ card_last4: '0001', holder_employee_code: '1', holder_name: 'Prueba' }), /quien_ck/i);
  await debeFallar('cierre_sin_motivo', () => knex(TABLA).where({ id }).update({ valid_to: '2030-12-31' }), /cierre_ck/i);
  await debeFallar('anular_sin_motivo', () => knex(TABLA).where({ id }).update({ deleted_at: knex.fn.now() }), /cierre_ck/i);
  await debeFallar('termina_antes_de_empezar', () => knex(TABLA).where({ id }).update({ valid_to: '2029-12-31', ended_reason: 'baja' }), /vigencia_ck/i);
  // Control: cerrar con motivo deja libre el día siguiente, y lo anulado no estorba.
  await knex(TABLA).where({ id }).update({ valid_to: '2030-03-31', ended_reason: 'cambio' });
  const otra = await nueva({ valid_from: '2030-04-01' });
  await knex(TABLA).where({ id: otra }).update({ deleted_at: knex.fn.now(), ended_reason: 'correccion' });
  await nueva({ valid_from: '2030-04-01' });
  await knex.raw('ROLLBACK TO SAVEPOINT pruebas_cb118');
  const { rows: [quedo] } = await knex.raw(`SELECT count(*)::int AS n FROM ${TABLA} WHERE account_label = 'PRUEBA-CB118'`);
  if (quedo.n !== 0) throw new Error(`${TAG} las pruebas dejaron ${quedo.n} fila(s) en ${TABLA}`);
  console.log(`${TAG} ${TABLA} · ${rechazos.length} rechazos probados en rojo: ${rechazos.join(', ')}`);
  console.log(`${TAG}   ✓ control: cerrar con motivo deja libre el día siguiente y lo anulado no estorba`);
};

/** Deshace lo que hizo el `up`, y sólo si nadie ha confirmado nada: lo confirmado no se borra. */
exports.down = async function down(knex) {
  if (!(await knex.schema.withSchema('finance').hasTable(T_))) return;
  await knex.raw(`ALTER TABLE ${TABLA} NO FORCE ROW LEVEL SECURITY`);
  const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM ${TABLA}`);
  await knex.raw(`ALTER TABLE ${TABLA} FORCE ROW LEVEL SECURITY`);
  if (c.n > 0) throw new Error(`${TAG} ${TABLA} tiene ${c.n} tarjeta(s) confirmada(s): no se borran`);
  await knex.raw(`DROP TABLE IF EXISTS ${TABLA}`);
};
