'use strict';
/**
 * `[PQ.149]` — Reparte la clave `COMPRAS_AVISO_ENTREGA` a Compras (regla 20: un módulo no está entregado
 * hasta que su permiso está repartido en prod, no sólo declarado en el enum).
 *
 * **Por qué ahora.** Medido en prod el 2026-12-05 (sólo lectura): `commercial.supplier_delivery_notices` y la
 * pantalla de `[PQ.151]` ya están DESPLEGADAS, y la clave estaba en **CERO roles** — código en producción que
 * nadie podía abrir. El contraste del mismo día: `COMPRAS_COSTO_DECIDIR`, repartida el 26-nov a estos mismos
 * cuatro roles, lleva **9 decisiones reales en 2 días** (auxiliar_compras y direccion). Una llave repartida se
 * usa; una guardada no.
 *
 * **Quién.** Edgar, 2026-12-05: «reparte la llave a compras». Son los mismos cuatro roles de `COMPRAS_COSTO_DECIDIR`
 * y los cuatro YA tienen `COMPRAS_PEDIDO_VER`, así que la llave les sirve sin ningún otro cambio. Personas activas
 * medidas ese día: auxiliar_compras 5 · compras 2 · gerente_compras 2 · compras_operaciones 1 → **10**.
 *
 * ⚠️ Esto es el respaldo (c) de **DP1**, no su sustituto: DP1 quedó firmada en (a), cuenta de proveedor. Compras
 *    empareja la factura al bajarla del SAT mientras se construye y se revisa la apertura a externos — que lleva
 *    su propia revisión de seguridad antes de la primera cuenta viva (anexo P §5).
 *
 * ⛔ La clave es UNA para ver y para actuar (`supplier-delivery-notice.controller.ts`: los 7 endpoints piden la
 *    misma). O sea que no hay forma de dar sólo lectura: quien la recibe, confirma y cancela. Es la razón de
 *    acotarla a Compras y no ampliarla «por si acaso».
 *
 * Sólo AGREGA donde la clave falta (`permissions -> 'KEY' IS NULL`, ⛔ nunca el operador `?`, que knex no escapa):
 * a quien alguien ya se la puso en `false` a mano no se le pisa. Después VERIFICA y falla si no quedó en ninguno.
 *
 * ⚠️ Sólo toca datos (no crea esquema): la compuerta del despliegue la clasifica NO_MEDIDO y frena hasta que se
 *    aplique a mano. Y después **esas 10 personas tienen que volver a entrar**: el permiso viaja en el JWT que se
 *    arma al hacer login.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'COMPRAS_AVISO_ENTREGA';
const ROLES = ['gerente_compras', 'compras', 'compras_operaciones', 'auxiliar_compras'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const r = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || jsonb_build_object(?::text, true)
      WHERE role_name = ANY(?) AND deleted_at IS NULL
        AND permissions -> ?::text IS NULL`,
    [CLAVE, ROLES, CLAVE],
  );
  const { rows } = await knex.raw(
    `SELECT count(DISTINCT rp.role_name)::int AS roles, count(DISTINCT u.id)::int AS personas
       FROM identity.role_permissions rp
       LEFT JOIN identity.users u ON u.tenant_id = rp.tenant_id AND u.role_name = rp.role_name
                                 AND u.activo IS TRUE AND u.deleted_at IS NULL
      WHERE rp.role_name = ANY(?) AND rp.deleted_at IS NULL
        AND (rp.permissions ->> ?::text)::boolean IS TRUE`,
    [ROLES, CLAVE],
  );
  console.log(`  [PQ.149] ${CLAVE}: ${r.rowCount} fila(s) tocadas · ${rows[0].roles} rol(es) con la clave · ${rows[0].personas} persona(s) activa(s)`);
  console.log(`  [PQ.149] esas personas tienen que VOLVER A ENTRAR: el permiso viaja en el JWT del login.`);
  const existen = await knex('identity.role_permissions').whereIn('role_name', ROLES).whereNull('deleted_at').first('role_name');
  if (existen && rows[0].roles === 0) throw new Error(`[PQ.149] ${CLAVE} no quedó en ningún rol: revisar identity.role_permissions.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: quita la clave en esos roles (sólo donde está en true). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text
      WHERE role_name = ANY(?) AND (permissions ->> ?::text)::boolean IS TRUE`,
    [CLAVE, ROLES, CLAVE],
  );
};
