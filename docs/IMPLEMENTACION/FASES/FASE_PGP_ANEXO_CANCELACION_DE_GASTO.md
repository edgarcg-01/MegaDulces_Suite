# PGP · Anexo — Cancelar desde la Suite lo que la Suite escribió en Kepler

> **Pedido de Edgar, 2026-12-01:** *«hagamos un apartado de cancelación de solicitudes/aprobaciones.
> todo lo que sea necesario. desde suite y que se borre en ambos sistemas»*.
> **Disparador:** el vale `0011069` (00 CEDIS, $845.07, ACEROS LA PIEDAD) — *«fue de prueba y ahora
> sí necesita pagarse bien»*.
>
> Frente de **PGP** (ya 🔨). No abre fase: el tablero creció +12 en 90 días y esto es el tramo que le
> falta al ciclo del gasto que PGP ya construyó.
>
> **Segundo disparador, Francisco, 2026-12-22:** *«no estoy pudiendo cancelar estos gastos desde la suite»*.
> Las cancelaciones de solicitud que se pidieron en «Mis gastos» (`[PGP.122.23]`) se detienen en
> «Autorizar» cuando la solicitud ya tiene su gasto `X-A-10`: la Suite dice *«cancela primero el gasto en
> Kepler»*, y ése es justo el hueco de este anexo. Item: **`[PGP.265]`**.

---

## Ficha — `[PGP.265]` (2026-12-22, firmada por Edgar el mismo día)

> Método §A.4. Es **grande**: sin el «sí» de Edgar a esta ficha no se escribe código, y la decisión de
> cada rebanada se firma antes de construirla. Las cifras de dinero no van aquí (el repo es público): van
> en la tarjeta de decisiones que comparte Francisco. **Firmada:** Francisco propuso la recomendación en las 8
> decisiones y Edgar las validó las 8 el 22-dic, sin notas (§4). Lo que sigue es R0 ([`ops/prod/ensayo-cancelar-gasto/`](../../../ops/prod/ensayo-cancelar-gasto/README.md)).

| # | Renglón | |
|---|---|---|
| 1 | **Acto** | Quien autoriza gastos cancela, desde la Suite, un gasto `X-A-10` que la Suite escribió en Kepler. Qué pasa con su solicitud lo decide **D1**. |
| 2 | **Quién** | **Pide:** quien pidió el gasto, en «Mis gastos», en celular o escritorio (ya existe, `[PGP.122.23]`). **Cancela:** quien tiene `FINANCE_EXPENSES_COMPROBAR`, en Aprobación › Solicitudes · cancelaciones, en escritorio (medido el 8-dic: una persona de Tesorería, más plataforma). **Leen el efecto:** Contabilidad (la póliza del gasto), Caja General y Tesorería (el gasto deja de estar por pagar). |
| 3 | **Cuándo** | Ya hay uso real esperando: **4 cancelaciones pedidas y detenidas** por su gasto vivo, la más vieja desde el 10-dic, y **2 más**, también con gasto vivo, se marcaron «no autorizar» el 22-dic. No es un evento con gente a la vez. Sale fuera de la veda de cualquier inventario; la fecha la fija R0. |
| 4 | **Tamaño** | **Grande.** ¿Dos papeles o más? Sí, tres. ¿Escribe dinero? Sí. ¿Cambia un dato que otra pieza lee? Sí: por pagar, Calendario, Expediente y el lazo de G.5. ¿Escribe en Kepler? **Sí → grande.** ¿Evento con gente a la vez? No. |
| 5 | **Datos** | Medido en prod, sólo lectura, el 22-dic: (a) las 4 detenidas tienen su gasto **escrito por la Suite**, vivo (`N`), con el cargo **entero** en la CxP, **sin pago** en Caja General y **sin renglón** en el Calendario; su solicitud está en `F` con saldo 0 (sucursales 00, 07 y 08). (b) La Suite ya escribió **905** gastos `X-A-10` desde el 20-nov; el 1-dic eran 20: con «Generar gasto» (G.14) el hueco creció 45 veces. (c) En 30 días las personas cancelaron **15** `X-A-10` en Kepler: su solicitud quedó cancelada en 10, el gasto se rehízo en 4 y en 1 la solicitud volvió a `A` con saldo. (d) El lazo marcó **10** vales cuyo gasto canceló una persona en Kepler. ⛔ **NO MEDIDO:** qué deshace Kepler al cancelar un `X-A-10` en la póliza D, `kdc126`, `kdcn26`, `kdxg`, el contador y `kdm6`. Sólo se mide en el Kepler **vivo**, porque el ODS no ve los `DELETE` (GOTCHAS §22): es R0. Testigo: el documento en el Kepler vivo, leído después, y la CxP del acreedor en cero. |
| 6 | **Heredado** | Ver la tabla «Lo que toca» abajo: la F3 de la solicitud, `[PGP.122.23]`, el escritor del gasto, el lazo de G.5, «Generar gasto», el pago (Caja General, transferencia y anticipo) y la regla de Kepler que revive la solicitud. |
| 7 | **Decisiones** | **D1–D7**, en §4. Lo que esto **no** resuelve: cancelar el pago (`X-D-26`) y cancelar un gasto capturado a mano. Los dos siguen en Kepler. |
| 8 | **Rebanadas** | **R0 · C0:** medir en el Kepler vivo una cancelación hecha a mano → tabla «qué toca / qué deja». Sin R0 no se escribe código (D6). **R1:** «Autorizar» cancela el gasto y su solicitud en una sola transacción, desde una cancelación pedida; la usa primero quien autoriza, con una de las detenidas reales como canario (D5). **R2:** cancelar sólo el gasto para rehacerlo, desde el vale, verificando que la solicitud quede en `A` con saldo; la usa primero Finanzas. |
| 9 | **Pruebas** | Ver «Escenarios» abajo. C1 con mutantes; C2 contra base real en el CI con el rol de la app; ensayo con `ROLLBACK` en las 9. No hay copia de la Suite para un simulacro con gente (`[MET.PRECEDENTE.20]`): lo reemplaza el canario con un documento verdadero (GOTCHAS §94), aprobado por Edgar. |

### Lo que toca (renglón 6)

| Pieza | Qué hace hoy | Qué cambia o qué cuida |
|---|---|---|
| F3, `[PGP.122.6]` y `[PGP.122.8]` (`solicitud-kepler.cancelacion.ts`) | Cancela la `X-A-15` y borra sus renglones; **se niega con gasto vivo** (DS40) | Se reusa tal cual, **después** de cancelar el gasto y **en la misma transacción** |
| `[PGP.122.23]` + DS76 (`cancelacion-solicitud.contract.ts` y `.service.ts`) | Pedir y autorizar; el plan `gasto_vivo` sólo explica y deja la petición pendiente | `gasto_vivo` pasa a ser una acción, si el gasto cumple D3 y D4 |
| Escritor del gasto, G.7 (`kepler-gasto-sink.adapter.ts`) | Las 9 escrituras del `X-A-10` en una transacción | Lo que se deshace sale de esas 9 y de R0, no de suponer |
| Lazo de G.5 (`comprobacion-gasto.service.ts`, cada 5 min) | Cuando el ODS ve el gasto en `C`, marca `cancelled` y suelta folio y póliza | La Suite escribe ese mismo estado al cancelar; el lazo no debe pisarlo ni contarlo dos veces |
| «Generar gasto» (G.14) y «Generar otra vez» (G-AUD.14) | Se ofrecen cuando el vale espera su gasto | Con la solicitud cancelada, **no** se ofrecen; con «sólo el gasto» (R2), sí |
| El pago: Caja General (`finance.cash_ledger`, CG.145), transferencia `X-D-26` (`kdm5`, GX.75) y anticipos (PGP.185–189) | Cada uno dice si el dinero salió | Un gasto con cualquiera de ellos **no se cancela** (D4) |
| Kepler (GOTCHAS §94.2) | Al cancelar el gasto **revive la solicitud**: la regresa a `A` con su saldo | Cancelar sólo el gasto deja dinero autorizado vivo: es D1 |
| Interruptor por sucursal (`commercial.kepler_push_switch`, tipo nuevo) y `GRANT` en Kepler (`ops/prod/kepler-grants/`) | No existen para este carril | Los aplica Edgar; sin ellos el carril dice «apagado» |
| La F3 por dentro (`kepler-solicitud-gasto-sink.adapter.ts`, `cancelar`) | Abre **su propia conexión** con su `BEGIN`/`COMMIT` y `lock_timeout` de 5 s | No se puede encadenar tal cual: R1 necesita su parte transaccional sobre **la misma conexión**, con un solo `BEGIN`/`COMMIT` del lado de R1 |
| Las otras puertas que usan `ejecutar()` | Además de «Autorizar»: cancelar desde Aprobación (DS76), y la F3 por vale y por folio | Se decide cuáles ganan «cancelar el gasto» (recomendación: sólo «Autorizar» en R1); las demás siguen negándose con gasto vivo |
| Calendario de pagos y anticipos pedidos (PGP.186, `anticipo-gasto.contract.ts`) | Pueden tener dinero **reservado** sobre el gasto aunque su cargo siga entero y no haya `X-D-26`. Los anticipos de gasto **no están en prod** (su tabla no existe, medido el 22-dic) | Cuentan como pago para D4; el candado de anticipos se escribe para cuando lleguen |
| Pago directo de caja chica, `[PGP.254]` (`pago-de-gasto.service.ts`), y el escritor del Calendario | Escriben el `X-D-26` y bajan el saldo del cargo con un `UPDATE` condicionado | Carrera con la cancelación: R1 vuelve a leer y bloquea el cargo **dentro** de su transacción en Kepler |
| Otros escritores de `X-A-10` (compras con tarjeta, comisiones bancarias) | Usan el mismo escritor | Fuera de alcance: `[PGP.265]` cubre sólo el gasto del vale de PGP.123 |

### Escenarios (renglón 9) — cada uno con su respuesta

| Escenario | Respuesta |
|---|---|
| El día normal: gasto de la Suite, sin pago, del mes en curso | Cancela el gasto y la solicitud; el vale queda cancelado con motivo y autor |
| El gasto ya tiene pago: cargo con abono, Caja General, transferencia o anticipo | **Frena** y dice cuál |
| Dos personas autorizan a la vez | **Frena** a la segunda: una gana y la otra ve el resultado |
| Doble clic, o se repite la llamada | **No repite**: la segunda encuentra el gasto ya cancelado |
| Kepler se cae a la mitad | Nada queda (una transacción); si el `COMMIT` no contestó, queda «en duda» y **se averigua antes de reintentar** |
| Una persona ya lo canceló a mano y el ODS va atrasado | **Corrige**: cierra en la Suite sin escribir en Kepler |
| La sucursal rehízo otro gasto sobre la misma solicitud | **Frena**: ese gasto no lo escribió esta petición |
| El gasto es de un mes anterior | **Frena** (D3) |
| El gasto lo capturó una persona | **No cubre** (D3): se cancela en Kepler |
| Autorizar y «no autorizar» la misma petición a la vez | **Frena**: una sola decisión, y coincide con lo que quedó en Kepler |
| «Autorizar» y cancelar desde Aprobación a la vez | **Frena**: una sola operación sobre el gasto |
| Cancelar mientras alguien lo paga (caja chica o Calendario) | **Frena**: sólo una de las dos prospera |
| Pago programado o anticipo pedido, todavía sin ejecutar | **Frena** (D4) |
| El `COMMIT` no contesta | Queda «en duda»; se lee el Kepler vivo y **no se repite** la reversión |
| Kepler confirmó y falla el cierre en la Suite | **Corrige**: completa el cierre con el motivo, el autor y la foto originales |
| El cron ve las cancelaciones antes del cierre | Mismo resultado, sin perder la identidad del gasto ni contarlo dos veces |
| R2, y alguien presiona «Generar otra vez» con el ODS atrasado | **Frena**: no vuelve a ligar el gasto cancelado |
| Se reintenta una cancelación vieja después de rehacer el gasto | **Frena**: el gasto nuevo queda intacto |

### Lo que dijo la crítica independiente (Codex, sólo lectura, 2026-12-22)

Mantener R0 y no dar por cerrado el diseño de R1. Cancelar primero el gasto y después la solicitud, en una
sola transacción de Kepler, es correcto; faltan tres requisitos de C2, que entran a la ficha:

1. **Reclamar la operación antes de hablar con Kepler**, de forma exclusiva y guardada, sobre el vale y el
   gasto, en todas las puertas que puedan cancelar.
2. **Guardar el intento y la identidad del gasto antes de escribir** (folio, póliza, fecha, solicitud), fuera
   de los campos que el lazo limpia, y **reconciliar contra el Kepler vivo antes de reintentar**. El ensayo con
   `ROLLBACK` no prueba qué pasa cuando el `COMMIT` no contesta.
3. **Volver a leer y bloquear el cargo dentro de la transacción de Kepler**, con condiciones sobre su saldo y
   las filas esperadas, porque los escritores de pagos corren a la vez.

Verificado en el código por Claude antes de anotarlo: la F3 abre su propia conexión; `decidir()` lee, ejecuta
y cierra la petición en pasos separados; el `catch` de la F3 cubre también el `COMMIT`; y el armador del gasto
exige el saldo de la solicitud **igual a su total** (por eso cambió D1). Los dos primeros ya afectan a la
cancelación de solicitudes de hoy: un `COMMIT` sin respuesta se reporta como «no la canceló», y una decisión
cruzada puede dejar la solicitud cancelada en Kepler con la petición marcada «no autorizada». Se corrigen en
la C2 de R1.

**R0 mide también** (además de las tablas): los importes y claves exactas de los acumulados que cambian; el
estado, saldo, total y renglones de la solicitud revivida; qué pasa con el cargo y sus aplicaciones; si la
póliza se borra y qué número toma la siguiente; y qué identificadores del gasto sobreviven a la cancelación.

## 1. ⛔ La premisa a corregir antes de empezar: en Kepler cancelar NO es borrar

El pedido dice «que se borre en ambos sistemas». Medido en el ODS (9 sucursales, 180 días, **339
X-A-10 cancelados**), Kepler **no borra el documento**: lo deja en su lugar, marcado y en ceros.

| Qué | Qué le hace Kepler al cancelar | Medido |
|---|---|---|
| Cabecera `kdm1` | `c43` → `C`, y **total, saldo e IVA a 0** | **339 de 339** en los tres campos |
| Renglones `kdm6` | los **BORRA** (el ODS no ve el DELETE: GOTCHAS §22) | en el Kepler vivo de la 05, 20 de 20 gastos cancelados sin renglones |
| Cargo en la CxP `kdxe` | **queda la fila**, con importe y saldo en **0** | 336 de 340 |
| Folio | **no se recicla ni se reusa**: el documento cancelado sigue visible | 339 visibles |

**Entonces el apartado debe decir «cancelado», no «borrado», y dejar rastro en los dos lados.** En
la Suite tampoco conviene un DELETE: el vale es el expediente (comprobante, firma, historial, el
CFDI ligado). Borrarlo deja a Kepler con su documento y a la empresa sin la evidencia de por qué se
canceló. **Propuesta: el vale pasa a `cancelado` con su motivo y su autor, y se puede volver a
generar; nada se borra de la base.**

## 2. Lo que YA existe (no se construye de nuevo)

| Pieza | Qué cubre | Dónde |
|---|---|---|
| Cancelación de la **solicitud** (`X-A-15`) | F3/`[PGP.122.6]`, con su sentencia pura y el `DELETE` de `kdm6` (`[PGP.122.8]`, empujado como `054b5616c`) | `solicitud-kepler.cancelacion.ts` |
| Escritura del **gasto** (`X-A-10`) | las 9 escrituras, en una transacción | `kepler-gasto-sink.adapter.ts` |
| «Generar otra vez» | regenerar un gasto **cancelado**, con confirmación | G-AUD.14 |
| El paso **Pago** | dice si el dinero salió (`kdxe.c20`) | G-PAG.1 |

⛔ **El hueco exacto:** la cancelación de la solicitud se **niega** cuando hay un gasto `X-A-10`
vivo —dice textualmente *«ése se cancela en Kepler, como hoy»*— y cuando la solicitud está en `F`.
El vale `0011069` está en los dos casos a la vez. **Lo que falta es cancelar el GASTO.**

## 3. C0 — lo medido hoy (ODS, sólo lectura, 2026-12-01)

1. **Cancelar un gasto es práctica corriente:** 339 en 180 días (≈ 1.9 por día hábil), en las 9
   sucursales; **273 son de la 00**, y ahí lo hicieron 9 personas distintas.
2. ⚠️ **La solicitud NO vuelve sola a «autorizada».** De los 339 gastos cancelados, su `X-A-15`
   quedó en **`F` 182 veces (54 %)**, `C` 101, `A` 56 y `N` 1. No es una regla de Kepler: son tres
   prácticas distintas de las personas. **Esto decide si el vale se puede regenerar o no** (el
   candado G.5 pide `A`), y es la decisión **D1**.
3. El cargo del gasto cancelado **queda en la CxP con importe y saldo en 0** (336 de 340).
   ⛔ **Las 4 excepciones son deuda fantasma, no ruido.** Los cuatro tienen el cargo **abierto por su
   importe completo y CERO pagos aplicados**: el documento está cancelado y el acreedor sigue
   apareciendo con el dinero a deber. Suman **$632.63 con impuestos**:

   | Sucursal | Gasto | Acreedor | Cargo abierto | Pagos aplicados | Origen |
   |---|---|---|---:|---:|---|
   | 03 | `0000079` | GNFC002 | $340.00 | 0 | `0EZP` |
   | 00 | `0008186` | GB004 | $218.54 | 0 | `0FINSC` |
   | 00 | `0008078` | GB004 | $66.04 | 0 | `0FINSC` |
   | 00 | `0008129` | GB004 | $8.05 | 0 | `0FINSC` |

   Los cuatro los canceló una persona, no la Suite. **Consecuencia para el motor: dejar el cargo en
   cero no se asume, se VERIFICA** — es una `esperadas` de C1, no un efecto colateral esperado.
4. ⚠️ **Cancelar un gasto YA pagado pasa:** **13 de 339** (3.8 %) tienen aplicaciones de pago en
   `kdxf` por **$38,344.55 con impuestos**. Es una **cota superior** (el ODS no ve los DELETE de
   Kepler: GOTCHAS §22), pero basta para que el candado de negocio no sea hipotético.
5. **Cancelar es, la mayoría de las veces, para REHACER:** **192 de 339 (57 %)** terminaron con otro
   gasto vivo sobre la misma solicitud. Por eso «dejar la solicitud lista para rehacerlo» es el
   camino principal, no el excepcional.
6. **Ningún gasto escrito por la Suite se ha cancelado jamás** (0 de 339): el de Edgar sería el
   primero. Hoy la Suite tiene **20 vales** con gasto escrito, todos `seen_in_ods`.
7. **Controles del instrumento** (si dieran cero, la medición estaría rota): de los **7,082** gastos
   vivos, **6,386** tienen aplicaciones en `kdxf`; de los **7,095**, **778** tienen su cargo abierto.
   Las dos lecturas miden.
8. **El mapa de `kdxf`, medido** (no hay columna de naturaleza): `c4/c5/c6` = el documento que
   **paga**; `c7/c8/c9` = el documento **pagado** (`c7=10` es el `X-A-10`); `c2` = acreedor;
   `c10` = importe aplicado. Filtrar `c7='A'` es un error de tipo: `c7` es numérico.
9. **MEDIDO en el Kepler vivo el 2026-12-22 (R0), con el gasto `0010428` de la 00:** la póliza D **no se borra**, queda en ceros
   con su número, el texto `BAJA - …` y sin el folio del gasto; se restan `kdc126` (también la cuenta padre), `kdcn26` y
   `kdxg`; el cargo queda en cero y el contador no se mueve. Columna por columna:
   [`ops/prod/ensayo-cancelar-gasto/`](../../../ops/prod/ensayo-cancelar-gasto/README.md#qué-deshace-kepler-2026-12-22).
   ⛔ **Sigue sin medir** el estado, el saldo y los renglones de la solicitud revivida: se canceló desde la Suite antes de la
   foto. R1 debe leerlos dentro de su transacción; **R2 no se construye** sin medirlos con otra cancelación real.
   ⚠️ **D5 se queda sin canario:** las 4 detenidas ya se cancelaron a mano, así que R1 estrena con la próxima petición real.
   Lo que decía este punto antes de R0: si al cancelar el gasto Kepler deshace la
   **póliza D** (`kdc2AAMM`), los acumulados (`kdc126`, `kdcn26`), el cargo del acreedor (`kdxg`) y
   el contador (`KFXA1001.NN`). El ODS no puede contestarlo: no ve los DELETE. **Sin esta medición
   no se escribe una línea del motor** — es el primer trabajo del frente.
10. **Lo que R0 dejó ver en el ODS (2026-12-23, sólo lectura), y una columna que la Suite nunca sumó:**
    - La póliza dada de baja **se ve en el ODS**: Kepler la reescribe, no la borra. En las 9 sucursales, todas las bajas
      de diciembre siguen la misma forma, sea cual sea el documento:
      `c6 = 'BAJA - ' || c2 || c3 || lpad(c4, 2) || lpad(c5, 3) || '-' || folio` (el gasto: `BAJA - XA10001-<folio>`).
      Todos sus renglones llevan `c5` y `c9` en 0 y `c19` vacío, y conservan `c15`–`c17` (siguen diciendo `X-A-10`).
      La de `0010428` es la D que escribió la Suite, con sus 2 renglones.
    - En la cabecera del gasto, Kepler pone además la fecha en `c68`, junto a `c67` (su usuario) y `c69` (`HH:MM`):
      igual que la F3 en la solicitud.
    - ⛔ **En `kdxg`, `c11`–`c22` son los «cargos sin IVA del mes», y la Suite nunca los sumó.** Kepler los sube cuando
      una persona captura el gasto. En los acreedores-mes de 2026 cuyo único movimiento fueron gastos capturados a mano,
      la columna del mes es el total menos el IVA (`kdxe.c11 − c13`) en **281 de 283**. En los que sólo tienen gastos de
      la Suite, está en cero en **61 de 62**. Los pagos no la tocan: sólo suben los abonos `c35`–`c46` (446 de 447).
    - Por eso, al cancelar a mano un gasto de la Suite, Kepler resta lo que nunca se sumó. Los 7 acreedores con un gasto de
      la Suite cancelado en diciembre (8 gastos) quedaron con la columna en **negativo: 7 de 7**, el de `0010428` incluido.
      Otros 12 acreedores están en negativo sin ningún gasto cancelado en diciembre: es otra causa, fuera de esta ficha.
    - **901** gastos vivos de la Suite, de noviembre y diciembre, no sumaron su cifra. No toca la deuda ni la cuenta por
      pagar: es una estadística de Kepler. **No está medido qué reporte la lee.** Hallazgo `AUD-DAT.48`; decide D8.

## 4. Las decisiones (2026-12-22; D8 y D8b, 2026-12-23)

> Primero propone Francisco, dueño del trabajo; después Edgar valida, negocia o impone. Las contesta cada uno
> en la tarjeta de decisiones (privada, la comparte Francisco), y aquí se anota el resultado. Reemplazan a las
> del 1-dic: la D1 y la D1-b se juntan; la D3 ya se cumple (`[PGP.122.23]` deja el vale cancelado con motivo y
> autor, nunca lo borra); la D4 pasa al renglón 7 de la ficha; y la D5 decía «canario con un vale de $1», que
> GOTCHAS §94 prohíbe.

| # | Decisión | Lo medido | Recomendación | Francisco | Edgar |
|---|---|---|---|---|---|
| **F** | ¿Arranca con esta ficha? | Es grande y escribe en Kepler | **Sí**: R0 primero; sin R0 no se escribe código | Propone la recomendación (22-dic) | Valida (22-dic) |
| **D1** | Al cancelar el gasto, ¿qué pasa con su solicitud? | En 30 días, de 15 gastos cancelados a mano, la solicitud quedó cancelada en 10 y se rehízo el gasto en 4. Kepler **revive** la solicitud al cancelar su gasto (GOTCHAS §94.2) | **Que elija quien cancela**: «Cancelar el gasto y la solicitud» (R1, lo que piden las detenidas) o «Cancelar el gasto para rehacerlo» (R2). «Para rehacerlo» exige solicitud en `A`, **saldo igual a su total** y ningún otro gasto vivo, verificado antes del `COMMIT` (el escritor del gasto no acepta un saldo parcial); si no, se dice | Propone la recomendación (22-dic) | Valida (22-dic) |
| **D2** | ¿Quién cancela? | Las cancelaciones pedidas ya las autoriza quien tiene `FINANCE_EXPENSES_COMPROBAR` | Ese mismo permiso, **nunca el propio gasto**, sin clave nueva | Propone la recomendación (22-dic) | Valida (22-dic) |
| **D3** | ¿Qué gastos entran? | 905 escritos por la Suite contra 12 capturados a mano que el lazo ligó | **Sólo los que escribió la Suite** (folio y póliza en el vale) y **del mes en curso**. Los capturados a mano y los de un mes anterior siguen en Kepler hasta que R0 diga qué hace Kepler con una póliza de otro mes | Propone la recomendación (22-dic) | Valida (22-dic) |
| **D4** | ¿Y si ya se pagó? | El 1-dic: 13 de 339 cancelados a mano ya tenían pago aplicado. Hoy, las 4 detenidas: cargo entero, sin pago en Caja General y sin renglón en el Calendario (control: 268 gastos sí lo tienen en 30 días); los anticipos de gasto todavía no están en prod | **No se cancela**: si el cargo tiene abono, si Caja General lo pagó, si una transferencia lo aplica, si el Calendario tiene un pago programado o reservado sobre él, o si tiene anticipo pedido, la Suite dice cuál y no escribe. El pago (`X-D-26`) no entra | Propone la recomendación (22-dic) | Valida (22-dic) |
| **D5** | ¿Con qué se prueba antes de encender? | GOTCHAS §94: una prueba en el Kepler vivo es un documento real | Ensayo con `ROLLBACK` en las 9 y **canario con una cancelación real pedida**, avisando a quien la pidió; al principio, una por día y por sucursal | Propone la recomendación (22-dic) | Valida (22-dic) |
| **D6** | ¿Quién mide R0, y cuándo? | Sólo se mide en el Kepler vivo, desde `md`; desde la PC de Francisco no hay llave | **Edgar**, esta semana, con la próxima cancelación hecha a mano: la `X-A-10` `0010428` de la 00, que Francisco va a cancelar de todos modos | Propone la recomendación (22-dic) | Valida (22-dic) |
| **D7** | ¿Qué se hace hoy con las detenidas? | 4, la más vieja de hace 12 días; ninguna pagada | **Cancelarlas a mano ya** (§6), una de ellas con Edgar midiendo (D6). No esperan a R1 | Propone la recomendación (22-dic) | Valida (22-dic) |
| **D8** | R0 (§3, punto 10): ¿qué hacen el escritor del gasto y R1 con los «cargos sin IVA del mes» del acreedor (`kdxg` `c11`–`c22`)? | Kepler los suma al capturar (281 de 283); la Suite nunca (61 de 62 en cero; 901 gastos vivos). Cancelar a mano un gasto de la Suite deja la columna en negativo (7 de 7) | **Arreglar el escritor del gasto** para que la sume como Kepler y guarde en el vale que la sumó; **R1 deshace exactamente lo que escribió la Suite**: la resta sólo si ese gasto la sumó. El arreglo sale antes de encender R1, con su ensayo `ROLLBACK` | Propone la recomendación (23-dic) | Valida (23-dic) |
| **D8b** | ¿Y lo que ya quedó mal en esa columna? | 901 gastos vivos sin su cifra; 7 acreedores en negativo por esta causa | **No corregir todavía.** Francisco pregunta a Contabilidad si algún reporte de Kepler la usa; si la usan, va en una ficha aparte | Propone la recomendación (23-dic) | Valida (23-dic) |

### Las decisiones del 1-dic, para el registro

| # | Decisión | Lo medido | Recomendación |
|---|---|---|---|
| **D1** | Al cancelar el gasto, ¿qué pasa con su solicitud? | 182 quedan en `F`, 101 en `C`, 56 vuelven a `A`; y **57 % se rehicieron** | **Que la elija quien cancela, con dos botones**: «Cancelar el gasto y dejar la solicitud lista para rehacerlo» o «Cancelar los dos». Sin elección, el vale queda irregenerable en el 54 % de los casos |
| **D1-b** | ⛔ ¿Qué es «lista para rehacerlo»? | volver a `A` **no alcanza**: de las 56 que volvieron, **8 tienen el saldo en 0** (regenerar daría un gasto en ceros); y 22 de las 182 en `F` todavía tienen saldo vivo | La condición es **estado `A` Y saldo > 0**, las dos. El motor restituye el saldo o declara que no pudo; **nunca deja la solicitud en `A` con saldo 0** |
| **D2** | ¿Quién puede cancelar? | la cancelación en Kepler la hacen 9 personas distintas sólo en la 00 | El permiso que ya firma (`FINANCE_EXPENSES_COMPROBAR`, hoy 1 persona en Tesorería), **no una clave nueva** (regla 20) |
| **D3** | ¿Se borra el vale en la Suite? | el vale guarda comprobante, CFDI, firma e historial | **No**: pasa a `cancelado` con motivo y autor. Borrar pierde la evidencia y Kepler conserva su documento igual |
| **D4** | ¿Hasta dónde llega el apartado? | el ciclo es solicitud → gasto → **pago** | Fase 1: **gasto** (el hueco). Fase 2: solicitud (ya existe, falta encenderla). ⛔ El **pago** (`X-D-26`) NO entra todavía: cancelar un pago mueve dinero en bancos y pide el cuadre de los tres libros (GOTCHAS §95) |
| **D5** | ¿Con qué se prueba antes de encender? | el canario de CB.62.4 destapó 5 defectos de frontera, 4 disfrazados de motivo legítimo | Ensayo con `ROLLBACK` en las 9 + **canario en la 05** con un vale de $1, y el tope por sucursal como en el resto de PGP |

## 5. Las capas de R1 (método §1, C0→C4)

| Capa | Trabajo | Cierra cuando |
|---|---|---|
| **C0** | Medir en el **Kepler vivo** qué deshace una cancelación de `X-A-10`: póliza, `kdc126`, `kdcn26`, `kdxg`, contador y los renglones. Con los contadores de `pg_stat_user_tables`, como en `[PGP.122.8]` | hay una tabla «qué toca / qué deja» verificada en un documento real, no deducida |
| **C1** | Motor puro `gasto-kepler.cancelacion.ts`, hermano del de la solicitud: regla + sentencias con `esperadas`, fail-closed (no cancela lo que no lleva su marca, ni lo ya pagado) | pruebas con sus mutantes en rojo |
| **C2** | Adaptador contra Kepler en UNA transacción, endpoint con D2, bitácora, bandera + interruptor por sucursal | ensayo `ROLLBACK` verde en las 9 |
| **C3** | El apartado en la pantalla: cancelar con motivo, confirmación, y qué queda (los dos botones de D1) | `diseno` + `check:pantalla` sin fallas nuevas |
| **C4** | Canario con una cancelación real pedida (D5), mirada en el Kepler vivo y en la Suite con la cuenta de quien autoriza | «Miré:» el gasto y la solicitud en `C`, la CxP del acreedor en cero y el vale cancelado |

⛔ **Dos candados de negocio, en C1** — los dos salen de lo medido arriba, no de la prudencia:

1. **No se cancela un gasto cuyo cargo ya tiene pagos aplicados** (`kdxe.c20 < c11`): ahí el dinero
   ya salió y deshacerlo descuadra la CxP. Pasa: **13 de 339**, $38,344.55. Se mide con la misma
   lectura de G-PAG.1.
2. **El cargo en cero se VERIFICA, no se asume.** Cuatro cancelaciones dejaron $632.63 vivos en la
   CxP de dos acreedores. La sentencia que cancela lleva su `esperadas` sobre `kdxe`, y si el cargo
   no quedó en cero, **la transacción entera se deshace y el vale lo dice**.

### El plan de R1 (2026-12-23, con R0 medido)

> Lo que se deshace sale de las 9 escrituras de G.7 y de R0 (§3, puntos 9 y 10), no de suponer. Lo que se resta se
> calcula de **la póliza leída en Kepler**, no de un plan guardado: es lo mismo que deshace Kepler cuando cancela una
> persona. El contador (`sqliov`) no se toca. Edgar validó D8 y D8b el 2026-12-23.

**En Kepler, en una sola transacción y en una sola conexión.** Primero se leen con `FOR UPDATE`: el gasto, su cargo, su
solicitud, los renglones de la póliza y la fila del acreedor. También se cuentan los renglones de `kdm6` y se leen
`kdxf` y `kdc3`. Después, en este orden:

| # | Tabla | Qué escribe | Candado en el `WHERE` | Filas |
|---|---|---|---|---|
| 1 | `kdm1`, el gasto | `c43 = 'C'`, `c16 = 0`, `c42 = 0`, `c67`/`c68`/`c69` | en `N`, la solicitud del vale en `c39`, el total y el saldo leídos | 1 |
| 2 | `kdm6` | borra los renglones del gasto | — | las leídas |
| 3 | `kdxe`, el cargo | `c11`, `c17` y `c20` en 0 | los tres iguales al total, o sea sin abonos; sin aplicaciones en `kdxf` | 1 |
| 4 | Póliza D | `c5 = 0`, `c9 = 0`, `c6 = 'BAJA - XA10001-<folio>'`, `c19 = ''` | el tipo, el número y el documento (`c15`–`c19`) del vale | los renglones leídos |
| 5 | `kdc126` | resta lo que la póliza leída sumó (cuenta y mayor, los dos juegos del mes) | la columna alcanza: `>=` lo que se resta | 1 por cuenta |
| 6 | `kdcn26` | resta `c7` en las celdas que movió la póliza leída (con las del concepto vacío) | la celda es una sola | 1 por celda |
| 7 | `kdxg` | resta el total de los cargos del mes (`c46 + mes`); y de `c10 + mes`, sólo si el gasto lo sumó (D8) | la fila propia es una sola y la columna alcanza | 1 |
| 8 | `kdm1`, la solicitud | la revive como Kepler (GOTCHAS §94.2): de `F` a `A` con su saldo, lo inverso de G.7 | en `F`, saldo 0 y el mismo total que el gasto | 1 |
| 9 | La F3, tal cual | cancela la solicitud y borra sus renglones | los suyos | 1 y las leídas |

**Por capa:**

- **C0** ✅ R0 (22-dic, Edgar) y su complemento en el ODS (23-dic): §3, puntos 9 y 10.
- **C1** ✅ (2026-12-23: 38 pruebas en verde; los 12 mutantes de abajo, en rojo) — `libs/finance/src/lib/expense-proofs/comprobacion-kepler/gasto-kepler.cancelacion.ts` y su spec, hermano de
  `solicitud-kepler.cancelacion.ts`:
  - `decidirCancelacionGasto`, que niega por defecto. Exige:
    - un solo gasto, vivo, del vale y escrito por la Suite, del mes en curso (D3);
    - sin pago de ninguna clase (D4);
    - una póliza que cuadra y es la del vale;
    - la solicitud en `F` con saldo 0 y sin otro gasto vivo;
    - que quien autoriza no sea el dueño del vale (D2).
  - `sentenciasCancelacionGasto` arma la tabla de arriba, cada sentencia con sus `esperadas`.
  - Mutantes que deben quedar en rojo: quitar cualquier candado de D3 o D4, el `>=` de los acumulados, o invertir el
    orden de 8 y 9.
- **C2** — en dos PRs: **C2a**, el lado de Kepler (🧪 2026-12-23: la prueba contra Postgres real en verde, 51 casos, y 5 mutantes
  en rojo), y **C2b**, el lado de la Suite (🧪 2026-12-23: 62 casos contra Postgres real, abajo).
  - Partir la F3 (`kepler-solicitud-gasto-sink.adapter.ts`) para que su parte transaccional corra en una conexión dada.
    **C2a: no hizo falta.** La regla y las sentencias de la F3 ya son puras (`solicitud-kepler.cancelacion.ts`) y el
    adaptador nuevo las corre en su propia conexión, en la misma transacción que el gasto.
  - El adaptador nuevo del gasto, con su ensayo `ROLLBACK` en las 9. **C2a:** `kepler-gasto-cancelacion.adapter.ts` y su
    revisión (`kepler-gasto-cancelacion.revision.ts`). Pregunta los permisos antes de tomar una fila; lee el Kepler vivo en
    cada llamada, así que volver a llamarlo no repite (`ya_estaba`), y si el gasto ya estaba cancelado a mano cancela sólo la
    solicitud revivida (`solo_solicitud`), salvo que la sucursal lo haya rehecho. El ensayo se empaqueta para `md`:
    `ops/prod/ensayo-cancelar-gasto/`, README «R1». **Falta correrlo en las 9.**
  - En el servicio de `[PGP.122.23]`, el plan `gasto_vivo` pasa a ser una acción, en cuatro pasos:
    1. **Reclamo** atómico de la petición, de `pending_approval` a `approved`. El `CHECK` de
       `finance.proposed_actions` ya admite ese estado: no hace falta migración. Cierra también la carrera entre
       «Autorizar» y «no autorizar».
    2. **El intento y la identidad del gasto** (folio, póliza, tabla, fecha y solicitud) se guardan en el `payload` de la
       petición, que el lazo de G.5 no limpia.
    3. **En duda:** si el `COMMIT` no contesta, se lee el Kepler vivo antes de cualquier reintento. Lo mismo se corrige en
       la F3 de hoy, que en ese caso dice «no la canceló».
    4. **El cierre en la Suite** (el vale, la petición y `kepler_expense_status = 'cancelled'`) es igual al del lazo, para
       que el lazo no lo cuente dos veces.
  - Interruptor: la variable `KEPLER_GASTO_CANCELACION` y el renglón `cancelacion_gasto` de
    `commercial.kepler_push_switch`, por sucursal.
  - Permisos nuevos (`ops/prod/kepler-grants/pgp265_cancelar_gasto.sql`): `UPDATE (c11, c17)` en `kdxe` y
    `UPDATE (c5, c6, c9, c19)` en las pólizas del año. Lo demás ya existe (`pq110`, `pgp123`, `pgp1228`, `pgp106`).
    **C2a:** las pólizas del mes en curso y del siguiente, no del año: así lo hace `pgp123`, y se vuelve a correr cada mes.
    El archivo repite lo que ya dan los otros, para que un servidor quede listo con uno solo.
  - Prueba contra Postgres real en el CI, con el rol de la app. **C2a, el lado de Kepler:**
    `database/tests/test-newdb-kepler-gasto-cancelacion.js`, con un rol que sólo tiene `pgp265`. **El servicio va en C2b.**
  - **C2b, el lado de la Suite** (🧪 2026-12-23). Lo puro en `cancelacion-con-gasto.ts`; el servicio,
    `cancelacion-solicitud.service.ts`:
    - «Autorizar» **reclama** la petición en todos los planes, no sólo en el del gasto: pasa a `approved` con la petición y
      el vale tomados, y guarda en el `payload` el gasto y el intento, con un `id` que sólo su dueño usa para cerrar o soltar.
    - **Antes de reclamar**, frena y lo dice, en este orden: que el servidor tenga el adaptador y su bandera, la conexión de
      la sucursal, el interruptor `cancelacion_gasto` de la sucursal, D4 en la Suite (Caja General, el Calendario y los
      anticipos) y el tope del día, con un candado por sucursal. La petición sigue pendiente y Kepler no se toca.
    - **En duda** se queda `approved` y a la vista; volver a autorizarla lee Kepler y no repite. Sólo vuelve a «por
      decidir» si Kepler leyó el gasto vivo y dijo que no; si no contestó o está apagado, sigue en duda y con la foto.
    - Si **Kepler quedó y el cierre en la Suite falló**, queda «falta el cierre», con lo que hizo Kepler y su foto; el
      reintento cierra con eso.
    - Si **el lazo ya vio en el ODS el gasto y la solicitud cancelados**, el reintento cierra sin hablar con Kepler, aunque el
      interruptor esté apagado: es la salida de una petición en duda.
    - Una petición autorizada no la cierra «No autorizar» (Kepler pudo haberla cancelado), ni la pide otra vez la dueña, ni
      la cancela quien autoriza desde el vale (DS76).
    - La F3 de hoy dice «en duda» (`CancelacionEnDudaException`) cuando el `COMMIT` no contesta, en vez de «no la canceló».
    - La migración `20261223170937_pgp265_interruptor_cancelacion_gasto` agrega el tipo al `CHECK` y siembra los 9
      renglones **apagados**, con tope 1. No crea objetos: el vigía la ve `NO_MEDIDO` y se aplica en cuanto entre a `main`.
    - Pruebas: `cancelacion-con-gasto.spec.ts` (31; 3 mutantes en rojo), `cancelacion-con-gasto.modulo.spec.ts` (el módulo le
      da el adaptador al servicio; su mutante en rojo), `database/tests/test-newdb-cancelacion-gasto-suite.js` (62 casos;
      3 mutantes del servicio en rojo) y la de `[PGP.122.23]`, sin cambios, en verde (76).
      **En el CI no pasaba de la sección 2** (visto el 2026-12-23): daba por existente la tabla de los anticipos de gasto
      (`[PGP.186]`), que no está en `main` ni en prod. Corregida: sin esa tabla, el freno se prueba contra una de prueba que
      se deshace (65 casos; 4 mutantes en rojo, uno de D8). Con la tabla sigue por el servicio (62).
    - **D8 quedó fuera de C2b** y va aparte (abajo). Encender pide D8, los permisos y el ensayo en las 9, el renglón de la
      sucursal y `KEPLER_GASTO_CANCELACION` en el servidor.
- **D8, antes de encender** (✅ en prod desde el 24-dic; visto en gastos reales el 2026-12-28) — el escritor del gasto (`kepler-gasto-sink.adapter.ts`) suma a `kdxg`
  `c10 + mes` el cargo sin IVA (`kdxe.c11 − c13`), como Kepler, en la misma sentencia que el cargo del mes:
  - ⚠️ **No tiene interruptor propio.** El escritor ya está encendido, así que D8 cambia lo que se escribe en Kepler desde que
    se despliega. Por eso el ensayo `ROLLBACK` de `ops/prod/ensayo-comprobacion-gasto/` va **antes** de soltarlo. También
    aplica a las comisiones de terminal y a las compras con tarjeta, que usan el mismo escritor.
  - El vale guarda lo que sumó en `kepler_expense_net_amount` (migración `20261223194040`), junto con la póliza y sólo cuando
    Kepler confirmó. `NULL` = no lo sumó: los 901 gastos de antes se quedan así (D8b).
  - La cancelación resta exactamente eso. Si el vale y la cuenta por pagar no dicen lo mismo, se rechaza sin escribir.
  - **Límite:** la resta exige que la columna alcance. Un acreedor que ya venía en negativo (D8b) puede frenar la cancelación
    de un gasto nuevo suyo; se rechaza, no se fuerza. Lo mismo una nota de crédito capturada en el mes sobre otro gasto del
    acreedor, porque también resta de esa columna (2026-12-28, `AUD-DAT.48`).
  - `pgp123_comprobacion_gasto.sql` no daba `INSERT` en `kdxg`, que el escritor pide desde `[PGP.172]` para un acreedor sin
    movimientos: sólo lo daba `eca11_nota_sat.sql`. Corregido en el archivo. La 05 ya lo tiene; **NO MEDIDO** en los otros 8.
  - Pruebas: `database/tests/test-newdb-gasto-cargo-sin-iva.js` (13 casos, 4 mutantes en rojo) y dos specs. Con permiso
    de Edgar se corrigieron tres que ya existían: las dos de la cancelación, para que pasen lo que guardó el vale, y la del
    escritor, que no arrancaba desde que se movieron los módulos de Kepler.
  - **Ensayo en el Kepler vivo de la 05 (2026-12-23): verde.** Con una solicitud real de un acreedor sin movimientos: su fila
    nace con las dos columnas, sin fallas, con los permisos completos y el control igual. **NO MEDIDO** en el Kepler vivo:
    un acreedor que ya tiene fila (sí en la prueba) y las otras 8 sucursales.
  - **Visto en gastos reales (2026-12-28, prod sólo lectura):** los 138 gastos que la Suite escribió el 24 y 26-dic, en las 9
    sucursales y con acreedores que ya tenían fila, guardaron su cifra, y en los 138 es igual a la de su cuenta por pagar
    (`kdxe.c11 − c13`); de los 80 del 22 y 23-dic, ninguno. El acumulado de diciembre cuadra en 34 de 44 acreedor-sucursal
    (11 de 12 donde el mes sólo tiene gastos de D8). El que faltaba es una nota de crédito capturada a mano sobre ese gasto:
    Kepler también resta de la columna la nota sin IVA (`AUD-DAT.48`; toca a `[ECA.11]`). Cancelar ese gasto ya lo frena D4
    por su saldo, aunque el mensaje dice «pago aplicado». Sigue **NO MEDIDO** el `INSERT` de `kdxg` en las otras 8.
- **C3** — en Aprobación › Solicitudes · cancelaciones:
  - «Autorizar», en una petición con gasto vivo, dice qué va a cancelar (gasto, póliza y solicitud) y pide confirmación.
  - Una petición en curso o en duda sigue a la vista: no desaparece de la lista (skill `diseno`).
- **C4** — D5 se queda sin canario, porque las 4 detenidas ya se cancelaron a mano: R1 estrena con la próxima petición
  real, una por día y por sucursal. Se mira en el Kepler vivo y en la Suite, con la cuenta de quien autoriza.

## 6. Lo inmediato: lo detenido no espera a R1

**El camino de hoy para una cancelación pedida y detenida por su gasto (2026-12-22, D7):**

1. Mirar en el vale el paso «Pago»: si el dinero ya salió, cancelar no lo regresa (D4). Se recupera antes.
2. Cancelar en Kepler el `X-A-10` («Cancela gasto CFDI»). Kepler regresa la solicitud a `A` con su saldo.
3. Esperar a que el lazo de G.5 lo vea (cada 5 min, más lo que tarde el ODS) y marque el gasto `cancelled`.
4. En la Suite, «Autorizar» en Solicitudes · cancelaciones: la F3 cancela la solicitud en Kepler.

⚠️ Entre el paso 2 y el 4 el vale vuelve a ofrecer «Generar gasto»: si alguien lo presiona, se escribe otro
gasto y la cancelación vuelve a detenerse.

**El primer caso, el vale 0011069 (2026-12-01).** Hoy la Suite **no puede** cancelarlo (es justo el hueco). El camino que existe, en orden:

1. **Finanzas cancela en Kepler** el `X-A-10` `0010009` de la 00 (es lo que ya hacen 9 personas ahí).
2. **Y deja su solicitud `0011069` en `A`**, no en `F` — si no, la Suite no puede regenerar el gasto
   (candado G.5) y el vale queda atascado.
3. El lazo con el ODS marca el vale como `cancelled` y la Suite ofrece **«Generar otra vez»**
   (G-AUD.14): ahí se genera con la fecha y los datos correctos, y el gasto queda listo para pagarse.

⚠️ **Mientras tanto el cargo de $845.07 sigue abierto en la CxP del acreedor GC006**: si Finanzas lo
paga antes de cancelarlo, se paga el documento de prueba.
