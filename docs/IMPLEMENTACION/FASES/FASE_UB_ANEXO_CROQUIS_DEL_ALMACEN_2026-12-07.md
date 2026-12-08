# Anexo UB · CR — El croquis del almacén: ver dónde está todo y dónde meter la mano

**Fecha:** 2026-12-07 · **Pedido por:** Edgar — *«generemos un plan para implementar este tipo de
diseño»*, después del [análisis de cómo lo hacen los WMS](FASE_UB_ANEXO_COMO_LO_HACEN_LOS_WMS_2026-12-07.md).

**Estado:** 🔨 **abierto por Edgar el 2026-12-07** (*«me agrada, hagámoslo»*, tras ver la maqueta
navegable) · **Dueño:** por asignar (D1) · **Cierre comprometido:** por fijar (D1)

> ⛔⛔ **LO QUE YA EXISTE, medido en prod el 2026-12-07 — leer ANTES de escribir una línea.**
> Este anexo nació proponiendo un modelo espacial nuevo. **No hace falta: ya está construido.**
>
> | Pieza | Dónde vive | Estado |
> |---|---|---|
> | Los dos frentes del pasillo (nones/pares) | `rackFace()`, `rackOpuesto()` en el contrato | ✅ **decidido por Edgar el 2026-11-25** |
> | El recorrido en serpentina | `defaultPickSequence()` `[UB.RF.18]` | ✅ en prod |
> | Muebles con rejilla (`fila`, `columna`, `tipo`, `racks`, `niveles`) | `commercial.warehouse_fixtures` | ✅ tabla creada |
> | Las caras del mueble y hacia dónde miran | `commercial.warehouse_fixture_faces` (`cara`, `mira`) | ✅ tabla creada |
> | Los pasillos con su lugar en la rejilla | `commercial.warehouse_aisles` (`grid_row`, `grid_col`, `span_*`) | ✅ tabla creada |
>
> ⛔ **D7 estuvo mal planteada y conviene decirlo:** este anexo y el de «cómo debe verse» pedían
> que Edgar confirmara si par e impar son los dos lados del pasillo. **Ya lo había confirmado el
> 2026-11-25**, está escrito en el contrato con su razón (*«un dato que alguien captura se puede
> capturar mal y nadie lo nota; uno que se deduce del número no»*) y los **91 racks de Abastos lo
> obedecen sin una sola excepción**. D7 se cierra sin pedir nada.

### ⛔ El hueco real no es el modelo: es que la geometría está VACÍA

Medido el 2026-12-07 contra `pg-prod` (`system_identifier` 7688376744939610156):

| Sucursal | Niveles vivos | Ligados a un mueble | Muebles con `fila`/`columna` |
|---|---:|---:|---:|
| 01 Padre Hidalgo | 471 | **471 (100 %)** | 1 de 11 |
| 04 Yurécuaro | 324 | **324 (100 %)** | 0 de 8 |
| **02 La Piedad Abastos** | **369** | **53 (14.4 %)** | **0 de 2** |

⭐ **La sucursal piloto del croquis es la PEOR cubierta de las tres.** El sistema conoce el mueble
de 12 de sus 91 racks. Y `warehouse_fixture_faces.mira` —hacia dónde da cada cara— **no tiene un
solo valor** en 02, 04 ni 00.

**Por eso el primer frente NO es capturar: es DERIVAR.** El lugar de un rack dentro de su pasillo
(`columna`, `frente`) sale del número de rack y de la regla que ya está firmada; no hace falta que
nadie lo levante. La captura **corrige** lo derivado donde exista, y cada rack **dice de cuál de
los dos viene** (ADR-056). Si se esperara a la captura, el croquis de Abastos arrancaría con el
14.4 % de sus muebles y el resto dibujado como si no existiera.

### Lo que la maqueta navegable dejó resuelto

Publicada el 2026-12-07 con los 91 racks reales. Tres decisiones de diseño ya probadas contra el dato:

1. **La FORMA dice qué es; el PISO dice cómo le va.** Cada uno de los 7 tipos de `LOCATION_KINDS`
   tiene silueta propia (anaquel, tarima, góndola, cabecera, zona rayada, zona cercada, contenedor)
   y el dato vive en un tapete bajo el mueble. Dos canales que no compiten; el formato se reconoce
   sin color y sin leer el rótulo.
2. **El color va por cortes nombrados, no por rampa**: el rack que más mueve lleva **12 veces la
   mediana** (28,040 contra 2,302), y una rampa lineal aplastaría a los otros 90 contra el gris.
3. **La columna se deriva, el número de rack NO es el lugar.** La primera maqueta dibujaba columnas
   a partir del número e inventaba ocho huecos inexistentes en el pasillo F.

### Lo que el formato delató el primer día

Dar forma a cada tipo obligó a leer el tipo de los 91 muebles, y salieron tres defectos que ninguna
compuerta había visto:

- **`BE01` no tiene tipo**: ninguno de sus entrepaños dice para qué es.
- **`TD08` y `TD10` son dos cosas a la vez**: unos entrepaños dicen `tienda_piso` y otros nada.
- **Abastos no tiene ni una cabecera capturada** —0 de 91—, mientras 01 tiene **28** y 04 tiene **7**.
  Una tienda sin cabeceras es muy raro: la cabecera es justo donde va lo que más se mueve.

### Avance

- ✅ **`[UB.CR.0.1]`** `lugarEnElPasillo(rack) → { columna, frente }` en `libs/contracts`, y
  `defaultPickSequence` refactorizado para consumirla, de modo que la regla viva **una sola vez**.
  Probado: 65 pruebas verdes, con control negativo —comparar contra la cuenta vieja en **2,376**
  combinaciones, de las que **2,352 se ponen rojas** si la regla se rompe.

---

## 1. Qué problema resuelve

Hoy el almacén se ve como **una lista**. Para saber si un pasillo está vacío, si lo que más se vende
quedó al fondo, o dónde hay espacio, hay que leer renglón por renglón y armarse el mapa en la cabeza.

### ⭐ La métrica que abre el frente, medida hoy en Abastos

Cruzando las ubicaciones vivas con la venta de los últimos 90 días:

| Grupo (por unidades vendidas) | Productos | Unidades en 90 días | Posición mediana en el recorrido |
|---|---:|---:|---:|
| **El tercio que más se mueve** | 670 | **213,059 (92 %)** | **80,024** |
| El tercio de en medio | 670 | 15,974 | 60,954 |
| El tercio más lento | 670 | 3,066 | 60,952 |

Dos hechos salen de ahí:

1. **El 33 % de los productos mueve el 92 % de las unidades.** La concentración es tan fuerte que
   acomodar bien ese tercio es casi todo el beneficio posible.
2. **Los que más se mueven están MÁS ATRÁS en el recorrido que los más lentos** —80,024 contra
   60,952 de mediana—. El acomodo actual **no guarda relación con la velocidad**; si algo, va al
   revés.

⚠️ **Lo que esta cifra NO prueba.** La secuencia ordena el recorrido, pero **no sabemos dónde
empieza físicamente**: si el número bajo está junto a la salida o al fondo. Por eso el hallazgo
honesto es *«el acomodo no sigue la velocidad»*, no *«lo rápido está lejos»*. Fijar el punto de
partida del recorrido es parte del trabajo (D3).

---

## 2. Qué NO incluye

- ⛔ **No decide solo.** El croquis muestra y propone; mover mercancía lo autoriza una persona.
- ⛔ **No pinta llenado.** `commercial.stock_lot_locations` tiene **1 fila**: no sabemos cuánto hay en
  cada hueco. La capa de ocupación **se declara NO MEDIDA en pantalla**, nunca se dibuja en verde.
- ⛔ **No hay acomodo por tamaño**: no existen medidas físicas de producto.
- ⛔ **No se construye pantalla de configuración**: dar de alta y de baja ubicaciones ya vive en la
  pantalla de Ubicaciones (`catalogo`).
- ⛔ **No se adopta librería de diagramas.** La proyección de una rejilla es una transformación corta
  y la rejilla ya está en el código de ubicación.

---

## 3. Las capas

### C0 · Dato

| # | Item | Estado | Verificado contra |
|---|---|---|---|
| UB.CR.0.1 | Vista `derive-no-copy` de **velocidad por producto y almacén**, ventana móvil de 90 días con decaimiento, sobre `analytics.product_sales_daily` | ⬜ | la suma de unidades del mismo periodo leída directo de la fuente |
| UB.CR.0.2 | Vista de **geometría del croquis**: zona, pasillo, rack y nivel derivados del código, más la posición en el recorrido | ⬜ | el total de ubicaciones vivas por almacén (hoy: 471 · 369 · 324 en las tres con mapa) |
| UB.CR.0.3 | **Punto de partida del recorrido** por almacén (de dónde se empieza a caminar) | ⬜ | ⚠️ dato nuevo, lo declara el encargado (D3) |

⛔ Ninguna de las tres es tabla nueva ni importer: son vistas sobre lo que ya existe.

### C1 · Dominio

| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| UB.CR.1.1 | **Clase de movimiento** (A·B·C) por producto y almacén, con el corte declarado, no mágico | ⬜ | caso con empates y caso con cero venta |
| UB.CR.1.2 | **Armado de la rejilla**: de la lista de ubicaciones a filas y columnas, con huecos donde el almacén no es rectangular | ⬜ | un pasillo con racks faltantes no corre los demás |
| UB.CR.1.3 | **Métrica por celda**: cuántos productos, clase dominante, unidades que salen, y **qué se desconoce** | ⬜ | una celda sin asignación devuelve `desconocido`, no cero |
| UB.CR.1.4 | **Diagnóstico «el acomodo no sigue la velocidad»**, con su cifra y su universo | ⬜ | reproduce la tabla del §1 sobre datos de prueba |

### C2 · API

| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| UB.CR.2.1 | `GET` del croquis de un almacén: rejilla + métrica por celda + fecha de cálculo | ⬜ | no | lectura, con el almacén 02 |
| UB.CR.2.2 | `GET` del detalle de una celda: qué productos hay en ese nivel | ⬜ | no | reusa el contenido por nivel que ya existe |

⭐ Nada de esta capa escribe, así que no aplica la regla del endpoint que escribe. Si más adelante el
reacomodo se ejecuta, **ahí sí** entra con prueba obligatoria contra base real.

### C3 · UI

| # | Item | Estado | Tipo | `check:pantalla` antes → después |
|---|---|---|---|---|
| UB.CR.3.1 | **El croquis**, planta 2D desde arriba, con su capa de color | ⬜ | `tablero` | nace sin fallas |
| UB.CR.3.2 | **Las capas de color**: movimiento, antigüedad, vacío/ocupado. Una a la vez, con leyenda | ⬜ | — | — |
| UB.CR.3.3 | **El detalle de la celda**, en ventana encima, sin salir del mapa | ⬜ | — | — |
| UB.CR.3.4 | **Modo isométrico** en escritorio, del mismo dato, como forma de dibujo | ⬜ | — | — |

Reglas de pantalla que este tablero tiene que cumplir, por escrito:

- **La pregunta:** «¿dónde está todo y dónde meto la mano?». Una sola, sin «y».
- **Jerarquía:** primario = el mapa · secundario = la leyenda y el diagnóstico · terciario = el código
  de la ubicación.
- **El color codifica dato**, lleva leyenda y **nunca va solo**: cada celda dice su valor en texto al
  abrirse.
- **Lo que no se sabe se ve distinto de lo que vale cero.** Una celda sin dato va gris con la palabra
  «sin dato», jamás verde.
- **No reemplaza al teléfono del piso.** En 390 px el croquis se consulta; **ubicar y surtir siguen en
  su pantalla `piso`**, un renglón a la vez.
- **Alto Contraste:** el mapa tiene que seguir siendo legible sin color; se mide, y si no se pudo, se
  declara.

---

## 4. Decisiones

| # | Decisión | Recomendación |
|---|---|---|
| **D1** | ¿Se abre el frente, con qué dueño y qué fecha de cierre? | sí; sin dueño y fecha cae a ⏸️ solo |
| **D2** | ¿Empieza por Abastos o por las tres sucursales con mapa? | **Abastos sola**, y se extiende cuando esté en uso |
| **D3** | ¿Quién declara el punto de partida del recorrido de cada almacén? | el encargado del almacén; sin eso, el diagnóstico de distancia no se publica |
| **D4** | ¿El croquis muestra propuestas de reacomodo desde el día uno, o sólo diagnostica? | **sólo diagnostica**; proponer es el frente siguiente |
| **D5** | ¿Entra el modo isométrico en esta entrega o después? | después: primero que la planta esté en uso |
| **D6** | ¿Se abre el frente de ocupación por hueco en paralelo? | sí, es lo que desbloquea la capa de llenado y la ubicación dirigida |

---

## 5. Riesgos y bloqueos

| Riesgo | Qué lo destraba |
|---|---|
| **El mapa miente por omisión:** 1,172 productos que se venden en Abastos no tienen ubicación | se declara en pantalla cuántos quedan fuera del mapa; no se esconde |
| **La capa de llenado no existe** (ocupación con 1 fila) | D6; mientras tanto se declara NO MEDIDA |
| **El almacén no es una rejilla perfecta** | UB.CR.1.2 dibuja huecos; si no alcanza, se captura la forma (y eso es otro frente) |
| **Un mapa bonito que nadie usa** | la pantalla nace con una pregunta y un diagnóstico, no como adorno; si en un mes nadie entra, se retira |

---

## 6. Definición de Terminado

1. Las tres vistas de C0 existen y su cifra cuadra contra la fuente.
2. La clase de movimiento se calcula y su corte está escrito.
3. El croquis de Abastos pinta sus 369 ubicaciones vivas, y el total que pinta **coincide** con el
   que publica el encabezado.
4. Lo que no se sabe se ve como «sin dato», y eso tiene prueba.
5. La pantalla pasa `check:pantalla` sin fallas nuevas y declara su tipo.
6. El diagnóstico del §1 se puede ver en pantalla, con su universo y su fecha.
7. Tracker y log actualizados; el permiso **repartido** en producción, no sólo declarado.

---

## 7. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-07 | Anexo escrito con la métrica medida el mismo día; espera D1 | Claude |
