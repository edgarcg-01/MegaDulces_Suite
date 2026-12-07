> **Ficha de la [Fase EA](../FASE_EA_EVALUACION_POR_APARTADO.md) · S2 «Recontar»** (`/almacen/inventory/recuento`,
> `comercial-inventory-recuento.component.ts` + `recuento-13.logic.ts`). Escrita el 2026-12-07, día del simulacro del
> 13+13. Cita los apartados por el id del [inventario](../FASE_EA_INVENTARIO/S2_S3_RECONTAR_Y_PANEL.md) (R1–R13).
>
> **Evidencia:** nivel **C** (plantilla, lógica, contrato y `recuento13.service.ts` leídos enteros en sus tramos) y
> nivel **A** (pantalla viva sin gente): `e2e/inventario-fisico/ea-recorrido-s2-recontar.e2e.ts`, 4 pruebas en verde,
> contra el **bundle de producción** (el componente servido es idéntico byte a byte al del disco: `diff` contra el
> commit que reporta `/api/health`), teléfono 390 × 844 con toque y 390 × 490 (teclado abierto). Toda la API simulada
> en el navegador; **nada escribió** (`exigirQueNadaEscribio` en cada prueba) y ninguna excepción de la página.
> Capturas y `pasos.md` en `e2e/inventario-fisico/.resultados/ea/s2-recontar*/` (no se versionan).
> **Nivel A+ (con gente): NO MEDIDO** — es el simulacro.
>
> ⚠️ Formas inventadas, declaradas: productos, claves, códigos de anaquel/nivel y folios son de mentira; la forma de cada
> respuesta sale de los tipos reales (`Siguiente13`, `Hecho13`, `FolioDondeRecuento`, `BuscadorDelFolioRespuesta`) y
> los mensajes del servidor son copia literal de `MENSAJES` y `motivoSinTareas`.

# S2 «Recontar» — ficha de evaluación

## 1. Análisis de la tarea (antes de mirar la pantalla)

**Quién.** El **recontador de fuera**: gente que no es del equipo de la sucursal, asignada al folio como `recounter`,
sin capacitación en el sistema, de pie en el piso, con el teléfono en una mano y producto en la otra. Y el
**supervisor del folio**, sólo para el **tercer conteo** (llega con `?folio=` desde su panel). No pide permiso de
puesto: la llave es la asignación.

**Qué tiene que lograr.** Cerrar recuentos ciegos, uno tras otro, con el número **verdadero en la unidad que se le
pide**, sin saber qué dijo el contador ni Kepler (reglas 5 y 6). Su trabajo vale si (a) el número es el del piso, (b) en
la unidad correcta, (c) del producto y el lugar correctos, y (d) llegó al servidor.

**Pasos que DEBE hacer la persona** (y nada más):

| # | Paso | Qué debe ver | Qué NO debe ver |
|---|---|---|---|
| 1 | Entrar (desde «Mi trabajo») | Que está en el folio correcto, y si es de **prueba** | Otros destinos de la suite |
| 2 | Leer la tarea | **Qué** producto (nombre grande, clave), **dónde** ir, **qué cuenta** (todo el producto en toda la sucursal, o sólo en este nivel) y **en qué unidad** | El teórico, el primer conteo, si coincidió, cuántas tareas hay para otros |
| 3 | Ir y contar | Lo mismo, a la mano al volver | — |
| 4 | Teclear el número | El producto y la unidad **mientras teclea** (teclado abierto) | — |
| 5 | Confirmar | Un solo botón; que quedó guardado | — |
| 6 | (Barrido) por cada producto visto: nivel, identificar (escanear o buscar), cantidad, anotar | El nivel en que está, la unidad, lo anotado | — |

**Pasos que son del sistema** (la persona no debe hacerlos): repartir la siguiente tarea (llega en la misma respuesta),
decidir si hace falta un tercer conteo, liberar una tarea cancelada, reintentar el motor, volver a preguntar si hay
tareas nuevas.

**Qué lo detiene:** no saber en qué unidad contar; no saber si cuenta todo o sólo el nivel; perder la señal; una tarea
que ya no existe; que no haya tareas («¿ya terminé o espero?»); una tarea que no puede hacer (soltarla).

**Casos que sí van a pasar** (todos caminados en la e2e salvo lo marcado): dirigido · búsqueda que no encuentra nada
(**cero**) · recuento en un nivel **sin unidad** · barrido con hallazgo (por nombre y por código) · tercer conteo del
supervisor · el motor no corrió (`NO_MEDIDO`) · **sin red** al enviar y al pedir · tarea **cancelada** por el motor
mientras la trae · **soltar** · **sin tareas** con motivo y sin él · sin folios · error al leer folios · dos folios.
*No caminado:* el nivel declarado vacío sin producto (sólo nivel C).

## 2. El recorrido, clic a clic

Primera vista del teléfono antes de cada acción. «Toca» = el control y su tamaño medido. Juicio: ✔ necesario ·
✖ evitable · ⚠ riesgo.

### 2a. Recontador, 390 × 844 (`s2-recontar/01–30`)

| Paso | Quiere | Toca (rótulo, tamaño, ¿1.ª vista?) | Texto que aparece (literal) | Juicio del clic | Juicio del texto |
|---|---|---|---|---|---|
| 01 | Contar el dirigido | campo 358×48, sí; **ya tenía el foco** | «RECUENTO DEL PRODUCTO» · «Chocolate de prueba 20 g» · «PRB-001» · «Se anotó en: BA03 · BA07. Un barrido lo vio en: BA12» · «Cuenta TODO lo que haya de este producto, esté donde esté.» · «¿Cuántas PZA hay?» | ✔ 0 toques para empezar a teclear (en Chromium; en un teléfono real, NO MEDIDO) | «PZA» es la clave de Kepler, no una palabra. «Un barrido lo vio en» es jerga. La instrucción que decide el número («TODO… esté donde esté») es el texto **más tenue** de la tarjeta (13 px gris) |
| 02 | Enviar | «Listo» 358×48 a y=691, sí | — | ✔ | — |
| 03 | Contar la búsqueda | campo; foco ya puesto | «Listo: Recuento del producto.» · «BÚSQUEDA» · «Nadie lo encontró al contar. Búscalo en toda la sucursal y cuenta lo que encuentres.» · «¿Cuántas CJA encontraste?» | ✔ 0 toques: la tarea llegó en la respuesta | «Listo: …» dice el **tipo**, no el producto ni el número guardado. «CJA» crudo |
| 04 | Enviar **0** | «Listo» | — | ✔ el 0 se acepta y viaja como `encontrado: 0` | — |
| 05 | Enviar sin escribir | «Listo» | «RECUENTO EN UN NIVEL» · «Anaquel BA05 · nivel BA053» · «Cuenta este producto sólo en este nivel.» · aviso amarillo «No se pudo leer la unidad de este producto: pregúntale a tu supervisor antes de contar.» · «¿Cuántas hay?» | ⚠ | El aviso de unidad es verdad y se ve. Pero el supervisor tampoco conoce la unidad sin ver el teórico (que le cuesta su tercer conteo) |
| 06 | — | campo | «Escribe cuántas hay (0 si no hay ninguna).» | ✔ | Claro |
| 07 | Corregir «2.5» | campo | «Escribe un número entero, de 0 en adelante.» (sale **al teclear**) | ✔ | Claro |
| 08 | Enviar 7 | «Listo» | — | ✔ | — |
| 09 | Empezar el barrido | buscador 358×48; foco ya puesto | «Listo: Recuento en un nivel.» · aviso «Tu recuento quedó guardado, pero el sistema no alcanzó a repartir lo que sigue. Avísale a tu supervisor.» · «BARRIDO DEL ANAQUEL» · «Anaquel BA09» · «Anota todo producto que veas en el anaquel, nivel por nivel, con cuántas hay.» · niveles «BA091…BA094» (68×44) · «Código o nombre del producto» | ✔ | El aviso del motor dice «no alcanzó a repartir lo que sigue» **con la siguiente tarea ya en pantalla**: se lee como contradicción. Y la persona no puede hacer nada con él |
| 10 | Buscar | «Buscar» **358×28** (bajo 44) | — | ✖ evitable: Enter ya busca | — |
| 11 | Elegir | candidato 358×44 | «Galleta de prueba con chispas 30 g · PRB-011» | ✔ | — |
| 12 | Teclear cantidad | campo; foco ya puesto | «¿Cuántas hay en BA091?» · «Anotar» | ✔ | **Sin unidad**: «¿Cuántas hay?» — piezas, paquetes o cajas, no lo dice (ver §3, R9.3) |
| 13 | Anotar | «Anotar» **358×35**, pintado como texto | — | ⚠ el botón grande y naranja de abajo es «Terminé el barrido» | — |
| 14 | Cambiar de nivel | «BA093» 68×44 | renglón «BA091 · Galleta… · 6» con «✕» **30×22** | ✔ | La cantidad anotada no dice unidad |
| 15 | Escanear (el lector teclea + Enter) | buscador: **el foco NO estaba en el campo** — quedó en el botón del nivel; hubo que tocarlo | — | ✖ un toque extra cada cambio de nivel; con lector, el escaneo se pierde | — |
| 16 | Teclear cantidad del código | campo; el código eligió solo | «Chicle de prueba menta 10 piezas» | ✔ | — |
| 17 | Terminar | «Terminé el barrido» 358×48 | dos renglones; el 2.º termina a 33 px de la barra pegada | ✔ | Con un 3.er renglón, lo último anotado cae **bajo** la barra pegada (geometría, NO MEDIDO con 3+) |
| 18–19 | Dirigido sin «dónde», sin red | campo; «Listo» | «No se sabe dónde se anotó: búscalo en toda la sucursal.» · «¿Cuántas PAQ hay?» | ✔ | Claro |
| 20 | Reintentar | «Listo» | «Sin conexión. Lo que escribiste sigue aquí: vuelve a intentar.» (el 3 sigue en el campo) | ✔ | Verdad |
| 21 | — (el motor canceló la tarea) | buscador | «Esa tarea ya no hacía falta. Va la siguiente.» + llegó otro barrido | ✔ 0 toques: se retira sola | Claro |
| 22–23 | Buscar por nombre, elegir, anotar | candidato; «Anotar» | — | ✔ | — |
| 24 | **Soltar** (con 1 renglón anotado) | «Soltar» **358×28 a 4 px** del botón principal | — | ⚠ **sin confirmación** | — |
| 25 | Pedir otro | «Pedir un recuento» 358×48 | «**Esa tarea ya no hacía falta. Va la siguiente.**» (del paso 21, **rancio**) · «Soltaste la tarea: volvió a la fila. Si pides otra en seguida, puede tocarte la misma.» | ✖ | **Falso**: dice «Va la siguiente» y no viene nada: hay que tocar |
| 26 | Terminar el barrido que volvió | «Terminé el barrido» | volvió **el mismo barrido, con la lista vacía**: el renglón anotado se perdió | — | — |
| 27 | Confirmar que no vio nada | «Confirmo: no vi nada» | «No anotaste nada. Toca otra vez para confirmar que no viste ningún producto.» | ✔ el doble toque protege | Claro |
| 28 | Sin tareas | «Buscar otra vez» | «**Quedan 2 recuento(s) y ninguno puede ser tuyo (1: el tercer conteo lo hace un supervisor del folio; 1: viste el teórico de ese producto: ya no puedes recontarlo (regla 6)).**» | ✖ sondeo a mano | Jerga («teórico», «regla 6»), conteo de tareas de otros, y «viste el teórico» a quien nunca lo vio. Nada de eso lo puede usar el recontador |
| 29 | Reintentar sin red | «Buscar otra vez» | el motivo de antes + «Sin conexión. Lo que escribiste sigue aquí: vuelve a intentar.» | ✔ | **Falso**: no había nada escrito |
| 30 | Salir | «Salir» **62×28** | «No hay recuentos pendientes por ahora.» | ✔ | Claro |

Todo el recorrido: el marco de la suite **sigue puesto** — campana (30×44), avatar, migas «Almacén / Recuento»
(«Almacén» 46×16) y la barra inferior «Más» —, 5 controles ajenos a la tarea en cada paso y unos 150 px de pantalla.

### 2b. Supervisor del folio, tercer conteo (`s2-recontar-supervisor/01–03`)

| Paso | Toca | Texto | Juicio |
|---|---|---|---|
| 01 | botón de folio, pintado como texto plano (sin borde) | «¿En qué folio recuentas?» · «INV-PRUEBA-0213 · Sucursal de prueba» · «INV-PRUEBA-0214 · Sucursal de prueba» | El selector **no dice cuál es de prueba** (la cabecera sí, después de elegir) ni con qué papel. Los botones no parecen botones. La barra inferior le ofrece «Inventario · Ubicaciones · Conteo · Más» |
| 02 | campo; foco ya puesto | «TERCER CONTEO» · «Gomita de prueba enchilada» · «Se anotó en: BA02. Un barrido lo vio en: BA08» · «¿Cuántas PZA hay?» | Ciego: ningún número. ✔ |
| 03 | — | «No hay recuentos pendientes por ahora.» | ✔ |

### 2c. Entrada (`s2-recontar-entrada/01–02`)

| Paso | Texto | Juicio |
|---|---|---|
| 01 | «No se pudieron leer tus folios» · «Sin conexión. Lo que escribiste sigue aquí: vuelve a intentar.» · «Reintentar» | **Falso**: no escribió nada todavía |
| 02 | «No tienes folios 13+13 para recontar.» · «Si ya abrieron uno, pídele a quien arma el equipo que te agregue como recontador.» | Verdad; «13+13» es jerga para gente de fuera |

### 2d. Teclado abierto, 390 × 490 (`s2-recontar-teclado/01–06`)

| Paso | Lo medido | Juicio |
|---|---|---|
| 01 | Con el foco en la cantidad, el **nombre del producto queda tapado por la barra superior fija**; a la vista sólo la clave «PRB-008-LARGO», el «dónde», la pregunta y «Listo» | La persona teclea el número **sin ver de qué producto**. El marco (≈ 88 px arriba + 60 abajo) se come casi un tercio de la vista |
| 02 | «Listo» 358×48 a y=337: a la vista | ✔ |
| 03 | Barrido: nivel, producto elegido, campo, «Anotar» (358×35, texto) y «Terminé el barrido» (naranja) **juntos** en la vista | ⚠ el botón fuerte está pegado debajo del débil |
| 05 | Eligió otro producto, tecleó 3 y tocó **«Terminé el barrido»** | **El barrido se envió sin ese renglón** (`vistos` con 1 de 2) y **nadie lo avisó** |

## 3. Veredictos por apartado

Criterio de 🔴 aplicado: lo que la ficha manda (afirma algo falso, rompe la ceguera, esconde lo que define el estado,
pierde o duplica trabajo). Un texto falso que **no cambia lo que la persona hace** baja a 🟠.

| Apartado | Veredicto | Sev. | Por qué (evidencia) | Propuesta literal |
|---|---|---|---|---|
| **R9 barrido · «Terminé el barrido» con un producto elegido y su cantidad tecleada sin anotar** | REESCRIBIR (comportamiento) | 🔴 | **Pierde trabajo**, medido: teclado 05 — el barrido se cierra con lo anotado y el renglón en curso se tira sin aviso. «Anotar» se pinta como texto (358×35) y «Terminé el barrido» es el botón naranja justo debajo | Si hay producto elegido con cantidad válida, «Terminé el barrido» **lo anota primero** y después envía. Si la cantidad no es válida: no envía y dice «Te falta anotar {producto}: escribe cuántas hay o toca Cambiar.» |
| **R11 «Soltar»** | MOVER + REESCRIBIR | 🔴 | **Pierde trabajo**, medido: pasos 24–26 — con un renglón anotado, «Soltar» (358×**28**, a **4 px** del botón principal) devuelve la tarea **sin preguntar**, y al volver la lista está vacía | Sacarlo de la barra del pulgar: a la cabecera, como «Dejar esta tarea», 44 px. Si hay algo tecleado o anotado, pedir confirmación: «¿Dejar esta tarea? Se pierde lo que anotaste (N productos).» · «Sí, dejarla» / «Seguir» |
| **R5 aviso de tarea retirada, rancio después de soltar** | REESCRIBIR (comportamiento) | 🔴 | **Afirma algo falso que cambia lo que hace**: paso 25 — «Esa tarea ya no hacía falta. Va la siguiente.» sigue en pantalla después de «Soltar», y no viene nada: la persona espera. `soltar()` no limpia `retirada` (ni `hecho`). Baja frecuencia, arreglo de una línea | `soltar()` limpia `retirada` y `hecho` al terminar bien |
| **R8 / R9.3 / R9.4 la unidad del barrido** | DERIVAR | 🔴 | **Esconde lo que define el dato**: «¿Cuántas hay en BA091?» y el renglón «6» no dicen la unidad; el servidor guarda ese número **tal cual** como hallazgo en la unidad nativa (`recuento13.service.ts`, sin conversión), y el buscador **ya trae** `presentaciones[].es_nativa`. Contar piezas de un producto que Kepler lleva en cajas mete un hallazgo inflado por el factor. Es la clase de defecto de ADR-051 | «¿Cuántas **piezas** hay en BA091?» con la nativa de `presentaciones`; renglón «BA091 · Galleta… · 6 piezas». Sin nativa: el aviso de R7 («No se pudo leer la unidad…») |
| R7/R8 la unidad cruda («PZA», «CJA», «PAQ») | REESCRIBIR / DERIVAR | 🟠 | Pasos 01, 03, 18: «¿Cuántas PZA hay?», «¿Cuántas CJA encontraste?». Es la clave de Kepler, no una palabra. La traducción ya existe en tres lugares de `apps/view` (`PZA: ['pieza','piezas']`): va a `libs/` (ADR-056) | «¿Cuántas piezas hay?» · «¿Cuántas cajas encontraste?» · «¿Cuántos paquetes hay?» |
| Marco de la suite (campana, avatar, migas, barra inferior) | QUITAR | 🟠 | Todo el recorrido: 5 controles ajenos y ≈ 150 px. A 390×490 tapa el nombre del producto (teclado 01). Es **el mismo defecto que `[ICR.M22]` arregló en «Contar»** («está viendo demasiada información»): «Contar» llama `CountFocusService.entrar()`; «Recontar» no | Llamar `entrar()` al iniciar y `salir()` al destruir, como «Contar» |
| R7 instrucción («Cuenta TODO…» / «sólo en este nivel») | MOVER (subir de peso) | 🟠 | Es lo que decide qué número es el correcto (todo el producto en la sucursal vs. sólo el nivel) y es el texto más tenue de la tarjeta (13 px, gris, debajo del «dónde») | Justo bajo el nombre, 14 px, en negro: «Cuenta TODO este producto, en toda la sucursal.» / «Cuenta este producto **sólo en el nivel BA053**.» |
| R12.2 motivo de «sin tareas» con rechazos | REESCRIBIR | 🟠 | Paso 28. **Confirma EA-C10.** Jerga («teórico», «regla 6», «el motor ya no la pide»), cuenta tareas **de otros** (la espec. lo lista en «Qué no ve») y le dice «viste el teórico» a quien nunca pudo verlo. Además, «el tercer conteo lo hace un supervisor» justo después de su recuento le deja saber que **no coincidió** — la espec. también lista «si coincidió» en «Qué no ve». No revela ninguna cantidad, por eso 🟠 y no 🔴; **si Edgar lee «si coincidió» como parte de la ceguera, sube a 🔴** | Al recontador: «Por ahora no hay recuentos para ti. Te avisamos aquí cuando haya.» Los motivos con su conteo, al panel del supervisor |
| R13 «Buscar otra vez» | DERIVAR | 🟠 | El recontador ocioso sondea a mano; las tareas nacen cuando cierran anaqueles, sin aviso | Volver a pedir sola cada 30–60 s mientras no hay tarea; el botón queda para forzarlo |
| R6 aviso del motor `NO_MEDIDO` | MOVER | 🟠 | Paso 09: «…no alcanzó a repartir lo que sigue. Avísale a tu supervisor.» con la siguiente tarea ya en pantalla, y queda puesto toda esa tarea. El servidor lo reintenta solo en la siguiente acción; la persona no puede hacer nada | Al panel del supervisor (ya muestra el estado del motor). En «Recontar», nada |
| R9.2 foco tras cambiar de nivel | REESCRIBIR (comportamiento) | 🟠 | Paso 15: el foco se queda en el botón del nivel; lo que teclea un lector se pierde y hay que tocar el campo | Al elegir nivel, el foco vuelve al buscador |
| R9.2 sin cámara | DERIVAR | 🟠 | El 97 % usa teléfono; «Contar» escanea con la cámara (`lector-camara.util`), «Recontar» sólo con lector externo o tecleando el nombre | Botón «Escanear» con el mismo lector de «Contar» |
| R3 selector de folio | REESCRIBIR | 🟠 | 2b-01: no dice cuál es **de prueba**; los botones se pintan como texto plano. Hoy hay simulacro y mañana el real: si el folio del simulacro sigue abierto el 8, se puede recontar en el equivocado (**sube a 🔴 en ese caso — cerrar el folio del simulacro hoy lo evita**) | «INV-… · Sucursal · **PRUEBA**», con borde de botón; el real primero |
| Controles bajo 44 px | REESCRIBIR | 🟠 | «Buscar» 358×28, «Anotar» 358×35, «Cambiar» 59×28, «Quitar» **30×22** (sin deshacer), «Salir» 62×28, «Soltar» 358×28. La espec. pide 44 | 44 px de alto; «Anotar» como botón secundario con borde |
| R9.4 lista de lo anotado | MOVER | 🟠 | Paso 17: crece hacia la barra pegada; desde el 3.er renglón lo último anotado queda debajo (geometría; NO MEDIDO con 3+) | Lo último anotado arriba de la lista |
| R2.2 / R10 / R12.3 «Sin conexión. Lo que escribiste sigue aquí…» al leer folios o al pedir | REESCRIBIR | 🟠 | 2c-01 y paso 29: no había nada escrito. Falso, pero no cambia lo que hace (reintenta igual) | Al leer y al pedir: «Sin conexión. Vuelve a intentar.» (el texto actual se queda para «Listo», donde es verdad) |
| R1 / Salir sin confirmación | REESCRIBIR | 🟠 | Salir con un barrido a medias tira lo anotado (nivel C; no caminado) | Misma confirmación que «Dejar esta tarea» si hay algo anotado |
| R4 «Listo: {tipo}.» | REESCRIBIR | 🟡 | Dice el tipo («Recuento del producto»), no qué se guardó. Es su propio número: no rompe la ceguera | «Guardado: Chocolate de prueba 20 g · 12 piezas.» |
| R7 «dónde» | REESCRIBIR | 🟡 | «Se anotó en: BA03 · BA07. Un barrido lo vio en: BA12» — de dónde viene cada código no le sirve | «Búscalo primero en: BA03 · BA07 · BA12.» |
| R1 píldora «Leído ahora» | QUITAR | 🟡 | No le dice nada a quien recuenta; la tarea siempre viene recién leída | — |
| R2.3 vacío | REESCRIBIR | 🟡 | «13+13» y «quien arma el equipo» son jerga para gente de fuera | «No estás en ningún inventario para recontar. Pídele a tu supervisor que te agregue.» |
| R7 tarjeta (tipo, nombre, clave), R8 campo, R10 errores al teclear, barrido «Confirmo: no vi nada», R5 al cancelar | CONSERVAR | — | Ciegos (ningún número de nadie, pasos 01–30), el error se dice al teclear, el doble toque protege, la tarea cancelada se retira sola, lo escrito sobrevive a la red | — |

**EA-C10 — confirmado en nivel A** (paso 28): la pantalla no tiene ayuda y pinta tal cual «teórico» y «regla 6»
(«regla 5» sale sólo a quien contó: rara aquí, porque nadie es contador y recontador a la vez). 🟠, como se propuso.

**Ceguera (pregunta 6): intacta en todo lo caminado.** Ninguna pantalla mostró una cantidad de nadie, Kepler ni el
primer conteo. La única fuga es de **resultado**, no de cantidad (R12.2, arriba).

## 4. Clics de la tarea básica

Recibir un dirigido, ir, contar, anotar y pedir el siguiente:

| | Hoy (medido en Chromium) | Lo mínimo |
|---|---|---|
| Entrar | 1 toque en «Mi trabajo» (S5, no medido aquí) + 0 con un solo folio (+1 con dos) | 1 |
| Por cada dirigido | teclear + **1** toque («Listo», o Enter del teclado). La siguiente llega en la misma respuesta: **0** | teclear + 1 |
| Abrir el teclado | 0 en Chromium (el campo recibe el foco solo). En un teléfono real **NO MEDIDO**: iOS no abre el teclado con un foco que llega después de una respuesta, así que puede ser **+1 por tarea** | 0 |
| Sin tareas | 1 toque por cada vez que pregunta | 0 (que pregunte sola) |
| Barrido, por producto | con lector: escanear + teclear + Enter = 0 toques; **+2 al cambiar de nivel** (nivel + volver a tocar el campo). Sin lector (el caso del teléfono): teclear nombre + Enter + elegir (1) + teclear + Enter = 1 | 1 por nivel; con cámara, 1 por producto |

El dirigido ya está en el mínimo. Lo que cuesta no son los clics: son la unidad, el marco y las dos formas de perder
trabajo del barrido.

## 5. Lo NO MEDIDO

- **Con gente (A+): nada.** Si entienden «PZA», si leen la instrucción, si tocan «Soltar» por error: es el simulacro.
- **Teclado real:** si el foco programático abre el teclado en Android e iOS; cuánto mide de verdad (se simuló con
  390 × 490); si la barra inferior de la suite sube con el teclado o queda debajo.
- **Oclusión:** el instrumento (`Recorrido`) cuenta como visible un texto tapado por la barra superior fija (teclado
  01: el nombre «en y=15» está debajo de la barra). Lo tapado se afirma por la **captura**, no por `pasos.md`.
- **El nivel declarado vacío** (tarea sin producto, «¿Cuántas piezas hay en el nivel? (0 si está vacío)»): no caminado;
  qué significan «piezas» de varios productos, sin medir.
- **La lista del barrido con 3 o más renglones**, nombres de 2 líneas en los candidatos, cantidades de 6 dígitos.
- **Modo oscuro** y contraste de lo pintado.
- **Un 403 real**, un guard real, el tiempo de respuesta del servidor bajo carga: la API es simulada.
- **El «motivo» con `NO_ES_RECONTADOR`** que vería un supervisor cuando sólo quedan tareas de recontador: por código,
  no caminado.
- **Qué unidad nativa tienen los productos del folio** (¿cuántos no son pieza?): define cuánto pesa el 🔴 de la unidad
  del barrido; se mide en el ODS, no aquí.
