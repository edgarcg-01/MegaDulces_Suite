# Fase PGP — Anexo EF: el pago en efectivo pasa por el Calendario

> Anexo de [`FASE_PGP_PAGO_A_PROVEEDOR.md`](FASE_PGP_PAGO_A_PROVEEDOR.md). El método: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> **No es una fase nueva:** son items del Calendario de Pagos (`[PGP.238]`–`[PGP.248]`, **propuestos, ⬜**) en la
> fase PGP ya abierta. Toca la fase **LE** (la reposición de Caja General) en un punto, `[PGP.244]`, que es de Edgar.
> ⛔ **Nada se construye hasta que Edgar lo ratifique** (DEF9). Repo público: cifras redondeadas, sin nombres de
> proveedor ni usuarios de Kepler.

## 0. El pedido

Francisco, 2026-12-01: *«que los pagos que son pagados por caja general pasen por el programa de pagos. Hoy se hace
el pago en Kepler antes de pasar a caja general para que se realice la disposición de caja; ahora ese paso cambia: se
prepara en el calendario de pagos, de ahí lo toma caja, y una vez recibido se corre el pago desde la aceptación del
dinero»*.

Y precisó el caso de las sucursales: *«los pagos hechos en sucursales directamente están ligados a un retiro de caja
con motivo de un gasto que luego caja general repone a la venta de ese día»*. Se midió ese circuito (§1) antes de
decidir nada.

## 1. Lo medido (prod, sólo lectura, `system_identifier` de prod, noviembre de 2026)

Fuentes: `analytics.bank_movement_legs` (la cuenta de tesorería `0011` = Caja General de cada base), `kepler_ods.kdm1`,
`kdxf` → `kdxe` (qué factura salda cada pago), `reconciliation.blind_counts` (retiros del arqueo con su `concepto`),
`finance.expense_sheets`/`_lines` (hojas de reposición de zona), `finance.cash_ledger` y `finance.payment_allocations`.

### 1.1 Cuánto se paga en efectivo desde las sucursales

- **≈ 400 pagos `X-D-26` de las 8 sucursales contra su `0011`, ≈ $3.7 M.** Saldan ≈ 550 facturas: **≈ 250 compras de
  contado** (`X-A-20`: botanas, cueritos, piñatas) y **≈ 300 gastos** (`X-A-10`: gasolina, maniobras, viáticos, renta).
- Oficinas (`00`) aparte: ≈ 160 documentos.
- ⭐ **El Calendario nunca ha llevado un pago en efectivo**: 0 renglones con `payment_method = 'efectivo'`, de siempre.

### 1.2 El retiro con motivo existe, pero sólo en la zona Morelia

El arqueo pide el `concepto` del retiro desde finales de octubre (SM.49). Compras de contado con un retiro
«pago a proveedor» del mismo importe (+$20 por el redondeo a la moneda), en la ventana factura → `X-D-26`, del 13 al
30-nov, contra un **placebo** (los mismos pagos contra los retiros de 7 días después):

| Sucursal | Compras ligadas a su retiro | Placebo |
|---|---:|---:|
| 07 Morelia Madero (usa el motivo desde el 13-nov) | 13 de 21 | 0 |
| 08 Morelia Abastos | 38 de 63 | 6 |
| 06 Canindo | casi no lo usa (5 retiros con motivo en el mes) | — |
| 01–05 | **0**: todo sale como «retiro de caja» | 0 |

En 01–05 el retiro seguramente existe, pero **no dice para qué fue**: un cero ahí es falta de motivo, no falta de retiro.

Caso verificado a mano (Madero, un proveedor de botanas): el **13-nov** salen del cajón dos retiros «PAGO …», cada uno
por una compra de ese día; el **18-nov** Tesorería captura **un** `X-D-26` que salda las dos. El retiro redondea a la
moneda (una factura de $4,865 salió como retiro de $4,870). ⚠️ El texto del motivo **no** nombra al proveedor de forma
confiable (uno decía otro proveedor): la liga no puede depender del texto.

### 1.3 El `X-D-26` llega días después y junta compras

- De la factura al `X-D-26`: **mediana 6 días, p90 10 días**. Sólo ≈ 17 % de las facturas se paga en Kepler el mismo día.
- ≈ 1 de cada 4 `X-D-26` salda más de una factura.
- En 01–05, casi todos los `X-D-26` de sucursal los captura **un usuario de Oficinas**. En Morelia y Canindo, usuarios
  de la propia zona.
- Al corte de la medición, ≈ 50 retiros «pago a proveedor» del 13 al 30-nov (≈ $0.4 M) **ya habían salido del cajón y
  no tenían `X-D-26`**, consistente con ese atraso.

### 1.4 La reposición va contra el día del `X-D-26`, no contra el día en que faltó el dinero

- Caja General lleva en su libro ≈ 99 % de esos pagos.
- Morelia y Canindo se reponen con **hoja de zona**; 01–05 por sucursal, sin hoja.
- La hoja toma los pagos de la zona **cuando existe su `X-D-26`** (`pagosDeZona`) y su «venta del día» es **el día en
  que se cierra** (`hoja-gastos.service.ts`, `[LE.6.x]`). En el 100 % de los renglones de noviembre eso coincidió
  con la fecha del `X-D-26`. En el caso de §1.2: el dinero faltó el **13-nov** y se repuso como **venta del 18-nov**,
  así que se distorsionan los dos cortes.

### 1.5 Lo que ya existe y se reusa

- `[PGP.157]` (`entrega-efectivo.contract.ts`): el anticipo en efectivo ya se muestra «por entregar» a la Caja General
  de **su** base («cada base cuadra sola»).
- El armador del `X-D-26` (`pago-kepler.armador.ts`) ya conoce la cuenta `C45_CAJA_GENERAL = '0011'` y **la deja
  fuera a propósito**: *«el efectivo espera el dictamen de Contabilidad (D1)»*.
- El renglón del Calendario paga obligaciones por `payment_allocation_items` (`kepler_payable` desde `[TP.18]`).
  ⚠️ **Una compra de contado no tiene factura hasta que se recibe**: autorizarla antes pide un renglón **sin
  obligación todavía** (§3.1), que hoy no existe.
- La evidencia del pago (`[PGP.231]`) ya sube archivos pegados a un pago.

### 1.6 De dónde sale la visita, y a qué hora existe la compra (`[PGP.238]`, medido el 2026-12-01)

Compras de contado (`X-A-20`) con factura de noviembre, pagadas por la `0011`. Se siguió su cadena en Kepler por los
campos de documento origen (`c37`/`c38`/`c39`: compra → orden de entrada → vale → OC) y se leyó la hora de captura
(`c68` + `c69`):

| | 07 Madero | 08 Abastos |
|---|---:|---:|
| Compras de contado | 47 (11 proveedores) | 111 (24 proveedores) |
| Con la cadena compra → orden de entrada → vale | 47 | 111 |
| Con OC hecha **días antes** de recibir | **1** | **43** |
| Con OC hecha al recibir (el mismo día) | 46: menos de 1 h antes del vale y por el mismo capturista; es un trámite de la cadena, no una autorización | 54 |
| Sin OC | 0 | 14 |
| Proveedores con regla en la agenda de Compras (`purchase_review_rules`) | 1 de 11 | 12 de 24 |

- **≈ 72 % de las compras (114 de 158) no trae OC previa, que es lo único que da el tope.** De esas, 20 (todas en la
  08) son de un proveedor con regla de ciclo: la regla dice **cuándo** revisa Compras, no **cuánto** se va a pagar.
  Las otras **94 (07: 45 de 47 · 08: 49 de 111) no tienen ni OC previa ni regla.** Los dos proveedores más grandes
  (botanas, ≈ 37 compras entre las dos sucursales) llegan casi a diario y **sin día fijo** (su día más común junta
  entre el 25 % y el 54 % de sus compras), y están en ese grupo. → DEF2 se replantea en DEF10.
- **La hora va al revés en cada sucursal.**
  - Abastos captura la recepción en Kepler (vale, orden de entrada y compra, en el mismo minuto) y paga ≈ 20 min
    después: en 54 de 56 pagos pareados, la compra ya existía al pagar.
  - Madero paga primero (de las 12 a las 17 h) y captura hacia las 18–19 h: la compra existía al pagar sólo en 2 de 21.
    La mediana es de 2.5 h después y el p90, de ≈ 1 día. → DEF11.
- **La carga de firmas**, si todo lo que no trae OC previa la pidiera: ≈ 3 al día por sucursal, con un máximo de 6.
- **Pareo retiro ↔ compra** (mismo importe +$20, ±1 día): en la 07, 21 de 47 (placebo a +7 días: 1); en la 08, 56 de 111
  (placebo: 10).
- ⚠️ **NO MEDIBLE: cuánto tarda el ODS en ver la compra.** `kepler_ods.kdm1` no guarda cuándo llegó cada fila. Por eso la
  factura se puede seguir agregando al pago después (§3.1).

## 2. Lo que decidió Francisco (2026-12-01)

| # | Pregunta | Decisión |
|---|---|---|
| DEF1 | ¿La sucursal también pasa por el Calendario? | **Sí, para control de autorización.** Se paga del retiro y ahí el retiro se liga a su autorización |
| DEF2 | ¿Qué se autoriza antes del retiro? | **La visita del día con tope**: el lote del día trae al proveedor de contado esperado con un tope; el cajero paga lo recibido sin rebasarlo. ⚠️ **Replanteada en DEF10**: §1.6 midió que ≈ 72 % de las compras no trae OC previa que dé el tope |
| DEF3 | ¿Y si llega sin autorización o rebasa el tope? | **Firma al momento** desde el celular de quien firma; **sin firma no hay retiro** |
| DEF4 | ¿Cuándo se escribe el `X-D-26`? | **Al ligar la entrega**: mismo día, uno por pago (en Caja General, al confirmar la entrega) |
| DEF5 | ¿Contabilidad? | **La escritura en efectivo queda APAGADA hasta su OK** (LISR art. 27 fr. III: el efectivo de más de $2,000 no es deducible). Se construye todo; se enciende con bandera, como `[CB.95]` |
| DEF6 | ¿Contra qué venta se repone? | **Contra la venta del día en que SALIÓ el dinero** (el día del retiro), no la del `X-D-26` |
| DEF7 | Alcance y orden | **Compras de contado primero**, gastos `X-A-10` después. **Piloto Morelia 07 + 08** (ya ponen el motivo). 01–05 entran tras **capacitación**, no con un candado en el arqueo |
| DEF8 | ¿Qué comprueba que el proveedor recibió? | **Foto de la nota firmada** («recibí» + firma), pegada al pago |
| DEF9 | Coordinación | Este anexo va a **Edgar, que lo ratifica antes de construir** |
| DEF10 | ¿Cómo se autoriza lo que no trae OC previa ni regla (los proveedores de ruta)? | **Alta de proveedor de ruta**: Compras da de alta **una vez** a cada proveedor de ruta por sucursal, con un **tope por visita**, y el Calendario lo trae autorizado cada día. Lo que rebase el tope pide firma al momento (DEF3). El proveedor que **sí trae OC previa** usa esa OC como su visita, y su importe es el tope |
| DEF11 | Madero paga antes de capturar la recepción | **Madero captura la recepción en Kepler antes de pagar, como Abastos** (va en la capacitación): el retiro se liga a su factura en el momento y el tope se compara contra la factura real |

## 3. El flujo

### 3.1 Sucursal (el piloto)

```
Calendario: el lote del día lleva las «visitas en efectivo» autorizadas, de dos orígenes (DEF10):
        │   · proveedor de ruta dado de alta: todos los días, con su tope por visita
        │   · OC previa: la OC es la visita, y su importe es el tope
        │   (sin factura todavía; la firma del día las autoriza)
        ▼
Llega el proveedor → se recibe y SE CAPTURA LA RECEPCIÓN EN KEPLER (DEF11)
        ▼
El cajero hace el retiro «pago a proveedor» y elige la visita autorizada de su sucursal (no un texto libre)
        │   · sin visita o sobre el tope → pide firma al momento; sin firma no hay retiro
        ▼
Foto de la nota firmada → pegada al pago
        ▼
La X-A-20 se cuelga del renglón como `kepler_payable` (en ese momento si el ODS ya la ve; si no, cuando llegue)
        ▼
Retiro + autorización + factura completos → X-D-26 (c45 = '0011' de la sucursal), uno por retiro
        │   ⛔ apagado hasta el OK de Contabilidad: mientras, Tesorería lo ve en «por capturar»
        │      con lo que tiene que teclear, y el pago se liga solo cuando aparece (como `[PGP.132]`)
        ▼
Reposición de Caja General contra la venta del DÍA DEL RETIRO
```

Por qué así:

- **La liga es el retiro, no el texto del motivo** (§1.2: el texto no nombra al proveedor de forma confiable).
- **La factura se puede colgar después.** Con DEF11, la compra ya existe en Kepler al pagar (en Abastos, 54 de 56), pero
  no se pudo medir cuánto tarda el ODS en verla (§1.6), así que el flujo no depende de verla en ese instante.
- **Uno por retiro** resuelve el `X-D-26` que hoy junta compras de varios días.
- **El redondeo a la moneda**: el `X-D-26` va por el importe de la factura; la diferencia del retiro (≤ $20, medido
  +$5) se declara en el pago como sobrante de redondeo, no se esconde.

### 3.2 Caja General de Oficinas (etapa 2)

Se prepara en el Calendario con `payment_method = 'efectivo'` → la Caja General de la base lo ve «por entregar» (la
misma bandeja de `[PGP.157]`, ahora también con facturas) → al entregar, la foto de la nota firmada → `X-D-26`
(apagado hasta DEF5). Si no se entrega en el día, el renglón vuelve a pendiente para el día siguiente; no se borra.

## 4. Items propuestos (⬜ — se abren cuando Edgar ratifique)

Etapa 1, piloto 07 + 08, compras de contado:

| Item | Capa | Qué | Criterio verificable |
|---|---|---|---|
| `[PGP.238]` | C0 | De dónde sale la **visita esperada** (agenda de compras, cita de entrega u OC previa) de los proveedores de contado de 07/08, y **a qué hora existe la `X-A-20`** respecto del retiro | **Medido el 2026-12-01 (§1.6):** OC previa en 44 de 158 compras; regla de ciclo en 13 de 35 parejas proveedor-sucursal; 94 compras sin ninguna de las dos → DEF10. Hora: Abastos captura antes de pagar, Madero después → DEF11 |
| `[PGP.239]` | C1 | El renglón **«visita en efectivo»**, de dos orígenes (DEF10): el **alta de proveedor de ruta** (proveedor, sucursal y tope por visita; datos propios, en una tabla nueva con `tenant_id` y auditoría) y la **OC previa** (tope = la OC). No tiene obligación hasta que llegue la `X-A-20` | Prueba de dominio: no se rebasa el tope; una visita no pagada vuelve a pendiente; la factura colgada no excede lo autorizado + redondeo |
| `[PGP.240]` | C2 | **El retiro se liga a su visita** en el arqueo; sin visita o sobre el tope, pide firma | ⛔ Endpoint que escribe: probado contra Postgres real con el payload de la pantalla (regla 13); negativa: retiro sin firma = rechazado |
| `[PGP.241]` | C2 | **Firma al momento** desde el celular (ve proveedor, importe y nota; autoriza o niega) | La firma queda con quién y cuándo; la negada no deja retirar |
| `[PGP.242]` | C2 | **Foto de la nota firmada** pegada al pago (reusa `[PGP.231]`) | Un pago sin foto se ve como «sin comprobante», no como completo |
| `[PGP.243]` | C2 | **`X-D-26` en efectivo**: armador con `c45 = '0011'` de la sucursal, uno por retiro, aplicando las `X-A-20` colgadas; **apagado por bandera** (DEF5); mientras, bandeja «por capturar» y liga automática | Ensayo en `md` con ROLLBACK; con la bandera apagada, cero escrituras; el pago tecleado a mano se liga solo |
| `[PGP.244]` | C1 (LE) | **La reposición contra el día del retiro** (DEF6): el renglón de la hoja lleva el día del retiro y la hoja toma el pago desde el retiro ligado, sin esperar el `X-D-26` | **De Edgar** (§6). Testigo: el corte del día del retiro cuadra con su reposición |
| `[PGP.245]` | C3 | Pantallas: el cajero (retiro de pago), el Calendario (visitas en efectivo del día), quien firma (celular) y Tesorería (por capturar) | `diseno` + `check:pantalla` antes y después; prueba visual en 3 perfiles |

Etapas siguientes:

| Item | Qué |
|---|---|
| `[PGP.246]` | Etapa 2: Caja General de Oficinas (§3.2) |
| `[PGP.247]` | Etapa 3: los gastos `X-A-10` de sucursal |
| `[PGP.248]` | Etapa 3: Canindo y 01–05, cuando la capacitación ponga el motivo al retiro (se mide antes con la consulta de §1.2) |

## 5. Lo que NO se midió

- **Cuánto tarda el ODS en ver una compra recién capturada**: `kepler_ods.kdm1` no guarda cuándo llegó cada fila (§1.6).
- **Una diferencia sin explicar:** de cuatro corridas, una dio 11 proveedores con regla en la 08 y las otras tres, 12.
  El historial de cambios de las reglas (`analytics.master_data_history`) no tiene cambios en esas horas, y la regla
  en cuestión existe desde el 26-nov. §1.6 usa 12.
- Si el cajero registra el retiro en la Suite en el momento en que sale el dinero: se usó la hora de captura del
  retiro como si fuera la de salida.
- Sólo noviembre; en la 08 el placebo da 6 parejas por casualidad, así que su 38 de 63 está inflado en ese orden.
- Algunos `fecha_valor` de `bank_movement_legs` caen en el futuro (hasta el 14-dic en la 02): no se investigó.
- El destino de los pagos grandes de la 01 (salen de Finanzas, no de un cajón): quedaron fuera de este anexo.

## 6. Lo que decide Edgar

1. **Ratificar el anexo** (DEF9) y el orden de la etapa 1.
2. **`[PGP.244]` toca LE**: hoy la hoja repone «el día en que se cierra» y toma el pago cuando existe su `X-D-26`.
   DEF6 pide la venta del día del retiro y que la hoja no espere al `X-D-26`. ¿Un día por renglón, o una hoja por día
   de retiro?
3. **Quién firma al momento** (DEF3): ¿la misma firma del día del Calendario, o el gerente de zona para el piloto?
4. **La bandera de escritura** (DEF5): quién la enciende cuando Contabilidad dé el OK.
5. **Quién da de alta a los proveedores de ruta y fija su tope** (DEF10): ¿la gerente de compras, como define los
   ciclos (DC8 del Calendario de compras), o el encargado de cada sucursal?

## 7. Cómo repetir la medición

Las consultas son de sólo lectura y viven fuera del repo (llevan cifras del negocio): un runner que verifica el
`system_identifier` antes de leer, y el pareo factura ↔ retiro con su placebo. Las tiene Francisco.
