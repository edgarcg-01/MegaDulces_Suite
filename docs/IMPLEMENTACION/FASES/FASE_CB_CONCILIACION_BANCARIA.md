# FASE CB — Conciliación bancaria (interfaz que reemplaza el Excel)

> **Estado:** 🔨 EN CURSO — CB.0 ✅ 2026-07-22 · **ADR:** ADR-033 (aceptado)
> **Tesis:** el workbook Excel manual de bancos ("CUENTAS LUIS FRANCISCO") → interfaz en el proyecto Finanzas: subir estado de cuenta → clasificar con catálogo limpio → conciliar contra Kepler → bandeja de diferencias. Motor decide / humano clasifica / LLM fuera del cuadre (ADR-016/028).
> **Pedido de Edgar:** "mudaremos de .xlsx a hacer todo desde una interfaz. pero primero es entender y luego hacer."

---

## 0. Qué entendimos del Excel (validado 2026-07-22)

Fuente: `01 ENERO 2026.xlsx` (+ `.csv` de 1 hoja + `.zip` con las 22 hojas en HTML). Es el **lado banco** del dinero, a nivel estado de cuenta.

- **22 hojas:** 19 cuentas de banco + `CAJA GENERAL` + `FACTORAJE` + `TOTAL MOV` + `CONCENTRADO`.
- **Bancos:** Santander ×4 (2169/1604/1621/5565), BBVA ×6 (5712/6586/4176/4885/6721/2182), Banorte/BTE ×3 (3041/7744/7133), BanBajío/BB ×4 (3660/4166/854/506), Banamex ×1 (1463).
- **Volumen:** ~4,865 movimientos/mes clasificados a mano.
- **Columnas por línea:** `FECHA · M (tipo) · S (sucursal/plaza) · C (cuenta) · PROVEEDOR (concepto) · RETIRO · DEPOSITO · SALDO`.

**Totales enero 2026 (mi parse == CONCENTRADO, al peso):**

| Concepto | Enero 2026 |
|---|---:|
| INGRESOS (depósitos) | $52,949,859 |
| COMPRAS (pago proveedor) | $43,534,807 |
| GASTOS | $6,584,511 |
| Traspasos TI=TE (neto 0) | $25,400,000 |
| Saldo inicial → final | $471,345 → $922,400 |

**Taxonomía `M` (tipo de flujo):** `I` ingreso · `G` gasto · `C` compra · `TE`/`TI` traspaso · `CF` compra c/factoraje · `PF` pago factoraje · `DS` dev SPEI · `ID` ingreso por devolución · (`i` typo de I).

**Códigos `C` del Excel están SOBRECARGADOS** (por eso rediseñamos, no migramos tal cual):
- `102` = depósito/cobranza. `510` = compra mercancía (Rosa/Mondelez/Ferrero). `147` = IVA.
- `612` = **cajón de sastre**: SUA/IMSS $1.05M + comisión bancaria $99k + pago capital + arrendamiento + traslado valores.
- `613` = caja de ahorro + compra vehículo (Automotores Flosol→activo fijo) + pagos a personas.
- `610` = **NÓMINA** (Nómina 01/04/05).
- Basura de captura: `(vacío)` $1.6M, `/` $1.5M, `50`, `i`, `501`, `621`, `631`.

## 1. Relación con Kepler (la piedra Rosetta)

El workbook es el **detalle por banco que Kepler colapsa en el código único `102`** (17 bancos comparten `102`; el banco real vive en `c7` texto libre — ver [`../KEPLER_CONTABILIDAD_MODELO.md`](../KEPLER_CONTABILIDAD_MODELO.md) §Familia 1).

- Hoja `BNMX 1463` = subcuenta Kepler cuyo nombre en `kdco` es literalmente **"BANAMEX 1463"** (código `102`).
- Hoja `FACTORAJE` = Kepler `210`. Hoja `CAJA GENERAL` = subcuentas caja chica de Kepler (`102-0030/0040/0042`), **no** el 102 bancario.
- **Signo invertido:** banco `DEPÓSITO` ↔ Kepler `102` **cargo**; banco `RETIRO` ↔ Kepler `102` **abono**.
- Sanity check: Kepler `102` enero cargos $40.8M vs ingresos bancarios workbook (~$52.95M − caja) ≈ $43.7M → mismo orden, gap explicable por caja/timing/factoraje. **Conciliación viable.**

**Crosswalk código Excel → cuenta Kepler** (implementado como catálogo `finance.movement_categories`):

| Excel `C`/`M` | Categoría limpia | Kepler |
|---|---|---|
| I / 102 | `cobranza` | `102`↔`115` (UA0501) |
| C / 510, 501 | `compra_mercancia` | `511` + `201`/`102` (XD2601) |
| CF | `compra_factoraje` | `201`/`210` |
| PF | `pago_factoraje` | `210` |
| 610 | `nomina` | `601` |
| 612·SUA | `imss_sua` | `762` |
| 612·COMISION | `comision_bancaria` | `611-003` |
| 147 | `iva_acreditable` | `122` |
| 612·capital | `pago_credito` | `210`/`103` |
| 613, 621, 631 | `caja_ahorro` / `gasto_admin` / `pension` / `renta` / `traslado_valores` | `608`/`603`/`602`/`601` |
| TE/TI, `-` | `traspaso_entre_cuentas` | inter-`102`/`103` (neto 0) |
| DS/ID | `devolucion_spei` / `ingreso_devolucion` | reverso |
| (vacío)/`/` | `sin_clasificar` | — (bandeja UI) |

## 2. Schema (`finance.bank_*`) — CB.0 ✅

Migración [`20260722130000_finance_bank_reconciliation.js`](../../../database/migrations-newdb/20260722130000_finance_bank_reconciliation.js). RLS forzado + grants `app_runtime` + seed. Aplicada a **local (Batch 197)**; pendiente Railway.

| Tabla | Propósito | Clave |
|---|---|---|
| `finance.bank_accounts` | 19 bancos + caja + factoraje como entidad | `(tenant, bank, account_label)`. Seed: 20 cuentas |
| `finance.movement_categories` | catálogo limpio alineado a Kepler | `(tenant, code)`. Seed: 18 categorías |
| `finance.bank_statements` | estado de cuenta por (cuenta × periodo): saldos + totales | `(tenant, bank_account_id, period)` |
| `finance.bank_movements` | una fila por línea del estado de cuenta | UPSERT por `(tenant, client_uuid)` |
| `finance.bank_recon_matches` | cruce movimiento banco ↔ posting Kepler | `(tenant, bank_movement_id, kepler_doc_tipo, kepler_doc_folio)` |

## 3. Plan por fases

| Sprint | Alcance | Estado |
|---|---|---|
| **CB.0** | ADR-033 + schema `finance.bank_*` + seed catálogo/cuentas | ✅ 2026-07-22 (local) |
| **CB.1** | Importer `import-bank-statement.js` (exceljs): XLSX → `bank_statements`+`bank_movements`, traduce código Excel→categoría (regex de concepto para 612/613), valida totales vs CONCENTRADO, UPSERT por `client_uuid` | ✅ 2026-07-22 (local) |
| **CB.1b** | Backfill histórico: correr el importer para **feb–jul 2026** (un workbook por mes) → histórico completo en `finance.bank_*`. Insumo: los XLSX mensuales (Edgar). | ⬜ (falta insumos) |
| **CB.2** | Backend `libs/finance` módulo `finance-bank`: endpoints `GET /finance/bank/{accounts,categories,periods,statements,concentrado,movements}` + `PATCH /movements/:id/category`. Read=`FINANCE_EXPENSES_VER`, reclasificar=`FINANCE_FINDINGS_GESTIONAR`. Build api verde + queries verificadas vs local. **Upload web + reconcile → CB.2.1/CB.4.** | ✅ 2026-07-22 |
| **CB.2.1** | Upload web: `POST /finance/bank/import` (base64, exceljs server-side, misma clasificación que CB.1) + botón "Subir estado de cuenta" en `/finanzas/bancos` (deriva periodo del nombre, UPSERT). Body limit 25mb en la ruta. Build api+view verde; path exceljs-buffer + knex `onConflict().merge()` verificado idempotente. → **habilita backfill y go-forward sin CLI.** | ✅ 2026-07-22 |
| **CB.3** | Frontend `/finanzas/bancos` (Operations, PrimeNG, dark-first): tablero CONCENTRADO (pivote cuenta×grupo + MetricStrip KPIs) · grid de movimientos con **reclasificación inline optimista** (select por fila, resalta sin_clasificar) · lista de cuentas. Tab "Bancos" + ruta `permissionGuard(FINANCE_EXPENSES_VER)`. Build view verde. **Validación visual manual pendiente.** | ✅ 2026-07-22 |
| **CB.5** | Afinar clasificación: +3 categorías (`compra_tarjeta`→608, `servicios`→603, `impuestos`→761, mig `20260722140000`) + reglas de concepto para 612/613 (DISPOSICION POR POS, DOMICILIACION/CFE, SAT, RENTA TPV). classify() idéntico en CLI+service. **sin_clasificar 11.0%→1.9%** (534→94) en enero. | ✅ 2026-07-22 |
| **CB.4** | Conciliación banco↔Kepler (control-total): `GET /finance/bank/reconciliation` + vista "Conciliación". **Caja:** depósitos/retiros banco (excl. traspasos) vs `102` cargos/abonos. **P&L:** gasto del banco por categoría vs cargos del mayor Kepler (lee `analytics.ledger_monthly`). Deltas con tolerancia ±$1k. Verificado local (detectó IMSS 762→601, timing 511). Build api+view verde. | ✅ 2026-07-22 (control-total) |
| **CB.4.1** | Matching por-transacción: feed `analytics.bank_postings` (postings 102 Kepler, `import-bank-postings.js`, PK client_uuid, CEDIS) + `runMatch()` (retiros banco ↔ abonos 102 por monto exacto + fecha ±7d, greedy) → `finance.bank_recon_matches` + `recon_status`. Endpoint `POST /finance/bank/match` + botón "Correr matching" + columna concil. en Movimientos. Enero: **402/1932 casados (21% conteo / 60% monto = $31.7M)** — casan los pagos grandes a proveedor; comisiones/nómina/tarjeta quedan sin casar (Kepler los agrupa). Feed en nightly+finance. Build api+view verde. | ✅ 2026-07-22 |
| **CB.4.2** | Diferencias: `GET /finance/bank/differences` + 2 listas en la vista Conciliación (retiros banco sin casar / pagos Kepler sin casar, rankeados por monto). Verificado E2E local. Reveló que el top sin-casar de ambos lados es el MISMO pago ($1.03M Rosa) que el matcher no pareó por gap de fecha → señal accionable. Build api+view verde. | ✅ 2026-07-22 |
| **CB.9** | **Rediseño a "la tabla que cuadra" + pestaña ¿Cuadra?** (pedido de Edgar: interfaz simple/entendible). La vista **default** pasa a **Movimientos** (tabla de todos los ingresos/egresos) con un **banner de cuadre** arriba (Ingresos · Egresos · Neto · Movimientos + veredicto ✓/✗ con link «Ver por qué»). Nueva pestaña **¿Cuadra?** = agregador `diagnostico(period)` + `GET /finance/bank/diagnostico`: lista accionable de descuadres ordenada por impacto, cada ítem con **qué es + monto + qué falta hacer** (sin_clasificar, saldo no cierra por cuenta, cuenta sin cargar tipo CAJA GENERAL, traspasos TI=TE, diferencias vs Kepler). Reúsa `balances`+`reconciliation`+conteos (sin data nueva). Segmento reordenado: Movimientos · ¿Cuadra? (con badge de conteo) · Concentrado · Conciliación Kepler · Cuentas · Admin. **Fix incluido:** `concentrado()` fallaba en prod (42803 GROUP BY binding vs literal) → agrupa por `mc.group_key`. Verificado en vivo contra Railway: 18/19 cuentas cuadran, diagnóstico = 3 ítems (1 saldo + 94 sin clasificar $1.46M + CAJA CG). Builds verdes. Operations surface (quiet-luxury, tokens, dark-first, tabular-nums). | ✅ 2026-07-22 (local) |
| **CB.8** | **Cuadre de saldos + 2º pase del matcher.** Sin migración (`opening_balance` ya existía en CB.0): el import (web+CLI) ahora **deriva el saldo inicial** de la 1ª fila con SALDO (`opening = saldo − neto`). `balances(period)` + `GET /finance/bank/balances` + card **"Cuadre de saldos"** en Conciliación: por cuenta `inicial + depósitos − retiros == final` (Δ, badge) + check **TI=TE** (traspasos internos netean). Hallazgo `banco_saldo_no_cuadra` (error_captura) por cuenta descuadrada. **2º pase del matcher**: retiros ≥$10k aún sin casar → monto exacto **sin tope de fecha** (confianza 0.5, `matched_by='motor-2p'`). Smoke local (rollback, opening derivado de `running_balance`): 19 cuentas → **6 cuadran / 13 descuadran** (señal real: no foot-ean); 2º pase rescató **solo 1** match y el **$1.03M sigue sin casar** → corrige la hipótesis previa: los grandes sin casar son **descuadre de MONTO** (centavos banco≠Kepler), no gap de fecha. **Próximo lever: tolerancia de monto (±$X) + fuzzy-name** (diferido). Builds verdes. | ✅ 2026-07-22 (local) |
| **CB.7** | **Diferencias → bandeja de hallazgos de Maat.** `syncFindings(period)` empuja las diferencias de conciliación a `finance.findings` vía el port `FINANCE_FINDINGS_SINK_PORT` (`@Optional`, best-effort, mismo patrón que el bridge de `libs/fiscal`). 3 reglas deterministas: `banco_retiro_sin_kepler` (riesgo, retiro ≥$50k sin casar; crítico ≥$500k), `banco_sin_clasificar` (error_captura, agregado del periodo), `banco_pnl_descuadre` (riesgo, categoría vs mayor Kepler \|Δ\|≥$10k). Dedup estable → re-sync actualiza, no duplica. Auto-push best-effort al final de `runMatch`; botón "Enviar a Hallazgos" en la vista Conciliación. `POST /finance/bank/findings/sync`. Aparecen en `/finanzas/hallazgos` con triage + feedback L2 que ya existía. Smoke E2E transaccional: 188 retiros materiales → 188 findings, FK `rule_registry` OK, idempotente. Builds verdes. | ✅ 2026-07-22 (local) |
| **CB.6** | **Admin + reglas de clasificación en DB.** Migración `20260722160000` (`finance.bank_classify_rules`, RLS, 26 reglas seed que **reproducen exacto** el `classify()` de CB.1+CB.5) + `20260722160500` (`bank_movements.classified_by` rule/manual). Motor `classifyWith(compiled, M, C, concept)` lee reglas de DB en `importWorkbook` **y** en el CLI (mata la duplicación: la fuente de verdad es la tabla). Backend CRUD: `POST/PATCH /accounts`, `POST/PATCH /categories`, `GET/POST/PATCH/DELETE /rules`, `POST /reclassify` (re-aplica reglas respetando `classified_by='manual'`; re-import ya no pisa la categoría). Frontend: vista **Admin** con 3 sub-tabs (reglas / categorías / cuentas) editables inline + alta + botón "Reclasificar movimientos". Write=`FINANCE_FINDINGS_GESTIONAR`. Smoke: **0 divergencias motor-DB vs stored en 4,865 movs** (migración neutral); reclassify idempotente + manual intacto (test transaccional c/rollback). Builds api+view verdes. | ✅ 2026-07-22 (local) |

| **CB.23** | **Sync del workbook maestro (Google Sheet vía export público).** El Excel maestro del mes en curso es un Google Sheet compartido "cualquiera con el enlace" → `SheetSyncService` baja el `.xlsx` de `/export?format=xlsx` (sin cuenta de servicio ni webhook) y lo procesa con el **mismo parser** del upload web (`importFromBuffer`, refactor de `importWorkbook`). Compara sha1 vs `last_hash` (no reprocesa sin cambios). **Disparo:** `@Cron('0 */3 * * * *', TZ MX)` guardeado por `SHEET_SYNC_ENABLED=true` + `config.active`, y botón "Sincronizar del Sheet" en el header. Mig `20260812120000`: `bank_movements.sync_source` ('upload'\|'sheet') + `deleted_at` (soft-delete) + `finance.sheet_sync_config` (RLS, seed MEGA active=false). **Barrido soft-delete:** cada pull marca `deleted_at` las filas 'sheet' del periodo×cuentas que ya no vinieron (updated_at < t0); UPSERT revive las que reaparecen; NUNCA toca filas 'upload'. `deleted_at IS NULL` agregado a las **19 lecturas** de `bank_movements`. **Endpoints:** `GET/PATCH /sheet-sync/config`, `POST /sheet-sync/run`. **4 fixes del parser** (verificados vs el workbook real de agosto, 2,393 movs): (1) alias Santander `SNTDR`→`STDR` (las 4 cuentas casaban vacío); (2) CAJA GENERAL sin header FECHA (fecha en col antes de M); (3) skip-list `MOVIMIENTOS GENERAL`/`RESUMEN DE SALDOS`/`POR IDENTIFICAR`; (4) fecha en **mes-español** `"05/Ago./2026"` (Banorte) — el parser viejo la tiraba silenciosamente (~82 movs, incl. $345k/$415k) + guard año 2000–2100. Builds api+view verdes. | 🔨 2026-08-12 (local) |
| **CB.24** | **Cuadre 3 vías (Workbook ↔ Kepler 102 ↔ ContPAQi).** `GET /finance/bank/three-way` + vista "Cuadre 3 vías". **Nivel 1 (control-total):** 2 filas Ingresos/Egresos × 3 fuentes + deltas por par (W–K/W–C/K–C) + semáforo ±$1k — aquí "cuadran las 3". **Nivel 2 (por cuenta):** Workbook ↔ ContPAQi (el 102 de Kepler **no se desglosa por banco** → Kepler solo en el control-total; nota explícita). Compone `contpaqiCompare` (Workbook+ContPAQi, universo kind='bank') + total del 102 de `bank_postings` (C=ingreso/A=egreso). Answer-first (veredicto arriba). Builds verdes. | 🔨 2026-08-12 (local) |
| **CB.44** | **El conciliador de tesorería cruza el borde de mes.** Sale de un caso real (suc. 01, cliente `C1011`): factura `U-D-8` 0000319 del **21-jul** por **$1,653.00**, **pagada el 24-jul**, y capturada como cobro `U-A-7` 0000213 el **12-AGO a las 16:52** — junto con otros cinco del mismo cliente (**$20,565.85**, teclados entre 16:50 y 16:54). El banco lo tiene en **julio** y Kepler en **agosto**. `runMatchTreasury` cortaba los **DOS** lados al mes calendario (`st.period` del banco y `fecha_valor` de Kepler), así que los pases que anunciaban «±10d» y «sin tope de fecha» **no podían salir del periodo**: el depósito no tenía candidato POSIBLE y el mismo dinero se reportaba como faltante **de los dos lados**. **Pool de Kepler abierto a mes ±45d** con guarda anti doble-cobro entre periodos (el `used` vive en UNA corrida y el borrado de matches es por `bank_movement_id`); **los pases 1-4 siguen viendo sólo el mes** (cero regresión). **Pase 5 (lote):** Kepler YA trae el lote armado (mismo pagador + cuenta + fecha) — se suma el grupo en vez de reconstruirlo con suma de subconjuntos, que se topaba en **5 sumandos** (el lote tenía 6, el **único** de 6+ en todo 2026) y recortaba a los **30 candidatos más GRANDES**, dejando fuera justo los renglones chicos (el $1,653 ranqueaba **~136 de 147**). **Pase 6:** 1:1 exacto fuera del mes, sin piso de importe. **Declaración ADR-056 `fecha_no_confiable`** por **(cuenta × doctype)**: donde `fecha_valor == fecha_captura` conciliar por fecha es imposible **por diseño** y hay que DECIRLO, no reportar los cobros como «no existe en el banco». Medido: la **suc. 00 retrofecha** (`c9≠c68` en ~92%, lag 2-5 días) y la **01 no lo hace nunca** (`6721 × U-A-7` al **95%**, $2.8M en la ventana). ⚠️ El grano es cuenta × doctype, **no** cuenta: agregado da 27% y **parece sano**. Smoke `test-newdb-bank-crossmonth-match.js` **23/23** (en la regresión): carga el `.ts` **REAL** vía ts-node, lado Kepler desde el ODS local, lado banco sintético, todo en trx con rollback; **3 negativas** (importe inventado, depósito a 7 meses, `U-A-5` de la misma cuenta que sí retrofecha) y una de **REGRESIÓN** que atrapó un bug propio de esta entrega: `pg` devuelve `date` como **Date** y `String(d).slice(0,10)` da **"Tue Sep 01"** → el filtro «dentro del periodo» daba **siempre falso** y mataba los pases 1-4 enteros — el caso cruzado seguía verde y lo tapaba. ⚠️ **La causa RAÍZ es de captura, no de código**: en la suc. 01 `fecha valor` = `fecha captura` = el día que se tecleó (9-15 días distintos al mes para 196-211 cobros). ~~Mientras no se retrofeche, ningún motor puede conciliar por fecha: **$6,858,008.40** de cobranza 2026.~~ ⛔ **ESTA ÚLTIMA FRASE ESTÁ REFUTADA — ver CB.48 (2026-09-24).** La fecha real SÍ se captura: vive en el **complemento de pago SAT** (`kepler_ods.kdfe33pagm1.c7`), y el motor estaba leyendo `fecha_valor`, que es el día del tecleo. El monto es el mismo al peso porque son exactamente esos cobros los que tienen complemento. Lo demás de esta fila sigue en pie; lo que se cae es la conclusión de que hacía falta cambiar la práctica de captura. ⚠️ Se deja tachado y no borrado a propósito: una conclusión medida que resultó falsa enseña más que su ausencia — el error fue dar por inexistente un dato sin haber buscado dónde más podía estar. | ✅ 2026-09-21 (local, commit `789e700a`) · ⛔ conclusión refutada 2026-09-24 |
| **CB.46** | **El tablero medía TRES cosas hacia el lado verde, y las tres se midieron antes de tocarlas.** (1) **El chip «Conciliado» decía siempre «sin correr».** `matchResult` es un signal que sólo llena el POST de la sesión y que se resetea al cambiar de periodo: nunca se hidrataba de la DB. Ago-2026 tiene **1,467 movimientos casados en prod** y la pantalla abría diciendo «sin correr» — o sea invitando a re-disparar una escritura innecesaria. `diagnostico` ahora devuelve `recon_estado` (mismo par que `runMatch`: monto casado / monto de retiros) y **declara `stale`**: medido, **los 9 periodos se re-importaron DESPUÉS de su último match** (el último fue el **18-ago**; sep se importó el 23-sep), así que el % describe un universo que ya cambió y los movimientos nuevos entran como `pending` sin que nadie vuelva a conciliar. Ago pasa de «sin correr» a **«63% · desactualizado»**. (2) **El chip «Clasificado» inflaba 5-13 pp todos los meses.** El numerador descontaba el sin-clasificar del **Concentrado**, que excluye `kind='cash'` a propósito, contra un denominador que **sí** incluye la caja: mayo decía **99%** y el real era **86%**, y el Cierre listaba los 662 reales dos centímetros más abajo. Ahora los dos lados salen de `diagnostico`. Además el `?? 100` que apagaba el aviso cuando no había dato pasa a avisar: *no medido* no es *todo bien* (ADR-056). (3) **La pantalla tenía DOS universos.** Concentrado/Cuadre/Cierre/Conciliación filtran por `st.period`; `ingresos-control` y `egresos-control` filtraban por `movement_date`. Medido: **84 movimientos** tienen la fecha fuera del periodo de su propio estado de cuenta, y en **ago-2026** eso dejaba **$722,950 de depósitos y $706,842 de retiros** fuera de la bandeja de control **sin declararlo** — su veredicto salía verde por omisión. Los dos controles pasan a `st.period` (**$2,264,247 recuperados en 6 periodos**, sin regresión de latencia: 185 ms vs 194 ms, 389 páginas). **Causa raíz cerrada:** `excelDate()` aceptaba cualquier año de 4 dígitos y nunca lo contrastaba contra `--period`; ahora hay compuerta con **ROLLBACK** (el import ya corría en transacción, así que el rechazo es todo-o-nada) y escape `--allow-fecha-fuera`. ⚠️ **La medición corrigió dos veces mi propia lectura**: los 84 **no** son todos typos — **61 son legítimos** (cierre que el banco liquida en el corte siguiente), así que el umbral es **±1 mes**, no «distinto del periodo»; y la primera aserción del candado («todos son el último día del mes») la **refutó la población completa** (13 caen en el último día **hábil** — 30-may-2026 fue sábado). ⚠️ **Queda ABIERTO y declarado, no tapado:** 14 movimientos de **CAJA GENERAL** ($43,285) fechados el **19-ago** dentro del corte de sep-2026 y **con el concepto en NULL** — no son desfase de corte ni typo de año; es captura suelta y hay que preguntarle a quien la hace. Lo que no se pudo casar por fecha rota va a un bucket **`fecha_invalida`** propio, fuera de `explicado` y de `sin_explicar`: acusar al ERP de un hueco que no existe enseña a ignorar la bandeja. Incluye el **reorden de buckets de CB.43**: `traspaso` se resuelve **antes** que `pago_erp` — el consumo es greedy y el pago casa sólo por monto+fecha (Kepler no dice de qué banco salió), así que un traspaso coincidente se etiquetaba como pago **y además quemaba** ese pago, dejando sin respaldo al retiro real. Candado `test-newdb-bank-date-gate.js` **10/10** en la regresión: ejerce la función **REAL** del importer (una copia de la regla en el test se pone verde sola), con **4 negativas** (los 2 typos que ya entraron a prod, el año -1, y las dos fronteras: +1 mes no pasa porque el desfase de corte sólo va hacia atrás, -2 tampoco) y **tercer estado NO MEDIDO** donde no hay filas con qué comprobarse. Builds api+view verdes. | 🔨 2026-09-24 (local) |
| **CB.47** | **El traspaso interno se reportaba como «depósito sin origen».** Reporte de Edgar: *«traspasos internos no se consideran y eso hace que desconcilie el sistema»*. Medido y confirmado. `egresosControl` tenía bucket `traspaso`; **`ingresosControl` —el que lleva meses en prod— no**: sus buckets eran tesorería / cobranza / caja / sin_explicar, así que todo depósito entre cuentas propias caía en «sin explicar» salvo que Kepler lo trajera por casualidad. **Medido en prod:** abr-2026 = **59% del sin explicar ($17,879,000 de $30,545,811)**; ago-2026 = 7%; volumen total **$216,097,722 en 9 meses**. La diferencia entre meses **no es ruido**: depende de si la cuenta ORIGEN tiene su estado de cuenta cargado. Ahora `ingresosControl` empareja contra el **retiro espejo en OTRA cuenta nuestra** (±$1, ±3d) y estrena `via_traspaso` + `via_factoraje`; `egresosControl` gana el mismo trato para `TI`/`TE` (antes sólo miraba `group_key`). **Lo que NO tiene espejo va a `traspaso_sin_contraparte`, no a «sin explicar»** — la acción es *«carga el estado de cuenta que falta»*, no *«investiga este depósito»*, y meterlo en `explicado` sería dibujar: ninguno de los dos, se DECLARA (ADR-056). ⚠️ **La causa dominante es de COBERTURA, no de captura:** mar y may no tienen cargadas 5 cuentas (**1604, 1621, 2169, 4885, 5565**), y la **1604 no tiene un solo movimiento en mar/abr/may** pese a tener statement en abril. Los TI/TE no netean en **7 de 9 meses** (peor abr: 146 TI contra 104 TE, Δ **$8,727,000**; mar Δ $4,503,000). Ene y feb netean exacto. **Código muerto retirado en `reconciliation()`:** había un `EXCLUDE = {traspaso, factoraje}` que sumaba `bankIn/bankOut` sin ellos y treinta líneas después los **pisaba** con los totales del estado de cuenta, que sí los traen — con un comentario que afirmaba lo contrario de lo que el método hacía. Y queda escrita la razón de fondo, medida: **el lado Kepler TAMBIÉN trae los traspasos**, así que quitarlos de un solo lado desbalancea (excluirlos sólo del banco mueve el Δ de ene de **+$5.4M a −$20.0M** y el de mar de **−$2.2M a −$32.3M**). No había que excluirlos: había que **emparejarlos**. **El hallazgo del Cierre ahora es accionable:** decía «falta el otro lado de un traspaso» sin decir cuál — inservible cuando son 42 patas entre 5,221 movimientos; ahora lista los huérfanos mayores y **nombra la cuenta cuyo estado de cuenta falta**. Frontend: celda «Entre cuentas propias» (rotulada *no es ingreso*), segmento propio en la barra, columna en el desglose por cuenta —sin ella las columnas no sumaban el total de la fila y el faltante parecía un hueco— y un bloque **«no se pudo medir»** en rayado con su acción. Candado extendido a **14/14** con 2 negativas del emparejamiento (el espejo exige OTRA cuenta; un importe desplazado $999,777.13 no casa). Builds api+view verdes. | 🔨 2026-09-24 (local) |
| **CB.48** | **⭐ El complemento de pago SAT tenía la fecha real todo este tiempo — y REFUTA la conclusión de CB.44.** Disparado por una captura de pantalla de Kepler (doc `UA0701-0000214`, suc PH): la ventana «Recepción de pagos SAT» muestra **Fecha de pago 31/07/2026 16:52** mientras la póliza está fechada **12/08/2026**. Vive en `kepler_ods.kdfe33pagm1` y **nadie lo estaba leyendo**. **Lo que se cae:** CB.44 concluyó que *«la causa RAÍZ es de captura, no de código… mientras no se retrofeche, ningún motor puede conciliar por fecha: $6,858,008.40 de cobranza 2026»*. **Sí se retrofecha** — en `c7` del complemento, no en `fecha_valor`. El motor leía el campo equivocado, y el monto declarado irreconciliable **coincide al peso** con los cobros de la suc 01 que TIENEN complemento ($6,858,008). No hace falta cambiar cómo captura la gente. **Decode verificado contra la pantalla**, campo por campo, 7 coincidencias independientes (fecha+hora, forma de pago `01`=Efectivo, moneda MXN, paridad 1.000000, monto $6,784.00, número de operación) — no por corazonada (ERP_KEPLER §5 regla 0). Columnas: `c7` fecha/hora real · `c8` forma de pago SAT · `c12` monto · `c13` nº de operación · `c19` RFC del banco · `c20` CLABE. **Magnitud medida en PROD REAL:** suc 01 **554 de 585** y suc 06 **95 de 95** mueven la fecha, 6.9 y 7.1 días de promedio = **$8,698,578** que la póliza fechaba mal y ahora tienen candidato. (Contra Railway daba $8,472,420: mismo orden, distinto número — por eso se re-midió.) Suc 02/03 casi no mueven: ahí la póliza ya venía bien. **Entrega:** vista `analytics.v_kepler_payment_complement` (**derive-no-copy**, 2,583 filas tras descartar 787 réplicas con `c1=sucursal`) + `_coverage`, y `runMatchTreasury` toma la fecha del complemento cuando existe — incluido el cálculo de `dentro`, para que un cobro tecleado en agosto cuyo pago fue el 31-jul entre en los pases de JULIO. El resultado expone `complemento_sat {usados, dias_promedio, disponibles}`: un cambio que mueve el número tiene que poder mostrarlo. ⚠️ **ALCANCE, para no sobrevenderlo:** el complemento sólo existe para **`U-A-7` (Cobro CFDI)**. El grueso de la cobranza es `U-A-5` del CEDIS — **29,127 cobros / $452M, cero complementos**, porque el SAT sólo lo exige en pago diferido (PPD). Cubre el **~2% del dinero** de cobranza y el **100% del problema**: donde la póliza no trae la fecha real (01 y 06) hay complemento, y donde no hay complemento (00) la póliza ya viene retrofechada. ⚠️ **La CLABE NO rescata cobertura, arbitra:** el feed ya deriva `account_label` de `c45` en el **100%** de los U-A-7, y los dos testigos coinciden en **201 de 202**. Su valor es de verificación — y ya **contradijo uno**: suc 01 folio 0000018, el feed dice 6721 y la CLABE dice 5712 ($9,199). Declarado, no barrido. ⚠️ **Límite declarado:** 2 documentos ($15,241) tienen la póliza a más de 45 días de su pago real y quedan fuera del pool del matcher, que se acota por `fecha_valor`. Candado `test-newdb-kepler-payment-complement.js` **9/9** con 4 negativas. Build api verde. **PROD 2026-09-24: aplicada en prod REAL (`md` `192.168.0.222:5434`, cluster `7688376744939610156`, batch 532) por el auto-deploy** ⛔ **y antes, por error, en Railway (batch 529) — que es la prod VIEJA, congelada desde el 22-sep.** El `FLEET_DB_URL` de una máquina de escritorio apunta a Railway y toda la medición inicial de esta fase salió de ahí; se **re-midió** contra prod real y los hallazgos se sostienen con cifras distintas (ver abajo). Es el mismo error que `[CT.7]`, `[VL.13]` y `[VL.14]`: *un destino equivocado no falla, triunfa en el lugar equivocado*.** — una sola transacción con `lock_timeout`, ejecutando el `up` real de la migración (no una copia del SQL), **sin** `migrate.latest()`: prod tiene 837 migraciones registradas y DOS tablas de control, y un `latest` mal apuntado las reaplicaría. Verificado en vivo: las 2 vistas con `security_invoker=true` y `SELECT` para `app_runtime` (no se heredan al recrear), y el candado **9/9 contra la vista real**. ⚠️ **El código del servicio NO está desplegado**: el API de Railway sigue corriendo el matcher que lee `fecha_valor`. La vista está lista y nadie la consume todavía. **Caso de prueba localizado y medido:** el depósito espejo del doc de la foto EXISTE — cuenta **6721**, **31/07/2026**, **$6,784.00**, concepto *«Venta TLMK PH DIEGO MAESTRO»* (el cliente `c32` del cobro), en el periodo **2026-07** del banco — y está en **`recon_status='pending'`**: nunca se evaluó, porque julio-2026 jamás se concilió (sólo ene y ago tienen matches, del 18-ago). Cuatro coincidencias independientes esperando a que alguien corra el matcher. **Código YA desplegado** en `prod-api` (verificado: el bundle contiene la vista; contenedor reiniciado 23:20 UTC). **Demostrado read-only que el par casa en el pase 1**: del lado Kepler hay **exactamente 1** candidato (`U-A-7 0000214`, $6,784.00, póliza 12/08 / complemento **31/07**, cuenta 6721) y del lado banco **exactamente 1** (6721, 31/07, $6,784, `pending`). Uno a uno, sin ambigüedad. ⛔ **Falta lo único que queda: correr «Conciliar» en 2026-07** — ese periodo tiene **7,223 movimientos, el 100% en `pending` ($159.7M)**: nunca se concilió. | 🔨 2026-09-24 · migración ✅ PROD (batch 529) |
| **CB.49** | **Las pestañas miraban fechas distintas — el resolvedor sube a la vista.** CB.48 metió la fecha real del complemento SAT **sólo en `runMatchTreasury`**, y el resultado fue que el cobro `UA0701-0000214` quedó **casado en la base y «En ContPAQi» en pantalla, a la vez**: la pestaña Cuadre arma su propio pareo, con su propio pool, y ese pool seguía acotado por `fecha_valor`. No era ese pool: eran **once** consultas del servicio filtrando igual. **Entrega:** `analytics.kepler_bank_movements.fecha_efectiva = COALESCE(complemento, póliza)` (mig `20260924230000`, **PROD batch 536**), los 12 filtros del dominio bancos migrados, y `runMatchTreasury` simplificado — ya no carga el complemento por su cuenta, lo lee de la vista, que es lo que impide que alguien se olvide. ⚠️ **`fecha_valor` NO cambia de significado**: sigue siendo la póliza, para quien cuadra contra los libros y para Caja General / `mv_caja_movimientos` / `db-health`. **Tres desalineaciones que nadie había visto y que daban números mal aun con el filtro bien:** `threeWayDaily` filtraba por efectiva y **agrupaba por póliza** (días con movimientos que no sumaban a ningún renglón), el SQL de duplicados restaba el `dup_monto` de un **día ajeno**, y `threeWayDetail` **mostraba** una fecha distinta de la que usaba para parear. **Verificado en prod real:** 0 violaciones del invariante en 49,244 filas · **0 llaves duplicadas** (el LEFT JOIN no multiplica, que era el riesgo de inflar todos los totales) · 153 documentos cambian de mes ($2,030,366) y **124 tienen su depósito esperándolos** · en julio, **27 movimientos ($338,687) ganan pareja** en el Cuadre. El caso de la foto pasa de **0 candidatos** con la póliza a **1 exacto** con la efectiva. ⛔ **Tres fallos propios en el camino, los tres del mismo tipo — la compuerta no cubría lo que yo creía:** (1) un **acento grave** dentro de un comentario del SQL cerró el template literal y la migración **reventó al aplicarse en prod** (`Unexpected identifier`), porque `nx build` no compila `database/**` y **mi candado leía la migración con un REGEX**, que se pone verde con un archivo que ni parsea — es la regla del repo sobre smokes por regex, rota por mí dos commits antes; ahora las **854 migraciones se parsean con `vm.Script`** (~200 ms, sólo parsea, no ejecuta) y la de la fase se `require` de verdad, **probado rompiéndolo**. (2) El renombre de la migración se commiteó con `git commit -- <ruta_nueva>`, y **un pathspec no arrastra la ruta que desaparece**: en `origin/main` quedaron los DOS archivos, la compuerta de `auto-deploy.sh` vio una migración sin aplicar y **frenó el despliegue de los 9 commits pendientes de varias sesiones**. (3) Antes de eso, CB.48 se midió y se aplicó contra **Railway**, la prod vieja. Candado `test-newdb-bank-fecha-efectiva.js` (código + base + sintaxis). **Desplegado en prod 18:25 CST.** | ✅ 2026-09-24 (PROD) |
| **CB.50** | **«En Kepler, sin banco» mezclaba tres cosas, y la de verdad quedaba enterrada.** Reporte de Edgar con ~120 renglones: *«todos estos están sin conciliar»*. Verificado — y sí, ninguno casa 1:1; pero **por tres razones distintas que pedían acciones distintas**, y la pantalla sólo distinguía una (con una aclaración al final del renglón). **Medido en julio-2026 sobre los 3,599 cobros sin casar:** `otro_periodo` **2,793 / $69,920,666** (el banco SÍ lo tiene, en otro mes — desfase de corte) · `banco_agrupa` **750 / $7,849,442** (no existe NINGÚN depósito de ese importe: el banco recibió el dinero junto con otras ventas) · **`sin_casar` 56 / $762,519 — la única excepción real, el 1.6%**. La partición es exhaustiva y se verifica: los tres suman 3,599 exacto. **La evidencia del `banco_agrupa` no es una corazonada:** de 10 renglones tomados al azar, **9 no tienen depósito de ese importe ni en ±60 días**; y el mes entero lo confirma — Kepler registra **3,395 entradas por $78.4M** y el banco **3,091 depósitos por $69.6M**: la misma plata en menos pedazos. Decirle «no existe en el banco» a eso es acusar de un faltante que no hay. **Entrega:** el backend resuelve `motivo` (`otro_periodo` > `banco_agrupa` > `sin_casar`) y lo manda ya decidido — si lo resolviera la pantalla, el drill, el resumen y la tabla podrían discrepar; más los contadores por grupo. El Cuadre los muestra en **tres secciones colapsables**, con la excepción real **primero y abierta** y las dos explicadas cerradas: enterrar 56 renglones bajo 3,543 ya explicados es cómo una bandeja se vuelve invisible. El color marca la ACCIÓN, no la categoría. ⚠️ **Se corrigió una hipótesis propia en el camino:** supuse que el matching se había corrido antes del deploy de CB.49 y que re-correrlo arreglaría la lista; medido, el último match de julio es de las **18:26:32** y el deploy de las **18:25:39** — ya había corrido con el código nuevo. El residuo es estructural (bulto vs partido), no de oportunidad. ⚠️ **Hallazgo para cobranza, no de código:** *José Alberto Saldaña, $38,470 del 14/07* tiene **DOS** documentos de Kepler por el mismo importe y cliente (`U-A-5 0021778` en la cuenta 6721 y `U-A-7 0000053` en la 3041) contra **UN** solo depósito. Parece doble registro; si hay más casos así, inflan la cartera. Builds api+view verdes. | 🔨 2026-09-24 (local) |
| **CB.25** | **Webhook (push) del Sheet** — DIFERIDO hasta tener acceso a Google Cloud. Apps Script `onEdit` debounced → `POST` con secreto → dispara `syncCurrent()` inmediato. Se enchufa encima del sync sin rehacer nada. | ⏸️ diferido |

**Decisiones tomadas (Edgar 2026-07-22):** catálogo **rediseñado limpio** (no migrar códigos Excel); ingesta por **subir el XLSX** en CB.1.
**Decisión (Edgar 2026-08-12):** sync del workbook maestro por **polling + botón** (webhook diferido, sin GCP aún); borrados = **soft-delete por barrido**; cadencia 3 min.

### Estrategia de corte (Edgar 2026-07-22)

Dos fases de operación, con **julio 2026 (mes actual) como línea de corte**:

1. **Histórico → vía Excel (backfill).** Todos los meses **hasta julio 2026 inclusive** se concilian importando los workbooks Excel mensuales con el importer CB.1 (`--file "<MES> 2026.xlsx" --period YYYY-MM`, idempotente). Deja el histórico completo cargado en `finance.bank_*` sin recapturar nada a mano.
2. **Adelante → vía interfaz.** A partir de **agosto 2026** se deja de usar el Excel: los estados de cuenta se suben/capturan y concilian **en `/finanzas/bancos`** (upload web CB.2.1 + reclasificación + motor de conciliación CB.4). El Excel se retira.

**CB.1-backfill (pendiente de insumos):** el importer ya es genérico; falta **cargar los workbooks de feb–jul 2026** (solo tengo enero). Cuando Edgar los provea, se corre el importer una vez por mes (o un loop) → histórico completo. Ver [`CB.1b`] abajo.

## 4. Diferido / decisiones abiertas
- ~~**CB.52.1 — pendiente OPERATIVO:** aplicar~~ ✅ **APLICADA** (batch 977, 2026-10-20 16:04 MX). Era: `20261020155755_bank_rules_comision_tpv_prioridad.js` a prod. La hermana `20261020151727` ya entró (**batch 976**, 15:40 MX) y alcanzó al **98 %**; faltan los **28 movimientos ($8,229.81)** capturados con el código del depósito. Sin DDL → la compuerta la clasifica **NO_MEDIDO y frena al equipo**: va **antes** de mergear. Comando en la cabecera de [`apply-one-migration-prod.js`](../../../database/scripts/apply-one-migration-prod.js). El archivo ya está en `md:/tmp`, **hash verificado** `740cf832eea8e698`.
- **CB.47 — pendiente OPERATIVO (lo que de verdad cierra el descuadre):** cargar los estados de cuenta que faltan — **mar y may: 1604, 1621, 2169, 4885, 5565**; feb: 4885; abr/jun/sep: 3660. Y revisar la **1604**, que en abril tiene `bank_statement` pero **cero movimientos**. Mientras falten, sus traspasos seguirán sin contraparte por diseño: el sistema ya no los acusa de «sin origen», pero tampoco puede inventar la pata que no está.
- **CB.46 — pendiente HUMANO:** ¿quién captura los **14 movimientos de CAJA GENERAL** ($43,285) con fecha **19-ago** dentro del corte de **sep-2026** y **sin concepto**? No son desfase de corte ni typo de año, y ningún umbral puede decidirlo solo.
- **CB.46 — pendiente OPERATIVO (requiere ventana + OK):** los **23 movimientos ya en prod** con el año mal (**$1,579,507**: 17 en `2027-08-06` de la cuenta 7744, 6 en el año `0206` de la 4176). La compuerta evita que entren **nuevos**; los que ya están sólo se arreglan corrigiendo la celda y re-importando el mes, o con un UPDATE puntual. **No se tocó**: es escritura a prod en horario hábil.
- **CB.46 — pendiente OPERATIVO:** **re-correr «Conciliar»** en los 9 periodos. Hoy sólo ene y ago tienen matches, del **18-ago**, y los 9 se re-importaron después; **7 periodos están 100% `pending`** (nunca se evaluaron). Es un POST que escribe: va con ventana.
- **CB.46 — clasificación, ordenada por PESOS y no por filas (R6):** por filas el problema es la **caja** (29.2% de sus movimientos sin categoría en sep); por pesos es **abril, cuenta 4166: $15.7M en 24 movimientos** (`PREPAGO LEM / Retiro de Recursos / disposición crédito`, una línea de crédito revolvente que ninguna de las 36 reglas activas toca). **24 filas, una regla.** Agregar reglas es escritura: va con OK.
- **CB.46 — AJENO a la fase, medido de paso:** `analytics.kepler_bank_movements` hace **Parallel Seq Scan sobre `kdm1`** — escanea **612,087 filas para devolver 452**, **61,308 páginas** (76% desde disco), **7.0 s**. No es latencia ni caché fría: es el plan. La pestaña **Cuadre** lo consume, o sea que hoy tarda >7 s contra un gate de 1 s. El arreglo es un índice, que es DDL sobre una tabla que el CDC escribe cada minuto → **ventana y autorización**.
- ~~**CB.44 — pendiente HUMANO (lo único que resuelve de fondo):** que en la sucursal 01 se capture el cobro con la fecha del depósito en `fecha valor`.~~ ⛔ **REFUTADO por CB.48 (2026-09-24):** la fecha real **ya se captura**, en el complemento de pago SAT (`kdfe33pagm1.c7`); el motor leía `fecha_valor`, que es el día del tecleo. No era «lo único que resuelve de fondo» ni requería cambiar la práctica de nadie — era leer el campo correcto. Sigue siendo **deseable** que `fecha valor` traiga el día real (ayudaría a los `U-A-5`, que no llevan complemento), pero ya no bloquea.
- **CB.44 — sin verificar:** no se confirmó contra `finance.bank_movements` de **prod** si el depósito del 24-jul fue por los $1,653 solos o por el lote completo de $20,565.85 (decide cómo agrupar). Consulta de un minuto, read-only.
- CB.4.1: **fuzzy-name** (contraparte) para subir el match rate por conteo (hoy solo monto+fecha); diferencias (retiros sin casar) → `finance.findings` clase conciliación; **matching de cobranza** por-transacción (hoy control-total: Kepler agrega por plaza, no casa 1:1).
- `kepler_link` por banco (mapear el `102` consolidado de Kepler a cada cuenta) — CB.4; el banco en Kepler vive en `c7` sucio.
- Parser de estado de cuenta crudo por banco (elimina el doble tecleo) — post CB.1.
- `caja_ahorro` → cuenta Kepler exacta por confirmar (¿`205`?).
- `CAJA GENERAL` tiene layout de columnas distinto al de bancos → el importer necesita rama especial.

---

## 5. `[CB.52]` 🚀 La comisión de terminal dejaba de ser comisión porque el banco dice «CREDITO»

**✅ EN PROD, COMPLETO, 2026-10-20** — `20261020151727` (**batch 976**, 15:40 MX) llevó el 98 % y
`20261020155755` (**batch 977**, 16:04 MX) cerró el resto. Verificado leyendo prod con la misma
consulta del antes:

| | Antes | Después |
|---|---:|---:|
| `comision_bancaria` | 0 | **1,590 · $342,603.91** |
| `iva_acreditable` | 1,567 | 1,586 · $54,834.41 |
| atorados en `cobranza` | 25 · $8,209.04 | **0** |
| sin categoría | 800 | **0** |

**Controles, los dos intactos:** los **647 depósitos** de venta con tarjeta siguen en `cobranza`
con **$4,975,481.93**, y el pago de crédito real sigue en `pago_credito` (**36 movs ·
$2,109,268**). Commits locales sin push: `10c7c5a3d` · `73332d8c7` · `092189e5b` · `2e3f2c25e` ·
`ac01b6d2f`.

⚠️ **Observación de paso, NO de esta fase:** 2 `PAGO DE INTERESES` ($33,403.47) están en
`iva_acreditable` porque llegaron con `code 147`. Son de antes (15-oct) y esta migración no los
tocó; si son el IVA del interés están bien, y si no, es otra captura con el código cambiado.
**No medido.**

> ⛔⛔ **Lo que costó, y la lección que vale más que el arreglo.** El archivo se copió a
> `md:/tmp` **antes** de corregirle las prioridades, y al aplicarlo corrió **la versión vieja**:
> reglas en 138/139 con `match_code ^612$`. El ledger quedó diciendo `20261020151727` aplicada
> — con un contenido que ya no es el del repo. **Una migración aplicada no se edita** (el
> ledger describiría algo que nunca corrió): se restauró al contenido que SÍ corrió y la
> corrección vive en una migración hermana.
> ⭐ **El candado que faltaba es de dos líneas: `sha256sum` del archivo local contra el del
> destino, antes de ejecutar.** Al copiar la hermana se hizo, y coincidió (`740cf832eea8e698`).
> Nada en el camino avisa de esto: el script valida la identidad del clúster, no la del archivo.

Salió de medir una afirmación de [`FASE_CP8`](FASE_CP8_PUENTE_CONTPAQI.md) §39.3, que suponía
que ContPAQi llevaba los pagos de crédito «por su módulo de tesorería, no como renglón de
póliza». ⛔ **Refutado:** están como renglón, en `2140110004 BANORTE CREDITO SIMPLE #089386050`
contra `1020080000`. Lo que no cuadraba era **nuestra clasificación**.

La regla `priority 142` (`code ^612$`, concepto `CAPITAL|CREDITO|CRÉDITO|PRESTAMO|…`) se lleva
los cargos `APLI TASA DE DES CREDITO/1750968xx TERMINALES PUNTO DE VENTA`, que son **la comisión
que cobra el banco por cobrar con tarjeta**. Medido en prod (sólo lectura) — la misma comisión
estaba repartida en **cuatro** estados, igual que midió `[CP.8.46]`:

| | Movs | Importe |
|---|---:|---:|
| mal en `pago_credito` | 770 | $202,130.82 |
| variante `DEBITO`, **sin categoría** (ninguna regla la tomaba) | 792 | $131,849.15 |
| capturadas con `code 102`, perdidas en `cobranza` | 21 | $8,124.85 |
| en `iva_acreditable` sin ser IVA | 7 | $499.09 |
| **→ `comision_bancaria`** | **1,590** | **$342,603.91** |
| el IVA de esa comisión que llegó con otro código **→ `iva_acreditable`** | 26 | $1,425.45 |
| pago de crédito REAL (`PAGO DE CAPITAL`/`DE INTERESES`), **no se toca** | ~4/mes | $230k/mes |

⚠️ **Las reglas van en prioridad 54 y 55, no en los 130.** La `61` (`type ^I$`) y la `70`
(`code ^102$`) mandan a `cobranza` antes de llegar ahí, y 21 de esas comisiones vienen
capturadas justamente con el código del depósito. Por eso tampoco llevan `match_code`: el
código del renglón es lo que viene mal.

⚠️ **Falso positivo declarado:** de los ~3,176 movimientos con esa frase, **uno** trae el
importe en depósito ($114.01, 24-jul — parece devolución de comisión) y queda en
`comision_bancaria`. El motor clasifica por texto y no ve el importe.

Contabilidad ya las lleva bien: **85 de 85** de la muestra jul–sep >$500 tienen su línea en
`611-003 COMISIONES BANCARIAS`, a **−3 a +14 días** del movimiento bancario (⭐ sirve para
calibrar la ventana del motor). Control placebo con un importe inventado: 0 coincidencias.

⚠️ **Por qué el regex es estrecho.** `TERMINALES PUNTO DE VENTA` a secas también está en el
**depósito** de la venta con tarjeta: **672 movimientos / $4,983,804.98** hoy correctos en
`cobranza`. Una regla por esa frase sola convertiría cinco millones de ingreso en comisión. Las
dos reglas nuevas exigen `code = 612` **y** `TASA DE DES(C)? (CREDITO|DEBITO)`.

⚠️ **El IVA de esa comisión** ya iba bien a `iva_acreditable` con `code 147` (1,567 movs); **9
llegaron con `code 612`** y quedaban sin categoría → los toma la regla `138`.

Candado: [`bank-classify-comision-tpv.spec.ts`](../../../libs/finance/src/lib/bank/bank-classify-comision-tpv.spec.ts)
— 11 casos con conceptos textuales de prod + **3 pruebas negativas**: sin la regla, la comisión
vuelve a `pago_credito` y la variante `DEBITO` a `sin_clasificar`; y **con la regla correcta pero
colocada en 139**, la comisión con `code 102` se pierde en `cobranza` mientras la de `612` sigue
bien — o sea, el defecto de prioridad sería invisible sin ese caso. **14/14 verde, mutado a rojo
dos veces** (quitarle `DEBITO` al regex, y bajar la regla a prioridad 139).

⛔ **Lo que NO cierra:** el motor de clasificación vive **duplicado** — `classifyWith` en
`finance-bank.service.ts` y una copia en `import-bank-statement.js`. El candado prueba la del
servicio. Unificarlo es deuda con nombre (ADR-056).

---

## 6. `[CB.53]` 🧪 La conciliación corre al llegar el dato, no por reloj

**EN CÓDIGO 2026-10-21** · commit `abd55a602` · sin migración · **apagado por defecto**.

**El defecto:** `runMatch` sólo corría apretando un botón. Medido el 21-oct, el último pareo era
de la tarde anterior y **octubre llevaba 62.9 % casado contra el 89.1 % de septiembre** — no
porque el motor falle, sino porque nadie lo volvió a correr.

⛔ **No es un `@Cron`** (Edgar, 2026-10-19: *«nada de crons»*). Se reusa el carril que ya corre en
producción: `feeds-ingest` emite `NOTIFY caja_fuente` cuando su UPSERT toca `kepler_ods.kdm1` o
`kdb1` — las dos tablas de las que deriva `analytics.kepler_bank_movements`.

⭐ **Y acá, a diferencia de Caja, no hay que esperar ningún refresh:** esa es una **VISTA viva**
(verificado en prod), no una matvista. Caja tuvo que escuchar el aviso *posterior* al refresh
porque lee `mv_caja_movimientos`; de este lado el dato ya está cuando llega el aviso.

**Lo que cuesta una corrida** (prod, sólo lectura, 21-oct): lado Kepler **2.41 s** en frío ·
1.01 s caliente (12,429 filas, ventana ±45 d) · lado banco **0.45 s** (3,943 filas). ⚠️ El
comentario del propio motor decía «~7 s» — esa cifra envejeció. Por eso el aviso **no dispara el
motor directo**: espera el silencio de la ráfaga (`quiet` 60 s) y compara la **firma** del
periodo (filas + última fecha + centavos, de los dos lados). Firma igual = no corre, y lo dice.

**Qué periodos re-evalúa:** el mes en curso y, hasta el día 20, también el anterior. No es un
número elegido: el lag de captura de Kepler tiene **mediana 2–5 días y máximo 19**, así que un
documento del mes pasado puede llegar hoy y sin esa ventana no vuelve a tener quien lo busque.

**Candados:** 15 casos del motor puro + **3 pruebas negativas** (con el corte en 0 el mes
anterior deja de mirarse; sin firma todo aviso correría; los 4 motivos de NO correr son distintos
entre sí, ninguno es un `return` mudo). 29/29 verde en el área, **mutado a rojo una vez**.

⛔ **Lo que FALTA para que esto sirva** (hoy no hace nada):

1. **Desplegar.** El worker corre la imagen vieja; el oyente no existe allá todavía.
2. **Prender `ENABLE_BANK_RECON_AVISO=true`** en el worker. Apagado por defecto a propósito:
   `runMatch` **escribe**, y desplegar no debe ser, por sí solo, empezar a conciliar.
3. **Ejercerlo contra base real.** Un camino que escribe no está probado hasta que corrió
   (regla dura del proyecto). Los candados prueban la decisión, no la escritura.

✅ **Cerrado en `[CB.60b]` (2026-11-11):** la descarga del banco y la carga del libro avisan por `bancos_movimientos` y este oyente escucha los dos canales. Lo que sigue abierto es el carril de pólizas `kdc2*`. *Texto original:* ⚠️ **Hueco declarado:** la carga del estado de cuenta **no emite ningún aviso**, igual que el
carril de pólizas `kdc2*` (`[CG.198]`). En la práctica se tapa solo porque cada corrida
re-evalúa el periodo entero — un estado de cuenta cargado a las 10:00 lo recoge el primer aviso
de Kepler posterior — pero **no está garantizado por construcción**.

## 7. `[CB.54]` 🚀 Egresos que el motor de reglas dejaba sin categoría (2026-10-22)

Lo encontró la búsqueda de «Oscar Hernandez» en el puente ContPAQi (`[CP.8.78]`): su pago no aparecía porque
no tenía categoría. Medido en prod (sólo lectura), ene–oct 2026: **5,686 egresos sin categoría, $53.2 M**
(banco 1,182 / $40.6 M · Caja General 4,504 / $12.5 M), 12–26 % cada mes. Todos `classified_by='rule'`: el
motor corrió y devolvió `sin_clasificar`. **Sólo 234 categorizaciones manuales en el año.**

| Hueco | Ejemplo | Arreglo (migración `20261022125305`) |
|---|---|---|
| Texto en la columna de **código**, concepto vacío (BANORTE 7744, SANTANDER 2169) | «Comision», «Nomina 06», «PAGO DE CAPITAL…» | reglas por `match_code` (880–883) |
| Nómina / traslado de valores / SUA con un código que su regla no espera | «Servicio Panamericano» en 613 | reglas por concepto, cualquier código (900–903) |
| Línea de crédito revolvente LC/PLEM/PL/TL con código «/» | «CREDITO LIQUIDO DISP… COBRO» | `traspaso_entre_cuentas`, como los 9 ya categorizados (890) |
| **Beneficiario con nombre propio** en 612/613 | «Oscar Hernandez», «Valentin Oyanguren» | ⛔ **no lo resuelve ninguna regla**: memoria por beneficiario (pendiente) |

Simulado con el motor real (control 30,915/30,915): **213 de 2026 categorizados ($21.7 M), 0 cambios** a lo ya
categorizado. Descartado: usar el código como concepto cuando viene vacío (mandaba 71 «Comision» bancarias a
`comisiones_venta`). Prueba `bank-rules-cb54.spec.ts`.

✅ **Efecto aplicado en prod el 2026-10-22** (por el PM, en `md`, dentro del pod de api) **SIN registrar la
migración en `knex_migrations`**: el archivo aún no está en `origin/main` y una fila en el ledger que la imagen
no tiene traba la siguiente migración de cualquiera. Salida: 9 reglas · sin categoría 5,724 → 5,500 · **224
categorizados**, idéntico por categoría a la simulación (crédito 7, comisión bancaria 71, nómina 90, gasto
admin 2, traspaso 20, traslado de valores 22, IMSS/SUA 12). Los 29 de diferencia con el conteo de la migración
(5,695) son los marcados a mano sin categoría, que no se tocan. ⚠️ **Cuando el archivo llegue por el carril
normal correrá y no hará nada** (`ON CONFLICT` + sólo lo sin categoría) — no saltarlo ni borrarlo.
Pendientes: memoria por beneficiario + aviso «N sin categoría» en Bancos; Caja General (4,504) es de la fase CGA.

---

## 8. `[CB.55–CB.61]` ⬜ El estado de cuenta lo da el banco, no el libro «CUENTAS» (2026-11-05)

**Pedido (Edgar, 2026-11-05):** un lugar donde subir el CSV del estado de cuenta de cada banco, y que
Tesorería deje de armar el libro «CUENTAS …» (Google Sheet / `.xlsx` mensual).

**Qué hace hoy el libro y por qué no se apaga de golpe.** El libro no es sólo el estado de cuenta copiado:
Tesorería le agrega a mano cuatro cosas que el banco no trae, y el código las consume.

| Lo que agrega el libro | Quién lo consume hoy | Con el CSV del banco, ¿de dónde sale? |
|---|---|---|
| **M** (tipo: TE/TI, I, C, CF/PF, DS…) | `classifyWith` — reglas 10–61 de `bank_classify_rules` | Traspaso TE/TI: el otro lado está en nuestra otra cuenta (mismo importe, misma clave de rastreo). Cobranza: el depósito casado con Kepler (`runMatchTreasury`). Lo demás: **a medir** |
| **C** (cuenta contable: 102, 510, 610, 612…) | reglas 70–151 y 880–903; `contpaqi/beneficiario.ts`; `contpaqi-categoria.service.ts`; Caja General | Del documento de Kepler o de PGP con el que case el movimiento; si no casa, reglas por concepto. **No se adivina**: si no sale, queda `sin_clasificar` y se declara |
| **S** (sucursal) | Caja General, cobranza | Del documento casado; sin documento, sin sucursal (se declara) |
| Hoja **CAJA GENERAL** (`kind='cash'`) | testigo manual de Caja General | **No es banco: ningún CSV la reemplaza.** Su retiro es de la fase LE (libro de efectivo), no de ésta |

Conclusión: **la meta es correcta** —el libro es captura a mano de un dato que el banco ya da—, pero se retira
**por cuenta**, cuando la cuenta pasa la compuerta de CB.60, no por decreto. Apagarlo hoy dejaría sin
categoría, sin sucursal y sin beneficiario de ContPAQi todo lo que hoy depende de M/C/S.

**Reglas que gobiernan los items:** sin importer (el archivo entra por la pantalla, como el `.xlsx` de hoy,
ADR-033) · **misma tabla** `finance.bank_movements`, sin copia · formato de cada banco **verificado contra un
archivo real**, nunca supuesto · ⛔ **el repo es público**: los archivos reales no entran al repo; las pruebas
usan archivos fabricados con el mismo encabezado.

| # | Capa | Item | Criterio de aceptación |
|---|---|---|---|
| **CB.55** | C0 | **Muestras reales**: un export por banco (Santander, BBVA, Banorte, BanBajío, Banamex) **y de la factorera**: la consulta de movimientos en Excel/CSV/TXT tal como sale del portal (sin abrir ni re-guardar: Excel altera fechas y ceros), del mes completo de **octubre 2026** (ya capturado en el libro), **más el PDF del estado de cuenta del mismo mes como testigo de saldo inicial y final**. Pedido a Tesorería el 2026-11-05, junto con el significado de la columna S. **Tesorería (2026-11-05): el estado de cuenta completo el banco sólo lo da en PDF; los movimientos los descarga ella de la banca en línea.** La descarga sigue siendo un paso manual por cuenta; lo que se elimina es copiar y codificar M/C/S. La conexión directa banco→sistema (host-to-host) es contrato con cada banco: diferida, decisión de Edgar. ⚠️ **Bloquea a todo lo demás; lo consigue Edgar con Tesorería.** | Por banco, documentado aquí: formato (CSV/TXT/XLS), encabezado, codificación, separador, formato de fecha e importe, si trae saldo corrido, referencia, clave de rastreo, contraparte y hora. Los totales del archivo contra el mes ya cargado del libro: cuadran, o se explica la diferencia |
| **CB.56** ✅ 2026-11-05 | C0 | **Aplicada en prod el 2026-11-05** (Edgar: «aplícala»), sola y antes que el código que la usa: empujada como commit de un solo archivo (`bd13ecf74`) y aplicada con `aplicar-migracion.sh` (identidad 7688376744939610156, batch 1113, 0.1 s). Verificado con el rol de sólo lectura: las dos tablas con RLS forzado y 1 política, `app_runtime` SELECT/INSERT/UPDATE (sin DELETE), `dev_ro` SELECT, 0 filas. **Decisión al construir (cambia el plan):** no se agregan columnas a `bank_movements`: el banco va a **dos tablas propias**, `finance.bank_statement_files` (cada descarga y su control de saldo) y `finance.bank_statement_lines` (cada renglón con hora, referencia, rastreo, contraparte, texto original, `seq` cronológico y `line_key` contra descargas encimadas), mig `20261105113858`. Razón: ~40 lectores leen `bank_movements` (Bancos, Caja, ContPAQi, Presupuesto); meter ahí los renglones del banco durante el mes en paralelo duplicaría todos sus totales. No es copia: es otro dato (el del banco, no el capturado); el reemplazo en `bank_movements` es CB.60. Plan original: | Ninguna columna `NOT NULL` (la API desplegada no las manda); `grep` de **todos** los caminos que insertan en `bank_movements` (upload, sheet, WhatsApp) sigue funcionando |
| **CB.57** 🧪 2026-11-05 | C1 | **Santander con coma dentro de un texto (2026-11-10, STDR 2169):** su CSV no usa comillas y 3 renglones se partían («0,000,000.00» en la referencia de dos domiciliaciones, «LUIS FRANCISCO,L…» en un nombre); como rellena cada columna de texto a ancho fijo (medido en la muestra de 1604: sólo Importe y Saldo varían), los pedazos se juntan hasta medir exacto el ancho que esa columna tiene en los renglones sanos del mismo archivo; si no cuadra exacto, se reporta como antes. Probado con archivo fabricado (y una mutación que quita la verificación del ancho pone roja la negativa); **no probado con el CSV real de 2169**, que no se guardó. **BanBajío en .txt NO se lee, a propósito (2026-11-10):** la misma consulta de «Conecta BanBajío» bajada en .txt trae los importes del concepto sin comas de miles («(3175.35)» contra «(3,175.35)» del .xlsx) y la llave contra duplicados incluye el concepto: subir los dos formatos metía dos veces cada movimiento de $1,000 o más (119 de 185 de BB 4166, medido contra lo ya subido en prod). El mensaje dice «bájala en Excel». **Banamex en .txt (MDAD) tampoco:** trae los mismos movimientos sin descripción ni saldo por renglón (no se puede clasificar ni atestiguar y su llave nunca coincide con la del CSV); el mensaje dice «bájala en CSV». **La pestaña del libro «BB 366» no entraba:** el libro empata cada pestaña con la cuenta por su nombre exacto y la cuenta se llama BB 3660 (la clave de Kepler, de la que depende el pareo), así que esa pestaña se omitía; medido: el libro de BB 3660 sólo tiene mayo, julio y agosto. La pantalla de subir el libro no mostraba las pestañas omitidas; ahora las nombra. Arreglo del dato: renombrar la pestaña a «BB 3660» y volver a subir sep–nov. **Banamex agregado el 2026-11-10** (muestra de Edgar, 4–5 nov, BNMX 1463): CSV Latin-1 con resumen arriba (cuenta, saldo inicial y final, n y monto de depósitos y retiros), del más nuevo al más viejo, **saldo sólo en el renglón de cierre de cada día** y un renglón de $0.00 que desglosa el efectivo de un abono (se declara en `informativos`, no es movimiento: los totales del banco no lo cuentan). El saldo intermedio se calcula desde el inicial; el orden dentro del día es supuesto, el cierre es del banco. Si el cálculo no llega al cierre impreso, la cadena se rompe ahí; saldo inicial o final del resumen distintos se reportan (una prueba negativa cazó que un saldo inicial falso pasaba: arreglado). Contra la muestra real: 5 movimientos, cuadra, totales declarados coinciden; en prod (sólo lectura) la revisión cae sola en BNMX 1463 (cuenta en el archivo **y** saldo inicial = último del libro), 5 nuevos, se puede guardar. **Antes, 4 de 5 bancos:** [`estado-de-cuenta/lectores.ts`](../../../libs/finance/src/lib/bank/estado-de-cuenta/lectores.ts), 13 pruebas con archivos fabricados (5 negativas; dos mutaciones —«siempre cuadra» y «tirar el renglón que no se entiende»— las cazan). Contra las 4 muestras reales: 230 movimientos, 0 sin leer, las 4 cuadran; BanBajío además coincide con sus totales declarados. Plan original: un lector por banco, funciones puras: detecta banco y cuenta por encabezado / número de cuenta; huella de cada fila por (cuenta, fecha, clave de rastreo o referencia, importe, ocurrencia) | Spec por banco con archivo fabricado; **control obligatorio: saldo inicial + depósitos − retiros = saldo final**; un archivo con una fila borrada se pone rojo (prueba negativa). Una fila que no se entiende se reporta, nunca se tira en silencio (el lector viejo tiró ~82) |
| **CB.58** 🔨 2026-11-05 | C2 | **Código hecho:** `POST /finance/bank/statement-files/preview` (no escribe) y `POST /finance/bank/statement-files` (escribe sólo sin motivos de bloqueo), `GET` la lista; permisos `FINANCE_BANK_VER/GESTIONAR` (los de subir el libro hoy, ya repartidos). La cuenta: del archivo (Santander) o elegida y **atestiguada por continuidad de saldo**; sin testigo se acepta declarada `sin_testigo`; si el saldo es de OTRA cuenta del banco, se niega. Prueba contra base real `test-newdb-bank-estado-de-cuenta.js` (9 bloques, 4 negativas): **✅ 22/22 en LOCAL (2026-11-05)** sobre un clúster temporal 127.0.0.1:5442 con el esquema mínimo copiado de las migraciones reales + **la migración CB.56 real** (aplicada dos veces: idempotente; RLS forzado; grants de `app_runtime`), como `app_runtime` con RLS; quitar el candado de `confirmar` la pone roja (2 ✗). Las **4 descargas reales** pasaron por el servicio: 230 renglones guardados; BB 4166 quedó **atestiguada por saldo** (su inicial = último saldo del libro en prod) y elegir BB 3660 con ese archivo **se niega nombrando a BB 4166**. ⚠️ Falta verla con la cadena completa de migraciones (`pruebas-db`, al empujar). ✅ «revisar» ya avisa si ese mismo archivo se subió (`ya_subido`: cuándo y quién), y la lista devuelve las fechas como texto (sin `setTypeParser`, un `date` cruzaba el JSON corrido de día). Plan original: subida en dos pasos: **revisar** (no escribe: cuenta, mes, N movimientos, cuadre de saldo, cuántos ya existían) y **confirmar** (escribe). Archivo original al almacenamiento con su sha1; el mismo archivo dos veces no duplica | Prueba contra base real (CI) con el archivo de la pantalla; permiso nuevo **repartido en prod** a quien concilia hoy |
| **CB.59** 🧪 2026-11-05 | C3 | **Hecho (v1), `bancos-estado-banco.component.ts`, arriba de «Cuadre de saldos» en Bancos › Cuentas:** resumen (cuentas con descarga «N de M» nombrando las que faltan · hasta qué día llega la más atrasada · archivos sin testigo; sin catálogo de cuentas se declara `no_medido`, no «N de N») + edad de la última subida + lista de lo subido (lo más nuevo primero). «Subir descarga del banco» (sólo con `FINANCE_BANK_GESTIONAR`) → diálogo con el **veredicto primero** (se puede guardar N / por qué no / ya se subió el día X), la cuenta del archivo o un selector donde **la que coincide por saldo ya viene elegida**, y el control (periodo, saldo inicial → final, ¿falta algún renglón?, totales del banco). La tarjeta dice que **todavía no alimenta Movimientos ni la conciliación**. El botón viejo del encabezado se llamaba «Subir estado de cuenta» y sube el libro: ahora dice «Subir libro CUENTAS». Pruebas: spec de 5 (3 negativas; quitar el candado de «Guardar» y la elección automática la pone roja: 3 ✗), `check:pantalla` 0 fallas nuevas, `check:templates`/`tokens`/`teclado`/`tables` verdes. ⚠️ **Sin validación visual** (no se levantó la app). ⚠️ **No construido de lo planeado:** la matriz cuenta × mes y el arrastre de varios archivos — quedan para cuando haya meses que mostrar. **Auditoría de diseño 2026-11-05** (nivel C + B en prod sólo lectura + captura del vacío; diálogo sin validación visual). Arregladas: 🔴 el testigo del libro tomaba el «último capturado» del día y no el cierre (el libro no guarda el orden): con las 4 descargas reales sólo BanBajío se reconocía, y por suerte; con el cierre reconstruido por la cadena (`saldo-del-libro.ts`) **se reconocen las 4 solas** · 🔴 guardar «sin testigo» se pintaba en verde y aceptaba cualquier cuenta del banco: ahora el veredicto lo dice y el servidor exige `aceptar_sin_testigo` · 🔴 el resumen salía de la lista con tope de 100 (con 17 cuentas diarias, en una semana habría dicho que faltan cuentas que no faltan): lo calcula el servidor sobre todos los archivos y la lista declara su tope · 🟠 el denominador contaba Banamex, que no tiene lector (nunca llegaría a «todas»): se excluye y se nombra · 🟠 «10 de 10» en Movimientos se leía como completo/incompleto: ahora «N (M ya estaban)» · 🟠 la tarjeta no decía que ignora el periodo de arriba · 🟠 veredicto verde con `--ok-fg` (3.30:1 en claro) → `--ok-soft-fg`; el título del diálogo (18 px) pesaba más que el veredicto (14 px): veredicto a `--fs-lg` y título terciario. Pruebas: DB 28/28 (base con las migraciones REALES de Bancos), unitarias 27/27, pantalla 6/6 (mutantes → rojo). **Rehecha el mismo día (Edgar: «el 80 % de la pantalla se lo lleva donde adjuntar; que sea un espacio pequeño donde se arrastre uno o más documentos y los detecte»):** sin diálogo ni vacío grande; una franja de una línea para **soltar o elegir varios archivos**; cada uno en su fila con banco, cuenta (sola si coincide por saldo, si no un selector en la fila), periodo, movimientos, saldo y veredicto en palabras; **un botón «Guardar N listos»**; guardado parcial: los que fallan se quedan con su motivo; soltar fuera de la tarjeta ya no abre el archivo en el navegador. Spec 7/7 (4 negativas; mutante del guardado parcial → rojo). **2026-11-09 · D1 firmada por Edgar («hagámoslo»): vista propia** «Estados de cuenta» en la barra de Bancos (después de Cierre) y la tarjeta sale de Cuentas, que vuelve a ser sólo el cuadre; en **Cierre**, arriba de todo, `bancos-descargas-aviso` (pieza en `finanzas/components/`): «Faltan descargas del banco: N de M cuentas no llegan a ayer» con el botón a la vista; al día no ocupa lugar; si no se pudo leer, lo dice. Valor medido ese día (prod, sólo lectura): el libro trae ~5,400 renglones/mes en 16–18 cuentas (~$78 M/mes por lado); la mitad entra más de 2.6 días tarde y 1 de cada 4 más de 3; al 9-nov no tenía ningún día de noviembre y STDR 5565 y BB 3660 seguían en agosto; 17 renglones fechados 2027-08-06 y 21 de octubre cuyo saldo no encadena. Subidas a la fecha: 0. **Deuda con nombre:** la tabla sin `aria-label` (patrón de toda la suite) · vacío centrado (`app-load-state`, compartido) · NO MEDIDO: foco al cerrar el diálogo, `forced-colors`, 320 px. Plan original: En Bancos › Cuentas, la matriz cuenta × mes de **CB.UI.3** («N movimientos» · «Cargado sin movimientos — revisar» · «Sin estado de cuenta» · «Sin medir»), con «Subir estado de cuenta» en cada celda y arrastre de varios archivos | `diseno` + `check:pantalla` antes y después; la vista previa del paso «revisar» se ve antes de escribir |
| **CB.60** | C1 | **D2 firmada (Edgar, 2026-11-09): dos semanas en paralelo** — Tesorería sube la descarga diario y sigue llenando el libro; se compara renglón por renglón y el libro se apaga **cuenta por cuenta** cuando cuadra. **Precedencia y compuerta de retiro del libro, por cuenta × mes.** Con CSV cargado, el CSV manda y el libro queda como testigo: cada movimiento del CSV sin par en el libro y viceversa se lista. **Primera medición (2026-11-09, sólo lectura):** Edgar subió las 4 descargas en prod (STDR 1604, BTE 7744, BBVA 4885, BB 4166; 230 renglones, las 4 cuentas comprobadas solas). Contra el libro, renglón por renglón (misma cuenta, día, lado e importe): **casan 2 de 230**, los dos del 31-oct de BTE 7744; los otros 228 son del 1 al 3-nov y **el libro no tiene ningún renglón de noviembre** (llega al 30/31-oct en las 4 cuentas; última carga 5-nov). Control negativo, el mismo cruce contra el libro de 7 días antes: casa 1 renglón de $17.78. ⭐ Lo que dice: el paralelo **no se puede medir con descargas de noviembre** mientras el libro no se capture; para empezar hoy, hay que subir la descarga de **octubre** de esas cuentas, donde el libro sí está (147 a 1,324 renglones por cuenta). **El motor de conciliación sobre la descarga, sin libro (2026-11-09, Edgar: «revisa si podemos conciliar estos movimientos automáticamente con el motor»):** se corrió `runMatchTreasury` real, en seco y en sólo lectura, sustituyendo sólo el lado banco por `bank_statement_lines` (Kepler y el candado entre periodos, los reales). Salió **105 de 230** y destapó un **defecto del motor que también pega al libro**: el candado anti doble-cobro leía pareos de movimientos **borrados** — 1,029 pareos ($25M), casi todos del «11 NOVIEMBRE.xlsx» subido como octubre y borrado el 5-nov — y dejaba sus documentos de Kepler apartados para siempre. Arreglado (`whereNull('bm.deleted_at')` en el candado): pareos exactos **78 → 135** ($284K → $2.34M de $2.57M); control con importes movidos 1.3 %: **0 exactos**; sobre el libro real ago-oct, +3/+2/+3 pareos y ninguno perdido. Lo que sigue sin casar (66): comisiones de TPV y su IVA, rentas de terminal, 5 ventas con tarjeta y 1 SPEI — los mismos tipos que el libro clasifica a mano. ⚠️ **El pase con tolerancia ±$1 es ruido en importes chicos**: con importes falsos casa 63 renglones (comisiones de centavos contra documentos de cualquier sucursal); sus 26 pareos reales no cuentan como evidencia. Prueba automática del candado: **NO MEDIDA** (la medición es el corrido en seco, scratchpad `cb60-motor-descarga.js`). Desplegado el 2026-11-09 (`94d84621f`). **🔨 CB.60a — el comparador (2026-11-09):** `contra-el-libro.ts` empareja, por cuenta y día, cada movimiento de la descarga con un renglón del libro (mismo lado e importe; lo que sobra a ±3 días, declarado «fecha distinta») y exige además el mismo saldo de cierre (`cierreDelDia` de los dos lados). Veredicto por día: `cuadra` · `difiere` (nombra lo que sobra de cada lado) · `sin_libro` · `abierto` (el último día de la descarga puede estar a medias: no se juzga). `GET statement-files/contra-libro` (sólo lee, 45 días) y tabla «Contra el libro» en Estados de cuenta, con lo que difiere primero y el renglón «Cuadran con el libro» en el resumen. Pruebas: 6 unitarias (una mutación que quita el cierre las pone rojas) + 3 en base real ([11], incluida la negativa) + 2 del componente (incluida la de lectura fallida: no se pinta ningún «cuadran»). **Medido en prod, sólo lectura (136 ms):** con el libro de noviembre ya subido, **todos los días cerrados cuadran exacto** (BB 4166 01-nov, BTE 7744 31-oct y 02-nov: mismos movimientos y mismo cierre) y en los días abiertos cada movimiento del banco tiene su renglón en el libro (el libro trae más: las descargas se bajaron a media jornada). Sigue **CB.60b**: con N días seguidos que cuadran, «usar el banco» para esa cuenta (la descarga alimenta `bank_movements` y el libro deja de pedirse) **2026-11-10, con 8 cuentas subidas, dos «difiere» no eran diferencias:** (1) BTE 7133 del 9-nov: el libro se subió a las 17:23 con 1 de los 14 renglones del día → el **último día del libro**, si sólo le faltan renglones y no le sobra ninguno, queda `sin_libro` «a medias» hasta que el libro traiga un día posterior; (2) BBVA 5712 del 3-nov: BBVA asienta un cargo fechado el 3 antes que los del 2 y la cadena del día tiene dos «finales» → cuando el cierre no se puede afirmar, el día cuadra sólo si los saldos de todos sus renglones son los mismos de los dos lados (`cuadre_por: 'saldos'`, más exigente que el cierre). Pruebas con negativas; dos mutaciones las ponen rojas. En prod (servicio real, sólo lectura): **0 de 8 cuentas difieren**. El «formato no reconocido» ahora nombra a Banamex y dice cómo empieza el archivo (o si es .xls / PDF); un CSV con BOM ya se reconoce. En CB.61, reglas medidas contra la historia: «I.V.A.», «PAGO DE IVA», CFE, «TRASPASO CUENTAS PROPIAS»; «TRASPASO A CUENTA DE TERCEROS» deja de contar como cuenta propia. «RETIRO DEP. ELECTRONICO» (el libro: nómina) y «CREDITO LIQUIDO … COBRO DEL PERIODO» (el libro: comisión o traspaso, según el mes) quedan sin categoría hasta que Tesorería diga qué son. | Un mes completo en paralelo. La cuenta deja de requerir el libro cuando: diferencias CSV↔libro explicadas, y el «sin categoría» de la cuenta **no sube** contra el mismo mes con el libro (medición antes/después) |
| **CB.61** 🔨 2026-11-10 | C1 | Categoría, sucursal y beneficiario sin M/C/S: del documento casado (Kepler / PGP por clave de rastreo), traspasos por par de cuentas propias, y reglas por concepto | Medido por cuenta: % de movimientos que obtienen categoría sin el libro. Lo que no la obtiene queda `sin_clasificar` y se ve en la bandeja de CB.UI.7. **Categoría hecha (2026-11-10):** [`clasificador.ts`](../../../libs/finance/src/lib/bank/estado-de-cuenta/clasificador.ts), en orden: documento de Kepler casado (traspaso `N-A-26`/`X-A-45`, cobro `U-A-5/7/25`, pago `X-D-*` con entidad `C…` = proveedor, `GN…` = nómina) → texto del banco (IVA, comisión/tasa de descuento/renta de terminal, compra con tarjeta, servicios, traspaso, devolución) → reglas del libro que sólo miran el concepto (sólo en retiros) → depósito sin otra señal = cobranza, declarado aparte; retiro sin señal = `sin_clasificar`. El motor de reglas se separó a `classify-rules.ts` (el servicio lo re-exporta) para no copiarlo. **Medido contra la categoría del libro:** descarga real 1–3 nov, servicio en prod sólo lectura: **227 de 230 coinciden** y los 3 restantes el libro no los tiene categorizados (cuota de afiliación TPV, renta). Historia ago–oct (con el concepto del libro, que Tesorería reescribe en depósitos): **95.6 %** de 15,849; barajando los documentos de Kepler, 67 %. El documento de Kepler acierta 99.2 % donde lo hay (barajado 40 %). Lo que no coincide en la historia es sobre todo **incongruencia del libro**: «COM VTAS TDC INTER» es comisión (C=612) y el libro lo deja en compra con tarjeta por el orden de sus reglas (125); CFE/Telmex los codifica 610 = nómina (38). El pareo por importe entre cuentas propias se descartó: acierta 12 %. `contra-libro` devuelve por cuenta `categorias` (coinciden, difieren, sin categoría de cada lado, y la lista de distintas con las dos categorías). Pruebas: 6 del clasificador + 3 del comparador (negativas: sin la guarda de depósitos se pone rojo), base real `[12]` 33/33. **Sucursal, medido y pendiente:** sin documento de Kepler, el número de terminal TPV da la sucursal 1 a 1 en la descarga (5 terminales de BBVA 4885), pero la historia no lo tiene (el libro reescribe el concepto) → se aprende de los pares del paralelo; la cuenta sola sirve en pocas (44 de 54 aciertos en oct, el resto sin señal). ⚠️ **El paralelo de D2 no está corriendo:** la última descarga subida es del 5-nov. **Sucursal hecha (C1, 2026-11-10):** [`sucursal.ts`](../../../libs/finance/src/lib/bank/estado-de-cuenta/sucursal.ts). El banco no dice la sucursal (la S del libro = unidad de negocio, VERDAD §37.1) pero trae una LLAVE que pertenece a una: terminal de venta con tarjeta, afiliación, tarjeta de la empresa con que se pagó, o el concepto del banco; la S de cada llave se aprende de los pares banco↔libro de días ANTERIORES (nunca del mismo día) y sólo cuenta una llave pura vista 2 veces o más. Medido en prod con 15 cuentas (1–10 nov): aprendiendo del 1 al 5 y probando del 6 al 10, sale en 278 de 322 y acierta 272 (98 %), barajado 22 de 52; con el servicio real (aprendizaje día a día sobre los 996 renglones con S): **383 deducidas, 379 aciertos (99.0 %)**. ⛔ El documento de Kepler NO es llave: su sucursal agrupa varias unidades (Morelia Abastos 30 y su telemarketing 73) y bajaba la precisión a 93.5 %. Lo que no se deduce todavía son, sobre todo, depósitos de vendedores de telemarketing con concepto genérico (BBVA 6721, 6586, 4176): sin llave en el texto del banco. **Hallazgos del paralelo del 10-nov:** (1) la hoja «BBVA 4176» del libro trae los 6 movimientos del 9-nov DOS veces ($50,969.43 de más; las dos versiones vienen en la última carga, una con el texto del banco y otra con el concepto reescrito) → Tesorería debe borrar los repetidos; (2) BanBajío lista la comisión exenta de cada SPEI como renglón de $0.00: no se compara ni entra a la cadena de saldos (se declara `renglones_en_cero`); con eso BB 4166 y BB 854 dejan de «diferir». Estado: 66 días cuadran, 2 difieren de verdad (el duplicado de 4176 y un movimiento de 4885 anotado en otro día). **Pantalla:** la columna de categoría en «Contra el libro» todavía no |
| **CB.60b** ✅ 2026-11-11 | C0–C3 | **Usar el banco, cuenta por cuenta.** Decisiones firmadas por Edgar el 2026-11-11: **(D3)** una cuenta pasa con un botón, lo pulsa Tesorería o Edgar, nada pasa solo; **(D4)** sólo con **10 días hábiles seguidos que cuadran** y ninguno que difiera (`DIAS_PARA_USAR_EL_BANCO`; un día sin libro a la mitad corta la racha: lo que no se comparó no cuenta a favor); **(D5)** la sucursal sale de un **catálogo de llaves confirmado** (`finance.bank_branch_keys`: terminal / afiliación / tarjeta / concepto → S), que se guarda al pasar la cuenta con lo aprendido del paralelo y lo confirma quien pulsa; una llave nueva llega sin sucursal. **Hecho (C0–C2):** migración `20261111093636_cb60b_usar_el_banco` (aditiva: `bank_accounts.statement_source_since` + quién y cuándo; `classified_by` admite `banco`, porque `reclassifyAll` reescribiría las filas `rule` con las reglas del libro; la tabla del catálogo con RLS forzado); `POST statement-files/usar-el-banco` (`FINANCE_BANK_GESTIONAR`): en UNA transacción guarda el catálogo, **desde el día siguiente al último que cuadró** marca borrados sólo los renglones del libro de días que el libro no había cerrado (lo ya cerrado, con su conciliación, categoría manual o póliza, no se toca), mete a `bank_movements` la descarga desde ese día (`sync_source`/`classified_by` = `banco`, `client_uuid = banco:<line_key>`, categoría del clasificador, sucursal del catálogo; los renglones de $0.00 no entran) y fija la fecha; cada descarga guardada después entra sola; la carga del libro **no deja entrar** renglones de esa cuenta desde esa fecha y lo declara (sin el freno, un renglón del libro REVIVÍA el que se borró: upsert por contenido); el comparador ya no compara al banco contra los renglones que metió el banco. Pruebas: base real `[13]` 48/48 como `app_runtime` con RLS en un clúster temporal con las migraciones reales (la nueva aplicada dos veces); tres mutaciones (sin freno, comparar contra sí mismo, sin racha) las ponen rojas; `down` probado, y con una fila `banco` viva no quita el valor del CHECK; unitarias 154/154; arranque del módulo 13/13. **C3 (2026-11-11):** en «Contra el libro», la columna «Dejar el libro» dice por cuenta cuántos días seguidos lleva de los que pide la regla (el servidor manda `requeridos`; la pantalla no repite el 10), el botón «Usar el banco» cuando cumple (sólo con `FINANCE_BANK_GESTIONAR`), o desde cuándo lo usa; confirmar dice desde qué día, qué no se toca, cuánto acertó la sucursal en el paralelo y que no hay botón para regresar (foco en «Cancelar»); el aviso dice cuántos entraron y cuántos sin sucursal o categoría. Orden: difiere, lista, paralelo, ya pasó. Una cuenta que usa el banco se compara **sólo hasta el día anterior** (`cortaEn`, antes de parear, en los dos lados: sin el corte, sus días quedaban «sin libro» para siempre y el último del paralelo «abierto»). La carga del libro avisa qué renglones de esa cuenta no entraron. Una API sin la racha se declara «no medido», no «0 de 10». Pruebas: comparador 158/158 (tres mutaciones del corte, rojas), base real `[13]` 49/49 con su mutación roja, pantalla 17/17 + aviso del libro 5/5 (cuatro mutaciones rojas), plantillas `ngc` limpias, `check:pantalla` sin fallas nuevas en las dos pantallas tocadas. **Sin validación visual** (no hay API con CB.60b corriendo). **En prod** desde el 2026-11-11 (`/api/health` = `dd13a0261`, que incluye `a22105a7b`; la migración, en el ledger a las 13:08). **Aviso a la conciliación (2026-11-11, en código):** lo que la descarga mete a `bank_movements` y cada carga del libro emiten `pg_notify('bancos_movimientos')` DENTRO de su transacción (`aviso-bancos.ts`: un rollback no avisa), y el oyente de CB.53 escucha ese canal además del de Kepler — cierra el hueco que CB.53 dejó declarado. Probado contra base real con un `LISTEN` de verdad (rollback, rechazo y «ya estaba» no avisan; pasar, la descarga siguiente y el libro sí; 55/55, dos mutaciones rojas) y el oyente con una ráfaga = una corrida. **Falta:** desplegar el aviso y **encender `ENABLE_BANK_RECON_AVISO=true` en el worker** (CB.53, decisión de Edgar: `runMatch` escribe). Medido en prod el 2026-11-11: el oyente **nunca ha corrido** (cero latidos `bank_recon_aviso` en `analytics.cron_runs`); mientras siga apagado, lo que entra queda `pending` hasta que alguien pulse «Conciliar». Y que la primera cuenta cumpla la racha (BB 4166 llevaba 9 de 10) | Una cuenta pasa sólo con la racha; ninguna cifra cambia en las que siguen con el libro; en la que pasa, cada peso del banco entra una vez (llave por renglón) y lo cerrado del libro se conserva |
| **CB.63** 🧪 2026-11-12 | C2–C3 | **Lo que falta subir hoy** (Edgar, 2026-11-12: «se sube todos los días; que el usuario entienda qué tiene pendiente por subir»). Medido ese día a las 10:03 (prod, sólo lectura): Tesorería sube una descarga por cuenta cada mañana (8:18–9:43) y llevaba **11 de 18**; la pantalla decía «17 de 18 con descarga» (subida alguna vez) y «la más atrasada llega al 06/11», que es el día del **último movimiento**: una cuenta quieta bajada hoy se veía atrasada. **Hecho:** `GET statement-files` devuelve por cuenta `ultima_subida` (`max(created_at)`, sin tope); el resumen dice «Subidas hoy N de M» y, arriba de la franja para soltar, las que faltan **por banco** (se bajan portal por portal) con «desde el dd/MM» = día del último movimiento guardado (bajar desde ahí no deja hueco; lo encimado no se duplica). Sábado y domingo se mide contra el viernes. Una API sin `ultima_subida` deja el resumen de antes (no se afirma qué falta). **Pruebas:** 5 nuevas en `bancos-estado-banco.component.spec.ts` (22/22), 5 mutantes muertos (día en UTC, contar por último movimiento, sin fin de semana, afirmar sin el dato, sin orden). **NO MEDIDO:** días feriados (cuentan como hábiles) · sin validación visual en la pantalla viva | Con la pantalla en prod, a media mañana: la lista nombra exactamente las cuentas sin archivo de ese día (contrastar con `bank_statement_files.created_at`) y desaparece cuando se suben todas |
| **CB.64** 🧪 2026-11-12 | C1–C3 | **La descarga dentro de Movimientos: una sola interfaz** (Edgar, 2026-11-12: «¿dónde veo los movimientos de la carga?» → «hay que hacerlo una sola interfaz» → «solo existe cuentas y los movimientos sea ahora una ventana»). Medido ese día (prod, sólo lectura): 1,974 renglones de descarga guardados (17 cuentas, 31/10–12/11) y **ninguno visible**: Movimientos sólo pinta el libro, y la descarga entra ahí únicamente al «usar el banco» (CB.60b), que ninguna cuenta ha hecho. Además la lista salía del día 1 hacia adelante con tope de 500: los últimos días quedaban fuera. **Hecho:** `GET finance/bank/movements` (con `period`) trae en la MISMA lista los renglones de la descarga que el libro no tiene (`fuente: 'descarga'`, con `motivo`: el libro no llega · no tiene ese día · falta en el libro), y cada renglón del libro dice `en_descarga` (lo trae · no lo trae dentro de un archivo subido · sin juicio). El pareo es el de la compuerta (`parear`, extraído de `compararContraElLibro`: mismo lado e importe, mismo día y luego ±3; sin $0.00; respeta el corte de CB.60b) → `descargaEnMovimientos` + `leerDescargaDelPeriodo`. Sólo lee; no escribe en `bank_movements`. Orden: **del más nuevo al más viejo**. Filtro `contra_descarga` (`solo_descarga` · `no_trae`); con un filtro de categoría, grupo, «sin clasificar» o conciliación la descarga no entra (no está clasificada ni conciliada). Pantalla: arriba de la tabla una línea «Descarga del banco: N que el libro no tiene · M del libro que el banco no trae · K coinciden» (cada número filtra y se recorre), columna «Descarga» (✓ / «no viene» / «sólo ahí»), la fila de la descarga sombreada con su porqué en la celda de categoría y su detalle (referencia, saldo del banco, quién y cuándo la subió, qué hacer). **Movimientos deja de ser pestaña: es una VENTANA** (`app-side-peek mode="window"`, la de Reposición y Arqueos) que se abre sin cambiar la vista de abajo: desde **Cuentas** (clic en la cuenta; «Ver todos los movimientos»; «N sin clasificar», el número que vivía en la pestaña), desde las acciones del **Cierre** (sin clasificar, traspasos) y desde un **archivo subido** en Estados de cuenta. Un enlace viejo `?view=movimientos` cae en Cuentas con la ventana abierta. Cerrada, no se piden movimientos (antes se cargaban con cada periodo aunque nadie los viera). El detalle de un movimiento se despliega **bajo su fila**, no en otro panel encima: dos paneles anidados se cierran juntos con Esc y sueltan el scroll de la página. La ventana declara cargando y error (`movError` existía y nadie lo pintaba). El Excel de Movimientos lleva la columna «Descarga» y su «Conciliado» deja de decir «No» en todos (leía un campo que no existe). **Cinco preguntas:** (1) lo más nuevo arriba y, antes de la tabla, cuánto de la descarga falta en el libro; (2) no se ven los renglones en $0.00 ni el juicio día por día (sigue en Estados de cuenta, es la compuerta para dejar el libro); (3) cada número filtra a su lista, cada fila abre su detalle con teclado, la marca ✓ tiene texto para lector y el color nunca va solo; (4) liga Estados de cuenta → Movimientos de la cuenta, y cuando llega el libro la fila de la descarga se vuelve su renglón con ✓; (5) los movimientos son el detalle de una cuenta: viven en una ventana de Cuentas, no en una pestaña aparte. **Antes/después (noviembre, prod):** la lista pasa de 1,785 a 2,218 movimientos (433 de la descarga: 429 «el libro no llega», 4 «falta en el libro»); 25 del libro que la descarga no trae; 1,529 coinciden; los filtros dan 433 y 25 (se recorren). Consulta real en prod: 140–300 ms. **Pruebas:** `contra-el-libro.spec` 35/35 (9 nuevas), `bancos-movimientos.component.spec` 10/10 (nuevo), `finanzas-bancos.ventana-movimientos.spec` 6/6 (nuevo), los 7 de Bancos 65/65, `test-newdb-bank-estado-de-cuenta` 72/72 contra Postgres real con `app_runtime` y RLS (14 nuevas, bloque [12b]; la búsqueda se prueba con un ILIKE en lugar del motor, que necesita f_unaccent y pg_trgm). 25 mutantes muertos (7 de la función, 8 del componente, 5 de la ventana, 5 del servicio; la cuenta se filtra dos veces y por eso se mata quitando las dos). `ngc`, `check:templates/estilos/tokens/cifra/teclado` verdes; `check:pantalla` sin fallas nuevas en Bancos. **NO MEDIDO:** sin validación visual en la pantalla viva (la ventana a 1240 px con la tabla y el detalle desplegado) · el cambio de orden lo nota quien estaba acostumbrado al día 1 arriba | En prod: Movimientos de noviembre muestra arriba los del día con su marca, «N que el libro no tiene» filtra a N filas, y cuando el libro llega a un día sus filas de la descarga pasan a ser del libro con ✓ |
| **CB.65** 🧪 2026-11-12 | C1–C3 | **Lo de la descarga trae su categoría** (Edgar, 2026-11-12, viendo la ventana de Movimientos: «hay que asignarles una categoría»). Hasta CB.64 un renglón que sólo está en la descarga decía en «Categoría» por qué el libro no lo tiene. Ahora lleva la categoría del clasificador de CB.61 con el texto del banco (`leerDescargaDelPeriodo` → `clasificarRenglon`), **la misma función y la misma entrada con que «usar el banco» la escribe en `bank_movements`**: lo que la ventana muestra es lo que entra. Las reglas del libro se leen con una sola función (`leerReglaDelLibro`), que ahora usa también `EstadoDeCuentaService` (antes tenía su copia). El porqué pasa a la columna «Descarga» (falta en el libro · el libro aún no llega · el libro no tiene ese día). El detalle dice quién la puso (el texto del banco · depósito sin otra señal = cobranza · regla del libro). Los filtros de **categoría y grupo** alcanzan a la descarga; «sin clasificar» y conciliación siguen siendo del libro (es trabajo sobre el libro: un renglón de la descarga no se reclasifica aquí), y lo que el texto no identifica dice «el banco no dice qué es» —al usar el banco entra «sin clasificar» para asignarla a mano. **Medido en prod (sólo lectura, 2026-11-12, descarga 31-oct a 12-nov, 17 cuentas):** contra la categoría que el libro le puso al mismo movimiento, sólo con el texto del banco y sin su documento de Kepler, **acierta 94.2 %** de 1,526 pares que el libro categoriza; control con los conceptos barajados entre renglones del mismo lado: **62.2 %** (el piso lo da «depósito = cobranza»). Lo que falla: 28 retiros que el libro llama compra de mercancía y 12 de nómina quedan sin categoría (sin documento no hay señal), y 20 «COM VTAS TDC» que el libro deja en compra con tarjeta (la incongruencia del libro ya medida en CB.61). De los **433 renglones que hoy sólo están en la descarga, 393 salen con categoría** (253 depósitos como cobranza, 48 IVA, 47 comisión bancaria, 40 compra con tarjeta, 5 otros) **y 40 no**. Con el servicio real (prod, sólo lectura): noviembre, todas las cuentas, **294 ms** (419 de la descarga en la primera página de 1,000); filtrar «Comisión bancaria» trae sus 47 de la descarga junto a los 259 del libro; «sin clasificar» sigue trayendo sólo los 31 del libro. Mutantes del lado servidor, en un espejo fuera del árbol: **6 de 6 muertos** (filtro de categoría, de grupo, la fila sin categoría, sin quién la puso, clasificar sin el texto, la descarga en «sin clasificar»); los de la pantalla no se mutaron (sus pruebas afirman los textos). Pruebas: componente (categoría en su columna, porqué en «Descarga», detalle con quién la puso; negativa: sin categoría no se pinta «sin clasificar»); base real `[12b]` (categoría y fuente de cada renglón; filtros por categoría y grupo; negativa: una categoría que la descarga no tiene no trae ninguno). Asignar a mano la categoría de un renglón que sólo está en la descarga: **no** se hizo — no está en el libro; escribirla ahí se perdería o se duplicaría cuando el libro lo traiga. Sin validación visual. | Visto en la pantalla viva: un renglón de la descarga con su categoría, el porqué en «Descarga», y el filtro por categoría trayéndolo |
| **CB.66** 🔨 2026-11-12 | C1 | **La categoría por el documento de Kepler también para lo que viene del banco** (Edgar, 2026-11-12: «deberían generarse ya categorizados por un motor inteligente»). **Medido (prod, sólo lectura, motor real en seco sobre la descarga):** el motor casa 1,034 de 1,962 renglones de noviembre en 0.45 s. En los pares con el libro, sumar el documento al texto baja los sin categoría de 54 a 18 y no agrega errores (acierto **94.2 % → 96.6 %**). Pero de los **40 que hoy sólo están en la descarga sin categoría, el documento rescata 5** (traspasos): los otros 35 (13 «PAGO TRANSFERENCIA SPEI», 9 «PAGO CHEQUE EFECTIVO», 4 «PAGO CUENTA DE TERCERO», 3 «SPEI ENVIADO CITI», 3 «Doc. Pagado por Cámara»…) no tienen todavía documento en Kepler: 415 de los 433 son de días que el libro aún no trae, y el pago se asienta en Kepler después. ⭐ Por eso la categoría por documento tiene que llegar **cuando llega el documento** (por evento, CB.53), no al subir el archivo: diseño propuesto — al casar el motor un movimiento que entró del banco (`sync_source = banco`) **sin categoría**, toma la del documento (`classified_by = banco`; nunca pisa una manual). Sin migración. | Medido antes/después en una cuenta que use el banco: los «sin clasificar» bajan al llegar los documentos; prueba en base real con el payload del motor |
| **CB.67** 🧪 2026-11-12 · regla reemplazada por CB.73 (2026-11-17) | C1–C3 | **El libro deja de existir: todas las cuentas pasan al banco sin el paralelo** (Edgar, 2026-11-12: «el libro ya no va a existir» → opción 2, sobre la D2 del 9-nov). Medido ese día (prod, sólo lectura): **ninguna de las 17 cuentas cumplía los 10 días** (la mejor, BB 4166, 9; cinco en 0) y sin libro nunca los cumplirían. Regla nueva (`corteSinParalelo`, pura): sin la racha, el banco manda desde el **último día del libro** (ese día se reemplaza completo: puede estar a medias), sólo si la descarga lo cubre de ahí en adelante **sin hueco**; si no, «Usar el banco» se niega y dice qué falta bajar. Las fechas futuras del libro no cuentan como su último día (BTE 7744 tiene 17 renglones fechados 6-ago-2027: se borran al pasar, el banco trae los reales). Con la racha cumplida sigue la regla de CB.60b. **Simulado en prod (sólo lectura):** 14 de 17 pasan hoy (166 renglones del libro reemplazados por 561 del banco, 46 sin categoría); no pasan **BB 3660** (el libro llega al 31-ago y la descarga empieza el 3-nov), **STDR 1621** (falta del 4 al 9-nov) y BTE 7744 sí pasa sin contar las fechas de 2027. STDR 2169 pasa con 25 de 50 sin categoría (el texto de Santander dice poco). Pantalla: la columna «Dejar el libro» dice «puede usar el banco» o «no puede: <qué falta bajar>»; la confirmación dice que es sin paralelo y desde qué día. Pruebas: 6 unitarias de la regla (4 negativas), 1 del componente (negativa: con hueco no hay botón ni se puede pedir), base real `[13]` 82/82 (negativa: con hueco no escribe nada; la fecha futura no cuenta); mutantes en espejo fuera del árbol: **4 de 4 muertos**. Sin validación visual. Pendiente de desplegar: hay 4 migraciones ajenas por aplicar.  **Re-medido el 2026-11-17 (prod, sólo lectura, con la función real `corteSinParalelo` empaquetada y las consultas de `compararEn`):** **0 de 18 cuentas pasadas.** Pasarían hoy 13; lo que se reemplaza del libro (172 renglones) lo categorizó la regla y ninguno tiene cliente declarado; 103 están casados con Kepler y se vuelven a casar al entrar el banco (CB.53). No pasan: **BB 854** (falta el 11-nov: el saldo con que abre el 12 no es el del cierre del 10), **BB 3660** (falta del 7 al 11-nov, el saldo tampoco sigue; su libro se quedó en el 31-ago), **BB 506** y **STDR 1621** (días sin movimientos: el saldo sí sigue, pero en una cuenta de paso eso no prueba que no falte nada) y **STDR 5565** (nunca se subió descarga; libro al 3-ago). ⚠️ **Defecto:** el rango de cada archivo es su primer y último movimiento (`revisarEn`), no el periodo que se pidió al banco, así que un día quieto parece hueco: la descarga subida el 17-nov bloqueó a BB 506, que pasaba el 12-nov, y el motivo («falta bajar del 8 al 10») lleva a bajar justo los días sin movimientos, que no cierran nada. Arreglo propuesto: CB.72. | Las 14 cuentas pasadas en prod; BB 3660 y STDR 1621 con su descarga completa |
| **CB.68** ✅ 2026-11-14 (en prod `9d3bef3ad`) | C2–C3 | **El Cierre no dice «Sin datos» mientras carga, y dice hasta qué día ve** (auditoría de `/finanzas/bancos?view=cierre&period=2026-11`, Edgar: «hagámoslo»). Medido en prod (sólo lectura, identidad 7688376744939610156): el esqueleto se quitaba con `concentrado` (~80 ms) y el Cierre esperaba a `diagnostico` (1.0–1.3 s prom., máx 4.4 s, 184 cargas en 14 días): en ese hueco pintaba «Sin datos para 2026-11. Sube un estado de cuenta» con 1,785 movimientos en el mes; al cambiar de periodo mostraba el diagnóstico del mes anterior con el rótulo del nuevo. El veredicto de noviembre llegaba al 10/11 (último libro) con las descargas ya al 13/11 y nada lo decía. **Hecho:** (1) `diagCargando` en el shell: esqueleto propio del Cierre hasta que llega el diagnóstico, y el del periodo anterior se limpia; (2) `diagnostico.movimientos_hasta` (`to_char(MAX(movement_date))`) y la línea «Cuenta los movimientos cargados hasta el DD/MM.» bajo el veredicto; (3) «N cosa(s) por resolver» → «N pendientes para que cuadre»; (4) cuenta sin movimientos: por su alias (`BB 3660`, el mismo nombre del aviso de descargas, antes «BBAJIO 3660»), la acción dice la causa que más pasa (hoja del libro con otro nombre: así lleva BB 3660 sep–nov, CB.60) o «Usar el banco», y «Configuración» en vez de «Admin»; el botón dice «Subir libro» (abre el libro, no la descarga); la acción de traspasos sólo nombra cuentas de banco (FACTORAJE no explica un traspaso). **Pruebas:** `finanzas-bancos.cierre-carga.spec.ts` 4/4, con negativa (quitar la rama de carga → rojo); SQL nuevo ejercido en prod sólo lectura (`hasta`=2026-11-10; periodo vacío → null; alias BB 3660). `ngc` 0 errores; `check:templates` y `check:pantalla` sin falla nueva. **Sin validación visual** (la sesión del navegador había expirado). **Queda de la auditoría:** traspasos Δ $150k con evidencia de $55k (Δ TI contra TE, huérfano contra cualquier movimiento); «sin clasificar» manda a Kepler y la suite no ofrece clasificar (PATCH/reglas existen sin pantalla); Kepler fuera del veredicto (`reconciliation.accounts` siempre vacío); `diagnostico` recalcula `balances` y `reconciliation` | Esqueleto mientras carga, nunca «Sin datos» con el mes lleno; la fecha de cobertura junto al veredicto; un solo nombre por cuenta |
| **CB.69** ✅ 2026-11-14 (en prod `9d3bef3ad`) | C1 | **Los traspasos sin pareja explican la diferencia completa** (auditoría del Cierre, Edgar: «sigue»). Medido en prod (sólo lectura): en 2026-11 los TI/TE no neteaban por $150,000 y el Cierre nombraba un huérfano de $55,000. Los dos sin pareja eran `03/11 BB 4166 +95,000 «ENTRE CTAS 366»` y `06/11 STDR 2169 +55,000 «DE BB 366»` (los dos de BB 3660, que no entró al libro). La consulta vieja no gastaba la pareja (el TE `06/11 BB 854 −95,000` era espejo de dos TI) y buscaba el espejo entre cualquier movimiento mientras la diferencia se mide sólo entre TI y TE. **Hecho:** `traspasos-sin-pareja.ts` (función pura): mismo universo que `balances().traspasos`, 1 a 1, primero las parejas cuyo concepto nombra la otra cuenta (número completo: «506» no se lee en «5065»), después por importe y fecha más cercana (±3 días); por construcción, sueltos = diferencia. El Cierre muestra hasta 8 y «y N más» con su importe, dice si suman exactamente la diferencia (o cuánto no se pudo atribuir), y si la lectura falla lo declara en vez de callar la evidencia. «Δ» → «una diferencia de». **Antes/después en 11 periodos (2026-01…11):** el nuevo explica el 100 % en los 11; el viejo, ninguno de los 8 con diferencia (abr: $3.6M de $8.7M; jul: $98.6k de −$489.6k; ago: +$250k contra −$122k). **Pruebas:** spec 6/6; dos mutantes muertos (sin el 1 a 1 → 5 rojas; sin la pasada por nombre → 3 rojas, noviembre incluido); 183/183 de `bank`; `tsc` del lib sin errores nuevos (los mismos 39 de entorno). Endpoint de sólo lectura | La suma de los traspasos sin pareja es igual a la diferencia TI − TE en todo periodo |
| **CB.70** ✅ 2026-11-14 (en prod `9d3bef3ad`; sin validación visual) | C3 | **Un egreso sin categoría se categoriza en Bancos, con la pieza del puente** (Edgar: «ambas» — categorizar desde Movimientos y que el Cierre diga dónde). Medido en prod (sólo lectura): de los 31 sin clasificar de 2026-11, **30 son egresos ($762,621)** y 1 depósito ($6,500); el Cierre mandaba a «buscarlo en Kepler», que no le pone categoría al movimiento. ⭐ **No nace un segundo clasificador:** ya existía `[CP.8.80]` (puente ContPAQi: categoriza en el renglón y deja la regla por beneficiario, con vista previa, rechazos y prueba contra base real `test-newdb-contpaqi-categorizar.js`), y CB.UI.7 ya pedía llevar el «sin categoría» de Bancos ahí. Su formulario se sacó a `shared/components/categorizar-egreso/` (componente + las tres llamadas + tipos; el servicio del puente los reexporta) y lo usan **el puente y la ventana de Movimientos**: mismo endpoint, mismo cuerpo `{ categoria, beneficiario? }`, mismo permiso `FISCAL_CONTPAQI_BRIDGE_CATEGORIZAR`. En Movimientos, el detalle de un egreso del libro sin categoría ofrece «Categorizar»; sin el permiso dice quién lo hace; un depósito dice que se corrige con su código en el libro (el motor sólo categoriza egresos); al guardar se recargan la lista y el Cierre. La acción del Cierre lo dice, y la evidencia ya no muestra «Cód — · "(sin concepto)…"» (11 de 31, $278,842) sino «Sin código ni concepto en el libro». **Pruebas:** `bancos-movimientos.categorizar.spec.ts` 5/5 (cuerpo enviado, sin previa no guarda, sin permiso, depósito, descarga/categorizado); mutante muerto (sin la compuerta de permiso → rojo); 120/120 de Bancos + puente; `ngc` 0 errores; `check:pantalla`, `check:cifra`, `check:estilos`, `check:tokens`, `check:templates` sin falla nueva; `tsc` del lib sin errores nuevos. La escritura es la de CP.8.80, ya ejercida contra base real en `pruebas-db` con el mismo cuerpo. **Sin validación visual.** **Permiso (Edgar, 2026-11-13: «si, dale»):** `FISCAL_CONTPAQI_BRIDGE_CATEGORIZAR` también a `finanzas_operativo` (8 personas) y `tesoreria` (2), mig `20261113172620` (✅ **aplicada en prod el 2026-11-13**, batch 1178, con `aplicar-migracion.sh`; verificado en sólo lectura: los dos roles con `_CATEGORIZAR` en true y sin `_VER`. `MATRIZ_ACCESOS.md` regenerada: los muestra con «G» en la columna del puente porque `_CATEGORIZAR` cuelga de su `manage`; no ven el puente). No se les da `_VER` del puente: las dos lecturas de la pieza (categorías y vista previa) pasan a `@RequireAnyPermission(_VER, _CATEGORIZAR)`; `contpaqi-categorizar-permisos.spec.ts` 4/4 con el guard real (sólo `_CATEGORIZAR` lee y categoriza pero NO ve `lotes`; sólo `_VER` lee y no categoriza; sin ninguno no lee) y mutante muerto. Ejecución del archivo de migración: **NO MEDIDA** (sin base local; el `up` verifica sus 2 roles y truena si no). | Desde el Cierre, «Ver sin clasificar» → detalle → «Categorizar» deja el egreso con categoría y el contador del Cierre baja |
| **CB.71** 🧪 2026-11-14 · en prod `5b9d9af58` (2026-11-17; falta medir la latencia) | C2–C3 | **El Cierre deja de pedir la conciliación entera, y dice que no compara contra Kepler** (lo que quedaba de la auditoría del Cierre; Edgar: «sigue con lo tuyo»). Medido en prod (sólo lectura, identidad 7688376744939610156, mediana de 3 vueltas, 2026-10 y 2026-11): el diagnóstico llamaba a `reconciliation()` sólo para leer `recon.accounts` —vacío por diseño desde CB.13— y `recon.cash`; eso eran **~400–445 ms de SQL por carga** (la vista `analytics.caja_general_movimientos` sola, 230–300 ms) de **~680–720 ms** en total. El endpoint promediaba 1.0–1.3 s del 7 al 13-nov (`analytics.ui_usage`) y el 14-nov 436 ms sin cambio de código que lo explique (sábado). Se retira la llamada y lo que colgaba de ella sin activarse nunca: el renglón `kepler_pnl`, su evidencia por mayor y los dos `aviso_conciliar`. **Veracidad:** el campo `tiene_balanza_kepler` alimentaba la nota «la balanza de Kepler no está cargada, así que el cruce contable no se está evaluando», que hacía creer que con balanza el Cierre sí cruzaba contra Kepler; se va, y la nota fija dice «Este cierre no compara contra Kepler: eso se hace en Conciliación». El SQL que queda suma ~235–280 ms. Pruebas: vitest de Bancos 66/66 (nueva `[CB.71]`: la frase está y la nota vieja no); `tsc --noEmit` de `libs/finance` 39 = 39 errores previos (TS1272), ninguno nuevo; `check:pantalla` 0 nuevas antes y después. ⚠️ Mutante de la prueba **no corrido** (no se muta el árbol compartido); latencia del endpoint después del despliegue **NO MEDIDA** todavía. Queda para Edgar: si el Cierre debe cruzar contra Kepler (hoy no, por decisión de CB.13). | Al abrir el Cierre, `GET /finance/bank/diagnostico` promedia < 500 ms en `ui_usage` y la nota no menciona una balanza |
| **CB.72** ❌ 2026-11-17 reemplazado por CB.73 el mismo día (no llegó a prod) | C1 | **El aviso de «Dejar el libro» pide el archivo que cierra el hueco, no los días quietos** (Edgar: «hazlo»). Medido en prod (sólo lectura, la función real empaquetada con las consultas de `compararEn`): el rango de cada archivo es su primer y su último movimiento (`revisarEn`), no el periodo que se pidió al banco, así que un día sin movimientos se ve como hueco. La descarga subida el 17-nov bloqueó a BB 506, que pasaba el 12-nov, y el aviso («falta bajar del 8 al 10») mandaba a bajar justo esos días, que salen sin movimientos y no cierran nada. **Hecho:** `corteSinParalelo` dice «baja un solo archivo del <último día con movimientos antes del hueco, o el último del libro> a hoy», con fechas dd/MM (el año sólo si no es el de hoy) y el día suelto en singular. Qué cuenta pasa no cambia: 13 de 18, igual que antes del cambio. ⛔ Un hueco no se da por quieto porque el saldo siga igual: en una cuenta de paso una entrada y una salida iguales lo dejan igual. **Pruebas:** 4 casos de prod (BB 506, BB 854, STDR 1621 y cambio de año) que **siguen el aviso** con un archivo cuyo rango es su primer y su último movimiento y comprueban que la cuenta pasa, con control: lo que pedía el aviso viejo deja el hueco. La spec contra la función vieja: 8 rojas. 2 mutantes fuera del árbol, muertos también sin las aserciones de texto. `tsc` de `libs/finance`: sin errores nuevos (39 = 39). NO MEDIDO: sin validación visual. | Las 5 cuentas que no pasan dicen en «Dejar el libro» desde qué día bajar; al subir ese archivo, BB 506 y STDR 1621 pasan |
| **CB.73** 🧪 2026-11-17 | C1–C3 | **«Cuadre» en vez de «Contra el libro»: una cuenta usa el banco cuando su descarga cuadra por saldos** (Edgar, 2026-11-17: «ahora hay que usar cuadre en vez de usar el libro, usa los estados de cuenta nuevos»). El libro se cargó por última vez el 9-nov y ninguna de las 18 cuentas había pasado al banco: la regla de CB.67 (manda desde el último día del libro si la descarga lo cubre) dependía del libro y confundía días quietos con huecos (CB.72). **La regla nueva** ([`cuadre-de-la-descarga.ts`](../../../libs/finance/src/lib/bank/estado-de-cuenta/cuadre-de-la-descarga.ts), pura): la descarga cuadra si **cada archivo abre en el saldo con que la cuenta ya iba** (si empieza después del último día cubierto, en el saldo de cierre: los días de en medio no tuvieron movimientos; si se encima, en un saldo por el que la cuenta pasó esa semana) y **la primera abre en el saldo con que la cuenta cerró antes** (el testigo: el cierre del libro el último día anterior, reconstruido por la cadena; sin testigo cuadra y se declara). El banco manda desde el **primer día de la descarga** (la fecha más vieja de sus renglones: BBVA pone primero un cargo del 03 y después los abonos del 02). Por archivo y no por renglón ni por día, medido: por renglón salían 46 roturas falsas (`seq` es del archivo) y por día BBVA 5712 salía rota. ⛔ No ve renglones que falten y se anulen entre sí (una entrada y una salida iguales): el mismo límite del estado de cuenta del banco, declarado en la pantalla. **Medido en prod (sólo lectura, la función real empaquetada):** pueden pasar **14 de 18**; no pasan BB 854 (falta el 11-nov), BB 3660 (falta del 7 al 11-nov, y abre en otro saldo que el último del libro), STDR 1604 (falta del 4 al 9-nov: con la regla de CB.67 pasaba y esos días, que sólo tiene el libro, se habrían borrado) y STDR 5565 (sin descarga). Lo que se reemplaza del libro (desde el primer día de cada descarga) lo categorizó la regla, sin cliente declarado. **Hecho:** C2 `GET statement-files/cuadre` (todas las cuentas activas) y `usarElBanco` decide por el cuadre (ya no por la racha de 10 días ni por el último día del libro); `corteSinParalelo` se retira. C3: en Estados de cuenta, «Contra el libro» (día por día, «sin libro», «abierto», «Dejar el libro») pasa a ser **«Cuadre»**: Cuenta · Descarga · Cuadre (en palabras, con el día y los dos saldos y desde dónde bajar un solo archivo) · Usar el banco; primero lo que no cuadra. **Pruebas:** 10 unitarias de la regla con casos de prod (5 negativas); 5 mutantes fuera del árbol, muertos; la pantalla 20/20 (6 negativas); `check:pantalla` 0 nuevas antes y después; `check:templates` y tipos de plantillas en verde (api, view, portal, vendor); `tsc` de `libs/finance` 39 = 39. La prueba contra base real (`test-newdb-bank-estado-de-cuenta.js` [13]: entrada que no cuadra y hueco entre descargas no escriben nada, la que cuadra pasa desde su primer día, la que ya usa el banco sigue cuadrando) está **reescrita y NO MEDIDA**: el clúster local no tiene pgvector; corre en `pruebas-db` del CI. NO MEDIDO también: validación visual; arranque de la API con el `GET` nuevo (sin parámetros inyectados). | En prod: «Cuadre» lista las 18 cuentas, con botón sólo donde cuadra y desde qué día bajar donde no; `pruebas-db` en verde para [13]; al pasar una cuenta, Movimientos trae la descarga desde su primer día |

**Lo que se gana (por qué vale el esfuerzo):** (1) Tesorería deja de copiar del portal al Excel; (2) la clave
de rastreo y la referencia permiten **casar por identidad** (pago a proveedor de PGP, depósito de cliente) en
lugar de por importe; (3) el saldo del banco es el árbitro de que no falta ninguna fila; (4) durante la
transición, CSV y libro son dos implementaciones del mismo dato y sus diferencias son errores de captura.

**Medido en prod, sólo lectura (2026-11-05, ago–oct 2026, cuentas de banco, sin Caja General):** de
**15,862 movimientos**, **10,851 (68 %) ya están casados con un documento de Kepler** (`bank_recon_matches`):
para ésos, M/C/S del libro son redundantes —el documento ya trae sucursal, cuenta y tipo—. Son ~3/4 del
dinero. El resto, **5,011 movimientos**, sin documento de Kepler:

| Grupo (según el libro) | Movs | Cómo se obtendría sin el libro |
|---|---:|---|
| Ingreso | 2,815 | El banco agrupa o es de otro mes (CB.50): casar por referencia / agrupación, no por importe |
| Gasto | 1,738 | Comisiones, terminal, servicios: reglas por concepto (CB.52/CB.54) — poco dinero, muchos renglones |
| Traspaso | 143 | Par de cuentas propias (mismo importe, misma clave de rastreo) |
| Compra | 137 | PGP / pago a proveedor por clave de rastreo |
| Sin clasificar / devolución / factoraje / financiero | 178 | A medir en CB.61 |

⚠️ El pareo con Kepler **casi** no depende del libro: sólo usa la categoría para excluir factoraje y, en la
segunda pasada, traspasos. CB.61 debe dar esa categoría antes de retirar el libro de una cuenta.
**Meta fijada por Edgar (2026-11-05): cubrir el 100 % del libro y que deje de llenarse a mano.** Inventario
de lo que el libro aporta y de dónde sale cada pieza sin él:

| Pieza del libro | Fuente sin captura | Estado (medido 2026-11-05, ago–oct) |
|---|---|---|
| Renglones de las 18 cuentas (fecha, concepto, importe, saldo) | Export del banco (CB.55–CB.58) | ⚠️ bloqueado: sin muestras |
| **M → grupo**, movimientos casados con Kepler (68 %) | Tipo de documento de Kepler | `N-A-26`→traspaso 871/893 · `U-A-5/7/25`→ingreso 4,804/4,810 · `X-D-60`→compra 12/13 · **`X-D-25/26`→gasto 4,477 o compra 474: el tipo NO los separa** — falta medir si el beneficiario / cuenta de Kepler sí |
| M → grupo, sin documento de Kepler (32 %) | Reglas por concepto, par de cuentas propias, PGP por rastreo | A medir (CB.61) |
| **C** | **No es cuenta contable de ningún sistema** (refutado contra ContPAQi, Kepler y Control): clave propia de Tesorería. Su significado se deduce del concepto del banco (`147` IVA de comisión, `612` comisión/tasa de descuento, `613` compra con tarjeta) y del documento de Kepler (`102` cobranza, `510` pago a proveedor); `610` (nómina y pagos a personas) necesita al beneficiario | ✅ Resuelto — [VERDAD_ABSOLUTA §37.2](../../VERDAD_ABSOLUTA.md). No se reproduce C: se deriva la categoría |
| **S** | **La unidad de negocio** (sucursal o canal) con los códigos de almacén de Control = segmentos de `kdc3` (`10` PH, `30` Morelia Abastos, `50` Canindo, `70` TLMK PH, `73` TLMK Morelia…). Se deriva de la sucursal del documento de Kepler casado | ✅ Resuelto — [VERDAD_ABSOLUTA §37.1](../../VERDAD_ABSOLUTA.md): coincide en 90.3 % de los depósitos (99.1 % del dinero) contra 18.6–21.2 % barajada. En gastos, sólo contra catálogo |
| Hojas CONCENTRADO / RESUMEN DE SALDOS / MOVIMIENTOS GENERAL | Ya las calcula Bancos (`concentrado`, `balances`) | Derivadas: sobran en cuanto existan los renglones |
| Hoja POR IDENTIFICAR | Bancos › control de ingresos (`ingresosControl`) | Derivada |
| Hoja FACTORAJE | Estado de cuenta de la factorera (no es banco) | Sin muestra: pedirla junto con CB.55 |
| Hoja CAJA GENERAL | Libro de efectivo (fase LE, ventanilla) | Fuera de esta fase; el 100 % del libro exige que LE la cubra |

**Muestras recibidas (2026-11-05, Tesorería; viven fuera del repo).** 4 de 5 bancos, **de noviembre, no de
octubre**; falta Banamex. Las 4 se leen y **su saldo corrido encadena sin un eslabón roto** (saldo anterior ±
movimiento = saldo del renglón):

| Banco | Formato | Orden | Trae la cuenta | Lo que trae además | Ojo |
|---|---|---|---|---|---|
| Santander | CSV, coma; valores con apóstrofo (`'65507301604`) | viejo→nuevo | ✅ en cada renglón (→ 1604) | **hora, referencia, clave de rastreo, CLABE, RFC y nombre de ordenante y beneficiario** | el más rico |
| Banorte | CSV Latin-1, fin de línea **sólo CR**, `$` y comas en importes, fecha `31/Oct./2026` | viejo→nuevo | ❌ (identificada por saldo: **BTE 7744**) | rastreo, CLABE, RFC y referencia **dentro del concepto** | |
| BBVA | `.exp` de texto, tabuladores, Latin-1, fecha `03-11-2026` | **nuevo→viejo** | ❌ | sólo concepto/referencia | sin rastreo |
| BanBajío | `.xlsx` con encabezado de 9 filas y **totales declarados** (n, cargos, abonos: coinciden con la suma) | **nuevo→viejo** | ❌ (sólo número de cliente) | hora, recibo, RFC/tarjeta en el concepto | |

Consecuencias para CB.57/CB.58: (1) **la cuenta no siempre viene en el archivo** → se elige al subir, y el
sistema la confirma porque el saldo inicial del archivo debe ser el último saldo conocido de esa cuenta; (2) el
orden no es fijo → el lector prueba los dos y se queda con el que encadena; (3) Banorte casó con el libro: sus
dos depósitos del 31-oct ($180,139.01) están en BTE 7744 con el mismo saldo. **El libro aún no tiene noviembre**
(último cargado: octubre) mientras el banco ya trae el 3-nov: el export es más fresco que la captura.
**Las muestras contra Kepler (sólo lectura, cuenta + importe exacto + dirección + fecha ±3 días, sin reusar
documento; placebo = el mismo pareo contra otra cuenta del mismo banco):** BanBajío 9/10 (placebo 0) · Banorte
8/21 (placebo 0) · Santander 2/19 (placebo 0) · BBVA 25/180, **todos en la 4885 y cero en las otras cinco
BBVA** → la cuenta del `.exp` queda identificada sin que el archivo la diga (BanBajío, por continuidad de
saldo: su saldo inicial es exactamente el último del libro en BB 4166). Lo que no casa, por clase (leída
**sólo del concepto del banco**):
- **Comisiones e IVA del banco** (139 renglones, poco dinero): Kepler no las registra renglón por renglón;
  se clasifican por concepto (renta de terminal, cuota de afiliación TPV, tasa de descuento, IVA).
- **Efectivo por traslado de valores:** Santander recibe **un** depósito partido en 3 renglones con la **misma
  referencia** y la misma hora, mientras Kepler registra un documento por sucursal y corte (CB.50, «el banco
  agrupa»). La referencia —que el libro no tiene— permite agrupar antes de casar.
- **Ventas TPV** (BBVA): 25 de 60 casan; el resto, a medir con más días (Kepler puede agruparlas por corte).
- **Depósitos de clientes por nombre** (Banorte, «DULCERIA LOS ALTOS …»): cobranza aún sin documento en Kepler.
Ningún renglón de la muestra se quedó sin clase legible: el tipo (M) sale del concepto del banco. Muestra de
un día: confirma el mecanismo, no mide la cobertura; la cobertura se mide con octubre completo contra el libro.

⚠️ **Hallazgo:** 17 renglones de BTE 7744 ($1.43 M) están en el libro con fecha **2027-08-06** (vienen del
Sheet); con fecha futura quedan fuera de todo reporte. No se determinó si es captura o lector.

**Cómo se demuestra el 100 % sin apostar:** el clasificador sin libro (CB.61) corre **en sombra** sobre los
meses que sí tienen libro y se compara renglón por renglón contra la captura manual (dos implementaciones
del mismo dato). Una cuenta deja de pedir el libro cuando, con su export del banco cargado, la sombra
coincide con la captura y lo que no coincide está explicado. El libro se retira cuenta por cuenta, no por fecha.

⚠️ El sync del Sheet (CB.23) está **apagado** desde el 2026-10-13 (`active=false`, último periodo 2026-08):
hoy el libro se **sube a mano** como `.xlsx`.

---

## 9. `[CB.62]` 🔨 Las comisiones de la terminal: de la descarga del banco a Kepler y a la póliza (2026-11-10)

**Pedido de Edgar (2026-11-09):** «eliminemos reprocesos: hoy las comisiones se escriben a mano en el libro y en
Kepler; al subir la descarga en Estados de cuenta, que se identifiquen solas, se genere el movimiento en Kepler y
la póliza de gasto». **Firmado (2026-11-10):** D1 replicar la forma que Finanzas captura hoy · D3 el cambio de
manos va cuenta por cuenta, empezando por BBVA 4885 · D4 va como item de CB (y PGP para el escritor), no fase nueva.

### 9.1 Lo que Finanzas captura hoy, medido (`kepler_ods`, octubre, sólo lectura)

| Documento | Grano | Qué lleva |
|---|---|---|
| Solicitud `X-A-15` (`c43='F'`) y gasto `X-A-10` (`c43='N'`, `c37/c38/c39` → la solicitud) | sucursal × banco × **día de venta** | `kdm6`: un renglón por COMISIÓN (`611-003`, «COMISIONES BANCARIAS POR VENTA», concepto `199`, proyecto `c13`, departamento de la sucursal `c16`); el IVA de todas en `c14`; `c16` total |
| Pago `X-D-26` | **uno por cargo del banco** (la comisión y su IVA, aparte) | `c9` fecha del cargo, `c45` la cuenta, `c11` «COMISIONES»/«IVA», `c81/c82` IVA proporcional (la regla de `ivaProporcional` de PGP), aplicado al gasto por `kdxf` |

- ~2,000 documentos al mes (273 gastos, 282 solicitudes, 1,408 pagos), por ~$150 mil. Capturados hasta **tres
  semanas** después (el gasto del 1-oct de Madero, el 22-oct).
- Los pagos son copia del banco: **1,357 de 1,408** casan con un cargo (misma cuenta, importe exacto, ±3 días);
  placebo contra otra cuenta del mismo banco: **40**.
- 273 gastos: 257 con una sola fecha de cargo, 265 pagados al centavo por sus pagos.
- ⭐ **El gasto va por día de VENTA, no de cargo**: los cargos del lunes se reparten en los gastos de viernes,
  sábado y domingo (las 9 sucursales, todos los lunes de octubre). El banco no dice el día. Lo dice el depósito
  del bloque (depósito → su comisión → su IVA, renglones seguidos en la descarga), que la sucursal captura en
  Kepler como `U-A-5` con el texto «VTA DEL 02-11-26». La sucursal sale del mismo `U-A-5`.
- El libro no sirve para esto: reescribe el concepto («COMISION», «IVA») y no guarda el orden del banco. La
  descarga trae la terminal en el texto (BBVA `/175096809`, Banorte `08991964C`).

### 9.2 Hecho (C0 + C1, 2026-11-10)

- **C1 — armador puro** [`comisiones-kepler.armador.ts`](../../../libs/finance/src/lib/bank/comisiones-kepler/comisiones-kepler.armador.ts):
  reconoce comisión/IVA/depósito de tarjeta (BBVA y Banorte), parte la descarga en bloques, lee el día de venta del
  texto del `U-A-5`, agrupa por sucursal × banco × día de venta y arma solicitud + gasto + un pago por cargo con
  los campos medidos, o dice por qué no (fail-closed: IVA que no es el 16 % de las comisiones, un IVA solo,
  plantilla de otro banco o sin departamento, cargo anterior al día de venta). **16 pruebas**, control con el caso
  real de Madero (gasto `0000063`: $771.09, IVA $106.35, `c82` 3.0522059682) y el lunes 3-nov de BBVA 4885;
  **dos mutantes muertos** (quitar el control del 16 % y dejar que un bloque reciba dos comisiones).
- **C0 — la sombra** [`ops/prod/sombra-comisiones-kepler/sombra.ts`](../../../ops/prod/sombra-comisiones-kepler/sombra.ts):
  corre el armador real sobre las 230 líneas de descarga en prod (31-oct al 3-nov) y compara cargo por cargo con
  lo que Finanzas capturó. Resultado:
  - detección: 128 cargos en bloque, 0 huérfanos; de los 97 pagos de Finanzas de esos días el detector no vio 5:
    3 son cuotas fijas (Santander 1604, BanBajío 4166: fuera de alcance) y 2 son centavos ajustados por Finanzas;
  - **sucursal: 77 de 77** cargos que la Suite asignó; **día de venta: 71 de 77** (línea base «día del cargo − 1»:
    27 de 92);
  - gastos: 7 idénticos, 1–2 difieren en un centavo (Finanzas calcula el IVA como 16 % de la base y ajusta un pago:
    $55.29 contra $55.30 del banco), 6 que Finanzas **aún no captura**, y el resto explicado: un fin de semana que
    Finanzas juntó en un gasto del viernes, un depósito con «29-10» que Finanzas puso en el 30, y bloques cuyo
    `U-A-5` la sucursal aún no captura (quedan «por revisar», no se adivinan).
  - El texto del `U-A-5` también trae dedazos: «VENTAS 3/11/2026» en un depósito del mismo 3-nov. Se endureció:
    el día de venta debe ser **anterior** al del banco (1 a 7 días); si no, por revisar.
- **C1 — póliza, CxP y aplicación (2026-11-10)**, medidas en el ODS y agregadas al armador:
  - pago `X-D-26`: **1,408 de 1,408** traen UNA póliza `E` de dos renglones (cargo 201 / abono 102 por el importe,
    su fecha, su referencia en `c7`); `kdxe` `c3='D'` con la cuenta en `c22`; `kdxf` contra el gasto.
  - gasto `X-A-10`: **272 de 273** traen UNA póliza `D` con su fecha y referencia; IVA a 122-001 en 272 de 272; abono
    del acreedor por el total y un 611-003 por renglón (con departamento `c13`, concepto `c20`, proyecto `c21`).
    Las excepciones: CEDIS asienta sus cuotas a 203 y 702-002 (fuera de alcance; la cuenta del acreedor sale de
    la plantilla, sólo 201 o 203), 5 gastos de la `03` con un renglón de fletes 514-001 metido, y renglones de la
    `04` que el ODS no trae. La solicitud no hace póliza.
  - **Dos implementaciones de la misma póliza:** en los 7 gastos idénticos de la sombra, la póliza que arma la
    Suite es **igual renglón por renglón** (cuenta, cargo/abono, centavos) a la que generó Kepler (**7 de 7**), las
    de sus pagos también (**44 de 44**) y el saldo del gasto en `kdxe.c20` es 0 (**7 de 7**). Control: con el abono
    del pago a 103 y el IVA a 122-002, la sombra cae a **0 de 7** y **0 de 44**.
  - 18 pruebas.
- **C2 de sólo lectura — la propuesta (2026-11-10):** `GET finance/bank/comisiones-kepler?dias=14` (permiso
  `FINANCE_BANK_VER`; [`comisiones-kepler.query.ts`](../../../libs/finance/src/lib/bank/comisiones-kepler/comisiones-kepler.query.ts)).
  Cada día de venta sale `lista` · `ya_en_kepler` · `parcial` · `rechazada`, más los bloques por revisar con su porqué;
  sin ODS responde `medido: false`, no una lista vacía. **El candado contra duplicados** (`cruzarConKepler`): un cargo
  cuyo `X-D-26` ya capturó Finanzas no se propone (uno a uno, misma cuenta, importe exacto, ±3 días; un falso pareo
  deja el cargo en revisión, el lado seguro). La sombra ahora corre **esta misma consulta** (no una copia) y da lo
  mismo: sucursal 77/77, día 71/77, 7 gastos idénticos con póliza 7/7 y pagos 44/44. **Latencia en prod: 141 ms.**
  Hoy, con la descarga del 31-oct al 3-nov: 28 cargos listos ($2,930.93) que Finanzas aún no captura, 92 ya
  capturados, 24 por revisar (16 por depósito que la sucursal no ha capturado en Kepler). 26 pruebas del armador
  (mutante del candado muerto) + el candado de arranque del módulo con su negativa. Typecheck de `libs/finance`:
  0 errores en estos archivos (39 preexistentes, ajenos). Sin pantalla todavía (CB.62.5).
  **Arranque:** `design:paramtypes` verificado transpilando sólo esos archivos (`ts.transpileModule` con
  `emitDecoratorMetadata`): el servicio inyecta `TenantKnexService`/`TenantContextService` y el controlador el
  servicio, igual que `EstadoDeCuentaService` (control, ya en prod); con `import type` (la forma de #414) la misma
  verificación da `Object, Object`. ✅ **Arranque medido en prod (2026-11-10):** la propuesta (`e75baea48`) llegó a
  prod en `e76083060` (con el push de otra sesión); la API arrancó con ella y `GET /api/finance/bank/comisiones-kepler`
  sin sesión responde **401** (la ruta existe y pide permiso) contra **404** de una ruta inventada (control).
  (Corrige la línea anterior de este doc, que lo daba por NO MEDIDO.)
- **Entrega (2026-11-10, Edgar: «te autorizo»):** `21c48a8b6` (la revisión por bloque y la espera) empujado SOLO,
  armado fuera del árbol sobre `origin/main` para no arrastrar commits locales de otras sesiones; pre-push 26
  compuertas sin rojo en sus 4 archivos; CI: «Build & typecheck», «Typecheck (affected)» y «Test (affected)» en
  verde y **sellado** (`ci-green` = `21c48a8b6`). «Lint & test» rojo por `check-caja-sin-control` sobre dos archivos
  de Caja (`caja-cuadre-huecos.query.ts`, `hoja-gastos.service.ts`) — **el mismo rojo ya estaba en `0236304ec`**
  (LE.6.29), ajeno a CB.62. ✅ **En prod (2026-11-10):** `prod-release` = `ci-green` = `5dcea73ee`; `/api/health`
  sirve `5dcea73ee` (uptime 7 min al medir), que contiene `21c48a8b6`; la ruta sigue en 401 contra 404 de control.
- **Con la semana completa (2026-11-10, Tesorería subió 15 cuentas del 1 al 10-nov, ~1,500 renglones):**
  - **IVA por bloque, no por día.** En 272 bloques: 272 traen una comisión y su IVA; BBVA cobra el IVA al 16 % exacto
    en 260 de 261 (uno a +1 ¢) y **Banorte se desvía hasta ±4 ¢** (calcula sobre otra base). La regla del día (1 ¢
    por cargo) rechazaba un día bueno de Banorte, y con muchos cargos su holgura escondía un IVA chico faltante.
    Ahora `revisarBloque` exige una comisión y su IVA a ±5 ¢ del 16 % por bloque (un IVA de $0.14 que falte se ve),
    y la holgura del día queda en 5 ¢ por comisión. Contra los pagos de Kepler de sep–oct: las 7 fallas de BBVA de
    la regla vieja eran **etiquetas de Finanzas** (pagos de comisión marcados «IVA»), no del banco.
  - **«Esperando a la sucursal», no «por revisar».** Los 152 bloques sin `U-A-5` no aparecen en Kepler de ninguna
    forma (ni en otra cuenta, ni con otro documento, ni en bruto) y se juntan en los últimos días: la sucursal aún
    no los captura. Medido en octubre, la sucursal captura su `U-A-5` con mediana de **0 a 5 días** (p90 de 1 a 10;
    la `08` es la más lenta). Un bloque sin depósito de ≤10 días y sin pago en Kepler queda `espera: true`; pasado
    eso, por revisar con su antigüedad.
  - Resultado: **544 cargos = 124 listos ($17,155) + 143 ya capturados a mano + 272 esperando a la sucursal + 5 por
    revisar**. Sucursal 107/107, día de venta 101/107 (línea base 47), 12 gastos idénticos con póliza 12/12 y pagos
    72/72. Consulta del servicio: **172 ms**. 31 pruebas del armador (mutante de `revisarBloque` muerto: 3 rojas).
  - ⚠️ **Corrección (mismo día): esos «124 listos» estaban mal.** Ver abajo: casi todos eran días que Finanzas ya
    había capturado a medias.
- **El segundo y el tercer candado (2026-11-10).** Al elegir un día real para la captura de prueba, el «listo» de
  Morelia Abastos 31-oct ($4,578.15) resultó ser el gasto `0000321` que Finanzas ya había capturado **sin sus
  pagos**: Finanzas captura primero la solicitud y el gasto, y días después los pagos. El candado de pagos no lo veía
  → la Suite habría **duplicado** el gasto. Dos candados más (`candadosDelDia`, puro y probado):
  - **2 · renglón de gasto:** cada comisión se busca como renglón 611-003 de una solicitud o gasto de Finanzas de la
    misma sucursal (importe exacto, ±7 días del día de venta, uno a uno), sin mirar el acreedor que puso Finanzas (en
    la `08` registró a Banorte un gasto de cargos BBVA) ni cómo agrupó los días. **110 de 119 comisiones** de los días
    armados están ya en una solicitud o gasto; **control con el importe movido 1 centavo: 0**.
  - **3 · el día:** si Finanzas tiene CUALQUIER solicitud o gasto a un banco de esa sucursal fechado ese día, aunque
    no case (Yurécuaro 4-nov: la Suite suma $17.83, Finanzas tiene $17.32) o el ODS no traiga sus renglones, el día
    se revisa y no se escribe.
  - Resultado corregido: **544 cargos = 6 listos ($271.62, Zamora Centro 31-oct: lo único que Finanzas no ha tocado)
    + 143 con su pago ya capturado + 115 en un día cuyo gasto ya capturó sin ese pago + 264 esperando a la sucursal
    + 16 por revisar.** Lo que dice: en el paralelo, Finanzas captura casi todo (tarde); el valor de la Suite llega
    cuando una cuenta pasa a ella (D3) y Finanzas deja de capturarla. Las coincidencias con Kepler no cambian (sucursal
    107/107, día 101/107, pólizas 12/12 y 72/72).
  - Latencia de la consulta del servicio con la ventana real (14 días), medida 4 veces desde la red de oficina:
    **495, 335, 297, 343 ms** (la primera abre la conexión). 41 pruebas de `comisiones-kepler` + 13 del arranque;
    mutantes muertos del candado 2 (ignorar la sucursal) y del 3 (ignorar el día).
- **Permiso (2026-11-10):** [`ops/prod/kepler-grants/cb62_comisiones_terminal.sql`](../../../ops/prod/kepler-grants/cb62_comisiones_terminal.sql),
  para 01–08, por el carril del runbook `KEPLER_PUSH_DESPLIEGUE.md` §14 (desde `md` como `postgres`; la contraseña la
  teclea una persona). **Con seguro:** su primera sentencia aborta hasta que la foto cierre la lista de tablas; las
  catorce tablas que nombra existen en el ODS.

### 9.4 La interfaz: Bancos › Contra Kepler › **Comisiones** (CB.62.5, sólo lee) — firmada por Edgar el 2026-11-10

Los doce pasos de la skill `diseno` (§0a), en corto:

| # | Paso | Decisión |
|---|---|---|
| 1 | Propósito | Generar en Kepler las comisiones del banco que nadie ha capturado. **La frase:** ¿qué comisiones del banco faltan en Kepler? |
| 2 | Quién entra | Finanzas (sube las descargas: 19 subidas en 2 días, `ui_usage`; hoy captura estos gastos a mano). Ver: `FINANCE_BANK_VER`, como todo Bancos. Generar: permiso propio, a decidir (no cuelga de «ver») |
| 3 | El estado real | 544 cargos en 14 días: 8 listos, 143 con su pago, 115 en días a medias de Finanzas, 260 esperando a la sucursal, 18 por revisar. **El cuello es la captura del depósito en la sucursal** |
| 4 | Nivel 0 | La respuesta (`$ listos · N cargos`) y UN botón, «Generar en Kepler», apagado y diciendo por qué en pantalla |
| 5 | Qué no ve | Lo completo en Kepler (sólo su conteo), las pólizas y el IVA proporcional (al abrir un día), los códigos (`GB004`, `07`: se nombran) |
| 6 | Desglose | Cada cifra de la franja abre su sección; cada día abre su detalle al lado (cargos con el texto del banco, folios de Finanzas, lo que se escribiría y la póliza). Todo sale de `GET comisiones-kepler` |
| 7 | Accesibilidad | Filas con teclado (Enter), secciones con `aria-expanded`, sucursal por nombre, lo más reciente primero, el motivo escrito en la fila |
| 8 | Ligas | Viene de la descarga (Estados de cuenta) y del depósito `U-A-5` de la sucursal; va a Kepler (folios), a la póliza de ContPAQi (CP.8.91) y al Cuadre 3 vías |
| 9 | ¿Le toca? | Vista propia en «Contra Kepler»: Estados de cuenta contesta otra pregunta («¿entró la descarga?») |
| 10 | Maqueta | La del chat del 2026-11-10, construida igual |
| 11 | Aceptación | `check:pantalla`: cumple las 10 reglas; cada sección cuenta lo mismo que el resumen de la API (prueba + medido en prod: 8/115/260/18 = resumen) |
| 12 | Lo que NO resuelve | La escritura (CB.62.3–4) · la sucursal de lo que espera (sin depósito no hay sucursal: aprenderla por terminal, C1) · fechas «BAUCHER 06/11» sin año · el permiso de generar |

**Construida (2026-11-10):** `bancos-comisiones.component.ts` + `bancos-comisiones.ts` (puro: secciones, orden, cifras) +
la pestaña en `bancos-shared.ts` (número informativo, no aviso: no pide una acción imposible) + la entrada
`bancos_comisiones` del diccionario de ayuda. La API ganó el banco por nombre, el texto original de cada cargo y la
edad de la descarga. Pruebas: 8 de la vista (mutante «contar también lo pagado»: 3 rojas) + 5 de la barra.
`check:pantalla -- finanzas`: 74 pantallas, ninguna falla nueva; `bancos-comisiones` cumple las 10 reglas.
⚠️ **Ese «tipa (0 errores)» de `check:pantalla` NO revisa entradas obligatorias**: la primera versión pasaba sin
`measures` en `app-freshness-pill` (obligatoria desde VP.0.2) y la compilación de Edgar dio `NG8008`. La que sí lo
ve es `check:templates-types` (`ngc` con `strictTemplates`, ~55 s): verde con `measures="data"` (la hora de subida
viene del servidor y describe el dato) y **roja con el mismo `NG8008`** al quitarlo (prueba negativa, 2026-11-10).
⚠️ **Sin validación visual**: no se levanta la app en local (regla 3); se ve en prod después de desplegar. La
respuesta pesa ~191 KB sin comprimir (cada cargo con su texto) y se pide al abrir Bancos para el número de la
pestaña.

**Los centavos de Finanzas (2026-11-11, pregunta de Edgar).** Finanzas ajusta un pago para que le cuadre el IVA del
gasto (16 % de la base): captura $55.29 donde el banco cobró $55.30. El candado pareaba sólo el importe exacto, así
que la vista **afirmaba que faltaba un pago que sí existe** (Padre Hidalgo 30-oct «a medias, 5 de 6 pagos», y dos
cargos «por revisar»). Medido sobre los 399 cargos sin pago exacto: **3** casan con un pago libre de Finanzas a 1 ¢
(misma cuenta, ±3 días), los tres aplicados a su gasto; **control con el importe movido $1.00: 0** (a 1, 2 y 5 ¢).
Arreglo en `cruzarConKepler`: una segunda pasada, sólo con lo que el exacto no pareó, a ≤ 2 ¢ (`CENTAVOS_DE_AJUSTE`),
que deja el cargo como pagado con su `ajusteCentavos`; el detalle del día lo dice («Finanzas capturó $55.29, 1 ¢
menos que el banco»). La Suite sigue escribiendo igual al banco (CB.62.2). Después del arreglo, en prod: ningún
cargo sin pago tiene un pago de Finanzas a ≤ 5 ¢, y las secciones siguen sumando el resumen. Dos mutantes muertos
(sin tolerancia; una sola pasada, que le daba el pago de $55.29 al cargo de $55.30 — el primer intento de esa prueba
no activaba el mutante y se reescribió).

### 9.5 `[CB.62.4]` El escritor NO se inventa: se compone de los tres que ya existen (2026-11-26)

**Pedido de Edgar (2026-11-26): «activemos la escritura en Kepler».** Antes de escribir una línea del escritor se
midió contra prod lo que haría, y lo que se encontró cambió el diseño.

⛔ **El plan propio de CB.62 estaba incompleto, y el error no se veía leyéndolo.** `armarComisionesKepler` arma a
mano `kdm1`, `kdxe`, `kdxf` y las dos pólizas del pago y del gasto. **Medido en el ODS el 2026-11-26: los 2,194 de
2,194 pagos `X-D-26` a un banco (`GB…`) de octubre y noviembre llevan su renglón `kdm5`, y ese plan no lo pone.**
Un escritor hecho con él habría parido pagos mancos, uno por cargo del banco, sin que ninguna compuerta lo viera.
Es la deuda que el tracker ya tenía con nombre (`[PGP.123]` G.3: «⚠️ CB.62 aún no lo consume»), cobrada.

⭐ **Los tres documentos que CB.62 necesita YA tienen escritor medido contra el Kepler vivo.** El escritor de
comisiones no escribe en Kepler: encadena los de PGP y les pasa lo que el armador de CB.62 sí sabe y nadie más —qué
días van, con qué cargos, de qué sucursal y de qué día de venta—.

| Paso | Escritor que lo hace | Lo que ese escritor ya cerró con una captura real |
|---|---|---|
| Solicitud `X-A-15` | `KeplerSolicitudGastoSinkAdapter` (`[PGP.122]`, encendida en las 9) | `kdm1`, `kdm6`, contador `KFXA1501.NN` |
| Gasto `X-A-10` | `KeplerGastoSinkAdapter` (`[PGP.123]`) | + `kdxe`, póliza D, `kdc126`, `kdcn26`, `kdxg`, `KFXA1001.NN`, y deja la solicitud en `F` con saldo 0 |
| Un pago `X-D-26` por cargo | `KeplerPagoSinkAdapter` (`[PGP.106]`) | + **`kdm5`**, póliza E, `kdxf`, `kdxg`, `kdc126`, y baja el saldo de la CxP |

✅ **Por eso CB.62.3 queda cerrada sin una foto nueva**: la lista de tablas la cierran esas tres capturas, no una
cuarta. El seguro de [`cb62_comisiones_terminal.sql`](../../../ops/prod/kepler-grants/cb62_comisiones_terminal.sql)
se quitó y el archivo se reescribió como la **unión exacta** de los tres permisos de PGP: verificado comparando los
conjuntos de tablas, **16 y 16, idénticos**, sin una tabla de más. Lo que ganó contra el borrador: `md.kdm5`,
`md.sqliov` (los contadores), `UPDATE (c20)` sobre `kdxe` y `UPDATE (c42, c43)` sobre `kdm1`.

**La forma real de la solicitud de comisión, medida (ODS, oct–nov, 442 vivas):**
- ⚠️ **nace en `A`, no en `F`.** La línea de `solicitud-kepler.armador.ts` que decía «`F` = aplicada (así nacen las
  de comisiones, CB.62)» era una premisa escrita, no medida: **16 están hoy en `A` con su saldo entero** y 412 en
  `F` (385 con saldo 0). La `F` es donde las DEJA su gasto. Corregida en el código;
- `kdm6`: 1,247 renglones `611-003` con concepto `199`, lado `C`. El concepto `199` resuelve a `611-003` en las
  **9 sucursales** (`kdco`), así que la cuenta **no se escribe**: la pone el catálogo del servidor;
- `c7` «PESOS» (442 de 442) · `c30` «FINANZAS» (390) · `c25` vacío (439: la comisión no trae comprobante) ·
  `c12` vacío (442) · `c90` vacío (402).

**Hecho (C1):** [`comisiones-kepler.escritor.ts`](../../../libs/finance/src/lib/bank/comisiones-kepler/comisiones-kepler.escritor.ts)
traduce un día `lista` a las tres entregas, fail-closed, con la marca determinista del día (`c26`, con la forma que
ya exige el armador de la solicitud: el mismo día pide siempre la misma marca y el escritor la busca en el Kepler
vivo antes de escribir). **14 pruebas, tres mutantes muertos:** la solicitud naciendo en `F`, el IVA haciendo
renglón y el candado del pago ya capturado ignorado.

**Hecho (C2, mismo día):** [`comisiones-kepler.escritor.service.ts`](../../../libs/finance/src/lib/bank/comisiones-kepler/comisiones-kepler.escritor.service.ts)
encadena los tres escritores y `POST finance/bank/comisiones-kepler/generar` lo dispara con
`FINANCE_BANK_GESTIONAR` — ⛔ **no se inventó una clave nueva**: habría nacido sin nadie que la tenga y el módulo
se habría desplegado sin producir una fila (regla 20). El cuerpo **no dice qué escribir**, sólo la ventana: el
escritor vuelve a leer la propuesta y a correr los candados, porque lo que mandó el navegador puede tener minutos.

**Los cinco diales, y nacen todos apagados** (migración `20261126095249`):
1. `KEPLER_COMISIONES_TERMINAL=encendida` · 2. los interruptores de los tres escritores de PGP (los revisa cada uno) ·
3. el renglón `comisiones_terminal` de `commercial.kepler_push_switch`, por sucursal y con tope · 5. los `GRANT`.
4. ⭐ **D3 vive en la CUENTA y es una FECHA**: `finance.bank_accounts.comisiones_kepler_desde`. Por cuenta, porque
   una misma cuenta sirve a varias sucursales y D3 dice «cuenta por cuenta, empezando por BBVA 4885». Y fecha y no
   un sí/no, porque un interruptor booleano habría escrito también **el atraso** que Finanzas tiene a medio
   capturar — justo lo que los tres candados intentan evitar. Un día con cargos de dos cuentas necesita que las
   dos hayan pasado: el gasto es uno y no se parte. Pruebas: 9, **dos mutantes muertos** (ignorar la fecha;
   mirar sólo la primera cuenta).

El arranque lleva su candado con **dos pruebas negativas** (`finance-bank.module.arranque.spec.ts`): los tres
adaptadores viven en otros módulos, así que si esos módulos dejan de **exportarlos** o éste de **importarlos**, el
typecheck sigue verde y Nest tira la API — la familia de #414. Las dos negativas se verificaron en rojo.

⚠️ **Lo que NO cierra y se declara:** los candados 2 y 3 corren sobre el **ODS**, que replica con minutos de
retraso (medido: trae documentos capturados hoy en 00, 05, 06 y 08). Contra una persona de Finanzas capturando ESE
día en ESE minuto, la ventana queda abierta. Lo que de verdad la cierra es **D3**, no un candado. Y una cadena de
tres escritores **no se puede ensayar entera con `ROLLBACK`** (el gasto clona una solicitud que tiene que existir
viva): cada paso ya tiene su ensayo verde, y la cadena la prueba el **canario** — un día real, revisado documento
por documento. Protocolo en [`ops/prod/ensayo-comisiones-kepler/`](../../../ops/prod/ensayo-comisiones-kepler/).

**⭐ Dos defectos que destapó correr el traductor contra prod** (`que-se-escribiria.ts`, sólo lectura):
- **la plantilla copiaba EL ÚLTIMO documento, que es una moneda al aire.** Son campos que una persona teclea y
  están llenos de dedazos: la `01` escribe «PADRE HIDALGO» 323 veces y además «PADRE HIDALFO», «PADERE HIDALGO»,
  «PADREHIDALGO», «PÁDRE HIDALGO», «PADRE HIDALGOB», «PADXRE HIDALGO»; la `03`, «8 ESQ» 266 y «8 ES Q»; la `07`,
  «MADERO» 339 y una vez «GB004». **Y le tocó a la `06`**: su último pago traía `c48` vacío (2 de 192) y su
  último concepto de pago era `006` cuando **187 de sus 192 pagos usan `012`**. Ahora se copia **la moda** de 120
  días (`NULLIF(…,'')` deja fuera las vacías). **Antes/después, mismo instante, 9 sucursales × GB004: cambian 7 de
  90 campos**, todos a favor —`c48` «» → «CANINDO», `c12` `006` → `012`, `c11` «M.M» → «M.M.»— y **ni un peso
  cambia** (los mismos 5 días y los mismos $480.15);
- **yo mismo deduje la plantilla deshaciendo los textos del plan** con una expresión regular, en dos copias. En la
  `06` devolvía «VTA 11/11/2026» como nombre de sucursal y el gasto habría nacido comentado «COMISION TARJETA VTA
  11/11/2026 VTAS 11/11/2026». Arreglo: la consulta **publica** la plantilla que ya midió (`DiaPropuesta.plantilla`)
  y las dos copias se borraron.

**Lo que esto produciría HOY, medido en prod (2026-11-26, ventana de 14 días, 700 cargos):** 18 cargos listos por
**$521.53**, en 7 días de venta de las sucursales **04, 05 y 06**, todas BBVA (`GB004`) — contra 237 cargos con su
pago ya capturado por Finanzas, 163 en días que Finanzas dejó a medias, 262 esperando el `U-A-5` de la sucursal y
20 por revisar. ⭐ **Lo que dice ese $521.53**: mientras Finanzas siga capturando en paralelo, la Suite sólo alcanza
las migajas. El valor llega con D3 (una cuenta pasa a la Suite y Finanzas deja de capturarla), no con encender el
botón.

### 9.6 `[CB.62.5]` El botón encendido (2026-11-26)

Las cinco preguntas de [`diseno` §0b](../../../.claude/skills/diseno/SKILL.md), contestadas antes de la plantilla:

| # | Pregunta | Decisión |
|---|---|---|
| 1 | Qué ve y en qué orden | Igual que hoy (la respuesta y UN botón). Lo nuevo: **el resultado por día se queda en pantalla** |
| 2 | Qué NO ve | Los cinco diales ni sus nombres de variable. Una sola línea bajo el botón, en llano |
| 3 | Accesibilidad | Confirmación antes (escribe en el ERP) · el botón se apaga en el **primer clic** · el resultado es una región `status`, se anuncia sola |
| 4 | Ligada a otro proceso | Sí: nacen tres folios de Kepler por día, y se ven en la fila de su resultado |
| 5 | ¿Le toca? | Sí: es la pantalla que ya contesta «qué falta en Kepler»; generar cierra ese acto |

⛔ **La línea bajo el botón no afirma lo que no sabe.** Desde el navegador **no se ven** los cinco diales del
servidor, así que no dice «apagado» ni «listo para escribir» —las dos podrían mentir—: si hay días listos dice
cuántos y qué va a escribir, y si no, por qué no hay nada que hacer. Quién puede escribir y qué lo frena lo
contesta el servidor, día por día, y eso es lo que se pinta debajo. La regla vive en el archivo puro
(`notaDeAccion`) con **6 pruebas y dos mutantes muertos**: uno que la hace afirmar «apagado» y otro que cuenta
cargos donde van días.

⛔ **El resultado nunca es binario.** Un lote donde tres días se escribieron y dos no se reporta como tres y dos,
con el motivo de cada uno (§3d «fallos parciales»), y **se queda**: un aviso que se va solo no puede llevar cinco
motivos. El día escrito muestra sus tres folios; el que quedó `en_duda` dice que hay que buscarlo en Kepler antes
de reintentar. ⚠️ Un error de red tampoco se pinta como «no se escribió»: la petición pudo llegar, y eso se dice.

**Medido:** `check:pantalla -- finanzas` → `bancos-comisiones` **tipa 0 errores y cumple las 10 reglas**;
`check:templates` verde (599 componentes); 16 pruebas de la vista. ⚠️ **Sin validación visual**: no se levanta la
app en local (regla 3), se ve en prod después de desplegar.

⚠️ **Ajeno, y conviene decirlo:** ese mismo barrido reporta **68 fallas NUEVAS en 26 pantallas de finanzas**,
ninguna en los cuatro archivos de este cambio (medido: 0 en cada uno). De esas 26, **sólo 5** se tocaron en la
última semana, así que no las trajo el lote de hoy: el sello de deuda de `check:pantalla` quedó rancio contra el
árbol. Sellarlas subiría el piso sin arreglar nada, así que se declara y no se sella.

### 9.3 Lo que falta

| # | Capa | Qué | Criterio |
|---|---|---|---|
| CB.62.1 | C0 | Sombra con un **mes completo**: subir la descarga de **octubre** de BBVA 4885 y Banorte 7744 (hoy sólo hay 4 días) | Día de venta y sucursal ≥ 95 % de lo asignado; cada diferencia, explicada |
| CB.62.2 | C1 | ✅ **Firmado por Edgar (2026-11-10): cada pago es idéntico al cargo del banco, al centavo.** No se imita el ajuste de Finanzas (IVA del gasto = 16 % de la base y un pago un centavo distinto). El armador ya lo hace así | — |
| CB.62.3 | C2 | ✅ **Cerrada el 2026-11-26 sin foto nueva (§9.5):** la lista de tablas la cierran las capturas reales de `[PGP.122]`, `[PGP.123]` y `[PGP.106]`, porque CB.62 usa esos tres escritores y no uno propio. `cb62_comisiones_terminal.sql` quedó sin seguro y como la unión exacta de sus permisos (16 tablas contra 16, verificado) | La lista de tablas cerrada con una captura real |
| CB.62.4 | C2 | 🧪 **En código (§9.5):** C1 (`comisiones-kepler.escritor.ts`, 14 pruebas, 3 mutantes) + C2 (`comisiones-kepler.escritor.service.ts` encadena los tres escritores, `POST …/generar` con `FINANCE_BANK_GESTIONAR`, reclamo atómico y bitácora `finance.bank_commission_kepler_days`) + migración `20261126095249` con los diales apagados + candado de arranque con dos negativas + `GRANT` cerrado. **Falta para encender:** avisarle a Finanzas, aplicar el `GRANT` en 01–08, la bandera en el secreto, el renglón de la sucursal, la fecha de D3 en BBVA 4885 y **el canario** (un día real, revisado documento por documento) | Canario verde en una sucursal; prueba negativa de cada candado |
| CB.62.5 | C3 | 🧪 **El botón ENCENDIDO (2026-11-26, §9.6).** Llama a `POST …/generar` con confirmación, se apaga en el primer clic y el resultado **se queda en pantalla, día por día**. Falta: la línea «esta descarga trae N comisiones → Comisiones» en Estados de cuenta, y verla en prod | `diseno` + `check:pantalla` ✅; validación visual en prod |
| CB.62.6 | — | Póliza de ContPAQi: ya existe (`[CP.8.91]`, banco × mes); falta la firma de contabilidad de `comision_bancaria` → 5200650000 | Firma de contabilidad |
| CB.62.7 | C2 | 🧪 **La conciliación no vuelve a adivinar lo que la Suite escribió** (§9.7). Pase 0 de `runMatchTreasury`: las identidades de `bank_commission_kepler_days` se fijan ANTES del greedy, ligadas por `client_uuid = 'banco:' \|\| line_key` (exacta, 1:1). Pieza pura `recon-identidad.ts` con 16 pruebas, una negativa por candado | Antes/después en seco sobre prod: 28 → 78 casados con su pago, 5 → 0 con un documento ajeno |
| CB.62.8 | C2 | 🧪 **Cada renglón del gasto dice su terminal** (§9.8). `kdm6.c9` deja de copiarse siempre de `kdco`: `DatosSolicitudKepler.renglones[].descripcion` (opcional) escribe `COM CREDITO 5096838 17/11`. Firmado por Edgar el 2026-12-01 | Un gasto real en Kepler con sus renglones distinguibles uno de otro |
| CB.62.9 | C3 | 🧪 **La pantalla dice de qué venta salió cada comisión** (§9.9): terminal y clase por cargo, la venta del día con su tasa, y si el cargo quedó casado con SU pago en el banco. `check:pantalla -- finanzas` 0 fallas nuevas | Validación visual en prod |
| CB.62.10 | C2 | ✅ **El tope diario pasa de 5 a 20, APLICADO en prod el 2026-12-01** (`system_identifier 7688376744939610156`): los 8 renglones de 01–08 en 20, verificado con una lectura aparte. ⛔ Costó **dos** migraciones: la primera (`20261201103848`) se registró en el ledger (id 2207), imprimió `OK` en 0.1 s y **no movió ni una fila** — abría con `hasTable('commercial.kepler_push_switch')`, que no parte el esquema del nombre y da `false`. La buena es `20261201133631`, con `withSchema` y una guardia que **verifica el estado final y tira la transacción**. Entero en [GOTCHAS §101](../../GOTCHAS.md) | ✅ Los 8 renglones en 20 · ⬜ falta un día que antes se topaba, escrito |
| CB.62.15 | C3 | 🧪 **El rediseño: la pantalla pregunta DÓNDE está atorada la comisión** (§9.10), aprobado por Edgar el 2026-12-01. Reemplaza el orden firmado el 2026-11-10: abría celebrando 32 cargos listos de 800 y dejaba los 492 atorados en tres acordeones que nacían cerrados (0 de 492 renglones visibles al entrar), con 222 de ellos que no son trabajo nuestro dibujados igual que los 270 que sí lo son. Ahora: titular = cuántos esperan por nosotros, reparto **a escala** de los cinco montones, y UNA lista filtrada por dueño. 35 pruebas, `check:pantalla` 0 fallas nuevas | Validación visual en prod |
| CB.62.17 | C1 | 🧪 **Un HECHO no cede ante la conjetura de otra corrida.** Medido el 2026-12-01: 3 de 92 pagos escritos por la Suite quedaron **sin fijar** porque el candado entre periodos corre ANTES del pase de identidad y no sabe que existe la identidad — la corrida de diciembre ya se los había llevado por tolerancia (`motor-tes-cruzado`, confianza 0.5) contra cargos de **otro importe** ($30.51 vs $30.10, $31.09 vs $31.71, $59.63 vs $59.70). Esa corrida hizo **6 pareos, 0 exactos**: la mitad eran estos tres, falsos. Ahora un reclamo `inferred` no aparta un documento cuya identidad la Suite conoce (uno `exact` sí: medido, **0** reclamos `exact` cruzados en toda la tabla), y el pareo ajeno falso se **retira** al fijar la identidad | ✅ 43 verdes (6 nuevas, 5 negativas) · corrida en seco contra prod: **3 de 14,391** documentos cambian de veredicto —los 3 medidos— y los otros 8,229 bloqueados siguen bloqueados |
| CB.62.18 | C1/C3 | 🧪 **El acceso directo al libro** (§9.11), pedido por Edgar el 2026-12-01. Su pregunta —«¿qué tan complicado es casar un movimiento que nosotros generamos?»— corrigió el alcance: **no es complicado y ya estaba hecho** (89 pareos `exact` de `suite-escritura` contra 55,173 inferidos), así que esto es enseñar una liga que existe, no conciliar. Cada cargo publica el `bank_movements.id` de su renglón; el libro aprende a filtrar por ids (sin exigir periodo: el id identifica) y el panel del día lo abre. ⛔ **Sin columna de banco por cargo**: medido con `leerPropuesta` contra prod, 0 de 227 días mezclan banco o cuenta — serían 1,170 repeticiones de una constante; lo que cambia es `cuenta 4885` → `BBVA 4885`. Y la ventana deja de afirmar que el libro tiene 5 renglones | ✅ 41 + 7 pruebas (6 negativas) · 13/13 archivos de `bancos` en verde (156) · `check:pantalla` 0 fallas · ⬜ pantalla viva |
| CB.62.19 | C3 | 🧪 **Lo que la barra cuenta, la lista lo abre** (§9.12). Lo encontró Edgar, no una compuerta: el rediseño de §9.10 dejó cuatro montones de TRABAJO y ninguno para lo ya cerrado, así que de **1,578** cargos sólo **598** eran alcanzables y **980 (62 %) no se podían ver desde ningún lado** — y 980 es el segmento más grande de la tira. Dos montones nuevos («Ya cerrados», «Todas») y la barra navegable por `drill`. ⭐ «Cerrados» se arma por el CARGO con su pago, no por el estado del día: por estado serían 806 bajo un rótulo de 980, el mismo defecto un nivel más abajo | ✅ 49 pruebas (9 nuevas, 2 anclas que fallan si una lista deja de sumar lo que la barra publica) · contra prod REAL: 980 y 1,578 cuadran, 0 claves repetidas · ⬜ pantalla viva |
| CB.62.11–14 | — | 🔨 **El represamiento**, abierto por Edgar el 2026-12-01: [anexo](FASE_CB_ANEXO_REPRESAMIENTO_COMISIONES_2026-12-01.md). 492 de 800 cargos sin resolver; la Suite deja 0 gastos a medias y la captura manual 46 de 187. Cuatro decisiones (D1–D4) y cinco items. **Falta dueño y fecha de cierre** | Por item, en el anexo |

Fuera de alcance por ahora: las cuotas fijas sin depósito (renta de terminal, cuota de afiliación de Santander y
BanBajío): otra forma de gasto, a medir aparte.

---


---

### 9.7 `[CB.62.7]` 🧪 Lo que la Suite escribió no se vuelve a adivinar (2026-12-01)

**El defecto, medido en prod el 2026-11-30 (sólo lectura).** Cuando la Suite escribe un pago `X-D-26` desde un
cargo del banco, sabe exactamente cuál originó cuál y lo guarda en `finance.bank_commission_kepler_days`
(`pagos[].cargo` → `pagos[].folio`). El motor de conciliación tiraba esa identidad y volvía a aparear por importe
±tolerancia y fecha ±días. De **78 pagos de comisión** escritos:

| | cargos |
|---|---:|
| casados con **su** renglón del banco | 28 |
| casados con un documento **ajeno** (el renglón afirmaba ser un pago que no era) | 5 |
| **sin casar** — pagados en Kepler y contados como pendientes | 45 |

⛔ **No le faltaban candidatos.** El renglón correcto existía para los 78, y los dos universos tienen el mismo
tamaño (1,488 renglones de comisión en noviembre, `bank_statement_lines` = `bank_movements`). Casaba por importe
entre 1,488 comisiones parecidas y el empate es permanente: casó contra otra fecha (hasta 7 días), otro importe
(hasta $0.81) y hasta una comisión contra el IVA de otra terminal. Es la trampa de
`feedback_amount_match_needs_placebo_control`, en el lugar donde la identidad **ya estaba escrita**.

**La liga entre los dos lados es exacta y no se adivina:** `bank_movements.client_uuid = 'banco:' || bank_statement_lines.line_key`,
que es como `alimentarDelBanco` pasa la descarga al libro. Medida el 2026-11-30: 1:1, sin un solo `client_uuid`
repetido, resuelve los 78 cargos y el 94.5 % de los renglones de noviembre.

**Lo construido.** `recon-identidad.ts` (C1 puro, 16 pruebas con una negativa por candado) + un **pase 0** en
`runMatchTreasury` que corre ANTES del greedy, así que ningún pase posterior puede llevarse un documento cuya
pareja ya se conoce. `match_type: 'exact'` (el CHECK de la tabla admite `exact|inferred|manual`: no hace falta
migración) y `matched_by: 'suite-escritura'`, para poder separar lo que se sabe de lo que se infiere.

Los candados, cada uno con su prueba negativa: el documento vivo en Kepler tiene que valer lo que la bitácora dice
que se escribió **al centavo** (si alguien lo editó, no se fija y se declara) · el cargo del banco también · dos
pagos que reclaman el mismo cargo no fijan **ninguno** (y el orden de la lista no decide) · un folio repetido en el
feed no elige al último. Lo que no se fija se publica agrupado por motivo en `diff.identidad`.

**Antes/después, en seco contra prod** (`system_identifier 7688376744939610156`): **28 → 78** casados con su pago,
**5 → 0** con un documento ajeno, **45 → 0** sin casar.

⚠️ **Y lo que puede empeorar, declarado:** 48 renglones del banco están hoy casados contra un pago que el pase 0
reclama. Al liberarlos, algunos volverán a casar con otra cosa y otros no, así que **el porcentaje de conciliación
puede bajar** — estaba inflado con pareos falsos. Cuántos recasan es **NO MEDIDO**: lo dirá el `dry_run` del motor
ya desplegado, que publica `ganados`/`perdidos`. Ese antes/después se corre **antes** de dejarlo escribir
(`feedback_bancos_verdad_absoluta_cero_perdida`).

### 9.8 `[CB.62.8]` 🧪 Cada renglón del gasto dice de qué terminal es (2026-12-01)

**Firmado por Edgar el 2026-12-01.** Un gasto de cuatro comisiones se veía en Kepler como cuatro renglones
idénticos —«COMISIONES BANCARIAS POR VENTA»— de distinto importe: para saber cuál era cuál había que volver al
estado de cuenta. Medido en el ODS: los 39 renglones que la Suite llevaba escritos tenían los tres el mismo texto,
porque el escritor lo copia de `kdco.c2`.

La terminal y la clase **ya se conocían**: el armador las parsea del texto del banco para formar el bloque
(`cargoDeTarjeta`), y se tiraban. Ahora `DatosSolicitudKepler.renglones[].descripcion` (opcional) viaja hasta
`kdm6.c9` y el renglón dice `COM CREDITO 5096838 17/11`.

- **30 caracteres, medidos:** `c9` nunca pasa de 30 en 32,120 renglones del ODS, y «COMISIONES BANCARIAS POR
  VENTA» son exactamente 30. Que el campo sea libre también está medido: **924 de 5,225** gastos multirrenglón ya
  llevan descripciones distintas entre sus renglones.
- Si no cabe entero se suelta la **fecha**, nunca la terminal: una terminal a medias no identifica nada.
- Sin terminal legible, el renglón conserva el texto de siempre: no se inventa uno.
- El campo es **opcional**, así que el plan de los flujos que no lo piden (PGP) sale byte por byte igual que antes.
- ⛔ La **cuenta** (`c8`) sigue saliendo siempre del catálogo del servidor: no es un rótulo, es a dónde va el dinero.
- ⚠️ La revisión del sink exigía `c9 = el texto del concepto` y habría **rechazado todas las comisiones**: ahora
  exige el texto PEDIDO cuando lo hay, y el del concepto cuando no. El gasto clona los renglones de su solicitud,
  así que hereda el texto sin tocar su escritor.

### 9.9 `[CB.62.9]` 🧪 La pantalla dice de qué venta salió cada comisión (2026-12-01)

Las cinco preguntas (`diseno` §0b), contestadas antes de tocar la plantilla:

1. **Qué ve al entrar** — se conserva lo firmado el 2026-11-10 (cuánto está listo y el único botón). El contexto se
   agrega donde la persona ya mira, no en una sección nueva.
2. **Qué NO ve** — la tasa **no** sube a cifra de cabecera. Medida en noviembre es **2.010 % en crédito y 1.689 % en
   débito** en las 7 terminales, y sólo **4 bloques de 594** se salen (±0.02 pp), por **$1.45** en total: una cifra
   que siempre dice lo mismo es ruido. Va en el detalle, y lo que informa es cuando se sale.
3. **Accesibilidad** — terminal y clase en el detalle del día, no en la lista (la ensancharía sin decidir nada).
4. **Ligada a otro proceso** — sí, a la conciliación: el detalle decía «pago 0000250» sin decir si ese pago quedó
   casado con su cargo. Escribir en Kepler y que el banco lo reconozca son **dos cosas** (entre una y otra corre el
   motor, por evento), y ahora la pantalla lo dice en vez de dejar suponer que escribir cierra el lazo.
5. **Le toca a esta pantalla** — sí; el cuadre vive en otra pestaña, pero «este cargo ya está conciliado» es del renglón.

⛔ `venta: null` cuando ningún cargo del día trae su depósito, y entonces la pantalla lo **dice**: no se dibuja un
0 % ni una venta en cero (ADR-056). La tasa se mide contra la comisión **sin IVA** —es lo que cobra el banco— y el
nombre de cada monto dice si lleva impuestos.

Verificado contra prod (15–30 nov): 378 depósitos, $3,669,872.18 de venta, $69,556.04 de comisión → **1.895 %**
global, entre la de débito y la de crédito como corresponde a la mezcla, con el IVA al 16.0 % exacto.
`check:pantalla -- finanzas`: **0 fallas nuevas**. Falta verla en prod.

### 9.10 `[CB.62.15]` 🔨 El rediseño: la pantalla deja de preguntar «¿cuánto puedo escribir?» (2026-12-01)

**Aprobado por Edgar el 2026-12-01**, después de ver el artefacto con el antes y el después. ⛔ **Reemplaza el
orden que él mismo firmó el 2026-11-10** (§9.4: «primero la respuesta —cuánto está listo y el único botón—»): ese
orden era correcto cuando la pantalla **sólo leía**; auditada ya escribiendo, empuja a mirar al lado contrario.

#### Lo que encontró la auditoría (nivel B+C, 2026-12-01)

| # | Hallazgo | Medido |
|---|---|---|
| 1 | ⛔ **Abre celebrando el 4 % y esconde el 61 %.** Lo listo ocupaba el lugar primario con la cifra más grande; lo atorado vivía en tres acordeones que **nacían cerrados** (`abierta = signal(null)`) | 32 cargos listos de 800 · **0 de 492 renglones atorados visibles al entrar** |
| 2 | ⭐⭐ **Los tres montones se dibujaban iguales y no lo son.** Tres cajones del mismo tamaño, sin forma de saber por dónde empezar | **222 de los 492 esperan a la SUCURSAL** (no es trabajo nuestro) contra **270 que sí lo son** |
| 3 | **Conflación**: contestaba tres preguntas —cuánto puedo escribir, qué quedó fuera y por qué, qué pasó con lo último escrito— en una pantalla | la prueba de la frase necesitaba dos «y» |
| 4 | **El mismo dato dos veces**: la franja de cifras y el encabezado de cada acordeón publicaban el mismo conteo | 218, 222 y 52, cada uno **dos veces** |
| 5 | ⛔ **Dos contrastes por debajo de AA**, uno introducido ese mismo día | `--ok-fg` **3.30:1** (mío, «casado con su pago») y `--warn-fg` **2.15:1** (previo, el aviso de centavos) |

El 5 no era propuesta sino defecto: se corrigió aparte, con su control (21.00 y 4.48), en `526bd7658`.

#### La pantalla nueva

La pregunta pasa a ser **«¿dónde está atorada la comisión de la terminal, y de quién depende?»**.

1. **Primario** — cuántos cargos esperan **por nosotros** (la Suite + Finanzas + lo que hay que mirar). Lo que
   espera a la sucursal y lo ya cerrado va en el renglón de abajo: existe, pero no es el titular.
2. **El reparto a escala** — `app-metric-strip mode="composition"`: una barra con los cinco montones en su
   tamaño real y su leyenda. ⛔ El color nunca va solo: cada segmento lleva su nombre escrito, y el `aria-label`
   dice el reparto completo en una frase.
3. **La acción** — el botón sigue siendo el único que escribe, pero en una banda tranquila con su importe y lo
   que va a escribir; dejó de ser el titular.
4. **UNA lista de trabajo** — una sola tabla filtrada por **dueño** (`app-segmented`), en lugar de cuatro tablas
   con tres plegadas. Abre en el montón donde hay trabajo nuestro (`montonInicial`), nunca en uno vacío.
5. **Sin conteos repetidos** — los conteos viven en la leyenda de la barra, en cargos. El filtro **no** los
   repite: listaría días o cuentas, y dos números distintos con las mismas palabras al lado se leen como el
   mismo número mal copiado.

#### Lo que NO cambia

El detalle del día al lado (`app-side-peek`) con su venta, su tasa, sus terminales y su conciliación (§9.9); la
bandeja de resultados que **se queda** después de escribir; los candados del escritor (§9.5); el permiso.

#### Lo medido y lo no medido

- `check:pantalla -- bancos-comisiones`: **tipa, 0 errores semánticos, cumple las 10 reglas, 0 fallas nuevas.**
- `check:estilos`, `check:motion`, `check:teclado`: sin deuda nueva.
- Pruebas: **35** en `bancos-comisiones.spec.ts`, 14 de ellas del rediseño, con su control negativo (el reparto
  no puede decir otra cosa que el resumen; un montón vacío nunca es el inicial; sin venta medida es `null`, y la
  misma función con venta sí devuelve tasa).
- `--text-faint`, el token del «sin medir» de la tabla: **5.28:1** en claro y **5.25:1** en oscuro, AA.
- ⛔ **NO MEDIDO**: la pantalla viva. Alturas en px, el pliegue real, el recorrido con teclado, `forced-colors`
  y 390 px de ancho se declaran sin medir hasta verla en prod.

### 9.11 `[CB.62.18]` 🧪 El acceso directo: ver cada comisión en el libro, sin buscarla (2026-12-01)

Pedido por Edgar el 2026-12-01: *«necesito un acceso directo que me mande a ver cada movimiento de cada comisión
para validar que ahí está; también agregar de qué banco salió»*. Y después, la pregunta que corrigió el alcance:
*«si los movimientos salen del estado de cuenta y nosotros tomamos esa información para agregarla en Kepler, ¿qué
tan complicado es casar un movimiento que nosotros generamos?»*

⭐ **Tenía razón, y eso achicó el trabajo a la mitad.** Casar lo que la Suite genera **no es complicado y ya está
hecho** desde `[CB.62.7]`: la bitácora anota de qué renglón del banco salió cada pago, y la liga es exacta
(`bank_movements.client_uuid = 'banco:' || bank_statement_lines.line_key`). Medido en prod el 2026-12-01:
**89 pareos `exact` marcados `suite-escritura`** contra **55,173 inferidos** que el greedy arma para todo lo demás.
Lo difícil es sólo lo que **no** generamos nosotros. Así que esto no es un problema de conciliación: es enseñar
una liga que ya existe.

#### Las cinco preguntas, antes de tocar la plantilla

| # | | |
|---|---|---|
| 1 | **Qué ve al entrar** | No cambia nada del nivel 0. Esto vive en el **panel de un día**, que es donde se hace la pregunta «¿este cargo está contabilizado?» |
| 2 | **Qué NO ve** | ⛔ **No se agrega una columna de banco por cargo.** Medido corriendo `leerPropuesta` contra prod: **0 de 227 días** mezclan banco o cuenta entre sus cargos, así que una columna serían 1,170 repeticiones de una constante que ya está en la fila de la tabla y en el subtítulo del panel. Lo que sí cambia: `cuenta 4885` pasa a `BBVA 4885` — un código con su nombre, no una columna nueva |
| 3 | **Accesibilidad** | Un clic desde el renglón del cargo al movimiento exacto; `aria-label` que nombra el importe y la fecha; alcanzable por teclado con anillo de foco propio |
| 4 | **Ligas con otro proceso** | Sí: el libro de bancos. El renglón ya nombraba el documento de Kepler; **faltaba poder abrir el del banco** |
| 5 | **¿Le toca a esta pantalla?** | El enlace sí; **la vista del movimiento no** — ésa es la ventana de `[CB.64]`, y duplicarla sería inventar un primitivo (ADR-056). Comisiones emite qué movimientos y de dónde vienen; el shell, que es dueño de la ventana, los abre |

#### Lo que se construyó

- **C1 · la liga, publicada.** `CargoPropuesta.movimiento_id`: el `bank_movements.id` del cargo, por la liga exacta
  y **sin pasar por el pareo** (un cargo existe en el libro aunque todavía no esté casado, y ése es justo el que
  hay que poder mirar). Va en su propia consulta y no como `LEFT JOIN` de `conciliadoDe`, donde el `JOIN` con el
  pareo es lo que **define** «casado»: aflojarlo convertiría «sin casar» en «casado con null».
- **C2 · el libro aprende a filtrar por nombre.** `GET /movements?movement_ids=…`. ⛔ Con ids **no se exige
  periodo**: un id identifica el movimiento, y pedir el mes abierto mataría el enlace en silencio cuando el cargo
  es de otro mes. El portero (`idsDeMovimiento`) tira lo que no es un UUID y topa la lista en 200.
- **C3 · el enlace.** En el panel del día, un botón «Ver los N movimientos en el libro»; en cada cargo, «ver en el
  libro». ⛔ Un cargo sin `movimiento_id` **no ofrece enlace**: dice «todavía no llega al libro» (medido: 0 de
  1,170 hoy, pero publicarlo es la regla, no el caso).
- ⭐ **Y la ventana deja de mentir.** Abierta así, su título decía `Movimientos · todas las cuentas · noviembre` y
  enseñaba 5 renglones — o sea **afirmaba que el libro tiene 5**. Ahora dice cuántos son y de dónde vienen
  («5 movimientos · comisiones de la sucursal 05, venta del 3 de noviembre de 2026»), el subtítulo advierte que no
  trae la descarga, y **tocar cualquier filtro suelta la selección**: «estos cinco» y «todas las salidas del mes»
  son dos preguntas, y mantener las dos daría una lista que no es ninguna.

**Verificación.** 41 pruebas en `bancos-comisiones.spec.ts` (6 nuevas, con sus negativas: el cargo que no llegó al
libro no viaja, ninguno llegó, un id repetido) + 7 en `movimientos-por-id.spec.ts` (la negativa del portero incluye
una inyección y un UUID truncado) · 13 de 13 archivos de prueba de `bancos` en verde (156) ·
`check:pantalla -- bancos-comisiones` **tipa y cumple las 10 reglas, 0 fallas**; el shell, 0 fallas nuevas ·
`check:estilos`, `check:motion`, `check:teclado`, `check:cifra` y el boundary gate sin deuda nueva.
⛔ **NO MEDIDO: la pantalla viva** — el recorrido con teclado, el foco y 390 px se declaran sin medir hasta verla
en prod.


### 9.12 `[CB.62.19]` 🧪 Lo que la barra cuenta, la lista lo abre (2026-12-03)

Lo encontró Edgar mirando la pantalla: *«no hay apartado para ver todas las comisiones»*. Tenía razón, y
**el defecto lo metió §9.10**: el rediseño dejó cuatro montones de TRABAJO y ninguno para lo ya cerrado.

⛔⛔ **La barra publicaba un número que no llevaba a ninguna parte.** Medido en prod ese día: de **1,578**
cargos, los cuatro montones alcanzaban **598** y **980 (62 %) eran inalcanzables** — y 980 es justamente el
segmento más grande de la tira de composición. Es la ley 0 del estándar rota **por el rediseño que la cita**.

⭐ **La lección, que vale más que el arreglo:** optimizar una pantalla «para el trabajo» puede convertir el
resto del universo en un número sin lista. Las compuertas no lo ven —`check:pantalla` verifica que exista un
`MetricStrip`, no que sus segmentos se puedan abrir— y ninguna de las cinco preguntas de `diseno` pregunta
«¿lo que cuentas, se puede abrir?». La pregunta 2 («qué NO debe ver») invita justo al error contrario.

#### Lo entregado

- **Dos montones nuevos:** «Ya cerrados» y «Todas». Seis filtros donde había cuatro.
- **La barra se vuelve navegable:** cada segmento lleva su `drill`, así que tocar la cifra abre su lista
  (Q.4: todo número que evidencia algo es navegable a su lugar).
- ⭐ **`cerradosDeComisiones` NO busca por el estado del día.** Recorre las tres fuentes —días, bloques por
  revisar y huérfanos— y toma el cargo que tiene su `kepler_pago`. Por estado del día serían **806** y la
  barra promete **980**: un «Cerrados» hecho por estado habría mostrado 806 bajo un rótulo de 980, que es
  **el mismo defecto otra vez, un nivel más abajo**.
- ⭐ **`todasLasComisiones` no es la unión de los montones.** Un día `parcial` saldría dos veces (sus cargos
  sin pago y los pagados), y dos renglones con la misma sucursal y fecha se leen como un dato duplicado. Cada
  día, bloque y huérfano sale **una vez con todos sus cargos**.
- `montonInicial` cae a «Todas» cuando no hay trabajo en ningún montón: antes abría en un `suite` vacío, o
  sea una pantalla diciendo «no hay nada» cuando sí hay, sólo que todo está cerrado.

#### Verificación

49 pruebas (9 nuevas) con **dos anclas que impiden que el rótulo mienta**: la suma de «Ya cerrados» tiene que
dar `reparto.cerrados`, y la de «Todas» tiene que dar `resumen.cargos`. Más la negativa: la unión de montones
**sí** repite claves y «Todas» no.

✅ **Y corrido contra la propuesta REAL de prod**, que es lo que de verdad lo prueba: «Ya cerrados» 226 filas
y **980 cargos — cuadra**; «Todas» 410 filas y **1,578 cargos — cuadra**; **0 claves repetidas**.

`check:pantalla -- bancos-comisiones` tipa y cumple las 10 reglas con 0 fallas; `check:estilos`,
`check:teclado` y el boundary gate sin deuda nueva. ⛔ **NO MEDIDO: la pantalla viva** — teclado, foco y
390 px se declaran sin medir hasta verla en prod.
## 10. `[CB.74–CB.77]` Auditoría de `/finanzas/bancos` y sus vistas (2026-11-17)

Edgar: *«analiza todo /finanzas/bancos a profundidad»* → *«resolvamos estos problemas»*. Auditoría de código (backend
núcleo; estados de cuenta, comisiones y capturas; frontend) cruzada con prod en sólo lectura (identidad
7688376744939610156). **CB.74, la migración de CB.76 y CB.77 en prod el 2026-11-17** (rearmados sobre `origin/main` y empujados solos: `cd0050a7f`; prod sirve `805a86ba4`). CB.75 y el guardia de fechas de CB.76 siguen locales: dependen de CB.73, que no está en `origin`.

| Ítem | Capa | Qué | Medido / estado |
|---|---|---|---|
| **CB.74** ✅ 2026-11-17 | C1 | **La conciliación escribe sólo lo que cambió.** El aviso (CB.53) re-disparaba `runMatch` sin fin: el motor hacía DELETE+INSERT del periodo y `updated_at=now()` en todos sus movimientos, y la firma del aviso mira `max(updated_at)`. Además leía sin `ORDER BY` (greedy dependiente del orden físico). Ahora: orden fijo en los dos lados, `planEscritura` (`recon-escritura.ts`) escribe la diferencia, `updated_at` sólo donde cambió el estado; el resultado dice qué escribió (`diff.escrituras`). Commit `cac2f5eae`. | Antes: `bank_recon_matches` con **24.1 M inserts y 24.1 M deletes para 33,943 filas vivas**; **26,328 inserts en 240 s** (octubre, mes cerrado, y noviembre reescritos ~cada minuto); `POST /match` 8 llamadas en 30 días. Spec + 2 mutantes muertos. **Después, en prod (`805a86ba4`): 0 inserts y 0 deletes en 240 s**; el log del worker dice «no corro — sin_cambios» cada minuto, y con un documento nuevo de Kepler (14:39) corrió en 1.2 s y «escribió −0/+0 pareos y 0 estados» (el control: el aviso está vivo y decide). ⚠️ **NO MEDIDO: el antes/después del orden fijo sobre los pareos** (la corrida en seco contra prod no se autorizó); la primera corrida con orden fijo ya pasó sin que se mida cuántos pareos cambiaron de contraparte |
| **CB.75** 🧪 | C1 | **El encabezado del estado de cuenta de una cuenta que usa el banco se deriva de sus movimientos** (`encabezado-del-banco.ts`): totales = suma de movimientos vivos, inicial = `aperturaDelDia` del primer día, final = `cierreDelDia` del último; si la cadena no se afirma, «sin saldo» (`medido:false`). Se re-deriva al entrar una descarga y después de la carga del libro (que lo pisaba con el Excel). Commit `ac5998629`. | Antes: la descarga creaba el encabezado VACÍO → Cuentas, Cuadre 3 vías, ContPAQi y Conciliación iban a leer cero al pasar una cuenta. Hoy **ninguna de las 18 cuentas usa el banco** (`statement_source_since` vacío) y el libro dejó de cargarse el 10-nov: latente, destraba CB.73. Spec + 2 mutantes muertos; prueba contra base real extendida (`test-newdb-bank-estado-de-cuenta`), **NO MEDIDA local** (sin Postgres de pruebas): la corre el CI |
| **CB.76** 🔨 | C0–C1 | **Fechas fuera del periodo.** La carga del libro acepta el mes ±10 días; lo demás no entra y se dice por hoja (`fuera_del_periodo`, aviso en pantalla). Migración de datos `20261117133104_cb76_fechas_del_libro_fuera_del_periodo` corrige las 32 que ya entraron, por id. Commits `ac5998629` (código) y `ae79abc7f` (migración). | Medido: 47 renglones del libro a 1–7 días de su mes (legítimos), **0 entre 8 y 31, 32 a más de un mes (≈ $1.9 M)**: 0206-02-25 → 2026-02-25 (6), 2027-08-06 → 2026-08-06 (17), 01-ene en octubre → 2026-10-01 (9). Fecha real con dos testigos que coinciden: la cadena de saldos (día anterior y siguiente) y el documento de Kepler casado. ✅ **Migración aplicada en prod el 2026-11-17** (lote 1196, 14:17): verificadas por id las 32 (6 al 25-feb, 17 al 6-ago, 9 al 1-oct) y 0 renglones a más de un mes de su periodo. El guardia de la carga va con CB.75 (local) |
| **CB.77** 🚀 2026-11-17 | C2–C3 | **Bancos deja de afirmar lo que no midió.** Cierre: «Todo cuadra» ya no cuenta cuentas sin saldo (pendiente nuevo `saldo_sin_verificar`, sólo cuentas de banco). Conciliación: lee el estado guardado (`recon_estado`) en vez de «Ejecuta la conciliación», y lo que no casó se carga al abrir. La pestaña no dice «sin correr» mientras carga. Un error de saldos ya no se lee como «sin saldos»; respuestas de otro periodo no pisan al nuevo. Escrituras sólo con `FINANCE_BANK_GESTIONAR`. Subir el libro confirma y dice cuántos borró. Commit `fd334d1cf`. | **SANTANDER 5565 sin saldo de septiembre a noviembre** (sin ninguna descarga) y el Cierre la contaba entre «las cuentas que cierran». `check:pantalla finanzas-bancos`: 0 fallas nuevas antes y después; `check:templates(-types)` en verde. **Sin validación visual** |

| **CB.78** 🔨 (local `801b7654c`) | C2–C3 | **Las interfaces de Bancos, de 13 a 12** (Edgar: «sí, hazlo»). Sale **Capturas WhatsApp** de la barra (se borran su vista y su cliente; la ingesta del backend no se toca). **Factoraje** queda sólo con factoraje a proveedores, con su veredicto arriba y el error dicho: la parte banco ↔ ContPAQi eran las mismas cifras del Cuadre 3 vías. El **enlace cuenta de banco ↔ 102xxx** se muda a Configuración › Cuentas de banco (`accounts()` lo devuelve). El engrane y los ordenamientos de Configuración dejan de prometer lo que no hay. | 30 días: Capturas 1 consulta y 0 capturas en su vida; Factoraje 3 consultas, 0 al detalle, 0 enlaces. `check:pantalla` 317 pantallas, 0 nuevas; `ngc` 0 errores; specs 77/77. Sin validación visual. ⚠️ Desde septiembre el libro no trae movimientos de factoraje, así que la pestaña sale vacía hoy: es candidata a salir también cuando el libro se retire |

| **CB.79** 🔨 (local `fdf7bcbd9`) | C1–C3 | **La conciliación es sólo automática** (Edgar: «¿por qué existe un botón de conciliar cuando debería ser automático?»). El oyente (CB.53) suma a la ventana los periodos que nombra el aviso de Bancos y los de los últimos 12 meses con movimientos sin evaluar; salen «Conciliar» y «Enviar a Hallazgos»; «desactualizado» pasa a ser «hay movimientos sin evaluar» (`sin_evaluar`), porque desde CB.74 la fecha del último pareo ya no se mueve al correr sin cambios. | El botón: 15 usos en 60 días (12 de `superadmin`), «Enviar a Hallazgos» 0. El hueco que tapaba: **mayo y junio nunca se conciliaron (11,022 movimientos sin evaluar) y agosto tenía 105**; octubre y noviembre en 0 (control). Al desplegar, el oyente los pone al día solo: **medir después** el % de mayo, junio y agosto |

**Corrección de la auditoría:** «cheques en tránsito lento (2.4 s)» era falso. Ese promedio de 30 días lo inflaban
los días 18–26 de octubre (6–7 s). Desde el 28-oct tarda ≈ 70 ms (consultas: 70 ms y 40 ms con `EXPLAIN ANALYZE`).
Quedan arriba de 500 ms (últimos 7 días): `comisiones-kepler` 570 ms, `ingresos-control` 660 ms, `diagnostico`
905 ms de promedio pero ≈ 450 ms desde CB.71 (14-nov). Deuda declarada, sin ítem.

**Para decidir (Edgar), sin código todavía:**

- **Capturas de WhatsApp (CBW):** hecho en CB.78 (salió de la barra). El backend sigue montado; su «Validar» crearía
  el depósito dos veces (WhatsApp + banco) si alguien lo llama por la API.
- **Tareas de conciliación — corregido el 2026-11-17:** el «0 llamadas en 30 días» de la auditoría midió otra ruta
  (`/finance/recon-tasks`); la pantalla llama a `/finance/maat/recon-tasks`: **17 aperturas, Contabilidad 10 en 4
  días**, la última el 14-nov. Sus 15 pendientes son de enero (corrida del 24-jul) y **14 siguen sin casar en Kepler**
  (22 de 25 retiros, ≈ $5.7 M): trabajo real, no se cierran. Queda para Edgar: 4 están asignadas a cuentas de prueba
  (`superoot`, `superuser`, `rep_prueba`, `prueba`).
- **Subir libro / Sincronizar del Sheet:** el libro dejó de cargarse el 10-nov y el Sheet está inactivo. Se retiran
  cuando las cuentas pasen al banco (CB.73); antes no, porque hoy el libro es la única fuente de `bank_movements`.
- **Factoraje:** hecho en CB.78.

---

## 11. `[CB.80–CB.81]` El Cuadre con la descarga del banco, y «Generar en Kepler / póliza» por tipo (2026-11-17)

Edgar: *«/finanzas/bancos?view=cuadre debe funcionar con los movimientos de view=estados y tener un botón: generar en
Kepler y/o generar póliza»* → *«todas»* (todos los tipos de movimiento).

**El Cuadre con la descarga — `[CB.80]` 🔨 (local `32e8f5e2b`).** El Cuadre 3 vías lee `bank_statements` /
`bank_movements`; la descarga entra ahí sólo cuando la cuenta «usa el banco» (CB.60b/CB.73). Medido el 2026-11-17:
**0 de 18 cuentas** la usan, y el libro dejó de cargarse el 10-nov. Botón en Estados de cuenta: «Usar el banco en las
que cuadran», una confirmación, una por una, fallo parcial dicho. Requiere CB.75 en prod (encabezado derivado).

**«Generar» por tipo — `[CB.81]` ⬜ plan.** Un botón genérico **duplicaría dinero**: medido en octubre (el último mes
completo del libro), lo que no casó con Kepler es sobre todo lo que Kepler ya tiene de otra forma.

| Tipo (octubre, sin casar) | Movs · monto | Qué sería «generar en Kepler» | Carril que ya existe | Lo que falta | Póliza ContPAQi |
|---|---:|---|---|---|---|
| Cobranza (venta cobrada) | 361 · $8.6 M | **No se genera**: Kepler la registra por corte de sucursal (`U-A-5`), no por depósito | — | Declararlo en la fila («Kepler la tiene agrupada por corte») | La de la venta |
| Traspaso entre cuentas | 21 · $14.0 M | El `N-A-26` «Transferencia bancaria» | **Anexo TR** ([`FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md`](FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md), CB.91–98): medido el 2026-12-01, el detector caza 108 en noviembre y 39 faltan en Kepler | Escritor (CB.95), que espera DTR1–4 | — |
| Compra de mercancía (pago a proveedor) | 12 · $1.83 M | El pago `X-D-26` | **PGP.130** (escribe el `X-D-26` al casar el comprobante) | Desde el retiro: casar con el pago del Calendario y disparar ese carril | La del pago |
| Comisión bancaria + IVA | 73 · $14 mil | Gasto + pago de la comisión de terminal | **CB.62** (armador y vista; botón apagado) | CB.62.3 (captura real de un alta) y CB.62.4 (escritor apagado, `GRANT` 01–08, ensayo desde `md`, 3 candados) | **CP.8.91** banco × mes; falta la firma de Contabilidad de 5200650000 |
| Nómina, servicios | 10 · $0.20 M | La solicitud de gasto | **PGP.122** (se escribe en Kepler al firmar) | Crear la solicitud desde el retiro | La del gasto |
| Pago de crédito (capital) | 7 · $0.23 M | — | — | Sin carril: definir el documento con Finanzas | — |
| Devoluciones SPEI | 5 · $0.67 M | — | — | Sin carril | — |
| Sin clasificar | 9 · $2.1 M | — | — | Categorizar primero (CB.70) | — |

**Orden propuesto:** (1) en el detalle del Cuadre, cada movimiento del banco sin Kepler dice su carril y lleva a él (o
dice por qué no se genera) — sin escribir nada; (2) comisiones (CB.62.3–62.4: necesita un día que Finanzas no toque,
para capturar un alta real); (3) pagos a proveedor por PGP.130; (4) gastos por PGP.122; (5) traspasos, crédito y
devoluciones, que no tienen carril. Cada escritor sale apagado, con su ensayo desde `md` y su prueba negativa.

## 12. `[CB.82]` 🧪 El Cuadre 3 vías compara los mismos días (2026-11-17)

**De dónde sale.** Auditoría de `/finanzas/bancos?view=cuadre&period=2026-11` (nivel B + C: base de prod en sólo lectura y
código; sin pantalla viva). Las tres fuentes llegaban a días distintos y la pantalla comparaba el mes entero de cada una:

| Fuente | Último día (nov-2026) | Posterior al 10-nov |
|---|---|---|
| Banco (libro CUENTAS, una carga el 10-nov a las 14:09) | 10-nov | — |
| ContPAQi | 13-nov | $5.78 M dep · $4.01 M ret |
| Kepler (tesorería) | 17-nov | $4.38 M ent · $5.76 M sal |

BBVA 6721 salía con **−$2,165,287 «vs ContPAQi»** en rojo: cuatro pagos a proveedores (Effem, Mondelez…) del 10 y 11-nov que
Kepler y ContPAQi tenían y el banco no. El Δ Banco − Kepler del total era −$3.54 M / −$4.09 M por la misma razón.

**Las reglas (D1–D3, de Claude, con su porqué).**
- **D1 · Corte por LOTE de carga, sólo si el banco va atrasado (≥3 días).** El día de una cuenta es el último de su lote (mismo
  archivo; sin archivo, su propio estado de cuenta): todas las cuentas del libro comparten el 10-nov aunque una de poco
  movimiento termine el 6, y una cuenta que pase a la descarga diaria (CB.80) tiene el suyo. Un corte global tomaría el máximo.
  Un mes cerrado no se recorta (agosto–octubre llegan al último día; si el 31 cae domingo, el 30 no es atraso).
- ⛔ **D2 REFUTADA en su mitad ContPAQi el 2026-11-18** ([`VERDAD_ABSOLUTA` §38.5-3](../../VERDAD_ABSOLUTA.md)): contra una
  respuesta conocida (meses cerrados con el banco recortado a propósito), en depósitos tiene más del doble de error que cortar
  por fecha, porque ContPAQi fecha el depósito antes que el abono y la regla da por buenas todas las pólizas anteriores al
  corte. La mitad Kepler se sostiene. Además, la columna «Banco» es el libro, no la descarga (§38.1). **Reemplazada
  por `[CB.85]`** (§13): ContPAQi por pareo y lo no pareado aparte.
- **D2 · Kepler se corta por fecha; ContPAQi por fecha salvo lo que casa.** `fecha_efectiva` de Kepler ya es la del banco
  (CB.49). ContPAQi no: sus pólizas agrupan y se fechan después (los 136 depósitos de 6721, «VENTAS TLMKT», van al 11-nov).
  La póliza posterior al corte se queda si casa por importe exacto con un movimiento del banco de su cuenta que nadie haya
  tomado. Medido: 66.8 % de las 401 posteriores casan con su cuenta; contra otra cuenta (placebo) 0.5–1.2 %.
- **D3 · Lo que queda fuera se publica, y el día parcial se declara.** `ventana.fuera` por fuente; si el último día se cargó
  ese mismo día, la pantalla dice que puede venir incompleto (no se recorta un día más: el lado del banco es el total del estado).

**Además, de la misma auditoría.** El atraso del banco cuenta como atraso (antes `anyStale` sólo miraba Kepler y ContPAQi, y la
nota afirmaba «el banco va al día»); «sin comparar» dice su motivo (SANTANDER 1621 sí estaba enlazada y con estado; lo que faltaba
eran movimientos en ContPAQi); texto de estado con `-soft-fg` (de 2.15:1 / 3.30:1 a 7.09:1 / 7.13:1 en claro); la diferencia
contra Kepler, cheques en tránsito y «retiros» dejan el ámbar; filas que se abren con Enter; estado con palabra; encabezados
en llano y sin `kdm1`, `102` ni «falta redeploy».

**Medido (el `threeWay` real, sólo lectura contra prod, 2026-11-17).**

| | Antes | Después |
|---|---:|---:|
| nov · Banco − Kepler (ingresos / egresos) | −$3.54 M / −$4.09 M | +$0.81 M / +$2.15 M |
| nov · Banco − ContPAQi | +$8.70 M / +$7.05 M (días mezclados) | +$9.91 M / +$10.23 M (ContPAQi con 51 % del dinero del banco casado: captura pendiente, ya dicho) |
| nov · BBVA 6721 diferencia | −$2,165,287 | −$592,247 (dos pagos del 10-nov, el día parcial) |
| oct (control: banco al día) | — | idéntico al centavo, sin corte |

**Pruebas.** `three-way-explain.spec.ts` 3/3, rojo al quitar el filtro (2 ✗). `ngc --noEmit` 0 errores, con control
(`TS2339` visto). `check:pantalla` sin fallas nuevas; `boundary`, `templates`, `estilos` en verde.
`test-newdb-bank-threeway-cobertura.js` (sólo lectura, prod): 14 ✓ / 2 ✗; los dos ✗ son de noviembre, comparan el % casado
(consulta exacta) contra el drill por cuenta (±$1) — ninguno de los dos se tocó: **anterior a CB.82**, queda para revisar.
**Sin validación visual.**

**Pendiente de la misma auditoría.** La lista de cheques se topa en 50 sin aviso (hoy 19). La vista por día no recorta
(muestra los días posteriores con banco en cero, que es lo que son).

**⛔ Corregido el 2026-11-18: la «latencia» de la auditoría NO existe hoy.** La auditoría citó «cuadre 815 ms, cheques en
tránsito 2.4 s (hasta 10 s)»: era el promedio de 30 días de `analytics.ui_usage`, que mezcla dos regímenes. La serie por día
(`finanzas_operativo`) tiene un escalón el **28-oct**: cheques 6.5 s → 70 ms, cuadre 2.1 s → 190 ms, detalle 2.0 s → 150 ms.
No fue toda la API (Comercial y Logística no bajan ese día): es `1fd46ce06` (27-oct), «Bancos lee la tabla del trigger, fuera
el REFRESH de cada minuto». `ui_usage` mide dentro del servidor (interceptor de Nest), así que el túnel no entra.

| Endpoint (últimos 7 días, todos los roles) | Promedio | Máximo de un día |
|---|---:|---:|
| `three-way` | 207 ms | 513 ms |
| `three-way-detail` | 183 ms | 661 ms |
| `cheques-transito` | 73 ms | 168 ms |
| `diagnostico` (lo pide la carcasa de Bancos en cada vista, no el Cuadre) | 306–310 ms (17 y 18-nov) | ~890 ms |

`diagnostico` bajó de ~1,000–1,300 ms a 438 el 14-nov y ~306 desde el 17: es `[CB.71]` (`7bb8aec9a`), que dejó «NO MEDIDO:
latencia tras desplegar»; queda medido aquí. El resto cuadra con el código: con el servicio real en sólo lectura, `diagnostico`
tarda 78 ms en noviembre y 208 ms en un mes cerrado, y prod suma un costo fijo de ~30 ms por petición (`balances` 8 → 42 ms,
`statements` 5 → 33 ms). Las 6 llamadas de la carga en ráfaga no se estorban (diagnóstico 78 → 108 ms).

**Lo que CB.82 agrega** (antes `815e5892b` contra después, intercalados, 5 corridas, mediana; el viaje laptop→prod es 1 ms):
`three-way` nov 115 → 147 ms (17 → 23 consultas), oct 165 → 180 ms; `three-way-detail` +5 a +10 ms (10 → 14 consultas).
NO MEDIDO: a qué se deben los máximos de un día arriba de 500 ms (`ui_usage` guarda sólo el máximo diario, no el reparto).

## 13. `[CB.85]` 🧪 El Cuadre 3 vías usa el banco de verdad y ContPAQi entra por pareja (2026-11-18)

**De dónde sale.** [`VERDAD_ABSOLUTA` §38](../../VERDAD_ABSOLUTA.md): la columna «Banco» era el libro CUENTAS (a mano), el
banco de verdad es la descarga (`bank_statement_lines`), y ContPAQi no tiene fecha de banco pero sí mes. La regla de
`[CB.82]` para ContPAQi quedó refutada (§38.5-3). Edgar: «sí, hazlo».

**Las reglas (D1–D3, de Claude, con su porqué).**
- **D1 · «Banco» = la descarga donde su cuadre va de punta a punta.** El juicio es el de `[CB.73]` (mismo primitivo, ahora en
  `cuadre-de-cuentas.query.ts`). El «Banco» de la cuenta es el libro del mes menos lo que la descarga no trae, más lo que sólo
  trae la descarga: la partición de `[CB.64]`, así lo que el libro tiene y el banco confirma conserva su id, su categoría y su
  conciliación. Sin descarga que cuadre, el libro de siempre (las cifras no cambian) con el porqué en la fila.
- **D2 · ContPAQi por pareja mientras el banco no cubre el mes.** Mes en curso siempre (ContPAQi fecha el depósito hasta ~9
  días antes que el abono); mes cerrado sólo si su banco va atrasado (≥3 días). Entra lo que casa 1:1 (exacto, luego ±$1) con
  el banco cargado; lo demás va a `contpaqi_sin_pareja` y se publica. Mes cerrado al día: el mes contable entero, como antes.
- **D3 · El detalle lee lo mismo que la fila.** Mismo banco (`leerBancoDelCuadre`, acotado a la cuenta), mismo pareo
  (`parearPorImporte`) y mismo orden (fecha, id): la cifra de la fila se recorre en su detalle.

**Medido (código real, sólo lectura contra prod, 2026-11-18).**

| Control | Resultado |
|---|---|
| Octubre (banco al día): totales y cada cuenta contra la versión anterior | idéntico al centavo |
| Noviembre: fuente del «Banco» | 15 cuentas con descarga (llega al 18-nov); 3 con libro: 1604 (rota del 3 al 10), 3660 (la entrada no cuadra), 5565 (sin descarga) |
| Noviembre: Σ del detalle = fila (banco y ContPAQi pareado) | 18 de 18 cuentas |
| Testigo de entrada en lote contra el original | 90 de 90 casos iguales (18 `null`) |
| Pareo rápido contra la implementación original | 3,000 casos aleatorios iguales |

**Pruebas.** `banco-del-cuadre.spec.ts` 7/7, rojo al romper el desempate y al dejar entrar lo que no casa; `libs/finance`
bank 215/215; front bancos 64/64 (`three-way-explain.spec.ts` con el campo nuevo); `tsc` de `libs/finance` sin errores
nuevos (39 TS1272 previos); `ngc` 0 en estos archivos (4 ajenos sin commitear). `test-newdb-bank-threeway-cobertura.js` 14 ✓ /
2 ✗, las mismas de antes de CB.82 (comparan el % casado de CP.8.89, que sigue midiendo contra el libro). **Sin validación visual.**

**Latencia.** `three-way` de noviembre: mediana 128 → ~400–450 ms desde la laptop (viaje a prod 1 ms; prod suma ~30 ms):
bajo la regla de 500 ms, con poco margen. Lo que se ve desde la laptop es el traslado de las filas: la consulta de la descarga
tarda 10 ms en la base y ya tiene índice (§14 corrige lo que decía aquí). Ya recortado: el testigo en una consulta con `LATERAL` (16 ms contra 80 con
`max()`, mismas filas), el pareo con búsqueda binaria y el detalle acotado a su cuenta (100–225 ms según la carga).

**Pendiente.** Resuelto o medido en §14 (`[CB.86]`).

## 14. `[CB.86]` 🧪 Lo pendiente del Cuadre: el % casado del mismo pareo, la paridad R7 y la lista de cheques (2026-11-18)

**Hecho.**
- **% casado (CP.8.89) del mismo pareo que el cuadre.** `compararContpaqi` parea una vez todas las cuentas enlazadas contra
  su banco (la descarga donde cuadra) con `parearPorImporte` (±$1) y de ahí salen lo que entra al cuadre y el % casado. Se
  retira `SQL_CONTPAQI_CASADO` (al centavo, contra el libro). Las 2 ✗ de `test-newdb-bank-threeway-cobertura` eran esa
  diferencia de tolerancia; el cruce pasa a ser contra el detalle del cuadre (`threeWayDetail`, una lectura por cuenta).
- **Paridad registrada (R7, VERDAD §38).** La misma prueba compara, en cada cuenta con descarga, el «Banco» publicado contra
  una suma SQL independiente: la descarga sin renglones repetidos desde su primer día + el libro de antes. Umbral $1.
- **Error de CB.85 que encontró esa paridad.** El pareo de CB.64 (`descargaEnMovimientos`) usa ±3 días de margen; con todo el
  libro, una salida que el banco cobró el 11-nov (STDR 2169, $2,187.80) se pareaba con otra igual que el libro tenía el 9 —
  antes de la descarga— y el «Banco» se quedaba con una. Son dos: la descarga abre el 10 en el saldo con que el libro cerró
  el 9, con la del 9 ya restada. Arreglo en `leerBancoDelCuadre`: el pareo sólo usa el libro desde el primer día de la
  descarga (llama directo a `descargaEnMovimientos`; el campo que CB.85 había agregado a `leerDescargaDelPeriodo` se retira).
- **Cheques en tránsito.** La lista llega a los N del encabezado: 50 de mayor importe y «Ver los N restantes».

**Medido (sólo lectura contra prod, 2026-11-18).**

| | |
|---|---|
| Prueba de cobertura | 32 ✓ / 0 ✗ (antes 14 ✓ / 2 ✗); 16 paridades por cuenta, todas al centavo |
| Octubre contra la versión anterior | idéntico |
| Noviembre | 18/18 recorribles; 2169 recupera $2,187.80 en salidas; 40.6 % casado |
| Latencia (misma tanda, prod cargado) | nov −41 ms (sin la consulta aparte); oct +100 ms (parea en JS lo que hacía SQL) |

**Medido, sin cambio de código.**
- **El ~23 % del banco «sin pareja en Kepler»** se descompone con los estados de `[CB.41]` (1–10 nov, $52.6 M): 79.2 % casado
  1:1, 5.2 % venta que Kepler parte, 3.6 % sólo en ContPAQi, 3.4 % traspasos, 2.0 % factoraje; **sin explicación 6.5 %**
  ($3.4 M), todo retiros: dos transferencias que sólo trae la descarga (2169 SPEI $1.1 M, 4176 pago a tercero $0.86 M; no
  están ni en el libro ni en Kepler), pagos a proveedor sin documento 1:1 en Kepler (De la Rosa, Bolsas de los Altos,
  Fábricas Selectas) y crédito/capital/intereses.
- **Índice para la latencia: no hace falta.** `bank_statement_lines` ya tiene `(tenant, cuenta, fecha)`; la lectura del mes
  tarda 10 ms en la base. Lo que se ve desde la laptop es el traslado de ~2,900 filas. (Corrige lo dicho en §13.)
- **ContPAQi como vista sobre `contpaqi_ods` (regla 1).** La consulta del importer sobre la réplica reproduce la tabla:
  167,569 filas en las dos, 0 de más o de menos, 0 diferencias en cuenta, fecha, flujo, importe, mes o póliza. El concepto
  difiere en 1,761, y **la que está mal es la tabla**: Contabilidad corrigió conceptos de póliza después de cargarlos («falta
  Fact de PAGO COMISIONES» → «PAGO COMISIONES BBVA 4885») y el importer, incremental por movimiento, no ve cambios del
  encabezado. Pero como vista tarda **188 ms** por mes contra **2 ms** de la tabla: pide un índice `(ejercicio, periodo)` en
  `ct_movimientospoliza` (1.17 M filas: fuera de horario), cambiar 4 lectores (Bancos, Caja General, Maat, escáner de
  feeds) y retirar el importer de `md`. **Decisión de Edgar.**

**Sin validación visual.**

## Observaciones de diseño UI — revisión del plan (2026-10-26)

> **Con qué se miró: el plan, no la pantalla** (nivel C). Nada visual se da por medido; lo que
> sólo se comprueba con la pantalla viva va como criterio a verificar. La ley es
> [`ESTANDAR_DE_INTERFACES.md`](../../ESTANDAR_DE_INTERFACES.md) (§ = sus secciones) y su
> implementación [`DESIGN.md`](../../../DESIGN.md). Severidad: 🔴 la pantalla afirmaría algo falso,
> escondería lo que importa o perdería trabajo — **bloquea pasar C3 a 🚀** · 🟠 se resuelve dentro
> de la fase · 🟡 mejora; si no entra, queda como deuda con nombre.
> La pantalla existe: cada observación es un criterio a verificar en ella, no un defecto medido.

**La pregunta que contesta (prueba de la frase, §4.0b):** *«¿El banco de este mes cuadra con
Kepler, y qué falta para que cuadre?»* — «qué falta» es la evidencia del mismo veredicto: una
pregunta. ⚠️ Pero el plan reparte ese veredicto en pestañas que contestan variantes de «¿cuadra?»
con universos distintos — «¿Cuadra?» (diagnóstico), «Conciliación Kepler» (control total contra el
102), «Cuadre» (pareo por transacción), «Cuadre 3 vías» (banco · Kepler · ContPAQi), «Cierre» y «vs
ContPAQi» (CP.2) —: conflación repartida en pestañas (§4.0 A). Corte: una sola pestaña dice el
veredicto y nombra los controles; las demás son la evidencia de cada control y se llaman por su
pregunta (CB.UI.6).

**Jerarquía propuesta (§3.7 · DESIGN §Q.5):** primario = el veredicto del mes, con los controles
que lo sostienen (cuadra · no cuadra · sin medir) · secundario = los descuadres por monto, cada uno
con su acción · terciario = el movimiento, su folio y su categoría.

| # | Sev | Observación (desde la silla de quien la usa) y costo | Ley | Criterio de aceptación |
|---|---|---|---|---|
| CB.UI.1 | 🔴 | **Dos pareos para el mismo movimiento.** La pestaña Cuadre «arma su propio pareo, con su propio pool» y `runMatch` arma otro; por eso `UA0701-0000214` quedó **«casado en la base y "En ContPAQi" en pantalla, a la vez»**. CB.49 alineó la fecha de los dos; la duplicación sigue. Sólo el cambio de fecha movió **27 movimientos ($338,687)** de julio: cualquier otra diferencia entre los dos pools vuelve a partir la verdad. | §1.5 · §5.4 | Un solo resolvedor del estado de pareo por movimiento, que leen todas las pestañas. Prueba que, para un periodo, compara el conjunto «casado» de Cuadre contra `bank_recon_matches` y exige igualdad; prueba negativa: un pool distinto la pone en rojo. |
| CB.UI.2 | 🔴 | **«El banco agrupa» se pliega como explicado sin estar casado.** En julio, **750 cobros / $7,849,442** sin depósito de su importe van a una sección cerrada de las «explicadas» (CB.50). La evidencia prueba que no hay pareo 1:1 (9 de 10 sin depósito en ±60 días), no que el banco los haya agrupado; y el mes da **$78.4 M en Kepler contra $69.6 M en banco**. Rotularlo «explicado» y plegarlo esconde $7.8 M que nadie casó. | §1.1 · §2.1 · §4.0c | Nombre «Sin depósito propio (probable lote)». La sección, cerrada, dice cuántos y cuánto. La pantalla deriva la comparación del rango: «750 cobros, $7,849,442 sin depósito propio · depósitos sin casar en esos días: $Y → diferencia $Z»; si la diferencia no es cercana a cero, la sección no va entre las explicadas. El color de acción lleva texto (§2.3). |
| CB.UI.3 | 🔴 | **Una cuenta cargada sin movimientos se lee como «no hubo movimiento».** La 1604 tiene estado de cuenta en abril y **cero movimientos en mar/abr/may**; el sync del Sheet (CB.23) marca `deleted_at` lo que no vino en el último pull, así que una hoja mal leída vacía la cuenta del mes sin aviso (el parser ya tiró ~82 movimientos en silencio). En abril, **el 59 % del «sin explicar» ($17,879,000)** era falta de cobertura. | §1.3 · §3.5 | En «Cuentas», matriz cuenta × mes con cuatro estados con texto: «N movimientos» · «Cargado sin movimientos — revisar» · «Sin estado de cuenta» · «Sin medir». Cada sync dice «Último sync hh:mm: +A, −B por cuenta», y un barrido que quita más de N filas de una cuenta se avisa en el encabezado. `[CP.8.85]` pide la misma lista (Santander 2169 y 1604 de mayo; Bajío 3660 de abr/jun/sep): una sola fuente para las dos fases. |
| CB.UI.4 | 🟠 | **«Conciliado %» mide sólo retiros y casi siempre está viejo.** Es monto casado / monto de retiros, y se lee como «el banco está conciliado al 63 %». Octubre marcaba **62.9 % contra 89.1 %** de septiembre sólo por no re-correr, y CB.53 (correr al llegar el dato) está apagado y sin desplegar. | §1.1 · §1.6 · §3.6 | Rótulo «Retiros casados con Kepler: 63 % del monto»; los depósitos, con su propio indicador. «Desactualizado» dice desde cuándo y por qué («se cargó el estado de cuenta después del último pareo»). Con CB.53 encendido, la pantalla dice cómo corre («al llegar un documento de Kepler») y si hay una corrida en vuelo; el botón «Conciliar» se deshabilita al primer clic. |
| CB.UI.5 | 🟠 | **El banner ✓/✗ (CB.9) es binario sobre cinco controles distintos** —clasificación, saldo por cuenta, cuentas sin cargar, traspasos TI=TE, diferencia contra Kepler—, y alguno puede estar sin medir o viejo. Un ✓ con un control sin medir es verde por omisión, el mismo defecto que CB.46 quitó del `?? 100`. | §1.3 · §2.3 · §3.1 | Tres estados con texto: «Cuadra» · «No cuadra: 3 controles» · «No se puede decir: 1 control sin medir», con cada control nombrado y navegable a su pestaña. Nunca el glifo solo. |
| CB.UI.6 | 🟠 | **Nadie sabe qué pestañas quedan.** La lista de CB.9 es del 22-jul e incluye «Admin», que `[CB.14]` borró («edición no usada»); después se sumaron «Cuadre», «Cuadre 3 vías», «Cierre» y «vs ContPAQi». Cinco nombres para variantes de «¿cuadra?». | §4.0 A · §3.9 · Hick | El plan publica el mapa vigente con la pregunta de cada pestaña. «¿Cuadra?» es la única con veredicto; las demás se nombran por su control («Saldos por cuenta», «Contra Kepler», «Contra ContPAQi»). «vs ContPAQi» (CP.2) y la parte por cuenta de «Cuadre 3 vías» (CB.24) se funden: leen el mismo `contpaqiCompare`. |
| CB.UI.7 | 🟠 | **«Sin categoría» denuncia y no lleva a arreglarlo.** **5,686 egresos, $53.2 M** (ene–oct). El plan sigue describiendo la reclasificación en línea (CB.3) y el Admin de reglas (CB.6), que `[CB.14]` retiró; el lugar real hoy es el puente ContPAQi (`[CP.8.80]`). | §3.4 · §1.1 | CB.3 y CB.6 se marcan retirados en el plan. Cada «N sin categoría» de Bancos lleva a «Categorizar» del puente con el filtro del movimiento puesto. Los **4,504 de Caja General ($12.5 M)**, que el puente deja fuera, declaran su lugar (CGA) o su deuda. |
| CB.UI.8 | 🟠 | **«Fecha» ya no siempre es la misma fecha.** Desde CB.49 se parea por `fecha_efectiva` (complemento SAT si existe, póliza si no) y **153 documentos ($2,030,366)** cambian de mes. Quien compara contra la póliza de Kepler ve otra fecha y no sabe por qué. | §1.1 · §1.6 | La columna se llama «Fecha de pago». Cuando viene del complemento lleva marca con texto («del complemento SAT · póliza 12/08»). La declaración `fecha_no_confiable` por cuenta × tipo de documento se muestra en la pestaña de pareo con el monto que afecta. |
| CB.UI.9 | 🟠 | **Subir un estado de cuenta (CB.2.1) deriva el periodo del nombre del archivo.** La compuerta de CB.46 rechaza todo si las fechas no caben, pero la persona se entera después. Y **23 movimientos ya en prod tienen el año mal ($1,579,507**: 17 en 2027, 6 en el año 0206). | §4.5 · §1.3 | Vista previa antes de confirmar: «Periodo por el nombre: julio 2026 · fechas del archivo: 01/08–31/08 · 2,393 movimientos en 19 cuentas». El rechazo dice qué filas y por qué. Los 23 se muestran en su periodo con chip «Fecha inválida», nunca en 2027. |
| CB.UI.10 | 🟠 | **Las diferencias viven dos veces.** CB.7 las manda a `/finanzas/hallazgos` (188 retiros de $50 k o más en el smoke). El plan dice que re-sincronizar «actualiza, no duplica», pero no que un retiro casado después cierre su hallazgo; con CB.53 encendido eso pasa todos los días, y Hallazgos contaría trabajo que Bancos ya no ve. | §1.5 | Un hallazgo de banco cuya condición ya no existe en el último pareo sale de pendientes con «Ya casó el dd-mmm». Para un mismo periodo, Bancos y Hallazgos cuentan lo mismo (prueba). Mismo punto en Maat (MAAT.UI.5) y en VP.4.4 (VP.UI.9). |
| CB.UI.11 | 🟡 | **Códigos y jerga en las declaraciones:** «suc. 01», «suc 00», «6721 × U-A-7», `fecha_no_confiable`, `traspaso_sin_contraparte`. | §3.8 · nombres, no códigos | Sucursal con la pipe `\| sucursal` (Padre Hidalgo, Oficinas); el documento con su nombre («Cobro CFDI (U-A-7)»); los términos en `app-context-help` desde el diccionario. |
| CB.UI.12 | 🟡 | **Sin validación visual desde julio.** CB.3 dice «validación visual manual pendiente» desde el 22-jul; CB.46, 47 y 50 son 🔨 local; el roadmap marca CB 🚀 y la cabecera del plan, 🔨. El bloque rayado «no se pudo medir» (CB.47) y el ✓/✗ son justo lo que puede desaparecer en Alto Contraste. | método §4 · §2.3 | Ninguna de esas piezas cuenta para 🚀 sin revisión en nivel A con `auditoria-diseno` (claro, oscuro y `forced-colors`). La cabecera del plan y el roadmap dicen el mismo estado. |

**Lo que esta revisión no cubre:** el tiempo de la pestaña Cuadre (el plan midió 7.0 s por un Seq
Scan sobre `kdm1`, contra la regla de 1 s; se arregla con un índice con ventana y autorización, no
en la pantalla), contraste y teclado reales (nivel A) y el texto final de los avisos, que se valida
con quien concilia.
