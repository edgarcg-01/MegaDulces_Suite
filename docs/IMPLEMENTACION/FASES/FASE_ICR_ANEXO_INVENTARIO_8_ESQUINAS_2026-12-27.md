# ICR · Inventario de 8 Esquinas (2026-12-27): qué pasó, qué aprendimos y qué mejorar

> Folio `INV-2026-00031`, método 13+13 con recuento de diferencias. Edgar, 2026-12-27: *«revisa qué lección nos llevamos
> de este inventario, en mejoras posibles; una lista de mejoras en el sistema»*.
>
> **Esta lista junta los pendientes del inventario**, que estaban repartidos entre la
> [auditoría visual](FASE_ICR_ANEXO_AUDITORIA_VISUAL_PM_2026-12-02.md) (paridad de Contar y Recontar, R7) y la
> [prueba de La Piedad](FASE_ICR_ANEXO_PRUEBA_13MAS13_ABASTOS_2026-12-08.md). **Estado al 2026-12-28:** en producción
> `8E.1`–`8E.20`, `8E.22`–`8E.26` y `8E.32`–`8E.36` (a `8E.22` le faltan dos puntos, que dice su renglón) (Edgar, esa noche: *«todo en prod antes de las 7, testado y terminado»*). Lo demás sigue pendiente.
>
> Medido en producción el 2026-12-27, sólo lectura. Lo que se dedujo o no se midió se dice. El repo es público: no hay
> importes ni nombres de personas.

## Cómo salió, contra La Piedad (8-dic)

| Qué | La Piedad | 8 Esquinas | Lectura |
|---|---|---|---|
| Captura | 4 h | Bodega de 14:48 a 17:26; tienda de 16:36 a 18:50 | La tienda tomó 2 h 14 min; la meta es menos de 2 h |
| Total con recuentos | 6.5 h | 4 h 5 min (14:48 a 18:53) | Mejor |
| Tiempo entre un producto y otro (mediana) | 29 s en el mismo nivel | 31 s, contando también los cambios de nivel | El ritmo por persona no cambió |
| Salidas de la app | 497 (724 min) | 97 (unos 90 min) | Mucho mejor. Coincide con que la pantalla ya no se apaga |
| Capturas deshechas | 9 % | 9 % | Sin cambio |
| Códigos sin reconocer | 52, ninguno resuelto | 40, 2 entraron al folio | Sigue sin resolverse durante el conteo |
| Recuentos cancelados al cerrar | unos 2,280 | 899, y 505 hechos | Mejor, todavía mucho |
| Personas por nivel | hasta 4 por anaquel | 464 de 468 niveles con una sola | El reparto funcionó. Un anaquel tuvo tres personas |

**Cerró con** 1,085 de 2,914 productos confirmados. A Prevención pasan 1,829: 1,075 que Kepler tiene y nadie encontró, 537
sin recontar, 107 que el recuento no confirmó, 104 sobrantes y 6 con una unidad sin equivalencia.

## Las siete lecciones

1. **Lo que sólo vive en el teléfono se pierde.** 69 capturas nunca entraron al folio y el servidor no sabe de qué producto eran.
2. **La misma mercancía se puede contar varias veces sin que nadie lo note.** Tres anaqueles de bodega quedaron con los
   mismos productos y las mismas cantidades.
3. **Lo que no se contó se descubre cuando la gente ya se fue.** Una familia completa de productos salió faltante: lo más
   probable es que esté en un lugar que nadie contó (deducido, falta ir a verlo).
4. **El capitán no puede arreglar lo que pasa en el piso.** Soltar un anaquel, reabrirlo, mover un nivel o poner un nombre
   dependía de otra cuenta o no existía.
5. **Mover gente a medio conteo cuesta capturas.** 35 de las 69 se rechazaron porque la persona ya no era contadora o su
   nivel ya era de otra.
6. **Recontar corrige cantidades, no productos.** Si la primera persona se equivocó de producto, el recuento no lo arregla.
7. **Los recuentos no alcanzan, y no se hacen primero los que importan.** 537 productos se quedaron sin recontar; unos 260
   productos concentran cerca de tres cuartas partes del dinero en diferencia.

## La lista de mejoras

**Prioridad:** 🔴 pierde información o da un número falso · 🟠 detiene a la gente · 🟡 ahorra tiempo.

### A · No perder ni una captura

| # | Mejora | Qué pasó | Cómo se sabe que quedó |
|---|---|---|---|
| `8E.1` 🔴 | **Toda captura llega al servidor, aunque no se pueda aplicar** (diseño abajo) | 69 capturas fuera: 33 con un código que es de varios productos, 20 de personas que ya no eran contadoras, 15 de un nivel que pasó a otra persona y 1 «No hay» rechazado | Al terminar, las capturas del teléfono son las mismas que tiene el servidor, y «Terminé» avisa si falta una |
| `8E.2` 🔴 | **Preguntar «¿ya le pusieron nombre?» sin volver a mandar la captura** | El teléfono la reenvía cada 30 s sin decir que suma ni en qué nivel, y el servidor la rechaza: 3,701 de los 3,967 rechazos del día. `consultarNombradasPorElSupervisor`, en `inventory-offline.service.ts` | Cero rechazos `SOLO_SUMA_EN_13_13` y `PRECONTEO_SIN_NIVEL` por esa consulta |
| `8E.3` 🔴 | **Quitar a alguien o soltar su anaquel espera a que suba lo suyo**; si el teléfono no contesta, dice cuántas faltan | 20 capturas de dos personas a las que se quitó a medio anaquel | Prueba: quitar a un contador con capturas sin subir no pierde ninguna |
| `8E.4` 🔴 | **Pasar un nivel a otra persona respeta lo ya anotado ahí** | 15 capturas de dos personas rechazadas con «Ese nivel lo cuenta otra persona» | Lo anotado antes del cambio entra |
| `8E.5` 🟠 | **Al cambiar de cuenta no queda nada de la persona anterior** | Repetido de La Piedad (E24): la app guarda los datos de la cuenta un día | Entrar con otra cuenta muestra su nombre y su trabajo desde la primera pantalla |
| `8E.6` 🟠 | **«No se guardó» sólo sale si no se guardó** | Salió con el cambio ya guardado | Prueba con la respuesta lenta del servidor |

### B · Que el capitán y los supervisores resuelvan ahí mismo

| # | Mejora | Qué pasó | Cómo se sabe que quedó |
|---|---|---|---|
| `8E.7` 🔴 | **El capitán no se puede dejar fuera de su folio** | Al agregarlo como contador perdió el panel y no pudo firmar hasta que otra cuenta lo quitó | El sistema avisa antes y no lo deja sin panel |
| `8E.8` 🟠 | **Soltar un anaquel, pasarlo a otra persona o mover un nivel, desde el panel** | Cada caso necesitó otra cuenta o varios pasos | Un botón en el renglón del anaquel: «Pasar a otra persona», entero o la mitad de los niveles que faltan. Lo contado se queda. Nadie recibe dos anaqueles, y a quien ya terminó se le vuelve a dar trabajo |
| `8E.9` 🟠 | **Reabrir un nivel cerrado, con motivo y sin perder lo contado** | Se saltaron productos de un nivel ya cerrado; hoy sólo se reabre durante la pre-captura (E15) | No se reabre: el sistema vuelve a leer la historia en orden y reabrir dejaría sin sostén los recuentos ya hechos. «Agregar un producto que se saltaron» lo mete en el nivel cerrado, con motivo y a nombre de quien lo agrega; si no cuadra, lo recuenta otra persona |
| `8E.10` 🟠 | **El supervisor le pone nombre a un código sin reconocer mientras se cuenta** | 38 códigos llegaron al cierre sin nombre | Ya estaba en el panel del supervisor desde el 24 de diciembre, con lugar, cantidad, código y quién lo anotó. En 8 Esquinas se le puso nombre a 1 de los 38: falta que alguien lo atienda durante el conteo, no construirlo |
| `8E.11` 🟡 | **Asignar al equipo pegando la lista** y repartirlo por supervisor | La lista cambió varias veces y se capturó persona por persona | 30 personas en un solo paso, y dice quién no tiene cuenta. Repartirlas por supervisor sigue a mano |
| `8E.12` 🟡 | **Dirección puede encender el inventario real de una sucursal** | La cuenta principal no tenía ese permiso y se detuvo la apertura. La migración es `20261227143942` | La cuenta principal lo enciende sin pasos extra |

### C · Contar una sola vez, y contarlo bien

| # | Mejora | Qué pasó | Cómo se sabe que quedó |
|---|---|---|---|
| `8E.13` 🔴 | **Avisar si dos anaqueles salen iguales**, antes de cerrar el segundo | Tres anaqueles con los mismos productos y cantidades, por dos personas. Contados una vez, 14 de los 20 productos repetidos quedan a 5 % o menos de Kepler | «Esto es igual a lo contado en BB01. ¿Es otra mercancía?» |
| `8E.14` 🔴 | **Confirmar una cantidad imposible** | Un nivel quedó con más de 95 mil piezas de un código sin reconocer | Pide confirmar cuando rebasa por mucho lo que ese producto suele tener |
| `8E.15` 🔴 | **Antes de que la gente se vaya, mostrar lo que no apareció, agrupado por marca o familia** | Una familia completa faltante y 1,075 productos que nadie encontró | El panel dice «Esta marca no apareció en ningún lugar» y manda a alguien a buscar |
| `8E.16` 🟠 | **Avisar cuando se anota un producto muy parecido al que va en ese lugar** | Nueve pares donde a uno le falta casi lo que al otro le sobra | Al anotarlo dice «Aquí suele estar X. Revisa cuál tienes en la mano», sin detener a nadie: es un aviso y no una pregunta porque, medido con dos inventarios, casi siempre el parecido sí estaba ahí. Sólo donde la sucursal tiene mapa de productos: en 8 Esquinas no lo hay |
| `8E.17` 🟠 | **Confirmar un nivel que se cierra vacío** si el mapa tiene productos ahí | Un nivel se cerró con productos saltados | Muestra cuáles eran y pide confirmar |
| `8E.18` 🟡 | **Escribir el SKU sin pelear con el teclado:** al quinto dígito el producto entra solo, y el teclado no tapa «Anotar» | Edgar, durante la pre-captura: la interacción con el teclado es muy mala | A 390 × 844 y 393 × 407: anotar por SKU sin tocar nada de más |

### D · Recontar

| # | Mejora | Qué pasó | Cómo se sabe que quedó |
|---|---|---|---|
| `8E.19` 🔴 | **«Es otro producto» al recontar** (diseño abajo) | Pedido de Edgar durante el conteo | El equivocado queda en cero ahí, el correcto entra, y se ve quién lo corrigió |
| `8E.20` 🔴 | **Primero las diferencias que más dinero mueven** | 537 productos sin recontar cuando se acabó el tiempo | A la hora de corte, lo que falta es lo de menor valor |
| `8E.21` 🟠 | **Decidir si la bodega pre-capturada se recuenta** | Salieron 397 recuentos de bodega: 171 hechos y 226 cancelados. En La Piedad se había decidido que lo pre-capturado es la verdad | La regla queda escrita con su dueño, y el reparto la cumple |
| `8E.22` 🟠 | **Terminar la paridad con Contar** (13 puntos de la auditoría visual) | Faltan, entre otros: escanear para confirmar, la cámara, sumar dos unidades y que la pantalla no se apague | Una prueba truena si una pantalla lo tiene y la otra no. Quedan dos puntos, con su porqué en la tabla de la auditoría: corregir después de enviar y guardar los rechazos |

### E · Al cerrar y antes del siguiente

| # | Mejora | Qué pasó | Cómo se sabe que quedó |
|---|---|---|---|
| `8E.23` 🔴 | **Apartar un producto confirmado que se sabe dudoso**, antes de preparar su ajuste | Un producto de los anaqueles repetidos quedó confirmado: el recuento también lo contó dos veces | Se marca con motivo, no entra al ajuste y pasa a la lista de Prevención |
| `8E.24` 🟠 | **Una revisión del día anterior, en verde o rojo** | Se descubrió el mismo día: personas sin cuenta, un anaquel fuera del folio, tres vacíos, una entrada sin aplicar en Kepler y el permiso para abrir | Una pantalla con cada punto y quién lo resuelve: «Revisar una sucursal», en la lista de inventarios |
| `8E.25` 🟠 | **Depurar el mapa contra Kepler antes de contar** | 1,075 productos con existencia que nadie encontró. En La Piedad fueron 772 búsquedas | Lo que no tiene lugar conocido se revisa antes del día: la misma pantalla lo cuenta y lo lista por producto |
| `8E.26` 🟡 | **Dar de alta antes los códigos que no se reconocen** | Ninguno de los 38 casa con el catálogo, ni por parecido | «Revisar una sucursal» lista los códigos leídos en inventarios anteriores que el catálogo sigue sin conocer: dónde se vieron, y de qué producto son si un supervisor ya lo dijo. El alta se hace en el catálogo |

### F · Encontrado al probar

| # | Mejora | Qué pasó | Cómo se sabe que quedó |
|---|---|---|---|
| `8E.35` 🔴 | **Que las pantallas del inventario sirvan por la dirección interna** (sin https) | «Agregar un producto que se saltaron» y «Salidas de bodega» fallaban al guardar: usaban una función del navegador que sólo existe con https | Una prueba truena si una pantalla del inventario vuelve a usarla directo |
| `8E.36` 🟡 | **Los avisos del conteo en palabras completas** | Decían «3 captura(s)», «2 contador(es)» | Una prueba truena si una pantalla del conteo vuelve a escribirlo así |
| `8E.37` 🔴 | **El supervisor del folio resuelve las capturas que no entraron**, desde su panel. Construido el 2026-12-28, sin subir | El servidor se las negaba: 98 de 98 lecturas de los supervisores el 27 de diciembre. Por eso los códigos sin nombre llegaron al cierre (corrige la causa que dice `8E.10`). Y a un capitán que además supervisa, «Quién cuenta» le decía «Sin capitán» | `supervisor-del-folio-puede.spec.ts`: sin las marcas, 7 pruebas en rojo. Mientras no suba: el capitán no se pone también de supervisor |
| `8E.38` 🟠 | **Al quitar a alguien, su teléfono se lo dice**, y a quien lo quita se le avisa si le faltan capturas por subir | Ensayo del 28 de diciembre: el teléfono siguió diciendo «Sigue contando». No se perdió nada: sus 2 capturas llegaron como pendientes | Quitar a un contador y ver en su teléfono «Ya no estás en este conteo» |
| `8E.39` 🟠 | **«Es otro producto» y el barrido ofrecen todas las unidades** | El buscador del folio lee las unidades del catálogo de códigos (`completar`, en `buscador-del-folio.ts`) y no de `unidadesDeConteo`. De 2,087 productos ubicados en la siguiente sucursal, 230 salen con «No se pudo leer la unidad» y 1,536 con una sola | Las unidades del buscador son las mismas que las de Contar |
| `8E.40` 🟡 | **Cuatro textos que dicen otra cosa** | A quien ayuda con el nivel 3: «El anaquel está vacío» y «escanea la etiqueta de su nivel 1» (el servidor sólo cierra su nivel). «Se sube cuando vuelva la señal» en una captura que ya subió. Un folio sin supervisor no lo avisa en el panel, y nadie puede pasar ni soltar un anaquel desde ahí | Cada texto contra lo que hace el servidor |
| `8E.41` 🔴 | **La API no se queda sin memoria** | Cada copia tiene un tope de 2 GB. El sistema la mató 30 veces entre el 21 y el 28 de diciembre, siempre en día hábil de 9 a 14 h; el 27 fue domingo y no pasó. Dos fueron durante el ensayo: no se perdió ninguna captura. No se midió qué la llena | Una semana hábil sin muertes por memoria |

**Orden recomendado:** 1) `8E.1` a `8E.4`, para no perder capturas. 2) `8E.7`, `8E.13`, `8E.14`, `8E.15`, `8E.23` y `8E.27`, que
evitan números falsos. 3) `8E.19` y `8E.20`. 4) Lo demás. Antes de otro inventario conviene tener al menos los pasos 1 y 2.

## El orden del cierre, corregido por Edgar (2026-12-27)

*«El ajuste se cierra hasta que Prevención pasa su reporte, y se hace el verdadero ajuste. Prevención sólo va por ese tercio
de dinero que más cuesta; a lo demás se le hace el ajuste.»*

| | Como lo pide Edgar | Como lo hace hoy el sistema |
|---|---|---|
| Orden | Firma del acta → Prevención revisa → reporte → ajuste | Firma del acta → «Cerrar con ajuste» → Prevención. Antes de cerrar, Prevención no ve el folio |
| Qué revisa Prevención | Los productos que más dinero mueven | Todo lo que no cuadró, sin mínimo (1,829 en este folio; regla del 2026-12-14) |
| Lo demás | Se ajusta a lo contado | Se queda como Kepler («Sólo lo confirmado») |
| Veces que se ajusta | Una, con el resultado de Prevención | Dos: lo confirmado al cerrar, y después producto por producto |

**`8E.27` 🔴 · Prevención antes del ajuste.** El folio firmado pasa a Prevención sin cerrarse; su lista sale por dinero, con
el corte como regla de Dirección (no un número en el código); y «Cerrar con ajuste» se habilita con su reporte. Sustituye la
regla del 2026-12-14. *Se comprueba:* un folio firmado aparece en Prevención, no se puede ajustar sin el reporte, y hay un solo ajuste.

**Falta decidir el corte.** Con el primer conteo, de 2,133 productos con diferencia y costo conocido: 41 juntan un tercio del
dinero, 105 la mitad, 234 dos tercios y 338 tres cuartas partes. Otros 154 no tienen costo y no se pueden ordenar por dinero.

**El camino corto (lo encontró la sesión de seguimiento, comprobado en el código).** Cerrar no escribe en Kepler: los lotes se
generan aparte. Y el complemento posterior al cierre (`complemento.ts`, `[ICR.13+13.O15.4]`) ya manda a Kepler, en bloque, lo que el
cierre dejó sin ajustar, menos lo que pasó a Prevención (clase `P`). No hace falta partir el cierre en dos; hacen falta tres cambios chicos:

1. La lista de Prevención nace con el corte por dinero. Se siembra **una sola vez** por folio y vence a los 7 días: por eso no
   conviene cerrar antes de tener el corte y los lugares (`8E.28`).
2. Lo que Prevención no revisó entra al complemento. No en bloque: lo no encontrado, lo no recontado, lo que no se confirmó, lo
   sobrante y lo que no tiene equivalencia son casos distintos, y Edgar decide cada uno.
3. El complemento excluye lo que Prevención ya rectificó y sólo se genera con la lista terminada, para no ajustar dos veces.

**Lo que cuesta esperar.** Con el folio sin cerrar, la suite no deja mover ni ajustar existencias de 8 Esquinas. Medido el
2026-12-27: la sucursal no registró movimientos de existencia en la suite en los últimos 30 días y tuvo 4 pedidos. La venta de
mostrador va por Kepler y no se detiene.

## Lo decidido: ajuste inicial, cierre parcial y cierre final (Edgar, 2026-12-27)

*«Dos tercios, y lo demás se hace el ajuste. Justo así debe decir el ajuste inicial: “ajuste inicial, y lo demás pasa a Prevención”.
Se cierra parcial, y una vez que Prevención termine se finaliza el inventario.»* Sustituye la tabla y el camino corto de arriba.

**`8E.33` 🔨 · Un solo cierre: «Ajuste inicial, y lo demás pasa a Prevención».** Construido y probado; sin empujar.

| Qué pasa con cada producto | Cuándo |
|---|---|
| Pasa a Prevención y se queda como Kepler | Los de más dinero, hasta juntar dos tercios de la diferencia; y los que no se pueden medir (sin equivalencia de unidad, o con la unidad en duda y sin costo) |
| Se ajusta a lo contado | Lo confirmado y lo demás que se contó. Si dos conteos no coincidieron, vale el **primero** |
| Se ajusta a cero | Lo que nadie encontró, si no se vendió después del corte |
| Se queda como Kepler | Lo que está en negativo en Kepler, y lo no encontrado que sí se vendió después del corte |

- **Cierre parcial:** así queda el folio mientras Prevención tenga productos por contar. **Finalizado:** cuando su lista termina contada.
  Si la lista vence sin terminarse, dice «Prevención atrasada» y no se da por finalizado.
- **La parte del dinero es una regla de Dirección** (`inventario.prevencion.parte_del_dinero`), que se cambia sin tocar el código.
  Mientras nadie la responda, vale dos tercios.
- **No deja cerrar si no hay ventas posteriores al corte.** Sin ellas no se sabe si lo no encontrado se vendió.

**Probado con una copia del folio, con la corrección de los 24 productos ya aplicada:** 241 productos pasan a Prevención (81 por buscar y
160 por recontar), 2,007 se ajustan, 577 en negativo se quedan como Kepler. De los ajustados, 993 van a cero porque nadie los encontró
y 60 usan el primero de dos conteos que no coincidieron. La copia no tenía ventas después del corte: se agregó una para poder
probar, y al cerrar de verdad cambiará cuántos van a cero.

*Se comprueba:* la lista de Prevención trae exactamente los productos que el cierre le mandó, simular no escribe nada, y el folio pasa de
«Cierre parcial» a «Finalizado» sólo cuando su lista termina.

**Mientras tanto,** el folio se queda firmado y sin cerrar.

**`8E.34` 🔨 · El ajuste sale todo y entra lo confirmado** (Edgar, 2026-12-28: *«se hace un ajuste de salida de todo el
inventario, luego lo parcial se agrega como entrada y lo de prevención de igual forma […] y con eso se cierra el inventario»*).
Tres documentos, en este orden:

1. **Salida de todo:** cada producto sale por lo que decía el corte.
2. **Entrada de lo contado:** entra lo que el conteo y el recuento confirmaron.
3. **Entrada de lo que revisó Prevención:** entra cuando su lista termina. Con ese documento el inventario se cierra.

- Mientras Prevención trabaja, sus productos quedan sin existencia en Kepler. La pantalla dice cuántos son y cuánto valen.
- La entrada de Prevención es lo que contó menos lo que se movió desde el corte. El movimiento sale del kárdex, sin contar
  nuestros propios documentos de inventario físico. Medido en el folio de La Piedad: foto más movimientos da la existencia
  de Kepler en 3,287 de 3,287 productos.
- ⚠️ La hora de un documento de inventario físico en Kepler es la del corte, no la de su captura: no sirve para saber si la
  salida ya se capturó.
- Producto por producto, entrada menos salida es la diferencia del cierre; si no cuadra, el documento no se genera.
- La Suite no escribe en Kepler: una persona captura los tres documentos y anota sus folios. Los folios cerrados antes
  conservan su forma anterior.

**`8E.44` 🔨 · Entra todo lo contado y Prevención sólo corrige** (Edgar, 2026-12-29: *«se hace un ajuste de salida de todo el
inventario, se cuenta, se hace una entrada por lo contado; en rectificación se le hace una salida por lo viejo y una entrada por lo
rectificado»*). Reemplaza el punto 3 de `8E.34`. Son cuatro documentos, en este orden:

1. **Salida de todo:** cada producto sale por lo que decía el corte.
2. **Entrada de todo lo contado,** también lo que revisa Prevención, con lo contado al cierre. Nada se queda sin existencia por esperar.
3. **Salida de lo viejo** y 4. **entrada de lo rectificado,** cuando su lista termina y sólo de lo que cambió.

- «Lo viejo» es lo contado al cierre más lo que se movió en Kepler hasta que lo recontaron. Si el cierre ya había fijado su cantidad y
  aun así está en la lista de Prevención, «lo viejo» parte de esa cantidad. Lo que se vende después se conserva.
- No entra con lo contado al cierre lo que no tiene ficha en Kepler de la sucursal ni lo que se contó en una unidad que no se convierte.
  La pantalla dice cuáles son.
- Ensayado con los datos reales de 8 Esquinas en una copia local de su Kepler: los cuatro documentos dejan cada producto en lo
  que se contó, sin un solo descuadre, y repetir la escritura se rechaza.
- **Falta:** que la salida de todo se genere al iniciar el inventario y no al cerrarlo.

**`8E.45` 🧪 · Lo que el recuento no visitó se queda con su primer conteo** (Edgar, 2026-12-29: *«apliquemos lo de bodega + lo
recontado en tienda»*, y después *«autorizo sumar»*, también en la tienda). El recorrido de Prevención sólo manda a los lugares del
mapa de productos. En Padre Hidalgo, 131 recuentos cerraron sin pasar por la bodega donde el inventario había contado el producto, y
43 sin pasar por un anaquel de la tienda. Rectificar sólo con lo visitado borraba esa mercancía de Kepler.

- **La cantidad rectificada** es lo recontado más lo que el primer conteo dejó en cada lugar que faltó. Cada lugar vale su último
  conteo: el de la lista de diferencias o, si no hubo, lo capturado.
- **No se suma** cuando lo recontado ya alcanza todo lo del primer conteo más lo que se movió (la mercancía cambió de lugar), ni cuando
  el recuento no dice por qué lugares pasó: ése es de todo el producto.
- **Se detiene** si lo contado por lugar no suma lo del cierre. Medido en Padre Hidalgo: suma en todos los productos.
- **Límite que queda:** si una parte se movió de un lugar no visitado a uno visitado, esa parte se suma dos veces. Los casos dudosos se
  vuelven a contar en piso antes de rectificar.
- La causa de fondo, que el recorrido no pase por donde se contó, la corrige `ICR.SEG.28`.

## El recuento de sucursal (seguimiento) ante estas lecciones

Revisado el 2026-12-27 con la sesión del módulo de seguimiento (`ICR.SEG`). Está completo en producción y nunca se ha usado: su
única lista, la de La Piedad, terminó con 135 productos y ningún conteo. **No se sabe por qué nadie contó.**

| Lección | En el recuento de sucursal |
|---|---|
| Capturas que se quedan en el teléfono | No se repite: guarda en línea y lo escrito sigue en el campo. El riesgo es otro: sin señal no se puede contar |
| Quitar a alguien a medias | Ya resuelto: sólo se mueven los pendientes, con nota |
| Unidades | Ya resuelto: varias unidades en una captura, con el factor de Kepler |
| Primero lo de más dinero | Ordena por dinero, pero a lo de Prevención no le aplica ningún corte |
| Producto equivocado | **Se repite:** no se puede decir «es otro producto» |
| Misma mercancía contada varias veces | **Se repite:** manda a los lugares del mapa, y 8 Esquinas no tiene mapa de productos (0 lugares; La Piedad, 2,847) |
| Mercancía en un lugar que nadie contó | En parte: se puede anotar «lo vi en otro lugar», pero no lleva a nadie ahí |

| # | Mejora | Cómo se sabe que quedó |
|---|---|---|
| `8E.28` 🔴 | **Usar los lugares donde se contó** cuando la sucursal no tiene mapa. El inventario ya los guardó | En 8 Esquinas, cada producto contado sale con su anaquel y nivel, no con «búscalo en tienda y bodega» |
| `8E.29` 🔴 | **«Es otro producto» es una sola pieza** para Recontar y para la sucursal (con `8E.19`) | Los pares parecidos se corrigen igual en las dos pantallas |
| `8E.30` 🟠 | **Averiguar por qué nadie contó en La Piedad** antes de mandar otra lista | Se habló con las personas designadas y la causa quedó escrita |
| `8E.31` 🟡 | **Contar sin señal** en la sucursal, subiendo solo al volver (con `8E.1`) | En bodega sin señal nadie se detiene |

Para 8 Esquinas hacen falta `8E.27` y `8E.28` antes de usar el módulo.

**Tres cuidados (con la sesión de seguimiento, 2026-12-27):**

- El corte por dinero y el ajuste de lo que queda fuera entran **juntos**. Sólo con el corte, lo que no se revisa se queda como Kepler
  y ninguna pantalla lo muestra.
- `8E.28` sirve para lo que sí se contó. Lo que nadie encontró no tiene lugar guardado, y no hay otro inventario de la sucursal de
  dónde tomarlo: es una búsqueda.
- En La Piedad la lista tuvo dueño y nadie contó. Sin `8E.30` y sin día y personas fijas, puede pasar lo mismo.

**Cuánto tarda (estimado con tiempos reales).** Hoy un recuento tomó en promedio 88 s por lugar, sin contar pausas; un recuento
dirigido en La Piedad, 194 s, que se usa aquí para cada búsqueda.

| Corte | Productos | Lugares por contar | Por buscar | Horas de una persona |
|---|---|---|---|---|
| Un tercio del dinero | 41 | 76 | 9 | unas 2.5 |
| La mitad | 105 | 164 | 31 | unas 6 |
| Dos tercios | 234 | 313 | 78 | unas 12; hasta 18 si caminan más |

No se midió cuánto tarda una búsqueda en la que nadie encuentra el producto. Los 154 sin costo no están en la cuenta.

## Diseño de `8E.1` · Nada se queda en el teléfono

Edgar, 2026-12-27: *«siempre mandar los datos al servidor y que nada se quede en el teléfono, eso nos da dinamismo para no
perder la información»*.

**Hoy.** Si el servidor rechaza una captura, guarda el motivo pero no el producto, la cantidad ni el nivel
(`inventory_capture_rejections`). Sólo los códigos desconocidos se guardan completos (`inventory_count_unidentified_scans`).
Los códigos que son de varios productos esperan en el teléfono a que la persona elija; si cierra la app o la quitan del
folio, nadie más los ve.

**Propuesta.**
1. **Toda captura rechazada con un motivo se guarda completa como «pendiente»:** código, producto si se eligió, cantidad,
   unidad, nivel, quién, cuándo y por qué no entró. Se extiende la tabla de los códigos sin nombre; no se crea otra.
2. **La persona sigue pudiendo elegir en su teléfono.** Si elige, el pendiente se cierra solo.
3. **El supervisor ve los pendientes en su panel** y los resuelve con un toque: elegir el producto, aceptar o descartar con
   motivo. Entran a nombre de quien contó.
4. **No se duplica:** la captura conserva su identificador, entre por el teléfono o por el supervisor.
5. **El acta no se firma con pendientes** sin resolver o sin pasarlos a Prevención con su lista.
6. **Sin señal** la captura espera en el teléfono, como hoy, y sube sola al volver. Es el único caso en que se queda ahí, y
   el panel dice qué teléfonos tienen algo sin subir.

**Lo delicado:** a quien ya no está en el folio el servidor lo detiene antes de leer su captura. Hay que dejarle entregar lo
que contó mientras sí estaba, como pendiente y sin darle otra vez permiso de contar.

**Tamaño:** mediano. Toca una tabla (migración), el servidor, el teléfono y el panel. **Pruebas:** cada motivo de rechazo
contra base real; elegir en el teléfono y en el panel a la vez; quitar a la persona con capturas pendientes; volver de estar
sin señal.

## Diseño de `8E.19` · «Es otro producto» al recontar

Edgar: *«en el re-conteo, en caso de que el producto se escaneó mal; por si la primera vez agregaron el producto equivocado,
se pueda corregir»*. Construido el 2026-12-28 (`otro-producto.ts`, una sola regla que también puede usar la sucursal, `8E.29`).

- Un botón en la tarea de diferencia: «Es otro producto». Se escanea o se busca el correcto y se escribe cuántos hay.
- **El equivocado** queda en cero en ese nivel. La captura original no se borra.
- **El correcto:** si nadie lo había anotado ahí, entra. Si otra persona ya lo anotó, cuenta como su recuento. Si lo anotó
  quien corrige, no se acepta: «Ya lo anotaste aquí».
- Si no estaba en el folio, se da de alta como cualquier producto encontrado. Una unidad sin equivalencia se rechaza.
- Los dos productos se vuelven a comparar con Kepler; si alguno no cuadra, lo recuenta otra persona.
- El supervisor y Prevención ven la lista de lo corregido: antes, después, quién y cuándo.

**Tamaño:** mediano, sin migración.

## Lo que recibe Prevención

- **Anaqueles BB01, BB02 y BB03:** ir a ver si es la misma mercancía. El recuento de sucursal hoy no lleva a esos lugares (`8E.28`).
- **Producto SKU 44273:** quedó confirmado, pero está en los anaqueles repetidos. No mandar su ajuste sin revisarlo.
- **Ferrero, Kinder, Nutella y Tic Tac:** buscar dónde se guardan; todos salieron faltantes.
- **Pares por separar:** 70027 y 70028 · 40095 y 40348 · 17191 y 17707 · 95467 y 95405 · 65890 y 65112 · 59412 y 65233 ·
  88031 y 88033 · 47004 y 47003 · 70117 y 70259.
- **Bolis, aguas, vitrinas, ocote, vasos y bolsas** que nadie encontró: una parte puede estar en las capturas que no entraron.
- **No borrar las listas de los teléfonos** hasta revisarlas: son la única copia de esas capturas.

## Corrección de los anaqueles repetidos y los productos cruzados

Pedido de Edgar, 2026-12-27. Con el acta firmada el sistema no deja fijar una cantidad a mano, y el cierre recalcula desde las
capturas. Edgar pidió hacerlo **con una migración**: `20261227231500_icr_8e32_correccion_autorizada_8_esquinas.js`.

- **24 productos con propuesta:** 14 de los anaqueles repetidos, contados una sola vez, y 10 de cinco pares cruzados, a lo contado.
- **14 productos por contar otra vez, en el módulo de seguimiento** (Edgar, 2026-12-27: *«no se usará Excel, se usará el módulo de
  seguimiento»*). Los 14 entran solos a la lista si el corte cubre dos tercios del dinero (234 productos); con un tercio entra uno.
  Para que la persona llegue a BB01, BB02 y BB03 hace falta `8E.28`.
- En tres de los pares propuestos uno está en negativo en Kepler: ahí el cruce está en Kepler, no en el conteo, y ajustar a lo
  contado corrige los dos.
- BB03 no es copia exacta: trae un producto que BB01 y BB02 no tienen y más cajas de otros dos. Hay que ir a verlo antes de firmar.

**Cómo funciona.** La migración deja la cantidad final, la causa del catálogo y una nota en 24 renglones; no toca capturas, recuentos,
acta ni Kepler. El cierre respeta esa cantidad en vez de mandar el producto a Prevención. Calcula las cantidades de las capturas y,
si algo no cuadra, falla sin escribir. Se puede deshacer mientras el folio no se cierre.

**Probada el 2026-12-27 con una copia del folio** en una base local: las 24 cantidades coinciden con la propuesta, repetirla no cambia
nada, deshacerla deja todo como estaba y cinco datos alterados a propósito la frenan. Al simular el cierre, Prevención baja de 1,829 a
1,808 productos y los confirmados suben de 1,085 a 1,106.

**`8E.32` 🟠 · Corregir un producto con el acta firmada, desde la pantalla,** con motivo y dos firmas. El cierre ya lo respeta; falta la
pantalla, para no depender de una migración. *Se comprueba:* la corrección se ve en el acta y el cierre la respeta.

## Lo que no se midió

- Los teléfonos y los anaqueles no se vieron: las causas se deducen de los datos.
- Cuántas de las 69 capturas se volvieron a anotar después de otra forma. El número real perdido puede ser menor.
- Si las salidas de la app bajaron sólo por mantener la pantalla encendida.
- El corte por dinero usa el primer conteo: algunos de esos productos ya los resolvió el recuento.
