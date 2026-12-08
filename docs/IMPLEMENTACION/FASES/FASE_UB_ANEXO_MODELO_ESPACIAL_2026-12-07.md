# Anexo UB · CR — Cómo se describe una tienda para poder dibujarla

**Fecha:** 2026-12-07 · **Pedido por:** Edgar — *«imaginemos una tienda y cómo serían las posiciones:
si la bodega está arriba, a la izquierda, a la derecha, si la otra bodega está a la derecha de la
otra… tenemos que conceptualizar cómo se genera un mapa en 3D de esto»*.

Este anexo **no dibuja nada**. Define qué hay que saber de un local para poder dibujarlo, cuánto de
eso ya tenemos, y cuánto habría que capturar.

---

## 1. El problema, en una línea

**El código de ubicación dice a qué pertenece un rack, no dónde está.**

`TF22` significa: zona T, pasillo F, rack 22. Eso es una **jerarquía**, y sirve para buscar, ordenar
y etiquetar. Pero no contesta ninguna de estas: ¿el pasillo F está al fondo o junto a la puerta? ¿va
a lo largo o a lo ancho? ¿la zona B está arriba de la T, o al lado? ¿el rack 22 está enfrente del 21
o a cincuenta metros?

Un mapa necesita **geometría**, y la geometría no se puede adivinar desde la jerarquía.

---

## 2. ⛔ «Arriba» quiere decir dos cosas, y hay que separarlas

Cuando alguien dice *«la bodega está arriba»* puede querer decir:

| | Significado | Qué es en el modelo |
|---|---|---|
| **a** | «al fondo», «al norte» — más allá en el plano | una posición en **X·Y** |
| **b** | «en el piso de arriba», un entrepiso | un cambio de **planta** |

Son cosas distintas y **se confunden en el habla todos los días**. El modelo tiene que pedirlas por
separado: primero *en qué planta*, después *dónde dentro de esa planta*. Si no, el día que una
sucursal tenga mezzanine el mapa la va a dibujar al lado en vez de encima, y nadie va a saber por qué.

---

## 3. Las cinco capas del modelo

Cada capa se apoya en la anterior. Ninguna necesita metros.

### Capa 1 · El local

El contorno del inmueble y **sus plantas**. Para empezar, un rectángulo por planta: *«la tienda mide
30 por 20 celdas y tiene una sola planta»*. Más adelante, una forma en L si hace falta.

Lo que sí es obligatorio desde el día uno: **la puerta por donde se arma y sale el pedido**. Sin ese
punto no existe «cerca» ni «lejos», y entonces no se puede decir que algo esté mal acomodado.

### Capa 2 · Las áreas

Tienda, bodega 1, bodega 2, andén, cámara fría. Cada una es un **rectángulo colocado en la rejilla**
de su planta: dónde empieza, cuánto mide, en qué planta está.

⭐ **Aquí vive la pregunta de Edgar.** «La bodega está arriba, a la izquierda» se vuelve: *bodega 1
ocupa de la celda (0,0) a la (8,6) de la planta baja*. La frase en palabras es la entrada; la
rejilla es cómo se guarda.

### Capa 3 · Los pasillos

Dentro de un área, cada pasillo necesita tres cosas:

- **Orientación:** a lo largo o a lo ancho.
- **Dónde empieza** dentro del área.
- **Hacia dónde se recorre**, que es lo que convierte una fila de racks en un camino.

### Capa 4 · Los racks

Dentro del pasillo, dos datos:

- **El lado:** un pasillo tiene dos, y los racks de un lado están **enfrente** de los del otro, no
  después.
- **El orden** en que se van pasando al caminar.

⭐ **Esto ya casi lo tenemos, y no lo sabíamos.** Medido hoy en Abastos: cuatro de los trece pasillos
tienen numeración con huecos, y el patrón es que **a partir de cierto punto siguen sólo con pares o
sólo con impares** —en el pasillo F faltan todos los impares desde el 7—. Eso es la convención de
almacén de toda la vida: **un lado los pares, el otro los impares**. Si se confirma (D7), el lado de
cada rack **se deriva del número que ya tiene** y no hay que capturar nada.

### Capa 5 · Los niveles

La altura. Ya la tenemos: cada ubicación trae su nivel, y van de 1 a 9 según el rack. **Es el único
dato vertical que existe hoy, y es justo el que un dibujo en 3D necesita para dar altura.**

---

## 4. Qué se captura y qué se deriva

El principio: **que nadie mida con cinta métrica**. Lo que se puede derivar, se deriva.

| Dato | ¿De dónde sale? |
|---|---|
| Qué áreas hay | **ya está**: la zona del código de ubicación |
| Qué pasillos tiene cada área | **ya está** |
| Qué racks tiene cada pasillo, y cuántos niveles | **ya está** |
| El lado de cada rack | **se deriva** de par/impar, si D7 lo confirma |
| El orden del recorrido | **ya está**: la secuencia de paso |
| **En qué planta está cada área** | **se captura** — un renglón por área |
| **Dónde está cada área en la rejilla** | **se captura** — arrastrando un rectángulo |
| **La orientación de cada pasillo** | **se captura** — a lo largo o a lo ancho |
| **La puerta de armado** | **se captura** — un punto |

Para Abastos eso es: **1 planta, 2 áreas, 13 pasillos y 1 puerta.** Nada más. Es trabajo de una
tarde de una persona que conozca el local, no un levantamiento topográfico.

⭐ Y se puede empezar **sin capturar nada**: con sólo la jerarquía ya se dibuja un croquis
esquemático —áreas una al lado de la otra, pasillos en filas—, que es exactamente lo que hay hoy. Lo
que se gana al capturar las cuatro cosas de arriba es que el dibujo **deje de ser un esquema y pase a
ser un plano**.

---

## 5. Cómo se vuelve 3D

No hace falta modelar nada: **el 3D sale de extruir el 2D**.

1. El **piso** de cada planta es el rectángulo del local.
2. Cada **área** es un sector de ese piso.
3. Cada **rack** es una caja: su ancho y su fondo salen de la rejilla, y **su alto es su número de
   niveles**.
4. Cada **nivel** es una rebanada de esa caja, y es lo que se pinta de color.
5. La **cámara** se pone en isométrico, que es la proyección que no deforma: un rack del fondo se
   dibuja del mismo tamaño que uno del frente.

⭐ **Entre el croquis en planta y el isométrico no hay dos modelos, hay uno.** El plano es el mismo
dato visto desde arriba sin altura; el isométrico es el mismo dato con la altura puesta. Por eso se
construye **primero el plano**: el 3D sale gratis después, y al revés no.

---

## 6. Una tienda imaginada, para que se entienda

> **Sucursal ejemplo.** Una planta. El local es un rectángulo de 30 × 20.
>
> - **Tienda** ocupa la mitad derecha, de (12,0) a (30,20). Sus pasillos van **a lo ancho**.
> - **Bodega 1** está **arriba a la izquierda**, de (0,0) a (12,12). Sus pasillos van **a lo largo**.
> - **Bodega 2** está **abajo a la izquierda**, de (0,12) a (12,20), pegada a la bodega 1.
> - El **andén** está en el borde izquierdo de la bodega 2, y ahí está la **puerta de armado**.
>
> Con eso solo, el sistema ya puede decir: el pasillo del fondo de la tienda está a 38 celdas de la
> puerta y el primero de la bodega 2 a 4. **Y entonces «está mal acomodado» deja de ser una
> impresión y pasa a ser una cuenta.**

Nótese que la descripción es **la misma frase que diría el encargado**. Esa es la prueba de que el
modelo está bien planteado: si para capturarlo hay que hablar en coordenadas, está mal.

---

## 7. Lo que falta decidir

| | Pregunta | Por qué importa |
|---|---|---|
| **D7** | ¿Par e impar son los dos lados del pasillo? | si sí, **no se captura nada** del lado de los racks |
| **D8** | ¿Qué son «zona B» y «zona T», y cómo se ubican entre sí? | hoy se dibujan como dos bloques sueltos |
| **D9** | ¿Hay sucursales con entrepiso? | decide si el modelo necesita plantas desde el día uno |
| **D10** | ¿Quién declara la rejilla de cada sucursal? | propuesto: el encargado del almacén, con un editor de arrastrar |
| **D3** | ¿Dónde está la puerta de armado? | sin ella no hay «cerca» ni «lejos» |

---

## 8. Lo NO MEDIDO

- **Ninguna sucursal tiene hoy rejilla, planta ni puerta declarada.** Lo único con coordenadas en
  todo el sistema es la **latitud y longitud de las sucursales**, que sirve para un mapa de
  carreteras y no para el interior de un local.
- No sabemos si alguna sucursal tiene entrepiso.
- No sabemos el ancho real de un pasillo ni el fondo de un rack. El modelo los trata como celdas
  iguales; si eso resulta falso en alguna sucursal, el plano se verá regular donde no lo es, y **eso
  hay que decirlo en pantalla** en lugar de disimularlo.
