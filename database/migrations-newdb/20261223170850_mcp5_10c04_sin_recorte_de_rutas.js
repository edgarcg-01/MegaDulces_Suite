/**
 * `[MCP.5]` La caja `10c04` vuelve a ver todas las rutas, como sus cuatro compañeros.
 *
 * ── Qué se midió en prod el 2026-12-23 ──────────────────────────────────────
 * De las cinco cajas de la sucursal 01, `10c04` era la **única** con una regla de
 * alcance propia:
 *
 *     dimension=route · mode=listed · 2 rutas · area='*'
 *     nota: «[ID.3] default materializado del comportamiento vigente» (2026-12-14)
 *
 * Las otras cuatro no tienen ninguna, así que heredan la del rol `cajero`, que es
 * `route = all`. La regla personal **pisa** a la del rol, y por eso esa caja veía
 * dos rutas donde sus compañeras ven todas. En toda la base hay 14 personas con un
 * recorte así; ésta es la única de su puesto y de su sucursal.
 *
 * ⛔ **Lo que esto NO arregla, para que nadie lo busque acá.** El reporte original
 * era que no podía ver «Guías de carga» (`/almacen/pedidos/guias`). Eso **no** era
 * el permiso: `permisoEfectivoSql` da `true` para `PREVENTA_GUIAS_GESTIONAR` en esa
 * cuenta (control negativo con otra llave: `false`), porque el rol `cajero` la tiene
 * desde el 2026-12-20. Y tampoco es este recorte: esa pantalla acota por **sucursal**
 * (`readParam(query, 'warehouse', 'field/presale')`), no por ruta. Esta migración
 * quita un recorte que sí es real y que sí la deja distinta de sus compañeras, pero
 * si el síntoma de la pantalla sigue, la causa es otra y hay que volver a medir.
 *
 * ── Por qué cambia el modo y no borra la fila ───────────────────────────────
 * Con `mode='all'` el resolvedor ignora `values` (`scope.service.ts`: sólo `listed`
 * los lee), así que las dos rutas quedan guardadas en la columna sin tener efecto.
 * Volver atrás es un renglón y no hace falta que ningún UUID viaje en el repo, que
 * es público. Se conserva además el rastro: quién la creó y cuándo.
 *
 * ⭐ Esto mismo se hace desde `/admin/personas` → Datos → «Ve distinto en un área»
 * en medio minuto, que para eso se construyó la pantalla. Va como migración porque
 * se pidió hacerlo desde la sesión, no porque la pantalla no alcance.
 *
 * Autorizado por Edgar el 2026-12-23.
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const USUARIO = '10c04';
const DIMENSION = 'route';

const NOTA =
  '[MCP.5] Sin recorte de rutas: hereda `route = all` del rol cajero, como las otras cuatro cajas de ' +
  'la 01. El recorte a 2 rutas venia del default materializado de [ID.3] (2026-12-14) y era el unico ' +
  'de su puesto. Las 2 rutas quedan en `values`, sin efecto mientras el modo sea `all`. Edgar, 2026-12-23.';

/** La fila de alcance de esa persona en esa dimensión, o `null`. */
async function filaDeAlcance(knex, userId) {
  return knex('identity.user_scopes')
    .where({ tenant_id: TENANT, user_id: userId, dimension: DIMENSION })
    .first('id', 'area', 'mode', 'values', 'nota');
}

async function usuario(knex) {
  const u = await knex('identity.users')
    .where({ tenant_id: TENANT, username: USUARIO })
    .whereNull('deleted_at')
    .first('id');
  if (!u) throw new Error(`[MCP.5] No existe la cuenta "${USUARIO}" en este tenant.`);
  return u;
}

exports.up = async function up(knex) {
  const u = await usuario(knex);
  const antes = await filaDeAlcance(knex, u.id);

  if (!antes) {
    // Sin fila propia ya hereda `all` del rol: no hay nada que quitar.
    console.log(`[MCP.5] "${USUARIO}" no tiene regla propia de ${DIMENSION}: ya hereda la del rol. Sin cambios.`);
    return;
  }

  const cuantas = Array.isArray(antes.values) ? antes.values.length : 0;
  console.log(`[MCP.5] antes: mode=${antes.mode} · area=${antes.area} · ${cuantas} ruta(s)`);

  if (antes.mode === 'all') {
    console.log('[MCP.5] ya estaba en `all`. Sin cambios.');
    return;
  }

  const filas = await knex('identity.user_scopes')
    .where({ id: antes.id })
    // `updated_by` en null a propósito: lo movió una migración, no una persona desde la pantalla.
    .update({ mode: 'all', nota: NOTA, updated_at: knex.fn.now(), updated_by: null });

  const despues = await filaDeAlcance(knex, u.id);
  if (!despues || despues.mode !== 'all') {
    throw new Error(`[MCP.5] El modo quedó en "${despues ? despues.mode : 'sin fila'}", no en "all".`);
  }

  const quedan = Array.isArray(despues.values) ? despues.values.length : 0;
  console.log(`[MCP.5] después: mode=${despues.mode} · ${quedan} ruta(s) guardadas, sin efecto · ${filas} fila(s)`);
};

exports.down = async function down(knex) {
  const u = await usuario(knex);
  const fila = await filaDeAlcance(knex, u.id);
  if (!fila) {
    console.log(`[MCP.5] "${USUARIO}" no tiene fila de ${DIMENSION}: nada que revertir.`);
    return;
  }
  if (fila.mode === 'listed') {
    console.log('[MCP.5] ya estaba en `listed`. Sin cambios.');
    return;
  }
  const cuantas = Array.isArray(fila.values) ? fila.values.length : 0;
  if (cuantas === 0) {
    throw new Error('[MCP.5] No se revierte a `listed` con la lista vacía: dejaría a la persona sin ninguna ruta.');
  }
  await knex('identity.user_scopes')
    .where({ id: fila.id })
    .update({ mode: 'listed', nota: '[ID.3] default materializado del comportamiento vigente', updated_at: knex.fn.now() });
  console.log(`[MCP.5] revertido: mode=listed con sus ${cuantas} ruta(s).`);
};
