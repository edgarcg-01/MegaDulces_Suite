#!/usr/bin/env node
/**
 * `[CSU.48]` — **Toda tabla de operación lleva su contrato completo**: la columna de fecha o de dinero se ordena
 * (ascendente y descendente) y la tabla con dinero suma lo que muestra en un renglón de total.
 *
 * ── Por qué existe ────────────────────────────────────────────────────────────────────────
 * El 2026-12-14 se rehízo `/finanzas/cortes-sucursales/tickets-sin-factura` (CSU.47) después de pedir «filtros,
 * buscadores, todo eso que le hace falta». Salió a prod con cinco tablas y sólo dos columnas ordenables, sin un
 * renglón de total y sin rango de fechas. Lo vio Edgar, no una compuerta: `check:pantalla` (13 reglas),
 * `tipo-pantalla`, `templates`, `texto`, `estilos`, `cifra` y `ngc` dieron verde. Ninguna mira si una tabla se
 * puede ordenar o si suma. Lo que no tiene candado se olvida; por eso esto existe (ley 16).
 *
 * ── Qué mira ─────────────────────────────────────────────────────────────────────────────
 * Cada `<p-table …>…</p-table>` de `apps/view/src/app` (plantillas en línea de los `.ts` y `.html`):
 *   ORDEN  un `<th>` cuyo rótulo es de fecha o de dinero sin `pSortableColumn`.
 *   TOTAL  una tabla con alguna columna de dinero y sin `#footer` / `pTemplate="footer"` / `#summary`.
 * El rótulo es el texto del `<th>` sin etiquetas ni `{{…}}`. Un `<th>` sin texto (casilla, icono) no cuenta.
 *
 * ⛔ Lo que NO mira, y se revisa a mano (skill `diseno` §5a): si la tabla con fechas tiene rango, si la búsqueda
 * y los filtros viven en la dirección, si dice «N de M», si se exporta. Y no sabe si el total suma lo FILTRADO:
 * sólo que existe. Una columna cuyo dinero sólo se nombra en el sub-rótulo («Se pueden convertir · importe») no
 * cuenta como de dinero: medido con la bandeja de tickets sin factura, quitarle el pie no da rojo.
 *
 * ── Deuda ─────────────────────────────────────────────────────────────────────────────────
 * Lo que ya existía al nacer vive en `check-contrato-tabla.deuda.json` (archivo → claves `REGLA|rótulo`). No
 * frena. Frena una falla NUEVA. La lista sólo baja: lo arreglado se borra de ahí (la compuerta avisa qué sobra).
 *
 * Uso:
 *   node scripts/check-contrato-tabla.js                 # revisa
 *   node scripts/check-contrato-tabla.js <filtro>        # sólo los archivos cuya ruta contiene <filtro>
 *   node scripts/check-contrato-tabla.js --self-test     # prueba negativa
 *   node scripts/check-contrato-tabla.js --sellar-deuda  # ⛔ sólo al nacer: sube el piso
 *
 * Salida: 0 en regla · 1 hay una falla nueva · 2 NO MEDIDO (no se pudo leer lo que se revisa).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const ROOT = path.join(RAIZ, 'apps/view/src/app');
const DEUDA = path.join(__dirname, 'check-contrato-tabla.deuda.json');

const FECHA = /\b(fecha|d[ií]a|vence|vencimiento|emisi[oó]n|alta|creado|creada|escrit[ao])\b/i;
const DINERO = /\b(importe|total|monto|saldo|subtotal|iva|ieps|abono|cargo|precio|costo|pago|pagado|adeudo|venta|ventas)\b/i;
const PIE = /#footer\b|pTemplate\s*=\s*["']footer["']|#summary\b|pTemplate\s*=\s*["']summary["']/;

const norm = (p) => p.split(path.sep).join('/');
const limpiar = (s) => s.replace(/\{\{[\s\S]*?\}\}/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** Las tablas de un texto: cada `<p-table` hasta su `</p-table>`. */
function tablas(texto) {
  const out = [];
  const re = /<p-table\b/g;
  let m;
  while ((m = re.exec(texto))) {
    const fin = texto.indexOf('</p-table>', m.index);
    if (fin < 0) break;
    out.push(texto.slice(m.index, fin));
    re.lastIndex = fin;
  }
  return out;
}

/** Los `<th>` de una tabla, con su rótulo y si se ordena. Los del pie no cuentan. */
function encabezados(tabla) {
  const sinPie = tabla.replace(/<ng-template\s+(?:#footer|#summary|pTemplate\s*=\s*["'](?:footer|summary)["'])[\s\S]*?<\/ng-template>/g, '');
  const out = [];
  const re = /<th\b([^>]*)>([\s\S]*?)<\/th>/g;
  let m;
  while ((m = re.exec(sinPie))) {
    // El sub-rótulo explicativo (`<span class="…-de">tickets · importe</span>`) no es el nombre de la columna.
    const cuerpo = m[2].replace(/<span[^>]*class="[^"]*(?:-de|sub|hint)[^"]*"[^>]*>[\s\S]*?<\/span>/g, ' ');
    const rotulo = limpiar(cuerpo);
    if (!rotulo) continue;
    out.push({ rotulo, ordena: /\bpSortableColumn\b/.test(m[1]) });
  }
  return out;
}

/** Las fallas de un texto (plantilla o archivo entero), como claves `REGLA|rótulo`. */
function analizar(texto) {
  const fallas = [];
  for (const t of tablas(texto)) {
    const ths = encabezados(t);
    for (const th of ths) {
      if ((FECHA.test(th.rotulo) || DINERO.test(th.rotulo)) && !th.ordena) fallas.push(`ORDEN|${th.rotulo}`);
    }
    const dinero = ths.filter((th) => DINERO.test(th.rotulo));
    if (dinero.length && !PIE.test(t)) fallas.push(`TOTAL|${dinero.map((th) => th.rotulo).join(' · ')}`);
  }
  return [...new Set(fallas)];
}

function archivos(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') archivos(p, acc); }
    else if (/\.(component\.ts|html)$/.test(e.name) && !/\.spec\.ts$/.test(e.name)) acc.push(p);
  }
  return acc;
}

/** Lo nuevo contra la deuda, y lo que sobra de la deuda (ya arreglado). */
function comparar(hallado, deuda) {
  const nuevas = [];
  const sobran = [];
  for (const [f, ks] of Object.entries(hallado)) for (const k of ks) if (!(deuda[f] || []).includes(k)) nuevas.push(`${f}  ${k}`);
  for (const [f, ks] of Object.entries(deuda)) for (const k of ks) if (!(hallado[f] || []).includes(k)) sobran.push(`${f}  ${k}`);
  return { nuevas, sobran };
}

function selfTest() {
  let fallas = 0;
  const caso = (nombre, obtenido, esperado) => {
    const ok = JSON.stringify(obtenido) === JSON.stringify(esperado);
    if (!ok) fallas++;
    console.log(`  ${ok ? '✓' : '✗'} ${nombre}${ok ? '' : `\n      esperado ${JSON.stringify(esperado)}\n      obtenido ${JSON.stringify(obtenido)}`}`);
  };
  const tabla = (ths, pie = '') => `<p-table [value]="x"><ng-template #header><tr>${ths}</tr></ng-template><ng-template #body let-r><tr><td>a</td></tr></ng-template>${pie}</p-table>`;
  const PIE_OK = '<ng-template #footer><tr><td>Total</td></tr></ng-template>';
  console.log('\n=== self-test de check-contrato-tabla ===\n');
  caso('fecha sin orden → ORDEN', analizar(tabla('<th scope="col">Fecha</th>')), ['ORDEN|Fecha']);
  caso('fecha con orden → nada', analizar(tabla('<th pSortableColumn="fecha">Fecha <p-sort-icon field="fecha" /></th>')), []);
  caso('«Día del ticket» es fecha', analizar(tabla('<th>Día del ticket</th>')), ['ORDEN|Día del ticket']);
  caso('dinero sin orden y sin pie → ORDEN y TOTAL', analizar(tabla('<th class="ta-r">Total con impuestos</th>')), ['ORDEN|Total con impuestos', 'TOTAL|Total con impuestos']);
  caso('dinero con orden y sin pie → TOTAL', analizar(tabla('<th pSortableColumn="total">Importe</th>')), ['TOTAL|Importe']);
  caso('dinero con orden y con #footer → nada', analizar(tabla('<th pSortableColumn="total">Importe</th>', PIE_OK)), []);
  caso('pTemplate="summary" también es pie', analizar(tabla('<th pSortableColumn="t">Saldo</th>', '<ng-template pTemplate="summary">x</ng-template>')), []);
  caso('columna de texto sin orden → nada', analizar(tabla('<th>Proveedor</th><th>Folio</th>')), []);
  caso('th sin texto (casilla) → nada', analizar(tabla('<th><p-tableHeaderCheckbox /></th><th>{{ titulo() }}</th>')), []);
  caso('el sub-rótulo no se vuelve el nombre', analizar(tabla('<th pSortableColumn="n">Sucursal <span class="ts-th-de">importe con impuestos</span></th>')), []);
  caso('un td «Total» del pie no es encabezado', analizar(tabla('<th pSortableColumn="x">Folio</th>', '<ng-template #footer><tr><th>Total importe</th></tr></ng-template>')), []);
  caso('dos tablas se miran por separado', analizar(tabla('<th pSortableColumn="t">Importe</th>', PIE_OK) + tabla('<th pSortableColumn="t">Monto</th>')), ['TOTAL|Monto']);
  const d = comparar({ 'a.ts': ['ORDEN|Fecha', 'TOTAL|Importe'] }, { 'a.ts': ['ORDEN|Fecha', 'ORDEN|Vieja'] });
  caso('deuda: lo sellado no frena, lo nuevo sí', d.nuevas, ['a.ts  TOTAL|Importe']);
  caso('deuda: lo arreglado se avisa para borrarlo', d.sobran, ['a.ts  ORDEN|Vieja']);
  // El control con la pantalla que la hizo nacer: con su contrato completo tiene que dar cero.
  const csu = path.join(ROOT, 'modules/finanzas/pages/finanzas-tickets-sin-factura.component.ts');
  if (fs.existsSync(csu)) caso('CONTROL: tickets sin factura (CSU.48) cumple', analizar(fs.readFileSync(csu, 'utf8')), []);
  else { fallas++; console.log('  ✗ CONTROL: no encontré la pantalla de tickets sin factura'); }
  console.log(fallas ? `\n  ${fallas} falla(s)\n` : '\n  self-test OK\n');
  process.exit(fallas ? 1 : 0);
}

function main() {
  if (process.argv.includes('--self-test')) return selfTest();
  if (!fs.existsSync(ROOT)) { console.error(`[contrato-tabla] NO MEDIDO: no existe ${norm(path.relative(RAIZ, ROOT))}`); process.exit(2); }
  const filtro = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const hallado = {};
  let nTablas = 0;
  for (const f of archivos(ROOT)) {
    const rel = norm(path.relative(RAIZ, f));
    if (filtro && !rel.includes(filtro)) continue;
    const texto = fs.readFileSync(f, 'utf8');
    nTablas += tablas(texto).length;
    const fs_ = analizar(texto);
    if (fs_.length) hallado[rel] = fs_;
  }
  if (process.argv.includes('--sellar-deuda')) {
    if (filtro) { console.error('[contrato-tabla] --sellar-deuda no admite filtro: sella el árbol entero.'); process.exit(2); }
    fs.writeFileSync(DEUDA, `${JSON.stringify(hallado, null, 2)}\n`);
    console.log(`[contrato-tabla] sellado: ${Object.keys(hallado).length} archivo(s), ${Object.values(hallado).flat().length} falla(s).`);
    return;
  }
  let deuda = {};
  try { deuda = JSON.parse(fs.readFileSync(DEUDA, 'utf8')); } catch { console.error('[contrato-tabla] NO MEDIDO: no pude leer la deuda sellada.'); process.exit(2); }
  if (filtro) deuda = Object.fromEntries(Object.entries(deuda).filter(([f]) => f.includes(filtro)));
  const { nuevas, sobran } = comparar(hallado, deuda);
  const total = Object.values(hallado).flat().length;
  if (nuevas.length) {
    console.error(`[contrato-tabla] ✗ ${nuevas.length} falla(s) NUEVA(S) del contrato de tabla (skill diseno §5a):`);
    for (const n of nuevas) console.error(`    ${n}`);
    console.error('  ORDEN: agrega pSortableColumn="<campo>" y <p-sort-icon field="<campo>" /> al <th>.');
    console.error('  TOTAL: agrega <ng-template #footer> con el total de lo que se ve (todas las páginas, con el filtro).');
  } else {
    console.log(`[contrato-tabla] ✅ ${nTablas} tabla(s) · ${total} falla(s) en deuda declarada · 0 NUEVA(S).`);
  }
  if (sobran.length) console.log(`ℹ️  ${sobran.length} renglón(es) de scripts/check-contrato-tabla.deuda.json sobran (ya arreglados): bórralos, la deuda sólo baja.`);
  process.exit(nuevas.length ? 1 : 0);
}

module.exports = { analizar, tablas, encabezados, comparar };
if (require.main === module) main();
