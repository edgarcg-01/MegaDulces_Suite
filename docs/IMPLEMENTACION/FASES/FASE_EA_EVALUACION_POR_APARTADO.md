# Fase EA — Evaluación por apartado: qué muestra cada interfaz, cómo y con qué jerarquía

```
OBJETIVO: que cada apartado de una pantalla se gane su lugar: dice la verdad, lo necesita quien la usa para
          decidir, y pesa lo que importa. Empieza por las pantallas del inventario 13+13.
MÉTRICA:  apartados con ficha y veredicto firmado
          · frente 1 (13+13): HOY 0 de 191 (2026-12-06) → META 191, y 0 hallazgos 🔴 abiertos sin aceptar
          · frente 2 (Ubicaciones): HOY 0 de 11 superficies vistas en un teléfono (2026-12-09)
            → META U1 y U2 con ficha y veredicto firmado, y 0 🔴 abiertos sin aceptar
CAPA TOPE: C3
ÁREA:      Plataforma (transversal); primer frente: Comercial · Inventario
DUEÑO:     Edgar firma los veredictos · Claude levanta, mide y propone   (⛔ a confirmar, D5)
ESTADO:    🔨 en curso. D1 firmada (b). Frente 1: espera D5 y las firmas de veredicto. Frente 2 (Ubicaciones)
           abierto por Edgar el 2026-12-09 («inicialo»); espera D11 (dueño y cierre), D12 y D13
```

Con qué se midió el «HOY»: inventario de apartados leído de la fuente, nivel C, el 2026-12-06. Los siete archivos
leídos son idénticos a los del commit que sirve producción (`a241da631`), comparados blob por blob. Un apartado es
una región con un solo propósito; los diálogos cuentan como apartados y sus regiones internas como sub-apartados.
Se cuentan los que **se ven en un folio 13+13** (191 de 277). Ninguna pantalla del 13+13 se ha visto viva.

---

## 1. En una pantalla

Pedido de Edgar, 2026-12-06: *«debemos ser muy críticos con lo que mostramos en la interfaz, cómo se muestra y
la jerarquía. Necesitamos toda una fase para evaluar apartado por apartado qué se muestra en las interfaces.»*

Lo que motiva el pedido, medido:

| Hecho | Dónde |
|---|---|
| Las cinco superficies del 13+13 están en producción desde el 2026-12-06 y **nadie las ha visto**. Todas sus pruebas son de lógica o de pantalla montada con datos falsos | Especificación 13+13, §10 «O6 · Las pantallas (C3) — hechas» |
| Las compuertas miden **presencia de piezas**, no que un rótulo diga la verdad ni que lo primario pese más. Ya pasó en esta misma pantalla: toda tarea decía «Recuento en un nivel» y la tira del panel contaba desde cero, y ninguna compuerta de diseño lo vio | §10 «O6 · C3», hallazgos C3-4 y C3-8 |
| El 2-dic hubo contratos «elemento por elemento» del contador y del supervisor, y una revisión con Playwright que encontró **tres 🔴** (con el teclado abierto no se veían «Anotar» ni la unidad; «Lo cuenta otro» decía «✓ Anotado» sin anotar) | `FASE_ICR_ANEXO_CONTRATO_DE_PANTALLA_*`, `FASE_ICR_ANEXO_AUDITORIA_VISUAL_PM_2026-12-02.md` |
| Esos contratos son del método de **dos vueltas**. «Recontar», el panel del 13+13 y la elección del método nacieron después y **no tienen contrato** | los mismos anexos |
| La pantalla «Contar» tiene 4,757 líneas en un solo archivo | `comercial-inventory-count.component.ts` |
| **El dispositivo no es el que se supone.** Medido el 2026-11-25: de los 11 almacenistas que cuentan, 6 entraban desde Windows, 1 desde Android y 4 nunca entraron. Los contratos y el protocolo del 8 dicen «teléfono». En La Piedad no está medido | `e2e/inventario-fisico/playwright.config.ts` |

**Lo que cambia con esta fase:** la unidad de evaluación deja de ser la pantalla y pasa a ser el **apartado**
(cada región que la persona percibe como una unidad: un aviso, una tarjeta, una tira de cifras, un diálogo). Cada
apartado lleva una **ficha** y un **veredicto**, y Edgar firma los veredictos por pantalla.

---

## 2. La ficha de un apartado

Doce preguntas. Se contestan por escrito; la que no se puede contestar se escribe NO MEDIDO con el nivel que
falta.

| # | Pregunta | Qué la vuelve hallazgo |
|---|---|---|
| 1 | **Qué es**: rótulo literal, dónde está, cuándo aparece (la condición de la plantilla) | Aparece en un estado en que no sirve |
| 2 | **Para quién y en qué momento**: papel, paso del método, dispositivo, de pie o sentado, con el teclado abierto o no | Lo ve quien no lo necesita, o no lo ve quien sí |
| 3 | **La pregunta que contesta**, en una frase | Hace falta «y»: son dos apartados |
| 4 | **Qué decide la persona con él**: una decisión, una captura, o nada | Si no decide nada y no es la respuesta de la pantalla, sobra |
| 5 | **Cada dato que muestra**, uno por uno: ¿el rótulo dice lo que la cifra es?, ¿dice su unidad?, ¿es medido o es NO MEDIDO?, ¿se repite en otro apartado? | Rótulo que miente (🔴); cifra sin unidad; un cero que es «no medido»; el mismo dato dos veces |
| 5b | ⛔ **Qué se está mostrando, por qué, y si hace falta** (Edgar, 2026-12-07): cada elemento —un renglón, una cifra, un botón— se justifica con la tarea de la persona. Si no se puede decir para qué está, sale | Está porque «ya estaba»; nadie puede decir qué decide con él |
| 5c | ⛔ **De qué universo es, y si lo dice**: ¿es de este nivel, de este anaquel, del folio, de este teléfono, de esta persona? ¿El rótulo lo nombra? ¿Hay algo en la pantalla que la persona pueda confundir con otro universo? | 🔴 si el rótulo nombra un universo y la lista trae otro, o si dos universos se ven iguales («este anaquel» que en realidad es el nivel, o al revés) |
| 5d | ⛔ **Qué pasa cuando crece**: ¿tiene tope (en la plantilla, en el servicio, en lo guardado en el teléfono)? ¿Se filtra ANTES o DESPUÉS de cortar? Al pasarlo, ¿lo dice con «N de M» o lo esconde? ¿La pantalla sigue cabiendo con 40 renglones? | 🔴 si lo que la persona hizo deja de verse sin aviso (Cruce 1 de `auditoria-diseno`) |
| 6 | **La ceguera** (13+13): ¿revela una cantidad, Kepler o el primer conteo a quien cuenta, recuenta o hace el tercer conteo? | 🔴 siempre: rompe las reglas 5 y 6 del método |
| 7 | **La jerarquía**: qué nivel le toca (primario · secundario · terciario) y cuál tiene de verdad (tamaño y peso de letra, posición, color), medida en la pantalla viva | Lo terciario pesa más que lo primario; lo primario no está en la primera vista |
| 8 | **El texto**: cada rótulo y aviso, leído por quien no escribió el código | Jerga sin definir en pantalla; un botón que no dice qué hace; un aviso de párrafo |
| 9 | **Los estados**: cargando, vacío, error, dato viejo, sin red, el caso de borde (nombre largo, cantidad de 6 dígitos, 0) | Un estado que se pinta igual que otro, o que no existe |
| 10 | **El veredicto**: CONSERVAR · QUITAR · MOVER (a dónde) · REESCRIBIR (con el texto nuevo literal) · PARTIR · DERIVAR (que el sistema lo calcule y la persona no lo lea) · con su severidad | — |

**Severidad** (la de [`auditoria-diseno` §3d](../../../.claude/skills/auditoria-diseno/SKILL.md)):

| | Cuándo |
|---|---|
| 🔴 | afirma algo falso, rompe la ceguera, esconde lo que define el estado, o pierde o duplica trabajo |
| 🟠 | estorba, confunde, pesa de más o de menos; se arregla dentro de la fase |
| 🟡 | mejora; si no entra, deuda con nombre |

⛔ **No hay puntaje global.** Un apartado con un 🔴 no lo compensan diez en verde.

---

## 3. Cómo se mide (niveles de evidencia)

| Nivel | Instrumento | Qué permite afirmar |
|---|---|---|
| **C · fuente** | Leer la plantilla completa, no por búsqueda | Qué apartados existen, qué condiciones, qué datos, qué textos |
| **A · pantalla viva sin gente** | Playwright con el arnés que ya existe, `e2e/inventario-fisico`: carga el **bundle público de producción** (desde el 2026-12-06 ya trae las pantallas del 13+13) y contesta **toda** la API desde el navegador con su servidor falso (`apoyo/servidor-falso.ts`); una petición que no sea GET aborta la prueba en rojo. No se levanta nada en local. Dispositivo de quien la usa: teléfono 390 × 844 y 390 × 490 con el teclado abierto; claro y oscuro; cada estado de la ficha, pregunta 9 | Jerarquía real, qué cabe en la primera vista, contraste de lo pintado, tamaños de los objetivos, textos cortados |
| **A+ · con gente** | El simulacro del lunes 7 (O14 del 13+13): una **hoja de observación por apartado** — ¿lo miró?, ¿lo entendió sin preguntar?, ¿se equivocó por él? — llenada por quien observa, sin intervenir | Lo único que dice si un apartado sirve. Lo demás son hipótesis |

⛔ Cada instrumento arranca con un **control**: una pantalla cuyo resultado ya se conoce (por ejemplo, los tres 🔴
del 2-dic, en una versión de antes de su arreglo, tienen que volver a salir). Si el control no sale, se tira el
instrumento, no la medición.

⛔ Regla 3 del repo intacta: **no se levanta nada en local**, ni el backend ni el frontend. La API simulada devuelve
lo que un folio 13+13 devolvería, armado con las respuestas que fijan las pruebas de pantalla. Lo que la API
simulada no puede probar (un guard real, un 403 real, el tiempo de una respuesta) queda NO MEDIDO en nivel A.

---

## 4. El universo y el trabajo

**Universo** (toda la suite, nivel C, medido el 2026-10-19 por `check:pantalla`): 267 pantallas en `apps/view`,
más 17 en `apps/vendor` y 9 en `apps/portal`, que ninguna compuerta mide. **No se evalúa todo**: sería abrir
la fase más grande del tablero.

**El trabajo de esta fase, frente 1:** las superficies que una persona toca en un folio 13+13.

| # | Superficie | Quién | Dispositivo | Apartados (nivel C) |
|---|---|---|---|---:|
| S1 | «Contar» | contador | teléfono | 90 de 94 |
| S2 | «Recontar» | recontador de fuera; supervisor del folio en el tercer conteo | teléfono | 23 |
| S3 | Panel del 13+13 | supervisor del folio, capitán | teléfono o computadora (NO MEDIDO cuál) | 32 |
| S4 | Lista de folios: «Abrir folio» y «Asignar» | capitán, encargado | computadora | 23 de 29 |
| S5 | Las entradas: «Mi trabajo» y el detalle del folio en un 13+13 | todos | los dos | 23 de 60 (el aviso de «Mi trabajo», 4; el detalle del folio, 19 de 56) |
| | **Total** | | | **191** |

**Frentes siguientes** (no se detallan hasta cerrar el frente 1): el resto de la suite, en orden de **uso medido
× dinero en juego** (`node .claude/skills/pm/uso.js`, y `uso-movil.js` para lo de teléfono). El orden se propone
al cerrar el frente 1.

---

## 4b. Lo que ya se ve desde la fuente — candidatos, por confirmar con la pantalla viva

Nivel C. Cada uno se vuelve hallazgo sólo cuando la captura de nivel A lo confirma; hasta entonces es una
pregunta con dirección.

| # | Superficie | Lo que dice el código | Severidad propuesta | Verificado |
|---|---|---|---|---|
| EA-C1 | S4 «Abrir folio» | El método nace en **«Dos vueltas a ciegas»** y vuelve a ese valor cada vez que se cierra el diálogo. Si nadie lo cambia, el folio del 8 se abre con el método anterior y ninguna pantalla lo avisa después | 🔴 para el 8: el error se comete una vez y arrastra el día entero | Sí, en el código (`formMetodo`). **Arreglado en código el 2026-12-07** (D7): nace vacío y «Abrir» no procede sin elegir |
| EA-C2 | S3 Panel | El detalle de las condiciones 1 y 4 del acta lista **identificadores internos** de anaquel y de persona («abiertos: …», «sin veredicto de muestra: …»), sin traducirlos a código de anaquel ni a nombre. Es justo lo que el supervisor tiene que leer para saber qué detiene el acta | 🔴: esconde lo que define el estado | Sí, en el código (`modelo.ts`, condiciones 1 y 4). **Arreglado en código el 2026-12-07**: el estado del panel traduce a código de anaquel y nombre, en orden, y una lista de más de seis dice cuántos son |
| EA-C3 | S1 «Contar» | «No tienes folios para contar» se pinta **antes** de que conteste el servidor: la lista nace vacía y no hay estado de cargando | 🟠: dura lo que tarda la respuesta; con red lenta, el contador va a pedir que lo agreguen a un folio en el que ya está | Sí, en el código |
| EA-C4 | S1 «Contar» | «Hoy llevas N productos anotados»: el rótulo dice «hoy»; según la lectura, la cifra no filtra por fecha | 🔴 si se confirma: el rótulo diría algo falso | **No**: por confirmar |
| EA-C5 | S1 «Contar» | Esperando el escaneo, con un anaquel de 5 niveles, hay **11 controles** a la vista al llegar y **hasta 16** a media cuenta; con el producto reconocido, hasta 17 | 🟠: muchas decisiones a la vez para una sola acción (escanear) | Conteo de plantilla; qué cabe en la pantalla, NO MEDIDO |
| EA-C6 | S1 «Contar» | **22 tamaños de letra distintos** (15 escritos a mano, fuera de la escala); dos nombres para lo mismo en varios lugares («anaquel» y «rack», «sin conexión» y «sin señal») | 🟠: una jerarquía con 22 niveles no tiene niveles | Conteo de estilos |
| EA-C7 | S3 Panel | Ninguna región anuncia cambios aunque el panel se relee cada minuto; el mismo hecho («anaqueles cerrados») se publica en cuatro lugares | 🟠 | Conteo de plantilla |
| EA-C8 | S4 «Asignar» | Quien queda a la vez como contador y como recontador se entera **al guardar**, en un aviso que desaparece | 🟠 | En el código |
| EA-C9 | S5 «Mi trabajo» | El aviso del 13+13 no tiene estado de error: si la consulta falla, no se pinta nada y quien recuenta no encuentra la entrada | 🟠 | En el código |
| EA-C10 | S2 «Recontar» | Ningún término del oficio tiene definición a la mano (la pantalla no tiene ayuda); los mensajes del servidor que pinta tal cual mencionan «regla 5», «regla 6» y «teórico» | 🟠 | En el código |
| EA-C11 | S3 Panel | **Medido a 390 px** (nivel A, bundle de producción, estado simulado): el veredicto del acta —el nivel 0, la respuesta a «¿qué detiene el acta?»— empieza a 391 px de 844, y el acta a 738. Antes van las migas, las pestañas de la sección, el encabezado y la fila de acciones: el marco se come casi media pantalla del teléfono | 🟠: lo primario no está arriba; no engaña, pero hace bajar a buscarlo | Sí, medido con `ea-rojos.e2e.ts` |

## 4c. El recorrido por tarea, toque por toque (2026-12-07)

Pedido de Edgar: *«analicemos qué es lo que el usuario debe hacer y cómo; evaluar cada clic y texto que sale en cada
interfaz»*. Cada superficie se recorrió **por tarea** a 390×844 (nivel A: bundle de producción, API simulada, ninguna
escritura posible), anotando en cada paso qué ve la persona, qué toca y qué le contesta la pantalla. Instrumento:
`e2e/inventario-fisico/apoyo/recorrido.ts` con su control (`recorrido-control.e2e.ts`). Las fichas, con cada paso,
cada 🟠 y cada 🟡 y su texto propuesto, están en [`FASE_EA_FICHAS/`](FASE_EA_FICHAS/).

**Los 🔴, y qué se hizo con cada uno** (D2 (a): sólo los 🔴 antes del simulacro):

| # | Superficie | Qué pasaba | Estado |
|---|---|---|---|
| S1-1 | Contar | La tarjeta «Anotado · Deshacer esta captura» seguía a la vista en el anaquel siguiente; tocarla deshacía en un anaquel ya cerrado | ✅ Se va al cerrar el anaquel. El servidor no lo niega todavía: **D8** |
| S1-2 | Contar | Lo anotado «sin nombre» contaba como pendiente del contador: «Falta que hagas algo», «ésas NO suben solas», «no entran al folio» | ✅ Se cuenta aparte, en una línea neutra: «1 producto anotado sin nombre: el supervisor le pone nombre.» |
| S1-3 | Contar | «No lo encuentro: anótalo sin nombre» sin código escaneado: el toque no hacía nada y no lo decía | ✅ Sin código no se ofrece; dice «No encontré «…». Escanea su código de barras; si no tiene, avisa a tu supervisor.» |
| S1-4 | Contar | (EA-C3) «No tienes folios para contar» mientras la lista cargaba, y para siempre si no contestaba | ✅ «Buscando tus folios…»; a los 10 s «No contesta el servidor. Revisa la señal.» con «Reintentar» |
| S1-5 | Contar | (EA-C4) «Hoy llevas N» contaba los renglones donde la persona fue la ÚLTIMA en capturar, sin fecha: bajaba si otro anotaba lo mismo | ✅ «Llevas N productos anotados en este teléfono», de lo anotado en el teléfono |
| S1-6 | Contar | «Deshecho: 7» sin unidad | ✅ «Deshecho: 7 paq» |
| S2-1 | Recontar | En el barrido, un producto elegido con su cantidad y sin tocar «Anotar» se tiraba al tocar «Listo» | ✅ Se anota solo; sin cantidad, lo dice |
| S2-2 | Recontar | El barrido no decía en qué unidad contar (el servidor guarda el número tal cual, en la unidad nativa) | ✅ «¿Cuántas CJA hay en BA091?»; sin unidad leída, lo dice |
| S2-3 | Recontar | «Soltar», junto a «Listo», borraba lo escrito sin preguntar | ✅ Con algo escrito pide confirmar |
| S2-4 | Recontar | Tras soltar seguía el aviso de la tarea anterior | ✅ Se limpia |
| S3-1 | Panel | El ÚNICO supervisor del folio podía ver un teórico y dejar ese producto sin quién lo recuente: el acta no cerraría | ✅ El aviso lo dice y ver el teórico pide un segundo toque |
| S4-1 | Abrir folio | En un 13+13 decía que el capitán «firma las actas»; el acta la firma Dirección | ✅ En un 13+13: «Reparte las zonas y responde por el inventario. El acta del 13+13 la firma Dirección.» |
| S5-1 | Entrada | Con una sola puerta, «Mi trabajo» mandaba solo a esa puerta antes de mirar el folio: el contador o recontador aterrizaba en «Existencia y apartados», con la existencia de Kepler, en un conteo ciego | ✅ La auto-entrada espera las consultas del inventario y entra a «Contar», «Recontar» o el panel; si la consulta falla, no se auto-entra (se queda en «Mi trabajo»). Lo que queda: **D9** |
| S5-2 | Entrada | La barra «Conteo» lleva al contador a «Diferencias de inventario» (Kepler, SKU por SKU) | ⚠️ **D9**: es de permisos, no de pantalla |
| S5-3/4 | Entrada | El contador o recontador asignado SIN la llave de contar no tiene puerta («no hay a dónde entrar») | ⚠️ **D10**: repartir la llave (regla 20) |
| S1-7 | Contar | ⛔ **«Lo anotado en este anaquel»** (Edgar, 2026-12-07: *«se perdía lo que contaba, la pantalla no daba para más, no distinguía si era el histórico del nivel o del rack»*). Leído en el código: salía de una lista de **todo el folio cortada en 15**, se filtraba al anaquel **después**, y se pintaban **los últimos 5**, sin decir que había más; cada renglón sumaba el producto de **todos los niveles** sin decir cuál. Con 15 productos anotados en otros anaqueles después, el anaquel actual se veía **vacío** | ✅ `[EA.1.7]`: todo lo del anaquel, sin tope; partido por nivel («Nivel 2 · aquí estás · 3 productos»), el nivel actual abierto y los demás plegados con su cuenta; el título dice el alcance y el tamaño («Lo anotado en TC06 · 7 productos»); «Deshacer» deshace la última de ESE nivel; «Corregir» no se ofrece en un producto repartido en dos niveles (reemplazaría los dos). En prod (`0ad1973b6`) y re-capturado a 390 px: «Lo anotado en TC06 · 3 productos», «Nivel 3 · aquí estás · 1 producto», los otros niveles con «Ver». La re-captura encontró un «Ocultar» que no ocultaba (un solo nivel anotado); arreglado y vuelto a ver |
| S1-8 | Contar | (modo conteo, R2) Un **código de barras de dos productos**: el catálogo del teléfono guardaba una sola entrada por código (la última pisaba a la primera) y el teléfono la reconocía **sin preguntar al servidor**, también con señal: la captura se iba al producto que nadie eligió. Medido en nivel A ([ficha](FASE_EA_FICHAS/S1_MODO_CONTEO_OFFLINE_BATERIA.md)) | ✅ `[EA.1.8]`: la llave de un código compartido no se guarda y se borra si quedó de antes; con señal pregunta cuál (el 409 del servidor), sin señal se anota por código y va a la bandeja. En prod (`0ad1973b6`) y medido con la prueba 4 del e2e contra el bundle desplegado: ningún producto adivinado, pregunta al servidor, ofrece los dos, y el teléfono sólo guarda las llaves por SKU. Cuántos códigos compartidos trae un folio real: **NO MEDIDO** |
| S1-9 | Contar | (modo conteo, R1) Reabrir la app **sin señal** deja a la persona sin poder contar: la lista de folios y el arranque sólo salen del servidor, aunque el teléfono guarda el catálogo y lo anotado | 🟡 parcial: el aviso dice «Sin señal. Lo que anotaste sigue guardado en este teléfono. Acércate a donde haya señal y toca «Reintentar».». Retomar sin red (M) queda para después; en la capacitación: no cerrar ni deslizar la app |

⭐ **Re-capturado a 390 px con el bundle de prod** (`ead49942a`): los recorridos S1, S2 y T5 se pusieron rojos exactamente
en los pasos que documentaban los 🔴 viejos, y se reescribieron para afirmar lo nuevo. Visto: en TC07 ya no queda la
tarjeta de TC06; «Llevas 3 productos anotados en este teléfono»; «turron» sin código dice qué hacer; «Buscando tus
folios…» mientras carga; sin chip «Falta que hagas algo» por un «sin nombre»; «Soltar» pide «Sí, soltarla»; contador,
recontador y supervisor entran a su pantalla sin leer la existencia. ⚠️ Navegador de escritorio emulando un teléfono.

⛔ **Lo que la fuente no puede decir**, y decide el resto: qué cabe en la primera vista de cada dispositivo, qué pesa
más a la vista, el contraste de lo pintado, y si la gente entiende. Eso es EA.1.2 y el simulacro.

---

## 4d. Frente 2 — el módulo Ubicaciones (abierto por Edgar el 2026-12-09)

Pedido de Edgar, 2026-12-08, después de usar `/almacen/ubicaciones/asignacion` en su teléfono: *«existen varios
errores de diseño que no estamos considerando… la interfaz no se adapta a todo tipo de teléfono y algunos botones
se salen o se desprenden de su lugar. Tenemos bastantes errores y patrones de diseño incorrectos»*. Tres de esos
defectos se arreglaron el 8-dic (`[UB.RF.42]`, `[UB.RF.43]`, en prod con `be9324b0a`); este frente evalúa el resto
del módulo con el método de la fase, apartado por apartado.

**Por qué este módulo y no otro** — medido hoy, no supuesto:

| | Cifra | Instrumento |
|---|---|---|
| **La gente entra desde el teléfono** | `/almacen/ubicaciones` 30 persona-días en celular (13 personas) contra 42 en computadora · `/almacen/ubicaciones/asignacion` **22 contra 13**: más de la mitad de su uso es teléfono | `node .claude/skills/pm/uso-movil.js`, 30 días al 2026-12-09 |
| **Y el módulo casi no declara qué hace en angosto** | **7 de 10** superficies no tienen `container-type` ni `@container`; entre ellas el mapa, que es la más usada | lectura de los 10 archivos, nivel C |
| **Está caliente** | 45 commits en 45 días (39 de Edgar) | `git log --since=45.days` |
| **Nadie lo ha visto en un teléfono** | ninguna superficie del módulo tiene captura de nivel A | — |

⛔ **La ruta que parecía el problema no lo es.** `/almacen/inventory/ubicaciones` —la que más deuda de estilo
acumula— tiene **1 persona-día en celular y 5 en computadora en 30 días, de una sola persona**, que además entra
con puesto `sin_acceso`. Arreglarla primero habría sido pulir lo que nadie mira. El orden lo fija el uso.

⚠️ `analytics.ui_usage` **no cubre estas rutas**: `uso.js` devuelve «sin llamadas» para las tres. Todas las cifras
de uso de arriba salen de `uso-movil.js` (bitácora de la API) y son **cota inferior**.

### El universo y el trabajo

**Universo:** 11 superficies, 7,456 líneas (el mapa solo, 2,219). Tres son rutas (`/almacen/ubicaciones`,
`/almacen/ubicaciones/asignacion`, `/almacen/inventory/ubicaciones`); las demás son diálogos y paneles que se
abren desde ellas, más `anden-ubicacion`, que vive en el andén y comparte el dominio.

**El trabajo del frente 2**, en este orden —el del uso medido:

| # | Superficie | Quién (puestos medidos) | Dispositivo medido | Líneas |
|---|---|---|---|---:|
| U1 | **Asignación** (`/almacen/ubicaciones/asignacion`) | auxiliar y encargado de tienda, supervisor, finanzas operativo | **teléfono** (22 pd contra 13) | 1,523 |
| U2 | **Mapa** (`/almacen/ubicaciones`) | almacenista, surtidor, auxiliar y encargado de tienda, supervisor | los dos (30 celular, 42 computadora) | 2,219 |
| U3 | Los cuatro diálogos del mapa: captura, captura por rack, carretas, excel | los mismos | el del mapa | 1,529 |
| U4 | Etiquetas de nivel · revisión del mapa · tipo de inventario | encargado, supervisor | computadora (NO MEDIDO) | 930 |
| U5 | `/almacen/inventory/ubicaciones` | 1 persona, puesto `sin_acceso` | computadora | 1,255 |

### La línea base, medida el 2026-12-09

**Contrato** (`npm run check:pantalla -- almacen`): **32 fallas en 9 de las 11 superficies**; 7 están en deuda
declarada y 25 están fuera del sello por no ser páginas, así que **ninguna frena un push hoy**.

| Regla | Fallas | Qué significa |
|---|---:|---|
| §9 frescura del dato | 8 | la ubicación de un producto se lee como «al día» sin decir de cuándo es |
| Q.1 answer-first | 6 | abre con la rejilla, no con la respuesta |
| §2 matriz de estados | 6 | cargando, vacío y error se pintan igual |
| #9 responsividad por contenedor | 6 | no declara qué hace en angosto |
| P ayuda contextual | 4 | jerga («excedente», «cobertura», «presentación») sin definición en pantalla |
| TBL definición en un `title` | 2 | una definición fija que sin mouse no existe |

**Estilo y adaptación** (lectura de los 10 archivos, nivel C):

- **9 tamaños de letra fuera de la escala** (`.72rem` a `1.35rem`): 7 en U5, 2 en U1.
- **Un token que no existe, con efecto**: `font-size: var(--fs-md)` sin valor de respaldo
  (`almacen-ubicaciones.component.ts:587`): `--fs-md` no está en `tokens.css` ni en `styles.css` ni en el
  componente, así que la regla es inválida y `.ub-kpi-nm` **hereda** el tamaño del padre, no el que el autor quiso.
- **3 medidas fijas en píxeles** en U5: `min-width:200px`, `max-height:520px` y `max-width:260px` en el nombre del
  producto, que lo corta con puntos suspensivos.
- **2 barras de acciones sin `flex-wrap`** en U5: en angosto sus botones no bajan de renglón.
- **Objetivo táctil**: U1 y U2 —las dos de teléfono— **no declaran ningún mínimo**; U5, que es de computadora, sí
  (`min-height:44px`, dos veces). Está al revés de donde hace falta.

### Candidatos, nivel C — cada uno se confirma o se cae con la captura

| # | Superficie | Lo que dice el código | Severidad propuesta |
|---|---|---|---|
| EA-U1 | U2 Mapa | Ni `container-type` ni `@container`: a 390 px la rejilla del croquis queda a lo que decidan 5 `@media` escritas para el sidebar, no para el teléfono | 🟠 |
| EA-U2 | U1, U2 | Ningún control declara 44 px de alto con puntero `coarse`, y es donde más se usa el teléfono (Fitts, `diseno` §3d) | 🟠 |
| EA-U3 | U5 | El nombre del producto se corta a 260 px con puntos suspensivos y no hay otro lugar donde leerlo entero | 🟠 |
| EA-U4 | U5 | `font-size: var(--fs-md)` no aplica: la cifra «no medida» del tablero se pinta al tamaño que herede | 🟡 |
| EA-U5 | 8 de 11 | La edad del dato no se declara en ninguna: una ubicación asignada ayer y una de hace tres meses se ven igual | 🟠, 🔴 si la pantalla afirma «al día» |
| EA-U6 | U2, U3 | «Excedente», «cobertura», «presentación» y «rotación PEPS» no tienen definición en pantalla; dos están en un `title` | 🟠 |
| EA-U7 | U1, U2, U3 | Sin `LoadState`: con la consulta caída, una ubicación sin productos y una que no cargó se ven iguales — el mismo defecto que ya costó en «Mi trabajo» (`[EA.1.6]`) | 🟠 |

⛔ **Lo que la fuente no puede decir**: si los botones se salen de verdad en un teléfono de 430 px, qué cabe en la
primera vista, el contraste de lo pintado, y si la gente entiende «excedente». Eso es la captura de nivel A, y
**sin ella este frente no cierra**: lo que Edgar reportó el 8-dic lo encontró **mirando su teléfono**, no una
compuerta.

### Lo que este frente NO hace

- **No rediseña el mapa.** Un rediseño entero es item de la fase **UB**, que es su dueña. Aquí se evalúa y se
  propone por apartado.
- **No toca el dato de ubicaciones** (asignaciones, tipos de ubicación, el croquis). Lo que una ficha encuentre
  en C0–C2 se pasa a UB.
- **No retipa una ubicación.** El hueco que apareció el 8-dic —no hay pantalla ni endpoint para cambiar el `tipo`
  de una ubicación ya creada, y por eso BE021 se corrigió con un `UPDATE` a mano— es de UB, no de EA.

---

## 5. Qué NO incluye

- **Diseñar pantallas nuevas.** La fase evalúa lo que existe y propone el cambio por apartado; un rediseño entero
  de una pantalla se vuelve item de la fase dueña del módulo (aquí, ICR).
- **Arreglar el dato.** Si una ficha encuentra que un dato no existe o está mal en la base, se anota y se pasa a
  la fase dueña; no se tapa en la pantalla.
- **Las compuertas automáticas** de contraste y sencillez (`[AUD.4]`, `[AUD.5]`): siguen en su lugar. Esta fase
  puede producir su primer caso, no construirlas.
- **Cambiar algo el martes 8.** Ese día no se suelta nada a producción.

---

## 6. Decisiones a firmar

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| D1 | **Alcance** | (a) sólo el 13+13, como anexo de ICR · (b) fase transversal, primer frente el 13+13 | ✅ **Firmada por Edgar el 2026-12-07: (b)**, al pedir que el frente «cómo se genera» ([anexo](FASE_EA_ANEXO_QUE_NOS_FALTA_PARA_GENERAR_BUENAS_INTERFACES_2026-12-07.md)) viva dentro de EA. Recomendación original: **(b)**: lo que pediste es un método para toda la suite. El frente 2 no abre hasta cerrar el 1, para no engordar el tablero (12 fases 🔨, 12 abiertas en 90 días y ninguna cerrada) |
| D2 | **Qué cambia antes del simulacro** | (a) sólo los 🔴 · (b) 🔴 y 🟠 · (c) nada; todo después del 8 | ✅ **Firmada por Edgar el 2026-12-06: (a).** Recomendación original: **(a)**: un 🔴 en el simulacro contamina lo que se observa (si la pantalla miente, la gente se equivoca por ella y no por el método). 🟠 y 🟡 van después del 8, con lo que diga la hoja de observación. Un arreglo del lunes exige empujar, CI y soltar antes de la hora del simulacro |
| D3 | **Quién firma y a qué grano** | por apartado · por pantalla | **Por pantalla**: la ficha es por apartado, pero Edgar firma una tabla de veredictos por superficie (cinco firmas, no 191). Corregir es tachar un veredicto y escribir el suyo |
| D4 | **El instrumento de nivel A** | el arnés `e2e/inventario-fisico` sobre el bundle de producción · esperar al simulacro | **El arnés, esta noche y el lunes temprano**: ya existe, no levanta nada en local, no puede escribir en producción, y la revisión del 2-dic encontró tres 🔴 en una hora con el mismo enfoque. El simulacro es el nivel A+, no el primero |
| D6 | **El dispositivo de cada papel el 8** | teléfono · computadora · los dos | ✅ **Dato de Edgar (2026-12-06): la mayoría, el 97 %, usa teléfono.** Por eso S1, S2 y el panel se evalúan primero a 390 px de ancho, con el teclado abierto. Es su dato, no una medición de la Suite. Recomendación original: **Medirlo, no suponerlo**: preguntar al encargado con qué cuenta cada persona, y evaluar cada superficie en ese dispositivo. Mientras no se sepa, S1 y S2 se evalúan en los dos |
| D7 | **El método por omisión de «Abrir folio»** (EA-C1) | dejarlo · que nazca vacío y obligue a elegir · que nazca en 13+13 | ✅ **Firmada por Edgar el 2026-12-06: que nazca vacío y obligue a elegir.** Razón: «13+13» por omisión equivocaría el próximo cíclico; vacío no equivoca a nadie y cuesta un clic. Es un cambio de una línea; entra antes del simulacro si firmas D2 (a) |
| D8 | **Deshacer en un anaquel cerrado** (S1-1) | (a) el servidor lo niega: «Ese anaquel ya se cerró. Avisa a tu supervisor si hay que corregirlo.» · (b) se deja | **(a), después del simulacro**: la pantalla ya no lo ofrece desde la tarjeta, pero la lista «lo anotado» todavía sí. Hoy `deshacerCaptura` revisa folio, dueño y renglón, no el anaquel |
| D9 | **El contador con la llave de «ver inventario» ve la existencia de Kepler** (S5-1, S5-2) | (a) quitarle esa llave al puesto de quien cuenta mientras dure el 13+13 · (b) poner el candado de ceguera (`NoContadorDelFolioGuard`) en todas las rutas que leen existencia · (c) las dos | **(a) para el 8, (b) después**: (a) es repartir permisos, no código, y cierra hoy la puerta; (b) toca muchas rutas que usan otras áreas y pide su prueba. Mientras, la Suite ya no lo lleva ahí sola |
| D10 | **Contadores y recontadores asignados sin la llave de contar** (S5-3, S5-4) | (a) repartirla a los asignados antes del 8 · (b) que «Mi trabajo» pregunte por las asignaciones de todos | **(a)**: la regla 20 dice que un módulo no está entregado hasta que su permiso está repartido. (b) cuesta un 403 en la bitácora por cada persona que entra a la Suite |
| D5 | **Dueño y cierre** | — | Dueño: Edgar (firma). Cierre del frente 1: los 🔴 antes del simulacro; las fichas completas y firmadas el **2026-12-11**, con lo observado el lunes y el martes. *La fecha la propone el PM a falta del dueño; el dueño la corrige* |
| D11 | **Dueño y cierre del frente 2 (Ubicaciones)** | — | Dueño: **Edgar** (firma los veredictos), Claude levanta y mide. Cierre propuesto: **2026-12-19**, con U1 y U2 —las dos de teléfono— vistas en nivel A y con veredicto firmado; U3–U5 quedan como segunda tanda. *La fecha la propone el PM a falta de una del dueño; el dueño la corrige* |
| D12 | ⛔ **El frente 1 sigue abierto y este plan decía que el 2 no abría hasta cerrarlo** (§4, «Frentes siguientes»; D1, el argumento de no engordar el tablero) | (a) los dos abiertos, con el 2 acotado a U1 y U2 · (b) cerrar o declarar el frente 1 primero · (c) pasar el frente 1 a ⏸️ | **(a), diciéndolo**: el frente 1 tiene tres items ⬜/🔨 (EA.1.2 capturas, EA.1.3 fichas firmadas, EA.1.4 hoja de observación) y lo que le falta es **la firma de Edgar**, no código; el frente 2 arranca con medición y no compite por esa firma hasta su propio veredicto. Lo que **no** vale es abrir el 2 y dejar de contar el 1: los dos van en el tablero |
| D13 | **La veda del evento en vivo (regla 23) sobre Ubicaciones** | — | **Hoy no aplica, medido**: el único folio abierto es `INV-2026-00029` (sucursal 02), en `ready_to_reconcile`, con `freeze_movements = false` y última captura el 2026-12-08 15:46 — nadie está contando. ⛔ Pero **el próximo inventario no se puede medir**: `commercial.inventory_counts` no tiene fecha programada. **Pregunta a Edgar: ¿hay un inventario con fecha en los próximos 7 días?** Si lo hay, Ubicaciones es su universo y este frente no entra hasta después |

---

## 7. El orden del frente 1

| Orden | Paso | Por qué va ahí |
|---|---|---|
| 1 | **Inventario de apartados** (nivel C) de S1–S5 | Sin el mapa, la evaluación se salta apartados. ✅ 2026-12-06 |
| 2 | **Capturas de nivel A** de S2 y S3, luego S1 | S2 y S3 nunca se han visto y son las que más deciden el 8; S1 tuvo revisión visual el 2-dic, pero de dos vueltas |
| 3 | **Fichas y veredictos**, con los 🔴 primero | Lo que entra antes del simulacro es sólo 🔴 (D2) |
| 4 | **Arreglar los 🔴 aceptados**, con `check:pantalla` antes y después y su re-captura | Un arreglo no se da por hecho sin volver a verlo |
| 5 | **La hoja de observación** del simulacro, un renglón por apartado | Se imprime para quien observa el lunes |
| 6 | **Después del 8**: fichas completas con lo observado, firma de Edgar, y los 🟠 como items | El cierre del frente |

---

## 8. Las capas

Toda la fase es C3. Lo que una ficha encuentre en C0–C2 se pasa a la fase dueña con su hallazgo.

| # | Item | Estado | Evidencia |
|---|---|---|---|
| EA.1 | La ficha por apartado como método reusable: §10 nueva en la skill `auditoria-diseno` | ⬜ | La ficha de §2, con un ejemplo resuelto del frente 1 |
| EA.1.1 | Inventario de apartados de S1–S5, nivel C | 🧪 | [`FASE_EA_INVENTARIO/`](FASE_EA_INVENTARIO/), tres archivos, con su control de conteo |
| EA.1.2 | Capturas de nivel A de S1–S5 (Playwright, API simulada), con su control | ⬜ | capturas por superficie × estado × dispositivo |
| EA.1.3 | Fichas y veredictos de S1–S5 | ⬜ | una tabla por superficie, firmada por Edgar |
| EA.1.4 | Hoja de observación del simulacro | ⬜ | impresa el lunes |
| EA.1.5 | Los 🔴 aceptados, arreglados y re-capturados | ✅ | EA-C1 y EA-C2 arreglados en código, cada uno con su prueba en rojo antes y verde después, y la prueba negativa del cableado de EA-C2 contra una base real. En prod desde el 2026-12-07 (`/api/health` sirve `9da07e9e5`). Re-capturados a 390 px con `e2e/inventario-fisico/ea-rojos.e2e.ts` (navegador de escritorio emulando teléfono, no un teléfono real) |
### Frente 2 — Ubicaciones (§4d), abierto el 2026-12-09

| # | Item | Estado | Evidencia |
|---|---|---|---|
| EA.4 | **El frente 2: el módulo Ubicaciones, apartado por apartado.** Abierto por Edgar el 2026-12-09, después del reporte del 8-dic | 🔨 | §4d: línea base medida (32 fallas de contrato, 7 de 10 superficies sin nada declarado para angosto, uso de teléfono medido por ruta) |
| EA.4.1 | **Inventario de apartados de U1 y U2**, nivel C, con su control de conteo | ⬜ | una tabla por superficie, como `FASE_EA_INVENTARIO/` |
| EA.4.2 | **Capturas de nivel A de U1 y U2** a 390 px y a **430 px** (el teléfono grande que el reporte del 8-dic nombró), claro y oscuro, con el teclado abierto, y su control | ⬜ | ⛔ El arnés de hoy (`e2e/inventario-fisico`) sólo sabe del 13+13: hace falta uno para Ubicaciones, o declarar por qué no |
| EA.4.3 | **Fichas y veredictos de U1 y U2**, con los 🔴 primero; Edgar firma por superficie (D3) | ⬜ | una tabla de veredictos por superficie |
| EA.4.4 | Los 🔴 aceptados, arreglados y **re-capturados** | ⬜ | cada uno con su prueba en rojo antes y verde después |
| EA.4.5 | U3, U4 y U5: inventario, fichas y veredictos | ⬜ | segunda tanda, después de U1 y U2 |

---

## 9. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| Firmar D1–D5 | Edgar | La fase no está abierta | Contestar la tabla de §6 |
| Un 🔴 encontrado el lunes no cabe antes del simulacro | Edgar | Arreglar exige empujar, CI y soltar | Aceptarlo para el simulacro (y observarlo) o mover la hora |
| La API simulada no reproduce un estado real | Claude | Sólo hay respuestas de prueba | Declararlo NO MEDIDO por estado; lo cubre la hoja de observación |
| **No hay arnés de nivel A para Ubicaciones** | Claude | `e2e/inventario-fisico` está escrito para el 13+13; el frente 2 no tiene con qué ver sus pantallas | Extender el arnés a las rutas de Ubicaciones, o declarar el frente 2 NO MEDIDO en nivel A — que es justo lo que dejó pasar lo del 8-dic |
| **Dos frentes abiertos a la vez** | Edgar | Este plan decía que el frente 2 no abría hasta cerrar el 1 | D12 |
| **Un inventario con fecha en los próximos 7 días** | Edgar | Ubicaciones es el universo del ICR y la regla 23 pone veda | D13: la fecha no está en ninguna tabla; hay que preguntarla |

---

## 10. Definición de Terminado (frente 1)

- [ ] 1. La métrica remedida: apartados con ficha y veredicto firmado, antes/después
- [ ] 2. Cada apartado con su nivel de evidencia, o NO MEDIDO
- [ ] 3. — (la fase no escribe en la base)
- [ ] 4. El instrumento de nivel A con su control en rojo una vez
- [ ] 5. La ficha vive en la skill `auditoria-diseno`, no sólo en este documento (ADR-056)
- [ ] 6. Tracker, bitácora y roadmap al día
- [ ] 7. Los 🔴 aceptados, en producción, o escrito por qué no

---

## 11. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-06 | Propuesta, pedida por Edgar. Inventario de apartados de las cinco superficies del 13+13 (nivel C) | Claude, pedido por Edgar |
| 2026-12-06 | Edgar firma D2 (a) y D7 (nace vacío), y da el dato de D6: el 97 % usa teléfono | Edgar |
| 2026-12-07 | EA-C1 y EA-C2 arreglados en código con sus pruebas. **Sin validación visual**: la re-captura de nivel A queda pendiente | Claude |
| 2026-12-07 | EA-C1 y EA-C2 en prod: soltado `9da07e9e5`, sin migraciones; `/api/health` lo sirve y el bundle trae «Elige el método» | Claude |
| 2026-12-07 | Re-captura de nivel A a 390 px de los dos 🔴: correctos. Sale EA-C11 (🟠, el veredicto del panel empieza a media pantalla del teléfono), para después del simulacro | Claude |
| 2026-12-07 | Recorrido por tarea, toque por toque, de las cinco superficies (§4c, fichas en `FASE_EA_FICHAS/`). 15 🔴: 12 arreglados en código con su prueba; 3 son de permisos y esperan D9 y D10. Sale D8 (deshacer en un anaquel cerrado) | Claude, pedido por Edgar |
| 2026-12-07 | En prod `ead49942a` y re-capturado a 390 px. La re-captura encontró uno más: con la consulta del inventario caída, «Mi trabajo» seguía mandando a la existencia; arreglado (no se auto-entra) | Claude |
| 2026-12-07 | En prod `0ad1973b6` (soltado sólo hasta ese commit: lo sellado encima era de otras sesiones y traía manifiestos de k3s). S1-7 y S1-8 vistos contra el bundle desplegado | Claude |
| 2026-12-07 | Análisis del modo conteo (salidas, sin señal, batería), por agente: [ficha](FASE_EA_FICHAS/S1_MODO_CONTEO_OFFLINE_BATERIA.md), 2 🔴 y 12 🟠. R2 arreglado (`[EA.1.8]`) y el texto de R1; el resto, con las decisiones de Wake Lock, cargadores y congelar despliegues el martes, espera al PM | Claude, pedido por Edgar |
| 2026-12-07 | Edgar señala el historial de conteo como «error gravísimo» y pide que cada elemento se evalúe por **qué muestra, por qué, si hace falta y de qué alcance**. Entran a la ficha las preguntas 5b–5d; S1-7 arreglado en código con su prueba (`[EA.1.7]`) | Claude, pedido por Edgar |
| 2026-12-07 | Investigación «qué nos falta para generar buenas interfaces» ([anexo](FASE_EA_ANEXO_QUE_NOS_FALTA_PARA_GENERAR_BUENAS_INTERFACES_2026-12-07.md), `[EA.2]`). Edgar firma que viva dentro de EA (= D1 (b)) y pide arrancar A1 y A2: la hoja corta [`REGLAS_DE_INTERFAZ.md`](../../REGLAS_DE_INTERFAZ.md) y el [vocabulario](../../VOCABULARIO_DE_PANTALLA.md), en borrador, esperan su firma | Edgar · Claude |
| 2026-12-07 | Edgar firma la hoja corta y el vocabulario (A1 y A2, `[EA.2.1]` `[EA.2.2]`), con los renglones que eran propuesta; la clave de producto (SKU u otra) sigue esperándolo | Edgar · Claude |
| 2026-12-07 | Edgar decide que la clave de producto se llama SKU; el vocabulario queda completo (`[EA.2.6]`) | Edgar · Claude |
| 2026-12-07 | A3: compuertas de texto que se ejecutan (`[EA.2.3]`): `check:texto` nueva (código interno, tablas, «ODS», aviso «Error», error crudo; 1,002 sellados), `check:voseo` conectado con trinquete (56) y `check:montos` lee el rótulo del teléfono (+106). Al push y al CI | Claude |
| 2026-12-07 | A4: la ficha de pantalla en el commit (`[EA.2.4]`): las cinco preguntas de `diseno` §0b en todo commit que cambia una pantalla, o «no aplica» con su motivo. La frena el hook `commit-msg`, la avisa el push y la marca el CI desde `ci-green`. Línea base: 964 commits de pantalla desde el 2026-10-29, ninguno con ficha | Claude |
| 2026-12-07 | B1: los tipos de pantalla (`[EA.2.7]`). La propuesta de seis se leyó contra 41 pantallas reales y no alcanzaba: quedaron siete (`bandeja`, `lista`, `detalle`, `captura`, `catalogo`, `tablero`, `piso`), con su anatomía en [`TIPOS_DE_PANTALLA.md`](../../TIPOS_DE_PANTALLA.md). Toda pantalla nueva declara el suyo (`check:tipo-pantalla`); las 342 de antes, en deuda. 15 de las 41 hacen el trabajo de dos o tres tipos. Edgar firma la lista (D2) | Edgar · Claude |
| 2026-12-07 | A5: `check:pantalla` lee los tipos (`[EA.2.8]`). La tira de cifras y la edad del dato se exigen sólo donde el tipo las pide; la pieza que el tipo no lleva avisa, no frena, porque la mitad de los casos de hoy eran piezas que el tipo sí pide con otro nombre. Siete fallas de deuda dejan de existir | Claude |
| 2026-12-08 | Edgar reporta, usando `/almacen/ubicaciones/asignacion` en su teléfono: lo recién agregado aparecía hasta abajo, la interfaz no se adapta a todo teléfono y hay botones que se salen de su lugar. Arreglado (`[UB.RF.42]` y `[UB.RF.43]`, en prod con `be9324b0a`), **sin validación visual** | Edgar · Claude |
| 2026-12-09 | **Frente 2 abierto por Edgar** («inicialo»): el módulo Ubicaciones, 11 superficies. Línea base medida hoy (§4d): 32 fallas de contrato en 9 de 11, 7 de 10 superficies sin nada declarado para angosto, y el uso por ruta y dispositivo — la asignación se usa **más** en teléfono que en computadora, y `/almacen/inventory/ubicaciones`, la de más deuda de estilo, la usa **una** persona. El orden lo fija el uso. Esperan D11, D12 y D13 | Claude, pedido por Edgar |
