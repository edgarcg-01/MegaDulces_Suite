'use strict';
/**
 * `[CPK.1.3]` — **Las dos llaves del cambio de costo y precio, repartidas (ley 8), y D4 en la base.**
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §4.11 y D4. R1 firmada por Edgar el
 * 2026-12-20 en la tarjeta de decisiones.
 *
 * ── 1 · Quién propone y quién aprueba (D4, validada) ─────────────────────────────────────────
 * «Propone Compras; Mario es el encargado de tener el catálogo al día, y no todos los cambios pasan por él. Pueden
 * aprobar: Jefe de Compras, Director Comercial, Director General y Jefe de Mercadotecnia; basta uno.»
 * Medido en prod el 2026-12-21 (sólo lectura, roles con personas activas):
 *  · `COMMERCIAL_PRICE_CHANGE_PROPONER` → `auxiliar_compras` (5, el puesto de quien lleva el catálogo), `compras` (2) y `gerente_compras` (2).
 *  · `COMMERCIAL_PRICE_CHANGE_APROBAR`  → `gerente_compras` (2, Jefe de Compras), `direccion` (3) y `jefe_marketing` (1).
 *    ⚠️ El rol `direccion` incluye además a una jefatura de zona: la llave va por rol, como todas.
 *  · `superadmin` NO las recibe: las escrituras del controlador van con `@SinGodMode()`.
 * Ninguno de los seis roles trae todavía estas claves: son nuevas.
 *
 * ── 2 · D4 en la base ────────────────────────────────────────────────────────────────────────
 * `[CPK.1.1]` frena que quien propone decida (`ppc_no_autoaprobacion_ck`, escenario 24). D4 abre UNA excepción: un costo
 * de la lista del proveedor (`supplier_cost`) con su lista o factura adjunta conserva el markup y lo aplica Compras sin
 * segunda firma. Se rehace el CHECK con esa excepción y nada más: un markup, un precio o el costo de una sola sucursal
 * (que conserva el precio y mueve el margen) siguen exigiendo a otra persona. Rechazar lo propio sigue prohibido: se
 * cancela.
 *
 * Sólo AGREGA la clave donde falta (`permissions -> 'KEY' IS NULL`, nunca `?`): a quien alguien se la puso en `false` a
 * mano no se le pisa. Después VERIFICA y falla si no quedó repartida. La gente tiene que volver a entrar: el permiso
 * viaja en el JWT.
 *
 * Liviana: un UPDATE sobre `identity.role_permissions` (6 filas por tenant) y un CHECK sobre una tabla de R1.
 *
 * @param { import("knex").Knex } knex
 */

const CAMBIO = 'commercial.product_price_changes';
const REPARTO = {
  COMMERCIAL_PRICE_CHANGE_PROPONER: ['auxiliar_compras', 'compras', 'gerente_compras'],
  COMMERCIAL_PRICE_CHANGE_APROBAR: ['gerente_compras', 'direccion', 'jefe_marketing'],
};

const marcas = (xs) => xs.map(() => '?').join(', ');

const ESTRICTO = 'decided_by IS NULL OR decided_by <> created_by';
const CON_D4 = `${ESTRICTO} OR (kind = 'supplier_cost' AND status <> 'rejected' AND length(btrim(coalesce(evidence_url, ''))) > 0)`;

async function rehacerCheck(knex, expr) {
  await knex.raw(`ALTER TABLE ${CAMBIO} DROP CONSTRAINT IF EXISTS ppc_no_autoaprobacion_ck`);
  await knex.raw(`ALTER TABLE ${CAMBIO} ADD CONSTRAINT ppc_no_autoaprobacion_ck CHECK (${expr})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows: [t] } = await knex.raw(`SELECT to_regclass(?) AS r`, [CAMBIO]);
  if (!t.r) throw new Error(`[CPK.1.3] falta ${CAMBIO}: se aplica primero 20261220214656_cpk_1_1_propuesta_de_costo_y_precio.js`);

  // ── 1 · Las llaves ───────────────────────────────────────────────────────────────────────────
  for (const [clave, roles] of Object.entries(REPARTO)) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true)
        WHERE role_name IN (${marcas(roles)}) AND deleted_at IS NULL
          AND permissions -> ?::text IS NULL`,
      [clave, ...roles, clave],
    );
    const { rows: [m] } = await knex.raw(
      `SELECT count(DISTINCT rp.role_name)::int AS roles,
              count(DISTINCT u.id) FILTER (WHERE u.activo IS TRUE AND u.deleted_at IS NULL)::int AS personas
         FROM identity.role_permissions rp
         LEFT JOIN identity.users u ON u.tenant_id = rp.tenant_id AND u.role_name = rp.role_name
        WHERE rp.role_name IN (${marcas(roles)}) AND rp.deleted_at IS NULL
          AND (rp.permissions ->> ?::text)::boolean IS TRUE`,
      [...roles, clave],
    );
    console.log(`  [CPK.1.3] ${clave}: ${r.rowCount} fila(s) tocadas · ${m.roles} rol(es) con la clave · ${m.personas} persona(s) activa(s)`);
    const { rows: existen } = await knex.raw(
      `SELECT 1 FROM identity.role_permissions WHERE role_name IN (${marcas(roles)}) AND deleted_at IS NULL LIMIT 1`, roles);
    if (existen.length && m.roles === 0) throw new Error(`[CPK.1.3] ${clave} no quedó en ningún rol: revisar role_permissions.`);
  }

  // ── 2 · D4 ───────────────────────────────────────────────────────────────────────────────────
  await rehacerCheck(knex, CON_D4);
  console.log('  [CPK.1.3] ppc_no_autoaprobacion_ck: quien propone no decide, salvo un costo de lista con su evidencia (D4)');
};

/**
 * Deshace EXACTAMENTE lo que hizo el `up`. ⛔ Si ya hay cambios aplicados por D4, volver al CHECK estricto falla a
 * propósito: lo asentado no se borra (ley 3); se decide qué hacer con esas filas antes de bajar.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await rehacerCheck(knex, ESTRICTO);
  for (const [clave, roles] of Object.entries(REPARTO)) {
    await knex.raw(
      `UPDATE identity.role_permissions SET permissions = permissions - ?::text
        WHERE role_name IN (${marcas(roles)}) AND (permissions ->> ?::text)::boolean IS TRUE`,
      [clave, ...roles, clave],
    );
  }
};
