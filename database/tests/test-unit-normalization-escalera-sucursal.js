/* eslint-disable no-console */
/**
 * `[PQ.176.2]` — El peldaño de cada venta de Kepler no lo decide una ficha mal capturada: una
 * escalera incoherente consigo misma no vota, y un factor 1 que Kepler escribe se respeta.
 *
 * Origen (medido en prod el 2026-12-09, sólo lectura): el 95001 en Canindo se vende por pieza a
 * $17.89 (su `kdii` dice c90 = $19.20, c81 = 1, c84 = 50). El importer clasificaba contra el MÁXIMO
 * de las nueve bases, donde las fichas pegadas del 2/3-dic ($80.08 / $76.11 / $1,334.13, `[PQ.112.9]`)
 * dejaban «paquete $76.11» más cerca, y como leía c81 = 1 como «no sé» inventaba un paquete con el
 * factor 50 del catálogo. Cada pieza contó como 50, y el nocturno reescribió así 13 meses.
 *
 * Las escaleras de abajo son las REALES de `kepler_ods.kdii` ese día. Sin base de datos: todo se
 * decide en funciones puras. Lo que NO se prueba acá —que `import-sales-fact.js` las arme al correr—
 * se midió aparte contra prod (`[PQ.176]` en el tracker) y se declara.
 *
 * Mutantes: `UNIT_NORM_PATH=<copia>` corre la misma prueba contra una copia desarmada del módulo.
 */
const path = require('path');

const MOD = process.env.UNIT_NORM_PATH
  || path.resolve(__dirname, '..', 'importers', 'kepler', 'unit-normalization.js');
const U = require(MOD);

let ok = 0; let fail = 0;
const check = (label, cond, detalle) => {
  if (cond) { ok++; console.log(`  ✓ ${label}`); } else { fail++; console.log(`  ✗ ${label}${detalle ? ` — ${detalle}` : ''}`); }
};
const tier = (model, price) => U.toCanonicalPriced(model, 'PZA', 10, price);
const L = (c81, c84, pza, paq, caja) => U.ladderFromKdii({ c81, c84, p_pza: pza, p_paq: paq, p_caja: caja });
// Igual que import-sales-fact.js: el modelo del catálogo va como `fb` a la coherencia.
const modelo = (catalogRow, ladders) => {
  const m = U.buildModel(catalogRow);
  return { ...m, ...(U.mergeLadders(ladders, m) || {}) };
};

console.log(`\n[PQ.176.2] escalera coherente + factor 1 de Kepler (módulo: ${path.basename(MOD)})\n`);

for (const fn of ['ladderFromKdii', 'isCoherentLadder', 'mergeLadders']) {
  if (typeof U[fn] !== 'function') { console.log(`  ✗ el módulo no exporta ${fn}`); process.exit(1); }
}

// ── 95001 PAL CACHETADON DOBLEX PICOSITO PIGUI /20 — catálogo y escaleras reales ────────────────
const CAT_95001 = { unit_sale: 'PZA', factor_sale: 50, pack_size: null, box_size: 50, unit_base: 'PAQ', content: null };
const B95 = L('1.00', '50.00', '19.20', '19.20', '872.10');        // 01, 03, 05, 06, 07, 08
const P95 = L('1.00', '50.00', '80.08', '76.11', '1334.13');       // 00, 02, 04 (ficha pegada)
const NUEVE_95001 = [P95, B95, P95, B95, P95, B95, B95, B95, B95];

console.log('1. CONTROL — el caso que se vio en pantalla');
{
  const m = modelo(CAT_95001, NUEVE_95001);
  const c = tier(m, 17.89);
  check('95001 en Canindo a $17.89, con las nueve bases → pieza (f = 1, 10 → 10)', c.ok && c.f === 1 && c.qty === 10, JSON.stringify(c));
  check('95001 a $860 (precio de caja) → caja (f = 50): el arreglo no apaga la caja', tier(m, 860).f === 50);
  check('la ficha pegada del 95001 no vota (su caja sale a 0.33 de la pieza)', !U.isCoherentLadder(P95) && U.isCoherentLadder(B95));
  check('lo que queda es la escalera de las seis bases sanas ($19.20 / $872.10)', m.pPza === 19.2 && m.pCaja === 872.1, JSON.stringify(U.mergeLadders(NUEVE_95001)));
}

console.log('\n2. El factor 1 que Kepler escribe se respeta');
{
  // Aun si la ficha pegada votara, con c81 = 1 no hay paquete que jale la pieza.
  const sola = { ...U.buildModel(CAT_95001), ...P95 };
  check('95001 a $17.89 contra la escalera pegada sola → pieza, no «paquete ×50»', tier(sola, 17.89).f === 1, JSON.stringify(tier(sola, 17.89)));
  // Skwinkles 65123: sin ficha pegada, el paquete fantasma bastaba (c91 $91.42 < c90 $91.56).
  const sk = modelo({ unit_sale: 'PZA', factor_sale: 24, pack_size: null, box_size: 24, unit_base: 'PZA' },
    [L('1.00', '24.00', '91.56', '91.42', '2014.10')]);
  check('65123 Skwinkles a $84.99 (descuento) → pieza, no «paquete ×24»', tier(sk, 84.99).f === 1, JSON.stringify(tier(sk, 84.99)));
  check('65123 a $2,014 → caja ×24 (lo legítimo sigue igual)', tier(sk, 2014).f === 24);
  // 15167 Rollo: Kepler no tiene ni paquete ni caja (c81 = c84 = 1) y el catálogo dice 50.
  const ro = modelo({ unit_sale: 'PZA', factor_sale: 50, pack_size: null, box_size: null, unit_base: 'PZA' },
    [L('1.00', '1.00', '25.25', '25.19', '25.25')]);
  check('15167 Rollo a $23.96 → pieza, no ×50 del catálogo', tier(ro, 23.96).f === 1, JSON.stringify(tier(ro, 23.96)));
}

console.log('\n3. La ficha pegada no vota aunque esté en la sucursal de la venta (lo que rompía «la escalera de la sucursal»)');
{
  // 06015 Snickers: pegada en 00, 02, 04, 05 y 06 — la mayoría — con paquete de 11 y caja de 198.
  const bS = L('11.00', '198.00', '12.29', '117.86', '1982.47');
  const pS = L('11.00', '198.00', '80.08', '76.11', '1334.13');
  const m = modelo({ unit_sale: 'PZA', factor_sale: 198, pack_size: 11, box_size: 198, unit_base: 'PZA' }, [pS, bS, pS, bS, pS, pS, pS, bS, bS]);
  check('06015 a $10.71 (pegada en 5 de 9) → pieza, no «paquete ×11»', tier(m, 10.71).f === 1, JSON.stringify(tier(m, 10.71)));
  check('06015 a $117 → paquete ×11 (el legítimo sigue)', tier(m, 117).f === 11);
  // 41012 Borracho Tocayos: pegada en 00, 01, 03, 04, con paquete de 30.
  const m2 = modelo({ unit_sale: 'PZA', factor_sale: 30, pack_size: null, box_size: 30, unit_base: 'PZA' },
    [L('30', '0', '80.08', '76.11', '1334.13'), L('30', '0', '41.24', '1132.58', '0')]);
  check('41012 a $38.62 → pieza, no «paquete ×30»', tier(m2, 38.62).f === 1, JSON.stringify(tier(m2, 38.62)));
  // 99639 Croac: dos escaleras distintas y las dos coherentes → el máximo de siempre (la pieza de $58.55).
  const m3 = modelo({ unit_sale: 'PZA', factor_sale: 30, pack_size: null, box_size: 30, unit_base: 'PZA' },
    [L('30', '0', '6.33', '112.32', '1255.06'), L('30', '0', '58.55', '1598.38', '0')]);
  check('99639 a $58.55 con dos escaleras coherentes → pieza, como antes', tier(m3, 58.55).f === 1, JSON.stringify(tier(m3, 58.55)));
}

console.log('\n4. Lo legítimo se conserva');
{
  const bf = modelo({ unit_sale: 'PZA', factor_sale: 70, pack_size: 10, box_size: 70, unit_base: 'PZA' }, [L('10.00', '70.00', '10.20', '94.22', '605.02')]);
  check('80501 Barcel a $88.78 → paquete ×10', tier(bf, 88.78).f === 10);
  check('80501 a $10.00 → pieza', tier(bf, 10).f === 1);
  check('80501 a $600 → caja ×70', tier(bf, 600).f === 70);
  const nos = modelo({ unit_sale: 'PZA', factor_sale: 12, pack_size: 12, box_size: 144, unit_base: 'PZA' }, [L('0', null, '10', '115', '0')]);
  check('c81 = 0 (no lo sé) con precio de paquete → factor del catálogo (12), sin cambio', tier(nos, 118).f === 12, JSON.stringify(tier(nos, 118)));
  const sin = U.buildModel(CAT_95001);
  const cs = tier(sin, 17.89);
  check('sin escalera de Kepler → no resuelve y NO infla (qty = cant)', !cs.ok && cs.qty === 10, JSON.stringify(cs));
  const peso = U.buildModel({ unit_sale: 'KG', factor_sale: 20, unit_base: 'KG' });
  const cp = U.toCanonicalPriced({ ...peso, ...P95 }, 'KG', 3, 100);
  check('producto de peso → kilos por su unidad (3 KG → 3), la escalera no lo toca', cp.ok && cp.qty === 3 && cp.f === 1, JSON.stringify(cp));
}

console.log('\n5. Las reglas, una por una');
{
  const l = L('1.00', '50.00', '19.20', '19.20', '872.10');
  check('ladderFromKdii: c81 "1.00" → 1 (dato, no hueco) y c84 "50.00" → 50', l.c81 === 1 && l.c84 === 50);
  check('ladderFromKdii: precios de texto → número', l.pPza === 19.2 && l.pPaq === 19.2 && l.pCaja === 872.1);
  const v = L(null, '0', null, null, null);
  check('ladderFromKdii: NULL / 0 → 0 («no lo sé») y precios ausentes → 0', v.c81 === 0 && v.c84 === 0 && v.pPza === 0 && v.pPaq === 0);
  check('coherencia: justo en la mitad (0.5) todavía vota', U.isCoherentLadder(L('10', '0', '10', '50', '0')));
  check('coherencia: debajo de la mitad (0.49) no vota', !U.isCoherentLadder(L('10', '0', '10', '49', '0')));
  check('coherencia: factor 0 (no lo sé) no se juzga', U.isCoherentLadder(L('0', '0', '80.08', '1', '1')));
  check('coherencia: sin precio de pieza no se juzga', U.isCoherentLadder(L('11', '198', '0', '76.11', '1334.13')));
  check('coherencia: el lado caro no descalifica (un paquete más caro por pieza vota)', U.isCoherentLadder(L('10', '0', '10', '300', '0')));
  check('mergeLadders: sin ninguna coherente → null (se declara, no se infla)', U.mergeLadders([P95, P95]) === null && U.mergeLadders([]) === null);
  const mm = U.mergeLadders([L('1', '12', '5', '5', '50'), L('1', '24', '6', '6', '120'), P95]);
  check('mergeLadders: el máximo de siempre, sólo entre las coherentes', mm && mm.pPza === 6 && mm.pCaja === 120 && mm.c84 === 24, JSON.stringify(mm));
}

// La revisión independiente del PR (2026-12-09) encontró que una ficha pegada SIN factores (c81/c84
// en 0 o NULL) pasaba por coherente — no había factor que juzgar —, sus precios entraban al máximo y
// `pickPriceTier` caía a `packF` = `factor_sale` 50: el mismo ×50. Se juzga el factor EFECTIVO.
console.log('\n6. Ficha pegada SIN factores: se juzga con el factor que de verdad se aplicará');
{
  const fb = U.buildModel(CAT_95001); // packF = boxF = 50 (factor_sale; pack_size NULL)
  const PEGADA = L(null, null, '80.08', '76.11', '1334.13');
  const SANA = L('0', '0', '19.20', '0', '0'); // sólo pieza, sin factores
  check('sin fb, un factor 0 no se juzga (compatibilidad)', U.isCoherentLadder(PEGADA));
  check('con fb: «paquete» de $76.11 con el factor 50 del catálogo = 0.019 de la pieza → no vota', !U.isCoherentLadder(PEGADA, fb));
  const r = tier(modelo(CAT_95001, [PEGADA, SANA, PEGADA, SANA, SANA]), 17.89);
  check('95001 a $17.89 con la pegada sin factores en 2 bases → pieza (10, f1), no 500', r.ok && r.qty === 10 && r.f === 1, JSON.stringify(r));
  const fb12 = U.buildModel({ unit_sale: 'PZA', factor_sale: 0, pack_size: 12, box_size: null, unit_base: 'PZA', content: null });
  check('una escalera sana sin factores y con el paquete del catálogo (12) sigue votando', U.isCoherentLadder(L('0', '0', '10', '110', '0'), fb12));
  check('el factor que Kepler escribe manda sobre el catálogo (paquete 1 a precio de pieza vota)', U.isCoherentLadder(L('1', '0', '19.20', '19.20', '0'), fb));

  // 83405 (real, kepler_ods.kdii 2026-12-09): las nueve bases dicen pieza $32.13 y «paquete» $27 SIN
  // factor; el catálogo, factor_sale 10. Ninguna escalera es «plena», y descartarlas todas dejaba
  // 148 renglones «sin peldaño»: se ignora sólo el peldaño dudoso.
  const CAT_83405 = { unit_sale: 'PZA', factor_sale: 10, pack_size: null, box_size: null, unit_base: 'PZA', content: '150 g' };
  const K83405 = L('0', '0', '32.13', '27', '0');
  const nueve = [K83405, K83405, K83405, K83405, K83405, K83405, K83405, K83405, K83405];
  const m83 = modelo(CAT_83405, nueve);
  check('83405: ninguna «plena» → no se queda sin escalera; se ignora el «paquete» de $27 sin factor', m83.pPza === 32.13 && m83.pPaq === 0, JSON.stringify({ pPza: m83.pPza, pPaq: m83.pPaq }));
  const a27 = tier(m83, 27); const a32 = tier(m83, 32.13);
  check('83405 a $27 → pieza (10, f1), no «paquete ×10» (100)', a27.ok && a27.qty === 10 && a27.f === 1, JSON.stringify(a27));
  check('83405 a $32.13 → pieza resuelta (no «sin peldaño»)', a32.ok && a32.f === 1, JSON.stringify(a32));
  // Con una escalera «plena», la pegada sin factores sale ENTERA: podarla dejaría su pieza de $80.08 en el
  // máximo, y una pieza vendida a $17.89 quedaría más cerca del paquete sano de $60 (×6) que de $80.08.
  const SANA6 = L('6', '0', '19.20', '60', '0');
  const r6 = tier(modelo(CAT_95001, [PEGADA, SANA6, PEGADA, SANA6]), 17.89);
  check('con una escalera plena, la pegada sin factores no presta su pieza de $80.08 (17.89 → pieza, no ×6)', r6.ok && r6.qty === 10 && r6.f === 1, JSON.stringify(r6));
  const sd = U.sinPeldanoDudoso(L('0', '0', '10', '110', '0'), fb12);
  check('sinPeldanoDudoso no toca un peldaño sin factor que sí cuadra con el catálogo', sd.pPaq === 110);
}

console.log(`\n  ${ok} OK / ${fail} fallas`);
console.log('  ~ NO MEDIDO aquí: que import-sales-fact.js arme así la escalera al correr (medido aparte contra prod)');
process.exit(fail ? 1 : 0);
