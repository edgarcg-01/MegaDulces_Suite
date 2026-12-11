'use strict';
/**
 * `[CAH.0.0]` — **La caja de ahorro dejó de ser caja de ahorro porque le cambiaron el código.**
 *
 * ── Lo medido antes, en prod, sólo lectura (2026-12-10, `system_identifier` 7688376744939610156,
 *    con `database/scripts/medir-caja-de-ahorro.js`; estado de cuenta 2026 completo: 68,910
 *    movimientos del 1-ene al 10-dic) ─────────────────────────────────────────────────────────
 *
 *  · La dispersión semanal de la caja de ahorro del personal sale siempre de la misma cuenta y
 *    lleva el número de semana en el concepto: `N10 CAJA DE AHORRO RH`, `NOM 43 CAJA DE AHORRO`…
 *    **34 movimientos en 30 semanas distintas** (12-ene → 30-oct), **todos salidas, 0 entradas**.
 *  · Sólo **12** están en la categoría `caja_ahorro`. **21** quedaron en `nomina` y **1** en
 *    `cobranza`. Esta migración recategoriza esos **22**.
 *  · El corte no es de texto: es del **código `C` capturado**. Los 12 correctos traen `613`
 *    (ene–jun); los 22 incorrectos traen `610` (18, jun–oct), `102` (1, el 8-sep) o ningún
 *    código (3, fines de oct). El concepto nunca cambió.
 *
 * ⚠️ **La causa es de colocación, el mismo defecto que `[CB.52.1]`.** La regla específica
 * —`priority 150`, `code ^613$` + concepto `CAJA DE AHORRO`— **exige el código**, mientras que la
 * genérica `priority 90` (`code ^610$` → `nomina`) no mira el concepto y se evalúa **sesenta
 * puestos antes**. Y el código sobrecargado es justamente parte del defecto que se arregla
 * (ADR del workbook de bancos: `613` mezclaba caja de ahorro, vehículos y pagos a personas).
 * Por eso la regla nueva va **por concepto, sin `match_code`, en `priority 56`**: arriba de la
 * `61` (`type ^I$` → cobranza), la `70` (`code ^102$`), la `90` (`code ^610$`) y la `900`
 * (concepto `NOMINA`), y debajo de las `10–50` por tipo de movimiento, que no se tocan.
 *
 * ⚠️ **No es un error de etiqueta: la caja de ahorro carga a un PASIVO y la nómina no**
 * (`FASE_CP8_ATERRIZAJE.md`). Hoy el 65 % de ese dinero se contabiliza por la cuenta que no es.
 *
 * ⚠️ **El falso positivo que acota el regex**: el «BONO POR AHORRO DE GASTO» (7 movimientos en
 * `gasto_admin`) dice la palabra ahorro y **no** es caja de ahorro. Por eso la regla pide la
 * frase entera `CAJA DE AHORRO|CAJA AHORRO`, nunca la palabra suelta. Medido: con ese acote,
 * ningún movimiento de otra naturaleza entra.
 *
 * ⚠️ El `UPDATE` **nunca toca lo clasificado a mano** (`classified_by = 'manual'`): los 34 de hoy
 * están todos como `'rule'`. Y deja `category_reason` para que se sepa de dónde vino el cambio.
 *
 * ⚠️ Esta migración **no crea objetos de esquema** (INSERT de 1 regla + UPDATE de movimientos):
 *    la compuerta de despliegue la clasifica NO_MEDIDO. Aplicar a prod ANTES de mergear.
 *
 * Idempotente: la regla va por `ON CONFLICT (tenant_id, priority)` y el UPDATE sólo toca lo que
 * todavía no quedó en su categoría.
 *
 * Candado que lo cuida: `libs/finance/src/lib/bank/bank-classify-caja-ahorro.spec.ts`
 * (17 casos, 5 negativas; con la regla movida a 145 se pone en rojo — verificado el 2026-12-10).
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';

/** La frase entera, nunca la palabra «ahorro» suelta: el bono por ahorro de gasto no es esto. */
const RE_CAJA_AHORRO = 'CAJA DE AHORRO|CAJA AHORRO';

/** Arriba de cobranza (61/70), nómina (90/900) y del bloque por código; debajo del tipo (10–50). */
const PRIORIDAD = 56;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  await knex.raw(
    `INSERT INTO finance.bank_classify_rules
       (tenant_id, priority, match_type, match_code, match_concept, category_code, note, active)
     VALUES (?, ?, NULL, NULL, ?, 'caja_ahorro', ?, true)
     ON CONFLICT (tenant_id, priority) DO UPDATE
       SET match_type = NULL, match_code = NULL,
           match_concept = EXCLUDED.match_concept, category_code = EXCLUDED.category_code,
           note = EXCLUDED.note, active = true, updated_at = now()`,
    [
      TENANT,
      PRIORIDAD,
      RE_CAJA_AHORRO,
      'La caja de ahorro la dice el concepto, no el código capturado (CAH.0.0)',
    ],
  );

  const movidos = await knex.raw(
    `UPDATE finance.bank_movements m
        SET category_id = c.id,
            classified_by = 'rule',
            category_reason = 'CAH.0.0: el concepto dice caja de ahorro; el código capturado no la define',
            updated_at = now()
       FROM finance.movement_categories c
      WHERE c.tenant_id = m.tenant_id AND c.code = 'caja_ahorro'
        AND m.tenant_id = ?
        AND m.concept ~* ?
        AND m.deleted_at IS NULL
        AND m.category_id IS DISTINCT FROM c.id
        AND COALESCE(m.classified_by, '') <> 'manual'`,
    [TENANT, RE_CAJA_AHORRO],
  );

  console.log(
    `[CAH.0.0] regla ${PRIORIDAD} en su lugar · ${movidos.rowCount} movimientos reclasificados a caja_ahorro ` +
      `(medido antes: 21 en nomina + 1 en cobranza)`,
  );
};

/**
 * Deshace EXACTAMENTE lo que hizo el `up`: retira la regla.
 *
 * ⛔ NO devuelve los movimientos a `nomina`/`cobranza`: esa categoría era el defecto, y
 * reponerla sería volver a mandar el pasivo del personal a la cuenta de nómina. Si hiciera
 * falta, el camino es `reclassifyAll` con el catálogo ya sin esta regla.
 *
 * @param { import("knex").Knex } knex
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(
    `DELETE FROM finance.bank_classify_rules
      WHERE tenant_id = ? AND priority = ? AND note LIKE '%CAH.0.0%'`,
    [TENANT, PRIORIDAD],
  );
};
