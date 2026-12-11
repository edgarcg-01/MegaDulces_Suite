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
