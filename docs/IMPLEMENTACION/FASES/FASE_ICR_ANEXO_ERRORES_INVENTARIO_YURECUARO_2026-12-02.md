# ICR · Errores del inventario de Yurécuaro (2 y 3 de diciembre de 2026)

> **Folio:** INV-2026-00023 · sucursal 04 Yurécuaro · inventario físico total con cuadre a cero.
> **Para:** el equipo de desarrollo y Edgar (PM), antes del inventario de la siguiente sucursal.
> **Fuentes:** los commits del día (cada arreglo cita el suyo), el reporte de avance del 2-dic a las 21:31
> y las mediciones contra prod y contra Kepler 04 hechas al aplicar el ajuste el 3-dic. Lo que no se
> midió se dice.

## Resumen

El conteo se hizo completo, en dos vueltas a ciegas, de 15:24 a 19:06: 2,319 productos, 57 anaqueles,
28 contadores, 4,779 capturas desde el teléfono. El ajuste quedó aplicado en Kepler el 3-dic, con fecha
del corte, y verificado producto por producto.

En el camino aparecieron **cuatro familias de errores**:

1. **Del sistema, en el piso** (14): pantallas que se recargaban, colas que mandaban a todos al mismo
   pasillo, unidades inventadas, permisos que no alcanzaban. Se corrigieron el mismo día, la mayoría
   antes de abrir el conteo.
2. **De captura** (~400 productos): anaqueles dados por terminados sin acabar, el mismo producto en dos
   anaqueles, capturas dobles tras las recargas, caja contra paquete. Se corrigieron en el resultado, no
   en el sistema.
3. **De proceso**: se cerró sin el acta de cobertura firmada, quedaron 657 productos que nadie encontró
   y 737 diferencias sin causa.
4. **Al aplicar el ajuste en Kepler** (3-dic): el escritor de la Suite no movía la existencia, un
   redondeo, y la fecha equivocada.

⛔ El más caro de todos no se vio en el piso: **el escritor de la Suite a Kepler insertaba documentos que
no movían ni una pieza** (sección 4.1). Si el ajuste se hubiera aplicado como estaba, Kepler habría
quedado con el acta y los movimientos a la vista y la existencia sin cambiar.

---

## 1 · Errores del sistema durante el día

Por hora del commit que los corrigió. «Pedido en piso» es lo que Edgar reportó en la prueba de campo.

| Hora | Qué pasaba | Efecto en el piso | Arreglo | Commit |
|---|---|---|---|---|
| 11:33 | Con red lenta, cada escaneo esperaba al servidor | ~1.8 s por escaneo con 1.5 s de red | El teléfono reconoce el código con el catálogo del folio guardado; el servidor tiene tope de 2.5 s | `0bf640aa3` |
| 11:44 | Cambiar de anaquel exigía lector físico | Quien sólo tenía el teléfono no podía decir dónde estaba | La ventana «Tu anaquel ahora es» lee la etiqueta con la cámara | `a28a81b5b` |
| 12:14 | «Contado en otra unidad» siempre preguntaba «total en piezas» | Pedía piezas para un producto que se cuenta en kilos (Montes Divertifiesta) | Pregunta en la unidad base de Kepler de cada producto | `9c46aa4f1` |
| 12:28 | Con el lector Eyoyo (teclado físico) Android esconde el teclado de la pantalla | No había cómo escribir la cantidad | Teclado numérico propio de la app | `721de93cf` · `3ab98b6f0` |
| 12:48 | El teclado del teléfono tapaba «Anotar»; los botones − / + medían 36 px | Toques fallidos y el botón principal fuera de la vista | `interactive-widget=resizes-content`, botones de 54 px, Enter dice «Listo» | `61808b6a9` |
| 13:34 | La unidad del conteo no salía de la ficha de Kepler de la sucursal; sin unidad se inventaba «piezas» | En el folio de prueba, 17 de 143 productos (12 %) ofrecían otra unidad: pastas en KG salían «PZA» | La unidad sale de `kdii` de la 04; sin unidad, no se inventa | `d90312708` |
| 13:41 | La vuelta no terminaba hasta contar cada producto | «No deja pasar al paso 2»: frenaba por 34 de 143 productos no encontrados, contradiciendo el cuadre a cero | La vuelta termina con los anaqueles cerrados; lo no encontrado pasa a cero | `18f435bf7` |
| 13:45 | Al reabrir la app, el contador regresaba a «iniciar conteo» y perdía la lista de lo anotado | «Se cierra y muchas veces regresa a iniciar conteo» | Retoma su jornada y su anaquel; la lista sobrevive en el teléfono | `a446ab3f7` |
| 14:09–15:46 | Personas del equipo sin permiso de contar o supervisar | 11 contadores con la cuenta de RH inactiva; 3 supervisores sin CONTAR; Diana Venegas se sumó a media cuenta | Permisos por persona, temporales para el folio, sin credenciales en el repo | `82935c1a2` · `6cc6e1dee` · `742c74931` · `06c236f62` · `93a58ae2e` |
| 14:27–14:30 | El folio de prueba (INV-2026-00021) chocaba con el real por el candado de «SKU en dos folios vivos» | No se podía abrir el real con la capacitación abierta | Un folio de prueba no ajusta, así que convive con el real | `eeeaa6b2e` · `4a56daa57` |
| 15:24 | «Mi trabajo» no llevaba al conteo a quien sólo tenía la clave CONTAR | «A todos les sale eso» al abrir la app | Aviso «Tienes el conteo X abierto · Contar» | `e9be31cbe` |
| 15:38 | La cola mandaba a todos al pasillo A | 14 de 14 contadores en TA01–TA14 y cuatro supervisores sin nadie | Reparte al pasillo con menos gente, y dentro, en orden de recorrido | `b51e73d84` |
| 17:32 | El supervisor sólo veía la vuelta 1 de su zona; «Asignar» no veía el permiso por persona | La 2.ª vuelta se adelantó y quedaron 9 anaqueles de la 1.ª abiertos sin que nadie los viera; Ale y Dulce salían sin supervisor; 31 productos anotados «sin nombre» | El supervisor ve cualquier vuelta; el contador busca por nombre antes de anotar sin nombre; el capitán se cambia desde la pantalla | `49704adaf` |
| 17:46 | La siembra del folio apartaba las promociones | 30 promociones con existencia en Kepler (358 piezas, armadas en TB13/TB14 nivel 6) no estaban en el folio | Entran al folio | `66b7b4826` |
| 18:20 | La pantalla del folio recargaba ~1 MB casi cada segundo por supervisor; el contador recibía 403 al retomar | «Error al cargar avance / items» y la pantalla que se reiniciaba; 53 sin nombre, 0 resueltos | A lo más cada 10 s; la tabla sólo si se abre; nombrar uno nombra los iguales | `76710e8d7` |
| 18:34 | ⛔ **Cada despliegue recargaba a todos los contadores** al bloquear el teléfono o abrir la cámara (el service worker aplica la versión nueva cuando la pestaña se oculta) | La app «se recargaba sola a media cuenta»; tras la recarga, algunos anaqueles se recontaron y se sumaron dos veces (77 productos, sección 2) | Las pantallas de conteo declaran un candado de recarga segura; la versión nueva llega al salir. **En prod a las 18:40** | `91b9230e4` |

**Lo que enseña la tabla:**

- ⛔ **Desplegar durante el conteo es un riesgo por sí mismo.** Los arreglos de 17:32 a 18:34 se soltaron con
  la gente contando, y cada soltada recargaba todos los teléfonos hasta que entró `91b9230e4`. Desde
  ahora el candado existe; aun así, **durante un conteo sólo se suelta lo que arregla el conteo**.
- **Los permisos se prepararon el mismo día.** 11 personas tenían la cuenta de RH inactiva. El equipo y sus
  cuentas se tienen que verificar **el día anterior**.
- **La prueba de campo de la mañana sirvió**: siete de los catorce arreglos salieron de ella, antes de
  abrir el folio real.

## 1b · Errores que reportó la operación (Edgar, 3-dic)

Lo que vivió el piso y no quedó en ningún commit. Cada renglón dice qué se pudo **medir** en prod (sólo
lectura, folio INV-2026-00023) y qué no. ⚠️ La causa de varios es **probable, no confirmada**: se marca así.

| # | Error reportado | Lo medido | Causa | Estado |
|---|---|---|---|---|
| 1 | **Roles: se les dio acceso pero no podían entrar si no se escribía la dirección a mano** | El acceso se dio **por persona** y temporal (`82935c1a2`, `6cc6e1dee`, `742c74931`, `93a58ae2e`), no por rol. A las 15:24 «Mi trabajo» empezó a llevar al conteo a quien tiene un folio vivo (`e9be31cbe`) | Probable: el menú se arma con los permisos del **rol** y no ve el permiso por persona; la ruta sí lo acepta, por eso entraban escribiendo la dirección. El permiso llega por tres vías y el menú mira una | ⬜ Verificar que el menú lea las tres vías; probarlo con una persona con permiso sólo por persona |
| 2 | **Sin red, no reconocía el producto** | **NO MEDIDO**: el escaneo que no se reconoce en el teléfono no deja rastro en el servidor | Probable: el catálogo del folio no estaba descargado en ese teléfono (se descarga al entrar con red) o el código no estaba en el catálogo (53 «sin nombre» a las 18:20; ninguno en Kepler) | ⬜ El teléfono debe decir «sin catálogo descargado» antes de empezar, y bloquear el inicio sin él |
| 3 | **Se borraban productos automáticamente** | **284 «deshacer» llegaron al servidor** (6 % de 4,687 capturas), todos de la misma persona que capturó; 186 de ellos un minuto o más después de la captura (23, más de 10 minutos). Hay ráfagas de 3–4 en el mismo segundo | Tres caminos borran en el teléfono y **sólo el primero deja rastro**: (a) el botón «Deshacer» de la lista; (b) «Deshacer» de algo que todavía no subía lo **quita de la cola sin avisar al servidor**; (c) una captura que el servidor rechaza (p. ej. por cambio de vuelta, renglón 5) se **descarta en el teléfono**. Lo de (b) y (c) es invisible para auditar. Las ráfagas son la cola al reconectar, no toques | ⬜ Registrar en el servidor **todo** lo que el teléfono descarta o quita, con su motivo; «Deshacer» con confirmación de qué renglón se borra |
| 4 | **No apareció el historial general de lecturas** | El rastro por producto existe (`inventory-trail`); el avance por recorrido (`GET :id/aisle-progress`) **no lo llama ninguna pantalla** (ya anotado en `[ICR.M19]`) | Se construyó la lectura y no se conectó a la pantalla | ⬜ Historial general (quién leyó qué, dónde, cuándo) visible para el supervisor |
| 5 | **Falla de sincronización cuando el contador pasa a la segunda vuelta sin que el supervisor autorice** | La 2.ª vuelta empezó a las 16:46 mientras la 1.ª seguía abierta; quedaron 9 anaqueles de la 1.ª abiertos (`49704adaf`) | La vuelta avanza **por anaquel** en el teléfono, sin la autorización del supervisor; lo capturado en una vuelta que el servidor ya no acepta se rechaza y se descarta (renglón 3, camino c) | ⬜ El paso a la 2.ª vuelta lo autoriza el supervisor y el teléfono no lo adelanta; lo rechazado se avisa al contador |
| 6 | **Errores de diseño en teléfonos** | Corregidos el mismo día: teclado que tapaba «Anotar», botones de 36 px, teclado oculto con el lector, colores rotos en oscuro, cambio de anaquel sin lector (sección 1) | El diseño se probó en navegador, no en los teléfonos reales con lector | ⬜ Prueba en los teléfonos reales del equipo antes del siguiente inventario; ⚠️ lo que Edgar vio y no esté en la sección 1 falta listarlo |
| 7 | **Unidades de medida** | En las capturas quedaron unidades **no normalizadas**: «500» (36), «250» (10), «400» (2) como si fueran unidades, y «CAJA» (15), «PAQUETE» (3), «KGS» (4) junto a CJA, PAQ y KG. Además: 38 productos caja contra paquete, 13 sin equivalencia, 17 de 143 con unidad equivocada en la prueba | La unidad se tomaba del texto de la ficha sin normalizar; la escalera de presentaciones del producto no siempre está completa | ⬜ Unidad sólo de una lista cerrada; sin equivalencia no se deja capturar en esa unidad |
| 8 | **Consumo de batería** | **NO MEDIDO** (no hay telemetría de batería) | Probable: la pantalla del folio recargaba ~1 MB casi cada segundo hasta las 18:20 (`76710e8d7`), más la cámara para las etiquetas y el reintento de la cola | ⬜ Medir en un teléfono real una hora de conteo; bajar sondeos cuando la pantalla no está visible |
| 9 | **El modo sin red falló** | 174 capturas subieron **más de 1 minuto tarde**: 8 más de 5 minutos y 3 hasta **1 h 53 min** después (hora del teléfono contra hora del servidor) | Probable: la cola sólo se vacía con la app abierta; con el teléfono bloqueado o la app en segundo plano, lo capturado espera | ⬜ La franja «Faltan N por subir» siempre visible; no dejar terminar la vuelta con cola sucia (`[ICR.M5]`) |

**Otros que aparecieron al revisar:**

- **Lo descartado en el teléfono no existe para el servidor** (renglón 3): hoy no se puede saber cuántas capturas se
  perdieron así. Es el mismo patrón que «cero filas por defecto es indistinguible de cero por desuso».
- **El reemplazo de una captura vieja por una más nueva** (`replace`, 92 capturas) se resuelve en el teléfono por el
  orden de sincronización: dos teléfonos sin red pueden decidir distinto.
- **La barra de avance del supervisor** cuenta sólo la 1.ª vuelta (`[ICR.M19]`): llega a 100 % con la mitad del
  trabajo.

## 2 · Errores de captura

Se compararon las dos vueltas anaquel por anaquel y se corrigieron unos 400 productos con errores
evidentes. Las correcciones viven en el reporte de diferencias; **no se escribieron en el sistema como
si fueran conteos**.

| Error | Productos | Ejemplo | Qué lo debe impedir |
|---|---:|---|---|
| Una vuelta dio un anaquel por terminado sin acabarlo | 112 | En un anaquel de bodega se dejó de contar a la mitad todo el Altos | ⬜ No cerrar un anaquel si la otra vuelta encontró producto ahí y ésta no |
| El mismo producto anotado en dos anaqueles en la misma vuelta | 84 | Halls, Clorets y Trident en su anaquel y otra vez en otro | El aviso «también está en…» (`[ICR.Z1.13]`) existe; falta medir si se leyó |
| Capturado dos veces | 77 | Anaqueles recontados tras las recargas de la app | `91b9230e4` quita la causa; ⬜ avisar cuando alguien recaptura lo que ya contó |
| Unidad equivocada | 38 | Milky Way: 19 paquetes anotados como cajas, unas 3,600 piezas de más | ⬜ Quitar la opción de unidad que permitió caja contra paquete |
| El total cuadra, pero cada vuelta lo anotó en otro anaquel | 13 | Sin efecto en el monto | — |
| Sabor cruzado | 12 | Duvalín trisabor anotado como avellana-fresa | Familias de productos parecidos (`[ICR.Z0.6]`) |
| Tecla repetida | 1 | Altos 80×120: 22 bultos en lugar de 2 | `[ICR.M14]` topa el disparate, no el «22 por 2» |

Además quedaron **209 productos** donde las dos vueltas no coinciden y no hay error visible. Ahí se tomó la
lectura más cercana a Kepler, una decisión que mueve el resultado **hasta en $45 mil a costo**.

## 3 · Errores de proceso

- **Se cerró sin firmar el acta de cobertura**, por instrucción de Edgar, con pendientes abiertos. Los 208
  productos contados en una sola vuelta se tomaron como buenos.
- **657 productos que nadie encontró en ninguna vuelta** ($78 mil a costo, la mitad del faltante). Pueden
  ser mercancía que no está, que está en un lugar que no se contó, o que Kepler trae de más. El reporte
  recomendó recontarlos antes de ajustar; **el ajuste se aplicó sin ese reconteo**, cuando Edgar pidió
  aplicarlo el 3-dic. Si aparecen, entran como sobrante en un ajuste posterior.
- **737 diferencias sin causa** (4 con causa al cierre). Sigue abierto quién las firma: el supervisor de la
  sucursal o la gerencia de zona.
- **Productos «sin nombre»**: 31 a las 17:32 y 53 a las 18:20. Ninguno estaba en Kepler, y muchos tenían cara
  de etiqueta de precio y no de código del producto.

## 4 · Errores al aplicar el ajuste en Kepler (3-dic)

### 4.1 ⛔ El escritor no movía la existencia

El primer ensayo falló con «permiso denegado a la tabla `kdil`». Al investigarlo apareció lo grave:
**Kepler 04 no tiene ni un disparador, regla ni función.** La existencia (`kdil`), el kárdex (`kdij`) y la
valuación (`kdik`) los mueve el programa de Kepler, no la base. El escritor de la Suite insertaba el acta,
la entrada y la salida, y **no movía ni una pieza**.

- **Arreglo:** el escritor deja también el kárdex, la existencia y la valuación como el programa. Las
  reglas salieron por ingeniería inversa de 2,240 renglones de los inventarios de marzo, junio y
  septiembre (anexo de anatomía §8), con permisos por tabla (`icrk8_inventario_fisico.sql`). Commit
  `57a6b159b`.
- **Lección:** que el INSERT funcione no prueba que el ERP quedó bien. El ensayo ahora mide el saldo de
  cada producto **dentro** de la transacción.

### 4.2 Redondeo a 2 decimales en una base que guarda 3

El ensayo completo dio 4 productos a granel con 0.002–0.005 de diferencia (por ejemplo, 8.092 kg contra
8.09). El control por producto los encontró; un total no los habría visto. Ahora la diferencia va a 3
decimales: `d4b223cd1`.

### 4.3 La fecha: el ajuste quedó con fecha del 3-dic

Se fechó el 3-dic, una decisión de desarrollo, para que el kárdex siguiera el orden real. Estaba mal: el
inventario es del cierre del 2-dic. Antes del ajuste se vendieron 18 tickets esa mañana con la existencia
vieja:

- 24 productos ajustados en 28 renglones;
- 3 quedaron en negativo sin deberlo;
- su costo de venta salió del promedio anterior.

**Arreglo:** el ajuste se llevó a **2-dic 19:06**, la hora en que terminó el conteo. Sólo cambiaron
fechas y la existencia previa del kárdex; ninguna cantidad ni importe. Script `refechar.js` (`701da5e14`),
con permiso por columna. Verificado en los 1,230 productos.

⚠️ El costo de esas 18 ventas ($2,914.57 a precio) **quedó con el promedio de antes**. No se reescribe.

**Lección:** el ajuste lleva **la fecha del corte**, siempre, y se aplica **antes de abrir** la sucursal
al día siguiente.

### 4.4 Lo que no entró al ajuste

Quedaron fuera, declarados:

- 13 productos sin equivalencia de unidad (hoja de reconteo);
- 10 sin ficha `kdii` en la 04;
- 7 que nunca tuvieron existencia en la 04 (33011, 70114, 02130, 99385, 33021, 33059, 40081).

## 5 · Qué falta antes del siguiente inventario

| | Qué | Por qué | Estado |
|---|---|---|---|
| 1 | No cerrar un anaquel si la otra vuelta encontró producto ahí y ésta no | 112 productos de la sección 2 | ⬜ |
| 2 | Avisar cuando un contador recaptura lo que ya contó | 77 productos capturados dos veces | ⬜ |
| 3 | Quitar la opción de unidad que permitió caja contra paquete | 38 productos, ~3,600 piezas de más en un solo caso | ⬜ |
| 4 | Reabrir un anaquel desde la pantalla, sin intervención técnica | Hoy requiere a desarrollo | ⬜ |
| 5 | Cuentas y permisos del equipo verificados **el día anterior** | 11 cuentas inactivas descubiertas el mismo día | ⬜ proceso |
| 6 | Durante el conteo, sólo se suelta lo que arregla el conteo | Las soltadas recargaban los teléfonos | ⬜ proceso |
| 7 | El ajuste se aplica con fecha del corte y antes de abrir la sucursal | Sección 4.3 | ⬜ en el escritor: hoy la fecha la pone quien lo corre |
| 8 | Que la Suite registre los folios de Kepler en el folio del inventario | El ajuste se aplicó desde `md`, no por la pantalla | ⬜ |
| 9 | Rotar la contraseña del superusuario `sa` de Kepler | Se usó para los permisos y quedó escrita en una conversación | ⬜ Edgar |
| 10 | El menú muestra el conteo a quien tiene el permiso por persona | Sección 1b, renglón 1 | ⬜ |
| 11 | Sin catálogo descargado no se empieza a contar | Sección 1b, renglón 2 | ⬜ |
| 12 | Todo lo que el teléfono quita o descarta queda registrado en el servidor con su motivo | Sección 1b, renglón 3: hoy es invisible | ⬜ |
| 13 | Historial general de lecturas en la pantalla del supervisor | Sección 1b, renglón 4 | ⬜ |
| 14 | La 2.ª vuelta la autoriza el supervisor; el teléfono no la adelanta | Sección 1b, renglón 5 | ⬜ |
| 15 | Unidad de una lista cerrada | 70 capturas con unidades no normalizadas | ⬜ |
| 16 | Prueba en los teléfonos reales del equipo, con lector, una hora de conteo (batería incluida) | Sección 1b, renglones 6 y 8 | ⬜ proceso |
