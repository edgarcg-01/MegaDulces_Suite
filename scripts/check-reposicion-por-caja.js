#!/usr/bin/env node
/**
 * ⭐ Compuerta `[LE.E4]` — **una hoja de gastos que mezcla sucursales no se puede reponer.**
 *
 * ── El defecto que vigila ───────────────────────────────────────────────────────────────────
 *
 * La reposición es el espejo del gasto: lo que la caja comprobó y todavía no recupera. Para que
 * eso cierre, **una hoja tiene que pertenecer a UNA caja**. Si sus renglones cubren dos
 * sucursales, no hay una sola cuenta contra la cual reponerla, y el dinero vuelve a un lugar que
 * no es del todo el que lo gastó.
 *
 * ⛔ **Hoy la hoja NO se agrupa por caja: se agrupa por ZONA, y una zona puede ser dos sucursales.**
 * Medido contra prod el 2026-12-07, sobre las 40 hojas que existen (todas `pagada`, 265 renglones
 * vigentes, $1,581,415.90 con impuestos):
 *
 * | zona | sucursales | hojas | hojas que mezclan | con impuestos |
 * |---|---|---:|---:|---:|
 * | `canindo` | `06` | 17 | 0 | — |
 * | `morelia` | `07`, `08` | 23 | **10** | **$1,024,189.14** |
 *
 * O sea que **el 65 % del dinero que pasó por una hoja está en hojas que mezclan dos sucursales**,
 * y las otras 6 sucursales nunca usaron una. No es un error de captura: es la grana del diseño
 * viejo, y cambiarla es trabajo de E4.
 *
 * ── Por qué eso NO se publica como rojo ─────────────────────────────────────────────────────
 *
 * Las 40 hojas están **pagadas y cerradas**, y las 40 nacieron **antes** de que cada sucursal
 * tuviera su caja. Ponerse roja por ellas sería pedir que alguien arregle lo que ya ocurrió: la
 * clase de rojo que enseña a usar `--no-verify`. Así que el piso **no se escribe a mano**: es
 * `min(created_at)` de las cajas de sucursal vivas —hoy el **2026-12-06**—, porque desde ese día,
 * y no antes, existe la cuenta contra la cual una hoja tiene que poder reponerse.
 *
 *   · hoja nacida desde el piso que **mezcla sucursales** → **ROJO**, con su folio y su monto
 *   · hoja nacida desde el piso cuya sucursal **no tiene caja** → **ROJO**: tampoco se puede reponer
 *   · todas de una sola caja → verde, **y el histórico se declara igual**, no se esconde
 *   · **ninguna hoja desde el piso** → **NO MEDIDO**: no es que estén bien, es que no hubo
 *   · **ninguna caja visible** → **NO MEDIDO** (`cashbook.accounts` lleva FORCE RLS)
 *
 * ── Prueba negativa (regla 12) ──────────────────────────────────────────────────────────────
 *
 * ⛔ **Sin argumentos corre el `--self-test`, a propósito**, igual que `check-gasto-sin-caja.js`:
 * `gate-push` ejecuta el archivo pelado, y uno que ahí imprime su ayuda y sale en 0 es una
 * compuerta que aprueba siempre.
 *
 * uso:  node scripts/check-reposicion-por-caja.js            (= --self-test)
 *       node scripts/check-reposicion-por-caja.js --db       contra prod, sólo lectura
 */
'use strict';
const path = require('node:path');
const RAIZ = path.resolve(__dirname, '..');

const pesos = (minor) =>
  (Number(minor) / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * El veredicto, puro.
 *
 * @param cajas     [{ code, sucursal }] — las cuentas de sucursal VIVAS del libro.
 * @param hojas     [{ folio, zona, estado, sucursales: string[], renglones, importe_minor }],
 *                  sólo las nacidas desde el piso, con sus renglones vigentes.
 * @param desde     `YYYY-MM-DD` del piso (la caja más vieja), o null si no hay cajas.
 * @param historico { hojas, mezcladas, importe_minor } — lo de antes del piso, para DECLARARLO.
 */
function veredicto(cajas, hojas, desde, historico) {
  const linHistorico = historico && historico.hojas > 0
    ? ['ℹ️  Antes del piso hay ' + historico.hojas + ' hoja(s), y ' + historico.mezcladas +
       ' mezclan sucursales por $' + pesos(historico.importe_minor) + ' con impuestos.',
      '   Estan cerradas y nacieron sin caja contra la cual reponerse: se DECLARAN, no se exigen.']
    : [];

  if (cajas.length === 0 || !desde) {
    return {
      estado: 'no_medido', universo: 0, desde: desde ?? null,
      lineas: ['NO MEDIDO: no hay ni una caja de sucursal visible en el libro, asi que no hay',
        '           contra que exigirle a una hoja que se pueda reponer. Puede ser que no existan,',
        '           o que RLS no las deje ver desde esta sesion; las dos se miran igual desde aca.',
        ...linHistorico],
    };
  }

  if (hojas.length === 0) {
    return {
      estado: 'no_medido', universo: 0, desde,
      lineas: ['NO MEDIDO: ninguna hoja de gastos nacio desde el ' + desde + ', el dia en que cada',
        '           sucursal tuvo su caja. No es que esten bien: es que no hubo ninguna.',
        ...linHistorico],
    };
  }

  const conCaja = new Set(cajas.map((c) => c.sucursal));
  const malas = hojas
    .map((h) => ({
      h,
      // ⛔ Dos formas de lo mismo: la hoja no cae en UNA caja.
      causa: h.sucursales.length > 1
        ? 'mezcla ' + h.sucursales.length + ' sucursales (' + h.sucursales.join(', ') + ')'
        : (h.sucursales.length === 1 && !conCaja.has(h.sucursales[0])
          ? 'la sucursal ' + h.sucursales[0] + ' no tiene caja viva'
          : (h.sucursales.length === 0 ? 'no tiene ni un renglon vigente con sucursal' : null)),
    }))
    .filter((x) => x.causa);

  if (malas.length > 0) {
    const total = malas.reduce((a, x) => a + BigInt(x.h.importe_minor), 0n);
    const lineas = ['⛔ ' + malas.length + ' de ' + hojas.length + ' hoja(s) nacidas desde el ' + desde +
      ' no se pueden reponer contra UNA caja,',
    '   por $' + pesos(total) + ' con impuestos:'];
    for (const { h, causa } of malas) {
      lineas.push('   ' + h.folio + ' (' + h.zona + ', ' + h.estado + '): ' + causa +
        ' — $' + pesos(h.importe_minor) + ' con impuestos');
    }
    return { estado: 'rojo', universo: hojas.length, desde, lineas: [...lineas, ...linHistorico] };
  }

  return {
    estado: 'verde', universo: hojas.length, desde,
    lineas: ['Las ' + hojas.length + ' hoja(s) nacidas desde el ' + desde + ' caen cada una en UNA caja viva.',
      ...linHistorico],
  };
}

// ── --self-test: la prueba negativa, sin base. Es lo que corre por omisión. ───────────────
if (!process.argv.includes('--db')) {
  const PISO = '2026-12-06';
  const caja = (sucursal) => ({ code: 'CAJA_CHICA:' + sucursal, sucursal });
  const hoja = (folio, sucursales, minor = 100000, p = {}) =>
    ({ folio, zona: 'morelia', estado: 'abierta', sucursales, renglones: sucursales.length, importe_minor: String(minor), ...p });
  const HIST = { hojas: 40, mezcladas: 10, importe_minor: '102418914' };
  const txt = (...a) => veredicto(...a).lineas.join(' ');

  const casos = [
    ['sin cajas visibles NO es verde, es NO MEDIDO',
      veredicto([], [hoja('HG-1', ['07'])], null, HIST).estado === 'no_medido'],
    ['⛔ y nombra a RLS: una cuenta que no se ve se lee igual que una que no existe',
      /RLS/.test(txt([], [hoja('HG-1', ['07'])], null, HIST))],
    ['⛔ cero hojas desde el piso NO es verde: no es que esten bien, es que no hubo',
      veredicto([caja('07'), caja('08')], [], PISO, HIST).estado === 'no_medido'],
    ['y lo dice con esas palabras, no con un verde mudo',
      /no es que esten bien/i.test(txt([caja('07'), caja('08')], [], PISO, HIST))],
    ['una hoja que mezcla dos sucursales: rojo',
      veredicto([caja('07'), caja('08')], [hoja('HG-41', ['07', '08'], 1024189)], PISO, HIST).estado === 'rojo'],
    ['y nombra el folio, las dos sucursales y el monto con impuestos',
      (() => { const t = txt([caja('07'), caja('08')], [hoja('HG-41', ['07', '08'], 1024189)], PISO, HIST);
        return /HG-41/.test(t) && /07, 08/.test(t) && /\$10,241\.89 con impuestos/.test(t); })()],
    ['⛔ una hoja de UNA sucursal que NO tiene caja tambien es roja: tampoco se puede reponer',
      veredicto([caja('07')], [hoja('HG-42', ['03'])], PISO, HIST).estado === 'rojo'],
    ['...y la causa que imprime es esa, no "mezcla"',
      /no tiene caja viva/.test(txt([caja('07')], [hoja('HG-42', ['03'])], PISO, HIST))],
    ['⛔ una hoja sin ni un renglon vigente con sucursal tambien es roja',
      veredicto([caja('07')], [hoja('HG-43', [])], PISO, HIST).estado === 'rojo'],
    ['una hoja de una sola sucursal CON caja: verde',
      veredicto([caja('07'), caja('08')], [hoja('HG-44', ['07'])], PISO, HIST).estado === 'verde'],
    ['⛔ el verde DECLARA el historico en vez de esconderlo',
      /10 mezclan sucursales por \$1,024,189\.14 con impuestos/.test(txt([caja('07')], [hoja('HG-44', ['07'])], PISO, HIST))],
    ['⛔ y el ROJO tambien lo declara: el historico no desaparece cuando hay una falla nueva',
      /10 mezclan sucursales/.test(txt([caja('07'), caja('08')], [hoja('HG-41', ['07', '08'])], PISO, HIST))],
    ['sin historico no inventa el renglon',
      !/Antes del piso/.test(txt([caja('07')], [hoja('HG-44', ['07'])], PISO, { hojas: 0, mezcladas: 0, importe_minor: '0' }))],
    ['una hoja buena no absuelve a la mala que va al lado',
      veredicto([caja('07'), caja('08')], [hoja('HG-44', ['07']), hoja('HG-41', ['07', '08'])], PISO, HIST).estado === 'rojo'],
    ['el universo se reporta: no se confunde "mire y no habia" con "no mire"',
      veredicto([caja('07')], [hoja('HG-44', ['07'])], PISO, HIST).universo === 1 &&
      veredicto([caja('07')], [], PISO, HIST).universo === 0],
  ];

  let fallas = 0;
  for (const [t, ok] of casos) { if (!ok) fallas++; console.log((ok ? '  ✓ ' : '  ✖ ') + t); }
  console.log('');
  if (fallas) { console.log('✖ self-test: ' + fallas + ' caso(s) fallaron — la compuerta no sirve.'); process.exit(1); }
  console.log('✓ check:reposicion-por-caja (prueba negativa): ' + casos.length + ' de ' + casos.length +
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
    console.log('NO MEDIDO: sin CHECK_DB_URL, PROD_DB_URL ni DATABASE_URL. Las hojas no se revisaron.');
    process.exit(1);
  }
  (async () => {
    const c = new Client({ connectionString: url, application_name: 'check-reposicion-por-caja' });
    await c.connect();
    try {
      await c.query('BEGIN TRANSACTION READ ONLY');
      const falta = [];
      for (const o of ['cashbook.accounts', 'finance.expense_sheets', 'finance.expense_sheet_lines']) {
        if (!(await c.query('SELECT to_regclass($1) AS x', [o])).rows[0].x) falta.push(o);
      }
      if (falta.length) {
        console.log('NO MEDIDO: esta base no tiene ' + falta.join(', ') + '.');
        process.exitCode = 1;
        return;
      }

      const cajas = (await c.query(`
        SELECT code, holder_ref AS sucursal
          FROM cashbook.accounts
         WHERE holder_kind = 'sucursal' AND closed_at IS NULL
         ORDER BY code`)).rows;

      // El piso: el día en que la sucursal tuvo su caja. No se escribe a mano.
      const desde = (await c.query(`
        SELECT min(created_at)::date::text AS d FROM cashbook.accounts
         WHERE holder_kind = 'sucursal' AND closed_at IS NULL`)).rows[0].d;

      const SQL_HOJAS = `
        SELECT s.folio, s.zona, s.estado,
               coalesce(array_agg(DISTINCT l.sucursal) FILTER (WHERE l.sucursal IS NOT NULL
                          AND btrim(l.sucursal) <> ''), '{}')::text[] AS sucursales,
               count(l.id)::int AS renglones,
               round(coalesce(sum(l.importe), 0) * 100)::bigint::text AS importe_minor
          FROM finance.expense_sheets s
          LEFT JOIN finance.expense_sheet_lines l ON l.sheet_id = s.id AND l.vigente
         WHERE s.created_at::date >= $1::date
         GROUP BY s.id, s.folio, s.zona, s.estado
         ORDER BY s.folio`;
      const hojas = desde ? (await c.query(SQL_HOJAS, [desde])).rows : [];

      // Lo de antes del piso: se DECLARA, no se exige.
      const historico = desde ? (await c.query(`
        WITH por_hoja AS (
          SELECT s.id, count(DISTINCT l.sucursal)::int AS sucs, coalesce(sum(l.importe), 0) AS importe
            FROM finance.expense_sheets s
            LEFT JOIN finance.expense_sheet_lines l ON l.sheet_id = s.id AND l.vigente
           WHERE s.created_at::date < $1::date
           GROUP BY s.id)
        SELECT count(*)::int AS hojas,
               count(*) FILTER (WHERE sucs > 1)::int AS mezcladas,
               round(coalesce(sum(importe) FILTER (WHERE sucs > 1), 0) * 100)::bigint::text AS importe_minor
          FROM por_hoja`, [desde])).rows[0] : { hojas: 0, mezcladas: 0, importe_minor: '0' };

      const v = veredicto(cajas, hojas, desde, historico);
      console.log('');
      for (const l of v.lineas) console.log(l);
      console.log('');
      if (v.estado === 'no_medido') { console.log('⚠️  check:reposicion-por-caja — NO MEDIDA.\n'); process.exitCode = 1; }
      else if (v.estado === 'rojo') { console.log('⛔ check:reposicion-por-caja en ROJO.\n'); process.exitCode = 1; }
      else { console.log('✓ check:reposicion-por-caja — ' + v.universo + ' hoja(s) revisadas, cada una en UNA caja.\n'); process.exitCode = 0; }
    } finally {
      await c.query('ROLLBACK').catch(() => undefined);
      await c.end().catch(() => undefined);
    }
  })().catch((e) => { console.error('NO MEDIDO: ' + e.message); process.exit(1); });
}

module.exports = { veredicto };
