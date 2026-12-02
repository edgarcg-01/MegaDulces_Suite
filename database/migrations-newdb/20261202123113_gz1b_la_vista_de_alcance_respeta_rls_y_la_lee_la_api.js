'use strict';
/**
 * `[GZ.1b]` — **Arregla `finance.v_expense_scope`: le faltaba respetar el RLS y el permiso de
 * lectura de la API.** La versión que quedó aplicada en prod (batch 1324) es una copia VIEJA de
 * `20261202113111`, tomada del árbol compartido antes de que se corrigieran las dos cosas:
 *
 *  1. **Sin `security_invoker`.** `commercial.warehouses` tiene RLS encendido
 *     (`relrowsecurity = t`, medido). Una vista creada por `postgres` sin esa opción lee las
 *     tablas base con los permisos del DUEÑO y **salta el RLS de tenant**: el día que haya un
 *     segundo tenant, publicaría sus sucursales. Es lo que ya hacen 11 de las 14 vistas de
 *     `finance`. Postgres de prod: 18.7 (la opción existe desde la 15).
 *  2. **Sin `GRANT` a `app_runtime`.** Medido dentro del pod de `pg-prod`: la API se conecta
 *     como `app_runtime`, que NO es superusuario y NO hereda de nadie — lee por grants propios.
 *     Verificado después de aplicar la versión vieja:
 *     `has_table_privilege('app_runtime','finance.v_expense_scope','SELECT')` = **`f`**. O sea
 *     que la pantalla se habría quedado sin el mapa, con la vista existiendo en prod.
 *
 * ⭐ Cómo pasó, para que no vuelva a pasar: el árbol de trabajo es compartido entre sesiones, y
 * entre el commit local de la versión vieja (11:34) y su corrección, **otra corrida copió el
 * archivo a un segundo pod de `api` a las 11:45:16 y lo aplicó**. La corrida de las 12:30, con
 * el archivo correcto y su `sha256` verificado contra el pod, encontró el ledger ya marcado y
 * respondió *«NO está pendiente»*: el objeto de prod y el archivo del repo describían cosas
 * distintas. ⛔ **Que el `sha256` del archivo copiado coincida no prueba que sea el que corrió**
 * — hay que mirar el OBJETO (`pg_class.reloptions`, `has_table_privilege`), que es lo que lo
 * delató acá.
 *
 * ⛔ No se borra ni se edita `20261202113111`: ya está aplicada (regla de migraciones).
 *
 * Idempotente (`CREATE OR REPLACE` + `GRANT`).
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // `CREATE OR REPLACE` no puede AGREGAR `security_invoker` sobre una vista que no lo tiene sin
  // reescribirla: se hace explícito con ALTER, que sí es idempotente.
  await knex.raw(`
    CREATE OR REPLACE VIEW finance.v_expense_scope WITH (security_invoker = true) AS
    SELECT w.tenant_id,
           w.kepler_code                         AS sucursal,
           w.name                                AS sucursal_nombre,
           w.short_label                         AS sucursal_etiqueta,
           w.purchase_zone                       AS zona,
           w.display_order                       AS orden
      FROM commercial.warehouses w
     WHERE w.deleted_at IS NULL
       AND w.active = true
       AND w.kepler_code ~ '^[0-9]{2}$'
  `);
  await knex.raw(`ALTER VIEW finance.v_expense_scope SET (security_invoker = true)`);

  await knex.raw(`
    DO $$
    DECLARE r text;
    BEGIN
      FOREACH r IN ARRAY ARRAY['app_runtime', 'dev_ro'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
          EXECUTE format('GRANT SELECT ON finance.v_expense_scope TO %I', r);
        END IF;
      END LOOP;
    END $$;
  `);

  // Compuerta: si alguna de las dos cosas no quedó, la migración FALLA acá y no se marca verde.
  const { rows } = await knex.raw(`
    SELECT coalesce(array_to_string(c.reloptions, ','), '') AS opts,
           has_table_privilege('app_runtime', 'finance.v_expense_scope', 'SELECT') AS api_lee
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'finance' AND c.relname = 'v_expense_scope'
  `);
  const v = rows[0];
  if (!v) throw new Error('[GZ.1b] la vista finance.v_expense_scope no existe después del CREATE');
  if (!String(v.opts).includes('security_invoker=true')) {
    throw new Error(`[GZ.1b] la vista NO quedó con security_invoker (reloptions: "${v.opts}")`);
  }
  if (v.api_lee !== true && (await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname='app_runtime'`)).rowCount) {
    throw new Error('[GZ.1b] app_runtime (el rol de la API) NO puede leer la vista');
  }
  console.log(`[GZ.1b] v_expense_scope: reloptions="${v.opts}" · app_runtime lee=${v.api_lee}`);
};

/**
 * Deshace EXACTAMENTE lo que hizo el `up`: vuelve la vista al estado en que la dejó
 * `20261202113111` (sin `security_invoker`, sin el grant a `app_runtime`), no la borra.
 */
exports.down = async function down(knex) {
  await knex.raw(`ALTER VIEW finance.v_expense_scope RESET (security_invoker)`);
  await knex.raw(`
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        EXECUTE 'REVOKE SELECT ON finance.v_expense_scope FROM app_runtime';
      END IF;
    END $$;
  `);
};
