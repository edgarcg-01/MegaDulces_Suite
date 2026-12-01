'use strict';
/**
 * `[ICR.M8b]` — **La cola de racks pasa a leer las ubicaciones REALES.** Edgar, 2026-11-30:
 * *«debemos asignar todo automáticamente para dejar lo menos posible al error humano»*.
 *
 * El conteo físico reparte el trabajo por RACK, y hasta hoy preguntaba por ese rack a
 * `commercial.warehouse_aisles` — un catálogo que escribe `/comercial/inventory/aisles` y que
 * **nadie alimenta desde junio**. El catálogo que la gente SÍ captura, con las etiquetas ya
 * pegadas en los anaqueles, es `commercial.warehouse_bins` (fase UB). Son dos catálogos
 * paralelos del mismo hecho físico, y el conteo quedó enganchado al que está muerto.
 *
 * Esta migración **no copia nada** (regla principal del proyecto): crea una VISTA derivada que
 * agrupa las ubicaciones por rack, y mueve a ella las llaves foráneas que amarraban al catálogo
 * muerto.
 *
 * ── Lo medido antes, en prod y en sólo lectura (2026-11-30) ─────────────────────────────────
 *  · **Yurécuaro: 56 racks** en `warehouse_bins` (324 ubicaciones activas) contra **0** en
 *    `warehouse_aisles`. El conteo del martes habría repartido CERO racks entre sus contadores y
 *    todo habría caído en el montón «sin rack», sin reparto y sin aviso de doble conteo.
 *  · **Padre Hidalgo: 93 racks** (471 ubicaciones) contra las **4** filas de junio.
 *  · `commercial.inventory_count_rack_state`: **0 filas**. La tabla de la cola existe en prod
 *    desde el 2026-11-27 y nunca se usó — el servicio que la llena no tiene controlador.
 *  · `commercial.inventory_count_items.aisle_id`: **0 filas** con valor. Ningún conteo guardó
 *    jamás en qué rack se contó, así que acá no hay historia que preservar.
 *  · `commercial.inventory_count_assignments.aisle_id`: **3 filas**, todas de las pruebas de
 *    junio sobre los 4 pasillos muertos. Se sueltan a NULL (abajo) y se dice cuántas tocó.
 *  · **0 asignaciones de producto** cuelgan de una ubicación sin rack: la vista no deja fuera ni
 *    un producto. CONTROL de que el agrupamiento no pierde trabajo.
 *  · `warehouse_bins` tiene RLS, así que la vista va con `security_invoker = true` — como las 5
 *    vistas de `commercial` que ya existen. Sin eso correría como su dueño y **saltaría el RLS**,
 *    sirviendo racks de otros tenants.
 *
 * ⚠️ `warehouse_aisles` NO se borra: la pantalla `/comercial/inventory/aisles` la sigue
 * escribiendo y el retiro de ese catálogo es una decisión aparte (E10). Esto sólo corta la
 * dependencia del CONTEO.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'commercial.v_warehouse_racks';

/**
 * Un renglón por rack físico: (almacén, zona, pasillo, rack). El `id` es el de la ubicación de
 * menor nivel del rack — determinista y, por ser un `warehouse_bins.id` real, apto para que las
 * llaves foráneas sigan garantizando integridad.
 */
const SQL_VISTA = `
  CREATE OR REPLACE VIEW ${VISTA}
    WITH (security_invoker = true) AS
  SELECT DISTINCT ON (b.warehouse_id, b.zona, b.pasillo, b.rack)
         b.id,
         b.tenant_id,
         b.warehouse_id,
         COALESCE(b.zona, '?') || COALESCE(b.pasillo, '?')
           || lpad(COALESCE(b.rack, 0)::text, 2, '0')                       AS code,
         CASE b.zona WHEN 'T' THEN 'Tienda' WHEN 'B' THEN 'Bodega'
                     ELSE COALESCE(b.zona, 'Sin zona') END
           || ' - Pasillo ' || COALESCE(b.pasillo, '?')
           || ' - Rack '    || COALESCE(b.rack::text, '?')                   AS name,
         min(b.pick_sequence) OVER (
           PARTITION BY b.warehouse_id, b.zona, b.pasillo, b.rack)           AS walk_sequence,
         count(*) OVER (
           PARTITION BY b.warehouse_id, b.zona, b.pasillo, b.rack)           AS niveles,
         true                                                                AS active
    FROM commercial.warehouse_bins b
   WHERE b.active = true
     AND b.rack IS NOT NULL
   ORDER BY b.warehouse_id, b.zona, b.pasillo, b.rack, b.nivel NULLS LAST, b.code
`;

/** Las llaves que amarraban el conteo al catálogo muerto: tabla -> nombre de la constraint. */
const LLAVES = [
  ['commercial.inventory_count_rack_state', 'inventory_count_rack_state_aisle_id_foreign', 'CASCADE'],
  ['commercial.inventory_count_items', 'fk_inv_items_aisle', 'SET NULL'],
  ['commercial.inventory_count_assignments', 'fk_inv_assign_aisle', 'SET NULL'],
];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  await knex.raw(SQL_VISTA);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO dev_ro`);

  const [{ racks }] = (await knex.raw(`SELECT count(*)::int AS racks FROM ${VISTA}`)).rows;
  const [{ viejos }] = (
    await knex.raw(`SELECT count(*)::int AS viejos FROM commercial.warehouse_aisles WHERE active`)
  ).rows;
  console.log(`[ICR.M8b] vista ${VISTA}: ${racks} racks reales (el catálogo viejo tenía ${viejos})`);

  // Lo que apunte al catálogo viejo no satisface la llave nueva. Medido: 3 filas en
  // `assignments` (pruebas de junio), 0 en `items`, 0 en `rack_state`.
  //
  // ⛔ Soltarlas a NULL NO alcanza, y eso tiró el primer intento contra prod (2026-11-30):
  // `commercial_inv_assign_unique` es (tenant, count, aisle, user, rol) **NULLS NOT DISTINCT**,
  // así que ahí un NULL no es un hueco, es un valor. Las 3 huérfanas tienen su GEMELA ya en NULL
  // con el mismo conteo, la misma persona y el mismo rol, y el UPDATE las volvía duplicados
  // exactos: «duplicate key value violates unique constraint». ⭐ Es el MISMO razonamiento que la
  // cola de abajo ya escribía —«chocaría con su índice único, se borra»—: estaba hecho para una
  // tabla y no para la otra.
  //
  // Entonces, en dos pasos: la huérfana que YA tiene gemela sin rack se borra (no se pierde el
  // reparto, la gemela lo conserva); la que no tiene gemela se suelta a NULL y conserva todo.
  {
    const tabla = 'commercial.inventory_count_assignments';
    const { rowCount: gemelas } = await knex.raw(
      `DELETE FROM ${tabla} a
        WHERE a.aisle_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM commercial.warehouse_bins b WHERE b.id = a.aisle_id)
          AND EXISTS (SELECT 1 FROM ${tabla} g
                       WHERE g.id <> a.id AND g.aisle_id IS NULL
                         AND g.tenant_id = a.tenant_id AND g.count_id = a.count_id
                         AND g.user_id IS NOT DISTINCT FROM a.user_id
                         AND g.assignment_role IS NOT DISTINCT FROM a.assignment_role)`,
    );
    console.log(`[ICR.M8b] ${tabla}: ${gemelas} huérfana(s) que duplicaban a una fila sin rack, borradas`);
  }
  // `items` no lleva índice único con el rack adentro y midió 0 filas con pasillo: va derecho.
  for (const tabla of [
    'commercial.inventory_count_assignments',
    'commercial.inventory_count_items',
  ]) {
    const { rowCount } = await knex.raw(
      `UPDATE ${tabla} SET aisle_id = NULL
        WHERE aisle_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM commercial.warehouse_bins b WHERE b.id = aisle_id)`,
    );
    console.log(`[ICR.M8b] ${tabla}: ${rowCount} filas con pasillo muerto soltadas a NULL`);
  }
  // En la cola, una fila huérfana no se suelta a NULL: NULL ya significa el montón «sin rack» y
  // chocaría con su índice único. Se borra — es estado de reparto, no captura.
  const { rowCount: colaBorrada } = await knex.raw(
    `DELETE FROM commercial.inventory_count_rack_state
      WHERE aisle_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM commercial.warehouse_bins b WHERE b.id = aisle_id)`,
  );
  console.log(`[ICR.M8b] filas de cola huérfanas borradas: ${colaBorrada}`);

  for (const [tabla, llave, accion] of LLAVES) {
    const corta = tabla.split('.')[1];
    await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${llave}`);
    await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${corta}_aisle_bin_fk`);
    // El destino es `warehouse_bins`, no la vista: Postgres no admite FK contra una vista, y el
    // `id` de la vista ES un `warehouse_bins.id`, así que la integridad queda igual de amarrada.
    await knex.raw(
      `ALTER TABLE ${tabla}
         ADD CONSTRAINT ${corta}_aisle_bin_fk
         FOREIGN KEY (aisle_id) REFERENCES commercial.warehouse_bins(id) ON DELETE ${accion}`,
    );
  }
  console.log(`[ICR.M8b] ${LLAVES.length} llaves movidas a commercial.warehouse_bins`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ⚠️ El orden importa: lo que apunte a un rack REAL no satisface la llave vieja, así que se
  // limpia ANTES de recrearla o el `ALTER TABLE` falla. No se toca ni una captura: viven en
  // `inventory_count_scan_log` y en las columnas `count_N`, que esta migración nunca mira.
  for (const tabla of [
    'commercial.inventory_count_assignments',
    'commercial.inventory_count_items',
  ]) {
    await knex.raw(
      `UPDATE ${tabla} SET aisle_id = NULL
        WHERE aisle_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM commercial.warehouse_aisles a WHERE a.id = aisle_id)`,
    );
  }
  await knex.raw(
    `DELETE FROM commercial.inventory_count_rack_state
      WHERE aisle_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM commercial.warehouse_aisles a WHERE a.id = aisle_id)`,
  );

  for (const [tabla, llave, accion] of LLAVES) {
    const corta = tabla.split('.')[1];
    await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${corta}_aisle_bin_fk`);
    await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${llave}`);
    await knex.raw(
      `ALTER TABLE ${tabla}
         ADD CONSTRAINT ${llave}
         FOREIGN KEY (aisle_id) REFERENCES commercial.warehouse_aisles(id) ON DELETE ${accion}`,
    );
  }
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
};
