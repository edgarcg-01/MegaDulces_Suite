'use strict';
/**
 * `[MCP.79]` R2 — La vendedora dice CÓMO le pagó cada cliente al entregar: además del efectivo y la
 * transferencia (columnas de MCP.6), tarjeta, venta a crédito y cheque. Es lo que la cajera cuenta
 * al liquidar (R1, `20261223001905`): así la caja ve qué se declaró por medio y la vendedora su hoja.
 *
 * ── Lo medido antes ─────────────────────────────────────────────────────────────────────────
 *  · NO MEDIDO en prod: la columna nace NULL y sin default, así que ninguna fila que ya existe choca
 *    con el CHECK (NULL = «sólo efectivo y transferencia», que es lo que esas filas declararon).
 *
 * ── Qué hace ────────────────────────────────────────────────────────────────────────────────
 *  1. `commercial.load_guide_orders.declared_media` jsonb NULL — `{ tarjeta?, creditos?, cheques? }`
 *     en pesos. La transferencia NO va aquí: tiene su columna y su referencia (MCP.6). Los retiros
 *     no los declara la vendedora (son de la caja).
 *  2. CHECK `load_guide_orders_medios_ck`: objeto con sólo esas llaves, cada valor un número ≥ 0, y
 *     sólo en un renglón entregado.
 *  3. Devoluciones (MCP.72): `presale_returns.collected` admite `otro_medio` — un pedido pagado con
 *     tarjeta o cheque (la venta a crédito no es cobro: queda `sin_cobrar`). Sin esto se leería «el cliente no ha pagado» y la regla de MCP.72 sólo
 *     frenaría la devolución en efectivo por casualidad.
 *
 * Idempotente: `hasColumn`, y el CHECK se quita antes de ponerse.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'commercial.load_guide_orders';
const MEDIOS = ['tarjeta', 'creditos', 'cheques'];
const CK = 'load_guide_orders_medios_ck';
const DEV = 'commercial.presale_returns';
const DEV_CK = 'presale_returns_collected_ck';
const COBROS_ANTES = ['efectivo', 'transferencia', 'mixto', 'sin_cobrar', 'sin_dato'];
const enLista = (xs) => xs.map((x) => `'${x}'`).join(',');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasColumn('load_guide_orders', 'declared_media'))) {
    await knex.raw(`ALTER TABLE ${T} ADD COLUMN declared_media jsonb`);
  }
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${CK}`);
  // El `?` del jsonpath va escapado (`\\?`): sin escape knex.raw lo toma por un parámetro (GOTCHAS §5).
  // COALESCE: un CHECK que da NULL PASA. Sin él, un objeto raro se colaría.
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${CK} CHECK (
    declared_media IS NULL
    OR COALESCE(
         status = 'entregado'
         AND jsonb_typeof(declared_media) = 'object'
         AND (declared_media - ARRAY[${MEDIOS.map((m) => `'${m}'`).join(', ')}]::text[]) = '{}'::jsonb
         AND NOT jsonb_path_exists(declared_media, '$.* \\? (@.type() != "number" || @ < 0)'),
       false))`);
  if (await knex.schema.withSchema('commercial').hasTable('presale_returns')) {
    await knex.raw(`ALTER TABLE ${DEV} DROP CONSTRAINT IF EXISTS ${DEV_CK}`);
    await knex.raw(`ALTER TABLE ${DEV} ADD CONSTRAINT ${DEV_CK} CHECK (collected IN (${enLista([...COBROS_ANTES, 'otro_medio'])}))`);
  }
  await knex.raw(`COMMENT ON COLUMN ${T}.declared_media IS
    'MCP.79 R2 — lo que la vendedora declaró al entregar además de efectivo y transferencia: tarjeta, creditos (venta a crédito con nota firmada), cheques. NULL = sólo efectivo y transferencia.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`. Se niega si ya hay entregas con medios: borrarlas pierde lo cobrado. */
exports.down = async function down(knex) {
  if (await knex.schema.withSchema('commercial').hasColumn('load_guide_orders', 'declared_media')) {
    const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${T} WHERE declared_media IS NOT NULL`);
    if (rows[0].n > 0) throw new Error(`[MCP.79] ${rows[0].n} entrega(s) ya declararon medios: bajar la migración perdería lo cobrado.`);
  }
  if (await knex.schema.withSchema('commercial').hasTable('presale_returns')) {
    const { rows: d } = await knex.raw(`SELECT count(*)::int AS n FROM ${DEV} WHERE collected = 'otro_medio'`);
    if (d[0].n > 0) throw new Error(`[MCP.79] ${d[0].n} devolución(es) son de pedidos pagados con otro medio: bajar la migración las dejaría fuera del CHECK.`);
    await knex.raw(`ALTER TABLE ${DEV} DROP CONSTRAINT IF EXISTS ${DEV_CK}`);
    await knex.raw(`ALTER TABLE ${DEV} ADD CONSTRAINT ${DEV_CK} CHECK (collected IN (${enLista(COBROS_ANTES)}))`);
  }
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${CK}`);
  await knex.raw(`ALTER TABLE ${T} DROP COLUMN IF EXISTS declared_media`);
};
