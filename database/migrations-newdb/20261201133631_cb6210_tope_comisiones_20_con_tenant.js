'use strict';
/**
 * `[CB.62.10]` — **El tope diario de comisiones de terminal pasa de 5 a 20, esta vez de verdad.**
 *
 * ⛔⛔ **Corrige a `20261201103848_sube_tope_comisiones_terminal_20.js`, que se aplicó en prod el
 * 2026-12-01 a las 13:35 (ledger 2207), dijo `OK` en 0.1 s y NO MOVIÓ NI UNA FILA.**
 *
 * ── La causa, medida con su control ──────────────────────────────────────────────────────────
 * Aquella migración abría con `knex.schema.hasTable('commercial.kepler_push_switch')` y salía por
 * el `return` temprano. **`hasTable` NO parte el esquema del nombre**: busca una tabla *llamada*
 * `commercial.kepler_push_switch` y devuelve **false**. Medido contra prod ese día:
 *
 * | lo que se preguntó | respuesta |
 * |---|---|
 * | `hasTable('commercial.kepler_push_switch')` | **false** ← lo que usó la migración |
 * | `withSchema('commercial').hasTable('kepler_push_switch')` | **true** ← el control |
 * | `hasTable('kepler_push_switch')` | false (depende del `search_path`) |
 *
 * ⚠️ **Y la primera explicación que di era otra y estaba mal**: supuse RLS (la tabla tiene
 * `FORCE ROW LEVEL SECURITY` y la política `tenant_id = current_tenant_id()`), pero el aplicador
 * entra como `postgres`, que es superusuario y **la saltea**: medido desde el propio pod, ve las 8
 * filas con `app.tenant_id` en NULL. El guardia de tenant de abajo se conserva igual —cuesta nada
 * y deja de depender de que el aplicador sea superusuario—, pero no es lo que fallaba.
 *
 * ⛔ **La guardia vieja tampoco servía.** Traía `if (r !== 8) console.log(...)`, que sí corrió —
 * pero vivía **después del `return`**, así que nunca corrió. (⚠️ La primera versión de este
 * comentario culpaba al envoltorio de no relayar el stdout del pod: **es falso** — el
 * `console.log` de abajo sí llegó a la terminal al aplicar esta migración.)
 * Una guardia que sólo imprime no es una guardia: acá se **verifica el estado final y se tira la
 * transacción** si no quedó como debe.
 *
 * ── Medido en prod antes de esta migración (2026-12-01 13:45, sólo lectura) ──────────────────
 *  · `system_identifier 7688376744939610156`, base `railway`, `192.168.0.222:5434`.
 *  · Las 8 sucursales con terminal (01–08) siguen en `tope_dia = 5`, con `updated_at` del
 *    **2026-11-27 09:58**: la fila no se tocó.
 *  · El CEDIS `00` no tiene renglón de este tipo — no tiene terminal de venta.
 *
 * Idempotente: la segunda corrida no machea nada en el `UPDATE` y la verificación pasa igual,
 * porque comprueba el **estado final**, no cuántas filas cambió esta vez.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ESQUEMA = 'commercial';
const TABLA = 'kepler_push_switch';
const TIPO = 'comisiones_terminal';
const TOPE_VIEJO = 5;
const TOPE_NUEVO = 20;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // ⛔ `withSchema`, no `'commercial.kepler_push_switch'`: con el punto adentro da false y la
  //    migración se salta a sí misma sin fallar. Eso es exactamente lo que pasó el 2026-12-01.
  if (!(await knex.schema.withSchema(ESQUEMA).hasTable(TABLA))) {
    throw new Error(`[CB.62.10] No existe ${ESQUEMA}.${TABLA}: esta migración no tiene sentido sin ella.`);
  }
  // No hace falta con el aplicador de hoy (entra como superusuario), pero deja de depender de eso.
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

  const cambiadas = await knex(`${ESQUEMA}.${TABLA}`)
    .where({ tenant_id: TENANT, tipo: TIPO, tope_dia: TOPE_VIEJO })
    .update({
      tope_dia: TOPE_NUEVO,
      nota: 'Tope 5 -> 20 el 2026-12-01, pedido por Edgar para poner al dia el represamiento de comisiones. A 5/dia la 01 se topo el 29-nov y un dia de $504.54 no se escribio; el contador es compartido con PGP (3 de comisiones + 2 de vales ese dia).',
      updated_at: knex.fn.now(),
    });

  // ── La verificación, sobre el ESTADO FINAL ─────────────────────────────────────────────────
  // No se cuenta lo que cambió esta corrida (eso rompería la idempotencia): se comprueba que al
  // salir no quede ninguna fila de este tipo por debajo del tope nuevo. Si quedara, la
  // transacción se tira y la migración vuelve a estar pendiente, que es lo que tiene que pasar.
  const quedan = await knex(`${ESQUEMA}.${TABLA}`)
    .where({ tenant_id: TENANT, tipo: TIPO }).andWhere('tope_dia', '<', TOPE_NUEVO).count({ n: '*' }).first();
  const faltantes = Number(quedan && quedan.n) || 0;
  if (faltantes > 0) {
    throw new Error(
      `[CB.62.10] El tope NO subió: quedan ${faltantes} fila(s) de ${TIPO} por debajo de ${TOPE_NUEVO} ` +
      `(cambiadas en esta corrida: ${cambiadas}).`,
    );
  }
  const total = await knex(`${ESQUEMA}.${TABLA}`).where({ tenant_id: TENANT, tipo: TIPO }).count({ n: '*' }).first();
  // eslint-disable-next-line no-console
  console.log(`[CB.62.10] tope=${TOPE_NUEVO} en las ${Number(total && total.n) || 0} filas de ${TIPO}; esta corrida cambió ${cambiadas}.`);
};

/**
 * Devuelve a 5 lo que este `up` dejó en 20.
 * ⚠️ Declarado: si alguien pone otra fila de este tipo en 20 a mano, el `down` también la baja —
 * no hay forma de distinguirlas sin guardar el valor viejo por fila, y para ocho diales de un
 * interruptor no vale una tabla de historia.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema(ESQUEMA).hasTable(TABLA))) return;
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex(`${ESQUEMA}.${TABLA}`)
    .where({ tenant_id: TENANT, tipo: TIPO, tope_dia: TOPE_NUEVO })
    .update({ tope_dia: TOPE_VIEJO, updated_at: knex.fn.now() });
};
