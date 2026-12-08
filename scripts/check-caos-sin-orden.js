#!/usr/bin/env node
/**
 * ⭐ Compuerta `[LE.E5]` — **de CAOS no sale un peso sin una orden que alguien firmó.**
 *
 * ── Lo que mide, y por qué así ──────────────────────────────────────────────────────────────
 *
 * ADR-112 dice que el libro opera como ventanilla bancaria: *«ninguna salida sin orden»*. La
 * orden vive en `cashbook.withdrawal_orders`; la salida, en `cashbook.entries` con
 * `event_kind = 'retiro_caos'`. La compuerta cruza las dos y exige que cada salida tenga la suya.
 *
 * ⭐ **Una orden es ANTERIOR al acto y la firma alguien.** Por eso no cuenta como orden:
 *
 *   · un `motivo` leído de la máquina — eso lo tecleó quien ya tenía el dinero en la mano;
 *   · una orden en estado `por_firmar` — eso es un formulario, no una autorización;
 *   · una orden `cancelada` o `vencida` — si valiera, cancelarla no significaría nada.
 *
 * Sólo `vigente` y `usada` cuentan.
 *
 * ── ⛔ El piso NO se escribe a mano: es la PRIMERA orden que existió ─────────────────────────
 *
 * Antes de que la ventanilla emitiera su primera orden, **nadie pudo haber pedido una**, y
 * exigirla hacia atrás es exigir lo imposible. Así que el piso es `min(created_at)` de
 * `withdrawal_orders`, derivado del dato. Un piso inventado convierte el universo en lo que uno
 * quiera que sea — y es lo mismo que esta fase ya aprendió en `check:gasto-sin-caja`.
 *
 * ── ⛔⛔ Y por eso HOY no puede ser verde ni roja, y lo declara ───────────────────────────────
 *
 * Medido en prod el 2026-12-07 (con control de RLS: el mismo conteo con y sin `app.tenant_id`,
 * así que el cero es un cero y no una ceguera):
 *
 *     retiros de CAOS asentados ......... 199   $6,465,570.00 en efectivo
 *     órdenes de retiro emitidas ........   0
 *     arqueos (`cashbook.counts`) .......   0
 *     topes de cajón (`drawer_limits`) ..   0
 *     retiros con `authorized_by` .......   0 de 199
 *
 * Los 199 los asentó el carril `libro-caos` leyendo la máquina (`actor_kind = servicio`), no una
 * persona en una ventanilla: son lo que **ya había salido** antes de que existiera con qué
 * ordenarlo. Ponerlos en rojo sería gritarle a alguien por algo que ningún dev puede arreglar, y
 * un rojo imposible enseña a usar `--no-verify`, que es exactamente cómo mueren las compuertas.
 *
 *   · hay órdenes y una salida posterior al piso **no la tiene** → **ROJO**, con su monto
 *   · hay órdenes y todas las salidas posteriores al piso la tienen → verde
 *   · **ninguna orden jamás** → **NO MEDIDO**, nunca verde, y dice cuánto dinero hay del otro lado
 *   · **ninguna salida visible** → **NO MEDIDO**: puede que no existan o que RLS no las deje ver
 *
 * ⚠️ `cashbook.entries` y `cashbook.withdrawal_orders` llevan **FORCE RLS**: lo que la sesión no
 * puede ver no existe para esta consulta. Por eso «cero salidas» no pasa como verde.
 *
 * ⚠️ El dinero de CAOS es **efectivo**: el billete es el monto. La pregunta de si lleva impuestos
 * no le aplica, y se dice en vez de callarla.
 *
 * ── Prueba negativa (regla 12), y por qué es lo que corre por omisión ───────────────────────
 *
 * ⛔ **Sin argumentos corre el `--self-test`, a propósito.** `gate-push` ejecuta el archivo sin
 * pasarle nada, y un script que entonces imprime su ayuda y sale en 0 **es una compuerta que
 * aprueba siempre**. La medición contra la base se pide con `--db`.
 *
 * ⚠️ **NO MEDIDO por la prueba negativa, y se declara en vez de callarse:** el cruce que decide
 * `ordenada` vive en el SQL (`state IN ('vigente','usada')` contra `source_ref` o `meta->>'orden'`),
 * y el `--self-test` lo recibe ya resuelto. O sea que lo probado es **el veredicto, no el cruce**:
 * si mañana alguien hace que `por_firmar` cuente como orden, estos 16 casos siguen verdes. Eso se
 * cierra el día que haya una orden contra la cual ejercerlo — hoy hay **cero**, y una prueba
 * contra una tabla vacía no prueba nada (el mismo aprobado vacío que esta fase persigue).
 *
 * uso:  node scripts/check-caos-sin-orden.js            (= --self-test)
 *       node scripts/check-caos-sin-orden.js --db       contra prod, sólo lectura
 */
'use strict';
const path = require('node:path');
const RAIZ = path.resolve(__dirname, '..');

const pesos = (minor) =>
  (Number(minor) / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const suma = (xs) => xs.reduce((a, x) => a + BigInt(x.monto_minor), 0n);

/**
 * El veredicto, puro.
 *
 * @param salidas [{ event_ref, fecha, monto_minor, ordenada }] — los retiros de CAOS asentados.
 *   `ordenada` ya viene resuelto contra `withdrawal_orders` en estado `vigente` o `usada`.
 * @param ordenes cuántas órdenes existen en total (para distinguir «no hay carril» de «hay
 *   carril y esta salida se lo saltó»).
 * @param desde   `YYYY-MM-DD` de la primera orden emitida, o null si nunca se emitió ninguna.
 */
function veredicto(salidas, ordenes, desde) {
  const universo = salidas.length;

  if (universo === 0) {
    return {
      estado: 'no_medido', universo: 0, ordenes, desde,
      lineas: ['NO MEDIDO: no hay ni un retiro de CAOS visible en el libro. Puede ser que no',
        '           existan, o que RLS no los deje ver desde esta sesion. Las dos cosas se miran',
        '           igual desde aca, y ninguna es verde.'],
    };
  }

  if (!desde) {
    const fechas = salidas.map((s) => s.fecha).sort();
    return {
      estado: 'no_medido', universo, ordenes: 0, desde: null,
      lineas: [
        'NO MEDIDO: NUNCA se emitio una orden de retiro, asi que no hay piso desde el cual',
        '           exigirla. Antes de la primera orden nadie pudo pedir una, y reclamarla',
        '           hacia atras es reclamar lo imposible.',
        '           Del otro lado de ese silencio hay ' + universo + ' retiro(s) de CAOS por',
        '           $' + pesos(suma(salidas)) + ' en efectivo (el billete es el monto: la pregunta',
        '           de los impuestos no le aplica), del ' + fechas[0] + ' al ' + fechas[fechas.length - 1] + '.',
        '           No es que esten bien: es que no hay con que decirlo.',
      ],
    };
  }

  // ⛔ Solo se juzga lo nacido DESDE el piso. Lo anterior se cuenta y se declara, no se absuelve.
  const dentro = salidas.filter((s) => s.fecha >= desde);
  const antes = universo - dentro.length;
  const sinOrden = dentro.filter((s) => !s.ordenada);

  if (sinOrden.length > 0) {
    const lineas = ['⛔ ' + sinOrden.length + ' retiro(s) de CAOS posteriores al ' + desde + ' salieron SIN orden,',
      '   por $' + pesos(suma(sinOrden)) + ' en efectivo:'];
    for (const s of sinOrden.slice(0, 12)) {
      lineas.push('   ' + s.fecha + '  ' + s.event_ref + '  $' + pesos(s.monto_minor));
    }
    if (sinOrden.length > 12) lineas.push('   … y ' + (sinOrden.length - 12) + ' mas.');
    lineas.push('   Una orden es anterior al acto y la firma alguien. Sin ella, el que saco el');
    lineas.push('   dinero y el que lo autorizo son la misma persona.');
    return { estado: 'rojo', universo, ordenes, desde, lineas };
  }

  return {
    estado: 'verde', universo, ordenes, desde,
    lineas: ['Los ' + dentro.length + ' retiro(s) de CAOS posteriores al ' + desde + ' tienen su orden',
      'vigente o usada. Hay ' + ordenes + ' orden(es) emitidas en total.',
      ...(antes > 0
        ? ['⚠️  ' + antes + ' retiro(s) ANTERIORES al piso quedan fuera por $' + pesos(suma(salidas.filter((s) => s.fecha < desde)))
          + ' en efectivo: salieron antes de que la ventanilla existiera y no se pudieron revisar.']
        : [])],
  };
}

// ── --self-test: la prueba negativa, sin base. Es lo que corre por omisión. ────────────────
if (!process.argv.includes('--db')) {
  const PISO = '2026-12-10';
  const sal = (fecha, minor, ordenada, ref) =>
    ({ event_ref: ref || ('caos:AST700-19758:' + minor), fecha, monto_minor: String(minor), ordenada });
  const txt = (...a) => veredicto(...a).lineas.join(' ');

  const casos = [
    ['sin ninguna orden jamas: NO MEDIDO, no verde y tampoco rojo',
      veredicto([sal('2026-10-27', 100000, false)], 0, null).estado === 'no_medido'],
    ['y DICE cuantos retiros y cuanto dinero quedan del otro lado del silencio',
      /\s2 retiro\(s\)/.test(txt([sal('2026-10-27', 100000, false), sal('2026-10-27', 50000, false)], 0, null))
      && /\$1,500\.00 en efectivo/.test(txt([sal('2026-10-27', 100000, false), sal('2026-10-27', 50000, false)], 0, null))],
    ['y declara que el monto es efectivo, no un importe con o sin impuestos',
      /el billete es el monto/.test(txt([sal('2026-10-27', 1, false)], 0, null))],
    ['y explica por que no se reclama hacia atras: nadie pudo pedir lo que no existia',
      /reclamar lo imposible/.test(txt([sal('2026-10-27', 1, false)], 0, null))],
    ['⛔ y NO lo deja pasar como verde: un cero de ordenes no absuelve a nadie',
      /No es que esten bien/i.test(txt([sal('2026-10-27', 1, false)], 0, null))],
    ['sin retiros visibles NO es verde, es NO MEDIDO',
      veredicto([], 0, null).estado === 'no_medido'],
    ['⛔ y nombra a RLS: un retiro que no se ve se lee igual que uno que no existe',
      /RLS/.test(txt([], 0, null))],
    ['con piso, un retiro POSTERIOR sin orden: rojo',
      veredicto([sal('2026-12-11', 300000, false)], 4, PISO).estado === 'rojo'],
    ['y nombra la fecha, la referencia de la maquina y el monto',
      (() => { const t = txt([sal('2026-12-11', 300000, false, 'caos:AST700-19758:2201')], 4, PISO);
        return t.includes('2026-12-11') && t.includes('caos:AST700-19758:2201') && /\$3,000\.00/.test(t); })()],
    ['y dice la frase que importa: quien saco y quien autorizo serian el mismo',
      /la misma persona/.test(txt([sal('2026-12-11', 1, false)], 4, PISO))],
    ['con piso, un retiro posterior CON orden: verde',
      veredicto([sal('2026-12-11', 300000, true)], 4, PISO).estado === 'verde'],
    ['⛔ un retiro ANTERIOR al piso y sin orden NO pone en rojo: la ventanilla no existia',
      veredicto([sal('2026-10-27', 999999, false), sal('2026-12-11', 100, true)], 4, PISO).estado === 'verde'],
    ['...pero ese verde DECLARA cuantos quedaron fuera y por cuanto dinero',
      (() => { const t = txt([sal('2026-10-27', 999999, false), sal('2026-12-11', 100, true)], 4, PISO);
        return /\s1 retiro\(s\) ANTERIORES/.test(t) && /\$9,999\.99 en efectivo/.test(t); })()],
    ['verde limpio cuando no hay nada anterior al piso: sin advertencia de sobra',
      !/ANTERIORES/.test(txt([sal('2026-12-11', 100, true)], 4, PISO))],
    ['la lista larga se recorta y DICE que la recorto, en vez de mentir con 12',
      (() => { const muchas = Array.from({ length: 20 }, (_, i) => sal('2026-12-11', 100 + i, false));
        return /y 8 mas/.test(txt(muchas, 1, PISO)); })()],
    ['el universo se reporta: no se confunde "mire y no habia" con "no mire"',
      veredicto([sal('2026-12-11', 1, true)], 1, PISO).universo === 1 && veredicto([], 0, null).universo === 0],
  ];

  let fallas = 0;
  for (const [t, ok] of casos) { if (!ok) fallas++; console.log((ok ? '  ✓ ' : '  ✖ ') + t); }
  console.log('');
  if (fallas) { console.log('✖ self-test: ' + fallas + ' caso(s) fallaron — la compuerta no sirve.'); process.exit(1); }
  console.log('✓ check:caos-sin-orden (prueba negativa): ' + casos.length + ' de ' + casos.length +
    ' — roja donde debe, verde donde debe y NO MEDIDA donde no se puede saber.');
  console.log('  La medición contra la base se pide con --db (necesita llegar a pg-prod).');
  process.exit(0);
}

// ── --db: contra la base ──────────────────────────────────────────────────────────────────
{
  require('dotenv').config({ path: path.join(RAIZ, '.env'), quiet: true });
  const { Client } = require('pg');
  const url = process.env.CHECK_DB_URL || process.env.PROD_DB_URL || process.env.DATABASE_URL;
  if (!url) {
    console.log('NO MEDIDO: sin CHECK_DB_URL, PROD_DB_URL ni DATABASE_URL. Los retiros de CAOS no se revisaron.');
    process.exit(1);
  }
  (async () => {
    const c = new Client({ connectionString: url, application_name: 'check-caos-sin-orden' });
    await c.connect();
    try {
      await c.query('BEGIN TRANSACTION READ ONLY');
      const falta = [];
      for (const o of ['cashbook.entries', 'cashbook.entry_lines', 'cashbook.withdrawal_orders']) {
        if (!(await c.query('SELECT to_regclass($1) AS x', [o])).rows[0].x) falta.push(o);
      }
      if (falta.length) {
        console.log('NO MEDIDO: faltan en esta base: ' + falta.join(', '));
        process.exit(1);
      }

      // El piso: la PRIMERA orden emitida. Derivado, nunca escrito a mano.
      const piso = (await c.query(
        `SELECT min(created_at)::date::text AS desde, count(*)::int AS n FROM cashbook.withdrawal_orders`)).rows[0];

      // ⛔ `por_firmar` NO cuenta: un formulario sin firma no autoriza nada. `cancelada` y
      //    `vencida` tampoco, o cancelar una orden no significaria nada.
      const salidas = (await c.query(`
        SELECT e.event_ref,
               e.business_date::text AS fecha,
               coalesce((SELECT sum(abs(l.amount_minor)) FROM cashbook.entry_lines l
                          WHERE l.entry_id = e.id AND l.amount_minor < 0), 0)::text AS monto_minor,
               EXISTS (SELECT 1 FROM cashbook.withdrawal_orders o
                        WHERE o.tenant_id = e.tenant_id
                          AND o.state IN ('vigente', 'usada')
                          AND (o.source_ref = e.event_ref
                               OR o.id::text = e.meta->>'orden')) AS ordenada
          FROM cashbook.entries e
         WHERE e.event_kind = 'retiro_caos'
           AND e.reverses_entry_id IS NULL
         ORDER BY e.business_date, e.seq`)).rows;

      const v = veredicto(salidas, piso.n, piso.desde);
      console.log('');
      console.log('[LE.E5] check:caos-sin-orden — ' + v.estado.toUpperCase().replace('_', ' '));
      console.log('        ' + v.universo + ' retiro(s) de CAOS · ' + v.ordenes + ' orden(es) emitidas · piso ' + (v.desde || 'SIN PISO'));
      console.log('');
      for (const l of v.lineas) console.log(l);
      console.log('');
      process.exit(v.estado === 'rojo' ? 1 : 0);
    } finally {
      try { await c.query('ROLLBACK'); } catch { /* la conexión ya puede estar cerrada */ }
      await c.end();
    }
  })().catch((e) => { console.error('NO MEDIDO: ' + e.message); process.exit(1); });
}

module.exports = { veredicto };
