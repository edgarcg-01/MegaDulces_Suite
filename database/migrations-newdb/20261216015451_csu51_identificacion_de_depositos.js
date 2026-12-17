'use strict';
/**
 * `[CSU.51]` R1 — **De quién es cada depósito del banco, dicho por una persona.** Reemplaza al libro del banco en Drive
 * (ficha firmada por Edgar el 2026-12-16: docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_FACTURA_AL_BANCO_2026-11-26.md §17).
 *
 * `finance.bank_deposit_identifications` guarda SÓLO lo que el banco y Kepler no traen: la sucursal y el día de la venta, el
 * cliente, o que no es venta. Lo que la Suite resuelve sola (tarjeta, referencia, documento de Kepler) NO se guarda: se
 * deriva al leer (`depositos-por-identificar/identificacion.ts`).
 *  · Cuelga de `finance.bank_statement_lines.id` y no del movimiento: el renglón de la descarga no cambia de id entre
 *    descargas encimadas.
 *  · Un clic (`act_id`) puede responder varios depósitos a la vez, y un depósito que junta dos días de venta son dos renglones.
 *  · `turno` no es una respuesta: alguien dijo «no es mío» y lo pasó a otra cola.
 *  · ⛔ No se edita: corregir y deshacer anulan (`voided_*`) e insertan. `app_runtime` no borra.
 *  · Los dos índices únicos parciales son el candado de «dos personas en el mismo renglón: gana la primera».
 *
 * Dos categorías nuevas para lo que no es venta y no tenía nombre: `prestamo_recibido` y `otro_abono_del_banco`.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS (ley 8). Aditiva e idempotente: la API desplegada no la lee.
 *
 * @param { import("knex").Knex } knex
 */
const MEGA = '00000000-0000-0000-0000-00000000d01c';
const T = 'finance.bank_deposit_identifications';
const P = 'bank_deposit_identifications';

/** código, nombre, orden. Grupo y dueño, los mismos que ya usa «Pago de crédito». */
const CATEGORIAS = [
  ['prestamo_recibido', 'Préstamo recibido', 182],
  ['otro_abono_del_banco', 'Otro abono del banco', 184],
];

exports.CATEGORIAS = CATEGORIAS;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasTable(P))) {
    await knex.raw(`
      CREATE TABLE ${T} (
        id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id         uuid NOT NULL,
        statement_line_id uuid NOT NULL REFERENCES finance.bank_statement_lines(id),
        act_id            uuid NOT NULL,                  -- el clic: lo comparten sus partes y los depósitos que se eligieron juntos
        part_no           smallint NOT NULL DEFAULT 1,
        kind              text NOT NULL,
        branch            text,                           -- sucursal de Kepler (tienda, o la del cliente)
        sale_date         date,                           -- el día de la VENTA, no el del depósito
        customer_code     text,                           -- kdud.c2 en esa sucursal
        category_code     text,                           -- finance.movement_categories.code
        queue             text,                           -- a qué cola se pasó (sólo 'turno')
        amount            numeric(16,2),                  -- con impuestos; las partes suman el depósito
        note              text,
        created_at        timestamptz NOT NULL DEFAULT now(),
        created_by        uuid,
        created_by_name   text NOT NULL,                  -- quién lo dijo: se lee en la pantalla
        updated_at        timestamptz NOT NULL DEFAULT now(),
        updated_by        uuid,
        voided_at         timestamptz,
        voided_by         uuid,
        voided_by_name    text,
        void_reason       text                            -- corregido | deshecho
      )`);
  }
  // ⛔ Los `IS NOT NULL` no sobran: un CHECK que da NULL pasa.
  const CHECKS = {
    kind_ck: `kind IN ('tienda','cliente','no_es_venta','turno')`,
    tienda_ck: `kind <> 'tienda' OR (branch IS NOT NULL AND branch <> '' AND sale_date IS NOT NULL AND amount IS NOT NULL AND amount > 0
                  AND customer_code IS NULL AND category_code IS NULL AND queue IS NULL)`,
    cliente_ck: `kind <> 'cliente' OR (branch IS NOT NULL AND branch <> '' AND customer_code IS NOT NULL AND customer_code <> '' AND part_no = 1
                  AND sale_date IS NULL AND category_code IS NULL AND queue IS NULL)`,
    no_es_venta_ck: `kind <> 'no_es_venta' OR (category_code IS NOT NULL AND category_code <> '' AND part_no = 1
                  AND branch IS NULL AND sale_date IS NULL AND customer_code IS NULL AND queue IS NULL)`,
    turno_ck: `kind <> 'turno' OR (queue IS NOT NULL AND queue IN ('tiendas','telemarketing','tesoreria') AND part_no = 1
                  AND branch IS NULL AND sale_date IS NULL AND customer_code IS NULL AND category_code IS NULL)`,
    part_ck: `part_no BETWEEN 1 AND 20`,
    void_ck: `voided_at IS NULL OR (voided_by_name IS NOT NULL AND void_reason IS NOT NULL AND void_reason IN ('corregido','deshecho'))`,
  };
  for (const [nombre, regla] of Object.entries(CHECKS)) {
    await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${P}_${nombre}`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${P}_${nombre} CHECK (${regla})`);
  }
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${P}_una_vigente ON ${T} (tenant_id, statement_line_id, part_no) WHERE voided_at IS NULL AND kind <> 'turno'`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${P}_un_turno ON ${T} (tenant_id, statement_line_id) WHERE voided_at IS NULL AND kind = 'turno'`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ${P}_renglon ON ${T} (statement_line_id)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ${P}_persona ON ${T} (tenant_id, created_by, created_at DESC)`);

  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${P}_tenant ON ${T}`);
  await knex.raw(`CREATE POLICY ${P}_tenant ON ${T}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  // Una tabla nueva de finance puede nacer con DELETE por los privilegios por defecto: se quita todo y se da lo que se usa.
  await knex.raw(`REVOKE ALL ON ${T} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${T} TO app_runtime`);
  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN GRANT SELECT ON ${T} TO dev_ro; END IF;
    END $$`);
  await knex.raw(`COMMENT ON TABLE ${T} IS
    '[CSU.51] De quién es cada depósito del banco, dicho por una persona: sucursal y día de venta, cliente, o que no es venta. Sólo lo que el banco y Kepler no traen; lo que la Suite resuelve sola se deriva al leer. No se edita: se anula y se inserta.'`);

  // Las categorías, sólo donde existe el catálogo del tenant (prod, CI, desarrollo).
  await knex.raw(`SET LOCAL app.tenant_id = '${MEGA}'`);
  const hay = (await knex.raw(`SELECT count(*)::int n FROM finance.movement_categories WHERE tenant_id = ?`, [MEGA])).rows[0].n > 0;
  if (!hay) { console.log('  [CSU.51] sin catálogo de categorías del tenant: tabla creada, sin siembra'); return; }
  for (const [code, name, orden] of CATEGORIAS) {
    await knex.raw(`
      INSERT INTO finance.movement_categories (tenant_id, code, name, flow, group_key, kepler_note, sort_order, active, owner_department_code)
      VALUES (?, ?, ?, 'in', 'financiero', '[CSU.51] Lo que entra al banco y no es venta', ?, true,
              (SELECT d.code FROM identity.departments d WHERE d.tenant_id = ? AND d.code = 'tesoreria' AND d.deleted_at IS NULL LIMIT 1))
      ON CONFLICT (tenant_id, code) DO NOTHING`, [MEGA, code, name, orden, MEGA]);
  }
  // Ninguna categoría se queda sin dueño y sin nota (`test-newdb-bank-area-duena`).
  await knex.raw(`
    UPDATE finance.movement_categories SET owner_note = 'Tesorería (no existe el departamento en esta base)'
     WHERE tenant_id = ? AND code = ANY(?::text[]) AND owner_department_code IS NULL AND owner_note IS NULL`,
  [MEGA, CATEGORIAS.map(([c]) => c)]);
};

/** Deshace EXACTAMENTE lo que hizo el `up`. Se niega si ya hay respuestas de personas: no están en ningún otro lado. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (await knex.schema.withSchema('finance').hasTable(P)) {
    await knex.raw(`SET LOCAL app.tenant_id = '${MEGA}'`);
    const n = (await knex.raw(`SELECT count(*)::int n FROM ${T}`)).rows[0].n;
    if (n > 0) throw new Error(`[CSU.51] ${T} tiene ${n} respuestas de personas: no se deshace sin perderlas`);
    await knex.raw(`DROP TABLE ${T}`);
  }
  await knex.raw(`SET LOCAL app.tenant_id = '${MEGA}'`);
  await knex.raw(`
    DELETE FROM finance.movement_categories mc
     WHERE mc.tenant_id = ? AND mc.code = ANY(?::text[])
       AND NOT EXISTS (SELECT 1 FROM finance.bank_movements bm WHERE bm.category_id = mc.id)`, [MEGA, CATEGORIAS.map(([c]) => c)]);
};
