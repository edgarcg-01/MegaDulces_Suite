'use strict';
/**
 * `[PGP.216.1]` — **La plantilla de Kepler de cada renglón de un contrato de cargo** (anexo CR §3.9): a qué acreedor, en
 * qué sucursal, con qué concepto, proyecto y departamento, y de qué forma (gasto, IVA de un gasto o pago a un documento)
 * se escribe en Kepler cada cargo de ese renglón. Pedido de Francisco, 2026-12-09: *«dejar prellenado el departamento,
 * concepto, proyecto y proveedor, para que se case en automático el gasto»*.
 *
 * La plantilla se DERIVA de la historia (cómo capturó Finanzas los cargos del renglón: `plantilla-kepler.sql.ts`) y
 * estas columnas guardan sólo lo que Tesorería CONFIRMA: es dato propio (HITL), no una copia de Kepler (regla 1 y 2).
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-09) ────────────────────────────────────────
 *  · 446 cargos de 2026 de 45 contratos; 210 llegan a un renglón de gasto legible. De 51 renglones: 24 con una forma
 *    firme (≥ 75 %), 11 probable, 8 ambigua, 4 de una sola vez y 4 sin historia.
 *  · ⛔ No va en `charge_contracts.kepler_creditor_code`: esa columna dice «la deuda YA es un documento de Kepler» y hace
 *    que `generarCargosDelMes` NO programe el cargo del mes (`cargo-del-mes.sql.ts`). Guardar ahí el acreedor del gasto
 *    apagaría el Calendario de los 7 contratos confirmados.
 *  · ⛔ Tampoco usa `charge_contracts.sucursal`: 44 de 45 contratos no la tienen, y los 7 confirmados ya no se corrigen.
 *    La sucursal es de la plantilla, por renglón.
 *
 * Cuatro columnas de la forma + documento (sólo `abono`) + quién y cuándo confirmó. Nullable: ningún camino que inserta
 * renglones (`crearContrato`, `editarPropuesta`, `proponerDesdeLaHistoria`, `proponerNominaDesdeElBanco`) las llena, y
 * el CHECK sólo exige la forma completa cuando hay confirmación (regla 14, recorrida). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'finance.charge_contract_lines';
const CK_MODO = 'charge_contract_lines_kepler_mode_ck';
const CK_PLANTILLA = 'charge_contract_lines_kepler_template_ck';

const COLUMNAS = [
  ['kepler_creditor', 'text', 'La clave del acreedor en Kepler (kdxd.c2) al que se escribe el gasto o el pago.'],
  ['kepler_branch', 'text', 'La sucursal (servidor de Kepler) donde se escribe: dos digitos.'],
  ['kepler_mode', 'text', 'gasto = un gasto X-A-10 con su pago; iva = el IVA de un gasto (otro pago al mismo gasto); abono = un pago a un documento que ya esta en Kepler.'],
  ['kepler_concept', 'text', 'El concepto de Kepler (kdco.c1) del renglon del gasto. Nulo en abono.'],
  ['kepler_project', 'text', 'El proyecto de Kepler (kdcp.c1). Nulo en abono. El ano del proyecto lo revisa el escritor (PGP.216.2), no la plantilla.'],
  ['kepler_department', 'text', 'El departamento de Kepler (kdc3.c1). Nulo en abono.'],
  ['kepler_document', 'text', 'Solo en abono: el folio del gasto X-A-10 al que se paga cada cargo.'],
  ['kepler_confirmed_at', 'timestamptz', 'Cuando Tesoreria confirmo la plantilla. Nulo = nadie la ha confirmado (la pantalla propone la de la historia).'],
  ['kepler_confirmed_by', 'text', 'Quien confirmo la plantilla.'],
];

// ⛔ Cada condición da VERDADERO o FALSO, nunca NULL: un CHECK que da NULL se cumple. Con `kepler_branch ~ '…'` una
// sucursal nula pasaba (revisión del PR, 2026-12-10), y `IS NOT NULL` dejaba pasar una clave vacía.
const lleno = (c) => `coalesce(btrim(${c}), '') <> ''`;
const PLANTILLA = `kepler_confirmed_at IS NULL OR (
    ${lleno('kepler_confirmed_by')} AND ${lleno('kepler_creditor')} AND coalesce(kepler_branch ~ '^[0-9]{2}$', false) AND kepler_mode IS NOT NULL
    AND CASE WHEN kepler_mode = 'abono' THEN ${lleno('kepler_document')}
             ELSE ${lleno('kepler_concept')} AND ${lleno('kepler_project')} AND ${lleno('kepler_department')} AND kepler_document IS NULL END)`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasTable('charge_contract_lines'))) {
    throw new Error('[PGP.216.1] falta finance.charge_contract_lines: aplica antes la migración de PGP.210 (20261126001551).');
  }
  for (const [col, tipo, comentario] of COLUMNAS) {
    if (!(await knex.schema.withSchema('finance').hasColumn('charge_contract_lines', col))) {
      await knex.raw(`ALTER TABLE ${T} ADD COLUMN ${col} ${tipo}`);
    }
    // ⛔ `COMMENT ON` no admite parámetros ligados: el texto va inlineado (sin comillas simples).
    await knex.raw(`COMMENT ON COLUMN ${T}.${col} IS '[PGP.216.1] ${comentario}'`);
  }
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${CK_MODO}`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${CK_MODO} CHECK (kepler_mode IS NULL OR kepler_mode IN ('gasto', 'iva', 'abono'))`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${CK_PLANTILLA}`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${CK_PLANTILLA} CHECK (${PLANTILLA})`);
};

/**
 * Quita las columnas SÓLO si ningún renglón tiene una plantilla confirmada; si hay alguna, se conserva todo y se dice
 * (regla 5: lo que confirmó una persona no se borra con un rollback).
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasColumn('charge_contract_lines', 'kepler_confirmed_at'))) return;
  await knex.raw(`SET LOCAL row_security = off`);
  const [{ n }] = (await knex.raw(`SELECT count(*)::int AS n FROM ${T} WHERE kepler_confirmed_at IS NOT NULL`)).rows;
  if (n > 0) {
    console.log(`[PGP.216.1] ${T} tiene ${n} plantilla(s) confirmada(s): las columnas se quedan (regla 5).`);
    return;
  }
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${CK_PLANTILLA}`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${CK_MODO}`);
  for (const [col] of [...COLUMNAS].reverse()) await knex.raw(`ALTER TABLE ${T} DROP COLUMN IF EXISTS ${col}`);
};

exports.PLANTILLA = PLANTILLA;
