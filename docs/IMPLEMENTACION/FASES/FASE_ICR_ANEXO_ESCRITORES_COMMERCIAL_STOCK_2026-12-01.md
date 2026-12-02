# Escritores y lectores de `commercial.stock` / `commercial.stock_movements`

> **Anexo de la Fase ICR.** Investigación de sólo lectura (código + prod) del 2026-12-01: quién escribe y quién lee `commercial.stock` antes de retirarla. Hecha por un agente analista por encargo del PM.

Medido en prod el 2026-12-01 (sólo lectura; host 192.168.0.222:5434, system_identifier 7688376744939610156). Código leído en `main` del árbol compartido. Rutas relativas a `libs/commercial/src/lib/` salvo que se indique.

## 0. Hallazgo principal

1. `commercial.stock` (59,270 filas, 25,781 con cantidad distinta de cero) tiene su ÚLTIMA escritura el **2026-11-25 16:05** (`max(updated_at) = max(created_at)`). Del 26-nov al 1-dic: **0 escrituras**. La escritura masiva fue el 24-nov ~20:00 (20,878 filas en una hora, `updated_by` NULL: el importer `import-branch-stock-live`) y se fue apagando hasta el 25-nov 16:05. **Ningún escritor de código se ejecutó desde que murió la tabla.**
2. `commercial.stock_movements` es OTRA cosa: **sigue viva** como libro del APARTADO de pedidos (`reserve`/`release`/`sale`, escrito por `OrderStockService`, último 2026-11-28: 17 `sale`). **No se retira.** Sólo los escritores que mueven `commercial.stock` (in/out/adjust) son los candidatos.
3. Tabla entera de movimientos desde siempre: 119 filas = `order` 40 · `receiving_audit` 48 · `receiving_session` 21 · `goods_receipt` 10. Cero con `reference_type` NULL (o sea, `POST /inventory/movements` y `POST /inventory/adjust` NUNCA se usaron en forma que deje rastro), cero `inventory_count`, cero `route_ticket`.
4. `pg_stat_user_tables` da 0 inserciones/updates en las dos tablas (estadísticas reiniciadas): no sirve como prueba; se usó `updated_at`/`created_at`.

Por día en `commercial.stock` (filas con `updated_at` / `created_at` ese día, fechas en hora UTC-6 de la base):

| día | updated | created |
|---|---:|---:|
| 20-nov | 16 | 19 |
| 21-nov | 33 | 38 |
| 22-nov | 26 | 12 |
| 23-nov | 40 | 19 |
| 24-nov | 23,472 | 25 |
| 25-nov | 2,376 | 19 |
| 26-nov a 1-dic | 0 | 0 |

Por día en `commercial.stock_movements` desde 20-nov: sólo `order/sale` 17 filas el 28-nov. Antes: `order/release` 17-nov (6), 14-nov (2), 13-nov (2), 12-nov (2); `order/sale` 11-nov (3), 29-oct (4); `goods_receipt/in` 16-oct (9), 7-oct (1); `receiving_audit/in|adjust` 18-sep a 7-oct; `receiving_session` hasta 18-sep.

Dependencias en prod: **0 vistas/materializadas** y **0 funciones** (`prokind='f'`) que referencien `commercial.stock` o `commercial.stock_movements`. Triggers sobre `commercial.stock`: `trg_auto_populate_tenant_id` (BEFORE INSERT) y `trg_rebalance_stock_lots` (AFTER INSERT OR UPDATE OF quantity → `commercial.fn_rebalance_stock_lots()`, escribe `stock_lots`/`stock_lot_movements`). Sobre `stock_movements`: sólo `trg_auto_populate_tenant_id`. Ambas tablas tienen RLS forzada.

## 1. Caminos que ESCRIBEN

Todos escriben en la misma transacción `commercial.stock` + `commercial.stock_movements` (salvo donde se indica).

| # | Camino | archivo:línea | Disparador | Quién lo usa (pantalla) | Evidencia en prod |
|---|---|---|---|---|---|
| W1 | `InventoryCountService.reconcile` — ajuste al físico, set absoluto (congelado) o delta contra `book_at_count` (cíclico). Aplica a todo folio con `stock_source` distinto de `inventory`, incluido **`erp`** (el que abre hoy). | `commercial-inventory/inventory-count.service.ts:3625` (lee con FOR UPDATE), `:3663` update, `:3667` insert, `:3677` movimiento `adjust`/`inventory_count`. Guarda anti doble ajuste en `:3435-3475`. | `POST /commercial/inventory/counts/:id/reconcile` (`inventory-count.controller.ts:382`, permiso `COMMERCIAL_INVENTORY_RECONCILIAR`) | Pantalla de inventario por recorrido / supervisor (ICR, botón de cerrar folio) | **Nunca ejecutado en prod**: 0 folios reconciliados (6+2 `cancelled` erp/commercial, 4 inventory `cancelled`, 2 `counting` erp), 0 movimientos `inventory_count`. **Pero es el único con uso inminente** (inventario Yurécuaro 2-dic). |
| W2 | `CommercialInventoryService.recordMovementInTx` (movimiento in/out/reserve/release) y `recordMovement` | `commercial-inventory/commercial-inventory.service.ts:308` lee/lock, `:384` update, `:393` insert, `:404` movimiento. | `POST /commercial/inventory/movements` (`commercial-inventory.controller.ts:106`, permiso `COMMERCIAL_INVENTORY_AJUSTAR`); además lo llaman W2a y W2b | Pantalla Almacén > movimientos: `comercial.service.ts:1297` `recordMovement()` **no tiene ningún llamador** en `apps/view` | Sin movimiento con `reference_type` NULL jamás. Último rastro por W2a/W2b abajo. |
| W2a | Recepción de vale (cierre con luz verde) llama a W2 por renglón | `commercial-receiving/receiving-session.service.ts:1650` (`recordMovementInTx`, `reference_type='receiving_session'`) | Cierre del vale de recepción | Recepción de mercancía (RE) | Último movimiento `receiving_session`: 2026-09-18. `receiving_sessions` cerradas: última 2026-10-07, 0 desde 20-nov. |
| W2b | Captura de lote del auditor llama a W2 (`recordMovement`) o `assignLotToUndeclared` (W3) | `commercial-receiving/receiving-auditor.service.ts:683` y `:673` | Captura de lote en recepción auditada | Auditor de caducidades en recepción | Último `receiving_audit`: 2026-10-07; capturas (`receiving_lot_captures`): 58, última 2026-10-07 23:24. |
| W3 | `assignLotToUndeclared` | `commercial-inventory/commercial-inventory.service.ts:470` (lee), `:503` update, `:507` movimiento | Sólo desde W2b | idem | idem (2026-10-07) |
| W4 | `adjustStock` (ajuste a saldo deseado) | `commercial-inventory.service.ts:684` lee, `:703` update, `:711` insert, `:721` movimiento | `POST /commercial/inventory/adjust` (`controller:116`, permiso AJUSTAR) | Ninguno: no hay llamador en `apps/view` | 0 movimientos `adjust` con referencia nula; los 10 `adjust` son de `receiving_audit` (18-sep). |
| W5 | OE de compras: `moveStock` en `createReceipt` | `commercial-replenishment/commercial-purchase-orders.service.ts:437` lee, `:445` update, `:447` insert, `:452` movimiento `goods_receipt` | `POST /commercial/purchase-orders/:id/receipts` (`controller:111`) | `compras.service.ts:1972` `createReceipt` (Compras, orden de compra) | **Apagado por código**: `createReceipt` lanza `ConflictException` desde la primera línea porque `D21_APAGA_DOCUMENTOS_PROPIOS = true` (`:181`, D21 desde 2026-10-26). Último movimiento `goods_receipt`: 2026-10-16; último `goods_receipts` creado: 2026-11-11. MUERTO por interruptor. |
| W6 | Control de rutas: carga de camión `stockInLine` | `commercial-route-control/commercial-route-control.service.ts:424` lee, `:431` update, `:435` insert, `:444` movimiento `route_ticket` (llamado desde `:384`) | `POST /commercial/route-tickets` con `ticket_type='carga'` y líneas | App vendedor, cierre/carga de ruta (`vendor.service.ts`) | `commercial.route_tickets` tiene **4 filas en toda su historia** (1 `carga`, última 2026-06-23; 3 `venta`, última 2026-07-17). Cero movimientos `route_ticket`. Prácticamente MUERTO. |
| W7 | Asignación de SKUs a pasillo: UPDATE de `aisle_id`/`updated_at` (no toca `quantity`; no dispara el trigger FEFO) | `commercial-inventory/warehouse-aisles.service.ts:190` (construcción) y `:~200` `q.update({aisle_id,...})` | `POST /commercial/inventory/aisles/assign` | Almacén > Pasillos (`/almacen/inventory/aisles`, `almacen-tabs.ts:308`) | 0 escrituras desde 26-nov. El catálogo de pasillos es el «catálogo muerto» (ICR.T0): 0 filas con `aisle_id`. Escribe una tabla muerta; sólo toca columna de ubicación. |
| W8 | Importer `import-branch-stock-live` (único escritor de `quantity` hasta el 25-nov) | `database/importers/kepler/import-branch-stock-live.js` (cabecera `:7,:23,:34`); calendario `database/importers/orchestrator/schedules.js:25` aún lista `mode: 'stock'` | PM2 `sync-stock` / orquestador | (ninguna: alimentaba la copia) | Retirado del carril en `34d5c32d5` (CANON.7.5, 25-nov). Última escritura 25-nov 16:05. **MUERTO**; la línea de `schedules.js` queda como residuo a verificar. |
| W9 | Trigger `trg_rebalance_stock_lots` (efecto, no escritor de `stock`) | `database/migrations-newdb/20260618210000_stock_lots_invariant_trigger.js` (más 20260618220000 y 20261120150025) | Se dispara al insertar/actualizar `quantity` en `commercial.stock` | — | Como nadie escribe `stock`, no se dispara. `stock_lots` y `stock_lot_movements` **sí** se actualizaron hoy (máx. 2026-12-02 00:28 UTC) por el camino nuevo de lotes por evento del ODS (migración `20261120150025_canon74c...`), no por este trigger. |
| W10 | Apartado de pedidos: `OrderStockService.movimiento` — SÓLO escribe `stock_movements` (no `stock`) | `commercial-orders/order-stock.service.ts:67` (reserve/release/consume), y `commercial-stock-reservation/stock-reservation-cron.service.ts:58` (cron cada 5 min libera reservas vencidas) | Crear/editar/cancelar/entregar pedido; reservas de TLMK/portal | Pedidos, portal, tomar pedido | **VIVO** (último 2026-11-28). Libro del apartado derivado (`stock-state.ts:85,150` `APARTADO_VIVO_SQL`). |
| W11 | Scripts de una sola vez (DELETE/UPDATE manuales) | `database/scripts/{brands-normalize,products-normalize,cleanup-invented-data}.js`, `local-*.sql`, `railway-*.sql`; migraciones `20260826180000_fix_soft_deleted_products_residue.js` | A mano | — | Fuera del camino de la app; no corren solos. |

Pruebas de integración que también escriben (siembra): `inventory-count.escrituras.it.spec.ts`, `lotes-fefo-por-evento.it.spec.ts`, `inventory-monitoring.it.spec.ts`, `inventory-motivo-y-reparto.it.spec.ts`, `order-stock.it.spec.ts`, `fefo-unidad-base.servicio-real.spec.ts`. Fijan comportamiento vigente (p. ej. `inventory-count.escrituras.it.spec.ts:844` «el ajuste cae en `commercial.stock`»); habrá que actualizarlas con el cambio.

## 2. Caminos que LEEN `commercial.stock` (tabla, no vista)

Los lectores de existencia de pantallas ya migraron al ODS (CANON.7.2-7.4): `listStock` y `stockSummary` (`commercial-inventory.service.ts:116,207` usan `EXISTENCIA_ODS_CON_APARTADO_SQL`), reabasto/criticalStock, pedidos, cotizaciones, alertas, pricing, historial, snapshot (los specs `stock-state.spec.ts:157`, `commercial-pricing.stock-state.spec.ts`, `por-vencer.spec.ts`, `existencia-ods-lectores.spec.ts` lo fijan). Los que **todavía leen la tabla**:

| # | Lector | archivo:línea | Qué depende |
|---|---|---|---|
| R1 | Abrir folio con `stock_source='commercial'` | `inventory-count.service.ts:1070` (`FROM commercial.stock s` → `expected_qty`) | Sólo si el almacén no tiene existencia ERP ni `inventory.warehouse_stock` (`:938-944`). En prod los folios `erp` son 8, `commercial` 2 cancelados. Daría un teórico congelado al 25-nov. |
| R2 | Producto fuera de lista encontrado al contar: teórico = ERP, si no hay, `commercial.stock` | `inventory-count.service.ts:1437` (`COALESCE(... v_erp_stock_on_hand, ... commercial.stock, 0)`) | Captura de inventario (ICR.M45). Con el ERP sin fila cae a la copia congelada. |
| R3 | Línea base `book_at_count` en folio cíclico no congelado (`stock_source` no inventory) | `inventory-count.service.ts:1784` | Delta relativo del ajuste W1: base leída de la copia congelada, no del ERP. **Riesgo directo para el cierre del 2-dic si el folio es no congelado.** |
| R4 | `reconcile` lee saldo y reservado con FOR UPDATE | `inventory-count.service.ts:3625` | Es parte de W1. |
| R5 | `getStockForProduct` | `commercial-inventory.service.ts:255` | `GET /commercial/inventory/stock/:warehouse_id/:product_id` (`controller:53`). Detalle por producto/almacén. No se encontró llamador en `apps/view` para esa ruta exacta (a confirmar). |
| R6 | Locks de W2/W3/W4 (lee la fila antes de escribir) | `commercial-inventory.service.ts:308,470,684` | Sólo en esos escritores. |
| R7 | Pasillos: carga por pasillo y «sin pasillo»; marcas con stock | `warehouse-aisles.service.ts:67,80,97` | Pantalla Almacén > Pasillos: unidades/SKUs por pasillo y dropdown de marcas con stock — **muestra datos congelados al 25-nov**. |
| R8 | Sonda de frescura | `apps/api/src/modules/db-health/db-health.service.ts:82` (retirada), `:278,309` (sonda «Stock CEDIS 00 foto congelada») | Sólo operación/monitoreo; ya declara congelada. |
| R9 | Pruebas (specs) | ver sección 1 | — |
| R10 | Etiqueta histórica | `existencia-historico.service.ts:364` y `libs/contracts/src/http/existencia-historico.contract.ts:187` (`'commercial.stock'` como texto de `stock_source` de fotos viejas) | Es una cadena, no lee la tabla. |

Lo demás que aparece al grepear (`stock-snapshot.service.ts`, `kepler-consolidado.service.ts:128`, `alerts-scanner`, `replenishment`, `vendor-*`, `app.routes.ts:2161`) son comentarios que dicen que YA NO la leen.

## 3. Veredicto por camino

| Camino | Veredicto | Razón |
|---|---|---|
| W8 importer `import-branch-stock-live` | **MUERTO** | Sin escritura desde 25-nov 16:05. Confirmar y quitar el renglón de `schedules.js:25`. |
| W5 OE `createReceipt`/`moveStock` | **MUERTO** (interruptor D21) | Lanza 409 siempre; último movimiento 16-oct. |
| W6 control de rutas `stockInLine` | **MUERTO en la práctica** | 1 carga en toda la historia (23-jun). Código activo; basta con que alguien suba una carga para escribir una existencia que nadie lee. |
| W2a/W2b/W3 recepción (vale y auditor) | **MUERTO en la práctica, pero código vivo** | Último movimiento 7-oct. Si Recepción 360 vuelve a usarse, escribirá `stock` y nadie lo leerá (huérfano). |
| W2 `POST /inventory/movements` y W4 `POST /inventory/adjust` | **MUERTO** (sin llamador, sin filas) | Expuestos con permiso AJUSTAR; la UI no los llama. |
| W7 `assignSkus` (aisle_id) | **HUÉRFANO** | Escribe una columna cuyo catálogo está muerto (ICR.T0). Lo leen R7 (pantalla Pasillos). Retirar junto con la pantalla. |
| W1 `reconcile` | **VIVO inminente** (nunca ejecutado en prod; se ejecutará con el inventario del 2-dic) | Escribe `commercial.stock` y su libro; sus lectores R1/R2/R3 también apuntan a la copia congelada. Esto es lo que hay que cambiar ANTES. |
| W10 `OrderStockService` / cron de reservas (en `stock_movements`) | **VIVO y necesario** | Libro del apartado. No tocar. |
| W9 trigger rebalance de lotes | **MUERTO** (sin disparo) | Se queda sin función cuando se retire la tabla; los lotes ya van por evento del ODS. |
| R1, R2, R3 | **VIVOS (lectura de datos congelados)** | Mezclan un teórico del ERP con la copia del 25-nov. |
| R5, R7 | **HUÉRFANOS / pantalla con datos viejos** | R7 sí tiene pantalla (Pasillos). |
| R8 | Operativo | Sonda de monitoreo. |

## 4. Recomendación para retirarla sin romper nada (orden)

1. **Antes del 2-dic, decidir el destino del ajuste de `reconcile` (W1)**: hoy el cierre de un folio `erp` escribe `commercial.stock` + movimientos `inventory_count` y NADIE lo lee, y además `BRECHA_BACKEND` ya señala que cablear Kepler sin retirar esto deja dos libros. Cambiarlo para que `reconcile` NO escriba `stock` (guarde el resultado en `inventory_count_items` y emita el archivo/escritura a Kepler) y conserve la guarda de doble ajuste apoyada en la marca `reconciled_at` (no en `stock_movements`, `:3435-3475`).
2. **R3 (`book_at_count`, `:1784`) y R2 (`:1437`)**: cambiar la fuente a `analytics.v_erp_stock_on_hand` (ya es la primera preferencia en R2; quitar el `COALESCE` a `commercial.stock`). R3 debe leer el ERP; si el ERP no tiene fila, `NO MEDIDO`/0 declarado, no la copia.
3. **R1 (`:1070`)**: el camino `commercial` sólo se alcanza si no hay existencia ERP ni `inventory`; rechazar con mensaje claro en vez de abrir con teórico congelado.
4. **Apagar escritores muertos con interruptor/409, uno por uno, y probarlos** (regla 12/13): W2 `/inventory/movements` y W4 `/inventory/adjust` (sin llamador; quitar `recordMovement` de `comercial.service.ts:1297`), W6 `stockInLine` (dejar el ticket y quitar la carga a stock), W2a/W2b/W3 (recepción: dejar el vale y la captura de lote sin tocar `stock`; ojo: `receiving-session.service.ts:1623,1641` y `receiving-auditor.service.ts:648` usan `stock_movements` como idempotencia/enlace `stock_movement_id` — hay que cambiar esa idempotencia a otra marca antes de dejar de escribir el movimiento), W5 (ya apagado; borrar el código muerto de `moveStock`).
5. **Pantalla Pasillos (W7/R7)**: retirar o moverla a `warehouse_bins` (ya es lo que usa ICR); deja de leer/escribir `stock.aisle_id`.
6. **Retirar `import-branch-stock-live` y su renglón en `schedules.js`** y la sonda R8 `stock_cedis_00`.
7. Sólo entonces: quitar `trg_rebalance_stock_lots` (ya no dispara) y declarar la tabla sin escritor. La tabla no se borra (regla 5). **No retirar `commercial.stock_movements`**: es el libro del apartado (W10) y lo leen `stock-state.ts`, `commercial-orders.service.ts:3061`, `inventory-investigation.service.ts:280`.
8. Actualizar las pruebas de integración que fijan el comportamiento vigente (`inventory-count.escrituras.it.spec.ts:844,913,972`, `inventory-monitoring.it.spec.ts`, etc.) con el cambio, y probar el cierre de un folio contra base real con el payload de la pantalla.

## 5. Límites de esta medición

- Las escrituras se infirieron por `updated_at`/`created_at` y por el libro `stock_movements`; un UPDATE que no toque `updated_at` (p. ej. `assignSkus` actualiza `updated_at`, pero un SQL directo no) no se vería. Con 0 filas tocadas del 26-nov al 1-dic, y estadísticas de PG en cero, no hay otra prueba de actividad.
- No se midió el uso real de los endpoints (telemetría por URL) ni si `GET .../inventory/stock/:wh/:prod` (R5) tiene llamador fuera de `apps/view`/`apps/vendor`.
- La hora de los timestamps está en la zona de la base (UTC-6 según el runner: «2026-11-24T06:00» corresponde a la medianoche local).
