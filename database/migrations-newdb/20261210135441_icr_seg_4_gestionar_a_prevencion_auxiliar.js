'use strict';
/**
 * `[ICR.SEG.4]` — Reparte `COMMERCIAL_PREVENTION_GESTIONAR` al rol `prevencion_auxiliar`.
 *
 * ── La decisión (DS5, Edgar, 2026-12-10) ─────────────────────────────────────────────────────
 * El seguimiento del inventario (la lista de productos A que la sucursal busca o recuenta) lo
 * opera Prevención: designa a quién busca, pasa pendientes y rectifica. Esas acciones piden
 * `GESTIONAR`. Medido en prod el 2026-12-10: el rol `prevencion_auxiliar` tiene sólo
 * `COMMERCIAL_PREVENTION_VER` (2 personas activas, las que usan el módulo); `prevencion` ya
 * tiene las dos. Sin esta clave, las auxiliares verían el seguimiento y no podrían moverlo, y un
 * módulo no está entregado hasta que su permiso está repartido en prod (ley 8).
 *
 * ⚠️ `GESTIONAR` no es sólo del seguimiento: también abre las acciones de expedientes, monitoreo y
 * riesgo de Prevención. Se reparte así por DS5; si Edgar lo quiere acotado, la salida es una clave
 * propia del seguimiento (ADR-054), no quitarla aquí.
 *
 * ── Idempotente, y segura en una base sin el rol ─────────────────────────────────────────────
 * `permissions -> 'KEY' IS NULL` = "nunca se tocó". Un `false` NO se pisa (decisión manual desde
 * /admin/roles): se declara. Sin el rol (una base de pruebas) se DECLARA y no revienta.
 *
 * Los permisos viajan en el JWT → las auxiliares deben **volver a entrar**. El servidor los honra
 * antes, porque `RolesGuard` lee el mapa fresco de la base.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'COMMERCIAL_PREVENTION_GESTIONAR';
const ROL = 'prevencion_auxiliar';

exports.up = async function up(knex) {
  const { rows } = await knex.raw(
    `SELECT rp.role_name, rp.permissions -> ?::text AS ya
       FROM identity.role_permissions rp
      WHERE rp.deleted_at IS NULL AND rp.role_name = ?`,
    [CLAVE, ROL],
  );

  console.log(`\n  ${CLAVE} — Prevención (auxiliar) opera el seguimiento del inventario (DS5)`);
  if (!rows.length) {
    console.log(`    ! NO MEDIDO: no existe el rol '${ROL}' en esta base. Aquí sólo el rol 'prevencion' opera el seguimiento.`);
    return;
  }

  const fila = rows[0];
  if (fila.ya === false) {
    console.log(`    ! '${ROL}' tiene ${CLAVE} en false (decisión manual, NO se pisa). Se asigna desde /admin/roles.`);
    return;
  }
  if (fila.ya === true) {
    console.log(`    ~ '${ROL}' ya la tenía.`);
  } else {
    const res = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || ?::jsonb, updated_at = now()
        WHERE role_name = ? AND deleted_at IS NULL AND permissions -> ?::text IS NULL`,
      [JSON.stringify({ [CLAVE]: true }), ROL, CLAVE],
    );
    console.log(`    ✓ concedida a ${res.rowCount} rol(es): ${ROL}`);
  }

  // Gate — el rol existe y no está en false: tiene que quedar con la clave, o la pantalla del
  // seguimiento les ofrecería acciones que el servidor rechaza.
  const { rows: cob } = await knex.raw(
    `SELECT count(*)::int AS n FROM identity.role_permissions
      WHERE deleted_at IS NULL AND role_name = ? AND permissions -> ?::text = 'true'::jsonb`,
    [ROL, CLAVE],
  );
  if (cob[0].n !== 1) throw new Error(`${CLAVE} no quedó en '${ROL}' (${cob[0].n} filas): Prevención no podría operar el seguimiento.`);
  const { rows: personas } = await knex.raw(
    `SELECT count(*)::int AS n FROM identity.users WHERE role_name = ? AND activo IS TRUE AND deleted_at IS NULL`,
    [ROL],
  );
  console.log(`    Cobertura: rol '${ROL}', ${personas[0].n} persona(s) activa(s). Deben volver a entrar.`);
};

exports.down = async function down(knex) {
  // Se apaga, no se borra: `false` es la forma que /admin/roles lee y deja rastro de la decisión.
  const res = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || ?::jsonb, updated_at = now()
      WHERE role_name = ? AND deleted_at IS NULL AND permissions -> ?::text = 'true'::jsonb`,
    [JSON.stringify({ [CLAVE]: false }), ROL, CLAVE],
  );
  console.log(`  ${CLAVE} apagada en ${res.rowCount} rol(es): ${ROL}`);
};
