'use strict';
/**
 * `[ICR.R6c]` — Reparte `COMMERCIAL_INVENTORY_HABILITAR_REAL` al rol `superadmin`.
 *
 * ── La decisión (Edgar, 2026-12-27) ────────────────────────────────────────────────────────────
 * Superadmin puede encender el inventario real de una sucursal. Hasta hoy no podía nadie: ningún
 * rol tenía la clave, `InventoryCountController` lleva `@SinGodMode()` y las pantallas de permisos
 * no dejan editar el rol `superadmin` ni a una cuenta con ese rol. El día del primer inventario de
 * 8 Esquinas hubo que prestarle la clave a otra persona.
 *
 * ── Qué cambia y qué no ──────────────────────────────────────────────────────────────────────
 * El god-mode sigue apagado en inventarios (ICR.M27): esto es la clave explícita (ADR-054), no el
 * comodín. El interruptor sigue naciendo apagado por sucursal, y encenderlo pide motivo y guarda
 * quién lo hizo.
 *
 * ── Idempotente, y segura en una base sin el rol ─────────────────────────────────────────────
 * `permissions -> 'KEY' IS NULL` = "nunca se tocó". Un `false` NO se pisa (decisión manual): se
 * declara. Si el rol no existe (una base de pruebas), se declara y no revienta.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'COMMERCIAL_INVENTORY_HABILITAR_REAL';
const ROL = 'superadmin';

exports.up = async function up(knex) {
  const { rows } = await knex.raw(
    `SELECT rp.permissions -> ?::text AS ya
       FROM identity.role_permissions rp
      WHERE rp.deleted_at IS NULL AND rp.role_name = ?`,
    [CLAVE, ROL],
  );

  console.log(`\n  ${CLAVE} — superadmin enciende el inventario real`);
  if (!rows.length) {
    console.log(`    ! NO MEDIDO: no existe el rol '${ROL}' en esta base; no hay a quién darle la clave.`);
    return;
  }
  if (rows.some((r) => r.ya === false)) {
    console.log(`    ! '${ROL}' tiene ${CLAVE} en false (decisión manual, NO se pisa).`);
    return;
  }

  const res = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || ?::jsonb, updated_at = now()
      WHERE role_name = ? AND deleted_at IS NULL AND permissions -> ?::text IS NULL`,
    [JSON.stringify({ [CLAVE]: true }), ROL, CLAVE],
  );
  console.log(res.rowCount ? `    ✓ concedida a ${res.rowCount} rol(es): ${ROL}` : `    ~ '${ROL}' ya la tenía.`);

  // Gate — el rol existe y no está en false: todas sus filas tienen que quedar con la clave.
  const { rows: sin } = await knex.raw(
    `SELECT count(*)::int AS n FROM identity.role_permissions
      WHERE deleted_at IS NULL AND role_name = ? AND permissions -> ?::text IS DISTINCT FROM 'true'::jsonb`,
    [ROL, CLAVE],
  );
  if (sin[0].n !== 0) throw new Error(`${CLAVE} no quedó en '${ROL}' (${sin[0].n} fila(s) sin ella).`);
};

exports.down = async function down(knex) {
  // Se apaga, no se borra: `false` deja rastro de la decisión.
  const res = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || ?::jsonb, updated_at = now()
      WHERE role_name = ? AND deleted_at IS NULL AND permissions -> ?::text = 'true'::jsonb`,
    [JSON.stringify({ [CLAVE]: false }), ROL, CLAVE],
  );
  console.log(`  ${CLAVE} apagada en ${res.rowCount} rol(es).`);
};
