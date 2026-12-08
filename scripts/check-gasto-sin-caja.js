#!/usr/bin/env node
/**
 * ⭐ Compuerta `[LE.E3]` — **un gasto de sucursal que no cayó en su caja se GRITA.**
 *
 * ── Lo que mide, y por qué así ──────────────────────────────────────────────────────────────
 *
 * Kepler registra lo que cada sucursal paga en efectivo como **salidas de su clave de banco
 * `0011`** — el mismo predicado que ya corre en `consultasReposicion.docs()`. El libro debería
 * tener un asiento `gasto` por cada una, con el mismo `event_ref` que usa la reposición
 * (`sucursal|doc_tipo|folio|0011`).
 *
 * ⛔ **El piso NO se escribe a mano: es la primera jornada que el libro abrió.** Antes de ese día
 * el libro no existía y nadie prometió asentar nada; medido el 2026-12-07 ese piso es el
 * **2026-10-27**, la única jornada que hay. Si no hay ni una, no hay piso y la compuerta lo dice:
 * un piso inventado convierte el universo en lo que uno quiera que sea.
 *
 * ⛔⛔ **Y por eso hoy esta compuerta NO puede ser verde ni roja, y lo declara.** `CAJA_CHICA:<suc>`
 * es una cuenta física, y `cashbook_cuenta_fisica_no_negativa` obliga a que una física **no admita
 * saldo negativo**: mientras una caja esté en cero, su primer gasto rompe
 * `cashbook_saldo_no_negativo` y la transacción aborta. Un gasto sin asentar sobre una caja sin
 * fondo **no es una falla del carril: es la consecuencia de que el fondo no existe** (decisión
 * D-E3, espera a Edgar). Gritarle a alguien por eso enseñaría a ignorar la compuerta, que es
 * exactamente cómo mueren.
 *
 *   · caja **con fondo** y salidas de Kepler **sin asentar** → **ROJO**, con su caja y su monto
 *   · caja con fondo y todo asentado → verde
 *   · **ninguna caja con fondo** → **NO MEDIDO**, nunca verde: el carril no se pudo ejercer
 *   · **ninguna caja de sucursal**, o **ninguna jornada** → **NO MEDIDO**: no hay universo
 *
 * ⚠️ `cashbook.accounts` lleva **FORCE RLS**: una cuenta que la sesión no puede ver no existe para
 * esta consulta. Por eso «cero cajas» **no pasa como verde** — sería el aprobado vacío de siempre.
 *
 * ── Prueba negativa (regla 12), y por qué es lo que corre por omisión ──────────────────────
 *
 * `--self-test` no necesita base: arma las cajas y las salidas en memoria y verifica que el
 * veredicto se ponga rojo donde debe, verde donde debe y **NO MEDIDO donde no se puede saber**.
 *
 * ⛔ **Sin argumentos corre el `--self-test`, a propósito.** `gate-push` ejecuta el archivo sin
 * pasarle nada, y un script que en ese caso imprime su ayuda y sale en 0 **es una compuerta que
 * aprueba siempre**. La medición contra la base se pide explícitamente con `--db`, porque el
 * runner de GitHub no llega a la LAN y contra una base efímera sólo diría NO MEDIDO.
 *
 * uso:  node scripts/check-gasto-sin-caja.js            (= --self-test)
 *       node scripts/check-gasto-sin-caja.js --db       contra prod, sólo lectura
 */
'use strict';
const path = require('node:path');
const RAIZ = path.resolve(__dirname, '..');

const pesos = (minor) =>
  (Number(minor) / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * El veredicto, puro.
 *
 * @param cajas   [{ code, sucursal, saldo_minor }] — las cuentas de sucursal VIVAS del libro.
 * @param salidas [{ sucursal, sin_asentar, monto_minor }] — lo que Kepler tiene y el libro no,
 *                por sucursal, **con impuestos**, ya acotado al piso.
 * @param desde   `YYYY-MM-DD` del piso, o null si el libro no tiene ni una jornada.
 */
function veredicto(cajas, salidas, desde) {
  if (!desde) {
    return {
      estado: 'no_medido', universo: cajas.length, conFondo: 0, desde: null,
      lineas: ['NO MEDIDO: el libro no tiene ni una jornada, asi que no hay desde cuando exigirle',
        '           un asiento. Un piso inventado haria que el universo sea lo que uno quiera.'],
    };
  }
  if (cajas.length === 0) {
    return {
      estado: 'no_medido', universo: 0, conFondo: 0, desde,
      lineas: ['NO MEDIDO: no hay ni una caja de sucursal visible en el libro. Puede ser que no',
        '           existan, o que RLS no las deje ver desde esta sesion. Las dos cosas se miran',
        '           igual desde aca, y ninguna es verde.'],
    };
  }

  const universo = cajas.length;
  const conFondo = cajas.filter((c) => BigInt(c.saldo_minor) > 0n);
  // ⛔ Solo cuenta el gasto de una sucursal que TIENE caja: sumar el de una que no la tiene seria
  // reclamar un asiento que ninguna cuenta del libro podria recibir.
  const deCaja = new Set(cajas.map((c) => c.sucursal));
  const propias = salidas.filter((s) => deCaja.has(s.sucursal));
  const porSucursal = new Map(propias.map((s) => [s.sucursal, s]));
  const totalDocs = propias.reduce((a, s) => a + s.sin_asentar, 0);
  const totalMonto = propias.reduce((a, s) => a + BigInt(s.monto_minor), 0n);

  if (conFondo.length === 0) {
    return {
      estado: 'no_medido', universo, conFondo: 0, desde,
      lineas: [
        'NO MEDIDO: ninguna de las ' + universo + ' cajas tiene fondo, y una caja fisica en cero',
        '           NO PUEDE gastar: el primer asiento rompe `cashbook_saldo_no_negativo`.',
        '           Desde el ' + desde + ' hay ' + totalDocs + ' salida(s) de Kepler sin asentar por',
        '           $' + pesos(totalMonto) + ' con impuestos, y NO son culpa del carril: el fondo',
        '           no existe todavia (D-E3, espera a Edgar).',
        '           Esto no es verde, y tampoco es rojo. Es que no se pudo medir.',
      ],
    };
  }

  const malas = conFondo
    .map((c) => ({ caja: c, s: porSucursal.get(c.sucursal) }))
    .filter((x) => x.s && x.s.sin_asentar > 0);

  if (malas.length > 0) {
    const lineas = ['⛔ ' + malas.length + ' caja(s) CON FONDO tienen gasto de Kepler que el libro no asento,',
      '   desde el ' + desde + ':'];
    for (const { caja, s } of malas) {
      lineas.push('   ' + caja.code + ': ' + s.sin_asentar + ' salida(s) por $' + pesos(s.monto_minor) + ' con impuestos');
    }
    lineas.push('   Cada una es un peso que salio de la sucursal y el libro no vio.');
    return { estado: 'rojo', universo, conFondo: conFondo.length, desde, lineas };
  }

  const sinFondo = universo - conFondo.length;
  return {
    estado: 'verde', universo, conFondo: conFondo.length, desde,
    lineas: ['Las ' + conFondo.length + ' caja(s) con fondo tienen asentado todo su gasto de Kepler desde el ' + desde + '.',
      ...(sinFondo > 0
        ? ['⚠️  ' + sinFondo + ' caja(s) siguen sin fondo y no se pudieron revisar: su gasto no PUEDE asentarse.']
        : [])],
  };
}

// ── --self-test: la prueba negativa, sin base. Es lo que corre por omisión. ───────────────
if (!process.argv.includes('--db')) {
  const PISO = '2026-10-27';
  const caja = (sucursal, saldo) => ({ code: 'CAJA_CHICA:' + sucursal, sucursal, saldo_minor: String(saldo) });
  const sal = (sucursal, n, minor) => ({ sucursal, sin_asentar: n, monto_minor: String(minor) });
  const txt = (...a) => veredicto(...a).lineas.join(' ');

  const casos = [
    ['sin jornada no hay piso, y eso es NO MEDIDO, no verde',
      veredicto([caja('06', 500000)], [], null).estado === 'no_medido'],
    ['y dice por que: un piso inventado define el universo a gusto',
      /piso inventado/.test(txt([caja('06', 500000)], [], null))],
    ['sin cajas visibles NO es verde, es NO MEDIDO',
      veredicto([], [], PISO).estado === 'no_medido'],
    ['⛔ y nombra a RLS: una cuenta que no se ve se lee igual que una que no existe',
      /RLS/.test(txt([], [], PISO))],
    ['nueve cajas en cero y gasto sin asentar: NO MEDIDO, no rojo -- el fondo no existe',
      veredicto([caja('06', 0), caja('07', 0)], [sal('06', 12, 100000)], PISO).estado === 'no_medido'],
    ['y explica que el primer asiento romperia el saldo no negativo',
      /saldo_no_negativo/.test(txt([caja('06', 0)], [sal('06', 1, 100)], PISO))],
    ['y DICE cuantas salidas y cuanto dinero espera, en vez de callarlo',
      /12 salida\(s\)[\s\S]*1,000\.00/.test(txt([caja('06', 0)], [sal('06', 12, 100000)], PISO))],
    ['una caja CON fondo y gasto sin asentar: rojo',
      veredicto([caja('06', 500000)], [sal('06', 3, 45000)], PISO).estado === 'rojo'],
    ['y nombra la caja, el monto con impuestos y desde cuando',
      (() => { const t = txt([caja('06', 500000)], [sal('06', 3, 45000)], PISO);
        return /CAJA_CHICA:06/.test(t) && /450\.00 con impuestos/.test(t) && t.includes(PISO); })()],
    ['una caja CON fondo y todo asentado: verde',
      veredicto([caja('06', 500000)], [], PISO).estado === 'verde'],
    ['⛔ el gasto de una caja SIN fondo no pone en rojo a una caja CON fondo que esta al dia',
      veredicto([caja('06', 500000), caja('07', 0)], [sal('07', 9, 90000)], PISO).estado === 'verde'],
    ['...pero ese verde DECLARA que la otra no se pudo revisar',
      /no se pudieron revisar/.test(txt([caja('06', 500000), caja('07', 0)], [sal('07', 9, 90000)], PISO))],
    ['verde limpio cuando TODAS tienen fondo y nada falta: sin advertencia',
      !/no se pudieron revisar/.test(txt([caja('06', 500000), caja('07', 100)], [], PISO))],
    // ⛔ El `\s` y el `\$` del patron NO son adorno: con `t.includes('2 salida(s)')` esta prueba
    // ACEPTABA el mutante, porque «502 salida(s)» contiene «2 salida(s)». Un control por subcadena
    // sobre un numero es un control que no mide.
    ['⛔ el gasto de una sucursal SIN caja no se reclama: ninguna cuenta podria recibirlo',
      (() => { const t = txt([caja('06', 0)], [sal('06', 2, 200), sal('99', 500, 99900000)], PISO);
        return /\s2 salida\(s\)/.test(t) && /\$2\.00 con impuestos/.test(t); })()],
    ['un saldo negativo no cuenta como fondo (no deberia existir, y si existe no absuelve)',
      veredicto([caja('06', -100)], [sal('06', 1, 100)], PISO).estado === 'no_medido'],
    ['el universo se reporta: no se confunde "mire y no habia" con "no mire"',
      veredicto([caja('06', 1)], [], PISO).universo === 1 && veredicto([], [], PISO).universo === 0],
  ];

  let fallas = 0;
  for (const [t, ok] of casos) { if (!ok) fallas++; console.log((ok ? '  ✓ ' : '  ✖ ') + t); }
  console.log('');
  if (fallas) { console.log('✖ self-test: ' + fallas + ' caso(s) fallaron — la compuerta no sirve.'); process.exit(1); }
  console.log('✓ check:gasto-sin-caja (prueba negativa): ' + casos.length + ' de ' + casos.length +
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
    console.log('NO MEDIDO: sin CHECK_DB_URL, PROD_DB_URL ni DATABASE_URL. El gasto de sucursal no se reviso.');
    process.exit(1);
  }
  (async () => {
    const c = new Client({ connectionString: url, application_name: 'check-gasto-sin-caja' });
    await c.connect();
    try {
      await c.query('BEGIN TRANSACTION READ ONLY');
      const falta = [];
      for (const o of ['cashbook.accounts', 'cashbook.account_balances', 'cashbook.entries',
        'cashbook.business_days', 'analytics.bank_movement_legs']) {
        if (!(await c.query('SELECT to_regclass($1) AS x', [o])).rows[0].x) falta.push(o);
      }
      if (falta.length) {
        console.log('NO MEDIDO: esta base no tiene ' + falta.join(', ') + '.');
        process.exitCode = 1;
        return;
      }

      // El piso: la PRIMERA jornada que el libro abrio. No se escribe a mano.
      const desde = (await c.query(
        `SELECT min(business_date)::text AS d FROM cashbook.business_days`)).rows[0].d;

      const cajas = (await c.query(`
        SELECT a.code, a.holder_ref AS sucursal, coalesce(b.balance_minor, 0)::text AS saldo_minor
          FROM cashbook.accounts a
          LEFT JOIN cashbook.account_balances b ON b.account_id = a.id
         WHERE a.holder_kind = 'sucursal' AND a.closed_at IS NULL
         ORDER BY a.code`)).rows;

      // Lo que Kepler tiene y el libro no. La llave es la MISMA que escribe la regla en
      // `event_ref`, y la MISMA que usa la reposicion: sucursal|doc_tipo|folio|0011.
      const salidas = desde ? (await c.query(`
        SELECT l.sucursal,
               count(*)::int AS sin_asentar,
               round(sum(l.importe) * 100)::bigint::text AS monto_minor
          FROM analytics.bank_movement_legs l
         WHERE l.clave_banco = '0011' AND l.signo < 0 AND l.es_traspaso = false AND l.importe > 0
           AND l.fecha_valor >= $1::date AND l.fecha_valor <= current_date
           AND NOT EXISTS (
             SELECT 1 FROM cashbook.entries e
              WHERE e.event_kind = 'gasto'
                AND e.event_ref = l.sucursal || '|' || l.doc_tipo || '|' || l.folio || '|' || l.clave_banco)
         GROUP BY l.sucursal`, [desde])).rows : [];

      const v = veredicto(cajas, salidas, desde);
      console.log('');
      for (const l of v.lineas) console.log(l);
      console.log('');
      if (v.estado === 'no_medido') { console.log('⚠️  check:gasto-sin-caja — NO MEDIDA.\n'); process.exitCode = 1; }
      else if (v.estado === 'rojo') { console.log('⛔ check:gasto-sin-caja en ROJO.\n'); process.exitCode = 1; }
      else { console.log('✓ check:gasto-sin-caja — ' + v.conFondo + ' de ' + v.universo + ' caja(s) con fondo, y al dia.\n'); process.exitCode = 0; }
    } finally {
      await c.query('ROLLBACK').catch(() => undefined);
      await c.end().catch(() => undefined);
    }
  })().catch((e) => { console.error('NO MEDIDO: ' + e.message); process.exit(1); });
}

module.exports = { veredicto };
