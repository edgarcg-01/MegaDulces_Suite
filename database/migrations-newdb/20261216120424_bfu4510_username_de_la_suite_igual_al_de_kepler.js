'use strict';
/**
 * `[BFU.4.5.10]` — **Dulce y Edith entran a la Suite con su usuario de Kepler**: `dulce_alatorre` pasa a `42dmar` y
 * `edith_arredondo` a `54aux`. Pedido de Edgar, 2026-12-16: con el usuario de la Suite distinto al del ERP no puede
 * escribir en las cajas.
 *
 * No es una excepción: 22 personas activas más ya entran con su login de Kepler como username (`10c01`, `42deve`,
 * `40rmh`, `44c02`, `54bcz`…). Estas dos se habían dado de alta con un username «humano» y quedaron fuera del patrón.
 *
 * ── El choque que hay que resolver primero ──────────────────────────────────────────────────────────────────────
 * ⛔ `42dmar` **ya está ocupado**: es el usuario VIEJO de la misma persona (`DULCE MARIA ALATORRE RUEDA`, `cajero`,
 * sucursal 02), dado de baja el 9 de septiembre de 2026, y `identity.users` tiene índice único `(tenant_id, username)`.
 * Así que el renombre directo falla. Se libera primero: el de baja pasa a `42dmar.baja.20260909`, que deja ver de un
 * vistazo qué era y cuándo dejó de serlo. No se borra —tiene historia colgando— y no se reactiva: es `cajero`, y la
 * persona hoy es `auxiliar_tienda`. `54aux` sí estaba libre (medido).
 *
 * ── Lo medido antes de escribirla (pg-prod `7688376744939610156`, sólo lectura, 2026-12-16) ─────────────────────
 *  · `dulce_alatorre` (b420a04c…, `auxiliar_tienda`, 02) y `edith_arredondo` (7a870f49…, `auxiliar_tienda`, 05),
 *    las dos activas y trabajando hoy.
 *  · `42dmar` (8c179641…) existe, `activo = false`, `status = 'terminated'`, último ingreso el 9-sep-2026.
 *  · `54aux` no existe como username de la Suite.
 *  · Las ligas de `identity.user_kepler_logins` van por `user_id`, no por username: **sobreviven al renombre**.
 *
 * ── ⚠️ Lo que este cambio se lleva por delante, y se declara ────────────────────────────────────────────────────
 *  · El username se guarda **como texto** en 22 tablas de historia (`created_by_username` en catálogo, promociones,
 *    ediciones de OC; `username` en los conteos de inventario). Lo que estas dos hicieron hasta hoy va a seguir
 *    diciendo `dulce_alatorre` / `edith_arredondo`, y lo nuevo dirá `42dmar` / `54aux`. No son llaves foráneas y
 *    nada se rompe, pero **una búsqueda por username no las encuentra enteras**: hay que buscar por las dos.
 *  · Las alertas en vivo se emiten por username (`alerts.emitTo(tenant, username, …)`). Hasta que vuelvan a entrar,
 *    su sesión abierta queda con el username viejo. Por eso se les revoca la sesión aquí mismo: el punto del cambio
 *    es justamente que entren con el usuario de Kepler.
 *  · ⚠️ **NO MEDIDO**: que el username de la Suite sea lo que hoy impide escribir en las cajas. Se buscó en el
 *    código del cobro en Kepler y no aparece ninguna comparación entre `identity.users.username` y el capturista
 *    del ERP —la Suite firma en Kepler como `SUITE`, no como la persona—. La causa que lo motiva es de Edgar, de
 *    la operación, no una medición de este repo. El cambio se hace igual porque alinea a estas dos con las otras 22.
 *
 * Idempotente: si ya quedaron renombradas, no hace nada. Se niega si el usuario de baja resultara estar activo.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';

/** Qué username libera a cuál. `libera` = el de baja que hay que mover para dejar el nombre libre. */
const CAMBIOS = [
  {
    de: 'dulce_alatorre',
    a: '42dmar',
    nombre: 'Dulce Maria Alatorre Rueda',
    sucursal: '02',
    libera: { username: '42dmar', nuevo: '42dmar.baja.20260909' },
  },
  {
    de: 'edith_arredondo',
    a: '54aux',
    nombre: 'Edith Arredondo Moreno',
    sucursal: '05',
    libera: null,
  },
];

const una = async (knex, username) => (await knex.raw(
  `SELECT id, username, nombre, warehouse_code, activo, status FROM identity.users WHERE tenant_id = ? AND username = ?`,
  [TENANT, username])).rows[0] || null;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

  let movidos = 0;
  for (const c of CAMBIOS) {
    const yaEsta = await una(knex, c.a);
    const viejo = await una(knex, c.de);

    // Ya renombrada en una corrida anterior: la persona vive con el username nuevo y el viejo no existe.
    if (yaEsta && !viejo && yaEsta.nombre === c.nombre) {
      console.log(`[BFU.4.5.10] «${c.a}» ya es ${c.nombre}: no se toca.`);
      continue;
    }
    // Ni el viejo ni el nuevo: es una base sin estas personas (la del CI, que nace vacía, o una de desarrollo). No hay
    // testigo de a quién renombrar, así que no se toca y se declara. En prod ya se aplicó con las dos personas. Sin esto
    // el CI no levanta la base: el arranque no salta una migración cuyo nombre dice «user» (dev-bootstrap-empty-db).
    if (!yaEsta && !viejo) {
      console.log(`[BFU.4.5.10] no existe «${c.de}» ni «${c.a}»: base sin esta persona, no se renombra (NO MEDIDO aquí).`);
      continue;
    }
    if (!viejo) throw new Error(`[BFU.4.5.10] no existe el usuario «${c.de}»: no hay a quién renombrar.`);
    if (viejo.nombre !== c.nombre) {
      throw new Error(`[BFU.4.5.10] «${c.de}» es ${viejo.nombre}, no ${c.nombre}: no se renombra a ciegas.`);
    }
    if (!viejo.activo) throw new Error(`[BFU.4.5.10] «${c.de}» esta dado de baja: no se le cambia el usuario.`);
    if (viejo.warehouse_code !== c.sucursal) {
      throw new Error(`[BFU.4.5.10] «${c.de}» es de la sucursal ${viejo.warehouse_code || 'ninguna'}, y ${c.a} es de la ${c.sucursal}.`);
    }

    // ── Liberar el username ocupado por el usuario DE BAJA ───────────────────────────────────────────────────
    if (c.libera) {
      const ocupa = await una(knex, c.libera.username);
      if (ocupa) {
        if (ocupa.activo) {
          throw new Error(`[BFU.4.5.10] «${c.libera.username}» lo tiene ${ocupa.nombre} y esta ACTIVO: no se le quita el usuario a alguien que trabaja.`);
        }
        await knex.raw(
          `UPDATE identity.users SET username = ?, updated_at = now() WHERE tenant_id = ? AND id = ?`,
          [c.libera.nuevo, TENANT, ocupa.id]);
        console.log(`[BFU.4.5.10] liberado: «${c.libera.username}» (${ocupa.nombre}, de baja desde ${ocupa.status}) pasa a «${c.libera.nuevo}».`);
      }
    }

    const choca = await una(knex, c.a);
    if (choca) throw new Error(`[BFU.4.5.10] «${c.a}» sigue ocupado por ${choca.nombre}: no se puede renombrar a «${c.de}».`);

    // ── El renombre, y fuera la sesión: el punto es que entre con el usuario de Kepler ───────────────────────
    await knex.raw(
      `UPDATE identity.users SET username = ?, sessions_revoked_at = now(), updated_at = now()
        WHERE tenant_id = ? AND id = ?`,
      [c.a, TENANT, viejo.id]);
    movidos += 1;
    console.log(`[BFU.4.5.10] «${c.de}» -> «${c.a}» (${c.nombre}, sucursal ${c.sucursal}). Tiene que volver a entrar.`);
  }

  // Las ligas con Kepler van por user_id: se comprueba que siguieran en pie (si la tabla existe: en el CI puede faltar).
  if (!(await knex.schema.withSchema('identity').hasTable('user_kepler_logins'))) {
    console.log(`[BFU.4.5.10] ${movidos} usuario(s) renombrado(s). Sin identity.user_kepler_logins en esta base: ligas NO MEDIDAS.`);
    return;
  }
  const { rows: ligas } = await knex.raw(
    `SELECT k.kepler_login, u.username FROM identity.user_kepler_logins k JOIN identity.users u ON u.id = k.user_id
      WHERE k.tenant_id = ? AND k.deleted_at IS NULL ORDER BY 1`, [TENANT]);
  console.log(`[BFU.4.5.10] ${movidos} usuario(s) renombrado(s). Ligas con Kepler intactas: ${ligas.map((l) => `${l.kepler_login}=${l.username}`).join(', ') || 'ninguna'}.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: devuelve los dos usernames y el que se liberó. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

  for (const c of CAMBIOS) {
    const p = await una(knex, c.a);
    if (p && p.nombre === c.nombre) {
      await knex.raw(`UPDATE identity.users SET username = ?, updated_at = now() WHERE tenant_id = ? AND id = ?`,
        [c.de, TENANT, p.id]);
    }
    if (c.libera) {
      const b = await una(knex, c.libera.nuevo);
      if (b) {
        await knex.raw(`UPDATE identity.users SET username = ?, updated_at = now() WHERE tenant_id = ? AND id = ?`,
          [c.libera.username, TENANT, b.id]);
      }
    }
  }
  console.log('[BFU.4.5.10] usernames devueltos a como estaban.');
};
