# ICR · Anexo — Mapa de datos del inventario físico (`ICR.Z0.7`)

> **Fecha:** 2026-12-01 · **Fase:** ICR (inventario por recorrido) · **Tipo:** mapa de referencia, sólo lectura.
> **Cómo se hizo:** las llaves primarias y foráneas salen de `pg_constraint` y las vistas de `pg_get_viewdef`, leídas en la base de producción en **sólo lectura** el 2026-12-01 (el `system_identifier` coincidió con el de prod viva). Las filas son **conteos exactos** (`count(*)`) donde se midió, y `reltuples` (estimado del planificador, puede ir atrasado) donde se marca «≈». El «quién escribe / lee» sale de `grep` sobre `libs/commercial/src/lib/` (no se ejecutó nada).
> Complementa, sin repetirlos: [`BRECHA_BACKEND`](FASE_ICR_ANEXO_BRECHA_BACKEND_2026-12-01.md), [`ANALISIS_LINEA_BASE`](FASE_ICR_ANEXO_ANALISIS_LINEA_BASE_2026-12-01.md), [`ANATOMIA_INVENTARIO_FISICO_KEPLER`](FASE_ICR_ANEXO_ANATOMIA_INVENTARIO_FISICO_KEPLER_2026-11-27.md) y [`docs/ERP_KEPLER.md`](../../ERP_KEPLER.md) (§ de `kdil`/`kdik`).

Abreviaturas de archivos (todos bajo `libs/commercial/src/lib/`): **ICS** = `commercial-inventory/inventory-count.service.ts` · **IRQ** = `commercial-inventory/inventory-rack-queue.service.ts` · **ITS** = `commercial-inventory/inventory-team.service.ts` · **BLS** = `commercial-inventory/bin-location.service.ts` · **WAS** = `commercial-inventory/warehouse-aisles.service.ts` · **CIS** = `commercial-inventory/commercial-inventory.service.ts` · **WLA** = `warehouse-locations/warehouse-locations-assign.service.ts` · **WLB** = `warehouse-locations/warehouse-locations-bulk.service.ts` · **WFX** = `warehouse-locations/warehouse-fixtures.service.ts`.

---

## 1. Diagrama de relaciones

Sólo las relaciones **reales** (llaves foráneas declaradas) van con línea continua. Las que **existen por convención y no tienen FK** van con línea punteada y una etiqueta `sin FK`. Las vistas y las tablas del ODS no tienen FK: se unen por cláusula `JOIN` (etiqueta `vista lee`).

```mermaid
erDiagram
    warehouses ||--o{ inventory_counts : "FK warehouse_id (tenant_id,id)"
    warehouses ||--o{ warehouse_bins : "FK warehouse_id"
    warehouses ||--o{ bin_assignments : "FK warehouse_id"
    warehouses ||--o{ warehouse_aisles : "FK warehouse_id (MUERTO)"
    warehouses ||--o{ stock : "FK warehouse_id (MUERTA)"
    warehouses |o--o{ warehouses : "FK source_warehouse_id"

    inventory_counts ||--o{ inventory_count_items : "FK count_id CASCADE"
    inventory_counts ||--o{ inventory_count_scan_log : "FK count_id CASCADE"
    inventory_counts ||--o{ inventory_count_rack_state : "FK count_id CASCADE"
    inventory_counts ||--o{ inventory_count_assignments : "FK count_id CASCADE"
    inventory_counts ||--o{ inventory_count_sessions : "FK count_id CASCADE"
    inventory_counts ||--o{ inventory_count_interruptions : "FK count_id CASCADE"

    warehouse_bins |o--o{ inventory_count_items : "FK aisle_id SET NULL (nace NULL)"
    warehouse_bins |o--o{ inventory_count_assignments : "FK aisle_id SET NULL (desde mig 20261130122553)"
    warehouse_bins ||--o{ inventory_count_rack_state : "FK aisle_id CASCADE"
    warehouse_bins ||--o{ bin_assignments : "FK (warehouse_id,bin_id)"
    warehouse_aisles |o--o{ stock : "FK aisle_id (0 filas lo usan)"

    inventory_count_items |o..o{ inventory_count_scan_log : "item_id sin FK"
    warehouse_bins |o..o{ inventory_count_scan_log : "aisle_id sin FK"
    inventory_counts }o..o{ inventory_count_sequences : "folio = tenant,year (sin FK)"

    warehouse_bins }o..o{ v_warehouse_racks : "vista lee"
    bin_assignments }o..o{ v_product_bin_location : "vista lee"
    warehouse_bins }o..o{ v_product_bin_location : "vista lee"
    warehouses }o..o{ v_erp_stock_on_hand : "vista lee (kepler_code)"
    kdil }o..o{ v_erp_stock_on_hand : "vista lee"
    kdil }o..o{ v_inventory_count_book : "vista lee"
    warehouses }o..o{ v_inventory_count_book : "vista lee (kepler_code)"
    kdm1 }o..o{ v_inventory_cut_documents : "vista lee"
    warehouses }o..o{ v_inventory_cut_documents : "vista lee (kepler_code)"

    inventory_counts {
        uuid id PK
        text folio "UNIQUE (tenant_id, folio)"
        uuid warehouse_id FK
        text status
        text stock_source
        int current_pass
    }
    inventory_count_items {
        uuid id PK
        uuid count_id FK
        uuid product_id "sin FK"
        uuid aisle_id FK "warehouse_bins, siempre NULL"
        numeric expected_qty
        numeric book_at_count
    }
    inventory_count_scan_log {
        uuid tenant_id PK
        uuid count_id PK
        uuid scan_uuid PK
        uuid item_id "sin FK"
        text slot
        uuid aisle_id "sin FK"
    }
    inventory_count_rack_state {
        uuid id PK
        uuid count_id FK
        uuid aisle_id FK "warehouse_bins"
        int pass
        text status
        uuid holder_id
    }
    inventory_count_assignments {
        uuid id PK
        uuid count_id FK
        uuid user_id
        text assignment_role
        uuid aisle_id FK "warehouse_bins, siempre NULL"
    }
    inventory_count_sessions {
        uuid id PK
        uuid count_id FK
        uuid user_id
        int pass
        text status
    }
    inventory_count_interruptions {
        uuid id PK
        uuid count_id FK
        uuid user_id
        timestamptz left_at
    }
    inventory_count_sequences {
        uuid tenant_id PK
        int year PK
        int current_value
    }
    warehouse_bins {
        uuid id PK
        uuid warehouse_id FK
        text code "UNIQUE (tenant_id, warehouse_id, code)"
        text zona
        text pasillo
        int rack
        int nivel
        int pick_sequence
    }
    bin_assignments {
        uuid id PK
        uuid warehouse_id FK
        uuid bin_id FK
        uuid product_id FK "catalog.products"
        text papel
        timestamptz deleted_at
    }
    warehouses {
        uuid id PK
        text code "UNIQUE (tenant_id, code)"
        text kepler_code
    }
    warehouse_aisles {
        uuid id PK
        uuid warehouse_id FK
        text code
    }
    stock {
        uuid id PK
        uuid warehouse_id FK
        uuid product_id FK "catalog.products"
        uuid aisle_id FK "warehouse_aisles"
        numeric quantity
    }
    v_warehouse_racks {
        uuid id "id de un nivel del rack"
        text code "zona+pasillo+rack"
        int niveles
    }
    v_product_bin_location {
        uuid product_id
        uuid bin_id
        text tramo "zona-pasillo o sin-recorrido"
    }
    v_erp_stock_on_hand {
        uuid warehouse_id
        uuid product_id
        numeric qty_stock_units
    }
    v_inventory_count_book {
        uuid warehouse_id
        uuid product_id
        numeric qty_stock_units "c4+c8-c9, distinto de 0"
    }
    v_inventory_cut_documents {
        uuid warehouse_id
        text doc_class
        text kepler_status
    }
    kdil { text sucursal PK "PK real: ver ODS" }
    kdik { text sucursal PK "valuacion" }
    kdm1 { text sucursal PK "cabecera de documento" }
    kdm2 { text sucursal PK "renglon de documento" }
    kdij { text sucursal PK "kardex" }
```

Lo que el diagrama deja dicho y la prosa de los anexos no:

- **El eje de todo es `inventory_counts`**: seis tablas cuelgan de su `(tenant_id, id)` con `ON DELETE CASCADE`. Borrar un folio borra renglones, capturas, estado de racks, asignaciones, sesiones e interrupciones.
- **El «anaquel» es una fila de `warehouse_bins` (un nivel de rack)**, no de `warehouse_aisles`. Las tres columnas `aisle_id` vivas (`items`, `assignments`, `rack_state`) apuntan a `warehouse_bins(id)`, no a `warehouse_aisles`; la columna se llama «aisle» por herencia.
- **`kdik`, `kdm2` y `kdij` no las lee ninguna de las cinco vistas del inventario**: `v_erp_stock_on_hand` y `v_inventory_count_book` leen sólo `kdil`; `v_inventory_cut_documents` lee sólo `kdm1` (dos veces, cabecera y su recibo). `kdik`/`kdm2`/`kdij` las leen servicios (sección 4).

---

## 2. Objetos del inventario, uno por uno

Convenciones: PK = llave primaria; FK = llaves foráneas **declaradas** (las que no tienen FK se dicen aparte); filas = a 2026-12-01.

### 2.1 Folio de conteo y sus hijos

| Objeto | Qué es | Grano (una fila =) | PK | FK reales | Filas | Quién escribe | Quién lee | Estado |
|---|---|---|---|---|---:|---|---|---|
| `commercial.inventory_counts` | La cabecera de un conteo físico (folio) de una sucursal. | Un conteo (un folio) en un almacén. | `id`. Únicas: `(tenant_id, folio)`, `(tenant_id, id)` | `tenant_id` → `identity.tenants`; `(tenant_id, warehouse_id)` → `commercial.warehouses` (RESTRICT) | **14** (2 `counting`, 12 `cancelled`; `reltuples` decía 6) | ICS `openCount` (INSERT, ICS:949), `openCycleCount` (ICS:1154 usa el folio), `computeDiscrepancies` (UPDATE de estado, ICS:2154), `reconcile` (ICS:3713), `cancel` (ICS:3858), `advancePass` (ICS:4357/4374/4377) | ICS, IRQ, ITS, `inventory-investigation.service.ts:96`, BLS:471/499 y CIS:824 (candado de congelación), monitoreo | VIVA |
| `commercial.inventory_count_items` | El renglón de un producto dentro del folio con sus tres pasadas de conteo, el esperado y la varianza. | Un producto en un folio (único `(tenant_id, count_id, product_id)`). | `id`. Únicas: `(tenant_id, count_id, product_id)`, `(tenant_id, id)` | `(tenant_id, count_id)` → `inventory_counts` (CASCADE); `aisle_id` → `commercial.warehouse_bins(id)` (SET NULL). **`product_id` NO tiene FK** | **24,976** (100 % con `aisle_id` NULL) | ICS `openCount` (INSERT en tres caminos, ICS:1034/1048/1067), `submitCount` (INSERT de renglón extra, ICS:1469), `reconcile` (UPDATE `unit_cost`, ICS:3615/3693) | ICS, IRQ, monitoreo, investigación | VIVA |
| `commercial.inventory_count_scan_log` | El libro de capturas: cada captura aplicada por un contador, con unidad y factor. | Una captura (`scan_uuid`) de una pasada sobre un renglón. | `(tenant_id, count_id, scan_uuid)` | `(tenant_id, count_id)` → `inventory_counts` (CASCADE). **`item_id` y `aisle_id` NO tienen FK** | **407** | ICS `submitCount` (INSERT, ICS:1804) | ICS (ICS:208/1278/1485/1828/2484/3495/4440), IRQ (:560/753/762/904/925) | VIVA |
| `commercial.inventory_count_rack_state` | El estado de la cola de anaqueles del folio: quién tiene cada anaquel en cada pasada. | Un anaquel (un nivel de rack) en una pasada de un folio. | `id` | `count_id` → `inventory_counts(id)` (CASCADE, **sin `tenant_id`**); `aisle_id` → `commercial.warehouse_bins(id)` (CASCADE) | **96** | IRQ `ensureQueue` (INSERT, IRQ:323/344), `takeNext` (UPDATE, IRQ:410), `finish` (IRQ:518), `join` (UPDATE, IRQ:629) | IRQ | VIVA (es la cola, ICR.T0) |
| `commercial.inventory_count_assignments` | Quién es contador o supervisor de un folio (y, de antes, de qué pasillo). | Un usuario con un rol (`counter`/`supervisor`) en un folio. | `id` | `(tenant_id, count_id)` → `inventory_counts` (CASCADE); `aisle_id` → `commercial.warehouse_bins(id)` (SET NULL) | **36** (100 % con `aisle_id` NULL) | ICS `setAssignments` (INSERT, ICS:3247). `ITS.generate`/`setTeams` están **retirados**: lanzan 409 `REPARTO_POR_COLA` (ITS) | ICS, ITS `teamsFor` (sólo lectura), guard `contar-o-asignado.guard.ts` | VIVA (la parte «por pasillo» es DE TRANSICIÓN, ver sección 3) |
| `commercial.inventory_count_sessions` | Sesiones de trabajo de un contador en una pasada. | Una sesión de un usuario en una pasada de un folio (única `(tenant_id, count_id, user_id, pass)`). | `id` | `(tenant_id, count_id)` → `inventory_counts` (CASCADE) | **21** | ICS `startSession` (INSERT, ICS:4145), `finishSession` (UPDATE, ICS:4176) | ICS `listSessions` (ICS:4424) | VIVA |
| `commercial.inventory_count_interruptions` | Salidas y regresos de un contador (interrupciones del conteo). | Una interrupción de un usuario. | `id` | `(tenant_id, count_id)` → `inventory_counts` (CASCADE) | **30** | ICS `recordInterruption` (INSERT, ICS:4066) | ICS (ICS:4096, 4448) | VIVA |
| `commercial.inventory_count_sequences` | El contador anual que da el consecutivo del folio. | Un año de un tenant. | `(tenant_id, year)` | `tenant_id` → `identity.tenants` (CASCADE) | **1** | ICS (INSERT … ON CONFLICT, ICS:1154) | ICS (al abrir folio) | VIVA |

### 2.2 Ubicaciones de almacén y existencia viva en la Suite

| Objeto | Qué es | Grano (una fila =) | PK | FK reales | Filas | Quién escribe | Quién lee | Estado |
|---|---|---|---|---|---:|---|---|---|
| `commercial.warehouses` | El catálogo de almacenes (sucursales, CEDIS, rutas `RUTA-*`), con su código de Kepler. | Un almacén. | `id`. Únicas: `(tenant_id, code)`, `(tenant_id, id)` | `tenant_id` → `identity.tenants`; `(tenant_id, source_warehouse_id)` → sí misma; `(tenant_id, zone_id)` → `trade.zones` | **28** | No lo escribe el módulo de inventario (catálogo maestro). **No verificado quién lo escribe** | Todo el módulo; las vistas lo unen por `w.kepler_code = k.sucursal` | VIVA |
| `commercial.warehouse_bins` | El catálogo de ubicaciones físicas: cada fila es **un nivel de un rack** (código tipo `BA053`) con zona, pasillo, rack, nivel, orden de picking. | Una ubicación (un nivel de un rack, una carreta, una pieza de mobiliario). | `id`. Únicas: `(tenant_id, warehouse_id, code)`, `(tenant_id, id)` | `(tenant_id, warehouse_id)` → `warehouses` (RESTRICT); `(tenant_id, capture_batch_id)` → `commercial.location_capture_batches` (RESTRICT) | **800** (800 activas) | WLB `apply` (INSERT, WLB:244) y `undo` (retira, WLB:366/386), WFX `crear` (INSERT, WFX:235), BLS (INSERT BLS:216, DELETE BLS:272), WLA/carretas (`warehouse-carts.service.ts`) | `v_warehouse_racks`, `v_product_bin_location`, IRQ, ITS, ICS, picking (`presale-picking`, `warehouse-orders`) | VIVA |
| `commercial.bin_assignments` | La asignación de un producto a una ubicación, con su papel (`papel`) y presentación (`presentacion`). | Un producto en una ubicación (con borrado lógico `deleted_at`). | `id`. Única `(tenant_id, id)` | `(tenant_id, warehouse_id, bin_id)` → `warehouse_bins` (RESTRICT); `(tenant_id, product_id)` → `catalog.products`; `(tenant_id, warehouse_id)` → `warehouses` | **2,160** (≈2,008 en `reltuples`) | WLA `create` (INSERT, WLA:457), `update` (WLA:500), `remove` (borrado lógico, WLA:520), `bulkApply` (WLA:642/662). **No hay grant de DELETE** (WLB:383) | `v_product_bin_location`, picking, ubicación del producto | VIVA |
| `commercial.warehouse_aisles` | El catálogo viejo de «pasillos» (cuadrícula `grid_row`/`grid_col`) de la PA.4. | Un pasillo del catálogo viejo. | `id`. Única `(tenant_id, warehouse_id, code)` | `(tenant_id, warehouse_id)` → `warehouses` (CASCADE); `tenant_id` → `tenants` | **4** (última edición 2026-06-19) | WAS (UPDATE WAS:150, DELETE WAS:169); BLS:188 sólo lo **lee** para validar `dto.aisle_id` | WAS, BLS:188; **ya no** lo lee el conteo | **MUERTA** (catálogo muerto; Yurécuaro tiene 0 filas aquí y 56 racks reales, ICS:1514) |
| `commercial.stock` | La existencia **que la Suite guardaba** por almacén × producto. | Un producto en un almacén (único `(tenant_id, warehouse_id, product_id)`). | `id` | `(tenant_id, product_id)` → `catalog.products`; `(tenant_id, warehouse_id)` → `warehouses`; `aisle_id` → `warehouse_aisles` (SET NULL; 0 filas lo usan) | **59,270** (última escritura 2026-11-25 10:05) | **El código aún la escribe**: `reconcile` (ICS:3667), CIS (CIS:393/711), `commercial-purchase-orders.service.ts:445/447`, `commercial-route-control.service.ts:435`. La decisión `[CANON.7.5]` la declara muerta | Aún la leen módulos (órdenes, cotizaciones, reabasto, alertas) — no auditado aquí | **MUERTA** desde 2026-11-25 (por decisión; el código no se ha retirado) |

### 2.3 Vistas

| Objeto | Qué es | Grano | Lee de (según `pg_get_viewdef`) | Filas | Quién la consume (grep) | Estado |
|---|---|---|---|---:|---|---|
| `commercial.v_warehouse_racks` | Los racks reales de un almacén, uno por rack, con código `zona+pasillo+rack` y número de niveles. | Un rack: `DISTINCT ON (warehouse_id, zona, pasillo, rack)`. Su `id` es el de **un nivel** representante del rack. | `warehouse_bins` (`active = true` y `rack IS NOT NULL`). **No lee `warehouse_aisles`.** | vista | ITS `racksDelAlmacen`, IRQ, ICS (validación ICR.M25, ICS:1508) | VIVA |
| `commercial.v_product_bin_location` | Dónde está cada producto: su ubicación, papel, presentación y su «tramo» (`zona-pasillo` o `sin-recorrido`). | Una asignación vigente producto × ubicación. | `bin_assignments` ⋈ `warehouse_bins` por `(tenant_id, bin_id)`; filtra `deleted_at IS NULL` y `estado <> 'baja'`. | vista | ICS al abrir folio (de aquí sale el anaquel, sección 3), `ubicacion-del-producto.ts`, picking | VIVA |
| `analytics.v_erp_stock_on_hand` | La existencia viva por almacén × producto, en piezas, con factor de caja para mostrar. | Un producto en un almacén (UNION de dos ramas: `kepler_ods` y `runner` para las rutas). | `kdil` ⋈ `warehouses` ⋈ `catalog.products` ⋈ `analytics.resolved_product_box_factor`; rama `runner.existencias_ruta`. **No poda la rama de rutas** (ver `reference_la_pierna_de_rutas_de_v_erp_stock_on_hand_no_poda`). | vista | `existencia.service.ts`, `existencia-historico.service.ts`, pantallas de existencia | VIVA |
| `analytics.v_inventory_count_book` | El libro de Kepler contra el que se cuenta (para la foto al corte), sin renglones en cero. | Un producto en un almacén (sólo Kepler; `HAVING sum <> 0`). | `kdil` ⋈ `warehouses` ⋈ `catalog.products` ⋈ `resolved_product_box_factor` | vista | ICS (libro esperado) | VIVA |
| `analytics.v_inventory_cut_documents` | Los documentos de Kepler que mueven existencia (ventas, traspasos, compras, devoluciones, actas y ajustes `N`), clasificados y con su recibo de traspaso. | Un documento de `kdm1` (cabecera) por sucursal. | `kdm1` (cabecera y, en un LATERAL, su recibo `U-A-50`) ⋈ `warehouses` ⋈ `analytics.transfer_dest_map`. **No lee `kdm2`.** | vista | Análisis de línea base y cortes (ver anexo `ANALISIS_LINEA_BASE`) | VIVA |

### 2.4 Tablas del ODS (`kepler_ods`, sólo lectura; la Suite no escribe)

| Tabla | Qué es | Grano | PK | Filas | Quién la lee | Estado |
|---|---|---|---|---:|---|---|
| `kepler_ods.kdil` | Existencia / acumulados **por almacén y SKU**. | Un SKU en un almacén de una sucursal. | no leída aquí (índice `sucursal`, `c1`=almacén, `c3`=SKU) | ≈ 41,304 | `v_erp_stock_on_hand`, `v_inventory_count_book` | VIVA |
| `kepler_ods.kdik` | Valuación (costo promedio ponderado histórico) por almacén y SKU. | Un SKU en un almacén. | no leída aquí | ≈ 41,304 | CIS (costo, índice `ix_kdik_suc_btrim_c2`, CIS:552-562), `existencia.service.ts`, `inventory-abc.service.ts` | VIVA |
| `kepler_ods.kdm1` | Cabecera de documentos de movimiento (ventas, traspasos, actas, compras). | Un documento (`c2` género, `c3` naturaleza, `c4` grupo, `c5` serie, `c6` folio). | no leída aquí | ≈ 971,826 | `v_inventory_cut_documents`, `kepler-inventario-doctipo.ts` | VIVA |
| `kepler_ods.kdm2` | Renglones de los documentos. | Un renglón de un documento. | **`(sucursal, c1, c2, c3, c4, c5, c6, c7)`** (medido) | ≈ 6,958,439 | `inventory-variance.service.ts:554/628`, `existencia-historico` (testigo), análisis de línea base | VIVA |
| `kepler_ods.kdij` | El kardex: un movimiento por documento-renglón. | Un movimiento de inventario. | no leída aquí | ≈ 2,898,784 | `existencia-historico.service.ts:557`, `kepler-inventario-doctipo.ts` | VIVA |

---

## 3. Trampas conocidas

Una línea cada una, con su fuente. Las que no pude confirmar en la base van marcadas.

1. **`kdil.c9` son SALIDAS, no existencia.** Existencia = `c4 + c8 − c9`, y sólo con el almacén principal (`c1 = sucursal`). Fuente: `docs/ERP_KEPLER.md` (fila de `kdil` y el aviso «`kdil.c9` NO es la existencia»); confirmado en el texto de `v_erp_stock_on_hand` y `v_inventory_count_book` (`sum((k.c4 + k.c8) − k.c9)` con `k.sucursal = k.c1`).
2. **`kdil.c9` no cuenta los traspasos**: el CEDIS acumula unidades fantasma (5.58 millones) y la vista publicaba 16× de más. Fuente: memoria `project_kdil_c9_no_cuenta_los_traspasos_cedis_fantasma` (2026-12-01).
3. **El CEDIS se excluye.** Las dos vistas dejan fuera los SKU `00001`, `00002`, `00022` y, para la sucursal `00`, sólo cuentan lo posterior a la fecha de corte (`analytics.v_branch_erp_cutover`). Fuente: `pg_get_viewdef` de ambas vistas.
4. **`kdm2` trae renglones duplicados en la réplica.** Fuente: encargo del PM y `ANALISIS_LINEA_BASE` (testigo «kdm2, sin duplicados», línea 283). ⚠️ **NO VERIFICADO en prod hoy**: la PK `(sucursal, c1..c7)` impide duplicados exactos de llave; en `U-D-41` medí 209,752 renglones con 209,752 llaves distintas (también con `btrim(c6)`), y 279 renglones que sólo comparten contenido (puede ser legítimo). Si el duplicado es por llave con otro relleno, no apareció en ese universo.
5. **`items.aisle_id` nace NULL desde `[ICR.T0]`** (24,976 de 24,976 en NULL) y el anaquel de un producto sale de `v_product_bin_location`, no de `commercial.stock.aisle_id` (que antes se copiaba, PA.4). Fuente: comentario ICS:1059-1061; medido.
6. **`inventory_count_assignments.aisle_id` apunta a `warehouse_bins(id)` desde la migración `20261130122553`**, ya no a `warehouse_aisles`. Medido: FK `inventory_count_assignments_aisle_bin_fk` y las 36 filas en NULL. Consecuencia: el reparto por pasillo retirado (`ITS.generate`/`setTeams`, 409) ya no podría insertar un `aisle_id` del catálogo viejo.
7. **En documentos `U` de `kdm1`, `c43 = 'C'` es cancelado**; el filtro correcto es `btrim(coalesce(c43,'')) <> 'C'`, nunca `= 'N'`. ⚠️ **Matiz medido hoy**: en `U` **sí hay** `N` (103,807 de 846 mil, sobre todo `U-A-5`, `U-D-5/8/12/13` y `U-A-50`), y el vivo del ticket de venta `U-D-10` es `F` (670,777). «No hay N de vivo» **no** vale para los `U` en general; vale sólo como «no uses `c43` para decidir qué es venta en `U-D-10`». Fuente: `GOTCHAS.md` §5017 (filtro `<> 'C'`, excepción de `U-D-10`), `v_inventory_cut_documents` (`kepler_status <> 'C'`), anexo `ANATOMIA` §5 (en las actas `N-*-30`, `C` = cancelado con 0 filas de kardex).
8. **`commercial.stock` está muerta desde 2026-11-25 pero `reconcile` todavía le escribe** (ICS:3667) y su candado de congelación mira `commercial.stock_movements`. Si se cablea el ajuste a Kepler y no se retira esto, hay dos libros ajustados. Fuente: `BRECHA_BACKEND` puntos 3 y 5.
9. **El catálogo de ubicaciones es del PISO DE VENTA, no de la bodega** (0 ubicaciones `zona=B`), y el reparto por pasillo estaba construido contra el catálogo muerto. Fuente: fila ICR de `CLAUDE.md` y `BRECHA_BACKEND` punto 6.
10. **Una `reltuples` atrasada engaña**: `inventory_counts` decía 6 y hay 14; `inventory_count_assignments` decía 24 y hay 36; `bin_assignments` ≈2,008 y hay 2,160. Medido hoy.
11. **`inventory_count_rack_state.count_id` se une sólo por `id`, sin `tenant_id`** (a diferencia de las demás hijas, que usan `(tenant_id, count_id)`), y sus dos FK son por `id` sueltos. Medido en `pg_constraint`.
12. **Fugas sin FK**: `items.product_id`, `scan_log.item_id` y `scan_log.aisle_id` no tienen llave foránea. Un `bin` borrado deja `scan_log.aisle_id` colgando (no hay `SET NULL`). Medido; el riesgo real depende de que las bins no se borren (BLS:272 sí puede borrar una bin sin asignación).

---

## 4. Lo NO verificado

- **Los duplicados de `kdm2` en la réplica** (trampa 4): no se reprodujo en `U-D-41`; falta decir en qué universo ocurren.
- **Quién escribe `commercial.warehouses`** y quién **lee** `commercial.stock` hoy (se listó el grep de escritores; los lectores de órdenes, cotizaciones y reabasto no se auditaron uno por uno).
- **Las PK de `kdil`, `kdik`, `kdm1`, `kdij`**: no se consultaron (sólo la de `kdm2`).
- **Filas de las vistas** (no se contaron, son consultas pesadas) y de las tablas del ODS (se usó `reltuples`, ≈).
- **Quién consume cada vista fuera de `commercial-inventory/`** se infirió de `grep` parcial; puede haber otros consumidores en `apps/` o scripts.
- **Que `ITS` ya no escribe asignaciones por pasillo**: leído del código (409), no ejercido contra una base.
