'use strict';
/**
 * `[PGP.259]` R2 · C0 — **los reclamos de REP**: a qué proveedor le pidió Contabilidad sus complementos de
 * pago, qué facturas le pidió y cuándo.
 *
 * ── Lo medido antes (2026-12-14, prod en sólo lectura) ─────────────────────────────────────────
 *  · La lista «REP por reclamar» ya está en prod (`6fd6a45fd`) y sólo lee. Sin registro, nadie sabe a quién
 *    ya se le pidió ni cuándo, y el mismo proveedor recibe el correo dos veces o ninguna.
 *  · `fiscal` tiene privilegios por omisión sólo de lectura (`dev_ro=r`); igual se hace REVOKE explícito y se
 *    otorga columna por columna lo que el acto necesita.
 *
 * ── La tabla ───────────────────────────────────────────────────────────────────────────────────
 * `fiscal.rep_claims`: un renglón por reclamo, con las facturas (UUID) que se le pidieron en ese momento. No se
 * edita ni se borra: deshacer lo marca revertido con quién, cuándo y por qué. Un solo reclamo vivo por
 * proveedor y día (repetir el clic no duplica).
 *
 * Las pruebas negativas corren aquí mismo, contra esta base, y se deshacen.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[pgp259_reclamos_de_rep]';
const T = 'rep_claims';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('fiscal').hasTable(T))) {
    await knex.schema.withSchema('fiscal').createTable(T, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.text('emisor_rfc').notNullable();             // el proveedor, como lo timbra
      t.specificType('invoice_uuids', 'text[]').notNullable(); // las facturas que se le pidieron, en mayúsculas
      t.date('claimed_on').notNullable();             // día de México en que se reclamó
      t.text('note');
      t.uuid('claimed_by').notNullable();
      t.timestamp('claimed_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('reversed_by');
      t.timestamp('reversed_at', { useTz: true });
      t.text('reverse_note');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.timestamp('deleted_at', { useTz: true });
      t.uuid('deleted_by');
    });
  }
  const ck = async (nombre, def) => {
    await knex.raw(`ALTER TABLE fiscal.${T} DROP CONSTRAINT IF EXISTS ${T}_${nombre}`);
    await knex.raw(`ALTER TABLE fiscal.${T} ADD CONSTRAINT ${T}_${nombre} CHECK (${def})`);
  };
  await ck('rfc_ck', `emisor_rfc = upper(btrim(emisor_rfc)) AND emisor_rfc <> ''`);
  await ck('facturas_ck', `cardinality(invoice_uuids) > 0`);
  // Deshacer es completo o no es: quién, cuándo y por qué, juntos.
  await ck('reverso_ck', `(reversed_at IS NULL AND reversed_by IS NULL AND reverse_note IS NULL)
                          OR (reversed_at IS NOT NULL AND reversed_by IS NOT NULL AND btrim(coalesce(reverse_note,'')) <> '')`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${T}_vivo
                    ON fiscal.${T} (tenant_id, emisor_rfc, claimed_on)
                    WHERE reversed_at IS NULL AND deleted_at IS NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${T}_proveedor
                    ON fiscal.${T} (tenant_id, emisor_rfc, claimed_on DESC) WHERE reversed_at IS NULL AND deleted_at IS NULL`);
  await knex.raw(`COMMENT ON TABLE fiscal.${T} IS '[PGP.259] A qué proveedor le reclamó Contabilidad sus REP, con qué facturas y cuándo. No se edita ni se borra: deshacer = revertir con quién, cuándo y por qué.'`);

  const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM fiscal.${T}`);
  if (c.n !== 0) throw new Error(`${TAG} fiscal.${T} nace con ${c.n} fila(s) y se esperaban 0`);

  // ── Aislamiento y permisos (ley 8) ───────────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE fiscal.${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE fiscal.${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${T}_tenant ON fiscal.${T}`);
  await knex.raw(`CREATE POLICY ${T}_tenant ON fiscal.${T}
                    USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`REVOKE ALL ON fiscal.${T} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT ON fiscal.${T} TO app_runtime`);
  await knex.raw(`GRANT UPDATE (reversed_by, reversed_at, reverse_note, updated_at, updated_by) ON fiscal.${T} TO app_runtime`);
  await knex.raw(`GRANT SELECT ON fiscal.${T} TO dev_ro`);

  // ── Pruebas negativas, como app_runtime y dentro de un SAVEPOINT que se deshace ────────────
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) throw new Error(`${TAG} No se encontró el tenant mega_dulces.`);
  const quien = '00000000-0000-0000-0000-000000000001';
  const debeFallar = async (nombre, sql, params, patron) => {
    await knex.raw('SAVEPOINT neg');
    try {
      await knex.raw(sql, params);
      await knex.raw('ROLLBACK TO SAVEPOINT neg');
      throw new Error(`${TAG} la prueba negativa «${nombre}» NO falló`);
    } catch (e) {
      await knex.raw('ROLLBACK TO SAVEPOINT neg');
      if (String(e.message).includes('NO falló')) throw e;
      if (!patron.test(String(e.message))) throw new Error(`${TAG} «${nombre}» falló por otra causa: ${e.message}`);
      console.log(`  ${TAG} negativa OK: ${nombre}`);
    }
  };
  await knex.raw('SAVEPOINT ensayo');
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
  await knex.raw('SET LOCAL ROLE app_runtime');
  const ins = `INSERT INTO fiscal.${T} (tenant_id, emisor_rfc, invoice_uuids, claimed_on, claimed_by) VALUES (?, ?, ?::text[], ?, ?)`;
  await knex.raw(ins, [tenant, 'AAA010101AAA', '{U-1}', '2026-12-14', quien]);
  await debeFallar('el mismo proveedor dos veces el mismo día', ins, [tenant, 'AAA010101AAA', '{U-2}', '2026-12-14', quien], /ux_rep_claims_vivo|duplicate/);
  await debeFallar('sin facturas', ins, [tenant, 'BBB010101BBB', '{}', '2026-12-14', quien], /facturas_ck/);
  await debeFallar('RFC en minúsculas', ins, [tenant, 'ccc010101ccc', '{U-1}', '2026-12-14', quien], /rfc_ck/);
  await debeFallar('cambiar las facturas de un reclamo', `UPDATE fiscal.${T} SET invoice_uuids = '{X}'`, [], /permission denied/);
  await debeFallar('borrar un reclamo', `DELETE FROM fiscal.${T}`, [], /permission denied/);
  await debeFallar('deshacer sin motivo', `UPDATE fiscal.${T} SET reversed_at = now(), reversed_by = ?`, [quien], /reverso_ck/);
  await debeFallar('otro tenant', ins, ['00000000-0000-0000-0000-0000000000ff', 'DDD010101DDD', '{U-1}', '2026-12-14', quien], /row-level security/);
  await knex.raw(`UPDATE fiscal.${T} SET reversed_at = now(), reversed_by = ?, reverse_note = 'ensayo'`, [quien]);
  await knex.raw(ins, [tenant, 'AAA010101AAA', '{U-2}', '2026-12-14', quien]); // revertido, se puede volver a reclamar
  await knex.raw('ROLLBACK TO SAVEPOINT ensayo');
  await knex.raw('RESET ROLE');

  const { rows: [d] } = await knex.raw(`SELECT count(*)::int AS n FROM fiscal.${T}`);
  if (d.n !== 0) throw new Error(`${TAG} quedaron ${d.n} fila(s) del ensayo`);
  console.log(`  ${TAG} fiscal.${T} lista: vacía, con RLS, sólo agregar y revertir.`);
};

/** Se borra sólo si está vacía: un reclamo hecho es historia. */
exports.down = async function down(knex) {
  if (!(await knex.schema.withSchema('fiscal').hasTable(T))) return;
  const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM fiscal.${T}`);
  if (c.n > 0) throw new Error(`${TAG} fiscal.${T} tiene ${c.n} reclamo(s): no se borra`);
  await knex.schema.withSchema('fiscal').dropTable(T);
};
