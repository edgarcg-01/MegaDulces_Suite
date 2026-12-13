# Fase CC — Comprobantes de Cobranza (depósito + OCR)

> Adjuntar el comprobante de **depósito** (imagen/PDF) a un **cobro de Kepler**, con **OCR**, ligado por `(sucursal, folio)`. Digitalización de archivos = evidencia **read-only** sobre el ERP (no crea ni escribe cobros). Captura en oficina (`/finanzas`).

## Tesis

Un cliente a crédito paga con transferencia/depósito y manda la ficha. Hoy esa ficha vive en WhatsApp/papel, sin ligarse al cobro. CC digitaliza ese adjunto: el capturista **elige el cobro** (de la lista de Kepler), **sube la ficha**, corre **OCR** (Claude vision), el sistema **compara el monto** OCR vs el del cobro (chip de cuadre) y guarda la evidencia. Validación/rechazo HITL. Hereda ADR-016 (motor/humano decide, LLM fuera del dinero) y el patrón de `finance.expense_proofs` (GX.7).

## Dónde vive el cobro en Kepler (decode)

- Documento **`Collect1`** (taxonomía `md.doctype`), folio serie **`UA0501`**.
- En `md.kdmm` = **`U-A-5-1` "Cobro PUE"**, clave `KFUA0501`, asiento **C 102 Bancos / A 115 Clientes**.
- Filtro exacto en `md.kdm1`: `c2='U' AND c3='A' AND c4=5` (NO todos los abonos nat A — grupos 20/21/25/26/30/35 = devoluciones/notas de crédito → cuenta 403, no son cobros). Hermano fiscal `U-A-7-1` "Cobro CFDI" (0 filas en CEDIS).
- Cols header: `c1`=suc · `c6`=folio (**único**, 23771/23771) · `c9`=fecha · `c10`=cliente_code · `c24`=concepto · `c16`=monto · `c32`=beneficiario.
- Fuente = **CEDIS `md_00`** (centraliza la cobranza; sumar sucursales duplica). Total UA0501 = $369.5M. Con ficha (depósito/transferencia/tarjeta) = **5,227** de 23,771.

## Arquitectura

| Capa | Qué |
|---|---|
| `analytics.erp_collections` | Espejo read-only de los cobros de Kepler (PK `(tenant, suc, folio)`, sin RLS, filtro tenant explícito). Lo puebla el importer. |
| `finance.collection_deposits` | Nuestro registro: adjunto `files` jsonb + campos OCR + `monto_match` + estado `recibido→validado\|rechazado`. RLS forzado (calca `expense_proofs`). |
| `import-collections.js` | CEDIS `md_00`, filtro U-A-5, deriva forma_pago + tipo_cuenta, UPSERT aditiva sin churn. |
| `LlmExtractorService.extractDepositSlip()` | Claude Haiku vision, imagen **y PDF nativo** (bloque `document`); campos ficha MX (monto/fecha/banco/cuenta_dest/referencia SPEI/ordenante/metodo). Degrada sin `ANTHROPIC_API_KEY`. |
| `libs/finance/.../collection-deposits` | Backend: `listCobros` ⋈ evidencia + KPIs, `uploadFile` (Cloudinary), `runOcr` (preview), `attach` (calcula cuadre, tolerancia $1), `validate`/`reject`. Endpoints `/finance/collections`. |
| `/finanzas/cobranza` | Frontend Operations: tabla densa de cobros + chip de cuadre + panel adjuntar (subir → OCR → editar → guardar) + validar/rechazar. |
| Permisos | `FINANCE_COLLECTIONS_VER` (capturista adjunta) / `FINANCE_COLLECTIONS_GESTIONAR` (revisor valida). Independencia por módulo. |

## Estado

| Slice | Estado | Verificación |
|---|---|---|
| CC.0 Fundación (mig + importer + OCR) | ✅ commit `6fccdffb` | importer 23,771 cobros / $369.5M / 5,227 con ficha; build api |
| CC.1 Backend (módulo + permisos + wire) | ✅ commit `9577b1ca` | smoke `test-newdb-collection-deposits` 18/18; build api |
| CC.2 Frontend (`/finanzas/cobranza`) | ✅ commit `9a83bbd9` | build view OK; validación visual manual pendiente |
| CC.3 Controles (cuenta propia + folio electrónico dedup) | ✅ 2026-08-04 | mig `20260804190000`; smoke 26/26; builds api+view OK |
| CC.4 Three-way match (abono real en banco, CB) | ✅ 2026-08-04 | smoke 28/28; builds api+view OK; sin migración (read-only) |
| CC.5 Persistir conciliación (bank_recon_matches) | ✅ 2026-08-04 | smoke 31/31; builds api+view OK; sin migración |
| CC.6 Caso B — abonos en banco sin cobro (bank-first) | ✅ 2026-08-04 | smoke 34/34; builds api+view OK; sin migración |
| CC.7 Ficha-first (foto → OCR → busca el cobro solo) | ✅ 2026-08-04 | smoke 35/35; builds api+view OK; sin migración |
| PROD migraciones | ✅ 2026-08-04 | Railway **batch 158** (CC.3 `20260804190000` + 4 aditivas RA/smart-search) |

### CC.7 — Ficha-first (optimización de tiempos de captura)

Invierte el flujo para el caso común. Antes: elegir cobro → subir ficha. Ahora: **botón "Capturar ficha"** → tomar foto/archivo → OCR lee monto+fecha → `matchCobrosByOcr()` **busca el cobro solo** (mismo monto ±$1, fecha ±7d, prioriza los sin comprobante) → el capturista da un tap en el cobro sugerido → revisa campos → guarda. Solo si el OCR no encuentra match (o leyó mal el monto — editable + "Buscar cobro"), cae a **búsqueda manual** por folio/cliente/monto. Endpoint `POST /match-cobro` (VER). El diálogo de adjuntar se reusó: soporta `attachTarget=null + captureMode`, muestra el matcher y al elegir cobro aparecen los campos + Guardar. Elimina el paso de buscar el cobro a mano en el flujo feliz. **Pendiente prod CC.7:** redeploy api+view.

### CC.6 — Caso B: el dinero entró pero NO hay cobro (bank-first)

El inverso del three-way (banco → cobro). Nueva vista "Abonos sin cobro" en `/finanzas/cobranza` (toggle de modo): lista los movimientos de banco **clasificados como cobranza** (categoría CB `cobranza`, `amount_in>0`) que **NO están ligados** a ningún cobro (`whereNotExists bank_recon_matches`). Cada fila marca `tiene_candidato` (hay un cobro de mismo monto ±$1 y fecha cercana, sin ligar → **linkable**) vs **huérfano** (sin cobro → investigar, resaltado). Endpoints `GET /bank/unmatched`, `GET /bank/:id/candidates`, `POST /bank/:id/link` (bank-first, reusa `writeReconMatch`). KPIs: abonos sin ligar, $ sin conciliar, huérfanos.

**Realidad de los datos (enero prod):** 2,906 abonos de cobranza sin ligar · **242 con candidato** (quick wins) · 2,664 "sin cobro". ⚠️ Ese 2,664 está **inflado por la granularidad banco-vs-Kepler** (banco = depósito en bulto que cubre N cobros; Kepler = por cobro) — NO son 2,664 huérfanos reales. El match 1:1 por monto solo caza los depósitos que casualmente = un cobro. El **Caso B preciso** necesita match por **suma de cobros = monto del abono** (agrupación), diferido. **Pendiente prod CC.6:** redeploy api+view.

### CC.5 — Persistir la conciliación (el cobro queda ligado a su abono, y CB lo ve)

CC.4 solo **sugería**. CC.5 **cierra el lazo**: el revisor confirma cuál abono es y se persiste en `finance.bank_recon_matches` (la tabla de CB) con `kepler_doc_tipo='UA0501'`, `kepler_doc_folio=folio`, `kepler_cuenta='102'`, `kepler_amount=cobro_monto`, `match_type` (`exact` si cuadra ±$1, si no `manual`). El movimiento pasa a `recon_status='matched'`. Endpoints `POST /:id/bank-match` (confirmar) y `POST /:id/bank-unmatch` (deshacer, revierte a `pending` si el abono queda libre), permiso **GESTIONAR**. `detail()` lee las conciliaciones vía `linkedBankMovements()` y muestra "Conciliado con el banco" (verde, por quién/cuándo, con botón deshacer) en vez de los candidatos. Idempotente (`onConflict...merge`). Modelo a **nivel cobro**: un abono puede ligarse a N cobros (multi-folio), cada uno una fila. **Integra con CB**: el cobro conciliado desde Cobranza aparece como movimiento `matched` en la conciliación bancaria. **Pendiente prod CC.5:** redeploy api+view + re-login.

### CC.4 — Three-way match: ¿el dinero ENTRÓ al banco?

La ficha (CC.3) prueba que se **depositó**, no que **entró**. CC.4 cierra el eslabón cruzando el depósito contra el **estado de cuenta real** (`finance.bank_movements`, fase CB):

```
cobro Kepler  ↔  ficha OCR (CC.3)  ↔  abono real en banco (CC.4)
```

`bankMatch()` (en `detail()`, momento de revisión) busca el abono por **cuenta propia** (`bank_account` cuyo `account_label` es sufijo de `ocr_cuenta_dest`) + **monto del depósito** (OCR, tol $1) + **ventana de fechas** (−1/+6 días de la fecha de la ficha). Sin clave SPEI en el feed CB, el match es por (cuenta, monto, fecha). Estados: `confirmado` (1 abono), `multiple` (varios candidatos → humano elige), `sin_match` (no aparece → bandera), `sin_dato` (falta monto/fecha). Read-only: **informa**, no escribe la conciliación (persistir en `bank_recon_matches` con `kepler_doc_tipo='UA0501'` es el siguiente paso natural). UI: bloque semáforo en el diálogo de ver con los movimientos candidatos (banco/cuenta/fecha/monto/concepto).

**Limitación conocida:** el feed CB local es enero-2026; en prod el match solo aplica a periodos cargados. Multi-folio (1 depósito = N cobros) casa a nivel **depósito** (la ficha trae el total), no por cobro individual. **Pendiente prod CC.4:** redeploy api+view (sin migración nueva).

### CC.3 — Controles derivados de fichas reales (Comprobante Universal de Sucursales)

Dos comprobantes reales (Banorte, cuenta `1326933041` titular Luis Francisco López Gutiérrez, depósitos de efectivo de ruta ~$8,850) destaparon dos controles:

- **Cuenta destino propia** (`finance.collection_deposits.cuenta_propia`): `ocr_cuenta_dest` termina en un `account_label` de una cuenta `bank` de `finance.bank_accounts` (fase CB). Ej.: `1326933041` → termina en `3041` = BANORTE 3041 ✓. Depósito a cuenta NO reconocida = bandera roja. Lo calcula el servicio al `attach`; backfill en la migración.
- **Folio electrónico como llave de dedup determinista** (`ref_norm`, columna GENERATED STORED = solo dígitos de `ocr_referencia`, índice parcial vivo). Estructura decodificada: `DDMMYYYY·sucursal·claveBanco(311)·ventanilla·No.Tran·HHMM`. Misma referencia en dos cobros = mismo depósito → **se informa** (multi-folio legítimo: un depósito cubre varios cobros, ej. manuscrito "448/441/761") **o** ficha repetida. HITL: el revisor decide, no se bloquea.

Superficie: badge de alerta (`pi-flag-fill`) en la tabla, tags "Cuenta propia/NO reconocida" + "Referencia duplicada" en el diálogo de ver, KPI "Alertas de control", toasts al adjuntar. Backend: flags en `listCobros`/`detail`/`attach`. Deferred (sigue en pie): three-way match contra el abono bancario real (CB) — este slice NO prueba que el dinero entró, solo que la ficha va a cuenta propia y no está repetida.

**Pendiente prod (CC.3):** aplicar mig `20260804190000` a Railway + redeploy api+view + re-login.

## Decisiones fijadas

- Ancla = cobro Kepler `UA0501` (grupo 5), read-only. Captura = oficina. Fuente = CEDIS `md_00`. Match de monto = sugerencia, valida humano (tolerancia $1).
- `RolesGuard` chequea clave exacta; ability.factory solo para god-mode admin (NO requiere mapear FINANCE_*).

## Pendiente prod (feature vivo)

1. **Redeploy código** api+view a Railway (git push → rebuild) — commits locales sin push.
2. **Correr `import-collections.js`** desde máquina LAN con `DATABASE_URL_NEW=<prod>` para poblar `analytics.erp_collections` (Railway no alcanza CEDIS `md_00`).
3. **Re-login** (permisos en el JWT).
4. Rotar la credencial prod de Railway (expuesta en sesión).

## Diferido

- Cron del importer (agendar como los otros feeds).
- Conciliación automática cobro↔ingreso bancario (CB `finance.bank_movements`) y cobro↔abono Kepler.
- Captura desde campo (vendedor `apps/vendor`) / cliente (WhatsApp/portal).
- Grupo 7 "Cobro CFDI" (0 filas en CEDIS hoy) + complemento de pago CFDI `kdfe33pagm2`.

---

## CC ext — Pago a proveedor + Orden de entrada (✅ local 2026-08-03)

El mismo patrón (adjunto + OCR + HITL, evidencia read-only sobre Kepler) para dos papeles más de compras. **Dos módulos dedicados** (calcan Cobranza; decisión Edgar 2026-08-03).

### Decode (probe en vivo Kepler `md_00`, 2026-08-03)

| Papel | Doc Kepler | Filtro `kdm1` | Universo | Columnas clave |
|---|---|---|---|---|
| Pago a proveedor (transferencia) | **`XD2501`** "Payment1" (C 201 / A 102) | `c2='X' AND c3='D' AND c4=25` | 619 / $42.5M (162 c/RFC) | c6 folio · c9 fecha · c10 código prov · c32 razón social · c22 RFC · c16 monto |
| Orden de entrada (recepción) | **`X-A-40`** "EntryOr1" (mueve inventario) ⋈ vale **`X-A-37`** | `oe c2='X' c3='A' c4=40 AND c37='37'`, `v.c6=oe.c39` | 8,361 / $451.8M (join vale 8360/8360) | oe.c6 folio · oe.c9 fecha · oe.c16 monto · vale.c32 razón social · vale.c22 RFC · oe.c39 vale · vale.c39 OC |

- ⚠️ **`XD2601` NO es transferencia a proveedor**: es caja chica / gastos NF (códigos GG*, c16 a menudo 0). Eso es Egresos (Fase GX), no este módulo.
- El vale `X-A-37` trae el mejor dato del proveedor (RFC + razón social completa + link a la OC `X-A-35`); por eso la orden de entrada se enriquece con él.

### Entregado

- **Schema** mig `20260803130000`: 2 espejos `analytics.erp_supplier_payments` / `analytics.erp_goods_receipts` (sin RLS, GRANT SELECT) + 2 evidencias `finance.supplier_payment_proofs` / `finance.goods_receipt_proofs` (RLS forzado). Perms `20260803130100`: `FINANCE_PAYMENTS_VER/GESTIONAR` (backfill ancla a Bancos). **Órdenes de entrada NO tiene permiso propio**: vive en el proyecto **Compras** y reusa `COMPRAS_VER/GESTIONAR`.
- **Importers** `import-supplier-payments.js` (XD2501) + `import-goods-receipts.js` (X-A-40⋈X-A-37, dedupe por `(suc,folio)`). UPSERT aditiva, sin DELETE, fuente CEDIS `md_00`.
- **OCR** pagos reusan `extractDepositSlip` (un SPEI es una transferencia); entradas usan `extractRemision()` nuevo (folio, fecha, proveedor, RFC, subtotal, IVA, total). El cuadre de la entrada acepta **total o subtotal** (IVA variable en dulce a granel).
- **Backend** `libs/finance/supplier-payment-proofs` (`/finance/supplier-payments`) + `libs/finance/goods-receipt-proofs` (`/finance/goods-receipts`).
- **Frontend** `/finanzas/pagos-comprobantes` + `/finanzas/entradas` (tabs + sidebar). Calcan la página de Cobranza.
- Smoke `test-newdb-supplier-receipt-proofs` **30/30** (en regression). Builds api+view verdes.

### Pendiente prod (CC ext)

1. Aplicar migs `20260803130000` + `20260803130100` a Railway.
2. Correr `import-supplier-payments.js` + `import-goods-receipts.js` desde LAN con `DATABASE_URL_NEW=<prod>` (Railway no alcanza CEDIS).
3. Redeploy api+view + re-login.

---

## SP.1–SP.5 — Pago a proveedor al nivel de Cobranza (✅ local + PROD mig batch 161, 2026-08-05)

Grounded en comprobantes BBVA reales (`Z:\Datos Usuarios\0Finanzas\Pagos\2026\<mes>\...`, organizados por banco/cuenta y por proveedor; nombre = factura "F 451", "F 906-907-908"). El comprobante trae mejor llave que la ficha de cobranza: **Concepto de pago = folio(s) de factura**, y el pago Kepler **ya trae ese mismo concepto** (`erp_supplier_payments.concepto` = kdm1.c24).

- **SP.1 OCR dedicado** `extractSupplierPayment` (`SupplierPaymentFields`): lee `concepto` (factura), `cuenta_origen` (retiro propia), `cuenta_destino` (prov.), `beneficiario`, `clave_rastreo`, `banco_destino`, `metodo`. Semántica INVERSA a `extractDepositSlip` (pago saliente; la empresa ordena). Mig `20260805210000`: columnas `ocr_concepto`, `ocr_cuenta_origen`, `cuenta_propia` + `ref_norm` GENERATED (clave normalizada) + índice parcial.
- **SP.2 Controles**: `cuenta_propia` = la cuenta de ORIGEN ∈ `finance.bank_accounts` (el pago debe salir de cuenta de la empresa; ej. retiro 5712) + dedup de `ref_norm` (transferencia repetida). Badges en tabla, tags en el diálogo ver, KPI "Alertas de control".
- **SP.3 Ficha-first**: botón "Capturar comprobante" → OCR → `matchPaymentsByOcr` (monto ±$1 + fecha ±7d + boost por token de factura en el concepto) → tap → guarda. Fallback a búsqueda manual. Endpoint `POST /match-pago`.
- **SP.4 Three-way**: `bankMatch` contra el **CARGO** (`amount_out`) de la cuenta de origen; `confirmBank`/`unlinkBank` persisten en `finance.bank_recon_matches` con `kepler_doc_tipo = doc_prefix` (XD2601/2501/6001). Endpoints `/:id/bank-match` + `/bank-unmatch` (GESTIONAR).
- **SP.5 Carga masiva** `database/importers/finance/bulk-ingest-supplier-payments.js` (HTTP, reusa OCR→match→upload→attach; **dry-run** por default; `--month`, `--limit`, `--apply`). El nombre del archivo = hint de concepto. Corre desde LAN contra el API.

Smoke `test-newdb-supplier-payment-controls` **13/13** (en regression). Builds api+view OK. Mig `20260805210000` en Railway (batch 161).

**Pendiente prod (SP):** redeploy api+view (código pusheado) + re-login + correr el bulk ingest desde LAN con dry-run → revisar match → `--apply`. Requiere `ANTHROPIC_API_KEY` en el API para el OCR. Diferido: matching por CFDI (`serie F`/`folio 451` vs `fiscal.cfdis`) y liga a la orden de entrada/factura vía `erp_purchase_adjustments.factura_ref` (c11).

---

## Observaciones de diseño UI — revisión del plan (2026-10-26)

> **Con qué se miró: el plan, no la pantalla** (nivel C). Nada visual se da por medido; lo que
> sólo se comprueba con la pantalla viva va como criterio a verificar. La ley es
> [`ESTANDAR_DE_INTERFACES.md`](../../ESTANDAR_DE_INTERFACES.md) (§ = sus secciones) y su
> implementación [`DESIGN.md`](../../../DESIGN.md). Severidad: 🔴 la pantalla afirmaría algo falso,
> escondería lo que importa o perdería trabajo — **bloquea pasar C3 a 🚀** · 🟠 se resuelve dentro
> de la fase · 🟡 mejora; si no entra, queda como deuda con nombre.
> La pantalla existe (`/finanzas/cobranza`, `/finanzas/pagos-comprobantes`, `/finanzas/entradas`):
> cada observación es un criterio a verificar en ella, no un defecto medido.

**La pregunta que contesta (prueba de la frase, §4.0b):**

- *`/finanzas/cobranza`, modo cobros:* *«¿Qué cobros de crédito siguen sin su evidencia completa
  (ficha de depósito → abono en el banco)?»* — una sola; la cadena cobro → ficha → banco es su
  evidencia. Bien.
- *`/finanzas/cobranza`, modo «Abonos sin cobro»:* *«¿Qué dinero entró al banco sin un cobro en
  Kepler?»* — es otra pregunta, y por eso está bien que sea otro modo; el corte con `app-segmented`
  es el correcto.
- *`/finanzas/pagos-comprobantes` y `/finanzas/entradas`:* la misma pregunta para el pago a proveedor
  y para la entrada de mercancía. Bien partidas, pero son tres copias de una pantalla (CC.UI.9).

**Jerarquía propuesta (§3.7 · DESIGN §Q.5), cobranza:** primario = **cobros sin evidencia completa:
cuántos y cuánto dinero, separados en «sin ficha» y «con ficha, sin abono en el banco»** · secundario
= la tabla de cobros con el chip de cuadre y el estado de banco · terciario = referencia SPEI, cuenta
destino, folio.

| # | Sev | Observación (desde la silla de quien la usa) y costo | Ley | Criterio de aceptación |
|---|---|---|---|---|
| CC.UI.1 | 🔴 | **El chip de cuadre puede ponerse verde por lo que tecleó la persona, no por lo que dice la ficha.** El flujo es subir → OCR → **editar** → guardar, y el cuadre compara el monto contra el del cobro con tolerancia de $1. Si el OCR leyó mal y quien captura corrige el monto mirando el cobro de al lado, el chip dice «cuadra» con un número que nadie leyó del papel. Es el control de los 5,227 cobros con ficha. | §1.1 · DESIGN §X.3 y §X.4 | Lo que propuso el OCR se ve como del motor (fondo y borde `--ember-soft`/`--ember-border` con el sello de IA de DESIGN) y lo corregido a mano se marca: «corregido a mano · el OCR leyó $X». El chip compara el monto leído; si se editó, dice «Cuadra con lo capturado a mano, no con lo leído», en `warn`, no en `ok`. |
| CC.UI.2 | 🔴 | **«Cuenta propia» se decide por los últimos 4 dígitos.** `cuenta_propia` = que `ocr_cuenta_dest` termine en el `account_label` de una cuenta de la empresa (`…3041` → BANORTE 3041). El control existe para cazar depósitos a una cuenta que no es nuestra, y cualquier cuenta de un tercero que termine igual sale en verde. Lo mismo para `cuenta_origen` en pagos a proveedor (SP.2). | §1.1 · §2.3 | El tag no dice «Cuenta propia»: dice «Termina en 3041, como BANORTE 3041», con el número completo que leyó el OCR al lado. Verde sólo si coincide la cuenta completa (o la CLABE) contra `finance.bank_accounts`. |
| CC.UI.3 | 🔴 | **«Huérfano» se pinta resaltado sobre 2,664 abonos que el plan dice que no son huérfanos.** El conteo está inflado por la granularidad: el banco registra un depósito en bulto que cubre N cobros, y el cruce 1:1 por monto sólo caza los que casualmente valen un cobro. Contra 242 con candidato (lo accionable), 2,664 filas gritan «investigar» y entierran a las 242. | §1.1 · §4.0 B (ruido) · §3.1 | Rótulo «Sin cobro del mismo monto (puede ser un depósito que cubre varios cobros)», en tono neutro. El modo abre filtrado en «con candidato» (242) y el KPI separa las dos cifras. «Huérfano» se reserva para cuando exista el cruce por suma de cobros que el plan difiere. |
| CC.UI.4 | 🔴 | **«Confirmado» llama confirmación a un solo candidato por monto y fecha.** `bankMatch()` dice `confirmado` cuando encuentra **un** abono de la misma cuenta, monto ±$1 y fecha −1/+6 días; nadie confirmó nada, y sin clave SPEI el cruce no tiene control placebo. Con depósitos de ruta de montos parecidos (~$8,850 en los casos reales del plan), un candidato único puede ser el depósito de otro cobro. | §1.1 · DESIGN §X.3 y §X.4 | Estados: «Un candidato en el banco» (sugerencia, con su razón: cuenta, monto, días de diferencia) → «Conciliado por ‹persona› el dd-mmm» sólo al confirmar (CC.5). El verde se reserva para el segundo. |
| CC.UI.5 | 🔴 | **Desde el 1-oct la lista de cobros puede no traer los de las plazas, y no lo diría.** El plan fija «Fuente = CEDIS `md_00` (centraliza la cobranza; sumar sucursales duplica)»: la premisa del régimen que terminó el 30-sep. La Fase PO encontró `erp_collections` anclada a Oficinas (`PO.3` pendiente). En el flujo ficha-first, la ficha de un cliente de plaza termina en «no se encontró el cobro» y se lee como «no existe en Kepler». Y el plan dice que la tabla la llena un importer sin agenda (cron diferido): su edad no se conoce. | §1.6 · §1.3 · §3.6 · cruce con PO | Encima de la tabla, el universo y la edad: `app-freshness-pill` con la última lectura y, hasta que `PO.3` se mida, «Cobros de Oficinas; desde el 1-oct pueden faltar los de las plazas (Fase PO)». «No se encontró el cobro» dice también «la lista llega hasta dd-mmm hh:mm». La sucursal del cobro, por nombre (`\| sucursal`). |
| CC.UI.6 | 🟠 | **Sin la llave del OCR, los campos vacíos se leen como «la ficha no dice nada».** El extractor «degrada sin `ANTHROPIC_API_KEY`», y SP lo exige en el API. Mientras lee (imagen o PDF, segundos), el plan no describe qué se ve. | §1.3 · §3.5 · DESIGN §X «estado de trabajo honesto» | Tres estados distintos: «Leyendo la ficha…» (con lo ya leído), «La lectura automática no está disponible: captura los datos a mano» y «El OCR no encontró el monto». Ninguno deja campos vacíos sin decir por qué. |
| CC.UI.7 | 🟠 | **La misma bandera marca un posible fraude y un caso legítimo.** «Referencia duplicada» (`pi-flag-fill`) sale igual para un depósito que cubre varios cobros (el manuscrito «448/441/761» del plan) que para una ficha repetida en dos cobros; las dos suman al KPI «Alertas de control». | §1.1 · §4.0 B · §2.3 | Dos estados con texto: «Un depósito para N cobros» (informativo, fuera de alertas) y «La misma ficha ya está en el cobro ‹folio›» (alerta, navegable a ese cobro). El KPI cuenta sólo el segundo. |
| CC.UI.8 | 🟠 | **El cobro que sugiere el matcher se acepta con «un tap» y sin ver la competencia.** Ficha-first (CC.7) busca por monto ±$1 y fecha ±7 días; con montos repetidos, el primero de la lista es una apuesta. El plan habla de «tap»: pantalla táctil. | DESIGN §X.3 y §X.6 · DESIGN Fitts | Con un solo candidato, se muestra con su razón («mismo monto, 2 días antes, sin comprobante»). Con dos o más, ninguno preseleccionado: «Hay N cobros de $X en la semana: elige el que corresponde». Objetivos de ≥44 px en `pointer: coarse`. |
| CC.UI.9 | 🟠 | **Tres pantallas «calcan» la de Cobranza, y una de ellas entra al circuito de PGP.** `/finanzas/cobranza`, `/finanzas/pagos-comprobantes` y `/finanzas/entradas` repiten el mismo panel (subir → OCR → editar → validar): cada arreglo de CC.UI.1, .6 y .8 habría que hacerlo tres veces. Además PGP cuenta «Pagos a proveedor (evidencia)» entre las pantallas que absorbe su estación, y su O3 escribe el `X-D-26`: el mismo pago quedaría ligado a Kepler por dos caminos (el match por OCR de SP.3 y la asignación del Calendario), que pueden responder distinto. | §5.4 · §1.5 · cruce con PGP | El panel de evidencia + OCR vive una vez en `apps/view/src/app/shared/components/` y lo usan las tres pantallas. Para el pago a proveedor, una sola liga pago ↔ documento de Kepler: la del Calendario cuando el pago nació ahí; el match por OCR sólo para lo que no pasó por el Calendario, y la fila dice cuál de los dos la hizo. |
| CC.UI.10 | 🟠 | **«Pagos a proveedor» no dice qué pagos.** La vista cubre `X-D-25/26/60` con `c10 LIKE 'C%'` (mercancía); quedan fuera gastos (`GG*`), bancos (`GB*`) y nómina (`GN*`). Y este plan conserva la línea que dice que `XD2601` «NO es transferencia a proveedor», refutada después (es el 96 % de los pagos, $338M, según PO §10). Quien busca el pago de un gasto concluye que no se pagó. | §1.4 · §1.6 | Subtítulo fijo: «Pagos a proveedores de mercancía. No incluye gastos, créditos bancarios ni nómina». Se corrige la línea de `XD2601` en este plan. |
| CC.UI.11 | 🟡 | **«Validación visual manual pendiente» desde el 4-ago, y los pendientes apuntan a la prod vieja.** La lista habla de redeploy a Railway y de los batch 158/161 de Railway; prod vive en `md` desde el 22-sep. Por el plan no se sabe qué parte de CC.3–CC.7 y SP.1–SP.5 llegó a la pantalla que se usa. | método §4 · §2.4 | Revisión en nivel A con `auditoria-diseno` de las tres pantallas (claro, oscuro y `forced-colors`) y los pendientes reescritos contra `md`, con lo verificado en `/api/health` y en la pantalla. |

**Lo que esta revisión no cubre:** la exactitud del OCR por campo (el plan no la mide), el texto
definitivo de los avisos (se valida con Crédito y Cobranza) y la pantalla viva.

---

## CC.22 — ⭐⭐ Lo que una ficha sin cobro cuesta contable y FISCALMENTE (2026-11-24, a pedido de Edgar)

> El primer caso real de «Fichas de clientes → entró al banco, sin cobro en Kepler». Edgar preguntó
> *«¿este abono se generaría como completo de pago?»* y *«analiza qué se haría contablemente»*.
> El detalle íntegro, con el decode de la póliza, vive en **[`VERDAD_ABSOLUTA.md` §41](../../VERDAD_ABSOLUTA.md)**;
> acá queda lo que le toca a esta fase. Medido en `pg-prod`, sólo lectura.
> ⛔ **Sin nombres de clientes: el repo es público.** El caso es el folio `06-1-0001446`.

**El caso:** ficha subida por la clienta, $15,539.63 del 23-nov, OCR que cuadra en monto y fecha,
abono presente en Banorte. **Kepler no tiene el cobro** — verificado aparte del tablero: no hay
ningún cobro por ese importe entre el 20 y el 25 de noviembre, en ninguna sucursal, de nadie.

**¿Sería pago completo? Sí, de UNA factura.** El importe es **exactamente** el de su factura
`0001446`. No deja resto de centavos. ⚠️ **Pero sólo si se aplica a ESA factura**: la clienta debe
tres por $33,492.98, y aplicado a la más vieja primero no cerraría ninguna completa — dejaría
$2,413.72 colgando en la de octubre. **A qué factura se aplica es una decisión, no un detalle.**

**Contablemente:** la factura ya está cargada a `115` clientes (póliza de diario, referencia
`EMBARCADO`); el depósito **no existe en ninguna póliza**. Clientes queda inflado y bancos corto
**por el mismo importe**, así que el balance cuadra y nada truena: lo delata sólo la conciliación
bancaria. ⭐ **No hace falta trabajo contable nuevo — hace falta la captura:** la póliza (cargo `102`
bancos / abono `115` clientes, dos renglones, sin IVA) la arma Kepler sola al nacer el documento.

**⛔ Fiscalmente, que es lo caro:** las facturas de telemarketing son **PPD**, el IVA se causa al
cobro y cada pago exige **complemento de pago**, que **se timbra desde el cobro y lleva su mismo
folio**. Por lo tanto: **sin cobro capturado no hay complemento.** El dinero entró el 23-nov → el
complemento vence el **5 de diciembre**. El lado ya capturado cumple casi al 100 % (731 de 768 en
noviembre, y los que faltan son de ayer y hoy: rezago, no falta); lo vencido de verdad son **19**
(5 de septiembre, 14 de octubre, estos últimos con importe cero y **sin revisar**).

⭐ **Por eso esta fase vale más de lo que parecía:** la ficha que sube el cliente **convierte un
abono inatribuible en una obligación fiscal con dueño y con fecha**. De los 4,445 abonos sin cobro,
éste es el primero con nombre — y lo puso el cliente, no nosotros.

### Lo que le falta a la pantalla (C3), medido

| | Hallazgo | Severidad |
|---|---|---|
| **CC.22.a** | ~~La fila no dice qué factura cuadra~~ ✅ **CERRADO el 2026-11-26 (`CC.31`)**: la fila lo dice, y dice **cuánta confianza** tiene la propuesta | ✅ |
| **CC.22.b** | **No se declara la obligación fiscal**: ni que la factura es PPD, ni que falta el complemento, ni para cuándo. Es el dato más caro de la fila y no está | 🔴 |
| **CC.22.c** | «Marcar el abono como suyo» **no dice qué hace y qué no hace**. No escribe en Kepler, no aplica a ninguna factura y no timbra; el rótulo sugiere que cierra el caso | 🟠 |
| **CC.22.d** | El aviso del cruce por importe está bien puesto (*«~1 de cada 13 coincide por azar»*), pero **no distingue** el cruce débil (sólo importe) del fuerte que hay aquí: **el cliente se declaró dueño**, con foto, monto, fecha y referencia del banco | 🟡 |

**Lo que esta nota NO midió:** cuántos de los 4,445 abonos sin cobro son pagos de factura PPD —sin
atribución no hay cifra, y no se estima—; y los 14 complementos de octubre con importe cero.

## CC.23 — ⭐⭐ SÍ se puede insertar el abono en Kepler: probado escribiendo y deshecho (2026-11-26, a pedido de Edgar)

> Edgar, sobre el caso real de `CC.22`: *«sería el primer paso para probar que podemos insertar los abonos
> adecuadamente»*. Esto es la respuesta, medida escribiendo contra el Kepler vivo. El ensayo vive en
> [`ops/prod/ensayo-cobro-kepler/`](../../../ops/prod/ensayo-cobro-kepler/README.md).

### La respuesta: sí, y aquí está la huella

**Pasó de punta a punta, dos veces**, sobre el depósito del 23-nov que cuadra con el banco y no tiene cobro:
folio del contador real (`KFUA0701.06`) · `kdm1` + `kdue` + `kdm5` (1 fila cada uno) · **póliza de 2 renglones con
cargo = abono** · y **el saldo de la factura pasó de $15,539.63 a $0.00** dentro de la transacción. Deshecho:
0 documentos con la referencia del ensayo, saldos iguales.

⭐ El caso es limpio porque **el cliente pagó una factura completa al peso**: el depósito y la factura del 18-nov
son por el mismo importe exacto. No hubo que decidir a qué aplicarlo.

| Tabla | Cobro `U-A-7` | Ajuste Abono `U-A-30` |
|---|---|---|
| `kdm1` · `kdue` · `kdm5` | sí — **el mismo carril ya probado** | sí |
| `kdm2` | no | no |
| **la póliza** `kdc2AAMM` | ⛔ **sí**: cargo a `102` (bancos), abono a `115` (clientes) | **no** |
| **CFDI** | ⛔⛔ **sí, y solo**: 783 de 785 cobros de noviembre tienen su complemento timbrado | no |

### ⛔⛔ Lo que esto cambia, y por eso no se enciende nada todavía

**En cuanto el cobro existe, el comprobante fiscal sale solo.** Un cobro mal escrito no se corrige: se cancela.
Eso lo vuelve distinto de todo lo que la Suite escribe hoy en Kepler —el Ajuste Abono, la autorización, el
teléfono—, donde un error se arregla. **Antes de encender una escritura de cobros hay que ver qué mueve el
programa de Kepler al postear uno**, y eso no se ve escribiendo desde afuera: las tablas tienen cero disparadores.

### Tres cosas que aparecieron midiendo

1. ⭐ **La caja (`kdm1.c12`) no se puede adivinar.** Es un código por sucursal (la 06 usa `30003` y `30004`; la 08,
   `20003`–`20006`) y **decide a qué cuenta entra el dinero**. El ensayo la **deriva del cobro anterior del mismo
   cliente** y se niega si no hay uno: elegir por omisión habría metido el dinero en la caja equivocada.
2. ⛔ **El primer control del ensayo estaba mal y salió rojo con todo bien.** Comparaba el contador de folios
   antes/después, pero era jueves por la tarde y **Crédito seguía capturando**. La prueba de que el `ROLLBACK`
   funcionó fue otra: el folio que el ensayo reservó **lo tomó una persona minutos después**. Un control que
   parpadea enseña a ignorarlo; ahora mira sólo lo que es del ensayo.
3. ⚠️ **Y de ahí sale una regla para el adaptador, cuando exista:** entre reservar el folio y escribir, una persona
   puede tomar el mismo. La llave primaria lo impide, así que **el choque es reintentable, no un error de negocio**.

### Lo que esto cierra y lo que no

- ✅ **`CC.22.c` cerrado**: «Marcar el abono como suyo» ya dice qué hace y qué no. La bandeja avisa que falta
  capturar el cobro en Kepler y qué pasa mientras no se haga (`[CC.22]`, con su prueba negativa).
- ⬜ Siguen abiertos `CC.22.a` (la fila no dice qué factura cuadra, aunque el importe coincide al centavo) y
  `CC.22.b` (no se declara la obligación fiscal ni su fecha).
- ⬜ Y el caso de la captura **sigue sin cobro en Kepler**: esto prueba que se puede escribir, no lo escribe.

## CC.24 — ⛔⛔ Ingeniería inversa del timbrado: si la Suite inserta el cobro, el complemento NO sale (2026-11-26)

> Edgar: *«apliquemos ingeniería inversa»*. En vez de esperar a que alguien capture un cobro para ver qué mueve
> Kepler, se dedujo de los **1,489 cobros que ya existen**. Y el resultado **corrige lo que `CC.23` afirmaba**.

### Lo que decía CC.23, y por qué estaba al revés

CC.23 advertía: *«en cuanto el cobro existe, el comprobante fiscal sale solo, y uno mal escrito se vuelve un CFDI
mal timbrado»*. **Es al revés, y es peor.**

### Las cuatro evidencias

| | Lo medido | Qué prueba |
|---|---|---|
| 1 | **1,489 de 1,489** cobros de más de 7 días tienen su complemento: **100.00 %** | no falla nunca |
| 2 | Del cobro al timbre: **mediana medio minuto, máximo 1 minuto** (785 casos) | es **al guardar**, no un barrido |
| 3 | ⛔ ~~De 27 cobros cancelados, sólo 1 tiene complemento~~ **MAL MEDIDO, corregido el 2026-11-26** (ver `CC.29`) | se midió contra `fiscal.cfdis`, que es la descarga del SAT; contra Kepler, **los 126 cancelados SÍ tienen su CFDI** |
| 4 | ⭐ En todo 2026, **cero capturistas que no sean personas** (`0CYC`, `42MAVH`, `VIVIANA`…) | **nunca entró un cobro por otra vía** |

⛔ **Y las tablas tienen cero disparadores.** O sea que el timbre **lo pone el programa de Kepler en el acto de
guardar**, no la base de datos.

### La consecuencia, que cambia el diseño

**Si la Suite inserta el cobro directamente en las tablas, el programa no se entera y el complemento no se
timbra.** El cobro existiría, la factura se vería pagada, la cartera cuadraría… y **la obligación fiscal quedaría
incumplida en silencio**. Eso es peor que no capturarlo: un cobro que falta se ve en la bandeja; un complemento
que nunca salió **no se ve en ningún lado** hasta que lo busca el SAT.

⭐ Por eso **el ensayo de `CC.23` sigue valiendo, pero contesta otra pregunta**: probó que la Suite puede escribir
un cobro **mecánicamente bien** (folio, documento, cartera, aplicación, póliza cuadrada, saldo a cero). Lo que
ahora sabemos es que **eso no alcanza**: escribir bien las tablas no es capturar un cobro.

### Lo que se decide antes de seguir

| | Pregunta | De quién |
|---|---|---|
| **D-CC1** | ¿Kepler tiene una vía de importación que **sí** dispare su flujo (y por lo tanto el timbre)? Si la hay, el camino es ésa, no escribir las tablas | ⬜ Sistemas / el proveedor de Kepler |
| **D-CC2** | Si no la hay: ¿la Suite **prepara** el cobro (lo deja listo, con su factura ya cuadrada) y una persona sólo confirma en Kepler? Eso quita el trabajo de buscar y teclear, sin tocar el timbre | ⬜ Edgar |

⬜ **NO MEDIDO**: si existe esa vía de importación. Es lo único que falta para cerrar la pregunta, y **no se
contesta midiendo la base**: se le pregunta a quien conoce el programa.

## CC.25 — ⛔⛔ Se insertó un cobro real en Kepler: la escritura funcionó, el TIMBRE no (2026-11-26)

> Edgar, después de leer `CC.24`: *«insertémoslo y veamos qué pasa»*. Era la única forma de contestarlo: no se
> deduce. **Se hizo, en producción, sobre el caso real** — y la predicción se cumplió.

### Qué se escribió

El cobro del depósito del 23-nov que cuadra con el banco: **`06 / U-A-7 / 0000886`**, fecha del **depósito** (no de
hoy: el complemento declara cuándo se pagó), capturista **`SUITE`**, con su referencia propia en `kdm1.c11`.

| Lo que se escribió | Resultado |
|---|---|
| `kdm1` · `kdue` · `kdm5` | 1 fila cada uno ✓ |
| póliza `kdc22611` nº 513 | 2 renglones, **cargo = abono = $15,539.63** ✓ |
| el efecto | **el saldo de la factura `8-1-0001446` pasó a $0.00** ✓ |
| ⛔ **el complemento de pago** | **NO SE TIMBRÓ** |

### ⛔ La prueba de que no timbró, con su control

El testigo es **`kdfe33pagm1` dentro de Kepler**, no `fiscal.cfdis` (ésa es la descarga del SAT, ~3 días).

- El cobro `0000886` **no aparece** ahí.
- ⭐ **Control del instrumento**: de los **24 cobros capturados HOY por una persona** en esa misma sucursal,
  **los 24 sí aparecen**. El instrumento ve lo de hoy; lo que falta es el timbre del nuestro.

**Confirma `CC.24` midiendo en vez de deduciendo: el timbre lo pone el programa de Kepler al guardar, y escribir
las tablas lo saltea.** Escribir bien las tablas **no es** capturar un cobro.

### ⛔ Lo que queda abierto AHORA, y hay que cerrar

Hay **un cobro real en producción sin complemento de pago**. El plazo del complemento de un cobro de noviembre
vence el **5 de diciembre**, así que hay tiempo — pero no se deja así.

| | Camino | Qué se aprende |
|---|---|---|
| **A** ⭐ | Que alguien de Crédito **abra el cobro `0000886` en Kepler y lo guarde**. Si eso lo timbra, la respuesta al diseño es **D-CC2**: la Suite prepara y la persona confirma — sin teclear nada | mucho: define el diseño |
| **B** | Cancelarlo (`c43='C'`) y que Crédito lo capture normal | nada nuevo, pero deja todo limpio |

⛔ **No se hace ninguno sin que Edgar lo diga**: hay dinero y un documento de por medio.

### Y un permiso que faltó

`kepler_push` **no puede leer `md.kdfe33pagm1`** («permiso denegado»), así que el propio programa no pudo mirar si
timbró y hubo que verlo por el ODS. Para que esto se pueda comprobar desde el carril: `GRANT SELECT` en esa tabla.

## CC.26 — ⛔⛔ La Suite NO puede timbrar: lo hace el programa `FE4Cobro` llamando al PAC (2026-11-26)

> Cierra `CC.25`. Lo destapó la **captura de la interfaz de Kepler** que mandó Edgar: la ruta del menú es
> *Crédito y cobranza › **Operación CFDI** › Factura de recepción de pagos › Alta*, el tipo es **«Cobro CFDI»**, hay
> una pestaña **«Información SAT pago»** que la Suite nunca llenó — y la barra de dirección dice **`FE4Cobro.kpr`**.
> Ese nombre fue el hilo.

### Las tres tablas que el programa escribe y la Suite no

| Tabla | Qué guarda |
|---|---|
| `kdfe33pagm1` | **el pago del complemento**: forma de pago SAT (`03` = transferencia), fecha y hora, moneda, paridad, monto |
| `kdfe33pagm2` | **los documentos relacionados**: el **UUID del CFDI de la factura**, su serie y folio, `PPD`, el número de parcialidad, y `ImpSaldoAnt` / `ImpPagado` / `ImpSaldoInsoluto` |
| `kdfe33m1` | ⛔ **el CFDI TIMBRADO**: el **UUID del timbre fiscal**, los sellos del emisor y del SAT, la ruta del XML, el **PAC (`SMARTERWEB`)**, el certificado usado… y `c66 = 'FE4Cobro'`, el programa que lo hizo |

⭐ **Del alta al timbre: dos minutos** (creado 09:30:13, timbrado 09:32:13 en el caso medido).

### Por qué esto cierra la pregunta

Para timbrar hay que **llamar al PAC con el certificado y la llave privada del CSD**, recibir el UUID y los sellos,
y guardarlos. **Eso no es escribir en una base: es un acto del programa.** La Suite no puede hacerlo escribiendo
tablas, y **escribir `kdfe33m1` a mano sería inventar un UUID y unos sellos — falsificar un comprobante fiscal.
Jamás.**

> **La respuesta a «¿podemos insertar los abonos adecuadamente?» es, completa:**
> **sí podemos escribir el cobro, y no podemos timbrarlo.** Y como un cobro sin complemento es una obligación
> fiscal incumplida, **escribir cobros desde la Suite no es un camino** — hasta que exista una vía que dispare el
> programa.

### ⭐ El camino que sí queda (D-CC2)

**La Suite prepara y la persona confirma en Kepler.** La pantalla de alta ya ofrece «Cobra todo» y «Cobra x
antigüedad»: lo que la Suite puede quitar del medio es **buscar el depósito, identificar al cliente y encontrar la
factura que cuadra** — que es donde se pierde el tiempo y donde se quedan los casos sin capturar. El acto de
guardar, que es el que timbra, sigue siendo de la persona.

### ⛔ Y un defecto de la escritura de CC.25, encontrado comparando

Comparado el cobro `0000886` (SUITE) con el `0000885` (persona, misma sucursal) columna por columna, difieren
**dos que no deberían**: `c81` y `c82` traen **$459.39**, heredados del cobro que se usó de plantilla. No son de
este cobro. Clonar un documento hereda lo que no se pisa, y **aquí se pisó sólo lo decidido**.

⚠️ Razón de más para **cancelar el `0000886` y recapturarlo**: no sólo le falta el complemento, además arrastra
dos importes ajenos.

## CC.27–CC.28 — El carril puede CREAR y no puede DESHACER: la cancelación también es del programa (2026-11-26)

> Edgar autorizó cancelar el cobro de `CC.25` y recapturarlo. Medir qué significa cancelar **impidió hacerlo mal**,
> y después el permiso lo impidió del todo — las dos cosas, para bien.

### Qué significa cancelar un cobro, medido en el Kepler vivo

⛔ Se midió **en Kepler, no en el ODS**: por la lección de `kdm6`, **Kepler borra filas al cancelar y el ODS las
conserva**, así que el ODS habría dicho que no borra nada.

| | Cancelado (28) | Vivo (858) |
|---|---|---|
| `kdm1.c43` | `C` | `N` |
| `kdm1.c16` (importe) | **0.00** | el importe |
| `kdm5` (aplicaciones) | **0 — borradas** | 1.87 por cobro |
| póliza del mes | **0 renglones — borrada** | 2 renglones |
| `kdue` | conservado, **importe 0.00** | conservado, con importe |

⭐ **Por eso la factura vuelve a deber: las aplicaciones se borran.** No es marcar un estatus.

### ⛔ Y el permiso lo impide, que es como debe ser

Medido el mismo día, el rol `kepler_push` sobre las tablas del cobro:

| Tabla | Puede |
|---|---|
| `kdm1` · `kdue` · `kdm5` · la póliza del mes | **leer e insertar. Ni actualizar ni borrar** |
| `sqliov` (contador) · `kdud` | sólo leer |
| `kdfe33pagm1` · `kdfe33pagm2` · `kdfe33m1` (el CFDI) | **nada, ni leer** |

> ⭐⭐ **El carril de escritura puede CREAR y no puede DESHACER.** Es un buen diseño, no un hueco — y confirma
> desde otro ángulo lo de `CC.26`: **cancelar, como timbrar, es un acto del programa.**

⚠️ Trampa de instrumento, la de siempre: `sqliov` aparece como «sólo SELECT» y sin embargo `reservarFolioKepler`
mueve su contador. El `GRANT` es **por columna**, y `has_table_privilege` devuelve `false` cuando lo es — para eso
está `has_column_privilege`.

### ⬜ Lo que queda pendiente, y es de una persona

**El cobro `06/U-A-7/0000886` sigue vivo en Kepler**, sin complemento y con dos importes heredados. **Lo tiene que
cancelar alguien de Crédito desde Kepler** (menú *Crédito y cobranza › Operación CFDI*), y después recapturar el
cobro por la vía normal — que es la que timbra.

El guion `cancelar-cobro.ts` queda escrito y verificado en seco: **documenta la huella exacta** de una cancelación
y trae su control. Hoy no puede correr, y está bien que no pueda.

## CC.29 — ⛔⛔ El propio Kepler no puede abrir el cobro que escribió la Suite (2026-11-26)

> Alguien intentó abrir el `UA0701-0000886` en Kepler (*Operación CFDI › Factura de recepción de pagos*) y el
> programa contestó con un error. Esa pantalla cierra el diagnóstico — y corrige una evidencia mía.

### El error, y lo que prueba

> *«El CFDI asignado a este documento KEPLER, no puede ser procesado por esta página. **Versión CFDI:** _(vacío)_
> Permitidas en esta versión: 4.0»*

El programa busca el CFDI del documento, **no lo encuentra**, lee una versión vacía y rechaza. Medido en
`kdfe33m1`: un cobro timbrado tiene **dos** filas —`tipo P` (el complemento, escrito por `FE4Cobro`) y `tipo I`
(la factura, por `MD_fac`)—, y **al `0000886` le falta la de tipo P**. Es exactamente lo que `CC.26` predijo.

### ⛔ Y algo nuevo que esto destapa: tampoco se puede CANCELAR desde ahí

Si la pantalla no puede **abrir** el documento, **no se puede cancelar por esa vía**. O sea que el cobro quedó en
un estado que ni la Suite puede deshacer (`CC.28`: el carril no tiene `DELETE` ni `UPDATE`) **ni esa pantalla de
Kepler puede tocar**. Queda por probar:

1. *Baja de factura de recepción de pagos* (la pantalla de cancelar de esa misma rama) — puede dar el mismo error;
2. la rama **Operación** (sin CFDI) de Crédito y cobranza, por si ahí los cobros se tratan sin exigir comprobante;
3. si ninguna sirve, es una pregunta para quien da soporte a Kepler.

⭐ **Lección, y es la más cara del día:** escribir un documento que el ERP considera suyo **sin pasar por su
programa** no sólo lo deja incompleto — lo deja **fuera del alcance de las herramientas del propio ERP**. No es
que falte un dato: es que el documento no existe para el programa que debería administrarlo.

### Corrección de una evidencia de `CC.24`

⛔ Dije: *«de 27 cobros cancelados, sólo 1 tiene complemento»*, y lo usé como prueba de que el timbre no sale por
la sola existencia de la fila. **Estaba mal medido**: lo medí contra `fiscal.cfdis` (la descarga del SAT). Medido
contra Kepler, **de 126 cobros cancelados desde septiembre, los 126 tienen su fila en `kdfe33m1`**.

⭐ La conclusión de `CC.24` **no cambia, se refuerza**: el timbre se pone **al dar de alta**, siempre, incluso en
los que después se cancelan. Y **el `0000886` es el único cobro de esa sucursal sin CFDI**. Las otras tres
evidencias (100 % de cobertura, medio minuto de mediana, cero capturistas que no sean personas) siguen en pie.

## CC.30 — Borrado el cobro de la Suite, y lo que el borrado destapó: el espejo no ve los DELETE (2026-11-26)

> Edgar: *«borrémoslo nosotros si no se timbró»*. Se verificó la condición (sin complemento), se borró, y el
> borrado destapó un problema que **no es de este caso**: es de todo lo que Kepler borra.

### El borrado

Se hizo con el superusuario desde `md` ([`cc29_borrar_cobro_suite_0000886.sql`](../../../ops/prod/kepler-grants/cc29_borrar_cobro_suite_0000886.sql)),
en **una transacción con comprobación final** — si no quedaba todo borrado y la factura no volvía a deber sus
$15,539.63, se revertía. No se amplió ningún permiso: `kepler_push` **sigue sin poder borrar**.

Guardas que llevaba: sólo si el documento es exactamente el de la Suite (capturista **y** referencia), y ⛔ **sólo
si NO tiene complemento timbrado** — con complemento se cancela por Kepler, no se borra.

**Testigo independiente** (Kepler, no la salida del script): los cobros vivos pasaron de **858 a 857** y sus
aplicaciones de **1,603 a 1,602** — exactamente uno y una. Los 28 cancelados, intactos. Y no queda ningún documento
con capturista `SUITE`.

⚠️ **Queda un hueco en la numeración**: el folio `0000886` se consumió y ya hay cobros posteriores, así que el
contador no se retrocede. Se declara.

### ⛔⛔ Lo que destapó, y vale más que el caso

**El ODS no procesa los `DELETE` de Kepler.** Borrado el cobro, su renglón de `kdue` **siguió vivo en
`kepler_ods`**, y la cartera de la Suite mostraba que el cliente debía **$29,421.41** cuando debía **$44,961.04**:
**$15,539.63 menos**, por un cobro que ya no existe.

⭐ Esto **no es de este caso**: es de **todo documento que Kepler borre**. Ya estaba escrito para `kdm6` (Kepler lo
borra al cancelar un gasto y el ODS no lo ve); aquí aparece otra vez, en otra tabla, **con una cifra de dinero en
la pantalla de Crédito**.

### Cómo se corrigió, y el error de instrumento que costó un intento

El primer intento **falló, y bien**: borré el fantasma y verifiqué el saldo **dentro de la misma transacción**. Pero
`analytics.customer_receivables_current` **es una tabla, no una vista**, y la recalcula un worker *después*
(`[CXC.21]`: el disparador anota la cuenta en `receivables_dirty_accounts` y `drain_customer_receivables()` la
recalcula). O sea: **verifiqué un efecto asíncrono con un instrumento síncrono.** La comprobación revirtió todo y
no se cambió nada — que es para lo que estaba.

En el orden correcto —borrar, confirmar, **drenar**, y recién entonces verificar— quedó: fantasma 0, y el saldo
**$44,961.04**, igual a la suma de los cargos vivos. ⭐ Y de paso se comprobó que el disparador de `[CXC.21]`
**funciona**: el `DELETE` anotó la cuenta en la cola solo.

### ⬜ Lo que queda abierto

1. **El depósito del 23-nov sigue sin su cobro bueno.** El dinero entró, la factura volvió a deber, y el plazo del
   complemento vence el **5 de diciembre**. Lo captura una persona en Kepler.
2. ⬜ **El fantasma es general y no está medido**: ¿cuántas filas del ODS corresponden a documentos que Kepler ya
   borró? Cada una es dinero mal contado en alguna pantalla. **Eso sí merece medirse.**

## CC.31 — La Suite deja el cobro listo y la persona lo captura: qué factura cuadra (2026-11-26)

> Edgar: *«ahora sí hay que generarlos bien»*. Después de `CC.26` —la Suite **no puede timbrar**— «bien» quiere
> decir: **que lo capture una persona en Kepler, sin tener que buscar nada**. Esto es esa parte.

### Por qué vale la pena: el cruce acierta seguido

Medido sobre los cobros reales de octubre y noviembre (1,695 cobros):

| El cobro paga… | Cobros | |
|---|---:|---:|
| **una sola factura** | **999** | **58.9 %** |
| dos | 432 | 25.5 % |
| de 3 a 5 | 235 | 13.9 % |
| más de 5 | 29 | 1.7 % |

⭐ **Seis de cada diez cobros pagan una sola factura**, y 84 % pagan una o dos. O sea que proponer la factura
que cuadra acierta la mayor parte del tiempo — y cuando no, **lo dice**.

### Lo que hace, y lo que NO afirma

`GET /api/finance/collections/clientes/:id/facturas-que-cuadran` devuelve un `modo`, que es la diferencia entre
ayudar y afirmar:

| `modo` | Cuándo | Qué dice la fila |
|---|---|---|
| `exacta` | **una** factura cuyo saldo **es** el importe, al centavo | «Cuadra con `UD0801-0001446` · 18 nov» |
| `una_de_varias` | hay empate | «Cuadran 2 facturas (…): elige cuál al capturar» |
| `parcial` | ninguna cuadra sola | «Ninguna factura cuadra sola con este importe» + las vivas |

⛔ **Dos cosas que deliberadamente NO hace**, y las dos tienen su prueba:
1. **No propone por cercanía.** $500.01 no cuadra con una factura de $500 — sólo medio centavo de redondeo, que
   es lo que se va entre dos fuentes. Proponer por «se le parece» es el cruce por importe sin control negativo.
2. **No propone combinaciones.** Si hay una de $300 y otra de $200 y el depósito es de $500, **no** dice que sean
   ésas: que dos sumen lo mismo no prueba nada.

### Lo medido al cerrar

- La decisión vive en una **función pura** (`elegirFacturasQueCuadran`), probada sin base: **8 pruebas**, cada
  guarda con su control (el centavo que cuadra y el que no, el redondeo que sí y el que no).
- **17 pruebas** del componente (5 nuevas) y **38** del módulo de depósitos.
- Sólo se pregunta por las fichas que **esperan captura** — a una que Kepler ya aplicó no se le pregunta, y eso
  tiene su prueba y su control. Si la propuesta falla, **la fila se sigue pudiendo trabajar**.
- `check:pantalla` de `finanzas-cobranza`: tipa con 0 errores semánticos y **0 fallas nuevas**. `check:templates`
  en verde.
- ⚠️ **Sin validación visual**: no se vio en navegador.

### ⬜ Lo que sigue abierto

`CC.22.b` — la fila todavía **no declara la obligación fiscal con su fecha** (que la factura es PPD y hasta
cuándo hay para el complemento). Hoy el aviso dice que falta capturarlo y qué pasa si no; falta **el plazo**.
---

## CC.32 — ⭐⭐ CORRIGE A `CC.29`: la escritura de la Suite era CORRECTA, y Kepler produce ese mismo estado solo (2026-11-27)

> Edgar: *«te pedí que los cobros se escribieran desde Suite en Kepler, es tu objetivo»* y
> *«antes de pedir que nosotros lo hagamos, verifiquemos cómo lo hacen Kepler»*. Se verificó, y el
> resultado **corrige la lectura pesimista de `CC.29`**.

### 1. El encabezado que escribió la Suite no tenía nada malo

Se compararon, columna por columna, el `kdm1` de un cobro **sin timbrar** (`06/U-A-7/0000117`) y el de uno
**timbrado** (`0000123`), los dos capturados por una persona:

| Lo que difiere | Lo que NO difiere |
|---|---|
| folio, fecha, cliente, importe, domicilio, hora | **todo lo demás** |

⛔ **Ninguna columna de `kdm1` guarda el timbre.** El timbre vive **sólo** en `kdfe33m1`. Por lo tanto el
*«Versión CFDI: (vacío)»* de `CC.29` **no era un defecto de nuestra fila**: es, literalmente, **cómo se ve en
Kepler cualquier cobro sin timbrar**.

### 2. Y Kepler llega a ese estado por su cuenta — 6 veces, con dinero adentro

Medido sobre los cobros `U-A-7` desde el 1-sep (ODS, sucursales 01/06/08):

| Sucursal | Cobros | Con timbre | **Sin timbre** |
|---|---:|---:|---:|
| 01 | 961 | 961 | 0 |
| **06** | 898 | 892 | **6** |
| 08 | 517 | 517 | 0 |

Los seis son del **22 y 23 de septiembre**, folios consecutivos `0000117`–`0000122`, capturados por la misma
persona (`0CYC`), **vivos** (`c43 = 'N'`, no cancelados) y **aplicados a 18 facturas** por un total de
**$168,278.58**. Dos meses después **siguen sin complemento**.

⭐⭐ **De ahí sale la respuesta a `D-CC1`, medida en vez de preguntada: Kepler NO reintenta.** Si hubiera un
barrido o una cola de pendientes, esos seis se habrían timbrado solos hace dos meses. El timbre se pone **una
vez, al guardar** — y si falla (el PAC caído, la red), **nadie vuelve**.

### 3. Y el complemento no es opcional

`kdfe33folxdoc` de la 06 configura `U-A-7` serie 1 → comprobante **tipo `P`**, método `CP01`. O sea: **todo
cobro de esa serie debe emitir complemento de pago**. Los seis son una obligación fiscal incumplida, y su
plazo (el 5 de octubre) ya venció.

### ⭐ Lo que esto cambia para el objetivo

El problema **no es escribir el cobro** —eso ya funciona y quedó probado en `CC.23` y `CC.25`—: es **disparar
el timbre**. Y esos seis cobros son un **experimento ya pagado**: son reales, los hizo una persona, están sin
timbrar y siguen ahí.

| | Qué hacer | Qué contesta |
|---|---|---|
| **A** ⭐⭐ | Que alguien de Crédito **abra `06/U-A-7/0000117` en Kepler e intente timbrarlo** | Si se puede, **ése es el camino** para todo lo que escriba la Suite: la Suite deja el cobro armado y aplicado, y el timbre se dispara desde Kepler sin teclear nada |
| **B** | Si Kepler **no** ofrece timbrar un cobro ya guardado | Entonces el único camino es que el alta ocurra dentro de Kepler, y la Suite se queda en «preparar» (`D-CC2`) |

### ⚠️ Aparte del proyecto: esto es un hallazgo fiscal

Seis complementos de pago **nunca emitidos**, $168,278.58, 18 facturas. No lo destapó una compuerta: no hay
ninguna que mire si un cobro se timbró. **Esa compuerta falta**, y es barata: el `LEFT JOIN` de arriba.

---

## CC.33 — ⭐⭐ El cobro se registra en Kepler **DESDE LA PANTALLA** (2026-11-27)

> Edgar: *«el punto es generarlo desde la interfaz»* · *«no me sirve que lo generes a mano»*. El guion de `ops/`
> contestó **si se puede**; esto lo vuelve **producto**.

### Qué quedó

| Pieza | Dónde |
|---|---|
| La decisión, **pura y probada sin base** (12 pruebas, cada guarda con su control) | `libs/finance/src/lib/customer-ledger/cobro.armador.ts` |
| El carril que escribe en el Kepler de la sucursal | `kepler-cobro-sink.adapter.ts` |
| `POST /api/finance/collections/clientes/:id/escribir-cobro` | `customer-deposits.controller.ts` |
| `GET …/cobro/habilitado/:sucursal` — para no ofrecer un botón que va a fallar | idem |
| El botón **«Registrar el cobro en Kepler»** en la fila de la bandeja | `fichas-clientes.component.ts` |
| El interruptor por sucursal, **apagado en las nueve** | migración `20261127091408` |

### Las decisiones que lleva dentro

- ⭐ **La referencia se deriva de la ficha**, no del reloj: un reintento **encuentra lo ya escrito** en vez de
  escribir un segundo cobro. La idempotencia es de la llave, no de la suerte.
- ⭐ **Qué facturas se aplican:** las que mande la pantalla. Si no manda ninguna, **sólo** el cuadre `exacta` de
  `CC.31`. ⛔ Con empate o sin cuadre, **esto se niega** y decide la persona — nunca se adivina.
- ⭐ **Dos efectos verificados dentro de la transacción**, antes de confirmar: que cada factura bajó **exactamente
  lo aplicado** (no «que quedó en cero»: un cobro puede ser parcial) y que **la póliza cuadra**.
- ⛔ **La caja no se inventa**: sale del cobro anterior del mismo cliente. Sin uno previo, se niega.

### ⛔⛔ Lo que NO hace, dicho en cada capa

**No timbra.** El tipo del resultado lleva `timbrado: false` —no es un comentario, es el contrato— y el aviso de
la fila dice *«Falta timbrarlo desde Kepler: sin complemento, la factura sigue abierta ante el SAT»*. Un «listo»
que no es cierto sería peor que no tener el botón.

### ⚠️ El defecto que destapó la prueba, y cómo quedó tapado

**La cartera no se entera sola.** Los disparadores del espejo (`tg_receivables_*` en `kepler_ods`) están en
`ORIGIN`, así que **no corren con lo que llega por la réplica**: tras escribir `0000900` la pantalla siguió
mostrando la deuda vieja hasta forzar el recálculo a mano. Ahora el servicio **marca la cuenta** al escribir.
⬜ **NO MEDIDO:** cuántos otros caminos dependen de esos disparadores y están igual de sordos.

### Medido

`check:pantalla finanzas-cobranza`: tipa con **0 errores semánticos** y **0 fallas NUEVAS** · `check:templates`
verde (603 componentes) · **204 pruebas** en `finance` y **23** en el componente. ⚠️ **Sin validación visual.**

---

## CC.34 — La prueba del timbre FALLÓ, y al medir por qué apareció la quinta tabla (2026-11-27)

> Edgar probó en Kepler el cobro `06/U-A-7/0000900` que había escrito la Suite. Kepler contestó:
> *«El CFDI asignado a este documento KEPLER, no puede ser procesado por esta página. Versión CFDI: (vacío).
> Permitidas en esta versión: 4.0»* — lo mismo que con `0000886` (`CC.29`).

### 1. Qué significa de verdad ese error

No es que Kepler se niegue a timbrar: es que **nuestro cobro no tiene NINGUNA ficha de CFDI**, y esa página
trabaja sobre una ficha que ya existe. Medido en `kdfe33m1` de la 06:

| Estado de la ficha | Filas |
|---|---:|
| con versión y **sin** folio fiscal (creada, **sin timbrar**) | **124** |
| con versión y con folio fiscal (timbrada) | 2,942 |
| sin versión | 0 |

⭐⭐ **Kepler escribe la ficha PRIMERO y la timbra después.** En el caso medido: creada 13:09:43, timbrada
13:11:48 — **dos minutos**. Nosotros escribimos **cuatro** tablas (`kdm1`, `kdue`, `kdm5`, póliza) y Kepler
escribe **cinco**. La quinta es la que esa pantalla busca.

### 2. Qué lleva la quinta tabla, comparando una sin timbrar contra una timbrada

| Al **crear** (lo que podría escribir la Suite) | Lo que pone **el PAC** y se queda vacío |
|---|---|
| folio del CFDI, folio del cobro, fecha, emisor, receptor, importes, **versión `4.0`**, dos banderas de estado | los dos sellos, las rutas del `.key` y del `.cer`, la ruta del XML, **el folio fiscal (UUID)** y el sello del SAT |

⭐ Escribir esa ficha **no falsifica nada**: el UUID y los sellos quedan **vacíos**, que es exactamente como
Kepler la deja hasta que el PAC contesta.

### 3. ⚠️ Pero tener la ficha NO garantiza el timbre

De esas 124 sin timbrar, **21 son cobros `U-A-7` de septiembre**: llevan dos meses con su ficha creada y
**nunca se timbraron**. Cuando la llamada al PAC falla, **nadie vuelve** — ni por el camino propio de Kepler.
Es el mismo hallazgo de `CC.32` visto desde la otra punta.

### 4. Lo que se hizo con el cobro de prueba

Se **borró** `0000900` (`ops/prod/kepler-grants/cc34_borrar_cobro_suite_0000900.sql`), con las guardas de
`CC.29` y ensayado antes en `BEGIN … ROLLBACK`. Verificado **fuera de la transacción**: la factura
`8-1-0001446` vuelve a deber $15,539.63 y el cliente a $44,961.04.

⛔ Y los **dos pasos de afuera** que `CC.30` enseñó: el espejo no ve los DELETE, así que quedó **1 fila
fantasma en `kepler_ods.kdue`** —`kdm1` y `kdm5` sí se habían ido— que se limpió a mano antes de recalcular
la cartera. Sin eso, el cliente aparecía debiendo $15,539.63 de menos.

⛔ El folio `0000900` se consumió del contador y **no se retrocede**: queda un hueco. Se declara.

### 5. Dónde queda el módulo

**El interruptor `cobro` sigue APAGADO en las nueve sucursales** (verificado en prod: 9 filas, 0 encendidas,
migración en batch 1281). `CC.33` está sellado y en `main`; con el interruptor apagado no cambia nada.

| | Qué falta | Quién |
|---|---|---|
| **1** | Escribir la quinta tabla (`kdfe33m1` al crear) y probar con un **canario nuestro**, no con el cobro de un cliente | Claude |
| **2** | Si con la ficha Kepler timbra → se enciende. Si no → `D-CC2`: la Suite prepara y la persona captura (lo que ya hace `CC.31`) | la prueba decide |

⚠️ **La migración de `CC.33` no entraba en prod**: `kepler_push_switch_tipo_ck` enumera los tipos y `'cobro'`
no estaba, así que el INSERT la violaba y **congeló el despliegue** (cuatro PRs sellados esperando). Lo
corrigió otra sesión (`bcae544ac`) leyendo el CHECK con `pg_get_constraintdef` en vez de copiar la lista al
código. **El defecto era mío**: no medí el dominio del tipo antes de insertar.

---

## CC.38 — Cobro CFDI desde el estado de cuenta, con un clic (ficha, 2026-12-10)

> Edgar, 2026-12-10, después de medir qué parte del libro de bancos escribe la Suite (**49 % de los documentos y
> 75 % del dinero** del 1 al 10 de diciembre; los traspasos al 100 %, los cobros CFDI al **0 %**): *«arma la ficha
> de la propuesta con un clic»*. Es **grande** (escribe en Kepler): no se escribe código hasta que Edgar firme
> D1–D5.
>
> ✅ **Edgar firmó D1–D5 el 2026-12-10, tal como se recomiendan** (*«firmo D1 a D5»*). D3 queda en manos de Crédito
> y Cobranza: avisar a los clientes de crédito de la 01, 06 y 08 que depositen con su código como referencia.

### Lo medido antes (prod, sólo lectura, 2026-12-10 · `system_identifier` 7688376744939610156)

Los **270 cobros CFDI (`U-A-7`) del 1 al 10 de diciembre** —01: 95, 06: 82, 08: 93; **$5.1 M**, los 270 timbrados,
**ninguno** de la Suite— contra lo que dice el estado de cuenta, tomando como testigo lo que tecleó la persona
(cliente en `kdm1.c10`, facturas en `kdm5`):

| | Cobros | |
|---|---:|---|
| Con su renglón en el banco (importe al centavo y fecha real del complemento, `kdfe33pagm1.c7`) | **257** | 13 sin renglón; 23 con más de un candidato por importe |
| Llegan **en efectivo** (ventanilla, practicaja, cajero) | 169 | sin nombre de quien deposita |
| … y traen el **código del cliente** (`C1234`) en la referencia | **36** | falló **1 de 37** (el código de otro cliente) |
| Llegan **por transferencia** | 80 | el banco no trae el ordenante, salvo BBAJIO (nombre y RFC) |
| Cliente reconocido sólo por «esta referencia ya la usó antes» | 74 | ⛔ apuntó al **cliente equivocado 12 veces**: no sirve sola |
| La factura sale sola: **una** factura cuyo saldo es el importe, al centavo (`CC.31`, modo `exacta`) | **88** | cero errores |
| «La más vieja primero, la última parcial» igual a lo que aplicó la persona | 49 | la persona escoge qué paga: no es regla |
| **Cliente y factura a la vez, sin un error** | **49** | **18 %** de los cobros, ~$0.8 M |

⛔⛔ **Lo que decide el diseño ya está medido en `CC.34`:** un cobro `U-A-7` que escribe la Suite **no se puede
timbrar desde Kepler** («Versión CFDI: (vacío)»), porque Kepler escribe una **quinta tabla** al crear —la ficha
del CFDI en `kdfe33m1`, con UUID y sellos vacíos— y la Suite no. Ese canario **nunca se corrió**. Sin timbre, un
cobro deja la factura PPD abierta ante el SAT (`CC.22`): escribir sin poder timbrar no es un camino (`CC.26`).

### La ficha

```
FICHA: CC.38 — Cobro CFDI desde el estado de cuenta, con un clic
1. Acto:       registrar en Kepler, con un clic, el cobro CFDI de un depósito de cliente de crédito cuyo cliente
               y factura ya salen del banco
2. Quién:      Crédito y Cobranza (credito_cobranza, 2 personas; un mismo capturista teclea ~95 % de los U-A-7
               de la 01, 06 y 08, unos 1,280 al mes), en computadora de oficina · Tesorería lo ve en el
               Cuadre 3 vías con la marca «Suite»
3. Cuándo:     uso diario, sin evento con gente a la vez; arranca después del canario de timbre (R0)
4. Tamaño:     GRANDE — dos papeles · escribe dinero · cambia la cartera y el Cuadre que otras piezas leen ·
               escribe en Kepler · no es evento (sin veda)
5. Datos:      depósito = finance.bank_statement_lines (descarga del banco; liga 'banco:'||line_key) ·
               cliente = código C#### en la referencia, o RFC del ordenante (BBAJIO), contra kdud.c2/c10 de
               la MISMA sucursal (el maestro no está sincronizado entre bases) · factura = saldo vivo en
               analytics.customer_receivables_current, sólo el cuadre `exacta` de CC.31 · importes CON
               impuestos (la factura PPD lleva IVA; el cobro es el total) · fecha de pago = la del banco
               (va al complemento) · testigo = lo que teclea la persona (kdm1.c10, kdm5)
6. Heredado:   CC.31 elegirFacturasQueCuadran · CC.33 armador U-A-7, kepler-cobro-sink, idempotencia por
               llave, verificación dentro de la transacción, interruptor 'cobro' (apagado 9/9), botón en
               fichas-clientes · CC.34 (sin kdfe33m1 no timbra) · Cuadre 3 vías (kdm1.c67='SUITE') ·
               pestañas de Bancos (Cobros de tarjeta, Efectivo de tienda) · recálculo de cartera al escribir ·
               CC.36 y CC.37 (🧪): el escritor ya mueve kdc126 y asienta la póliza como Kepler
               CHOQUES: CC.33 arranca de la ficha (collection_deposits); aquí arranca del renglón del banco →
               la llave pasa a ser 'banco:'||line_key y, si el mismo depósito ya tiene ficha o cobro, no se
               propone dos veces · un renglón tomado por otro escritor (terminal, traspaso, comisión) no es
               cobro de cliente
7. Decisiones: D1–D5 abajo · NO resuelve: el timbre (lo hace Kepler con el PAC) ni los 4 de cada 5 cobros sin
               código o con varias facturas, que siguen a mano con la ayuda de CC.31
8. Rebanadas:  R0 canario de timbre → R1 la pestaña en sombra → R2 el clic en una sucursal → R3 las otras dos
9. Pruebas:    ver abajo; simulacro = R1 en sombra una semana contra lo que teclea la capturista
```

### Decisiones para Edgar

| | Decisión | Recomendación |
|---|---|---|
| **D1** | **El clic sólo escribe si Kepler timbra lo que escribe la Suite.** | ⭐ Correr primero el canario de `CC.34`: la Suite escribe también la ficha del CFDI (`kdfe33m1`, UUID y sellos vacíos, como la deja Kepler) en **un cobro nuestro**, y la capturista lo timbra desde Kepler. Si timbra, sigue R2. Si no, CC.38 se queda en R1 (la Suite prepara y la persona captura en Kepler, `D-CC2`), que vale menos. |
| **D2** | **Qué se propone para un clic.** | Sólo cliente por **código `C####` o RFC del ordenante** y sólo factura **`exacta`**. ⛔ Nunca por historia de referencias (12 errores) ni por combinación de facturas. Lo demás va a «A mano», con lo que sí se sabe. |
| **D3** | **Pedir a los clientes de crédito que depositen o transfieran con su código como referencia** (como DEF1 con las tiendas). | Sí, en la 01, 06 y 08: es la palanca que sube del 18 % (ya lo hacen 36 por su cuenta). Es hacia afuera, con clientes: lo decide Edgar. |
| **D4** | **Quién da el clic.** | Una llave nueva por el acto, «Registrar cobro CFDI desde el banco», repartida a `credito_cobranza` (ley 8). Ver la pestaña, con la llave de Bancos. |
| **D5** | **Sucursal piloto.** | La **06**: menos volumen (82) y ahí se hicieron las pruebas de `CC.33`/`CC.34`. ⬜ NO MEDIDO: cuántos derivables tiene cada sucursal. |

### Rebanadas (cada una recorre C0 → C4)

| | Qué | Quién la usa primero | Sale cuando |
|---|---|---|---|
| **R0** | **Canario de timbre**: el armador de `CC.33` escribe además `kdfe33m1` al crear; ensayado en `BEGIN … ROLLBACK`; se escribe **un** cobro de prueba nuestro en la 06 y la capturista lo timbra en Kepler | Edgar y la capturista | Kepler lo timbra, o queda medido que no (y CC.38 se detiene en R1) |
| **R1** | **La pestaña, sólo lectura**: Bancos › «Cobros de clientes». Por depósito: cliente propuesto y **por qué** (código o RFC), factura `exacta`, o «A mano» con su motivo | La capturista, **una semana en sombra**: compara la propuesta con lo que teclea | En la semana, 0 propuestas distintas de lo tecleado |
| **R2** | **El clic**: «Registrar» por fila y «Registrar los N listos» con confirmación; interruptor de la 06; la fila dice «Falta timbrar en Kepler» hasta que `kdfe33m1` tenga UUID | La capturista de la 06 | Una semana sin cobros dobles ni facturas mal aplicadas |
| **R3** | La 01 y la 08, y el aviso de un cobro de la Suite sin timbrar a las 48 h | Crédito y Tesorería | — |

### Pruebas (antes de que lo use una persona)

- **La propuesta es una función pura** con el testigo de diciembre: los **49** deben salir iguales a lo tecleado;
  los **12** de historia que apuntaban a otro cliente **no** deben proponerse (prueba negativa), ni el código
  `C####` de otro cliente.
- **La escritura corre contra base real** (`BEGIN … ROLLBACK`) en cada sucursal, con el rol de la app y lo que
  manda la pantalla (ley 6).
- **El doble clic y el reintento no duplican**: la llave es el renglón del banco.
- **Un depósito que la persona capturó a mano antes del clic no se escribe**: se relee Kepler dentro de la
  transacción.
- **El cobro sin timbre se ve**: en la fila y en el Cuadre, nunca como «listo».

### La pantalla (tipo `bandeja`)

1. **Ve, en orden:** los depósitos listos para un clic (cliente y factura claros), luego los que esperan a mano con
   su motivo, y los registrados que falta timbrar.
2. **No ve:** depósitos de tienda, de terminal, traspasos ni comisiones (son de otras pestañas); los ya capturados
   quedan a un clic, con su conteo.
3. **Alcance:** buscable por cliente, importe o fecha; desde la fila se abren la factura y el renglón del banco.
4. **Ligas:** viene del estado de cuenta; va al cobro `U-A-7` de Kepler y a su complemento; el Cuadre 3 vías lo
   muestra con la marca «Suite».
5. **Le toca:** sí, en Bancos (arranca del banco), junto a «Cobros de tarjeta»; la bandeja de fichas de Cobranza
   sigue para lo que llega con ficha.

### R0 — el primer cobro con ficha de CFDI, escrito (2026-12-10)

- **Ensayo con `ROLLBACK`, verde al tercer intento.** El código de `CC.35` nunca había corrido y traía dos defectos,
  arreglados en `12ede55e4`: la guarda de nombres de tabla no aceptaba los 9 caracteres de `_kdfe33m10`, y el control
  del ensayo contaba en `kdfe33m1` el CFDI de cualquier tipo de documento (dio falsa alarma con dos facturas). Antes,
  con autorización explícita de Edgar, se dio a `kepler_push` `SELECT, INSERT` sobre `md.kdfe33m1` **sólo en la 08**
  (`ops/prod/kepler-grants/cc35_ficha_cfdi_cobro.sql`; sin `UPDATE` ni `DELETE`).
- **Escrito de verdad** con `ops/prod/ensayo-cobro-kepler/escribir-ficha.ts` (el adaptador de producción, que
  confirma): **08/U-A-7/0000667**, un depósito del 8-dic que traía el código del cliente y cuadra al centavo con una
  factura, que quedó saldada. Póliza de ingreso cuadrada, contador del folio avanzado, ficha de CFDI **creada sin
  timbrar**. Testigo en conexión nueva: una fila en `kdm1`, una en `kdfe33m1`. Referencia `SUITE-R0-C2023-1049`.
- **Falta lo que R0 vino a contestar:** que la capturista de la 08 lo timbre desde Recepción de pagos SAT y que la
  ficha reciba su UUID. Si Kepler no lo timbra, se borra con el procedimiento de `CC.34` y la persona lo captura a mano.

### R0 — Kepler no lo timbró, y se canceló como Kepler cancela los suyos (2026-12-10)

- **La capturista de la 08 intentó timbrarlo** y `FE4Cobro` contestó lo mismo que en `CC.29` y `CC.34`: *«El CFDI
  asignado a este documento KEPLER, no puede ser procesado por esta página. Versión CFDI: (vacío). Permitidas en esta
  versión: 4.0»*. **La ficha no era lo que faltaba**: la nuestra es igual, campo por campo, a una ficha sin timbrar
  hecha por Kepler, con las llaves idénticas byte a byte.
- **Un cobro timbrado deja cuatro tablas fiscales, no dos** (medido con el administrador, sólo lectura): la ficha
  (`kdfe33m1`), el nodo Pago (`kdfe33pagm1`), los documentos relacionados (`kdfe33pagm2`) y los Totales de Pagos 2.0
  (`kdfe4pagm0`, que ningún documento nuestro conocía). **Las tres de pago sólo existen en cobros timbrados**: nacen
  del timbre, no de la captura. La Suite no las escribe ni debe.
- **Conclusión, con lo medido:** Kepler timbra dentro del alta, que captura y timbra de un tirón; un cobro que ya
  existe sin timbrar no tiene por dónde reintentarse. **La ruta de R0 —la Suite inserta en las tablas y Kepler timbra
  después— no funciona.** Se intentó dos veces (0000667 y 0000668) y las dos se cancelaron.
- **Se canceló, no se borró**, con el procedimiento nuevo `cancelarCobroSinTimbre` (adaptador de producción, ensayo
  con `ROLLBACK` y control negativo contra un cobro timbrado de una persona, que se niega). Es lo que hace Kepler con
  sus propios cobros CFDI sin timbrar (08/0000002–0000006): `kdm1` en `C` con total y saldo en cero, `kdue` en cero,
  sin aplicaciones ni póliza, y la ficha sin timbrar se queda. No deja hueco de folio y cumple la ley 3; los borrados
  de `cc29`/`cc34` son de antes de saberlo. Testigo, en las dos: la factura volvió a deber lo suyo, la póliza I 126 salió, y el
  ODS ya lo refleja (el espejo sí vio los `DELETE`).

### R1 — el alta de Kepler se puede pedir desde afuera: `libKDoc.DocNew` (2026-12-10)

- **Se capturó el tráfico de un alta real** hecha en el programa de Kepler de la laptop (08/U-A-7/0000669, el mismo
  depósito; timbró bien: ficha en 4/1 con UUID, una aplicación). El programa habla con el servidor de la sucursal por
  **TCP 1801**; cada mensaje va en tramas `[u32 comprimido][u32 original][LZO1X]` y, adentro, cadenas UTF-16 en un
  árbol `elm/att/end`.
- ⭐⭐ **Guardar y timbrar es UNA llamada:** `xsp libKDoc DocNew` con el formulario entero. El servidor asigna el
  folio, aplica a la factura, arma la póliza (I-132), llama al PAC y guarda el XML; contesta `resDoc ok=1` con folio y
  póliza, más el timbre. Lo confirma el propio programa de la pantalla (`FE4Cobro.kpl`, que el cliente guarda en su
  carpeta `temp`): `AsXSP("libKDoc","DocNew", frn.dataPag())`, *«todo se ejecuta como 1 solo proceso en
  servidor»*. Las facturas y sus impuestos los trae `FE4LibPrPagos.GetDatosCliente` (sólo lee), y la cancelación de
  un CFDI timbrado es `ValidaDocCancel` → `DocCancel`.
- **Por eso el insertar nunca iba a timbrar**, y la ruta correcta es otra: **la Suite le pide a Kepler su propia
  alta.** Kepler escribe y timbra como si capturara una persona; la Suite no toca las tablas.
- **Construido (`[CC.40]`, capa C2, sin escribir nada):** `libs/platform-core/src/lib/kepler/cliente/` lee y escribe
  el protocolo. La prueba de fondo: leer el alta capturada y volverla a escribir dio **los mismos 49,772 bytes**. md
  alcanza el puerto 1801 de los 8 servidores. Sonda de sólo lectura: `ops/prod/kepler-cliente/consultar-cliente.ts`.
- ⛔ **La contraseña del usuario de Kepler viaja en claro** (sólo comprimida) en cada mensaje: quien escuche la red de
  una sucursal la obtiene. La captura se borró por eso.
- **Falta:** medir la respuesta de `GetDatosCliente` (la sonda), armar el formulario y compararlo contra el capturado,
  un usuario de Kepler sólo para la Suite (no el SUPERADMIN de una persona), y un primer envío real con OK de Edgar:
  `DocNew` timbra ante el SAT, no hay `ROLLBACK`; si sale mal, se cancela por `DocCancel`.

### R2 — el formulario, la sesión y el primer intento (2026-12-11)

- **El formulario se arma solo y es el de la pantalla.** `cobro-docnew.armador.ts` arma los 49 campos de `DocNew`
  con lo que devuelve `GetDatosCliente` (medido en vivo con el usuario 07: 4.5 s, 10 facturas abiertas). Con los
  datos del alta capturada rehace el formulario **byte por byte** (45,372 bytes); la prueba corre fuera del repo
  porque la captura lleva datos de un cliente. Se niega con régimen fiscal no medido, otra moneda, factura que no
  está en la cartera o importe mayor que su saldo.
- **El escritor** (`cobro-docnew.escritor.ts`) prepara sólo leyendo —banco, folio que sigue, que nadie haya
  capturado ya un cobro igual, datos del cliente— y da de alta por el camino de la pantalla.
  Script: `ops/prod/kepler-cliente/alta-cobro-cfdi.ts`, en tres modos: sin bandera (muestra qué daría de alta),
  `--ensayar` (corre los turnos previos sin `DocNew`) y `--dar-de-alta` (con `CONFIRMO=` sucursal/cliente/total).
- ⭐⭐ **La conexión es una sesión por turnos.** La cabecera (usuario, contraseña, rol, página) va sólo en el primer
  turno; cada turno siguiente lleva sólo sus comandos y sale al recibir la respuesta del anterior. Medido en la 08:
  dos llamadas en un mismo envío → contesta la primera y se cuelga; la cabecera repetida en el segundo turno → se
  cuelga. Antes de `DocNew` la pantalla corre, en la misma sesión, `ObtenConfiguracion` del documento →
  `GetDatosCliente` → `rst` + `ObtenConfiguracion`. El escritor hace lo mismo y, antes de `DocNew`, vuelve a armar
  el formulario con los datos de ese momento: si cambiaron, no lo manda.
- **Primer intento (C2023, $10,660.33 contra la factura 0000951, OK de Edgar):** `DocNew` sola, en una conexión
  nueva → el servidor cerró sin contestar. **No escribió nada**: contador de folios en 670, último cobro 0000669,
  la factura sin aplicaciones (verificado dos veces).
- ⛔ **Esa mañana el servicio de Kepler de la 08 dejó de escuchar unos 2 minutos** (08:49–08:51; sus conexiones a
  Postgres renacieron a las 08:51:26), después de varias pruebas que dejaron sesiones colgadas. La causa no está
  probada, pero la regla queda: **no se experimenta contra el puerto 1801 de una sucursal en horario hábil**. La
  prueba completa se movió a las 19:00, con la 08 avisada.
- **Falta:** el resultado de la prueba de las 19:00; un usuario de Kepler sólo para la Suite (hoy queda como
  capturista el 07, SUPERADMIN de una persona); el interruptor por sucursal y la bandeja que lo use.

### R3 — el envío en un solo bloque y la primera alta timbrada (2026-12-11)

- **Por qué cortaba Kepler.** Con la pantalla timbrando un cobro real (captura de esta laptop, borrada al terminar
  porque lleva la contraseña en claro), el formulario de la Suite armado con los mismos datos salió **idéntico byte
  por byte** (895 campos, cero diferencias), y la secuencia de turnos era la misma. La diferencia era el envío: la
  pantalla manda cada turno en **una sola trama**, también el `DocNew` de 46 KB; la Suite partía todo mensaje de más
  de 8 KB en tramas de 8 KB, y el único que pasa de ese tamaño es el alta.
- **Confirmado sin escribir nada** (dos sondas de sólo lectura contra la 08): una `ObtenConfiguracion` inflada a
  12.6 KB en una trama → contesta y la sesión sigue; la misma partida en tramas de 8 KB → el servidor cierra sin
  contestar. El 1801 siguió arriba. Corregido en `enmarcar()` (`8921f400a`), con su prueba negativa.
- ⭐⭐ **Primera alta timbrada por la Suite** (OK de Edgar, 17:10): un depósito **en efectivo** del banco (decía «SPEI»: corregido el 2026-12-12 contra el renglón de la descarga; el complemento declara `01` y la hora del depósito) con el código del
  cliente en el concepto, contra una factura viva de importe exacto, sin cobro previo. `DocNew` contestó en 16 s
  con folio y UUID; leído en la 08: el cobro `U-A-7` en estatus normal, la ficha de CFDI con UUID y versión 4.0.
  Lo armó y lo timbró Kepler mismo, por el camino de la pantalla.
- ✅ **La factura quedó en cero** (medido el 2026-12-12, prod sólo lectura, `system_identifier`
  7688376744939610156, rol `edgar`): el alta es **08/U-A-7/0000671** (fecha 11-dic, estado `N`),
  con una sola aplicación a la factura **0000951** por el importe completo. En `customer_receivables_current` y en la
  vista viva, la factura dice saldo `0.00` y su aplicación es «Cobro CFDI 0000671». La cartera por evento la recalculó
  sola.
- ⚠️ **No se distingue de una captura de persona.** El 0000671 lleva capturista `07`, igual que el **0000672**
  (mismo día, otro cliente), y desde el ODS no se puede saber si ése lo dio de alta la Suite o la persona. El
  usuario propio de la Suite no es sólo por seguridad: es la **marca** que el Cuadre 3 vías necesita.
- **Falta:** un usuario de Kepler sólo para la Suite (hoy es el 07, de una persona); el interruptor por
  sucursal y la bandeja que lo use (`[CC.38]`).
