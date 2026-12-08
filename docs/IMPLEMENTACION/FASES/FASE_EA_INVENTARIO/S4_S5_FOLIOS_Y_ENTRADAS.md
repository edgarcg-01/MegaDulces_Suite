> **Anexo de la [Fase EA](../FASE_EA_EVALUACION_POR_APARTADO.md) · EA.1.1 · S4 lista de folios y S5 entradas.** Inventario de apartados leído de la fuente (nivel C) el 2026-12-06 por un agente lector, en sólo lectura. Los archivos leídos son idénticos a los del commit que sirve producción (`a241da631`). No es una evaluación: es el mapa que cada ficha cita por su id. **Sin validación visual.**

# Inventario de apartados — folios de inventario físico (lista, detalle, aviso en «Mi trabajo»)

Levantado el 2026-12-06 leyendo las plantillas. **Sólo lectura de código: nada se compiló ni se abrió en un navegador, así que todo lo de abajo va «sin validación visual».** No es una auditoría: no opina ni propone.

## 0. Cómo leer este documento

**Archivos leídos (enteros salvo donde se dice):**

| Archivo | Líneas leídas | Plantilla | Estilos |
|---|---|---|---|
| `apps/view/src/app/modules/comercial/pages/comercial-inventory-sessions.component.ts` (lista, **F**) | 1–1311, entero | `template:` 251–627 | `styles:` 628–677 |
| `apps/view/src/app/modules/comercial/pages/comercial-inventory-session-detail.component.ts` (detalle, **D**) | 1–1658, entero | `template:` 118–688 | `styles:` 689–862 |
| `apps/view/src/app/modules/mi-trabajo/mi-trabajo.component.html` (Mi trabajo, **M**) | 1–135 (el bloque pedido es 100–123) | archivo `.html` aparte, no `template:` | `mi-trabajo.component.css` 1546–1550 |
| `apps/view/src/app/modules/mi-trabajo/mi-trabajo.component.ts` | 236–275 y 960–1010 (las señales y la petición del bloque) | — | — |
| Hijo de D: `modules/comercial/components/inventory-cut-act.component.ts` | 1–355, entero | 51–188 | 189–205 |
| Hijo de D: `modules/comercial/components/inventory-trail.component.ts` | 1–118, entero | 30–55 | 56–68 |
| Hijo de D: `modules/comercial/components/inventory-supervisor-panel.component.ts` | 60–731 (plantilla y estilos completos; la clase, 733–1369, sólo por búsquedas puntuales) | 131–618 | 619–731 |
| Nieto de D: `modules/comercial/components/inventory-sin-nombre-aviso.component.ts` | 1–175 (plantilla y estilos completos; la clase no) | 72–143 | 144–163 |
| Apoyo: `components/trece-mas-trece.api.ts` (1–141), `libs/commercial/.../no-contador-del-folio.guard.ts` (1–230), `inventory-cut-act.service.ts` (70–90), `inventory-count.service.ts` (`myCountingFolios`), `recuento13.service.ts` (`misFolios`), `app.routes.ts` (2290–2314) | tramos | — | — |

**Convenciones**

- `id`: `F…` lista de folios · `D…` detalle · `M…` Mi trabajo, en el orden de la plantilla. Sub-apartados con punto (`F4.5`).
- Cada apartado es una ficha con los 8 campos pedidos (1 id · 2 nombre · 3 líneas · 4 cuándo se ve · 5 ¿13+13? · 6 qué muestra · 7 controles · 8 ayuda sólo en `title`/`pTooltip`).
- **¿13+13?** = `SÍ` / `NO` / `DEPENDE (de qué)` / `NO DETERMINADO (por qué)`. «13+13» en el código: constante `METODO_13_13 = 'trece_mas_trece'` (`trece-mas-trece.api.ts` L110); en la lista `metodo13`, en el detalle `esTrece()`.
- Componentes compartidos del sistema (`p-table`, `p-dialog`, `p-toast`, `p-confirmdialog`, `p-drawer`, `p-select`, `p-multiselect`, `p-tag`, `app-metric-strip`, `app-side-peek`, `app-load-state`, `app-freshness-pill`, `app-segmented`) sólo se nombran.
- Permisos: `SUPERVISAR` = `Permission.COMMERCIAL_INVENTORY_SUPERVISAR`, `ASIGNAR` = `…_ASIGNAR`, `RECONCILIAR` = `…_RECONCILIAR`, `CONTAR` = `…_CONTAR`.

---

## 1. Superficie F — Lista de folios (`comercial-inventory-sessions.component.ts`)

Ruta `/almacen/inventory/sessions`; la deja entrar `anyPermissionGuard(SUPERVISAR, ASIGNAR)` (`app.routes.ts` L2293–2295). No tiene componentes hijos propios del módulo: sólo PrimeNG.

### 1.1 Índice

| id | Nombre | Líneas | ¿13+13? |
|---|---|---|---|
| F1 | Avisos emergentes (`p-toast`) | 253 | DEPENDE (del evento) |
| F2 | Encabezado «Inventarios físicos» | 256–274 | SÍ |
| F3 | Tabla de folios | 276–382 | SÍ |
| F3.1 | Estado «cargando» de la tabla | 281 | DEPENDE (mientras `loading()`) |
| F3.2 | Estado «vacío» de la tabla | 367–380 | DEPENDE (sólo con la lista vacía: no hay folio en pantalla) |
| F4 | Diálogo «Quién cuenta · {folio}» («Asignar») | 384–448 | SÍ |
| F4.1 | Cabecera del diálogo | 393–396 | SÍ |
| F4.2 | Estado «cargando» | 397–399 | DEPENDE (mientras `asignarCargando()`) |
| F4.3 | «Contadores» | 401–409 | SÍ |
| F4.4 | «Supervisores responsables» | 411–416 | SÍ |
| F4.5 | «Recontadores de fuera» | 418–428 | SÍ (sólo existe en 13+13) |
| F4.6 | «Capitán» | 430–437 | SÍ (un 13+13 es `type = 'full'`) |
| F4.7 | Pie: confirmación de descarte, «Cancelar», «Guardar» | 440–447 | SÍ |
| F5 | Diálogo «Abrir folio de inventario» | 450–625 | SÍ (aquí se elige el método) |
| F5.1 | Cabecera del diálogo | 460–463 | SÍ |
| F5.2 | «Almacén» | 465–469 | SÍ |
| F5.3 | «Tipo de conteo» | 471–472 | SÍ |
| F5.4 | «Método» + línea fija del método | 476–480 | SÍ (sólo con tipo Total) |
| F5.5 | Aviso de la hora de corte | 481–485 | SÍ (sólo con tipo Total) |
| F5.6 | «Capitán del inventario» | 486–494 | SÍ (sólo con tipo Total) |
| F5.7 | «Folio de prueba (1 a 3 anaqueles)» | 496–503 | SÍ (sólo con tipo Total) |
| F5.8 | «Anaqueles de la prueba» (5 estados) | 504–528 | DEPENDE (de `formPrueba()` prendido) |
| F5.9 | «Clase ABC a contar» / «Cuántos productos como máximo» | 533–551 | NO (sólo tipo Cíclico) |
| F5.10 | «Congelar movimientos» | 553–559 | NO (sólo Cíclico) |
| F5.11 | «Contar dos veces, a ciegas» | 560–566 | NO (sólo Cíclico) |
| F5.12 | «Umbral de recuento (%)» | 568–582 | NO (sólo Cíclico) |
| F5.13 | «Abrir sin umbral, a sabiendas» | 584–596 | NO (sólo Cíclico y umbral = 0) |
| F5.14 | «Contadores (quiénes van a contar)» / «Supervisores responsables» | 598–611 | NO (sólo Cíclico) |
| F5.15 | Pie: confirmación de descarte, «Cancelar», «Abrir el folio», porqué | 614–624 | SÍ |

### 1.2 Fichas

**F1 — Avisos emergentes (`p-toast`, compartido)** · L253
- Cuándo: cada `this.toast.add(...)`.
- 13+13: DEPENDE (del evento).
- Qué muestra (resumen → detalle, línea de la llamada):
  - warn «No se pudo leer quién está asignado» → «Prueba de nuevo.» (L936; además cierra el diálogo F4).
  - success «Capitán: {`r.nombre || r.username`}» (L954).
  - warn «No se cambió el capitán» → `e.error.message` (L959).
  - warn «No se guardó» → «{n} persona(s) están en Contadores y en Recontadores de fuera: nadie puede contar y recontar el mismo folio.» (L991; **sólo 13+13**; `n = contadoresQueRecuentan(...).length`).
  - success «Folio {folio}» → «{n} contador(es), {m} supervisor(es)» + «, {k} recontador(es)» sólo en 13+13 (L1017–1021).
  - warn «No se guardó» → `e.error.message || 'Error'` (L1025).
  - error «Error al cargar folios» (L1043).
  - warn «No se pudo leer la clasificación ABC» → «Prueba de nuevo o abre un conteo Total.» (L1157; cíclico).
  - success «Folio {folio} abierto» → «{expected_items} productos[ · {n} en negativo] · {alcance}[ · almacén congelado][ · N contadores, M supervisores]»; `alcance` = «cíclico clase {X}» | «PRUEBA en {anaqueles} (no va a Kepler)» | «total del almacén», y **« · 13+13»** al final si el método es 13+13 (L1203–1211).
  - warn «Folio {folio} abierto, pero falló la asignación» → «Asígnalos desde el detalle del folio.» (L1222; sólo si se mandaron contadores/supervisores al abrir, o sea cíclico).
  - warn «No se abrió» → `e.error.message || 'Error'` (L1232).
- Controles: los del componente compartido. Ayuda en `title`: ninguna.

**F2 — Encabezado «Inventarios físicos»** · L256–274
- Cuándo: siempre.
- 13+13: SÍ.
- Qué muestra:
  - «Inventarios físicos» (h1, literal).
  - «**{N}** folio» / «folios» → `counts().length`.
  - «· tope de la lista, puede haber más» → si `hayTope()` (`counts().length >= 200`, L738–739).
  - «· **{n}** en curso» → si `activos() > 0` (folios con `status` en `open|counting|review|ready_to_reconcile`, L29, L740).
  - «· **{n}** congelando su almacén» → si `congelando() > 0` (`freeze_movements === true` y folio activo, L741, L1244–1246).
- Controles:
  - Botón «Abrir folio» (icono `pi-plus`) → `openDialog()`. Sólo si `puedeSupervisar()` (SUPERVISAR).
  - Botón «Actualizar la lista» (icono `pi-refresh`) → `load()`; `[loading]="loading()"`.
- Ayuda en `title`: ninguna.

**F3 — Tabla de folios** · L276–382 (`p-table` L281–381)
- Cuándo: siempre. `[value]="counts()"`, `class="dt-stack dt-aire"`, `[scrollable]="true"`. La plantilla no declara paginador, orden ni filtro.
- 13+13: SÍ.
- Qué muestra — columnas:

| # | Encabezado literal | Expresión de la celda |
|---|---|---|
| 1 | «Folio» | Con SUPERVISAR: liga `{{ c.folio }}` → `multitarea.enlaceDetalle(rutaDelFolio(c))`, `[target]="multitarea.target()"`. Sin SUPERVISAR: texto `{{ c.folio }}`. Clase `in-mono`. |
| 2 | «Almacén» | `{{ c.warehouse_code }} · {{ c.warehouse_name }}` |
| 3 | «Tipo» | `c.type === 'full' ? 'Total' : 'Cíclico'` + « · 13+13» si `c.method === metodo13` + `p-tag` «PRUEBA» (`severity="warn"`) si `c.es_prueba` |
| 4 | «Avance» | Si `!c.items_total`: «Sin productos al abrir». Si no: barra (`[style.width.%]="pct(c)"`, `aria-hidden`), `{{ trabajo(c).hechos \| number }} / {{ trabajo(c).total \| number }}` y `({{ pct(c) \| number:'1.0-1' }}%)`; clase `in-avance-cero` si `!c.items_counted`. Si `c.blind_double_count`: «2 vueltas · va en la {{ c.current_pass \|\| 1 }}.ª» |
| 5 | «Estado» | `p-tag` `statusLabel(c.status)` → «Abierto» / «Contando» / «Revisión» / «Por reconciliar» / «Reconciliado» / «Cancelado» (L1298–1303). Chip «Congelado» (icono `pi-lock`) si `estaCongelando(c)`. Chip `{{ a.etiqueta }}` (icono `pi-clock`; clase rojo si `a.grave`, ámbar si no) si `alerta(c)`: «Sin conteos {tiempo}» o «Sin avanzar {tiempo}» (L1259–1284; umbral 24 h, grave a 7 días) |
| 6 | «Inicio» | `c.started_at ? (c.started_at \| date:'short') : '—'` |
| 7 | «Última actividad» | `hace(c.last_count_at)` («hace N min / h / d») o «Sin conteos» si `last_count_at` es nulo |
| 8 | (sólo lector de pantalla: «Acciones») | botones «Asignar» y «Abrir» |

  - En un 13+13: la columna «Tipo» dice «Total · 13+13». En «Avance», `trabajo(c)` usa 1 vuelta cuando `blind_double_count` es falso (L88–93) y la línea «2 vueltas…» no sale; el front abre el 13+13 con `blind_double_count: false` (`cuerpoDelTotal`, L162) — **DEPENDE** de que el servidor lo guarde así (no leído).
- Controles:
  - **La fila entera** (`role="button"`, `tabindex="0"`): `aria-label` «Abrir folio {folio}» (con SUPERVISAR) o «Asignar quién cuenta el folio {folio}» (sin él). Clic: con SUPERVISAR navega por `routerLink` a `rutaDelFolio(c)`; sin él llama `abrirAsignar(c)`. Enter / Espacio → `activarFila(c)` (con SUPERVISAR: `router.navigate(rutaDelFolio(c))`; sin él: `abrirAsignar(c)`).
  - `abrirAsignar(c)` no hace nada si `!canAssign()` o si el folio está cerrado (`reconciled`/`cancelled`) (L891).
  - **Destino (`rutaDelFolio`, L229–232):** 13+13 con `status` `counting` o `review` → `/almacen/inventory/sessions/{id}/trece` (el panel 13+13, otra pantalla). Cualquier otro caso (dos vueltas, o 13+13 en otro estado) → `/almacen/inventory/sessions/{id}` (el detalle, superficie D).
  - Liga del folio (columna 1): mismo destino; `(click)="$event.stopPropagation()"`. Sólo con SUPERVISAR.
  - Botón «Asignar» (icono `pi-users`) → `abrirAsignar(c)`. Visible si `canAssign() && !esCerrado(c)` (ASIGNAR y folio no `reconciled`/`cancelled`).
  - Liga-botón «Abrir» (icono `pi-arrow-right`) → mismo destino que la fila. Visible si `puedeSupervisar()`.
- Ayuda sólo en `title`:
  - Tag «PRUEBA» (L310): «Folio de prueba: su ajuste no se captura en Kepler».
  - Chip «Congelado» (L339): «Este folio bloquea pedidos y ajustes en su almacén mientras siga abierto».
  - Chip de alerta (L342, `[title]="a.detalle"`): «Abierto {hace…} y todavía sin un solo escaneo de los {N} productos.» o «Último escaneo {hace…}; van {X} de {Y} conteos[ (2 vueltas)].», y si congela se añade « El almacén está congelado mientras tanto.» (L1261–1283).
  - Celda «Última actividad» (L349): `c.last_count_at | date:'medium'` o «Sin un solo escaneo registrado».

**F3.1 — Estado «cargando» de la tabla** · L281
- Cuándo: `[loading]="loading()"` (durante `load()`). 13+13: DEPENDE.
- Qué muestra: el indicador de carga de `p-table` (compartido); la plantilla no pone texto propio. Controles: ninguno. `title`: ninguno.

**F3.2 — Estado «vacío» de la tabla** · L367–380
- Cuándo: `counts()` vacío. 13+13: DEPENDE (sólo antes de que exista un folio).
- Qué muestra: icono `pi-clipboard` y, con SUPERVISAR, «No hay folios. Abre uno para empezar a contar.»; sin él, «No hay folios abiertos en este momento. Cuando se abra uno, acá asignas quién cuenta.»
- No hay estado de **error** en la tabla: si `listInventoryCounts()` falla sale el toast «Error al cargar folios» (L1043) y `counts()` queda como estaba (vacío en la primera carga → este mismo texto).
- Controles: ninguno. `title`: ninguno.

**F4 — Diálogo «Quién cuenta · {folio}»** · L384–448 (`p-dialog` L387–448)
- Cuándo: `asignarVisible()`. Se abre con «Asignar» de la fila; con el clic en la fila para quien no tiene SUPERVISAR; y **solo** después de abrir un folio Total si la persona tiene ASIGNAR (`asignarAlCargar`, L1200 y L1038–1041). Modal, `closable=false`, `closeOnEscape=false`, `dismissableMask=false`; ancho `92vw`, máx. `460px`; contenido con `maxHeight: 72vh`.
- 13+13: SÍ.
- Sub-apartados F4.1–F4.7.

**F4.1 — Cabecera** · L393–396
- 13+13: SÍ.
- Qué muestra: «Quién cuenta · » + `asignarFolio()?.folio` (negrita, monoespaciada).
- Controles: botón sólo icono (`pi-times`), `aria-label="Cerrar"` → `pedirCerrarAsignar()`. La tecla Esc llama lo mismo (L392). Con cambios sin guardar muestra la pregunta de F4.7 en vez de cerrar (L970–975).
- `title`: ninguno.

**F4.2 — Estado «cargando»** · L397–399
- Cuándo: `asignarCargando()`. 13+13: DEPENDE.
- Qué muestra: «Leyendo quién está asignado…». Si la lectura falla, el diálogo se cierra y sale el toast de F1 (L933–937). Controles: ninguno.

**F4.3 — «Contadores»** · L401–409
- Cuándo: `!asignarCargando()`. 13+13: SÍ.
- Qué muestra:
  - «Contadores» (`<label>` sin `for`).
  - `p-multiselect` agrupado → opciones `counterGroups()`, modelo `selCounters`; placeholder «Busca a cualquier persona activa»; filtro con placeholder «Nombre, puesto o sucursal»; elegidos como chips.
  - Rótulos de grupo (L111–116): «De la sucursal {código} · {n}» y «Otras sucursales y oficinas · {n}»; si nadie es de la sucursal, un solo grupo «Todo el personal activo · {n}».
  - Rótulo de cada persona (`etiquetaDeAsignable`, L57–62): «{nombre o usuario} — {role_name} · suc. {código}» o «· oficina», más « · ya en {folio}» si la persona tiene `folio_vivo` distinto del folio que se asigna.
  - Texto: «Cualquier persona activa puede contar este folio: quien quede asignado entra aunque su puesto no cuente inventarios, y deja de entrar cuando el folio cierra.»
- Controles: el multiselect (elige/quita personas; no guarda hasta «Guardar»).
- `title`: ninguno.

**F4.4 — «Supervisores responsables»** · L411–416
- Cuándo: `!asignarCargando()`. 13+13: SÍ.
- Qué muestra: «Supervisores responsables» (`<label>` sin `for`); `p-multiselect` plano → `supervisorOpts()` (misma etiqueta de persona; se arma sin folio actual, L858), modelo `selSupervisors`; placeholder «Sin asignar»; filtro. Texto: «Acá sólo aparece quien puede abrir el folio y ver lo que dice Kepler.»
- Controles: el multiselect. `title`: ninguno.

**F4.5 — «Recontadores de fuera»** · L418–428
- Cuándo: `asignarFolio()?.method === metodo13`. 13+13: **SÍ, y sólo en 13+13**.
- Qué muestra: «Recontadores de fuera» (`label for="in-recontadores"`); `p-multiselect` agrupado con **las mismas opciones que «Contadores»** (`counterGroups()`), modelo `selRecounters`; placeholder «Sin recontadores»; filtro «Nombre, puesto o sucursal». Texto: «No cuentan anaqueles: recuentan desde su teléfono, en «Recontar», lo que se les asigna. Nadie puede ser contador y recontador del mismo folio.»
- Controles: el multiselect. La plantilla no deshabilita en esta lista a quien ya está en «Contadores» (ni al revés); el choque se revisa al guardar (ver F4.7).
- `title`: ninguno.

**F4.6 — «Capitán»** · L430–437
- Cuándo: `asignarFolio()?.type === 'full'`. 13+13: SÍ.
- Qué muestra: «Capitán» (`label for="in-capitan-asig"`); `p-select` → `supervisorOpts()`, valor `capitanAsignar()` (se lee con `inventoryCaptain(c.id)`, L895–897); placeholder «Sin capitán»; filtro. Texto: «Ve todas las zonas, las reparte y firma el acta. Se guarda al elegirlo.»
- Controles: el select → `cambiarCapitan($event)` (guarda en el momento, L944–962); deshabilitado mientras `capitanGuardando()`.
- `title`: ninguno.

**F4.7 — Pie del diálogo** · L440–447
- 13+13: SÍ.
- Qué muestra: «¿Descartar los cambios?» (ocupa su lugar siempre; visible sólo con `confirmarDescarteAsignar()`, por `visibility`).
- Controles:
  - «Descartar» (rojo, con borde) → `descartarAsignar()`; `tabindex` −1 mientras la pregunta no está visible.
  - «Cancelar» / «Seguir editando» (el rótulo cambia con `confirmarDescarteAsignar()`) → `pedirCerrarAsignar()`.
  - «Guardar» (icono `pi-check`) → `guardarAsignacion()`; `[loading]="asignarGuardando()"`, `[disabled]="asignarCargando()"`.
  - Al guardar un 13+13, si alguien está a la vez en «Contadores» y «Recontadores de fuera», no se guarda y sale el toast citado en F1 (L988–993). «¿Descartar los cambios?» compara contadores, supervisores y recontadores contra lo que había al abrir (L217–223); el capitán no entra en esa comparación.
- `title`: ninguno.

**F5 — Diálogo «Abrir folio de inventario»** · L450–625 (`p-dialog` L454–625)
- Cuándo: `dialogVisible()`; lo abre «Abrir folio» (F2), o sea SUPERVISAR. Mismas opciones de cierre y tamaño que F4.
- 13+13: SÍ. Sub-apartados F5.1–F5.15.

**F5.1 — Cabecera** · L460–463
- Qué muestra: «Abrir folio de inventario». Controles: botón sólo icono (`pi-times`), `aria-label="Cerrar"` → `pedirCerrarAbrir()`; Esc llama lo mismo (L459). Con algo capturado muestra la pregunta de F5.15. 13+13: SÍ.

**F5.2 — «Almacén»** · L465–469
- 13+13: SÍ.
- Qué muestra: «Almacén» (`label for="in-almacen"`); `p-select` → `warehouses()` (rótulo «{code} · {name}», L1052), valor `formWarehouse()`; placeholder «Elige el almacén»; filtro.
- Controles: el select → `formWarehouse.set($event); onAlmacenChange()`. Valor por omisión: ninguno (`null`).

**F5.3 — «Tipo de conteo»** · L471–472
- 13+13: SÍ.
- Qué muestra: «Tipo de conteo»; `p-select` → `typeOptions` (L861–866): «Total (todo el almacén)» y «Cíclico (por clase ABC)».
- Controles: el select → `formType.set($event); onTipoChange()`. Valor por omisión: «Total (todo el almacén)» (`formType = 'full'`, L696). `openDialog()` no lo reinicia: conserva la última elección mientras la pantalla siga abierta.

**F5.4 — «Método» y la línea fija del método** · L476–480
- Cuándo: `formType() === 'full'`. 13+13: SÍ.
- Qué muestra:
  - «Método» (`label for="in-metodo"`); `p-select` → `metodosDelTotal` (L140–143): «Dos vueltas a ciegas» y «13+13 (una vuelta y recuentos dirigidos)».
  - Un párrafo (`.in-fijo`) que cambia con el método elegido (`formMetodo() === metodo13 ? lineaDel13 : lineaDelTotal`); **sólo se ve el del método elegido**:
    - Dos vueltas (L129–130): «Un total congela los movimientos del almacén, se cuenta dos veces a ciegas por personas distintas, y lo que difiera de Kepler más de 5 % se recuenta.»
    - 13+13 (L136–137): «Un 13+13 congela los movimientos del almacén y se cuenta una sola vez; lo que haga falta lo recuentan a ciegas los recontadores de fuera y el supervisor del folio.»
- Controles: el select → `formMetodo.set($event)`. Valor por omisión: «Dos vueltas a ciegas» (`'dos_vueltas'`; se reinicia en cada apertura, L1069).

**F5.5 — Aviso de la hora de corte** · L481–485
- Cuándo: `formType() === 'full'` (los dos métodos). 13+13: SÍ.
- Qué muestra (`role="note"`, icono `pi-clock`): «Lo que dice Kepler se toma **al abrir**, y esa es la hora de corte. Ábrelo **con la tienda cerrada** y sin documentos pendientes de capturar.»
- Controles: ninguno.

**F5.6 — «Capitán del inventario»** · L486–494
- Cuándo: `formType() === 'full'`. 13+13: SÍ.
- Qué muestra: «Capitán del inventario». Con ASIGNAR: `p-select` → `supervisorOpts()`, placeholder «Elige al capitán», filtro. Sin ASIGNAR: «Tú: **{`yo()?.username`}**». Texto: «Responde por el inventario y firma las actas.»
- Controles: el select → `formCaptain.set($event)`. Valor por omisión: quien abre, si está en la lista de supervisores (`precargarCapitan`, L1076–1081); si no, vacío.

**F5.7 — «Folio de prueba (1 a 3 anaqueles)»** · L496–503
- Cuándo: `formType() === 'full'`. 13+13: SÍ.
- Qué muestra: interruptor + «Folio de prueba (1 a 3 anaqueles)» + «Para ensayar todo el proceso con pocos anaqueles. **No congela la tienda** y su ajuste **no se captura en Kepler**.»
- Controles: `p-toggleswitch` → `formPrueba.set($event); onPruebaChange()`. Valor por omisión: apagado (se reinicia en cada apertura, L1067).

**F5.8 — «Anaqueles de la prueba»** · L504–528
- Cuándo: `formPrueba()`. 13+13: DEPENDE (del interruptor de F5.7).
- Qué muestra: «Anaqueles de la prueba» y uno de cinco estados:
  1. sin almacén: «Elige primero el almacén.»
  2. `anaquelesCargando()`: «Leyendo los anaqueles del mapa…»
  3. `anaquelesError()` (`role="alert"`, icono `pi-exclamation-triangle`): «No se pudieron leer los anaqueles.» + botón «Reintentar»
  4. sin anaqueles (`role="note"`, icono `pi-map`): «Este almacén **no tiene anaqueles en el mapa**. Captúralos primero en Ubicaciones.»
  5. `p-multiselect` → `anaquelesOpts()` (rótulo «{code} · {name} · {n} producto(s)»; opción deshabilitada si `productos === 0`, L722–726); placeholder «Elige de 1 a 3 anaqueles»; filtro «Código o pasillo»; tope `maxAnaqueles` (3). Debajo, `resumenAnaqueles()`: «Elige de 1 a 3. Se cuentan sólo los productos que el mapa pone en esos anaqueles.» o «{n} de 3 anaqueles · hasta {p} productos a contar.»
- Controles: «Reintentar» → `cargarAnaqueles()`; el multiselect → `formAnaqueles.set($event)`.

**F5.9 — «Clase ABC a contar» y «Cuántos productos como máximo»** · L533–551
- Cuándo: `formType() === 'cycle'`. 13+13: NO.
- Qué muestra: «Clase ABC a contar» y: cargando «Leyendo la clasificación ABC del almacén…»; sin almacén «Elige primero el almacén.»; sin ABC (icono de alerta) «Este almacén **no tiene clasificación ABC**, así que no se puede acotar el conteo. Corre **Recalcular ABC** en la pestaña **Cíclico (ABC)**, o abre un conteo **Total**.»; o `p-select` → `abcOptions()` («Clase {k} — {n} productos») + «Cuántos productos como máximo» con `p-inputnumber` (`formMaxItems`, mín. 1, máx. 2000, con botones) + «Toma los de mayor valor del año en la clase elegida. El folio cuenta **sólo** esos productos.»
- Controles: select de clase (omisión «A»), campo numérico (omisión 100).

**F5.10 — «Congelar movimientos»** · L553–559 · 13+13: NO (Cíclico)
- Qué muestra: interruptor + «Congelar movimientos» + «Bloquea pedidos y ajustes en todo el almacén. **En un conteo cíclico normalmente va apagado**: se cuenta sin parar la operación.»
- Controles: `p-toggleswitch` `formFreeze` (al elegir Cíclico se apaga, L1134).

**F5.11 — «Contar dos veces, a ciegas»** · L560–566 · 13+13: NO (Cíclico)
- Qué muestra: interruptor + «Contar dos veces, a ciegas» + «Cada producto lo cuentan dos personas distintas sin ver lo que dice Kepler; si no coinciden, se recuenta.»
- Controles: `p-toggleswitch` `formBlind` (omisión: prendido).

**F5.12 — «Umbral de recuento (%)»** · L568–582 · 13+13: NO (Cíclico)
- Qué muestra: «Umbral de recuento (%)»; `p-inputnumber` (0–100, 2 decimales, placeholder «Sin definir»); «Si los dos conteos coinciden pero difieren de lo que dice Kepler más que este %, el producto se recuenta en vez de darse por bueno.»
- Controles: el campo (`formThreshold`, omisión vacío).

**F5.13 — «Abrir sin umbral, a sabiendas»** · L584–596 · 13+13: NO (Cíclico y `formThreshold() === 0`)
- Qué muestra: interruptor + «Abrir sin umbral, a sabiendas» + «Con 0 se apagan dos cosas: una diferencia grande contra Kepler **se da por buena sola** aunque dos personas hayan contado lo mismo, y el folio **se puede cerrar sin que nadie escriba el motivo** de esa diferencia.»
- Controles: `p-toggleswitch` `formThresholdAck` (omisión: apagado).

**F5.14 — «Contadores (quiénes van a contar)» y «Supervisores responsables»** · L598–611 · 13+13: NO (Cíclico y ASIGNAR)
- Qué muestra: los dos multiselect de F4.3 y F4.4 (mismas opciones y placeholders), sin los textos de ayuda.
- Controles: los dos multiselect (`selCounters`, `selSupervisors`).

**F5.15 — Pie del diálogo** · L614–624
- 13+13: SÍ.
- Qué muestra: «¿Descartar lo capturado?» (reservado; visible con `confirmarDescarte()`); y, si «Abrir el folio» está apagado, el porqué (`porQueNoAbre()`, `role="status"`, L190–203). En un Total: «Elige el almacén.» · «Elige al capitán: firma las actas.» · «Elige de 1 a 3 anaqueles para la prueba.» (En Cíclico: «Leyendo la clasificación ABC…» · «Este almacén no tiene clase ABC que contar.» · «Escribe el umbral de recuento.» · «Con umbral 0, confirma «Abrir sin umbral, a sabiendas».»)
- Controles:
  - «Descartar» (rojo, con borde) → `descartarAbrir()`.
  - «Cancelar» / «Seguir capturando» → `pedirCerrarAbrir()`.
  - «Abrir el folio» (icono `pi-check`) → `open()`; `[loading]="opening()"`, `[disabled]="!puedeAbrir()"`.
- Lo que manda un Total 13+13 (`cuerpoDelTotal`, L156–169): `type: 'full'`, `freeze_movements: true`, `blind_double_count: false`, `recount_threshold_pct: 5`, `captain_user_id`, `method: 'trece_mas_trece'`, y `aisle_ids` si es de prueba. No manda contadores, supervisores ni recontadores: después de abrir se abre solo el diálogo F4.
- `title`: ninguno.

---

## 2. Superficie D — Detalle del folio (`comercial-inventory-session-detail.component.ts`)

Ruta `/almacen/inventory/sessions/:id`, sólo con SUPERVISAR (`app.routes.ts` L2301–2303).

### 2.1 Qué se pinta exactamente con un folio 13+13 que se está contando

Condición: `progress()?.status === 'counting'` y `progress()?.method === 'trece_mas_trece'` (`esTrece()`, L989).

**Quién llega a verlo.** La lista (F3) manda un 13+13 en `counting`/`review` al panel `/trece`, no aquí. A esta pantalla se llega por la liga «Detalle del folio» del panel 13+13 (`comercial-inventory-trece.component.ts` L63, que sólo sale si `!soySupervisor()`), por ligas de otras pantallas (`…-indicadores` L115, `…-ira` L138, `…-teams` L52) o por la URL. Y al cargar:
- el **supervisor asignado** a ese folio 13+13 (en `counting`/`review`) recibe 403 `SUPERVISOR_CIEGO_DEL_13_13` en `GET :id/progress` y la pantalla lo redirige a `/almacen/inventory/sessions/{id}/trece` con `replaceUrl` (L1453–1456; guard del servidor L181–229; `:id/progress` no lleva `@SupervisorDelFolioPuede()`);
- quien está asignado como **contador o recontador** recibe `ERES_CONTADOR_DE_ESTE_FOLIO`: toast «Este folio lo estás contando» / «Te llevamos a tu pantalla de conteo.» y navegación a `/almacen/inventory/count` (L1457–1465);
- los demás con SUPERVISAR (no asignados a ese folio) sí ven la pantalla.

**SE PINTA:**
1. Encabezado en un renglón (`in-head--compacto`): el folio (h1), el tag «Contando», y si es de prueba el tag «PRUEBA» + «Folio de prueba: su ajuste no se captura en Kepler.»; botones «Volver» y recargar (sólo icono) — D3.
2. El aviso «Este folio es un inventario 13+13: su avance y lo que detiene el acta están en su panel.» con la liga «Abrir el panel 13+13» — D6.
3. El plegable «Más del folio: acta de corte, personal, productos y acciones», **cerrado** (`[open]="progress()?.status !== 'counting'"`) — D10. Dentro, al abrirlo:
   - «Acta de corte» (D10.1), si el servidor la entrega;
   - «Notas del folio: N» (D10.2), si hay notas;
   - «Mas acciones» → «Cancelar folio {folio}» (D10.7), sólo con RECONCILIAR;
   - «Interrupciones del conteo» (D10.9) y «Jornadas de conteo del personal» (D10.10), si hay datos;
   - filtro, buscador y línea de ubicaciones (D10.11);
   - la tabla de artículos **con 5 columnas**: «Código», «Producto», «Ubicación», «Estado» y la de acciones vacía (D10.12).

**NO SE PINTA:**
- el panel del supervisor de dos vueltas `app-inventory-supervisor-panel` (D7) ni nada de lo suyo;
- «Falta firmar el acta de la vuelta N» / «Ir a la compuerta» (D8) y el botón de avance de fase (D9): cuelgan de la rama `@else if (progress()?.status === 'counting')`, que el 13+13 no alcanza;
- el riel «En vivo» (D4), la tira de cifras (D5) y la píldora «EN VIVO» del encabezado (todo lo que exige `!ciego()` o `status !== 'counting'`);
- las ligas «Reporte final» y «Ajuste a Kepler»;
- el texto «Para cerrar: firma el acta de cada conteo; lo que nadie encontró pasa a cero después del recuento.» y la lista «Falta para poder cerrar este folio:» (D10.5: la rama del 13+13 contando está vacía, L290–293);
- «Calcular discrepancias» (oculto mientras se cuenta, y además `!esTrece()`) y «Reconciliar» (`!esTrece()` en todo estado);
- el bloque del equipo «Contadores asignados / Supervisores asignados» (D10.8: no sale mientras se cuenta);
- las columnas «Teórico», «C1», «C2», «C3», «Final», «Var.» y los botones «Resolver» y «De dónde viene» de cada renglón (`ciego()`);
- la lista de faltantes, el aviso «La fase cambió; revisa de nuevo.» y «Falta la segunda firma del ajuste.» (sus disparadores no se ofrecen en 13+13: D10.3, D10.4, D10.6).

**Mientras `progress()` aún es nulo** (primera carga, o una lectura fallida que no sea ninguno de los dos códigos de arriba) `esTrece()` es falso y `ciego()` verdadero, sea cual sea el método del folio. Con esas condiciones la plantilla pinta: título «Folio», el plegable **abierto**, «Calcular discrepancias», «Reconciliar» (deshabilitado: `bloqueado()` es verdadero sin `progress`) y «Mas acciones» con RECONCILIAR, y el bloque del equipo con ASIGNAR. Es lectura de condiciones, no algo visto en pantalla.

### 2.2 Índice

| id | Nombre | Líneas | ¿13+13? contando | ¿13+13? otros estados |
|---|---|---|---|---|
| D1 | Avisos emergentes (`p-toast`) | 120 | DEPENDE (evento) | DEPENDE |
| D2 | Confirmación «Reconciliar inventario» (`p-confirmdialog`) | 121 (texto 1527–1532) | NO | NO («Reconciliar» no se ofrece) |
| D3 | Encabezado del folio | 124–151 | SÍ | SÍ |
| D4 | Riel «En vivo» | 157–189 | NO | DEPENDE (sólo en revisión) |
| D5 | Tira de cifras (`app-metric-strip`) | 193–195 | NO | SÍ |
| D6 | Aviso «Este folio es un inventario 13+13…» | 204–211 | **SÍ** | NO |
| D7 | Panel del supervisor de dos vueltas (hijo, D7.1–D7.18) | 212–213 | NO | NO |
| D8 | «Falta firmar el acta de la vuelta N» | 217–222 | NO | NO |
| D9 | Botón de avance de fase | 223–227 | NO | NO |
| D10 | Plegable «Más del folio: acta de corte, personal, productos y acciones» | 236–607 | SÍ (cerrado) | SÍ (abierto) |
| D10.1 | «Acta de corte» (hijo, D10.1.1–D10.1.7) | 238 | DEPENDE (servidor) | DEPENDE (servidor) |
| D10.2 | «Notas del folio: N» | 241–248 | DEPENDE (hay notas) | DEPENDE |
| D10.3 | Aviso «La fase cambió; revisa de nuevo.» | 257–259 | NO | NO |
| D10.4 | Lista de faltantes «Faltan N producto(s)…» | 260–280 | NO | NO |
| D10.5 | Qué falta para cerrar (3 ramas) | 290–323 | NO (rama vacía) | DEPENDE (revisión + lo que mande el servidor) |
| D10.6 | «Falta la segunda firma del ajuste.» | 326–333 | NO | NO |
| D10.7 | Acciones del folio | 336–381 | DEPENDE (RECONCILIAR; sólo «Mas acciones») | DEPENDE (revisión + RECONCILIAR) |
| D10.8 | Equipo: «Contadores asignados» / «Supervisores asignados» | 391–410 | NO | DEPENDE (revisión + ASIGNAR) |
| D10.9 | «Interrupciones del conteo» | 413–438 | DEPENDE (hay eventos) | DEPENDE |
| D10.10 | «Jornadas de conteo del personal» (tabla) | 441–465 | DEPENDE (hay jornadas) | DEPENDE |
| D10.11 | Filtro, buscador y avisos de la lista | 468–530 | SÍ | SÍ |
| D10.12 | Tabla de artículos (y sus 3 estados vacíos) | 533–606 | SÍ (5 columnas) | SÍ (11 columnas) |
| D11 | Panel lateral «De dónde viene» (`app-side-peek`) | 612–614 | NO | DEPENDE (renglón en discrepancia o resuelto) |
| D11.1 | Rastro del renglón (hijo `app-inventory-trail`) | 613 | NO | DEPENDE (ídem) |
| D12 | Diálogo «Resolver item» | 617–645 | NO | DEPENDE (revisión + renglón en discrepancia o resuelto) |
| D13 | Diálogo del motivo («Cancelar folio {folio}» / «Avanzar con productos sin contar») | 655–686 | DEPENDE (sólo modo cancelar, RECONCILIAR) | DEPENDE (ídem, no terminal) |

### 2.3 Fichas

**D1 — Avisos emergentes (`p-toast`, compartido)** · L120
- 13+13: DEPENDE (del evento). Mensajes (resumen → detalle, línea):
  - success «Conteo cerrado — en revisión» o «Fase {n} habilitada» (L1313) — no en 13+13 (el avance no se ofrece).
  - info «El folio ya avanzó» → mensaje del servidor (L1329) · warn «No se pudo avanzar» (L1333) — no en 13+13.
  - success «Asignados {n} contadores» / «…supervisores» (L1406) · warn «No se guardó» (L1407).
  - info «Este folio lo estás contando» → «Te llevamos a tu pantalla de conteo.» (L1458–1462).
  - error «No tienes permiso para ver el avance» / «Error al cargar avance» (L1468–1471).
  - error «No tienes permiso para ver los artículos» / «Error al cargar items» (L1504–1507).
  - info «Discrepancias calculadas» → «{r} resueltos · {d} discrepancias» (L1519) · warn «Error» (L1522).
  - success «Folio {folio} reconciliado» → «{n} ajustes · delta neto {x}» (L1542) · warn «No se reconcilió» (L1552).
  - success «Ajuste aprobado» → «Quien reconcilia ya puede cerrar.» (L1569) · warn «No se aprobó» (L1572).
  - info «Folio {folio} cancelado» / «Folio cancelado» (L1597) · warn «No se canceló» (L1603).
  - success «Item resuelto» (L1627) · warn «Error» (L1630).

**D2 — Confirmación «Reconciliar inventario» (`p-confirmdialog`, compartido)** · L121; texto en L1527–1532
- Cuándo: al pulsar «Reconciliar» (D10.7). 13+13: NO (ese botón lleva `!esTrece()`).
- Qué muestra: título «Reconciliar inventario»; «Esto ajusta el stock teórico al físico contado y genera los movimientos. No se puede deshacer. ¿Continuar?»
- Controles: «Reconciliar» → `reconcile()`; «Cancelar».

**D3 — Encabezado del folio** · L124–151
- Cuándo: siempre. Con `progress()?.status === 'counting'` lleva la clase `in-head--compacto` (un renglón).
- 13+13: SÍ.
- Qué muestra:
  - h1 → `progress()?.folio || 'Folio'`.
  - `p-tag` de estado → `statusLabel($safeNavigationMigration(progress()?.status))` (texto literal de la plantilla, L128): «Abierto» / «Contando» / «Revisión» / «Por reconciliar» / «Reconciliado» / «Cancelado» (L1634–1636).
  - Si `progress()?.es_prueba`: `p-tag` «PRUEBA» + «Folio de prueba: su ajuste no se captura en Kepler.»
  - Píldora «EN VIVO» (con punto) → si `live() && progress()?.status !== 'counting'` (`live` = socket conectado, L876). En 13+13 contando: no.
- Controles:
  - Liga «Reporte final» (icono `pi-chart-bar`) → `/almacen/inventory/sessions/{id}/indicadores`; si `status` es `review` o `reconciled`.
  - Liga «Ajuste a Kepler» (icono `pi-send`) → `/almacen/inventory/sessions/{id}/ajuste`; si `status === 'reconciled'` y `type === 'full'`.
  - Botón «Volver» (icono `pi-arrow-left`) → `routerLink="/almacen/inventory/sessions"`.
  - Botón **sólo icono** `pi-refresh`, sin rótulo, sin `aria-label` y sin `title` → `load()`; `[loading]="loading()"`.
- Ayuda sólo en `title`: píldora «EN VIVO» → «Monitoreo en vivo activo» (L138).

**D4 — Riel «En vivo»** · L157–189
- Cuándo: `!isTerminal() && !ciego()` → folio no `reconciled`/`cancelled` y estado distinto de `open`/`counting`/desconocido; en la práctica, `review` (o `ready_to_reconcile`).
- 13+13: contando NO · revisión SÍ · cerrado NO.
- Qué muestra: «En vivo» (icono `pi-bolt`); contador `liveFeed().length` si hay; por cada evento (máx. 50, L1244): `e.product_name`, `{{ e.username }} · {{ e.at | date:'HH:mm:ss' }}`, cantidad `e.qty | number:'1.0-3'`, y `p-tag` `slotLabel(e.slot)` → «1er» / «2do» / «reconteo». Vacío: «Esperando conteos…» (con `live()`) o «Conectando al monitoreo…».
- Controles: botón sólo icono (chevron), `aria-label` «Mostrar feed en vivo» / «Ocultar feed en vivo» → `feedCollapsed.set(!feedCollapsed())`.
- `title`: ninguno.

**D5 — Tira de cifras (`app-metric-strip`, compartido)** · L193–195
- Cuándo: `!ciego()` (estado conocido y distinto de `open`/`counting`). `ariaLabel="Avance del conteo"`.
- 13+13: contando NO · otros estados SÍ.
- Qué muestra (`kpiItems()`, L902–981):
  - «Contados» → `{trabajoHecho}/{trabajoTotal}` (con una vuelta: `counted_once`/`total`).
  - «Sin contar» (con sufijo « (vuelta N de 2)» sólo si `blind_double_count`) → `total − hechoEstaVuelta`.
  - «Discrepancias» → `p.discrepancies`.
  - «Valor en riesgo a costo sin IVA» → `+p.value_at_variance` (moneda).
  - Si el servidor no manda un dato: «—» con chip «no medido».
  - La rama «sin permiso / no se pudo leer» (L907–916) exige `progress()` nulo; con `progress()` nulo `ciego()` es verdadero (L65–67) y esta tira no se pinta.
- Controles: ninguno propio.
- Ayuda sólo en `title`: en `app-metric-strip` la `stateNote` sale únicamente como `title` del chip de estado, y el chip sólo existe si el ítem trae `state` (`metric-strip.component.ts` L142–143, L431–436). «El servidor no mandó este dato.» queda como `title` del chip «no medido». Las notas de «Contados» («Productos del folio.» / «Productos, sobre las DOS vueltas del conteo ciego.», L960) van en un ítem sin `state`.

**D6 — Aviso del 13+13** · L204–211
- Cuándo: `progress()?.status === 'counting' && esTrece()`.
- 13+13: **SÍ** (sólo contando).
- Qué muestra (`role="status"`, icono `pi-sitemap`): «Este folio es un inventario 13+13: su avance y lo que detiene el acta están en su panel.»
- Controles: liga «Abrir el panel 13+13» → `['/almacen/inventory/sessions', countId, 'trece']`.
- `title`: ninguno.

**D7 — Panel del supervisor de dos vueltas (`app-inventory-supervisor-panel`, hijo propio)** · L212–213
- Cuándo: `progress()?.status === 'counting'` y **no** 13+13.
- 13+13: NO (ni contando ni en otro estado). Sus apartados van en 2.4.

**D8 — «Falta firmar el acta de la vuelta N»** · L217–222
- Cuándo: misma rama que D7 y `actaPendiente()` (bloqueo `sin_acta_de_cobertura` del servidor, L74–80). 13+13: NO.
- Qué muestra: icono `pi-lock` + «Falta firmar el acta de la vuelta {{ progress()?.current_pass }}.»
- Controles: liga «Ir a la compuerta» (`href="#compuerta-del-folio"`) → `irACompuerta($event)`.

**D9 — Botón de avance de fase** · L223–227
- Cuándo: misma rama que D7, sin acta pendiente y `canAdvance()` (`pass_coverage_pct >= 100`, L1178–1181). 13+13: NO.
- Controles: botón con rótulo `advanceLabel()` → «Avanzar a Fase 2 (conteo ciego)» o «Cerrar conteo y revisar» (icono `pi-arrow-right`) → `advancePass()`; `[loading]="advancing()"`.

**D10 — Plegable «Más del folio: acta de corte, personal, productos y acciones»** · L236–607
- Cuándo: siempre (`<details>`); abierto si `progress()?.status !== 'counting'`, cerrado mientras se cuenta.
- 13+13: SÍ (cerrado mientras se cuenta; abierto en los demás estados).
- Qué muestra: el rótulo «Más del folio: acta de corte, personal, productos y acciones» y dentro D10.1–D10.12.
- Controles: el `<summary>` (abre/cierra) → `alAbrirMas($event)`; al abrirlo por primera vez pide los artículos (L1481–1485).
- `title`: ninguno.

**D10.1 — «Acta de corte» (`app-inventory-cut-act`, hijo propio)** · L238
- Cuándo: siempre que el hijo no se oculte: se oculta si `GET :id/cut-act` contesta 409 o 403 (L273). El servidor contesta 409 si el folio no es `full`, si el almacén no tiene clave de Kepler o si no hay hora de corte ni de apertura (`inventory-cut-act.service.ts` L76–85); no mira el método.
- 13+13: DEPENDE (de esa respuesta; un 13+13 es `full`). Apartados en 2.5.

**D10.2 — «Notas del folio: N»** · L241–248
- Cuándo: `notasDelFolio().length` (`progress().notes` partido por línea, L83–85). 13+13: DEPENDE (de que haya notas).
- Qué muestra: `<details>` con «Notas del folio: {{ notasDelFolio().length }}» y una viñeta por nota.
- Controles: el `<summary>`.

**D10.3 — Aviso de fase cambiada** · L257–259
- Cuándo: `avisoFase()`; sólo se llena si la fase cambia con la lista D10.4 abierta (L1428–1433). 13+13: NO (D10.4 no se abre en 13+13).
- Qué muestra: «La fase cambió; revisa de nuevo.»

**D10.4 — Lista de faltantes** · L260–280
- Cuándo: `faltantes().length`; sólo la llena el error `FASE_INCOMPLETA` de `advancePass()` (L1319–1323), que se dispara desde D9. 13+13: NO.
- Qué muestra: «**Faltan {{ totalFaltantes() }} producto(s) por contar en la fase {{ faseDelPanel() }}**»; « — se listan los primeros {n}» si hay más; por producto: `f.rack`, `f.sku`, `f.nombre` y « · en {n} pasillos» si `tramos > 1`.
- Controles: «Avanzar igual» → `avanzarIgual()` (abre D13); «Cerrar» → `faltantes.set([])`.

**D10.5 — Qué falta para cerrar** · L290–323
- Tres ramas excluyentes:
  1. `esTrece() && status === 'counting'` (L290–293): **no pinta nada**.
  2. `esTotal() && status === 'counting'` (L294–295): «Para cerrar: firma el acta de cada conteo; lo que nadie encontró pasa a cero después del recuento.»
  3. `!isTerminal() && progress()` (L296–323): si `pr.bloqueos?.length`: «**Falta para poder cerrar este folio:**» + una viñeta `b.mensaje` por bloqueo; con `b.code === 'sin_causa'` un botón «Ver diferencias»; con `sin_acta_de_cobertura` el texto «Se firma en la compuerta, mientras se cuenta.»; y, sólo si `pr.total && !esTotal()`, «Van {counted_once} de {total} contados ({coverage_pct}%). Un folio se cierra completo o se cancela: lo no contado no se toma como cero.» Si no hay bloqueos y `pr.puede_reconciliar`: «Todo contado y resuelto: el folio se puede reconciliar.»
- 13+13: contando NO (rama 1) · revisión DEPENDE: cae en la rama 3 y su contenido es lo que el servidor mande en `bloqueos` / `puede_reconciliar` para un 13+13 — **NO DETERMINADO** (no leí `getProgress`). La línea «Van X de Y contados…» no sale (un 13+13 es total).
- Controles: «Ver diferencias» → `verDiferencias()` (pone el filtro en «Discrepancias» y recarga).

**D10.6 — «Falta la segunda firma del ajuste.»** · L326–333
- Cuándo: `aprobacionRequerida()`; sólo se llena con el error `APROBACION_REQUERIDA` de `reconcile()` (L1548–1550). 13+13: NO («Reconciliar» no se ofrece).
- Qué muestra (`role="alert"`): «**Falta la segunda firma del ajuste.**» + el mensaje del servidor o «Otra persona con la llave de reconciliar tiene que aprobarlo.»
- Controles: «Aprobar ajuste» → `aprobarAjuste()`; `[disabled]="aprobando()"`.

**D10.7 — Acciones del folio** · L336–381
- Cuándo: `!isTerminal()`.
- 13+13: DEPENDE — con folio no terminal sólo queda «Mas acciones», y sólo con RECONCILIAR.
- Controles:
  - «Calcular discrepancias» (icono `pi-calculator`) → `compute()`; si `progress()?.status !== 'counting' && !esTrece()`. 13+13: no.
  - «Reconciliar» (icono `pi-check-circle`) → `confirmReconcile()` (abre D2); si `canReconcile() && !esTrece()`; `[disabled]="bloqueado()"`. 13+13: no.
  - «Mas acciones» (texto literal, sin tilde) → `verRiesgo.set(true)`; si `canReconcile()` y aún no se pidió.
  - «Cancelar folio {{ progress()?.folio }}» (rojo, icono `pi-times`) → `confirmCancel()` (abre D13 en modo cancelar); aparece tras «Mas acciones».
- Ayuda sólo en `pTooltip`: «Reconciliar» → `bloqueoResumen()` (L1085–1094): «No puedes cerrar este folio: tu puesto no incluye la reconciliación.» · «No se pudo leer el avance del folio, así que no se puede cerrar. Vuelve a cargar.» · «No se puede cerrar todavia: » + los mensajes de los bloqueos.

**D10.8 — Equipo del folio** · L391–410
- Cuándo: `canAssign() && !isTerminal() && progress()?.status !== 'counting'`.
- 13+13: contando NO · revisión DEPENDE (ASIGNAR) · cerrado NO.
- Qué muestra:
  - «Contadores asignados» → `p-multiselect` `counterOpts()` (rótulo `u.nombre || u.username`, L1387), placeholder «Todos (folio abierto)»; texto «Si no asignas ninguno, cualquiera con permiso de contar puede contar este folio.»
  - «Supervisores asignados» → `p-multiselect` `supervisorOpts()`, placeholder «Sin asignar»; texto «Responsables de este inventario (informativo).»
  - Este bloque no tiene lista de «Recontadores de fuera» ni «Capitán».
- Controles: cada multiselect guarda al cerrarse su panel → `saveAssign('counter')` / `saveAssign('supervisor')`.

**D10.9 — «Interrupciones del conteo»** · L413–438
- Cuándo: `interruptions()?.events?.length`. 13+13: DEPENDE (de que haya eventos; no determiné si el conteo de un 13+13 los genera).
- Qué muestra: icono `pi-eye-slash`, «Interrupciones del conteo», «el contador salió de la app / bloqueó el celular durante el folio»; por persona: `u.username || 'Contador'` y «{n} salida(s) · {total} total · máx {máx}» (`fmtDuration`); línea de tiempo (primeros 12): `e.left_at | date:'dd/MM HH:mm:ss'`, `e.username || '—'`, `fmtDuration(e.duration_seconds)`.
- Controles: ninguno.

**D10.10 — «Jornadas de conteo del personal»** · L441–465
- Cuándo: `sessions().length`. 13+13: DEPENDE (de que haya jornadas; mismo «no determiné»).
- Qué muestra — tabla (`p-table`):

| # | Encabezado literal | Expresión de la celda |
|---|---|---|
| 1 | «Contador» | `s.username \|\| '—'` |
| 2 | «Fase» | `s.pass` |
| 3 | «Inició» | `s.started_at \| date:'dd/MM HH:mm'` |
| 4 | «Terminó» | `s.finished_at ? (s.finished_at \| date:'dd/MM HH:mm') : '·'` |
| 5 | «Estado» | `p-tag` «Terminó» (si `s.status === 'finished'`) o «Contando» |
| 6 | «SKUs» | `s.items_counted` |
| 7 | «Unidades» | `s.units_counted` |
| 8 | «Interrup.» | `s.interruptions` + « ({duración})» si `s.interrupt_seconds`; clase `in-var-neg` si > 0 |

- Controles: ninguno.

**D10.11 — Filtro, buscador y avisos de la lista** · L468–530
- Cuándo: siempre (dentro del plegable). 13+13: SÍ.
- Qué muestra:
  - `p-selectbutton` con «Todos» · «Discrepancias» · «Resueltos» · «Contados» · «Pendientes» (L1131–1137).
  - Campo de búsqueda: rótulo sólo para lector «Buscar un articulo en todo el folio»; placeholder «Busca por nombre, código de barras o ubicación».
  - Con texto buscado: «**{items().length}** de **{totalDelFolio()}** articulos del folio coinciden.» + «**Hay mas de los que caben: afina la busqueda.**» si `listaTopada()`.
  - Sin búsqueda y `listaTopada()` (2,000 renglones y el folio declara más): «Se muestran **{n}** de **{total}** articulos: **{resto}** no caben en esta lista. Para llegar a uno de esos, **buscalo arriba** por nombre o SKU.»
  - Si `ubicacionesFaltantes() !== null`: «**{progress()?.located}** de **{totalDelFolio()}** productos tienen ubicación.» + liga «Asignar las otras {n}» si faltan.
- Controles: el selector → `load()`; el campo → `buscar($event)` (300 ms después, `loadItems()`); botón «Limpiar» (icono `pi-times`) si hay texto → `limpiarBusqueda()`; liga «Asignar las otras {n}» → `/almacen/ubicaciones/asignacion`.
- `title`: ninguno.

**D10.12 — Tabla de artículos** · L533–606
- Cuándo: siempre (dentro del plegable). `[loading]="loading()"`, `scrollHeight="flex"`. Fila resaltada (`in-row-disc`) si `it.status === 'discrepancy'`.
- 13+13: SÍ — contando con 5 columnas (1, 2, 3, 10, 11); en los demás estados con las 11.
- Columnas:

| # | Encabezado literal | Expresión de la celda | Se oculta con `ciego()` |
|---|---|---|---|
| 1 | «Código» | `it.sku \|\| '—'` | no |
| 2 | «Producto» | `it.product_name \|\| '—'` | no |
| 3 | «Ubicación» | `it.location \|\| '—'` | no |
| 4 | «Teórico» | `it.expected_qty \| number:'1.0-3'` | sí |
| 5 | «C1» | `(it.count_1 \| number:'1.0-3') ?? '·'` | sí |
| 6 | «C2» | `(it.count_2 \| number:'1.0-3') ?? '·'` | sí |
| 7 | «C3» | `(it.count_3 \| number:'1.0-3') ?? '·'` | sí |
| 8 | «Final» | `(it.final_qty \| number:'1.0-3') ?? '·'` en negrita | sí |
| 9 | «Var.» | signo + `it.variance \| number:'1.0-3'`, o «·»; clases `in-var-neg` / `in-var-pos` | sí |
| 10 | «Estado» | `p-tag` `itemStatusLabel(it.status)` → «Pendiente» / «Contado» / «Discrepancia» / «Resuelto» | no |
| 11 | (sólo lector: «Acciones») | botones de abajo | no (los botones sí) |

- Estados vacíos (L586–605, `colspan` 5 u 11):
  - `itemsFalla() === 'sin_permiso'`: «No puedes ver los artículos de este folio.» / «Tu puesto no incluye el detalle del conteo. Pídeselo a quien lo supervisa.»
  - `itemsFalla() === 'error'`: «No se pudieron cargar los artículos.» / «No es que el folio esté vacío: la consulta falló. Vuelve a cargar.»
  - si no: «Sin items para este filtro.»
- Controles por renglón:
  - Botón **sólo icono** `pi-pencil`, sin `aria-label` → `openResolve(it)` (abre D12); si `!ciego() && !isTerminal()` y el renglón está en `discrepancy` o `resolved`.
  - Botón sólo icono `pi-history`, `aria-label` «De dónde viene {producto}» → `abrirRastro(it)` (abre D11); si `!ciego()` y el renglón está en `discrepancy` o `resolved` (también con el folio cerrado).
- Ayuda sólo en `pTooltip`: lápiz → «Corregir» (renglón resuelto) o «Resolver» (L576), que es su único nombre; historial → «De dónde viene» (L581).

**D11 — Panel lateral «De dónde viene» (`app-side-peek`, compartido)** · L612–614
- Cuándo: `rastroAbierto()`; lo abre el botón de historial de D10.12. Ancho 520.
- 13+13: contando NO · otros estados DEPENDE (de que haya renglones en discrepancia o resueltos).
- Qué muestra: título «De dónde viene»; subtítulo `rastroDe()?.product_name || rastroDe()?.sku`; dentro, D11.1.
- Controles: el cierre del componente compartido (`aria-label="Cerrar"`).

**D11.1 — Rastro del renglón (`app-inventory-trail`, hijo propio)** · `inventory-trail.component.ts` L30–55
- 13+13: igual que D11.
- Qué muestra: píldora «Leído» (`app-freshness-pill`, `r.lectura.leido_en`); `it.nombre || it.sku || 'Producto sin ficha'` + «SKU {sku}»; «Libro al corte {cant(libro_al_corte, unidad)} · contado {cant(contado, unidad)}» (o «sin contar») + «**diferencia {±cant}**»; «De dónde viene» (h3) + lista `pasos()`; «Qué se hace» (h3) + «**Causa: {causa || 'sin causa asignada'}.**» + `r.que_se_hace?.texto || 'Todavía no se sabe: falta la causa.'`
- Estados: `app-load-state` (cargando con 4 renglones de esqueleto; error «No se pudo leer el rastro» con reintento → `cargar()`).
- Controles: sólo el reintento del componente compartido.

**D12 — Diálogo «Resolver item»** · L617–645
- Cuándo: `resolveVisible()`; lo abre el lápiz de D10.12. Modal, 420 px.
- 13+13: contando NO · revisión DEPENDE (renglón en discrepancia o resuelto) · cerrado NO.
- Qué muestra: título «Resolver item»; `resolveItem()?.product_name`; «Teórico: **{expected_qty}** · C1: {count_1 o —} · C2: {count_2 o —} · C3: {count_3 o —}»; si se contó en otra unidad (icono `pi-info-circle`): «Se contó en {unidades}; las cifras de arriba ya están convertidas.»; «Cantidad física final»; «Motivo de la varianza»; «Nota (detalle libre)».
- Controles: `p-inputnumber` (`resolveQty`, mín. 0; omisión `final_qty`, o `count_1`); `p-select` `reasonCodes()` (placeholder «Clasificar (opcional)», con borrar); campo de texto (placeholder «Opcional»); «Cancelar» → cierra; «Guardar» (icono `pi-check`) → `saveResolve()`, `[disabled]="resolveQty() === null"`, `[loading]="resolving()"`.
- `title`: ninguno.

**D13 — Diálogo del motivo** · L655–686
- Cuándo: `motivoModo() !== null`. Modo `cancelar`: desde «Cancelar folio {folio}» (D10.7). Modo `avanzar`: desde «Avanzar igual» (D10.4). Modal, 30 rem; al abrir pone el foco en el campo.
- 13+13: DEPENDE — sólo el modo cancelar (RECONCILIAR y folio no terminal); el modo avanzar NO.
- Qué muestra:
  - Título: «Cancelar folio {folio}» o «Avanzar con productos sin contar».
  - Modo cancelar: «Se descarta el conteo de todo el equipo. No se ajusta ninguna existencia y no hay forma de reabrirlo.»
  - Modo avanzar: «Quedan {n} producto(s) sin contar. Quedan declarados como NO CONTADOS (no se toman como cero) y habrá que resolverlos uno por uno antes de reconciliar.»
  - «Motivo» y, debajo: «Faltan {n} caracteres.» (mínimo 10, L40) + «Tu nombre, la hora[ y los pasillos donde faltaban (de las ubicaciones capturadas)] se anotan solos. Enter confirma.»
- Controles: campo de texto (`maxlength` 500; Enter → `confirmarMotivo()`); «No cancelar» / «Mejor los cuento» → `cerrarMotivo()`; «Cancelar folio» (rojo, `pi-times`) / «Avanzar igual» (`pi-arrow-right`) → `confirmarMotivo()`, deshabilitado mientras `faltanMotivo() > 0` o hay envío en curso.
- `title`: ninguno.

### 2.4 Hijo `app-inventory-supervisor-panel` (D7.x) — todo NO en 13+13

`inventory-supervisor-panel.component.ts`, plantilla L131–618. Sólo se monta en dos vueltas mientras se cuenta. Se lista por completitud.

| id | Nombre | Líneas | Cuándo se ve | Qué muestra | Controles |
|---|---|---|---|---|---|
| D7.1 | Ancla (zona, conteo, edad del dato) | 136–152 | siempre | «Capitán · todas las zonas» / «Tu zona: {zonas}» / «Sin zona asignada · ves toda la tienda»; `textoConteos()` o «Conteo: —»; `edad().texto` | «Actualizar» → `cargar()` (sólo con dato viejo) |
| D7.2 | «Zonas de los supervisores» | 155–170 | rol capitán, `z.medido` y hay supervisores | por supervisor: nombre + multiselect de zonas (placeholder «Toda la tienda») + mensaje `msg('zonas:…')` | `<summary>`; multiselect → `asignarZonas(...)` |
| D7.3 | Falla de la cola | 172–176 | `lecturaCola() === 'error'` | «No se pudo leer la cola de anaqueles.» | «Reintentar» → `cargar()` |
| D7.4 | Falla de «otra unidad» | 177–181 | `lecturaSinEq() === 'error'` | «No se pudo leer qué productos se contaron en otra unidad.» | «Reintentar» → `cargar()` |
| D7.5 | Aviso de alcance | 182 | `compuerta()?.alcance?.aviso` | el texto del servidor | — |
| D7.6 | Selector de zona (`app-segmented`) | 185–187 | `puedeElegirZona()` | `opcionesZona()` | elegir zona → `zonaElegida.set` |
| D7.7 | Mensaje general | 188 | `msg('general')` | `m.texto` | — |
| D7.8 | Estado de carga (`app-load-state`) | 190 | `cargando() && !compuerta()` / `error()` | compartido | reintento → `cargar()` |
| D7.9 | Franja de estado y acción principal | 200–209 | hay compuerta | `estado().frase` (p. ej. «…: X de Y anaqueles cerrados…», «Acta del … firmada.», `…logic.ts` L475–494); mensajes `msg('fase')`, `msg('firma')` | botón `estado().textoAccion` («Empezar el 2.º conteo» / «Pasar a revisar diferencias» / «Firmar el acta») → `accionPrincipal()` |
| D7.10 | Bloque para firmar | 210–221 | fase `antes_de_firmar` y acta sin firmar | `c.frescura.texto`; `c.veredicto.texto`; «Quedará escrito que no se hizo: {…}.»; «Firma: **{firmante}** (la sesión abierta en este aparato).»; plegable «Ver las revisiones» (contiene D7.13) | `<summary>` |
| D7.11 | «Por resolver» | 223–247 | hay compuerta | avisos `**{titulo}** · {detalle}` (máx. 5); «Puede faltar algo: no se pudo leer todo.»; «—» si no se pudo leer | botón `a.boton` por aviso («Ver el anaquel», «Ir con {nombre}», «Pasar a la unidad de Kepler», «Mandar recontador»); «Ver N aviso(s) más» |
| D7.11a | Aviso de productos sin nombre (`app-inventory-sin-nombre-aviso`) | hijo L72–106 | según lectura | «{título}» · «no se puede firmar el acta hasta ponerles nombre»; por renglón «{dónde} · código {barcode} · {cantidad} {unidad} · anotó {nombre}» + «Ya se sabe: es {producto} (lo identificó …)»; «Hay N más en otras zonas: los atiende su supervisor.»; «Productos sin nombre: no se pudo saber si hay.»; «No se pudo leer los productos sin nombre.» | «Confirmar»; «Ponerle nombre» / «Es otro»; «Reintentar» |
| D7.11b | Diálogo «Ponerle nombre» | hijo L109–142 | `elegido()` | «{cantidad} {unidad} en {dónde} · código {barcode}»; «¿Es alguno de estos?» + sugeridos; «Escribe el nombre del producto» (placeholder «Ej. kinder delice»); «Buscando…»; candidatos; «No encontré productos del folio con ese nombre. Prueba con otra palabra (la marca o el tamaño).» | «Es este» (sugeridos); campo de búsqueda; «Buscar»; «Es este» (candidatos) |
| D7.12 | Mapa «Anaqueles de {alcance}» | 252–281 | fase distinta de `antes_de_firmar` | líneas de avance; por zona, un cuadro por anaquel: código, estado corto con icono, y quién lo tiene; «Toca un anaquel para ver quién lo tiene y qué falta.»; «—» sin dato | cada cuadro (botón, `aria-label` «Anaquel {código}: {estado}… Ver el detalle») → `abrirAnaquel(a.id)` |
| D7.13 | Compuerta «Antes de firmar el acta del {conteo}» | 287–390 | dentro de «Ver las revisiones» | «{cumplidas} de {de} revisiones cumplidas. {texto}»; aviso de frescura; por condición: número, nombre, cifra y tag de estado; al abrirla, ayuda + universo | cada condición (botón) → `alternarCond(k.clave)` |
| D7.13a | Condición «fuera de recorrido» | 306–317 | condición abierta | «Tránsito» / «Camionetas de ruta» / «Mercancía de terceros»: declaración o «Sin declarar»; «Escribe qué hay, o «no hay».» | campo (placeholder «Qué hay (o «no hay»)»); «Guardar lo que hay» → `declarar(tipo)` |
| D7.13b | Condición «muestra por zona» | 318–326 | condición abierta | zona + `textoMuestra(z)` | «Revisar una muestra de {zona}» → `abrirMuestra(z)` |
| D7.13c | Lista de productos de una condición | 327–382 | condición abierta con productos | «Quién va a buscar» + «Se queda elegida para los siguientes productos.»; por producto: rótulo, chip («Faltó en un anaquel» / «Negativo en Kepler y nadie lo contó» / «Kepler lo tiene y nadie lo contó» / «Contado y Kepler no lo tiene»), detalle, «Buscar en el anaquel: …», «No lo recuenta: … (ya lo contó)»; «Se muestran N de M productos.» | select «Quién va a buscar»; «Ver el anaquel»; select «Otra persona»; «Sí está»; «No está»; «De dónde viene» (sólo con acta firmada) |
| D7.14 | Cajón «De dónde viene · {producto}» (`p-drawer`) | 393–396 | `rastroAbierto()` | `app-inventory-trail` (igual que D11.1) | cierre del componente |
| D7.15 | Cajón «Anaquel {código} · {zona}» (`p-drawer`) | 398–526 | `anaquel()` | por conteo: «Primer/Segundo conteo · {estado}», «Lo tiene», «Lo cerró», «Vacío confirmado», «Liberado», «Capturas», «Quién estuvo»; «Este conteo sigue abierto: no se muestran cantidades.»; «Nivel por nivel: X de Y listos» con cada nivel; «Capturados sin decir el nivel: N»; listas de respaldo «Productos capturados aquí: N» y «Productos que el mapa pone aquí y nadie ha capturado: N»; «**Primero:** ve con {persona} al anaquel…»; «**¿Liberar {código}?** …Toca el motivo:»; «Últimas N de M capturas» | «Reintentar» (nivel por nivel); «Liberar el anaquel {código}»; motivos «Ya no puede seguir» / «Se fue a otra tarea» / «Terminó su turno»; «No, déjalo»; «Capturas en vivo» / «Actualizar capturas en vivo» |
| D7.16 | Cajón de una persona (`p-drawer`) | 529–562 | `personaAbierta()` — en la plantilla no hay ninguna llamada a `abrirPersona` (sólo su definición, L876) | «Dónde está», «Última captura», «Hoy»; «**Aviso:** lleva N min sin capturas…»; «Capturas por hora»; «Su recorrido de hoy» | liga con el código del anaquel → `abrirAnaquel(...)` |
| D7.17 | Diálogo «Muestra de {zona}» | 565–588 | `muestra()` | «Ve a cada anaquel y contesta lo que ves. Si hay más de {n} diferencias, la zona se recuenta entera, con otro equipo.»; «La muestra anterior falló. Ésta es la ronda {n}.»; por renglón «{ubicación} · {producto}» + «¿Está en el anaquel?»; «Contestados N de M productos.»; «Contesta al menos un producto.» | «Sí»; «No»; «Guardar la muestra» |
| D7.18 | Diálogo «Pasar a la unidad de Kepler» | 594–617 | `fijarAbierto()` | «Motivo» + «Se contó en otra unidad. Cámbialo sólo si la diferencia es por otra cosa.»; «Se contaron en una unidad distinta a la que usa Kepler. Ve al producto y escribe cuánto hay en total en la unidad que pide cada uno.»; por producto «Se contó en {unidad} · Kepler lo lleva en {base}»; «No queda ninguno por fijar.» | select «Motivo»; campo numérico «Total en {base}»; «Guardar» → `fijar(r)` |

Ninguno de estos apartados tiene ayuda sólo en `title`/`pTooltip` (conteo: 0 en la plantilla).

### 2.5 Hijo `app-inventory-cut-act` (D10.1.x) — DEPENDE en 13+13 (de que el servidor entregue el acta)

`inventory-cut-act.component.ts`, plantilla L51–188.

| id | Nombre | Líneas | Cuándo se ve | Qué muestra | Controles |
|---|---|---|---|---|---|
| D10.1.1 | Cabecera «Acta de corte» | 57–83 | hay acta | «Acta de corte» (icono `pi-file`); «Corte **{a.corte}**»; «(hora de apertura: el folio es anterior al registro del corte)» si `corte_origen === 'apertura'`; «· Capitán: **{a.captain_name \|\| 'sin capitán'}**»; píldora «Kepler visto» (`fr.ultima_captura_vista`); «Imprime y firma: capitán y encargado.» | «Ver acta» / «Ocultar» → `abierto.set(!abierto())`; «Imprimir» (icono `pi-print`) → `imprimir()` (abre otra ventana con el acta y sus firmas) |
| D10.1.2 | Tira de 3 cifras (`app-metric-strip`) | 85 | hay acta | «En el minuto del corte» (sub «decidir de qué lado van») · «Traspasos en camino» (sub «no cuentan en ninguna tienda») · «Capturados tarde» (sub «fecha anterior, captura después»); «—» con chip «no medido» si la sección no se leyó | — |
| D10.1.3 | «Último documento antes del corte y primero después» | 89–124 | `abierto()` | tabla (abajo); «NO MEDIDO: {error}»; «Sin documentos en los {n} días previos ni después del corte.» | — |
| D10.1.4 | «Tránsito al corte (embarques entre sucursales sin recibir)» | 126–148 | `abierto()` | tabla (abajo); «No cuentan en ninguna de las dos tiendas hasta que se reciben.»; «Ningún embarque en camino al corte.»; «NO MEDIDO: {error}» | — |
| D10.1.5 | «Fecha anterior al corte, capturados después» | 150–170 | `abierto()` | tabla (abajo); «No mueven lo contado: sólo explican una diferencia.»; «Ninguno, hasta donde llega el dato de Kepler.»; «NO MEDIDO: {error}» | — |
| D10.1.6 | Pie de frescura | 172–181 | `abierto()` | «{n} documentos capturados desde el corte.» + «“Primero después” vacío = todavía no existe o aún no llega del ERP.» si son 0; o «Frescura del dato: NO MEDIDA.» | — |
| D10.1.7 | Estados (`app-load-state`) | 54–55, 52 | cargando / error / oculto | esqueleto de 1 renglón; error «No se pudo leer el acta de corte» con reintento; con 409 o 403 el bloque entero no se dibuja | reintento → `cargar()` |

Columnas de D10.1.3: «Tipo» → `f.doc_type` · «Caja/serie» → `f.serie` · «Último antes» → `f.antes_doc || 'sin documento'` · «Captura» → `f.antes_captura || '—'` · «Primero después» → `f.despues_doc || 'aún no hay'` · «Captura» → `f.despues_captura || '—'` · «En el minuto» → tag con `f.en_el_minuto_del_corte` si > 0, o «0». Banda de grupo: `f.titulo`.
Columnas de D10.1.4: «Sentido» → «Entrante»/«Saliente» · «Origen» → `t.origen | sucursal` · «Destino» → `t.destino | sucursal` · «Embarque» → `t.embarque` · «Capturado» → `t.capturado || '—'` · «Recepción» → `folio · fecha` o «sin recepción».
Columnas de D10.1.5: «Documento» → `t.doc_label` · «Fecha doc.» → `t.fecha_doc` · «Capturado» → `t.capturado` · «Dirección» → `t.direction`.
Ayuda sólo en `title`: el chip «no medido» de la tira lleva como `title` el error de la sección (`stateNote: s.error`, L295).

---

## 3. Superficie M — Aviso del inventario en «Mi trabajo» (`mi-trabajo.component.html`)

Sólo el bloque pedido (L100–123). El resto de la pantalla no se inventarió.

| id | Nombre | Líneas | ¿13+13? |
|---|---|---|---|
| M1 | Aviso «Tienes el conteo {folio} abierto» (contiguo, mismo estilo) | 100–107 | DEPENDE (contador asignado, con CONTAR) |
| M2 | Aviso del 13+13 (dos variantes excluyentes) | 108–123 | SÍ |
| M2.1 | Variante «Recontar» | 110–115 | SÍ (papel `recounter`) |
| M2.2 | Variante «Ver» | 116–122 | SÍ (sólo papel `supervisor`) |

**M1 — «Tienes el conteo {folio} abierto»** · L100–107
- Cuándo: `folioDeConteo()` no nulo. Sólo se pregunta al servidor si la persona tiene CONTAR (`mi-trabajo.component.ts` L987–991); toma el primer folio de `GET …/counts/mine`, que devuelve folios en `counting`/`review` donde es contadora o que no tienen contadores asignados, sin filtrar por método (`inventory-count.service.ts`, `myCountingFolios`).
- 13+13: DEPENDE (de ser contador de ese folio y tener CONTAR).
- Qué muestra: icono `pi-barcode`; «Tienes el conteo **{f}** abierto»; «Contar».
- Controles: todo el renglón es una liga → `/almacen/inventory/count`.
- `title`: ninguno.

**M2 — Aviso del 13+13** · L108–123
- Cuándo: `folioDeRecuento()` no nulo. Se pregunta a todos, sin permiso previo (`GET …/counts/trece/mios`, L992–1000): folios 13+13 en `counting`/`review` donde la persona es `recounter` o `supervisor` (`recuento13.service.ts` L224–252). Se pinta **un solo folio**: el primero donde es recontadora, o si no el primero de la lista (L996).
- 13+13: SÍ.
- No tiene estado de cargando, vacío ni error: mientras carga, sin folios o si la petición falla, `folioDeRecuento` queda en `null` y no se pinta nada (L999).

**M2.1 — Variante «Recontar»** · L110–115
- Cuándo: `r.recuenta` (entre sus papeles está `recounter`).
- Qué muestra: icono `pi-replay`; «Tienes recuentos en el inventario 13+13 **{r.folio}**»; «Recontar».
- Controles: todo el renglón es una liga → `/almacen/inventory/recuento`.

**M2.2 — Variante «Ver»** · L116–122
- Cuándo: `!r.recuenta` (sólo supervisor del folio).
- Qué muestra: icono `pi-sitemap`; «Supervisas el inventario 13+13 **{r.folio}**»; «Ver».
- Controles: todo el renglón es una liga → `['/almacen/inventory/sessions', r.id, 'trece']`.

Los rótulos «Contar», «Recontar» y «Ver» son `<span class="mt-conteo-btn">` dentro de la liga, no botones aparte. Ningún `title`.

---

## 4. Conteos finales por superficie

### 4.1 Lista de folios (F)

**Cómo conté.** Apartado = fila del índice 1.1. Los estados de carga y vacío de la tabla van como sub-apartados; cada región de un diálogo, un sub-apartado.

- **Apartados:** 5 de primer nivel (F1–F5) + 24 sub-apartados (2 de F3, 7 de F4, 15 de F5) = **29**.
- **Se ven en 13+13 (SÍ + DEPENDE): 23** (18 SÍ + 5 DEPENDE). NO: 6 (F5.9–F5.14, sólo Cíclico).
- **Controles accionables distintos: 33** — 12 `<button pButton>` + 1 `<a pButton>` («Abrir») + 1 liga del folio + la fila clicable + 6 `p-select` + 6 `p-multiselect` + 2 `p-inputnumber` + 4 `p-toggleswitch`. Aplican a un 13+13: 25 (los otros 8 son del Cíclico).
- **Visibles a la vez al entrar, con un folio 13+13 en curso y los dos permisos: 6** — «Abrir folio», «Actualizar la lista», y por cada fila: la fila, la liga del folio, «Asignar», «Abrir». Sólo con SUPERVISAR: 5 (sin «Asignar»). Sólo con ASIGNAR: 3 («Actualizar la lista», la fila, «Asignar»).
- **Diálogos / paneles: 2** — «Quién cuenta · {folio}» y «Abrir folio de inventario». Ningún panel lateral.

**Diálogo «Abrir folio» — campos y valor por omisión**

| Campo | Se ve con | Valor por omisión |
|---|---|---|
| «Almacén» | siempre | vacío («Elige el almacén») |
| «Tipo de conteo» | siempre | «Total (todo el almacén)»; no se reinicia al reabrir |
| «Método» | Total | «Dos vueltas a ciegas»; se reinicia en cada apertura |
| «Capitán del inventario» | Total | quien abre, si está en la lista de supervisores; si no, vacío. Sin ASIGNAR: texto fijo «Tú: {usuario}» |
| «Folio de prueba (1 a 3 anaqueles)» | Total | apagado |
| «Anaqueles de la prueba» | Total + prueba | ninguno |
| «Clase ABC a contar» | Cíclico | «A» (o la primera clase con productos) |
| «Cuántos productos como máximo» | Cíclico | 100 |
| «Congelar movimientos» | Cíclico | apagado al elegir Cíclico |
| «Contar dos veces, a ciegas» | Cíclico | prendido |
| «Umbral de recuento (%)» | Cíclico | vacío («Sin definir») |
| «Abrir sin umbral, a sabiendas» | Cíclico, umbral 0 | apagado |
| «Contadores (quiénes van a contar)» / «Supervisores responsables» | Cíclico + ASIGNAR | ninguno |

**Texto que explica la diferencia entre los métodos** (todo lo que hay; cita literal):
- Las dos opciones del selector: «Dos vueltas a ciegas» y «13+13 (una vuelta y recuentos dirigidos)».
- Una línea bajo el selector, que muestra sólo la del método elegido:
  - «Un total congela los movimientos del almacén, se cuenta dos veces a ciegas por personas distintas, y lo que difiera de Kepler más de 5 % se recuenta.»
  - «Un 13+13 congela los movimientos del almacén y se cuenta una sola vez; lo que haga falta lo recuentan a ciegas los recontadores de fuera y el supervisor del folio.»

**Diálogo «Asignar» — listas de personas**

| Rótulo literal | Control | Opciones | Cuándo |
|---|---|---|---|
| «Contadores» | multiselect agrupado | todo el personal activo, en grupos «De la sucursal {código} · n» / «Otras sucursales y oficinas · n» | siempre |
| «Supervisores responsables» | multiselect plano | quien puede supervisar | siempre |
| «Recontadores de fuera» | multiselect agrupado | **las mismas que «Contadores»** | sólo 13+13 |
| «Capitán» | select de uno | las de «Supervisores responsables» | folio Total |

**Avisos que salen en «Asignar»** (literal):
- Bajo «Contadores»: «Cualquier persona activa puede contar este folio: quien quede asignado entra aunque su puesto no cuente inventarios, y deja de entrar cuando el folio cierra.»
- Bajo «Supervisores responsables»: «Acá sólo aparece quien puede abrir el folio y ver lo que dice Kepler.»
- Bajo «Recontadores de fuera»: «No cuentan anaqueles: recuentan desde su teléfono, en «Recontar», lo que se les asigna. Nadie puede ser contador y recontador del mismo folio.»
- Bajo «Capitán»: «Ve todas las zonas, las reparte y firma el acta. Se guarda al elegirlo.»
- Persona ya comprometida en otro folio: sufijo « · ya en {folio}» en su renglón de la lista.
- **Alguien en dos listas:** no hay aviso dentro del diálogo; sale al pulsar «Guardar», como toast: «No se guardó» — «{n} persona(s) están en Contadores y en Recontadores de fuera: nadie puede contar y recontar el mismo folio.» (`contadoresQueRecuentan` sólo se usa en `guardarAsignacion`, L989.) No nombra a las personas.
- Al cerrar con cambios: «¿Descartar los cambios?»
- Toasts: «Folio {folio}» — «{n} contador(es), {m} supervisor(es), {k} recontador(es)»; «Capitán: {nombre}»; «No se cambió el capitán»; «No se guardó»; «No se pudo leer quién está asignado» — «Prueba de nuevo.»
- Mientras carga: «Leyendo quién está asignado…»

**Tamaños de letra declarados en `styles:` (L628–677):** 9 declaraciones, 6 valores distintos — `var(--fs-sm)` ×3 · `.7rem` ×2 · `.8rem` ×1 · `.78rem` ×1 · `.75rem` ×1 · `.72rem` ×1 (1 token, 5 valores crudos).

**Tokens usados como `color:` de texto (L628–677):** 14 declaraciones, 5 tokens — `--warn-soft-fg` ×5 · `--text-muted` ×5 (3 sin respaldo, 2 con `#78716c`) · `--bad-soft-fg` ×2 · `--text-main` ×1 · `--info-soft-fg` ×1. Una de las de `--warn-soft-fg` es de `.in-umbral-falta`, clase que la plantilla no usa.

**El mismo dato en más de un apartado:**
- El folio: columna «Folio», `aria-label` de la fila, título del diálogo «Asignar», y los toasts.
- «en curso» del encabezado ↔ el tag de estado de cada fila; «congelando su almacén» del encabezado ↔ chip «Congelado» de cada fila.
- El avance: barra, fracción y porcentaje en la misma celda; la fracción se repite en el `title` del chip «Sin avanzar».
- La última actividad: columna «Última actividad» ↔ chip «Sin avanzar {tiempo}» de «Estado». «Sin conteos» aparece como chip en «Estado» y como texto en «Última actividad».
- El capitán: F5.6 (al abrir) y F4.6 (en «Asignar»).
- Contadores y supervisores: F4.3/F4.4 y F5.14 (este último sólo Cíclico).
- La marca 13+13: columna «Tipo», opción del selector «Método» y toast de apertura.
- «Nadie puede ser contador y recontador…»: texto bajo «Recontadores de fuera» y toast al guardar.
- La prueba: tag «PRUEBA» en la fila ↔ interruptor «Folio de prueba» y su texto al abrir.

**Términos del oficio en pantalla sin definición visible junto a ellos (línea):**
«folio» (258, 270) · «Total» / «Cíclico» (308) · «13+13» (308; opción en 142) · «PRUEBA» (310; sólo `title`) · «Congelado» (339; sólo `title`) · «2 vueltas · va en la N.ª» (329) · «Revisión», «Por reconciliar», «Reconciliado» (1300–1301) · «tope de la lista» (261) · «Kepler» (416, 483, 501) · «a ciegas» y «recuentos dirigidos» (141–142, 137) · «recontadores de fuera» en la línea del método (137; se explica en F4.5, L427) · «hora de corte» (483) · «acta / actas» (436, 494) · «zonas» (436) · «anaqueles» y «el mapa» (500–518) · «suc.» / «oficina» en el renglón de cada persona (59).
Con explicación junto al control: «Capitán» (436, 494), «Recontadores de fuera» (427), «Umbral de recuento» (582), «Congelar movimientos» (557), «Contar dos veces, a ciegas» (564).
Ninguna de las tres plantillas usa `app-context-help`; la entrada `inventario-13-13` del diccionario de ayuda la usa el panel `/trece` (`comercial-inventory-trece.component.ts` L61).

### 4.2 Detalle del folio (D)

**Cómo conté.** Apartado = fila del índice 2.2; los hijos propios se cuentan como sub-apartados (2.4 y 2.5).

- **Apartados:** 13 de primer nivel (D1–D13) + 31 sub-apartados de primer orden (18 de D7, 12 de D10, 1 de D11) + 12 de segundo orden (5 de D7: 11a, 11b, 13a, 13b, 13c; 7 de D10.1) = **56**.
- **Se ven en un 13+13 que se está contando (SÍ + DEPENDE): 19** — 5 SÍ (D3, D6, D10, D10.11, D10.12) + 14 DEPENDE (D1, D10.1 y sus 7, D10.2, D10.7, D10.9, D10.10, D13).
- **Se ven en un 13+13 en algún estado: 26** (los 19 más D4, D5, D10.5, D10.8, D11, D11.1, D12). **Nunca en 13+13: 30** (D2, D7 y sus 23, D8, D9, D10.3, D10.4, D10.6).
- **Controles accionables distintos:** 34 en la plantilla propia (16 `<button pButton>` + 3 `<p-button>` + 5 ligas + 2 `<summary>` + 2 `p-multiselect` + 1 `p-selectbutton` + 3 campos de texto + 1 `p-inputnumber` + 1 `p-select`) + 2 del diálogo de confirmación = **36**. Con los hijos: +2 (acta de corte) +33 (panel del supervisor) +7 (aviso sin nombre) = 78.
- **Alcanzables en un 13+13 contando: 16** — «Volver», recargar (icono), «Abrir el panel 13+13», el plegable «Más del folio…», «Ver acta»/«Ocultar», «Imprimir», el plegable «Notas del folio», «Mas acciones», «Cancelar folio {folio}», el selector de filtro, el buscador, «Limpiar», «Asignar las otras N», y en el diálogo del motivo: el campo, «No cancelar», «Cancelar folio».
- **Visibles a la vez al entrar, con un 13+13 contando abierto: 4** — «Volver», el botón de recargar (sólo icono), la liga «Abrir el panel 13+13» y el plegable «Más del folio: acta de corte, personal, productos y acciones» (cerrado).
- **Diálogos / paneles: 4** — confirmación «Reconciliar inventario», panel lateral «De dónde viene», diálogo «Resolver item», diálogo del motivo («Cancelar folio {folio}» / «Avanzar con productos sin contar»). En los hijos, otros 6: tres cajones del panel del supervisor («De dónde viene · …», «Anaquel …», el de una persona), y los diálogos «Muestra de {zona}», «Pasar a la unidad de Kepler» y «Ponerle nombre». En un 13+13 contando sólo es alcanzable el del motivo, en modo cancelar.

**Tamaños de letra declarados en `styles:` (L689–862):** 29 declaraciones, 9 valores distintos — `var(--fs-sm)` ×11 (3 de ellas con respaldo `.85rem`) · `var(--fs-xs)` ×5 · `.8rem` ×4 · `.85rem` ×4 · `var(--fs-xl, 1.4rem)` ×1 · `1rem` ×1 · `.9rem` ×1 · `.72rem` ×1 · `.7rem` ×1 (3 tokens, 6 valores crudos).

**Tokens usados como `color:` (L689–862):** 44 declaraciones — `--text-muted` ×22 (7 sin respaldo, 10 con `#78716c`, 5 con `#52525B`) · `--text-main` ×6 · `--warn-soft-fg` ×4 · `--action` ×4 (tres son de iconos; respaldos `#ea580c` y `#f05a28`) · `--ok-fg` ×3 · `--text` ×1 · `--fg-3` ×1 · `--bad-fg` ×1 · `--orange-500` ×1 (icono) · `#fff` ×1 (crudo).
18 clases de esos estilos no aparecen en la plantilla (`.in-phase`, `.in-phase-badge`, `.in-phase-cov`, `.in-phase-hint`, `.in-phase-info`, `.in-phase-label` y las doce `.in-racks*`); de los conteos de arriba les corresponden 4 tamaños y 8 colores.

**Hijos (por separado):** acta de corte — tamaños `--fs-sm` ×5, `--fs-body` ×1; colores `--text-main` ×4, `--text-muted` ×3, `--warn-soft-fg` ×1. Rastro — `--fs-sm` ×1; `--text-muted` ×2. Panel del supervisor — `--fs-sm` ×19, `--fs-lg` ×4, `--fs-xs` ×3, `--fs-body` ×3, `--fs-h2` ×2; colores `--fg-1` ×18, `--fg-2` ×16, `--ok-soft-fg` ×3, `--bad-soft-fg` ×3, `--warn-soft-fg` ×2, `--fg-3` ×1, `--action` ×1. Aviso sin nombre — ningún tamaño; `--text-muted` ×4, `--text-main` ×4.

**El mismo dato en más de un apartado:**
- El folio: título (D3), botón «Cancelar folio {folio}» (D10.7), título del diálogo (D13), toasts.
- El total de artículos del folio (`totalDelFolio()`): denominador de «Contados» (D5), «N de M articulos del folio coinciden», «Se muestran N de M articulos» y «N de M productos tienen ubicación» (D10.11).
- Lo contado: «Contados»/«Sin contar» (D5) ↔ «Van X de Y contados (Z%)» (D10.5, sólo folio no total) ↔ columna «SKUs» de las jornadas (D10.10).
- Las discrepancias: cifra «Discrepancias» (D5), opción «Discrepancias» del filtro, tag «Discrepancia» y fila resaltada (D10.12), botón «Ver diferencias» (D10.5).
- Teórico y conteos C1/C2/C3: columnas de D10.12 y renglón «Teórico: … · C1 · C2 · C3» de D12.
- Las interrupciones: bloque D10.9 y columna «Interrup.» de D10.10.
- Quién cuenta: feed «En vivo» (D4), interrupciones (D10.9), jornadas (D10.10) y el equipo (D10.8).
- «En vivo»: píldora «EN VIVO» del encabezado y título del riel (D4).
- «De dónde viene»: tooltip y `aria-label` del botón, título del panel lateral y encabezado dentro del rastro.
- El capitán: acta de corte (D10.1.1); también en los dos diálogos de la lista.
- La prueba: tag «PRUEBA» + nota (D3); también en la lista.
- Entre superficies: «Avance» de la lista (F3) y «Contados» del detalle (D5); el tag de estado usa el mismo juego de rótulos en las dos.

**Términos del oficio en pantalla sin definición visible junto a ellos (línea):**
«13+13» (209) · «acta» (209, 220) · «su panel» (209) · «acta de corte» (237) · «compuerta» (221, 307) · «vuelta» (220) · «Fase 2 (conteo ciego)» (1202) · «fase» (262) · «pasillos» (271, 674) · «EN VIVO» (138; sólo `title`) · «Reporte final» (143) · «Ajuste a Kepler» (146) · «Calcular discrepancias» (349) · «Reconciliar» (363; se explica en la confirmación, 1529) · «segunda firma del ajuste» (328) · «llave de reconciliar» (1549) · «Jornadas de conteo» (443) · «Fase» como columna (447) · «SKUs» (448) · «Interrup.» (448) · «Teórico» (539, 621) · «C1», «C2», «C3» (539, 621) · «Final», «Var.» (540) · «1er» / «2do» / «reconteo» (1654–1656) · «Valor en riesgo a costo sin IVA» (977) · «Motivo de la varianza» (635) · «delta neto» (1542) · «Kepler».
En el acta de corte: «Corte» (61) · «Kepler visto» (67) · «En el minuto del corte» (247) · «Capturados tarde» (249) · «Caja/serie» (99) · «Sentido» (135) · «Dirección» (159) · «NO MEDIDO» (91) · «ERP» (176).
Con explicación junto a ellos: «Interrupciones del conteo» (418), «NO CONTADOS» (663–664), «Tránsito al corte» (126).

### 4.3 Aviso en «Mi trabajo» (M)

- **Apartados:** 2 (M1, M2) + 2 variantes de M2 = **4**. En 13+13: 4 (3 SÍ + 1 DEPENDE).
- **Controles accionables distintos: 3** ligas de renglón entero («Contar», «Recontar», «Ver»). **Visibles a la vez: 1** del bloque 13+13 («Recontar» o «Ver», nunca los dos), más «Contar» si además cuenta otro folio.
- **Diálogos / paneles:** 0.
- **Tamaños de letra del bloque** (`mi-trabajo.component.css` L1546–1550): `1.25rem` ×1 (el icono). El texto no declara tamaño propio.
- **Tokens de color del bloque:** `--text-main` (texto), `--action` (icono), `--action-ink` (la etiqueta «Recontar»/«Ver»/«Contar»).
- **El mismo dato en más de un apartado:** el folio 13+13 sale aquí y en la lista (F3). Un contador de un 13+13 ve M1 «Contar»; el recontador y el supervisor ven M2.
- **Términos sin definición visible:** «13+13» (113, 119) · «recuentos» (113).

---

## 5. Control del propio trabajo

Búsqueda independiente con `grep -o` sobre el rango de cada plantilla (comentarios de una sola línea excluidos), comparada con lo listado en las fichas.

| Plantilla (líneas) | `<p-dialog` | `<app-side-peek` | `<p-drawer` | `<button` | `<p-button` | `pButton` | `<th` | Listado en las fichas | ¿Cuadra? |
|---|---|---|---|---|---|---|---|---|---|
| Lista F (251–627) | 2 | 0 | 0 | 12 | 0 | 13 | 8 | 2 diálogos · 12 botones + 1 liga `pButton` · 8 columnas | sí |
| Detalle D (118–688) | 2 | 1 | 0 | 16 | 3 | 18 | 19 | 2 diálogos + 1 panel · 16 botones · 3 `p-button` · 16 + 2 ligas `pButton` · 8 + 11 columnas | sí |
| Mi trabajo, bloque (100–123) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 3 ligas `<a>` | sí |
| Hijo acta de corte (51–188) | 0 | 0 | 0 | 2 | 0 | 2 | 17 | 2 botones · 7 + 6 + 4 columnas | sí |
| Hijo rastro (30–55) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | sin controles propios | sí |
| Hijo panel del supervisor (131–618) | 2 | 0 | 3 | 24 | 0 | 21 | 0 | 2 diálogos + 3 cajones · 24 botones (21 `pButton` + 3 sin él) | sí |
| Nieto aviso sin nombre (72–143) | 1 | 0 | 0 | 6 | 0 | 6 | 0 | 1 diálogo · 6 botones | sí |

Otros conteos del mismo barrido: Lista F — `p-select` 6, `p-multiselect` 6, `p-inputnumber` 2, `p-toggleswitch` 4, `p-tag` 2, atributos `title` 4 (1 `title=`, 2 `[title]`, 1 `[attr.title]`), `pTooltip` 0. Detalle D — `<a` 5, `p-table` 2, `p-multiselect` 2, `p-select` 1, `p-inputnumber` 1, `p-selectbutton` 1, `<input` 3, `<details` 2, `p-tag` 5, `pTooltip` 3, `title=` 2 (uno es el título del panel lateral, no una ayuda), `p-confirmdialog` 1.

---

## 6. Lo «NO DETERMINADO»

1. **Qué manda el servidor en `GET :id/progress` para un 13+13** (`bloqueos`, `puede_reconciliar`, `total`, `counted_once`, `located`, `notes`). No leí `getProgress`. De eso dependen el contenido de D10.5 en revisión, los valores de D5 y la línea de ubicaciones de D10.11.
2. **Si un 13+13 llega a `review` o `reconciled`, y por dónde.** Ninguna de las tres plantillas ofrece ese paso para un 13+13, y un comentario de la lista (L149–151) dice que la firma de su acta todavía no tiene ruta. Todo lo marcado «otros estados» en D vale sólo si esos estados ocurren.
3. **`$safeNavigationMigration(...)`** (detalle, L128): la plantilla lo usa para el tag de estado y no está definido en la clase del componente. No determiné de dónde sale; asumí que deja pasar `progress()?.status`.
4. **Si el servidor guarda `blind_double_count = false` en un 13+13.** El front lo manda así; del servidor sólo leí el comentario. De eso depende que la línea «2 vueltas · va en la N.ª» no salga en la lista.
5. **Si el conteo de un 13+13 genera jornadas e interrupciones** (D10.9, D10.10): depende de datos que no medí.
6. **El destino real de la fila y de «Abrir» con la preferencia «multitarea»**: `enlaceDetalle` puede devolver una ruta de panel lateral o abrir otra ventana; no lo seguí.
7. **Estados `open` y `ready_to_reconcile`**: un comentario (L25–28) dice que ningún escritor los produce; para un 13+13 en esos estados la lista manda al detalle, no al panel.
8. **Cómo se ve todo**: nada se renderizó. El indicador de carga de `p-table`, el apilado `dt-stack` en pantalla angosta y los tooltips son de componentes compartidos y no se validaron visualmente.

## 7. Lo que no se leyó

- **El panel 13+13** (`comercial-inventory-trece.component.ts`, 498 líneas) y la pantalla «Recontar» (`comercial-inventory-recuento.component.ts`): no son ninguna de las tres superficies pedidas, pero es a donde la lista, el detalle y «Mi trabajo» mandan a quien trabaja un 13+13 en curso. **No están inventariados aquí.**
- El resto de «Mi trabajo» (HTML 136–977, y el `.ts` y el `.css` fuera de los tramos citados).
- La clase del panel del supervisor (L733–1369) y su archivo de lógica, salvo búsquedas puntuales; la clase del aviso sin nombre (L176–277); `inventory-trail.logic.ts`.
- Los componentes compartidos (`metric-strip`, `side-peek`, `load-state`, `freshness-pill`, `segmented`): sólo búsquedas puntuales.
- Del servidor, sólo los tramos citados en la sección 0.
