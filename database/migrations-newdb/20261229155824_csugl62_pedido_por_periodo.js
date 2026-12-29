'use strict';
/**
 * `[CSU.GL.6.2]` — **El pedido de la factura global, por periodo; y la periodicidad de cada sucursal, con vigencia.** Anexo TF
 * (`docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md` §8i, R6b), ficha firmada por Edgar el
 * 2026-12-29 (D14–D22). Esta migración no enciende nada nuevo: el interruptor `factura_global` sigue como esté.
 *
 * ── 1. `finance.global_invoice_kepler_writes`: el periodo del pedido ──────────────────────────────────────────
 *  · `period_start`: el primer día del periodo. `sale_date` sigue siendo el último, que es la fecha del documento (D17).
 *    NULL = un día (`sale_date`): así quedan los pedidos de antes, y así inserta el código de antes mientras se despliega
 *    el nuevo, sin que su `INSERT` falle.
 *  · `periodicity`: `diaria` o `semanal` (el catálogo del SAT `01`/`02`). Con su DEFAULT, el código de antes sigue insertando.
 *  · Un CHECK dice qué es un periodo: la diaria es de un día; la semanal va de lunes a domingo, cortada al fin de mes (D15),
 *    o sea que empieza el lunes o el día 1 y termina el domingo o el último día del mes.
 *  · ⛔ **La base niega dos pedidos vivos que se traslapen** (`EXCLUDE` por rango, `btree_gist`, como `ne44a`): una semana y
 *    uno de sus días, o dos semanas, no pueden estar vivos a la vez. Viven `pendiente`, `escribiendo`, `en_duda` y `escrito`.
 *    El índice único por día (`_dia_vivo_uq`) se queda: el `ON CONFLICT` del código de antes lo nombra, y quitarlo haría
 *    fallar sus pedidos mientras se despliega el nuevo. La restricción nueva lo contiene (un mismo día siempre se traslapa).
 *
 * ── 2. `finance.global_invoice_periodicity`: qué periodicidad tiene cada sucursal, desde qué lunes ────────────────
 * Ley 5: la regla es un dato con dueño y vigencia. Un renglón por cambio, que no se edita ni se borra (`app_runtime` sólo
 * lee e inserta): la periodicidad de una semana es la del último renglón cuyo lunes no la pasa. Sin renglón, diaria.
 * Nace con el piloto de D20: Yurécuaro, semanal desde el lunes 4 de enero de 2027.
 *
 * ── Lo medido antes ──────────────────────────────────────────────────────────────────────────────────────────
 *  · La tabla de pedidos lleva sólo pedidos diarios, uno vivo por día (el índice único): ningún renglón de hoy viola el
 *    rango, porque dos días distintos no se traslapan.
 *  · `btree_gist` ya lo pide `20261217134701_ne44a_el_sueldo_pactado_con_vigencia.js`; aquí se pide igual, por si no está.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const P = 'global_invoice_kepler_writes';
const T = `finance.${P}`;
const V = 'global_invoice_periodicity';
const TV = `finance.${V}`;
const PERIODICIDADES = ['diaria', 'semanal'];
const OCUPAN_EL_DIA = ['pendiente', 'escribiendo', 'en_duda', 'escrito'];
/** D20: el piloto. */
const PILOTO = {
  sucursal: '04', periodicity: 'semanal', valid_from: '2027-01-04',
  reason: 'D20 de CSU.GL.6, firmada el 2026-12-29: el piloto de la global semanal; la primera semana, del 4 al 10 de enero de 2027, se pide el lunes 11.',
  created_by_name: 'migración CSU.GL.6.2',
};
const lista = (xs) => xs.map((e) => `'${e}'`).join(',');

exports.PERIODICIDADES = PERIODICIDADES;

/** El rango de un pedido: el de antes (sin `period_start`) es su día. Lo mismo lee el código (`factura-global.bitacora.ts`). */
const RANGO = `daterange(coalesce(period_start, sale_date), sale_date, '[]')`;
exports.RANGO = RANGO;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`CREATE EXTENSION IF NOT EXISTS btree_gist`);

  // ── 1. El periodo del pedido ─────────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('finance').hasColumn(P, 'period_start'))) await knex.schema.withSchema('finance').alterTable(P, (t) => { t.date('period_start'); });
  if (!(await knex.schema.withSchema('finance').hasColumn(P, 'periodicity'))) {
    await knex.schema.withSchema('finance').alterTable(P, (t) => { t.text('periodicity').notNullable().defaultTo('diaria'); });
  }
  const ck = async (tabla, prefijo, nombre, expr) => {
    await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${prefijo}_${nombre}`);
    await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${prefijo}_${nombre} CHECK (${expr})`);
  };
  await ck(T, P, 'periodicity_ck', `periodicity IN (${lista(PERIODICIDADES)})`);
  // El `IS NOT NULL` de la semanal no sobra: un CHECK que da NULL pasa.
  await ck(T, P, 'periodo_ck', `
    (periodicity = 'diaria' AND (period_start IS NULL OR period_start = sale_date))
    OR (periodicity = 'semanal' AND period_start IS NOT NULL
        AND period_start = greatest(date_trunc('week', sale_date::timestamp)::date, date_trunc('month', sale_date::timestamp)::date)
        AND (extract(isodow FROM sale_date) = 7 OR sale_date = (date_trunc('month', sale_date::timestamp) + interval '1 month' - interval '1 day')::date))`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${P}_periodo_sin_traslape`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${P}_periodo_sin_traslape
    EXCLUDE USING gist (tenant_id WITH =, sucursal WITH =, ${RANGO} WITH &&) WHERE (status IN (${lista(OCUPAN_EL_DIA)}))`);
  await knex.raw(`COMMENT ON COLUMN ${T}.period_start IS
    '[CSU.GL.6.2] El primer día del periodo; sale_date es el último (la fecha del documento). NULL = un día: los pedidos de antes.'`);
  await knex.raw(`COMMENT ON COLUMN ${T}.periodicity IS '[CSU.GL.6.2] diaria (SAT 01) o semanal (SAT 02, lunes a domingo, cortada al fin de mes).'`);

  // ── 2. La periodicidad de cada sucursal, con vigencia ────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('finance').hasTable(V))) {
    await knex.schema.withSchema('finance').createTable(V, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.text('sucursal').notNullable();
      t.text('periodicity').notNullable();
      /** El lunes desde el que vale: el cambio es siempre de una semana completa. */
      t.date('valid_from').notNullable();
      /** Por qué, en llano: quién lo decidió y dónde. */
      t.text('reason').notNullable();
      t.uuid('created_by');
      t.text('created_by_name').notNullable();
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    });
  }
  await ck(TV, V, 'suc_ck', `sucursal ~ '^0[1-9]$'`);
  await ck(TV, V, 'periodicity_ck', `periodicity IN (${lista(PERIODICIDADES)})`);
  await ck(TV, V, 'lunes_ck', `extract(isodow FROM valid_from) = 1`);
  await ck(TV, V, 'reason_ck', `length(btrim(reason)) >= 5 AND length(btrim(created_by_name)) > 0`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${V}_lunes_uq ON ${TV} (tenant_id, sucursal, valid_from)`);
  await knex.raw(`ALTER TABLE ${TV} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${TV} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${V}_tenant ON ${TV}`);
  await knex.raw(`CREATE POLICY ${V}_tenant ON ${TV} USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  // ⛔ Una tabla nueva de finance puede nacer con DELETE para app_runtime por los privilegios por defecto. Ésta no se edita.
  await knex.raw(`REVOKE ALL ON ${TV} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT ON ${TV} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE ${TV} IS
    '[CSU.GL.6.2] Qué periodicidad tiene la factura global de contado de cada sucursal, desde qué lunes, quién y por qué. Un renglón por cambio; no se edita.'`);

  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex(TV).insert({ tenant_id: TENANT, ...PILOTO }).onConflict(['tenant_id', 'sucursal', 'valid_from']).ignore();
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.schema.withSchema('finance').dropTableIfExists(V);
  for (const c of ['periodo_sin_traslape', 'periodo_ck', 'periodicity_ck']) await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${P}_${c}`);
  for (const col of ['period_start', 'periodicity']) {
    if (await knex.schema.withSchema('finance').hasColumn(P, col)) await knex.schema.withSchema('finance').alterTable(P, (t) => { t.dropColumn(col); });
  }
};
