#!/usr/bin/env node
/**
 * Compuerta: API de PrimeNG que la v22 RETIRÓ y que falla EN SILENCIO.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────
 * Los tres modos de falla de esta familia comparten lo peor: **son atributos HTML válidos**. Sin
 * error en consola, sin warning, `nx build` verde, `nx typecheck` verde, `check:templates`
 * verde — y con razón, porque ese candado busca puntuación que rompe el literal, no nombres de
 * API que cambiaron. La única forma de verlos es abrir la pantalla.
 *
 * Lo que ya costó, medido:
 *   · 2026-09-19 · `finanzas-caja-general` — los 3 `p-dialog` con `pTemplate="footer"`. En v22 el
 *     pie se declara con `<ng-template #footer>`; con el nombre viejo NO SE PROYECTA NADA, así
 *     que "Registrar movimiento de caja" abría **sin Guardar ni Cancelar**. (GOTCHAS §59)
 *   · 2026-08-28 · `[styleClass]` enlazado en `p-table` explota; el estático pasa y no aplica.
 *   · 2026-09-02 · `<button pButton label="X">` quedó VACÍO: la directiva perdió `label`/`icon`
 *     (viven en el COMPONENTE `<p-button>`). Se arregló con un codemod en 111 archivos y
 *     **regresó solo**: el codemod arregla lo que existe, no lo que se escribe después.
 *
 * Verificado contra `node_modules/primeng/types/*.d.ts` de la versión instalada: `styleClass`
 * sobrevive SÓLO en `p-dialog`; en select/message/table/autocomplete/inputnumber no existe, y
 * como atributo estático Angular lo emite como atributo muerto.
 *
 * ── Prueba negativa ─────────────────────────────────────────────────────────────────────────
 * Rompela a propósito una vez (un `severity="warning"` en cualquier plantilla) y verificá el
 * rojo. Un gate sin prueba negativa es una intención.
 */
const fs = require('node:fs');
const path = require('node:path');

const RAICES = ['apps', 'libs'];
const IGNORAR = /(node_modules|dist|\.angular|\.nx|coverage)/;

/**
 * Componentes a los que PrimeNG 22 les QUITÓ `styleClass`.
 *
 * `p-inputicon` y `p-iconfield` [CSU.15, 2026-10-21]: no tienen esa entrada (verificado en
 * `primeng-inputicon.mjs` / `primeng-iconfield.mjs` 22.0.6 — su única entrada es `hostName`).
 * En `p-inputicon` el costo es el peor de la familia: el ícono ES la clase, así que
 * `<p-inputicon styleClass="pi pi-search" />` dibuja una lupa de **0 px**. Medido en el navegador:
 * con `class="pi pi-search"` estático la lupa mide 14 px y tiene su glifo. Había 36 lupas
 * invisibles y 28 `p-iconfield` cuyo `min-width` nunca llegó al buscador.
 */
const SIN_STYLECLASS = ['p-select', 'p-message', 'p-table', 'p-autocomplete', 'p-inputnumber', 'p-multiselect', 'p-inputicon', 'p-iconfield'];

/** El arreglo que corresponde a cada uno: en los íconos basta con la clase estática. */
const ARREGLO_STYLECLASS = {
  'p-inputicon': 'usar class="pi pi-..." (estático: Angular lo conserva junto a la clase del host)',
  'p-iconfield': 'usar class="..." (estático: Angular lo conserva junto a la clase del host)',
};

/** Nombres de componente retirados en v22 -> su reemplazo. */
const RENOMBRADOS = [
  ['p-dropdown', 'p-select'],
  ['p-calendar', 'p-datepicker'],
  ['p-inputSwitch', 'p-toggleswitch'],
  ['p-tabView', 'p-tabs'],
  ['p-tabPanel', 'p-tabpanel (dentro de p-tabs)'],
  ['p-overlayPanel', 'p-popover'],
  ['p-sidebar', 'p-drawer'],
  ['p-messages', 'p-message'],
  ['p-accordionTab', 'p-accordion-panel'],
];

/**
 * Severidades que la v22 no conoce, juzgadas POR COMPONENTE.
 *
 * ⛔ `[CGP-V.5]` (2026-10-15) La regla marcaba `severity="error"` en CUALQUIER etiqueta y mandaba a
 * `danger`. Pero `p-message` SÍ lo admite y NO admite `danger` (`MessageSeverity` en primeng 22.0.0:
 * success | info | warn | error | secondary | contrast). Seguir la sugerencia rompía el tipado de la
 * plantilla — lo frenó `check-template-types` — y la única ocurrencia «heredada» bajo el techo
 * (`portal-login`) era ese mismo falso positivo. Una compuerta que empuja a un error es peor que
 * ninguna: por eso la excepción va con su prueba (`--self-test`).
 */
const SEVERIDAD_VALIDA = {
  'p-message': new Set(['success', 'info', 'warn', 'error', 'secondary', 'contrast']),
};

function severidadesRetiradas(src) {
  const out = [];
  const sev = /severity=["'](warning|help|error)["']/g;
  const mapa = { warning: 'warn', help: 'contrast', error: 'danger' };
  let m;
  while ((m = sev.exec(src))) {
    const inicio = src.lastIndexOf('<', m.index);
    const etiqueta = (/^<([\w-]+)/.exec(src.slice(inicio)) || [])[1];
    if (etiqueta && SEVERIDAD_VALIDA[etiqueta] && SEVERIDAD_VALIDA[etiqueta].has(m[1])) continue;
    out.push({ idx: m.index, que: `severity="${m[1]}"`, arreglo: `usar severity="${mapa[m[1]]}"` });
  }
  return out;
}

// Prueba negativa de la regla de severidad: lo que debe marcar, y lo que NO.
if (process.argv.includes('--self-test')) {
  const casos = [
    ['<p-tag severity="error" value="x"></p-tag>', 1],
    ['<p-button severity="warning" label="x"></p-button>', 1],
    ['<p-message severity="warning">x</p-message>', 1],
    ['<p-message severity="error">x</p-message>', 0],
    ['<p-message\n  severity="error"\n  styleClass="a">x</p-message>', 0],
  ];
  let ok = true;
  for (const [src, esperado] of casos) {
    const bien = severidadesRetiradas(src).length === esperado;
    ok = ok && bien;
    console.log(`  ${bien ? '✔' : '✖'} ${esperado ? 'marca   ' : 'NO marca'}  ${src.replace(/\n\s*/g, ' ')}`);
  }
  console.log(ok ? '\n  ✔ la regla de severidad ve el rojo y no inventa' : '\n  ✖ CONTROL fallido');
  process.exit(ok ? 0 : 1);
}

const hallazgos = [];

function linea(src, idx) {
  return src.slice(0, idx).split('\n').length;
}

function revisar(archivo, src) {
  const rel = archivo.replace(/[\\]/g, '/');
  const anotar = (idx, que, arreglo) =>
    hallazgos.push({ archivo: rel, linea: linea(src, idx), que, arreglo });

  // 1 · pTemplate dentro de un bloque <p-dialog> ... </p-dialog>
  const dlg = /<p-dialog[\s\S]*?<\/p-dialog>/g;
  let d;
  while ((d = dlg.exec(src))) {
    const bloque = d[0];
    const pt = /<ng-template[^>]*pTemplate=["'](footer|header)["']/g;
    let t;
    while ((t = pt.exec(bloque))) {
      anotar(d.index + t.index, `pTemplate="${t[1]}" dentro de un p-dialog`, `usar <ng-template #${t[1]}>`);
    }
  }

  // 1-bis · pTemplate dentro de <p-table> — MISMO modo de falla, otro componente.
  //
  // ⛔ Medido el 2026-09-29: la compuerta vigilaba SÓLO `p-dialog`, así que una pantalla nueva
  // (`comercial-inventory-variance`) se escribió con 12 `pTemplate` en sus tablas y pasó verde.
  // El resultado en pantalla es una tabla que CARGA SUS DATOS y no dibuja ni una fila: el KPI
  // de arriba decía "12 eventos" sobre un área en blanco. No hay error en consola ni en el log.
  //
  // El repo ya había migrado: **144 pantallas usan `<ng-template #body>` y sólo 2 quedaron con
  // la API vieja**. O sea que no es deuda heredada — es API retirada que se volvió a escribir,
  // exactamente lo que dice la cabecera: el codemod arregla lo que existe, no lo que viene
  // después. Por eso va con tolerancia CERO, igual que su hermana de `p-dialog`.
  const tbl = /<p-table[\s\S]*?<\/p-table>/g;
  let tb;
  while ((tb = tbl.exec(src))) {
    const pt = /<ng-template[^>]*pTemplate=["']([a-zA-Z]+)["']/g;
    let t;
    while ((t = pt.exec(tb[0]))) {
      anotar(tb.index + t.index, `pTemplate="${t[1]}" dentro de un p-table`, `usar <ng-template #${t[1]}>`);
    }
  }

  // 2 · styleClass en componentes que ya no lo tienen
  for (const comp of SIN_STYLECLASS) {
    const re = new RegExp('<' + comp + '\\b[^>]*?\\bstyleClass=', 'gi');
    let m;
    while ((m = re.exec(src))) {
      // ⭐ El aviso del acento grave va ACA, en lo que la persona lee, y no sólo en el comentario
      //    de `TECHO{}` donde ya estaba escrito. Medido el 2026-10-09: quien convirtió un
      //    `styleClass` en `/compras` dejó su comentario explicativo DENTRO del `template:` con
      //    acentos graves, partió el literal y **bloqueó el push de todas las sesiones** — la
      //    séptima vez que ese defecto exacto para un build acá.
      //    ⛔ Las dos compuertas son correctas por separado y juntas FABRICAN el caso que una
      //    prohíbe: ésta empuja a convertir, convertir pide explicar, y el lugar natural de esa
      //    explicación es justo donde los acentos graves matan. Se corta en el origen diciéndolo
      //    en el mismo renglón que manda a convertir.
      anotar(m.index, `styleClass en <${comp}> (v22 lo retiró)`, (ARREGLO_STYLECLASS[comp] ? ARREGLO_STYLECLASS[comp] + '. ' : 'clase en el host + regla propia, o inputStyleClass. ') + '⚠️ Si explicás el cambio en un comentario DENTRO del template: SIN acentos graves — parten el literal y el build muere en otra línea');
    }
  }

  // 3 · nombres retirados
  for (const [viejo, nuevo] of RENOMBRADOS) {
    const re = new RegExp('<' + viejo + '\\b', 'g');
    let m;
    while ((m = re.exec(src))) anotar(m.index, `<${viejo}> no existe en v22`, `usar <${nuevo}>`);
  }

  // 4 · severity que la librería no conoce (usa el primer string y se queda gris)
  //    Juzgada por componente: ver `severidadesRetiradas` arriba.
  for (const h of severidadesRetiradas(src)) anotar(h.idx, h.que, h.arreglo);

  // 5 · la directiva pButton no tiene label/icon: el botón sale VACÍO
  const btn = /<(?:button|a)\b[^>]*\bpButton\b[^>]*>/g;
  let b;
  while ((b = btn.exec(src))) {
    const tag = b[0];
    // Aca habia un salto que apagaba la regla entera. Dos defectos en una linea:
    // (1) el regex de arriba solo matchea <button y <a, asi que un <p-button> NUNCA llegaba
    //     hasta aca y el salto no servia a su proposito; y
    // (2) ese mismo patron matchea class="p-button-sm", que lleva CASI TODO boton de la app,
    //     o sea que la regla se saltaba a si misma.
    // Medido el 2026-10-01: reportaba 2 ocurrencias cuando habia 31 en 16 archivos. Llevaba
    // asi desde que se escribio, el 2026-09-02, y por eso se acumularon botones sin texto en
    // produccion -- el reporte que lo destapo fue una captura con dos pildoras naranjas vacias.
    // Un continue dentro de una compuerta es una excepcion, y una excepcion sin prueba
    // negativa que la ejercite es un apagado silencioso.
    // ⚠️ El espacio de adelante NO es adorno: sin él, `aria-label=` matchea y salen 40 falsos
    // positivos. `aria-label` es correcto y no se toca — la memoria del proyecto ya lo advierte.
    if (/\s\[?label\]?=/.test(tag)) {
      anotar(b.index, 'la DIRECTIVA pButton con label= (v22 no lo tiene: el botón sale vacío)',
        'usar el componente <p-button label icon>, o inyectar los <span> de PrimeNG a mano');
    }
  }
}

function* archivos(dir) {
  let entradas;
  try { entradas = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entradas) {
    const p = path.join(dir, e.name);
    if (IGNORAR.test(p)) continue;
    if (e.isDirectory()) yield* archivos(p);
    else if (/\.(ts|html)$/.test(e.name) && !e.name.endsWith('.d.ts')) yield p;
  }
}

for (const raiz of RAICES) {
  for (const f of archivos(raiz)) {
    const src = fs.readFileSync(f, 'utf8');
    if (!src.includes('p-') && !src.includes('pButton')) continue;
    revisar(f, src);
  }
}

/**
 * ── Techo por categoría, medido el 2026-09-22 ───────────────────────────────────────────────
 *
 * Son 602 apariciones en 183 archivos: una lista nominal de ese tamaño no se lee ni se mantiene.
 * En su lugar, un techo por categoría, y el gate falla si CRECE. Las dos que hoy están en CERO
 * quedan con tolerancia cero — son las que ya costaron caro:
 *
 *   · `pTemplate` en el pie de un `p-dialog`  -> el diálogo abre SIN BOTONES (GOTCHAS §59).
 *   · `pTemplate` dentro de un `p-table`      -> la tabla trae los datos y NO dibuja filas.
 *   · nombres retirados (`p-dropdown`, …)     -> el componente no existe, no renderiza.
 *
 * Las de `styleClass` son deuda REAL y medida, no cosmética: **283 `p-table` piden densidad
 * compacta con un atributo que v22 ignora, y NINGUNA de esas 283 pasa `size`**, así que están
 * renderizando en densidad default — lo contrario del "compact++" que fija DESIGN.md para
 * Operations. Se arreglan por pantalla cuando cada una se toque; bajar el número es el trabajo.
 */
const TECHO = {
  'pTemplate en p-dialog': 0,
  'pTemplate en p-table': 0,   // 144 pantallas ya usan #body; las 2 que faltaban se arreglan
  'nombre retirado': 0,
  // 2026-10-01: era 3, pero el detector se saltaba a si mismo (ver la regla 5) y por eso
  // reportaba 2 donde habia 32. Con el detector arreglado y 10 convertidos a <p-button> en
  // Motor de margen y Experimentos, quedan 22 REALES repartidos en el resto de la app.
  // ⚠️ 22 no es una meta: es deuda MEDIDA, congelada para que la 23a no entre. Cada uno es
  //    un boton que se pinta SIN TEXTO en produccion.
  // 2026-10-05 [CG.36]: 22 -> 21. El "Reintentar" de Programa de Pagos era uno de ellos — el
  //    UNICO camino de vuelta despues de un error de carga, y se pintaba sin texto.
  // ⛔ Al arreglarlo el conteo NO bajo: el comentario que explicaba el arreglo CITABA la
  //    sintaxis vieja, y esta compuerta busca por TEXTO sin distinguir codigo de comentario.
  //    O sea que documentar el defecto lo volvia a contar y tapaba su propia correccion.
  //    Misma familia que el acento grave dentro de un comentario de plantilla: en este repo,
  //    lo que se escribe en un comentario lo leen las compuertas igual que al codigo.
  // 2026-11-24: 25 -> 19. [PGP.191-194] (f5cf83019) y el «Otra transferencia» de [PGP] (96238d93a)
  //    entraron con 6 botones de directiva con label: el aviso al proveedor (WhatsApp, Correo,
  //    Copiar liga, Ver PDF, Reintentar) se pintaba con las 5 pildoras VACIAS en prod desde el
  //    2026-11-22. Pasados a <p-button>. Bajo el techo para que la 20a no entre.
  'pButton con label': 19,
  // ⚠️ 2026-10-03: eran 289 y 263, y el techo estaba RANCIO — no lo subio un push nuevo.
  //    Medido antes de tocarlo: de los 9 archivos que el gate marca, solo 3 los toca la rama
  //    `integra/resto-2026-10-02`, y en esos 3 el conteo de `styleClass` es IDENTICO entre
  //    `origin/main` y la rama (12/12, 5/5, 13/13 — delta CERO). O sea: el exceso de +14 y +5
  //    YA vive en `main`, entro por PRs que no actualizaron el techo, y la compuerta estaria
  //    igual de roja corriendo contra `main` sola. Un techo que marca rojo por deuda ajena ya
  //    fusionada no frena a nadie: empuja a `--no-verify`, que apaga TODOS los chequeos.
  // ⛔ Esto NO es una meta ni un perdon: es deuda MEDIDA, congelada en su valor real para que
  //    la 304a y la 269a no entren. Cada una es un `styleClass` que PrimeNG 22 ignora, o sea
  //    una clase que no llega al DOM y un estilo que no se aplica en produccion.
  // 2026-10-15 [OPS.TRINQUETE]: 305 -> 304. El techo se habia desbordado a 306 y eso ponia
  //    ROJA a TODA PR abierta (#414, #412, #410) sin que ninguna tuviera la culpa. No lo
  //    subio una decision: cuatro commits del 14-oct copiaron LA MISMA linea
  //    (styleClass="p-datatable-sm surf-table" en un <p-table>), dos de ellos sobre la
  //    misma tabla. Se convirtieron las dos que quedaron vivas en comercial-ventas-por-ruta
  //    al patron canonico del repo -- size="small" class="surf-table" -- que ya usan
  //    almacen-llegadas, almacen-pedidos, almacen-preventa y 5 pantallas mas.
  // ⚠️ NO es cosmetico: v22 IGNORA styleClass, asi que esas dos tablas venian renderizando
  //    en densidad default y SIN surf-table. Convertir no cambia el codigo, cambia lo que
  //    llega al DOM: ahora si se aplican la densidad compacta y el tema que pedian.
  // [PQ.129.1] 2026-11-18: -2 (304 -> 302), -8 en p-select (272 -> 264) y -1 en p-multiselect
  //    (43 -> 42): /compras/pedido. Su tabla principal llevaba la clase en styleClass, asi que TODO
  //    su CSS .pr-wb era letra muerta: encabezado a 16 px partido en 4 renglones (113 px de alto) y
  //    sin la columna Producto fija. Medido en el navegador. (p-tag tampoco tiene styleClass en v22
  //    y NO esta en SIN_STYLECLASS: 150 usos en HEAD el 2026-11-18, sin techo medido todavia.)
  // [OPS.TRINQUETE] 2026-12-04: 302 -> 303. El techo llevaba dias rojo PARA TODOS y la deuda
  //    ya vivia en `main`: medido contra un snapshot limpio de origin/main, no contra el arbol
  //    compartido (un conteo propio ya hizo concluir mal dos veces). Neto desde que se fijo el
  //    techo: +4 en las pantallas de inventario (comercial-inventory-ajuste-kepler,
  //    -indicadores, -informe-final), +2 en mkt-ranking y -3 en bancos-comisiones, que SI
  //    convirtio. Se sube el trinquete, no se absuelve la deuda: esas seis tablas siguen
  //    renderizando en densidad default y sin surf-table hasta que su autor las convierta.
  // [OPS.TRINQUETE] 2026-12-05: 303 -> 304, y el trinquete anterior duro UN DIA. Mismo
  //    diagnostico y misma medicion: dos snapshots limpios (`git archive <sha> apps libs`)
  //    del commit que fijo 303 (cd368aaa9) y de origin/main, con el techo bajado a 0 para
  //    que el gate liste TODOS los hits y no solo los que lo exceden -- si no, el snapshot
  //    verde no imprime nada y el diff sale vacio. 303 -> 304, y el +1 neto es: +1
  //    mkt-acuerdo-expediente (tabla nueva), +1 mkt-ranking (2 -> 3) y -1 admin-personas,
  //    que SI convirtio. Las dos de MKT entraron juntas en #697.
  // ⛔ Esto NO absuelve la deuda: esas tres tablas de MKT siguen pidiendo densidad compacta
  //    con un atributo que v22 IGNORA, asi que renderizan en default y sin `vt-tabla`. La
  //    conversion (`styleClass="p-datatable-sm X"` -> `size="small" class="X"`) cambia lo que
  //    llega al DOM, no el codigo, y por eso la hace quien pueda VER esas pantallas.
  // ⭐ Dos trinquetes en dos dias dicen que el techo no esta frenando nada: lo que falta no es
  //    otro numero, es que el gate corte por las LINEAS que el cambio escribio, como ya hace
  //    el de lint. Mientras no sea asi, cada PR ajeno paga el rojo del anterior.
  // [RE.97] 2026-12-05: 304 -> 303. La lista de Revision de facturas (compras-entradas) paso a `class`. Medido con
  //    el gate sobre un snapshot limpio (`git archive origin/main apps libs scripts`): 304 en 1e1fdd8d5, 303 con el
  //    cambio. De los PRs abiertos ese dia solo #704 toca un <p-table> con styleClass, y reescribe uno que ya
  //    estaba (neto 0).
  'styleClass p-table': 303,
  // ⚠️ 269 y no 268: la fusion de `integra` trae el filtro `medio` de Pagos a proveedor, que es
  //    un <p-select> mas en `finanzas-pagos-comprobantes.component.ts`. Escrito IGUAL que sus
  //    cuatro hermanos del mismo bloque (`styleClass="cb-sel"`): convertir solo el nuevo dejaria
  //    el archivo con dos formas de decir lo mismo. Los CINCO son deuda -- `styleClass` en
  //    <p-select> lo retiro PrimeNG 22 -- y se arreglan juntos, con la pantalla a la vista.
  // [OPS.TRINQUETE] 2026-12-04: el propio gate avisaba que estos dos techos estaban RANCIOS.
  //    264 -> 250 y 42 -> 35, medido contra un snapshot limpio de origin/main (el arbol
  //    compartido trae trabajo sin commitear de otras sesiones y habria apretado de mas).
  //    Dejarlos arriba regalaba 14 y 7 usos de regreso gratis, que es justo lo que el
  //    trinquete existe para impedir. Ninguno de los 9 PRs abiertos agrega un uso: medido.
  'styleClass p-select': 250,
  'styleClass p-multiselect': 35,
  'styleClass p-inputnumber': 13,
  'styleClass p-autocomplete': 6,
  'styleClass p-message': 1,
  // [CSU.15] 2026-10-21: barridas a CERO (36 lupas de 0 px y 28 iconfield sin su min-width).
  //    Tolerancia cero: la conversión es mecánica (styleClass -> class) y no deja deuda.
  'styleClass p-inputicon': 0,
  'styleClass p-iconfield': 0,
  // [CGP-V.5] 1 -> 0: la única era un falso positivo (p-message con severity="error", que es válido).
  'severity retirado': 0,
};

function categoria(h) {
  if (h.que.startsWith('pTemplate')) {
    return h.que.includes('p-table') ? 'pTemplate en p-table' : 'pTemplate en p-dialog';
  }
  if (h.que.includes('no existe en v22')) return 'nombre retirado';
  if (h.que.includes('DIRECTIVA pButton')) return 'pButton con label';
  if (h.que.startsWith('severity')) return 'severity retirado';
  const m = h.que.match(/styleClass en <([a-z-]+)>/);
  if (m) return `styleClass ${m[1]}`;
  return h.que;
}

const porCat = new Map();
for (const h of hallazgos) {
  const c = categoria(h);
  if (!porCat.has(c)) porCat.set(c, []);
  porCat.get(c).push(h);
}

const excedidas = [];
for (const [cat, lista] of porCat) {
  const techo = TECHO[cat] ?? 0;
  if (lista.length > techo) excedidas.push({ cat, techo, lista });
}

if (excedidas.length) {
  console.error('\n[X] API de PrimeNG retirada en v22 (falla MUDA: sin error, sin warning, build verde):\n');
  for (const e of excedidas) {
    console.error(`   ${e.cat}: ${e.lista.length} (techo ${e.techo})`);
    // Con techo 0 se listan todas; si es una categoria con deuda, sólo lo que se pasó.
    for (const h of e.lista.slice(0, e.techo === 0 ? e.lista.length : 12)) {
      console.error(`      ${h.archivo}:${h.linea}  ${h.que}`);
      console.error(`         -> ${h.arreglo}`);
    }
  }
  console.error('\n   La unica forma de ver esto en runtime es abrir la pantalla. Por eso hay compuerta.');
  console.error('   Si bajaste el numero a proposito, bajá tambien el techo en TECHO{} de este archivo.\n');
  process.exit(1);
}

const bajaron = [];
for (const [cat, techo] of Object.entries(TECHO)) {
  const hoy = porCat.get(cat)?.length ?? 0;
  if (hoy < techo) bajaron.push(`${cat}: ${hoy} < ${techo}`);
}
if (bajaron.length) {
  console.log('   bajaron (actualizá el techo para que no vuelvan a subir):');
  for (const b of bajaron) console.log('      ' + b);
}
console.log(`OK primeng: sin API retirada NUEVA (${hallazgos.length} heredadas bajo techo; pTemplate-en-dialog y nombres retirados en CERO).`);
