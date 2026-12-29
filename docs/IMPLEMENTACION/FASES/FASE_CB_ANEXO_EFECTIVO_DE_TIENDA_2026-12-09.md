# Anexo CB-EF — El cobro del efectivo de las tiendas: qué prueba el banco y qué le falta

> **Pedido** (Edgar, 2026-12-09): *«mide si la Suite puede escribir los cobros del efectivo»* y, con la respuesta,
> *«escríbelo como anexo y mide lo de los cortes»*. Es la medición de C0 del entregable **E5** («…el efectivo de la venta
> de tienda») del [anexo CB-EC](FASE_CB_ANEXO_ESCRITO_Y_CLASIFICADO_2026-12-08.md). Item: `[CB.132]`.
>
> **Respuesta: hoy no.** El banco prueba que el efectivo llegó, pero no dice **de qué tienda** es ni **de qué día de
> venta**, y ninguna regla lo deriva sin adivinar. La Suite puede escribir el cobro y repartirlo entre los cortes ella
> misma en cuanto la tienda deje esas dos llaves al depositar. **Edgar firmó DEF1, opción (a), el 2026-12-10**: la tienda
> escribe su clave y el día de venta en la referencia del depósito (§3 y §5).

## 1. Lo medido

Prod, sólo lectura, noviembre de 2026. El universo son los cobros (`U-A-5`) que teclearon las tiendas y aplicaron a sus
cortes, sin los que escribió la Suite y sin los rotulados «TARJETA»: **1,181 cobros, $32.7 M**.

| Lo que el banco dice de esos cobros | Cobros | Dinero | % del dinero |
|---|---:|---:|---:|
| Un «DEPÓSITO EN EFECTIVO» de su cuenta, mismo importe, ±3 días (casi siempre el mismo día de la captura) | 627 | $24.2 M | **74.0 %** |
| Otros renglones 1 a 1 (Practicaja o cajero, transferencia, terminal, otro) | 176 | $0.7 M | 2.0 % |
| Varios renglones posibles | 46 | $1.8 M | 5.6 % |
| Van a una clave de Kepler que no es cuenta de banco (efectivo que no pasa por el banco) | 105 | $1.9 M | 5.9 % |
| El banco no lo prueba | 227 | $4.1 M | 12.4 % |

⛔ **La referencia que teclea la tienda no sirve para separar el efectivo**: sólo 293 cobros dicen «EFECTIVO»; el resto
dice «PRACTICAJA», «MONEDA», el nombre de una ruta, una fecha o nada. Por eso el universo se clasificó por el renglón del
banco, no por la referencia.

## 2. Lo que frena

**La tienda no se deriva del banco.** Las cuentas de depósito son compartidas: en una de Santander depositan **seis**
sucursales y en otras dos, **cinco**. El renglón no trae la tienda: Santander trae su propia sucursal bancaria y su
cajero (la misma para seis de nuestras tiendas), BBVA un folio consecutivo y Banorte una referencia sin tienda. Sólo tres
cuentas son de una sola tienda.

**El día de venta tampoco se deriva.**

- El depósito es de **un solo día de venta** en 636 de los 659 cobros que el banco prueba con un depósito de efectivo, en ventanilla, Practicaja o cajero (96.5 %): la llave es el día, no el corte.
- Pero no es el día abierto más viejo: lo es en **15 de 636**. Casi todas las tiendas tienen **4 o más días «abiertos» a
  la vez** (624 de 636), por residuos que nadie cierra y por la tarjeta que todavía no llega.
- El importe elige un solo día, y es el de la tienda, en 61 de 636. Adivinarlo por suma de saldos es la «moneda al aire»
  que el proyecto ya prohibió.

**El reparto entre los cortes de un día no es un hecho que haya que copiar.** Dentro del día, la tienda reparte como sea:
el 30-oct en la 01, un depósito de Practicaja de $172,190 llenó el importe completo de cuatro cortes —con todo y su parte
de tarjeta— y los cobros de tarjeta de ese día se fueron a un quinto corte. Por eso «llenar primero el corte más viejo»
reproduce a la tienda en **0 de 659** cobros, y el efectivo esperado del arqueo (`c15`) es lo aplicado en sólo **31 de
1,058** aplicaciones: en 917 la tienda simplemente llena el saldo que le quedaba al corte. **Con el día dado, la Suite
puede repartir con su propia regla** (primero el efectivo de cada corte, del arqueo), y queda igual de bien aplicado.

## 3. Decisión DEF1 — la llave que deja la tienda al depositar

| Opción | Qué cambia en la tienda | Qué resuelve | Costo |
|---|---|---|---|
| **(a) Referencia en el depósito** ⭐ recomendada | En la ficha escribe su clave y el día de venta (p. ej. `06 1202`) | Tienda y día; la Suite reparte | Un renglón en la ficha; Tesorería confirma qué campo de referencia trae cada banco a la descarga |
| (b) Una cuenta por tienda | Deposita en la cuenta de su tienda | Sólo la tienda; el día sigue sin salir | Trámite con los bancos |
| (c) La ficha registrada en la Suite (fase CC) | Sube la foto de la ficha y elige el día | Tienda y día | La tienda sigue interviniendo, aunque ya no teclee en Kepler |

✅ **Firmada (a) por Edgar el 2026-12-10.** Era la recomendada: es la única que da las dos llaves sin trámite y sin que la tienda deje de capturar algo en la
Suite. Antes de construir, se mide con dos semanas de depósitos que la referencia llega a la descarga de cada banco.

## 4. Lo que NO se midió

- Si el efectivo depositado de un día **cuadra** con el efectivo de su arqueo (la diferencia del 30-oct en la 01 fue
  $5,815.69, sin causa). — NO MEDIDO.
- Qué es la clave de Kepler que no es cuenta de banco (5.9 % del dinero): si es Caja General, su testigo es el libro de
  efectivo (fase LE), no el banco. — NO MEDIDO.
- Diciembre y otros meses: todo lo de arriba es noviembre. — NO MEDIDO.

## 5. Dónde llega la referencia en cada banco (medido el 2026-12-10)

Prod, sólo lectura: los 2,052 renglones de depósito en efectivo del 1-nov al 9-dic, por banco. La pregunta es si la descarga
ya trae un campo que teclea quien deposita, porque ahí es donde la Suite leería la llave.

| Banco | ¿La descarga trae algo tecleado al depositar? | Prueba |
|---|---|---|
| BBVA, ventanilla y Practicaja | **Sí**, al final del concepto | 88 renglones ya traen un código `C` + 4 dígitos: 65 en ventanilla y 23 en Practicaja |
| BanBajío | **Sí**, después del importe | 37 renglones traen un código, y uno el nombre de un cliente |
| Banorte | **Sí**, el campo `REF` | Hoy casi siempre trae `0` o un dígito: existe, pero nadie lo llena |
| Banamex | El campo existe («Referencia Numérica», «Referencia Alfanumérica») | Vacío en los 57 renglones |
| Santander, ventanilla y cajero | **No medido**: sólo trae un número del banco | Ningún renglón trae algo que se vea tecleado |

⭐ El código `C` + 4 dígitos que ya aparece en BBVA y BanBajío lo teclea alguien hoy, y llega a la descarga: el camino
existe. Qué es ese código (¿un cliente que paga a crédito?) — NO MEDIDO; no es el formato de DEF1 y no estorba.

**El formato.** Para que quepa en cualquier campo de referencia, aun en uno que sólo acepte números, la llave va **sólo con dígitos y sin espacios**:
clave de sucursal (2) + mes (2) + día (2) de la venta. El efectivo de la venta del 2 de diciembre de la 06 se deposita con
la referencia **`061202`**. El año no hace falta: el depósito llega a más tardar unos días después.

## 6. Lo que sigue

1. **Un depósito de prueba por banco y canal** (Tesorería): ventanilla de BBVA, Practicaja de BBVA, BanBajío, Banorte,
   Banamex y Santander (ventanilla y cajero), cada uno con su referencia de seis dígitos. Al día siguiente se mide en la
   descarga dónde quedó. Santander decide si basta (a) o hace falta otra salida para sus cuentas.
2. **El aviso a las tiendas**, que manda Edgar o Tesorería, cuando los bancos estén probados.
3. **C1 en la Suite**, sin escribir en Kepler: leer la llave de cada renglón del banco, ligarlo a la tienda y al día, y
   mostrar en Bancos qué depósito trae llave, cuál no y cuál no cuadra con el efectivo de su arqueo. Escribir el cobro
   en Kepler (C2) va después, detrás de su interruptor por sucursal y con su ensayo, como la tarjeta.

Mientras la tienda no deposite con la llave, el cobro del efectivo lo sigue tecleando ella en Kepler: nada cambia hasta
que llegue el primer depósito con referencia.

## 7. Instrucción para Tesorería — los depósitos de prueba

> Para: Tesorería. Se puede reenviar tal cual.

**Para qué.** Desde ahora, cada tienda va a escribir una referencia de seis dígitos al depositar el efectivo de su venta.
Con esa referencia la Suite sabrá de qué tienda y de qué día es cada depósito, sin que nadie lo teclee. Antes de pedírselo
a todas las tiendas hay que comprobar que cada banco deja pasar la referencia hasta su estado de cuenta.

**La referencia.** Seis dígitos, sin espacios ni letras: la clave de la tienda (2), el mes (2) y el día (2) **de la
venta**, no del depósito. El efectivo que vendió la 06 el 11 de diciembre se deposita con **`061211`**, aunque se
deposite el 12.

**Qué hacer.** Seis depósitos, uno por banco y canal. **No es dinero extra**: es el depósito normal de ese día de esa
tienda, con la referencia escrita.

| Banco y canal | Tienda que deposita ahí más seguido | Dónde se escribe |
|---|---|---|
| Santander, ventanilla | 08 | En la ficha, en «Referencia» |
| Santander, cajero | 01 | Si el cajero pide referencia; si no la pide, anotarlo |
| BBVA, ventanilla | 04 | En la ficha, en «Referencia» o «Concepto» |
| BBVA, Practicaja | 08 | Cuando la máquina pida referencia o concepto |
| BanBajío, ventanilla | 03 | En la ficha, en «Referencia» o «Concepto» |
| Banorte, ventanilla | 06 | En la ficha, en «Referencia» |

**Dos reglas para la tienda:**
- Una ficha por cada día de venta. Si junta dos días, son dos depósitos, cada uno con su referencia.
- Si el banco no deja escribir la referencia, se deposita igual y se avisa: eso es justo lo que buscamos saber.

**Después.** Avisar a Sistemas qué tienda depositó, en qué banco y en qué fecha. Al día siguiente revisamos en la descarga
del banco dónde quedó la referencia y les decimos si ese banco ya está listo.

## 8. Ficha de C1 — la llave del efectivo, leída en Bancos (`[CB.132.1]`)

```
FICHA: CB.132.1 — La llave del efectivo, leída en Bancos (C1, sin escribir en Kepler)
1. Acto:       Tesorería sabe a qué venta de tienda pertenece cada depósito en efectivo.
2. Quién:      Tesorería (finanzas, finanzas_operativo), en computadora, en la oficina. Miran, sin actuar,
               los mismos roles que hoy abren «Cobros de tarjeta» (7 roles, 132 consultas en 4 días de los
               últimos 30). Las tiendas no la usan: sólo depositan con la referencia (§7).
3. Cuándo:     desde el primer depósito de prueba con referencia. No es un evento con gente a la vez.
4. Tamaño:     MEDIANO. A.5: dos papeles (Tesorería; las tiendas cambian cómo depositan) → sí; maneja
               dinero → sí; cambia un dato que otra pieza lee → no (sólo lee); módulo nuevo o escribe en
               Kepler → no (una pestaña en Bancos); evento → no. Si se cuenta como papel a quien sólo
               mira (Contabilidad, Dirección), sería grande.
5. Datos:      - El renglón del banco: finance.bank_statement_lines (concepto y referencia), de las
                 descargas que ya entran. Medido el 2026-12-10 (§5): BBVA, BanBajío y Banorte traen texto
                 tecleado; Santander, NO MEDIDO hasta la prueba.
               - La llave: exactamente seis dígitos SSMMDD, sucursal que existe, fecha válida, de 0 a 7
                 días antes del depósito (el depósito llega de 1 a 4 días después de la venta).
               - Los cortes del día y su efectivo esperado: kepler_ods.kdm1 (U-D-23) y kdpv_folio_caja
                 (c15), con el saldo de analytics.kepler_kdm5_vigente.
               - Dinero en pesos, el importe cobrado (con impuestos, como el corte).
               - Testigo: el cobro que la tienda sigue tecleando en Kepler. Mientras conviven, la llave se
                 compara contra la tienda y el día que ella eligió.
6. Heredado:   - Bancos › Ingresos ya agrupa la «venta de tienda» por sucursal a partir del cobro casado:
                 no se contradice; la pestaña nueva enlaza ahí.
               - «Cobros de tarjeta» (bancos-terminal y su motor): el mismo molde, y en C2 el mismo camino
                 para escribir el cobro.
               - El código «C» + 4 dígitos que alguien ya teclea en BBVA y BanBajío no es la llave: el
                 lector exige seis dígitos exactos.
7. Decisiones: D1 · Dónde vive: pestaña nueva «Efectivo de tienda» junto a «Cobros de tarjeta» (recomendada),
                    o un bloque dentro de Ingresos.
               D2 · Ventana del día de venta: 0 a 7 días antes del depósito (recomendada).
               No lo resuelve: Santander hasta la prueba; la clave de Kepler que no es banco (5.9 %); el
               depósito que junta dos días (§7 pide una ficha por día).
8. Rebanadas:  R1 C0–C1: el lector de la llave y la liga depósito → tienda → día → cortes, con pruebas.
               R2 C2: el endpoint de sólo lectura, con su permiso.
               R3 C3: la pestaña, con lo que espera arriba (depósitos sin llave o que no cuadran).
               R4 C4: Tesorería la usa con los depósitos de prueba. Primero en usarla: Tesorería.
9. Pruebas:    - Del lector: 061211 vale; C2052, 0, once dígitos, 061332, sucursal 09 y día futuro no valen.
               - Control negativo sobre noviembre: cero llaves, porque nadie la usaba.
               - Contra Postgres real en el CI: la liga con cortes y arqueo de prueba.
               - Testigo: cada depósito de prueba contra el cobro que tecleó la tienda (misma tienda y día).
               - Simulacro: con los seis depósitos de §7, en cuanto lleguen.
```

### 8.1 Construido el 2026-12-10 (R1 a R3, sin escribir en Kepler)

Edgar firmó la ficha ese día: **D1** pestaña nueva «Efectivo de tienda» junto a «Cobros de tarjeta», **D2** ventana de 7 días.

- **R1, el lector y la liga** (`libs/finance/src/lib/bank/efectivo-tienda/`): la llave son exactamente seis dígitos
  solos, sucursal que existe (las que tienen arqueo en los últimos 90 días, del dato) y día de venta de 0 a 7 días antes
  del depósito; dos llaves distintas en un renglón no eligen ninguna. Los testigos (arqueo del día y cobro de la tienda) se
  leen sólo para los renglones con llave.
- **R2, el endpoint** `GET finance/bank/efectivo-tienda`, sólo lectura, con `FINANCE_BANK_VER` (ya repartido: lo abren
  los mismos roles que «Cobros de tarjeta»).
- **R3, la pestaña** en Bancos › Contra Kepler: arriba cuántos depósitos traen la referencia; luego lo que no cuadra (días
  contra su arqueo, cobros de la tienda que dicen otro día); abajo los depósitos, con y sin referencia.

**Medido contra prod, en sólo lectura, el mismo día:**
- Control negativo: noviembre, 1,575 depósitos en efectivo, **cero** llaves (nadie deposita con ella todavía). La lectura
  tarda 0.2 s.
- Con una llave puesta en memoria a cada renglón, para recorrer los testigos con datos reales: 4 s; el cobro de la tienda
  aparece solo en 682 depósitos, 862 no tienen cobro por el mismo importe y 31 tienen dos o más.

**Falta:** R4, que Tesorería la use con los depósitos de prueba de §7. Hasta que lleguen, la pestaña dice «Ningún depósito
trae todavía la referencia de la tienda».

---

## 9. Ficha de C2 — escribir el cobro del efectivo en Kepler (`[CB.132.2]`)

> Pedida por Edgar el 2026-12-24 («necesito que hoy se puedan escribir todos los ingresos… primero la ficha de tienda»).
> ⛔ **Tamaño GRANDE: sin la firma de Edgar no se escribe código.** La ficha va arriba del doc de fase y todas sus
> decisiones se firman antes de la rebanada que las usa (método §A.5).

### 9.0 Lo que se midió el 2026-12-24 contra prod, en sólo lectura, antes de escribir la ficha

Host `192.168.0.222:5434`, `system_identifier` 7688376744939610156, rol `edgar` (sólo lectura). Ventana: 30 días
(24-nov a 24-dic), abonos (`amount_in > 0`), sin borrados. «Falta» = sin documento de Kepler casado
(`recon_status <> 'matched'`) — es el testigo que usa el sistema, no prueba la ausencia en Kepler.

**El tamaño del hueco.** De 3,159 abonos, 2,667 están en Kepler y **492 no ($18.6 M)**. El efectivo es el bulto:

| Tipo de ingreso | Total | En Kepler | Falta | Monto que falta |
|---|---:|---:|---:|---:|
| **Depósito en efectivo** | 1,781 | 1,471 | **310** | **$10,876,570** |
| Transferencia recibida | 366 | 300 | 66 | $4,821,349 |
| Terminal punto de venta | 530 | 471 | 59 | $463,647 |
| Otro | 297 | 265 | 32 | $607,377 |
| Devolución / compensación de pago nuestro | 16 | 0 | 16 | $1,794,299 |
| Venta de sucursal (texto) | 135 | 126 | 9 | $10,494 |
| Traspaso / inversión propia | 34 | 34 | 0 | — |

La suma por familia da el total: control hecho. **No es retraso de captura, es rezago:** 265 de los 492 pasan de
5 días ($9.6 M); 78 depósitos en efectivo pasan de 15 días. Los ingresos entran a Kepler por tres documentos:
`U-A-5` (1,640 movs), `U-A-7` (904) y `N-A-26` (143).

**⛔ DEF1 no ha arrancado, y sin ella no hay llave.** De los **1,461** depósitos en efectivo de diciembre, **0** traen
la referencia `SSMMDD`; 97 traen seis dígitos, ninguno con clave de sucursal válida. El lector de `[CB.132.1]` está
construido y mirando una bandeja vacía. El control negativo de noviembre (cero llaves) sigue dando cero en diciembre:
no es que el lector falle, es que nadie deposita con la referencia.

**⛔ Los dos datos que el escritor necesita siguen sin estar en el renglón del banco** — se confirma `[CB.132]` C0 y
se afina con el dato de hoy:

| Lo que el escritor necesita | Medido el 2026-12-24 |
|---|---|
| **Qué tienda** | La cuenta no la dice. De 10 cuentas con depósitos en efectivo casados, **8 mezclan de 2 a 7 sucursales**; Santander 2169 reparte 161 depósitos entre **7** sucursales y su dominante es **33.5 %**. Sólo BBVA 2182 (04) y BBVA 6586 (06) son de una sola. |
| **Qué día de venta** | Sobre 377 depósitos en efectivo casados a `U-A-5` en 14 días: la persona aplica a **un solo día de venta en 97.3 %** (367) y a un solo corte en 79.6 % (300) — no mezcla días—, pero la regla «el corte del día anterior» reproduce su elección en **31.3 %**. El desfase banco − corte se reparte entre 0 y +9 días (moda +1, 119 de 377). 70 % empieza en la ventana [0,3]. |

⭐ **La diferencia contra el frente de terminal, y es la buena noticia:** allá la persona mezclaba cortes y su caja era
arbitraria (`CB.101.4`); acá **el día de venta es único por depósito en 97.3 %**. El dato existe y es limpio: lo que
falta es quién lo dice. Por eso DEF1 (la referencia) sigue siendo el camino correcto, y lo que está roto es su arranque.

### 9.1 La ficha

```
FICHA: CB.132.2 — El cobro del efectivo de tienda, escrito en Kepler (C2)
1. Acto:       La Suite escribe en Kepler el cobro U-A-5 del efectivo que la tienda depositó, aplicado al
               corte U-D-23 de su día de venta, y la tienda deja de teclearlo.
2. Quién:      Lo escribe la Suite. Lo dispara quien sabe el día de venta: la TIENDA al depositar (por la
               referencia SSMMDD, DEF1) o Tesorería desde Bancos (D3). Miran: Tesorería (finanzas,
               finanzas_operativo) y Contabilidad. Las tiendas, en su equipo de siempre.
3. Cuándo:     No es un evento con gente a la vez. ⛔ Pero cae en la veda de los inventarios del 26, 27 y 28
               de diciembre: esos días no sale nada a prod de ningún módulo (regla 10). Ventana real: del
               29-dic en adelante, o antes del 26 sólo si la firma y el ensayo caben hoy y mañana.
4. Tamaño:     GRANDE. A.5: dos papeles o más (tienda, Tesorería, Contabilidad mira) → sí; maneja dinero
               → sí; cambia un dato que otra pieza ya lee (el saldo del corte, la póliza kdc2AAMM y
               kdc126) → sí; ESCRIBE EN KEPLER → GRANDE; evento con gente a la vez → no, pero con veda
               por el inventario. Consecuencias: ficha firmada arriba del doc de fase, todas las
               decisiones firmadas antes de su rebanada, simulacro por papel con cuentas reales aprobado
               por escrito 2 días antes, y se suelta fuera de las horas en que se usa.
5. Datos:      - El renglón del banco: finance.bank_statement_lines (concepto y referencia) y su
                 finance.bank_movements. Lo que NO trae, medido hoy: la tienda (cuentas de hasta 7
                 sucursales) ni el día de venta.
               - La llave SSMMDD: ya la lee efectivo-tienda.llave.ts. Hoy da CERO en 1,461 depósitos.
               - Los cortes y su saldo: kepler_ods.kdm1 (U-D-23), kdpv_folio_caja (c15 efectivo),
                 analytics.kepler_kdm5_vigente.
               - Dinero en pesos, importe cobrado CON impuestos, como el corte. Fecha del depósito con
                 zona de México.
               - Testigo: el cobro U-A-5 que la tienda sigue tecleando (1,471 en 30 días). Mientras
                 conviven, cada cobro de la Suite se compara contra el de la tienda: misma tienda, mismo
                 día de venta, mismo importe.
6. Heredado:   - El escritor NO se inventa: se generaliza el de «Cobros de tarjeta» (bancos-terminal),
                 que ya escribe U-A-5 contra un corte D-23-1 y lleva 211 escrituras en 30 días con 209
                 'escrito', 1 'cedido' y 1 'rechazado'. Cambia quién elige el corte, no el escritor.
                 La huella completa del U-A-5 está medida en el anexo de terminal §2.1 (kdm1, kdue,
                 kdm5, póliza kdc2AAMM con un abono 115 POR CORTE, y kdc126 en los dos juegos).
               - El lector de la llave, el endpoint y la pestaña de [CB.132.1]: ya construidos.
               - Los candados de terminal §2.3: la Suite cede ante un hecho de Kepler, y después del
                 encendido nadie más escribe.
               - ⛔ Lo que NO se hereda: la regla de reparto de terminal. Allá se refutó; acá el día es
                 único en 97.3 % y hay que medir la suya (R0).
7. Decisiones: D3 · QUIÉN dice la tienda y el día, que es lo único que falta. (a) RECOMENDADA: arrancar
                    DEF1 de verdad — Tesorería hace los depósitos de prueba de §7 y se avisa a las nueve
                    tiendas; la Suite escribe sólo lo que trae referencia, y lo demás sigue como hoy.
                    (b) Una pantalla donde la tienda o Tesorería elige tienda + día y la Suite escribe.
                    (c) Las dos: (a) como camino principal y (b) para lo que llegue sin referencia.
               D4 · Qué pasa con los 310 rezagados ($10.9 M): se dejan a la captura de siempre
                    (recomendada: son de días ya pasados y su referencia nunca va a llegar), o se
                    repescan con la pantalla de D3(b).
               D5 · Dónde se enciende primero: UNA tienda (recomendada: la 04 o la 06, las dos únicas
                    con cuenta propia, donde el banco sí dice la tienda y sobra media incógnita), y las
                    demás tras su ensayo.
               D6 · Si la referencia viene pero el día ya está cerrado o el corte no tiene saldo: se
                    detiene con su motivo (recomendada) o se aplica al corte abierto más cercano.
                    ⛔ Escribir contra el corte equivocado es el error silencioso de [CB.62.45].
               No lo resuelve esta ficha: Santander sigue NO MEDIDO para el campo que teclea quien
               deposita (§5); el depósito que junta dos días de venta (§7 pide una ficha por día).
8. Rebanadas:  R0 C0 · MEDIR la regla de reparto entre los cortes del día, antes de escribir nada: dado
                  tienda y día, ¿el importe del depósito se reparte de una sola forma entre los cortes
                  con saldo? Criterio, el de [CB.101.4]: ≥ 98 % igual a lo que hizo la persona, con
                  placebo de otra tienda muy por debajo. Si no pasa, C2 no se abre y se dice por qué.
               R1 C1 · El armador del cobro del efectivo, puro y con pruebas: de (tienda, día, importe)
                  a los renglones de kdm1/kdue/kdm5/póliza, generalizando el de terminal.
               R2 C2 · El escritor contra el Kepler de la sucursal, con llave de idempotencia,
                  interruptor por sucursal, bitácora (finance.bank_cash_kepler_writes, el molde de
                  bank_terminal_kepler_writes) y verificación del efecto. Ensayo primero ({ensayo:true}).
               R3 C3 · El botón y el estado en la pestaña «Efectivo de tienda» que ya existe, con su
                  permiso repartido en prod antes de cerrar (ley 8).
               R4 C4 · Una persona de Tesorería y una de la tienda piloto lo usan con depósitos reales,
                  en su equipo. Primero en usarla: Tesorería.
9. Pruebas:    - De R0: el placebo con los cortes de otra tienda, y la mutación de la ventana de días
                 (si moverla no cambia el resultado, la medición no mide).
               - Del armador: contra la huella medida del U-A-5 de terminal, campo por campo.
               - Del escritor: contra Postgres real en el CI, con el rol de la app, nunca como
                 superusuario; prueba negativa de cada candado (sin interruptor NO escribe; repetido NO
                 duplica; corte sin saldo se detiene).
               - Testigo: cada cobro que escriba la Suite contra el que tecleó la tienda ese día.
               - Control negativo: con la bandera apagada, cero escrituras — y que la prueba lo vea.
               - Simulacro del proceso con sus fallas (A.3b), en copia, antes de que lo use una persona.
```

### 9.2 Lo que esta ficha dice que NO se puede hoy

**No se pueden escribir hoy todos los ingresos de efectivo, y no por código faltante.** El escritor se puede
generalizar del de terminal en días; lo que no existe es el dato: **de qué tienda y de qué día** es cada depósito. Hoy
el banco no lo dice en 8 de cada 10 cuentas, y la referencia que lo resolvería lleva 14 días firmada con **cero** uso.
Escribir sin eso sería afirmar en Kepler un día de venta que nadie midió — lo mismo que detuvo el frente de terminal.

Lo que sí destraba de inmediato es **D3**: que los depósitos de prueba de §7 se hagan y las tiendas empiecen a
depositar con la referencia. Es una orden de operación, no una rebanada de código.

### 9.3 El patrón del depósito, banco por banco (medido el 2026-12-26, a pedido de Edgar)

Edgar preguntó si en los depósitos que ya existen hay **alguna referencia que diga de qué sucursal es**. Se buscó sobre
los 1,439 depósitos en efectivo de diciembre y sobre los 1,451 casados a `U-A-5` de 60 días, mirando el concepto
COMPLETO y la columna `reference` de la línea cruda.

⚠️ **Primero, un defecto del instrumento, corregido.** Las lecturas del 24-dic cortaban el concepto a 26–30
caracteres y mostraban colas como `REF0 NSC2026…`. El concepto completo de Banorte es
`DEP.EFECTIVO REF0 NSC20261202000000005260IDND8956`: lo que parecía ruido eran **tres campos distintos**. Un texto
truncado no es el texto.

**Dónde pone cada banco lo que teclea quien deposita, y si llega algo:**

| Banco | Depósitos (dic) | Campo donde iría la referencia | Qué llega hoy |
|---|---:|---|---|
| SANTANDER | 488 | `reference` de la línea; el concepto es sólo «DEPOSITO EN EFECTIVO» / «… ATM» | 364 de 488 con `reference`, 214 valores distintos: **folios correlativos del banco**. Si el campo acepta lo tecleado, **sólo lo dice un depósito de prueba** (§7). |
| BBVA | 399 | `reference` de la línea; el concepto trae `PRACTIC/******<cuenta>` | 391 de 399, 285 valores distintos: correlativos. Mismo pendiente que Santander. |
| BANORTE | 369 | **`REF` dentro del concepto** | **183 de 191 llegan en `REF0`** — el campo existe y trae un **cero**. Sólo 8 traen algo. |
| BBAJIO | 142 | **texto libre después del importe** | **9 depósitos en 120 días** (`C2017`, `C2022`, `C2023`), todos en BB 506. No es un hábito. |
| BANAMEX | 41 | **`Referencia Númerica:` y `Referencia Alfanúmerica:`**, con nombre propio en el concepto | **las dos vacías en 41 de 41**. |

⭐ **El hallazgo que cambia la conversación: el campo existe en los cinco bancos.** Lo que no se puede afirmar es que
llegue libre. **Sólo Banorte tiene un campo aparte para lo que teclea quien deposita** (`REF` dentro del concepto), y
ahí llega un `0`. En los otros cuatro, el único campo de referencia **lo ocupa el propio banco con su folio**: Banamex
lo trae rotulado y en blanco, pero Santander, BBVA y BanBajío lo llenan ellos. DEF1 **no necesita que ningún banco
cambie nada**.

> ⛔ **Segunda corrección, §12.1.** Este párrafo siguió diciendo «tampoco está probado que lo tecleado sobreviva el
> viaje en cuatro de los cinco». **También era falso, y por la misma causa: estaba leyendo el campo equivocado.** El
> campo del depositante no es el que el parser guarda en `reference`; en BBVA son 8 caracteres de ancho fijo pegados
> al folio, y `referencia-del-depositante.ts` ya lo resolvía desde `[CSU.51]`. Medido con el campo correcto: **llega en
> BBVA (189), Santander (396) y BanBajío (52)**, y falta sólo en Banorte (13 de 712) y Banamex (0 de 92). Toda esta
> sección se lee con §12.1 al lado.

> ⛔ **Corrección del 2026-12-26, misma tarde.** Este párrafo decía «el campo existe y **llega vacío**», y de ahí
> salían «el campo vacío de Santander y BBVA» de §9.3 y «los dos bancos donde falta probar» del reporte a Edgar. Es
> falso para tres de los cinco: medido sobre los 1,483 depósitos en efectivo de diciembre (filtro
> `EFECTIVO|PRACTICAJA|VENTANILLA`), `reference` llega **lleno** en 364 de 488 en Santander, 391 de 399 en BBVA y 186
> de 186 en BanBajío, siempre con folios del banco (`000000174632`, `0000000000C2004`, `10073039351`). La tabla de
> arriba ya lo decía bien en su columna «Qué llega hoy»; la que mentía era la frase destacada, que es la que se cita.
> Y en Banorte, con este recorte: **364 de 369 traen `REF0`** y 5 traen un número de 11 dígitos (`REF27003346065`),
> que por su largo no es efectivo de tienda.

**⛔ Y la respuesta a la pregunta de Edgar es NO: la plaza del banco no identifica la tienda.** Los bancos sí traen de
dónde salió el depósito —Banamex `Sucursal: 434`, Banorte `IDND8956`, BanBajío los últimos 5 dígitos del `Recibo #`,
Banorte a veces la plaza en texto («GUADALAJARA»)—, pero esa señal es casi la misma que la cuenta:

| Predictor de la sucursal de Kepler | Acierto sobre 1,451 depósitos casados |
|---|---:|
| Piso: adivinar siempre la sucursal más frecuente | 25.4 % |
| La cuenta bancaria sola | 60.4 % |
| La cuenta **+ la plaza del banco** | **63.1 %** (+2.7 puntos) |

⚠️ El 63.1 % está **inflado**: el dominante se eligió sobre el mismo conjunto con el que se mide, así que en datos
nuevos daría menos. Aun así inflado, queda muy lejos del **≥ 98 %** que exige el criterio de `[CB.101.4]`. `IDND`
parecía fuerte por sí solo (88.9 % en 280 depósitos) pero tiene **dos valores** que calcan las dos cuentas de Banorte:
no es información nueva.

**Lo que esto cierra y lo que abre.** Cierra la idea de deducir la tienda del texto que el banco ya manda: no está.
Abre una pregunta más barata que construir nada — **si el campo vacío de Santander y BBVA acepta lo que se teclea en
ventanilla**, porque entre los dos son 887 de los 1,439 depósitos del mes.

### 9.4 El formato de la referencia, y qué cobra Santander (2026-12-26)

#### ⚠️ «Santander cobra por referencia»: es verdad, pero son DOS cosas distintas

Los tarifarios públicos de Santander México sí cobran el referenciado, y el precio cambia por paquete: la hoja BEI
3/2026 pone **$20.00** por operación adicional de «Concentración - Recepción de Pagos (Depósito y Pago Referenciado)»;
Tarifas Banca Empresas, **$14.00**; los paquetes PYMES (Enlace), **$12.00** de depósito referenciado adicional. Son
cargos **adicionales**: cada paquete incluye un volumen y lo que pasa se cobra aparte.

⛔ **Pero eso es el PRODUCTO contratado, no el acto de escribir un número en la ficha de ventanilla.** Son dos cosas:

| | Qué es | Cuesta |
|---|---|---|
| Servicio «Depósito Referenciado» | Producto de concentración que se contrata: el banco identifica el pago con la referencia que nosotros definimos y la entrega en el archivo | $12 a $20 por operación adicional, según paquete |
| **Lo que DEF1 necesita** | Que quien deposita escriba el número en la ficha, y que ese texto llegue a la descarga | **nada, si el campo ya viaja** |

**Medido en lo que Santander ya nos cobra** (90 días, cargos de las cuatro cuentas): aparecen `ADMINISTRACION RENTA`,
`COBRO IVA`, `I V A POR COMISION`, `RENTA TERMINAL PUNTO DE VENTA` y `CUOTA AFILIACION TPV`. **Ningún cargo de
depósito o pago referenciado**: hoy el servicio no está contratado. Si se contratara sólo para el efectivo, el techo
serían los 488 depósitos de Santander de diciembre × $12–$20 = **$5,856 a $9,760 al mes**, antes de descontar lo que
el paquete ya incluya.

⭐ **Por eso el depósito de prueba de §7 vale más que una cotización:** si el número tecleado en ventanilla aparece en
la descarga, DEF1 sale en **cero pesos** y no hace falta contratar nada. Si no aparece, recién ahí la pregunta es
cuánto cuesta el producto. El orden correcto es probar primero.

#### El formato: `SSMMDDV`, siete dígitos

**Restricciones medidas**, no supuestas, sobre los valores de `reference` de diciembre:

| Banco | Largo observado | ¿Sólo dígitos? |
|---|---|---|
| **BANORTE** | **4 a 7** — el techo más bajo | 471 de 471 |
| BANAMEX | 8 exacto | 89 de 89 |
| SANTANDER | 7 a 12 | 446 de 461 |
| BBVA | 2 a 15 | 885 de 1,048 |
| BBAJIO | 10 a 13 | 244 de 244 |

⚠️ Es el largo de lo que **el banco** manda hoy, no el límite del campo de captura; pero es la mejor evidencia que
hay sin probar. Mandan dos cosas: **Banorte no pasa de 7**, y el mínimo común denominador es **numérico** (Banamex
separa «Referencia Númerica» de «Alfanúmerica»; si el formato es sólo dígitos, entra en las dos).

```
  S S M M D D V      ← 7 dígitos, sólo números
  │ │ │ │ │ │ └── dígito verificador (Luhn de los 6 anteriores)
  │ │ │ │ └─┴──── día de la VENTA (no el del depósito)
  │ │ └─┴──────── mes de la VENTA
  └─┴──────────── clave de la tienda (01 a 08)
```

**La tabla para la venta del 11 de diciembre**, una por tienda: `01` → `0112110` · `02` → `0212118` ·
`03` → `0312116` · `04` → `0412114` · `05` → `0512111` · `06` → `0612119` · `07` → `0712117` · `08` → `0812115`.
La misma tienda 06 en días seguidos: 11-dic `0612119`, 12-dic `0612127`, 13-dic `0612135`, 24-dic `0612242`,
5-ene `0601054`.

**Por qué el verificador, medido:**

| Control | 6 dígitos (`SSMMDD`, lo firmado) | 7 dígitos (`SSMMDDV`) |
|---|---|---|
| Falsos positivos sobre los 2,555 renglones de ingreso de diciembre | **0** (de 1,290 cadenas de 6 dígitos) | **0** (de 1,187 cadenas de 7) |
| Dedazo de **un** dígito | pasa como otra llave **válida** | **54 de 54 atrapados (100 %)** |
| Transposición de dos dígitos vecinos | pasa | **4 de 4 atrapadas** |

⛔ **El verificador no se pide por el falso positivo** —los dos formatos dan cero contra el ruido real del banco—
**sino por el dedazo.** Con 6 dígitos, teclear `061212` en vez de `061211` manda el dinero al corte del día siguiente:
una llave perfectamente válida, apuntando al día equivocado. Es el error silencioso de `[CB.62.45]`, y acá lo comete
quien deposita, no el programa. Con el verificador, ese dedazo no es llave y el depósito queda visible como «sin
referencia», que es la falla barata.

**D7 · Qué formato se adopta.** ✅ **FIRMADA (a) por Edgar el 2026-12-26**: `SSMMDDV` de siete dígitos. Se descartó
(b), los seis de DEF1, por el dedazo.

#### 9.5 Construido el 2026-12-26 (el lector, en C1; sigue sin escribir en Kepler)

- **`efectivo-tienda.llave.ts`**: `leerLlave` pasa a siete dígitos y rechaza el que no cuadra con su verificador. Se
  agregan `digitoVerificador` (Luhn) y **`referenciaDeTienda(sucursal, diaVenta)`**, el generador: una sola pieza arma
  y lee el formato (ley 9), así que el cartel de la tienda, la pantalla y el lector no pueden decir cosas distintas.
- **La frontera**: `depositos-por-identificar/identificacion.ts` leía el campo relleno a ocho con `^00(\d{6})$`; pasa
  a `^0(\d{7})$`. Sin esto, la lectura «este depósito es de tal tienda por su referencia» quedaba muerta en silencio.
- **Lo que ve la gente**: la ayuda de «Efectivo de las tiendas» (`context-help.dictionary.ts`) y el contrato dicen
  siete dígitos, con el ejemplo `0612119` y por qué existe el dígito de control, en las palabras de quien deposita.

**Pruebas (corridas el 2026-12-26):** `efectivo-tienda` **26/26 en verde**, con la prueba negativa del verificador
(los 54 errores de un dígito y las 4 transposiciones, contados para que no se salte sola) y una que fija que la llave
vieja de seis **ya no vale**. `identificacion` 40 pasan y `context-help` 27/27.

⚠️ **Lo que NO se pudo verificar, y por qué.** Cuatro pruebas de `identificacion.spec.ts` («la tarjeta sale sola») y
las de `depositos-por-identificar.armador/modulo` estaban **rojas antes de este cambio y por otra causa**: en el árbol
compartido, `depositos-terminal/detector.ts` tiene sin commitear el `export` quitado a `esHabilBancario` (en `HEAD` sí
está), y el módulo no carga. No se tocó: es trabajo en curso de otra sesión. Hasta que eso cierre, la lectura por
referencia de `depositos-por-identificar` queda **sin su verde**.

**Falta todavía (no lo resuelve este commit):** de dónde saca la tienda su número de siete dígitos. `referenciaDeTienda`
ya lo calcula, pero ninguna pantalla lo muestra todavía: sin eso, el cajero tendría que sacar un Luhn a mano, que no va
a pasar. Es la primera rebanada del arranque de DEF1, junto con los depósitos de prueba de §7.

---

## §10 · `[CB.132.3]` La pantalla que le dice a la tienda su número (2026-12-26)

Resuelve justo lo que §9.5 dejaba abierto: **de dónde saca la tienda los siete dígitos.** Ruta `/tienda/deposito`,
tipo `piso` (declarado en `scripts/tipos-de-pantalla.json`), en «Operación» del menú de Tienda y en la barra del
celular — se abre con el dinero en la mano, de camino al banco.

### La ficha, contestada antes de la primera línea de plantilla

| # | Respuesta |
|---|---|
| 1 | **Ve, en orden**: el número del último día de venta **con efectivo contado**, grande; debajo, los otros días de la ventana, los depositables primero |
| 2 | **No ve**: si el depósito ya llegó, el cobro de Kepler ni la conciliación — eso es de Tesorería, en Bancos › Efectivo de tienda |
| 3 | **Alcance**: su tienda sin un clic; el número se copia de un toque y se lee dígito a dígito con lector; a 390 px; lo no contado se declara |
| 4 | **Ligas**: el día de venta sale del arqueo de su caja; el número viaja al depósito del banco y de ahí al cobro que escribirá la Suite |
| 5 | **Le toca**: sí, a quien deposita |

Jerarquía (`Q.5`): **primario** el número · **secundario** el día y su efectivo · **terciario** los demás días.

### ⛔ La decisión que define la pantalla: el día de la VENTA, no el de hoy

La referencia codifica el día de la **venta**, y el verificador **no** atrapa el error de elegir mal el día: el número
del día equivocado también cuadra. Depositar el jueves lo del miércoles con el número del jueves aplicaría el dinero
al corte equivocado, en silencio. Por eso la pantalla **no ofrece «la referencia de hoy»**: ofrece un día concreto,
con su efectivo al lado para reconocerlo, y propone el último **ya cerrado**, nunca el que está en curso.

### Lo medido para construirla (prod, sólo lectura, 2026-12-26)

- **Quién entra**, y que su tienda se resuelve sola: `cajero` **29 personas, 29 con sucursal** (25 activas en 30 días),
  `encargado_tienda` **10/10** (8 activas), `auxiliar_tienda` 7/7, `piso_tienda` 10 de 11. Por eso no hay selector de
  tienda para ellos: un clic que se da siempre es un defecto del valor por omisión.
- **Por qué la llave es nueva** (`STORE_DEPOSITO_REFERENCIA_VER`): quien deposita no tiene **ninguna** clave
  `FINANCE_BANK_*`, así que no podía colgarse de Bancos; y `finanzas`, `finanzas_operativo` y `tesoreria` no tienen
  `STORE_ARQUEO_VER`, así que tampoco de la del arqueo. La reparte `20261226105544_reparte_store_deposito_referencia_ver.js`.
- **El cero que no es cero**: sobre 30 días y **999 cortes**, los **27** con la marca de sin cerrar traen los 27 el
  efectivo en cero, contra **932** cerrados con importe — y **40** cerrados en cero, que sí es un cero medido. Por eso
  un día cuyos cortes están todos sin cerrar se declara «Sin cerrar» y nunca se pinta `$0.00` (regla 19 de la hoja).

### Lo que se miró, y con qué

La consulta se **ejerció contra prod viva** (`system_identifier` 7688376744939610156), no sólo se leyó: la 06 devuelve
sus 7 días en **25 ms**, con el día en curso declarado sin cerrar y `arqueoHasta` en el 24; sin recorte, **58 días de
las 8 tiendas, 58 referencias distintas, todas de siete dígitos**; y con lista de sucursales vacía **no pregunta nada**
— vacío es «ninguna», no «todas», que es lo que le enseñaría a una tienda el efectivo de las otras ocho.

⛔ **La pantalla no se vio en un navegador**: levantar el front en esta máquina lo niega el candado de sesión. Se
renderizó en prueba con los datos reales de prod y se leyó elemento por elemento; así salieron **dos defectos que el
diff no mostraba** y que quedaron corregidos: la fecha decía «jueves, 24 de diciembre» (la coma que mete `Intl`) y el
día en curso encabezaba la lista de días alternativos, que es justo el que **no** se puede depositar. Queda **sin
validación visual** a 390 px, en oscuro y en Alto Contraste.

**Pruebas (2026-12-26):** `referencias.query` **8/8**, `tienda-deposito` **9/9**, `efectivo-tienda` 26/26 —
34/34 en `libs/finance` y 9/9 en `apps/view`. Compuertas: `check:pantalla -- tienda-deposito` **cumple las 13 reglas,
0 fallas nuevas**; `check:templates` y `check:tipo-pantalla` en verde.

⚠️ **Rojo ajeno, no de este trabajo:** `check:estilos` está en rojo por `portal/pages/portal-order-detail.component.ts`,
un archivo **sin seguimiento** de otra sesión con dos `@media` en px. No se tocó.

**Falta para que sirva:** la migración tiene que aplicarse en prod — **sin ella la pantalla no existe para nadie**— y
hay veda de inventarios del 26 al 28, así que la ventana real es del **29 en adelante**. Y sigue pendiente lo de §7: que
alguien deposite de prueba en Santander y BBVA para confirmar que el número viaja en la descarga.

---

## §11 · El aviso a Tesorería (2026-12-26)

**El aviso, listo para enviar:** [`AVISO_TESORERIA_REFERENCIA_DEPOSITO_2026-12-26.md`](AVISO_TESORERIA_REFERENCIA_DEPOSITO_2026-12-26.md).
Lo pidió Edgar; lo manda él, porque esta sesión no tiene conector de correo autorizado.

**Qué pide, en ese orden.** Primero, **un depósito de prueba por banco** —los cinco, no dos—, con lo que hay que
anotar de cada uno (dónde se tecleó y cómo se llama ese campo, si el banco lo rechazó, foto del comprobante) y la
pregunta para el ejecutivo: si lo tecleado aparece en el estado de cuenta que descargamos. Después, el formato
`SSMMDDV`, los dos dígitos de cada tienda y **la tabla del sáb 26-dic al lun 11-ene**, una columna por tienda, para el
cartel de cada caja mientras la pantalla no esté arriba.

⭐ **Por qué la prueba va primero, y por banco.** Por la corrección de §9.3: el campo de referencia **no llega vacío**
en cuatro de los cinco bancos, lo ocupa el folio del banco. Pedirle a ocho tiendas que anoten un número todos los días
antes de saber si sobrevive el viaje sería trabajo perdido, y lo que se pierde con él es la confianza en el siguiente
pedido. El aviso declara además que **hoy no se aplica nada**: el sistema sólo lee, el escritor de `[CB.132.2]` no
existe, así que la prueba no mueve ningún saldo ni ningún corte.

**Las 136 referencias de la tabla las generó `referenciaDeTienda()`**, la misma pieza que usan la pantalla y el lector
(ley 9): no se calcularon a mano. Control: 136 de 136 distintas, todas de siete dígitos, y `06` + `2026-12-24` =
`0612242`, el mismo valor firmado en §9.4.

⛔ **Un defecto que se cazó releyendo, no compilando:** la primera versión de la tabla traía **los días de la semana
corridos uno** («vie 26 dic» por «sáb 26 dic»). Nadie busca un renglón por su fecha: lo busca por «lo del lunes». Un
cartel así habría producido exactamente el error que el dígito de control **no** puede atrapar — el renglón del día
equivocado, copiado completo y bien. Los 17 días se regeneraron con `Intl.DateTimeFormat` en `America/Mexico_City` y
se verificaron contra la salida de la función.

**⚠️ A quién llega, medido en prod el 2026-12-26.** El rol `tesoreria` tiene **una persona y cero entradas a la Suite
en 30 días**. Quien va al banco son los **29 cajeros** (25 activos, los 29 con tienda asignada) y los **10 encargados
de tienda** (8 activos). Un aviso que llegue sólo al rol que Edgar nombró no llega a nadie que deposite: por eso el
documento va dirigido a Tesorería **con copia a los encargados de las ocho tiendas**, y conviene confirmar por fuera
de la Suite quién recibe hoy el correo de Tesorería.

**Lo que el aviso deja abierto a propósito:** qué número se anota cuando **un depósito junta la venta de varios días**.
Medido en §9.2: la persona aplica a un solo día de venta en el 97.3 % de los casos, pero el 2.7 % existe y no está
decidido. El aviso pide avisar antes en vez de adivinar.

---

## §12 · «Revisá nuevamente lo que existe» (2026-12-26, pedido de Edgar)

Lo que existía y no se había mirado cambia la conclusión de §9.3 y el aviso de §11. Tres hallazgos,
en orden de peso.

### 12.1 El canal YA está probado en tres bancos: lo midió `[CSU.51]`

`libs/finance/src/lib/bank/estado-de-cuenta/referencia-del-depositante.ts` existe desde `[CSU.51]` y
ya resuelve el problema que §9.3 daba por abierto: **BBVA escribe el depósito de ventanilla en ancho
fijo**, `DEPOSITO EN EFECTIVO/` + 7 dígitos de su folio + **8 caracteres de la referencia del
depositante**, con ceros a la izquierda. `0021314000C2024` es el folio `0021314` y la referencia
`C2024`. Banamex la rotula con su nombre en el «Abono por cobranza». Leído de corrido no se ve, que
es por lo que yo lo leía como «folio del banco».

**Medición propia (depósitos en efectivo, 1-nov a 26-dic), con el campo correcto de cada banco:**

| Banco | Depósitos | Traen algo anotado | % | Valores distintos | Largo máximo |
|---|---:|---:|---:|---:|---:|
| BBVA | 989 | **189** | 19.1 | 67 | 8 |
| SANTANDER | 872 | **396** | 45.4 | 11 | 8 |
| BBAJIO | 394 | **52** | 13.2 | 33 | 17 |
| BANORTE | 712 | 13 | 1.8 | 10 | 11 |
| BANAMEX | 92 | **0** | 0 | 0 | — |

⭐ **Dos consecuencias.** (1) En BBVA, Santander y BanBajío **el número llega**: 637 depósitos en
efectivo lo prueban, y son depósitos comunes, no un producto referenciado. La prueba de §7 se reduce
a **Banorte y Banamex**. (2) **Los siete dígitos caben, con un carácter de margen**: BBVA y Santander
topan en 8. Un formato de ocho o más no habría entrado — `D7` quedó bien dimensionado por suerte, no
por medición, y conviene decirlo.

⛔ **Y la razón de fondo no es técnica.** `[CSU.51]` ya lo había medido: de los 151 depósitos de BBVA
con referencia y documento en Kepler, **los 151 son cobro de un cliente (`U-A-7`), ninguno de tienda**.
Los clientes referencian desde hace meses. Las tiendas nunca lo hicieron. DEF1 no necesita que el
banco cambie nada ni que se construya un canal: necesita que las ocho tiendas empiecen.

### 12.2 CAOS: la prueba de que el texto libre no alcanza, hecha en casa

`finance.caos_deposito_grano` —la caja fuerte `AST700-19758` de [`CAOS_CASH_SYSTEM.md`](../../CAOS_CASH_SYSTEM.md),
atribuida sola por el cron de `[CG.58.5]`— lleva **1,144 depósitos por $28,808,600** entre el 15-oct y
el 24-dic, **los 1,144 con referencia escrita**. Es el mismo gesto que pide DEF1, con texto libre:

| Qué se pudo identificar | Depósitos | Monto | |
|---|---:|---:|---|
| Ruta **y** día (`ruta_dia`) | 861 | $15,689,540 | **54 %** |
| Sólo la plaza | 100 | $6,842,560 | |
| Sólo la ruta, sin día | 32 | $504,080 | |
| **Nada** (`sin_declarar`) | **151** | **$5,772,420** | |

Los motivos son los de siempre: *«el texto nombra la plaza (canindo) y no la ruta»*, *«el texto no
declara ruta ni plaza»* ($4.5 M). ⭐ **Con referencia libre, el 46 % del dinero queda sin identificar
del todo** — y es gente de esta empresa, este trimestre. Es el argumento medido a favor de un número
fijo, y entró al aviso de §11.

### 12.3 La mesa de llegada ya existe

`finance.bank_deposit_identifications` ya tiene **`kind='tienda'` con `branch` y `sale_date`**, y se
usó: una fila identifica un depósito como tienda `01`, venta del 7-dic, $141,504.55 (19-dic,
`superuser`). Y `identificacion.ts` del frente de depósitos por identificar **ya importa `leerLlave`**
de `efectivo-tienda`. No falta estructura ni pantalla de captura: falta que el depósito traiga la
llave, para no identificarlo a mano — que en toda la historia pasó **dos veces**.

### 12.4 Lo que esto corrige de lo que yo escribí hoy

| Dónde | Decía | Es |
|---|---|---|
| §9.3, frase destacada | «el campo existe y llega **vacío**» | lo llena el banco con su folio **en el campo que yo leía**; el del depositante es otro, y llega con contenido en 650 casos |
| §9.3, corregido a mediodía | «tampoco está probado que lo tecleado sobreviva el viaje en cuatro de los cinco» | está probado en **tres**; falta en Banorte y Banamex |
| §11, aviso v1 | pedía **cinco** depósitos de prueba | pide **dos**, más la pregunta de si el campo acepta siete dígitos |

⛔ **Y dos defectos de instrumento, en la misma consulta.** El primer recorte de Banamex capturaba el
rótulo cuando el campo estaba vacío y daba **100 % de 92** — verde perfecto sin un solo dato; el de
Santander contaba la comilla suelta del CSV como contenido. Los dos se cazaron porque el resultado era
demasiado redondo. La consulta final lleva **control negativo** (el renglón de Banamex con los dos
campos en blanco tiene que dar `null`) y **positivo** (`Referencia Alfanúmerica: C3039` tiene que dar
`C3039`); los dos pasan. Sin esos controles, este anexo habría publicado que Banamex es el banco mejor
preparado, cuando es el único con cero.

---

## §13 · D8 — Las ocho tiendas arrancan el 29-dic, sin esperar Banorte ni Banamex

> **Firmada por Edgar el 2026-12-26:** *«que arranquen sin esperar banorte y banamex»*.

### 13.1 Qué banco usa cada tienda (medido, 1-oct a 26-dic)

Cruce `bank_recon_matches` (`U-A-5`) × `bank_movements` × `bank_accounts`, depósitos en efectivo:
**1,730 depósitos de tienda casados**, de los cuales **1,312 (75.8 %) caen en un banco ya probado**.

| Tienda | BBVA · Santander · BanBajío (probados) | Banorte (sin probar) |
|---|---:|---:|
| Morelia Madero (07) | **100 %** | — |
| Morelia Abastos (08) | 99.5 % | 0.5 % |
| Yurécuaro (04) | 99.2 % | 0.8 % |
| Zamora Centro (05) | 96.3 % | 3.7 % |
| 8 Esquinas (03) | 93.9 % | 6.1 % |
| La Piedad Abastos (02) | 87.8 % | 12.2 % |
| Padre Hidalgo (01) | 68.9 % | 31.1 % |
| **Canindo (06)** | **15.1 %** | **84.9 %** (247 depósitos) |

⭐ **La decisión se ejecuta tal como se firmó: arrancan las ocho.** Pero conviene que esté escrito
que para **Canindo** la decisión tiene poco efecto hasta que Banorte se confirme: 85 de cada 100 de
sus depósitos van ahí. Anotar el número no le cuesta nada ni le quita nada, así que no hay motivo
para dejarla fuera — sólo para vigilarla.

### 13.2 Lo que esto elimina del aviso

**Ningún depósito de prueba.** La prueba de los dos bancos que faltaban se resolvió midiendo:

- **Banamex queda FUERA del alcance.** De sus 126 depósitos en efectivo desde octubre, 85 casan con
  Kepler y **los 85 son cobro de cliente (`U-A-7`), cero de tienda**. No recibe efectivo de tienda:
  probarlo para DEF1 no contesta ninguna pregunta de DEF1.
- **Banorte se prueba solo.** Recibe 418 depósitos de tienda, 247 de Canindo. El **primer depósito
  real de Canindo con el número es la prueba**, sin pedirle nada a Tesorería y sin un depósito
  artificial. Si llega, el 24 % restante del volumen queda cubierto; si no, se ve en días y se
  resuelve con el banco.

Lo único que queda para Tesorería es **la pregunta al ejecutivo**: si el campo acepta siete dígitos
sin recortarlos. El margen es de un carácter (§12.1), y eso sí conviene oírlo del banco.

### 13.3 Fecha de arranque: martes 29

Decisión de proceso de esta sesión, por dos razones que coinciden: los inventarios del 26, 27 y 28
(8 Esquinas, Padre Hidalgo y Morelia Abastos) están en veda y no conviene estrenar nada ahí, y la
migración que habilita la pantalla no puede aplicarse antes del 29 por esa misma veda.

### 13.4 ⛔ Lo que hay que mirar, y cuándo

| Qué | Cuándo | Dónde se ve |
|---|---|---|
| Que la migración `20261226105544` se aplicó y la pantalla abre | 29-dic | `/tienda/deposito` con un usuario de tienda real |
| **Si el número llegó en Banorte**, con los depósitos de Canindo | primeros días de enero | `referenciaDelDepositante()` sobre el campo `REF` de Banorte |
| Cuántos depósitos traen ya la llave, por tienda | semanal | `leerLlave()` sobre los renglones nuevos |

⚠️ **La descarga del banco va de 2 a 15 días atrasada según la cuenta**, así que «todavía no llegó
ninguno» no es un resultado hasta que la descarga alcance la fecha del depósito. Cualquier cero que
se publique antes de eso es un cero del instrumento, no del mundo.
