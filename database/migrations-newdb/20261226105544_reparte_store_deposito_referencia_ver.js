/**
 * `[CB.132.3]` — Reparte `STORE_DEPOSITO_REFERENCIA_VER`: con qué número (`SSMMDDV`) deposita la tienda el efectivo
 * de un día de venta. La pantalla es `/tienda/deposito` y el endpoint `GET finance/bank/efectivo-tienda/referencias`.
 *
 * ⛔ **Sin esta migración la pantalla no existe para nadie** (ley 8: un módulo no está entregado hasta que su permiso
 * está repartido en prod). La llave es nueva: ningún rol la trae, ni siquiera `superadmin`.
 *
 * A quién, y por qué (los roles se midieron en prod el 2026-12-26):
 *   - **Quien deposita**: `cajero` (29 personas, 29 con sucursal), `encargado_tienda` (10/10), `auxiliar_tienda` (7/7)
 *     y `piso_tienda` (10 de 11). Ninguno tiene una sola clave `FINANCE_BANK_*`, por eso la llave no podía ser la de Bancos.
 *   - **Quien concilia y arma el cartel de la caja**: `finanzas`, `finanzas_operativo`, `tesoreria` — que a su vez NO
 *     tienen `STORE_ARQUEO_VER`, por eso tampoco podía colgarse de la del arqueo.
 *   - `superadmin` y `direccion`, como con las demás llaves de lectura.
 *
 * IDEMPOTENTE: `permissions -> 'KEY' IS NULL` (NO el operador `?`: knex no lo escapa). Nunca pisa lo que alguien haya
 * puesto a mano desde /admin/roles. Pide RE-LOGIN: el permiso viaja en el JWT.
 *
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
exports.up = async function (knex) {
  const key = 'STORE_DEPOSITO_REFERENCIA_VER';
  const roles = [
    'cajero',
    'encargado_tienda',
    'auxiliar_tienda',
    'piso_tienda',
    'finanzas',
    'finanzas_operativo',
    'tesoreria',
    'direccion',
    'superadmin',
  ];
  const patch = JSON.stringify({ [key]: true });
  const result = await knex.raw(
    `UPDATE role_permissions
        SET permissions = permissions || :patch::jsonb
      WHERE role_name = ANY(:roles)
        AND permissions -> :key IS NULL`,
    { patch, roles, key },
  );
  console.log(`[CB.132.3] ${key} otorgado a ${result.rowCount ?? 0} rol(es) de ${roles.length} pedidos.`);
};

exports.down = async function () {
  // No se retira: quitar una llave de lectura ya repartida deja la pantalla sin puerta y nadie lo nota.
  console.log('[CB.132.3] down: no-op.');
};
