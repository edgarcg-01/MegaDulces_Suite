// `[ICR.13+13.O8]` LA VIGILANCIA DEL 13+13: tres listas de PISTAS para el capitán del folio, mientras se cuenta.
//
// Cubren lo que la especificación (§7) declaró fuera de alcance para el 8 y prometió vigilar con un guion:
//
//   unidad    productos cuya diferencia contra Kepler CUADRA CON UN FACTOR: lo anotado, pasado a otra presentación
//             que el folio conoce (caja, paquete, pieza), da lo que dice Kepler. Casi siempre es una unidad mal
//             elegida al teclear.
//   repiten   pares de anaqueles que comparten buena parte de sus productos. Casi siempre es alguien que contó un
//             anaquel con el cartel de otro.
//   vacios    quién declaró niveles vacíos, cuántos, y qué parte son de los niveles que trabajó.
//
// ⛔ Son PISTAS, no veredictos: un producto puede vivir en dos anaqueles, Kepler puede estar mal, y un nivel puede
// estar vacío de verdad. Cada renglón manda a una persona a mirar; ninguno corrige nada.
// ⛔ Las tres listas traen o delatan cantidades: son para el capitán y el supervisor, NO para quien recuenta
// (reglas 5 y 6 del método).
//
// SÓLO LECTURA: una transacción READ ONLY con tiempo límite. Imprime el nombre del servidor, nunca la dirección.
//
// Uso:
//   node database/scripts/icr/vigilancia-13-13.js <FOLIO> [resumen|unidad|repiten|vacios] [opciones]
//     --vuelta 2         la vuelta que se mira (por omisión 1; el 13+13 sólo tiene una)
//     --csv              la lista en CSV
//     --base <VARIABLE>  la variable del .env con la conexión (por omisión PROD_DB_URL)
//
// Las cantidades son `quantity_native` (lo convertido a la unidad de Kepler) y el pliegue de «deshacer» es el del
// plan B (`plan-b-13-13.js`), que ya está cruzado contra el del servicio.
//
// Lo que NO hace (declarado en la especificación, §10 «O8 · La vigilancia»): no ve lo que un teléfono rechazó ni
// lo que tiene por subir (eso vive en el teléfono), no calcula la exactitud, y la escalera de Kepler que usa para
// proponer una presentación es la capturada, sin verificar.
'use strict';
const path = require('path');
const B = require('./plan-b-13-13.js');

const UMBRALES = Object.freeze({
  /** La unidad: la hipótesis tiene que borrar casi toda la diferencia (lo que queda, a lo más esta parte de ella)… */
  unidad_max_parte_de_la_diferencia: 0.1,
  /** …y dejar lo anotado cerca de Kepler: a lo más esta parte de Kepler (o la pieza de tolerancia del método). */
  unidad_max_parte_de_kepler: 0.15,
  /** Un par de anaqueles sale si comparte al menos estos productos… */
  repiten_min_comunes: 5,
  /** …y son al menos esta parte del anaquel más chico de los dos. */
  repiten_min_parte: 0.5,
  /** Una persona sale señalada si declaró al menos estos niveles vacíos… */
  vacios_min: 3,
  /** …y son al menos esta parte de los niveles que trabajó. */
  vacios_min_parte: 0.3,
});

const num = (v) => (v == null ? null : Number(v));
const porTexto = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const limpio = (f) => Math.round(f * 1000) / 1000;

// ── 1 · La unidad (puro) ───────────────────────────────────────────────────────────────────

/**
 * Los renglones cuya diferencia contra Kepler cuadra con un cambio de presentación.
 *
 * `factores` son las piezas por unidad de cada presentación que el folio vio para ese producto (la del renglón y
 * las de sus capturas, y la escalera de Kepler); la pieza suelta (1) siempre entra. La hipótesis «se contó en la
 * presentación A y se guardó como la B» dice que lo real es `contado × A / B`. El renglón sale si esa hipótesis
 * BORRA casi toda la diferencia contra Kepler y deja lo anotado cerca de Kepler.
 *
 * ⛔ No se pide que coincida con Kepler dentro de la tolerancia del método: Kepler rara vez es exacto. En el caso
 * conocido de Yurécuaro (19 paquetes de 6 guardados como cajas de 192) lo real eran 116 piezas y Kepler decía 125:
 * con la tolerancia del método ese caso NO salía.
 *
 * No sale: lo que ya coincide, lo anotado en cero (eso se busca, no se corrige) y Kepler en cero o negativo.
 */
function unidadSospechosa(renglones, p = B.PARAMETROS, u = UMBRALES) {
  const salida = [];
  for (const r of renglones) {
    if (!(r.kepler > 0) || !(r.contado > 0)) continue;
    if (B.coinciden(r.contado, r.kepler, p)) continue;
    const diferencia = Math.abs(r.contado - r.kepler);
    const F = [...new Set([1, ...r.factores.filter((f) => Number.isFinite(f) && f > 0).map(limpio)])].sort((a, b) => a - b);
    let mejor = null;
    for (const a of F) {
      for (const b of F) {
        if (a === b) continue;
        const real = (r.contado * a) / b;
        const error = Math.abs(real - r.kepler);
        if (error > diferencia * u.unidad_max_parte_de_la_diferencia) continue;
        if (error > Math.max(r.kepler * u.unidad_max_parte_de_kepler, p.tolerancia_min_piezas)) continue;
        if (!mejor || error < mejor.error) mejor = { se_conto_por: a, se_guardo_por: b, error, seria: real };
      }
    }
    if (!mejor) continue;
    salida.push({
      ...r,
      se_conto_por: mejor.se_conto_por,
      se_guardo_por: mejor.se_guardo_por,
      seria: Math.round(mejor.seria * 1000) / 1000,
      sentido: r.contado > r.kepler ? 'anotado de más' : 'anotado de menos',
      diferencia,
    });
  }
  return salida.sort((x, y) => y.diferencia - x.diferencia || porTexto(String(x.sku), String(y.sku)));
}

// ── 2 · Anaqueles que repiten a otro (puro) ───────────────────────────────────────────────────

/**
 * Los pares de anaqueles que comparten productos. `anaqueles`: `[{ aisle_id, codigo, productos:Set, personas:Set }]`.
 * La parte se mide sobre el anaquel más chico: si alguien contó el anaquel A con el cartel de B, casi todo lo de
 * esa pasada está también en el B verdadero, aunque B tenga mucho más.
 */
function anaquelesQueRepiten(anaqueles, u = UMBRALES) {
  const salida = [];
  const lista = [...anaqueles].sort((a, b) => porTexto(String(a.codigo), String(b.codigo)));
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      const a = lista[i];
      const b = lista[j];
      let comunes = 0;
      const [chico, grande] = a.productos.size <= b.productos.size ? [a, b] : [b, a];
      for (const x of chico.productos) if (grande.productos.has(x)) comunes++;
      if (comunes < u.repiten_min_comunes) continue;
      const parte = comunes / chico.productos.size;
      if (parte < u.repiten_min_parte) continue;
      salida.push({ a, b, comunes, parte, chico: chico.codigo });
    }
  }
  return salida.sort((x, y) => y.parte - x.parte || y.comunes - x.comunes || porTexto(String(x.a.codigo), String(y.a.codigo)));
}

// ── 3 · Niveles declarados vacíos, por persona (puro) ─────────────────────────────────────────────

/**
 * `vacios`: `[{ bin_id, declared_by }]` · `conCaptura`: `Map<persona, Set<bin_id>>` (niveles donde esa persona tiene
 * una captura viva). Un nivel declarado vacío que además tiene capturas vivas de esa persona se cuenta aparte: no
 * estaba vacío.
 */
function vaciosPorPersona(vacios, conCaptura, u = UMBRALES) {
  const porPersona = new Map();
  for (const v of vacios) {
    const p = porPersona.get(v.declared_by) ?? { persona: v.declared_by, vacios: new Set(), vacios_con_captura: new Set() };
    p.vacios.add(v.bin_id);
    if (conCaptura.get(v.declared_by)?.has(v.bin_id)) p.vacios_con_captura.add(v.bin_id);
    porPersona.set(v.declared_by, p);
  }
  const salida = [];
  for (const p of porPersona.values()) {
    const trabajados = new Set([...(conCaptura.get(p.persona) ?? []), ...p.vacios]);
    const parte = p.vacios.size / trabajados.size;
    salida.push({
      persona: p.persona,
      vacios: p.vacios.size,
      niveles_trabajados: trabajados.size,
      parte,
      vacios_con_captura: p.vacios_con_captura.size,
      senalada: p.vacios.size >= u.vacios_min && parte >= u.vacios_min_parte,
    });
  }
  return salida.sort((x, y) => Number(y.senalada) - Number(x.senalada) || y.parte - x.parte || y.vacios - x.vacios);
}

// ── Armar con lo leído (puro) ─────────────────────────────────────────────────────────────────

function armar(l, u = UMBRALES) {
  const declarado = [];
  const vivas = B.capturasVivas(l.capturas);
  const codigoRack = new Map(l.racks.map((r) => [r.aisle_id, r.codigo ?? '(anaquel sin código)']));
  const codigoNivel = new Map(l.niveles.map((n) => [n.bin_id, n.codigo]));
  const nombre = (id) => l.personas.get(id) ?? '(sin nombre)';

  // 1 · la unidad
  const porItem = new Map();
  for (const c of l.capturas) {
    if (c.capture_kind === 'undo') continue;
    const x = porItem.get(c.item_id) ?? { factores: new Set(), contado: 0, donde: new Set(), quienes: new Set(), con_viva: false };
    if (c.unit_factor != null) x.factores.add(num(c.unit_factor));
    porItem.set(c.item_id, x);
  }
  let sinEquivalencia = 0;
  for (const c of vivas) {
    const x = porItem.get(c.item_id);
    x.contado += num(c.quantity_native);
    x.con_viva = true;
    x.donde.add(c.bin_id ? (codigoNivel.get(c.bin_id) ?? '(nivel fuera del croquis)') : (codigoRack.get(c.aisle_id) ?? '(sin anaquel)'));
    x.quienes.add(nombre(c.applied_by));
    if (c.unit && c.unit_factor == null) sinEquivalencia++;
  }
  const renglones = [];
  for (const it of l.items) {
    const x = porItem.get(it.item_id);
    if (!x || !x.con_viva) continue;
    const factores = [...x.factores];
    if (it.unit_factor != null) factores.push(num(it.unit_factor));
    if (it.factor_de_la_vuelta != null) factores.push(num(it.factor_de_la_vuelta));
    for (const f of l.escalera.get(String(it.sku ?? '').trim()) ?? []) factores.push(f);
    renglones.push({ item_id: it.item_id, sku: it.sku, nombre: it.nombre, kepler: it.expected_qty ?? 0, contado: x.contado, factores, donde: [...x.donde].sort(), quienes: [...x.quienes].sort() });
  }
  const unidad = unidadSospechosa(renglones, l.parametros ?? B.PARAMETROS, u);
  if (!l.hay_escalera) declarado.push('Esta base no tiene la escalera de unidades de Kepler: sólo se conocen las presentaciones que el folio vio.');
  const conUnaSolaPresentacion = renglones.filter((r) => new Set([1, ...r.factores.map(limpio)]).size === 1).length;
  if (sinEquivalencia) declarado.push(`${sinEquivalencia} captura(s) sin equivalencia de unidad: de ésas no se sabe cuántas piezas trae lo que se tecleó, y esta lista no las puede juzgar.`);
  if (conUnaSolaPresentacion) declarado.push(`${conUnaSolaPresentacion} de ${renglones.length} producto(s) anotados sólo tienen la pieza suelta como presentación conocida: ahí una caja tecleada como pieza no se puede ver.`);

  // 2 · anaqueles que repiten
  const porRack = new Map();
  let sinRack = 0;
  for (const c of vivas) {
    if (!c.aisle_id) {
      sinRack++;
      continue;
    }
    const x = porRack.get(c.aisle_id) ?? { aisle_id: c.aisle_id, codigo: codigoRack.get(c.aisle_id) ?? '(anaquel sin código)', productos: new Set(), personas: new Set() };
    x.productos.add(c.item_id);
    x.personas.add(nombre(c.applied_by));
    porRack.set(c.aisle_id, x);
  }
  if (sinRack) declarado.push(`${sinRack} captura(s) viva(s) sin anaquel: no entran a la comparación de anaqueles.`);
  const repiten = anaquelesQueRepiten([...porRack.values()], u);

  // 3 · vacíos por persona
  const conCaptura = new Map();
  for (const c of vivas) {
    if (!c.bin_id || !c.applied_by) continue;
    const s = conCaptura.get(c.applied_by) ?? new Set();
    s.add(c.bin_id);
    conCaptura.set(c.applied_by, s);
  }
  const vacios = vaciosPorPersona(l.vacios, conCaptura, u).map((v) => ({ ...v, nombre: nombre(v.persona) }));

  return { folio: l.folio, vuelta: l.vuelta, productos_anotados: renglones.length, anaqueles_con_captura: porRack.size, unidad, repiten, vacios, niveles_vacios: l.vacios.length, declarado, umbrales: u };
}

// ── La lectura ───────────────────────────────────────────────────────────────────────────────

const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function leer(db, folioTexto, vuelta = 1) {
  if (![1, 2, 3].includes(vuelta)) throw new Error('la vuelta es 1, 2 o 3');
  const f = (await db.raw(`SELECT id, folio, status, warehouse_id FROM commercial.inventory_counts WHERE ${ES_UUID.test(folioTexto) ? 'id' : 'folio'} = ?`, [folioTexto])).rows[0];
  if (!f) throw new Error(`no hay un folio ${folioTexto}`);
  const id = f.id;
  const racks = (
    await db.raw(
      `SELECT s.aisle_id, ra.code AS codigo FROM commercial.inventory_count_rack_state s
         LEFT JOIN commercial.v_warehouse_racks ra ON ra.id = s.aisle_id WHERE s.count_id = ? AND s.pass = ?`,
      [id, vuelta],
    )
  ).rows;
  const items = (
    await db.raw(
      `SELECT i.id AS item_id, COALESCE(p.sku, i.product_sku) AS sku, p.nombre, i.expected_qty, i.unit_factor, i.count_${vuelta}_factor AS factor_de_la_vuelta
         FROM commercial.inventory_count_items i LEFT JOIN catalog.products p ON p.id = i.product_id WHERE i.count_id = ?`,
      [id],
    )
  ).rows.map((r) => ({ ...r, expected_qty: num(r.expected_qty) }));
  const capturas = (
    await db.raw(
      `SELECT scan_uuid::text AS scan_uuid, item_id, slot, aisle_id, applied_by, applied_at, quantity_native, unit, unit_factor, capture_kind,
              undoes_scan_uuid::text AS undoes_scan_uuid, bin_id
         FROM commercial.inventory_count_scan_log WHERE count_id = ? AND slot = ? ORDER BY applied_at, scan_uuid`,
      [id, `count_${vuelta}`],
    )
  ).rows;
  const vacios = (await db.raw(`SELECT aisle_id, bin_id, declared_by, declared_at FROM commercial.inventory_count_level_state WHERE count_id = ? AND pass = ? AND empty = true`, [id, vuelta])).rows;
  const idsNivel = [...new Set([...capturas.map((c) => c.bin_id), ...vacios.map((v) => v.bin_id)].filter(Boolean))];
  const niveles = idsNivel.length ? (await db.raw(`SELECT id AS bin_id, code AS codigo FROM commercial.warehouse_bins WHERE id = ANY(?::uuid[])`, [idsNivel])).rows : [];
  const idsPersona = [...new Set([...capturas.map((c) => c.applied_by), ...vacios.map((v) => v.declared_by)].filter(Boolean))];
  const personas = new Map(
    (idsPersona.length ? (await db.raw(`SELECT id, COALESCE(NULLIF(btrim(nombre), ''), username) AS nombre FROM identity.users WHERE id = ANY(?::uuid[])`, [idsPersona])).rows : []).map((r) => [r.id, r.nombre]),
  );
  // La escalera de Kepler de la sucursal del folio: cuántas piezas trae el paquete y la caja de cada producto.
  // ⚠️ Son los factores CAPTURADOS en Kepler, sin el testigo de costo que el servicio exige para convertir: aquí
  // sólo proponen una hipótesis, no convierten nada.
  const escalera = new Map();
  const hay = (await db.raw(`SELECT to_regclass('analytics.v_kepler_unit_ladder') IS NOT NULL AS hay`)).rows[0].hay === true;
  if (hay) {
    const filas = (
      await db.raw(
        `SELECT btrim(e.sku) AS sku, e.f2_cap, e.f3_cap FROM analytics.v_kepler_unit_ladder e
          WHERE e.sucursal = (SELECT btrim(w.kepler_code) FROM commercial.warehouses w WHERE w.id = ?)`,
        [f.warehouse_id],
      )
    ).rows;
    for (const e of filas) escalera.set(e.sku, [num(e.f2_cap), num(e.f3_cap)].filter((x) => x != null && x > 1));
  }
  return { folio: { id, folio: f.folio, status: f.status }, vuelta, racks, items, capturas, vacios, niveles, personas, escalera, hay_escalera: hay, parametros: null };
}

// ── La salida ────────────────────────────────────────────────────────────────────────────────

const presentacion = (f) => (f === 1 ? 'pieza suelta' : `unidad de ${f}`);

function filasDe(r, lista) {
  if (lista === 'unidad') {
    return [
      ['sku', 'producto', 'dónde se anotó', 'quién', 'anotado', 'Kepler', 'sería', 'pista'],
      ...r.unidad.map((x) => [x.sku, x.nombre, x.donde.join(' '), x.quienes.join(', '), x.contado, x.kepler, x.seria, `${x.sentido}: cuadra si se contó en ${presentacion(x.se_conto_por)} y se guardó como ${presentacion(x.se_guardo_por)}`]),
    ];
  }
  if (lista === 'repiten') {
    return [
      ['anaquel', 'productos', 'quién lo contó', 'anaquel', 'productos', 'quién lo contó', 'en común', 'parte del más chico'],
      ...r.repiten.map((x) => [x.a.codigo, x.a.productos.size, [...x.a.personas].sort().join(', '), x.b.codigo, x.b.productos.size, [...x.b.personas].sort().join(', '), x.comunes, `${Math.round(x.parte * 100)} % de ${x.chico}`]),
    ];
  }
  if (lista === 'vacios') {
    return [
      ['persona', 'niveles declarados vacíos', 'niveles que trabajó', 'parte', 'vacíos donde sí anotó algo', 'señalada'],
      ...r.vacios.map((x) => [x.nombre, x.vacios, x.niveles_trabajados, `${Math.round(x.parte * 100)} %`, x.vacios_con_captura, x.senalada ? 'SÍ' : '']),
    ];
  }
  throw new Error(`lista desconocida: ${lista} (unidad, repiten o vacios)`);
}

function resumenDe(r) {
  const senaladas = r.vacios.filter((v) => v.senalada).length;
  return [
    `Folio ${r.folio.folio} (${r.folio.status}) · vuelta ${r.vuelta} · ${r.productos_anotados} producto(s) anotados en ${r.anaqueles_con_captura} anaquel(es)`,
    `  unidad   ${String(r.unidad.length).padStart(5)}  producto(s) cuya diferencia contra Kepler cuadra con otra presentación`,
    `  repiten  ${String(r.repiten.length).padStart(5)}  par(es) de anaqueles que comparten ${r.umbrales.repiten_min_comunes} productos o más y al menos ${Math.round(r.umbrales.repiten_min_parte * 100)} % del más chico`,
    `  vacios   ${String(r.niveles_vacios).padStart(5)}  nivel(es) declarados vacíos por ${r.vacios.length} persona(s); ${senaladas} persona(s) señalada(s)`,
    'Son pistas para mandar a alguien a mirar; ninguna es un veredicto.',
    ...(r.declarado.length ? ['DECLARADO (lo que estas listas no pueden ver):', ...r.declarado.map((d) => '  · ' + d)] : []),
  ].join('\n');
}

async function principal(argv) {
  const pos = [];
  const o = { vuelta: 1 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--csv') o.csv = true;
    else if (a === '--vuelta') o.vuelta = Number(argv[++i]);
    else if (a === '--base') o.base = argv[++i];
    else if (a.startsWith('--')) throw new Error(`opción desconocida: ${a}`);
    else pos.push(a);
  }
  const [folio, lista = 'resumen'] = pos;
  if (!folio) throw new Error('uso: node database/scripts/icr/vigilancia-13-13.js <FOLIO> [resumen|unidad|repiten|vacios] [--vuelta 2] [--csv]');
  const R = path.join(__dirname, '../../..');
  require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
  const variable = o.base ?? 'PROD_DB_URL';
  const url = process.env[variable];
  if (!url) throw new Error(`falta ${variable} en el .env`);
  const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 1 } });
  console.error('servidor:', new URL(url).hostname, '· sólo lectura');
  try {
    let l;
    await knex.transaction(async (trx) => {
      await trx.raw('SET TRANSACTION READ ONLY');
      await trx.raw("SET LOCAL statement_timeout = '60s'");
      l = await leer(trx, folio, o.vuelta);
    });
    const r = armar(l);
    if (lista === 'resumen') {
      console.log(resumenDe(r));
      return;
    }
    console.error('⛔ ESTA HOJA ES PARA EL CAPITÁN Y EL SUPERVISOR: trae o delata cantidades. Quien recuenta no la ve.');
    const filas = filasDe(r, lista);
    if (o.csv) console.log(B.csvDe(filas));
    else {
      console.log(resumenDe(r) + '\n');
      const anchos = filas[0].map((_, i) => Math.min(60, Math.max(...filas.map((f) => String(f[i] ?? '').length))));
      for (const f of filas) console.log(f.map((c, i) => String(c ?? '').slice(0, 60).padEnd(anchos[i])).join(' | '));
      console.log(`\n${filas.length - 1} renglón(es)`);
    }
  } finally {
    await knex.destroy();
  }
}

module.exports = { UMBRALES, unidadSospechosa, anaquelesQueRepiten, vaciosPorPersona, armar, leer, filasDe, resumenDe };

if (require.main === module) {
  principal(process.argv.slice(2)).catch((e) => {
    console.error('ERR', e.message);
    process.exit(1);
  });
}
