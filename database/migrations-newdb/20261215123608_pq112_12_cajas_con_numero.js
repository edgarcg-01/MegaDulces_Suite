'use strict';
/**
 * `[PQ.112.12]` — **La caja tiene número** (E1 de la recepción por escaneo en CEDIS, anexo R §9b).
 *
 * Tres objetos nuevos, ninguno copia algo de Kepler:
 *
 *  1. `commercial.receiving_boxes` — una fila por caja física etiquetada, con su **número único de 10 dígitos**
 *     (DR21), el producto, las piezas por caja, la caducidad de ESA caja y el día de recepción. Es dato propio de
 *     la Suite: Kepler no sabe que existen cajas (su orden de entrada lleva un renglón por producto, M8).
 *  2. `commercial.receiving_box_events` — lo que le pasa a cada caja (impresa, reimpresa, caducidad corregida,
 *     anulada), con quién, cuándo y por qué (ley 3). Sólo se agrega.
 *  3. `commercial.label_roll_colors` — el color del rollo por **mes de llegada** (DR23), como dato con dueño y
 *     vigencia (ley 5), sembrado con el cartel del andén de CEDIS (foto de Edgar, 2026-12-15).
 *
 * ── Lo medido antes (sólo lectura, pg-prod, 2026-12-15) ─────────────────────────────────────
 *  · El rango del número: el buscador de códigos compara por «formas equivalentes» (rellena con ceros hasta 14,
 *    `codigo-de-barras.contract.ts`). Códigos de Kepler (9 casillas, todas las sucursales) cuyo núcleo sin ceros
 *    mide 10 dígitos, por primer dígito: 1 → 54, 2 → 54, 3 → 45, 4 → 0, 5 → 0, 6 → 9, 7 → 18, 8 → 45, 9 → 54.
 *    ⇒ el rango **4 000 000 001 – 4 999 999 999** no choca con ningún código real (y en UPC el sistema 4 es el
 *    reservado para uso interno de la tienda). El 2 que se dibujó en la maqueta sí chocaba.
 *  · El ancho: un número de 10 dígitos en CODE128C mide 90 módulos; a 3 puntos de 203 dpi por módulo, 33.75 mm,
 *    que cabe en la etiqueta horizontal (44.6 mm útiles, DR23).
 *  · Volumen: CEDIS recibe del orden de 1,500 cajas al día; el rango alcanza para siglos.
 *
 * ── Reglas que la base hace cumplir ─────────────────────────────────────────────────────────
 *  · El número sale de una secuencia y es único; fuera del rango, el CHECK lo rechaza.
 *  · La caja no se borra: se anula (estado + quién, cuándo, por qué). La app sólo puede actualizar la caducidad,
 *    el estado y sus columnas de anulación; el resto queda como se imprimió.
 *  · Los eventos y los colores no los edita la app (REVOKE explícito: las tablas nuevas de `commercial` nacen con
 *    UPDATE y DELETE para `app_runtime` por los privilegios por omisión de `20260526100001`).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT_MEGA_DULCES = '00000000-0000-0000-0000-00000000d01c';

// El cartel del andén: 4 colores que se repiten cada 4 meses (mes de llegada).
const CARTEL = [
  [1, 'verde', '#B9DC7A'], [2, 'rosa', '#F2A7C3'], [3, 'gris', '#B4B4B8'], [4, 'amarillo', '#FFF3A3'],
  [5, 'verde', '#B9DC7A'], [6, 'rosa', '#F2A7C3'], [7, 'gris', '#B4B4B8'], [8, 'amarillo', '#FFF3A3'],
  [9, 'verde', '#B9DC7A'], [10, 'rosa', '#F2A7C3'], [11, 'gris', '#B4B4B8'], [12, 'amarillo', '#FFF3A3'],
];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE SCHEMA IF NOT EXISTS commercial`);

  // ── 1. La secuencia y la caja ────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE SEQUENCE IF NOT EXISTS commercial.receiving_box_number_seq
      AS bigint MINVALUE 4000000001 MAXVALUE 4999999999 START WITH 4000000001 NO CYCLE`);

  if (!(await knex.schema.withSchema('commercial').hasTable('receiving_boxes'))) {
    await knex.raw(`
      CREATE TABLE commercial.receiving_boxes (
        id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id             uuid NOT NULL,
        numero                bigint NOT NULL DEFAULT nextval('commercial.receiving_box_number_seq')
                                CHECK (numero BETWEEN 4000000001 AND 4999999999),
        sucursal              text NOT NULL,
        sku                   text NOT NULL,
        nombre                text,
        unidad                text NOT NULL,
        unidad_base           text NOT NULL,
        uxc                   numeric NOT NULL CHECK (uxc > 0),
        consecutivo           integer NOT NULL CHECK (consecutivo > 0),
        caducidad             date,
        dia_recepcion         date NOT NULL,
        color_rollo           text NOT NULL,
        oc_folio              text,
        vale_folio            text,
        receiving_session_id  uuid,
        estado                text NOT NULL DEFAULT 'vigente' CHECK (estado IN ('vigente', 'anulada')),
        anulada_at            timestamptz,
        anulada_by            text,
        anulada_motivo        text,
        created_by            text,
        created_at            timestamptz NOT NULL DEFAULT now(),
        updated_by            text,
        updated_at            timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT receiving_boxes_anulada_completa CHECK (
          (estado = 'vigente' AND anulada_at IS NULL AND anulada_by IS NULL AND anulada_motivo IS NULL)
          OR (estado = 'anulada' AND anulada_at IS NOT NULL AND anulada_by IS NOT NULL
              AND length(btrim(coalesce(anulada_motivo, ''))) > 0)
        )
      )`);
  }
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_receiving_boxes_numero ON commercial.receiving_boxes (tenant_id, numero)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_receiving_boxes_sesion ON commercial.receiving_boxes (tenant_id, receiving_session_id)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_receiving_boxes_sku ON commercial.receiving_boxes (tenant_id, sucursal, sku, caducidad)`);

  // ── 2. Lo que le pasa a cada caja ────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('receiving_box_events'))) {
    await knex.raw(`
      CREATE TABLE commercial.receiving_box_events (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id   uuid NOT NULL,
        box_id      uuid NOT NULL REFERENCES commercial.receiving_boxes(id),
        evento      text NOT NULL CHECK (evento IN ('impresa', 'reimpresa', 'caducidad_corregida', 'anulada')),
        antes       jsonb,
        despues     jsonb,
        motivo      text,
        created_by  text,
        created_at  timestamptz NOT NULL DEFAULT now()
      )`);
  }
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_receiving_box_events_caja ON commercial.receiving_box_events (tenant_id, box_id, created_at)`);

  // ── 3. El color del rollo por mes de llegada ─────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('label_roll_colors'))) {
    await knex.raw(`
      CREATE TABLE commercial.label_roll_colors (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id      uuid NOT NULL,
        mes            smallint NOT NULL CHECK (mes BETWEEN 1 AND 12),
        color          text NOT NULL CHECK (length(btrim(color)) > 0),
        hex            text NOT NULL CHECK (hex ~ '^#[0-9A-Fa-f]{6}$'),
        vigente_desde  date NOT NULL,
        vigente_hasta  date,
        dueno          text NOT NULL,
        origen         text NOT NULL,
        created_by     text,
        created_at     timestamptz NOT NULL DEFAULT now(),
        CHECK (vigente_hasta IS NULL OR vigente_hasta > vigente_desde)
      )`);
  }
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_label_roll_colors_mes ON commercial.label_roll_colors (tenant_id, mes, vigente_desde)`);

  // Siembra: sólo si el tenant existe (en una base vacía de prueba no hay nada que sembrar) y sólo lo que falte.
  for (const [mes, color, hex] of CARTEL) {
    await knex.raw(
      `INSERT INTO commercial.label_roll_colors (tenant_id, mes, color, hex, vigente_desde, dueno, origen, created_by)
       SELECT t.id, ?, ?, ?, DATE '2026-12-01', 'almacen', 'cartel del anden de CEDIS (foto de Edgar, 2026-12-15)', 'migracion'
         FROM public.tenants t
        WHERE t.id = ?
          AND NOT EXISTS (SELECT 1 FROM commercial.label_roll_colors c
                           WHERE c.tenant_id = t.id AND c.mes = ? AND c.vigente_desde = DATE '2026-12-01')`,
      [mes, color, hex, TENANT_MEGA_DULCES, mes],
    );
  }

  // ── RLS en las tres ──────────────────────────────────────────────────────────────────────
  for (const tabla of ['receiving_boxes', 'receiving_box_events', 'label_roll_colors']) {
    await knex.raw(`ALTER TABLE commercial.${tabla} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE commercial.${tabla} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='commercial' AND tablename='${tabla}' AND policyname='tenant_isolation') THEN
          CREATE POLICY tenant_isolation ON commercial.${tabla}
            USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
        END IF;
      END $$`);
  }

  // ── Permisos de la app ───────────────────────────────────────────────────────────────────
  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        REVOKE UPDATE, DELETE, TRUNCATE ON commercial.receiving_boxes FROM app_runtime;
        GRANT SELECT, INSERT ON commercial.receiving_boxes TO app_runtime;
        GRANT UPDATE (caducidad, estado, anulada_at, anulada_by, anulada_motivo, updated_by, updated_at)
          ON commercial.receiving_boxes TO app_runtime;
        GRANT USAGE ON SEQUENCE commercial.receiving_box_number_seq TO app_runtime;

        REVOKE UPDATE, DELETE, TRUNCATE ON commercial.receiving_box_events FROM app_runtime;
        GRANT SELECT, INSERT ON commercial.receiving_box_events TO app_runtime;

        REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON commercial.label_roll_colors FROM app_runtime;
        GRANT SELECT ON commercial.label_roll_colors TO app_runtime;

        -- La migración se verifica a sí misma: si un privilegio por omisión se cuela, no se aplica.
        IF has_table_privilege('app_runtime', 'commercial.receiving_boxes', 'DELETE')
           OR has_column_privilege('app_runtime', 'commercial.receiving_boxes', 'sku', 'UPDATE')
           OR has_column_privilege('app_runtime', 'commercial.receiving_boxes', 'numero', 'UPDATE')
           OR has_table_privilege('app_runtime', 'commercial.receiving_box_events', 'UPDATE')
           OR has_table_privilege('app_runtime', 'commercial.receiving_box_events', 'DELETE')
           OR has_table_privilege('app_runtime', 'commercial.label_roll_colors', 'INSERT')
           OR has_table_privilege('app_runtime', 'commercial.label_roll_colors', 'UPDATE')
           OR NOT has_column_privilege('app_runtime', 'commercial.receiving_boxes', 'caducidad', 'UPDATE') THEN
          RAISE EXCEPTION '[PQ.112.12] los permisos de app_runtime no quedaron como se pidieron';
        END IF;
      END IF;
    END $$`);

  await knex.raw(`COMMENT ON TABLE commercial.receiving_boxes IS
    '[PQ.112.12] Una fila por caja fisica etiquetada en la recepcion: numero unico de 10 digitos (rango 4000000001-4999999999, sin choque con codigos de Kepler), producto, piezas por caja, caducidad de esa caja y dia de recepcion. No se borra: se anula.'`);
  await knex.raw(`COMMENT ON TABLE commercial.receiving_box_events IS
    '[PQ.112.12] Lo que le pasa a cada caja (impresa, reimpresa, caducidad corregida, anulada), con quien, cuando y por que. Solo se agrega.'`);
  await knex.raw(`COMMENT ON TABLE commercial.label_roll_colors IS
    '[PQ.112.12] Color del rollo de etiquetas por mes de llegada (DR23), dato con dueno (almacen) y vigencia. Sembrado con el cartel del anden de CEDIS.'`);
  console.log('  ✓ [PQ.112.12] receiving_boxes, receiving_box_events y label_roll_colors listas (RLS forzada, permisos verificados)');
};

/** Deshace EXACTAMENTE lo que hizo el `up`: las tres tablas y la secuencia son nuevas. */
exports.down = async function down(knex) {
  await knex.raw(`DROP TABLE IF EXISTS commercial.receiving_box_events`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.receiving_boxes`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.label_roll_colors`);
  await knex.raw(`DROP SEQUENCE IF EXISTS commercial.receiving_box_number_seq`);
};
