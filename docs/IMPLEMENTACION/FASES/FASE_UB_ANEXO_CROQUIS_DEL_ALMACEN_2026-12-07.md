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

#### ⛔⛔ El croquis ya estaba en el módulo… y no se dibujaba en 7 de 8 almacenes

Medido en prod el **2026-12-07**, sobre **todas** las piezas de croquis de la empresa:

| | |
|---|---:|
| Piezas (`commercial.warehouse_fixtures`) | **22** |
| Caras (`commercial.warehouse_fixture_faces`) | **34** |
| Caras **acomodadas** (con `fila`, `columna` y `mira`) | **6** |
| Almacenes donde el croquis se dibujaba | **1 de 8** |
| Cabeceras acomodadas | **0 de 9** |
| La Piedad Abastos (02), el piloto | 4 caras, **0 acomodadas** |

Las 6 caras acomodadas son los pasillos A, B y C de la tienda de **Padre Hidalgo**, puestos a mano
por una persona. `hayCroquis()` exigía que alguien hubiera acomodado, así que **en los otros siete
almacenes la pantalla nunca mostró el croquis** — y encima pintaba el aviso «Este mapa dibuja todo
como pasillos», que era cierto pero no decía por qué.

⭐ **La forma de la planta de Padre Hidalgo es el control del acomodo propuesto**: los anaqueles
ocupan **dos renglones** con el corredor en medio, y **dos pasillos seguidos comparten renglón**
espalda con espalda (su fila 2 lleva los pares de C y los nones de B). Es la topología de una tienda
de verdad, y es exactamente la que propone `acomodoPropuesto()`.

⛔ Lo que **no** se puede derivar es el **orden** de los pasillos dentro de la tienda: Padre Hidalgo
lo tiene al revés del alfabeto porque alguien lo arrastró así, y eso no está en ningún dato. Por eso
el dibujo derivado se rotula **«Acomodo propuesto»** y sólo se usa donde **no hay ni una** cara
acomodada: donde alguien acomodó, manda lo que acomodó (ADR-056).

- ✅ **`[UB.CR.3.5]`** El croquis **ya no espera** a las ubicaciones. *Medido al cambiar a Abastos:
  `warehouse/locations` 254 ms y `warehouse/locations/fixtures` arrancando en el ms 262 para tardar
  138 más: **400 ms, de los que 138 eran cola**.* Ahora las dos preguntas salen juntas siempre que ya
  se sepa de qué almacén se habla, con folio propio para que una respuesta vieja no pise a la nueva.
  ⚠️ **El después queda NO MEDIDO** hasta que el cambio esté en prod.
- ✅ **`[UB.CR.3.6]`** Defecto encontrado al medir: **cambiar de zona dejaba el croquis de la otra**.
  El croquis se pide por zona y `pickZona` no lo volvía a pedir; `piezasDeZona()` filtraba todas,
  `hayCroquis()` caía en falso y **el croquis desaparecía sin decir nada**. Le pasaba a la 02 y a la
  04, que tienen piezas en las dos zonas.
- ✅ **`[UB.CR.1.5]` + `[UB.CR.3.7]`** `acomodoPropuesto()` y `carasConAcomodoPropuesto()` en `libs/contracts`
  (ADR-056: el primitivo vive en `libs/`, no en la pantalla), con la pantalla declarando que lo que
  ve es una propuesta. Probado: **79 verdes**, con control negativo ejercido —si se quita el candado
  que respeta lo acomodado a mano, la prueba se pone roja.
- ✅ **`[UB.CR.3.8]`** Cada tipo de mueble con **su silueta**: anaquel, cabecera, isla, caja y
  mostrador dejan de dibujarse idénticos. Por forma, **no por color**: la forma dice *qué es* y el
  relleno de los cuadros dice *cómo le va*, que son dos canales y no deben competir. De paso se
  retiró el `--action` que marcaba «mueble de dos caras» (el color de acción es del botón principal).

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
| UB.CR.1.5 | **Acomodo propuesto**: de las piezas y sus caras a una planta dibujable, sin pedirle nada a nadie. Sólo donde no hay NI UNA cara acomodada | ✅ | reproduce la topología que una persona acomodó a mano en Padre Hidalgo; control negativo: con una cara acomodada no propone nada |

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
| UB.CR.3.5 | **El croquis deja de esperar** a las ubicaciones: las dos preguntas salen juntas | ✅ | — | **medido en prod 2026-12-08: salen con 1 ms de diferencia; la cola valía ~552 ms en Abastos** |
| UB.CR.3.6 | **El croquis sigue a la zona**: antes desaparecía sin decir nada al cambiar de zona | ✅ | — | sin fallas nuevas |
| UB.CR.3.7 | **Se dibuja el acomodo propuesto**, rotulado como propuesta y con marco punteado | ✅ | `tablero` | sin fallas nuevas |
| UB.CR.3.8 | **Una silueta por tipo de mueble** (anaquel, cabecera, isla, caja, mostrador), por forma y no por color | ✅ | — | sin fallas nuevas |
| UB.CR.3.9 | 🔴 **El croquis dibujaba cada anaquel en una columna vertical**: `--ub-cols` sólo se declaraba dentro de la rejilla de pasillos | ✅ | — | sin fallas nuevas; **la pantalla viva NO MEDIDA** |
| UB.CR.3.10 | 🔴 **El fallo de lectura del croquis se leía como «este almacén no tiene croquis»**, con un botón que escribe encima | ✅ | — | sin fallas nuevas |
| UB.CR.3.11 | 🔴 **El croquis prometía flechas y no tiene `keydown`**: se quitó la promesa | ✅ | — | sin fallas nuevas |
| UB.CR.3.12 | 🔴 **El `[hidden]` del mapa no escondía nada** (un `display` de autor le gana al del navegador) | ✅ | — | sin fallas nuevas |
| UB.CR.3.13 | **La entrada en frío pedía las ubicaciones dos veces** (~646 ms contra el presupuesto de 500) | ✅ | — | **medido en prod: UNA sola petición de ubicaciones** |
| UB.CR.3.14 | 🔴 **Los trazos que significan iban a 1.27:1** (dos caras, no guarda códigos, propuesta): pasan a `--text-faint`, 5.28:1 | ✅ | — | **medido en la pantalla viva: 5.28:1** en el marco de la propuesta (Abastos) y en el trazo de dos caras (Padre Hidalgo) |
| UB.CR.3.15 | 🔴 **El cuadro del mapa medía 28 px de ancho** con el dedo (44 de alto): el ancho mínimo sube a 44 y la fila se desliza | ✅ | — | **medido a 390 px con puntero grueso: 44 × 44 el más chico de 160 cuadros, y la rejilla se desliza** |
| UB.CR.3.16 | 🔴 **La ayuda del código se anunciaba en cada tecla** (5 por código, 4 sobre un código a medias) | ✅ | — | prueba negativa ejercida |
| UB.CR.3.17 | **El salto al detalle ignoraba «menos movimiento»** | ✅ | — | sin fallas nuevas |
| UB.CR.3.18 | 🔴 **Lo tecleado en el panel del mueble se tiraba sin preguntar** (§10.8, estado sucio) | ✅ | — | prueba negativa ejercida |
| UB.CR.3.19 | **Retirar un mueble del croquis**: existía en el servidor desde `[UB.VN.5]` y la pantalla no tenía cómo llamarlo | ✅ | — | **el endpoint desde la pantalla, NO MEDIDO** |
| UB.CR.3.20 | **Los rótulos de acción al vocabulario** y la sucursal nombrada en vez de numerada | ✅ | — | `check:texto` en verde |

### C4 · El piso dice cómo le va (2026-12-08, pedido de Edgar: «que esté hecho para cuando se agreguen»)

> ⭐ Todo esto es **por almacén y derivado del código de ubicación**, así que una sucursal que capture
> su primera ubicación mañana lo tiene funcionando sin que nadie toque código.

| # | Item | Estado | Medido |
|---|---|---|---|
| UB.CR.4.1 | **Vista del trabajo de cada mueble** (`commercial.v_warehouse_fixture_activity`), grano (almacén, zona, pasillo, rack), ventana de 90 días | 🧪 | **149.9 ms** para Abastos con `EXPLAIN (ANALYZE)`; el filtro de almacén entra por el índice `ix_sales_daily_wh_date`. Control negativo en vivo: Canindo, sin ubicaciones, devuelve **0 renglones** |
| UB.CR.4.2 | **Endpoint aparte del croquis** (`GET /warehouse/locations/fixtures/actividad`): el dibujo no espera a la venta | 🧪 | misma llave de permiso que ver el catálogo (regla 20): no se inventa una clave nueva que después haya que repartir |
| UB.CR.4.3 | **Los tramos del color salen de la distribución real**, no de números redondos | 🧪 | Abastos 0.4 / 8.2 / 12.6 / 20.3 / 32.8 / 65.8 ventas al día · Yurécuaro 1.4 / 5.6 / 7.7 / 11.6 / 25.3 / 35.7. Seis tramos, ninguno vacío en ninguna de las dos |
| UB.CR.4.5 | **El número va en cada cuadro**, no sólo el color | 🧪 | es lo que sobrevive en Alto Contraste. Contraste del texto sobre su tramo: **6.47 · 4.91 · 8.14 · 12.13 · 15.71** (controles 21.00 y 4.48). ⚠️ El naranja del segundo tramo con texto blanco daba **3.56** y no pasaba AA: lleva texto oscuro |
| UB.CR.4.6 | **Lo no medido no es un tramo**: trazo punteado y «—», nunca un cero ni un color | 🧪 | prueba negativa ejercida en las dos puntas (contrato y pantalla), con su rojo verificado |
| UB.CR.4.7 | **Al cambiar de almacén o zona se tira lo medido** antes de pintar | 🧪 | sin esto, el croquis nuevo afirmaría el trabajo de la tienda anterior |
| UB.CR.4.8 | **La capa se prueba PINTADA**, no sólo sus funciones: el componente se monta y se mira el DOM | 🧪 | 7 casos sobre el croquis real (6 cuadros). Dos pruebas negativas con su rojo verificado: con la capa en «Estado» ningún cuadro lleva color de trabajo, y **las dos** puertas de «no se midió» —el rack ausente de la lista y el presente con cero productos— salen «—» y sin tramo. ⛔ No levanta backend (regla 3) |

⛔⛔ **Lo que esta capa NO publica, y por qué: unidades.** La maqueta del 7-dic pintaba «unidades
vendidas» por mueble. Medido el 8-dic en prod, la venta de 90 días trae **PZA (3.4 M), PAQ (2.8 M),
KG (457 mil), CJA, CUB y 11,226 renglones con la unidad sucia** («250», «400», «500»): sumarlas por
mueble suma piezas con kilos. El árbitro son las TRES unidades de
[`VERDAD_ABSOLUTA.md` §31](../../VERDAD_ABSOLUTA.md). Entonces el mueble se mide en **visitas**
—cuántas veces se vendió algo que vive ahí—, que no tiene unidad que mezclar y además es lo que
decide un acomodo.

⚠️ **Y lo que declara en vez de repartir:** medido en Abastos, **923 de 2,642** pares (mueble,
producto) son de productos que viven en **más de un mueble**; su venta se cuenta en los dos porque
nadie sabe de cuál se tomaron. La pantalla lo dice (ADR-056) en lugar de prorratear a ojo.

⚠️ **El reparto de la captura, medido el 8-dic**, que es lo que decide dónde se ve algo: Abastos
**90 muebles / 2,642 productos ubicados** · Yurécuaro **48 / 1,963** · Padre Hidalgo **2 / 41**.
Padre Hidalgo es la única con el croquis acomodado y casi no tiene productos ubicados: la capa ahí
sale casi vacía, y eso es trabajo de captura, no del código.

⚠️ **NO MEDIDO todavía:** la capa en la pantalla viva de producción (contraste real, tacto, Alto
Contraste, lector de pantalla) — se mide cuando esté desplegada.

⚠️ **Deja sin efecto a `UB.CR.0.1`** tal como estaba escrito: ese item proponía una vista de
velocidad sobre `analytics.product_sales_daily`, y la tabla que existe en prod es
`analytics.sales_daily`, ya agregada por (producto, almacén, día) y con su propia columna de veces
vendido. No hacía falta una vista más.

---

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

### C5 · El croquis en volumen (2026-12-08, abierto por Edgar: «sí, ábrelo»)

> El mismo croquis, dibujado con altura. **No es una pantalla nueva ni una ruta aparte**: es una
> tercera opción del interruptor que ya existe («Estado» · «Cuánto se trabaja» · **«En volumen»**),
> sobre los datos que la pantalla ya trajo. Cero peticiones nuevas — ver el riesgo de tiempo abajo.

#### ⭐ La métrica que abre el frente, medida hoy en prod (2026-12-08, sólo lectura)

| Almacén | Muebles del croquis | Ubicaciones | Pasillos | Altura que se deriva sola | Caras acomodadas a mano |
|---|---:|---:|---:|---|---:|
| **01 Padre Hidalgo** | 93 | 471 | 11 | sí, pareja: **77 de 93** tienen 5 niveles | **6 de 15** |
| **02 La Piedad Abastos** | 91 | 369 | 13 | sí, **irregular**: de 1 a 9 niveles | 0 de 4 |
| **04 Yurécuaro** | 56 | 324 | 8 | sí, pareja: **44 de 56** tienen 6 niveles | 0 de 14 |
| 00 CEDIS · 03 · 05 | 1 cada uno | 1–3 | 1 | no hay qué derivar | 0 |

⭐⭐ **El hallazgo que decide el frente: de las tres piezas que un volumen necesita, dos ya se
derivan y la que falta es UNA.**

| La pieza | ¿Existe hoy? | De dónde sale |
|---|---|---|
| **Dónde está en el piso** (fila, columna) | sí, **propuesta** | el acomodo automático de `[UB.CR.1.5]`; por eso el croquis plano ya se dibuja en las tres sucursales |
| **Qué tan alto es** (niveles) | sí, **derivada** | sale sola del código de ubicación: cada (zona, pasillo, rack) sabe cuántos niveles tiene. **Nadie la captura** |
| **A dónde mira** (`mira`) | ⛔ **no**: 6 de 35 caras, todas en Padre Hidalgo | hoy se asume por convención (nones arriba, pares abajo) |

⛔ **Y esa es exactamente la diferencia entre el plano y el volumen.** En el plano, la convención no
se nota: un cuadro es un cuadro. En volumen, **un mueble mirando al lado equivocado afirma algo
falso sobre la tienda** — y el que lo mire va a creer que así se camina ese pasillo. Por eso el
frente nace con la frontera declarada: **el volumen dibuja lo derivado y rotula la orientación como
propuesta**, con el mismo marco punteado de `[UB.CR.3.7]`, nunca como medida.

⚠️ **Las siluetas siguen sin denominador.** Sólo hay dos tipos de mueble dados de alta en toda la
suite —**anaquel (13)** y **cabecera (9)**—; isla, caja y mostrador no existen en ninguna sucursal.
Lo que `[UB.CR.3.8]` dejó dibujado para esos tres sigue **NO MEDIDO** y no se puede cerrar aquí.

⛔⛔ **El riesgo de tiempo se nombra antes de empezar, porque ya está medido en rojo.** El croquis
plano **no cumple** el presupuesto de 500 ms que pidió Edgar: el servidor tarda **553 y 573 ms** por
petición en Abastos y el primer pintado de la app son **1,660 ms** con 51 chunks. Un volumen que
agregue una petición, una librería de 3D o un lienzo que vuelva a dibujar en cada cuadro **empeora
un número que ya está mal**. Entonces el frente arranca con el techo escrito: **mismo dato, mismas
peticiones, y el volumen se mide contra el plano antes de cerrarse**.

| Item | Qué hace | Estado |
|---|---|---|
| UB.CR.5.1 | **La altura de cada mueble, derivada** (niveles por zona/pasillo/rack), sin que nadie la capture y sin pedir un dato nuevo | ⬜ |
| UB.CR.5.2 | **Tercera opción del interruptor, «En volumen»**, sobre los datos ya cargados: ninguna petición nueva | ⬜ |
| UB.CR.5.3 | **La orientación se ve propuesta**, no medida: marco punteado y rótulo, igual que `[UB.CR.3.7]` | ⬜ |
| UB.CR.5.4 | **El volumen no es el único camino**: todo lo que se alcanza en el plano se alcanza en volumen, con teclado y con lector; si no, el volumen es decoración | ⬜ |
| UB.CR.5.5 | **Medición antes/después contra el plano** (pintado, INP, peso del bundle). Si el volumen cuesta más de lo que el plano ya cuesta, **no entra** | ⬜ |
| UB.CR.5.6 | **Prueba negativa**: una sucursal sin acomodo (Yurécuaro) y una sin muebles (CEDIS) no dibujan un volumen inventado | ⬜ |

⛔ **Lo que este frente NO hace** (y conviene decirlo para que nadie lo espere): no captura la forma
del local, no mide distancias reales en metros, no propone reacomodos (eso es D4) y no inventa la
orientación que falta — la pide o la declara.

---

## 4. Decisiones

| # | Decisión | Recomendación |
|---|---|---|
| **D1** | ¿Se abre el frente, con qué dueño y qué fecha de cierre? | sí; sin dueño y fecha cae a ⏸️ solo |
| **D2** | ¿Empieza por Abastos o por las tres sucursales con mapa? | **Abastos sola**, y se extiende cuando esté en uso |
| **D3** | ¿Quién declara el punto de partida del recorrido de cada almacén? | el encargado del almacén; sin eso, el diagnóstico de distancia no se publica |
| **D4** | ¿El croquis muestra propuestas de reacomodo desde el día uno, o sólo diagnostica? | **sólo diagnostica**; proponer es el frente siguiente |
| ~~**D5**~~ | ¿Entra el modo isométrico en esta entrega o después? | ✅ **decidida por Edgar el 2026-12-08: «sí, ábrelo»**. El frente es C5, arriba |
| **D10** | ⛔ **¿Quién es el dueño de C5 y cuándo cierra?** Sin las dos, cae a ⏸️ sola (método §3.0b) | falta — **es de Edgar**, no la inventa el PM |
| **D11** | La orientación que falta (29 de 35 caras): ¿se **pregunta** al encargado o se **declara propuesta** y el volumen se dibuja igual? | declararla: pedirle a 3 sucursales que acomoden 240 muebles antes de ver nada es cómo murió el croquis la primera vez |
| **D12** | ¿El volumen **reemplaza** al plano o conviven como dos opciones del mismo interruptor? | conviven: el plano es el que ya se usa y el que cumple el teclado; el volumen se gana su lugar midiéndose contra él (`UB.CR.5.5`) |
| **D6** | ¿Se abre el frente de ocupación por hueco en paralelo? | sí, es lo que desbloquea la capa de llenado y la ubicación dirigida |

---

## 5. Riesgos y bloqueos

| Riesgo | Qué lo destraba |
|---|---|
| **El mapa miente por omisión:** 1,172 productos que se venden en Abastos no tienen ubicación | se declara en pantalla cuántos quedan fuera del mapa; no se esconde |
| **La capa de llenado no existe** (ocupación con 1 fila) | D6; mientras tanto se declara NO MEDIDA |
| **El almacén no es una rejilla perfecta** | UB.CR.1.2 dibuja huecos; si no alcanza, se captura la forma (y eso es otro frente) |
| **Un mapa bonito que nadie usa** | la pantalla nace con una pregunta y un diagnóstico, no como adorno; si en un mes nadie entra, se retira |
| ⛔ **El volumen encarece una pantalla que YA no cumple su presupuesto** (553 y 573 ms por petición, 1,660 ms de primer pintado) | `UB.CR.5.5`: se mide antes/después contra el plano y, si cuesta más, no entra |
| **El volumen afirma una orientación que nadie midió** (6 de 35 caras la tienen) | `UB.CR.5.3`: se rotula como propuesta, con el marco punteado de `[UB.CR.3.7]`; y D11 |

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
| 2026-12-07 | Medido que el croquis sólo se dibujaba en 1 de 8 almacenes (6 caras acomodadas de 34). `[UB.CR.3.5]` sin cascada · `[UB.CR.3.6]` el croquis sigue a la zona · `[UB.CR.1.5]` + `[UB.CR.3.7]` acomodo propuesto · `[UB.CR.3.8]` una silueta por tipo de mueble | Claude |
| 2026-12-07 | Auditoría de diseño de la pantalla entera: **4 🔴**, los cuatro verificados en el código y arreglados (`[UB.CR.3.9]`–`[UB.CR.3.12]`). Dos eran de `[UB.PL.11]` y el acomodo propuesto los habría repartido de 1 almacén a 6. Más `[UB.CR.3.13]`, que corrige lo afirmado al cerrar `[UB.CR.3.5]` | Claude |
| 2026-12-08 | Cerrado lo que la auditoría había dejado declarado y sin arreglar: contraste de los trazos que significan (`[UB.CR.3.14]`), ancho táctil (`[UB.CR.3.15]`), el lector hablando en cada tecla (`[UB.CR.3.16]`), movimiento reducido (`[UB.CR.3.17]`), lo tecleado que se perdía (`[UB.CR.3.18]`), el retiro de un mueble que el servidor ya sabía hacer (`[UB.CR.3.19]`) y el vocabulario de las acciones (`[UB.CR.3.20]`). **Queda abierto y es de Edgar:** D1 (dueño y cierre) y D9 (croquis + rejilla dibujan lo mismo) | Claude |
| 2026-12-08 | **En prod y medido en la pantalla viva.** Las dos peticiones salen con **1 ms** de diferencia (antes la segunda esperaba a la primera: la cola valía **~552 ms** en Abastos) y la de ubicaciones sale **una sola vez**. El croquis **ya se dibuja en La Piedad Abastos**, el piloto donde nunca se vio, rotulado como propuesta; en Padre Hidalgo **no** se propone nada, que es la negativa en vivo. Contraste de los trazos que significan: **5.28:1** (venían de 1.27). Tacto a 390 px con puntero grueso: **44 × 44** el más chico de 160 cuadros. Reflujo a **320 px**: la página no se desliza de lado. **Alto Contraste (`forced-colors`), medido por primera vez:** el croquis se sostiene —la forma sobrevive, el color no— y «dada de alta» sigue distinguiéndose de «sin dar de alta» por trazo sólido contra punteado (`[UB.RF.17]`); lo que se pierde es el **relleno del cuadro de la leyenda**, aunque la palabra queda al lado. ⛔ **Sigue NO MEDIDO:** lector de pantalla recorrido de verdad, INP, zoom al 400 %, y las siluetas de cabecera, isla, caja y mostrador (ningún almacén las tiene acomodadas todavía). ⛔ **El presupuesto de 500 ms NO se cumple** y lo que falta no es cola: el servidor tarda **553 y 573 ms** por petición en Abastos y el arranque de la app pone **1,660 ms** de primer pintado con 51 chunks | Claude |
| 2026-12-08 | **D5 decidida por Edgar («sí, ábrelo») y abierto el frente C5, el croquis en volumen.** Medido el mismo día en prod: de las tres piezas que un volumen necesita, **dos ya se derivan** —la posición la propone `[UB.CR.1.5]` y la altura sale sola del código de ubicación, sin que nadie la capture— y la que falta es **la orientación: 6 de 35 caras**, todas en Padre Hidalgo. 240 muebles dibujables entre las 3 sucursales con captura (01: 93 · 02: 91 · 04: 56). ⛔ Nace con el techo escrito: mismo dato, ninguna petición nueva, y se mide contra el plano antes de cerrarse, porque **el plano ya incumple los 500 ms**. **Espera a Edgar: D10 (dueño y cierre), D11 y D12** | Claude |
