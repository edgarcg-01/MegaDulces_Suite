#!/usr/bin/env node
'use strict';
/**
 * `[CP.8.18]` — **El derivador del mapa categoría(CB) → cuenta(ContPAQi).**
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────
 * `[CP.8.1c]` declaró que el mapa **no era derivable**. Esa conclusión se sacó cruzando
 * `analytics.gl_polizas` contra los *conceptos* de ContPAQi, y era la llave equivocada. Con la
 * llave correcta — **(cuenta de banco, fecha, importe)** contra los abonos a `102*` — sí cruza:
 * **27.8 % de pareo exacto contra 0.1 % de placebo** (ene–feb 2026). 278× el piso de ruido.
 *
 * ⛔ **El placebo no es opcional ni es un adorno.** Un cruce por importe SIEMPRE encuentra algo:
 * con suficientes filas, fechas e importes repetidos, el azar pare coincidencias. El número real
 * sólo significa algo **al lado del número que produce el azar**, y por eso este script imprime
 * los dos juntos y se niega a reportar uno sin el otro.
 *
 * ── Qué entrega ─────────────────────────────────────────────────────────────────────────────
 * Una fila por (categoría de CB × cuenta candidata de ContPAQi) con su conteo, su porcentaje, y
 * **la forma medida del asiento real** — que es lo que decide el `tipo_regla`:
 *
 *   · toca 2120*   (cuenta por pagar)  → `por_proveedor`  (la cuenta la decide el PROVEEDOR)
 *   · toca 215011* (sueldos x pagar)   → `por_sucursal`   (la decide la PLAZA)
 *   · toca 52* y nada de lo anterior   → `por_categoria`  (la decide la categoría)
 *   · no toca ninguna                  → `no_aplica`      (no es un gasto: banco↔banco)
 *
 * ⭐ Con eso, la media hora del contador deja de ser *"decidí 21 cosas desde cero"* y pasa a
 * *"confirmá estos renglones, cada uno con su evidencia"*.
 *
 * ── ⚠️ Lo que este script NO afirma ─────────────────────────────────────────────────────────
 * · **No es una regla aprobada.** Produce candidatas medidas; `estado` sigue siendo del contador.
 * · **No resuelve `por_sucursal`.** CB no trae centro de costo por movimiento (es la razón de
 *   `seg_negocio: 0` en el armador). Lo detecta y lo DECLARA; no lo inventa.
 * · **Una muestra chica no es una regla.** Debajo del umbral la fila sale marcada `CHICA` en
 *   vez de publicarse como si fuera un hallazgo.
 *
 * READ-ONLY de los dos lados. No escribe en ninguna base.
 *
 * Uso:
 *   node database/scripts/derivar-reglas-contpaqi.js
 *   node database/scripts/derivar-reglas-contpaqi.js --desde 2026-01-01 --hasta 2026-07-01
 *   node database/scripts/derivar-reglas-contpaqi.js --csv salida.csv --min-votos 3
 */

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env') });

const { Client } = require('pg');

// ── Parámetros ────────────────────────────────────────────────────────────────────────────────
const arg = (n, def) => {
  const i = process.argv.indexOf(`--${n}`);
  return i === -1 ? def : process.argv[i + 1];
};
/**
 * ⚠️ `[CP.8.45]` — **La ventana por default era `2026-01-01..2026-03-01`, escrita a mano.**
 * Un literal de fecha como default no falla: se queda midiendo una ventana que envejece, y cada
 * corrida futura habría re-derivado los mismos dos meses de hace un año mientras las categorías
 * nuevas seguían cayendo en `sin_medir`. *Una fecha escrita adentro caduca y no avisa* (misma
 * lección que `[CDRP.2.1]`).
 *
 * Ahora la ventana se DERIVA: desde el 1-ene del año en curso hasta el 1 del mes actual — o sea
 * sólo meses **cerrados**, que es lo que el pareo necesita para tener muestra. Y sigue siendo
 * overrideable con `--desde` / `--hasta` para re-medir un rango puntual.
 */
const hoy = new Date();
const primeroDeMesActual = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-01`;
const DESDE = arg('desde', `${hoy.getFullYear()}-01-01`);
const HASTA = arg('hasta', primeroDeMesActual);
const MIN_VOTOS = Number(arg('min-votos', 2));
const CSV = arg('csv', null);

/**
 * ⚠️ El desplazamiento del placebo es **primo con la semana y mayor que un mes** a propósito: 43
 * días no cae en el mismo día de la semana ni en el mismo día del mes, que son los dos ritmos que
 * tienen los pagos recurrentes. Un placebo de 7 o de 30 mediría la repetición del calendario, no
 * el azar — y saldría alto por una razón que no tiene nada que ver con lo que se quiere probar.
 */
const PLACEBO_DIAS = Number(arg('placebo-dias', 43));

/**
 * ⛔⛔ **El filtro que vuelve honesto el porcentaje de la cuenta candidata.**
 *
 * La candidata se infiere tomando **el cargo mayor** de la póliza pareada. Eso sólo es válido si
 * la póliza corresponde a ESE movimiento. Pero ContPAQi **agrupa** (`[CP.8.21]`): la póliza
 * promedia 7.3 renglones en mercancía, 14.6 en tarjeta y **278 en comisiones**.
 *
 * Sobre una póliza de 278 renglones, "el cargo mayor" no es el gasto de este movimiento: es el
 * gasto más grande de todo el lote. El porcentaje sale alto y **no significa lo que parece** —
 * mide uniformidad del lote, no concentración de la regla.
 *
 * Por eso el voto sólo cuenta en pólizas de **≤ 3 renglones** (cargo + IVA + banco), que es la
 * forma 1:1. ⭐ *Un porcentaje calculado sobre el universo equivocado es peor que no tenerlo,
 * porque se ve igual de convincente.*
 *
 * `--max-renglones 0` lo apaga, para poder comparar y ver cuánto se infla.
 */
const MAX_RENGLONES = Number(arg('max-renglones', 3));

const TENANT = process.env.CONTPAQI_TENANT_ID || '00000000-0000-0000-0000-00000000d01c';
const DST = process.env.DATABASE_URL_NEW || (() => {
  throw new Error('falta DATABASE_URL_NEW');
})();
const SEP = '\u0000';
const money = (n) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const pct = (a, b) => (b === 0 ? 0 : +((100 * a) / b).toFixed(1));

/**
 * ⛔ `MovimientosPoliza.TipoMovto` es **`bit` en SQL Server**, y el driver lo entrega como
 * `boolean` — no como `0`/`1`. La primera versión de este script comparaba `=== 0` y **nunca
 * empataba**: la tabla de formas salió con ceros en todas las columnas y en las doce categorías,
 * que se lee como *"ningún egreso toca una cuenta de gasto"* — un hallazgo espectacular y falso.
 *
 * ⭐ Ésa es la falla peligrosa: una comparación de tipo equivocado **no tira error, dibuja un
 * cero**. `Number()` normaliza las dos formas (`false`→0, `0`→0) y sobrevive si algún día la
 * columna cambia a `tinyint`.
 */
const esCargo = (x) => Number(x.TipoMovto) === 0;

/**
 * ⛔⛔ **La cuenta de proveedor NO es sólo `2120`.** La familia tiene TRES rubros y los tres
 * identifican al mismo tercero: `2120` (cuenta por pagar), `5010` y `5020` (compras por
 * proveedor). Medido en `[CP.8.20]`: **973 de 1,025 sufijos compartidos entre esos rubros tienen
 * el MISMO nombre (94.9 %)** — o sea `2120000108` y `5010000108` son el mismo proveedor.
 *
 * ⭐ Esto corrige un error de este mismo clasificador: miraba sólo `2120`, y por eso
 * `compra_mercancia` cambiaba a `no_aplica` al restringir a pólizas 1:1 — ésas cargan a
 * `5010`/`5020` (MARAVIMUNDO, MIGUEL ANGEL BRIBIESCA: **nombres de proveedor**, no de gasto).
 *
 * ⚠️ Lo destapó comparar DOS universos. Mirando uno solo, el clasificador se veía consistente.
 */
const esProveedor = (cta) => cta.startsWith('2120') || cta.startsWith('5010') || cta.startsWith('5020');


// ── Lectura ───────────────────────────────────────────────────────────────────────────────────

/** Egresos de CB con cuenta de banco enlazada al crosswalk de `[CP.2]`. */
async function leerCb() {
  const pg = new Client({ connectionString: DST });
  await pg.connect();
  try {
    const { rows } = await pg.query(
      `SELECT m.id,
              to_char(m.movement_date, 'YYYY-MM-DD') AS fecha,
              round(m.amount_out, 2)::float8         AS importe,
              c.code                                 AS categoria,
              ba.contpaqi_cuenta                     AS cuenta_banco
         FROM finance.bank_movements m
         JOIN finance.movement_categories c ON c.id = m.category_id
         JOIN finance.bank_accounts      ba ON ba.id = m.bank_account_id
        WHERE m.tenant_id = $1
          AND m.deleted_at IS NULL
          AND m.amount_out > 0
          AND m.movement_date >= $2
          AND m.movement_date <  $3
          AND ba.contpaqi_cuenta IS NOT NULL
          -- El IVA no es un asiento: es el renglón 2 del asiento de su hermano (CP.8.7 §16.1).
          AND c.code <> 'iva_acreditable'`,
      [TENANT, DESDE, HASTA],
    );
    return rows;
  } finally {
    await pg.end();
  }
}

/**
 * Los abonos a cuentas de banco (102*) y TODOS los renglones de esas pólizas.
 *
 * ⭐ [CANON.7.7] Desde el 2026-12-07 se leen de la réplica `contpaqi_ods` (al día cada ~5 min, en la misma base que
 * CB), no del SQL Server contable. Los importes se redondean como `numeric`, igual que el lado de CB
 * (`round(m.amount_out, 2)`); el `ROUND` de SQL Server sobre `float` podía diferir por un centavo en el borde.
 */
async function leerContpaqi() {
  const pg = new Client({ connectionString: DST });
  await pg.connect();
  try {
    const abonos = (await pg.query(
      `SELECT p.id AS idpol,
              to_char(p.fecha, 'YYYY-MM-DD')          AS fecha,
              round(mp.importe::numeric, 2)::float8   AS importe,
              c.codigo                                AS cuenta_banco
         FROM contpaqi_ods.ct_movimientospoliza mp
         JOIN contpaqi_ods.ct_polizas  p ON p.id = mp.idpoliza
         JOIN contpaqi_ods.ct_cuentas  c ON c.id = mp.idcuenta
        WHERE p.fecha >= $1 AND p.fecha < $2
          AND mp.tipomovto
          AND c.codigo LIKE '102%'`,
      [DESDE, HASTA])).rows;

    // `TipoMovto` conserva el nombre de ContPAQi: `esCargo` lo lee así (boolean en las dos fuentes).
    const renglones = (await pg.query(
      `SELECT p.id AS idpol, c.codigo AS cuenta, left(c.nombre, 45) AS nombre,
              mp.tipomovto AS "TipoMovto", round(mp.importe::numeric, 2)::float8 AS importe
         FROM contpaqi_ods.ct_movimientospoliza mp
         JOIN contpaqi_ods.ct_polizas  p ON p.id = mp.idpoliza
         JOIN contpaqi_ods.ct_cuentas  c ON c.id = mp.idcuenta
        WHERE p.fecha >= $1 AND p.fecha < $2`,
      [DESDE, HASTA])).rows;

    return { abonos, renglones };
  } finally {
    await pg.end();
  }
}

// ── Cruce ─────────────────────────────────────────────────────────────────────────────────────

const corre = (dias) => (cb, idx, porPoliza) => {
  const votos = new Map();
  const forma = new Map();
  let exacto = 0;
  let ambiguo = 0;
  let sin = 0;

  for (const m of cb) {
    let f = m.fecha;
    if (dias) {
      const d = new Date(`${f}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + dias);
      f = d.toISOString().slice(0, 10);
    }
    const hit = idx.get(`${m.cuenta_banco}|${f}|${m.importe.toFixed(2)}`);
    if (!hit) { sin++; continue; }
    // Más de una póliza con el mismo banco/fecha/importe NO se resuelve eligiendo la primera:
    // se cuenta aparte. Elegir una sería fabricar certeza donde la evidencia no alcanza.
    if (hit.length > 1) { ambiguo++; continue; }
    exacto++;

    const lineas = porPoliza.get(hit[0].idpol) || [];
    const cargos = lineas.filter(esCargo);

    const f0 = forma.get(m.categoria)
      || { n: 0, renglones: 0, con_iva: 0, con_2120: 0, con_215011: 0, con_52: 0 };
    f0.n += 1;
    f0.renglones += lineas.length;
    if (lineas.some((x) => x.cuenta.startsWith('106') || x.cuenta.startsWith('1470'))) f0.con_iva += 1;
    if (cargos.some((x) => esProveedor(x.cuenta))) f0.con_2120 += 1;
    if (cargos.some((x) => x.cuenta.startsWith('215011'))) f0.con_215011 += 1;
    if (cargos.some((x) => x.cuenta.startsWith('52'))) f0.con_52 += 1;
    forma.set(m.categoria, f0);

    // ⛔ La candidata sólo se vota donde "el cargo mayor" ES el gasto de este movimiento: en
    // una póliza agrupada ese cargo pertenece a otra cosa del lote.
    if (MAX_RENGLONES > 0 && lineas.length > MAX_RENGLONES) continue;
    const cand = cargos.filter((x) => !x.cuenta.startsWith('106') && !x.cuenta.startsWith('1470'));
    if (!cand.length) continue;
    const mayor = cand.reduce((a, b) => (Math.abs(b.importe) > Math.abs(a.importe) ? b : a));
    const k = [m.categoria, mayor.cuenta, mayor.nombre].join(SEP);
    votos.set(k, (votos.get(k) || 0) + 1);
  }
  return { exacto, ambiguo, sin, total: cb.length, votos, forma };
};

/**
 * El tipo de regla sale de la FORMA medida, no de la cuenta candidata — porque una categoría
 * puede repartirse entre decenas de cuentas de proveedor y aun así tener un tipo clarísimo.
 */
function tipoRegla(f) {
  if (!f || f.n === 0) return { tipo: 'sin_medir', por_que: 'cero pareos' };
  const p = (x) => pct(x, f.n);
  if (p(f.con_2120) >= 50) return { tipo: 'por_proveedor', por_que: `${p(f.con_2120)}% toca cuenta de proveedor` };
  if (p(f.con_215011) >= 50) return { tipo: 'por_sucursal', por_que: `${p(f.con_215011)}% toca 215011*` };
  if (p(f.con_52) >= 50) return { tipo: 'por_categoria', por_que: `${p(f.con_52)}% toca 52*` };
  return { tipo: 'no_aplica', por_que: `no toca cuenta de gasto (${p(f.con_52)}% en 52*)` };
}

// ── Main ──────────────────────────────────────────────────────────────────────────────────────
(async () => {
  console.log(`\n[CP.8.18] derivador de reglas · ventana ${DESDE} -> ${HASTA}`);

  const cb = await leerCb();
  const { abonos, renglones } = await leerContpaqi();

  const idx = new Map();
  for (const a of abonos) {
    const k = `${a.cuenta_banco}|${a.fecha}|${a.importe.toFixed(2)}`;
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push(a);
  }
  const porPoliza = new Map();
  for (const r of renglones) {
    if (!porPoliza.has(r.idpol)) porPoliza.set(r.idpol, []);
    porPoliza.get(r.idpol).push(r);
  }

  const real = corre(0)(cb, idx, porPoliza);
  const placebo = corre(PLACEBO_DIAS)(cb, idx, porPoliza);

  console.log(`\nCB egresos con cuenta de banco enlazada : ${cb.length}`);
  console.log(`ContPAQi abonos 102*                    : ${abonos.length}`);
  console.log(`ContPAQi renglones en la ventana        : ${renglones.length}`);

  // El número real NUNCA se imprime solo.
  const razon = placebo.exacto === 0 ? Infinity : real.exacto / placebo.exacto;
  console.log('\n=== PAREO (el placebo va al lado, siempre) ===');
  console.table([
    {
      corrida: 'real',
      exacto: real.exacto,
      pct: pct(real.exacto, real.total),
      ambiguo: real.ambiguo,
      sin_pareo: real.sin,
    },
    {
      corrida: `placebo +${PLACEBO_DIAS}d`,
      exacto: placebo.exacto,
      pct: pct(placebo.exacto, placebo.total),
      ambiguo: placebo.ambiguo,
      sin_pareo: placebo.sin,
    },
  ]);
  console.log(`razon real/placebo : ${razon === Infinity ? 'sin ruido medible' : `${razon.toFixed(0)}x`}`);
  if (razon !== Infinity && razon < 10) {
    console.log('ADVERTENCIA: menos de 10x el piso de ruido. Esta derivacion NO es evidencia suficiente.');
  }

  // ── Forma del asiento y tipo de regla propuesto ──────────────────────────────────────────
  const formaFilas = [...real.forma.entries()]
    .sort((a, b) => b[1].n - a[1].n)
    .map(([categoria, f]) => {
      const t = tipoRegla(f);
      return {
        categoria,
        pareados: f.n,
        rengl_prom: +(f.renglones / f.n).toFixed(1),
        pct_IVA: pct(f.con_iva, f.n),
        pct_2120: pct(f.con_2120, f.n),
        pct_215011: pct(f.con_215011, f.n),
        pct_52: pct(f.con_52, f.n),
        tipo_regla: t.tipo,
        evidencia: t.por_que,
        muestra: f.n < MIN_VOTOS * 3 ? 'CHICA' : '',
      };
    });
  console.log('\n=== FORMA DEL ASIENTO REAL -> tipo_regla propuesto ===');
  console.table(formaFilas);

  /**
   * ⭐⭐ **El `tipo_regla` se vuelve a calcular SÓLO sobre pólizas 1:1, y se compara.**
   *
   * Hizo falta porque el filtro de `MAX_RENGLONES` destruyó la cuenta candidata de
   * `comision_bancaria` (94.4 % → desaparece: era 100 % artefacto del lote) y cambió la de
   * `compra_tarjeta` (73.8 % GASOLINA → 36.4 % TARJETA DE CRÉDITO). Si el agrupamiento contaminó
   * ESO, hay que comprobar que no contaminó también el tipo — y no darlo por bueno porque
   * «mide otra cosa».
   *
   * Un tipo que cambia al restringir el universo **no es un tipo derivado: es un promedio del
   * lote**, y habría que retractarlo igual que la cuenta.
   */
  const corre1a1 = corre(0);
  const forma11 = new Map();
  for (const m of cb) {
    const hit = idx.get(`${m.cuenta_banco}|${m.fecha}|${m.importe.toFixed(2)}`);
    if (!hit || hit.length > 1) continue;
    const lineas = porPoliza.get(hit[0].idpol) || [];
    if (MAX_RENGLONES > 0 && lineas.length > MAX_RENGLONES) continue;
    const cargos = lineas.filter(esCargo);
    const f = forma11.get(m.categoria)
      || { n: 0, renglones: 0, con_iva: 0, con_2120: 0, con_215011: 0, con_52: 0 };
    f.n += 1;
    f.renglones += lineas.length;
    if (cargos.some((x) => esProveedor(x.cuenta))) f.con_2120 += 1;
    if (cargos.some((x) => x.cuenta.startsWith('215011'))) f.con_215011 += 1;
    if (cargos.some((x) => x.cuenta.startsWith('52'))) f.con_52 += 1;
    forma11.set(m.categoria, f);
  }
  void corre1a1;
  const comparacion = formaFilas.map((f) => {
    const g = forma11.get(f.categoria);
    const t2 = tipoRegla(g);
    return {
      categoria: f.categoria,
      tipo_todas: f.tipo_regla,
      pareados_1a1: g ? g.n : 0,
      tipo_solo_1a1: g ? t2.tipo : 'sin muestra',
      estable: !g || g.n < MIN_VOTOS ? '(muestra chica)' : (f.tipo_regla === t2.tipo ? 'SI' : '⛔ CAMBIA'),
    };
  });
  console.log('\n=== ¿El tipo_regla sobrevive al filtro 1:1? (si cambia, hay que retractarlo) ===');
  console.table(comparacion);
  const cambian = comparacion.filter((c) => c.estable === '⛔ CAMBIA');
  if (cambian.length) {
    console.log(`⛔ ${cambian.length} categoria(s) cambian de tipo al restringir: `
      + `${cambian.map((c) => c.categoria).join(', ')}`);
  }

  /**
   * ⛔ **Freno de clasificador muerto.** Si TODAS las categorías caen en el mismo tipo, o si
   * ninguna toca una cuenta de gasto, lo que está roto es el clasificador — no el mundo. Es
   * exactamente lo que pasó con `TipoMovto` (`bit` leído como `=== 0`): doce categorías en
   * `no_aplica` con una evidencia que sonaba razonable.
   *
   * Un cero que nadie cuestiona es peor que un error, porque se publica.
   */
  const tiposVistos = new Set(formaFilas.map((f) => f.tipo_regla));
  const algunaTocaGasto = formaFilas.some((f) => f.pct_52 > 0 || f.pct_2120 > 0 || f.pct_215011 > 0);
  if (formaFilas.length >= 3 && (tiposVistos.size === 1 || !algunaTocaGasto)) {
    console.error(
      '\nFATAL: el clasificador puso TODO en el mismo cubo '
      + `(${[...tiposVistos].join(', ')}) o nada toca una cuenta de gasto.\n`
      + 'Eso no es un hallazgo: es un clasificador roto. No se publica.',
    );
    process.exit(2);
  }

  // ── Cuentas candidatas por categoría ─────────────────────────────────────────────────────
  const totalPorCat = new Map();
  for (const [k, n] of real.votos) {
    const cat = k.split(SEP)[0];
    totalPorCat.set(cat, (totalPorCat.get(cat) || 0) + n);
  }
  const candidatas = [...real.votos.entries()]
    .map(([k, n]) => {
      const [categoria, cuenta, nombre] = k.split(SEP);
      return { categoria, cuenta, nombre, votos: n, pct: pct(n, totalPorCat.get(categoria)) };
    })
    .filter((r) => r.votos >= MIN_VOTOS)
    .sort((a, b) => a.categoria.localeCompare(b.categoria) || b.votos - a.votos);

  console.log(`\n=== CUENTAS CANDIDATAS (>=${MIN_VOTOS} votos) — el contador CONFIRMA, no decide ===`);
  console.table(candidatas);

  // Las tres ausencias son distintas y se nombran distinto (ADR-056).
  const vistas = new Set(cb.map((m) => m.categoria));
  const sinPareo = [...vistas].filter((c) => !real.forma.has(c));
  const sinCandidata = [...real.forma.keys()].filter((c) => !totalPorCat.has(c));
  if (sinCandidata.length) console.log(`pareadas pero SIN cuenta candidata : ${sinCandidata.join(', ')}`);
  if (sinPareo.length) console.log(`SIN MEDIR (cero pareos en la ventana): ${sinPareo.join(', ')}`);

  if (CSV) {
    const cab = 'categoria,cuenta,nombre,votos,pct\n';
    const cuerpo = candidatas
      .map((r) => `${r.categoria},${r.cuenta},"${r.nombre.replace(/"/g, '""')}",${r.votos},${r.pct}`)
      .join('\n');
    fs.writeFileSync(CSV, `${cab}${cuerpo}\n`, 'utf8');
    console.log(`\nCSV escrito: ${CSV}`);
  }


  /**
   * ── `[CP.8.45]` `--apply`: el derivador deja de ser un informe y se vuelve CARRIL ──────────
   *
   * ⛔ **Por qué hacía falta.** Este script se corrió UNA vez (feb-2026) y nunca más. Medido el
   * 2026-10-12 sobre 8 meses: los rechazos por `sin_medir` pasaron de **21 en enero a 254 en
   * julio y 231 en agosto** — cada categoría de CB que nació después de aquella ventana cae en
   * `sin_medir` y se queda ahí para siempre. No es que no se pueda clasificar: es que nadie
   * volvió a correr esto. *Un carril es script + agenda + latido; faltaban los dos últimos.*
   *
   * ── ⛔ Lo que escribe, y lo que NO ───────────────────────────────────────────────────────
   * Escribe **sólo la CLASIFICACIÓN** (`tipo_regla`, `forma_medida`), que es lo que `[CP.8.18]`
   * midió que no hay que preguntarle al contador. **Jamás** toca `cuenta_gasto`, `confianza_pct`
   * ni `estado`: ésas son su firma, y una cuenta equivocada **cuadra igual** — no se ve hasta la
   * balanza.
   *
   * ── Las cuatro condiciones, conjuntas ────────────────────────────────────────────────────
   *  1. la regla está hoy en `sin_medir` — **nunca se pisa una clasificación ya medida**, porque
   *     reclasificar en silencio es cómo se mueve dinero sin que nadie lo decida;
   *  2. su `estado` sigue en `sin_regla` — si el contador ya firmó, acá no se toca nada;
   *  3. ⭐ el tipo **sobrevive al filtro 1:1** (`estable === 'SI'`). Es la guarda que importa:
   *     `[CP.8.27]` midió que `cobranza` y `servicios` CAMBIAN de tipo al restringir, porque sus
   *     pólizas promedian 255 y 4.9 renglones. Un tipo que depende del agrupamiento no es un tipo;
   *  4. hay muestra (`pareados >= MIN_VOTOS`).
   *
   * Y no corre si el freno de clasificador muerto disparó: ese `process.exit(2)` está arriba a
   * propósito, antes de esto.
   */
  const APPLY = process.argv.map((a) => a.trim()).includes('--apply');
  // ⚠️ El `.trim()` no es cosmético: en `[VL.4]` un `crontab` exportado con CRLF dejó el
  // argumento como `--apply\r`, `includes()` es comparación EXACTA, y nueve carriles corrieron
  // en seco imprimiendo "ok" durante horas. Se paga una vez.

  const estables = new Map(comparacion.map((c) => [c.categoria, c.estable]));
  const candidatosApply = formaFilas.filter((f) =>
    f.pareados >= MIN_VOTOS && estables.get(f.categoria) === 'SI');

  console.log(`\n=== [CP.8.45] clasificables con evidencia estable: ${candidatosApply.length} ===`);
  console.table(candidatosApply.map((f) => ({
    categoria: f.categoria, tipo_regla: f.tipo_regla, pareados: f.pareados, evidencia: f.evidencia,
  })));

  const pg = new Client({ connectionString: DST });
  await pg.connect();
  const t0 = Date.now();
  let tocadas = 0;
  const detalle = [];
  try {
    for (const f of candidatosApply) {
      const { rows } = await pg.query(
        `SELECT tipo_regla, estado FROM contpaqi.account_rules
          WHERE tenant_id = $1 AND categoria_code = $2`, [TENANT, f.categoria]);
      if (!rows.length) { detalle.push(`${f.categoria}: sin fila de regla`); continue; }
      const r = rows[0];
      if (r.tipo_regla !== 'sin_medir') { continue; }          // (1) ya clasificada
      if (r.estado !== 'sin_regla') { detalle.push(`${f.categoria}: FIRMADA, no se toca`); continue; } // (2)
      if (!APPLY) { detalle.push(`${f.categoria}: sin_medir -> ${f.tipo_regla} (seco)`); tocadas++; continue; }
      await pg.query(
        `UPDATE contpaqi.account_rules
            SET tipo_regla = $3, forma_medida = $4, updated_at = now()
          WHERE tenant_id = $1 AND categoria_code = $2
            AND tipo_regla = 'sin_medir' AND estado = 'sin_regla'`,
        [TENANT, f.categoria, f.tipo_regla,
          `[CP.8.45] ${DESDE}..${HASTA} · ${f.pareados} pareados · ${f.evidencia} · estable bajo 1:1`]);
      tocadas++;
      detalle.push(`${f.categoria}: sin_medir -> ${f.tipo_regla}`);
    }

    /**
     * ⭐ El latido mide ENTREGA, no "el proceso corrió" (ADR-053): lo que reporta es cuántas
     * reglas quedaron clasificadas y cuántas siguen sin medir — que es la cifra que crece cuando
     * este carril deja de correr. Un `ok` con la nota vacía no diría nada.
     */
    const { rows: est } = await pg.query(
      `SELECT count(*) FILTER (WHERE tipo_regla = 'sin_medir')::int AS sin_medir,
              count(*)::int AS total
         FROM contpaqi.account_rules WHERE tenant_id = $1`, [TENANT]);
    const nota = `${tocadas} clasificadas · ${est[0].sin_medir} siguen sin medir de ${est[0].total}`
      + (APPLY ? '' : ' (SECO: sin --apply no se escribió nada)');
    console.log(`\n[CP.8.45] ${nota}`);
    if (detalle.length) detalle.forEach((d) => console.log('   ' + d));

    if (APPLY) {
      await pg.query(
        `INSERT INTO analytics.cron_runs
           (tenant_id, job_key, label, last_start, last_finish, status, rows_affected, duration_ms, note, host)
         VALUES ($1,'contpaqi_derivador','Derivador del mapa categoria->cuenta (ContPAQi)',
                 to_timestamp($2/1000.0), now(), $3, $4, $5, $6, 'script')
         ON CONFLICT (tenant_id, job_key) DO UPDATE SET
           last_start = EXCLUDED.last_start, last_finish = EXCLUDED.last_finish,
           status = EXCLUDED.status, rows_affected = EXCLUDED.rows_affected,
           duration_ms = EXCLUDED.duration_ms, note = EXCLUDED.note,
           host = EXCLUDED.host, error = NULL, updated_at = now()`,
        [TENANT, t0, 'ok', tocadas, Date.now() - t0, nota]);
      console.log('[CP.8.45] latido escrito en analytics.cron_runs');
    }
  } finally {
    await pg.end();
  }

  const importe = cb.reduce((s, m) => s + m.importe, 0);
  console.log(`\nuniverso medido: ${money(importe)} en ${cb.length} egresos\n`);
})().catch((e) => {
  console.error('FATAL:', e.message);
  process.exit(1);
});
