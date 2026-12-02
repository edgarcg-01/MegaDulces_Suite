# ICR · Anexo · Contrato de pantalla del contador, elemento por elemento (2026-12-02)

> Pedido de Edgar: *«ser muy analíticos con cada cosa que se muestra y cómo se muestra, guiando al
> usuario siempre y dándole toda la información que necesita… considerando el tamaño del teléfono y
> el teclado abierto… sé muy crítico»*. Ejemplo suyo: *«contaste este producto y agregaste tantas
> cajas, piezas o paquetes según lo agregaste»*.
>
> Base: el inventario de elementos de la pantalla actual (`comercial-inventory-count.component.ts`,
> 3,654 líneas, versión del agente H a las 07:30 del 2-dic). Este contrato lo audita el PM antes de
> soltar (criterios C1–C6 y E1–E5 del [anexo de criterios](FASE_ICR_ANEXO_REPORTE_FINAL_Y_CRITERIOS_DE_EDGAR_2026-12-02.md)).

## 1. Las medidas que mandan

- **Teléfono de referencia: 390 × 844 px.** Barra del navegador ≈ 56 px.
- **Con el teclado numérico abierto** (al teclear la cantidad) quedan **≈ 490 px visibles**. Todo lo que el contador necesita para anotar **cabe ahí**, sin desplazarse.
- **Con el lector** el campo de escaneo no abre teclado (`inputmode="none"`); el teclado sólo se abre en la cantidad.
- Tableta: el mismo orden en una columna centrada de máximo 560 px; lo secundario puede ir a un costado.

## 2. Lo que se ve, en orden, y cuánta atención pide

| # | Elemento | Atención | Siempre visible | Con teclado abierto | Contenido exacto |
|---|---|---|---|---|---|
| 1 | **Ancla** (fija arriba, `position: sticky`) | De un vistazo | Sí | **Sí** | `TC06` (30 px) · `Nivel 2 de 5` · `Primer conteo`; a la derecha un ícono de nube con el número por subir (sin texto si es 0) |
| 2 | **Qué hacer ahora** (una línea) | Principal | Sí | No (lo sustituye el producto) | «Escanea un producto del nivel 2» · «¿Cuántas hay?» · «Escanea la etiqueta del nivel 3» |
| 3 | **Tarjeta del producto** | Principal | Al reconocerlo | **Sí** | Nombre (18 px, 2 líneas máx.), **presentación** («Caja de 24 piezas»), marca. **Sin** SKU, sin «ubicación», sin códigos internos |
| 4 | **Cantidad** | Principal | Con producto | **Sí** | Rótulo «¿Cuántas hay?»; campo de 48 px de alto, número de 28 px, **sin `[max]`** |
| 5 | **Unidad** | Principal | Con producto | **Sí** | **Botones segmentados**, no menú: `Piezas` · `Cajas de 24` · `Paquetes de 6`; la última usada viene marcada |
| 6 | **La cuenta** | Principal | Si la unidad no es pieza | **Sí** | «3 cajas × 24 = **72 piezas**» |
| 7 | **Anotar** | Principal | Con producto | **Sí** | Botón a todo lo ancho, 52 px; el Enter del teclado numérico también anota |
| 8 | **Anotado** (confirmación persistente) | De un vistazo | Hasta el siguiente escaneo | — | Ver §3 |
| 9 | **Tira de niveles** | Secundaria | Sin producto en curso | No | `1 ✓` `2 •` `3` `4` `5` (✓ contado · • actual · ∅ vacío) |
| 10 | **Terminé** | Secundaria | **Sólo sin producto en curso** | **No** (evita tocarlo al teclear) | «Terminé el anaquel» |
| 11 | **«Falta que hagas algo (N)»** | Interrumpe sólo si N > 0 | Si N > 0 | No | Un solo chip que abre la lista (códigos dudosos, unidades por elegir, capturas no aceptadas) |
| 12 | **Lo anotado en este anaquel** | Periférica | Debajo del pliegue | No | Últimos 5 de **este anaquel**: producto · cantidad en su unidad · «Corregir» / «Deshacer». Sin etiquetas de color |
| 13 | **Salir del conteo** | Periférica | Al final | No | Con confirmación |

**Lo que NO va en la pantalla del contador** (decisión del PM): el avance del folio en % (es dato del
supervisor y no le dice qué hacer), cantidades de otros, lo que dice Kepler, dinero, SKU, «ubicación»
del catálogo en la tarjeta (confunde con el anaquel), la etiqueta «1er conteo» en color, más de un
aviso apilado, toasts que tapen el ancla.

## 3. La confirmación «Anotado» (el ejemplo de Edgar)

Tarjeta fija bajo el ancla, con sonido y vibración de «anotado» (distintos de «reconocido» y de error):

> ✓ **Anotado: Ferrero Rocher 24P**
> **3 cajas** (= 72 piezas) en **TC06 · nivel 2**
> Llevas aquí: **5 cajas (120 piezas)** · [Deshacer]

- Dice **qué** (nombre), **cuánto en la unidad en que se capturó** y su equivalente en piezas, **dónde** (anaquel y nivel) y **lo que lleva** de ese producto en ese anaquel.
- Si fue en piezas: «**12 piezas** en TC06 · nivel 2».
- Si la caja no tiene piezas conocidas: «**3 cajas** (falta saber cuántas piezas trae: avisa al supervisor)».
- Si fue una suma: «Sumaste **2 cajas**: llevas **5 cajas**».
- Sin señal: igual, con «se sube cuando vuelva la señal» en la misma tarjeta.
- Se queda hasta el siguiente escaneo; no es un toast que desaparece.

## 4. Los demás estados, uno por uno

| Estado | Qué ve (texto exacto) | Qué NO ve |
|---|---|---|
| Código desconocido | «No conozco el código **7501234567890**. Escribe el nombre o apártalo y avisa al supervisor.» + buscador | Un error rojo genérico |
| Varios productos con ese código | «Este código es de **3 productos**. Toca el que tienes en la mano:» con nombre + presentación | SKU como dato principal |
| Lo contaste en el primer conteo | «Este producto lo contaste en el primer conteo: **déjalo, lo cuenta otra persona**.» (neutro, sin rojo) | Un 409 |
| Escaneó una etiqueta de otro anaquel | «Esa etiqueta es de **TC07**. Tu anaquel es **TC06**.» | — |
| Escaneó un producto en la ventana de anaquel | «Eso es un producto. Escanea la etiqueta del anaquel **TC06**.» | — |
| Código tecleado en la cantidad | «Eso parece un código, no una cantidad. ¿Cuántas hay?» y la cantidad se borra | Un millón anotado |
| Doble escaneo | Ventana: «¿Otra vez **9 cajas** de Ferrero?» · «Sumar» / «Era el mismo» | La pregunta debajo del botón |
| Sin señal | Nube tachada en el ancla; la tarjeta «Anotado» dice «se sube cuando vuelva la señal» | Un banner que empuje el ancla |

## 5. Cómo se audita

El PM recorre esta tabla contra el código y, en la prueba en piso, contra el teléfono real con el
lector, **en claro y en oscuro**, con el teclado abierto: cada fila pasa o no pasa. Ningún elemento
nuevo entra a la pantalla sin una fila aquí.
