'use strict';
/**
 * `[CAH.1.3]` — Reparto de las dos llaves del **reverso** de una semana de caja de ahorro
 * (ley 8: un módulo no está entregado hasta que su permiso está repartido en prod).
 *
 * ## Por qué DOS llaves para un solo acto
 * No es una elección de diseño: **la base lo exige**. `cashbook.authorize_request` rechaza con
 * `cashbook_autoriza_quien_registra` que firme la misma persona que registró la solicitud. Si
 * hubiera una sola llave, quien la tuviera podría pedir pero jamás firmar lo suyo, y el acto
 * quedaría trabado para toda persona que trabajara sola.
 *
 *  · `HR_CAJA_AHORRO_REVERTIR` **pide** que se deshaga la semana. Deja una solicitud por asiento
 *    y **no mueve un peso**: las solicitudes vencen solas y se pueden rechazar.
 *  · `HR_CAJA_AHORRO_AUTORIZAR_REVERSA` **firma**, y ahí sí se escribe el asiento contrario.
 *
 * ## A quién, y por qué a ésos — sale de D4, ya firmada
 * **D4, firmada por Edgar el 2026-12-11**, dice textual: «Tesorería aplica la semana y paga ·
 * **la autorización de lo que mueve dinero la firma Finanzas**, porque Tesorería y RH son una
 * sola persona cada una y el libro exige dos personas distintas». Una reversa mueve dinero.
 *
 *  · `REVERTIR` → **tesoreria**, que es quien aplicó la semana y por lo tanto quien se entera de
 *    que entró mal.
 *  · `AUTORIZAR_REVERSA` → **finanzas**, literal de D4.
 *
 * Medido en prod el 2026-12-12 por las tres vías (clúster `7688376744939610156`): `tesoreria`
 * alcanza a **2 personas vivas** y `finanzas` a **5**, de las cuales **3 no están en tesorería**.
 * Ese 3 es lo que hace posible el acto: dos personas de `finanzas` también son de `tesoreria`,
 * así que si una de ellas pide, sólo pueden firmar las otras tres. La pantalla ya lo contempla
 * —a quien pidió no se le muestra el botón de firmar— pero el guardia real es la base.
 *
 * ⛔ **El control que ninguna cuenta sola puede dar**, y que esta migración corre al final: que
 * exista **al menos una persona que pueda firmar y no pueda pedir**. Dos llaves repartidas a la
 * misma gente dejarían el acto imposible y las cuentas en verde: 2 pueden pedir, 2 pueden firmar,
 * y ninguna reversa se podría completar nunca.
 *
 * ## Orden de aplicación ⚠️
 * Va **ANTES** de que se despliegue el código que exige las llaves, como manda el carril.
 *
 * ⚠️ Sólo hace UPDATE (no crea objetos de esquema): la compuerta del despliegue la clasifica
 *    NO_MEDIDO y frena hasta que se aplique. Las personas afectadas tienen que **volver a
 *    entrar**: el JWT trae los permisos.
 *
 * Idempotente. El `down` quita las dos llaves donde estén en `true`.
 *
 * @param { import("knex").Knex } knex
 */

const PEDIR = 'HR_CAJA_AHORRO_REVERTIR';
const FIRMAR = 'HR_CAJA_AHORRO_AUTORIZAR_REVERSA';

/** Cada llave con los roles que la reciben. El orden no importa; la lista sí. */
const REPARTO = [
  { clave: PEDIR, roles: ['tesoreria', 'superadmin'] },
  { clave: FIRMAR, roles: ['finanzas', 'superadmin'] },
];

/**
 * Las PERSONAS vivas que alcanzan una clave, por las TRES vías: el rol de la ficha, los roles
 * complementarios (`user_roles`) y el override de persona (`user_permissions`), que gana.
 *
 * ⛔ Devuelve los ids, no un conteo: para esta migración la cuenta no alcanza — hay que saber
 * **quiénes** son, porque el acto exige dos personas distintas y no dos números distintos.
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
  if (!tenant) throw new Error('[CAH.1.3] No se encontró el tenant mega_dulces.');

  for (const { clave, roles } of REPARTO) {
    const existentes = new Set(
      (await knex('identity.role_permissions')
        .where({ tenant_id: tenant })
        .whereNull('deleted_at')
        .whereIn('role_name', roles)
        .select('role_name')).map((r) => r.role_name),
    );
    const faltan = roles.filter((r) => !existentes.has(r));
    if (faltan.length) console.log(`  ⚠️ [CAH.1.3] ${clave}: roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);

    const puestas = [];
    for (const rol of roles.filter((r) => existentes.has(r))) {
      const r = await knex.raw(
        `UPDATE identity.role_permissions
            SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
          WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
          RETURNING role_name`,
        [clave, tenant, rol, clave],
      );
      if (r.rows.length) puestas.push(rol);
    }
    console.log(`  [CAH.1.3] ${clave}: puesta en ${puestas.length ? puestas.join(', ') : '(ninguno: ya la tenían o están en false explícito)'}`);

    // Un `false` puesto a mano desde /admin/roles se respeta, pero se REPORTA.
    const conFalse = await knex.raw(
      `SELECT role_name FROM identity.role_permissions
        WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
      [tenant, roles, clave],
    );
    if (conFalse.rows.length) {
      console.log(`  ⚠️ [CAH.1.3] ${clave}: siguen en false explícito: ${conFalse.rows.map((r) => r.role_name).join(', ')}`);
    }
  }

  const pueden = { pedir: await quienes(knex, PEDIR), firmar: await quienes(knex, FIRMAR) };
  console.log(`  [CAH.1.3] ${PEDIR}: la alcanzan ${pueden.pedir.length} persona(s) viva(s).`);
  console.log(`  [CAH.1.3] ${FIRMAR}: la alcanzan ${pueden.firmar.length} persona(s) viva(s).`);

  // ⛔ Ley 8: una llave que nadie alcanza deja el módulo desplegado y mudo.
  for (const [acto, gente] of Object.entries(pueden)) {
    if (!gente.length) {
      throw new Error(`[CAH.1.3] NADIE puede ${acto}: la reversa quedaría desplegada y sin poder usarse. Revisá el reparto.`);
    }
  }

  // ⛔⛔ Y el control que los dos de arriba NO pueden dar: que exista alguien que pueda FIRMAR y
  // no pueda PEDIR. Si las dos llaves cayeran en la misma gente, cada cuenta daría verde por
  // separado y ninguna reversa se podría completar jamás, porque la base rechaza que firme quien
  // registró. Ésta es la única cuenta que distingue «repartido» de «repartido y utilizable».
  const idsPiden = new Set(pueden.pedir.map((r) => r.id));
  const firmanSinPedir = pueden.firmar.filter((r) => !idsPiden.has(r.id));
  if (!firmanSinPedir.length) {
    throw new Error(
      `[CAH.1.3] las dos llaves cayeron en la MISMA gente: ${pueden.pedir.length} pueden pedir y ` +
      `${pueden.firmar.length} firmar, pero ninguna de las que firma es distinta de las que piden. ` +
      'La base rechaza que firme quien pidió, así que ninguna reversa se podría completar.',
    );
  }
  console.log(
    `  [CAH.1.3] ✓ el acto es posible: ${firmanSinPedir.length} persona(s) pueden firmar lo que pide tesorería ` +
    `(${firmanSinPedir.map((r) => r.username).join(', ')}).`,
  );
};

/** Quita las claves sólo donde están en `true`: un `false` puesto a mano se respeta igual que en el `up`. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  for (const { clave } of REPARTO) {
    await knex.raw(
      `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
        WHERE tenant_id = ? AND (permissions -> ?)::text = 'true'`,
      [clave, tenant, clave],
    );
  }
};
