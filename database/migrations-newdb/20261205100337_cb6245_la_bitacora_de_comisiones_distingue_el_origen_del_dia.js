/**
 * `[CB.62.45]` **La bitácora aprende a distinguir el ORIGEN del día — tramo 1 de 2.**
 *
 * ⛔⛔ **El defecto, probado el 2026-12-05 en tres eslabones.** El armador agrupa los cargos con la llave
 * `sucursal | día | acreedor | ORIGEN` —y su comentario dice por qué: *«un día medido y un día derivado no
 * se mezclan en un solo gasto, porque su comentario afirma cosas distintas y uno solo no podría decir la
 * verdad por los dos»*—. La bitácora, en cambio, tiene `PRIMARY KEY (tenant_id, sucursal, dia_venta,
 * acreedor)`, **sin origen**, y el escritor inserta con `.onConflict(...).ignore()`. Resultado: cuando un
 * mismo día produce los dos grupos, **el segundo se ignora en silencio**: no queda renglón, no se reintenta,
 * no aparece como detenido. Desaparece.
 *
 * *Cifra: de los $16,273.96 de comisión que nadie escribió, **$13,325.50 (178 cargos) tienen su `U-A-5`
 * capturado y cuadrando al centavo** — el dato estaba completo y aun así no se escribieron. El caso que lo
 * destapó: Morelia Abastos, cargos del 17-nov, terminal 5096838; tres bloques cuyo `U-A-5` dice sólo
 * «TARJETAS» (no trae el día de venta) salen por el camino de la terminal y chocan contra el día que ya
 * existía resuelto por depósito.*
 *
 * ⭐ **Por qué este tramo NO toca la llave primaria.** Cambiarla ahora rompería la API que está desplegada:
 * su `.onConflict(['tenant_id','sucursal','dia_venta','acreedor'])` exige un índice único sobre esas cuatro
 * columnas, y Postgres falla con *«no unique or exclusion constraint matching the ON CONFLICT
 * specification»*. Así que acá sólo se **agrega** la columna y su índice único de cinco: ensanchar es
 * compatible con lo que ya corre. La PK se cambia en el tramo 2, **después** de que esté desplegado el
 * código que ya no nombra columnas en el conflicto.
 *
 * ⬜ **NO MEDIDO y declarado:** las filas que ya existen se marcan `deposito` por defecto. No se derivó el
 * origen real de cada una desde Kepler. Es inocuo para el comportamiento: las 119 están en estado
 * `escrito`, que no es retomable, así que el motor no vuelve a tocarlas.
 */
const TABLA = 'bank_commission_kepler_days';
const IX = 'bank_commission_kepler_days_origen_uq';

exports.up = async function up(knex) {
  const hay = await knex.schema.withSchema('finance').hasTable(TABLA);
  if (!hay) { console.log('[CB.62.45] finance.' + TABLA + ' no existe todavía: nada que hacer'); return; }

  const tieneColumna = await knex.schema.withSchema('finance').hasColumn(TABLA, 'origen');
  if (tieneColumna) {
    console.log('[CB.62.45] la columna «origen» ya existe: no se agrega otra vez');
  } else {
    await knex.schema.withSchema('finance').alterTable(TABLA, (t) => {
      t.text('origen').notNullable().defaultTo('deposito');
    });
    console.log('[CB.62.45] columna «origen» agregada (default «deposito» para lo que ya estaba)');
  }

  // ⛔ El CHECK va por fuera de knex: `alterTable` no expresa un check con IF NOT EXISTS, y repetirlo
  // en una migración idempotente tiene que poder correrse dos veces sin reventar.
  await knex.raw(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bank_commission_kepler_days_origen_chk') THEN
        ALTER TABLE finance.bank_commission_kepler_days
          ADD CONSTRAINT bank_commission_kepler_days_origen_chk CHECK (origen IN ('deposito', 'terminal'));
      END IF;
    END $$;`);

  // El índice único de CINCO columnas: es el que será la PK en el tramo 2. Se crea ya para que, si dos
  // días del mismo origen chocaran, el choque salga ahora y no al cambiar la llave.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${IX}
    ON finance.bank_commission_kepler_days (tenant_id, sucursal, dia_venta, acreedor, origen)`);
  console.log('[CB.62.45] índice único de cinco columnas listo (la PK de cuatro sigue intacta: la API desplegada la necesita)');

  const { rows } = await knex.raw(
    "SELECT origen, count(*)::int AS n FROM finance.bank_commission_kepler_days GROUP BY origen ORDER BY origen");
  for (const r of rows) console.log(`[CB.62.45] control · ${r.n} día(s) con origen «${r.origen}»`);
  console.log('[CB.62.45] ⬜ el origen de los días anteriores a esta migración NO se midió: quedan como «deposito» y ninguno es retomable');
};

exports.down = async function down(knex) {
  const hay = await knex.schema.withSchema('finance').hasTable(TABLA);
  if (!hay) return;
  await knex.raw(`DROP INDEX IF EXISTS finance.${IX}`);
  await knex.raw('ALTER TABLE finance.bank_commission_kepler_days DROP CONSTRAINT IF EXISTS bank_commission_kepler_days_origen_chk');
  if (await knex.schema.withSchema('finance').hasColumn(TABLA, 'origen')) {
    await knex.schema.withSchema('finance').alterTable(TABLA, (t) => { t.dropColumn('origen'); });
  }
  console.log('[CB.62.45] down · columna, check e índice retirados');
};
