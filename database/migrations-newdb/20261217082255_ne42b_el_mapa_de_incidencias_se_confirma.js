'use strict';
/**
 * `[NE.4.2]` R2 — **RH confirma o corrige el mapa de claves de NomiPAQ**, y la base cuida lo firmado.
 *
 * El mapa (`hr.payroll_incidence_map`, migración `20261216102147_ne42_prenomina_sombra.js`) nació con
 * 18 propuestas y ningún camino para confirmarlas: la prenómina comparaba contra una adivinanza y no
 * podía cuadrar nunca. La máquina de estados de una regla vive en `libs/hr/src/lib/nomina/mapa-de-incidencias.ts`;
 * aquí sólo lo que la base tiene que garantizar aunque el código se equivoque (ley 16):
 *
 *  1. **Retirar una propuesta corregida.** Una propuesta nadie la ha usado (nada se ha mandado a
 *     NomiPAQ), así que al corregirla se retira (`deleted_at`) y la regla firmada empieza en su MISMA
 *     fecha. Para eso `app_runtime` necesita poder escribir `deleted_at` y `deleted_by`.
 *  2. **Lo firmado no se borra ni se reescribe** (trigger `payroll_incidence_map_guarda`): una regla
 *     confirmada no vuelve a propuesta ni se retira; su firma no cambia; una vigencia cerrada no se
 *     reabre; lo retirado no revive. Cambiar una regla firmada = cerrar su vigencia con motivo y abrir otra.
 *  3. **Quien retira, firma** (`payroll_incidence_map_retiro_ck`).
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-17) ────────────────────────────────────────────
 *  · 18 reglas, las 18 `propuesto`, ninguna retirada ni cerrada, todas desde 2026-01-01.
 *  · `app_runtime` puede actualizar `source, confirmed_by, confirmed_at, valid_to, ended_note,
 *    updated_at, updated_by`; no `deleted_at` ni `deleted_by`. Sin triggers.
 *
 * Compatible con el código desplegado: sólo agrega un permiso, una restricción y un trigger; lo que
 * corre hoy sólo lee el mapa. Las pruebas negativas corren aquí mismo y se deshacen. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[ne42b_mapa_se_confirma]';
const T = '00000000-0000-0000-0000-00000000d01c';
const QUIEN = '00000000-0000-0000-0000-0000000000a1';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows: [hay] } = await knex.raw(`SELECT to_regclass('hr.payroll_incidence_map') AS t`);
  if (!hay.t) throw new Error(`${TAG} hr.payroll_incidence_map no existe: aplica antes 20261216102147_ne42_prenomina_sombra.js`);

  // ── 1. Quien retira, firma ─────────────────────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE hr.payroll_incidence_map DROP CONSTRAINT IF EXISTS payroll_incidence_map_retiro_ck`);
  await knex.raw(`ALTER TABLE hr.payroll_incidence_map ADD CONSTRAINT payroll_incidence_map_retiro_ck
                    CHECK (deleted_at IS NULL OR deleted_by IS NOT NULL)`);

  // ── 2. Lo firmado no se borra ni se reescribe ──────────────────────────────────────────────
  await knex.raw(`
    CREATE OR REPLACE FUNCTION hr.payroll_incidence_map_guarda() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    BEGIN
      IF OLD.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'payroll_incidence_map_guarda: una regla retirada no se toca';
      END IF;
      IF OLD.source = 'confirmado' AND NEW.source <> 'confirmado' THEN
        RAISE EXCEPTION 'payroll_incidence_map_guarda: una regla confirmada no vuelve a propuesta';
      END IF;
      IF OLD.source = 'confirmado' AND NEW.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'payroll_incidence_map_guarda: una regla confirmada no se retira: se cierra su vigencia';
      END IF;
      IF OLD.confirmed_by IS NOT NULL AND (NEW.confirmed_by IS DISTINCT FROM OLD.confirmed_by
                                           OR NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at) THEN
        RAISE EXCEPTION 'payroll_incidence_map_guarda: la firma de una regla no se cambia';
      END IF;
      IF OLD.valid_to IS NOT NULL AND NEW.valid_to IS DISTINCT FROM OLD.valid_to THEN
        RAISE EXCEPTION 'payroll_incidence_map_guarda: una vigencia cerrada no se reabre';
      END IF;
      RETURN NEW;
    END
    $fn$`);
  await knex.raw(`DROP TRIGGER IF EXISTS payroll_incidence_map_guarda ON hr.payroll_incidence_map`);
  await knex.raw(`CREATE TRIGGER payroll_incidence_map_guarda BEFORE UPDATE ON hr.payroll_incidence_map
                    FOR EACH ROW EXECUTE FUNCTION hr.payroll_incidence_map_guarda()`);

  // ── 3. Retirar una propuesta ───────────────────────────────────────────────────────────────
  const { rows: rol } = await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime'`);
  if (rol.length) {
    await knex.raw(`GRANT UPDATE (deleted_at, deleted_by) ON hr.payroll_incidence_map TO app_runtime`);
  }

  // ── 4. Pruebas negativas contra esta base, y se deshacen ───────────────────────────────────
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
  await knex.raw('SAVEPOINT pruebas_ne42b');
  const debeFallar = async (nombre, sql, params, patron) => {
    await knex.raw(`SAVEPOINT ${nombre}`);
    let err = null;
    try { await knex.raw(sql, params); } catch (e) { err = e; }
    await knex.raw(`ROLLBACK TO SAVEPOINT ${nombre}`);
    if (!err) throw new Error(`${TAG} ⛔ la base ACEPTÓ ${nombre}`);
    if (!patron.test(String(err.message))) throw new Error(`${TAG} ⛔ ${nombre} falló por otra cosa: ${String(err.message).split('\n')[0]}`);
    return nombre;
  };
  const ins = `INSERT INTO hr.payroll_incidence_map (tenant_id, suite_kind, nomipaq_code, source, valid_from, confirmed_by, confirmed_at)
               VALUES (?, ?, ?, ?, '2030-01-01', ?, ?) RETURNING id`;
  const { rows: [prop] } = await knex.raw(ins, [T, 'prueba_ne_b_prop', 'FINJ', 'propuesto', null, null]);
  const { rows: [firm] } = await knex.raw(ins, [T, 'prueba_ne_b_firm', 'VAC', 'confirmado', QUIEN, new Date().toISOString()]);
  const upd = (set, id) => [`UPDATE hr.payroll_incidence_map SET ${set} WHERE id = ?`, [id]];
  const r = [];
  r.push(await debeFallar('firmada_a_propuesta', ...upd(`source = 'propuesto', confirmed_by = NULL, confirmed_at = NULL`, firm.id), /vuelve a propuesta/));
  r.push(await debeFallar('firmada_retirada', ...upd(`deleted_at = now(), deleted_by = '${QUIEN}'`, firm.id), /no se retira/));
  r.push(await debeFallar('firma_cambiada', ...upd(`confirmed_by = '00000000-0000-0000-0000-0000000000b2'`, firm.id), /firma/));
  r.push(await debeFallar('retiro_sin_quien', ...upd(`deleted_at = now()`, prop.id), /retiro_ck/));
  await knex.raw(...upd(`valid_to = '2030-02-01', ended_note = 'prueba'`, firm.id));
  r.push(await debeFallar('vigencia_reabierta', ...upd(`valid_to = NULL`, firm.id), /no se reabre/));
  // Control: retirar una PROPUESTA con quien la retira se acepta, y después ya no se toca.
  await knex.raw(...upd(`deleted_at = now(), deleted_by = '${QUIEN}'`, prop.id));
  r.push(await debeFallar('retirada_revive', ...upd(`deleted_at = NULL, deleted_by = NULL`, prop.id), /retirada no se toca/));
  // Control: confirmar una propuesta (el camino normal) se acepta.
  const { rows: [otra] } = await knex.raw(ins, [T, 'prueba_ne_b_otra', 'PCS', 'propuesto', null, null]);
  await knex.raw(...upd(`source = 'confirmado', confirmed_by = '${QUIEN}', confirmed_at = now()`, otra.id));
  await knex.raw('ROLLBACK TO SAVEPOINT pruebas_ne42b');
  const { rows: [quedo] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.payroll_incidence_map WHERE suite_kind LIKE 'prueba_ne_b%'`);
  if (quedo.n !== 0) throw new Error(`${TAG} las pruebas dejaron ${quedo.n} fila(s)`);

  console.log(`${TAG} trigger y restricción puestos · ${r.length} rechazos probados en rojo: ${r.join(', ')}`);
  console.log(`${TAG}   ✓ control: retirar una propuesta con firma y confirmar una propuesta se aceptan`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP TRIGGER IF EXISTS payroll_incidence_map_guarda ON hr.payroll_incidence_map`);
  await knex.raw(`DROP FUNCTION IF EXISTS hr.payroll_incidence_map_guarda()`);
  await knex.raw(`ALTER TABLE hr.payroll_incidence_map DROP CONSTRAINT IF EXISTS payroll_incidence_map_retiro_ck`);
  const { rows: rol } = await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime'`);
  if (rol.length) await knex.raw(`REVOKE UPDATE (deleted_at, deleted_by) ON hr.payroll_incidence_map FROM app_runtime`);
};
