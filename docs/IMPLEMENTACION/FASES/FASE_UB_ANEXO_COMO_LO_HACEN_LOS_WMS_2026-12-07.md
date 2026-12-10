# Anexo UB — Cómo lo hace un WMS serio, y qué nos falta para hacerlo

**Fecha:** 2026-12-07 · **Pedido por:** Edgar — *«un análisis de cómo lo hacen ellos para hacerlo
nosotros, pero generando un módulo altamente sofisticado en cuanto a herramientas; no quiero algo
simple por cumplir»*.

**Nivel de evidencia:** B — todas las cifras de «lo nuestro» salen de consultas de **sólo lectura**
a producción corridas hoy, con el `system_identifier` verificado antes de medir. Lo de «ellos» es
nivel documental: literatura de proveedores, que se cita como práctica, nunca como medición.

> **Lo que este anexo concluye, en una línea:** podemos construir hoy, con dato real, **cuatro de
> las seis herramientas** de un WMS serio. Las otras dos no están frenadas por sofisticación: están
> frenadas porque **no sabemos cuánto hay en cada ubicación**. Esa tabla tiene **una fila**.

---

## 1. Las seis herramientas de un WMS, y de qué se alimenta cada una

Lo que distingue a un sistema de ubicaciones de verdad no es que dibuje el almacén: es que **decide
por la persona**. Son seis mecanismos, y cada uno exige un dato concreto. Esta es la lista contra la
cual conviene medirnos, porque es la misma en todos los productos del mercado.

| # | Herramienta | Qué hace | De qué se alimenta |
|---|---|---|---|
| **H1** | **Acomodo por velocidad (ABC)** | ordena los productos por cuánto se mueven y manda los que más salen a los lugares más cómodos | historial de salidas por producto |
| **H2** | **Acomodo por volumen (cubo)** | refina lo anterior con el tamaño: lo chico y muy pedido gana la zona de oro | medidas físicas del producto |
| **H3** | **Afinidad** | lo que casi siempre se pide junto, se guarda junto | renglones de pedidos |
| **H4** | **Ubicación dirigida** | al guardar mercancía, el sistema **dice dónde**, no pregunta | reglas + ocupación real de cada hueco |
| **H5** | **Recorrido óptimo** | ordena la lista de surtido para que se camine una sola vez | geometría del almacén y secuencia de paso |
| **H6** | **Conteo cíclico** | cuenta un pedazo cada día en vez de parar todo una vez al año | calendario por clase + disparadores por evento |

Dos cosas que la literatura repite y que conviene robar enteras:

- **El acomodo se recalcula solo, en ventana móvil** (típicamente 90 días), y se corre de noche. Pero
  **sólo se mueve mercancía cuando el ahorro de caminata supera el costo de moverla** — con un umbral
  explícito, para no andar reacomodando el almacén cada semana.
- **El conteo cíclico sustituye al inventario total para operar, no para auditar.** Los programas
  maduros se citan en 95–97 % de exactitud, contra menos de 85 % cuando sólo hay conteo anual. Pero
  todas las fuentes advierten lo mismo: **por debajo de 90 % no sirve contar más seguido, sirve
  encontrar la causa.** Y si se va a quitar el conteo total, eso lo autoriza el auditor, no el
  sistema.

⚠️ Toda la literatura disponible es material de proveedor. Ninguna fuente primaria describe el
algoritmo que corre dentro de un producto concreto. Se toma como práctica común, no como verdad.

---

## 2. Lo nuestro, medido hoy en producción

### 2a. El mapa existe, y en tres sucursales es real

| Sucursal | Ubicaciones vivas |
|---|---:|
| 01 | 471 |
| 02 · La Piedad Abastos | 369 |
| 04 | 324 |
| 05 | 3 |
| 00 y 03 | 1 cada una |

Tres sucursales tienen almacén mapeado de verdad; tres tienen una ubicación simbólica, que para
efectos prácticos es **no tener mapa**.

### 2b. La asignación producto↔ubicación también existe

**4,861 asignaciones vivas** sobre **2,711 productos distintos**, en toda la empresa.

### 2c. ⭐ La velocidad SÍ se puede calcular hoy

`analytics.product_sales_daily` tiene **2,156,273 renglones** y llega **hasta ayer**. Medido sobre
Abastos, en los últimos 90 días:

| | |
|---|---:|
| Productos con ubicación asignada | 2,160 |
| …de ésos, con venta en 90 días | **2,010 (93 %)** |
| Productos con venta en 90 días | 3,182 |
| **Productos que se venden y NO tienen ubicación** | **1,172 (37 %)** |

Dos lecturas, y las dos importan:

1. **H1 es construible hoy.** El 93 % de lo que está acomodado tiene con qué calcular su velocidad.
   No hace falta ningún dato nuevo.
2. **Más de un tercio de lo que se vende no está en el mapa.** Un acomodo inteligente que sólo ve
   dos tercios del movimiento optimiza una parte y deja la otra invisible. Esto se arregla
   asignando, no programando.

### 2d. ⛔ Lo que no tenemos, y es lo que frena

| Falta | Medición | A qué herramienta mata |
|---|---|---|
| **Cuánto hay en cada ubicación** | `commercial.stock_lot_locations` tiene **1 fila** | **H4** por completo; y el croquis sólo puede pintar «hay algo / no hay nada», nunca «está lleno» |
| **Medidas físicas del producto** | no existe columna de alto, ancho, largo ni peso en ninguna tabla propia | **H2** por completo |
| **Coordenadas físicas del rack** | lo único con coordenadas son las **sucursales** (latitud y longitud); del rack sólo hay pasillo, rack y nivel | **H5** se queda en secuencia, no en distancia |
| **Qué pasó en cada surtido, renglón por renglón** | `presale_picks` guarda **809** surtidos con reporte desde el 23-oct, pero el reporte sólo trae **totales** (antes, después, ajustado, quitado, sustituido) | **H5** no se puede medir ni mejorar: no hay tiempo por renglón ni recorrido |

⭐ **El hallazgo central de este anexo:** lo que nos separa de un WMS serio **no es sofisticación de
software**. Es que el auxiliar de ubicaciones —la tabla que diría cuánta mercancía hay en cada
hueco— **nunca se llenó**. Sin eso, ninguna herramienta puede decir «guarda esto aquí», porque el
sistema no sabe si ahí cabe.

---

## 3. El veredicto, herramienta por herramienta

| | Herramienta | Veredicto | Por qué |
|---|---|---|---|
| **H1** | Acomodo por velocidad | ✅ **construible hoy** | la venta diaria por producto y almacén existe y llega hasta ayer |
| **H3** | Afinidad | ✅ **construible hoy** | se deriva de los renglones de pedidos, que sí están |
| **H6** | Conteo cíclico | ✅ **construible hoy** | el calendario sale de la clase ABC de H1; los disparadores por evento (hueco en cero, existencia negativa) ya son datos que tenemos |
| **H5** | Recorrido | 🟡 **a medias** | la secuencia serpentina ya existe y ordena la lista; **optimizar de verdad** pide distancias y tiempos que no medimos |
| **H4** | Ubicación dirigida | ⛔ **bloqueada** | sin ocupación por hueco, el sistema no puede decir dónde cabe |
| **H2** | Acomodo por volumen | ⛔ **bloqueada** | no hay medidas físicas de producto, y el factor de caja que tenemos discrepa fuerte con el ERP |

**Tres de seis se pueden construir ya, con dato que llega hasta ayer.** Eso es un módulo sofisticado
de verdad, no uno por cumplir — y ninguna de las tres necesita que alguien capture nada nuevo.

---

## 4. La propuesta, por capas

Siguiendo el método del repo: una capa no sube hasta que la de abajo está verificada.

### C0 · El dato que falta (lo primero, porque desbloquea dos herramientas)

- **C0.1 — Llenar la ocupación por ubicación.** Que cada movimiento de guardado y de surtido escriba
  cuánta cantidad queda en ese hueco. Es el cimiento de H4 y de todo croquis que quiera pintar
  llenado.
- **C0.2 — Capacidad declarada del hueco.** Mientras no haya medidas de producto, la capacidad se
  declara por nivel (cuántas tarimas o cuántas cajas caben) en vez de calcularse. **Declarado es
  honesto; calculado con un factor que discrepa, no.**
- **C0.3 — Cerrar el hueco del mapa:** los 1,172 productos que se venden sin ubicación.

### C1 · El motor

- **C1.1 — Clase de movimiento por producto y sucursal**, en ventana móvil de 90 días, recalculada de
  noche, con decaimiento para que lo reciente pese más.
- **C1.2 — Afinidad**: qué se pide junto, derivado de los renglones de pedido.
- **C1.3 — Propuesta de acomodo**, con **umbral explícito**: no se propone mover nada si el ahorro no
  supera el costo de moverlo. Toda propuesta dice de dónde, a dónde y por qué.
- **C1.4 — Calendario de conteo cíclico** por clase, más disparadores por evento.

### C2 · Lo que la API publica

Cada cifra con su universo y su fecha de cálculo. Ninguna propuesta se ejecuta sola: se propone, una
persona confirma, y lo que se ejecutó queda con nombre y hora.

### C3 · Las pantallas

**Son dos pantallas, no cuatro.** Al declarar el tipo de cada una (convención firmada el 2026-12-07,
[`TIPOS_DE_PANTALLA.md`](../../TIPOS_DE_PANTALLA.md)) se ve que la primera versión de este anexo
partía de más y confundía una de ellas:

| Pantalla | Tipo | La pregunta que trae la persona |
|---|---|---|
| **El croquis del almacén, con su capa de color** | `tablero` | «¿dónde está todo y dónde meto la mano?» |
| **La bandeja de propuestas de reacomodo** | `bandeja` | «¿qué me toca mover hoy?» |

- **El croquis y el mapa de calor son la MISMA pantalla.** Movimiento, ocupación y antigüedad son
  capas de color sobre el mismo dibujo; partirlas obligaría a la persona a cambiar de pantalla para
  comparar lo que debería ver junto. El tipo `tablero` cubre explícitamente el caso: «cifras, **mapa**
  o monitor en vivo para decidir dónde intervenir».
- **La vista isométrica no es una pantalla**, es una forma de dibujar ese mismo tablero en escritorio.
- **Configurar el croquis** —dar de alta y de baja ubicaciones— **ya tiene su pantalla**: la de
  Ubicaciones que existe hoy, que es un `catalogo`. No se construye nada nuevo para eso.
- **Lo que se usa caminando** (ubicar, surtir, contar) es `piso`, y ahí el croquis **no** es la
  pantalla: la pantalla es «ve a tal nivel y confirma», un renglón a la vez. Un mapa completo en el
  teléfono, de pie y con guantes, estorba más de lo que ayuda.

⛔ **El isométrico es para supervisar, no para operar.** En proyección isométrica los rectángulos se
vuelven rombos, las etiquetas se inclinan y los objetivos táctiles se deforman — lo contrario de lo
que necesita alguien con guantes en un teléfono. Se hacen las dos vistas, cada una en su lugar.

### Herramientas de dibujo

Para el croquis **no se adopta librería de diagramas**: la proyección isométrica de una rejilla es
una transformación de pocas líneas y ya tenemos la rejilla en el código de ubicación. Si algún día
hiciera falta, las opciones vivas son JointJS (MPL-2.0) y `@elchininet/isometric` (Apache-2.0, SVG,
sin framework). Isoflow y FossFLOW están descartados: son React. Isomer está muerto desde 2016.

---

## 5. Decisiones que necesitan firma

| | Decisión | Recomendación |
|---|---|---|
| **D1** | ¿Se abre este frente, y con qué dueño y fecha de cierre? | sí, pero empezando por C0.1 |
| **D2** | ¿Quién captura la capacidad declarada de cada nivel, y con qué unidad? | el encargado de cada almacén, en tarimas o cajas |
| **D3** | ¿El reacomodo se **propone** y una persona confirma, o se ejecuta solo? | se propone; nadie mueve un almacén por una sugerencia automática |
| **D4** | ¿El conteo cíclico reemplaza al inventario total, o convive? | convive hasta que el auditor diga otra cosa |
| **D5** | ¿Entra la vista isométrica en el alcance, o sólo la planta? | la planta primero; la isométrica cuando la planta esté en uso |

---

## 6. Lo NO MEDIDO

| Qué | Qué haría falta |
|---|---|
| Cuánto se camina hoy por surtido | medir tiempos por renglón, que hoy no se guardan |
| Si el acomodo actual es malo, y cuánto | se puede estimar con la secuencia una vez que H1 exista |
| Exactitud real de la existencia por ubicación | imposible hasta que la ocupación se llene |
| Cuántos niveles están llenos | imposible por lo mismo |

⚠️ Las lecturas a producción se hicieron con el usuario administrador de la base, que **ve todos los
inquilinos**. Para conteos globales es lo correcto; no prueba qué vería la aplicación con sus propios
permisos.
