> **Anexo de la [Fase EA](../FASE_EA_EVALUACION_POR_APARTADO.md) · EA.1.1 · S1 «Contar».** Inventario de apartados leído de la fuente (nivel C) el 2026-12-06 por un agente lector, en sólo lectura. Los archivos leídos son idénticos a los del commit que sirve producción (`a241da631`). No es una evaluación: es el mapa que cada ficha cita por su id. **Sin validación visual.**

# Inventario de apartados — pantalla «Contar» del inventario (teléfono del contador)

**Qué es esto:** el mapa de lo que hay en la pantalla, leído de la plantilla. No es una auditoría: no opina, no propone y no afirma nada visual.

**Fuente leída (entera, por tramos, árbol de trabajo del 2026-12-06):**

| Archivo | Líneas | Qué aporta |
|---|---|---|
| `apps/view/src/app/modules/comercial/pages/comercial-inventory-count.component.ts` | 4,757 (plantilla 145–1294 · estilos 1295–1814 · clase 1816–4757) | La pantalla |
| `apps/view/src/app/modules/comercial/components/buscador-de-producto-conteo.component.ts` | 631 (plantilla 118–230) | Hijo propio del módulo: la hoja «Buscar producto» (A29) |
| `.../pages/conteo-niveles.ts`, `conteo-ayuda.ts`, `conteo-anaquel.ts`, `conteo-avance-publicado.ts`, `conteo-rotulo-de-unidad.ts`, `conteo-codigo-desconocido.ts`, `conteo-no-anotado.ts`, `conteo-pausa.ts`, `conteo-mixta.ts`, `conteo-fase.ts`, `conteo-senal.ts` | — | Textos que la plantilla pinta por función (instrucción, «Anotado», avisos de cierre, rótulos de unidad…) |
| `apps/view/src/app/core/guards/count-focus.guard.ts` | 41 | El `confirm()` nativo al salir de la ruta |
| Servidor (sólo para decidir «¿se ve en 13+13?»): `libs/commercial/src/lib/commercial-inventory/inventory-rack-queue.service.ts` (tramos 540–800, 896–1210), `inventory-count.service.ts` (tramos 1140–1160, 1925–1950, 2518–2715, 3750–3780, 4628–4656), `trece-mas-trece/no-aplica-al-13.ts`, `trece-mas-trece/metodo.ts`; y `apps/view/src/app/core/services/inventory-offline.service.ts` (tramos 300–345, 660–700, 918–1010) | — | Qué puede ocurrir en un folio 13+13 |

Ruta: `/almacen/inventory/count` (`app.routes.ts:1958–1965`), fuera del shell de área, con `contarInventarioGuard` y `countFocusGuard`.

Componentes compartidos que la plantilla usa (sólo se nombran): `p-toast`, `p-select` (×2), `p-inputnumber` (×1), directivas `pButton`, `pInputText`, `pTooltip`, `appCantidadFisica`. **No usa** `p-dialog`, `app-side-peek`, `app-load-state`, `p-drawer` ni `p-sidebar`: sus ventanas son `<dialog>` nativos.

## Cómo se decide «¿Se ve en un folio 13+13?»

- En el teléfono el método es `esTrece()` (línea 1863): `folios().find(f => f.id === selectedFolioId())?.method === METODO_13_13`, con `METODO_13_13 = 'trece_mas_trece'` (`components/trece-mas-trece.api.ts:109`). El dato `method` llega en `GET inventory/counts/mine` (`inventory-count.service.ts:4648–4651`; sin la columna el servidor contesta `'dos_vueltas'`).
- **La plantilla sólo consulta `esTrece()` UNA vez** (línea 1257: el botón «Corregir»). La clase lo consulta dos veces más (2351 `corregirDelFeed`, 3945 `alDiaParaCerrar`). Todo lo demás no mira el método.
- Por eso, para los apartados que la plantilla no condiciona, la respuesta se dedujo de lo que el servidor y la cola del teléfono permiten en un 13+13. Hechos leídos:
  - un 13+13 es de **una sola vuelta**: se abre con `blind_double_count = false` (`inventory-count.service.ts:1151, 1157`); la segunda vuelta de un anaquel sólo nace con `blind_double_count` (`inventory-rack-queue.service.ts:1091`); «avanzar de vuelta» se niega (`inventory-count.service.ts:6282`, `no-aplica-al-13.ts:33`); una captura con `capture_pass === 2` se rechaza (`inventory-count.service.ts:1940–1943`);
  - en un 13+13 la captura **sólo suma**: todo `capture_kind` distinto de `add` se rechaza (`:1944–1947`);
  - `lo_cuenta_otro` sólo se contesta para `slot: 'count_2'` (`:2467`);
  - una captura queda `reemplazada` sólo si NO es `add` ni un deshacer (`inventory-offline.service.ts:992–1004`);
  - la pausa de la cola (`estado: 'pausado'`) sólo se contesta si `es13` (`inventory-rack-queue.service.ts:670–682`).
- Significado de las tres respuestas en este documento:
  - **SÍ** — la condición no depende del método y se cumple en el recorrido normal de un contador de 13+13 (aunque sea sólo en una etapa: antes de iniciar, contando, al salir).
  - **DEPENDE** — no depende del método; sólo aparece ante un dato o evento (red, cola, mapa, ayuda, error). Se dice de qué.
  - **NO** — el código lo excluye en un 13+13. Se dice si lo excluye la plantilla o si se dedujo del servidor.

## Índice

Contenedores (no son apartados): `div.ic-page` (146–1293) · `div.ic-barra`, la «zona pegada» (669–877, contiene A22–A36) · `div.ic-work` > `div.ic-capture` (879–1215, contiene A37–A48). Todo lo que va de A4 a A51 vive dentro del `@else` de «hay folios» (195–1292). A19–A51 viven dentro de `@if (sessionActive())` (543–1291).

| id | Nombre | Líneas | Cuándo (resumen) | 13+13 |
|---|---|---|---|---|
| A1 | Avisos efímeros (toast), 27 textos | 147 | siempre montado | SÍ |
| A2 | «Conteo de inventario» (encabezado) | 160–178 | sin jornada activa | SÍ |
| A3 | «No tienes folios para contar.» | 180–194 | lista de folios vacía | DEPENDE |
| A4 | Selector «Elige el folio» | 197–210 | hay folios y sin jornada activa | SÍ |
| A5 | Chip «Falta que hagas algo (N)» | 242–246 | hay algo pendiente de la persona | DEPENDE |
| A6 | Línea «captura(s) guardadas en este equipo» | 247–283 | lista abierta y hay capturas guardadas | DEPENDE |
| A7 | Banner de red y cola | 284–298 | sin conexión o con pendientes | DEPENDE |
| A8 | Estado de la descarga del catálogo | 308–315 | bajando o falló | DEPENDE |
| A9 | Aviso «no tiene descargado el catálogo… y no hay conexión» | 316–320 | sin conexión y catálogo local en 0 | DEPENDE |
| A10 | Bandeja «…esperan que digas qué producto contaste» | 328–365 | lista abierta y hay ambiguos | DEPENDE |
| A11 | Bandeja «…esperan que digas en qué unidad contaste» | 371–386 | lista abierta y hay capturas sin unidad | DEPENDE |
| A12 | Aviso «Este producto ya se había contado» | 398–423 | lista abierta y hay avisos | DEPENDE |
| A13 | Bandeja «captura(s) rechazada(s) por el servidor» | 431–446 | lista abierta y hay rechazadas | DEPENDE |
| A14 | Bandeja «…no se mandan porque ya subió una más nueva» | 453–466 | lista abierta y hay reemplazadas | NO |
| A15 | Bandeja «…cuando el folio iba en la vuelta X; ahora va en la Y» | 472–478 | lista abierta y la fase cambió | NO |
| A16 | Bandeja «…que el folio ya no acepta» | 483–493 | lista abierta y hay descartadas | DEPENDE |
| A17 | Tarjeta de inicio «Primer conteo» + «Iniciar conteo» | 496–505 | folio elegido, sin jornada, sin jornada recién terminada | SÍ |
| A18 | Tarjeta «Primer conteo terminado» | 507–541 | jornada recién terminada | SÍ |
| A19 | Ventana «Tu anaquel ahora es» / «Vas a ayudar en» | 552–575 | la cola entregó un anaquel sin confirmar | SÍ |
| A20 | Ventana de aviso «Te ayuda … con …» | 581–592 | alguien ayuda en mi anaquel | DEPENDE |
| A21 | Ventana «X: N niveles sin contar» | 600–637 | «Terminé» con niveles sin captura | DEPENDE |
| A22 | Ancla del anaquel (código, nivel, lugar, conteo, ayuda) | 677–685 | hay anaquel | SÍ |
| A23 | Nube «N por subir» | 686–688 | hay anaquel y (pendientes o sin conexión) | DEPENDE |
| A24 | Estados sin anaquel | 689–706 | no hay anaquel | DEPENDE |
| A25 | Tira de niveles | 728–742 | el anaquel trae niveles y no hay producto en curso | DEPENDE |
| A26 | Botón «Terminé el anaquel X» | 744–753 | hay anaquel, sin producto ni texto en el campo | SÍ |
| A27 | Aviso de cierre | 755–757 | algo detuvo el cierre | DEPENDE |
| A28 | Tarjeta «Anotado: …» | 760–768 | tras anotar, hasta el siguiente escaneo | SÍ |
| A29 | Hoja «Buscar producto» / «¿Qué producto es?» (hijo) | 769–781 + hijo 118–230 | buscador abierto | SÍ |
| A30 | Línea «El supervisor ya le puso nombre: …» | 783–785 | hay nombradas | DEPENDE |
| A31 | Tarjeta «No se anotó: …» | 787–792 | «lo cuenta otro» | NO |
| A32 | Instrucción (una línea) | 795–797 | sin producto reconocido | SÍ |
| A33 | Aviso «Código X: escribe el nombre…» | 798–800 | hay código cruzado, sin producto, sin «no encontrado» | DEPENDE |
| A34 | Producto en curso (6 estados) | 801–847 | buscando / reconocido / varios / no encontrado | SÍ |
| A35 | Aviso «También está en …» | 852–857 | el mapa lo pone en otro anaquel | DEPENDE |
| A36 | «El anaquel X está vacío» + confirmación | 862–876 | anaquel sin nada anotado y sin producto | DEPENDE |
| A37 | Campo «Escanea un producto» + «Buscar» + cámara | 898–926 | jornada activa (se pliega con producto) | SÍ |
| A38 | Cámara a pantalla completa | 929–938 | escaneando con cámara | DEPENDE |
| A39 | «¿Cuántas hay?» y unidad | 961–1067 | hay algo que anotar | SÍ |
| A40 | Aviso de unidad (párrafo) | 1081–1087 | producto sin unidad | DEPENDE |
| A41 | La cuenta (conversión o mixta) | 1106–1116 | unidad no nativa, o captura mixta | DEPENDE |
| A42 | Teclado de la app | 1129–1139 | preferencia encendida y producto reconocido | DEPENDE |
| A43 | Aviso «No se guardó…» | 1141–1143 | la base del teléfono falló | DEPENDE |
| A44 | Botón «Anotar …» | 1144 | hay algo que anotar | SÍ |
| A45 | Acciones secundarias de la captura | 1150–1163 | producto reconocido y no corrigiendo | SÍ |
| A46 | Ventana «¿Otra vez N …?» | 1180–1195 | candado de doble toque | DEPENDE |
| A47 | «Corrigiendo: reemplaza a N» | 1196–1202 | tras «Corregir» | NO |
| A48 | Aviso «…esperan saber en qué conteo van» | 1208–1214 | capturas guardadas sin fase | DEPENDE |
| A49 | «Hoy llevas N productos anotados» | 1217–1229 | jornada activa | SÍ |
| A50 | «Lo anotado en este anaquel» | 1238–1272 | hay renglones | SÍ |
| A51 | «Salir del conteo» + confirmación | 1278–1290 | jornada activa | SÍ |

Fuera de la plantilla (no numerados como apartados, ver al final): X1 `confirm()` del `countFocusGuard`, X2 aviso nativo `beforeunload`, X3 señales de sonido y vibración.

---

## Detalle por apartado

Formato de cada ficha: **1** id · **2** nombre · **3** líneas · **4** cuándo se ve · **5** ¿13+13? · **6** qué muestra · **7** controles · **8** ayuda sólo en `title`/`pTooltip`.
En el campo 8, «ninguna» significa que no hay ni `title` ni `pTooltip`. En toda la plantilla hay **un** `pTooltip` (A37) y **cero** `title`.

### A1 — Avisos efímeros (toast)
- **3.** 147: `<p-toast position="bottom-center" [life]="2500">`. Las 27 llamadas `toast.add` están en la clase (líneas en la tabla).
- **4.** El contenedor está siempre montado; cada aviso sale por su evento. Duración por defecto 2500 ms salvo donde se indica.
- **5.** SÍ (el contenedor). Cada texto, en la tabla.
- **6 / 7.** Sin controles propios en la plantilla. Textos:

| # | Línea | Severidad | Título (`summary`) | Detalle (`detail`) | Cuándo | 13+13 |
|---|---|---|---|---|---|---|
| T1 | 2320 | info | «Deshecho: » + `ultima.cantidad` | `ultima.nombre \|\| ultima.sku` | tras «Deshacer» | SÍ |
| T2 | 2332 | warn | «No se pudo deshacer» | «Inténtalo de nuevo.» | falla al deshacer | DEPENDE |
| T3 | 2396 | success | «Quedó en » + `previous_own_qty + cantidad` | `product_name \|\| sku` | tras «Sumar: a + b = c» de A12 | NO (ese botón no sale, ver A12) |
| T4 | 2402 | warn | «No se pudo sumar» | «Queda en la cola y se reintenta.» | idem, con fallo | NO |
| T5 | 2650 | info | «Interrupción registrada» | «Saliste de la app {seconds}s — queda en la bitácora del folio.» | al volver a la app tras 2 s o más fuera, con folio elegido y jornada activa | SÍ |
| T6 | 2660 | info | «Sin acceso a cámara» | «Usa un lector o teclea el código.» | `startScan()` sin soporte de cámara. Los dos botones que la llaman (A19, A37) sólo se pintan con `scanSupported()` | DEPENDE |
| T7 | 2685 | warn | «No se pudo abrir la cámara» | «Revisa los permisos (requiere HTTPS).» | falla al abrir la cámara | DEPENDE |
| T8 | 2773 | error | «No se pudieron cargar los folios» | — | falla `myCountingFolios()` | DEPENDE |
| T9 | 2858 | warn | «No se pudo iniciar» | mensaje del servidor | falla «Iniciar conteo» | DEPENDE |
| T10 | 2903 | warn | «No se pudo terminar» | mensaje del servidor | falla «Sí, salir» | DEPENDE |
| T11 | 3264 | warn | «Sin anaquel asignado» | mensaje del servidor | falla o tiempo agotado al pedir anaquel | DEPENDE |
| T12 | 3406 | warn | «Ese nivel lo cuenta {nombre}» / «Ese nivel lo cuenta otra persona» | «Escanea la etiqueta de uno de tus niveles.» | escanear o tocar un nivel ajeno | DEPENDE (ayuda por niveles) |
| T13 | 3443 | success (1800 ms) | `{code} · {rotuloNivel()}` p. ej. «TC06 · nivel 2 de 5» | — | al escanear la etiqueta de un nivel | SÍ |
| T14 | 3445 | info | «Es la etiqueta del anaquel» | «Escanea la del nivel donde vas a contar.» (con niveles) / «Escanea el producto.» (sin niveles) | al escanear la etiqueta del anaquel en el campo de producto | DEPENDE |
| T15 | 3451 | warn | `{codigo}` + « no es un nivel de » + `{code \|\| 'este anaquel'}` | «Toca el nivel en la tira.» | etiqueta con forma de nivel que el mapa no tiene | DEPENDE |
| T16 | 3469 | info | «Cuenta » + `rotuloNivel() \|\| 'ese nivel'` | — | tras «Me falta contarlo» (A21) | DEPENDE |
| T17 | 3891 | warn | «Eso parece un código, no una cantidad. ¿Cuántas hay?» | «No se guardó. Teclea cuántas hay» + « de {producto}» + «.» | un código cae en la cantidad | DEPENDE |
| T18 | 3985 | success | `{code}` + « vacío» | «Sigue {code siguiente}» / motivo del servidor / «No queda rack libre» | tras «Sí, está vacío» | DEPENDE |
| T19 | 3996 | warn | `{code}` + « ya tiene capturas» / «No se pudo cerrar» | «Toca «Terminé».» / mensaje del servidor | falla al cerrar vacío | DEPENDE |
| T20 | 4107 | success (3000 ms) | «Cerraste tus niveles de {code}. {Nombre} sigue con los niveles …» (`textoDeMiParte`) | «Sigue {code}» / motivo | cierre de MI parte de un anaquel compartido | DEPENDE (ayuda) |
| T21 | 4114 | warn | `{code}: ` + «faltan N producto(s)» | «Según el mapa están en ese anaquel y no los contaste. Si ya no están ahí, sigue.» | al cerrar, si el mapa ubica ahí productos sin captura | DEPENDE |
| T22 | 4121 | success | «Listo {code}» / «Anaquel cerrado» | «Sigue {code}» / motivo / «No queda rack libre» | cierre normal | SÍ |
| T23 | 4146 | warn | «No se pudo cerrar el anaquel» | mensaje del servidor | falla al cerrar | DEPENDE |
| T24 | 4162 | info | «Soltaste {code}» | «Se conservaron N capturas» | `soltarRack()` — **ningún control de la plantilla la llama** | no alcanzable desde la plantilla |
| T25 | 4168 | warn | «No se pudo soltar» | mensaje del servidor | idem | idem |
| T26 | 4495 | warn | el texto de la instrucción (`instruccion()`, ver A32) | «O toca el nivel en la tira de arriba.» | «Anotar» sin nivel elegido en un anaquel con niveles | DEPENDE |
| T27 | 4729 | info | «No se anotó» | «Era el mismo.» | tras «Era el mismo» (A46) | DEPENDE |

- **8.** ninguna.

### A2 — «Conteo de inventario» (encabezado)
- **3.** 160–178.
- **4.** Sin jornada activa: `@if (!sessionActive())`. Se va al iniciar y vuelve al terminar. Está **fuera** del `@if (!folios().length)`: también se ve sin folios.
- **5.** SÍ.
- **6.** «Conteo de inventario» (h1, fijo) · «Escanea el código y registra la cantidad física. Cuenta lo que hay; no verás cuánto dice el sistema.» (fijo).
- **7.** Botón «Salir» (icono flecha + rótulo; `aria-label` «Salir del conteo y volver a Almacén») → `salirDelConteo()` (navega a `/almacen`).
- **8.** ninguna.

### A3 — «No tienes folios para contar.» (vacío)
- **3.** 180–194.
- **4.** `@if (!folios().length)`. La señal `folios` arranca en `[]` (1855), así que la condición también es verdadera **antes** de que conteste `myCountingFolios()` y cuando esa llamada falla (T8); no hay un estado de «cargando» aparte.
- **5.** DEPENDE — no del método: sólo con la lista de folios vacía (o aún sin llegar).
- **6.** Icono bandeja · «No tienes folios para contar.» · «Si ya abrieron uno, pídele a quien arma el equipo que te agregue como contador.» (ambos fijos).
- **7.** Ninguno.
- **8.** ninguna.

### A4 — Selector de folio
- **3.** 197–210.
- **4.** Hay folios y `@if (!sessionActive())`.
- **5.** SÍ. Con un solo folio en la lista se elige solo (`loadFolios`, 2758–2767).
- **6.** `p-select` sin rótulo visible; `placeholder` «Elige el folio». Cada opción → `label` = `{folio} · {warehouse_code} {warehouse_name}` (2756).
- **7.** `p-select` (`[(ngModel)]="selectedFolioId"`, `appendTo="body"`) → `onFolioChange()`.
- **8.** ninguna.

### A5 — Chip «Falta que hagas algo (N)»
- **3.** 242–246.
- **4.** `@if (faltaAlgo() > 0)`; `faltaAlgo` (2039–2041) = `ambiguos().length + faltaUnidad().length + avisos().length + rechazadasDelServidor().length + reemplazadasLista().length + gruposFaseCambio().length + discarded().length`. Vive fuera de la jornada: se ve antes de iniciar, contando y después.
- **5.** DEPENDE (de que exista algo pendiente).
- **6.** Icono · «Falta que hagas algo (» `faltaAlgo()` «) · » + «Ocultar» / «Ver qué» según `verFalta()`.
- **7.** Botón nativo (todo el chip), `aria-expanded` = `verFalta()` → `verFalta.set(!verFalta())`. Es el **único** lugar que cambia `verFalta` (búsqueda: 243, 244, 247, 321, 2042): si el contador llega a 0 con la lista abierta, el chip desaparece y `verFalta` se queda en `true`.
- **8.** ninguna.

### A6 — Línea «captura(s) guardadas en este equipo»
- **3.** 247–283.
- **4.** `@if (verFalta())` y `@if (resumen(); as r)` y `@if (r.total > 0)`. `resumen` = `offline.resumenDelFolio(folio elegido)`; `null` si no se pudo medir. `role="status"`.
- **5.** DEPENDE (lista abierta y capturas guardadas del folio).
- **6.**
  - **A6.1 — todo subido** (`r.pendientes === 0 && r.esperando === 0 && r.rechazadas === 0`), 258–259: «**{r.total − r.reemplazadas}** captura(s) de este folio guardadas en este equipo y **subidas**» + si `r.reemplazadas > 0`: «; {r.reemplazadas} no se mandaron porque las reemplazó una más nueva» + «.»
  - **A6.2 — con pendientes** (el `@else`), 260–261: «**{r.total}** captura(s) guardadas en este equipo» + si `r.pendientes > 0`: « · **{r.pendientes}** sin subir todavía (se suben solas al haber señal» + si `r.sinFase > 0`: «; {r.sinFase} esperan saber en qué conteo van» + «)» + si `r.esperando > 0`: « · **{r.esperando}** esperan que digas qué producto o en qué unidad contaste: ésas NO suben solas» + si `r.rechazadas > 0`: « · el sistema no aceptó **{r.rechazadas}** (abajo, con su motivo)» + si `r.reemplazadas > 0`: « · **{r.reemplazadas}** reemplazadas por una más nueva (no se mandan)» + «.»
  - **A6.3 — lista «Ver cuáles»** (`pendientesVisibles().length`), 272–278: un renglón por pendiente → «**{p.quantity}** · » + `p.nombre || p.barcode || 'producto sin identificar en este equipo'`.
- **7.** Botón «Ver cuáles» / «Ocultar» (sólo en A6.2) → `verPendientes()`.
- **8.** ninguna.

### A7 — Banner de red y cola
- **3.** 284–298.
- **4.** `@if (!offline.online() || offline.pending() > 0)`. Fuera de la jornada y fuera de `verFalta`: se ve en cualquier estado. `offline.pending()` es de la cola entera (todos los folios; comentario 223–224). `role="status"`.
- **5.** DEPENDE (red o cola).
- **6.** Tres variantes excluyentes:
  - sin conexión: «Sin conexión · **{offline.pending()}** sin subir — se guardan aquí y se suben al reconectar.»
  - con conexión y `offline.ultimoEnvioFallo() && !offline.syncing()`: «**{offline.pending()}** sin subir: se reintenta solo»
  - con conexión, el resto: «Subiendo **{offline.pending()}**…»
- **7.** Botón «Reintentar» (sólo en la segunda variante) → `retrySync()`.
- **8.** ninguna.

### A8 — Estado de la descarga del catálogo
- **3.** 308–315.
- **4.** `catalogoEstado() === 'bajando'` (`role="status"`) o `=== 'fallo'` (`role="alert"`). El estado arranca en `'listo'` (4196) y sólo cambia desde `prefetchCatalog()`, que corre al iniciar la jornada, cada 10 min y al reintentar.
- **5.** DEPENDE.
- **6.** bajando: «Descargando el catálogo para poder contar sin señal…» · fallo: «No se pudo descargar el catálogo. Con señal puedes contar igual; sin señal no se van a reconocer los códigos.»
- **7.** Botón «Reintentar» (sólo en fallo) → `reintentarCatalogo()`.
- **8.** ninguna.

### A9 — Aviso «no tiene descargado el catálogo… y no hay conexión»
- **3.** 316–320.
- **4.** `@if (!offline.online() && catalogoLocal() === 0)`. `catalogoLocal` es `null` mientras no se midió (no entra). `role="alert"`.
- **5.** DEPENDE.
- **6.** «Este dispositivo no tiene descargado el catálogo del folio y no hay conexión: ningún código se va a reconocer. Conéctate una vez antes de empezar.»
- **7.** Ninguno.
- **8.** ninguna.

### A10 — Bandeja «…esperan que digas qué producto contaste»
- **3.** 328–365.
- **4.** `@if (verFalta())` (321) y `@if (ambiguos().length)`. `role="alert"`.
- **5.** DEPENDE.
- **6.** Cabecera: «{ambiguos().length} escaneo(s) esperan que digas qué producto contaste.» Por cada escaneo: «Contaste **{a.quantity}** con el código {a.barcode}. ¿Cuál era?». Sin candidatos y sin búsqueda abierta: «Ese código no casa con ningún producto.»
  - **A10.1 — búsqueda en línea** (`!(a.candidatos ?? []).length` y `buscandoPara() === a.scan_uuid`), 345–356: campo con `placeholder` «Nombre o SKU»; resultados como botones; si `busquedaSinResultado()`: «No encontré ese producto en el folio. Prueba con otra palabra o avisa al supervisor.»
- **7.**
  - Un botón por candidato: `c.product_name || c.sku || 'Producto sin nombre'` + « · {c.sku}» → `elegirCandidato(a.scan_uuid, c.product_id)`.
  - Botón «Buscar el producto» (icono lupa) → `abrirBusqueda(a.scan_uuid)`.
  - A10.1: campo (`aria-label` «Buscar el producto por nombre o SKU», Enter → `buscarParaAmbiguo()`); botón «Buscar» (`[loading]="buscandoProducto()"`) → `buscarParaAmbiguo()`; un botón por resultado → `elegirParaAmbiguo(a.scan_uuid, c)`.
- **8.** ninguna.

### A11 — Bandeja «…esperan que digas en qué unidad contaste»
- **3.** 371–386.
- **4.** `verFalta()` y `@if (faltaUnidad().length)`. `role="alert"`.
- **5.** DEPENDE.
- **6.** «{faltaUnidad().length} escaneo(s) esperan que digas en qué unidad contaste.» Por cada uno: «Contaste **{u.quantity}** de » `u.nombre || u.barcode || 'este producto'` «. ¿En qué unidad?». Sin unidades que ofrecer: «Buscando las unidades de este producto…» (con conexión) / «Sin conexión no se pueden leer sus unidades: se piden al volver la señal.»
- **7.** Un botón por unidad: `palabraDeUnidad(op.unit, 2)` (abreviatura: «pza», «cja», «paq»…) + « · de {op.factor}» si el factor existe y no es 1 → `elegirUnidad(u.scan_uuid, op.unit)`.
- **8.** ninguna.

### A12 — Aviso «Este producto ya se había contado»
- **3.** 398–423.
- **4.** `verFalta()` y `@if (avisos().length)` (`avisos` = `offline.avisosDeCaptura`, hasta 20). `role="status"`.
- **5.** DEPENDE. En un 13+13 sólo puede darse la rama «se **sumó** a lo de…» (`capture_mode === 'added'`). La rama «**reemplazó** tu captura…» y su botón «Sumar: …» piden `capture_mode === 'correction'`, que el servidor sólo contesta cuando la captura no es `add` (`inventory-count.service.ts:2530–2534`), y un 13+13 rechaza todo lo que no sea `add` (`:1944–1947`): **NO** en 13+13 (deducido del servidor).
- **6.** Cabecera: «Este producto ya se había contado» (1 aviso) / «{N} productos ya se habían contado». Por aviso: «**{v.product_name || v.sku || 'Producto'}**» + si `added`: « — se **sumó** a lo de » + por cada `other_captures`: `o.aisle_code || 'sin anaquel'` + « ({o.counted_by_name})» separados por «, » · si no: « — **reemplazó** tu captura» + « de {v.previous_own_qty}» + « en este anaquel».
- **7.**
  - Botón «Sumar: {v.previous_own_qty} + {v.cantidad} = {suma}» (sólo `correction` con `previous_own_qty !== null`; `[disabled]="sumando() === v.scan_uuid"`) → `sumarAviso(v)`.
  - Botón «Entendido» → `limpiarAvisos()` (quita todos).
- **8.** ninguna.

### A13 — Bandeja «captura(s) rechazada(s) por el servidor»
- **3.** 431–446.
- **4.** `verFalta()` y `@if (rechazadasDelServidor().length)` (rechazadas con `solo_manual !== 'reemplazada'`). `role="alert"`.
- **5.** DEPENDE.
- **6.** «{N} captura(s) rechazada(s) por el servidor — todavía no entran al folio.» + si `rechazadasAutomaticas() > 0`: « Se reintentan solas; si el motivo no cambia, avisa al supervisor.» Por cada una: «Deshacer de » (si `esDeshacer(d)`) + «**{d.quantity}** · » `d.nombre || d.barcode || 'producto sin identificar en este equipo'` + `{d.motivo_descarte}` (texto del servidor, en letra chica).
- **7.**
  - Por renglón, botón **sólo icono** (avión de papel; `aria-label` «Reenviar la captura de {nombre | código | este producto}»; `[disabled]="reenviando() || !offline.online()"`) → `reenviar([d.scan_uuid], true)`.
  - Botón «Reenviar ahora» (1) / «Reenviar las {N}» (sólo si `rechazadasAutomaticas() > 0`; `[loading]="reenviando()"`, `[disabled]="!offline.online()"`) → `reenviar()`.
- **8.** ninguna.

### A14 — Bandeja «…no se mandan porque ya subió una más nueva»
- **3.** 453–466.
- **4.** `verFalta()` y `@if (reemplazadasLista().length)` (rechazadas con `solo_manual === 'reemplazada'`). `role="status"`.
- **5.** NO (deducido, la plantilla no lo condiciona): una captura sólo queda `reemplazada` si no es `add` ni un deshacer (`inventory-offline.service.ts:992–1004`), y en un 13+13 el teléfono sólo manda `add` («Corregir» no se pinta y `sumarAviso` no se alcanza).
- **6.** «{N} captura(s) no se mandan porque ya subió una más nueva del mismo producto en el mismo rack.» Por cada una: «**{d.quantity}** · {nombre | código | 'producto sin identificar en este equipo'}» + «Ya subió una más nueva en el mismo anaquel: reenviar ésta la reemplazaría.»
- **7.** Por renglón, botón **sólo icono** (`aria-label` «Reenviar de todos modos la captura de {…}»; deshabilitado igual que A13) → `reenviar([d.scan_uuid], true)`.
- **8.** ninguna.

### A15 — Bandeja «…cuando el folio iba en la vuelta X; ahora va en la Y»
- **3.** 472–478.
- **4.** `verFalta()` y `@for (g of gruposFaseCambio())`: un bloque por par (vuelta vista, vuelta nueva). `role="alert"`.
- **5.** NO (deducido): exige que la vuelta del folio cambie entre la captura y la lectura (`inventory-offline.service.ts:686–692`), y un 13+13 es de una sola vuelta («avanzar de vuelta» se niega).
- **6.** «**{g.scanUuids.length}** captura(s) se hicieron cuando el folio iba en la vuelta {g.vista}; ahora va en la {g.nueva}.»
- **7.** Botón «Mandarlas a la vuelta {g.vista}» → `mandarAVuelta(g.scanUuids, g.vista)` · Botón «A la vuelta {g.nueva}» → `mandarAVuelta(g.scanUuids, g.nueva)`.
- **8.** ninguna.

### A16 — Bandeja «…que el folio ya no acepta»
- **3.** 483–493.
- **4.** `verFalta()` y `@if (discarded().length)`. `role="alert"`.
- **5.** DEPENDE.
- **6.** «{N} escaneo(s) que el folio ya no acepta — no llegaron al conteo. Avisa al supervisor.» Por cada uno: «**{d.quantity}** · {nombre | código | 'producto sin identificar en este equipo'}» + `{d.motivo_descarte}`.
- **7.** Botón «Reenviar» (`[loading]="reenviando()"`, `[disabled]="!offline.online()"`) → `reenviarDescartadas()`.
- **8.** ninguna.

### A17 — Tarjeta de inicio
- **3.** 496–505.
- **4.** `@if (selectedFolioId() && !sessionActive() && justFinishedPass() === null)`. Si el teléfono ya tiene capturas propias de ese folio y hay conexión, la jornada se retoma sola (`retomarFolio`, 2825–2834) y esta tarjeta deja de verse sin tocar nada.
- **5.** SÍ. El título «Segundo conteo» no se da en 13+13 (una sola vuelta; deducido).
- **6.** Icono cronómetro · título: «Primer conteo» (`currentPass() === 1`) / «Segundo conteo» (cualquier otro valor leído) / «Conteo» (`currentPass() === null`, sin lectura) · «Al iniciar entras en modo conteo: la app queda fija en esta pantalla hasta que toques **Salir del conteo**.»
- **7.** Botón «Iniciar conteo» (`[loading]="starting()"`) → `startCount()`.
- **8.** ninguna.

### A18 — Tarjeta «… terminado»
- **3.** 507–541.
- **4.** `@if (justFinishedPass() !== null)`. Lleva la clase `ic-done-sucia` cuando `colaSucia()` (2147–2149).
- **5.** SÍ. «Segundo conteo terminado» no se da en 13+13 (deducido).
- **6.** Icono (palomita, o triángulo si `colaSucia()`) · título: «Primer conteo» (`justFinishedPass() === 1`) / «Segundo conteo» (cualquier otro) + « terminado» · un párrafo, el primero que aplique:
  1. `faseCambio().length`: «**{N}** capturas esperan que digas a qué vuelta van. Resuélvelo arriba antes de irte.»
  2. `faltaUnidad().length`: «**{N}** escaneos esperan que digas en qué unidad contaste. Resuélvelos arriba antes de irte.»
  3. `ambiguos().length`: «**{N}** escaneos esperan que digas qué producto contaste. Resuélvelos arriba antes de irte: así como están, no entran al folio.»
  4. `offline.pending() > 0`: «Faltan **{N}** escaneos por subir. No cierres la app ni te vayas hasta que llegue a cero.»
  5. `rechazadas().length`: «El sistema no aceptó **{N}** capturas y todavía no entran al folio. Se reintentan solas; si no suben, toca «Reenviar» arriba o avisa al supervisor antes de irte.»
  6. `discarded().length`: «Tu conteo subió, pero **{N}** escaneos quedaron rechazados y no entraron al folio. Avisa al supervisor antes de irte.»
  7. si nada: «Todo lo que contaste ya se subió. Espera a que el supervisor abra el siguiente conteo o cierre el folio.»
- **7.** Botón «Volver a este conteo» → `startCount()`.
- **8.** ninguna.

### A19 — Ventana «Tu anaquel ahora es» / «Vas a ayudar en»
- **3.** 552–575. `<dialog #cambioDialog>` nativo, modal (`showModal()`, 1843–1851). Esc no la cierra (`(cancel)="$event.preventDefault()"`).
- **4.** Contenido con `@if (anaquelPorConfirmar(); as nuevo)`: la cola entregó un anaquel distinto (o el mismo en otra vuelta) y falta confirmarlo (3302–3308). Mientras está abierta, `submit()` no registra (4476).
- **5.** SÍ (cada anaquel nuevo). La variante «Vas a ayudar en»: DEPENDE de la ayuda por niveles.
- **6.**
  - **A19.1 — a dónde ir:** «Vas a ayudar en» (`textoAyuda()`) / «Tu anaquel ahora es» · `nuevo.code` · si hay ayuda, `textoAyuda()`: «Ayuda en {code}: niveles 4 y 5 ({Nombre} cuenta del 1 al 3)» (`conteo-ayuda.ts:102–105`) · `dondeEsta(nuevo)` (p. ej. «Tienda · pasillo C», del nombre que publica la cola) + « · » + `nombreDeVuelta(nuevo.pass)` («primer conteo» / «segundo conteo» / «reconteo» / «conteo»).
  - **A19.2 — escaneo de la etiqueta:** rótulo del campo: `primerPasoAyuda()` «Ve al anaquel {code} y escanea la etiqueta del nivel {N}» / si `nuevo.niveles` trae algo: «Escanea la etiqueta del nivel 1 de {code}» / si no: «Escanea la etiqueta del anaquel».
  - **A19.3 — errores** (`role="alert"`): `etiquetaNoEs()`: «Eso es un producto. Escanea la etiqueta del anaquel {code}.» (si lo leído son 6–14 dígitos) / «{leído} no es una etiqueta de {code}.» · `etiquetaDeOtro()`: «Ese nivel lo cuenta {quien}. » + `{primerPasoAyuda()}.`
  - **A19.4 — salida sin etiqueta:** el botón «Ya estoy ahí».
- **7.** Campo de etiqueta (`inputmode="none"`, Enter → `alEscanearEnLaVentana()`) · Botón «Usar la cámara» (sólo `scanSupported()`) → `etiquetaConCamara()` (cierra la ventana y abre A38) · Botón «Ya estoy ahí» → `confirmarAnaquel()`.
- **8.** ninguna.

### A20 — Ventana de aviso «Te ayuda … con …»
- **3.** 581–592. `<dialog #ayudaDialog>` nativo, modal. Esc = «Entendido» (`(cancel)` llama `entendiAviso()`).
- **4.** `@if (avisosAyuda().length)`: mi anaquel está partido (`rack.reparto.partido`), hay otra persona con niveles sin cerrar y ese aviso no se ha cerrado en esta sesión (`conteo-ayuda.ts:139–149`); nunca mientras A19 está pendiente (2228). El reparto se consulta cada 20 s (2259–2282).
- **5.** DEPENDE (ayuda por niveles; en 13+13 la reparte la cola).
- **6.** Icono personas + `rackActual()?.code` · por aviso: «Te ayuda {nombre} con el nivel {N}» / «…con los niveles {N, M y K}» (`avisoALaDuena`) · «Sigue con tus niveles; los suyos no los cuentes.» · rótulo del campo: «O escanea y sigue contando».
- **7.** Campo de escaneo (`inputmode="none"`, Enter → `entendiAviso()`; lo leído se atiende como un escaneo normal) · Botón «Entendido» → `entendiAviso()`.
- **8.** ninguna.

### A21 — Ventana «X: N niveles sin contar»
- **3.** 600–637. `<dialog #nivelesDialog>` nativo, modal. Esc o «atrás» = «Volver» (`(close)="alCerrarVentanaDeNiveles()"`).
- **4.** `@if (preguntaNiveles(); as faltan)`: tras «Terminé» (A26) con niveles míos en estado `pendiente` y sin capturas de esos niveles atoradas en el teléfono (`terminarRack` 4009–4032, `preguntarLoQueFalta` 4045–4066), o cuando el servidor contesta `NIVELES_SIN_DECLARAR` (4134–4138).
- **5.** DEPENDE (aparece cuando se termina un anaquel con niveles sin captura).
- **6.**
  - **A21.1 — título:** `{rackActual()?.code}: ` + «un nivel» / «{N} niveles» + « sin contar».
  - **A21.2 — lista:** por nivel, «Nivel {n.nivel ?? n.code}: ¿vacío?».
  - **A21.3 — confirmación** (dentro de un `div aria-live="polite"`, 626–630): el botón sólo existe cuando todos están marcados vacío.
  - **A21.4 — escaneo:** rótulo «O escanea la etiqueta del nivel que te falta».
  - **A21.5 — salida:** «Volver».
- **7.**
  - Botón «Todos están vacíos» (sólo `faltan.length > 1`; `[disabled]="!!textoConfirmar()"`) → `tocarTodosVacios()` (marca, no cierra).
  - Por nivel: botón «Vacío» (`aria-pressed`; con palomita cuando está marcado) → `responderNivel(n, 'vacio')` · botón «Me falta contarlo» → `responderNivel(n, 'falta')`.
  - Botón «Confirmar vacío: nivel {N}» / «Confirmar vacíos: niveles {N, M y K}» (`textoConfirmarVacios`) → `confirmarVacios()`.
  - Campo de escaneo (`inputmode="none"`, Enter → `alEscanearEnNiveles()`).
  - Botón «Volver» → `cancelarPreguntaNiveles()`.
- **8.** ninguna.

### A22 — Ancla del anaquel
- **3.** 677–685 (dentro de `@if (rackActual(); as r)`, 671).
- **4.** Hay anaquel entregado. Con producto reconocido lleva la clase `ic-anaquel--compacto`, y la regla CSS de la línea 1718 pone `display: none` a la línea de lugar/conteo y a la línea de ayuda.
- **5.** SÍ. En 13+13 la línea de conteo dice «primer conteo» (deducido: una sola vuelta).
- **6.** `r.code` · `rotuloNivel()`: «nivel {N} de {total}» / «Escanea la etiqueta de un nivel» (hay niveles y ninguno elegido) / nada (anaquel sin niveles) · `dondeEsta(r)` + « · » + `nombreDeVuelta(r.pass)` · «Ayudas a {a.dueno.nombre}» (`ayudaActual()`) o «Te ayuda {quien}» (`conAyudaDe()`, nombres unidos con « y »).
- **7.** Ninguno (es un rótulo). `aria-label`: «Estás contando en el anaquel {code}, {rotuloNivel}, {nombreDeVuelta}».
- **8.** ninguna.

### A23 — Nube «N por subir»
- **3.** 686–688.
- **4.** Hay anaquel y `@if (porSubir() > 0 || !offline.online())`; `porSubir()` = `offline.pending()` (3819). `role="status"`. Coincide en condición con A7, que sigue pintándose arriba.
- **5.** DEPENDE.
- **6.** Icono (nube o prohibido) · «Sin señal · » (sin conexión) + «{porSubir()} por subir».
- **7.** Ninguno.
- **8.** ninguna.

### A24 — Estados sin anaquel
- **3.** 689–706.
- **4.** No hay `rackActual()`. Tres ramas excluyentes.
- **5.** DEPENDE.
- **6 / 7.**
  - **A24.1 — pidiendo** (`pidiendoRack()`), 689–690: «Pidiendo tu siguiente anaquel…». Sin controles.
  - **A24.2 — sin anaquel, con motivo** (`colaAgotada()`), 691–703: `{colaAgotada()}` + si `!pedirRackFallo() && horaDeLaPausa()`: « El reparto se reanuda a las {HH:mm}.» Textos posibles del motivo: del teléfono «La red no contestó a tiempo. Toca «Reintentar»», «No se pudo pedir tu anaquel: avisa al supervisor», «No queda rack libre para ti» (3261–3263, 3316); del servidor en 13+13 «En este inventario eres recontador: tu trabajo es la lista de recuentos, no contar anaqueles.», «Terminaste: ya no queda anaquel ni nivel para ti. Avisa a tu supervisor.», «Pausa de la cola: tu supervisor está repasando los errores más frecuentes. Espera su aviso.» (`inventory-rack-queue.service.ts:639, 273, 680`); del servidor en dos vueltas «No quedan racks libres. Puedes unirte a uno que alguien esté contando: repártanse el rack y la pantalla avisa si se pisan.», «No queda nada por contar que te toque a ti.» (`:777, 785`). Controles: botón «Reintentar» (`pedirRackFallo()`) → `reintentarPedirRack()`; si no, botón «Pedir anaquel» (`pausa()`; la pausa sólo la manda un 13+13) → `reintentarPedirRack()`.
  - **A24.3 — sin anaquel, sin motivo** (el `@else`), 704–706: «Sin anaquel asignado: avisa al supervisor». Sin controles.
- **8.** ninguna.

### A25 — Tira de niveles
- **3.** 728–742. `role="group"`, `aria-label` «Niveles del anaquel».
- **4.** `@if (tira().length && !resolved())`: el anaquel trae niveles (`rack.niveles`) y no hay producto reconocido.
- **5.** DEPENDE — de que el anaquel traiga niveles en el mapa. Ver «NO DETERMINADO» nº 1.
- **6.** Un botón por nivel: icono según estado (palomita = contado, guion = vacío, círculo = pendiente; persona si el nivel es de otra persona) + `n.nivel ?? n.code`. El nivel actual lleva la clase `ic-nivel--actual`.
- **7.** Cada botón (`aria-pressed` = actual; `aria-label` = `textoNivel(n)`: «Nivel {N}, contado | vacío | pendiente» + «, aquí estás» / «Nivel {N}, lo cuenta {nombre}») → `elegirNivel(n)` (un nivel ajeno no se elige: da T12).
- **8.** ninguna. El estado en palabras («contado», «vacío», «pendiente», «lo cuenta X») sólo vive en el `aria-label`.

### A26 — Botón «Terminé el anaquel X»
- **3.** 744–753.
- **4.** `@if (rackActual(); as r)` y `@if (!resolved() && !code().trim())`.
- **5.** SÍ.
- **6.** Sólo el rótulo del botón.
- **7.** Botón (icono palomita + texto; `[loading]="cerrandoRack()"`): «Terminé el anaquel {r.code}» / «Terminé mis niveles de {r.code}» (`reparto()?.partido`); `aria-label` = el mismo texto + «, dame el siguiente» → `terminarRack()`.
- **8.** ninguna.

### A27 — Aviso de cierre
- **3.** 755–757. `role="alert"`.
- **4.** Hay anaquel y `@if (avisoAlCerrar(); as ac)`. Se borra solo cuando `offline.pending() === 0` (3591), al escanear y al cambiar de anaquel o folio.
- **5.** DEPENDE. Los tres textos de `avisoPorSubir` **sólo existen en 13+13** (`this.esTrece() ? avisoPorSubir(...) : null`, 3945).
- **6.** Icono nube + uno de (`conteo-niveles.ts:256–328`):
  - sólo 13+13: «Falta 1 captura por subir. Toca «{botón}» cuando suba.» · «Faltan {N} capturas por subir. Toca «{botón}» cuando suban.» · «No se pudo revisar si todo subió. Toca «{botón}» otra vez.» — `{botón}` = «Terminé» o «Sí, está vacío».
  - ambos métodos: «No se pudo revisar lo que este teléfono tiene sin subir. Toca «{botón}» otra vez.» · «El nivel {N} tiene una captura que no ha entrado al folio. Si no sube sola, resuélvela en «Falta que hagas algo» o avisa a tu supervisor. Luego toca «Terminé».» · «Los niveles {N, M y K} tienen capturas que no han entrado al folio. Si no suben solas, resuélvelas en «Falta que hagas algo» o avisa a tu supervisor. Luego toca «Terminé».» · «Este anaquel no está vacío: tiene una captura que no ha entrado al folio. Si no sube sola, resuélvela en «Falta que hagas algo» o avisa a tu supervisor.» · «Este anaquel no está vacío: tiene {N} capturas que no han entrado al folio. Si no suben solas, resuélvelas en «Falta que hagas algo» o avisa a tu supervisor.»
- **7.** Ninguno.
- **8.** ninguna.

### A28 — Tarjeta «Anotado: …»
- **3.** 760–768. `role="status"`, `aria-live="polite"`.
- **4.** `@if (lineasAnotado(); as l)` (`anotado()` no nulo): desde que se anota hasta el siguiente escaneo (`limpiarAlEscanear`, 3748–3758).
- **5.** SÍ.
- **6.** Textos de `lineasDeAnotado` (`conteo-niveles.ts:409–429`):
  - título: «Anotado: {nombre}» / «Anotado sin nombre»
  - cuánto: «Sumaste » (si ya había partes) + `{cantidad} {abreviatura}` o el texto de la mixta («3 cja + 7 pza») + « (= {piezas} {unidad base})» o « (falta saber cuánto trae: avisa al supervisor)» + « en {anaquel} · nivel {N}». Sin nombre: `{cuánto} en {anaquel} · nivel {N}. El supervisor le pone nombre.`
  - «Llevas aquí: {total} {abreviatura}» (sólo si sumó y todas las partes van en la misma unidad)
  - icono nube + «Se sube cuando vuelva la señal» (si se anotó sin conexión)
- **7.** Botón «Deshacer esta captura» → `deshacerAnotado()` (misma acción que «Deshacer» del renglón en A50).
- **8.** ninguna.

### A29 — Hoja «Buscar producto» / «¿Qué producto es?» (componente hijo)
- **3.** Padre 769–781; hijo `components/buscador-de-producto-conteo.component.ts`, plantilla 118–230. `<dialog #hoja>` nativo, modal (se abre al montarse, 427–435).
- **4.** `@if (buscadorAbierto() && selectedFolioId(); as folioId)`. La abren: «Buscar» (A37), «Buscar el producto por nombre» (A34.6), «¿No es este producto?» (A45), y sola al no reconocer un código con conexión (`buscarTrasNoReconocido`, 3763–3769).
- **5.** SÍ.
- **6 / 7.**
  - **A29.1 — cabeza** (hijo 120–130): título «¿Qué producto es?» (viene con un código escaneado, `barcodeEscaneado()`) / «Buscar producto» · si hay código: «El código {codigo}» + « marcó **{productoMarcado}**» + «; elige el correcto.» · botón **sólo icono** (X; `aria-label` «Cerrar») → `cerrarHoja()`.
  - **A29.2 — de dónde sale la respuesta** (132–139): `vista().fallaServidor`: «No pude buscar en el servidor: te muestro lo guardado en el teléfono.» + botón «Reintentar» → `reintentar()` · si no y `sinSenal()`: «Sin señal: busco en los productos guardados en el teléfono.»
  - **A29.3 — campo** (141–168): `type="search"`, `placeholder` «Nombre, marca o código», `aria-label` «Nombre, marca o código del producto»; teclear → `alTeclear()`; flechas ↑↓ → `mover()`; Enter → `alDarEnter()`.
  - **A29.4 — línea de estado** (170, `aria-live="polite"`) → `estado()` (417–424): «Buscando…» · «{N} producto(s) · Toca el que tienes en la mano» (táctil) / «{N} producto(s) · ↑↓ para moverte, Enter elige» · «No hay nada escrito así; éste se parece.» / «…éstos se parecen.» · vacío.
  - **A29.5 — lista** (173–205; `role="listbox"`, `aria-label` «Productos encontrados»): títulos de grupo «En este anaquel ({code})», «En otros lugares», «Productos de {code} según el mapa», «Esto marcó el código» (390–412). Cada renglón (`role="option"`, toque → `elegir(r)`): `r.nombre` (con lo que coincide marcado) · `r.presentacion` (p. ej. «Pza · Cja de 24 pza») + « · » + `r.marca` · «SKU {r.sku}» + « · » + «Código {r.barcode}». Al pie, si `vista().total > vista().renglones.length`: «Hay {total}; escribe otra palabra para acercarte.»
  - **A29.6 — sin resultados** (206–212): «No encontré «{q}» en este inventario.» + si hay sugerencia: «¿Quisiste decir » + botón-enlace `{s}` → `usarSugerencia(s)` + «?»
  - **A29.7 — ayuda sin lista** (213–217): «El mapa no tiene productos en {aisleCode}. Escribe el nombre o el código.» / «Escribe dos letras del nombre o el código.»
  - **A29.8 — error** (218–223): «No pude buscar.» + botón «Reintentar» → `reintentar()`.
  - **A29.9 — sin nombre** (224–227; `ofreceSinNombre()`): botón «No lo encuentro: anótalo sin nombre» → `anotarSinNombre()` (en el padre: `anotarSinNombre()`).
  - Salidas hacia el padre: `(elegido)` → `alElegirEnElBuscador($event)`; `(sinNombre)` → `anotarSinNombre()`; `(cerrar)` → `cerrarBuscador()`.
- **8.** ninguna.

### A30 — Línea «El supervisor ya le puso nombre: …»
- **3.** 783–785. `role="status"`.
- **4.** `@for (n of offline.nombradasPorElSupervisor())`: una línea por captura «sin nombre» de este teléfono que el supervisor ya nombró. Se quitan con el siguiente escaneo (3757).
- **5.** DEPENDE.
- **6.** Palomita + «El supervisor ya le puso nombre: **{n.nombre || 'un producto'}**».
- **7.** Ninguno.
- **8.** ninguna.

### A31 — Tarjeta «No se anotó: …»
- **3.** 787–792. `role="status"`, `aria-live="polite"`.
- **4.** `@if (noAnotado(); as na)`: lo fija el teléfono cuando la captura es de la vuelta 2 y ese producto lo contó la misma persona en la 1 (`loContasteEnElPrimero`, pide `capture_pass === 2`), o el servidor con `lo_cuenta_otro`.
- **5.** NO (deducido): los dos caminos piden una segunda vuelta, que un 13+13 no tiene.
- **6.** Icono información + «No se anotó: {nombre | 'este producto'} — lo contaste en el primer conteo; déjalo, lo cuenta otra persona» (`conteo-no-anotado.ts:25`).
- **7.** Ninguno.
- **8.** ninguna.

### A32 — Instrucción (una línea)
- **3.** 795–797. `role="status"`, `aria-live="polite"`.
- **4.** `@if (!resolved())`.
- **5.** SÍ.
- **6.** `instruccion()` → `instruccionDelContador` (`conteo-niveles.ts:148–171`), la primera que aplique:
  1. sin anaquel: «Escanea un producto»
  2. anaquel por confirmar: «Ve al anaquel {code} y escanea la etiqueta de su nivel 1»
  3. ventana de niveles abierta: «Contesta por cada nivel de {code} que no contaste»
  4. producto en pantalla: «Escribe cuántas hay y toca Anotar» (no se pinta: la línea se oculta con producto)
  5. anaquel sin niveles: «Escanea un producto del anaquel {code}»
  6. ningún nivel elegido: «Escanea la etiqueta del nivel {primer nivel mío} de {code}»
  7. nivel elegido aún sin contar: «Escanea un producto del nivel {N}»
  8. nivel ya contado: «¿Terminaste el nivel {N}? Escanea la etiqueta del nivel {siguiente pendiente}» / sin pendientes: «¿Terminaste el nivel {N}? Toca «Terminé»»
- **7.** Ninguno.
- **8.** ninguna.

### A33 — Aviso «Código X: escribe el nombre…»
- **3.** 798–800. `role="status"`.
- **4.** `@if (codigoCruzado() && !resolved() && !notFound())`: quedó guardado un código escaneado (tras «¿No es este producto?» o un código numérico no reconocido) y todavía no hay producto.
- **5.** DEPENDE.
- **6.** «Código **{codigoCruzado()}**: escribe el nombre del producto que tienes en la mano.»
- **7.** Ninguno.
- **8.** ninguna.

### A34 — Producto en curso (seis estados excluyentes)
- **3.** 801–847.
- **4 / 6 / 7.**
  - **A34.1 — buscando** (`resolving()`), 801–802: icono girando + «Buscando producto…».
  - **A34.2 — reconocido** (`resolved()`), 803–814, `aria-live="polite"`: palomita · `resolved()?.product_name` · `presentacion()` (2019–2029): «Pza», «Cja de 24 pza», «Cja (no sé cuánto trae)». Botón «Cambiar» → `cambiarProducto()`.
  - **A34.3 — varios coinciden** (`candidatos().length`), 815–830: «{candidatosTotal()} productos coinciden. Toca el que contaste:» · un botón por candidato `c.product_name || 'Producto sin nombre'` → `elegirProducto(c)` · si `candidatosTotal() > candidatos().length`: «Si no está aquí, escribe una palabra más (la marca o el tamaño).»
  - **A34.4 — red lenta** (`notFound()` y `servidorNoContesto() && offline.online()`), 832–834: reloj + «La red está lenta: anótalo y se identifica al subir.»
  - **A34.5 — sin conexión** (`notFound()` y `!offline.online()`), 835–836: nube + «Sin conexión — se registra y se identifica al subir.»
  - **A34.6 — código desconocido** (`notFound()`, el resto), 837–846, `role="alert"`: triángulo + `textoDesconocido().texto` + « ({codigoCruzado() || code()})». Textos (`conteo-codigo-desconocido.ts:27–29`): «Este código no es de ningún producto: parece una etiqueta de precio. Busca el producto por nombre.» (menos de 12 dígitos) / «Este código no es de ningún producto. ¿Escaneaste la etiqueta de precio? Busca el producto por nombre.» Con `!sinNombre()`: botón «Buscar el producto por nombre» (lupa) → `buscarPorNombre()` · botón «No aparece: anotar sin nombre» → `anotarSinNombre()`.
- **5.** SÍ (A34.1 y A34.2 en cada escaneo; A34.3–A34.6 DEPENDEN del resultado de la búsqueda).
- **8.** ninguna.

### A35 — Aviso «También está en …»
- **3.** 852–857. `role="status"`.
- **4.** `@if (avisoDelMapa(); as otros)`: hay producto reconocido con `location`, hay anaquel, y **ninguna** de sus ubicaciones es de este anaquel (`ubicadoEnOtroAnaquel`, `conteo-anaquel.ts:156–163`).
- **5.** DEPENDE (del mapa de ubicaciones).
- **6.** Icono mapa + «También está en **{otros.join(', ')}**. ¿Estás en {rackActual()?.code}?»
- **7.** Ninguno.
- **8.** ninguna.

### A36 — «El anaquel X está vacío» + confirmación
- **3.** 862–876.
- **4.** `@if (rackActual(); as r)` y `@if (puedeCerrarVacio())` (3910–3917): sin producto en pantalla, sin búsqueda en curso, campo de código vacío, la cola no reporta nada contado ahí (`r.ya_contado`) y este teléfono no tiene capturas vivas en ese anaquel y vuelta.
- **5.** DEPENDE (sólo antes de anotar algo en el anaquel).
- **6 / 7.**
  - **A36.1 — botón** (`!confirmandoVacio()`), 873: «El anaquel {r.code} está vacío» (icono bandeja) → `confirmandoVacio.set(true)`.
  - **A36.2 — confirmación** (`confirmandoVacio()`), 865–871, `role="alertdialog"`: «¿{r.code} está vacío? Se guarda como 0 a propósito.» · botón «Sí, está vacío» (`[loading]="cerrandoRack()"`) → `confirmarVacio()` · botón «Volver» → `confirmandoVacio.set(false)`.
- **8.** ninguna.

### A37 — Campo «Escanea un producto» + «Buscar» + cámara
- **3.** 898–926.
- **4.** Jornada activa. Con producto reconocido el rótulo y la fila llevan la clase `ic-plegado`, que es `display: none` (1693); siguen en el DOM.
- **5.** SÍ.
- **6.** Rótulo «Escanea un producto» · `placeholder` «o escribe su nombre o código».
- **7.**
  - Campo `#codeInput` (`[attr.inputmode]="tecladoEnCodigo() ? 'text' : 'none'"`, `enterkeyhint="send"`; Enter → `onCodeEnter()`). `tecladoEnCodigo` arranca en `false` (3841) y sólo lo cambia `alternarTeclado()` (3842), que **ningún control de la plantilla llama**.
  - Botón «Buscar» (lupa + texto; `aria-label` «Buscar un producto por nombre») → `abrirBuscador(code())`.
  - Botón **sólo icono** de cámara (sólo `scanSupported()`; `aria-label` «Escanear con la cámara») → `startScan()`.
- **8.** `pTooltip="Escanear con la cámara"` en el botón de cámara (924). Es el único de la plantilla.

### A38 — Cámara a pantalla completa
- **3.** 929–938. `div` con `role="dialog"` y `aria-label` «Escanear código de barras» (no es un `<dialog>`).
- **4.** `@if (scanning())`.
- **5.** DEPENDE (teléfono con cámara y se toca el botón).
- **6.** Vídeo de la cámara · un marco · «Apunta al código de barras».
- **7.** Botón «Cancelar» (X + texto) → `stopScan()` · tecla Esc → `stopScan()`.
- **8.** ninguna.

### A39 — «¿Cuántas hay?» y unidad
- **3.** 961–1067. Todo A39–A45 vive dentro de `@if (puedeAnotar())` (961–1164).
- **4.** `puedeAnotar()` (3597): hay producto reconocido, o se eligió «sin nombre», o el código no se reconoció estando sin conexión o con la red lenta.
- **5.** SÍ.
- **6 / 7.**
  - **A39.1** (`sinNombre()`), 962: «Sin nombre: cuenta en **piezas**.»
  - **A39.2 — cantidad**, 963–995: rótulo «¿Cuántas hay?» · `p-inputnumber` (`[min]="0"`, decimales: 3 si `admiteDecimalesAhora()`, si no 0; `[showButtons]="true"` horizontal: PrimeNG le dibuja un botón «−» y uno «+») · teclas → `onQtyKey($event)` (Enter anota, salvo sospecha de código → T17).
  - **A39.3 — botones de unidad** (`resolved()`), 1013–1020, `role="radiogroup"`, `aria-label` «¿En qué contaste?»: hasta 3 botones de `botonesUnidad().botones`; texto `b.etiqueta` («Pza», «Cja de 24 pza»; con tres unidades sólo «Pza», «Cja», «Paq»), `aria-label` `b.completa` → `tocarUnidad(b.unit)` · botón «Otra» (puntos suspensivos + texto; `aria-label` «Otra unidad») → `abrirOtraUnidad()`.
  - **A39.4 — selector completo** (`otraUnidadAbierta()`), 1021–1032: `p-select` (`ariaLabel` «Unidad en la que estás contando») con `opcionesDeUnidad()`: «pza», «cja · 1 = 24 pza», «cja · no sé cuánto trae», y siempre al final «Otra unidad…» → `alCambiarUnidad()`.
  - **A39.5 — unidad escrita** (`unidadOtra()`), 1033–1049: campo (`placeholder` «CAJA», `aria-label` «Nombre de la unidad, por ejemplo CAJA») · «Cuenta en {otraUnidad() || 'esa unidad'} y teclea cuántas hay. No necesitas saber cuántas piezas trae.»
  - **A39.6 — chips de aviso** (`@for r of rotulosDeUnidad()`), 1061–1065 (`conteo-rotulo-de-unidad.ts:50–75`): «Este producto no dice en qué viene: cuenta en piezas y avisa al supervisor» (sin unidad, contestó el servidor) · «Sin señal no sé en qué viene: cuenta como venga y elige la unidad» (sin unidad, salió del catálogo descargado) · «No sé cuántas piezas trae: avisa al supervisor» (unidad sin equivalencia). Los dos primeros llevan triángulo.
- **8.** ninguna.

### A40 — Aviso de unidad (párrafo)
- **3.** 1081–1087.
- **4.** `puedeAnotar()` y `@if (resolved() && !unidad())`. Es la misma condición que los dos primeros chips de A39.6: salen a la vez.
- **5.** DEPENDE.
- **6.** `!unidadConfirmada()`: «Sin señal no sé en qué viene este producto: cuenta como venga y elige la unidad.» · si no: «Este producto no tiene unidad en el catálogo. Cuenta como venga y avisa al supervisor.»
- **7.** Ninguno.
- **8.** ninguna.

### A41 — La cuenta (conversión o mixta)
- **3.** 1106–1116.
- **4.** `puedeAnotar()` y: `cuentaMixta()` (hay partes anteriores), o si no `conversion()` (cantidad tecleada, unidad distinta de la nativa, factor conocido distinto de 1 y unidad nativa conocida).
- **5.** DEPENDE.
- **6.** Mixta: «**{cm.texto}**» → «3 cja + 7 pza = 79 pza» / «3 cja + 2 paq (falta saber cuánto trae cada paq)» (`conteo-mixta.ts:65–83`). Conversión: «{c.cantidad} {unidad} × {c.factor} = **{c.total} {nativa}**» · «¿La caja trae 24? Si no, toca otra unidad.» (`preguntaDelFactor`; el artículo y la palabra cambian con la unidad).
- **7.** Ninguno.
- **8.** ninguna.

### A42 — Teclado de la app
- **3.** 1129–1139. `role="group"`, `aria-label` «Teclado para escribir la cantidad».
- **4.** `puedeAnotar()` y `@if (tecladoApp() && resolved())`. `tecladoApp` se guarda en el teléfono (`conteo-preferencias`).
- **5.** DEPENDE (preferencia del teléfono).
- **6.** Doce posiciones: «1»…«9», «.» (sólo si la unidad admite decimales; si no, un hueco), «0», icono de borrar.
- **7.** Un botón nativo por tecla (`aria-label`: el dígito, «Punto decimal» o «Borrar el último número») → `tecla(t)`.
- **8.** ninguna.

### A43 — Aviso «No se guardó…»
- **3.** 1141–1143. `role="alert"`.
- **4.** `puedeAnotar()` y `@if (noSeGuardo())`: falló `offline.queueScan` (4570–4581).
- **5.** DEPENDE.
- **6.** Triángulo + «No se guardó. Toca «Anotar» otra vez; si vuelve a salir, avisa a tu supervisor.»
- **7.** Ninguno.
- **8.** ninguna.

### A44 — Botón «Anotar …»
- **3.** 1144.
- **4.** `puedeAnotar()`.
- **5.** SÍ.
- **6.** El rótulo, el primero que aplique: «Anotar {textoDePartes(partesConLaActual())}» (más de una parte: «Anotar 3 cja + 7 pza») · «Anotar {c.cantidad} {unidad} = {c.total} {nativa}» (con conversión) · «Anotar {qty()} {palabraDeUnidad(unidadEnviada(), qty())}» · «Anotar» (sin cantidad).
- **7.** Botón (palomita + texto; `[loading]="submitting()"`; `[disabled]="!codigoParaAnotar() || (!partesAnteriores().length && (qty() === null || qty() === undefined))"`) → `submit()`.
- **8.** ninguna.

### A45 — Acciones secundarias de la captura
- **3.** 1150–1163.
- **4.** `puedeAnotar()` y `@if (resolved() && !corrigiendo())`.
- **5.** SÍ (los dos primeros botones siempre; los otros dos según lo tecleado).
- **6.** Sólo los rótulos.
- **7.**
  - Botón «¿No es este producto?» (icono interrogación) → `noEsEste()` (abre A29 como «¿Qué producto es?»).
  - Botón «¿No sale el teclado? Usa el de la app» / «Usar el teclado del teléfono» (según `tecladoApp()`) → `alternarTecladoApp()`.
  - Botón «Agregar otra unidad» (icono +; sólo `(qty() ?? 0) > 0 && !unidadOtra()`) → `agregarOtraUnidad()`.
  - Botón «Quitar {textoDePartes(última parte)}» (sólo `partesAnteriores().length`) → `quitarUltimaParte()`.
- **8.** ninguna.

### A46 — Ventana «¿Otra vez N …?»
- **3.** 1180–1195. `<dialog #dobleDialog>` nativo, modal. Esc no la cierra.
- **4.** `@if (preguntaDobleToque(); as q)`: al anotar la misma cantidad, unidad, producto, anaquel y vuelta que una captura viva de hace menos de 60 s (`dobleToque`, `conteo-anaquel.ts:98–113`); no aplica a la mixta ni a «Corregir».
- **5.** DEPENDE.
- **6.** «¿Otra vez {q.cantidad} {unidad}» + « de {q.previa.nombre}» + «?» · «Ya anotaste {q.cantidad} {unidad} aquí hace {q.segundos} s» · si se escanea con la ventana abierta (`dobleEscaneoNo()`, `role="alert"`): «Primero contesta: ¿sumar o era el mismo?»
- **7.** Botón «Sumar» → `sumarDobleToque()` · Botón «Era el mismo» → `eraElMismo()` · campo oculto del lector (clase `ic-escaneo-oculto`; `aria-label` «Lector (contesta primero la pregunta)»; Enter → `alEscanearEnDoble()`).
- **8.** ninguna.

### A47 — «Corrigiendo: reemplaza a N»
- **3.** 1196–1202. `role="status"`.
- **4.** `@if (corrigiendo(); as c)`. Sólo lo fija `corregirDelFeed()` (2349–2356).
- **5.** NO — por el teléfono: `corregirDelFeed` regresa sin hacer nada si `esTrece()` (2351) y su botón no se pinta (1257).
- **6.** Lápiz + «Corrigiendo: reemplaza a {c.total}».
- **7.** Botón «Cancelar» → `corrigiendo.set(null)`.
- **8.** ninguna.

### A48 — Aviso «…esperan saber en qué conteo van»
- **3.** 1208–1214. `role="status"`.
- **4.** `@if (offline.esperandoFase() > 0)`: hay capturas guardadas sin vuelta (se capturó sin anaquel y sin una lectura fresca del avance). Cuenta la cola de todos los folios.
- **5.** DEPENDE.
- **6.** Reloj + por folio: «**{a.n}** de {a.folio || 'otro folio'}» separados por «, » + « esperan saber en qué conteo van: suben solas en cuanto se sepa.»
- **7.** Botón «Recargar» (icono refrescar) → `reintentarAvance()`.
- **8.** ninguna.

### A49 — «Hoy llevas N productos anotados»
- **3.** 1217–1229.
- **4.** Jornada activa (siempre).
- **5.** SÍ.
- **6.**
  - **A49.1 — la cifra**, 1218–1221: «Hoy llevas **{avance().llevas}** » + «producto anotado» (si es `'1'`) / «productos anotados». `avance().llevas` ← `progress().mine`, o «—» sin lectura (`conteo-avance-publicado.ts`). En el servidor `mine` = renglones del folio cuyo `counted_by_1` (o `_2` en la vuelta 2) es el usuario (`inventory-count.service.ts:3769–3777`); la consulta no filtra por fecha.
  - **A49.2 — fallo de lectura** (`avance().aviso`), 1222–1228, `role="alert"`: «No se pudo leer el avance del folio.» (sin lectura previa) / «No se pudo actualizar el avance: es el de la última lectura.»
- **7.** Botón «Reintentar» (sólo A49.2) → `reintentarAvance()`.
- **8.** ninguna.

### A50 — «Lo anotado en este anaquel»
- **3.** 1238–1272.
- **4.** `@if (feedDelAnaquel().length)`: hasta 5 renglones (un renglón por producto) de lo que ESTE teléfono anotó en el anaquel y vuelta actuales; sin anaquel, los últimos 5 (2032–2036).
- **5.** SÍ. En 13+13 no se pinta «Corregir» (`@if (!esTrece())`, 1257) y por lo mismo no aparece «corregido HH:mm».
- **6.** Título «Lo anotado en este anaquel». Por renglón:
  - nombre → `e.base.nombre || e.base.sku || '—'`
  - cantidad: si las partes van en unidades distintas → `partesTexto(e)` con la sigla cruda («3 CJA + 7 PZA», 1906–1908) · si no → `{e.total} {palabraDeUnidad(e.unidad, e.total)}` y, con más de una parte, «12 + 6»
  - «corregido {hora(e.ts)}» (si hubo un «Corregir»)
  - renglón deshecho (`e.total === null`): clase `ic-feed-borrada` (tachado) y el texto «deshecho»
- **7.** Por renglón vivo: botón «Corregir» (`aria-label` «Corregir {nombre | sku | 'este conteo'}»; sólo fuera de 13+13) → `corregirDelFeed(e)` · botón «Deshacer» (`severity="danger"`; `[disabled]="!!deshaciendo()"`; `aria-label` «Deshacer la última captura de {nombre | sku | 'este producto'}») → `deshacerUltima(e)`.
- **8.** ninguna.

### A51 — «Salir del conteo» + confirmación
- **3.** 1278–1290.
- **4.** Jornada activa (siempre), al final de la página.
- **5.** SÍ.
- **6 / 7.**
  - **A51.1 — botón** (`!confirmandoSalida()`), 1288: «Salir del conteo» (icono salir) → `confirmandoSalida.set(true)`.
  - **A51.2 — confirmación** (`confirmandoSalida()`), 1280–1286, `role="alertdialog"`: «¿Ya terminaste por hoy? Lo que no subió se sigue subiendo.» · botón «Sí, salir» (`[loading]="finishing()"`) → `confirmandoSalida.set(false); finishCount()` · botón «Volver» → `confirmandoSalida.set(false)`.
- **8.** ninguna.

### Fuera de la plantilla (no cuentan como apartados)
- **X1 — `confirm()` nativo del navegador** (`core/guards/count-focus.guard.ts:26–41`), al salir de la ruta con jornada activa o con cola pendiente: «Tienes un conteo en curso: si sales ahora se interrumpe.» y/o «Quedan {N} escaneo(s) sin subir. Se guardan en este dispositivo, pero no entran al folio hasta que vuelvas a abrir esta pantalla con conexión.» + «¿Quieres salir de todas formas?»
- **X2 — aviso nativo `beforeunload`** (2615–2620), al cerrar o recargar con `offline.pending() > 0`. El texto lo pone el navegador.
- **X3 — señales de sonido y vibración** (`senal()`, 3857–3880; `conteo-senal.ts`): cuatro tipos (reconocido, anotado, pregunta, error). No son visuales.

---

## Conteos

### 1. Apartados y sub-apartados
**Cómo conté:** un apartado por región de un solo propósito, en el orden de la plantilla (A1–A51). Sub-apartado = región interna con id propio en este documento (A6.1…): A6 (3), A10 (1), A19 (4), A21 (5), A24 (3), A29 (9), A34 (6), A36 (2), A39 (6), A49 (2), A51 (2). Las variantes de texto de un mismo aviso (A7, A8, A18, A27) no cuentan como sub-apartados. X1–X3 no cuentan.

| | Apartados | Sub-apartados | Suma |
|---|---:|---:|---:|
| Total | **51** | **43** | **94** |
| SÍ en 13+13 | 19 | — | |
| DEPENDE en 13+13 | 28 | — | |
| NO en 13+13 | 4 (A14, A15, A31, A47) | 0 | |
| **Se ven en 13+13 (SÍ + DEPENDE)** | **47** | **43** | **90** |

- SÍ (19): A1, A2, A4, A17, A18, A19, A22, A26, A28, A29, A32, A34, A37, A39, A44, A45, A49, A50, A51.
- DEPENDE (28): A3, A5, A6, A7, A8, A9, A10, A11, A12, A13, A16, A20, A21, A23, A24, A25, A27, A30, A33, A35, A36, A38, A40, A41, A42, A43, A46, A48.
- De los 4 «NO», uno lo excluye el teléfono (A47) y tres se dedujeron del servidor y de la cola (A14, A15, A31): **la plantilla no los condiciona al método**.
- Piezas que no se ven en 13+13 dentro de apartados que sí: botón «Corregir» y la marca «corregido HH:mm» (A50); la rama «reemplazó tu captura…» y el botón «Sumar: a + b = c» (A12); los títulos «Segundo conteo» (A17, A18) y «segundo conteo» / «reconteo» (A19, A22); los avisos T3 y T4.
- Piezas que sólo existen en 13+13: los tres textos «Falta(n) N captura(s) por subir…» / «No se pudo revisar si todo subió…» (A27); «El reparto se reanuda a las HH:mm.» y el botón «Pedir anaquel» (A24.2); los motivos «En este inventario eres recontador…», «Terminaste: ya no queda anaquel ni nivel para ti…» y «Pausa de la cola…» (A24.2).

### 2. Controles accionables
**Cómo conté:** elementos de control escritos en la plantilla (un elemento dentro de un `@for` cuenta una vez, aunque en pantalla se repita por renglón). Gestos de teclado aparte.

| | Padre | Hijo (A29) | Total |
|---|---:|---:|---:|
| `<button>` | 61 (56 con `pButton` + 5 nativos: chip A5, nivel A25, unidad y «Otra» A39.3, tecla A42) | 5 | 66 |
| `<input>` | 7 (A10.1, A19, A20, A21, A37, A39.5, A46 oculto) | 1 | 8 |
| `p-select` | 2 (A4, A39.4) | 0 | 2 |
| `p-inputnumber` | 1 (A39.2; PrimeNG le agrega 2 botones «−» y «+») | 0 | 1 |
| renglón con `(click)` que no es botón | 0 | 1 (`role="option"`) | 1 |
| **Total** | **71** | **7** | **78** |

- De los 61 botones del padre, **14 están dentro de un `@for`** (se multiplican por dato): 335, 352, 378, 413, 438, 461, 616, 620, 732, 824, 1015, 1133, 1258, 1262.
- Botones **sólo icono** (el nombre vive en `aria-label`): 4 en el padre (reenviar de A13, reenviar de A14, cámara de A37, borrar de A42) y 1 en el hijo (cerrar de A29.1). Los botones de nivel (A25) muestran icono + número y su estado en palabras va en `aria-label`.
- Gestos de teclado en la plantilla del padre: 7 `(keydown…)` — Enter en 6 campos (A10.1, A19, A20, A21, A37, A46) y Esc en A38; más `(onKeyDown)` en la cantidad (A39.2). Eventos de `<dialog>`: `(cancel)` en A19, A20 y A46; `(close)` en A21.

**Visibles a la vez en la captura normal de un 13+13** (anaquel tomado, un nivel elegido, sin ventanas, con conexión, sin pendientes ni avisos, catálogo listo, teléfono con cámara). Depende de dos cosas que cambian a cada escaneo, así que van los dos momentos:

**(a) Esperando el escaneo (sin producto en pantalla, campo vacío)** — fijos **5 + N**, donde N = niveles del anaquel:
1. N botones de nivel (A25)
2. «Terminé el anaquel X» (A26)
3. Campo «Escanea un producto» (A37)
4. «Buscar» (A37)
5. Botón de cámara (A37)
6. «Salir del conteo» (A51)

Se suman según el momento: «El anaquel X está vacío» (A36, +1, sólo antes de anotar algo en ese anaquel) · «Deshacer esta captura» (A28, +1, desde que se anota hasta el siguiente escaneo) · «Deshacer» por renglón de A50 (+0 a +5). Con un anaquel de 5 niveles: **11** al llegar al anaquel; **hasta 16** a media cuenta, recién anotado y con 5 renglones.

**(b) Con producto reconocido, por teclear la cantidad** — la tira, «Terminé», «El anaquel está vacío» y el campo de escaneo con sus dos botones dejan de verse (condición o `display: none`):
1. «Cambiar» (A34.2)
2. Campo de cantidad (A39.2)
3. «−» y «+» del campo (2)
4. Botones de unidad: de 0 a 3 (A39.3)
5. «Otra» (A39.3)
6. «Anotar …» (A44)
7. «¿No es este producto?» (A45)
8. «¿No sale el teclado? Usa el de la app» (A45)
9. «Agregar otra unidad» (A45, sólo con cantidad mayor que 0)
10. «Salir del conteo» (A51)

Con un producto de dos unidades: **11** antes de teclear, **12** con cantidad. Se suman: «Deshacer» por renglón de A50 (+0 a +5 → hasta **17**) · el teclado de la app si está encendido (+11, o +12 con punto decimal → hasta **29**) · el selector completo de unidad si se tocó «Otra» (+1, o +2 con el campo de nombre) · «Quitar …» en captura mixta (+1).

### 3. Diálogos, paneles y hojas
**Cómo conté:** búsqueda de `<dialog`, `role="dialog"` y `role="alertdialog"` en las dos plantillas, más lo que abre la clase por fuera.

- `<dialog>` nativos modales: **5**
  1. A19 «Tu anaquel ahora es» / «Vas a ayudar en» (`#cambioDialog`, 552)
  2. A20 aviso «Te ayuda … con …» (`#ayudaDialog`, 581)
  3. A21 «X: N niveles sin contar» (`#nivelesDialog`, 600)
  4. A46 «¿Otra vez N …?» (`#dobleDialog`, 1180)
  5. A29 hoja «Buscar producto» / «¿Qué producto es?» (`#hoja`, en el hijo, 119) — su CSS la ancla abajo en teléfono (`margin: auto 0 0 0`, hijo 242)
- Capa a pantalla completa que no es `<dialog>`: **1** — A38 cámara (`role="dialog"`, 930).
- Confirmaciones en línea con `role="alertdialog"`: **2** — A36.2 «¿X está vacío?» (865) y A51.2 «¿Ya terminaste por hoy?» (1280).
- Nativos del navegador, fuera de la plantilla: **2** — X1 `confirm()` y X2 `beforeunload`.
- Paneles de PrimeNG: los desplegables de los 2 `p-select` y el contenedor `p-toast`.
- `p-dialog`: 0 · `app-side-peek`: 0 · `p-drawer` / `p-sidebar`: 0.

### 4. Tamaños de letra declarados en `styles:` (archivo principal, 1295–1814)
**Cómo conté:** cada `font-size:` del bloque, agrupado por token (o por valor crudo). 83 declaraciones, **22 tamaños distintos** (7 tokens + 15 valores crudos).

| Token | Veces | | Valor crudo | Veces |
|---|---:|---|---|---:|
| `--fs-body` (respaldo 1rem) | 20 | | `.8rem` | 4 |
| `--fs-xs` (12 sin respaldo + 1 con `.75rem`) | 13 | | `1.05rem` | 3 |
| `--fs-sm` (10 con `.875rem` + 2 sin respaldo) | 12 | | `.78rem` | 3 |
| `--fs-lg` (1.125rem) | 7 | | `1.5rem` | 2 |
| `--fs-h2` (1.5rem) | 3 | | `1.4rem` | 2 |
| `--fs-md` (1rem) | 1 | | `1.25rem` | 2 |
| `--fs-display` (2.5rem) | 1 | | `1.15rem` | 2 |
| | | | `2.75rem`, `2.5rem`, `1.875rem`, `1.2rem`, `1.1rem`, `1rem`, `.95rem`, `.75rem` | 1 cada uno |
| **Subtotal tokens** | **57** | | **Subtotal crudos** | **26** |

- 6 de las 83 están en selectores cuya clase **no aparece en la plantilla** (`.ic-rack-code` `--fs-md`, `.ic-rack-name` `--fs-xs`, `.ic-feed-sku` `--fs-xs`, `.ic-prod-meta` `.8rem`, `.ic-llevas` `--fs-sm`, `.ic-llevas-txt b` `--fs-lg`). Clases declaradas en estilos y ausentes de la plantilla: `ic-avance-barra`, `ic-avance-fill`, `ic-cambio-fondo`, `ic-doble`, `ic-fase`, `ic-feed-sku`, `ic-llevas`, `ic-llevas-txt`, `ic-prod-info`, `ic-prod-meta`, `ic-rack-chip`, `ic-rack-code`, `ic-rack-name`, `ic-terminar`.
- Varios de los crudos son de iconos (`.ic-empty i` 2.5rem, `.ic-start i` / `.ic-done i` 2.75rem, `.ic-prod i` 1.4rem, `.ic-scan-btn .p-button-icon` 1.4rem, `.ic-prod-linea i` 1.1rem, `.ic-net i` 1rem).
- Hijo (A29), por separado: 14 declaraciones, 4 tamaños — `--fs-sm` 6, `--fs-body` 4, `--fs-xs` 3, `--fs-lg` 1; ningún valor crudo.

### 5. Tokens de color usados como `color:` en `styles:` (archivo principal)
**Cómo conté:** cada declaración `color:` (sin `border-color`, `background` ni `outline`), agrupada por token. 92 declaraciones, 13 tokens + 2 valores fijos.

| Token | Veces | Nota |
|---|---:|---|
| `--text-main` | 31 | |
| `--text-muted` | 13 | |
| `--warn-soft-fg` | 13 | 7 con respaldo `#92400e`, 5 sin respaldo, 1 con `#92400E` |
| `--fg-2` | 9 | |
| `--ok-soft-fg` | 5 | |
| `--bad-soft-fg` | 4 | |
| `--bad-fg` | 4 | 2 en iconos (`.ic-done-sucia i`, `.ic-prod-bad i`) y 2 en texto (`.ic-doble-no`, `.ic-cambio-no`) |
| `--action` | 3 | las 3 en iconos (`.ic-start i`, `.ic-fase i`, `.ic-rack-chip i`) |
| `--ok-fg` | 2 | las 2 en iconos (`.ic-done i`, `.ic-prod-ok i`) |
| `--info-soft-fg` | 2 | |
| `#09090B` (fijo) | 2 | botón «Cancelar» de la cámara |
| `--warn-fg` | 1 | en icono (`.ic-prod-warn i`) |
| `--text-faint` | 1 | en icono (`.ic-empty i`) |
| `--fg-1` | 1 | `.ic-tecla` |
| `#fff` (fijo) | 1 | «Apunta al código de barras» |

- `--danger-fg` y `--fg-3` no se usan. El botón «Deshacer» de A50 toma su color de `severity="danger"` de PrimeNG, no de este bloque.
- 9 de las 92 colorean un icono (`<i>`), no texto. 10 de las 92 están en selectores cuya clase no aparece en la plantilla (`.ic-fase`, `.ic-fase i`, `.ic-rack-chip i`, `.ic-rack-code`, `.ic-rack-name`, `.ic-prod-meta`, `.ic-feed-sku`, `.ic-doble`, `.ic-llevas`, `.ic-llevas-txt b`).
- Hijo (A29), por separado: `--text-muted` 4, `--text-main` 4, `--fg-2` 4, `--warn-soft-fg` 2, `--bad-fg` 1, `--action` 1, `inherit` 1.

### 6. Regiones `aria-live`
**Cómo conté:** búsqueda de `aria-live` en las dos plantillas; aparte, los `role="status"` y `role="alert"`, que anuncian sin el atributo.

| Línea | Apartado | Qué anuncia |
|---|---|---|
| 626 | A21.3 | la aparición del botón «Confirmar vacío(s): …» (`polite`) |
| 761 | A28 | la tarjeta «Anotado: …» (`polite`, además `role="status"`) |
| 788 | A31 | la tarjeta «No se anotó: …» (`polite`, además `role="status"`) |
| 796 | A32 | la instrucción (`polite`, además `role="status"`) |
| 810 | A34.2 | la línea del producto reconocido (`polite`) |
| hijo 170 | A29.4 | el estado de la búsqueda (`polite`) |

- `role="status"` (14): 250 (A6), 285 (A7), 309 (A8), 399 (A12), 454 (A14), 687 (A23), 761 (A28), 784 (A30), 788 (A31), 796 (A32), 799 (A33), 853 (A35), 1197 (A47), 1209 (A48).
- `role="alert"` (14): 311 (A8), 317 (A9), 329 (A10), 372 (A11), 432 (A13), 473 (A15), 484 (A16), 568 y 571 (A19.3), 756 (A27), 840 (A34.6), 1142 (A43), 1185 (A46), 1223 (A49.2).
- Sin región viva ni `role`: A5 (chip), A24 (estados sin anaquel), A34.1 («Buscando producto…»), A34.3–A34.5, A40, A41, A49.1.

### 7. El mismo dato en más de un apartado

| Dato | Dónde |
|---|---|
| Código del anaquel (`rackActual().code`) | A22 · A26 (botón) · A32 (instrucción) · A36 (botón y pregunta) · A35 («¿Estás en X?») · A28 («en X · nivel N») · A21 (título) · A20 (título) · A29.5 (título de grupo) · T13, T18, T22 |
| Nivel actual | A22 («nivel 2 de 5») · A25 (botón marcado) · A32 («…del nivel 2») · A28 («· nivel 2») · T13 |
| Cuántas faltan por subir | A7 («Subiendo N…» / «N sin subir», cola entera) · A23 («N por subir», cola entera) · A6.2 («N sin subir todavía», sólo el folio) · A18 («Faltan N escaneos por subir») · A27 («Faltan N capturas por subir», sólo el folio). **A7 y A23 cumplen la misma condición y se pintan a la vez mientras se cuenta.** |
| Sin conexión | A7 («Sin conexión») · A23 («Sin señal») · A9 · A34.5 («Sin conexión») · A28 («…cuando vuelva la señal») · A29.2 («Sin señal») · A11 · A39.6 y A40 («Sin señal») |
| En qué conteo va | A17 («Primer conteo») · A19.1 y A22 («primer conteo») · A18 («Primer conteo terminado») |
| La última captura (producto y cantidad) | A28 (tarjeta) · A50 (primer renglón). «Deshacer esta captura» (A28) y «Deshacer» (A50) deshacen la misma captura. |
| Lo que llevo de ese producto aquí | A28 («Llevas aquí: N») · A50 (total y «12 + 6») |
| Cuánto trae la caja (factor) | A34.2 («Cja de 24 pza») · A39.3 (botón «Cja de 24 pza», con menos de tres unidades) · A41 («× 24 =» y «¿La caja trae 24?») · A44 («Anotar 3 cja = 72 pza») |
| Cantidad tecleada | A39.2 (campo) · A41 (la cuenta) · A44 (rótulo del botón) |
| Producto sin unidad | A39.6 (chip) · A40 (párrafo): misma condición, a la vez, con dos redacciones — chip «…cuenta en piezas y avisa al supervisor» / párrafo «…Cuenta como venga y avisa al supervisor.»; y chip «Sin señal no sé en qué viene: cuenta como venga y elige la unidad» / párrafo «Sin señal no sé en qué viene este producto: cuenta como venga y elige la unidad.» |
| Capturas que esperan producto, unidad o reenvío | A5 (suma en el chip) · A6.2 («N esperan que digas…», «el sistema no aceptó N») · cabeceras de A10, A11, A13 · A18 |
| Capturas sin vuelta | A6.2 («N esperan saber en qué conteo van») · A48 |
| Qué hacer ahora | A32 (instrucción) · A22 (cuando no hay nivel elegido el rótulo del nivel dice «Escanea la etiqueta de un nivel») · A37 (rótulo fijo «Escanea un producto»). Sin anaquel, A32 y el rótulo de A37 dicen lo mismo: «Escanea un producto». |
| Quién ayuda a quién | A19.1 · A20 · A22 · `aria-label` de A25 |
| Sin anaquel tras un fallo | A24.2 («No se pudo pedir tu anaquel: avisa al supervisor») y T11 («Sin anaquel asignado») salen juntos |
| «Salir del conteo» | A17 (dentro del párrafo) · A51.1 (el botón) |

Mismo rótulo de botón con acción distinta: «Reintentar» ×6 (A7 `retrySync`, A8 `reintentarCatalogo`, A24.2 `reintentarPedirRack`, A49.2 `reintentarAvance`, A29.2 y A29.8 `reintentar`) · «Volver» ×3 (A21, A36.2, A51.2) · «Entendido» ×2 (A12, A20) · «Cancelar» ×2 (A38, A47) · «Buscar» ×2 (A10.1, A37) · «Reenviar» (A16) junto a «Reenviar ahora» / «Reenviar las N» (A13) · «Sumar» (A46) junto a «Sumar: a + b = c» (A12) · «Salir» (A2) junto a «Salir del conteo» y «Sí, salir» (A51).

### 8. Términos del oficio en pantalla sin definición visible

| Término | Línea(s) | Nota |
|---|---|---|
| «anaquel» | 555, 559, 690, 705, 751, 866, 873, 1240 | |
| «rack» | 455; 3316 («No queda rack libre para ti»); 3985 y 4124 («No queda rack libre»); motivos del servidor («No quedan racks libres…») | convive con «anaquel» para lo mismo |
| «nivel», «etiqueta del nivel», «etiqueta del anaquel» | 559, 571, 602, 614, 631; `conteo-niveles.ts:112, 157–170` | |
| «folio» | 192, 204, 259, 318, 433, 485, 527, 533, 535, 537; `conteo-avance-publicado.ts:52` | |
| «inventario» | 163; hijo 208; motivos del servidor | convive con «folio» |
| «captura(s)» | 259, 261, 433, 455, 474, 521, 533, 766 | |
| «escaneo(s)» | 330, 373, 485, 523, 527, 530, 535 | convive con «captura» |
| «conteo» (el acto y la vuelta) | 163, 501, 502, 519, 537, 539, 1288 | |
| «vuelta» | 474, 475, 476, 521 | convive con «primer conteo / segundo conteo» (501, 519, `conteo-niveles.ts:141`) y con «en qué conteo van» (261, 1211) |
| «reconteo» | `conteo-niveles.ts:141` (vuelta 3) | |
| «recontador», «lista de recuentos» | motivo del servidor (`inventory-rack-queue.service.ts:639`) | sólo 13+13 |
| «sin subir» / «por subir» / «subidas» / «Subiendo» | 261, 287, 291 / 687, 530 / 259 / 294 | |
| «señal» / «conexión» | 261, 312, 381, 687, 1083 / 287, 318, 381, 836 | dos palabras para lo mismo |
| «catálogo» | 309, 312, 318, 1085 | |
| «el mapa» | hijo 214; título de grupo (hijo 402); T21 (4118) | A35 no lo nombra |
| «sin nombre» | 844, 962; `conteo-niveles.ts:418`; hijo 226 | |
| «modo conteo» | 502 | |
| «cantidad física» | 164 | |
| «registra» / «anotar» / «guardadas» | 164, 836 / 844, 1144, 762 / 259, 261 | tres verbos para el mismo acto |
| «SKU» | 347; hijo 196 | |
| «código» | 333, 358, 799, 840 | |
| «etiqueta de precio» | `conteo-codigo-desconocido.ts:28–29` | |
| «el reparto» | 696 | sólo 13+13 |
| «Pausa de la cola» | motivo del servidor (`inventory-rack-queue.service.ts:680`) | sólo 13+13 |
| «el sistema» | 164, 261, 533 | |
| «supervisor» | 355, 433, 485, 533, 535, 537, 705, 784, 1085, 1142 | no dice quién es |
| «quien arma el equipo» | 193 | |
| «lo cuenta otra persona» | `conteo-no-anotado.ts:25`; `conteo-ayuda.ts:120` | |
| Abreviaturas de unidad «pza», «cja», «paq», «kg», «dsp», «bol», «bto» | `conteo-niveles.ts:348–354`; se pintan en A11, A28, A34.2, A39, A41, A44, A46, A50 | |
| Siglas crudas «CJA», «PZA» | 1908 (A50, renglón con unidades mezcladas) | |
| «mixta» como unidad | 4628 guarda `unit: 'MIXTA'` cuando la mixta no tiene total; A50 la pinta con `palabraDeUnidad` → «mixta» | |
| «(no sé cuánto trae)» / «No sé cuántas piezas trae» | 2028, 2109; `conteo-rotulo-de-unidad.ts:69` | |
| «Otra unidad…», «CAJA» | 2115, 1045 | |

---

## Control de mi propio trabajo

Búsqueda independiente sobre la plantilla del padre (líneas 145–1294), comparada con lo listado arriba:

| Qué | Encontrado por búsqueda | Listado en este inventario | ¿Cuadra? |
|---|---:|---:|---|
| `<p-dialog` | 0 | 0 | sí |
| `<app-side-peek` | 0 | 0 | sí |
| `<p-drawer` / `<p-sidebar` | 0 | 0 | sí |
| `<dialog ` (nativo) | 4 | 4 (A19, A20, A21, A46) | sí |
| `<button` | 61 | 61 | sí |
| `<p-button` | 0 | 0 | sí |
| `pButton` | 57 menciones = 56 botones + 1 dentro de un comentario (línea 1121) | 56 | sí |
| `(click)=` | 61 | 61 (uno por botón) | sí |
| `<input` | 7 | 7 | sí |
| `<p-select` | 2 | 2 | sí |
| `<p-inputnumber` | 1 | 1 | sí |
| `aria-live` | 5 | 5 | sí |
| `pTooltip` / `title=` | 1 / 0 | 1 / 0 | sí |
| componentes hijos `<app-…>` | 1 | 1 (A29) | sí |

Los 61 botones, por línea y apartado: 172 (A2) · 243 (A5) · 268 (A6) · 292 (A7) · 313 (A8) · 335, 349, 352, 359 (A10) · 378 (A11) · 413, 421 (A12) · 438, 443 (A13) · 461 (A14) · 475, 476 (A15) · 491 (A16) · 503 (A17) · 539 (A18) · 565, 573 (A19) · 590 (A20) · 609, 616, 620, 628, 635 (A21) · 699, 702 (A24) · 732 (A25) · 746 (A26) · 766 (A28) · 813, 824, 842, 844 (A34) · 868, 869, 873 (A36) · 921, 924 (A37) · 936 (A38) · 1015, 1018 (A39) · 1133 (A42) · 1144 (A44) · 1153, 1155, 1157, 1160 (A45) · 1189, 1190 (A46) · 1200 (A47) · 1212 (A48) · 1226 (A49) · 1258, 1262 (A50) · 1283, 1284, 1288 (A51).

Hijo (A29, plantilla 118–230): 1 `<dialog`, 5 `<button`, 1 `<input`, 1 renglón con `(click)`, 1 `aria-live` — todos listados.

---

## NO DETERMINADO

1. **Si un anaquel de un folio 13+13 puede llegar sin niveles** (`rack.niveles` vacío). De eso dependen A25, A21, el rótulo «nivel N de M» de A22 y las variantes 5–8 de A32. El servidor dice en un comentario que el 13+13 cuenta por nivel del croquis (`inventory-rack-queue.service.ts:554–561`) y exige los niveles al cerrar sólo `if (exigir && niveles.length)` (`:1050`); no leí una validación que impida abrir un 13+13 con un anaquel sin niveles. Por eso A25 va como DEPENDE y no como SÍ.
2. **Qué cuenta exactamente «Hoy llevas N» en un 13+13** (A49.1). La cifra es `mine` = renglones del folio con `counted_by_1` igual al usuario, sin filtro de fecha. No leí cómo se llena `counted_by_1` cuando varias personas suman al mismo renglón (caso normal en 13+13: capturas `add` desde anaqueles distintos), así que no sé si el número coincide con «productos que yo anoté».
3. **Si el aviso A12 («se sumó a lo de…») aparece de verdad en un 13+13.** El código del servidor lo permite (`capture_mode: 'added'` no mira el método) y el teléfono lo registra; no medí con qué frecuencia ni lo ejercí.
4. **Si la columna `method` existe en la base que sirve a los teléfonos.** Sin ella, `GET inventory/counts/mine` contesta `'dos_vueltas'` para todo folio (`inventory-count.service.ts:4648–4651`), `esTrece()` sería falso y un 13+13 enseñaría «Corregir» y no enseñaría los avisos «Faltan N capturas por subir». Es un dato de la base, no del código: no lo consulté (tarea de sólo lectura del repo).
5. **Los mensajes del servidor que se pintan tal cual** (`detail` de T9, T10, T11, T19, T23; `d.motivo_descarte` en A13 y A16; `colaAgotada()` cuando viene de `r.motivo`). Listé los motivos de la cola que encontré en `inventory-rack-queue.service.ts`; no recorrí todos los `message` que el servidor puede devolver en esos caminos.

## Lo que no leí

- El resto de `inventory-offline.service.ts` (sólo los tramos 300–345, 660–700 y 918–1010) y de los dos servicios del servidor (sólo los tramos citados). Se usaron únicamente para decidir «¿se ve en 13+13?»; la plantilla y la clase del componente sí se leyeron completas.
- `conteo-cuenta-de-conversion.ts`, `conteo-anotado-del-telefono.ts` y `conteo-preferencias.ts` (no pintan texto; su efecto se tomó de cómo los usa la clase).
- `@megadulces/ui-web` (`buscarEnCatalogoLocal`, `resaltarCoincidencias`), que usa el hijo.
- Las reglas CSS globales y de PrimeNG: lo que este documento dice de ocultar por CSS se limita a las reglas `display: none` del propio archivo (1693, 1718).
- No se abrió la pantalla en un navegador: nada de este inventario es una observación visual.
