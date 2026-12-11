'use strict';
/**
 * `[ALC.7.19]` — Reparto de `COMMERCIAL_ALTA_CLIENTES_KEPLER` a **Gerencia de Zona**, **Dirección** y
 * **Crédito y Cobranza** (ley 8: un módulo no está entregado hasta que su permiso está repartido en prod).
 *
 * ## Quién lo decidió
 * Edgar, el 2026-12-10, con estas palabras: *«jefes de zona, direccion y credito y cobranza»*. El puesto
 * «Gerencia de Zona» es `supervisor_ventas` según `docs/MATRIZ_ACCESOS.md`; **ese mismo `role_name` cubre
 * también «Supervisor de Ventas Ruta Directa»**, así que la llave alcanza a los dos puestos — el modelo de
 * permisos no los separa. Son 5 personas activas en 3 zonas.
 *
 * ## ⛔ Lo que esta migración NO arregla
 * Se escribió primero con la idea de que la llave era **el** obstáculo del canario de la 08 (`[ALC.7.18]`).
 * **Medido el 2026-12-10, eso es falso.** Quien crea 52 de las 59 solicitudes de la 08 **ya alcanza la
 * llave**: tiene tres roles (`direccion`, `supervisor_ventas` y **`superadmin`**) y es el tercero el que se
 * la da. En la 08 hay **12 personas que pueden capturar y 2 que pueden escribir**, y
 * `commercial.customer_kepler_attempts` tiene **0 filas**: el botón no falló nunca — **nunca se apretó**.
 * El obstáculo del canario es de uso, no de permiso.
 *
 * Lo que sí arregla, y por eso vale igual: hoy la 08 sólo puede escribir porque alguien **carga
 * `superadmin`**. Un `direccion` o una Gerencia de Zona sin ese tercer rol **no puede cerrar el acto**, y
 * medir «quién puede» mirando a un superusuario es justo lo que la ley 8 prohíbe.
 *
 * ## ⚠️ En qué se aparta del patrón de la casa (`[CB.112]`)
 * Aquella migración **respeta un `false` explícito** porque podía venir de `/admin/roles`. Acá se
 * **sobreescribe a propósito**: `direccion` y `supervisor_ventas` traen la llave en `false`, y ese `false`
 * no es una decisión rastreable de nadie —`direccion` lo trae de una migración (`updated_by` nulo,
 * 2026-12-08) y `supervisor_ventas` carga **159 llaves en `false` de 199**, o sea la forma por defecto—.
 * La decisión de Edgar es del 2026-12-10, posterior a las dos. Se reporta cada `false` que se pisa.
 *
 * ## Orden de aplicación
 * No depende de código nuevo: el endpoint que exige la llave está en prod desde `[ALC.2.8]`. Se puede
 * aplicar en cualquier momento.
 *
 * ⚠️ Sólo hace UPDATE (no crea objetos de esquema): la compuerta del despliegue la clasifica NO_MEDIDO.
 *    Las personas afectadas tienen que **volver a entrar**: el JWT trae los permisos.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'COMMERCIAL_ALTA_CLIENTES_KEPLER';
const REPARTO = ['supervisor_ventas', 'direccion', 'credito_cobranza', 'superadmin'];

/** Las tres vías por las que una persona alcanza una llave (excepción personal > roles extra > su puesto). */
const ALCANCE_SQL = `
  SELECT count(*)::int AS personas
    FROM identity.users u
   WHERE u.deleted_at IS NULL AND u.activo AND COALESCE(
     (SELECT up.allow FROM identity.user_permissions up
       WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
     EXISTS (
       SELECT 1 FROM (
         SELECT ur.role_name FROM identity.user_roles ur WHERE ur.tenant_id = u.tenant_id AND ur.user_id = u.id
         UNION SELECT u.role_name) roles
       JOIN identity.role_permissions rp ON rp.tenant_id = u.tenant_id AND lower(rp.role_name) = lower(roles.role_name)
       WHERE rp.permissions ->> ? = 'true' AND rp.deleted_at IS NULL))`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) throw new Error('No se encontró el tenant mega_dulces.');

  const antes = (await knex.raw(ALCANCE_SQL, [CLAVE, CLAVE])).rows[0]?.personas ?? 0;
  console.log(`  [ALC.7.19] antes: la alcanzan ${antes} persona(s) activa(s) por las tres vías.`);

  const existentes = new Set(
    (
      await knex('identity.role_permissions')
        .where({ tenant_id: tenant })
        .whereNull('deleted_at')
        .whereIn('role_name', REPARTO)
        .select('role_name')
    ).map((r) => r.role_name),
  );
  const faltan = REPARTO.filter((r) => !existentes.has(r));
  if (faltan.length) console.log(`  ⚠️ [ALC.7.19] roles que no existen en esta base (se saltan): ${faltan.join(', ')}`);

  for (const rol of REPARTO.filter((r) => existentes.has(r))) {
    // Se declara el valor PREVIO antes de pisarlo, para que el registro diga qué se cambió y no sólo que se corrió.
    const previo = (
      await knex.raw(
        `SELECT permissions -> ? AS v FROM identity.role_permissions
          WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL`,
        [CLAVE, tenant, rol],
      )
    ).rows[0]?.v;
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL
          AND (permissions -> ? IS NULL OR (permissions -> ?)::text <> 'true')
        RETURNING role_name`,
      [CLAVE, tenant, rol, CLAVE, CLAVE],
    );
    const antesTxt = previo === null || previo === undefined ? 'no la traía' : `estaba en ${JSON.stringify(previo)}`;
    console.log(`  [ALC.7.19] ${rol}: ${antesTxt} → ${r.rows.length ? 'true' : 'ya estaba en true (sin cambio)'}`);
  }

  const despues = (await knex.raw(ALCANCE_SQL, [CLAVE, CLAVE])).rows[0]?.personas ?? 0;
  console.log(`  [ALC.7.19] después: la alcanzan ${despues} persona(s) activa(s).`);

  // ⛔ El control de la ley 8. Dos condiciones, y la segunda es la que importa: que el reparto haya MOVIDO algo.
  // Un reparto que no mueve el número no se distingue de no haber corrido, y así es como una compuerta da verde
  // sin poder dar rojo.
  if (!despues) {
    throw new Error('[ALC.7.19] NADIE alcanza la llave: ninguna alta podría escribirse en Kepler. Revisá el reparto.');
  }
  if (despues <= antes) {
    console.log(
      `  ⚠️ [ALC.7.19] el alcance NO creció (${antes} → ${despues}). Si es una segunda corrida, es lo esperado;` +
        ` si es la primera, el reparto no tocó a nadie nuevo y hay que mirar por qué.`,
    );
  }

  // Lo que esta llave NO resuelve, dicho con su cifra para que nadie lo lea como «el canario está listo».
  const intentos = (await knex.raw(`SELECT count(*)::int AS n FROM commercial.customer_kepler_attempts`)).rows[0]?.n ?? 0;
  console.log(
    `  [ALC.7.19] ⚠️ intentos de escritura a Kepler registrados hasta hoy: ${intentos}.` +
      ` El canario de [ALC.7.18] lo destraba el USO, no esta llave.`,
  );
};

/** Quita la clave sólo donde esta migración la pudo haber puesto en `true`; no restaura el `false` previo. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'true'`,
    [CLAVE, tenant, REPARTO, CLAVE],
  );
};
