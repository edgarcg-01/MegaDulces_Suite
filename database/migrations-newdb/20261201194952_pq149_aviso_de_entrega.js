'use strict';
/**
 * `[PQ.149]` C1 — **El aviso de entrega: la factura del proveedor, ligada renglón por renglón a sus OC, y lo que
 * eso deja EN CAMINO.** Compromete cantidades en la Suite; NO escribe en Kepler.
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_PROVEEDOR_AVISO_DE_ENTREGA.md` §4 y §3 punto 15. Con DP6 y DP8 un aviso es
 * UNA factura y será UN vale `X-A-37`; la cita (el camión, `[PQ.156]`) los agrupa después y no vive aquí.
 *
 *  1. **`commercial.supplier_delivery_notices`** — el aviso. Apunta a su factura en `fiscal.cfdis` con llave foránea
 *     por tenant: emisor, receptor, serie, folio, fecha, total y estatus SAT se LEEN de ahí, no se copian (regla 2).
 *     Una factura, un aviso vivo: el índice único parcial es el «UUID no usado en otro aviso» del §4.2. Cancelar no
 *     borra: cambia el estado, con motivo, quién y cuándo.
 *  2. **`commercial.supplier_delivery_notice_lines`** — cada concepto de la factura, por su posición en el XML, con
 *     su liga a un renglón de OC (`oc_subtipo`, `oc_folio`, `oc_renglon`; la sucursal es la del aviso) y la cantidad
 *     que COMPROMETE en la unidad de la OC. Lo que trae el XML (código, descripción, cantidad, importe) no se copia:
 *     un CFDI timbrado no cambia. Sí se guarda la DECISIÓN y su foto: el producto, el factor, la escala, el precio de
 *     la OC (una OC se puede editar después, `[PQ.160]`), lo pendiente de ese renglón al decidir (sin él, un
 *     «cuadra» no dice si la cantidad cabía ni explica un «excede»), el estado y si la liga fue la propuesta o la
 *     cambió la persona. Inmutable: `app_runtime` sólo lee e inserta.
 *  3. **`commercial.v_supplier_delivery_in_transit`** — lo en camino por renglón de OC: la suma de lo que comprometen
 *     los avisos confirmados. Si un renglón ligado no trae cantidad (escala sin decidir), `in_transit_quantity` es
 *     NULL y se dice cuántos: nunca se suma como cero (regla 11).
 *
 * Los estados y sus grupos salen de `libs/contracts/src/http/supplier-delivery-notice.contract.ts`; la prueba
 * `database/tests/test-newdb-pq149-aviso.js` compara las listas del contrato contra estos CHECK.
 *
 * ── Lo medido antes (pg-prod, sólo lectura, 2026-12-01) ──────────────────────────────────────────────────────────
 *  · Facturas recibidas de proveedor (tipo I) de 60 días en `fiscal.cfdis`: 2,333, y las 2,333 con su XML (de ahí
 *    salen los conceptos). `conceptos_count` sólo viene lleno en 718: no sirve para contarlos. Estatus SAT: 2,222
 *    vigentes, 96 desconocidos, 14 cancelados (la API valida el estatus; no se fija aquí).
 *  · Ningún código de producción borra de `fiscal.cfdis` (sólo las pruebas, sus propias filas): la llave foránea
 *    no frena ningún camino de hoy.
 *  · Ninguna tabla de la Suite guarda un aviso ni lo comprometido por una factura antes del vale.
 *
 * RLS forzado por tenant en las dos tablas. Los privilegios por defecto de `commercial` dan DELETE a `app_runtime`
 * (PQ.3.5): aquí se revoca TODO y se da sólo lo necesario; el UPDATE del aviso es por COLUMNA (lo de cancelar).
 * Crear la llave foránea toma un candado breve sobre `fiscal.cfdis`: `lock_timeout` de 5 s.
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[PQ.149]';
const N = 'commercial.supplier_delivery_notices';
const L = 'commercial.supplier_delivery_notice_lines';
const V = 'commercial.v_supplier_delivery_in_transit';

/** Las listas del contrato, repetidas aquí porque una migración no importa TypeScript; la prueba de base las compara. */
const ESTADOS_AVISO = ['confirmado', 'cancelado'];
const LIGADOS = ['cuadra', 'precio_distinto', 'excede_pendiente'];
const SIN_CANTIDAD = ['sin_precio', 'otra_escala_sin_factor', 'otra_escala_ambigua'];
const SIN_LIGA = ['sin_codigo', 'sin_equivalencia', 'equivalencia_inestable', 'equivalencia_posterior', 'factor_inestable', 'sin_oc'];
const LADOS_ESCALA = ['misma', 'oc_en_unidad_mayor', 'aplicacion_en_unidad_mayor'];
const COMPARACIONES = ['igual', 'sube', 'baja'];
const LIGADO_POR = ['propuesta', 'persona'];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

/** Un CHECK con nombre, reemplazable (DROP + ADD): correr la migración otra vez deja la versión de este archivo. */
async function check(knex, tabla, nombre, expr) {
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. El aviso ──────────────────────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('supplier_delivery_notices'))) {
    await knex.raw(`
      CREATE TABLE ${N} (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id      uuid NOT NULL,
        sucursal       text NOT NULL,
        supplier_code  text NOT NULL,
        cfdi_id        uuid NOT NULL,
        status         text NOT NULL DEFAULT 'confirmado',
        cancel_reason  text,
        cancelled_at   timestamptz,
        cancelled_by   text,
        created_at     timestamptz NOT NULL DEFAULT now(),
        created_by     text NOT NULL,
        updated_at     timestamptz NOT NULL DEFAULT now(),
        updated_by     text,
        CONSTRAINT supplier_delivery_notices_tenant_id_uq UNIQUE (tenant_id, id),
        CONSTRAINT supplier_delivery_notices_cfdi_fk FOREIGN KEY (tenant_id, cfdi_id) REFERENCES fiscal.cfdis (tenant_id, id)
      )`);
  }
  await check(knex, N, 'supplier_delivery_notices_sucursal_chk', `sucursal ~ '^[0-9]{2}$'`);
  await check(knex, N, 'supplier_delivery_notices_proveedor_chk', `btrim(supplier_code) <> '' AND btrim(created_by) <> ''`);
  await check(knex, N, 'supplier_delivery_notices_status_chk', `status IN (${lista(ESTADOS_AVISO)})`);
  // Cancelado ⇔ motivo, cuándo y quién, los tres; el motivo, de verdad (el mismo piso de 10 letras que PQ.110).
  // COALESCE(…, false): un CHECK que da NULL deja pasar la fila (la trampa de PQ.3.2).
  await check(knex, N, 'supplier_delivery_notices_cancelacion_chk', `COALESCE(
      (status = 'cancelado') = (cancel_reason IS NOT NULL)
      AND num_nulls(cancel_reason, cancelled_at, cancelled_by) IN (0, 3)
      AND (cancel_reason IS NULL OR length(btrim(cancel_reason)) >= 10), false)`);
  // Una factura, un aviso vivo («UUID no usado en otro aviso», §4.2). Cancelarlo la libera para otro.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_supplier_delivery_notices_factura_viva
                    ON ${N} (tenant_id, cfdi_id) WHERE status = 'confirmado'`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_supplier_delivery_notices_proveedor
                    ON ${N} (tenant_id, sucursal, supplier_code, created_at DESC)`);

  // ── 2. Sus renglones ─────────────────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('supplier_delivery_notice_lines'))) {
    await knex.raw(`
      CREATE TABLE ${L} (
        id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id         uuid NOT NULL,
        notice_id         uuid NOT NULL,
        concept_index     integer NOT NULL,
        sku               text,
        kepler_factor     numeric(18,6),
        oc_subtipo        text,
        oc_folio          text,
        oc_renglon        integer,
        oc_price          numeric(16,6),
        oc_quantity       numeric(18,6),
        oc_pending_before numeric(18,6),
        scale_side        text,
        scale_factor      numeric(18,6),
        price_comparison  text,
        line_state        text NOT NULL,
        linked_by         text NOT NULL,
        created_at        timestamptz NOT NULL DEFAULT now(),
        created_by        text NOT NULL,
        CONSTRAINT supplier_delivery_notice_lines_aviso_fk
          FOREIGN KEY (tenant_id, notice_id) REFERENCES ${N} (tenant_id, id),
        CONSTRAINT supplier_delivery_notice_lines_concepto_uq UNIQUE (notice_id, concept_index)
      )`);
  }
  const ck = (nombre, expr) => check(knex, L, `supplier_delivery_notice_lines_${nombre}`, expr);
  await ck('concepto_chk', `concept_index >= 1 AND btrim(created_by) <> ''`);
  await ck('estado_chk', `line_state IN (${lista([...LIGADOS, ...SIN_CANTIDAD, ...SIN_LIGA])})`);
  await ck('ligado_chk', `linked_by IN (${lista(LIGADO_POR)})`);
  await ck('escala_chk', `scale_side IS NULL OR scale_side IN (${lista(LADOS_ESCALA)})`);
  await ck('comparacion_chk', `price_comparison IS NULL OR price_comparison IN (${lista(COMPARACIONES)})`);
  // La liga a la OC va completa o no va; y sin textos vacíos.
  await ck('liga_chk', `COALESCE(num_nulls(oc_subtipo, oc_folio, oc_renglon) IN (0, 3)
      AND (oc_folio IS NULL OR (btrim(oc_subtipo) <> '' AND btrim(oc_folio) <> '' AND oc_renglon > 0))
      AND (sku IS NULL OR btrim(sku) <> ''), false)`);
  await ck('cifras_chk', `COALESCE((kepler_factor IS NULL OR kepler_factor > 0) AND (oc_price IS NULL OR oc_price > 0)
      AND (oc_quantity IS NULL OR oc_quantity > 0), false)`);
  // Escala: van juntos lado y factor; «misma» es factor 1 y las otras, mayor que 1 (como elegirEscala).
  await ck('factor_escala_chk', `COALESCE((scale_side IS NULL) = (scale_factor IS NULL)
      AND (scale_side IS NULL OR (scale_side = 'misma') = (scale_factor = 1))
      AND (scale_factor IS NULL OR scale_factor >= 1), false)`);
  // El estado, coherente con lo que guarda (los tres grupos del contrato):
  //  · ligado: OC, producto, factor, precio de la OC, cantidad comprometida, escala y comparación; «precio_distinto»
  //    ⇔ la comparación no es «igual» (cuadra y excede_pendiente se comparan iguales: el precio se revisa primero);
  //  · sin cantidad: OC, producto y factor, pero NI cantidad NI escala NI comparación (el precio puede faltar: sin_precio);
  //  · sin liga: ni OC, ni precio de OC, ni cantidad, ni escala, ni comparación, ni pendiente.
  //  (Con liga, lo pendiente puede faltar —no medido— o ser negativo —llegó de más—.)
  await ck('coherencia_chk', `COALESCE(CASE
      WHEN line_state IN (${lista(LIGADOS)}) THEN
        num_nulls(oc_folio, sku, kepler_factor, oc_price, oc_quantity, scale_side, price_comparison) = 0
        AND (line_state = 'precio_distinto') = (price_comparison <> 'igual')
      WHEN line_state IN (${lista(SIN_CANTIDAD)}) THEN
        num_nulls(oc_folio, sku, kepler_factor) = 0 AND num_nonnulls(oc_quantity, scale_side, price_comparison) = 0
      ELSE
        num_nonnulls(oc_folio, oc_price, oc_quantity, scale_side, price_comparison, oc_pending_before) = 0
    END, false)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_supplier_delivery_notice_lines_oc
                    ON ${L} (tenant_id, oc_folio, oc_subtipo, oc_renglon) WHERE oc_folio IS NOT NULL`);

  // ── 3. Lo en camino, derivado ────────────────────────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE OR REPLACE VIEW ${V} WITH (security_invoker = true) AS
    SELECT n.tenant_id,
           n.sucursal,
           l.oc_subtipo,
           l.oc_folio,
           l.oc_renglon,
           -- NULL si algún renglón ligado no trae cantidad: lo en camino NO se sabe, no es la suma de lo que sí.
           CASE WHEN count(*) FILTER (WHERE l.oc_quantity IS NULL) = 0 THEN sum(l.oc_quantity) END AS in_transit_quantity,
           count(*) FILTER (WHERE l.oc_quantity IS NULL)::int AS unmeasured_lines,
           count(DISTINCT n.id)::int AS notice_count
      FROM ${L} l
      JOIN ${N} n ON n.tenant_id = l.tenant_id AND n.id = l.notice_id
     WHERE n.status = 'confirmado' AND l.oc_folio IS NOT NULL
     GROUP BY n.tenant_id, n.sucursal, l.oc_subtipo, l.oc_folio, l.oc_renglon`);

  // ── RLS y privilegios ────────────────────────────────────────────────────────────────────────────────────────
  for (const [t, nombre] of [[N, 'supplier_delivery_notices'], [L, 'supplier_delivery_notice_lines']]) {
    await knex.raw(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE ${t} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'commercial'
                         AND tablename = '${nombre}' AND policyname = 'tenant_isolation') THEN
          CREATE POLICY tenant_isolation ON ${t}
            USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
        END IF;
      END $$`);
  }
  await knex.raw(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
        -- Los privilegios POR DEFECTO de commercial dan también UPDATE y DELETE (PQ.3.5): se quita todo y se da lo justo.
        -- (REVOKE ALL quita también los de columna: correr otra vez deja exactamente lo de abajo.)
        REVOKE ALL ON ${N}, ${L}, ${V} FROM app_runtime;
        GRANT SELECT, INSERT ON ${N}, ${L} TO app_runtime;
        GRANT SELECT ON ${V} TO app_runtime;
        -- Del aviso sólo se cambia lo de cancelar; la factura, la sucursal y el proveedor quedan como se confirmaron.
        GRANT UPDATE (status, cancel_reason, cancelled_at, cancelled_by, updated_at, updated_by) ON ${N} TO app_runtime;
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
        GRANT SELECT ON ${N}, ${L}, ${V} TO dev_ro;
      END IF;
    END $$`);

  await knex.raw(`COMMENT ON TABLE ${N} IS
    '[PQ.149] El aviso de entrega: UNA factura del proveedor (fiscal.cfdis, sin copiarla) ligada a renglones de sus OC; será UN vale X-A-37 (DP6/DP8). Compromete cantidades en la Suite, no escribe en Kepler. Un aviso vivo por factura; cancelar no borra.'`);
  await knex.raw(`COMMENT ON TABLE ${L} IS
    '[PQ.149] Cada concepto de la factura (concept_index = su posición en el XML, desde 1) con su liga a un renglón de OC y la cantidad que compromete en la unidad de la OC (oc_quantity). Guarda la decisión y su foto (producto, factor, escala, precio de la OC sin impuestos, estado, propuesta o persona); lo que trae el XML no se copia. Inmutable.'`);
  await knex.raw(`COMMENT ON COLUMN ${L}.oc_price IS 'Precio pactado por la unidad de la OC, SIN impuestos (kdm2.c12), al confirmar.'`);
  await knex.raw(`COMMENT ON COLUMN ${L}.kepler_factor IS 'Unidades de Kepler por unidad facturada (factor_kepler de PQ.148, o el que puso la persona).'`);
  await knex.raw(`COMMENT ON COLUMN ${L}.oc_pending_before IS 'Lo pendiente del renglón de OC (en su unidad, ya sin lo en camino) al decidir este concepto. NULL = no medido o sin liga; negativo = llegó de más.'`);
  await knex.raw(`COMMENT ON VIEW ${V} IS
    '[PQ.149] Lo en camino por renglón de OC (en su unidad): la suma de lo que comprometen los avisos confirmados. in_transit_quantity es NULL si algún renglón ligado no trae cantidad (unmeasured_lines dice cuántos): no se suma como cero.'`);

  const { rows: [n] } = await knex.raw(`SELECT (SELECT count(*) FROM ${N})::int AS avisos, (SELECT count(*) FROM ${L})::int AS renglones`);
  console.log(`  ${TAG} ${N}: ${n.avisos} aviso(s) · ${L}: ${n.renglones} renglón(es) · ${V} creada`);
};

/**
 * Deshace lo que hizo el `up` sin borrar avisos (regla 5): la vista se quita siempre; cada tabla, sólo vacía (con
 * renglones primero, porque apuntan al aviso). Con filas se conserva y se dice.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP VIEW IF EXISTS ${V}`);
  for (const t of [L, N]) {
    const [esquema, nombre] = t.split('.');
    if (!(await knex.schema.withSchema(esquema).hasTable(nombre))) continue;
    const { rows: [r] } = await knex.raw(`SELECT count(*)::int AS n FROM ${t}`);
    if (r.n === 0) await knex.raw(`DROP TABLE ${t}`);
    else { console.log(`  ${TAG} ${t} tiene ${r.n} fila(s): se conserva`); return; }
  }
};
