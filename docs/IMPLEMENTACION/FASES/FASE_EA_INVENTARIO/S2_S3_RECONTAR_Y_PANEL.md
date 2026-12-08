> **Anexo de la [Fase EA](../FASE_EA_EVALUACION_POR_APARTADO.md) · EA.1.1 · S2 «Recontar» y S3 panel del 13+13.** Inventario de apartados leído de la fuente (nivel C) el 2026-12-06 por un agente lector, en sólo lectura. Los archivos leídos son idénticos a los del commit que sirve producción (`a241da631`). No es una evaluación: es el mapa que cada ficha cita por su id. **Sin validación visual.**

# Inventario de apartados — «Recontar» y panel del supervisor del 13+13

Levantado el 2026-12-06 leyendo el árbol de trabajo (sólo lectura). **No es una auditoría**: dice qué hay, cuándo aparece y qué muestra. Nada de lo que sigue se vio en pantalla: todo sale de leer plantilla, estilos y lógica.

## 0. Qué se leyó

| Archivo | Líneas | Leído |
|---|---:|---|
| `apps/view/src/app/modules/comercial/pages/comercial-inventory-recuento.component.ts` | 504 (plantilla 31–171, estilos 172–226, clase 228–504) | entero |
| `apps/view/src/app/modules/comercial/pages/recuento-13.logic.ts` | 134 | entero |
| `apps/view/src/app/modules/comercial/pages/comercial-inventory-trece.component.ts` | 498 (plantilla 44–245, estilos 246–304, clase 306–498) | entero |
| `apps/view/src/app/modules/comercial/pages/trece-panel.logic.ts` | 156 | entero |
| `apps/view/src/app/modules/comercial/components/trece-mas-trece.api.ts` (contrato) | 141 | entero |
| `apps/view/src/app/shared/context-help/context-help.dictionary.ts` | entrada `inventario-13-13`, líneas 3610–3646 | sólo esa entrada |
| Compartidos: `load-state`, `freshness-pill`, `context-help` | — | enteros (para saber qué pintan con lo que reciben) |
| Compartido: `metric-strip` | 487 | plantilla, tipos y `stateText/stateTitle/effTone/isText`; estilos sólo por búsqueda |
| Servidor (textos que la pantalla pinta tal cual): `libs/commercial/src/lib/commercial-inventory/trece-mas-trece/recuento13.service.ts` (146–158, 405–447, 470–494, 633–639), `modelo.ts` (836–878), `entradas-de-la-base.ts` (línea 5 y 197–209) | — | sólo esos tramos |

Notas de contexto que afectan a quien juzgue:

- **Ninguna de las dos pantallas usa componentes hijos propios del módulo.** Los `imports` son sólo compartidos del sistema: Recontar usa `app-load-state` y `app-freshness-pill`; el panel usa `p-toast`, `app-load-state`, `app-freshness-pill`, `app-metric-strip`, `app-context-help` y `p-button`.
- **No hay `p-dialog` ni `app-side-peek` en ninguna de las dos.**
- `git status --porcelain` marca los dos componentes, sus dos lógicas y el contrato como `??` (sin seguimiento: no están en ningún commit) y el diccionario de ayuda como ` M` (modificado sin commitear). Lo inventariado es lo que hay en disco hoy.
- Rutas (`apps/view/src/app/app.routes.ts`): Recontar = `almacen/inventory/recuento` (1975–1976), **sin guard propio** (la llave es la asignación en el folio, la decide el servidor). Panel = `almacen/inventory/sessions/:id/trece` (2308–2310), con `permissionGuard(Permission.COMMERCIAL_INVENTORY_SUPERVISAR)`.
- La palabra «capitán» no aparece en ninguna de las dos plantillas ni en sus lógicas. Los papeles que las plantillas distinguen son: en Recontar, ninguno (el contrato trae `papeles: ('recounter'|'supervisor')[]` por folio, pero la plantilla no lo usa); en el panel, sólo «supervisor de ESTE folio» (`soySupervisor()` = el `sub` de la sesión está en `estado.supervisores`).

Convención: cada bloque de abajo es una «fila» con los siete campos pedidos. `«…»` = texto literal en pantalla.

---

## 1. «Recontar» — `comercial-inventory-recuento.component.ts`

### R1 · Encabezado «Recontar»
- **Líneas:** 33–44.
- **Cuándo se ve:** siempre (está fuera de `app-load-state`).
- **Qué muestra:**
  - `<h1>` «Recontar» (fijo).
  - Folio elegido, sólo `@if (folio(); as f)` (hay folio elegido): `{{ f.folio }}` + « · {{ f.sucursal }}» si `f.sucursal` + « · PRUEBA» si `f.es_prueba`. `folio()` = el elemento de `folios()` cuyo `id` es `folioId()`.
  - Píldora `app-freshness-pill`, sólo `@if (leidoEn(); as l)`: se le pasa `measures="fetch"`, `[since]="l"`, `label="Leído"`. Pinta «Leído ahora» (<10 s) / «Leído hace Ns» / «Leído hace N min» / «Leído hace N h» / «Leído hace N d». `leidoEn` se fija en `ponerTarea()` (cada respuesta de «siguiente» o de «hacer»), no al leer los folios.
- **Controles:** botón «Salir» (icono `pi-arrow-left`, `aria-label="Salir de Recontar"`) → `salir()` → navega a `/mi-trabajo`. Nunca deshabilitado.
- **Ayuda sólo en `title`:** la plantilla no tiene ninguno. La píldora compartida pone `title`: «Esta pantalla pidió los datos el {fecha y hora}. No dice qué tan actual es el dato en sí.»

### R2 · Estados de la lectura de «mis folios» (`app-load-state`)
- **Líneas:** 46–48 (abre) y 169 (cierra). Envuelve a R3–R13.
- **Datos que se le pasan:** `[loading]="folios() === null"` · `[error]="errorFolios()"` · `[isEmpty]="!!folios() && !folios()!.length"` · `[skeletonRows]="3"` · `errorTitle="No se pudieron leer tus folios"` · `emptyTitle="No tienes folios 13+13 para recontar."` · `emptyHint="Si ya abrieron uno, pídele a quien arma el equipo que te agregue como recontador."` · `(retry)="cargarFolios()"`. No se pasa `emptyCta`.
- **Orden de precedencia dentro del componente compartido:** cargando → error → vacío → contenido.
- **Sub-apartados:**
  - **R2.1 Cargando** — cuando `folios() === null`. 3 filas de esqueleto (`aria-busy`, `aria-live="polite"`). Sin texto.
  - **R2.2 Error** — cuando `errorFolios()` trae texto. Título «No se pudieron leer tus folios»; detalle = `textoDeError(e)` (`recuento-13.logic.ts` 127–134): «Sin conexión. Lo que escribiste sigue aquí: vuelve a intentar.» (sin respuesta o `status 0`) / el `message` del servidor (si es arreglo, unido con espacio) / «El servidor falló. Lo que escribiste sigue aquí: vuelve a intentar.» (`status ≥ 500` sin mensaje) / «No se pudo.» (lo demás). Control: botón «Reintentar» (icono `pi-refresh`) → `cargarFolios()`.
  - **R2.3 Vacío** — cuando `folios()` es `[]` y no hay error. Incluye el caso **403** (línea 302: con 403 `errorFolios` queda en `null` y `folios` en `[]`). Icono `pi-inbox`, título «No tienes folios 13+13 para recontar.», texto «Si ya abrieron uno, pídele a quien arma el equipo que te agregue como recontador.» Sin controles.
- **Ayuda sólo en `title`:** ninguna.

### R3 · Selector de folio «¿En qué folio recuentas?»
- **Líneas:** 49–57.
- **Cuándo se ve:** `@if (!folioId())`, dentro del contenido de R2 (hay al menos un folio y no hay error). En la práctica sólo cuando la persona tiene **dos o más** folios y la URL no trae un `?folio=` suyo: con un solo folio, o con `?folio=` válido, `cargarFolios()` lo elige solo (294–297).
- **Qué muestra:** «¿En qué folio recuentas?» y un botón por folio: `{{ f.folio }}` + « · {{ f.sucursal }}» si hay sucursal. Aquí no se pinta `es_prueba`, `status` ni `papeles`.
- **Controles:** botón por folio → `elegir(f.id)` (fija el folio y llama `pedir()`). Sin estado deshabilitado.
- **Ayuda sólo en `title`:** ninguna.

### R4 · Aviso «Listo: …»
- **Líneas:** 59–61.
- **Cuándo se ve:** `@if (hecho(); as h)` (con folio elegido). `hecho` se fija al terminar bien `listo()` (371) y sólo lo borra `retirar()` (475): ni `pedir()` ni `soltar()` lo limpian.
- **Qué muestra:** `role="status"`, icono `pi-check`, «Listo: {{ h }}.» donde `h = rotuloDeTarea(tipo de la tarea recién hecha)`: «Recuento del producto» (`dirigido`) / «Tercer conteo» (`tercer_conteo`) / «Búsqueda» (`busqueda`) / «Barrido del anaquel» (`barrido`) / «Recuento en un nivel» (`muestra`, `recuento_completo`, `escalamiento`, `anaquel`).
- **Controles:** ninguno. **`title`:** ninguno.

### R5 · Aviso de tarea retirada
- **Líneas:** 62–64.
- **Cuándo se ve:** `@if (retirada(); as a)`. Lo fija `retirar()` cuando «Listo» o «Soltar» reciben del servidor un código de tarea ajena; lo borran el siguiente `pedir()` y el siguiente `listo()` exitoso.
- **Qué muestra:** `role="status"`, estilo de atención. Textos (`tareaRetirada`, lógica 119–124): «Esa tarea ya no hacía falta. Va la siguiente.» (`TAREA_CANCELADA`) / «Esa tarea ya no la tienes tú. Va la siguiente.» (`TAREA_NO_ES_TUYA` o `TAREA_NO_TOMADA`).
- **Controles:** ninguno (la pantalla pide sola la siguiente). **`title`:** ninguno.

### R6 · Aviso «el sistema no alcanzó a repartir»
- **Líneas:** 65–67.
- **Cuándo se ve:** `@if (motorNoMedido())` = la respuesta de «hacer» trajo `motor === 'NO_MEDIDO'`. Se recalcula en cada `listo()` exitoso; `retirar()` lo apaga.
- **Qué muestra:** `role="status"`: «Tu recuento quedó guardado, pero el sistema no alcanzó a repartir lo que sigue. Avísale a tu supervisor.»
- **Controles:** ninguno. **`title`:** ninguno.

### R7 · Tarjeta de la tarea
- **Líneas:** 69–81 (la `section` es 70–81).
- **Cuándo se ve:** `@if (tarea(); as t)` (`tarea() = sig()?.tarea`). La `section` lleva `aria-label` = el rótulo de la tarea.
- **Qué muestra:**
  - **Tipo** (71) → `rotulo(t.tipo)` = `rotuloDeTarea` (lógica 12–25), en mayúsculas por CSS: «Recuento del producto» (`dirigido`) · «Tercer conteo» (`tercer_conteo`) · «Búsqueda» (`busqueda`) · «Barrido del anaquel» (`barrido`) · «Recuento en un nivel» (cualquier otro: `muestra`, `escalamiento`, `anaquel`, `recuento_completo`).
  - **Producto** (72–77): si `t.producto` → `<h2>` `{{ p.nombre || 'Producto sin nombre' }}` y, si `p.sku`, el SKU debajo. Si no hay producto y `t.tipo !== 'barrido'` → `<h2>` «Nivel declarado vacío». Si es barrido sin producto: no hay `<h2>`.
  - **Dónde** (78), sólo `@if (lugar(t); as l)`, con icono `pi-map-marker` → `donde(t)` (lógica 59–71):
    - `busqueda` → nada (no se pinta).
    - `dirigido` / `tercer_conteo` → «Se anotó en: A · B» (códigos de `donde_se_anoto`) y/o «Un barrido lo vio en: C · D» (códigos de `donde_lo_vio_el_barrido` que no estén ya en la primera lista), unidas con «. »; si no hay ningún código: «No se sabe dónde se anotó: búscalo en toda la sucursal.»
    - `barrido` → «Anaquel {código}» o nada si no vino código.
    - resto → «Anaquel {código} · nivel {código}» (cada parte sólo si vino) o nada.
  - **Instrucción** (79) → `instruccion(t)` (lógica 30–36): «Anota todo producto que veas en el anaquel, nivel por nivel, con cuántas hay.» (`barrido`) · «Nadie lo encontró al contar. Búscalo en toda la sucursal y cuenta lo que encuentres.» (`busqueda`) · «Cuenta TODO lo que haya de este producto, esté donde esté.» (`dirigido`, `tercer_conteo`) · «Este nivel se declaró vacío. Revisa si de verdad no hay nada.» (sin producto) · «Cuenta este producto sólo en este nivel.» (resto).
  - **Aviso de unidad** (80), `@if (aviso(t); as a)`, `role="note"` → `avisoDeUnidad` (lógica 53–56): «No se pudo leer la unidad de este producto: pregúntale a tu supervisor antes de contar.» Sale cuando hay producto, `t.pide !== 'vistos'` y `producto.unidad` viene vacía.
- **Controles:** ninguno. **`title`:** ninguno.

### R8 · Campo de cantidad
- **Líneas:** 83–89.
- **Cuándo se ve:** con tarea y `@if (t.pide !== 'vistos')` (la tarea pide `cantidad` o `encontrado`).
- **Qué muestra:** rótulo del campo = `preguntaDe(t)` (`pregunta`, lógica 45–50): «¿Cuántas piezas hay en el nivel? (0 si está vacío)» (sin producto) · «¿Cuántas {unidad} hay?» · «¿Cuántas {unidad} encontraste?» (`pide === 'encontrado'`) · «¿Cuántas hay?» / «¿Cuántas encontraste?» (unidad vacía). `{unidad}` = `producto.unidad` tal cual la manda el servidor.
- **Controles:** campo de texto (`inputmode="numeric"`, `pattern="[0-9]*"`, `enterkeyhint="done"`), ligado a `cantidad()`; al teclear borra `error`; **Enter** → `listo()`; `aria-invalid` = `!!errorCantidad()`; `aria-describedby="rc-error"`. Recibe el foco solo al llegar la tarea (491). Sin estado deshabilitado.
- **`title`:** ninguno.

### R9 · Bloque de barrido
- **Líneas:** 90–140.
- **Cuándo se ve:** con tarea y `t.pide === 'vistos'` (rama `@else` de R8).
- **Sub-apartados:**
  - **R9.1 Niveles del anaquel** (92–97) — siempre dentro del barrido. `role="group"`, `aria-label="Nivel del anaquel"` (no visible). Un botón por `t.niveles`: `{{ n.codigo || 'Nivel' }}`; `aria-pressed` y clase de selección cuando `n.id === nivelId()`. Control: clic → `nivelId.set(n.id)`. El primer nivel llega elegido (490).
  - **R9.2 Buscador de producto** (98–113) — `@if (!elegido())`. Rótulo «Código o nombre del producto»; campo de texto (`inputmode="search"`), ligado a `busqueda()`, **Enter** → `buscar()`; botón «Buscar» (icono `pi-search`, `[loading]="buscando()"`) → `buscar()` (busca en el folio, hasta 8 resultados, con el anaquel de la tarea). Lista de candidatos, sólo `@if (candidatos().length)`, `aria-label="Productos encontrados"`: un botón por producto con `{{ c.nombre }}` + « · {{ c.sku }}» si hay SKU → `elegir1(c)`. Un código que da UN solo producto (`por === 'codigo'`) se elige solo (421); cero resultados pone el error «No está en la lista del folio. Anótalo en papel y avísale a tu supervisor.» (sale en R10).
  - **R9.3 Producto elegido y su cantidad** (114–125) — `@else` (hay `elegido()`). **{{ elegido().nombre }}** + « · {{ sku }}» si hay; botón «Cambiar» → `elegido.set(null)`; rótulo «¿Cuántas hay en {{ nivelCodigo() }}?» (`nivelCodigo` = código del nivel elegido, o «este nivel» si no tiene); campo numérico ligado a `cantidadVisto()`, **Enter** → `anotar()`; botón «Anotar» → `anotar()`. `anotar()` exige entero de 1 en adelante; si no, error «Escribe cuántas hay (de 1 en adelante).» (o el de formato) en R10.
  - **R9.4 Lista de lo anotado** (126–139) — `@if (vistos().length)`. Sin título visible (`aria-label="Lo que anotaste"`). Por renglón: `{{ v.nivel }}` · `{{ v.nombre }}` · `{{ v.cantidad }}` y un botón **sólo icono** (`pi-times`, `aria-label="Quitar {nombre}"`, estilo `danger`) → `quitar(v)`. El mismo producto en el mismo nivel se suma en un renglón (`agregarVisto`, lógica 96–102).
- **`title`:** ninguno.

### R10 · Error de la tarea
- **Líneas:** 142.
- **Cuándo se ve:** con tarea y `@if (error() || errorCantidad(); as e)` (si hay los dos, gana `error()`). `role="alert"`, `id="rc-error"`.
- **Qué muestra (todos los textos posibles):**
  - Al teclear en R8 (`errorCantidad` = `leerCantidad`, lógica 77–84): «Escribe un número entero, de 0 en adelante.» · «Ese número es demasiado grande.»
  - Al tocar el botón principal sin cantidad: «Escribe cuántas hay (0 si no hay ninguna).» (356).
  - Barrido sin nada anotado, primer toque: «No anotaste nada. Toca otra vez para confirmar que no viste ningún producto.» (349).
  - `anotar()` sin cantidad válida: «Escribe cuántas hay (de 1 en adelante).» (448) o los dos de formato de arriba.
  - Búsqueda sin resultados: «No está en la lista del folio. Anótalo en papel y avísale a tu supervisor.» (423).
  - Fallo de «Listo», «Soltar» o «Buscar» → `textoDeError(e)`: «Sin conexión. Lo que escribiste sigue aquí: vuelve a intentar.» / el mensaje del servidor / «El servidor falló. Lo que escribiste sigue aquí: vuelve a intentar.» / «No se pudo.» Mensajes del servidor para este flujo (`recuento13.service.ts` 146–158): «Esa tarea ya la tomó alguien más.» · «No eres recontador de este inventario.» · «El tercer conteo lo hace un supervisor del folio.» · «Tú contaste eso: lo recuenta otra persona (regla 5).» · «Viste el teórico de ese producto: ya no puedes recontarlo (regla 6).» · «Esa tarea pide otra captura.» · «La cantidad tiene que ser un número entero, de 0 en adelante (en el barrido, de 1 en adelante).» · «Ese nivel no es de este anaquel.» (los de tarea cancelada / no tuya no llegan aquí: los atrapa R5).
- **Controles:** ninguno. **`title`:** ninguno.

### R11 · Barra de acciones de la tarea
- **Líneas:** 144–151. El CSS la declara `position: sticky; bottom: 0` (223–224).
- **Cuándo se ve:** siempre que hay tarea.
- **Controles:**
  - Botón principal, texto `textoDelBoton(t)` (334–338): «Listo» (`pide !== 'vistos'`) · «Terminé el barrido» (barrido) · «Confirmo: no vi nada» (barrido, sin nada anotado y ya hubo el primer toque) → `listo()`. `[disabled]` y `[loading]` con `enviando()`.
  - Botón «Soltar» (estilo texto, pequeño) → `soltar(t)`; `[disabled]="enviando()"`. Llama al servidor directo: no hay paso de confirmación en la plantilla.
- **`title`:** ninguno.

### R12 · Sin tarea
- **Líneas:** 152–161.
- **Cuándo se ve:** con folio elegido y **sin** tarea (`@else` de `@if (tarea())`). `role="status"`.
- **Sub-apartados:**
  - **R12.1 Buscando** (154–155) — `@if (pidiendo())`: icono giratorio + «Buscando un recuento…».
  - **R12.2 Mensaje** (157–158) — sin `pidiendo()`: `@if (soltada())` → «Soltaste la tarea: volvió a la fila. Si pides otra en seguida, puede tocarte la misma.»; `@else if (sig()?.motivo; as m)` → el motivo del servidor (`motivoSinTareas`, `recuento13.service.ts` 633–639): «No hay recuentos pendientes por ahora.» o «Quedan N recuento(s) y ninguno puede ser tuyo (n: motivo; n: motivo…).», donde cada motivo es un mensaje de la tabla 146–158 en minúscula inicial y sin punto final (p. ej. «tú contaste eso: lo recuenta otra persona (regla 5)», «viste el teórico de ese producto: ya no puedes recontarlo (regla 6)», «el tercer conteo lo hace un supervisor del folio», «el motor ya no la pide»).
  - **R12.3 Error** (159) — sin `pidiendo()` y `@if (error(); as e)`, `role="alert"` → `textoDeError(e)` del fallo de `pedir()`.
- **Controles:** ninguno (están en R13). **`title`:** ninguno.

### R13 · Barra de acción sin tarea
- **Líneas:** 162–166.
- **Cuándo se ve:** junto con R12.
- **Controles:** un botón, texto `{{ sig() ? 'Buscar otra vez' : 'Pedir un recuento' }}` → `pedir()`; `[disabled]` y `[loading]` con `pidiendo()`. «Buscar otra vez» cuando el servidor ya contestó que no hay tarea; «Pedir un recuento» cuando `sig()` es `null` (después de soltar, de una tarea retirada o de un `pedir()` fallido sin respuesta previa).
- **`title`:** ninguno.

### Recontar — toasts
Ninguno: el componente no usa `MessageService` ni `p-toast`.

---

## 2. Panel del supervisor — `comercial-inventory-trece.component.ts`

Comportamiento que afecta a todos los apartados: `cargar()` lee `estado` y el tablero de anaqueles por separado; se relee solo cada 60 s mientras la pestaña está visible (381–385).

### P1 · Toasts (`<p-toast>`)
- **Líneas:** 45 (contenedor); los textos están en la clase.
- **Cuándo se ven / qué dicen (4 mensajes de texto fijo):**
  - **P1.1** éxito al soltar (439): «Tarea soltada» / «La tarea de {quien} vuelve a estar libre.»
  - **P1.2** fallo al soltar (444): «No se soltó» / `textoDeError(e)`.
  - **P1.3** fallo al buscar producto (466): «No se pudo buscar» / `textoDeError(e)`.
  - **P1.4** fallo al pedir el teórico (487): «No se mostró el teórico» / `textoDeError(e)`.
  - `textoDeError` es el de `recuento-13.logic.ts` (mismos cuatro textos que en R2.2; dos de ellos dicen «Lo que escribiste sigue aquí»).
- **Controles:** los propios del toast de PrimeNG (no declarados en la plantilla). **`title`:** ninguno.

### P2 · Encabezado
- **Líneas:** 47–66. Siempre visible (fuera de `app-load-state`).
- **Qué muestra:**
  - `<h1>` «Inventario 13+13» + « · {{ e.folio.folio }}» sólo `@if (estado(); as e)`.
  - Renglón de datos, sólo con `estado()`: `{{ e.folio.sucursal || 'Sucursal sin nombre' }}` · `textoDeStatus(e.folio.status)` → «contando» (`counting`) / «en revisión» (`review`) / «cerrado» (`closed`) / «cancelado» (`cancelled`) / «conciliado» (`reconciled`) / el valor crudo si es otro; + « · **PRUEBA**» si `e.folio.es_prueba`.
  - Píldora `app-freshness-pill`, sólo `@if (cargadoEn())`: `measures="fetch"`, `[since]="cargadoEn()"`, `label="Leído"` → «Leído ahora / hace Ns / hace N min…». `cargadoEn` se mueve sólo cuando `estado` se lee bien.
- **Controles:**
  - Liga «Folios» (icono `pi-arrow-left`) → `/almacen/inventory/sessions`.
  - `p-button` «Actualizar» (icono `pi-refresh`, contorno, pequeño), `[loading]="cargando()"` → `cargar()`.
  - `app-context-help topic="inventario-13-13"` (sin `label`): botón **sólo icono** `pi-question-circle`, `aria-label="Ayuda: Inventario 13+13 — cómo leer el panel"`; abre el cajón P2.1. No se pinta hasta que el diccionario carga.
  - Liga «Detalle del folio» → `/almacen/inventory/sessions/{countId}`; sólo `@if (estado() && !soySupervisor())` (a quien **no** es supervisor de este folio).
- **Ayuda sólo en `title`/`pTooltip`:** en el botón de ayuda, `pTooltip="¿Qué significan estos campos?"` (del componente compartido); en la píldora, `title` «Esta pantalla pidió los datos el {fecha y hora}. No dice qué tan actual es el dato en sí.»
- **Sub-apartado P2.1 · Cajón de ayuda** (`p-drawer` del componente compartido, a la derecha, 26rem; contenido en `context-help.dictionary.ts` 3610–3646): título «Inventario 13+13 — cómo leer el panel»; introducción «El 13+13 se cuenta una sola vez, a ciegas. Lo dudoso lo recuenta otra persona, también a ciegas, y de cada contador se recuentan 13 renglones al azar. El panel dice qué detiene el acta y qué espera. No muestra el teórico ni las diferencias mientras se cuenta.»; tres grupos con 16 términos: «Lo que espera» (10: Sin tomar · tomada · hecha; Recuento dirigido; Tercer conteo; Búsqueda; Muestra; Recuento de escalados; Recuento completo; Recuento de anaquel; Barrido; Tomada hace más de 15 minutos), «El acta» (4: Las cinco condiciones; NO MEDIDA; Exactitud, límite inferior; Conteo en pausa) y «El teórico» (2: Ver el teórico de un producto; El motor no está al día). La entrada no trae bloque «Cómo se resuelve».

### P3 · Estados de la lectura (`app-load-state`)
- **Líneas:** 68–69 (abre) y 243 (cierra). Envuelve a P4–P13.
- **Datos que se le pasan:** `[loading]="cargando() && !estado()"` · `[error]="error()"` · `[skeletonRows]="6"` · `errorTitle="No se pudo leer el 13+13"` · `(retry)="cargar()"`. No se pasa `isEmpty` ni textos de vacío.
- **Sub-apartados:**
  - **P3.1 Cargando** — sólo en la primera lectura (todavía no hay `estado()`): 6 filas de esqueleto.
  - **P3.2 Error** — cuando `error()` trae texto; como el componente compartido da precedencia al error sobre el contenido, también reemplaza al contenido si falla una relectura (el encabezado conserva el folio ya leído). Título «No se pudo leer el 13+13»; detalle (se arma en la línea 404 de la clase): «No tienes permiso para supervisar este folio.» (403) / «Ese folio no existe.» (404) / «Este folio no es un inventario 13+13.» (`code === 'NO_ES_13_13'`) / `textoDeError(e)`. Control: «Reintentar» → `cargar()`.
- El contenido además exige `@if (estado(); as e)` (70).

### P4 · Aviso «Conteo en pausa»
- **Líneas:** 71–76.
- **Cuándo se ve:** `@if (e.pausa)`. `role="alert"`, icono `pi-pause-circle`.
- **Qué muestra:** «Conteo en pausa hasta las {{ e.pausa.hasta | date: 'HH:mm' : 'America/Mexico_City' }}» + «: {{ e.pausa.motivo }}» si hay motivo + «.»
- **Controles:** ninguno. **`title`:** ninguno.

### P5 · Veredicto del acta
- **Líneas:** 79–91. `aria-labelledby="t13-v-tit"`; clases `is-cumple` / `is-falta` / `is-nomedida` según `veredicto().tono`.
- **Cuándo se ve:** siempre que hay `estado()`.
- **Qué muestra:**
  - Icono según tono (`pi-check-circle` cumple · `pi-times-circle` falta · `pi-question-circle` no medida) + `veredicto().titulo` (`veredictoDelActa`, `trece-panel.logic.ts` 28–44):
    - «NO MEDIDA: el servidor no publicó las condiciones del acta.» (sin acta o sin condiciones)
    - «El acta cumple sus 5 condiciones.» (`acta.cumple` y ninguna condición sin medir o sin cumplir)
    - «NO MEDIDA: el acta no cumple y ninguna condición dice por qué.»
    - «Falta: {nombre}» (la primera condición, por número, que está medida y no cumple)
    - «NO MEDIDA: {nombre}» (la primera que no está medida)
  - `{nombre}` lo publica el servidor (`modelo.ts` 849–876): «Todos los anaqueles cerrados» · «Recuentos, búsquedas y terceros conteos resueltos» · «Exactitud del inventario, límite inferior ≥ N %» · «Nadie escalado con recuento pendiente» · «Barrido hecho».
  - Detalle, `@if (veredicto().detalle)` → el `detalle` de esa condición, texto del servidor: (1) «abiertos: a, b, c» / «todos cerrados»; (2) «no se puede medir con anaqueles abiertos» / «N tareas pendientes, M productos en espera»; (3) «límite inferior X.X %» / «sin muestra revisada: no medida»; (4) «sin veredicto de muestra: a, b» / «N recuentos de escalados pendientes»; (5) «X de Y barridos hechos».
    - Dato leído en código, **no visto en pantalla**: `estado()` entrega `r.folio.acta()` sin traducir (`recuento13.service.ts` 432) y `entradas-de-la-base.ts` línea 5 dice «El modelo trabaja con los ids de la base, sin traducir: anaquel = `aisle_id`…»; las listas «abiertos: …» (1) y «sin veredicto de muestra: …» (4) se arman con `join(', ')` de esas llaves (`modelo.ts` 836, 841–845, 849, 869), y la llave de persona es la que `estado()` usa como `user_id` (433). Es decir, esos dos detalles llevarían identificadores de base y no códigos de anaquel ni nombres. Queda por confirmar con un folio real.
  - Sólo `@if (veredicto().tono === 'cumple')`: «La firma del acta 13+13 todavía no está en la Suite.»
- **Controles:** `p-button` «Hacer un tercer conteo» (icono `pi-mobile`), sólo `@if (puedeTercerConteo())` = `soySupervisor()` **y** hay tareas `tercer_conteo` con `pendiente > 0` **y** no hay pausa → `irARecontar()` → navega a `/almacen/inventory/recuento?folio={countId}` (la pantalla R). Sólo para el supervisor de este folio.
- **`title`:** ninguno.

### P6 · Aviso del motor
- **Líneas:** 92.
- **Cuándo se ve:** `@if (!motor().al_dia)`. `role="status"`, icono `pi-exclamation-triangle`.
- **Qué muestra** (`textoDelMotor`, lógica 152–156): «NO MEDIDO: el servidor no dijo si el motor está al día.» (el estado no trae `motor`) / «NO MEDIDO: el motor no está al día (faltan N tareas, sobran M). Lo que se ve abajo puede no estar completo.» El tercer texto de la función («El motor está al día con todo lo capturado.») no se pinta nunca: la condición lo excluye.
- **Controles:** ninguno. **`title`:** ninguno.

### P7 · Tira de cifras (`app-metric-strip`)
- **Líneas:** 95. Siempre que hay `estado()`.
- **Datos que se le pasan:** `[items]="cifras()"`, `[instant]="true"`, `ariaLabel="Lo que espera en el 13+13"`, `density="compact"`. Cuatro elementos (`cifras`, 358–371):
  1. «Tareas que esperan» → `espera()` = suma de `pendiente + tomada` de todos los tipos.
  2. «Terceros conteos sin tomar» → `pendiente` del tipo `tercer_conteo` (0 si no existe); tono `warn` si es mayor que 0.
  3. «Tomadas hace más de 15 min» → `viejas().length`; tono `warn` si es mayor que 0.
  4. «Anaqueles cerrados» → texto «{terminados} de {libres + tomados + terminados}» del resumen del tablero. Si el tablero falló **o todavía no llegó**: valor «—» y el chip «no medido».
- **Controles:** ninguno (ningún elemento trae `drill`, así que no son pulsables).
- **Ayuda sólo en `title`:** el chip «no medido» lleva `title` «No se pudo leer el tablero de anaqueles.» (`stateNote`).

### P8 · «Lo que espera · N»
- **Líneas:** 98–129. Siempre que hay `estado()`.
- **Qué muestra:** `<h2>` «Lo que espera · {{ espera() }}».
- **Sub-apartados:**
  - **P8.1 Lista por tipo de tarea** (102–110) — `@if (lineas().length)`. Por renglón: **{{ l.nombre }}** y «{{ l.pendiente }} sin tomar · {{ l.tomada }} tomadas · {{ l.hecha }} hechas». `nombre` (`NOMBRE_DE_TIPO`, lógica 55–64): «Terceros conteos» · «Recuentos dirigidos» · «Búsquedas» · «Muestras» · «Recuentos de escalados» · «Recuentos completos» · «Recuentos de anaquel» · «Barridos»; un tipo desconocido sale con su clave cruda. Sólo salen los tipos con alguna tarea (pendiente + tomada + hecha > 0); primero los que todavía esperan, en ese orden; los que ya no esperan llevan la clase `is-quieta`. Las canceladas no se muestran.
  - **P8.2 Sin tareas** (111–113) — `@else`: «Todavía no hay tareas de recuento: salen cuando se cierran los anaqueles.»
  - **P8.3 «Tomadas hace más de 15 minutos»** (115–128) — `@if (viejas().length)`. `<h3>` con el límite (`MINUTOS_DE_TOMADA_VIEJA = 15`). Por renglón: **{{ t.quien }}** · `{{ t.nombreTipo }}` · «hace N min» o «sin hora» (`t.minutos === null`). `quien` = nombre o «Sin nombre». Orden: la más vieja primero; las «sin hora» al final. Los minutos se calculan contra la hora de la última lectura buena, no contra un reloj propio.
- **Controles:** en P8.3, `p-button` «Soltar» por renglón (contorno, secundario, pequeño; `ariaLabel="Soltar la tarea de {quien}"`), sólo `@if (soySupervisor())`; `[loading]` cuando es la que se está soltando, `[disabled]` mientras se suelta cualquiera → `soltar(t.tarea_id, t.quien)` (llama al servidor directo, luego toast y relectura).
- **`title`:** ninguno.

### P9 · «El acta» (las condiciones)
- **Líneas:** 132–142. Siempre que hay `estado()`.
- **Qué muestra:** `<h2>` «El acta» y una lista ordenada con un renglón por `e.acta.condiciones` (en el orden en que las manda el servidor): estado en palabras `textoDeCondicion(c)` → «Cumple» / «Falta» / «NO MEDIDA» (mayúsculas por CSS) + **{{ c.nombre }}** + « · {{ c.detalle }}». Nombres y detalles: los mismos cinco de P5 (texto del servidor), con la misma observación sobre los identificadores en (1) y (4).
- **Controles:** ninguno. **`title`:** ninguno.

### P10 · «Personas»
- **Líneas:** 144–171. Siempre que hay `estado()`.
- **Sub-apartados:**
  - **P10.1 «Contadores · N»** (147–157) — N = `e.contadores.length`. Por persona: **nombre** (o «Sin nombre») · «terminó HH:mm» (hora de México, si `c.termino`) o «contando»; y, si tiene veredicto de muestra, «muestra ronda {1|2}: {texto}» con el de la ronda más alta. `{texto}` = `nombreDeVeredicto` (lógica 134–144): «En revisión» (`en_curso`) · «Aprobado» · «Escalado» · «Recuento completo» · el valor crudo si es otro; + « (N con error)» si `errores > 0`. Vacío: «Sin contadores asignados.»
  - **P10.2 «Recontadores de fuera · N»** (159–163) — nombre o «Sin nombre». Vacío: «Sin recontadores: los recuentos los toma sólo el supervisor.»
  - **P10.3 «Supervisores · N»** (164–168) — nombre o «Sin nombre». Vacío: «Sin supervisor: nadie puede hacer el tercer conteo.»
- **Controles:** ninguno. **`title`:** ninguno.

### P11 · «Anaqueles»
- **Líneas:** 173–190. El `<h2>` «Anaqueles» sale siempre que hay `estado()`.
- **Sub-apartados:**
  - **P11.1 Tablero no leído** (175–176) — `@if (tableroFalla())`, `role="status"`: «NO MEDIDO: no se pudo leer el tablero de anaqueles.»
  - **P11.2 Resumen y anaqueles tomados** (177–189) — `@else if (tablero(); as b)`: «{{ b.resumen.libres }} sin tomar · {{ b.resumen.tomados }} contándose · {{ b.resumen.terminados }} cerrados»; y, `@if (anaquelesTomados().length)`, una lista de los anaqueles con persona: **{{ a.code }}** · `{{ a.holder?.name || 'sin nombre' }}` y «sin capturas» o «última captura hace N min» (`minutos_sin_capturar`), ordenada del más callado al menos.
  - Si el tablero todavía no llegó y no falló, bajo el título no hay nada.
- **Controles:** ninguno. **`title`:** ninguno.

### P12 · Desplegable «Lo que el motor no pudo reconstruir · N»
- **Líneas:** 192–203. Es un `<details>` sin atributo `open` (llega cerrado).
- **Cuándo se ve:** `@if (e.inconsistencias.length || e.no_modelado.length || e.capturas_vs_count_1.no_cuadran.length)`.
- **Qué muestra:** el `summary` con N = suma de las tres longitudes. Dentro: por inconsistencia **{{ i.codigo }}** · `{{ i.motivo }}`; cada texto de `no_modelado` tal cual (el servidor arma, p. ej., «vuelta N de {aisle_id}: el 13+13 es de una sola vuelta», «anaquel {aisle_id} sin niveles activos en el croquis» — `entradas-de-la-base.ts` 197, 206; no leí todas las fuentes de estos textos); y, si hay renglones que no cuadran, «{n} de {renglones} renglones no cuadran entre las capturas y el primer conteo.»
- **Controles:** el `summary` (abre y cierra). **`title`:** ninguno.

### P13 · Desplegable «Ver el teórico de un producto»
- **Líneas:** 205–241. `<details>` sin `open` (llega cerrado). Siempre que hay `estado()`; la plantilla **no** lo condiciona a ningún papel.
- **Qué muestra, siempre dentro:** aviso `role="note"` con icono `pi-eye`: «Queda registrado que lo viste, y ya no podrás recontar ese producto: su tercer conteo lo hará otro supervisor.»
- **Sub-apartados:**
  - **P13.1 Buscador** (209–214) — `@if (!teorico())`. Formulario: rótulo «Producto», campo con `placeholder` «Nombre, clave o código», `p-button` «Buscar» (tipo `submit`, contorno, pequeño, `[loading]="buscando()"`) → `buscar()` (hasta 8 productos del folio).
  - **P13.2 Candidatos** (215–224) — `@if (candidatos().length)`. Por producto: **{{ p.nombre }}** · `{{ p.sku || 'sin clave' }}` y `p-button` «Ver su teórico» (secundario, pequeño; `[loading]` en el que se pidió, `[disabled]` mientras se pide cualquiera) → `verTeorico(p)`. La plantilla no pone paso intermedio entre el botón y la llamada que deja la huella.
  - **P13.3 Sin resultados** (225–227) — `@else if (busquedaVacia())`: «Ese producto no está en el folio.»
  - **P13.4 El teórico** (228–240) — `@else` + `@if (teorico(); as t)`. **{{ teoricoNombre() }}**; por renglón `{{ r.sku || 'sin clave' }}` y **{{ r.esperado }}** `{{ r.unidad || 'sin unidad' }}`; vacío: «Sin renglones de este producto en el folio.»; `{{ t.aviso }}` (servidor, `recuento13.service.ts` 492: «Ya viste el teórico de este producto: en este inventario ya no puedes recontarlo ni hacer su tercer conteo (regla 6).»); si `t.soltadas`: «Se soltaron N tareas tuyas de este producto.»; `p-button` «Otro producto» (texto, pequeño) → `otroTeorico()`.
- **Controles:** `summary`; campo «Producto» (Enter envía el formulario); «Buscar»; «Ver su teórico»; «Otro producto».
- **`title`:** ninguno (el `placeholder` «Nombre, clave o código» es la única pista del campo además de su rótulo).

---

## 3. Conteos

### 3.1 Control del propio trabajo (búsqueda independiente contra lo listado)

Conté con `sed -n 'A,Bp' archivo | grep -o -- PATRÓN | wc -l` sobre el tramo de la plantilla de cada archivo (Recontar 31–171, panel 44–245), y lo comparé con lo que quedó inventariado.

| Patrón | Recontar: búsqueda | Recontar: listado | Panel: búsqueda | Panel: listado |
|---|---:|---:|---:|---:|
| `<button` | 11 | 11 (Salir, folio, nivel, Buscar, candidato, Cambiar, Anotar, Quitar, principal, Soltar, Pedir) | 0 | 0 |
| `<p-button` | 0 | 0 | 6 | 6 (Actualizar, Hacer un tercer conteo, Soltar, Buscar, Ver su teórico, Otro producto) |
| `pButton` | 9 | 9 (los 11 menos «nivel» y «candidato», que son `<button>` sin directiva) | 0 | 0 |
| `<p-dialog` | 0 | 0 | 0 | 0 |
| `<app-side-peek` | 0 | 0 | 0 | 0 |
| `@if` | 24 | 24 (líneas 36, 37 ×2, 39, 49, 54, 59, 62, 65, 69, 72, 74, 78, 80, 83, 98, 107, 110, 116, 126, 142, 154, 157, 159) | 24 | 24 (líneas 50, 51, 54, 59, 62, 70, 71, 74, 86, 87, 88, 92, 102, 115, 121, 153, 175, 179, 192, 198, 209, 215, 229, 237) |

Cuadra en los seis. Conteos de apoyo, también por búsqueda: Recontar `@else if` 2 (75, 158), `@else` puro 5 (58, 90, 114, 152, 156), `@for` 4, `<input` 3, `(click)` 11, `(keydown.enter)` 3, `title=` 0, `pTooltip` 0, `aria-live` 0. Panel `@else if` 2 (177, 225), `@else` puro 2 (111, 228), `@for` 11, `@empty` 4, `<input` 1, `<a ` 2, `<details` 2, `<form` 1, `(onClick)` 5 + 1 `submit`, `title=` 0, `pTooltip` 0, `aria-live` 0, `<p-toast` 1.

Fuera de las plantillas hay dos botones más por pantalla que pintan los compartidos y que sí listé: «Reintentar» (`app-load-state`, ambas) y el `?` de ayuda (`app-context-help`, sólo el panel).

### 3.2 Recontar

**Apartados:** 13 (R1–R13) + 10 sub-apartados (R2.1–R2.3, R9.1–R9.4, R12.1–R12.3) = **23**. Conté como apartado cada región de primer nivel de la plantilla con un solo propósito, y como sub-apartado las ramas o regiones internas distintas de R2, R9 y R12.

**Controles accionables distintos: 15** (12 botones + 3 campos; un control repetido por renglón cuenta una vez; Enter en un campo no cuenta aparte):
1. «Salir» · 2. «Reintentar» (compartido) · 3. botón de folio · 4. campo de cantidad · 5. botón de nivel · 6. campo «Código o nombre del producto» · 7. «Buscar» · 8. botón de candidato · 9. «Cambiar» · 10. campo «¿Cuántas hay en …?» · 11. «Anotar» · 12. «Quitar {nombre}» (sólo icono) · 13. botón principal («Listo» / «Terminé el barrido» / «Confirmo: no vi nada») · 14. «Soltar» · 15. «Pedir un recuento» / «Buscar otra vez».

**Visibles a la vez en el estado más común** (una tarea que pide cantidad en pantalla): **4** — «Salir», el campo de cantidad, «Listo» y «Soltar». Apartados a la vista en ese estado: R1, R7, R8, R11, más R4 a partir de la segunda tarea y R10 si hay error. (En un barrido: «Salir», un botón por nivel, campo de búsqueda + «Buscar» —o «Cambiar» + campo + «Anotar»—, un «Quitar» por renglón anotado, «Terminé el barrido» y «Soltar».)

**Cifras visibles a la vez en ese estado: 0 del inventario** (la pantalla es ciega: el contrato `TareaCiega13` no trae teórico ni conteos). Los únicos números en pantalla: la edad de la lectura en la píldora («Leído hace N…», del reloj del navegador; a menos de 10 s dice «ahora»), los identificadores (folio, SKU, códigos de anaquel y nivel, que vienen de la tarea) y lo que la persona teclea. En el barrido se suma la cantidad de cada renglón anotado (lo que ella misma tecleó).

**Diálogos / paneles: 0.** Sin `p-dialog`, `app-side-peek`, cajón ni toast.

**Tamaños de letra declarados en `styles:`** — 6 tokens distintos, 19 declaraciones, ningún valor crudo (búsqueda de `font-size:` en 172–226):

| Token (valor en `libs/design-tokens/tokens.css`) | Veces | Dónde |
|---|---:|---|
| `--fs-sm` (13 px) | 7 | folio (R1), «Listo: …» (R4), SKU, instrucción (R7), avisos (R5, R6, aviso de unidad), error (R10, R12.3), renglones anotados (R9.4) |
| `--fs-body` (14 px) | 5 | pregunta del selector (R3), «dónde» (R7), rótulos de campo (R8, R9), botón de nivel (R9.1), candidato (R9.2) |
| `--fs-h2` (20 px) | 2 | nombre del producto (R7) y campos numéricos `.rc-num` (R8, R9.3) |
| `--fs-h3` (16 px) | 2 | `<h1>` «Recontar» (R1); y el nombre del producto cuando el contenedor mide 22rem o menos (`@container`, 181–184) |
| `--fs-lg` (18 px) | 2 | campo de búsqueda `.rc-texto` (R9.2; la regla también nombra `.rc-num`, que la siguiente línea sobreescribe) y botón principal `.rc-listo` (R11, R13) |
| `--fs-xs` (12 px) | 1 | tipo de tarea (R7) |

El más grande declarado es `--fs-h2`: se aplica al **nombre del producto de la tarjeta (R7)** y al **número que se teclea (R8 y R9.3)**. Sin tamaño declarado aquí (heredan o los fija PrimeNG): el bloque «sin tarea» (R12), el producto elegido (R9.3) y los botones `pButton` salvo el principal.

**Tokens de color usados como `color:` de texto** — 5 tokens, 17 declaraciones (búsqueda de `color:` precedido de espacio, `;` o `{`, que deja fuera `border-color` y `background`): `--text-main` 7 (186, 196, 198, 203, 205, 211, 216) · `--text-muted` 7 (187, 188, 189, 195, 197, 199, 220) · `--ok-fg` 1 (193, «Listo: …») · `--warn-soft-fg` 1 (201, avisos) · `--bad-fg` 1 (208, error).

**Regiones `aria-live`:** ninguna escrita como `aria-live` en la plantilla. Regiones vivas por `role`: `role="status"` en 60 («Listo: …»), 63 (tarea retirada), 66 (motor no medido) y 153 (bloque sin tarea: «Buscando…», soltada, motivo); `role="alert"` en 142 (error de la tarea) y 159 (error al pedir). `role="note"` en 80 (aviso de unidad) no es región viva. En los compartidos: la píldora tiene un `aria-live="polite"` oculto que anuncia «Esta pantalla se cargó hace rato: puede estar atrasada.» al pasar 600 s desde la última lectura; `app-load-state` marca el esqueleto con `aria-live="polite"` y el error con `role="alert"`.

**El mismo dato en más de un apartado:**
- El **rótulo del tipo de tarea**: en la tarjeta (R7, línea 71, de la tarea actual), en el `aria-label` de la tarjeta (70, no visible) y en «Listo: {rótulo}.» (R4, línea 60, de la tarea **anterior**). Si las dos tareas son del mismo tipo, el mismo texto sale dos veces.
- El **código del nivel** en el barrido: botón de nivel (R9.1), pregunta «¿Cuántas hay en {nivel}?» (R9.3) y primera columna de cada renglón anotado (R9.4).
- El **nombre del producto elegido** en el barrido: R9.3 y, tras «Anotar», R9.4.
- El **folio y la sucursal**: R1 y R3, pero nunca a la vez (R1 los pinta con folio elegido; R3 sólo sin él).
- `error()` alimenta R10 y R12.3, también excluyentes (con tarea / sin tarea).

**Términos del oficio sin definición visible** — esta pantalla **no tiene `app-context-help`** (la clave `inventario-13-13` sólo la usa el panel), así que ninguno está definido en ella:

| Término | Dónde sale |
|---|---|
| «Recontar» | 35 |
| «folios 13+13», «recontador», «quien arma el equipo» | 47–48 |
| «PRUEBA» | 37 |
| «Recuento del producto», «Tercer conteo», «Búsqueda», «Barrido del anaquel», «Recuento en un nivel» | 71 y 60 (lógica 12–25) |
| «Nivel declarado vacío» / «Este nivel se declaró vacío» | 76; lógica 34 |
| «Anaquel», «nivel» | 78 (lógica 68–69); 92–95; 120 |
| «Se anotó en», «Un barrido lo vio en» | 78 (lógica 65) |
| «Soltar», «volvió a la fila» | 149, 157 |
| «el sistema no alcanzó a repartir lo que sigue» | 66 |
| «la lista del folio» | 142 (clase 423) |
| «Leído» | 39 (lo explica sólo el `title` de la píldora) |
| «regla 5», «regla 6», «teórico», «supervisor del folio», «el motor ya no la pide» | 142 y 158, dentro de mensajes del servidor (`recuento13.service.ts` 146–158) |
| la unidad del producto (texto crudo de Kepler dentro de la pregunta) | 85 |

### 3.3 Panel del supervisor

**Apartados:** 13 (P1–P13) + 19 sub-apartados (P1.1–P1.4, P2.1, P3.1–P3.2, P8.1–P8.3, P10.1–P10.3, P11.1–P11.2, P13.1–P13.4) = **32**. Mismo criterio que en Recontar; cada toast de texto fijo cuenta como sub-apartado de P1 y el cajón de ayuda como sub-apartado del encabezado.

**Controles accionables distintos: 13** (8 botones, 2 ligas, 2 desplegables, 1 campo; no cuento la X del cajón ni la del toast, que son de PrimeNG):
1. liga «Folios» · 2. «Actualizar» · 3. ayuda `?` (sólo icono, compartido) · 4. liga «Detalle del folio» · 5. «Reintentar» (compartido) · 6. «Hacer un tercer conteo» · 7. «Soltar» (por tarea vieja) · 8. desplegable «Lo que el motor no pudo reconstruir · N» · 9. desplegable «Ver el teórico de un producto» · 10. campo «Producto» · 11. «Buscar» · 12. «Ver su teórico» (por producto) · 13. «Otro producto».

**Visibles a la vez en el estado más común** (folio en curso, estado leído, sin pausa, tareas esperando, desplegables cerrados, sin inconsistencias):
- Siempre **4**: «Folios», «Actualizar», `?`, y el desplegable «Ver el teórico de un producto».
- Quien **no** es supervisor de este folio: + «Detalle del folio» = **5**.
- El **supervisor del folio**: + «Hacer un tercer conteo» si hay alguno sin tomar = **5**, + un «Soltar» por cada tarea tomada hace más de 15 minutos (con una, **6**).
- + 1 si existe el desplegable de inconsistencias.

**Cifras visibles a la vez en ese mismo estado** (conté cada número que la plantilla interpola, con los desplegables cerrados):
- **Fijas, 11 cifras (12 números):** tira P7 = 4 («Tareas que esperan» ← `espera()`; «Terceros conteos sin tomar» ← `tareas[tercer_conteo].pendiente`; «Tomadas hace más de 15 min» ← `viejas().length`; «Anaqueles cerrados» ← `resumen.terminados` «de» `libres + tomados + terminados`, dos números en una cifra) · título de P8 = 1 (`espera()`) · encabezados de P10 = 3 (`contadores.length`, `recontadores.length`, `supervisores.length`) · resumen de P11 = 3 (`resumen.libres`, `.tomados`, `.terminados`).
- **Variables:** 3 por cada tipo de tarea con tareas (P8.1: `pendiente`, `tomada`, `hecha`; de 1 a 8 tipos → 3 a 24) · 1 por tarea vieja (P8.3: minutos) · por contador, de 0 a 3 (hora de término, ronda, errores) · 1 por anaquel tomado con capturas (P11.2: minutos sin capturar) · dentro de los textos del acta (P5 y P9, del servidor): hasta 2 en la condición 2, 1 en la 3, 1 en la 4 y 2 en la 5, más la meta «≥ N %» en el nombre de la 3 · la edad de la píldora («Leído hace N…») · la constante 15, escrita dos veces (tira y título de P8.3).
- Ejemplo ilustrativo (no medido): 3 tipos de tarea, 2 tomadas viejas, 6 contadores con muestra y sin terminar, 4 anaqueles tomados, anaqueles aún abiertos → 11 + 9 + 2 + 6 + 4 + 2 («X de Y barridos hechos») = **34 cifras**, sin contar la píldora ni las constantes.

**Diálogos / paneles:** 0 `p-dialog`, 0 `app-side-peek`. Hay **1 cajón lateral** (la ayuda «Inventario 13+13 — cómo leer el panel», `p-drawer` dentro de `app-context-help`), **2 desplegables** `<details>` («Lo que el motor no pudo reconstruir · N» y «Ver el teórico de un producto») y **1 contenedor de toasts** con 4 mensajes.

**Tamaños de letra declarados en `styles:`** — 6 tokens distintos, 14 declaraciones, ningún valor crudo de letra (búsqueda de `font-size:` en 246–304):

| Token (valor) | Veces | Dónde |
|---|---:|---|
| `--fs-sm` (13 px) | 8 | ligas «Folios» / «Detalle del folio» y renglón de datos (P2); avisos `.t13-aviso` (P6, P11.1, aviso de P13); subtítulos `<h3>` (P8.3, P10); textos de vacío `.t13-nada`; textos grises `.t13-gris` (P10.1, P11.2, P13.4); detalle de cada condición (P9); rótulo «Producto» (P13.1) |
| `--fs-body` (14 px) | 2 | detalle del veredicto (P5); renglones de todas las listas `.t13-lista li` |
| `--fs-h2` (20 px) | 1 | `<h1>` «Inventario 13+13 · {folio}» (P2) |
| `--fs-lg` (18 px) | 1 | títulos de sección `<h2>` (P8–P11) |
| `--fs-h3` (16 px) | 1 | título del veredicto (P5) |
| `--fs-xs` (12 px) | 1 | estado de cada condición «Cumple / Falta / NO MEDIDA» (P9) |

El más grande declarado es `--fs-h2`, aplicado al **título de la página (P2)**. Sin tamaño declarado aquí: el aviso de pausa (P4), el resumen de anaqueles (P11.2), los `summary` (P12, P13) y la tira P7, que trae los suyos (`metric-strip`, densidad compacta: cifra `--fs-lg` en la línea 335 y rótulo `--fs-micro` en la 333; para la cifra de texto «X de Y» hay además una regla `.ms-v.is-text` con `--fs-h3` en la 256, de la misma especificidad y escrita antes que la compacta, así que por orden de cascada ganaría `--fs-lg`; no lo verifiqué en pantalla).

**Tokens de color usados como `color:` de texto** — 6 tokens, 25 declaraciones (misma búsqueda): `--text-main` 8 (252 al pasar el cursor, 253, 261, 270, 278, 280, 286, 288) · `--text-muted` 6 (251, 254, 265, 271, 284, 291) · `--warn-soft-fg` 4 (257 pausa, 264, 268 avisos, 283 «NO MEDIDA») · `--text-faint` 3 (273 renglones que ya no esperan, 274 vacíos, 275 grises) · `--ok-fg` 2 (262, 281 «Cumple», que es el color por omisión del estado de la condición) · `--bad-fg` 2 (263, 282 «Falta»). Las líneas 262–264 colorean el **icono** del veredicto, no letras.

**Regiones `aria-live`:** ninguna escrita como `aria-live`. Por `role`: `role="alert"` en 72 (pausa); `role="status"` en 92 (motor no al día) y 176 (tablero no leído); `role="note"` en 207 (aviso del teórico; no es región viva). Ni el veredicto (79–91) ni la tira (95) ni las listas llevan región viva, aunque se releen solas cada minuto. En los compartidos: la píldora (anuncia «Esta pantalla se cargó hace rato: puede estar atrasada.» a los 600 s), el esqueleto y el error de `app-load-state`, y el toast de PrimeNG (no leí cómo se anuncia).

**El mismo dato en más de un apartado:**
- **Tareas que esperan (total):** tira P7 (95) y título «Lo que espera · N» (99); además es la suma de «sin tomar + tomadas» de los renglones de P8.1 (107).
- **Terceros conteos sin tomar:** tira P7 y el renglón «Terceros conteos · N sin tomar» de P8.1; el mismo dato decide si sale el botón de P5 (88).
- **Tomadas hace más de 15 min:** tira P7 (la cuenta) y P8.3 (la lista); el «15» está escrito en los dos.
- **Anaqueles cerrados:** tira P7 («X de Y»), resumen de P11.2 («… X cerrados», 178), condición 1 del acta en P9 (138) y, mientras haya anaqueles abiertos, el veredicto P5 (84–86).
- **Tablero no leído:** chip «no medido» de la tira P7 (el motivo va en su `title`) y P11.1.
- **La condición que detiene el acta:** nombre y detalle en P5 (84–86) y otra vez en su renglón de P9 (137–138).
- **Barridos:** renglón «Barridos» de P8.1 y detalle de la condición 5 («X de Y barridos hechos»).
- **Recuentos de escalados pendientes:** renglones de P8.1 y detalle de la condición 4.
- **La consecuencia de ver el teórico:** aviso previo de P13 (207–208), `t.aviso` después de verlo (236) y la entrada de la ayuda.
- **El folio:** `<h1>` de P2; «PRUEBA» sólo en P2.

**Términos del oficio sin definición visible, y si la ayuda los define** (entrada `inventario-13-13`, `apps/view/src/app/shared/context-help/context-help.dictionary.ts` 3610–3646; **sí la localicé**):

| Término en pantalla | Línea | ¿Lo define la ayuda? |
|---|---|---|
| «13+13» | 50 | Sí, en la introducción («…se cuenta una sola vez, a ciegas… de cada contador se recuentan 13 renglones al azar») |
| «acta» | 84, 133 | En parte: «Las cinco condiciones» dice cuándo se firma; no hay entrada «acta» |
| «NO MEDIDA» | 84 (lógica 31, 39, 43), 137 (lógica 48) | Sí: «La condición todavía no se puede calcular… No es “cumple” ni “falta”, y el acta no cumple mientras una esté así.» |
| «NO MEDIDO» (motor) | 92 (lógica 153, 155) | Sí, como «El motor no está al día»: «El sistema todavía no termina de repartir lo capturado…» |
| «NO MEDIDO» / «no medido» (tablero de anaqueles) | 176; chip de la tira (95) | No |
| «motor» | 92, 194 | Sólo dentro de «El motor no está al día» |
| «Tercer conteo» / «Terceros conteos» | 89, 95, 106, 167 | Sí |
| «Recuentos dirigidos» | 106 | Sí («Recuento dirigido») |
| «Búsquedas» | 106 | Sí |
| «Muestras»; «muestra ronda N» | 106; 153 | «Muestra» sí; «ronda» no tiene entrada (la definición dice «Con un error se sortean 13 más») |
| «Recuentos de escalados»; «Escalado»; «Nadie escalado…» | 106; 153; 138 | «Recuento de escalados» sí; «Escalado» como veredicto no tiene entrada propia |
| «Recuentos completos» / «Recuento completo» | 106, 153 | Sí |
| «Recuentos de anaquel» | 106 | Sí |
| «Barridos» / «Barrido hecho» | 106, 138 | Sí |
| «sin tomar · tomadas · hechas» | 107 | Sí |
| «Tomadas hace más de 15 minutos», «Soltar» | 116, 122 | Sí |
| «En revisión», «Aprobado» (veredictos de muestra) | 153 | No |
| «Exactitud del inventario, límite inferior» | 138 (servidor) | Sí |
| «Conteo en pausa» | 74 | Sí |
| «teórico» | 206–236 | Sí («Ver el teórico de un producto») |
| «Contadores», «Recontadores de fuera», «Supervisores» | 148, 159, 164 | No tienen entrada (aparecen dentro de otras definiciones) |
| «Anaqueles», «contándose», «cerrados», «última captura» | 174–184 | No |
| «Lo que el motor no pudo reconstruir», «capturas», «primer conteo» | 194, 199 | No |
| «productos en espera» | 138 (detalle de la condición 2, servidor) | No |
| «regla 6» | 236 (servidor) | No (la ayuda cuenta la consecuencia sin el número) |
| «PRUEBA» | 54 | No |
| «contando / en revisión / cerrado / cancelado / conciliado» (estado del folio) | 53 | No |
| «Leído» | 59 | No (sólo el `title` de la píldora) |
| «clave» | 212, 219 | No |

---

## 4. Lo que no pude leer o determinar

- **Nada se vio en pantalla.** Todo es lectura de código; no afirmo nada visual.
- **Textos del servidor:** leí los del veredicto y las condiciones del acta, el motivo de «sin tareas», la tabla de rechazos y el aviso del teórico. **No leí** todos los orígenes de `inconsistencias[].codigo/motivo` ni de `no_modelado[]` (P12): se pintan tal cual llegan.
- **Identificadores en el acta (P5, P9):** por el código, los detalles «abiertos: …» y «sin veredicto de muestra: …» llevan llaves de base (`aisle_id`, `user_id`) y no códigos ni nombres. No lo confirmé contra un folio real.
- **La unidad del producto** en la pregunta de Recontar (`producto.unidad`) y en el teórico (`r.unidad`) es texto del servidor; no revisé qué valores puede traer.
- **`metric-strip`:** leí plantilla, tipos y los cuatro métodos que deciden el chip; su CSS sólo por búsqueda. **`p-toast`, `p-drawer`, `p-button`** son de PrimeNG: no leí cómo pintan ni cómo anuncian.
- **Quién llega a cada pantalla:** leí las dos rutas, no los menús ni las ligas de otras pantallas que llevan a ellas (salvo «Hacer un tercer conteo», del panel a Recontar).
- Los dos componentes, sus lógicas y el contrato están **sin commitear** (`??`): el inventario vale para lo que hay en disco el 2026-12-06.
