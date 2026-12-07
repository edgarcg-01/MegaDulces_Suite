> **Ficha de la [Fase EA](../FASE_EA_EVALUACION_POR_APARTADO.md) · S1 «Contar»** (`/almacen/inventory/count`,
> `comercial-inventory-count.component.ts` + `buscador-de-producto-conteo.component.ts` + `conteo-niveles.ts` +
> `inventory-offline.service.ts`). Escrita el 2026-12-07, día del simulacro del 13+13. Cita los apartados por el id del
> [inventario](../FASE_EA_INVENTARIO/S1_CONTAR.md) (A1–A51).
>
> **Evidencia:** nivel **C** (plantilla, lógica, servicio offline y, del servidor, `inventory-count.service.ts` y
> `inventory-count.controller.ts`, leídos en sus tramos) y nivel **A** (pantalla viva sin gente):
> `e2e/inventario-fisico/ea-recorrido-s1-contar.e2e.ts`, **3 pruebas en verde**, contra el **bundle de producción**
> (el componente del disco es el del commit que está en `prod-release`), teléfono 390 × 844 con toque y 390 × 490
> (teclado abierto) en cada paso de teclear cantidad. Toda la API se contesta dentro del navegador: las escrituras del
> flujo se simulan y se afirman, el atrapa-todo bloquea cualquier otra (`exigirQueNadaEscribio` en las tres pruebas),
> y **ninguna excepción de la página** ni «Algo falló en esta pantalla». Capturas y `pasos.md` en
> `e2e/inventario-fisico/.resultados/ea/s1-contar*/` (no se versionan; se regeneran corriendo el archivo entero).
> **Nivel A+ (con gente): NO MEDIDO**, es el simulacro.
>
> ⚠️ **Formas inventadas, declaradas:** productos, códigos de barras, anaqueles (`TC06`, `TC07`), niveles y folio son
> de mentira. La forma de cada respuesta sale de los tipos del front (`InventoryCount`, `TomarSiguienteRackRespuesta`,
> `CerrarRackRespuesta`, `InventoryCounterProgress`, `InventoryCountResult`, `BuscadorDelFolioRespuesta`,
> `CatalogoDelTelefono`) y el 404 del código desconocido copia el cuerpo del controller (`CODIGO_DESCONOCIDO`). El mapa
> producto → anaquel va **vacío** (la sucursal del 13+13 no tiene mapa). La cámara se simula: el bundle se sirve por
> http en la prueba y Chrome la esconde fuera de https.

# S1 «Contar» — ficha de evaluación

## 1. Análisis de la tarea (antes de mirar la pantalla)

**Quién.** El **contador** del 13+13: gente de la sucursal o prestada, de pie frente al anaquel, con el teléfono en una
mano y producto en la otra; el 97 % usa teléfono, muchos sin capacitación previa en el sistema. En el método 13+13
**cuenta una sola vez y a ciegas** (regla 5: nadie recuenta lo que contó; regla 6: nadie ve el conteo previo ni lo que
dice el sistema).

**Qué tiene que lograr.** Que cada producto que está físicamente en su anaquel quede **una vez**, en **su nivel**, con
la **cantidad y la unidad** en que lo contó; que los niveles vacíos queden **declarados vacíos por una persona** (D4); y
pasar al siguiente anaquel sin perder ni duplicar nada, con o sin señal.

**Pasos de la persona** (lo que sólo ella puede hacer):
1. Entrar al conteo (una vez por jornada).
2. Ir al anaquel que le tocó y escanear la etiqueta del nivel 1.
3. Por producto: escanear (o buscar por nombre si la etiqueta no lee), contar, teclear la cantidad, elegir la unidad
   si no contó en la que el sistema propone, anotar.
4. Escanear la etiqueta del siguiente nivel; repetir.
5. Al terminar: decir qué niveles están vacíos y cerrar el anaquel.
6. Ir al siguiente.

**Pasos del sistema** (no deben costarle nada a la persona):
- Elegir el folio si sólo hay uno; repartir el siguiente anaquel en cuanto se cierra el anterior.
- Reconocer el producto sin red (catálogo del teléfono) y convertir la unidad a piezas a la vista.
- Guardar sin red y subir solo; impedir cerrar con capturas por subir (D5).
- Detectar el doble toque y un código disparado en la cantidad.
- Guardar el código desconocido «sin nombre» para que el supervisor lo nombre (O12, punto 6).

**Qué debe ver.** Dónde está (anaquel y nivel, grande), qué producto reconoció (nombre completo), cuánto va a anotar y
en qué unidad, que quedó anotado, y si hay algo por subir. **Qué no:** cantidades del sistema o de otros conteos
(ceguera), avance de otros, palabras de método («primer conteo») que no aplican a una sola vuelta, jerga («mapa»,
«folio» más de lo necesario).

**Qué la detiene.** Nivel vacío (debe poder decirlo sin inventar una captura); producto que no escanea (buscar por
nombre); código desconocido (anotarlo sin nombre, sin culpa); cantidad grande (que no se confunda con un escaneo); red
lenta o sin red (que no se pierda ni se duplique); terminar el anaquel y tomar el siguiente (un toque).

## 2. El recorrido, clic a clic

Columnas: **paso** · **qué quiere la persona** · **qué toca** (rótulo, tamaño, si está en la primera vista) ·
**texto literal** relevante · **juicio** del clic y del texto. Las capturas llevan el número del paso.

### 2a. La tarea básica, 390 × 844 (`s1-contar/01–18`): anaquel de 5 niveles, 3 productos, niveles 4 y 5 vacíos

| # | Quiere | Toca | Texto literal | Juicio |
|---|---|---|---|---|
| 1 | Empezar | «Iniciar conteo» 191×56, sí | «Primer conteo» · «Al iniciar entras en modo conteo: la app queda fija en esta pantalla hasta que toques **Salir del conteo**.» | Toque necesario sólo si hay más de un folio; aquí había uno. «Primer conteo» sobra en 13+13. El selector de folio mide 33 px de alto |
| 2 | Llegar a su anaquel | escanea la etiqueta del nivel 1 (campo 340×52) | «Tu anaquel ahora es» · «TC06» (40 px) · «Ve al anaquel TC06 y escanea la etiqueta de su nivel 1» | Bien: un solo dato grande y una sola acción |
| 3 | Escanear el producto | campo 165×56 | rótulo «Escanea un producto» · placeholder cortado «o escribe su nomb» · instrucción «Escanea un producto del nivel 1» · a la vista también «Terminé el anaquel TC06» y «El anaquel TC06 está vacío» | 11 controles para una acción (escanear). El placeholder se corta |
| 4 | Teclear 18 | teclado abierto, 390×490 | «Paleta de caramelo surtida …» (nombre cortado) · unidad «Pza» · «Cambiar» | El nombre completo no se lee con el teclado abierto |
| 5 | Anotar | «Anotar 18 pza» 324×56, sí | el botón repite cantidad y unidad | Muy bien: el botón dice lo que va a pasar. El foco vuelve al lector en 88–138 ms |
| 6 | Siguiente nivel | escanea la etiqueta del nivel 2 | «Anotado: Paleta de caramelo surtida 40P · 18 pza en TC06 · nivel 1 · Deshacer esta captura» · «¿Terminaste el nivel 1? Escanea la etiqueta del nivel 2» | Bien: confirma qué, cuánto y dónde |
| 7 | Escanear | código de la caja | aviso «TC06 · nivel 2 de 5» | Bien |
| 8–9 | Teclear 3 cajas | «Anotar 3 cja = 72 pza» 324×56 | «3 cja × 24 = 72 pza · ¿La caja trae 24? Si no, toca otra unidad.» | Muy bien: la conversión a la vista y la pregunta que evita el error de factor |
| 10 | Contó paquetes, el sistema propone piezas | «Paq de 10 pza» 81×48 | unidades a elegir | Bien: un toque y el foco vuelve a la cantidad |
| 11 | Anotar 7 paq | «Anotar 7 paq = 70 pza» | | Bien |
| 12 | Niveles 4 y 5 vacíos: cerrar | «Terminé el anaquel TC06, dame el siguiente» 177×48, sí | | Bien. 16 controles a la vista a media cuenta |
| 13 | Decir que están vacíos | «Todos están vacíos» 308×48 | «TC06: 2 niveles sin contar» · «Contesta por cada nivel de TC06 que no contaste» · «Nivel 4: ¿vacío?» Vacío / Me falta contarlo · «O escanea la etiqueta del nivel que te falta» | Bien: D4 cumplido, la persona decide |
| 14 | Confirmar | «Confirmar vacíos: niveles 4 y 5» 308×48 | | Bien: el botón nombra los niveles. Son dos toques para una sola decisión |
| 15 | Ir al siguiente | escanea TC071 | «Tu anaquel ahora es TC07» · aviso «Listo TC06 · Sigue TC07» | Muy bien: llegó solo, sin pedirlo |
| 16 | Contar en TC07 | campo | **sigue a la vista** «Anotado: Galleta rellena de fresa 10P · 7 paq (= 70 pza) en TC06 · nivel 3 · Deshacer esta captura» | 🔴 ver §3, A28 |
| 17–18 | (fuera de la tarea) tocar ese «Deshacer» | «Deshacer esta captura» 154×48 | viajó `{"quantity":7,"unit":"PAQ","aisle_id":"a-TC06","product_id":"p-galleta","undo_of":…}` · aviso «Deshecho: 7» / «Galleta rellena de fresa 10P» | 🔴 deshace en un anaquel ya cerrado; el aviso no dice la unidad |

Capturas que viajaron (afirmadas en la prueba): paleta 18 PZA nivel 1, chocolate 3 CJA nivel 2, galleta 7 PAQ nivel 3,
las tres `capture_pass: 1` y `add`; un solo `rack/finish`. **No apareció ninguna cantidad del sistema ni de otro
conteo en ningún paso:** la ceguera se cumple en todo lo medido.

### 2b. Los casos del día (`s1-contar-casos/01–22`)

| # | Caso | Toca | Texto literal | Juicio |
|---|---|---|---|---|
| 1 | Red lenta al pedir anaquel | — | «Pidiendo tu siguiente anaquel…» (12 px, arriba) · y más grande «Escanea un producto» con el campo activo | 🟠 invita a escanear sin anaquel; lo que pasa si lo hace, NO MEDIDO |
| 2 | Escaneó un producto en la ventana del anaquel | — | «Eso es un producto. Escanea la etiqueta del anaquel TC06.» | 🟡 la ventana pide «la etiqueta de su nivel 1»; el error dice «del anaquel» |
| 3–4 | La etiqueta no lee: buscar | «Buscar» 87×56 · hoja «Buscar producto» | campo «Nombre, marca o código del producto» | Bien |
| 5 | «turron» no está | «No lo encuentro: anótalo sin nombre» 356×48, sí | «No encontré «turron» en este inventario.» | 🔴 ver paso 6 |
| 6 | Esperaba poner la cantidad | — | la hoja se cierra y vuelve «Escanea un producto del nivel 1». **No aparece campo de cantidad ni aviso** | 🔴 el toque no hace nada y no lo dice (A29) |
| 7–9 | Buscar «mazap», 1500 piezas | resultado 356×78 · «Anotar 1500 pza» | «Anotado: Mazapán de cacahuate 30P · 1500 pza en TC06 · nivel 1» | Bien: 1500 tecleado despacio no se toma por escaneo |
| 10 | Código desconocido | hoja «¿Qué producto es?» · «No lo encuentro: anótalo sin nombre» | «Este código no es de ningún producto. ¿Escaneaste la etiqueta de precio? Busca el producto por nombre. (7509999999995)» | Bien el texto |
| 11 | 6 piezas sin nombre, teclado abierto | «Anotar 6 pza» 324×56 en y=570 | | 🟠 **fuera de la primera vista** a 390×490 |
| 12 | Anotado | — | «Anotado sin nombre · 6 pza en TC06 · nivel 1. El supervisor le pone nombre.» | Bien, y coincide con la capacitación (O12 punto 6) |
| 13 | — | aparece arriba el chip «Falta que hagas algo (1) · Ver qué» | | 🔴 contradice el paso 12 |
| 14 | Abrir el chip | «Ver qué» | «**2** captura(s) guardadas en este equipo · **1** esperan que digas qué producto o en qué unidad contaste: ésas NO suben solas .» · «1 escaneo(s) esperan que digas qué producto contaste.» · «Contaste **6** con el código 7509999999995. ¿Cuál era?» · «Ese código no casa con ningún producto.» · «Buscar el producto» | 🔴 «NO suben solas» es falso: ya subió y el servidor la guardó «sin nombre» |
| 15 | El lector disparó en la cantidad | «Anotar» | «Eso parece un código, no una cantidad. ¿Cuántas hay? No se guardó. Teclea cuántas hay de Paleta de caramelo surtida 40P.» | Bien: no se guardó y lo dice |
| 16 | Doble toque | «Era el mismo» 150×44 | «¿Otra vez 4 pza de Paleta de caramelo surtida 40P ?» · aviso «No se anotó» / «Era el mismo.» | Bien la pregunta; 🟡 espacio antes del signo |
| 17–18 | Sin red | «Anotar 9 pza» | a la vez: «Sin conexión · 1 sin subir — se guardan aquí y se suben al reconectar.» **y** «Sin señal · 1 por subir» · tarjeta «Se sube cuando vuelva la señal» | Reconoce sin red, bien. 🟠 dos avisos para el mismo hecho, con dos nombres |
| 19 | «Terminé» con algo por subir | «Terminé el anaquel TC06…» | «Falta 1 captura por subir. Toca «Terminé» cuando suba.» | Muy bien: D5 cumplido y dice qué hacer |
| 20–21 | Salir | «Salir del conteo» 143×48 al pie · «Sí, salir» 67×44 en **y=836** | «¿Ya terminaste por hoy? Lo que no subió se sigue subiendo.» | 🟠 el «Sí» queda fuera de la primera vista. Después de reconectar, la tarjeta seguía diciendo «Se sube cuando vuelva la señal» (🟡, rancio) |
| 22 | Ver que terminó | — | tarjeta roja: «Primer conteo terminado» · «**1** escaneos esperan que digas qué producto contaste. Resuélvelos arriba antes de irte: así como están, no entran al folio.» · «Volver a este conteo» 173×35 | 🔴 falso (ver A18). «Volver a este conteo» mide 35 px |

### 2c. Entrada con la lista de folios sin contestar (`s1-contar-cargando/01`)

| # | Caso | Texto literal a los 3 s | Juicio |
|---|---|---|---|
| 1 | La lista de folios tarda | «No tienes folios para contar.» · «Si ya abrieron uno, pídele a quien arma el equipo que te agregue como contador.» | 🔴 EA-C3 confirmado: afirma que no tiene folio mientras carga |

## 3. Veredictos por apartado

Severidad según §2 de la fase: 🔴 sólo si afirma algo falso, rompe la ceguera, esconde lo que define el estado, o pierde
o duplica trabajo. Lo que no aparece aquí, CONSERVAR sin observación (o no se ejerció: §5).

### 🔴

| Apartado | Veredicto | Evidencia | Propuesta (texto nuevo literal) |
|---|---|---|---|
| **A28** Tarjeta «Anotado: …» (con su «Deshacer esta captura») | **REESCRIBIR su vida**: muere al cambiar de anaquel | 2a pasos 16–18: en TC07 sigue «… en TC06 · nivel 3 · Deshacer esta captura»; al tocarlo viajó el deshacer con `aisle_id: a-TC06`. En el servidor, `deshacerCaptura` revisa folio, dueño y renglón, **no** si el anaquel está cerrado (nivel C). Se cambia un anaquel cerrado, con sus vacíos confirmados, sin que nadie lo vea. **Pierde trabajo** | Al tomar el anaquel siguiente, la tarjeta se va. Del lado del servidor (decisión de quien encarga): rechazar el deshacer de un anaquel cerrado con «Ese anaquel ya se cerró. Avisa a tu supervisor si hay que corregirlo.» |
| **A1** aviso del deshacer | REESCRIBIR | 2a paso 18: «Deshecho: 7» sin unidad | «Deshecho: 7 paq de Galleta rellena de fresa 10P (TC06 · nivel 3)» |
| **A5 + A6 + A10 + A18** El «sin nombre» se vuelve pendiente del contador | **REESCRIBIR** y separar | 2b pasos 12–14 y 22. El controller lo guarda «sin nombre» y contesta 404; el teléfono lo marca `guardada_sin_nombre: true`, pero `ambiguousFor` (`inventory-offline.service.ts`, ~757) no lo excluye, así que cuenta en el chip, en la bandeja y en la tarjeta final. Tres afirmaciones falsas: «ésas NO suben solas», «así como están, no entran al folio», y que la persona tiene algo que hacer. Contradice el paso 12 y la capacitación | Excluir de `ambiguos()` lo que `esSinNombre()` ya reconoce. En su lugar, una línea neutra: «1 producto anotado sin nombre. El supervisor se lo pone.» Tarjeta final sin pendientes: «Terminaste. Gracias.» (y, si hay sin nombre, la línea anterior). Si quien encarga quiere que el contador **pueda** nombrarlo, que sea opcional: «¿Sabes cuál es? Búscalo» sin chip de alarma |
| **A29** «No lo encuentro: anótalo sin nombre» en la búsqueda por nombre, sin código escaneado | **QUITAR** cuando no hay código; **REESCRIBIR** el vacío | 2b pasos 5–6: visible desde que se abre la hoja; al tocarlo se cierra y no pasa nada (`anotarSinNombre` regresa si `codigoParaAnotar()` está vacío). La persona cree que lo anotó. **Pierde trabajo** | Sin código, en lugar del botón: «No encontré «turron». Escanea su código de barras; si no tiene, avisa a tu supervisor.» Qué hacer con un producto sin código y sin nombre en el catálogo es **decisión de quien encarga** (hoy el servidor necesita un código para guardar «sin nombre») |
| **A3** «No tienes folios para contar.» (**EA-C3**) | **REESCRIBIR** + estado de carga | 2c: pintado a los 3 s con la petición colgada. `loadFolios` no tiene tiempo límite: con red caída queda así para siempre | Mientras carga: «Buscando tus folios…». Si no contesta en 10 s: «No contesta el servidor. Revisa la señal.» + botón «Reintentar». «No tienes folios…» sólo tras una respuesta vacía |
| **A49** «Hoy llevas N productos anotados» (**EA-C4**) | **DERIVAR** o **QUITAR** | Nivel C: `counterProgress` cuenta `counted_by_1 = uid` sin fecha; `counted_by_1` se pisa con el último que capturó (`patch.counted_by_1 = uid`). No es «hoy», y baja si otro cuenta el mismo producto. En la prueba la cifra es la del simulador: el número en pantalla no prueba nada | Derivar de las capturas de este teléfono en esta jornada: «Llevas 3 productos en esta jornada». Si no se puede derivar bien hoy, QUITAR: no lo necesita para contar |

### 🟠 (los más pesados primero)

| Apartado | Veredicto | Evidencia | Propuesta |
|---|---|---|---|
| **A39/A44** con el bloque del código desconocido | MOVER | 2b paso 11: «Anotar 6 pza» en y=570 a 390×490, debajo del bloque rojo «Este código no es de ningún producto…» y de la instrucción del nivel | Plegar el bloque rojo a una línea al empezar a teclear; el botón queda en la primera vista |
| **A24** estado «pidiendo anaquel» | REESCRIBIR | 2b paso 1: «Pidiendo tu siguiente anaquel…» a 12 px y, más grande, «Escanea un producto» con el campo activo | Mientras pide: sólo «Pidiendo tu anaquel…» grande, sin campo |
| **A7 + A23** red y cola | QUITAR uno | 2b pasos 17–18: «Sin conexión · 1 sin subir — se guardan aquí y se suben al reconectar.» y «Sin señal · 1 por subir» a la vez | Uno solo, en el ancla: «Sin señal · 1 por subir. Se sube sola.» Una sola palabra: «señal» |
| **A51** confirmación de salir | MOVER | 2b paso 21: «Sí, salir» 67×44 en y=836, fuera de la vista | Botones junto a la pregunta, ≥ 44 px de alto y ancho completo |
| **A37** campo de escaneo | REESCRIBIR | placeholder cortado «o escribe su nomb» (campo de 165 px) | Placeholder: «Código o nombre» |
| **A34** producto en curso | REESCRIBIR (dos líneas) | 2a paso 4: con teclado, «Paleta de caramelo surtida …»; es el dato con que la persona verifica qué va a anotar | Nombre en hasta dos líneas, sin cortar |
| **A28 + A50** dos «Deshacer» para la misma captura | QUITAR el de la tarjeta o el de la lista | 2b paso 13: tarjeta «Deshacer esta captura» y renglón «Deshacer» | Dejar el de la lista (sobrevive mientras el anaquel está abierto) |
| **A17** «Iniciar conteo» vs. capacitación | REESCRIBIR la capacitación | O12 punto 2 dice «Toca «Pedir anaquel»»; la pantalla dice «Iniciar conteo» y el anaquel llega solo en «Tu anaquel ahora es» | Capacitación: «Toca «Iniciar conteo» y escanea la etiqueta del nivel 1 del anaquel que te diga» |
| **A1** avisos | MOVER | se apilan sobre el pie («Listo TC06» + «Deshecho: 7»); la X mide 24 px | Uno a la vez; X ≥ 44 px |
| **EA-C5** carga | — | ver §4b: 11 al llegar, 16 a media cuenta | Lo resuelven los veredictos de A26, A36, A42/A45 y A49 |

### 🟡

| Apartado | Veredicto | Texto actual → nuevo |
|---|---|---|
| A17, A18, A22 | REESCRIBIR | «Primer conteo» / «primer conteo» / «Primer conteo terminado» en un método de una vuelta → «Conteo 13+13» / quitar del ancla / «Terminaste» |
| A4 | DERIVAR | con un solo folio, entrar directo (ahorra un toque); el selector mide 33 px de alto |
| A21 | PARTIR en un toque | «Todos están vacíos» + «Confirmar vacíos: niveles 4 y 5» → un solo botón «Niveles 4 y 5: vacíos» (sigue nombrando los niveles: D4 se cumple) |
| A26, A36 | MOVER | «Terminé el anaquel TC06» y «El anaquel TC06 está vacío» a la vista antes de contar nada; están guardados por A21, el costo es carga visual. «Terminé» puede bajar al pie |
| A42/A45 | MOVER | «¿No sale el teclado? Usa el de la app» siempre a la vista → a la ayuda |
| A19 | REESCRIBIR | «Eso es un producto. Escanea la etiqueta del anaquel TC06.» → «Eso es un producto. Escanea la etiqueta del nivel 1 de TC06.» |
| A46 | REESCRIBIR | «¿Otra vez 4 pza de Paleta de caramelo surtida 40P ?» → sin espacio antes del signo |
| A6, A10, A18 | REESCRIBIR | «captura(s)», «escaneo(s)», «1 escaneos», «NO suben solas .» → plural real y sin espacio |
| A28 | REESCRIBIR | tras reconectar y subir, sigue «Se sube cuando vuelva la señal» → «Subida» |
| A39 (aviso de código en la cantidad) | REESCRIBIR | «¿Cuántas hay? … Teclea cuántas hay de …» repite la pregunta → «Eso parece un código. No se guardó. Teclea cuántas hay de Paleta …» |
| A29 (hoja «Buscar», sin mapa) | REESCRIBIR | «El mapa no tiene productos en TC06…» (jerga) → «No hay lista de lo que va en TC06: escanea lo que veas» |
| EA-C6 | — | ver §4b |

### CONSERVAR (lo que hace bien, para que nadie lo «arregle»)

A2 (encabezado: «no verás cuánto dice el sistema»), A19 (un dato grande, una acción), A27 («Falta 1 captura por
subir. Toca «Terminé» cuando suba.»), A41 («3 cja × 24 = 72 pza · ¿La caja trae 24? Si no, toca otra unidad.»), A44
(«Anotar 18 pza», el botón dice cantidad y unidad), A46 (el doble toque pregunta), el aviso de código en la cantidad
(no guarda y lo dice), A21 (la persona confirma los vacíos con un botón que los nombra), el siguiente anaquel que llega
solo con «Listo TC06 · Sigue TC07», el reconocimiento sin red, y la ceguera (ninguna cantidad ajena en 41 pasos).

## 4. Clics de la tarea básica y las conjeturas de §4b

### 4a. Clics: anaquel de 5 niveles, 3 productos (uno por caja, uno por paquete), 2 niveles vacíos

| | Hoy | Mínimo razonable |
|---|---|---|
| Toques | **8**: Iniciar conteo · Anotar ×3 · Paq · Terminé · Todos están vacíos · Confirmar vacíos | **6**: sin «Iniciar» con un solo folio (A4) y vacíos en un toque (A21) |
| Escaneos | **7**: nivel 1, producto, nivel 2, producto, nivel 3, producto, nivel 1 del siguiente | 7 (cada uno da un dato que sólo la persona tiene) |
| Teclas | **4** (18, 3, 7) | 4 |

La tarea básica **está cerca del mínimo**: lo que cuesta no son los clics sino la carga visual y las afirmaciones falsas
de §3.

### 4b. EA-C3 a EA-C6, medidos

| Conjetura | Resultado | Cómo |
|---|---|---|
| **EA-C3** «No tienes folios» antes de que conteste | **CONFIRMADA, sube a 🔴** (afirma algo falso; sin tiempo límite dura para siempre) | Nivel A: `s1-contar-cargando/01`, lista colgada, texto a los 3 s |
| **EA-C4** «Hoy llevas N» no filtra por fecha | **CONFIRMADA en nivel C, 🔴**; además cuenta por el último que capturó, no por quien capturó | Lectura de `counterProgress` y de `patch.counted_by_1 = uid`. Nivel A no aplica: la cifra la pone el simulador |
| **EA-C5** 11 controles al llegar, hasta 16 a media cuenta, hasta 17 con producto | **CONFIRMADA en lo medible**: 11 al llegar; 16 a media cuenta (pasos 10 y 12); con producto reconocido y teclado abierto 9–13; 17 en los casos (doble toque, salir). En las ventanas modales se midieron 14 y 23–24, pero cuentan el fondo inerte: ese número no vale | `pasos.md`, «controles a la vista» |
| **EA-C6** 22 tamaños de letra; «anaquel/rack», «sin conexión/sin señal» | **PARCIAL**: en pantalla se pintan **12 tamaños estables** en todo el recorrido y 5–8 por pantalla (los 22 son los declarados, no todos se pintan en estos caminos). «rack» **no** apareció en ningún texto visible; «Sin conexión» y «Sin señal» sí, **a la vez** (2b paso 17) | `pasos.md`, tamaños por paso; búsqueda de «rack» en los 41 pasos |

## 5. Lo NO MEDIDO

- **Teléfono real:** si el teclado numérico se abre con el foco programático, el lector físico (tiempos entre teclas
  reales contra el umbral de 35 ms), la cámara real, el tamaño real del teclado (390×490 es una aproximación).
- **Contraste y modo oscuro:** no se midieron.
- **Tiempos reales** de red y de la cola; los 88–138 ms del foco son de Chrome de escritorio.
- **El servidor real** ante el deshacer de un anaquel cerrado: se leyó el código, no se ejerció.
- **El segundo envío del «sin nombre»** (mismo `scan_uuid`, sin `capture_kind` ni `bin_id`) si la persona lo «resuelve»
  desde la bandeja: no se ejerció.
- Qué pasa si se escanea un producto **mientras se pide anaquel** (2b paso 1).
- Si `method: 'trece_mas_trece'` llega así desde el servidor real a este teléfono (se simuló).
- **Nombres largos** reales, **anaquel compartido** por ayuda (A20, «Vas a ayudar en»), la **pausa del alto temprano**,
  las bandejas A11–A16 y A30–A31, A38 (cámara a pantalla completa), A43 (falla de la base del teléfono), A47 y A48.
- **Gente usándola:** es el simulacro (nivel A+).
- Un 403 en la consola de dos pruebas: sale del atrapa-todo, que bloquea toda escritura no simulada; `exigirQueNadaEscribio` pasó, así que es una de las escrituras «de la casa» que tolera
  (`ESCRITURAS_DE_LA_CASA`); no pertenece a esta pantalla.
