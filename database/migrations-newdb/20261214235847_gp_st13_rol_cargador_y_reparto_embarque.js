'use strict';
/**
 * `[GP.ST.13]` `[GP.15.4]` — El papel de quien CARGA la unidad, y la clave de embarque repartida.
 *
 * Anexo Telemarketing §GP.ST.13: «quien carga no tiene rol en la Suite, y el puesto de checador no tiene personas».
 * La pantalla /almacen/embarque (GP.15) pide `ALMACEN_EMBARQUE_GESTIONAR` en todo (incluida su lista de sucursales)
 * y recorta por el alcance `warehouse` del área `almacen` (fail-closed). Hoy sólo la reciben `almacenista` y
 * `coordinador_embarques` (mig 20261214155909): quien sólo carga tendría que recibir el perfil completo del
 * almacenista (cuenta inventario, surte, checa) para subir bultos.
 *
 * ── Lo medido antes (sólo lectura) ──────────────────────────────────────────────────────────
 *  · `docs/MATRIZ_ACCESOS.md` (generada de prod el 2026-12-12): ningún puesto ni rol de «cargador»; Embarques →
 *    `coordinador_embarques` (1 persona); el rol `checador` sin ninguna persona.
 *  · Base local (2026-12-14): 0 roles con la clave; `cargador` no existe.
 *
 * ── Qué deja (por tenant) ───────────────────────────────────────────────────────────────────
 *  1. Rol `cargador`: `ALMACEN_EMBARQUE_GESTIONAR` + `SERVICIO_REPORTAR` (como todo perfil de piso). Sin
 *     `ALMACEN_CHECADO_GESTIONAR`: quien carga no es quien checa. Se SUMAN (`||`): no se le quita nada a mano.
 *  2. Alcance del rol: su sucursal y su zona; ni clientes, ni marcas, ni rutas, ni áreas de gasto (calca a
 *     `checador` y `surtidor`). Sin esto el rol nace ciego (lección del `surtidor`, GP.3c.5).
 *  3. Puesto `cargador_unidades` («Cargador de Unidades») que propone `cargador`, en Almacén y bajo Embarques,
 *     igual que `checador_pedidos` (GP.4). Un tenant sin departamento `almacen` o sin puesto `embarques` no lo
 *     recibe (son FK por tenant). ⛔ No asigna a NADIE: dar el puesto a una persona es de RH.
 *  4. `[GP.15.4]` La clave a `encargado_bodega` (jefatura de almacén/CEDIS), si existe y no la tiene
 *     (`permissions -> clave IS NULL`). `almacenista` y `coordinador_embarques` la reciben en 20261214155909;
 *     aquí sólo se informa si les falta. ⛔ NO a `encargado_tienda` ni a `supervisor_ventas` (rol compartido con
 *     la Gerencia de Zona): decisión aparte.
 *
 * ⚠️ Sólo hace INSERT/UPDATE y no crea ningún objeto de esquema: la compuerta del despliegue la clasifica NO_MEDIDO
 *    y FRENA a todo el equipo hasta que alguien la aplique a mano. Aplicala ANTES de mergear (la aplica Edgar).
 *
 * Idempotente: UPSERT por `(tenant_id, role_name)` y `(tenant_id, role_name, dimension, area)`; el puesto con
 * `WHERE NOT EXISTS`; el reparto con `-> clave IS NULL`.
 *
 * @param { import("knex").Knex } knex
 */

const ROL = 'cargador';
const CLAVE = 'ALMACEN_EMBARQUE_GESTIONAR';
const CLAVES_ROL = [CLAVE, 'SERVICIO_REPORTAR'];
/** Si el rol trae alguna de éstas, ya no es «sólo carga» (separación de funciones). */
const NO_VAN_EN_EL_ROL = ['ALMACEN_CHECADO_GESTIONAR', 'COMMERCIAL_PICKING_GESTIONAR'];
const ALCANCE = { brand: 'none', customer: 'none', expense_area: 'none', route: 'none', warehouse: 'own', zone: 'own' };
/** El reparto nuevo de esta migración. */
const ROLES_CON_CLAVE = ['encargado_bodega'];
/** Los que ya la reciben en 20261214155909: sólo se revisa. */
const ROLES_YA_REPARTIDOS = ['almacenista', 'coordinador_embarques'];
const PUESTO = 'cargador_unidades';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const { rows: tenants } = await knex.raw(`SELECT id, slug FROM identity.tenants WHERE deleted_at IS NULL ORDER BY slug`);
  if (!tenants.length) throw new Error('No hay tenants en identity.tenants.');
  const conNivel = await knex.schema.withSchema('identity').hasColumn('positions', 'nivel');

  const permisos = JSON.stringify(Object.fromEntries(CLAVES_ROL.map((k) => [k, true])));
  for (const t of tenants) {
    // ── 1. El rol ────────────────────────────────────────────────────────────────────────────
    await knex.raw(
      `INSERT INTO identity.role_permissions (tenant_id, role_name, permissions)
       VALUES (?, ?, ?::jsonb)
       ON CONFLICT (tenant_id, role_name) DO UPDATE
         SET permissions = role_permissions.permissions || ?::jsonb, updated_at = now()`,
      [t.id, ROL, permisos, permisos],
    );
    // ── 2. Su alcance ────────────────────────────────────────────────────────────────────────
    for (const [dimension, mode] of Object.entries(ALCANCE)) {
      await knex.raw(
        `INSERT INTO identity.role_scopes (tenant_id, role_name, dimension, area, mode, values)
         VALUES (?, ?, ?, '*', ?, NULL)
         ON CONFLICT (tenant_id, role_name, dimension, area) DO UPDATE
           SET mode = EXCLUDED.mode, values = NULL, updated_at = now()`,
        [t.id, ROL, dimension, mode],
      );
    }
    // ── 3. El puesto (sin personas) ──────────────────────────────────────────────────────────
    const cols = `tenant_id, code, name, org_labels, orden, department_code, default_role, reports_to_position_code${conNivel ? ', nivel' : ''}, proposito`;
    const vals = `?, ?, 'Cargador de Unidades', ARRAY['unidad:sucursal']::text[], 766, 'almacen', ?, 'embarques'${conNivel ? `, 'operativo'` : ''},
              'Cargar la unidad en el andén escaneando cada bulto a su estiba, en el orden del plan de carga.'`;
    const p = await knex.raw(
      `INSERT INTO identity.positions (${cols})
       SELECT ${vals}
        WHERE NOT EXISTS (SELECT 1 FROM identity.positions WHERE tenant_id = ? AND code = ?)
          AND EXISTS (SELECT 1 FROM identity.departments WHERE tenant_id = ? AND code = 'almacen')
          AND EXISTS (SELECT 1 FROM identity.positions WHERE tenant_id = ? AND code = 'embarques')
       RETURNING code`,
      [t.id, PUESTO, ROL, t.id, PUESTO, t.id, t.id],
    );
    // ── 4. La clave a los puestos que ya cargan ──────────────────────────────────────────────
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND deleted_at IS NULL AND permissions -> ? IS NULL AND role_name = ANY(?::text[])
        RETURNING role_name`,
      [CLAVE, t.id, CLAVE, ROLES_CON_CLAVE],
    );
    const { rows: faltan } = await knex.raw(
      `SELECT role_name FROM identity.role_permissions
        WHERE tenant_id = ? AND deleted_at IS NULL AND role_name = ANY(?::text[])
          AND (permissions -> ?) IS DISTINCT FROM 'true'::jsonb`,
      [t.id, ROLES_YA_REPARTIDOS, CLAVE],
    );
    console.log(
      `  ✓ [${t.slug}] rol ${ROL}: ${CLAVES_ROL.length} claves + alcance (6 dimensiones); ` +
        `puesto ${PUESTO}: ${p.rows.length ? 'creado' : 'ya estaba o falta almacen/embarques'}; ` +
        `${CLAVE} → ${r.rows.map((x) => x.role_name).join(', ') || '(nadie nuevo)'}` +
        (faltan.length ? ` · ⚠️ sin la clave todavía: ${faltan.map((x) => x.role_name).join(', ')} (falta 20261214155909)` : ''),
    );
  }

  // ── Compuertas ────────────────────────────────────────────────────────────────────────────
  // (a) El rol quedó con sus 6 dimensiones en cada tenant y ninguna abierta.
  const { rows: dims } = await knex.raw(`SELECT mode FROM identity.role_scopes WHERE role_name = ? AND area = '*'`, [ROL]);
  if (dims.length < Object.keys(ALCANCE).length * tenants.length) {
    throw new Error(`El rol ${ROL} quedó con ${dims.length} reglas de alcance; se esperaban ${Object.keys(ALCANCE).length * tenants.length}.`);
  }
  if (dims.some((d) => d.mode === 'all')) throw new Error(`El rol ${ROL} quedó con alcance 'all'.`);
  // (b) Quien TIENE la clave es `= 'true'`, nunca «la clave existe» (un `false` es quitarla).
  const { rows: sinClave } = await knex.raw(
    `SELECT t.slug FROM identity.role_permissions rp JOIN identity.tenants t ON t.id = rp.tenant_id
      WHERE rp.role_name = ? AND (rp.permissions -> ?) IS DISTINCT FROM 'true'::jsonb`,
    [ROL, CLAVE],
  );
  if (sinClave.length) {
    // Alguien la puso en false a mano: la migración no la pisa (decisión de quien administra), lo dice.
    console.log(`  ⚠️ ${ROL} NO tiene ${CLAVE} = true en: ${sinClave.map((x) => x.slug).join(', ')} (quedó como estaba).`);
  }
  // (c) Informa, no falla: el rol no debe checar ni surtir.
  const { rows: extra } = await knex.raw(
    `SELECT DISTINCT e.k FROM identity.role_permissions rp, jsonb_each(rp.permissions) e(k, v)
      WHERE rp.role_name = ? AND v = 'true'::jsonb AND e.k = ANY(?::text[])`,
    [ROL, NO_VAN_EN_EL_ROL],
  );
  if (extra.length) console.log(`  ⚠️ ${ROL} trae ${extra.map((x) => x.k).join(', ')}: ya no es «sólo carga».`);

  const { rows: cuentas } = await knex.raw(
    `SELECT (SELECT count(*) FROM identity.users WHERE role_name = ? AND deleted_at IS NULL)::int AS base,
            (SELECT count(*) FROM identity.user_roles WHERE role_name = ?)::int AS complemento`,
    [ROL, ROL],
  );
  console.log(`  Personas con ${ROL}: ${cuentas[0].base} como perfil base, ${cuentas[0].complemento} como complemento (lo asigna RH).`);
};

/**
 * Deshace lo que hizo el `up`, sin tocar lo que otro dio: la clave sólo se retira de `encargado_bodega` (los
 * otros dos son de 20261214155909), y el rol y su puesto se borran sólo si nadie los usa.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE role_name = ANY(?::text[]) AND (permissions -> ?) = 'true'::jsonb`,
    [CLAVE, ROLES_CON_CLAVE, CLAVE],
  );
  const { rows: cuentas } = await knex.raw(
    `SELECT (SELECT count(*) FROM identity.users WHERE role_name = ? AND deleted_at IS NULL)
          + (SELECT count(*) FROM identity.user_roles WHERE role_name = ?) AS n`,
    [ROL, ROL],
  );
  // Primero el puesto: apunta al rol con una FK (tenant_id, default_role).
  await knex.raw(
    `DELETE FROM identity.positions WHERE code = ?
        AND NOT EXISTS (SELECT 1 FROM identity.users u WHERE u.position_code = ?)`,
    [PUESTO, PUESTO],
  );
  const { rows: apuntan } = await knex.raw(`SELECT count(*)::int AS n FROM identity.positions WHERE default_role = ?`, [ROL]);
  if (Number(cuentas[0].n) === 0 && Number(apuntan[0].n) === 0) {
    await knex.raw(`DELETE FROM identity.role_scopes WHERE role_name = ? AND area = '*'`, [ROL]);
    await knex.raw(`DELETE FROM identity.role_permissions WHERE role_name = ?`, [ROL]);
    console.log(`[GP.ST.13] rol ${ROL}, su alcance y su puesto retirados; ${CLAVE} retirada de ${ROLES_CON_CLAVE.join(', ')}.`);
  } else {
    console.log(`[GP.ST.13] rol ${ROL} conservado: lo usan ${cuentas[0].n} cuenta(s) o ${apuntan[0].n} puesto(s).`);
  }
};
