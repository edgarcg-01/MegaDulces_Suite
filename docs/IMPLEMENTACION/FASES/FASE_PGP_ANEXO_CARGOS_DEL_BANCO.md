# Fase PGP — Anexo CR: los cargos que el banco aplica solo, sustentados por contrato y en el Calendario

> Anexo de [`FASE_PGP_PAGO_A_PROVEEDOR.md`](FASE_PGP_PAGO_A_PROVEEDOR.md). El método: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> **No es una fase nueva:** son items del Calendario de Pagos (`[PGP.209]`–`[PGP.219]`) en la fase PGP ya abierta.
> ⛔ Repo público: aquí van cifras redondeadas y códigos de Kepler; los números de contrato, de crédito y los RFC **no**.

## 0. El pedido

Francisco, 2026-11-25: *«ahora vamos a identificar los cargos que llegan a los estados de cuenta para integrarlos al
calendario de pagos»*. Es decir, lo que el banco cobra **por su cuenta** (domiciliaciones, créditos, seguros,
comisiones) y que hoy nadie programa: el día del Calendario no cuadra con el estado de cuenta.

Y el mismo día precisó para qué: *«lo que mides como riesgo es lo que busco que se cubra hoy a través del calendario
de pago, se contemple antes de hacer el programa para evitar moras e intereses o gastos de cobranza»*. **El fin no es sólo registrar el
cargo: es que el programa de pagos no se lleve el dinero que el banco va a cobrar** (DCR9, §3.0).

## 1. Lo medido (prod, sólo lectura, `system_identifier` de prod, 2026-11-25)

Fuentes: la descarga del banco (`sync_source='banco'`, del 31-oct al 25-nov) y los estados de cuenta subidos
(`'upload'`, de enero al 10-nov) para la historia. Cruce con el Calendario por `payment_allocations.paid_bank_movement_id`.

### 1.1 Lo que el banco cobra solo — noviembre (1 al 25), ninguno en el Calendario

| Tipo | Cargos | Importe | Cuenta · día | ¿Está en Kepler? |
|---|---:|---:|---|---|
| Arrendamiento domiciliado | 12 | ≈ $216 mil | Santander 2169 (días 12–14 y 24–27), BBVA 5712 (días 4–6) | **La arrendadora de Santander, no** (sólo en ContPAQi): 9 contratos con **el mismo importe desde junio** y 2 nuevos en noviembre. La de BBVA (`GS012`), como **un solo documento por todo el contrato** con vencimiento en 2028, mientras el banco cobra cada mes |
| Crédito: capital | 2 | ≈ $194 mil | Banorte 7744 · días 5–7 | No |
| Crédito: intereses e IVA | 12 | ≈ $135 mil | Banorte 7744 (bajan cada mes), BBVA 5712 (por disposición) | No. De BBVA, Kepler (`AB002`) tiene el capital, no el interés |
| Comisión de apertura | 2 | ≈ $115 mil | BBVA 5712 · 20-nov | Crédito nuevo: **sus intereses empiezan en diciembre (NO MEDIDO)** |
| Seguros domiciliados | 2 | ≈ $31 mil | Banorte 7744 (mensual), Santander 2169 (prima nueva) | El de Banorte, sí |
| FONACOT | 1 | ≈ $16 mil | cambia de cuenta cada mes · días 7–11 | Sí (`GF002`), y **lo sigue dando pendiente** aunque el banco lo cobró el 11-nov (§7). ⚠️ **Corregido con `[PGP.209]`:** no es un cargo automático; es un **pago referenciado (CIE)** que alguien de la empresa manda cada mes desde una cuenta distinta (§1.7) |
| Tarjeta de crédito domiciliada | 1 | ≈ $1.4 mil | — | — |
| **Total** | **32** | **≈ $708 mil** | | |

Contra Kepler (mismo importe ±$1, fecha o vencimiento ±7 días, placebo +$37): los cargos recurrentes de
arrendamiento, crédito y seguro casaron con **0** documentos.

### 1.2 Las cuotas fijas de comisión (para la D4)

Misma cuenta, mismo concepto y mismo importe en **3 meses o más** (junio–noviembre), sin la comisión variable de
terminal que ya lleva `[CB.62]`: renta de terminal, afiliación TPV, banca por internet, administración de cuenta y
penalizaciones, cada una con su IVA. Son **≈ 40 cargos al mes, $5–8 mil, en 8–10 cuentas** (jun $6.7 mil · jul $7.9 mil
· sep $5.4 mil · oct $5.8 mil). Poco dinero, pero ≈ 40 capturas a mano en Kepler cada mes. ⭐ `[CB.62]` las dejó
fuera a propósito («3 son cuotas fijas: fuera de alcance», §9.2 de CB): este anexo las toma.

### 1.3 La nómina (para la D3)

- Banco, noviembre: **77 pagos, ≈ $1.34 M**; **54 de 77 salen en viernes** (≈ $1.09 M). En el Calendario: 1 de 77.
- Kepler la registra como el acreedor **`GN001` «NÓMINA»**, pero no todas las semanas. En octubre, tres semanas
  quedaron sin documentos y otras dos con poco ($21 mil y $9 mil, contra $0.43–0.86 M en el banco). La semana del
  16-nov ya cubre un monto parecido: **$541 mil en Kepler contra $496 mil en el banco**.
- ⚠️ **Corregido con el C0 de `[PGP.215]` (2026-11-30):** el párrafo anterior es falso. Leído por la semana que
  escribe el propio gasto («NOM SEM: 47 (2026)»), **las 9 semanas de octubre y noviembre tienen su gasto, y de las 9
  sucursales**: entre $563 mil y $685 mil por semana. El detalle está en §3.5.

### 1.4 El control: lo que sí está en el Calendario

IMSS y SAT, **11 de 11 (≈ $1.31 M)**. El Calendario sí puede llevar cargos que no son de proveedor; lo que les faltaba
era quién los programara.

### 1.5 Lo que ya existe y no se usa

- `payment_method = 'cargo_automatico'`: **0** pagos.
- `finance.financial_commitments` (TP.1, ADR-064): **0** filas. El Calendario ya lo lee como una de sus fuentes
  (`legCommitment` en `payment-calendar.service.ts`).
- `[PGP.121]` (el banco dispara el pago) casa **cualquier** pago `pending` de la misma cuenta, ±$1 y ±3 días, sin
  importar el método. Un cargo programado se cerraría solo al llegar el banco.

### 1.6 El saldo de cada cuenta y lo que ya nos costó (para la DCR9)

- **El saldo existe:** las 15 cuentas con descarga traen `running_balance` en el **100 %** de sus renglones de noviembre,
  con descarga hasta el 23–25-nov. El saldo al cierre de cada día ya lo reconstruye Bancos (`cierreDelDia` y
  `cuadresDeLaDescarga`, `[CB.73]`/`[CB.85]`): ese es el instrumento, no otro. ⚠️ Una cuenta hecha «a mano»
  (saldo anterior + entradas − salidas, ordenando por `id`) cuadra sólo 6 % de los renglones: el orden dentro del día
  no es el del banco. Por eso no se recalcula: se usa el cierre del día de Bancos.
- **Lo que el banco nos cobró por falta de saldo o por saldo bajo**, de enero a noviembre (descarga y estados
  subidos):
  - **una penalización por fondos insuficientes**, $1,044 con IVA, BanBajío 4166 (17-jul);
  - ≈ $5.3 mil en penalizaciones por **saldo promedio mínimo** (BBVA 2182, BanBajío 3660, 506 y 854) y por **baja
    facturación** de terminal (Banorte 7744).
  - Ningún concepto de «interés moratorio» ni «gastos de cobranza» como renglón propio del banco.
- **NO MEDIDO:** el recargo que un acreedor mete **dentro** de su cargo (arrendadora, FONACOT, IMSS). El banco sólo
  muestra el total: saberlo exige la tabla del contrato (DCR8).

### 1.7 Lo que propone el detector (`[PGP.209]`, medido el 2026-11-25)

La vista `finance.v_recurring_bank_charges` lee 12 meses de la descarga y de los estados subidos y propone **81
series**: **47 vigentes, ≈ $512 mil al mes, en 10 cuentas** (39 de importe fijo, ≈ $473 mil; 8 de importe variable,
≈ $39 mil: los intereses de Banorte con su IVA y dos seguros), y 34 que ya no cobran. Controles contra hechos que la
vista no usa: las domiciliaciones que traen el RFC del acreedor (13 de 13), los capitales y los intereses de Banorte
por su número de crédito (2 y 2), y las cuotas fijas de §1.2 medidas con otra normalización (129 de 129 cargos).
Placebo (el importe + $37): 0 de 39 series.

**Corrige §1.1:** la arrendadora de Santander 2169 tiene **10 importes que se repiten** (12 cargos al mes: dos
importes se cobran dos veces), no 9 contratos. En noviembre:

- **3 de los 4 cargos de los días 12–14 entraron el 17, 18 y 23.** El porqué es NO MEDIDO; `[PGP.218]` lo mide con
  el saldo de esos días.
- **2 importes de los días 23–27 (≈ $21.5 mil y ≈ $14.4 mil) no han entrado al 25-nov.** Su ventana llega al 27.
  Si no entran, Tesorería debe ver si el contrato terminó o si el banco no pudo cobrar.

De los 32 cargos de noviembre de §1.1 (≈ $708 mil), el detector propone **19, ≈ $420 mil (59 %)**. Lo que no ve:

| Lo que no ve | Cargos | Importe | Por qué | Quién lo cubre |
|---|---:|---:|---|---|
| Intereses de BBVA por disposición | 6 | ≈ $98 mil | Cada disposición vive menos de 3 meses | El contrato de la línea, con su interés calculado (DCR8, `[PGP.210]`/`[PGP.219]`) |
| Comisión de apertura | 2 | ≈ $115 mil | Un solo cargo | El contrato del crédito nuevo |
| Prima de seguro nueva | 1 | ≈ $26 mil | Un solo cargo | Su contrato |
| Dos contratos nuevos de la arrendadora | 2 | ≈ $28 mil | Todavía no llevan 3 meses | El detector los propone en enero; antes, su contrato |
| El seguro de Banorte | 1 | ≈ $4 mil | El concepto cambia de forma entre un estado y otro | Su contrato |
| FONACOT | 1 | ≈ $16 mil | No es cargo automático: es un pago referenciado (CIE) | Es un pago fuera de programa (`[PGP.97]`) |

## 2. Las decisiones (Francisco, 2026-11-25)

| # | Decisión |
|---|---|
| **DCR1** | **El sistema propone los cargos y Tesorería confirma.** |
| **DCR2** | **La Suite lleva los contratos.** Todo cargo tiene que estar sustentado por un contrato. |
| **DCR3** | **La nómina se provisiona.** Cuando RH y Contabilidad pasan el gasto, la provisión desaparece, cada viernes. |
| **DCR4** | **Comisiones recurrentes iguales:** se establece el mecanismo de cobro para que todo quede cargado con su póliza de gasto y abono al proveedor correspondiente. Cuando la Suite identifica el cargo, escribe en Kepler el gasto y el pago. |
| **DCR5** | **El cargo automático confirmado entra al Calendario cada mes programado y sin firma.** La firma es la del contrato. |
| **DCR6** | **La escritura en Kepler sigue después con arrendamiento, seguros e intereses, con Contabilidad**: alta de la arrendadora y de los créditos como acreedores en Kepler, y sus cuentas contables. |
| **DCR7** | **La provisión de nómina se estima con lo pagado por el banco los últimos 4 viernes, por cuenta.** |
| **DCR8** | **Crédito: tabla de amortización del contrato + interés.** Si la tasa es variable, **el interés se calcula un día antes** del cargo. |
| **DCR9** | **El cargo se contempla ANTES de hacer el programa**, para evitar moras, intereses y gastos de cobranza: el programa no puede llevarse el dinero que el banco va a cobrar. |
| **DCR11** | **El PDF del contrato es obligatorio para confirmar arrendamiento, crédito, seguro y FONACOT** (Francisco, 2026-11-26). Opcional para cuotas de comisión (su contrato es el de la cuenta), servicio y nómina. |
| **DCR12** | **La provisión de nómina se cierra con lo primero** (Francisco, 2026-11-30, con el C0 de `[PGP.215]`, §3.5): lo que el banco ya pagó de nómina desde esa cuenta en la semana deja de apartarse; pasado el viernes queda pagada con lo que salió del banco, y si el gasto no está en Kepler se dice qué sucursal falta. Desaparece cuando las sucursales pasan su gasto. ⚠️ **Precisión de cómo se registra (2026-11-30, al medir el pedido de `[PGP.234]`):** «queda pagada» se guarda como **retirada por el banco**, con su motivo. Una provisión no es un pago: las salidas del banco son de los pagos reales de nómina que Tesorería registra en el Calendario desde el 13-nov. |
| **DCR10** | **La tasa variable la fija el contrato** (referencia + puntos). Mientras no se verifique una fuente contra lo que cobra el banco, el valor del día es **la tasa implícita del último cargo** (interés ÷ saldo ÷ días), rotulada «estimada». Una fuente externa (Banxico) es un feed nuevo y se decide aparte. |
| **DCR13** | **El aguinaldo se queda en el promedio de los 4 viernes** (Francisco, 2026-12-10, en la revisión del PR de `[PGP.215]`). El viernes en que se paga sube el estimado de las 4 semanas siguientes y la provisión aparta de más. Se deja así: apartar de más es el lado seguro (DCR9). No se saca del promedio ningún viernes. |
| **DCR14** | **El PDF frena sólo al contrato nuevo** (revisa DCR11). **Propuesta de Francisco, 2026-12-11; Edgar validó el mismo día** (lo informó Francisco; item `[PGP.258]`, mediano). Toda alta a mano lo pide, aunque el banco ya la cobre (una propuesta rechazada y dada de alta otra vez también). Lo que la Suite propuso desde los cargos del banco (`origin = historia`) se confirma sin PDF: su prueba son sus cargos, y queda marcado «sin PDF» en Vigentes hasta que se suba. Un alta a mano (`origin = manual`) de arrendamiento, crédito, seguro o FONACOT sigue pidiéndolo, también en la base. Por qué: un recargo de la arrendadora por un cargo que no estaba en el Calendario; su contrato, los dos créditos de Banorte y las domiciliaciones de la arrendadora de vehículos no se podían confirmar sin el PDF. |

## 3. Cómo queda

### 3.0 Antes del programa: que el dinero del cargo esté en su cuenta (DCR9) — lo primero

Al armar y al autorizar el programa de pagos, el Calendario dice **por cada cuenta de origen**:

- el saldo al cierre de su último día descargado (el de Bancos, §1.6);
- menos lo ya programado desde esa cuenta;
- menos **los cargos automáticos de los próximos 7 días** en esa cuenta;
- menos su saldo mínimo, si el contrato de la cuenta lo pide (las penalizaciones de §1.6).

Si no alcanza, sale el aviso **«esta cuenta no cubre el cargo de &lt;acreedor&gt; del &lt;día&gt;: faltan $X»**,
antes de autorizar. El aviso no bloquea: Tesorería decide si fondea la cuenta o mueve un pago.

- **Qué cargos entran:** los de contrato confirmado y, **mientras el contrato no existe**, la propuesta del detector
  (`[PGP.209]`) rotulada **«esperado por historia, sin contrato»**. Así el riesgo se cubre desde que existe el
  detector, sin esperar la pantalla de contratos. Esto no programa nada (DCR1 intacta): sólo aparta el dinero en
  el cálculo.
- **Lo que no se sabe se dice:** si la última descarga de la cuenta tiene más de 2 días, el aviso dice **«saldo de
  hace N días»**. Sin saldo, dice **«no medido»**, no «alcanza». Los depósitos por venir no se suman: el cálculo es
  del lado seguro, y así se rotula.

**Medido con `[PGP.218]` (C1 y C2, 2026-11-25, prod en sólo lectura).** El saldo es el de Bancos: `saldoConocido` de
Estados de cuenta pasó a ser un primitivo compartido (`saldosConocidos`), y la versión por lote da el mismo saldo
que la anterior en 608 de 608 casos (cuenta × fecha de todo el año). Dos días reconstruidos con la historia hasta
ese día:

- **Santander 2169, cierre del 12-nov: $31,144.45.** Esperaba para el 14 los 4 cargos de la arrendadora ($79,876).
  **Aun sin ningún pago programado faltaban $48,731.55.** El banco los cobró el 13, 17, 18 y 23: el aviso habría
  salido dos días antes.
- **BanBajío 4166, cierre del 16-jul: $729,576.86.** El 17 salieron $738,682.31: faltaban $9,105.45. Ese día el banco
  cobró la penalización por intento de sobregiro.
- **Hoy (25-nov):** Santander 2169 cerró el 24 con $5,183.91 y le faltan los dos cargos de la arrendadora del 24
  (≈ $21.5 mil y ≈ $14.4 mil): **faltan $16,306.09**. Es probable que por eso el banco todavía no los cobre.

**Lo que cambia el diseño:** de los pagos pendientes, la mayoría **no tiene cuenta de origen** hasta que se
prepara (hoy 66 pagos, ≈ $13.3 M en la ventana; 94 en total). El aviso por cuenta cubre los cargos y lo ya
preparado. Lo que no tiene cuenta se dice aparte, y el aviso que lo alcanza es el de «Preparar pago»: si con ese
pago la cuenta deja sin cubrir un cargo.

**La pantalla (C3), pensada antes de escribirla (skill `diseno` §0a/§0b).**

1. **Propósito:** que quien arma el programa sepa, ANTES de comprometer el dinero, qué cuenta no va a cubrir lo que
   el banco cobra solo. Prueba de la frase: «¿qué cuenta se queda corta en los próximos 7 días?».
2. **Quién y con qué** (`ui_usage`, 30 días): el acto dominante es **armar** (540 altas de pago, 622 de facturas,
   3,220 lecturas de la semana); preparar se usó 42 veces y autorizar 3. **El aviso va donde se arma**, no sólo al
   preparar.
3. **Estado real:** hoy Santander 2169 no cubre los dos cargos de la arrendadora del 24 (faltan $16,306.09) y la
   mayoría de lo programado todavía no tiene cuenta de origen.
4. **Qué ve, en orden (nivel 0):** UNA línea en la barra de la semana, junto a la de «pagos en días que ya pasaron»
   y con su mismo patrón, sólo si alguna cuenta se queda corta: «Santander 2169 no cubre el cargo del banco del 24:
   faltan $16.3 mil». Si nada falta, nada se dibuja. Si no se pudo leer o los cargos no se midieron, una línea
   quieta lo dice (nunca un silencio que se lea como «alcanza»).
5. **Qué NO ve:** las cuentas que alcanzan, el detalle de cada cargo y lo que no tiene cuenta. Están a un clic, en
   el desglose. No se agrega panel ni tarjeta a la pantalla del día (el rediseño `[PGP.52]`: un paso a la vez).
6. **Desglose:** la línea abre un panel lateral: por cuenta, el saldo (de qué día y de dónde: descarga o libro),
   lo preparado, los cargos del banco y lo que falta; debajo, cada cargo con su día, su importe y si está
   atrasado, es estimado o es el que no se cubre; al pie, lo programado sin cuenta. Todo viene de un solo
   `GET …/suficiencia`.
7. **Accesibilidad:** un clic desde la semana; cuenta por banco y nombre, nunca sólo el número; sin color como
   único portador (el estado va en palabra); con teclado.
8. **Ligas:** el saldo es de Bancos (enlace a Estados de cuenta). Los cargos son de la historia del banco
   (`[PGP.209]`) y, cuando exista, del contrato (`[PGP.210]`). Lo preparado es del propio Calendario.
9. **¿Le toca?** Sí: DCR9 pide contemplar el cargo al hacer el programa, y el programa se hace aquí. Confirmar el
   contrato vive en `[PGP.214]`. Fondear la cuenta es un traspaso en el banco, fuera de la Suite.
10. **En «Preparar pago» y «Autorizar»:** bajo la cuenta de origen, una línea con lo que pasa **con este pago**
    (`conUnPagoMas`, la misma regla del servidor): el cargo que deja sin cubrir y cuánto falta, o, en voz baja,
    lo que queda. No bloquea.
11. **Aceptación:** el aviso nombra la cuenta, el día y lo que falta; sin saldo dice «no medido»; el saldo viejo
    dice «de hace N días»; nada nuevo en `check:pantalla`; la vista compila (`ngc`).
12. **Lo que la pantalla NO resuelve:** lo programado sin cuenta de origen no se puede atribuir a ninguna cuenta.
    El saldo mínimo de cada cuenta no está registrado (se dice). Los cargos que el detector no ve (§1.7) llegan con
    el contrato.

**Lo que el Excel ya hacía:** el programa de pagos en Excel (enero–agosto, `finance.payment_program`) llevaba los
cargos automáticos con método **«auto»** (arrendadora, factoraje de BanBajío, crédito de Banorte, seguros, revolvencia).
La Suite los perdió al sustituirlo: `[PGP.218]` los devuelve, ahora por su historia y después por contrato.

### 3.1 El contrato (DCR2)

Es dato propio, capturado y confirmado por una persona, así que **sí va en tabla** (regla principal: esto no es un
importer). Cada contrato lleva:

- acreedor y tipo: arrendamiento, crédito, seguro, FONACOT, cuota de comisión, servicio o nómina;
- la cuenta de cargo y la ventana de días;
- la regla del importe: fijo, tabla del contrato o estimado del mes anterior;
- vigencia (inicio y fin), el PDF del contrato y el acreedor de Kepler (opcional);
- estado: `propuesto`, `confirmado`, `terminado` o `cancelado`;
- la evidencia de la propuesta: los cargos del banco que la originaron.

Si un contrato cobra varios conceptos (capital + interés + IVA), cada concepto es un renglón.

**En código (`[PGP.210]`, 2026-11-26):** `finance.charge_contracts`, `finance.charge_contract_lines` y
`finance.charge_contract_schedule` (la tabla de amortización, con el saldo insoluto para el interés de DCR8). Un
contrato «por clasificar» sólo puede ser propuesta: para confirmarlo hay que decir qué es. La tasa variable vive en
el renglón del interés: referencia, puntos y base de días (DCR10). Nada se borra: un contrato se termina o se
rechaza, con motivo.

### 3.2 Propuesta y confirmación (DCR1)

El detector lee el banco en sólo lectura y propone un contrato cuando ve:

- la misma cuenta, el mismo concepto y el mismo importe (±$1) en **3 meses o más**;
- o la serie que baja de un crédito (interés decreciente con capital fijo);
- o, para la nómina, el patrón del viernes.

Tesorería confirma una vez, adjunta el contrato y corrige lo que haga falta. **Nada entra al Calendario sin
confirmar.**

**La API (`[PGP.213]`, 2026-11-26), `finance/charge-contracts`.** Ver con `FINANCE_PAYMENTS_VER`. Todo lo que escribe
—proponer, dar de alta, corregir una propuesta, confirmar, terminar, rechazar y subir el PDF— pide una clave propia,
`FINANCE_CHARGE_CONTRACTS_GESTIONAR`. Se reparte a **tesoreria, finanzas_operativo y finanzas** (Francisco, 2026-11-26).
La clave de Pagos no sirve: la tienen 10 roles, entre ellos Marketing, Compras, Crédito y Contabilidad.

- **Qué se corrige:** sólo una propuesta. Un contrato confirmado ya programa sus cargos con la firma de Tesorería; si
  cambió el contrato real, se termina y se da de alta el nuevo.
- **Cómo se rechaza un cuerpo mal formado:** con un 400 que dice qué corregir, con las mismas reglas que los CHECK de la
  base (`problemasDeEncabezado`, `problemasDeRenglon`).
- **Medido en prod (2026-11-26):** 0 contratos (nadie ha propuesto todavía). Sin contrato del 1 al 25 de noviembre: 59
  cargos, $781,570.77. Es M1.

**Cómo clasifica la propuesta (`[PGP.210]`, reglas explícitas, no adivinadas):** «pago de capital», «pago de
intereses», «intereses no reales» y «pago de IVA» son crédito, y los del mismo número de crédito en la misma cuenta
van en UN contrato. Las comisiones y su IVA (por la categoría de Bancos o por la cabeza del concepto) son cuotas de
comisión. Lo demás queda **por clasificar**: el concepto del banco no dice si una domiciliación es de una arrendadora
o de un seguro. Medido el 2026-11-26: de las 47 series vigentes salen 41 propuestas (2 créditos de 4 renglones, 25
cuotas de comisión y 14 por clasificar). Una propuesta rechazada no se vuelve a proponer.

### 3.3 Cada mes, el cargo programado

Cada contrato confirmado genera el cargo de su periodo **en `finance.financial_commitments`**: la fuente que el
Calendario ya lee, no una nueva.

- Lleva `contract_id` y `period`, únicos, así que generar dos veces no duplica.
- Queda programado como **`cargo_automatico`** en su cuenta y su día, **sin firma mensual** (DCR5).
- Cuando el banco cobra, `[PGP.121]` lo marca pagado.

**El crédito (DCR8):** el capital sale de la **tabla de amortización** del contrato. Si la tasa es fija, el interés
también sale de la tabla. Si es variable, el día anterior al cargo la Suite recalcula el interés con la regla del
contrato (saldo insoluto × tasa vigente × días del periodo, con la base que diga el contrato). Hasta ese día, el
cargo se ve como **«interés estimado»** (`[PGP.219]`).

Si el contrato tiene acreedor en Kepler (FONACOT, el arrendamiento de BBVA, el seguro de Banorte), el cargo **se liga
al documento de Kepler** y el Calendario muestra uno, no dos.

**En código (`[PGP.211]`, 2026-11-26):** migración `20261126011012` (columnas `contract_id`, `contract_line_id`,
`period` y `amount_basis` en `finance.financial_commitments`, únicas por renglón y periodo; los 10 subtipos) y
`charge-contracts/cargo-del-mes.sql.ts`, los únicos caminos que escriben el cargo de un contrato:

- **Generar** (`generarCargosDelMes`): por cada renglón de un contrato confirmado, el cargo de **este mes y el
  siguiente** (así el de diciembre de la arrendadora existe desde noviembre). El compromiso y su pago en el día
  esperado, `cargo_automatico` desde la cuenta del contrato, **ya autorizado: la firma es la del contrato**
  (`contrato:<id>`, DCR5). Reserva con la misma regla del Calendario (`recalcularObligacion`, sacada del servicio a
  su archivo para no copiarla). El importe: **fijo** × cargos del periodo (la arrendadora: 2 × $21,291); **tabla**
  = las filas de ese mes; **estimado** = lo último que cobró el banco por ese renglón (DCR8/DCR10, se rotula).
  No genera, y dice por qué: ya cobrado este mes, acreedor en Kepler (su documento ya está en el Calendario: **no
  se liga todavía, se omite**, y así no sale dos veces), semanal (es `[PGP.215]`), fuera de vigencia, estimado sin
  un cobro anterior, día ya autorizado completo. Generar dos veces = las mismas filas.
- **Cerrar** (`cerrarCargosCobrados`): ⚠️ **no con `[PGP.121]`**, que casa por importe ±$1 y ±3 días, uno a uno. En
  noviembre la arrendadora cobró hasta 9 días tarde y dos renglones del mismo importe el mismo día quedarían
  «disputados». Se cierra por la liga de `[PGP.212]`: las salidas «con contrato» de **ese renglón**, entre 10 días
  antes y 25 después del día esperado, tantas como cargos por periodo (con 1 de 2, espera). El estimado toma lo
  que cobró el banco. Una salida ya ligada a otro pago no se toma, y las salidas del grupo quedan en la bitácora:
  `[PGP.121]` las lee (`SQL_SALIDAS_LIGADAS` ahora incluye `pagado_por_contrato`) y ningún otro pago se queda con
  la segunda.
- **El aviso de `[PGP.218]` no lo cuenta dos veces:** la serie cuyo cargo ya está programado sale de «esperado por
  historia»; el cargo cuenta como pago pendiente de la cuenta.

Quién llama a generar y cerrar cada día es `[PGP.213]` (C2). El interés variable un día antes es `[PGP.219]`: hasta
entonces el interés va «estimado».

**En código (`[PGP.213]`, 2026-11-26): quién lo llama, sin reloj.** Edgar no quiere cron en el Calendario (`[PGP.117]`,
`[PGP.121]`), así que lo dispara la carga del banco: `CargosDelBancoService` escucha `bancos_movimientos` en el worker y,
por tenant, corre **proponer → recalcular el interés → programar el cargo del mes → cerrar lo cobrado**. Cada paso falla
solo y se dice; todo es idempotente. Se apaga con `DISABLE_CARGOS_DEL_BANCO=true`. Además:

- **Al confirmar**, el cargo del mes se programa en ese momento, no hasta la siguiente carga.
- **Al terminar**, lo programado **después del fin** sale del Calendario (`retirarCargosTrasElFin`, con su bitácora). Lo
  de antes se queda, porque el banco cobra hasta 9 días tarde y `cerrarCargosCobrados` lo cierra. Un día ya autorizado no
  se toca: se dice. Lo encontró la prueba con base real: un arrendamiento terminado seguía con su cargo de diciembre
  «esperando al banco».
- **Junto a `[PGP.121]`**, que escucha el mismo canal y cierra por importe (±$1, ±3 días): no se pisan. Lo que él cierra
  ya no está pendiente; lo que deja (cobro tarde, dos cargos iguales el mismo día) lo cierra el contrato. El orden entre
  los dos oyentes no está fijo.
- **`[PGP.117]` no libera los cargos de un contrato:** no son facturas de Kepler, su cierre queda «sin medir» y la regla
  los conserva.

**En código (`[PGP.219]`, 2026-11-26):** el interés de un crédito ya no es «lo último que cobró el banco» sino **saldo ×
tasa implícita del último cargo × días** (`interesDelPeriodo`, `@megadulces/contracts`), y sigue rotulado «estimado»
(DCR10). Lo medido en prod con los dos créditos de Banorte (enero–noviembre), y que fija la regla:

- **El periodo va del día del contrato de un mes al del siguiente**, no de cobro a cobro (el banco cobró el 6 de abril,
  el 6 de julio y el 7 de septiembre; con esas fechas el interés por día deja de ser una recta).
- El interés por día baja lo mismo cada mes (la tasa por el capital): de ahí salen **el saldo y la tasa sin el
  contrato** (el saldo, un múltiplo exacto del capital; la tasa, constante en cada crédito, base 360). Si la tasa cambió y no hay tres cobros
  seguidos con la misma, la regla lo dice y se queda lo último cobrado (regla 10: no se inventa).
- El banco parte el interés: **«pago de intereses»** (el real, con IVA del 16 %) e **«intereses no reales»** (saldo ×
  la inflación del mes, sin IVA; la misma en los dos créditos). La inflación del mes se publica después del cobro: el
  reparto y el IVA usan la del mes anterior.
- Predecir cada mes con los anteriores: el interés casa **±$0.02 en 14 de 14**; «lo último cobrado» erraba $307–$2,662.
  El cargo con IVA, por la inflación, yerra hasta $1,450 un mes (en 7 meses, $3.1–3.6 mil contra $8.3–12.9 mil).

`generarCargosDelMes` lo usa para los renglones de interés y de IVA de un crédito (con la historia de la **serie** de
cada renglón) y `recalcularInteresesDelCredito` lo vuelve a correr **un día antes** del cargo: si llegó un cobro con
otra tasa, corrige lo programado y deja el antes y el después en la bitácora. Con el capital por tabla no calcula (se
dice). Una fuente externa de la tasa o de la inflación es un feed nuevo y se decide aparte (DCR10).

### 3.4 El cargo sin contrato (DCR2)

Todo cargo automático del banco que no casa con un contrato confirmado queda **«sin contrato»**, con su porqué. Es
un hallazgo para Tesorería, no un gasto que se da por bueno. El indicador M1 (§5) mide cuánto falta.

**En código (`[PGP.212]`, 2026-11-26):** `finance.v_automatic_bank_charges`. Un cargo automático es un movimiento de
una serie de `[PGP.209]` o un retiro con concepto de cargo automático (domiciliación, cobranza domiciliada, prima,
crédito, disposición, apertura, tarjeta domiciliada, STM, seguros). Así entran también los de un solo mes. **No** entran
el «cargo por pago concentración» de Banorte ni el CIE de BBVA: son pagos referenciados que hace la empresa
(impuestos, luz, teléfono, FONACOT). El porqué: con contrato, importe distinto, fuera de vigencia, propuesta sin
confirmar, propuesta rechazada o sin contrato. Medido: **561 cargos en 12 meses (≈ $24.3 M); noviembre 1–25, 59 cargos
por $781,571**, todos sin contrato.

⚠️ **Corregido con `[PGP.219]`:** un renglón casaba con un cargo por su serie **o** por la misma cabeza del concepto en
la misma cuenta. Banorte tiene dos créditos en la misma cuenta con las mismas cabezas y distinto número: por la cabeza,
el cobro de uno quedaba ligado al contrato del otro (30 de 60 en la prueba). Ahora la cabeza sólo liga si al cargo o al
renglón le falta serie.

### 3.5 La nómina provisionada (DCR3)

Cada viernes nace una **provisión** de nómina en el Calendario, estimada con lo pagado por el banco los últimos 4 viernes,
por cuenta (DCR7). Cuando aparecen en Kepler los
documentos `GN001` de esa semana (RH y Contabilidad «pasan el gasto»):

- la provisión **desaparece**;
- quedan los documentos reales, que el Calendario ya lee como deuda de Kepler.

Si la semana no trae documentos, la provisión **se queda y se ve vencida**: nunca se borra sola.

**C0 de `[PGP.215]`, medido en prod en sólo lectura (2026-11-30, del 1-oct al 28-nov).** Los scripts quedan fuera del
repo; las consultas usan `kepler_ods.kdm1` y `finance.bank_movements` y van resumidas aquí.

1. **Qué documento es la nómina.** El gasto `X-A-10` del acreedor `GN001` (catálogo `kdxd`: «NOMINA»). Su pago es
   el `X-D-26` (transferencia) o el `X-D-25` (cheque) del mismo acreedor, que lleva la cuenta en `c45`. Desde el corte
   del 1-oct, **cada sucursal pasa su propia nómina**; antes, todo pasaba por el CEDIS.
2. **A qué viernes corresponde: lo dice el texto.** `c24`–`c26` traen la semana: «NOM SEM: 47 (2026)» es la semana
   ISO 47 de 2026, la del **viernes 20-nov**.
   - Cobertura: **199 de 225 gastos, el 93 % del importe**.
   - Los 26 que no la dicen son complementos sueltos (horas extra, «efectivo», estantería). A esos se les asigna
     **el viernes en o antes de su fecha**, regla que en los 199 que sí dicen su semana acierta **193 veces (97 %)**.
3. **Cuándo se pasa el gasto: el viernes o después, nunca antes.** Días entre el viernes de su semana y su fecha:

   | Día | Gastos | Importe |
   |---|---:|---:|
   | El mismo viernes | 99 | $3.0 M |
   | El sábado | 58 | $1.0 M |
   | El martes siguiente | 35 | $1.0 M (finiquitos y complementos) |
   | Más tarde | 7 | $0.1 M |

   ⭐ O sea: **antes del día de pago, la provisión es la única señal**. Los «documentos reales que el Calendario ya
   lee» llegan cuando el banco ya pagó.
4. **Si cubre todas las sucursales: sí.** Las 9 sucursales pasan su nómina las 9 semanas. La última sucursal llega:
   - el viernes, en 7 semanas;
   - el sábado, en la del 6-nov;
   - el martes, en la del 23-oct.

   Cada semana suma **$551–685 mil**, entre 1.0 y 1.4 veces lo que salió del banco: el gasto incluye también la parte
   en efectivo, la caja de ahorro, los finiquitos y la pensión alimenticia. La excepción es el 23-oct (0.74), en que el
   banco sacó $857 mil.
5. **De qué cuentas sale (DCR7, por cuenta).** Tres cuentas pagan nómina **los 4 de cada 4 viernes**:

   | Cuenta | Por semana | Forma |
   |---|---:|---|
   | Banorte 7744 | ≈ $300 mil | transferencias |
   | Santander 2169 | $120–470 mil | casi todo en cheques, que se cobran de lunes a miércoles |
   | BanBajío 4166 | ≈ $25 mil | transferencias |

   Las otras 9 cuentas que alguna vez pagan nómina lo hacen **1 o 2 de cada 4 viernes**. El efectivo (`c45` = `0011`,
   ≈ $474 mil en noviembre) no pasa por un banco.
6. **La estimación de DCR7, puesta a prueba** (7 viernes, del 9-oct al 20-nov). La provisión que se arma el lunes no
   puede usar el viernes anterior: el banco todavía no lo categoriza, porque la categoría «nómina» de la descarga sale
   del pago de Kepler casado. El viernes 27-nov, Banorte 7744 tiene $365 mil sin categoría. Así que usa **los 4
   viernes anteriores a ése**:

   | Cuenta | Error del total | Error por semana |
   |---|---:|---:|
   | Banorte 7744 | +9.5 % | 14 % |
   | Santander 2169 | −12 % | 42 % (por los cheques) |
   | BanBajío 4166 | +9 % | 11 % |

   - Las tres juntas: de −35 % a +33 % por semana.
   - En las cuentas ocasionales la estimación **no sirve**: yerra de +90 % a +13,000 %. Una de ellas tuvo un pago de
     $0.8 M en septiembre que arrastra el promedio cuatro semanas.
7. **Lo que el Calendario ya muestra como nómina.**
   - `analytics.v_supplier_payables` trae **96 gastos `GN001` pendientes por $1.24 M**:
     - **$0.80 M de noviembre**: la semana del 27-nov ya tiene su gasto y casi ningún pago capturado en Kepler, aunque
       el banco ya pagó;
     - **≈ $0.44 M de enero a mayo**, que Kepler sigue dando por pagar.
   - Lo segundo no es de este item: es un hallazgo para Tesorería y Contabilidad (§7).
8. **El control de §4, rehecho.**
   - El banco sí da **$495,613** la semana del 16-nov.
   - En Kepler, esa semana (SEM 47) tiene **$672 mil de gasto** y $523 mil de transferencias más $81 mil de cheques.
     Los «$541 mil» del anexo no se reproducen.
   - La provisión que se habría armado el lunes 16-nov para las tres cuentas era de **$562 mil**.

**Lo que esto cambia del diseño:**

- **La provisión es un contrato de nómina por cuenta**, como pide §3.2 («para la nómina, el patrón del viernes»).
  - Ya existen en el modelo el tipo `nomina`, la cadencia `semanal` y la regla `estimado`. `generarCargosDelMes` los
    omite hoy a propósito, porque esto es su lugar.
  - Se propone sólo donde la cuenta pagó nómina **los 4 de los últimos 4 viernes**. Hoy son tres. Las cuentas
    ocasionales no se proponen, y Tesorería puede dar de alta una a mano.
- **El importe es DCR7 tal cual**, con los ceros contando: la suma de los 4 viernes cerrados dividida entre 4. Va
  rotulado «estimado», y dice qué viernes usó.
- **«Pasaron el gasto» quiere decir que las sucursales que pasaron nómina en las últimas 4 semanas ya tienen su gasto
  de esa semana.** Hoy son las 9; la lista se deriva de los datos, no se escribe a mano. Si falta una, la provisión
  dice cuál.
- **Cómo conviven DCR3 y DCR9 entre el pago del banco y el gasto** (de 0 a 4 días, medido): lo decidió Francisco el
  2026-11-30, **DCR12, «con lo primero»**.
  - El problema: `[PGP.218]` cuenta también los pagos atrasados. Si la provisión siguiera completa después del
    viernes, apartaría un dinero que el banco ya pagó.
  - Cada pago de nómina que el banco ya hizo desde esa cuenta en la semana reduce lo que falta apartar. Los cheques
    de Santander siguen apartados hasta que se cobran.
  - Pasado el viernes, si el banco pagó, la provisión **se retira** con lo que salió del banco como motivo.
  - Si el gasto todavía no está en Kepler, la nota lo dice: «faltan las 04, 05».
  - **Corregido el 2026-11-30:** al medir el pedido de `[PGP.234]` se vio que Tesorería ya programa en el Calendario
    cada gasto de nómina el viernes que se paga (28 desde el 13-nov) y lo marca pagado. La primera versión de este cierre
    marcaba la provisión como pagada y se quedaba con las salidas del banco: le habría quitado su liga a esos pagos
    reales. Ahora la provisión nunca se marca pagada, y también aparta de menos lo que la nómina real ya programó desde
    esa cuenta; si eso cubre lo estimado, se retira.
  - La provisión desaparece cuando las sucursales pasan su gasto.

**En código (`[PGP.215]`, 2026-11-30, C1→C2).**

- **Migración `20261130105202`:** amplía el CHECK de `[PGP.211]` para que un cargo de contrato lleve un mes
  (`YYYY-MM`) **o una semana ISO** (`YYYY-Www`, de la 01 a la 53). No toca datos.
- **Reglas puras** (`@megadulces/contracts`, `provision-de-nomina.contract.ts`):
  - la semana ISO y su viernes, que nacen aquí; `sumarDias` y `diaIso` ya existían y se reusan;
  - los 4 viernes cerrados (DCR7) y la semana del gasto (el texto, o su fecha);
  - las sucursales que se esperan: las que pasaron nómina en las 4 semanas anteriores;
  - la estimación y el método (cheque o transferencia);
  - `decidirProvision`, que es DCR12.

  Además, `importeDelPeriodo` y `proximoCargo` ya saben que un contrato semanal cobra cada viernes. Sin eso, la
  pantalla de contratos habría mostrado la nómina de una semana como «al mes».
- **Escritura** (`provision-de-nomina.sql.ts`, y la propuesta en `contratos-de-cargo.sql.ts`):
  - `proponerNominaDesdeElBanco`;
  - `programarProvisionesDeNomina`: el compromiso y su pago, ya autorizado por el contrato y «preparado»;
  - `cerrarProvisionesDeNomina`, que reusa `ajustarImporteEstimado`. Retira la provisión (cancelada, con motivo y
    nota) y no toca las salidas del banco. Lee la nómina real ya programada por la llave de cada gasto en el Calendario
    (la misma de `sqlKeplerPayableId`).
  - `cerrarCargosCobrados` deja fuera lo semanal.
- **La pasada** de cada carga del banco corre tres pasos más: proponer, provisionar y cerrar. Confirmar un contrato
  semanal programa su provisión en ese momento.
- ⚠️ **El gasto llega por el ODS, no por el banco:** una provisión que espera su gasto se cierra en la siguiente carga
  del banco. Es lo mismo que pide Edgar: ningún cron.

### 3.6 Las cuotas fijas de comisión, escritas en Kepler (DCR4)

Con el contrato confirmado, cada cargo identificado arma el **gasto `X-A-10` + un pago `X-D-26` por cargo, con su
póliza** (cargo al gasto e IVA, abono al acreedor). Lo arma **el mismo armador de `[CB.62]`**
(`comisiones-kepler.armador.ts`) junto con `gasto-kepler.armador.ts` (anexo G, G.3). **No hay escritor propio**
(ADR-056). La diferencia con la comisión de terminal: no hay bloque de depósito ni día de venta, así que el día es el
del cargo y la sucursal sale del contrato.

- **Cuándo escribe:** sólo cuando el escritor de CB.62 esté encendido, con sus tres candados (`[CB.62.4]`).
- **Contra duplicados:** el mismo candado de `cruzarConKepler`. Un cargo que Finanzas ya capturó no se escribe.

### 3.7 Lo que este anexo NO hace

- La comisión **variable** de terminal: es `[CB.62]` (Edgar).
- Las compras con tarjeta de débito (≈ 322 cargos, $0.46 M en noviembre): no tienen contrato. Son comprobación de
  gasto ([anexo G](FASE_PGP_ANEXO_COMPROBACION_DE_GASTO.md)).
- Traspasos entre cuentas y la mercancía pagada fuera de programa: son `[PGP.97]`.
- La categoría de cada movimiento: es el motor de Bancos (anexo BFU, Edgar). El detector **lee** las categorías y
  no toca `motor-de-categoria.ts` ni `clasificador.ts`.

### 3.8 La pantalla de contratos (`[PGP.214]`) — por escrito antes de construirla (`diseno` §0a/§0b)

Medido en prod en sólo lectura el 2026-11-27, con el mismo código de la API (`[PGP.213]`).

1. **Propósito.** Tesorería **confirma** el contrato que sustenta cada cargo que el banco cobra solo (DCR1), y desde ese
   momento el cargo entra al Calendario antes de que el banco lo cobre (DCR5, DCR9). La pregunta, sin «y»: **¿qué
   cargos del banco faltan por sustentar con un contrato confirmado?**
2. **Quién entra.** Escriben tesoreria (1 persona), finanzas_operativo (9) y finanzas (2), con la clave de `[PGP.213]`.
   Ven, con la de Pagos, los que ya usan el Calendario. En los últimos 30 días: direccion (26 días con uso),
   contabilidad (21), finanzas (17), finanzas_operativo (15) y tesoreria (3). Es de escritorio, y en el Fold tiene que
   funcionar.
3. **El estado real.**
   - En prod hay **0 contratos**: la API todavía no se despliega.
   - Con la primera carga del banco salen **41 propuestas**: 14 por clasificar, 25 cuotas de comisión y 2 créditos de
     4 renglones.
   - Del 1 al 27 de noviembre hay **59 cargos sin contrato ($781,570.77)** en 5 cuentas: Santander 2169 (17, ≈ $298
     mil), BBVA 5712 (15, ≈ $246 mil), Banorte 7744 (11, ≈ $235 mil) y dos cuentas de comisiones (16, ≈ $3 mil). En 12
     meses: 561 cargos, ≈ $24.3 M.
   - ⭐ **El cuello son las 14 por clasificar.** Son la arrendadora y los seguros, o sea, el dinero grande. Para
     confirmarse piden tipo y PDF (DCR11), y su acreedor provisional es el concepto del banco: **14 se llaman igual**
     («DOMICILIACION PAGO SERVICIO»). Sólo las distinguen la cuenta, los días, el importe y el concepto completo, así
     que eso va en la fila. Las 25 cuotas de comisión suman ≈ $6 mil al mes y no piden PDF: se confirman rápido.
4. **Qué ve al entrar (nivel 0), en este orden:**
   - el titular con el faltante del mes («$781,570.77 en 59 cargos sin contrato; 41 propuestas esperan a Tesorería»);
   - tres cifras que filtran: sin contrato este mes, por confirmar y vigentes (con lo que programan al mes);
   - las propuestas por confirmar, **la de más dinero al mes primero**. En cada fila: acreedor, tipo, cuenta, días,
     importe al mes y lo que le falta.
5. **Qué no ve:**

   | Pieza | Decisión | Por qué |
   |---|---|---|
   | La tabla de amortización | En el detalle | Sólo la usa un crédito por tabla, y sólo para corregirlo |
   | Cada fecha de la evidencia | En el detalle | En la fila basta «12 cargos desde jun · último 17-nov» |
   | La «pasada» completa (proponer, recalcular, programar, cerrar) | Fuera | La corre la carga del banco. Sólo «Buscar propuestas ahora», al pie y en el estado vacío |
   | Terminados y rechazados | Pestaña «Cerrados» | No piden trabajo, pero explican por qué un cargo sigue sin contrato |

6. **El mapa de desglose:**

   | Cifra | Dónde se abre | Qué contiene | Endpoint |
   |---|---|---|---|
   | Sin contrato este mes ($ y cargos) | Vista «Sin contrato», con el mes | Cada cargo: fecha, cuenta, concepto completo, importe y porqué. Si tiene propuesta, abre la propuesta; si no, «Dar de alta» prellenado | `GET …/sin-contrato` |
   | Por confirmar | Vista «Por confirmar» → el detalle | Lo que le falta, la evidencia del banco, el contrato editable, sus conceptos y el PDF | `GET …/charge-contracts` |
   | Vigentes ($ al mes) | Vista «Vigentes» → el detalle | Conceptos, PDF, quién y cuándo confirmó, el próximo cargo en el Calendario y Terminar | ídem + `…/:id/documento` |

7. **Accesibilidad de la información.**
   - Hay buscador (acreedor, cuenta, concepto, importe) y las filas se abren con Enter.
   - El **PDF del contrato** se abre desde la fila y desde el detalle.
   - El cargo del banco muestra su concepto completo: es lo único que lo identifica.
   - Ver el renglón en el estado de cuenta (Bancos) queda **NO MEDIDO**: no hay una ruta que abra un movimiento por
     su id.
8. **Ligas.** Viene del banco por el detector (`[PGP.209]`) y va al Calendario (`[PGP.211]`): un contrato vigente
   abre el Calendario en el día de su próximo cargo. Un cargo sin contrato con propuesta abre esa propuesta.
9. **¿Le toca a esta pantalla?** Sí: es un paso del ciclo de Pagos (sin contrato confirmado, el cargo no entra al
   Calendario), así que va como pestaña de Pagos, después de «Cuentas de pago». Lo que no le toca:
   - el cargo programado: vive en el Calendario;
   - escribir en Kepler: es `[PGP.216]` y `[PGP.217]`;
   - la nómina: es `[PGP.215]`.
10. **La maqueta:**

    ```
    [Calendario de pagos] [Cuentas de pago] [Contratos de cargo] [Salidas del banco] …
    Contratos de cargos del banco (?)                                  leído hace 1 min  ↻
    Este mes el banco cobró $781,570.77 en 59 cargos sin contrato. 41 propuestas esperan a Tesorería.
    SIN CONTRATO ESTE MES $781,570.77 · 59   POR CONFIRMAR 41   VIGENTES 0 · $0.00 al mes
    [Por confirmar 41 | Vigentes 0 | Sin contrato 59 | Cerrados 0]  [buscar…]   Dar de alta
    Acreedor                      Tipo            Cuenta          Días   Al mes       Le falta
    DOMICILIACION PAGO SERVICIO   Por clasificar  Santander 2169  12–14  $42,582.00   Tipo · PDF   Revisar
      12 cargos desde jun · último 17-nov
    Las propuestas se arman solas con cada carga del banco. Buscar propuestas ahora
    ── detalle (cajón) ─────────────────────────────────────────────
    Lo que le falta · Lo que vio el banco · El contrato (editable) · Conceptos · PDF
    [Confirmar contrato]  Guardar sin confirmar                      Rechazar (aparte, en rojo)
    ```

11. **Criterios de aceptación** (`auditoria-diseno/VALORES.md`):
    - contraste AA en claro y oscuro;
    - 44 px al dedo en el Fold;
    - sin desplazamiento horizontal a 390 px;
    - una sola acción primaria (Confirmar);
    - el botón se apaga en el primer clic;
    - cerrar con algo tecleado pregunta;
    - la cifra de arriba se recorre (con `has_more`, se dice cuántos faltan);
    - `check:pantalla` sin fallas nuevas.
12. **Lo que la interfaz no resuelve:**
    - hasta que se suelte `[PGP.213]` con su migración, la pantalla muestra el estado vacío;
    - el nombre real del acreedor lo escribe Tesorería: el banco no lo da;
    - abrir el movimiento en Bancos (paso 7).

### 3.9 Lo que Kepler ya dice de cada contrato: acreedor, concepto, proyecto y departamento (C0 de `[PGP.216]`/`[PGP.217]`, 2026-12-09)

Pedido de Francisco (2026-12-09), desde la pantalla de contratos: *«revisar en Kepler cómo están capturados para
dejar esa información prellenada —el departamento, concepto, proyecto y proveedor— para que se case en automático el
gasto y se genere desde que se refleja en el estado de cuenta»*.

**Con qué se midió:** `pg-prod`, `system_identifier` 7688376744939610156, sólo lectura, el 2026-12-09. Universo: los
**446 cargos** del 1-ene al 9-dic de 2026 de los **45 contratos** (38 propuestos, 7 confirmados; **51 renglones**),
por `finance.v_automatic_bank_charges`. Camino de cada cargo: su pago casado (`bank_recon_matches`; sin casar, un pago
`X-D` de la misma cuenta por el mismo importe ±7 días —placebo +$37: **0**—) → el gasto al que se aplicó
(`analytics.kepler_kdm5_vigente`) → su acreedor (`kdm1.c10`) y sus renglones (`kdm6`: `c12` concepto, `c8` cuenta,
`c13` proyecto, `c16` departamento). Si el gasto trae varios renglones, cuenta sólo el del importe del cargo, o el que
lo tiene como su IVA. Es el mismo camino de `compras-tarjeta.query.ts` (`[CB.112]`).

1. **Kepler los registra como gasto + pago, siempre.** Tres formas:
   - un gasto `X-A-10` por cargo y su pago `X-D-26`: cuotas de comisión, intereses de las disposiciones de BBVA, el
     arrendamiento de vehículos, los créditos de Banorte (éstos, un gasto al mes con interés y capital de los dos);
   - **el IVA del banco es otro pago al mismo gasto** (la forma de `[CB.62]`), aunque algunos meses Finanzas lo capturó
     como gasto aparte con el IVA como base;
   - el arrendamiento de la camioneta (`GS012`): **un solo gasto, el del activo** (cuenta 150-010), y cada mes un pago a
     ese mismo documento. Ahí no hay gasto nuevo que escribir.
2. **Cobertura:** de 446 cargos, **210 (47 %)** llegan a un renglón de gasto legible; **179** no tienen documento en
   Kepler (ni casado ni por importe; 26 son de diciembre, el atraso normal), y 57 están casados a un gasto que junta
   varias cosas o a un pago de otro importe.
3. **Lo que dice Kepler, por tipo** (la forma más usada):

   | Contratos | Acreedor | Concepto (cuenta) | Proyecto | Departamento |
   |---|---|---|---|---|
   | Cuotas de comisión de las 4 cuentas bancarias (y su IVA) | el banco: `GB001`–`GB004` | 339 manejo de cuenta (702-002); a veces 299 (702-002) | `9-04-26-07` gasto financiero 2026 | `1-09-04` Finanzas |
   | Renta de terminal y afiliación TPV de Santander 1604 | `GB003` | 199 comisiones por venta (611-003) | `9-04-26-10` gastos TPV | la tienda (Morelia Abastos, Madero) |
   | Intereses de los créditos de Banorte (y su IVA) | `GB001` | 198 intereses (702-001) | `9-04-26-07` | `1-09-04` |
   | Capital de los créditos de Banorte | `GB001` | 296 y 297, **uno por crédito** (210-001) | `9-04-26-08` pago a capital | `1-09-04` |
   | Intereses de las disposiciones de BBVA | `AB002` | 198 (702-001) | `9-04-26-07` | `1-09-04` |
   | **Las 13 domiciliaciones «por clasificar» de Santander 2169** | **`GAR001`, la arrendadora de vehículos** | 115 arrendamiento vehicular (602-001); también panel solar (048), caja fuerte (355), herramienta (213), GPS (209) y seguro (111) | el presupuesto de la unidad que usa el bien (PH RD, TLMKT PH, Canindo, Vecinal PH, Yurécuaro) | el de esa unidad |
   | Arrendamiento de la camioneta, BBVA 5712 | `GS012` | el pago va al gasto del activo (150-010) | `S/A` | `1-10-01-00` Dirección general |
   | Seguros (familia y vida) y pago de tarjeta de crédito, BBVA 5712 | — | **nada en Kepler** de ninguno de sus 25 cargos | | |

4. **Qué tan firme es la plantilla de cada renglón** (la forma más usada entre sus cargos legibles; el importe es lo que
   cobró el banco en el último mes con cargo de cada renglón):

   | Calidad | Regla | Renglones | Importe |
   |---|---|---:|---:|
   | firme | ≥ 75 % y ≥ 2 veces | 24 | ≈ $211 mil |
   | probable | 50–75 % y ≥ 2 veces | 11 | ≈ $203 mil |
   | ambigua | menos | 8 | ≈ $235 mil |
   | una sola vez | 1 cargo legible | 4 | ≈ $52 mil |
   | sin historia | 0 | 4 | ≈ $4 mil |

   Las ambiguas son de dos clases: (a) **una serie del detector que junta varios arrendamientos del mismo importe** —dos
   domiciliaciones de 2169 sin referencia en el concepto, 3–4 cargos al mes, cada uno de un bien con otro
   departamento—: el banco no dice cuál es cuál; (b) **Finanzas no captura igual cada mes**: la renta de terminal de 1604
   va unas veces a 611-003 con la tienda y otras a 702-002 con Finanzas, y el capital del segundo crédito de Banorte se
   capturó 4 de 6 veces con el concepto del primero.
5. **El proyecto lleva el año** (`9-04-26-07` = «gasto financiero 2026»). Kepler tiene **86 proyectos de 2026 y 0 de
   2027**. Una plantilla prellenada hoy queda mal el 1-ene. ⚠️ **Corregido el 2026-12-09 al construir `[PGP.216.1]`:**
   la plantilla guarda el proyecto **tal como lo confirmó Tesorería**, con su año; cambiar el año al del cargo (`-26-` →
   `-27-`) y, si ese proyecto no existe en Kepler, **no escribir y decir cuál falta**, es del escritor (`[PGP.216.2]`),
   con el mismo freno de `[PGP.122.24]` (`proyectoDeOtroAno`). Lo da de alta Contabilidad.

**Lo que creíamos y cayó:**

| Lo que decía | Lo que midió Kepler |
|---|---|
| DCR6 / `[PGP.217]`: «dar de alta en Kepler a la arrendadora y a los créditos como acreedores» | **Ya existen y se usan**: la arrendadora de vehículos es `GAR001`, la de la camioneta `GS012`, los créditos de Banorte se capturan al banco (`GB001`) y las disposiciones de BBVA a `AB002`. Lo que falta no es el alta, es que Contabilidad confirme las cuentas (D5 del anexo EC) |
| Las 13 domiciliaciones de 2169 son «por clasificar» | Son **la arrendadora de vehículos**: la clase sale de su historia en Kepler |

**Cómo queda (items `[PGP.216.1]` y `[PGP.216.2]`):**

- **La plantilla se deriva, no se copia:** la Suite la calcula de la historia de los cargos de cada renglón (el mismo
  camino de arriba), la prellena en «Revisar» con *«así lo capturó Finanzas N de M veces»* y ofrece las otras formas.
  Tesorería la confirma —por concepto, aparte de confirmar el contrato, mientras esté propuesto o vigente— y **sólo
  entonces se guarda** (dato propio). Una ambigua no se prellena sola: se elige.
- **Construido el 2026-12-09 (`[PGP.216.1]`, sin commit en `origin`):**
  - la regla pura en `libs/contracts/src/finance/plantilla-kepler-de-cargo.contract.ts`; la lectura de Kepler en
    `libs/finance` con dos lectores compartidos nuevos (`shared/gasto-de-kepler.sql.ts` y `shared/catalogo-kepler.sql.ts`)
    y el pago→gasto de `[CG.146]` reusado (`aplicacionesDeEstosPagos`);
  - la plantilla confirmada vive en 9 columnas `kepler_*` de `finance.charge_contract_lines`, con un CHECK que exige lo
    completo (gasto/IVA: concepto, proyecto y departamento; abono: el folio) y la firma;
  - el servidor revisa contra el catálogo de Kepler de **esa** sucursal antes de guardar (acreedor, concepto con cuenta,
    proyecto, departamento; en abono, que el gasto esté vivo y sea de ese acreedor). El folio se acepta sin los ceros
    (`10185` = `0010185`: 12,700 de 12,700 folios de gasto de 2026 son de 7 dígitos, medido el 2026-12-09) y se guarda
    como está en Kepler;
  - cada forma dice su **último gasto `X-A-10` por folio y sucursal**: el documento fuente se ubica desde la pantalla;
  - en «Revisar», después del PDF, sección «Cómo se captura en Kepler» y, junto a «Qué es», lo que dice Kepler del tipo
    cuando la propuesta está por clasificar. Un solo botón confirma los conceptos listos, uno tras otro; si uno falla,
    los demás quedan y el que falló conserva lo elegido. El acreedor se elige por nombre del catálogo de Kepler de esa
    sucursal (`kdxd`); si la forma elegida no es la más usada, se dice («la forma más usada es otra»);
  - una **auditoría independiente** del mismo día (veredicto «no listo») encontró tres 🔴, verificados y corregidos:
    una etiqueta de calidad junto a una forma que no era la dominante; lo elegido y no confirmado se perdía al volver
    a leer el mismo contrato, y la página apagaba «sin guardar» al subir el PDF; dos textos de consecuencia falsos para
    la nómina semanal (ahora salen de lo que hace el servidor al confirmar);
  - medido contra prod (sólo lectura): la lectura de un contrato tarda ≈ 1.1 s, casi todo en la vista de `[PGP.212]`.
    De 210 cargos legibles del C0 salen **186**: el lector nuevo no usa un pago ya casado a otro movimiento del banco
    (evita que un pago vote dos veces);
  - **probado contra Postgres real el 2026-12-09** (Docker local, base nueva que se crea y se borra, como
    `app_runtime`): `test-newdb-pgp2161-plantilla-kepler.js` 40/40 con los cuerpos de la pantalla, y las suites de
    `[PGP.210]`–`[PGP.215]` sobre la misma base, en verde. Siete mutantes del servidor, los siete rojos; uno (tomar un
    pago cuando un cargo tiene dos candidatos) sobrevivía a la primera versión de la prueba y se agregó su negativa;
  - **prueba visual el 2026-12-09** en escritorio, Fold 7, celular y oscuro, sin levantar la API: el servicio real
    contesta en el mismo proceso contra Docker, con datos de prueba (no de prod). La propuesta, el doble clic (un solo
    envío), el rechazo del servidor, el catálogo que falla, la ambigua y «sin dato de Kepler» se ven y se miden; contraste
    AA y 44 px al dedo. Los dos detalles que dejó (en la ambigua lo que distinguía a cada forma quedaba a media línea;
    sin el dato de Kepler la línea confirmada traía claves sueltas) se corrigieron el mismo día: lo común se dice una
    vez, cada forma empieza por lo que la distingue y toda clave sin nombre dice qué es. No medido: con datos de prod,
    `forced-colors` y lector de pantalla.
- **Al llegar el cargo en la descarga, el gasto y su pago se escriben solos** con la cadena de `[CB.62.4]`
  (solicitud `X-A-15` → gasto `X-A-10` → pago `X-D-26`, sin escritor propio). El IVA es otro pago al mismo gasto; el
  arrendamiento de la camioneta, sólo el pago a su documento. Candado: lo que Finanzas ya capturó no se escribe
  (`cruzarConKepler`). Nace **apagado**: lo enciende Edgar por contrato.

## 4. Items

| Item | Capa | Qué | Criterio verificable |
|---|---|---|---|
| `[PGP.209]` | C0 | **Detector de cargos recurrentes**, de sólo lectura, sobre la descarga y los estados subidos (§3.2) | Control: propone los 9 contratos de la arrendadora, el de BBVA, los 2 capitales de Banorte y las cuotas fijas de §1.2. Placebo (importe +$37): 0. Mutante (quitar la regla de 3 meses) → rojo |
| `[PGP.210]` | C1 | **El contrato:** `finance.charge_contracts` y sus renglones, con `tenant_id`, audit y RLS. Migración generada (`node scripts/nueva-migracion.js`) e idempotente | `up()` real contra Postgres; cada camino de inserción probado |
| `[PGP.211]` | C1 | **El cargo de cada mes** en `finance.financial_commitments` (columnas `contract_id` y `period`, y subtipos nuevos además de factoraje, interés, amortización y otro), programado como `cargo_automatico` (§3.3) | Generar dos veces = mismas filas. FONACOT no sale dos veces. El cargo de diciembre de la arrendadora aparece antes del día 12 |
| `[PGP.212]` | C1 | **Cargo sin contrato** (§3.4) | Hoy ≈ $0.7 M sin contrato (M1). Prueba negativa: un contrato confirmado lo saca de la lista |
| `[PGP.213]` | C2 | **API de contratos:** proponer, confirmar (sólo Tesorería), editar y terminar. PDF con `ObjectStorageService` (platform-core). Contrato en `libs/contracts` | Probado contra Postgres real con el payload de la pantalla (regla 13). Permiso repartido en prod (regla 20) |
| `[PGP.214]` | C3 | **Pantalla de contratos:** propuestas por confirmar, vigentes y cargos sin contrato | `diseno` §0b por escrito. `check:pantalla` antes y después. Validación visual en los 3 perfiles |
| `[PGP.215]` | C0→C2 | **Nómina provisionada** (§3.5, DCR3). C0: qué documento `GN001` corresponde a qué viernes y si cubre todas las sucursales — **medido el 2026-11-30**: lo dice el texto del gasto («NOM SEM: 47 (2026)»), las 9 sucursales todas las semanas | Control: semana del 16-nov, banco $495,613 (3 cuentas regulares), gasto SEM 47 $672 mil (9 sucursales), provisión del lunes $562 mil. Prueba negativa (sintética: en oct–nov ninguna semana quedó sin gasto): una sucursal sin su gasto → la provisión se queda y la nombra |
| `[PGP.216]` | C0→C2 | **Cuotas fijas de comisión a Kepler** (§3.6, DCR4). C0: cómo las captura hoy Finanzas (acreedor `GB*`, grano, cuenta contable) | Sombra: lo armado = lo capturado por Finanzas, renglón por renglón. Candado: lo ya capturado no se escribe. **Depende de `[CB.62.4]`** |
| `[PGP.217]` | C0→C2 | **Escribir en Kepler también los demás cargos con contrato**: arrendamiento, seguros e intereses (DCR6). Con Contabilidad: alta de los acreedores que faltan y sus cuentas. ⚠️ **C0 del 2026-12-09 (§3.9):** los acreedores ya existen (`GAR001`, `GS012`, `GB001`, `AB002`); falta que Contabilidad confirme las cuentas | Va después de `[PGP.216]` en prod. Misma sombra y mismo candado |
| `[PGP.216.1]` | C1→C3 | **La plantilla de Kepler de cada renglón, prellenada** (§3.9): acreedor, sucursal, concepto, proyecto y departamento derivados de la historia de sus cargos; en «Revisar», con cuántas veces se capturó así y las otras formas; se guarda al confirmar. Reusa el camino de `[CB.112]` como primitivo compartido (ADR-056) | Control: los 24 renglones firmes de §3.9 salen prellenados con su forma; las 8 ambiguas, sin prellenar y con sus opciones. Prueba negativa: un renglón sin historia no inventa plantilla. El año del proyecto no lo cambia la plantilla: lo resuelve el escritor (`[PGP.216.2]`) |
| `[PGP.216.2]` | C2 | **El gasto y su pago se escriben solos al llegar el cargo** con la cadena de `[CB.62.4]`; IVA = otro pago al mismo gasto; la camioneta = sólo el pago a su documento. Apagado por contrato | Sombra: lo que armaría = lo que capturó Finanzas, renglón por renglón, en los 210 cargos legibles. Candado: lo ya capturado no se escribe. Proyecto del año inexistente → no escribe y lo dice. Espera D5 y D8 del anexo EC y que Edgar lo encienda |
| `[PGP.216.3]` | Deuda | **Un solo lector por tabla de Kepler** (ADR-056): los otros 7 archivos de `libs/finance` que leen `kdm6`/`kdco`/`kdcp`/`kdc3` por su lado pasan a `shared/gasto-de-kepler.sql.ts` y `shared/catalogo-kepler.sql.ts` | Un `grep` de esas tablas en `libs/finance` sólo encuentra los dos lectores compartidos; cada consumidor conserva sus pruebas |
| `[PGP.218]` | C2→C3 | **Antes del programa, el dinero del cargo en su cuenta** (§3.0, DCR9): saldo al cierre (Bancos) − lo programado − los cargos automáticos de 7 días − el saldo mínimo, por cuenta, con aviso al armar y al autorizar | Control: repetir el 17-jul de BanBajío 4166 (penalización por fondos insuficientes); el aviso habría salido. Si los estados subidos no traen ese saldo, se declara. Prueba negativa: sin cargos esperados, no hay aviso. Saldo viejo → «hace N días» |
| `[PGP.219]` | C0→C1 | **Interés variable calculado un día antes** (§3.3, DCR8) | C0: recalcular el interés de Banorte de octubre y noviembre con saldo, tasa y días, y que case con lo cobrado ±$1. Sin la tasa del contrato: NO MEDIDO, y el cargo queda «estimado» |

**Orden de entrega (DCR9 manda):** `[PGP.209]` detector → `[PGP.218]` aviso antes del programa → `[PGP.210]`/`[PGP.211]`
contrato y cargo del mes (+ `[PGP.219]`) → `[PGP.213]`/`[PGP.214]` API y pantalla → `[PGP.212]` sin contrato →
`[PGP.215]` nómina → `[PGP.216]` cuotas a Kepler → `[PGP.217]` lo demás a Kepler.

## 5. Métricas (medidas hoy, 2026-11-25)

| # | Métrica | Hoy |
|---|---|---|
| M1 | $ de cargos automáticos del banco sustentados por un contrato confirmado | **0 %** de ≈ $0.69 M (noviembre, 1–25; sin FONACOT, §1.7). Con la definición de `[PGP.212]` (que suma las cuotas de comisión): **0 % de $781,571** (59 cargos) |
| M2 | Cargos automáticos que estaban en el Calendario **antes** de que el banco los cobrara | **0 de 31** |
| M3 | Viernes de nómina con provisión en el Calendario | **0 de 4** (noviembre). Pagos de nómina en el Calendario: 1 de 77 |
| M4 | Cuotas fijas de comisión que la Suite escribió en Kepler | **0 de ≈ 40** al mes |
| M5 | Penalizaciones del banco por fondos insuficientes o saldo bajo | **≈ $6.4 mil de enero a noviembre**: 1 por fondos insuficientes y el resto por saldo promedio o baja facturación (§1.6) |
| M6 | Programas autorizados que dejaron una cuenta sin el dinero de su cargo automático | **NO MEDIDO**: hoy nada lo calcula. Se mide desde `[PGP.218]` |

## 6. Lo que queda abierto

Nada: DCR10 la firmó Francisco el 2026-11-25 (§2).

## 7. Riesgo inmediato, sin esperar código

Kepler sigue dando **pendiente el FONACOT de noviembre** (`GF002`, ≈ $16 mil, vencimiento 11-nov), y el banco ya lo
cobró ese día por el importe exacto. Si alguien lo programa en el Calendario, **se paga dos veces**. Tesorería: no
programarlo y registrar el pago en Kepler. Es el mismo caso que `[PGP.197]` (CD031).

Corregido con `[PGP.209]` (§1.7): FONACOT no es un cargo automático, es un pago referenciado (CIE) que alguien
de la empresa manda fuera del programa. No es un contrato de este anexo. Lo cubre la conciliación de las salidas
del banco sin programa (`[PGP.97]`): ese pago tiene que ligarse al documento `GF002` para que Kepler deje de darlo
pendiente.

**Nómina que Kepler sigue dando por pagar (C0 de `[PGP.215]`, 2026-11-30).** De los 96 gastos `GN001` pendientes que
el Calendario muestra como deuda ($1.24 M), **≈ $0.44 M son de enero a mayo**: 53 gastos viejos que nadie va a pagar
otra vez. Tesorería: no programarlos. Contabilidad: aplicarles su pago o cancelarlos en Kepler. Es el mismo caso que
el FONACOT de arriba.

## 8. Lo NO MEDIDO

- Los intereses del crédito nuevo del 20-nov a partir de diciembre.
- El plazo restante de los créditos y de los arrendamientos: sale del contrato (DCR2).
- El recargo que un acreedor mete dentro de su cargo (§1.6).
- La tasa variable de cada crédito. Hasta tener el contrato, la implícita del último cargo, «estimada» (DCR10).
- Lo que el detector no ve (§1.7): una disposición de crédito con menos de 3 meses, un cargo cuyo concepto cambia de
  forma entre estados, y el cargo de un solo mes.
- Cómo captura Finanzas hoy las cuotas fijas en Kepler (`[PGP.216]` C0).
- La historia de antes del 31-oct sale de los estados **subidos**, no de la descarga: un mes que nadie subió no está
  (agosto sólo existe en el libro, que reescribe el concepto).
- `[PGP.215]` La hora en que se capturó un gasto de nómina: `kdm1` sólo guarda la fecha del documento (`c9`) y la
  hora (`c69`), no el día en que se capturó. Que el gasto «llegue el viernes» quiere decir que su fecha es la del
  viernes.
- `[PGP.215]` La semana del texto cerca del fin de año: medida en octubre y noviembre (199 de 199 la siguen como
  semana ISO). En la semana 53 de 2026 y la 1 de 2027 no hay datos todavía. ⚠️ El 1-ene-2027 es viernes: si Kepler
  cuenta «semana 1 = la del 1-ene», va una semana adelante de la ISO todo 2027. Desde la revisión del PR (2026-12-10) el
  texto se toma sólo si su viernes no cae después del gasto: en ese caso el gasto va por su fecha y ninguna provisión se
  retira antes de tiempo. Lo que no se detecta es una numeración atrasada. Se mide con el primer gasto de nómina de enero.

## 9. Primitivos (ADR-056)

| Necesidad | Se reusa | Nuevo |
|---|---|---|
| Dónde vive el cargo del mes | `finance.financial_commitments` (TP.1), que el Calendario ya lee | sólo `contract_id`, `period` y subtipos |
| Cerrar el cargo con el banco | la liga de `[PGP.212]` + la bitácora y `SQL_SALIDAS_LIGADAS` de `[PGP.121]` (§3.3: casar por importe falla con el cobro tarde) | `cerrarCargosCobrados` |
| Reservar y pagar la obligación | `recalcularObligacion` (el cuerpo de `recalcObligation` del Calendario, movido a su archivo) | — |
| Escribir en Kepler | armador de `[CB.62]` + `gasto-kepler.armador.ts` (G.3) | — |
| Guardar el PDF | `ObjectStorageService` | — |
| El saldo de cada cuenta | `cierreDelDia` / `cuadresDeLaDescarga` de Bancos (`[CB.73]`, `[CB.85]`) | — |
| El contrato | — | `finance.charge_contracts` (dato propio, HITL) |
| El interés de un crédito (`[PGP.219]`) | `fechaEsperadaDelPeriodo` (el día del contrato, de `[PGP.211]`); la historia de las series de `[PGP.209]` vía la vista de `[PGP.212]` | `interesDelPeriodo` en `@megadulces/contracts` (regla pura) |
| Corregir el importe de un estimado | — | `ajustarImporteEstimado`: uno para el cierre (lo que cobró el banco) y el recálculo de un día antes |
| La provisión de nómina (`[PGP.215]`) | el contrato semanal (`[PGP.210]`), `financial_commitments` con su periodo, `ajustarImporteEstimado`, `SQL_SALIDAS_LIGADAS` (para no contar dos veces lo ya ligado) y la llave de `sqlKeplerPayableId`; `sumarDias` y `diaIso` de contracts | `semanaIso`/`fechaDeLaSemana` (no había semana ISO compartida: sólo un método privado de la analítica semanal, que puede usarla) y `decidirProvision` (DCR12) |

⚠️ **Deuda con nombre:** `[PR.3]` de Presupuestos también genera obligaciones mensuales, desde el plan (estado
`propuesta`). El generador mensual debe ser uno solo; se decide en `[PGP.211]` con Presupuestos. Si quedan dos, queda
anotado aquí.

**Decidido en `[PGP.211]` (2026-11-26): quedan dos, porque no generan lo mismo.** Medido (prod, sólo lectura):
`[PR.3]` tiene 312 obligaciones en `budget.expense_obligations`, todas `propuesta`, de 2027, por **rubro del plan**
(sueldos 24; operativo 288: papelería, tecnología, gastos administrativos, contables, de dirección…), ninguna en el
Calendario y **0 de 312** con concepto de arrendamiento, seguro, crédito, interés, comisión, FONACOT, domiciliación o
prima. `[PGP.211]` genera el **cargo de un contrato** del banco, ya autorizado. Si un rubro del plan llega a cubrir
cargos del banco, el sobre del plan y el cargo del contrato contarían dos veces: ese día, el rubro se descuenta del
cargo del contrato, con Presupuestos. Hoy no pasa (0 de 312).
