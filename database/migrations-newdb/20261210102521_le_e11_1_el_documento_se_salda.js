'use strict';
/**
 * `[LE.E11.1]` — **Un documento de Kepler se SALDA, no se consume.**
 *
 * Un cobro que se entrega poco a poco sólo admitía UN movimiento, y el resto dejaba de existir
 * para el módulo: el documento desaparecía de la bandeja, el Cuadre lo pintaba como «entró de
 * menos» y no había forma de ligarle el siguiente abono.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-09 · `system_identifier` 7688376744939610156) ──
 *  · `08|U-A-5|0000670|0011` (Morelia, 2026-12-02): el documento dice **$550,000.00 con
 *    impuestos**, el libro lleva **$115,000.00** en un movimiento (`CI-2026-00709`) y faltan
 *    **$435,000.00**. Los $115,000 están contados billete por billete (109×500 + 161×200 +
 *    161×100 + 218×50 + 65×20): la entrega fue parcial, no hubo error de captura.
 *  · De 1,476 pares documento–movimiento, **0** documentos tienen más de un movimiento vivo.
 *    No es que no pase: es que el candado lo impide.
 *  · **La lógica de abajo, ejercida contra prod antes de escribirla**: para ese `origen_ref` da
 *    importe 550000.00, aplicado 115000.00 y saldo 435000.00; un `ref` inventado devuelve **NULL**
 *    (no cero); y la pierna de rutas lee bien (`06-003|U-A-5|0000047|0011` = 35521.15).
 *  · **0 `origen_ref` viven en las DOS piernas** (y 0 con importe distinto), así que el `LIMIT 1`
 *    no elige entre dos verdades. Si algún día colisionan, hay que decidir cuál manda — no dejarlo
 *    al orden del plan.
 *
 * ⛔⛔ **Este `up` RETIRA una protección, y por eso trae su reemplazo en la misma migración.**
 * `ux_cash_ledger_origen_vivo` no es un índice de rendimiento: hoy ES lo que impide registrar el
 * mismo cobro dos veces (su propia migración lo dice: *«nada impedía registrar el mismo cobro dos
 * veces y sumarlo dos veces al esperado»*) y `caja-autollenado.service.ts` cuelga de él su
 * idempotencia por el `23505`. Lo que lo repone es `[LE.E11.2]`: el candado de transacción
 * `finance.caja_documento_lock` —que YA existe, de `[LE.6.12]`— más `saldo_visto`, la lectura que
 * la pantalla manda de vuelta y que hace fallar a la segunda captura ciega.
 *
 * ⚠️ **Por eso esta migración NO se aplica suelta.** D53, firmada por Edgar el 2026-12-09, lo dice
 * así: el índice y su reemplazo salen juntos, y esto no entra a prod hasta que `[LE.E11.2]` esté
 * probado contra base real. Aplicarla antes deja una ventana en la que una doble captura entra sin
 * que nada la detenga.
 *
 * ⭐ `caja_documento_importe` devuelve **NULL cuando no puede leer el documento**, y eso NO es
 * cero: un cero diría «este documento no vale nada» y dejaría ligar cualquier importe contra él.
 * Quien la use tiene que distinguir los dos casos.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const IX = 'ux_cash_ledger_origen_vivo';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1 · Cuánto se le aplicó ya a un documento ───────────────────────────────────────────────
  // Suma los movimientos VIVOS. Un cancelado o borrado no cuenta: su dinero volvió a faltar.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION finance.caja_documento_aplicado(p_tenant uuid, p_ref text)
    RETURNS numeric
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, finance AS $fn$
      SELECT coalesce(sum(l.monto), 0)::numeric
        FROM finance.cash_ledger l
       WHERE l.tenant_id = p_tenant
         AND l.origen_ref = p_ref
         AND l.deleted_at IS NULL
         AND l.estado <> 'cancelado'
    $fn$`);

  // ── 2 · Cuánto dice el documento ───────────────────────────────────────────────────────────
  // Las dos piernas de la bandeja, con la MISMA llave que ella arma, para que no puedan discrepar.
  // ⛔ NULL si no se encuentra: «no sé cuánto vale» es distinto de «vale cero».
  await knex.raw(`
    CREATE OR REPLACE FUNCTION finance.caja_documento_importe(p_tenant uuid, p_ref text)
    RETURNS numeric
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, finance, analytics AS $fn$
      SELECT importe FROM (
        SELECT k.importe::numeric AS importe
          FROM analytics.mv_caja_movimientos k
         WHERE k.tenant_id = p_tenant
           AND k.sucursal || '|' || k.doc_tipo || '|' || k.folio || '|' || k.clave_banco = p_ref
        UNION ALL
        SELECT sum(r.importe)::numeric
          FROM analytics.route_collections r
         WHERE r.tenant_id = p_tenant
           AND r.almacen || '|U-A-5|' || r.cobro_folio || '|0011' = p_ref
         GROUP BY r.almacen, r.cobro_folio
      ) q
       WHERE importe IS NOT NULL
       LIMIT 1
    $fn$`);

  // ── 3 · Lo que le falta ────────────────────────────────────────────────────────────────────
  // NULL arriba se propaga a propósito: si no se sabe el importe, tampoco se sabe el saldo.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION finance.caja_documento_saldo(p_tenant uuid, p_ref text)
    RETURNS numeric
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, finance AS $fn$
      SELECT finance.caja_documento_importe(p_tenant, p_ref)
           - finance.caja_documento_aplicado(p_tenant, p_ref)
    $fn$`);

  for (const fn of ['caja_documento_aplicado', 'caja_documento_importe', 'caja_documento_saldo']) {
    await knex.raw(`GRANT EXECUTE ON FUNCTION finance.${fn}(uuid, text) TO app_runtime`);
    await knex.raw(`DO $do$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
        EXECUTE 'GRANT EXECUTE ON FUNCTION finance.${fn}(uuid, text) TO dev_ro';
      END IF;
    END $do$`);
  }

  // ── 4 · Y recién ahora se abre el candado ──────────────────────────────────────────────────
  const antes = await knex.raw(
    `SELECT count(*)::int AS n FROM pg_indexes WHERE schemaname='finance' AND indexname = ?`, [IX]);
  await knex.raw(`DROP INDEX IF EXISTS finance.${IX}`);
  // eslint-disable-next-line no-console
  console.log(`[LE.E11.1] tres funciones de saldo listas · ${IX}: ${antes.rows[0].n ? 'retirado' : 'no estaba'}`);
};

/**
 * Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más.
 *
 * ⚠️ Recrear el índice FALLA si para entonces algún documento ya tiene dos movimientos vivos — que
 * es justo lo que el `up` vino a permitir. No se fuerza ni se borran filas: se informa cuáles son,
 * porque decidir qué movimiento sobra es de una persona, no de una migración.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const dup = await knex.raw(`
    SELECT origen_ref, count(*)::int AS n FROM finance.cash_ledger
     WHERE origen_tipo IS NOT NULL AND origen_ref IS NOT NULL
       AND deleted_at IS NULL AND estado <> 'cancelado'
     GROUP BY tenant_id, origen_tipo, origen_ref HAVING count(*) > 1`);
  if (dup.rows.length) {
    throw new Error(
      `[LE.E11.1] No se puede recrear ${IX}: ${dup.rows.length} documento(s) ya tienen más de un `
      + `movimiento vivo (${dup.rows.slice(0, 3).map((r) => `${r.origen_ref}×${r.n}`).join(', ')}). `
      + 'Resolvelos antes de revertir: cuál sobra lo decide una persona.');
  }
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS ${IX} ON finance.cash_ledger
      USING btree (tenant_id, origen_tipo, origen_ref)
      WHERE ((origen_tipo IS NOT NULL) AND (origen_ref IS NOT NULL)
             AND (deleted_at IS NULL) AND (estado <> 'cancelado'::text))`);
  for (const fn of ['caja_documento_saldo', 'caja_documento_importe', 'caja_documento_aplicado']) {
    await knex.raw(`DROP FUNCTION IF EXISTS finance.${fn}(uuid, text)`);
  }
};
