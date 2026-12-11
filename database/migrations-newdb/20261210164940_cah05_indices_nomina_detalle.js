'use strict';
/**
 * `[CAH.0.5]` — **Registra** el índice que hace barato el recibo de nómina por persona. No lo
 * crea: lo VERIFICA, y falla si no está o si quedó inválido.
 *
 * ── Por qué no lo crea ──────────────────────────────────────────────────────────────────────
 *
 * Dos razones, las dos medidas:
 *
 *  1. **Rol.** Esta migración corre dentro del pod de la api, con el rol de la aplicación.
 *     `contpaqi_nom` es de `postgres` (ACL `{postgres=UC/postgres}`): desde acá no se puede
 *     crear un índice sobre sus tablas.
 *  2. **Candado.** `aplicar-migracion.sh` fija `lock_timeout` en 15 s a propósito. Un
 *     `CREATE INDEX CONCURRENTLY` que pierde esa carrera **deja el índice en estado `INVALID`**:
 *     el motor lo mantiene en cada escritura y no sirve para leer (skill `entrega` §5).
 *
 * Se creó antes, fuera del aplicador, como `postgres`, el 2026-12-10 (1.1 s, sin transacciones
 * viejas en el camino y sin restos inválidos previos):
 *
 *     ssh superoot@192.168.0.222 "PGOPTIONS='-c lock_timeout=900000 -c statement_timeout=0' \
 *       sh ~/ops/prod/pgprod.sh -At -c \
 *       'CREATE INDEX CONCURRENTLY IF NOT EXISTS add_nomina_numempleado_repo_idx
 *          ON contpaqi_nom.add_nomina (numempleadorec, _repo)'"
 *
 * ── Lo medido, antes y después (pg-prod, sólo lectura, `system_identifier` 7688376744939610156)
 *
 * Con `EXPLAIN (ANALYZE, BUFFERS)` sobre `contpaqi_ods.v_nomina_detalle_concepto`:
 *
 * | consulta | antes | después |
 * |---|---:|---:|
 * | el saldo de UNA persona | 1,272 ms | **~285 ms** |
 * | las líneas de UN recibo | 180 ms | ~200 ms (igual) |
 * | el cuadre de un mes | 284 ms | ~305 ms (igual) |
 *
 * ⭐ **La evidencia dura no es el reloj, es el cambio de plan**, que sí es inequívoco: antes el
 * plan recorría entero el detalle y después **pinchaba la cabecera 60,457 veces** por su PK para
 * tirar el 99 % por `numempleadorec` (1,622 ms de los 1,272 de ejecución eran esa I/O, en
 * paralelo). Ahora abre por este índice con los **483 documentos** de la persona y hace un hash
 * join. El tramo de los 60,457 pinchazos desapareció. ⚠️ El reloj, en cambio, está sesgado: la
 * medición de «antes» corrió con la caché más fría.
 *
 * ── Lo que NO se indexó, y por qué (que un recorte es una afirmación) ───────────────────────
 *
 * ⛔ **`add_nomina_detalle (guiddocument, _repo)`** — el índice que el plan del frente pedía
 * originalmente. Medido: el lado de la cabecera **ya tenía el suyo** (`add_nomina_pkey` es justo
 * `(guiddocument, _repo)`), así que ése no entraba en la consulta de la pantalla. Lo que queda
 * hoy, y lo único que él quitaría, es el recorrido de las 2.06 M filas del detalle — **100 MB
 * para ganar ~280 ms en una consulta que todavía ningún código llama**, porque la pantalla no
 * existe. Se decide cuando exista y se pueda medir la mezcla real.
 *
 * ⛔ **`add_nomina_detalle (clave, _repo)`** — los códigos `056`/`057` son el ~9 % de las filas;
 * con esa selectividad el planificador seguiría prefiriendo el recorrido completo. Si alguna vez
 * hace falta, la opción barata es un índice **parcial** sobre esos dos conceptos (~6 MB), y se
 * mide antes.
 *
 * Idempotente: no escribe nada. Verifica.
 *
 * @param { import("knex").Knex } knex
 */

const ESPERADOS = [
  {
    indice: 'add_nomina_numempleado_repo_idx',
    tabla: 'contpaqi_nom.add_nomina',
    columnas: '(numempleadorec, _repo)',
    para: 'abrir por persona sin recorrer el detalle entero',
  },
];

exports.up = async function up(knex) {
  const { rows } = await knex.raw(
    `select i.relname as indice, x.indisvalid as valido, pg_relation_size(x.indexrelid) as bytes
       from pg_index x
       join pg_class i on i.oid = x.indexrelid
       join pg_namespace ni on ni.oid = i.relnamespace
      where ni.nspname = 'contpaqi_nom' and i.relname = any(?)`,
    [ESPERADOS.map((e) => e.indice)],
  );
  const por = new Map(rows.map((r) => [r.indice, r]));

  const faltan = [];
  const invalidos = [];
  for (const e of ESPERADOS) {
    const v = por.get(e.indice);
    if (!v) { faltan.push(e); continue; }
    if (!v.valido) { invalidos.push(e); continue; }
    const mb = (Number(v.bytes) / 1024 / 1024).toFixed(1);
    console.log(`[CAH.0.5] ✓ ${e.indice} — ${e.tabla} ${e.columnas}, ${mb} MB · ${e.para}`);
  }

  // ⛔ Un índice INVALID es peor que no tenerlo: se mantiene en cada escritura y no se usa para
  //    leer. No se "arregla" desde acá: se tira con DROP INDEX CONCURRENTLY y se vuelve a crear.
  if (invalidos.length) {
    throw new Error(
      `[CAH.0.5] ${invalidos.length} índice(s) en estado INVALID: ${invalidos.map((e) => e.indice).join(', ')}.\n` +
      '   Tiralos con DROP INDEX CONCURRENTLY como postgres y volvé a crearlos con lock_timeout alto\n' +
      '   (ver el encabezado de esta migración). NO se registra el ledger con un índice inválido.',
    );
  }
  if (faltan.length) {
    throw new Error(
      `[CAH.0.5] falta(n) ${faltan.length} índice(s): ${faltan.map((e) => e.indice).join(', ')}.\n` +
      '   Se crean ANTES de aplicar esta migración, fuera del aplicador y como postgres: el\n' +
      '   encabezado de este archivo trae el comando exacto. Esta migración sólo registra que ya\n' +
      '   está — no lo crea, y no dice verde sin verlo.',
    );
  }
  console.log(`[CAH.0.5] el índice está y es válido (${ESPERADOS.length} de ${ESPERADOS.length}).`);
};

/** No creó nada, así que no hay nada que deshacer. El índice se tira a mano, con CONCURRENTLY. */
exports.down = async function down(knex) {
  void knex;
  console.log('[CAH.0.5] esta migración no creó objetos: no hay nada que deshacer.');
};
