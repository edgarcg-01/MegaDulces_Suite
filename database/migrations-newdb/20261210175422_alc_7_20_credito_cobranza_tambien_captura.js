'use strict';
/**
 * `[ALC.7.20]` — `COMMERCIAL_ALTA_CLIENTES` para **Crédito y Cobranza** (ley 8, y el ciclo completo:
 * «un CRUD siquiera es básico», Edgar 2026-12-10).
 *
 * ## Por qué
 * Medido el 2026-12-10, `credito_cobranza` tenía `_VER` y `_KEPLER` en `true` y `COMMERCIAL_ALTA_CLIENTES`
 * en `false`: **podían empujar a Kepler una solicitud que no podían crear**, y D20 les deja justo el
 * dictamen de RFC y nombre. Edgar: *«dales también la de capturar a crédito y cobranza»*.
 *
 * ## ⚠️ Lo que esta llave abre NO es sólo «capturar»
 * El controlador la exige en **ocho** endpoints, y conviene que esté escrito antes de repartirla:
 *
 * | endpoint | qué hace |
 * |---|---|
 * | `POST /` | **crea la solicitud** |
 * | `POST /validate` | la revisa sin guardarla |
 * | `POST /constancia`, `POST /documentos` | leen el PDF del SAT y los archivos del cliente, y prellenan |
 * | `GET /postal-code/:cp` | estado del catálogo del SAT y cómo escribe Kepler el renglón 2 |
 * | `POST /:id/link` | **liga** la solicitud con la clave que dio Kepler |
 * | `POST /:id/cancel` | **cancela** una solicitud, con motivo |
 * | `PUT /duplicados` | **decide** sobre un grupo de duplicados y con qué clave se queda |
 *
 * O sea que también da **ligar, cancelar y dictaminar duplicados**. No hay una llave más fina: el
 * controlador lo dice desde `[ALC.2]` —*«`COMMERCIAL_ALTA_CLIENTES` captura, ve y liga»*— y partirla sería
 * otro trabajo. Si Edgar quiere que Crédito y Cobranza cree pero no cancele, eso **no se resuelve acá**.
 *
 * También enciende el botón de alta en la pantalla: `puedeAlta` sale de esta misma llave.
 *
 * ## ⚠️ En qué se aparta del patrón de `[CB.112]`
 * Igual que `[ALC.7.19]`: **pisa el `false` explícito**. En `credito_cobranza` ese `false` convive con
 * `_VER` y `_KEPLER` en `true`, o sea que es la forma con la que nació el reparto de `[ALC.0.6]`, no un
 * «no» de alguien en `/admin/roles`. La decisión de Edgar es del 2026-12-10. Se declara el valor que pisa.
 *
 * ⚠️ Sólo hace UPDATE (no crea objetos de esquema): la compuerta del despliegue la clasifica NO_MEDIDO.
 *    Las personas afectadas tienen que **volver a entrar**: el JWT trae los permisos.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const CLAVE = 'COMMERCIAL_ALTA_CLIENTES';
const REPARTO = ['credito_cobranza'];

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
  console.log(`  [ALC.7.20] antes: la alcanzan ${antes} persona(s) activa(s) por las tres vías.`);

  for (const rol of REPARTO) {
    const fila = (
      await knex.raw(
        `SELECT permissions -> ? AS v FROM identity.role_permissions
          WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL`,
        [CLAVE, tenant, rol],
      )
    ).rows[0];
    if (!fila) {
      console.log(`  ⚠️ [ALC.7.20] el rol ${rol} no existe en esta base: se salta.`);
      continue;
    }
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND role_name = ? AND deleted_at IS NULL
          AND (permissions -> ? IS NULL OR (permissions -> ?)::text <> 'true')
        RETURNING role_name`,
      [CLAVE, tenant, rol, CLAVE, CLAVE],
    );
    const previo = fila.v === null || fila.v === undefined ? 'no la traía' : `estaba en ${JSON.stringify(fila.v)}`;
    console.log(`  [ALC.7.20] ${rol}: ${previo} → ${r.rows.length ? 'true' : 'ya estaba en true (sin cambio)'}`);
  }

  const despues = (await knex.raw(ALCANCE_SQL, [CLAVE, CLAVE])).rows[0]?.personas ?? 0;
  console.log(`  [ALC.7.20] después: la alcanzan ${despues} persona(s) activa(s).`);
  if (!despues) throw new Error('[ALC.7.20] NADIE alcanza la llave de capturar: nadie podría crear una solicitud.');
  if (despues <= antes) {
    console.log(
      `  ⚠️ [ALC.7.20] el alcance NO creció (${antes} → ${despues}). En una segunda corrida es lo esperado;` +
        ` en la primera, el reparto no tocó a nadie nuevo y hay que mirar por qué.`,
    );
  }

  // El control del ciclo completo: con las dos llaves, Crédito y Cobranza puede crear Y empujar a Kepler.
  const ciclo = await knex.raw(
    `SELECT (permissions ->> 'COMMERCIAL_ALTA_CLIENTES')::boolean AS captura,
            (permissions ->> 'COMMERCIAL_ALTA_CLIENTES_KEPLER')::boolean AS escribe
       FROM identity.role_permissions
      WHERE tenant_id = ? AND role_name = 'credito_cobranza' AND deleted_at IS NULL`,
    [tenant],
  );
  const c = ciclo.rows[0];
  console.log(
    `  [ALC.7.20] credito_cobranza → capturar: ${c?.captura} · escribir en Kepler: ${c?.escribe}` +
      `${c?.captura && c?.escribe ? ' (ciclo completo)' : ' ⚠️ INCOMPLETO'}`,
  );
};

/** Quita la clave sólo donde está en `true`; no restaura el `false` previo. */
exports.down = async function down(knex) {
  const tenant = (await knex.raw(`SELECT id FROM identity.tenants WHERE slug = 'mega_dulces'`)).rows[0]?.id;
  if (!tenant) return;
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE tenant_id = ? AND role_name = ANY(?::text[]) AND (permissions -> ?)::text = 'true'`,
    [CLAVE, tenant, REPARTO, CLAVE],
  );
};
