'use strict';
/**
 * `[PDV.VAL]` R2 de la factura por QR (anexo `FASE_PDV_ANEXO_FACTURA_POR_QR_2026-12-18.md` §5; D2 a: la sucursal del ticket
 * atiende el pedido) — el folio fiscal (UUID) del CFDI con el que la sucursal facturó un pedido.
 *
 * Por qué una tabla aparte y no una columna del pedido: el pedido no se edita (la app sólo lee e inserta en
 * `pos_factura_pedidos`). Dar el folio fiscal es un acto con quién y cuándo (ley 3); corregir un folio mal pegado es dar
 * otro, y el estado lo DERIVA la Suite comparando el último folio contra el testigo del SAT (`fiscal.cfdis`): «facturado»
 * no lo dice un clic.
 *
 * Crea `commercial.pos_factura_pedido_cfdis`: un renglón por folio dado (uuid en mayúsculas, como el testigo), del pedido de su tenant.
 * Un mismo CFDI no sirve para dos pedidos (único por tenant y uuid). Sólo leer e insertar para `app_runtime`. RLS forzado.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-19) ─────────────────────────────────────────
 *  · `commercial.pos_factura_pedidos`: 0 filas (sólo tickets de práctica llegan a la página).
 *  · `fiscal.cfdis`: 5,431 CFDI de ingreso en 30 días, 5,431 uuid distintos; llegó lo de hoy (2 fuentes). El folio fiscal
 *    identifica al CFDI sin ambigüedad (no se identifica por importe).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_val_r2_folio_fiscal_del_pedido]';
const T = 'pos_factura_pedido_cfdis';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasTable(T))) {
    await knex.raw(`
      CREATE TABLE commercial.${T} (
        tenant_id   uuid         NOT NULL,
        id          uuid         NOT NULL DEFAULT gen_random_uuid(),
        pedido_id   uuid         NOT NULL,
        -- El folio fiscal del CFDI en MAYÚSCULAS, como lo guarda el testigo (fiscal.cfdis: 467,086 de 467,086 así, medido el
        -- 2026-12-19): la liga usa su índice único (tenant_id, uuid) sin funciones encima.
        uuid        char(36)     NOT NULL,
        created_at  timestamptz  NOT NULL DEFAULT now(),
        created_by  varchar(80)  NOT NULL,
        updated_at  timestamptz  NOT NULL DEFAULT now(),
        updated_by  varchar(80)  NOT NULL,
        PRIMARY KEY (tenant_id, id),
        CONSTRAINT ${T}_un_cfdi_un_pedido UNIQUE (tenant_id, uuid),
        CONSTRAINT ${T}_uuid_chk CHECK (uuid ~ '^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$'),
        CONSTRAINT ${T}_dueno_chk CHECK (btrim(created_by) <> '' AND btrim(updated_by) <> ''),
        CONSTRAINT fk_${T}_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants (id) ON DELETE RESTRICT,
        CONSTRAINT fk_${T}_pedido FOREIGN KEY (tenant_id, pedido_id)
          REFERENCES commercial.pos_factura_pedidos (tenant_id, id) ON DELETE RESTRICT
      )`);
    await knex.raw(`COMMENT ON TABLE commercial.${T} IS
      '[PDV.VAL] R2 Folio fiscal (UUID) con que la sucursal facturó un pedido del QR. Sólo se inserta; el estado lo deriva la Suite contra fiscal.cfdis.'`);
  }
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${T}_pedido ON commercial.${T} (tenant_id, pedido_id, created_at DESC)`);

  await knex.raw(`ALTER TABLE commercial.${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON commercial.${T}`);
  await knex.raw(`
    CREATE POLICY tenant_isolation ON commercial.${T}
      USING (tenant_id = public.current_tenant_id())
      WITH CHECK (tenant_id = public.current_tenant_id())`);
  await knex.raw(`REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON commercial.${T} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT ON commercial.${T} TO app_runtime`);
  const { rows: [p] } = await knex.raw(`
    SELECT has_table_privilege('app_runtime', 'commercial.${T}', 'SELECT') AS sel,
           has_table_privilege('app_runtime', 'commercial.${T}', 'INSERT') AS ins,
           has_table_privilege('app_runtime', 'commercial.${T}', 'UPDATE') AS upd,
           has_table_privilege('app_runtime', 'commercial.${T}', 'DELETE') AS del,
           has_table_privilege('app_runtime', 'fiscal.cfdis', 'SELECT') AS testigo`);
  if (!p.sel || !p.ins || p.upd || p.del) throw new Error(`${TAG} los permisos de app_runtime en ${T} no quedaron en leer e insertar: ${JSON.stringify(p)}`);
  if (!p.testigo) throw new Error(`${TAG} app_runtime no lee fiscal.cfdis: la bandeja no podría confirmar ningún folio`);
  console.log(`${TAG} ${T} lista (leer e insertar), y app_runtime lee el testigo fiscal.cfdis.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, sólo si nadie ha dado un folio (no se borra un acto asentado). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasTable(T))) return;
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${T}`);
  if (rows[0].n > 0) throw new Error(`${TAG} hay ${rows[0].n} folios dados: no se borran (regla 5).`);
  await knex.raw(`DROP TABLE commercial.${T}`);
};
