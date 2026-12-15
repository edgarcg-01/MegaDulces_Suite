'use strict';
/**
 * `[GP.15.2]` `[GP.15.3]` `[GP.ST.6]` `[GP.15.4]` — La carga de una unidad por escaneo (FASE_GP paso 7, D18, D19,
 * D22; anexo Telemarketing §3 GP.ST.6).
 *
 * Es dato de piso que no existe en Kepler (la estiba `kdm2.c61`: ~⅓ en Padre Hidalgo, relleno o 0 en el resto,
 * medido oct-2026; el transporte capturado no prueba qué camión salió): tablas propias (regla 1). No hay otra pieza
 * que lo haga (ley 9, buscado el 2026-12-14): `logistics.shipments` es el viaje de Logística (folio EMB, guía,
 * chofer) y liga a `commercial.orders` (preventa), no a los bultos del checado.
 *
 * ── Qué crea ─────────────────────────────────────────────────────────────────────────────────
 *  1. `commercial.vehicle_loads`        la carga de UNA unidad en el andén: abierta → terminada | cancelada.
 *                                       Una sola abierta por unidad (índice único parcial).
 *  2. `commercial.vehicle_load_orders`  GP.15.2 / D19: el pedido checado asignado a esa carga ANTES de cargar.
 *                                       Un pedido checado vive en UNA carga a la vez (índice único parcial).
 *  3. `commercial.vehicle_load_scans`   GP.15.3: cada bulto subido, con su estiba. Un bulto se sube UNA vez
 *                                       (índice único parcial por bulto vivo): escanearlo dos veces no lo cuenta
 *                                       dos veces (ley 6), y el mismo bulto no puede quedar en dos unidades.
 *  4. Permiso `ALMACEN_EMBARQUE_GESTIONAR` (GP.15.4) → `almacenista` y `coordinador_embarques`, si existen y no lo
 *     tienen. ⛔ El reparto en prod es de Edgar (MATRIZ_ACCESOS: «quien carga no tiene rol», GP.ST.13).
 *
 * Nada se borra (sin DELETE): quitar un pedido o deshacer un escaneo cierra la fila con quién y cuándo.
 * Rol y permiso van en la MISMA migración que crea tablas (lección de GP.4: una de sólo datos frena el despliegue).
 * Tablas nuevas: sin caminos de inserción previos. Compatible con la API desplegada. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const PERMISO = 'ALMACEN_EMBARQUE_GESTIONAR';
const ROLES_CON_PERMISO = ['almacenista', 'coordinador_embarques'];
const TABLAS = ['vehicle_loads', 'vehicle_load_orders', 'vehicle_load_scans'];

async function rls(knex, table) {
  const t = `commercial.${table}`;
  await knex.raw(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${t} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${table}_tenant ON ${t}`);
  await knex.raw(`CREATE POLICY ${table}_tenant ON ${t}
    USING (tenant_id = public.current_tenant_id())
    WITH CHECK (tenant_id = public.current_tenant_id())`);
  // Sin DELETE: los privilegios por omisión de `commercial` lo dan a toda tabla nueva (GP.11.2), se quita explícito.
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${t} TO app_runtime`);
  await knex.raw(`REVOKE DELETE, TRUNCATE ON ${t} FROM app_runtime`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tabla = (t) => knex.schema.withSchema('commercial').hasTable(t);

  // ── 1. La carga de una unidad ──────────────────────────────────────────────────────────────
  if (!(await tabla('vehicle_loads'))) {
    await knex.raw(`
      CREATE TABLE commercial.vehicle_loads (
        tenant_id         uuid NOT NULL DEFAULT public.current_tenant_id(),
        id                uuid NOT NULL DEFAULT gen_random_uuid(),
        warehouse_id      uuid NOT NULL REFERENCES commercial.warehouses(id),
        vehicle_id        uuid NOT NULL,
        -- El nombre de la unidad AL MOMENTO (económico · placa): si mañana cambia la ficha, la carga sigue diciendo cuál fue.
        vehicle_label     varchar(80) NOT NULL,
        status            varchar(10) NOT NULL DEFAULT 'abierta',
        opened_at         timestamptz NOT NULL DEFAULT now(),
        opened_by         uuid NOT NULL,
        opened_by_name    varchar(160) NOT NULL,
        finished_at       timestamptz,
        finished_by       uuid,
        finished_by_name  varchar(160),
        created_at        timestamptz NOT NULL DEFAULT now(),
        created_by        uuid NOT NULL,
        updated_at        timestamptz NOT NULL DEFAULT now(),
        updated_by        uuid NOT NULL,
        PRIMARY KEY (tenant_id, id),
        CONSTRAINT vehicle_loads_vehicle_fk FOREIGN KEY (tenant_id, vehicle_id) REFERENCES logistics.vehicles (tenant_id, id),
        CONSTRAINT vehicle_loads_status_ck CHECK (status IN ('abierta', 'terminada', 'cancelada')),
        -- Cerrar es coherente o no es: quién y cuándo, juntos, y sólo al cerrar. ⛔ coalesce: un CHECK en NULL pasa.
        CONSTRAINT vehicle_loads_cierre_ck CHECK (coalesce(
          CASE WHEN status = 'abierta' THEN finished_at IS NULL AND finished_by IS NULL AND finished_by_name IS NULL
               ELSE finished_at IS NOT NULL AND finished_by IS NOT NULL AND finished_by_name IS NOT NULL AND finished_at >= opened_at
          END, false))
      )`);
    // Una unidad, una carga abierta.
    await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_vehicle_loads_abierta ON commercial.vehicle_loads (tenant_id, vehicle_id) WHERE status = 'abierta'`);
    await knex.raw(`CREATE INDEX IF NOT EXISTS idx_vehicle_loads_wh ON commercial.vehicle_loads (tenant_id, warehouse_id, opened_at)`);
    await rls(knex, 'vehicle_loads');
    await knex.raw(`COMMENT ON TABLE commercial.vehicle_loads IS
      '[GP.15.3] La carga de una unidad en el andén: abierta mientras se sube; terminada sólo con todos los bultos de sus pedidos arriba. Una abierta por unidad. Nunca se borra.'`);
  }

  // ── 2. El pedido asignado a la carga (D19: antes de cargar) ────────────────────────────────
  if (!(await tabla('vehicle_load_orders'))) {
    await knex.raw(`
      CREATE TABLE commercial.vehicle_load_orders (
        tenant_id         uuid NOT NULL DEFAULT public.current_tenant_id(),
        id                uuid NOT NULL DEFAULT gen_random_uuid(),
        load_id           uuid NOT NULL,
        check_id          uuid NOT NULL REFERENCES commercial.order_checks(id),
        order_id          uuid NOT NULL,
        order_code        varchar(40) NOT NULL,
        assigned_at       timestamptz NOT NULL DEFAULT now(),
        assigned_by       uuid NOT NULL,
        assigned_by_name  varchar(160) NOT NULL,
        -- Cuando subió su último bulto (D22: ahí se libera su carreta).
        loaded_at         timestamptz,
        removed_at        timestamptz,
        removed_by        uuid,
        removed_by_name   varchar(160),
        created_at        timestamptz NOT NULL DEFAULT now(),
        created_by        uuid NOT NULL,
        updated_at        timestamptz NOT NULL DEFAULT now(),
        updated_by        uuid NOT NULL,
        PRIMARY KEY (tenant_id, id),
        CONSTRAINT vehicle_load_orders_load_fk FOREIGN KEY (tenant_id, load_id) REFERENCES commercial.vehicle_loads (tenant_id, id),
        CONSTRAINT vehicle_load_orders_quitar_ck CHECK (coalesce(
          CASE WHEN removed_at IS NULL THEN removed_by IS NULL AND removed_by_name IS NULL
               ELSE removed_by IS NOT NULL AND removed_by_name IS NOT NULL AND removed_at >= assigned_at AND loaded_at IS NULL
          END, false))
      )`);
    // Un pedido checado, una carga viva.
    await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_vehicle_load_orders_vivo ON commercial.vehicle_load_orders (tenant_id, check_id) WHERE removed_at IS NULL`);
    await knex.raw(`CREATE INDEX IF NOT EXISTS idx_vehicle_load_orders_load ON commercial.vehicle_load_orders (tenant_id, load_id) WHERE removed_at IS NULL`);
    await rls(knex, 'vehicle_load_orders');
    await knex.raw(`COMMENT ON TABLE commercial.vehicle_load_orders IS
      '[GP.15.2] El pedido checado asignado a la carga de una unidad, antes de cargar (D19). Uno vivo por pedido. Quitarlo cierra la fila (removed_*), y sólo se quita sin bultos arriba.'`);
  }

  // ── 3. Cada bulto subido, con su estiba ────────────────────────────────────────────────────
  if (!(await tabla('vehicle_load_scans'))) {
    await knex.raw(`
      CREATE TABLE commercial.vehicle_load_scans (
        tenant_id         uuid NOT NULL DEFAULT public.current_tenant_id(),
        id                uuid NOT NULL DEFAULT gen_random_uuid(),
        load_id           uuid NOT NULL,
        load_order_id     uuid NOT NULL,
        check_id          uuid NOT NULL REFERENCES commercial.order_checks(id),
        bulto_tipo        char(1) NOT NULL CHECK (bulto_tipo IN ('C', 'P')),
        bulto_numero      smallint NOT NULL CHECK (bulto_numero > 0),
        codigo            varchar(12) NOT NULL CHECK (codigo ~ '^[0-9]{12}$'),
        estiba            smallint NOT NULL CHECK (estiba BETWEEN 1 AND 60),
        scanned_at        timestamptz NOT NULL DEFAULT now(),
        scanned_by        uuid NOT NULL,
        scanned_by_name   varchar(160) NOT NULL,
        undone_at         timestamptz,
        undone_by         uuid,
        created_at        timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (tenant_id, id),
        CONSTRAINT vehicle_load_scans_load_fk FOREIGN KEY (tenant_id, load_id) REFERENCES commercial.vehicle_loads (tenant_id, id),
        CONSTRAINT vehicle_load_scans_order_fk FOREIGN KEY (tenant_id, load_order_id) REFERENCES commercial.vehicle_load_orders (tenant_id, id),
        CONSTRAINT vehicle_load_scans_deshacer_ck CHECK ((undone_at IS NULL) = (undone_by IS NULL))
      )`);
    // Un bulto arriba una sola vez: el segundo escaneo no duplica y el bulto no cabe en dos unidades.
    await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_vehicle_load_scans_bulto_vivo
      ON commercial.vehicle_load_scans (tenant_id, check_id, bulto_tipo, bulto_numero) WHERE undone_at IS NULL`);
    await knex.raw(`CREATE INDEX IF NOT EXISTS idx_vehicle_load_scans_load ON commercial.vehicle_load_scans (tenant_id, load_id, scanned_at)`);
    await rls(knex, 'vehicle_load_scans');
    await knex.raw(`COMMENT ON TABLE commercial.vehicle_load_scans IS
      '[GP.15.3] Cada bulto (etiqueta del checado: C = cerrada n/N, P = caja de paquetería) subido a la unidad con su estiba (D18). Uno vivo por bulto. Deshacer cierra la fila (undone_*). Nunca se borra.'`);
  }

  // ── COMPUERTA: RLS habilitado y forzado en las tres ───────────────────────────────────────
  const { rows } = await knex.raw(`
    SELECT c.relname, c.relrowsecurity AS on, c.relforcerowsecurity AS forced
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'commercial' AND c.relname = ANY(?::text[])`, [TABLAS]);
  if (rows.length !== TABLAS.length || rows.some((r) => !r.on || !r.forced)) {
    throw new Error('[GP.15] RLS no quedó habilitado y forzado en las tablas de la carga.');
  }

  // ── 4. El permiso, a los roles de almacén y embarques que ya existen ───────────────────────
  const { rows: tenants } = await knex.raw(`SELECT id, slug FROM identity.tenants WHERE deleted_at IS NULL ORDER BY slug`);
  for (const t of tenants) {
    const r = await knex.raw(
      `UPDATE identity.role_permissions
          SET permissions = permissions || jsonb_build_object(?::text, true), updated_at = now()
        WHERE tenant_id = ? AND deleted_at IS NULL AND permissions -> ? IS NULL AND role_name = ANY(?::text[])
        RETURNING role_name`,
      [PERMISO, t.id, PERMISO, ROLES_CON_PERMISO],
    );
    console.log(`  ✓ [${t.slug}] ${PERMISO} → ${r.rows.map((x) => x.role_name).join(', ') || '(nadie nuevo)'}`);
  }
};

/** Deshace lo que hizo el `up`. Lo cargado es trabajo de piso: sólo se deshace vacío. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SET LOCAL row_security = off`);
  if (await knex.schema.withSchema('commercial').hasTable('vehicle_loads')) {
    const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.vehicle_loads`);
    if (rows[0].n > 0) throw new Error(`[GP.15] down abortado: commercial.vehicle_loads tiene ${rows[0].n} fila(s).`);
  }
  for (const t of [...TABLAS].reverse()) await knex.raw(`DROP TABLE IF EXISTS commercial.${t}`);
  await knex.raw(
    `UPDATE identity.role_permissions SET permissions = permissions - ?::text, updated_at = now()
      WHERE role_name = ANY(?::text[]) AND (permissions -> ?) = 'true'::jsonb`,
    [PERMISO, ROLES_CON_PERMISO, PERMISO],
  );
};
