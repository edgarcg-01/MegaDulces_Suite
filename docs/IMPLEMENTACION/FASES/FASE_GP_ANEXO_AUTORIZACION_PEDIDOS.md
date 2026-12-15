# Fase GP — Anexo EA: autorizar los pedidos de telemarketing en la Suite

> Anexo de [`FASE_GP_PLAN_IMPLEMENTACION.md`](FASE_GP_PLAN_IMPLEMENTACION.md).
>
> **El pedido, literal.** Edgar, 2026-11-19: *«a este plan le agreguemos el apartado de autorizar pedidos
> de tlmk, audítalo a profundidad»*, con una captura de Kepler › Finanzas › Crédito y cobranza › Operación
> CFDI › **Autorización de Pedidos**. Después, el mismo día: *«que si está dentro de su límite se autorice
> automáticamente (siempre avisando a Crédito y cobranza); darle valor de información a Crédito y cobranza
> en base a un análisis de pagos, históricos y todo valor que podamos obtener, para darle información a
> Crédito y cobranza de si subir el crédito y autorizar esa compra»*.
>
> **Cómo cambió.** El primer pedido era mover la autorización de Kepler a la Suite. El segundo la vuelve
> **automática dentro del límite** (D-A3, decidida por Edgar) y agrega una **ficha de crédito** para que
> Crédito y cobranza decida lo que la regla no puede: autorizar excedidos y subir límites.
>
> **Todas las cifras se midieron el 2026-11-19** en `pg-prod` (sid `7688376744939610156`, rol `edgar`,
> `transaction_read_only = on`), sobre `kepler_ods` y la cartera de la Fase CXC
> (`analytics.customer_receivables_current`), salvo que se diga otra cosa. Los pedidos cancelados
> (`c43 = 'C'`) quedan fuera. Lo que no se pudo medir dice **NO MEDIDO**.

---

## 0. En una pantalla

- **Qué es autorizar.** Es el paso `CREADO → AUTORIZADO` del pedido `U-D-40` (`kdm1.c11`). Los pedidos de
  telemarketing (`c27 = 'TELEMARK'`) nacen `CREADO`; los de sucursal nacen ya `AUTORIZADO`. Mientras un
  pedido no se autoriza, **GP no lo surte**: el pool de surtido (GP.2) lee sólo `AUTORIZADO`.
- **En Kepler, autorizar sólo escribe `kdm1.c11`** (ADR-117). Es la escritura más chica de la cadena.
- **Kepler no guarda quién autorizó ni a qué hora.**
- **Hoy casi todo se autoriza por encima del límite.** De los pedidos TELEMARK de 60 días (Padre
  Hidalgo, Canindo y Morelia Abastos), **70 % del importe ($24.7 M de $35.5 M)** salió con el saldo del
  cliente más el pedido arriba de su límite de Kepler. Con los límites de hoy, la regla automática
  autorizaría sola **1 de cada 5 pedidos**.
- **Por eso el valor está en la ficha de crédito**, no sólo en el automático: **37 clientes que pagan
  bien** concentran 374 de los pedidos excedidos ($5.66 M). Si Crédito y cobranza les ajusta el límite,
  el automático sube de 20 % a cerca de 33 % de los pedidos.
- **La captura de Kepler era Zamora Centro, no telemarketing:** 782 pedidos de la ruta vecinal que
  nunca se autorizaron (§2.2).

| | HOY (2026-11-19) | META propuesta |
|---|---|---|
| Pedidos TELEMARK que se autorizarían solos con los límites de hoy | **19.8 %** (545 de 2,746 en 60 días, simulado) | **≥ 33 %** después de que Crédito y cobranza revise los límites de los 37 buenos pagadores |
| Autorizaciones con quién, cuándo y con qué saldo | **0 %**: Kepler no lo guarda | **100 %**, automáticas y manuales |
| Tiempo de `CREADO` a `AUTORIZADO` | **NO MEDIDO**: Kepler no guarda la hora | automáticas en segundos; manuales con mediana bajo 30 min en horario hábil |
| Pedidos TELEMARK `CREADO` de más de 7 días (sin Zamora Centro) | 17 | 0 de más de 1 día hábil |
| Pedidos muertos de Zamora Centro en la lista | 782 ($1.37 M) | 0 (D-A4, lo hace una persona en Kepler) |

**Esfuerzo: L** (era M; el automático y la ficha lo suben). **Dinero en juego: $3.1 M de cartera
vencida a más de 45 días** en las tres sucursales de telemarketing (§4).

---

## 1. La pantalla de Kepler, columna por columna

Anclado a la captura de Edgar (Zamora Centro, `05`) contra el ODS:

| En la pantalla | De dónde sale | Verificado |
|---|---|---|
| Pedido | `kdm1.c6` del `U-D-40` con `c11 = 'CREADO'` | ✅ los folios `0000047`, `0000066`, `0000086` y `0000173` de la 05 son `TELEMARK` `CREADO`, mismos clientes e importes |
| Cliente · Nombre | `kdm1.c10` · `kdm1.c32` | ✅ `00031` JORGE RODRIGUEZ RAMOS |
| Monto Pedido | `kdm1.c16` | ✅ 6,563.14 · 5,507.43 · 4,381.30 |
| Monto Crédito | **`kdud.c15`** (límite del cliente en esa sucursal); el plazo es `kdud.c16`. Ya lo expone `analytics.v_cliente_credito` | ✅ 10,000.00 para el `00031` |
| Monto por Cobrar | **Σ cargos del cliente en `kdue` SIN los tickets de contado (tipo 10) − Σ todos sus abonos**, crudo (GP.A.0b, 2026-11-20) | ✅ **9 de 9 al centavo**, incluido el `00007` en −7,610.28 |
| Crédito Disponible | Monto Crédito − Monto por Cobrar | ✅ |

**Decodificado el 2026-11-20 (GP.A.0b).** Por tipo de cargo, el `00031` es `56,133.70` (tipo 5) + `1,189.74`
(tipo 8) − `621.17` de abonos = `56,702.27`, lo que dice la pantalla; los otros 8 cuadran igual. Lo que lo
aleja de lo que el cliente debe son las **facturas de ticket** (`U-D-5` «Fac», serie `UD0501`): cada una apunta
a su ticket `U-D-10` por `c37/c38/c39`, con el mismo importe, y el ticket ya está cerrado (`c43 = 'F'`). Kepler
deja fuera el ticket y cuenta la factura, y como a la factura nadie le aplicó el abono, la sigue contando por
cobrar. La cartera de la Suite no cuenta el tipo 5, por eso da `568.57`. En la red hay facturas de ticket sin
abono en 4 sucursales (La Piedad Abastos, 8 Esquinas, Yurécuaro y Zamora Centro), unos $2.2 M.

**En telemarketing la diferencia casi no pesa:** en 60 días (2,975 pedidos TELEMARK, 445 clientes) sólo 22
clientes tienen los dos números distintos (18 por facturas de ticket), y la condición del límite da **el mismo
veredicto en los 2,975** con la fórmula de Kepler que con el saldo de la Suite. La diferencia grande es de la ruta
vecinal de Zamora Centro.

**Por eso la regla usa la fórmula de Kepler** (misma fórmula, mismos resultados): Crédito y cobranza ve en la
Suite el mismo número que ve en Kepler, y la ficha le explica qué parte son facturas de ticket sin abono. Lo
único que la Suite agrega encima son los otros pedidos abiertos del cliente, rotulado como suyo.

Lo que se creía antes del decode (se conserva como historia): para los 9 clientes de la captura,

| Cliente | Kepler dice | Saldo real (cartera CXC) | Σ`kdue` sin aplicar FIFO | Pedidos `CREADO` del cliente |
|---|---:|---:|---:|---:|
| `00031` | 56,702.27 | 568.57 | 111,626.73 | 59,922.47 |
| `00029` | 39,366.89 | 909.01 | 79,075.52 | 41,182.67 |
| `00032` | 39,038.47 | 3,560.27 | 74,516.65 | 45,652.34 |
| `00038` | 32,581.41 | −2,801.52 | 64,841.58 | 35,182.18 |

~~Lo que Kepler muestra queda cerca de la suma de los pedidos sin autorizar; hipótesis: Kepler cuenta los
pedidos abiertos como «por cobrar».~~ **Refutada por el decode:** Kepler no suma pedidos; la cercanía era
casualidad de que esos clientes tienen tantas facturas de ticket como pedidos muertos.

Lo que la lista de Kepler **no** muestra: lo vencido, la antigüedad del pedido, quién lo capturó, cómo
paga el cliente, ni si está bloqueado. El bloqueo vive en el **nombre** («NO TOCAR …» en `kdud.c3`):
15 de los 125 clientes de la lista de la 05.

---

## 2. Lo medido

### 2.1 Telemarketing, 60 días (20-sep a 19-nov)

| Sucursal | Pedidos | Importe | Embarcados | `CREADO` hoy | `CREADO` de más de 7 días |
|---|---:|---:|---:|---:|---:|
| Padre Hidalgo (`01`) | 1,082 | $12.08 M | 1,066 | 8 | 4 |
| Canindo (`06`) | 905 | $10.58 M | 847 | 9 | 6 |
| Morelia Abastos (`08`) | 755 | $12.77 M | 707 | 7 | 4 |
| La Piedad Abastos (`02`) · 8 Esquinas (`03`) | — | — | — | 3 (de abril y junio) | 3 |

- Unos **46 pedidos por día calendario** pasan por la autorización.
- **Pedidos que manda la Suite** (COT.7), 30 días: 20; 11 autorizados y 9 esperando.

### 2.2 Zamora Centro (`05`): la lista de la captura

- **782 pedidos `CREADO`, $1,370,979**, del 25-mar al 30-oct, todos de más de 7 días. **603** los capturó
  la **Ruta Vecinal Zamora Centro** (vendedor `3V001`). 125 clientes.
- **Ninguno se facturó** por el camino de telemarketing: 0 de 782 tienen factura `U-D-8` al mismo cliente
  en ±3 días con el mismo importe (control con importe desplazado: también 0).
- Los clientes cambiaron de clave el 22-may (`00007` «NO TOCAR ANTONIO VILLA», límite 10,000 → `30007`
  «ANTONIO VILLA», límite 0). Desde el 1-oct la venta de la 05 se registra como `U-A-5` (277 documentos,
  $2.02 M) y el último pedido `CREADO` es del 30-oct.
- **NO MEDIDO** si la mercancía salió con esos pedidos (68 embarques `U-D-41` en el periodo, $353 mil) ni
  cómo se cobró. Es una pregunta para Finanzas, no una conclusión.

### 2.3 La regla automática, simulada sobre los 2,746 pedidos TELEMARK de 60 días

Regla: el cliente tiene límite, y **su saldo al día anterior al pedido + el pedido** no pasa el límite.
El saldo «al día anterior» se calculó con la cartera CXC (Σ de cargos y abonos con fecha anterior al
pedido), no con el saldo de hoy.

| Sucursal | Pedidos | Sin límite en Kepler | Dentro | Excedido | % dentro | Importe dentro |
|---|---:|---:|---:|---:|---:|---:|
| Padre Hidalgo | 1,085 | 342 | 341 | 402 | 31.4 % | $3.95 M |
| Canindo | 906 | 112 | 121 | 673 | 13.4 % | $0.95 M |
| Morelia Abastos | 755 | 270 | 83 | 402 | 11.0 % | $0.71 M |
| **Total** | **2,746** | **724** | **545** | **1,477** | **19.8 %** | **$5.61 M de $35.51 M** |

**Control:** con el límite a la mitad, «dentro» baja de 545 a 185. La regla responde al límite.

⚠️ La simulación **no** suma los otros pedidos abiertos del cliente (la regla real sí, GP.A.1), así que
el 19.8 % es un **techo**. Tampoco revisa lo vencido a la fecha del pedido: eso sólo se puede ver con la
cartera de hoy.

**Los 1,477 excedidos, por qué:**

| Grupo | Pedidos | Importe | Qué significa |
|---|---:|---:|---|
| Clientes con algo vencido de más de 45 días (hoy) | 721 | $10.91 M | Riesgo: se les sigue vendiendo con deuda vieja |
| **Buenos pagadores**: 5 o más facturas pagadas, mediana de pago hasta el plazo + 10 días, nada vencido de más de 45 días | **374** (37 clientes) | **$5.66 M** | Candidatos a subir el límite |
| Sin historial suficiente (menos de 5 facturas pagadas) | 306 | NO MEDIDO | La ficha lo dice; decide Crédito y cobranza |
| Resto | 76 | — | — |

Además, **218 pedidos** son de clientes **sin límite** en Kepler que pagan en 25 días o menos: son
candidatos a que se les **asigne** un límite.

⚠️ «Vencido» depende del plazo de Kepler (`kdud.c16`), y **71 clientes con pedido tienen plazo 0** (31 en Padre Hidalgo, 16 en Canindo, 24 en Morelia Abastos): con
plazo 0, una factura vence el día que se emite. Por eso «vencido» se mide con **gracia** (§3.1), no al día.

### 2.4 Cómo pagan los clientes de telemarketing (cartera CXC)

| Sucursal | Clientes con pedido | Con historial de pago | Facturas pagadas por cliente (mediana) | Días que tardan en pagar (mediana) | Pagan a tiempo en 9 de cada 10 facturas |
|---|---:|---:|---:|---:|---:|
| Padre Hidalgo | 136 | 117 | 7 | 19 | 15 |
| Canindo | 102 | 95 | 6 | 23 | 9 |
| Morelia Abastos | 134 | 101 | 3 | 20 | 17 |

- El plazo pactado más común es **15 días**; la gente paga en **19 a 23**. «A tiempo» = hasta el plazo + 3.
- ⚠️ **El historial es corto**: la cartera de Kepler empieza cuando cada sucursal pasó a Kepler propio
  (Padre Hidalgo 27-jun, Canindo 15-ago, Morelia Abastos 14-sep). Lo anterior vive en Wincaja con otras
  claves de cliente y **no se liga hoy** (NO MEDIDO).

### 2.5 Lo que la Suite ya tiene (no se reinventa, ADR-056)

| Pieza | Dónde | Sirve para |
|---|---|---|
| El pedido TELEMARK escrito en Kepler en `CREADO` | `kepler-pedido-tlmk-sink.adapter.ts` (COT.7, ADR-092) | El origen |
| Tope diario del carril | `kepler_push_switch.tope_dia` | El freno del automático |
| Límite y plazo | `analytics.v_cliente_credito` (`kdud.c15`/`c16`) | La regla |
| Saldo, vencido, días de pago por factura | `analytics.customer_receivables_current` (`saldo_ajustado`, `dias_pago`, `vencimiento`) + cartera por evento (CXC.45, en prod desde el 18-nov) | La regla y la ficha |
| Fotos diarias de la cartera | `analytics.customer_receivable_snapshots` | La tendencia en la ficha |
| Depósitos y comprobantes del cliente | Fase CC y depósitos del cliente (en prod desde el 18-nov) | La ficha: «último pago, cuándo y cuánto» |
| El seguimiento de la cotización | `quote-tracking` (GP.9.1, GP.10.1b) | Avisar al telemarketer |
| La consola maestra | E1 (el Tablero) | La bandeja «Por autorizar» como vista, no otra pantalla |
| El crédito firmado en el alta | Fase ALC (rol `credito_cobranza`; la Suite **no escribe** `kdud`, D1-b) | Quién decide el crédito; el límite se cambia en Kepler |
| La campana de avisos | `notifications-bell` | El aviso a Crédito y cobranza |
| La escritura en sitio de un `U-D-40` | ADR-117 + PQ.110 (`kepler-oc-cancelacion.ts`) | El patrón de escritura |

⛔ **COT.7 decidió lo contrario** ([`FASE_COT7`](FASE_COT7_PEDIDO_TLMK_A_KEPLER.md), D1): *«la autorización
(crédito) sigue siendo de Kepler»*. Este anexo la revierte (D-A1).

---

## 3. Diseño

### 3.1 La regla automática (D-A3, decidida por Edgar el 2026-11-19)

Un pedido TELEMARK se autoriza **solo** si se cumplen **todas**:

1. El cliente **tiene límite** (`kdud.c15 > 0`). Sin límite no hay automático: va a la bandeja.
2. **Monto por Cobrar con la fórmula de Kepler** (GP.A.0b; negativo cuenta a favor, como en Kepler) **+ otros
   pedidos abiertos** del cliente sin facturar (agregado de la Suite) **+ este pedido ≤ límite**.
3. **Nada vencido** de más de **plazo + gracia** días. La gracia es un parámetro que fija Crédito y cobranza
   (propuesta: 15 días; ver D-A6). **Los restos de centavos no cuentan**: una factura que ya tuvo cobro y
   debe hasta $1 cuenta como pagada (`esRestoDeFactura` de `libs/contracts`, ya hecha y probada en
   `[GP.R.1]`; [anexo RC](FASE_GP_ANEXO_RESTOS_DE_COBRO.md)). Medido el 2026-11-20: **17 clientes tienen vencido
   SÓLO por centavos**; sin esta excepción, la regla los mandaría a la bandeja sin deber nada.
4. El cliente **no está bloqueado**: su nombre en el `kdud` **de la sucursal del pedido** no empieza con
   «NO TOCAR» (GP.A.0c, medido: Kepler no tiene campo de bloqueo; 145 de los 235 marcados conservan límite).
5. **Los datos están frescos**: la cartera y el pedido se leyeron hace menos de N minutos. Si la lectura
   está atrasada **no se autoriza solo**: va a la bandeja con «no pude verificar el saldo» (ADR-056: lo
   que no se pudo medir no se da por bueno).
6. El **interruptor de la sucursal** está prendido y no se pasó el **tope del día** (`kepler_push_switch`).
7. **El pedido no es viejo.** Edgar, 2026-11-19: *«evitarlos si ya tienen mucho tiempo»*. Un pedido con
   más de N días sin movimiento (parámetro; propuesta 30) **no se autoriza ni solo ni en la bandeja del
   día**: se lista aparte, con su cifra, para que alguien decida si sigue vivo. Así quedan fuera los 782 de
   Zamora Centro sin que la Suite cancele nada.

8. **No es de la ruta vecinal** (D-A13, Edgar, 2026-11-20): un pedido capturado por un vendedor `3V…` (`kdm1.c12`) va
   aparte aunque diga TELEMARK.

**CONTADO** (D-A12, Edgar, 2026-11-20): a la cuenta de venta de contado no le aplican las condiciones de crédito (1, 2 y
3); las demás sí. No pasa por Crédito y cobranza.

**SALDO A FAVOR QUE CUBRE EL PEDIDO** (D-A15, Edgar, 2026-12-04: *«los clientes de telemarketing que tengan saldo a
favor, sus pedidos se autoricen en automático»*): cuando el «por cobrar» de Kepler es negativo y, sumados sus otros
pedidos abiertos y éste, el total **queda en cero o a favor**, el pedido **no usa crédito** y la condición 1 no le
aplica: no se le pide límite. La 2 pasa sola (lo comprometido es ≤ 0) y las demás —vencido, bloqueado, frescura,
carril, viejo, vecinal— siguen aplicando igual.

⛔ **No basta con que el saldo sea negativo, y por eso la regla mide si CUBRE.** Medido en prod el 2026-12-04 sobre
los 2,904 pedidos TELEMARK de 60 días (sin ruta vecinal ni CONTADO), con el saldo **reconstruido a la fecha de cada
pedido** (`kdue.c7 <= fecha del pedido`): **19 pedidos de 13 clientes** traían el «por cobrar» en negativo, y **7 de
esos 13 lo tenían en centavos** (−$0.01, −$0.08, −$0.22, −$0.49) con pedidos de hasta $52,041.15. Autorizar por
«tiene saldo a favor» sería autorizar $52 mil por ocho centavos. Con la regla de cubrir: **2 de 2,904 pedidos**
(0.07 %), los dos del mismo cliente, con $41,332.57 a favor.

Medido el 2026-11-20 con las dos decisiones: **la bandeja baja de 64 pedidos a 8**; aparte, 789 (605 de la ruta
vecinal); de contado, 6.

**Quién decide lo que no pasa la regla** (D-A2, Edgar, 2026-11-19): **Crédito y cobranza** (rol
`credito_cobranza`). Lo que Crédito y cobranza **no autoriza sube a Dirección General** (rol `direccion`),
con el motivo de Crédito y cobranza y la misma ficha. Crédito y cobranza **puede regresar un pedido
autorizado solo** mientras siga `AUTORIZADO` (D-A7).

**Siempre se avisa a Crédito y cobranza** (pedido de Edgar): cada autorización automática aparece en su
bandeja como «autorizado solo», con los números que vio la regla. **Edgar, 2026-11-20: una notificación por
cada pedido autorizado solo** (no agrupada, como proponía este anexo): cliente, importe, sucursal y la liga al
pedido, para que Crédito y cobranza lo pueda regresar mientras no se surta (D-A7). Con los límites de hoy son
unos 9 al día (simulado sobre 60 días).

**Qué pasaría solo hoy** (simulación del 2026-11-20 con la regla real, el interruptor encendido en todas las
sucursales y datos frescos): **6 pedidos, los 6 de CONTADO**; ningún cliente con crédito. Los 9 que esperan son de
clientes sin límite o pasados del límite con vencido viejo: lo que sigue en CREADO es lo que nadie autorizó, el
residuo difícil. **Al soltar lo construido no se autoriza nada**: falta GP.A.2 (escribir), GP.A.3 (el disparo), el
permiso en Kepler y encender el interruptor.

Lo que **no** cumple la regla va a la bandeja, con la condición que falló dicha en una frase: «excede
$4,200 su límite», «tiene $12,300 vencidos desde hace 62 días», «sin límite en Kepler».

### 3.2 La ficha de crédito (el valor para Crédito y cobranza)

Se abre desde cada pedido de la bandeja. Contesta dos preguntas: **¿autorizo esta compra?** y **¿le subo el
crédito?** Cada cifra lleva su fuente y su fecha; lo que no existe se dice.

| Bloque | Qué muestra | Fuente | Disponible hoy |
|---|---|---|---|
| **Este pedido** | importe, cuánto excede, quién lo capturó, desde cuándo espera | `kdm1` | ✅ |
| **Límite y plazo** | límite, plazo, desde cuándo (si ALC lo registró) | `v_cliente_credito`, ALC | ✅ (la fecha del límite sólo para altas de ALC) |
| **Lo que debe** | saldo vivo, vencido por antigüedad (al día, 1–30, 31–60, 61–90, más de 90), factura más vieja | cartera CXC | ✅ |
| **Pedidos abiertos** | pedidos sin facturar y su importe; los de más de 30 días sin movimiento, aparte | `kdm1` | ✅ |
| **Cómo paga** | facturas pagadas, mediana de días de pago contra su plazo, peor atraso, cuántas pagó a tiempo, último pago (fecha y monto) | cartera CXC (`dias_pago`), depósitos del cliente | ✅ desde el cambio de cada sucursal a Kepler (§2.4) |
| **Cómo compra** | compra por mes (6 meses), ticket promedio, frecuencia, tendencia | facturas `U-D-8` y pedidos | ✅ |
| **Devoluciones y notas de crédito** | % de lo facturado que regresó | cartera CXC (`Nota Créd/Dev`) | ✅ por medir su cobertura (GP.A.6) |
| **Cuántas veces excedió** | pedidos que pasaron el límite en 90 días y cómo terminaron (pagados o no) | `kdm1` + cartera | ✅ |
| **Antes de Kepler** | historia en Wincaja | `wincaja.*` | ❌ **NO MEDIDO**: las claves no ligan |
| **Sugerencia de límite** | ver §3.3 | — | ✅ cálculo nuevo, propuesta |

### 3.3 La sugerencia de límite

La Suite **sugiere**; Crédito y cobranza **decide**, y el cambio **se hace en Kepler** (la Suite no escribe
`kdud`, Fase ALC D1-b). Se registra si se aceptó, para medir después si la sugerencia sirve.

**Candidato a subir** (propuesta para validar con Crédito y cobranza, no una fórmula impuesta):
- 5 o más facturas pagadas;
- mediana de pago hasta el plazo + 10 días;
- nada vencido de más de 45 días;
- excedió su límite 3 o más veces en 90 días.

**Límite sugerido:** el saldo más alto que tuvo el cliente en 90 días (saldo + pedido), redondeado hacia
arriba a miles. Se muestra junto con lo que pasó en esos 90 días, para que se vea de dónde salió.

**Hoy cumplen la condición 37 clientes** (374 pedidos excedidos, $5.66 M). Los 218 pedidos de clientes sin
límite que pagan en 25 días o menos son candidatos a que se les **asigne** límite.

⚠️ **El reverso también va:** un cliente con algo vencido de más de 45 días y que sigue comprando (721
pedidos, $10.91 M en 60 días) aparece como **«revisar»**, aunque no pida aumento.

### 3.4 El aviso para renovar o subir el crédito

Edgar, 2026-11-19: *«se avisa a Crédito y cobranza para renovar su crédito o sugerir un aumento en base a
nuestro análisis»*.

- **Cuándo se avisa: por evento, no por calendario** (sin cron): cuando entra un pedido del cliente y se
  cumple una de estas:
  - **Candidato a subir** (§3.3): «Le sugerimos subir el límite de $10,000 a $18,000» con los números que lo
    justifican.
  - **Crédito por renovar**: su última revisión tiene más de M meses (parámetro; propuesta 12) **o nunca se
    revisó en la Suite**. ⚠️ Kepler no guarda desde cuándo tiene el cliente su límite; la fecha sólo existe
    para las altas de ALC. Para los demás, la primera revisión en la Suite es la que empieza a contar.
  - **Revisar a la baja**: vencido de más de 45 días y sigue comprando.
- **Un aviso por cliente** hasta que Crédito y cobranza lo atiende (aceptar, descartar con motivo o
  posponer), no uno por pedido.
- Atenderlo **queda registrado como la revisión del crédito** (quién, cuándo, qué decidió y con qué
  números). Si se acepta un cambio, la Suite recuerda hacerlo en Kepler y, al leer el `kdud.c15` nuevo,
  lo marca como aplicado.

### 3.5 El análisis externo («si es posible un análisis foráneo»)

Medido el 2026-11-19 sobre los **366 clientes** con pedido TELEMARK en 60 días:

| Fuente externa | Qué daría | Medido | Veredicto |
|---|---|---|---|
| **Listas del SAT** (EFOS 69-B y artículo 69), **ya en la Suite** en `fiscal.sat_list_rfcs` (al día: 19-nov), hoy sólo se cruzan contra proveedores | Si el cliente es una empresa fantasma o tiene créditos fiscales firmes o no localizado | **Sólo 73 de 366 clientes (20 %) tienen RFC propio**; 287 tienen el genérico `XAXX010101000`. **0 de los 73 aparecen en las listas** | ✅ **Se hace** (gratis, ya existe). ⚠️ Excluir el RFC genérico: el SAT lo publica en la lista 69 como «FIRMES», y un cruce sin excluirlo marca a los 287 |
| **Constancia de situación fiscal** | RFC, régimen y domicilio fiscal verificados | La captura ya existe para altas nuevas (Fase ALC) | ✅ Para clientes nuevos; para los viejos sólo si se pide la constancia al renovar |
| **Buró de Crédito / Círculo de Crédito** | Historial de pago con otros proveedores y bancos, score | **NO MEDIDO**: necesita contrato con el proveedor, costo por consulta y **autorización firmada del cliente** (la ley la exige). Para personas físicas sin RFC se consulta con nombre, domicilio y CURP | ⬜ **Decisión de Edgar (D-A8)**: es dinero y un contrato. Si sí, la firma de autorización se pide en el alta (ALC) y en la renovación |

⭐ **Lo que más ayudaría es lo de casa:** el 78 % de los clientes no tiene RFC propio, así que ninguna
fuente externa por RFC los ve. Pedir RFC y constancia al renovar el crédito (§3.4) mejora a la vez el
análisis externo, la facturación y el alta en ALC.

#### ¿Ya tenemos los RFC? (Edgar, 2026-11-19: *«ya tenemos los RFC, sólo es asignarlos; ya tenemos las pólizas de ContPAQi»*)

Medido sobre los 287 clientes de telemarketing con RFC genérico o vacío en Kepler:

| Fuente | Qué se encontró | Cuántos de los 287 |
|---|---|---:|
| **CFDI emitidos** (`analytics.v_cfdi_emitido_match`, que liga cada CFDI a su documento y cliente de Kepler) | 282 sí tienen facturas timbradas, **pero a `XAXX010101000` (público en general)**: el CFDI no trae su RFC | **2** con RFC propio |
| **Pólizas de ContPAQi** (impuestos por póliza) | Llevan el RFC del CFDI, así que repiten lo mismo | 0 nuevos |
| **Catálogo de personas de ContPAQi** (`contpaqi_ods.ct_personas`, 5,774 con RFC) por nombre exacto | Mismo nombre y un solo RFC; las iniciales del RFC coinciden con los apellidos y el nombre en la muestra (p. ej. «BLANCA ANDREA CAMPOS RAMIREZ» → `CARB…`) | **30** candidatos |
| Sin RFC en ninguna fuente | — | **~255** |

**Control:** los 73 clientes que ya tienen RFC propio en Kepler coinciden con el de sus CFDI en **71 de 71**
cruzables, así que la liga CFDI ↔ cliente es buena; lo que falta es el dato.

**Conclusión:** con lo que ya tenemos se llega de 73 a **unos 105 de 366 clientes (29 %)**. Los demás
compran como «público en general» y su RFC **no existe en ningún sistema nuestro**: hay que pedirlo.

⚠️ **Asignar un RFC no es sólo llenar un campo:**
- Los 30 de ContPAQi son **candidatos por nombre**: puede ser un homónimo. Se confirman con el cliente
  (constancia de situación fiscal) antes de usarlos.
- **La Suite no escribe en el catálogo de clientes de Kepler** (Fase ALC, D1-b). El RFC lo captura una
  persona en Kepler, o Edgar decide abrir esa escritura (D-A11).
- **Cambia la facturación:** con RFC en Kepler, la siguiente factura se timbra a su nombre y CFDI 4.0 exige
  además régimen fiscal y código postal que coincidan con los del SAT; si no coinciden, el timbrado falla.
  Por eso va con la constancia, no sólo con el RFC.

### 3.6 La pantalla — aprobada por Edgar el 2026-11-20

Edgar: *«muéstrame cómo quedaría la interfaz»* → *«lo más sencilla posible, sólo información de valor, sin
saturar»* → *«listo, podemos empezar a trabajar mediante eso»*. Maqueta (privada, en claude.ai):
`https://claude.ai/artifact/4AGFP93K29dqDe3mwkPZUF`, artboards 1–3 (la 3 es la vista de PC a 1440 × 900).

**Dónde vive: en Cartera (`/finanzas/cartera`), como segundo segmento «Por autorizar», no en el Tablero de
almacén.** Medido en `analytics.ui_usage` (30 días): el rol `credito_cobranza` abre la cartera en 24 de 30 días
y el detalle del cliente cientos de veces; el Tablero, **nunca**. La pantalla va donde se toma la decisión.
Esto corrige lo que decía GP.A.4.

**Las cinco preguntas** (`diseno` §0b):
1. **Qué ve y en qué orden:** «N pedidos esperan tu decisión»; debajo, como enlaces, «X se autorizaron solos
   hoy» y «Y viejos van aparte». La lista: cliente y sucursal · por qué no pasó solo (etiqueta + una frase; una
   segunda línea **sólo** si hay un dato que cambia la decisión) · importe · espera. La más vieja primero. Toda
   la fila abre el panel. Primario: el conteo; secundario: el motivo de cada fila; terciario: importe y espera.
2. **Qué no ve:** pestañas para los autorizados solos o los viejos (son otra pregunta: enlaces); conteos por
   motivo arriba (repetían las etiquetas); folio, clave y límite en la fila (el folio va al panel y el límite ya
   está en la frase); botones por fila.
3. **Accesibilidad:** una fila = un objetivo, operable con teclado; la etiqueta lleva palabra, no sólo color;
   contraste calculado: todo texto ≥ 5.00:1.
4. **Ligas:** viene del pedido TELEMARK de Kepler (`U-D-40`), va a Surtido (E1/E3); el folio está en el panel.
5. **¿Le toca a esta pantalla?** Sí: es el trabajo diario de Crédito y cobranza. Lo autorizado solo se ve
   aquí y también en el seguimiento de la cotización (GP.A.7).

**El panel del pedido** (a la derecha de la lista, sin salir de ella; en código, `app-side-peek`):
- arriba, el **veredicto** en una línea («Excede su límite por $6,181.40») y **3 números con la fórmula de
  Kepler**: límite · por cobrar en Kepler · este pedido;
- **«lo que Kepler no dice»**, sólo cuando aplica: las facturas de ticket sin abono (GP.A.0b);
- **«Para decidir»**: los 2 o 3 hechos que pesan en ESE caso (ver abajo); las 7 condiciones, plegadas;
- la decisión: **motivo obligatorio** (queda registrado), Autorizar, Rechazar, «Pasar a Dirección General»;
  a un cliente NO TOCAR no se le puede autorizar;
- la sugerencia de límite en **una línea**, sólo si aplica;
- plegado, «Más del cliente» (lo que debe por antigüedad, cómo compra, última decisión, listas del SAT);
- «Siguiente pedido», para no volver a la lista.

Carga medida en la maqueta (nivel C, sin validación visual): la bandeja pasó de ~22 controles y ~68 cifras a
~12 y ~28; el panel, de ~70 cifras visibles a ~14.

#### 3.6b La decisión en el panel — lo que cambió al encenderla (2026-11-23, GP.A.4b y GP.A.5)

Las cinco preguntas, otra vez, **sólo para lo que se agregó** (el resto de la pantalla es el aprobado el 20-nov):

1. **Qué ve y en qué orden:** nada nuevo al entrar. Dentro del panel, al final y en este orden: lo que ya se
   decidió de ese pedido (si lo hay) → **motivo** → **Autorizar** (la única primaria) y **Rechazar** → una
   línea que dice qué va a pasar. En la tira de cifras aparece **«Ya decidiste»** sólo cuando hay algo
   decidido: una cifra en cero no es trabajo, es ruido.
2. **Qué no ve:** **«Pasar a Dirección General» no está** — su bandeja es GP.A.6b y no existe todavía; un
   botón que no lleva a ningún lado afirma lo que no es. Tampoco hay botones por fila (la decisión pide leer
   el panel) ni un diálogo de confirmación: el motivo obligatorio ya es la fricción.
3. **Accesibilidad:** el motivo es un campo de texto con su etiqueta visible, no un `placeholder`; los dos
   botones se alcanzan con teclado; el resultado llega como aviso del sistema y **se lee**, no sólo se ve; al
   decidir, el panel pasa al siguiente pedido para trabajar la cola de corrido.
4. **Ligas:** la decisión queda ligada al pedido (sucursal, serie, folio) en `finance.order_authorizations`, y
   la fila ya decidida dice **quién, cuándo y por qué**. Lo que Kepler contestó se guarda con ella.
5. **¿Le toca a esta pantalla?** Sí. Encender el interruptor por sucursal y correr el permiso **no**: eso es
   operación (ops), no pantalla.

**Lo que la interfaz NO puede resolver** (se dice primero, §0a paso 12): sin el permiso GP.A.0d en Kepler y sin
la bandera `KEPLER_AUTORIZACION_PEDIDOS`, Autorizar queda apagado por diseño y lo dice con el nombre de la
sucursal; rechazar sí funciona desde el primer día, porque no toca Kepler.

**Rechazar no cancela.** El pedido sigue `CREADO` en Kepler: lo que cambia es que la Suite sabe que ya se
decidió y deja de pedirlo. Cancelarlo en Kepler está fuera de este anexo (§5).

#### 3.6c Auditoría de la pantalla (2026-11-23) — pedida por Edgar antes de encender

> **Nivel de evidencia: C (fuente) y B (prod, sólo lectura).** ⛔ **SIN VALIDACIÓN VISUAL**: no se vio en una
> pantalla viva, así que los píxeles reales, `forced-colors`, el recorrido con teclado, el zoom al 400 % y el
> reflujo a 320 px quedan **NO MEDIDOS** — y la mitad de `VALORES.md` pide nivel A.
> Hecha con [`auditoria-diseno`](../../../.claude/skills/auditoria-diseno/SKILL.md) y
> `modern-web-guidance` (guías `required-field-feedback`, `accessible-error-announcement`,
> `persistent-toast-notifications`).

**Lo que encontró, y ya está corregido** (lo de fondo: lo escribí yo el mismo día, y ninguna compuerta lo vio):

| # | Capa | Qué estaba mal | Cómo se midió |
|---|---|---|---|
| 1 | Accesibilidad | El campo de motivo usaba **`var(--surface-1)`, un token que no existe**: la declaración se cae y el campo queda con el fondo del navegador. En oscuro, texto `#FAFAFA` sobre blanco = **1.04:1** (pide 4.5). Ahora usa `pTextarea`, como los otros 60 campos de la suite | script de contraste con sus dos controles (21.00 y 4.48) |
| 2 | **Veracidad** | La cifra decía **«Ya decidiste»** y la lista también trae lo que autorizó **sola la regla**. Ahora «Ya decididos», y el panel dice «la regla, sola, lo autorizó» | Cruce 2 (rótulo contra lo que muestra) |
| 3 | Retrabajo | **Se perdía lo tecleado**: cerrar el panel con un motivo escrito lo borraba sin preguntar — y `app-side-peek` **ya traía** la pieza (`[sucio]`), sin usar. Un error del servidor tampoco lo borra ya | lectura del componente compartido |
| 4 | Accesibilidad | El resultado salía **sólo por `p-toast`**, que vive fuera del panel; el panel es `aria-modal`, así que para un lector de pantalla ese contenido queda **inerte**. Ahora también se publica dentro, en una región `role="status"` que existe desde el render | `persistent-toast-notifications` |
| 5 | Validación | Los dos botones estaban **deshabilitados** sin motivo: uno apagado no se enfoca y no dice por qué. Ahora siguen vivos; al pulsarlos sin motivo no se manda nada, el campo se marca, el foco va a él y el error se lee | `required-field-feedback` |
| 6 | Accesibilidad | `aria-invalid` nacía en **`true`**: un `required` vacío marcado desde que abre hace que un lector cante «no válido» antes de que la persona toque el campo | `accessible-error-announcement` |
| 7 | Respeto | Al pasar al siguiente pedido, el **foco se quedaba en un botón que ahora decide OTRO pedido**. Ahora cae en el campo de motivo | lectura del flujo |
| 8 | Carga | «Aparte» trae **~800 pedidos muertos** y la tabla los pintaba todos. Paginador a 50, sólo cuando la lista pasa de 50: la del día (15 hoy) se sigue viendo entera y la maqueta aprobada no cambia | medido en prod el 2026-11-23 |
| 9 | Comprensión | Sin entrada en el **diccionario versionado**. Se agregó `por-autorizar` (`app-context-help`): qué cambia cada decisión en Kepler y qué no, de dónde sale cada número, y que **«sin límite» no es cero**. `check:pantalla` pasa de ⚠️ a **«cumple las 10 reglas»** | `check:pantalla -- finanzas` |

**⚠️ Dos cosas sobre los instrumentos, que valen más que los hallazgos:**

1. **`check:tokens` dio VERDE** sobre el archivo con el token inexistente **mientras estaba sin commitear**, y
   rojo después de commitearlo. Es el mismo caso que la skill ya documenta para `check-template-types`: *una
   compuerta corrida sobre cambios sin commitear mide el universo equivocado*. Ahora hay **dos** compuertas con
   ese defecto; conviene mirarlas todas.
2. **`ngc --noEmit` volvió a cazar lo que `check:pantalla` no ve**: tres **acentos graves en comentarios dentro
   del `template`**, que cierran el literal (la 15ª vez en el repo).

**Contradicción nº 13 de `VALORES.md` §17** (nueva): esa tabla pide *«enviar deshabilitado mientras sea
inválido»* (STD §4.5 · DS §10.6) y `modern-web-guidance` pide lo contrario (*«keep your submit button
enabled»*), porque un botón apagado no se enfoca ni explica nada. **Se resolvió con el híbrido**: botón vivo,
pero sin motivo no se manda nada y el foco va al campo con el error leído — la prevención se conserva y la
accesibilidad se gana. Queda anotado para que lo arbitre el PM.

**El veredicto, por capa (nunca un promedio):**

| Capa | Veredicto | Por qué |
|---|---|---|
| **Veracidad** | ✓ | el rótulo falso corregido; las cifras del encabezado se pueden recorrer (la lista no tiene tope, trae todo); lo no medido se declara |
| **Alcance** | ✗ 🔴 | **corregido el 2026-11-23** (antes decía ✓, y era falso): las cuatro cifras del panel **no se abren a nada** y las facturas que explican el saldo no se pueden ver (§3.6f) · a la bandeja se llega sólo si la persona se acuerda: «Mi trabajo» no avisa (§3.6e) |
| **Comprensión** | ✓ | diccionario versionado; cada frase dice lo que pasa en Kepler y lo que no |
| **Sencillez** | 🟡 | una sola acción primaria, las condiciones plegadas; el panel sigue en ~6 controles y ~8 cifras visibles |
| **Respeto** | ✓ | estado sucio, un clic = una escritura, edad del dato a la vista, y el error conserva lo tecleado. **INP NO MEDIDO** |
| **Accesibilidad** | 🟠 | todo el texto pasa AA en claro y oscuro (lo más bajo, 5.00:1). **✗ el borde del campo**, medido en vivo: **1.48:1** en claro y **2.29:1** en oscuro, contra los 3:1 de WCAG 1.4.11 — es el borde de **todos** los campos de la suite (lo pone el tema), así que subirlo es una decisión de `tokens.css`: **queda para el PM**. Lo demás quedó medido en el nivel A (§3.6d); sigue **NO MEDIDO** un lector de pantalla real |

**🟠 Pasa con deuda.** No hay ✗ en veracidad ni nada que pierda trabajo, así que **no bloquea**; lo de
accesibilidad se cierra en la fase.

#### 3.6d Nivel A — la pantalla viva, con datos (2026-11-23)

> **Autorizado por Edgar**: se levantó **sólo el servidor del frontend** (`nx serve view --port 4201`, ninguna
> base de por medio) y se midió con Playwright, que respondía la bandeja con datos sembrados y **devolvía 403 a
> toda petición que no fuera GET**: en esta medición no se escribió nada, en ningún lado. El guion arranca con
> un control (que la pantalla pinte los pedidos sembrados) y **la primera corrida lo falló por una aserción mía**
> —el rótulo se pinta en mayúsculas—, no por la pantalla: se corrigió el instrumento, no la medición.

**Lo que el nivel A confirmó** (lo que el nivel C sólo podía suponer):

| Qué | Medido |
|---|---|
| El campo en oscuro | fondo `#09090B`, texto `#FEFEFE` → **19.73:1**. El defecto de 1.04:1 quedó cerrado |
| `aria-invalid` | nace en **`false`**; tras pulsar sin motivo pasa a `true`, **el foco entra al campo** y el error queda listado en `aria-describedby` |
| Cerrar con algo escrito | `Esc` **pregunta**: «¿Descartar lo que capturaste? · El motivo que escribiste no se guarda.» |
| Foco | queda **atrapado** en el panel y cicla campo → Autorizar → Rechazar → Siguiente → Cerrar → condiciones |
| Alto Contraste de Windows | el campo conserva su borde y el botón toma los colores del sistema |
| Reflujo | **sin scroll horizontal** a 390 px ni a 320 px; con el texto al 200 % nada se corta |
| Celular | el campo sube a **16 px** (iOS no hace zoom solo) y la fila se apila a 152 px |
| Marco | **354 px de 900** antes de la primera fila (39 %); 19 controles en la primera pantalla; el panel, 6 controles y 13 cifras |

**Lo que el nivel A ENCONTRÓ, y el nivel C no podía ver:**

| # | Capa | Qué estaba mal | Arreglo, ya verificado en vivo |
|---|---|---|---|
| 10 | **Veracidad** | El paginador que acababa de poner decía **«1–1 de 1» con 120 filas en la lista**: PrimeNG no recalcula `totalRecords` al cambiar de lista. Un rótulo que miente, introducido por la corrección nº 8 | El paginador existe siempre, se esconde solo con 50 filas o menos, y al cambiar de lista se le fija la página 1 y el total. Ahora dice **«1–50 de 120»**, y con la lista del día (1 fila) **no se ve** |
| 11 | Accesibilidad | Con **puntero grueso** (iPhone 13 emulado), Autorizar y Rechazar medían **35 px** de alto y «Siguiente pedido» **28 px**, contra los **44** que pide el estándar. Los tokens suben las filas, no los botones de PrimeNG | `min-height: var(--tap-min)` en `@media (pointer: coarse)`. Los cuatro botones del panel miden ya **44 px** |
| 12 | *(instrumento)* | **`ngc -p apps/view/tsconfig.app.json --noEmit` no vio un `TS2322`** del componente (`t.first = 0` donde PrimeNG 22 pide `t.first.set(0)`), y el bundle del dev server sí. **Control: el error se puso a propósito y `ngc` siguió dando 0 coincidencias.** Sospecha: con `"types": []` y `moduleResolution: bundler` el tipo de `Table` se resuelve como `any`. Pendiente para quien cuide las compuertas | se arregló el código; **el hueco del instrumento queda abierto y declarado** |

⛔ **Dos notas de método, que valen más que los hallazgos:**

1. El defecto 10 **lo introdujo una corrección de la auditoría anterior** y sólo se ve con la lista cargada. Es
   el argumento de la skill en una línea: *auditar la plantilla no es auditar la pantalla*.
2. Ya van **tres instrumentos** que dieron verde sobre algo roto en esta sola fase: `check:tokens` (sobre
   cambios sin commitear), `check:pantalla` («tipa» no ve la plantilla) y ahora **`ngc --noEmit`**, que era
   justamente el que la memoria del proyecto recomienda para lo que los otros dos no ven. El que sí los cazó
   fue **el bundle del dev server** — el mismo builder que corre el CI.

**El proceso, de punta a punta** (§5 paso 6, con el botón apretado y un guardado que falla): con el motivo
escrito, Autorizar manda la decisión; el `POST` lo bloqueó el candado del propio guion (403) y la pantalla
**conservó lo tecleado**, dijo el problema **dentro del panel** y dejó el botón vivo para reintentar.

**Lo que sigue ✗ y es deuda de toda la suite, no de esta pantalla:** el **borde del campo**, medido en vivo —
`#D4D4D8` sobre blanco da **1.48:1** en claro y `#52525B` sobre el panel **2.29:1** en oscuro, contra los 3:1 de
WCAG 1.4.11. Es el borde de **todos** los campos de la suite (lo pone el tema de PrimeNG): subirlo es una
decisión de `tokens.css`, no un parche de esta pantalla. **Queda para el PM.**

**NO MEDIDO todavía:** lector de pantalla real (NVDA/JAWS), e **INP** — el número que salió (446 ms) incluye una
espera del propio guion, así que no se puede citar.

#### 3.6f La pantalla no le da valor a Crédito — diagnóstico medido (2026-11-23, Edgar)

> *«La interfaz es muy pobre, no tiene filtros, no contiene la información necesaria para crédito, no tiene
> accesibilidad a ver las facturas o más información que se pueda desglosar. No le estamos dando valor.»*
> — Edgar, con una captura de la pantalla **en producción, con datos reales**.

**Tiene razón, y hay una corrección que hacer antes de nada:** la auditoría de §3.6c puso la capa **Alcance
en ✓** diciendo *«todo total se abre a su detalle en el panel»*. **Es falso.** El panel ES el detalle del
pedido, pero sus cuatro cifras no se abren a nada: son un callejón. Alcance queda en ✗ hasta que se cierre
esto (regla Q.4: todo número que evidencia algo es navegable a su lugar).

**Lo que el panel calla hoy, medido en prod (sólo lectura) sobre los pedidos que esperan en las tres
sucursales de telemarketing:**

| Lo que dice el panel | Lo que hay detrás, y no se ve |
|---|---|
| «Por cobrar en Kepler $83,552.80» | **66 facturas vivas** entre los 12 clientes que esperan. **11 de 12 tienen vencido** y **9 de 12 lo tienen TODO vencido**; el atraso más viejo es de **111 días**. Ni el monto vencido, ni desde cuándo, ni cuáles facturas |
| «Otros pedidos sin facturar $32,356.73» | cuáles son, de qué día y por cuánto — ya **viajan** en la respuesta (`abiertos` de `leerBandeja`), sólo no se pintan |
| «Pagó 50 facturas; suele pagar a 28 días» | sus abonos: cuándo pagó, cuánto y con qué. Ya los trae el detalle de Cartera |
| (nada) | **el estado de cuenta en PDF**, que ya existe: `GET /finance/receivables/:sucursal/:cliente/estado-de-cuenta.pdf` |
| «No está marcado NO TOCAR ✔» | ⭐ **mentía**: el cliente de la captura se llama «NO USARRRRRRRR…» en Kepler. 63 filas así, 40 claves, 3 con límite vivo. **Corregido el 2026-11-23** (la regla lee ahora dos marcas) |
| «Límite $15,000.00» | ⭐ **el cliente tiene TRES claves en la misma sucursal** (`00035` marcada, `C1021` con límite $2,000 y `CR1021` con $15,000) y debe **$114,823.94** entre las dos vivas, **todo vencido**. El panel evalúa una sola clave y muestra $83,552.80. **12 de los 135 clientes de la bandeja tienen otra clave con el mismo nombre** (14 claves extra) |

⭐ **El hallazgo que ordena el trabajo: casi nada de esto hay que construirlo.** `GET /finance/receivables/:sucursal/:cliente`
ya devuelve *«partidas vivas con saldo por documento + aging + abonos + compromisos»*, con folio, folio digital,
fecha, vencimiento, días de pago, RFC, teléfono, zona y las aplicaciones de Kepler; el servicio ya reparte el
aging en 0-30 / 31-60 / 61-90 / 90+; el PDF del estado de cuenta ya existe; y `GET /finance/receivables/filtros`
ya alimenta los filtros de la otra pestaña de Cartera. **El panel no usa nada de eso.** No es un problema de
datos: es que la pantalla se quedó en la mitad del camino.

**El mapa de desglose** (`diseno` §0a paso 6) — cada cifra, dónde se abre, con qué endpoint **que ya existe**:

| Cifra | Nivel 1 (en el panel) | Nivel 2 | Endpoint |
|---|---|---|---|
| Por cobrar en Kepler | **el vencido y su antigüedad** en una línea («$83,552.80, todo vencido, lo más viejo hace 111 días») | la lista de facturas: folio · fecha · vence · saldo · días | `GET /:sucursal/:cliente` (existe) |
| Vencido por antigüedad | 0-30 / 31-60 / 61-90 / 90+ | las facturas de ese tramo | el mismo (existe) |
| Otros pedidos sin facturar | cuántos y de cuándo | folio, fecha e importe de cada uno | ya viaja en la bandeja |
| Cómo paga | lo que ya dice | sus últimos abonos, con fecha y monto | el mismo (existe) |
| El cliente | **aviso si tiene otra clave** con su saldo | las dos fichas, lado a lado | `kdud` por nombre + cartera (por medir) |
| El documento | **«Ver estado de cuenta»** | el PDF, como lo ve el cliente | `…/estado-de-cuenta.pdf` (existe) |

**Filtros que faltan** (hoy ninguno): sucursal · motivo (excede / sin límite / vencido / bloqueado) · «sólo los
que pasarían solos» · importe. Con 8 pedidos se vive sin ellos; con los **64** que la bandeja llegó a tener en
un día, no.

**El orden que propongo** (dinero × esfuerzo, regla del PM):

| # | Qué | Por qué primero | Esfuerzo |
|---|---|---|---|
| 1 | ✅ **El vencido y su antigüedad en el panel**, y la lista de facturas abajo | es LA pregunta de crédito y 9 de 12 clientes tienen todo vencido. Endpoint hecho | S |
| 2 | **Aviso de otra clave del mismo cliente** | el panel hoy enseña la mitad de lo que debe (−$31,271 en el caso medido) | S |
| 3 | ✅ **«Ver su estado de cuenta completo»** — una **liga a la ficha del cliente**, no el PDF (Edgar, 2026-11-23: *«¿tengo que descargar el pdf?»*). La ficha **ya es** el estado de cuenta en pantalla desde CXC.50/CXC.51, y abre en ese cliente por el enlace profundo de CXC.26; el PDF se queda allá, que es donde sirve para enviárselo | §7 del protocolo: el documento se ve desde donde se decide | XS |
| 4 | **Los otros pedidos, con folio** | ya viajan; es pintar | XS |
| 5 | **Filtros** | duele con 64, no con 8 | S/M |
| 6 | Los últimos abonos | cierra «cómo paga» | S |

⛔ Lo que **no** se hace: inventar un indicador nuevo de riesgo, ni traer buró (D-A8 sigue siendo de Edgar), ni
una pantalla aparte: todo esto entra en el panel que ya está, que para eso se hizo.

#### 3.6e ¿Se llega sin escribir la dirección? (2026-11-23, pedido de Edgar)

> *«Desde la portada de Mi trabajo ingresa a la interfaz como un usuario promedio, sin escribir URL, sólo
> clics.»* Es la ley 0 del estándar: **todo lo que importa se puede alcanzar**. Medido en la pantalla viva con
> los **78 permisos REALES** del rol `credito_cobranza` leídos de producción (no un token con todo: con permisos
> de más el recorrido mentiría). Lo único que se escribió fue `/projects`; de ahí en adelante, sólo clics.

**Sí se llega, en 3 clics:**

| # | Clic | Dónde cae |
|---|---|---|
| 1 | «Finanzas», en la tarjeta **Administración y Finanzas** de Mi trabajo | **`/finanzas/egresos` — «Egresos contables»** |
| 2 | el icono **«Crédito»** del menú lateral | `/finanzas/cartera` — «Crédito de clientes» |
| 3 | el segmento **«Por autorizar»** | `/finanzas/cartera/por-autorizar`, y **la bandeja se ve** |

**Pero el camino tiene cuatro problemas, y el primero es el que importa:**

| # | Sev | Qué pasa | Medido |
|---|---|---|---|
| 13 | 🟠 | ⭐ **Mi trabajo NO dice que hay pedidos esperando.** El registro de colas de la portada (`libs/trade/src/lib/users/me-work.ts`) tiene **24 bandejas**, dos de ellas apuntan a `/finanzas/cartera` — «clientes con saldo vencido» y «clientes sobre su línea» — y **ninguna es «pedidos por autorizar»**. O sea: Crédito y cobranza tiene que **acordarse** de entrar; nadie le avisa que hoy hay **15 pedidos por $216,750.96** esperando su decisión. La pantalla promete «N pedidos esperan tu decisión» y ese N **no existe donde la persona empieza su día** | lectura del registro + conteo en prod |
| 14 | 🟠 | El clic 1 aterriza en **«Egresos contables»**, el libro contable del espacio, que no es trabajo de ese rol. El landing del espacio Finanzas no lleva a quien entra a lo suyo | en vivo |
| 15 | 🟡 | El clic 2 es un **icono sin rótulo a la vista**: el menú mide **64 px** y sólo se abre a 256 al pasar el mouse. El rótulo existe como nombre accesible (un lector de pantalla y el teclado sí lo alcanzan), pero a la vista hay que adivinar el icono | en vivo |
| 16 | 🟡 | El módulo se llama **«Crédito»** en el menú y en la miga, y **«Crédito de clientes»** en el título y en el árbol de permisos: **dos nombres del mismo módulo** | en vivo |
| 17 | 🟠 | **El buscador de la portada no la encuentra.** Tecleando «autorizar» o «crédito» en «Buscar módulo o pendiente…» las tarjetas **no se filtran** y no aparece ningún resultado que lleve a la bandeja | en vivo |

⚠️ El aviso «Algo falló en esta pantalla» que sale en las capturas es **artefacto de la medición** (el doble
responde `{}` a toda llamada que no sea la bandeja), no un defecto de la pantalla.

**Lo que se propone, y le toca decidir al PM:** una cola **«Pedidos de telemarketing por autorizar»** en el
registro de la portada, con `ruta: '/finanzas/cartera/por-autorizar'` y `anyOf: [FINANCE_RECEIVABLES_VER]` (el
permiso que gatea esa ruta, regla dura 1 del registro). ⚠️ Dos cosas antes de construirla: la portada tiene
presupuesto de **menos de 1 segundo** con 24 colas, y el conteo **tiene que cuadrar con la pantalla** — si la
cola repite las condiciones de la regla en otro SQL, son dos implementaciones del mismo número y divergen (el
caso de los 21 `docker exec` de `pgprod.sh`, con otro sombrero). Mide **sólo** el universo de «esperan»: `CREADO`
· ni viejo · ni ruta vecinal · ni contado · sin decisión vigente en la bitácora. Los otros tres hallazgos (14,
15 y 17) son del espacio Finanzas, del menú y del buscador: **no son de esta pantalla** y van a quien lleve esas
piezas.

**Qué revisa Crédito y cobranza al autorizar a mano** (lo que el panel pone en «Para decidir», según el caso):

| Siempre | Excede | Sin límite | Vencido | NO TOCAR | Viejo (aparte) |
|---|---|---|---|---|---|
| cuánto se pasa y en proporción a su límite · cómo paga (días contra su plazo, a tiempo, peor atraso) · si tiene vencido y su último pago o promesa · qué pasó las veces que se pasó · si el pedido es normal para él · sus otros pedidos sin facturar · si el «por cobrar» de Kepler está inflado por facturas de ticket | si se pasa seguido y paga, **subirle el límite en Kepler** en vez de autorizar a mano cada vez | facturas pagadas y a cuántos días · lo más que ha debido · RFC y listas del SAT; si paga bien, **capturarle límite en Kepler**; sin historial: contado o límite chico | cuánto, desde cuándo, último pago, promesa registrada; autorizar con vencido viejo es prestar sobre lo que ya debe | no se autoriza; si la marca ya no aplica, se quita en Kepler | confirmar con telemarketing que sigue vivo |

---

## 4. Dinero en juego

- **Cartera vencida a más de 45 días** en Padre Hidalgo, Canindo y Morelia Abastos: **$3.1 M hoy**. Es lo
  que una autorización con información protege. Universo: cartera CXC de esas tres sucursales; el plazo
  de Kepler con 0 días lo infla (§2.3).
- **Se autorizó por encima del límite** el 70 % del importe de telemarketing en 60 días ($24.7 M), y **$10.9 M
  a clientes que hoy tienen algo vencido de más de 45 días**. ⚠️ Lo vencido se mide **hoy**, no a la fecha
  de cada pedido: es un límite superior.
- **Zamora Centro: $1.37 M** en pedidos que nunca se cerraron. No es pérdida mientras no se demuestre que la
  mercancía salió sin cobrarse.

Con la regla del PM, **alto dinero × esfuerzo L = prioridad 2**. EA sube por encima de E2 (sin métrica) y
de E4.

---

## 5. Los bloques

| # | Resultado | Capa | Depende | ¿Escribe? |
|---|---|---|---|---|
| **GP.A.0a** 🧪 | Se confirma con **3 pedidos reales** que Autorizar en Kepler sólo cambia `kdm1.c11`, y que no toca `kdm2`, `kdue` ni existencias. Foto antes/después en la réplica (protocolo de GP.12.0a), nunca una prueba en el Kepler vivo. **Medido (2026-11-19/20):** · la foto del 19-nov juntó **8** pedidos CREADO→AUTORIZADO: cabecera, **sólo `c11`**; renglones, **nada** (plan §2.2) · **no aparta existencia**: ninguna columna numérica de `kdik` iguala lo pedido en AUTORIZADO por producto (Morelia Abastos, 291 productos: la mejor coincide en 4, el mismo ruido que lo sólo CREADO, 5 de 96), ni en unidad base ni de venta, ni sumando todos los estatus abiertos; `kdil` igual. **Control positivo:** el mismo instrumento sí encuentra la existencia (`kdik.c60` = `kdil c4+c8−c9` en 2,977 de 3,378) · **no crea cartera**: `kdue` no tiene cargos de tipo 40; sus 7 renglones tipo 40 son abonos (`c29 = 'A'`, el Anticipo `U-A-40`). **NO MEDIDO:** otras tablas fuera de `kdm1`/`kdm2`/`kdik`/`kdil`/`kdue` | C0 | — | no |
| **GP.A.0b** 🧪 | Se decodifica el «Monto por Cobrar» de Kepler. **Hecho el 2026-11-20 (§1):** Σ cargos de `kdue` sin el tipo 10 − Σ abonos, **9 de 9 al centavo** contra la captura. La hipótesis de los pedidos abiertos quedó refutada. La diferencia con la cartera de la Suite son las facturas de ticket (`U-D-5`) sin abono. En telemarketing (60 días) la condición del límite da el mismo veredicto con las dos fórmulas en 2,975 de 2,975 pedidos, así que **la regla adopta la de Kepler** (`POR_COBRAR_KEPLER_SQL`). **NO MEDIDO:** si esas facturas de ticket sin abono se cobraron (lo que haría falso el número de Kepler), y la paridad en otras sucursales (la captura es de una sola) | C0 | — | no |
| **GP.A.0c** 🧪 | Fuente del bloqueo del cliente: se busca un campo en `kdud`; si no existe, la regla se declara (hoy «NO TOCAR» en el nombre). **Medido (2026-11-20, 23,406 filas cliente × sucursal):** **no hay campo de bloqueo**: ninguna de las columnas de pocos valores (`c14`, `c17`, `c18`, `c26`, `c28`, `c29`) separa a los marcados del resto. **La marca es el nombre que EMPIEZA con «NO TOCAR»** (235 filas, 158 claves, siempre al inicio). Las otras palabras buscadas (bloqueado, suspendido, no vender, no surtir, jurídico, cancelado, moroso, demanda) dan **0**; «BAJA» da 10 y **todas son falso positivo** («trabajadores»), por eso la regla es `^NO TOCAR`, no «contiene». **Es por sucursal:** 101 clientes la tienen en todas sus sucursales y 57 sólo en algunas, así que se lee la fila de `kdud` de la sucursal del pedido. **145 de las 235 filas siguen con límite** (`c15 > 0`): sin esta condición, la regla 1 las dejaría pasar. Pedidos TELEMARK de 60 días a clientes marcados: **0** | C0 | — | no |
| **GP.A.0d** | Permiso `UPDATE (c11)` en `md.kdm1` para `kepler_push`, en el mismo archivo que GP.12.0e (lo corre el PM) | C0 | GP.12.0e | sí (permiso) |
| **GP.A.1** 🧪 | **Hecha el 2026-11-20:** `decidirAutorizacion` en `libs/commercial/src/lib/commercial-quotes/autorizacion-pedido.reglas.ts` — evalúa las 7 condiciones (todas, no se corta en la primera) y devuelve `autorizar` / `bandeja` / `aparte`, cada motivo en una frase («excede $500.00 su límite», «tiene $12,300.00 vencidos desde hace 62 días») y los números que vio. Lo desconocido (saldo, cartera, nombre, frescura, tope) va a la bandeja con «no pude verificar…», nunca se autoriza. Los centavos con `esRestoDeFactura`; el bloqueo con `^NO TOCAR`. Los parámetros se reciben (`PARAMETROS_PROPUESTOS` es la propuesta sin firmar de D-A6/D-A10). 18 pruebas; 3 mutantes rojos (sin la excepción de centavos, «NO TOCAR» en cualquier lado, saldo desconocido como cero). Definición: **Regla de autorización** en `libs/commercial` (función pura, con pruebas y su prueba negativa): las 6 condiciones de §3.1, cada una con el número que la decide. Sin límite = `sin límite`, nunca `0` (ADR-056). La gracia y N minutos son **parámetros** (los fija Crédito y cobranza, no el código) | C1 | GP.A.0c | — |
| **GP.A.2** 🔨 | **Hecho el 2026-11-20:** la regla y la sentencia (`autorizacion-kepler.ts`: sólo `c11`, con el estatus leído en el `WHERE`, idempotente), el adaptador `KeplerAutorizacionPedidoAdapter` (apagado de inicio, `FOR UPDATE`, 1 fila o ROLLBACK, nunca lanza; 13 pruebas, 2 mutantes rojos) y el ensayo con ROLLBACK (`ops/prod/ensayo-autorizacion-kepler`). **Y la decisión (2026-11-20):** migración `20261120145451` (bitácora `finance.order_authorizations` con RLS, una escritura en curso por pedido, motivo obligatorio; tipo `autorizacion` apagado y sin tope, D-A14; llave `FINANCE_PEDIDOS_AUTORIZAR` a `credito_cobranza`), `AutorizacionDecisionService` + `POST /api/finance/autorizacion-pedidos/:sucursal/:serie/:folio` ({ accion, motivo }: autorizar, regresar, rechazar, escalar), 21 pruebas (2 mutantes rojos), la prueba contra Postgres real (19 de 19) y la **simulación contra prod con ROLLBACK** (`ops/prod/simulacion-bitacora-autorizacion`: 19 de 19, prod igual). **Falta:** aplicar la migración (después de empujar), el permiso GP.A.0d (PM), correr el ensayo y encender los botones del panel (GP.A.4). Definición: | **Escribir la autorización**: `c11 = 'AUTORIZADO'` con `WHERE c11 = 'CREADO'`, desde `md`, interruptor por sucursal apagado al nacer, tope diario, idempotente. Guarda en una tabla propia (con `tenant_id` y auditoría) **quién o qué la autorizó**, cuándo, la regla y los números que vio, y el motivo si se autorizó excedida. Rechazar **no cancela en Kepler**: deja el pedido `CREADO` con el motivo en la Suite | C2 | GP.A.1 · GP.A.0d | ⛔ sí: prueba contra un Kepler de pruebas y contra base real con el payload de la pantalla |
| **GP.A.3** | **Automático**, por evento y sin cron, con **dos disparos**: (1) al ver un pedido TELEMARK `CREADO` nuevo y (2) **cuando cambia la cartera del cliente** (un cobro, una nota, un ajuste: el evento de la cartera por evento, `receivables_dirty_accounts`), que re-evalúa sus pedidos que esperan. Sin el segundo, un pedido detenido por deuda no pasaría nunca aunque el cliente pague (Edgar, 2026-11-20: «cuando se deposite… el pedido pasará a automático»). Corre la regla y, si pasa, autoriza con GP.A.2. **Una notificación a Crédito y cobranza por cada pedido autorizado solo** (Edgar, 2026-11-20), con la liga para regresarlo. **Antes de cada empuje que toque la autorización**, la lista de los que pasarían solos se le manda a Crédito y cobranza: `ops/prod/reporte-autorizacion-automatica` (mismas consultas y misma regla que la bandeja, sólo lectura) | C2 | GP.A.2 | ⛔ sí |
| **GP.A.4** 🔨 | **Servidor hecho el 2026-11-20** (`GET /api/finance/receivables/autorizacion-pedidos`, sólo lectura, ~200 ms medidos en prod: la consulta principal tardaba 245 s hasta materializar el «por cobrar» y dejar fuera CONTADO). **Pantalla hecha el 2026-11-20, sólo lectura** (`/finanzas/cartera/por-autorizar`, tercer segmento de Cartera; Autorizar y Rechazar apagados y dicen dónde se hace hoy; sin validación visual). **Bandeja «Por autorizar» en Cartera** (`/finanzas/cartera`, segundo segmento), **no en el Tablero** (§3.6, aprobada por Edgar el 2026-11-20): «N pedidos esperan tu decisión», enlaces a los autorizados solos y a los viejos; por fila, cliente y sucursal · por qué no pasó solo (etiqueta + frase; segunda línea sólo si cambia la decisión) · importe · espera; la fila abre el panel. Los bloqueados no se autorizan. Pide la llave nueva de `credito_cobranza`, repartida en la misma migración (regla 20) | C3 | GP.A.2 | — |
| **GP.A.4b** 🧪 | **Hecho el 2026-11-23: la bandeja sabe lo que ya se decidió.** Sin esto, rechazar no servía de nada: rechazar **no cambia nada en Kepler** (el pedido sigue `CREADO`), así que el mismo pedido volvía a la lista del día cada día como si nadie lo hubiera visto. Ahora `leerBandeja` trae la **última decisión en pie** de cada pedido (`DECISIONES_VIGENTES_SQL`: `DISTINCT ON` por pedido, sólo `escrito`/`ya_estaba`/`registrado`) y `armarBandeja` la saca de las tres listas de trabajo a una cuarta, **«Ya decidiste»**, con quién, cuándo y su motivo; desde ahí se puede volver a decidir (el pedido sigue `CREADO`). **Lo regresado (D-A7) vuelve a esperar**, y una autorización que Kepler **no aceptó** (`apagado`, `rechazado`) deja el pedido esperando. Y el **tope del día** deja de ser un cero dibujado (regla 11): `AUTOMATICAS_HOY_SQL` cuenta las que la Suite autorizó **sola** hoy por sucursal y ésa es la que ve la condición 6. 28 pruebas (21 del motor + 7 nuevas) y **22 ✔ contra Postgres real** con el SQL leído del servicio; 4 mutantes en rojo (la decisión vigente no filtra, el botón sin candado, el doble clic, la decisión más vieja gana). ⚠️ El costo contra prod no cambió: el reporte completo sigue en ~26 s | C2 | GP.A.2 | no |
| **GP.A.5** 🔨 | **Hecho el 2026-11-23: el panel decide.** Motivo obligatorio (se escribe antes de que los botones se enciendan), **Autorizar** y **Rechazar** conectados al `POST` de GP.A.2, el resultado como aviso del sistema y la cola se sigue de corrido (al decidir, pasa al siguiente sin cerrar el panel). Autorizar queda apagado mientras la sucursal tenga la escritura apagada **y lo dice con el nombre de la sucursal**; Rechazar no depende de Kepler. El doble clic no decide dos veces. Sin la llave, no hay botones y se dice dónde se hace. ⛔ **«Pasar a Dirección General» NO se puso**: su bandeja es GP.A.6b y no existe — un botón que no lleva a ningún lado afirma lo que no es. ⚠️ **Sin validación visual** (no se vio con datos en pantalla). Lo que falta de §3.6: la sugerencia de límite (GP.A.6) | C3 | GP.A.2 · GP.A.4 | ⛔ sí |
| **GP.A.5b** | **Panel del pedido, el resto** (`app-side-peek`, §3.6): veredicto en una línea, los 3 números con la fórmula de Kepler, «lo que Kepler no dice» si aplica, «Para decidir» con los 2–3 hechos del caso, motivo obligatorio y la decisión, la sugerencia en una línea, el resto plegado. Lee del ODS y de la cartera, cada cifra con su fecha; no copia tablas | C2/C3 | GP.A.4 | — |
| **GP.A.6** | **Sugerencia de límite** (§3.3) y lista «revisar» (clientes con vencido viejo que siguen comprando). Crédito y cobranza la acepta o la descarta; aceptarla le recuerda cambiarla en Kepler y queda registrado. Se mide la cobertura de notas de crédito por cliente antes de mostrarlas | C1/C3 | GP.A.5 | sí (aceptar/descartar) |
| **GP.A.6b** | **Escalamiento a Dirección General**: lo que Crédito y cobranza no autoriza sube a la bandeja de `direccion` con su motivo y la ficha; Dirección General autoriza o rechaza. **Regresar** un autorizado solo (D-A7): `c11 = 'CREADO'` con `WHERE c11 = 'AUTORIZADO'`, sólo `credito_cobranza`. Llaves nuevas repartidas en la misma migración (regla 20) | C2/C3 | GP.A.4 | ⛔ sí |
| **GP.A.6c** | **Aviso de renovar o subir** (§3.4), por evento al entrar un pedido; un aviso por cliente; atenderlo registra la revisión del crédito; la Suite detecta en `kdud.c15` cuándo se aplicó en Kepler | C1/C2/C3 | GP.A.6 | sí (registro de la revisión) |
| **GP.A.6d** | **Listas del SAT en la ficha** (§3.5): reusar `fiscal.sat_list_rfcs` con el RFC de `kdud.c10`, **excluyendo los RFC genéricos** (prueba negativa: un cliente con `XAXX010101000` no debe salir «en lista»). Sin RFC propio, la ficha dice «sin RFC: no se puede revisar», no «limpio» | C1/C3 | GP.A.5 | — |
| **GP.A.7** | El seguimiento de la cotización dice «Autorizado solo», «Esperando a Crédito y cobranza desde las 12:31» o «Rechazado: motivo» | C3 | GP.A.2 | — |
| **GP.A.8** | Dos semanas de piloto: % automático, motivos de los excedidos, sugerencias aceptadas, y cuántos autorizados solos terminaron con vencido de más de 45 días (control de la regla) | C0 | GP.A.3 en prod | no |

### 5b. Encender el Paso 1 — los candados, en orden (medido el 2026-11-23, actualizado el 2026-11-24)

> ⛔ **«Construido» y «encendido» no son lo mismo**, y aquí hay seis candados distintos. Esta tabla es el estado
> real, medido en prod en sólo lectura. Cada renglón dice **quién lo abre**.

| # | Candado | Estado hoy | Quién lo abre |
|---|---|---|---|
| 1 | El código, en prod | ✅ desplegado en `e80e10be4` (regla, bitácora, `POST`, bandeja, pantalla) | — |
| 2 | Migración `20261120145451` | ✅ aplicada el 2026-11-20 19:44; `finance.order_authorizations` existe, **0 filas** | — |
| 3 | Llave `FINANCE_PEDIDOS_AUTORIZAR` | ✅ repartida: `credito_cobranza` + `superadmin` (regla 20) | — |
| 4 | **Permiso en Kepler (GP.A.0d)** | ✅ **aplicado el 2026-11-24 en 8 de 9** (Edgar autorizó; corrido desde `md` con `KSU=sa`). Verificado con el testigo independiente —`kepler_push` preguntándose a sí mismo— y no con la comprobación del propio script: `has_column_privilege(… 'c11','UPDATE')` da `true` en 01, 02, 03, 04, 05, 06, 07 y 08. ⚠️ **CEDIS (00) quedó fuera**: su `pg_hba` no tiene línea para `sa` desde `md` («sin cifrado»). **No bloquea nada**: CEDIS tiene **0 pedidos por autorizar y 2 TELEMARK en 90 días** (medido el 2026-11-24) | — (CEDIS: higiene, cuando haya ventana con quien administra Kepler) |
| 5 | Ensayo con ROLLBACK en el Kepler vivo | ✅ **corrido el 2026-11-24** sobre Morelia Abastos, pedido `08-1-0001473`: `permiso_c11 = true`, el `UPDATE` tocó **1 fila**, `CREADO → AUTORIZADO`, `deshecho: true`, y el control cerró con **estatus antes = después = CREADO**. El carril de escritura funciona de punta a punta sin haber escrito nada | — |
| 6 | `KEPLER_AUTORIZACION_PEDIDOS=encendida` | ✅ **encendida el 2026-11-24** en el secreto `prod/kepler-push` con `kubectl patch --type=merge` (54 → 55 llaves, ninguna perdida) y `rollout restart deploy/api`: 2 réplicas con `maxUnavailable: 0`, **sin corte de servicio**. Verificado dentro del pod (`printenv`) y con `/api/health` | — |
| 7 | Interruptor por sucursal (`kepler_push_switch`, tipo `autorizacion`) | ✅ **las 8 sucursales con permiso, encendidas el 2026-11-24 a las 11:30** (Edgar: *«activémoslo en todas las sucursales»*, por encima del piloto de GP.A.8). ⚠️ **CEDIS (00) queda apagada** porque le falta el candado 4: sin el `GRANT` la escritura fallaría y la persona vería un **error** en vez del aviso «hazlo en Kepler». La transacción revierte si no quedan exactamente 8 encendidas, si CEDIS queda encendida, o si alguna trae `tope_dia`. `tope_dia` sigue NULL en las nueve: habilita autorizar **a mano**, no el automático | — |

### 5c. ⭐⭐ La primera autorización real desde la Suite — 2026-11-24, 10:11 (Morelia Abastos)

**Los siete candados se abrieron el mismo día** y el Paso 1 pasó de «construido» a **operando en una sucursal**.
La primera decisión la tomó el PM desde la pantalla de prod, sobre el pedido `08-1-0001642` ($3,605.63, llegado
ese día), elegido por él como canario: excede el límite **por poco** y el cliente paga **a 13 días con plazo de
15**, con peor atraso de 5.

**Lo que se verificó, y con qué testigo** (ninguno es «lo que dijo la pantalla»):

| Qué | Testigo | Resultado |
|---|---|---|
| El panel no miente al sumar | aritmética sobre lo que publica | por cobrar + este pedido − límite = **el excedente que rotula**, al centavo |
| Nació la fila de la bitácora | `finance.order_authorizations` leída aparte | 1 fila: `autorizar` · estado **`escrito`** · `kepler_resultado.estado` = `escrito` · `automatica: false` · con motivo y autor |
| El pedido cambió **en Kepler** | `kepler_ods.kdm1` (réplica del vivo), no la respuesta del `POST` | `c11` = **`AUTORIZADO`** |
| Salió de la bandeja | conteo de `CREADO` en la sucursal | 9 → **8** |
| El interruptor acota de verdad | el panel, al avanzar al pedido siguiente | en otra sucursal aparece «Autorizar desde la Suite está apagado en …», con Rechazar sí disponible — **la prueba negativa, sin montarla** |

⭐ **Con esto se cierra el hueco de la regla 13**: el endpoint que escribe quedó ejercido contra base real, con el
payload de la pantalla, y la bitácora dejó de tener cero filas. Hasta ese momento «cero filas» era indistinguible
de «nadie lo usa» — y de hecho **nadie había abierto la pantalla nunca** (telemetría en 0 a 30 días).

⛔ **Los nombres de los clientes NO se escriben aquí**: el repo es público. Para identificar un caso va el folio
(`08-1-0001642`); el nombre vive en la bitácora de prod, que es donde tiene que estar.

⭐ **La segunda llegó sola, 46 minutos después**: `08-1-0001644` ($14,338.18) a las 10:57, también `escrito` /
`escrito`. Nadie la pidió como prueba — es la pantalla usándose. La bitácora pasó de 0 filas (desde que existe
la tabla) a 2 en una mañana.

**Qué sigue**: el automático es aparte: pide GP.A.3, el disparo por evento, que
**no está construido**. (El piloto de dos semanas en una sola sucursal que proponía este renglón lo levantó
Edgar el mismo día: ver §5d.)

⭐ **Quién opera de verdad este canal** (pedidos TELEMARK, medido el 2026-11-24): **Padre Hidalgo** (1,571 en
90 días), **Canindo** (1,362) y **Morelia Abastos** (859). Yurécuaro, Morelia Madero y CEDIS no tienen trabajo
vivo en este canal.

### 5d. ⭐⭐ Encendido en las ocho sucursales con permiso — 2026-11-24, 11:30

Edgar lo pidió el mismo día de la primera autorización (*«activémoslo en todas las sucursales»*), por encima del
piloto de dos semanas que proponía §5c. Antes de tocar el interruptor se midieron los tres candados **por
sucursal**, porque encender donde falta uno no deja un aviso: deja un **error** delante de la persona.

| Sucursal | Permiso en Kepler | Interruptor | Bandeja del día | Viejos, aparte |
|---|---|---|---:|---:|
| 00 CEDIS | ❌ **falta el `GRANT`** | ⛔ **queda apagada** | 0 | 0 |
| 01 Padre Hidalgo | ✅ | ✅ encendida | **5** ($110,161.85) | 4 |
| 02 La Piedad Abastos | ✅ | ✅ encendida | 0 | 2 |
| 03 8 Esquinas | ✅ | ✅ encendida | 0 | 1 |
| 04 Yurécuaro | ✅ | ✅ encendida | 0 | 0 |
| 05 Zamora Centro | ✅ | ✅ encendida | 0 | **782** |
| 06 Canindo | ✅ | ✅ encendida | **9** ($228,488.50) | 7 |
| 07 Morelia Madero | ✅ | ✅ encendida | 0 | 0 |
| 08 Morelia Abastos | ✅ | ✅ (desde las 10:08) | **3** ($33,493.71) | 6 |

**Lo que esto destrabó hoy:** 17 pedidos esperando decisión en tres sucursales, de los cuales 15 necesitan
autorización (2 son de contado) — **$372,144.06**. Dos tercios estaban en Canindo y Padre Hidalgo, donde hasta
esta mañana la pantalla sólo ofrecía Rechazar.

⛔⛔ **Corrección a §5c, por medición:** ahí escribí que los 782 pedidos viejos de Zamora *«al encender el
interruptor aparecerían todos juntos»*. **Es falso, y vale decir por qué.** El interruptor sólo gobierna la
**escritura**; la lista ya se veía. Y la regla clasifica como `aparte` todo pedido con más de
`pedidoViejoDias = 2` días sin movimiento, así que los 782 caen en **«Viejos, aparte»**, no en la bandeja del
día. Medido en la pantalla viva: **«Esperan tu decisión: 15» contra «Viejos, aparte: 802»** — y 802 es
exactamente 4+2+1+782+7+6, la suma de la columna de esta tabla. El `pedidoViejoDias = 2` no es una suposición:
sale de contar que de 1,387 pedidos de 31–60 días sólo 18 seguían vivos. **El diseño ya protegía lo que yo
declaré como riesgo.**

**Verificado con testigos independientes**, no con la salida del `UPDATE`:

| Qué | Testigo | Resultado |
|---|---|---|
| El permiso existe donde se encendió | `kepler_push` preguntándose `has_column_privilege(…'c11','UPDATE')` en los 9 Kepler, desde `md` | `true` en 8; `false` en CEDIS |
| Se escribió en el clúster correcto | `pg_control_system()` | `system_identifier = 7688376744939610156` (`pg-prod`) |
| Quedó exactamente lo pedido | la transacción revierte si no hay 8 encendidas, si CEDIS queda encendida o si aparece un `tope_dia` | 7 filas actualizadas, la verificación pasó |
| **La API corriendo lo ve** | la pantalla de prod, en una sucursal que antes decía «apagado» | **Autorizar habilitado en Canindo**, sin el aviso de apagado. El interruptor se lee en cada consulta (no hay caché) |
| La bandeja no miente al contar | mi SQL contra la pantalla, por separado | 15 y 802 en los dos instrumentos |

⚠️ **Lo que NO se midió:** que una persona de Crédito y cobranza complete una decisión en una sucursal distinta
de Morelia Abastos. El carril quedó abierto y probado; **ejercido, sólo en 08** (dos autorizaciones reales, las
de las 10:11 y las 10:57). Hasta que eso pase, de las otras siete sucursales se puede decir que están
**encendidas**, no que estén **probadas**.

**Fuera de este anexo:** cancelar pedidos en Kepler desde la Suite, escribir el límite en Kepler (ALC D1-b),
y limpiar la 05 (D-A4).

**Restos de centavos:** la condición de vencido de GP.A.1 usa la regla del resto tolerado, y cerrar esos
restos en Kepler (Ajuste Abono `U-A-30`) vive en el [anexo RC](FASE_GP_ANEXO_RESTOS_DE_COBRO.md): 17 clientes
se ven morosos sólo por centavos.

---

### 5e. ⭐⭐ GP.A.3 — el motor automático: el plan, con lo medido el 2026-12-03

> **Lo abrió Edgar el 2026-12-03** («primero generemos el sistema o motor de pedidos automáticos»), al
> revisar la auditoría de la pantalla (`[GP.A.5e]`).

#### Por qué no pasa nada solo hoy, medido

| Qué se midió | Resultado | Cómo |
|---|---|---|
| ¿Alguien ejecuta el veredicto? | **No.** `decidirAutorizacion` se llama **sólo** desde `armarBandeja`, que es una lectura. El único camino que escribe es el `POST` del panel: exige usuario con sesión y graba `automatica = false` **fijo**. No hay evento ni carril que tome un `decision: 'autorizar'` y lo escriba | lectura del código |
| Decisiones de la Suite, 24-nov a 3-dic | **550, ninguna automática** (527 de `perla_garcia`, 23 de `superoot`) | `finance.order_authorizations` |
| `tope_dia` por sucursal | **NULL en 8 de 9** (sólo la 01, con 3, desde el 03-dic). Desde **D-A16** (04-dic) sin tope ya NO frena: es freno opcional | `commercial.kepler_push_switch` |
| Parámetros de la regla | `origen: 'propuesta'`: **sin firmar** por Crédito y cobranza (D-A6 abierta desde el 19-nov) | contrato |

⛔ **Y una cifra que hay que leer bien.** Con el carril encendido y sin tope, de los **826 pedidos
TELEMARK que hoy están en CREADO pasarían 0**. Eso **no es el rendimiento del motor**: la bandeja es el
**residuo**, no el flujo. 807 de esos 826 son pedidos muertos de Zamora Centro, de meses atrás.

#### El flujo real (TELEMARK, últimos 30 días, medido el 2026-12-03)

| | |
|---|--:|
| Pedidos, sin cancelados | **1,557** · $24,288,513 |
| Ya salieron de CREADO | **1,543 (99.1 %)** |
| Siguen en CREADO | 14 |
| Ritmo | **~60 por día hábil** (95 el 2-dic, 81 el 1-dic, 78 el 30-nov) |
| Sucursales | sólo **01** (652), **06** (482) y **08** (423) |
| Clientes distintos con pedido | 333, de los cuales **116 (34.8 %) sin límite en Kepler** |

**Eso es el trabajo que el motor quita: 60 autorizaciones a mano por día hábil, ~1,300 al mes.** Hoy las
hace una persona, pedido por pedido, y el 99.1 % termina autorizado igual.

#### Lo que el motor cambia, y lo que no

La simulación de §2.3 (2,746 pedidos, 60 días) dice que **19.8 % estaban dentro del límite** — ése es el
techo de lo que pasaría solo, y es un techo porque esa simulación no sumaba los otros pedidos abiertos ni
miraba lo vencido. Sobre 60 al día, **~12 pedidos diarios dejarían de pedir un clic**.

⭐ Pero el valor mayor no es la velocidad, es el **control**: hoy se autoriza a mano **el 70 % del importe
por encima del límite** ($24.7 M en 60 días), y **$10.9 M de eso a clientes con algo vencido de más de 45
días**. El motor no cambia esa decisión —la sigue tomando Crédito y cobranza— pero deja de competir con
ella: lo que cabe pasa solo, y la persona se queda sólo con lo que de verdad pide juicio.

#### Los bloques

| # | Resultado | Capa | Depende | ¿Escribe? |
|---|---|---|---|---|
| **GP.A.3.a** | **El carril por evento**, copiando el patrón canónico (`MiradaAlAviso` + `PgListenService`, como `CarteraPorEventoService` y `ExistenciaPorEventoService`): cola propia, persistente, sólo en el worker, apagable por variable. **Dos disparos:** (1) un pedido TELEMARK nace `CREADO`; (2) la cartera del cliente cambia —el mismo aviso `cartera_sucia` que ya existe—, que **re-evalúa los pedidos suyos que esperan**. Sin el segundo, un pedido detenido por deuda no pasa nunca aunque el cliente pague (Edgar, 2026-11-20) | C2 | GP.A.2 | no (sólo decide) |
| **GP.A.3.b** | **La ejecución**: lo que la regla manda `autorizar` se escribe con el adaptador de GP.A.2, con `automatica = true` y la foto de la regla en la bitácora. Respeta el tope del día y el interruptor por sucursal. Idempotente y con candado: un pedido nunca se escribe dos veces | C2 | GP.A.3.a | ⛔ sí: contra base real con el payload real |
| **GP.A.3.c** | **El aviso a Crédito y cobranza** por cada pedido autorizado solo (Edgar, 2026-11-20), con la liga para regresarlo (D-A7, ya construido en GP.A.5e) | C2/C3 | GP.A.3.b | no |
| **GP.A.3.d** | **Encender con tope**, una sucursal primero, con el reporte previo (`ops/prod/reporte-autorizacion-automatica`) mandado a Crédito y cobranza antes de cada empuje | C0 | GP.A.3.b en prod | sí (interruptor) |
| **GP.A.3.f** | **«Pasaron solos»: el historial de lo autorizado por la regla**, visto o no, con su estado de hoy en Kepler (cancelado, facturado, embarcado) y el saldo de su factura. Un botón «Pasaron solos (n)» bajo el título de `/finanzas/cartera/por-autorizar` que abre la lista; `GET finance/autorizacion-pedidos/automaticos/historial` (30 días, 90 a lo más) | C2/C3 | GP.A.3.c | no (sólo lee) |

#### Las compuertas, y cuál es la que de verdad frena

1. El código de GP.A.3.a/b — **se construye** (es este plan).
2. **`tope_dia` por sucursal** — hoy NULL en las nueve. Es un número, no código: lo decide quién acepta el riesgo.
3. **Los parámetros firmados** (D-A6) — Crédito y cobranza, abierta desde el 19-nov.
4. ⭐ **Los límites de crédito en Kepler** (D-A5, abierta desde el 19-nov). **116 de 333 clientes con pedido
   en 30 días no tienen límite capturado**: sin límite la condición 1 falla siempre y ese cliente no puede
   pasar solo, por bien que pague. Es la compuerta que más rendimiento devuelve y **no es de desarrollo**.

---

### 5f. ⭐⭐ El motor completo: un solo carril que SANEA antes de decidir (Edgar, 2026-12-03)

> **El pedido, textual:** *«necesito que estructures un motor adecuado a las necesidades; Kepler no deja
> pasar algunos porque tienen facturas pendientes por centavos o pesos, y si seguimos así Kepler se verá
> afectado. Necesito que analices la estructura resolviendo la necesidad de los dos sistemas y un sistema
> completo.»*

#### El defecto de fondo: la Suite TOLERA lo que Kepler EXIGE

Hoy los dos sistemas miran la misma cartera y sacan veredictos distintos:

| | La Suite | Kepler |
|---|---|---|
| Una factura viva por $0.37 que ya tuvo cobro | la ignora para decidir (`esRestoDeFactura`, D-R1 $10) | **sigue abierta**: el cliente debe, aparece vencido y su pedido se frena |

Esa tolerancia era correcta como **primer auxilio** —sacó a 17 clientes de la lista de morosos sin escribir
nada—, pero como estructura es un parche: **la Suite se perdona a sí misma un saldo que el ERP sigue
cobrando.** El resultado es divergencia, y la divergencia crece.

#### Lo medido el 2026-12-03

| Qué | Resultado |
|---|---|
| Facturas vivas por ≤ $10 que ya tuvieron cobro | **273**, **$195.14**, 144 clientes |
| Clientes **morosos sólo por el resto** | **40** — eran **17** el 24-nov: **+135 % en 9 días** |
| Clientes activos de telemarketing (pedido en 30 días) con resto | **110 de 333 (33 %)**, $160.30 entre todos |
| De los 214 con algún vencido, frenados **sólo por centavos** | **31** |
| Ajustes Abono escritos por la Suite | **0**, con `KEPLER_AJUSTE_ABONO_ESCRITURA = encendida`, la 08 con el interruptor en `true` y la llave repartida desde el 25-nov |

⭐ **Un tercio de la cartera activa de telemarketing arrastra centavos, y todo el problema son $195.** No
es dinero: es **ruido que apaga la señal de crédito de los dos sistemas**.

#### El motor, en un solo carril ordenado

⛔ **No son dos motores en paralelo.** Si el que cierra restos y el que autoriza pedidos corren sueltos, el
segundo decide sobre una cartera que el primero está por cambiar: autorizaría tolerando un resto que diez
segundos después ya no existía, o lo mandaría a la bandeja por un centavo que ya se cerró. **Sanear es un
paso del motor, no un vecino suyo.**

```
DISPARO (tres orígenes, ninguno un reloj)
  · nace un pedido TELEMARK en CREADO
  · cambia la cartera del cliente (el aviso `cartera_sucia` que CXC.21 ya emite: un cobro, una nota, un ajuste)
  · aparece un resto nuevo
        |
1 · SANEAR - este cliente trae restos de hasta $10 con cobro previo?
        si  -> Ajuste Abono U-A-30 en Kepler (GP.R.3, ya construido), bajo su interruptor y su tope,
               y se espera a que el ODS lo refleje antes de seguir
        no  -> sigue
        |
2 · DECIDIR - la regla (GP.A.1) sobre la cartera YA SANEADA
        |
3 · EJECUTAR - CREADO -> AUTORIZADO con automatica = true (GP.A.2), bajo tope del dia
        |
4 · AVISAR - a Credito y cobranza, con la liga para regresarlo (D-A7)
        |
    lo que no pasa queda en la bandeja CON SU MOTIVO - y ahora el motivo es real, no centavos
```

#### Las cinco reglas de estructura que esto fija

1. ⭐⭐ **Sanear antes de decidir, siempre.** El motor no se perdona un saldo: lo **resuelve en Kepler** para
   que los dos sistemas vean lo mismo. Después decide.
2. ⭐ **La tolerancia deja de ser una política y pasa a ser un plan B declarado.** `esRestoDeFactura` sólo
   actúa cuando el saneo **no se pudo hacer** (resto mayor al tope, interruptor apagado, escritura
   rechazada), y entonces la bandeja lo dice con todas sus letras: «ignoré $0.37 porque no pude cerrarlos».
   Nunca en silencio (ADR-056).
3. **Una sola cola, un solo orden.** Dos escrituras a Kepler (`U-A-30` y `c11`) por el mismo adaptador, la
   misma familia de interruptores y la misma forma de bitácora. Un pedido no se decide mientras su cliente
   tenga un saneo en vuelo.
4. **Cada paso es idempotente y reversible por separado.** El ajuste por su referencia propia y por «la
   factura todavía debe exactamente ese resto»; la autorización por `WHERE c11 = 'CREADO'`. Si el paso 3
   falla, el paso 1 **no se deshace**: cerrar un resto es correcto por sí mismo.
5. ⛔ **Ningún paso del motor termina en un humano por defecto.** El humano es la excepción (lo que excede,
   lo bloqueado, lo que pide juicio), no el eslabón que hace avanzar la cadena. *Cifra que lo justifica: los
   dos carriles anteriores se declararon construidos, se encendieron, y midieron **cero** porque su último
   paso era un clic que nadie dio: 550 decisiones sin una automática, y 0 ajustes en 8 días con los cuatro
   candados abiertos.*

#### Qué gana cada sistema

| | Qué gana |
|---|---|
| **Kepler** | Deja de arrastrar 273 saldos sucios. Su propia pantalla de Autorización vuelve a dejar pasar a los 31 clientes que frena por $160. Su cartera, su estado de cuenta y su cola de cobranza dejan de llamar moroso a quien no lo es |
| **La Suite** | Puede autorizar sola **sin perdonarse nada**: la condición 3 deja de necesitar excepción, porque ya no hay resto que excusar |
| **Crédito y cobranza** | Se queda con lo que de verdad pide juicio. Hoy autoriza a mano ~60 pedidos por día hábil, y el 70 % del importe por encima del límite |
| **Contabilidad** | Recibe la póliza mensual del redondeo que Kepler no hace (D-R2, §3.3 del anexo RC) |

#### ⛔ Los tres riesgos que esto NO resuelve, y hay que decirlos antes de encender

1. **El insoluto ante el SAT (D-F10).** El Ajuste Abono **no timbra**: la factura queda saldada en Kepler y
   **sigue debiendo sus centavos ante el SAT**. Medido el 25-nov: **220 de 260 restos son facturas PPD con
   CFDI**. El motor lo declara por ajuste (`cfdi_insoluto`, ya construido), pero cerrarlo es otro documento y
   otra decisión. ⬜ **Contabilidad / Fiscal.** Si la respuesta es «con nota de crédito», el paso 1 del motor
   cambia de documento, no de forma.
2. **Nuestra escritura imita a la de Kepler, y nadie lo ha confirmado del otro lado.** Las cinco tablas no
   tienen disparadores: lo que la aplicación de Kepler hace al postear un ajuste (acumulados, póliza) no se
   ve escribiendo desde afuera. Lo único que distingue «es igual» de «se le parece» es mirar a alguien de
   Crédito y cobranza capturar **un** Ajuste Abono a mano mientras se observa el antes/después por `xmin`.
   Sigue pendiente desde el 25-nov.
3. **Los límites que no existen.** **116 de 333 clientes con pedido en 30 días no tienen límite en Kepler**
   (D-A5, abierta desde el 19-nov). Sanear centavos no los desbloquea: sin límite, la condición 1 falla
   siempre. Son dos problemas distintos y el motor necesita los dos resueltos para rendir.

#### Orden de construcción

| | Qué | Por qué va aquí |
|---|---|---|
| 1 | **GP.A.3.a — el carril por evento**, con los tres disparos y los pasos 1→4 encadenados | Es la pieza que falta en los dos lados. Copia el patrón canónico (`MiradaAlAviso` + `PgListenService`), no inventa uno |
| 2 | **GP.R.4 — el saneo como paso 1**, reusando `ajuste-abono.service` tal como está | Ya construido, encendido y sin usar: engancharlo cuesta poco y limpia 273 saldos |
| 3 | **GP.A.3.b — la ejecución** con `automatica = true` y tope | Depende de que el paso 1 ya corra: autorizar sobre cartera sucia es el defecto que estamos quitando |
| 4 | **GP.A.3.c — el aviso** por cada pedido autorizado solo | Edgar, 2026-11-20 |
| 5 | **GP.A.3.d — encender**, una sucursal y un tope chico, con el reporte previo a Crédito y cobranza | El canario se mira, no se supone |

---

### 5g. ⭐⭐ GP.A.3.b y GP.A.3.c — la ejecución y el aviso (construidos el 2026-12-03)

> **El pedido, textual:** *«activemos y empujemos. generemos un sistema de alertas para crédito y
> cobranza de los pedidos que pasan automáticamente».*

Con `[GP.A.3.a]` el carril ya decidía al llegar el dato, pero su último paso era un registro que decía
«esto NO se ejecuta todavía». Este bloque cierra los dos eslabones que faltaban: **escribir** y
**avisar**.

#### GP.A.3.b — autorizar sin una persona

No es un escritor nuevo. Usa **el mismo camino que el panel**: la misma bitácora
(`finance.order_authorizations`), el mismo adaptador a Kepler, la misma forma de cerrar la fila. Lo
único distinto es quién lo pidió, y eso queda escrito donde ya existía la columna para decirlo:
`automatica = true`, `created_by = 'carril-automatico'`. Es §5f regla 3 —una sola cola, un solo
orden— aplicada en vez de enunciada.

**Dos candados que no estaban en el plan y resultaron necesarios al construirlo:**

| | Qué impide | Por qué hace falta |
|---|---|---|
| **Se vuelve a leer y a decidir antes de escribir** | ejecutar un recuerdo de una decisión | entre que el carril planeó y esta llamada escribe pueden pasar segundos en los que el cliente cargó otro pedido o venció una factura. Si al releer la regla ya no dice `autorizar`, **no se escribe nada** |
| **No se autoriza dos veces el mismo pedido** | una fila y un aviso por pasada hasta que la ingesta alcance | ⭐ **el ODS tarda en reflejar el `c11 = 'AUTORIZADO'` que acabamos de escribir**, así que la pasada siguiente (30 s después) vuelve a ver el pedido CREADO. El candado es la **bitácora**, no el ODS |

⛔ El segundo es el que no se ve en un diagrama y sí en producción: el adaptador es idempotente contra
Kepler, pero esa idempotencia cuida al ERP, **no a la bitácora ni al aviso**. Son dos candados
distintos y hacen falta los dos.

#### GP.A.3.c — el aviso a Crédito y cobranza

⭐⭐ **La cifra que decidió el canal, medida en prod el 2026-12-03:** de las **14 personas** que pueden
autorizar pedidos, **12 no tienen correo capturado** — y **las dos de `credito_cobranza` (Gloria Vera
y Paula Alanis) son dos de esas 12**.

> Un sistema de alertas por correo se habría declarado construido, encendido, y habría entregado
> **cero** justo a quien le toca. Y el tablero lo habría pintado como entregado. Es exactamente la
> forma de falla de los dos carriles anteriores de esta fase, con otro disfraz.

Por eso el aviso tiene **dos canales y el principal no es el correo**:

| | Canal | Qué lo hace confiable |
|---|---|---|
| 1 | **La pantalla** — la banda de `/finanzas/por-autorizar` | La entrega **siempre ocurre**: la fila existe desde que se autorizó, no depende del correo de nadie ni de que el SMTP esté arriba, y no se evapora si en ese segundo nadie tenía la pantalla abierta (el defecto que fundó `[VEC.4]`) |
| 2 | **El correo** | A quien sí lo tiene, más los de `AVISO_AUTORIZACION_CORREOS` — un **parámetro configurable**, que es lo que deja avisarle a Crédito y cobranza **hoy** sin esperar a que alguien capture 12 correos |

⛔ **Y no hay tabla nueva.** El hecho ya vive en `finance.order_authorizations`; una segunda tabla de
«avisos» sería una segunda verdad que envejece. La migración `20261203141732` agrega sólo lo que la
bitácora todavía no sabía: **si el aviso salió** (`avisado_at`, `aviso_resultado`) y **si alguien lo
vio** (`visto_at`, `visto_by`). Son dos hechos distintos y confundirlos es cómo un tablero empieza a
decir que todo está atendido.

⛔ **Lo que no se pudo entregar se escribe** (ADR-053): «sin correo capturado», «SMTP apagado» o el
error del servidor quedan en `aviso_resultado` como `omitido` o `fallo`, con su motivo y con los
nombres de quienes no lo recibieron. Nunca como enviado.

#### Cómo se verificó

| | Resultado |
|---|---|
| Pruebas | **73 verdes**: 16 del texto del aviso, 14 de la entrega, 28 de la decisión (7 nuevas de `autorizarAutomatico`), 15 del carril (5 nuevas de la ejecución) |
| Mutantes | **10 rotos a propósito, 10 en rojo**: no revalida la regla · no mira si ya autorizó · ignora el interruptor · nace con `automatica = false` · avisa con el SMTP apagado · «sin correo» cuenta como enviado · avisa lo rechazado como autorizado · marca avisado dos veces · el aviso tira la pasada · un pedido que revienta mata la pasada |
| SQL contra prod | `QUIEN_PUEDE_SQL` devolvió **14 personas** (una más que mirando sólo `users.role_name`: el permiso llega por tres vías) y `LEER_SQL` resolvió nombre, límite y comprometido sobre filas reales |
| Typecheck | `libs/contracts`, `libs/finance` y `apps/view`: sin errores propios |

#### ⛔⛔ Lo que encontró la primera pasada EN VIVO, a los 30 segundos

El carril llegó a prod a las 15:39 del 2026-12-03 y su primer renglón de registro fue:

> *«no hay ningún carril de autorización configurado: nada que recorrer»* — con **nueve** renglones
> en `commercial.kepler_push_switch`.

**Causa:** `CARRILES_SQL` y `FIRMA_SQL` salían por el pool crudo (`KNEX_NEW_DB`), que no lleva
`app.tenant_id`. Las dos tablas que leen tienen **RLS forzado** (`relforcerowsecurity = true`,
política `tenant_id = current_tenant_id()`), así que devolvían **cero filas y ningún error**.

⭐⭐ **Y las dos se habían ejercido contra prod antes de empujar.** Por `pgprod.sh`, que entra como
`postgres` — **superusuario, que SALTA el RLS**. De ahí la regla que deja este bloque: *ejercer un
SQL con una conexión de otros permisos que la que lo va a correr no lo prueba, **lo absuelve***.

**El arreglo no es acordarse: es quitarle la conexión cruda al servicio.** Lo que no está no se puede
usar por error. Las dos consultas pasan ahora por `TenantKnexService`, y la prueba lleva un falso
`knex` crudo que **anota** cada consulta y exige que esa lista quede vacía (mutante verificado en
rojo).

⭐ **Lo que este defecto dice a favor del diseño:** el carril midió cero **y lo declaró**. Si hubiera
callado —como los dos carriles anteriores de esta fase— habría medido cero para siempre sin que nadie
se enterara. Es §5f regla 5 cobrando su primera factura, en 30 segundos.


#### ⛔ Lo que esto NO resuelve, y hay que decirlo

1. **El saneo (`GP.R.4`) sigue sin engancharse.** La pasada lo **declara con su cifra** en cada vuelta
   en vez de callarlo. Para *nuestra* decisión no cambia nada —la regla ya ignora los restos de hasta
   $10 (D-R1)—, pero el otro lado sigue abierto: la pantalla de Kepler sigue frenando a esos 31
   clientes por $160.
2. **Los 12 correos sin capturar.** El parámetro `AVISO_AUTORIZACION_CORREOS` lo rodea, no lo arregla.
3. ~~**El `tope_dia` sigue en NULL en las 9 sucursales.**~~ **Resuelto el 2026-12-04 por D-A16**, al revés de como
   se esperaba: en vez de ponerle un número a cada sucursal, Edgar quitó el requisito —«no hay tope mientras haya
   saldo disponible»—. Sin tope el automático ahora corre. Lo que queda: la **01** conserva su tope de 3.


### 5h. ⭐ GP.A.3.e — «Sin límite»: la lista de D-A5 se vuelve una pantalla (2026-12-04)

> Pedido de Edgar: *«que se vea como pantalla en la suite. recuerda que deben ser pedidos de no más
> de 7 días anteriores, ya que enviaríamos pedidos viejos»*.

**Qué es.** `/finanzas/cartera/limites`, cuarto segmento de Cartera («Sin límite»). Lista los clientes
de crédito a los que les falta el límite en Kepler, que es la razón #1 por la que el motor automático
dice que no: la condición 1 de `decidirAutorizacion` manda a bandeja todo pedido cuyo cliente no tenga
límite, así que **ninguno** de sus pedidos puede pasar solo.

**La regla de los 7 días, contestada.** Ya está cubierta, y con más margen del que se pidió: el
parámetro es **`pedidoViejoDias: 2`**, no 7, y lo aplican todos los caminos que deciden. No hizo falta
tocar nada; lo que sí se hizo fue dejarlo dicho acá, para que no se vuelva a preguntar.

#### Las cinco preguntas, contestadas ANTES de maquetar (skill `diseno` §0b)

| # | Pregunta | Respuesta |
|---|---|---|
| 1 | **Qué ve al entrar, y en qué orden** | El veredicto en cifras —cuántos clientes y cuántos pedidos no pueden pasar solos—, después la lista **ordenada por actividad** (quien más pide primero), no por clave ni por nombre: el que más rinde arreglar es el que más pedidos trae |
| 2 | **Qué NO ve** | Los clientes de **contado**. Su límite en cero es correcto, no es un hueco. ⛔ Pero **se cuentan y se declaran** en la nota del universo, para que nadie lea la lista como si se hubiera quedado corta (ADR-056) |
| 3 | **Qué accesibilidad necesita** | La sucursal se **nombra**, nunca se numera. La búsqueda es el canónico `coincideMultiToken` (`[BU.6]`), multi-token y sin exigir tildes, sobre un texto que lleva la clave, el nombre **y la sucursal en sus dos escrituras**: quien busca conoce la plaza, no el «07» |
| 4 | **Está ligada a otro proceso** | Sí, a «Por autorizar»: cada fila abre los pedidos detenidos de esa sucursal. Es la causa de lo que ahí se ve |
| 5 | **Este proceso la debe ver** | Sí, y con el permiso que **ya está repartido** (`FINANCE_PEDIDOS_AUTORIZAR`, 14 personas). ⛔ Una clave nueva por módulo pediría migración y re-login sin dar nada, y es lo que deja un módulo desplegado sin producir ni una fila (regla 20) |

⛔ **Por qué NO vive dentro de «Por autorizar».** Esa pantalla contesta *«¿qué pedidos decido hoy?»*.
Una lista de clientes no cabe en esa frase: meterla ahí sería **conflación**, y la cura de la
conflación es **partir**, no apretar (skill `diseno` §3a). La primera propuesta fue meterla ahí y
estaba mal.

⛔⛔ **Señala, no captura.** La Suite **no escribe `kdud`** (D1-b, de Edgar), así que la pantalla no
tiene ningún botón de guardar: dice dónde se captura y punto. Ofrecer un campo que no escribe sería
afirmar lo que el sistema no hace.

#### El discriminador, y su control

El 0 de `kdud.c15` **no siempre es un hueco**: un cliente de contado legítimamente no tiene límite. El
discriminador es el **plazo** (`kdud.c16`): quien tiene plazo opera a crédito, y si además tiene
límite 0, le falta el dato.

Medido en prod el 2026-12-04 (TELEMARK, 30 días, sin cancelados): de **332** clientes con pedido,
**215** tienen límite, **65** no tienen ni límite ni plazo (contado) y **52** tienen plazo con límite
0 — ésos son el hueco real.

⭐ **El control que valida el discriminador:** de los 215 **con** límite, **213 tienen plazo (99.1 %)**. ⭐ **Y el SQL dejó de ser sólo texto afirmado por una prueba: se EJECUTÓ contra prod** (sólo lectura, `system_identifier` 7688376744939610156) el 2026-12-04 a las 10:46, con el SQL leído del propio servicio: **332 clientes · 215 con límite · 213 de ésos con plazo (99.1 %) · 65 de contado · 52 el hueco**. Las once pruebas del servicio afirman sobre el TEXTO del SQL y **ninguna lo había corrido**: así se cazó que el conteo de contado publicado era **64 y son 65** (215 + 65 + 52 = 332 cierra; con 64 no cerraba).
Límite y plazo van juntos, así que «plazo sin límite» es una anomalía, no un diseño.

⛔ **Y la salida fácil sigue descartada:** ninguno de los 52 tiene el límite capturado en otra
sucursal, así que **no se arregla propagando** — hay que decidir un monto, y eso es de Crédito.

#### Lo que se verificó, y con qué

- **259 pruebas verdes**: 6 del contrato, 223 de `finance`, 16 de la pantalla, 14 de `remitente`.
- **4 mutantes en rojo verificados**, uno por cada afirmación que importa: inventarse la frescura,
  colarle una conexión de más al servicio, volver al `.includes()` propio, y quitarle el nombre de la
  sucursal al texto buscable. *Un gate sin prueba negativa es una intención.*
- ⭐ **La frescura es la MISMA que la de la bandeja** (`fuenteCartera` + `freshness` de
  `CustomerLedgerService`), y hay una prueba que lo exige **por identidad**: dos medidas distintas del
  mismo ERP se contradicen en cuanto una se atrasa, y entonces no se sabe cuál creer.
- ⛔ **Todo por `TenantKnexService`, nunca por el pool crudo.** `kepler_ods` tiene RLS forzado y una
  conexión sin `app.tenant_id` devuelve **cero filas y ningún error** — el defecto que el 2026-12-03
  dejó al carril midiendo cero sin que nada fallara. Una prueba de aridad cae si alguien le inyecta
  otra conexión.
- `check:pantalla`, `check:tokens`, `check:tables`, `check:estilos`, `check:templates`, `check:motion`,
  `check:cifra`, `check:teclado`, `check:busqueda`, `check:track`, `check:provenance`: **0 fallas nuevas**.

#### Tres defectos que las compuertas del repo NO vieron

⭐ Los tres estaban en código **ya commiteado localmente y a punto de salir**, y los tres los encontró
un instrumento distinto del que se suele correr:

1. `ngc --noEmit` → **`p-confirmDialog` con mayúscula**. El selector de PrimeNG es `p-confirmdialog`
   (57 usos en el repo contra 1). `check:pantalla` no lo ve.
2. `ngc --noEmit` → **`app-freshness-pill` sin su input requerido `measures`** (NG8008). Tampoco lo ve
   `check:pantalla`, y `check:templates-types` sólo mira lo **commiteado**.
3. `check:tokens` → **9 tokens inexistentes** (`--fs-1/2/3/5`, `--sp-7`). La escala de tipografía de
   `tokens.css` es **nombrada** (`--fs-sm`, `--fs-h1`…), no numerada: cada una de esas nueve
   declaraciones **se caía en silencio**.

#### Lo NO MEDIDO, declarado

- **Nivel A** (teclado real, `forced-colors`, zoom, lector de pantalla): no hubo pantalla viva.
- ⚠️ **El spec de la pantalla no puede importar el componente.** `@oxc-project/runtime` no está ni en
  `node_modules` ni en el lockfile, así que **todo** spec de `apps/view` que importe un componente muere
  al resolver el import. Verificado con un spec **pre-existente**: es ajeno a este cambio, no suyo. Por
  eso la función pura vive en su propio archivo y el resto del spec lee la **fuente** — y eso también
  arregló un instrumento roto: el `toString()` de la clase **no trae el decorador**, así que las
  aserciones sobre la plantilla pasaban **en falso** (2 de 10).


## 6. Por qué va antes de E3

1. **Es el primer uso del carril de escritura de E3, con lo mínimo:** una columna, sin cantidades, sin
   borrar renglones, sin recálculo. Si el permiso, el interruptor o la idempotencia fallan, se ve aquí.
2. **Comparte sólo un bloqueo con E3 (GP.12.0e).** No necesita al dueño de piso ni las carretas.
3. **Destraba lo que E3 surte:** sin autorizar no hay surtido.
4. **Tiene dinero medido** ($3.1 M vencido a más de 45 días); E2 no tiene métrica.

⛔ **Cupo:** hay **8 fases 🔨 contra un tope de 4**. EA es una etapa de GP, no una fase nueva, pero
construirla pasa GP a 🔨. Si se abre, **reemplaza a E2 como siguiente etapa**.

---

## 7. Decisiones

| | Pregunta | Recomendación | Estado |
|---|---|---|---|
| **D-A1** | ¿La autorización pasa de Kepler a la Suite? (revierte COT.7 D1; amplía ADR-117 a `AUTORIZADO`) | Sí | ✅ **Firmada por Edgar el 2026-11-20** como enmienda de ADR-117 (`02_DECISIONES_ARQUITECTURA.md`): la Suite escribe CREADO→AUTORIZADO y Crédito y cobranza puede regresarlo (AUTORIZADO→CREADO). Falta el permiso GP.A.0d, que corre el PM |
| **D-A2** | ¿Quién autoriza lo que no pasa la regla? | Crédito y cobranza, por sucursal | ✅ **Edgar, 2026-11-19:** Crédito y cobranza; **si no, Dirección General** (rol `direccion`) |
| **D-A3** | ¿Lo que está dentro del límite se autoriza solo? | — | ✅ **Edgar, 2026-11-19:** sí, siempre avisando a Crédito y cobranza |
| **D-A4** | ¿Qué pasa con los pedidos viejos (los 782 de la 05)? | — | ✅ **Edgar, 2026-11-19:** *«evitarlos si ya tienen mucho tiempo»*: no se autorizan ni entran a la bandeja del día; se listan aparte (§3.1, condición 7). Sigue abierta para Finanzas la pregunta de si esa mercancía salió (§2.2) |
| **D-A5** | Los clientes sin límite (724 pedidos): ¿contado o límite sin capturar? | Pregunta para Crédito y cobranza; mientras tanto, sin límite = bandeja | ⬜ Crédito y cobranza |
| **D-A6** | Los parámetros de la regla: la gracia sobre el plazo (propuesta 15 días), el umbral de «vencido viejo» (propuesta 45 días) y la condición de candidato a subir | Que los fije Crédito y cobranza como parámetros configurables en la Suite, no en el código | ⬜ Crédito y cobranza |
| **D-A7** | ¿Crédito y cobranza puede regresar un pedido autorizado solo, mientras siga `AUTORIZADO` (antes de surtirse)? | Sí, con motivo | ✅ **Edgar, 2026-11-19:** sí, Crédito y cobranza tiene esa autoridad |
| **D-A8** | ¿Se contrata Buró de Crédito o Círculo de Crédito? | Primero lo gratis y de casa (listas del SAT y pedir RFC al renovar); el buró sólo si después de 2 semanas de piloto Crédito y cobranza dice que le falta información para los excedidos sin historial (306 pedidos en 60 días) | ⬜ Edgar (costo y contrato) |
| **D-A9** | «Si no, Dirección General»: ¿sube sólo lo que Crédito y cobranza **rechaza**, o también lo que **no atiende** en cierto tiempo? | Las dos: lo rechazado sube de inmediato, y lo que lleve más de un día hábil sin atender también, para que el pedido no se quede detenido | ⬜ Edgar |
| **D-A11** | ¿Cómo se asignan los RFC que ya tenemos (2 de CFDI + 30 candidatos de ContPAQi)? | La ficha los muestra como «RFC probable (ContPAQi)»; Crédito y cobranza los confirma con la constancia al renovar el crédito y los captura en Kepler. Que la Suite escriba `kdud` sería abrir lo que ALC D1-b cerró | ⬜ Edgar |
| **D-A12** | Los pedidos TELEMARK a **CONTADO** (la cuenta de venta de contado; 20 en CREADO, 4 de ellos de este mes fuera de Zamora Centro): ¿necesitan autorización de crédito? | No: un pedido de contado no usa crédito. Que se autoricen solos o no pasen por esta bandeja | ✅ **Edgar, 2026-11-20** («apliquémoslos»): a CONTADO no le aplican las condiciones 1–3; sale de la bandeja a su propia lista. Hoy: 6 |
| **D-A13** | Los pedidos de la **ruta vecinal** (vendedor `3V…`) capturados como TELEMARK: hoy son **49 de los 64** que vería la bandeja, todos de Zamora Centro y nunca facturados | Mandarlos a «aparte» con la etiqueta «ruta vecinal», no a la bandeja del día | ✅ **Edgar, 2026-11-20** («apliquémoslos»): condición 8 de la regla; ni automático ni bandeja. Hoy: 605 de los 789 de aparte |
| **D-A14** ~~vigente~~ **· reemplazada por D-A16 el 2026-12-04** | ¿Un interruptor para autorizar a mano y otro para el automático, o el mismo? | El mismo renglón `autorizacion` de `kepler_push_switch` por sucursal: **encendido = la Suite puede autorizar a mano**; el automático necesitaba además un **tope del día**. ⛔ **Esa segunda mitad ya no rige**: medido el 2026-12-04, el tope estaba NULL en 8 de 9 sucursales y por eso el automático **no corrió nunca** (0 de 660 decisiones en 30 días). Lo que queda vigente: nace apagado, y el tope no es 0 sino vacío o mayor que 0 (`kepler_push_switch_tope_ck`) | ✅ Claude, 2026-11-20 · ❌ superada por D-A16, 2026-12-04 |
| **D-A10** | Parámetros nuevos: «pedido viejo» y «crédito por renovar» (propuesta 12 meses sin revisión) | «Pedido viejo» = **más de 2 días en CREADO** (antes 30, sin medir). Medido el 2026-11-20 en prod: de los TELEMARK capturados hace 0–1 días quedan en CREADO 0 de 115; desde el 2º día, un 1 % que ya no baja (2 de 121 a los 2–3 días; 18 de 1,387 a los 31–60): todo lo que se autoriza se autoriza el mismo día o al siguiente. La ventana de «otros pedidos abiertos» que cuentan contra el crédito se separa (`abiertosHorizonteDias`, 30): un AUTORIZADO sin surtir de una semana sí compromete crédito. ⚠️ Un pedido del viernes que nadie vea hasta el lunes llega con 3 días: si Crédito y cobranza no trabaja sábado, que lo suba a 3 | 🟡 **Crédito y cobranza, 2026-11-20** (vía Edgar): los 6 de contado del reporte «eran viejos y no debían pasar» → 2 días medido; falta que lo fijen como parámetro suyo (junto con D-A6). Crédito por renovar: ⬜ |
| **D-A15** | Edgar, 2026-12-04: *«los clientes de telemarketing que tengan saldo a favor, sus pedidos se autoricen en automático»*. ⛔ Medido ese día sobre 60 días (2,904 pedidos, saldo reconstruido A LA FECHA de cada pedido): **19 pedidos de 13 clientes** con el «por cobrar» negativo, y **7 de los 13 lo tienen en CENTAVOS** (−$0.01 a −$0.49) con pedidos de hasta $52,041.15 | **Aplicado como «el saldo a favor CUBRE el pedido»**: saldo + sus otros pedidos abiertos + éste ≤ 0 → no le aplica la condición 1 (límite), igual que a CONTADO (D-A12). Alcance medido: 2 de 2,904 pedidos (0.07 %). **Falta que Edgar decida si además se autoriza al que tiene saldo a favor SIN que cubra el pedido** (los otros 17: ahí el pedido sí usa crédito) | 🟡 **Claude, 2026-12-04** (aplicada la forma segura); la variante amplia es de Edgar |
| **D-A16** | **El automático no corría en ninguna sucursal, y la causa era el tope.** Medido el 2026-12-04: `tope_dia` NULL en 8 de 9 (sólo la 01, con 3 al día, puesto el 03-dic); sin tope la condición 6 fallaba siempre (D-A14) y las **638 fallas de la condición 6 en 30 días fueron TODAS «sin tope del día»** — **0 de 660 decisiones automáticas** | Edgar, 2026-12-04, preguntado por el número que había que ponerle a 06 y 08: ***«no hay tope mientras haya saldo disponible»***. **El tope del día deja de ser requisito**: `null` pasa de significar «no corras» a «sin tope», y el tope queda como freno OPCIONAL que se respeta si alguien lo configura. El freno de verdad son las condiciones 1-3 (límite, comprometido, vencido), que ya no dejan pasar un pedido al que al cliente no le alcanza; a CONTADO (D-A12) y al cubierto por su saldo a favor (D-A15) no les hace falta crédito. **Alcance medido ANTES del cambio:** 17 pedidos de 30 días fallaron SÓLO la condición 6 y pasan a autorizarse solos — 10 de la 01, 5 de la 06, 2 de la 08; $291,501.45 con impuestos en 7 días, **5 como máximo en un mismo día** | ✅ Edgar, 2026-12-04 · ⬜ **falta una fila**: la 01 conserva su tope de 3 (puesto el 03-dic a las 17:55), así que ahí sí se topea. Quitarlo es un `UPDATE` de un renglón de `commercial.kepler_push_switch` y lo decide quien lo puso |

---

## 8. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-14 | **GP.A.3.f 🧪: un pedido que pasó solo y ya se vio no salía en ninguna pantalla** (Edgar: «pasaron dos pedidos en automático y no hay rastro»). Medido en prod, sólo lectura: los dos automáticos de 30 días son de la 01 del 12-dic, mismo cliente y mismo importe; los marcó vistos Crédito y cobranza, y desde ahí la banda los soltó y «Decididos» no los trae (sólo lista lo que Kepler aún no autoriza). Uno se canceló en Kepler y el otro se facturó y sigue **sin pago**; la Suite no decía ninguna de las dos cosas. Además, la banda mandaba a regresarlos «desde Decididos», donde no aparecen: corregido. ⚠️ Abiertos: en el segundo la regla vio un límite distinto (el doble) del que Kepler tiene antes y después; y el correo del aviso no le llega a quien acusa (no tiene correo capturado). Tras la auditoría de la pantalla entera, la entrada es un botón «Pasaron solos (n)» y no una cifra de la tira (la tira es lo que espera decisión y llegaba a 5): siempre visible, dice «sin dato» si el historial no carga y «más de n» si se topa; los importes dicen «con impuestos», la sucursal se nombra, quien acusó sale con su nombre y la deuda abre la cartera del cliente. 7 pruebas del contrato, 4 de la pantalla; los mutantes (el botón sin su estado de error, la lista de decisión pintada encima) dejan 2 en rojo; la consulta, 26 ms en prod | Claude |
| 2026-12-04 | **D-A16 🧪: el tope del día deja de ser requisito del automático** («no hay tope mientras haya saldo disponible», Edgar). Reemplaza a D-A14. Cambia la condición 6 de la regla pura, el plan del carril por evento (`planearPasada`: sin tope el cupo es «todos los que mandan autorizar», no cero) y `sucursales_automaticas` del servicio, que ataba la etiqueta de la pantalla al tope. Lo medido antes: 638 fallas de la condición 6 en 30 días, **todas** «sin tope», y 0 automáticas de 660 decisiones; **17 pedidos pasan a autorizarse solos** ($291,501.45 con impuestos, máximo 5 en un día). 7 pruebas nuevas, 4 controles negativos (tope configurado que sí frena, apagada que sigue frenando, ninguna otra condición perdonada, «cupo 0 sin tope» que NO es el motivo del tope); **mutantes verificados en rojo** en los dos carriles (4 pruebas). ⛔ Falta: quitarle el tope de 3 a la 01, que no es mío |
| 2026-12-04 | **D-A15 🧪: el pedido que el saldo a favor del cliente YA CUBRE deja de pedir límite.** Pedido de Edgar («los clientes de telemarketing que tengan saldo a favor, sus pedidos se autoricen en automático»). ⛔ **Lo literal no se aplicó, y la medición dice por qué**: con el saldo reconstruido **a la fecha de cada pedido** (`kdue.c7`), 19 de 2,904 pedidos de 60 días traen el «por cobrar» en negativo, pero **7 de esos 13 clientes lo tienen en CENTAVOS** (−$0.01 a −$0.49) con pedidos de hasta $52,041.15: «tiene saldo a favor» habría autorizado $52 mil por ocho centavos. Lo aplicado es **cubrir**: saldo + otros pedidos abiertos + éste ≤ 0 → sin condición 1 (2 de 2,904 pedidos, 0.07 %). 6 pruebas nuevas, 5 de ellas controles negativos; el mutante (quitar la excepción) deja **2 en rojo**. ⭐ Y al medirlo salió **D-A16**: el automático no corre donde vive el telemarketing —`tope_dia` sólo en la **01**, NULL en **06 y 08**—, así que **0 de 645 decisiones de 30 días fueron automáticas**. ⚠️ Hallazgo aparte: `finanzas-por-autorizar.component.spec.ts` estaba **rojo en `main`** (35 de 44 fallando: el doble de la API no tenía `automaticos()` desde que se agregó la banda de GP.A.3.c); corregido, 46 de 46 | Claude |
| 2026-12-04 | **GP.A.3.e 🧪: D-A5 deja de ser una lista que se pasa por fuera y pasa a ser una pantalla** (Edgar: «que se vea como pantalla en la suite»). `/finanzas/cartera/limites`, con el permiso ya repartido y **sin botón de guardar** (la Suite no escribe `kdud`). El discriminador es el **plazo**, validado con un control (213 de 215 con límite tienen plazo, 99.1 %): son **52**, no 116. La regla de los 7 días que pidió Edgar ya estaba cubierta con `pedidoViejoDias: 2`. 259 pruebas y 4 mutantes rojos. ⭐ `ngc --noEmit` y `check:tokens` cazaron **3 defectos** que ninguna otra compuerta vio, en la pantalla de `[OBS.0.5]` que salía en el mismo empuje | Claude |
| 2026-11-23 | **Medido el estado real del «construido, no encendido», candado por candado** (prod, sólo lectura): el código **sí está desplegado** (`e80e10be4`), la migración `20261120145451` **aplicada** el 20-nov 19:44, la llave **repartida** a `credito_cobranza` (regla 20 ✔). Lo que sigue cerrado: el interruptor (**9 de 9 apagados, sin tope**), la bandera `KEPLER_AUTORIZACION_PEDIDOS` (**no existe** en los secretos de k3s) y **el permiso GP.A.0d, que nadie ha corrido** (tampoco GP.12.0e). La bitácora tiene **0 filas**: nadie ha decidido nada todavía desde la Suite. Hoy hay **808 pedidos TELEMARK en CREADO**, 782 de ellos los muertos de Zamora Centro; telemarketing de verdad, 14 capturados hoy | Claude |
| 2026-11-23 | ⭐ **Hallazgo: rechazar no servía de nada.** La bandeja leía sólo el ODS, y rechazar **no cambia nada en Kepler**, así que el pedido rechazado volvía al día siguiente idéntico, como si nadie lo hubiera visto — y «N pedidos esperan tu decisión» habría contado decisiones ya tomadas (ley 0 del estándar). Lo encontró leer el camino completo antes de encender los botones, no una compuerta. **GP.A.4b** lo cierra | Claude |
| 2026-11-23 | **GP.A.4b 🧪 y GP.A.5 🔨: el panel decide y la bandeja sabe lo decidido.** Motivo obligatorio, Autorizar y Rechazar conectados al `POST`, el doble clic no decide dos veces, y Autorizar apagado **con el nombre de la sucursal** mientras la escritura esté apagada. El tope del día deja de ser un cero dibujado. 22 ✔ contra Postgres real (SQL leído del servicio, con la migración aplicada en la base local), 28 de motor y pantalla, **4 mutantes en rojo**. `ngc --noEmit` encontró un `[maxlength]` que `check:pantalla` no ve (NG8002): corregido. ⚠️ Sin validación visual. **Falta para encender: el permiso GP.A.0d (lo corre el PM), el ensayo con ROLLBACK, la bandera y el interruptor de una sucursal piloto** | Claude |
| 2026-11-23 | **Auditoría de la pantalla, pedida por Edgar antes de encender** (§3.6c, con `auditoria-diseno` y `modern-web-guidance`). Nueve defectos **de lo que yo mismo había escrito ese día**, ninguno visto por una compuerta: el campo de motivo **ilegible en oscuro** (1.04:1, por un token inventado), **«Ya decidiste» contando lo que autorizó la regla**, **se perdía lo tecleado** (el panel ya traía `[sucio]` sin usar), el aviso del resultado **inerte** para un lector dentro de un `aria-modal`, los botones apagados sin explicar, `aria-invalid` en `true` desde que abre, el foco saltando a otro pedido, ~800 filas pintadas de una vez y sin entrada en el diccionario. Todo corregido; `check:pantalla` pasa a **«cumple las 10 reglas»**. Veredicto: **🟠 pasa con deuda** (borde del campo a 1.27:1, deuda de la suite). ⚠️ **Dos instrumentos fallaron:** `check:tokens` dio verde sobre el archivo **sin commitear**, y `ngc` volvió a cazar acentos graves dentro del `template`. Nueva contradicción nº 13 en `VALORES.md` (botón deshabilitado contra botón vivo), resuelta con el híbrido | Claude |
| 2026-11-23 | ⭐⭐ **«No le estamos dando valor a esta interfaz»** (Edgar, con una captura de prod). Tiene razón, y la auditoría del día **había afirmado lo contrario**: puso Alcance en ✓ («todo total se abre a su detalle») cuando las cuatro cifras del panel no se abren a nada. **Alcance pasa a ✗ 🔴.** Medido detrás de esas cifras: **66 facturas vivas** entre los 12 clientes que esperan, **11 con vencido**, **9 con TODO vencido** y un atraso de **111 días** — nada de eso se ve. Dos defectos de veracidad en el mismo caso de la captura: la marca **«NO USAR»** que la regla no veía (63 filas; **ya corregido**) y que el cliente tiene **tres claves** en Padre Hidalgo y debe **$114,823.94** entre dos, mientras el panel muestra $83,552.80 (**12 de 135 clientes** de la bandeja tienen clave duplicada). ⭐ Y lo que ordena el trabajo: **casi nada hay que construirlo** — `GET /:sucursal/:cliente` ya da partidas, aging, abonos y compromisos, el PDF del estado de cuenta existe y los filtros de Cartera también; el panel no los usa. Plan de 6 pasos y mapa de desglose en §3.6f | Claude |
| 2026-11-23 | **¿Se llega sin escribir la dirección?** (§3.6e, pedido de Edgar). Medido en vivo con los **78 permisos reales** del rol: **sí, en 3 clics** —Finanzas → el icono «Crédito» → «Por autorizar»—, pero ⭐ **«Mi trabajo» no avisa que hay pedidos esperando**: el registro de la portada tiene 24 colas, dos apuntan a Cartera (vencido y sobre su línea) y **ninguna es ésta**, así que los 15 pedidos de hoy ($216,750.96) sólo los ve quien se acuerde de entrar. Además, el clic en «Finanzas» aterriza en «Egresos contables», el menú lateral son iconos sin rótulo (64 px), el módulo se llama «Crédito» ahí y «Crédito de clientes» en la pantalla, y el buscador de la portada **no encuentra** «autorizar». La capa **Alcance** baja a 🟠. Propuesta de la cola, con sus dos condiciones (presupuesto de la portada y que el conteo cuadre con la pantalla), en §3.6e: **la decide el PM** | Claude |
| 2026-11-19 | Nace el anexo. Auditoría en prod (sólo lectura): qué es autorizar, la pantalla de Kepler columna por columna, telemarketing de 60 días, los 782 pedidos de Zamora Centro, lo que la Suite ya tiene | Claude, a pedido de Edgar |
| 2026-11-19 | Edgar decide D-A3 (automático dentro del límite, siempre avisando) y pide la ficha de crédito. Medido: el «Monto por Cobrar» de Kepler sigue a los pedidos abiertos, no al saldo; la regla simulada autoriza 19.8 % (control: 185 con el límite a la mitad); 70 % del importe se autorizó excedido; 37 buenos pagadores concentran $5.66 M de excedidos; $3.1 M vencido a más de 45 días. Nuevos GP.A.3 a GP.A.8 y D-A6, D-A7 | Claude |
| 2026-11-19 | Edgar decide D-A2 (Crédito y cobranza; si no, Dirección General), D-A4 (evitar los pedidos viejos) y D-A7 (Crédito y cobranza puede regresar un autorizado solo), y pide el aviso de renovar o subir el crédito y un análisis externo. Medido: 73 de 366 clientes con RFC propio, 0 en listas del SAT; el RFC genérico aparece en la lista 69 (falso positivo controlado). Nuevos §3.4, §3.5, GP.A.6b a GP.A.6d y D-A8 a D-A10 | Claude |
| 2026-11-20 | **Crédito y cobranza: los 6 de contado del reporte «eran viejos y no debían pasar».** Tenían razón: el umbral de 30 días era una propuesta sin medir. Medido: un pedido TELEMARK se autoriza el mismo día o al siguiente; lo que sigue en CREADO después es un 1 % fijo, muerto. «Pedido viejo» pasa a 2 días (D-A10) y la ventana de pedidos abiertos que cuentan contra el crédito queda en 30, aparte. Reporte antes → después: al encender pasaban 6 → 0; a Crédito y cobranza 9 → 1; aparte 789 → 801 (corridas de las 14:17 y 16:02) | Claude |
| 2026-11-20 | **GP.A.2: la decisión, de punta a punta en el servidor.** Bitácora, interruptor y llave (migración `20261120145451`), servicio y endpoint. Edgar: «apliquemos una simulación con la BD de producción» → la migración real y las verificaciones corren en una transacción de pg-prod que se deshace. **La 1ª corrida falló en prod** (el tope 0 que sembraba lo prohíbe `kepler_push_switch_tope_ck`; la base desechable no tenía esa restricción): D-A14 pasa a «sin tope = sólo a mano». 2ª corrida: 19 de 19, control con otra conexión: prod idéntica | Claude |
| 2026-11-20 | Edgar: «cuando me digas que está todo listo, sólo es empujar, dame el reporte de los pedidos que pasarán en automático para avisar a Crédito y cobranza». Nace `ops/prod/reporte-autorizacion-automatica`: corre `leerBandeja` y `armarBandeja` contra prod en sólo lectura. Hoy: al empujar, **0** (interruptor apagado en todas las sucursales); al encender, **6** (los 6 de venta de contado, $62 mil); 9 a Crédito y cobranza; 789 aparte. Es lo mismo que la simulación hecha a mano esa mañana | Claude |
| 2026-11-20 | **GP.A.2 🔨**: regla, sentencia, adaptador y ensayo con ROLLBACK, sin conectar a ningún módulo todavía. Sigue la bitácora (migración), el servicio y el permiso GP.A.0d | Claude |
| 2026-11-20 | Edgar: «cuando se deposite y haya diferencia, ¿el sistema lo detectará, generará el abono y el pedido pasará a automático?». El circuito: depósito visto en el banco (en prod) → cobro capturado en Kepler (**manual**: la Suite no escribe cobros) → cartera por evento (en prod) → resto ≤ $1 tomado como pagado (hecho) y cerrado con Ajuste Abono (GP.R.4, por construir) → **re-evaluar los pedidos del cliente al cambiar su cartera**: disparo nuevo de GP.A.3, que faltaba en el diseño | Claude |
| 2026-11-20 | **Edgar firma la enmienda de ADR-117 (D-A1)**. Queda un solo bloqueo externo para escribir en Kepler: el permiso `UPDATE (c11)` de GP.A.0d, que pide la contraseña de superusuario | Claude |
| 2026-11-20 | Edgar: «dime qué pedidos pasarán automáticamente al soltar… y que les aparezca una notificación cada que se autoriza en auto un pedido». Al soltar, ninguno (no hay escritura ni disparo todavía). Simulado con la regla real: hoy pasarían solos 6, todos de CONTADO; 9 le tocan a Crédito y cobranza. El aviso pasa de agrupado a **uno por pedido**. Las facturas de ticket sin abono (2,794, $2.16 M) son todas de antes de junio: depuración de una vez con el Ajuste Abono, no un abono automático permanente | Claude |
| 2026-11-20 | **D-A12 y D-A13 aplicadas** (Edgar: «apliquémoslos»): CONTADO sin condiciones de crédito y fuera de la bandeja; ruta vecinal como condición 8, a «aparte». La bandeja de hoy baja de 64 a 8 pedidos | Claude |
| 2026-11-20 | **GP.A.4 pantalla (sólo lectura)**: `/finanzas/cartera/por-autorizar` como tercer segmento de Cartera, con la maqueta aprobada: `app-metric-strip` (esperan / viejos, aparte), una frase por pedido, panel con los 3 números de Kepler y «Para decidir». La compuerta Q.1 se resolvió con la pieza del sistema, no se selló. 9 pruebas; `ngc --noEmit` sin errores. Falta: verla con datos (nivel A), GP.A.2 para encender Autorizar, y D-A12/D-A13 | Claude |
| 2026-11-20 | **GP.A.4 servidor 🔨** y la regla mudada a `libs/contracts` (`libs/finance` no puede importar `libs/commercial`). Medido en prod: la bandeja de hoy tendría 64 pedidos, **49 de la ruta vecinal de Zamora Centro** y 6 de CONTADO; telemarketing de verdad, 11 → D-A12 y D-A13. La consulta principal tardaba 245 s (el planificador estimaba 1 pedido) y queda en 92 ms | Claude |
| 2026-11-20 | **La pantalla, aprobada** (Edgar: «listo, podemos empezar a trabajar mediante eso»). Vive en Cartera, no en el Tablero (`credito_cobranza` abre Cartera 24 de 30 días; el Tablero, nunca). Se simplificó a pedido de Edgar con `auditoria-diseno`: bandeja de ~22 controles y ~68 cifras a ~12 y ~28; panel de ~70 cifras a ~14. Nueva §3.6 con las cinco preguntas, el panel y **qué revisa Crédito y cobranza al autorizar a mano**. GP.A.4 y GP.A.5 reescritos | Claude |
| 2026-11-20 | **GP.A.0b 🧪: el «Monto por Cobrar» de Kepler, decodificado 9 de 9 al centavo** (Edgar: «cumpliendo los parámetros de Kepler, lo menos posible de interacción humana y la mayor información»). Σ cargos de `kdue` sin tickets de contado − Σ abonos; la hipótesis de los pedidos quedó refutada. La regla adopta la fórmula de Kepler (en telemarketing, 60 días, mismo veredicto en 2,975 de 2,975 pedidos); 20 pruebas, mutante «recortar el negativo» rojo. Lo que separa a Kepler de lo que el cliente debe son las facturas de ticket sin abono: información para la ficha | Claude |
| 2026-11-20 | **GP.A.1 🧪**: la regla como función pura (`decidirAutorizacion`), 18 pruebas y 3 mutantes rojos. Sigue GP.A.2 (escribir la autorización), que espera D-A1 escrita en ADR-117 y el permiso GP.A.0d | Claude |
| 2026-11-20 | **C0 de EA: GP.A.0a y GP.A.0c 🧪** (prod, sólo lectura). Autorizar = sólo `c11` (8 casos de la foto del 19-nov), no aparta existencia (`kdik`/`kdil`, con control positivo) ni crea cartera. El bloqueo del cliente no es un campo: es el nombre que empieza con «NO TOCAR», por sucursal (145 de 235 conservan límite). La condición 3 usa la regla de centavos ya hecha (`[GP.R.1]`). Queda GP.A.0b (no bloquea) y GP.A.0d (permiso, lo corre el PM). Lo siguiente: GP.A.1, la regla como función pura | Claude |
| 2026-11-19 | Edgar: «ya tenemos los RFC, sólo es asignarlos (pólizas de ContPAQi)». Medido: los CFDI de 282 de los 287 clientes genéricos están timbrados a público en general (2 con RFC propio); el catálogo de personas de ContPAQi da 30 candidatos por nombre. De 73 se llega a ~105 de 366; ~255 no tienen RFC en ningún sistema. Nuevo D-A11 | Claude |
