'use strict';
/**
 * `[NE.4.4]` R4c · C0 — **el sueldo pactado guarda también su parte de banco**.
 *
 * D4, vuelta a firmar por Edgar el 2026-12-17, es «como hoy»: el efectivo de la semana es
 * pactado − banco pactado, igual que el Access. Para que la Suite haga esa cuenta, el banco pactado
 * tiene que vivir junto al pactado, con la misma vigencia.
 *
 * ── Lo medido antes (Access, sólo lectura, 2026-12-17) ─────────────────────────────────────────
 *  · El banco del recibo es el del catálogo en 199 de 199 personas de la semana del 4-dic, y en el
 *    catálogo el efectivo es pactado − banco en 254 de 254 (21 cobran todo en efectivo).
 *  · Ese banco es el BRUTO fiscal de NomiPAQ, no el depósito: coincide con el bruto en 144 de 199.
 *    En las otras 55 el bruto cambió esa semana y el Access no movió el efectivo. Por eso el banco
 *    se guarda como pacto y el bruto real de NomiPAQ queda como control, no como sumando.
 *  · `hr.agreed_salaries` está vacía en prod (la carga única de R4b espera a esta columna).
 *
 * ── Qué es el importe (ley 2) ─────────────────────────────────────────────────────────────────
 * `bank_minor`: centavos MXN, la parte del pactado que se paga por banco, antes de las deducciones
 * de nómina. Entre 0 y `weekly_pay_minor`. Nace en 0 para ser compatible con la API desplegada, que
 * todavía no la manda; la app no la puede editar (no tiene UPDATE sobre ella).
 *
 * La prueba negativa corre aquí mismo y se deshace. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[ne44c_banco_pactado]';
const TABLA = 'hr.agreed_salaries';

exports.up = async function up(knex) {
  if (!(await knex.raw(`SELECT to_regclass(?) AS t`, [TABLA])).rows[0].t) {
    throw new Error(`${TAG} falta ${TABLA}: corre antes 20261217134701_ne44a_el_sueldo_pactado_con_vigencia`);
  }
  if (!(await knex.schema.withSchema('hr').hasColumn('agreed_salaries', 'bank_minor'))) {
    await knex.raw(`ALTER TABLE ${TABLA} ADD COLUMN bank_minor bigint NOT NULL DEFAULT 0`);
  }
  const ck = (await knex.raw(`SELECT 1 FROM pg_constraint WHERE conname = 'agreed_salaries_banco_ck'`)).rows.length;
  if (!ck) {
    await knex.raw(`ALTER TABLE ${TABLA} ADD CONSTRAINT agreed_salaries_banco_ck CHECK (bank_minor >= 0 AND bank_minor <= weekly_pay_minor)`);
  }
  await knex.raw(`COMMENT ON COLUMN ${TABLA}.bank_minor IS
    '[NE.4.4] R4c: la parte del pactado que se paga por banco (el bruto fiscal de NomiPAQ), en centavos MXN. Efectivo = weekly_pay_minor - bank_minor (D4, 2026-12-17).'`);

  // La app no edita importes: no se le concede UPDATE sobre la columna nueva.
  const { rows: upd } = await knex.raw(
    `SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime' AND has_column_privilege('app_runtime', ?, 'bank_minor', 'UPDATE')`, [TABLA]);
  if (upd.length) throw new Error(`${TAG} ⛔ app_runtime puede editar bank_minor: un importe se cambia abriendo otra vigencia`);

  // ── Pruebas negativas contra esta base, y se deshacen ──────────────────────────────────
  const T = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id
    ?? '00000000-0000-0000-0000-00000000d01c';
  await knex.raw('SAVEPOINT pruebas_ne44c');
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
                 attendance_minor, bank_minor, source, authority, valid_from) VALUES (?, ?, 100000, 0, 0, 0, 0, ?, 'access', 'prueba', '2030-01-01')`;
  const r = [];
  r.push(await debeFallar('banco_mayor_que_lo_pactado', ins, [T, 'PRUEBA-NE44C-A', 100001], /banco_ck/i));
  r.push(await debeFallar('banco_negativo', ins, [T, 'PRUEBA-NE44C-B', -1], /banco_ck/i));
  // Control: todo por banco y todo en efectivo se aceptan.
  await knex.raw(ins, [T, 'PRUEBA-NE44C-C', 100000]);
  await knex.raw(ins, [T, 'PRUEBA-NE44C-D', 0]);
  await knex.raw('ROLLBACK TO SAVEPOINT pruebas_ne44c');
  const { rows: [quedo] } = await knex.raw(`SELECT count(*)::int AS n FROM ${TABLA} WHERE authority = 'prueba'`);
  if (quedo.n !== 0) throw new Error(`${TAG} las pruebas dejaron ${quedo.n} fila(s) en ${TABLA}`);
  console.log(`${TAG} ${TABLA}.bank_minor · ${r.length} rechazos probados en rojo: ${r.join(', ')} · ✓ control: 0 y todo lo pactado se aceptan`);
};

exports.down = async function down(knex) {
  const { rows: [n] } = await knex.raw(`SELECT count(*)::int AS n FROM ${TABLA} WHERE bank_minor <> 0`);
  if (n.n > 0) throw new Error(`${TAG} hay ${n.n} sueldo(s) con banco pactado: no se borra la columna`);
  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS agreed_salaries_banco_ck`);
  await knex.raw(`ALTER TABLE ${TABLA} DROP COLUMN IF EXISTS bank_minor`);
};
