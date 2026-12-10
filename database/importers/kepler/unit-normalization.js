/* eslint-disable no-console */
/**
 * RS.3 — Modelo de normalización de UNIDAD DE VENTA (compartido).
 *
 * La venta on-prem registra cada línea en su unidad real (`unidad`: PAQ/PZA/KG/500/CJA/CUB…).
 * Sumar `cantidad` a ciegas mezcla paquetes + piezas + kg en un solo número. Este módulo
 * convierte cada línea a un CANÓNICO coherente por producto:
 *   · producto de PIEZA → PIEZAS   (PAQ×pack, CJA×box, PZA×1)
 *   · producto de PESO  → KG       (KG×1, 500×.5, PAQ/CUB×gramaje)
 *
 * Lo usan: import-sales-fact.js (sales_daily), import-rotation-from-consolidado.js (rotación),
 * import-sales-boxes-monthly.js (tabla de cajas). Fuente única de la lógica → no divergen.
 */

// Unidades de venta que representan PESO (no cuenta de piezas).
const WEIGHT_U = new Set(['KG', '1KG', '2KG', '3KG', '5KG', 'CUB', 'BTO', 'BULTO']);

// Etiqueta de unidad que es gramos numéricos ("500" = 500 g = 0.5 kg).
const gramsUnitKg = (u) => { const m = /^(\d+(?:\.\d+)?)$/.exec(u); return m ? Number(m[1]) / 1000 : null; };

// kg que representa una línea vendida en unidad `u` (solo unidades de peso conocidas).
function kgFromUnit(u) {
  if (u === 'KG' || u === '1KG') return 1;
  if (u === '2KG') return 2; if (u === '3KG') return 3; if (u === '5KG') return 5;
  return gramsUnitKg(u);
}

// Gramaje del producto en kg (peso de UNA pieza/paquete/bulto) desde content ("9 kg",
// "560 g", "20 kg") o unit_base ("KG"→1, "500"→0.5). null si no se puede inferir.
function gramajeKg(content, unitBase) {
  const c = String(content || '').trim().toLowerCase();
  let m = /(\d+(?:[.,]\d+)?)\s*(kgs?|kilos?|k)\b/.exec(c);
  if (m) return Number(m[1].replace(',', '.'));
  m = /(\d+(?:[.,]\d+)?)\s*(g|gr|gramos?)\b/.exec(c);
  if (m) return Number(m[1].replace(',', '.')) / 1000;
  const ub = String(unitBase || '').trim().toUpperCase();
  if (ub === 'KG') return 1;
  const gb = /^(\d+(?:\.\d+)?)$/.exec(ub);
  if (gb) return Number(gb[1]) / 1000;
  return null;
}

// kind del producto SOLO desde el catálogo (estable, sin mirar ventas):
// peso si la unidad de venta o la unidad base lo indican; si no, pieza.
function productKind(unitSale, unitBase) {
  const us = String(unitSale || '').trim().toUpperCase();
  if (us === 'KGS' || us === 'KG') return 'weight';
  const ub = String(unitBase || '').trim().toUpperCase();
  if (WEIGHT_U.has(ub) || /^\d+(\.\d+)?$/.test(ub)) return 'weight';
  return 'piece';
}

/**
 * Construye el modelo por producto a partir de una fila de catálogo
 * { unit_sale, factor_sale, pack_size, box_size, unit_base, content }.
 * Devuelve { kind, packF, boxF, gk } listo para toCanonical.
 */
function buildModel(row) {
  const kind = productKind(row.unit_sale, row.unit_base);
  // ⚠️ U.5 — DEFECTO CONOCIDO, declarado y NO corregido acá: `factor_sale` es el fallback de los
  // DOS peldaños. Es la única fuente que la investigación probó que no tiene unidad (mitad cuenta
  // piezas, un tercio paquetes, y nada los distingue — docs/UNIDADES_DE_MEDIDA.md §4). Cuando
  // faltan `pack_size` y `box_size`, `packF === boxF` y `pickPriceTier` termina eligiendo entre
  // dos factores IDÉNTICOS: el peldaño que dice identificar no lleva información.
  // No se toca en esta pasada porque cambiar el fallback mueve `sales_daily.units` en silencio
  // para miles de SKUs. Primero se DECLARA (`rung_factor` / `rung_mixed` / `units_unresolved`);
  // corregirlo es un cambio propio, con su baseline y su validación. Ver ADR-056.
  const packF = Number(row.pack_size) > 1 ? Number(row.pack_size) : (Number(row.factor_sale) > 1 ? Number(row.factor_sale) : 1);
  const boxF = Number(row.box_size) > 1 ? Number(row.box_size) : (Number(row.factor_sale) > 1 ? Number(row.factor_sale) : 1);
  // Escala de precios PROPIA de Kepler (kdii): c90 pieza, c91 paquete, c92 caja + factores c81/c84.
  // Cuando está presente, toCanonicalPriced identifica el nivel de cada línea por su precio real
  // (sin depender del label `unidad`, que Kepler escribe de forma inconsistente).
  return {
    kind, packF, boxF, gk: gramajeKg(row.content, row.unit_base),
    pPza: Number(row.p_pza) || 0, pPaq: Number(row.p_paq) || 0, pCaja: Number(row.p_caja) || 0,
    c81: Number(row.c81) > 1 ? Number(row.c81) : 0, c84: Number(row.c84) > 1 ? Number(row.c84) : 0,
  };
}

/**
 * Identifica el NIVEL de venta de una línea por su precio unitario real contra la escala de
 * Kepler (c90/c91/c92) y devuelve el factor a PIEZAS: pieza=1, paquete=c81, caja=c84.
 * Copia la aritmética del ERP; los niveles distan ≥ el factor, así que un descuento no salta nivel.
 * null si no hay escala de precio válida.
 */
function pickPriceTier(model, unitPrice) {
  if (!(unitPrice > 0)) return null;
  const opts = [
    [1, model.pPza],
    [model.c81 || model.packF || 1, model.pPaq],
    [model.c84 || model.boxF || 1, model.pCaja],
  ].filter(([f, pr]) => f >= 1 && pr > 0);
  if (!opts.length) return null;
  let bestF = null, bd = Infinity;
  for (const [f, pr] of opts) { const d = Math.abs(Math.log(unitPrice / pr)); if (d < bd) { bd = d; bestF = f; } }
  return bestF;
}

/**
 * `[PQ.176.2]` La escalera de UNA sucursal, tal como la escribe su `kdii` (c81 piezas por paquete,
 * c84 piezas por caja, c90/c91/c92 precios). Fila de entrada: { c81, c84, p_pza, p_paq, p_caja }.
 *
 * ⛔ **Un factor 1 que Kepler ESCRIBE es un dato, no un hueco**: dice «ese peldaño ES la pieza»
 * (RA-PRO.70: Kepler repite rótulos con factor 1). Antes se leía como «no sé» y `pickPriceTier`
 * caía a `packF`/`boxF` — o sea a `factor_sale`, la fuente sin unidad de U.5 — y fabricaba un
 * paquete que el ERP no tiene, con el factor de la CAJA y el precio de la PIEZA: cualquier pieza
 * vendida con descuento caía ahí y contaba ×24, ×50. Medido el 2026-12-09 en `kepler_ods.kdii`: el
 * precio confirma el factor 1 en **29,228 de 29,439** paquetes (99.3 %) y **2,649 de 2,767** cajas
 * (95.7 %), y los 31 SKUs que lo contradicen no tienen una sola venta cobrada en peldaño > 1 a 90 d.
 * Sólo 0/NULL es «no lo sé» y deja caer al catálogo, como siempre.
 */
function ladderFromKdii(row) {
  const factor = (v) => { const n = Number(v); return n >= 1 ? n : 0; };
  return {
    pPza: Number(row.p_pza) || 0, pPaq: Number(row.p_paq) || 0, pCaja: Number(row.p_caja) || 0,
    c81: factor(row.c81), c84: factor(row.c84),
  };
}

/**
 * `[PQ.176.2]` ¿La escalera de UNA sucursal es coherente consigo misma? Cada peldaño de factor
 * conocido (≥ 1) y con precio, dividido entre su factor, tiene que costar por pieza al menos la
 * MITAD que la pieza suelta. Un paquete o una caja nunca sale tan barato por pieza: medido el
 * 2026-12-09 en `kepler_ods.kdii`, de **112,480** peldaños de escaleras sanas **ninguno** queda
 * debajo de 0.5 (el 1 % más bajo: 0.69 en caja y 0.77 en paquete; el 99 % más alto, 1.000). Las
 * fichas pegadas del 2/3-dic ($80.08 / $76.11 / $1,334.13, `[PQ.112.9]`) bajan hasta **0.024**: un
 * «paquete de 11 a $76.11» contra una pieza de $80.08.
 * Sólo se juzga el lado BARATO a propósito: es el que jala una venta de pieza a un factor grande e
 * infla. Una pieza sin precio no se puede juzgar y no descalifica.
 *
 * ⛔ Se juzga con el factor que **de verdad se va a aplicar**, no sólo con el que escribe Kepler:
 * con c81/c84 en 0 («no lo sé»), `pickPriceTier` cae a `packF`/`boxF` del catálogo (`fb`, el modelo
 * de `buildModel`), así que ése es el factor que hay que poner a prueba. Sin esto, una ficha pegada
 * SIN factores pasaba por coherente, sus precios entraban al máximo y la venta volvía a contar ×50
 * con `factor_sale` (lo encontró la revisión independiente del PR, 2026-12-09). Sin `fb`, un factor 0
 * no se juzga.
 */
const COHERENCIA_MIN = 0.5;
function isCoherentLadder(l, fb) {
  if (!(l && l.pPza > 0)) return true;
  const efectivo = (f, alt) => (f >= 1 ? f : (Number(alt) >= 1 ? Number(alt) : 0));
  for (const [f, p] of [[efectivo(l.c81, fb && fb.packF), l.pPaq], [efectivo(l.c84, fb && fb.boxF), l.pCaja]]) {
    if (f >= 1 && p > 0 && p / f / l.pPza < COHERENCIA_MIN) return false;
  }
  return true;
}

/**
 * `[PQ.176.2]` La misma escalera sin el peldaño que Kepler dejó SIN factor (0) y que, con el factor del
 * catálogo que se le aplicaría (`fb.packF`/`fb.boxF`), sale a menos de la mitad de la pieza: ese precio
 * no es de un paquete de ese tamaño, así que no clasifica nada (precio 0). Lo demás queda igual.
 */
function sinPeldanoDudoso(l, fb) {
  if (!(l && l.pPza > 0) || !fb) return l;
  const dudoso = (f, alt, p) => !(f >= 1) && Number(alt) >= 1 && p > 0 && p / Number(alt) / l.pPza < COHERENCIA_MIN;
  return {
    ...l,
    pPaq: dudoso(l.c81, fb.packF, l.pPaq) ? 0 : l.pPaq,
    pCaja: dudoso(l.c84, fb.boxF, l.pCaja) ? 0 : l.pCaja,
  };
}

/**
 * `[PQ.176.2]` La escalera de un SKU para clasificar su venta: el máximo por columna — como siempre —
 * pero SÓLO de las sucursales cuya escalera es coherente. `null` si ninguna lo es: entonces el SKU
 * queda sin escalera, la línea no se resuelve y no se infla (`units_unresolved`, se declara).
 *
 * ⛔ Antes entraban las nueve sin mirar: una sola base con la ficha pegada movía la clasificación de
 * todas, y como el nocturno recalcula 13 meses, la noche del 4-dic reescribió así la historia Kepler
 * del 95001 (Canindo tiene $19.20 y vendía a $17.89; contra el máximo «paquete $76.11» cada pieza
 * contó como 50).
 * ⚠️ Por qué NO «la escalera de la sucursal de la venta», que fue lo primero que se probó: la ficha
 * pegada también vive en la propia base de la venta (el 06015 la tiene en 00, 02, 04, 05 y 06), y
 * medido contra prod clasificaba piezas de $10.71 como paquetes de 11 — tres SKUs, $63 mil, que
 * el máximo dejaba en pieza. Quitar sólo lo incoherente deja todo lo demás exactamente como estaba.
 *
 * `fb` es el modelo del catálogo del SKU (`packF`/`boxF`). Tres escalones:
 *   1. La escalera incoherente con SUS PROPIOS factores de Kepler no vota (la ficha pegada con factores).
 *   2. De las demás, si hay alguna coherente también con el factor del catálogo, sólo votan ésas: así
 *      sale la ficha pegada SIN factores, que sólo se delata con el factor que se le aplicaría.
 *   3. Si ninguna pasa el 2, votan las del 1 pero sin el peldaño SIN factor que no cuadra
 *      (`sinPeldanoDudoso`). Es el 83405: sus nueve bases dicen pieza $32.13 y «paquete» $27 sin
 *      factor — un precio de mayoreo por pieza, no un paquete —; con el `factor_sale` 10 del catálogo
 *      una venta a $27 contaba ×10, y descartar la escalera entera dejaba su venta «sin peldaño».
 */
function mergeLadders(ladders, fb) {
  const propias = (ladders || []).filter((l) => isCoherentLadder(l));
  if (!propias.length) return null;
  const plenas = propias.filter((l) => isCoherentLadder(l, fb));
  const ok = plenas.length ? plenas : propias.map((l) => sinPeldanoDudoso(l, fb));
  const mx = (k) => Math.max(...ok.map((l) => Number(l[k]) || 0));
  return { pPza: mx('pPza'), pPaq: mx('pPaq'), pCaja: mx('pCaja'), c81: mx('c81'), c84: mx('c84') };
}

/**
 * Canónico ANCLADO A PRECIO (fiel al ERP). Producto de PIEZA: pieza = cant × factor_del_nivel,
 * donde el nivel sale del precio unitario vs la escala de Kepler. Sin escala → NO infla (la
 * cantidad de Kepler ya suele ser atómica; multiplicar por factor_sale era el bug del 12×).
 * Producto de PESO: cae al canónico por unidad+gramaje (ahí el label sí es fiable).
 */
function toCanonicalPriced(model, u, cant, unitPrice) {
  if (model.kind === 'weight') return toCanonical(model, u, cant);
  const f = pickPriceTier(model, unitPrice);
  // U.5 — `f` viaja en el resultado. Antes se calculaba acá y se perdía al volver: el fact
  // guardaba la cantidad convertida sin ninguna huella de EN QUÉ PELDAÑO se cobró, así que una
  // línea resuelta y una no resuelta quedaban indistinguibles al sumarlas.
  if (f != null) return { qty: cant * f, ok: true, f };
  return { qty: cant, ok: false, f: null }; // fallback atómico (no inflar)
}

/**
 * Convierte `cant` de la unidad `u` al canónico del producto `model` (buildModel).
 * Devuelve { qty, ok }: ok=false si no se pudo convertir (se cuenta, se deja crudo).
 */
function toCanonical(model, u, cant) {
  const uu = String(u || '').trim().toUpperCase();
  if (model.kind === 'weight') {
    const k = kgFromUnit(uu);
    if (k != null) return { qty: cant * k, ok: true, f: k };
    if (model.gk != null) return { qty: cant * model.gk, ok: true, f: model.gk }; // PAQ/PZA/CUB/BTO → gramaje
    return { qty: cant, ok: false, f: null };
  }
  if (uu === 'PZA' || uu === 'PZ' || uu === 'PIEZA') return { qty: cant, ok: true, f: 1 };
  if (uu === 'PAQ') return { qty: cant * (model.packF || 1), ok: true, f: model.packF || 1 };
  if (uu === 'CJA') return { qty: cant * (model.boxF || 1), ok: true, f: model.boxF || 1 };
  return { qty: cant, ok: false, f: null }; // unidad de peso en producto de pieza (raro)
}

module.exports = { WEIGHT_U, kgFromUnit, gramajeKg, productKind, buildModel, toCanonical, pickPriceTier, toCanonicalPriced, ladderFromKdii, isCoherentLadder, sinPeldanoDudoso, mergeLadders };
