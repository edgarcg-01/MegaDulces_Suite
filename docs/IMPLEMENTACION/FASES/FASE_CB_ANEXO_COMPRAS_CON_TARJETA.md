# Fase CB · Anexo TJ — Compras con la tarjeta empresarial: gasolina y casetas, de la descarga a Kepler sin teclearlas

> Anexo de [`FASE_CB_CONCILIACION_BANCARIA.md`](FASE_CB_CONCILIACION_BANCARIA.md). Hermano de los anexos de comisiones
> ([`NADA_ESPERA`](FASE_CB_ANEXO_NADA_ESPERA_2026-12-04.md), `[CB.62]`), traspasos
> ([`TRASPASOS_ENTRE_CUENTAS`](FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md)) y depósitos de terminal
> ([`DEPOSITOS_DE_TERMINAL`](FASE_CB_ANEXO_DEPOSITOS_DE_TERMINAL.md)): mismo principio, otro documento.
> Método: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> ⛔ El repo es público: cifras redondeadas y códigos de Kepler; ni nombres de capturistas, ni números de tarjeta o de
> cuenta completos, ni RFC de terceros.

```
OBJETIVO:  que cada compra con la tarjeta empresarial (gasolina, casetas) que trae la descarga del banco llegue a Kepler
           como su gasto y su pago —al acreedor del comercio, en la sucursal de la tarjeta, ligado a la factura del
           comercio cuando existe— desde la Suite, conforme llega la descarga, sin que nadie lo teclee.
MÉTRICA:   compras con tarjeta cuyo pago escribió la Suite — HOY (noviembre de 2026, medido el 2026-12-07): 2 de 407
           (≈ $585 mil); 338 las capturó a mano UNA persona de Finanzas, con 5 días de atraso mediano (p80: 9); 67 sin
           documento casado.
           → META: 100 % de las compras posteriores al encendido escritas por la Suite el día en que entra la
           descarga; 0 tecleadas; 0 detenidas sin motivo y dueño a la vista.
CAPA TOPE: C3
ÁREA:      Finanzas (Tesorería) · Contabilidad · Flotilla
DUEÑO:     ⬜ falta (DTJ4)
CIERRE:    ⬜ falta (DTJ4)
ESTADO:    🔨 — abierto por Edgar el 2026-12-07 («sí, sigue con las compras con tarjeta», después de «sigue tú con lo
           tuyo de automatizar todo lo que salga de los estados de cuenta»). C0 medido (§2): el banco trae el comercio
           (RFC), la tarjeta dice la sucursal y la factura del comercio existe en 84 de cada 100 compras.
           `[CB.110.1]` (§2): el reparto del gasto entre departamentos NO se deriva (lo decide la unidad y el viaje, que
           nada trae). **DTJ5 decidida por Edgar el 2026-12-07**: la Suite arma todo y una persona sólo
           confirma el reparto propuesto. `[CB.111]` (el armador) en código y probado el 2026-12-07; DTJ1–DTJ3
           deciden cuándo y desde qué sucursal se escribe.
```

---

## 1. Qué problema resuelve

**El pedido.** Edgar, 2026-12-07: *«nada debe pedir escribir a mano y nada debe estar rezagado»*, y *«sigue tú con lo
tuyo de automatizar todo lo que salga de los estados de cuenta»*. Medido ese día qué sigue tecleando una persona de lo
que trae el banco (noviembre, sólo lectura), por categoría: cobranza (2,222), comisión e IVA (814), **gasto de venta y
gasto logístico (≈ 350)**, traspasos (130), nómina (103). El tercer montón casi entero son **compras con la tarjeta
empresarial de BanBajío**: gasolina y casetas.

**Cómo se captura hoy** (medido): por cada compra, un pago `X-D-26` con referencia «TARJETA», de la cuenta de la tarjeta,
aplicado a un gasto `X-A-10` del **acreedor del comercio** (la estación, la caseta). Es la misma cadena que las
comisiones (`[CB.62]`): solicitud `X-A-15` → gasto `X-A-10` → pago `X-D-26`. Una sola persona la teclea.

---

## 2. C0 — Lo medido (`pg-prod`, `system_identifier 7688376744939610156`, sólo lectura, 2026-12-07)

Universo: la descarga del banco, renglones «Compra - Disposicion por POS …», del 20-oct al 30-nov (la descarga de esa
cuenta empieza en noviembre).

| Hecho | Cifra | Árbitro / control |
|---|---|---|
| **El universo** | **407 compras, ≈ $585 mil**, todas en la tarjeta de BanBajío; 0 devoluciones | la descarga (`bank_statement_lines`) |
| **El comercio viene en el concepto** | el RFC del comercio en **400 de 407 (98.3 %)** | lectura del concepto |
| **Cómo se captura** | **340 casadas**, todas con un `X-D-26` aplicado a un `X-A-10`; **338 de una persona**, 2 de la Suite; atraso mediano **5 días**, p80 **9** | `bank_recon_matches` + `kdm1` (`c67`, `c68`) |
| **Pagos por gasto** | 244 gastos: **202 con un solo pago**, 42 juntan 2 o más compras | `kdm5` vigente |
| **RFC del comercio → acreedor de Kepler** | 21 RFC; **acierta 322 de 330 (97.6 %)** dejando fuera el caso que se juzga; 6 RFC con un caso suelto en otro acreedor (parecen tecleos) | leave-one-out |
| **La tarjeta → la sucursal del documento** | 28 tarjetas, cada una casi siempre de una sucursal; **acierta 323 de 337 (95.8 %)** dejando fuera el caso. Sucursales: 00 (161), 06 (69), 08 (47), 01 (41), 07 (20) | leave-one-out |
| **La factura del comercio** | **337 de 400 compras (84.3 %)** tienen una factura recibida del MISMO comercio por su importe (±$1, ±10 días); asignando cada factura a una sola compra, 335. **Placebo** (el mismo comercio, importe + $13.37): **13** | `fiscal.cfdis` (rol recibidas) |
| **Sin ninguna factura** | 2 de 26 RFC no tienen ninguna en la ventana: **59 compras** (parecen casetas) | `fiscal.cfdis` |

⭐ **`[CB.110.1]` — lo que le faltaba al dato** (mismas 340 compras casadas, 244 gastos `X-A-10`; sólo lectura,
2026-12-07). La pregunta era de dónde sacar el resto del gasto. La respuesta cambia el plan:

| Hecho | Cifra | Árbitro / control |
|---|---|---|
| **El gasto no guarda el UUID** | **0 de 244** gastos tienen algo con forma de UUID en cualquier columna de la cabecera o del detalle | `kdm1` + `kdm6` completos |
| **Pero la referencia nombra la factura** | en **136 de 244 (56 %)** la referencia que teclea Finanzas es el **final del UUID** (104) o el **folio** (32) de una factura del mismo comercio; vacía 35, otra cosa 73. **Placebo** (los mismos caracteres corridos): **1** | `fiscal.cfdis` del mismo emisor |
| **La factura de la referencia es la del importe** | en los gastos de una compra con la forma más clara, **11 de 11** | la factura que casa por importe (§2) |
| **Los gastos con varias compras** | **42**: 41 del mismo comercio, 28 del mismo día, 39 suman exacto. **Ninguno** tiene una factura por la suma; en 25 cada compra trae la suya y en 17 no hay ninguna (casetas) | `fiscal.cfdis` |
| **El gasto se REPARTE** | **98 de 244 (40 %)** tienen de 2 a 6 renglones, con cuenta, proyecto y departamento distintos (combustible de ventas, de traspaso, de arrastre de compras, casetas…); en **60** de ellos se reparte **un solo ticket**, y sólo 25 en partes iguales | `kdm6` |
| **Qué predice el reparto** | dejando fuera el caso: la tarjeta × el comercio acierta el **71 %**; la tarjeta sola, el 65 %; la sucursal × el comercio, el 58 %. Proyecto y departamento, **72 % como mucho**. Cuenta (91 %) y área (98 %) se predicen mejor | leave-one-out |
| **Ni con historia unánime** | los gastos cuya tarjeta × comercio tiene 2 o más casos anteriores **todos iguales**: 9 de 244, y aun así fallan 1 | leave-one-out |
| **La unidad es la que decide, y nada la trae** | el gasto lleva la unidad como **texto libre** (173 distintas en 244 gastos). **La tarjeta no es de una unidad**: 15 de 27 tarjetas cargaron 6 unidades o más; la unidad más común de su tarjeta cubre **59 de 241** gastos. Y la unidad sola acierta el reparto el 72 % de las veces que tiene historia | `kdm1` + leave-one-out |
| **La Suite no tiene catálogo de tarjetas ni de unidades con tarjeta** | ninguna tabla con una columna de tarjeta de flotilla | `information_schema` |

⛔⛔ **Conclusión:** del renglón del banco se derivan el comercio, el acreedor, la sucursal, la factura, la cuenta y el
área. **El reparto entre departamentos no se deriva**: depende de qué unidad cargó y de para qué viaje, y eso no lo
dice el banco, ni la tarjeta, ni la factura, ni la historia de Kepler. Escribirlo con la mejor predicción sería
cargar mal 3 de cada 10 gastos a otro departamento, y nadie lo vería. Por eso DTJ5 (§5), **decidida el 2026-12-07**: el
reparto se propone y una persona lo confirma.

⭐ **`[CB.111]` — la forma exacta de lo que teclea Finanzas** (gastos de las compras con tarjeta de noviembre; sólo
lectura, 2026-12-07). Es lo que el armador copia, campo por campo:

| Hecho | Cifra | Qué hace el armador |
|---|---|---|
| **Sin IVA** | combustible y casetas van con el IVA del gasto en cero en **465 de 471** renglones; los 11 gastos (de 202) que sí lo desglosan son otra cosa: mobiliario, internet, gas LP | IVA en cero; lo que no es combustible ni casetas queda **fuera del frente** y lo sigue capturando Finanzas |
| **Siete conceptos** | 078, 514 y 121 (combustible), 123, 122 y 147 (casetas) y 038; cada uno siempre con la misma cuenta y el mismo texto | sólo esos siete, y concepto, cuenta y texto van juntos |
| **El detalle suma el total** | **202 de 202** | el reparto tiene que sumar la compra al centavo |
| **La solicitud espeja al gasto** | **80 de 80** (mismo total y acreedor) | igual que en comisiones |
| **La póliza del gasto** | abono al acreedor (201 o 203) por el total y un cargo por parte, con su departamento, concepto y proyecto | la cuenta del acreedor sale de su último gasto |
| **El pago** | referencia «TARJETA» (197 de 202), desde la cuenta de la tarjeta (**202 de 202**), con la fecha del cargo (182 de 202) y el banco de la cuenta (197 de 202) | lo mismo |
| ⚠️ **La póliza del pago carga 201 aunque el gasto abone 203** | **136 de 240** | se copia (es lo que hace Kepler) y se reporta a Contabilidad (§6) |
| **El catálogo de acreedores de Kepler no resuelve el comercio** | en 197 de 340 compras el RFC del comercio no está en ningún acreedor de gasto; donde sí, 12 de 142 apuntan a otro acreedor que el que usó Finanzas | el acreedor sale de la historia (97.6 %) y **se propone** |
| **Ni la tarjeta ni el RFC son unánimes** | tarjeta → sucursal unánime con 3 o más casos: 6 de 232 mal; RFC → acreedor unánime: decide 100 de 340 | todo se propone y la persona confirma (DTJ5); un empate no propone nada |
| **La factura, uno a uno** | al centavo y ±3 días: **298 de 400** compras con una sola candidata, 32 con varias, 70 sin ninguna (abrir a ±$1 y ±10 días baja las unívocas a 268) | se propone la única; con varias, la persona elige; sin ninguna, espera o se confirma «sin factura» |
| ⚠️ **La forma de pago que pone Finanzas no es verdad** | el gasto dice «01» efectivo (130 de 202) o «07» vales (64); ninguna es tarjeta | la Suite pone **tarjeta** (`04`): no copia lo que afirma algo falso |

⭐ **`[CB.112]` — la sombra: el armador real contra lo que tecleó Finanzas** (sólo lectura, 2026-12-07). A cada compra
que Finanzas capturó en un gasto propio (200, del 20-oct al 6-dic) se le pidió la propuesta **sólo con lo que Kepler
tenía antes de esa compra**, y se comparó campo por campo:

| | Todo el periodo (200) | Con dos semanas de historia (103, desde el 15-nov) |
|---|---|---|
| Sucursal propuesta = la de Finanzas | 68.5 % (61 sin propuesta) | **87.4 %** |
| Acreedor propuesto = el de Finanzas | 69.0 % | **92.2 %** |
| Factura única | 93.0 % | 94.2 % |
| Reparto idéntico al centavo | 35.0 % | 47.6 % |
| ⭐ **Sin un solo cambio** (todo igual y nada pendiente) | **33.0 %** | **45.6 %** |

El cuello es el reparto, como se esperaba (`[CB.110.1]`): la persona confirma con un toque casi la mitad de las
compras y, en el resto, casi siempre sólo corrige el reparto. La historia es corta porque la descarga de la tarjeta
empezó en noviembre: el número sube solo conforme se acumula.

⭐ **Lo más frecuente, no lo más reciente** — la política del reparto se midió en la misma sombra (103 compras desde
el 15-nov, forma: conceptos, proyectos y departamentos). El último reparto de la pareja acertaba **47**; el más
frecuente, **51**; con el respaldo de la tarjeta cuando la pareja no tiene historia, **53** (propone en 93 en vez de
86). Abrir a la sucursal × comercio no gana un acierto más. Es la misma lección que las comisiones (`[CB.62.4]`).

**La lectura de C2 contra prod** (`leerComprasTarjeta`, 1-nov al 6-dic, 504 renglones): **347 ya en Kepler** (344
casadas y 3 que sólo vio el segundo candado: el pago está en Kepler y todavía no se casa), **144 por confirmar**
(≈ $208 mil, 82 sin nada pendiente), 5 fuera del frente y 8 detenidas (sin RFC). Cuadra con la sombra: 144 + 5 + 3
= las 152 que nadie capturó. Tarda ≈ 6 s con la caché caliente (46 s en frío); lo más lento es la vista de aplicaciones.

---

## 3. Cómo se resuelve, y por qué así

**No se inventa un escritor: se reusa la cadena de las comisiones** (ADR-056). `[CB.62]` ya escribe solicitud, gasto y
un pago por cargo del banco, con su bitácora, su reintento con freno, su candado contra lo que capturó Finanzas y su
pasada por evento (`bancos_movimientos`). Lo que cambia es **quién es el acreedor y de dónde salen sus datos**:

| Pieza | Comisiones (`[CB.62]`) | Compras con tarjeta |
|---|---|---|
| El cargo del banco | comisión e IVA de la terminal | la compra con la tarjeta |
| El acreedor | el banco (`GB…`) | **el comercio**: su RFC del concepto → su acreedor en Kepler (97.6 %) |
| La sucursal | la terminal | **la tarjeta** (95.8 %) |
| El día | la fecha del cargo, declarada | la fecha de la compra que trae el concepto («10nov2026»), o la del cargo |
| El documento que ampara | ninguno (lo declara) | **la factura del comercio** cuando existe (84 %): su UUID se liga al gasto |
| Agrupación | un día por sucursal y acreedor | por definir (DTJ2): una compra = un gasto, o una factura = un gasto |

⭐ **El candado es el mismo que ya existe**: antes de escribir, la Suite busca en el Kepler vivo un pago de esa cuenta
por ese importe (como el de comisiones, `esSuDeposito`); si Finanzas lo capturó, cede. Después del encendido, lo que
Finanzas teclee por costumbre se **reporta** (como `[CB.62.38]`), no frena.

---

## 4. Las capas

### C0 · Dato
| # | Item | Estado | Evidencia |
|---|---|---|---|
| CB.110 | El universo, la forma de la captura, RFC → acreedor, tarjeta → sucursal y la factura (§2) | ✅ 2026-12-07 | §2 |
| CB.110.1 | Proyecto y departamento del gasto; si el gasto lleva el UUID; qué agrupan los gastos con varias compras | ✅ 2026-12-07 | §2: el reparto no se deriva → DTJ5 |

### C1 · Dominio
| # | Item | Estado |
|---|---|---|
| CB.111 | **El armador**: del renglón del banco a la entrega de la cadena de comisiones (acreedor por RFC, sucursal por tarjeta, plantilla, factura). Lo que no se resuelva queda detenido con su motivo, nunca adivinado. **El reparto se PROPONE** (el más frecuente de esa tarjeta y ese comercio, DTJ5) y la compra queda «por confirmar»: el armador nunca lo da por bueno | 🚀 en prod desde el 2026-12-07 (lo usa la pasada) · 2026-12-07 — `libs/finance/src/lib/bank/compras-tarjeta/compras-tarjeta.armador.ts`, 26 pruebas (los candados rotos a propósito dan 3 rojos). ⚠️ NO MEDIDO: cuántas propuestas salen sin un solo cambio; lo mide la sombra de `CB.112` |

### C2 · API y escritura
| # | Item | Estado |
|---|---|---|
| CB.112 | **La pasada**: el motor de comisiones generalizado al acreedor del comercio, con su interruptor por sucursal que nace apagado y su ensayo con `ROLLBACK` | 🚀 2026-12-07 — la sombra (§2), `entregasDeLaCompra` (las tres entregas de los escritores que ya existen, en vez de un plan propio), `leerComprasTarjeta` (verificada contra prod), y la bitácora `finance.bank_card_purchase_kepler_writes` (un renglón por compra: lo que la persona confirmó y los tres folios), el dial por cuenta `compras_tarjeta_kepler_desde` (DTJ3) y el interruptor `compras_tarjeta` en 00–08, **todo apagado** (migración `20261207175141`); `confirmar`, que relee la compra y corre sobre la confirmación **la misma `entregasDeLaCompra` que el escritor** —una confirmación que no podría escribirse no se guarda—; la pasada (`compras-tarjeta.motor.ts`), que reclama cada compra, encadena solicitud → gasto → pago **desde el último folio anotado**, cede lo que Finanzas capturó mientras tanto, reintenta con la escalera de comisiones y declara con dueño lo que se agota; **la factura la decide la norma fiscal compartida** (`leerFrenosDelRegistro`, uso «gasto»: una cancelada, una S01 o una de otro régimen sin la firma de Contabilidad no se confirma ni se escribe, y dice por qué — lo pidió la compuerta `norma-fiscal` al empujar); el oyente del worker, que la corre con cada carga del banco **y con cada confirmación** (sin reloj ni botón); y la clave `FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR` (migración `20261207175142`: la alcanzan 23 personas, las mismas que confirman traspasos). Pruebas: 23 del motor, 9 de la clave y 5 de arranque; **contra Postgres real, 45 de 45** con el payload de la pantalla (quitar el gasto anotado del reintento da 1 rojo). Verificado en prod, sólo lectura: la factura por UUID, 40 de 40 iguales a la propuesta y ninguna frenada de más (CONTROL: una cancelada y una S01 sí salen frenadas, con su motivo); la lectura de la pantalla, 3.6 s. **En prod desde el 2026-12-07, apagada** (`7a0d349ec`, `/api/health` lo contesta; las dos migraciones aplicadas: la clave la alcanzan 23 personas; el oyente del worker arrancó y dice «apagada: KEPLER_COMPRAS_TARJETA»). **Ensayo con `ROLLBACK` verde en la 00 el 2026-12-07** (`ops/prod/ensayo-compras-tarjeta/`, con permiso de Edgar): la solicitud de una compra real tal como la arma la Suite y el pago «TARJETA» desde la cuenta 4166 contra una CxP abierta, cero fallas, permisos del gasto 17 de 17, control intacto; el gasto no se ensaya con `ROLLBACK` (clona la solicitud viva) y lo prueba el canario. ⭐ **ENCENDIDA por Edgar el 2026-12-07** («encendamos todo y pongamos un tope de 100 por día y por sucursal»): `KEPLER_COMPRAS_TARJETA=encendida` en el secreto `kepler-push` (con `kubectl patch`: 66 → 67 llaves), el interruptor `compras_tarjeta` encendido en 00–08 con `tope_dia = 100`, y **DTJ3**: la cuenta 4166 pasa a la Suite desde el 2026-11-01 (el inicio de su descarga, para que nada quede rezagado); el oyente del worker corre y dice «0/0 escritas». ⭐ **DTJ5 cambió el mismo día** (Edgar: *«que se escriba sola y la gente solo revisa que esté bien»*, *«sin intervención»*): la compra cuya propuesta está **completa** —sucursal, acreedor, una sola factura sin freno de la norma, reparto de combustible o casetas, ni un pendiente— **se escribe sola**, como «SUITE (automático)», con su dial `KEPLER_COMPRAS_TARJETA_AUTO` (aparte, para volver a «confirmar antes» sin tocar código); lo que la Suite no sabe no se adivina y espera a una persona. Simulado en prod (sólo lectura): la primera pasada escribiría **86 compras, ≈ $137 mil con IVA** (00: 36, 06: 26, 08: 16, 07: 8) y dejaría **62** esperando (33 su factura —DTJ1—, 14 varias facturas, 9 el comercio sin acreedor, 6 la tarjeta sin reparto anterior). Contra Postgres real, 51 de 51 (quitar la guarda del pendiente da rojo). 🚀 **EN PROD Y ESCRIBIENDO SOLA desde el 2026-12-07** (`5f7722fbc`, `KEPLER_COMPRAS_TARJETA_AUTO=encendida`): la primera pasada escribió **86 de 86 compras, $137,157.92 con IVA** (00: 36 · 06: 26 · 08: 16 · 07: 8), cero rechazadas y cero en duda, exactamente lo simulado; muestreadas en el ODS: solicitud en F con saldo 0, gasto vigente, pago desde la 4166, CxP en 0. La dispara cada carga del estado de cuenta (la 4166 usa el banco desde el 1-nov) y cada confirmación; no hay botón ni reloj. ⚠️ **Para Contabilidad: 36 de los 86 gastos abonan la 203 y su pago carga la 201** (50 casan en la 201); es el mismo patrón de lo que captura Finanzas a mano (136 de 240), y decidir si el pago debe cargar la cuenta del gasto es de Contabilidad. **62 esperan a una persona**: 33 su factura (DTJ1), 14 varias facturas, 9 el comercio sin acreedor en Kepler, 6 la tarjeta sin reparto anterior. **Falta:** DTJ1; `[CB.113]` para revisar lo escrito solo y resolver lo que espera; avisar a Finanzas que deja de capturar las compras de la 4166 (lo que capture se cede, pero duplica el trabajo); y el primer gasto de la Suite revisado documento por documento (la póliza 201/203) |

### C3 · UI
| # | Item | Estado |
|---|---|---|
| CB.113 | En Bancos › Contra Kepler › **Compras con tarjeta** (tipo `bandeja`): lo que espera a una persona —la factura entre varias, la que no llega, el reparto, la sucursal, lo que no se pudo escribir—, y a un clic lo escrito y lo que captura Finanzas. Con DTJ5 «sin intervención», lo completo ya no pasa por aquí: se escribe solo | 🧪 2026-12-07 — en código y probada: 32 pruebas de la vista, 75 del motor y 56 contra Postgres real, que incluyen lo que lee la pantalla, con la negativa verificada. El controlador declara el contrato de la pantalla, así que el chequeo de tipos ve si las dos formas difieren. Auditada dos veces por agentes nuevos con `auditoria-diseno`, con lo hallado corregido o declarado como deuda. Medida en prod en sólo lectura: la pantalla cuenta **56 que esperan a una persona**, lo mismo que el latido de la pasada. Falta desplegarla y verla en prod a 390 px y en escritorio, en claro y oscuro |

#### `[CB.113]` La pantalla — los doce pasos de `diseno`

1. **Propósito** (tipo `bandeja`): *«¿qué compras con tarjeta me toca resolver para que se escriban?»*. El acto: darle a la
   compra lo que la Suite no sabe —la factura entre varias, que no tiene factura, el reparto, la sucursal— para que se escriba.
2. **Quién entra:** a Bancos, Finanzas, Finanzas operativo, Contabilidad y superadmin (medido en 30 días). Resuelve quien
   tiene «Confirmar compras con tarjeta» (23 personas); sin la llave se ve todo y no se resuelve, y la pantalla lo dice.
3. **El estado real** (prod, 2026-12-07): 89 escritas solas; **56 esperan a una persona** (la factura que no llega, varias
   facturas, la tarjeta sin reparto anterior, el comercio sin acreedor conocido: 50 se resuelven aquí y 6 se capturan en
   Kepler); 13 las captura Finanzas.
4. **Ve, en orden:** «N compras esperan a una persona · $X con impuestos · la más vieja del …»; la línea de cómo se escribe
   y hasta qué día trae el estado de cuenta; la tira (esperan · escritas · por capturar en Finanzas), que también elige la
   lista; la lista, **la más vieja primero** (la más cerca del cierre de su mes), con lo que le falta en palabras y
   «Resolver» (o «Ver», si no se resuelve aquí) en la fila, sin color de acción: el único principal es «Confirmar compra»,
   en la ventana. Los montos dicen «con impuestos»: la gasolina lleva IEPS además del IVA.
5. **No ve:** lo escrito ni lo de Finanzas (a un clic, con su conteo); los diales; cifras de análisis. Lo completo que se
   escribe solo en la siguiente carga se dice en una línea, no se lista. ⛔ Lo que la pasada NO escribiría sola (la
   escritura sola apagada, más de dos meses, la factura que frena la norma, lo que no pasa la revisión) sí se lista, con su
   porqué: lo dice el servidor compra por compra (`porQueNoSeEscribeSola`, la misma decisión que `autoconfirmar`).
6. **Desglose:** «Esperan» → la ventana de la compra: comercio, RFC, tarjeta (últimos 4), día de la compra y del cargo,
   acreedor, sucursal, cada factura posible con serie-folio, día, total con impuestos y folio fiscal, y las formas de
   reparto que ya se usan en la sucursal elegida, con su detalle. Lo que no se resuelve aquí (en duda, escrita a medias, el
   acreedor que no se sabe) abre sin formulario: qué pasa y quién lo destraba. «Escritas» → solicitud X-A-15, gasto X-A-10,
   pago X-D-26, el reparto y si se escribió sola o la confirmó alguien. «Por capturar en Finanzas» → por qué.
7. **Accesibilidad:** cualquier dato a dos clics o menos; buscar por comercio, sucursal o importe (y por folio en las
   escritas); filas y opciones por teclado; nada dicho sólo con color; objetivos de 44 px y «Confirmar compra» pegado abajo,
   con el área segura del teléfono; al confirmar, la siguiente compra queda abierta con el foco en lo primero que le falta,
   y cerrar con algo elegido pregunta antes de perderlo. La factura se ubica por serie-folio y folio fiscal: la Suite no
   guarda el PDF de la factura recibida.
8. **Ligas:** viene del estado de cuenta (el renglón del banco) y de la factura recibida; va a Kepler (los tres folios) y al
   Cuadre 3 vías.
9. **¿Le toca?:** sí. Dar de alta un acreedor y corregir un gasto ya escrito son de Kepler: la pantalla lo dice, no lo hace.
10. **Maqueta:**
    ```
    Compras con tarjeta · gasolina y casetas · últimos tres meses
    56 compras esperan a una persona · $69,036.08 con impuestos · la más vieja del 06/11/2026
    ↻ Lo completo se escribe solo en Kepler cada vez que se sube el estado de cuenta   [estado de cuenta: hace 1 día]
    [ Esperan 56 ] [ Escritas 89 ] [ Las captura Finanzas 13 ]
    Cargo    Comercio                 Sucursal        Importe con impuestos   Qué le falta
    12/11    GASOLINERA ·tarjeta 1234 Padre Hidalgo   $1,472.12               Hay 3 facturas posibles: elige…  Resolver
    ── ventana ─────────────────────────────────────────────────────────────────
    Sucursal  [ Padre Hidalgo ▾ ]
    Factura   ( ) B1 · 10/11/2026 · $1,472.12 con impuestos   ( ) B2 · …   ( ) La compra no tiene factura
    Reparto   (•) Combustibles ventas $1,472.12, con impuestos · usado 8 veces en Padre Hidalgo   ( ) …
                                                                       [ Confirmar compra ]
    ```
11. **Criterios:** resolver en tres clics o menos; al confirmar, la siguiente queda abierta; ningún color de acción repetido
    por renglón; 390 px sin desplazamiento horizontal; claro, oscuro y Alto Contraste.
12. **Lo que no puede resolver:** el comercio cuyo acreedor ningún gasto anterior dice (se captura esa compra en Kepler, y
    con ella la Suite lo aprende); la factura que no llega (DTJ1); el reparto en una sucursal sin historia de combustible.
    **Deudas con nombre** (ADR-056): elegir un acreedor desde la pantalla (hoy se captura en Kepler); una marca de
    «revisada» para lo que la Suite escribió sola (DTJ5 pide que alguien revise el reparto, y hoy nada registra que se
    revisó: **es decisión de Edgar** si se agrega una lista «Escritas solas por revisar» o se quita la promesa de revisión de
    la nota; la sombra dio 46 % de compras sin un solo cambio); resolver una «en duda» desde la pantalla («está en Kepler con
    folio…» o «no está, reintentar»: hoy no hay acción y se queda hasta salir de la ventana); retomar lo que se quedó
    «escribiendo» si el proceso se cayó; que `confirmar` rechace en el servidor un dial cerrado o la confirmación de otra
    persona (hoy lo impide la pantalla, no el servidor); la causa y el dueño de lo que no se escribió, en palabras, desde el
    servidor (hoy viven en la nota de la bitácora); el foco en lo que falta también al abrir; el número de la pestaña.

⚠️ **Lo que encontró la auditoría, ya corregido:** la pantalla contaba como «lista para escribirse» compras que la pasada
iba a dejar (una cuenta de Finanzas, una sucursal apagada, una factura frenada) y desaparecían de la vista; ahora el servidor
dice compra por compra si se escribirá sola o por qué no. «En duda» se leía como «no se escribió» y ofrecía corregirla,
cuando puede estar ya en Kepler: ahora abre sin formulario. El botón con color de acción se repetía en cada fila, el
mensaje al confirmar quedaba detrás del panel y los montos decían «con IVA». Y medido en prod: «hay 1 facturas posibles» es
una factura que también calza con otra compra del mismo importe; la pantalla lo dice así.

⚠️ **La segunda auditoría, ya corregida:** los diales se miraban sólo en la compra completa, así que a una persona se le pedía
resolver una compra que la cuenta, la fecha o la sucursal dejan a Finanzas; la confirmaba y se quedaba esperando un dial
para siempre. Ahora el servidor mira los diales primero, también en la incompleta, y la pantalla sólo ofrece las sucursales
encendidas. «Lo revisa Sistemas» y «se reintenta sola» eran falsos (nadie le avisa a Sistemas y la pasada no tiene reloj):
cada texto dice lo que el servidor hace. La promesa «si llega la factura, se escribe sola» se dice sólo si de verdad pasará,
y «con la siguiente carga del estado de cuenta». La respuesta principal usaba un tamaño de letra que no existe y la tira la
superaba en rojo: ahora la respuesta va a 20 px y la tira en neutro. Lo que Kepler ya tenía sin que la Suite escribiera nada
dejó de pedirse corregir; el aviso tiene una región viva fija; tras la última, el foco vuelve a la respuesta; una compra que
otra persona resolvió se cierra y se dice; lo que contesta el servidor sale sin nombres de campo.

⚠️ **Hallazgo al construirla:** las formas de reparto de la sucursal 01 salían vacías, porque ahí Finanzas captura gastos que
juntan varias compras. Las formas que se ofrecen se toman también de esos gastos —juntando los renglones iguales—; la
propuesta que se escribe sola sigue usando sólo los gastos de una compra (DTJ2). Medido en prod: las 56 que esperan reciben
opciones, y cada opción suma su compra al centavo.

---

## 5. Decisiones

| # | Decisión | Quién | Recomendación | Estado |
|---|---|---|---|---|
| **DTJ1** | **¿El gasto espera la factura del comercio?** | Edgar con Contabilidad (deducibilidad) | **Sí, con plazo**: se escribe ligado a su factura en cuanto aparece (84 %); a los N días sin factura (las casetas, 15 %), se escribe declarando que no la tiene, y queda en la lista de Contabilidad | ⬜ |
| **DTJ2** | **¿Una compra = un gasto, o una factura = un gasto?** | Edgar con Contabilidad | **Una compra = un gasto.** Medido en `[CB.110.1]`: ninguna factura ampara varias compras (0 de 42 gastos agrupados), cada ticket trae la suya, y la referencia del gasto sólo puede nombrar una. Hoy 202 de 244 ya son uno a uno | ⬜ |
| **DTJ3** | **Finanzas deja de capturar las compras con tarjeta** desde el encendido de cada sucursal | Edgar (personas y proceso) | **Sí**, igual que en comisiones (D1/D3): la Suite escribe; lo que se teclee después se reporta | ✅ **Edgar, 2026-12-07** («encendamos todo»): la cuenta 4166 desde el 2026-11-01. ⚠️ Falta avisarle a Finanzas |
| **DTJ4** | **Dueño y fecha de cierre** | Edgar | — | ⬜ |
| **DTJ5** | **¿De dónde sale el reparto del gasto entre departamentos?** Hoy lo decide Finanzas, viaje por viaje, y ninguna fuente lo predice arriba del 72 % (§2) | Edgar con Contabilidad y Flotilla | **Por ahora, la Suite arma todo y la persona sólo confirma el reparto**: comercio, acreedor, sucursal, factura, cuenta, área y pago llegan armados, con el reparto más frecuente de esa tarjeta y ese comercio propuesto (`[CB.112]`: le gana al último); la persona lo acepta o lo cambia, y la Suite escribe. De ~15 campos tecleados se pasa a una confirmación, sin adivinar ni un departamento. **Para llegar a cero:** que la unidad se declare al cargar (anexo FCO de Flotilla) y que Contabilidad fije el reparto por unidad; entonces el reparto sale solo. ⚠️ Esto cambia lo que dice `CB.113` («sin botón de escribir»): aquí habría una confirmación, porque el dato no existe | ✅ **Edgar, 2026-12-07** («sigue con DTJ5 como recomiendas») · 🔄 **cambiada por Edgar el mismo día**: *«que se escriba sola y la gente solo revisa que esté bien»* y *«sin intervención»*. La propuesta COMPLETA se escribe sola (dial `KEPLER_COMPRAS_TARJETA_AUTO`); lo que la Suite no sabe espera a una persona, nunca se adivina. Se decidió sabiendo que el reparto propuesto acierta exacto ≈ 48 %: el dinero, la cuenta y la factura cuadran siempre, el costo por departamento lo corrige quien revisa |

⚠️ **La tarjeta dice la sucursal, no la unidad** — y `[CB.110.1]` midió que eso importa: la unidad decide el reparto
del gasto. Saber qué vehículo cargó cada litro es la Flotilla (anexo FCO, pausado): este frente no lo resuelve ni lo
inventa (DTJ5).

---

## 6. Riesgos y bloqueos

| Riesgo | Dueño | Qué lo destraba |
|---|---|---|
| Dos pagos de la misma compra (Finanzas + Suite) | Claude | el candado de §3 y DTJ3 |
| Un RFC sin acreedor en Kepler, o con dos | Claude | se detiene con su motivo (el dato dice cuál falta dar de alta); nunca se escribe al acreedor equivocado |
| Una tarjeta nueva sin historia | Claude | se detiene hasta que su sucursal se conozca; nunca se adivina |
| ⚠️ **En enero, el reparto propuesto traerá el proyecto del año anterior** (`9-50-26-…`) y el armador de la solicitud lo rechaza (medido en su prueba: «el proyecto … es de 2025») | Claude | hoy la compra se detiene con el motivo y la persona corrige el proyecto al confirmar; antes del 1-ene, medir en `kdpj` si los proyectos de 2027 existen con el mismo sufijo, y entonces proponerlos solos. ⛔ No se adivina el año de un proyecto |
| Escribir un reparto adivinado: el gasto cuadra y el departamento está mal | Claude · quien revisa | 🔄 DTJ5 cambió (Edgar, «sin intervención»): la propuesta completa se escribe sola y el reparto acierta exacto ≈ 48 %; el dinero, la cuenta y la factura cuadran siempre, el departamento lo corrige quien revisa. Lo escrito solo queda marcado «SUITE (automático)» para encontrarlo (`[CB.113]`). Llegar a cero: la unidad declarada al cargar (anexo FCO) |
| Permisos de Kepler por sucursal (el GRANT del gasto, como en comisiones) | Sistemas | `ops/prod/kepler-grants/pgp123_comprobacion_gasto.sql` |
| El gasto abona al acreedor en 203 y su pago carga 201 (136 de 240 compras): el 203 del acreedor no se salda con el pago | Contabilidad | se reporta; la Suite copia lo que hace Kepler hasta que Contabilidad diga otra cosa |

---

## 6b. La segunda vuelta: cada tarjeta con su dueño, y la misma pantalla para Contabilidad (pedido 2026-12-30)

**El pedido, con las palabras de Edgar:** *«necesito que desarrollemos más este módulo […] mejorar qué tarjeta es cada
una, la sucursal y quién la tiene. Separar la información para mantener accesibilidad y hacer el proceso 100 %
automático. Esta interfaz tiene que servir tanto a Finanzas como a Contabilidad. Menciona Contabilidad que para generar
la póliza únicamente tiene que venir facturado a nombre del RFC de la sucursal y que cuadre débito con débito y crédito
con crédito. […] investiga si todo lo que digo es verdad»*.

### Lo medido (prod, sólo lectura, 2026-12-30; cargos del 1-nov al 30-dic)

| Afirmación | Veredicto | Evidencia |
|---|---|---|
| Falta saber qué tarjeta es, su sucursal y quién la tiene | **Cierto** | 28 tarjetas y ningún catálogo. 17 las usa una sola sucursal y 11 dos o más. Quién la trae no está en ningún sistema; el texto que teclea Finanzas en Kepler nombra la ruta o el camión en varias (5 son de las rutas 501–505) |
| La factura va al RFC de la sucursal | **Falso** | Las 9 sucursales facturan con un solo RFC: es el receptor de todas las recibidas desde octubre. ⚠️ Una factura hecha a otro RFC no nos llega: se ve igual que «sin factura» |
| Débito con débito, crédito con crédito | **Cierto** | La forma de pago del CFDI es «28» (débito) en 562 de 563 compras con factura única. Contabilidad dejó fuera del pago una factura «04» y una «01» que venían en la misma póliza. Si se refiere a cargos = abonos, también: 109 de 109 |
| Con eso basta para la póliza | **Incompleto** | También hace falta: mismo comercio y mismo importe que el banco, y separar IVA, base y la parte que no paga IVA. Con esa regla se reproducen **76 de 80** pólizas de combustible a menos de $1 (placebo: 0). La sucursal no va en la póliza. Lo que no tiene factura también se asienta, como no deducible |
| 100 % automático | **Hoy no** | Desde el 8-dic: 178 de 306 las escribió sola la Suite, 70 las pidió una persona con vale, 1 se tecleó en Kepler y 57 esperan o están detenidas |

⛔ **Corrige a §2:** las casetas **sí traen factura**. El banco imprime el RFC de la operadora de la terminal y factura la
concesionaria, con otro RFC, varios cruces por factura y de 3 a 7 días después. Casando cada cruce con su **renglón** del
XML: **134 de 150** (placebo +$7: 0). La pantalla dice de 40 de ellas «la factura no ha llegado», y ya está.

⛔ **La Suite anota «04» (crédito) en los 285 gastos que ha escrito, y la tarjeta es de débito** (`FORMA_PAGO_TARJETA`).
Kepler no tiene ni un gasto con «28» desde noviembre: **NO MEDIDO** si lo acepta.

⛔⛔ **1 de enero:** el catálogo de proyectos de Kepler (`kdcp`) tiene **0 proyectos de 2027 en las 9 bases**, y la regla
del año rechaza los de 2026. Sin ellos no se escribe ni una compra con tarjeta (ni ninguna otra solicitud de gasto).

**De las 100 que esperan, 63 ya tienen su factura:** 40 casetas y 23 cargas repetidas del mismo importe (N compras y N
facturas del mismo comercio, que se aparean una a una por fecha).

### Ficha (tamaño: **grande**, escribe en Kepler y lo usan dos áreas)

| | |
|---|---|
| **Acto** | Que cada compra con tarjeta quede con su tarjeta, su factura y su póliza sin que nadie la teclee |
| **Quién** | Finanzas resuelve lo que falta; Contabilidad revisa y saca la póliza. Escritorio |
| **Heredado** | `proponerCompra` exige que la factura sea del mismo RFC y del mismo total: la caseta rompe las dos. El puente de ContPAQi (`[CP.8.87]`) ya arma el gasto con factura; el IEPS de la gasolina va aparte, como lo hace Contabilidad |
| **Rebanadas** | R1 facturas que ya están y no se ven (casetas, repetidas) y la forma de pago real · R2 catálogo de tarjetas con vigencia y la vista «Por tarjeta» · R3 la vista «Para póliza» de Contabilidad · R4 tarjetas de crédito, cuando se suba su estado de cuenta |
| **Decisiones** | DTJ6–DTJ9, abajo |
| **Firma de Edgar** | **2026-12-31**: *«sí, empieza con las 63 facturas y débito/crédito»*. Arranca R1 (`[CB.114]`) |

| # | Decisión | Recomendación | Estado |
|---|---|---|---|
| **DTJ6** | ¿Quién dice quién trae cada tarjeta y avisa cuando cambia de manos? | Finanzas confirma una vez las 28, ya prellenadas con lo que dice Kepler; cada cambio lleva fecha | ✅ Edgar, 2026-12-31: como se recomendó |
| **DTJ7** | ¿Qué pasa con la compra que nunca tuvo factura? (es DTJ1 con fecha) | Espera hasta el cierre de su mes y sale como no deducible, que es lo que Contabilidad hace hoy | ✅ Edgar, 2026-12-31: como se recomendó |
| **DTJ8** | ¿La póliza sale sola hacia ContPAQi o Contabilidad la aprueba? | Contabilidad la aprueba el primer mes; después, sola si pasa los cuatro cuadres | ✅ Edgar, 2026-12-31: como se recomendó |
| **DTJ9** | ¿Entran las tarjetas de crédito? De ellas sólo se ve el pago, no cada compra | Sí, pero al final: falta subir su estado de cuenta | ✅ Edgar, 2026-12-31: como se recomendó |

### Ficha de pantalla y maqueta (2026-12-31)

Maqueta navegable, privada de Edgar: <https://claude.ai/artifact/8n58noaQN2WgG6BBeSLf1w>. Son tres pestañas, una por
tipo: **Por resolver** (`bandeja`), **Tarjetas** (`catalogo`) y **Pólizas** (`bandeja` de Contabilidad).

1. **Ve, en orden:** Finanzas, las compras que esperan su respuesta, la más vieja primero, y al lado la pregunta que falta;
   Contabilidad entra a las pólizas listas.
2. **No ve:** lo que se escribe solo, lo que espera su factura y lo que el banco no identifica; cada uno a un clic, con su conteo.
3. **Alcance:** toda compra dice tarjeta, unidad y sucursal en su renglón; todo total se abre a sus renglones.
4. **Ligas:** cargo del banco → factura → Kepler → póliza, siempre a la vista en el detalle.
5. **Le toca:** sí, reemplaza la vista de hoy. ContPAQi sigue siendo el registro.
6. **Sigue:** lo que Finanzas confirma le aparece a Contabilidad en Pólizas; lo que Contabilidad detiene regresa a Finanzas.
7. **Distinto:** factura que dice crédito o «por definir», compra sin factura, comercio sin acreedor, tarjeta de varias
   unidades, Kepler sin presupuestos del año. Cada caso tiene respuesta en la misma pantalla.
8. **Mejora:** compras que esperan a una persona, de **100 a 21** (64 se escriben solas y 15 esperan su factura).

⚠️ La propuesta de hoy manda a «Combustibles ventas» compras de baterías y láminas, porque es lo más frecuente de esa
tarjeta: con un comercio sin acreedor, qué se compró **se pregunta**, no se propone.

### R1 (`[CB.114]`, 2026-12-31): qué quedó programado, y lo que se encontró al hacerlo

**Estado: 🚀 en `main` (`f50587743`, 2026-12-31).** Medido contra `pg-prod` en sólo lectura con el código real.

| Pieza | Qué hace | Medición |
|---|---|---|
| Facturas de casetas | Lee cada cruce del XML y lo casa por caseta, día (±1) e importe | De las que esperan: 39 de 54 encuentran su factura; las otras 15 no tienen |
| Cargas de importe repetido | Las aparea sólo si hay tantas facturas como compras, sin contar las que se pagaron de otra forma | 19 de 25 |
| Total reconocido | Sobre las 96 que esperaban al 31-dic | de **4 a 63** (59 nuevas) |
| Débito con débito | La cuenta de banco escribe «28» en `c90`; un tipo de cuenta desconocido no se escribe | Kepler tiene «28» en su catálogo en las 9 bases y lo usa en otros documentos; **en un gasto, NO MEDIDO**: la primera escritura es el canario |
| Candado del gasto doble | No se escribe la compra si su factura ya tiene un gasto vivo; tampoco la confirma una persona | ver abajo |
| Lectura | La consulta de pagos por gasto dejó de ser un ciclo anidado | de 4.2 s a 3.1 s, mismo resultado en 847 de 847 |

⛔⛔ **Gastos dobles.** De las **285** compras que la Suite ya escribió en Kepler, **221 tienen otro gasto vivo por la misma
factura** (84 por UUID, 137 por el folio en la referencia), y en **82 los dos están pagados**. Placebo con folios inventados:
0 de 285, dos veces. Ningún gasto de Kepler frena a más de una compra.

- **De dónde salen:** la misma compra entra por dos puertas. La tienda captura su **vale** y la tarjeta escribe la **suya** al
  subir el estado de cuenta. Casi todos los otros gastos son vales de la Suite, no capturas en Kepler.
- **62** ya existían cuando la Suite escribió: ésos los frena `[CB.114]`. **159 llegaron después**, con mediana de 4 días y
  máximo de 14 desde la compra: ésos sólo los frena el candado del lado del vale (`[CB.115]`).
- ⭐ **El dinero no salió dos veces del banco**: de los 80 pagos dobles que se pueden comparar, 76 tienen **un** solo cargo por
  ese importe y 4 son importes redondos que no se dejan distinguir. Lo duplicado es el gasto y el pago en Kepler: infla el
  gasto y baja el saldo de la cuenta de la tarjeta en libros.
- ⚠️ De las 63 reconocidas, **32 ya tienen su gasto**: a 19 les falta sólo el pago (`[CB.116]`), 12 ya aparecen pagadas y 1 tiene sólo la solicitud. Sin nada pendiente
  quedan **17**, que se escribirían solas el día que esto salga.

⛔ **Corrige a lo anterior de esta sección:** no son 63 facturas nuevas sino 59; y el «64 se escriben solas» de la maqueta ya no
vale: contaba como listas compras cuyo gasto ya existía.

**Lo que decidió Edgar (2026-12-31)**, a las cinco preguntas que dejó lo anterior: *«no pauses, sube lo programado a prod., sí, el
gasto lo escriba kepler. 5. eliminamos nosotros los pagos dobles»*. O sea: la escritura automática sigue encendida; el vale lleva el
mismo candado; si el gasto ya está en Kepler, ése se queda y la Suite sólo registra su pago; y los gastos dobles que ya
existen los cancela su equipo en Kepler: la Suite no los toca.

### El candado del vale (`[CB.115]`) y sólo el pago (`[CB.116]`), 2026-12-31

| Pieza | Qué hace | Medición (prod, sólo lectura, con el código real) |
|---|---|---|
| Candado del vale | Al pedir un vale con factura o ticket, y otra vez antes de escribirlo en Kepler, se niega si la tarjeta ya registró esa compra, y dice qué gasto es. Con UUID decide el UUID; sin él, el acreedor y el folio del ticket. **La salida:** elegir la factura del SAT de la otra compra | De 1,300 vales vivos frena 213, y a 94 los habría frenado al capturarlos; placebos de folio y de acreedor: 0. Contesta en 0.1 s |
| Vales sin UUID, del lado de la tarjeta | La tarjeta ya ve también el vale que sólo dice el folio del ticket | 11 de los 221 dobles eran así y nadie los veía |
| Sólo el pago | La bitácora nace con la solicitud y el gasto que ya estaban y `confirmed_by_name = 'SUITE (sólo el pago)'`; la pasada llama sólo al escritor de pagos, en la sucursal del gasto | 17 compras; el saldo en Kepler (`kdxe`) alcanza en todas |
| Casetas | Un gasto por la factura entera y un pago por cruce, como ya lo hace Finanzas | Si una persona ya abonó ese mismo importe, no se paga solo: puede ser el de ese cruce |

- ⛔ **No se paga solo** con otro importe (al menos 4 vales traen el IVA sumado dos veces), con otro acreedor, si hay dos gastos por
  la misma factura, si el gasto no trae renglones en el ODS (2 compras) o si alguien lo pagó antes de su turno: se cede.
- ⚠️ **Lo que falta:** 12 cruces de caseta siguen en la bandeja aunque su gasto ya está pagado. Hay varios cruces iguales el mismo
  día y el pago se casó con el otro; la compra hermana debería tomar la factura que queda libre. No se escribe nada con ellos.
- ⛔ **Año nuevo:** el escritor de pagos rechaza un pago de otro año, porque los acumulados de Kepler (`kdxg`, `kdc126`) son del año en
  curso. Una compra de diciembre que se escriba en enero deja su gasto y espera su pago a mano.

**Presupuestos de 2027 (medido otra vez el 2026-12-31):** Kepler ya tiene 42 proyectos de 2027 en cada una de las 9 bases. De los
24 que usan las compras con tarjeta falta **uno**, el `2-69-27-02`, en la 00 y la 06.

### R2 (`[CB.118]`, 2026-12-31): qué tarjeta es cada una, de qué sucursal y quién la trae

El pedido: *«sigue con qué tarjeta es cada una, sucursal y quién la tiene»*. Medido en `pg-prod`, sólo lectura, con el código real:

| Pregunta | Quién la contesta hoy | Medición |
|---|---|---|
| Qué unidad o ruta es | El texto que Finanzas teclea en el gasto de Kepler | De 28 tarjetas, 8 nombran una sola y se propone; las demás nombran varias o ninguna: se dice cuáles y no se elige |
| De qué sucursal | La sucursal de sus gastos en Kepler | 23 con 9 de cada 10 gastos o más en una; las otras 5 no se eligen solas |
| **Quién la trae** | **Ningún sistema.** `logistics.vehicle_assignments` está vacía | Se pregunta siempre; nunca se propone |

- **De dónde salen las tarjetas:** de la descarga del banco. Una nueva aparece sola con su primera compra; nadie las da de alta.
- **Qué se guarda:** `finance.bank_card_assignments`, un tramo por vigencia: qué es, sucursal, quién (su clave de nómina; el nombre sólo
  si no está en ella, o «se queda en la sucursal») y desde qué día. La base no deja dos dueños el mismo día, ni un número de
  tarjeta completo, ni editar o borrar lo confirmado: un cambio cierra el tramo y una corrección lo anula.
- **Qué cambia en las compras:** la sucursal confirmada manda sobre la deducida, y el reparto que se propone sólo se copia de gastos de esa
  sucursal y de cuando la tarjeta ya era de esa unidad. Una compra vieja conserva lo que valía ese día. Sin nada confirmado, todo queda igual.
- **Qué avisa:** la tarjeta que se usó después de su baja, y la de quien ya es baja en la nómina, salen primero.

**Ficha de pantalla** (`/finanzas/bancos?view=tarjeta&lista=tarjetas`, tipo `catalogo`):

1. **Ve, en orden:** cuántas faltan por confirmar; luego las que tienen un aviso, las que faltan (la más usada primero) y las confirmadas.
2. **No ve:** los tramos anteriores ni la baja; están en la ventana de cada tarjeta.
3. **Alcance:** un solo buscador (4 dígitos, unidad, sucursal o persona), orden por columna, total de lo que se ve y la búsqueda en la dirección.
4. **Ligas:** desde una compra, «Decir quién la trae» abre su tarjeta y regresa a la misma compra con lo que ya se había elegido.
5. **Le toca:** sí; la tarjeta es de Finanzas. Los vehículos siguen en Logística.
6. **Sigue:** lo confirmado aparece en cada compra; al guardar se ofrece la siguiente por confirmar.
7. **Distinto:** paga varias unidades, la trae alguien fuera de la nómina, cambió de manos, se escribió mal, se perdió o se volvió a usar.
8. **Mejora:** tarjetas con dueño confirmado, de **0 a 28**.

**NO MEDIDO:** cuánto tarda Finanzas en confirmar las 28, y si el reparto automático sube al confirmarlas.

---

## 7. Definición de Terminado

- [ ] Métrica de la cabecera remedida un mes después del encendido
- [ ] Cada capa verificada o declarada NO MEDIDA
- [x] El escritor ejercido contra una base real — ensayo con `ROLLBACK` verde en la 00 y la primera pasada real: 86 de 86 (2026-12-07)
- [x] Toda compuerta nueva rota a propósito una vez — los candados de la entrega, del reintento y del pendiente dan rojo al quitarlos
- [x] Ningún primitivo nuevo fuera de `libs/`: la cadena es la de `[CB.62]` y la escalera de reintentos, la suya
- [ ] Tracker + `03_LOG_REVISIONES.md` + roadmap de `CLAUDE.md` al día
- [x] En prod y encendido — desde el 2026-12-07, escribiendo solo con cada carga del estado de cuenta

---

## 8. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-07 | Edgar: *«sigue tú con lo tuyo de automatizar todo lo que salga de los estados de cuenta»* y *«sí, sigue con las compras con tarjeta»*. Se mide qué sigue tecleando una persona de lo que trae el banco, y el tercer montón son las compras con la tarjeta de BanBajío. C0 (§2): 407 compras en noviembre, 338 de una persona; el comercio viene en el concepto (98 %) y dice su acreedor (97.6 %); la tarjeta dice la sucursal (95.8 %); la factura del comercio existe en 84 % (placebo 3 %). Se plantean DTJ1–DTJ4 | Edgar · Claude |
| 2026-12-07 | `[CB.110.1]`: el gasto no guarda el UUID (0 de 244), pero la referencia que teclea Finanzas nombra la factura en 56 % (placebo: 1). Ninguna factura ampara varias compras (0 de 42): DTJ2 pasa a «una compra = un gasto». ⛔ El reparto entre departamentos (40 % de los gastos, hasta en un solo ticket) no se deriva: depende de la unidad y el viaje, la tarjeta no es de una unidad (15 de 27 cargan 6 o más) y ninguna fuente pasa del 72 %. Se plantea DTJ5 | Claude |
| 2026-12-07 | Edgar decide **DTJ5** como se recomendó (*«sigue con DTJ5 como recomiendas»*): la Suite arma la compra entera y propone el último reparto de esa tarjeta y ese comercio; una persona lo confirma o lo cambia y la Suite escribe. Para llegar a cero, la unidad por carga (anexo FCO). C1 (`[CB.111]`) arranca | Edgar · Claude |
| 2026-12-07 | `[CB.111]` 🧪: medida la forma exacta de lo que teclea Finanzas (§2: sin IVA, siete conceptos, solicitud espejo, pago «TARJETA» 201/102) y escrito el armador como funciones puras: lee la compra del renglón (sólo los últimos 4 de la tarjeta), propone sucursal, acreedor, factura y reparto, y arma el plan **sólo** desde una confirmación. 26 pruebas; los candados del reparto rotos a propósito dan 3 rojos. Hallazgos: el catálogo de acreedores de Kepler no trae el RFC de 197 de 340 compras, y el pago carga 201 aunque el gasto abone 203 (136 de 240) | Claude |
| 2026-12-07 | `[CB.112]` 🔨: la sombra con el armador real (§2) da **45.6 % de compras sin un solo cambio** con dos semanas de historia (33 % con menos); el reparto es el cuello. La política del reparto pasa a «lo más frecuente, con respaldo de la tarjeta» (53 aciertos contra 47 del último). Como en comisiones, el plan propio del armador se reemplaza por `entregasDeLaCompra`: lo que reciben los tres escritores que ya existen, que sacan del catálogo de Kepler la cuenta, el acreedor y la póliza. La lectura de C2 corre contra prod y cuadra con la sombra. Hallazgo: Finanzas pone forma de pago efectivo o vales a compras con tarjeta | Claude |
| 2026-12-07 | `[CB.112]` 🧪: la pasada, en código y probada, **apagada**. Una persona confirma el reparto (DTJ5) y la confirmación misma despierta al oyente del worker, que escribe la compra en el minuto —solicitud, gasto y pago con los escritores de comisiones— sin botón ni reloj. Confirmar corre la misma validación que el escritor, así que lo que no podría escribirse se corrige al confirmar y no días después. Contra Postgres real, 44 de 44 con el payload de la pantalla. Hallazgos: la lectura pasaba un arreglo `readonly` a `knex.raw` y no tipaba (lo vio el chequeo de tipos antes de empujar); y en enero el reparto propuesto traerá el proyecto del año anterior, que el armador rechaza (§6). Clave propia, `FINANCE_BANK_COMPRA_TARJETA_CONFIRMAR`, a Tesorería, Finanzas y Finanzas operativo: 23 personas | Claude |
| 2026-12-07 | `[CB.112]` en prod, apagada (`7a0d349ec`), y **el ensayo con `ROLLBACK` verde en la 00** (Edgar lo autorizó): Kepler acepta la solicitud de una compra real tal como la arma la Suite —acreedor del comercio, concepto 078 → 611-006, forma de pago `04`, la serie y el folio de la factura, el renglón AMPARA— y el pago «TARJETA» desde 4166 resuelve su cuenta de tesorería y su póliza E. ⚠️ Para Contabilidad: el pago carga la 201 y la CxP de estos gastos va muchas veces a la 203 (C0: 136 de 240); la póliza del gasto de la Suite la mostrará el canario | Edgar · Claude |
| 2026-12-07 | Edgar: *«encendamos todo y pongamos un tope de 100 por día y por sucursal»*. Encendido: el freno global en el secreto, los nueve interruptores con tope 100 y DTJ3 (la 4166 desde el 1-nov). El worker corre la pasada («0/0 escritas»). No escribe nada hasta que una persona confirme, y confirmar necesita su pantalla: `[CB.113]` es lo siguiente | Edgar · Claude |
| 2026-12-07 | Edgar cambia DTJ5: *«que se escriba sola y la gente solo revisa que esté bien»*, *«sin intervención»*. La pasada confirma sola la propuesta completa y la escribe en la misma vuelta; lo que tiene un pendiente espera. Simulado en prod: 86 compras (≈ $137 mil) se escribirían solas en 00, 06, 07 y 08, y 62 esperan. Medido antes, para Contabilidad: la póliza del gasto de la Suite abona la 201 o la 203 según el acreedor y el pago carga siempre la 201 (68 de 245 gastos de la Suite a acreedores de gasto abonan 203); una persona produce lo mismo (43 casos), así que no frena | Edgar · Claude |
| 2026-12-07 | 🚀 Desplegado (`5f7722fbc`) y encendido el dial automático. El motor escribió solo **86 de 86 compras ($137,157.92 con IVA)** en 00, 06, 07 y 08, cero rechazadas; 62 esperan a una persona. Medido después: 36 de los 86 gastos abonan la 203 y su pago carga la 201 (para Contabilidad) | Edgar · Claude |
| 2026-12-07 | Edgar fija la regla de PROCESO (*«sólo de aquí a que se suben los estados de cuenta en automático»*, *«basémonos en la ingeniería o en el proceso y no en los resultados»*): **el motor trabaja sobre lo que entra por la descarga automática del estado de cuenta** —para la 4166, desde que la cuenta usa el banco, el 1-nov— y nada más. Lo anterior no entra por diseño, no por lo que se haya medido de ello; el proceso de antes (la captura de Finanzas) es el que responde por su periodo | Edgar · Claude |
| 2026-12-31 | Edgar firma la ficha del §6b: *«sí, empieza con las 63 facturas y débito/crédito»*. `[CB.114]` 🧪: la Suite reconoce 59 facturas más, escribe «28» y no duplica un gasto que ya existe. Al hacerlo se encuentra que 221 de las 285 compras escritas tienen otro gasto vivo por la misma factura: la compra entra por dos puertas, el vale y la tarjeta. Quedan para decidir `[CB.115]`–`[CB.117]` y la pausa de la escritura automática | Edgar · Claude |
| 2026-12-31 | Edgar contesta las cinco: no se pausa, `[CB.114]` sube a prod (`f50587743`), sí al candado del vale, se queda el gasto que ya está en Kepler y su equipo cancela los dobles. `[CB.115]` y `[CB.116]` 🧪: contra Postgres real, 20 de 20, y los cuatro sabotajes salen en rojo. Hallazgo antes de empujar: la primera consulta del candado del vale tardaba 51 segundos con los datos de prod, y ninguna prueba con datos inventados lo veía; quedó en 0.1 s | Edgar · Claude |
| 2026-12-31 | `[CB.114]`, `[CB.115]` y `[CB.116]` en prod (`e4afa0cc2`): 17 compras escritas con «28» y 17 pagos solos, todos vistos en Kepler; la lista de los 222 gastos dobles, entregada (`[CB.117]`). Edgar pide R2 y se programa `[CB.118]`. Hallazgo: ningún sistema dice quién trae cada tarjeta, y las que más se usan pagan varios camiones; por eso «qué es» es un texto que confirma una persona y no una liga a un vehículo | Edgar · Claude |
