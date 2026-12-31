# ICR · Anexo «La cadena de fallas del levantamiento, y qué la habilitó en el sistema»

> **Pedido de Edgar, 2026-12-03:** *«no nos basemos en el resultado, sino los procesos que se
> llevaron mal, los errores en sistema que llevaron a generar ese resultado erróneo»* — sobre el
> folio **INV-2026-00023** (Yurécuaro, 2-dic-2026), primer ensayo del inventario total con cuadre a
> cero. Lo que sigue **no argumenta con el monto**: el monto es la consecuencia, no la causa.
>
> Todo lo de acá se midió en **prod viva** (`pg-prod`, sólo lectura) el **2026-12-03**.

---

## S. El seguimiento después del inventario (2026-12-09)

> **Pedido de Edgar, 2026-12-09**, después de cerrar INV-2026-00027 (La Piedad Abastos) «tal cual»: *«dime cómo le
> damos seguimiento tanto en sucursal como en Prevención»*. De Prevención: *«únicamente necesita ver el seguimiento de
> sus diferencias: cuadra o no cuadra; una vez la sucursal termine de contar, hacer la rectificación»*. Y del alcance:
> *«no mandar a recontar todo… darle prioridad a los A»*. Las dos pantallas se diseñaron en el tablero «Seguimiento del
> inventario: sucursal y Prevención» (privado de Edgar).

```
FICHA: Seguimiento después del inventario
1. Acto:       Prevención rectifica en Kepler cada producto A con diferencia del inventario, con lo que la sucursal
               encontró al recontar.
2. Quién:      la sucursal, 1 o 2 personas que no contaron ese producto en el inventario, en el celular, en piso y
               bodega · Prevención, 2 auxiliares, en la computadora · Dirección, que firma el cierre del inventario.
3. Cuándo:     en los 7 días después del cierre (Abastos: al 16-dic). No es un evento con gente a la vez.
4. Tamaño:     grande: dos papeles, escribe cantidades y la rectificación escribe en Kepler.
5. Datos:      la clase del cierre (`close_class`) y lo contado según el modelo (`close_counted_qty`), en
               `commercial.inventory_count_items`; Kepler al corte (`expected_qty`); el costo que guardó el cierre
               (`unit_cost`, sin IVA); la clase ABC del almacén (`analytics.v_abc_class`, la de hoy); quién contó y
               dónde (`inventory_count_scan_log` y los recuentos hechos); dónde dice el mapa que vive
               (`v_product_bin_location`); la escalera de unidades (`v_product_unit_ladder`). Toda cantidad, en la
               unidad base del producto.
6. Heredado:   las clases y el modo «tal cual» del cierre (`cierre-con-ajuste.ts`); los recuentos del 13+13
               (`inventory_count_recounts`: quién toma qué y a quién excluye), y el folio cerrado conserva 2,263
               abiertos, 21 tomados; el escritor de inventario en Kepler (ensayo con ROLLBACK y refechado); la hoja
               «ALEATORIO» que se usa hoy.
7. Decisiones: DS1–DS8, abajo; falta DS6. No resuelve la causa de un faltante (robo, error de captura): eso es el
               expediente de Prevención (§4).
8. Rebanadas:  C0, la lista derivada (en código) → C1, la siembra al cerrar, con un dueño por producto y la
               cancelación de lo abierto → C2, la API (lista, ficha, captura, rectificar) → C3, el celular de la
               sucursal y la tabla de Prevención → C4, la rectificación escrita en Kepler, con su ensayo. Abastos primero.
9. Pruebas:    el cierre contra base real (`clase-del-cierre.it.spec.ts`, con dos pruebas negativas); la vista contra
               prod en sólo lectura, con 5 productos de respuesta conocida y dos negativas; en C1 y C2, dos personas
               sobre el mismo producto, quien contó no recuenta y una persona que se detiene; el simulacro con
               Prevención en Abastos antes de la primera rectificación.
```

**Las decisiones** (Edgar, 2026-12-09):

| # | Decisión | Estado |
|---|---|---|
| **DS1** | Entra a la lista lo que tiene una diferencia de **$500 o más sin IVA**, al costo que guardó el cierre; lo que no tiene valor medible (sin costo, o con la unidad en duda) entra | Aprobada |
| **DS2** | Sólo productos **A** de la clase ABC del almacén: los que se escribieron a cero se **buscan**; los contados una sola vez y los que se quedaron como Kepler se **recuentan** | Aprobada |
| **DS3** | La sucursal tiene **7 días** | Aprobada |
| **DS4** | Prevención rectifica; la Suite lo escribe en Kepler esa noche, después de un ensayo | Aprobada |
| **DS5** | Lo gestionan las **2 auxiliares de Prevención** | Aprobada |
| **DS6** | **Dueño y fecha de cierre** | ⛔ **Falta** |
| **DS7** | La hoja «ALEATORIO» sigue **un mes en paralelo** | Aprobada |
| **DS8** | Lo **B y C** que se escribió a cero se queda como merma, sin buscarlo | Firmada |
| **DS9** | Prevención rectifica **producto por producto**, en cuanto llega su recuento; no espera a que la lista termine | Firmada (10-dic) |
| **DS10** | Se rectifica sólo lo **A**: contar y rectificar lo de poco valor es trabajo de más | Firmada (10-dic) |
| **DS11** | Sistemas corre el **ensayo** con ROLLBACK desde `md`; si el control por producto sale verde, **lo aplica** y avisa. La primera vez, con el sí de Edgar | Firmada (10-dic) |
| **DS12** | El documento en Kepler lleva **la fecha del día en que se escribe**, no la del corte: la rectificación es contra el Kepler de ese día | Firmada (10-dic) |
| **Regla** | **Mal conteo**: lo que encontró la sucursal no coincide con lo que contó el inventario. **Diferencia**: coincide, y la diferencia es real. **Rectificación**: lo que encontró la sucursal menos lo que Kepler tiene al recontar, para que la venta de esos días no cuente como diferencia | Confirmada |

**C0, en producción (2026-12-09):**

- `[ICR.SEG.0.1]` El cierre guarda en su columna la clase con la que decidió cada producto (`close_class`) y lo contado
  según el modelo (`close_counted_qty`). Antes la clase sólo vivía dentro del texto de la nota, y lo contado no se
  guardaba para lo que no se ajustó. La migración rellena la clase del folio que ya cerró desde su nota.
- `[ICR.SEG.0.2]` La vista `commercial.v_inventory_count_followup` dice de cada producto de un folio cerrado qué le
  toca (`buscar`, `recontar`, `merma`, `queda_kepler`, `sin_accion`), cuánto pesa su diferencia, quién lo contó, dónde
  se contó, dónde dice el mapa que vive y su escalera de unidades. Se consulta por folio **y** almacén.
- Medido en INV-2026-00027, en sólo lectura: la lista sale de **132 productos A**: 21 a buscar, 50 contados una vez y
  61 que se quedaron como Kepler. El tablero decía 138 porque usaba el costo escrito en Kepler y no aplicaba el corte a
  lo que se quedó como Kepler.
- En prod desde el 9-dic: las dos migraciones aplicadas una por una (la clase se rellenó en 3,198 renglones) y la vista
  real da lo mismo que la simulada: 3,198 renglones, 21 a buscar y 111 a recontar.

**⛔ Antes de C1, frena:**

- ~~El folio cerrado conserva 2,263 recuentos abiertos y 21 tomados por alguien.~~ `[ICR.SEG.1.0]` (9-dic): cerrar o
  cancelar un folio cancela sus recuentos vivos por los cuatro caminos que lo hacen (cierre del 13+13, reconciliar,
  cuadre a cero y cancelar), con una sola pieza (`cancelarRecuentosVivos`), y el motor ya no escribe en un folio
  cerrado o cancelado. Los que quedaron vivos de antes (INV-2026-00027 e INV-2026-00025) los cancela la migración
  `20261209181259` con el mismo motivo, probada contra base real: ninguno de los dos folios está en operación.
- ~~La regla (A y $500) está escrita en la vista, y la ley 5 pide que sea un dato con dueño y vigencia.~~ `[ICR.SEG.2]`
  (10-dic): la regla son tres preguntas a Dirección (`/admin/definiciones`), y la vista ya no decide: lee la siembra.

**C1, la siembra (2026-12-10):**

- Al cerrar un folio del 13+13, la sucursal recibe su lista: busca lo que se escribió a cero y recuenta lo que se
  contó una sola vez o se quedó como Kepler, de las clases y desde la diferencia que contestó Dirección. Lo que no
  tiene valor medible entra (DS1). Cada producto lleva excluido a quien lo contó en el inventario.
- Las tareas son recuentos, como los del 13+13, de dos listas propias (`seguimiento_buscar`, `seguimiento_recontar`):
  una sola por producto. El encabezado de la lista guarda con qué reglas se sembró y de qué respuesta salieron, cuándo
  vence y quiénes la llevan; se abre al sembrar y termina al contar lo último o al vencer.
- Prevención designa 1 o 2 personas. Cada producto queda con un solo dueño, nunca quien lo contó; quien ya tiene uno lo
  conserva; si una persona se detiene, se designa de nuevo sin ella y sus pendientes pasan a la otra. Lo que la otra
  contó en el inventario no lo puede recontar: se queda pendiente y se dice.
- Sin las respuestas de Dirección no se siembra, y el cierre lo dice sin dejar de cerrar. **Falta que Edgar conteste
  las tres preguntas.** Abastos ya cerró: su lista se siembra desde la API (C2).

**C2, la API (2026-12-10):**

- Prevención ve la bandeja (cada lista con cuántos productos cuadran, cuántos no y cuántos sin medir, y los folios
  cerrados sin sembrar), la tabla de un folio en el orden de valor más diferencia y la ficha de un producto: dónde dice
  el mapa que vive, dónde se contó, dónde lo encontró la sucursal, quién y el historial. Siembra un folio que cerró sin
  las respuestas de Dirección (Abastos) y designa a las personas.
- La sucursal ve sólo sus tareas, a ciegas: qué buscar y dónde dice el mapa que vive; ni Kepler, ni lo contado, ni la
  diferencia. Captura la cantidad, la unidad y la ubicación donde lo encontró.
- Cada recuento congela lo que Kepler tenía en ese momento. De ahí sale la **rectificación** (recuento menos Kepler al
  recontar), el **veredicto** (cuadra o no cuadra) y el **hallazgo** (mal conteo o diferencia, por la regla de arriba).
- La unidad sale **sólo del ODS** (Edgar, 2026-12-10): la escalera de la ficha de Kepler con su testigo de costo. Una
  unidad que el ODS no verifica se rechaza aunque exista en otra tabla.
- Si Kepler no se puede leer al recontar, la rectificación queda sin medir y se cuenta aparte, nunca como cero.

**C3, las pantallas (2026-12-10):**

- Prevención entra a `/almacen/seguimiento`. Arriba ve cuántos productos lleva contados la sucursal y cuándo vence,
  y quiénes los buscan, con cuántos tiene cada una. Debajo, la tabla en el orden de valor más diferencia: producto,
  UxC, sistema, conteo, lo que encontró la sucursal, diferencia, rectificación y si cuadra o no, y si fue mal conteo
  o diferencia. La ubicación no va en la tabla: al tocar un producto se abre su ficha, con lo que dice la sucursal,
  dónde dice el mapa que está y las cuentas en su unidad (Edgar, 2026-12-10).
- Desde ahí crea la lista de un folio que cerró sin sembrar, designa hasta dos personas y pasa los pendientes de una
  a la otra en un clic. La lista de personas pone primero a las designadas y a las de la sucursal, y dice cuántos
  productos no puede contar cada una.
- La sucursal entra desde «Mi trabajo», que le avisa cuántos productos tiene por buscar y cuándo vence. Ve un
  producto a la vez, a ciegas: dónde buscarlo, la cantidad con las unidades del ODS y su total, dónde estaba, y
  «Guardar conteo» o «No está».
- El permiso de gestionar se reparte a las dos auxiliares de Prevención (DS5), que tienen que volver a entrar.

**C2b, la rectificación (2026-12-10):** `[ICR.SEG.5]`

- Prevención rectifica un producto con un clic, y lo deshace con otro mientras no haya salido. La rectificación (lo que
  encontró la sucursal menos lo que Kepler tenía al recontar) se suma a un lote abierto del seguimiento: **entrada**
  (N-A-30) si sobra, **salida** (N-D-30) si falta. Es el mismo lote que ya lleva el ajuste del cierre, con su propia
  sección: el cierre no lo ve ni lo toca.
- El renglón dice de qué recuento salió, en la unidad base de Kepler y con el costo del resolvedor único; sin costo
  confiable va sin importe y se declara. El recuento guarda quién rectificó, cuándo y en qué lote.
- No se rectifica lo que cuadra, lo que la sucursal no ha recontado, lo que no se pudo medir contra Kepler, ni el
  recuento propio. El doble clic no repite.
- Deshacer saca el renglón y renumera el lote; si se queda vacío, se borra. Lo que ya salió a Kepler no se deshace:
  se corrige con contraajuste.
- C3 (`[ICR.SEG.6]`, 2026-12-11): en la tabla de Prevención, «Rectificar» aparece sólo en el producto que el servidor
  acepta; la ficha dice en qué documento quedó, si ya salió a Kepler y, mientras no, ofrece «Deshacer». Donde no se
  puede, dice por qué en una frase.
- C4 (`[ICR.SEG.7]`, 2026-12-11): los lotes de la rectificación se descargan y se acusan desde la pantalla del ajuste,
  en su propio bloque, y no tocan las cifras del cierre. Descargar los congela con la fecha del día (DS12). Sistemas
  arma la entrada del ensayo con `armar-seguimiento.js` (sólo lectura, dentro del pod), con la marca `<folio>-R<n>`,
  y corre `ensayo.ts` desde `md`: primero con ROLLBACK y, si el control por producto sale verde, lo aplica (DS11);
  la primera vez, con el OK de Edgar. El ensayo rechaza un renglón cuya unidad no es la de la ficha de Kepler.
- Lo que falta: la primera vuelta real, con la lista de Abastos sembrada (espera las tres respuestas de
  `/admin/definiciones`).

**Lo NO MEDIDO:**

- La vista no existe en la base de pruebas del CI, porque ahí no existe la clase ABC: se verificó sólo leyendo prod.
- La clase ABC es la de hoy, no la del día del cierre: la lista se fija al sembrarla (C1).
- La siembra se probó contra una base desechable con el simulador de piso; ni con Abastos ni con personas.
- En INV-2026-00027, lo contado de lo que no se ajustó sale de la primera captura (`count_1`), porque el cierre todavía
  no lo guardaba. La vista lo dice en `counted_source`.
- La rectificación ya se arma en su lote (C2b), pero todavía no se escribe en Kepler (C4): ensayo desde `md` y, la
  primera vez, el sí de Edgar. El lote abierto lleva la fecha del día de la última rectificación; al escribirlo, lleva
  la del día en que se escribe (DS12).
- La rectificación se probó contra una base desechable con el rol de la app (8 pruebas y dos negativas); ni con
  Abastos ni con una auxiliar de Prevención.
- El botón «Rectificar» se probó con la pantalla montada y el HTTP falso; nadie lo ha usado con la cuenta de una
  auxiliar de Prevención, ni a 390 px.
- El control de unidad del ensayo no tiene prueba automática (necesita la base de Kepler): su negativa se hace en el
  primer ensayo, con un renglón de unidad equivocada a propósito.
- La API se probó contra una base desechable con el rol de la app, y la batería del inventario la corrió verde en el
  CI; ni con Abastos ni con una persona en su celular.
- ~~**Alto: las pantallas (C3) están sin validación visual.**~~ Edgar las miró el 10-dic: el alto se levanta. Falta que
  las use su papel con datos reales (Abastos), y eso espera las tres respuestas de Dirección.
- El permiso de gestionar de Prevención también abre a las auxiliares los expedientes, el monitoreo y el riesgo.

### S.2 Recontar más rápido: varias unidades y el recorrido por pasillos (2026-12-18)

> **Pedido de Edgar, 2026-12-18**, sobre «Buscar y recontar»: *«necesito que aquí podamos agregar una o más unidades de
> medida: puede haber una caja y 2 paquetes. Y que cada pasillo sea un paso: hoy confunde ir a buscar uno por uno, y
> tendré que moverme de tienda a bodega y luego bajar a tienda; necesito contar primero toda la tienda y luego
> bodega»*. El «sí» a las dos rebanadas y a DS13–DS16, el mismo día.

**Lo medido antes (prod, sólo lectura):** la lista de INV-2026-00027 venció el 16-dic con **0 de 135 contados**. De
sus 135 productos, 48 están sólo en tienda, 13 sólo en bodega, **58 en las dos** y 16 sin ubicación en el mapa. La
lista va en orden de valor de la diferencia, no de lugar: con un producto a la vez y «cuenta todo, esté donde esté»,
cada uno de los 58 es un viaje entre tienda y bodega. El mapa de la sucursal trae, en cada ubicación de la lista, la
zona (tienda o bodega), el pasillo, el rack, el nivel y el orden del recorrido (`warehouse_bins.pick_sequence`). La
captura con varias unidades ya existe en el conteo del 13+13 (`[ICR.Z1.4]`); el seguimiento no la usaba.

```
FICHA: Recontar más rápido en el seguimiento
1. Acto:       la sucursal recuenta su lista en un solo recorrido (toda la tienda, luego la bodega), y en cada lugar dice
               lo que hay con las unidades en que lo ve («1 caja + 2 paquetes»).
2. Quién:      la persona designada, en su celular · Prevención lee el recuento y su nota.
3. Cuándo:     en el plazo de la lista. No es un evento con gente a la vez.
4. Tamaño:     mediano: dos papeles, escribe cantidades y cambia lo que Prevención lee. No escribe en Kepler.
5. Datos:      la ficha de Kepler de la sucursal (ODS) para cada factor; el mapa (`warehouse_bins`: zona, pasillo, rack,
               nivel, `pick_sequence`); los recuentos del seguimiento (`inventory_count_recounts`).
6. Heredado:   el contrato de `contar()` (una cantidad y una unidad), su nota y su lectura en Prevención
               (`lineaDeHistoria`); la regla del doble clic (misma suma en la unidad base = la misma captura).
7. Decisiones: DS13–DS16, abajo.
8. Rebanadas:  R1, varias unidades en una captura (`[ICR.SEG.13]`) → R2, el recorrido por pasillos con lo contado por
               lugar y sumado (`[ICR.SEG.14]`).
9. Pruebas:    la conversión, pura y contra la base real; la pantalla montada; la simulación con el bundle de prod y la
               API simulada, con sus fallas; una persona de la sucursal antes de anunciarlo.
```

**Decisiones de Edgar (2026-12-18):**

- **DS13.** Se cuenta por lugar y el sistema suma: un producto que está en tienda y en bodega se cuenta en las dos
  paradas, y su recuento cierra cuando se contaron todas.
- **DS14.** El orden es la tienda completa y luego la bodega; dentro de cada zona, por pasillo y en el orden del mapa.
- **DS15.** Lo que no tiene ubicación en el mapa y lo de «búscalo» va al último paso, «Lo que no tiene lugar».
- **DS16.** Primero en el seguimiento; después la misma pieza va al Recontar del 13+13, que hoy también pide «cuenta todo,
  esté donde esté».
- Pendiente de Edgar: volver a abrir la lista de La Piedad (a quién y con qué plazo) cuando esté R2.

**R1, varias unidades en una captura (`[ICR.SEG.13]`):**

- C1/C2: `contar()` acepta `parts` («1 CJA + 2 PAQ»); cada parte se convierte con el factor de la ficha del ODS y se
  guarda la suma en la unidad base (factor 1). Una unidad sin equivalencia se rechaza; la forma mala, antes de abrir la
  transacción. La nota dice las partes: «contó 1 CJA + 2 PAQ (352 PZA)». Repetir la misma suma, dicha de cualquier
  forma, no duplica; otra suma se rechaza (`TAREA_YA_HECHA`).
- C3: «Agregar otra unidad» guarda lo tecleado como parte y propone la unidad siguiente; la cuenta dice el total
  («1 caja + 2 paquetes = 352 piezas»); «Quitar» deshace la última parte; «No está» no se ofrece con partes
  puestas. En Prevención, «Qué pasó» lee la nota con varias partes.
- La auditoría de la pantalla entera (agente nuevo, 18-dic) encontró dos maneras de perder o duplicar trabajo, ya
  corregidas y con su prueba negativa: la tecla «Listo» del teclado guardaba a medias (con varias unidades ya no
  guarda: lleva a «Guardar conteo»), y si la tarea dejaba de ser suya el producto siguiente heredaba las partes del
  anterior. Quedan para después: «Salir» no pregunta si hay algo tecleado, y el verde de «Listo: …» no se ha medido
  contra el contraste mínimo.
- **DS17 (Edgar, 18-dic): nunca se ata la captura a una unidad.** Lo que sigue a la primera parte puede ser piezas o
  paquetes, así que la pregunta no nombra una unidad («¿Y cuánto más encontraste?») y las unidades de la ficha siguen
  todas a la mano en cada parte. Los botones dicen sólo el código (PZA, PAQ, CJA; el medio kilo, «½ KG»); el nombre
  con su equivalencia («Cajas de 320 pz») va para el lector de pantalla. Vale también para el Recontar del 13+13 (DS16).

**R2, el recorrido por pasillos (`[ICR.SEG.14]`), construido el 18-dic (C0 a C3):**

- **Lo medido.** De los 135 productos de la lista de La Piedad, entre 69 y 115 tuvieron movimiento en Kepler cada día
  de las dos semanas anteriores (`kepler_ods.kdm2`, sucursal 02), unos 6 renglones por producto. Con la tienda completa
  primero y la bodega después (DS14), entre la parada en tienda y la de bodega de un mismo producto pasan horas, y en
  ese rato Kepler casi siempre se mueve: el recuento ya no se compara contra un solo momento de Kepler.
- **Dónde se guarda lo contado en cada lugar:** en la misma tabla de recuentos (`inventory_count_recounts`), como fila
  hija de la tarea (`parent_id`), con su ubicación (`bin_id`), su cantidad en la unidad base, su unidad y lo que
  Kepler tenía en ese momento (`book_qty`). Es el patrón que el 13+13 ya usa (`barrido_hallazgo`); no se crea otra
  tabla. La lista nueva es `seguimiento_parada`, **sin `item_id`**: así ningún lector que cuenta tareas por renglón del
  folio la confunde con una tarea. La migración `20261218141147_icr_seg_14_paradas_del_recorrido` sólo agrega el valor
  de la lista, la forma de una parada (`CHECK`) y una parada por producto y lugar (índice único): el doble toque no
  duplica.
- **Las paradas no se siembran: se derivan del mapa al leer** (zona, pasillo y `pick_sequence` de `warehouse_bins`), y
  sólo se escribe la fila cuando la parada ya se contó (nace `hecha`, una transición que el mapa de estados ya
  permite). Así no hay paradas pendientes que cancelar, vencer ni cuidar. La tarea cierra cuando todas las ubicaciones
  de su mapa tienen su parada; la suma va a la tarea, que es lo que Prevención ya lee y rectifica.
- **«Lo vi en otro lugar»** agrega una parada en esa ubicación; **«Lo que no tiene lugar»** es una sola parada sin
  ubicación. «No hay aquí» es una parada en cero.
- **Los lectores de la tabla** (revisión de los 14 archivos, 18-dic): la compuerta del inventario, el informe del
  folio y la vista del seguimiento excluyen el seguimiento con una lista negra que sale de una sola constante
  (`SQL_LISTAS_SEGUIMIENTO`), y la constante ya trae `seguimiento_parada`; la vista de quién contó pide `item_id`, que
  la parada no tiene. Ninguna vista se reescribe. La prueba contra base real lo comprueba: la persona que cuenta
  paradas no aparece entre quienes contaron el folio.
- **El servidor:** `GET follow-up-tasks/mine/route` da el recorrido (sólo lo que falta) y `POST
  follow-up-tasks/:taskId/stops` cuenta un producto en un lugar y devuelve el recorrido que queda. El conteo de uno por
  uno (`/count`) se niega para un producto que ya se empezó por lugar.
- **La pantalla** («Buscar y recontar», tipo `piso`, misma ruta): arriba y grande el pasillo («Tienda · pasillo A») y
  la ubicación; abajo el producto y la cantidad en las unidades de la ficha, mezcladas si hace falta (DS17). «Guardar
  conteo», «No hay aquí» (con confirmación), «Lo vi en otro lugar» (pide la ubicación). El cambio de pasillo se anuncia
  («Ahora: Bodega · pasillo A»), también al lector; y se dice a dónde se camina después. Un producto sin unidad en Kepler
  no atora el recorrido: «Seguir con otro». Reemplaza a la pantalla de uno por uno, ya retirada (abajo).
- **DS18, decidido (Edgar, 18-dic):** el recuento se compara contra Kepler en la última parada, como hoy, y Prevención
  ve en la fila cuánto se movió Kepler mientras se contaba, para decidir producto por producto (DS9) si rectifica.
  Cada parada ya guarda lo que Kepler tenía en ese momento (`book_qty`); falta pintarlo en la fila de Prevención (la
  diferencia neta entre la primera y la última parada). Las entradas y salidas por separado (`kdil` `c8`/`c9`) se dejan
  para después: la neta basta para avisar.
- ⛔ *Derogada el 28-dic por **DS24** (S.3).* **DS19, decidido (Edgar, 18-dic): el producto cierra cuando la persona termina el recorrido**, no al contar su
  última ubicación del mapa. Así, un producto de tienda que aparece en la bodega todavía se suma con «Lo vi en otro
  lugar». El recorrido termina cuando no le queda ninguna parada de un producto que se pueda contar (uno sin unidad en
  Kepler no lo detiene); entonces cierran todos los completos, con su suma y Kepler de su última parada. Si la lista
  vence antes, los completos cierran igual y sólo se cancelan los incompletos: un recorrido contado no se pierde
  porque la persona no llegó al final. Prevención ve «falta» sólo lo que tiene paradas por contar.
- **La pantalla de uno por uno se retiró** (Edgar, 18-dic). Sus pruebas de lógica de la captura mixta se mudaron a
  `captura-mixta.spec.ts`; lo que cuidaban sus pruebas de pantalla (número con signo, la tecla «Listo» con varias
  unidades, la lista vencida, el aviso que se queda en el producto) se volvió a probar en el recorrido.
- **Excepción a la veda, firmada por Edgar (19-dic).** La veda del inventario del 26-dic empezó el 19. Ese día se
  empujaron `df4147e3e` (DS19 y el retiro de la pantalla de uno por uno) y `79c90bd55` (el arreglo de la prueba del
  recorrido), sin contar antes los días a la veda. Tocan sólo el seguimiento (Buscar y recontar y el cierre de sus
  tareas), no el contador, Recontar, el panel 13+13 ni el servicio de conteo. Edgar los dejó como excepción; entraron a
  prod en `dbfb8ca50` (19-dic, 10:22). Lección: la prueba contra base real de `734140f5c` nació rota (le cambiaba la
  zona a una ubicación existente) y, por ser de la batería que frena el sello, dejó a prod en `316509e65` del 18-dic
  17:30 al 19-dic 10:22; una prueba de base real que no se pudo correr antes de empujar se declara así en el commit, y
  se vigila su primer CI hasta el sello.

### S.3 El seguimiento lo trabaja la sucursal entera (2026-12-27)

> **Pedido de Edgar, 2026-12-27**, al pedir que el módulo se mejore entero: *«quien cuenta? cualquier persona de la
> sucursal. debe funcionar en sincronía y sin errores que pasaron en el módulo de inventarios»*. El «sí» a partir el
> trabajo en rebanadas y a que de momento entre sólo la primera, el mismo día.

**Lo medido antes de decidir** (prod, sólo lectura, 2026-12-27):

- ⛔ **La pantalla del teléfono nunca se abrió en producción.** `GET follow-up-tasks/mine/route` —la llamada que sólo
  hace «Buscar y recontar»— tiene **un hit en toda la historia** de `analytics.ui_usage`, el de la sesión que auditaba.
  Cero `POST` a `/count` y a `/stops`. Las únicas escrituras del módulo fueron `seed` y `assignees`, de superadmin.
  La lista de INV-2026-00027 no venció porque la pantalla fuera mala: **venció porque nadie entró a ella**.
- ⚠️ **`follow-up-tasks/mine` no mide el módulo** y no debe usarse como señal de uso: tiene 8,150 hits y ~109 personas
  por día porque lo pide el constructor de «Mi trabajo» para todos (`mi-trabajo.component.ts:1025`).
- La designada entró a la Suite los cinco días hábiles del plazo y siguió entrando; la tarjeta de «Mi trabajo» estaba
  en prod desde el 10-dic (`c93ca5dc7`, el mismo commit que la llamada). **Vio el aviso y nunca hizo clic.**
- La mitad de las 135 tareas estuvo cuatro de los seis días a nombre de una persona con rol `sin_acceso` que llevaba
  una semana sin entrar. Se corrigió a mano el 15-dic con la nota «Sin entrar desde el 8 dic». **Nadie lo notó antes**:
  la bandeja no avisa que una designada no entra, y `designarPersonas` sólo valida `activo = true`.
- **La ceguera no bloquea el modelo nuevo.** En 8 Esquinas (sucursal 03), con 15 personas activas y 1,851 productos con
  captura, **cero productos quedan sin nadie libre; el mínimo son 13 libres de 15**, porque contaron 35 personas pero
  sólo 11 son de la sucursal. *Control* contra las 135 tareas reales de La Piedad con sus `excluded_user_ids` ya
  escritos: 16 personas, **mínimo 14 libres, cero sin nadie**, y la tarea más excluida tiene 5 fuera.
- La lista de 8 Esquinas será de **241 productos** (81 a buscar, 160 a recontar), medidos sobre la copia del cierre:
  unos 16 por persona.

**Lo que el modelo de hoy impide.** El seguimiento está construido sobre *«esta tarea es tuya»*: `designarPersonas`
(`seguimiento.db.ts:196`) acepta **una o dos personas** y reparte; el dueño vive en `inventory_count_recounts.taken_by`;
`listaYTareaVivas` (`seguimiento.service.ts:1089`) rechaza con `TAREA_NO_ES_TUYA` a quien no sea el dueño; y `misTareas`
sólo devuelve lo propio, sin pedir permiso de página porque **la llave es la designación**. Con la regla de Edgar, ese
guardia rechaza a todos.

```
FICHA: El seguimiento lo trabaja la sucursal entera
1. Acto:       cualquiera de la sucursal toma un producto pendiente del seguimiento y lo cuenta sin chocar con otro.
2. Quién:      quien cuenta (cualquiera de la sucursal con cuenta activa, celular o PDA) · Prevención, 2 auxiliares, en
               escritorio · el encargado de la tienda, que ahora responde por la lista. Entre 6 y 44 personas por
               sucursal; en 8 Esquinas, 15.
3. Cuándo:     al cerrar 8 Esquinas (INV-2026-00031). Es un evento con gente operando.
4. Tamaño:     GRANDE. Las cinco preguntas de A.5 dan sí: tres papeles; escribe cantidades con unidad; cambia el dueño
               y el vencimiento, que el cierre parcial ya lee; y se usa en un evento con gente a la vez.
5. Datos:      sin fuentes nuevas. Tareas de `inventory_count_recounts`; mapa y capturas de
               `v_inventory_count_followup`; unidades de la escalera de Kepler por el ODS; la sucursal de la persona de
               `identity.users.warehouse_code`. ⚠️ NO MEDIDO: 3 almacenistas activos no tienen sucursal anotada y sin
               ese dato no podrían contar.
6. Heredado:   la ceguera (`excluded_user_ids`) hoy se aplica SÓLO al repartir (`repartir()`, `seguimiento.ts:200`); el
               guardia de escritura no la mira. Quitar el reparto sin moverla la pierde sin que nada lo marque. · El
               cierre parcial lee `close_reason` y compara `due_at`. · El apartado de tareas y el aviso en vivo YA
               existen en el 13+13 (`InventoryMonitorGateway`): se reusan, no se hace una segunda pieza (ley 9).
7. Decisiones: DS20–DS23, abajo. Las técnicas las toma quien construye: toma atómica con caducidad; el aviso en vivo
               reusa el canal del inventario; la ceguera se mueve al UPDATE que toma; el teléfono manda siempre al
               servidor aunque el servidor rechace.
8. Rebanadas:  R1…R5, abajo. Sólo R1 entra para 8 Esquinas.
9. Pruebas:    cada rebanada contra base real con su negativa. La que falta hoy y la regla vuelve normal:
               DOS PERSONAS CONTANDO A LA VEZ en dos teléfonos (`[ICR.SEG.12]` la dejó declarada «sin ejercer»).
```

**Las decisiones de Edgar (27-dic).** Las cuatro, con la recomendación que aceptó:

| | Decisión | Qué cambia |
|---|---|---|
| **DS20** | **Cuenta cualquiera de la sucursal con cuenta activa.** Sin llave nueva: el alcance sale de la sucursal del usuario, en el servidor | se va designar a 1 o 2; la lista deja de ser «lo mío» y pasa a ser «lo que queda» |
| **DS21** | **El primero que abre un producto lo aparta**, y se suelta solo si no lo cuenta | toma atómica (`UPDATE … WHERE status='pendiente' RETURNING`) con caducidad corta |
| **DS22** | **El encargado de la tienda responde** por la lista; Prevención ve quién no ha entrado y cuántos días lleva | designar deja de ser el único aviso |
| **DS23** | ⛔ **Al vencer, la lista NO se cancela ni se cierra**: queda abierta, en rojo y visible hasta que una persona decida | `terminarSiToca` deja de cancelar lo vivo y de cerrar con `vencio_el_plazo`. Los 135 productos de La Piedad desaparecieron de la pantalla por esto |
| **DS24** (28-dic) | **El producto cierra en cuanto se cuentan todos sus lugares.** Reemplaza a DS19 | con DS20 el «recorrido» pasó a ser la lista de toda la sucursal y casi nada cerraba: Prevención leía «Contados 0 de 241» con 25 productos completos. El costo, aceptado: después de cerrar ya no se suma «Lo vi en otro lugar» desde el teléfono |

**Las rebanadas, en orden. Cada una se usa antes de abrir la siguiente:**

| | Rebanada | Capas | Estado |
|---|---|---|---|
| **R1** | **El trabajo se ve y se toma.** Se acaba el dueño fijo: cualquiera de la sucursal ve lo que queda, y quien abre un producto lo aparta con caducidad. La ceguera se mueve al UPDATE que toma | C0→C3 | ✅ **en prod el 28-dic 08:35** (`cd76269f4`, dentro de `904ccc1a5`) · mirado: S.3b |
| **R2** | **Dos al mismo tiempo no chocan.** Lo apartado y lo contado desaparece en vivo de la pantalla de los demás, reusando `InventoryMonitorGateway` | C2→C3 | ✅ **en prod el 28-dic 08:35** (`a086c4805`) · ⚠️ el aviso en vivo entre DOS teléfonos no se ensayó con dos personas: NO MEDIDO |
| **R3** | **Vencer deja de borrar** (DS23) y la lista tiene responsable (DS22); Prevención ve quién no ha entrado | C1→C3 | ✅ **en prod el 28-dic 08:35** (`ea5070a6f`) · mirado: S.3b |
| **R4** | **Nada se queda en el teléfono.** Lo que el servidor rechaza llega igual y se resuelve a la vista de Prevención, no dentro del celular (regla de Edgar del 27-dic) | C2→C3 | queda |
| **R5** | **Lo caro primero** en la bandeja de Prevención. En 8 Esquinas quedaron 537 productos sin recontar por falta de tiempo | C3 | ◐ **la parte principal ya estaba hecha**: la bandeja ordena por valor de la diferencia, de mayor a menor, y lo dice en pantalla. Medido el 28-dic: `variance_value` nunca es negativo en la vista (0 de 3,198), así que el orden no esconde lo caro de signo contrario. Queda que los 498 «no medidos» no encabecen la lista |

#### S.3b El primer día con gente: 8 Esquinas (2026-12-28)

Lo que la tienda encontró en la mañana, con su causa y su arreglo. Las cuatro fallas vivían entre piezas que por separado
pasaban sus pruebas; ninguna prueba abría dos teléfonos a la vez.

| Lo que se vio | Causa medida | Arreglo |
|---|---|---|
| Todos recibían el mismo producto | el servidor sabía apartar y la pantalla nunca lo pedía | `[ICR.SEG.21]`: el teléfono aparta lo que muestra |
| Dos personas seguían recibiendo el mismo | la pantalla pintaba y después apartaba, con hasta 10 s en medio; y lo contado a medias se soltaba a los 15 min (96 de 241 productos tienen más de un lugar) | `[ICR.SEG.22]`: se aparta en la misma transacción que arma la ruta; lo empezado se queda 8 h con quien lo empezó |
| El siguiente producto tardaba | la lista, 5.5 s en promedio, y guardar, 9.6 s: la vista de Prevención recalcula la clase ABC de todas las sucursales y se leía cuatro veces por conteo; cada lectura bloqueaba el folio; cada apartado hacía recargar a todos | `[ICR.SEG.23]`: lectura directa (4 ms contra 780 ms, sin diferencias en los 241) y sin candado al leer |
| Prevención leía «0 de 241» | DS19 y DS20 chocaban | DS24, `[ICR.SEG.24]` |

**Lo que queda:** todas las personas empiezan por el mismo pasillo (el orden DS14 es igual para todas); repartirlas por
pasillo está pensado y sin construir. Y R4.

#### Lo que R3 cambió, y lo que pide tu firma (2026-12-28)

**Vencer dejó de borrar.** Hasta hoy, cuando una lista pasaba su plazo, el sistema marcaba `cancelada` todo
lo que nadie había contado y cerraba el encabezado con `vencio_el_plazo`. Eso fue lo que hizo desaparecer de
la pantalla los **135 productos de La Piedad** sin que una sola persona los hubiera mirado. Desde R3 la lista
vencida **sigue abierta, con su trabajo intacto**, y sólo se cierra sola cuando se contó todo; cerrarla antes
es un acto de una persona, no del reloj.

**Quién responde, sin migración.** El responsable es el encargado activo de esa sucursal, **derivado** de la
tabla de personas: si cambia el encargado, cambia el responsable, sin que nadie lo mantenga. Medido en prod el
28-dic: las ocho tiendas tienen encargado anotado (8 Esquinas, **Veronica Magana Corona**); la 01 y la 05
tienen dos, y las dos se nombran. Si una sucursal no tuviera, la pantalla lo **declara** en vez de inventar
un responsable.

**Prevención ve quién no entró.** En el selector, cada lista lleva su cola: «VENCIDA, nadie contó», «vencida»,
«sin empezar». Al abrirla, un aviso en rojo dice cuántos días lleva vencida, cuántos productos siguen
pendientes y quién responde.

⛔ **El instrumento casi nace ciego, y el control lo salvó.** La primera versión medía «alguien entró a
trabajar» por la columna de la toma. Medido en prod: en La Piedad **134 de 135 tareas tenían esa columna
llena** —de la designación, no del trabajo— y **cero capturas**. Con esa señal, el caso que el aviso existe
para encontrar habría salido pintado como «en curso». El pulso se mide por la **captura real**.

⚠️ **Lo que necesita tu «sí» antes de empujar R3.** Hay una prueba en `main`
(`siembra.it.spec.ts`, «al vencer cancela lo que nadie contó») que afirma, punto por punto, la regla que
acabás de derogar con DS23. Corrida contra base real hoy, falla así: *«esperaba terminada, vino abierta con 80
vivas»* — es decir, **falla porque DS23 funciona**. La ley 16 dice que la sesión que implementa no cambia una
prueba que ya existía sin pedirlo, así que **quedó intacta y en rojo**. Decime si la actualizo a la regla
nueva y R3 queda en verde.


⛔ **La advertencia, firmada por Edgar (27-dic).** El método pide para lo grande una semana sin alcance nuevo y un
simulacro con gente aprobado dos días antes (A.5). **8 Esquinas no da ese tiempo**: la gente cuenta diferencias el
28-dic en la mañana. Edgar eligió **partir**: entra sólo R1, sin el aviso en vivo de R2. **Lo que eso significa, dicho
y no escondido:** dos personas pueden caminar al mismo producto y la segunda se entera al llegar, con un mensaje claro
y sin perder su trabajo. Con 241 productos entre 15 personas es poco probable, pero **no está ensayado**. R2 a R5
quedan escritas aquí para que no se olviden; no son deuda anónima.

**⭐ La tienda vende mientras se recuenta, y eso ya está resuelto — con un hueco de diez minutos** (Edgar, 27-dic:
*«la tienda estará abierta y se venderá productos, esto se tiene que descontar de la existencia teórica para que no
genere un problema»*). Medido el 27-dic:

- El recuento **no se compara contra el teórico del inventario**, sino contra lo que Kepler tiene **en el instante de
  contar**: `keplerAhora` (`seguimiento.service.ts:340`) lee `analytics.v_inventory_count_book`, que es
  `kepler_ods.kdil` **vivo** (`sum(c4 + c8 - c9)`), no una foto congelada. Cada parada guarda ese valor y su hora en
  `book_qty` y `book_read_at` (DS18: Kepler se lee en la última parada). La rectificación es
  `recuento − Kepler al recontar`. **Si la tienda vendió 3 piezas, Kepler ya bajó 3 y el producto cuadra.**
- **Las ventas sí llegan**: hoy, con el inventario en curso, **798 de los 8,638 renglones de existencia de la
  sucursal 03 se movieron** (457 se habían movido ayer). La tienda opera y Kepler lo registra.
- ⚠️ **El hueco: hasta diez minutos.** `kepler_ods._sync_status` dice que `kdil` se empuja cada ~10 min (último push
  medido: hace 10 min). Una venta de hace cinco minutos todavía no está en el ODS, así que quien recuente ese producto
  justo entonces verá un **faltante que no existe**. Pega sobre todo en lo que más se vende, que es justo lo que
  Prevención mira con lupa.
- **Quién lo absorbe hoy:** el teléfono es ciego a propósito y no decide nada; **la rectificación la decide
  Prevención**, que ve el recuento, lo que Kepler tenía y a qué hora. Lo que falta para cerrar el hueco del todo es que
  la ficha muestre **cuánto se movió Kepler entre el conteo y la rectificación** — ya declarado como pendiente en
  `[ICR.SEG.14]`. Va en **R5**, no en R1.

**Lo que no se repite del conteo** (medido por la sesión del 13+13, 8 Esquinas): las 69 capturas que se perdieron
**no fue por falta de red** —fueron códigos de varios productos, gente quitada a media tarea y lugares que cambiaron de
dueño—, y 3,701 de 3,967 rechazos del día fueron un reenvío automático cada 30 s, o sea ruido. De ahí la regla de Edgar
del 27-dic que gobierna R4: **todo llega al servidor aunque no se pueda aplicar; nada se queda en el teléfono**.

### S.4 «Volver a contar» y los lugares que el mapa no conoce (`[ICR.SEG.28]`, 2026-12-29)

**De dónde sale.** Padre Hidalgo (INV-2026-00034) terminó su lista y la comparación entre los dos conteos dejó productos
dudosos por dos causas distintas:

- **El recorrido era ciego a la bodega.** Con mapa, `paradasDeLaTarea` usaba **sólo** el mapa. Si el mapa decía un
  anaquel de tienda y el inventario había contado el producto en ese anaquel **y** en la bodega, el recuento mandaba
  sólo a la tienda y salía corto por todo lo de la bodega. Desde hoy los lugares **se suman**: los del mapa y los que el
  inventario encontró con mercancía. Precisa DS13 («se cuenta por lugar y el sistema suma»): los lugares son los dos
  juntos. Sólo cambia lo que queda por contar; lo ya contado no se recalcula.
- **Prevención no podía reabrir un conteo.** Un producto contado con el código de otro, o en otra unidad, quedaba
  «hecho» para siempre y la única salida era rectificar con un número en el que nadie creía.

**«Volver a contar», cómo funciona:**

| | |
|---|---|
| Quién | Prevención, con la llave de gestionar. No hay llave nueva |
| Cuándo | con la lista **abierta**, el producto **contado** y **sin rectificar** |
| Qué pide | un motivo escrito, que se lee después en «Qué pasó» |
| Qué pasa con el conteo anterior | deja de valer y **no se borra**: pasa a la lista `seguimiento_sustituida`, cancelado, con su cantidad, su persona y su hora (ley 3) |
| Quién lo cuenta después | otra persona. Quedan fuera quienes ya lo contaron, en el inventario y en el recuento; si no queda nadie en la sucursal, el servidor lo dice y no cambia nada |
| Si se pide dos veces | queda una sola tarea nueva |

Ninguna lectura suma la lista sustituida: ni la etapa del cierre, ni la compuerta, ni el informe, ni lo que se manda a
Kepler. La historia del producto sí la muestra, a propósito.

⚠️ **Lo que no hace:** no reabre una lista **terminada**. En 8 Esquinas ya no aplica. Cerrar la lista de una sucursal antes
de revisar sus conteos dudosos cierra también esta salida.

### S.5 «Mandar negativos a contar» (`[ICR.SEG.29]`, 2026-12-30)

**De dónde sale.** El cierre deja como está un producto en negativo que nadie encontró: no hay conteo que afirmar. Tampoco
entraba a la lista de Prevención, así que nadie volvía a buscarlo. Edgar, 2026-12-30: *«necesito que todo lo que esté en
negativos se le mande a la sucursal a recontar»*, y sólo los que tuvieron salida **después del inventario**. Los demás se
quedan como están hasta que él lo pida.

| | |
|---|---|
| Quién | Prevención, con la llave de gestionar |
| Cuáles | en negativo hoy en Kepler, dentro del inventario, con salida desde el día del corte (o la fecha que se elija) y sin tarea en la lista |
| Cuáles no | los que no están en el inventario (no hay renglón que contar) y los que no tienen ficha de Kepler en la sucursal: el diálogo dice cuántos |
| Con la lista terminada | se vuelve a abrir, con su plazo completo desde hoy. «Qué pasó» guarda quién la había cerrado |
| Si se pide dos veces | no agrega nada ni la vuelve a abrir |
| Quién los cuenta | cualquiera de la sucursal, menos quien ya contó ese producto en el inventario |

**Cómo llegan a Kepler.** Depende de si la rectificación del inventario ya salió:

- **No ha salido:** entran en ella cuando la lista termina, por el camino de siempre. Testigo: Kepler tenía −5 al corte, se
  vendieron 2 y se contaron 3; la entrada es de 10. «No lo encontré» es un conteo de cero y sube el producto a cero.
- **Ya salió:** esos documentos no cambian. Sólo cuentan los recuentos pedidos antes de que salieran; lo pedido después se
  rectifica en Seguimiento, producto por producto. Sin este corte, el ajuste diría que lo capturado ya no coincide y pediría
  un contraajuste que no toca.

⚠️ **Lo que no hace:** no escribe en Kepler. Y no se combina con subir negativos a cero por un documento aparte: la
rectificación no ve los documentos de inventario físico, así que el mismo producto entraría dos veces.

### S.6 Los negativos entran solos a la lista (`[ICR.SEG.30]`, 2026-12-31)

**De dónde sale.** El botón de la S.5 depende de que alguien lo apriete, y mientras la sucursal cuenta sigue vendiendo: al día
siguiente de mandar las dos primeras listas ya había más productos en negativo. Edgar, 2026-12-31: *«siempre hay que mandar a
re-contar a sus negativos»*, y aprobó estas reglas el mismo día (**DS25**).

| | |
|---|---|
| Cuándo entran | al abrir la lista en la sucursal (a lo más una búsqueda cada 30 minutos) y al contar el último producto, antes de que la lista termine. No hay tarea programada |
| Cuáles | en negativo hoy en Kepler, con salida **después** del día del inventario, y que nunca han estado en esa lista |
| Cuáles esperan | los que el inventario sí encontró, hasta que su ajuste esté en Kepler: ese ajuste los corrige. Que se haya descargado el archivo no basta; se busca el documento en el kárdex |
| Hasta cuándo | hasta que venza la lista, **sin mover la fecha**. Sin ese límite la lista nunca cerraría y su rectificación nunca saldría |
| Quién los mandó | nadie: «Qué pasó» dice «Entró solo», con la fecha desde la que se buscó |
| Si la búsqueda falla | la lista se abre y el conteo se guarda igual; queda en la bitácora del servidor |
| Cómo se apaga | variable `SEGUIMIENTO_NEGATIVOS_APAGADOS` en la API: códigos de Kepler separados por coma, o `*` para todas |

El botón «Mandar negativos a contar» se queda, para mandar los del mismo día del inventario o más viejos.

**Fuera, a propósito:** los negativos viejos sin salida reciente y las sucursales sin una lista abierta.

### S.7 «Agregar otra ubicación» en el teléfono (`[ICR.SEG.31]`, 2026-12-31)

**De dónde sale.** Edgar, 2026-12-31: *«me manda a tienda pero yo sé que existe en bodega, dar la opción de que se agregue bodega
también… u otra ubicación»*. Ya existía «Lo vi en otro lugar», pero no servía para eso: se usó en 2 de 839 conteos por lugar, y al
guardar el último lugar del mapa el producto cierra (DS24), así que la bodega ya no se podía sumar. **DS26** (firmada el mismo día):
«Agregar otra ubicación» lo reemplaza.

- **En el teléfono:** debajo de la cantidad, «Agregar otra ubicación». Se escanea la etiqueta del anaquel o se escribe el código
  (sugiere los de la sucursal), se anota cuánto hay ahí y se ve la lista con su total. Se pueden agregar varias y quitar cualquiera.
- **Se guarda todo junto**, en una sola transacción: si una ubicación no existe o se repite, no se guarda ninguna. Repetir el
  envío no duplica.
- **Un producto sin lugar en el mapa** se guarda en la ubicación donde apareció.
- **Lo escrito se queda en el teléfono** ocho horas si la pantalla se cierra, por persona, producto y lugar.
- **Prevención** ve en «Qué pasó» cuánto se contó en cada ubicación.

⚠️ **Lo que no hace:** no cambia el mapa. Si el producto vive en esa bodega, el siguiente inventario lo encuentra porque el
recorrido ya usa los lugares contados (S.4), pero la ubicación asignada sigue siendo la de antes.

### S.8 «Más unidades»: contar en la unidad que se encontró (`[ICR.SEG.32]`, 2026-12-31)

**De dónde sale.** Edgar, 2026-12-31, por tercera vez (18, 21 y 31-dic): *«siempre debemos agregar que seleccionen las unidades de
medida que encuentren»*. El teléfono sólo ofrecía las unidades de la ficha de Kepler: de 181 productos por contar, 106 iban por
paquete sin dejar anotar piezas sueltas y 7 no mostraban ningún botón. **DS27** (firmada el mismo día): la unidad siempre se escoge,
aunque la ficha traiga una sola; lo que Kepler no sabe convertir lo confirma Prevención antes de que el conteo valga.

- **En el teléfono:** los botones de unidad salen siempre y «Más unidades» abre las que la ficha no trae, también en cada ubicación
  que se agrega. Si Kepler no sabe cuánto trae esa unidad, se pregunta («¿Cuántas piezas trae el paquete?»). Quien no sabe lo deja
  vacío y se guarda lo que encontró.
- **Nada se convierte con un número supuesto.** Ese conteo se guarda sin total (`quantity` nula, `sin_equivalencia`) y el producto
  no cierra. No es cero ni diferencia: la lista de Prevención dice «Falta la equivalencia».
- **En Prevención** (Almacén › Seguimiento): en la ficha del producto se ve lo contado en cada lugar y se escribe cuánto trae la
  unidad. Si la sucursal dio una sola respuesta, ya viene puesta. Antes de confirmar se ve en cuánto queda el conteo.
- **Lo confirmado vale sólo para ese conteo.** No cambia la ficha ni el catálogo: la unidad y lo que trae una caja son de Recepción.
- **La lista no termina** mientras un producto espere su equivalencia. Se puede «Volver a contar» sin confirmarla.

⚠️ **Puede quedar en fracción:** 5 piezas de un producto que va por paquete de 12 son 0.42 paquetes. Es lo que hay; al rectificar se
decide si Kepler lo acepta así.

---

## 0. La conclusión, antes de los detalles

**El piso trabajó bien. Lo que falló es el sistema, y falló sabiendo.** El control que debía impedir
exactamente esto —`[ICR.M20]`, pedido por Edgar el 2026-11-30 con estas palabras: *«el error más
caro del conteo no es escanear mal: es cerrar un rack habiéndose saltado una repisa… se vuelve un
faltante fantasma que en la reconciliación parece robo»*— **existe, se calculó 91 veces durante el
folio, y las 91 veces salió como un aviso de 2.5 segundos después de que el anaquel ya estaba
cerrado**, con el texto *«Si ya no están ahí, sigue»*.

A partir de ahí, cada capa siguiente del sistema tomó el dato defectuoso y lo volvió más duro, hasta
publicarlo como merma con precio.

### 0.b Dos cosas que yo mismo había dicho y la medición desmiente

| Lo que afirmé antes | Lo que mide prod | Qué cambia |
|---|---|---|
| «Las dos vueltas corrieron en paralelo y dejaron de ser ciegas» | **0 de 57 anaqueles** tuvieron la vuelta 2 abierta antes de cerrar su vuelta 1; **0** repitieron responsable; sólo 3 se cerraron en menos de 3 minutos | El solapamiento era **entre anaqueles distintos**, que es lo correcto. **La disciplina del piso no es la causa.** |
| «La vuelta 2 no podía saber qué había encontrado la vuelta 1 porque el mapa estaba incompleto» | De **268 pares (producto, anaquel) omitidos**, **211 (79 %) estaban en el mapa de ese mismo anaquel** y 192 en el nivel exacto; sólo 18 productos no tienen ninguna ubicación | El sistema **tenía el dato en el momento del cierre**. No es un problema de datos faltantes: es **una compuerta que avisa en vez de negar**. |

*(La primera medición de esto dio 32 de 256 y era mía y estaba mal: ligué `v_product_bin_location.bin_id`
—el **nivel**— contra `aisle_id` —el **anaquel**—, y `warehouse_bins.aisle_id` viene NULL, así que
el nivel no conoce a su anaquel por FK sino por el prefijo del código. El instrumento mal armado
daba 12 % donde la realidad es 79 %.)*

---

## 1. La cadena, eslabón por eslabón

Cada fila es **un momento del proceso**. La columna que importa es la última: qué pieza del software
permitió que el error siguiera de largo.

### Eslabón 1 — Cerrar un anaquel sin haber contado lo que el mapa dice que está ahí

| | |
|---|---|
| **Qué debía pasar** | Que no se pueda cerrar un anaquel con productos del mapa sin captura en esa vuelta. |
| **Qué pasó** | Se cerraron **48 de 56** anaqueles de la vuelta 2 (y 43 de 56 en la vuelta 1) con productos del mapa sin contar: **403 productos-anaquel en la vuelta 2, 257 en la vuelta 1**. BB02 cerró avisando **12**; uno de ellos era el Duvalin con 11 cajas. |
| **Qué lo habilitó** | `inventory-rack-queue.service.ts` ≈L905-950: el conteo `faltan_del_catalogo` se calcula **después** del `UPDATE … status='done'` —el comentario lo dice: *«el rack ya quedó cerrado cuando esto se calcula»*— y la decisión escrita es *«no bloquea: no negarlo, sólo advertirlo»*. |
| **Y cómo se ve** | `comercial-inventory-count.component.ts` ≈L3894: un **toast `warn` de 2,500 ms** con un **número**, sin la lista de productos, y con el detalle *«Si ya no están ahí, sigue»*. Un aviso que no se puede accionar, sobre algo ya consumado, que además sugiere continuar. |

⛔ **Éste es el eslabón raíz.** Los cinco que siguen sólo heredan su resultado.

### Eslabón 2 — Avanzar de vuelta con anaqueles de la vuelta 1 abiertos

| | |
|---|---|
| **Qué pasó** | 17:15 local: avance forzado de vuelta 1 a vuelta 2 con **9 anaqueles sin cerrar** (BB02, BB04, BC01, TB07, TB13, TB14, TC03, TC05, TE04). Motivo escrito: *«la vuelta 2 ya se estaba contando por anaquel y los supervisores no la veían»*. |
| **Qué está BIEN** | El sistema exige motivo, lo escribe en `notes` con quién, cuándo, cuántos faltaban y en qué pasillos. Es trazable y la decisión fue consciente. |
| **Qué lo habilitó mal** | El salto queda en el **folio**, no en el **renglón**. Después, ningún renglón sabe que su vuelta 1 quedó a medias: nada distingue «esto lo tocó una sola vuelta» de «lo tocaron dos y coincidieron». La causa del avance forzado —que los supervisores no veían la vuelta 2— era a su vez un defecto de la pantalla del supervisor. |

**La causa del avance forzado ya está medida y corregida (3-dic).** El tablero del supervisor
publicaba las filas de las dos vueltas, pero la pantalla sólo sabía leer el estado del anaquel en la
vuelta del folio: con el folio en la 1.ª, quien estuviera contando la 2.ª **no aparecía**. El arreglo es
`[ICR.UI.16]` —el supervisor ve quién cuenta en CUALQUIER vuelta de su zona, y cuenta los anaqueles
con trabajo abierto en una vuelta anterior— commiteado el **2026-12-02 a las 17:32**, diecisiete
minutos DESPUÉS del avance forzado. Está en `prod-release` y **corriendo**: `/api/health` devuelve
`8fdc560c1`, que lo contiene (verificado el 3-dic, 16:58).

⛔ Pero el eslabón **no se cierra con eso**: lo que la pantalla ya no oculta sigue sin tener
consecuencia en el dato. El salto de vuelta se escribe en el folio y ningún renglón queda marcado —
eso es C2, y sigue pendiente.

### Eslabón 3 — Capturar en una unidad distinta a la de la otra vuelta, sin preguntar

| | |
|---|---|
| **Qué pasó** | **45 pares** (producto, anaquel) con factor distinto entre vueltas, **34 de ellos con el mismo número tecleado**. Caso: SKU 42037 en BC01 — vuelta 1 `4 PAQ` (×8 = 32 pz), vuelta 2 `4 PZA` (×1 = 4 pz), y **la segunda sí escaneó** (`8000500143834`, el código de la pieza). |
| **Qué lo habilitó** | El `unit_factor` se resuelve por captura (`unit_source = 'erp_resuelto'` cuando hay código, factor 1 cuando se teclea) y **nunca se compara contra lo que la otra vuelta usó en el mismo anaquel**. El mismo «4» vale 32 o 4 y el sistema acepta los dos sin decir nada. Choca de frente con la regla de `UNIDADES_DE_MEDIDA.md` (el catálogo discrepa 73.6 % con el ERP). |

### Eslabón 4 — Aceptar un cero tecleado como si fuera un conteo

| | |
|---|---|
| **Qué pasó** | **31 capturas** con `quantity_native = 0`. Caso: SKU 17084 en TB05, se escaneó el producto (`4500000200937`) y se registró `0.000 KG`. |
| **Qué lo habilitó** | Un cero entra por el mismo camino que cualquier cantidad y deja el renglón «tocado». Para decir «aquí no hay» ya existe `closed_empty` a nivel de ubicación, **con firma y hora** (CHECK `ck_rack_state_vacio_con_autor`) — y el cero tecleado la esquiva. |

### Eslabón 5 — Publicar la vuelta más reciente como «lo contado» ⭐⭐

| | |
|---|---|
| **Qué está BIEN** | El motor compara las dos vueltas solo (`calificarRenglonSiQuedoCompleto`, `[ICR.M53]`), y cuando no coinciden deja el renglón en **`discrepancy` con `final_qty` en NULL**. Es decir: **el sistema sabe que no sabe.** |
| **Qué pasó igual** | **395 renglones** quedaron con las dos vueltas en desacuerdo y sin tercera, y todo lo que lee después los publica con un «Contado» firme. En el caso canónico: vuelta 1 = 285, vuelta 2 = 21 → la pantalla dice **21** y dibuja −267 como faltante. |
| **Qué lo habilitó** | `COALESCE(final_qty, count_3, count_2, count_1)` repetido en **cuatro** lugares —`indicadores.lectura.ts:153`, `rastro.lectura.ts:124`, `compuerta.sql.ts:538` y `ajuste-kepler.service.ts:287`— y **ninguno mira `status`**. La última vuelta gana por ser la última. El saber del motor se pierde en la lectura. |
| **El peor de los cuatro** | El de `ajuste-kepler`: es el que **escribe al ERP**. Sin filtro por `status`, el lote de Yurécuaro le mandaría a Kepler −267 piezas de un renglón que el propio motor declaró sin resolver. (Hoy no hay lote generado: todavía es evitable.) |

### Eslabón 6 — Firmar el acta con la compuerta en rojo, y que el rojo no incluya lo que importaba

| | |
|---|---|
| **Qué pasó** | 19:10 local, acta forzada. La compuerta se quejó de **3 cosas**: 2 ubicaciones con niveles sin contar ni declarar vacíos, 11 productos «dejados para otra persona», 60 productos sin nombre. |
| **Qué NO dijo** | Ni una palabra de los **395 renglones con las dos vueltas en desacuerdo**, ni de los **268 pares** que la vuelta 2 no volvió a ver. La compuerta verifica **presencia de piezas del proceso**, no **coherencia entre las vueltas**. |
| **Qué lo habilitó** | No existe en `compuerta/` ninguna regla sobre desacuerdo entre vueltas ni sobre cobertura comparada. Es el mismo patrón ya documentado en `CLAUDE.md`: *«las compuertas verifican PRESENCIA de piezas, no que un rótulo mienta»*. |

### Eslabón 7 — Pasar a cero 415 productos con la etiqueta de una verificación que no existió ⛔

| | |
|---|---|
| **Qué pasó** | Al firmar el acta, **415 productos** sin ninguna captura pasaron a `final_qty = 0` con causa `no_encontrado_recuento`, cuyo rótulo en pantalla es **«No encontrado tras recuento: pasa a cero»**, y con su salida `N-D-30` armada. |
| **El hecho** | El folio tiene **cero** filas en `commercial.inventory_count_recounts`. **No hubo ningún recuento.** |
| **Qué lo habilitó** | `cerrarNoContadosTrasActa` (`inventory-count.service.ts` ≈L4731) sólo exige `count_1 IS NULL` + `final_qty IS NULL`, y confía en que el acta firmada es la evidencia — su propio comentario dice *«pasa a 0 con el acta de cobertura firmada»*. Pero **esa acta se firmó forzada, con la compuerta en rojo**. La premisa del rótulo se rompió un paso antes y el rótulo siguió afirmándola. |
| **Bonus** | La condición mira `count_1` y **no** `count_2`: un producto contado sólo en la vuelta 2 y sin cantidad fijada caería a cero igual. En este folio hay **53 renglones** con sólo vuelta 2; no se activó por casualidad, no por diseño. |

---

## 2. El patrón que une a los siete

Tres fallas de diseño, repetidas:

1. **Avisar donde había que negar.** Eslabón 1 es el caso puro: el sistema calcula la señal correcta,
   en el momento correcto, y la degrada a un toast posterior. Un aviso sobre un hecho consumado no es
   un control, es una nota al pie.
2. **El saber del motor se pierde al leer.** Eslabón 5: el renglón sabe que está en `discrepancy`, y
   cuatro consultas lo ignoran con el mismo `COALESCE`. Un primitivo repetido cuatro veces sin dueño
   —exactamente lo que ADR-056 nombra como deuda.
3. **Un rótulo que afirma una premisa que ya se rompió.** Eslabones 6 y 7: el acta forzada deja de ser
   evidencia de cobertura, pero la causa `no_encontrado_recuento` sigue diciendo «tras recuento».
   Es la Ley 0 del estándar de interfaces al revés: *algo afirma lo que no es*.

---

## 3. Qué se corrige, en el orden de la cadena

> El orden es el de la cadena, no el del monto: cortar un eslabón temprano apaga los de abajo.

| # | Corrección | Dónde | Prueba negativa |
|---|---|---|---|
| **C1** ⭐⭐ | `faltan_del_catalogo` se calcula **antes** del `UPDATE` y **niega el cierre**, devolviendo **la lista** de productos, no un número. Cada uno se resuelve con **lo conté** o **ya no está** (declaración firmada, que nace como hallazgo). | `inventory-rack-queue.service.ts` | Reproducir BB02 de la vuelta 2: el cierre **se niega** y nombra los 12. |
| **C2** | El avance forzado **marca cada renglón** cuya vuelta quedó incompleta, no sólo el folio. | `inventory-count.service.ts` (avance) | Un folio avanzado a la fuerza muestra la marca en el renglón y en el informe. |
| **C3** | Un `unit_factor` distinto al de la otra vuelta en el mismo (producto, anaquel) **pregunta antes de guardar**, con las dos cantidades a la vista. | captura | Reproducir 42037/BC01: la vuelta 2 no guarda `4 PZA` sin confirmar. |
| **C4** | `quantity_native = 0` deja de ser captura: es `closed_empty` con firma, o no entra. | captura | Un cero tecleado es rechazado y ofrece declarar vacío. |
| **C5** ⭐⭐ | El `COALESCE` **mira `status`**. En `ajuste-kepler` es bloqueante (sin `final_qty` no se exporta); en pantalla e informe el renglón en desacuerdo dice *«las dos vueltas no coinciden: 285 y 21 — falta la tercera»* y su importe va **aparte**, nunca sumado a la merma. Una sola definición en `libs/`, no cuatro copias. | los 4 lugares | Generar el lote de Yurécuaro: **no incluye** ningún renglón en `discrepancy`. |
| **C6** | La compuerta suma dos bloqueos: **desacuerdo entre vueltas sin tercera** y **cobertura comparada** (anaquel con productos de la vuelta 1 sin captura en la 2). | `compuerta/` | El acta de Yurécuaro **no se firma** ni forzada sin nombrar los 395. |
| **C7** | `no_encontrado_recuento` exige una fila de recuento **de otra persona** por encima del umbral, y mira `count_1` **y** `count_2`. Sin recuento, el renglón queda `unknown` y **bloquea**. | `cuadre-a-cero.ts`, `inventory-count.service.ts` | Firmar un acta con un renglón sin recuento: **se niega** y lo nombra. |

**Y recién después de C1–C7**, lo que siga difiriendo entre el sistema y las dos vueltas es una
diferencia real: eso es lo que debe llegar a **Prevención** (ver §4).

---

## 4. A dónde va lo que sobrevive

Prevención **ya está construida y repartida**, y nadie la alimenta — medido el 2026-12-03:

| Pieza | Estado |
|---|---|
| `commercial.inventory_investigations` + folio `INV-DIF-AAAA-NNNNN` | existe |
| Permisos `COMMERCIAL_PREVENTION_VER` / `_GESTIONAR` | repartidos (`prevencion`, `prevencion_auxiliar`, `direccion`) |
| Personas activas con esos roles | **3** |
| Pantalla `almacen-prevencion.component.ts` | existe |
| **Expedientes en toda su historia** | **1 · ninguno abierto** |

| Llega a Prevención (expediente) | Se queda como **calidad del levantamiento** |
|---|---|
| Dos vueltas que coinciden y difieren del sistema, con cobertura completa | Anaquel que intentó cerrarse incompleto (C1) |
| Tercera vuelta que no coincide con ninguna | Unidad distinta entre vueltas (C3) |
| «Ya no está» declarado al cerrar anaquel, por encima del umbral | Cero tecleado (C4) |
| Pasado a cero **con** recuento, por encima del umbral | Cierre o avance forzado, con su motivo |
| Causas `robo` y `merma` (ya hoy) | Renglón resuelto dentro de la tolerancia |

El expediente **no se teclea**: su línea de tiempo ya existe en `rastro.lectura.ts` (documentos de
Kepler alrededor del corte, tránsito, última venta, rastro de capturas). Prevención llega a
**clasificar la causa raíz y cerrar**.

⛔ **Sin C1–C7, mandar a Prevención «lo que difiere del 2.º conteo» le entrega cientos de expedientes
que son defectos del instrumento.** Es la bandeja que nadie vuelve a mirar — riesgo que el propio
código ya anotó al elegir `ajusta` y no `ajusta_e_investiga` para `no_encontrado_recuento`.

### 4.b El tablero de calidad del levantamiento

Por folio y por persona, tres cifras que ya se derivan de la bitácora: **cierres de anaquel
incompletos · ceros tecleados · unidades cambiadas sin confirmar**. **No vale dinero y no abre
investigación**: sirve para capacitación y asignación de anaqueles. Con C1, C3 y C4 encendidas, la
mayoría de esas filas deja de poder existir.

---

## 5. Decisiones de Edgar (con recomendación)

| # | Decisión | Recomendación |
|---|---|---|
| **D1** | ¿El folio **INV-2026-00023 se cierra o se reabre**? Está en `review`, acta forzada, sin lote de ajuste. | **Reabrir la vuelta 2 sólo en los 48 anaqueles que avisaron incompletos** y dirigir tercera vuelta a los 395 en desacuerdo. Ajustar con lo que hay escribe al ERP un faltante que el instrumento fabricó. |
| **D2** | ¿C1 **niega** el cierre o sigue avisando? | **Niega**, con «ya no está» firmado como escape. El aviso se probó 91 veces en un folio y no evitó un solo caso. |
| **D3** | ¿El **cierre o avance forzado** (capitán/supervisor) puede saltar C1/C6? | **Sí, con motivo escrito y marca en cada renglón**, que viaja al informe y al tablero. Negarlo de plano paraliza el piso; dejarlo mudo es lo que pasó el 2-dic. |
| **D4** | **Umbral de monto** para exigir recuento y abrir expediente (C7). | **$500 sin IVA por renglón**, midiendo antes el corte real de los 415. |
| **D5** | **Dueño y fecha de cierre** del anexo (la fase ICR no tiene ninguno de los dos). | Sin esto la fase cae a ⏸️ sola por `caducidad.js`. **Es lo único de esta lista que no puedo decidir.** |

---

## 6. Lo NO MEDIDO

- La auditoría cubre **un** folio (Yurécuaro, 2-dic). **No** medí si INV-2026-00017 y los cancelados
  repiten la cadena.
- **No** medí si el toast de `[ICR.M20]` llegó a verse en los teléfonos: la señal se emitió del lado
  del servidor; si la pantalla la mostró y nadie reaccionó, o si pasó desapercibida, **no está medido**.
- ~~No medí por qué los supervisores no veían la vuelta 2~~ — **MEDIDO el 3-dic, ver §1 eslabón 2**.
- El umbral de D4 está propuesto por orden de magnitud, no por el corte medido de los 415.
- **No** verifiqué quién capturó el acta `N-A-45` de Kepler ni con qué papel, sólo que existe y qué dice.
