#!/usr/bin/env node
'use strict';
/**
 * `[CG.146]` — **`analytics.v_pago_salda_gasto`**: la liga entre el libro de Caja General y el
 * trámite del gasto. Lo que mide, contra una base real:
 *
 *   · la vista **no nace vacía** (control del INSTRUMENTO: con cero filas todo lo de abajo pasaría
 *     trivialmente y la prueba diría «bien» sobre nada);
 *   · universo = aplicaciones donde el que PAGA es un `X-D-26` y lo PAGADO es un gasto `XA1001`.
 *     ⭐ **Control negativo**: ni una aplicación de otro tipo (una factura de compra, una nota) se
 *     cuela — es lo que separa «los gastos que pagó» de «todo lo que pagó»;
 *   · ⭐ **Control positivo de conservación**: hay renglones del libro cuyo monto es EXACTAMENTE la
 *     suma de los gastos que la vista les atribuye (prod, 2026-12-04: `CG-2026-01230`, $1,292.63 =
 *     $20.00 + $201.00 + $1,071.63). Si la liga se armara por otra columna, esa suma no cuadraría;
 *   · ⭐ **Control negativo del otro lado**: un pago que sólo salda facturas de compra NO aparece;
 *   · el `up()` es **idempotente** y el `down()` quita la vista.
 *
 * ── ⛔ Dos modos, y la prueba DICE en cuál corrió ───────────────────────────────────────────
 *
 * La conexión a prod de una laptop es **`read-only`** (medido el 2026-12-04: `cannot execute
 * CREATE VIEW in a read-only transaction`), y eso es una protección, no un estorbo. Entonces:
 *
 *   · **Base escribible** → ejerce el `up()`/`down()` REALES dentro de una transacción que se
 *     revierte, y mide los controles sobre la vista creada.
 *   · **Base de sólo lectura** → corre el **mismo cuerpo** (`exports.CUERPO` de la migración, no
 *     una copia) como subconsulta y mide los mismos controles. Lo que NO puede decir —que el DDL
 *     aplica, que el `GRANT` queda, que el `down()` limpia— lo declara **NO MEDIDO**, nunca ✔.
 *
 * ⛔ **Lo que esta prueba no puede decir en ningún modo**: si el renglón del libro y el gasto son
 * «el mismo dinero» en sentido contable. Dice que la llave liga lo que Kepler ya ligó. El árbitro
 * de lo que se DEBE sigue siendo el saldo de `kdxe` (GOTCHAS §22).
 *
 * Sin base: **NO MEDIDO**, nunca ✔.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

const URL_BASE = process.env.DATABASE_URL_NEW || process.env.DATABASE_URL;
const MIGRACION = path.resolve(__dirname, '..', 'migrations-newdb', '20261204130951_cg146_vista_pago_salda_gasto.js');
const TENANT = '00000000-0000-0000-0000-00000000d01c';

let fallas = 0;
let medidos = 0;
let sinMedir = 0;
const ok = (cond, texto) => {
  medidos += 1;
  if (cond) { console.log(`  ✔ ${texto}`); return true; }
  fallas += 1;
  console.log(`  ✖ ${texto}`);
  return false;
};
const noMedido = (texto) => { sinMedir += 1; console.log(`  ⚠️ NO MEDIDO: ${texto}`); };

/** El host, sin credenciales: a dónde apunta una corrida no se hereda, se dice. */
function dondeApunta(u) {
  try { const x = new (require('url').URL)(u); return `${x.hostname}:${x.port || 5432}${x.pathname}`; }
  catch { return '(sin forma de URL)'; }
}

/**
 * Los controles, contra `fuente`: el nombre de la vista creada, o `(<cuerpo>)` como subconsulta.
 * Los mismos en los dos modos — que es lo que hace comparable al de sólo lectura.
 */
async function controles(trx, fuente) {
  const [{ n }] = (await trx.raw(`SELECT count(*)::int AS n FROM ${fuente} v`)).rows;
  /**
   * ⛔ **Cero filas tiene DOS causas y sólo una es una falla.** Medido el 2026-12-04 en el CI: la
   * base de `pruebas-db` se levanta desde cero, así que `kepler_ods.kdxf` EXISTE y está VACÍA — la
   * vista no puede traer nada y el control daba ✖ como si el predicado estuviera mal. La guarda de
   * arriba sólo miraba que la tabla existiera, y ése es un tercer caso que no contemplaba.
   * Con la fuente vacía no hay nada que medir: se DECLARA (regla 11), no se pinta rojo ni verde.
   */
  if (n === 0) {
    const [{ filas }] = (await trx.raw(`SELECT count(*)::int AS filas FROM kepler_ods.kdxf`)).rows;
    if (Number(filas) === 0) {
      noMedido('`kepler_ods.kdxf` está vacía (base levantada desde cero, sin ODS): la vista no puede traer filas y ningún control de abajo distingue nada.');
      return false;
    }
  }
  if (!ok(n > 0, `no nace vacía (${n} aplicaciones pago→gasto)`)) return false;

  const [{ tenants }] = (await trx.raw(`SELECT count(DISTINCT tenant_id)::int AS tenants FROM ${fuente} v`)).rows;
  ok(Number(tenants) === 1, `declara un solo tenant (${tenants})`);

  // ⭐ CONTROL NEGATIVO del universo. Primero se comprueba que el control TENGA casos: si no
  // hubiera ninguna aplicación de otro tipo, no estaría controlando nada.
  const [{ otros }] = (await trx.raw(`
    SELECT count(*)::int AS otros FROM kepler_ods.kdxf x
     WHERE btrim(x.c4::text) = '26'
       AND NOT (btrim(x.c7::text) = '10' AND btrim(x.c8::text) = '1')`)).rows;
  ok(Number(otros) > 0, `hay ${otros} aplicaciones de pago que NO son de gasto (con 0, el control no controlaría nada)`);

  /**
   * ⛔ El universo se comprueba por CONTEO, no uniendo la vista con su propia fuente: ese join
   * (24,827 × 35,140, sin índice por el `btrim`) se pasa del `statement_timeout` contra prod.
   * Misma pregunta, tres números: lo que la vista trae tiene que ser EXACTAMENTE lo que el
   * predicado promete, ni una fila más.
   */
  const [{ de_gasto, total_pagos }] = (await trx.raw(`
    SELECT count(*) FILTER (WHERE btrim(x.c7::text) = '10' AND btrim(x.c8::text) = '1')::int AS de_gasto,
           count(*)::int AS total_pagos
      FROM kepler_ods.kdxf x WHERE btrim(x.c4::text) = '26'`)).rows;
  ok(Number(n) === Number(de_gasto),
    `trae exactamente las aplicaciones de GASTO, ni una más: ${n} de ${total_pagos} aplicaciones de pago`);

  // ⭐ CONTROL POSITIVO de conservación: el renglón del libro suma EXACTO lo que se le atribuye.
  const c = (await trx.raw(`
    WITH libro AS (
      SELECT l.folio, l.sucursal, l.monto::numeric AS monto,
             split_part(l.origen_ref, '|', 3) AS pago_folio
        FROM finance.cash_ledger l
       WHERE l.tenant_id = ? AND l.deleted_at IS NULL AND l.estado <> 'cancelado'
         AND l.origen_ref LIKE '%|X-D-26|%'
    ), sumado AS (
      SELECT b.folio, b.monto, sum(v.aplicado) AS aplicado, count(*)::int AS gastos
        FROM libro b
        JOIN ${fuente} v ON v.sucursal = b.sucursal AND v.pago_folio = b.pago_folio
       GROUP BY b.folio, b.monto
    )
    SELECT count(*) FILTER (WHERE abs(monto - aplicado) < 0.005)::int AS cuadran,
           count(*) FILTER (WHERE abs(monto - aplicado) < 0.005 AND gastos > 1)::int AS cuadran_varios,
           count(*)::int AS ligados
      FROM sumado`, [TENANT])).rows[0] ?? {};
  if (Number(c.ligados ?? 0) === 0) {
    noMedido('esta base no tiene renglones del libro ligados a un pago: la conservación no se pudo medir.');
  } else {
    ok(Number(c.cuadran ?? 0) > 0,
      `${c.cuadran} de ${c.ligados} renglones del libro suman EXACTO lo que la vista les atribuye`);
    // El 1→N es el caso que de verdad ejercita la liga (un pago que salda varios gastos).
    ok(Number(c.cuadran_varios ?? 0) > 0,
      `y ${c.cuadran_varios} de ésos saldan VARIOS gastos`);
  }

  /**
   * ⭐ CONTROL NEGATIVO del otro lado, **sobre una muestra declarada**: 300 pagos que NO saldan
   * ningún gasto (sólo facturas de compra) no pueden aparecer en la vista. Se acota a 300 por la
   * misma razón que el de arriba —el universo entero no entra en el `statement_timeout`— y el
   * tamaño se dice, que es lo que lo hace citable.
   */
  const muestra = (await trx.raw(`
    SELECT x.sucursal, btrim(x.c6::text) AS pago_folio
      FROM kepler_ods.kdxf x
     WHERE btrim(x.c4::text) = '26'
       AND NOT (btrim(x.c7::text) = '10' AND btrim(x.c8::text) = '1')
     GROUP BY 1, 2
    HAVING count(*) FILTER (WHERE btrim(x.c7::text) = '10' AND btrim(x.c8::text) = '1') = 0
     LIMIT 300`)).rows;
  if (!muestra.length) {
    noMedido('esta base no tiene pagos que salden sólo facturas de compra: el control negativo no tuvo casos.');
  } else {
    const sucs = [...new Set(muestra.map((m) => m.sucursal))];
    const folios = [...new Set(muestra.map((m) => m.pago_folio))];
    const [{ mercancia }] = (await trx.raw(`
      SELECT count(*)::int AS mercancia FROM ${fuente} v
       WHERE v.sucursal = ANY(?::text[]) AND v.pago_folio = ANY(?::text[])`, [sucs, folios])).rows;
    ok(Number(mercancia) === 0,
      `ninguno de ${muestra.length} pagos que sólo saldan facturas de compra trae gastos (${mercancia})`);
  }
  return n;
}

async function main() {
  if (!URL_BASE) {
    noMedido('sin `DATABASE_URL_NEW` ni `DATABASE_URL`: la vista no se pudo ejercer.');
    return;
  }
  const knexLib = require('knex');
  const knex = knexLib({ client: 'pg', connection: URL_BASE, pool: { min: 0, max: 2 } });
  try {
    console.log(`[CG.146] analytics.v_pago_salda_gasto · base ${dondeApunta(URL_BASE)}`);

    const tieneOds = await knex.raw(`SELECT to_regclass('kepler_ods.kdxf') AS t`);
    if (!tieneOds.rows[0]?.t) {
      noMedido('esta base no tiene `kepler_ods.kdxf` (sin ODS): la vista no se crea ni se puede medir.');
      return;
    }

    const migracion = require(MIGRACION);
    /**
     * ⛔ El modo se pregunta ANTES de abrir la transacción, no se descubre fallando adentro: un
     * error de `read-only` **aborta la transacción entera** y todo lo que venga después se ignora
     * («current transaction is aborted»). O sea que descubrirlo por el fallo costaba la medición
     * completa, no sólo el DDL.
     */
    const [{ ro }] = (await knex.raw(`SELECT current_setting('transaction_read_only') AS ro`)).rows;
    let escribible = String(ro) !== 'on';
    /**
     * ⛔ Si la base DEJA escribir, el DDL sólo se ejerce contra un destino seguro (`[IDG.1]`).
     * Un `CREATE VIEW` revertido es inofensivo, pero la guarda no se saltea por «es inofensivo»:
     * el 2026-08-29 el suite corrió con el `.env` apuntando a prod y dejó filas reales. Contra
     * prod la prueba baja sola al modo de sólo lectura y lo declara.
     */
    if (escribible) {
      try {
        require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cg146-pago-salda-gasto', { url: URL_BASE });
      } catch {
        escribible = false;
        console.log('  ⓘ destino NO seguro para escribir: se mide en modo lectura.');
      }
    }

    /**
     * ⛔ **«Como estaba» es un estado MEDIDO, no la constante «no existe».** Medido el 2026-12-04:
     * en el CI la base se levanta aplicando TODAS las migraciones, así que la vista ya existe
     * cuando esta prueba arranca; el control de abajo afirmaba que tras el ROLLBACK no debía
     * existir y daba ✖ cuando la base había quedado, correctamente, idéntica. Un control que
     * compara contra una constante mide el entorno, no el cambio.
     */
    const antes = !!(await knex.raw(`SELECT to_regclass('analytics.v_pago_salda_gasto') AS t`)).rows[0]?.t;

    await knex.transaction(async (trx) => {
      if (escribible) {
        await migracion.up(trx);
        const existe = await trx.raw(`SELECT to_regclass('analytics.v_pago_salda_gasto') AS t`);
        if (!ok(!!existe.rows[0]?.t, 'la vista existe después del `up()`')) throw new Error('rollback');

        const n = await controles(trx, 'analytics.v_pago_salda_gasto');
        if (n !== false) {
          await migracion.up(trx); // idempotencia
          const [{ n2 }] = (await trx.raw(`SELECT count(*)::int AS n2 FROM analytics.v_pago_salda_gasto`)).rows;
          ok(Number(n2) === Number(n), `idempotente: el segundo \`up()\` deja las mismas ${n} filas (${n2})`);
        }
        await migracion.down(trx);
        const tras = await trx.raw(`SELECT to_regclass('analytics.v_pago_salda_gasto') AS t`);
        ok(!tras.rows[0]?.t, 'el `down()` quita la vista');
      } else {
        console.log('  ⓘ base de SÓLO LECTURA: se mide el cuerpo de la migración como subconsulta.');
        await controles(trx, `(${migracion.CUERPO})`);
        noMedido('el DDL (`CREATE VIEW`, `GRANT`), la idempotencia del `up()` y el `down()`: esta base no deja escribir.');
      }
      throw new Error('rollback'); // ⛔ a propósito: la prueba no deja nada en la base.
    }).catch((e) => { if (e?.message !== 'rollback') throw e; });

    if (escribible) {
      const despues = !!(await knex.raw(`SELECT to_regclass('analytics.v_pago_salda_gasto') AS t`)).rows[0]?.t;
      ok(despues === antes, `tras el ROLLBACK la base quedó como estaba (la vista ${antes ? 'ya existía y sigue' : 'no existía y no'} existiendo${despues === antes ? '' : `, pero ahora ${despues ? 'existe' : 'no existe'}`})`);
    }
  } finally {
    await knex.destroy();
  }
}

main()
  .then(() => {
    console.log(`\n[CG.146] ${medidos - fallas} ✓ / ${fallas} ✗ / ${sinMedir} NO MEDIDO`);
    process.exit(fallas ? 1 : 0);
  })
  .catch((e) => { console.error('[CG.146] ERROR:', e.message); process.exit(1); });
