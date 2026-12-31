/**
 * `[CAH.1.7]` **La baja y el cierre también se entregan en efectivo** (Edgar, 2026-12-29).
 *
 * A quien no cobra su nómina por banco se le entrega su liquidación de baja, o lo suyo del cierre del
 * ciclo, en efectivo desde la caja de la caja de ahorro: la MISMA caja que entrega préstamos, aparte de
 * Caja General, con las mismas reglas que el préstamo en efectivo (`cah17`):
 *
 *   - sólo con **motivo escrito**;
 *   - **contado por billete y moneda** en el asiento del libro (`cashbook_entry_id`, que ya existía: el
 *     asiento de la entrega es la salida de la caja);
 *   - **firmado por quien recibe** y por **un testigo** de Servicios al Personal, que es otra persona.
 *
 * Agrega cuatro columnas a `hr.savings_withdrawals` y a `hr.savings_closing_lines`, y cambia sus
 * candados de medio y de entrega para que «efectivo» sea un medio con dinero. Lo entregado sigue sin
 * editarse: las guardias de `cah18` y `cah19` comparan la fila entera.
 *
 * ⛔ Sin cifras del negocio: el repo es público.
 */
const TAG = '[cah21_efectivo_de_baja_y_cierre]';
const TABLAS = ['savings_withdrawals', 'savings_closing_lines'];
const MEDIOS = ['transferencia', 'efectivo', 'sin_dinero'];
const MEDIOS_ANTES = ['transferencia', 'sin_dinero'];
const lista = (xs) => xs.map((x) => `'${String(x).replace(/'/g, "''")}'`).join(',');
const noVacio = (col) => `${col} IS NOT NULL AND btrim(${col}) <> ''`;
const firma = (col) => `${col} IS NOT NULL AND ${col} LIKE 'data:image/png;base64,%' AND length(${col}) > 100`;

const COLUMNAS = [
  ['cash_reason', 'text', 'Por qué se entregó en efectivo y no por transferencia a su cuenta de nómina (obligatorio en efectivo).'],
  ['cash_recipient_signature_png', 'text', 'La firma de quien recibe el efectivo, trazada en pantalla (data:image/png;base64).'],
  ['cash_witness_user_id', 'uuid', 'El testigo de la entrega en efectivo: una persona de Servicios al Personal con la llave de testigo, distinta de quien entrega.'],
  ['cash_witness_signature_png', 'text', 'La firma del testigo de la entrega en efectivo.'],
];

const candados = (t) => [
  ['medio_ck', `delivery_method IS NULL OR delivery_method IN (${lista(MEDIOS)})`],
  // Con dinero, el medio es transferencia o efectivo; sin dinero, «sin_dinero». El asiento existe si algo se movió.
  ['entrega_ck', `CASE WHEN status = 'entregado' THEN
        delivered_by IS NOT NULL AND delivered_at IS NOT NULL AND delivery_method IS NOT NULL
        AND (delivery_method IN ('transferencia', 'efectivo')) = (payout_minor > 0)
        AND ((cashbook_entry_id IS NOT NULL) = (offset_minor + payout_minor > 0))
      ELSE delivered_by IS NULL AND delivered_at IS NULL AND delivery_method IS NULL${t === 'savings_closing_lines' ? ' AND cashbook_entry_id IS NULL' : ''} END`],
  // El efectivo trae su motivo, las dos firmas y un testigo que no es quien entrega; lo demás no las trae.
  ['efectivo_ck', `(delivery_method IS NOT DISTINCT FROM 'efectivo')
        = (${noVacio('cash_reason')} AND ${firma('cash_recipient_signature_png')}
           AND cash_witness_user_id IS NOT NULL AND cash_witness_user_id IS DISTINCT FROM delivered_by
           AND ${firma('cash_witness_signature_png')})
      AND (delivery_method IS NOT DISTINCT FROM 'efectivo'
           OR (cash_reason IS NULL AND cash_recipient_signature_png IS NULL AND cash_witness_user_id IS NULL AND cash_witness_signature_png IS NULL))`],
];

/** Los candados como los dejaron `cah18` y `cah19`, para deshacer. */
const candadosAntes = (t) => [
  ['medio_ck', `delivery_method IS NULL OR delivery_method IN (${lista(MEDIOS_ANTES)})`],
  ['entrega_ck', `CASE WHEN status = 'entregado' THEN
        delivered_by IS NOT NULL AND delivered_at IS NOT NULL AND delivery_method IS NOT NULL
        AND (delivery_method = 'transferencia') = (payout_minor > 0)
        AND ((cashbook_entry_id IS NOT NULL) = (offset_minor + payout_minor > 0))
      ELSE delivered_by IS NULL AND delivered_at IS NULL AND delivery_method IS NULL${t === 'savings_closing_lines' ? ' AND cashbook_entry_id IS NULL' : ''} END`],
];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const t of TABLAS) {
    if (!(await knex.schema.withSchema('hr').hasTable(t))) throw new Error(`${TAG} falta hr.${t}: aplica antes cah18 y cah19`);
    for (const [col, tipo, comentario] of COLUMNAS) {
      if (!(await knex.schema.withSchema('hr').hasColumn(t, col))) {
        await knex.raw(`ALTER TABLE hr.${t} ADD COLUMN ${col} ${tipo}`);
      }
      // COMMENT no acepta parámetros: el texto va como literal, con sus comillas duplicadas.
      await knex.raw(`COMMENT ON COLUMN hr.${t}.${col} IS '${comentario.replace(/'/g, "''")}'`);
    }
    for (const [nombre, def] of candados(t)) {
      await knex.raw(`ALTER TABLE hr.${t} DROP CONSTRAINT IF EXISTS ${t}_${nombre}`);
      await knex.raw(`ALTER TABLE hr.${t} ADD CONSTRAINT ${t}_${nombre} CHECK (${def})`);
    }
  }
  console.log(`${TAG} la baja y el cierre aceptan entregarse en efectivo, con motivo, firmas y testigo`);
};

exports.down = async function down(knex) {
  for (const t of TABLAS) {
    if (!(await knex.schema.withSchema('hr').hasTable(t))) continue;
    const { rows: [c] } = await knex.raw(`SELECT count(*)::int AS n FROM hr.${t} WHERE delivery_method = 'efectivo'`);
    if (c.n > 0) throw new Error(`${TAG} hr.${t} tiene ${c.n} entrega(s) en efectivo: no se deshace`);
    await knex.raw(`ALTER TABLE hr.${t} DROP CONSTRAINT IF EXISTS ${t}_efectivo_ck`);
    for (const [nombre, def] of candadosAntes(t)) {
      await knex.raw(`ALTER TABLE hr.${t} DROP CONSTRAINT IF EXISTS ${t}_${nombre}`);
      await knex.raw(`ALTER TABLE hr.${t} ADD CONSTRAINT ${t}_${nombre} CHECK (${def})`);
    }
    for (const [col] of COLUMNAS) await knex.raw(`ALTER TABLE hr.${t} DROP COLUMN IF EXISTS ${col}`);
  }
};
