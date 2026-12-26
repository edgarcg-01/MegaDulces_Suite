/**
 * `[PDV.SIM]` La apertura y el corte de la caja también los autoriza la encargada (DT5 y reglas de Edgar, 2026-12-26).
 * `commercial.pos_approvals.act` admite dos actos más. No toca filas: sólo ensancha lo que se acepta, así que el código
 * que ya está en prod sigue escribiendo igual.
 */
const TABLA = 'commercial.pos_approvals';
const CK = 'pos_approvals_act_chk';
const ANTES = ['quitar', 'bajar', 'cancelar', 'devolver', 'retiro'];
const NUEVOS = ['apertura', 'corte'];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

exports.up = async function up(knex) {
  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ${CK}, ADD CONSTRAINT ${CK} CHECK (act IN (${lista([...ANTES, ...NUEVOS])}))`);
};

exports.down = async function down(knex) {
  const { rows: [r] } = await knex.raw(`SELECT count(*)::int AS n FROM ${TABLA} WHERE act IN (${lista(NUEVOS)})`);
  if (r.n) throw new Error(`Hay ${r.n} autorizaciones de apertura o corte: no se borran para volver atrás.`);
  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ${CK}, ADD CONSTRAINT ${CK} CHECK (act IN (${lista(ANTES)}))`);
};
