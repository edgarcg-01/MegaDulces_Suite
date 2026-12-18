# Fase P2 — Caducidad / lote / FEFO

> **Estado: 🟢 MVP de caducidad/FEFO COMPLETO — P2 PAUSADO 2026-06-18** (P2.4/P2.5 diferidos por decisión del usuario; el core ya entrega valor). Entregado: `commercial.stock_lots` + **trigger del invariante** con FEFO-decrement **no-vencido-primero** + **captura lote/caducidad** en recepción + endpoints `GET .../lots` y `GET .../expiring` + **cron de alerta `expiring_lots`** + **aviso `sold_expired`** (warn, NO bloquea) + **dashboard "Por vencer"** (`/comercial/inventory/expiring`) + **trazabilidad por lote** (`commercial.stock_lot_movements` + `GET .../lot-movements`). **Verificado LIVE:** smoke I.5 26/26 + alerts WS 25/25 (P2.3 → 26/26 tras 1 reinicio) + trigger expired-last (script FEFO + J.6.1 19/0). Decisión en [ADR-022](../02_DECISIONES_ARQUITECTURA.md). **Pendiente menor:** QA visual de P2.2c + 1 reinicio para verde live de P2.3. **Diferido:** P2.4 (conteo por lote), P2.5 (caducidad en vendedor/portal).

Digitaliza el control de **caducidad** para Mega Dulces (distribuidora de dulces): no vender producto vencido, rotar por **FEFO** (First Expired First Out) y medir/alertar la merma por vencimiento. Reduce merma 30–50% (benchmark industria).

## Modelo (ADR-022, resumen)

**Sub-ledger de lotes aditivo.** Nueva tabla `commercial.stock_lots` que descompone el total de `commercial.stock` por lote+caducidad. `commercial.stock` **sigue siendo el total autoritativo**:

```
INVARIANTE:  SUM(stock_lots.quantity) por (tenant, warehouse, product) == stock.quantity
             SUM(stock_lots.reserved_quantity) ...               == stock.reserved_quantity
```

Así el order flow / conteo físico / portal **no se reescriben**; FEFO se capa encima. FEFO se aplica en el **consumo** (fulfill decrementa el lote que vence primero).

## Gate

1. **¿El ERP/sync provee `lote` + `fecha_caducidad`?** → **RESUELTO 2026-06-18: NO.** Introspección de `inventory.*`/`catalog.*`/`commercial.*` no halló columnas de lote/caducidad (solo `lead_reservations.expires_at`, irrelevante). La data sincronizada del ERP **no trae caducidad** → **P2.1 = captura en recepción** (`recordMovement('in')` con `lot_code`+`expiry_date`). Sync desde las tablas batch crudas de Kepler (kdXX) = refinamiento futuro si se confirma que las tienen.
2. **(abierto) ¿Qué productos caducan?** ¿Todos, o un subset? El lote `NA` (sin caducidad) cubre no-perecederos / sin dato.
3. **Requisito regulatorio MX** (etiquetado/trazabilidad de alimentos): ¿basta caducidad, o se necesita lote para trazabilidad de retiro? (Define si el lote es obligatorio u opcional.)

## Esquema propuesto (`commercial.stock_lots`)

```
id              uuid pk
tenant_id       uuid notNull            -- RLS forzado, FK identity.tenants
warehouse_id    uuid notNull            -- FK compuesta (tenant_id, warehouse_id)
product_id      uuid notNull            -- FK compuesta (tenant_id, product_id)
lot_code        varchar(60) notNull     -- 'NA' para productos sin lote
expiry_date     date                    -- null = no caduca / desconocida
quantity        decimal(14,3) notNull default 0   CHECK >= 0
reserved_quantity decimal(14,3) notNull default 0 CHECK >= 0, CHECK quantity >= reserved
received_at     timestamp
created_at / updated_at / updated_by
UNIQUE (tenant_id, warehouse_id, product_id, lot_code, expiry_date)
INDEX (tenant_id, warehouse_id, product_id, expiry_date)  -- FEFO: ORDER BY expiry_date ASC NULLS LAST
```

(El movimiento por lote se registra reutilizando `commercial.stock_movements` + un `lot_code`/`expiry_date` opcional, o un sub-ledger por lote — decisión de P2.1.)

## Fases

| Fase | Tema | Entrega |
|---|---|---|
| **P2.0** ✅ | Schema `stock_lots` + backfill | ✅ 2026-06-18 (mig `20260618200000`): tabla aditiva (RLS forzado, FKs compuestas a tablas reales, unique `NULLS NOT DISTINCT`, índice FEFO), backfill de 1 lote `NA` por fila de `stock` (32835), invariante verificado local (0 desbalances). Falta el helper que mantenga el invariante en escrituras → P2.1. |
| **P2.1a** ✅ | Trigger del invariante stock↔stock_lots | ✅ 2026-06-18 (mig `20260618210000`): trigger `AFTER UPDATE OF quantity ON commercial.stock` mantiene `SUM(lotes.quantity)=stock.quantity` para **todos** los writers (cero cambios al order flow). NA balancea; baja que excede el buffer NA → decremento **FEFO** de lotes reales (caducidad ASC) — esto **ya cubre el grueso de P2.3**. Verificado: lógica (rollback) + **J.6.1 order flow 19/0** + inventario 22/0. Reserved por lote diferido (P2.3). |
| **P2.1b** ✅ código | Captura lote/caducidad en recepción + lectura de lotes | ✅ 2026-06-18: `recordMovement('in')` acepta `lot_code`+`expiry_date` → upsert del lote real **antes** del update de stock (el trigger mantiene NA). Nuevo `GET /commercial/inventory/stock/:wh/:product/lots` (gate VER, orden FEFO). Build api verde + check en smoke I.5. ⏳ **requiere reinicio de API** para probar live (es código de API). Habilita P2.2 (alertas) y P2.5 (mostrar caducidad). |
| **P2.2a** ✅ código | Endpoint de lotes por vencer | ✅ 2026-06-18: `GET /commercial/inventory/expiring?days=30&warehouse_id=` (gate VER) — lotes con caducidad ≤ hoy+days y stock>0 (incluye vencidos, `days_to_expiry` puede ser ≤0), con producto/almacén/`value_at_cost`, orden caducidad ASC. Build verde + checks en smoke I.5 (ventana 90 incluye / 30 excluye). ⏳ requiere reinicio para probar live. |
| **P2.2b** ✅ código | Cron de alerta de lotes por vencer | ✅ 2026-06-18: scan #3 en `AlertsScannerService` (lotes con `expiry_date <= hoy+30d` y qty>0, **incluye vencidos**) → `emitExpiringLots` (severity `critical` si `<=7d` o vencido, si no `warn`). Reusa el patrón `low_stock` (RLS por `SET LOCAL`, cooldown 1h, gateado por `ENABLE_COMMERCIAL_ALERTS`; `scan-now` lo dispara manual). Tipo `expiring_lots` + umbrales `EXPIRING_LOTS_DAYS=30/CRITICAL_DAYS=7`. Build verde + check WS en smoke alerts (almacén dedicado + lote a +3d → alerta `critical`). ⏳ requiere reinicio para probar live. |
| **P2.2c** ✅ código | Dashboard "Por vencer" | ✅ 2026-06-18: página `/comercial/inventory/expiring` (gate VER, tab "Por vencer" en el strip de inventario) — consume `GET /expiring`, KPIs (valor en riesgo al costo / lotes / ya vencidos), tabla con tag de días (vencido `danger` / ≤7d `danger` / ≤15d `warn`), filtro de ventana (7/15/30/60/90d) + almacén. Build view verde. ⏳ verificación visual manual (no automatizable desde CLI). |
| **P2.2d** ✅ código | Vencidos: no despachar primero + aviso (warn-only) | **Decisión 2026-06-18: warn, NO block** (no se toca el camino de reserva/dinero). Dos partes: (1) **trigger expired-last** (mig `20260618220000`): el decremento FEFO ahora consume **no-vencidos primero** (`ORDER BY (expired) ASC, expiry ASC`), vencidos solo como último recurso → la venta normal ya no despacha vencido. Invariante intacto. **Verificado** (`database/scripts/verify-fefo-expired-last.js` PASS + J.6.1 19/0). (2) **aviso `sold_expired`**: `consume()` devuelve `expiredConsumed` (=`qty - bueno_no_vencido`); `OrdersService.fulfill` emite alerta WS `warn` cuando un despacho tocó lote vencido. Build verde + check WS en smoke alerts. ⏳ la parte (2) requiere reinicio para probar live. |
| **P2.3** ✅ código | Trazabilidad del lote consumido | ✅ 2026-06-18: el decremento FEFO ya lo hace el trigger; acá `consume()` hace **diff before/after** de `stock_lots` (observa, no re-simula) y registra en `commercial.stock_lot_movements` (mig `20260618230000`, RLS forzado, append-only) **qué lote(s) salieron de cada venta** + la ref del pedido. `GET /commercial/inventory/lot-movements?lot_code=&reference_id=&product_id=&warehouse_id=` (gate AJUSTAR) → recall "¿qué pedidos consumieron el lote X?" y "¿de qué lotes salió el pedido Y?". Build api verde + check en smoke alerts (pedido con lote vencido → lot-movement qty 5). ⏳ requiere reinicio. Deferred: trazar ajustes/reconcile a nivel lote (hoy solo ventas). |
| **P2.4** ⏸️ diferido | Conteo físico por lote | **Diferido 2026-06-18** (P2 pausado en MVP por decisión del usuario). Extender Fase I: snapshot/conteo por lote; **regla de reconciliación del invariante** (a qué lote imputar la varianza — el problema más complejo de ADR-022). |
| **P2.5** ⏸️ diferido | FEFO en vendedor/portal | **Diferido 2026-06-18.** Mostrar caducidad / próximos a vencer al armar pedido (vendedor + portal B2B); opcional impedir vender casi-vencido. Alto valor de uso; retomar cuando se priorice la UX de pedido. |

**Orden de valor real:** P2.0 ✅ → P2.1a ✅ (trigger; FEFO-decrement) → P2.1b ✅ captura → P2.2a ✅ `/expiring` → P2.2b ✅ alerta "por vencer" → P2.2d ✅ no-despachar-vencido-primero + aviso `sold_expired` (warn) → P2.2c ✅ dashboard "Por vencer" → P2.3 ✅ trazabilidad del lote consumido → **⏸️ PAUSA (MVP completo)** → P2.4 conteo por lote (diferido) → P2.5 vendedor/portal (diferido).

**P2.2 = 🟢 COMPLETA** (alertas + gate warn + dashboard; falta solo QA visual de P2.2c). **P2.3 ✅ código** (lot-movements ledger; ⏳ reinicio para verde live). **P2.4/P2.5 ⏸️ diferidos** (decisión 2026-06-18: pausar en MVP).

### P2.6 — Control de Caducidades digital (retomado 2026-08-10)

Digitaliza la hoja manual "CONTROL DE CADUCIDADES" (inspección de anaquel): personal de sucursal recorre el estante y captura por producto **cantidad + fecha de caducidad + estado físico (bueno/regular/malo) + observaciones + acción de seguimiento + foto de evidencia** — datos que el sub-ledger FEFO no tenía.

| Ítem | Estado | Detalle |
|---|---|---|
| **P2.6.0** ✅ código | Schema | Mig `20260810120000`: `commercial.expiry_reviews` (encabezado: almacén, fecha, responsable snapshot, status draft/submitted) + `commercial.expiry_review_lines` (producto opcional + raw, cantidad, caducidad, condición, observación, acción, `files jsonb`, `fed_to_fefo`/`fefo_qty`). RLS forzado + FK compuestas + audit. Verificado local (tablas existen). |
| **P2.6.1** ✅ código | Backend | `libs/commercial/commercial-expiry-reviews` (`/commercial/expiry-reviews`: list/get/create/lines CRUD/upload/submit). **Submit alimenta FEFO**: reclasifica del lote `NA` a un lote fechado `EXP-<fecha>` (mismo total → invariante intacto, trigger no dispara). Foto base64 → Cloudinary. `TenantKnexService.run()` en todo. Wireado en AppModule. |
| **P2.6.2** ✅ código | Permisos | `COMMERCIAL_EXPIRY_VER` / `COMMERCIAL_EXPIRY_CAPTURAR` (recipe 6 touch-points: enum backend + ability.factory + frontend enums view/vendor/portal + permission-meta + authz-tree). Restrictivos → asignar en `/admin/roles` + re-login. |
| **P2.6.3** ✅ código | Frontend | Montado en **dos módulos** con misma UI y permiso: **Punto de Venta** (`/tienda/caducidades`, hogar del encargado) y **Almacén** (`/almacen/inventory/caducidades`, junto a "Por vencer"). Lista de hojas + detalle de captura **mobile-first** (alta de renglón con búsqueda de producto, chips de estado, foto por fila, días-a-caducar; sticky submit). Navegación relativa (mount-agnostic) + strip de tabs de Almacén solo bajo `/almacen`. Builds api+view verdes. |
| **P2.6.4** 🧪 | Smoke | `database/tests/http-expiry-reviews-test.js`: crea hoja → renglones + ubicación → submit → lote en `/expiring` + invariante `stock.quantity` sin cambios + `fed_lines` + scoping de promotor. ⏳ **pendiente correr tras reiniciar API** (en corrida LIVE 2026-08-10 salió submit=500 por `expiry_date` que llega como `Date`; fix `toYmd()` a YYYY-MM-DD; el resto pasó). |
| **P2.6.5** ✅ código | Ubicación | Mig `20260810140000`: `expiry_reviews.default_location` + `expiry_review_lines.location` (anaquel/bodega/exhibidor). El default de la hoja pre-llena cada renglón (persiste entre altas, editable). Chip 📍 en la lista de renglones. |
| **P2.6.6** ✅ código | Promotores marca propia | Mig `20260810160000` `commercial.promoter_brands` (RLS, multi-marca). Usuario con marcas asignadas = promotor → buscador scopeado a SUS `brand_ids` + banner, y `listReviews` solo sus hojas. Endpoint productos `+brand_ids` (CSV). Admin **/admin/promotores** (`USUARIOS_GESTIONAR`) asigna marcas. Nota: el capturador necesita también `COMMERCIAL_PRODUCTS_VER` (buscador). |

| **P2.6.7** ✅ código | Plazo automático + unidad de medida + evidencia honesta (2026-08-25) | Reportado desde la pantalla en uso. **(a) Plazo**: el sistema clasifica solo desde la fecha — *Buen plazo* >90d · *Intermedio* 31–90d · *Riesgoso* ≤30d · *Vencido* — en vivo bajo el campo y en cada renglón. Umbrales = 2 constantes al tope del componente; **30d es el mismo umbral con el que ya alerta `EXPIRING_LOTS_DAYS`**, así que la hoja y las alertas dicen lo mismo. `ESTADO` se relabela a **`ESTADO FÍSICO` ("cómo llegó, no la fecha")**: competía con el plazo, y por eso se pedía que el sistema lo dedujera. **(b) Unidad**: mig `20260825180000` agrega `unit` (`caja|pieza|bulto|kg`, CHECK, nullable, sin default) — al almacén no todo llega en piezas y antes TODO decía "pz", así que 3 cajas y 3 piezas se veían igual… y ese conteo alimenta FEFO al enviar. La UI **sugiere** (código de anaquel numérico → caja; producto escaneado → pieza) y deja de sugerir al primer toque manual. **(c) Foto**: la evidencia no se guardaba porque `POST /upload` responde 400 *"Almacenamiento no configurado (faltan env S3_*)"* — **es entorno, no código** —, pero la UI lo tapaba con un genérico y dejaba guardar el renglón sin avisar; ahora muestra el motivo real y advierte *"queda sin evidencia"*. **Bug de paso:** el `GET` del detalle selecciona columnas explícitas y no incluía `l.unit` (se guardaba y no volvía) — lo cazó la verificación en navegador, no el smoke de API. |

| **P2.6.8** ✅ código | Escaneo: pistola de cajera + cámara + código tecleado (2026-09-07) | Pedido desde la pantalla en uso: dar con el producto **rápido**. Los **tres** caminos terminan en un endpoint nuevo **`GET /commercial/expiry-reviews/resolve?code=`** (gate `EXPIRY_VER`): (a) **lector HID de caja** — no se "conecta" a nada, *teclea* el código en el campo con foco y manda `Enter`; (b) **cámara del teléfono** (`@zxing/browser`, formatos de retail EAN/UPC/CODE_128/ITF); (c) **tecleado** para etiqueta rota o código de anaquel. **Un solo campo para los tres** (`app-product-scan-field`): dos inputs compitiendo por el foco es justo lo que rompe una pistola en modo wedge — el disparo se va al elemento equivocado. Foco automático tras cada resolución y tras guardar renglón → captura en ráfaga. **El resolvedor lee `catalog.product_barcodes` (1→N), no `products.barcode`**: esa columna es escalar y guarda solo el EAN de la **pieza** (Kepler `kdii.c7`); el de la **caja** (`c82`) — el que más se escanea en bodega — no está ahí. Efecto de paso: como la tabla trae `unit`+`factor`, el código leído **dice en qué unidad se escaneó** y eso reemplaza a la heurística "numérico = caja" de P2.6.7, **que adivinaba mal** (un EAN de pieza también es numérico). También normaliza **UPC-A 12 ↔ EAN-13 con cero al frente** (según cómo esté configurada la pistola entrega una u otra, y el catálogo guarda la otra → "no existe"). **Dos decisiones deliberadas, distintas al Andén:** sin match **no es 404** (la hoja acepta el renglón raw — regla P2.6 — y tirar error en una ráfaga convertiría un dato válido en falla), y **ambiguo no corta**: devuelve candidatos para que el operador elija. Scoping de promotor server-side: código de otra marca no autocompleta y **dice por qué**. Ruta declarada **antes de `@Get(':id')`** (Nest matchea en orden: `:id` se la tragaría como UUID → 400). Sin migración. Builds api+view verdes; checks de `resolve` agregados a `http-expiry-reviews-test.js`. ⏳ **smoke y validación visual pendientes** (Docker local caído en esta sesión). |

| **P2.6.9** 🔨 código | Caducidades de tienda: alta por producto, sucursal heredada y **expediente con folio** (2026-09-08) | Rediseño del área `/tienda/caducidades` pedido por el usuario, en dos tandas. **(a) El alta por "hoja" se fue.** El colaborador de sucursal no maneja el concepto de hoja: escanea un producto, teclea fecha y cantidad, guarda, y la pantalla queda limpia para el siguiente (`POST /commercial/expiry-reviews/entries`). Cada alta entra **ya cerrada** y alimenta FEFO al guardarse — no queda nada en borrador esperando que alguien lo cierre, que era el agujero del modelo de hoja abierta. Debajo ve *lo que capturó hoy*, con corregir/borrar; el encargado (`EXPIRY_VER`) ve además el expediente. **(b) La sucursal no se elige: se hereda** de `identity.users.warehouse_code` vía `ScopeService` (`GET /entries/context`, que además devuelve el NOMBRE — el JWT solo trae el código de 2 dígitos, y `GET /commercial/warehouses` exige un permiso de catálogo que el colaborador no tiene). Sin sucursal en la ficha, la pantalla lo dice al abrir en vez de fallar con 403 después de teclear la captura. **(c) Tres gates estaban mal partidos:** `resolve` y la búsqueda por nombre exigían `EXPIRY_VER` → **el colaborador no podía escanear ni buscar**, que es su trabajo; ahora son `AnyPermission(VER, CAPTURAR)` y el módulo trae **su propio buscador** (`GET /expiry-reviews/products`) para no repartir `COMMERCIAL_PRODUCTS_VER` con tal de teclear un nombre. El historial **no filtraba por sucursal**: cualquiera con VER veía las 7 → filtro server-side con `ScopeService.applyTo(…'warehouse','w.code')` en lista **y** detalle (hacerlo en el front sería un adorno sobre una API abierta). La ruta y el nav pasaron a `anyPermissionGuard`, y `storeEntryRedirect` ganó el caso del colaborador (caía en `etiquetas`, cuyo guard lo rebotaba — el mismo síntoma que ya había tenido la cajera). **(d) Fecha en dígitos pelados**: se reusa `parseExpiryShort` del Andén (`0327` = fin de marzo 2027, `150327`, `15032027`) en vez de un datepicker — se captura de pie, con el teléfono en una mano. Semáforo de plazo extraído a `expiry-plazo.ts` (helper puro, mismos umbrales que `EXPIRING_LOTS_DAYS`). **(e) Expediente por sucursal, una hoja por producto** (decisión del usuario): mig `20260908120000` agrega `expiry_review_lines.folio` + `commercial.expiry_folio_sequences` (RLS forzado) → **`CAD-<sucursal>-<año>-<NNNNN>`**, consecutivo por sucursal y año con el mismo UPSERT atómico de los folios de pedido. El folio va en el **renglón** y no en el encabezado porque la hoja *es* el producto. **Backfill** de lo ya capturado en orden de captura, y el contador arranca donde termina (si no, la próxima alta reusaría folios y el índice único la rechazaría). `/tienda/caducidades/expediente` = portada con una card por sucursal (hojas · vencidos · por vencer · última captura, incluidas las que no tienen nada) + tabla filtrable por sucursal/plazo/fechas/folio, con el plazo calculado **en SQL contra `CURRENT_DATE`** (filtrarlo en el front obligaría a bajar el expediente completo). `/tienda/caducidades/hoja/<folio>` = **formato imprimible** (encabezado, folio, sucursal, quién levantó, tabla del producto, evidencia y dos líneas de firma) con `@media print` que apaga el chrome y fuerza tinta sobre papel — los tokens de tema oscuro imprimirían un rectángulo negro. Se eligió CSS de impresión y no PDF armado a mano: el diálogo del navegador ya da "Guardar como PDF" en cualquier equipo, sin dependencias ni paginado manual, y **sin depender del almacenamiento de archivos** (los `S3_*` siguen vacíos). **(f) Corrección reversible:** `feedLine`/`unfeedLine` — corregir o borrar una alta devuelve al lote `NA` lo que había fechado, y **se niega con 409 si ya salió mercancía de ese lote** (devolver algo despachado inventaría producto; dejarlo a medias rompería el invariante). `submitReview` ganó la guarda `if (line.fed_to_fefo) continue` para no duplicar el lote. **Trampa de paso:** `await` sobre el builder que devuelve `scope.apply()` lo **ejecuta** (Knex es thenable) → se usa `current()` + `applyTo()` síncrono. Builds api+view verdes. ⏳ **smoke y validación visual pendientes** (sin Postgres ni API arriba en esta sesión: local caído y `.245` rechaza credenciales). **Pendiente prod:** mig `20260908120000` + redeploy + asignar `COMMERCIAL_EXPIRY_CAPTURAR` **y sucursal en la ficha** al rol del colaborador + re-login. |

> ⚠️ **El micrófono se retiró de la pantalla (2026-09-10, decisión de Edgar).** El panel de voz (`expiry-voice-panel.component.ts`) y el dictado (`voice-dictation.service.ts`) se **borraron** de `apps/view`; la captura queda por **escaneo o a mano**, que es lo que la gente está usando. Nunca llegó a operar: sin `ANTHROPIC_API_KEY` el asistente respondía `degraded`, así que ocupaba lugar en la pantalla sin entender nada.
>
> **Retirado el 2026-10-19 (P2.9 paso 1b, a pedido del PM: «si no se ocupa, bórralo»).** Se verificó sobre `main` que **nadie lo llamaba** (ningún componente, ningún llamador de los 3 métodos del cliente) y se borró: `expiry-voice.service.ts`, `expiry-voice-match.ts` (+ su spec, 15 pruebas), los 3 endpoints `POST /voice/transcribe|intake|pick`, sus providers en el módulo (`ExpiryVoiceService`, `AnthropicService`, `SpeechToTextService` —este último sigue existiendo en `platform-core` para Thot—), los 3 métodos y 3 tipos de `ComercialService` y los checks 2c del smoke. Era la cuarta copia de la lista de unidades. Volver a montarlo está en el historial de git (commit anterior a este).

### P2.6.12 — «Ya se reflejó» sólo cuando se reflejó TODO (2026-10-16)

| Ítem | Estado | Detalle |
|---|---|---|
| **P2.6.12** 🧪 código | Cuánto de lo capturado llegó al inventario | `feedLine` mueve `min(capturado, existencia sin fecha del producto en esa sucursal)`: capturar 10 cajas con 4 sin fecha deja `fed_to_fefo = true` y `fefo_qty = 4`. La pantalla leía sólo la bandera y decía **«Ya se reflejó en el control de inventario»** con 4 de 10. `estadoFefo()` (`expiry-plazo.ts`, pura) compara `fefo_qty` contra `quantity` y devuelve `total` / `parcial` / `ninguno` con el motivo; `mensajeFefo()` arma el aviso al guardar (verde sólo si llegó TODO; ámbar con «Se reflejaron 4 cajas de 10 cajas… quedan 6 sin fechar»; azul si nada se movió). Se usa en **cuatro** sitios: el aviso y la etiqueta de cada renglón de la captura, la **hoja que se imprime y se archiva** («Sí» / «Parcial» / «No») y el «FEFO ✓» del detalle de Almacén (ahora «FEFO parcial 4 de 10»). Sin cambios en el servidor ni migraciones: la línea ya traía `quantity` y `fefo_qty`. |

⚠️ **Lo que NO resuelve (declarado):** (1) `quantity` está en la unidad que se eligió (caja/pieza/…) y `feedLine` la mueve **tal cual** contra existencia que puede estar en otra unidad — es posible que «4 de 10 cajas» compare peras con manzanas; ver [`UNIDADES_DE_MEDIDA.md`](../../UNIDADES_DE_MEDIDA.md). **No medido.** (2) El motivo sólo nombra lo que se sabe (sin catálogo / sin existencia sin fecha); no adivina por qué falta. (3) No se vio en pantalla: sólo pruebas y compuertas.

### P2.7 — Captura scan-first + asistente por voz (2026-09-08)

Reportado desde la pantalla en uso: *"aquí los productos los vamos a escanear para que llene todos los apartados, solo modifique la fecha y la cantidad"*, más un asistente al que se le **habla**.

**La tesis del rediseño:** de los 8 campos del formulario, **6 no son datos del anaquel** — son ficha del producto (presentación, unidad, ubicación) o son opcionales (observación, acción, foto). Lo único que el anaquel agrega es **cuánto hay** y **qué fecha marca el empaque**. Así que el formulario dejó de pedir todo a la vez y pasó a **dos pasos**:

| | Antes | Ahora |
|---|---|---|
| Paso 1 | 8 campos en blanco, incluido "Producto" | **¿Qué producto es?** — escaneo (pistola/cámara/tecleado), o buscador por nombre, o **voz** |
| Paso 2 | — | Ficha del producto identificado + **Cantidad** y **Fecha** grandes; el resto plegado en *Más detalles* (ya prellenado) |

Un código sin match también pasa al paso 2 (la hoja acepta el renglón raw, regla P2.6) y lo dice: *"sin catálogo — no alimenta FEFO"*.

| Ítem | Estado | Detalle |
|---|---|---|
| **P2.7.1** ✅ código | Formulario scan-first | Paso 1 / paso 2 según haya producto identificado (`identified()`). La ficha del paso 2 se pinta igual venga de escaneo, del buscador o de la voz. Prellenado real desde `/resolve`: **presentación** (`products.unit_sale` × `factor_sale`), **ubicación** (`products.location`, sin pisar el default de la hoja) y **unidad** (del código leído, P2.6.8). *Más detalles* pliega estado físico / ubicación / observaciones / acción / foto — siguen ahí, dejaron de competir con los dos campos que sí se capturan. |
| **P2.7.2** 🗑️ retirado 2026-10-19 | Asistente por voz | `POST /commercial/expiry-reviews/voice/transcribe` + `/voice/intake` + `/voice/pick` (gate **`EXPIRY_CAPTURAR`**) y panel `app-expiry-voice-panel`, montado en **`/tienda/caducidades`** (la pantalla nueva de captura) y en el detalle de hoja. **Cadena:** `MediaRecorder` → Groq **Whisper large-v3-turbo** (español) → Claude **Haiku 4.5** con *forced tool* `capturar_caducidad` → campos → prellena los 3 pasos. Contesta en voz alta con `speechSynthesis` del navegador (gratis, sin red, silenciable). **Trampa de permisos cazada al cablear:** el dictado de Thot (`/commercial/intelligence/thot/transcribe`) está gateado con `COMMERCIAL_ORDERS_VER` y **el colaborador de caducidades no lo tiene** — reusarlo le daba **403 al primer intento de hablar**, o forzaba a repartir un permiso de ventas para poder dictar. Se extrajo `SpeechToTextService` a `platform-core` (infra leaf, igual que `AnthropicService`) y **cada dominio expone la transcripción con SU gate**. `thot/transcribe` conserva su copia del fetch; cuando se toque, que consuma el servicio. |

| **P2.7.3** ✅ código | El bot da **referencias** cuando no encuentra el producto (2026-09-09) | Reportado en uso: *"no interpreta bien el producto"*. **Medido antes de tocar nada** contra los 11,197 productos reales: de 8 frases de prueba, **4 devolvían NADA** — la búsqueda exigía que **todas** las palabras dichas aparecieran en el nombre, y una sola palabra ausente la mataba (`tengo tres cajas de gansito` → relleno del habla · `chicle motita` → el operador agrega la categoría, el catálogo dice `MOTO C/CHICLE` · `bubulubu de fresa` y `sabritas adobadas` → el sabor/la marca no están en el nombre). **Dos arreglos:** (a) **puntuar en vez de filtrar** — `hits` (palabras presentes) → `word_similarity` de pg_trgm (aguanta plural, diminutivo y dedazo) → nombre más corto primero (entre `PULPARINDO 20PZ` y una promo de 3 renglones, el corto es el producto); (b) **el bot NOMBRA las referencias** en vez de decir "encontré 5, ¿cuál es?", que obliga a mirar la pantalla: *"No lo tengo exacto. ¿Es Bubulubu Ice, Bubulubu Mini Mango, o alguno de los otros 3?"* — con el nombre limpio de códigos de empaque (`/12`) y asteriscos. **Resultado: 8 de 8 frases devuelven referencias útiles**, peor latencia **196 ms** sobre 11,197 productos (sin índice; si el catálogo crece, un GIN trgm sobre la expresión). **Portabilidad:** el SQL normaliza acentos con `translate` y **no** con `unaccent()`, porque esa extensión **no vive en el mismo schema en todos los entornos** (en esta DB está en `identity`, no en `public` — `public.unaccent(...)` tronaba); y si falta `pg_trgm` la consulta degrada a ranking por palabras en vez de tumbar la captura. **La parte pura salió a `expiry-voice-match.ts` + spec** (patrón `receiving-origin.ts`/`expiry-short.ts`): **37/37**, y el test cazó un hueco propio — la lista de conjugaciones no cubría `caducan` ni `caducaron`, así que ahora es **por prefijo** (`^(caduc|venc)`), que no se pudre. Smoke del dominio 69/69. |

**Reparto de responsabilidades (hereda ADR-016 y el nivel co-piloto de ADR-020):**

1. **El LLM solo convierte habla en campos** y redacta la pregunta que falta. Nada más.
2. **El producto lo resuelve el catálogo, no el modelo.** El LLM nunca ve ni devuelve un `product_id`: dice el NOMBRE que escuchó y el service lo busca en `public.products` (por palabras ≥3 letras, sin acentos, con la presentación dicha como *bonus* de desempate, no como filtro — si filtrara, un sinónimo dejaría 0 resultados). Varios matches → candidatos para que elija el humano. **Un LLM inventando UUIDs mete mercancía equivocada al sub-ledger FEFO.**
3. **No escribe el renglón.** Devuelve campos; el renglón lo agrega la persona viendo lo entendido.
4. **Se valida lo que dijo el modelo:** unidad contra el enum, fecha contra calendario real (mata el "31 de febrero") y contra un rango creíble (±5 años: *"dos mil sesenta y dos"* es error de dictado, no un dato). Lo que no pasa, se descarta y se vuelve a preguntar.
5. **La última palabra sobre qué preguntar la tiene el estado, no el modelo:** `composeReply()` mira qué falta de verdad (producto / cantidad / caducidad) y pregunta por eso; el texto del LLM se usa solo cuando no hay nada pendiente que reclamar.

**Decisiones tomadas y sus alternativas:**
- **Push-to-talk, no palabra de activación.** El *"hola suite"* del pedido implicaría micrófono siempre abierto: streaming continuo + motor de wake-word (Porcupine y parientes) + batería + permiso permanente. Se dejó **fuera del MVP**: se toca el micrófono, se habla, se suelta. La palabra de activación queda como decisión aparte (y con nombre a elegir — la familia es Thot / Horus / Maat).
- **STT en el server, no `webkitSpeechRecognition`.** El navegador es gratis pero solo Chrome y con calidad pobre en ruido de tienda. Groq Whisper ya estaba montado para el dictado de Thot: se reusó.
- **Los 3 chips de estado** (Producto / Cantidad / Caducidad) son el corazón de la UX: el operador **ve** llenarse lo esencial y sabe qué le falta decir sin escuchar toda la respuesta. Hablarle a algo sin retroalimentación visible es donde estos asistentes se sienten adivinanza.

**Dónde vive:** el asistente se montó en la pantalla nueva de tienda (`tienda-caducidades.component.ts`, la de captura directa un-producto-a-la-vez) porque es donde trabaja quien recorre el anaquel; `aplicarVoz()` escribe los mismos 3 pasos y la fecha se sigue interpretando con `parseExpiryShort` (una sola fuente de verdad para la fecha). También quedó en el detalle de hoja de `/almacen`.

**Reuso, no invención:** el dictado salió a `voice-dictation.service.ts` (`MediaRecorder` + transcribe) — `thot-ai-input.component.ts` tiene la misma lógica embebida y debería consumir este servicio cuando se toque, para no quedar con dos copias.

**Requiere en el entorno:** `GROQ_API_KEY` (dictado) — **ya configurada en el `.env` local 2026-09-08 y probada con audio real**, pendiente en Railway — y `ANTHROPIC_API_KEY` (el asistente), **todavía vacía en las dos**. Sin ellas **no se rompe la pantalla**: el panel dice el motivo real y la captura sigue por escaneo/teclado. Y la cámara + micrófono **exigen HTTPS**: por `http://IP` de LAN el navegador no los da, y ambos lo explican en vez de quedarse mudos.

**Verificado LIVE 2026-09-08** (API real en :3334, DB local): smoke `http-expiry-reviews-test` **64 OK / 0 FAIL**, dos corridas seguidas (idempotente). **El dictado se probó con audio de verdad**, no con un mock: se generó un WAV con el sintetizador de Windows diciendo *«tengo tres cajas de mazapán que caducan el quince de octubre»*, se mandó por `POST /voice/transcribe` y volvió texto en **694 ms** (`"Tengo tres que justa mazapan que quedó can el quince de octubre"` — la imprecisión es de la voz TTS **inglesa** leyendo español, la única instalada en esa máquina; no de Whisper). `voice/pick` con id inválido ya responde **400** (era 500). **Lo que sigue sin ejercitarse: el entendimiento** — sin `ANTHROPIC_API_KEY` el asistente responde `degraded` a propósito y el smoke **salta** esos checks en vez de dar verde en falso.

**Lo que cazó el smoke (y la revisión no):**
- **`voice/pick` con un `product_id` que no era UUID devolvía 500, no 400.** El id llegaba crudo a Postgres (`invalid input syntax for type uuid`). Se valida antes de consultar. Es el recordatorio de siempre: todo parámetro que entra a una query va validado en la puerta, no en la DB.
- **La lista y el detalle de hoja tiraban 500** por `identity.users.route_id` — columna del `ScopeService` nuevo (`[ID.24.1]`) cuya migración estaba **sin aplicar en la DB local** (146 pendientes). No es del código de caducidades: cualquier pantalla que resuelva alcance se cae igual. Con la columna puesta, el detalle devuelve sus renglones con `fed_to_fefo`/`fefo_qty`/foto y el resto del smoke cierra.

**Tres trampas de entorno, documentadas en [`GOTCHAS.md`](../../GOTCHAS.md):** el smoke no cargaba `.env` (caía al `superoot` hardcodeado), la DB **legacy** vacía en la máquina hace 500 **todo** endpoint gateado (el `RolesGuard` le lee `role_permissions`), y `localhost` en Windows resuelve a IPv6 `::1`.

**Sin llaves de AI el smoke no miente:** `voice/intake` responde `degraded` y los checks de entendimiento se **saltan** en vez de dar verde en falso. Lo que sí se probó sin llaves: gates, 400s, y que una fecha imposible (*31 de febrero de 2062*) **no** entra a los campos.

**Pendiente:** correr el smoke en `platform_test` (.245, la DB de staging con data real: acá `catalog.product_barcodes` está **vacía** y `products` tiene 76 filas sin `unit_sale`/`location`, así que el desempate por código de caja y el prellenado de presentación/ubicación no se ejercitan) + validación visual (Docker local caído en la sesión del 2026-09-07/08). **Diferido:** palabra de activación siempre-escuchando, dictado de renglones en ráfaga ("y también 2 cajas de…"), y voz en la app del vendedor.

**Pendiente de entorno (no de código):** configurar `S3_ENDPOINT`/`S3_BUCKET`/`S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` o la foto de evidencia seguirá sin subir (la UI ya lo dice claro en vez de fallar en silencio).

### P2.8 — Capturas por día (2026-10-16)

| Ítem | Estado | Detalle |
|---|---|---|
| **P2.8.1** 🔨 código, **sin ejercitar** | Vista «Capturas por día» | `/tienda/caducidades/dias` (gate `COMMERCIAL_EXPIRY_VER`, enlazada desde el expediente) + `GET /commercial/expiry-reviews/expediente/dias?sucursal=NN&dias=7\|30\|90` (o `from`/`to`; tope 366 días). **Qué días cada sucursal subió hojas**, con filtro por sucursal (`app-sucursal-picker`, llave canónica de 2 dígitos). Deriva de `expiry_review_lines ⋈ expiry_reviews` agrupado por `review_date` — **sin tabla ni importer nuevos**; es el mismo día que la columna «Fecha» del expediente, y cada día es un enlace al expediente filtrado (`?fecha=&sucursal=`). Mismo universo y alcance que la portada (`branchKeyFilterSql` + `ScopeService.warehouseIds`). |

**Qué es un hueco (dato del negocio, 2026-10-16): las sucursales cierran un solo día al año**, así que un día sin hojas de una sucursal es una falta de captura, no un descanso. La pantalla compara cada día contra las sucursales del **alcance** de quien mira (`DataScopeService.misSucursales()`, no una lista fija; hoy `01`–`08` + `00` CEDIS) y muestra «Completo» / «Con huecos» / «Sin captura» y qué sucursales faltaron. Dos cuidados: el **día en curso** (el último del rango) no cuenta como hueco hasta que termine, y si el alcance no ha contestado **no se afirma «completo»** (`faltan: null`, se declara). El día del cierre anual **no se hardcodea** (el sistema no lo conoce): aparece como hueco en todas y la nota de la pantalla lo dice. **El CEDIS `00` captura, pero «al menos cada mes» (dato del negocio, 2026-10-16)**, así que NO cuenta como hueco diario: sale del cálculo de `faltan` y tiene su propio panel «Captura mensual» — días desde su última captura contra el límite de **31 días** (`LIMITE_MENSUAL_DIAS`; «al corriente» ≤ 31, «atrasada» > 31, «sin registro» si nunca ha subido una hoja, que se DECLARA y no se llama atrasada). Mirando sólo el CEDIS no hay «completos / con huecos». La cadencia es una constante de la pantalla (`CAPTURA_MENSUAL = ['00']`), no un dato del almacén. Para eso el endpoint devuelve además `hoy` y `ultimas` (la última captura de CADA sucursal del alcance, sin importar la ventana; una cabecera sin renglones no cuenta). ⚠️ Se tomó «mínimo cada mes» como **31 días corridos**, no como mes calendario; cambiarlo es una línea.

**Verificado (2026-10-16):** el SQL de `expedienteDias` se ejercitó contra el Postgres local `ms-postgres:5442/postgres_platform` (999 migraciones) dentro de una transacción con `ROLLBACK` — 18 comprobaciones (ventana, `dias`, filtro por sucursal, alcance `[]` = nada, excluye almacén-ruta y almacén dado de baja, capturistas distintos, vencidos/por vencer), 0 filas residuales; **prueba negativa:** sin el filtro de universo, 3 fallan. `check:pantalla` 10/10, `templates`, `reactividad`, `tokens`. **Verificado también contra el API REAL (local, `127.0.0.1:3334` → `:5442`), 2026-10-16:** 31 comprobaciones con login real (superadmin, colaborador con alcance `own` a la `03`, usuario sin permiso): ventanas, filtro por sucursal, alcance (el colaborador de la `03` pidiendo la `06` recibe vacío), 400/401/403, y que el enlace de cada día abre en el expediente las mismas hojas que decía el conteo. **Lo que la prueba cazó:** una fecha imposible (`to=2026-13-45`) pasaba el regex y Postgres la rechazaba con **500** — ahora se valida que la fecha exista y contesta 400. **Validación visual hecha** en navegador (escritorio y 390 px): sin desborde horizontal de la página; se corrigió un `display:flex` puesto directo en el `td` (sacaba la celda de la tabla y desalineaba las columnas) y el botón del encabezado cortado en teléfono.

⚠️ **Honestidad de la prueba:** corrió contra una base local con **datos sembrados** (marca `PRUEBA-CAD-LOCAL`, usuarios `cad_*`), no contra datos reales; falta una corrida con la cuenta de sólo lectura de prod. En una base local sin `identity.role_scopes` el alcance es fail-closed y un rol sin regla no ve nada — es el comportamiento correcto, no un defecto. **Pendiente:** (1) ¿el CEDIS captura por ESTA pantalla o por Almacén (`inventory/por-fechar`)? Se sabe que captura cada mes, no por dónde; (2) confirmar que `commercial.stock` tiene filas del `00`, o sus hojas no alimentan FEFO (`feedLine` devuelve `false` sin fila de stock).

**Decisiones P2.6:** superficie única responsive en `apps/view` (el captor es encargado/almacenista, no vendedor → se evita el shell de `apps/vendor` que exige `VENDOR_APP_ACCESS`). Renglón sin match al catálogo se guarda igual (raw) y NO alimenta FEFO. Foto = evidencia de validación, NO OCR de la hoja. **Diferido:** edición inline de renglones (hoy alta + borrar); OCR de hoja; offline Dexie; captura embebida en vendor.

**Pendiente prod:** mig `20260810120000` a Railway + redeploy api+view + asignar permisos en `/admin/roles` + re-login.

### P2.9 — Unidades de medida de la captura: pieza · paquete · caja · bulto · kg · bolsa de 250 g · bolsa de 500 g (2026-10-19)

> **Estado (2026-12-18): paso 0 ✅ medido · pasos 1 y 2 ✅ (en prod desde el 2026-11-04, PR #484; uso real medido, §4e; métrica re-medida: 24 de 25 = 96 %, §4f) · paso 3 🚀 en prod (PR #511, fusionado el 2026-11-08) · paso 4 ✅ en prod desde el 2026-11-21 (PR #593; FEFO en la unidad base, §4f, ADR-125; el «después», medido).** Antes: ⬜ decisiones tomadas el 2026-10-19. Pedido del PM: *«en el módulo de caducidades necesitamos agregar las unidades de medida: pieza, paquete, caja, bulto, kilogramo, 250 gr y 500 gr»*. El PM contestó D1–D6 (§3); lo que sigue en §4 puede empezar, salvo el paso 0 (necesita la cuenta de sólo lectura de prod).

```
OBJETIVO:  que quien captura una caducidad pueda decir en qué unidad la contó, y que se guarde ESA y no otra
MÉTRICA:   % de renglones de caducidad cuya unidad capturada coincide con una de las unidades DEL PRODUCTO
           (su base o sus ranuras) — HOY (2026-10-30): **54 de 118 = 46 %** → META propuesta: **≥ 90 %** (se confirma con el PM antes de C3)
CAPA TOPE: C3   (con C2 ejercida contra base real: la captura ESCRIBE)
ÁREA:      Trade / Tienda
DUEÑO:     por asignar
```

#### 1. Lo que ya existe (hallazgos, con su fuente)

| # | Hallazgo | Fuente |
|---|---|---|
| 1 | Hoy hay **4 unidades cerradas** (`caja`, `pieza`, `bulto`, `kg`) escritas **a mano en 8 archivos** que no se hablan: el CHECK de la base (`20260825180000_expiry_review_lines_unit.js`), `VALID_UNITS` y `unitHint` del servicio, `expiry-voice.service.ts` (tipo, prompt y plural) y `expiry-voice-match.ts`, los 4 tipos de `comercial.service.ts`, la captura de tienda, el detalle de Almacén y `formatUnidad` (que pluraliza con `${u}s`, lo que dejaría «g250s»). **De las 7 pedidas, `kg` ya existe: faltan `paquete`, `250 g` y `500 g`.** | código |
| 2 | **`unitHint` convierte `PAQ*` en `caja`** (`u.startsWith('PAQ') → 'caja'`). Según `UNIDADES_DE_MEDIDA.md` §3 (medido 2026-08-29) `PAQ` es la unidad base de **~7,132 SKUs**, la dominante: escanear un paquete sugiere «caja». **El PM confirmó que `PAQ` es paquete (D2).** | `libs/commercial/.../commercial-expiry-reviews.service.ts`; `UNIDADES_DE_MEDIDA.md` §3 |
| 3 | **Los gramajes ya están verificados**: «un `500` son 500 gramos, aritmética» — en **51 de 51** SKUs con ranura `KG` se cumple `base × factor_KG = 1000`: la base es la **bolsa** (`500`/`250`) y el kilo es su ranura. Hay ~75 SKUs con base `500` y ~34 con `250`. Y el propio contrato exige que *«agregar una unidad exige medirla primero, no suponerla»*. | `libs/contracts/src/http/price-presentation.contract.ts` (`unidadLegible`); `UNIDADES_DE_MEDIDA.md` §3 |
| 4 | **El repo ya sabe qué unidades tiene cada producto**: `PresentacionPrecio` = unidad base + las 2 ranuras de `kdii` + la escalera, cada una con su **factor contra la base** (17,102 presentaciones en `kdii` y escalera · 1,493 sólo `kdii` · 1,662 sólo escalera; medido 2026-09-24). Es la fuente para **filtrar el selector** (D3) y para **convertir** en FEFO (D4). | `price-presentation.contract.ts` |
| 5 | El **Andén ya cuenta en la unidad del vale**, y casi nunca es la pieza: **68,440 de 93,030 renglones (73.6 %)** se cuentan en otra unidad (`PAQ` 60,468 · `PZA` 24,587 · `KG` 4,455 · `CJA` 168 · `BTO` 8, y gramajes `500`/`250`). Es el precedente a seguir. | `apps/view/.../almacen/shared/unidad-vale.ts` |
| 6 | **FEFO suma lo capturado sin convertir.** `feedLine` mueve `quantity` tal cual contra existencia que es un «conteo pelón sin unidad» (`UNIDADES_DE_MEDIDA.md` §8quinquies). Con 7 unidades el riesgo crece, no se reduce. Ya declarado en #426. | `feedLine`; `UNIDADES_DE_MEDIDA.md` §8quinquies |
| 7 | **~28 SKUs tienen una base que NO es ninguna de las 7**: `400` (6) · `SER` (14) · `CUB` (6) · `IND` (1) · `2KG` (1). Filtrar el selector por el producto los dejaría sin opción; por eso el filtro lleva salida (§2). | `UNIDADES_DE_MEDIDA.md` §3 |

#### 2. Propuesta

**Una sola definición compartida** en `libs/contracts` (`caducidad-unidad`): código guardado, etiqueta, plural, tipo (conteo/peso), código Kepler equivalente y pista de uso. Backend y frontend la importan; agregar una unidad pasa a ser **un archivo + una migración** en vez de 8 archivos. Las etiquetas salen de `unidadLegible()` (no se reescribe el vocabulario: ADR-056, un primitivo vive en `libs/`).

| Unidad | Se guarda | Se muestra | Kepler |
|---|---|---|---|
| Pieza | `pieza` | pieza / piezas | `PZA` |
| **Paquete** | **`paquete`** | paquete / paquetes | `PAQ` |
| Caja | `caja` | caja / cajas | `CJA` |
| Bulto | `bulto` | bulto / bultos | `BTO` |
| Kilogramo | `kg` | kg | `KG` |
| **Bolsa de 250 g** | **`g250`** | «250 g» (chip) · «3 bolsas de 250 g» (texto) | `250` |
| **Bolsa de 500 g** | **`g500`** | «500 g» (chip) · «3 bolsas de 500 g» (texto) | `500` |

- **D1 — la bolsa es la presentación y el kilo es lo que se vende.** `g250`/`g500` cuentan **bolsas**; el kilo es otra unidad del **mismo** producto (ranura `KG`). Así el producto «se vende por kilo» y se captura en bolsas, o en kilos, según lo que el anaquel tenga a la vista.
- **Los valores existentes no cambian**: no hay reescritura de datos; el CHECK sólo se amplía (migración aditiva, idempotente, generada con `scripts/nueva-migracion.js` y aplicada en prod **una por una y antes del código**; la tabla es chica).
- **Pista de unidad** (reemplaza `unitHint`): `PAQ → paquete`, `250 → g250`, `500 → g500`, `CJA → caja`, `PZA → pieza`, `KG → kg`, `BTO → bulto`; sin unidad declarada y sin factor, **no inventa** (hoy ya es así). Sin código escaneado se sugiere la **unidad base del producto** y no «pieza».
- **D3 — el selector se filtra por las unidades del producto.** El servidor devuelve, junto al producto (`resolve` y búsqueda), sus **presentaciones** (base + ranuras + escalera) ya traducidas a las 7 y con su factor contra la base; la pantalla ofrece **sólo esas**. Ej.: un producto de base `500` con ranura `KG` ofrece «500 g» y «kg»; uno de base `PAQ` con ranura `CJA` ofrece «paquete» y «caja». **Con salida siempre**: un enlace «otra unidad» muestra las 7 — porque el catálogo se equivoca (143 SKUs que dicen `PZA` y Kepler vende por `KG`; ~28 con base fuera de las 7) y un filtro que oculta la unidad correcta bloquea la captura. Lo que se capture **fuera** de las unidades del producto cuenta en la métrica.
- **Plural/etiqueta** por el contrato (hoy `${u}s`).

#### 3. Decisiones (respondidas por el PM, 2026-10-19)

| # | Pregunta | Respuesta | Qué implica |
|---|---|---|---|
| **D1** | ¿«250 g»/«500 g» son presentaciones o pesos? | ✅ *«Se vende por kileado y la presentación es en bolsa; depende del producto puede ser 250 g o 500 g.»* | Se captura en **bolsas** (`g250`/`g500`); el kilo es otra unidad del mismo producto. Calza con el dato verificado (51/51): base `500`/`250` + ranura `KG`. |
| **D2** | ¿`PAQ` pasa a sugerir `paquete` (hoy `caja`)? | ✅ *«PAQ efectivamente es paquete.»* | Se corrige `unitHint`. Las hojas viejas **no se tocan**; las «caja» sobre un producto de base `PAQ` se **miden** (paso 0). |
| **D3** | ¿Selector con las 7 siempre? | ✅ *«¿Se puede filtrar dependiendo de la unidad del producto?»* → **sí**, con las presentaciones del producto (hallazgo 4) y una salida «otra unidad» | §2. Cambia el paso 2: `resolve`/búsqueda devuelven `unidades`. |
| **D4** | FEFO sólo cuando la unidad sea convertible, en un PR aparte | ✅ *«Así está bien.»* | Paso 4. La conversión usa el **factor de la presentación** contra la base (hallazgo 4); sin presentación o sin factor → **no se alimenta y se dice**. |
| **D5** | ¿Cubeta (`CUB`)? | ✅ Fuera, *«a menos que alguna sucursal lo solicite más adelante»* | Agregarla después = un archivo + una migración (por eso el contrato). |
| **D6** | ¿Se borra el código de voz? | ✅ *«Si no se ocupa, bórralo.»* | **Verificado: nadie lo llama** (ni un componente, ni un llamador de los 3 métodos del cliente). Va en **su propio PR** (paso 1b), antes del contrato. |

#### 4. Plan por pasos (un PR por paso; el orden importa)

| Paso | Capa | Qué | Se cierra cuando… |
|---|---|---|---|
| **0** ✅ 2026-10-30 | C0 | **Medir HOY** (solo lectura, §5): renglones por unidad, cuántos son «caja» sobre un producto cuya base es paquete, cuántos sin catálogo, cuántos FEFO parciales, **cuántos productos capturados tienen una escalera traducible a las 7**. | Hay una cifra con fecha. **Necesita la cuenta de sólo lectura de prod.** Define la META de la métrica. |
| **1b** | C2 | **Retirar el asistente de voz** (D6): `expiry-voice.service.ts`, `expiry-voice-match.ts` (+ spec), los 3 endpoints `/voice/*` y sus providers, los 3 métodos del cliente y los checks 2c del smoke. | Typecheck y pruebas del módulo verdes; el smoke sin los checks de voz; **nada más cambia**. |
| **1** ✅ 2026-11-19 | C1 | Contrato `caducidad-unidad` + reemplazo de `unitHint` (sin cambio visible). | Tabla de casos Kepler → unidad; el caso «`PAQ` ya no da `caja`» **falla con el código viejo** (prueba negativa); todos los consumidores de los tipos recorridos, plantillas incluidas. |
| **2** ✅ 2026-11-19 | C2 | Migración que amplía el CHECK + el servicio valida con el contrato + `resolve`/búsqueda devuelven `unidades` (presentaciones del producto traducidas). | Prueba **contra Postgres real con el payload de la pantalla** para **cada una de las 7 unidades** (`POST /entries`); una unidad inválida da 400 **y** la base la rechaza; un producto de base `500` con ranura `KG` devuelve `g500` y `kg`. Se aplica **antes** que el código (si la pantalla manda `paquete` a un servidor viejo, recibe 400). |
| **3** 🚀 2026-11-08 | C3 | Selector filtrado por producto (con «otra unidad»), plural/etiqueta, hoja impresa, expediente, «Capturas por día» y detalle de Almacén. | Skill `diseno` antes; `check:pantalla` antes y después sin fallas nuevas; validación visual a 390 px; spec del texto de la hoja por unidad y del filtro (producto con 2 unidades ofrece 2; sin escalera ofrece las 7). |
| **4** 🧪 2026-11-20 | C2 | FEFO con conversión (D4): `cantidad × factor` a la unidad base del producto; sin factor, no alimenta y lo dice. Y, si el PM lo quiere, equivalencias «esto son N …». | Antes/después de lo que entra a FEFO con la **misma** consulta del paso 0. Las equivalencias **no** se publican sobre producto de peso sin factor verificado (`UNIDADES_DE_MEDIDA.md` §7.3). |

#### 4b. Paso 0 — medido el 2026-10-30 (prod, cuenta `sistemas`, sólo lectura, `system_identifier` 7688376744939610156)

Script: dos consultas de sólo lectura (`commercial.expiry_review_lines` × `public.products` × `kepler_ods.kdii`, base = moda de `c11` entre plazas, ranuras = `c80`/`c83`).

| Hecho | Cifra |
|---|---|
| Renglones de caducidad (11-sep → 29-oct) | **129**: 81 pieza · 44 caja · 4 sin unidad · **0 sin producto de catálogo** |
| Cómo se identificó el producto | **por SKU tecleado** casi siempre; sólo **10** por código de barras |
| Productos capturados por su base en Kepler | **74 PAQ** · 19 PZA · 1 CJA · 10 sin `kdii` |
| ⭐ **MÉTRICA**: la unidad capturada es una del producto (base o ranuras) | **54 de 118 = 46 %** (11 sin `kdii`, 4 sin unidad) |
| ⛔ No coincide | **60, y los 60 son «pieza» sobre base PAQ sin ranura PZA** (ranuras PAQ+CJA o sólo CJA). 14 de ellos los puso la pantalla (por nombre asume «pieza») |
| «caja» sobre base PAQ | **28**; los 28 productos **sí** tienen ranura CJA (así que «caja» es posible), pero no se puede saber cuántos eran paquetes. Sólo **4** vinieron de escanear un código PAQ que `unitHint` tradujo a «caja» |
| …y alimentaron FEFO | **28 de 28, 954 unidades tal cual** (sin convertir: paso 4) |

**Lectura:** el problema no es la gente: con 3 de cada 4 productos de base **paquete**, la pantalla no ofrecía «paquete» y obligaba a escoger entre caja y pieza. Lo **no medido**: cuántas de las 28 «caja» eran paquetes, y el efecto en FEFO (paso 4).

#### 4c. Pasos 1 y 2 — lo construido (2026-11-02; 🚀 en prod el 2026-11-04, PR #484)

- **Contrato `caducidad-unidad`** (`libs/contracts`): las 7 unidades con etiqueta, singular/plural (de `unidadLegible`, sin vocabulario nuevo), rótulo Kepler, tipo y pista; `unidadDesdeKepler()` reemplaza a `unitHint` (**`PAQ → paquete`**, `250 → g250`, `500 → g500`); `unidadEnTexto()` reemplaza el `${u}s` (que habría dado «g250s»). Spec de 7 pruebas, con la negativa de D2.
- **Migración `20261102123053`**: amplía el CHECK a las 7, idempotente, sin tocar filas. ⛔ **Va en prod ANTES del código.**
- **Servicio**: valida con `esCaducidadUnidad` y sugiere con `unidadDesdeKepler`. **Pantallas** (captura de Tienda y detalle de Almacén): los botones salen del contrato (7) y el plural también.
- **No incluye (pasa al paso 3)**: que `resolve`/búsqueda devuelvan las `unidades` del producto y el **selector filtrado** por producto. Hoy se ofrecen las 7 siempre.
- **Cuestionario §0b** del selector: (1) ver la unidad sugerida por el código ya marcada, las 7 en orden pieza→500 g; (2) no ver las que el producto no tiene — **pendiente, paso 3**; (3) botones con teclado y su pista; (4) ligado a FEFO (cantidad tal cual, paso 4) y a la hoja/expediente (plural); (5) sí, es la captura.

#### 4d. Paso 3 — lo construido (2026-11-07; 🚀 en prod, PR #511 fusionado el 2026-11-08)

- **Endpoint `GET /commercial/expiry-reviews/products/:sku/unidades?warehouse_id=`**: lee `analytics.v_label_presentations` (base + ranuras + escalera, la misma lista de la etiqueta) en la **plaza del almacén**; si esa plaza no publica el SKU toma la primera que sí y lo dice (`otra_plaza`). Sin presentaciones o con la lectura caída: `unidades: null` con `motivo` → la pantalla ofrece las 7. Los rótulos fuera de las 7 (`CUB`, `SER`, `400`…) se **declaran** (`fuera_de_las_7`), no se traducen por su factor.
- **Va aparte de `resolve`** (desviación del plan, que lo ponía dentro): la vista tarda **~250 ms por SKU** (prod, 2026-11-07) y el escaneo dispara solo (#472). El producto se fija al instante y el selector se acota cuando llega la lista.
- **Hallazgo — la escalera no trae factor**: en la plaza 01, **1,226** presentaciones salen sólo de `kdpv_prod_util` (829 PAQ · 200 PZA · 130 CJA · 49 KG · …) y **todas** con `factor = NULL`. El contrato de etiquetas dice «nunca null» y su servicio lo rellena con 1; aquí queda `null`. **Importa para el paso 4**: sin factor, no se convierte. 116 de las 2,060 presentaciones de los productos capturados (89 PAQ, 27 PZA) existen **sólo** en la escalera: leer `kdii` a mano las habría escondido.
- **Pantallas** (captura de Tienda y detalle de Almacén): el selector ofrece sólo las unidades del producto + la marcada + **«Otra unidad»** (abre las 7). Sin código que diga la unidad se sugiere la **base del producto en Kepler** (antes «pieza» al buscar por nombre: 14 de los 60 renglones fuera de unidad del paso 0). Sin lista no se hereda la unidad del producto anterior y «la unidad» pasa a lo que falta para guardar. La pista de cada unidad sale del `title` (sólo existía con mouse) a texto visible en Tienda.
- **Defecto cazado en el camino (en prod desde el paso 2)**: el detalle de Almacén pluralizaba con una lista a mano de 4 unidades — un renglón en «paquete» se leía «3 pz». Ahora usa `unidadEnTexto`. En prod aún no había renglones en las unidades nuevas (0 al 2026-11-07).
- **Cuestionario §0b** (el pendiente (2) del paso 2, resuelto): ver sólo las unidades del producto con la sugerida marcada; no ver las que no tiene (con salida); radiogroup con teclado y la pista visible; ligado a FEFO por el factor (paso 4); sí, es la captura.
- **Hallazgo de uso (validación local)**: dos veces se tecleó un NOMBRE en el campo de **código** y la pantalla contestó «no está en el catálogo». Si a quien valida le pasa, al de sucursal también. Propuesta para un item aparte: si el campo de código recibe letras, buscar por nombre u ofrecerlo.

#### 4e. Uso real después de los pasos 1–3 (prod, cuenta `sistemas` de sólo lectura, `system_identifier` 7688376744939610156, 2026-11-19)

Misma pregunta que el paso 0 (¿la unidad capturada es una que el producto tiene en Kepler, en la plaza de la hoja?), sobre los renglones creados desde el despliegue del paso 2 (2026-11-04 18:20 UTC), contra `analytics.v_label_presentations` (`*` = base).

| Fecha (UTC) | Sucursal | SKU | Capturado | Unidades del producto en Kepler | ¿Coincide? |
|---|---|---|---|---|---|
| 2026-11-06 20:01 | 08 | 59000 | pieza | CJA · PZA* · PAQ | sí |
| 2026-11-09 22:23 | 01 | 59000 | pieza | CJA · PZA* · PAQ | sí |
| 2026-11-11 17:37 | 06 | 88158 | **paquete** | CJA · PAQ* | sí |
| 2026-11-11 20:59 | 05 | 44174 | pieza | CJA* · PAQ · PZA | sí |
| 2026-11-17 19:10 | 01 | 99433 | pieza | CJA · PZA* · PAQ | sí |

- **5 de 5** coinciden (paso 0: 54 de 118 = 46 %). Los 5 entraron por código escaneado.
- El renglón en **«paquete»** sobre un producto de base PAQ es el caso que motivó P2.9: antes la pantalla sólo ofrecía «caja» o «pieza». Se guardó sin error: el CHECK de 7 unidades funciona en prod con un uso real.
- ⚠️ **Muestra chica.** El 100 % no se declara meta cumplida (la propuesta es ≥ 90 % sostenido); se vuelve a medir con más volumen, con la misma consulta.
- **No medido:** la fecha exacta en que el paso 3 llegó a prod; por eso no se sabe cuáles de los 4 renglones posteriores al 2026-11-08 pasaron ya por el selector filtrado.
- Siguen: el **paso 4** (FEFO con conversión; la escalera llega sin factor, §4d) y el hallazgo del campo de código que recibe nombres (§4d).

#### 4f. Paso 4 — FEFO en la unidad base (2026-11-20; ✅ en prod desde el 2026-11-21, PR #593; ADR-125)

**Medido antes (C0, prod, cuenta `sistemas` de sólo lectura, `system_identifier` 7688376744939610156, 2026-11-20).** Cada renglón se clasificó contra `analytics.v_label_presentations` de **su** plaza:

| Clase del renglón | Renglones | Entraron a FEFO | Fechado (tal cual) | Con el paso 4 |
|---|---:|---:|---:|---:|
| en la unidad base del producto | 35 | 35 | 535 | 542 (factor 1) |
| en una presentación **con factor** (45 caja · 2 paquete) | 47 | 47 | **1,248** | **24,365** en la base |
| en una unidad que el producto **no tiene** en Kepler (66 «pieza» sobre base PAQ) | 66 | 59 | 1,935 | 0 — `unidad_fuera_del_producto` |
| en la escalera (sin factor) | 1 | 0 | 0 | 0 — `unidad_sin_factor` |
| sin presentaciones en la plaza | 3 | 1 | 12 | 0 — `sin_presentaciones` |
| sin unidad | 4 | 2 | 24 | 0 — `sin_unidad` |
| **Total** | **156** | **144** | **3,754** | hasta **24,907** |

- **La existencia cuenta en la base** (regla 10, contra un testigo independiente): el costo unitario que Kepler guarda con la existencia (`kdik.c16`) es el de la base en **45 de 46** productos con presentación convertible (0.54–0.90 de su precio; ninguno cerca del precio de la caja). `commercial.stock` = `v_erp_stock_on_hand` en los 46.
- **Hallazgo:** en **26 de 82** renglones convertibles, `cantidad × factor` supera la existencia **de hoy** (no la del día de la captura: ésa no se midió). Con la conversión, «parcial» será más frecuente, y la pantalla lo dirá con su cifra. Puede ser venta posterior, conteo mayor que el sistema o una unidad mal elegida («caja» por «paquete», §4b); no se adivina.

**Lo construido:**
- **Contrato** (`caducidad-unidad`): `factorDeCaptura(unidades, unidad)` → `{ factor }` o `{ motivo }`. La base vale 1, una presentación vale su factor y **sin factor no se inventa un 1**. `FEFO_MOTIVOS` (11), espejo del CHECK; la prueba del contrato **lee** la lista de la migración, no una copia.
- **Migración `20261120172724`** (aditiva, idempotente, nullable): `fefo_base_qty` (lo movido en la base, lo que se revierte), `fefo_factor` y `fefo_motivo` con CHECK. **No toca filas.** Va en prod **antes** del código: el servidor nuevo escribe esas columnas.
- **Servicio:** `feedLine` declara `cantidad × factor` con el factor de la plaza del almacén (una lectura por hoja, antes de bloquear existencias; SAVEPOINT de 5 s). Sin factor, no alimenta y guarda el motivo. `fefo_qty` **no cambia de significado** (unidad capturada), así que la hoja impresa, el expediente y «Capturas por día» siguen diciendo «3 cajas». `unfeedLine` retira `fefo_base_qty`; en un renglón anterior al paso 4 retira lo que declaró (`fefo_qty`), no `× factor`.
- **Fusión con CANON.7.4c (2026-11-21):** mientras el paso 4 esperaba, `main` cambió el fondo de `feedLine`: ya no mueve del lote `NA` (que mantenía la copia `commercial.stock`), sino que **declara contra lo libre** = existencia de Kepler (`analytics.v_erp_stock_on_hand`) − lo ya declarado (`lotes-declarados.ts`). El paso 4 se monta encima: convierte y le pasa a `declararCaducidad` la cantidad **en la base**, que es en lo que cuenta esa existencia. `unfeedLine` usa `retirarCaducidad` con `fefo_base_qty`. La plaza de las presentaciones sigue saliendo del `code` del almacén (como el paso 3); la existencia liga por `kepler_code`. En prod coinciden en todo almacén vivo con código de sucursal (medido: 0 distintos; `MD-32` → `07` está borrado y `kepler_code` es único entre los vivos).
- **Pantalla:** `estadoFefo` dice el motivo **del servidor**. La inferencia de antes habría dicho «no hay existencia sin fecha» de un renglón al que sólo le falta el factor. Mismo texto en el aviso al guardar, la hoja impresa y el detalle de Almacén. No cambia el diseño: sólo la frase.
- **Producto sin clave de Kepler** (`sin_clave_kepler`, [AUD-DAT.32](../AUDITORIA_BASE_INICIAL.md), 2026-11-21): un renglón sobre un producto del catálogo **sin `sku`** (las altas de mayo para las promotoras: 232 productos de 12 marcas) no fecha, tenga o no existencia, y la hoja lo dice. Gana sobre los motivos de unidad: ninguna unidad lo arregla. Antes la hoja decía «el sistema no tiene existencia sin fecha» (foto de tienda del 20-nov, ASTRIDIX).
- **Prueba HTTP** (`http-expiry-reviews-test.js`): el almacén de prueba no es plaza de Kepler, así que ahora se espera que **no** feche y que diga `sin_presentaciones`. La alta en sucursal exige la conversión si fechó, o el motivo si no. ⚠️ **NO MEDIDO:** con la API arriba (2026-11-21) se detiene en su preparación porque la base local `:5442` no tiene `analytics.v_erp_unit_cost` y el listado de existencias da 500. Es del entorno, no del paso 4; se corre en el CI o con esa vista.

**Medido después (local, `:5442`):** contra Postgres real **13/13** (2026-11-21: + producto sin clave, con existencia: no fecha y dice `sin_clave_kepler`) (`fefo-unidad-base.servicio-real.spec.ts`: caja, base, kg de bolsa, escalera, unidad ajena, parcial, sin presentaciones, sin unidad, corrección, renglón viejo, hoja de Almacén, invariante y CHECK). Negativas: sin convertir → **5 rojos**; escalera con factor 1 → **3**; revertir `fefo_qty × factor` → **1**; pantalla que ignora el motivo → **3**; servicio que no distingue el producto sin clave → **1**; migración sin el motivo nuevo → **1** (prueba del contrato); pantalla sin la frase → **2**. Módulo de caducidades **44/44** corrido junto; `modules/comercial` + `modules/tienda` **945/945**; contrato **1,668/1,668**; `tsgo` sin errores nuevos (el único, `apps/api/src/instrument.ts`, ya está en `main`).
- **Re-medido tras fusionar `main` (CANON.7.4c, 2026-11-21, local `:5442`):** la prueba siembra la existencia en `kepler_ods.kdil`, como `lotes-declarados.it.spec.ts`, y ya no la copia. Contra Postgres real **13/13**; el invariante pasa a ser «lo declarado nunca supera la existencia de Kepler, cuadra con `fefo_base_qty` de los renglones, y no se crea `NA`». Junto con `lotes-declarados` **49/49**; módulo de caducidades **44/44**; contrato **1,712/1,712**; `modules/comercial` + `modules/tienda` **945/945**. Mutantes: declarar en la unidad capturada → **5 rojos**; no distinguir el producto sin clave → **1**; retirar `fefo_qty` → **2**; retirar siempre `× factor` → **2**. `tsc --noEmit` de `libs/commercial`: 0 errores en el servicio y en la spec. La plaza de prueba pasa de `90` a `72`: `lotes-declarados` tomó la `90` el 2026-11-20 (punto 93).
- **Defecto propio cazado:** la spec del paso 3 (`unidades-producto`) sembraba el almacén `94`, que `expediente-dias` también usa. Corridas juntas, una moría en `commercial_warehouses_tenant_code_unique`. Pasa a `86`/`87`; ver §8.0b punto 93.

**Métrica de P2.9, re-medida con más volumen (2026-11-20):** desde el despliegue del paso 2, **24 de 25 renglones (96 %)** están en una unidad que el producto tiene en Kepler en su plaza (paso 0: 46 %). 18 en «paquete», en 5 sucursales y 5 días con captura. El único fuera es una «pieza» de un producto sólo PAQ (SKU 88004, plaza 01). Supera la meta propuesta (≥ 90 %); «sostenido» pide más semanas con la misma consulta.

**Prueba de pantalla (2026-11-21, local, API 3394 + pantalla 4294 desde la copia, sucursal 05, payload de la pantalla).** ⚠️ Se corrió **antes** de fusionar CANON.7.4c: la columna «Base de datos» describe el lote `NA` de entonces. Después de fusionar **no se repitió en pantalla**; sí contra Postgres real, con los mismos métodos y el mismo payload (13/13, arriba).

| Captura | Aviso al guardar | Base de datos | Hoja impresa |
|---|---|---|---|
| P4A · 3 cajas | «Ya se reflejó todo» | 72 en la base, factor 24, lote `NA` 1,000 → 928 | «Sí — se fecharon 3 cajas» |
| P4A · 2 piezas (escalera) | «…Kepler no dice a cuánto del inventario equivale «pieza»…» | no fecha, `unidad_sin_factor` | «No — … (Kepler no dice …)» |
| P4B · 20 kg (30 bolsas sin fecha) | «Se reflejaron 15 kg de 20 kg … Quedan 5 kg sin fechar» | 30 en la base, factor 2, `existencia_sin_fecha_insuficiente` | «Parcial — 15 de 20 kg» |
| P4C · 1 caja | «…Kepler no publica las presentaciones…» | no fecha, `sin_presentaciones` | — |
| P4D · 16 paquetes, sin clave (el caso ASTRIDIX) | «…no tiene clave de Kepler, así que no es el del inventario…» | no fecha, `sin_clave_kepler`, lote `NA` 50 intacto | «No — … (este producto no tiene clave de Kepler …)» |

En los cuatro productos, la suma de los lotes es igual a la existencia. Los servidores se apagaron al terminar.

**Medido después en prod (2026-12-18, cuenta `sistemas` de sólo lectura, `system_identifier` verificado).** La migración se aplicó el 2026-11-21 (batch 1233, después del merge de #593 y antes de soltar); el primer renglón escrito por el código nuevo es del 2026-11-23 y el último del 2026-12-09. Con la misma clasificación de arriba:

| Renglones con el código nuevo (2026-11-23 a 2026-12-09, 6 sucursales, 8 días con captura) | Renglones |
|---|---:|
| fecharon todo | 44 |
| parcial (`existencia_sin_fecha_insuficiente`) | 11 |
| no fecharon: `sin_existencia_sin_fecha` | 10 |
| no fecharon por la unidad (`unidad_fuera_del_producto`) | 3 |
| no fecharon por no tener clave de Kepler (`sin_clave_kepler`) | **0** |
| **Total** | **68** |

- **9 renglones en una presentación con factor (6, 10, 15 y 50) declararon 780 unidades base: 74.1 de las 77 capturadas** (7 completos, 2 parciales). Antes del paso 4 se habrían declarado a lo más 77: es la corrección que pedía D4, ya en la operación.
- Los **3** por la unidad son de la sucursal 02 el 2026-11-26: «pieza» de `25001`, `02103` y `89528`, que en su plaza no tienen esa presentación. El renglón dice por qué no fechó, que es lo que pide el paso 4; métrica de P2.9 con el mismo dato: 65 de 68 en una unidad con factor en su plaza.
- Los 21 que no fecharon todo por la existencia (11 + 10) son por la existencia sin fecha de Kepler (CANON.7.4c), no por la conversión.
- Un renglón más, del 2026-11-21 a las 18:41 UTC, es anterior a la migración y quedó como se fechaba antes.
- ⚠️ **Desde el 2026-12-09 no hay capturas nuevas** (renglones por semana: 59 la del 23-nov, 7 la del 30-nov, 2 la del 7-dic y 0 desde entonces). **Medido el 2026-12-18 (sólo lectura): el sistema está disponible y las promotoras dejaron de entrar.**
  - **El sistema:** la ruta de Caducidades contesta (401 sin sesión, no 404); el rol `promotor` conserva `COMMERCIAL_EXPIRY_VER` y `COMMERCIAL_EXPIRY_CAPTURAR`, sin cambios desde el 2026-11-19; ninguna cuenta de promotora se modificó desde el 2026-12-09; y desde el 2026-12-03 el único commit que tocó el servicio o las pantallas de Caducidades es `a6cafac2a`, que sólo cambia pruebas. Nada de la captura cayó en otra tabla.
  - **Las personas:** de las 78 cuentas de promotora, la última entrada de cada una cae, por semana, 63 en la del 16-nov (el arranque), 6 en la del 23-nov, 7 en la del 30-nov, 1 en la del 7-dic y 1 en la del 14-dic. La única que entró después del 2026-12-10 no capturó. Las que capturaron en diciembre entraron por última vez el día de su última captura: dejaron de entrar, no de poder guardar.
  - **El ritmo de antes:** revisiones por mes, 10 en agosto, 6 en septiembre, 13 en octubre, 40 en noviembre (17 personas, 8 sucursales) y 8 en diciembre (3 personas en las sucursales 01, 02 y 03, los días 2, 5 y 9). Huecos de 10 a 18 días sin captura ya eran comunes de agosto a octubre: noviembre fue el pico del arranque, no el ritmo de la operación.
  - **No medido:** si alguien intentó y falló (la base no guarda las peticiones, y desde la PC que midió no hay acceso a los registros de `md`), y por qué dejaron de entrar, que es pregunta para Trade Marketing.

**No medido / pendiente:**
- ~~**El «después» en prod**~~ **medido (2026-11-24, re-medido el 2026-12-18):** ver la tabla de arriba.
- ~~Por qué no hay capturas desde el 2026-12-09~~ **medido en parte (2026-12-18):** no es el sistema; las promotoras dejaron de entrar. Falta por qué (Trade Marketing) y si hubo intentos que fallaron.
- ~~**Arranque de la API**~~ **medido (2026-11-21):** la API de la copia arrancó con el código **anterior a la fusión** («Nest application successfully started») contra `:5442`. Con el código fusionado **no se re-midió**: la fusión no toca constructores ni decoradores (`lotes-declarados` son funciones, no un proveedor), y ese import ya arranca en `main`.
- **`[P2.9.4.D1]` — decisión del PM:** los **113** renglones viejos (47 convertibles + 66 en unidad ajena) siguen fechados tal cual. Reconvertirlos movería lotes que ya se consumieron en parte. Opciones: no tocarlos (recomendado: son de oct-nov y su caducidad ya pasó o está cerca), o un ajuste puntual por sucursal.
- **Equivalencias «esto son N …»** (opcional en el plan): no se construyeron. Con `fefo_factor` guardado, la hoja podría decir «3 cajas = 72 paquetes». Queda para cuando el PM lo pida.

#### 5. Consulta de medición del paso 0 (solo lectura — ejecutada el 2026-10-30, ver §4b)

```sql
-- C0.1 · SELECT puro, con la sesión nacida con app.tenant_id (cuenta dev_ro, RLS forzada: sin él sale vacío SIN error)
SELECT COALESCE(unit, '(sin unidad)')                              AS unidad,
       count(*)                                                    AS renglones,
       count(*) FILTER (WHERE product_id IS NULL)                  AS sin_catalogo,
       count(*) FILTER (WHERE fed_to_fefo)                         AS alimentaron_fefo,
       count(*) FILTER (WHERE fed_to_fefo AND fefo_qty < quantity) AS fefo_parcial,
       min(created_at)::date AS desde, max(created_at)::date AS hasta
  FROM commercial.expiry_review_lines
 GROUP BY 1 ORDER BY 2 DESC;
```

La segunda consulta (unidad capturada contra **las unidades del producto**) cruza con las presentaciones (`PresentacionPrecio`) y con `analytics.v_unit_truth` (`base_label`, `is_weight`, `box_factor`, `base_per_box`, `metodo_cajas`): se escribe al validar sus columnas contra el esquema real, **no antes**.

#### 6. Riesgos y qué NO incluye

- **Historial.** Si se revierte el código tras guardar `g250`, una pantalla vieja mostraría el código crudo: `formatUnidad` lleva un respaldo.
- **PAQ histórico.** No se puede saber cuántas «caja» eran paquetes sin medir (paso 0); no se corrige por regla.
- **El filtro depende del catálogo.** Si la escalera de un producto está mal, el selector ofrece lo equivocado; por eso la salida «otra unidad» y la métrica de capturas fuera de la escalera.
- **No incluye:** cubetas (D5), cambiar `feedLine` antes del paso 4, ni tocar la captura del Andén (ya cuenta en la unidad del vale).
- **Paso 4: fechan MENOS renglones.** Lo que antes entraba tal cual en una unidad sin factor ahora no entra (74 de 156 en el historial), y el renglón lo dice. Es la decisión D4, no un defecto: una existencia fechada con la unidad equivocada adelanta o atrasa un vencimiento.

#### 7. Definición de Terminado (los 7 puntos de `METODO_DE_TRABAJO` §5, aplicados)

1. La métrica se mide **otra vez** con la consulta del paso 0 y se publica el antes/después. 2. Cada capa verificada o declarada NO MEDIDA. 3. El endpoint que escribe (`POST /entries`) ejercido contra base real con el payload de la pantalla, **una por unidad**. 4. Cada compuerta/regla nueva rota a propósito una vez. 5. El contrato `caducidad-unidad` vive en `libs/contracts` (no 8 copias). 6. Tracker, `03_LOG_REVISIONES.md` y el roadmap de `CLAUDE.md` al día, con ADR si hay decisión (D4 lo amerita). 7. En prod, o escrito por qué no.

## Riesgos / decisiones abiertas

- **Doble escritura `stock`↔`stock_lots`:** todo path que mueva stock debe tocar ambos en la misma trx (mismo riesgo que hoy `stock`↔ledger). Mitigar con un helper único; nunca escribir uno sin el otro. Considerar un trigger DB que valide el invariante al cerrar la trx (defense-in-depth).
- **Lote `NA`:** productos sin lote/caducidad viven en un lote sintético para sostener el invariante; FEFO los trata como "sin preferencia".
- **Reconciliación de conteo (Fase I) vs lotes:** hasta P2.4, un ajuste por conteo mueve el total; hay que decidir a qué lote se imputa (propuesta: al que vence primero, o exigir desglose por lote).
- **Reserva por lote:** fase 1 reserva contra el total (no por lote). Si dos pedidos compiten por el último lote bueno, la asignación se decide al consumir (fulfill), no al reservar. Evaluar si se necesita reserva-por-lote (cuando la caducidad importe en la promesa de entrega).
- **Mundo `inventory.warehouse_stock` (Kepler SKU):** FEFO es un concern de `commercial.stock`. Si el conteo físico de un almacén usa el mundo `inventory`, los lotes ahí son fase posterior.

## Relacionado
- [ADR-022](../02_DECISIONES_ARQUITECTURA.md) (decisión).
- [FASE_I_INVENTARIO.md](FASE_I_INVENTARIO.md) (conteo físico; §Roadmap P2 listaba FEFO como #1).
- ERP: [[reference_erp_kepler_schema]], `productos_activos`.
