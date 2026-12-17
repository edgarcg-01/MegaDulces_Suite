# Anexo UB — El recorrido en 3D: qué se puede construir hoy y qué no

> **Fecha:** 2026-12-16 · **Fase:** [UB — Ubicaciones](FASE_UB_UBICACIONES.md) · **Capa de entrada:** C3
> **Pedido de Edgar, textual:** *«un artefacto de un sistema 3d generado por nosotros para suite»* → *«tiene que
> verse como una tienda»* → *«uno aparte que sea 3d y puedes viajar por la tienda, y al seleccionar rack nivel
> puedas ver los productos»* → *«el diseño de cabeceras, rack necesito mejorar, tal cual se debería ver una tienda
> o bodega»* → *«y visualizar si un rack tiene producto o está vacío»* → **«genera el plan para implementarlo»**.
>
> **La maqueta que firmó el pedido** vive como tablero de diseño (dos pizarras: *Planta de la tienda* y
> *Recorrido 3D*), armada con datos reales de Padre Hidalgo. No es código de la suite: es el acuerdo visual
> contra el que se mide lo que se construya.

---

## Lo primero, porque cambia el orden del trabajo

**El recorrido no se puede construir todavía, y el motivo es de dato, no de diseño.**

Medido en producción hoy (`192.168.0.222:5434`, base `railway`, `system_identifier 7688376744939610156`, sólo
lectura): de las **22 piezas del croquis de toda la empresa, UNA tiene lugar en el piso** — el pasillo A de Padre
Hidalgo. Las otras 21, incluidas las **9 cabeceras**, no tienen fila ni columna.

Un recorrido en primera persona **no puede dibujar un almacén cuyo plano no existe**: pondría los muebles donde el
programa los invente y afirmaría, con todo el peso que tiene una imagen, algo falso sobre la tienda. Es la misma
regla que ya estaba escrita en `[UB.EN]` —*«el 3D va al final a propósito»*— y la misma que en el plano no se nota
y en volumen sí: en una lista, un orden inventado se lee como una lista; en una tienda dibujada, se lee como la
tienda.

**Por eso este plan tiene una rebanada cero que no es de código**, y tres rebanadas que sí se pueden construir ya
porque **no dependen del plano**. El recorrido es la cuarta.

---

## §0 · La ficha

| Renglón | Contenido |
|---|---|
| **Acto que cierra** | *Ver la tienda como la ve quien camina por ella*, para decidir dónde acomodar y encontrar algo sin recorrerla a pie |
| **Quién** | Quien asigna (4 personas con la llave hoy), surtido, encargado de tienda, supervisor de almacén |
| **Cuándo** | Al llegar producto nuevo (¿dónde hay lugar?) y al buscar algo que no aparece (¿dónde está?) |
| **Tamaño** | **GRANDE, con veda** — ver el conteo abajo |
| **Datos que toca** | `warehouse_fixtures` (lugar y tipo), `warehouse_fixture_faces` (orientación y modo), `warehouse_bins`, `bin_assignments`, `stock_lot_locations` |
| **Hereda** | El croquis plano (`[UB.CR.*]`), el volumen ya en pantalla (`[UB.CR.5.1-5.3]`, `[UB.CR.5.6]`), el modelo espacial de `[UB.PL.*]`, el acto declarado de `[UB.EN]` y su 🔴 vivo (la columna sale del número de rack y en los pasillos par/impar miente) |

### El tamaño, contado con las cinco preguntas (método §A.5)

| Pregunta | Respuesta | Por qué |
|---|---|---|
| ¿Lo usan dos papeles o más? | **Sí** | asigna, surte, supervisa |
| ¿Escribe algo, o maneja cantidades o dinero? | **No, por decisión** | el recorrido se construye de sólo lectura (D4). Si dejara asignar, cambia a sí |
| ¿Cambia una regla o un dato que otra pieza ya lee? | **Sí** | colocar el plano y declarar la orientación cambia lo que el Mapa y el orden de surtido ya leen |
| ¿Módulo o submódulo nuevo, tres papeles o más, o escribe en Kepler? | **Sí** | tres papeles |
| ¿Se usa en un evento con gente a la vez? | **Sí** | el mapa de ubicaciones es el universo del inventario 13+13 |

**Cuatro de cinco ⇒ GRANDE, con veda.** Eso obliga: ficha firmada antes del código, todas las decisiones firmadas
antes de la rebanada que las usa, simulación del proceso, y ensayo con gente antes de anunciarlo.

⭐ **Recorte recomendado:** R1, R2 y R3 de este plan, tomadas por separado, **son medianas** (sólo lectura, sin
dato nuevo, sin regla nueva). Sólo R4 arrastra el tamaño grande. Partirlo así permite entregar tres mejoras reales
en la pantalla viva mientras se espera lo que depende de Edgar.

---

## §1 · Lo que se midió hoy en producción

Todas en sólo lectura, con el `system_identifier` verificado antes de leer.

| Lo medido | Cifra | Qué significa para el 3D |
|---|---|---|
| Piezas del croquis con lugar en el piso | **1 de 22** (sólo el pasillo A de Padre Hidalgo) | ⛔ bloquea el recorrido |
| Piezas por tipo | **13 anaquel · 9 cabecera** | `isla`, `caja` y `mostrador` existen en el contrato y **nadie los ha usado**: por eso el croquis no se ve como una tienda, se ve como una bodega |
| Padre Hidalgo | 411 ubicaciones activas · 175 niveles con producto asignado · 1,704 asignaciones vivas · 1,516 productos | hay con qué llenar los muebles del dibujo |
| La Piedad Abastos | 370 activas · 354 con producto | la sucursal mejor capturada |
| Yurécuaro | 324 activas · 253 con producto | sin croquis todavía |
| Mercancía escaneada en **toda la empresa** | **1 fila** en `commercial.stock_lot_locations`, 1 ubicación | ⛔ «¿tiene producto o está vacío?» **no se puede contestar hoy** |
| Cabeceras de Padre Hidalgo (D a H) | declaran 2 racks y 6 niveles | las cifras declaradas y las reales no coinciden en varias piezas (`[UB.CR.5.1]` ya lo midió: 10 de 22) |

⚠️ **Las asignaciones se mueven mientras se mide**: en una hora de hoy pasaron de 1,638 a 1,704 en Padre Hidalgo.
Alguien está capturando ahora. Cualquier cifra de este anexo es de hoy, no un estado estable.

---

## §2 · Lo que YA existe y no se vuelve a construir

⭐ Buscar antes de crear (ley 9). Tres piezas del pedido ya están hechas:

| Pieza | Dónde vive | Estado |
|---|---|---|
| **La altura de cada mueble, derivada del código** | `apps/view/src/app/modules/almacen/croquis/volumen.logica.ts` (`alturaDeCara`, `techoDeVolumen`, `fraccionDeAlto`) | 🧪 `0bd838d9e`, 2026-12-14. Sale de `Celda.niveles`, **ninguna petición nueva** |
| **La opción «En volumen» del interruptor de capa** | `almacen-ubicaciones-mapa.component.ts` (`capa() === 'volumen'`, `.ub-croquis.volumen`) | 🧪 `4a965eb2a`, 2026-12-14. Es pintura sobre el mismo marcado: el alto es la **pared** del mueble, sin `transform` 3D, así que el foco, el teclado y el orden del DOM quedan intactos |
| **Los productos de un rack, desde el servidor** | `GET /warehouse/locations/products?warehouse_id=&rack=TA01` | ✅ vivo. Devuelve sólo lo que tiene lugar **vivo** en ese rack (filtra `deleted_at`), así que «al seleccionar rack-nivel ver los productos» **no necesita endpoint nuevo** |

⚠️ **Corrección de un dato que yo mismo publiqué mal durante el análisis:** conté 1,764 asignaciones en Padre
Hidalgo sin filtrar las quitadas. Con el filtro son 1,704. El defecto estaba en mi consulta, **no** en el endpoint:
`warehouse-locations-assign.service.ts` sí filtra `a.deleted_at` en los cuatro caminos que leen.

---

## §3 · Las rebanadas

Cada una recorre las capas y se puede usar y juzgar sola. La siguiente se abre cuando la anterior ya se usó.

### R0 · Colocar el plano — **no es código, es de Edgar** ⛔ bloqueante del recorrido

Sin esto, R4 no empieza. Son las cinco decisiones que esperan desde el 2026-12-07 (**D3, D7, D8, D9, D10** del
anexo «cómo debe verse») más colocar en el piso las **21 piezas sin lugar** de Padre Hidalgo. Colocar no es
teclear coordenadas: es decidir cómo está acomodada la tienda y dejarlo escrito una vez.

*Métrica de cierre:* las 22 piezas con fila y columna, y el croquis de Padre Hidalgo reconocible por alguien que
trabaja ahí, dicho por esa persona.

### R1 · El mueble se ve como un mueble — C3, sin dato nuevo

Lo que el pedido llamó *«tal cual se debería ver una tienda o bodega»*. Sobre el volumen que ya existe:

- **`[UB.RC.1]`** C3 · **Anatomía del mueble**: copete con el nombre del pasillo, un riel portaetiqueta por nivel
  con el código y la cuenta, zócalo y postes. Hoy el volumen es una pared lisa: no se distingue un anaquel de
  una cabecera, y en la tienda se distinguen a diez metros.
- **`[UB.RC.2]`** C3 · **La cabecera se dibuja distinta del anaquel**, porque lo es: una sola cara, sin corredor,
  más baja y más ancha. Enlaza con `[UB.PL.22]`, que ya tiene escrito que hoy las siete se dibujan con un
  corredor que su propio contrato dice que no existe.
- **`[UB.RC.3]`** C0+C3 · **Dar de alta los tipos que faltan** (`isla`, `caja`, `mostrador`): existen en
  `FIXTURE_KINDS` y tienen **cero piezas**. Mientras no existan, ninguna pantalla puede verse como una tienda,
  porque en la tienda hay islas, mostrador y caja.

*Métrica de cierre:* alguien que trabaja en Padre Hidalgo mira el volumen y nombra, sin ayuda, cuál es el pasillo
A y cuál es una cabecera.

### R2 · Al tocar un nivel, se ve qué tiene — C2 ya existe, C3 nuevo

- **`[UB.RC.4]`** C3 · **El nivel abre su lista de productos** con nombre (no clave), ordenada, y con el lugar de
  cada uno recorrible. Usa `GET products?rack=`: **una petición por rack al tocarlo**, no un catálogo al abrir.
- **`[UB.RC.5]`** C3 · **El panel no cae debajo del mapa en 390 px.** Es `[UB.IU.2]`, que ya está escrito y
  medido: por debajo de ~908 px el detalle envuelve y queda ~344 líneas de plantilla después del encabezado. Un
  `scrollIntoView` no es jerarquía. **El módulo es de celular**: Mapa 26 persona-días en teléfono contra 36 en
  computadora, Asignación 18 contra 10.

*Métrica de cierre:* en un teléfono de 390 px, tocar un nivel muestra sus productos **sin desplazar la pantalla**,
y `irAlDetalle()` se retira.

### R3 · ¿Tiene mercancía o está vacío? — C0 primero, y es una decisión, no un dibujo

⛔ **La pregunta de Edgar hoy no tiene respuesta, y el hueco es grande:** `commercial.stock_lot_locations` tiene
**una fila en toda la empresa**. No hay ninguna tabla que diga cuánto cabe en un hueco, y `floor_stockouts` reporta
agotados por producto, no por ubicación.

Lo que **no** se va a hacer: pintar 410 ubicaciones en verde «vacío». Vacío y sin dato son cosas distintas, y
pintarlas igual haría que el croquis afirme que la tienda está vacía, que es falso (ADR-056, ley 12).

- **`[UB.RC.6]`** C0 · **Decidir quién escribe la mercancía por ubicación** (D1 abajo). Sin esta decisión, el resto
  de la rebanada no se construye.
- **`[UB.RC.7]`** C3 · **Tres estados honestos** en la capa: *con mercancía medida* · *vacío medido* · *sin dato*,
  este último en trama rayada, con su leyenda y su conteo. La maqueta ya la trae construida así.
- **`[UB.RC.8]`** C4 · **Prueba negativa**: una sucursal sin una sola medición **no dibuja una tienda vacía**; se
  rompe a propósito una vez y se verifica el rojo.

*Métrica de cierre:* la capa dice en palabras cuántas ubicaciones están sin dato, y ese número baja cuando alguien
escanea.

### R4 · El recorrido — **sólo después de R0**

- **`[UB.RC.9]`** C3 · **Caminar la tienda** con cámara en primera persona, en CSS puro. ⛔ **Sin librería de 3D**:
  medido, el repo no tiene ninguna, y `[UB.CR.5.5]` ya fija el presupuesto — el croquis plano hoy tarda 553 y 573
  ms por petición en Abastos y 1,660 ms de primer pintado. Si el recorrido cuesta más que el plano, **no entra**.
- **`[UB.RC.10]`** C3 · **El recorrido no es el único camino** (es `[UB.CR.5.4]`, ya escrito): todo lo que se
  alcanza caminando se alcanza en el plano, con teclado y con lector de pantalla.
- **`[UB.RC.11]`** C4 · **Medición antes/después** contra el plano, con el número de los dos lados en el commit.

*Métrica de cierre:* el recorrido abre en **≤ 500 ms** sobre los datos que la pantalla ya trajo, o se declara por
escrito por qué no se puede y decide Edgar.

---

## §4 · Las decisiones — esperan firma, con recomendación

| | Decisión | Recomendación | Por qué |
|---|---|---|---|
| **D1** | **¿Quién escribe la mercancía por ubicación?** Hoy una fila en toda la empresa | **El acomodo con escáner**, en celular, al dejar producto en el hueco. No un importer, no un cron (regla dura) | Es el único momento en que alguien está parado frente al hueco con el producto en la mano. Cualquier otra fuente es una estimación disfrazada |
| **D2** | **¿Se declara capacidad por hueco?** Hoy no existe | **No todavía.** Primero que haya mercancía medida; con cero mediciones, una capacidad es un número inventado | «¿Dónde hay lugar?» se contesta mejor con «este hueco no tiene nada asignado» (que sí es dato) que con una capacidad que nadie midió |
| **D3** | **¿Por dónde se empieza: Padre Hidalgo o La Piedad Abastos?** | **Abastos para R1–R3, Padre Hidalgo para R4** | Abastos tiene 354 de 370 ubicaciones con producto: el dibujo se llena y se nota si miente. Padre Hidalgo es donde está el croquis y donde Edgar ya pidió empezar (D13 de `[UB.EN]`) |
| **D4** | **¿El recorrido deja asignar, o sólo mirar?** | **Sólo mirar**, y el botón lleva a Asignación con el nivel ya puesto | Dejarlo escribir lo vuelve grande por sí solo y duplica el acto que Asignación ya cierra (ley 10: cada acto en un solo lugar) |
| **D5** | **¿Qué pasa con los tipos `isla`, `caja` y `mostrador`?** | **Darlos de alta en Padre Hidalgo**, con quien trabaja ahí señalando dónde están | Sin ellos el croquis no puede parecerse a una tienda, y ya están en el contrato: es captura, no desarrollo |
| **D6** | **Dueño y fecha de cierre de este anexo** | — | ⛔ No la invento. El método pide dueño y cierre comprometido por fase |

⛔ **D3, D7, D8, D9 y D10 del anexo «cómo debe verse» (2026-12-07) siguen esperando** y son las que bloquean R0.
Van juntas con éstas, en una sola pasada, para no pedir firma a goteo.

---

## §5 · Lo que la interfaz NO puede resolver

Se dice primero porque decide el orden del trabajo:

1. **El plano no colocado** (21 de 22 piezas). Es captura y decisión, no código.
2. **La mercancía por ubicación no existe** (1 fila en toda la empresa). Ninguna pantalla puede mostrar lo que
   nadie escribió.
3. **La capacidad por hueco no existe** en ninguna tabla. «¿Dónde hay lugar?» hoy sólo se puede contestar como
   «dónde no hay nada asignado».
4. **El 🔴 vivo del croquis**: la columna sale del número de rack, y en los pasillos par/impar eso miente. En el
   plano no se nota; en el recorrido, sí.
5. **Padre Hidalgo tiene ubicaciones sin tipo** (eran 151 de 407 el 12-dic): sin tipo no aparecen en Asignación,
   así que es captura que después no sirve.

---

## §6 · La ficha de pantalla (las cinco preguntas de diseño)

1. **Ve, en orden:** la parte del almacén donde le toca actuar hoy; dentro de ella, el mueble; dentro del mueble,
   el nivel y lo que tiene.
2. **No ve:** el editor del croquis (configurar se hace una vez, consultar todos los días — es `[UB.IU.1]`), ni
   las ubicaciones dadas de baja.
3. **Alcance:** los productos de un nivel a **un toque**, por nombre, con su lugar recorrible; todo alcanzable
   también desde el plano, con teclado y con lector de pantalla.
4. **Ligas:** desde el nivel se va a Asignación con ese nivel ya puesto; desde el producto, a su ficha.
5. **Le toca:** sí a Contenido, que es la pestaña que declara *qué hay dentro de un rack*. Asignar vive en
   Asignación y no se duplica acá.

**Tipo de pantalla:** `piso`. **Superficie:** Operations.

---

## §7 · Lo que hay que mirar antes de dar nada por hecho

- La pantalla viva en **390 px**, con los datos de La Piedad Abastos, en claro, oscuro y Alto Contraste.
- `npm run check:pantalla -- almacen` sin fallas nuevas, y `check:cifra` sin fallas nuevas.
- La medición de tiempo **antes y después**, en el commit, los dos números.
- Una persona que trabaja en el piso mirando el dibujo y diciendo si es su tienda.
