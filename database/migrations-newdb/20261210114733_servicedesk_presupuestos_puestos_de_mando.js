'use strict';
/**
 * `[MSP.7]` — «Presupuestos y Requerimientos» también recibe solicitudes de los PUESTOS DE MANDO: las jefaturas de área, la
 * Gerencia Administrativa y Financiera, las coordinaciones de área y la supervisión de ventas. Amplía D1 del plan
 * (`FASE_MSP_PRESUPUESTOS_Y_REQUERIMIENTOS.md` §4, D1c) por pedido del usuario del 2026-12-10: los jefes de área necesitan
 * pedirle gastos a la coordinación de Presupuestos y el área se los rechazaba («Esta área sólo recibe solicitudes de: …»).
 * El usuario eligió «todos los mandos» (y no sólo las jefaturas, ni abrirla a todos). Como `[MSP.6]`, es una fila de
 * configuración, sin código: D1 se decide por puesto y la Configuración no edita esta lista (`[MSP.D1]`).
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-10; re-medido el 2026-12-11 sin cambios) ───
 *  · Cola `presupuestos` encendida; `requester_positions` = encargado_sucursal, auxiliar_encargado, jefe_zona,
 *    aux_administrativo_logistica: 20 cuentas activas pueden levantar.
 *  · Los 18 puestos de abajo existen (vivos) con `identity.positions.nivel` en jefatura (6), gerencia (1), coordinación (9) y
 *    supervisión (2); hoy los tienen 21 cuentas activas. Los 9 sin cuenta entran igual: el puesto es la regla, no la persona.
 *  · Quedan FUERA, a propósito: Dirección (no la pidió el usuario) y los puestos sin `nivel` en el organigrama
 *    (`supervisor_inventarios`, `coordinador_tlmk`).
 *
 * El catálogo y el alta leen la cola en cada operación (sin caché): surte efecto al aplicarse, sin desplegar código y sin
 * volver a iniciar sesión (no es un permiso del token).
 *
 * ⚠️ Sólo hace UPDATE: la compuerta del despliegue no extrae ningún objeto de esquema y FRENA el despliegue mientras esté
 *    pendiente. Aplicala en prod con `ops/prod/aplicar-migracion.sh` EN CUANTO se fusione (el envoltorio sólo aplica archivos
 *    que ya están en `origin/main`), y antes de soltar.
 *
 * Idempotente: no duplica un puesto que ya está, no agrega un código que no existe vivo en el tenant, y una cola SIN lista
 * (`requester_positions` NULL = cualquiera levanta) no se toca — agregarle puestos la cerraría para todos los demás.
 *
 * @param { import("knex").Knex } knex
 */

const COLA = 'presupuestos';
/** En el orden del organigrama: jefaturas, gerencia, coordinaciones, supervisión. */
const PUESTOS = [
  // jefatura
  'jefatura_capital_humano',
  'jefatura_cedis',
  'jefe_mantenimiento',
  'jefe_marketing',
  'sistemas',
  'tesoreria',
  // gerencia (la de zona, `jefe_zona`, ya estaba desde D1)
  'jefe_finanzas',
  // coordinación (`encargado_sucursal` ya estaba desde D1)
  'gerente_compras',
  'prevencion',
  'encargado_operaciones',
  'encargado_cajas',
  'encargado_logistica',
  'encargado_contabilidad',
  'encargado_almacen_cedis',
  'coordinador_mkt_digital',
  'coordinador_piso_ventas',
  // supervisión
  'supervisor_rd',
  'supervisor_rv',
];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // Los que faltan, en el orden de PUESTOS, sólo si están vivos en el tenant de la cola y no están ya en su lista.
  const faltan = `ARRAY(
      SELECT x.code FROM unnest(?::text[]) WITH ORDINALITY AS x(code, ord)
       WHERE NOT (x.code = ANY (q.requester_positions))
         AND EXISTS (SELECT 1 FROM identity.positions p
                      WHERE p.tenant_id = q.tenant_id AND p.code = x.code AND p.deleted_at IS NULL)
       ORDER BY x.ord)`;
  const r = await knex.raw(
    `UPDATE servicedesk.queues q
        SET requester_positions = q.requester_positions || ${faltan}, updated_at = now()
      WHERE q.code = ?
        AND q.deleted_at IS NULL
        AND q.requester_positions IS NOT NULL
        AND cardinality(${faltan}) > 0
      RETURNING q.requester_positions`,
    [PUESTOS, COLA, PUESTOS],
  );
  const lista = r.rows?.[0]?.requester_positions ?? null;
  // eslint-disable-next-line no-console
  console.log(`  [MSP.7] «${COLA}» recibe también de los puestos de mando: ${r.rowCount ?? 0} cola(s); lista = ${lista ? lista.length + ' puestos' : 'sin cambio'}`);
};

/**
 * Quita de la lista de la cola los 18 puestos, y nada más: los 4 de D1/D1b se quedan. No distingue si alguien había agregado
 * uno de ellos antes por otro camino (el `up` no lo duplica, pero el `down` lo retira igual); medido el 2026-12-10, ninguno
 * de los 18 estaba en la lista.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const r = await knex.raw(
    `UPDATE servicedesk.queues
        SET requester_positions = ARRAY(SELECT e FROM unnest(requester_positions) WITH ORDINALITY AS t(e, ord)
                                         WHERE NOT (e = ANY (?::text[])) ORDER BY ord),
            updated_at = now()
      WHERE code = ? AND deleted_at IS NULL AND requester_positions && ?::text[]`,
    [PUESTOS, COLA, PUESTOS],
  );
  // eslint-disable-next-line no-console
  console.log(`  [MSP.7] down: los puestos de mando salen de «${COLA}»: ${r.rowCount ?? 0} cola(s)`);
};
