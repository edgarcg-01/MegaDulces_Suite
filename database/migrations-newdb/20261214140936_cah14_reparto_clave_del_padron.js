'use strict';
/**
 * `[CAH.1.0a-d]` — Reparto de la llave del **padrón** de la caja de ahorro
 * (ley 8: un módulo no está entregado hasta que su permiso está repartido en prod).
 *
 * ## Qué abre esta llave, y qué NO
 * `HR_CAJA_AHORRO_PADRON` administra **quiénes son socios**: inscribir, dictar y cambiar la cuota,
 * suspender por incapacidad y dar de baja. ⛔ **Ninguno de los cuatro actos mueve un peso**: asentar
 * la semana sigue siendo `ASENTAR`, y la entrega del ahorro es `[CAH.1.1c]`, que todavía no existe.
 *
 * Los cuatro comparten una sola llave a propósito: son la misma decisión —la membresía—, y partirla
 * en cuatro dejaría a una persona sin poder corregir lo que ella misma dio de alta. Eso **no** es el
 * caso del reverso (`[CAH.1.3]`), donde las dos llaves están partidas porque la base exige dos
 * personas distintas; acá la base no exige nada parecido y partir sería inventar fricción.
 *
 * ## A quién, y por qué — sale de D4, ya firmada
 * **D4, firmada por Edgar el 2026-12-11**, dice textual: «**RH da de alta, cambia la cuota y da de
 * baja** · Tesorería aplica la semana y paga · la autorización de lo que mueve dinero la firma
 * Finanzas». Los cuatro actos de esta llave son exactamente los tres que D4 le da a RH. No hay
 * decisión nueva que tomar acá.
 *
 *  · `HR_CAJA_AHORRO_PADRON` → **recursos_humanos** y **superadmin**.
 *
 * ## El control que distingue «repartido» de «repartido y utilizable»
 * Dos cuentas, y la segunda es la que no se puede dar sola:
 *
 *  1. **Alguien tiene que alcanzarla.** Una llave que nadie alcanza deja el módulo desplegado y mudo.
 *  2. ⭐⭐ **Quien administra el padrón tiene que poder VERLO.** `PADRON` sin `VER` es escribir a
 *     ciegas: la persona podría inscribir y cambiar cuotas sin poder abrir la lista para
 *     comprobar qué hizo. Se exige que el conjunto de `PADRON` esté **contenido** en el de `VER`.
 *     Las dos cuentas por separado pueden dar verde con esa falla viva.
 *
 * Medido en prod el 2026-12-14, sólo lectura (clúster `7688376744939610156`), por las TRES vías
 * (rol de la ficha, roles complementarios y override de persona): `HR_CAJA_AHORRO_VER` la alcanzan
 * **19 personas** y `HR_CAJA_AHORRO_ASENTAR` **12**. El rol `recursos_humanos` existe y es el único
 * de RH en esta base.
 *
 * ## Orden de aplicación ⚠️
 * Va **ANTES** de que se despliegue el código que exige la llave, como manda el carril.
 * Sólo hace UPDATE (no crea objetos de esquema): la compuerta del despliegue la clasifica
 * NO_MEDIDO y frena hasta que se aplique. Las personas afectadas tienen que **volver a entrar**:
 * el JWT trae los permisos.
 *
 * Idempotente. El `down` quita la llave donde esté en `true`.
 *
 * @param { import("knex").Knex } knex
 */

const PADRON = 'HR_CAJA_AHORRO_PADRON';
const VER = 'HR_CAJA_AHORRO_VER';
const ROLES = ['recursos_humanos', 'superadmin'];
const TAG = '[CAH.1.0a-d]';

/**
 * Las PERSONAS vivas que alcanzan una clave, por las TRES vías: el rol de la ficha, los roles
 * complementarios (`user_roles`) y el override de persona (`user_permissions`), que gana.
 *
 * ⛔ Devuelve los ids, no un conteo: la segunda cuenta necesita saber **quiénes**, porque pregunta
 * si un conjunto está contenido en el otro, y eso dos números no lo pueden contestar.
 */
async function quienes(knex, clave) {
  const r = await knex.raw(
    `SELECT u.id, u.username
       FROM identity.users u
      WHERE u.activo AND u.deleted_at IS NULL AND COALESCE(
        (SELECT up.allow FROM identity.user_permissions up
          WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
        EXISTS (
          SELECT 1 FROM (
            SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
            UNION SELECT u.role_name) roles
          JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
          WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))`,
    [clave, clave],
  );
  return r.rows;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) throw new Error(`${TAG} No se encontró el tenant mega_dulces.`);

  const existentes = new Set(
    (await knex('identity.role_permissions')
      .where({ tenant_id: tenant })
      .whereNull('deleted_at')
      .whereIn('role_name', ROLES)
      .select('role_name')).map((r) => r.role_name),
  );
  const faltan = ROLES.filter((r) => !existentes.has(r));
  if (faltan.length) console.log(`  ⚠️ ${TAG} roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);

  const puestas = [];
  for (const rol of ROLES.filter((r) => existentes.has(r))) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
        RETURNING role_name`,
      [PADRON, tenant, rol, PADRON],
    );
    if (r.rows.length) puestas.push(rol);
  }
  console.log(`  ${TAG} ${PADRON}: puesta en ${puestas.length ? puestas.join(', ') : '(ninguno: ya la tenían o están en false explícito)'}`);

  // Un `false` puesto a mano desde /admin/roles se respeta, pero se REPORTA.
  const conFalse = await knex.raw(
    `SELECT role_name FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
    [tenant, ROLES, PADRON],
  );
  if (conFalse.rows.length) {
    console.log(`  ⚠️ ${TAG} ${PADRON}: siguen en false explícito: ${conFalse.rows.map((r) => r.role_name).join(', ')}`);
  }

  const administran = await quienes(knex, PADRON);
  const ven = await quienes(knex, VER);
  console.log(`  ${TAG} ${PADRON}: la alcanzan ${administran.length} persona(s) viva(s).`);
  console.log(`  ${TAG} ${VER}: la alcanzan ${ven.length} persona(s) viva(s).`);

  // ⛔ Cuenta 1 — ley 8: una llave que nadie alcanza deja el módulo desplegado y mudo.
  if (!administran.length) {
    throw new Error(`${TAG} NADIE puede administrar el padrón: quedaría desplegado y sin poder usarse. Revisá el reparto.`);
  }

  // ⛔⛔ Cuenta 2 — la que las dos cuentas por separado NO pueden dar: quien administra el padrón
  //     tiene que poder VERLO. `PADRON` sin `VER` es escribir a ciegas.
  const idsVen = new Set(ven.map((r) => r.id));
  const aCiegas = administran.filter((r) => !idsVen.has(r.id));
  if (aCiegas.length) {
    throw new Error(
      `${TAG} ${aCiegas.length} persona(s) pueden administrar el padrón y NO pueden verlo ` +
      `(${aCiegas.map((r) => r.username).join(', ')}). Escribirían a ciegas: no podrían abrir la lista ` +
      `para comprobar lo que hicieron. Dales ${VER} antes de aplicar esto.`,
    );
  }
  console.log(`  ${TAG} ✓ las ${administran.length} persona(s) que administran el padrón también lo ven (${administran.map((r) => r.username).join(', ')}).`);
  console.log(`  ⚠️ ${TAG} tienen que VOLVER A ENTRAR: el JWT trae los permisos.`);
};

/** Quita la clave sólo donde está en `true`: un `false` puesto a mano se respeta igual que en el `up`. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND (permissions -> ?)::text = 'true'`,
    [PADRON, tenant, PADRON],
  );
};
