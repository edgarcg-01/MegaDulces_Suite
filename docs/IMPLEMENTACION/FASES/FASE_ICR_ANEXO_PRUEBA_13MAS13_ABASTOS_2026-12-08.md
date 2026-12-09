# ICR · Prueba 13+13 en La Piedad Abastos (2026-12-08) — errores para arreglar de raíz

> Bitácora de la prueba del folio `INV-2026-00025` (13+13 de prueba, 3 anaqueles de piso, sin congelar,
> no va a Kepler). Aquí se anota cada error **cuando aparece**; el arreglo de raíz se hace después,
> con su item en el tracker. Durante la prueba sólo se observa cómo trabaja la gente.
>
> **Desde E15, la bitácora sigue en el inventario REAL del mismo día**, folio `INV-2026-00027`: precaptura de bodega, corte, conteo de tienda y recuentos. Las decisiones, la causa raíz y el estado al cierre están al final.

| # | Hora | Qué pasó | Causa (medida o NO MEDIDA) | Remedio del momento | Arreglo de raíz pendiente |
|---|---|---|---|---|---|
| E1 | antes de abrir | El diálogo «Abrir folio» no dejaba elegir capitán: la lista salía vacía y el botón exige capitán. | **Medida.** `GET /inventory/counts/assignable-users` daba 500 para contador y supervisor: un `?` dentro de un comentario del SQL (`[ICR.13+13.SUP]`) que knex cuenta como parámetro («Expected 6 bindings, saw 7»). | Folio abierto por API desde la sesión de superoot, con la cuadrilla asignada. Arreglo puntual en `4af44abc6`. | (a) Ninguna prueba ejerce `assignableUsers` contra una base real: la consulta rota pasó el CI. Falta un spec de integración. (b) Una lista que truena deja el diálogo mudo: la pantalla debe decir «no se pudo cargar la lista», no «Elige al capitán». (c) Compuerta: prohibir `?` en comentarios dentro de `trx.raw`. |
| E2 | antes de abrir | La lista de supervisores escondía a quien no tuviera la clave o fuera encargado: el supervisor de la prueba no aparecía. | **Medida.** Filtro por rol en `assignableUsers`; el servidor sí aceptaba asignarlo. | Asignado por API. Lista universal en `9155b9256` (`[ICR.13+13.SUP2]`). | Confirmar en pantalla, ya desplegado, que la lista trae a todos y que el capitán se elige por nombre. |
| E3 | antes de abrir | Se buscaba al capitán por su usuario (`superoot`) y la lista lo rotula por nombre («Super Root»). | **Medida** (`etiquetaDeAsignable`). | — | El buscador de la lista debería encontrar también por usuario. |
| E4 | 1:35 pm aprox. | En «Contar», el historial de lo anotado muestra el **código de barras** en vez del producto: la contadora no puede reconocer su propio historial (lo reportó Edgar). | **Leída en el código, NO MEDIDA en pantalla.** El renglón pinta `nombre || sku`, y al anotar se guarda `nombre: product_name ?? barcode` (`comercial-inventory-count.component.ts`, la captura propia): si el producto todavía no estaba resuelto al anotar, o vino sin nombre, el nombre ES el código de barras y el SKU queda vacío. Y aunque el servidor lo identifique después, el renglón no se actualiza. | — (no se despliega durante la prueba) | Mostrar **nombre y SKU** en cada renglón del historial; cuando el servidor identifica el producto, el renglón toma su nombre y SKU; el código de barras sólo si no hay nada más, rotulado como «código». |
| E5 | 1:40 pm aprox. | No se puede abrir el folio REAL (preconteo de bodega) mientras el de prueba está vivo en el mismo almacén. | **Medida.** El candado es (almacén, ritmo) —índice `commercial_inv_counts_one_open_per_wh_ritmo` y el chequeo de `openCount`—, y el diálogo no manda ritmo: los dos caen en `adhoc`. El código dice que la prueba «convive con el real por otro ritmo», pero nada le pone otro ritmo. | Abrir el real por API con ritmo `trimestral` (el ritmo no decide el cuadre a cero: `esCuadreACero` sólo mira `type=full`). | Que un folio de prueba no ocupe el lugar del real: el índice y el chequeo excluyen `es_prueba` (una prueba viva por almacén aparte), con su prueba contra base real. |
| E6 | 1:48 pm | Una contadora tecleó el SKU `40453` (existe: un globo navideño) y quedó como **«código no identificado»**. | **Medida.** `submitCount` no busca por SKU fuera del folio, a propósito (`resolverProductoPorCodigo`, `conSkuGlobal=false`: «un SKU suelto que casa con otro producto sería un sobrante falso»). El producto no está en los 3 anaqueles de la prueba, así que su SKU no se reconoce aunque exista. | El supervisor le pone nombre a lo no identificado. | Decidir: un SKU **exacto** del catálogo es una identidad, no un parecido; reconocerlo fuera del folio (y marcarlo «fuera del anaquel») en vez de mandarlo a no identificados. |
| E7 | 1:50 pm | El buscador del contador debe **tokenizar** (varias palabras, en cualquier orden, por patrones) y funcionar **100 % sin red**, con toda la información de productos guardada en el equipo (Edgar). | **Medida en parte.** La búsqueda local (`buscar-producto-del-folio.ts`) sí parte en palabras y exige todas en cualquier orden, pero **sólo sobre los productos del folio** (`inventoryCatalog` filtrado por `count_id`) y sólo cuando no hay señal; con señal busca en el servidor (tokenización ahí: NO MEDIDA). Un producto fuera del folio no existe en el teléfono. | — | Bajar al equipo el catálogo **completo** de la sucursal (nombre, SKU, códigos, presentaciones) y buscar siempre primero local, con la misma tokenización que `applySmartSearch` (prefijos, palabras sueltas, SKU, código). |
| E8 | 1:50 pm | En el panel del supervisor, un contador sale **«sin anaquel»** aunque el sistema lo mandó a **ayudar** a otra contadora. | **Medida en la base.** Al terminar su anaquel (1:43 pm) recibió niveles de otro anaquel en `inventory_count_level_owner` (dos niveles de 1:43 a 1:48 y otro desde 1:48), pero no tiene anaquel tomado en `inventory_count_rack_state`. Que el panel lea sólo lo segundo: inferido, NO MEDIDO en el código del panel. | — | El panel debe decir «ayudando en TE04 · nivel N» leyendo los niveles dados, no sólo el anaquel tomado. |
| E9 | 2:00 pm | Al terminar el primer conteo, **nada manda a nadie a recontar**: 207 recuentos pendientes y ningún aviso. | **Medida.** En un 13+13 los recuentos sólo los sirve la pantalla «Recontar» al papel **recontador** (`trece/mios`, `@PapelesDelFolio(recounter, supervisor)`), y el folio no tenía ninguno; además la regla `CONTADOR_Y_RECONTADOR` impide que un contador también recuente. Ni el diálogo de abrir ni el panel advierten que falta. | Por API: los tres pasan de contador a recontador (sus anaqueles ya estaban cerrados); cada recuento ya excluye a quien contó ese producto. | **Decisión de Edgar (2:00 pm):** *«será la misma gente; que se pueda recontar, pero no en el que contaron ellos; si no existe más gente disponible, hacer la excepción»*. Arreglo: un contador que terminó puede recontar (la exclusión es por producto, no por papel); al cerrar su anaquel, su pantalla lo manda a «Recontar»; y el folio 13+13 avisa si no tiene quién recuente. |
| E10 | 2:06 pm | En «Contar», al recontador se le dice *«En este inventario eres recontador: tu trabajo es la lista de recuentos, no contar anaqueles»* pero **no hay botón para ir a esa lista**, y debajo sigue el campo «Escanea un producto» como si pudiera contar (captura del teléfono de una contadora). | **Medida.** El texto lo manda el servidor (`inventory-rack-queue.service.ts`, motivo del recontador); la pantalla lo pinta como aviso sin acción. La lista vive en otra ruta (`/almacen/inventory/recuento`), a la que sólo llevan «Mi trabajo» y el panel del supervisor. | Se les dice la ruta a mano. | El aviso lleva el botón **«Ir a mis recuentos»** (o la pantalla lo manda sola), y sin anaquel que contar no se ofrece el campo de escaneo. |
| E11 | 2:06 pm | El historial de «Contar» agrupa por **«Nivel ?»** (cuatro grupos «Nivel ? · 6 / 13 / 19 / 22 productos»). | **Leída en la captura, causa NO MEDIDA.** El rótulo del grupo no conoce el nivel (`rotuloDelGrupo`, `conteo-historial.ts`): o la captura no trae `bin_id`, o el nivel no tiene número en el mapa. Un «?» no le dice nada a la contadora. | — | Rotular cada grupo con el **anaquel y el nivel** que sí se conocen (p. ej. «TE04 · nivel 3») y, si no se conocen, decirlo en palabras. Se suma a E4. |
| E12 | 2:13 pm | «Recontar» dice **qué** buscar pero **no dónde**: en un recuento de búsqueda sale *«Nadie lo encontró al contar. Búscalo en toda la sucursal»* sin anaquel ni nivel. | **Medida.** El dato existe: el producto del ejemplo (SKU 40080) está en el mapa en **TE04 · nivel 8** (`v_product_bin_location`), dentro de un anaquel de la prueba, y Kepler espera 1 paquete. La pantalla no lo pinta. | — | Cada recuento dice **a dónde ir**: anaquel y nivel del mapa (y, en búsqueda, también las otras ubicaciones conocidas del producto, bodega incluida), en el orden del recorrido. |
| E13 | 2:12 pm | **El remedio de E9 rompió los recuentos.** Al pasar a los tres de contador a recontador, la reconstrucción del folio **descartó todas sus capturas del primer conteo**: canceló los 97 dirigidos y los 39 de muestra y generó búsquedas para casi todo (201 pendientes). | **Medida.** `entradas-de-la-base.ts` (`armarRepeticion`) ignora la captura de quien hoy es recontador (*«captura … de X, que es recontador»*): el papel es **exclusivo y se lee al momento**, no por lo que la persona hizo antes. Lo disparó la primera acción de recuento (2:12:43 pm). Error de quien aplicó el remedio, no de la cuadrilla. | Ninguno sano en el folio de prueba: la fase de recuento de esta prueba **queda contaminada**. | La excepción de Edgar exige cambiar el **modelo**, no la asignación: una persona puede tener los dos papeles; sus capturas cuentan como primer conteo y se le excluye por producto en los recuentos. Con prueba de reconstrucción contra base real antes de usarlo en un folio vivo. |
| E14 | 2:16 pm | Una persona **ajena a la prueba** veía el folio en «Contar». | **Medida, con su usuario.** `GET /inventory/counts/mine` le devuelve el folio de prueba: al quedarse sin contadores (el remedio de E9), `myCountingFolios` lo trata como **«modo abierto»** y se lo ofrece a **todo el que tenga la clave CONTAR**. No tenía asignación ni capturas en el folio. Otra consecuencia del remedio. | Cancelar el folio de prueba. | Un 13+13 nunca cae en «modo abierto»: sin contadores, nadie lo ve en «Contar» (el modo abierto es del inventario viejo de dos vueltas). |
| E15 | 3:00 pm | En la precaptura real, un contador tocó «Terminé» sin haber terminado y el anaquel quedó cerrado sin vuelta atrás. | **Medida.** No existía «reabrir anaquel». | Se reinició el folio (sin capturas). | `[ICR.PB.4c]` en prod (16:22): `POST :id/rack/reopen`, sólo en preconteo y sin borrar lo capturado. **Falta el botón en el panel.** |
| E16 | 3:00 pm | En la precaptura el buscador y «Contar» salían vacíos aunque el mapa tenía ubicaciones («El mapa no tiene productos en BA…»). | **Medida.** El folio en preconteo nacía sin renglones: la foto (y con ella los productos) llegaba al corte. | — | `[ICR.PB.4b]` en prod (15:15): el preconteo nace con su universo, sin teórico. |
| E17 | 4:00 pm | El panel no ofrece volver a un tercer conteo que el supervisor ya tomó: el botón sólo sale con terceros conteos «sin tomar». | **Medida** (folio de prueba 28). | Entrar por «Recontar». | Botón «Continuar tu tercer conteo» cuando el supervisor trae uno tomado. |
| E18 | 4:20 pm | La exactitud del acta sale **100 %** con un error en la muestra (folios de prueba 28 y 29). | **Medida.** Causa NO MEDIDA. | Ninguno. | Revisar `exactitud()` (Wilson sobre la muestra) antes de confiar en la cifra del acta. |
| E19 | 4:20 pm | Un tercer conteo muy lejos de los otros dos (98/95/90 → 20) se acepta sin ninguna alerta. | **Medida.** | — | Decisión del PM: ¿confirmar o segunda persona cuando el tercero se aleja? |
| E20 | 4:25 pm | Un mismo producto se recuenta varias veces por tareas distintas (dirigido, muestra, barrido). | **Medida** (por método). | — | Que un dirigido y una muestra del mismo producto se hagan en un solo recuento. |
| E21 | 4:05 pm | El panel decía «Sin recontadores: los recuentos los toma sólo el supervisor», pero el supervisor sólo puede hacer terceros conteos. | **Medida.** El rótulo promete algo que el servidor no deja. | La excepción (16:22). | Corregir el rótulo (con el lote de recuentos, el contador que terminó también recuenta). |
| E22 | 4:10 pm | Cajas guardadas como 1 pieza: la captura en «caja» sin factor se guarda con el número tal cual (10 al cierre de la tienda). | **Medida.** Kepler sí sabe el factor (`v_kepler_unit_ladder`) en 7 de 10; la app usa el catálogo de códigos (caja sin factor) y no empata «CAJA» con «CJA». | Los recuentos dirigidos lo corrigen. | Usar el factor de Kepler; empatar CAJA/CJA; si no se sabe, preguntar las piezas en el momento. **Prioridad alta.** |
| E23 | 5:20 pm | Las cuentas con perfil «sin acceso» asignadas al folio no ven «Contar» en su inicio («Tu cuenta no tiene ningún espacio asignado»), aunque el servidor sí las deja contar. | **Medida** con la cuenta de una contadora. | Permiso propio de contar a 20 personas («se retira al cerrar el acta») y la dirección directa `/almacen/inventory/count`. | El inicio muestra «Contar» a quien está asignado a un folio vivo. **Al cerrar el acta: retirar el permiso a las 20.** |
| E24 | 5:25 pm | Al cambiar de cuenta en el mismo navegador, el inicio muestra el nombre y el trabajo del usuario anterior. | **Medida** (navegador de pruebas). | No compartir teléfonos. | Borrar lo guardado del usuario anterior al iniciar sesión. |
| E26 | 7:00 pm | Probablemente el sistema mandó a recontar antes de que se cerraran todos los anaqueles de tienda (11 contadores en «Recontar» con 13 anaqueles aún abiertos). | **Por medir.** Por diseño (E9) el contador que termina sus anaqueles recuenta lo ajeno, y un dirigido de sobrante nace en cuanto el total supera a Kepler; lo que falta por contar en anaqueles abiertos puede mover ese total. | — | Medir si algún dirigido se hizo sobre un producto que seguía en un anaquel abierto; decidir si los dirigidos esperan al cierre de la tienda (como ya esperan los de faltante). |
| E25 | 7:00 pm | «Recontar» sólo acepta la unidad base: en bodega hay que multiplicar cajas por piezas a mano. | **Medida.** «Contar» sí deja elegir unidad; «Recontar» no. | Tabla de conversión impresa (310 productos, de la escalera de Kepler). | «Recontar» con selector de unidad y el factor de Kepler, igual que «Contar». |

## Observaciones durante el conteo (no son errores todavía)

| # | Hora | Qué se vio | Por qué importa | Qué medir al cerrar |
|---|---|---|---|---|
| O1 | 1:22 y 1:27 pm | El folio crece con productos que no estaban en los 3 anaqueles (209 → 211). Entran **sin anaquel y sin ubicación**, con el teórico de Kepler de la tienda entera (esperado 13, contado 1; esperado 10, contado 3). | En un folio de prueba de 3 anaqueles, comparar lo hallado en un anaquel contra el teórico de **toda** la tienda fabrica una diferencia que no existe. | ¿El recuento y la diferencia final los tratan como «fuera de la prueba» o como faltante? |
| O2 | 1:27 pm | Dos códigos escaneados no se reconocieron (terminaciones `…7138` y `…7111`). | Si existen en Kepler con otro código, es hueco del catálogo de códigos de barras, no del contador. | Qué producto era cada uno y si su código está en el ODS. **A la 1:43 pm ya son 4** (`…4955` de 12 dígitos, `…6249`, `…7138`, `…7111`): ninguno está en `public.products` ni en `catalog.product_barcodes`, ni con cero adelante, ni sin dígito verificador, ni por sus 8 últimos dígitos. En Kepler: NO MEDIDO. |
| O3 | 1:27–1:28 pm | Una de las tres contadoras, con sesión activa, sin un solo escaneo. | Puede ser arranque lento, un atorón de la pantalla o que no encontró su anaquel. | Preguntarle en el momento qué vio. |
| O4 | 1:54 pm | Se acumulan **23 recuentos pendientes** (dirigidos y de muestra) y **ninguno se ha hecho**; uno de los tres contadores ya cerró su sesión. | El 13+13 supone recontadores de fuera; en la prueba no hay. Si nadie ve que le tocan, el folio no puede cerrar. | ¿A quién le aparecieron los recuentos, en qué momento, y quién los hizo? ¿El supervisor los vio crecer? |
| O5 | 1:56 pm | 44 recuentos: **26 de muestra** (las dos rondas de 13 del método) y **18 dirigidos**, los 18 donde se contó **más** de lo que dice Kepler. De 144 productos contados, **96 (67 %)** difieren del teórico más que la tolerancia. | Es O1 en grande: el teórico es el de **toda la tienda** y la prueba cuenta 3 anaqueles, así que lo contado casi siempre sale menor. La prueba sirve para medir el **flujo** (ritmo, recuentos, panel), **no la exactitud**. | Al cerrar, no leer la exactitud de este folio como dato del inventario. |
| O6 | 1:57 pm | Los tres anaqueles cerraron en ~40 min (el primero a los 26). Al cerrar el último, el folio generó **207 recuentos**: 97 dirigidos, 70 de **búsqueda**, 39 de muestra (3 rondas de 13) y 1 de barrido. Ninguno tomado. **77 de 221 renglones nunca se contaron.** | Los 70 de búsqueda son productos que el **mapa de ubicaciones** pone en esos anaqueles y nadie encontró: o el mapa está viejo o están agotados. Es el hallazgo más útil de la prueba para el mapa. Los 97 dirigidos son, sobre todo, O5 (teórico de la tienda entera). | Cuántos de los 70 «no encontrados» tienen existencia en Kepler y dónde más están ubicados. Cuánto tarda la cuadrilla en recontar la muestra (39) contra el total (207). |

## Para resolver — agrupado, en el orden en que conviene atacarlo

Corte a las 2:10 pm: **11 errores (E1–E11) y 6 observaciones (O1–O6)**.

| Bloque | Qué entra | Antes del inventario real de las 5 pm | De raíz, después |
|---|---|---|---|
| **A · Asignar al equipo** | E1, E2, E3 | Soltar `4af44abc6`/`be9324b0a` (listas sin 500 y universales) **con nadie contando**. | Spec de base real para `assignableUsers`; la pantalla dice cuando una lista no cargó; compuerta contra `?` en comentarios de `trx.raw`; buscar por usuario. |
| **B · Recontar** | E9, E10, O4, O6 | Al abrir el real, asignar **recontadores**; si son los mismos contadores, pasarlos a recontador al cerrar sus anaqueles (lo que se hizo hoy por API). | La excepción de Edgar en el código: un contador que terminó recuenta lo que **no** contó; su pantalla lo manda a «Recontar» con un botón; el 13+13 avisa si no tiene quién recuente. |
| **C · Lo que ve la contadora** | E4, E11 | — | Historial con nombre + SKU, rotulado por anaquel y nivel; sin «?». |
| **D · Buscar y reconocer productos** | E6, E7, O2 | Llevar a la mano los productos con código no reconocido. | Catálogo completo de la sucursal en el teléfono, búsqueda local tokenizada; SKU exacto reconocido fuera del folio; alta de los códigos que faltan. |
| **E · Panel del supervisor** | E8 | — | «Ayudando en TE04 · nivel N» leyendo los niveles dados. |
| **F · Folio de prueba junto al real** | E5, O1, O5 | Cancelar el folio de prueba antes de abrir el real. | La prueba no ocupa el lugar del real; el teórico de una prueba se acota a sus anaqueles (o se dice que no se puede juzgar la exactitud). |

## Para el siguiente inventario (pedido de Edgar, 2026-12-08)

- **Equipos por zona:** que cada contador reciba anaqueles SÓLO de los pasillos de su supervisor, y que los equipos se armen en el sistema (hoy el 13+13 reparte en el orden del recorrido, sin mirar el equipo).
- **E22 y E25 (unidades):** el factor de Kepler en la captura y en el recuento; nada se guarda como «1 caja = 1 pieza».
- **E7 (búsqueda sin red con todo el catálogo):** se retiró por el tamaño del paquete inicial (2.21 MB contra 1.75 MB); regresa con la importación acotada.
- **E23:** el inicio da «Contar» a quien está asignado, sin permisos temporales.
- **Cuentas:** todo usuario nombre_apellido; las invitadas se activan antes del día.

## E25 · «Recontar» con unidades revueltas — diseño propuesto (pedido de Edgar, 2026-12-08, 7:20 pm)

**El problema, medido esa noche.** «Recontar» sólo pide un número en la **unidad base** del producto («¿Cuántas piezas hay?»). En bodega se cuentan **cajas cerradas** y en piso **paquetes o piezas sueltas**, muchas veces del mismo producto: el recontador tiene que multiplicar de cabeza (3 cajas de Pulparindo Grande = 3 × 32 = 96 PAQ) y, si escribe «3», el sistema lo toma como 3 paquetes. Esa noche se repartió una tabla impresa de 310 productos para salir del paso. «Contar» ya tiene la pieza que falta: la captura **MIXTA** (`presentation_breakdown`, `[ICR.M…]` en `inventory-count.service.ts`), que guarda un desglose por presentación.

**Lo que se propone (a revisar con Edgar antes de construir):**

1. **Desglose por presentación en «Recontar», el mismo de «Contar».** Una fila por unidad que Kepler conoce del producto (escalera `v_kepler_unit_ladder`: CJA, PAQ, PZA…), cada una con su factor a la vista: «Cajas __ (× 32) · Paquetes __ (× 1)». La pantalla calcula y **muestra el total en la unidad base** antes de «Listo»; lo que viaja y se compara es ese total, y el desglose se guarda tal cual (testigo de qué se contó).
2. **Una sola fuente de factores para captura y recuento:** la escalera de Kepler, empatando las etiquetas (`CAJA` = `CJA`, E22). El catálogo de códigos sólo aporta qué código escaneado es qué unidad.
3. **Sin factor no se adivina.** Si una unidad no tiene factor en Kepler, la fila pide «¿cuántas piezas trae?» en el momento (y se marca para corregir el catálogo); nunca se guarda «1 caja = 1 pieza».
4. **Muestra contra dirigido:** la muestra (un nivel) y el dirigido (todo el producto) usan el mismo desglose; el dirigido además lleva la lista de lugares (E12) y el desglose puede ser por lugar.
5. **Alternativa descartada por ahora:** separar el recuento por unidad (una tarea por caja, otra por paquete). Duplica viajes y rompe el «un número por producto» con que el modelo compara contra Kepler.

**Criterio de aceptación:** con un producto de escalera CJA=32 PAQ, el recontador anota 3 cajas + 5 paquetes y el sistema guarda 101 PAQ con el desglose; con una unidad sin factor, la pantalla no deja anotar hasta que se diga cuántas piezas trae.

## Decisiones tomadas durante el inventario real (`INV-2026-00027`)

| Momento | Decisión de Edgar | Cómo quedó en el sistema |
|---|---|---|
| Precaptura de bodega | La precapturan tres personas y, al entrar al conteo, esas tres **sólo supervisan**. Lo que faltaba de bodega pasó a una cuenta genérica de precaptura; después del corte se soltó la reserva y la bodega entró a la cola de todos. | Reserva por tipo de ubicación (`[ICR.PB.2]`) y anaqueles liberados a mano. |
| Precaptura de bodega | **Opción B: lo precapturado en bodega es la verdad.** Son cajas cerradas; a quien precapturó no se le sortea muestra, y la garantía son los sellos. | `[ICR.PB.6]` (`a26ba888b`), con `precaptura-verdad.spec.ts` y su prueba negativa. |
| Precaptura de bodega | Si alguien termina un anaquel por error, se puede reabrir sin perder lo capturado. | `[ICR.PB.4c]`: `POST :id/rack/reopen`, sólo en preconteo. Falta el botón en el panel (E15). |
| Precaptura de bodega | Por defecto, la unidad más grande con factor conocido, y un botón que abre el teclado numérico para teclear el SKU. Las dos cosas, sólo en precaptura. | `[ICR.PB.4d]` (`143b18b74`) y `[ICR.PB.4e]` (`f552f9f58`). |
| Conteo de tienda | Un anaquel nunca tiene más de dos personas (en Yurécuaro llegaron cuatro). | `[ICR.13+13.DOS]` (`143b18b74`). |
| Conteo de tienda | El buscador no se limita al folio: si alguien movió producto, lo que realmente está se tiene que poder anotar. | El buscador también busca en el catálogo y marca el resultado «fuera del folio». |
| Conteo de tienda | A las cuentas «sin acceso» asignadas al folio se les da un permiso propio de contar, **temporal**. | 20 cuentas. Se retira al cerrar el acta (E23). |
| Recuentos | El barrido se tiene que poder cerrar sin perder información. | `[ICR.13+13.BARRIDO]` (`5c9938c70`): lo que el barrido vio y el folio no traía se da de alta con el teórico del libro. |
| Recuentos | **Sólo los terceros conteos (92).** Dirigidos, muestra, escalamientos, búsquedas y anaqueles quedan para estadística. Todos los asignados pasan a supervisor para poder hacer terceros. | `[ICR.13+13.PRIO]` (`188b86286`): en este folio, «Recontar» sólo reparte `tercer_conteo`. |
| Recuentos | El tercer conteo se cuenta **sólo en tienda**, y el servidor le **suma lo precapturado en bodega** de ese producto. | `[ICR.13+13.TIENDA]` (`fc74a45a3`). ⚠️ Los terceros tomados antes de que esto llegara a producción no traen la suma: hay que revisarlos uno por uno. |

## Por qué hubo tantos parches: la causa raíz

1. **El mapa de ubicaciones no coincide con Kepler.** Al cierre había **772 recuentos de búsqueda**: productos que el mapa pone en un anaquel y nadie encontró ahí. O el mapa está viejo, o el producto está agotado o en otro lugar. Cada uno es un viaje.
2. **Las unidades fabrican diferencias falsas:**
   - En la captura, una caja sin factor se guarda como una pieza (E22).
   - «Recontar» sólo acepta la unidad base (E25).

   Cada diferencia falsa dispara un dirigido. Una muestra que reprueba por una diferencia falsa escala a recontar **todo** lo de esa persona, y dos errores en un anaquel mandan a recontar el anaquel completo.
3. **El método se aplicó sin ajustarlo a esta sucursal.** La muestra de 13 por ronda, el escalamiento por persona y el recuento de anaquel con dos errores suponen unidades confiables y un mapa al día. Con los puntos 1 y 2 rotos, el volumen se multiplicó: al cierre esperaban unas 2,100 tareas. Los escalamientos son de un puñado de personas cuya muestra reprobó (9 a media tarde), no de cientos de contadores. Además, los recuentos empezaron con anaqueles de tienda todavía abiertos (E26).
4. **No hubo ensayo de punta a punta, y el código era del mismo día:**
   - El folio de prueba de la mañana se contaminó en E13.
   - El recorrido completo (folios 28 y 29) se hizo esa misma tarde.
   - Varios arreglos salieron a producción durante el conteo, y cada despliegue reinicia la API.

## Estado al cierre del día (8:13 pm)

- El folio sigue **en conteo** y la tienda sigue **congelada**. Los 92 anaqueles están cerrados: 3,116 capturas sobre 2,122 productos.
- Recuentos:

| Lista | Pendientes | Tomados | Hechos |
|---|---:|---:|---:|
| Tercer conteo | 90 | 4 | 0 |
| Dirigido | 472 | 4 | 221 |
| Muestra | 170 | 14 | 175 |
| Escalamiento | 598 | 0 | 0 |
| Búsqueda | 772 | 0 | 0 |
| Anaquel | 50 | 0 | 0 |
| Barrido | 6 | 3 | 5 |

- **27 sellos de bodega sin revisar.**
- El acta no se puede firmar mientras el folio siga en conteo.

## Lo que queda por decidir y lo que hay que deshacer

**Lo que decide Edgar:**

- **D1 · Cómo se cierra el folio.**
  - (a) Acta con salvedades: se firma con los terceros que haya y se declara lo no recontado.
  - (b) Terminar antes los 90 terceros: son tareas cortas, sólo de tienda, y el servidor suma la bodega.

  Recomendación: (b) a primera hora, y después (a) para todo lo demás.
- **D2 · Ajuste en Kepler y descongelar la tienda.** Sólo con el acta firmada.
- **D3 · E19.** ¿Un tercer conteo muy alejado de los otros dos se confirma o lo cuenta otra persona?

**Lo que decidió Edgar al cerrar (8-dic, 11:40 pm):**

- **D1 → (a), firma con salvedades.** Dirección firma el acta aunque no cumpla, escribiendo por qué; lo no recontado queda declarado en el acta. El sistema no lo permitía: se construyó `[ICR.13+13.F.S]`.
- **D2 → al ajuste entra sólo lo confirmado.** Lo que confirmó un recuento ciego, un tercer conteo con mayoría o una búsqueda, y lo que se contó igual a Kepler dentro de la tolerancia. Lo no confirmado —sin recontar, sin tercer conteo o que nadie encontró— **se queda como dice Kepler**, va declarado en el acta y a un conteo cíclico. ⚠️ Por eso lo confirmado sale casi todo del lado de los sobrantes: los faltantes son justo lo que quedó sin recontar. El ajuste no es la foto de la tienda; la foto completa es ajuste más salvedades.
- **Los negativos de Kepler en los que no se contó nada se quedan negativos** (no se llevan a cero).
- **El ajuste lo escribe O15, que todavía no existe.** ⛔ El cierre del inventario total no sirve para este folio: es cuadre a cero y pondría en cero todo lo no contado.
- Mientras tanto, el ajuste propuesto y la lista de salvedades salieron como archivos para que Inventarios los revise. No están en el repo: llevan montos.
- D3 sigue abierta.

**El cierre con ajuste (O15, 9-dic) y cómo lo hace Kepler en la 02:**

- Se construyó `[ICR.13+13.O15]`: con el acta firmada, «Cerrar con ajuste» fija sólo lo confirmado y deja lo demás como Kepler; los lotes para Kepler salen de ahí con el ajuste que ya existía.
- Revisado en el ODS, sólo lectura: Kepler captura el inventario físico de la 02 con un acta, una entrada y una salida por trimestre, **de noche y con la caja ya parada** (entre 19:56 y 21:27). El escritor de la Suite deja los mismos renglones, kárdex, existencia y costo de salida.
- Diferencias contra el escritor: Kepler deja vacía la fecha de autorización del encabezado (la Suite la escribe); cuando revalúa una entrada mueve el costo de entrada, y la Suite nunca lo hace (se concentra en los negativos; de dónde saca Kepler ese costo: NO MEDIDO); el acta de Kepler se calcula contra la existencia al capturar y la de la Suite contra la foto del corte.
- **Para no estorbar la operación:** el escritor bloquea las filas de existencia de cada producto hasta terminar, y las ventas de esos productos esperan. En la 02 no hay movimientos entre las 21:00 y las 06:00, así que se escribe **de 22:00 a 06:00**, con el ensayo en ROLLBACK primero.
- **La fecha del documento se decide antes de escribir:** con fecha del corte (8-dic), el kárdex queda desordenado en los productos que se vendieron después del corte; con fecha de la noche en que se escribe, el kárdex queda en orden. La existencia y la valuación quedan bien en los dos casos, porque el ajuste es una suma.
- Antes de escribir se sacan y se declaran los productos del folio que no tienen ficha o saldo en la base de la 02: uno solo hace que el escritor rechace el ajuste entero, como pasó en la 04.
- Faltan los permisos de `icrk8_inventario_fisico.sql` en la 02 (en la 04 ya están).

**Lo que hay que deshacer al cerrar el acta:**

- Retirar el permiso temporal de contar a las 20 cuentas (E23).
- Suspender la cuenta genérica de precaptura.
- Cambiar las contraseñas de las cuentas que se usaron en las pruebas con el navegador.

## Deuda con nombre (ADR-056)

- **Constantes con el id del folio 27.** `SOLO_LO_QUE_MUEVE_EL_NUMERO` y `TERCERO_SOLO_TIENDA`, en `recuento13.service.ts`, llevan el id del folio escrito en el código. Tienen que volverse parámetros del folio (método o `params`), o borrarse cuando este folio cierre.
- **Botón para reabrir un anaquel.** El endpoint existe, pero el panel no tiene el botón (E15).
- **Permiso de contar en preconteo.** Se intentó cambiar el guard para que, con el folio en preconteo, deje contar a los asignados sin la clave CONTAR. Se abandonó porque rompía los dobles de `contar-o-asignado.guard.spec`. Se resuelve junto con E23.

## Para el siguiente inventario: lo que agrega este día

- **Un ensayo de punta a punta el día anterior,** con la cuadrilla y el código que se va a usar. El día del conteo no sale nada a producción, salvo un arreglo que bloquee.
- **El mapa contra Kepler antes del corte.** Los productos que el mapa ubica y que no tienen existencia se depuran antes, para que no se vuelvan búsquedas.
- **Tercer conteo = tienda + bodega precapturada** como regla del método, no como parche de un folio.
- **Los recuentos esperan a que cierre la tienda** (E26), y un mismo producto se recuenta una sola vez aunque lo pidan varias listas (E20).
- **E17, E18 y E19** antes de volver a confiar en el panel y en la exactitud del acta.

## Por qué lo escrito no frenó nada — el análisis de fondo

> Pedido de Edgar, 2026-12-08, 9 pm: *«analízalo de fondo, esa falta de detalle, en no darle la
> importancia a cada cosa que se genera»*. De aquí salieron las reglas 21–24 de `CLAUDE.md` y el punto 8
> del «terminado» de [`METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md) (§5b).

**La conclusión: no nos faltó análisis, nos sobró.** Generamos más de lo que una persona puede leer, y lo
importante quedó enterrado y sin consecuencia. La «falta de detalle» es falta de atención, porque la
atención estaba repartida entre demasiadas cosas.

### 1. Todo lo que falló estaba escrito antes

| Lo que se escribió antes del 8-dic | Dónde | Lo que pasó el 8-dic |
|---|---|---|
| «Se construyó y se usó el mismo día: 14 defectos arreglados con la gente contando» | [Por qué fallaron](FASE_ICR_ANEXO_POR_QUE_FALLO_Y_COMO_NO_VUELVE_2026-12-04.md) §0, 4-dic | 26 errores; 22 commits del inventario ese día |
| «Sin ensayo aprobado con este commit, la apertura falla o se mueve la fecha» | mismo anexo, §5.1 | El candado no existe en el código; el ensayo con gente real (O14) no se hizo |
| «Equipo, permisos y catálogo verificados el día anterior» | mismo anexo, §5.1 | No se construyó; E23 (cuentas sin acceso) |
| «Con el error de Yurécuaro, 27 de 28 contadores van a recuento completo» | mismo anexo, §5.3 | 598 escalamientos |
| «Con la gente que hoy tiene cuenta no alcanza»; «unos 650 búsquedas» | `[ICR.13+13.O12]`, 6-dic | E1, E2, E23; 772 búsquedas |
| «NO MEDIDO: si el croquis corresponde al piso» | `[ICR.13+13.O11]`, 6-dic | Las búsquedas salen de ahí |
| La tabla pieza por pieza: «la decisión de cada pieza se toma al terminar el ensayo» | `[ICR.13+13.O9]`, 6-dic | Se quedó en borrador, sin firma |

### 2. Generamos más de lo que se puede leer

En la fase ICR hay 29 documentos (1.2 MB). Entre el 6 y el 8-dic entraron 41 commits del 13+13 y la
precaptura, con más de 37 mil líneas en 160 archivos. El servicio de conteo tiene casi 7,000 líneas, y en el
código del inventario hay 1,529 marcas ⛔/⭐: cuando todo está marcado como crítico, nada lo está. Es la
regla Q.5 del diseño aplicada a nuestro propio trabajo. Al llegar al inventario, 2 de los 24 items del
13+13 y la precaptura estaban cerrados.

### 3. Declarar sustituyó a hacer

De 18 commits de pantalla del inventario, 12 declararon algo sin ver o sin medir (6, literalmente «sin
validación visual»), y salieron igual. Cumplimos la regla 11 —declarar lo no medido—, pero declararlo no
tuvo consecuencia. Es la causa 3 de Yurécuaro, «los controles avisaban en vez de frenar», viviendo en la
forma de trabajar: **nuestro «NO MEDIDO» era un aviso, no un freno.**

### 4. Lo aprendido en texto no se hereda

La lección de unidades estaba medida y escrita en los comentarios de «Contar» (el factor del ERP coincide
con el del catálogo en el 4.1 % de los casos; varios arreglos desde Yurécuaro: `[ICR.M44]`, `[ICR.M55]`,
`[ICR.Z0.3]`, `[ICR.Z1.4]`). En el folio 27, «Contar» la
cumplió: de 3,116 capturas, 16 quedaron sin factor. «Recontar» se construyó un día después y sólo pide la
unidad base; el tercer conteo, igual. Y el parche de esa noche que suma la bodega al tercer conteo no
descarta las capturas sin factor, cuando el resto del código sí lo hace. Lo que vive como texto se pierde en
la siguiente pieza.

### 5. El mecanismo

- **Generar es casi gratis y poner atención es caro.** Las sesiones de Claude producen sin costo; leer,
  decidir y verificar lo hacen personas, y casi todo cae en el PM.
- **Escribir un documento se siente como avanzar**: el análisis se volvió el entregable en vez de volverse
  un freno.
- **Nada conecta una advertencia con un alto**: no tiene dueño, fecha ni consecuencia.
- **Con una fecha fija, cada advertencia se vuelve negociable**: la precaptura se diseñó la víspera y el
  ensayo nunca tuvo tiempo.

### 6. Las lecciones del día y su estructura (regla 22 aplicada a esta bitácora)

| Lección | Estructura que la hace cumplir | Estado |
|---|---|---|
| Una advertencia frena o se firma | Regla 21 y punto 8 del «terminado» | Escrita; ⛔ todavía no se ejecuta |
| Un evento en vivo tiene veda | El despliegue automático se niega a soltar con un folio en conteo | **Todavía no aprendida** |
| Sin ensayo no se abre el folio real | Candado en `openCount`: ensayo aprobado con el commit que corre | **Todavía no aprendida** |
| Preparación medida el día anterior | Script de sólo lectura, rojo o verde: cuentas, mapa contra Kepler, factores, volumen de recuentos | **Todavía no aprendida** |
| Una cantidad siempre con unidad y factor | Una sola pieza de captura (la de «Contar») usada por «Recontar», tercer conteo y ajuste, con su compuerta | **Todavía no aprendida** (E22, E25) |
| La precaptura es la verdad | `[ICR.PB.6]` con `precaptura-verdad.spec.ts` | Aprendida (prueba negativa hecha) |
| Un anaquel, máximo dos personas | `[ICR.13+13.DOS]` en la consulta de ayuda | En el código; ⚠️ sin prueba negativa |

## El proceso detrás de cada error

> Pedido de Edgar, 2026-12-08, 9:40 pm: *«detállame error por error, pero no te bases en los resultados,
> sino en el proceso que hay por detrás»*. Para cada error se rastreó cómo nació la pieza: qué commit la
> trajo, cuándo, con qué prueba y qué declaró. Lo que no se pudo rastrear dice **inferido**.

### El dato de partida

El 13+13 entró a `main` el **6-dic a las 9:53 pm en un solo commit** (`73bc1a562`): 101 archivos y 21,700
líneas —modelo, motor, API, pantallas, simulador y escenarios—, que su propio mensaje declaraba *«PROBADO EN
LOCAL, nada más»* y *«ninguna pantalla se ha visto en un teléfono real»*. La precaptura se construyó el
7-dic entre las 4:25 pm y las 11:04 pm, con ocho commits. La prueba arrancó el 8-dic a la 1:30 pm y el inventario real, a las 3 pm. **Ninguna pieza se usó con
gente real antes del día en que se usó en real.**

### Error por error

| # | Qué se vio | El proceso que lo produjo | El paso que faltó |
|---|---|---|---|
| E1 | La lista de capitanes daba error | El cambio de permisos que trajo el comentario con `?` se escribió **la mañana del inventario** (`dc7402cd7`, 11:09 am) y falló al abrir la prueba, cerca de la 1 pm. La trampa —knex cuenta el `?` de un comentario— ya estaba descrita en [`GOTCHAS.md` §71](../../GOTCHAS.md), como texto | Veda del día del evento; la trampa como candado, no como párrafo |
| E2 | La lista escondía supervisores | El 13+13 cambió de dónde sale el papel de supervisor (de la clave global a la asignación al folio), pero la lista seguía filtrando con la regla vieja. Nadie recorrió qué pantallas leían ese papel cuando cambió su fuente | Recorrer lo heredado al cambiar una regla |
| E3 | El capitán no se encontraba por usuario | El diálogo se armó desde los datos (el nombre) y no desde quien lo usa, que conoce el usuario | Recorrido con el papel |
| E4, E11 | El historial mostraba el código de barras y «Nivel ?» | El renglón guarda lo que había al anotar y no se refresca; se diseñó para el caso feliz (producto ya identificado, nivel conocido). Ninguna pantalla se había visto en un teléfono | Recorrido en teléfono con datos reales |
| E5 | La prueba bloqueaba abrir el real | Dos piezas de fechas distintas: el folio de prueba (2-dic) y el candado por ritmo del 13+13 (6-dic). Un comentario afirma que «conviven por otro ritmo» y nada se lo asigna; ninguna prueba abre un real con una prueba viva | Probar la combinación; un comentario que afirma un comportamiento lleva su prueba |
| E6 | Un SKU real salió «no identificado» | Decisión de diseño razonable tomada en aislado (evitar un sobrante falso), que nadie contrastó con la operación (la mercancía se mueve de anaquel) | La regla se decide con negocio, antes |
| E7 | El buscador sin red no tenía el catálogo completo | El requisito se pidió **ese mismo día**; se construyó en horas y se revirtió porque rompió el tope de tamaño de la app, que nadie revisó antes de empezar | Alcance cerrado una semana antes |
| E8 | El panel decía «sin anaquel» de quien ayudaba | La ayuda por niveles y el panel leen tablas distintas; se construyeron por separado (**inferido**: no se midió en el código del panel) | Recorrer la frontera entre piezas |
| E9 | Nadie mandaba a recontar | El modelo suponía recontadores aparte. **Quién recuenta si no hay más gente** se decidió a las 2:00 pm del día, y abrir el folio no exige lo que el modelo necesita para funcionar | Decisiones de negocio antes; la precondición como candado |
| E10 | El aviso al recontador no tenía botón | El servidor manda un texto y la pantalla lo pinta. Nadie preguntó «¿y qué hace la persona después?» | Recorrido con el papel |
| E12 | «Recontar» decía qué buscar, no dónde | El dato existía en el mapa; la pantalla se diseñó desde la tarea del modelo (producto y cantidad), no desde la persona que camina el piso | Las cinco preguntas de diseño contestadas con quien lo usa |
| E13 | El remedio de E9 tiró los recuentos | **Se intervino en vivo por fuera del sistema**: Claude cambió los papeles por la API sin pasar por el modelo ni ensayarlo en una copia. El modelo lee el papel «al momento» y descartó sus capturas | En vivo no se interviene por fuera del sistema |
| E14 | Una persona ajena veía el folio | El 13+13 se montó sobre el servicio del conteo viejo, cuyo «modo abierto» es de junio. La intervención de E13 dejó al folio sin contadores y despertó ese comportamiento heredado | Recorrer lo heredado; no intervenir por fuera |
| E15 | Un anaquel cerrado por error no se reabría | El diseño cubría el camino feliz; la acción de deshacer no existía. Al agregarla hoy se hizo el endpoint sin el botón | Ensayar con errores humanos, no sólo de conteo |
| E16 | La precaptura salía vacía | El folio en dos tiempos se diseñó **la víspera**. El universo se sembraba al corte, un supuesto del folio de un solo tiempo que nadie revisó al partirlo en dos | Veda; recorrer lo heredado |
| E17 | No se podía volver a un tercer conteo tomado | La pantalla contempla «sin tomar» y no el estado intermedio | Matriz de estados de la pantalla |
| E18 | La exactitud salió 100 % con un error | La cifra del acta no tiene una prueba con un caso de respuesta conocida | Todo instrumento arranca con un control conocido |
| E19 | Un tercer conteo muy lejano se aceptó sin alerta | La regla no estaba decidida | Decisiones de negocio antes |
| E20 | El mismo producto se recontó varias veces | Cada lista (dirigido, muestra, barrido) se diseñó por separado; nadie sumó el trabajo por producto | Mirar el proceso entero, no la pieza |
| E21 | El rótulo prometía lo que el servidor no deja | El texto se escribió sin contrastarlo con el servidor | Cada texto que promete algo se contrasta |
| E22 | Cajas guardadas como piezas; «CAJA» y «CJA» no empatan | La lección se midió en Yurécuaro y vivió en comentarios; el catálogo de códigos se siguió usando como fuente de factor, aunque se sabía poco fiable, y las etiquetas no se normalizaron. La capa de datos (C0) no se cerró antes de construir encima | C0 primero; la lección como estructura |
| E23 | Las cuentas «sin acceso» no veían «Contar» | Se advirtió el 6-dic (`[ICR.13+13.O12]`), como texto. Nadie entró con una de esas cuentas antes del día | Advertencia que frena; revisión del día anterior |
| E24 | Al cambiar de cuenta se veía al usuario anterior | Nadie probó lo que pasa en piso: teléfonos compartidos que cambian de dueño | Ensayo en las condiciones reales |
| E25 | «Recontar» sólo aceptaba la unidad base | «Recontar» se construyó aparte de «Contar» y no heredó su pieza de captura | Una pieza compartida (`libs/`) |
| E26 | Se mandó a recontar con anaqueles de tienda abiertos | Cuándo nacen los dirigidos de sobrante nunca se ensayó con la cuadrilla real, y el remedio de E9 cambió quién recuenta | Ensayo; decisiones antes |

### Los errores del proceso de entrega del mismo día

| # | Qué pasó | El proceso que lo produjo |
|---|---|---|
| P1 | Un arreglo necesitó **tres commits en 27 minutos** (2:53, 3:12 y 3:20 pm): el primero rompió las pruebas contra base real y el build de la API | Los commits se arman fuera del árbol compartido para no pisar a otros, y por ese camino **el `pre-push` revisa el árbol y no el commit**: la compuerta de acentos graves existía y no vio el defecto |
| P2 | E7 se construyó, se empujó y se revirtió en la tarde | El tope de tamaño de la app sólo lo revisa el CI, después de empujar |
| P3 | A las 4:02 pm otra sesión hizo que todo lo que el CI sella se suelte solo a producción | Un cambio de infraestructura entró el día del evento. Desde ahí, **cada push reinició la API con la gente contando** |
| P4 | Claude empujó documentación con gente contando | La regla «el día del evento sólo sale el arreglo pedido» no existía, y la sesión supuso que ya nadie contaba sin medirlo |
| P5 | El parche que suma la bodega al tercer conteo no descarta las capturas sin factor | Se escribió en caliente, sin buscar la lección de unidades que el resto del código ya cumple |
| P6 | Dos parches llevan el folio 27 escrito en el código | La salida rápida en vivo; queda como deuda con nombre |

### Los ocho procesos que fallaron

| Proceso que falló | Errores | Qué cambia en la forma de trabajar |
|---|---|---|
| **1. Se construyó sin la persona que lo usa** | E3, E4, E10, E11, E12, E15, E17, E21, E24 | El ensayo de D-2 (regla 23) es **por papel, en teléfono, con cuentas reales**: contador, precapturista, recontador, supervisor, capitán y cuenta sin acceso. La pantalla que no se recorrió no sale |
| **2. Lo nuevo se montó sobre lo viejo sin recorrer la frontera** | E2, E5, E8, E14, E16 | Al montar sobre una pieza existente, se listan los comportamientos que hereda y se prueba la combinación (regla 26) |
| **3. Se cambió el mismo día y la víspera** | E1, E7, E16, P1–P4 | Veda: D-7 nada nuevo, D-2 código congelado, día D sólo el arreglo pedido (regla 23) |
| **4. Se intervino en vivo por fuera del sistema** | E13, E14 | Con gente operando no se cambian datos, papeles ni estados por la API o la base: se usa una acción del sistema, o se ensaya antes en una copia (regla 25) |
| **5. Reglas de negocio sin decidir** | E6, E9, E19, E20, E26 | Antes del evento, la lista de decisiones firmada; lo que no se decidió es un riesgo con nombre (regla 21) |
| **6. El dato del mundo sin medir (C0)** | E22, E23, las búsquedas | La revisión de preparación del día anterior, rojo o verde (`[MET.PRECEDENTE.3]`) |
| **7. Lección escrita, no construida** | E1, E22, E23, E25, P5 | Regla 22: pieza compartida, candado o prueba; antes de construir, se busca la lección del tema |
| **8. Instrumentos sin control conocido** | E18 | Toda cifra que se publica (exactitud, acta) arranca con un caso de respuesta conocida (regla 12) |

**Lo que tienen en común:** en los ocho, el proceso validó la **pieza** —que compile, que pase sus
pruebas, que su comentario diga lo correcto— y no el **proceso** donde la pieza vive: la persona con el
teléfono, la pieza vieja de al lado, el dato real, la regla de negocio, el día del evento. Esa es la forma
de trabajar que cambia.

## Lo que hicimos mal: no ponerle atención al detalle

> Pedido de Edgar, 2026-12-09: *«recuerda que nos debemos enfocar en lo que hicimos mal, en no ponerle
> atención al detalle»*. Esta sección no propone herramientas: dice qué dejamos de mirar.

**En una frase: cumplimos la forma y no miramos el resultado.** La ficha, la prueba y la compuerta se
escribieron; lo que contestaron no lo leyó nadie.

### El detalle que lo demuestra (medido el 9-dic a las 10:30 am)

- **La batería del inventario contra base real funciona, y nadie la leyó.** El job «Inventario contra
  Postgres real (bloquea)» tiene su prueba negativa y se pone rojo cuando debe. Está rojo en todas las
  corridas de `main` que terminaron desde el 8-dic a las 3 pm: 20 hasta las 10:30 am del 9-dic. Las
  demás se cancelaron porque otro push les cayó encima. En ese tiempo entraron a `main` 17 commits del
  inventario.
- **Lo que marca, a las 10:30 am del 9-dic:**
  - 1,357 pruebas: 29 rojas (15 declaradas como deuda), 8 saltadas y 22 problemas sin declarar.
  - El permiso del recuento rechaza al recontador.
  - Quitar del equipo a quien ya recontó debía rechazarse, y pasa.
  - El buscador ciego deja salir un producto de fuera del folio y trae un campo de más.

  **No se sabe** si son defectos o pruebas que nadie actualizó cuando las reglas cambiaron en vivo. Las
  dos cosas son descuido.
- **El paso se llama «bloquea» y no bloquea.** El sello sólo exige build y secretos, y desde el 8-dic a
  las 4 pm lo sellado se despliega solo. Es un rótulo que miente: el mismo defecto que E21, pero en
  nuestra propia herramienta.
- **Con ese rojo entraron a producción, el 9-dic:** la firma con salvedades (00:17), el cierre con ajuste
  (9:57) y dos arreglos del cierre (10:10 y 10:21).
  - El commit del cierre declara su prueba contra base real «NO MEDIDA hasta que corra el CI», y se
    empujó igual: el detalle quedó escrito y no se atendió.
  - El arreglo de las 10:21 reconoce que esa prueba «no llegaba a medir».
  - El folio seguía en conteo: alguien tomó un recuento a las 9:53, y la API se reinició con cada uno de
    los tres despliegues de esa mañana.
- **Tres commits de la racha roja son de la sesión de Claude que escribió el análisis de fondo**
  (`f0e1664be`, `80372d38f`, `9be111322`). Verificó que llegaran a producción con `/api/health` y nunca
  abrió el resultado de las pruebas. Escribió «el proceso validó la pieza y no el proceso» con la prueba
  del proceso en rojo.
- **La lección ya estaba escrita** desde el 6-dic, en la memoria de esa misma sesión: «el latido en rojo
  no lo mira nadie». Escrita, no aplicada.

### Los detalles de pantalla que se veían con una mirada

Cada uno se habría visto abriendo la pantalla una vez, con la cuenta de su papel, en un teléfono:

- «Nivel ?» y el código de barras en el historial (E4, E11).
- Un aviso al recontador sin botón (E10).
- «Recontar» decía qué buscar y no dónde (E12).
- Un rótulo prometía lo que el servidor no deja hacer (E21).
- Una exactitud de 100 % con un error dentro (E18).
- Al cambiar de cuenta se veía a la persona anterior (E24).
- Las cuentas «sin acceso» no veían «Contar» (E23).
- «CAJA» y «CJA» sin igualar, cuando ya se sabía que el factor del ERP coincide con el del catálogo en el
  4.1 % de los casos (E22).

Ninguno era difícil de ver. Nadie miró.

### Los descuidos de la sesión de Claude

- Cambió papeles por la API sin ensayarlo en una copia: canceló 136 recuentos y le abrió el folio a una
  persona ajena (E13, E14).
- Empujó documentación suponiendo, sin medirlo, que ya nadie contaba (P4).
- Publicó cifras sin revisarlas y las corrigió después: «12 de 18 sin validación visual», que eran 6
  literales, y una hora de arranque equivocada.
- Escribió el análisis y no abrió el reporte del CI ni una vez.

### Por qué no miramos

- **Comprobamos la presencia, no la respuesta.** Si existen la ficha, la prueba, la compuerta o el
  `health ok`, se da por cumplido. Nadie lee lo que contestan.
- **Producimos más rápido de lo que leemos.** Tres commits del cierre en una mañana, y uno a medianoche,
  con el rojo ahí desde la tarde anterior. La atención va a generar lo siguiente, no a revisar lo que
  regresa.
- **Todo está marcado como crítico, así que nada lo está**: 1,529 marcas ⛔/⭐ en el código del inventario
  y 68 en `CLAUDE.md`.

### Lo que significa

Algo está terminado cuando alguien **miró su resultado** y puede decir qué vio: el CI completo y no sólo
el sello, la pantalla con la cuenta del papel, la cifra contra su testigo. Lo demás no cuenta como
hecho. Queda en el método como [§A.8](../../METODO_DE_TRABAJO.md#a8-terminado-es-haber-mirado-el-resultado).

| Lección | Estructura que la haría cumplir | Estado |
|---|---|---|
| Un rojo de una compuerta que dice «bloquea» frena el despliegue, y alguien con nombre lo lee el mismo día | El sello exige ese job, o el job deja de llamarse «bloquea»; su rojo le llega a una persona (`[MET.PRECEDENTE.9]`) | **Todavía no aprendida** |
| Terminar es decir qué se miró | Al cerrar, la sesión dice «Miré: …» (CI por job, la pantalla con el papel, la cifra contra su testigo) o «no miré» (`[MET.PRECEDENTE.10]`) | **Todavía no aprendida**: hoy sólo lo pide el método |
