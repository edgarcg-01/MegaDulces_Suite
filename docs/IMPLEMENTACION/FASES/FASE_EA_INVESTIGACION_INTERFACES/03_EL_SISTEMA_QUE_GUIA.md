# Investigación 3 — ¿Qué le falta al SISTEMA que guía la generación de interfaces?

**Fecha:** 2026-12-07 · **Repo:** `c:\Users\Sistemas\CascadeProjects\Trade_marketing` (rama `main`, árbol compartido)
**Nivel de evidencia:** C (fuente) + historia de git. **Sin pantalla viva y sin producción**: nada de lo visual
está medido en píxeles; lo que depende de verlo se marca NO MEDIDO.
**Advertencia del árbol:** `.github/workflows/ci.yml` (+143 líneas) y `scripts/compuertas.js` (+14) tienen cambios
sin commitear de otra sesión. Donde importa, se cita `HEAD`.
**Instrumentos** (scripts temporales de la sesión del 2026-12-07, no versionados; sólo lectura): `secciones.js` (KB por sección), `adopcion.js` (piezas
canónicas por página), `dialectos.js` (variantes de botón/vacío/encabezado), `texto-ui.js` (texto visible de las
plantillas), `retrabajo.js` (asuntos de commit), `nuevas.js` (páginas antes/después de la compuerta),
`fases-0b.js` (las cinco preguntas en docs de fase), `narrativa.js` (relato contra regla).

---

## 0. Resumen — los huecos, ordenados por cuánto explican los síntomas

Síntomas: **(I)** inconsistencia entre módulos · **(G)** diseño genérico · **(T)** textos sin sentido · **(M)** información de más.

| # | Hueco del sistema | Explica | Evidencia principal |
|---|---|---|---|
| 1 | **No existe «así se ve bien» ejecutable**: ni plantillas de página ni pantallas de referencia por tipo. Cada página se arma a mano y el sistema prohíbe copiar a la vecina | I, G | 0 componentes Angular en `libs/` (`libs/ui-web/src/index.ts:10`); página mediana de 493 líneas, 65 de más de 1,000; **210 clases distintas de botón**, 188 archivos con su propio `*-empty`, 365 con su propio `*-head`; tablas en dos dialectos (144 archivos `p-datatable-sm` contra 117 `surf-table--plain`, sólo 9 con ambos) |
| 2 | **Nadie ve la pantalla antes de darla por buena.** La regla 3 impide servir la app en local, no hay entorno de revisión, el e2e no corre en CI y no compara capturas | I, G, T, M (todo llega al usuario) | 14 suites e2e, ~21 rutas de 355 páginas, 0 `toHaveScreenshot`, 0 en CI; DoD de 7 sin paso visual (`docs/METODO_DE_TRABAJO.md:232-246`); «Ninguna pantalla del 13+13 se ha visto viva» (`FASE_EA…:18`) |
| 3 | **No hay contrato de TEXTO** (voz, longitud, vocabulario del usuario), y varias reglas premian EXPLICAR | T, M | 228 fragmentos de ≥30 palabras en 146 archivos; jerga interna en texto visible (ODS 17, columnas/tablas de Kepler 9, `esquema.tabla` 5, ADR 4); voseo 61 con su compuerta desconectada; diccionario de ayuda de 324 KB; la preferencia «botones sin párrafos» vive sólo en la memoria privada de una máquina |
| 4 | **La decisión de diseño no tiene paso ni dueño antes de generar**: las cinco preguntas de §0b casi nunca se escriben | M, G | 9 de 282 docs de fase las traen (3 %); 7 de 104 desde que existen; 40 de 936 commits de UI las mencionan |
| 5 | **Las compuertas miden PRESENCIA de piezas y empujan la misma receta a toda pantalla** | G, M | desde que `check:pantalla` frena el push, las páginas nuevas traen KPI-strip 89 %, `load-state` 97 %, píldora de frescura 93 % (antes 44/28/25 %) |
| 6 | **La guía es enorme, mitad relato y se contradice** | I | 164–215 KB obligatorios contra el umbral de 40 KB que el propio `CLAUDE.md` fija; 24–45 % es relato de incidentes; 17 contradicciones (§1.3); el bloque de diseño de `CLAUDE.md` —el único que llega a toda sesión— tiene 5 datos caducos |
| 7 | **La base de componentes está en el limbo** (PrimeNG sin licencia decidida, 9 de 10 decisiones de diseño abiertas, vendor y portal sin piezas compartidas, guía distinta por máquina) | I | `DESIGN.md:70`, `DESIGN.md:1506-1580`, `.claude/skills/diseno/SKILL.md:413`; `modern-web-guidance` sin versionar |

---

## 1. Qué recibe de verdad una sesión que genera una pantalla

### 1.1 Lo que se le manda leer

| Pieza | KB | Por qué es obligatoria |
|---|---:|---|
| `CLAUDE.md` del proyecto | 43.8 | se carga sola en toda sesión |
| `.claude/skills/diseno/SKILL.md` | 39.7 | «OBLIGATORIO antes de crear o editar cualquier archivo frontend» (frontmatter, línea 3) |
| `docs/ESTANDAR_DE_INTERFACES.md` | 22.8 | «Arriba de todo esto» (`diseno/SKILL.md:8`) |
| `DESIGN.md` §Checklist pre-vuelo (líneas 51–165) | 19.0 | «se lee esta sección + tokens.css. No es opcional» (`DESIGN.md:56`) |
| `libs/design-tokens/tokens.css` | 39.0 | idem |
| **Subtotal obligatorio por texto** | **164.3** | |
| `auditoria-diseno/VALORES.md` | 29.7 | paso 11 de §0a: «criterios de aceptación de VALORES.md» (`diseno/SKILL.md:65`) |
| `diseno/EJEMPLO_CALENDARIO_PAGOS.md` | 21.0 | «⭐ El ejemplo resuelto» (`diseno/SKILL.md:68`) |
| **Total con los dos que manda el método** | **~215** | + el doc de fase (mediana 23.8 KB; 99 de 303 pasan de 40 KB; el más grande 356 KB) |

- **Qué parte de `DESIGN.md` manda leer la skill:** ninguna en concreto. La skill dice que `DESIGN.md` «es la fuente
  operativa y es binding» (`diseno/SKILL.md:14`) y lo cita por secciones con **números de línea caducos**: §Q en
  `DESIGN.md:1428` (`diseno/SKILL.md:215`; hoy está en 1360), §Ing.UI 1 en `:1068` (hoy 1028), §10 en `:1318` (hoy
  1250), §Plataforma `:1137` (hoy 1097), §IA `:1282` (hoy 1214), §PWA `:1520` (hoy 1452), §Safe-area `:1546` (hoy
  1478). `auditoria-diseno/SKILL.md:93-94` dice que `DESIGN.md` tiene «1,767 líneas» y su mapa está «en la línea 70»:
  hoy son 1,705 y el mapa está en la 26. Todos los punteros se corrieron ~68 líneas.
- **¿Cabe?** Cada pieza suelta casi cabe (la skill `diseno`, con 39.7 KB, queda en el borde). **Juntas son 4–5 veces el
  umbral de 40 KB** que `CLAUDE.md` declara («los documentos de 40 KB para arriba NO caben en una ventana»). En
  tokens: ≈ 45–60 mil, **estimado, NO MEDIDO con tokenizador**. `DESIGN.md` entero pesa 256 KB; su sección Operations
  sola, 43.7 KB; su Decisions Log, 48.8 KB.
- **Cuánto es relato y cuánto regla** (proxy: líneas en cita `>` o con fecha / «Costó» / «Medido»): skill `diseno`
  24 %, estándar 39 %, pre-vuelo 42 %, `DESIGN.md` entero 45 %. Es un proxy grueso, pero dice que casi la mitad de lo
  que se lee es la historia de por qué existe una regla, no la regla.
- **Además, por máquina:** `modern-web-guidance` se describe como «MANDATORY: Execute FIRST for all HTML/CSS» y **no
  está versionada** (sin `git ls-files`; 4 commits en 90 días dicen haberla usado). En `~/.claude/skills` de esta
  máquina viven `design-consultation`, `design-html`, `design-review`, `design-shotgun` y `plan-design-review` (gstack);
  `diseno/SKILL.md:21-24` declara que gana sobre `high-end-visual-design`, `design-taste-frontend`, `minimalist-ui`,
  `brandkit` y `emil-design-eng`, **que ya no están instaladas**, y no nombra a las que sí. Y 644 memorias privadas
  (208 hablan de interfaz/pantalla/diseño) sólo existen en esta máquina. Dos devs con la misma skill reciben guías
  distintas.

### 1.2 Lo que la sesión NO recibe

- Ninguna plantilla de página, ninguna pantalla de referencia por tipo, ninguna captura (§2, §3).
- Ningún contrato de texto: ni voz, ni longitud, ni vocabulario prohibido (§4.2).
- Ninguna lista de «lo que esta pantalla decide»: el método lo pide (§0a/§0b) pero no hay plantilla que lo
  recoja ni compuerta que lo exija (§7).

### 1.3 Contradicciones entre las fuentes (cada una con sus dos citas)

`auditoria-diseno/VALORES.md:303-321` ya lista 12 contradicciones detectadas el 2026-11-04 y dice: «Ninguna se
resolvió todavía». Siguen así. Las que encontré, incluidas las de esa tabla que verifiqué:

| # | Tema | Una fuente dice | La otra dice |
|---|---|---|---|
| C1 | Fuente del Storefront | `CLAUDE.md:259`: «Fraunces editorial + Hanken Grotesk + Geist Mono» | `DESIGN.md:72`: «display Poppins solo en Storefront. Nunca Fraunces (retirada)»; `tokens.css:60` «Fraunces quedó RETIRADA (2026-06-24)» |
| C2 | Paleta neutral | `CLAUDE.md:262`: «paleta Stone» | `DESIGN.md:553`: «UNA sola familia: Zinc de PrimeNG Aura (decisión 2026-09-14)» |
| C3 | Oscuro | `CLAUDE.md:262`: «zinc `#111111` en Operations / espresso `#16130F` en Storefront» | `tokens.css:418` `--layout-bg: #09090B`; `tokens.css:650-653` «era espresso (#16130F). Se retiró entero» (= VALORES §17 #1 y #2) |
| C4 | Estado de la migración | `CLAUDE.md:262`: «Migración Operations de `tokens.css`: pendiente de aprobación» | `DESIGN.md:11`: «ya está aplicada … la nota histórica "pendiente de aprobación" quedó vieja» |
| C5 | Color de acción en lo seleccionado | `DESIGN.md:18` y `:74`, `diseno/SKILL.md:156`: `--action` «sólo en CTA / activo / **seleccionado** / foco» | `ESTANDAR:244`: `--action` «**nunca** para lo elegido, lo marcado, el día de hoy, un paso»; `:248` «Lo elegido, con el color del texto» |
| C6 | Tono de «bien» / «falta» | `DESIGN.md:18`: semánticos ok/warn/bad en badges; `DESIGN.md:74` y `diseno/SKILL.md:409` «Estado: `p-tag [severity]`» | `ESTANDAR:247-248`: «"Bien" y "falta" no llevan tono … no con ámbar» (= VALORES §17 #10) |
| C7 | Tabla cruda | `diseno/SKILL.md:165-167`: `<table>` crudo donde va `p-table` → «ése es el hallazgo principal, y se reconstruye» | `diseno/SKILL.md:410`: «La tabla cruda es legítima (PrimeNG v22 quedó bajo licencia)» — **la misma skill** |
| C8 | Cómo se estila la tabla | `DESIGN.md:836`: «`p-table` con `styleClass="p-datatable-sm"`» | `diseno/SKILL.md:408`: `class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first"`. En el código: 144 archivos usan la primera, 117 la segunda, 9 ambas |
| C9 | PrimeNG o nativo | `DESIGN.md:69`: «Lo que PrimeNG cubra, con PrimeNG» | `DESIGN.md:70`: «no crecer la dependencia sin necesidad (si nativo lo cubre, nativo)»; `check-pantalla.js:92-95` marca falla toda rejilla fuera de `p-table` |
| C10 | Compilar para verificar | `DESIGN.md:94` (pre-vuelo 12): «Build prod `nx build <p>`»; `.github/pull_request_template.md:39`: «El build de las 4 apps pasa (`nx run-many -t build …`)» | `CLAUDE.md` regla 3: «Compilar o levantar el backend en local … Compila el CI». `DESIGN.md:95` lo declara «Conflicto … no resuelto» |
| C11 | Ver la pantalla | `ONBOARDING.md:342` (punto 17): «La regla del proyecto prohíbe levantar la app en local, así que un cambio de CSS/maquetación llega sin validación visual» | `ONBOARDING.md:430` (punto 54): «Una pantalla no está lista hasta verla en un navegador real … `localhost:4200`»; `auditoria-diseno/SKILL.md:56`: «pedí que levanten la API» |
| C12 | Si `check:pantalla` corre | `DESIGN.md:110`: «Nadie la corre … no en `compuertas.js` ni en `ci.yml`» (2026-10-13) | `diseno/SKILL.md:451`: «entró al push el 2026-10-19»; `compuertas.js:235` `push: true` |
| C13 | Cuántas compuertas | `DESIGN.md:116`: «son once»; `diseno/SKILL.md:434`: «32 compuertas, 21 en el push» y «Las doce» (`:447`) | `scripts/compuertas.js`: 47 registradas, 35 en el push (medido hoy) |
| C14 | Cifra que cuenta al entrar | `DESIGN.md:84`/`:410`: `MetricStrip` «cifra mono con count-up» | `ESTANDAR:184`: «la tira nace con su valor final (`instant`)» (= VALORES §17 #6) |
| C15 | Alto de fila en táctil | `DESIGN.md:836`: «row 40px desktop / 56px mobile» | `tokens.css` `@media (pointer: coarse)` 44/48; `diseno/SKILL.md` §3e «Filas y objetivos a 44 px» (= VALORES §17 #4) |
| C16 | Densidad de `apps/vendor` | `DESIGN.md:65` y `:357`, `diseno/SKILL.md:150`: vendor = Operations, «densidad compacta» | `tokens.css:606`: `--row-h-xl: 64px; /* comfortable: Storefront lista / vendor */`; `DESIGN.md` D-6 «`apps/vendor` es un tercer régimen y la tabla dice que no» (abierta) |
| C17 | Jerga del motor | `DESIGN.md:1340` (O.4): términos «que inventó el motor, no el negocio» se quedan y van al diccionario; `check-pantalla.js:85-89` regla P pide `<app-context-help>` | `ESTANDAR:232`: «Se nombran las cosas como las nombra quien las usa» |
| — | Paginar | `ESTANDAR:322` y `DESIGN.md:1260`: «tabla = Excel … paginación abajo» | `ESTANDAR:303`: «Paginar … Mueve el problema a la página 2. Y si la lista se topa, *miente*» (tensión, no contradicción estricta: depende del caso y no se dice cuál) |

Las otras de VALORES §17 (token del anillo de foco, `--warn-fg`, morado de avatar, `--c-accent`, botón de IA del
portal, ancho del panel lateral, interlineado) no las re-verifiqué: se toman de `VALORES.md:309-321`.

⭐ **La más cara es la del bloque de `CLAUDE.md` (C1–C4):** es el único texto de diseño que llega a **toda** sesión,
haya cargado la skill o no, y cuatro de sus seis datos de estilo están retirados desde hace 2–5 meses.

---

## 2. Ejemplos positivos — ¿hay un «así se hace» por tipo de pantalla?

**No.** Lo que existe:

| Tipo | Referencia que da el sistema | Estado |
|---|---|---|
| Lista + detalle | `DESIGN.md:834`: «patrón implementado en `/dashboard/routes` 2026-06-08 — referencia» | una línea de junio; la ruta hoy carga `routes-analysis.component` (`app.routes.ts:169`); nadie la re-verificó |
| Captura en teléfono | — | sólo reglas M.1–M.8 en prosa (`diseno/SKILL.md` §3e) |
| Tablero | — | reglas §Q y §G en prosa |
| Formulario | — | DESIGN declara el hueco: «formulario/campo» sin componente (`DESIGN.md:428`) |
| Bandeja de pendientes | — | reglas O.3 en prosa |
| Análisis previo | `diseno/EJEMPLO_CALENDARIO_PAGOS.md` (21 KB) | es un **análisis**, no una pantalla: «Sin pantalla viva … la maqueta es una propuesta, no una captura» (líneas 13–15). La pantalla de ese ejemplo, `finanzas-calendario-pagos.component.ts`, mide **6,839 líneas** y recibió **80 commits desde el 2026-11-04** (141 en 90 días) |

- **El sistema prohíbe copiar a la vecina** («No abras el archivo vecino para "ser consistente"», `diseno/SKILL.md:104`)
  y **no ofrece qué copiar en su lugar**. «Cero hits en todo = no es referencia, es deuda» (`:118`) dice cuál NO
  es referencia, nunca cuál sí.
- **Cero capturas** en `docs/` (`find docs -name '*.png'…` = 0). La única maqueta visual que cita `DESIGN.md:770`
  vive fuera del repo, en `~/.gstack/projects/…/mercado-preview.html` (sólo en una máquina).
- La documentación es **casi toda de lo que salió mal**: cada regla viene con su «Costó» (24–45 % del texto, §1.1).
  Es memoria de errores, no repertorio de aciertos.

---

## 3. Arquetipos y plantillas de página

**No hay componente de página.** La estructura (encabezado, filtros, tabla, detalle, estados) se escribe a mano en
cada pantalla.

- **`libs/ui-web` no hospeda componentes:** «el repo **no tiene ninguna librería que hospede componentes de Angular**
  (medido: cero `@Component` en `libs/`) y `ui-web` está tagueada `type:util`» (`libs/ui-web/src/index.ts:8-11`).
  Exporta 27 cosas, todas lógica: búsqueda, teclado, firma, QR, presentaciones de mercancía, etiquetas. Importada
  desde 84 archivos de `view`, 12 de `vendor`, 1 de `portal`; lo más usado: `coincideBusqueda` (34),
  `filtrarPorBusqueda` (30). Aporta además 4 hojas CSS a las 3 apps (`dense-table`, `forced-colors`, `print`,
  `number-input`).
- **Las piezas compartidas viven dentro de `apps/view`** (`shared/components/`, 27 entradas: `metric-strip`,
  `load-state`, `freshness-pill`, `side-peek`, `segmented`, `page-tabs`…). `vendor` y `portal` no pueden importarlas:
  «`apps/portal` y `apps/vendor` tienen **0 componentes compartidos**» (`diseno/SKILL.md:413`). Medido hoy: 0 % de
  adopción de cualquier pieza canónica en sus 37 y 25 componentes.
- **El «esqueleto» es CSS global**: `.surf-page`, `.surf-page-head` (`apps/view/src/styles.css:2748-2782`, archivo de
  3,498 líneas). No fija qué va dentro.
- **Huecos que el propio `DESIGN.md:428` declara**: formulario/campo, tabla, estado vacío genérico, badge/pill,
  stepper, buscador. `TabShell` existe con 0 usos (`DESIGN.md:424`). Las directivas `hlm*` (spartan): `hlmBtn` 0
  usos, `hlmBadge` 1.

**Adopción en las 355 páginas de `apps/view`** (componentes bajo `/pages/`, `.ts`+`.html`):

| Pieza | Páginas | % |
|---|---:|---:|
| `surf-page` / `surf-page-head` | 243 / 232 | 68 / 65 |
| `p-table` | 240 | 68 |
| `<table>` crudo | 94 | 26 |
| `app-metric-strip` | 183 | 52 |
| `app-load-state` | 168 | 47 |
| `app-freshness-pill` | 157 | 44 |
| `app-context-help` | 110 | 31 |
| `app-side-peek` | 73 | 21 |
| ninguna pieza canónica | 33 | 9 |

Tamaño de página: mediana **493 líneas**, p90 1,464, **65 de más de 1,000** y 15 de más de 2,000; la mayor, 9,977.

**Dialectos que nacen por no haber plantilla** (`apps/view`, archivos `.ts`/`.html`):
- Botones: **210 clases distintas** que contienen `btn|button|cta` (`sp-btn`, `lv-btn`, `rv-btn`, `cm-btn`,
  `pg-saldada-btn`, `ck-btn`…), además de `p-button` (136 archivos) y `pButton` (328).
- Vacío: `app-load-state` en 202 archivos, pero **188 archivos con su propia clase `*-empty`** y 51 con `comm-empty`.
- Encabezado: `surf-page-head` en 246 archivos, **365 con su propia clase `*-head`/`*-header`**.
- Tabla: 144 `p-datatable-sm` contra 117 `surf-table--plain` (C8).

---

## 4. Compuertas de UI

### 4.1 Qué ve cada una (leído de su script)

| Compuerta | Qué verifica de verdad | Qué NO puede ver | Dónde corre |
|---|---|---|---|
| `check:pantalla` (`scripts/check-pantalla.js:67-130`) | **presencia** por página de `apps/view`: `<app-metric-strip\|card>` (Q.1), `<app-load-state>` (§2), `<app-freshness-pill>` si hay `signal<`/`subscribe` (§9), `p-table` si hay `<table>` (O.4), `pSelectableRow` (D.7), sin `.toLowerCase().includes(`, `tablist` con `tabpanel`; avisos: `context-help` si aparecen palabras como «veredicto», `@container`, `title` fijo de ≥20 caracteres | si la pantalla se entiende, la jerarquía, si el KPI hace falta, el texto; `vendor` y `portal`; diálogos y paneles fuera de `/pages/` (`diseno/SKILL.md:457-466`) | **push** (local, sólo fallas NUEVAS fuera del sello). **No en CI** |
| `check:tokens` | `var(--x)` sin definir | si el token es el correcto para el rol | push + CI (`verify`) |
| `check:estilos` | `font-size` fuera de `--fs-*`, hex crudo, breakpoint en px, `outline:none` sin anillo (trinquete) | jerarquía (Q.5), contraste, si 41 atenuados contra 5 enfatizados | push + CI |
| `check:motion` | duración >350 ms en Operations, en ms y en s | si la animación dice algo | push + CI |
| `check:templates` | un comentario que cierra el template/CSS/HTML | nada de diseño | push + CI |
| `check:templates-types` | tipos dentro de la plantilla | nada de diseño | CI |
| `check:tables` | tabla con `min-width` ≥48rem declara `.dt-stack`/`.dt-matrix-ok` y `.dt-scope` | cómo se ve a 390 px | push + CI |
| `check:teclado` | `p-table` con `selectionMode` sin `pSelectableRow` (por archivo) | una segunda tabla del archivo; si se opera sin mouse | push |
| `check:busqueda` | `.toLowerCase().includes(` | filtrar en cliente una lista paginada | push |
| `check:cifra` | llamada con `limit` sin mandarlo y sin mirar `has_more` | listas que se topan por otro camino | push |
| `check:montos` | `<th>`/KPI de dinero sin «IVA/impuestos/a precio» (heurística de texto) | si la base dicha es la verdadera | push |
| `check:unidades` | `<th>`/KPI de cantidad sin unidad (heurística de texto) | si la unidad dicha es la verdadera | push |
| `sin emojis` | emoji en el texto de `template:` | todo lo demás del texto | push |
| `sidebar-tabs` | toda pestaña tiene entrada en el sidebar | si el nombre se entiende | push |
| `cascada` | `::ng-deep` / `!important` no crecen | — | push |
| `check-voseo.js` | «vos» en texto visible | — | **desconectada**: no está en `package.json`, ni en `compuertas.js`, ni en CI. Corrida hoy: **61 usos** |
| `check-sucursal-pipe.js` | código de sucursal crudo | — | **desconectada** (`VALORES.md:216`, `:330`) |

### 4.2 ¿Alguna mira el TEXTO que ve el usuario?

Sólo en cuatro puntas estrechas: emojis, si un monto dice su base, si una cantidad dice su unidad, y un aviso por
`title` largo. **Ninguna mira jerga, párrafos, longitud, tuteo (la que existe está desconectada), códigos internos ni
si el mismo dato se repite.** Medición propia del texto visible de las 610 plantillas de `apps/view`
(`texto-ui.js`; control: la primera versión del extractor tragaba código de `compras-calendario` y daba 32 códigos
de tracker; corregido el extractor, 0):

- **228 fragmentos de ≥30 palabras** (párrafos) en **146 archivos**; 15 de ≥60. Ej.: «Fechas registradas en el andén
  y en la revisión de caducidades. Kepler no descuenta por lote al vender: lo registrado se topa con la existencia de
  hoy…» (`producto-flujo-panel`).
- **Jerga del sistema en pantalla**: «ODS» 17 veces («existencia y costo en vivo (derivado del ODS)»), tablas o
  columnas de Kepler 9 («kdik.c16», «Pago (c84)», «casó kdm1»), `esquema.tabla` 5 («Sin pólizas
  (analytics.gl_polizas vacío para este filtro). Corre los importers PV.1.»), ADR 4 («por ADR-076 va a…»).
- **Voseo**: 61 usos en texto de interfaz, con la compuerta escrita y sin conectar. Y toda la guía está escrita en
  voseo (`diseno`, estándar, `DESIGN.md`): el modelo lee «Ubicá», «agregala», «escribí» todo el día y la regla pide
  tuteo.
- **Las reglas empujan a escribir más**: «Todo número no trivial lleva su lectura en llano al lado» (`ESTANDAR:196`),
  Q.2/Q.7 (`diseno/SKILL.md:224-229`), regla P de `check-pantalla`, «lo que no se pudo medir se declara» (ADR-056).
  El diccionario de ayuda `context-help.dictionary.ts` pesa **324 KB** (~100 temas): más que `DESIGN.md`. **Nada pone
  techo.** La preferencia contraria —«botones y avisos cortos, sin párrafos que los expliquen» (Edgar, 2026-11-18)—
  vive sólo en `memory/feedback_botones_sin_explicacion.md`, memoria privada de esta máquina que, según `CLAUDE.md`,
  «no se comparte».

### 4.3 ¿Alguna mira una captura?

**Ninguna.** `VALORES.md:331`: «Regresión visual: no existe (ni capturas comparadas ni Storybook)».

### 4.4 Cuáles corren en CI y cuáles sólo se piden

- **CI** (`ci.yml` en `HEAD`): sólo `templates`, `tables`, `tokens`, `motion`, `estilos` y `templates-types`, todas en
  el job `verify`, que tiene `continue-on-error: true` a nivel de job (`ci.yml:407`). El sello de despliegue `sellar`
  depende sólo de `build` y `secret-scan` (`ci.yml:1476`). **Ninguna compuerta de UI frena la llegada a producción.**
- **Sólo en el `pre-push` local**: `pantalla`, `montos`, `unidades`, `cifra`, `busqueda`, `teclado`, `sin emojis`,
  `sidebar-tabs`, `cascada`. Dependen de `npm run hooks:install` en cada máquina (NO MEDIDO cuántas lo tienen), se
  acotan a tus archivos y sólo a fallas nuevas.
- **Desconectadas**: `voseo`, `sucursal-pipe`. Y `ci.yml:575-577` (sin commitear) registra que el 2026-12-06 «de las 46
  compuertas declaradas en package.json, 18 no las corre NADIE».

### 4.5 La compuerta moldea la pantalla — hacia la misma receta

`check:pantalla` entró al push el 2026-10-19. Páginas de `apps/view` según su fecha de nacimiento (`nuevas.js`, estado
actual de cada archivo):

| Nacidas | n | KPI-strip/card | `load-state` | `freshness-pill` | las tres |
|---|---:|---:|---:|---:|---:|
| antes del 2026-10-19 | 255 | 44 % | 28 % | 25 % | 11 % |
| desde el 2026-10-19 | 94 | **89 %** | **97 %** | **93 %** | **86 %** |

La compuerta funciona —se cumple lo que pide—, pero lo que pide es **presencia**: toda pantalla nueva abre con una
tira de KPIs y lleva una píldora de frescura, sea un tablero o un formulario de captura. `diseno/SKILL.md:232-236`
lo admite: «mide que exista la pieza, no que haya jerarquía. Una pantalla con `MetricStrip` arriba y un muro gris
abajo pasa en verde». Y `DESIGN.md:1338` equipara «answer-first» con «abre con `MetricStrip`». Esto empuja a lo
genérico (todas las pantallas con la misma forma) y a la información de más (KPIs que nadie pidió). *Advertencia:
correlación; parte puede venir de la skill, que pide lo mismo.*

---

## 5. Revisión visual — ¿alguien VE la pantalla antes de darla por buena?

**No hay un paso del proceso que lo exija ni un lugar donde hacerlo.**

- **Regla 3 de `CLAUDE.md`** prohíbe compilar o levantar en local; el `ONBOARDING.md:342` lo traduce a «un cambio de
  CSS/maquetación llega sin validación visual» y pide **declararlo** en el PR. No existe un entorno de vista previa
  por cambio (el CI compila, no publica una vista). La contradicción C11 deja a cada sesión decidir.
- **Arnés Playwright** (`e2e/`): 14 suites; **~21 rutas** distintas en sus `goto` (cota inferior: algunas usan
  variables) contra **355 páginas** de `view` (~6 %). 22 archivos toman capturas **a disco** para que alguien las
  mire; **0 `toHaveScreenshot`**, 0 PNG versionados, **0 menciones en los workflows**: corren a mano. Último commit en
  `e2e/`: 2026-12-02.
- **La Definición de Terminado** (`METODO_DE_TRABAJO.md:232-246`) no tiene ningún punto visual ni de prueba con la
  persona. El criterio de C3 (`:35`) es: skill cargada, `check:pantalla` antes y después, sidebar y permiso, carga
  <500 ms.
- **La plantilla de PR** no pide captura (`.github/pull_request_template.md`), y sí pide un build local (C10).
- **Quién termina viendo**: Edgar. `diseno/SKILL.md:72-74`: la regla nace «después de encontrar él los errores»;
  `:99`: «Ninguna compuerta … dijo nada»; `auditoria-diseno` «nace … después de que el usuario encontrara
  preguntando tres defectos graves» (`diseno/SKILL.md:34`). La fase EA, abierta el 2026-12-06, lo confirma:
  «Ninguna pantalla del 13+13 se ha visto viva» (`FASE_EA_EVALUACION_POR_APARTADO.md:18`), 0 de 191 apartados con
  veredicto.
- Defectos que sólo se ven renderizando ya llegaron a prod: «6 botones del pago a proveedor salían vacíos en prod»
  (PGP.194, 2026-11-24) y «la ✕ … se ve — en PrimeNG 22 pButton ya no dibuja icon» (PGP.190.2); la lupa en 0 px
  (`ONBOARDING.md:430-432`).

---

## 6. El costo del retrabajo (90 días, desde 2026-09-08)

**Universo:** 5,887 commits (sin merges) en todo el repo; **2,246** tocan `apps/view|vendor|portal`; **2,077** tocan
un componente, plantilla o estilo (= «commits de UI»). De ellos, **736 son `fix` (35 %)** y 9 son `revert`.

**Patrón** (sobre el asunto, sin distinguir mayúsculas):
```
r[oó]tulo|\btexto|\bquit[aoóe]|\bsobra|simplific|\bdice\b|\bdec[ií]a\b|\bmient[ea]n?\b|\bmint[ií]|p[aá]rrafo|
\baviso|redise[nñ]|\blimpi[aeo]|jerarqu[ií]a|\brehac|\brehech|\bsin ruido|
\bya no (dice|muestra|sale|pinta|enseña|afirma|publica)|\bconfund|\bmenos (texto|ruido|piezas)|\bocult[aoe]
```
(La primera versión usaba `mient` sin bordes y contaba «movimiento», «seguimiento», «mantenimiento»: 87 falsos.
Corregido.)

**Resultado:** **339 de 2,077 commits de UI (16.3 %)**. Por mes: sep 32/425, oct 109/770, **nov 173/732 (24 %)**,
dic 25/150. El grueso lo pone «dice/decía» (182), «aviso» (60), «texto» (23), «ya no dice/muestra…» (17), «quita»
(16).

**Control manual** (10 al azar de los marcados, semilla 7): 5 son retrabajo de texto/estructura (PGP.49, BFU.0.1,
RE.60, RD.103.5, RH.1.7), 1 dudoso (PQ.81: agrega la liga que faltaba), 4 falsos (CSU.26 función nueva; RE.90
arreglo de teclado, no de texto; VEC.1-6 y PQ.35 «aviso» = notificación nueva). **Precisión ≈ 50–60 % → ≈ 170–200
commits reales, 8–10 % de los commits de UI.** Control inverso (10 no marcados, semilla 11): 2–3 son retrabajo que el
patrón no ve (CB.59 parte una vista, CXC.42 «sin brincos», PGP.76 reordenar) → el patrón **subcuenta**. La cifra
exacta queda **NO MEDIDA**; el rango defendible es 8–15 %.

**Ejemplos de asunto** (verificados a mano como retrabajo):
1. `8cd319995` feat([RE.60]): el panel de revisión de facturas dice cada cosa una vez -- dos cifras, productos antes que la evidencia
2. `0f21daeb0` fix([RD.103.5]): No comisionan ya no dice que una vecinal «no es ruta de camión» -- dice que le falta el alta…
3. `fc33c4fd7` fix([RH.1.7]): sin plazas de checado, Asistencia lo DICE una vez y sus seis pestañas no afirman «nadie» ni ceros
4. `62a1df69a` fix([AB.35]): el estado «Nadie lo ha pedido» mentía con cobertura parcial -- ahora «Falta por pedir» y dice cuánto ya viene
5. `05f319319` feat([PGP.42]): … la pantalla decía "se pueden armar pagos" y el código no proponía ninguno
6. `84331ba7a` fix([CG.30-32]): la pantalla de caja no decía la verdad sobre su propio estado
7. `cfd7a9add` feat([PGP.52]): rediseño de Pagos -- una columna, un paso a la vez
8. `2206835f8` feat([PGP.138]): Dirección programa un anticipo desde el Calendario de pagos … -- rehecho tras la auditoría
9. `bd390614e` fix([PQ.72][PQ.73]): Pedido -- la cantidad dice la unidad de su fila … y el color dice algo
10. `8b8628cb7` fix([PGP.49]): el aviso de factura salía pegado a la referencia del proveedor

**Concentración** (commits por página en 90 días): Caja General **188**, Calendario de pagos **141**, Pedido 98,
Presupuesto 71, Nueva cotización 68, Detalle de cotización 61. 36 páginas con ≥20 commits, 6 con ≥50. 29 asuntos de
UI dicen «auditoría» (correcciones después de mirarla).

---

## 7. Componente contra criterio — ¿quién decide el diseño?

- **El método existe en papel**: §0a (12 pasos) y §0b (cinco preguntas, «se contestan por escrito … antes de la
  primera línea de plantilla», `diseno/SKILL.md:76-77`). La plantilla de fase pide una sección «Observaciones de
  diseño UI» antes del primer item C3 (`_PLANTILLA_FASE.md:58`).
- **Se cumple poco** (`fases-0b.js`, regex generosas = cota superior):
  - Docs de fase que mencionan pantalla/UI: 282. **Con las cinco preguntas: 9 (3 %).** Con ≥3: 53.
  - Creados desde que existe §0b (2026-10-29): **7 de 104**. Antes: 2 de 178.
  - Con «Observaciones de diseño UI»: 53 de 282 (19 %). Con «maqueta»: 50; con dibujo ASCII: 23; con captura: 7.
  - Commits de UI desde el 2026-10-29 cuyo mensaje menciona las preguntas: **40 de 936 (4 %)**.
- **Ningún instrumento lo exige**: «las cinco preguntas no tienen instrumento» (`diseno/SKILL.md:99-100`).
  `check:pantalla` no lee el doc de fase ni el commit.
- **En la práctica decide la IA al generar, y Edgar corrige al ver.** No hay un paso donde alguien apruebe *qué
  decisión toma la persona en esa pantalla* antes de que exista; las reglas sobre el qué se escribieron después de
  cada error (§0a nace del Calendario, §0b de OC abiertas, la skill de auditoría de Caja General, EA de inventario).
- **Las decisiones del sistema siguen abiertas**: `DESIGN.md:1506-1580` lista D-1 a D-10; 9 sin firmar desde el
  2026-10-03 (entre ellas D-6 «`apps/vendor` es un tercer régimen» y D-10 «Card System 2.0: 1 de 14 arquetipos, tres
  meses sin código»). La licencia de PrimeNG «es de Edgar y está abierta» (`DESIGN.md:70`). `DESIGN.md:28` dice
  «Última verificación contra el código: 2026-09-14».

---

## 8. Lo que no se midió

- Cuántas máquinas tienen el `pre-push` instalado (NO MEDIDO): de eso depende que corran las compuertas semánticas.
- Tokens exactos de la carga obligatoria (estimado, sin tokenizador).
- Si las páginas «antes del 2026-10-19» fueron reacondicionadas después (sesga esa columna hacia arriba: la diferencia
  real sería mayor, no menor).
- Cualquier juicio visual: contraste, jerarquía pintada, carga en una captura. Nivel C sólo.
- Retrabajo en producción (envíos rechazados, correcciones): `auditoria-diseno/SKILL.md:604-616` lo declara sin
  medir.

---

## 9. Qué haría falta (propuesta, para decidir)

1. **Plantillas de página como componentes** en una librería que sí hospede Angular (`libs/ui-angular` o similar,
   compartida por las 3 apps): lista+detalle, captura móvil, tablero, formulario, bandeja. Con slots para encabezado,
   filtros, tabla, detalle y los tres estados. Una pantalla nueva arranca de una plantilla, no de cero.
2. **Una pantalla de referencia viva por tipo**, nombrada en la skill («copia ésta»), con captura en claro/oscuro/390
   px versionada y su prueba e2e.
3. **Un entorno donde se VE**: vista previa por PR (el CI ya compila) o el arnés e2e en CI con capturas que alguien
   aprueba; y un punto en la DoD: «la vio una persona con datos reales».
4. **Un contrato de texto corto** (1–2 KB): tuteo, vocabulario prohibido en pantalla (ODS, kdm1, ADR, esquemas,
   códigos de tracker), techo de palabras por aviso/botón/ayuda, «el término del usuario, no el del motor». Con
   compuerta: conectar `check-voseo` y una nueva de jerga y longitud.
5. **Las cinco preguntas como plantilla obligatoria** del item C3 (archivo o sección con forma fija) y una compuerta
   que no deje empezar la pantalla sin ella; aprobación de Edgar sobre ESO, no sobre la pantalla terminada.
6. **Cambiar Q.1 de presencia a pregunta**: que la página declare su tipo y que la compuerta exija KPIs sólo en
   tableros/análisis.
7. **Una guía de 15–20 KB que quepa**, sin relatos (la historia, a `HISTORIA_DE_LAS_REGLAS`), resolviendo C1–C17 y
   corrigiendo el bloque de diseño de `CLAUDE.md`; enlaces por ancla, no por número de línea.
8. **Firmar las decisiones abiertas** (PrimeNG, régimen de vendor, D-1…D-10) para que la base deje de moverse.
