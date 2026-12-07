'use strict';
/**
 * ⭐⭐ `[LE.E2]` — **Cada sucursal tiene su caja en el libro, con un fondo que se puede cambiar
 * sin desplegar.**
 *
 * ── Lo medido contra pg-prod el 2026-12-06 ──────────────────────────────────────────────────
 *
 *   · `cashbook.accounts` tiene 26 cuentas y **ninguna de sucursal**. La única caja física de
 *     pesos es `CAJA_MXN`, sin titular: es la de oficinas.
 *   · `cashbook.drawer_limits` es `(id, tenant_id, amount_minor, set_by, set_by_puesto, …)`:
 *     **no tiene `account_id`**. Guarda UN límite global, no un fondo por caja. Y hoy tiene
 *     **0 filas**.
 *   · El catálogo del ERP (`analytics.v_erp_branch_catalog`, derivada del ODS) trae **9** filas
 *     consistentes: la `00` Cedis Oficinas y las ocho sucursales `01`–`08`.
 *
 * ⛔ **El SQL que el plan v4 §E2 proponía NO corre.** Usaba `holder_kind = 'sucursal'`, y el
 * vocabulario real de `accounts_holder_kind_check` es `ninguno | empleado | ruta | concepto`.
 * Es el mismo defecto que el sexto de `[LE4.E7]`: un CHECK cerrado que el plan no ejerció. Acá
 * se ensancha **a propósito y con su porqué**: una caja de sucursal tiene un titular real, y
 * meterla en `concepto` sería mentir sobre qué es — el ruteo de un hallazgo necesita saber de
 * quién es la caja para encontrarle dueño.
 *
 * ── Por qué las cajas se DERIVAN y no se listan ─────────────────────────────────────────────
 *
 * Las nueve filas salen del catálogo del ERP, no de una lista escrita acá. Una lista a mano se
 * desactualiza en silencio el día que abre la décima sucursal; una derivación no. Es la regla
 * principal del proyecto aplicada a una siembra.
 *
 * ── expand/contract ─────────────────────────────────────────────────────────────────────────
 *
 * `account_id` llega **NULLABLE** y `valid_from` con default. El límite global de hoy es el de
 * `account_id IS NULL`, y el único consumidor lo sigue leyendo igual. Ninguna API desplegada
 * tiene que mandar la columna nueva (regla: una migración no exige lo que el código en prod no
 * manda).
 *
 * ⚠️ **El fondo NO se siembra con un número inventado.** Cuánto efectivo hay hoy en cada
 * sucursal **nadie lo sabe** —está declarado así en el plan v4 §6— y escribir un monto supuesto
 * sería exactamente el defecto que `[LE4.E7]` acaba de arreglar. Las cajas nacen **sin fondo
 * vigente**, que es un estado que la compuerta `check:cajas-con-fondo` ve y nombra. Un hueco
 * declarado, no un cero dibujado.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const ESTRUCTURA = `
-- 1) expand: el fondo deja de ser global y pasa a ser por caja, con vigencia.
ALTER TABLE cashbook.drawer_limits
  ADD COLUMN IF NOT EXISTS account_id uuid REFERENCES cashbook.accounts(id),
  ADD COLUMN IF NOT EXISTS valid_from date NOT NULL DEFAULT current_date;

-- 2) un fondo vigente por caja, y uno solo. El uuid de ceros representa al limite GLOBAL
--    (account_id IS NULL), que es el que ya existia: asi la restriccion lo cubre sin un caso aparte.
CREATE UNIQUE INDEX IF NOT EXISTS ux_drawer_limit_vigente
  ON cashbook.drawer_limits (tenant_id,
                             coalesce(account_id, '00000000-0000-0000-0000-000000000000'::uuid),
                             valid_from);

-- 3) el vocabulario de titular admite la sucursal. Sin esto, el INSERT de abajo viola el CHECK.
ALTER TABLE cashbook.accounts DROP CONSTRAINT IF EXISTS accounts_holder_kind_check;
ALTER TABLE cashbook.accounts ADD CONSTRAINT accounts_holder_kind_check
  CHECK (holder_kind = ANY (ARRAY['ninguno', 'empleado', 'ruta', 'concepto', 'sucursal']));
`;

/** Las cajas salen del catálogo del ERP. Si mañana abre otra sucursal, esto la trae sola. */
const CAJAS = `
INSERT INTO cashbook.accounts
  (tenant_id, code, name, class, currency, tracks_pieces, allows_negative, holder_kind, holder_ref, witness)
SELECT b.tenant_id,
       'CAJA:' || b.suc_code,
       'Caja · ' || b.nombre,
       'fisica', 'MXN',
       true,    -- lleva piezas: su testigo es un arqueo ciego, y un arqueo cuenta billetes
       false,   -- una caja fisica no puede tener saldo negativo (lo exige cashbook_cuenta_fisica_no_negativa)
       'sucursal', b.suc_code,
       'arqueo ciego'
  FROM analytics.v_erp_branch_catalog b
 WHERE b.es_consistente
ON CONFLICT (tenant_id, code) DO NOTHING;
`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── Precondiciones: lo que esta migración da por cierto, lo comprueba ──
  const { rows: [p] } = await knex.raw(`
    SELECT to_regclass('cashbook.accounts')               IS NOT NULL AS hay_cuentas,
           to_regclass('cashbook.drawer_limits')          IS NOT NULL AS hay_limites,
           to_regclass('analytics.v_erp_branch_catalog')  IS NOT NULL AS hay_catalogo`);
  if (!p.hay_cuentas || !p.hay_limites) throw new Error('[LE.E2] falta el esquema cashbook: se aplica después del libro.');
  if (!p.hay_catalogo) throw new Error('[LE.E2] falta analytics.v_erp_branch_catalog: sin catálogo no se derivan las cajas.');

  const { rows: [antes] } = await knex.raw(
    `SELECT count(*)::int AS n FROM cashbook.accounts WHERE holder_kind = 'sucursal'`);

  await knex.raw(`SET LOCAL ROLE cashbook_owner`);
  await knex.raw(ESTRUCTURA);
  await knex.raw(`RESET ROLE`);

  // `accounts` tiene FORCE RLS y su política exige `app.tenant_id`; la siembra va tenant por tenant.
  const { rows: tenants } = await knex.raw(
    `SELECT DISTINCT tenant_id FROM analytics.v_erp_branch_catalog WHERE es_consistente`);
  for (const { tenant_id: t } of tenants) {
    await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
    await knex.raw(CAJAS);
  }
  await knex.raw(`SELECT set_config('app.tenant_id', '', true)`);

  // ⭐ No se declara sembrado: se cuenta contra el catálogo, que es el universo.
  const { rows: [r] } = await knex.raw(`
    SELECT (SELECT count(*)::int FROM analytics.v_erp_branch_catalog WHERE es_consistente) AS esperadas,
           (SELECT count(*)::int FROM cashbook.accounts WHERE holder_kind = 'sucursal')    AS hay`);
  if (r.hay !== r.esperadas) {
    throw new Error(`[LE.E2] el catálogo tiene ${r.esperadas} caja(s) y quedaron ${r.hay}: la siembra no cubrió el universo.`);
  }
  console.log(`[LE.E2] cajas de sucursal: ${antes.n} → ${r.hay} (universo del catálogo: ${r.esperadas}). ` +
    `Ninguna nace con fondo: cuánto efectivo hay hoy en cada una NO está medido, y se declara.`);
};

exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // ⛔ Las cuentas con movimiento NO se borran: un asiento apunta a ellas. Sólo se van las vírgenes.
  const { rows: [v] } = await knex.raw(`
    SELECT count(*)::int AS n FROM cashbook.accounts a
     WHERE a.holder_kind = 'sucursal'
       AND EXISTS (SELECT 1 FROM cashbook.entry_lines l WHERE l.account_id = a.id)`);
  if (v.n > 0) throw new Error(`[LE.E2] ${v.n} caja(s) de sucursal ya tienen asientos: no se revierten.`);

  await knex.raw(`SET LOCAL ROLE cashbook_owner`);
  await knex.raw(`DELETE FROM cashbook.accounts WHERE holder_kind = 'sucursal'`);
  await knex.raw(`ALTER TABLE cashbook.accounts DROP CONSTRAINT IF EXISTS accounts_holder_kind_check`);
  await knex.raw(`ALTER TABLE cashbook.accounts ADD CONSTRAINT accounts_holder_kind_check
    CHECK (holder_kind = ANY (ARRAY['ninguno', 'empleado', 'ruta', 'concepto']))`);
  await knex.raw(`DROP INDEX IF EXISTS cashbook.ux_drawer_limit_vigente`);
  await knex.raw(`ALTER TABLE cashbook.drawer_limits DROP COLUMN IF EXISTS account_id`);
  await knex.raw(`ALTER TABLE cashbook.drawer_limits DROP COLUMN IF EXISTS valid_from`);
  await knex.raw(`RESET ROLE`);
};
