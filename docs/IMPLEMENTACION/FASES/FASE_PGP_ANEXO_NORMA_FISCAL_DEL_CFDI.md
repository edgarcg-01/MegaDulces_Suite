# Fase PGP — Anexo NF: la norma fiscal del CFDI (qué factura sirve para pagar, comprar, gastar o vender)

> Anexo de [`FASE_PGP_PAGO_A_PROVEEDOR.md`](FASE_PGP_PAGO_A_PROVEEDOR.md). El método: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> **No es una fase nueva:** son items `[PGP.222]`–`[PGP.230]` dentro de PGP, que ya está abierta. Toca también Gastos
> (anexos S y G), Compras (expediente RE, libro de compras LC) y Ventas; el freno que más pesa es el del pago.

## 0. El pedido

Francisco, 2026-11-26: *«analiza la trazabilidad de los UUID —las facturas timbradas por el SAT que nos da ContPAQi— que
hoy ya tenemos vigentes y disponibles para cargarlas a las compras, a los gastos y a las ventas emitidas por nosotros.
Ayúdame a generar algunos frenos: cuando la factura está timbrada en **PUE** con un mes anterior, que no pueda pasar a
pago a menos de que esté dentro del mes en curso; las facturas **sin efectos fiscales** que pasen un filtro de
**autorización de Administración y Contabilidad** para determinar si se pueden pagar o no; en el **régimen fiscal**
tiene que ser persona física con actividad empresarial. Detecta todos los documentos que están fuera de esa norma. Hay
algunos que se usan de manera informativa, pero que no puedan usarse para registrar un pago, una compra o una venta.»*

Tres reglas, y una idea que las une: **un CFDI fuera de norma se puede VER, pero no se puede USAR para registrar.**

## 1. De dónde viene cada UUID y dónde se usa

**La fuente es una sola tabla, `fiscal.cfdis`** (regla 1: nada se copia). Medido en prod, sólo lectura, 2026-11-26:

| Origen | Recibidas | Emitidas | Al día |
|---|---:|---:|---|
| ContPAQi ADD (`source = 'contpaqi_add'`) | 170,943 | 265,425 | hasta el 25-nov |
| Descarga masiva del SAT (`source = 'descarga_masiva'`, desde ene-2026) | 3,426 | 20,248 | hasta el 26-nov |

- La empresa es **persona física con actividad empresarial: régimen 612** (lo dice el propio SAT: 36,305 de 36,950
  recibidas 2025–2026 traen `RegimenFiscalReceptor = 612`; 97,559 de 97,675 emitidas traen el emisor en 612; y
  `fiscal.issuer_config.regimen_fiscal = '612'`).
- **El estatus en el SAT** (`estatus_sat`) lo llena el escáner nocturno (`estatus-scanner.service.ts`, 01:30, 2,500 por
  noche, primero las recibidas). ⛔ La columna nace en `'desconocido'`, así que todo filtro `<> 'cancelado'` deja pasar lo
  no verificado. Recibidas 2026: verificadas todas menos **92** de ingreso y egreso (las recién llegadas de noviembre). **Emitidas 2026: 1,889
  verificadas de 59,621 (3 %)** — de una venta casi nunca se sabe si sigue vigente.

**Dónde se usa un UUID para registrar algo** (barrido del código, 2026-11-26; 16 puntos):

| Uso | Punto | Cómo se liga el UUID | Qué revisa hoy | ¿Escribe? |
|---|---|---|---|---|
| **Pago** | Calendario `[PGP.108]` (`cfdi-factura.sql.ts`, `cfdi-factura.contract.ts`) | Se infiere: documento de Kepler (`kdxe`) → RFC → total ±$1, fecha ±45 días, uno a uno | tipo I, no cancelada; **avisos** de PUE fuera de mes, 69-B, cancelada (`avisosFiscales`, `[PGP.158][PGP.163]`) | ⛔ `autorizar`, `ejecutar` y `crear` **no leen el CFDI**: los avisos sólo se pintan |
| Pago | Póliza de egreso ContPAQi (`contpaqi-armado.service.ts`, `dictamen.ts`) | `kdxf`→`kdxe`→CFDI, o la persona confirma | El dictamen **bloquea** cancelada y otro receptor; nada de uso, método ni régimen | Sí (TXT de pólizas) |
| **Gasto** | Bandeja del SAT S.13 (`facturas-sat.service.ts`, `fueraDeLaBandeja`) | RFC de acreedores G* | tipo I, no cancelada; saca G01, I01–I08, moneda, retenciones. **Deja entrar S01 y cualquier régimen** | Sólo descartes |
| Gasto | Crear solicitud (`solicitud-gasto.service.ts` `crear`) | La persona elige el UUID | tipo I, no cancelada, total ±$1, RFC del acreedor, no repetido | **Sí** (vale + X-A-15 en Kepler) |
| Gasto | Comprobación X-A-10 (`comprobacion-gasto.service.ts`) | El UUID del vale | ⛔ **Sólo `rol = 'recibidas'`**: ni estatus ni tipo | **Sí** (X-A-10 + póliza en Kepler) |
| Gasto | Caja (`caja-autofill.service.ts` → `cash_ledger.origen_uuid`) | El último CFDI del RFC | Nada | Sí |
| **Compra** | Expediente de la entrada RE.35 (`expediente-verdict.ts`, F1–F12) | Asignación confirmada > UUID leído > llaves | F2 régimen del receptor = `issuer_config`, F3 uso G01, F5 método/forma, F8 cancelada, F9 69-B | Sólo muerde en un camino de `validateBulk`; `validate` y «cuadra al peso» lo saltan |
| Compra | Factura compartida RE.86, materialidad (`cfdi_assignments`) | La persona / RFC + total + fecha | tipo I y no cancelada; **`confirm()` no revisa nada** | Sí |
| Compra | Libro de compras (`purchase-book.service.ts`) | Todo el mes | tipo I; **sólo `vigente`** (el único candado de estatus de la Suite) | Sí (TXT) |
| **Venta** | Emisión de la Suite (`emision.service.ts`) | El PAC devuelve el UUID | Datos del cliente; el PAC rechaza | Sí. Hoy **0 pedidos** facturados así |
| Venta | Nota de crédito / REP (`emision.service.ts`) | El UUID original | Rechaza original cancelado | Sí |
| Venta | Ajuste de abono (`ajuste-abono.service.ts:77-88`) | Serie+folio del REP | ⛔ Compara contra `'Cancelado'` con mayúscula: **nunca excluye nada** | Sí |

⛔ **Ninguno de los 16 puntos aplica las tres reglas del pedido.** S01 sólo se frena de rebote en Compras (F3 exige G01).
El régimen 612 no está escrito en ningún lugar (F2 compara contra la configuración, y sólo en el expediente).

## 2. Lo medido (prod, sólo lectura, 2026-11-26)

| Regla | Documentos 2026 | Monto | Lo que hay detrás |
|---|---:|---:|---|
| **PUE de un mes anterior, abierta en Kepler, forma 02/03** (espera NUESTRO pago) | **16** | **$411,112.84** | 9 gastos (G03) y 7 de mercancía (G01). Son las que el freno detendría hoy |
| PUE de un mes anterior, abierta en Kepler, forma 04/28/01 (tarjeta o efectivo) | 139 | $713,984.22 | **No se frenan**: se pagaron al momento. Kepler las tiene abiertas porque nadie aplicó el pago (hallazgo aparte, §7) |
| PUE pagadas en el Calendario fuera de su mes (desde el 19-oct) | 2 de 21 PUE ligadas | $58,551.92 | Pendientes hoy en el Calendario: **0** |
| **Uso S01 «sin efectos fiscales»** (I y E, vigentes) | **166** | **$1,732,946.49** | 110 son de **BBVA** (comisiones que el banco cobra solo, ver anexo CR); 22 de una gasolinera; 3 de una aseguradora |
| **Régimen del receptor ≠ 612** (I y E, vigentes) | **80** | **$3,447,931.03** | ⚠️ **27 son del IMSS ($2.97 M) timbradas con 606**; agua, CFE y seguros también. No las va a re-timbrar nadie |
| Régimen del emisor ≠ 612 en las **emitidas** | 116 | $977,740.00 | 27 facturas de **renta** (606) a un cliente + 89 REP. Son ingreso de la persona, **no venta** de la distribuidora |
| Recibidas **canceladas** en el SAT (I y E) | 246 | $9,023,191.07 | De las 195 de ingreso, sólo 2 traen REP |
| Recibidas con estatus **sin verificar** | 92 | $3,066,550.37 | Las de noviembre que el escáner no ha visto |

Para el contexto: llegan ~500 PUE recibidas por mes (86 % gastos G03, ~$4 M/mes). La mercancía es 90 % PPD
(5,721 PPD contra 633 PUE en 2026).

⛔ **Lo que no se sabe y se declara:** de los 3,116 documentos de deuda abierta de 2026, sólo 871 casan con UN CFDI
(188 con varios, el resto sin CFDI o sin RFC). En el Calendario, **83 de 196 renglones pendientes (42 %) no tienen CFDI
ligado**: sobre ellos ningún freno puede decidir. Las cifras de PUE de arriba son un **piso**.

**La lista completa** (UUID por UUID, con emisor, motivos y qué puede hacerse) **no va al repo, que es público**: se
generó en `C:\DEV\_reportes\cfdi_fuera_de_norma_2026-11-26.xlsx` (5 hojas: resumen, recibidas, PUE abiertas, emitidas, cómo
se midió) para Administración y Contabilidad.

## 3. La norma: una regla, en un solo lugar

**`normaFiscalDelCfdi(cfdi, uso, fecha)`**, pura, en `libs/contracts` (ADR-056: el primitivo vive en `libs/`, no en cada
módulo). Recibe el CFDI tal como está en `fiscal.cfdis`, el **uso** (`pago` · `compra` · `gasto` · `venta`) y la fecha de
la operación; devuelve un veredicto y sus motivos:

| Veredicto | Qué significa |
|---|---|
| `apta` | Se puede usar para registrar |
| `requiere_autorizacion` | No se usa hasta que Administración y Contabilidad decidan (y queda quién y cuándo) |
| `solo_informativa` | Se ve, se consulta, se descarga; **no** registra un pago, una compra, un gasto ni una venta |
| `sin_medir` | No se sabe (estatus sin verificar, CFDI sin ligar): se **dice**, nunca se pinta como apta |

| Regla | Condición | Pagar | Comprar / gasto | Vender | Cómo sale de ahí |
|---|---|---|---|---|---|
| **N0** cancelada | `estatus_sat = 'cancelado'` | informativa | informativa | informativa | La que la sustituye |
| **N1** PUE de mes anterior | `metodo_pago = 'PUE'`, forma **02/03**, y el mes del CFDI es anterior al mes **en que sale el dinero** | **no se paga** | se registra (el freno es al pago) | — | El proveedor la cancela y la sustituye por PPD (y emite su REP al cobrar) |
| **N2** sin efectos fiscales | `receptor_uso_cfdi = 'S01'`, salvo un traslado (tipo T: el SAT exige S01) | requiere autorización; **la comisión que el banco cobra solo pasa por regla** (D-NF4: BBVA, Banorte y Santander) | requiere autorización; el banco pasa | — (en ventas, S01 es lo normal: la factura global) | Autorización «se usa» / «no se usa» |
| **rol** | recibida usada como venta, o emitida usada como pago/compra/gasto | informativa | informativa | informativa | — |
| **N3** régimen | recibida: `receptor_regimen ≠ '612'` · emitida: `emisor_regimen ≠ '612'` | requiere autorización (D-NF3); **el IMSS, excepción por regla**, y **la comisión S01 del banco** (D-NF4) | requiere autorización; el IMSS y la comisión del banco pasan | **no es venta** | Autorización, o el emisor la re-timbra con 612 |
| **N4** sin verificar | `estatus_sat` no es `vigente` ni `cancelado` | **sin medir: no se paga** (D-NF5) | aviso | aviso (sólo 3 % de las emitidas está verificado: un candado borraría la venta, D-NF7) | El escáner la verifica |
| **N5** PPD de ejercicio anterior | recibida `metodo_pago = 'PPD'` de un ejercicio anterior, **fuera de su ventana**: pagar hasta el **31-mar** · recibir hasta el **15-ene** del año siguiente | requiere autorización pasado el 31-mar | requiere autorización pasado el 15-ene | — | Autorización «se usa» / «no se usa» |

> ⛔⛔ **N1 es de la PUE y sólo de la PUE.** Edgar, 2026-12-01: *«las facturas en PPD NO tienen problema de desfase de
> fecha, sólo en la declaración anual; el límite para recibir facturas con año anterior en PPD sería el 15 de enero,
> pero en tema de pagos se autoriza automáticamente hasta el 31 de marzo; la regla del mes anterior es para las
> facturas timbradas en PUE»*. La norma fiscal ya lo tenía bien (su prueba negativa «PPD no tiene mes: sin freno»
> existe desde `[PGP.223]`); **quien las confundía era la comprobación del gasto** (DG1), que frenaba por el mes de la
> *solicitud* sin mirar la factura. *Cifra: 58 vales detenidos, $142,276.62, **cero** con CFDI ligado.* Ver DG1-b en
> [`FASE_PGP_ANEXO_COMPROBACION_DE_GASTO.md`](FASE_PGP_ANEXO_COMPROBACION_DE_GASTO.md) §10.
>
> ⛔ **N5 no agrega una rama al SQL de la bandeja, y sí tiene salida.** La PPD vieja que de verdad se va a usar está
> en un pago pendiente del Calendario, y por ahí entra. Traerlas todas la inflaría **19×** sin que ninguna pida nada:
> medido el 2026-12-01, las PPD recibidas de 2025 con 612 y sin S01 son **8,024** ($596.8 M, casi todas ya pagadas)
> contra las **437** que la bandeja trae hoy.

**Construida (`[PGP.223]`, 2026-11-26):** `libs/contracts/src/finance/norma-fiscal-cfdi.contract.ts`. La decisión
es **por UUID y por regla** (`[PGP.224]`: un renglón vivo por regla, y basta una firma, de Administración o de
Contabilidad, D-NF2): la S01 y el régimen de la misma factura se deciden aparte, y si aparece otra regla después (p. ej.
la cancelan), esa no está cubierta y vuelve a detener. El motivo dice quién decidió. La excepción del IMSS es **sólo** del régimen: un IMSS cancelado
sigue sin servir. Con la regla se agregó **rol**, que ya hacía falta: la caja guarda un `origen_uuid` sin revisar (§1).

Tres cuidados que deciden el diseño:

1. **N1 se mide contra la fecha en que sale el dinero, no la de programar.** Un pago programado el 28-nov para una PUE de
   noviembre que sale el 2-dic ya cae en el freno. Por eso se revisa al programar y **otra vez al autorizar**, contra el
   día del pago y nunca antes de hoy. ⛔ **No al marcar pagado** (corregido al construir `[PGP.225]`): `execute()` exige
   que el banco ya muestre la salida; negarse ahí dejaría como pendiente un pago que ya salió. Lo que salió fuera de su
   mes lo dice el aviso `pue_pagada_fuera` de `[PGP.158]`. Sólo forma 02/03, como el aviso de hoy (`FORMAS_PUE_POR_PAGAR`): con tarjeta o efectivo la PUE ya se pagó.
   La fecha del CFDI es la de emisión (`Fecha`, la misma del aviso `[PGP.158]`); con la de timbrado cambian de mes 35 de
   5,764 PUE de 2026 (D-NF9). ⛔ **Y se lee según su descarga** (`shared/dia-del-cfdi.sql.ts`, corregido el 2026-11-26
   antes del merge): ContPAQi guarda la hora LOCAL del XML como si fuera UTC (2,232 de 2,232 medidas), la descarga
   masiva guarda el instante real. El Calendario leía todo en hora de México y pasaba al mes anterior **21 PUE 02/03 de
   2026** timbradas el día 1 de madrugada: el freno las habría detenido por error, y el aviso de `[PGP.158]` las marcaba
   igual. Deuda con nombre: las ventanas de `[PGP.178]` (pagadas canceladas) todavía leen en hora de México.
2. **La autorización es dato propio, no una copia del CFDI:** tabla HITL `finance.cfdi_norm_authorizations` (tenant,
   UUID, regla, decisión, motivo, quién y cuándo; revocar en vez de borrar), **construida en `[PGP.224]`**. Sin columna
   de área: con una sola firma (D-NF2), el área la dice el puesto de quien decidió. Su clave de permiso se **reparte en
   prod** con la pantalla (`[PGP.229]`, regla 20). ⚠️ Los UUID de `fiscal.cfdis` están en **mayúsculas** (los 174,384
   recibidos, medido el 26-nov); la tabla los guarda en minúsculas y el lector compara en minúsculas.
3. **El SQL sólo trae candidatos; la regla decide en TS.** Si un consumidor necesita filtrar en SQL, filtra un
   superconjunto (`cancelado` o `S01` o régimen ≠ 612 o PUE) y una prueba demuestra que el SQL no pierde nada que la regla
   frena. Nada de reescribir la regla en una vista.

## 4. Dónde entra cada freno

| Punto | Cambio | Reglas |
|---|---|---|
| Calendario: crear, sumar factura, reprogramar · autorizar el pago y el día | **Construido (`[PGP.225]`)**: el servidor rechaza (409, factura por factura con su motivo) **antes de escribir**. Al programar detiene cancelada y PUE de mes anterior; al autorizar, además, lo que el SAT no ha verificado. Con `[PGP.224]`, una decisión «no se usa» ya detiene y una «se usa» quita el aviso. Con `[PGP.229]`, S01 y régimen **sin decisión** se programan pero **no se autorizan**, y el 409 dice dónde decidir. Lo que no liga un CFDI único pasa (D-NF6) | N0, N1, N2, N3, N4 |
| Póliza de egreso ContPAQi (dictamen) | **Construido (`[PGP.227]`, §10)**: S01 o régimen sin decisión, o «no se usa», **bloquean** la póliza (`cfdi_fuera_de_norma`); sin la norma leída, `norma_no_medida`. La PUE de mes anterior **no** la frena: el dinero ya salió | N2, N3 (N0 ya lo frenaba) |
| Bandeja del SAT y crear solicitud | **Construido (`[PGP.226]`, §9)**: se ve y no se usa; «Mandar a firma» da 400 con el motivo y dónde se decide | N0, rol, N2, N3 (N4 sólo avisa) |
| Comprobación X-A-10 | **Construido (`[PGP.226]`, §9)**: G.5 dice `fuera_de_norma` y no escribe el gasto | N0, rol, N2, N3 |
| Caja (`origen_uuid`) | **Sin camino vivo** (§9): ninguna pantalla lo manda y prod tiene 0; queda como deuda con nombre | N0, N3 |
| Expediente RE, factura compartida, materialidad `confirm()`, libro de compras | **Construido (`[PGP.227]`, §10)**: validar (a mano y las tres puertas del lote) y ligar la factura compartida rechazan; el libro no la deja entrar sola ni postearla; la materialidad frena sólo cancelada y emitida (la evidencia de existencia no es la deducción) | N0, N2, N3 |
| Ventas (cruce de ingreso, emisión, ajuste de abono) | **Construido (`[PGP.228]`, §11)**: los dos testigos del ingreso (el semáforo de cierre y el cruce CFDI por CFDI) dejan fuera la cancelada y la de régimen ≠ 612; el testigo de ventas cuenta sólo la factura (tipo I). El ajuste de abono deja de leer el complemento cancelado. La emisión ya rechazaba el original cancelado | N0, N3 |
| Bandeja nueva «Facturas fuera de norma» | Lista lo detenido y es donde Administración y Contabilidad autorizan | N2 (y N3 si D-NF3) |

## 5. Items

Orden por dinero × esfuerzo (la regla de Edgar): primero donde sale el dinero.

| Item | Capa | Qué | Hecho cuando |
|---|---|---|---|
| `[PGP.222]` | C0 | Medición y lista de lo que está fuera de norma (este anexo + el reporte) | Cifras de §2 en prod, reporte entregado a Administración y Contabilidad |
| `[PGP.223]` | C1 | `normaFiscalDelCfdi` en `libs/contracts` | Pruebas de cada regla con su negativa: frontera de mes (31-oct pagada 1-nov), zona horaria de México, forma 04/28 sin freno, S01 autorizada y negada, régimen, sin verificar; mutantes en rojo |
| `[PGP.224]` | C0+C1 | Tabla de autorizaciones (migración generada con `nueva-migracion.js`) y su único lector, ya leído por el freno del Calendario | `tenant_id` + audit; probada contra Postgres real — **🧪 2026-11-26**: 13/13, `up()` real dos veces, cada restricción con su negativa |
| `[PGP.225]` | C2 | **Freno en Pagos**: crear, sumar, reprogramar y autorizar (pago y día) consultan la norma en el servidor; marcar pagado no (el dinero ya salió) | Prueba con base real y el payload de la pantalla: una PUE 02/03 de mes anterior da 409; la misma con tarjeta pasa; lo sin ligar se declara |
| `[PGP.226]` | C2+C3 | Freno en Gastos: bandeja del SAT, crear solicitud, X-A-10, caja | Ídem, por cada punto que escribe — **✅ PROD 2026-11-30** (#655; §9; la caja no tiene camino vivo) |
| `[PGP.227]` | C2 | Freno en Compras: los caminos del expediente, materialidad, libro de compras, dictamen ContPAQi | Ídem — **✅ PROD 2026-12-01** (#665; §10; la cifra de prod, medida el 2026-11-30) |
| `[PGP.228]` | C2 | Ventas: emitidas con régimen ≠ 612 fuera de la venta; ajuste de abono (`'Cancelado'`) | Antes/después del número de venta medido (regla 15) — **✅ PROD 2026-12-01** (#665; §11; migración `20261130105129` aplicada el 2026-12-01) |
| `[PGP.229]` | C2+C3 | Bandeja «Facturas fuera de norma» + decidir y revocar (el endpoint que escribe la tabla de `[PGP.224]`) + encender el freno de S01 y régimen sin decisión | Skill `diseno` (§0b), `check:pantalla`, prueba visual 3 perfiles, endpoint probado contra Postgres real con el payload de la pantalla, permiso repartido en prod a los puestos de D-NF2 — **🧪 2026-11-26** (diseño en §8; falta la prueba visual y repartir en prod) |
| `[PGP.230]` | — | El candado tiene prueba negativa | Romper la regla a propósito pone rojo el `check` — **✅ en `main` 2026-12-01** (#665; §12: `check:norma-fiscal`) |
| `[PGP.236]` | C3 | El manual de capacitación, dentro de la Suite (botón «Manual» de la bandeja) | El candado del manual con mutante en rojo, prueba visual del manual — **🧪 2026-12-01** (§14) |

## 6. Decisiones

| | Pregunta | De quién | Recomendación | Decidido |
|---|---|---|---|---|
| **D-NF1** | ⭐ **PUE de mes anterior: ¿aviso o candado?** El 2026-11-19 Edgar decidió **«aviso, no candado»** (`cfdi-factura.contract.ts`, `[PGP.158]`). El pedido de Francisco lo vuelve candado | **Edgar** (cambia su decisión) | Candado en `autorizar` y `ejecutar`, sólo forma 02/03 con CFDI ligado único. Tamaño: 16 abiertas ($411k), 2 pagadas fuera de mes desde el 19-oct | **Candado.** Francisco, 2026-11-26, **ratificado por Edgar** (lo comunicó Francisco: «cada mes se tienen detalles graves con contabilidad generando no deducciones por estas negligencias») |
| **D-NF2** | La autorización de S01: ¿una firma de cada área (Administración **y** Contabilidad) o una sola? ¿Quiénes (puestos)? | Francisco | Una de cada área, en cualquier orden; un «no se paga» de cualquiera la cierra | **Francisco, 2026-11-26: basta una firma** (de Administración o de Contabilidad), y la llave para decidir va a los perfiles **`contabilidad` y `direccion`** (en prod, 5 y 4 usuarios; autorizar el Calendario hoy lo tienen sólo `direccion` y `superadmin`). Se reparte con `[PGP.229]` |
| **D-NF3** | El IMSS (27 facturas, $2.97 M en 2026), CFE, agua y aseguradoras timbran con régimen ≠ 612 y no van a re-timbrar. Con la regla estricta el pago al IMSS quedaría «informativo» | Francisco + Contabilidad | Que N3 en **recibidas** pase por la misma autorización que S01, en vez de ser informativa sin salida | **Francisco, 2026-11-26: el IMSS es excepción por regla.** El resto (33 facturas, $469,835 en 2026: CFE, agua, aseguradoras, gobierno estatal) pasa por la autorización, como se recomendó |
| **D-NF4** | Las 110 S01 de BBVA son comisiones que el banco cobra solo (no se pagan desde el Calendario) | Francisco | Informativas sin autorización: ya las cubre el anexo CR | **Francisco, 2026-11-26: «el banco las cobra solo»** → excepción por regla de N2, como el IMSS en N3. Medido: **BBVA 110 y Banorte 21** (I y E) en 2026; Banorte confirmado por Francisco el mismo día. Un banco nuevo pide autorización hasta agregarse. Quedan **35 S01** que sí piden decisión. Y con la medición: los **116 traslados (tipo T, $0)** llevan S01 por regla del SAT y salen de N2. **Ampliada por Francisco el 2026-11-27** («santander sí y banorte también»): **Santander** (`BSM970519DU8`, 6 S01 de ene–feb 2025, $6,299) entra a la lista, y **la comisión S01 del banco tampoco pide decisión por régimen**. Medido desde 2025: Banorte y Santander timbran esa S01 con receptor **605**, y el 605 **sólo** aparece en esas S01 (sus G03 vienen con 612; BBVA, todo 612). La excepción es de la **comisión**, no del banco: una G03 del banco con otro régimen sigue pidiendo decisión |
| **D-NF5** | Una recibida sin verificar en el SAT: ¿se puede pagar? | Francisco | No hasta que el escáner la verifique (≤ 1 noche); registrar gasto o compra sí, con aviso | **Francisco, 2026-11-26: no se paga hasta que se verifique** |
| **D-NF6** | El 42 % de los renglones pendientes del Calendario no tiene CFDI ligado: ¿pasan con «sin revisar» o se detienen? | Edgar | v1 pasan con «sin revisar» visible; candado cuando la liga pase de 95 % | Abierta |
| **D-NF7** | Las emitidas casi no se verifican en el SAT (3 %). ¿Se extiende el escáner? Cuesta consultas al SAT | Edgar | Sí, sólo tipo I del año en curso | Abierta |
| **D-NF8** | Las 27 facturas de renta (606) emitidas: ¿fuera de la venta? | Francisco | Sí: son ingreso de la persona, no de la distribuidora | **Francisco, 2026-11-26: confirmado** (la regla ya la aplicaba; se cuenta en `[PGP.228]`) |
| **D-NF9** | El mes de la PUE: ¿fecha de emisión o de timbrado? | Francisco | Emisión (`Fecha`), como el aviso de hoy | Abierta; la regla usa la emisión (lo recomendado), como el aviso de hoy |
| **D-NF10** | ⭐ ¿Qué acota a la **PPD**, si no la acota el mes? | **Edgar** | La declaración **anual**: recibir del ejercicio anterior hasta el **15-ene**, pagar hasta el **31-mar**; pasada su ventana, autorización de Administración o Contabilidad | ✅ **Edgar, 2026-12-01**, al revisar por qué no se generaba el gasto del vale 0000529 (CFE, 08): *«las facturas en PPD NO tienen problema de desfase de fecha, sólo en la declaración anual»*. Construida como **N5** (`[PGP.235]`), autorizable como S01 y régimen. ⚠️ Hoy (1-dic-2026) no detiene nada: la ventana del ejercicio 2026 abre hasta el 1-ene-2027 |

## 7. Hallazgos de paso (no son de este anexo; se anotan para no perderlos)

- **139 PUE pagadas con tarjeta siguen abiertas en Kepler ($713,984.22):** el pago con tarjeta no se aplicó y esa deuda
  infla lo que se ve por pagar.
- **`ajuste-abono.service.ts:77-88`** compara `estatus_sat <> 'Cancelado'` con mayúscula: el filtro nunca excluye nada.
  *(Arreglado en `[PGP.228]`, §11; y al probarlo apareció que la consulta ni siquiera corría.)*
- **La venta automática** (`commercial-orders.service.ts:2479-2480`) timbra PUE con forma `99` un pedido de contado no
  pagado en efectivo: lo mismo que F5 rechaza en las compras (y lo que el `VERDAD_ABSOLUTA` §41.11 contó en 521 emitidas de
  2026).
- **La comprobación X-A-10** no revisa si el CFDI se canceló después de la solicitud.

## 8. `[PGP.229]` La bandeja «Facturas fuera de norma» — el diseño antes de la plantilla (skill `diseno` §0a)

| # | Paso | Respuesta |
|---|---|---|
| 1 | **Propósito** | Decidir si una factura fuera de norma **se usa o no**. La pregunta, sin «y»: *¿qué facturas esperan mi decisión, empezando por la que sale primero a pago?* |
| 2 | **Quién entra** | Deciden `contabilidad` (5) y `direccion` (4), con `FINANCE_CFDI_NORMA_DECIDIR` (D-NF2). Ven quienes ven el Calendario (`FINANCE_PAYMENTS_VER`): el 409 los manda aquí. Medido en `ui_usage` (30 días): contabilidad y direccion crean, reprograman y autorizan en el Calendario a diario |
| 3 | **El estado real** | 2026: **60 recibidas tipo I** piden decisión (35 S01, el resto régimen); el Calendario tiene **114 pagos pendientes con 259 renglones**. Cuántas de esas 60 están en un pago: **NO MEDIDO** hasta que la bandeja corra en prod (lo dice ella misma, arriba) |
| 4 | **Nivel 0** | Titular: «N esperan decisión · M ya están en un pago · la más próxima sale el X». La lista: primero las que están en un pago (la que sale antes), luego la más nueva. Por fila: emisor (nombre y RFC), folio, fecha, total, **qué pide decisión** en llano, el pago (día y folio). Una acción: **Decidir** |
| 5 | **Qué no ve** | Las decididas (segmento aparte, con su conteo) · lo que la regla exceptúa (IMSS, la comisión que el banco cobra solo, traslados) y las canceladas: no piden nada, no aparecen |
| 6 | **Desglose** | Fila → side-peek: método y forma, uso, régimen; **todos** los motivos de la norma (también lo que no se autoriza, como la PUE de mes anterior); el XML (`app-cfdi-visor`, `/fiscal/cfdi/:uuid/xml`); los pagos que la llevan → el día en el Calendario (`?vista=dia&fecha=`); las decisiones vivas (quién, cuándo, motivo) con **Revocar** |
| 7 | **Accesibilidad** | Buscar por emisor, RFC, folio o UUID (también los 8 caracteres que dice el 409), sin acentos ni orden (`filtrarPorBusqueda`). La fila se abre con Enter. El XML a un clic. ⚠️ `tesoreria` y `finanzas_operativo` no tienen `FISCAL_CFDI_VER`: el visor les dice que no pueden verlo |
| 8 | **Ligas** | Viene del Calendario (el 409 nombra esta pantalla) · va al día del pago en el Calendario. Pendiente con nombre: el atajo «Decidir» en el renglón del Calendario (otra sesión tiene ese archivo abierto; `[PGP.229.2]`) |
| 9 | **¿Le toca?** | Sí, Finanzas › Egresos, junto a Pagos. Gastos y Compras (`[PGP.226]`/`[PGP.227]`) usarán la misma bandeja y la misma decisión |
| 10 | **Maqueta** | ver abajo |
| 11 | **Criterios** | `check:pantalla` sin falla nueva · `app-load-state` (cargando ≠ vacío ≠ error) · `app-freshness-pill` · cifras `tabular-nums` · 44 px al dedo · motivo obligatorio con el botón deshabilitado mientras no alcance 3 letras · el botón se deshabilita en el primer clic · tema oscuro sólo con tokens |
| 12 | **Lo que la pantalla no resuelve** | La factura sin CFDI ligado no aparece (D-NF6: el freno tampoco la detiene) · el XML para quien no tiene `FISCAL_CFDI_VER` · el atajo en el Calendario (paso 8) |

```
Facturas fuera de norma                                              hace 1 min  ↻
12 esperan decisión · 3 ya están en un pago · la más próxima sale el 28-nov
[ Por decidir 12 ] [ Decididas 41 ]                          [ emisor, RFC, folio o UUID ]

Emisor                          Folio     Fecha    Total        Pide decisión                 Pago
CFE SUMINISTRADOR …  CSS160…    A-1234   12-nov   $3,480.00    Régimen 606, no 612           28-nov · 261128-01-03  [Decidir]
GASOLINERA DEL VALLE …  GVZ…    B-55     03-nov   $1,250.00    Uso S01 (sin efectos)         —                      [Decidir]
```

## 9. `[PGP.226]` El freno en Gastos — construido el 2026-11-29

**Lo medido antes de construir (prod, sólo lectura, 2026-11-29).** Por Gastos casi no pasan facturas todavía: en toda su
historia sólo **2** solicitudes llevan factura (ninguna fuera de norma), la caja **nunca** guardó un `origen_uuid`, y el
libro de compras tiene 278 facturas sin una sola S01 ni otro régimen. De las **663** facturas de acreedores de gasto que
la bandeja del SAT puede ofrecer desde el corte del 1-oct, **4** estaban fuera de norma (**$246,670.55**: 1 S01 de
$118,039.28 y 3 de otro régimen); es un techo, porque incluye las que ya se registraron. Se construye igual porque la
solicitud (X-A-15) y la comprobación (X-A-10 con su póliza) **se escriben en Kepler**, y lo que se escribe allá no se
deshace desde aquí.

**La regla, una sola vez** (`libs/contracts`, `norma-fiscal-cfdi.contract.ts`): `frenoDelRegistro(cfdi, uso, hoy,
decisiones)` = `detieneElRegistro(normaFiscalDelCfdi(…))`. Detiene `solo_informativa` (cancelada, emitida, decidida «no
se usa») y `requiere_autorizacion` (S01 o régimen ≠ 612 sin decisión). **No** detiene lo que es sólo del pago: la PUE de
mes anterior (N1), lo que el SAT no ha verificado (D-NF5) ni el régimen que la factura no trae (`sin_medir`). Quien
registra no decide (la llave es de Contabilidad y Dirección): el texto dice «se decide en Finanzas › Facturas fuera de
norma». El lector compartido `libs/finance/src/lib/shared/norma-fiscal-del-registro.sql.ts` trae la factura (en las dos
cajas del UUID, por el índice) y las decisiones (`[PGP.224]`); `[PGP.227]` (Compras) usará el mismo.

| Punto | Qué hace ahora | Prueba contra Postgres real |
|---|---|---|
| **Solicitud** (`crear`, «Mandar a firma») | 400 antes de guardar el vale: «La factura … no sirve para el gasto: … (se decide en Finanzas › Facturas fuera de norma)». Si la norma no se pudo leer, también 400 (nunca pasa a ciegas) | `test-newdb-solicitud-gasto-suite.js`: S01 en MAYÚSCULAS como en prod → 400 y ningún vale; decidida «se usa» → el mismo payload pasa |
| **Comprobación X-A-10** (G.5) | Motivo nuevo `fuera_de_norma`, el primero dentro de la factura: no se escribe el gasto. Le toca a **Contabilidad** si espera decisión, a **la sucursal** si es cancelada o «no se usa». Se revisa al comprobar y no sólo al pedir (la factura se pudo cancelar después: hallazgo §7). Sin la norma leída, la factura no se da por leída (`sin_medir`) | `test-newdb-comprobacion-gasto-suite.js` tramo P: «Generar gasto» queda pendiente con el motivo y Kepler intacto; la cola dice `fuera_de_norma`/Contabilidad; decidida «se usa», el mismo clic escribe |
| **Bandeja del SAT** (S.13) | Cada factura trae `fuera_de_norma` (texto o `null`). Se **ve**, no se ofrece «Usar esta factura», el panel lo dice arriba, y la bandeja lo declara. Las decisiones se leen frescas en cada petición (la lectura pesada se guarda un minuto) | `test-newdb-facturas-sat-bandeja.js` tramo I: control en norma, S01, régimen 601, el acreedor sigue registrable; tras decidir, la siguiente petición ya cambia |
| **Caja** (`origen_uuid`) | **No se construyó: no hay camino vivo.** Ninguna pantalla manda `origen_uuid` (buscado en `apps/`) y prod tiene 0 en toda su historia. Deuda con nombre: si una pantalla empieza a mandarlo, el freno va en `cash-ledger.service.ts` con `leerFrenosDelRegistro`. El autorrelleno propone el último CFDI del RFC sin mirar rol ni estatus, pero sólo propone | — |

**La pantalla (skill `diseno` §0b, las cinco preguntas):** (1) *qué ve y en qué orden*: la misma bandeja; la fila fuera
de norma muestra, en el lugar del botón, por qué no se usa y dónde se decide. (2) *qué no ve*: no se esconde la factura
(lo informativo se ve), ni se agrega una pastilla: el texto ya ocupa el lugar de la acción. (3) *accesibilidad*: el
motivo es texto, no color; en el panel va primero, con su título. (4) *ligas*: el texto nombra la bandeja «Facturas fuera
de norma», donde se decide (el atajo directo queda con `[PGP.229.2]`). (5) *¿le toca?*: sí; el proveedor sigue siendo
de esta base (antes, si todas sus facturas quedaban fuera, se habría ido a «sin acreedor en Kepler»: lo cuida una prueba).

**Sin validación visual:** las cinco preguntas y las pruebas de la pantalla (`facturas-sat-bandeja`, `pedir-gasto`) no
sustituyen verla; está pendiente en los tres perfiles.

## 10. `[PGP.227]` El freno en Compras — construido el 2026-11-29

**Lo que no se pudo medir antes de construir.** Esa noche la base de prod no aceptó conexión (la API sí contestaba), así
que **cuántas facturas de Compras detiene hoy la norma quedó NO MEDIDO**. Lo que sí estaba medido: el expediente RE.35
ya exigía uso G01 y régimen 612 para que una entrada pasara sola (F2/F3, 100 % de las facturas ligadas de 2026 los
cumplía) y el libro de compras tenía 278 facturas sin una sola S01 ni otro régimen (§9). Es un freno **preventivo**: se
construye porque el libro y las pólizas **escriben en ContPAQi** (acreditan y deducen), y porque dos de las tres puertas
del lote de validación no miraban la factura en absoluto.

**Medido el 2026-11-30** (prod en sólo lectura, con los métodos REALES de lectura —`calcularLote` del expediente,
`getMes` y `listNoAsociados` del libro— dentro de una transacción `READ ONLY`; ninguna decisión registrada todavía en
Facturas fuera de norma). Importes = total del CFDI, **con impuestos**.

| Punto | Lo que hay hoy | Lo que el freno detiene |
|---|---|---|
| Expediente (validar) | 2,159 entradas por validar, 1,044 con su CFDI ligado por el expediente | **6** (5 con la factura cancelada ante el SAT, 1 S01), $486,298.56. De las **385 validadas desde el 1-oct** (279 con CFDI), **ninguna** estaba fuera de norma: el freno no habría cambiado nada de lo ya validado |
| Libro, TXT `libro` | jun–nov: 217 · 257 · 206 · 158 · 439 · 530 facturas entran | Antes entraban solas y ahora no: 4 · 5 · 3 · 1 · 3 · **7** ($5,251.02 · $8,343.50 · $118,013.84 · $7,471.72 · $42,279.75 · **$238,578.33**). Ninguna excluida ya por otro motivo ni marcada a mano. Lo ya entregado en TXT de 2026 (275 renglones) no trae ni una S01 ni otro régimen |
| Libro, `complemento` (no asociados) | jul–nov: 14 · 16 · 30 · 225 · 460 entran | 4 · 1 · 1 · 1 · **7** ($6,500.00 · $105,062.84 · $7,471.72 · $29,669.78 · **$238,578.33**). ⭐ **LC.21 en prod:** la tarjeta y el detalle coinciden en los 6 meses, al centavo |
| Pólizas a ContPAQi (dictamen) | `contpaqi.poliza_exports`: **0 filas en toda su historia** | 0 de 0: el carril no se usa todavía; el freno es preventivo |
| Materialidad y factura compartida | `fiscal.cfdi_assignments`: **0 filas** (no es RLS: con el tenant puesto también 0, y el catálogo dice 0 inserciones y nunca analizada) | 0 de 0 |

⚠️ **Dos tropiezos de la medición, para no repetirlos.** (1) La primera versión buscaba la factura de cada entrada en
`fiscal.cfdi_assignments` y dio **0**; el expediente no liga por esa tabla sino con `ligarCfdi` (UUID leído, folio,
RFC + importe), y por el método real salieron **1,044** ligas. Se mide el camino que toma el código, no una tabla que
parece la fuente. (2) Comparé la tarjeta contra `getMes(…, 'libro')` y parecía rota (nov 460 contra 530); la tarjeta
es del `complemento`, y contra ése cuadra al centavo.

**La regla, la misma de `[PGP.226]`:** `frenoDelRegistro(cfdi, 'compra', hoy, decisiones)` de `libs/contracts`, con el
lector compartido `norma-fiscal-del-registro.sql.ts` o, donde el CFDI ya se lee, `leerAutorizacionesNorma`.

| Punto | Qué hace ahora | Prueba |
|---|---|---|
| **Libro de compras** (`purchase-book.service.ts`) | `fuera_de_norma` por factura. No entra sola («fuera de la norma fiscal: … se decide en Finanzas › Facturas fuera de norma»); marcada a mano es **bloqueante** y `generar` la rechaza. La tarjeta del mes (`listNoAsociados`) descuenta las mismas: su SQL junta un superconjunto (S01 o régimen ≠ 612) y la regla decide en TS (§3.3), así la tarjeta y el detalle siguen diciendo lo mismo (LC.21). Sin la tabla de decisiones no se da nada por autorizado | `test-newdb-libro-compras-tramite.js` tramo `[1n]`: S01 y régimen 601 del proveedor con historial no entran solas, la tarjeta cuenta lo mismo que el detalle, marcada a mano bloquea, `generar` rechaza sin dejar archivo, decidida «se usa» entra |
| **Dictamen ContPAQi** (pólizas de egreso, `dictamen.ts`) | Hallazgo `cfdi_fuera_de_norma` que **bloquea**; `norma_no_medida` (revisar) si no se leyó. La cancelada y la emitida no se dicen dos veces (ya las frenaban `cfdi_cancelado` y `cfdi_de_otro_receptor`). ⛔ **La PUE de mes anterior NO frena la póliza:** el pago ya ocurrió y la póliza lo registra (la misma corrección que `[PGP.225]` al marcar pagado); la dice el aviso `pue_pagada_fuera` (`[PGP.158]`) | `dictamen.spec.ts` (59/59) y `test-newdb-contpaqi-candado-duplicado.js` tramo `[D]`: el lector REAL del contexto como `app_runtime`, la S01 bloquea, decidida «se usa» pasa, «no se usa» vuelve a bloquear |
| **Expediente RE.35** (`goods-receipt-proofs.service.ts`) | `validate`, `validateBulk` (las TRES puertas: «cuadra al peso» y «ajuste ligado» no miraban la factura) y `ligarFacturaCompartida` (RE.86) rechazan con el motivo y el UUID, **después** del alcance (a quien no le toca la sucursal no se le muestra su factura). La factura es la que liga el expediente (la que ve el panel). Sin CFDI ligado (remisión, o la factura que no llega) no se detiene (D-NF6); un CFDI ligado cuya norma no se pudo leer no pasa | `norma-fiscal-compras.it.spec.ts` (6/6): S01 a mano 400 y nada escrito, control G01 se valida, en lote la S01 se omite con su motivo aunque cuadre al peso, la compartida se rechaza, decidida «se usa» se valida |
| **Materialidad** (`libs/fiscal`, `confirm`, `confirmarPropuestas`) | La asignación CFDI ↔ operación prueba que la operación **existió** (defensa 69-B), no la deduce: su uso fiscal pasa por el expediente, el libro y la póliza. Aquí sólo se frena lo que ninguna decisión levanta: **cancelada** y **emitida**. Una S01 sí puede probar la operación. El lote devuelve `detenidas` y la pantalla dice por qué en vez de «ya no estaba pendiente» | `materialidad-norma.it.spec.ts` (5/5). El CI corría las `it.spec` de `libs/finance` y `libs/commercial`, **no las de `libs/fiscal`**: desde el 2026-11-30 el job de integración tiene una tercera raíz, `libs/fiscal`, en serie (esta y `materialidad-compartida`; en paralelo 1 de 5 corridas locales se venció en frío). Sin medir en el CI hasta el PR |

**De paso, en las suites (sin tocar su lógica):** `test-newdb-libro-compras-tramite.js` moría en el CI al crear el
servicio (`JWT_SECRET`, se le pone uno de prueba como en las suites de ALC y CGA.72) y en local se caía en `[1c]`
porque sembraba los CFDI sin `receptor_rfc` (`EstatusService` no consulta al SAT sin el receptor: «pidió 0»); ahora
corre entera: **68 ✓ · 2 ✗**, y esos dos (`[5] B3`, `[10]`) fallan igual sin este cambio (copia limpia de HEAD).
`test-newdb-contpaqi-candado-duplicado.js` moría en el CI con «Cannot find module …/kepler-payable-key» (su resolvedor
sólo conocía dos alias); ahora los lee del `tsconfig` como la del libro y corre entera: **21 ✓ · 0 ✗**.

**Mutantes: 15 de 15 en rojo.** Cada pieza se rompió a propósito y su prueba se puso roja: el libro (entra sola, `generar`
la postea, sin bloqueante, la tarjeta la sigue contando, sin decisiones), el dictamen (no la juzga, sólo la revisa, sin
la norma pasa en verde, el contexto no la lee), el expediente (a mano, el lote, la compartida, todo frena) y la
materialidad (confirmar, el lote). Con las suites sin mutar en su línea base después (68/2, 21/0, 6/6, 5/5): el rojo era
de la prueba, no del entorno.

**La pantalla (skill `diseno` §0b, las cinco preguntas).** *Movimientos no asociados:* (1) *qué ve y en qué orden*: la
misma lista; la fila fuera de norma dice «Fuera de norma fiscal» donde va su estado y «Excluida: …» con el porqué y
dónde se decide. (2) *qué no ve*: no se esconde (lo informativo se ve), no se agrega columna ni chip. (3)
*accesibilidad*: el motivo es texto, no color; cae en el grupo «Revisar», que ya existía. (4) *ligas*: el texto nombra
la bandeja «Facturas fuera de norma», donde se decide. (5) *¿le toca?*: sí: el libro es donde se acredita. El checkbox no
la deja marcar mientras espera decisión, pero sí desmarcar una que alguien marcó antes. *Materialidad:* sólo el aviso del
lote cambia (dice cuántas no se confirmaron y por qué). ⚠️ En la plantilla de la tabla del libro la fila llega como
`any` (`p-table` sin tipo): el tipado de plantillas no puede verificar ese campo; lo cubre el TS de la clase (prueba
negativa: TS2551 en rojo). **Sin validación visual** en los tres perfiles.

**Deuda con nombre:** la caja (`origen_uuid`, §9) sigue sin camino vivo. (La cifra de prod se midió el 2026-11-30, arriba
en esta misma sección; y las `it.spec` de `libs/fiscal` entran al CI el mismo día, en `ci.yml`, sin medir allá hasta el
PR.)

## 11. `[PGP.228]` Ventas: lo que no es venta sale de los testigos del ingreso — construido el 2026-11-30

**Dónde vive el «número de venta» que mira una emitida.** La Suite no registra ventas desde un CFDI: los dos lugares donde
una emitida se cuenta como ingreso son **testigos**, no registros:

| Testigo | Dónde se ve | Lo que hacía mal (medido en prod, sólo lectura) |
|---|---|---|
| `analytics.v_contpaqi_cierre_mensual` (CPA.0) | Contabilidad › Cierre: «contra un testigo de $X» de Ventas | Sumaba **todas** las emitidas de cualquier tipo. Desde el **27-oct** la carga trae la **nómina** (tipo N: 10,360 recibos de 2026, de $1.5 M a $2.1 M al mes) y la cobertura de 2026 bajó de ~0.90 a ~0.87 sin que nadie la tocara (el umbral se calibró el 10-oct, antes de esa carga). Además **sumaba** las notas de crédito (E), y entraban las 27 rentas en 606 ($977,740.00) y 2 canceladas ($19,699.67) |
| `analytics.v_cfdi_emitido_match` (IG.15) | El cuadre fiscal del ingreso, CFDI por CFDI | Las 27 rentas salían `fuera_de_kepler` (que dice «la plaza vendía en Wincaja»; no lo son) y las 2 canceladas `difiere_importe` |

**Lo construido.** Migración `20261130105129_pgp228_emitidas_fuera_de_la_venta.js` (dos `CREATE OR REPLACE VIEW`, sin
datos): el testigo de ventas es la **factura de venta** (tipo I, del 612, no cancelada) y el cruce deja fuera la cancelada
y la de otro régimen. La regla es la de `normaFiscalDelCfdi` con uso `venta`; una vista sólo puede decirla en SQL, así que
vive en UNA constante (`ES_VENTA`) y la suite la cruza fila por fila contra la regla TS (el régimen ausente pasa, la S01
global pasa, la cancelación en proceso pasa: igual que en TS). La etiqueta que ve la pantalla ahora dice qué suma y que va
**con impuestos** (la señal `401/403` es sin impuestos: la banda calibrada absorbe esa diferencia). El testigo de
**compras** no se toca: es otro número (regla 15).

⚠️ **Excepción declarada a §3.3** («nada de reescribir la regla en una vista»). Aquí no hay a quién darle el
superconjunto: el testigo es una SUMA que se materializa cada 15 min, y ningún código TS la recorre factura por factura
para decidir. Para que la regla no se separe sin que nadie lo vea, la excepción tiene tres resguardos: el filtro vive en
UNA constante (`ES_VENTA`, en la migración); la suite lo cruza **fila por fila** contra `normaFiscalDelCfdi(…, 'venta')`
con un caso por cada rama de la regla (que es más que la prueba de superconjunto que pide §3.3: exige igualdad); y un
mutante por cada rama de la regla se pone en rojo. Si la regla de venta cambia en TS, esa suite es la que lo dice.

**El antes y el después (prod, sólo lectura, 2026-11-30; la suite lo reproduce con su modo `[B]`).** Cobertura de Ventas:

| | 2025 (12 meses) | 2026 ene–nov |
|---|---|---|
| Antes | 0.8965 – 0.9170 | **0.8537 – 0.8998** |
| Después | 0.9111 – 0.9225 | **0.8979 – 0.9355** |

2026 vuelve a la banda de 2025: lo que la hundía era la nómina. El umbral (0.70 / 0.30 / 0.15) es un detector de ausencia:
**ningún mes cambia de estado**. Costo: la vista entera pasa de 662–924 ms a 972–1,096 ms porque el filtro lee tipo,
estatus y régimen, que el índice cubriente `ix_fiscal_cfdis_mes_rol` no trae (deja de ser Index Only Scan); la pantalla
lee la vista materializada, que se refresca cada 15 min. La prueba de CPA.0 que exigía «Index Only Scan» medía una
**copia** de la consulta vieja y habría seguido en verde: ahora mide la consulta real (el filtro sale de la migración) y
exige que use un índice y no recorra la tabla (verde en prod).

**El ajuste de abono (`INSOLUTO_SAT`).** Dos defectos en la misma consulta:
1. `<> 'Cancelado'` no podía excluir nada: el CHECK de `fiscal.cfdis.estatus_sat` sólo admite minúsculas. Ahora compara
   como la regla (empieza con «cancel»). Hoy cambia 0 cifras (ningún complemento de pago está marcado cancelado).
2. ⛔ **La consulta no corría nunca.** El `:?` de su expresión regular lo contaba knex como un parámetro más («Expected 3
   bindings, saw 4», GOTCHAS §71 otra vez); `medirInsolutoSat` lo atrapaba y devolvía `null`. Medido con el método real
   sobre 5 restos UD0801: **antes**, los 5 en `null` (0–3 ms, sin llegar a la base); **después**, 3 coinciden al centavo
   con Kepler ($0.02, $0.29, $0.36) y 2 siguen debiendo ante el SAT mucho más que el resto de Kepler ($3,116.38 contra
   $0.68 y $406.85 contra $0.50), que es justo lo que GP.R quería registrar. Cuesta ~0.5 s por factura (4–5 s la primera,
   en frío). En prod hay **0 ajustes registrados**: ninguno quedó con el `null` todavía. *Es código de `[GP.R.3]` (Edgar),
   encendido en Morelia Abastos: se le avisa.*

**Probado.** `test-newdb-pgp228-emitidas-fuera-de-venta.js` contra Postgres real (Docker local) dentro de una transacción
revertida, como `app_runtime`: **16 ✓ · 0 ✗** (cada caso de la norma; la vista suma exactamente lo que la regla llama
venta; el cruce publica exactamente esas; compras igual con los dos cuerpos; las negativas con el cuerpo de antes; el
insoluto por el método real y sus dos negativas). El `up()`/`down()` real corrido en local (up, down, up, down, up):
permisos y `security_invoker` intactos, la vista materializada se refresca. Las suites vecinas, antes y después con la
vista nueva: los mismos renglones (`contpaqi-cierre` 16 ✔ · 10 ✘ → 16 ✔ · 9 ✘, sólo porque se retiró el renglón del
Index Only Scan; sus rojos son ajenos: dan por hecho que septiembre no tiene póliza de compras); unitarias del ajuste
169/169; `check:mig-colisiones` limpio contra el ledger de prod; **mutantes 10/10 en rojo**.

**Las cinco preguntas** (la única pieza visible es la etiqueta del testigo): (1) qué ve: «contra un testigo de $X
(fiscal.cfdis: facturas de venta (con impuestos))»; (2) qué no: la nómina, las notas y las rentas ya no inflan el
testigo; (3) accesibilidad: la misma celda, la etiqueta explica el número; (4) ligas: ninguna nueva; (5) le toca: sí, el
cierre. **Validación visual (2026-11-30, §13):** la respuesta REAL del cierre con la etiqueta sustituida, en los tres
perfiles y oscuro; la primera versión (67 caracteres) ensanchaba la columna del testigo a 341 px en el celular y se acortó.

**Deuda con nombre:** el testigo de **compras** suma igual todas las recibidas (notas de crédito sumadas, canceladas
incluidas): mismo defecto, otro número, va aparte. *Medido en prod el 2026-11-30:* las notas (E) suman $1.0–6.2 M al mes
y las canceladas $0.1–4.0 M, ~10 % del testigo; la cobertura de compras (0.53–0.82 desde 2025) subiría unos 0.06 y el
umbral (0.40) no cambia ningún estado · recuperar el Index Only Scan = índice con tipo, estatus y régimen en
`INCLUDE` (`CREATE INDEX CONCURRENTLY` fuera de horario) · sólo el 3 % de las emitidas está verificado ante el SAT
(D-NF7): «sin canceladas» sólo saca las que se saben canceladas.

## 12. `[PGP.230]` El candado: `check:norma-fiscal` — construido el 2026-11-30

**Qué cierra.** Los frenos de §9–§11 tienen sus pruebas y sus mutantes, pero nada impedía que el siguiente camino que
use un CFDI vuelva a decidir por su cuenta si sirve, que es como llegó el `<> 'Cancelado'` del ajuste de abono (§11). La
compuerta `scripts/check-norma-fiscal.js` (`npm run check:norma-fiscal`, en el `pre-push` vía `scripts/compuertas.js`):

| Regla | Dónde | Qué hace |
|---|---|---|
| ⛔ **Valor imposible** | `libs`, `apps`, `database/migrations-newdb` | `estatus_sat` comparado contra un literal que el CHECK de la columna no admite (`vigente` · `cancelado` · `desconocido` · `en_proceso_cancelacion` · `rechazado`), o un `LIKE` que no alcanza a ninguno: **rojo siempre**, no se sella (`--sellar-deuda` se niega). Hoy: 0 |
| **Regla a mano** | `libs`, `apps/api` (el servidor; en pantalla comparar es pintar) | `estatus_sat`, `receptor_uso_cfdi`, `receptor_regimen`, `emisor_regimen` comparados contra un literal (SQL, TS y `.where` de knex), fuera del contrato y sus dos lectores. **Sellada por archivo**: 40 en 14 archivos al nacer (`check-norma-fiscal.deuda.json`). Una nueva frena: o se usa `normaFiscalDelCfdi` / `frenoDelRegistro` / `detieneElPago`, o es un candidato SQL de §3.3 y se re-sella con su prueba, a la vista en el diff |

**La prueba negativa (lo que pide el item).** `--self-test`: 18 casos y el `INSOLUTO_SAT` de antes del arreglo, 8 en rojo
a propósito. Destapó tres huecos del propio escáner antes de sellar (un `.andWhere(campo, '<>', valor)` tomaba el
operador por el valor; dos comparaciones en un renglón contaban una; un `IN (…)` sólo miraba el primero) y un falso
positivo en una pantalla (`estatus_sat: this.estatus() === 'all'` es la llave de un objeto). Y tres mutantes en el árbol
real —el incidente de vuelta, una S01 nueva a mano, un `LIKE 'Cancel%'` en una migración— salen rojos y **nombran su
archivo** (lo que el `pre-push` cruza con lo tuyo). El runner del push sigue 6/6. Medido: 937–1,227 ms.

⚠️ Es una heurística de texto: no sabe si una comparación sellada está bien (varias son legítimas: el escáner que escribe
el estatus, la emisión, el DIOT). Lo que garantiza es que una NUEVA no entra sin que alguien la mire.

## 13. La prueba visual de `[PGP.226]`–`[PGP.229]` — 2026-11-30

**Cómo.** API y vista compiladas de una copia limpia del `HEAD` local (con `[PGP.226]`–`[PGP.230]`), en puertos propios,
contra **prod en sólo lectura** (usuario de lectura, `DB_POOL_MAX=2`, crons apagados). Sesión iniciada a mano por
Francisco. Playwright con Chrome en **escritorio 1440×900, Fold 7 abierto 750×832 táctil, celular 390×844 táctil y
escritorio oscuro**; todo lo que no es GET a la API se bloqueó y se contó (sólo la telemetría de uso y el «preparar» del
mes del libro, que ya existían). Lo simulado se dice en cada fila.

| Pantalla | Qué se midió | Resultado |
|---|---|---|
| Movimientos no asociados, noviembre (`[PGP.227]`) | En «Revisar»: la etiqueta, la casilla, el motivo, sin desplazamiento lateral | 7 «Fuera de norma fiscal», 7 de 7 con la casilla deshabilitada y diciendo dónde se decide, en los 4 perfiles. Etiqueta 4.52:1 (claro) y 9.0:1 (oscuro). ⭐ **Defecto propio encontrado y arreglado:** el motivo era la regla entera y apilaba ~15 líneas por renglón en la columna angosta de Proveedor. Ahora va corto («fuera de la norma fiscal · régimen distinto de 612 · se decide en Finanzas › Facturas fuera de norma», con `NOMBRE_DE_LA_REGLA`) y la regla entera en el globo de la etiqueta, como «Importe ya posteado». La suite del libro lo exige (≤ 110 caracteres) y su negativa sale roja |
| Facturas fuera de norma (`[PGP.229]`) | La lista, el panel «Decidir», el botón que no se habilita sin decisión y motivo de 3 letras, 44 px al dedo | Todo verde en los 4 perfiles con las 167 facturas reales por decidir (confirma la prueba del 27-nov con datos de prod). No se guardó nada |
| Pedir gasto › bandeja del SAT (`[PGP.226]`) | Base CEDIS: la factura de HDI Seguros (régimen 606) | Se ve, **no ofrece «Usar esta factura»** y su panel dice primero «No sirve para un gasto (norma fiscal)», en los 4 perfiles. *Simulados sólo* `abiertas` y `disponibilidad`: la API local no escribe en Kepler y por eso no abre la solicitud; la bandeja y sus facturas son reales. El renglón con la regla entera mide 98–173 px; es la única factura del proveedor y se lee completa: se deja así |
| Cierre contable (`[PGP.228]`) | La etiqueta nueva del testigo de Ventas | Respuesta REAL del cierre con `testigo_fuente` sustituido por el de la migración (prod aún no la tiene). La primera etiqueta (67 caracteres) ensanchaba la columna a 341 px en el celular: se acortó a «fiscal.cfdis: facturas de venta (con impuestos)» (242 px; la vieja, 222). No se sale de su celda en ningún perfil |
| Materialidad (`[PGP.227]`) | El aviso del lote con `detenidas` | **NO MEDIDO**: prod no tiene asignaciones (0 filas) y confirmar escribe |

**Hallazgos de paso (no son de este anexo):**
- **Movimientos no asociados en el celular (390 px):** la cabecera del mes se encima con la lista de meses (los chips
  sobre la tarjeta del mes, el buscador sobre «Octubre») y el motivo de cada renglón queda debajo de la columna fija
  «Estado». Es del CSS de la pantalla; este anexo no lo tocó.
- **El cierre en el celular:** la columna del testigo queda a la derecha de una tabla que se desplaza de lado (también con
  la etiqueta vieja).
- **El libro:** con el mes «No se puede generar todavía», el botón «Generar TXT» se ve habilitado.

## 14. `[PGP.236]` El manual de capacitación — 2026-12-01

Pedido por Francisco: *«el manual de capacitación de este módulo, como lo hicimos con el otro»* (el del Calendario de
compras, `[PQ.3.20]`). Mismo patrón: un HTML en `apps/view/src/assets/manuales/facturas-fuera-de-norma.html`, el botón
«Manual» (`app-manual-link`) en el encabezado de la bandeja, que lo abre en otra pestaña, y un candado que lee los
rótulos de la pantalla y exige que el manual los enseñe.

**Para quién y en qué orden.** Casi todos se topan con una factura detenida; decidir es de pocos. Por eso dos partes:
**todos** (Tesorería, quien pide o comprueba gastos, quien revisa las facturas de las entradas, Contabilidad con el libro
y las pólizas) y **quien decide** (las llaves de D-NF2). Lo que enseña sale del código y de prod al 1-dic, no de este
plan:

- **Seis reglas**, con el texto exacto que da la Suite: cancelada, uso S01, régimen ≠ 612, PUE de un mes anterior (sólo
  la PUE, sólo al pagar y sólo 02/03), **la PPD de un ejercicio anterior** (N5, `[PGP.235]`: entró a `main` mientras se
  armaba este PR y el candado lo cazó solo: en una copia limpia de `origin/main` salió rojo pidiendo «PPD de un
  ejercicio anterior») y sin verificar; y lo que pasa solo (IMSS, las comisiones de BBVA, Banorte y Santander, los
  traslados, la PUE con tarjeta o efectivo).
- **Cuatro etiquetas**, como las pinta la bandeja (`VEREDICTO`): «Pide decisión», «No se paga», «Sin medir» (azul,
  severity info) y «Aviso». ⚠️ Un primer borrador las contaba como tres y pintaba «Sin verificar» como aviso: **al pagar
  es «Sin medir» y detiene la autorización** (`detieneElPago`); sólo al registrar es aviso. Se corrigió leyendo el
  contrato, no el plan.
- **Siete lugares** donde detiene, cada uno con su mensaje y su momento (programar ≠ autorizar; marcar pagado no
  revisa; la comprobación que pide decisión va a Contabilidad y la demás vuelve a la sucursal; el libro apaga la
  casilla; la póliza no la frena una PUE; la materialidad sólo la cancelada y la emitida).
- **Las preguntas guía para decidir** (D6) son una **propuesta**: el manual lo dice, y el criterio final es de
  Administración y Contabilidad.

**El candado** (`apps/view/src/app/modules/finanzas/facturas-fuera-de-norma-manual.spec.ts`) lee 54 rótulos: las
opciones y cifras (`label: '…', value:`), columnas, secciones del panel, datos de la factura, botones, campos y sus
textos de ayuda, avisos fijos, lista vacía, toasts, `VEREDICTO`, el nombre de cada regla que se decide, la pestaña de
Pagos, el «dónde se decide» del contrato, el aviso de la bandeja del SAT y la etiqueta del libro. Además exige que cada
celda de las tablas que se apilan lleve su `data-label`. Tres mutantes en rojo: el manual sin «Revocar esta decisión»,
la pantalla con «Archivadas» en lugar de «Decididas» (ésta pone rojos dos casos: la lectura y la comparación) y una
celda sin `data-label`.

⚠️ **Una trampa de entorno que parece del código:** con la unidad en minúscula (`c:\…`, la que hereda la terminal de VS
Code) el spec falla al resolver `@oxc-project/runtime/helpers/decorate` desde `manual-link.component.ts`, y el del
Calendario falla igual. Es lo que documenta `raizCanonica()` en `vitest.shared.ts`: el plugin de Angular no encuentra el
componente en su programa y Vite cae a su propio transformador. Con `cd /c/DEV && cd MegaDulces_Suite` (unidad `C:`)
pasa 6/6.

**Prueba visual del manual** (archivo estático; escritorio 1440×900, Fold 7 750×832 táctil, celular 390×844 táctil y
oscuro): 0 desbordes horizontales, 0 anclas rotas, 0 errores de consola, la autoevaluación califica y manda a repasar,
el avance sobrevive a recargar, objetivos táctiles ≥ 44 px. Encontró las tablas de explicación apretadas a 390 px (tres
columnas de texto): en el celular ahora se apilan como tarjetas, con el rótulo de cada columna en la celda.
**Sin validación visual:** el botón en la pantalla viva (es el mismo primitivo del Calendario, en el mismo tipo de
contenedor).

El manual reusa el CSS y el motor de avance del manual del Calendario (copiados al crearlo). **El HTML del repo es la
fuente y se edita ahí**; las celdas de sus tablas de explicación llevan `data-label` con el rótulo de su columna, que es
lo que las apila en el celular.

**Hallazgo de paso (de `[PGP.235]`, no de este item):** la PPD de un ejercicio anterior que se detiene **al registrar**
un gasto o una compra (pasado el 15-ene) y no está en ningún pago del Calendario **no entra a la bandeja**
(`SQL_CFDIS_DE_LA_BANDEJA` sólo la trae por un pago o por una decisión previa), pero su mensaje dice «se decide en
Finanzas › Facturas fuera de norma». Hoy no tiene dónde decidirse. El manual lo declara en «Lo que todavía no está».
Ya puede morder: una PPD de 2025 que se registre hoy pasó su ventana de recibir el 15-ene-2026. **NO MEDIDO** cuántos
gastos o compras se registran con una PPD de un ejercicio anterior.

