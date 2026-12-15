'use strict';
/**
 * `[CAH.1.3]` — **Quien firma la reversa tiene que poder abrir la pantalla donde se firma.**
 *
 * ## El defecto, medido
 * `[CAH.1.3]` repartió `HR_CAJA_AHORRO_AUTORIZAR_REVERSA` al puesto **finanzas** (literal de D4) y
 * su control comprobó que hubiera alguien que firma y no pide. No comprobó que ese alguien pudiera
 * **ver**: el puesto `finanzas` no tiene `HR_CAJA_AHORRO_VER`, y la ruta `/rh/caja-de-ahorro` y
 * TODOS los endpoints de lectura del módulo la piden. Medido en prod el 2026-12-15, sólo lectura
 * (clúster `7688376744939610156`), por las tres vías: de las personas que pueden firmar sin poder
 * pedir, **sólo una** puede abrir la pantalla. Si esa persona falta, ninguna reversa se completa —
 * y todas las cuentas por separado daban verde.
 *
 * ## El arreglo — sale de D4, ya firmada
 * **D4 (Edgar, 2026-12-11)**: «la autorización de lo que mueve dinero la firma **Finanzas**». Firmar
 * sin ver no es firmar. `HR_CAJA_AHORRO_VER` → **finanzas**. No es una decisión nueva: es la parte
 * de D4 que el reparto anterior dejó a medias.
 *
 * ## El control, ahora general: nadie actúa a ciegas
 * Para cada llave que ESCRIBE en este módulo (`PADRON`, `ASENTAR`, `REVERTIR`, `AUTORIZAR_REVERSA`),
 * el conjunto de quien la alcanza tiene que estar **contenido** en el de `VER`. Y, como antes, tiene
 * que existir alguien que **firma, no pide y ve**: sin esa persona la reversa es imposible.
 * Las dos comprobaciones viven en `revisar()`, exportada, para poder correrla en sólo lectura contra
 * el estado de hoy y verla en ROJO antes de aplicar (prueba negativa).
 *
 * ## Orden ⚠️
 * Sólo hace UPDATE: la compuerta del despliegue la clasifica NO_MEDIDO y frena hasta que se aplique.
 * Las personas afectadas tienen que **volver a entrar**: el JWT trae los permisos.
 *
 * Idempotente. El `down` quita `VER` sólo del puesto `finanzas`, donde esté en `true`.
 *
 * @param { import("knex").Knex } knex
 */

const VER = 'HR_CAJA_AHORRO_VER';
const ESCRIBEN = ['HR_CAJA_AHORRO_PADRON', 'HR_CAJA_AHORRO_ASENTAR', 'HR_CAJA_AHORRO_REVERTIR', 'HR_CAJA_AHORRO_AUTORIZAR_REVERSA'];
const PEDIR = 'HR_CAJA_AHORRO_REVERTIR';
const FIRMAR = 'HR_CAJA_AHORRO_AUTORIZAR_REVERSA';
const ROL = 'finanzas';
const TAG = '[CAH.1.3]';

/** Las PERSONAS vivas que alcanzan una clave, por las TRES vías (rol de la ficha, roles extra y override, que gana). */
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

/**
 * Las dos comprobaciones. Devuelve la lista de fallas (vacía = verde); no escribe nada, así que
 * corre igual dentro de la migración que en una transacción de sólo lectura.
 */
async function revisar(knex) {
  const fallas = [];
  const ven = new Set((await quienes(knex, VER)).map((r) => r.id));
  for (const clave of ESCRIBEN) {
    const ciegos = (await quienes(knex, clave)).filter((r) => !ven.has(r.id));
    if (ciegos.length) fallas.push(`${ciegos.length} persona(s) con ${clave} y sin ${VER}: actuarían a ciegas`);
  }
  const piden = new Set((await quienes(knex, PEDIR)).map((r) => r.id));
  const firmanYVen = (await quienes(knex, FIRMAR)).filter((r) => ven.has(r.id) && !piden.has(r.id));
  if (!firmanYVen.length) fallas.push(`nadie puede firmar la reversa, verla y no pedirla: la reversa sería imposible`);
  return { fallas, firmanYVen: firmanYVen.length };
}

exports.revisar = revisar;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) throw new Error(`${TAG} No se encontró el tenant mega_dulces.`);

  const r = await knex.raw(
    `UPDATE identity.role_permissions
        SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
      WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL AND permissions -> ? IS NULL
      RETURNING role_name`,
    [VER, tenant, ROL, VER],
  );
  console.log(`  ${TAG} ${VER}: ${r.rows.length ? `puesta en ${ROL}` : `${ROL} ya la tenía (o está en false explícito)`}`);

  const conFalse = await knex.raw(
    `SELECT 1 FROM identity.role_permissions
      WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ? AND (permissions -> ?)::text = 'false'`,
    [tenant, ROL, VER],
  );
  if (conFalse.rows.length) console.log(`  ⚠️ ${TAG} ${VER} sigue en false explícito en ${ROL}: se respeta y el control dirá si eso deja a alguien ciego.`);

  const { fallas, firmanYVen } = await revisar(knex);
  if (fallas.length) throw new Error(`${TAG} ${fallas.join(' · ')}`);
  console.log(`  ${TAG} ✓ nadie escribe en la caja de ahorro sin poder verla; ${firmanYVen} persona(s) pueden firmar la reversa, verla y no pedirla.`);
  console.log(`  ⚠️ ${TAG} tienen que VOLVER A ENTRAR: el JWT trae los permisos.`);
};

exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND role_name = ? AND (permissions -> ?)::text = 'true'`,
    [VER, tenant, ROL, VER],
  );
};
