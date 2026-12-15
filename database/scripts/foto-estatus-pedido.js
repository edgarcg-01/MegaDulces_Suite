/* eslint-disable no-console */
/**
 * `[GP.12.0a]` FOTO ANTES/DESPUÉS de un pedido `U-D-40`: qué columnas cambia Kepler al pasarlo de estatus, separado por
 * lo que le pasó a cada producto (igual, bajó, quedó corto, salió, entró, cambió de unidad). SÓLO LEE.
 *
 * Para qué: la Suite no escribe en Kepler un renglón surtido EN PARTE, ni un CHECADO/EMBARCADO con cambios, porque nadie
 * ha visto qué deja Kepler en `kdm2.c56`/`c9`/`c13` en esos casos (FASE_GP_PLAN §2.2). El script de la foto del
 * 2026-11-19 no se guardó; éste es esa receta, versionada.
 *
 * Qué hace: fotografía los pedidos abiertos de los últimos días en la réplica (`kepler_ods`), espera, vuelve a
 * fotografiar LOS MISMOS y compara. Los renglones se emparejan por producto, porque Kepler los renumera.
 *
 * Lo que NO afirma: un producto repetido en el pedido no se puede emparejar y se cuenta aparte; y si el pedido brincó
 * varias etapas entre dos fotos, la transición sale tal cual (p. ej. AUTORIZADO→EMBARCADO), no repartida por etapa.
 *
 * Privacidad: no guarda nada en disco e imprime conteos, columnas y valores numéricos. Un texto sale como «(texto)».
 *
 * Uso:
 *   node database/scripts/foto-estatus-pedido.js --self
 *   DEV_RO_URL=<cuenta de sólo lectura> node database/scripts/foto-estatus-pedido.js [--cada=5] [--horas=3] [--dias=7]
 */
const TRANSITO = { SURTIDO: 'c52', CHECADO: 'c53', EMBARCADO: 'c54' };
const TEXTO_VISIBLE = new Set(['c11', 'c28', 'c43', 'c55']);

const txt = (v) => (v == null ? '' : String(v).trim());
const num = (v) => { const t = txt(v); return t !== '' && Number.isFinite(Number(t)) ? Number(t) : null; };
const igual = (a, b) => { const x = num(a), y = num(b); return x !== null && y !== null ? x === y : txt(a) === txt(b); };
const cerca = (a, b, t = 0.011) => a !== null && b !== null && Math.abs(a - b) <= t;
const cambios = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => /^c\d+$/.test(k) && !igual(a[k], b[k]));

/** Qué le pasó a un producto entre las dos fotos. `col` = la cantidad que captura la etapa (c52/c53/c54). */
function clase(a, b, col) {
  if (!a) return 'entro';
  if (!b) return 'salio';
  if (txt(a.c55).toUpperCase() !== txt(b.c55).toUpperCase()) return 'cambio_unidad';
  const [va, vb, ba, bb] = [num(a.c56), num(b.c56), num(a.c9), num(b.c9)];
  if ((va !== null && vb !== null && vb < va) || (ba !== null && bb !== null && bb < ba)) return 'bajo';
  if ((va !== null && vb !== null && vb > va) || (ba !== null && bb !== null && bb > ba)) return 'subio';
  const q = col ? num(b[col]) : null;
  if (q !== null && vb !== null && q < vb) return 'corto';
  return 'igual';
}

function porProducto(renglones) {
  const m = new Map();
  for (const r of renglones) { const k = txt(r.c8); m.set(k, [...(m.get(k) || []), r]); }
  return m;
}

/** Suma a `acc` lo que cambió de un pedido. No hace nada si el estatus no cambió. */
function comparar(antes, despues, acc) {
  const de = txt(antes.cab.c11).toUpperCase(), a = txt(despues.cab.c11).toUpperCase();
  if (de === a) return acc;
  const col = TRANSITO[a];
  const A = porProducto(antes.ren), B = porProducto(despues.ren);
  const grupo = (cl, ca, cb) => {
    const k = `${de}→${a} · ${cl}`;
    const g = (acc[k] = acc[k] || { n: 0, columnas: {}, reglas: {} });
    g.n++;
    if (!ca || !cb) return;
    for (const c of cambios(ca, cb)) {
      const x = (g.columnas[c] = g.columnas[c] || { n: 0, ejemplos: [] });
      x.n++;
      const ver = (v) => (txt(v) === '' ? '(vacío)' : num(v) !== null || TEXTO_VISIBLE.has(c) ? txt(v) : '(texto)');
      const ej = `${ver(ca[c])}→${ver(cb[c])}`;
      if (x.ejemplos.length < 3 && !x.ejemplos.includes(ej)) x.ejemplos.push(ej);
    }
  };
  grupo('cabecera', antes.cab, despues.cab);
  for (const sku of new Set([...A.keys(), ...B.keys()])) {
    const ra = A.get(sku) || [], rb = B.get(sku) || [];
    if (ra.length > 1 || rb.length > 1) { grupo('repetido (no se empareja)'); continue; }
    const cl = clase(ra[0], rb[0], col);
    grupo(cl, ra[0], rb[0]);
    if (!rb[0]) continue;
    // Las cuentas que la Suite tendría que repetir. Se anota cumple / no cumple / sin dato, nunca se supone.
    const r = rb[0], g = acc[`${de}→${a} · ${cl}`];
    const regla = (nombre, partes, ok) => {
      const x = (g.reglas[nombre] = g.reglas[nombre] || { si: 0, no: 0, sin_dato: 0 });
      x[partes.some((p) => p === null) ? 'sin_dato' : ok() ? 'si' : 'no']++;
    };
    const [c9, c12, c13, c56, c58] = ['c9', 'c12', 'c13', 'c56', 'c58'].map((c) => num(r[c]));
    regla('c9 = c56 × c58', [c9, c56, c58], () => cerca(c9, c56 * c58));
    regla('c13 = c9 × c12', [c13, c9, c12], () => cerca(c13, c9 * c12));
    if (col) { const q = num(r[col]); regla(`${col} = c56`, [q, c56], () => cerca(q, c56)); }
  }
  return acc;
}

function imprimir(acc) {
  const llaves = Object.keys(acc).sort();
  if (!llaves.length) { console.log('Ningún pedido cambió de estatus: NO MEDIDO (no es «sin diferencias»).'); return; }
  for (const k of llaves) {
    const g = acc[k];
    console.log(`\n${k}: ${g.n}`);
    for (const [c, x] of Object.entries(g.columnas).sort((p, q) => q[1].n - p[1].n)) console.log(`   ${c.padEnd(5)} cambia en ${x.n} de ${g.n}   ${x.ejemplos.join(' · ')}`);
    for (const [r, x] of Object.entries(g.reglas)) console.log(`   ¿${r}?  sí ${x.si} · no ${x.no} · sin dato ${x.sin_dato}`);
  }
}

function self() {
  const assert = require('node:assert');
  const R = (p) => ({ c7: '1', c8: 'A', c9: '24', c12: '10', c13: '240', c52: null, c55: 'CJA', c56: '2', c58: '12', ...p });
  const P = (c11, ren, cab = {}) => ({ cab: { c11, c16: '240', c32: 'nombre privado', ...cab }, ren });
  const correr = (a, b) => comparar(a, b, {});
  // 1 · control: la foto contra sí misma no reporta nada
  assert.deepStrictEqual(correr(P('AUTORIZADO', [R()]), P('AUTORIZADO', [R()])), {});
  // 2 · surtido completo
  let x = correr(P('AUTORIZADO', [R()]), P('SURTIDO', [R({ c52: '2' })]));
  assert.strictEqual(x['AUTORIZADO→SURTIDO · igual'].n, 1);
  assert.deepStrictEqual(Object.keys(x['AUTORIZADO→SURTIDO · igual'].columnas), ['c52']);
  // 3 · surtido en parte, las dos formas posibles: Kepler baja el renglón, o sólo captura menos
  x = correr(P('AUTORIZADO', [R()]), P('SURTIDO', [R({ c52: '1', c56: '1', c9: '12', c13: '120' })]));
  assert.deepStrictEqual(x['AUTORIZADO→SURTIDO · bajo'].reglas['c13 = c9 × c12'], { si: 1, no: 0, sin_dato: 0 });
  x = correr(P('AUTORIZADO', [R()]), P('SURTIDO', [R({ c52: '1' })]));
  assert.strictEqual(x['AUTORIZADO→SURTIDO · corto'].n, 1);
  assert.strictEqual(x['AUTORIZADO→SURTIDO · corto'].reglas['c52 = c56'].no, 1);
  // 4 · la cuenta que NO cierra se ve como «no»; el dato ausente, como «sin dato»
  x = correr(P('AUTORIZADO', [R()]), P('SURTIDO', [R({ c52: '1', c56: '1', c9: '12', c13: '240' })]));
  assert.strictEqual(x['AUTORIZADO→SURTIDO · bajo'].reglas['c13 = c9 × c12'].no, 1);
  x = correr(P('SURTIDO', [R()]), P('CHECADO', [R({ c53: '2', c58: null })]));
  assert.strictEqual(x['SURTIDO→CHECADO · igual'].reglas['c9 = c56 × c58'].sin_dato, 1);
  // 5 · sale uno, entra otro y se renumera
  x = correr(P('SURTIDO', [R(), R({ c7: '2', c8: 'B' })]), P('CHECADO', [R({ c8: 'B', c53: '2' }), R({ c7: '2', c8: 'C' })]));
  assert.strictEqual(x['SURTIDO→CHECADO · salio'].n, 1);
  assert.strictEqual(x['SURTIDO→CHECADO · entro'].n, 1);
  assert.deepStrictEqual(x['SURTIDO→CHECADO · igual'].columnas.c7.ejemplos, ['2→1']);
  // 6 · cambio de unidad, y producto repetido que no se empareja
  x = correr(P('SURTIDO', [R()]), P('CHECADO', [R({ c55: 'PZA', c56: '24', c58: '1' })]));
  assert.strictEqual(x['SURTIDO→CHECADO · cambio_unidad'].n, 1);
  x = correr(P('SURTIDO', [R(), R({ c7: '2' })]), P('CHECADO', [R()]));
  assert.strictEqual(x['SURTIDO→CHECADO · repetido (no se empareja)'].n, 1);
  // 7 · '2.000' y '2' son lo mismo; un texto privado nunca sale con su valor
  x = correr(P('SURTIDO', [R({ c56: '2.000' })]), P('CHECADO', [R()], { c32: 'otro nombre' }));
  assert.ok(!x['SURTIDO→CHECADO · igual'].columnas.c56);
  assert.ok(!JSON.stringify(x).includes('nombre'));
  console.log('self: 7 controles en verde');
}

async function foto(c, dias, ids) {
  const donde = ids ? `(h.sucursal || '|' || btrim(h.c1::text) || '|' || btrim(h.c5::text) || '|' || btrim(h.c6::text)) = ANY($2)`
    : `upper(btrim(h.c11::text)) IN ('CREADO','AUTORIZADO','SURTIDO','CHECADO') AND btrim(h.c43::text) = 'N'`;
  const { rows } = await c.query(
    `SELECT h.sucursal || '|' || btrim(h.c1::text) || '|' || btrim(h.c5::text) || '|' || btrim(h.c6::text) AS id, to_jsonb(h) AS cab,
            coalesce((SELECT jsonb_agg(to_jsonb(l)) FROM kepler_ods.kdm2 l
              WHERE l.sucursal = h.sucursal AND l.c1 = h.c1 AND l.c2 = h.c2 AND l.c3 = h.c3 AND l.c4 = h.c4 AND l.c5 = h.c5 AND l.c6 = h.c6), '[]'::jsonb) AS ren
       FROM kepler_ods.kdm1 h
      WHERE h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 40 AND h.c9 >= current_date - $1::int AND ${donde}`,
    ids ? [dias, ids] : [dias]);
  return new Map(rows.map((r) => [r.id, { cab: r.cab, ren: r.ren }]));
}

async function main() {
  const arg = (n, d) => { const m = process.argv.find((a) => a.startsWith(`--${n}=`)); const v = m ? Number(m.split('=')[1]) : d; if (!(v > 0)) throw new Error(`--${n} tiene que ser mayor que 0`); return v; };
  if (process.argv.includes('--self')) return self();
  const url = process.env.DEV_RO_URL;
  if (!url) { console.error('Falta DEV_RO_URL (la cuenta de sólo lectura de producción).'); process.exitCode = 2; return; }
  const [cada, horas, dias] = [arg('cada', 5), arg('horas', 3), arg('dias', 7)];
  const { Client } = require('pg');
  const c = new Client({ connectionString: url, options: '-c default_transaction_read_only=on -c statement_timeout=60000' });
  await c.connect();
  const acc = {};
  try {
    const { rows: [q] } = await c.query(`SELECT current_setting('default_transaction_read_only') ro, inet_server_addr()::text host, (SELECT system_identifier::text FROM pg_control_system()) sid`)
      .catch(() => c.query(`SELECT current_setting('default_transaction_read_only') ro, inet_server_addr()::text host, 'sin permiso para leerlo' sid`));
    if (q.ro !== 'on') throw new Error('La conexión no quedó en sólo lectura: no sigo.');
    console.log(`Servidor ${q.host} · system_identifier ${q.sid} · sólo lectura`);
    let previa = await foto(c, dias);
    console.log(`Primera foto: ${previa.size} pedidos abiertos. Una cada ${cada} min durante ${horas} h.`);
    const fin = Date.now() + horas * 3600e3;
    while (Date.now() < fin) {
      await new Promise((r) => setTimeout(r, cada * 60e3));
      const hoy = await foto(c, dias, [...previa.keys()]);
      let n = 0;
      for (const [id, a] of previa) { const b = hoy.get(id); if (b && txt(b.cab.c11) !== txt(a.cab.c11)) { comparar(a, b, acc); n++; } }
      console.log(`${new Date().toLocaleTimeString('es-MX')}: ${n} cambiaron de estatus`);
      previa = await foto(c, dias); // los que siguen abiertos, más los nuevos
    }
  } finally {
    await c.end().catch(() => undefined);
    imprimir(acc);
  }
}
module.exports = { clase, comparar };
if (require.main === module) main().catch((e) => { console.error(e.message.replace(/postgres(ql)?:\/\/\S+/g, '(url)')); process.exitCode = 1; });
