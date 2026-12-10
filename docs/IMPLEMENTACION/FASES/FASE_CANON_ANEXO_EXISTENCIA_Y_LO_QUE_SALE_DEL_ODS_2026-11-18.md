# Anexo CANON.7 — La existencia y todo lo que puede salir del ODS (medido el 2026-11-18)

> **Pedido, literal (Edgar, 2026-11-18):** «los imports no deben de existir» · «revisa qué puede salir del ODS que hoy
> no está saliendo» · «resolvamos existencia y todo lo que pueda salir del ODS».
>
> **Estado:** C0 medido (este documento). `[CANON.7.1]` ✅ **en prod desde el 2026-11-19** (las 9 sucursales en 29–57 ms
> leídas con RLS, antes 10.5–14 s); **7.2, 7.3 y 7.4a/b/c/e también en prod** (medido el 2026-11-25, §5): falta prender el interruptor de 7.4c, y 7.4d y 7.5 sin construir. Se cuelga de la excepción de cupo que Edgar firmó para CANON (anexo
> `FASE_CANON_ANEXO_RETIRO_IMPORTERS_2026-11-05.md` §8); items `[CANON.7.N]`.
>
> ⭐ **Corrección del 2026-11-19 (§2.1 y §3):** la vista no era lenta por RLS sino por un **estimado**. Se arregla con una
> estadística y sin tabla nueva: el diseño de «existencia mantenida por cambio en la cola de CANON.6.21» queda descartado.
>
> **Cómo se midió:** horario vivo del pod `feeds-cron` (igual al del repo) y el loop `feeds-livefast`; código con `git grep`;
> prod en sólo lectura (`system_identifier` 7688376744939610156), una parte como `postgres` y la que importa como un rol
> **sin** superusuario ni `BYPASSRLS` (el que pinta lo que vive la app); el consolidado por el túnel del 5433 (`system_identifier`
> 7644631598664073265, con venta de hoy).

---

## 1. Lo que hoy NO sale del ODS y podría

46 pasos activos en la ingesta (8 carriles + 9 sueltos). Los que leen OTRA fuente aunque el dato ya está en el ODS:

| Frente | Hoy sale de | Lo medido | Destino |
|---|---|---|---|
| **Venta** — `import-sales-fact` (loop de 60 s + nocturno) → `analytics.sales_daily`, raíz de Pedido | `mart.ventas_enriched` | 30 días: **92.8 %** del importe es venta de las 8 sucursales de Kepler y **7.2 %** el push de las camionetas (`ruta_*`). Control 7 días contra `analytics.v_kepler_sales_lines`: 8 Esquinas, Canindo y Morelia Abastos **idénticas al centavo** (21/21 sucursal-días, mismos renglones); Padre Hidalgo difiere exactamente por sus almacenes de ruta `01-001`…`01-006` (17-nov: $123,254 vs $123,255), que **sí están en `kepler_ods.kdm1`** (202 documentos ese día) pero la vista los excluye (`btrim(h.c1) = btrim(h.sucursal)`) | vista/tabla por evento que una por `warehouses.kepler_code` (las rutas `RUTA-NN` ya tienen `01-00N`) — es `[PQ.61]` (venta diaria de Kepler por evento, migración sin versionar) más el push (D4) |
| Mismos datos del mart: `rotation-from-consolidado`, `top-sellers-from-consolidado`, `customer-sales` | `mart.ventas` | = la venta de arriba | se derivan de la misma venta |
| **ContPAQi** — `contpaqi-polizas`, `-bank-movements`, `-ledger`, `-suppliers`, `-cfdis` (×2 agendas), `derivar-reglas` | SQL Server directo | `contpaqi_ods` vivo desde `[CANON.6.21]`/D15 (202 tablas, 5 GB, escrito hoy) con `ct_polizas`, `ct_movimientospoliza`, `ct_saldoscuentas`, `ct_proveedores`, `ct_bancos`, `add_comprobante`… | repuntar a `contpaqi_ods` (de la sesión de CANON) |
| **Existencia** — `import-branch-stock-live` (cada 15 min) → `commercial.stock` | réplica directa `md.kdil` | §2 | §3 |
| Mixtos: `product-sales-daily`, `expenses-polizas`, `ledger-chain`, `reconcile-route-provenance` | ODS **y** réplica directa `md.*` | — | quitar la mitad `md.*` |

**No está en el ODS:** sólo el push de las camionetas (`route-push-lines`, `route-push-monthly`, `canindo-routes-monthly`,
`reconcile-route-provenance`) → D4 (Edgar, 2026-11-17: «sí, hagamos lo del ODS»).

---

## 2. Existencia: el dato sale entero del ODS (C0)

`commercial.stock` vs `analytics.v_erp_stock_on_hand` (vista sobre `kepler_ods.kdil`), celda por (almacén, producto):

| Caso | Celdas | Con existencia |
|---|---:|---:|
| Igual | 31,714 | 22,070 |
| Sólo en la copia | 27,100 | **3,347** |
| Sólo en el ODS | 1,458 | 241 |
| Distinto | 302 | 302 |

La vista: 0 duplicados, 0 negativos, una sola fuente (`kepler_ods`, 9 sucursales).

**Las 3,347 que sólo tiene la copia, una por una:**
- **2,823** — «Almacén Morelia Madero (32)» (`MD-32`), almacén **borrado**, congelado desde el 2026-09-10: fantasma.
- **424** — productos activos que Kepler NO tiene en `kdil` de esa sucursal, congelados desde la migración de cada una
  (Morelia Madero 2026-09-18, Canindo 2026-08-18, CEDIS ago–oct): fantasma que la copia (delta) nunca borró.
- **64** — productos borrados en el catálogo: la vista los excluye a propósito.
- **32** — CEDIS sin movimiento desde su corte a Kepler: la vista los excluye a propósito
  (`20261001190000_cedis_arbitrado_por_corte`).
- 3 en cero en Kepler.

**Dato propio de la Suite en la copia:** 59,116 filas, **1** con `reserved_quantity > 0`, **0** con `aisle_id`. Los lotes viven
en `commercial.stock_lots`. Movimientos que la app escribió en 30 días: **19** (12 liberaciones, 7 ventas, de pedidos);
recepciones, conteos y devoluciones de ruta: **0**.

⭐ Pasar los lectores al ODS **corrige ~3,800 celdas** y no pierde ninguna real.

### 2.1 Pero la vista NO aguanta como fuente de lectura de la app

Medido con un rol sin superusuario ni `BYPASSRLS` (como corre la app; tres corridas):

| Consulta | `postgres` | Con RLS |
|---|---:|---:|
| Toda la red | 357 ms | 1.2–2.0 s |
| **Una sucursal (`warehouse_code = '08'`)** | 44 ms | **10.5–11 s** |
| `reorder_policy` ⟕ existencia, toda la red | — | ~500 ms (con la copia: 5 ms) |

⛔ Cambiar los lectores a la vista **tal como está** vuelve lentas pantallas que hoy son instantáneas (Existencia crítica,
catálogo del portal, detalle de pedido). Con `postgres` no se ve.

### 2.2 La causa, medida el 2026-11-19: un estimado, no RLS

`EXPLAIN ANALYZE` de una sucursal con el rol de la app: el filtro `k.sucursal = k.c1` (el almacén propio de cada
sucursal) compara dos columnas, Postgres no tiene estadística para eso y usa el 0.5 % por defecto: estima **204** filas de
`kdil` donde hay **37,133** (91 % de 40,800). Con 204 elige un Merge Join sólo por almacén y deja el SKU como filtro:
**40 millones de pares descartados**, 13.8 s de 13.8 s. RLS sólo cambia la forma del plan lo suficiente para exponerlo.

| Intento | Resultado |
|---|---|
| Unir `kdil` al almacén por `sucursal` Y `c1` | ✖ la clase de equivalencia re-deriva `sucursal = c1`: mismo plan, 12.9 s |
| `CREATE STATISTICS (mcv) ON sucursal, c1` | ✖ el MCV no sirve para «columna = columna» (Postgres 18, probado) |
| Estadística de la expresión `((sucursal = c1))` con el filtro escrito igual | ✖ sigue en 204 |
| La misma estadística con el filtro escrito `(k.sucursal = k.c1) IS TRUE` | ✔ **37,123** (Postgres 18 desechable, datos de la misma forma) |

Con el estimado bien (simulado en prod quitando el filtro) quedan ~330 ms por sucursal, casi todo de calcular entero
`v_product_box_factor` (10 mil productos) en cada lectura. `[CANON.6.21]` ya guarda esa regla por llave en
`analytics.resolved_product_box_factor`. Con las dos cosas: **una sucursal 36–66 ms · toda la red 87–113 ms · 3 SKUs
5–6 ms** (rol `edgar`, sin BYPASSRLS, tres corridas cada una).

---

## 3. El diseño: la vista misma, con la estadística que le faltaba

~~Existencia mantenida por cambio: `kdil` como fuente 14 de la cola de `[CANON.6.21]` y una tabla nueva.~~ Descartado el
2026-11-19 por §2.2: no hace falta copiar nada. (Además habría sumado los ~290 mil cambios de `kdil` a una cola cuyo
drenado cuesta ~40 ms por SKU porque recalcula también precio y costo.)

1. **`[CANON.7.1]` C0** — migración `20261119083212_canon71_existencia_ods_estimado_y_factor_por_evento`:
   `kepler_ods.st_kdil_almacen_propio` (estadística de la expresión `(sucursal = c1)`) + `ANALYZE`, y la vista con
   `WHERE (k.sucursal = k.c1) IS TRUE` y el factor de caja desde `analytics.resolved_product_box_factor`. Prueba
   `database/tests/test-newdb-canon71-existencia-ods.js`: la estadística y el `IS TRUE` juntos, el estimado leído del
   EXPLAIN contra el conteo real, la cantidad idéntica al renglón contra el texto anterior, el factor sólo difiere donde la
   tabla por evento difiere de su vista, una sucursal bajo 500 ms con un rol como la app. Ensayada entera en un Postgres 18
   desechable con los tipos de prod: el texto anterior deparsea idéntico al de prod, `up` dos veces, `down` exacto, y tres
   negativas en rojo (sin migración, factor roto, sin la tabla por evento). ✅ **Aplicada en prod el 2026-11-19 a las
   11:24** (0.3 s; sin lectores de la vista ni transacciones largas; 0 errores en la API en los 20 min alrededor) y medida
   con RLS como `edgar`: estima 37,114 filas propias de `kdil` y son 37,145 (escrito sin `IS TRUE`, sigue en 204: es el
   control), las 9 sucursales en 29–57 ms, toda la red ~90 ms, prueba 11/11. ⚠️ Se había prometido «fuera de horario» y
   se aplicó en horario hábil: Git Bash dio la hora en UTC creyendo dar la de México. ⛔ La prueba traía un error de
   instrumento que salió en prod: comparaba el estimado del nodo de UNA sucursal (4,108) contra las filas propias de toda
   la red (37,145) y salía roja con la estadística funcionando. En el ensayo pasaba porque el plan recorría `kdil` entera.
   Ahora compara estimado contra real del mismo nodo (`EXPLAIN ANALYZE`) y corre el filtro sin `IS TRUE` como control
   negativo. `display_box_factor` difería la mañana del 19 en 3 SKUs (retraso de < 24 h de la tabla por evento ante el
   refresco nocturno de `mv_kepler_bought_rung`: un `REFRESH` no dispara la cola, hueco de `[CANON.6.21]` con nombre); al
   aplicarla eran 0.
2. **`[CANON.7.2]` C2** — los lectores clase A leen la vista. 🧪 **11 de 13 en código (2026-11-19)**, con una sola
   definición, `EXISTENCIA_ODS_SQL` / `existenciaOds()` en `stock-state.ts` (la vista con la forma de la copia; apartados
   en 0, como `leerExistencia`): Stock muerto, Bajo stock (Command Center), Sell-out, Salidas, Thot `reorder_policy`, ficha
   de producto, Rentabilidad overview y breakdown, Existencia crítica, su resumen y el excedente de red. Candado
   `existencia-ods-lectores.spec.ts` (rojo en los 7 archivos de antes). **A6 (conteo de Monitoreo) y A13 (scanner de
   reorden) pasan a 7.4:** leen dentro de un endpoint que escribe y su prueba contra base real siembra la copia (regla 13).
   Antes/después medido en prod con RLS (`edgar`), réplica de cada consulta: las 8 sucursales dan lo mismo al renglón;
   cambia el CEDIS (la copia lo tenía congelado desde el 16-oct: un producto, 2,318 contra 72,576 en Kepler) y sale
   `MD-32`. Bajo stock del Command Center: 34,218 → 18,650 celdas; inventario valuado de Rentabilidad: $65.98 M → $69.02 M;
   capital parado: $429 mil → $432 mil. Tiempos con el ODS, todos bajo 500 ms (el más lento 353 ms; Stock muerto 558 ms
   ya costaba 550 con la copia, lo pesa `v_erp_unit_cost`). Sell-out pierde la excepción «sin SKU pero con existencia»:
   0 filas en la copia y en el ODS.
3. **`[CANON.7.3]` C2** — los clase B (deciden «hay / no hay»). 🧪 **10 de 11 en código (2026-11-19)**, con la misma
   `existenciaOds` de 7.2: catálogo y facetas del portal, lista de precios y más vendidos, bot de WhatsApp, Command
   Center (agotados del top), Reparto › Faltantes y sus sugerencias, Thot del portal y del vendedor. **Cambian de fuente,
   no de regla:** «sin fila» se sigue leyendo como 0, igual que con la copia. Decir «sin dato» en vez de «agotado» (la
   regla de `estadoDeExistencia`, que el catálogo ya usa con `stock_state=1`) es otra decisión, por pantalla. **B6
   (detalle de pedido) pasa a 7.4:** su tope tiene que cuadrar con `reserve()`, que valida contra la copia con candado.
   Medido en prod con RLS (Padre Hidalgo, réplica de cada consulta): casi idéntico (catálogo «sólo con existencia» 3,339 →
   3,337; Faltantes 637 → 655 renglones; precios con registro 5,355 → 4,751, las celdas en cero que la copia arrastraba);
   todo bajo 125 ms (catálogo 47–64 ms, con la copia 14–25).
4. **`[CANON.7.4]` C1** — escritores (clase C, 18 sitios, más A6, A13 y B6, que leen la existencia dentro de algo que
   escribe). **Medido el 2026-11-19** (prod, sólo lectura; `stock_movements` 90 días y `ui_usage` 60 días), ordenado por uso:

   | Pieza | Uso medido | Qué cambia |
   |---|---|---|
   | **7.4a Inicio de Almacén** (`/almacen`, `listStock`, C3) | **704 llamadas en 28 días**, ocho roles de tienda y almacén. Es la PORTADA de Almacén, no una consola: muestra el CEDIS congelado | la lectura pasa al ODS con los mismos campos. Su botón «Ajustar» (`POST /inventory/adjust`) tuvo **0 llamadas** y escribe en la copia: se retira (ajustar es en Kepler, ADR-040) → **D-EX3** |
   | **7.4b Pedidos** (`reserve`/`consume`/`release`, cron de apartados, B6) | 7 ventas y 12 liberaciones en 30 días; **0 apartados en 90 días** (1,104 pedidos confirmados sin apartar); 1 apartado vivo (15 piezas) | validar contra el ODS; `consume` deja de restar `quantity` (la venta la descuenta Kepler); el apartado sigue siendo dato propio. Prueba contra base real sembrando `kdil` |
   | **7.4c Lotes** (`stock_lots`, caducidades C1/C2) | `POST expiry-reviews/entries`: 123 en 60 días; 144 lotes declarados (15,720 piezas) | ⭐ el disparador `trg_rebalance_stock_lots` mantiene el lote **NA** como `quantity` de la copia − lotes declarados: **es una TERCERA copia** (64,440 filas). Pasa a derivarse del ODS sin guardarse. ⛔ En el CEDIS quedaron **5,175 lotes NA huérfanos desde el 28-jul** sin fila en la copia, que suman 104 M de piezas (el SKU `00001` solo, 97 M) |
   | **7.4d Lo que nadie usa** | 0 en 60–90 días: ajustes, movimientos, conteos (abrir/contar/conciliar), conteo de Monitoreo (A6), pasillos, recepción (última el 16-oct, D21), carga de camioneta (C18), `stock-reservation` | se retira o se repunta, uno por uno, con su dueño |
   | **7.4e Scanner de reorden** (A13) | cron de medianoche + `scan-now` | lee el ODS como la pantalla de Existencia crítica (hoy difieren en el CEDIS) |

   Cada pieza que escribe lleva su prueba contra base real con el payload de la pantalla (regla 13).

   🧪 **7.4a en código (2026-11-19).** La portada lee `EXISTENCIA_ODS_CON_APARTADO_SQL` (la cantidad del ODS y el apartado
   de la app, que es dato propio); D-EX3 firmada («hagámoslo»): fuera «Ajustar» y la pantalla pasa a llamarse «Existencia y
   apartados» (pestaña, menú, permiso, ayuda y la nota de Existencia). Medido en prod con RLS: el CEDIS pasa de 205
   renglones congelados a 1,618; una página por sucursal 270–325 ms; la cuenta de la red 708 → 117 ms (sin los cuatro
   joins 1:1, mismo total con y sin ellos). `POST /inventory/adjust` sigue vivo sin pantalla: se retira en 7.4d.

   **Probado en local antes de empujar (Edgar, 2026-11-19: «primero tenemos que cumplir todos los procesos en local y
   probarlos»).** La prueba encontró dos defectos que ya estaban en prod con la copia y uno que traía el propio cambio:
   - **Las tarjetas mentían.** Se sumaban en el navegador sobre `listStock(pageSize: 9999)`, que el servidor topa a 500:
     en la red decían 500 líneas, $475,940 y «1 almacén» contra **33,530 líneas, $70.4 M y 9 almacenes** (medido en prod
     con RLS). Ahora las agrega el servidor (`GET /commercial/inventory/stock/summary`, mismo universo y mismo costo
     arbitrado que el listado; la línea con saldo y sin costo se cuenta, 34 en la red, y no se suma como cero). Visto en
     local: tarjetas y encabezado dicen lo mismo (33,534 en la red; 1,624 en el CEDIS) y sano + crítico + sin stock suman
     el total. ⚠️ El resumen de la red tarda 0.83 s en prod (por sucursal ~0.4 s): arriba de 500 ms, deuda con nombre —
     reemplaza una llamada de 0.76 s que además era falsa.
   - **Dos formatos de cantidad**: la existencia del ODS llega «1» y el apartado «0.000»; ahora las tres columnas con
     `number:'1.0-3'`.
   - **En el teléfono** (un tercio del uso, almacenista y surtidor): sin la columna «Ajustar» la regla global dejaba fija
     a la derecha «Valor disp.» y «Disponible» quedaba debajo. La tabla pasa a `dt-stack` (cada renglón se apila con sus
     campos); va con `class` porque en PrimeNG 22 `styleClass` en `p-table` es un atributo muerto (también en
     `admin-personas` y las demás que lo usan así: hallazgo aparte).
   Candado ampliado a 27 casos, siete mutantes en rojo. La pantalla sale de la deuda por columnas de `check-dense-tables`
   (trinquete: quitarle `dt-stack` la vuelve a poner en rojo), con un hueco declarado: esa compuerta busca la PALABRA
   `dt-stack` en todo el archivo y un comentario la satisface; por eso el candado exige la clase real en `p-table`.
   Visto en local a 390 px y en escritorio, contra los datos de prod.

   🧪 **7.4b en código (2026-11-20).** Medido antes (prod, sólo lectura): el libro `commercial.stock_movements` tiene
   102 filas en toda su historia; hubo **un** apartado (`PD-2026-00011`, La Piedad Abastos, «confirmado» desde el
   27-jul con las 15 piezas que la copia decía tener; Kepler tiene 150); 3 entregas en 90 días, las tres de preventa; y
   las 8 trazas por lote que dejaron las entregas dicen `NA` (el lote sin lote). ⛔ Y la copia exige
   `quantity >= reserved_quantity`: apartar contra el ODS con la copia rezagada rompe esa regla o obliga a mantenerla.
   - **El apartado se deriva del libro, no de la columna de la copia** (`APARTADO_VIVO_SQL` en `stock-state.ts`): por
     referencia, lo apartado menos lo liberado sin bajar de cero; cuentan los pedidos no entregados ni cancelados y las
     reservas del bot sin `released_at`. Da lo mismo que la columna (15 = 15) en 0.3 ms para toda la red.
   - `OrderStockService` ya no toca la copia: **apartar** valida existencia del ODS − apartado y escribe el
     movimiento; **entregar** valida contra el ODS y ya no resta (la venta la descuenta Kepler; la traza por lote decía
     siempre `NA`, no se pierde nada); **liberar** topa en lo que ESA referencia apartó (antes, en lo apartado de todo
     el almacén: un pedido podía liberar el de otro). El `FOR UPDATE` sobre la copia pasa a `pg_advisory_xact_lock`
     por (almacén, producto). El cron que vence las reservas del bot, igual.
   - Leen el mismo apartado la portada de Almacén (7.4a) y el detalle de pedido (B6, acotado con constantes a los
     almacenes y productos del pedido: la vista agrupa y Postgres no empuja una condición de JOIN hasta `kdil`).
   - Medido con RLS (`app_runtime`): apartar o entregar un producto 7–30 ms; el detalle de un pedido de 55 renglones
     16–18 ms (con la copia, 84); el resumen de la red da lo mismo que con 7.4a y no empeora (0.73–0.89 s contra
     1.06–1.54; sigue siendo la deuda de 7.4a).
   - **Probado contra Postgres real**: una base desechable local con todas las migraciones
     (`dev-bootstrap-empty-db.js`; la máquina no tiene pgvector y su migración se registró como molde, declarado en
     `_dev_bootstrap_log`). `order-stock.it.spec.ts` corre el servicio REAL como `app_runtime` con `kdil` sembrado y
     SIN renglón en la copia: 12 casos, y quince mutantes en rojo (sin tope por referencia, sin candado en cada una de
     las tres operaciones, un cancelado que sigue apartando, la portada, B6 o el cron de vuelta a la copia…). La
     consulta del detalle de pedido salió de `findById` a `lineas-con-existencia.ts` para que la prueba ejerza ESA
     consulta y no una copia de su SQL: la API local no estaba corriendo y levantarla está prohibido (regla 3), así que
     la pantalla del detalle queda **sin validación visual**. En el CI corre en el job de integración (`TP_IT_DB`).
   - ⚠️ **Sin tocar, con nombre:** el apartado fantasma de `PD-2026-00011` (es de Comercial: o se entrega o se
     cancela); el tope del detalle de pedido suma de vuelta la cantidad del renglón también en preventa, que no apartó
     (regla anterior, sin cambio); el aviso «se vendió vencido» sigue leyendo `stock_lots`, cuyo lote `NA` mantiene la
     copia (7.4c). En la base desechable la vista de existencia es la de antes de 7.1 (su migración depende de 6.21, que
     no corre sin los datos de prod): misma cantidad, otro origen del factor de caja, que esta prueba no lee.

   🧪 **7.4e en código (2026-11-20).** El scanner de reorden (A13, `replenishment-scanner.service.ts`, la bandeja
   `commercial.replenishment_findings`) leía la copia en sus dos consultas (bajo reorden y cadencia lenta); ahora lee
   `existenciaOds`, la MISMA fuente que la pantalla de Existencia crítica desde 7.2 (sin apartados, igual que ella: 15
   piezas en toda la red). Medido en prod con RLS: «bajo reorden» pasa de 24,251 a 24,261 (Canindo +74, CEDIS −64, el
   resto ±3); la consulta, 0.79 s (corre de noche). Prueba contra Postgres real `replenishment-scanner.it.spec.ts`: el
   servicio REAL como `app_runtime` con una copia que miente a propósito (100 contra 3 de Kepler, y 0 contra 40): marca
   el bajo y no el sano; devuelto a la copia, rojo (2 de 2) y también el candado estático.

   **7.4c (lotes), medido el 2026-11-20 — sin código todavía.** De 151 caducidades capturadas en 60 días, 139 se
   volvieron lote fechado (`EXP-…`); 12 no, porque el lote `NA` no alcanzaba (2 sin renglón en la copia). En el CEDIS no
   se capturan caducidades y su `NA` es basura: 5,385 renglones, 104.7 M de piezas, 5,178 sin renglón en la copia. Hay
   ~130 lotes fechados vivos y **ninguno tiene su entrada en `stock_lot_movements`**. Ubicaciones usa un solo renglón
   de lote (60 piezas). ⚠️ Lo que decide el diseño: cuando la existencia de Kepler baja de lo declarado en lotes, el
   disparador de la copia consume los lotes fechados en orden FEFO, y ese consumo es irreversible (si después entra
   mercancía, va a `NA`, no regresa al lote). Sin la copia, eso tiene que ocurrir por EVENTO del ODS (el cambio de
   `kdil` del producto), sólo para los ~130 productos con lote fechado — no derivarse al leer, que lo volvería
   reversible.

   **Plan de 7.4c (2026-11-20, sin código; D-EX4 la decide Claude y la firma Edgar, D-EX5 es de Edgar):**
   1. **C0 — el consumo FEFO pasa al evento del ODS.** Un disparador POR SENTENCIA sobre `kepler_ods.kdil` (tablas de
      transición, el patrón de `[CANON.6.21]`, `tg_kdii_ficha_history` y ADR-104: la ingesta escribe por lote, así que
      corre una vez por lote y sólo ve lo que cambió). Sólo actúa sobre los productos que tienen lote fechado vivo
      (~130): si la existencia de Kepler quedó por debajo de lo declarado en lotes, consume la diferencia en orden FEFO
      (lo bueno primero, como el disparador de hoy) y lo deja escrito en `stock_lot_movements`. Nace APAGADO con su
      interruptor, atrapa su propio error y nunca frena la ingesta. Fuera de horario: `CREATE TRIGGER` sobre la tabla
      más escrita del ODS. ⛔ Mientras exista la copia, los dos disparadores coexisten: se prende éste y se apaga el de
      la copia en el mismo paso, no antes.
   2. **C1 — el lote `NA` deja de guardarse y se deriva**: `NA = max(existencia del ODS − Σ lotes fechados, 0)`, una
      definición en `stock-state.ts` (como `APARTADO_VIVO_SQL`). La leen la lista de lotes de inventario, «por ubicar»
      de Ubicaciones y el aviso «se vendió vencido» de entregar.
   3. **C1 — capturar una caducidad** (`feedLine`) ya no necesita renglón en la copia ni mueve cantidad del `NA`: declara
      hasta lo que la existencia de Kepler deja libre (existencia − Σ fechados). Corregirla (`unfeedLine`) sólo baja el
      lote fechado. Prueba contra Postgres real con `kdil` sembrado, incluido el caso que hoy falla (sin renglón en la
      copia).
   4. **D-EX5 (Edgar):** los ~64 mil renglones `NA` guardados (en el CEDIS, 104.7 M de piezas que no existen) quedan sin
      lector después del paso 2. Recomendado: borrarlos en 7.5, con el conteo antes y después, cuando ya nadie los lea.

   🧪 **Paso 1 (C0) en código (2026-11-20), D-EX4 firmada («sí, sigue»).** Migración
   `20261120150025_canon74c_lotes_fefo_por_evento_del_ods` (sin aplicar: fuera de horario). La llave de la copia se
   INSERTA en la definición que la base tiene (`pg_get_functiondef`) y `down` la quita exacta: copiar el cuerpo a mano daba
   otra función (lo cazó la prueba). El disparador parte de las celdas declaradas (índice parcial
   `ix_stock_lots_declarados`) y no del lote de la ingesta: medido en prod con un lote simulado de ~1,400 renglones,
   60–110 ms al revés contra 13–30 ms así, sin el índice. La existencia de una celda, ~100 ms, sólo cuando el lote toca
   un producto declarado. Al prenderlo hoy, 5 celdas tienen declarado por encima de Kepler (5,035 piezas; 2 sin
   renglón en `kdil`, que no se consumen hasta que Kepler las escriba). Prueba contra Postgres real
   `lotes-fefo-por-evento.it.spec.ts` 9/9 y siete mutantes en rojo (sin interruptor, FEFO sin preferir lo bueno, sin
   bitácora, el error que frena la ingesta, la copia que sigue consumiendo, `down` sin quitar la llave, consumir sin
   comparar).

   🧪 **Pasos 2–3 (C1) en código (2026-11-20).** Medido el uso (30 días): de lo que lee el `NA` guardado, sólo la captura
   de caducidades está viva (las promotoras capturan y corrigen a diario); la lista de lotes de inventario, «por ubicar»
   y «asignar lote» tuvieron 0 llamadas → 7.4d. `lotes-declarados.ts` (una definición): lo libre para declarar =
   existencia del ODS − lo declarado (`lot_code <> 'NA'`), con el MISMO candado que el disparador de `kdil`.
   `feedLine`/`unfeedLine` lo usan: ya no exigen renglón en la copia ni mueven el `NA`. Entregar (`consume`) calcula el
   aviso «se vendió vencido» con lo sin lote derivado. Medido en prod, 155 capturas en 60 días: 143 alimentaron, 12 no;
   con la regla nueva, 2 de esas 12 tendrían hoy lugar; el `NA` guardado coincide con el derivado en todas las celdas
   capturadas menos una. Pruebas contra Postgres real: `lotes-declarados.it.spec.ts` 5/5 (con un `NA` guardado que
   miente: 500), el caso de «vendido vencido» en `order-stock.it.spec.ts`, y las 4 suites de caducidades con servicio
   real 31/31 (`createEntry` incluido; en serie: en paralelo chocan entre ellas por la base compartida, ajeno a este
   cambio). Seis mutantes en rojo. ⛔ El interruptor sigue apagado: hasta aplicar la migración y prenderlo, los lotes
   los sigue consumiendo el disparador de la copia (que ahora ya no ve el `NA` que la captura dejó de mover; se cuadra
   solo en la siguiente pasada del importer).
5. **`[CANON.7.5]`** — `import-branch-stock-live` sale del carril `stock`; `commercial.stock.quantity` queda congelada (la tabla
   NO se borra, regla 5); el sensor `stock` de db-health se retira o se repunta (clase D).

**Clasificación completa de los 47 sitios** (archivo:línea, llamador, columnas, riesgo): hecha el 2026-11-18 por lectura de
código; los más calientes son el catálogo del portal y el detalle de pedido. ⚠️ `findById` del pedido no se mueve sin decidir
`reserve()` (valida contra la copia con candado). Los Thot del portal y del vendedor usan la sucursal por defecto `'MD-10'`
(código Wincaja viejo de Padre Hidalgo): no verificado que case con `warehouses.code = '01'`.

**Pruebas que copian la consulta en su propio SQL** (no se rompen, pero describen la forma vieja):
`test-newdb-replenishment.js`, `test-newdb-critical-stock-count.js`.

---

## 4. Decisiones

- ~~**D-EX1 (Edgar):** quién construye `[CANON.7.1]`~~ — **resuelta el 2026-11-19** («sí, quítaselo»): esta sesión. La
  sesión que construyó `[CANON.6.21]` ya no está viva; 7.1 terminó sin tocar su cola (sólo lee su tabla de factor).
- **D-EX2 (Edgar):** `[PQ.61]` (venta diaria por evento): aplicar su migración fuera de horario. Es la base del frente Venta.
- **D-EX3 (decide Claude, firma Edgar):** retirar el botón «Ajustar» de la portada de Almacén. Recomendado: sí — 0 llamadas
  en 60 días, escribe en una copia que se va a congelar, y el ajuste de existencia es de Kepler (ADR-040). Sin él, la portada
  sólo lee y puede pasar al ODS entera.
- ~~**D-EX4 (decide Claude, firma Edgar):** el consumo FEFO de los lotes pasa al evento del ODS~~ — **firmada el
  2026-11-20** («sí, sigue»); migración `20261120150025` aplicada en prod el 2026-11-20 a las 19:45.
- **D-EX5 (Edgar):** los renglones `NA` guardados quedan sin lector tras los pasos 2–3. Recomendado: borrarlos en
  `[CANON.7.5]`, con el conteo antes y después. **Medidos hoy: 64,563 renglones, 107.7 M de piezas.**

---

## 5. Estado medido el 2026-11-25 — qué falta para que la regla se cumpla

> **Pedido, literal (Edgar, 2026-11-25):** «toda fuente de verdad debe ser el ODS».
>
> No abre nada: **es esta misma campaña**. Lo que sigue es qué le falta, medido hoy en prod (sólo lectura,
> `system_identifier` 7688376744939610156) y contra `/api/health`, que sirve `b995d6a2a` (2026-11-24).

| Tramo | Estado hoy |
|---|---|
| `[CANON.7.1]` estadística + factor por evento | ✅ en prod (migración del 2026-11-19 11:24) |
| `[CANON.7.2]` lectores clase A · `[CANON.7.3]` clase B | ✅ en prod |
| `[CANON.7.4a]` portada · `[CANON.7.4b]` pedidos · `[CANON.7.4e]` scanner | ✅ en prod |
| `[CANON.7.4c]` lotes | 🟡 migración aplicada (2026-11-20 19:45) y **el interruptor sigue APAGADO**: `commercial.lotes_fefo_por_evento.encendida = false`, así que el consumo FEFO lo sigue haciendo `trg_rebalance_stock_lots` sobre la copia. Los dos disparadores están instalados y habilitados; manda el interruptor |
| `[CANON.7.4d]` lo que nadie usa | ⬜ sin construir |
| `[CANON.7.5]` retirar el importer | ⬜ sin construir — `import-branch-stock-live` **corrió hoy a las 08:20** |

Lo que la copia arrastra hoy, celda por (almacén, producto): **27,035 que el ODS no tiene** (eran 27,100 el 18-nov),
**343 que difieren**, 1,517 sólo en el ODS. El lote `NA` guardado quedó **sin lector** desde que los pasos 2–3 entraron
a prod, y sigue ahí: 64,563 renglones, 107.7 M de piezas.

### 5.1 Tres fuentes de inventario que el plan todavía no nombra

1. **`inventory.warehouse_stock` — una SEGUNDA copia de la existencia.** 7,742 filas en 2 almacenes, **congelada desde
   el 2026-06-15 13:56** (ningún escritor vivo). Pero tiene lector: el conteo físico la ofrece como origen del teórico
   (`inventory_counts.stock_source = 'inventory'`, 4 de los 6 folios la usaron). Entra a `[CANON.7.4d]` con la otra.
2. **`analytics.stock_movements` — 3.9 M de renglones que `import-stock-movements.js` copia de `kepler_ods.kdm1 ⋈
   kdm2`** (ventana rodante; al día hoy, 16,181 renglones en 7 días). No es una copia que mienta —se reconstruye— pero
   es una **materialización del ODS sin declararse como tal**, y es lo único que sostiene `/almacen/movimientos` y el
   rastreo de traspasos. → **D-EX7**.
3. **El conteo físico propio ESCRIBE en la copia** (`inventory-count.service.ts`, `reconcile()`), y es lo que el plan
   clasificó en `[CANON.7.4d]` como «lo que nadie usa» (0 conteos en 60 días; medido el 2026-11-25: 6 folios, los 6
   cancelados, 7 renglones contados de 18,845, 0 reconciliados, 0 archivos a Kepler). ⛔ Si el conteo cíclico se
   prende, su ajuste caería en una tabla que `[CANON.7.5]` va a congelar. → **D-EX8**.

### 5.2 Decisiones nuevas

- **D-EX6 (Edgar):** cuándo prender el interruptor de `[CANON.7.4c]`. Recomendado: **fuera de horario hábil**, en un
  solo acto (prender el del ODS apaga el de la copia por la llave cruzada: no hay ventana con los dos ni con ninguno).
  Es un `UPDATE` de una fila; la migración ya está en prod y probada contra Postgres real (9 casos, 7 mutantes).
  Al prenderlo, 5 celdas tienen declarado por encima de Kepler (medido el 2026-11-20).
- **D-EX7 (decide Claude, firma Edgar):** qué se hace con `analytics.stock_movements`. Recomendación provisional:
  **declararla materialización legítima con su frescura a la vista**, no derivarla por vista — `kdm2` tiene 6.8 M de
  renglones y una vista por documento no sostendría la pantalla. ⚠️ **NO MEDIDO**: el costo de la vista equivalente.
  Se mide antes de firmar.
- **D-EX8 (Edgar):** el conteo físico de la Suite — **repuntarlo al ODS** (teórico y ajuste, más el archivo que
  Kepler captura) **o retirarlo** con el resto de `[CANON.7.4d]`. Es la decisión que ordena `[IC.27]` y el conteo
  cíclico: hoy el proceso no ocurre (ver arriba), así que no hay prisa operativa, pero sí hay código vivo que escribe
  en una tabla que se va a congelar.

### 5.3 Lo ejecutado el 2026-11-25 (Edgar: «resolvamos esto»)

**1. `[CANON.7.4c]` prendido en prod — D-EX6 firmada.** `UPDATE` de una fila a las **08:46:42**, por el pod de
`pg-prod` (el rol `edgar` del `.env` es de sólo lectura por diseño: el muro es que no tiene `INSERT/UPDATE`).
Antes de tocar nada se verificó lo que podía morder: los dos disparadores son **AFTER** (el `RETURN NULL` de la
llave no cancela ninguna operación) y la llave cruzada está de verdad en el cuerpo de
`commercial.fn_rebalance_stock_lots` en la base.

| | Antes (08:46) | Después |
|---|---:|---:|
| Lotes fechados vivos | 179 celdas · 17,618 piezas | 179 · 17,617 |
| Bitácora `stock_lot_movements` | 8 (la última, del 11-nov) | **9** |
| Celdas con declarado por encima de Kepler | 5 · 8,169 piezas (2 sin fila en `kdil`) | 5 (se consumen cuando Kepler toque ese producto) |
| Errores del disparador | — | 0 |

⭐ El renglón 9 es **el primer consumo FEFO disparado por el ODS**: `EXP-2026-12-31`, salida de 1 pieza, motivo
`kepler_existencia`, a las **08:48:05** — dos minutos después de prender, en la primera pasada de la ingesta
posterior. La ingesta siguió sana (carril `ods_live_hot` a las 08:48:17, 9 sucursales, 0 errores).

⭐ **La prueba negativa, que es la que importa:** tras la pasada del importer de las 08:50 —el que escribe
`commercial.stock` y dispara `trg_rebalance_stock_lots`— el lote `NA` **siguió en cero**. O sea que la copia
dejó de recalcularlo de verdad, no sólo en el papel.

**2. D-EX5 firmada y ejecutada — los `NA` fantasma, fuera.** `DELETE` de **64,564 renglones** (107,729,618
piezas que no existían), en una transacción, tras comprobar que a `commercial.stock_lots` no apunta **ninguna**
llave foránea y que no tiene disparadores propios. Quedan **206 renglones** (179 vivos, 17,617 piezas); la
bitácora y el auxiliar de ubicaciones, intactos. **Respaldo:** las 64,564 filas con todas sus columnas en
`respaldo-lotes-NA-2026-11-25.csv` (14.6 MB), tomado minutos antes del borrado y con el interruptor ya
prendido, así que no se desactualizó entre una cosa y la otra.

**3. `[CANON.7.4d]` — los dos que leían la copia dentro de algo que escribe.** Los dos fabricaban un número
falso, no sólo uno viejo:

- **El conteo rápido de Monitoreo** (A6) **guardaba** el teórico de la copia en `expected_qty`, y de ahí sale la
  `difference` que acusa una pérdida en una ventana de horas. Ahora sale de `existenciaYApartado` (ODS), que
  **no se traga el error**: si la vista no responde, el conteo no se registra en vez de guardar un 0 que
  inventaría un faltante del tamaño del físico contado.
- **La alerta de «bajo stock»** del scanner leía la copia, donde las **27,035 celdas que Kepler ya no tiene**
  están todas en cero y por lo tanto bajo cualquier umbral: una alerta por producto fantasma. Ahora lee
  `EXISTENCIA_ODS_CON_APARTADO_SQL`, **con el tenant explícito** — el cron corre con `KNEX_NEW_DB` (sin RLS) y
  `analytics.*` no tiene política, así que el `SET LOCAL app.tenant_id` que alcanzaba con la copia (que sí tiene
  RLS) acá habría mandado las alertas de un tenant a otro.

**Probado:** `api:typecheck` sin caché, verde. Candado `existencia-ods-lectores.spec.ts` ampliado (39 casos) con
**tres mutantes en rojo**: el scanner de vuelta a la copia, el scanner sin el filtro de tenant, y el monitoreo de
vuelta a la copia. Suites de `commercial-inventory` + `commercial-alerts`: 156 verdes.

**Regla 13 — contra Postgres real:** `inventory-monitoring.it.spec.ts` (nuevo) ejerce el **servicio real** como
`app_runtime` con `kdil` sembrado en 40 y **la copia mintiendo a propósito en 999**: 6 casos verdes y dos
mutantes en rojo (`expected 999 to be 40` es la prueba de que el control funciona). Y
`database/tests/test-newdb-inventory-monitoring.js` —que seguía describiendo la forma vieja con un *mirror* que
leía la copia— pasa a sembrar el ODS con la copia como control: 14/14.

**Lo que NO se hizo hoy, con nombre:** `[CANON.7.4d]` no está completo — siguen escribiendo en la copia el ajuste
y los movimientos de `commercial-inventory.service.ts`, la recepción propia (`commercial-purchase-orders`), la
carga de camioneta (`commercial-route-control`) y el conteo físico (**D-EX8**, firmada: se repunta al ODS). Los
pasillos (`warehouse-aisles`) leen `aisle_id`, que **sólo existe en la copia**: no se puede repuntar, se retira o
lo reemplaza la ubicación de UB — deuda con nombre. Y `[CANON.7.5]` sigue pendiente: `import-branch-stock-live`
escribió la copia hoy a las 08:20 y a las 08:50.

### 5.4 `[CANON.7.5]` — el importer de la copia, fuera del carril (2026-11-25)

> **Pedido, literal (Edgar, 2026-11-25):** «hay que matar ese importer».

`import-branch-stock-live` sale de `STEPS.stock` en `run-prod-feeds.js`. Era el **único escritor** de
`commercial.stock.quantity` — comprobado: no hay `feeds-ingest` desplegado ni `FEEDS_SINK` en ningún
deployment, así que el camino alterno (`stock-delta` de `services/feeds-ingest`) está muerto. La tabla
**no se borra** (regla 5): queda congelada en su última pasada.

**Lo que se midió antes de apagar, para saber a quién dejaba colgando:**

| Lo que podía romperse | Medido en prod el 2026-11-25 | Qué se hizo |
|---|---|---|
| Pasillos (`listAisles`, 19 llamadas, la última el 16-oct) | **0 de 59,265 filas de la copia tienen `aisle_id`**: ningún producto está asignado a un pasillo | Nada que repuntar — la pantalla ya mostraba 4 pasillos vacíos. `aisle_id` sólo existe en la copia: se retira o lo reemplaza la ubicación de UB (deuda con nombre) |
| Sonda `stock` de db-health (warn 6 h, crit 14 h sobre `updated_at`) | Se habría puesto roja **para siempre** a las 14 h, diciendo «el feed se cayó», que es falso | **Retirada** con `retiredOn: '2026-11-25'` y el relevo NOMBRADO: `ods_branch_check_stale`, la sonda de `kdil` y el carril `ods_live_hot` (warn 0.5 h) — que vigilan la fuente sucursal por sucursal, no un `max()` global. Y se auto-denuncia: si algo escribe la copia después del corte, pasa a `warn` |
| Conteos de inventario abiertos | **0 vivos** | Nada bloquea |
| `/inventory/unlocated` y `/bins` (110 y 78 llamadas) | **No leen la copia**: leen `stock_lots` y `stock_lot_locations` | Sin cambio por el corte — pero ver abajo |
| Caminos de 0 uso en 90 días | `adjust`, `movements`, `stock/:wh/:prod`, `aisles/brands`, `aisles/assign`, `assign-lot`: **cero llamadas** | Siguen escribiendo una tabla congelada; `[CANON.7.4d]` los retira uno por uno |

**El carril `stock` no desaparece:** `import-replenishment-plan` sigue cada 15 min, y ahora tiene más
sentido que antes — refresca el fact del pedido tras cambiar la existencia, que es justo lo que el ODS
mueve solo.

**Candado** en `existencia-ods-lectores.spec.ts` (43 casos), con **dos mutantes en rojo**: re-enganchar
el importer en el carril, y quitarle el `retiredOn` a la sonda. El propio importer abre con un aviso de
retiro, porque correrlo a mano **no actualiza la copia: revive las 27,035 celdas que Kepler ya no tiene**.
`api:typecheck` sin caché, verde. Actualizados `REGISTRO_CANONICO_COMPLETO.md` y
`MODELO_CANONICO_DATOS.md`, que seguían declarando `commercial.stock` como la fuente de la existencia.

⚠️ **El corte no surte efecto hasta que la imagen de ingesta se despliegue** (el paso vive en
`run-prod-feeds.js`, dentro del pod `feeds-cron`). Hasta entonces el importer sigue escribiendo cada 15
minutos. Empujar y desplegar: de Edgar.

### 5.5 Lo que el borrado de los `NA` dejó a la vista — **D-EX9**

Los 64,564 renglones `NA` que se borraron eran lo que `GET /inventory/unlocated` («por ubicar» de
Ubicaciones) listaba: **30,041 de ellos tenían saldo**, con 107.7 M de piezas — es decir, la pantalla
mostraba el almacén entero como «por ubicar», topado a 1,000 renglones, encabezado por el `NA` del CEDIS
con 97 M de piezas de un solo SKU. Hoy muestra sólo los lotes fechados sin ubicar.

El paso 2 de `[CANON.7.4c]` preveía que «por ubicar» leyera el `NA` **derivado** (existencia del ODS −
lo declarado), y eso **no se implementó** en `bin-location.unlocated`: sigue leyendo `stock_lots` crudo.

⚠️ Y hay algo más de fondo: esa pantalla pertenece al sistema **lote × bin** (`stock_lot_locations`,
**1 fila en prod**), que compite con **UB** (`bin_assignments`, producto × presentación, 30 asignaciones
en el piloto de PH). Reconstruirla sobre el ODS sin decidir cuál de los dos vive sería construir sobre
el que está muerto.

- **D-EX9 (Edgar):** «por ubicar» se deriva del ODS (existencia − lo ubicado) **o** se retira porque UB
  la reemplaza. Uso medido: 110 llamadas en 90 días, 16 en noviembre y de `direccion`/`superadmin` — en
  octubre, cuando corría el piloto, eran 174 con `almacenista`. Recomendación: **que la reemplace UB**,
  porque el auxiliar por lote lleva una sola fila desde que existe.

---

## 6. Re-medido el 2026-12-07 — ¿lo que no sale del ODS de verdad no puede?

> **Pedido, literal (Edgar, 2026-12-07):** «revisa que todo lo que no salga del ODS verdaderamente no pueda salir del
> mismo. Siempre hay que simplificar todo».
>
> **Cómo se midió:** horario vivo del pod `feeds-cron` y los grupos sin comentar de `run-prod-feeds.js`; qué conexión abre
> cada script (`git grep` de sus variables de conexión, no de sus comentarios); prod en sólo lectura (`pg-prod`,
> `system_identifier` 7688376744939610156) y el consolidado en `pgvector-md`. **El árbitro de cada venta fue la base
> Kepler de la propia sucursal** (por `dblink` desde el consolidado), con la misma huella por (sucursal, día) de
> `[OPS.IO.3]`: renglones y `md5` de 10 columnas, montos redondeados a 4 decimales.

**Universo hoy:** 42 scripts con reloj en la ingesta (eran 61 el 11-nov y 46 el 18-nov), más 10 carriles en ciclo y 3
CronJobs del ODS. Los que leen una fuente que **no** es un ODS, con su veredicto:

| Fuente | Quién la lee | Veredicto | Lo medido |
|---|---|---|---|
| **`mart.ventas`, parte de sucursales** (`md_01`…`md_08`) | `import-sales-fact` (loop 60 s + nocturno), `rotation-`, `top-sellers-from-consolidado`, `customer-sales`; la alimenta `refresh-consolidado` cada 2 min | ✅ **SÍ sale del ODS, y mejor** | 60 días × 8 sucursales: 449 de 480 sucursal-días idénticos. Los 31 distintos (02, 06, 08), arbitrados contra la base de la sucursal: **el ODS acierta 31 de 31; el mart, 0**. El mart sólo rehace los últimos 7 días, así que lo que Kepler cambia después nunca le llega: es una copia **peor** que el ODS. → `[CANON.2.1]` |
| **Push de camionetas de Padre Hidalgo** (`ruta_21`…`ruta_28` = almacenes `01-001`…`01-006`) | `route-push-lines`, `route-push-monthly`, `sales-fact` | ✅ **Ya está en el ODS** (base 01), al día siguiente | Semana 24–30 nov: 1,055 de 1,059 folios iguales al centavo. Los otros 4: tres tickets de $0.01 y uno de $285. Hoy el push trae lo del día y el ODS todavía no (la camioneta sincroniza al cerrar): **el push sólo aporta lo intradía**. Además el mart la cuenta dos veces (`md_01` y `ruta_2x`) |
| **Push de camionetas de Canindo** (`ruta_501`…`ruta_505` = `06-001`…`06-005`) | `canindo-routes-monthly`, `reconcile-route-provenance`, `sales-fact` | ⛔ **NO está en el ODS** | 0 folios en el ODS; ~$566 mil por semana. Cada camioneta corre su propio Kepler y la base 06 sólo recibe fragmentos. → **D4** (firmada el 17-nov: que el push entre al ODS). ⚠️ Riesgo medido para su diseño: **una camioneta reutiliza folios** (`01-006` / `0001309` existe el 31-ago en la base 01 y otra vez el 27-nov en la camioneta): la llave no puede ser sólo almacén + folio |
| **ContPAQi por SQL Server directo** | `contpaqi-polizas` y `-bank-movements` (cada minuto), `-ledger` y `-suppliers` (cada 2 h), `-cfdis` ×2 (cada 5 min) + completo nocturno, `derivar-reglas` (mensual) | ✅ **SÍ sale de `contpaqi_ods`** | Las 14 tablas que leen están en `contpaqi_ods`, todas con filas (pólizas, movimientos, cuentas, saldos, proveedores, `asoccfdis`, y de ADD comprobante, conceptos, documento e impuestos), con la contabilidad cada ~5 min y lo demás cada hora (`contpaqi_replica_ct` / `_resto` en `ok`). Hoy son ~3,500 corridas al día contra el SQL Server para traer lo que la réplica ya trajo. Costo de repuntar: pólizas y bancos pasan de 1 a ~5 min de frescura mientras no haya Change Tracking (decide Edgar) |
| **Tickets en vivo** (`store-poller`, cada 25 s) | lee las réplicas de sucursal directo | 🟡 **Puede salir del ODS por evento** | Los carriles `ods-live-*` corren 9/9 sucursales en ciclo. ⚠️ **NO MEDIDO**: la latencia del ODS contra los 25 s del poller. Se mide antes de mover nada |
| **Réplica directa `md.*`** en `product-sales-daily` y `ledger-chain` | sólo con `--source=branch` | ✅ ya leen el ODS por omisión | La rama `--source=branch` es código muerto: se borra |
| **Wincaja** | `mv_wincaja_sales_daily` (refresco nocturno de `AnalyticsRefreshService`) | Historia anterior a Kepler: no puede salir del ODS, **pero no necesita reloj** | Último dato importado el 29-sep. El refresco nocturno recalcula 69 días seguidos lo mismo: se retira el refresco y la tabla queda como historia congelada |
| CAOS, relojes checadores, GPS de flota, descargas del banco | sus carriles propios | ⛔ **Fuentes de origen**: no son Kepler | Correcto que no salgan del ODS |

**Lo que de verdad no puede salir del ODS hoy:** la venta de las 5 camionetas de Canindo (D4) y las fuentes de origen
que no son Kepler. Todo lo demás de la tabla tiene su dato en un ODS y hoy lo lee de otro lado.

⛔ **Hallazgo de seguridad:** `refresh-consolidado.js` y `import-route-push-lines.js` traen como valor por omisión una
cadena de conexión al consolidado **con su contraseña en claro**, y el repo es público. Es la misma clase del hallazgo de
ContPAQi del 17-nov. Credenciales: regla 7, decide Edgar (rotar y quitar el valor por omisión).

**Orden propuesto (dinero × esfuerzo):**

1. **ContPAQi → `contpaqi_ods`** (7 importers, talla M; sólo pide la firma de Edgar sobre la frescura).
2. **Venta → `sales_daily` desde el ODS** (`[CANON.2.1]`): la raíz de la cadena de Pedido. Con eso mueren
   `refresh-consolidado`, la copia de 10 GB y el doble conteo de Padre Hidalgo. Talla XL; Canindo entra por D4.
3. **D4, el push de Canindo al ODS**, con la llave que aguante folios reutilizados.
4. **Talla S:** borrar `--source=branch`, retirar el refresco de Wincaja y, medida antes la latencia, los tickets en vivo
   por evento.

⚠️ `[OPS.IO.3]` (2026-12-07) abarató el refresco de una copia que, medido aquí, **no debería existir**: sirve mientras
viva el mart y se va con él. El `VACUUM FULL` de `mart.ventas` quedó agendado **una sola vez** para el 8-dic a las 00:30
(pedido de Edgar; `md:~/ops/prod/vacuum-mart-ventas-una-vez.sh`, bitácora en `vacuum-mart-ventas-2026-12-08.log`).

### 6.1 El punto 1, hecho el mismo día (`[CANON.7.7]`), y lo que la tabla de arriba decía de más

> **Pedido (Edgar, 2026-12-07):** «sí, empieza con ContPAQi».

⛔ **Corrección a la fila de ContPAQi:** no son las 14 tablas. La contabilidad (`ct_*`) sí está al día cada ~5 min, pero
las tablas grandes del ADD (`add_comprobante`, `add_conceptos`, `add_documento`, `add_impuestostotalizados`,
`add_impuesto_traslado*`: 17 tablas en `_sync_status`) están **«sin carril» desde el 2026-10-30**: pasan de 100 mil filas
y no tienen llave entera, así que la sincronía no las compara y valen la carga completa de ese día. Y el XML de cada
CFDI no se replica a propósito (~18 GB). **Los CFDIs no pueden salir hoy de `contpaqi_ods`**: `import-contpaqi-cfdis`
sigue leyendo el SQL Server. El único otro consumidor de esas tablas (`rep-de-factura.sql.ts`) ya lo declara.

**Lo que cambió**, medido antes contra prod (sólo lectura):

| Carril | Antes | Ahora | Paridad medida |
|---|---|---|---|
| Pólizas (`gl_polizas` + `gl_poliza_lines`) | SQL Server, cada minuto | réplica, tras cada vuelta buena de ella | 21,001 de 21,001 firmas iguales; 270,733 de 270,733 patas con la misma llave; en seco, **delta 0** |
| Bancos (`contpaqi_bank_movements`) | SQL Server, cada minuto | réplica, tras cada vuelta buena | 171,280 de 171,280 versiones de fila iguales; en seco, **delta 0** |
| Balanza (`contpaqi_ledger_monthly`) | SQL Server, cada 2 h | réplica, cada 2 h | 58,955 renglones iguales; 4 distintos, todos de nov-2026 (la hora de desfase) |
| Proveedores (`contpaqi_suppliers`) | SQL Server, cada 2 h | réplica, cada 2 h | 3,444 de 3,444 |
| Derivador de reglas (mensual) | SQL Server | réplica | en seco: 26.8 % de pareo real contra 0.3 % del placebo (104×) |

- **Pólizas y bancos ya no tienen reloj.** El renglón de cada minuto salió de `ops/vl/crontab.feeds`; los corre el carril
  de la réplica (`32-contpaqi-replica`) **sólo si su vuelta de contabilidad salió bien**. Así el latido `feed_contpaqi`,
  que la guarda de frescura del libro de compras toma como «el espejo está al día hasta aquí», no puede decir «al día»
  sobre una réplica parada. Frescura: de ~1 min a ~5 min (lo que tarda la réplica).
- El CFDI de cada pata se busca por índice en `ct_asoccfdis`; antes se traían las ~1 millón de asociaciones en cada
  corrida con cambios.
- Ninguno de los cinco trae ya la contraseña del SQL Server escrita en el código. Queda en `import-contpaqi-cfdis.js` y
  `add-xml.js` (regla 7: rotarla, decide Edgar).

**Dos defectos previos que la paridad destapó** (iguales con las dos fuentes, no los trae el cambio):

1. ⛔ **La balanza nunca borra.** El importer sólo hace UPSERT: el renglón (cuenta, mes) que contabilidad deja en cero se
   queda con su valor viejo. Hoy son **49 renglones de jun–nov 2026**, y el grueso es la **«Cuenta de Cuadre» con
   $12.9 M de abonos (jul–oct)** que en ContPAQi ya está en cero. → `[CANON.7.8]`: el importer ahora borra lo que la
   réplica ya no tiene. **Antes:** 49 renglones de más ($1,253,598.29 de cargos, $13,213,209.26 de abonos); su modo en
   seco cuenta exactamente esos 49, con esas sumas. **Después:** se mide en prod tras desplegar. ⛔ Con tope (hoy 591 =
   1 % de la tabla): prueba negativa con media réplica → quiere borrar 29,529, se niega, no escribe nada y sale 1. Para
   un borrado grande que sí sea real, `--sin-tope` a mano.
2. La firma de pólizas no incluye `AsocCFDIs`: si se quita la asociación de un CFDI sin tocar la póliza, `cfdi_uuid`
   conserva el viejo. Medido: 8 patas de una póliza (2026-07, tipo 2, folio 116). `--full` lo corrige.

**Lo que seguía simplificando** (borra tablas: lo decidió Edgar el mismo día, hecho en §6.2): bancos, balanza y proveedores son copias exactas de
la réplica que sólo lee la API. Como **vista** sobre `contpaqi_ods` mueren sus tres importers y el defecto 1 desaparece
solo. Pólizas no puede: `gl_polizas` también guarda las pólizas de Kepler (84 mil de 157 mil).

### 6.2 Bancos, balanza y proveedores, de copia a VISTA (`[CANON.7.9]`)

> **Pedido (Edgar, 2026-12-07):** «sí, empuja y prepara las vistas» — incluido borrar las tres tablas copia.

Las tres tablas pasan a ser **vistas sobre `contpaqi_ods`** con el mismo nombre, las mismas columnas, los mismos tipos y
el mismo orden: ningún lector cambia (`migración 20261207160945`; índices de la réplica en `20261207160943`). Sus tres
importers se retiran, y con ellos el grupo `contpaqi-slow` y su renglón del crontab. Tras cada vuelta de la réplica sólo
corren las pólizas.

**Paridad, celda por celda, cuerpo de vista contra tabla** (prod, sólo lectura):

| Copia | Iguales | Sólo en la tabla | Distintas | Quién tiene razón |
|---|---:|---:|---|---|
| Bancos | 171,281 | 0 | `concepto` en **1,886** | la **vista**: Contabilidad corrigió el encabezado de esas pólizas y el importer, que comparaba la versión del movimiento, nunca se enteró |
| Balanza | 58,959 | **49** | 9 importes de nov-2026 | la **vista**: los 49 son los de `[CANON.7.8]` y los 9, frescura (tabla 14:25, réplica 15:00–16:07) |
| Proveedores | 3,444 | 0 | 0 | — |

- **El redondeo no cambia nada:** `round(x::numeric, 2)` y el `Math.round(x*100)/100` de los importers coinciden en las
  206,359 celdas de la balanza y los 411,019 movimientos desde 2024.
- **Las llaves son únicas en la réplica:** ninguna póliza, saldo, cuenta afectable ni proveedor repetido; ninguna (cuenta,
  ejercicio) con cargos sin abonos o al revés.
- **Ensayada contra prod en una transacción que se deshizo** (desde el pod `api`, el entorno del aplicador): `up()` →
  `up()` otra vez → `down()` → `ROLLBACK`, verde en los 10 controles. Encontró una **cuarta** vista dependiente que la
  medición a mano no vio (`v_pago_sugerido`, sobre `v_supplier_account_proposal`): la migración las guarda y las recrea
  desde su definición viva, sin nombrarlas.

**Lo que cuesta:** leer una vista calcula. Con los lectores reales: bancos 152–245 ms (tabla 1–50 ms), balanza por cuenta
369 ms, un mes 879 ms, y `v_expense_arbiter` (Presupuestos › Resultado) **1.8 s contra 245 ms**. La balanza por prefijo
de cuenta sale *más rápida* que la tabla (369 ms contra 1,774 ms): la copia pesaba 177 MB para 59 mil renglones.

**Lo que se declara:** una carga **completa** manual de la réplica vacía con `TRUNCATE` y rellena fuera de transacción;
mientras corre, las tres vistas se leen a medias. Va fuera de horario. La sincronía de cada 5 min recopia por tramos,
cada uno en su transacción. Sin la réplica (CI, dev) la migración no hace nada y las copias siguen siendo tablas.

#### Aplicado en prod (2026-12-07)

Edgar lo pidió el mismo día, en horario hábil («sí, hazlo»). Los tres índices se crearon fuera del aplicador
(`CONCURRENTLY` con `lock_timeout` largo, 5.6 s, válidos) y la migración `20261207160943` los registró (lote 1372).
Antes del cambio, las tres copias se respaldaron con `pg_dump -Fc` en `md:~/respaldos/canon79/`: el `down()`
reconstruye la tabla **desde la vista**, así que sin ese archivo no habría vuelta al contenido de la copia. El respaldo
se conserva hasta que el cuadre de Finanzas del día confirme. `20261207160945` corrió en 10.3 s (lote 1373) y se soltó
`925dbc619` enseguida.

| copia → vista | filas | se van | llegan | sumas |
|---|---:|---:|---:|---|
| bancos | 171,288 → 171,288 | 0 | 0 | depósitos y retiros iguales al centavo |
| balanza | 59,008 → 58,962 | 50 | 4 | abonos $25,879.9 M → $25,870.1 M (los renglones que ContPAQi ya dejó en cero) |
| proveedores | 3,444 → 3,444 | 0 | 0 | 3,431 con RFC en los dos |

Después, contra la línea base tomada antes: las 3 son vista con la misma ACL; las 4 dependientes conservan md5 y ACL
(`v_pago_sugerido` `35e0d87b`); `app_runtime` las lee. La consulta de la app sobre `v_pago_sugerido` tarda
1.1–1.3 s (media histórica 3.2 s).

⛔ **La frontera que el plan no vio:** el aviso de la campana de Finanzas («ContPAQi · Bancos: N movimientos nuevos»)
contaba `computed_at`, que en la vista es cuándo la réplica copió la fila. La réplica recopia tramos enteros, así que
el aviso habría dicho miles sin que hubiera uno. Se corrigió en el mismo frente: cuenta por `id_movimiento`. Al
medirlo apareció que «Kepler · Tesorería» ya contaba todo cada 30 min (`now() AS computed_at`): `[CANON.7.10]`,
`AUD-DAT.36`.

### 6.3 Las tres de talla S, medidas antes de tocarlas (`[CANON.7.11]`, 2026-12-07)

**`--source=branch` — se borró.** Ningún horario la usaba: ni el `crontab` de `feeds-cron`, ni los manifiestos de
`ingesta`, ni los CronJobs (medido en `md`). No vivía en dos importers sino en **once**; en los once queda sólo la
lectura de `kepler_ods`, con el mismo SQL y los mismos parámetros.

**El refresco nocturno de Wincaja — ⛔ NO se retira; la tabla de arriba se equivocó dos veces.**

| Decía | Medido (prod, sólo lectura) |
|---|---|
| «último dato importado el 29-sep» | ✅ **cierto**: la última importación de `wincaja.maestro_mov_almacen` es del 29-sep a las 12:05. ⚠️ Pero la matvista llega al **6-dic**: son 4 renglones de la 22 con fecha **futura** (2026-12-06, de esa misma carga) que el corte en `now()` deja entrar cuando llega su día; la 10 trae otros 4 con fecha 2029-08-03. *Corregido el mismo día: la primera versión de este renglón decía «la 22 sigue cargando»; la fecha de importación lo desmiente.* |
| «recalcula 69 días seguidos lo mismo» | su definición cruza `product_label_prices` (la caja de cada producto, viva: último cambio el 7-dic 17:36) y corta en `now()`. Refrescarla **sí cambia** su contenido |

Retirarla congelaría la caja con la que se convierte toda la historia de Wincaja, y las fechas futuras entrarían o no
según el día del último refresco. Para retirarla de verdad hace falta **una decisión que no es de código** —si la
historia de Wincaja se convierte con la caja **de hoy** o con la del día de la venta— y **sacar las fechas futuras**
(ningún ticket es de 2029: son error de captura). Hasta entonces el refresco se queda.

**Tickets en vivo por evento — la latencia ya no es obstáculo.** Medido el 7-dic a las 18:03, en tres muestras con
20 s de separación:

- `store-poller` tarda, desde la hora del ticket hasta que lo empuja, **45 s** (p50), **70 s** (p90) y **84 s** (p99),
  sobre 296 tickets de la última hora.
- De los 188 tickets que el poller empujó en los últimos 40 min, **188 ya estaban en `kepler_ods.kdm1`**, también los
  de 0–2 min. En sentido contrario, de los 52–58 tickets del ODS de los últimos 15 min, el poller no tenía **0, 0 y 1**.

El ODS llega igual o antes que el poller. Lo que falta para retirarlo no es latencia sino diseño: el aviso por
WebSocket a `/tienda/live` cuando el carril del ODS trae un ticket nuevo (talla M, el primitivo «por cambio» del
punto 8 del anexo de retiro).
