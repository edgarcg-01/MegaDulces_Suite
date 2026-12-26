'use strict';
/**
 * `[CAH.1.0f]` — **Nadie escribe en caja de ahorro hasta que el módulo esté completo y ensayado.**
 *
 * Decisión de Edgar del 2026-12-24: «lo importante es tener todo completo antes de dar permisos» y
 * «retira las llaves de escritura». El módulo todavía no tiene préstamo, retiro ni cierre, y el ciclo
 * 2027 arranca en el Excel. Hasta que se ensaye con su papel, sólo `superadmin` puede escribir.
 *
 * Se retiran las cuatro llaves que escriben, de todos los puestos menos `superadmin`, y de toda
 * persona por override:
 *
 *  · `HR_CAJA_AHORRO_PADRON`            → inscribir, cambiar cuota, suspender, dar de baja.
 *  · `HR_CAJA_AHORRO_ASENTAR`           → registrar la semana.
 *  · `HR_CAJA_AHORRO_REVERTIR`          → pedir que se deshaga una semana.
 *  · `HR_CAJA_AHORRO_AUTORIZAR_REVERSA` → autorizar que se deshaga.
 *
 * ⛔ `HR_CAJA_AHORRO_VER` se queda donde está: sólo lee, y sirve para revisar el módulo antes del
 *    ensayo. Tampoco se toca `superadmin`: entra por el nombre del rol en el guard (ADR-054).
 *
 * ── Lo medido antes (prod, sólo lectura, clúster 7688376744939610156, 2026-12-24) ──────────
 *  · Puestos con alguna llave de escritura, además de superadmin: tesoreria (ASENTAR, REVERTIR),
 *    finanzas (AUTORIZAR_REVERSA), recursos_humanos (PADRON).
 *  · Overrides por persona: 1 de escritura (PADRON de la persona de Servicios al Personal, dado por
 *    20261223203014). Su VER se queda.
 *  · Personas vivas que alcanzan cada llave por las tres vías: ASENTAR 12, AUTORIZAR_REVERSA 15,
 *    PADRON 14, REVERTIR 12; de ellas, 10 son superadmin. VER 22.
 *  · Socios inscritos: 0. No hay semana registrada ni reversa pendiente que quede sin salida.
 *
 * ── El control, después de escribir ─────────────────────────────────────────────────────────
 *  Para cada llave de escritura, toda persona viva que la alcance por las TRES vías tiene que ser
 *  superadmin. Si queda una sola que no lo es, la migración falla y no se aplica a medias.
 *
 * ⚠️ Sólo hace UPDATE/DELETE: la compuerta del despliegue la clasifica NO_MEDIDO y FRENA hasta que se
 *    aplique. Se aplica en cuanto llega a `origin/main`. Quien tenga la sesión abierta conserva la
 *    llave en su JWT hasta que vuelva a entrar; el servidor no la cambia en caliente.
 *
 * Para devolver las llaves cuando el módulo esté completo, una migración nueva que las reparta
 * (como 20261211122006, 20261212092736, 20261214140936): este `down` las devuelve tal como estaban.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[CAH.1.0f]';
const ESCRIBEN = [
  'HR_CAJA_AHORRO_PADRON',
  'HR_CAJA_AHORRO_ASENTAR',
  'HR_CAJA_AHORRO_REVERTIR',
  'HR_CAJA_AHORRO_AUTORIZAR_REVERSA',
];
/** Lo que había antes, para que el `down` lo devuelva exacto. */
const ANTES_POR_PUESTO = [
  { role: 'tesoreria', claves: ['HR_CAJA_AHORRO_ASENTAR', 'HR_CAJA_AHORRO_REVERTIR'] },
  { role: 'finanzas', claves: ['HR_CAJA_AHORRO_AUTORIZAR_REVERSA'] },
  { role: 'recursos_humanos', claves: ['HR_CAJA_AHORRO_PADRON'] },
];
const ANTES_POR_PERSONA = [{ username: 'tania_solorio', clave: 'HR_CAJA_AHORRO_PADRON', granted_by: 'migracion_20261223203014' }];

/** Personas vivas, que no son superadmin, que alcanzan la clave por las TRES vías. */
async function noSuperadminQueAlcanzan(knex, tenant, clave) {
  const r = await knex.raw(
    `SELECT u.username
       FROM identity.users u
      WHERE u.tenant_id = ? AND u.deleted_at IS NULL AND u.activo
        AND COALESCE(
              (SELECT up.allow FROM identity.user_permissions up
                WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
              EXISTS (
                SELECT 1 FROM (
                  SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
                  UNION SELECT u.role_name) roles
                JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
                WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))
        AND NOT EXISTS (
              SELECT 1 FROM (
                SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
                UNION SELECT u.role_name) roles
              WHERE lower(roles.role_name) = 'superadmin')
      ORDER BY 1`,
    [tenant, clave, clave],
  );
  return r.rows.map((x) => x.username);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) {
    console.log(`  ${TAG} NO MEDIDO: no existe el tenant mega_dulces en esta base; no se retiró nada.`);
    return;
  }

  // 1. Puestos: se quita la llave del JSON de todo puesto que no sea superadmin.
  for (const clave of ESCRIBEN) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions - ?, updated_at = now()
        WHERE tenant_id = ? AND lower(role_name) <> 'superadmin' AND deleted_at IS NULL
          AND permissions -> ? IS NOT NULL
        RETURNING role_name`,
      [clave, tenant, clave],
    );
    if (r.rows.length) console.log(`  ${TAG} ${clave}: retirada de ${r.rows.map((x) => x.role_name).join(', ')}.`);
  }

  // 2. Personas: se borra el override que la da. Si alguien la tuviera NEGADA por persona, se queda:
  //    una negación no da nada.
  const borradas = await knex.raw(
    `DELETE FROM identity.user_permissions up
      USING identity.users u
      WHERE up.tenant_id = ? AND u.id = up.user_id AND up.permission_key = ANY(?::text[]) AND up.allow = true
      RETURNING u.username, up.permission_key`,
    [tenant, ESCRIBEN],
  );
  for (const b of borradas.rows) console.log(`  ${TAG} ${b.permission_key}: retirada por persona a '${b.username}'.`);

  // ⛔ El control: con las tres vías, sólo superadmin escribe.
  for (const clave of ESCRIBEN) {
    const quedan = await noSuperadminQueAlcanzan(knex, tenant, clave);
    if (quedan.length) {
      throw new Error(`${TAG} después de retirar, ${quedan.length} persona(s) que no son superadmin siguen alcanzando ${clave}: ${quedan.join(', ')}. No se aplica a medias.`);
    }
  }
  console.log(`  ${TAG} ✓ las cuatro llaves de escritura de caja de ahorro sólo las alcanza superadmin. VER no se tocó.`);
  console.log(`  ⚠️ ${TAG} quien tenga la sesión abierta conserva la llave hasta volver a entrar (JWT).`);
};

/** Devuelve exactamente lo que había antes. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  for (const { role, claves } of ANTES_POR_PUESTO) {
    for (const clave of claves) {
      await knex.raw(
        `UPDATE identity.role_permissions
            SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
          WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL`,
        [clave, tenant, role, clave],
      );
    }
  }
  for (const { username, clave, granted_by } of ANTES_POR_PERSONA) {
    await knex.raw(
      `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
       SELECT ?, u.id, ?, true, '[CAH.1.0e] devuelta por el down de [CAH.1.0f]', ?, now(), now()
         FROM identity.users u WHERE u.tenant_id = ? AND u.username = ? AND u.deleted_at IS NULL
       ON CONFLICT (tenant_id, user_id, permission_key) DO NOTHING`,
      [tenant, clave, granted_by, tenant, username],
    );
  }
};
