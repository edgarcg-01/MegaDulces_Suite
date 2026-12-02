# ICR · Anexo · Contrato de pantalla del supervisor, elemento por elemento (2026-12-02)

> Mismo pedido de Edgar que el [contrato del contador](FASE_ICR_ANEXO_CONTRATO_DE_PANTALLA_CONTADOR_2026-12-02.md):
> analizar cada cosa que se muestra y cómo, guiar siempre, dar toda la información necesaria, ser
> crítico. Criterios S1–S5 y E1–E5 del [anexo de criterios](FASE_ICR_ANEXO_REPORTE_FINAL_Y_CRITERIOS_DE_EDGAR_2026-12-02.md).
> Base: hallazgos de la auditoría de diseño del 2-dic.

## 1. Las medidas que mandan

- **Tableta de pie, 768 × 1024 vertical** (y 1024 × 768 horizontal). Casi no se teclea: se toca.
- El supervisor **camina** entre anaqueles: lee de un vistazo, actúa en un toque, y vuelve a caminar.
- Ve **sólo su zona**; el capitán ve todas (con un selector de zona arriba).

## 2. Lo que se ve, en orden, y cuánta atención pide

| # | Elemento | Atención | Contenido exacto |
|---|---|---|---|
| 1 | **Ancla** (fija arriba) | De un vistazo | «Yurécuaro · Total» · «Tu zona: Tienda B y C» · «Primer conteo → segundo en curso» · «Dato de hace 12 s» (en rojo y con [Actualizar] si pasa de 60 s) |
| 2 | **Qué hacer ahora** (una línea) | Principal | Generada: «**3 cosas te esperan**» · «Todo en orden: 31 de 40 anaqueles de tu zona cerrados en el primer conteo» · «Se acabaron los anaqueles del primer conteo: **reparte la hoja de recuento**» |
| 3 | **Atiende ahora** | Principal | Máximo 5 visibles, por urgencia; cada uno con **un** botón y el dato completo: «**Laura R.** · TC07 · sin capturas recibidas hace 22 min (puede estar sin señal) · [Ir con Laura]» · «**3 cajas sin piezas por caja** · Ferrero 24P y 2 más · [Fijar]» · «**Lo cuenta otra persona** · Japonés 800 g en BA01 · [Mandar recontador]» |
| 4 | **Avance de tu zona** | De un vistazo | Dos renglones de texto con número, sin barra apilada: «Primer conteo: **31 de 40** anaqueles cerrados (2 vacíos)» · «Segundo conteo: **9 de 40**» |
| 5 | **Mapa de tu zona** | Secundaria | Cuadros con el código; estado por **texto + ícono + color** (sin empezar · contando · cerrado · vacío · sin señal); toque → detalle |
| 6 | **Tu gente** | Secundaria | Nombre · anaquel y nivel · capturas por hora · «sin capturas hace N min»; toque → su recorrido |
| 7 | **Compuerta** | Se vuelve principal al acabarse los anaqueles de la vuelta | Las cinco condiciones en una lista: cada una «✓ cumplida» / «✗ falta: …» / «— no medida: …» con su botón; «Firmar acta» sólo en verde, mostrando **quién firma** |

## 3. El desglose (todo se abre)

| Se toca | Se abre (panel lateral en horizontal, hoja inferior en vertical) |
|---|---|
| Un anaquel | Quién lo tiene, desde qué hora, nivel por nivel (contado · vacío · pendiente), productos capturados (nombre y unidad), **productos del mapa sin capturar aún**; **cantidades sólo con ese conteo cerrado**; [Ir con …] [Liberar] [Capturas en vivo] |
| Una persona | Su recorrido de hoy: anaqueles, horas, ritmo, avisos |
| Un aviso | El producto o la persona, la causa en palabras, y la acción |
| Un producto de la compuerta | Dónde buscarlo (anaquel y nivel), quién **no** debe recontarlo, y [Encontrado: cantidad] / [No está] |

## 4. La confirmación de cada acción (junto al botón, 5 s)

- «**Fijaste Ferrero 24P:** 3 cajas × 24 = **72 piezas**. Queda resuelto.»
- «**Rosa P. recontó** Kinder Delice: **no está**. Pasa a cero al firmar el acta.»
- «**Liberaste TC07.** Lo toma el siguiente que pida anaquel.»
- «**Firmaste el acta del primer conteo** como Juan Pérez, 11:42.»

## 5. Lo que NO va en la pantalla del supervisor

Cantidades contadas o lo que dice Kepler **mientras ese conteo está abierto**; dinero durante el conteo;
otras zonas (salvo el capitán); coberturas por producto en %; ceros cuando una lectura falla (se dice
«No se pudo leer … [Reintentar]» y «—»); botones que manden el folio a revisión sin acta.

## 6. Cómo se audita

Igual que el contador: el PM recorre la tabla contra el código y en la prueba en piso, en claro y
oscuro, vertical y horizontal. Ningún elemento nuevo entra sin una fila aquí.
