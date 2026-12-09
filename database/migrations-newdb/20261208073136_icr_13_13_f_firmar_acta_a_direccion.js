'use strict';
/**
 * `[ICR.13+13.F]` — Reparte `COMMERCIAL_INVENTORY_FIRMAR_ACTA` al rol `direccion`.
 *
 * ── La decisión (D-FIRMA, Edgar, 2026-12-08) ───────────────────────────────────────────────────
 * El acta de un inventario 13+13 la firma **el capitán del folio o Dirección**; basta una firma y
 * no se vuelve a pedir la contraseña. Al capitán lo dice el folio (`captain_user_id`): no necesita
 * clave. A Dirección, esta clave.
 *
 * ── Por qué una clave y no el rol ────────────────────────────────────────────────────────────
 * ADR-054: el permiso es una CLAVE. Medido en prod el 2026-12-08: `direccion` tiene 3 personas
 * activas y, de inventario, sólo `COMMERCIAL_INVENTORY_VER`; sin esta clave no llegan al panel
 * (que pide `SUPERVISAR`) ni pueden firmar. ⛔ No se reparte a `superadmin`: en inventarios no hay
 * god-mode (ICR.M27); si alguien de Sistemas debe firmar, es capitán del folio.
 *
 * ── Idempotente, y segura en una base sin el rol ─────────────────────────────────────────────
 * `permissions -> 'KEY' IS NULL` = "nunca se tocó". Un `false` NO se pisa (decisión manual desde
 * /admin/roles): se declara. Si el rol `direccion` no existe (una base de pruebas), se DECLARA y no
 * revienta: esa base no tiene a quién darle la clave, y romper la migración ahí no protege nada.
 *
 * Los permisos viajan en el JWT → Dirección debe **volver a entrar** para ver el panel. El servidor
 * los honra antes, porque `RolesGuard` lee el mapa fresco de la base.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'COMMERCIAL_INVENTORY_FIRMAR_ACTA';
const ROL = 'direccion';

exports.up = async function up(knex) {
  const { rows } = await knex.raw(
    `SELECT rp.role_name, rp.permissions -> ?::text AS ya
       FROM identity.role_permissions rp
      WHERE rp.deleted_at IS NULL AND rp.role_name = ?`,
    [CLAVE, ROL],
  );

  console.log(`\n  ${CLAVE} — Dirección firma el acta del 13+13 (D-FIRMA)`);
  if (!rows.length) {
    console.log(`    ! NO MEDIDO: no existe el rol '${ROL}' en esta base. Nadie de Dirección podrá firmar aquí;`);
    console.log('      el capitán del folio sí firma (no necesita la clave).');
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

  // Gate — el rol existe y no está en false: tiene que quedar con la clave, o la firma de Dirección
  // sería una promesa de la pantalla que el servidor no cumple.
  const { rows: cob } = await knex.raw(
    `SELECT count(*)::int AS n FROM identity.role_permissions
      WHERE deleted_at IS NULL AND role_name = ? AND permissions -> ?::text = 'true'::jsonb`,
    [ROL, CLAVE],
  );
  if (cob[0].n !== 1) throw new Error(`${CLAVE} no quedó en '${ROL}' (${cob[0].n} filas): Dirección no podría firmar.`);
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
      WHERE deleted_at IS NULL AND permissions -> ?::text = 'true'::jsonb`,
    [JSON.stringify({ [CLAVE]: false }), CLAVE],
  );
  console.log(`  ${CLAVE} apagada en ${res.rowCount} rol(es).`);
};
