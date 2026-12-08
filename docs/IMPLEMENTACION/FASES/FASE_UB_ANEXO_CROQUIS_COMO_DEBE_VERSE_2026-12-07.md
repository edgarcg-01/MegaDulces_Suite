# Anexo UB · CR — Cómo debe verse el croquis, antes de dibujarlo

**Fecha:** 2026-12-07 · **Pedido por:** Edgar — *«antes de generarlo debes hacer un análisis de cómo
se debería ver»*. Tiene razón y corrige un salto: la maqueta se dibujó antes que este análisis, que
es el orden inverso al que manda el método.

**Nivel de evidencia:** B — la distribución del dato está medida hoy contra producción. Lo visual
está razonado, **no medido en pantalla viva**: se declara al final qué queda sin ver.

---

## 1. Qué decide una persona mirando este croquis

Tres decisiones, y ninguna más. Lo que no sirva a una de las tres, sobra.

| | La decisión | Qué tiene que saltar a la vista |
|---|---|---|
| **1** | **¿Dónde meto la mano hoy?** | los pocos racks que concentran el movimiento |
| **2** | **¿Está mal acomodado?** | si lo que más sale está lejos de donde se arma el pedido |
| **3** | **¿Dónde hay lugar?** | los huecos, y **cuáles no sabemos** |

⛔ La decisión 3 **hoy no se puede contestar**: la ocupación de cada hueco nunca se capturó. El
croquis tiene que decirlo, no disimularlo.

---

## 2. El dato, medido hoy (y por qué cambia el dibujo)

| Variable | Rango real en Abastos |
|---|---|
| Racks | **91** agrupaciones vivas |
| Niveles | **369** |
| Niveles por rack | de **1 a 9** |
| Racks por pasillo | de **1 a 14** |
| Número de rack más alto | **22** |
| Unidades en 90 días | de **0 a 28,040**; mediana **2,302** |
| Racks sin ningún producto acomodado | **1** |

⚠️ **Discrepancia a reconciliar:** el anexo del nivel publicado hoy dice **89 racks y 367 niveles**;
esta medición da **91 y 369**. La causa probable es el filtro —aquél contó sólo `activa` y éste
cuenta todo lo que no está de baja, que incluye `bloqueada`—. **No se publica ninguna de las dos
cifras como definitiva hasta resolverlo.**

### 2a. ⛔ El hallazgo que cambia el diseño: el número de rack NO es la posición

| Pasillo | Racks | Faltan |
|---|---|---|
| BA | 1,2,3,5,7 | 4, 6 |
| BD | 1,2,4,6,8 | 3, 5, 7 |
| TD | 1…10,12,14 | 11, 13 |
| TF | 1…6,8,10,…,22 | todos los impares desde el 7 |
| los otros 9 pasillos | contiguos | — |

El patrón es inconfundible: **a partir de cierto punto, un pasillo sigue sólo con pares o sólo con
impares.** Es la convención clásica de almacén —par de un lado, impar del otro—, pero **no la
tenemos escrita en ningún lado**.

**Consecuencia directa:** dibujar la columna del croquis usando el número de rack **miente**. En el
pasillo F pondría ocho huecos vacíos que quizá no existen, o separaría dos racks que en realidad
están frente a frente. Y la maqueta publicada **hace exactamente eso**.

⭐ Esto es lo que un análisis previo sirve para encontrar. Dibujar primero lo escondió detrás de algo
que se veía bien.

### 2b. La distribución obliga a cortes, no a una rampa

El máximo es **12 veces la mediana** y el **41 % de los racks concentra el 80 % de las unidades**.
Una rampa lineal de color dejaría a casi todo el almacén en el mismo tono pálido y sólo encendería
tres racks. **El color va por cortes nombrados**, con la leyenda diciendo el rango de cada uno.

---

## 3. Cómo se codifica cada cosa, y por qué

El ojo no lee todas las variables igual de bien. El orden de precisión es: **posición → longitud →
área → color**. Entonces lo más importante va en posición, y el color queda para lo comparativo.

| Dato | Se codifica con | Por qué |
|---|---|---|
| **Dónde está el rack** | **posición** en la rejilla | es la razón de ser del croquis |
| **Cuánto se mueve** | **color por cortes** + **el número escrito** | comparar «más que» se hace bien con color; el valor exacto, no |
| **Cuántos niveles tiene** | **altura** (sólo en isométrico) | es la única variable con sentido físico vertical |
| **Si está vacío** | **borde punteado** + la palabra | no puede depender del color |
| **Si no se sabe** | **trama rayada** + «sin dato» | tiene que verse distinto de cero, no parecido |
| **El código del rack** | **texto**, siempre visible | es lo que la persona teclea y dice en voz alta |

⛔ **Nada se codifica sólo con color.** Cada celda lleva su número; cada estado, su palabra.

⛔ **El tamaño de la celda NO codifica nada** en la vista en planta. Si el ancho variara con las
ventas, el mapa dejaría de ser un mapa.

---

## 4. La jerarquía, declarada

- **Primario:** el mapa. Ocupa el espacio y es lo primero que se ve.
- **Secundario:** el diagnóstico en palabras y la leyenda.
- **Terciario:** el código de cada rack y los conteos.

Se expresa con **tamaño y peso de letra más contraste de texto**. No con colores ni con más cajas.

---

## 5. El encuadre: qué pasa cuando crece

Medido sobre el pasillo más numerado (llega al 22):

| Ancho por rack | Ancho de la fila | Contra un teléfono de 390 px |
|---|---|---|
| 58 px | 1,364 px | **3.5 ×** |
| 44 px | 1,056 px | **2.7 ×** |
| 32 px | 792 px | **2.0 ×** |
| 24 px | 616 px | **1.6 ×** |

⛔ **No cabe, ni achicando hasta lo ilegible.** Y la hoja corta prohíbe el desplazamiento horizontal
en teléfono. Entonces la decisión está forzada, y es mejor tomarla ahora que después:

- **En escritorio:** el almacén completo, que es donde esta pantalla vive.
- **En teléfono:** **un pasillo a la vez**, elegido arriba, con los racks apilados a lo alto. El
  croquis completo en un teléfono no es una meta: es un error de encuadre.

---

## 6. Los estados que el dibujo tiene que distinguir

| Estado | Cómo se ve | ⛔ Con qué NO se puede confundir |
|---|---|---|
| Se mueve mucho | color fuerte + número | — |
| Se mueve poco | color pálido + número | con «vacío» |
| **Vacío** (sin productos acomodados) | borde punteado + «0 productos» | con «sin dato» |
| **Sin dato** (ocupación) | trama rayada + «sin dato» | **con vacío, y sobre todo con cero** |
| Bloqueado | el borde fuerte que ya usa el módulo | — |
| Cargando | esqueleto **del tamaño del mapa** | con vacío |

⭐ La pareja peligrosa es **vacío contra sin dato**. Hoy el almacén tiene **un** rack sin productos y
**369** niveles sin ocupación conocida. Si los dos se pintan igual, el croquis afirma que el almacén
está vacío, que es falso.

---

## 7. Sin color, sin ratón, sin vista

1. **Sin color:** en blanco y negro el mapa tiene que seguir diciendo lo mismo, porque cada celda
   trae su número y cada estado su palabra. **Se comprueba imprimiendo en gris.**
2. **Alto Contraste:** el sistema reemplaza los fondos, así que **el color de relleno desaparece**.
   El croquis tiene que seguir siendo usable con sólo bordes y texto. ⛔ Hoy **nunca lo hemos
   medido** en esta suite.
3. **Teclado:** se recorre rack por rack en el orden del recorrido, y se abre con Enter.
4. **Lector de pantalla:** cada celda se anuncia con su código, su conteo y su estado, en una frase.
5. **Táctil:** 44 px de objetivo. En escritorio con puntero fino puede bajar; **en teléfono no**.

---

## 8. Lo que NO debe verse

- Sombras, brillos, degradados y perspectiva decorativa. Esto es una herramienta de operación.
- Un mini-mapa, una brújula, una leyenda flotante o cualquier adorno de videojuego.
- Animación al cargar. El movimiento sólo para confirmar un cambio que la persona provocó.
- Cifras que no deciden ninguna de las tres preguntas del §1.
- El código interno de la ubicación en formato de base de datos.

---

## 9. Criterios de aceptación

1. El total de racks que pinta el mapa **coincide** con el que dice el encabezado.
2. «Vacío» y «sin dato» son distinguibles **en una impresión en gris**.
3. Ningún dato depende sólo del color: se comprueba quitando todo el color.
4. En 390 px no hay desplazamiento horizontal.
5. Cada celda se alcanza y se abre con el teclado.
6. El mapa sigue siendo legible en Alto Contraste, o se declara NO MEDIDO.
7. La posición de cada rack corresponde a su lugar físico — **lo que exige resolver el §2a**.

---

## 10. Auditoría de la maqueta ya publicada

Contra todo lo anterior, la maqueta que se dibujó antes de este análisis:

| | Hallazgo | Severidad |
|---|---|---|
| 1 | **La columna sale del número de rack**, así que inventa huecos en los pasillos con numeración par/impar (§2a) | 🔴 |
| 2 | **No distingue «vacío» de «sin dato»** con suficiente fuerza: el vacío sólo cambia el borde | 🟠 |
| 3 | **A 390 px la fila se desborda**; no hay vista de un pasillo a la vez | 🟠 |
| 4 | **Alto Contraste no se consideró**: al quitarse los fondos, la capa de color desaparece entera | 🟠 |
| 5 | El orden de recorrido con el teclado es el del documento, que **no es el del almacén** | 🟡 |
| 6 | ✅ El color nunca va solo, la capa sin dato se declara, y la jerarquía es la correcta | CONSERVAR |

---

## 11. Lo que falta decidir

| | Pregunta | Por qué bloquea el dibujo |
|---|---|---|
| **D7** | **¿Par e impar son los dos lados de un pasillo?** | sin eso, el croquis no puede colocar un rack en su lugar |
| **D8** | ¿Qué es «zona B» y «zona T» físicamente, y cómo se ubican una respecto de la otra? | hoy se dibujan como dos bloques sueltos, por falta de dato |
| **D3** | ¿Dónde empieza el recorrido? | sin eso no se puede decir «está lejos» |

---

## 12. Lo NO MEDIDO

Todo lo visual de este anexo está **razonado, no visto**: no hay pantalla viva. Quedan sin medir el
contraste real de lo pintado, el comportamiento en Alto Contraste, el recorrido con teclado y lector,
y qué cabe de verdad en 390 px.
