'use strict';
/**
 * `[VAC.MAY.1]` — Índice para que el verificador lea el mayoreo de `analytics.v_label_presentations`
 * producto por producto sin barrer la escalera entera.
 *
 * El verificador de precios deja de sacar el mayoreo de `analytics.v_label_prices` (dos columnas,
 * pieza y paquete, con los niveles de cliente aplastados) y lo saca de la MISMA vista que la
 * etiquetera, `analytics.v_label_presentations`, presentación por presentación. Esa vista filtra
 * `kepler_ods.kdpv_prod_util` por `btrim(sucursal)` y `btrim(c1)`, y la tabla sólo tiene la llave
 * primaria sobre las columnas crudas `(sucursal, c1, c2, c3)` y un índice por `c1`: ninguno sirve
 * para una expresión con `btrim`, así que cada escaneo hacía cuatro Parallel Seq Scan sobre la
 * escalera.
 *
 * Un índice NO es una copia (regla 2): no duplica el dato ni agrega lag; sólo cuesta un poco en el
 * UPSERT del replicador, igual que `ix_kdii_suc_sku` y los de `[VAC.P1]` (mig 20261107115424).
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-23) ────────────────────────────────────────
 *  · `kdpv_prod_util`: ~358 mil filas. Leer UN producto de `v_label_presentations`: 245–315 ms,
 *    con cuatro Parallel Seq Scan sobre la escalera (el filtro SÍ baja hasta ella: lo que falta
 *    es el índice). La misma lectura en `v_label_prices`: 3–4 ms.
 *  · Plan con este índice (base local, tabla vacía, `enable_seqscan = off`, ROLLBACK): las cuatro
 *    lecturas de la escalera pasan a Index Scan sobre él. O sea la expresión casa con la de la
 *    vista. El tiempo en prod se mide al aplicarla.
 *
 * ⛔ Las expresiones tienen que ser IDÉNTICAS a las de la vista (`btrim(u.sucursal)`,
 *    `btrim(u.c1)` en `20261007155746_label_presentations_nivel_publico.js`): si cambian allá,
 *    cambian aquí, o el índice deja de aplicar en silencio y vuelve el barrido.
 *
 * CONCURRENTLY + `transaction:false`: el CDC le escribe a la escalera en vivo y un CREATE INDEX
 * normal lo bloquearía mientras dura. Un CONCURRENTLY que falla deja el índice INVÁLIDO y
 * `IF NOT EXISTS` lo daría por hecho: por eso se borra antes si quedó inválido. Si el aplicador
 * corta por `lock_timeout`, se crea a mano con margen (skill `entrega` §5) y luego se corre esta
 * migración, que lo encuentra hecho y registra el ledger.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.config = { transaction: false };

const NOMBRE = 'ix_kdpv_prod_util_suc_sku_btrim';
const DEF = `ON kepler_ods.kdpv_prod_util ((btrim(sucursal)), (btrim(c1)))`;

exports.up = async function up(knex) {
  await knex.raw(`SET lock_timeout = '5s'`);
  try {
    const { rows } = await knex.raw(
      `SELECT i.indisvalid FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'kepler_ods' AND c.relname = ?`, [NOMBRE]);
    if (rows[0] && rows[0].indisvalid === false) {
      await knex.raw(`DROP INDEX CONCURRENTLY IF EXISTS kepler_ods.${NOMBRE}`);
    }
    await knex.raw(`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${NOMBRE} ${DEF}`);
  } finally {
    await knex.raw(`RESET lock_timeout`);
  }

  // La prueba negativa del propio paso (como `20260924170000_kdpv_prod_util_cov_idx.js`): que
  // reviente acá y no en el verificador, que sin el índice tarda diez veces más por escaneo.
  const { rows } = await knex.raw(
    `SELECT indisvalid, indisready FROM pg_index WHERE indexrelid = to_regclass('kepler_ods.${NOMBRE}')`);
  if (!rows.length || rows[0].indisvalid !== true || rows[0].indisready !== true) {
    throw new Error(`${NOMBRE} quedó INVÁLIDO: el planificador no lo usa y aun así se mantiene en cada `
      + 'escritura de la escalera. Hacerle DROP INDEX CONCURRENTLY y volver a correr esta migración.');
  }

  await knex.raw(`COMMENT ON INDEX kepler_ods.${NOMBRE} IS `
    + `'[VAC.MAY.1] Sirve a analytics.v_label_presentations filtrada por plaza y clave: el verificador `
    + `de precios (kp.service datosDeEtiqueta) y la etiquetera. Las expresiones son las de la vista `
    + `(btrim(sucursal), btrim(c1)); si la vista cambia, este indice queda INERTE.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP INDEX CONCURRENTLY IF EXISTS kepler_ods.${NOMBRE}`);
};
