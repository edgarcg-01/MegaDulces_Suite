# Fase UB — Todas las decisiones que esperan, en una sola hoja

> **Fecha:** 2026-12-17 · **Fase:** [UB — Ubicaciones](FASE_UB_UBICACIONES.md) · **Para firmar:** Edgar
>
> **Por qué existe esta hoja.** Las decisiones de esta fase estaban repartidas en **cinco anexos**, y los
> números **se repiten entre ellos**: hay cuatro «D1», cuatro «D3», tres «D7» y tres «D8», cada una
> preguntando algo distinto. Pedir «firmá la D3» no quiere decir nada. Acá cada una tiene un nombre único
> (`UB-01`, `UB-02`…), dice de qué anexo viene, y está en el bloque que corresponde a **quién puede
> contestarla**.
>
> Las de los bloques A y B **esperan a Edgar**. Las del bloque C ya tienen recomendación y **se toman así
> salvo que digas lo contrario**, cada una anunciada en su commit. Las del bloque D ya las contestó una
> medición: se cierran, no se firman.

---

## Bloque A · Sólo las puede contestar quien conoce la tienda

⛔ **Estas seis bloquean el plano, y con el plano, el recorrido en 3D.** No son de programación: ningún
dato del sistema las tiene, y no se inventan desde la oficina. Medido el 2026-12-17: de las **22 piezas**
del croquis de toda la empresa, **una** tiene lugar en el piso.

| | La pregunta | De dónde viene | Qué se destraba |
|---|---|---|---|
| **UB-01** | **¿Dónde está parada cada cabecera, y el pasillo I, en Padre Hidalgo?** Son 21 piezas sin lugar; el plano de papel las ubica, el sistema no. | modelo espacial · croquis del almacén | El croquis deja de ser una propuesta. Es lo único que separa a Padre Hidalgo de estar completo |
| **UB-02** | **¿Qué son «zona B» y «zona T» físicamente, y cómo se ubican una respecto de la otra?** Hoy se dibujan como dos bloques sueltos, por falta de dato. | modelo espacial D8 · cómo debe verse D8 | Que el croquis sea un local y no dos tableros |
| **UB-03** | **¿Dónde está la puerta de armado, o sea dónde empieza el recorrido de cada almacén?** | modelo espacial D3 · cómo debe verse D3 · croquis D3 | Sin ella no se puede decir «esto está lejos», que es la mitad del valor de ordenar el surtido |
| **UB-04** | **¿Hay sucursales con entrepiso?** | modelo espacial D9 | Decide si el modelo necesita plantas desde el día uno. Si se descubre después, se rehace |
| **UB-05** | **J y K: ¿son de verdad cabeceras de 9 racks?** Las dos declaran 9 y el máximo del tipo es 4. | planograma D7 | La recomendación escrita es **dejarlas y declarar la excepción hasta que alguien las vea en el piso**: partirlas cambia códigos ya impresos. Lo que falta es que alguien las mire |
| **UB-06** | **¿Dónde están la caja, el mostrador y las islas de Padre Hidalgo?** Esos tres tipos existen en el sistema y tienen **cero piezas** dadas de alta en toda la empresa. | recorrido 3D D5 | Mientras no existan, ninguna pantalla puede parecerse a una tienda: se ve como una bodega. Es captura de una tarde, no desarrollo |

⭐ **Las seis se pueden contestar en una sola visita**, con alguien del piso y el croquis impreso al lado.

---

## Bloque B · Son de Edgar: personas, permisos, prioridad o lo irreversible

| | La pregunta | De dónde viene | Recomendación |
|---|---|---|---|
| **UB-07** | **¿Quién acomoda el croquis de cada sucursal?** | modelo espacial D10 | **El encargado del almacén**, con el editor de mover y partir pasillos. No la oficina: quien lo acomoda tiene que poder caminarlo |
| **UB-08** | **¿Quién puede dar de baja un nivel, un rack o un pasillo entero?** Hoy el permiso de gestionar lo tienen **25 personas**, 12 de ellas surtidores. | el nivel se ve y se deshace D2 | **Partirlo**: la baja de un nivel con el permiso de hoy; la de un rack o un pasillo, sólo encargado y supervisor. Dar de baja un pasillo entero no es acomodar |
| **UB-09** | **¿Se retira la columna `commercial.stock.aisle_id`?** Medido el 2026-12-17: **0 de 59,270 filas** la tienen puesta. | el nivel se ve y se deshace D8 | **Retirarla, pero sólo con tu firma**: borrar una columna en prod no se hace sin ella. Si preferís, se deja y se documenta como muerta |
| **UB-10** | **Dueño y fecha de cierre** de los tres bloques abiertos: el croquis en volumen, el nivel que se ve y se deshace, y el recorrido 3D. | croquis D10 · nivel D5 · recorrido D6 | — No la inventa el PM. Sin dueño y fecha, cada bloque cae a pausa solo |
| **UB-11** | **¿Por dónde se empieza?** | recorrido 3D D3 · croquis D2 | **La Piedad Abastos** para lo visual (354 de sus 370 ubicaciones tienen producto: el dibujo se llena y se nota si miente) y **Padre Hidalgo** para el recorrido, que es donde está el croquis |
| **UB-12** | **¿Quién escribe cuánta mercancía hay en cada ubicación?** Hoy esa tabla tiene **una fila en toda la empresa**. | recorrido 3D D1 | **El acomodo con escáner, en celular, parado frente al hueco.** Es el único momento en que alguien ve el producto y el lugar a la vez. ⛔ Ni importer ni tarea nocturna: las dos están prohibidas, y las dos inventarían el número |

---

## Bloque C · Ya tienen recomendación: se toman así salvo que digas lo contrario

Cada una se anuncia en el commit que la aplica. Si alguna te parece mal, decilo y se revierte antes de
construir sobre ella.

| | Qué se va a hacer | De dónde viene | Por qué |
|---|---|---|---|
| **UB-13** | **Mover un mueble no cambia ningún código ni reimprime etiquetas.** El código del rack vive al lado del lugar, no dentro de él | planograma D8 | El formato del código lo exigen la base, el escáner y las etiquetas ya pegadas |
| **UB-14** | **Se borra la lista «Pasillo A…K»** que duplica el croquis | planograma D9 | 62 de 160 racks se dibujan dos veces. Dos dibujos del mismo hecho se contradicen el día que uno se actualice y el otro no |
| **UB-15** | **El recorrido en 3D sólo mira**: no asigna. El botón lleva a Asignación con el nivel ya puesto | recorrido 3D D4 | Dejarlo escribir duplica el acto que Asignación ya cierra |
| **UB-16** | **No se declara capacidad por hueco todavía** | recorrido 3D D2 | Con cero mediciones de mercancía, una capacidad es un número inventado. «¿Dónde hay lugar?» se contesta mejor con «este hueco no tiene nada asignado», que sí es dato |
| **UB-17** | **La orientación que falta se declara propuesta y se dibuja igual**, rotulada como propuesta | croquis D11 | Pedirle a tres sucursales que acomoden sus muebles antes de ver nada es como murió el croquis la primera vez |
| **UB-18** | **El volumen convive con el plano**, como dos opciones del mismo interruptor | croquis D12 | El plano es el que ya se usa y el que cumple el teclado; el volumen se gana su lugar midiéndose contra él |
| **UB-19** | **Baja suave, nunca borrado duro** | el nivel se ve y se deshace D1 | Una ubicación que tuvo mercancía es historia del inventario |
| **UB-20** | **No se da de baja algo que tiene existencia acomodada**; el error nombra los productos | el nivel se ve y se deshace D3 | Primero se mueve la mercancía |
| **UB-21** | **Se retira `DELETE /commercial/inventory/bins/:id` de este flujo** | el nivel se ve y se deshace D4 | Deja dos caminos con dos permisos para el mismo acto |
| **UB-22** | **Se retira la superficie muerta de pasillos** (ruta, componente, controlador, servicio) | el nivel se ve y se deshace D7 | Queda un borrado de pasillo que funciona y no gobierna nada: una trampa con el nombre correcto |
| **UB-23** | **El croquis diagnostica, no propone reacomodos todavía** | croquis D4 | Proponer dónde debería ir cada cosa es el frente siguiente, y necesita la capacidad que todavía no existe |

---

## Bloque D · Ya contestadas por una medición: se cierran, no se firman

| La pregunta que estaba abierta | Lo que midió la respuesta |
|---|---|
| **¿Par e impar son los dos lados del mismo pasillo?** (modelo espacial D7 · cómo debe verse D7) | **Sí.** Medido el 2026-12-17: de las 35 caras del croquis, **13 dicen «nones», 13 dicen «pares» y 9 dicen «todos»** (las cabeceras, que tienen una sola cara). Nones y pares son las dos caras del mismo rack, espalda con espalda. Ya está en el dato: no hay nada que capturar del lado de los racks |
| **¿Se abre el frente del croquis, con dueño y fecha?** (croquis D1) | **Ya está abierto.** Medido el 2026-12-16: 140 items `[UB.*]` en el tracker y 96 commits en 60 días. Lo que falta no es abrirlo: es el dueño y la fecha, que es **UB-10** |

---

## Cómo se firma

Contestá **UB-01 a UB-12** (las doce de los bloques A y B). Con eso se destraba:

- **UB-01 a UB-06** → se puede colocar el plano, y con el plano empieza el recorrido en 3D.
- **UB-07 a UB-12** → se pueden construir las tres rebanadas que no dependen del plano, y los diez items
  del planograma que están escritos desde el 2026-11-28 sin empezar.

El bloque C **no necesita respuesta**: avanza salvo que lo frenes.

---

## De dónde vino cada una

| Anexo | Decisiones que aportó |
|---|---|
| [`FASE_UB_ANEXO_MODELO_ESPACIAL_2026-12-07.md`](FASE_UB_ANEXO_MODELO_ESPACIAL_2026-12-07.md) | UB-02, UB-03, UB-04, UB-07, y la cerrada de par/impar |
| [`FASE_UB_ANEXO_CROQUIS_COMO_DEBE_VERSE_2026-12-07.md`](FASE_UB_ANEXO_CROQUIS_COMO_DEBE_VERSE_2026-12-07.md) | repite UB-02 y UB-03, y la cerrada de par/impar |
| [`FASE_UB_ANEXO_CROQUIS_DEL_ALMACEN_2026-12-07.md`](FASE_UB_ANEXO_CROQUIS_DEL_ALMACEN_2026-12-07.md) | UB-10, UB-11, UB-17, UB-18, UB-23, y la cerrada del frente abierto |
| [`FASE_UB_ANEXO_EL_NIVEL_SE_VE_Y_SE_DESHACE_2026-12-07.md`](FASE_UB_ANEXO_EL_NIVEL_SE_VE_Y_SE_DESHACE_2026-12-07.md) | UB-08, UB-09, UB-10, UB-19, UB-20, UB-21, UB-22 |
| [`FASE_UB_ANEXO_PLANOGRAMA.md`](FASE_UB_ANEXO_PLANOGRAMA.md) | UB-05, UB-13, UB-14 |
| [`FASE_UB_ANEXO_RECORRIDO_3D_2026-12-16.md`](FASE_UB_ANEXO_RECORRIDO_3D_2026-12-16.md) | UB-06, UB-10, UB-11, UB-12, UB-15, UB-16 |

⚠️ **Los anexos conservan su numeración original**: esta hoja no los reescribe, los indexa. Cuando una
decisión se firme, se anota acá y en su anexo, con la fecha y lo que se decidió.
