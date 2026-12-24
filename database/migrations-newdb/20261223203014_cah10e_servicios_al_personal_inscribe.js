'use strict';
/**
 * `[CAH.1.0e]` — **Servicios al Personal inscribe a los socios de caja de ahorro.**
 *
 * Decisión de Edgar del 2026-12-23: «se parte de la lista de nómina para poder inscribirse, y
 * Servicios al Personal es quien recaba las inscripciones», y nombró a la persona: `tania_solorio`.
 * Se le dan por persona (`identity.user_permissions`) las dos llaves del padrón:
 *
 *  · `HR_CAJA_AHORRO_VER`    → ver la caja de ahorro y sus socios.
 *  · `HR_CAJA_AHORRO_PADRON` → inscribir, cambiar la cuota, suspender y dar de baja.
 *
 * ⛔ **Por persona, no por puesto.** Su puesto es `administrativo` (con `reclutamiento_asistencia`
 * como rol complementario); dárselo al puesto se lo daría a todo el personal administrativo.
 * ⛔ Ninguna de las dos mueve un peso: registrar la semana es `ASENTAR`, que no se le da.
 *
 * ── Lo medido antes (prod, sólo lectura, clúster 7688376744939610156, 2026-12-23) ──────────
 *  · La persona existe y está activa; entró a la Suite el mismo 23-dic.
 *  · No alcanzaba NINGUNA llave `HR_CAJA_AHORRO_*` por las tres vías (no veía ni la pantalla).
 *  · Padrón: 0 socios inscritos; 95 personas con descuento de ahorro en las últimas 4 semanas.
 *
 * ── Los controles, después de escribir ──────────────────────────────────────────────────────
 *  1. Que la persona alcance las dos llaves por las TRES vías (un `false` en otra vía no puede
 *     ganarle: el override de persona gana sobre todo, y es el que se escribe aquí).
 *  2. Que quien administra el padrón lo pueda VER: `PADRON` sin `VER` es escribir a ciegas
 *     (mismo control que `[CAH.1.0a-d]`, 20261214140936).
 *
 * ⚠️ Sólo hace INSERT: la compuerta del despliegue la clasifica NO_MEDIDO y FRENA hasta que se
 *    aplique. Se aplica en cuanto llega a `origin/main`. La persona tiene que **volver a entrar**:
 *    el JWT trae los permisos.
 *
 * Idempotente: si la fila ya existe en `true`, no cambia nada.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[CAH.1.0e]';
const PERSONA = 'tania_solorio';
const CLAVES = ['HR_CAJA_AHORRO_VER', 'HR_CAJA_AHORRO_PADRON'];
const QUIEN = 'migracion_20261223203014';
const NOTA = '[CAH.1.0e] Servicios al Personal recaba las inscripciones de caja de ahorro (Edgar, 2026-12-23).';

/** ¿La persona alcanza la clave por las TRES vías? (override de persona, rol base y roles complementarios) */
async function alcanza(knex, userId, clave) {
  const r = await knex.raw(
    `SELECT COALESCE(
        (SELECT up.allow FROM identity.user_permissions up
          WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
        EXISTS (
          SELECT 1 FROM (
            SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            UNION SELECT u.role_name) roles
          JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL)) AS si
       FROM identity.users u WHERE u.id = ?`,
    [clave, clave, userId],
  );
  return r.rows[0]?.si === true;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) {
    // Una base sin el tenant (la del CI, armada desde cero) no tiene a quién darle nada.
    console.log(`  ${TAG} NO MEDIDO: no existe el tenant mega_dulces en esta base; no se repartió nada.`);
    return;
  }
  const u = (await knex.raw(
    `SELECT id, activo FROM identity.users WHERE tenant_id = ? AND username = ? AND deleted_at IS NULL`,
    [tenant, PERSONA],
  )).rows[0];
  if (!u) {
    console.log(`  ${TAG} NO MEDIDO: no existe '${PERSONA}' en esta base; no se repartió nada.`);
    return;
  }
  if (!u.activo) throw new Error(`${TAG} '${PERSONA}' existe pero está INACTIVA: darle la llave no le sirve a nadie. Revisa con Edgar.`);

  for (const clave of CLAVES) {
    const antes = (await knex.raw(
      `SELECT allow FROM identity.user_permissions WHERE tenant_id = ? AND user_id = ? AND permission_key = ?`,
      [tenant, u.id, clave],
    )).rows[0];
    if (antes && antes.allow === false) {
      console.log(`  ⚠️ ${TAG} ${clave}: estaba NEGADA por persona; se cambia a permitida por la decisión del 2026-12-23.`);
    }
    await knex.raw(
      `INSERT INTO identity.user_permissions (tenant_id, user_id, permission_key, allow, nota, granted_by_username, created_at, updated_at)
            VALUES (?, ?, ?, true, ?, ?, now(), now())
       ON CONFLICT (tenant_id, user_id, permission_key)
       DO UPDATE SET allow = true, nota = EXCLUDED.nota, granted_by_username = EXCLUDED.granted_by_username, updated_at = now()
        WHERE identity.user_permissions.allow IS DISTINCT FROM true`,
      [tenant, u.id, clave, NOTA, QUIEN],
    );
  }

  // ⛔ Los controles: alcanzarlas de verdad, y ver lo que administra.
  for (const clave of CLAVES) {
    if (!(await alcanza(knex, u.id, clave))) {
      throw new Error(`${TAG} después de escribir, '${PERSONA}' sigue SIN alcanzar ${clave}. No se aplica a medias.`);
    }
  }
  console.log(`  ${TAG} ✓ '${PERSONA}' alcanza ${CLAVES.join(' y ')} por las tres vías (administra el padrón y lo ve).`);
  console.log(`  ⚠️ ${TAG} tiene que VOLVER A ENTRAR: el JWT trae los permisos.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: sólo las filas que escribió esta migración. */
exports.down = async function down(knex) {
  await knex.raw(
    `DELETE FROM identity.user_permissions
      WHERE granted_by_username = ? AND permission_key = ANY(?::text[])`,
    [QUIEN, CLAVES],
  );
};
