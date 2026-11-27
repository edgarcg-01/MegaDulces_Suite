'use strict';
/**
 * `[MKT.32]` — El acuerdo con proveedor guarda lo que necesita su ciclo: del pacto a la prueba
 * de que el proveedor cumplió (anexo `FASE_MKT_ANEXO_ACUERDOS_PROVEEDOR.md`, frente G1).
 *
 * ── Lo medido antes (sólo lectura, prod md, 2026-11-20) ─────────────────────────────────────
 *  · `promo_agreements`, `_codes`, `_channels`, `_files`: 0 filas cada una. Nada que convertir.
 *  · El folio hoy sale de `commercial.order_sequences`, compartido con pedidos (D1: el folio
 *    de MKT es propio y continuo, `MKT-0001`). Ese cambio es de C1 (`siguienteFolio`), no de
 *    esquema: se numera con candado de transacción sobre la misma tabla, sin tabla nueva.
 *
 * ── Qué cambia, y por qué cada pieza ─────────────────────────────────────────────────────────
 *  1. `promo_agreements.status` admite `no_cumplio`: cerrar sin prueba porque el proveedor no
 *     dio lo que prometió es un desenlace DISTINTO de cancelar (antes de empezar). Si fueran el
 *     mismo estado, el historial del proveedor no diría quién quedó a deber. Lleva motivo
 *     obligatorio, y quién y cuándo la cerró (`closed_by*`).
 *  2. `supplier_id` gana su FK a `catalog.suppliers` (el historial por proveedor la necesita).
 *     NOT VALID: vigila toda fila nueva sin revalidar semillas locales viejas.
 *  3. `promo_agreement_channels` pasa de «almacén» a **canal + sucursal** (D2): `canal` con las
 *     cuatro palabras del Ranking; la sucursal es opcional salvo en mostrador (ruta vecinal no
 *     tiene plaza). La llave única pasa a (acuerdo, canal, sucursal), con NULLS NOT DISTINCT
 *     para que dos «ruta vecinal» sin sucursal choquen.
 *  4. `promo_agreement_files`: tipo `cumplimiento` (NC, cajas o pago) y `storage_key` para el
 *     archivo SUBIDO (`[MKT.38]`); `file_url` deja de ser obligatoria, pero una de las dos sí.
 *  5. `promo_agreement_codes` con su vigencia: Kepler REUTILIZA los códigos de promoción, así que
 *     el código solo no dice qué venta es de qué acuerdo; código + fechas sí.
 *
 * La vista `commercial.v_promo_agreement_sellout` (`[MKT.6]`) lee `warehouse_id/code/name`,
 * `evidence_*`, `proveedor`, `empresa`, `monto` y `product_id`: ninguna se borra ni cambia de
 * tipo, así que no se recrea (y no pierde su `security_invoker` ni su GRANT).
 *
 * Sin tablas nuevas → sin RLS nuevo. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'commercial.promo_agreements';
const CH = 'commercial.promo_agreement_channels';
const F = 'commercial.promo_agreement_files';
const C = 'commercial.promo_agreement_codes';

async function addColumn(knex, tabla, columna, ddl) {
  const [schema, table] = tabla.split('.');
  if (!(await knex.schema.withSchema(schema).hasColumn(table, columna))) {
    await knex.raw(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${ddl}`);
  }
}

async function dropColumn(knex, tabla, columna) {
  const [schema, table] = tabla.split('.');
  if (await knex.schema.withSchema(schema).hasColumn(table, columna)) {
    await knex.raw(`ALTER TABLE ${tabla} DROP COLUMN ${columna}`);
  }
}

/** Reemplaza un CHECK por nombre (DROP IF EXISTS + ADD): re-correrla deja lo mismo. */
async function ponerCheck(knex, tabla, nombre, expr, notValid = false) {
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${expr})${notValid ? ' NOT VALID' : ''}`);
}

/**
 * La UNIQUE (tenant_id, agreement_id, warehouse_id) de `[MKT.1]` se creó inline, sin nombre
 * propio: se busca por sus columnas en vez de adivinar el nombre que le puso Postgres.
 */
async function quitarUniqueViejaDeCanales(knex) {
  await knex.raw(`
    DO $$
    DECLARE r record;
    BEGIN
      FOR r IN
        SELECT con.conname
          FROM pg_constraint con
         WHERE con.conrelid = '${CH}'::regclass
           AND con.contype = 'u'
           AND (SELECT array_agg(att.attname::text ORDER BY att.attname)
                  FROM unnest(con.conkey) k
                  JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k)
               = ARRAY['agreement_id','tenant_id','warehouse_id']
      LOOP
        EXECUTE format('ALTER TABLE ${CH} DROP CONSTRAINT %I', r.conname);
      END LOOP;
    END $$;`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. el desenlace «no cumplió», con motivo y con quién lo cerró ──────────────────────────
  await ponerCheck(knex, T, 'commercial_promo_agreements_status_chk',
    `status IN ('borrador','autorizado','vigente','cerrado','no_cumplio','cancelado')`);
  await addColumn(knex, T, 'closed_by', 'uuid');
  await addColumn(knex, T, 'closed_by_username', 'varchar(80)');
  await addColumn(knex, T, 'cierre_motivo', 'varchar(60)');
  await addColumn(knex, T, 'cierre_nota', 'varchar(500)');
  // Estado nuevo → ninguna fila previa lo tiene: se valida completo, no NOT VALID.
  await ponerCheck(knex, T, 'commercial_promo_agreements_no_cumplio_chk',
    `status <> 'no_cumplio' OR (nullif(btrim(cierre_motivo), '') IS NOT NULL AND closed_at IS NOT NULL)`);

  // ── 2. el proveedor, del catálogo ──────────────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS fk_promo_agreements_supplier`);
  await knex.raw(`
    ALTER TABLE ${T} ADD CONSTRAINT fk_promo_agreements_supplier
      FOREIGN KEY (tenant_id, supplier_id) REFERENCES catalog.suppliers (tenant_id, id)
      ON DELETE SET NULL (supplier_id) NOT VALID`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_promo_agreements_supplier
    ON ${T} (tenant_id, supplier_id) WHERE deleted_at IS NULL`);

  // ── 3. canal + sucursal ────────────────────────────────────────────────────────────────────
  await addColumn(knex, CH, 'canal', `varchar(12) NOT NULL DEFAULT 'mostrador'`);
  await ponerCheck(knex, CH, 'commercial_promo_agreement_channels_canal_chk',
    `canal IN ('mostrador','preventa','ruta','mayoreo')`);
  await knex.raw(`ALTER TABLE ${CH} ALTER COLUMN warehouse_id DROP NOT NULL`);
  await knex.raw(`ALTER TABLE ${CH} ALTER COLUMN warehouse_code DROP NOT NULL`);
  // Bases que ya traían canales «sin almacén» con la palabra del canal en `warehouse_code`
  // (medido en la base local el 2026-11-21: 2 filas 'MAYOREO' con warehouse_id NULL; prod: 0
  // filas en la tabla). Se pasan a su canal. Cualquier otro código sin almacén NO se adivina:
  // el CHECK de abajo truena y lo dice.
  await knex.raw(`
    UPDATE ${CH}
       SET canal = lower(warehouse_code), warehouse_code = NULL
     WHERE warehouse_id IS NULL
       AND upper(btrim(warehouse_code)) IN ('MAYOREO','PREVENTA','RUTA')`);
  // Mostrador ES una sucursal; las otras tres pueden ir por plaza o en general.
  await ponerCheck(knex, CH, 'commercial_promo_agreement_channels_sucursal_chk',
    `(warehouse_id IS NULL) = (warehouse_code IS NULL) AND (canal <> 'mostrador' OR warehouse_id IS NOT NULL)`);
  await quitarUniqueViejaDeCanales(knex);
  await knex.raw(`ALTER TABLE ${CH} DROP CONSTRAINT IF EXISTS uq_promo_agreement_channels_canal_sucursal`);
  await knex.raw(`
    ALTER TABLE ${CH} ADD CONSTRAINT uq_promo_agreement_channels_canal_sucursal
      UNIQUE NULLS NOT DISTINCT (tenant_id, agreement_id, canal, warehouse_id)`);

  // ── 4. archivos: la prueba de cumplimiento y el archivo subido ─────────────────────────────
  await ponerCheck(knex, F, 'commercial_promo_agreement_files_kind_chk',
    `kind IN ('negociacion','evidencia','formato_pdf','nota_credito','cumplimiento')`);
  await addColumn(knex, F, 'storage_key', 'text');
  await knex.raw(`ALTER TABLE ${F} ALTER COLUMN file_url DROP NOT NULL`);
  await ponerCheck(knex, F, 'commercial_promo_agreement_files_origen_chk',
    `file_url IS NOT NULL OR storage_key IS NOT NULL`);

  // ── 5. el código de Kepler con su vigencia ─────────────────────────────────────────────────
  await addColumn(knex, C, 'vigencia_desde', 'date');
  await addColumn(knex, C, 'vigencia_hasta', 'date');
  await ponerCheck(knex, C, 'commercial_promo_agreement_codes_vigencia_chk',
    `vigencia_hasta IS NULL OR vigencia_desde IS NULL OR vigencia_hasta >= vigencia_desde`);
  // Para «¿este código ya está en otra promoción con fechas que se cruzan?» (`[MKT.37]`).
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_promo_agreement_codes_code
    ON ${C} (tenant_id, code)`);

  await knex.raw(`COMMENT ON COLUMN ${CH}.canal IS
    'mostrador | preventa | ruta | mayoreo (vocabulario del Ranking). Ruta vecinal = preventa; ruta diaria = ruta. [MKT.32]'`);
  await knex.raw(`COMMENT ON COLUMN ${C}.vigencia_desde IS
    'Kepler reutiliza los codigos de promocion: la venta se liga por codigo + estas fechas, nunca por el codigo solo. NULL = la vigencia del acuerdo. [MKT.32]'`);
  await knex.raw(`COMMENT ON COLUMN ${T}.cierre_motivo IS
    'Obligatorio al cerrar como no_cumplio (y al cancelar, por regla de dominio). [MKT.32]'`);
};

/**
 * Deshace EXACTAMENTE lo que hizo el `up`. ⚠️ Falla a propósito si ya hay filas que sólo el
 * esquema nuevo admite (un `no_cumplio`, un canal sin sucursal, un archivo sin `file_url`):
 * borrarlas para poder bajar sería perder evidencia.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_promo_agreement_codes_code`);
  await knex.raw(`ALTER TABLE ${C} DROP CONSTRAINT IF EXISTS commercial_promo_agreement_codes_vigencia_chk`);
  await dropColumn(knex, C, 'vigencia_hasta');
  await dropColumn(knex, C, 'vigencia_desde');

  await knex.raw(`ALTER TABLE ${F} DROP CONSTRAINT IF EXISTS commercial_promo_agreement_files_origen_chk`);
  await knex.raw(`ALTER TABLE ${F} ALTER COLUMN file_url SET NOT NULL`);
  await dropColumn(knex, F, 'storage_key');
  await ponerCheck(knex, F, 'commercial_promo_agreement_files_kind_chk',
    `kind IN ('negociacion','evidencia','formato_pdf','nota_credito')`);

  await knex.raw(`ALTER TABLE ${CH} DROP CONSTRAINT IF EXISTS uq_promo_agreement_channels_canal_sucursal`);
  await knex.raw(`ALTER TABLE ${CH} DROP CONSTRAINT IF EXISTS commercial_promo_agreement_channels_sucursal_chk`);
  // Lo inverso de la conversión del `up`: el canal vuelve a su palabra en `warehouse_code`.
  await knex.raw(`
    UPDATE ${CH} SET warehouse_code = upper(canal)
     WHERE warehouse_id IS NULL AND warehouse_code IS NULL AND canal <> 'mostrador'`);
  await knex.raw(`ALTER TABLE ${CH} ALTER COLUMN warehouse_code SET NOT NULL`);
  // `warehouse_id` vuelve a NOT NULL sólo donde ninguna fila lo impide: una base que ya lo
  // traía nullable antes de esta migración (la local, medido 2026-11-21) queda como estaba.
  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM ${CH} WHERE warehouse_id IS NULL) THEN
        ALTER TABLE ${CH} ALTER COLUMN warehouse_id SET NOT NULL;
      END IF;
    END $$;`);
  // El nombre EXACTO que tiene en prod (medido 2026-11-21): Postgres lo cortó a 63 caracteres.
  await knex.raw(`ALTER TABLE ${CH} DROP CONSTRAINT IF EXISTS promo_agreement_channels_tenant_id_agreement_id_warehouse_i_key`);
  await knex.raw(`ALTER TABLE ${CH} ADD CONSTRAINT promo_agreement_channels_tenant_id_agreement_id_warehouse_i_key
    UNIQUE (tenant_id, agreement_id, warehouse_id)`);
  await knex.raw(`ALTER TABLE ${CH} DROP CONSTRAINT IF EXISTS commercial_promo_agreement_channels_canal_chk`);
  await dropColumn(knex, CH, 'canal');

  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_promo_agreements_supplier`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS fk_promo_agreements_supplier`);

  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS commercial_promo_agreements_no_cumplio_chk`);
  await dropColumn(knex, T, 'cierre_nota');
  await dropColumn(knex, T, 'cierre_motivo');
  await dropColumn(knex, T, 'closed_by_username');
  await dropColumn(knex, T, 'closed_by');
  await ponerCheck(knex, T, 'commercial_promo_agreements_status_chk',
    `status IN ('borrador','autorizado','vigente','cerrado','cancelado')`);
};
