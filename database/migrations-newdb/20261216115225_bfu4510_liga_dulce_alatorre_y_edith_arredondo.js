'use strict';
/**
 * `[BFU.4.5.10]` — **Las dos primeras ligas «usuario de Kepler → persona de la Suite»**: Dulce Alatorre con `42DMAR`
 * (La Piedad Abastos, 02) y Edith Arredondo con `54AUX` (Zamora Centro, 05). Pedido de Edgar, 2026-12-16.
 *
 * `identity.user_kepler_logins` nació vacía a propósito: el ODS dice QUIÉN CAPTURÓ (`kdm1.c67`), no quién es esa
 * persona en la Suite, y ese par es un parámetro que alguien decide, no un dato derivable. Hasta hoy tenía **0 filas**,
 * así que todo lo que la lee —`analytics.v_kepler_deposit_capturers`, que resuelve a quién va un depósito sin
 * documento— devolvía `user_id` nulo para los 12 logins que encontraba. Esto la enciende con dos filas.
 *
 * ── Lo medido antes de escribirla (pg-prod `7688376744939610156`, sólo lectura, 2026-12-16) ─────────────────────
 *  · `42DMAR` existe y captura HOY en Kepler: 35,712 documentos en la 02 (y 15,379 en la 03 hasta enero de 2026).
 *  · `54AUX` existe y captura en la 05: 714 documentos entre el 27-oct y el 15-dic de 2026.
 *  · La 05 es **Zamora Centro** (`commercial.warehouses`), que es la sucursal de Edith.
 *  · `dulce_alatorre` (Dulce Maria Alatorre Rueda, `auxiliar_tienda`, 02) y `edith_arredondo` (Edith Arredondo
 *    Moreno, `auxiliar_tienda`, 05) están activas y entraron hoy a la Suite.
 *  · ⭐ El testigo que cierra la identidad de Dulce sin depender de nadie: su usuario VIEJO de la Suite **se llamaba
 *    `42dmar`** —mismo nombre, misma sucursal 02—, hoy `terminated` desde septiembre. El login de Kepler y el
 *    username viejo coinciden, así que la liga no es una suposición por parecido de nombre.
 *  · La tabla tenía 0 filas; el índice único vivo es `(tenant_id, kepler_login)`: un login, una sola persona.
 *
 * ── ⚠️ Lo que se declara, porque no se midió ────────────────────────────────────────────────────────────────────
 *  · `54AUX` es un login **genérico** («AUX» = auxiliar), no personal como `42DMAR`. Si otra persona de la 05 llegara
 *    a capturar con él, la liga le atribuiría a Edith trabajo ajeno. Baja el riesgo que la otra auxiliar activa de la
 *    05 (Jessica Hurtado) tenga el suyo propio, `54BCZ`, pero **Kepler no dice quién se sentó al teclado**: esto es
 *    una afirmación de Edgar, no una medición. Si deja de ser cierto, se borra la fila (soft delete).
 *  · Kepler sobrescribe `c67` al cancelar un documento: un cancelado dice quién lo canceló, no quién lo capturó.
 *
 * ── El control, y por qué no lo dicta este archivo ──────────────────────────────────────────────────────────────
 * Antes de insertar, cada par se verifica contra DOS fuentes que no son este código: la persona tiene que existir,
 * estar activa y ser de esa sucursal en `identity.users`; y el login tiene que haber capturado de verdad en esa
 * sucursal de Kepler en los últimos 180 días (`kepler_ods.kdm1`). Si cualquiera falla, la migración **se niega** en
 * vez de ligar a un fantasma. Donde no hay ODS (CI, base de desarrollo) no hay testigo: no siembra y lo declara.
 *
 * Idempotente: no pisa una liga viva que ya exista, y no vuelve a sembrar lo sembrado.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';

/** Las ligas que pidió Edgar. El `user_id` se DERIVA del username: no se escriben UUID a mano. */
const LIGAS = [
  {
    username: 'dulce_alatorre',
    login: '42DMAR',
    sucursal: '02',
    note: '[BFU.4.5.10] Dulce Maria Alatorre Rueda, auxiliar de tienda en La Piedad Abastos (02). Pedido de Edgar, 2026-12-16. Su usuario viejo de la Suite se llamaba 42dmar (terminated): el login de Kepler y ese username coinciden.',
  },
  {
    username: 'edith_arredondo',
    login: '54AUX',
    sucursal: '05',
    note: '[BFU.4.5.10] Edith Arredondo Moreno, auxiliar de tienda en Zamora Centro (05). Pedido de Edgar, 2026-12-16. OJO: 54AUX es un login generico (auxiliar), no personal; si otra persona captura con el, la atribucion deja de ser cierta.',
  },
];

/** Los documentos que ese login capturo en esa sucursal de Kepler en los ultimos 180 dias, o null si no hay ODS. */
async function testigoEnKepler(knex, login, sucursal) {
  const existe = await knex.raw(`SELECT to_regclass('kepler_ods.kdm1') IS NOT NULL AS hay`);
  if (!existe.rows[0].hay) return null;
  const { rows } = await knex.raw(
    `SELECT count(*)::int AS docs, max(c9)::date AS ultimo
       FROM kepler_ods.kdm1
      WHERE btrim(c67) = ? AND sucursal = ? AND c9 >= current_date - 180`,
    [login, sucursal]);
  return rows[0];
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

  if (!(await knex.schema.withSchema('identity').hasTable('user_kepler_logins'))) {
    throw new Error('[BFU.4.5.10] no existe identity.user_kepler_logins: falta la migracion 20261124100054 que la crea.');
  }

  let sembradas = 0;
  let saltadas = 0;
  for (const l of LIGAS) {
    // ── Testigo 1: la persona, en la Suite ────────────────────────────────────────────────────────────────────
    const { rows: personas } = await knex.raw(
      `SELECT id, nombre, warehouse_code, activo FROM identity.users WHERE tenant_id = ? AND username = ?`,
      [TENANT, l.username]);
    if (!personas.length) throw new Error(`[BFU.4.5.10] no existe el usuario «${l.username}» en la Suite: no se liga a nadie.`);
    const p = personas[0];
    if (!p.activo) throw new Error(`[BFU.4.5.10] «${l.username}» esta dado de baja: un login vivo de Kepler no se liga a una persona inactiva.`);
    if (p.warehouse_code !== l.sucursal) {
      throw new Error(`[BFU.4.5.10] «${l.username}» es de la sucursal ${p.warehouse_code || 'ninguna'}, y ${l.login} captura en la ${l.sucursal}.`);
    }

    // ── Testigo 2: el login, capturando de verdad en Kepler ───────────────────────────────────────────────────
    const k = await testigoEnKepler(knex, l.login, l.sucursal);
    if (k === null) {
      console.log(`[BFU.4.5.10] NO MEDIDO: esta base no tiene kepler_ods.kdm1, asi que no se puede verificar que ${l.login} exista. NO se siembra la liga de «${l.username}».`);
      saltadas += 1;
      continue;
    }
    if (!k.docs) {
      throw new Error(`[BFU.4.5.10] el login ${l.login} no capturo ni un documento en la sucursal ${l.sucursal} en 180 dias: no se liga a un fantasma.`);
    }

    // ── Que no este ya ligado a otra persona viva ─────────────────────────────────────────────────────────────
    const { rows: previas } = await knex.raw(
      `SELECT u.username FROM identity.user_kepler_logins k JOIN identity.users u ON u.id = k.user_id
        WHERE k.tenant_id = ? AND k.kepler_login = ? AND k.deleted_at IS NULL`,
      [TENANT, l.login]);
    if (previas.length) {
      if (previas[0].username === l.username) {
        console.log(`[BFU.4.5.10] ${l.login} ya esta ligado a «${l.username}»: no se toca.`);
      } else {
        throw new Error(`[BFU.4.5.10] ${l.login} ya esta ligado a «${previas[0].username}», no a «${l.username}». Un login, una sola persona: hay que decidir cual.`);
      }
      continue;
    }

    const r = await knex.raw(
      `INSERT INTO identity.user_kepler_logins (tenant_id, user_id, kepler_login, note)
       VALUES (?, ?, ?, ?)`,
      [TENANT, p.id, l.login, l.note]);
    sembradas += r.rowCount || 0;
    console.log(`[BFU.4.5.10] ${l.login} -> «${l.username}» (${p.nombre}, sucursal ${l.sucursal}): ${k.docs} documentos en Kepler, el ultimo del ${k.ultimo}.`);
  }

  const { rows: [t] } = await knex.raw(
    `SELECT count(*)::int AS vivas FROM identity.user_kepler_logins WHERE tenant_id = ? AND deleted_at IS NULL`, [TENANT]);
  console.log(`[BFU.4.5.10] ${sembradas} liga(s) nueva(s), ${saltadas} saltada(s) sin testigo; la tabla queda con ${t.vivas} liga(s) viva(s).`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: borra esas dos ligas, y solo si siguen apuntando a esas personas. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  if (!(await knex.schema.withSchema('identity').hasTable('user_kepler_logins'))) return;

  let borradas = 0;
  for (const l of LIGAS) {
    const r = await knex.raw(
      `DELETE FROM identity.user_kepler_logins k
        USING identity.users u
        WHERE k.user_id = u.id AND k.tenant_id = ? AND k.kepler_login = ? AND u.username = ?`,
      [TENANT, l.login, l.username]);
    borradas += r.rowCount || 0;
  }
  console.log(`[BFU.4.5.10] ${borradas} liga(s) borrada(s).`);
};
