'use strict';
/**
 * `[PQ.193]` R2 — **Cada lectura del vale de traspaso se guarda, y el embarque dice con qué presentación se embarcó.**
 *
 * Anexo T §10.8 (`docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_TRASPASOS.md`), DT17–DT22 validadas por Edgar el 2026-12-13.
 *
 * ── 1. `analytics.erp_shipment_lines` gana dos columnas, AL FINAL ──────────────────────────────────────────────
 * `presentacion` (`kdm2.c55`) y `factor_presentacion` (`kdm2.c58`): la regla del escaneo (`escaneo-con-factor.ts`)
 * suma una caja con el factor del EMBARQUE (DT18), que está en la unidad del renglón (`c9 = c56 × c58`, 100 % medido).
 * Se extiende la vista que ya existe (ley 1: no se copia), con el mismo texto de la migración 20260917180000 (que es la
 * definición viva, leída en prod) más las dos columnas después de `computed_at`: `CREATE OR REPLACE` conserva los
 * GRANT (`app_runtime` y `dev_ro`, lectura) y ninguna vista depende de ésta.
 *
 * ── 2. `commercial.receiving_scans`: una fila por lectura ───────────────────────────────────────────────────────
 * DT22: código, unidad escaneada, factor y de dónde salió, cuántas, el equivalente en la unidad del renglón y si el
 * embarque y la ficha discrepan (DT18). El total del renglón del vale es la suma de sus lecturas vivas (ley 12).
 *  · Deshacer marca `undone_at`/`undone_by`; no se borra (`app_runtime` no tiene DELETE). Como `check_scans` del checado.
 *  · `origen = 'a_mano'`: la cantidad la dio la persona en la unidad del renglón (DT19), factor 1.
 *  · `origen = 'sobrante'`: un producto que el embarque no trae (DT13), en la base de la ficha.
 *  · `client_uuid` único por tenant: reintentar la misma lectura no suma dos veces (ley 6, WMS-REC.19).
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-13) ─────────────────────────────────────────────────────────
 *  · La definición viva de la vista es la de 20260917180000; ACL `app_runtime=r`, `dev_ro=r`; sin dependientes.
 *  · `receiving_scans` no existe; vales de traspaso: 1 abierto y 0 cerrados nunca. La tabla nace vacía.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS forzada, llaves foráneas con el tenant. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const M = '00000000-0000-0000-0000-00000000d01c';
const TABLA = 'receiving_scans';
const ORIGENES = ['embarque', 'unidad_del_renglon', 'ficha', 'a_mano', 'sobrante'];
exports.ORIGENES = ORIGENES;

const money = (col) => `round(coalesce(nullif(regexp_replace(${col}::text,'[^0-9.-]','','g'),'')::numeric,0),2)`;
const txt = (col) => `NULLIF(btrim(${col}::text),'')`;
const num = (col) => `NULLIF(regexp_replace(${col}::text,'[^0-9.-]','','g'),'')::numeric`;

/** La vista de 20260917180000, tal cual; `conPresentacion` agrega las dos columnas al final. */
const vista = (conPresentacion) => `
  CREATE OR REPLACE VIEW analytics.erp_shipment_lines AS
  SELECT
    '${M}'::uuid                                   AS tenant_id,
    l.sucursal,
    l.serie,
    l.folio,
    l.sucursal||'UD41'||lpad(l.serie::text,2,'0')||'-'||l.folio AS folio_digital,
    l.nro_linea,
    l.sku,
    p.id                                           AS product_id,
    COALESCE(p.nombre, l.descripcion)              AS descripcion,
    l.cantidad,
    l.unidad,
    l.precio_unitario,
    l.importe,
    now()                                          AS computed_at${conPresentacion ? `,
    l.presentacion,
    l.factor_presentacion` : ''}
  FROM (
    SELECT
      btrim(k.c1)            AS sucursal,
      (k.c5)::int            AS serie,
      btrim(k.c6::text)      AS folio,
      (k.c7)::int            AS nro_linea,
      ${txt('k.c8')}         AS sku,
      ${txt('k.c10')}        AS descripcion,
      coalesce(k.c9::numeric, 0) AS cantidad,
      ${txt('k.c11')}        AS unidad,
      ${money('k.c12')}      AS precio_unitario,
      ${money('k.c13')}      AS importe${conPresentacion ? `,
      upper(${txt('k.c55')}) AS presentacion,
      ${num('k.c58')}        AS factor_presentacion` : ''}
    FROM kepler_ods.kdm2 k
    WHERE k.c2='U' AND k.c3='D' AND (k.c4)::int=41 AND btrim(k.c1)=btrim(k.sucursal)
      AND ${txt('k.c8')} IS NOT NULL
  ) l
  LEFT JOIN catalog.products p
    ON p.tenant_id='${M}'::uuid AND p.deleted_at IS NULL AND btrim(p.sku)=l.sku
`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. La vista ──
  await knex.raw(vista(true));
  await knex.raw(`COMMENT ON COLUMN analytics.erp_shipment_lines.presentacion IS
    '[PQ.193] kdm2.c55: la presentación con que se embarcó el renglón (CJA, PAQ…).'`);
  await knex.raw(`COMMENT ON COLUMN analytics.erp_shipment_lines.factor_presentacion IS
    '[PQ.193] kdm2.c58: unidades del renglón (unidad) que trae esa presentación; cantidad = c56 × c58. DT18: una caja escaneada suma esto.'`);

  // ── 2. Las lecturas ──
  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) {
    await knex.schema.withSchema('commercial').createTable(TABLA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable().defaultTo(knex.raw('public.current_tenant_id()'));
      t.uuid('session_id').notNullable();
      /** El renglón del vale que sumó. */
      t.uuid('line_id').notNullable();
      /** Lo que se escaneó, tal cual. */
      t.string('code', 64).notNullable();
      t.string('sku', 20).notNullable();
      /** El nombre de la unidad escaneada según la ficha (`CJA`, `PAQ`…); en `a_mano`, la del renglón. */
      t.string('unidad', 20);
      /** El peldaño de la ficha del código (`base`, `dos`, `tres`); null en `a_mano` sin código. */
      t.string('peldano', 4);
      /** Cuántas unidades del renglón trae UNA de lo escaneado. */
      t.decimal('factor', 14, 6).notNullable();
      t.string('origen', 20).notNullable();
      /** Cuántas de lo escaneado (o la cantidad a mano, en la unidad del renglón). */
      t.decimal('qty_units', 14, 3).notNullable();
      /** El equivalente en la unidad del renglón: `round(qty_units × factor, 3)`. Lo que suma. */
      t.decimal('qty_line', 14, 3).notNullable();
      /** La unidad en que suma (`kdm2.c11`, o la base de la ficha en un sobrante). */
      t.string('line_unit', 20);
      /** DT18: el embarque y la ficha no dicen lo mismo de esa presentación. */
      t.boolean('discrepa').notNullable().defaultTo(false);
      /** Llave de reintento del equipo (WMS-REC.19). */
      t.uuid('client_uuid');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('undone_at', { useTz: true });
      t.uuid('undone_by');
    });
  }
  const fk = async (nombre, sql) => {
    await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${nombre}`);
    await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${nombre} ${sql}`);
  };
  await fk(`${TABLA}_session_fk`, 'FOREIGN KEY (tenant_id, session_id) REFERENCES commercial.receiving_sessions (tenant_id, id)');
  await fk(`${TABLA}_line_fk`, 'FOREIGN KEY (tenant_id, line_id) REFERENCES commercial.receiving_lines (tenant_id, id)');
  await fk(`${TABLA}_origen_ck`, `CHECK (origen IN (${ORIGENES.map((o) => `'${o}'`).join(',')}))`);
  await fk(`${TABLA}_peldano_ck`, `CHECK (peldano IS NULL OR peldano IN ('base','dos','tres'))`);
  await fk(`${TABLA}_cantidad_ck`, 'CHECK (factor > 0 AND qty_units > 0 AND qty_line = round(qty_units * factor, 3))');
  // A mano la persona da la cantidad en la unidad del renglón: factor 1, sin peldaño que lo justifique.
  await fk(`${TABLA}_a_mano_ck`, `CHECK (origen <> 'a_mano' OR factor = 1)`);
  // Quien deshace queda escrito, y no hay «deshecho por» sin «cuándo».
  await fk(`${TABLA}_deshacer_ck`, 'CHECK (undone_by IS NULL OR undone_at IS NOT NULL)');

  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${TABLA}_client_uuid ON commercial.${TABLA} (tenant_id, client_uuid) WHERE client_uuid IS NOT NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${TABLA}_session ON commercial.${TABLA} (tenant_id, session_id, created_at)`);
  // Cada lectura recalcula su renglón con la suma de las vivas: sin esto, una lectura secuencial que crece para siempre.
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${TABLA}_line_vivas ON commercial.${TABLA} (line_id) WHERE undone_at IS NULL`);

  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON commercial.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON commercial.${TABLA}
                    USING (tenant_id = public.current_tenant_id())
                    WITH CHECK (tenant_id = public.current_tenant_id())`);
  // Una lectura no se borra: se deshace.
  await knex.raw(`REVOKE ALL ON commercial.${TABLA} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON commercial.${TABLA} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE commercial.${TABLA} IS
    '[PQ.193] Cada lectura del vale de traspaso del Andén (DT22): qué se escaneó, con qué factor y de dónde salió, y su equivalente en la unidad del renglón (kdm2.c11). El renglón recibido es la suma de las lecturas vivas. Deshacer marca undone_at; no se borra.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.${TABLA}`);
  // Postgres no quita columnas con CREATE OR REPLACE: se rehace la vista y se devuelven su comentario y sus GRANT.
  const { rows } = await knex.raw(`SELECT obj_description('analytics.erp_shipment_lines'::regclass, 'pg_class') AS d`);
  await knex.raw('DROP VIEW IF EXISTS analytics.erp_shipment_lines');
  await knex.raw(vista(false));
  if (rows[0]?.d) await knex.raw(`COMMENT ON VIEW analytics.erp_shipment_lines IS '${String(rows[0].d).replace(/'/g, "''")}'`);
  await knex.raw(`GRANT SELECT ON analytics.erp_shipment_lines TO app_runtime`);
  await knex.raw(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
    GRANT SELECT ON analytics.erp_shipment_lines TO dev_ro; END IF; END $$`);
};
