#!/usr/bin/env node
/**
 * [DS.3] — Las cuatro reglas de CSS que `DESIGN.md` marca BINDING y nadie medía.
 *
 * ── Por qué NO es stylelint ──────────────────────────────────────────────────────────────────
 * La auditoría del 2026-10-02 propuso stylelint. Al ir a instalarlo, la medición lo descartó:
 *
 *     font-size en archivos .css        608          hex crudo en .css   69
 *     font-size dentro de `styles:`   5,023 (89%)    hex en .ts       1,304 (95%)
 *     componentes con styles: inline    337          .component.css      28
 *
 * **El CSS de este repo no vive en archivos CSS.** Vive dentro de template literals en el
 * decorador `@Component`, que no es styled-components ni lit — así que ni `postcss-lit` lo toma
 * limpio. Stylelint de fábrica vería ~1 de cada 10 defectos, y cobraría una dependencia nueva
 * (más su sintaxis custom) por esa décima parte. Con la decisión de PrimeNG abierta, crecer la
 * superficie de dependencia por un 11% de cobertura es el peor de los dos negocios.
 *
 * Lo que sí hay: `check-template-literals.js` **ya extrae esos bloques** con el compilador de
 * TypeScript + esbuild, el mismo parser del build. Esta compuerta reusa ese camino y llega al
 * 100% del CSS. Cero dependencias nuevas.
 *
 * ── Las cuatro reglas, y por qué estas cuatro ────────────────────────────────────────────────
 *   1. `font-size` con literal en vez de `var(--fs-*)`  → la escala está declarada ESTRICTA en
 *      `tokens.css` y es la regla binding **con peor cumplimiento del sistema**: 120 tamaños
 *      distintos en `apps/view`, y los 9 más usados están TODOS fuera de la escala. ⭐ No falta
 *      un peldaño: ninguno de los 9 está a más de 0.5px de un token que ya existe.
 *   2. **hex crudo** en una declaración de color → pre-vuelo 2 y 12b. Un `#dcfce7` se ve bien en
 *      claro y **roto en oscuro**, y el build no dice nada.
 *   3. **breakpoint en `px`** → §R los pide en `rem` o revientan con el zoom al 200%.
 *   4. `outline: none` **sin un `:focus-visible` hermano** → pre-vuelo 6 dice "jamás
 *      `outline:none` a secas". Sin anillo no hay teclado, y D.7 es media sección del doc.
 *
 * ── Cómo frena (ratchet, no muro) ────────────────────────────────────────────────────────────
 * Cada regla arranca con la deuda de hoy congelada. **Frena cuando CRECE**, no por existir: con
 * 2,591 literales de `font-size` vivos, una compuerta absoluta estaría roja para siempre y en la
 * primera corrida enseñaría a ignorarla — que es exactamente cómo se perdió `check-keyboard-nav`
 * el día que marcó 7 falsos de 8. La deuda baja cuando alguien la baja; el tope se actualiza en
 * el mismo commit, y bajarlo es la única forma de moverlo.
 *
 * ── ⚠️ Un efecto del ratchet que conviene saber, con ~10 sesiones en paralelo ───────────────
 * El tope es un CONTEO GLOBAL. `gate-push` lo intersecta con TUS archivos, así que a vos te dice
 * *"deuda preexistente, no la trajiste vos — no frena"*; pero **el CI lo corre global**, así que
 * una violación nueva de otra sesión deja el job rojo para todos hasta que esa sesión la arregle
 * o suba el tope en su commit. Pasó el mismo día de encenderla: un `font-size` literal apareció
 * en `persona-acceso.component.css`, de otra sesión, **antes siquiera de llegar a un commit**.
 *
 * ⭐ Eso **no es un defecto: es el ratchet funcionando** y atrapando la violación en el momento en
 * que se escribe, que es lo único que ninguna de las medidas anteriores lograba. Lo que NO hay
 * que hacer es subir el tope para apagar el rojo de otro: el tope sólo baja, o sube con el
 * commit de quien trajo la deuda y la explica.
 *
 * Uso: `node scripts/check-estilos.js` · prueba negativa: `--self-test` · detalle: `--lista`
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const DIRS = ['apps', 'libs'];

/**
 * Topes medidos por ESTA compuerta el 2026-10-03, sobre `apps/` + `libs/`.
 * ⚠️ No son los números de la tabla de cumplimiento de `DESIGN.md`: aquélla medía con otro
 * `grep` y otro universo. **Una medición con otro método es otra medición** — manda la de acá,
 * porque es la única que se puede volver a correr.
 */
const TOPE = {
  // 3,161 el 2026-10-03 → 2,684 el mismo día: se convirtieron los **495 literales EXACTOS**
  // a su token (0.75rem→--fs-xs, 13px→--fs-sm…), que es cambio CERO por construcción.
  // ⛔ Los 2,684 que quedan NO son mecánicos: `.8rem` (12.8px) está entre --fs-xs (12) y
  // --fs-sm (13), así que tokenizarlo MUEVE el texto. Eso se hace con la pantalla a la vista.
  // ⚠️ 2,698 y no 2,684: 14 son `font-size` en px dentro de tickets de impresión y exports
  // a PDF, revertidos a propósito ([DS.6.1]). Ese HTML se renderiza FUERA del árbol de la app,
  // sin `:root`, así que un `var(--fs-*)` ahí NO resuelve y el navegador tira la declaración
  // entera. **No son deuda: son el valor correcto para ese contexto**, y el tope los absorbe.
  // La pregunta antes de tokenizar un font-size no es en qué archivo está: es dónde se RENDERIZA.
  // ⚠️ 2,688 y no 2,687: `[AU.14]` (04c9d642c) agregó UNO después de que `[DS.6.1]` fijara el
  // tope — tokenizó casi todo su CSS nuevo y dejó cuatro literales (`1.5rem` en `.pa-rev-num`,
  // `10px` en `.pv-ic` y `.pt-chev`, `9px` en `.pt-tag-g`), de los que queda **uno** neto.
  // No se tokeniza acá a propósito: esos tres archivos estaban ABIERTOS en otra sesión al
  // momento de medir, y editar el archivo vivo de otra sesión es cómo se pierde trabajo en un
  // árbol compartido (ONBOARDING §8.1). Queda para quien los tiene en la mano, CON la pantalla
  // a la vista — que es justo lo que pide el comentario de arriba. El ratchet sigue haciendo su
  // trabajo: un SEGUNDO literal vuelve a dar rojo.
  //
  // ⚠️ 2,689 y no 2,688: al fusionar la rama con `main` el conteo dio 2,691 (+3), y los TRES
  //    salían del MISMO archivo nuevo, `finanzas-expediente.component.ts` del PR #242. Dos eran
  //    `1rem` = 16px, que tiene token EXACTO (`--fs-h3`): tokenizados acá, cambio visual CERO.
  //    El tercero es `1.5rem` = 24px en `.exp-kpi b`, y NO tiene token: cae entre `--fs-h2` (20)
  //    y `--fs-h1` (30), así que moverlo cambia el tamaño del número grande de la pantalla. Eso
  //    se decide CON la pantalla a la vista, no desde un gate. Queda declarado, no disfrazado.
  //
  // ⭐ El `+3` no lo trajo ningún push: lo destapó el MERGE. La rama y `main` crecieron sin
  //    verse —el CI sólo corre contra `main`— así que esta compuerta nunca midió los dos lados
  //    juntos hasta que se tocaron. El caso gemelo es el breakpoint de abajo, que estaba en
  //    CERO: la regla la trae la rama y la violación la trajo `main`, y ninguno de los dos CI
  //    podía verla.
  //
  // ⚠️ 2,691 y no 2,689: `[VS.1]` (#248) agregó DOS en
  //    `apps/vendor/.../vendor-customers.component.ts` — `.tab` con `0.82rem` y `.tab .cnt` con
  //    `0.72rem`. **No se tokenizan, y el motivo no es pereza:**
  //
  //    1. Los dos valores YA ESTABAN en ese archivo (líneas 237, 253, 302). El autor usó la
  //       convención que el componente ya tenía; tokenizar sólo los nuevos dejaría el MISMO
  //       tamaño escrito de dos formas distintas en el mismo bloque de estilos.
  //    2. El archivo lleva **25 literales contra 4 tokens**, con 13 tamaños distintos y varios
  //       fuera de la escala (`0.95`, `0.78`, `0.7`, `1.05`, `2.25`). Es un archivo sin barrer,
  //       y barrerlo es una tarea propia CON la pantalla a la vista — no el flanco de este PR.
  //    3. ⛔ Y uno de los dos tiene riesgo medible: `0.72rem` = 11.52px → `--fs-xs` = 12px lo
  //       AGRANDA 0.48px, dentro de una pestaña con `overflow:hidden; text-overflow:ellipsis`
  //       que comparte ancho y cuya etiqueta es «Clientes otras rutas». Agrandar el contador
  //       puede truncar la etiqueta antes. Eso no se decide sin abrir la pantalla.
  //
  //    Queda DECLARADO, no disfrazado, y el ratchet sigue exacto: un tercero vuelve a dar rojo.
  //    Deuda con nombre: `vendor-customers.component.ts` necesita su propio barrido.
  //
  // 2,690 y no 2,691: medido sobre el arbol YA FUSIONADO con `integra` (152 commits de ~11
  //    sesiones). La fusion BAJO la deuda en uno, asi que el tope baja con ella -- es lo que
  //    este mismo gate pide cuando la deuda baja de verdad, y es la unica forma de que el
  //    ratchet siga siendo exacto en vez de arrastrar un colchon que nadie declaro.
  //
  // ⚠️ 2,695 y no 2,690: `[SM.41]`/`[SN.28]` agregan CINCO en
  //    `apps/view/.../tienda-arqueo.component.ts` -- .68rem, .72rem, .74rem y .78rem x2.
  //    No se tokenizan, por lo mismo que `[VS.1]`: ninguno cae EXACTO en la escala (quedan a
  //    0.12-0.52 px del token mas cercano, o sea que convertirlos MUEVE el texto), y el
  //    archivo lleva 56 literales contra 2 tokens -- nunca se barrio. Tokenizar solo los
  //    nuevos dejaria el mismo tamaño escrito de dos formas en la misma hoja de estilos, y
  //    mover pixeles en la pantalla del ARQUEO (la que usa la cajera para contar dinero) no
  //    se decide desde un gate: se decide abriendola. Deuda CON NOMBRE:
  //    `tienda-arqueo.component.ts` necesita su propio barrido.
  //
  // ⚠️ 2,699 y no 2,695: los cuatro commits de `[VPR.5]`/`[SM.41]`/`[SN.28]` suman CUATRO --
  //    tres en `tienda-arqueo.component.ts` y uno en `faltante-express.component.ts`.
  //    Mismo motivo medido que en `[VS.1]` y en el aterrizaje: `tienda-arqueo` lleva 56+
  //    literales contra 2 tokens (nunca se barrio), y los valores no caen EXACTOS en la
  //    escala -- convertirlos MUEVE el texto de la pantalla con la que la cajera cuenta
  //    dinero. Eso se decide abriendola, no desde un gate. Deuda CON NOMBRE: ese archivo
  //    necesita su propio barrido, y es el tercer push seguido que lo nombra.
  //
  // ⚠️ 2,702 y no 2,701: `[RD.45]` (f848667d1) agrega TRES en
  //    `apps/view/.../almacen-rutas-contar.component.ts` (2,699 → 2,702, medido antes y despues
  //    del commit): `.rk-prod` clamp(1.5rem, 5vw, 2.25rem), `.rk-esperado-n` clamp(3rem, 14vw,
  //    5rem) y `.rk-dif-input` clamp(2.25rem, 10vw, 3rem). No se tokenizan, y no es pereza: es la
  //    pantalla con la que se CUENTA el camion en el celular, y esos son el nombre del producto,
  //    la cantidad esperada y la casilla donde se escribe lo contado -- grandes A PROPOSITO y
  //    responsivos. La escala no tiene nada arriba de `--fs-display` (2.5rem), y un `clamp()` no
  //    es UN tamano: cambiarlo por un token achica justo lo que el almacenista tiene que leer de
  //    pie. Ese archivo ya usa tokens en todo lo demas. Queda DECLARADO, no disfrazado; si hacen
  //    falta tamanos de conteo en la escala, es una decision de `DESIGN.md`, no de este gate.
  //
  // ⬇️ 2,680 y 1,396 (antes 2,702 y 1,449): `[VAC.U11/U12]` retira la piel propia de
  //    `tienda-verificador.component.ts` (Sniglet, paleta cruda, fondo fijo). Medido antes y despues
  //    sobre origin/main + ese commit: 22 `font-size` literales a tokens y 53 hex a tokens. El tope
  //    baja con la deuda, que es lo que este gate pide para no arrastrar un colchon sin declarar.
  fontSize:   2680,
  hex:        1396,  // hex crudo en declaración de color
  // CERRADA 2026-10-03: las 206 pasaron a rem (root 16px → conversión exacta).
  breakpoint:    0,
  outline:       0,  // CERRADA 2026-10-03: eran 37 (27 + 10 que el chequeo por ARCHIVO escondia). Un outline:none nuevo sin anillo es ROJO
  // ABIERTA 2026-11-04 (auditoria de /finanzas/calendario-pagos): un anillo que EXISTE pero no se ve.
  // `outline: 2px solid var(--action-ring)` usa el HALO translucido (30 % de alpha) como anillo
  // solido: medido 1.56:1 en claro y 1.52:1 en oscuro, contra el 3:1 de WCAG 1.4.11. La regla 4
  // lo daba por bueno porque solo pregunta si hay anillo, no si se ve. tokens.css lo documenta
  // desde el 2026-10-03 (outline -> --focus-ring, box-shadow -> --action-ring) y el patron volvio.
  // 39 = 50 medidos menos los 11 de calendario-pagos; cruzado con grep: 39 usos en 27 archivos.
  haloComoAnillo: 39,
  // CERRADA al nacer, 2026-11-30 (`[RE.90]`, auditoria de /compras/revision-facturas desde el puesto
  // de compras): `outline: var(--focus-ring)` EXISTE y no se pinta. El token es sólo un COLOR; en el
  // atajo `outline` sin estilo de línea el navegador pone `outline-style: none` (medido en Chrome:
  // `rgb(200, 64, 26) none`). Dos reglas, las dos en ese archivo, y las dos arregladas en ese commit.
  anilloSinEstilo: 0,
};

/** La escala real, leída de tokens.css — no copiada a mano, que es como se desincronizan. */
function escalaReal() {
  const src = fs.readFileSync(path.join(ROOT, 'libs/design-tokens/tokens.css'), 'utf8');
  const out = new Map();
  for (const m of src.matchAll(/--fs-([a-z0-9]+):\s*([0-9.]+)rem/g)) {
    out.set('--fs-' + m[1], parseFloat(m[2]) * 16);
  }
  return out;
}

/** Archivos donde un hex crudo es legítimo: son los que DEFINEN la paleta. */
const HEX_EXENTO = /libs[/\\]design-tokens[/\\]tokens\.css$|operations-preset\.ts$/;

/** Blanco y negro puros: `DESIGN.md` 12b los permite si son correctos en los dos temas. */
const HEX_NEUTRO = /^#(fff|ffffff|000|000000)$/i;

function sinComentarios(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

/** Un selector comparable: sin espacios de más, sin mayúsculas. */
const norm = (s) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Dado el selector que APAGA el outline, cuál sería el del anillo.
 * Es el MISMO derivado que usó el arreglo de los 27, a propósito: si la compuerta y el
 * arreglo no derivan igual, la compuerta se queda roja sobre algo que ya está resuelto.
 */
function selectorAnillo(sel) {
  if (/:focus\b(?!-)/.test(sel)) return sel.replace(/:focus\b(?!-)/g, ':focus-visible');
  return sel.split(',').map((s) => s.trim() + ':focus-visible').join(', ');
}

// ── Las cinco reglas, sobre un bloque de CSS ya extraído ────────────────────────────────────
function analizar(css, rel, escala) {
  const limpio = sinComentarios(css);
  const h = { fontSize: [], hex: [], breakpoint: [], outline: [], haloComoAnillo: [], anilloSinEstilo: [] };

  // 1 — font-size con literal
  for (const m of limpio.matchAll(/font-size\s*:\s*([^;}]+)/g)) {
    const v = m[1].trim();
    if (/var\(\s*--fs-/.test(v)) continue;
    if (/^(inherit|initial|unset|revert|smaller|larger|medium|0)$/.test(v)) continue;
    if (/^1em$|^100%$/.test(v)) continue; // SVG/heredado: no elige tamaño, lo propaga
    const px = /^([0-9.]+)rem/.test(v) ? parseFloat(v) * 16
             : /^([0-9.]+)px/.test(v) ? parseFloat(v) : null;
    let cerca = null;
    if (px != null) {
      for (const [tok, tpx] of escala) {
        if (cerca == null || Math.abs(tpx - px) < Math.abs(cerca[1] - px)) cerca = [tok, tpx];
      }
    }
    h.fontSize.push({ rel, valor: v, px, cerca });
  }

  // 2 — hex crudo en una declaración de color
  if (!HEX_EXENTO.test(rel)) {
    for (const m of limpio.matchAll(
      /(^|[;{\s])(color|background|background-color|border-color|border|outline-color|fill|stroke|box-shadow|text-shadow)\s*:\s*([^;}]+)/gi)) {
      for (const hx of m[3].matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
        if (HEX_NEUTRO.test(hx[0])) continue;
        h.hex.push({ rel, prop: m[2].toLowerCase(), hex: hx[0] });
      }
    }
  }

  // 3 — breakpoint en px
  for (const m of limpio.matchAll(/@media[^{]*\((?:min|max)-width\s*:\s*([0-9.]+)px/g)) {
    h.breakpoint.push({ rel, px: m[1] });
  }

  // 4 — outline:none sin un anillo PARA ESE MISMO CONTROL
  //
  // ⛔ La primera versión preguntaba si el BLOQUE contenía `:focus-visible` en cualquier parte,
  // y su prueba negativa la desmintió el mismo día: en cuanto un archivo gana UN anillo, todo
  // `outline:none` que se agregue después en ese archivo pasa en silencio. Justo los 20 archivos
  // que acababan de arreglarse quedaban ciegos. Un gate que se vuelve verde por el motivo
  // equivocado es peor que no tenerlo (ADR-056). Ahora la pregunta es por CONTROL, no por archivo.
  // Selectores que SÍ dibujan un anillo — con `outline` **o** con `box-shadow`, que es el otro
  // patrón vivo del repo (`.mt-chain.clickable:focus-visible { box-shadow: 0 0 0 2px ... }`).
  // ⚠️ Contar sólo `outline` marcaba esos como defecto: el anillo estaba, con otra propiedad.
  const conAnillo = new Set();
  for (const m of limpio.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const tiene = /outline(?:-style)?\s*:\s*[^;}]*\b(solid|dotted|dashed|double|auto)\b/.test(m[2])
      || /box-shadow\s*:\s*(?!none\b)[^;}]+/.test(m[2]);
    if (tiene) for (const s of m[1].split(',')) conAnillo.add(norm(s));
  }

  for (const m of limpio.matchAll(/outline\s*:\s*(none|0)\b/g)) {
    const abre = limpio.lastIndexOf('{', m.index);
    const desde = Math.max(limpio.lastIndexOf('}', abre), limpio.lastIndexOf(';', abre)) + 1;
    const sel = limpio.slice(desde, abre).trim().replace(/\s+/g, ' ');
    const cierra = limpio.indexOf('}', m.index);
    if (!sel || cierra < 0) continue;
    const cuerpo = limpio.slice(abre + 1, cierra);

    // CASO A — el bloque YA responde al foco (`:focus`, `:focus-visible`, `:focus-within`).
    // Apagar el `outline` ahí es legítimo SI pone otra señal visible en el mismo bloque:
    // un `box-shadow` (el anillo-halo, que es el patrón del repo), un borde de color, un
    // fondo o una animación. ⚠️ `border: none` y `background: none` NO cuentan: apagar no
    // es señalar — y eran exactamente los 27 que había que arreglar.
    if (/:focus(-visible|-within)?\b/.test(sel)) {
      const señal = /box-shadow\s*:\s*(?!none\b)[^;}]+/.test(cuerpo)
        || /border(?:-color|-[a-z]+-color)?\s*:\s*(?!none\b|0\b)[^;}]*(?:var\(|#|rgb|hsl|currentcolor)/i.test(cuerpo)
        || /animation\s*:\s*(?!none\b)[^;}]+/.test(cuerpo)
        || /background(?:-color)?\s*:\s*(?!none\b|transparent\b)[^;}]+/.test(cuerpo);
      if (señal) continue;
    }

    // CASO B — el bloque NO responde al foco (`.search input { outline: none }`): entonces
    // el anillo tiene que existir como regla HERMANA para ese mismo control.
    const esperados = selectorAnillo(sel).split(',').map(norm);
    if (esperados.some((e) => conAnillo.has(e))) continue;

    h.outline.push({ rel, sel: sel.length > 64 ? '…' + sel.slice(-62) : sel, espera: esperados[0] });
  }

  // 5 — el halo translúcido usado como anillo sólido. Sólo `outline` y `outline-color`: en
  //     `box-shadow` el 30 % de alpha es correcto (es un resplandor, no una línea).
  for (const m of limpio.matchAll(/(^|[;{\s])outline(?:-color)?\s*:\s*[^;}]*var\(\s*--action-ring\s*\)/g)) {
    h.haloComoAnillo.push({ rel });
  }

  // 6 — el atajo `outline` sin estilo de línea: `outline: var(--focus-ring)` o `outline: 2px
  //     var(--x)` dejan `outline-style: none` y el anillo no se pinta. `outline:none|0` es de la
  //     regla 4; `outline-color`/`-offset`/`-width` no son el atajo y no entran.
  for (const m of limpio.matchAll(/(^|[;{\s])outline\s*:\s*([^;}]+)/g)) {
    const v = m[2].replace(/!important/i, '').trim();
    // El NOMBRE de un token no es un estilo de línea: `var(--x-auto)` o `var(--shadow-inset)` no lo dan.
    const sinTokens = v.replace(/var\([^)]*\)/g, ' ');
    if (/\b(solid|dotted|dashed|double|groove|ridge|inset|outset|auto|none|hidden)\b/i.test(sinTokens)) continue;
    if (/^(0(px|rem|em)?|inherit|initial|unset|revert|revert-layer)$/i.test(v)) continue;
    h.anilloSinEstilo.push({ rel, valor: v.slice(0, 48) });
  }

  return h;
}

// ── Prueba negativa ────────────────────────────────────────────────────────────────────────
if (process.argv.includes('--self-test')) {
  const E = new Map([['--fs-xs', 12], ['--fs-sm', 13], ['--fs-body', 14]]);
  const casos = [
    ['literal rem → rojo',          '.a{font-size:.8rem}',                     'fontSize', 1],
    ['token → limpio',              '.a{font-size:var(--fs-sm)}',              'fontSize', 0],
    ['inherit → exento',            '.a{font-size:inherit}',                   'fontSize', 0],
    ['1em de SVG → exento',         '.a{font-size:1em}',                       'fontSize', 0],
    ['literal px → rojo',           '.a{font-size:13px}',                      'fontSize', 1],
    ['hex en color → rojo',         '.a{color:#b42318}',                       'hex',      1],
    ['hex en background → rojo',    '.a{background:#dcfce7}',                  'hex',      1],
    ['blanco puro → exento (12b)',  '.a{color:#fff}',                          'hex',      0],
    ['token de color → limpio',     '.a{color:var(--bad-fg)}',                 'hex',      0],
    ['hex en comentario → exento',  '/* antes era color:#b42318 */ .a{color:var(--x)}', 'hex', 0],
    ['breakpoint px → rojo',        '@media (max-width:640px){.a{color:red}}', 'breakpoint', 1],
    ['breakpoint rem → limpio',     '@media (max-width:40rem){.a{color:red}}', 'breakpoint', 0],
    ['pointer coarse → exento',     '@media (pointer:coarse){.a{color:red}}',  'breakpoint', 0],
    ['outline:none solo → rojo',    '.a:focus{outline:none}',                  'outline',  1],
    ['outline:none + ring → limpio','.a:focus{outline:none}.a:focus-visible{outline:2px solid}', 'outline', 0],
    // ⛔ Los cuatro de abajo nacieron de que la PRIMERA versión de esta regla se puso verde por
    // el motivo equivocado. Preguntaba si el ARCHIVO contenía `:focus-visible` en cualquier
    // parte; en cuanto un archivo ganaba un anillo, todo `outline:none` agregado después pasaba
    // en silencio — y eso dejaba ciegos justo a los 20 archivos recién arreglados. La encontró
    // la prueba negativa, el mismo día. Ahora la pregunta es por CONTROL.
    ['anillo de OTRO control no cubre → rojo',
     '.a:focus-visible{outline:2px solid red} .b:focus{outline:none}',          'outline', 1],
    ['anillo del MISMO control → limpio',
     '.b:focus{outline:none} .b:focus-visible{outline:2px solid red}',          'outline', 0],
    ['halo box-shadow en el bloque → limpio',
     '.b:focus-visible{outline:none;box-shadow:0 0 0 2px red}',                 'outline', 0],
    ['halo box-shadow como HERMANO → limpio',
     '.b{outline:none} .b:focus-visible{box-shadow:0 0 0 2px red}',             'outline', 0],
    // La firma exacta de los 27 arreglados: apagar no es señalar.
    ['border:none + background:none NO son señal → rojo',
     '.c input{border:none;background:none;outline:none}',                      'outline', 1],
    // Regla 5: el halo como anillo. La firma exacta de los 11 de /finanzas/calendario-pagos.
    ['outline con el halo → rojo',  '.a:focus-visible{outline:2px solid var(--action-ring)}', 'haloComoAnillo', 1],
    ['outline-color con el halo → rojo', '.a:focus-visible{outline-color:var(--action-ring)}', 'haloComoAnillo', 1],
    ['outline con --focus-ring → limpio', '.a:focus-visible{outline:2px solid var(--focus-ring)}', 'haloComoAnillo', 0],
    ['halo en box-shadow → limpio (es su uso)', '.a:focus-visible{box-shadow:0 0 0 3px var(--action-ring)}', 'haloComoAnillo', 0],
    ['outline-offset no es outline → limpio', '.a{outline-offset:1px;box-shadow:0 0 0 2px var(--action-ring)}', 'haloComoAnillo', 0],
    // Regla 6: el atajo sin estilo. La firma exacta de los 2 de /compras/revision-facturas.
    ['outline con sólo el color → rojo',       '.a:focus-visible{outline:var(--focus-ring);outline-offset:1px}', 'anilloSinEstilo', 1],
    ['outline ancho + color sin estilo → rojo', '.a:focus-visible{outline:2px var(--focus-ring)}',          'anilloSinEstilo', 1],
    ['outline con estilo → limpio',            '.a:focus-visible{outline:2px solid var(--focus-ring)}',    'anilloSinEstilo', 0],
    ['outline con estilo e !important → limpio', '.a:focus-visible{outline:2px solid var(--focus-ring) !important}', 'anilloSinEstilo', 0],
    ['outline-color con outline-style → limpio', '.a:focus-visible{outline-style:solid;outline-color:var(--focus-ring)}', 'anilloSinEstilo', 0],
    ['outline:none es de la regla 4, no de ésta', '.a{outline:none}',                                     'anilloSinEstilo', 0],
    ['outline:0 es de la regla 4, no de ésta',  '.a{outline:0}',                                            'anilloSinEstilo', 0],
    ['outline:0px tampoco es de ésta',          '.a{outline:0px !important}',                               'anilloSinEstilo', 0],
    ['el nombre del token no es un estilo → rojo', '.a:focus-visible{outline:var(--ring-auto)}',            'anilloSinEstilo', 1],
    ['color y ancho en otro orden → rojo',      '.a:focus-visible{outline:var(--focus-ring) 2px}',          'anilloSinEstilo', 1],
  ];
  let fallos = 0;
  for (const [nombre, css, regla, esperado] of casos) {
    const n = analizar(css, 'x.css', E)[regla].length;
    if (n === esperado) console.log('  ✅ "' + nombre + '"');
    else { console.error('  ❌ "' + nombre + '": esperaba ' + esperado + ' en ' + regla + ', dio ' + n); fallos++; }
  }
  if (fallos) {
    console.error('\n❌ La compuerta no clasifica ' + fallos + ' caso(s) como debe. Arreglala antes de confiar en su verde.\n');
    process.exit(1);
  }
  console.log('\n✅ ' + casos.length + ' casos: las 6 reglas marcan y eximen exactamente donde deben.\n');
  process.exit(0);
}

// ── Barrido ────────────────────────────────────────────────────────────────────────────────
function walk(dir, out) {
  let e;
  try { e = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const x of e) {
    const full = path.join(dir, x.name);
    if (x.isDirectory()) {
      if (['node_modules', 'dist', '.git', '.nx', 'coverage'].includes(x.name)) continue;
      walk(full, out);
    } else if (x.name.endsWith('.css') || x.name.endsWith('.ts')) {
      if (!x.name.endsWith('.spec.ts')) out.push(full);
    }
  }
  return out;
}

/** Saca los `styles:` de un @Component. Un literal con `${}` no se puede leer: se CUENTA. */
function bloquesDeComponente(src, noMedido) {
  const sf = ts.createSourceFile('x.ts', src, ts.ScriptTarget.Latest, true);
  const out = [];
  const visitar = (node) => {
    if (ts.isDecorator(node) && ts.isCallExpression(node.expression)) {
      const fn = node.expression.expression;
      if (ts.isIdentifier(fn) && fn.text === 'Component') {
        const arg = node.expression.arguments[0];
        if (arg && ts.isObjectLiteralExpression(arg)) {
          for (const prop of arg.properties) {
            if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
            if (prop.name.text !== 'styles') continue;
            const objetivos = ts.isArrayLiteralExpression(prop.initializer)
              ? prop.initializer.elements : [prop.initializer];
            for (const t of objetivos) {
              if (ts.isNoSubstitutionTemplateLiteral(t)) out.push(t.text);
              else if (ts.isTemplateExpression(t)) noMedido.push(1);
            }
          }
        }
      }
    }
    ts.forEachChild(node, visitar);
  };
  visitar(sf);
  return out;
}

const escala = escalaReal();
const archivos = DIRS.flatMap((d) => walk(path.join(ROOT, d), []));
const total = { fontSize: [], hex: [], breakpoint: [], outline: [], haloComoAnillo: [], anilloSinEstilo: [] };
const noMedido = [];

for (const abs of archivos) {
  const rel = path.relative(ROOT, abs).split(path.sep).join('/');
  const src = fs.readFileSync(abs, 'utf8');
  const bloques = abs.endsWith('.css') ? [src] : bloquesDeComponente(src, noMedido);
  for (const css of bloques) {
    const h = analizar(css, rel, escala);
    for (const k of Object.keys(total)) total[k].push(...h[k]);
  }
}

const ROTULO = {
  fontSize:   'font-size con literal en vez de var(--fs-*)',
  hex:        'hex crudo en una declaración de color',
  breakpoint: '@media con breakpoint en px (§R los pide en rem)',
  outline:    'outline:none sin un :focus-visible hermano',
  haloComoAnillo: 'outline con el halo var(--action-ring) (1.56:1, no se ve)',
  anilloSinEstilo: 'outline sin estilo de línea (outline-style none: el anillo no se pinta)',
};

const COMO = {
  fontSize:   'Usá el token de la escala. Ninguno de los literales top está a más de 0.5px de uno que ya existe.',
  hex:        'Usá el token semántico (--ok-soft-bg, --bad-border, --text-muted…). Un hex se ve bien en claro y roto en oscuro.',
  breakpoint: 'Pasalo a rem (640px = 40rem). En px, el breakpoint no acompaña el zoom al 200%.',
  outline:    'Si apagás el outline, el bloque TIENE que traer su :focus-visible con el anillo tokenizado. Sin anillo no hay teclado.',
  haloComoAnillo: 'outline → var(--focus-ring) (sólido, 5.00:1); var(--action-ring) es sólo para box-shadow.',
  anilloSinEstilo: 'El token es sólo un color: escribí el atajo entero, outline: 2px solid var(--focus-ring).',
};

let rojo = false;
for (const k of Object.keys(total)) {
  const n = total[k].length;
  if (n <= TOPE[k]) continue;
  rojo = true;
  console.error('\n❌ ' + ROTULO[k] + ': ' + TOPE[k] + ' declarados → ' + n + ' hoy (+' + (n - TOPE[k]) + ').\n');
  const porArchivo = new Map();
  for (const d of total[k]) porArchivo.set(d.rel, (porArchivo.get(d.rel) || 0) + 1);
  for (const [rel, c] of [...porArchivo.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)) {
    console.error('   ×' + String(c).padStart(4) + '  ' + rel);
  }
  if (k === 'fontSize') {
    const sug = new Map();
    for (const d of total[k]) if (d.cerca) sug.set(d.valor, d.cerca[0]);
    const top = [...sug.entries()].slice(0, 6).map(([v, t]) => v + ' → var(' + t + ')').join(' · ');
    if (top) console.error('\n   Equivalencias: ' + top);
  }
  console.error('\n   ' + COMO[k]);
  console.error('   Si de verdad BAJASTE la deuda, bajá el tope en scripts/check-estilos.js en el mismo commit.\n');
}

if (rojo) process.exit(1);

const nm = noMedido.length
  ? ' ⚠️ ' + noMedido.length + ' bloque(s) con ${} NO MEDIDOS (su CSS depende de una expresión).'
  : '';

console.log('✅ ' + archivos.length + ' archivo(s) · 6 reglas de CSS dentro de su tope:');
for (const k of Object.keys(total)) {
  console.log('   ' + String(total[k].length).padStart(5) + ' / ' + String(TOPE[k]).padEnd(5) + ' ' + ROTULO[k]);
}
console.log('   La deuda no frena por existir — frena si CRECE.' + nm);

if (process.argv.includes('--lista')) {
  for (const k of Object.keys(total)) {
    const porArchivo = new Map();
    for (const d of total[k]) porArchivo.set(d.rel, (porArchivo.get(d.rel) || 0) + 1);
    console.log('\n── ' + ROTULO[k] + ' (' + total[k].length + ') ──');
    if (k === 'outline') {
      // Acá el detalle sí cabe entero, y es el que dice qué control quedó sin anillo.
      for (const d of total[k]) console.log('   ' + d.rel + '\n      ↳ ' + (d.sel || '?'));
      continue;
    }
    for (const [rel, c] of [...porArchivo.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
      console.log('   ×' + String(c).padStart(4) + '  ' + rel);
    }
  }
}
