# ICR · Brecha del BACKEND y del DATO contra el plan «cuadre a cero»

> **Anexo de la Fase ICR · brecha contra el plan de cuadre a cero.** Análisis de sólo lectura sobre `origin/main` (commit `a60facf67`, el que corre en prod según `/api/health`), hecho por un agente analista el 2026-12-01 por encargo del PM. Insumo de la **capa 2** del [plan](FASE_ICR_PLAN_CUADRE_A_CERO.md). Lo marcado NO VERIFICADO es inferencia.

> Analista de sólo lectura, 2026-12-01. Todo el código se leyó de **`origin/main` = `a60facf67`**
> (`git show origin/main:<ruta>`), no del árbol de trabajo. Las rutas `archivo:línea` son de ese
> commit. Plan contrastado: `docs/IMPLEMENTACION/FASES/FASE_ICR_PLAN_CUADRE_A_CERO.md` (local, sin
> commitear), etapas 0–8.
>
> Abreviaturas: `ICS` = `libs/commercial/src/lib/commercial-inventory/inventory-count.service.ts` ·
> `ICC` = `.../inventory-count.controller.ts` · `RQS` = `.../inventory-rack-queue.service.ts` ·
> `KDT` = `.../kepler-inventario-doctipo.ts` · `KSA` = `.../kepler-inventario-sink.adapter.ts` ·
> `PORT` = `libs/contracts/src/ports/kepler-inventory-adjustment-sink.port.ts` ·
> `MIG/` = `database/migrations-newdb/`.
>
> **NO VERIFICADO** = inferido de leer el código, sin medir en una base.

---

## 0. Resumen en cinco líneas

1. **La filosofía del módulo es la contraria a la del plan**: el código está construido alrededor de «un no-contado **NO** es cero» (ICS:199-200, 3202-3207, 3420; PORT:82). El cuadre a cero exige exactamente lo opuesto, con la compuerta de cobertura como red.
2. **Los negativos no existen para el conteo**: la vista del teórico los aplana a 0 (`GREATEST(...,0)`, MIG/20261201151248:76) y el adapter de Kepler también (KDT:277). La foto del corte **no puede** contener negativos hoy.
3. **El ajuste no llega a Kepler**: `reconcile` escribe en `commercial.stock` (ICS:3483-3548), tabla declarada muerta (`[CANON.7.5]`, citado en KDT:267-270); el escritor a Kepler (`KSA`) **no está registrado en ningún módulo ni lo llama nadie**.
4. **No existe compuerta de cobertura por ubicación**: la cobertura se mide por SKU, la cola es por **rack** (no por ubicación/nivel), excluye racks sin producto del folio, «terminé el rack» no bloquea, y `advance-pass {forzar:true}` salta todo sin motivo escrito.
5. **El ajuste se calcula contra la existencia viva** (Kepler al escribir, KSA:169-199), no contra la foto del corte → borraría lo vendido entre el corte y el ajuste.

---

## 1. Tabla por etapa

Veredictos: **CONSERVAR** (sirve tal cual) · **MEJORAR** (la pieza sirve, cambia una regla) ·
**RECONSTRUIR** (la pieza contradice el plan en su núcleo) · **FALTA** (no existe).

### Etapa 0 · Reglas madre que el backend aplica

| Pieza | Dónde (origin/main) | Qué hace hoy | Veredicto | Por qué (regla del plan) |
|---|---|---|---|---|
| Doctrina «no-contado ≠ cero» | ICS:184-201 (doc de la clase), ICS:3202-3207 (`sin_contar`), ICS:3420 (`if final_qty == null continue`), ICS:2111-2115 (resolveItem), PORT:82 | Bloquea reconciliar si un SKU no tiene `count_1`; en el bucle salta los no-contados (conservan saldo) | **RECONSTRUIR** | Regla madre 1 «Cuadre a cero: lo no contado queda en 0». Hoy lo no contado **conserva** saldo, que es el dato 2 del plan (48–550 fantasmas por tienda) |
| Segregación «quien contó no reconcilia» | ICS:3347-3363 (participantes = `counted_by_*` + `resolved_by` + bitácora `scan_log`) | Rechaza reconciliar si el usuario capturó o resolvió algo del folio | **CONSERVAR** | Regla madre 3. Es sólida: mira la bitácora append-only, no sólo la última columna |
| Segregación 1.ª/2.ª vuelta | ICS:1645-1682; RQS:399-424 | La 2.ª vuelta y el desempate no los hace quien hizo la 1.ª | **CONSERVAR** | Etapa 4 «segundo conteo por otra persona, ciego» |
| Ceguera del contador | `NoContadorDelFolioGuard` (`no-contador-del-folio.guard.ts:99-157`), clase en ICC:62; `@ContadorPuede` por ruta | Niega por omisión las rutas no marcadas a quien es contador asignado de un folio ciego vivo | **MEJORAR** | Regla madre 3 y etapa 4 «ciego». Huecos: sólo aplica si hay contadores asignados y `blind_double_count=true` (guard:125-134); basta quitarse del equipo para ver el teórico; un folio **sin** contadores asignados deja contar a cualquiera con `CONTAR` (ICS:1247, 3151-3155) |
| Custodio ≠ quien aprueba | — | No existe | **FALTA** | Regla madre 3 «quien custodia la mercancía no cuenta, no captura el ajuste y no lo aprueba». Nada distingue al encargado de la sucursal del folio |
| «No se ajusta antes de investigar» | ICS:3263-3276 (`varianza_sin_motivo` **sólo si umbral > 0**) | El motivo se exige sólo para varianzas fuera de tolerancia y sólo si el folio tiene umbral | **MEJORAR** | Regla madre 4 y 5. El plan exige causa en **toda** diferencia |
| Neta y bruta | ICS:3403-3405, 3474-3475, 3552-3553, 3578-3579 | Calcula `net_variance_value` y `variance_value_abs` al reconciliar | **CONSERVAR** (con la valuación de la etapa 7) | Regla madre 6 |
| Umbral decidido | ICS:762-793 | Exige `recount_threshold_pct` explícito (0 sólo con `ack`) | **CONSERVAR** | Etapa 1 «Tolerancias firmadas». Sirve de base para la doble llave B/C |

### Etapa 3 · Corte (la hora cero)

| Pieza | Dónde | Qué hace hoy | Veredicto | Por qué |
|---|---|---|---|---|
| Foto del teórico | ICS:893-905 (elige fuente), ICS:963-1002 (siembra ERP) | Siembra `expected_qty` **al abrir el folio** desde `analytics.v_erp_stock_on_hand` | **RECONSTRUIR** | Etapa 3 «Foto del teórico … con **todos** los productos con existencia distinta de cero, **negativos incluidos**». Hoy el universo es `qty_stock_units > 0 OR tiene ubicación` (ICS:979) **y la vista ya aplanó los negativos a 0** (MIG/20261201151248_existencia_restaurar_corte_cedis_traspasos_no_restan.js:76 `GREATEST(sum(c4+c8-c9),0)`). Un negativo sin ubicación **no entra**; uno con ubicación entra con teórico 0 (falso) |
| Hora de corte / folios de corte | — | No existe columna ni proceso (la tabla tiene `started_at`, `MIG/20260613100000_create_inventory_counts.js` cols. 17-35) | **FALTA** | Etapa 3 «Hora de corte» + «Último y primer folio por tipo de documento». No hay acta de inicio |
| Congelar movimientos | `freeze_movements` (ICS:799, default true); consumidores: `commercial-orders/order-stock.service.ts:44-45`, `commercial-inventory.service.ts:825`, `bin-location.service.ts:472,500` | Sólo frena movimientos **de la Suite** (pedidos, put-away). Kepler/POS siguen vendiendo | **MEJORAR** (renombrar/declarar) | Etapa 3 «Tienda cerrada» y «Congelar traspasos». El freno no toca el ERP real: la foto sólo es válida si la tienda está cerrada de verdad |
| Freeze guard de reconcile | ICS:3321-3338 | Cuenta filas en `commercial.stock_movements` desde la apertura | **RECONSTRUIR** | Mira un libro de la Suite. Si `commercial.stock` está muerta desde 2026-11-25 (KDT:267-270), este guard devuelve 0 siempre (**NO VERIFICADO** que `stock_movements` también esté muerta) |
| `book_at_count` (folio no congelado) | ICS:1703-1720 | Foto del saldo **de `commercial.stock`** al primer conteo | **RECONSTRUIR** | Lee la tabla muerta; además el plan quiere UNA foto al corte, no una por renglón |
| Tránsito / fuera del recorrido | — | No existe | **FALTA** | Etapa 3 «Tránsito entre tiendas … se lista por folio» y etapa 5 «lo fuera del recorrido declarado» |

### Etapa 4 · Conteo

| Pieza | Dónde | Qué hace hoy | Veredicto | Por qué |
|---|---|---|---|---|
| Captura como unidad (renglón, rack, persona, vuelta) | ICS:1412-1437, 1733-1777; `MIG/20261127171256_icr_m3_captura_por_rack_en_la_bitacora.js` | Cada captura va a `inventory_count_scan_log` con cantidad nativa y rack; `count_N` = suma de vivas | **CONSERVAR** | Etapa 4 «Por ubicación … dejando dicho dónde estaba y quién la contó». Es la base correcta del cuadre por ubicación |
| Cero capturable | ICS:1187 (`quantity >= 0`); spec `inventory-count.captura-por-rack.spec.ts:386` | Un 0 de un producto es un faltante contado | **CONSERVAR** | Etapa 4 «no capturar no es lo mismo que cero» — a nivel producto |
| «Ubicación cerrada vacía, con 0 a propósito» | RQS:478-575 (`finish`) | «Terminé el rack» marca `done` y no registra nada sobre el contenido | **FALTA** | Etapa 4 «Cada ubicación se cierra, aunque esté vacía: el vacío se captura como 0 a propósito». No hay captura de «ubicación vacía» |
| Cola de racks (un dueño a la vez) | RQS:370-463 (`takeNext`, `FOR UPDATE … SKIP LOCKED`); `MIG/20261127181143_icr_m8_cola_de_racks.js` (índice único `NULLS NOT DISTINCT`, CHECKs) | Entrega el siguiente rack libre en orden de recorrido | **CONSERVAR** el mecanismo · **MEJORAR** la granularidad | Etapa 4 «cada ubicación tiene un solo dueño a la vez». Pero la unidad es el **rack** (`DISTINCT ON (zona,pasillo,rack)`, RQS:310-315 y `MIG/20261130122553_icr_m8_cola_sobre_ubicaciones_reales.js` vista `v_warehouse_racks`), no la ubicación/nivel del mapa |
| Siembra de la cola | RQS:296-335 | Sólo entran racks con algún producto **de este folio** asignado; el resto se registra en el log | **RECONSTRUIR** | Etapa 5 «100 % de ubicaciones del mapa». Medido en el propio comentario: 8 de 56 racks de Yurécuaro quedan fuera (RQS:281-285). Con cuadre a cero, un rack sin catálogo es justamente donde vive el sobrante |
| Unidad declarada y factor | ICS:1476-1626; bloqueo `sin_equivalencia` ICS:3229-3240 | Normaliza a la unidad nativa; sin factor guarda la captura sin convertir y bloquea reconciliar | **CONSERVAR** | Etapa 4 «se anota lo que se ve y el sistema convierte con el factor verificado» |
| Sobrante fuera de la lista | ICS:1344-1410 | Da de alta el renglón con el teórico del ERP… **piso 0** (`v > 0 ? v : 0`, ICS:1383) | **MEJORAR** | Lista de sobrantes (etapa 5): un producto en negativo encontrado entra con teórico 0, no con su negativo |
| Calificación automática del renglón | ICS:1922-1993 | Con c1 y c2 iguales (o c3 desempata) resuelve `final_qty` | **CONSERVAR** | Etapa 4 «segundo conteo» |
| Tope de cantidad | ICS:1202-1206, 1620-1626 | 1,000,000 sobre lo convertido | **CONSERVAR** | Etapa 9 «Captura: dígitos cambiados» |

### Etapa 5 · Cobertura y auditoría

| Pieza | Dónde | Qué hace hoy | Veredicto | Por qué |
|---|---|---|---|---|
| Cobertura del folio | ICS:2326-2329, 2391-2392 (`coverage_pct` = SKUs con `count_1` / SKUs) | Mide cobertura **por SKU**, no por ubicación | **RECONSTRUIR** | Etapa 5 «100 % de ubicaciones cerradas contra el mapa» y etapa 8 «Cobertura = ubicaciones cerradas / ubicaciones del mapa» |
| Avanzar de fase | ICS:4010-4087; ICC:225-237 | 409 con la lista de faltantes (tope 25); con `{forzar:true}` avanza y sólo deja `logger.warn` | **RECONSTRUIR** | Es el «avanzar igual a propósito» que salta la cobertura. **No pide motivo** (el body es sólo `{forzar}`, ICC:234), no deja rastro en la base, y no mira la cola de racks |
| «Faltan del catálogo» al cerrar rack | RQS:519-562 | Cuenta productos del catálogo del rack sin captura tuya; **no bloquea** | **MEJORAR** | Es el germen de la compuerta; hoy es informativo y por persona |
| Lista de «pasan a cero» | — | No existe | **FALTA** | Etapa 5 ⭐: todo producto de la foto sin captura (o capturado en 0) se recuenta por otro equipo |
| Lista de sobrantes | — (derivable de `expected_qty <= 0 AND final_qty > 0`) | No existe como pieza | **FALTA** | Etapa 5 «espejo de la anterior» |
| Muestra en dos sentidos / zona que falla se recuenta | — | No existe | **FALTA** | Etapa 5, NIA 501 A7 |
| Acta de cobertura (sin acta no se aplica el cero) | — | No existe estado ni tabla | **FALTA** | Etapa 5 «Terminada cuando … acta de cobertura firmada» |
| Bloqueos para reconciliar (definición única) | ICS:3196-3278, consumida por `reconcile` (ICS:3308) y `getProgress` (ICS:2380-2384) | Una sola lista de bloqueos, mostrada antes y aplicada después | **MEJORAR** | El patrón es el correcto para la compuerta nueva; las condiciones cambian (`sin_contar` deja de bloquear; entran cobertura de ubicaciones, pasan-a-cero recontados, sobrantes revisados, fuera de recorrido declarado, acta) |

### Etapa 6 · Conciliación

| Pieza | Dónde | Qué hace hoy | Veredicto | Por qué |
|---|---|---|---|---|
| `variance` = `final_qty − baseline` | ICS:1119-1122, 1963-1964, 2040-2041, 2130 | Baseline = `expected_qty` (foto de apertura) o `book_at_count` si no congelado | **MEJORAR** | La ecuación del plan es `conteo − foto del corte`. Con el cuadre a cero, un no-contado debe dar `0 − foto` (hoy no tiene `variance`) |
| Catálogo de causas del conteo | ICS:379-391 (`VARIANCE_REASONS`, 10 códigos, validado en ICS:2082-2085) | Lista cerrada, **opcional** al resolver | **MEJORAR** | Etapa 6 «Código de causa obligatorio de un catálogo cerrado». Faltan causas del plan: corte, producto parecido (reclasificación), mal ubicado (traspaso), unidad/costo, merma desconocida declarada |
| Segundo catálogo de causas | `inventory-investigation.service.ts:19` (`ROOT_CAUSES` = EC, ER, EA, DC, DP, TR, UB, MR, PNI) | Causa raíz de expedientes de Prevención | **RECONSTRUIR** (unificar) | ADR-056 / regla 16: dos catálogos de causa para la misma diferencia |
| Expedientes desde el folio | `inventory-investigation.service.ts:93-153` (`fromCount`) | Abre un expediente por renglón con varianza | **MEJORAR** | Etapa 6 «Investigación en 24 h». `unit_cost` cae a 0 si falta (`Number(it.unit_cost) \|\| 0`) |
| Resolución manual | ICS:2077-2145 | Supervisor fija `final_qty` sólo en `discrepancy`/`resolved`, con c1 (y c2 si ciego) | **MEJORAR** | Hoy rechaza un renglón no contado (ICS:2111-2115); con cuadre a cero el no-contado se resuelve **en 0** tras el recuento |
| Reclasificación de pares / traspaso por mal ubicado | — | No existe | **FALTA** | Etapa 6 pasos 3 y 4 |
| «Documento previo al corte que aparece después no mueve existencia» | — | No existe | **FALTA** | Etapa 6 ⛔ |
| Suma de causas = diferencia bruta | — | No existe | **FALTA** | Etapa 6 «Terminada cuando» |

### Etapa 7 · Ajuste y cierre

| Pieza | Dónde | Qué hace hoy | Veredicto | Por qué |
|---|---|---|---|---|
| `reconcile` | ICS:3280-3600 | Aplica en `commercial.stock`: congelado = **set absoluto** a `final_qty` (ICS:3500-3502); no congelado = delta relativo; escribe `commercial.stock_movements` | **RECONSTRUIR** | Etapa 7 «Ajuste contra la foto del corte, aplicado como diferencia» y «queda en el ERP». Escribe en una tabla muerta (KDT:267-270) y salta lo no contado (ICS:3420) |
| Escritor a Kepler (acta N-A-45 + entrada N-A-30 + salida N-D-30) | KSA:134-326, KDT:1-312, PORT:1-145 | Clona plantillas, calcula `contado − existencia de Kepler EN VIVO`, escribe en una transacción | **MEJORAR** (núcleo valioso, tres reglas a cambiar) | (a) **No está cableado**: `KeplerInventarioSinkAdapter` no aparece en `commercial-inventory.module.ts:1-52` ni en ningún otro archivo de origin/main; dice de sí mismo «NO SE HA EJERCIDO CONTRA KEPLER. Ni una vez» (KSA:55-57). (b) Existencia viva, no foto (KSA:169-172) → borra ventas posteriores al corte. (c) Piso 0 (KDT:276-279) → un negativo nunca se corrige. (d) Sólo recibe lo contado (PORT:82) → lo no contado conserva saldo en Kepler |
| Exportación del ajuste (archivo) | ICS:3760-3853 | Arma líneas `N-D-30`/`N-A-30` con la `variance` de la Suite; costo `COALESCE(..., 0)` (ICS:3794); unidad = `unit_sale` del catálogo (ICS:3807) | **RECONSTRUIR** o retirar | Etapa 7 ⛔ «Valuación con costo coherente … lo que no tenga costo coherente se declara». Hoy un costo ausente vale $0 y la unidad publicada no es la de la cantidad (la cantidad es nativa `qty_stock_units`) |
| Acuse de Kepler | ICS:3704-3738; `MIG/20260929130000_inventory_kepler_export_ack.js` | Una persona declara «ya se capturó» con folio | **MEJORAR** | Etapa 7 «acuse de Kepler». Con el sink cableado, el acuse debe ser la coordenada que devuelve el ERP, no una declaración |
| Valuación al reconciliar | ICS:3371-3402 (`analytics.v_erp_unit_cost.costo_unitario`), ICS:3549-3553 | Costo por (almacén, producto); NULL se declara (`items_sin_costo`) | **MEJORAR** | El resolvedor publica `veredicto` (`contradicho_por_factor`, `MIG/20261112165701_dat31_costo_kepler_de_la_ficha.js:79-87`) y `reconcile` **no lo mira**: un costo de caja sobre una cantidad en piezas entra igual (el caso [A1b] del plan). El adapter usa `kdik.c16` y se declara `costo_no_confirmado: true` (PORT:130-137) |
| Aprobación escalonada por monto | — | `RECONCILIAR` es una sola llave | **FALTA** | Etapa 7 «Aprobación escalonada; aprueba quien no contó; captura un tercero» |
| Ajuste aprobado inmutable / contraajuste ligado | ICS:2105-2108 (resolveItem rechaza `reconciled`), ICS:3296-3297 | Un reconciliado no se toca | **CONSERVAR** la inmutabilidad · **FALTA** el contraajuste | Etapa 7 «se corrige con un contraajuste ligado» |
| Tope diario y marca de la Suite en Kepler | KSA:44-48, 157-164; KDT:66-77 (`c24`) | 1 acta por servidor por día, marca `INV-` | **CONSERVAR** | Rastreabilidad del ajuste en el ERP |

### Etapa 8 · Indicadores (sólo lo que el backend ya da)

| Pieza | Dónde | Veredicto | Por qué |
|---|---|---|---|
| IRA sobre folios reconciliados | ICS:2186-2299 | **MEJORAR** | Exactitud por renglón y censo de lo no reconciliado ya existen; el costo cae a 0 en `cost` (ICS:2197) aunque cuenta `items_sin_costo`. Falta cobertura por ubicación, pasan-a-cero, % explicado |
| Cobertura del trimestral de Kepler | `inventory-variance.service.ts:539-607` | **CONSERVAR** como línea base | Mide «con existencia y sin contar» contra el acta de Kepler — es el dato 2 del plan |

---

## 2. Contradicciones directas con el cuadre a cero

1. **Lo no contado es un bloqueo, no un cero.** `bloqueosParaReconciliar` empuja `sin_contar` y `sin_valor_final` (ICS:3202-3207, 3249-3259); `reconcile` salta `final_qty == null` (ICS:3420); `resolveItem` rechaza fijar valor a un no-contado (ICS:2111-2115); el contrato a Kepler dice textual *«Lo que no se contó no se manda: un no-contado no es un cero»* (PORT:82). Hay **una spec que congela esa regla** (`inventory-count.no-contado-no-es-cero.spec.ts:64-101`, con prueba negativa) y otra para resolveItem (`inventory-count.resolver-item.spec.ts:57`).
2. **La siembra excluye negativos dos veces.** (a) La vista `analytics.v_erp_stock_on_hand` aplica `GREATEST(sum(k.c4 + k.c8 - k.c9), 0)` (MIG/20261201151248:76; igual en la pierna de rutas :58). (b) `openCount` filtra `qty_stock_units > 0 OR tiene ubicación` (ICS:979). (c) El sobrante dado de alta al escanear también aplana: `teorico = v > 0 ? v : 0` (ICS:1383). Resultado: un producto con −5 en Kepler y sin ubicación **no está en el folio**; con ubicación entra con teórico **0**. La spec `kepler-inventario-doctipo.spec.ts:193` congela el «piso en cero» del lado de Kepler.
3. **Existe un «avanzar igual a propósito» que salta cobertura**: `advancePass(..., {forzar:true})` (ICS:4060-4087, ICC:225-237). Sin motivo en el body, sin registro en la base (sólo `logger.warn`), y la cola de racks no participa. Hoy no afloja el dinero porque `reconcile` frena por `sin_valor_final`; **con cuadre a cero, al quitar ese freno, `forzar` se vuelve la puerta para poner en cero mercancía no recorrida.**
4. **Cómo se calculan `final_qty`/`variance`.** `final_qty` = c1 si no hay doble ciego; c1 si c1=c2; c3 si desempata (ICS:1950-1952, 2023-2037). `variance = final_qty − baseline`, con baseline = `expected_qty` (foto de apertura, sin negativos) o `book_at_count` (leído de `commercial.stock`, muerta) si el folio no está congelado (ICS:1119-1122, 1703-1720). El count-back por tolerancia usa `Math.abs(baseline) * umbral` (ICS:1968, 2044): con baseline 0 (negativos aplanados) **cualquier hallazgo es «fuera de tolerancia»** y con baseline negativo real cambiaría de signo — hay que revisarlo al meter negativos.
5. **Dónde escribe el ajuste.** `reconcile` escribe en `commercial.stock` + `commercial.stock_movements` (ICS:3520-3548) o en `inventory.warehouse_stock` (ICS:3447-3470). El propio código del sink dice que `commercial.stock` está **muerta por decisión** desde 2026-11-25 (KDT:267-270). A Kepler sólo sale (a) un JSON para capturar a mano (ICS:3760-3853) o (b) el sink `KSA`, **sin registrar en el módulo y sin llamador** (búsqueda en todo origin/main: sólo aparece en su archivo y en el puerto). O sea: **hoy un folio reconciliado no mueve el ERP.**
6. **El ajuste a Kepler se calcula contra la existencia viva, no contra la foto.** `diferencia = contado − existencia de Kepler leída al escribir` (KDT:260-279, KSA:169-199). El plan pide `conteo − foto` aplicado como diferencia (etapa 7) para no borrar lo vendido después del corte. Además el set absoluto de `reconcile` en folio congelado (ICS:3500-3502) tiene el mismo problema si la tienda vendió (el freeze no congela Kepler).
7. **Cobertura por SKU, no por ubicación.** `coverage_pct` (ICS:2391), `advancePass` (ICS:4036-4058) y `counterProgress` (ICS:2556-2585) cuentan renglones de producto. La cola trabaja a nivel **rack** (no ubicación/nivel) y excluye racks sin producto del folio (RQS:302-308); «terminé el rack» no exige nada (RQS:473-476, 535-536: «no bloquea»).
8. **Segregación de funciones, incompleta.** Bien: quien capturó o resolvió no reconcilia (ICS:3347-3363). Falta: custodio ≠ aprobador; aprobación por monto; quien **resuelve** (`SUPERVISAR`) puede ser el encargado de la sucursal; el guard de ceguera se esquiva quitándose del equipo (guard:125-138) y no protege folios sin contadores asignados; `superoot` pasa todo (guard:105).
9. **Valuación con costo incoherente.** `keplerAdjustmentExport`, `getProgress` e `iraMetrics` terminan el `COALESCE` del costo en `0` (ICS:3794, 2333, 2197); `reconcile` usa `costo_unitario` sin mirar el `veredicto` `contradicho_por_factor` del resolvedor; el adapter usa `kdik.c16` con 59.5 % de coincidencia contra el acta (KSA:175-179). El plan (etapa 7 ⛔, [A1b]) exige declarar lo que no tiene costo coherente con la unidad.

---

## 3. Endpoints que ESCRIBEN y su prueba contra base real

Prueba contra Postgres real en el repo = las `*.it.spec.ts` que el job de CI «Pruebas de integración (service real contra Postgres)» corre con `TP_IT_DB` local (`.github/workflows/ci.yml:1267-1290`, informativo). Los scripts `database/tests/test-newdb-*.js` **no llaman al service**: `test-newdb-inventory-count.js` «replica la SQL del InventoryCountService con Knex directo» (su cabecera, líneas 2-5); los demás (`count-cerrable`, `inventory-segregation`, `inventory-theoretical-source`) son de sólo lectura. `database/tests/http-inventory-count-test.js` es HTTP (necesita API levantada; fuera del CI según CLAUDE.md).

| Endpoint (todos bajo `/commercial/inventory/…`) | Service | ¿Ejercido contra base real con su payload? |
|---|---|---|
| `POST counts/open` | `openCount` ICS:795 | **NO** (sólo specs con doble: `inventory-count.ciclico.spec.ts`, `umbral-decidido.spec.ts`) |
| `POST counts/open-cycle` | `openCycleCount` ICS:1061 | **NO** |
| `POST counts/:id/count` | `submitCount` ICS:1185 | **NO** (specs con doble: `captura-por-rack.spec.ts`, `codigo-normalizado.spec.ts`) |
| `POST counts/:id/session/start` · `/finish` | ICS:3943, 3984 | **NO** |
| `POST counts/:id/advance-pass` | ICS:4010 | **NO** |
| `POST counts/:id/interruption` | ICS:3867 | **NO** |
| `POST counts/:id/assignments` | `setAssignments` ICS:3085 | **NO** |
| `POST counts/:id/compute` | `computeDiscrepancies` ICS:1998 | **NO** |
| `POST counts/:id/items/:itemId/resolve` | `resolveItem` ICS:2077 | **NO** (spec textual `resolver-item.spec.ts`) |
| `POST counts/:id/reconcile` ⛔ mueve existencia | `reconcile` ICS:3280 | **NO** (spec textual `no-contado-no-es-cero.spec.ts`; el smoke `test-newdb-inventory-count.js` replica SQL, no el service) |
| `POST counts/:id/cancel` | `cancel` ICS:3637 | **NO** (spec de la regla pura `cancelar.spec.ts`) |
| `POST counts/:id/kepler-export/ack` | ICS:3704 | **NO** |
| `POST counts/:id/rack/next` · `/finish` · `/join` · `/release` | RQS:370, 478, 603, 686 | **SÍ** — `inventory-rack-queue.it.spec.ts` (carrera, orden, 2.ª vuelta, liberar, negativas rotas a propósito) |
| `POST counts/:id/generate-teams` · `aisle-teams` | `inventory-team.service.ts:115,157` | **NO** — y ver riesgo 6 |
| `POST investigations`, `/from-count`, `/from-kepler`, `/:id/classify`, `/:id/resolve`, `/:id/monitoring` | `inventory-investigation.service.ts` | **NO VERIFICADO** (no se encontró `.it.spec` para ellas) |
| Escritura a Kepler (`KSA.entregar`) | KSA:134 | **NO**, y no es endpoint: no está cableado. El propio archivo lo declara nunca ejercido (KSA:55-57) |

Otros escritores del mismo módulo, fuera del ICR pero que tocan existencia: `POST adjust`/`movements` (`commercial-inventory.controller.ts:106,116`), `bins`, `put-away`, `move-lot` (`bin-location.controller.ts:46-106`), `aisles` (`warehouse-aisles.controller.ts`), `stock-snapshot/run`. **NO VERIFICADO** si tienen `.it.spec`.

⇒ Por la regla 13 del repo, **ningún endpoint del flujo de conteo que escribe está probado**, salvo la cola de racks.

---

## 4. Riesgos al cambiar la regla «no-contado = 0»

1. **Borrar mercancía real.** Al quitar `sin_contar`/`sin_valor_final` y el `continue` de ICS:3420, todo SKU sembrado sin captura pasa a 0. Con la siembra actual (por SKU, racks sin catálogo excluidos, `forzar` sin motivo) **no hay compuerta que lo impida**. La compuerta de cobertura tiene que existir **antes** de tocar el bucle — y en el mismo commit desactivar o rediseñar `forzar`.
2. **Specs que se ponen rojas a propósito** (son candados de la regla vieja y hay que reescribirlos, no borrarlos): `inventory-count.no-contado-no-es-cero.spec.ts` (incluye su prueba negativa), `inventory-count.resolver-item.spec.ts:57`, `kepler-inventario-doctipo.spec.ts:193` (piso en cero), `database/tests/test-newdb-inventory-count.js` paso 5 «coverage guard» y `test-newdb-count-cerrable.js` (afirma que la consumen dos lugares). **NO VERIFICADO** si el frontend lee el código `sin_contar` del arreglo `bloqueos` para pintar mensajes.
3. **Meter negativos rompe supuestos aritméticos.** El count-back usa `Math.abs(baseline)` (ICS:1968, 2044); el CHECK `quantity >= reserved_quantity` de `commercial.stock` (citado ICS:3506-3507) y `inventory.warehouse_stock` (ICS:3434-3446); la vista del teórico y `SQL_EXISTENCIA_KEPLER` aplanan a 0; `expected_qty` es `decimal NOT NULL default 0` (`MIG/20260613100000…`, col. 86) — admite negativos, pero cambiar la vista (`v_erp_stock_on_hand`) **cambia números en todas las pantallas que la leen** (existencia, pedido, BI): regla 15, antes/después obligatorio. Mejor una vista/columna nueva para la foto del corte que tocar la compartida.
4. **El teórico mismo puede estar mal**: la fórmula `c4 + c8 − c9` de `kdil` no cuenta traspasos en CEDIS (MIG/20261201151248:15-35, «5.58 millones de unidades fantasma»). **NO VERIFICADO** si las tiendas tienen el mismo hueco en traspasos de salida; si lo tienen, el cuadre a cero generaría salidas falsas por la diferencia.
5. **El ajuste se aplicaría dos veces o en el lugar equivocado.** Si se cablea el sink y se mantiene `reconcile` escribiendo en `commercial.stock`, hay dos libros ajustados con reglas distintas (viva vs. foto). El sink **no es idempotente** (KSA:87-89, PORT:46-49): la segunda corrida escribe la diferencia contraria. Falta guardar la coordenada de Kepler en el folio antes de habilitar el botón.
6. **Asignación por pasillo apunta al catálogo muerto.** `inventory-team.service.ts:137` valida contra `commercial.warehouse_aisles` e inserta en `inventory_count_assignments` (:157), cuya llave `aisle_id` ahora referencia `commercial.warehouse_bins` (`MIG/20261130122553`, arreglo `LLAVES`). **Probable 500 por FK** al usar equipos por pasillo (**NO VERIFICADO** contra base). Igual `openCount` copia `commercial.stock.aisle_id` a `inventory_count_items.aisle_id` (ICS:995-997), que ahora también apunta a `warehouse_bins` (**NO VERIFICADO** si `commercial.stock.aisle_id` tiene valores no nulos).
7. **Ceguera vs. listas de recuento.** Las listas de «pasan a cero» y sobrantes **revelan el teórico** (quién tenía saldo). Tienen que quedar detrás de `SUPERVISAR` y del `NoContadorDelFolioGuard`, y el equipo de recuento no puede ser el de la 1.ª vuelta de esa ubicación — la regla ya existe en RQS:399-424, hay que extenderla al recuento.
8. **Folios cíclicos comparten el código.** `openCycleCount` (ICS:1061-1097) y el scheduler (`cycle-count-scheduler.service.ts`) usan el mismo `reconcile`. En un cíclico, «no contado = 0» **no aplica** (el folio es un subconjunto). La regla nueva tiene que depender del tipo/ritmo (`type='full'` + `ritmo='trimestral'`), no ser global.
