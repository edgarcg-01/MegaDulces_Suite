# Inventario de consistencia de interfaz — «muchas interfaces distintas para lo mismo»

**Fecha de la medición:** 2026-12-07 · **Árbol:** checkout compartido en `main` (con cambios sin commitear de otras sesiones; se midió lo que hay en disco) · **Alcance:** `apps/view` (principal), con renglón breve de `apps/vendor` y `apps/portal` · **Modo:** sólo lectura, nada compilado ni levantado · **Sin validación visual:** todo sale del código; ninguna pantalla se vio renderizada.

## 0. Universo e instrumentos

| Universo | Cifra | Cómo |
|---|---:|---|
| Unidades de componente en `apps/view/src/app` (`.ts` con `@Component`, sin `.spec`, unidas a su `templateUrl`/`styleUrl(s)`) | **588** | `scan.js` |
| Pantallas ruteadas (destinos únicos de `loadComponent` en `app.routes.ts`) | **344** | `scan.js` → `routed()` |
| Unidades en `apps/vendor` / `apps/portal` | 37 / 25 | `scan.js` |
| Componentes `.component.ts` > 1,000 / > 2,000 / > 5,000 líneas | 80 / 18 / 3 | `find … -name "*.component.ts" -exec wc -l` |

Instrumentos (todos en el scratchpad de la sesión del 2026-12-07 (temporal, no versionado)): `scan.js` (conteo por patrón, por unidad de componente), `scan2.js` (estructura del encabezado, definiciones CSS locales por familia, botones primarios por pantalla, matriz), `scan3.js` (distribución de variantes por pantalla ruteada, con *bundle* = componente + hijos importados por ruta relativa fuera de `shared/`, hasta 3 niveles), `tablas.js` (tablas por etiqueta), `hex.js` / `hexcomp.js` (color y tamaños de fuente), `fstok.js` (tokens de fuente no definidos), `fstop.js` (fuentes en las pantallas de la matriz), `sev.js` (estado → severidad). Salidas crudas: `scan-out.json`, `scan2-out.txt`, `matriz.json`.

**Controles corridos** (que el instrumento sí devuelve un resultado distinto de cero y de lo esperado):
- `surf-page-head` → aparece en `modules/admin/pages/admin-buzones.component.ts:68` (leído a mano: `<header class="surf-page-head">`). ✔
- `p-input-icon-left` (legado) → aparece en `modules/comercial/pages/comercial-customers-360.component.ts:37` (leído a mano). ✔
- Adopción de compartidos con el comando de `DESIGN.md` (`grep -rlE "<app-X([ >]|$)" apps --include=*.html --include=*.ts`): `metric-strip` 201, `metric-card` 20, `load-state` 202 — **coincide** con `scan.js` (201 / 20 / 202). ✔
- Vacío propio: `scan2.js` dice 210 archivos que definen una clase `*empty*|*vacio*`; un `grep -rlE "^\s*\.[a-z0-9-]*(empty|vacio|vacia)[a-z0-9-]*\s*[{,:]"` independiente da **210**. ✔
- Ceros verificados a mano con `grep -rlE` por separado: `comm-page-head`, `comm-filters`, `comm-stat-card` (0 usos en `app/`, sí definidas en `styles.css`), `hlmBtn` (sólo su definición), `toastError` (sólo su definición y su export), `p-sidebar`, `p-messages`, `p-confirmpopup`, `DialogService`, `alert()`/`prompt()` nativos: **0 de verdad**, no patrón roto.
- Falsos positivos encontrados y corregidos: (a) el primer patrón de «paginación propia» contaba el «Anterior» de un asistente (`almacen-revision-preventa.component.ts:290`) y el estado de un `p-table` lazy (`[first]="(page() - 1) * …"`); se reemplazó por uno estricto (clases `*pager*` + `irPagina|cargarMas|verMas|mostrarMas|loadMore`). (b) el extractor de `template:` fallaba en 4 componentes (marcaba «sin encabezado» a `tienda-etiquetas`, `tienda-live`, `finanzas-caja-general`); se corrigió y se volvió a correr. (c) el conteo de hex incluía los respaldos `var(--x, #hex)`; se separan abajo.

---

## Resumen: cuántas formas hay de hacer cada trabajo

| Trabajo | Formas distintas (medidas) | Componente / clase compartida | Uso real del compartido |
|---|---|---|---|
| 1. Encabezado de página | **2 globales vivas + 1 muerta + 59 contenedores propios**; dentro de la canónica, 8 combinaciones y **30 archivos que la redefinen localmente** | No hay componente Angular. Clase global `.surf-page-head` (`styles.css:2760`) | 241 de 344 pantallas ruteadas |
| 2. Tabla | `p-table` en **18 combinaciones de clases**; `<table>` crudo en 5 variantes; 4 formas de paginar | No hay componente. Base `.surf-table--plain` (`styles.css:3071`) | Combo canónico completo en **22 de 567** `p-table`; base en 47 de 293 `<table>` |
| 3. Filtros / búsqueda | 3 armados de caja de búsqueda, **4 motores** de filtro en cliente, 2 controles por cada tipo de filtro (fecha, lista, segmentado) | Global `.comm-filters` (`styles.css:2512`) | **0 usos** |
| 4. Tarjetas KPI | **2 componentes + 3 familias globales vivas + 1 muerta + CSS propio en 58 archivos** | `app-metric-strip`, `app-metric-card` | 201 y 20 unidades |
| 5. Estados (carga / vacío / error) | carga: **7 mecanismos**; vacío: **5 mecanismos** + clases propias en **210 archivos** | `app-load-state` | 202 unidades (147 pantallas ruteadas) |
| 6. Diálogos y confirmaciones | `p-dialog`, **2 cajones** (`side-peek`, `p-drawer`), **3 confirmaciones** (`p-confirmDialog`, `window.confirm`, `app-descartar-cambios`), `<dialog>` nativo, `p-popover` | `app-side-peek`, `app-descartar-cambios`, `<p-confirmdialog>` global en `app.component.html:2` | 86 / 7 / global + 56 locales |
| 7. Botones | **4 sistemas** (`pButton`, `<p-button>`, `<button>` crudo, `hlmBtn`) + 2 dialectos de tamaño y de severidad; **775 juegos de clases distintos** en botones crudos | `hlmBtn` (spartan) | **0 usos** |
| 8. Color y tipografía | **109 tamaños de fuente literales** distintos (2,059 declaraciones) contra 10 tokens; 13 tokens inexistentes referenciados; 483 hex desnudos | `libs/design-tokens/tokens.css` | 5,726 usos de `var(--fs-*)` |
| 9. Pill de estado | `p-tag` + **6 clases globales** + CSS propio en **162 archivos** (389 nombres); el mismo estado con 2–3 colores | `p-tag` | 209 unidades |

---

## 1. Encabezado de página (título + subtítulo + acciones)

**Compartido:** no existe componente (`<app-page-head(er)` → 0). Hay tres familias de clase global en `apps/view/src/styles.css`:
- `.surf-page-head` (`:2760`) — la canónica según la skill `diseno` §3.
- `.comm-page-head` (`:2487`) — **0 usos** en `apps/view` (CSS muerto que se ofrece como vocabulario).
- `.portal-page-head` (`:2160`) — 4 unidades de `apps/portal`, 0 de `apps/view`.

| Variante (pantallas ruteadas, bundle) | Pantallas | Ejemplo |
|---|---:|---|
| `surf-page-head` + `h1` + `surf-page-head-text` + `surf-page-sub` (canónica completa) | **208** | `modules/admin/pages/admin-definiciones.component.ts` |
| `surf-page-head` + `h1` + subtítulo con clase propia (p. ej. `class="sub"`) | 19 | `modules/admin/pages/admin-buzones.component.ts:68-71` |
| `surf-page-head` + `h1` + `<p>` sin clase | 7 | `modules/comercial/pages/comercial-cartera.component.ts` |
| `surf-page-head` sin subtítulo | 5 | `modules/almacen/pages/almacen-pedidos.component.ts` |
| `surf-page-head` + `surf-page-sub` sin `-text` | 2 | `modules/comercial/pages/comercial-documentos.component.ts` |
| **Sin `surf-page-head`, `h1` dentro de un contenedor propio** | **85**, en **59 contenedores distintos** | `rh-*` usa `mc-titulo` (8), `rm-head` (5), Tailwind `flex justify-between…` (≥11), `ex-head` (`almacen-existencia.component.ts:56`), `section-header` (`televenta-quotes.component.ts:84`), `cg-bar` (`finanzas-caja-general.component.ts:1246`), `vt-barra` (ventanilla) … |
| Sin `h1`, sólo `h2` (p. ej. `/projects`, `/login`) | 8 | `modules/mi-trabajo/mi-trabajo.component.html:131` |
| Sin `h1` ni `h2` (casi todos «shells» de área con `router-outlet`) | 10 | `modules/almacen/almacen-area-shell.component.ts` |
| `h1` sólo para lector de pantalla (`class="sr-only"`), sin encabezado visible | ≥1 | `modules/finanzas/pages/finanzas-calendario-pagos.component.ts:230` |

> Instrumento: `scan2.js` §1. La clase del contenedor es **heurística** (la última `class="…"` en los 500 caracteres previos al `<h1>`), así que «59 contenedores» es una cota: dos nombres pueden ser el mismo armado. Total: 241 con `surf-page-head` + 103 sin = 344.

**La canónica tampoco es una sola.** **30 archivos redefinen `.surf-page-head` en sus estilos locales** (`grep -rlE "^\s*\.surf-page-head\b" --include=*.ts --include=*.css --include=*.scss apps/view/src/app` → 30). De las reglas de una línea hay **9 formas distintas**; la más común (18 archivos) cambia `align-items: flex-end` del global (`styles.css:2763`) por `flex-start` — p. ej. `modules/almacen/pages/almacen-pedidos.component.ts:369`. Es decir: la misma clase alinea título y acciones de dos maneras según la pantalla.

**Tamaño del título:** el global pinta `.surf-page-head h1` con `--fs-h1` = **30 px** (`styles.css:2773-2776`), pero `DESIGN.md:813` dice que el page-head de Operations va en `--fs-h2` = **20 px**. Además, **52 archivos** fijan un tamaño local a su `h1` con **19 valores distintos** (`var(--fs-h2)` ×23, `var(--fs-h3)` ×5, `1.2rem` ×3, `1.15rem` ×3, `1.5rem`, `1.35rem`, `1.05rem`, `20px`, `16px`, `var(--fs-xl, 1.4rem)` —token inexistente—…).

**`app-page-tabs`** (compartido, vivo): 102 unidades. `app-tab-shell` ya no está en cero: lo cargan 2 rutas por `loadComponent` (`app.routes.ts:178`, `:2809`), dato que `DESIGN.md` todavía da como «nunca se usó».

## 2. Tablas

| Variante | Etiquetas | Unidades | Ejemplo |
|---|---:|---:|---|
| `<p-table>` (total) | 567 | 281 (213 ruteadas) | — |
| · con `surf-table` sin `--plain` | 195 | | `modules/admin/components/personas-duplicados.component.ts:62` |
| · sólo clases PrimeNG (`p-datatable-sm`, `-striped`) | 144 | | `modules/almacen/pages/almacen-autoabasto.component.ts:408` |
| · con `surf-table--plain` | 138 | | `modules/admin/pages/admin-buzones.component.ts:92` |
| · con clase propia | 57 | | `modules/admin/pages/admin-personas.component.ts:147` |
| · sin clase | 33 | | `modules/almacen/pages/almacen-etiquetas.component.ts:168` |
| `<table>` crudo (total) | 293 | 125 (86 ruteadas) | — |
| · con clase propia | **221** | | `modules/almacen/pages/almacen-cuadre.component.ts:182` |
| · con `surf-table--plain` (la base legítima) | 47 | | `modules/admin/components/persona-asistencia.component.ts:158` |
| · sin clase | 14 | | `modules/almacen/pages/almacen-existencia.component.ts:365` |
| · con `.data-table` (global viejo) | 10 | 2 | `modules/dashboard/command-center/command-center.component.html:298` |

- **18 combinaciones distintas** de clases `surf-table*`/`p-datatable*` sobre `p-table`; la combinación que pide la skill (`surf-table surf-table--plain surf-table--sticky surf-table--frozen-first`) aparece en **22 de 567** (3.9 %). Las más comunes: sólo `p-datatable-sm` (139) y ninguna (88).
- `<table>` crudo fuera de la base `surf-table--plain`: **246 de 293 (84 %)**.
- Tamaño: `size="small"` 214 vs por defecto 353.
- **Paginación (4 formas):** `paginator` siempre (52 etiquetas) o condicional (78); `<p-paginator>` suelto (3 unidades, p. ej. `almacen-existencia.component.ts:357`); `virtualScroll` (4); **paginador a mano en 8 archivos** (`ep-pager` en `compras-entradas-pendientes.component.ts:496`, `etqp-pager` en `tienda-etiquetas.component.ts:548`, `cb-pager`, `dm-pager`, «mostrar más/cargar más»). 437 `p-table` sin paginación.
- **Vacío dentro de la tabla:** 291 `p-table` sin plantilla `emptymessage`, 209 con `emptymessage` armado a mano, 67 con `emptymessage` + `comm-empty`. ⚠️ **NO MEDIDO** si las 291 quedan cubiertas por un `app-load-state` por fuera (no se recorrió el árbol de cada tabla).
- **Carga dentro de la tabla:** `[loading]` en `p-table`: 89 unidades.
- Por pantalla ruteada: sólo `p-table` 177 · `p-table` + `<table>` propia 41 · sólo `<table>` propia 40 · sin tabla 68 · resto combinaciones con `surf-plain`.

## 3. Barras de filtros y búsqueda

- **Componente compartido de barra de filtros: no existe** (declarado como hueco en `DESIGN.md`, «search-bar»). La clase global `.comm-filters` (`styles.css:2512`) tiene **0 usos**; `<p-toolbar>`: 0.
- **194 archivos** definen su propia clase de barra/filtro/búsqueda (`*filter*|*filtro*|*toolbar*|*barra*`), **284 nombres distintos** (`filter-row` ×4, `filter-bar` ×3, `rc-filters` ×3, `cb-filters` ×3, `pp-search` ×3…).
- **Caja de búsqueda, 3 armados:** `<input type="search">` crudo (116 unidades), `p-iconfield` (35), `p-input-icon-left` legado de PrimeNG ≤16 (6 unidades). ⚠️ `p-input-icon-left` **no está definida** ni en `styles.css` ni en `@primeuix/styles` ni en `primeng/fesm2022` (grep: 0); sólo `stores.component.css` la define. Las otras 5 la usan sin CSS, entre ellas **`/finanzas/mis-gastos`** (`finanzas-mis-gastos.component.ts:165`). Efecto visual: **NO MEDIDO** (sin validación visual).
- **Motores de filtro en cliente, 4:**
  1. `filtrarPorBusqueda`/`coincideBusqueda` de `libs/ui-web` — 49 unidades.
  2. `coincideMultiToken` de `apps/view/src/app/shared/util/busqueda-multitoken.util.ts` — 3 unidades.
  3. `.toLowerCase().includes(` propio — 30 unidades.
  4. `normalize('NFD')` propio — 9 unidades.
  ⚠️ (1) y (2) **exportan funciones con el mismo nombre y regla distinta**: `normalizarBusqueda` en `libs/ui-web/src/search/buscar-en-cliente.ts:57-58` sólo quita acentos; la de `shared/util/busqueda-multitoken.util.ts:21-28` además quita `$` y `,` (para que «1,234» encuentre «1234»). La misma búsqueda de un monto da resultados distintos según la pantalla.
- Por pantalla ruteada con caja de búsqueda (166): 87 sin motor en cliente (va al servidor), 48 `ui-web`, 16 `.includes`, 8 NFD propio, 4 `ui-web`+`.includes`, 2 `shared/util`, 1 `shared/util`+`.includes`.
- **Servidor:** 45 archivos de `apps/api`+`libs` llaman `applySmartSearch(ConCodigo)`; 46 usan `ILIKE` sin él. ⚠️ Cota superior: **NO MEDIDO** cuántos de esos `ILIKE` son una caja de búsqueda de usuario. La compuerta existente `check:busqueda` tiene 20 pantallas en deuda (`scripts/check-busqueda.deuda.json`).
- **Debounce:** `makeDebouncedSearch` (compartido) 15 unidades vs `debounceTime(` a mano 25.
- **Controles de filtro duplicados:** fecha `p-datepicker` 90 vs `<input type="date">` 40 · lista `p-select` 238 vs `<select>` crudo 18 · opción única `app-segmented` 115 vs `p-selectbutton` 27.

## 4. Tarjetas de cifras / KPI

| Implementación | Unidades | Ejemplo |
|---|---:|---|
| `app-metric-strip` (compartido, el de encabezado según ADR-033) | **201** (155 ruteadas) | `admin-buzones.component.ts:82` |
| `app-metric-card` (compartido, tile con micro-viz) | 20 (19) | `comercial/components/order-kpis.component.ts:26` |
| `.metric-tile` (global) | 1 — sólo dentro de `metric-card.component.ts:28` | — |
| `.cell` / `.cell-value` («sheet», global) | 6 | `comercial-customers.component.ts:84` |
| `.rk-card` (global) | 4 | `almacen-rutas-contar.component.ts:103` |
| `.comm-stat-card` (global, `styles.css:2606`) | **0** — muerta | — |
| CSS propio `*kpi*` | **58 archivos**; 149 nombres KPI/stat/tile/metric distintos en 71 archivos (`rk-kpi` ×3, `tc-kpi` ×3…) | `televenta-quotes.component.ts` (`kpis`, `kpi`, `kpi-label`) |

Por pantalla ruteada: sólo `metric-strip` 150 · ninguna 124 · sólo KPI propio 28 · `metric-strip` + KPI propio 15 · `metric-card` 10 · `metric-card` + propio 8 · `cell` 3 · otras 6.

## 5. Estados vacío, de carga y de error

**Carga — 7 mecanismos** (pantallas ruteadas que lo usan): `app-load-state` 147 · `[loading]` de `p-table` 84 · texto «Cargando…» 73 · ícono `pi-spin` 62 · `p-skeleton` 33 · `p-progressSpinner` 5 (`televenta-lead.component.ts:167`) · `animate-pulse` 3. **90 pantallas mezclan ≥2**, 54 no tienen ninguno. 67 archivos definen su propio skeleton/spinner (86 nombres; `.loading` ×6).

**Vacío — 5 mecanismos:** `app-load-state` (147 pantallas), `emptymessage` de `p-table` (150), `@empty` de control-flow (65), `.comm-empty` global (50), clase propia (206). **210 archivos** definen su propia clase de vacío con **240 nombres distintos**; el mismo nombre se redefine: `.empty` en 10 archivos, `.vacio` en 4, y **`.surf-empty` en 4** —lleva el prefijo del sistema pero no existe en `styles.css`; lo definen por separado `mkt-resultado`, `contabilidad-contpaqi`, `bancos/bancos.styles.ts` y `finanzas-caja`—. **203 de 344 pantallas mezclan ≥2 mecanismos de vacío.**

**Error:** `role="alert"` 181 unidades · `p-message` 5 · `p-toast` 191 unidades, cada pantalla monta el suyo (193 componentes declaran su propio `MessageService` en `providers`). El ayudante compartido `toastError` (`shared/util/toast.util.ts:11`) tiene **0 consumidores**.

## 6. Diálogos, confirmaciones y cajones

- `<p-dialog>`: 130 unidades, 259 etiquetas (106 pantallas ruteadas). `p-popover`: 7.
- **Cajón lateral, 2 sistemas:** `app-side-peek` 86 unidades vs `<p-drawer>` 8 (p. ej. `almacen-pedidos.component.ts:283`, `almacen-llegadas.component.ts:187`).
- **Confirmación, 3 formas para la misma pregunta («¿descartar?»):**
  1. `<p-confirmdialog>` global en `app.component.html:2` **y además** otras 56 unidades montan el suyo (53 con su propio `ConfirmationService`).
  2. `window.confirm` nativo en 7 archivos / 9 llamadas: el guard `core/guards/unsaved-changes.guard.ts:26` (puesto en 8 rutas, entre ellas **`/compras/pedido`, `/compras/entradas` y `/tienda/arqueo`**, `app.routes.ts:1534, 1792, 2552`), `count-focus.guard.ts:40`, `contabilidad-contabilidad.component.ts:281`, `dev-proyectos.component.ts:865/916/954`, `televenta-quote-new.component.ts:1662`, `offline-status.component.ts:111/167`.
  3. `app-descartar-cambios` (compartido, para ventanas sucias): 7 archivos.
- `<dialog>` nativo: 2 (`comercial/components/buscador-de-producto-conteo.component.ts:119`, `comercial-inventory-count.component.ts:571`). Overlay propio `fixed inset-0`: 3 (layout). `alert()`/`prompt()`: 0.

## 7. Botones

| Sistema | Unidades | Etiquetas |
|---|---:|---:|
| `pButton` (directiva PrimeNG) | 328 | 1,877 |
| `<p-button>` (componente PrimeNG) | 136 | 808 |
| `<button>` crudo (sin `pButton`/`hlmBtn`) | 303 | **1,493**, con **775 juegos de clases distintos** (134 sin clase) |
| `hlmBtn` (spartan, `shared/components/ui/button/hlm-button.directive.ts:34`) | **0** | 0 |
| `.btn-ghost` / `.icon-btn-ghost` (global) | 12 / 11 | — |

- **Severidad, 2 dialectos:** atributo vs clase — `secondary` 711 + 138 por clase, `danger` 91 + 58 por clase; sin severidad 1,523; `contrast` 39; `success` 24; `warn` 3; `info` 2; `primary` 3. Una usa `p-button-warning` (nombre de PrimeNG ≤16, no existe en `@primeuix/styles` → se pinta como primario; inferencia): `comercial-customers.component.ts:935`.
- **Tamaño, 2 dialectos casi empatados:** `size="small"` 924 vs clase `p-button-sm` 890 (por defecto 777; `large` 2).
- **Estilo:** `text` 1,223 · sólido 836 · `outlined` 502 · `text+rounded` 29.
- **Botones primarios sólidos por pantalla ruteada** (bundle, incluye los de los diálogos): 0 → 148 · 1 → 70 · 2 → 44 · 3 → 23 · 4 → 18 · 5 → 11 · **≥6 → 30**. Ejemplo de dos primarios juntos en el mismo pie de ventana: «Listo» y «Recibir» en `finanzas-caja-ventanilla.component.ts:369` y `:372` (el patrón se repite en `:413/:417`, `:446/:449`, `:522/:525`).
- 137 archivos definen su propio CSS de botón (226 nombres; `.act` en 9 archivos, `.btn` en 4).

## 8. Color y tipografía fuera del sistema

- **Tamaño de fuente:** **2,059 declaraciones `font-size` literales** (rem/px/em) en 231 archivos, con **109 valores distintos** (`.72rem` ×205, `.8rem` ×201, `.78rem` ×173, `.82rem` ×168, `.85rem` ×147, `.7rem` ×115, `.74rem` ×85, `.68rem` ×84…), contra **10 tokens definidos** (`tokens.css:82-94`) que se usan 5,726 veces. **≈26 % de las declaraciones de tamaño se saltan la escala.**
- **13 tokens de fuente inexistentes** referenciados 73 veces: `--fs-md` ×37 en **27 archivos** (20 sin respaldo; nunca existió en `tokens.css`, `git log -S` vacío), p. ej. `almacen-ubicaciones.component.ts:575`; `--fs-base` ×8 sin respaldo; `--fs-xl` ×10; `--fs-h4`, `--fs-2xs`.
- Tailwind arbitrario: `text-[10px]` ×88, `text-[11px]` ×58, `text-[9px]` ×29, `text-[8px]` ×4 (22 archivos).
- **Hex:** 1,655 literales en `apps/view/src/app`; 1,148 son respaldo dentro de `var(--x, #hex)` (legítimo), 24 en comentarios, **483 desnudos en 83 archivos** (138 colores distintos). Sólo en `*.component.*`: **320 en 67 componentes** (los demás son tema/preset/impresión: `operations-preset.ts` 35, `chart-theme.ts` 27, `paleta-documento.ts` 23). Top componentes: `compras-catalogo-reporte` 26, `offline-status.component.scss` 26, `almacen-cuadre` 18, `comercial-tickets` 15.
- `rgb()/hsl()` desnudos: 116 en 50 archivos.
- Colores prohibidos por `CLAUDE.md` (`#8b5cf6`, `#2563EB`): 3 en 2 archivos de `view` (`dashboard/live-map/live-map.component.ts:447`, `ventas-detalle.component.css:360`) y 2 de `vendor`.
- **Paleta cruda de Tailwind** (`text-red-500`, `bg-blue-…`): 10 usos en 3 archivos — **casi limpio**; esto sí está consistente. `yellow-NNN`/`orange-NNN` (4 usos en `offline-status`): `tailwind.config.js:67-68` redefine `yellow` y `orange` como cadena, así que esas clases probablemente no se generan (inferencia, no compilado).

## 9. Pills / badges de estado

| Forma | Unidades | Ejemplo |
|---|---:|---|
| `<p-tag>` | **209** (591 etiquetas; 185 pantallas) | `admin/components/persona-acceso.component.ts:248` |
| `.status-chip` (global) | 7 | `contabilidad-listas-sat.component.ts:52` |
| `.comm-pill` (global) | 9 | `comercial-competencia.component.ts:125` |
| `.chip-info/-warn-soft/-brand` (global) | 4 | `comercial-egresos.component.ts:351` |
| `.portal-status-pill` (global de **Storefront**, usada en Operations) | 1 | `comercial-orders.component.ts:218` |
| `<p-chip>` | 3 | `dashboard/captures/captures.component.html:940` |
| `hlmBadge` (spartan) | 1 | `mi-trabajo/mi-trabajo.component.html:907` |
| CSS propio `*pill*|*badge*|*chip*` | **162 archivos**, 389 nombres (con `*tag*`); `.pill` definida en **10 archivos**, `.chip` en 5 | `rh/pages/rh-asistencia.component.ts` |

Por pantalla ruteada: 119 pintan estados con pill propia; **70 mezclan ≥2 formas**.

**El mismo estado, distinto color** (`sev.js`, sólo mapas literales estado→severidad; los dinámicos **NO MEDIDOS**):
- `cancelado/cancelled`: gris (`secondary`) ×11 vs rojo (`danger`) ×8 — `comercial/mkt-acuerdos-ciclo.ts:99` vs `compras-orden-detalle.component.ts:263`.
- `abierto/open`: `info` ×3, `warn` ×2, `danger` ×1 — `compras-orden-detalle.component.ts:263`, `compras-reclamos.component.ts:697`, `almacen-prevencion.component.ts:326`.
- `cerrado`: `secondary` ×5, `success` ×1, `warn` ×1. `pendiente`: `info` ×4 vs `warn` ×2. `rechazado`: `danger` ×6 vs `secondary` ×1. `vencido`: `danger` ×2 vs `warn` ×1.
⚠️ Parte de la diferencia puede ser semántica legítima (un reclamo «abierto» no es una OC «abierta»); lo que se mide es que **el usuario ve el mismo rótulo en colores distintos**.

## 10. `apps/vendor` y `apps/portal`

Ninguna comparte componentes con `view` (hueco declarado en `DESIGN.md`). `vendor`: `<button>` crudo en 32 de 37 unidades, `p-skeleton` 10, `pi-spin` 19, `p-tag` 3. `portal`: su propio vocabulario (`portal-page-head` 4, `portal-empty` 4, `portal-btn-*` 8). Son una cuarta y quinta forma de cada trabajo; no se desglosaron más.

---

## 11. Matriz de las rutas de mayor uso

Rutas resueltas leyendo `apps/view/src/app/app.routes.ts` (todas viven en ese archivo; no hay archivos de rutas por módulo). `/almacen/inventory/existencia` y `/compras/existencia` cargan **el mismo** componente (`app.routes.ts:2260` y `:1582`). `/finanzas/caja-general` carga **dos** componentes según permiso (`canMatch: [trabajaEnVentanilla]`, `app.routes.ts:783` y `:792`). `/finanzas/gastos` es un contenedor de 104 líneas que monta `finanzas-capturar-gasto` / `finanzas-pedir-gasto`; su fila se mide sobre el bundle. El peso de uso (80 % en 30 días) viene del pedido, **no lo medí**.

Columnas medidas sobre el **bundle** (componente + hijos locales); «Líneas» = `.ts` solo / unidad `.ts`+`.html`+`.css` / bundle. «propio: X» = clase del contenedor más cercano al `<h1>` (heurística). «vacío propio» y «propio×n» listan hasta 3 clases inventadas en la pantalla.

| # | Ruta | Componente (bajo `apps/view/src/app/`) | Líneas .ts / unidad ts+html+css / bundle (n comp.) | Encabezado | Tabla | Paginación | Filtros (controles) | Motor de búsqueda | KPI | Vacío | Carga | Diálogos | Estado (pill) | Botones primarios sólidos / `<button>` crudos |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `/projects` | `modules/mi-trabajo/mi-trabajo.component.ts` | 1610 / 4140 / 4386 (2) | propio sin h1 (h2) | sin tabla (listas @for×19) | — | input[search] | NFD propio | — | load-state×3 + vacío propio:mt-vacio-busqueda | — | — | propio×6:mt-grupo-tag,mt-chip,mt-chip-ico | 0 / 5 |
| 2 | `/tienda/arqueo` | `modules/tienda/pages/tienda-arqueo.component.ts` | 2474 / 2475 / 4133 (3) | surf-page-head/h1 +page-tabs (`modules/tienda/pages/tienda-arqueo.component.ts:84`) | p-table×1 + table propia×2 | — | input[search],p-select,p-datepicker | NFD propio | — | load-state×1 + @empty + vacío propio:arq-retiro-vacio,arq-vacio-aviso | pi-spin | p-dialog×1 | p-tag×4 + freshness + propio×3:fx-promo-tag,fx-chip,ac-chip | 3 / 9 |
| 3 | `/finanzas/gastos` | `modules/finanzas/pages/finanzas-gastos.component.ts` | 104 / 105 / 4681 (6) | surf-page-head/h1 (`modules/finanzas/pages/finanzas-capturar-gasto.component.ts:58`) | sin tabla (listas @for×23) | — | segmented,p-select,p-datepicker,p-selectbutton | debounceTime propio | metric-strip×1 | load-state×3 + vacío propio:fs-vacia | pi-spin | p-dialog×3 + confirm(global) + side-peek | p-tag×3 + freshness + propio×2:fs-chip,fs-chip-n | 4 / 18 |
| 4 | `/finanzas/mis-gastos` | `modules/finanzas/pages/finanzas-mis-gastos.component.ts` | 730 / 731 / 2845 (6) | surf-page-head/h1 (`modules/finanzas/pages/finanzas-mis-gastos.component.ts:124`) | p-table×3 | — | p-input-icon-left,input[search],segmented | — | — | load-state×1 + @empty + vacío propio:mg-vacio,bg-vacio | — | p-dialog×2 + side-peek | p-tag×2 + freshness + propio×1:ap-chip | 3 / 10 |
| 5 | `/tienda/etiquetas` | `modules/tienda/pages/tienda-etiquetas.component.ts` | 1622 / 1623 / 3724 (2) | propio: etqp-title/h1 +page-tabs (`modules/tienda/pages/tienda-etiquetas.component.ts:290`) | p-table×1 | — | p-select | — | — | vacío propio:etqp-empty-hit,etqp-empty | — | — | propio×1:etq-oferta-tag | 1 / 0 |
| 6 | `/login` | `modules/auth/login/login.component.ts` | 120 / 508 / 508 (1) | propio sin h1 (h2) | sin tabla | — | — | — | — | — | — | — | — | 0 / 4 |
| 7 | `/tienda/verificador` | `modules/tienda/pages/tienda-verificador.component.ts` | 1565 / 1566 / 1566 (1) | NINGUNO | sin tabla (listas @for×5) | — | p-select | — | — | @empty + vacío propio:vf-hist-vacio | pi-spin | confirm(global) | freshness + propio×1:vf-tag | 2 / 6 |
| 8 | `/telemarketing/cotizaciones/nueva` | `modules/televenta/pages/televenta-quote-new.component.ts` | 2917 / 2918 / 3497 (3) | propio: crumb-sep/h1 (`modules/televenta/pages/televenta-quote-new.component.ts:169`) | p-table×1 | — | p-iconfield,input[search],segmented,p-select,p-datepicker,p-selectbutton | ui-web,.includes propio,debounceTime propio | — | emptymessage + vacío propio:empty-bandeja,empty-icon | pi-spin,texto «Cargando» | confirm() nativo | p-tag×3 + freshness + propio×4:pill-meta,step-tag,step-tag-hint | 5 / 7 |
| 9 | `/compras/entradas` | `modules/compras/pages/compras-entradas-pendientes.component.ts` | 2281 / 2282 / 2282 (1) | surf-page-head/h1 +page-tabs (`modules/compras/pages/compras-entradas-pendientes.component.ts:138`) | table.surf-plain×2 + table propia×1 | propia | segmented,p-select,p-datepicker | debounceTime propio | — | load-state×4 | pi-spin | p-dialog×1 + side-peek | p-tag×1 + freshness | 3 / 18 |
| 10 | `/telemarketing/cotizaciones/:id` | `modules/televenta/pages/televenta-quote-detail.component.ts` | 2657 / 2658 / 3561 (4) | propio: crumb-sep/h1 (`modules/televenta/pages/televenta-quote-detail.component.ts:155`) | p-table×1 | — | input[search],segmented,p-select,p-datepicker | ui-web,.includes propio,debounceTime propio | — | load-state×1 + emptymessage + vacío propio:empty,empty-title | pi-spin,progressSpinner | p-dialog×2 + confirm(global) | p-tag×3 + freshness + propio×8:descargado-tag,pill-meta,unit-badge-mayoreo | 5 / 16 |
| 11 | `/almacen/surtir` | `modules/almacen/pages/almacen-surtir.component.ts` | 2523 / 2524 / 3075 (4) | propio: sr-top-mid/h1 (`modules/almacen/pages/almacen-surtir.component.ts:137`) | sin tabla (listas @for×18) | — | input[search],p-select | ui-web | — | load-state×1 + vacío propio:sr-sec-vacia,sr-vacio | pi-spin,texto «Cargando» | — | p-tag×3 + freshness + propio×8:sr-chip,sr-chip-on,sr-tag-tarde | 5 / 22 |
| 12 | `/telemarketing/documentos` | `modules/comercial/pages/comercial-documentos.component.ts` | 960 / 961 / 1882 (4) | surf-page-head/h1 +page-tabs (`modules/comercial/pages/comercial-documentos.component.ts:66`) | p-table×4 + table propia×2 | paginator | p-iconfield,segmented,p-select,input[date] | — | metric-strip×3 | load-state×3 + emptymessage | texto «Cargando» | p-dialog×1 + side-peek | p-tag×15 + freshness | 2 / 1 |
| 13 | `/almacen/inventory/existencia + /compras/existencia` | `modules/almacen/pages/almacen-existencia.component.ts` | 1053 / 1054 / 1054 (1) | propio: ex-title/h1 (`modules/almacen/pages/almacen-existencia.component.ts:58`) | p-table×1 + table propia×2 | p-paginator,virtualScroll | p-iconfield,p-select | debounceTime propio | metric-strip×1 | emptymessage + vacío propio:ex-empty | texto «Cargando»,p-table[loading] | side-peek | p-tag×1 + freshness | 0 / 5 |
| 14 | `/almacen/pedidos/revision` | `modules/almacen/pages/almacen-revision-preventa.component.ts` | 1341 / 1342 / 1689 (2) | propio: rv-top-mid/h1 (`modules/almacen/pages/almacen-revision-preventa.component.ts:108`) | sin tabla (listas @for×15) | propia | segmented,p-datepicker | ui-web | metric-strip×1 | load-state×3 | pi-spin | p-confirmDialog(local) | freshness + propio×4:rv-chip,rv-chip-warn,rv-chip-nota | 0 / 28 |
| 15 | `/compras/pedido` | `modules/compras/pages/compras-pedido-real.component.ts` | 6720 / 6721 / 8009 (5) | surf-page-head/h1 (`modules/compras/pages/compras-pedido-real.component.ts:189`) | p-table×10 + table propia×9 | paginator,p-paginator,virtualScroll | p-iconfield,segmented,p-select | — | metric-strip×4 + propio:ng-cifras | load-state×5 + emptymessage + @empty + vacío propio:pr-dx-c-tra-vacia,pr-empty | pi-spin,texto «Cargando»,p-table[loading] | p-dialog×3 + p-confirmDialog(local) + side-peek + p-popover | p-tag×11 + freshness + propio×6:pr-chip,pr-cov-tag,pr-ent-chip | 6 / 59 |
| 16 | `/finanzas/calendario-pagos` | `modules/finanzas/pages/finanzas-calendario-pagos.component.ts` | 6839 / 6840 / 8703 (6) | propio: ?/h1 +page-tabs (`modules/finanzas/pages/finanzas-calendario-pagos.component.ts:230`) | p-table×3 + table propia×2 | — | input[search],segmented,p-select,p-datepicker,input[date] | ui-web | metric-strip×1 | load-state×5 + emptymessage + @empty + vacío propio:cal-empty | pi-spin | p-dialog×13 + side-peek | p-tag×6 + propio×3:pl-chip,pl-chip-sub,pl-tag | 11 / 44 |
| 17 | `/tienda/live` | `modules/tienda/pages/tienda-live.component.ts` | 374 / 458 / 633 (2) | surf-page-head/h1 (`modules/tienda/pages/tienda-live.component.ts:61`) | sin tabla (listas @for×11) | — | p-select | — | metric-card + propio:tda-kpis-mc | vacío propio:tda-empty | — | — | — | 0 / 2 |
| 18 | `/compras/oc-abiertas` | `modules/compras/pages/compras-oc-abiertas.component.ts` | 1558 / 1559 / 2422 (3) | surf-page-head/h1 +page-tabs (`modules/compras/pages/compras-oc-abiertas.component.ts:73`) | p-table×1 + table propia×2 | — | input[search],p-select,p-datepicker | — | — | load-state×1 + emptymessage + comm-empty + vacío propio:oa-empty-t,oa-empty-s | pi-spin,p-table[loading] | p-dialog×4 + side-peek | propio×1:oa-seg-chip | 6 / 8 |
| 19 | `/telemarketing/cotizaciones` | `modules/televenta/pages/televenta-quotes.component.ts` | 459 / 460 / 460 (1) | propio: head-row/h1 (`modules/televenta/pages/televenta-quotes.component.ts:86`) | p-table×1 | — | input[search] | — | propio:kpis,kpi,kpi-label | vacío propio:empty,empty-title | progressSpinner | — | p-tag×1 + propio×1:chip | 1 / 1 |
| 20 | `/finanzas/egresos` | `modules/comercial/pages/comercial-egresos.component.ts` | 695 / 696 / 696 (1) | surf-page-head/h1 +page-tabs (`modules/comercial/pages/comercial-egresos.component.ts:67`) | p-table×3 | — | segmented,p-select,p-datepicker | — | metric-strip×1 | load-state×1 + emptymessage + vacío propio:ex-empty | texto «Cargando» | — | freshness | 0 / 1 |
| 21 | `/finanzas/bancos` | `modules/finanzas/pages/finanzas-bancos.component.ts` | 1310 / 1311 / 7486 (16) | surf-page-head/h1 +page-tabs (`modules/finanzas/pages/finanzas-bancos.component.ts:115`) | p-table×19 + table.surf-plain×4 + table propia×11 | — | p-iconfield,input[search],segmented,p-select | shared/util multitoken,.includes propio | metric-strip×11 + propio:fb-ie-cifra,tw-chq-kpis,tw-chq-kpi | load-state×14 + emptymessage + vacío propio:surf-empty,tw-empty | pi-spin,texto «Cargando» | p-dialog×4 + p-confirmDialog(local) + side-peek | p-tag×1 + freshness + propio×10:fb-bad-badge,fb-kve-tag,fb-bal-badge | 6 / 57 |
| 22 | `/servicio/solicitudes` | `modules/servicio/pages/servicio-solicitudes.component.ts` | 699 / 700 / 1861 (4) | propio: ss-head/h1 (`modules/servicio/pages/servicio-solicitudes.component.ts:50`) | sin tabla (listas @for×14) | — | input[search],p-select | — | — | @empty + vacío propio:ss-empty | texto «Cargando» | p-dialog×1 | p-tag×1 + propio×1:ss-chip | 14 / 3 |
| 23 | `/finanzas/caja-general (ventanilla)` | `modules/finanzas/pages/caja-general/finanzas-caja-ventanilla.component.ts` | 1365 / 1366 / 2132 (4) | propio: vt-barra/h1 +page-tabs (`modules/finanzas/pages/caja-general/finanzas-caja-ventanilla.component.ts:92`) | p-table×5 | — | segmented | — | metric-strip×1 | load-state×2 + @empty | — | p-dialog×11 | p-tag×2 + freshness + propio×2:vt-chip,vt-chip--codigo | 24 / 0 |
| 24 | `/finanzas/caja-general (captura)` | `modules/finanzas/pages/caja-general/finanzas-caja-general.component.ts` | 9976 / 9977 / 13421 (10) | propio: cg-bar-id/h1 +page-tabs (`modules/finanzas/pages/caja-general/finanzas-caja-general.component.ts:1248`) | p-table×24 + table.surf-plain×2 | — | input[search],segmented,p-select,p-datepicker | ui-web | metric-strip×5 + propio:cg-kpi-h,cg-kpis-libro,cg-kpis-cola | load-state×9 + emptymessage + @empty + vacío propio:cg-t-vacia,fin-empty | — | p-dialog×10 + side-peek | p-tag×17 + freshness + propio×3:cg-hist-tag,cg-motivo-tag,cg-caos-tag | 21 / 6 |

**Lectura de la matriz (24 filas = 23 rutas, caja-general en sus dos componentes):**
- Encabezado: **10 de 24** usan `surf-page-head`; las otras 14 lo resuelven con **12 estructuras propias distintas** (`crumb-sep`, `sr-top-mid`, `rv-top-mid`, `ex-head`, `section-header/head-row`, `ss-head`, `vt-barra`, `cg-bar`, `etqp-title`, un `h1` sólo para lector de pantalla, `h2` en lugar de `h1` en `/projects` y `/login`, ninguno). `/tienda/verificador` no tiene ni `h1` ni `h2` ni `<header>`.
- Tabla: 15 usan `p-table`, 8 además o en su lugar `<table>` propia, 8 no tienen tabla (listas con `@for`).
- KPI: 10 con `metric-strip`, 5 con KPI propio, 12 sin cifras de cabecera.
- Vacío: **19 de 24** inventan al menos una clase de vacío propia; 16 usan `app-load-state`.
- Estado: **18 de 24** inventan pills propias; 16 usan `p-tag`; la mayoría usa las dos.
- Botones: **16 de 24** tienen ≥2 primarios sólidos en su bundle (incluye diálogos) y **7** tienen ≥6 (ventanilla 24, caja-general 21, servicio-solicitudes 14, calendario 11).
- Tamaño: las **tres pantallas más grandes de toda la app** están en esta lista — `finanzas-caja-general.component.ts` **9,976** líneas, `finanzas-calendario-pagos.component.ts` **6,839**, `compras-pedido-real.component.ts` **6,720** (sus bundles: 13,421 / 8,703 / 8,009). 12 de las 24 pasan de 1,500 líneas en un solo `.ts`.
- Fuentes (sólo el componente raíz, `fstop.js`): `/tienda/arqueo` 58 `font-size` literales con **17 tamaños distintos** (y 20 con token); `/compras/oc-abiertas` 37 literales / 13 tamaños; `/finanzas/egresos` 13 literales / 10 tamaños y **0** con token; `/almacen/inventory/existencia` 13 / 7. En cambio `/compras/pedido`, `/finanzas/calendario-pagos`, `/almacen/surtir`, ambas caja-general y `/servicio/solicitudes` están en 0–2 literales.
- Color: las 24 están casi limpias de hex desnudo (máximo `/tienda/etiquetas` 12, caja-general captura 8; el resto 0–3). El desorden de color de la app **no** está en las pantallas más usadas; el de tipografía y de piezas, sí.

---

## 12. Lo que NO se midió (declarado, no es cero)

- **Nada se vio renderizado.** Efectos visuales (p. ej. el ícono de búsqueda de `/finanzas/mis-gastos` sin CSS, `p-button-warning`, `yellow-NNN`) son **inferencia de código**, «sin validación visual».
- Si las 291 `p-table` sin `emptymessage` quedan cubiertas por un `app-load-state` envolvente: **NO MEDIDO** por tabla.
- Cuántos de los 46 archivos con `ILIKE` sin `applySmartSearch` son búsquedas de usuario: **NO MEDIDO**.
- Mapas estado→severidad dinámicos (por función o por API): **NO MEDIDOS**; sólo los literales.
- Espaciado, padding, radios, alturas de fila y anchos: **NO MEDIDOS** en esta pasada.
- Peso por uso de cada variante: **NO MEDIDO** (el 80 % de uso de las 24 rutas viene del pedido).
- `apps/vendor` y `apps/portal`: sólo conteo por patrón, sin matriz.
- La clase del contenedor del `h1` es heurística (§1); «59 contenedores» es cota.
- Los conteos por «unidad» unen `.ts` + `.html` + `.css` de un mismo componente; los conteos de «pantalla ruteada» usan el bundle (componente + hijos locales, 3 niveles), por eso un hijo compartido entre dos pantallas cuenta en las dos.

## 13. Las cifras más fuertes (para el PM)

1. **1,493 botones crudos con 775 juegos de clases distintos** (303 archivos), además de `pButton` y `<p-button>`; el sistema spartan `hlmBtn` tiene 0 usos. 126 pantallas tienen ≥2 primarios sólidos; 30 tienen ≥6.
2. **210 archivos inventan su propio estado vacío** (240 nombres; `.empty` redefinida en 10 archivos, `.surf-empty` en 4 sin existir en el sistema) junto a `app-load-state` (202) y `.comm-empty` (51). 203 de 344 pantallas mezclan ≥2 formas.
3. **162 archivos inventan su propia pill de estado** (389 nombres; `.pill` en 10 archivos) junto a `p-tag` (209) y 6 clases globales; «cancelado» sale gris en 11 mapas y rojo en 8.
4. **109 tamaños de fuente literales** (2,059 declaraciones, ≈26 % del total) contra 10 tokens; `--fs-md`, que no existe, se usa 37 veces en 27 archivos.
5. **103 de 344 pantallas no usan el encabezado canónico** y lo arman con ~59 contenedores distintos; de las que sí, **30 redefinen `.surf-page-head`** localmente (9 variantes). En las 24 rutas más usadas, sólo **10** lo usan.
6. **Tablas: 18 combinaciones de clases** sobre 567 `p-table`; la canónica en sólo **22 (3.9 %)**; **246 de 293 `<table>` crudas (84 %)** fuera de la base.
7. **Búsqueda: 4 motores en cliente**, dos de ellos compartidos y con **el mismo nombre de función y regla distinta** (`normalizarBusqueda`).
8. **«¿Descartar cambios?» con 3 caras:** `window.confirm` nativo (guard en 8 rutas, incluidas `/compras/pedido`, `/compras/entradas`, `/tienda/arqueo`), `app-descartar-cambios` y `p-confirmDialog` (uno global + 56 locales).
