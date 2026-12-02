'use strict';
/**
 * `[RE.93]` — **«Descuento al pago», la cuarta decisión de costo por renglón** (Francisco, 2026-12-01: *«cuando el
 * descuento es tomado al pago, que una vez mencionado se guarde y valide; son pocos los proveedores que se toma el
 * descuento al pago, y es bueno mencionarlo»*).
 *
 * Algunos proveedores facturan a PRECIO DE LISTA y descuentan al pagar (pronto pago, comercial). La OC va a lista,
 * Kepler aplica el costo neto, y «Costo contra la OC» marca cada renglón «baja»; la única salida era «Aceptar el
 * costo», que dice lo contrario de lo que pasa: «la siguiente OC nace con el costo aplicado» (`[PQ.157]`). Con esta
 * decisión la OC no cambia, y el factor queda guardado en la foto del renglón (`applied_price ÷ oc_price`): la API
 * da por explicados los demás renglones del proveedor con ese mismo factor y el expediente deja de pedir «cobrar
 * nota de crédito» cuando factura × factor = Kepler. Nada se copia: lo declarado ES la decisión (regla 2).
 *
 * ── Lo medido antes (pg-prod, sólo lectura, sid 7688376744939610156, 2026-12-01) ──────────────────────────
 *  · Ese mismo día una persona de Compras escribió 8 veces a mano «DESCUENTOS TOMADOS AL PAGAR PRONTO PAGO 3 %
 *    COMERCIAL 2 %» sobre renglones de DISTRIBUIDORA DE LA ROSA (CD015) y los guardó como «accept»: las 8 de 8
 *    decisiones vivas que mencionan un descuento (8 de 8 de la tabla).
 *  · CD015, 60 días: 115 renglones bajan contra su OC; 105 a 0.9506 exacto (= 0.97 × 0.98, 4 decimales) y 6 más a
 *    menos de 0.00013; los 4 restantes no son ese descuento (0.0012 a 0.18 de distancia).
 *  · CD015, 60 días: de 139 entradas con papel, 51 cuadran AL PESO con factura × 0.9506 (lo de Kepler, al centavo en
 *    las tres de ese día). Hoy esas 51 dicen «el documento cobra de MÁS».
 *  · «Pocos proveedores»: con 5 o más renglones a un mismo porcentaje abajo de la OC, 23 proveedores en 60 días.
 *
 * Qué cambia en la base: el CHECK de `decision` acepta `payment_discount`, sólo sobre un renglón que BAJA (un
 * descuento no sube el costo), y un índice para leer lo declarado por proveedor. Ninguna fila se toca.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'commercial.application_cost_decisions';
/** Las decisiones posibles; `database/tests/test-newdb-pq157-decisions.js` las compara contra el contrato. */
const DECISIONES = ['accept', 'claim', 'promotion', 'payment_discount'];
const ANTES = ['accept', 'claim', 'promotion'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasTable('application_cost_decisions'))) {
    throw new Error(`[RE.93] ${T} no existe: falta la migración 20261126001925 ([PQ.157] C1).`);
  }

  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS application_cost_decisions_decision_chk`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT application_cost_decisions_decision_chk
    CHECK (decision IN ('${DECISIONES.join("', '")}'))`);
  // El descuento al pago explica un costo que BAJA contra la OC: el proveedor factura a lista y Kepler aplicó el neto.
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS application_cost_decisions_descuento_chk`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT application_cost_decisions_descuento_chk
    CHECK (decision <> 'payment_discount' OR cost_state = 'baja')`);

  // Lo declarado por proveedor: la API lo lee al abrir una aplicación y el expediente por lote.
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_application_cost_decisions_descuento_al_pago
      ON ${T} (tenant_id, supplier_code, created_at DESC)
      WHERE superseded_at IS NULL AND decision = 'payment_discount'`);

  await knex.raw(`COMMENT ON TABLE ${T} IS
    '[PQ.157] La decisión de Compras sobre un renglón de aplicación X-A-20 aplicado a otro costo que el de su OC (commercial.v_application_line_cost): accept, claim (nota de crédito esperada, nunca más que la diferencia), promotion (con fecha de fin) o [RE.93] payment_discount (el proveedor factura a lista y descuenta al pagar; sólo sobre lo que baja; su factor applied_price/oc_price explica los demás renglones del proveedor). Una viva por renglón; cambiarla = superseded_*. Guarda la foto de lo que se vio al decidir.'`);

  const { rows } = await knex.raw(`SELECT decision, count(*)::int AS n FROM ${T} WHERE superseded_at IS NULL GROUP BY 1 ORDER BY 1`);
  console.log(`[RE.93] ${T}: decisiones vivas ${rows.map((r) => `${r.decision}=${r.n}`).join(' · ') || '0'}`);
};

/**
 * Deshace EXACTAMENTE lo que hizo el `up`. Si ya hay decisiones «descuento al pago» hechas por personas, no las
 * borra (regla 5) ni puede volver al CHECK anterior: se dice y se deja como está.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasTable('application_cost_decisions'))) return;
  const n = Number((await knex.raw(`SELECT count(*)::int AS n FROM ${T} WHERE decision = 'payment_discount'`)).rows[0].n);
  if (n > 0) {
    console.log(`[RE.93] ${T} tiene ${n} decisión(es) «descuento al pago» hechas por personas: se conservan y el CHECK se queda (regla 5).`);
    return;
  }
  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_application_cost_decisions_descuento_al_pago`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS application_cost_decisions_descuento_chk`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS application_cost_decisions_decision_chk`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT application_cost_decisions_decision_chk
    CHECK (decision IN ('${ANTES.join("', '")}'))`);
};

exports.DECISIONES = DECISIONES;
