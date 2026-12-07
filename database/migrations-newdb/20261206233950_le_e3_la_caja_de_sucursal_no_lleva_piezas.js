'use strict';
/**
 * `[LE.E3]` — **La caja de una sucursal no puede llevar piezas, y una cuenta no se corrige: se
 * cierra y se abre otra.**
 *
 * ── Por qué, medido contra pg-prod el 2026-12-06 ────────────────────────────────────────────
 * `[LE.E2]` (lote 1365, de hoy) sembró las nueve cajas con `tracks_pieces = true`, por simetría con
 * `CAJA_MXN`. Al escribir la regla del gasto apareció que esa simetría **no se sostiene**:
 *
 *  · El armador del libro exige piezas en TODA pierna de una cuenta que las lleva
 *    (`reglas.ts`, `piezasValidas` → `cashbook_cuenta_exige_piezas`), y la base lo vuelve a exigir.
 *  · El gasto que mueve esa caja sale de Kepler (`analytics.bank_movement_legs`, clave `0011`) y
 *    **no trae desglose por denominación**: trae un importe y nada más. Ningún ERP lo trae.
 *
 * O sea que con `tracks_pieces = true` **ninguno de los 1,629 gastos medidos ($16,164,495.38 con
 * impuestos, 1-oct a 6-dic, las 9 sucursales) podría asentarse** sin inventarle un desglose, que es
 * exactamente lo que la regla 11 del proyecto prohíbe. Y una caja mitad con piezas y mitad sin
 * ellas no existe: la conservación de piezas es por cuenta, no por asiento.
 *
 * ⭐ La diferencia real: la Suite **toca** los billetes de la Caja General (la Ventanilla los
 * entrega pieza por pieza) y **no toca** los de una sucursal. El desglose de un arqueo de sucursal
 * sigue viviendo donde se midió —`reconciliation.blind_counts.denominations`— y viaja en el `meta`
 * del asiento; lo que el libro lleva de esa caja es el IMPORTE.
 *
 * ── ⛔ Y por qué NO es un `UPDATE`: lo dijo la base, no yo ───────────────────────────────────
 * El primer intento fue `UPDATE cashbook.accounts SET tracks_pieces = false`. Ensayado contra
 * pg-prod en `BEGIN … ROLLBACK`, la base lo rechazó:
 *
 * ```
 * ERROR:  CASHBOOK_CUENTA_ESTABLE
 * DETALLE: una cuenta no cambia de identidad ni se reabre: se cierra y se abre otra
 * ```
 *
 * `trg_cashbook_cuenta_estable` es `BEFORE DELETE OR UPDATE` y congela `code`, `class`, `currency`,
 * `tracks_pieces`, `allows_negative`, `holder_kind` y `holder_ref`. **Tampoco se puede borrar una
 * cuenta virgen** (comprobado en rollback, hasta como `postgres`). Así que esta migración hace
 * literalmente lo que la base prescribe: **cierra las nueve y abre nueve nuevas**.
 *
 * ⚠️ Efecto colateral que conviene dejar escrito: el `down()` de `[LE.E2]` **no puede correr**, hace
 * `DELETE FROM cashbook.accounts` y el disparador lo rechaza. No se repara acá (una migración
 * aplicada no se edita); queda nombrado para quien lo necesite.
 *
 * ── El código cambia, y se dice por qué ─────────────────────────────────────────────────────
 * `CAJA:0X` queda **quemado**: `cashbook_cuenta_codigo` es único por (tenant, code) y **no es
 * parcial**, así que cerrar no libera el código. Las nuevas son `CAJA_CHICA:0X`, que además se lee
 * mejor: no es la Caja General, es el fondo fijo de la tienda.
 *
 * Idempotente. Las nueve viejas tienen 0 asientos, 0 saldo y 0 saldos por pieza (comprobado acá
 * antes de cerrarlas): cerrarlas no pierde nada.
 *
 * @param { import("knex").Knex } knex
 */

/**
 * ⭐ La forma canónica de una caja chica de sucursal, para la prueba de paridad: `libs/contracts`
 * (`CUENTA.cajaSucursal`) tiene que decir LO MISMO, o `open_account` falla con
 * `cashbook_cuenta_distinta` la primera vez que la regla intente abrirla.
 */
const FORMA_CAJA_SUCURSAL = {
  prefijo: 'CAJA_CHICA:',
  nombre: 'Caja chica · ',
  class: 'fisica',
  currency: 'MXN',
  tracks_pieces: false,
  allows_negative: false,
  holder_kind: 'sucursal',
  witness: 'arqueo ciego',
};

/** Las viejas no se tocan si alguien ya las usó: eso sería perder lo asentado. */
const CONTROL = `
DO $do$
DECLARE v_lineas integer; v_piezas integer; v_saldo integer;
BEGIN
  SELECT count(*) INTO v_lineas FROM cashbook.entry_lines el
    JOIN cashbook.accounts a ON a.id = el.account_id
   WHERE a.holder_kind = 'sucursal' AND a.tracks_pieces;
  SELECT count(*) INTO v_piezas FROM cashbook.account_piece_balances pb
    JOIN cashbook.accounts a ON a.id = pb.account_id
   WHERE a.holder_kind = 'sucursal' AND a.tracks_pieces;
  SELECT count(*) INTO v_saldo FROM cashbook.account_balances b
    JOIN cashbook.accounts a ON a.id = b.account_id
   WHERE a.holder_kind = 'sucursal' AND a.tracks_pieces AND b.balance_minor <> 0;
  IF v_lineas > 0 OR v_piezas > 0 OR v_saldo > 0 THEN
    RAISE EXCEPTION '[LE.E3] las cajas con desglose ya se usaron (% lineas, % saldos de pieza, % con saldo): cerrarlas perderia lo asentado', v_lineas, v_piezas, v_saldo;
  END IF;
END $do$;
`;

const CERRAR = `
UPDATE cashbook.accounts
   SET closed_at = now(),
       witness = 'cerrada por [LE.E3]: nacio con desglose por pieza y el gasto de Kepler no lo trae',
       updated_at = now()
 WHERE holder_kind = 'sucursal' AND tracks_pieces AND closed_at IS NULL;
`;

/** Derivadas del catálogo del ERP, igual que en `[LE.E2]`: no se listan a mano. */
const ABRIR = `
INSERT INTO cashbook.accounts
  (tenant_id, code, name, class, currency, tracks_pieces, allows_negative, holder_kind, holder_ref, witness)
SELECT b.tenant_id, 'CAJA_CHICA:' || b.suc_code, 'Caja chica · ' || b.nombre,
       'fisica', 'MXN', false, false, 'sucursal', b.suc_code, 'arqueo ciego'
  FROM analytics.v_erp_branch_catalog b
 WHERE b.es_consistente
ON CONFLICT (tenant_id, code) DO NOTHING;
`;

/** `open_account` crea el renglón de saldo; una siembra directa tiene que hacerlo también. */
const SALDOS = `
INSERT INTO cashbook.account_balances (account_id, tenant_id, allows_negative)
SELECT a.id, a.tenant_id, a.allows_negative
  FROM cashbook.accounts a
 WHERE a.code LIKE 'CAJA_CHICA:%'
   AND NOT EXISTS (SELECT 1 FROM cashbook.account_balances b WHERE b.account_id = a.id);
`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(CONTROL);

  const { rows: [antes] } = await knex.raw(`
    SELECT (SELECT count(*)::int FROM analytics.v_erp_branch_catalog WHERE es_consistente) AS universo,
           (SELECT count(*)::int FROM cashbook.accounts WHERE code LIKE 'CAJA_CHICA:%') AS chicas,
           (SELECT count(*)::int FROM cashbook.accounts WHERE holder_kind='sucursal' AND tracks_pieces AND closed_at IS NULL) AS por_cerrar`);

  await knex.raw(`SET LOCAL ROLE cashbook_owner`);
  await knex.raw(CERRAR);
  await knex.raw(ABRIR);
  await knex.raw(SALDOS);
  await knex.raw(`RESET ROLE`);

  const { rows: [d] } = await knex.raw(`
    SELECT (SELECT count(*)::int FROM cashbook.accounts WHERE code LIKE 'CAJA_CHICA:%' AND closed_at IS NULL) AS chicas,
           (SELECT count(*)::int FROM cashbook.accounts WHERE code LIKE 'CAJA_CHICA:%' AND tracks_pieces) AS con_piezas,
           (SELECT count(*)::int FROM cashbook.accounts a WHERE a.code LIKE 'CAJA_CHICA:%'
              AND NOT EXISTS (SELECT 1 FROM cashbook.account_balances b WHERE b.account_id = a.id)) AS sin_saldo,
           (SELECT count(*)::int FROM cashbook.accounts WHERE holder_kind='sucursal' AND tracks_pieces AND closed_at IS NULL) AS viejas_abiertas`);

  if (d.chicas !== antes.universo) throw new Error(`[LE.E3] se esperaban ${antes.universo} cajas chicas y hay ${d.chicas}`);
  if (d.con_piezas > 0) throw new Error(`[LE.E3] ${d.con_piezas} caja(s) chica(s) nacieron con desglose por pieza`);
  if (d.sin_saldo > 0) throw new Error(`[LE.E3] ${d.sin_saldo} caja(s) chica(s) sin renglon de saldo: el libro no podria asentarles`);
  if (d.viejas_abiertas > 0) throw new Error(`[LE.E3] quedaron ${d.viejas_abiertas} caja(s) viejas abiertas`);

  console.log(`[LE.E3] cajas chicas: ${antes.chicas} → ${d.chicas} (universo del catalogo: ${antes.universo}); `
    + `${antes.por_cerrar} caja(s) con desglose cerradas. Ninguna lleva piezas: el gasto de Kepler no trae denominaciones `
    + `y el desglose de un arqueo vive donde se midio. Ninguna nace con fondo: cuanto efectivo hay hoy en cada sucursal NO esta medido.`);
};

exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // ⛔ Una cuenta no se borra ni se reabre: `trg_cashbook_cuenta_estable` lo prohibe, y `closed_at`
  // de una cuenta ya cerrada tampoco se puede cambiar. Esta migracion NO tiene vuelta atras, y
  // decirlo es mejor que escribir un `down()` que revienta a la mitad.
  const { rows: [v] } = await knex.raw(
    `SELECT count(*)::int AS n FROM cashbook.accounts WHERE code LIKE 'CAJA_CHICA:%'`);
  throw new Error(`[LE.E3] sin vuelta atras: ${v.n} cuenta(s) ya existen y cashbook.accounts es inmutable `
    + `(trg_cashbook_cuenta_estable). Una cuenta se cierra, no se borra.`);
};

exports.FORMA_CAJA_SUCURSAL = FORMA_CAJA_SUCURSAL;
