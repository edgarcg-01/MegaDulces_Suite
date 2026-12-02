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
