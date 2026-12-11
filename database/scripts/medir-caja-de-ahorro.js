#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * `[CAH.0.1]` Medición del HOY de **Caja de Ahorro** antes de abrir el frente. **SÓLO LECTURA.**
 *
 * Mismo patrón que `medir-np-productos-nuevos.js`: dotenv de la raíz y
 * `resolverProd({ exigirSoloLectura: true })`, que verifica el clúster por `system_identifier`
 * y exige una cuenta que no pueda escribir. Lo que no se pueda medir se imprime NO MEDIDO,
 * nunca cero (ADR-056).
 *
 * Qué contesta:
 *   A. ¿El ahorrador puede tener llave? (padrón de `hr.*` y de identidad)
 *   B. ¿El libro `cashbook` ya tiene cuentas con titular empleado?
 *   C. ¿Cuánto dinero de caja de ahorro ya pasa por el banco y por Caja General?
 *   D. ¿Existe el concepto en Kepler / en el armador contable?
 *
 *   node database/scripts/medir-caja-de-ahorro.js
 */
const path = require('path');
const RAIZ = path.resolve(__dirname, '..', '..');
require(path.join(RAIZ, 'node_modules', 'dotenv')).config({ path: path.join(RAIZ, '.env'), quiet: true });

async function handle() {
  const { resolverProd } = require(path.join(__dirname, 'lib', 'destino-prod.js'));
  return resolverProd({ exigirSoloLectura: true });
}

(async () => {
  const db = await handle();
  const q = async (titulo, sql) => {
    try {
      const r = await db.raw(sql);
      console.log('\n## ' + titulo);
      if (!r.rows.length) console.log('   (0 filas)');
      else console.table(r.rows);
    } catch (e) {
      console.log('\n## ' + titulo + '\n   NO MEDIDO: ' + e.message.split('\n')[0]);
    }
  };

  await q('identidad del clúster', `select system_identifier::text from pg_control_system()`);

  // ── A. ¿El ahorrador puede tener llave? ────────────────────────────────────
  await q(
    'A1 · tablas de identidad',
    `select table_schema||'.'||table_name t,
            (xpath('/row/c/text()', query_to_xml(format('select count(*) c from %I.%I', table_schema, table_name), false, true, '')))[1]::text::int filas
       from information_schema.tables
      where table_schema='identity' and table_type='BASE TABLE'
      order by filas desc nulls last limit 15`
  );

  await q(
    'A2 · el padrón que SÍ existe (asistencia)',
    `select count(distinct person_code) personas,
            count(distinct person_code) filter (where is_active) activas
       from hr.person_site_profiles`
  );

  await q(
    'A3 · usuarios de la Suite',
    `select count(*) usuarios, count(*) filter (where is_active) activos from identity.users`
  );

  // ── B. El libro ────────────────────────────────────────────────────────────
  await q(
    'B1 · cuentas de cashbook por clase y titular',
    `select class, holder_kind, count(*) cuentas from cashbook.accounts group by 1,2 order by 1,2`
  );

  await q(
    'B2 · movimiento del libro',
    `select count(*) asientos, min(value_at)::date desde, max(value_at)::date hasta
       from cashbook.entries`
  );

  // ── C. El dinero que ya cruza la Suite ─────────────────────────────────────
  await q(
    'C1 · banco: movimientos de la categoría caja_ahorro, por año',
    `select date_part('year', m.movement_date)::int anio, count(*) movimientos,
            count(*) filter (where coalesce(m.amount_in,0) > 0) entradas,
            count(*) filter (where coalesce(m.amount_out,0) > 0) salidas,
            round(sum(coalesce(m.amount_in,0))::numeric, 2) entra,
            round(sum(coalesce(m.amount_out,0))::numeric, 2) sale
       from finance.bank_movements m
       join finance.movement_categories c on c.id = m.category_id
      where c.code = 'caja_ahorro' and m.deleted_at is null
      group by 1 order by 1`
  );

  await q(
    'C1b · banco: el concepto menciona ahorro pero la categoría es otra',
    `select coalesce(c.code,'(sin categoría)') categoria, count(*) movimientos,
            round(sum(coalesce(m.amount_in,0) + coalesce(m.amount_out,0))::numeric, 2) importe
       from finance.bank_movements m
       left join finance.movement_categories c on c.id = m.category_id
      where m.concept ilike '%ahorro%' and m.deleted_at is null
        and coalesce(c.code,'') <> 'caja_ahorro'
      group by 1 order by 2 desc limit 10`
  );

  await q(
    'C2 · Caja General: movimientos cuyo concepto menciona ahorro',
    `select count(*) movimientos, min(fecha)::date desde, max(fecha)::date hasta
       from finance.cash_ledger
      where kepler_concepto ilike '%ahorro%' or kepler_concepto_nombre ilike '%ahorro%'`
  );

  await q(
    'C3 · arqueos, custodias y documentos de caja que mencionan ahorro',
    `select 'cash_arqueos.nota' t, count(*) n from finance.cash_arqueos where nota ilike '%ahorro%'
      union all select 'cut_custody', count(*) from finance.cash_ledger_cut_custody where concepto ilike '%ahorro%' or nota ilike '%ahorro%'
      union all select 'cut_vouchers', count(*) from finance.cash_ledger_cut_vouchers where concepto ilike '%ahorro%'
      union all select 'ledger_documentos', count(*) from finance.cash_ledger_documentos where concepto ilike '%ahorro%'`
  );

  // ── D. El concepto en las reglas que ya clasifican ─────────────────────────
  await q(
    'D1 · reglas de clasificación que ya nombran la caja de ahorro',
    `select 'bank_classify_rules' t, count(*) n from finance.bank_classify_rules where match_concept ilike '%ahorro%'
      union all select 'caja_classify_rules', count(*) from finance.caja_classify_rules where kepler_concepto ilike '%ahorro%'
      union all select 'caja_kepler_concept_map', count(*) from finance.caja_kepler_concept_map where kepler_concepto ilike '%ahorro%'`
  );

  await q(
    'D2 · categorías de movimiento que podrían recibirla',
    `select code, name from finance.movement_categories order by code limit 30`
  );

  await db.destroy();
})().catch((e) => {
  console.error('FALLO: ' + e.message);
  process.exit(1);
});
