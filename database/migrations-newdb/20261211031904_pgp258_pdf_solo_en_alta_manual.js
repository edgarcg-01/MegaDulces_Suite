'use strict';
/**
 * `[PGP.258]` C0 — **El PDF del contrato frena sólo al alta a mano** (DCR14, que revisa DCR11: propuesta de Francisco y
 * validación de Edgar, 2026-12-11).
 *
 * DCR11 (2026-11-26) no dejaba confirmar un arrendamiento, crédito, seguro o FONACOT sin su PDF, y lo frenaba también
 * esta regla de la base (`charge_contracts_document_required_ck`, migración 20261126001551). Sin el PDF a la mano,
 * Tesorería no podía confirmar los contratos que el banco YA cobra, su cargo no entraba al Calendario y la arrendadora
 * cobró un recargo. DCR14: lo que la Suite propuso desde los cargos del banco (`origin = 'historia'`) se confirma sin el
 * PDF —su prueba son sus cargos— y queda «sin PDF» hasta que se suba; un alta a mano (`origin = 'manual'`) lo sigue
 * pidiendo. La regla se reescribe para frenar sólo al alta a mano; no se quita.
 *
 * ── Lo medido antes ─────────────────────────────────────────────────────────────────────────
 *  · La regla vive en una sola tabla, `finance.charge_contracts` (≈ 50 filas en prod el 2026-12-11: 40 por confirmar,
 *    8 vigentes, según la pantalla). Sólo AFLOJA: toda fila que cumplía la regla anterior cumple ésta, así que el
 *    ADD CONSTRAINT valida sin rechazar nada. No toca datos.
 *  · `origin` es NOT NULL con su CHECK (`historia` | `manual`) desde 20261126001551: no hay un tercer caso.
 *
 * Idempotente (DROP IF EXISTS + ADD). La lee el código de `[PGP.258]` (`contratos-de-cargo.sql.ts` confirma un contrato
 * de la historia sin PDF): **se aplica antes de soltar**, una por una.
 *
 * @param { import("knex").Knex } knex
 */

const NOMBRE = 'charge_contracts_document_required_ck';
/** DCR11: los tipos que llevan PDF. Las mismas que `TIPOS_CON_DOCUMENTO` de `@megadulces/contracts` (la prueba lo exige). */
const TIPOS_CON_DOCUMENTO = ['arrendamiento', 'credito', 'seguro', 'fonacot'];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

exports.TIPOS_CON_DOCUMENTO = TIPOS_CON_DOCUMENTO;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE finance.charge_contracts DROP CONSTRAINT IF EXISTS ${NOMBRE}`);
  await knex.raw(`ALTER TABLE finance.charge_contracts ADD CONSTRAINT ${NOMBRE}
    CHECK (NOT (status IN ('confirmado', 'terminado') AND origin = 'manual' AND kind IN (${lista(TIPOS_CON_DOCUMENTO)}) AND document_storage_key IS NULL))`);
};

/**
 * Vuelve a la regla de DCR11 para lo que se escriba de aquí en adelante. `NOT VALID`: un contrato de la historia que se
 * confirmó sin PDF mientras valía DCR14 se queda como está (regla 5: el down no borra ni cambia lo asentado). Mientras
 * no tenga su PDF, ese contrato no admite otro cambio que lo deje confirmado o terminado sin él.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE finance.charge_contracts DROP CONSTRAINT IF EXISTS ${NOMBRE}`);
  await knex.raw(`ALTER TABLE finance.charge_contracts ADD CONSTRAINT ${NOMBRE}
    CHECK (NOT (status IN ('confirmado', 'terminado') AND kind IN (${lista(TIPOS_CON_DOCUMENTO)}) AND document_storage_key IS NULL)) NOT VALID`);
};
