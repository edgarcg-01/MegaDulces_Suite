/**
 * `[CB.62.45]` **La llave de la bitácora de comisiones pasa a cinco columnas — tramo 2 de 2.**
 *
 * El armador agrupa los cargos con `sucursal | día | acreedor | ORIGEN`, a propósito: un día medido por
 * su depósito y uno derivado de su terminal **afirman cosas distintas**, y un solo gasto no podría decir
 * la verdad por los dos. La bitácora nació con `PRIMARY KEY (tenant_id, sucursal, dia_venta, acreedor)`,
 * sin origen, y el escritor inserta con `ON CONFLICT DO NOTHING`: cuando un mismo día producía sus dos
 * grupos, **el segundo desaparecía en silencio** — sin renglón, sin reintento, sin figurar como detenido.
 *
 * El tramo 1 (`20261205100337`) agregó la columna, su CHECK y el índice único de cinco **sin tocar la
 * PK**, porque la API desplegada entonces exigía un índice único sobre las cuatro. Este tramo cierra el
 * arreglo: la llave de cinco pasa a ser la primaria, y la base deja de permitir que un grupo pise al otro.
 *
 * ⛔⛔ **ORDEN: esta migración va DESPUÉS de desplegar el código que lee y escribe con la llave de cinco.**
 * Con la PK de cinco y el código viejo, un `where` de cuatro columnas podría alcanzar dos renglones y
 * `reclamar` leería «no se pudo reclamar» sin que nadie entienda por qué.
 *
 * ── Lo medido en prod antes de escribirla (sólo lectura, system_identifier 7688376744939610156, 2026-12-06) ──
 *  · PK actual: `PRIMARY KEY (tenant_id, sucursal, dia_venta, acreedor)` — cuatro columnas.
 *  · **Cero** claves foráneas apuntan a esta tabla, así que soltar la PK no arrastra nada.
 *  · **Cero** tripletas `(tenant_id, sucursal, dia_venta, acreedor)` repetidas (la PK de cuatro lo garantiza),
 *    o sea que el índice único de cinco ya está poblado y no hay choque posible al promoverlo.
 *  · 123 renglones, los 123 con `origen = 'deposito'`.
 *
 * ⭐ **No se crea un índice nuevo: se PROMUEVE el que ya existe.** `ADD CONSTRAINT … PRIMARY KEY USING
 * INDEX` reutiliza `bank_commission_kepler_days_origen_uq` en vez de reconstruirlo, así que el lock dura
 * lo que tarda el catálogo y no lo que tardaría reindexar.
 *
 * ⬜ **NO MEDIDO y declarado:** el camino `terminal` todavía no se ha ejercido en prod (123 de 123 son
 * `deposito`), así que esta llave aún no ha tenido que separar dos grupos de verdad. Lo que sí queda
 * probado es que la base ya **no deja** que el segundo se pierda.
 */
const TABLA = 'finance.bank_commission_kepler_days';
const PK = 'bank_commission_kepler_days_pkey';
const IX5 = 'bank_commission_kepler_days_origen_uq';
const COLS5 = ['tenant_id', 'sucursal', 'dia_venta', 'acreedor', 'origen'];

/** Las columnas de la PK vigente, en orden. `[]` si no hay. */
async function columnasDeLaPk(knex) {
  const { rows } = await knex.raw(
    `SELECT a.attname AS col
       FROM pg_constraint c
       JOIN unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord) ON true
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
      WHERE c.conrelid = ?::regclass AND c.contype = 'p'
      ORDER BY k.ord`, [TABLA]);
  return rows.map((r) => String(r.col));
}

exports.up = async function up(knex) {
  const hay = await knex.schema.withSchema('finance').hasTable('bank_commission_kepler_days');
  if (!hay) { console.log('[CB.62.45] ' + TABLA + ' no existe: nada que hacer'); return; }

  const antes = await columnasDeLaPk(knex);
  console.log(`[CB.62.45] PK antes: (${antes.join(', ') || 'ninguna'})`);
  if (antes.length === 5 && COLS5.every((c, i) => antes[i] === c)) {
    console.log('[CB.62.45] la PK ya es de cinco columnas: no se toca');
    return;
  }

  // ⛔ El control que DISTINGUE: si existiera una FK contra esta tabla, soltar la PK la rompería. Se mide
  //    acá y no se supone, porque una FK puede haber nacido entre que se escribió esto y que se aplica.
  const { rows: fks } = await knex.raw(
    `SELECT conname, conrelid::regclass::text AS tabla FROM pg_constraint WHERE confrelid = ?::regclass`, [TABLA]);
  if (fks.length) {
    throw new Error(`[CB.62.45] ⛔ ${fks.length} clave(s) foránea(s) apuntan a ${TABLA} `
      + `(${fks.map((f) => `${f.tabla}.${f.conname}`).join(', ')}). Cambiar la PK las rompería: se para.`);
  }
  console.log('[CB.62.45] control · 0 claves foráneas apuntan a esta tabla');

  // ⛔ Y el segundo control: el índice de cinco tiene que existir y estar válido, porque la PK se va a
  //    apoyar en ÉL. Si el tramo 1 no corrió, esto para en vez de inventar un índice a destiempo.
  const { rows: ix } = await knex.raw(
    `SELECT i.indisvalid, i.indisunique FROM pg_class c JOIN pg_index i ON i.indexrelid = c.oid
      WHERE c.relname = ? AND c.relnamespace = 'finance'::regnamespace`, [IX5]);
  if (!ix.length) throw new Error(`[CB.62.45] ⛔ falta el índice ${IX5}: el tramo 1 (20261205100337) no se aplicó`);
  if (!ix[0].indisvalid || !ix[0].indisunique) throw new Error(`[CB.62.45] ⛔ ${IX5} no es un índice único válido`);
  console.log(`[CB.62.45] control · ${IX5} existe, es único y está válido`);

  const [{ n: filas }] = (await knex.raw(`SELECT count(*)::int AS n FROM ${TABLA}`)).rows;

  // Soltar la PK vieja borra su índice; después el de cinco toma su nombre y se promueve. Todo dentro de
  // la transacción de la migración: no hay ventana en la que la tabla quede sin llave única.
  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ${PK}`);
  await knex.raw(`ALTER INDEX finance.${IX5} RENAME TO ${PK}`);
  await knex.raw(`ALTER TABLE ${TABLA} ADD CONSTRAINT ${PK} PRIMARY KEY USING INDEX ${PK}`);

  const despues = await columnasDeLaPk(knex);
  if (despues.length !== 5 || !COLS5.every((c, i) => despues[i] === c)) {
    throw new Error(`[CB.62.45] ⛔ la PK quedó en (${despues.join(', ')}) y se esperaba (${COLS5.join(', ')})`);
  }
  console.log(`[CB.62.45] PK después: (${despues.join(', ')}) · ${filas} renglón(es) conservados`);

  const { rows: porOrigen } = await knex.raw(
    `SELECT origen, count(*)::int AS n FROM ${TABLA} GROUP BY origen ORDER BY origen`);
  for (const r of porOrigen) console.log(`[CB.62.45] control · ${r.n} día(s) con origen «${r.origen}»`);
  console.log('[CB.62.45] ⬜ NO MEDIDO: el camino «terminal» aún no se ha ejercido en prod; la llave ya lo admite');
};

exports.down = async function down(knex) {
  const hay = await knex.schema.withSchema('finance').hasTable('bank_commission_kepler_days');
  if (!hay) return;
  const antes = await columnasDeLaPk(knex);
  if (antes.length === 4) { console.log('[CB.62.45] down · la PK ya es de cuatro: no se toca'); return; }

  // ⛔ Volver atrás NO siempre se puede, y eso se dice en vez de perder datos: si ya existe un día con sus
  //    dos grupos, la llave de cuatro no los admite. Antes de 2026-12-06 no había ninguno; después, puede.
  const [{ n }] = (await knex.raw(
    `SELECT count(*)::int AS n FROM (SELECT 1 FROM ${TABLA}
       GROUP BY tenant_id, sucursal, dia_venta, acreedor HAVING count(*) > 1) x`)).rows;
  if (n > 0) {
    throw new Error(`[CB.62.45] ⛔ no se puede volver a la PK de cuatro: ${n} día(s) ya tienen sus DOS grupos. `
      + 'Volver atrás exigiría borrar uno de los dos, y eso no lo decide una migración.');
  }

  await knex.raw(`ALTER TABLE ${TABLA} DROP CONSTRAINT IF EXISTS ${PK}`);
  await knex.raw(`ALTER TABLE ${TABLA} ADD CONSTRAINT ${PK} PRIMARY KEY (tenant_id, sucursal, dia_venta, acreedor)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${IX5} ON ${TABLA} (${COLS5.join(', ')})`);
  console.log('[CB.62.45] down · PK de vuelta a cuatro columnas, índice de cinco repuesto');
};
