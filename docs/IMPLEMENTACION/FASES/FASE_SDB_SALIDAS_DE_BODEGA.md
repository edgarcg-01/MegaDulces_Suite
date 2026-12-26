# Fase SDB — Salidas de bodega

> El método que la gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).

```
OBJETIVO: el almacenista registra todo lo que sale de la bodega, con su caducidad, y la sucursal sabe qué salió cada día
MÉTRICA:  salidas de bodega registradas por sucursal y día — HOY (2026-12-20): ninguna; no existe el registro, y
          cuánto sale de la bodega en un día es NO MEDIDO (Kepler no separa bodega de piso) → META: las 9 sucursales
          registran cada salida desde el 2027-01-08
CAPA TOPE: C4
ÁREA:      Comercial (Almacén)
DUEÑO:     pendiente de asignar en el Tablero PM
ESTADO:    🔨
```

**Es un submódulo propio de Almacén**, no una parte del inventario (Edgar, 2026-12-20: *«no debe ser únicamente del
inventario, debe ser un sub-módulo, y nosotros considerarlo»*). Se registra todo el año, haya inventario o no. El
inventario y las caducidades son **lectores** del registro, no sus dueños: lo consideran en sus propias rebanadas (§3).

Nace de la propuesta M8 del [anexo de preconteo](FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md#m8--registrar-lo-que-sale-de-la-bodega-en-vez-de-prohibirlo-propuesta-de-edgar-2026-12-20):
en vez de prohibir que algo salga de una bodega precapturada, se registra cada salida.

---

## 0. Ficha

| | |
|---|---|
| **Acto** | El almacenista registra lo que saca de la bodega: producto, cantidad con su unidad y su equivalente en piezas, caducidad, sucursal, quién y cuándo |
| **Quién** | Registra: el almacenista y el encargado de bodega, en su teléfono. Consulta la lista del día: el encargado de tienda y el supervisor (control) |
| **Cuándo** | Siempre, cada vez que algo sale de la bodega. No depende de ningún evento |
| **Tamaño (§A.5)** | Dos papeles: sí · escribe cantidades: sí · cambia un dato que otra pieza lee: no, en la rebanada 1 · submódulo nuevo: **sí** · evento con gente a la vez: no → **grande** |
| **Datos** | Producto y presentaciones del catálogo de Kepler por el ODS (el factor de la caja con su testigo de costo, ley 2); la sucursal; la caducidad que se captura. No copia nada, no escribe en Kepler y no mueve los lotes de caducidad (`commercial.stock_lots`) |
| **Heredado (ley 9)** | La búsqueda del producto de la recepción (`ReceivingBoxesService`, que el módulo de recepción publica); la captura de cantidad con unidad del conteo (`app-cantidad-contada`, sin cambios); la máscara de caducidad del andén. No se escribe otra |
| **Decisiones** | Firmadas por Edgar el 2026-12-20 como se recomendaron: D1 una caja sin fecha se registra «sin fecha» y queda declarada · D2 un error se cancela con motivo; nunca se edita ni se borra (ley 3) · D3 dos llaves, registrar y ver, repartidas por migración (ley 8) · D4 vive en el menú de Almacén como área propia |
| **Rebanadas** | 1 · el registro y la lista del día (§3). 2 · el inventario lo considera. 3 · las caducidades lo consideran. 4–8 · la caja como unidad: cada entrada y cada salida por su número (§3b, plan sin firmar) |
| **Pruebas** | Contra base real con el rol de la app: registrar, repetir sin duplicar, cancelar, sin permiso rechaza, otro tenant no ve, la app no edita ni borra, una caja de 24 = 24 piezas. Simulacro: un almacenista registra y cancela una salida de prueba en su sucursal |
| **Firma de Edgar** | 2026-12-20: «construyamos ya» |

## 1. Qué problema resuelve

Lo que sale de la bodega hacia el piso no queda escrito en ningún lado: Kepler tiene bodega y piso en el mismo almacén.
Sin ese registro no se sabe qué se surtió, qué caducidad pasó al piso, ni se puede precapturar la bodega antes de un
inventario sin prohibir que se surta el piso.

## 2. Qué NO incluye

- Mover existencia, ni en Kepler ni en la Suite. Es control.
- Mover los lotes de caducidad de bodega a piso (rebanada 3).
- Restar las salidas en el inventario (rebanada 2).

## 3. Las rebanadas

### `[SDB.1]` Rebanada 1 — el registro (construida el 2026-12-20) 🧪

| Capa | Qué quedó | Cómo se probó |
|---|---|---|
| C0 | `commercial.bodega_exits` (migración `20261220143438`): cantidad, unidad, factor y piezas calculados por el servidor; caducidad o «sin fecha» declarado (CHECK); llave única por tenant; estado registrada o cancelada con quién, cuándo y por qué; RLS forzada; la app sólo inserta y cancela (la migración revisa sus propios privilegios) | `salidas-de-bodega.it.spec.ts`, 11 casos contra Postgres local como `app_runtime`, en una transacción revertida |
| C1–C2 | Módulo propio `CommercialBodegaExitsModule` (`libs/commercial/src/lib/commercial-bodega-exits/`), que publica su servicio para los lectores. `GET commercial/bodega-exits/branches · /products · ?sucursal=&dia=` y `POST commercial/bodega-exits · /:id/cancel`. Las unidades salen de la escalera de Kepler con el árbitro del conteo y la recepción; una unidad sin factor confirmado guarda las piezas en blanco, nunca inventadas | Los 11 casos (caja de 24 = 48 piezas en 2 cajas, misma llave no duplica, sin fecha, unidad sin testigo, unidad que no existe, sin alcance no escribe, cancelar dos veces, otro tenant no ve, la app no edita ni borra); negativa: piezas a factor 1 pone 3 en rojo. `sdb1-salidas-de-bodega.metadata.spec.ts`: el submódulo arranca con su controlador, su servicio y sus llaves, fuera de la recepción; negativa: sin la exportación de la recepción, rojo |
| Llaves | `ALMACEN_SALIDAS_BODEGA_REGISTRAR` (almacenista, encargado de bodega) y `_VER` (encargado de tienda, supervisor), repartidas por la migración `20261220143439`, que se detiene si nadie alcanza la llave | Se mide al aplicarla en prod |
| C3 | Área «Salidas de bodega» en el menú de Almacén. `/almacen/salidas-bodega` (piso): escanear → producto con nombre completo y SKU → cantidad → caducidad o «Sin fecha» → «Registrar salida» → de vuelta al escaneo con el teclado cerrado; lo último registrado queda a la vista con «Cancelar salida». `/almacen/salidas-bodega/dia` (lista): cifras del día, lo más reciente arriba, canceladas con su motivo | `check:pantalla` 13/13 en las dos; `ngc` de las dos sin errores (control con un método inexistente: rojo). ⚠️ **Sin validación visual**: el front local no compila por cambios sin commitear de otra sesión; se mira sobre el paquete de prod al desplegar |
| C4 | Un almacenista lo usa en su sucursal | Pendiente |

### `[SDB.2]` Rebanada 2 — el inventario lo considera ⬜

La bodega al corte = precaptura − salidas registradas + lo recibido después. Lo diseña y lo decide el inventario
([anexo de preconteo, M7 y M8](FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md)); este módulo sólo publica el dato.
Después del 29 de diciembre.

### `[SDB.3]` Rebanada 3 — las caducidades lo consideran ⬜

Qué caducidad pasó al piso y qué queda en bodega cerca de vencer. Pide decidir si la salida mueve el lote de
`commercial.stock_lots` o sólo se cruza con él. ⭐ Para lo que trae etiqueta de caja, la respuesta la da el §3b: la
caja es el lote.

## 3b. La caja como unidad — cada entrada y cada salida por su número (plan, 2026-12-20) ⬜

> **Pedido de Edgar (2026-12-20):** *«¿cómo podemos identificar cada entrada y cada salida de las cajas de bodega?»*, con
> su ejemplo: *«el sistema tiene 5 cajas con caducidad de febrero y 5 de marzo; ¿cómo sabremos cuál caja sacaron a
> tienda?»*. Y: *«desglósalo y agrégalo como un submódulo de almacén, planéalo de forma adecuada, entendiendo la
> necesidad y lo que pueda cubrirse»*. ⛔ **Es plan: no hay código hasta el «sí» de Edgar** (tamaño grande, §A.5).

### La necesidad

La rebanada 1 sabe **qué producto** salió y con **qué caducidad dijo** el almacenista. No sabe **qué caja**. Con 5 cajas
de febrero y 5 de marzo del mismo producto, si sale una, el registro por producto obliga a que la persona capture la
fecha a mano (y puede equivocarse) y no deja saber cuáles cajas siguen en bodega. Lo que hace falta:

1. **Que la salida diga cuál caja fue**, sin capturar nada: la caducidad ya está en la caja desde que entró.
2. **Saber qué cajas quedan en bodega**, con su caducidad, para sacar primero la más vieja.
3. **Encontrar la caja que salió sin registro**, para que el registro no se vuelva una lista en la que nadie cree.

### Lo que ya existe y se reusa (ley 9)

| Pieza | Qué da | Dónde |
|---|---|---|
| El **número de caja** (`4000000001…`) | La identidad de cada caja desde que entra: producto, sucursal, unidad y factor, caducidad, día de recepción, OC o traspaso de origen | `commercial.receiving_boxes` ([PQ.112.12], [PQ.199]) |
| Su **historia** y **dónde está** | `commercial.receiving_box_events` (impresa, reimpresa, caducidad corregida, anulada, traspasada) y `sucursalActualSql` | `receiving-boxes.service.ts` |
| El **escaneo del número** encuentra el producto en cualquier buscador | `sqlClavesDeCodigoDeBarras` → `esNumeroDeCaja` | `libs/platform-core/src/lib/kepler/codigo-de-barras.ts` |
| La **salida de bodega** con llaves, cancelación con motivo e idempotencia | rebanada 1 | este módulo |

⛔ **No se crea otra tabla de cajas ni otro registro de salidas**: la salida por caja es una salida de esta fase que
además nombra su caja.

### Lo que puede cubrirse, y lo que no (medido en prod el 2026-12-20)

| Caso | ¿Se identifica por caja? | Cómo |
|---|---|---|
| Caja recibida en «Recibir compra» desde el 16-dic (hoy sólo Padre Hidalgo) | **Sí** | Trae número desde que entró |
| Traspaso con etiqueta de la Suite, o etiquetado al cerrar la carga ([PQ.199]) | **Sí** | Mismo número, viaja con la caja |
| Caja que ya estaba en bodega antes del 16-dic, sin etiqueta | **No**, sólo por producto | La rebanada 1, con su caducidad capturada. Se agota sola con el tiempo, o se etiqueta (D7) |
| Caja recibida con «No trae» caducidad | **Sí la caja**, sin fecha | Cuatro de cada diez cajas etiquetadas entraron así: la caja se sigue y su caducidad se declara «sin fecha», nunca se inventa |
| Caja abierta en bodega para sacar piezas | Hasta que se abre | Sale como «abierta» (D5); lo suelto sigue por producto |
| Sucursal que todavía no recibe por escaneo | **No** | Por producto, hasta que reciba con etiqueta |
| Existencia de bodega contra Kepler | **No hay testigo en Kepler** | Kepler tiene bodega y piso en el mismo almacén. El testigo es el **recorrido por escaneo** (SDB.6) |

Hoy no hay ningún producto con cajas de dos caducidades distintas en bodega: el ejemplo de febrero y marzo **todavía no
ocurrió con datos**, y se mide cuando ocurra. Y desde el 16-dic **no se ha dado de alta ningún lote** en
`commercial.stock_lots`: en lo recibido por escaneo, la caducidad ya vive en la caja.

### Las rebanadas (cada una C0 → C4, delgada)

| # | Rebanada | Qué cambia | Prueba que la cierra |
|---|---|---|---|
| `[SDB.4]` | **Salida por caja** | En `/almacen/salidas-bodega`, escanear un número de caja registra **esa caja**: 1 caja con su factor, la caducidad **de la caja** (no se pregunta) y la salida queda ligada a ella. Una caja que ya salió se rechaza diciendo cuándo y quién la sacó; cancelar la salida la devuelve a bodega. C0: la salida nombra su caja (columna nueva, nula para lo que sale por producto) con **una sola salida viva por caja** (índice único parcial), y la historia de la caja suma `salio` y `salida_cancelada`. Escanear el código del producto sigue como hoy | Contra base real como `app_runtime`: escanear dos veces la misma caja no duplica; cancelar y volver a sacar funciona; la caducidad guardada es la de la caja; una caja anulada o de otra sucursal se rechaza. Negativa: sin el índice único, la doble salida pasa |
| `[SDB.5]` | **Qué queda en bodega, y la más vieja primero** | Por producto: las cajas en bodega agrupadas por caducidad («5 de febrero · 4 de marzo»), las «sin fecha» aparte. Al escanear una caja más nueva habiendo una más vieja del mismo producto, **avisa** antes de registrar (D6) | La cuenta por caducidad = cajas que entraron − cajas que salieron, para cada producto; un caso con febrero y marzo |
| `[SDB.6]` | **Recorrido por escaneo** (el testigo) | Se escanean las cajas que están físicamente en la bodega; el sistema dice **cuáles faltan** (salieron sin registro) y cuáles aparecen sin estar (entraron sin registro). Cada faltante se resuelve con una acción del sistema (registrar su salida con motivo), nunca editando | Un recorrido de prueba con una caja escondida: aparece como faltante, por número, producto y caducidad |
| `[SDB.7]` | **Las otras salidas** | El traspaso ya cambia la caja de sucursal cuando el destino la recibe (`traspasada`, [PQ.199]; dónde está una caja lo dice `sucursalActualSql`); falta que **salga del origen al cargarla**. El checado de un pedido de mayoreo la marca vendida, y la merma sale con motivo. Cada una en la pantalla donde ya se escanea | Por camino: la caja escaneada en ese documento deja de estar en bodega |
| `[SDB.8]` | **Lo que no tiene etiqueta** (si D7 = etiquetar) | Al acomodar o en el recorrido, una caja sin número se etiqueta: producto + caducidad → número nuevo | La caja etiquetada aparece en SDB.5 |

**Los tres controles (ley 4):** la suma (en bodega = entraron − salieron, por producto y caducidad) · uno por documento
(cada salida, recepción o carga dice sus cajas) · el testigo externo (el recorrido de SDB.6; Kepler no separa bodega).

### Decisiones de Edgar (con recomendación)

| # | Pregunta | Recomendación |
|---|---|---|
| D5 | Una caja que se abre en bodega, ¿se descuenta pieza por pieza o sale como «abierta»? | **Sale como «abierta»** y deja de seguirse como caja; lo suelto va por producto. Descontar piezas pide escanear cada pieza |
| D6 | Si sacan una caja más nueva habiendo una más vieja, ¿se frena o se avisa? | **Se avisa y deja seguir con un toque** («Sacar ésta de todos modos»), y queda marcado. Frenar detiene el surtido cuando la vieja está tapada. ✅ **Tomada el 2026-12-21** con la recomendación, al pedir Edgar la siguiente rebanada |
| D7 | Lo que está en bodega sin etiqueta, ¿se etiqueta? | **Poco a poco, al acomodar o en el recorrido** (SDB.8). No en el inventario del 28-dic: está en veda |
| D8 | ¿Por qué salida empezar? | **Surtido a tienda** (SDB.4 + SDB.5): es la del ejemplo y la que más se repite. Traspasos y mayoreo después |
| D9 | ¿Dónde se prueba primero? | **Padre Hidalgo**, la única sucursal con cajas etiquetadas; se puede apagar por sucursal (ley 15) |

### Calendario

⛔ **Veda:** la bodega de Padre Hidalgo entra al inventario del 28-dic (veda desde el 19). Se construye y se prueba en
el CI y en una copia; **a Padre Hidalgo no llega nada antes del 30-dic**. Orden propuesto: SDB.4 y SDB.5 juntas (una
semana), después SDB.6, después SDB.7 y SDB.8.

### `[SDB.4]` construida el 2026-12-20 🧪

Edgar, 2026-12-20: *«sí, arranca con la salida por caja»* (D8). D5–D7 y D9 se deciden con su rebanada.

| Capa | Qué quedó | Cómo se probó |
|---|---|---|
| C0 | Migración `20261220213119_sdb4_salida_por_caja`: `bodega_exits.box_id` (nulo, apunta a la caja), `ux_bodega_exits_caja_viva` (una salida viva por caja), `bodega_exits_caja_es_una` (`cantidad = 1`). Aditiva; revisa que la app no pueda cambiar `box_id` | `salidas-de-bodega.caja.it.spec.ts`, 10 casos contra Postgres local como `app_runtime`, transacción revertida. Negativa: sin el índice, la base acepta dos salidas vivas de la misma caja y la prueba da rojo |
| C1–C2 | `POST commercial/bodega-exits/box` (`{request_key, sucursal, numero_caja}`, llave de registrar): el producto, la unidad, el factor, las piezas y la caducidad salen de la caja; se rechaza la caja anulada, la de otra sucursal (dónde está la dice `sucursalActualSql`), la que no existe y la que ya salió («ya salió el 20/12 a las 17:05; la registró …»). La misma llave no duplica. Cada salida dice `numero_caja` | Los 10 casos (febrero sigue en bodega cuando sale marzo, misma llave, ya salió, cancelar y volver a sacar, sin fecha, anulada, otra sucursal, no existe, otro tenant, la app no cambia la caja). Negativa: sin la revisión del servidor, la prueba de «ya salió» da rojo. La rebanada 1 sigue en verde (11/11) |
| C3 | En `/almacen/salidas-bodega`, escanear una etiqueta de caja registra su salida en ese momento, sin pedir cantidad ni caducidad, y deja el campo listo para la siguiente; un código de producto sigue como antes. La lista del día dice «Caja …» | `salidas-de-bodega.caja.spec.ts` (3); negativa: sin la rama de la caja, rojo. `ngc` sin errores; `check:pantalla` 0 nuevas. Mirada a 390 px (volcado del componente, sin la fuente de iconos) |
| C4 | Un almacenista de Padre Hidalgo saca cajas escaneándolas | En prod desde el 2026-12-20 (Edgar: *«empújalo hoy y aplica la migración»*). Sin uso real medido todavía |

### `[SDB.5]` construida el 2026-12-21 🧪

Edgar, 2026-12-21: *«arranca con la siguiente rebanada de salidas por caja»*. D6 con su recomendación: se avisa y se deja
seguir con un toque, y la salida queda marcada.

| Capa | Qué quedó | Cómo se probó |
|---|---|---|
| C0 | Migración `20261221091323_sdb5_la_mas_vieja_primero`: `bodega_exits.skipped_box_id` (nulo, la caja más vieja que quedó), `bodega_exits_mas_vieja_es_de_caja` (sólo en una salida por caja, y nunca la misma caja). Aditiva; revisa que la app no pueda cambiarla | `salidas-de-bodega.mas-vieja.it.spec.ts`, 8 casos contra Postgres local como `app_runtime`, transacción revertida |
| C1–C2 | «En bodega» = caja vigente, que está en la sucursal (su último traspaso, DT43) y sin salida viva. `GET commercial/bodega-exits/boxes?sucursal=&sku=` da sus cajas por caducidad, la más vieja primero y «sin fecha» al final. `POST …/box` contesta 409 `HAY_UNA_MAS_VIEJA` (con la más vieja, cuántas y las dos fechas) si queda una más vieja del producto, y no registra; con `skip_older` la saca y guarda cuál quedó. Una caja «sin fecha» no se compara. La salida por caja devuelve lo que queda | La cuenta por caducidad = entraron (o llegaron por traspaso) − salieron, con febrero y marzo; marzo avisa y no registra; con la misma llave y `skip_older` sale marcada; «sin fecha» no avisa; cancelar devuelve la caja a la cuenta; la caja que se fue por traspaso no cuenta. Negativas: sin el aviso, 3 en rojo; midiendo la sucursal sin el traspaso, 5 en rojo. SDB.1 y SDB.4 siguen en verde (29/29) |
| C3 | En `/almacen/salidas-bodega`: el aviso «Hay una caja más vieja» con las dos fechas, «Sacar esta caja» y «No sacarla»; escanear la más vieja lo quita. Tras sacar una caja, «Con etiqueta quedan en bodega: …». Al escoger un producto, sus cajas con etiqueta en bodega. La lista del día marca «Había una más vieja: caja …» | `salidas-de-bodega.mas-vieja.spec.ts` (4); negativa: sin la rama del aviso, 2 en rojo. `ngc` sin errores; `check:pantalla` 0 nuevas. Mirada a 390 px (volcado del componente, sin la fuente de iconos) |
| C4 | Un almacenista de Padre Hidalgo saca la más vieja primero | Pendiente. Hoy no hay en prod ningún producto con cajas de dos caducidades: el aviso no va a saltar hasta que ocurra |

⚠️ **Cambió una prueba que ya existía:** la primera de `salidas-de-bodega.caja.it.spec.ts` (SDB.4) saca marzo habiendo
febrero; con D6 eso avisa, así que ahora la saca con `skip_older`. El resto de esa prueba no cambió.

**Lo que no cubre:** las cajas sin etiqueta (no se cuentan ni se comparan; el rótulo dice «con etiqueta»); la caja que va
en una carga de traspaso sigue contando en el origen hasta que el destino la recibe (SDB.7).

## 4. Riesgos

- **Una salida que nadie registra no se ve.** En el inventario, el sello sigue como testigo: roto sin salida registrada
  es la alarma.
- **Cuánto se registra al día: NO MEDIDO** hasta que se use. Se mide en la primera semana.

## 5. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-20 | Ficha y rebanada 1 construida, primero como `[ICR.SB.1]` dentro del anexo de preconteo; el mismo día, a pedido de Edgar, pasa a submódulo propio de Almacén con su fase, su código `[SDB]` y su módulo en el servidor. Sin empujar | Claude, pedido por Edgar |
| 2026-12-20 | §3b: plan de la caja como unidad (SDB.4–SDB.8), con lo que cubre y lo que no, medido en prod; decisiones D5–D9 abiertas. Sin código | Claude, pedido por Edgar |
| 2026-12-20 | `[SDB.4]` salida por caja construida y probada (C0–C3); sin empujar | Claude, pedido por Edgar |
| 2026-12-21 | `[SDB.5]` qué queda en bodega y la más vieja primero, construida y probada (C0–C3); D6 tomada con su recomendación | Claude, pedido por Edgar |
