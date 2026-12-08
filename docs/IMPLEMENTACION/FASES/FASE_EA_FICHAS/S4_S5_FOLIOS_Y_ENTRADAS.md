# S4 · La lista de folios y S5 · Las entradas — ficha EA

> Fase EA, frente 1 ([plan](../FASE_EA_EVALUACION_POR_APARTADO.md)). **S4**: `/almacen/inventory/sessions`
> (`comercial-inventory-sessions.component.ts`): «Abrir folio» y «Asignar» (equipo de un 13+13). **S5**: cómo llega cada
> persona a SU pantalla el día del inventario: el aviso de «Mi trabajo» (`mi-trabajo.component.ts`/`.html`), la
> redirección automática de «Mi trabajo», la barra de abajo y la fila del 13+13 en la lista. Inventario de apartados:
> [`S4_S5_FOLIOS_Y_ENTRADAS.md`](../FASE_EA_INVENTARIO/S4_S5_FOLIOS_Y_ENTRADAS.md) (los ids `F…` y `M…` son los suyos).
>
> **Evidencia: nivel A** (pantalla viva, sin gente), medida el 2026-12-07 sobre el **bundle público de producción** con
> la API simulada, en un teléfono **390 × 844 táctil**. Los archivos de las dos pantallas en el árbol son idénticos a
> los del commit que sirve producción (`9da07e9e5`, leído en `/api/health`). Recorrido:
> [`e2e/inventario-fisico/ea-recorrido-s4-s5.e2e.ts`](../../../../e2e/inventario-fisico/ea-recorrido-s4-s5.e2e.ts),
> **17 pruebas, 17 en verde, cero errores de la página**, ningún «Algo falló en esta pantalla».
>
> ```
> EA_SALIDA=<carpeta-propia> npx playwright test -c e2e/inventario-fisico/playwright.config.ts ea-recorrido-s4 --output <carpeta-propia>/pw
> ```
>
> ⚠️ **El instrumento y sus límites.** `.resultados/` es el `outputDir` de Playwright y **cada corrida de la suite lo
> borra al arrancar**: con varias sesiones corriendo a la vez, las capturas de este recorrido desaparecían a media
> prueba (medido hoy). Con `EA_SALIDA` el recorrido escribe fuera de él (`<carpeta>/s4-s5/<tarea>/NN.png` + `pasos.md`).
> Toda escritura la bloquea el servidor falso: **«Abrir el folio» y «Guardar» se recorren hasta el clic**; lo que
> sigue (el aviso de éxito, «Quién cuenta» que se abre solo tras abrir, el capitán que se guarda al elegirlo) queda
> NO RECORRIDO. Un primer intento simulaba la lectura del equipo con un `Mock` que **también contestaba el POST de
> guardar con un 200**: la pantalla pintó un éxito inventado. Se corrigió (sólo el GET se simula) y se volvió a medir.
>
> **Formas inventadas** (declaradas en la prueba): las personas asignables y su número, tres perfiles
> (`CAPITAN` con ver + supervisar + asignar, `PROMOTORA` y un recontador sin ninguna llave), los folios, y
> `users/me/work` vacío (la persona no tiene tareas propias). El perfil del **almacenista** (ver + contar + cancelar)
> y el del **supervisor** (ver + supervisar) son los medidos en producción el 2026-11-25 para las llaves del módulo;
> **las demás llaves de cada persona real no se midieron**, y de ellas depende la redirección de §3 (🔴 S5-1).

---

## 1. Análisis de la tarea

### 1.1 Abrir el folio

**Quién.** El capitán del folio (especificación 13+13 §3). Abrir pide el permiso de **supervisar**; armar el equipo, el
de **asignar**. Según O12 de la especificación, en la sucursal casi nadie trae supervisar: quien abra lo hará con una
cuenta de oficina, y el encargado puede armar el equipo pero no abrir.

**Cuándo.** El 7 (simulacro): un **folio de prueba** de 1 a 3 anaqueles, que no congela y no va a Kepler, y se cancela
y verifica limpio antes del 8. El 8: el folio real, **con la tienda cerrada**, a la hora de corte (todavía sin decidir,
§8 de la especificación): Kepler se fotografía en el instante del clic.

**Lo que decide, una por una:**

| Decisión | Cómo la toma hoy la pantalla | ¿La debería tomar la persona? |
|---|---|---|
| Almacén | Lista sin valor por omisión | Sí |
| Tipo (Total) | Viene en «Total» | No hay decisión: un 13+13 es total |
| Método (13+13 o dos vueltas) | **Nace vacío y no deja abrir sin elegirlo** (EA-C1, arreglado hoy; verificado aquí en nivel A) | Sí: se equivoca una vez y arrastra el día |
| Capitán | Precargado con quien abre, si puede serlo | Sí, pero casi siempre es quien abre: bien precargado |
| Real o de prueba | **Viene en «real»** (interruptor apagado) | **Sí, y hoy no se pide**: ver 🟠 S4-8 |
| Anaqueles de la prueba | Lista, 1 a 3 | Sí, sólo en la prueba |
| Umbral de recuento | No se pide: el cuerpo manda 5 % fijo | No: en un 13+13 lo decide el motor (±2 % o 1 pieza, §2). Si el 5 % pesa en algo en un 13+13 no se midió |

**Lo que tiene que estar listo antes** (paso 0 y protocolo O13): croquis con anaqueles y niveles y carteles puestos;
cada persona con **su** cuenta, que ya entró y llegó a su pantalla; wifi medido; teléfonos cargados; tienda cerrada y
sin documentos por capturar; la hora de corte decidida. **De todo eso, la pantalla dice dos cosas** (tienda cerrada y
documentos), y comprueba una sólo en la prueba (que el almacén tenga anaqueles en el mapa). Lo demás lo sostiene la
gente de palabra.

### 1.2 Armar el equipo

Tras abrir un total, «Quién cuenta» **se abre solo** si quien abre puede asignar (no recorrido: el POST se bloquea);
si no, desde «Asignar» en la fila. Tres listas y el capitán: **Contadores**, **Supervisores responsables** (1 por cada 8
contadores), **Recontadores de fuera** (sólo en un 13+13) y **Capitán**. Reglas que la pantalla tiene que sostener:
una persona, una cuenta; **nadie es contador y recontador del mismo folio** (regla 5); el equipo se arma con gente de
otras sucursales y oficinas, de una lista de cientos de nombres.

### 1.3 Cómo llega cada papel a su pantalla el día 8

| Papel | Su pantalla | Qué NO debe ver | Puerta que el código le ofrece |
|---|---|---|---|
| Contador | «Contar» (`/almacen/inventory/count`) | Teórico, Kepler, el conteo de otros | Aviso «Tienes el conteo … abierto · Contar» en «Mi trabajo» — **sólo si trae la llave de contar** |
| Recontador de fuera | «Recontar» (`/almacen/inventory/recuento`) | Primer conteo y Kepler (regla 6) | Aviso «Tienes recuentos en el inventario 13+13 … · Recontar» — a todos, sin llave |
| Supervisor del folio | Panel del 13+13 (`…/sessions/:id/trece`) | Cantidades, teórico, diferencias (C2-5, C3-3) | Aviso «Supervisas el inventario 13+13 … · Ver», y la lista de folios |
| Capitán | Lista de folios y panel | — | La fila del 13+13 lleva al panel en 1 toque (medido, T4) |

**Lo que el recorrido encontró**: antes de que nadie vea su aviso, «Mi trabajo» **manda sola** a quien tiene una sola
puerta y ninguna tarea propia, y la manda a una pantalla con la existencia de Kepler (§3, 🔴 S5-1 y S5-2).

---

## 2. El recorrido, paso a paso

`y` = altura en la pantalla; la primera vista es de 0 a 844 (en «Mi trabajo» no hay barra de abajo; en los diálogos la
barra queda bajo la máscara). Cada fila cita su captura `NN.png` de la carpeta de la tarea.

### T1 · Abrir un 13+13 real (`t1-abrir`) — **6 toques**

| # | Qué quiere | Qué toca (rótulo · tamaño · ¿primera vista?) | Texto literal que aparece | Juicio del clic | Juicio del texto |
|---|---|---|---|---|---|
| 1 | Empezar | «Abrir folio» · 92×28 · sí (y=247) | «Inventarios físicos» · «1 folio» | Necesario | Claro. El botón mide 28 px de alto: bajo 44 |
| 2 | Elegir almacén | «Elige el almacén» · 298×33 · sí | Junto al botón apagado: «Elige el almacén.» | Necesario | El porqué del botón apagado, a la vista: bien |
| 3 | — | «02 · La Piedad Abastos» · 310×28 | Lista de 5 almacenes, con buscador | Necesario | Renglones de 28 px |
| — | (Tipo) | No se toca: «Total (todo el almacén)» | — | Evitado: bien | — |
| 4 | Elegir método | «Elige el método» · 298×33 | Porqué: «Elige el método: 13+13 o dos vueltas.» | **Necesario** (EA-C1) | Claro |
| 5 | — | «13+13 (una vuelta y recuentos dirigidos)» · 319×28 | Aparece: «Un 13+13 congela los movimientos del almacén y se cuenta una sola vez; lo que haga falta lo recuentan a ciegas los recontadores de fuera y el supervisor del folio.» | Necesario | «Recuentos dirigidos» es jerga en la opción; la línea de abajo sí se entiende |
| — | (Capitán) | No se toca: precargado «Capitan Prueba — gerente_operaciones · …» | «Responde por el inventario y firma las actas.» | Evitado: bien | **Falso en un 13+13** (🔴 S4-1). El puesto sale en crudo y cortado |
| — | (Aviso de corte) | — | «Lo que dice Kepler se toma **al abrir**, y esa es la hora de corte. Ábrelo **con la tienda cerrada** y sin documentos pendientes de capturar.» | — | Verdad y necesario. Está **antes** del capitán y lejos del botón que lo dispara |
| 6 | Abrir | «Abrir el folio» · 123×35 · sí (y=752) | (08.png) todo el diálogo cabe en la primera vista | Necesario | No dice que congela ni que toma el corte en ese instante (🟠 S4-9) |
| 7 | — | (POST bloqueado) | «No se abrió · servidor falso: …» (aviso arriba, tapa el título) | — | NO RECORRIDO lo que sigue |

### T1-prueba · Abrir el folio de prueba del simulacro (`t1-abrir-prueba`) — **10 toques** (1 anaquel)

Los 5 primeros como T1, y:

| # | Qué quiere | Qué toca | Texto literal | Juicio del clic | Juicio del texto |
|---|---|---|---|---|---|
| 6 | Marcar prueba | Interruptor · **18×22** (sin rótulo propio: el rótulo es la etiqueta al lado) | «Folio de prueba (1 a 3 anaqueles)» · «Para ensayar todo el proceso con pocos anaqueles. **No congela la tienda** y su ajuste **no se captura en Kepler**.» | Necesario, y **no se pide** (🟠 S4-8) | El interruptor **no se lee como interruptor**: apagado es un arco gris, prendido una mancha naranja (09.png, 12.png) |
| 7 | Elegir anaqueles | «Elige de 1 a 3 anaqueles» · 336×35 (y=720) | Porqué: «Elige de 1 a 3 anaqueles para la prueba.» | Necesario | Claro |
| 8 | — | «BA01 · Bodega A · anaquel 1 · 42 productos» | «1 de 3 anaqueles · hasta 42 productos a contar.» | Necesario | Claro |
| 9 | Cerrar la lista | Toque en el título del diálogo | — | **Evitable**: la lista no se cierra sola ni tiene «Listo» | — |
| 10 | Abrir | «Abrir el folio» (y=755) | Con la prueba prendida **siguen** «Un 13+13 congela los movimientos del almacén…» y «Ábrelo con la tienda cerrada» | Necesario | **Se contradice** con «No congela la tienda» (el servidor no congela una prueba: `inventory-count.service.ts` L1142) (🟠 S4-7) |

### T2 · Armar el equipo de un 13+13: 10 contadores + 3 recontadores + 2 supervisores (`t2-equipo`) — **24 toques**

| # | Qué quiere | Qué toca | Texto literal | Juicio del clic | Juicio del texto |
|---|---|---|---|---|---|
| 1 | Abrir el equipo | «Asignar» · 79×44 (y=592) | Diálogo «Quién cuenta · INV-2026-00013» (02.png): las tres listas y el capitán caben en la primera vista | Necesario | El título dice «Quién cuenta» y el diálogo arma también supervisores y recontadores |
| 2–13 | 10 contadores | Abrir lista (1) + 10 renglones de **29 px** + cerrar con otro toque en el campo (1) | Grupo «De la sucursal 02 · 14»; cada renglón «Persona 02-01 — almacenista · suc. 02» | 1 toque por persona: mínimo. Cerrar la lista: evitable | Ayuda: «Cualquier persona activa puede contar este folio: quien quede asignado entra aunque su puesto no cuente inventarios, y deja de entrar cuando el folio cierra.» — **la promesa «entra» es falsa en «Mi trabajo»** para quien no trae la llave (🔴 S5-3) |
| — | Revisar a quién eligió | — | El campo dice **«10 seleccionados»** (24.png): sin nombres | — | Para comprobar el equipo hay que reabrir la lista (🟠 S4-3) |
| 14–17 | 2 supervisores | Abrir (1) + 2 + cerrar (1) | Ayuda: «Acá sólo aparece quien puede abrir el folio y ver lo que dice Kepler.» | Necesario | En un 13+13 el supervisor del folio **no** ve Kepler: la frase confunde (🟠 S4-6). Los nombres elegidos salen como fichas cortadas a lo ancho |
| 18–23 | 3 recontadores | Abrir (1) + tocar el buscador (1) + escribir «Fuera» + 3 + cerrar (1) | Ayuda: «No cuentan anaqueles: recuentan desde su teléfono, en «Recontar», lo que se les asigna. Nadie puede ser contador y recontador del mismo folio.» | Necesario | Claro. La lista **abre hacia arriba y tapa el rótulo** (por eso se cierra tocando el campo) |
| 24 | Guardar | «Guardar» · 97×35 (y=717) | (bloqueado) «No se guardó · servidor falso: …» | Necesario | NO RECORRIDO el éxito |

**Caso de una persona en dos listas (EA-C8), pasos 26–33:**

| # | Qué pasa | Texto literal / medido | Juicio |
|---|---|---|---|
| 26–27 | Reabre «Recontadores de fuera» | **La lista vuelve con el filtro «Fuera» puesto**: Persona 02-01 no aparece hasta borrarlo (medido) | 🟠 S4-2: esconde a los demás sin decirlo |
| 28 | Busca «02-01» | «Persona 02-01 — almacenista · suc. 02» **sin ninguna marca** de que ya es contadora (28.png) | El sistema lo sabía: 🟠 S4-1-bis (EA-C8) |
| 29–31 | La elige y guarda | — | — |
| 32 | Aviso a los 0.25 s | «No se guardó · 1 persona(s) están en Contadores y en Recontadores de fuera: nadie puede contar y recontar el mismo folio.» (32.png, tapa el título del diálogo) | No dice **quién**; el diálogo no marca nada |
| 33 | A los 5 s | **El aviso ya no está** (33.png); el diálogo queda igual que si nada hubiera pasado | **EA-C8 confirmado en nivel A** |

### T3 · De «Mi trabajo» a su pantalla, por papel, con el aviso bien y con su consulta fallando

| Papel (perfil) | Al entrar a la Suite | Aviso | Toques a su pantalla | Qué ve primero |
|---|---|---|---|---|
| Contador (ver + contar + cancelar, medido) | **Redirigido solo** a `/almacen/inventory` («Existencia y apartados») | No lo ve | — | «La existencia sale del ERP (Kepler)…»; la pantalla **pidió** `inventory/stock` y `inventory/stock/summary` (t3-contador/01.png) |
| ↳ si vuelve a «Mi trabajo» por el menú (simulado) | `/projects` | «Tienes el conteo **INV-2026-00013** abierto · Contar» · 390×74 a y=205 · 16 px | 1 → «Conteo de inventario» + «Iniciar conteo» | Bien (04.png) |
| Contador **sin la llave de contar** (inventado) | Se queda en «Mi trabajo» | **No hay aviso** (no se pregunta) | Ninguna puerta | «Sin pendientes en tus bandejas» · «**Tu cuenta no tiene ningún espacio asignado** … Hasta entonces **no hay a dónde entrar**.» (t3-contador-sin-llave/01.png) |
| Recontador con llave (almacenista de otra sucursal) | **Redirigido** a «Existencia y apartados» | No lo ve | — | Existencia de Kepler |
| ↳ de vuelta por el menú | `/projects` | «Tienes recuentos en el inventario 13+13 **INV-2026-00013** · Recontar» · 390×98 | 1 → «Recontar» | «Recontar» **pide una tarea al entrar, sin toque** (un POST; aquí bloqueado) |
| Recontador sin llave (inventado) | Se queda | Aviso visible arriba | 1 → «Recontar» | Bien (01.png, 03.png) |
| Recontador sin llave, **consulta del aviso fallando** | Se queda | **Nada** | Ninguna puerta | Otra vez «no hay a dónde entrar» (t3-recontador-sin-llave-falla/01.png) — EA-C9 |
| Supervisor (ver + supervisar, medido) | **Redirigido** a «Existencia y apartados» | No lo ve | — | Existencia de Kepler, siendo supervisor de un folio ciego |
| ↳ de vuelta por el menú | `/projects` | «Supervisas el inventario 13+13 **INV-2026-00013** · Ver» | 1 → panel | Bien |
| Supervisor, consulta fallando | Redirigido; de vuelta, **nada** | — | — | EA-C9 |

### T4 y T5 · Las otras puertas

| Tarea | Medido |
|---|---|
| T4: el capitán, de la lista al panel | 1 toque en «Abrir» (65×44) de la fila «Total · 13+13 · Contando · Congelado» → `/sessions/:id/trece`. Bien |
| T5: el redirigido toca «Conteo» en la barra de abajo | **Contador y recontador → «Diferencias de inventario»** («Descuadre del conteo físico que hace Kepler cada trimestre … con el detalle SKU por SKU», «Historial de existencia», «0 SKUs con más físico que teórico»). Supervisor → la lista de folios (y de ahí 1 toque más al panel) |

---

## 3. Veredictos por apartado

### 🔴

| id | Apartado | Hallazgo y evidencia | Veredicto |
|---|---|---|---|
| **S5-1** | «Mi trabajo» · auto-entrada | Quien tiene **una sola puerta** y ninguna tarea propia es **redirigido solo** antes de ver el aviso del inventario: medido con el contador, el recontador y el supervisor (T3 paso 1). Lo manda a «Existencia y apartados», que lee la existencia de Kepler (`GET inventory/stock`), una ruta **sin el guard de ceguera** (`commercial-inventory.controller.ts`: sólo `RolesGuard` + ver; el guard `NoContadorDelFolioGuard` no está en ese controlador). **Rompe la ceguera** (reglas 5 y 6) y **esconde la entrada**. Causa: la decisión de redirigir (`mi-trabajo.component.ts`, el `effect` de auto-entrada) mira `users/me/work` y no mira los dos avisos del inventario | **DERIVAR**: tener un folio vivo asignado (contador, recontador o supervisor de un 13+13) es trabajo propio: no se redirige; mejor aún, se entra **directo** a su pantalla (cero toques). La decisión espera a las dos consultas del inventario. Y: el guard de ceguera en `inventory/stock*` y `existencia` |
| **S5-2** | Barra de abajo · «Conteo» | El redirigido que busca su conteo en la barra llega a **«Diferencias de inventario»** (contador y recontador, T5): Kepler, SKU por SKU, con «Historial de existencia». La ruta pide sólo ver (`app.routes.ts`, `inventory/diferencias`) y su API tampoco lleva el guard de ceguera (`inventory-variance.controller.ts`). **Rompe la ceguera** | **DERIVAR**: mientras la persona esté en un folio ciego, «Conteo» la lleva a su pantalla («Contar» o «Recontar»); y el guard de ceguera en `inventory/variance` |
| **S5-3** | M1 · aviso «Tienes el conteo…» | Sólo se pregunta (`counts/mine`) a quien trae la llave de contar (`mi-trabajo.component.ts` L987), pero contar **no pide llave**: basta la asignación (O12; el servidor ya lo acepta con `ContarOAsignadoGuard`). El contador asignado sin la llave **no tiene puerta**, y sin otras llaves la pantalla afirma «Sin pendientes en tus bandejas» y «**no hay a dónde entrar**» (t3-contador-sin-llave/01.png). **Afirma algo falso y esconde la entrada** | **DERIVAR**: preguntar `counts/mine` a todos (a quien no está en nada le contesta vacío o 403, y no se pinta). «Tu cuenta no tiene ningún espacio asignado» no sale mientras haya un aviso de inventario o sus consultas no hayan contestado |
| **S5-4** | M2 · aviso del 13+13 con la consulta fallando (EA-C9) | Si `trece/mios` falla, **no se pinta nada**. Para el recontador sin llave (el típico de fuera), la pantalla dice además «no hay a dónde entrar» (medido). **Afirma algo falso** en ese caso; para quien tiene otras puertas queda en 🟠 | **REESCRIBIR**, estado de error literal: «**No pudimos revisar tus recuentos del inventario 13+13.** [Reintentar]». Lo mismo para M1: «No pudimos revisar tu conteo de inventario. [Reintentar]» |
| **S4-1** | F5.6 «Capitán del inventario», F5.15 porqué, F4.6 «Capitán» | En un 13+13, «Responde por el inventario y **firma las actas**», «Elige al capitán: **firma las actas**.» y «Ve todas las zonas, **las reparte y firma el acta**.» son **falsos**: el acta del 13+13 la firma Dirección (§3, D-F13), el folio nace **sin firmante** (C3-5) y reparte el sistema (§3) | **REESCRIBIR** cuando el método es 13+13: ayuda «**Abre el folio, vigila el avance y prepara el acta. En un 13+13 el acta la firma Dirección.**»; porqué «**Elige al capitán.**»; en «Asignar»: «**Vigila el avance y prepara el acta. Se guarda al elegirlo.**» |

### 🟠

| id | Apartado | Hallazgo | Veredicto |
|---|---|---|---|
| **S4-1-bis** | F4.5 + F4.7 (EA-C8) | Confirmado en nivel A: quien queda como contador y recontador se entera **al guardar**, en un aviso que **a los 5 s ya no está**, que **no dice quién** y que tapa el título; la lista de recontadores no marca a quien ya cuenta (28.png). El sistema lo sabía antes del toque | **DERIVAR**: en «Recontadores de fuera», quien ya está en «Contadores» sale **deshabilitado** con «**· ya cuenta este folio**», y al revés «**· ya recuenta este folio**». Si se conserva el aviso, que no se vaya solo y nombre: «**No se guardó: Persona 02-01 está en Contadores y en Recontadores de fuera. Quítala de una de las dos.**» |
| **S4-2** | F4.3/F4.4/F4.5 · buscador | La lista **reabre con el filtro anterior** («Fuera»): esconde a todos los demás y no lo dice (medido, paso 26) | **REESCRIBIR** la configuración: el filtro se limpia al cerrar la lista |
| **S4-3** | F4.3/F4.5 · el campo con lo elegido | Con más de 3, el campo dice «**10 seleccionados**»: para revisar el equipo hay que reabrir y bajar. Supervisores: fichas cortadas a lo ancho | **MOVER**: debajo de cada campo, los nombres elegidos en renglones (con «quitar»), y el conteo en el rótulo: «Contadores · 10» |
| **S4-4** | Listas de personas | Renglones de **29 px** de alto con casilla, en un teléfono; arriba, la casilla de «todos» elige a todos los filtrados de un toque | **REESCRIBIR**: renglones de 44 px; **QUITAR** la casilla de «todos» en las listas de personas |
| **S4-5** | F4.6 «Capitán» en «Asignar» | «Se guarda al elegirlo» dentro de un diálogo con «Cancelar» y «Guardar»: «Cancelar» no lo deshace | **MOVER** el capitán a «Guardar» como el resto, o fuera del diálogo |
| **S4-6** | F4.4 ayuda de supervisores | «Acá sólo aparece quien puede abrir el folio y ver lo que dice Kepler.» En un 13+13 el supervisor del folio **no** ve Kepler: el que lo lee cree que el supervisor verá el teórico | **REESCRIBIR** (13+13): «**Sólo aparece quien tiene permiso de supervisar. En un 13+13 el supervisor no ve lo que dice Kepler: hace el tercer conteo a ciegas.**» |
| **S4-7** | F5.4 + F5.5 con la prueba prendida | Siguen «Un 13+13 congela los movimientos del almacén…» y «Ábrelo con la tienda cerrada», mientras la prueba dice «No congela la tienda» (y el servidor no la congela). Dos instrucciones contrarias en la misma pantalla, el día del simulacro | **REESCRIBIR** con la prueba prendida: línea «**Prueba del 13+13 en 1 a 3 anaqueles: no congela la tienda y su ajuste no va a Kepler.**»; el aviso de corte se quita o dice «**Lo que dice Kepler de esos anaqueles se toma al abrir.**» |
| **S4-8** | F5.7 «Folio de prueba» | Real o prueba **no se elige**: nace en real. Olvidar el interruptor el día del simulacro abre un 13+13 **real** que congela el almacén en horario y toma su corte. Es el mismo error que EA-C1 (se comete una vez). Además el interruptor mide **18×22** y no se lee como interruptor (capturas) | **PARTIR**: «¿Es un folio de prueba?» como elección obligatoria, **Real · De prueba**, que nace vacía, igual que el método |
| **S4-9** | F5.15 «Abrir el folio» | Un toque congela el almacén y toma la hora de corte en ese instante, sin resumen ni confirmación; el aviso de corte está a media pantalla, lejos del botón | **REESCRIBIR** el botón con lo que hace: «**Abrir y congelar 02 · La Piedad Abastos**» (real) · «**Abrir la prueba (no congela)**» (prueba) |
| **S5-5** | M2.1 «Tienes recuentos en el inventario 13+13 …» | `trece/mios` lista los folios por papel, **no por tareas pendientes** (`recuento13.service.ts` `misFolios`): a primera hora no hay ninguna y el aviso dice que sí. No es 🔴 porque la pantalla de destino lo aclara al primer toque | **REESCRIBIR**: «**Recuentas en el inventario 13+13 INV-… · Recontar**» |
| **S5-6** | M1 a quien no está asignado | `counts/mine` incluye los folios **sin contadores** («modo abierto»): entre que se abre el 13+13 y se guarda su equipo, **cualquiera con la llave de contar** ve «Tienes el conteo INV-… abierto». Nivel C, no recorrido | **DERIVAR**: en un 13+13 sólo cuenta quien está asignado; el aviso lo sigue |
| **S5-7** | «Recontar» al llegar (para S2) | Entrar a «Recontar» con un solo folio **toma una tarea sin toque** (POST `recuento/siguiente`). Quien entra por error queda con una tarea a su nombre | Se pasa a S2 |

### 🟡

| id | Apartado | Veredicto |
|---|---|---|
| S4-10 | F2 «Abrir folio» (92×28) y «Actualizar la lista» (131×28) | **REESCRIBIR** a 44 px de alto |
| S4-11 | Rótulo de persona con el puesto en crudo («gerente_operaciones», «almacenista») y cortado en el capitán | **REESCRIBIR** con el nombre del puesto |
| S4-12 | F4.3 ayuda de 3 renglones, del mismo tamaño que el rótulo (12.8 px) | **REESCRIBIR**: «**Puede ser cualquier persona activa; entra mientras el folio esté abierto.**» (verdad sólo cuando se arregle S5-3) |
| S4-13 | F5.4 opción «13+13 (una vuelta y recuentos dirigidos)» | **REESCRIBIR**: «**13+13 (se cuenta una vez y se recuenta lo dudoso)**» |
| S4-14 | Lo que debe estar listo antes no se ve | **DERIVAR**: en un total, una línea con lo que el sistema ya sabe: «**El mapa tiene N anaqueles con niveles**» (ya lo lee para la prueba) |
| S4-15 | F4.1 título «Quién cuenta · …» | **REESCRIBIR** en un 13+13: «**Equipo · INV-…**» |
| S4-16 | Las listas no se cierran solas ni tienen «Listo»; cerrar es un toque más por lista (4 en T2) | **REESCRIBIR**: botón «**Listo**» al pie de cada lista |

### CONSERVAR (verificado en nivel A)

- **El método nace vacío** y «Abrir el folio» explica por qué no procede: «Elige el método: 13+13 o dos vueltas.» (EA-C1).
- El porqué del botón apagado, junto al botón, con `role="status"`.
- El capitán precargado con quien abre: ahorra 2 toques.
- El diálogo «Abrir folio» completo **cabe en la primera vista** de 390 × 844 (sin la prueba).
- «Recontadores de fuera» sólo en un 13+13; el choque contador/recontador **se frena antes de escribir** (el POST no salió).
- El aviso de «Mi trabajo», cuando sale: arriba (y=205), renglón entero de 390×74, 16 px, un toque a su pantalla.
- La fila del 13+13 lleva al panel en un toque (T4).

---

## 4. Los toques, en cifras

| Tarea | Toques medidos | Ideal (lo que el sistema ya sabe) |
|---|---:|---|
| Abrir un 13+13 real | **6** (+2 si el capitán no se precarga) | 6: ya es el mínimo con listas (almacén, método, abrir) |
| Abrir la prueba del simulacro (1 anaquel) | **10** (+1 por anaquel) | 9 con «Listo»; la elección Real/Prueba agrega 1 a propósito (S4-8) |
| Equipo 10 contadores + 3 recontadores + 2 supervisores, de «Asignar» a «Guardar» | **24** (+ escribir en el buscador) | 21 sin los 3 cierres de lista. Con la lista real de cientos de nombres: NO MEDIDO |
| Contador (con la llave), de entrar a «Iniciar conteo» | **Sin camino a la vista**: aterriza en Existencia; «Conteo» lleva a Diferencias. Por «Mi trabajo»: toques del menú (NO MEDIDO) + 1 + «Iniciar conteo» | **1** («Iniciar conteo»), entrando directo |
| Contador sin la llave | **Ninguna puerta** | 1 |
| Recontador con llave | Igual que el contador; por «Mi trabajo»: menú + 1 | **0**: entra directo a «Recontar» |
| Recontador sin llave | **1** (aviso → «Recontar»); con la consulta fallando, ninguna puerta | 0 |
| Supervisor del folio | Aterriza en Existencia; «Conteo» (1) + «Abrir» (1) = **2**; por «Mi trabajo»: menú + 1 | 0: entra directo a su panel |
| Capitán, de la lista al panel | **1** | 1 |

---

## 5. Lo NO MEDIDO

- **Las llaves reales de cada persona del 8** y, por tanto, **cuántas tienen una sola puerta** (de eso depende que la
  auto-entrada de S5-1 las saque de «Mi trabajo»). Se midió con los perfiles del módulo; las demás llaves de cada
  puesto no se leyeron. Tampoco qué llaves tendrán las cuentas que se den de alta para el inventario (O12).
- **Qué muestran con datos reales** «Existencia y apartados» y «Diferencias» de la sucursal que se cuenta: la API está
  simulada y vacía. Que **piden** la existencia y las diferencias de Kepler está medido; que el servidor se las
  **entrega** a un contador asignado es lectura de la fuente (ningún guard de ceguera en esos controladores), no una
  respuesta real.
- **Cómo vuelve una persona a «Mi trabajo» en el teléfono** tras la redirección (el menú, cuántos toques): se simuló
  con el mismo estado que pone el menú.
- El **inicio de sesión** (un POST) y la primera navegación tras él: la sesión se sembró.
- Lo que sigue a cada escritura: el aviso de éxito al abrir, «Quién cuenta» que se abre solo, el guardado del equipo,
  el cambio de capitán, la tarea que entrega «Recontar».
- **La lista real de personas** (cientos, con nombres repetidos): se usaron 20 inventadas.
- 390 × 490 con el teclado abierto, modo oscuro, red lenta, el estado de error de la lista de folios (ya documentado
  como deuda en `lista-de-folios.e2e.ts`, SUP-D1, no re-medido aquí).
- Si el umbral del 5 % que manda «Abrir folio» pesa en algo en un 13+13.
- **Si la gente entiende**: nivel A+, el simulacro.
