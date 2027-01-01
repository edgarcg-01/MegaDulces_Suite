<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — está en `docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.INDICE.md`, que NO se versiona.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Si falta, generalo con `npm run docs:indices`.

<!-- INDICE-AUTO:FIN -->
# Fase CPK — Costos y precios: la Suite escribe la ficha del producto en Kepler

> Pedido de Francisco, 2026-12-20: *«escribir costos y precios desde la Suite en el catálogo de productos;
> comienza con la investigación a fondo de cómo llevamos esta transformación a la Suite»*.
> El método que la gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md). Absorbe `[CAT-PRECIO.0]`
> (traer el Sistema Concentrador al ODS), que pasa a ser `[CPK.0.3]`.

```
OBJETIVO: que el cambio de costo, margen o ficha de un producto nazca en la Suite, con quién lo propuso, quién lo
          aprobó y por qué, y quede escrito y releído en Kepler sin capturarlo en el Concentrador
MÉTRICA:  cambios de costo o margen que nacen en la Suite y quedan releídos en Kepler —
          HOY: 0 de una mediana de 46 productos por día (medido 2026-12-20, 90 días; ninguno guarda quién ni por qué)
          → META propuesta por Francisco: 100 % por la Suite al terminar las pruebas (D1); la fecha la fija Edgar (D9)
CAPA TOPE: C0
ÁREA:      Comercial (Compras)
DUEÑO:     Francisco López
ESTADO:    🔨 — R1 en prod; R2 con el «sí» de Edgar para construirla apagada (2026-12-30, §4.16 y §5.2); ADR-140 firmado ese día
```

---

## 0. Ficha

| | |
|---|---|
| **Acto** | Que un cambio de costo, margen o ficha aprobado en la Suite quede releído en Kepler de cada sucursal. |
| **Quién** | **Compras** propone. **Mario** es el encargado de tener el catálogo al día y hoy captura en el Concentrador de Kepler (escritorio, oficina), pero no todos los cambios pasan por él. Las sucursales no tienen autonomía: mandan a Compras la lista del proveedor o el acuerdo, y Compras ajusta el costo. **Aprueban** (D4): Jefe de Compras, Director Comercial, Director General o Jefe de Mercadotecnia. **Encargados de sucursal**: no operan la pantalla; reciben el aviso de etiquetas que ya existe (ETQ). **Edgar**: acceso al Concentrador, permisos en Kepler, firma y enciende. |
| **Cuándo** | Uso diario, sin evento con gente a la vez. Mediana **46 productos/día**, p90 **139**, pico **217** (2026-12-03); el jueves es el día más cargado. Francisco propone empezar hoy y tenerlo listo antes del 31-dic (D9). Choca con la veda del inventario de la 02, que va del 29-dic al 5-ene: plan con fechas en §6.1. |
| **Tamaño** | **Grande.** ¿Dos papeles o más? Sí (propone, aprueba, enciende). ¿Escribe dinero? Sí (costo, margen y precio). ¿Cambia un dato que otras piezas leen? Sí: caja de Kepler, cotizaciones, preventa, factura no fiscal, etiquetas, PDV, analítica (§3.2). ¿Escribe en Kepler? Sí. ¿Evento con gente a la vez? No, pero un precio mal escrito se cobra al instante en las cajas de nueve sucursales. D5 amplía el alcance a toda la ficha: impuestos y claves del SAT (fiscal), unidades y factores (kárdex) y códigos de barras (cobro en caja). |
| **Datos** | Todo medido en prod, sólo lectura, el 2026-12-20 (§2). El 2026-12-20 se leyó también el código de las formas de Kepler (§2.9). La fórmula de Kepler se reproduce en el 100 % del catálogo que vende. |
| **Heredado** | Nada escribe hoy la ficha del producto. Sí existe la pieza que escribe la ficha del **cliente** casilla por casilla, con su interruptor, su bandeja de intentos y su ensayo con ROLLBACK (§3.1). Diez consumidores leen el precio o el costo (§3.2). |
| **Decisiones** | D1–D9 propuestas y confirmadas por Francisco el 2026-12-20, con lo que implica cada una (§5, §5.1). Edgar validó D1–D9 el 2026-12-20. D10, ¿el costo de la ficha lleva IEPS?: Francisco propuso «sin IEPS» en la tarjeta y Edgar la validó el 2026-12-20. D11, ¿qué hace la Suite con un tramo de volumen que no sale de la fórmula?: Francisco la propuso y Edgar la validó el 2026-12-23, tal como se recomendó; ya está en el armador (§4.12). Además, el costo de una sucursal también conserva el volumen (§4.12): Francisco lo confirmó el 2026-12-23. Quedan abiertos la segunda firma en cambios de costo (D4) y los 5 ejemplos de N5. Lo que esta fase no puede resolver: quién cambió cada precio hasta hoy, porque Kepler no lo guarda. |
| **Rebanadas** | R0 lo que falta medir · R1 propuesta y aprobación sin escribir, con el Concentrador de testigo · R2 la Suite escribe costo, margen, precio y volumen (ola 1) directo en las 9 · R3 ficha descriptiva (ola 2) · R4 unidades, códigos, impuestos y SAT (ola 3) · R5 cerrar la puerta vieja (§6). |
| **Pruebas** | 96 escenarios con su respuesta, a la escala del pico (217 productos × 9 servidores, con fallos), y simulacro con gente en una copia (§7). La fecha del simulacro la fija Edgar. El plan ya pasó por una crítica adversarial en sólo lectura (§12). |
| **Firma de Edgar** | **R1 firmada** el 2026-12-20 en la tarjeta de decisiones: validó «Arranca R1» y D1–D9 tal como las propuso Francisco. Queda por confirmar D9, que choca con la veda de la 02 (§5); D10 quedó validada el 2026-12-20 (sin IEPS) y D11 el 2026-12-23 (el tramo a un centavo se recalcula); el cambio de árbitro de D7 se le avisó en la tarjeta. R2 en vivo sigue sin firma: necesita el ensayo del escritor y su condición de 100 %. Su diseño está en §4.16; Francisco propuso D12–D16 el 2026-12-24 y Edgar las validó el 2026-12-29; **Edgar dio el «sí» para construir R2 apagada el 2026-12-30** (D28 a D32, §5.2) y ese día firmó también D33 (con una condición), D34, D36 y el ADR-140; encenderla se firma aparte. **El precio por volumen en R1 (§4.17) tiene su «sí»** desde el 2026-12-29: validó D17–D21 en la tarjeta. |

---

## 1. Qué problema resuelve

- **Kepler no sabe quién cambió un precio ni por qué.** La bitácora de precios trae fecha, producto, precio
  anterior y precio nuevo. El motivo (`c9`) viene vacío y no hay usuario. La historia de la ficha existe sólo
  porque la Suite la fotografía desde noviembre (`analytics.kepler_ficha_history`, `[PQ.59]`).
- **El cambio ya nace en un solo lugar, pero fuera de la Suite.** El 87 % de los cambios de precio llega a las
  nueve sucursales el mismo día, casi todos a la misma hora exacta (§2.2). Lo reparte el Sistema Concentrador,
  un décimo servidor de Kepler que la Suite no lee.
- **Kepler deja fichas a medias.** El reparto del Concentrador escribe sucursal por sucursal. Si una no
  contesta, avisa y sigue con las demás (§2.9).
- **La Suite ya ve todo y no puede corregir nada.** Costos, Precios y Mantenimiento (`[CAT-COSTO.*]`,
  `[CAT-PRECIO.1–6]`) muestran diferencias entre sucursales, fichas en cero y precios por debajo de su margen.
  Cada pantalla termina en «se corrige en Kepler». La decisión de precio (margen, motor, costo contra la OC)
  vive en la Suite y la captura vive en otro sistema.

---

## 2. Lo que se midió (C0, prod en sólo lectura, 2026-12-20)

Los guiones están en `C:\DEV\_tmp\escribir-precios\*.sql`, fuera del repo. Se corrieron con la sesión de sólo
lectura, que verifica host y `system_identifier`.

### 2.1 El modelo: el precio se deriva; lo que se decide es costo y margen

La ficha «Productos POS» tiene tres peldaños. Cada uno lleva su costo, su margen y su precio (decodificado en
[`ERP_KEPLER.md` §2.1.1](../../ERP_KEPLER.md)):

| Peldaño | Unidad | Factor | Costo (sin impuestos) | Margen (markup sobre costo) | Precio (con impuestos) |
|---|---|---|---|---|---|
| Base | `c11` | 1 | `c77` | `c87` | `c90` |
| Dos | `c80` | `c81` | `c78` | `c88` | `c91` |
| Tres | `c83` | `c84` | `c79` | `c89` | `c92` |

**Precio = costo × (1 + markup/100) × (1 + |IEPS|/100) × (1 + |IVA|/100), guardado a 2 decimales.** El IVA va
en `c18` y el IEPS en `c19`. Cada impuesto entra en la fórmula sólo cuando va incluido en el precio (valor
negativo). Ejemplo ilustrativo: costo 10.00, markup 20 % e IEPS 8 % incluido dan 12.96. La bitácora guarda el
precio a 4 decimales.

| Medición | Resultado |
|---|---|
| Peldaño base cumple la fórmula | **8,520 a 8,710 de ~9,595** fichas por sucursal (89–91 %) |
| Peldaño tres cumple | **3,733 a 3,743 de ~3,768** (99.3 %) |
| Los que **no** cumplen | 1,094 productos (8,777 fichas): **ninguno vendió en 30 días**; en la 01, 408 de 895 llevan el «*» de descontinuado |
| Los que cumplen y venden | 20,422 fichas producto × sucursal con venta en 30 días: **todas** cumplen |
| Decimales del precio guardado | 0 de 9,654 precios de la 01 tienen más de 2 decimales |

**Consecuencia de diseño:** en el catálogo vivo el precio nunca se teclea suelto. Se mueve porque cambió el
costo o el margen. ⚠️ En la pantalla de Precios, «cambio automático» quiere decir **precio por volumen nivel
0**, no que Kepler recalcule solo. Ese rótulo no se reusa con otro sentido.

### 2.2 Dónde nace hoy un cambio: el Concentrador escribe las nueve a la vez

| Medición | Resultado |
|---|---|
| Cambios de precio ≥ 1 %, producto-día, 60 días | 3,451; **3,016 (87 %) en las 9 sucursales el mismo día**, 305 en una sola |
| De los que caen en las 9 (30 días), misma hora exacta en las 9 | **1,318 de 1,326**, a la centésima de segundo |
| Cambios de costo ≥ 1 % (historia de la ficha, 60 días) | 2,200 producto-día: **1,324 en las 9 (60 %)**, 504 en 2 a 8 (23 %), 372 en una sola (17 %; sobre todo 07, 08, 01 y 06) |
| De los que caen en una sola sucursal (373 eventos) | **120 son el mismo cambio central**, que llegó a otras sucursales hasta 3 días antes o después (reparto a medias o desfase del ODS). **253 son de verdad de una sola sucursal**: 07 69, 08 49, 01 41, 06 33, el resto entre 9 y 15. **En 95 de esos 253, el precio de esa sucursal se movió** el mismo día o al siguiente. Sin repetidos quedan 234, y **159 de ellos son exactamente el costo entre 1.08**: quitarle el IEPS (`AUD-DAT.47`) |
| Cambios de precio de un centavo o más, por hora (90 días) | 74 % entre 08:00 y 16:59; 12 % entre 22:00 y 02:59 |

Cuando nueve bases quedan con la misma centésima, es **una sola mano que reparte**. La base de datos no
replica nada: el reparto lo hace la forma del Concentrador (§2.9). **Diferencia con clientes:** en clientes,
las ediciones se hacen en cada sucursal y no se propagan. En productos, el Concentrador **sí** reparte la
edición, y reparte la fila entera.

### 2.3 Cuántos y de qué tipo

- **Por día** (red completa, 90 días): mediana 46 productos, p90 139, máximo 217 productos = 1,813 fichas.
- **Por semana:** de 130 a 430 productos por sucursal, la misma cifra en las nueve.
- **Tipo de cambio** (eventos en las 9, 60 días):
  - 1,750 eventos en que todos los peldaños suben en la misma proporción: cambio de costo, 1,280 productos.
  - 688 en que un peldaño cambia distinto de otro: cambio de margen, 640 productos.
  - 1,876 de un solo peldaño: no se distingue el tipo.

### 2.4 Qué tan pareja está la red hoy

| Qué | Distinto entre sucursales | Detalle |
|---|---|---|
| Costo de la ficha | **419 de 9,575** productos que viven en las 9 (4.4 %) | **Todos** con mayoría clara (5 o más sucursales iguales). En 168 sólo una sucursal es distinta. **45 vendieron en 30 días** |
| Margen | 8 | |
| Precio base / de caja | 24 / 14 | |
| Lista de costos del proveedor | **57 de 9,771** pares proveedor-producto | |
| Precio por volumen | 741 de 9,800 productos | |

Las fichas fuera de la mayoría van de 46 (04) a 185 (08) por sucursal. De los primeros 418, 310 no han cambiado
desde que la Suite guarda la historia y 105 sólo tuvieron cambios locales. Es divergencia vieja o local, y
encaja con el reparto que no se detiene cuando una sucursal falla (§2.9).

Volver a guardar una ficha en el Concentrador reescribe sus ~45 casillas en las nueve (§2.9). Por eso se midió
qué más difiere en los 45 que venden: **en 40, nada más que el costo**. En los otros 5 difieren mínimo,
reorden y máximo (5), naturaleza (4), y en un solo producto también márgenes, impuestos, factor y peso.

**⚠️ La mayoría tiene el costo equivocado** (`AUD-DAT.47`, medido 2026-12-20):
- De los 419, **406 difieren exactamente en el 8 % del IEPS** (37 venden).
- Las fichas con el costo **sin** IEPS reproducen su precio: **1,021 de 1,021**. Las fichas con el costo **con**
  IEPS no lo reproducen: **0 de 2,633**.
- Por producto, unas 6.5 de cada 9 fichas guardan el costo con el IEPS dentro. Emparejar por mayoría repartiría
  el error a toda la red. El árbitro es el costo que reproduce el precio (D7, D10).

### 2.5 El costo nace en la lista del proveedor y la ficha lo copia

La lista de costos por proveedor (`kdpv_prov_prod`) guarda, por proveedor y producto:
- el costo de la unidad mayor (`c4`);
- tres descuentos (`c5`–`c7`);
- el total por peldaño (`c8`/`c9`/`c10`).

La rutina de precios de Kepler **copia esos totales a la ficha** (`c77`–`c79`) y recalcula el precio (§2.9).
Por eso coinciden: en la 01, de 6,585 productos con el renglón del proveedor de su ficha, **6,551 (99.5 %)
coinciden en los tres peldaños**. El pedido sugerido toma el costo de caja de esta tabla
(`v_supplier_cost_ladder`), no de `c77`.

Kepler toma el **primer** renglón del producto en la lista, ordenado por clave de proveedor. En la 01, 4
productos tienen dos proveedores o más, y en 2 de ellos ese primer renglón no es el proveedor de la ficha.

**Un escritor que mueva sólo la ficha queda deshecho** en cuanto alguien guarde cualquiera de las dos formas.

### 2.6 Precio por volumen

`kdpv_prod_util` guarda, por producto y unidad, cuatro tramos (nivel 0 a 3), cada uno con «desde», «hasta»,
markup y precio.
- **Volumen:** ~9,800 productos × 4 niveles por sucursal.
- **Fórmula:** el nivel 0 la cumple en 8,655 de 9,467 renglones (91 %); los niveles 1 a 3, en ~70 %.
- **Unidades:** entre 615 y 820 renglones por nivel apuntan a una unidad que la ficha ya no tiene.
- **Recálculo:** **Kepler recalcula el precio de cada tramo** (sólo el precio, con el markup del tramo) cada vez
  que se guarda la ficha o el costo del proveedor. Sólo toca los tramos cuya unidad es una de las tres de la
  ficha; los huérfanos no los toca. «Desde», «hasta» y el markup del tramo no se tocan en esas formas.
- **Por qué no cumplen (medido en R1 · C1, 2026-12-20, productos que venden):** las dos formas recalculan
  **todos** los tramos de las tres unidades desde jun-2025, cada una por su camino. La de la ficha parte del costo
  guardado; la de costos del Concentrador, del total de la lista **sin redondear**, con impuestos. La de costos de
  **sucursal** omite los impuestos, y es un defecto: dejó 118 tramos así. De 116,187 tramos con precio, 97,182
  salen por el primer camino y 9,278 por el segundo (91.6 %). Los 9,609 restantes no salen por ninguno y están
  en 5,406 producto × sucursal: 5,546 difieren un centavo, 2,058 están más caros que la fórmula, 1,569 más
  baratos, 266 difieren justo el IVA y 170 justo el IEPS. Aparte, 1,081 tramos están en precio 0, y 1,018 de
  ellos tienen markup y «desde»: la próxima vez que se guarde la ficha, Kepler los llena.
- Un producto con un tramo que no sale por ningún camino, o en 0, **no se habilita**, salvo el que difiere un centavo de la forma de la
  ficha: ése se recalcula (D11, validada el 2026-12-23). Los demás siguen frenados con su motivo; la lista para Mario
  va con la edición de tramos (ola 1, segundo paso).
- **Qué nivel se cobra** lo decide cada venta (no derivable, `ERP_KEPLER.md` §2.7).

### 2.7 La bitácora de precios

`kdpv_bitacora_precios` tiene 4.29 M renglones en 90 días. El **97 % son ajustes de menos de un centavo**
(recálculo a 4 decimales). Los cambios de 1 % o más son ~113 mil renglones. Kepler deja un renglón por peldaño
cuyo precio cambió, con el motivo que se capture. Compara el precio nuevo **sin redondear** contra el guardado a
2 decimales. Por eso casi cada guardado deja renglón aunque el centavo no se mueva: de ahí sale el ruido.

De la bitácora dependen:
- las pantallas de «Cambios de precio»;
- los avisos de etiquetas (ETQ) y el filtro «sólo los que cambiaron»;
- la historia del precio.

**Si la Suite cambia el precio sin dejar su renglón, todas esas pantallas se quedan ciegas.**

### 2.8 Lo que NO se pudo medir

| # | Qué | Estado | Cómo se cierra |
|---|---|---|---|
| N1 | Si el Concentrador reescribe la ficha entera o sólo lo que cambia | **Resuelto por el código** (§2.9): manda la fila entera (~45 casillas) a las nueve y recalcula costo y precio desde su lista. Falta confirmarlo con un cambio real | El testigo de R1 (`[CPK.1.6]`) |
| N2 | Disparadores, llaves, tipos y longitudes en vivo sobre `kdii` / `kdpv_*`; tablas fuera del ODS | **Medido en las nueve, 2026-12-23** ([resultado](../../../ops/prod/cpk-r0-medir/README.md#resultado)): ningún disparador ni regla en las cuatro tablas, así que lo que la Suite no escriba no se escribe. `c9` de la bitácora es `varchar(100)`. ⚠️ El costo base `kdii.c77` es **texto**, con cero, uno o dos decimales: el escritor lo compara y lo relee como número. `kepler_push` sólo lee `kdii`. Las cuatro tablas salen en la replicación. Al guardar, la forma ya no escribe `kdlogmov`, porque la escritura por casilla está apagada; sí escribe la bitácora | Falta el Concentrador, cuando haya dirección (`[CPK.0.3]`) |
| N3 | Dónde corre el Concentrador | Edgar ya tiene acceso (D8), pero no está en el ODS (cero renglones del Concentrador) | Edgar, `[CPK.0.3]` |
| N4 | Si el carril caliente del ODS trae de vuelta un `UPDATE` en sitio sobre `kdii` (el carril por `ctid` los pierde hasta la pasada nocturna) | **Sí lo trae**, visto el 2026-12-24: un producto corregido a mano en Kepler cambió en el ODS el mismo día, en las nueve, en la ficha, la lista y los tramos. Cuánto tarda sigue sin medir | La demora, en el canario, `[CPK.2.6]` |
| N5 | Quién cambia, y con qué forma, el costo de **una sola** sucursal | **Francisco:** las sucursales no tienen autonomía; mandan lista o acuerdo a Compras, que ajusta el costo antes de la entrada. **Medido:** de 373 eventos, sólo 18 tienen una entrada de compra (`X-A-40`) en esa sucursal en los 15 días siguientes; 37 recibieron un traspaso 3 días antes o después; 173 no tuvieron ningún movimiento 15 días antes o después. La entrada pegada al ajuste no se ve en la mayoría. **159 de 234 son el costo entre 1.08**: alguien quita el IEPS del costo sucursal por sucursal | Revisar con Mario 5 ejemplos (01, 05, 06, 07 y 08), y preguntar quién hace los ajustes entre 1.08, `[CPK.0.4]` |

### 2.9 Cómo escribe Kepler hoy (código de sus formas, leído el 2026-12-20)

Fuente: la copia que guarda el cliente de Kepler de cada forma que abre, en una PC de la oficina. Está copiada
fuera del repo en `C:\DEV\_tmp\escribir-precios\formas\`. La misma forma corre en sucursal y en el Concentrador.
**Sólo reparte cuando corre en el Concentrador.**

| Forma | Qué guarda | Reparte a la red |
|---|---|---|
| **Ficha del producto** (imagen 1, `pv_cat_prod_pos`) | Una sola escritura de ~45 casillas de `kdii`: descripción, clasificación, proveedor, códigos de barras de los tres peldaños, unidades y factores, IVA e IEPS, mínimo-reorden-máximo, imagen, caducidad, comentarios y **los tres markups**. **No** escribe costo ni precio: llama a la rutina de precios. Después recalcula el precio de los tramos de volumen | **La fila entera**, a cada sucursal |
| **Costos del proveedor** (imagen 2, `PV_Prov_prod` y `PV_Prov_prod_sc`) | Costo de la unidad mayor y tres descuentos dan el total de cada peldaño; los peldaños menores salen del mayor con los factores. Fija a ese proveedor como el de la ficha, llama a la rutina de precios y recalcula el volumen. «Aumentar %» sube todos los productos del proveedor | Sí |
| **Rutina de precios** (`pv_lib`) | Copia a la ficha el costo de los tres peldaños desde el primer renglón del producto en la lista. Calcula y guarda el precio con la fórmula de §2.1. Deja un renglón de bitácora por cada peldaño cuyo precio cambió | Sí, casilla por casilla y renglón por renglón |
| **Reparto** (`pv_sc_lib`) | Recorre la lista de sucursales y escribe en cada una por el puerto de la aplicación. **Si una no contesta, avisa «reintente más tarde» y sigue con las demás** | — |

Lo que se sigue de esto:
1. **El costo se decide en la lista del proveedor.** La Suite escribe la lista y deriva la ficha con la misma
   rutina. Nunca escribe la ficha sola (§2.5).
2. **Mientras convivan (D1), cualquier guardado en el Concentrador regresa en silencio lo que escribió la
   Suite.** Ese guardado manda su fila entera a las nueve y recalcula desde su propia lista. Si el Concentrador
   no tiene el valor de la Suite, gana el suyo. **La convivencia exige que la Suite escriba también en el
   Concentrador.**
3. **El reparto de hoy deja fichas a medias.** La Suite no copia eso: pregunta a todas antes de escribir (§4.4).
4. **El precio por volumen se recalcula en cada guardado.** La Suite lo recalcula igual, o el tramo se queda
   viejo.
5. **Kepler no guarda quién cambió.** Eso lo guarda la Suite.

---

## 3. Lo que existe

### 3.1 Lo que se reusa (no se construye otra vez, ley 9)

| Pieza | Dónde | Para qué aquí |
|---|---|---|
| Escribir casillas de una fila de Kepler: `FOR UPDATE`, sólo lo que cambia, «ya estaba» | `libs/platform-core/src/lib/kepler/ficha-cliente.sink.ts` (`escribirCasillasEnBase`) | **Se generaliza** a «casillas de una fila de cualquier tabla» (hoy está fija a `md.kdud`). No nace un tercer escritor |
| Reparto a cada servidor y Concentrador declarado | `kepler-servidor.ts` (`urlDeServidor`, `urlDelConcentrador`), adaptadores de cliente y teléfono | Sólo las nueve; al Concentrador no se le escribe (D29) |
| Interruptor por sucursal: nace apagado, con tope diario | `commercial.kepler_push_switch` (30 tipos hoy) | Tipo nuevo `precio_producto`; otro por ola |
| Bandeja de intentos (pendiente → escribiendo → escrito → visto en el ODS / en duda / atorado) | `commercial.customer_kepler_attempts` + `bandeja-kepler.ts` | Mismo molde |
| Libro de cambios por casilla × sucursal, con valor anterior, nuevo y motivo | `commercial.customer_field_changes` (`[ALC.7.2]`) | Molde del registro de cada cambio |
| Permisos de Kepler por columna, con su verificación | `ops/prod/kepler-grants/*.sql` + `kepler-sql-todos.js` | Archivo nuevo: la lista está en §4.16. **Hoy `kepler_push` sólo tiene `SELECT` sobre `kdii`** |
| Ensayo con ROLLBACK desde `md` y copia local de una sucursal | `ops/prod/ensayo-*` (22 paquetes), `database/scripts/*-ensayo-local.js` | Paquete `ensayo-precio-kepler` |
| Fórmula de margen de Kepler y lectura de la ficha | `precios-catalogo.ts` (`margenKepler`), `analytics.v_kepler_margin_target`, `v_kepler_unit_ladder` | Una sola fórmula en `libs/`, la misma que use la pantalla |
| Pantallas de Costos, Precios y Mantenimiento | `/compras/catalogo/*` | El editor vive ahí; Mantenimiento ya publica las divergencias |
| Propuesta de precio con captura a mano y marca «aplicada» | `commercial.price_experiments` | Precedente de R1; se estudia si es la misma pieza |
| Precedentes de diseño | ADR-126 (catálogo de conceptos desde la Suite), ADR-117 (UPDATE en sitio con el valor leído en el WHERE), anexo del Concentrador de ALC (puerta única, tres tiempos) | El ADR de esta fase se apoya en los tres |

### 3.2 Quién lee el precio o el costo (lo que puede chocar)

- **Leen `kdii` en vivo al escribir.** Un cambio a medias entre sucursales lo verían al instante:
  - el ticket de preventa (`c77`–`c92`);
  - el pedido de telemarketing;
  - la factura no fiscal, que se niega si falta `c77`;
  - la requisición (factor de caja).
- **Leen por el ODS:**
  - cotizaciones y venta en firme (ADR-083);
  - verificador de precios, catálogo de mostrador y catálogo interno;
  - etiquetas y su aviso a pantallas;
  - ⚠️ valuación del inventario, que cae a `c77` cuando falta `kdik` (toca la veda del inventario, D9);
  - comisiones de ruta vecinal (cantidad × `c77` de hoy);
  - margen y flujo del producto;
  - Mercadotecnia (el precio `0.01` marca promoción);
  - la caja local de PDV (ADR-135, copia versionada).
- **Los normalizadores de la ingesta** recalculan precio de venta, etiquetas, precio de caja, markup y costo en
  1 a 2 minutos cuando cambia `kdii` o `kdpv_prod_util`.
- ⚠️ **El factor de caja se deriva del costo** (`c78/c77`, `c79/c77`) cuando el factor capturado viene vacío.
  Si la Suite escribe un costo de peldaño inconsistente, mueve el factor de compras, traspasos y recepción.

### 3.3 Lo que hay que enmendar por escrito

- El código y los docs citan ADR-040 como «Kepler es de sólo lectura», pero ADR-040 es el de ContPAQi.
- ADR-092 dice que no abre la escritura en general.
- ADR-135 dice «los precios se siguen configurando en Kepler».

El ADR nuevo de esta fase lo dice explícito: **la Suite es la puerta; Kepler sigue siendo donde el dato vive**,
y de ahí lo copian la caja y la ingesta.

---

## 4. El diseño propuesto

1. **Sin tabla espejo del catálogo.** La Suite guarda la propuesta, la decisión y el registro por casilla ×
   sucursal. La ficha se sigue leyendo del ODS.
2. **El costo nace en la lista del proveedor, como en Kepler.** Se captura el costo de la unidad mayor y sus
   descuentos, y salen los totales por peldaño. El precio no se teclea suelto: se captura el markup, o se
   captura el precio y la Suite despeja el markup. La pantalla dice siempre si es markup o margen y si lleva
   impuestos.
3. **Un plan por cambio, en el orden de Kepler.** Cada sucursal recibe, en una transacción:
   - la lista del proveedor;
   - el proveedor de la ficha;
   - **los markups** de los tres peldaños;
   - el costo y el precio de los tres peldaños;
   - el renglón de bitácora, con motivo (`c9` = marca de la Suite y folio);
   - el precio de los tramos de volumen.

   Sólo se escriben las casillas que cambian; Kepler reescribe 45. Se rechaza un producto de promoción
   (`0.01`), una escalera corrida sin resolver, un peldaño sin unidad y un producto sin renglón en la lista.
   **Bitácora:** un renglón por peldaño **cuyo precio cambia al centavo**, sin el ruido de §2.7, con una llave
   por operación × peldaño × servidor para que un reintento no lo duplique. En R1 se verifica que ETQ, «Cambios
   de precio» y la historia lo vean igual que hoy.
4. **Nueve servidores, cada uno a su paso** (cambió el 2026-12-30, D29 y D30; antes eran diez y no se escribía si uno faltaba):
   - se escribe en las sucursales que contestan, cada una en su transacción, con `FOR UPDATE` y el valor leído en el `WHERE`;
   - la que no contesta queda pendiente y recibe en orden todo lo que le falta cuando vuelve;
   - el estado se guarda por sucursal, también el **desconocido** (se perdió la confirmación), que se relee antes de decidir;
   - Mario es el responsable de lo detenido y Edgar recibe el aviso.

   **Hecho = 9 de 9 releídos**, escritos por la Suite o que ya estaban igual. Con 8 de 9 se dice cuál falta. El detalle está en §4.16.
5. **Alarma de sobrescritura.** Si una ficha deja de tener el último valor que escribió la Suite, sin un
   cambio nuevo en la Suite, alguien la editó por otro lado. Se avisa; no se corrige solo.
6. **Emparejar la red es una acción del sistema, no un guion por fuera** (D7). La hace el escritor de R2 en sus
   primeros lotes, con relectura.
   - **El árbitro es el costo que reproduce el precio publicado, no la mayoría**: en 406 de los 419 la mayoría
     tiene el costo con IEPS, que no lo reproduce (§2.4).
   - Lo confirma Contabilidad con D10 (¿el costo de la ficha lleva IEPS?).
   - La Suite escribe sólo las casillas que difieren: en 40 de los 45 que venden, sólo el costo. Los 5 con otras
     casillas distintas se revisan casilla por casilla.
   - Junto a cada costo va el de la última compra, para que Mario lo confirme.
   - Los lotes no pasan de 50 productos, con relectura antes del siguiente.
7. **Las olas de D5, de menor a mayor riesgo.** Cada ola tiene su interruptor:
   - **Ola 1** — costo, descuentos, margen y precio, con su bitácora y el recálculo de los tramos de volumen.
     Segundo paso: **editar los tramos** («desde», «hasta» y markup de cada nivel), que Francisco pidió el
     2026-12-20. Sólo en productos cuyos tramos cumplen la fórmula y apuntan a una unidad de la ficha (§2.6).
   - **Ola 2** — los campos descriptivos de la imagen 1.
   - **Ola 3** — unidades, factores, códigos de barras, impuestos y claves del SAT, cada uno con su candado:
     - un código de barras no se repite en el catálogo;
     - una unidad o un factor no cambia si hay existencias o movimientos en esa unidad;
     - impuestos y claves del SAT llevan el visto de Contabilidad.
8. **Orden y vigencia.**
   - Hay una sola operación activa por producto, con número de secuencia.
   - La propuesta aprobada no se edita: guarda los valores que leyó (sus entradas), los que va a escribir y el
     resultado por servidor.
   - Si al escribir el valor vivo ya no es el que leyó la propuesta, se rechaza por **vencida** y pide
     reaprobación. No se recalcula sola.
   - La idempotencia va por operación × servidor. Así, un reintento tardío de A nunca pisa a B, que se aprobó
     después.
9. **Convivencia con el Concentrador, y el corte.** Conviven mientras se pilotea; pasada la prueba, el Concentrador deja de
   cambiar productos y sigue sólo la Suite (Francisco, 2026-12-20; precisado el 2026-12-30, D29).
   - **En el piloto (R1) no hay choque:** la Suite no escribe en Kepler; Mario captura en el Concentrador.
   - **La Suite no escribe en el Concentrador.** Por eso su catálogo se queda con el precio anterior, y no basta con dejar de
     capturar precios ahí: la forma de la ficha manda los markups de la fila entera y la rutina de precios recalcula desde su
     propia lista cada vez que alguien guarda, aunque sea para cambiar una descripción. Reparte lo viejo a las nueve.
   - **El corte lo hace Edgar; cómo, lo propone Francisco (D33):**

     | Forma | Qué se le quita |
     |---|---|
     | Ficha (`pv_cat_prod_pos`) | Si el producto **ya tiene precio**: no manda los tres markups, no llama a la rutina de precios ni recalcula los niveles. Todo lo demás se sigue guardando |
     | Costos del proveedor, la del Concentrador y la de sucursal | Si el producto ya tiene precio: no guarda |
     | Precio por volumen (`pv_costos2`) | No guarda. Los niveles de un producto nuevo se ponen en la Suite |
     | «Aumentar %» | No guarda |

     - **Por qué «ya tiene precio» y no «ya existe»:** las altas siguen en el Concentrador (D35), y el costo se captura después
       de crear la ficha. Con «ya existe», un alta se quedaría sin poder terminarse.
     - **Falta definir qué es «ya tiene precio» en un alta a medias.** Si el alta llegó a unas sucursales y a otra no, el bloqueo no
       puede impedir terminarla. **Recomendación:** el alta sigue abierta hasta que el producto tenga su precio en las nueve. Un
       precio en cero no cuenta como precio. Lo confirma Edgar viendo las formas, y se prueba con un alta interrumpida.
     - **También en las sucursales:** ahí corre la misma forma. En 60 días hubo 253 ajustes locales de costo (§4.10). Si sólo se
       corta el Concentrador, un guardado local también pisa lo de la Suite.
     - **Hueco hasta la R4:** IVA, IEPS, proveedor, unidades y factores cambian el precio. Sin la rutina, cambiarlos ahí
       dejaría un precio que no corresponde. **Edgar, 2026-12-30 (D33):** se bloquean también, con una condición: antes se mide
       cuántos cambian por semana y queda escrito cómo se atienden mientras llega la R4.
     - Antes de aplicarlo se prueba en una copia de Kepler: un alta completa, un cambio de descripción y un intento de cambiar
       el precio, que no debe pasar.
   - **Una forma que quedó abierta desde antes del corte** todavía puede guardar. El corte se hace con el
     Concentrador y las formas de sucursal cerrados.
   - **Antes del corte, ningún producto se queda sin salida** (D36). Las condiciones están en §4.16.
   - **Volver atrás:** primero se actualiza el catálogo del Concentrador con el de las sucursales. Si no, reparte precios viejos.
   - **NO MEDIDO:** si algún otro proceso usa el catálogo del Concentrador, que quedará desactualizado. Lo confirma Edgar.
10. **Costo de una sucursal con un solo precio (D3).** Las sucursales no tienen autonomía. Cuando Compras ajusta
    el costo de una sola sucursal por su lista o su acuerdo, **el precio de esa sucursal no se mueve**: el markup
    de esa sucursal absorbe la diferencia, y si el margen queda bajo su objetivo, se avisa a quien aprueba.
    - Hoy, en 95 de los 253 ajustes locales de costo, el precio de esa sucursal sí se movió (§2.2): eso es lo que
      deja de pasar.
    - El ajuste lleva adjunta la lista o el acuerdo que lo justifica.
    - Más adelante, el costo de una compra puntual viaja en la OC y en la recepción de la Suite (`[PQ.112]`), y
      no tiene que tocar la ficha (R5).
11. **R1 · C0: lo que guarda la Suite** (`[CPK.1.1]`, diseño del 2026-12-20, ya con el «sí» de R1). Dos tablas en
    `commercial`, sin copiar la ficha (punto 1):
    - **`product_price_changes`, el cambio.** Una fila por cambio de un producto: qué se propone (`kind`:
      costo de la lista, markup, precio, o costo de una sola sucursal con su lista o acuerdo adjunto, punto 10),
      lo que se leyó para calcularlo (`inputs`), lo que capturó quien propone (`proposed`), la versión del
      armador, el motivo, quién propuso y quién decidió. **Su contenido no se edita** (punto 8): un disparador
      rechaza cualquier cambio a esas columnas; corregir es cancelar y proponer otro.
    - **`product_price_change_fields`, el registro.** Una fila por casilla × servidor (las nueve y `SC`) × renglón
      (proveedor, tramo, peldaño de la bitácora): el valor leído, el que va a escribir el plan y, en R1, **el que
      dejó el Concentrador** y si es igual. Es el molde de `customer_field_changes` (`[ALC.7.2]`): el valor anterior
      no es uno, es el de cada base. El plan vive aquí y no en la cabecera, para que no haya dos verdades.
    - **El estado pasa por la máquina compartida** (`cambiarEstado()`, `analytics.state_machine_transitions`,
      ley 3), máquina `product_price_change`. En R1: nace `proposed`; de ahí `approved`, `rejected`, `cancelled`
      o `expired`; de `approved`, `captured` (la Suite la vio en las nueve), `expired` o `cancelled`. R2 agrega los
      estados de la escritura con su propia migración.
    - **Frenos en la base:** una sola operación activa (`proposed` o `approved`) por producto; quien propone no
      decide (escenario 24); rechazar exige nota; `captured` exige el resultado de la comparación; app_runtime
      no borra. Aislamiento por tenant con RLS forzado (ley 8).
    - Se estudió `commercial.price_experiments` (punto de §3.1): es otro acto, un experimento con ramas y semilla,
      no una propuesta con aprobación. No se reusa; su detección de «aplicada» es el precedente del testigo de R1.
    - Las dos llaves (`proponer` y `aprobar`) nacen en C2, con los endpoints que protegen.
12. **R1 · C1: el armador** (`[CPK.1.2]`, `libs/platform-core/src/lib/kepler/precio-producto.armador.ts`).
    Funciones puras: con la ficha, la lista del proveedor y los tramos de una base, y la propuesta (costo de la
    lista, markup, precio o costo de una sucursal), devuelve las casillas que cambian por servidor, o los
    motivos por los que esa base no se escribe.
    - **Aritmética de Kepler:** double, a texto con 6 decimales, y Postgres redondea la mitad lejos del cero
      (2.825 se guarda 2.83). Contra el testigo de las nueve sucursales, en TypeScript, da **las mismas cifras**:
      - precio: 19,083 peldaños no se reproducen, 404 de productos que venden, y casi todos son `AUD-DAT.47`;
      - lista: 847 de 85,987;
      - la ficha copia el primer renglón de la lista en 76,541 de 85,965;
      - tramos: 106,460 de 116,187 salen por uno de los dos caminos.
    - **Cada acto sigue la forma que reemplaza.** El markup y el precio, la de la ficha; el costo del proveedor,
      la del Concentrador, en la cadena lista → proveedor de la ficha → costo y precio → bitácora (sólo si el
      precio cambia al centavo, punto 3) → tramos. Si se le da un precio, despeja el markup de 4 decimales que lo
      da exacto, o dice que no existe.
    - **Dos desviaciones declaradas de Kepler, porque ahí Kepler se equivoca:**
      - no copia el defecto de la forma de sucursal, que deja los tramos sin impuestos;
      - si el proveedor cambiado no es el primero de la lista, cambia su renglón y no mueve los tramos. Kepler
        los recalcularía con un costo que no es el de la ficha.

      En el piloto contra el Concentrador (D6) estas dos se cuentan aparte.
    - **Costo de una sucursal (punto 10):** ni el precio ni el volumen se mueven; el markup de la ficha y el de
      cada tramo absorben la diferencia. Esto escribe el markup del tramo, cosa que las formas de Kepler no hacen
      en ese acto. Es la consecuencia de D3 tal como se leyó; **Francisco la confirmó el 2026-12-23**.
    - **Tramo a un centavo (D11, validada por Edgar el 2026-12-23):** el que difiere exactamente un centavo de la
      forma de la ficha ya no frena el producto; el plan lo recalcula como lo haría Kepler en el siguiente guardado y
      lo avisa. Contra el mismo testigo del 2026-12-20, los habilitados pasan de 34,821 a 38,624 producto × sucursal
      que venden (del 82.6 % al 91.6 %) y los frenados por un tramo de 6,156 a 2,343. En un cambio de markup se
      recalculan 5,461 tramos a un centavo: 5,460 se mueven exactamente un centavo y el otro es de una ficha
      desalineada con su lista. Con el costo de una sucursal ningún tramo cambia de precio (3,649 armados, 154
      frenados porque ningún markup conserva el precio). La prueba de no-cambio queda en 38,591 de 38,624; los 33
      restantes tienen la ficha desalineada con su lista. En 15 de esos 33 (14 antes de D11) la lista no trae costo
      para una unidad activa, y cualquier propuesta habría bajado su precio de la ficha a 0 con sólo un aviso.
    - **Unidad sin costo en la lista (Francisco, 2026-12-23):** si el primer renglón de la lista no trae costo para
      una unidad activa de la ficha, el producto frena con su motivo («la lista del proveedor no trae costo por
      caja…»): al guardar, Kepler copiaría ese 0 y el precio de la unidad, y sus tramos, quedarían en 0. Contra el
      testigo del 2026-12-20 frena justo esos 15: los habilitados quedan en 38,609, ninguna propuesta baja un precio
      a 0, y la prueba de no-cambio queda en 38,591 de 38,609; los 18 restantes son fichas desalineadas con su lista
      que sólo se avisan. Los motivos nombran las unidades sin repetir un nombre («pieza y caja»).
    - **Repetición contra el Concentrador (2026-12-24, sólo lectura):** los 102 productos que cambiaron de precio del
      21 al 24 de diciembre, leídos ese día por la API de la Suite, contra la foto del ODS del 2026-12-20. Para cada
      producto × sucursal se deduce el acto (costo de la lista, markup o precio), se le da al armador de `main` sobre la
      foto y se compara su plan, casilla por casilla de dinero, con lo que dejó el Concentrador; la bitácora no entra.
      - De 527 producto × sucursal con un acto de R1 que el armador no frena, **397 salen iguales en todo el dinero**.
      - De los otros 130: en 22 también se cambió a mano el markup de un tramo, acto que R1 no tiene; en 9, un producto
        en las nueve sucursales, Kepler no recalculó los tramos al cambiar el costo y el armador sí lo hace; y 99, de 11
        productos, difieren un centavo en un total de la lista o en un tramo, y en lo que se arrastra de ahí.
      - Esos centavos no los explica mejor otra regla de redondeo. Se probaron cinco contra la foto del 2026-12-20 y la
        del armador gana en todo: acierta el 99.5 % de los totales de la lista y el 90.3 % de los precios. La causa más
        probable es un costo tecleado con más de dos decimales, que Kepler guarda redondeado y usa entero para calcular
        totales y tramos, y que la repetición no ve.
      - Fuera de la cuenta: 216 cambiaron unidades o factores (ola 3) y 29 los frena el armador por las reglas de R1.
      - **El criterio del 100 % en dinero (§6) no se cumple con la repetición.** Se mide en el testigo (`[CPK.1.6]`),
        que conoce lo tecleado; ahí un tramo a un centavo se cuenta y se explica uno por uno.
    - **Prueba de no-cambio:** proponer lo que ya tiene la base no escribe nada. Pasa en 34,789 de 34,821
      producto × sucursal habilitados. Los 32 restantes tienen la ficha desalineada con su lista: al guardar,
      Kepler copia el costo del primer renglón y el precio se mueve. La Suite lo muestra con un aviso. Si el
      único efecto es mover tramos un centavo por el camino de cálculo, el plan sale vacío.
    - **Lo que frena** (de 42,170 producto × sucursal que venden, se habilitan 34,821, el 82.6 %):
      - un tramo que no sale de la fórmula: 6,156 (D11);
      - la promoción 0.01: 951;
      - la ficha que no reproduce su precio (D10): 212;
      - la escalera corrida: 99;
      - el producto sin lista: 7.

      Además, un renglón de la lista que no sale de su costo y sus descuentos frena el cambio de costo. Puede
      traer el tercer descuento, que el ODS no lee, y el lector de R2 lo leerá de Kepler.
    - **Pruebas:** 20 de 20 en la prueba unitaria; cuatro mutantes atrapados (redondeo binario, sin el camino del
      Concentrador, sin el freno de D10, volumen que se mueve en el costo de sucursal); tipos limpios. La corrida
      contra el testigo y sus datos quedan fuera del repo.
13. **R1 · C2: la API** (`[CPK.1.3]`, `libs/commercial/src/lib/product-price-changes/`, ruta `commercial/product-price-changes`).
    Lee del ODS la ficha, la lista y los tramos del producto en cada base y arma el plan con el armador; no copia nada.
    Las bases esperadas son los almacenes con código de dos dígitos (00 a 08). La lectura va por llave primaria: la
    ficha y los tramos tardan 0.2 ms y la lista 14 ms (medido en prod, 2026-12-21).
    - **Endpoints:**
      - el estado del producto;
      - la vista previa: el plan sin guardar y, si no se puede proponer, por qué;
      - proponer;
      - la cola, con el conteo real por estado;
      - el detalle, con el plan por base y la historia de quién, cuándo y por qué;
      - aprobar, rechazar y cancelar, por `cambiarEstado()`.
    - **Frenos:**
      - R1 sólo acepta productos homogéneos: ficha en todas las bases, la misma en todas, ninguna base frenada por el
        armador y algo que escribir. Un costo de una sola sucursal sólo mira la suya.
      - Un solo cambio activo por producto; proponer otra vez lo mismo devuelve el que ya estaba (ley 6).
      - Al aprobar se vuelve a leer Kepler: si la huella de lo leído cambió desde que se propuso, la propuesta se vence
        y no se aprueba (punto 8).
      - Quien propone no decide. Rechazar y cancelar exigen nota.
    - **D4 en la base:** un costo de la lista con su lista o factura adjunta queda aprobado por quien lo propone. La
      migración de C2 rehace el CHECK de C0 con esa única excepción. Un markup, un precio o el costo de una sola
      sucursal (que conserva el precio y mueve el margen) siguen con segunda firma.
    - **Las llaves**, repartidas por migración y fuera de los paquetes de roles:
      - `COMMERCIAL_PRICE_CHANGE_PROPONER`: `auxiliar_compras`, `compras` y `gerente_compras`;
      - `COMMERCIAL_PRICE_CHANGE_APROBAR`: `gerente_compras`, `direccion` y `jefe_marketing`.

      Las escrituras no entran por god-mode (`@SinGodMode()`), porque D4 nombra quién propone y quién aprueba.
      El rol `direccion` incluye a una jefatura de zona. Francisco confirmó el 2026-12-22 que la llave se reparte por rol, así que esa jefatura también aprueba.
    - **El motivo se limita a 80 caracteres.** `kdpv_bitacora_precios.c9`, adonde va, es `varchar(100)` en las nueve
      (`[CPK.0.2]`, medido el 2026-12-23): quedan 20 para la marca de la Suite y el folio.
    - **Pruebas:**
      - 18 puras;
      - 8 de las llaves, leídas de la metadata real del controlador;
      - 9 contra Postgres real, con el rol de la app y la negativa del otro tenant;
      - siete mutantes, todos en rojo: sin el freno de quien propone, sin vencer al aprobar, D4 apagado, sin el doble
        clic, la migración sin D4, sin el freno de lo ya aprobado y sin homogeneidad.

      Sin pantalla todavía: llega en C3 (`[CPK.1.4]`).

14. **R1 · C3: la pantalla** (`[CPK.1.4]`, diseño del 2026-12-22, antes del código). Dos pantallas, porque son dos
    preguntas, y las dos viven como pestaña «Cambios» del Catálogo de Compras, junto a Costos y Precios. La pestaña la
    ve quien tiene cualquiera de las dos llaves. «Cambios de precio» ya es el nombre de la pantalla de Etiquetas que
    muestra lo que cambió en Kepler; ésta se llama **«Cambios de costo y precio»**.
    - **Bandeja** (`/compras/catalogo/cambios`, tipo `bandeja`). Pregunta: «¿qué cambios de costo y precio esperan
      decisión?».
      1. **Ve, en orden:**
         - cuántos esperan decisión y hace cuánto espera el más antiguo;
         - la lista «Por aprobar», del más antiguo al más nuevo: folio, producto (SKU y descripción), qué cambia en
           palabras, motivo, quién lo propuso y hace cuánto. El número de casillas va en la ventana, al pie del plan.

         La fila entera abre una ventana al costado (también con flechas y Enter). Arriba de la ventana va lo que cambia
         de la ficha, en una línea por casilla: antes, después y cuánto se mueve el dinero. Debajo, el plan completo, con
         el historial de precios de Kepler plegado; la evidencia, la historia y las acciones. Lo rechazado, cancelado o
         vencido no dice «Lo que cambia» sino «Lo que se propuso». Aprobar es el botón principal; rechazar pide nota;
         cancelar queda lejos y pide nota. Al pedir la nota, el foco va a ella y el botón que confirma es rojo. A quien lo
         propuso no se le ofrece aprobar, y la cifra de arriba dice cuántos son suyos. Aprobado, el cambio dice qué hacer
         ahora: «Captúralo en el Concentrador».
      2. **No ve:**
         - lo ya decidido, que queda a un clic con su conteo (Aprobados, Rechazados, Vencidos, Cancelados);
         - nombres de tablas ni columnas de Kepler: cada casilla se dice en palabras («Precio · caja», «Tramo 2 · caja:
           precio», «Lista del proveedor: descuento 1»).
      3. **Alcance:**
         - el folio y el SKU se buscan;
         - la evidencia (PDF o imagen) se abre desde la ventana;
         - la lista se ordena por fecha y lleva su conteo real («12 de 40»). Trae hasta 200: «Por aprobar» trae los más
           antiguos (los que más esperan) y lo demás los más recientes, y si hay más lo dice;
         - el filtro queda en la dirección;
         - a 390 px, la tabla se apila y las acciones van abajo, al alcance del pulgar.
      4. **Ligas:** viene de la lista o factura del proveedor (evidencia) y va al Concentrador (R1) y, desde R2, a Kepler.
         El producto desparejado se manda a Mantenimiento.
      5. **Le toca:** sí. La historia de precios ya vive en Precios y en Etiquetas, y no se repite aquí.
    - **Captura** (`/compras/catalogo/cambios/nuevo`, tipo `captura`, abre también con `?sku=`). Pregunta: «¿cómo
      propongo el costo o el precio nuevo de este producto?».
      1. **Ve, en orden:**
         - el producto: su descripción y lo que tiene hoy, por unidad (costo, markup y precio), con qué impuestos lleva
           el precio y la edad de la lectura;
         - qué cambia: costo del proveedor, markup, precio o costo de una sucursal;
         - los campos de ese cambio, con el valor de hoy al lado;
         - el plan: las casillas que cambiarían, antes y después, y en qué sucursales («Las 9» cuando es igual en todas);
         - motivo y evidencia;
         - un botón: «Proponer cambio», o «Proponer y aprobar» cuando es un costo del proveedor con su lista adjunta
           (D4). El pie dice antes del clic si queda aprobado o por aprobar.
      2. **No ve:** lo que no decide. Si el producto no está en las nueve, no es igual en todas o ya tiene un cambio
         abierto, lo dice arriba con su liga (Mantenimiento o el cambio abierto) y no pide capturar. Si el armador frena
         la propuesta, lo dice en el plan, con las palabras del servidor, y el botón no se habilita.
      3. **Alcance:**
         - el plan lo pide la pantalla sola, medio segundo después de la última tecla, al mismo armador del servidor
           (la pantalla no calcula precios). El botón se habilita sólo con el plan de lo que se ve, y se apaga al primer
           clic;
         - el teclado es decimal en dinero y porcentaje;
         - el motivo cuenta sus 80 letras;
         - con la lista adjunta, un costo del proveedor queda aprobado al proponerlo (D4), y la pantalla lo dice antes del
           clic;
         - un campo que no es número se dice al salir de él, no con la primera tecla;
         - el renglón del historial de precios dice el motivo que se está escribiendo;
         - al proponer, la pantalla se queda: dice el folio arriba, limpia el producto y deja el motivo y el documento
           puestos, porque una lista del proveedor trae varios productos. Si el siguiente es de otro proveedor, el documento
           se quita y se dice (2026-12-28): con la lista de otro, un costo quedaba aprobado sin segunda firma;
         - lo tecleado no se pierde: salir, recargar o buscar otro producto con valores escritos pregunta antes, y cambiar
           de tipo no borra lo que se escribió en el otro.
      4. **Ligas:** el folio que nace (CPK-n) se dice arriba con «Ver el cambio», que abre la bandeja con su ventana.
      5. **Le toca:** sí; la decisión vive en la bandeja.
    - **Tres niveles:** primario = el plan y su botón; secundario = lo que tiene hoy el producto; terciario = edad de la
      lectura y la historia.
    - **Lo que pide al servidor** (va en la misma rebanada):
      - subir la evidencia al almacenamiento privado, con la pieza que ya existe, y abrirla con un enlace que caduca;
      - el nombre del proveedor del catálogo;
      - si el cambio lo propuso quien mira;
      - que los mensajes que llegan a pantalla vengan en palabras de quien la usa (regla 20): sin «R1», «ODS», «D4»,
        códigos de sucursal ni estados en inglés. Se corrigieron en el servidor, con una prueba negativa.
    - **Lo que la pantalla no resuelve:**
      - escribir en Kepler (R2);
      - reconocer el cambio capturado en el Concentrador. Al salir C3, un cambio aprobado se quedaba abierto y no dejaba
        proponer otro para ese producto hasta que alguien lo cancelaba. Un botón «ya lo capturé» no se puso, porque
        saltaría al testigo. Lo resuelve `[CPK.1.6]` (§4.15);
      - los productos que frenan D10 y D11.
15. **R1 · El testigo: lo aprobado se libera solo** (`[CPK.1.6]`, `libs/commercial/src/lib/product-price-changes/testigo-de-kepler*.ts`,
    diseño del 2026-12-23, dentro del «sí» de R1). Cada 10 minutos la Suite lee del ODS la ficha, la lista y los tramos
    de cada cambio aprobado y los compara, casilla por casilla, con el plan guardado. Se apaga con
    `ENABLE_CPK_TESTIGO=false` o `DISABLE_CRONS=true`. Antes del código hubo una crítica de Codex en sólo lectura, y sus
    nueve hallazgos quedaron aplicados.
    - **Se reconoce por lo que se teclea**: costo y descuentos de la lista (o sus totales, si sólo cambia el tercer
      descuento), markup y precio. Una sucursal está capturada cuando todo lo que se teclea quedó igual a lo aprobado.
      Si algo quedó en otro valor, es «otra». Lo calculado (tramos, totales, historial) no identifica la captura,
      porque cualquier guardado lo recalcula.
    - **Visto en Kepler** (`captured`, lo cierra el sistema, sin persona). Pasa cuando todas las sucursales están
      capturadas:
      - si lo calculado también salió igual: «igual a lo aprobado», al momento;
      - si algo salió distinto o no se pudo ver: espera a que se asiente y queda «con casillas distintas» o «con
        casillas sin dato».
    - **Vencido** (`expired`): alguna sucursal quedó con otro valor tecleado, y así se asentó. «En Kepler quedó otro
      valor…: lo aprobado ya no corresponde». El producto se libera y se propone de nuevo con lo de hoy. Capturar una
      sola de las casillas que se teclean cuenta como otro valor.
    - **Asentado** quiere decir dos cosas a la vez:
      - lleva dos horas sin cambiar lo observado;
      - cada tabla del ODS que usa el plan llegó después del último cambio.

      Las tablas del ODS llegan a destiempo: sin esperar, una captura buena se leería distinta.
    - **No cuentan** el tercer descuento y el motivo del historial:
      - el tercer descuento, porque el ODS no lo trae (la columna llega en cero). Medido el 2026-12-23: el 99.9 % de los
        renglones de lista cuadra sin él;
      - el motivo, porque lo escribe quien captura.

      La regla vive en una sola pieza del contrato (`noCuentaContraKepler`), que usan el testigo y la pantalla.
    - **El historial de precios** se lee sólo cuando algo ya se movió, porque es la consulta cara. Se toma el renglón de
      esa sucursal y unidad que deja el precio de hoy, escrito después de la propuesta.
    - **Decisiones tomadas en el código**, confirmadas por Francisco el 2026-12-23 tal como se recomendaron:
      - D-1.6.1: otro valor tecleado vence lo aprobado al asentarse, y no se lee como «visto»;
      - D-1.6.2: tecleado igual pero con algo calculado distinto se lee «visto», con casillas distintas;
      - D-1.6.3: lo capturado a medias se queda aprobado sin tope de tiempo, y la bandeja dice dónde falta;
      - D-1.6.4: el motivo del Concentrador y el tercer descuento no cuentan;
      - D-1.6.5: lo aprobado que nunca se captura no vence por ahora.
    - **Pantalla**:
      - en la bandeja, la columna «En Kepler» junto a lo aprobado (Igual · Distinto: valor · Sin dato · Falta);
      - en lo visto, cómo quedó;
      - en lo aprobado a medias, dónde está igual, distinto, sin dato o falta, con la sucursal por nombre;
      - los textos que decían «mientras no se cancele» ahora dicen que se libera solo al verse en Kepler, o si se
        cancela.
    - **Sin migración**: las casillas ya guardaban lo observado y la máquina ya tenía las dos salidas.
    - **Lo que no resuelve**:
      - escribir en Kepler (R2);
      - más de un tenant por ODS (el ODS es de un solo tenant, igual que en el servicio que ya existe).

16. **R2 · El escritor: la Suite escribe costo, markup, precio y volumen en Kepler** (`[CPK.2]`, diseño del 2026-12-24,
    **rehecho el 2026-12-30 con el «sí» de Edgar para construirlo apagado**, D28 a D32; ADR-140, firmado ese día). Francisco
    construye y prueba en local. Edgar da los permisos y hace las pruebas finales. Encender en vivo se firma aparte.
    - **Alcance.** Costo de la lista, markup, precio y niveles de volumen, en productos homogéneos: lo que se aprueba con un
      folio se escribe completo. Quedan fuera por ahora:
      - el costo de una sola sucursal, mientras el Concentrador pueda repartir la ficha; entra antes del corte;
      - el emparejamiento de D7: es un acto propio, con su árbitro, en `[CPK.2.7]`;
      - los demás campos de la ficha (R3 y R4) y el alta de productos.
    - **Destinos.** Las nueve sucursales, de la 00 a la 08. **No se escribe en el Concentrador** (D29).
    - **Cada sucursal avanza sola** (D30). Todo o nada vale *dentro* de una sucursal: su precio normal y sus niveles entran en
      la misma transacción. Entre sucursales no: la que no contesta queda pendiente y las demás siguen.
    - **Por dónde sale cada cambio.** Al aprobar queda fijo su canal. En la prueba, `suite` sólo para los productos de una lista
      de piloto, que es un dato con dueño (ley 5); los demás salen por `concentrador`, que es R1 como hoy. Con el corte (§4.9),
      todos salen por `suite`. El testigo de R1 sólo mira los de `concentrador`, al elegirlos y otra vez con el candado puesto.
    - **Un interruptor por sucursal** (`precio_producto`, D31). Apagada, su parte espera en la fila; encendida, recibe lo
      pendiente en orden. Apagar una no detiene a las demás.
    - **Estados.** Manda el de cada sucursal; el del cambio se deriva de las nueve.

      | Sucursal | Qué quiere decir | Sigue |
      |---|---|---|
      | `pending` | en la fila: apagada, sin conexión o detrás de otro cambio | se reintenta |
      | `writing` | el trabajador la tomó | `written`, `matched`, `pending`, `unknown` o `stopped` |
      | `unknown` | se perdió la respuesta al confirmar | se relee antes de decidir; nunca se da por escrita |
      | `stopped` | alguien editó la ficha ahí, o algo frena | decide una persona (D32) |
      | `written` | la escribió la Suite, comprobado y releído con una conexión nueva | — |
      | `matched` | ya estaba como se aprobó, y no se comprobó que la Suite lo escribiera | cuenta como completa; **no se regresa sola** |
      | `reverted` · `dropped` | se regresó lo escrito · se quitó de la fila sin escribirse | — |

      | El cambio | Cuándo |
      |---|---|
      | `approved` | ninguna sucursal se ha tomado |
      | `writing` | alguna se tomó y queda alguna `pending`, `writing`, `unknown` o `stopped` |
      | `written` | las nueve en `written` o `matched` |
      | `partial` | nada en espera, pero alguna `dropped` por decisión de una persona. Se pinta como diferencia, no como hecho |
      | `reverting` → `reverted` | se pidió regresar → ya no queda ninguna `written`. Si falla a la mitad, sigue en `reverting` |
      | `expired` | ninguna escrita y todas las que contestan distintas. Con una `unknown` no vence: primero se resuelve ésa |

      Mientras falte una, la pantalla dice «8 de 9» y cuál falta: nunca «hecho» ni en verde (ley 12).
    - **La fila, por sucursal y producto.** Un cambio nuevo del mismo producto se puede proponer aunque a una sucursal le falte
      el anterior. Reglas:
      - Sigue habiendo **una** propuesta por aprobar o por empezar a escribirse por producto. Lo que ya se está escribiendo no
        cuenta; el índice de hoy ya lo permite.
      - En cada sucursal se escribe por orden de aprobación. El segundo nunca se adelanta al primero.
      - **El punto de partida es lo que dejará el último cambio de la fila**, no lo que trae el ODS, y se usa desde la vista
        previa, la propuesta y la aprobación. También en las ya escritas cuyo ODS sigue atrasado. Sin esto, la Suite vería ocho
        precios nuevos y uno viejo, y rechazaría el cambio por no ser homogéneo.
      - Si el anterior queda `stopped`, los que siguen en esa sucursal esperan. **Si se descarta ahí**, el que sigue también se
        detiene, porque se calculó sobre algo que no va a existir: la misma persona decide los dos, y se guardan los dos puntos
        de partida. Nunca se recalcula en silencio.
      - Quien aprueba, regresa, descarta o resuelve toma antes **un candado por producto** en la Suite. El candado por folio de
        hoy no ordena dos folios del mismo producto. Con un cambio en `reverting` no se aprueba otro.
      - Cada cambio deja su registro en la Suite. En la bitácora de Kepler sólo hay renglón si cambió un precio normal.
    - **Cómo se escribe un cambio en una sucursal:**
      1. **Tomarlo.** Se vuelven a leer el interruptor de esa sucursal y el tope del día. Cada intento lleva número, y sólo vale
         el último.
      2. **Abrir** una transacción, con tope de espera por candado (5 s), por consulta y por sesión ociosa (15 s). Si no
         contesta, queda `pending` y las demás no esperan.
      3. **Leer en vivo con candado** la ficha, los renglones de la lista y los niveles. Se compara la huella de lo leído
         contra el punto de partida, no sólo el plan: dos estados distintos pueden dar el mismo plan. Lo que se escribe
         es **el plan aprobado de esa sucursal**: el armador decide mirando las nueve, y con una sola podría dar otra cosa. Si ya
         está como se aprobó, se guarda lo leído, se relee con otra conexión y queda `matched`. Si no coincide, `stopped`.
      4. **Guardar en la Suite, antes de confirmar**, lo que había en vivo, lo que va a quedar y el número de transacción de
         Kepler. Sin eso no se podría regresar, ni saber quién escribió, si el proceso muere después de confirmar.
      5. **Escribir** la lista, la ficha, los niveles y la bitácora, y releer dentro de la transacción. Una diferencia la suelta.
      6. **Comprobar que el intento sigue vigente**, con los candados puestos; si ya hay otro, se suelta todo.
      7. **Confirmar** y **releer con una conexión nueva.**

      La ficha de ese producto queda con candado unos instantes en esa sucursal. Leer no espera; otro guardado de la misma
      ficha, sí. Cuánto dura se mide en el ensayo.
    - **Los niveles de volumen.** Kepler borra los de la unidad y los escribe otra vez en dos pasos; si falla a la mitad, quedan
      sin niveles. La Suite corrige los que siguen, agrega los que faltan y quita los que sobran en la misma transacción, y los
      deja numerados desde 0, como Kepler. ⚠️ El ODS se entera tarde de lo que se borra (§4.17): la relectura es en vivo.
      **NO MEDIDO (M4):** si Kepler cobra igual una escala 0, 1, 2 que una 1, 2, 3. Se cierra antes del ensayo.
    - **Sin conexión.** Se reintenta cada minuto y, si sigue sin contestar, cada vez más espaciado, hasta cada 10 minutos. A los
      10 minutos avisa **una vez** a quien lleva el catálogo y a Edgar; mientras siga pendiente, se ve en la bandeja con su
      antigüedad. ⚠️ Esa sucursal cobra el precio anterior mientras tanto, y la red tiene dos precios: se declara, no se oculta.
    - **Si alguien editó la ficha** (D32). Se detiene sólo esa sucursal. Quien puede aprobar decide, con motivo: escribir lo
      aprobado sobre lo que hay ahora, o dejar lo de Kepler y quitarla de este cambio. Si **ninguna** se ha escrito y todas las
      que contestan salieron distintas, el cambio vence, como en R1.
    - **Regresar** lo pide quien puede aprobar, con motivo. Quita de la fila las pendientes y, en las escritas, pone lo guardado
      en el paso 4 sólo donde todo sigue igual a lo planeado, con su propio renglón de bitácora. Si ya se aprobó otro cambio
      después, no se regresa: se propone uno nuevo. Una `matched` no se toca: puede ser de otra persona.
    - **Si el proceso muere o se queda dormido.** A los 10 minutos otro trabajador puede recuperar la sucursal. Primero sube el
      número de intento y después toma los candados en Kepler: el intento viejo, si despierta, ve en el paso 6 que ya no vale. Si
      no obtiene los candados, queda `unknown` y no se decide nada. El tope de tiempo por sí solo no basta.
    - **Quién escribió, cuando se perdió la respuesta.** Que Kepler tenga los valores aprobados no prueba que fue la Suite: alguien
      pudo capturar lo mismo. Se compara el número de transacción guardado en el paso 4 con el que trae cada renglón. Si es el
      mismo, `written`; si los valores coinciden y el número no, `matched`; si siguen los de antes, vuelve a `pending`; si es otra
      cosa, `stopped`. **NO MEDIDO:** se prueba en una copia de Kepler, incluido el caso en que sólo se borraron niveles.
    - **Lo que se escribe, y nada más:**

      | Tabla | Casillas | Permiso para `kepler_push` |
      |---|---|---|
      | `kdpv_prov_prod` | `c4`–`c10` | `SELECT`, `UPDATE` de esas columnas |
      | `kdii` | `c8`, `c77`–`c79`, `c87`–`c92` | `UPDATE` de esas columnas (ya tiene `SELECT`) |
      | `kdpv_prod_util` | `c4`–`c7`, y renglones de nivel | `SELECT`, `INSERT`, `DELETE`, `UPDATE` de esas columnas |
      | `kdpv_bitacora_precios` | un renglón por unidad cuyo precio normal cambia al centavo | `SELECT`, `INSERT` |

      ⚠️ `DELETE` no se puede limitar por columna ni por producto. El escritor sólo borra por la llave completa (producto, unidad
      y nivel), y una prueba lo rompe a propósito. No se da de alta un renglón en la lista del proveedor: R1 tampoco lo propone.
    - **El tercer descuento** (`c7` de la lista) no viene en el ODS y aquí sí se lee en vivo. Se compara con lo último que escribió
      la Suite en esa sucursal o, si nunca lo escribió, con cero. Si es otro, esa sucursal se detiene y lo dice: escribir encima
      borraría un descuento real. Así, un descuento que puso la propia Suite no detiene el cambio siguiente.
    - **Bitácora sin duplicar.** Su llave es fecha, hora, producto y unidad: se fijan una vez por intento y sucursal, y se
      guardan. El motivo es `SUITE CPK-<folio> · <motivo>`, que cabe en los 100 de `c9`. Si la llave ya existe, sólo cuenta como
      reintento cuando el renglón coincide completo; si es de otro guardado, se toma otra hora antes de confirmar.
    - **Frenos nuevos, en los dos caminos que aprueban** (`aprobar()` y el «Proponer y aprobar» de D4) y en la vista previa:
      - un movimiento grande o un precio bajo el costo pide segunda firma aunque traiga la lista (D13). El riesgo se guarda con la
        propuesta y no se edita, y la base rechaza la autoaprobación: hoy su candado sólo pide la evidencia;
      - una unidad con factor mayor que 1 no puede quedar en el mismo precio que la menor, ni más barata: frena. El 24 de
        diciembre un producto quedó un rato así en las nueve, capturado a mano en Kepler.
    - **Alarma de sobrescritura** (`[CPK.2.4]`, antes del canario). Cada 10 minutos, durante 30 días, compara el ODS con lo
      último que escribió la Suite **en cada sucursal**; las pendientes no cuentan. Avisa y no corrige. Antes
      de avisar comprueba que el ODS ya pasó por esa sucursal después de la escritura (`limpiezaPosterior()`): un nivel recién
      borrado sigue apareciendo ahí un rato. No certifica el tercer
      descuento ni protege la venta de esos minutos: es la red, no el control. El control es el corte (§4.9).
    - **Piezas que se reusan (ley 9).** El primitivo de casillas pasa de «la ficha del cliente» a «una fila de una tabla»;
      cada tabla trae su llave, sus tipos, su auditoría y **sus destinos**, y clientes delega en él. Hoy sólo condiciona por la
      llave: el valor leído en el `WHERE` se agrega. También lo usa el teléfono del cliente en Finanzas, que compara por dígitos y
      sí escribe en el Concentrador: los dos conservan su comportamiento, con prueba. La bandeja de intentos no puede ser la
      séptima propia (`[ALC.7.16]`): nace común en `libs/`, con precios como primer uso y clientes como segundo (D15).
    - **Cómo se apaga.** Con el interruptor de cada sucursal: termina el producto en curso y se detiene ahí. Lo aprobado espera.
      Antes del corte, quien aprueba puede cancelar lo que ninguna sucursal ha tomado y capturarlo en el Concentrador (hoy también
      cancela quien propuso; con canal `suite`, ya no); después
      del corte ya no hay esa salida, y volver a él pide actualizar primero su catálogo (§4.9).
    - **NO MEDIDO:** qué pantallas toman el precio de una sola sucursal como el de la red. Con una pendiente podrían mostrar el
      anterior. Se revisan los consumidores de §3.2 en `[CPK.2.1]`.

    **Rebanadas de R2**

    | Item | Qué | Prueba que la cierra |
    |---|---|---|
    | `[CPK.2.1]` C0 | Estado por sucursal, fila, canal y lista de piloto, lo leído en vivo, bandeja común, interruptores apagados y archivo de permisos | Batería de base con su negativa |
    | `[CPK.2.2]` C1 | Primitivo generalizado, plan en vivo con niveles de volumen, clasificación, completar y regresar | Nueve bases locales; se corta el proceso en cada paso |
    | `[CPK.2.3]` C2 | Trabajador por sucursal, fila en orden, frenos en los dos caminos y API | Contra Postgres real, con un `kepler_push` que sólo tiene esos permisos y una base caída |
    | `[CPK.2.4]` | Alarma de sobrescritura | Un guardado ajeno la prende; uno propio o una pendiente, no |
    | `[CPK.2.5]` C3 | Bandeja: «8 de 9», qué falta y desde cuándo, detenida, regresar | Mirada en escritorio, Fold y celular, con el papel de quien la usa |
    | `[CPK.2.6]` C4 | Ensayo con ROLLBACK desde `md` (Edgar), simulacro con gente en copia y canario | Lo de abajo |
    | `[CPK.2.7]` | Emparejar (D7): acto propio, con el costo que reproduce el precio | Lotes de 50, releídos |

    `[CPK.2.8]`, escribir los niveles de volumen, queda dentro de `[CPK.2.1]` a `[CPK.2.6]` (D28).

    **El canario, por escalones.** Se sube sólo con cero diferencias, cero sobrescrituras y cero detenidas sin decidir. Una
    diferencia o una sobrescritura apaga los interruptores. Una sucursal pendiente por falta de conexión no cuenta (D30).

    | Escalón | Dónde | Tope por día | Cuánto |
    |---|---|---|---|
    | 1 | Una sucursal; las otras ocho, en la fila | 1, un producto sin venta en 30 días en toda la red | 1 día |
    | 2 | Las nueve, abiertas una por una | 1, con venta | 3 días |
    | 3 | Las nueve | 10, de la lista de piloto | una semana |
    | Emparejar | `[CPK.2.7]`: los productos que hoy no son iguales en las nueve (D36) | Lotes de 50, con su propia firma | hasta que no quede ninguno sin salida |
    | **Corte** | El Concentrador deja de cambiar precios (§4.9) | — | el mismo día se quita el tope (D34) |
    | 4 | Las nueve | Sin tope por día, en lotes de 50 | — |

    ⚠️ **Por qué el corte no va antes del escalón 3 ni lleva un tope después:** cambian 46 productos en un día normal, 139 en uno
    alto y 217 en el pico. Con el Concentrador cerrado y un tope de 10, los demás no tendrían dónde capturarse. Hasta el corte, los
    productos de la lista de piloto no se guardan en el Concentrador, los guarda ahí una sola persona y «Aumentar %» no se usa.

    **Condiciones para el corte** (D34 y D36):
    - **todo producto con precio se puede cambiar en la Suite, o está en una lista firmada que dice cómo se atiende.** La Suite sólo
      acepta productos iguales en las nueve; los que tienen costo distinto, o les falta la ficha o el renglón de la lista en alguna,
      se quedarían sin ningún lugar donde cambiarles el precio;
    - el costo de una sola sucursal ya se escribe desde la Suite, por la misma razón;
    - ningún cambio aprobado con canal `concentrador` sigue abierto: se captura o se cancela antes;
    - cerradas las formas del Concentrador **y las de sucursal**, porque una abierta desde antes todavía guarda;
    - medido cuántos cambios de IVA, IEPS, proveedor, unidades y factores hay por semana, y escrito cómo se atienden hasta la R4
      (condición de Edgar a D33). Si no, esas casillas no se bloquean y el corte espera.

    **Condiciones para escribir en vivo:**
    - la firma de Edgar para encender, aparte de la que ya dio para construir;
    - el ADR-140 firmado;
    - D14 cumplida, con al menos 5 cambios de volumen entre los 30 (propuesta de Francisco en la ficha que contestó Edgar);
    - la conexión de las nueve medida varios días: la 04 no respondió en tres intentos el 2026-12-30;
    - permisos aplicados, y su verificación en verde;
    - la ficha única (`[CPK.1.8]`) terminada y M4 medida;
    - ensayo en verde en las nueve y simulacro aprobado por escrito;
    - pasada la veda de la 02. Nada con migración se fusiona antes del 6 de enero de 2027, y se le avisa antes a Edgar.

17. **R1 · Precio por volumen: proponer los niveles de una unidad** (`[CPK.1.7]`, diseño del 2026-12-29, **con el «sí» de
    Edgar del mismo día (D17–D21)**; criticado en sólo lectura, §12.2). Francisco lo pidió el 2026-12-29, después de
    probar R1. D5 ya lo incluye, pero estaba en R2 (`[CPK.2.8]`). Aquí se propone adelantarlo a R1 (D17): se propone y se
    aprueba en la Suite, y se captura en Kepler como hoy.

    **Ficha**

    | | |
    |---|---|
    | Acto | Que los niveles de precio por volumen de una unidad de un producto queden aprobados en la Suite y vistos igual en Kepler |
    | Quién | Propone Compras. Aprueba uno de los cuatro de D4, nunca quien propuso. Captura quien lleva el catálogo |
    | Cuándo | Uso diario, junto con los demás cambios. En la repetición del 21 al 24 de diciembre, 22 producto × sucursal traían el markup de un nivel editado a mano (§4.12). Cuántos al día en todo el catálogo: **NO MEDIDO** (M1) |
    | Tamaño | **Grande**, como la fase: decide dinero, participan tres papeles y lo leen cotizaciones, pedidos, etiquetas, precio de caja y Precios. No escribe en Kepler. Lleva una migración chica |
    | Datos | El código de la forma de Kepler (abajo) y 105 productos leídos en prod el 24 de diciembre |
    | Heredado | El armador, la API, las dos pantallas, las llaves y el testigo de R1. No nace otra bandeja ni otra tabla |
    | Lo que no resuelve | Escribir en Kepler (R2). Qué nivel cobra cada venta, que no se puede derivar (`ERP_KEPLER.md` §2.7) |

    **Cómo lo hace Kepler hoy** (forma `pv_costos2`, «Margen de Utilidad por Cantidad de Venta», leída en la copia del
    2026-12-20):
    - Se abre desde la ficha del producto, con F10 sobre cada una de las tres unidades. Edita **una unidad a la vez**.
    - Se teclean cantidad inicial, cantidad final y porcentaje de margen. **El precio no se teclea**: sale del total de la
      lista del proveedor, el margen y los impuestos incluidos.
    - Al guardar, **borra todos los niveles de esa unidad y los escribe de nuevo, numerados desde 0**. Una escala guardada
      como 1, 2, 3 queda como 0, 1, 2. Son dos pasos separados: si falla entre uno y otro, la unidad queda sin niveles.
    - No revisa que los rangos se encimen, dejen huecos o vengan al revés.
    - **No deja renglón en la bitácora de precios**: no pide motivo, y las sucursales no reciben aviso de etiquetas.
    - En el Concentrador reparte a las nueve, como las demás formas. Si una no contesta, sigue con las otras.

    **Lo medido** (105 productos con cambio reciente, no todo el catálogo; una escala = producto × unidad × sucursal):

    | Medición | Resultado |
    |---|---|
    | Escalas de una unidad con un solo nivel | 1,527 de 1,976 |
    | Escalas numeradas 1, 2, 3, sin nivel 0 | 446, de 25 productos |
    | Entre dos niveles seguidos: un hueco · se enciman | 1 · 2 |
    | Niveles más caros que el precio de la ficha de esa unidad | 123, de 6 productos |
    | Niveles bajo el costo de la ficha | 18, de 2 productos |
    | Productos con niveles distintos entre sucursales, en unidades de la ficha | 6 de 105 |
    | Cantidades con decimales, también en kilo | 0 |

    **⚠️ Lo que se mueve en la Suite cuando cambia un nivel** (código leído el 2026-12-29):

    | Quién lo lee | Qué toma | Efecto |
    |---|---|---|
    | `analytics.product_volume_tiers` (pedidos y catálogo) | Sólo el nivel 0, y sólo si no queda bajo el costo ni más caro que la lista | Una escala 1, 2, 3 que pasa a 0, 1, 2 **empieza a publicar un precio que antes no se publicaba**. Un nivel bajo el costo se aprueba y no se publica |
    | Catálogo › Precios | Sólo el nivel 0 | Igual: aparece un precio por volumen que no se veía |
    | Cotizaciones | El rango que contiene la cantidad; el nivel sólo si se enciman | El «hasta» es un tope real |
    | Etiqueta de anaquel | El primer nivel alcanzable | Cambia la promesa de mayoreo del anaquel |
    | Precio de caja (`normalizeBoxPrice`) | El nivel de menor cantidad de la caja | Se mueve con el primer nivel de la caja |
    | `catalog.products.markup_pct` | El promedio de los markups de todos los niveles en una sucursal | Se mueve con cualquier nivel |

    Ya pasa hoy cada vez que alguien edita niveles a mano. La diferencia es que la vista previa dice, **por su nombre y con
    antes y después**, qué precio por volumen aparece, cambia o deja de publicarse. No basta un aviso general.

    **El cambio que se agrega: `kind = 'volume'`**
    - Una propuesta es de **un producto y una o varias de sus unidades**, para las nueve sucursales (D3). La unidad que no se
      toca no entra al plan.
    - Por unidad se guarda la escala completa que debe quedar, de 1 a 4 niveles: desde, hasta y markup. Quitar un nivel es
      dejarlo fuera. Quitar la escala completa no entra.
    - Se teclea **markup o precio**. Con el precio, la Suite despeja el markup de 4 decimales que lo da exacto, o dice que no
      existe, como ya hace con el precio de la ficha. Lo que se captura en Kepler es siempre el markup.
    - El último nivel guarda 999999 en «hasta», que es lo que Cotizaciones lee como «en adelante». Hoy hay además 9999, 99999
      y 9999999: se conservan si no se toca esa unidad.
    - Las unidades, el orden y los decimales se normalizan antes de guardar: repetir la misma captura en otro orden devuelve
      el cambio que ya estaba (ley 6).
    - El plan guarda la escala completa, también lo que no cambia, y numera desde 0, igual que Kepler. Las casillas son
      `kdpv_prod_util`: `c4`, `c5`, `c6` y `c7` por nivel. Un nivel que desaparece se guarda con el valor nuevo vacío y se lee «se quita».
    - **No mueve** costo, markup ni precio de la ficha, y no genera renglón de bitácora, porque Kepler no lo hace.
    - Mientras esté propuesto o aprobado, el producto queda ocupado, como con cualquier otro cambio (§4.8).
    - **Las cantidades entran a la huella.** Hoy la huella con que se vence una propuesta mira markup y precio de cada nivel,
      no «desde» ni «hasta»: si alguien los cambia en Kepler entre proponer y aprobar, no se nota. Las propuestas abiertas al
      soltar se vencen y se proponen de nuevo; hoy hay cero.

    **Frena** (no se puede proponer):
    - «desde» mayor que «hasta», niveles encimados o con hueco, cantidades con decimales o un primer nivel que empieza en 1
      (taparía el precio de lista);
    - un último nivel con tope: el último es «en adelante»;
    - markup sin número, precio en 0, o precio que ningún markup da exacto;
    - ficha distinta entre sucursales, unidades corridas, producto de promoción, precio de la ficha que no sale de su
      costo y su markup, o unidad sin costo en la lista. Son los frenos de hoy;
    - costo distinto en la lista del proveedor entre sucursales: con el mismo markup, el precio no quedaría igual en todas (D3).
      Agregado al construir `[CPK.1.7.2]`; no estaba en la ficha que validó Edgar;
    - una unidad que la ficha ya no tiene: Kepler tampoco la abre.

    **Avisa a quien propone y a quien aprueba, sin frenar** (D20):
    - un nivel bajo el costo, o más caro que el precio de la ficha de esa unidad;
    - un nivel de más cantidad con precio más alto que el anterior;
    - niveles que hoy son distintos entre sucursales: quedan iguales en las nueve;
    - una escala que cambia de numeración.

    **Un nivel que hoy no sale de su costo y su markup no frena este cambio, si está en la unidad que se edita**: es la
    manera de corregirlo. Con eso se atienden los productos que D11 dejó frenados. Si está en otra unidad, se avisa y no
    se toca.

    **El testigo** compara la escala completa de cada unidad del plan, en cada sucursal:
    - **capturada**: mismos niveles, numerados igual, con los mismos rangos y markups, sin que falte ni sobre ninguno;
    - si lo tecleado es igual y el precio salió distinto, por ejemplo porque el costo cambió antes de capturar, queda «con
      casillas distintas», como hoy, y la bandeja dice qué precio quedó;
    - **una unidad vacía o incompleta no cierra ni vence sola.** Queda «a medias» y dice qué sucursal y qué unidad, con lo que
      había, lo aprobado y lo que se ve. Se corrige volviendo a guardar esa unidad en Kepler. Cancelar en la Suite no regresa
      lo que Kepler ya borró, y la pantalla lo dice;
    - ⚠️ **lo que Kepler borra llega tarde al espejo**: lo limpia el reconciliador, cada 30 minutos y con sus propios frenos.
      Un nivel de sobra puede ser del espejo o de Kepler. Sólo se toma por real si el reconciliador terminó bien después del
      último cambio visto. Sin esa señal queda «sin dato»; las dos horas de §4.15 no bastan.

    **Lo que R1 no evita:** dos personas con la misma escala abierta en Kepler; la segunda que guarda pisa a la primera, incluso
    después de que la Suite la dio por vista. Mientras se capture a mano, captura una sola persona, con la forma recién abierta.

    **Etiquetas (D21).** La etiqueta de anaquel imprime el primer nivel, pero el aviso a sucursales sale de la bitácora y este
    cambio no la toca: hoy la tienda no se entera. Los cambios de volumen vistos en Kepler se suman a **la consulta de donde
    salen** el aviso automático y el manual. Sumarlos al aviso ya escrito no sirve: la siguiente corrida reemplaza sus conteos.
    El día del aviso es el día en que la Suite lo vio. Una sucursal sin bitácora de ese día no se salta si tiene uno de estos
    cambios.

    **Pantalla** (`/compras/catalogo/cambios/nuevo`, tipo `captura`; se agrega una opción a «Qué cambia»)

    ```
    Qué cambia:  Costo · Costo de una sucursal · Markup · Precio · [ Precio por volumen ]

    Unidad:  [ Pieza ]  Paquete   Caja            Precio de la ficha: $…  · costo: $… sin impuestos
    ┌──────────┬──────────────┬────────────┬────────────┬──────────────┐
    │ Desde    │ Hasta        │ Markup (%) │ Precio     │ Hoy          │
    │ [   3 ]  │ [   5 ]      │ [      ]   │ [      ]   │ 3 a 5 · $…   │  Quitar
    │ [   6 ]  │ en adelante  │ [      ]   │ [      ]   │ sin nivel    │  Quitar
    └──────────┴──────────────┴────────────┴────────────┴──────────────┘
    [ Agregar nivel ]                                      ⚠ El nivel 2 queda bajo el costo

    Lo que cambiaría en Kepler …   Motivo …   Documento (opcional) …            [ Proponer ]
    ```

    1. **Ve, en orden:** la escala de hoy, ya puesta en los campos; lo que cambia; los avisos; el botón.
    2. **No ve:** el número de nivel, que es interno de Kepler, ni las unidades sin cambio.
    3. **Alcance:** al teclear el markup se llena el precio, y al revés. Lo calcula el servidor, como hoy. A 390 px cada
       nivel es una tarjeta.
    4. **Rótulos:** hoy la pantalla trata toda casilla de un nivel que no es markup como dinero, y dice que los precios por
       volumen «conservan el markup de su tramo». Las cantidades y este cambio llevan su propio texto.
    5. **Ligas:** desde un producto frenado por un nivel mal puesto, «Corregir precio por volumen» abre esta opción. Desde la
       ficha de Catálogo › Precios, la misma liga con el SKU puesto.
    6. **Le toca:** sí, es el mismo acto y la misma gente.

    En la bandeja, el detalle de lo aprobado muestra la escala **como se teclea en Kepler**: unidad, cantidad inicial,
    cantidad final y porcentaje, con sus 4 decimales. **Dice que el porcentaje se vuelve a teclear en cada renglón, aunque no
    cambie:** Kepler sólo recalcula el precio al teclear el porcentaje; si se cambian sólo las cantidades, deja el precio que estaba.

    **Rebanadas**

    | Item | Qué | Prueba que la cierra |
    |---|---|---|
    | `[CPK.1.7.1]` C0 | Migración: el tipo `volume`; el valor vacío, que ya cabe, significa «se quita», y sólo cabe en un nivel de volumen (`ppcf_quita_ck`). M1 | Batería de base con su negativa: 21 de 21 en Postgres local; sin el candado de «se quita», 3 rojos |
    | `[CPK.1.7.2]` C1 | El armador de escalas: rangos, numeración, precio desde el total de la lista, y la huella con cantidades | Escenarios 43 a 51, 54 y 58 y los avisos de D20, en verde; 13 reglas rotas a propósito, 13 rojos. Contra 105 productos reales leídos el 2026-12-24: 1,379 escalas ya iguales no proponen cambio; los precios que no salen de la fórmula están en pocos productos y son los de D11 |
    | `[CPK.1.7.3]` C2 | API: proponer, vista previa con lo que se publica antes y después, y detalle; siempre con segunda firma. Lo publicado se calcula con las reglas de `analytics.product_volume_tiers` para un solo producto, y los avisos se guardan para quien aprueba | 8 casos contra Postgres real con el rol de la app; lo publicado antes y después sale igual a la vista viva; 13 reglas rotas a propósito, 13 rojos |
    | `[CPK.1.7.4]` C2 | El testigo compara la escala completa de cada unidad. Si falta un nivel aprobado queda «a medias»: ni cierra ni vence. Si sobra uno viejo, sólo lo da por real con tres pruebas: la espera, una limpieza del espejo que terminó bien y empezó después del último cambio visto, y la revisión sin error de esa sucursal en el carril que trae la tabla (`ods_live_mirror`) | Con los niveles viejos y nuevos juntos no cierra ni vence; cuando el espejo se limpia, cierra. 11 casos nuevos contra funciones puras y base real; 14 reglas rotas a propósito, 14 rojos |
    | `[CPK.1.7.5]` C3 | La opción nueva y el detalle para capturar. «Hasta» no se teclea: sale del siguiente «Desde», y el último dice «en adelante»; así no caben huecos ni niveles encimados | Mirada en escritorio, Fold y celular, claro y oscuro, con la pantalla contra el servicio real y una base local; 18 pruebas nuevas; 15 reglas rotas a propósito, 15 rojos. Falta mirarla en prod con quien propone |
    | `[CPK.1.7.6]` | El aviso a sucursales (D21). Los cambios de volumen vistos se suman a la consulta de donde salen el aviso, el envío a mano y la lista de la tienda. Cuenta lo que cambia la etiqueta: el primer nivel de la unidad, o su cantidad. Mover sólo un nivel de más arriba no avisa | Un cambio visto genera aviso y la corrida siguiente lo conserva; uno sin ver, no. Con la bitácora atrasada se avisa y se sigue declarando «sin dato». 6 casos contra Postgres real con el rol de la app; de 12 reglas rotas a propósito, 11 rojos y una que no cambia nada |
    | `[CPK.1.7.7]` C4 | Tres casos más en el simulacro de R1, con quien captura | El simulacro aprobado y un cambio real visto igual en las nueve. Los trece casos ya los corrió un robot contra una copia; falta con personas, desde el 6 de enero |

    **Fechas.** La veda del inventario de la 02 va del 29-dic al 5-ene. Con el «sí», se construye en esos días y sale a prod
    desde el 6-ene.

    **Sin medir:**

    | # | Qué | Cómo se cierra |
    |---|---|---|
    | M1 | Cuántas escalas cambian al día y cuántas son 1, 2, 3 en todo el catálogo | Una consulta de sólo lectura en prod, antes de la rebanada 1 |
    | M2 | Si el Concentrador usa esta misma forma y esta misma tecla | Una foto de quien captura |
    | M3 | Si la forma guarda el último renglón de la tabla: el código recorre uno menos de los que ve, quizá por el renglón en blanco del final | Un guardado visto en la copia de Kepler o con quien captura |
    | M4 | Si Kepler cobra distinto una escala 0, 1, 2 que una 1, 2, 3 con los mismos rangos | Ventas de productos cuya escala ya cambió de numeración |
    | M5 | Qué valor teclea la gente en Kepler para «en adelante» | La misma foto de M2 |

18. **R1 · Markup, precio y volumen en una sola ficha, con los precios sugeridos** (`[CPK.1.8]`, diseño del 2026-12-30,
    **con el «sí» de Edgar del mismo día (D22–D27)**; criticado en sólo lectura, §12.3). Francisco lo pidió al practicar R1 en la copia: el
    markup y el descuento por volumen se cambian uno tras otro, porque se rozan los límites, y hoy son dos propuestas.

    **Ficha**

    | | |
    |---|---|
    | Acto | Que el markup, el precio y los niveles por volumen de un producto queden aprobados juntos, con una firma y un folio |
    | Quién | Propone Compras. Aprueba uno de los cuatro de D4, nunca quien propuso. Captura quien lleva el catálogo |
    | Cuándo | Cada vez que se cambia un markup o un precio de venta. Uso diario |
    | Tamaño | **Grande**: decide dinero, participan tres papeles y lo leen cotizaciones, pedidos, etiquetas y precio de caja. No escribe en Kepler. Lleva migración |
    | Datos | Los precios de una sucursal de 104 productos leídos en prod el 24 de diciembre. No es todo el catálogo |
    | Heredado | Los dos armadores, la API, las dos pantallas, las llaves y los dos testigos de R1. No nace otra tabla ni otra bandeja |
    | Lo que no resuelve | Escribir en Kepler (R2) ni el costo del proveedor, que sigue aparte: lleva documento y otra regla de firma (D4) |

    **Por qué hoy son dos vueltas.** Un producto admite un solo cambio abierto (`ux_ppc_activo`, §4.8). Con «Markup» y «Precio por
    volumen» separados, el segundo espera a que el primero se apruebe, se capture y se vea en Kepler. Entre los dos, un nivel
    por volumen puede quedar más caro que el precio normal.

    **Qué sugiere la Suite.** Se teclea el markup nuevo de una unidad y el servidor calcula, en este orden:
    1. **El precio exacto** de esa unidad: costo × (1 + markup) × impuestos, como Kepler (§2.1).
    2. **Los niveles por volumen de esa unidad conservan su distancia, en puntos,** contra el markup normal (D23). Si el normal baja
       de 21 a 18, un nivel de 15 baja a 12. La distancia se mide contra el markup tecleado, no contra el que sale de redondear.
    3. **El redondeo:** cada precio, con impuestos, sube al siguiente .00 o .50 (D24). El que ya termina así no se mueve.
    4. **El tope:** si redondear sube el precio exacto más de 2 %, se deja el exacto y se dice (D24).
    5. **Que no se empaten:** cada nivel se compara, al centavo, con el precio final del anterior. Si por redondear queda igual o más
       caro, se queda con su precio exacto (D26). Si aun así no baja, porque los exactos ya eran iguales al centavo o porque el
       anterior se tecleó a mano, se avisa y decide la persona.
    6. **El markup que se captura** es el de 4 decimales que da ese precio al centavo. Si ninguno lo da, se deja el precio exacto.
       Kepler guarda el porcentaje, no el precio.

    Ejemplo inventado, costo de $40.00 sin impuestos, el markup normal pasa de 21 a 18:

    | | Hoy | Exacto | Sugerido | Markup que se captura |
    |---|---|---|---|---|
    | Precio normal | $48.40 | $47.20 | **$47.50** | 18.7500 |
    | De 3 a 9 | $46.00 | $44.80 | **$45.00** | 12.5000 |
    | De 10 en adelante | $44.80 | $43.60 | **$44.00** | 10.0000 |

    **La persona manda.** Todo se puede corregir: markup, precio, cantidades y niveles. Lo tecleado a mano no se redondea ni se
    vuelve a calcular, aunque después cambie el markup normal; queda marcado «a mano» y «Volver a lo sugerido» lo regresa. Quien
    aprueba ve cuál fue sugerido y cuál a mano.

    **La Suite sólo sugiere en la unidad que se toca.** Cambiar la pieza no propone nada para la caja: se avisa si la caja deja de
    convenir. Pero guardar la ficha en Kepler copia el costo de la lista a las tres unidades: si el de otra unidad no coincidía, su
    precio y sus niveles también se mueven. **Esos movimientos salen en la tabla como «también cambia» y se firman con el resto.**
    «Redondear precios» sugiere en todas las unidades, partiendo de su markup de hoy.

    **La regla es un dato (ley 5).** Vive en `commercial.pricing_settings`, donde `redondeo_modo` está vacío a propósito, a la
    espera de Dirección. El modo `50` que ya existe **no sirve**: va al .00 o .50 más cercano y puede bajar el precio. Se agrega
    uno que sólo sube, y el tope en su propia columna. **Vacía, la Suite calcula los niveles pero no redondea:** así se apaga.

    **Lo medido** (476 precios, contando niveles; la regla aplicada a los precios de hoy):

    | Medición | Resultado |
    |---|---|
    | Ya terminan en .00 o .50 | 21 |
    | Existe un markup de 4 decimales que da el precio redondeado exacto | Los 476 |
    | Cuánto sube un precio | La mitad, 0.07 % o menos; 9 de cada 10, 1.21 % o menos |
    | Pasan del tope de 2 % y se quedan como están | 27; ninguno vale más de $25 |
    | Pares de niveles seguidos que quedarían empatados con el tope, sin el paso 5 | 3 de 262; otros 8 ya hoy no bajan |
    | Los mismos pares con la regla completa, moviendo el markup −3, −1, 0 y +2 puntos | Ningún empate nuevo |
    | Productos donde la caja, por pieza, no es más barata que el último nivel suelto | 21 de 96 ya hoy; la regla agrega 1 |

    **El cambio que se agrega: `kind = 'price_sheet'`**
    - Un producto, una o varias de sus unidades, para las nueve sucursales (D3). Por unidad: markup normal y, si tiene, la escala
      completa de niveles, con las mismas reglas de §4.17.
    - **Reemplaza a «Markup», «Precio» y «Precio por volumen»** en la pantalla. La API deja de aceptar propuestas nuevas de esos
      tres. Las que estén abiertas siguen su camino: se aprueban, se rechazan, se cancelan y el testigo las cierra. Lo cerrado se
      sigue leyendo igual, y las ligas de hoy a «Precio por volumen» abren la ficha única.
    - Sirve también para cambiar una sola cosa: sólo el precio, sólo los niveles, o un producto sin niveles.
    - El plan es uno solo. No se pegan los dos armadores: se arma el estado final de cada servidor y de ahí sale **una sola casilla
      por campo**. Si no, el precio de un nivel saldría dos veces, con dos valores. Distingue tres clases de unidad: la que se
      edita, la que Kepler mueve de paso y la que no cambia.
    - Siempre lleva segunda firma, aunque traiga documento (D4, D19).
    - La vista previa entrega una huella de Kepler, de la regla usada y de la versión del cálculo. Proponer la exige y aprobar la
      vuelve a revisar: **si algo de eso cambió, vence.** Se guardan por separado lo tecleado, lo sugerido y lo elegido. Un
      cambio de regla posterior no toca lo ya aprobado.

    **Frena:** lo mismo que §4.12 y §4.17. Un nivel que hoy no sale de su fórmula no frena si está en una unidad que se edita; en
    otra unidad sí, porque Kepler lo movería al guardar la ficha (D11).

    **Avisa, sin frenar** (D20), a quien propone y a quien aprueba:
    - los avisos de §4.17: bajo el costo, más caro que el normal, más caro con más cantidad;
    - la caja, por pieza, deja de ser más barata que el último nivel suelto. Dice si ya era así;
    - el markup baja y aun así el precio sube por el redondeo, o al revés;
    - un precio que no termina en .00 ni .50, con su motivo: tope, empate, sin markup exacto o a mano;
    - qué precio por volumen se publica antes y después, comparado contra el precio normal **nuevo**. Hoy la vista previa usa el
      mismo normal en los dos lados y diría que un nivel no se publica cuando sí.

    **Cómo se captura en Kepler.** Son dos pantallas: la ficha y, por cada unidad con niveles, la de volumen. La Suite da una sola
    lista, en este orden: niveles de las unidades que bajan, ficha, niveles de las que suben. Cada paso dice en cuántas sucursales
    ya se vio, y pide no seguir hasta que estén las nueve. ⚠️ **Baja el riesgo de cobrar un nivel más caro que el normal a media
    captura; no lo elimina:** si una sucursal no contesta el primer paso y sí el segundo, ahí queda más caro hasta que se vuelve a
    guardar. La Suite lo marca. Sólo se evita del todo cuando la Suite escriba (R2).

    **El testigo** da un solo veredicto; no se suman los dos de hoy, porque uno puede vencer lo que el otro ve a medias. Por sucursal:

    | Lo que se ve | Qué hace |
    |---|---|
    | Todo lo que se teclea quedó como se aprobó, en las nueve | Cierra. Si un precio calculado salió distinto, cierra «con casillas distintas», como hoy |
    | Una parte sí y otra sigue como antes | «A medias»: dice cuál falta y dónde. Ni cierra ni vence |
    | Otro valor en lo que se teclea, ya asentado, y nada a medias | Vence, como hoy |
    | Otro valor en una sucursal y a medias en otra | Manda «a medias», y muestra el valor ajeno. Una persona completa o cancela |
    | Una parte que no cambiaba | No cuenta como captura, y tampoco se espera |
    | Niveles que Kepler recalculó con su markup de antes | No cuentan como captura |
    | El espejo no ha llegado | «Sin dato» |

    Lo que lleva más de un día a medias se marca en la bandeja. Cancelar conserva lo que se vio y dice que Kepler no se regresa; la
    propuesta siguiente parte de lo que Kepler tiene. El testigo revisa primero lo que lleva más tiempo sin revisarse, para que lo
    detenido no tape a lo nuevo.

    **Etiquetas.** El precio normal ya avisa por la bitácora. El de volumen se suma como en D21, también desde este tipo y también en
    las unidades que Kepler movió de paso, que hoy no traen su cantidad y se perderían. En un mismo día, el producto se cuenta una
    vez; si las dos capturas caen en días distintos, son dos avisos.

    **El redondeo se pierde cuando cambia el costo.** Kepler conserva el porcentaje y recalcula: el precio vuelve a terminar en
    cualquier centavo. Por eso el producto aparece en «Precios por redondear» cuando su costo nuevo ya se vio en Kepler (D27). Es una
    lista que se deriva, no una propuesta guardada: no aparta el producto, no se duplica y desaparece sola. Al abrirla, la ficha ya
    trae lo sugerido; quien la propone es una persona.

    **El motor de margen (D25).** Hoy sugiere precios terminados en .99. Debe usar la misma regla: dos sugerencias distintas para el
    mismo producto se contradicen. Se toca lo que lee `d1_candidato_99` y su alza, los textos de la pantalla y la prueba comparativa
    de .99, que tiene celdas asignadas y ningún precio aplicado. **Es una fase de Edgar: se acuerda con él y va en su propia entrega.**
    El cálculo del motor vive en vistas de la base, no en su servicio: se cambian ahí, sin quitar los modos que usa la prueba. La regla
    queda escrita en el servidor y en la base; una prueba exige que las dos den lo mismo, con impuestos, el tope justo y la regla vacía.

    **Pantalla** (`/compras/catalogo/cambios/nuevo`, tipo `captura`)

    ```
    Qué cambia:  Costo · Costo de una sucursal · [ Markup y precios ]

    Producto …                                                   [ Redondear precios ]
    ┌──────────────────────┬───────────┬───────────┬──────────────┬────────────────────┐
    │ Pieza · costo $40.00 │ Hoy       │ Markup    │ Precio nuevo │                    │
    │ Normal               │ $48.40    │ [ 18.75 ] │ [  47.50 ]   │ sugerido           │
    │ De [ 3 ] a 9         │ $46.00    │ [ 12.50 ] │ [  45.00 ]   │ sugerido           │
    │ De [ 10 ] en adelante│ $44.80    │ [  9.00 ] │ [  43.60 ]   │ a mano · Volver    │
    ├──────────────────────┼───────────┼───────────┼──────────────┼────────────────────┤
    │ Caja de 24           │ …         │ [      ]  │ [      ]     │ $… por pieza       │
    └──────────────────────┴───────────┴───────────┴──────────────┴────────────────────┘
    Tecleaste 18 %. Con el precio en .50 queda en 18.75 %.
    ⚠ La caja sale a $… por pieza: más cara que comprar 10 sueltas.
    Motivo …   Documento (opcional) …                                   [ Proponer ]
    ```

    1. **Ve, en orden:** cada unidad con su precio normal y sus niveles juntos; hoy contra nuevo; los avisos; el botón.
    2. **No ve:** el número de nivel ni las casillas de Kepler. El detalle completo queda a un clic.
    3. **Alcance:** el markup tecleado no desaparece cuando el redondeo lo mueve: se dice. A 390 px cada renglón es una tarjeta.
    4. **Quien aprueba ve esta misma tabla,** con los avisos arriba, y no una lista de casillas. En la práctica se aprobaron 14
       propuestas en 18 segundos, y algunas traían un error puesto a propósito: la segunda firma sola no los detiene.
    5. **Ligas:** desde Catálogo › Precios y desde un costo nuevo ya capturado, con el producto puesto.
    6. **Le toca:** sí. Es el mismo acto y la misma gente; se quitan dos opciones.

    **Rebanadas** (una entrega cada una, en este orden)

    | Item | Qué | Prueba que la cierra |
    |---|---|---|
    | `[CPK.1.8.1]` C0 | Migración: el tipo `price_sheet`, el modo de redondeo que sólo sube (`50_arriba`) y su tope, que es obligatorio. Nace vacío. Arregla además un defecto: el historial de `commercial.pricing_settings` pide una llave `id` que la tabla no tenía, y cambiar cualquiera de sus reglas fallaba | 37 de 37 en Postgres local; 7 reglas rotas a propósito, 7 rojos. Las de `[CPK.1.1]` y `[CPK.1.7.1]`, iguales |
    | `[CPK.1.8.2]` C1 | La sugerencia (pasos 1 a 6) y el plan único | Escenarios 59 a 67, 73 y 74; contra los 104 productos, sin cambio tecleado no propone nada |
    | `[CPK.1.8.3]` C2 | API: vista previa, propuesta y detalle. Los tres tipos viejos se cierran con la pantalla (`[CPK.1.8.5]`), no antes: la de hoy los usa | Escenarios 68, 69 y 75 contra Postgres real con el rol de la app |
    | `[CPK.1.8.4]` C2 | El testigo de las dos partes y el aviso a sucursales | Escenarios 70 a 72, 76 y 77 |
    | `[CPK.1.8.5]` C3 | La ficha única, la vista de quien aprueba y la lista para capturar | Mirada en escritorio, Fold y celular, claro y oscuro |
    | `[CPK.1.8.6]` C4 | El simulacro con esta ficha, en lugar de las tres opciones. El de R1 que falta con personas espera a esta versión | Aprobado por quien propone, quien aprueba y quien captura |
    | `[CPK.1.8.7]` | El motor de margen con la misma regla (D25) | La pantalla del motor y la ficha sugieren lo mismo para el mismo producto |
    | `[CPK.1.8.8]` | La ficha lista después de un costo nuevo (D27) | Un costo visto en Kepler pone el producto en la lista una vez; al redondearlo, sale |

    Las pruebas de hoy que proponen «Markup», «Precio» o «Precio por volumen» cambian con `[CPK.1.8.5]`, cuando se cierren esos tipos
    (Francisco dio permiso el 2026-12-30). Nada sale a prod durante la veda del inventario de la 02 (29-dic al 5-ene).

    **Lo que quedó fijo al construir `[CPK.1.8.2]`** (2026-12-30; funciones puras, todavía sin API ni pantalla):

    - Las distancias salen de la escala que tienen más sucursales, y queda una sola para todas; si alguna era distinta, se avisa.
    - Con el markup de hoy también se guarda la ficha si su costo no es el de la lista: el precio iba a cambiar de todos modos.
    - Una ficha que repite la unidad con dos markups se corrige aquí tecleando el que debe quedar. «Redondear» no elige por la persona.
    - Un nivel que hoy tiene el rango al revés, un hueco o un tope al final frena hasta corregir sus cantidades en la misma ficha.
    - Contra los 105 productos del 24-dic: sin cambio tecleado, ninguna casilla; al redondear, 97 pasan y 8 frenan con su motivo. De
      432 precios sugeridos, 403 terminan en .00 o .50, 22 se quedan exactos por el tope y 7 por empate.

    **Y al construir `[CPK.1.8.3]`** (2026-12-30; API, todavía sin pantalla):

    - Al vencer se dice qué cambió: la regla de redondeo o Kepler. Repetir la misma propuesta devuelve la que ya estaba, aunque su
      huella ya sea vieja.
    - En un nivel puesto a mano se guarda también el precio que la Suite sugería, para que quien aprueba vea los dos.
    - El testigo no compara ni cierra estas fichas hasta `[CPK.1.8.4]`. **Por eso no se ofrece en pantalla antes de esa parte.**
    - Si la regla guardada tiene un modo que la ficha no usa, lo dice y no calcula.

    **Y al construir `[CPK.1.8.4]`** (2026-12-30; servidor, todavía sin pantalla):

    - Se espera sólo la captura que cambia algo que se teclea. Si los niveles conservan cantidad y markup, guardar la ficha ya les
      pone su precio: no se pide volver a capturarlos.
    - Una sucursal donde sólo cambia un precio que Kepler recalcula no detiene el cierre; al cerrar se compara.
    - El detalle dice, por captura y por sucursal: visto, falta, incompleto, otro valor o sin dato. Sale de lo que el testigo guardó,
      así que sigue ahí si se cancela a la mitad. También marca dónde un nivel quedó más caro que el precio normal.
    - La bandeja recibe desde cuándo hay algo capturado sin cerrar. La marca de «más de un día» la pinta `[CPK.1.8.5]`.
    - Una corrida que se topa (500 cambios) sigue donde quedó. Esa marca vive en la memoria del proceso: al reiniciarse, empieza otra
      vez por el más antiguo. No pide columna nueva.
    - A la tienda, de una unidad movida de paso se le avisa sólo si cambió su primer nivel, que es el que lleva la etiqueta.

    **Y al construir `[CPK.1.8.5]`** (2026-12-30; la pantalla):

    - «Qué cambia» queda en tres: costo del proveedor, costo de una sucursal, y markup y precios. Las ligas viejas a precio por volumen
      abren la ficha. Desde aquí la API rechaza propuestas nuevas de los tres tipos sueltos; los cambios que ya existen se siguen
      leyendo, aprobando y capturando.
    - Mientras se escribe se ve lo tecleado; al salir del campo, lo que queda con el redondeo, y una línea dice qué se tecleó.
      Vaciar un campo es pedir lo que sugiera la Suite.
    - Una sugerencia que deja el precio y el markup de hoy dice «Como hoy», no «Sugerido».
    - Dejar sin ningún nivel una unidad que hoy los tiene no se propone desde aquí: siempre queda uno.
    - Si Kepler o la regla cambiaron mientras se capturaba, la pantalla vuelve a pedir los precios y conserva lo tecleado.
    - Los encabezados dicen los impuestos de ese producto (con IVA, con IEPS, con impuestos o sin impuestos), no una base fija.
    - Quien aprueba ve los avisos primero y la misma tabla en compacto, hoy junto a nuevo; las casillas de Kepler, a un clic.
    - Quien captura ve los pasos en orden, con el porcentaje de cuatro decimales, y cuándo esperar antes del siguiente.
    - ⚠️ El redondeo sigue apagado: mientras Edgar no encienda la regla, la ficha calcula sin redondear y lo dice.

    **Y al ensayarla, `[CPK.1.8.6]`** (2026-12-30; simulacro con robot, falta con personas):

    - Trece casos con el servicio y la pantalla de verdad en una base de ensayo, y los valores esperados calculados aparte. Salen los
      trece; con cinco hechos mal a propósito, salen mal esos cinco. El Concentrador de ensayo explica para qué sirve y no imita a Kepler.
    - El robot halló cuatro defectos de la pantalla, ya corregidos:
      si Kepler cambiaba mientras se capturaba, la columna «Hoy» se quedaba con el valor viejo;
      un cambio de ficha única no avisaba que se había capturado otro precio;
      el aviso de «sale más cara» se repetía por sucursal, y ahora se dice una vez para todas;
      los pasos de la captura no salían numerados.
    - ⚠️ Por mirar con quien captura: si es llevadero esperar a que cada paso llegue a las sucursales antes del siguiente.

    **Sin medir:**

    | # | Qué | Cómo se cierra |
    |---|---|---|
    | M6 | Cuánto margen agrega .00/.50 con el tope de 2 %, y cuánto contra .99 | **Medido** el 2026-12-30 en prod, sólo lectura; la cifra no va en este repo, que es público. Con el mismo tope, .99 da más porque sube más los precios, no porque se pruebe que vende mejor. Es un máximo: supone la misma venta y toda a precio de pieza |
    | M7 | Si el cliente compra menos cuando sube el precio | No se deduce de la consulta. Se compara la venta antes y después en lo que se cambie |
    | M8 | Cuántas veces al mes un costo nuevo borra el redondeo | Otra consulta de sólo lectura, sobre la bitácora de precios |
    | M9 | Si guardar la ficha en Kepler con la pantalla de volumen abierta pisa algo | Con quien captura, en la copia |

19. **R1 · Que comprar suelto no salga más barato que por caja** (`[CPK.1.9]`, diseño del 2026-12-31, **con el «sí» de
    Edgar del mismo día (D37–D40)**; criticado en sólo lectura, §12.5). Francisco lo pidió al ensayar la ficha única: Kepler no tiene ese freno, y la
    Suite hoy lo avisa y deja seguir (D20).

    **Ficha**

    | | |
    |---|---|
    | Acto | Que ningún precio salga aprobado con la unidad menor más barata que la mayor |
    | Quién | Propone Compras; aprueba uno de los cuatro de D4. Los mismos de la ficha única |
    | Cuándo | En cada propuesta de markup, precio o volumen |
    | Tamaño | **Mediano**: decide dinero y cambia una decisión firmada (D20), pero no escribe en Kepler ni abre pantalla de captura. Lleva una migración |
    | Datos | La misma muestra de §4.18, sucursal 01, precios del 24 de diciembre. No es todo el catálogo |
    | Heredado | El armador ya calcula el estado final y ya compara las unidades; el aviso se vuelve freno. No se duplica en la pantalla ni en la lista |
    | Lo que no resuelve | Quien cambie el precio directo en Kepler no pasa por aquí. Se encuentra con la lista de cruzados (`[CPK.1.9.5]`) |

    **La regla.** Entre dos unidades seguidas del mismo producto, el mejor precio de la menor, normal o por volumen, queda al menos
    **0.5 %** arriba del precio normal de la mayor llevado a la menor. Con impuestos y en cada sucursal.
    - Cuentan todos los niveles, también el que empieza en más piezas de las que trae la caja. Un precio en $0 es un dato que falta:
      no cuenta, y se avisa. Dos lugares con la misma unidad son una sola.
    - El porcentaje se aplica antes de redondear, y el mínimo se lleva al centavo de arriba.
    - Si las sucursales no traen el mismo precio en la unidad mayor, manda el mínimo más alto, y se dice cuál sucursal lo pone.

    **Qué hace la ficha**
    1. **Lo sugerido se corrige solo.** Se resuelve de la unidad mayor a la menor, porque corregir el paquete puede mover el mínimo de
       la pieza. Sube la menor; la mayor no baja (D39).
    2. **Hasta dónde sube:** al mínimo y de ahí al siguiente .00 o .50. El tope de 2 % de D24 se mide desde el mínimo: si se pasa,
       queda el mínimo exacto. Si así alcanza al nivel anterior, se intenta con el mínimo exacto. Con el redondeo apagado, el exacto.
    3. **El mínimo gana a la distancia entre niveles** (D23): el nivel corregido la pierde, y la ficha lo dice.
    4. **El precio tiene que poderse capturar:** se busca el primero, del mínimo hacia arriba, que dé un markup de 4 decimales.
    5. **Lo tecleado a mano no se cambia.** Frena, dice el mínimo y da un botón: «Poner $54.00».
    6. **Si son varios niveles bajo el mínimo, suben todos** (D41, `[CPK.1.9.7]`): el de más cantidad al mínimo y cada uno arriba del que le
       sigue, debajo del último que ya cumplía. Redondeados; si no caben, queda exacto primero el de más cantidad (D26).
       **Si no cabe,** porque alcanza al precio normal, frena y nombra las salidas: subir el
       normal, quitar un nivel o bajar la caja. Nunca queda un freno sin salida.
    7. **Un producto que ya venía cruzado** se corrige cuando alguien propone algo en su ficha, aunque sólo toque la caja. La unidad
       que se corrige aparece en la tabla y se firma con el resto. Abrir la ficha sin tocar nada no propone nada.

    **Dónde se exige.** En el servidor, al proponer y otra vez al aprobar, sobre el estado final de las nueve. El mínimo entra a la
    huella: si cambia la regla, la vista previa y lo que está por aprobar vencen, como hoy con el redondeo. Lo ya aprobado se queda como
    se firmó y el testigo lo compara contra eso, no contra la regla de hoy.

    **El costo no se frena** (el del proveedor ni el de una sucursal): el costo ya cambió. Si deja precios cruzados, el aviso lo dice, y
    cuando ese costo se ve en Kepler se ofrece «Revisar precios».

    **La regla es un dato (ley 5).** Una columna en `commercial.pricing_settings`, con historial, mayor que 0 y hasta 100. **Vacía =
    apagada**, y entonces todo sigue como hoy. El cero no se acepta. Nace vacía y se enciende después del ensayo.

    **Ejemplo inventado,** caja de 8 en $400.00, o $50.00 por paquete:

    | | Hoy | Mínimo | Sugerido |
    |---|---|---|---|
    | Paquete, precio normal | $54.00 | | **$54.00** |
    | Paquete, de 3 en adelante | $48.50 | $50.25 | **$50.50** |

    **Pantalla** (la misma ficha, `/compras/catalogo/cambios/nuevo`; no nace otra)

    ```
    Paquete
      Normal              $54.00   [ 40.00 ]   [ 54.00 ]
      De [ 3 ] a más      $48.50   [ 30.93 ]   [ 50.50 ]   Corregido: la caja sale a $50.00 por paquete

    Si se tecleó a mano:
      De [ 3 ] a más      $48.50   [ 25.74 ]   [ 48.50 ]   ⛔ Más barato que por caja. Mínimo $50.25   [ Poner $50.50 ]
                                                                              [ Proponer ] apagado, con el motivo al lado
    ```

    1. **Ve, en orden:** el precio que frena, por qué y con qué se arregla, en su mismo renglón.
    2. **No ve:** el 0.5 % ni la fórmula; quedan en la ayuda. El aviso de hoy al pie desaparece cuando ya hay freno.
    3. **Alcance:** un clic lo corrige. A 390 px el motivo va debajo del precio.
    4. **Ligas:** se llega desde el catálogo, un costo visto en Kepler o la lista de cruzados.
    5. **Le toca:** sí; es donde se decide el precio.
    6. **Quién sigue:** quien aprueba ve qué se corrigió. Ya no puede aprobar un cruzado.
    7. **Qué puede salir distinto:** que no quepa, y entonces nombra las salidas; que Kepler cambie, y se vuelve a calcular.
    8. **Qué número mejora:** los productos cruzados, contados con la lista.

    **Lo medido** (96 productos con dos unidades o más, comparando la menor con la mayor):

    | Medición | Resultado |
    |---|---|
    | Ya cumplen | 59 |
    | Ya cruzados: suelto cuesta igual o menos que por caja | 21 |
    | La caja conviene, pero por menos de 0.5 % | 16 |
    | De esos 37, los que se corrigen sin alcanzar al normal ni a otro nivel | 37 |
    | Con más de un nivel bajo el mínimo | 1: hay que juntar o quitar niveles |
    | Con un nivel que empieza en más piezas de las que trae la caja | 3 |
    | Cuánto sube el nivel | La mitad, 0.86 % o menos; uno, 10 % |

    **Rebanadas**

    | Item | Qué | Cómo se sabe que está |
    |---|---|---|
    | `[CPK.1.9.1]` C0 | Migración: el mínimo, con su rango y su historial. Nace vacío | Se prueba contra Postgres local, con su prueba negativa |
    | `[CPK.1.9.2]` C1 | El cálculo: mínimo, corrección en cadena, salidas | Escenarios 97 a 106 y la muestra real, sin un cruzado sugerido |
    | `[CPK.1.9.3]` C2 | El freno al proponer y al aprobar, y la huella | Escenarios 107 a 109 contra Postgres real con el rol de la app |
    | `[CPK.1.9.4]` C3 | La ficha y la vista de quien aprueba | Mirada en escritorio, Fold y celular, claro y oscuro |
    | `[CPK.1.9.5]` C3 | La lista de cruzados, leída de Kepler por el ODS, con sucursal y hora de lectura; cada uno abre su ficha. Va junto con «Precios por redondear» (`[CPK.1.8.8]`): una lista con dos motivos, no dos listas | Uno corregido sale de la lista; con el espejo atrasado, lo dice |
    | `[CPK.1.9.6]` C4 | El ensayo que falta, ya con el freno y con las capturas | Los trece casos con quien propone, aprueba y captura |
    | `[CPK.1.9.7]` C1 | Varios niveles bajo el mínimo: los acomoda todos (D41) | Escenarios 100 y 110, y los 8 de la muestra sin un empate |

    **Sin medir:** el catálogo completo y las otras ocho sucursales; si el cliente compra menos suelto cuando sube ese nivel; si el orden
    de captura cruza precios unos minutos (se prueba paso por paso en `[CPK.1.9.3]`).

---

## 5. Decisiones

Primero las propone Francisco; Edgar valida, negocia o impone después. **Propuestas de Francisco: 2026-12-20.**

| # | Decisión | Propuesta de Francisco | Lo que implica (frena o se firma) | Edgar |
|---|---|---|---|---|
| **D1** | ¿La Suite es la única puerta? | Mientras se pilotea, conviven la Suite y el Concentrador; terminando las pruebas, sólo la Suite. Lo confirmó después: con el banderazo, el Concentrador deja esa función | En el piloto (R1) la Suite no escribe, así que no hay choque. Para el banderazo hay que quitar de las formas del Concentrador los markups, la rutina de precios y la lista del proveedor, o que la Suite escriba también ahí hasta quitarlos (necesita D8). Si no, cualquier guardado de una ficha en el Concentrador regresa lo de la Suite en las nueve (§4.9) | ✅ Validada, 2026-12-20 |
| **D2** | ¿Dónde escribe la Suite? | Directo en las 9 sucursales | Más el Concentrador como décimo servidor, si sus formas no se cambian antes del banderazo (§4.9) | ✅ Validada, 2026-12-20. Sin el Concentrador desde D29 |
| **D3** | ¿Un precio para toda la red o uno por sucursal? | Un precio para toda la red. Las sucursales no tienen autonomía: mandan lista o acuerdo a Compras, que ajusta el costo | El costo sí puede ser de una sucursal; el precio no. Un ajuste local de costo deja el precio y mueve el markup de esa sucursal (§4.10). Hoy, en 95 de 253 ajustes locales en 60 días, el precio de esa sucursal se movió. Lo medido no parece un acuerdo de compra: 159 de 234 son quitarle el IEPS al costo (D10) | ✅ Validada, 2026-12-20 |
| **D4** | ¿Quién propone y quién aprueba? | Propone Compras; Mario es el encargado de tener el catálogo al día, y no todos los cambios pasan por él. Pueden aprobar: Jefe de Compras, Director Comercial, Director General y Jefe de Mercadotecnia; basta uno | Dos llaves, `proponer` y `aprobar`, que se reparten en prod antes de entregar (ley 8). Mario ve la cola de lo pendiente. **Propuesta para cuidar la rapidez sin perder el segundo par de ojos sobre el dinero:** un cambio de costo con la lista o la factura del proveedor adjunta, que conserva el markup, lo aplica Compras sin segunda firma (2 de cada 3 eventos en 60 días son de costo). Un cambio de markup o de precio lo aprueba uno de los cuatro, nunca quien lo propuso | ✅ Validada, 2026-12-20 |
| **D5** | ¿Qué escribe la Suite? | Todo lo que hoy se modifica en la ficha (imagen 1) y en los costos del proveedor (imagen 2). También los tramos de precio por volumen | Toda la ficha menos el alta, por olas (§4.7). Los tramos, en el segundo paso de la ola 1. ⚠️ Unidades y factores reinterpretan el kárdex (`ERP_KEPLER.md` §3); impuestos y claves del SAT son fiscales; un código de barras repetido cobra otro producto | ✅ Validada, 2026-12-20 |
| **D6** | ¿Cuándo entra en vigor? | Al aprobar, «entre más pronto mejor»: la Suite puede dar más fiabilidad que Kepler (confirmado) | Igual que hoy: 3 de cada 4 cambios caen con la tienda abierta. El aviso de etiquetas sale igual. En R1, aprobar no pone nada en vigor: entra en vigor cuando Mario captura en el Concentrador. D6 rige desde R2 | ✅ Validada, 2026-12-20 |
| **D7** | ¿Qué se hace con las fichas desparejadas? | Se emparejan con escritura directa antes de empezar las pruebas contra el Concentrador | 419 costos distintos, todos con mayoría clara. **45 venden.** Lista del proveedor: 57 pares; volumen: 741 (§2.4). ⚠️ Emparejar es escribir en Kepler vivo, así que va por una acción del sistema (§4.6). Francisco lo confirmó el 2026-12-20: empareja la Suite, no el Concentrador. **Recomendación:** se empareja en los primeros lotes del escritor (R2), después de su ensayo, en lotes de 50 con relectura. **El árbitro es el costo que reproduce el precio, no la mayoría:** en 406 de los 419 la diferencia es justo el IEPS, y la mayoría tiene el costo con IEPS, que no reproduce el precio en ninguna de sus 2,633 fichas (`AUD-DAT.47`, D10). Los 45 que venden los confirma Mario con el costo de la última compra al lado, y los 5 que tienen otras casillas distintas, casilla por casilla (§4.6). Su condición, «antes de las pruebas contra el Concentrador», se cumple así: R1 compara sólo productos con la misma ficha en las nueve, y cada producto emparejado entra a la comparación | ✅ Validada, 2026-12-20, cuando la recomendación todavía decía «la mayoría»; el cambio de árbitro va a la vista en la tarjeta |
| **D8** | ¿Acceso al Concentrador? | Ya lo tiene Edgar | No está en el ODS. Falta que Edgar entregue dirección, puerto y un usuario para la Suite: lectura para el testigo de R1 y escritura por columnas para la convivencia (D1) | ✅ Validada, 2026-12-20. Desde D29 ya no hace falta para escribir |
| **D9** | ¿Fecha? | Empezar hoy y tenerlo listo antes del 31 de diciembre | ⚠️ **Completo no cabe, y se firma.** (1) Es GRANDE: sin código antes del «sí» de Edgar, y con crítica previa del plan. (2) La veda del inventario de la 02 empieza el **29-dic**: ensayo el 4-ene, inventario el 5-ene, y ese día no sale nada de ningún módulo. Además, la valuación usa el costo de la ficha cuando falta el promedio. (3) 24-25 y 31-1 son festivos. (4) Escribir en vivo exige ensayo y simulacro con gente. **Propuesta: al 31-dic, R1 en uso con productos homogéneos; el ensayo local del escritor, si da el tiempo; el 6-ene, la primera fecha posible para escribir en vivo, con condiciones** (§6.1) | ⚠️ Validó la propuesta de Francisco, «todo antes del 31», no la recomendación. **Por confirmar:** escribir costos en la 02 desde el 29-dic entra al alcance de su inventario (regla 10), y escribir en vivo sin ensayo choca con la ley 6. Una validación no autoriza saltar la veda |
| **D10** | ¿El costo de la ficha lleva IEPS? | El costo va sin IEPS (en la tarjeta, 2026-12-20). Lo confirma con Contabilidad | **Recomendación: no, el costo va sin impuestos**, como lo supone la fórmula de Kepler. En 406 productos, las fichas con el costo sin IEPS reproducen su precio (1,021 de 1,021) y las que lo llevan dentro no (0 de 2,633). Decide el árbitro de D7, qué casillas emparejar y cómo la Suite valida un costo antes de escribirlo (ley 2). Quién hace hoy los ajustes entre 1.08 se pregunta con N5 | ✅ Validada, 2026-12-20 |
| **D11** | ¿Qué hace la Suite con un tramo de volumen que no sale de la fórmula? (§2.6) | Como se recomienda: el centavo se recalcula; los demás se quedan frenados y se le listan a Mario (2026-12-23) | **Recomendación:** (1) el que difiere **un centavo** se recalcula. Kepler ya lo haría en el siguiente guardado de la ficha, y eso habilita **3,813** de los 6,156 producto × sucursal frenados. (2) El más caro, el más barato, el que difiere justo un impuesto y el que está en 0 se quedan frenados. Se le listan a Mario para que los alinee en el segundo paso de la ola 1 (edición de tramos), porque pueden ser precios por volumen puestos a mano. Kepler los reescribiría en silencio; la Suite no | ✅ Validada, 2026-12-23. En el armador el mismo día (§4.12) |
| **D12** | ¿Cómo se convive con el Concentrador mientras escribe la Suite? (§4.9, §4.16) | Como se recomienda (2026-12-24) | Escribir también ahí no basta: una pantalla abierta desde antes, o «Aumentar %», regresa el precio viejo a las nueve. **Recomendación:** (1) sin dirección del Concentrador no se escribe; (2) hasta 10 por día, una sola persona guarda productos en el Concentrador, siempre con la ficha recién abierta, y «Aumentar %» no se usa; (3) para subir de 10, quien mantiene las formas de Kepler les quita costo, markup y precio | Validada el 2026-12-29; **reemplazada por D29** el 2026-12-30 |
| **D13** | ¿Cuándo pide segunda firma un costo que trae su lista? (matiza D4) | Como se recomienda (2026-12-24) | Con R2, «Proponer y aprobar» llega solo a nueve cajas. **Recomendación:** cuando un costo o un precio se mueve más de **20 %**, o el precio queda bajo el costo. Medido en los cambios del 21 al 24 de diciembre que R1 cubre: 7 de 67 productos pasan de 20 % y 11 de 67 pasan de 15 %. El porcentaje es un dato con dueño y vigencia (ley 5), no un número en el código | **Validada** el 2026-12-29, sin nota |
| **D14** | ¿Cuántos cambios reales de R1 bastan para pasar a R2? | Como se recomienda (2026-12-24) | El 100 % en dinero (§6) no decía sobre cuántos, y hoy van cero. **Recomendación:** 30 productos, con al menos 5 de markup o de precio, y toda diferencia explicada. La mediana es de 46 al día, así que cabe en una jornada | **Validada** el 2026-12-29, sin nota |
| **D15** | ¿La bandeja de intentos nace común? (`[ALC.7.16]`) | Como se recomienda (2026-12-24) | **Recomendación:** sí, en `libs/`, con precios como primer uso y clientes como segundo. Las de Finanzas no se tocan. Va en el ADR de esta fase | **Validada** el 2026-12-29, sin nota |
| **D16** | Si un cambio queda a medias, ¿quién decide? | Como se recomienda (2026-12-24) | **Recomendación:** completar es automático; regresar lo pide quien puede aprobar, con motivo; una base que alguien más editó la revisa quien lleva el catálogo, el mismo día | **Validada** el 2026-12-29, sin nota |
| **D17** | ¿Se adelanta a R1 la edición del precio por volumen? (§4.17) | Pedido el 2026-12-29; aceptó que se prepare la ficha | D5 ya la incluye; cambia **cuándo**. **Recomendación:** sí, sin escribir en Kepler. Así deja quién, cuándo y por qué, que hoy no quedan en ningún lado, y se pueden corregir los productos que D11 dejó frenados. La escritura sigue en `[CPK.2.8]` | **Validada** el 2026-12-29, sin nota |
| **D18** | ¿Se cambian también las cantidades, o sólo markup y precio? | Aceptada el 2026-12-29, como se recomienda | **Recomendación:** también las cantidades y el número de niveles, de 1 a 4. Kepler las captura en la misma pantalla y no revisa huecos ni encimados; la Suite sí | **Validada** el 2026-12-29, sin nota |
| **D19** | ¿Quién aprueba un cambio de volumen? | Aceptada el 2026-12-29, como se recomienda | **Recomendación:** siempre segunda firma de uno de los cuatro, aunque traiga documento. Es markup, y D4 dice que el markup lo aprueba alguien más | **Validada** el 2026-12-29, sin nota |
| **D20** | ¿Un nivel bajo el costo, o más caro que la ficha, frena o avisa? | Aceptada el 2026-12-29, como se recomienda | **Recomendación:** avisa, y quien aprueba lo ve arriba. Hoy existen los dos casos y puede haber razón comercial | **Validada** el 2026-12-29, sin nota |
| **D21** | ¿Se avisa a las sucursales cuando cambia un precio por volumen? | Aceptada el 2026-12-29, como se recomienda | Kepler no deja rastro de estos cambios, así que hoy no se avisa. **Recomendación:** sí, en el mismo aviso de cambios de precio, cuando la Suite lo ve en Kepler | **Validada** el 2026-12-29, sin nota |
| **D22** | ¿Markup, precio y volumen en una sola ficha? (§4.18) | Pedido y aceptado el 2026-12-30 | Una propuesta, una firma y un folio. Reemplaza tres opciones de la pantalla. El costo del proveedor sigue aparte. **Es el «sí» para construir `[CPK.1.8]`** | **Validada** el 2026-12-30, sin nota |
| **D23** | Al cambiar el markup, ¿qué pasa con los niveles por volumen? | Aceptada el 2026-12-30, como se recomienda | **Recomendación:** cada nivel conserva su distancia, en puntos, contra el markup normal, siempre y no sólo cuando se enciman. Se puede corregir a mano | **Validada** el 2026-12-30, sin nota |
| **D24** | ¿Los precios se redondean? | Pedido el 2026-12-30; el tope, aceptado como se recomienda | Siempre hacia arriba, a .00 o .50, en pieza y en caja, con impuestos. **Recomendación:** si sube más de 2 %, se deja el precio exacto. Es una política de precios: la firma Dirección, y vive como dato con dueño | **Validada** el 2026-12-30, sin nota |
| **D25** | ¿El motor de margen cambia de .99 a .00/.50? | Aceptada el 2026-12-30, como se recomienda | Si no cambia, la Suite sugiere dos precios para el mismo producto. Cierra la prueba comparativa de .99, que no tiene precios aplicados. Toca una fase de Edgar | **Validada** el 2026-12-30, sin nota |
| **D26** | Si dos niveles quedan con el mismo precio por el redondeo, ¿qué se hace? | Aceptada el 2026-12-30, como se recomienda | **Recomendación:** el de más cantidad se queda con su precio exacto. Si aun así no baja, avisa y decide la persona | **Validada** el 2026-12-30, sin nota |
| **D27** | Cuando cambia el costo se pierde el redondeo, ¿qué se hace? | Aceptada el 2026-12-30, como se recomienda | **Recomendación:** el producto aparece en una lista, «Precios por redondear», y la ficha abre con lo sugerido para que una persona la proponga. Va al final (`[CPK.1.8.8]`) | **Validada** el 2026-12-30, sin nota |

### 5.1 Confirmaciones de Francisco (2026-12-20, segunda vuelta)

| Pregunta | Respuesta | Queda abierto |
|---|---|---|
| D6: ¿al aprobar? | Sí, entre más pronto mejor | — |
| D4: ¿basta uno de los cuatro? ¿Mario aprueba lo suyo? | Sí; Mario tiene el encargo de tener el catálogo al día, y no todos los cambios pasan por él | Si Mario puede aplicar sin segunda firma: se propone que sí en cambios de costo con su lista adjunta y que no en markup o precio (D4). Lo valida Edgar |
| D5: ¿la Suite edita los tramos de volumen? | Sí | — |
| D7: ¿árbitro? | Con el banderazo, el Concentrador deja esa función y sigue sólo la Suite | El árbitro se propone: el costo que reproduce el precio, no la mayoría, que en 406 de 419 tiene el IEPS dentro (D10). Mario confirma los 45 que venden |
| N5: ¿quién cambia el costo de una sola sucursal? | Las sucursales no tienen autonomía: mandan lista o acuerdo a Compras, que ajusta el costo antes de la entrada | La entrada pegada al ajuste no se ve en la mayoría de los datos (§2.8): 5 ejemplos con Mario |

### 5.2 Decisiones de R2 (2026-12-30)

Francisco las propuso en una ficha aparte y Edgar contestó ahí mismo, el mismo día.

| # | Decisión | Cómo quedó | Estado |
|---|---|---|---|
| **D28** | ¿El volumen se escribe junto con los demás precios? | Sí: costo, markup, precio y niveles, desde la primera entrega. Edgar autoriza construirlo apagado. Reemplaza el orden de `[CPK.2.8]` | ✅ Edgar, 2026-12-30 |
| **D29** | ¿La Suite escribe en el Concentrador? | No, sólo en las nueve sucursales. Pasadas las pruebas, Edgar le quita esa función: primero costo, markup, precio y volumen; lo demás, conforme salga cada etapa. **Reemplaza D12**, y D8 ya no hace falta para escribir | ✅ Edgar, 2026-12-30 |
| **D30** | ¿Qué pasa si una sucursal no contesta? | Sólo ella queda pendiente; se reintenta hasta escribirle todo, en orden. Las demás no se detienen. **Reemplaza** «si una no contesta, no se escribe en ninguna» | ✅ Edgar, 2026-12-30 |
| **D31** | ¿Un interruptor para todas o uno por sucursal? | Uno por sucursal, y la primera prueba final en una sola (Edgar). Se prueba con un producto sin venta y el cambio queda en la fila de las otras ocho (Francisco) | ✅ Edgar lo primero; Francisco lo segundo |
| **D32** | ¿Y si alguien editó la ficha en una sucursal? | Se detiene sólo ésa y decide una persona (D16). Las demás siguen | Propuesta de Edgar; aceptada por Francisco el 2026-12-30 |
| **D33** | ¿Cómo se deshabilita el Concentrador? | Como en §4.9: lo que ya tiene precio no se cambia ahí; las altas siguen | ✅ Edgar, 2026-12-30, también en las formas de sucursal. **Condición para IVA, IEPS, proveedor, unidades y factores:** se bloquean sólo si antes se mide cuántos cambian por semana y queda escrito cómo se atienden hasta la R4 |
| **D34** | ¿Cuándo se corta? | Al terminar el escalón 3 y el emparejamiento (D36), y ese mismo día se quita el tope. Cortar antes dejaría sin dónde capturar a la mayoría de los cambios del día (§4.16) | ✅ Edgar, 2026-12-30, como lo propuso Francisco |
| **D35** | ¿R3, R4 y el alta de productos? | R3 y R4: sí, hasta dejarlas listas para pruebas, después de los precios, y cada una cierra antes su ficha. Alta: después; primero la regla de la clave, un alta probada en una copia y su propio ADR. Mientras, siguen en el Concentrador | ✅ Edgar, 2026-12-30 |
| **D36** | ¿Y los productos que hoy no son iguales en las nueve? | Emparejarlos antes del corte. La Suite sólo acepta productos iguales; si se corta antes, ésos no se podrían cambiar en ningún lado. Lo encontró la crítica del plan (§12.4) | ✅ Edgar, 2026-12-30, como lo propuso Francisco |

Francisco decidió además, para esas etapas: la clave nueva se mide con las altas de 90 días y la confirma Compras; el mínimo, el
reorden y el máximo los manda Reabastecimiento y en la ficha sólo se corrigen a mano; una baja es marcar el producto obsoleto, sin
borrarlo.

---

### 5.3 Decisiones del freno entre unidades (2026-12-31)

| # | Decisión | Propuesta de Francisco | Lo que implica | Edgar |
|---|---|---|---|---|
| **D37** | Si comprar suelto sale más barato que por caja, ¿frena o avisa? (§4.19) | Frena. Aceptada el 2026-12-31 | **Cambia D20 en este caso.** Lo demás de D20 sigue avisando. **Es el «sí» para construir `[CPK.1.9]`** | **Validada** el 2026-12-31, sin nota |
| **D38** | ¿Cuánto más barata debe salir la unidad mayor? | 0.5 % como mínimo. Aceptada el 2026-12-31 | Es política de precios: la firma Dirección y vive como dato con dueño | **Validada** el 2026-12-31, sin nota |
| **D39** | ¿Qué precio se corrige? | Sube la unidad menor; la mayor no baja. Aceptada el 2026-12-31 | Suben precios por volumen sueltos. El mínimo gana a la distancia entre niveles de D23 | **Validada** el 2026-12-31, sin nota |
| **D40** | ¿Se permiten excepciones por razón comercial? | No por ahora. Aceptada el 2026-12-31 | Una promoción de pieza suelta por debajo de la caja no se podría proponer desde la Suite. Si aparece un caso real, se decide con él | **Validada** el 2026-12-31, sin nota |
| **D41** | Si varios precios por volumen quedan bajo el mínimo, ¿la Suite los acomoda todos? | Sí. Aceptada el 2026-12-31 | **Amplía D39**, que sólo corregía uno. En la muestra de 96, hoy le pasa a 1; con la caja 5 puntos arriba, a 8, y en los 8 caben | **Validada** el 2026-12-31, sin nota |

## 6. Rebanadas

| R | Qué | Quién lo usa primero | Escribe en Kepler |
|---|---|---|---|
| **R0** | `[CPK.0.1]` decodificar las formas — **hecho** (§2.9). `[CPK.0.2]` desde `md`: disparadores, llaves, tipos y longitudes en vivo de las cuatro tablas — **hecho** en las nueve, 2026-12-23 (§2.8, N2). `[CPK.0.3]` el Concentrador: dirección y usuario (D8, Edgar). `[CPK.0.4]` de dónde salen los cambios de una sola sucursal (N5) | Edgar, Francisco con Compras | No |
| **R1** | Tablas de propuesta, aprobación y registro, con las dos llaves (C0). El armador del plan (C1) en `libs/`, que reproduce la rutina de precios de Kepler (lista → ficha → precio → bitácora → volumen), probado contra los cambios reales de 60 días. API (C2) y pantalla (C3). Mario propone en la Suite, aprueba uno de los cuatro y **captura en el Concentrador como hoy**. La Suite reconoce el cambio cuando aparece en las nueve y lo compara casilla por casilla: **el Concentrador es el testigo del armador** (`[CPK.1.6]`). En diciembre sólo entran productos **homogéneos**: un solo proveedor, escalera válida, tramos de volumen que cumplen la fórmula y la misma ficha en las nueve. Medido el 2026-12-20: son 6,399 de 9,632, y cubren **1,172 de los 1,352 productos (87 %)** que cambiaron de precio en 30 días. La historia de la Suite fotografía la ficha, no la lista del proveedor, así que el paso lista → ficha se prueba contra los cambios en vivo de R1 y no contra los 60 días. Antes de que lo use Mario, simulacro de R1 en una copia | Mario y quien aprueba | No |
| **R2** | Escritor de la ola 1 directo en las 9: costo, markup, precio y volumen (§4.16). Primitivo generalizado, permisos por columna, interruptor `precio_producto` por sucursal, fila por sucursal, ensayo con ROLLBACK desde `md` y simulacro con gente en copia. Después, el canario: una sucursal, las nueve, 10 por día, el emparejamiento (D7: primero los sin venta, después los 45 confirmados por Mario) en lotes de 50, el **corte** del Concentrador (§4.9) y sin tope | Compras (Mario) | **Sí** |
| **R3** | Ola 2: campos descriptivos de la imagen 1 | Mario | Sí |
| **R4** | Ola 3: unidades, factores, códigos de barras, impuestos y claves del SAT, con sus candados (§4.7) | Mario, con visto de Contabilidad | Sí |
| **R5** | Cerrar la puerta vieja: se quita la edición de la ficha en las formas del Concentrador, si no se hizo antes del banderazo, y se deja de escribir en él. Se propone el costo nuevo desde la factura o la OC (`[RE.93]`, y el «avisa a precios» de `[PQ.157]`, que no se construyó), y el costo de una compra puntual viaja en la OC y la recepción (§4.10) | Mario | Sí |

**Criterio para pasar de R1 a R2:** en las casillas de **dinero** (costo, markup, precio, lista del proveedor,
bitácora y volumen), el **100 %** del plan es igual a lo que escribió el Concentrador. Toda diferencia se
explica y corrige el armador antes de seguir: un 1 % de error sistemático en dinero no se acepta. En las demás
casillas, el 99 %, con lo distinto explicado uno por uno. Los productos desparejados se cuentan aparte hasta que
se emparejen (D7).

### 6.1 Plan con fechas (propuesta; la fija Edgar)

| Fecha | Qué | Escribe en Kepler |
|---|---|---|
| Dom 20-dic | Investigación, formas decodificadas, ficha con las propuestas de Francisco | No |
| Lun 21-dic | Crítica del plan en sólo lectura y tarjeta de decisiones a Edgar. Edgar firma o ajusta D1–D9. Edgar entrega el Concentrador (D8) y corre `[CPK.0.2]` desde `md` | No |
| Mar 22 – Mié 23 | R1 C0–C1: tablas, llaves y armador probado contra la historia de la ficha. Mario revisa los 5 ejemplos de ajuste local (N5) | No |
| Sáb 26 – Lun 28 | R1 C2–C3: API y pantalla. Simulacro de R1 en copia y a prod el lunes 28, antes de la veda | No |
| 29-dic – 5-ene | Veda del inventario de la 02. R1 en uso real con productos homogéneos. R2 se construye y, si da el tiempo, se ensaya su transacción en una copia. El 5-ene no sale nada a prod | No |
| **Jue 31-dic** | **Compromiso:** Mario propone y se aprueba en la Suite, comparado contra su captura en el Concentrador. **Si da el tiempo:** el ensayo local de la transacción del escritor | No |
| Enero | Recuperación entre los nueve servidores, simulacro con gente del escritor, los 5 desparejados con otras casillas y los 374 sin venta | No |
| Desde el 6-ene, la primera fecha posible | R2: canario por escalones y corte del Concentrador (§4.16). Requiere el 100 % de R1 en dinero, la recuperación probada y el simulacro aprobado | **Sí** |
| Después | R3 y R4. R5 cuando terminen las pruebas (D1) | Sí |

---

## 7. Pruebas y simulación

| # | Escenario | Respuesta |
|---|---|---|
| 1 | Una sucursal no contesta **antes** de escribir | Ella queda pendiente; las demás se escriben (D30). Control: todas contestan → 9 de 9 |
| 2 | Alguien cambia el producto en Kepler entre la lectura y la escritura | El `WHERE` con el valor leído no encuentra la fila: esa sucursal se detiene y avisa |
| 3 | El Concentrador sobrescribe después | Alarma de sobrescritura. Después del corte no puede (§4.9) |
| 4 | Doble clic, o reintento tras un tiempo agotado | No duplica: llave de idempotencia y «ya estaba» |
| 5 | Dos propuestas aprobadas del mismo producto | La segunda se recalcula sobre el valor vivo |
| 6 | Escalera corrida (`c83` vacío), producto de una unidad, granel (`500`/`KG`/`BTO`) | Plan correcto o rechazo con motivo |
| 7 | IVA e IEPS incluidos (negativos) y sin incluir (positivos) | Fórmula de §2.1. Control: reproducir todas las fichas que cumplen (todas las que venden) y explicar una por una las 1,094 que no |
| 8 | Redondeo: 2 decimales en la ficha, 4 en la bitácora | Igual a Kepler al centavo |
| 9 | Código de promoción (`0.01`, línea 341) | Frena |
| 10 | Producto descontinuado («*», sin venta) | Avisa |
| 11 | Ficha con costo distinto entre sucursales | Muestra de dónde parte cada sucursal y pide confirmar (D7) |
| 12 | El ODS no trae de vuelta el cambio | Relectura en vivo; queda «escrito, sin ver en el ODS» hasta la pasada nocturna |
| 13 | Costo de peldaño que movería el factor derivado | Frena si el factor resultante no es el capturado |
| 14 | Una caja cobra mientras se escribe | No cubre; igual que hoy con el Concentrador. Se declara |
| 15 | La caja local de PDV con su copia versionada | Sigue leyendo de Kepler y declara su edad (ADR-135) |
| 16 | Producto con dos proveedores en la lista | El plan usa el mismo renglón que Kepler (el primero por clave) y lo avisa |
| 17 | «Aumentar %» a todos los productos de un proveedor | Un plan en lote, a la escala del pico |
| 18 | Lote de emparejamiento | Mismo escritor. Control: los 9 iguales en la relectura |
| 19 | Código de barras que ya usa otro producto (ola 3) | Frena |
| 20 | Cambio de IVA, IEPS o clave del SAT (ola 3) | Pide el visto de Contabilidad antes de aprobar |
| 21 | Caída después de confirmar la 1.ª o la 8.ª sucursal; confirmación perdida; reinicio del escritor a la mitad | Estado por sucursal; la dudosa se relee antes de reintentar; las escritas no se tocan (§4.16) |
| 22 | Falta sólo una sucursal | Dice «8 de 9» y cuál; no es «hecho» hasta 9 de 9 |
| 23 | Reintento tardío de A después de que se aprobó B | Rechazado por vencido (§4.8) |
| 24 | Dos aprobadores a la vez; quien propone intenta aprobar | Cuenta una sola aprobación; la autoaprobación se niega |
| 25 | Forma vieja abierta en el Concentrador que guarda después; «Aumentar %» desde Kepler a la vez | Alarma de sobrescritura, y la regla de exclusividad lo prohíbe (§4.9) |
| 26 | Cambio sólo de markup; descuentos encadenados; proveedor nuevo; producto sin lista; primer proveedor distinto del de la ficha | Plan correcto o rechazo con motivo |
| 27 | Bitácora: cambio menor a un centavo; varios peldaños a la vez; reintento | Renglón sólo si cambia el centavo, uno por peldaño, sin duplicar; ETQ, filtros e historia lo ven |
| 28 | Volumen: unidad huérfana; tramo que no cumple la fórmula; límites de tramo | El huérfano no se toca; el que no cumple frena el producto (§2.6); los límites no se mueven |
| 29 | R1: dos cambios manuales entre dos ingestas; captura equivocada; coincidencia casual con una propuesta pendiente | La comparación los separa y lo declara; no marca «aplicada» por coincidencia |
| 30 | Se apaga el interruptor de una sucursal a mitad de un lote | Termina el producto en curso ahí y se detiene; las demás siguen |
| 31 | Otro tenant | No ve ni escribe nada del primero (ley 8) |
| 32 | Costo con el IEPS dentro (no reproduce el precio) | Frena con motivo y lo manda a revisión (D10, `AUD-DAT.47`) |
| 33 | El proceso muere después de confirmar una sucursal | Se recupera releyéndola; completa con lo guardado antes de confirmar (§4.16) |
| 34 | Un intento viejo despierta cuando otro ya recupera | No confirma: su sesión ya se soltó. Control: con la sesión viva, el nuevo no obtiene el candado y no decide |
| 35 | Se pierde la respuesta de una confirmación | «Sin respuesta» hasta releer; nunca se da por escrito |
| 36 | Regresar se corta a la mitad | Sigue regresando, no completando; el producto no se libera |
| 37 | Otro proveedor de la lista cambió, pero el plan sale igual | Se detiene esa sucursal, o vence si pasó en todas y ninguna se escribió: se compara la huella, no sólo el plan |
| 38 | Tercer descuento con valor en Kepler | Esa sucursal se detiene y lo dice. Control: en cero, sigue |
| 39 | Se apaga una sucursal con aprobados en espera | Ahí esperan en orden y no cambian de canal; las demás se escriben |
| 40 | «Proponer y aprobar» con un movimiento mayor al tope de D13 | Queda propuesto, espera segunda firma. Control: bajo el tope, se aprueba |
| 41 | La caja queda en el mismo precio que el paquete, con factor mayor que 1 | Frena. Control: dos unidades con factor 1 y el mismo precio pasan |
| 42 | La llave de la bitácora ya la ocupa otro guardado | Toma otra hora; nunca adopta un renglón ajeno |
| 43 | Volumen: niveles encimados, con hueco o al revés | Frena y dice entre cuáles. Control: 3–5, 6–9, 10 en adelante pasa |
| 44 | Volumen: el primer nivel empieza en 1, o el último trae tope | Frena |
| 45 | Volumen: precio que ningún markup de 4 decimales da exacto | Frena y lo dice. Control: el precio de hoy da un markup válido |
| 46 | Volumen: escala guardada 1, 2, 3 | El plan la deja 0, 1, 2, marca el 3 como «se quita» y avisa |
| 47 | Volumen: se quita un nivel | «Se quita» en las nueve; los demás se renumeran |
| 48 | Volumen: el nivel que se edita hoy no sale de su costo y su markup | No frena. Control: con un cambio de costo, ese mismo producto sí frena |
| 49 | Volumen: niveles distintos entre sucursales | Cada una guarda su valor anterior; el nuevo es igual en las nueve |
| 50 | Volumen: proponer lo que ya está | «No cambia nada»; no se guarda |
| 51 | Volumen: alguien edita la escala en Kepler entre proponer y aprobar | Vence. Control: sin cambio, se aprueba |
| 52 | Volumen: el espejo trae niveles viejos y nuevos a la vez | No cierra ni vence; al asentarse, «visto» |
| 53 | Volumen: quien propone intenta aprobar, con documento adjunto | Se niega: siempre va segunda firma |
| 54 | Volumen: ficha con la unidad repetida (paquete, paquete y caja) | Una sola escala por unidad; se ofrece una vez |
| 55 | Volumen: una sucursal queda sin niveles porque el guardado de Kepler se cortó | «A medias», con sucursal y unidad; no cierra ni vence |
| 56 | Volumen: el nivel de sobra sigue en el espejo y el reconciliador no ha terminado | «Sin dato», no «otro valor». Control: con el reconciliador al día, sí es otro valor |
| 57 | Volumen: el aviso automático corre dos veces el mismo día | Conserva el cambio de volumen en las dos |
| 58 | Volumen: la misma propuesta repetida con las unidades en otro orden | «Ya estaba»; no se duplica ni da conflicto |
| 59 | Ficha única: el markup normal baja 3 puntos y hay dos niveles | Los dos bajan 3 puntos; los tres precios terminan en .00 o .50 |
| 60 | Ficha única: el precio exacto ya termina en .50 | No se mueve |
| 61 | Ficha única: redondear sube más de 2 % | Se deja el exacto y dice por qué. Control: con 2 % justo, redondea |
| 62 | Ficha única: dos niveles quedarían con el mismo precio | El de más cantidad conserva su exacto, más bajo |
| 63 | Ficha única: un nivel corregido a mano y después cambia el markup normal | Ese nivel no se mueve; los demás sí |
| 64 | Ficha única: se cambia la pieza y la caja deja de convenir | Avisa, sin mover la caja. Si ya era así, lo dice |
| 65 | Ficha única: el markup baja un poco y el redondeo sube el precio | Avisa que el precio sube |
| 66 | Ficha única: la regla de redondeo está vacía | Calcula los niveles y deja los precios exactos |
| 67 | Ficha única: un nivel que no sale de su fórmula, en la unidad que se edita y en otra | En la que se edita, se corrige; en otra, frena |
| 68 | Ficha única: cambia la regla de redondeo entre proponer y aprobar | Vence. Control: sin cambio, se aprueba |
| 69 | Ficha única: la misma propuesta dos veces, con las unidades en otro orden | «Ya estaba»; un solo folio |
| 70 | Ficha única: se captura la ficha y no los niveles, o al revés | «A medias», con lo que falta; no cierra ni vence |
| 71 | Ficha única: entre las dos capturas, Kepler recalcula los niveles viejos | No cuenta como captura ni como otro valor |
| 72 | Ficha única: cambian el precio normal y el primer nivel | La tienda recibe un aviso y el producto se cuenta una vez |
| 73 | Ficha única: dos niveles con el mismo precio exacto al centavo, o un nivel a mano más barato que el siguiente | Avisa; no inventa un precio |
| 74 | Ficha única: se edita la pieza y el costo de la caja en la ficha no es el de la lista | La caja sale como «también cambia», con su precio y sus niveles, y se firma |
| 75 | Ficha única: la regla o Kepler cambian entre la vista previa y proponer | No se propone; se vuelve a calcular y se muestra |
| 76 | Ficha única: una sucursal no recibe los niveles y sí la ficha | «A medias», y marca que ahí el nivel quedó más caro que el normal |
| 77 | Ficha única: sólo cambian los niveles, o el producto no tiene niveles | Cierra sin esperar la parte que no cambiaba |
| 78 | R2: se aprueba B mientras a una sucursal le falta A | Las otras ocho reciben B; en la pendiente entran A y luego B. Cada uno queda en el registro de la Suite; en la bitácora de Kepler, sólo si cambió un precio normal |
| 79 | R2: en la pendiente alguien editó la ficha mientras no había conexión | Se detiene al volver; A y B esperan la decisión |
| 80 | R2: se regresa un cambio con una sucursal pendiente | Sale de la fila sin escribirse; las escritas regresan. Con un cambio posterior ya aprobado, no se ofrece; una `matched` no se toca |
| 81 | R2: falla al escribir el segundo nivel de volumen | Esa sucursal queda como estaba: ni precio normal ni niveles |
| 82 | R2: escala guardada 1, 2, 3 | Queda 0, 1, 2; no toca niveles de otra unidad ni de otro producto |
| 83 | R2: una sucursal pendiente varios días | No apaga interruptores ni frena el escalón; un solo aviso y su antigüedad a la vista |
| 84 | R2: un producto fuera de la lista de piloto, antes del corte | Sale por el Concentrador, como hoy; no entra a la fila |
| 85 | R2: se enciende una sucursal con varios cambios en espera | Los recibe por orden de aprobación, uno a la vez |
| 86 | Corte: se guarda una descripción en el Concentrador | Cambia la descripción; el precio y los niveles no se mueven en ninguna sucursal |
| 87 | Corte: alta de un producto nuevo en el Concentrador | Se completa con su costo y su precio; después, ahí ya no se puede cambiar. Interrumpida en una sucursal, se puede terminar |
| 88 | R2: un trabajador se queda dormido, otro recupera y termina, y el primero despierta | Ve que su intento ya no vale y no escribe |
| 89 | R2: se pierde la confirmación y alguien captura a mano los mismos valores | Queda `matched`, no `written`; al regresar no se toca |
| 90 | R2: una persona regresa A mientras otra aprueba B | El candado por producto las ordena; B no se aprueba con A en `reverting` |
| 91 | R2: se descarta A en una sucursal y B espera detrás | B se detiene ahí y decide una persona, con los dos puntos de partida a la vista |
| 92 | R2: la Suite puso un tercer descuento y llega otro cambio | Sigue. Control: uno que la Suite no puso, detiene |
| 93 | R2: sólo cambia el volumen de una unidad en una sucursal que ya parecía igual | Se escribe el plan aprobado de esa sucursal, no uno recalculado con ella sola |
| 94 | R2: autoaprobación con lista del proveedor y precio bajo el costo | La rechaza el servicio y también la base |
| 95 | R2: el ODS todavía trae un nivel ya borrado | La alarma espera; no avisa ni apaga nada |
| 96 | Corte: queda un producto con costo distinto entre sucursales | No se corta, salvo que esté en la lista firmada |
| 97 | Freno: el nivel de paquete sugerido queda abajo de la caja | Sube al mínimo y al siguiente .00 o .50; dice que se corrigió |
| 98 | Freno: el mismo precio, tecleado a mano | No lo cambia. Frena y ofrece ponerlo |
| 99 | Freno: caja, paquete y pieza, y corregir el paquete mueve el mínimo de la pieza | Se resuelve de mayor a menor; ningún par queda cruzado |
| 100 | Freno: dos niveles bajo el mínimo | Suben los dos, cada uno más barato que el anterior (D41) |
| 101 | Freno: el nivel corregido alcanza al normal | Intenta el mínimo exacto; si no cabe, frena |
| 102 | Freno: el cociente entre piezas no es exacto | El porcentaje se aplica antes de redondear; nunca queda un centavo abajo |
| 103 | Freno: ningún markup de 4 decimales da el mínimo al centavo | Toma el siguiente precio que sí; no propone uno que Kepler no guarda |
| 104 | Freno: una sucursal trae la caja más cara | Manda el mínimo más alto y dice qué sucursal |
| 105 | Freno: nivel en $0, unidad repetida, y nivel desde 24 con caja de 12 | El $0 no cuenta y se avisa; la repetida es una; el de 24 sí cuenta |
| 106 | Freno: ya venía cruzado y sólo se toca la caja | El paquete se corrige y se firma con el resto. Sin tocar nada, no hay propuesta |
| 107 | Freno: se enciende la regla, o cambia, con una propuesta por aprobar | Vence. Control: una ya aprobada sigue y se cierra contra lo firmado |
| 108 | Freno: se propone por la API un cruzado, sin pasar por la pantalla | Lo rechaza el servidor, también al aprobar |
| 109 | Freno: un costo del proveedor o de sucursal deja precios cruzados | Pasa, avisa y ofrece «Revisar precios». Con la regla vacía, todo sigue como hoy |
| 110 | Freno: varios niveles bajo el mínimo, con uno tecleado a mano o sin lugar debajo del normal | Lo tecleado no cambia: frena y su botón no empata con los demás. Sin lugar, frena y cada salida que nombra funciona |

**Escala:** el pico medido, 217 productos × 9 servidores en una corrida, con fallos independientes por
servidor, y el tiempo medido contra la meta que se fije.

**Dónde:** en el CI y en una copia local de una sucursal (molde `mcp40-ensayo-local.js`). Nunca escribiendo en
Kepler vivo para probar (GOTCHAS §94): un precio de prueba se cobra al instante.

**Simulacro con gente:** Mario y quien aprueba, en la copia, antes del canario, con fecha y aprobación de Edgar
por escrito.

---

## 8. Qué NO incluye

- Alta y baja de producto (NP7).
- Promociones de `0.01` y combos (MKT/PAM).
- Listas P1–P4 y precio por cliente.
- Costo promedio y valuación del inventario (`kdik`).
- Retirar el Concentrador de Kepler: sigue para todo lo demás.

---

## 9. Riesgos y bloqueos

| Bloqueo | Dueño | Qué lo destraba |
|---|---|---|
| La firma de D1–D9 y de la fecha (D9) | Edgar | La tarjeta de decisiones |
| ✅ N2: lo que hay en vivo en Kepler | Edgar | Resuelto el 2026-12-23: `[CPK.0.2]` medido en las nueve |
| Cuántos cambios de IVA, IEPS, proveedor, unidades y factores hay por semana, y cómo se atienden hasta la R4 (condición de D33) | Francisco mide y propone; Edgar aprueba | La medición y el procedimiento escrito, antes del corte. N3 / D8 ya no frena la escritura |
| N5: de dónde salen los cambios de una sola sucursal | Francisco con Compras | `[CPK.0.4]`, antes de firmar D3 |
| No existe permiso de escritura sobre `kdii`, `kdpv_*` ni la bitácora; medido el 2026-12-23, sobre las tres `kdpv_*` tampoco hay de lectura | Edgar | Archivo de permisos nuevo, con `SELECT` sobre las `kdpv_*`, después del ensayo |
| ADR-040, ADR-092 y ADR-135 dicen otra cosa | Edgar | ✅ Firmó el ADR-140 el 2026-12-30 |
| Veda del inventario de la 02 (29-dic a 5-ene) | Edgar | Nada escribe en vivo antes del 6-ene |

---

## 10. Definición de Terminado

- [ ] 1. Métrica de la cabecera **remedida**, con el antes y el después publicados
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla. Los escenarios de §7 **simulados con su control y a escala real**, y el simulacro con gente **aprobado**
- [ ] 4. Toda compuerta nueva **rota a propósito una vez**, con el rojo verificado
- [ ] 5. El primitivo de casillas **generalizado en `libs/`**, sin un tercer escritor
- [ ] 6. Tracker, `03_LOG_REVISIONES.md` y estado de las fases del roadmap al día
- [ ] 7. **En prod y ya lo usó Mario**, o escrito por qué no y qué falta
- [ ] 8. **Ninguna advertencia abierta**: N1–N5 medidos o firmados

---

## 11. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-20 | Investigación: C0 medido en prod (sólo lectura), barrido del código y de los docs. Ficha escrita; espera D1–D9 | Francisco con Claude |
| 2026-12-20 | Francisco propone D1–D9 (§5). Se lee el código de las formas de Kepler: el costo nace en la lista del proveedor, el Concentrador reparte la fila entera y deja fichas a medias si una sucursal falla (N1 resuelto por código). Se mide el emparejamiento: 419 costos con mayoría clara, 45 venden. Plan con fechas contra la veda de la 02 | Francisco con Claude |
| 2026-12-20 | Crítica adversarial del plan en sólo lectura (§12). Se adoptan: recuperación de la escritura a medias, orden y vigencia, exclusividad con el Concentrador, regla de bitácora, 100 % en dinero, R1 sólo con productos homogéneos y 11 escenarios nuevos. Se mide el riesgo de reguardar: 5 de los 45 traen otras casillas distintas | Claude |
| 2026-12-20 | Segunda vuelta de Francisco (§5.1): D6 al aprobar; basta uno de los cuatro; la Suite edita también los tramos de volumen; empareja la Suite; con el banderazo, el Concentrador deja costos y precios; las sucursales no tienen autonomía. Se mide N5: de 373 cambios de una sola sucursal, 120 son el mismo cambio central desfasado y 253 son locales, y en 95 de esos 253 se movió el precio local. Nuevo §4.10: costo por sucursal con un solo precio | Francisco con Claude |
| 2026-12-20 | Se mide el alcance de R1: 6,399 productos homogéneos, el 87 % de los que cambian de precio. Al revisar los ejemplos de N5 sale `AUD-DAT.47`: en 406 de los 419 desparejados la diferencia es justo el IEPS y la mayoría tiene el costo que no reproduce el precio. El árbitro de D7 deja de ser la mayoría; nace D10 | Claude |
| 2026-12-20 | Edgar valida en la tarjeta «Arranca R1» y D1–D9, tal como las propuso Francisco: **R1 tiene su «sí»**. Se le agregan a la tarjeta la D10 y el aviso del cambio de árbitro de D7. D9 queda por confirmar contra la veda de la 02 | Edgar, Francisco con Claude |
| 2026-12-20 | R1 · C0 (`[CPK.1.1]`, §4.11): migración de las dos tablas y de la máquina `product_price_change` en el mapa compartido. Prueba de base en la batería del CI: 36 de 36 contra Postgres local con las migraciones reales de la máquina de estados; contra una copia mutada (sin la autoaprobación ni la inmutabilidad), 4 rojos. Sin enviar: una migración empujada se aplica sola, así que va en su PR con el OK de Francisco | Claude |
| 2026-12-20 | R1 · C1 (`[CPK.1.2]`, §4.12): el armador en `libs/`. Contra el testigo de las nueve sucursales da las mismas cifras en precio, lista, primer renglón y tramos. Al leer las formas sale el segundo camino de los tramos, el del Concentrador, y el defecto de la forma de sucursal, que los deja sin impuestos. Se explican §2.6 y nace D11. Prueba de no-cambio, 34,789 de 34,821; prueba unitaria, 20 de 20; cuatro mutantes en rojo. Sin enviar, junto con C0 | Claude |
| 2026-12-21 | R1 · C2 (`[CPK.1.3]`, §4.13): la API para proponer, ver el plan y decidir, con las dos llaves repartidas por migración y D4 en la base. Prueba contra Postgres real, 9 de 9 con el rol de la app; siete mutantes en rojo. El reparto por rol, incluida la jefatura de zona de `direccion`, lo confirmó Francisco el 2026-12-22. Sin pantalla todavía | Claude |
| 2026-12-23 | R1 · C3 (`[CPK.1.4]`, §4.14): la pestaña «Cambios» del Catálogo, con la bandeja para decidir y la captura para proponer. El servidor suma la evidencia (PDF o foto al almacenamiento privado, abierta con un enlace que caduca), el nombre del proveedor y «lo propuse yo», y sus mensajes salen en palabras de pantalla. Tras una revisión de diseño con ojos nuevos: «Proponer y aprobar» cuando trae la lista, la captura se queda para el siguiente producto de la misma lista, lo tecleado no se pierde, el resumen de antes y después arriba de la ventana y el historial plegado. Pruebas: servidor 29 de 29 y 10 de 10 contra Postgres; pantalla 12 de 12 montada y 20 de funciones puras; diecisiete mutantes en rojo. Las dos pantallas pasan `check:pantalla` (13 reglas). **Sin validación visual**: falta mirarla en escritorio, Fold y celular con la Suite local. ⚠️ Lo aprobado bloquea el producto hasta `[CPK.1.6]` (§4.14) | Claude |
| 2026-12-23 | R1 · testigo (`[CPK.1.6]`, §4.15): lo aprobado se cierra solo cuando se ve en Kepler, o vence si quedó otro valor, y el producto se libera. Crítica de Codex en sólo lectura antes del código, con sus nueve hallazgos aplicados. Pruebas: servidor 15 de 15 puras, 58 de 58 con Postgres local (5 nuevas del testigo); pantalla 54 de 54 (10 nuevas); once mutantes en rojo. Sin migración. **Sin validación visual** y sin un cambio real capturado: falta verlo con Mario | Claude |
| 2026-12-23 | Francisco confirma las cinco decisiones del testigo (D-1.6.1 a D-1.6.5, §4.15) tal como se recomendaron | Francisco con Claude |
| 2026-12-23 | Mirada visual del testigo (`[CPK.1.6]`): la vista del PR #886 contra el servicio real y una base local de prueba, con un cambio en cada estado decidido por el testigo (aprobado sin captura, a medias, visto igual, visto con casillas distintas, vencido y un costo de lista). Escritorio, Fold 7 y celular, en claro y oscuro: en verde después de arreglar el plegable «Historial de precios de Kepler», que medía 20 px con el dedo (venía de C3). Control negativo: si el servidor no manda lo que vio el testigo, caen cinco verificaciones. Falta verlo con un cambio real capturado | Claude |
| 2026-12-23 | D10, D11 y el costo de una sucursal. Al leer la tarjeta sale que Francisco ya había propuesto «sin IEPS» en la D10 y que Edgar la validó el 2026-12-20; no se había anotado aquí. Francisco propone la D11 tal como se recomendó (el tramo que difiere un centavo se recalcula; el más caro, el más barato, el que difiere justo un impuesto y el que está en 0 se quedan frenados y se le listan a Mario) y confirma que el costo de una sucursal no mueve el precio ni el volumen (§4.12). La D11 espera la validación de Edgar en la tarjeta; el armador no cambia antes | Francisco con Claude |
| 2026-12-23 | Francisco guarda la D11 en la tarjeta y Edgar la valida. Entra al armador (`[CPK.1.2]`, §4.12): el tramo que difiere exactamente un centavo de la forma de la ficha se recalcula con su aviso; el resto sigue frenando. Contra el testigo del 2026-12-20, los habilitados pasan de 34,821 a 38,624 producto × sucursal que venden y los frenados por un tramo de 6,156 a 2,343, la cifra de la tarjeta. Cinco pruebas nuevas; sin la regla, cuatro caen en rojo (la quinta prueba la función del centavo) | Claude |
| 2026-12-23 | Francisco pide frenar los 15 producto × sucursal cuya lista no trae costo para una unidad activa: cualquier propuesta habría bajado su precio de la ficha a 0. El armador (`[CPK.1.2]`, §4.12) frena con su motivo; contra el testigo del 2026-12-20, los habilitados bajan de 38,624 a 38,609 y ninguna propuesta deja un precio en 0. De paso, los motivos dejan de repetir el nombre de una unidad («pieza y pieza y caja»). Dos pruebas nuevas, cada una en rojo sin su cambio | Francisco con Claude |
| 2026-12-23 | `[CPK.0.2]`: el kit para medir desde `md`, en sólo lectura, lo que R2 necesita de las cuatro tablas en las nueve sucursales: tipos y longitudes (¿cabe el motivo en `c9`?), llaves, índices, disparadores con su código, permisos de `kepler_push` por columna y replicación (`ops/prod/cpk-r0-medir`). Probado contra dos bases de prueba que difieren en un disparador, la longitud de `c9`, una publicación y un permiso de columna: salen las cuatro diferencias, y un servidor caído queda «sin dato». Lo corre Edgar | Francisco con Claude |
| 2026-12-23 | `[CPK.0.2]` corrido desde `md` en las nueve sucursales, en sólo lectura. Sin disparadores ni reglas; el motivo cabe en `c9`; el costo base `kdii.c77` es texto; `kepler_push` no lee las tres `kdpv_*`; lo único distinto entre sucursales es el nombre de la publicación. Cierra N2, salvo el Concentrador | Edgar con Claude |
| 2026-12-24 | Repetición de los cambios reales del Concentrador del 21 al 24 de diciembre con el armador (§4.12), en sólo lectura por la API: 397 de 527 producto × sucursal iguales en todo el dinero. El resto: tramos editados a mano, un producto cuyos tramos Kepler no recalculó y diferencias de un centavo que ninguna otra regla de redondeo explica mejor. El criterio del 100 % se mide en el testigo | Francisco con Claude |
| 2026-12-24 | R2 diseñada (§4.16) y criticada en sólo lectura antes de pedir la firma (§12.1). Nacen D12–D16; Francisco las propone el mismo día tal como se recomendaron y esperan a Edgar. El 24 un producto quedó un rato con la caja y el paquete al mismo precio en las nueve, capturado a mano en Kepler: se corrigió el mismo día y de ahí sale un freno. Es también el producto cuyos tramos Kepler no había recalculado (§4.12); ya salen de la fórmula. Leído en prod a las 14:01: cero cambios propuestos en la Suite | Francisco con Claude |
| 2026-12-29 | Francisco prueba R1 y pide lo que falta: cambiar los precios por volumen. Leído en prod ese día: cero cambios guardados; la prueba no llegó a proponerse o se hizo en otro lado. Se lee la forma de Kepler que edita los niveles: borra y renumera desde 0, y no deja bitácora. Ficha en §4.17, criticada en sólo lectura (§12.2). Nacen D17–D21; Francisco acepta D18–D21 el mismo día tal como se recomendaron y todas esperan a Edgar. Sin código | Francisco con Claude |
| 2026-12-29 | Edgar valida en la tarjeta D12–D21, sin notas y tal como se propusieron. D17 es el «sí» para construir el precio por volumen (`[CPK.1.7]`). El «sí» a R2 y el acceso de D8 siguen pendientes | Edgar, Francisco con Claude |
| 2026-12-29 | R1 · Volumen C0 (`[CPK.1.7.1]`): migración y prueba de base, 21 de 21 en Postgres local, y la prueba de `[CPK.1.1]` igual, 36 de 36. M1 y M5 tienen su consulta; falta correrla en prod. El espejo no guarda cuándo cambió cada nivel, así que «cuántos al día» sale de comparar dos fotos | Claude |
| 2026-12-29 | R1 · Volumen C1 (`[CPK.1.7.2]`): el cálculo de la escala y la huella con cantidades. Un freno más que en la ficha: costo distinto en la lista entre sucursales. No escribe en Kepler ni se ve todavía en la pantalla | Claude |
| 2026-12-29 | R1 · Volumen C2 (`[CPK.1.7.3]`): la API propone, muestra y decide un precio por volumen. Hasta `[CPK.1.7.4]` el testigo no lo cierra solo: aprobado, espera o se cancela. La pantalla todavía no ofrece la opción | Claude |
| 2026-12-29 | R1 · Volumen C2 (`[CPK.1.7.4]`): el testigo reconoce la captura en Kepler y cierra el cambio. ⚠️ Hallazgo: el reconciliador (`cdc_reconcile_chicas`) deja «ok» en su latido aunque se haya saltado una sucursal que no contestó; por eso el testigo pide además la revisión de cada sucursal. Queda un hueco chico: si la sucursal no contestó justo durante la limpieza y volvió enseguida, una sobra del espejo se podría tomar por real y el cambio vencería | Claude |
| 2026-12-29 | R1 · Volumen C3 (`[CPK.1.7.5]`): «Proponer cambio» ofrece «Precio por volumen» y el detalle de lo aprobado dice qué se teclea en Kepler, renglón por renglón. Cambia contra el boceto de la ficha: «Hasta» se calcula en vez de teclearse. La liga también está en Catálogo › Precios, para quien puede proponer | Claude |
| 2026-12-29 | R1 · Volumen (`[CPK.1.7.6]`): la tienda se entera de un precio por volumen cuando la Suite lo ve en Kepler. Sin migración: se deriva del cambio cerrado. El día es el del cierre, porque «desde cuándo se veía» puede caer en un día cuyo aviso ya salió. El historial de precios de un producto no los trae todavía | Claude |
| 2026-12-29 | R1 · Volumen C4 (`[CPK.1.7.7]`): el simulacro queda con trece casos; los tres nuevos son de volumen. El robot encontró dos defectos, ya corregidos: el editor perdía un campo al teclear muy seguido, y un precio que en Kepler no se recalculó cerraba el cambio sin decirlo. La regla de cierre que validó Edgar sigue igual: ahora además avisa | Claude |
| 2026-12-30 | Francisco practicó los trece casos en la copia; no cuenta como el simulacro con quien captura. Pidió juntar markup, precio y volumen en una ficha, con precios sugeridos a .00 o .50. Aceptó D22 a D27, y que el simulacro con quien captura espere a esta versión. Diseño en §4.18, sin código | Claude |
| 2026-12-30 | Edgar valida en la tarjeta D22–D27, sin notas y tal como se propusieron. D22 es el «sí» para construir la ficha única. Firmó antes de conocer la medición de M6, que ya se hizo: conviene confirmarle D25 con la cifra a la vista. El «sí» a R2 sigue pendiente | Edgar, Francisco con Claude |
| 2026-12-30 | R1 · Ficha única C0 (`[CPK.1.8.1]`): migración y prueba de base. No enciende el redondeo ni escribe en Kepler | Claude |
| 2026-12-30 | Edgar contesta la ficha de R2: **«sí» para construirla apagada**, con el volumen incluido. Cambian tres reglas: no se escribe en el Concentrador, una sucursal sin conexión no detiene a las demás y hay un interruptor por sucursal. R3 y R4, sí, después de los precios; el alta de productos, después. Se rehacen §4.4, §4.9 y §4.16, y nacen D28–D36 (§5.2) y el ADR-140. El diseño nuevo mueve el corte del Concentrador al final del escalón 3 (D34), después de emparejar los productos distintos (D36); lo aceptó Francisco y Edgar lo firmó ese mismo día (fila de abajo). Sin código | Edgar, Francisco con Claude |
| 2026-12-30 | **Edgar firma D33, D34, D36 y el ADR-140.** D33 con una condición: IVA, IEPS, proveedor, unidades y factores se bloquean en el Concentrador sólo si antes se mide cuántos cambian por semana y queda escrito cómo se atienden hasta la R4. Sigue abierto qué cuenta como «ya tiene precio» en un alta a medias. Encender en vivo se firma aparte | Edgar con Claude |
| 2026-12-31 | Primer ensayo de la ficha única con personas: 1 de 13 casos como dice la tarjeta. Se propuso, aprobó, rechazó y canceló sin errores, pero nadie capturó en el Concentrador de ensayo y los valores no fueron los de la hoja: la captura y el testigo siguen sin probarse con personas. Seis propuestas se aprobaron en 12 segundos, una con el aviso de que por caja dejaba de convenir. Se repite con el freno puesto | Francisco con Claude |
| 2026-12-31 | Francisco pide que la Suite frene cuando suelto sale más barato que por caja, y acepta D37–D40. Diseño en §4.19, criticado en sólo lectura (§12.5), sin código. | Francisco con Claude |
| 2026-12-31 | Edgar valida en la tarjeta D37–D40, sin notas y tal como se propusieron. D37 es el «sí» para construir `[CPK.1.9]` | Edgar, Francisco con Claude |
| 2026-12-31 | Edgar decide adelantar #997 a #1000 y los fusiona ese día, con la regla apagada. Valida D41 en la tarjeta, sin nota: varios niveles bajo el mínimo se acomodan todos (`[CPK.1.9.7]`) | Edgar, Francisco con Claude |

---

## 12. Crítica del plan (sólo lectura, 2026-12-20)

Una crítica adversarial en sólo lectura, de otro modelo, revisó la ficha antes de pedir la firma (regla del
equipo para lo que mueve dinero). **No sustituye el «sí» de Edgar.** Su dictamen: R0 y R1 se pueden aprobar
con ajustes, y R2 en vivo todavía no, porque el plan no decía cómo recuperar la red cuando una escritura de
dinero queda a medias.

| Punto de la crítica | Qué se hizo |
|---|---|
| Escritura a medias sin resolución (9 de 10) | Adoptado: estados por servidor, producto bloqueado, reconciliación antes de reintentar, responsable y plazo; hecho = 10 de 10 (§4.4, escenarios 21–22) |
| Escribir en el Concentrador no basta: una forma vieja abierta regresa el markup | Adoptado: exclusividad por producto durante R2, o ventanas (§4.9, escenario 25) |
| Idempotencia sin orden ni vigencia | Adoptado: una operación activa por producto, propuesta inmutable, rechazo por vencida (§4.8, escenario 23) |
| D7 puede uniformar errores y borrar excepciones locales | Medido: en 40 de los 45 que venden, la única diferencia es el costo. Adoptado, y confirmado por Francisco: empareja el escritor de la Suite en enero, sólo las casillas que difieren, con el costo de la última compra al lado; los 5 restantes, casilla por casilla; lotes de 50. Ya no se reguarda en el Concentrador |
| Bitácora y volumen pueden quedar mal con la ficha bien | Adoptado: regla de bitácora al centavo con llave, verificación de sus consumidores en R1, huérfanos sin tocar, productos con tramos que no cumplen sin habilitar (§2.6, §4.3, escenarios 27–28) |
| Contradicciones: §4.4 contra §7.1, markups fuera del orden, 9 contra 10 destinos, D6 en R1, 99 % en dinero, §7.7 contra la medición | Corregidas |
| 31-dic poco creíble para los dos entregables | Adoptado: al 31-dic sólo se compromete R1 con productos homogéneos; el ensayo del escritor queda como «si da el tiempo»; el 6-ene es la primera fecha posible, con condiciones (§6.1) |

### 12.1 Crítica del diseño de R2 (sólo lectura, 2026-12-24)

> Es sobre el diseño anterior, de diez servidores juntos. La del diseño del 2026-12-30 está en §12.4.

Codex revisó el plan contra el código antes de escribir §4.16. Dio doce hallazgos y conservaría lo principal: abrir las diez
antes de confirmar, el mismo armador en vivo y releer con conexión nueva. **No sustituye el «sí» de Edgar.**

| Hallazgo | Qué se hizo |
|---|---|
| El costo de una sucursal contradice «diez de diez» | Fuera de R2 hasta resolver D12 |
| Faltaba la exclusividad con el Concentrador y «Aumentar %» | D12, y el tope de 10 por día mientras no cambien sus formas |
| No se guardaba lo vivo antes de la primera confirmación | Paso 4 |
| El plazo vencido no prueba que el escritor murió | Sesión ociosa de 15 s, candados antes de decidir y número de intento; escenarios 34 y 35 |
| Regresar también puede quedar a medias | Dirección y avance guardados, bitácora propia; escenario 36 |
| «Proponer y aprobar» se saltaba los frenos | Una sola función para los dos caminos y la vista previa; D13 |
| Igual plan no es igual estado | Se compara la huella; escenario 37 |
| El tercer descuento rompe la comparación | Se lee en vivo; con valor, vence; escenario 38 |
| La llave y el motivo de la bitácora | Hora fija por intento, motivo definitivo de hasta 100 y renglón completo; escenario 42 |
| El interruptor sólo se veía al aprobar | Se relee al tomar cada producto; escenario 39 |
| El emparejamiento quedaba fuera | Acto propio, `[CPK.2.7]` |
| Piezas de clientes con supuestos propios | Se generaliza la mecánica; llave, tipos y auditoría son de cada tabla |

### 12.2 Crítica del precio por volumen (sólo lectura, 2026-12-29)

Codex revisó el diseño contra el código antes de cerrar §4.17. Conservaría la propuesta por producto, la edición por unidad
completa y la segunda firma. **No sustituye el «sí» de Edgar.**

| Hallazgo | Qué se hizo |
|---|---|
| Renumerar desde 0 publica precios que antes no se publicaban | Tabla de quién lee cada nivel; la vista previa dice qué se publica antes y después; el testigo exige la numeración |
| La huella no mira las cantidades | Entran a la huella; escenario 51 |
| El testigo puede cerrar una captura incompleta | Falta o sobra un nivel: no cierra. El precio distinto con lo tecleado igual sigue como «con casillas distintas» (D-1.6.2) |
| Dos horas no prueban que el borrado llegó al espejo | Señal del reconciliador; sin ella, «sin dato»; escenario 56 |
| Kepler borra y puede fallar antes de escribir | «A medias» por sucursal y unidad, con cómo corregirlo; escenario 55 |
| El aviso automático reemplaza conteos y el manual los recalcula | Se suma a la consulta que usan los dos; escenario 57 |
| Dos personas capturando en Kepler | Riesgo declarado; captura una sola persona |
| Cambiar un nivel mueve etiqueta, precio de caja y markup del catálogo | En la misma tabla de efectos |
| «En adelante» necesita un valor exacto | 999999; M5 |
| La misma captura en otro orden daba conflicto | Se normaliza antes de comparar; escenario 58 |
| Las cantidades se pintarían como pesos | Rótulos propios en la pantalla |

### 12.3 Crítica de la ficha única (sólo lectura, 2026-12-30)

Codex revisó el diseño contra el código antes de cerrar §4.18. Conservaría una propuesta, una firma y un folio, la segunda firma
obligatoria y separar lo sugerido de lo elegido. **No sustituye el «sí» de Edgar.**

| Hallazgo | Qué se hizo |
|---|---|
| El orden de captura no garantiza que un nivel nunca quede más caro que el normal | Cierto. Se declara como riesgo que baja, no que desaparece; cada paso dice en cuántas sucursales se vio; escenario 76 |
| Los dos testigos juntos pueden vencer lo que está a medias, o cerrar de más | Un solo veredicto con su tabla. Cerrar «con casillas distintas» se conserva: es regla ya validada |
| La regla de empates no garantiza precios que bajan | Se compara al centavo contra el precio final anterior; lo que no se resuelve se avisa; escenario 73 |
| Tocar una unidad puede mover otra, si la ficha y la lista no traen el mismo costo | «También cambia», a la vista y firmado; escenario 74 |
| Pegar los dos armadores da dos valores para un mismo campo | Se arma el estado final y sale una casilla por campo |
| Esperar una parte que no cambia dejaría el folio abierto para siempre | Lo que no cambia no se espera; escenario 77 |
| Muchos folios a medias taparían a los nuevos en la revisión | Se revisa primero lo que lleva más tiempo sin revisarse, y se marca lo de más de un día |
| Preparar la propuesta después de un costo podía duplicarla y apartar el producto | Es una lista derivada; la propuesta la hace una persona |
| La huella no incluía la regla, y la vista previa podía diferir de lo propuesto | La huella suma regla y versión, y se exige al proponer; escenario 75 |
| La vista previa y las etiquetas necesitan más que agregar el tipo | El precio normal nuevo entra a la comparación; los niveles movidos de paso llevan su cantidad |
| Faltaba decir qué pasa con lo abierto de los tipos viejos | Sigue su camino hasta cerrarse |
| El motor calcula en vistas de la base, y no todo precio tiene un markup exacto | Se cambian las vistas en su entrega; sin markup exacto, queda el precio exacto |

### 12.4 Crítica del diseño de R2 rehecho (sólo lectura, 2026-12-30)

Codex leyó el plan nuevo contra el código. Dio quince hallazgos y recomendó no firmar el ADR con la redacción que leyó. Todos se
adoptaron; el texto de §4.4, §4.9, §4.16 y del ADR-140 ya los trae. Conservaría escribir sólo en las nueve, que cada una avance
sola, guardar lo que había antes de confirmar y separar el permiso de construir del de encender.

| Hallazgo | Qué se hizo |
|---|---|
| Con una sucursal pendiente, el segundo cambio se rechaza por no ser homogéneo | El punto de partida sale de la fila desde la vista previa, no sólo al escribir |
| Los 15 segundos no matan a un trabajador dormido | Número de intento, comprobado con los candados puestos antes de confirmar |
| «Ya estaba igual» se anotaba como escrito por la Suite | Estado `matched`: completa, pero no se regresa sola |
| Regresar uno y aprobar otro a la vez rompe el orden | Candado por producto y estado `reverting` |
| **El corte deja sin salida a los productos distintos entre sucursales** | D36: emparejarlos antes, y condiciones para el corte. La aceptó Francisco y la firmó Edgar el 2026-12-30 |
| Descartar el primero en una sucursal deja al segundo sobre algo que no existe | El segundo se detiene y decide una persona |
| Rehacer el plan con una sola sucursal puede dar otra cosa | Se escribe el plan aprobado de cada una |
| Un tercer descuento que puso la Suite detendría el cambio siguiente | Se compara con lo último que ella escribió |
| Cancelar sigue abierto a quien propuso; folios de R1 abiertos al cortar | Se acota con canal `suite`; se cierran antes del corte |
| Faltan estados para «ocho escritas y una descartada» o un regreso a medias | Tabla del estado del cambio, con `partial` y `reverting` |
| Se prometía un renglón de bitácora por cambio | Sólo si cambia un precio normal; el registro completo vive en la Suite |
| «Ya tiene precio» no cubre un alta a medias, ni las formas abiertas en sucursal | El alta sigue abierta hasta las nueve; D33 firmada el 2026-12-30; el alta a medias la confirma Edgar viendo las formas |
| La base todavía acepta la autoaprobación de un cambio riesgoso | El riesgo se guarda y lo exige también la base |
| La alarma confundiría el atraso del ODS con una sobrescritura | Se reusa `limpiezaPosterior()` |
| Generalizar el primitivo toca también el teléfono de Finanzas | Conserva su comparación y sus destinos, con prueba |

**Sin comprobar:** las formas originales de Kepler no estaban en lo que leyó, y el número de transacción se prueba en una copia.

### 12.5 Crítica del freno entre unidades (sólo lectura, 2026-12-31)

Codex revisó el plan contra el código. La regla le parece coherente; no daba por cerrado cómo se llega a una escala completa que se
pueda capturar. **No sustituye el «sí» de Edgar.**

| Hallazgo | Qué se hizo |
|---|---|
| Con varios niveles bajo el mínimo, subirlos los empata y no hay salida | Primero frenaba y nombraba las salidas. Desde D41 sube cada uno un escalón; escenarios 100 y 110 |
| Con tres unidades, corregir una mueve el mínimo de la otra | De mayor a menor, y se revisa el resultado completo; escenario 99 |
| Puede no haber markup que dé el mínimo, y redondear antes lo deja corto | Primero el porcentaje; después, el primer precio que se pueda capturar; escenarios 102 y 103 |
| La sucursal de referencia puede pedir menos que otra | Manda el mínimo más alto; escenario 104 |
| Aprobar compara huellas y no vuelve a calcular | El mínimo entra a la huella y el servidor lo revisa al aprobar; escenarios 107 y 108 |
| Hoy sólo se sugiere en la unidad que se toca | Se amplía el armador; sin nada tocado, no hay propuesta; escenario 106 |
| Comparar una caja de 12 con el precio desde 24 sueltas es discutible | Se incluye: 24 sueltas tampoco deben costar menos que dos cajas |
| Choca con D20, D23 y el tope de D24 | Dicho en D37 y D39; el tope se mide desde el mínimo |
| El costo de sucursal también puede cruzar precios | Los dos costos avisan sin frenar; escenario 109 |
| El orden de captura puede cruzar precios unos minutos | Sin resolver aquí: se simula paso por paso en `[CPK.1.9.3]` |
| Repetir la comparación en pantalla, servidor y lista | No se duplica; la hace el armador |

**Sin comprobar:** no corrió pruebas ni leyó bases.
