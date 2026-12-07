# S3 · El panel del supervisor del 13+13 — ficha EA

> Fase EA, frente 1 ([plan](../FASE_EA_EVALUACION_POR_APARTADO.md)). Superficie S3: `/almacen/inventory/sessions/:id/trece`
> (`comercial-inventory-trece.component.ts`, `trece-panel.logic.ts`). Inventario de apartados:
> [`S2_S3_RECONTAR_Y_PANEL.md` §2](../FASE_EA_INVENTARIO/S2_S3_RECONTAR_Y_PANEL.md).
>
> **Evidencia: nivel A** (pantalla viva, sin gente), medida el 2026-12-07 sobre el **bundle público de producción** con la
> API simulada, en un teléfono **390 × 844 táctil**. Recorrido: [`e2e/inventario-fisico/ea-recorrido-s3-panel.e2e.ts`](../../../../e2e/inventario-fisico/ea-recorrido-s3-panel.e2e.ts),
> 9 momentos, 9 en verde, sin errores de la página. Capturas y `pasos.md` en `e2e/inventario-fisico/.resultados/ea/s3-panel/<momento>/`
> (no se versionan; otra corrida de la suite limpia `.resultados/`: con `EA_COPIA=<carpeta>` el recorrido se copia aparte).
>
> ```
> npx playwright test -c e2e/inventario-fisico/playwright.config.ts ea-recorrido-s3 --output <carpeta-propia>
> ```
>
> ⚠️ **Lo que el instrumento no veía y se le agregó.** `Recorrido.antes()` cuenta como «primera vista» todo lo que cae
> dentro de los 844 px. Pero la barra de abajo de la suite (Inventario · Ubicaciones · Conteo · Más) **tapa desde
> y = 783**: un botón a y = 767 sale «en la primera vista» y está debajo de la barra (medido: «Ver su teórico», M2).
> El recorrido de S3 mide esa raya y baja cuando el objetivo queda debajo. **La primera vista útil del panel es de 56 a 783 px.**
>
> Los nombres de personas, códigos de anaquel, folio y cifras de los estados son **inventados**.

---

## 1. Análisis de la tarea

**Lo que el supervisor tiene que lograr en el día:** que el acta llegue a sus cinco condiciones cumplidas y medidas, y
llevarla a firmar. La firma **no está en la Suite**. Él no reparte (reparte el sistema) y no ve cantidades, teórico ni
diferencias.

**Lo que hace con las manos, y cuándo** (de la especificación §2–§3 y del protocolo O13):

| Decisión | Cuándo | Qué necesita ver para tomarla |
|---|---|---|
| Ir con una persona cuyo **anaquel** lleva mucho sin avance; si se fue, **soltar el anaquel** | Toda la mañana, «cada hora en punto» | Qué anaquel, quién, **desde cuándo lo tiene** y desde cuándo no captura |
| Ir con quien tiene una **tarea de recuento** tomada hace más de 15 min; si se fue, **soltarla** | Desde que cierran los primeros anaqueles | Quién, qué tipo, hace cuánto; el botón |
| **Hacer un tercer conteo** (lo único que cuenta él) | Cuando el recuento dirigido no coincide con nadie | Que hay uno, y un botón |
| Avisar al capitán de **escalados** (alto temprano: 4 de los primeros 5) | Al salir los veredictos de muestra | Cuántos contadores van escalados |
| Avisar a Sistemas | Motor «no al día», inconsistencias, la red | Que algo no cuadra y a quién llamar |
| **Llevar el acta a firmar** | Al final | Que cumple, y qué sigue |

**Lo que debe ver primero:** una frase con **qué detiene el acta** y, debajo, **qué hace él ahora** (una acción, con su
botón si la hay). **Lo que no debe ver:** cantidades, teórico, diferencias, primer conteo; tampoco caminos de un toque
hacia pantallas que los muestran.

**Los momentos, y lo que el panel contesta hoy** (px medidos desde arriba de la pantalla; la barra tapa desde 783):

| Momento | Qué detiene el acta | Qué hace él | Lo que el panel contesta hoy |
|---|---|---|---|
| M1 · al arrancar (12 abiertos, 3 tomados) | Los anaqueles abiertos | Nada: esperar y mirar quién lleva mucho | «Falta: Todos los anaqueles cerrados» a **y = 363**, 0 toques. **Qué hacer: no lo dice** |
| M2 · media mañana | Anaqueles abiertos (y detrás, recuentos y muestras) | Tercer conteo; soltar una tarea de 32 min; ir con quien lleva 27 min sin capturar | Veredicto a y = 363; «Hacer un tercer conteo» a **y = 424** (0 toques). «Soltar» a **y = 867, bajo la barra** (bajar 1 vez + 1 toque). El anaquel callado, **a dos pantallas** (≈ y 1990) y **sin control** para soltarlo |
| M3 · todo cerrado, con inconsistencias | Recuentos y búsquedas pendientes; **y la exactitud bajo la meta** | Esperar a los recontadores; avisar a Sistemas de lo que el motor no reconstruye | Veredicto a y = 363: «2 tareas pendientes, 1 productos en espera». **La exactitud que tampoco cumple no sale arriba** (sólo en «El acta», debajo de ≈ y 1000). Inconsistencias a **y = 1858** + 1 toque, con identificadores internos |
| M4 · motor no al día | Lo mismo que M2, con duda | Actualizar; si sigue, avisar a Sistemas | Aviso a **y = 497**: «NO MEDIDO: el motor no está al día (faltan 3 tareas, sobran 1)…». **No dice a quién avisar** |
| M5 · alto temprano | Anaqueles; 4 escalados | Seguir con los recuentos (no se pausan); el capitán repasa errores | Pausa a **y = 346**, veredicto a y = 489. **El botón del tercer conteo desaparece** aunque hay uno sin tomar. Los escalados, **a y = 1341**, en gris de 13 px |
| M6 · todo cumple | Nada | Llevar el acta a firmar | «El acta cumple sus 5 condiciones.» a y = 363 y «La firma del acta 13+13 todavía no está en la Suite.» a y = 391. **No dice qué hacer** |
| M7 · sin red | — | Reintentar; seguir con lo último leído | Al abrir: error a ≈ y 290 con «Reintentar». En una **relectura** que falla (cada minuto sola): **el panel entero se reemplaza por el error** |
| M8 · 403 | — | Pedir que lo agreguen | «No tienes permiso para supervisar este folio.» con «Reintentar», que no lo arregla |
| M9 · el capitán (no es supervisor del folio) | Igual que M2 | Mirar; él no suelta | Ve «Tomadas hace más de 15 minutos» **sin «Soltar» y sin decir por qué** |

---

## 2. El recorrido, paso a paso

Captura = `<momento>/NN.png`. «1ª vista» = se ve sin bajar y no queda bajo la barra.

| # | Qué quiere | Qué toca (rótulo · tamaño · ¿1ª vista?) | Texto literal que aparece | Juicio |
|---|---|---|---|---|
| M1·1 | Saber qué detiene el acta | — | «Falta: Todos los anaqueles cerrados» (16 px/700) · «abiertos (12): BA01, BA02, BA03, BA04, BA05, BA06 y 6 más» (14 px) | Verdad. Se lee por código (EA-C2 visto en pantalla). «Falta: Todos los anaqueles cerrados» se lee al revés («faltan todos»): la frase es el **nombre** de la condición pegado a «Falta:». En rojo a primera hora, cuando es lo normal. Arriba de él, 363 px de marco |
| M1·2 | ¿Es de ahora? | «Actualizar» · 93×44 · sí (y = 269) | «Leído ahora» (12 px) | Bien. «Leído» se entiende |
| M1·3 | Entender «NO MEDIDA» | `?` · 44×44 · sí | (cajón) | El botón es sólo un icono; su `pTooltip` no existe en el teléfono |
| M1·4 | Leer la ayuda | — | «nventario 13+13 — cómo leer el panel», «l 13+13 se cuenta…», «in tomar · tomada · hecha» | **El cajón mide 416 px en una pantalla de 390: arranca en x = −26 y corta la primera letra de cada renglón** (`m1-arranque/04.png`). La ayuda está bien escrita; la tapa el ancho |
| M2·1 | Hacer el tercer conteo | «Hacer un tercer conteo» · 190×44 · sí (y = 424) | — | Bien: único botón primario, en la 1ª vista. Pero está bajo «Falta: Todos los anaqueles cerrados»: la acción no es la que resuelve lo que dice la frase de arriba. No se tocó (sale a S2) |
| M2·2 | Soltar la tarea de quien se fue | «Soltar» (aria «Soltar la tarea de Carla Recontadora») · 51×44 · **no** (y = 867) | «Tomadas hace más de 15 minutos» (13 px gris) · «Carla Recontadora · Recuentos dirigidos · hace 32 min» | Lo atorado, que es lo que él puede destrabar, está debajo de la tira, de «Lo que espera» y de cuatro renglones. «Recuentos dirigidos» en plural para **una** tarea. El botón cambia de lugar: en un renglón largo cae abajo a la izquierda, en uno corto a la derecha (`03.png`). Sin confirmación |
| M2·4 | Ver que se soltó | — | Toast «No se soltó» / texto del servidor | Camino de **falla** (el servidor falso bloquea el POST). El de éxito, «Tarea soltada / La tarea de {quien} vuelve a estar libre.», es nivel C |
| M2·5–7 | Soltar el anaquel callado (lo pide el protocolo) | Título «Anaqueles» · **no** (y = 1505) | «2 sin tomar · 3 contándose · 7 cerrados» · «BA09 · Fito Contador · última captura hace 27 min» (13 px, gris tenue) · «BA10 · Beto Contador · sin capturas» | **No hay control para soltarlo.** El dato que decide («desde cuándo lo tiene») no se pinta: «sin capturas» es igual para quien lo tomó hace 2 min y para quien lo tomó hace una hora, **y esos van al final** del orden |
| M2·8–10 | Ver el teórico de un producto | resumen «Ver el teórico de un producto» · 358×44; campo «Producto» · 205×**38** · no (y = 850) | «Queda registrado que lo viste, y ya no podrás recontar ese producto: su tercer conteo lo hará otro supervisor.» | Aviso antes: bien. **En la misma captura `10.png` se lee «Supervisores · 1»: «lo hará otro supervisor» es falso** — no hay otro, y el tercer conteo sólo lo puede hacer un supervisor del folio (`modelo.ts`, `NO_ES_SUPERVISOR`) |
| M2·11 | Buscar | «Buscar» · 55×44 · sí | «MAZAPAN CHICO 30 PZ · 10234», «MAZAPAN GRANDE 16 PZ · 10235» | «10234» es la clave, sin rótulo. Escrito con `keyboard.type`; el teclado del teléfono no se simula |
| M2·12–13 | Ver su teórico | «Ver su teórico» · 93×44 · **bajo la barra** (y = 767) | — | Un toque, **sin confirmación**, en un botón gris junto a otro igual en el renglón de abajo: es el único toque irreversible de la pantalla |
| M2·14 | — | — | Toast «No se mostró el teórico» | Camino de falla (POST bloqueado). El teórico pintado (P13.4) no se vio |
| M3·1 | Qué detiene ahora | — | «Falta: Recuentos, búsquedas y terceros conteos resueltos» · «2 tareas pendientes, 1 productos en espera» | Verdad, pero «productos en espera» no está en la ayuda, «1 productos», y la exactitud que **también** falta no aparece hasta «El acta». No dice quién hace las búsquedas (los recontadores, no él) |
| M3·2–3 | Entender lo que el motor no reconstruyó | resumen «Lo que el motor no pudo reconstruir · 6» · 358×44 · no (y = 1858) | «NIVEL_DESCONOCIDO · 00000104-0000-4000-8000-…-00000904-…: fuera del croquis» · «captura 00007002-… sin equivalencia a la unidad de Kepler: entra con el número tal como se tecleó» | **Identificadores internos y un código en mayúsculas**: lo mismo que EA-C2 arregló en el acta, aquí sigue (los textos salen de `entradas-de-la-base.ts` y `modelo.ts` con ids). No dice qué hacer |
| M4·1 | ¿Le creo a lo que veo? | — | «NO MEDIDO: el motor no está al día (faltan 3 tareas, sobran 1). Lo que se ve abajo puede no estar completo.» | Honesto. «motor», «faltan tareas, sobran 1» es lenguaje de quien lo programó. No dice qué hacer ni a quién llamar |
| M4·3–4 | Ver anaqueles con el tablero caído | «Actualizar» | Tira: «— ANAQUELES CERRADOS · NO MEDIDO» · sección: «NO MEDIDO: no se pudo leer el tablero de anaqueles.» | Bien: no se pinta «0 de 0». El motivo del chip vive en un `title` que el teléfono no muestra; la sección sí lo dice |
| M5·1 | Hay pausa: ¿qué hago? | — | «Conteo en pausa hasta las HH:mm: Alto temprano (D-F10): 4 de los primeros 5 contadores escalaron. Se repasan los 3 errores más frecuentes..» | «D-F10» es un código de decisión del documento; **punto doble** al final. «Conteo en pausa» dice más de lo que es: el servidor sólo frena la **entrega de anaqueles** (`pausa13`, cola de anaqueles); la especificación (§2 paso 7) dice «los recuentos no se pausan». **Y el botón del tercer conteo desaparece** (`puedeTercerConteo` exige `!pausa`) mientras la tira sigue diciendo «1 terceros conteos sin tomar» en naranja |
| M5·2–3 | Ver a los escalados | título «Personas» · no (y = 1341) | «Ana Contadora · contando» / «muestra ronda 2: Escalado (2 con error)» (13 px gris) ×4 | La decisión del alto temprano se toma contando renglones grises a pantalla y media |
| M6·1 | Todo cumple: ¿y ahora? | — | «El acta cumple sus 5 condiciones.» · «La firma del acta 13+13 todavía no está en la Suite.» | Verdad. No dice el siguiente paso |
| M6·2–3 | Confirmar las cinco | título «El acta» · y = 800, **bajo la barra** | «CUMPLE · Todos los anaqueles cerrados · todos cerrados» … | Bien: cada condición dice su estado en palabras |
| M7·1 | Abrir sin red | «Reintentar» · 94×44 · sí | «No se pudo leer el 13+13» · «Sin conexión. Lo que escribiste sigue aquí: vuelve a intentar.» | **«Lo que escribiste sigue aquí» es falso en esta pantalla**: el texto se lo presta «Recontar» (`textoDeError`); aquí no escribió nada |
| M7·3–4 | Se cae la red y relee | «Actualizar» | (todo el contenido) → la misma tarjeta de error | **La relectura que falla borra el veredicto ya leído**: queda el error y «Leído ahora». Con el wifi del piso y la relectura sola cada minuto, el panel parpadea a rojo sin que nadie toque nada |
| M8·1 | — | — | «No se pudo leer el 13+13» · «No tienes permiso para supervisar este folio.» · «Reintentar» | El texto es verdad; «Reintentar» no arregla un permiso. No dice a quién pedirlo |
| M9·1–2 | El capitán mira | «Detalle del folio» · 91×**20** | «Tomadas hace más de 15 minutos» sin «Soltar» | Correcto que no suelte (el servidor sólo deja al dueño y al supervisor del folio), pero la pantalla no dice por qué falta el botón |

**Medidas que valen para todos los momentos** (`pasos.md`, paso 1):

- **Jerarquía invertida.** El título de la página pesa 20 px/700; las cifras de la tira, 18 px; los títulos de sección,
  18 px; **el veredicto —lo primario— 16 px/700**, y su detalle 14 px. La pausa, 16 px/400.
- **El marco se come 363 px de 783 útiles** (EA-C11, confirmado): barra de la suite 0–56, migas 56–88, pestañas de la
  sección (Programa · Folios · Diferencias · Exactitud) 98–150, «← Folios» 187, título 211, sucursal 237, fila de
  acciones 269–313, raya 322.
- **14–15 controles a la vista** en la primera pantalla; 4 bajo 44 px: «Notificaciones» 30×44, menú de usuario 42×44,
  migas «Almacén» 46×16, «← Folios» 52×17 (y «Detalle del folio» 91×20 para el capitán).
- **Regiones vivas:** sólo la pausa (`alert`), el aviso del motor y el del tablero (`status`) y los toasts. El veredicto,
  que cambia con la relectura de cada minuto, no se anuncia (EA-C7).
- **El mismo hecho, cuatro veces** (EA-C7 confirmado): «anaqueles cerrados» en la tira («7 de 12»), en «Anaqueles»
  («2 sin tomar · 3 contándose · 7 cerrados»), en la condición 1 y en el veredicto. «Tareas que esperan · 15» y
  «Lo que espera · 15», uno debajo del otro.

---

## 3. Veredictos por apartado

| Apartado | Veredicto | Sev. | Por qué y texto nuevo |
|---|---|---|---|
| **P13 · «Ver el teórico de un producto»** — el aviso | **REESCRIBIR**, condicionado al número de supervisores | 🔴 | **Afirma algo falso** con un solo supervisor (`m2-media-manana/10.png`: el aviso y «Supervisores · 1» en la misma pantalla), y lo que esconde detiene el acta: si el único supervisor ve el teórico, el tercer conteo de ese producto no lo puede tomar nadie y la condición 2 no cierra. Con 1: «Si lo ves, **nadie** podrá hacer el tercer conteo de este producto: eres el único supervisor del folio y el acta no podrá cerrar sin otro.» Con 2 o más: «Queda registrado que lo viste. Ya no podrás recontar este producto; su tercer conteo lo hará otro supervisor del folio.» |
| P13 · «Ver su teórico» | **PARTIR**: primer toque abre la confirmación en el mismo renglón («Ver el teórico de MAZAPAN CHICO 30 PZ y perder su recuento» · «Cancelar») | 🟠 | Único toque irreversible de la pantalla, sin confirmación, gris, al lado de otro igual y debajo de la barra (y = 767) |
| P13 · el desplegable entero | **DECISIÓN del PM** (no la toma esta ficha) | 🟠 | El protocolo O13 dice: «Quien hace tercer conteo necesita ver la existencia de un producto → Nadie». El panel se lo ofrece al supervisor, que es quien hace el tercer conteo. O se quita para el supervisor del folio mientras se cuenta, o el protocolo dice cuándo se usa |
| **P4 · Pausa** | **REESCRIBIR** | 🟠 | «Entrega de anaqueles en pausa hasta las HH:mm. Los recuentos y el tercer conteo siguen.» y, debajo, el motivo sin código: «4 de los primeros 5 contadores salieron escalados: se repasan los 3 errores más frecuentes.» Quitar el punto que se añade cuando el motivo ya termina en punto |
| P5 · botón «Hacer un tercer conteo» en pausa | **DERIVAR**: que no dependa de la pausa | 🟠 | La especificación (§2 paso 7) dice «los recuentos no se pausan» y el servidor no frena el recuento en pausa; el panel quita el botón y deja el «1 terceros conteos sin tomar» en naranja sin salida |
| **P5 · Veredicto del acta** | **CONSERVAR** el lugar · **REESCRIBIR** la frase · **DERIVAR** «qué hago» | 🟠 | Hoy es «Falta: {nombre de la condición}», que se lee al revés. Frase por condición: (1) «Faltan 5 anaqueles por cerrar» + «BA08, BA09, BA10, BA11, BA12»; (2) «Faltan 2 búsquedas y 1 producto por resolver»; (3) «La exactitud no llega al 95 %» / sin medir: «La exactitud todavía no se puede medir: faltan muestras por revisar»; (4) «Faltan los recuentos de 4 contadores escalados» / sin medir: «Falta el veredicto de la muestra de: …»; (5) «Falta el barrido: 0 de 1». Debajo, **una línea de qué hacer**, derivada del estado: «Nada que hacer por ahora: los anaqueles se están contando» · «Te toca un tercer conteo» (botón) · «Carla lleva 32 min con un recuento: ve con ella o suéltalo» · «Las búsquedas las hacen los recontadores» · «Avisa al capitán: 4 contadores escalados». Y si hay **más** de una condición que no cumple: «y 2 condiciones más» con liga al acta |
| P5 · cuando cumple | **REESCRIBIR** | 🟠 | «Lista para firmar. La firma no se hace en la Suite: avisa al capitán.» |
| **P2 · Encabezado** (y el marco de la suite) | **PARTIR** en una sola línea · **QUITAR** migas y pestañas en esta ruta, en el teléfono | 🟠 | EA-C11: ver §4. Pestañas: ver P0 |
| P0 · pestañas de la sección (Programa · Folios · Diferencias · Exactitud) | **QUITAR** para el supervisor del folio mientras se cuenta — **si se confirma**, sube a 🔴 | 🟠 (NO MEDIDO) | Están en la 1ª vista, a un toque. «Diferencias» y «Exactitud» no llevan folio en la dirección, y el guard **no se las niega** al supervisor del folio («sin folio en la URL no se le niega nada», `recuento13.it.spec.ts`). Si alguna le muestra Kepler o diferencias de productos de su folio, rompe la regla 6 **sin dejar huella**. No verificado |
| **P7 · Tira de cifras** | **QUITAR** (sus cifras se mudan a donde se actúa) | 🟠 | Repite P8, P11, P9 y el veredicto (EA-C7) y pesa 18 px, más que el veredicto. «Terceros conteos sin tomar» ya es el botón; «Tomadas hace más de 15 min» va en «Atiende ahora»; «Anaqueles cerrados» va en la frase de la condición 1 |
| **P8.3 · «Tomadas hace más de 15 minutos»** con «Soltar» | **MOVER** arriba, a un bloque «Atiende ahora» justo debajo del veredicto | 🟠 | Lo único que él destraba, a y = 867 (bajo la barra). «Soltar» siempre a la derecha, mismo lugar en cada renglón. El tipo en singular: «Carla Recontadora · un recuento dirigido · hace 32 min» |
| P8.3 visto por quien no es supervisor del folio | **REESCRIBIR**: una línea bajo el título | 🟡 | «Sólo el supervisor del folio puede soltarlas.» |
| P8.1 · «Lo que espera» por tipo | **CONSERVAR**, sin la cifra repetida del título | 🟡 | «1 sin tomar · 0 tomadas · 0 hechas» → concordancia («1 tomada»); en un nombre largo («Recuentos de escalados») el renglón se parte en dos |
| **P11 · Anaqueles** tomados | **REESCRIBIR** y ordenar por lo atorado · **falta un control** | 🟠 | El protocolo O13 le ordena «suelta el anaquel» y la pantalla no tiene cómo; la otra que lo hace (el panel de supervisión del detalle del folio) le está vedada al supervisor del folio. Que el renglón diga «BA09 · Fito Contador · lo tiene hace 55 min · sin capturar hace 27 min» con **«Soltar anaquel»**, y que los «sin capturas» se ordenen por cuánto llevan tomados, no al final. Si soltar un anaquel de otro le corresponde al supervisor del folio es una **decisión** (el servidor lo permite con `@ContadorPuede` + `ContarOAsignadoGuard`; que el supervisor pase ese segundo guard, NO MEDIDO) |
| **P10 · Personas**: los escalados | **DERIVAR** una línea al veredicto | 🟠 | La decisión del alto temprano (O13: «dos o más escalados») se toma hoy contando renglones grises a y = 1341. Con 2 o más: «4 contadores escalados: avisa al capitán (alto temprano).» «muestra ronda 2: En revisión» → «2ª muestra: se está recontando» |
| **P12 · «Lo que el motor no pudo reconstruir»** | **REESCRIBIR** con códigos de anaquel y nivel, y un destinatario | 🟠 | Identificadores internos y `NIVEL_DESCONOCIDO` en pantalla. El supervisor no puede hacer nada con eso: «6 capturas que el sistema no pudo acomodar (BA04, nivel 3 fuera del croquis…). Avisa a Sistemas.» |
| **P6 · Motor no al día** | **REESCRIBIR** | 🟡 | «El sistema va atrasado repartiendo tareas: lo de abajo puede estar incompleto. Toca «Actualizar»; si sigue igual, avisa a Sistemas.» |
| **P3.2 · Error en una relectura** | **DERIVAR**: conservar lo último leído con una franja arriba | 🟠 | Hoy el error **reemplaza** el panel leído (`m7-sin-red/04.png`). «Sin conexión. Lo de abajo es de las HH:mm.» y el resto igual |
| P3.2 · texto de error sin red | **REESCRIBIR** | 🟠 | «Lo que escribiste sigue aquí» es falso aquí. «Sin conexión. Toca «Reintentar» cuando vuelva la señal.» |
| P3.2 · 403 | **REESCRIBIR** y **QUITAR** «Reintentar» | 🟡 | «Este panel es del supervisor del folio. Si te toca supervisarlo, pide al capitán que te agregue.» |
| **P2.1 · Cajón de ayuda** (`app-context-help`, compartido) | **CONSERVAR** el texto; el ancho no pasa de la pantalla | 🟠 | 416 px en 390: corta la primera letra de cada renglón. Es el componente compartido: el defecto vale para toda la suite en teléfono |
| P9 · El acta | **CONSERVAR** | — | Cada condición dice su estado en palabras. Es terciaria y está donde le toca. «NO MEDIDA» → la ayuda lo define; para gente sin capacitación, «Aún no se puede medir» (🟡) |
| P1 · Toasts | **CONSERVAR** | 🟡 | Son la única región viva; pintan el mensaje del servidor tal cual (no medido con un 409 real) |
| P2 · «Leído ahora» y «Actualizar» | **CONSERVAR** | — | La edad del dato a la vista, como pide la especificación |

**Lo que no cambia:** la ceguera de lo pintado (ninguna cantidad en ningún momento recorrido, salvo el teórico pedido,
que no se llegó a pintar), los estados «NO MEDIDO» del tablero (no pintan «0 de 0»), y el acta por código y nombre
(EA-C2, visto en pantalla con estado simulado).

---

## 4. EA-C11 · el orden propuesto de la primera vista (390 × 844)

Hoy: el veredicto a **363**, la primera tarea que él puede destrabar a **867** (bajo la barra), el acta a ≈ 1000.

Propuesto, de arriba abajo, sólo en esta ruta y en pantalla angosta:

1. **La barra de la suite** (0–56), sin migas ni pestañas de sección. «← Folios» va en el encabezado.
2. **Encabezado en una línea** (≈ 44 px): «← INV-2026-00099 · PRUEBA» a la izquierda; «Actualizar» como icono de 44×44
   con su `aria-label`, y `?`, a la derecha. La sucursal y el estado del folio pasan a la ayuda o al detalle.
3. **La pausa**, si la hay, con el texto de P4.
4. **El veredicto**: la frase de §3 (P5) al tamaño mayor de la pantalla, su detalle, «Leído hace N min», la línea de
   qué hacer y **el** botón (tercer conteo) cuando aplique.
5. **«Atiende ahora»**: tareas tomadas hace más de 15 min con «Soltar», anaqueles tomados sin capturar con
   «Soltar anaquel», escalados. Sólo si hay algo; si no, no ocupa lugar.
6. «Lo que espera», «El acta», «Personas», «Anaqueles», los dos desplegables.

Con 1 y 2, el veredicto empezaría hacia y ≈ 110–130 (estimado, **NO MEDIDO** hasta construirlo) y «Atiende ahora»
cabría en la primera vista en M2. El criterio para medirlo: en M2, el veredicto y el primer «Soltar» arriba de y = 783
sin bajar.

---

## 5. Lo NO MEDIDO

- **Nada con gente** (nivel A+): el simulacro de hoy es quien dice si el supervisor lee el veredicto, si entiende «NO
  MEDIDA», si encuentra «Soltar».
- **Las escrituras**, por diseño del arnés: el éxito de «Soltar» (toast y relectura), **el teórico pintado** (P13.4:
  la cifra, su unidad, «Se soltaron N tareas tuyas…») y «Hacer un tercer conteo» → S2. Se vio sólo su camino de falla.
- **Si las pestañas «Diferencias» y «Exactitud» le muestran Kepler o diferencias de su folio** al supervisor del folio
  (P0): decide si P0 es 🔴.
- **Si el supervisor del folio pasa `ContarOAsignadoGuard` en `rack/release`** (P11): decide si «Soltar anaquel» es sólo
  pantalla o también servidor.
- **Las formas simuladas**: `Estado13`, el tablero y la búsqueda salen de los tipos del front; los textos de
  inconsistencias y `no_modelado`, de las plantillas del servidor leídas en el código. Un folio real puede traer otros.
- **La condición 4 al arrancar**: por el código (`modelo.ts` `acta()`), sin renglones contados nadie queda «sin
  veredicto» y la 4 sale **«Cumple»** desde el primer minuto. Simulado así en M1; no se capturó en pantalla (queda
  debajo de la 1ª vista).
- **La altura exacta de la exactitud** en «El acta» en M3 (se sabe que está debajo de ≈ y 1000).
- **El teclado del teléfono abierto** (390 × 490), el **modo oscuro**, el **contraste** de lo pintado y **cuánto dura un
  toast** antes de irse.
- **La relectura sola de cada minuto**: se simuló con «Actualizar»; no se esperó el minuto.
- **El dispositivo real** del supervisor y del capitán (teléfono o computadora): el plan lo tiene NO MEDIDO; aquí se
  midió el teléfono por el dato del PM.
- **Bundle contra disco**: se midió lo desplegado. Los textos vistos coinciden con la plantilla en disco para todo lo
  que se recorrió; lo que no se recorrió puede diferir.
