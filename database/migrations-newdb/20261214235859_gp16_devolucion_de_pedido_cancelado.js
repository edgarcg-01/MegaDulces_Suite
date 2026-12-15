'use strict';
/**
 * `[GP.16]` — La devolución de un pedido cancelado a medio camino (FASE_GP D25; absorbe GP.4.3).
 *
 * Kepler cancela un `U-D-40` con `kdm1.c43 = 'C'`, deja el importe en $0 y BORRA sus renglones, pero no cambia
 * `c11` (FASE_GP_PLAN §2.1 punto 8; GP.10.0 lo lee con `estatusVigenteSql`). Si para entonces el pedido ya estaba
 * en el piso (surtido, en carreta, checado con etiquetas, en una posición de embarque o subiendo a una unidad),
 * la mercancía se queda ahí sin que nadie la regrese. Esto es el documento que la regresa.
 *
 * Los renglones de la devolución NO se pueden derivar de Kepler (los borró al cancelar): salen de lo que la Suite
 * registró del piso (`wave_allocations`, `wave_lines`, `order_check_lines`), congelados al abrir. Es dato propio
 * de piso, como `cart_occupations` y `staging_placements` (regla 1: tabla propia para dato propio).
 *
 * ── Lo que garantiza la BASE ────────────────────────────────────────────────────────────────
 *  · `commercial.order_returns`: una devolución viva por pedido (índice único por `order_id`): abrirla dos veces
 *    no crea dos (ley 6). Máquina de estados `abierta → cerrada` (ley 3): cerrar exige quién/cuándo; retirar las
 *    etiquetas, también quién/cuándo. Una devolución cerrada ya no se edita (trigger).
 *  · `commercial.order_return_lines`: un renglón por producto; resolverlo es `regresado` o `faltante` (éste con
 *    nota), con quién/cuándo, o nada. Mientras la devolución está abierta se puede deshacer (ley 13); cerrada, no.
 *  · El pedido de Kepler viaja con su llave y el `order_id` derivado (mismo CHECK que `wave_orders` y
 *    `cart_occupations`): no hay dos formas de nombrar un pedido de Kepler.
 *  · Liberar la carreta y la posición por una devolución dice el motivo: `cart_occupations.release_reason` y
 *    `staging_placements.moved_reason` aceptan `devuelto` (se ensancha el CHECK; lo demás no cambia).
 *  · Sin DELETE para `app_runtime` y RLS forzado (ley 8).
 *
 * ⛔ Nada de esto escribe en Kepler.
 *
 * ── Lo medido antes ─────────────────────────────────────────────────────────────────────────
 *  · Prod: 180 `U-D-40` cancelados en 30 días (5.4 %); 70 de 94 «en SURTIDO» estaban cancelados (FASE_GP_PLAN §2.1,
 *    medido el 2026-11-13). Cuántos tenían trabajo en piso de la Suite: NO MEDIDO (sin conexión a prod desde esta
 *    sesión; GP.11/14/15 casi no tienen uso real todavía).
 *
 * Tablas nuevas: sin caminos de inserción previos. Compatible con la API desplegada (no las conoce). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const R = 'commercial.order_returns';
const L = 'commercial.order_return_lines';

async function defDe(knex, tabla, nombre) {
  const exists = (await knex.raw('SELECT to_regclass(?) AS r', [tabla])).rows[0].r;
  if (!exists) return null;
  const { rows } = await knex.raw(
    `SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = ?::regclass AND conname = ?`, [tabla, nombre]);
  return rows[0]?.d ?? '';
}

/** Cambia un CHECK por otro (si no está ya); NOT VALID + VALIDATE para no tomar el candado largo. */
async function reemplazarCheck(knex, tabla, nombre, cuerpo, marca) {
  const d = await defDe(knex, tabla, nombre);
  if (d === null || d.includes(marca)) return;
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${cuerpo}) NOT VALID`);
  await knex.raw(`ALTER TABLE ${tabla} VALIDATE CONSTRAINT ${nombre}`);
}

const CART_CK = (motivos) => `coalesce(
      CASE WHEN released_at IS NULL THEN released_by IS NULL AND release_reason IS NULL AND released_by_name IS NULL
           ELSE released_by IS NOT NULL AND released_by_name IS NOT NULL
             AND release_reason IN (${motivos}) AND released_at >= occupied_at
      END, false)`;
const STAGING_CK = (motivos) => `coalesce(
          CASE WHEN moved_at IS NULL THEN moved_reason IS NULL
               ELSE moved_reason IN (${motivos}) AND moved_at >= placed_at END, false)`;

async function rls(knex, tabla, politica) {
  await knex.raw(`ALTER TABLE ${tabla} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${tabla} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${politica} ON ${tabla}`);
  await knex.raw(`CREATE POLICY ${politica} ON ${tabla}
    USING (tenant_id = public.current_tenant_id())
    WITH CHECK (tenant_id = public.current_tenant_id())`);
  // ⛔ El GRANT solo NO quita el DELETE que dan los privilegios por omisión de `commercial` (GP.11.2): explícito.
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${tabla} TO app_runtime`);
  await knex.raw(`REVOKE DELETE, TRUNCATE ON ${tabla} FROM app_runtime`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. La devolución (cabecera) ─────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('order_returns'))) {
    await knex.raw(`
      CREATE TABLE ${R} (
        tenant_id            uuid NOT NULL DEFAULT public.current_tenant_id(),
        id                   uuid NOT NULL DEFAULT gen_random_uuid(),
        warehouse_id         uuid NOT NULL,
        order_id             uuid NOT NULL,
        order_code           varchar(40) NOT NULL,
        kepler_sucursal      varchar(2) NOT NULL,
        kepler_serie         smallint NOT NULL,
        kepler_folio         varchar(10) NOT NULL,
        destino_nombre       varchar(120),
        -- De dónde salieron los renglones: la ola y, si se checó, el checado. Sin FK: son la evidencia del momento.
        wave_id              uuid,
        check_id             uuid,
        -- Lo que se encontró en el piso al abrir (carretas, posiciones, unidad, bultos): evidencia, no se recalcula.
        found                jsonb NOT NULL DEFAULT '{}'::jsonb,
        status               varchar(10) NOT NULL DEFAULT 'abierta',
        opened_at            timestamptz NOT NULL DEFAULT now(),
        opened_by            uuid NOT NULL,
        opened_by_name       varchar(160) NOT NULL,
        labels_removed_at    timestamptz,
        labels_removed_by    uuid,
        labels_removed_by_name varchar(160),
        closed_at            timestamptz,
        closed_by            uuid,
        closed_by_name       varchar(160),
        created_at           timestamptz NOT NULL DEFAULT now(),
        created_by           uuid NOT NULL,
        updated_at           timestamptz NOT NULL DEFAULT now(),
        updated_by           uuid NOT NULL,
        PRIMARY KEY (tenant_id, id),
        CONSTRAINT order_returns_wh_fk FOREIGN KEY (tenant_id, warehouse_id) REFERENCES commercial.warehouses (tenant_id, id),
        CONSTRAINT order_returns_status_ck CHECK (status IN ('abierta', 'cerrada')),
        -- La llave de Kepler y el order_id derivado: la misma expresión que wave_orders y cart_occupations.
        CONSTRAINT order_returns_kepler_id_ck CHECK (
          order_id = md5('kepler/UD40/' || kepler_sucursal || '/' || kepler_serie || '/' || kepler_folio)::uuid),
        -- Retirar etiquetas: los tres juntos o ninguno. ⛔ coalesce: un CHECK en NULL pasa.
        CONSTRAINT order_returns_etiquetas_ck CHECK (coalesce(
          CASE WHEN labels_removed_at IS NULL THEN labels_removed_by IS NULL AND labels_removed_by_name IS NULL
               ELSE labels_removed_by IS NOT NULL AND labels_removed_by_name IS NOT NULL AND labels_removed_at >= opened_at END, false)),
        -- Cerrar: quién y cuándo (la firma de quien lo regresó). Que las etiquetas se hayan retirado lo exige la
        -- regla (sólo si el pedido se etiquetó: un pedido sin checar no tiene etiquetas que retirar).
        CONSTRAINT order_returns_cierre_ck CHECK (coalesce(
          CASE WHEN status = 'abierta' THEN closed_at IS NULL AND closed_by IS NULL AND closed_by_name IS NULL
               ELSE closed_at IS NOT NULL AND closed_by IS NOT NULL AND closed_by_name IS NOT NULL
                 AND closed_at >= opened_at END, false))
      )`);
    // Una devolución por pedido: abrirla otra vez devuelve la misma (ley 6).
    await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_order_returns_pedido ON ${R} (tenant_id, order_id)`);
    await knex.raw(`CREATE INDEX IF NOT EXISTS idx_order_returns_wh_status ON ${R} (tenant_id, warehouse_id, status, opened_at)`);
  }

  // ── 2. Sus renglones ────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('order_return_lines'))) {
    await knex.raw(`
      CREATE TABLE ${L} (
        tenant_id            uuid NOT NULL DEFAULT public.current_tenant_id(),
        id                   uuid NOT NULL DEFAULT gen_random_uuid(),
        return_id            uuid NOT NULL,
        product_id           uuid NOT NULL,
        sku                  varchar(20),
        product_name         varchar(200),
        -- En la unidad BASE del surtido. NULL = no se pudo saber cuánto le tocaba a ESTE pedido (tanda sin reparto):
        -- se regresa lo que haya, y la pantalla lo dice. Nunca 0 inventado (ADR-056).
        qty                  numeric(14,3) CHECK (qty IS NULL OR qty > 0),
        qty_unit             varchar(20),
        -- De dónde lo tomó el surtidor (wave_lines.bin_code): a dónde regresa. NULL = sin lugar registrado.
        bin_code             varchar(40),
        -- De qué registro salió la cantidad: lo checado, lo repartido de la ola o lo levantado de una ola de un pedido.
        qty_source           varchar(12) NOT NULL CHECK (qty_source IN ('checado', 'surtido', 'levantado', 'sin_reparto')),
        outcome              varchar(10),
        note                 varchar(300),
        resolved_at          timestamptz,
        resolved_by          uuid,
        resolved_by_name     varchar(160),
        created_at           timestamptz NOT NULL DEFAULT now(),
        created_by           uuid NOT NULL,
        updated_at           timestamptz NOT NULL DEFAULT now(),
        updated_by           uuid NOT NULL,
        PRIMARY KEY (tenant_id, id),
        CONSTRAINT order_return_lines_return_fk FOREIGN KEY (tenant_id, return_id) REFERENCES ${R} (tenant_id, id),
        -- Resolver es coherente o no es: resultado, quién y cuándo juntos; un faltante lleva nota.
        CONSTRAINT order_return_lines_resuelto_ck CHECK (coalesce(
          CASE WHEN outcome IS NULL THEN resolved_at IS NULL AND resolved_by IS NULL AND resolved_by_name IS NULL
               ELSE outcome IN ('regresado', 'faltante') AND resolved_at IS NOT NULL AND resolved_by IS NOT NULL
                 AND resolved_by_name IS NOT NULL AND (outcome <> 'faltante' OR length(btrim(coalesce(note, ''))) >= 3) END, false))
      )`);
    await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_order_return_lines_producto ON ${L} (tenant_id, return_id, product_id)`);
  }

  // ── 3. Lo asentado no se edita (ley 3): cerrada la devolución, ni ella ni sus renglones cambian ─────────────
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.order_returns_cerrada_no_cambia() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF OLD.status = 'cerrada' THEN
        RAISE EXCEPTION 'La devolución % ya está cerrada: no se edita.', OLD.id USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END $$`);
  await knex.raw(`DROP TRIGGER IF EXISTS trg_order_returns_cerrada ON ${R}`);
  await knex.raw(`CREATE TRIGGER trg_order_returns_cerrada BEFORE UPDATE ON ${R}
    FOR EACH ROW EXECUTE FUNCTION commercial.order_returns_cerrada_no_cambia()`);
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.order_return_lines_abierta() RETURNS trigger
    LANGUAGE plpgsql AS $$
    DECLARE st text;
    BEGIN
      SELECT status INTO st FROM commercial.order_returns WHERE tenant_id = NEW.tenant_id AND id = NEW.return_id;
      IF st IS DISTINCT FROM 'abierta' THEN
        RAISE EXCEPTION 'La devolución no está abierta (%): sus renglones no cambian.', st USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END $$`);
  await knex.raw(`DROP TRIGGER IF EXISTS trg_order_return_lines_abierta ON ${L}`);
  await knex.raw(`CREATE TRIGGER trg_order_return_lines_abierta BEFORE INSERT OR UPDATE ON ${L}
    FOR EACH ROW EXECUTE FUNCTION commercial.order_return_lines_abierta()`);

  await rls(knex, R, 'order_returns_tenant');
  await rls(knex, L, 'order_return_lines_tenant');
  await knex.raw(`COMMENT ON TABLE ${R} IS
    '[GP.16] Devolución de un pedido U-D-40 cancelado en Kepler (c43=C) con trabajo en piso: regresar la mercancía, retirar etiquetas, liberar carreta y posición y cerrar con quien lo regresó (D25). Una por pedido; abierta -> cerrada; cerrada no se edita. Dato propio; nunca se borra. No escribe en Kepler.'`);
  await knex.raw(`COMMENT ON TABLE ${L} IS
    '[GP.16] Renglones de la devolución, congelados al abrir desde lo que registró el piso (Kepler borra los renglones al cancelar). outcome regresado|faltante con quién y cuándo.'`);

  // ── 4. Liberar por devolución dice su motivo ────────────────────────────────────────────────
  await reemplazarCheck(knex, 'commercial.cart_occupations', 'cart_occupations_liberar_ck',
    CART_CK(`'cargado', 'manual', 'deshecho', 'devuelto'`), 'devuelto');
  await reemplazarCheck(knex, 'commercial.staging_placements', 'staging_placements_mover_ck',
    STAGING_CK(`'movido', 'cargado', 'devuelto'`), 'devuelto');

  // ── COMPUERTA: RLS habilitado y forzado ──────────────────────────────────────────────────────
  const { rows } = await knex.raw(`
    SELECT c.relname, c.relrowsecurity AS on, c.relforcerowsecurity AS forced
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'commercial' AND c.relname IN ('order_returns', 'order_return_lines')`);
  if (rows.length !== 2 || rows.some((r) => !r.on || !r.forced)) {
    throw new Error('[GP.16] RLS no quedó habilitado y forzado en order_returns / order_return_lines.');
  }
};

/** Deshace lo que hizo el `up`. Una devolución es trabajo de piso: sólo se deshace vacía. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL row_security = off`);
  for (const [tabla, col, motivo] of [
    ['commercial.cart_occupations', 'release_reason', 'devuelto'],
    ['commercial.staging_placements', 'moved_reason', 'devuelto'],
  ]) {
    if ((await knex.raw('SELECT to_regclass(?) AS r', [tabla])).rows[0].r) {
      const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${tabla} WHERE ${col} = ?`, [motivo]);
      if (rows[0].n > 0) throw new Error(`[GP.16] down abortado: ${tabla} tiene ${rows[0].n} fila(s) liberadas por devolución.`);
    }
  }
  if (await knex.schema.withSchema('commercial').hasTable('order_returns')) {
    const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${R}`);
    if (rows[0].n > 0) throw new Error(`[GP.16] down abortado: ${R} tiene ${rows[0].n} fila(s).`);
  }
  await knex.raw(`DROP TABLE IF EXISTS ${L}`);
  await knex.raw(`DROP TABLE IF EXISTS ${R}`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.order_return_lines_abierta()`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.order_returns_cerrada_no_cambia()`);
  // Los CHECK vuelven a su forma anterior (ya sin filas 'devuelto').
  if (await defDe(knex, 'commercial.cart_occupations', 'cart_occupations_liberar_ck')) {
    await knex.raw(`ALTER TABLE commercial.cart_occupations DROP CONSTRAINT cart_occupations_liberar_ck`);
    await knex.raw(`ALTER TABLE commercial.cart_occupations ADD CONSTRAINT cart_occupations_liberar_ck CHECK (${CART_CK(`'cargado', 'manual', 'deshecho'`)})`);
  }
  if (await defDe(knex, 'commercial.staging_placements', 'staging_placements_mover_ck')) {
    await knex.raw(`ALTER TABLE commercial.staging_placements DROP CONSTRAINT staging_placements_mover_ck`);
    await knex.raw(`ALTER TABLE commercial.staging_placements ADD CONSTRAINT staging_placements_mover_ck CHECK (${STAGING_CK(`'movido', 'cargado'`)})`);
  }
};
