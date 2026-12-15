# Auditoría de diseño — «Cobrar en Kepler» en Revisión de pedidos (MCP.40)

> **Qué es:** la lista de lo que se evalúa en el panel «Cobrar en Kepler» (`/almacen/pedidos/revision`, anexo
> [TK](FASE_MCP_ANEXO_TK_TICKET_EN_KEPLER_2026-12-05.md), ADR-132) y el resultado de revisarla el **2026-12-07**, antes
> del canario. Pedida por Edgar. Método: skill `auditoria-diseno` (cinco capas del
> [estándar de interfaces](../../ESTANDAR_DE_INTERFACES.md) y su tabla de valores) más las guías de `modern-web-guidance`
> para diálogo, foco, regiones vivas y captura.
>
> **Veredicto: 🔴 no pasa.** Una falla de veracidad bloquea el canario: el panel ofrece «Listo para cobrar» en pedidos
> que la cajera ya cobró a mano en Kepler. Lo demás es deuda que se arregla dentro de la fase.

---

## 1. Con qué se midió

| Nivel | Qué se usó | Qué permite afirmar |
|---|---|---|
| **A — pantalla viva** | La pantalla de producción con un pedido real de Padre Hidalgo (sólo lectura: no se tocó «Cobrar») | Lo que el panel dice hoy con datos reales, y su latencia |
| **A — componente real, API simulada** | El bundle de producción en Chromium con `/api` contestada en el navegador (`e2e/cobrar-kepler/`) | Foco, teclado, contraste de lo pintado, tamaños, reflujo, oscuro, Alto Contraste, estados que hoy no existen en la base |
| **B — base de datos** | Consultas de sólo lectura a producción | Volúmenes: renglones por pedido, cuántos pedidos tienen su ticket ligado |
| **C — fuente** | El componente y el servicio | Qué condiciones existen y qué no se pregunta |

Lo que se evalúa es **el panel que está en producción**. El peso del granel (MCP.40.3.1b) todavía no está desplegado y
no entra en esta revisión: queda en NO MEDIDO.

Los instrumentos llevan su control (regla de la skill): el de contraste da 21.00 y 4.48 en los dos colores de
referencia y encuentra un texto gris sembrado a propósito; el contador de anuncios ve el anuncio del cobro.

## 2. Para qué existe la pantalla

**La frase:** *¿Este pedido revisado ya se puede cobrar en Kepler, y por cuánto?* Una pregunta, sin «y» de más: la
segunda mitad es el dato que la cajera necesita para decidir la primera.

| Pregunta | Respuesta |
|---|---|
| ¿Qué debe ver, y en qué orden? | El veredicto (se puede / no se puede / ya está cobrado), el total con impuestos, dónde cae (sucursal, caja, apertura), los renglones y un solo botón |
| ¿Qué no debe ver? | Nada de la mecánica: póliza, contadores, cuenta de ventas |
| ¿Qué accesibilidad necesita? | Quien revisa trabaja en computadora (111 persona-días contra 32 en celular, medido el 2026-12-06) y sin capacitación: se termina con teclado o con un toque, y se lee de un vistazo |
| ¿Está ligada a otro proceso? | Sí: viene de la revisión del pedido y termina en el corte de la caja 4 de Kepler. **El ticket que la cajera teclea a mano es el mismo hecho**, y hoy la pantalla no lo ve (TK.UI.1) |
| ¿Le toca a esta pantalla? | Sí: es donde la cajera acaba de revisar. La factura fiscal se queda en Kepler (D4) y la pantalla lo dice |

**Jerarquía declarada:** primario, el veredicto con el total · secundario, los renglones · terciario, caja, apertura y
la nota fiscal.

**Estado real medido (2026-12-07):** en Padre Hidalgo se revisan de 89 a 136 pedidos por día. De los 265 revisados en
los últimos 14 días, **sólo 10 tienen su ticket de Kepler ligado, y los 10 los ligó una persona a mano**; los otros 255
no tienen liga. El pedido típico trae 2 renglones (el 90 % trae 7 o menos; el máximo, 26).

---

## 3. Lo que se evalúa, y el resultado

✓ pasa · ✗ no pasa · **NO MEDIDO** con lo que faltó. La columna «Medición» dice el número, no la impresión.

### 3.1 Veracidad — binarios, sin tolerancia

| # | Qué se evalúa | Resultado | Medición |
|---|---|---|---|
| V1 | «Listo para cobrar» significa que el pedido **no está cobrado** | ✗ 🔴 | En la pantalla viva, un pedido de $82.66 con impuestos salió «Listo para cobrar» cuando Kepler ya tenía su ticket de hoy en la caja 4, por el mismo importe y producto, tecleado a mano. La compuerta sólo conoce la liga, y 255 de 265 pedidos no la tienen |
| V2 | «Ya está cobrado» manda sobre los motivos | ✓ | Con liga, el panel dice «Este pedido ya está cobrado en Kepler» y muestra el ticket; no lo presenta como «falta algo» |
| V3 | Todo monto dice si lleva impuestos | ✓ | El total, cada renglón y la confirmación dicen «con impuestos» |
| V4 | Toda cantidad dice su unidad | ✓ con una salvedad | «2 CJA», «1 PAQ». Sin presentación dice «3 en unidad base», que es jerga (8 de 1,584 renglones en 30 días: 0.5 %) |
| V5 | La sucursal va por nombre | ✗ 🟠 | El panel dice «Padre Hidalgo», pero los motivos del servidor dicen «el pedido es de la 05» y «apagada en la 05» |
| V6 | Un motivo no afirma algo falso | ✗ 🟠 | Para un pedido de otra sucursal aparece «La caja 0 no está abierta en Kepler: ábrela y vuelve a intentar». La caja 0 no existe y esa cajera no tiene nada que abrir |
| V7 | La edad del dato se ve | ✓ | Píldora «cargado ahora», que mide la consulta y no la hora del navegador |
| V8 | Un error no se dibuja como «no pasó nada» | ✓ | Si se pierde la respuesta: «Puede que el ticket sí se haya escrito». Nunca afirma que no se cobró |
| V9 | La vista previa y lo escrito son el mismo universo | NO MEDIDO | Lo compara el ensayo con `ROLLBACK` del servidor; con un ticket real, hasta el canario |

### 3.2 Alcance — todo lo que importa se puede alcanzar

| # | Qué se evalúa | Resultado | Medición |
|---|---|---|---|
| A1 | La tarea se termina sin mouse | ✓ con deuda | Enter abre la confirmación y la contesta. Llegar al botón desde el inicio de la página son **14 tabulaciones**; no hay atajo |
| A2 | El foco de la confirmación nace en la opción segura | ✗ 🟠 | Nace en **«Sí, cobrar»**: Enter dos veces seguidas escribe en Kepler sin leer. Corregido en el árbol (nace en «Cancelar»); en producción sigue igual |
| A3 | La confirmación atrapa el foco, tiene nombre y cierra con Esc | ✓ | `alertdialog`, modal, nombre «Cobrar en Kepler»; seis tabulaciones no salen del diálogo; Esc cierra y no escribe |
| A4 | Al cerrar, el foco vuelve a donde estaba | ✗ 🟠 | Tras Esc el foco cae en el cuerpo de la página, no en el botón. Tras cobrar, igual: quien usa teclado vuelve a empezar desde arriba |
| A5 | Anillo de foco visible | ✓ | 3 px sólidos con separación de 2 px, en el token de foco |
| A6 | Contraste de todo texto pintado | ✓ | 0 textos por debajo del piso, en claro y en oscuro, en «listo», «no se puede» y «ya cobrado» (17 textos medidos en «listo») |
| A7 | Objetivos táctiles de 44 px | ✗ 🟠 | El botón de cobrar mide 56 px. Los de la confirmación miden **35 px** de alto con puntero táctil («Cancelar» y «Sí, cobrar») y la equis 36 px |
| A8 | Objetivos de 24 px con mouse | ✗ 🟡 | La flecha de volver de la página mide 16 × 29 px. Es de la página, no del panel |
| A9 | Reflujo sin scroll horizontal | ✓ | A 390 px y a 320 px (zoom 400 %) no desborda; la confirmación cabe |
| A10 | Alto Contraste de Windows | ✓ | El botón conserva borde de 2 px, el veredicto su borde y el anillo de foco se ve |
| A11 | El color nunca va solo | ✓ | Cada veredicto lleva frase e icono |
| A12 | Regiones vivas sin ruido | ✓ | Nada se anuncia al cargar; **un** anuncio al cobrar, con ticket, factura y total |
| A13 | Nada cortado con «…» | ✓ | 0 elementos con puntos suspensivos, aun con un nombre de 80 caracteres y un monto de 8 dígitos |
| A14 | Lector de pantalla | NO MEDIDO | No se recorrió con uno |

### 3.3 Comprensión

| # | Qué se evalúa | Resultado | Medición |
|---|---|---|---|
| C1 | El veredicto es lo más grande | ✓ | Total a 40 px; el resto entre 13 y 20 px |
| C2 | Tres niveles de jerarquía, por tamaño y peso | ✗ 🟠 | En la pantalla hay **34 textos en negritas contra 8 normales**: producto, SKU, cantidad, importe, caja y apertura pesan lo mismo. El peso 800 se usa en el título del panel, el veredicto y el botón, y la tabla de valores lo reserva para la cifra titular |
| C3 | La confirmación dice lo que la cajera reconoce | ✗ 🟠 | Dice el folio del pedido y el importe, pero **no el nombre del cliente**, que es por lo que ella identifica el pedido |
| C4 | Términos del oficio definidos en pantalla | ✗ 🟡 | «apertura 144», «factura no fiscal» y «unidad base» no se explican |
| C5 | Los motivos dicen qué hacer | ✓ con la salvedad de V6 | «La caja 4 no está abierta en Kepler» se entiende; con 12 motivos caben todos y el botón de volver a preguntar queda a 1.1 pantallas |

### 3.4 Sencillez

| # | Qué se evalúa | Resultado | Medición |
|---|---|---|---|
| S1 | Una acción primaria por vista | ✓ | Un botón en el panel |
| S2 | El color de acción cumple un solo papel | ✗ 🟡 | El botón de cobrar es **verde** (el tono de «bien»), y los de la confirmación van en el naranja de acción: dos colores para el mismo acto. En producción, además, «Cancelar» y «Sí, cobrar» son idénticos (corregido en el árbol) |
| S3 | El mismo dato no se repite | ✓ | El total aparece dos veces (veredicto y botón); con un solo renglón, tres |
| S4 | Clics que deciden contra clics que confirman | ✓ | Dos: cobrar y confirmar. La confirmación se justifica porque no se deshace |
| S5 | El botón queda cerca de lo que lo justifica | ✓ en lo normal, ✗ 🟡 en lo largo | Con 2 renglones el botón entra en la primera pantalla. Con 40, queda a **3.9 pantallas** del total. Pasa en 24 de 503 pedidos con más de 8 renglones (5 %) |
| S6 | Todo lo que el servidor ofrece tiene botón | ✓ | Vista previa y cobrar; no hay más |

### 3.5 Respeto

| # | Qué se evalúa | Resultado | Medición |
|---|---|---|---|
| R1 | Doble clic no escribe dos veces | ✓ | Con el servidor en 1.5 s y un segundo toque forzado: una sola escritura |
| R2 | Tras un error dudoso no se puede reintentar a ciegas | ✓ | El botón de cobrar desaparece; el único camino es «Volver a preguntar» |
| R3 | La consulta de carga tarda menos de 500 ms | ✗ 🟠 | Cinco lecturas de la vista previa desde la oficina: 331, 529, 588, 620 y 847 ms. Incluye la red; el tiempo de la consulta sola no se midió |
| R4 | Un dato viejo no se cobra como fresco | NO MEDIDO | La píldora envejece a los 120 s, pero no se probó si el botón sigue vivo con una vista previa de hace una hora. El servidor vuelve a revisar todo al escribir |
| R5 | Lo que se abre no empuja lo que se usa | ✓ | La confirmación es modal; el resultado reemplaza al veredicto en su lugar |

### 3.6 El proceso entero (lo que la vista sola no enseña)

| # | Qué se evalúa | Resultado | Medición |
|---|---|---|---|
| P1 | El ticket impreso | NO MEDIDO 🔴 probable | Hoy Kepler imprime el ticket cuando la cajera lo teclea. Si lo escribe la Suite, **no se sabe cómo se imprime ni quién lo entrega al repartidor**. La pantalla no ofrece verlo ni imprimirlo |
| P2 | Después de cobrar, el siguiente pedido | ✗ 🟡 | La pantalla se queda en el pedido cobrado; hay que volver a la lista |
| P3 | El tope del día | ✓ | El motivo lo dice: «es el tope del día (1)» |
| P4 | Quién ve el panel | ✓ | Sólo quien tiene la clave, y sólo en pedidos ya revisados; sin la clave no se pregunta al servidor |

---

## 4. Hallazgos, del más caro al más barato

| # | Sev | Qué está mal y cuánto cuesta | Regla | Criterio de aceptación |
|---|---|---|---|---|
| **TK.UI.1** | 🔴 | El panel dice «Listo para cobrar» en pedidos ya cobrados a mano. Mientras la cajera siga tecleando, **255 de cada 265** pedidos revisados están en ese caso: tocar el botón escribe un segundo ticket al mismo cliente | Estándar §1.1 (nada afirma lo que no es) · regla 10 | La compuerta consulta los tickets de Kepler candidatos del pedido (el mismo dato que ya usa la Mesa para ligar). Si hay uno, no ofrece cobrar: «Kepler ya tiene un ticket de hoy por $82.66 con impuestos en la caja 4. Lígalo en vez de cobrar.» Con prueba que lo ejerza. **🧪 en código el 2026-12-14** (el dev): se pregunta a Kepler EN VIVO, no al ODS (la réplica llega con retraso y el ticket recién tecleado no se vería), por los tickets vivos del cliente en la caja de la ruta desde la captura del pedido sin la marca `PD-`; los ligados a otro pedido vivo no cuentan. Se pregunta en la vista previa y otra vez dentro de la escritura, bajo el candado de la apertura. Ver la bitácora del anexo TK |
| **TK.UI.2** | 🔴 | No se sabe cómo se imprime y entrega el ticket que escribe la Suite. Sin eso, la cajera tendría que abrir Kepler de todos modos | Estándar §2.5 (documento fuente a un clic) | Decidir con Edgar y la cajera: reimpresión desde Kepler con el folio que la pantalla muestra, o impresión desde la Suite. La pantalla dice cuál |
| **TK.UI.3** | 🟠 | El foco de la confirmación nace en «Sí, cobrar»: Enter, Enter escribe en Kepler | Guía de diálogo: foco inicial en la acción segura cuando no se deshace | El foco nace en «Cancelar». **Hecho en el árbol, sin desplegar** |
| **TK.UI.4** | 🟠 | «Cancelar» y «Sí, cobrar» se ven iguales | Von Restorff: lo irreversible se distingue | «Cancelar» sin relleno. **Hecho en el árbol, sin desplegar** |
| **TK.UI.5** | 🟠 | Motivos falsos o con código para pedidos de otra sucursal («caja 0», «la 05») | Estándar §1.1 · sucursal por nombre | Si el pedido no es de una sucursal encendida, **un** motivo, por nombre: «La Suite todavía no cobra en Kepler los pedidos de [nombre de la sucursal].» Los demás no se evalúan |
| **TK.UI.6** | 🟠 | El foco se pierde al cerrar la confirmación y al terminar de cobrar | WCAG 2.4.3 | Al cancelar vuelve al botón; al cobrar pasa al resultado. **Hecho en el árbol, sin desplegar** |
| **TK.UI.7** | 🟠 | Los botones de la confirmación miden 35 px con puntero táctil | 44 px en táctil | 44 px de alto mínimo en `pointer: coarse`. **Hecho en el árbol, sin desplegar** |
| **TK.UI.8** | 🟠 | La confirmación no dice el cliente | Comprensión: se reconoce por nombre, no por folio | «…del pedido PD-… de ABARROTES CARMELITA, por $… con impuestos». **Hecho en el árbol, sin desplegar** |
| **TK.UI.9** | 🟠 | Casi todo va en negritas (34 contra 8) | Jerarquía en tres niveles | SKU, cantidad, caja y apertura en peso normal; 800 sólo en el total. **Hecho en el árbol, sin desplegar** |
| **TK.UI.10** | 🟠 | La vista previa tarda de 331 a 847 ms | Regla de los 500 ms | Medir la consulta sola en el servidor y decidir |
| **TK.UI.11** | 🟡 | Botón verde para una acción | Un papel por tono | El botón principal en el color de acción. **Hecho en el árbol, sin desplegar** |
| **TK.UI.12** | 🟡 | Con pedidos largos el botón queda a casi 4 pantallas del total (5 % de los pedidos) | Proximidad | Con más de 8 renglones, la lista se acota con su propio desplazamiento o el botón se queda a la vista |
| **TK.UI.13** | 🟡 | «unidad base», «apertura», «factura no fiscal» sin explicar | Términos definidos en pantalla | Ayuda contextual, o decir «piezas» cuando la ficha lo confirme |
| **TK.UI.14** | 🟡 | Tras cobrar no se ofrece el siguiente pedido | Mínimos clics | «Siguiente pedido» en el resultado |

## 4b. Revisión visual (2026-12-07, segunda pasada)

Mirada de diseño sobre la pantalla viva y las fotos del instrumento (claro, oscuro, 390 px, confirmación). Los tres
niveles que la pantalla declara: **primario** = el total con impuestos; **secundario** = el veredicto y el botón;
**terciario** = caja, apertura, SKU, cantidad y la nota fiscal.

| # | Lo que se vio | Por qué importa | Qué se hizo |
|---|---|---|---|
| D1 | Una tarjeta dentro de otra: «Listo para cobrar» llevaba su propio borde dentro del panel | Los bordes hacían el trabajo del espacio; dos marcos para un solo hecho | «Listo» ya no lleva marco ni relleno propios |
| D2 | El total iba en tipografía monoespaciada a 40 px: «$82 . 66», con el punto flotando | El número más importante era el peor dibujado | Va en la tipografía del sistema, con cifras tabulares |
| D3 | A 390 px «con impuestos» se partía en dos renglones («con» arriba, «impuestos» abajo) y también iba en monoespaciada | La base del monto se leía como un texto suelto | No se parte, y baja completo al siguiente renglón si no cabe |
| D4 | El botón que escribe era verde, pegado al aviso verde «Este pedido ya se revisó», y la confirmación lo pintaba naranja | Un tono con dos papeles (estado y acción), y la misma acción en dos colores | El botón va en el color de acción, igual que «Sí, cobrar» (TK.UI.11) |
| D5 | Todo en negritas: título, veredicto, caja, SKU, cantidad, motivos | Cuando todo pesa, nada pesa (TK.UI.9) | 800 sólo en el total; 700 en veredicto y botón; 600 en producto e importe; lo demás normal |
| D6 | El título del panel y el veredicto medían y pesaban lo mismo | Dos encabezados compitiendo antes del total | El título del panel baja a tamaño de cuerpo |
| D7 | «apertura 144 del 2026-12-07» | Una fecha de máquina en una pantalla de piso | «apertura 144 del 7 dic» |
| D8 | La confirmación no decía el cliente, sus botones medían 35 px en táctil y el foco se perdía al cerrarla o al cobrar | TK.UI.6, TK.UI.7 y TK.UI.8 | Dice «…del pedido PD-… de [cliente]…», 44 px en táctil, y el foco vuelve al botón o pasa al resultado |

**Lo que se vio y NO se cambió:**

- **La vista previa envejece con el botón vivo.** En la ventana de prueba el panel decía «cargado hace 19 min» y
  seguía ofreciendo cobrar. El servidor vuelve a pasar la compuerta al cobrar, así que no escribe de más; pero el total
  y la caja que la persona confirma pueden ya no ser los de ese momento. Queda como **TK.UI.15** (🟠): al tocar el
  botón con la vista previa vencida, volver a preguntar antes de confirmar.
- **En pantallas anchas el panel ocupa un tercio** y el resto queda vacío. Es de la página que lo aloja, no del panel.
- **Pedidos largos (TK.UI.12)** siguen con el botón lejos del total.

✅ **Vistos en producción (2026-12-07, commit `314da7029`).** Con el cambio desplegado se corrió la suite completa contra
el bundle de prod: **21 de 21**, y se miraron las fotos en claro, oscuro y 390 px. Medido: el foco de la confirmación
nace en «Cancelar» y al cerrarla vuelve al botón de cobrar; sus dos botones miden 44 px en táctil (35 con mouse);
contraste sin textos bajos en claro ni oscuro; «con impuestos» ya no se parte a 390 px. **NO MEDIDO:** que el foco
pase al resultado al terminar de cobrar (el instrumento no lo pregunta todavía).

## 5. Veredicto por capa

| Capa | Veredicto | Por qué |
|---|---|---|
| Veracidad | 🔴 **no pasa** | TK.UI.1; además V5 y V6 |
| Alcance | 🟠 pasa con deuda | Foco inicial, regreso del foco, 35 px en táctil |
| Comprensión | 🟠 pasa con deuda | Todo en negritas; la confirmación sin cliente |
| Sencillez | 🟡 deuda menor | Color del botón; pedidos largos |
| Respeto | 🟠 pasa con deuda | Latencia sobre el umbral; lo demás, bien |
| Proceso | 🔴 hasta resolver TK.UI.2 | El ticket impreso no está decidido |

No se promedia: una pantalla que acierta en contraste, reflujo y doble clic y ofrece cobrar lo ya cobrado no está lista.
**El canario espera a TK.UI.1**, y conviene que TK.UI.3 y TK.UI.4 lleguen a producción con él.

## 6. Lo que no se midió

- El peso del granel: no está desplegado.
- Lector de pantalla, espaciado de texto forzado e impresión.
- El tiempo de la consulta en el servidor, sin la red.
- Qué pasa con una vista previa vieja (R4).
- La huella del ticket real y su entrada al corte: es el objeto del canario.
- Tiempo de tarea con una cajera real.

## 7. Cómo repetirlo

```bash
# Las 13 pruebas del panel (componente real, API simulada; nada llega al servidor ni a Kepler)
npx playwright test -c e2e/cobrar-kepler/playwright.config.ts cobrar-kepler

# El instrumento de esta auditoría: escribe e2e/cobrar-kepler/.resultados/medicion.json y las capturas
npx playwright test -c e2e/cobrar-kepler/playwright.config.ts medicion-auditoria
```

Las dos corren contra lo que está desplegado: después de cada entrega dicen si un hallazgo se cerró en producción, no
sólo en el código.
