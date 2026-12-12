# Fase CB · Anexo DT — Depósitos de terminal: el cobro de la venta con tarjeta, de la descarga a Kepler sin teclearlo

> Anexo de [`FASE_CB_CONCILIACION_BANCARIA.md`](FASE_CB_CONCILIACION_BANCARIA.md). Hermano de los anexos de
> comisiones ([`NADA_ESPERA`](FASE_CB_ANEXO_NADA_ESPERA_2026-12-04.md), `[CB.62]`) y de traspasos
> ([`TRASPASOS_ENTRE_CUENTAS`](FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md), `[CB.91]`–`[CB.99]`): mismo principio, otro
> documento. Método: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> ⛔ El repo es público: aquí van cifras redondeadas y códigos de Kepler; ni nombres de capturistas ni números de cuenta.

```
OBJETIVO:  que cada depósito de terminal que el banco abona por la venta con tarjeta de una tienda llegue a Kepler
           como su cobro (U-A-5, aplicado al corte de caja de esa tienda) desde la Suite, conforme llega la descarga,
           sin que nadie lo teclee.
MÉTRICA:   depósitos de terminal cuyo cobro escribió la Suite — HOY (noviembre de 2026, medido el 2026-12-06):
           0 de 743 (≈ $7.7 M). 695 los tecleó a mano alguna de 7 personas en las tiendas, con 3 días de atraso
           mediano (p80: 6); 48 (≈ $95 mil) siguen sin cobro. (El primer corte decía 679: ver la corrección en §1.)
           → META: 100 % de los depósitos de terminal posteriores al encendido, escritos por la Suite el mismo día
           en que entra la descarga; 0 tecleados; 0 detenidos sin motivo y dueño a la vista.
CAPA TOPE: C3
ÁREA:      Finanzas (Tesorería) · Sucursales
DUEÑO:     ⬜ falta (DDT3)
CIERRE:    ⬜ falta (DDT3)
ESTADO:    🔨 — abierto por Edgar el 2026-12-06 («sí, abre el frente 1 como anexo de CB»); iniciado el mismo día
           («empújalo e inícialo»). C0: la huella, la caja y el CFDI medidos ✅; ⛔ la regla del corte REFUTADA
           (`CB.101.4`), pero el banco y el arqueo, juntos, prueban el día al centavo en ~1 de cada 5 depósitos
           (`CB.101.6`). C1 abierto por ese subconjunto (DDT6, Edgar, 2026-12-06): el detector, en código y probado
           (`CB.102`), el armador del cobro generalizado al `U-A-5` (`CB.102.1`) y el candado (`CB.102.2`): C1 en
           código y probado. C2: el escritor (`CB.103`) en código y ensayado con `ROLLBACK` contra el Kepler vivo
           de la 04 y la 05; la pasada que lo dispara (`CB.103.1`), en prod y apagada desde el 2026-12-06.
           La regla del día ya es sólo de la tarjeta (`CB.103.2`, en prod desde el 2026-12-06); ⚠️ la 04
           no rotula su tarjeta y no es canario sin DDT1. El vigía del cobro doble (`CB.103.3`), en prod desde el 2026-12-07.
           ⛔ Antes de la orden de DDT1 falta, sobre todo, cobertura: la Suite prueba el día de ~17 % de los
           depósitos y el resto espera el detalle de liquidaciones del banco, que pide Tesorería (DDT5 = a, §5.1).
           Qué falta, en §5.2.
```

---

## 1. Qué problema resuelve

**El pedido.** El 2026-12-06 se midió qué más se puede automatizar con los estados de cuenta, después de las
comisiones (`[CB.62]`) y los traspasos (`[CB.91]`–`[CB.99]`). De los ~2,800 renglones del banco que alguien todavía
teclea en Kepler cada mes, el 80 % son depósitos de cobranza, y la parte más grande y mejor resuelta son **los
depósitos de terminal**: la venta con tarjeta de cada tienda. Edgar: *«sí, abre el frente 1 como anexo de CB»*.

**Lo medido** (`pg-prod`, `system_identifier 7688376744939610156`, sólo lectura, 2026-12-06; descarga del banco del 1
al 30 de noviembre; el SQL, en §9):

| Hecho | Cifra | Fuente |
|---|---|---|
| El universo | **743 depósitos de terminal**, ≈ $7.7 M, en **4 cuentas: 3 de BBVA y 1 de Banorte** (crédito, débito, internacional, AMEX nacional e internacional), con la regla que ya usa la Suite (`depositoDeTarjeta`, `[CB.62.9]`) | `finance.bank_movements` (`sync_source='banco'`) |
| Con cobro en Kepler | **695 (93.5 %)**, todos `U-A-5` «Cobro PUE»; 48 sin cobro (≈ $95 mil) | `finance.bank_recon_matches` |
| La forma del cobro | **uno por depósito** (695 de 695), cliente `CONTADO` (`kdm1.c10`), serie `c5 = 1`, fecha del documento = día del banco (mediana 0 días), importe = el depósito a ±10 centavos en **677 de 695** y a menos de un peso en los 18 restantes, 0 cancelados | `kepler_ods.kdm1` |
| A qué se aplica | **al corte de caja POS `U-D-23`** (`kdm5` → `D-23-1`) en 695 de 695; a **un solo corte en 644** (92.7 %), a 3 como máximo | `analytics.kepler_kdm5_vigente` |
| ¿El corte ya existe cuando llega el depósito? | **sí en 746 de 753 aplicaciones (99.1 %)**; el corte es de 1 a 4 días antes del depósito en el 98.7 % | `kdm1` del corte (`c9`, `c68`) |
| Quién lo teclea | **7 capturistas de Kepler en las tiendas** (`kdm1.c67`); la Suite, 0 | `kdm1.c67` |
| Con qué atraso | mediana **3 días**, p80 **6**, entre el abono del banco y la captura | `kdm1.c68 − día del banco` |
| El concepto | **texto libre, una forma por tienda** («VENTA DE TARJETA DEL DIA dd/mm/aa …», «DEPOSITO TARJETAS BBVA … VTA dd/mm/aaaa», «VTA DEL dd-mm-aa»…): el día de venta sólo vive ahí | `kdm1.c24` |
| De qué tienda es cada terminal | **ya es un hecho de la Suite**: 10 terminales, cada una con una sola sucursal; 662 de 662 aciertos dejando fuera el caso que se juzga, contra 14.5 % de la terminal de al lado (placebo) | `[CB.62.33]`, `terminalesConocidas` (medido el 2026-12-04) |

> ⛔ **Corrección del 2026-12-06, al iniciar el frente.** El primer corte de este análisis buscó los depósitos con un
> `LIKE` sobre el concepto («TERMINALES», «VENTAS TDC/DEBITO/CREDITO») y contó **679 en 3 cuentas BBVA**. Con la regla
> que ya usa la Suite son **743 en 4 cuentas**: el `LIKE` no veía los **40 depósitos de Banorte** (su concepto es el
> nombre del comercio y la afiliación, «… 08991964D») ni los **24 de AMEX**. La frase de §3 «los 679 son de 3 cuentas
> BBVA» era falsa y se corrigió. La lección es la de siempre: **el instrumento del primer corte no era el del
> sistema**; se mide con la regla que el detector va a usar.

**Lo que cuesta hoy.** Siete personas en las tiendas teclean ~700 cobros al mes que la Suite ya puede derivar, y
el corte de caja de la tienda se queda «sin cobro» 3 días en promedio (6 en el peor 20 %). Mientras tanto, la
conciliación del banco, el Cuadre y el motor de comisiones esperan a esa captura: el motor de comisiones, sin el
`U-A-5`, no sabe el día de venta y tiene que escribir el gasto con la fecha del cargo («CARGO» en vez de «VTA»).

---

## 2. Cómo se resuelve, y por qué así

**El principio es el de `[CB.62]` (D1 de Edgar, 2026-12-04): el motor escribe conforme llega; nadie captura; no
hay botón.** Aplicado a este documento:

1. Entra la descarga del banco (el evento `bancos_movimientos` que ya escucha el worker: **sin reloj**, la regla
   de Edgar de «ningún cron»).
2. Por cada depósito de terminal nuevo, la Suite resuelve **la tienda** (por su terminal, `[CB.62.33]`), **el
   corte o cortes** de esa tienda a los que se aplica y **cuánto a cada uno** (§2.2), o un **motivo** visible.
3. Re-lee Kepler: si ya existe un `U-A-5` de ese depósito, **cede** y lo anota (§2.3).
4. Escribe el cobro con el escritor que ya existe (§2.1), verifica el efecto (el saldo del corte bajó exactamente
   el importe) y lo deja en su bitácora.

### 2.1 No se inventa un escritor: se generaliza el del cobro `U-A-7` (`[CC.33]`, ADR-056)

`libs/finance/src/lib/customer-ledger/cobro.armador.ts` + `kepler-cobro-sink.adapter.ts` ya escriben un cobro en el
Kepler de una sucursal: `kdm1` + un abono en `kdue` + una aplicación por documento en `kdm5` + la póliza de ingresos
(`kdc2AAMM`: cargo a `102` bancos, abono a `115` clientes, tipo `I`), con folio reservado, idempotencia por
`kdm1.c11`, interruptor y verificación del efecto. Nació de **escribir un cobro de verdad** (`CC.25`, `CC.33`).

Lo que cambia para la terminal: tipo **5** en vez de 7, cliente **`CONTADO`**, la aplicación va a un **corte
`D-23-1`** en vez de a una factura `U-D-8`, la fecha es **la del depósito** (como ya hace), y el concepto lo pone la
Suite, **uniforme**, con el día del corte que se cobra (un hecho de Kepler, no el texto libre de hoy).

✅ **La diferencia que juega a favor, MEDIDA (`[CB.101.3]`):** el `U-A-7` necesita complemento de pago y la Suite
**no puede timbrar** (`CC.26`: lo hace el programa `FE4Cobro`). El `U-A-5` es «Cobro **PUE**» y **no deja ningún
CFDI**: en las 8 sucursales, `kdfe33m1` sólo tiene fichas de `U-A-7` y `U-A-21`, y `kdfe33pagm1` sólo la serie
`UA0701`; de los 695 cobros de terminal de noviembre, **0** tienen ficha. Este frente **no hereda** la obligación
abierta del timbre, y DDT4 queda sin objeto.

**La huella completa de un `U-A-5` de terminal (`[CB.101.1]`)**, medida sobre los 695 de noviembre, con el `U-A-7`
como control (1,023 de las mismas sucursales). Kepler no tiene disparadores: esto es lo que el escritor tiene que mover.

| Tabla | Qué deja | Medido |
|---|---|---|
| `kdm1` | el documento: cliente `CONTADO`, `c31 = 'Cob'`, `c43 = 'N'`, `c16 = c42` = importe, `c11` la referencia (la tienda escribe «TARJETA»), `c12` la caja, `c45` la cuenta de tesorería, `c24` el concepto; **sin IVA** (`c81`, `c82`, `c84` vacíos en 695 de 695, contra ~70 % llenos en el `U-A-7`) | 183 de 200 columnas son iguales en todos; `c32`–`c35` (el domicilio del cliente `CONTADO`) y `c45` son fijas **por terminal**; cambian de documento a documento: folio, fechas y hora, `c11`, `c12`, importe, concepto y capturista |
| `kdue` | **un** renglón de abono: cliente `CONTADO`, `c18` = la caja, `c22` = la cuenta, `c11 = c17` = importe, `c16` = `kdm1.c11`, `c7` = `kdm1.c9` | 695 de 695 |
| `kdm5` | **una aplicación por corte**: cargo `D-23-1`, `c12 = c13`, y `c14` = **la referencia del corte** («Caja k-f», que es el `kdm1.c11` del corte) | 753 renglones; `c14` = referencia del corte en 3,826 de 3,826 aplicaciones a cortes |
| póliza `kdc2AAMM` | tipo `I`, en la tabla del mes del documento, fecha = `kdm1.c9`: **un cargo a `102` por el total y un abono a `115` POR CADA CORTE**; `c6` el nombre del cliente, `c7` = `kdm1.c11`, `c14` la sucursal, `c23 = 'T'` | 695 de 695 cuadran; 753 abonos `115` = 753 aplicaciones |
| `kdc126` | **sí lo mueve**: cargo de la `102` y abono de la `115` del mes, en los dos juegos | en las 9 sucursales, el acumulado de noviembre iguala a la póliza al centavo **sólo si se cuentan los `U-A-5`**; las caras que el `U-A-5` no toca cuadran sin ellos (control) |
| `kdfe33m1` / `kdfe33pagm1` | **nada** | ver arriba |

**Lo que cambia contra el escritor de `[CC.33]`**, y por eso se generaliza en vez de copiarlo: (1) la póliza lleva
**un abono `115` por corte**, no uno por el total; (2) **`kdc126` se mueve** —y el escritor de `[CC.33]` **no lo hace**:
hallazgo aparte, `[CC.36]`, latente porque la Suite no ha escrito ningún cobro (0 con capturista `SUITE` desde
septiembre); (3) no hay quinta tabla; (4) la plantilla es **el cobro anterior de la misma terminal**, de donde salen la
caja, la cuenta y el domicilio sin inventarlos (`[CB.101.2]`: **una sola caja y una sola cuenta por terminal** en las
10; los 2 casos que parecían romperlo eran casamientos de la conciliación por coincidencia de importe, p. ej. un
depósito del 4-nov ligado a un cobro «VTA DEL 08-11»); (5) `kdm5.c14` lleva la referencia del corte.

**Lo que apareció al generalizarlo (`CB.102.1`, medido en noviembre sobre los 1,974 `U-A-5` y los 1,055 `U-A-7`):**
(6) la póliza lleva **un abono `115` por documento también en el `U-A-7`** —405 cobros con varias facturas, ninguno
con un solo abono— y el armador de `[CC.33]` armaba uno por el total: defecto latente, `[CC.37]`; (7) el cargo `102`
lleva en `c7` la referencia del cobro, y el escritor conservaba la del cobro plantilla; (8) en el `U-A-5`, `c7` es la
referencia del cobro en todos los renglones y `c23` su primera letra (97.6 %), mientras el `U-A-7` deja `c23` vacío
y pone el folio en el `c7` de sus abonos; (9) la `102` y la `115` van a **los dos juegos** de `kdc126` en las 9
sucursales, con `c23` o sin él.

### 2.2 Qué corte cobra cada depósito: una regla que se mide contra lo que ya hicieron las personas

El 92.4 % de los depósitos se aplica a un solo corte, del día anterior, que **ya existe** cuando llega el depósito
(99.1 %). La regla candidata: *los cortes `U-D-23` de la tienda con saldo pendiente y fecha entre el día del
banco − 3 y el día del banco, del más viejo al más nuevo, hasta cubrir el importe; si dos repartos distintos caben,
no se escribe y se dice por qué*.

⛔ **No se adopta por parecer razonable: se adopta si reproduce la elección humana.** Criterio de `[CB.101.4]`: sobre
los cobros de noviembre, **≥ 98 % con el mismo corte y el mismo importe** que tecleó la tienda, y la misma regla
con los cortes de **otra** tienda (placebo) muy por debajo. Lo que la regla no resuelva queda **detenido con su
motivo**, nunca escrito contra el corte equivocado: no encontrarlo deja el día visible; escribirlo mal es un error
silencioso (la lección de `[CB.62.45]`).

#### ⛔ Resultado (2026-12-06): la regla candidata NO pasa, y ninguna regla con los datos de hoy puede pasar

| Lo que se probó | Resultado |
|---|---|
| La regla candidata (el corte con saldo más **viejo** de la ventana) | mismo día que la persona en **0.6 a 15 %** según la ventana: refutada |
| La mejor regla simple (el corte con saldo más **reciente** hacia atrás) | **60.7 %** el mismo día, y el placebo da lo mismo: es sólo «el día anterior», no información |
| La misma, por corte (caja) | **25 %** como máximo |
| ¿El día de la persona cae en la ventana `[banco − 4, banco − 1]`? | sí, **98.7 %** |

**Por qué no hay regla:**

1. **La persona sí sabe el día de venta, y lo escribe.** En 616 de 676 cobros con fecha en el concepto («VTA DEL
   08-11-26»), el corte que elige es exactamente de ese día; en 660 (97.6 %), ese día está entre sus cortes. Lo saca
   del comprobante de la terminal, que la Suite no tiene.
2. **El banco no lo dice.** La línea del depósito trae la terminal y la clase de tarjeta, y nada más: ni fecha de
   venta ni lote (revisados todos los campos de la descarga).
3. **El orden tampoco lo dice.** Un mismo día de venta llega partido en varios depósitos (244 de 676 comparten día con
   otro de su misma terminal y clase), y un mismo día de banco trae de 2 a 23 depósitos de una tienda.
4. **El arqueo del POS tampoco alcanza.** `kepler_ods.kdpv_folio_caja` (por caja y turno, ligado al corte por
   «Caja k-f» en 1,542 de 1,542) trae la venta con tarjeta: `c16` es **crédito** y `c17` es **débito** —cada clase
   casa sólo con su columna, y el placebo con otra tienda da 0, así que el significado está probado (el importer
   viejo llamaba «transferencia» a `c17`: era falso)—. Pero el depósito iguala al arqueo de un día, o de una racha de
   días, **sólo en 12 a 16 %**. ⚠️ Corregido abajo («Ingeniería inversa»): la causa no es el lote, que no arrastra
   ventas de un día al otro, sino que el cajero escoge mal crédito o débito y, en 7 de cada 10 días, registra mal el
   monto o la forma de pago.
5. **Y la caja que elige la persona es arbitraria.** Aplica el depósito de toda la tienda a **una** caja cualquiera
   del día (por tamaño: la mayor 289 veces, la segunda 263, la tercera 125); sólo en 5 de 335 cortes la tarjeta
   aplicada coincide con la tarjeta de esa caja en el arqueo. **Hoy el saldo de un corte por caja no dice si esa caja
   cuadró**: un hallazgo para Cortes/Sucursales, aparte de este frente.

**Lo que esto decide.** Copiar la elección humana no es posible —su caja es arbitraria y su día sale de un papel que
la Suite no ve—, y **aplicar por convención sería afirmar en Kepler algo que nadie midió**: que el depósito del lunes
pagó el corte del domingo cuando quizá fue el del viernes. Por eso C1 no se abre hasta medir el detalle de liquidaciones del banco (DDT5 = a, `CB.101.5`).

#### Ingeniería inversa (2026-12-06, a pregunta de Edgar): el día se prueba en uno de cada cinco depósitos, no en todos

Edgar preguntó si el día de venta se puede deducir sin el banco. Se probó sobre los mismos datos de noviembre, con el
día que la tienda escribe en su cobro como testigo y dos placebos (otra sucursal; el día anterior):

| Lo que se probó | Resultado |
|---|---|
| El depósito contra el arqueo de su clase (`c16` crédito, `c17` débito), el día de la tienda | iguala a ≤ $1 en **8 %**; placebos 0–0.2 % |
| Crédito y débito **sumados** (`c16 + c17`), por sucursal y día de la tienda | iguala a ≤ $1 en **38.5 %** (a ≤ 1 %: 51.6 %); placebos 0 %. **El cajero escoge mal crédito o débito en el POS, pero el total de tarjeta del día muchas veces está bien** |
| Sin saber el día: la combinación de depósitos de los 5 días siguientes (a lo más uno por terminal y clase) que suma **al centavo** el `c16 + c17` de cada día | **una sola** combinación en 79 de 268 días (29.5 %), y el placebo con otra sucursal no inventa ninguna. Cubre **166 de 743 depósitos (22 %, ≈ $0.85 M)** y coincide con el día de la tienda en 123 de 131 (94 %); de los 8 desacuerdos, 6 son errores evidentes de la tienda (un día de venta igual o posterior al depósito, o a 25 días) |
| Lo mismo con tolerancia de $1 | sube a 38 % de los días, pero baja a 79 % contra la tienda y el placebo inventa 3: no sirve |
| ¿Las otras formas de pago del arqueo (`c19`, `c20`) esconden tarjeta? | no: sumarlas baja la cobertura (`c18` está vacía) |
| ¿Lo que no cuadra se arrastra al día siguiente (el lote cierra antes de la última venta)? | no: sólo 2 de 116 pares de días seguidos cuadran sumados (placebo 0) |
| ¿La tarjeta **contada** del arqueo (`c26 + c27`, lo que el cajero cuenta de los vouchers) cuadra mejor que la esperada? (2026-12-06, `CB.103.3`) | no: el POS copia el esperado en el contado en 1,193 de 1,223 turnos con tarjeta; con el contado, el detector prueba 130 depósitos contra 129, y el placebo sigue en 0 |

**Lo que dice.** En 7 de cada 10 días el total de tarjeta del POS no iguala lo que depositó el banco (mediana de la
brecha ≈ $1,900, hacia los dos lados), y no es el lote: es cómo se registra el cobro en la caja (el monto o la forma
de pago). Eso no se recupera con datos, así que la ingeniería inversa **no reemplaza** el detalle del banco (DDT5 =
a). Pero da dos cosas:

1. **Un día probado por dos testigos independientes** —el banco y el POS, al centavo— para ~22 % de los depósitos.
   Ésos se podrían escribir sin convención alguna, repartiendo el depósito entre las cajas del día según la tarjeta
   que cobró cada una (al centavo: lo que hoy la tienda no hace). Es DDT6 (§5).
2. **Un hallazgo para Cortes/Sucursales**: en esos 7 de cada 10 días la tarjeta del arqueo no es la del banco, así
   que el efectivo esperado de la caja está corrido por la misma cantidad; parte de los faltantes y sobrantes de caja
   puede ser tarjeta mal registrada. Y la división crédito/débito del POS no sirve para nada que pida exactitud.

#### La regla de calendario (`CB.102.3`, 2026-12-12, a pregunta de Edgar: «podemos aplicar ingeniería inversa»)

Lo que se buscó primero, y no está: **Kepler no guarda qué ticket se pagó con tarjeta.** El ticket (`kdm1` `U-D-10`)
no trae la forma de pago en ninguna columna, `kdmx_26` no guarda nada de los tickets, y en la base de la sucursal
`pos95caja` está vacía; `store_live_tickets.forma_pago` sólo distingue contado de crédito. La tarjeta del turno
(`kdpv_folio_caja.c16 + c17`) es lo que declara el cajero al corte, y por eso no se puede bajar al ticket para hallar
la brecha de los 7 de cada 10 días.

Lo que sí está: **el banco abona la tarjeta de cada día el siguiente día hábil.** Se midió del 20-oct al 10-dic de
2026, sólo lectura, con el retraso entre el día de venta y el del depósito por cuenta, clase y día de la semana:

| Lo que se probó | Resultado |
|---|---|
| Depósitos de miércoles, jueves y viernes, contra el día del corte que eligió la tienda | casi todos son del día anterior |
| Los del lunes | mezclan viernes, sábado y domingo |
| Los del martes | del lunes, salvo el martes siguiente a un feriado (2-nov y 16-nov) |
| **La regla**: si el día del depósito y el anterior son hábiles bancarios, la venta es del día anterior | **545 de 552** contra el día de la tienda (98.7 %); **123 de 126** contra el día que prueban el banco y el POS al centavo (97.6 %) |
| La misma, aprendida antes del 20-nov y juzgada sólo con lo que vino después | 163 de 167 |
| Cobertura | **57 %** de los depósitos (contra 5–17 % de la combinación) |
| Las fallas | 6 de 7 son de la 06 (la tienda dice dos días antes): ahí la regla queda apagada hasta medirlo |

**Por qué esto no es la «regla simple» descartada arriba.** El 60.7 % de arriba se juzgó eligiendo un **corte**, y su
placebo (los cortes de otra sucursal) no podía distinguir una regla de calendario: cualquier regla que diga «el día
anterior» acierta igual con otra tienda. Aquí se juzga la **fecha**, contra dos testigos independientes entre sí —el
voucher que lee la tienda y la suma al centavo del banco con el POS—, y sólo en los días donde el calendario la
determina. El corte al que se aplica sigue saliendo del reparto del detector (la tarjeta de cada caja primero, el resto
a los demás cortes del día), no de una convención.

**Cómo quedó en el código.** `diaDeVentaPorCalendario` en `detector.ts`; el detector la aplica **antes** que la
combinación en las sucursales encendidas (`KEPLER_COBRO_TERMINAL_CALENDARIO_<NN>=encendida`, nace apagada), y los
depósitos que asigna salen de las candidatas de los demás días: el fin de semana se busca sólo entre lo que llegó el
lunes. Los candados no cambian (la tienda ya lo tecleó, cajas abiertas, el corte que debe menos), y un día por
calendario sin turnos en el arqueo se detiene con su motivo. Los días inhábiles son un dato con dueño: los
`parametros.inhabiles` de la versión vigente del pronóstico de ingresos (Finanzas), el mismo que usa la capacidad de
pago; fuera de su vigencia, o si la versión no trae la lista, la regla no se aplica. La evidencia de cada cobro escrito
por calendario lleva `prueba: 'calendario'`.

**Medido con el detector real, sólo lectura, encendida en todas menos la 06:** del 1 al 11 de diciembre, el día
probado pasa de 12 a **98** de 266 depósitos y lo que queda por escribir de 3 a **89**; en noviembre, de 4 a 9, porque
la tienda ya tecleó casi todo (425 depósitos ceden por eso).

⚠️ **Lo que no se midió:** si encendida la Suite escribe antes que la tienda en la mayoría de los días (la tienda
teclea con una mediana de 3 días; lo que teclee después lo cancela `CB.103.5`); la vigencia del calendario termina el
31-dic y para 2027 Finanzas tiene que declarar los inhábiles; y la pantalla todavía no dice qué sucursal tiene la regla
encendida ni con qué se probó cada día.

#### El control del detector real (`CB.102`, 2026-12-06)

El detector del repo (`libs/finance/src/lib/bank/depositos-terminal/detector.ts`), corrido sobre los mismos datos de
noviembre:

- **129 de 743 depósitos (17 %, ≈ $0.65 M) con día probado**, en 60 días; 94 % contra el día de la tienda (de los 6
  desacuerdos, 5 son errores evidentes de la tienda); con el arqueo de otra sucursal, **0**. Es menos que el 22 % de la
  medición porque el detector exige la descarga completa hasta D+5: los días del 26 al 30 quedan fuera por el borde de
  los datos, no por la regla.
- **El reparto va por día, no por caja.** La primera versión aplicaba a cada corte la tarjeta de su caja y se detenía
  en 38 días: la tienda también aplica su efectivo a una caja cualquiera, así que el saldo de un corte suelto no es lo
  que cobró esa caja. Ahora cada corte recibe la tarjeta de su caja hasta donde le alcanza el saldo, y el resto va a
  los demás cortes del mismo día; quedan 7 días detenidos porque sus cortes, juntos, deben menos que los depósitos.
- ⚠️ **Mientras la tienda siga tecleando, la Suite escribiría poco: 51 depósitos (7 %).** La Suite espera a D+5 para
  que la combinación sea única sobre la ventana completa, y la tienda teclea con una mediana de 3 días: llega antes y
  la Suite cede. El 17 % es lo que se escribe cuando la tienda deja de capturar (DDT1).

### 2.3 Los candados: la Suite cede ante un hecho, y después del encendido nadie más escribe

Mientras las tiendas sigan tecleando, puede haber dos cobros del mismo depósito, y el corte quedaría
**sobrecobrado**. Por eso:

- **Antes de escribir**, se busca un `U-A-5` del mismo depósito con el predicado de `[CB.62.45]` (`esSuDeposito`:
  misma cuenta, importe y fecha) pero **con la tolerancia del candado, $1 y ±7 días** (`CB.102.2`). Si existe, la
  Suite **no escribe** y anota «ya en Kepler». ⭐ No es la de la comisión (10 ¢, ±3 días) porque los errores cuestan
  al revés: a la comisión, dos candidatos le escriben el gasto contra el depósito equivocado; al candado, un cobro de
  la tienda que no ve le hace escribir el cobro dos veces. Medido en noviembre: con 10 ¢ y ±3 días se escapaban 22
  de los 695 cobros de la tienda (16 difieren del depósito entre 16 y 94 centavos, 3 van fechados 4 o 5 días
  después) y el detector escribía 2 cobros dobles; con $1 y ±7 días se ven 692, y sólo se marcan los mismos 2
  depósitos sin cobro casado que ya marcaba la tolerancia de la comisión.
- **La regla del día, también en el escritor** (`CB.103`): si un corte de ese día ya recibió un cobro con tarjeta
  capturado por una persona, la Suite no escribe nada de ese día. ⭐ No es redundante con el candado por depósito: la
  tienda a veces teclea **un solo `U-A-5` por la suma de varios depósitos** (medido el 2026-12-06 en la 04: un cobro
  iguala al centavo la suma de dos depósitos, dos veces), y ése no casa con ninguno de ellos. De los 11 depósitos de
  noviembre que el candado daba por «no tecleados», **8** se explican así: un `U-A-5` de la tienda iguala al centavo la
  suma de 2 o 3 depósitos de la misma cuenta (placebo, con los cobros corridos de fecha: 0 de 55). **Los otros 3 siguen
  sin explicar.** ⛔ La primera cuenta decía «los 11»: casaba sumas con ±$1 y hasta 5 depósitos, y con esa tolerancia el
  placebo también casaba 8 de 11 — no distinguía nada (corregido en `CB.103.1`). El escritor relee las dos reglas en el
  Kepler vivo justo antes de escribir, porque la tienda pudo teclear después de que corrió el detector.
  ✅ **Desde `CB.103.2` la regla del día es sólo de la TARJETA.** Antes cedía ante cualquier `U-A-5` de una persona
  en el corte, también efectivo: en noviembre, 667 cortes reciben un `U-A-5` de una cuenta que no es de terminal, y las
  propias cuentas de terminal reciben Practicaja, transferencias y efectivo. Con DDT1 simulado (la tienda deja de teclear
  la tarjeta y sigue con su efectivo) el escritor habría detenido **52 de 54** días probados, y el detector **30**. Ahora
  la Suite cede ante tres cosas, en el detector y otra vez en el escritor, contra el Kepler vivo:
  1. **El candado de un depósito** (`CB.102.2`): un `U-A-5` de su cuenta por su importe ($1, ±7 días).
  2. **El candado sumado**: un `U-A-5` de su cuenta **y de su sucursal** que iguala al centavo el depósito más 1 o 2 de
     sus vecinos (misma cuenta y sucursal, ±3 días). Explica 8 depósitos de noviembre; placebo, ~0.6 % por azar.
     ⛔ Sin limitarlo a la sucursal es ruido: una cuenta de terminal junta los depósitos de hasta 5 tiendas, y el mismo
     placebo casaba 210 de 811.
  3. **El rótulo**: la tienda aplicó al corte un `U-A-5` cuya referencia dice «tarjeta» (o una errata medida), de
     cualquier cuenta. Testigo, el importe: de 763 cobros que el importe prueba tarjeta, **723 lo dicen (95 %)**. Es lo
     único que ve la tarjeta tecleada con otros importes que los del banco: un día de la 05 en noviembre, que sin esta
     regla se habría cobrado dos veces.

  Con la tienda tecleando, la Suite sigue sin escribir nada en noviembre (igual que con la regla amplia); con DDT1
  simulado, ninguna de las tres detiene un día de más (114 depósitos en 54 días). De los 11 «no tecleados» de
  `CB.102.2`: 8 los ve el candado sumado, 2 el rótulo, y 1 sigue sin explicar (su día de venta es el 31-oct, en el
  borde de la ventana).
  ⚠️ **La 04 no rotula su tarjeta** (0 de 29: escribe la fecha; las otras siete, 97–100 %). Ahí el rótulo es ciego y la
  protegen sólo los candados por importe y el saldo del corte. Además teclea la tarjeta del día en un solo cobro, por el
  monto del arqueo: el candado sumado lo ve si el día tiene hasta 3 depósitos a ±3 días (en noviembre, 52 de los 54 días
  probados; los otros 2, con 4 depósitos, son de tiendas que sí rotulan; los de la 04 tienen 1 o 2). Por eso **la 04 no
  es canario sin DDT1**.
- **Un hecho no cede ante la conjetura de otra corrida** (`[CB.62.17]`): lo que la Suite ya escribió no se revisa
  con una heurística posterior.
- ✅ **El otro orden: la Suite escribe y después la tienda teclea el mismo depósito** (`CB.103.3`, el vigía del cobro
  doble). Ningún candado lo puede impedir —la Suite ya escribió—, así que se avisa: sobre cada depósito que la Suite
  escribió se buscan las mismas tres reglas, al revés (un `U-A-5` de la tienda por su importe, sumado con vecinos de su
  sucursal, o rotulado «tarjeta» en cualquier corte de ese día de venta). Lo que aparece se lista con los dos folios y
  el importe del cobro de la tienda, para descartar de un vistazo una coincidencia de importes; **no se borra nada**
  (en Kepler, cancelar es un acto del programa, `CC.26`). Corre en cada carga del banco **también con las nueve
  apagadas** si hay algo escrito en la ventana: apagar una tienda es justo cuando vuelve a teclear. Medido contra prod en sólo lectura, noviembre: con DDT1 simulado (la Suite escribe los 114 depósitos que prueba), el vigía señala los 114 y ve los 103 que la conciliación casa con un `U-A-5` de la tienda, sin perder ninguno; los 11 que la conciliación no casa son cobros sumados y tarjeta tecleada con otros importes. Placebo (los importes de la tienda corridos $1.37, −$1.51 y $2.63): 5 de 114 por azar, a menos de $1 (≈4 %); el rótulo no tiene placebo porque toda tienda teclea su tarjeta todos los días: su control es el día sin tarjeta tecleada, en las pruebas.
  ⚠️ Errar aquí es avisar de más: un aviso falso cuesta un minuto; un cobro doble callado, un corte sobrecobrado.
  Dónde se ve: en la lectura (`GET finance/bank/cobros-terminal`, `vigia`) y en el registro del worker como error;
  la pantalla es `CB.104`.

### 2.4 Lo que se gana de paso

- **Comisiones (`[CB.62]`)**: con el `U-A-5` escrito el mismo día, el bloque se resuelve por el depósito («VTA» con el
  día de venta) y deja de depender de la terminal («CARGO» con la fecha del cargo).
- **Cortes/Sucursales y su anexo FB**: el corte pasa a «cobrado» el día que llega el dinero, y la pregunta «¿la
  venta con tarjeta llegó al banco?» se contesta sola.
- **El Cuadre y la conciliación**: dejan de esperar a la captura de la tienda.

---

## 3. Qué NO incluye

- **El depósito en efectivo de la venta de la tienda** (~750 `U-A-5` al mes): necesita casar el depósito con el
  corte por otra vía, y depende del anexo FB de Cortes/Sucursales, que espera la firma de Edgar (ADR-129, D1–D3, D7).
- **El cobro a clientes de crédito** (`U-A-7`, ~835 al mes): el banco casi nunca dice quién pagó (BFU P2); necesita
  una referencia de pago por cliente, que es decisión de negocio.
- **Timbrar** y **cancelar** un cobro: los dos son actos del programa de Kepler (`CC.26`).
- **Cortes de camioneta** (también `U-D-23`, en las rutas): este frente sólo cobra cortes de la sucursal de la
  terminal.
- **Terminales que la Suite todavía no conoce**: en noviembre los 743 depósitos son de 4 cuentas (3 de BBVA y 1 de
  Banorte, que **sí entra**: 40 depósitos de la 08). Una terminal nueva entra sola cuando junta su evidencia
  (`EVIDENCIA_MINIMA_TERMINAL`, `[CB.62.33]`).

---

## 4. Las capas

### C0 · Dato
| # | Item | Estado | Verificado contra |
|---|---|---|---|
| CB.101 | El universo, la forma del cobro, a qué se aplica, quién y con qué atraso (§1) | ✅ 2026-12-06 | la descarga contra `kdm1`/`kdm5` vigente, noviembre |
| CB.101.1 | **La huella completa de un `U-A-5` de terminal**: `kdm1` + `kdue` + `kdm5` (una por corte) + póliza `I` (`102` cargo, un `115` abono por corte) + **`kdc126`** (cargo `102` y abono `115` del mes, los dos juegos); ningún CFDI (§2.1) | ✅ 2026-12-06 | los 695 de noviembre, tabla por tabla, contra el `U-A-7` (1,023); `kdc126` con control en 9 de 9 sucursales. ⚠️ Leído del ODS: el ensayo con `ROLLBACK` de `CB.103` lo verifica contra el Kepler vivo |
| CB.101.2 | **La caja (`kdm1.c12`) y la cuenta de tesorería (`c45`) de cada terminal** | ✅ 2026-12-06 | **una sola caja y una sola cuenta por terminal** en las 10 (8 sucursales; la 08 tiene una BBVA y dos de Banorte, crédito y débito) |
| CB.101.3 | **¿El `U-A-5` lleva CFDI o complemento?** | ✅ 2026-12-06 | **no**: 0 de 695 con ficha; `kdfe33m1` sólo tiene `U-A-7`/`U-A-21` y `kdfe33pagm1` sólo `UA0701`, en las 8 sucursales. DDT4 sin objeto |
| CB.101.4 | **La regla del corte** (§2.2) | ⚠️ refutada · DDT5 = (a) → `CB.101.5` | la candidata da 0.6–15 % el mismo día; la mejor, 60.7 % (= el día anterior, el placebo igual); por caja, 25 %. El día de venta lo sabe sólo la tienda (lo escribe en el concepto: 97.6 %) |
| CB.101.5 | **El detalle de liquidaciones del banco** (DDT5 = a, §5.1): de cada abono de terminal, qué días de venta liquida | ⚠️ espera a Tesorería (el pedido a BBVA y Banorte) | noviembre: ≥ 98 % de los 743 abonos ligados a su(s) día(s) de venta al centavo; control independiente: ese día contra el que la tienda escribe en el concepto de su cobro (lo saca del comprobante de la terminal). Si no llega, se declara cuánto y DDT5 vuelve a Edgar |
| CB.101.6 | **Ingeniería inversa del día de venta** (§2.2, a pregunta de Edgar): banco contra arqueo `c16 + c17` | ✅ 2026-12-06 | día probado al centavo y con solución única para 166 de 743 depósitos (22 %); 94 % contra el día de la tienda (6 de los 8 desacuerdos, errores de la tienda); placebo 0. El resto no se recupera: el POS registra mal la tarjeta en 7 de cada 10 días |

⛔ Sin importer: todo se lee del ODS y de la descarga. Unidad: pesos con impuestos (el depósito es lo que la tienda
cobró con tarjeta; lo que se guarda conserva la base de Kepler).

### C1 · Dominio
| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| CB.102 | **El detector**, puro (`depositos-terminal/detector.ts`): la regla de `CB.101.6` —la única combinación de depósitos de D+1 a D+5, uno por terminal y clase, que iguala al centavo `c16 + c17` del día—, el reparto por día entre los cortes y el motivo de cada día detenido. Reusa `llaveDeTerminal` de `[CB.62]`; lo que no prueba lo deja al detalle del banco (`CB.101.5`) | 🧪 2026-12-06 | 20 pruebas (el control positivo primero) y 8 mutantes muertos; noviembre como control: 129 de 743 con día probado, 94 % contra la tienda, placebo 0 |
| CB.102.1 | **El armador, generalizado**: `cobro.armador.ts` acepta tipo 5, cliente `CONTADO`, aplicación a `D-23-1` con `kdm5.c14` = referencia del corte, **un abono `115` por corte** y **los movimientos de `kdc126`** (`movimientosKdc126` de `libs/platform-core`, el mismo de traspasos y pagos). Sin armador nuevo (ADR-056); arregla de paso `[CC.36]`. `c9` = el día del banco (la tienda lo pone así en el 95 %) y `c24` dice «VTA DEL dd-mm-aa»: es lo que `[CB.62]` lee para fechar la comisión | 🧪 2026-12-06 | 30 pruebas: las 13 de `[CC.33]`/`[CC.35]` siguen verdes y 17 nuevas, entre ellas la frontera (el lector de `[CB.62]` fecha el concepto que escribimos en el día de venta; si no lo leería, el armador se niega); 14 mutantes muertos. Medido antes de escribirlo: un abono `115` por documento en los dos tipos (`[CC.37]`), `kdc126` en los dos juegos, `c7` = referencia y `c23` su primera letra en el `U-A-5`. ⚠️ El escritor todavía no aplica `kdc126`, `c7` ni `c23`: es `CB.103` |
| CB.102.2 | **Los candados** (§2.3): cede ante el cobro ya capturado; lo escrito no cede ante una conjetura | 🧪 2026-12-06 el del detector: `depositosYaCobrados`, sobre el predicado de la comisión (`esSuDeposito`, extraído de `[CB.62.45]` a un solo lugar) con **su propia tolerancia, $1 y ±7 días** (§2.3); conservador: un `U-A-5` que casa con dos depósitos marca a los dos. El del escritor (releer el Kepler vivo en su transacción; lo escrito no cede), con `CB.103` | ✅ noviembre a fin de mes, con el casamiento de la conciliación como testigo independiente: **0 escrituras sobre un cobro de la tienda** (sin candado, 114); ve 692 de 695 cobros (los 3 restantes, a 23 y 31 días, son casamientos por coincidencia de importe). ⛔ **Corregido** (`CB.103.1`): de los 11 depósitos que este control daba por «no tecleados», 8 la tienda los cobró sumados en un solo `U-A-5` (2 o 3 depósitos, al centavo; placebo 0 de 55) y 3 siguen sin explicar; hoy los detiene la regla del día del escritor, que cede de más (`CB.103.2`). 9 mutantes muertos |

### C2 · API y escritura
| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| CB.103 | **El escritor**: el sink de `[CC.33]` generalizado; **interruptor por sucursal que nace apagado**; idempotencia por `kdm1.c11`; verificación del efecto (el saldo del corte baja exactamente el importe) | 🧪 2026-12-06 `entregarTerminal` en `kepler-cobro-sink.adapter.ts` (el mismo sink, ADR-056): interruptor `KEPLER_COBRO_TERMINAL_ESCRITURA_<NN>`, apagado en las nueve; la referencia sale del renglón del banco e idempotencia por `kdm1.c11`; relee en vivo el candado ($1, ±7 días; ve también lo de la Suite) y la regla del día (§2.3); plantilla = el último `U-A-5` de la misma cuenta capturado por una persona, **por folio** (hay uno fechado a futuro); el corte vivo, con su referencia y su saldo; la póliza con los renglones de Kepler —abonos `115` del 1 al n, cargo `102` al final, `c9 = c5`, `c7`, `c23`— y número `MAX+1` comprobado al confirmar (las `I` de noviembre van 1…N sin huecos en las 9); y `kdc126`. 12 pruebas con un Kepler simulado, 9 mutantes muertos | sí | ✅ ensayo con `ROLLBACK` desde `md` (`ops/prod/ensayo-cobro-terminal-kepler/`), leyendo de vuelta de las tablas reales: los 6 depósitos reales ensayados **ceden** (la tienda ya los cobró); 4 sintéticos de 1 centavo sobre cortes reales sin cobrar —uno, dos cortes y uno fechado en noviembre en la 04; dos cortes en la 05— escritos sin una falla, cada corte bajó su centavo y `kdc126` subió lo mismo en los dos juegos; 0 filas después del `ROLLBACK`. Canario con `COMMIT` en una tienda cuando Edgar lo encienda (DDT2) |
| CB.103.1 | **La pasada**: oyente de `bancos_movimientos` en el worker (sin reloj, con su `DISABLE_*`); bitácora nueva `finance.bank_terminal_kepler_writes` (`tenant_id` + audit + RLS; llave = el movimiento del banco) con estado, motivo, intentos y `next_at`; lectura para la pantalla | ✅ **en prod 2026-12-06**: `d391d8a3c` desplegado, migración aplicada (lote 1364), `boot-api` verde y la prueba contra Postgres 31 de 31 también en el CI; el worker escucha `bancos_movimientos` y dice «escritura apagada». Leída en vivo con el navegador, noviembre: 743 depósitos, 0 con día probado mientras la tienda teclea (236 días detenidos, cada uno con su motivo: 132 sin combinación, 65 ya tecleados por la tienda, 39 esperando la descarga del banco), las 8 sucursales con terminal apagadas; un día con tarjeta $0 en el arqueo no se detiene porque no hay nada que cobrar (control: los 4 de la 04). No escribe nada hasta `CB.103.2` y DDT2. — 🧪 2026-12-06 en `bank/depositos-terminal/`: el **lector** (`depositos-terminal.query.ts`: la descarga, las terminales de `[CB.62.33]`, el arqueo, los cortes con cada aplicación y quién la capturó, los `U-A-5` de las cuentas de terminal; todo del ODS, nada copiado) y la entrada del detector **apartando lo de la Suite** (su cobro no detiene su día ni le baja el saldo al corte); las **reglas** puras (`cobros-terminal.pasada.ts`: qué se retoma; espera de 15 min que se duplica hasta 6 h; un `COMMIT` incierto queda `en_duda`, nunca `rechazado`); el **motor** sin Nest (`cobros-terminal.motor.ts`: reclama en su propia transacción, optimista por estado **e intentos**; llama al escritor; guarda); el **oyente** del worker (`DISABLE_COBROS_TERMINAL_KEPLER`; con las nueve apagadas no lee nada) y `GET finance/bank/cobros-terminal` (`FINANCE_BANK_VER`, sólo lee; sin bitácora dice `medido: false` y lo de la Suite va `null`, nunca 0). Migración `20261206175801`: RLS forzado, `app_runtime` sin `DELETE`. 26 pruebas unitarias (6 mutantes muertos) y el arranque del módulo (el escritor al alcance por el import y nunca provisto dos veces; mutante muerto); la inyección de Nest, con `design:paramtypes`, comprobada con dobles. El lector, contra prod en sólo lectura: noviembre sin los cobros de la tienda, 141 depósitos con día probado; con la tienda tecleando, 0 | sí | ✅ `database/tests/test-newdb-cb1031-cobros-terminal-pasada.js`: el motor real contra Postgres, como `app_runtime` y con el tenant fijado, en una transacción que se revierte — 31 de 31 en local; sin la tabla, NO MEDIDO. ⭐ Encontró lo que la lectura no: el `CHECK` del folio dejaba pasar `escrito` **sin folio** (`NULL ~ …` da NULL, y un `CHECK` que da NULL pasa). Mutantes: sin los intentos en el reclamo, 2 rojos; sin «COMMIT en duda», 3. En el CI corre en `pruebas-db` |
| CB.103.2 | **La regla del día, por tarjeta**: hoy **cualquier** `U-A-5` de una persona aplicado al corte la detiene, de cualquier cuenta, y su motivo dice «con tarjeta» aunque sea efectivo. Medido en noviembre: 667 cortes reciben un `U-A-5` de una cuenta que no es de terminal (392 con referencia de efectivo), en 207 días-sucursal; y las propias cuentas de terminal reciben también Practicaja (89), transferencias (67) y efectivo (28). Arreglo propuesto: ceder sólo ante la **tarjeta** — el candado de un depósito (`CB.102.2`) más el **candado sumado** (un `U-A-5` de la tienda que iguala al centavo la suma de 2 o 3 depósitos de terminal de la misma cuenta, incluido éste: explica 8 de los 11, placebo 0 de 55)— y acotar o quitar la regla amplia del corte; el motivo dice lo que vio. Lo mismo en la entrada del detector (`conTarjeta` hoy cuenta cualquier `U-A-5` de una cuenta de terminal) | 🧪 2026-12-06: en `detector.ts`, el rótulo (`diceTarjeta`) y el candado sumado (`sumaQueLoCobra`, `vecinosDelDeposito`, `CANDADO_SUMADO`: al centavo, 1 o 2 vecinos, misma sucursal); `entradaDelDetector` marca el corte por el rótulo y le da la sucursal al candado; la pasada le pasa los vecinos al escritor, que repite el candado sumado en vivo y cede ante el corte sólo por el rótulo, con un motivo que dice lo que vio y con qué folio. 19 pruebas unitarias nuevas (331 de 331 en las suites tocadas) y 5 en la prueba de base (36 de 36 en un Postgres local); 13 mutantes, todos muertos (dos sobrevivían y se les escribió la prueba: los vecinos de la misma cuenta en otra sucursal, y que la pasada le pase los vecinos al escritor). ⚠️ La 04 no rotula su tarjeta: no es canario sin DDT1 | sí | ✅ re-ensayo con `ROLLBACK` desde `md` contra el Kepler vivo: en la 04, un corte con efectivo de la tienda y la tarjeta sin teclear **se escribe** (el centavo bajó, revisión completa, 0 filas después); los 4 depósitos reales que antes cedían por la regla amplia **ceden por el candado sumado** («el `U-A-5` … es este … + …»); en la 05, los 2 de la tarjeta tecleada con otros importes **ceden por el rótulo**. Control: 0 filas. ✅ **en prod 2026-12-06** (`51edd23e1`): en vivo, noviembre, de los 65 días que la tienda ya tecleó, 64 ceden por su `U-A-5` (solo o sumado) y 1 por el rótulo (el de la 05) |
| CB.103.3 | **El vigía del cobro doble** (§2.3): lo que la Suite escribió y la tienda volvió a teclear, con las mismas tres reglas del candado al revés (`cobrosDoblesDeLaSuite`); en la lectura (`vigia`) y en el registro del worker; corre también con las nueve apagadas si hay algo escrito | ✅ en prod 2026-12-07: `261d82500` desplegado sin migración (el CI selló; rojas ajenas: CGP-D.1, que ya venía roja, y una prueba de Inventario que mira «el día» y corrió a las 00:13). En vivo: la lectura trae `vigia` medido —0 vigilados, 0 cobros dobles: la Suite todavía no escribe nada— y el worker, con las nueve apagadas, dice «0 cobro(s) de la Suite vigilado(s)» sin leer los hechos. 🧪 2026-12-06 10 pruebas unitarias nuevas (93 de 93 en las cuatro suites) y 4 en la prueba de base (40 de 40 en un Postgres local como `app_runtime`); 15 mutantes, todos muertos. Medido contra prod en sólo lectura, noviembre: con DDT1 simulado (la Suite escribe los 114 depósitos que prueba), el vigía señala los 114 y ve los 103 que la conciliación casa con un `U-A-5` de la tienda, sin perder ninguno; los 11 que la conciliación no casa son cobros sumados y tarjeta tecleada con otros importes. Placebo (los importes de la tienda corridos $1.37, −$1.51 y $2.63): 5 de 114 por azar, a menos de $1 (≈4 %); el rótulo no tiene placebo porque toda tienda teclea su tarjeta todos los días: su control es el día sin tarjeta tecleada, en las pruebas | No: sólo lee | ✅ `database/tests/test-newdb-cb1031-cobros-terminal-pasada.js` bloque H: sin cobro de la tienda, ninguno (CONTROL); la tienda vuelve a teclear → la lectura lo nombra con los dos folios; con las nueve apagadas la pasada lo sigue viendo y no llama al escritor; sin nada escrito, apagada no lee nada (NEGATIVA) |
| CB.103.5 | **El duplicado de la tienda se cancela solo** (reemplaza DDT1, Edgar 2026-12-08): el cobro doble que el vigía ve —mismo importe, un solo cobro de la tienda, misma sucursal— se cancela en Kepler del lado de la tienda, igual que el programa (documento a `C`, cartera en cero, `kdm5` y póliza borradas, `kdc126` restado en los dos juegos); relee con candado los dos documentos y comprueba el efecto antes de confirmar; interruptor por sucursal `KEPLER_COBRO_TERMINAL_CANCELAR_<NN>`, apagado | 🧪 2026-12-08: 108 unitarias, 7 mutantes muertos, Postgres real 47 de 47. ✅ 2026-12-09: permisos aplicados en la 01, 03, 05, 06, 07 y 08 (la 02 no responde) y ensayo con `ROLLBACK` verde, 6 de 6 (cada corte recupera exactamente el importe; 0 cambios después del `ROLLBACK`). Encendido el 2026-12-09 en 01, 03, 05, 06, 07 y 08; la primera pasada canceló los 5 duplicados de la 06 |
| CB.103.6 | **El corte cobrado de más por la tarjeta que la Suite ya cobró**: la tienda aplica su efectivo al corte completo encima de la tarjeta de la Suite (Kepler lo deja pasar del saldo); el corte queda en negativo por exactamente esa tarjeta y otra caja queda debiendo. Avisa cuando la Suite aplicó tarjeta, el corte pasa por más de $1 y ningún cobro doble lo explica; la pasada lo grita en el registro | 🧪 2026-12-09: 8 unitarias nuevas, 7 mutantes muertos, Postgres real 49 de 49; contra prod nombra 4 de 604 cortes, los cuatro de la 06 encontrados a mano. En prod (`5ea1798e7`) y en la pantalla Cobros de tarjeta, primero en «Para atender», con su panel |
| CB.103.7 | **El corte cobrado de más lo corrige la Suite** (Edgar, 2026-12-09): la Suite corrige sola el corte cobrado de más: mueve lo que sobra del efectivo de la tienda a la caja del mismo día que quedó debiendo, en el mismo cobro (sólo `kdm5.c12/c13` de las dos aplicaciones y el abono 115 de cada renglón de su póliza; el cobro, su cargo 102 y el saldo del cliente no cambian). Sólo cuando hay **una** caja posible y ya tiene aplicado **el mismo** cobro de la tienda; si no, no adivina y lo deja a la tienda con el porqué. Verifica todo dentro de la transacción (importes leídos, saldos, cuadre de la póliza) y deja la huella en `finance.bank_terminal_corte_reassignments` (migración `20261209152412`). Interruptor por sucursal `KEPLER_COBRO_TERMINAL_REASIGNAR_NN`, **apagado**. La pantalla dice de cada corte quién lo corrige: lo de la Suite sale de «Para atender» y queda en una línea. Pruebas: 10 del plan, 12 del escritor (cada negativa con su motivo), 27 de la pantalla y 68 contra Postgres; los mutantes dan rojo. Medido en prod, sólo lectura: los 4 cortes de la 06 tienen plan único. **En prod desde el 2026-12-09 (`28826f44d`) y encendido en la 06 el mismo día** (Edgar: «sí, aplícalos y ensáyalo» y «enciéndelo en todas y empuja»). Permisos de Kepler dados en la 06 (sólo `kdm5.c12/c13` y `c5/c9` de las pólizas de nov y dic). Ensayo con `ROLLBACK` en la 06: 4 de 4 verdes (dos corregidos, y los dos encadenados rechazados por lectura vieja, como debían), cero cobros cambiados. La primera pasada encendida corrigió los **4 cortes** de la 06 ($27,843.56): cada corte de más quedó en saldo 0 y el ODS lo confirma al centavo. **Encendido en todas las sucursales con terminal el 2026-12-09** (Edgar: «aplícalos en todas y enciéndelo»): permisos dados y comprobados en 01, 02, 03, 05, 07 y 08 (sólo esas cuatro columnas; `c3` sigue negada) e interruptor en 01–03 y 05–08. La 04 no, porque no rotula su tarjeta. La primera pasada con todo encendido: sana, cero rechazos y cero cortes pendientes | 🚀 |

### C3 · UI
| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| CB.104 | **En Bancos › Contra Kepler › Cobros de tarjeta**, junto a Comisiones y Traspasos: los cobros dobles arriba (los dos folios y qué hacer), cuánto escribió la Suite y dónde está encendida (por nombre), lo que pide a una persona, y las dos listas del mes —lo que hizo la Suite y los días que no se probaron, con su motivo y quién lo destraba—, cada fila con su panel. **Sin botón de escribir.** El endpoint gana el importe y los depósitos de cada día detenido | 🧪 2026-12-06 19 pruebas de la vista y el número de su pestaña en la barra de Bancos (24 de 24 con las del shell) y 1 más en la prueba de base (41 de 41 en un Postgres local); 14 mutantes, todos muertos; `check:pantalla` cumple las 10 reglas y tipa sin errores, sin falla nueva en templates, estilos, montos, unidades, motion, teclado ni tablas, y `check:tokens` ve el archivo (prueba negativa: un token falso, marcado). en prod el 2026-12-07 (`6881135fb`) y vista en vivo con el navegador, noviembre: se lee en orden y no se desborda. ⛔ La vista encontró dos rótulos que mentían, que ninguna compuerta vio y se arreglan en el commit siguiente: (1) en los días sin combinación, «Depósitos» e «Importe» sumaban los CANDIDATOS de los cinco días siguientes —los mismos depósitos son candidatos de varios días: noviembre daba **2,233 depósitos y $25.7 M para un mes de 743**—; ahora cada día dice si sus depósitos son del día o candidatos, el importe sólo se suma si son del día (`null` si no), y la columna es la tarjeta que registró el POS; (2) «probó el día de venta de **0** de 743» contaba sólo lo que está por escribir y no los días que la tienda ya tecleó: ahora dice 138, «la tienda ya tecleó 138». Arreglo: 27 de 27 en la vista y el shell, 42 de 42 en la prueba de base (la NEGATIVA: un día sin combinación trae candidatos y su importe en `null`), 3 mutantes más, todos muertos | cumple las 10 reglas (pantalla nueva) |

#### `[CB.104]` La pantalla, diseñada antes de escribirla (skill `diseno` §0a, 2026-12-06)

| # | Paso | Lo escrito |
|---|---|---|
| 1 | **Propósito** | *¿Qué cobro de tarjeta de las tiendas pide que alguien haga algo?* — el acto que cierra es **cancelar en Kepler un cobro doble** (la Suite y la tienda cobraron el mismo depósito) y **destrabar un día que tiene arreglo** (la tienda cierra su corte, Sistemas revisa un rechazo de Kepler). Lo demás lo hace la pasada sola: aquí no hay botón de escribir |
| 2 | **Quién entra** | Los de Bancos con `FINANCE_BANK_VER`, como Comisiones, su hermana: en 30 días `comisiones-kepler` tuvo 531 llamadas en 21 días de `finanzas_operativo` (Tesorería), `finanzas`, `contabilidad`, `direccion`, `compras`, `credito_cobranza` y `superadmin` (`analytics.ui_usage`, 2026-12-06). `cobros-terminal` y `traspasos`, todavía sólo `superadmin`: nacieron esta semana. La pantalla no escribe nada, así que no pide otra llave |
| 3 | **El estado real** | Noviembre, leído en vivo el 2026-12-06: 743 depósitos de terminal; la escritura **apagada en las 8 sucursales**; 0 escritos; 236 días detenidos: 132 sin combinación (nadie los destraba hoy: el POS registró la tarjeta distinta del banco; espera el detalle del banco, `CB.101.5`), 65 ya tecleados por la tienda (nada que hacer), 39 esperando la descarga (se destraban solos); 0 cobros dobles (nada escrito). Con DDT1 simulado, la Suite escribiría 114. ⭐ Hoy el cuello es que **está apagada**, y eso es lo primero que se lee; encendida, lo primero son los cobros dobles y lo que pide a una persona |
| 4 | **Nivel 0, en orden** | (1) **Cobros dobles**, si hay: cada uno con el folio de la Suite, el de la tienda y los dos importes, y qué hacer («cancela uno en Kepler»). (2) **La respuesta**: «La Suite escribió S cobros de tarjeta en Kepler» y, en una línea de texto, en qué sucursales está encendida (por nombre) o por qué está apagada, y de cuántos depósitos probó el día. (3) **Para atender**: lo que pide a una persona —un rechazo de Kepler sin más reintentos, un depósito en duda, un día cuyo corte no existe, con cajas abiertas o que debe menos—, cada uno con quién lo destraba. (4) La franja de cifras (escritos · cedidos a la tienda · días detenidos · cobros dobles), cada una filtra. (5) Las dos listas del mes, lo más nuevo primero: lo que hizo la Suite (un renglón por depósito) y los días que no se probaron (un renglón por día, con su motivo en palabras y quién lo destraba) |
| 5 | **Qué no ve** | La evidencia congelada y la clave cruda de Kepler (van al panel) · los días con tarjeta $0 en el arqueo (no hay nada que cobrar) · los días fuera del periodo (se cambia el periodo arriba, como el resto de Bancos) · el detalle de cada combinación probada (la regla vive en el detector, no en la pantalla) |
| 6 | **Mapa de desglose** | «escritos» / «cedidos» → filtro de la lista de lo que hizo la Suite → cada fila trae sucursal, día de venta, importe y el folio de Kepler → panel: referencia `SUITE-DT-…`, póliza, cuenta de Kepler, intentos, nota, cuándo se escribió. «días detenidos» → la lista de días → cada fila trae sucursal, día, motivo, quién lo destraba, cuántos depósitos y su importe → panel: el detalle del motivo y los depósitos de ese día (fecha del banco, cuenta, clase e importe). «cobros dobles» → la sección de arriba → panel: el depósito, el cobro de la Suite y los de la tienda. Todo sale de **una** llamada, `GET finance/bank/cobros-terminal`; para los días detenidos se le agrega el importe y sus depósitos (antes sólo decía cuántos) |
| 7 | **Accesibilidad** | La sucursal **por su nombre**, nunca «05» (`warehouseName`); el folio de Kepler en la fila; búsqueda por sucursal, folio o importe (varias palabras = todas); filas con teclado (Enter abre el panel); el estado escrito, nunca sólo color; 44 px al dedo. ⭐ **El documento fuente**: el `U-A-5` no tiene PDF ni CFDI (`CB.101.3`), así que se ubica por su **folio y su sucursal** en Kepler y por la referencia `SUITE-DT-…` que lleva en `kdm1.c11` — la pantalla lo dice así, en vez de prometer un archivo que no existe. El depósito es el renglón de la descarga del banco (Bancos › Estados de cuenta) |
| 8 | **Ligas** | Viene de la descarga del banco (el depósito) y del arqueo del POS (el día de venta); va al `U-A-5` en Kepler, aplicado al corte `U-D-23` de la tienda («Caja k-f»). Lo que el banco tiene y Kepler no, en general, es Conciliación; esta pestaña es sólo lo que escribe la Suite |
| 9 | **¿Le toca?** | Bancos › Contra Kepler, junto a Comisiones y Traspasos: el mismo oficio (lo que el banco movió y la Suite escribe sola). No otra pantalla |
| 10 | **La maqueta** | abajo |
| 11 | **Criterios** | `check:pantalla` sin falla NUEVA; `app-load-state` (cargando ≠ vacío ≠ error); el dato con su edad; sin bitácora (`medido: false`) dice «no se sabe», nunca 0; la sucursal por nombre; 44 px al dedo; nada se sale a 390 px; ningún estado sólo por color |
| 12 | **Lo que la pantalla NO resuelve** | La cobertura (~17 %: espera `CB.101.5`, §5.2) · encender una sucursal (DDT2, Edgar) · cancelar el cobro doble (se hace en Kepler: cancelar es un acto del programa, `CC.26`) · los días sin combinación (el POS registra la tarjeta distinta del banco: hallazgo para Cortes/Sucursales) |

```
┌ Cobros de tarjeta de las tiendas (?) ────────────────────────────────────────┐
│ ⚠ 1 cobro doble · cancela uno en Kepler                                       │
│   Yurécuaro 28/11  $900.25  Suite 0000777 · tienda 0000901 ($900.25)  [Ver]   │
├───────────────────────────────────────────────────────────────────────────────┤
│ La Suite escribió 2 cobros de tarjeta en Kepler                               │
│ Encendida en Yurécuaro · probó el día de 129 de 743 depósitos · leído hace 1m │
│   — o —  Apagada en las 8 sucursales: falta KEPLER_COBRO_TERMINAL_… (Edgar)   │
├ Para atender (3) ─────────────────────────────────────────────────────────────┤
│ Sahuayo 30/11  el corte de la Caja 2-118 no está en Kepler · la tienda lo     │
│                cierra; la Suite lo reintenta sola                             │
├───────────────────────────────────────────────────────────────────────────────┤
│ Escritos 2 │ Cedidos a la tienda 1 │ Días detenidos 236 │ Cobros dobles 1      │
│ [Lo que hizo la Suite][Días que no se probaron]      [buscar sucursal, folio] │
│ Banco  Sucursal    Venta  Importe     Kepler                 Estado           │
│ 01/12  Yurécuaro   30/11  $400.00     0000778                Escrito          │
└───────────────────────────────────────────────────────────────────────────────┘
```

Primario = lo que pide a una persona (cobros dobles, para atender) y cuánto escribió la Suite · secundario = la franja
de cifras · terciario = las dos listas y su panel.

---

## 5. Decisiones

| # | Decisión | Quién | Recomendación | Estado |
|---|---|---|---|---|
| **DDT1** | **Las tiendas dejan de capturar el cobro de la terminal**: la Suite es la única que lo escribe, sin botón, desde el encendido de cada tienda | Edgar (personas y proceso) | **Sí.** Antes del encendido, la Suite cede ante lo que la tienda ya tecleó; después, lo tecleado se lista como anomalía | ↪ **Reemplazada por Edgar el 2026-12-08** (*«encendámoslos y borramos los duplicados que escriban las tiendas»*): las tiendas siguen tecleando; lo que la Suite ya escribió y la tienda vuelve a teclear se **cancela del lado de la tienda** (`CB.103.5`). Mientras el cancelador no existe, el vigía (`CB.103.3`) lo lista con sus dos folios |
| **DDT2** | **Encender la escritura en prod**, tienda por tienda, empezando por un canario | Edgar (escribe en Kepler) | La tienda que `CB.101.4` muestre con más depósitos a un solo corte y cero ambigüedad. ⚠️ No la 04 sin DDT1: no rotula su tarjeta (`CB.103.2`). ⛔ **Ninguna tienda sin DDT1** (§5.2): sin la orden, 37 de 49 cobros de la Suite los teclea la tienda después | ✅ **Edgar, 2026-12-08**: encendidas todas menos la 04 (`KEPLER_COBRO_TERMINAL_ESCRITURA_<NN>=encendida` para 00–03 y 05–08 en el secreto `kepler-push`, con `kubectl patch`: 68 → 76 llaves). ⚠️ La 04 queda apagada porque no rotula su tarjeta: su duplicado no lo verían ni el candado ni el vigía, y no se podría cancelar |
| **DDT3** | **Dueño y fecha de cierre** del frente | Edgar | — | ⬜ |
| DDT4 | Si `CB.101.3` muestra que el `U-A-5` sí lleva complemento: ¿se escribe y se timbra por el camino de Kepler, como `[CC.33]`? | Edgar, sólo si aplica | — | ✅ **sin objeto**: el `U-A-5` no lleva CFDI (`CB.101.3`) |
| **DDT5** | **¿Con qué se decide a qué corte va cada depósito?** Ni el banco ni el arqueo del POS dicen de qué día de venta es (`CB.101.4`); sólo la tienda lo sabe, por el comprobante de la terminal. Tres caminos: **(a)** pedir al banco el detalle de liquidaciones de cada terminal (BBVA y Banorte), que suele decir qué días de venta liquida cada abono — ⚠️ NO MEDIDO: no se sabe si nuestras cuentas lo tienen ni en qué formato; si existe, la regla deja de adivinar y el frente queda como se planeó · **(b)** convención: el corte con saldo más reciente hacia atrás — cubre el 100 % y coincide con el día de la tienda en el 61 %; el cobro se escribe solo, pero la aplicación afirma en Kepler un día que nadie midió, y el motor de comisiones pierde el día de venta (escribiría «CARGO») · **(c)** la Suite arma el cobro y la tienda sólo dice el día, con un toque y sin teclear en Kepler: conserva el dato que sólo ella tiene | Edgar (pedido al banco; qué afirma Kepler de cada corte) | **(a)**, porque es la única que trae un hecho; mientras llega, nada se escribe. Si el banco no lo da, **(c)** antes que (b) | ✅ **(a)**, Edgar, 2026-12-06: lo pide Tesorería (§5.1) y se mide en `CB.101.5`. Si el banco no trae el día de venta, vuelve a Edgar entre (c) y (b) **2026-12-12, Edgar: cambia a la regla de calendario (§2.2, `CB.102.3`), apagada en la 06; el detalle del banco ya no la bloquea.** |
| **DDT6** | **¿Se escribe ya, antes del detalle del banco, lo que el banco y el arqueo prueban al centavo** (~22 % de los depósitos, `CB.101.6`)? El día no sale de una convención sino de dos testigos independientes, y el depósito se reparte entre las cajas del día según la tarjeta de cada una | Edgar (qué afirma Kepler; abre C1 por un subconjunto) | **Sí**: abre C1 con lo que ya está probado, y el detector se reusa tal cual cuando llegue el archivo del banco. Antes de escribir, el ensayo con `ROLLBACK` lo verifica y los 2 desacuerdos dudosos se revisan a mano | ✅ **Sí**, Edgar, 2026-12-06 («sí, empieza con el 22 %») → `CB.102` |
| — | Reusar el escritor de `[CC.33]`, el detector de terminales de `[CB.62.33]` y la tolerancia de `[CB.62.45]`; concepto uniforme; oyente en vez de reloj | Claude (diseño y proceso) | Decidido aquí, por ADR-056 | ✅ |

### 5.1 El pedido al banco (DDT5 = a, Edgar, 2026-12-06)

Lo pide Tesorería a BBVA y a Banorte (en el portal de comercios de cada banco o con su ejecutivo). Se pide
**noviembre de 2026**, el mes ya medido, para contrastarlo contra los 695 cobros que las tiendas teclearon.

**Qué se pide, de cada terminal de las tiendas** (las 10 de `CB.101.2`, en 8 sucursales):

1. Cada abono a la cuenta: fecha, importe y, si los descuenta, comisión e IVA de la comisión.
2. **Lo que liquida cada abono**: las operaciones (fecha, importe, crédito o débito) o, al menos, el día de venta
   o el cierre de terminal (lote) que incluye.
3. En Excel o CSV, como lo exporte el banco; no en PDF.

**Dos preguntas al banco, en el mismo pedido, porque deciden el frente:**

- *¿El detalle dice de qué día de venta es cada abono?* Si no lo dice, (a) no sirve y DDT5 vuelve a Edgar entre
  (c) y (b).
- *¿Tesorería lo puede bajar sola cada día, como el estado de cuenta, o hay que pedirlo al ejecutivo cada vez?* Si
  es lo segundo, la Suite no puede escribir el mismo día en que llega el depósito y la meta de la cabecera se
  corrige.

**Cómo entra a la Suite:** por el mismo camino que el estado de cuenta (la subida de Bancos), nunca por un
importer. El lector se diseña con el archivo real en la mano, no antes.

**Con qué se da por bueno (`CB.101.5`):** en noviembre, ≥ 98 % de los 743 abonos ligados a su(s) día(s) de venta
al centavo; y, como control independiente, ese día contra el que la tienda escribe en el concepto de su cobro (lo
saca del comprobante de la terminal). Si no llega al 98 %, se declara cuánto y DDT5 vuelve a Edgar.

### 5.2 Antes de la orden de DDT1: qué falta (medido el 2026-12-06)

Edgar, 2026-12-06: *«tenemos que terminar todo antes de dar la orden de que ya no se esté tecleando»*. La orden no
es reversible sin costo: desde ese día, lo que la Suite no escriba **no lo escribe nadie**.

| # | Qué | Estado | Por qué importa |
|---|---|---|---|
| 1 | ⛔ **Cobertura: que la Suite pueda probar el día de (casi) todos los depósitos** | ⚠️ **~17 %** (129 de 743 en noviembre; ~22 % sin el borde de los datos) | Con DDT1 y la cobertura de hoy, **~83 % de los depósitos (≈ $7 M de los $7.7 M de noviembre) quedaría sin cobro en Kepler** y sus cortes abiertos. Lo resuelve el detalle de liquidaciones del banco (`CB.101.5`, espera a Tesorería) o, si el banco no trae el día, DDT5 vuelve a Edgar entre (c) y (b). Probado de paso: la tarjeta CONTADA del arqueo (`c26 + c27`) no sube la cobertura (130 contra 129): el POS copia el esperado en el contado en 1,193 de 1,223 turnos |
| 2 | El candado: la tienda tecleó antes, la Suite cede | ✅ en prod (`CB.102.2`, `CB.103.2`) | Mientras se enciende tienda por tienda |
| 3 | El vigía: la tienda teclea después, se avisa | ✅ en prod (`CB.103.3`) | El día de la orden habrá costumbre: lo tecleado de más se ve con sus dos folios |
| 4 | La pantalla: lo escrito, lo detenido con su motivo y los cobros dobles | 🚀 `CB.104` en prod y vista en vivo (dos rótulos corregidos después) | Sin ella, lo detenido y lo doble viven en un `GET` y en un registro que nadie mira |
| 5 | El canario (DDT2) | ⬜ Edgar | ⛔ Sólo **junto con** DDT1 en esa tienda: sin ella, 37 de 49 cobros de la Suite los teclea la tienda después. Y no la 04: no rotula su tarjeta |

**Recomendación:** la orden de DDT1 va **después** del punto 1, no antes. ⛔ **Y no hay canario sin DDT1** (corregido el
2026-12-07; antes decía que sí): la tienda teclea todo, tarde o temprano, así que lo que la Suite escriba primero lo
vuelve a teclear la tienda después. medido el 2026-12-07 con noviembre: de los 49 depósitos que la Suite escribiría con la tienda tecleando (evaluando en D+5), la tienda teclea **37 después (75 %)** —cobro doble— y sólo 12 no los tecleó nunca; escribiendo en D+2 serían 91 de 103. El vigía lo vería, pero de nada sirve encender para fabricar cobros
dobles. Una tienda se enciende **con** su orden de dejar de teclear, y eso pide antes el punto 1 o la opción (c) de
DDT5 (la tienda dice el día con un toque en la Suite; la Suite escribe todo).

---

## 6. Riesgos y bloqueos

| Riesgo o bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| **Dos cobros del mismo depósito** (tienda + Suite): el corte queda sobrecobrado | Claude | La tienda sigue tecleando | El candado de §2.3 (la tienda tecleó antes), el vigía de `CB.103.3` (después: se avisa, no se impide) y DDT1 |
| **Falta una tabla en la huella**: el cobro existe y un saldo de Kepler no se movió | Claude | Kepler no tiene disparadores | `CB.101.1` y la verificación del efecto en `CB.103` |
| **El corte todavía no existe** (6 de 690 en noviembre) | — | La tienda no ha cerrado su corte | Se queda detenido con su motivo y se reintenta con `next_at`; nunca se escribe contra otro corte |
| ⛔ **El día de venta de cada depósito no está en ningún dato de la Suite** | Tesorería (el pedido al banco, DDT5 = a) | El banco no lo publica en la descarga, el POS registra mal la tarjeta en 7 de cada 10 días (`CB.101.6`) y la tienda lo saca de su comprobante | `CB.101.5`; hasta entonces no se escribe |
| **Un depósito que cubre varios cortes** (fines de semana, hasta 3) | Claude | La terminal liquida días juntos, y un día llega partido en varios depósitos | Sale con el detalle del banco (`CB.101.5`) |
| **La tienda teclea antes que la Suite**: la Suite espera a D+5; la tienda, mediana de 3 días (con ella tecleando, 51 depósitos en vez de 129) | Edgar (DDT1) | La unicidad se midió sobre la ventana completa | DDT1. ✅ Medido si se puede adelantar: medido el 2026-12-07 con noviembre (el detector real, «hoy = X» con los depósitos que ya llegaron, contra la ventana completa): en D+1, D+2, D+3 y D+4 **ninguna** combinación sale distinta y ningún día se prueba de más; en D+2 ya se prueba el día de 53 de 58 (91 %), en D+3 de 57, en D+4 de 58. Adelantar la escritura es seguro y baja el atraso de 5 días a 2 (`CB.103.4`), pero **no evita el cobro doble sin DDT1**: escribiendo en D+2, la tienda teclea después 91 de 103 |
| **El escritor de cobros de `[CC.33]` no mueve `kdc126`** (`[CC.36]`) | Claude | Se armó antes de que `kdc126` se decodificara en pagos y traspasos | ✅ El escritor los aplica desde `CB.103`, con `[CC.37]` (ensayado en `ROLLBACK`: `kdc126` subió exactamente lo de la póliza en los dos juegos). ⚠️ El `U-A-7` sigue sin poder escribirse por otra causa: lee la ficha de CFDI previa y `kepler_push` no tiene permiso sobre `md.kdfe33m1` en la 06 ni en la 08 (`cc35_ficha_cfdi_cobro.sql` espera autorización desde `[CC.35]`) |
| **El saldo de un corte por caja no dice si esa caja cuadró** | Cortes/Sucursales | La tienda aplica la tarjeta de toda la tienda a una caja cualquiera (5 de 335 coinciden con el arqueo) | Hallazgo para el anexo FB de Cortes/Sucursales; no lo arregla este frente |
| ~~El complemento de pago, si el `U-A-5` lo lleva~~ | — | — | ✅ No lo lleva (`CB.101.3`) |
| **La escritura en prod** | Edgar (DDT2) | Escribe en Kepler | Ensayo con `ROLLBACK` primero; el interruptor lo enciende Edgar |

---

## 7. Definición de Terminado

- [ ] 1. Métrica de la cabecera **remedida** un mes después del encendido, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. El escritor **ejercido contra una base real** con los depósitos reales (ensayo con `ROLLBACK` + canario)
- [ ] 4. Toda compuerta nueva **rota a propósito una vez**, rojo verificado
- [ ] 5. Ningún primitivo nuevo fuera de `libs/`: el escritor es el de `[CC.33]` y el detector usa el de `[CB.62]`
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + roadmap de `CLAUDE.md` al día
- [ ] 7. **En prod y encendido**, o escrito por qué no y qué falta

---

## 8. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-06 | Análisis «qué más se puede automatizar con los estados de cuenta» (noviembre, sólo lectura): ~2,800 renglones tecleados al mes; el 80 %, cobranza. Edgar abre este frente | Edgar · Claude |
| 2026-12-06 | C0 medido (`CB.101`): 679 depósitos, 635 con `U-A-5` tecleado, uno por depósito, 92.4 % a un solo corte, el corte ya existe en el 99.1 %. Se encuentra el escritor de cobros de `[CC.33]` para reusarlo | Claude |
| 2026-12-06 | Edgar: *«empújalo e inícialo»*. Se empuja el anexo y se mide el resto de C0. **Universo corregido a 743** (el `LIKE` del primer corte no veía Banorte ni AMEX). ✅ `CB.101.1` la huella (incluye `kdc126`, que el escritor de `[CC.33]` no mueve: `[CC.36]`) · ✅ `CB.101.2` una caja y una cuenta por terminal · ✅ `CB.101.3` sin CFDI, DDT4 sin objeto · ⛔ `CB.101.4` refutada: el día de venta sólo lo sabe la tienda. Se plantea DDT5 y C1 se detiene. De paso: `kdpv_folio_caja.c16/c17` son crédito y débito (el importer viejo decía «transferencia»), y la caja que elige la tienda es arbitraria | Claude |
| 2026-12-06 | Edgar decide **DDT5 = (a)**: pedir al banco (BBVA y Banorte) el detalle de liquidaciones de cada terminal. Se abre `CB.101.5` y C1 sigue detenido hasta medirlo; el pedido para Tesorería, en §5.1. Si el banco no trae el día de venta, DDT5 vuelve a Edgar entre (c) y (b) | Edgar · Claude |
| 2026-12-06 | Edgar pregunta si el día se puede sacar por ingeniería inversa. Medido (`CB.101.6`): el banco y el arqueo (crédito + débito sumados) prueban el día al centavo, con una sola solución, en 22 % de los depósitos (94 % contra la tienda; placebo 0). El resto no se recupera: el POS registra mal la tarjeta en 7 de cada 10 días, y no es el lote. Se corrige la causa del punto 4 de §2.2 y se plantea DDT6 | Edgar · Claude |
| 2026-12-06 | Edgar: *«sí, empieza con el 22 %»* (DDT6). C1 abierto por ese subconjunto: el detector (`CB.102`) en código, 20 pruebas y 8 mutantes muertos; con los datos de noviembre da 129 depósitos con día probado (17 %), 94 % contra la tienda, placebo 0. El reparto pasa a ser por día porque el saldo por caja no sirve. Sigue el armador del tipo 5 (`CB.102.1`) | Edgar · Claude |
| 2026-12-06 | `CB.102.1`: el armador de `[CC.33]` arma también el `U-A-5` (cortes `D-23-1` con su referencia, la cuenta de la terminal, el concepto «VTA DEL dd-mm-aa» comprobado con el lector de `[CB.62]`, sin CFDI) y, para los dos tipos, los movimientos de `kdc126` (`[CC.36]`) y un abono `115` por documento (`[CC.37]`, hallado al medir: el armador armaba uno por el total). 30 pruebas, 14 mutantes muertos. Sigue el escritor (`CB.103`), que pide el ensayo con `ROLLBACK` | Claude |
| 2026-12-06 | `CB.102.2`: el candado del detector (`depositosYaCobrados`). La regla de `[CB.62.45]` se extrae a un predicado (`esSuDeposito`) que usan la comisión y el candado, cada uno con su tolerancia: medido contra la conciliación, la de la comisión dejaba escapar 22 de 695 cobros de la tienda y el detector escribía 2 dobles; con $1 y ±7 días, 0. **C1 queda en código y probado**; C2 (el escritor) pide el ensayo con `ROLLBACK` en `md` | Claude |
| 2026-12-06 | Edgar: *«sí, sigue con el escritor y ensáyalo con ROLLBACK»*. `CB.103`: el sink de `[CC.33]` escribe también el `U-A-5` y, para los dos tipos, la póliza como Kepler (un abono por documento, renglones y `c9` medidos: 100 % de noviembre) y `kdc126`. Ensayo en `md` contra el Kepler vivo: los depósitos reales ceden porque la tienda teclea a veces un solo cobro por la suma de varios —**8 de los 11 «no tecleados» de `CB.102.2` lo estaban** (la primera cuenta decía 11; corregido en `CB.103.1`)—, y 4 sintéticos de 1 centavo en la 04 y la 05 salen verdes. El `U-A-7` no se pudo ensayar: falta el permiso de `[CC.35]` | Claude |
| 2026-12-06 | Edgar: *«sí, empújalo y sigue con CB.103.1»*. `CB.103` empujado. `CB.103.1`: la pasada (lector, reglas, motor, oyente, lectura y bitácora), probada contra Postgres real como `app_runtime`; la prueba encontró que el `CHECK` del folio dejaba pasar `escrito` sin folio. Al medir la regla del día con noviembre se abre `CB.103.2`: la tienda cobra también su efectivo con `U-A-5` al corte (667 cortes), y el escritor cede ante cualquiera, así que con DDT1 cedería casi todos los días. Y se corrige la cifra de los «11 no tecleados»: 8 de 11 al centavo, placebo 0 de 55; 3 sin explicar | Claude |
| 2026-12-06 | Edgar: *«sigue»* (empujar, aplicar la migración, `boot-api` y soltar). `CB.103.1` en prod: `d391d8a3c` desplegado, migración aplicada (lote 1364), `boot-api` verde y la prueba contra Postgres 31 de 31 también en el CI; el worker escucha `bancos_movimientos` y dice «escritura apagada». Leída en vivo con el navegador, noviembre: 743 depósitos, 0 con día probado mientras la tienda teclea (236 días detenidos, cada uno con su motivo: 132 sin combinación, 65 ya tecleados por la tienda, 39 esperando la descarga del banco), las 8 sucursales con terminal apagadas; un día con tarjeta $0 en el arqueo no se detiene porque no hay nada que cobrar (control: los 4 de la 04) | Claude |
| 2026-12-06 | Edgar: *«sí, empújalo y sigue con CB.103.2»*. `CB.103.2`: la regla del día, sólo de la tarjeta — el candado sumado, por sucursal (sin ella el placebo casaba 210 de 811), y el rótulo «tarjeta» (95 % contra el importe como testigo). Con DDT1 simulado, la regla amplia detenía 52 de 54 días probados; ahora ninguno, y con la tienda tecleando la Suite sigue sin escribir nada. Re-ensayado con `ROLLBACK` en la 04 y la 05. La 04 no rotula su tarjeta (0 de 29): no es canario sin DDT1 | Claude |
| 2026-12-06 | Edgar: *«sí, empújalo y coordina con ICR para soltar»*. `CB.103.2` empujado (`51edd23e1`, rearmado sobre el 13+13 de ICR, que ya había aplicado su migración y soltado por su cuenta) y soltado sin migraciones pendientes; `/api/health` sirve `51edd23e1`. Leída en vivo con el navegador, noviembre: las mismas cifras que antes del cambio (236 días detenidos: 132 sin combinación, 65 ya tecleados por la tienda, 39 esperando la descarga), ahora con el motivo nuevo: de los 65, 64 ceden por un `U-A-5` de la tienda «solo o sumado con otros» y 1 por el rótulo, el día de la 05 que se re-ensayó. Con la tienda tecleando, 0 con día probado y 0 por escribir; las 8 sucursales siguen apagadas | Claude |
| 2026-12-06 | Edgar: *«sigue con lo tuyo. tenemos que terminar todo antes de dar la orden de que ya no se esté tecleando»*. Revisado qué falta antes de DDT1 (§5.2): ⛔ sobre todo **cobertura** (la Suite prueba ~17 %; con la orden, ~83 % quedaría sin cobro), que espera a `CB.101.5`. Descartado de paso que la tarjeta contada del arqueo (`c26 + c27`) la suba (130 contra 129). Y se construye lo que faltaba de mi lado: `CB.103.3`, el vigía del cobro doble —el otro orden del candado, que ninguna pieza vigilaba—. 10 pruebas unitarias nuevas (93 de 93 en las cuatro suites) y 4 en la prueba de base (40 de 40 en un Postgres local como `app_runtime`); 15 mutantes, todos muertos. Medido contra prod en sólo lectura, noviembre: con DDT1 simulado (la Suite escribe los 114 depósitos que prueba), el vigía señala los 114 y ve los 103 que la conciliación casa con un `U-A-5` de la tienda, sin perder ninguno; los 11 que la conciliación no casa son cobros sumados y tarjeta tecleada con otros importes. Placebo (los importes de la tienda corridos $1.37, −$1.51 y $2.63): 5 de 114 por azar, a menos de $1 (≈4 %); el rótulo no tiene placebo porque toda tienda teclea su tarjeta todos los días: su control es el día sin tarjeta tecleada, en las pruebas | Claude |
| 2026-12-06 | Edgar: *«sí, empújalo y sigue con la pantalla CB.104»*. `CB.103.3` empujado (`aa527cd94`). `CB.104`: la pestaña Bancos › Contra Kepler › **Cobros de tarjeta**, diseñada antes de escribirla (§4 C3, los doce pasos): los cobros dobles arriba, cuánto escribió la Suite y dónde está encendida, lo que pide a una persona, y las dos listas del mes con su panel; sin botón de escribir. El endpoint gana el importe y los depósitos de cada día detenido (la prueba de base encontró que el detector guarda sus IDs, no los depósitos: el primer intento publicaba el importe en blanco). 19 pruebas de la vista y el número de su pestaña en la barra de Bancos (24 de 24 con las del shell) y 1 más en la prueba de base (41 de 41 en un Postgres local); 14 mutantes, todos muertos; `check:pantalla` cumple las 10 reglas y tipa sin errores, sin falla nueva en templates, estilos, montos, unidades, motion, teclado ni tablas, y `check:tokens` ve el archivo (prueba negativa: un token falso, marcado). Sin validación visual hasta soltarla | Claude |
| 2026-12-07 | Edgar: *«sigamos con lo que falta»*. La pestaña gana su número en la barra de Bancos (cobros dobles + lo que pide a una persona; rojo con un cobro doble; sin medir, sin número). Y se mide lo que faltaba de §6: medido el 2026-12-07 con noviembre (el detector real, «hoy = X» con los depósitos que ya llegaron, contra la ventana completa): en D+1, D+2, D+3 y D+4 **ninguna** combinación sale distinta y ningún día se prueba de más; en D+2 ya se prueba el día de 53 de 58 (91 %), en D+3 de 57, en D+4 de 58. ⛔ Al medirlo sale que **un canario sin DDT1 fabrica cobros dobles**: medido el 2026-12-07 con noviembre: de los 49 depósitos que la Suite escribiría con la tienda tecleando (evaluando en D+5), la tienda teclea **37 después (75 %)** —cobro doble— y sólo 12 no los tecleó nunca; escribiendo en D+2 serían 91 de 103. Se corrige §5.2, que decía lo contrario | Claude |
| 2026-12-07 | Edgar: *«sí, sigue»*. `CB.104` empujado y soltado (`6881135fb`, sin migración). Vista en vivo con el navegador: en prod el 2026-12-07 (`6881135fb`) y vista en vivo con el navegador, noviembre: se lee en orden y no se desborda. ⛔ La vista encontró dos rótulos que mentían, que ninguna compuerta vio y se arreglan en el commit siguiente: (1) en los días sin combinación, «Depósitos» e «Importe» sumaban los CANDIDATOS de los cinco días siguientes —los mismos depósitos son candidatos de varios días: noviembre daba **2,233 depósitos y $25.7 M para un mes de 743**—; ahora cada día dice si sus depósitos son del día o candidatos, el importe sólo se suma si son del día (`null` si no), y la columna es la tarjeta que registró el POS; (2) «probó el día de venta de **0** de 743» contaba sólo lo que está por escribir y no los días que la tienda ya tecleó: ahora dice 138, «la tienda ya tecleó 138». Arreglo: 27 de 27 en la vista y el shell, 42 de 42 en la prueba de base (la NEGATIVA: un día sin combinación trae candidatos y su importe en `null`), 3 mutantes más, todos muertos | Claude |
| 2026-12-08 | Edgar: *«encendámoslos y borramos los duplicados que escriban las tiendas»*. Encendidas 00–03 y 05–08 (la 04 no: no rotula su tarjeta). La pasada del arranque escribió **7 cobros** en Kepler, todos vigentes en el ODS con su referencia `SUITE-DT-…` y ninguno tecleado por la tienda: 4 en la 05 (ventas del 28 y 29-nov) y 3 en la 06 (venta del 2-dic, $60,583.55). DDT1 se reemplaza: las tiendas siguen tecleando y la Suite cancelará el duplicado de la tienda (`CB.103.5`). C0 del cancelador: en 180 días las personas cancelaron 666 `U-A-5`; los 666 quedan con total 0 y su `kdue`, y al menos 520 sin su `kdm5` (el ODS no ve los borrados: cota inferior) | Edgar · Claude |
| 2026-12-08 | Edgar: *«sí, sigue»*. `CB.103.5` en código y probado: el cancelador del duplicado de la tienda (qué se cancela, el plan con sus guardas, la escritura con candado y la comprobación del efecto), llamado por la pasada después del vigía y apagado por sucursal. Medido al preparar el ensayo: `kepler_push` **no puede** actualizar la cartera ni borrar la aplicación al corte ni la póliza —el carril se hizo para crear, no para deshacer—, así que el ensayo y el encendido esperan a que Edgar decida esos permisos (`ops/prod/kepler-grants/cb1035_cancelar_duplicado_tienda.sql`). Desde el encendido, el vigía no ha visto ningún cobro doble (0 de 14 vigilados) | Claude |
| 2026-12-09 | Edgar: *«suelta»* y *«si, apruebo»*. `CB.103.5` en prod (`3b847951d`, apagado). Permisos de Kepler aplicados desde `md` en la 01, 03, 05, 06, 07 y 08, cada uno con su comprobación adentro de la transacción; la 02 no responde. Ensayo con `ROLLBACK`: sin permisos, la 01 rechaza en el primer borrado y no deja nada a medias; con ellos, seis de seis verdes —cuatro cobros reales de la tienda se cancelan como Kepler y cada corte recupera su importe exacto; un importe que no cuadra y una pareja de la Suite inexistente se rechazan—, y nada cambia después del `ROLLBACK`. Edgar enciende el cancelador en la 01 y la 07; el vigía ve 5 cobros dobles en la 06 (la tienda tecleó hoy cinco depósitos que la Suite cobró ayer), se ensayan con la verificación real (5 de 5) y Edgar enciende la 06: **la primera pasada los cancela** y el vigía baja a 0. Después, la 03, 05 y 08. Hallazgo: con el doble fuera, la 06 tiene días con saldo sin cobrar repartido distinto entre cortes; sin investigar | Claude |
| 2026-12-09 | Edgar: *«investiga el hueco de la 06»* y *«construye la alerta en el vigía»*. El hueco que quedó tras cancelar los duplicados de la 06 es **efectivo** del 2 y 3 de diciembre que la tienda todavía no teclea: la tarjeta cuadra al centavo con el arqueo, caja por caja. Debajo había otra forma del cobro de más que el vigía no veía: la tienda aplicó su depósito de efectivo al corte completo de dos cajas encima de la tarjeta que la Suite ya les había aplicado. `CB.103.6` la nombra; contra prod, 4 cortes de 604, los cuatro de la 06 | Claude |
| 2026-12-09 | Edgar: *«ponla en la pantalla de cobros de tarjeta»* y *«todo lo que necesite corrección hagámoslo nosotros»*. El corte cobrado de más va en la pantalla, y `CB.103.7` en código y probado: la Suite lo corrige sola cuando sabe a qué caja moverlo (una sola posible, con el mismo cobro), y si no, lo deja a la tienda diciendo por qué. Apagado hasta la migración, los permisos y el ensayo en la 06. |
| 2026-12-09 | Edgar: *«si, aplícalos y ensáyalo»* y *«enciéndelo en todas y empuja»*. `CB.103.7` en prod (`28826f44d`, migración `20261209152412` aplicada). Permisos de Kepler en la 06, ensayo con `ROLLBACK` 4 de 4, y encendido en la 06: la primera pasada corrigió los 4 cortes cobrados de más ($27,843.56) y el ODS lo confirma. Las demás sucursales, apagadas hasta tener sus permisos. |
| 2026-12-09 | Edgar: *«aplícalos en todas y enciéndelo»* y *«aplica los de la 02»*. `CB.103.7` encendido en todas las sucursales con terminal (01–03 y 05–08), con sus permisos de Kepler comprobados; la primera pasada, sana. En la 02 también quedaron los permisos de cancelar (`cb1035`) y su ensayo con `ROLLBACK`, verde; su cancelación sigue apagada. |
| 2026-12-09 | Edgar: *«enciéndelo en la 02»*. La cancelación del duplicado de la tienda (`CB.103.5`) queda encendida también en la 02: corre en 01, 02, 03, 05, 06, 07 y 08. La primera pasada, sana y sin duplicados abiertos. |
| 2026-12-12 | Edgar: *«podemos aplicar ingeniería inversa»* y *«si, firmo, constrúyela»*. Kepler no guarda qué ticket se pagó con tarjeta; el banco sí sigue un calendario: la regla de calendario (§2.2, `CB.102.3`) acierta 98 % contra dos testigos y cubre el 57 % de los depósitos. **DDT5 cambia de (a) a la regla de calendario, apagada en la 06.** Construida con su interruptor por sucursal (nace apagada) y los inhábiles del pronóstico de ingresos. |

---

## 9. Cómo se midió (`CB.101`)

Sólo lectura (`SET default_transaction_read_only = on`), `app.tenant_id` del primer tenant, identidad del clúster
verificada por `system_identifier`. Ventana: `movement_date` del 1 al 30 de noviembre de 2026.

```sql
-- 1) El universo: los depósitos de terminal de la descarga y su documento casado.
WITH m AS (
  SELECT bm.id, bm.movement_date, bm.amount_in imp
    FROM finance.bank_movements bm
   WHERE bm.sync_source = 'banco' AND bm.deleted_at IS NULL AND bm.movement_date BETWEEN '2026-11-01' AND '2026-11-30'
     AND bm.amount_in > 0
     AND (upper(bm.concept) LIKE '%TERMINALES%' OR upper(bm.concept) LIKE 'VENTAS TDC%'
          OR upper(bm.concept) LIKE 'VENTAS DEBITO%' OR upper(bm.concept) LIKE 'VENTAS CREDITO%')),
rm AS (SELECT DISTINCT ON (r.bank_movement_id) r.bank_movement_id, r.kepler_sucursal suc, r.kepler_doc_tipo tipo,
              btrim(r.kepler_doc_folio) folio
         FROM finance.bank_recon_matches r JOIN m ON m.id = r.bank_movement_id
        ORDER BY r.bank_movement_id, r.created_at)
SELECT m.*, rm.suc, rm.tipo, rm.folio FROM m LEFT JOIN rm ON rm.bank_movement_id = m.id;

-- 2) La cabecera del U-A-5 (entra a ix_kdm1_abono_doc):
--    kdm1 h ON h.c2 = 'U' AND h.c3 = 'A' AND btrim(h.sucursal) = suc AND btrim(h.c1) = suc
--             AND h.c4::integer = 5 AND btrim(h.c6) = folio            → c9, c10, c24, c43, c67, c68, c16/c42
-- 3) Sus aplicaciones VIGENTES (entra a ix_kdm5_abono):
--    analytics.kepler_kdm5_vigente k ON k.sucursal = suc AND btrim(k.c1) = suc AND k.c2 = 'U' AND btrim(k.c3) = 'A'
--             AND btrim(k.c4::text) = '5' AND btrim(k.c5::text) = <c5 del cobro> AND btrim(k.c6) = folio
--    → cargo = c8-c9-c10 (D-23-1 = corte de caja POS), folio del corte c11, aplicado c13
-- 4) El corte (entra a ix_kdm1_venta_doc):
--    kdm1 h ON h.c2 = 'U' AND h.c3 = 'D' AND btrim(h.sucursal) = suc AND h.c4::integer = 23 AND h.c5::integer = 1
--             AND btrim(h.c6) = <folio del corte>                      → c9 (día del corte), c68 (captura)
```

⚠️ Dos trampas que costaron una vuelta: `btrim()` sobre las columnas de `kdm1` sin el predicado parcial del índice
(`c2 = 'U' AND c3 = 'A'`) barre la tabla entera (la consulta pasó de minutos a segundos al corregirlo), y una
transacción de sólo lectura no deja crear tablas temporales: todo va en CTE.

### 9.1 Cómo se midieron `CB.101.1`–`CB.101.4` (2026-12-06)

Mismo `pg-prod`, sólo lectura (`default_transaction_read_only = on`, `system_identifier` verificado). Se extrae una vez
a un archivo y se analiza sin volver a la base.

```sql
-- El universo, con la regla del sistema (no un LIKE): toda entrada del banco de noviembre, y en el cliente
-- depositoDeTarjeta() de comisiones-kepler.armador.ts ([CB.62.9]) decide si es depósito de terminal y de qué terminal.
-- La huella de cada U-A-5 casado (los índices, como en §9):
--   kdm1  : fila entera (row_to_json) por (sucursal, folio), c4 = 5, c5 = 1
--   kdue  : btrim(c1) = suc AND c29 IN ('A','C') AND btrim(c4::text) = '5' AND btrim(c5::text) = '1' AND btrim(c6) = folio
--           (entra a kdue_distinct_key_idx)
--   kdm5  : analytics.kepler_kdm5_vigente, como en §9
--   póliza: kdc22610/11/12 con btrim(c15) = 'U' AND btrim(c16) = 'A' AND btrim(c17::text) = '5', cruzado por (sucursal, c19 = folio)
--   CFDI  : kdfe33m1 por (c9, c10, c11) y por (c13 = folio); kdfe33pagm1 por serie (regexp_replace(c2, '^[0-9]+', ''))
-- kdc126 (el control): por sucursal y cuenta mayor (102, 115), Σ de kdc22611 por naturaleza CON y SIN los renglones
-- U-A-5, contra kdc126.c37/c61 (cargo de noviembre) y c73/c85 (abono) — columnasKdc126(11) de libs/platform-core.
-- La regla del corte: todos los U-D-23 de las 8 sucursales (15-oct → 6-dic), toda aplicación vigente que recibieron
-- (cargo c8 = 'D', c9 = 23, c10 = 1) y la cabecera de cada documento que aplicó (para saber su fecha de captura).
-- El arqueo: kepler_ods.kdpv_folio_caja con c5 en la ventana; liga al corte por «Caja k-f» = (c2 = k, c3 = f).
```

Las reglas candidatas se juzgan contra la elección de la tienda **al nivel del día** (el conjunto de días de corte y el
importe por día, a ±1 peso) y **al nivel del corte**, con el saldo de cada corte visto al llegar el depósito (importe
menos lo aplicado por documentos capturados antes del día del banco). Placebo: la misma regla con los cortes de otra
sucursal. ⚠️ Para la fecha sola el placebo no discrimina —cualquier regla que elija «el día anterior» acierta igual
con otra tienda—, y por eso el 60.7 % se lee como calendario, no como información.
