# Fase PGP — Anexo GP: el gasto aplicado que nadie pagó

> Anexo de [`FASE_PGP_PAGO_A_PROVEEDOR.md`](FASE_PGP_PAGO_A_PROVEEDOR.md). Método: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> **No es una fase nueva:** son items `[PGP.250]`–`[PGP.255]` en la fase PGP, ya abierta. Hermano del
> [anexo EF](FASE_PGP_ANEXO_EFECTIVO_POR_EL_CALENDARIO.md), que cubre las **compras de contado** (`X-A-20`); éste
> cubre los **gastos** (`X-A-10`), que allá son la etapa 3 (`[PGP.247]`).
> Repo público: cifras redondeadas, sin nombres de proveedor ni usuarios de Kepler.

## 0. El pedido

Edgar, 2026-12-04, mirando `/finanzas/caja-general`: **«¿por qué no salen en reposición estos gastos?»** — cinco
vales de caja chica de la 04 y la 05, cerrados en «Mis gastos» con *Gasto aplicado en Kepler*. Medido el mismo día:
no salen porque **no tienen pago**. Y después: **«¿por qué no se genera el `X-D-26`?»** → nadie lo genera; lo teclea
una persona en Kepler. Pidió las dos cosas: **publicar la cola** y **que la Suite escriba el pago**.

## 1. Lo medido (prod `pg-prod`, sólo lectura, 2026-12-04)

Fuentes: `analytics.expense_documents` (vista sobre `kepler_ods.kdm1`; **ya excluye los cancelados**, `c43 <> 'C'`),
`kepler_ods.kdxf` (qué documento salda qué), `analytics.bank_movement_legs` (la cuenta de tesorería del pago).
Universo: los `XA1001` **vivos** con fecha desde el 2026-09-01 — **8,611 gastos**.

### 1.1 Cómo se salda hoy un gasto

| Cómo cerró | Gastos | Importe |
|---|---:|---:|
| Pago contra una cuenta de **banco** | 5,923 | ≈ $59.8 M |
| Pago contra el **efectivo** de la sucursal (`0011`) | 1,963 | ≈ $21.7 M |
| Pagado, pero su pago no tiene renglón publicado en el libro | 345 | ≈ $9.7 M |
| **SIN PAGO** | **380** | **≈ $1.51 M** |

El saldador casi siempre es un `X-D-26` (8,325 de 8,586 renglones de `kdxf` desde el 1-sep); el resto son `25`, `55`
y `60`. **El 98.0 % de los pagos salda UN solo gasto** (7,677 de 7,837): el armador no necesita repartir.

### 1.2 La cola: 380 gastos vivos esperan su pago

| Edad del gasto | Gastos | Importe | de ellos, caja chica |
|---|---:|---:|---:|
| 0–3 días | 74 | ≈ $224 K | 20 |
| 4–7 días | 25 | ≈ $263 K | 3 |
| 8–15 días | 66 | ≈ $367 K | 7 |
| 16–30 días | 45 | ≈ $237 K | 3 |
| **más de 30 días** | **170** | **≈ $421 K** | 23 |

⭐ **La mitad de la cola (170 de 380) lleva más de un mes.** Un gasto de 1 día es normal; uno de 43 no lo mira nadie,
porque **no hay pantalla donde salga**: «Mis gastos» cierra el vale en *gasto aplicado* (`cicloCerrado`, `[GX.92]`) y
la **reposición de Caja General empieza en el pago** (`caja-reposicion.query.ts`: `clave_banco = '0011'`,
`bank_movement_legs`). Entre los dos hay un tramo sin dueño y sin instrumento.

Caso de Edgar, verificado documento por documento: 04 `0000139` $220, `0000140` $400, `0000141` $320, `0000142` $30
y 05 `0000126` $480, todos del 03-dic, acreedor «gastos generales caja chica», **cero filas en `kdxf`**. Caja chica
de esas dos sucursales desde el 1-oct: la 04 paga en **3.5 días en promedio** (máx. 16) y la 05 en **5.8** (máx. 13);
arrastran 7 y 5 gastos sin pagar, el más viejo de **43 días**.

### 1.3 Quién escribe hoy el `X-D-26`, y quién no

- Lo teclean **personas** en Kepler: `kdm1.c67` trae su usuario, con fecha y hora de captura (`c68`/`c69`). En caja
  chica de noviembre: un usuario de **Oficinas** captura el de 01–05, y usuarios de la **propia zona** en 06, 07 y 08.
- La Suite **sabe** escribir `X-D-26`: `KeplerPagoSinkAdapter` (`[PGP.106]`), con su póliza, su `kdxf`, su `kdxg` y
  su `kdc126`. Lo usan dos caminos: las comisiones de terminal (`[CB.62.4]`) y los pagos del Calendario.
- ⛔ **Nunca ha escrito uno contra el efectivo**: cero `X-D-26` con `c45 = '0011'` y usuario `SUITE` desde el 1-sep
  (lo mismo que midió el anexo EF: el Calendario jamás llevó un pago en efectivo).

### 1.4 Por qué este tramo es más simple que el anexo EF

El anexo EF tiene que **inventar la autorización** de una compra de contado: visita esperada, tope, firma al momento
(DEF2, DEF3, DEF10). Un gasto `X-A-10` **ya pasó por todo eso**: solicitud `XA1501` autorizada en Kepler, vale
firmado en `/finanzas/aprobacion-gastos`, comprobante revisado y gasto aplicado. Lo único que falta es **el pago de
un documento que ya existe, por un importe que ya está fijo**. Por eso puede construirse sin esperar a `[PGP.239]`–`[PGP.242]`.

## 2. Decisiones

| # | Decisión | Resolución |
|---|---|---|
| GP1 | ¿Qué entra a la cola? | **Todo `XA1001` vivo sin documento que lo salde**, lo pague el banco o el efectivo. Es la misma espera para quien la trabaja, y partirla esconde la mitad |
| GP2 | ¿Dónde se ve? | **Una sola pantalla**, `/finanzas/gastos-por-pagar`: la cola con su edad y, en el renglón que se puede, el botón que escribe el pago. La cola sin la acción es un reporte más |
| GP3 | ¿Qué escribe la Suite, y qué no? | **Sólo el gasto de caja chica pagado con el efectivo de su sucursal** (`c45 = '0011'`), uno por gasto (98 % de los pagos ya son así). El pago por banco sigue siendo del Calendario: ahí vive la autorización bancaria |
| GP4 | ¿Cuándo se enciende? | **Nace apagada, con dial por sucursal**, como `[CB.62.4]`. ⚠️ Hereda **DEF5 del anexo EF**: Contabilidad tiene que dar el OK al efectivo (LISR art. 27 fr. III: en efectivo, más de $2,000 no es deducible). Mientras tanto la cola sirve igual, tecleando el pago a mano |
| GP5 | ¿Contra qué día? | **El día del gasto**, no el de hoy: es el día en que el dinero salió del cajón. Alinea con DEF6 del anexo EF |
| GP6 | ¿Y si alguien ya lo tecleó? | El armador **lee Kepler antes de escribir** y, si el gasto ya tiene saldador, no escribe y lo dice. Fail-closed, como el resto del sink |

## 3. Las cinco preguntas de la interfaz (`diseno` §0b)

1. **Qué debe ver el usuario y en qué orden:** lo más viejo primero — gasto, sucursal, acreedor, importe **con
   impuestos**, **días esperando**, y de dónde viene (vale de la Suite o captura directa en Kepler).
2. **Qué NO debe ver:** nada de la mecánica de Kepler (`kdxf`, pólizas, series), ni los gastos ya pagados, ni los
   cancelados.
3. **Accesibilidad de la información:** la edad es el dato que ordena y tiene que leerse sin interpretar un color;
   el total de la cola se puede recorrer renglón por renglón (Cruce 1 de `auditoria-diseno`).
4. **¿Está ligada a otro proceso?** Sí: aguas arriba, el vale (`/finanzas/mis-gastos`) y la solicitud de Kepler;
   aguas abajo, la **reposición** de `/finanzas/caja-general`, que es donde el pago aparece cuando existe.
5. **¿Este proceso la debe ver?** Sí: Tesorería y Finanzas de sucursal, que son quienes capturan el pago hoy.

## 4. Items

| Item | Capa | Qué entrega | Cómo se verifica |
|---|---|---|---|
| `[PGP.250]` | C0 | **La cola medida**: `XA1001` vivos sin saldador, por edad, sucursal y origen; y la proporción efectivo/banco de lo que sí se pagó | **Medido el 2026-12-04 (§1)**: 380 sin pago ≈ $1.51 M, 170 de ellos con +30 días |
| `[PGP.251]` | C1 | El dominio de la cola: la edad, el umbral de «tarde» (la mediana de su propia sucursal) y si el renglón **es pagable por la Suite** (caja chica + efectivo) | Prueba de dominio con control negativo: un gasto ya saldado nunca es pagable; uno de banco no ofrece el botón |
| `[PGP.252]` | C2 | `GET /api/finance/gastos-por-pagar` — **derivado del ODS**, sin tabla nueva, con su frescura (`datos_al`) y su universo declarado | Contra prod en sólo lectura: el total de la respuesta cuadra con §1.2 al peso; < 500 ms |
| `[PGP.253]` | C3 | `/finanzas/gastos-por-pagar`: la cola, lo más viejo arriba, con su liga al vale y a la reposición | `diseno` + `check:pantalla` antes y después; prueba visual en los 3 perfiles |
| `[PGP.254]` | C2 | **El escritor**: `X-D-26` en efectivo (`c45 = '0011'`) de un gasto de caja chica, uno por gasto, con su póliza, `kdxf`, `kdxg` y `kdc126`, reusando `KeplerPagoSinkAdapter`. **Dial por sucursal, nace apagado** (GP4) | ⛔ Ensayo en `md` contra el Kepler vivo con **ROLLBACK** (regla 13); negativa: con el dial apagado, cero escrituras; gasto ya saldado → rechazado con motivo |
| `[PGP.255]` | C2 | El **canario**: una sucursal, un gasto real, escrito y verificado contra `kdxf` y contra la reposición de Caja General | El pago aparece solo en `/finanzas/caja-general` → Reposición, sin que nadie teclee nada |

### 4b. Lo construido el 2026-12-04 (`[PGP.250]`–`[PGP.254]`)

`[PGP.250]`–`[PGP.253]` quedaron **ejercidos contra prod en sólo lectura**: 3,705 gastos vivos en 90 días,
cola de **371 por $1,516,474.04**, respuesta en **392–422 ms** extremo a extremo (134 ms de servidor), y
`check:pantalla` en verde sin fallas nuevas.

`[PGP.254]`, el escritor, está **en código y probado sin base de datos**; falta su ensayo (`[PGP.255]`).
Lo que se decidió, con lo que lo sostiene:

| Decisión | Por qué |
|---|---|
| **No hay escritor nuevo**: reusa `KeplerPagoSinkAdapter` (`[PGP.106]`) | Las ocho escrituras del pago ya están probadas contra el Kepler vivo; un segundo escritor sería una segunda verdad |
| La póliza del pago en efectivo es **la misma** que la del pago por banco | Medido el 2026-12-04 en noviembre: cargo `201` + abono `102` en **557 de 557** documentos en efectivo y en 2,016 de 2,016 por banco. No había un asiento distinto que inventar |
| La cuenta `0011` se **lee** del `kdb1` de ese servidor, no se da por hecha | Está como CAJA GENERAL en los **9** servidores, y es la cuenta más usada del `X-D-26` (3,457 pagos en 120 días) |
| La fecha del pago es **la del gasto**, no la de hoy (GP5) | El dinero salió de la caja ese día; fecharlo hoy movería el saldo de un día en que no pasó nada |
| El veredicto `pagable` **no se re-deriva** en el escritor: lo da el motor de la cola | Dos implementaciones de la misma regla es como se enciende algo que estaba apagado |
| El dial `KEPLER_PAGO_EFECTIVO_SUCURSALES` vive **junto al otro interruptor** y lo leen los dos caminos | Mismo motivo: un permiso leído en dos lados se abre en uno solo |
| El adapter revisa el dial **otra vez**, donde escribe | Un permiso que se verifica en un solo lugar se salta con el próximo camino nuevo |
| No puede pagar dos veces | (a) antes de escribir pregunta a Kepler si ya hay un `X-D-26` de la Suite con la referencia `GASTO <folio>`; (b) ⭐ y aunque esa pregunta fallara, el armador rechaza aplicar más de lo que `kdxe.c20` debe HOY, y un gasto pagado debe cero |
| El botón aparece **sólo** donde `pagable = si` | Con el dial apagado ninguna fila lo trae. Un botón que siempre rechaza enseña a no creerle a la pantalla |

**Las pruebas, cada candado con su control negativo** (23 nuevas, todas verdes): el dial apagado no escribe y
el encendido sí (`pago-de-gasto.service.spec.ts`, `kepler-pago-sink.efectivo.spec.ts`); `KEPLER_PAGO_ESCRITURA`
apagado manda primero; un pago que no es en efectivo nunca mira ese dial; un «rechazado» que en realidad
escribió se resuelve preguntando de nuevo, y si no se puede confirmar se declara **incierto**, no «no se escribió».

### 4c. El ensayo contra el Kepler VIVO, con ROLLBACK (2026-12-04) — **verde**

Corrido desde `md` con `ops/prod/ensayo-pago-kepler` (el adaptador REAL, con `confirmar` cambiado por revisar
las temporales y deshacer). Sucursal **04**, gasto `X-A-10` real **GG004 / 0000138 / $151.60**, plantilla el
`X-D-26` 0000219 de esa caja:

| Qué se verificó | Resultado |
|---|---|
| La cuenta de tesorería | `kdm1.c45 = 0011` y `kdxe.c22 = 0011` — iguales, como en los 471 pagos medidos |
| El concepto | `c12 = 007`, el del último pago a ese acreedor (no se adivinó) |
| Quién capturó | `c67 = SUITE` |
| La factura | `kdxe.c20` baja de 151.60 a **0.00**: el gasto queda saldado |
| Las aplicaciones | un `kdxf` y un `kdm5` |
| La contabilidad | póliza E número 12 en `kdc22612`, **cargo 201 / abono 102 por 151.60**, con fecha **2026-12-03, la del gasto** |
| Los permisos | los **15** que pide escribir, todos en `true` |
| El control | **0 documentos** con la referencia `ENSAYO-PGP254` en Kepler después del ensayo |

**Y las dos negativas, el mismo día, contra la misma base:**

1. **El dial.** La misma corrida con el dial apagado: `rechazado`, «La escritura del pago en efectivo está
   apagada para la sucursal 04 (KEPLER_PAGO_EFECTIVO_SUCURSALES)». Control: 0 documentos.
2. ⭐ **No paga dos veces, probado por accidente y de la mejor manera.** El primer intento fue sobre el gasto
   0000142 de Edgar ($30). Kepler lo rechazó: «La factura 10-1-0000142 debe 0.00 y el pago le aplica 30.00»
   — alguien de la 04 lo había pagado a mano esa misma mañana (`X-D-26` 0000221). **El ODS iba atrás y el
   candado del saldo vivo lo cazó igual**, que es exactamente lo que se afirmaba de él.

⛔ **Lo que sigue NO medido:** ninguna escritura ha quedado (todo fue `ROLLBACK`), y el dial sigue vacío en
las nueve sucursales. El `[PGP.255]` —un pago real que llegue solo a la reposición de Caja General— espera
el dictamen de Contabilidad (GP4/DEF5).

⚠️ **Y un hallazgo del ensayo, para la cola:** el importe que la pantalla muestra sale del ODS, que puede ir
atrás; el que se aplica se lee de Kepler al escribir. Si no coinciden, el armador **rechaza** (nunca aplica de
más). Un gasto que desaparece de la cola al día siguiente no es un error: es que lo pagaron.

## 5. Lo que NO se midió

- **Por qué** un gasto lleva 43 días sin pago: si es olvido, si espera dinero, o si el acreedor no se paga nunca.
  La cola lo va a mostrar; la causa la dirá quien la trabaje.
- Los **345 gastos pagados cuyo pago no tiene renglón en el libro** (≈ $9.7 M): no son de este anexo, pero son un
  hueco del libro de bancos que conviene mirar aparte.
- Si los `X-D-26` de caja chica de 01–05, que captura Oficinas, responden a un **aviso** de la sucursal o a una
  revisión periódica. Cambia a quién le ahorra trabajo el escritor, no si funciona.

## 6. Lo que decide Edgar

1. **GP4 — encender el escritor** (hereda DEF5 del anexo EF): necesita el OK de Contabilidad por el límite de
   deducibilidad del efectivo. Hasta entonces se construye y queda apagado.
2. **Orden contra el anexo EF**: Francisco había puesto las compras de contado primero y los gastos después
   (DEF7). Este anexo invierte ese orden porque el gasto **ya trae su autorización** (§1.4). Queda dicho.
