'use strict';
/**
 * `[PDV.VAL]` R1d — El cliente que pide su factura desde el QR puede marcar «Guardar mis datos para mis próximas compras»
 * y deja su celular (Edgar, 2026-12-19: «que se muestre opción de guardar sus datos para futuras compras y agregue el
 * número de teléfono»). Queda en el pedido como solicitud: el alta del cliente la confirma la sucursal (R2/R3, D3 b),
 * nunca la página pública sola. El celular sirve para encontrarlo en caja (después, F5 por celular).
 *
 * Agrega a `commercial.pos_factura_pedidos`:
 *  · `registrar` boolean NOT NULL DEFAULT false: pidió que se le registre.
 *  · `celular` char(10): 10 dígitos de México, sin lada internacional. Obligatorio si `registrar`.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-19) ─────────────────────────────────────────
 *  · `commercial.pos_factura_pedidos`: 0 filas. Agregar columnas con un valor constante no reescribe la tabla.
 *  · El único camino que inserta es `insertarPedido` (pos-factura-publica.ts): ya manda las dos columnas.
 *
 * Va ANTES que el código que las escribe. El código anterior no las conoce y sigue insertando (toman su default).
 * Permisos: los de la tabla (app_runtime lee e inserta). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_val_r1d_registro_y_celular_del_pedido]';
const T = 'pos_factura_pedidos';

async function hayRestriccion(knex, nombre) {
  const { rows } = await knex.raw(
    `SELECT 1 FROM pg_constraint WHERE conrelid = 'commercial.${T}'::regclass AND conname = ?`, [nombre]);
  return rows.length > 0;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasColumn(T, 'registrar'))) {
    await knex.raw(`ALTER TABLE commercial.${T} ADD COLUMN registrar boolean NOT NULL DEFAULT false`);
  }
  if (!(await knex.schema.withSchema('commercial').hasColumn(T, 'celular'))) {
    await knex.raw(`ALTER TABLE commercial.${T} ADD COLUMN celular char(10)`);
  }
  if (!(await hayRestriccion(knex, `${T}_celular_chk`))) {
    await knex.raw(`ALTER TABLE commercial.${T} ADD CONSTRAINT ${T}_celular_chk CHECK (celular IS NULL OR celular ~ '^[0-9]{10}$')`);
  }
  if (!(await hayRestriccion(knex, `${T}_registrar_chk`))) {
    await knex.raw(`ALTER TABLE commercial.${T} ADD CONSTRAINT ${T}_registrar_chk CHECK (NOT registrar OR celular IS NOT NULL)`);
  }
  await knex.raw(`COMMENT ON COLUMN commercial.${T}.registrar IS
    '[PDV.VAL] R1d El cliente pidió guardar sus datos para sus próximas compras: lo confirma la sucursal (R2/R3), no la página.'`);
  await knex.raw(`COMMENT ON COLUMN commercial.${T}.celular IS
    '[PDV.VAL] R1d Celular del cliente, 10 dígitos de México. Obligatorio si registrar. Dato personal: no va a registros (S11).'`);

  // Las dos restricciones existen. Que rechacen un registro sin celular o un celular de otra forma lo prueba
  // pos-factura-publica-registro.it.spec.ts contra Postgres (la tabla está vacía y un pedido exige un ticket real).
  const { rows } = await knex.raw(
    `SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = 'commercial.${T}'::regclass AND conname IN (?, ?)`,
    [`${T}_celular_chk`, `${T}_registrar_chk`],
  );
  if (rows.length !== 2) throw new Error(`${TAG} faltan las restricciones del celular`);
  console.log(`${TAG} registrar y celular en ${T}, con sus dos restricciones.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, sólo si nadie pidió registrarse (no se borra un dato que dejó un cliente). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasColumn(T, 'celular'))) return;
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${T} WHERE registrar OR celular IS NOT NULL`);
  if (rows[0].n > 0) throw new Error(`${TAG} hay ${rows[0].n} pedidos con celular o registro: no se borran (regla 5).`);
  await knex.raw(`ALTER TABLE commercial.${T} DROP CONSTRAINT IF EXISTS ${T}_registrar_chk`);
  await knex.raw(`ALTER TABLE commercial.${T} DROP CONSTRAINT IF EXISTS ${T}_celular_chk`);
  await knex.raw(`ALTER TABLE commercial.${T} DROP COLUMN IF EXISTS celular`);
  await knex.raw(`ALTER TABLE commercial.${T} DROP COLUMN IF EXISTS registrar`);
};
