'use strict';
/**
 * `[CAH.1.2]` — Reparto de las dos llaves de caja de ahorro (ley 8: un módulo no está entregado
 * hasta que su permiso está repartido en prod).
 *
 * ## Por qué DOS llaves y no una
 * La razón está medida en este mismo repo: `[NE.2.6]` quedó desplegado en prod **sin poder
 * producir una fila** —las tres tablas en 0— porque UNA sola clave gateaba los cinco verbos y
 * esperaba a una pantalla que a su vez esperaba a que la API estuviera probada. Un círculo.
 * Acá se parten desde el principio:
 *
 *  · `HR_CAJA_AHORRO_VER` **sólo lee**. Deriva del ODS lo que se asentaría de una semana y no
 *    escribe nada. Es lo que permite recorrer la cifra hasta su documento (ley 12) y lo que una
 *    persona mira ANTES de que el libro escriba. Sin riesgo: se reparte completa.
 *  · `HR_CAJA_AHORRO_ASENTAR` **escribe en el libro**.
 *
 * ## A quién, y por qué a ésos
 * **D4, firmada por Edgar el 2026-12-11**: «RH da de alta, cambia la cuota y da de baja ·
 * Tesorería aplica la semana y paga · la autorización de lo que mueve dinero la firma Finanzas,
 * porque Tesorería y RH son una sola persona cada una y el libro exige dos personas distintas».
 *
 *  · `ASENTAR` → **tesoreria**, que es quien D4 dice que aplica la semana. Medido en prod el
 *    2026-12-11 por las tres vías (rol de la ficha ∪ `user_roles`, menos los `user_permissions`
 *    en NIEGA): `tesoreria` alcanza a **2 personas vivas** y ya tiene las tres claves del libro
 *    (`FINANCE_CAJA_VER/GESTIONAR/AUTORIZAR`).
 *  · `VER` → **tesoreria, recursos_humanos, contabilidad, direccion**: los cuatro papeles de la
 *    ficha del frente. Medido el mismo día: 2, 3, 6 y 4 personas.
 *  · `superadmin` entra por el NOMBRE del rol en el guard (ADR-054), pero se le pone igual para
 *    que medir «quién puede» no mienta.
 *
 * ⚠️ El asiento que `ASENTAR` produce es **derivado del recibo**: no se promedia, no se elige
 * entre dos importes, repetirlo no duplica (índice único de `cashbook.entries`) y una semana con
 * un solo conflicto **no entra en absoluto**. Por eso darla no es dar una palanca discrecional.
 *
 * ⛔ **Deuda con nombre, declarada y no tapada:** todavía NO existe el acto que revierte una
 * semana asentada (`[CAH.1.3]`). Hasta que exista, deshacer una semana exige un reverso a mano
 * en el libro. Esto NO bloquea el reparto —el asiento dice lo que el recibo dice— pero sí
 * bloquea llamar «entregado» al módulo (ley 13).
 *
 * ## Orden de aplicación ⚠️
 * Va **ANTES** de que se despliegue el código que exige las llaves, como manda el carril.
 *
 * ⚠️ Sólo hace UPDATE (no crea objetos de esquema): la compuerta del despliegue la clasifica
 *    NO_MEDIDO. Las personas afectadas tienen que **volver a entrar**: el JWT trae los permisos.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const VER = 'HR_CAJA_AHORRO_VER';
const ASENTAR = 'HR_CAJA_AHORRO_ASENTAR';

/** Cada llave con los roles que la reciben. El orden no importa; la lista sí. */
const REPARTO = [
  { clave: VER, roles: ['tesoreria', 'recursos_humanos', 'contabilidad', 'direccion', 'superadmin'] },
  { clave: ASENTAR, roles: ['tesoreria', 'superadmin'] },
];

/**
 * Cuántas personas VIVAS alcanzan una clave, por las TRES vías: el rol de la ficha, los roles
 * complementarios (`user_roles`) y el override de persona (`user_permissions`), que gana.
 *
 * ⛔ Contar por `users.role_name` solo NO es contar: no ve ni los complementarios ni los
 * overrides. Eso ya dejó una clave «sin repartir» en una lista durante meses estando repartida.
 */
async function alcanzan(knex, clave) {
  const r = await knex.raw(
    `SELECT count(*)::int AS personas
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
  return r.rows[0]?.personas ?? 0;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) throw new Error('[CAH.1.2] No se encontró el tenant mega_dulces.');

  for (const { clave, roles } of REPARTO) {
    const existentes = new Set(
      (await knex('identity.role_permissions')
        .where({ tenant_id: tenant })
        .whereNull('deleted_at')
        .whereIn('role_name', roles)
        .select('role_name')).map((r) => r.role_name),
    );
    const faltan = roles.filter((r) => !existentes.has(r));
    if (faltan.length) console.log(`  ⚠️ [CAH.1.2] ${clave}: roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);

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
    console.log(`  [CAH.1.2] ${clave}: puesta en ${puestas.length ? puestas.join(', ') : '(ninguno: ya la tenían o están en false explícito)'}`);

    // Un `false` puesto a mano desde /admin/roles se respeta, pero se REPORTA.
    const conFalse = await knex.raw(
      `SELECT role_name FROM identity.role_permissions
        WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'false'`,
      [tenant, roles, clave],
    );
    if (conFalse.rows.length) {
      console.log(`  ⚠️ [CAH.1.2] ${clave}: siguen en false explícito: ${conFalse.rows.map((r) => r.role_name).join(', ')}`);
    }
  }

  // ⛔ El control de la ley 8, acá: una llave que nadie alcanza deja al módulo desplegado y
  // mudo, que es exactamente lo que le pasó a `[NE.2.6]`.
  for (const { clave } of REPARTO) {
    const personas = await alcanzan(knex, clave);
    console.log(`  [CAH.1.2] ${clave}: la alcanzan ${personas} persona(s) viva(s) por las tres vías.`);
    if (!personas) throw new Error(`[CAH.1.2] NADIE alcanza ${clave}: el módulo quedaría desplegado y sin poder usarse. Revisá el reparto antes de seguir.`);
  }

  // ⛔⛔ Y el control que el de arriba NO puede dar: que las dos llaves no terminen siendo la
  // misma. Si `VER` y `ASENTAR` las alcanza exactamente la misma gente, partirlas no compró
  // nada — y la segregación que D4 pide (quien aplica no es quien ve) se perdió en el reparto.
  const puedenVer = await alcanzan(knex, VER);
  const puedenAsentar = await alcanzan(knex, ASENTAR);
  if (puedenAsentar >= puedenVer) {
    throw new Error(
      `[CAH.1.2] el reparto borró la diferencia entre las dos llaves: ${puedenAsentar} pueden ASENTAR y ${puedenVer} pueden VER. ` +
      'Partirlas sólo sirve si menos gente escribe que la que mira.',
    );
  }
  console.log(`  [CAH.1.2] ✓ segregación en pie: ${puedenVer} ven, ${puedenAsentar} asientan.`);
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
