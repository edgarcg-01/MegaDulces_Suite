# FASE AB · Anexo PM — El pedido a mano, dentro de Autoabasto (2026-11-26)

> **Pedido de Francisco, 2026-11-26:** «lo que me toca a mí en Autoabasto es captura pedido manual,
> en una interfaz similar a la de Cotizaciones, donde una sucursal le pide a su matriz u otra
> sucursal un pedido para traspaso; en Kepler corren en el mismo tracking de surtido, checado y
> embarques, diferenciando entre telemarketing y sucursal». Revisada la maqueta: **«eso es lo que
> ocupamos, avanza; lo único que le agregaría es la medición del alcance en días como se mide en
> pedido de compras a proveedor»**.
>
> **No es fase nueva:** es un frente de la fase AB (dueño: Edgar). Llena lo que el
> [anexo de interfaz](FASE_AB_ANEXO_INTERFAZ_2026-11-23.md) dejó en su §8 como «la captura manual
> como módulo: es otro frente», y lo construye como su §10.4 pide: **una pantalla con una decisión,
> no dos pantallas**.

---

## 1. En una frase

La sucursal **ya pide a mano todos los días, en Kepler**. Esto lo trae a la Suite, dentro de la misma
pantalla del pedido sugerido, y lo manda por **el mismo escritor** que ya existe.

---

## 2. Lo medido (`pg-prod`, sólo lectura, `system_identifier` verificado, 2026-11-26)

| Qué | Medido |
|---|---:|
| Pedidos de sucursal (`U-D-40`, `c27='SUCURSAL'`) a otra sucursal (`TI###`), 30 días | **1,506**, todos tecleados en Kepler, en el servidor del origen |
| Pedidos de telemarketing (`c27='TELEMARK'`) en el mismo periodo | 1,409 |
| Por servidor de origen | 00: 694 · 08: 304 · 01: 186 · 06: 65 · las otras cinco, menos de 30 cada una |
| A Morelia Madero (`TI009`), 30 días | **125 desde Morelia Abastos** (26 días distintos, ~5 al día, mediana 10 renglones) · 50 desde CEDIS (mediana 3) · 6 de otras |
| Pedidos de sucursal escritos por la Suite | **0** (0 de 2,604 requisiciones de traspaso con folio de Kepler) |
| Borradores de Autoabasto | 7, los 7 sin enviar |
| Interruptor `traspaso` | encendido en **07 y 08** (desde 2026-11-23); apagado en las otras siete |

**Lo que esto decide del diseño:**

- ⛔ **`enviar()` sólo acepta productos que el motor sugirió.** Uno que no está en el plan sale como
  «No le falta a esta sucursal» (`autoabasto-pedido.service.ts`). El pedido a mano necesita **su
  propio camino para guardar**; el de **escribir en Kepler se comparte**
  (`crearRequisicionesDeSucursal` + `soltarPedidoDeSucursal`, ADR-127).
- ⭐ **«Un producto no llega dos veces» ya está en la base:** `commercial.autoabasto_pedido_lineas`
  tiene `UNIQUE (tenant_id, pedido_id, product_id)`. Pedirlo a mano es **mover** el renglón, no
  duplicarlo.
- ⭐ **El alcance en días ya existe una sola vez** (ADR-056): `diasDeCobertura()` en
  [`cantidad-pedido.contract.ts`](../../../libs/contracts/src/http/cantidad-pedido.contract.ts) —
  `(existencia + lo que ya viene + lo que pides) × 30.4 ÷ venta de 30 días`, en unidad base — con el
  tope `TOPE_COBERTURA_DIAS = 45` y la cobertura de cada almacén en `coberturaAutoabasto()` (07 → 21
  días). Es la misma cuenta que Pedido de Compras. **No se escribe otra.**
- ✅ **La unidad, probada contra un hecho independiente:** en el plan de Morelia Madero, 07212 trae
  10 «en tránsito» con factor 1, y son **los 10 PAQ del pedido 0001700** de Morelia Abastos, que hoy
  está en checado. Existencia, tránsito y pedido hablan la misma unidad.

---

## 3. Las cinco preguntas (`diseno` §0b), por escrito

1. **Qué ve y en qué orden.** En la mesa: lo que impide mandar → lo que sale → **pedir algo a mano**
   → lo que te va a llegar. En la captura: a quién se lo pides → el buscador → lo que llevas, por
   destino → lo que sale. La pregunta de la pantalla: **«¿qué le pido hoy, y a quién?»**.
2. **Qué no ve.** El sugerido renglón por renglón (a un clic, como ya lo dejó Edgar); precios de
   venta (en un traspaso no deciden); el costo por renglón (no medido, no se pinta).
3. **Accesibilidad.** Se busca por código, nombre o proveedor, en cualquier orden, como en
   Cotizaciones; Enter agrega, flechas eligen; 44 px al dedo; el estatus dice su palabra y el alcance
   su número, nunca sólo un color.
4. **Ligado a.** Kepler: sale como pedido de sucursal, nace autorizado y entra a Surtido → Checado
   → Embarque, el mismo carril que telemarketing (Gestión de pedidos ya lee los dos por `c27`).
   Compras: lo que ninguna sucursal tiene va con su calendario.
5. **¿Le toca a esta pantalla?** Sí: es el mismo acto que el pedido sugerido —«necesito esto, ¿a
   quién se lo pido?»—. Por eso vive en Autoabasto y no en un módulo aparte.

---

## 4. El diseño (maqueta revisada con Francisco, 2026-11-26)

Cuatro pantallas: la mesa con «Pedir algo a mano», la captura estilo Cotizaciones, la confirmación y
el celular. Las reglas que la maqueta fija:

| # | Regla | De dónde sale |
|---|---|---|
| R1 | **Un producto vive una sola vez en el borrador.** Pedirlo a mano lo saca del sugerido; el buscador lo dice antes («ya va en tu pedido sugerido · 20 PAQ») | La `UNIQUE` que ya existe |
| R2 | **Lo que ya viene se dice en el renglón**, con folio y estatus («ya viene 10 PAQ · pedido 0001700, en checado»), y cuenta para el alcance | «Lo que te va a llegar» (PQ.136-137) |
| R3 | **Alcance por renglón: hoy → con lo que pides.** Más de 45 días se **dice**, no se bloquea: el tope gobierna lo que el motor sugiere, no prohíbe capturar (la regla de Pedido, `[RA.45D]`). Sin venta → «no se mide», **nunca 0** | `diasDeCobertura()`, ADR-056 |
| R4 | **La existencia del origen es un dato, nunca un candado** | ADR-127 §4 |
| R5 | **Un documento por sucursal origen**, nace `AUTORIZADO`, por el escritor que ya existe | ADR-127 §2 y §5 |
| R6 | **Origen elegible:** cualquier sucursal menos las camionetas y la propia | `origenElegido()` de `[PQ.139]` |
| R7 | **Lo que ninguna sucursal tiene → Compras, «ruta por confirmar».** Ese carril espera `[AB.NI.11]` de Edgar: hasta entonces se queda en el borrador con su motivo y **no se manda** | `[AB.NI.10]`: una ruta `proposed` no es enviable |
| R8 | **Las reglas de unidad de Pedido de Compras, reusadas, para que Kepler no rechace.** (a) Se captura en las unidades de Kepler del producto (caja, paquete, pieza, kilo), **sólo en números enteros**. Una presentación cuyo factor no da unidades base enteras (el bulto de 19.75 PAQ de `[COT.45]`) no se ofrece. (b) Lo que se propone sale con la regla de media caja: media caja o más → cajas cerradas; menos → la unidad inmediata menor (`redondearPedido`, la misma regla que `roundSeed` de Pedido). (c) El candado de Pedido antes de escribir: ni cajas enteras ni piezas enteras → no pasa (`renglonesSinUnidadEntera`, `[PQ.17]`). (d) **Lo que el traspaso exige además** (`[PQ.19]` D24): Kepler lo escribe en unidad base, y el factor de caja de la Suite del almacén que pide tiene que ser el de la ficha del origen. **Un solo renglón que no cuadre hace que Kepler rechace el documento entero.** Pedido sólo se entera al empujar; aquí se revisa **al capturar**: el renglón dice «Kepler lo rechazaría» con el motivo y no entra al envío, para no tumbar a los demás | Pedido de Compras; `kepler-requisition-sink.adapter.ts` (las tres revisiones del traspaso). Medido el 2026-11-26 (prod, sólo lectura, por SKU distinto y sólo productos vivos): de **1,193 SKU** que Morelia Madero pidió a Morelia Abastos en 30 días, **1,192 (99.9 %)** pasan; **1** no: el 99948, cuya ficha en Abastos no da factor de caja. ⚠️ **Corrige la primera medición** del mismo día («1,153 de 1,156; 2 sin factor de la Suite: 09049 y 00213»): unía `catalog.products` sin excluir los dados de baja, y esos dos SKU tienen un gemelo borrado el 10-jul sin factor. Sus productos vivos sí lo tienen (50 y 1) y pasan |

---

## 5. Decisiones

| # | Pregunta | Con qué se construye | Quién |
|---|---|---|---|
| **D-PM1** | ¿Dentro de Autoabasto o módulo aparte? | **Dentro** (Francisco, 2026-11-26; es lo que pide el §10.4 de Edgar) | Edgar ratifica |
| **D-PM2** | ¿Un traspaso a mano necesita ruta confirmada por Compras? | **No:** el origen de un traspaso lo elige la sucursal (ADR-127 §3). La confirmación queda para lo que va a proveedor | Edgar |
| **D-PM3** | ¿Quién saca el buscador de Cotizaciones a una pieza común? | **Este frente**, que es el primero que lo necesita fuera de Cotizaciones. Con `applySmartSearch` (fase BU) | decidido |
| **D-PM4** | ¿El tope diario de traspasos se separa del de compras? | **Se queda compartido** y se mide en el piloto (`[AB.NI.8]` ya lo arregló para que la compra no se lo coma) | Edgar |
| **D-PM5** | ¿Un producto puede llegar dos veces (sugerido + a mano)? | **No** (R1) | resuelta por diseño |
| **D-PM6** | ¿Un pedido a mano puede salir **aparte** (con su nombre y su nota), aunque vaya a la misma sucursal que el resto? Caso de Francisco (2026-11-29): la promotora de De la Rosa pide 30 cajas de 10 productos «por orden aparte». Hoy todo lo que va a una sucursal sale en **un** pedido de Kepler, y un renglón olvidado viaja con él (§9). Y si el producto ya va en el sugerido, R1 lo **mueve**: el extra reemplaza en vez de sumarse | Propuesta: un «pedido aparte» con nombre que sale como su propio pedido de Kepler con su nota; el extra sobre el sugerido se teclea sumado mientras no se decida | Edgar |

---

## 6. Capas e items

| Item | Capa | Entrega |
|---|---|---|
| `[AB.PM.1]` | C0 | El renglón a mano en el borrador: se marca cómo nació (`motor` / `mano`), admite productos que el motor no sugiere y **sobrevive al recalcular**. Migración generada, idempotente, sin `NOT NULL` nuevo sin default; recorrer todos los caminos que insertan en la tabla (regla 14) |
| `[AB.PM.2]` | C1 | Primitivos puros en `libs/contracts`: el alcance del renglón (sobre `diasDeCobertura`, con sus estados *medible · sin venta · pasa el tope*), agrupar por origen y mover del sugerido. Spec con los controles de §7 y mutantes vistos en rojo |
| `[AB.PM.3]` | C2 | Buscar (con existencia del origen y la propia, lo que viene y el alcance), guardar el renglón a mano, y **enviar** por el escritor que ya existe. Permiso: `AUTOABASTO_SOLICITAR`, que ya está repartido. Regla 13: probado contra base real con el payload de la pantalla |
| `[AB.PM.4]` | C3 | «Pedir algo a mano» en la mesa (un bloque, sin rehacer lo de Edgar) y la pantalla de captura; el buscador de Cotizaciones como pieza común (D-PM3). Prueba visual en 3 perfiles |
| `[AB.PM.5]` | — | Piloto Morelia Abastos → Morelia Madero, donde el interruptor ya está encendido, y su medición |
| `[AB.PM.6]` | C3 | La captura de corrido, con teclado y sin desplazarse (§9): medida con la prueba de la promotora, 698 teclas → meta ≤ 150 |
| `[AB.PM.7]` | C2+C3 | El pedido aparte (D-PM6), si Edgar lo firma |
| `[AB.PM.8]` | C3 | La captura con la forma de Cotizaciones (§10): tres pasos, el buscador flota, al elegir se escoge unidad y cantidad, y abajo la parrilla de lo agregado |

---

## 7. Criterios verificables

1. **C0.** Un renglón a mano de un producto que el motor **no** sugiere se guarda y **sigue ahí después
   de recalcular el plan**. Prueba negativa: si el recálculo lo borra, falla. Contra Postgres real.
2. **C1.** Los controles, con datos de hoy de Morelia Madero: 07212 con 8 + 10 que viene + 10 que
   pide → **31 días**; 28022 con 77 + 30 → **47 días, pasa el tope**; 28002 sin venta → **no medible
   (`null`), nunca 0**. Mutantes que tienen que caer: ignorar lo que viene · devolver 0 sin venta ·
   tope con `≥` en vez de `>`.
3. **C2 (regla 13).** Enviar con el payload de la pantalla, contra base real: **un documento por
   origen**; con el interruptor apagado queda guardado con su motivo; un producto que estaba en el
   sugerido y se pidió a mano **sale una vez**.
4. **C3.** `check:pantalla` sin falla nueva; la vista compila; 3 perfiles (escritorio, Fold, celular)
   con 44 px al dedo y sin desplazamiento lateral.
5. **Piloto (la métrica).** De los pedidos de Morelia Abastos a Morelia Madero, **cuántos nacen en
   la Suite**. Hoy: **0 de 125** en 30 días.

---

## 7b. C3 — la pantalla, con los doce pasos de `diseno` §0a (escrito antes de la plantilla, 2026-11-26)

1. **Propósito.** Cerrar el acto de pedir a mano: lo que la sucursal necesita y el sugerido no pidió,
   a la sucursal que ella elige. La frase: **«¿qué le pido a mano a cada sucursal?»**.
2. **Quién entra** (`analytics.ui_usage`, 30 días, sólo lectura): la mesa se abrió **57 veces en 16
   días** por 8 puestos (almacenista, auxiliar de tienda, cajero, compras operaciones, dirección,
   encargado de tienda, prevención auxiliar, superadmin). Escribir, casi nadie: **1 ajuste y 1 envío**,
   los dos de superadmin. **Celular: nadie en 30 días.** Se diseña para escritorio y se sostiene a 390 px.
3. **El estado real:** de 125 pedidos de Morelia Abastos a Morelia Madero en 30 días, **0** nacieron en la
   Suite (§2). La mesa se lee y no se usa para pedir: el cuello es que pedir lo que el motor no sugiere
   obliga a irse a Kepler.
4. **Qué ve (nivel 0).** En la mesa, un bloque «Pedir algo a mano» con lo que lleva el borrador a mano
   (renglones y a quién) y UN botón. En la captura, en este orden: a quién se lo pides → buscar y agregar
   → lo que llevas, por destino, con su alcance → lo que sale y el botón para mandarlo.
5. **Qué no ve.** Precios (en un traspaso no deciden) · costo por renglón (no medido) · el sugerido
   renglón por renglón (se queda en la mesa; el buscador sólo dice «ya va en tu sugerido» con su cantidad)
   · existencia de las otras sucursales (no medida para esta pantalla: se ve sólo la de a quién le pides).
6. **Mapa de desglose.** Existencia propia, la del origen, lo que viene, venta de 30 días y alcance:
   `GET pedido/mano` y `GET pedido/mano/buscar`. El alcance dice su cuenta al pasar el cursor y en la
   ayuda. Lo que ya viene se abre en «Lo que te va a llegar» de la mesa (folio y estatus; R2 a medias).
   El pedido mandado: su folio de Kepler en el resultado y en «Lo que te va a llegar».
7. **Accesibilidad.** Se busca por código, nombre o código de barras, en cualquier orden (el buscador
   de Cotizaciones). Enter agrega, ↑ ↓ eligen, Esc limpia. Cada renglón se cambia sin mouse (cantidad
   con flechas, como la mesa). 44 px al dedo. «Kepler lo rechazaría» y el tope dicen su palabra, no sólo
   un color.
8. **Ligas.** Lo pedido a mano sale del sugerido (R1) y la mesa lo dice. Sale como pedido de sucursal ya
   autorizado en el Kepler del origen y entra a Surtido → Checado → Embarque (ADR-127).
9. **¿Le toca a esta pantalla?** Sí, dentro de Autoabasto (D-PM1). Se abre en lugar de la mesa, como el
   detalle de órdenes de Edgar (`[AB.NI.5]`), sin rehacer su pantalla.
10. **La maqueta** (artifact aprobado el 2026-11-26), con lo que cambia: «Otra sucursal» es una lista de
    todas las que pueden surtir (`GET pedido/mano/origenes`, la misma regla que `origenElegido`); el
    buscador no dice «quién más tiene» (no medido); el grupo de Compras se ve con su motivo y **sin
    botón** (R7, espera `[AB.NI.11]`); lo que viene va como cantidad, sin folio en el renglón.
11. **Criterios.** `check:pantalla` sin falla nueva · la vista compila (`nx build view`) · 44 px en
    táctil · sin desplazamiento lateral a 390 px · prueba visual en los 3 perfiles.
12. **Lo que esta interfaz no puede resolver.** El carril de Compras (`[AB.NI.11]`), cancelar desde la
    Suite (`[PQ.142]`), la existencia de las demás sucursales y el folio de lo que viene en el renglón.

---

## 8. Lo que este anexo no incluye, y lo que se declara

- **Cancelar desde la Suite** (`[PQ.142]`): mientras no exista, un pedido equivocado se cancela en
  Kepler, y la pantalla lo dice.
- **El carril de Compras del pedido a mano** espera a `[AB.NI.11]` (R7).
- **La existencia con la que se pidió** un pedido ya enviado (`[AB.NI.6]`): se declara, no se pinta.
- **El costo por renglón:** no medido para esta pantalla, no se muestra.
- **R2 a medias en C2 (`[AB.PM.3]`):** lo que ya viene llega al renglón como **cantidad en unidad base**
  (la misma cuenta que la mesa: pedido abierto de 7 días + embarcado sin recibir). El **folio y el
  estatus** de ese pedido en el renglón todavía no: se leen en «Lo que te va a llegar» hasta que C3 los
  pida o se agregue la lectura.
- **El buscador lee el catálogo con precio de la sucursal que pide** (`v_label_prices`, más los regalos de
  precio simbólico, como Cotizaciones). Medido el 2026-11-26: cubre los **1,193 de 1,193** SKU que Morelia
  Madero pidió a Morelia Abastos en 30 días (sin los de precio simbólico, 1,187). Un producto que no esté
  en el catálogo de la sucursal que pide no aparece.
- **Pedidos de carga de ruta** (`RD`, `RUTA`): no son abasto entre sucursales (ADR-127).

---

## 9. `[AB.PM.6]` La captura de corrido, con teclado (prueba del 2026-11-29)

**El pedido literal** (Francisco, 2026-11-29, ya en prod): *«actúa desde atención a la promotora de La Rosa que
solicita una orden extra de 30 cajas de los 10 productos que más rotan y va por orden aparte a solicitud en la
matriz correspondiente; corre una prueba y dame tus impresiones buscando que la interfaz sea ágil, intuitiva y
evitando el uso del mouse y el scroll en pantalla»*. Y después: *«sí, arranca»*.

**Lo medido** (montaje `prueba-teclado.js`: API local contra `pg-prod` en sólo lectura, escrituras en un
borrador en memoria sembrado con el borrador real de 07; Morelia Madero → Morelia Abastos; los 10 De la Rosa
con más venta de 30 días en 07 según `analytics.replenishment_plan`; sólo teclado):

| | 1440×900 | 1366×768 |
|---|---:|---:|
| Teclas para 10 productos + nota + mandar | **698** | **708** |
| De ellas, Tab / Shift+Tab (sólo moverse) | 455 (65 %) | — |
| El cursor se pierde al guardar un renglón | 10 de 10 | 10 de 10 |
| Volver al buscador tras cada producto (Shift+Tab) | 11 → 47, crece 4 por renglón (287 en total) | igual |
| Del abrir al buscador (Tab) | 34 | 34 |
| Del buscador a la nota / de la nota al botón de mandar | 46 / 48 | 46 / 48 |
| Productos que entran en 1 PZA o 1 PAQ (sin propuesta) y hay que cambiar a CJA | 7 de 10 (3 a 8 teclas cada uno) | igual |
| El renglón recién agregado, fuera de la vista | 1 de 10 | 9 de 10 |
| La tabla se recorre de lado al editar («Tienes» y «Hay allá» tapadas) | sí | sí |
| El aviso del diálogo de confirmar, cortado | no | sí |

**La causa del cursor perdido:** `p-table` rastrea las filas por identidad (`rowTrackBy` por defecto) y
`filas()` las crea nuevas en cada cambio, así que guardar un renglón rehace TODAS las filas y destruye el campo
enfocado. Cotizaciones ya lo había resuelto en `quote-lines-table` con `[rowTrackBy]` por id.

**Lo que se encontró de negocio** (no es de esta pantalla resolverlo todo):
- **No sale aparte** (D-PM6): el renglón de prueba de 83262 (43 CJA, capturado por `superuser` el 27-nov y nunca
  mandado) viajó dentro del pedido de la promotora: 11 renglones en un pedido, con una sola nota.
- **2 de 10 piden más de lo que tiene la sucursal que surte**, y la pantalla no lo decía: 70137 (30 CJA de 72 =
  2,160 PZA; Morelia Abastos tiene 845) y 70031 (9,600 PZA contra 7,488). «Hay allá» se pintaba en unidad base
  **sin unidad**, junto a «Pides» en cajas. Sigue siendo un dato, no un candado (R4).
- **8 de 10 pasan el tope de 45 días** (70031: 35 → 415 días). Se dice y se deja mandar: correcto.

**Las cinco preguntas, lo que cambia** (`diseno` §0b):
1. *Qué ve y en qué orden:* el mismo orden; la captura toma la parte de arriba de la pantalla al abrir, «a quién
   se lo pides» pasa a la primera línea del buscador, las sugerencias ocupan a lo más ~4 filas (se recorren con
   ↑ ↓ sin mover la página) y «Lo que sale» va debajo de lo que llevas (su resumen ya está en el botón y en la
   franja de cifras).
2. *Qué no ve:* nada se quita; la nota pasa al diálogo de confirmar, que es donde se decide qué sale.
3. *Accesibilidad:* sin mouse, de corrido, como Cotizaciones (`[COT.16]`, `[COT.33]`): abre con el cursor en el
   buscador → código → Enter agrega y lleva a su cantidad → número y letra de la unidad (`30c` = 30 CJA) → Enter
   guarda y vuelve al buscador con el texto marcado. «/» regresa al buscador y Ctrl+Enter manda (el atajo de
   Cotizaciones, que pasa a `shared/` porque ahora lo usan dos módulos, ADR-056). Guardar no mueve el cursor.
   Existencias en la unidad del renglón, con su unidad.
4. *Ligas:* sin cambio.
5. *¿Le toca?:* sí; el pedido aparte es otra cosa (D-PM6, `[AB.PM.7]`).

**Criterios** (la misma prueba, antes y después): ≤ 150 teclas para el caso de la promotora en los dos tamaños;
0 usos del mouse; el cursor sigue en su campo después de cada guardado (10 de 10); el renglón que se edita y el
buscador se ven sin desplazar a 1366×768; la tabla sin desplazamiento lateral a 1366; el aviso del diálogo se ve
completo a 768 de alto; «pides más de lo que hay allá» dicho en el renglón y en el diálogo; `check:pantalla` sin
falla nueva; la vista compila; el celular y el Fold sin desplazamiento lateral y con 44 px al dedo.

**Se queda igual, a propósito:** sin propuesta, el producto entra con **uno de la unidad más chica** (decisión de
`[AB.PM.4]`: nunca una caja que nadie pidió). Lo que cambia es que corregir la unidad cuesta una tecla.

### 9.1 Lo medido después (2026-11-30)

La misma prueba (`prueba-teclado-v2.js`), el mismo montaje y los mismos 10 productos, ya con `[AB.PM.6]`.
`md` estuvo fuera de la red del 29-nov ~20:30 al 30-nov en la mañana; la medición se corrió al volver.

| | Antes 1440×900 | Después 1440×900 | Antes 1366×768 | Después 1366×768 |
|---|---:|---:|---:|---:|
| Teclas, todo el caso (de la mesa a mandar, con la nota) | 698 | **240** | 708 | **240** |
| Las mismas, sin las 108 letras de la nota | 590 | **132** | 600 | **132** |
| Tab / Shift+Tab | 455 | **32** (todos en la mesa) | 455 | **32** |
| Teclas por producto (código, Enter, `30c`, Enter) | 30–62 | **9–10** | 27–65 | **9–10** |
| El cursor se pierde al guardar | 10 de 10 | **0 de 10** | 10 de 10 | **0 de 10** |
| Del abrir al buscador | 34 Tab | **0** | 34 Tab | **0** |
| La tabla se recorre de lado | sí | **no** | sí | **no** |
| El renglón que se edita, a la vista | 9 de 10 | 10 de 10 | 1 de 10 | 10 de 10 (1 al borde: 721…768, la vista se acomodó 26 px) |
| El aviso del diálogo, completo | sí | sí | no | **sí** |
| El cursor al mandar | — | `body` → **buscador** | — | `body` → **buscador** |
| Mouse | 0 | 0 | 0 | 0 |

- **Encontrado al medir y arreglado en el mismo item:** al mandar (o al cancelar la confirmación), el cursor
  quedaba en `<body>` en los dos tamaños. Ahora el cierre del diálogo (`onHide`) lo regresa al buscador.
- **Lo que queda de la meta de ≤ 150:** el criterio no decía si la nota contaba. Con la nota (108 letras que
  ninguna pantalla puede ahorrar) son 240; sin ella, 132. De las 132, **32 son Tab en la mesa** para llegar a
  «Pedir a mano», que es la pantalla de `[AB.NI.12]` y no se tocó.
- **Fold (750×832) y celular (390×844), con el dedo:** ningún objetivo mide menos de 44 px; la confirmación
  muestra el aviso, la nota y el botón completos. **No se cumple «sin desplazamiento lateral»:** en el Fold la
  tabla mide 1,066 en 716 (la columna del producto queda fija y la unidad cae en 686…782) y en el celular 379 en
  356. No lo introdujo `[AB.PM.6]` (angostó las columnas y bajó «Lo que sale»), pero tampoco lo resuelve. Y en
  el celular, al teclear un código la primera sugerencia queda bajo el borde (y = 862 en 844) aun sin el
  teclado en pantalla, que la prueba no simula. Es la captura en el celular, otro trabajo: no se abre item
  hasta que alguien la use ahí.
- **De negocio, otra vez:** el renglón de prueba de 83262 (43 CJA de `superuser`) seguía en el borrador de 07 el
  30-nov y volvió a viajar con la promotora (D-PM6).

## 10. `[AB.PM.8]` La captura con la forma de Cotizaciones (2026-11-30)

**El pedido literal** (Francisco, 2026-11-30, con una captura de «Nueva cotización»): *«yo espero una interfaz
más así, con su buscador, seleccione unidad y abajo una parrilla con lo que va agregado»*.

**Qué cambia contra `[AB.PM.6]`:** hoy un producto entra al pedido en cuanto se elige (con su propuesta o con
uno de la unidad más chica) y la cantidad se corrige EN la tabla. Cotizaciones lo hace en otro orden, y es el
que se pide: se elige el artículo, **arriba** se escogen la unidad y la cantidad, y «Agregar» lo manda a la
parrilla. Un solo guardado por producto, con la cantidad que la persona decidió.

**Las cinco preguntas** (`diseno` §0b):
1. *Qué ve y en qué orden:* ① **Se lo pides a** (una línea) → ② **Artículo**: el buscador en la cabecera de su
   tarjeta y, al elegir, la franja del artículo (de quién es, cuánto tienes, cuánto hay allá, cuántos días te
   dura) con la **unidad de menor a mayor**, la cantidad y «Agregar»; debajo, lo último que entró → ③ **Lo que
   llevas**: la parrilla, lo último arriba y marcado → «Lo que sale». La franja de cifras se queda arriba.
2. *Qué no ve:* las sugerencias ya no empujan la parrilla: flotan sobre ella y se abren al teclear o con ↓
   (como Cotizaciones, `[E.29]`). Los dos párrafos bajo el buscador se van: el de «a quién» pasa a la línea ①,
   el del teclado a la línea de atajos (que no se pinta con el dedo, `[COT.49]`). El botón «Agregar · 1 PZA» de
   cada sugerencia se va: agregar es decidir la cantidad.
3. *Accesibilidad:* sin mouse, igual de corto que `[AB.PM.6]`: código → Enter (elige y lleva a la cantidad de
   la franja) → `30c` o Alt+1/2/3 → Enter (agrega y regresa al buscador) · Esc en la franja cambia de artículo ·
   «/» y Ctrl+Enter como hoy (Ctrl+Enter con un artículo en la franja lo agrega primero: lo tecleado no se
   pierde). Con el dedo, la unidad es un botón de 44 px por presentación.
4. *Ligas:* sin cambio (la mesa, el sugerido R1, «Lo que te va a llegar»).
5. *¿Le toca?:* sí. Elegir un producto que ya está en el pedido abre la franja con SU cantidad y «Cambiar»;
   uno que va en el sugerido lo dice, como hoy.

**La maqueta:**

```
← Volver a tu mesa
Pedir a mano  · cargado ahora                                  (?)  [➤ Pedir a Morelia Abastos  11]
[ Sale al mandarlo 11 │ Pedido a mano 11 │ Se queda 0 │ Pasan el tope 9 ]
┌ ① Se lo pides a  [Morelia Abastos · tu matriz ▾]  Lo que ninguna tiene va a Compras, que confirma.
┌ ② Artículo  [🔍 70137                                                                    ]
│   LA ROSA JAPONES TUBO 200G 6P   SKU 70137 · CJA de 72 · tienes 8.2 CJA · allá 11.7 CJA · 23 días   Cambiar artículo
│   [PZA·1] [PAQ·6] [✓CJA·72]   [ 30 ] CJA   con esto: 23 → 108 días · pasa el tope · más de lo que hay allá   [+ Agregar]
│   ✓ Agregado: LA ROSA JAPONES TUBO 200G 6P · 30 CJA a Morelia Abastos
│   Teclado: / buscar · ↑↓ Enter eligen · 30c o Alt+1 2 3 unidad · Enter agrega · Esc cambia de artículo · Ctrl+Enter pide
┌ ③ Lo que llevas · 11 renglones   (?)
│   Morelia Abastos · tu matriz · 11 renglones
│ ▌ 70137 LA ROSA JAPONES…   8.2 CJA   11.7 CJA   23 → 108   [30] [CJA▾]   [Morelia Abastos ▾]   ×   ← lo último, marcado
│   83262 APROZA CHETO…       …
└ Lo que sale …
```

**Criterios** (la misma prueba de la promotora, `prueba-teclado-v3.js`): ≤ 240 teclas en los dos tamaños (no
empeora `[AB.PM.6]`); 0 mouse; el cursor nunca en `<body>`; **un PUT por producto** (antes hasta dos: agregar y
corregir); la franja y lo último agregado se ven sin desplazar a 1366×768; las sugerencias no mueven la parrilla;
Fold y celular con 44 px al dedo; `check:pantalla` sin falla nueva; la vista compila.

### 10.1 Lo medido (2026-11-30)

La prueba de la promotora con el flujo nuevo (`prueba-teclado-v3.js`, mismo montaje: API local contra `pg-prod` en
sólo lectura, borrador en memoria; el renglón de prueba de 83262 ya no estaba en el borrador de 07). El Enter va
**sin esperar las sugerencias**, como un lector de código.

| | `[AB.PM.6]` 1440 / 1366 | **`[AB.PM.8]`** 1440 / 1366 |
|---|---:|---:|
| Teclas, todo el caso (con las 108 letras de la nota) | 240 / 240 | **242 / 242** |
| Enter · Tab · Shift+Tab | 21 · 32 · 0 | **21 · 32 · 0** |
| Teclas por producto | 9–10 | **9–10** |
| Guardados (PUT) por producto | 2 por código (agregar y corregir); NO MEDIDO en su prueba | **1** (10 de 10, contados) |
| El cursor regresa al buscador tras agregar | 10 de 10 | **10 de 10** |
| La franja, lo último agregado y el renglón marcado, a la vista | — | **10 de 10** en los dos tamaños |
| La parrilla se mueve al teclear (sugerencias) | — | **no** (495 → 495 px) |
| La tabla se recorre de lado · la página brinca | no · no | **no · no** |
| El aviso de la confirmación, completo a 768 | sí | **sí** |
| Mouse | 0 | **0** |

- **Las 2 teclas de más son del dato, no de la pantalla:** hoy 9 de los 10 entran sin propuesta en CJA (ayer 7), y
  cada uno pide su «c». La navegación es la misma tecla por tecla.
- **Del Enter a la franja:** 0.8–1.1 s, la vuelta de la búsqueda del código; el Enter adelantado eligió el producto
  exacto en 20 de 20.
- **Fold y celular, con el dedo:** la franja muestra las presentaciones como botones (PZA · la base, PAQ · 6 PZA,
  CJA · 72 PZA) y se agrega con un toque. La medición encontró **«Cambiar artículo» en 24 px** y se arregló (44).
  Sigue declarado lo de `[AB.PM.6]`: la parrilla se recorre de lado en el Fold y el celular, y en el celular la
  sugerencia queda a medias bajo el borde (788…914 de 844, antes fuera). En el Fold la franja toca el borde
  inferior (602…835 de 832), donde está la barra de navegación de la suite.
- **Encontrado al levantar la prueba (no es de esta pantalla):** dos `nx serve view` a la vez en la misma máquina
  comparten `.angular/cache/…/vite/deps`; al arrancar el segundo reescribió las dependencias y la app tronó al
  entrar (`firstCreatePass`, dos copias del núcleo de Angular). Con `--prebundle=false` el segundo no toca la caché.

**Primitivos:** `app-ultimo-agregado` (Cotizaciones, `[COT.46]`) pasa a `shared/components/` porque ahora lo usan
dos módulos (ADR-056). El número de paso (①②③) **no** existe compartido: Cotizaciones, Logística y un componente
de `shared` traen cada uno su `.step-num`; aquí va el cuarto, local, y queda como deuda con nombre: **«el número de
paso no es una pieza de `libs/design-tokens`»**.
