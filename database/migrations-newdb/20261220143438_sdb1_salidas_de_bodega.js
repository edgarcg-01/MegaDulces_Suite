'use strict';
/**
 * `[SDB.1]` — **Salidas de bodega**: el almacenista registra lo que saca de la bodega para surtir el piso
 * (fase SDB; decisiones de Edgar del 2026-12-20: «siempre, lo registra el almacenista, con caducidad
 * desde el inicio» y «únicamente registrar las salidas de bodega, para llevar un control»).
 *
 * Una tabla nueva, `commercial.bodega_exits`. No copia nada de Kepler: el producto y su escalera de unidades se leen
 * del ODS al registrar y se guarda lo que la persona vio (nombre, unidad, factor) para que el renglón se lea igual
 * mañana. No mueve existencia, no toca `stock_lots` ni el inventario, y no escribe en Kepler.
 *
 * ── Reglas que la base hace cumplir ─────────────────────────────────────────────────────────
 *  · Nada se borra ni se edita: un error se cancela, con quién, cuándo y por qué (D2).
 *  · La cantidad es positiva; las piezas son cantidad × factor, o nada si la ficha no confirma el factor (se declara).
 *  · Sin fecha de caducidad se permite, pero se dice: `sin_caducidad = true` y `caducidad IS NULL` van juntas (D1).
 *  · Repetir el envío no duplica: `request_key` única por tenant (ley 6).
 *  · La app sólo puede actualizar el estado y sus columnas; lo registrado queda como se registró (REVOKE explícito:
 *    las tablas nuevas de `commercial` nacen editables por `app_runtime`, `20260526100001`).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable('bodega_exits'))) {
    await knex.raw(`
      CREATE TABLE commercial.bodega_exits (
        id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id          uuid NOT NULL,
        sucursal           text NOT NULL CHECK (sucursal ~ '^[0-9]{2}$'),
        sku                text NOT NULL CHECK (length(btrim(sku)) > 0),
        nombre             text,
        codigo_escaneado   text,
        unidad             text NOT NULL CHECK (length(btrim(unidad)) > 0),
        unidad_base        text NOT NULL CHECK (length(btrim(unidad_base)) > 0),
        factor             numeric(14,4) CHECK (factor IS NULL OR factor > 0),
        cantidad           numeric(14,3) NOT NULL CHECK (cantidad > 0),
        piezas             numeric(16,3) CHECK (piezas IS NULL OR piezas > 0),
        caducidad          date,
        sin_caducidad      boolean NOT NULL DEFAULT false,
        dia                date NOT NULL,
        request_key        uuid NOT NULL,
        estado             text NOT NULL DEFAULT 'registrada' CHECK (estado IN ('registrada', 'cancelada')),
        cancelada_at       timestamptz,
        cancelada_by       text,
        cancelada_motivo   text,
        created_by         text NOT NULL,
        created_at         timestamptz NOT NULL DEFAULT now(),
        updated_by         text,
        updated_at         timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT bodega_exits_caducidad_declarada CHECK (
          (sin_caducidad AND caducidad IS NULL) OR (NOT sin_caducidad AND caducidad IS NOT NULL)
        ),
        CONSTRAINT bodega_exits_piezas_con_factor CHECK (
          (factor IS NULL AND piezas IS NULL) OR (factor IS NOT NULL AND piezas IS NOT NULL)
        ),
        CONSTRAINT bodega_exits_cancelada_completa CHECK (
          (estado = 'registrada' AND cancelada_at IS NULL AND cancelada_by IS NULL AND cancelada_motivo IS NULL)
          OR (estado = 'cancelada' AND cancelada_at IS NOT NULL AND cancelada_by IS NOT NULL
              AND length(btrim(coalesce(cancelada_motivo, ''))) > 0)
        )
      )`);
  }
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_bodega_exits_llave ON commercial.bodega_exits (tenant_id, request_key)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_bodega_exits_dia ON commercial.bodega_exits (tenant_id, sucursal, dia, created_at DESC)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_bodega_exits_sku ON commercial.bodega_exits (tenant_id, sucursal, sku, created_at DESC)`);

  // ── RLS ──────────────────────────────────────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE commercial.bodega_exits ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.bodega_exits FORCE ROW LEVEL SECURITY`);
  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='commercial' AND tablename='bodega_exits' AND policyname='tenant_isolation') THEN
        CREATE POLICY tenant_isolation ON commercial.bodega_exits
          USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
      END IF;
    END $$`);

  // ── Permisos de la app ───────────────────────────────────────────────────────────────────
  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        REVOKE UPDATE, DELETE, TRUNCATE ON commercial.bodega_exits FROM app_runtime;
        GRANT SELECT, INSERT ON commercial.bodega_exits TO app_runtime;
        GRANT UPDATE (estado, cancelada_at, cancelada_by, cancelada_motivo, updated_by, updated_at)
          ON commercial.bodega_exits TO app_runtime;
        -- La migración se verifica a sí misma: si un privilegio por omisión se cuela, no se aplica.
        IF has_table_privilege('app_runtime', 'commercial.bodega_exits', 'DELETE')
           OR has_column_privilege('app_runtime', 'commercial.bodega_exits', 'cantidad', 'UPDATE')
           OR has_column_privilege('app_runtime', 'commercial.bodega_exits', 'sku', 'UPDATE')
           OR has_column_privilege('app_runtime', 'commercial.bodega_exits', 'caducidad', 'UPDATE')
           OR NOT has_column_privilege('app_runtime', 'commercial.bodega_exits', 'estado', 'UPDATE')
           OR NOT has_table_privilege('app_runtime', 'commercial.bodega_exits', 'INSERT') THEN
          RAISE EXCEPTION '[SDB.1] los permisos de app_runtime no quedaron como se pidieron';
        END IF;
      END IF;
    END $$`);

  await knex.raw(`COMMENT ON TABLE commercial.bodega_exits IS
    '[SDB.1] Lo que el almacenista saca de la bodega para surtir el piso: producto, cantidad con su unidad y su equivalente en piezas, caducidad (o sin fecha, declarado), quien y cuando. Solo control: no mueve existencia ni escribe en Kepler. No se borra: se cancela con motivo.'`);
  console.log('  ✓ [SDB.1] commercial.bodega_exits lista (RLS forzada, permisos verificados)');
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la tabla es nueva. */
exports.down = async function down(knex) {
  await knex.raw(`DROP TABLE IF EXISTS commercial.bodega_exits`);
};
