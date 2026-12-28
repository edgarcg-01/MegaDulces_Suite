# ICR · Anexo · Auditoría visual del PM con Playwright (2026-12-02, ronda 1)

> Pedido de Edgar: *«tú eres el que tiene que revisar con Playwright»*. El PM manejó Playwright en
> persona contra el frontend `view` en local (sólo el frontend; **sin backend**; toda la API respondida
> con datos simulados y ninguna petición fuera de la máquina) y revisó cada captura contra los
> contratos de pantalla ([contador](FASE_ICR_ANEXO_CONTRATO_DE_PANTALLA_CONTADOR_2026-12-02.md),
> [supervisor](FASE_ICR_ANEXO_CONTRATO_DE_PANTALLA_SUPERVISOR_2026-12-02.md)). Capturas `pm-01`…`pm-25`
> en `.playwright-mcp/` (carpeta ignorada por git). Tipografía de respaldo: Google Fonts bloqueado a propósito.

## Contador (teléfono 390 × 844 y 390 × 490 con teclado; claro y oscuro)

| Sev | Hallazgo | Captura |
|---|---|---|
| 🔴 | Con el teclado abierto no se ven «Anotar» ni la unidad: el campo de escaneo y la cantidad en columna ocupan el alto | pm-05 |
| 🔴 | «Lo cuenta otro» muestra **«✓ Anotado»** aunque no se anotó (veracidad), más un aviso efímero | pm-11 |
| 🔴 | «Código desconocido» partido en tres columnas ilegibles | pm-10 |
| 🟠 | «Terminé el anaquel» es lo más llamativo de la pantalla desde que se llega | pm-03, pm-07 |
| 🟠 | Cantidad «0» y «Anotar» visibles antes de escanear un producto | pm-03 |
| 🟠 | Fila duplicada «Llevas 9 PZA…» con siglas bajo «Anotar» | pm-07, pm-09 |
| 🟠 | Doble escaneo: «Sumar» como principal cuando lo más probable es doble toque | pm-09 |
| 🟠 | «Está vacío» ambiguo (¿nivel o anaquel?); textos de inicio con «Terminar» y «teórico» | pm-01, pm-03 |
| 🟡 | Rótulos en mayúsculas chicas; «elige el nivel (5)»; cámara en color de acción; plural «1 productos»; «y Enter» | varias |
| ✅ | Ventana de cambio de anaquel; presentación «Caja de 24 piezas»; «3 cajas × 24 = 72 piezas»; «Anotar 3 cajas = 72 piezas»; tarjeta «Anotado» con nivel; ventana de doble escaneo; ventana de niveles con «Todos están vacíos»; modo oscuro legible | pm-02, 06, 07, 08, 09, 12 |

## Supervisor (tableta 768 × 1024; claro y oscuro)

| Sev | Hallazgo | Captura |
|---|---|---|
| 🔴 | Encima del panel sigue el encabezado viejo: «En vivo», «Contados 815/4286», «Sin contar (vuelta 1 de 2) 1,328» en rojo y «Completa el 100 % de la pasada»: otra cobertura y 550 px antes del panel | pm-20 |
| 🟠 | Desglose: «puede estar sin señal» con última captura hace 4 min; «sin fila en la cola»; «en CJA, PZA»; «Pasaron» | pm-23 |
| 🟠 | «Ir con Martín Ochoa» parece texto, no botón; pestañas «Exactitud (IRA)» y «Pasillos» (catálogo muerto) | pm-20 |
| 🟠 | El aviso «Instalar Mega Dulces» tapa ambas pantallas durante el conteo | pm-01, pm-20 |
| ✅ | «1 cosa te espera», «Atiende ahora» con dato completo, avance en texto, mapa con texto + ícono + color, desglose ciego, «1 de 5 revisiones cumplidas», modo oscuro | pm-20, 22, 23, 24, 25 |

**Dueños:** contador → agente L (dueño de la pantalla desde que H entregó); panel → agente R; detalle del
folio y aviso de instalación → integración. **Ronda 2:** el PM vuelve a capturar cuando entreguen.

## Rondas 2 a 4

| Pantalla | Ronda | Resultado | Capturas |
|---|---|---|---|
| Supervisor | 2 | ✅ Pasan las 7 del desglose (unidades en palabras, «Quién estuvo», «todavía no empieza», «Ir con …» botón, aire) | pm-30…32 |
| Supervisor | 3 | 🔴 → ✅ El panel tronaba («Algo falló») con lecturas vacías; R agregó un normalizador; ya no truena | pm-34, pm-50 |
| Detalle del folio | 2 | ✅ Sin encabezado viejo, sin aviso de instalar, pestañas «Exactitud» sin «Pasillos» | pm-33/34 |
| Detalle del folio | 3→4 | 🔴 → ✅ El texto «lo no contado no se toma como cero» (falso con cuadre a cero) se cambió por «Para cerrar: firma el acta de cada conteo; lo que nadie encontró pasa a cero después del recuento» | pm-50, pm-52 |
| Contador | 2 | ✅ «No se anotó…» azul; código desconocido corrido; sin cantidad antes del producto · 🔴 «Anotar» seguía fuera con teclado | pm-40…44 |
| Contador | 3 | ✅ «Anotar» dentro de la vista a 390×490 (termina en 487 px); todos los 🟠 y 🟡 resueltos · 🟠 pendientes: la presentación se corta en la línea del producto y el margen es de 3 px (con 4 unidades se parte en dos renglones) | pm-60…64 |
| Contador | 4 | 🔴 → ✅ Con la captura mixta, «Agregar otra unidad» empujaba «Anotar» a 493.6 px (fuera de 490). L lo bajó debajo de «Anotar», la línea del producto sustituye a la instrucción y el aire bajó a 4 px. Medido con Kinder en cajas, cantidad 3 tecleada: «Anotar 3 cajas = 72 piezas» termina en 423 px, 66 px dentro; presentación «Caja de 24 piezas» completa en su renglón; cuatro unidades en un renglón; claro y oscuro | pm-72 (rojo), pm-73…75 |

**Lección de instrumento (ronda 4):** `locator.fill()` de Playwright pone el valor sin las teclas, y la
cantidad no se registra: la cuenta desaparece y «Anotar» se deshabilita. Parece una regresión y no lo
es. El lector y el teclado escriben con teclas, así que la medida válida es con `keyboard.type`.

## Pendiente: ICR.Z1.17 · código desconocido o equivocado

Hueco encontrado el 2-dic por la pregunta de Edgar («¿y si no sé el SKU y el código de barras está mal?»):
(a) con señal, un código desconocido no se podía anotar y el supervisor no se enteraba, así que el
producto pasaba a cero; (b) un código dado de alta en otro producto en Kepler se anotaba como ese otro
producto, sin forma de decir «no es este». Las dos vueltas repiten el error, así que nadie lo veía.
Contador → L («¿No es este producto?», «anótalo sin nombre»); supervisor, bloqueo del acta y lectura de
códigos cruzados → S; lista «corregir en Kepler» en el informe final → K.

## Hoja «Buscar producto» (ICR.Z1.18), ronda 1

Arnés: `.playwright-mcp/arranque-buscador.js`, 14 productos simulados del folio, 4 en TC06.

| Resultado | Qué | Capturas |
|---|---|---|
| ✅ | Abre con el foco en el campo (`inputmode=search`). Sin texto, hojea «Productos de TC06 según el mapa» | pm-80 |
| ✅ | «kinder»: «En este anaquel (TC06)» y luego «En otros lugares»; la coincidencia va en negrita subrayada, no sólo en color | pm-81 |
| ✅ | «kindr»: «No encontré…», «¿Quisiste decir kinder?» (44 px) y «No lo encuentro: anótalo sin nombre» (48 px). Código exacto y nombre largo completos | pm-82…84 |
| ✅ | 390×490 con el teclado abierto: la lista se desplaza y el primer resultado queda activo, así que el Enter del lector lo elige | pm-85 |
| ✅ | Elegir: la hoja se cierra, el producto pasa a la captura y el foco va a «¿Cuántas hay?» | pm-86 |
| ✅ | Oscuro, «¿Qué producto es?» con «El código … marcó …»; tableta 560 px centrada; sin señal busca en lo guardado | pm-87, 88, 90 |
| 🟠 | Servidor caído: «No pude buscar» sin [Reintentar] ni salida | pm-89 |
| 🟠 | «Anótalo sin nombre» sólo con cero resultados; en el código equivocado casi siempre hay resultados | pm-81 |
| 🟡 | El producto que el código marcó mal no se distingue; «↑↓ … Enter» en táctil; espacio antes de «?» | pm-87 |

**Lección de instrumento:** la ventana abierta bajo el puntero dejó «activo» el renglón que quedó debajo
(Ferrero, el producto equivocado). Repetido sólo con teclado no queda nada activo. En un teléfono no hay
puntero, pero la prueba debe abrir la hoja sin ratón. Dueño de los 🟠 y 🟡: T.

## Mejoras propuestas, para el artefacto (abierto el 2026-12-19)

> **Construido el 2026-12-20, en `main` hasta el 2026-12-24** (Edgar: *«las mejoras se hacen hoy»*), código `[ICR.FL]`. Hecho: F1, F2, F6 (fluidez:
> el teclado de letras se apaga al anotar, la cámara se reabre si el producto se leyó con ella, la pantalla no se
> apaga y al volver el cursor regresa a su paso); C1, C2, C4, C6, C7, C10 y D9 (la tarjeta verde con el nombre
> completo, el SKU, la marca y «¿La caja trae 24 piezas? · No»; la cuenta ya no se repite; «¿No es este?» en la
> tarjeta); D3, D4, D6, D10 (el siguiente paso más grande, «Terminé» dice cuántos niveles faltan, el campo sin texto
> cortado, la barra en neutro); S1, S2, S3, S4 (los sellos primero, «Nada atorado», el avance sin rojo, cada sello con
> sus productos y su hora) y M1 (la prueba del reparto por pasillo, 3 de 3, con su negativa). **No hecho:** C5, C9 y D8
> (las siglas «pza, cja» son decisión de Edgar del 2-dic: no se cambian sin su firma), y RD1 (confirmar «No hay» en Recontar: cambia una prueba que ya existe). Medido en el navegador contra el
> bundle de `main` y con los cambios: ningún rojo nuevo y 7 menos (el nombre recortado). La lista de sellos no se
> miró en el navegador (ninguna e2e la arma): sólo sus pruebas de componente.
>
> **Segunda tanda, 2026-12-24** (Edgar: *«necesito que todas estén listas hoy en prod»*): D1, D2, D5 (un solo «Deshacer»
> por captura, un solo conteo, el nivel actual sin palomita); S6 (lo que dijo el corte sigue a la vista); S10; R6a (cada
> captura rechazada guarda su código y su motivo en `commercial.inventory_capture_rejections`; no ve lo que rechaza un
> permiso o una sesión vencida); R7 (los códigos sin nombre salen en el panel durante el conteo); M4 del anexo de
> pre-captura (cuánta gente hay en cada pasillo) y el panel del recuento de diferencias rehecho: «Atiende ahora» junta lo
> detenido con su botón, y el acta, las personas y los anaqueles quedan plegados con su resumen. El 13+13 anterior
> conserva su panel. Diez controles negativos en rojo.
>
> **Tercera tanda, 2026-12-24:** D7 (el anaquel y su nivel, del mismo tamaño al escanear y al anotar); S7 (un aviso a la
> vez, y el del nivel se quita solo al leer el producto: tapaba «Anotar» con el teclado abierto); S5 (al tocar «Roto», su
> confirmación se trae al centro); S8 (dentro de un folio, en el teléfono, sólo la barra de abajo y «Folios»). **C8 se
> cierra como está:** «Agregar otra unidad» y el teclado de la app van debajo de «Anotar» porque arriba lo empujaban bajo
> el teclado (ronda 4). **S9 se cierra:** la diferencia salió de datos simulados; en prod, en el folio de práctica
> INV-2026-00030, los abiertos (2) y los cerrados (0) suman sus 2 anaqueles. No se midió en uno grande a medio contar.
>
> **Cuarta tanda, 2026-12-24** (lo que se vio al mirar en prod la tercera): C10 (al volver al campo de escaneo ya no se
> selecciona lo que está entrando: con lecturas seguidas sin pausa, 6 de 16 códigos llegaban sin sus primeros dígitos);
> C11 («Recién anotado» se salía del renglón); S10 (mientras se recuenta, el veredicto dice «Recontando: 41 de 55
> ubicaciones» en vez de una falla en rojo); S11 («Recuento de diferencia» en palabras, y los productos de Prevención
> alineados a la izquierda).
> ⛔ **C10 traía un defecto y C12 lo corrige el mismo día.** El lector manda las teclas y el Enter antes de que la pantalla
> se repinte: el dato quedaba vacío y el campo no, y el siguiente código se le pegaba («TC063TC064»). Lo tapaba la
> selección tardía que C10 acotó. Con C10 en prod, el recorrido de un anaquel completo pasó 2 de 6 veces; con el campo
> vaciado en el mismo instante que el dato, 6 de 6, y 720 de 720 lecturas seguidas.
>
> **Quinta tanda, 2026-12-24** (lo que se vio en las capturas de prod de la cuarta): S12 (los productos de Prevención
> seguían centrados: otra regla de la lista, escrita después, le ganaba a la de la cuarta tanda); C13 («No» queda junto a
> su pregunta también con «El paquete trae…»); C14 (al terminar en un 13+13 ya no se promete un «siguiente conteo»: lo que
> sigue es Recontar); C15 («Buscar producto» ya no dice «No encontré» debajo de lo que sí encontró).
>
> **Sexta tanda, 2026-12-24** (Edgar: *«sí, hazlo hoy y súbelo a prod»*): C5, C9 y D8 (palabras completas, «caja» y
> «pieza», en los botones, la tarjeta y la lista; levanta su decisión del 2-dic); RD1 («No hay» en Recontar se confirma y se
> puede deshacer antes de mandarlo); y al abrir un 13+13 el «Recuento de diferencias» viene encendido, y el capitán ya no
> «reparte las zonas»: firma el acta.
>
> **La entrada del inventario, 2026-12-24** (Edgar, después de la práctica de Padre Hidalgo: *«en la interfaz principal
> donde nos manda a conteo o reconteo hay muchos bugs»*). Reproducido en prod con respuestas simuladas: a quien ya terminó
> le salían «Contar» y «Recontar» a la vez, y el teléfono la metía sola a «Contar»; en computadora la tarjeta se estiraba
> media pantalla; el folio se partía; no decía la sucursal, si era práctica ni cuántos recuentos había; y si la consulta
> fallaba, no decía nada. **E1:** una sola tarjeta con lo que sigue (contar, recontar, esperar o el panel), que se actualiza
> sola. **RD2:** en Recontar, «No es repetido» cuando mandan a un anaquel donde la persona ya estuvo pero ese producto lo
> contó otra (lo confirma el servidor), y «Todavía hay anaqueles por cerrar» en vez de «avisa que terminaste».
> **No cambia la regla:** la exclusión sigue siendo por producto y nivel, no por anaquel; ese cambio espera su decisión.

> Pedido de Edgar, 2026-12-19, sobre una captura de «¿Cuántas hay?» (BO033, nivel 1 de 5, 6 cajas de 24):
> *«especificamos dos veces que son 144 pz, cuando podemos optimizar ese espacio y darle más al producto en verde,
> mejorando su descripción y agregando su SKU. En general siento que la interfaz puede mejorar bastante. Agreguemos un
> apartado para generar un artefacto en un futuro de mejoras propuestas.»*
>
> **Cómo se usa este apartado:** cada propuesta se anota aquí con su pantalla, lo que se ve hoy y lo que se propone.
> Cuando Edgar lo pida, se arma con esto un artefacto con capturas del antes y la maqueta del después. Nada de esto
> entra a prod del 20 al 29 de diciembre (veda de los inventarios del 26 al 29).
> Otras listas que se suman al artefacto: el plan de la bodega a la par y los equipos por pasillo
> ([anexo de preconteo §11](FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md)) y los defectos de la página
> «Pre-captura de bodega, captura por captura» (2026-12-18).

### Contador · «¿Cuántas hay?» (captura de la cantidad)

Leído en la captura de Edgar y en `comercial-inventory-count.component.ts`. Sin medir en un teléfono.

| # | Hoy | Propuesta | Por qué |
|---|---|---|---|
| C1 | **El total sale dos veces:** la caja gris «6 cja × 24 = **144 pza**» y el botón «Anotar 6 cja = 144 pza» | Una sola vez, en el botón: «Anotar 6 cajas × 24 = 144 piezas». La caja gris sale | Repetir no informa nada; libera ~60 px |
| C2 | **El producto en verde es una línea:** nombre recortado («Chocolate relleno 24P») y «Cja de 24 pza» | Con el espacio de C1, la tarjeta dice el **nombre completo**, la **marca**, el **SKU** y la presentación en palabras («Caja de 24 piezas») | Lo que confirma que es el producto correcto es el nombre completo y el SKU, no el abreviado |
| C3 | ⚠️ La tarjeta se hizo de una línea **a propósito** (ronda 2, pm-41/42): con el teclado abierto (390 × 490) no cabían la tarjeta grande, la cantidad, la unidad, la cuenta y «Anotar» | C2 sólo entra si cabe con el teclado abierto: se mide a 390 × 490 **antes** de decidirlo. Si no cabe, la tarjeta crece sin teclado y se encoge con él | Evitar repetir el defecto que la ronda 2 ya corrigió |
| C4 | **La presentación sale dos veces:** «Cja de 24 pza» en la tarjeta verde y en el botón de unidad | En la tarjeta, la presentación en palabras; en el botón, sólo «Caja» | Lo mismo dicho dos veces compite por la vista |
| C5 | **Siglas:** «cja», «pza» | «caja», «pieza», en todas partes | El vocabulario de pantalla pide palabras completas |
| C6 | **La pregunta de verificación sale cortada:** «¿La caja trae 24? Si no, toca otra unida…» | Junto a la presentación, en la tarjeta: «¿La caja trae 24 piezas?» con «No» que abre «Otra» | Hoy se lee a medias, y es la pregunta que evita multiplicar mal |
| C7 | **Dos salidas parecidas:** «Cambiar» (en la tarjeta) borra y vuelve a escanear; «¿No es este producto?» (abajo) busca y marca el código como equivocado | Una sola, en la tarjeta: «¿No es este producto?». Escanear otro código ya cambia de producto | Dos botones que suenan igual y hacen cosas distintas confunden |
| C8 | **Tres enlaces abajo** compiten: «¿No es este producto?», «¿No sale el teclado? Usa el de la app», «Agregar otra unidad» | «Agregar otra unidad» junto a la fila de unidades; el teclado de la app, como ícono del campo de cantidad | Cada acción va junto a lo que cambia |
| C9 | «Pza», «Cja de 24 pza» y «··· Otra» | «Pieza», «Caja», «Otra unidad» | Botones que se leen sin saber las siglas |
| C10 | «Llevas 0 productos anotados en este teléfono» al pie, mientras se anota | Fuera de esta pantalla: mientras se anota no decide nada | Un contador más que leer en el paso que pide atención |

### Contador · después de anotar (escanear el siguiente)

Segunda captura de Edgar, 2026-12-19: BO033, nivel 1 de 5, «Bodega · primer conteo», recién anotadas 6 cajas.

| # | Hoy | Propuesta | Por qué |
|---|---|---|---|
| D1 | **La misma captura sale dos veces, con dos «Deshacer»:** la tarjeta verde «Anotado: Chocolate relleno 24P · 6 cja (= 144 pza) … Deshacer esta captura» y, abajo, el renglón «Chocolate relleno 24P · SKU 020202 · 6 cja · Deshacer» | Una sola: el renglón de la lista, resaltado unos segundos como «recién anotado», con su «Deshacer». La tarjeta verde sale | Dos botones que deshacen lo mismo; no se sabe si son dos capturas |
| D2 | **Tres conteos del mismo «1 producto»:** «Llevas 1 producto anotado en este teléfono», «Lo anotado en BO033 · 1 producto» y «Nivel 1 · aquí estás · 1 producto» | Uno, el del nivel, en el encabezado de la lista. Lo del teléfono, sólo si hay algo por subir | Repetir no informa; empuja la lista hacia abajo |
| D3 | **El siguiente paso está escondido:** «¿Terminaste el nivel 1? Escanea la etiqueta del nivel 2» va en letra chica al fondo del encabezado | Es la instrucción principal después de anotar: junto al campo de escaneo y con más peso. «Escanea otro producto o la etiqueta del nivel 2» | Lo que la persona tiene que hacer después es lo primero que debe leer |
| D4 | **«Terminé el anaquel BO033» arriba, después de un solo producto del nivel 1 de 5** | Abajo y separado; con niveles sin contar, que diga cuántos faltan («Faltan 4 niveles») antes de confirmar | Cerrar el anaquel por error es caro, y hoy está a un toque de los niveles |
| D5 | **El ✓ del nivel 1 se lee como «terminado»** cuando sólo es el nivel donde estás | El nivel actual se marca como «aquí estás» (borde o punto), y el ✓ sólo para el nivel que se dio por contado | Hoy el ✓ y el texto «¿Terminaste el nivel 1?» se contradicen |
| D6 | **El campo de escaneo es lo más chico de su fila** («o escrib…», cortado) al lado de «# SKU», «Buscar» y la cámara | El campo a todo el ancho; «SKU», «Buscar» y la cámara debajo, o como íconos dentro del campo | Es el control que más se usa; hoy no se lee ni su texto de ayuda |
| D7 | **El encabezado cambia de tamaño entre pasos:** «BO033» enorme aquí y en una línea al anotar | Un solo encabezado, compacto, en los dos pasos | El salto de tamaño mueve todo y desorienta |
| D8 | **Unidades distintas para lo mismo:** «6 cja (= 144 pza)» en la tarjeta, «6 cja» en la lista | Las mismas palabras en todo: «6 cajas · 144 piezas» | Ver dos formas del mismo número obliga a compararlas |
| D9 | El SKU sólo sale en la lista, no al anotar | Que salga también al anotar (C2) | Es lo que confirma el producto antes de anotar, no después |
| D10 | El encabezado completo va en fondo rosa | Revisar si el rosa dice algo; si sólo decora, fondo neutro | En «Mercado» el color de acción se reserva para la acción principal |

### Contador · de un producto al siguiente, sin tocar nada (fluidez)

Edgar, 2026-12-19: *«después de terminar de contar un producto, que se mueva automáticamente a la barra de búsqueda para
el siguiente producto; necesito esa fluidez en la forma de trabajar.»*

Leído en `comercial-inventory-count.component.ts` (nivel C, sin correrlo en un teléfono). **El regreso ya existe:** al
anotar, `submit()` limpia el producto y llama a `focusCode()`, que enfoca y selecciona el campo «Escanea un producto»;
el campo tiene `inputmode="none"`, así que el lector escribe ahí sin abrir el teclado, y anotar suena y vibra. En la
captura del 18-dic el campo aparece enfocado (borde naranja) justo después de anotar. Lo que rompe la fluidez es esto:

| # | Hoy | Propuesta | Por qué |
|---|---|---|---|
| F1 | **El teclado de letras se queda pegado:** al tocar el campo una vez (`(pointerdown)` → `tecladoEnCodigo = true`), la señal no vuelve a `false`. Desde ahí, cada regreso automático al campo abre el teclado de letras, que tapa media pantalla | Después de anotar, el campo vuelve al modo lector (sin teclado). El teclado se abre sólo cuando la persona toca el campo o «Buscar» | Quien buscó un producto a mano una vez queda con el teclado encima el resto del inventario |
| F2 | **Con la cámara, cada producto empieza con un toque:** al anotar, la cámara no se vuelve a abrir | Si el producto anterior se leyó con la cámara, la cámara se abre sola para el siguiente, con «Cerrar cámara» para salir de ese modo | Quien no tiene lector paga un toque de más en cada producto |
| F3 | **El regreso no se ve:** el campo enfocado es lo más angosto de su fila y dice «o escrib…» (D6) | El campo a todo el ancho y, al volver, un estado claro: «Listo: escanea el siguiente producto» | La persona tiene que saber, sin buscarlo, que ya puede escanear |
| F4 | Tras «No hay», «anotar sin nombre», un candidato elegido o un aviso cerrado, el foco **también** debería volver al campo (hoy hay 22 llamadas a `focusCode()`) | Recorrer cada salida del paso de cantidad y comprobar que todas terminan en el campo de escaneo | Un solo camino que no regrese rompe el ritmo |
| F6 | La pantalla del conteo no pide quedarse encendida (no usa Wake Lock; el seguimiento de rutas sí) | Pantalla encendida mientras se cuenta; al volver a la app, el foco en el campo de escaneo | En La Piedad, 146 de las 310 pausas largas tienen dentro una salida de la app o pantalla apagada (R3) |
| F5 | No está medido cuántos toques cuesta un producto | La meta: **con lector, un producto = escanear, teclear la cantidad y Enter (cero toques)**; con cámara, un toque. Medirlo con Playwright y en un teléfono con lector | La fluidez se mide en toques por producto, no a ojo |

### Lo que midieron los inventarios reales (medido en prod el 2026-12-20, sólo lectura)

Edgar, 2026-12-20: *«antes de empezar, analicemos clics o errores en nuestros inventarios físicos para ver si podemos
mejorar algo».* Dos inventarios reales: **La Piedad Abastos, `INV-2026-00027`** (13+13, 8-dic, 34 personas, 3,116
capturas) y **Yurécuaro, `INV-2026-00023`** (dos vueltas, 2-dic, 28 personas). Fuente: `scan_log`, `recounts`,
`interruptions`, `unidentified_scans`, `rack_state` y `analytics.ui_usage`. Las cifras de abajo son de La Piedad salvo
que se diga otra cosa.

⛔ **Los toques en el teléfono NO están medidos:** ninguna tabla guarda clics. El ritmo se mide por el tiempo entre
capturas, que incluye contar físicamente. Los toques por producto se miden con Playwright (F5).

| # | Medido | Lectura | Propuesta |
|---|---|---|---|
| R1 | Captura de 15:25 a 19:33 (el 95 % a las 19:03); recuentos hasta las 22:00 | Unas 4 h de captura y 6.5 h en total, contra la meta de menos de 2 h | Lo que sigue ataca dónde se va el tiempo |
| R2 | Mediana **29 s** por producto en el mismo nivel; **66 s** al cambiar de nivel o anaquel; **173 s** al cambiar de pasillo. Por persona: mediana 64 productos por hora (el 10 % más lento, 36; el más rápido, 101) | Contar producto a producto es el ritmo base; cambiar de nivel cuesta el doble | F1–F5 (de un producto al siguiente) y el encabezado que no cambia (D7) |
| R3 | **310 pausas de 2 a 10 min** que suman **1,041 min**, casi tanto como contar producto a producto (1,438 min). **146 de las 310** (47 %) tienen dentro una salida de la app o pantalla apagada; sólo 5 son cantidades de 100 o más | La mitad del tiempo muerto coincide con que el teléfono dejó la app | **F6 · pantalla siempre encendida mientras se cuenta** (Wake Lock; ya lo usa el seguimiento de rutas, `route-ping.service.ts`, y la pantalla del conteo no), y al volver, el foco en el campo de escaneo |
| R4 | **497 salidas de la app** (pantalla apagada o cambio de app) de 30 personas, mediana 23 s cada una, **724 min** en total | Unos 24 min por persona fuera de la app | F6, y medir de qué app vienen no se puede: sólo se sabe que salió |
| R5 | **286 capturas deshechas (9 %)**: 54 en los primeros 30 s; 152 después de 5 min. Después de deshacer: 177 veces anotó **otro** producto, 59 el mismo con otra cantidad, 17 con otra unidad, 22 lo mismo otra vez | El error más común no es la cantidad: es haber anotado el producto equivocado o donde no iba | C2 y D9 (nombre completo y SKU **antes** de anotar), C7 (una sola salida «¿No es este producto?»), D1 (un solo «Deshacer») |
| R6 | El 8-dic, **523 de 1,885 envíos de capturas (28 %) regresaron error 4xx** (2-dic: 252 de 3,843, 7 %). Incluye los folios de prueba de ese día | ⚠️ **NO MEDIDO el motivo:** el servidor no guarda por qué rechaza una captura, y `ui_usage` sólo cuenta | **R6a · guardar el código de cada rechazo** (por folio, persona y causa) antes del siguiente inventario grande; sin eso no se puede saber si fue el reinicio de la API del 8-dic, un anaquel ajeno o un folio cerrado |
| R7 | **52 códigos no reconocidos; 0 resueltos** después. La búsqueda de un código dio 4xx en el 12 % de las consultas | Lo que no se reconoce se queda sin nombre para siempre | Que el capitán vea y resuelva los no reconocidos durante el conteo, no después |
| R8 | Muestra 13+13: **181 recontadas, 146 iguales (81 %)**, 35 distintas (6 parecen error de unidad). **12 personas** pasaron a recuento completo → **735 recuentos que nadie hizo**; además 773 de búsqueda y 474 dirigidos sin hacer: **~2,280 tareas canceladas al cerrar el folio** | La verificación generó más trabajo del que el equipo pudo hacer, y el folio se cerró con él pendiente | **Decisión de Edgar:** cuándo escala una persona a recuento completo, y qué pasa con lo pendiente al cerrar (hoy se cancela en silencio) |
| R9 | 3 anaqueles soltados, 1 cerrado vacío, 0 hallazgos registrados | El reparto de anaqueles casi no se trabó | — |

### Supervisor · panel 13+13 con sellos por revisar (paso 6 de la pre-captura)

Las cuatro capturas del paso 6 de la página «Pre-captura de bodega, captura por captura» (390 × 844, **datos simulados**).
Edgar, 2026-12-19: *«estas interfaces no me dicen nada. Su pantalla principal no muestra nada y necesita mucho scroll.»*

| # | Hoy | Propuesta | Por qué |
|---|---|---|---|
| S1 | **El trabajo empieza al fondo:** antes de «Sellos por revisar» van el aviso, las pestañas, «← Folios», el título, «Leído ahora · Actualizar», la tarjeta roja del acta y 4 cifras. En el teléfono cabe **un solo** sello sin desplazar | Arriba, lo que espera una decisión: «5 sellos por revisar» con la lista. El título y el estado del folio, en una línea | La pantalla abre con lo que la persona vino a hacer |
| S2 | **Tres ceros ocupan media pantalla:** «0 tareas que esperan», «0 terceros conteos sin tomar», «0 tomadas hace más de 15 min» | Un cero no se muestra como cifra grande: «Nada atorado» en una línea, y cada cifra aparece sólo cuando no es cero | Un cero grande se lee como alarma y empuja el trabajo hacia abajo |
| S3 | **Una alarma roja para lo normal:** «Falta: Todos los anaqueles cerrados · abiertos (34): BA001, BA002…» recién empezado el inventario | El avance como barra: «5 de 44 anaqueles cerrados». Lo que falta para firmar el acta, en su lugar (el acta), no arriba en rojo | Al empezar todos están abiertos: no es un error |
| S4 | **El sello no dice nada para decidir:** sólo «BO033» con «Intacto» y «Roto», y «Revísalo en el anaquel» | Cada sello dice dónde está (pasillo), quién lo contó, cuándo y cuántos productos tiene. Ordenados por pasillo, para recorrerlos en orden | Quien revisa tiene que ir al anaquel y saber qué está confirmando |
| S5 | **«Roto» en rojo pegado a «Intacto»** | Separados; «Roto» pide confirmar (ya lo hace) y su botón de confirmar no queda bajo la barra de abajo (hoy sí) | Un toque equivocado borra lo contado de un anaquel |
| S6 | **El resumen del corte desaparece:** «3,120 productos por contar · tienda congelada · 5 sellos · 2 anaqueles a medias» sólo vive en el aviso, que se cierra | Ese resumen queda en la pantalla mientras el folio esté contando | Lo que importa del corte no puede depender de no cerrar un aviso |
| S7 | **Los avisos se apilan y tapan el encabezado** (dos avisos encimados en la 2ª y 3ª captura) | Un aviso a la vez, y el del sello, junto al sello | Se leen a medias y tapan el título |
| S8 | **Dos navegaciones:** pestañas «Programa · Folios · Diferencias» arriba y la barra «Inventario · Ubicaciones · Conteo · Más» abajo | Una sola en el teléfono | Las dos juntas se comen alto y no dicen dónde estás |
| S9 | **Las cifras no suman:** «abiertos (34)» y «5 de 44 cerrados» dan 39, no 44 | ⚠️ Puede ser de los **datos simulados**; antes de corregir, se mide en un folio real o de prueba si el panel deja anaqueles fuera de las dos cuentas | Toda cifra se tiene que poder recorrer (ley 12) |
| S10 | Las etiquetas de las cifras en mayúsculas y letra chica («TERCEROS CONTEOS SIN TOMAR») | Minúsculas y en palabras de la persona | Se leen mejor y no gritan |

**Por revisar antes de la maqueta:** la pantalla entera en cada estado (sin producto, con candidatos, sin nombre, con
otra unidad, sin señal), en claro y oscuro, a 390 × 844 y 390 × 490, con la skill `auditoria-diseno`, para que el
artefacto no proponga sólo lo que se vio en una captura.

## Paridad entre Contar y Recontar (abierto el 2026-12-27)

Edgar, 2026-12-27: *«ya van dos cosas que conteo sí lo tiene y reconteo no; evaluemos por qué tantas diferencias y
generemos una lista para solucionarlas»*. **La causa:** Recontar nació el 2026-12-06, seis meses después de Contar, como
otra pantalla y otro servicio. Desde entonces, de 36 cambios a Contar, 27 no tocaron Recontar: nada avisa que falta la mitad.

| # | Lo que Contar tiene y Recontar no | Estado |
|---|---|---|
| 1 | Una persona por nivel y dos por anaquel | 🧪 `[ICR.RP.1]` |
| 2 | Primero mi pasillo, luego el que tenga menos gente | 🧪 `[ICR.RP.1]` |
| 3 | La pantalla no se recarga sola a media captura | 🧪 `[ICR.8E.22]` |
| 4 | La pantalla no se apaga | 🧪 `[ICR.8E.22]` |
| 5 | Confirmar el producto escaneándolo | 🧪 `[ICR.8E.22]`: dice si es el producto o el lugar de la tarea; si es otro, ofrece corregirlo. Es opcional |
| 6 | Freno a un código escaneado en el campo de cantidad | 🧪 `[ICR.8E.22]`: se revisa como producto y lo que ya estaba escrito se queda |
| 7 | El cursor regresa solo a su campo | 🧪 `[ICR.8E.22]` |
| 8 | Leer con la cámara | 🧪 `[ICR.8E.22]`, con el escáner que ya usa el levantamiento |
| 9 | Sumar dos unidades en una captura (bultos y kilos) | 🧪 `[ICR.8E.22]`: sólo unidades con equivalencia; viaja el total en la unidad del producto |
| 10 | Corregir después de enviar, dejando el valor anterior | ⬜ Necesita su regla en el servidor: un recuento enviado ya decidió qué sigue |
| 11 | Ver lo que ya hice, sin decir si coincidió | 🧪 `[ICR.8E.22]`: desde que se abrió la pantalla; al salir se borra |
| 12 | Sonido y vibración al leer | 🧪 `[ICR.8E.22]` |
| 13 | Guardar los rechazos de captura | ⬜ Se dicen en pantalla y lo escrito se queda; todavía no se guardan |
| 14 | Que las dos pantallas usen las mismas piezas | 🧪 `[ICR.8E.22]` sonido y pantalla encendida (y desde antes, la cantidad). Queda la cámara: Contar tiene la suya |
| 15 | Una prueba que truene si una tiene algo y la otra no | 🧪 `paridad-contar-recontar.spec.ts` |

**Diferencias que se quedan:** en Recontar el servidor elige producto y lugar, no se te da lo que tú contaste, no se dice
el primer conteo, y sin señal se guarda una sola respuesta.
