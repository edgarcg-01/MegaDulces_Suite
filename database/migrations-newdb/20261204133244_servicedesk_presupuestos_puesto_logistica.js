'use strict';
/**
 * `[MSP.6]` — «Presupuestos y Requerimientos» también recibe solicitudes del puesto «Auxiliar Administrativo de Logística»
 * (`aux_administrativo_logistica`). Amplía D1 del plan (`FASE_MSP_PRESUPUESTOS_Y_REQUERIMIENTOS.md` §4) por pedido del usuario
 * del 2026-12-04: una persona de Logística necesita levantar ahí y el área se lo rechazaba («Esta área sólo recibe solicitudes
 * de: …»). El usuario eligió abrirlo AL PUESTO (no a una persona): D1 se decide por puesto y la Configuración no edita esta
 * lista (`[MSP.D1]`), así que el cambio es una fila de configuración, sin código.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-04) ────────────────────────────────────────
 *  · Cola `presupuestos` encendida; `requester_positions` = encargado_sucursal, auxiliar_encargado, jefe_zona.
 *  · El puesto `aux_administrativo_logistica` existe (vivo) y lo tienen 2 cuentas activas: son las que ganan la entrada.
 *  · Ni quien atiende la puede levantar a nombre de esa persona: el servidor valida el puesto del TITULAR (`rechazoPorPuesto`).
 *
 * El catálogo y el alta leen la cola en cada operación (sin caché): surte efecto al aplicarse, sin desplegar código y sin
 * volver a iniciar sesión (no es un permiso del token).
 *
 * ⚠️ Sólo hace UPDATE: la compuerta del despliegue no extrae ningún objeto de esquema y FRENA el despliegue mientras esté
 *    pendiente. Aplicala en prod con `ops/prod/aplicar-migracion.sh` EN CUANTO se fusione (el envoltorio sólo aplica archivos
 *    que ya están en `origin/main`), y antes de soltar.
 *
 * Idempotente: no duplica el puesto, y una cola SIN lista (`requester_positions` NULL = cualquiera levanta) no se toca —
 * agregarle un puesto la cerraría para todos los demás.
 *
 * @param { import("knex").Knex } knex
 */

const COLA = 'presupuestos';
const PUESTO = 'aux_administrativo_logistica';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const r = await knex.raw(
    `UPDATE servicedesk.queues q
        SET requester_positions = array_append(q.requester_positions, ?::text), updated_at = now()
      WHERE q.code = ?
        AND q.deleted_at IS NULL
        AND q.requester_positions IS NOT NULL
        AND NOT (?::text = ANY (q.requester_positions))
        AND EXISTS (SELECT 1 FROM identity.positions p
                     WHERE p.tenant_id = q.tenant_id AND p.code = ?::text AND p.deleted_at IS NULL)`,
    [PUESTO, COLA, PUESTO, PUESTO],
  );
  // eslint-disable-next-line no-console
  console.log(`  [MSP.6] «${COLA}» recibe también de «${PUESTO}»: ${r.rowCount ?? 0} cola(s) actualizada(s)`);
};

/**
 * Quita el puesto de la lista de la cola, y nada más. No distingue si alguien lo había agregado antes por otro camino (el `up`
 * no lo duplica, pero el `down` lo retira igual).
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const r = await knex.raw(
    `UPDATE servicedesk.queues
        SET requester_positions = array_remove(requester_positions, ?::text), updated_at = now()
      WHERE code = ? AND deleted_at IS NULL AND ?::text = ANY (requester_positions)`,
    [PUESTO, COLA, PUESTO],
  );
  // eslint-disable-next-line no-console
  console.log(`  [MSP.6] down: «${PUESTO}» sale de «${COLA}»: ${r.rowCount ?? 0} cola(s)`);
};
