# Fase CSU · Anexo TF — Los tickets que ninguna factura cubrió

> Anexo de [`FASE_CSU_CORTES_SUCURSALES.md`](FASE_CSU_CORTES_SUCURSALES.md), hermano del
> [anexo FB](FASE_CSU_ANEXO_FACTURA_AL_BANCO_2026-11-26.md): FB sigue el **dinero** del corte al banco; TF cierra el
> **documento**, que todo ticket de contado termine en una factura y su venta en la contabilidad de Kepler. Método:
> [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md). Pedido de Francisco, 2026-12-01, con capturas de Kepler ›
> POS › Facturación No Fiscal › Alta de factura directa: *«MODULO DE CONVERSION MASIVA DE VENTAS DE CONTADO EN ALTA DE
> FACTURA DIRECTA UD1201 ANALIZA ESTE PROCESO PARA HACERLO DESDE LA SUITE MASIVAMENTE»*.

```
OBJETIVO: Que ningún ticket de contado se quede sin factura: la Suite encuentra la venta de mostrador que ninguna
          factura viva cubre y la convierte en Kepler a factura no fiscal (UD1201) con la fecha del ticket, igual que
          hoy lo hace una persona ticket por ticket; lo que no se puede convertir se ve con su causa.
MÉTRICA 1 (rezago): tickets CONTADO con más de 3 días que ninguna factura viva apunta (el mismo criterio con que
          «Documentos previos» de Kepler los ofrece: 17 de 17 visibles y 6 de 6 ocultos)
          HOY (2026-12-01, 14:00, la red): 2,332 convertibles por $513,458.21 — 2,317 en tres días de la 03
          (13-mar, 25 y 26-abr); 5 que no cuadran ($2,988.54)
          → META: 0 convertibles con más de 3 días; los que no cuadran, en pantalla con su causa
MÉTRICA 2 (fidelidad con Kepler): facturas escritas por la Suite cuya huella (foto antes/después) es la de una
          conversión hecha en Kepler, y que Kepler sabe dar de baja
          HOY: la Suite no escribe UD1201; medida la huella de 3 conversiones y 1 baja hechas a mano (§3)
          → META: 100 %, probado en el canario (CSU.40) antes de abrir el lote
MÉTRICA 3 (trabajo a mano): HOY ticket por ticket, 1–5 por minuto (medido en ene–feb y el 1-dic) → los 2,332
          convertibles son 8–39 horas de captura → META: un día-sucursal en una confirmación
CAPA TOPE: C3
ÁREA:      Finanzas (Ingresos) — Cortes / Sucursales
DUEÑO:     Edgar (PM; dueño de CSU) · desarrollo: Francisco con Claude
ESTADO:    🔨 — D1, D2, D3 y D5 elegidas por Francisco el 2026-12-01 («continuamos construyendo y dejamos a Edgar los
           ajustes finales»); falta que Edgar las ratifique (D3 = escribir en Kepler un documento con póliza: ADR-129
           ⏳ propuesto). CSU.35, 37, 38, 39, 41 y 42 🧪 (C0–C3 en código, probados contra base real local y con
           prueba visual en 3 perfiles; nada encendido). La fila de CLAUDE.md y la tarjeta del Tablero PM las pone Edgar
           · 2026-12-10: CSU.46, los tickets de clientes con nombre (§8f) — ficha GRANDE, C0 medido; ✅ FIRMADA por Edgar el 2026-12-11
           · 2026-12-11: CSU.46 rebanada 1 (C0) en código, sólo lee: la consulta con nombre y su clasificador, arbitrados
           contra prod; sigue C1 (el armador). `c27` sigue sin descifrar
           · 2026-12-14: CSU.GL, la global de contado pedida desde la Suite y timbrada por Kepler (§8i) — ficha GRANDE;
           D1–D7 y R0 propuestas por Francisco; espera a Edgar. Reabre la D1 de este anexo y la DC de PDV
```

Medido en `pg-prod` (`system_identifier` 7688376744939610156), un usuario de sólo lectura, `BEGIN READ ONLY`, el 2026-12-01.
La huella de Kepler (§3) sale de fotos antes/después de las tablas replicadas alrededor de **3 conversiones**
(`UD1201-0000435`, `-0000436`, `-0000437`) y **1 baja** (`-0000436`) que Francisco hizo a mano en 8 Esquinas (`03`),
con **control nulo** (dos fotos seguidas: 0 cambios) y **control positivo** (10 cobros ajenos capturados en medio,
$354,269.75, detectados al centavo en `kdc126`). El universo, con
[`database/scripts/csu35-tickets-sin-factura-prod.js`](../../../database/scripts/csu35-tickets-sin-factura-prod.js)
(8 controles); las fotos, con los scripts de `C:\DEV\_tmp\conversion-ud12\` (fuera del repo; pasan al canario CSU.40).

## 1. En una pantalla

Un ticket de mostrador (`U-D-10`) **no lleva póliza**: en el catálogo `kdmm` el ticket no tiene cuentas y la
`U-D-12` sí (`115` clientes · `401-001` ventas POS · `205-001` IVA · `205-002` IEPS). La venta de mostrador entra a
la contabilidad de Kepler **cuando se factura**. Lo normal es la global del día (`U-D-6`): en la 03, unas 30 al mes
que cubren ~$4.4 M, casi toda la venta. Cuando la global de un día se cancela y no se vuelve a emitir, sus tickets se
quedan sin factura y sin póliza. Hoy se arreglan a mano: Alta de factura directa → cliente CONTADO → «Docto previo» →
un ticket → ✔ → `UD1201-nnnnnnn`, uno por uno.

| Sucursal | Día | Qué pasó con la global | Tickets | Importe | Qué toca |
|---|---|---|---:|---:|---|
| 03 | 13-mar | 2 globales, las 2 canceladas, ninguna reemitida (tickets en `A`) | 765 | $163,883.49 | convertir |
| 03 | 25-abr | 2 canceladas, ninguna viva | 957 | $206,561.93 | convertir |
| 03 | 26-abr | 1 cancelada, ninguna viva | 595 | $141,895.37 | convertir |
| 03 | 15-ago | globales vivas que apuntan sus renglones; Kepler no cerró los tickets | 657 | $125,319.88 | nada: ya facturados |
| 03 | 26-ago | ídem | 99 | $21,429.84 | nada: ya facturados |
| 07 | 2-oct | ídem (la global tiene otra fecha) | 280 | $61,756.76 | nada: ya facturados |
| 08 | 2-oct | ídem | 524 | $295,275.66 | nada: ya facturados |

Los otros 15 convertibles son sueltos (02: 10; 03: 3; 01 y 06: 1). Las globales se capturan el mismo día (1,589 en
2026), al siguiente (83) o a los dos días (144); **ninguna después**: el módulo espera 3 días y nunca se adelanta.

## 2. Cómo cambió el pedido

| # | Lo que se pidió (cita) | Efecto |
|---|---|---|
| 1 | *«MODULO DE CONVERSION MASIVA … UD1201 ANALIZA ESTE PROCESO PARA HACERLO DESDE LA SUITE MASIVAMENTE»* | Análisis: qué escribe Kepler y cuánto hay |
| 2 | *«d1, no toca factura global se concilia vs caja general el ingreso, d2, fecha del ticket para eso estamos implementado este modulo para evitar rezagos que hoy estamos detectando, d3, lo creamos»* | D1–D3 elegidas (§6) |
| 3 | *«desde que se implemento la trazabilidad del ingreso desde los cortes dejo de generar cuentas por [cobrar] en las facturas ud12, perseguimos el cobro en el corte»* | Explica el cambio de `kdue` en octubre (§5, #3) |
| 4 | *«docto previo desconozco, dime como y revisamos la prueba, y validamos a y n»* | Pruebas en Kepler (§3); `A` y `N` validados (§5, #2) |
| 5 | *«adelante comienza»* | Este anexo, ADR-129 y CSU.35 |
| 6 | *«prueba p6 … d5 copia los importes, continuamos construyendo y dejamos a edgar los ajustes finales»* | P6 tiró la hipótesis de «Docto previo» y dio el testigo verdadero (§5, #4–#5); D5 firmada |

## 3. Lo que escribe Kepler — la huella medida

**Alta** (3 de 3 conversiones, y la regla de columnas sobre 434 pares factura–ticket de la 03):

| Tabla | Qué escribe | Regla medida |
|---|---|---|
| `sqliov` `KFUD1201.NN` | el contador avanza | `c4` = el siguiente folio (436 → 437 → 438). ⚠️ La pantalla muestra otro contador (`.02` = 526): el folio que se ve antes de guardar **no** es el que se guarda |
| `kdm1` (nueva) | **clon del ticket** | 171 columnas iguales; cambian siempre las mismas 30: `c4`=12 · `c6` folio · `c9` fecha del documento (D2: la del ticket) · `c19`–`c21` `0` · `c31` `Fac` · `c33`–`c35` dirección del cliente · `c36`–`c39` = `D`, 10, caja, folio del ticket · `c41` 2000-01-01 · `c42` = total · `c43` `N` · `c44`, `c62` vacíos · `c63` `UD1201-` · `c67` usuario · `c68` fecha de captura real · `c69` hora · `c80`, `c83`–`c85`, `c87`, `c88`, `c97` vacíos. Importes `c14`/`c15`/`c16`: Kepler los recalcula; la Suite copia los del ticket (D5) |
| `kdm2` (nuevas) | clon de cada renglón | 58 columnas iguales en 4,196 de 4,196; `c19`=`D` · `c20`=10 · `c21` caja · `c22` folio · `c23` renglón del ticket · `c24` = `c31` = cantidad · `c32` fecha del documento · `c50` = **costo estándar de la ficha (`kdii.c77`) vigente al escribir** (CSU.36) |
| `kdm1` del ticket | lo cierra | `c42` → 0 · `c43` → `F` |
| `kdm2` del ticket | baja lo pendiente | `c24` → 0 en cada renglón (sin la foto no se habría visto) |
| `kdc2AAMM` del mes de `c9` | la póliza | tipo `D`, número = MAX+1 del mes y tipo (8 en diciembre; **272 en marzo** para la de fecha 13-mar): `115` C total · `205-001` A IVA · `205-002` A IEPS · `401-001` A subtotal; los renglones en cero no se escriben; `c23` = `0` |
| `kdc126` | los acumulados | cada cuenta **y su mayor** (`401`, `205`), en el mes de `c9`, en los dos juegos de columnas — al centavo |
| no toca | `kdue` · `kdij` · `kdm5` · `kdcn26` | `kdij`: el ticket ya descargó el inventario. `kdue`: hasta septiembre sí (264 de 264 en ene–feb), desde octubre no |

**Baja** (`UD1201-0000436`):

| Tabla | Qué hace |
|---|---|
| `kdm1` de la factura | `c43` → `C`, `c14`/`c16`/`c42` → 0, `c69` → hora de la baja |
| `kdm2` de la factura | **borra** los renglones |
| `kdc2AAMM` | **borra** la póliza (no hace póliza de reversa) |
| `kdc126` | resta lo que había sumado |
| el ticket | `c42` → total, `c43` → `A`, `kdm2.c24` → cantidad |
| `sqliov` | el folio no se reutiliza |

⛔ **NO MEDIDO:** lo que Kepler escriba en tablas que no se replican al ODS (bitácoras u otras). El canario (CSU.40)
lo cubre leyendo el servidor de la sucursal antes y después.

## 4. El universo y el trabajo

| | Tickets | Importe | Qué es |
|---|---:|---:|---|
| **Universo**: CONTADO en `A`/`N` con saldo (14:00) | 5,707 | — | todo lo que Kepler tiene abierto |
| Recientes (menos de 3 días) | 1,810 | ~$750 K | su global todavía puede salir: **no es trabajo** |
| **Convertibles** (ninguna factura viva los apunta, cuadran) | **2,332** | **$513,458.21** | **el trabajo** |
| Ya facturados (una global viva apunta todos sus renglones) | 1,560 | $503,782.14 de saldo fantasma | nada que convertir: **es una inconsistencia de Kepler** (§9) |
| Parciales | 0 | — | hoy no hay; la clase existe por si aparece |
| No cuadran | 5 | $2,988.54 | renglones ≠ total (falta un renglón de $15.77 o $31.55) |
| Sin costo estándar (CSU.35c, medido el 2026-12-04) | 5 | $908.44 | cuadran y ninguna factura los cubre, pero un producto no tiene `kdii.c77` en la ficha de la 03 (`40216`, sin ficha en ninguna sucursal; `17178`, sólo en la 07): **antes contaban como convertibles** y el escritor los rechazaba ya confirmados |

**Re-medido el 2026-12-04** (`csu35-tickets-sin-factura-prod.js`): convertibles **2,259 / $399,459.27** (13-mar 746, 25-abr
938, 26-abr 561). Bajaron desde el 1-dic porque en Kepler se siguió convirtiendo a mano; las cifras de la tabla son del
1-dic salvo la fila de CSU.35c.

⛔ **No citar** las cifras de la mañana (3,898 por saldo, $1,020,375.65; 3,705 por `c24`, $937,979.24): las dos
incluyen tickets que ya están en una global, y convertirlos los facturaría dos veces (§5, #5).

## 5. Lo que creíamos y cayó

| # | Lo que decía | Lo que midió prod |
|---|---|---|
| 1 | El saldo del ticket dice qué falta facturar | 1,560 tickets con saldo completo y estado `N` ya están en una global viva |
| 2 | El estado del ticket no es señal (`ERP_KEPLER` §3.d) | `A` = estuvo en una factura que se canceló y no se reemitió (los 3 días `A` de la 03: 1–2 globales canceladas y 0 vivas; la baja de `0000436` dejó su ticket en `A`). `N` no basta: hay `N` sin factura y `N` ya facturados |
| 3 | La `UD1201` lleva cartera (`kdue`) | Hasta septiembre (264 de 264); desde octubre no (1 de 79). Francisco: desde la trazabilidad por cortes, el cobro se persigue en el corte |
| 4 | «Docto previo» oculta los días con global viva (hipótesis de la mañana) | **Cayó con P6**: 5 tickets de días con global sí aparecen. Lo que hace: **oculta el ticket que una factura viva apunta** — 17 de 17 visibles sin factura, 6 de 6 ocultos con factura |
| 5 | `kdm2.c24` (pendiente de facturar) es el testigo del renglón | **No lo es**: `UD1002-0045164` tiene sus dos renglones en la global `0000374` y `c24` sigue pendiente. Clasificar por `c24` daba 3,705 convertibles; 1,373 ya estaban facturados (~$428,879). El testigo es la factura viva que apunta al renglón |
| 6 | La global tiene la fecha de sus tickets | Las del 2-oct de la 07 y la 08 tienen otra fecha; por eso se buscan a ±5 días (medido −2…+1) y un control sin ventana verifica que no se pierda ninguna |
| 7 | El folio de la pantalla es el que se guarda | Mostraba 526 y guardó 436 |
| 8 | Una fecha de marzo choca con un periodo cerrado | Kepler aceptó `0000437` con fecha 13-mar: póliza 272 de marzo y `kdc126` de marzo |
| 9 | La factura copia los importes del ticket | Kepler los recalcula: en ene–feb el total fue igual al del ticket en 36 de 269 (centavos); el 1-dic, 3 de 3. La mejor regla probada acierta IVA e IEPS a la vez en el 58 % de 8,742. D5: la Suite copia los del ticket |
| 10 | La baja hace una póliza de reversa | Borra la póliza y resta de `kdc126` |
| 11 | La cuenta de ventas de la póliza es la del catálogo `kdmm` (`401-001` en las 9) | Con vendedor de ruta vecinal Kepler usa casi siempre `401-004` (01, 07, 08; algunas `401-003`); con piso, `401-001`. No es determinista y no está descifrada. En la 03, 80 de 80 = `401-001`: la v1 se enciende sólo donde está medido **Corregido el 2026-12-07:** la cuenta depende del CLIENTE, no de la sucursal ni del vendedor. Las `U-D-12` de CONTADO salidas de un ticket usan `401-001` en las ocho tiendas, sin excepción (01 143 de 143 · 02 312 · 03 822 · 04 86 · 05 196 · 06 82 · 07 68 · 08 124); `401-004` y `401-003` son de clientes con nombre, que este módulo no convierte. Por eso la v1 se abrió a las ocho tiendas (orden de Edgar); cada una pide su interruptor y los permisos en su Kepler |
| 12 | `c27` (la apertura) siempre se copia del ticket | Se copia si el ticket es de un día pasado (396 de 397) y queda vacía el mismo día (4,517 de 4,580). El módulo sólo convierte días pasados: el clon hace lo mismo que Kepler |

## 6. Decisiones

| # | Decisión | Opciones | Elegida / recomendación |
|---|---|---|---|
| D1 | ¿Global o no fiscal? | a) global (CFDI) · b) `UD1201` no fiscal | ✅ **b** — Francisco, 2026-12-01: *«no toca factura global, se concilia vs Caja General el ingreso»*. Falta que Edgar la ratifique · **2026-12-14: reabierta por CSU.GL (§8i)** — la conversión sigue siendo `UD1201`; la global se pediría desde la Suite y la timbraría Kepler |
| D2 | ¿Fecha de la factura? | a) hoy · b) la del ticket | ✅ **b** — Francisco, 2026-12-01. Consecuencia medida: la póliza nace en el mes del ticket (marzo y abril); Contabilidad necesita la lista de pólizas de meses pasados que escribió la Suite (CSU.41). ✅ **ratificada por Edgar, 2026-12-11**: la factura lleva **la fecha del movimiento**, no la de hoy. Los primeros días se regulariza lo atrasado —está contemplado— y después no quedan rezagos entre meses, así que la lista de pólizas de meses pasados es del arranque, no del régimen |
| D3 | ¿La Suite escribe en Kepler? | a) sí, con ADR-129 · b) sólo detectar | ✅ **a** — Francisco: *«lo creamos»*. ADR-129 ⏳ propuesto: lo ratifica Edgar |
| D4 | ¿Una factura por ticket o por día? | a) por ticket · b) por día («Partidas previas») | **a** (Claude, por medición): en 9,260 `U-D-12` de la red nunca hay más de un ticket, y la baja es por documento: 41 de 46 bajas fueron para darle CFDI a un cliente; con una por día, eso exigiría cancelar el día |
| D5 | ¿Importes de la factura? | a) los del ticket (lo cobrado) · b) recalcular como Kepler | ✅ **a** — Francisco, 2026-12-01: *«d5 copia los importes»*. ADR-129 declara la diferencia de centavos contra Kepler |
| D6 | ¿Convertir lo que «Docto previo» oculta? | — | **Retirada**: Kepler oculta justo lo que ya está facturado (§5, #4). La Suite convierte lo mismo que Kepler ofrece |
| D7 | ¿Quién convierte? | clave nueva (ADR-054), repartida al puesto que lo hace hoy | Edgar. La clave ya existe en el código (`FINANCE_CORTES_CONVERTIR`, CSU.41) y **no está repartida a nadie**; ver y la lista de pólizas usan `FINANCE_CORTES_VER`, que ya tienen 14 roles, Contabilidad entre ellos. Sin la clave repartida en prod el módulo no está entregado (regla 20) |
| D8 | Ya facturados y los que no cuadran | fuera de la v1, en pantalla con su causa | Claude: se ven y no se tocan; el saldo fantasma es de Kepler y una factura no lo arregla |

## 7. Qué NO incluye

- La factura global, el CFDI o el timbrado (D1). **CSU.GL (2026-12-14, §8i) propone pedir la global desde la Suite y
  que la timbre Kepler; espera a Edgar.**
- Clientes distintos de CONTADO: fuera de la 03, los tickets abiertos son casi todos de clientes con nombre.
  **CSU.46 (2026-12-10, §8f) propone incluirlos, con la UD1201 como resguardo; ✅ **firmada por Edgar el 2026-12-11** (D1–D8; D7 aceptada el 2026-12-11).**
- ~~Tickets recientes (menos de 3 días): los cubre la global del día.~~ Desde CSU.45 (2026-12-07, §8e) el ticket del día
  entra en cuanto su corte de caja está cerrado; sólo queda fuera el que trae una fecha posterior a hoy.
- Ya facturados, parciales y los que no cuadran (D8), ni el arreglo del saldo fantasma en Kepler (§9).
- Dar de baja desde la Suite: la baja sigue en Kepler; CSU.40 prueba que Kepler sabe dar de baja una factura de la Suite.
- El cobro (`U-A-5`) y el depósito: los sigue el anexo FB en el corte.
- Llevar las pólizas a ContPAQi (ADR-040): la Suite dice cuáles escribió y en qué mes.

## 8. El orden y las capas

| Orden | Item | Capa | Por qué ahí |
|---|---|---|---|
| 1 | **CSU.35** 🧪 los tickets que ninguna factura viva cubre, con su clase | C0 | sin universo medido no hay qué escribir |
| 1c | **CSU.35c** 🧪 un producto sin costo estándar se dice antes de confirmar | C0 | lo que el escritor rechazaría no se ofrece como convertible |
| 2 | **CSU.37** 🧪 qué muestra «Docto previo» | C0 | es el testigo de CSU.35 |
| 3 | **CSU.36** `kdm2.c50` (D5 ya firmada) | C0 | el clon no lleva una columna adivinada |
| 4 | **CSU.38** 🧪 el plan de una conversión reproduce lo que escribe Kepler | C1 | antes de escribir, el plan se compara contra lo medido |
| 5 | **CSU.39** 🧪 el escritor: una transacción por ticket, sin carrera | C2 | ADR-129 |
| 6 | **CSU.40** el canario: una factura de la Suite que Kepler sabe dar de baja | C2 | métrica 2, antes de abrir el lote |
| 7 | **CSU.41** 🧪 la cola por día-sucursal y la lista de pólizas por mes | C2 | el lote no va en una petición (ADR-092 regla 6) |
| 8 | **CSU.42** 🧪 la pestaña «Tickets sin factura» | C3 | con la skill `diseno` |
| 9 | **CSU.43** 🧪 marcar los tickets, validarlos y convertir sólo esos (§8c) | C1–C3 | pedido de Francisco (2026-12-05): convertir lo marcado, no el día entero |
| 10 | **CSU.45** 🧪 sin espera de tres días: el día en curso se convierte con su corte cerrado (§8e) | C0–C3 | pedido de Francisco (2026-12-07): *«el limitante ahora tiene que ser que estén en un corte»* |

El cuerpo de cada item, con sus criterios, está en el tracker (anexo TF de la fase CSU).

**C2, el lote (CSU.41 🧪):** `finance/cortes-sucursales/tickets-sin-factura` — `GET` los días de una sucursal por clase y
con lo que va de su conversión; `GET dia` simula un día (cada ticket con la póliza que escribiría el MISMO armador, y la
póliza del día sumada por cuenta) sin escribir; `POST confirmar` (`{sucursal, fecha}`) vuelve a correr CSU.35 y la
simulación y **encola** en la bitácora `finance.ticket_invoice_kepler_writes` (migración `20261201195541`, RLS, sin
`DELETE`); `GET polizas?mes=` es la lista de Contabilidad: lo escrito por mes contable, marcado si se escribió después de
ese mes. La escritura la hace **la pasada del worker** (`tickets-sin-factura.aviso.service.ts`, sin reloj: el aviso de
confirmar, y el primer `caja_fuente` de cada día retoma lo que el tope dejó en cola), un ticket por transacción, con el
interruptor `factura_no_fiscal` de la sucursal (nace sólo para la 03, **apagado y con tope 1**: el canario) y, tras
cualquier rechazo, pregunta a Kepler si la Suite ya lo había escrito (un `COMMIT` en duda se resuelve con su folio y su
póliza, sin escribir otra). Ver = `FINANCE_CORTES_VER` (Contabilidad ya la tiene); confirmar = **`FINANCE_CORTES_CONVERTIR`**,
clave nueva sin repartir (D7). **Probado contra base real local**
([`database/scripts/csu41-conversion-local.js`](../../../database/scripts/csu41-conversion-local.js), 40 de 40): el 26-abr
real de la 03 (595 convertibles), la migración real (idempotente, `down` y otra vez `up`), el servicio como `app_runtime`
bajo RLS y el escritor real contra un Kepler de prueba — apagado no reclama nada; tope 1 escribe uno (`UD1201-0000438`,
póliza 494 = MAX 493 + 1); una persona convierte un ticket a media cola y la Suite lo rechaza sin escribirle otro; dos
pasadas a la vez escriben 593 sin un solo ticket con dos facturas; el contador avanza 595; 594 pólizas con número
distinto; `kdc126` sube, cuenta y mayor en los dos juegos de abril, exactamente lo que suman las pólizas; Contabilidad ve
594 pólizas de abril marcadas de mes pasado. 8 mutantes, 8 en rojo.

**C2, el escritor (CSU.39 🧪):** `kepler-factura-no-fiscal-sink.adapter.ts` escribe una conversión en una transacción del
servidor de la sucursal, releyendo todo de Kepler con el ticket bloqueado. Probado contra una **base real local**
(`database/scripts/csu39-ensayo-local.js`: el estado de la 03 antes de la `UD1201-0000437`, reconstruido desde el ODS): el
escritor real escribe lo mismo que Kepler en cabecera, renglón, ticket, póliza 272, `kdc126` y contador; las pruebas
negativas y un mutante pasan. Lo que falta y es de Edgar: el ensayo en `md` (`…ensayo.spec.ts`, ROLLBACK) y los permisos
(`ops/prod/kepler-grants/csu39_factura_no_fiscal.sql`); después, el canario (CSU.40).

**C1 hecho (CSU.38):** `factura-no-fiscal.armador.ts` — `planFacturaNoFiscal` devuelve las columnas que se pisan
en el clon de la cabecera y de cada renglón, el cierre del ticket con lo esperado para el `WHERE`, la póliza y sus
movimientos de `kdc126` (con `kepler-contable`), o se niega con su motivo si algo no es lo medido. 15 pruebas con
`UD1201-0000437` real y 4 mutantes muertos. Contra prod (`database/scripts/csu38-plan-prod.js`): en **4,971
conversiones simples de la red desde octubre**, 238 de 288 comparaciones al 100 %, y lo demás se explica (parciales,
ediciones en pantalla, cambios posteriores, D5); en el universo de la v1 (`--v1`: CONTADO, ticket de 3 días o más,
completa) **282 de 288 al 100 % y las 6 restantes son los importes de D5**.

**C0 hecho (CSU.35 + CSU.37):** `libs/finance/src/lib/cortes-sucursales/tickets-sin-factura.ts` — dos consultas
derivadas sin copia (sin vista ni migración, como las del anexo FB) y un cruce puro: `SQL_TICKETS_SIN_FACTURA` (los
tickets con sus renglones), `SQL_FACTURAS_DE_LOS_TICKETS` (los renglones que apunta una global viva a ±5 días y los
tickets de los que nace una `U-D-5`/`U-D-12` viva), `armarTicketsSinFactura`, `clasificarTicket`,
`resumirTicketsSinFactura`. 21 pruebas, 5 mutantes muertos. En prod: 3.7 s la red (la pantalla pide por sucursal),
8 controles en verde, entre ellos la pantalla de Kepler y un control **sin ventana** (ninguna global viva de 2026 apunta
a los 2,332 convertibles). Lo que costó medirlo, para no repetirlo: en una sola consulta, buscar por llave en un mapa
jsonb de 413 mil renglones lo descomprime en cada búsqueda (más de 120 s); como arreglo de parámetros, `= ANY` usa hash.

## 8b. La pantalla (CSU.42) — los doce pasos, antes de la plantilla

Skill `diseno` §0a. Superficie Operations; pestaña de **Cortes y arqueos**, junto a «Facturas de contado».

| # | Paso | Lo decidido |
|---|---|---|
| 1 | **Propósito** | *¿Qué día de esta sucursal convierto ahora?* — una pregunta. El acto que cierra: **confirmar un día**. La lista de pólizas para Contabilidad contesta OTRA pregunta (*¿qué escribió la Suite en mi mes?*): va en su propia vista, no mezclada |
| 2 | **Quién entra** | Ver: `FINANCE_CORTES_VER` (14 roles). Medido en `ui_usage` (30 días): Cortes / Sucursales 520 consultas en 28 días de auxiliar y encargado de tienda, Contabilidad, Dirección, Finanzas, Finanzas operativo y superadmin; las tiendas sólo su sucursal (CSU.6). Confirmar: `FINANCE_CORTES_CONVERTIR`, **hoy nadie** (D7). Hoy lo hace Francisco a mano en Kepler, 1–5 por minuto |
| 3 | **El estado real** (prod, 2026-12-01) | 2,332 convertibles en la red ($513,458.21 con impuestos); **2,317 en tres días de la 03**: 13-mar 765 ($163,883.49), 25-abr 957 ($206,561.93), 26-abr 595 ($141,895.37). Fuera de la v1: 01 (1), 02 (10), 06 (1). Ya facturados con saldo que Kepler sigue mostrando: 1,560 ($503,782.14). No cuadran: 5. Escritura apagada, 0 escritas. ⭐ El cuello es **tres días de una sucursal**: es lo primero que se ve |
| 4 | **Nivel 0, en orden** | 1) la sucursal (8 Esquinas por defecto si está en el alcance: es la v1); 2) la respuesta: *por convertir N tickets · $ con impuestos en K días* (primario), ya facturados con saldo, no cuadran, escritas por la Suite (secundario); 3) si la Suite puede escribir hoy en esa sucursal, en llano; 4) la tabla de días: lo que se puede convertir, lo que no y por qué, lo que va de la conversión. Un solo botón por día: abrirlo |
| 5 | **Qué no ve** | los tickets uno por uno (cientos por día → en el día); la póliza ticket por ticket (se ve la del día, sumada); los motivos técnicos de por qué la escritura está apagada (terciario, en el detalle); los tickets de los últimos 3 días (esperan su global: una línea con su número) |
| 6 | **Mapa de desglose** | *Por convertir* / *ya facturados* / *no cuadran* → filtran la tabla de días (`GET …/tickets-sin-factura`). Un día → side-peek con `GET …/dia`: la respuesta, el botón **Confirmar N tickets**, la póliza del día por cuenta, los tickets con su clase, su causa y su conversión (folio `UD1201`, nota), y los ya convertidos. *Escritas por la Suite* → vista «Pólizas escritas» (`GET …/polizas?mes=`) |
| 7 | **Accesibilidad** | día: 1 clic; ticket: 2 (día → buscar por folio en el panel). Todo con teclado (fila con Enter, `/` busca, Esc cierra). Ningún estado sólo por color (`p-tag` con texto). **Documento fuente:** el ticket es un documento POS de Kepler sin archivo: se ubica por `UD10cc-folio` (como en «Docto previo»); la factura escrita, por `UD1201-folio` y su póliza por número y tabla `kdc2AAMM` |
| 8 | **Ligas** | viene del ticket de caja (Kepler POS) y de su corte (anexo FB); va a la `UD1201` en Kepler y a la póliza del mes (Contabilidad, ContPAQi). En el día: «Ver las facturas de contado de ese mes» (pestaña hermana). La baja de una factura se hace en Kepler |
| 9 | **¿Le toca?** | Sí: Cortes y arqueos es la caja de sucursal, y «Facturas de contado» es su complemento (lo facturado; esto, lo que falta). Contabilidad ya entra con `FINANCE_CORTES_VER`. El saldo fantasma se muestra, no se arregla aquí (Edgar · Contabilidad) |
| 10 | **Maqueta** | abajo |
| 11 | **Criterios** | escritorio 1440, Fold 7 750 y celular 390 sin desplazamiento lateral; objetivos de 44 px con el dedo; confirmar se deshabilita al primer clic y pide confirmación con el monto, el mes de la póliza y si es mes pasado; sin la clave, el botón no aparece y se dice qué falta; montos «con impuestos»; claro y oscuro |
| 12 | **Lo que la interfaz NO resuelve** | la escritura apagada (Edgar: `GRANT`, ensayo, secreto, interruptor) y la clave sin repartir (D7) — hasta entonces la pantalla sirve para **ver**; la consulta tarda ~1 s por sucursal (CSU.35b); el ODS tarda minutos en ver lo escrito (la bitácora lo cubre); fuera de la 03 se ve y no se convierte |

```
┌ Tickets sin factura ─────────────────────────── [hace 1 min] [?] [Actualizar] ┐
│ Cortes / Sucursales · Facturas de contado · [Tickets sin factura] · Cuadre      │
│ Sucursal [8 Esquinas ▾]        Ver: (Días por convertir | Pólizas escritas)     │
│ POR CONVERTIR      YA FACTURADOS*     NO CUADRAN     ESCRITAS POR LA SUITE      │
│ 2,317 tickets      756                5              0                           │
│ $512,340.79 c/imp  $146,749.72 saldo  revisar        en cola 0                   │
│ ⓘ La Suite todavía no escribe en Kepler de 8 Esquinas: puedes revisar y        │
│   confirmar; lo confirmado queda en cola.                                       │
│ Día        Se pueden convertir          No se convierten          Conversión    │
│ 13/03/26   765 · $163,883.49 c/imp      —                         —          ›  │
│ 25/04/26   957 · $206,561.93 c/imp      2 no cuadran              —          ›  │
│ 15/08/26   —                            657 ya facturados         —          ›  │
└─────────────────────────────────────────────────────────────────────────────────┘
  side-peek del día: «957 tickets por $206,561.93 con impuestos · póliza en abril (mes pasado)»
  [Confirmar 957 tickets] · póliza del día por cuenta · tickets (buscar) · ya convertidos
```

## 8c. Marcar, validar y convertir (CSU.43) — los doce pasos, antes de la plantilla

**El pedido literal** (Francisco, 2026-12-05): *«en la interfaz con el usuario quisiera que se pudiera seleccionar con una
casilla de check los tickets que se enviaran masivamente a conversion, y que exista un boton convertir a factura contado no
fiscal y un boton de validacion»*. Dos preguntas contestadas por él el mismo día: **«Validar» revisa la selección antes de
convertir**, sin escribir nada (no es un visto bueno de otra persona ni una comprobación posterior), y **las casillas van por
ticket, dentro del día** (no días completos desde la lista). Cambia el acto de CSU.42: antes, un botón encolaba **todo** lo
convertible del día; ahora se convierte **lo marcado**.

| # | Paso | Lo decidido |
|---|---|---|
| 1 | **Propósito** | *¿Cuáles de los tickets de este día convierto ahora?* — una pregunta. El acto: **convertir los marcados**, después de validarlos |
| 2 | **Quién entra** | Marcar, validar y convertir: `FINANCE_CORTES_CONVERTIR`, **hoy nadie** (D7). Quien sólo ve (`FINANCE_CORTES_VER`, 14 roles) ve el día como antes, sin casillas, y se le dice qué falta |
| 3 | **El estado real** (prod, 2026-12-04) | 2,259 convertibles en la red ($399,459.27 con impuestos), casi todos en tres días de la 03; un día llega a **957 tickets**. Marcar uno por uno no escala: hace falta **marcar todos** y desmarcar lo que no |
| 4 | **Nivel 0 del día, en orden** | 1) la respuesta del día (igual que CSU.42); 2) la barra de la selección: *Marcar los N que se pueden convertir* · *M marcados · $ con impuestos* · **Validar** · **Convertir a factura contado no fiscal**; 3) la línea de la validación (sin validar · validado a las hh:mm: K listos, J no pasan · cambió la selección: vuelve a validar); 4) la póliza: la de los validados si hay validación vigente, si no la de todo lo convertible del día; 5) los tickets, con su casilla |
| 5 | **Qué no ve** | casillas en lo que no se puede convertir (ya facturado, no cuadra, sin costo, en cola, ya convertido): no se puede marcar lo que el servidor no convertiría; ningún botón de «convertir el día completo» (marcar todos lo cubre) |
| 6 | **Mapa de desglose** | *Validar* → `POST …/validar` (CSU.43): por ticket marcado, listo o el motivo; la póliza de los listos. *Convertir* → `POST …/confirmar` con `tickets`: encola los listos y devuelve los que no entraron con su motivo. Cada ticket que no pasa lo dice **en su renglón** (DESIGN §10.10: fallos parciales en lote, nunca un aviso único). El que no pasa la validación **sigue marcado** y convertir no lo manda; el que no entró al convertir dice por qué en su renglón y sale de la selección al volver a leer el día **sólo si ya no se puede marcar** (ya en cola, ya facturado: no se corrige aquí) |
| 7 | **Accesibilidad** | la casilla es el camino de teclado (Tab y Espacio); marcar todos también es un botón, porque en el celular la tabla se apila y su encabezado no se ve; ningún veredicto sólo por color (`p-tag` con texto + motivo) |
| 8 | **Ligas** | las de CSU.42, sin cambio |
| 9 | **¿Le toca?** | sí: es el mismo acto de CSU.42 (convertir), con una selección más fina |
| 10 | **Maqueta** | abajo |
| 11 | **Criterios** | *Convertir* sólo con una validación **vigente** (la de la selección actual); cambiar una marca la anula; *Convertir* manda sólo los listos y lo dice en la confirmación; el primer clic lo apaga; los que no entran dicen su motivo en su renglón; escritorio 1440, Fold 7 750 y celular 390 sin desplazamiento lateral; 44 px con el dedo; claro y oscuro |
| 12 | **Lo que la interfaz NO resuelve** | validar lee la réplica (ODS), que puede venir atrasada: una persona que convirtió el ticket en Kepler hace un minuto todavía sale «listo»; lo detiene el escritor, que relee el Kepler vivo con el ticket bloqueado (CSU.39). Y la escritura sigue apagada (§9) |

```
  side-peek del día 26/04/2026 · 8 Esquinas
  «Se pueden convertir 561 tickets por $… con impuestos …»
  ┌────────────────────────────────────────────────────────────────────────────┐
  │ [Marcar los 561 que se pueden convertir]   12 marcados · $2,140.50 c/imp    │
  │                       [Validar (12)]  [Convertir a factura contado no fiscal (11)] │
  │ Validado a las 10:42: 11 listos · $2,018.30 con impuestos · 1 no pasa        │
  └────────────────────────────────────────────────────────────────────────────┘
  La póliza de los 11 validados · kdc22604, sumada por cuenta
  Tickets del día  [buscar]
    │ UD1003-0013874 │ $311.40 │ Sin costo estándar … │ —        (sin casilla: no se convertiría)
  ☑ │ UD1001-0033201 │ $184.50 │ Se puede convertir   │ Validado
  ☑ │ UD1001-0033202 │ $122.20 │ Se puede convertir   │ No pasa: Ya está en cola para convertirse
```

## 8d. Efectivo por corte cerrado (CSU.44)

Finanzas selecciona un corte en el detalle del día. El selector permite volver al día completo para consultar todos los casos. Las casillas, la validación y la póliza de la selección corresponden al corte activo. Cambiar de corte borra las marcas y su validación. El desglose conserva los tickets excluidos y su motivo. El resto de los permisos y la sucursal piloto siguen las decisiones de CSU.43.

- Efectivo neto del ticket (`kdm1.c83`) por todo el importe `c16`, con `c84` a `c88` en cero. Un desglose que no suma el total se declara sin confirmar.
- El ticket liga su apertura (`kdm1.c80`) a la sesión cerrada de la misma sucursal, punto de venta y caja. En el periodo con cortes documentales se exige una sola `UD2301` vigente. Las aperturas cerradas anteriores muestran la caja y la apertura seguidas de «Cierre histórico».
- Confirmar guarda el corte en la bitácora. El worker comprueba el efectivo y esa identidad contra Kepler antes de escribir. Las solicitudes de día completo se rechazan. Las confirmaciones antiguas pendientes o apagadas admiten una nueva confirmación con corte.
- Verificación de solo lectura. Los folios de la captura de Morelia Abastos coinciden con la apertura y el documento de corte. En 8 Esquinas, los tres días principales del rezago forman once cierres históricos entre los convertibles.
- Prueba visual local en Edge con API simulada. Laptop 1440×900, celular 390×844 y Fold abierto 750×832, en claro y oscuro. El selector, las casillas y las acciones de selección medidos alcanzan 44 px con el dedo. Se verificaron el alcance por corte, los motivos de exclusión, el reinicio de la selección al cambiar de corte y el envío exclusivo del ticket validado. Pendiente el ensayo del escritor contra Kepler.

## 8e. Sin espera de tres días: el límite es el corte cerrado (CSU.45)

**El pedido literal** (Francisco, 2026-12-07, con la captura de la pestaña en 8 Esquinas): *«por que no muestra los
cortes del dia en curso»* · *«necesito que muestre tambien los del dia en curso»*. A la pregunta de si sólo verlos o
también convertirlos: *«ver y converitr el limitante ahora tien que ser que estan en un corte»*.

- **Qué cambia.** `DIAS_DE_GRACIA` pasa de 3 a 0. El ticket del día se ve en su día y se convierte cuando cumple CSU.44:
  efectivo por todo el importe y una sola sesión de caja cerrada con su `UD2301`. Con el corte abierto sale «Corte por
  confirmar» (`sin_corte`) con su causa, y entra solo cuando el corte se cierra. `reciente` queda para el ticket con una
  fecha posterior a hoy («Fecha posterior a hoy»: se revisa en Kepler). El escritor no cambia: ya releía el Kepler vivo
  con el ticket bloqueado, y no tiene espera propia. Ningún proceso convierte solo: hace falta que una persona convierta.
- **Medido el 2026-12-07** (`pg-prod`, sólo lectura, el clasificador de este cambio sobre la consulta del servicio): de
  **3,253 tickets** que esperaban sus tres días, **1,646 se pueden convertir ($505,890.29 con impuestos)**, 1,252 esperan
  su corte, 496 no se pagaron por completo en efectivo y 23 no cuadran. La 08 tiene 540 tickets del día y ninguno
  convertible: su corte sigue abierto.
- ⚠️ **La consecuencia fiscal (decisión de Francisco).** La espera existía para no adelantarse a la factura global del
  día: de 1,816 globales vivas de 2026 en la red, 1,589 se capturaron el mismo día, 83 al siguiente y 144 a los dos días;
  en 8 Esquinas, una global por día y el mismo día. Sin la espera, **el ticket que se convierte antes de la global sale
  de ella**: «Documentos previos» no ofrece un ticket que una factura viva cubre (§5), así que esa venta queda en una
  `UD1201` no fiscal y no en el CFDI global del día. Con los tickets viejos (D1) la global ya había salido sin ellos;
  con los del día, convertir cambia lo que la global va a facturar. Lo tienen que saber Edgar y Contabilidad.
- ⚠️ **NO MEDIDO: la carrera con una global en captura.** El escritor rechaza el ticket que una global viva ya apunta,
  pero no se sabe si Kepler vuelve a revisar al guardar una global que alguien abrió con ese ticket cargado antes de que
  la Suite lo convirtiera. Con la espera de tres días esa ventana no existía. No hay hoy un control que busque un ticket
  apuntado a la vez por una global viva y por una `UD1201` de la Suite: queda como deuda de CSU.45.
- **Prueba visual** sin servidores: el build de la copia limpia y la API simulada con respuestas del servicio real contra
  prod en sólo lectura (la 03, hoy). 94/0 en escritorio, Fold 7, celular, oscuro y un puesto sin la clave; con las
  respuestas de la espera de 3 días, la fila de hoy falta y 5 comprobaciones salen rojas.

## 8f. Tickets con nombre: la U-D-12 como resguardo (CSU.46) — ficha ✅ FIRMADA por Edgar, 2026-12-11

**El pedido literal** (Francisco, 2026-12-10, al auditar tickets cobrados en Morelia Abastos que no llegaron a ninguna
factura): *«mejor integramos en un barrido para hacer las facturas contado no fiscal en este módulo»* · *«siguiendo la
misma ruta que los de contado no fiscal, respetando el cliente»* · *«barrerlos todos aunque tengan RFC, de hecho se
puede cancelar este movimiento y reemplazar el ticket por una factura cuando el cliente lo solicite: es una manera de
mantenerlo en hold y no perder el control»*. El hueco: la global (`U-D-6`) sólo toma el cliente CONTADO, y el ticket
de un cliente con nombre que nadie factura a mano se queda sin factura y sin póliza. La pestaña no lo ve: su consulta
filtra `c10 = 'CONTADO'`. Medido en `pg-prod`, sólo lectura, el 2026-12-10; los guiones, en `C:\DEV\_tmp\csu46-con-nombre\`
(fuera del repo). Este documento no lleva importes: van en el reporte de la auditoría, fuera del repo.

```
FICHA: CSU.46 — el ticket con nombre que ninguna factura cubrió
1. Acto:       convertir a factura no fiscal (UD1201), con el cliente del ticket, el ticket de un cliente con nombre
               pagado en efectivo, con su corte cerrado, que ninguna factura viva cubre
2. Quién:      Finanzas (Ingresos) convierte en la pestaña, en escritorio · la cajera de la sucursal da de baja la UD1201
               en Kepler cuando el cliente pide su CFDI y hace la U-D-5 · Contabilidad recibe las pólizas por mes (CSU.41)
3. Cuándo:     uso diario, sin evento con gente a la vez (sin veda); la fecha del canario la pone Edgar al firmar
4. Tamaño:     GRANDE — dos papeles o más: sí (tres) · escribe dinero: sí · cambia lo que otra pieza lee: sí (el
               ticket convertido desaparece de «Docto previo» de la cajera) · escribe en Kepler: sí · evento: no
5. Datos:      la tabla de abajo; testigo de cada regla = las 5,603 UD1201 que las tiendas hicieron a mano desde el 1-oct
6. Heredado:   ver «Lo que toca»
7. Decisiones: D1–D8 abajo; la baja de una UD1201 de la Suite es condición, no decisión
8. Rebanadas:  C0 → C1 → C2 → C3 → C4, abajo; la primera la usa Francisco en la 08
9. Pruebas:    abajo; el simulacro es el canario de la 08 con su cajera (baja + U-D-5), fecha al firmar
```

**Lo medido (C0).**

| Qué | Medido el 2026-12-10 | Qué decide |
|---|---|---|
| El universo, con la consulta y el clasificador de la pestaña (sólo el filtro de cliente invertido) | 575 tickets con nombre en `A`/`N` con saldo en la red: **317 convertibles** · 179 ya facturados con saldo fantasma · 37 con otro medio de pago · 27 con el corte por confirmar · 11 no cuadran · 4 sin costo estándar | el trabajo |
| Los convertibles por sucursal | 01 92 · 02 20 · 03 2 · 04 73 · 05 27 · 06 4 · 07 20 · 08 79 | el canario va donde más hay en curso: la 08 (73 desde el 1-oct) |
| Por fecha | 161 desde el 1-oct; 153 de ene–sep de 2026; 3 de nov-2025 | D5 |
| Por RFC del cliente (`kdud.c10`) | 268 genérico · 41 real · 7 ilegible · 1 sin cliente en `kdud` | D1; el que no está en `kdud` no se convierte |
| Los 7 de la 08 del 9-dic que abrieron esta auditoría | 6 convertibles; el séptimo se pagó en parte con otro medio (`c84`) y sale «no se convierte», como un CONTADO con tarjeta | la regla de CSU.44 sirve igual |
| **La cuenta de ventas** | el catálogo de grupos de clientes de Kepler, **`kduj`** (`c1` grupo, `c3` cuenta), igual en las ocho tiendas, con el grupo del cliente (`kdud.c13`): **5,592 de 5,596** UD1201 con nombre con póliza; las 4 restantes son facturas sueltas a `401-001` de clientes que en todo lo demás van a `401-004`. Sin grupo → la del catálogo de la UD1201 (`401-001`): 52 de 52. CONTADO (grupo `*VP0*`): 633 de 634, las 72 de la Suite incluidas | D4 |
| El plan de CSU.38 contra lo que escribió Kepler, columna por columna (5,592 conversiones completas) | **259 de 288 comparaciones al 100 %**; fuera de D5 quedan las cinco reglas de abajo y ediciones de una persona (vendedor en 36, nombre en 4, cliente en 1). ⚠️ *2026-12-11:* ese testigo incluía las UD1201 de la Suite; sin ellas y con C1, lo que queda está clasificado en «Rebanada 2» | C1 |
| `c19` de la cabecera | Kepler copia la del ticket: 5,603 de 5,603 (con nombre trae 0, 2, 2.5, 3 o 30). El plan escribe `0`, que sólo coincide con CONTADO. Un ticket con `c19` vacío —los de CONTADO hasta agosto de 2026— sale `0`: 3,392 de 3,392 (medido el 2026-12-11) | C1: no se pisa; vacío va `0` |
| `c86` | vacía en la factura: 5,603 de 5,603 (20 tickets traían `0`). El plan la copia (1 UD1201 de la Suite lleva `0`). Contando CONTADO, Kepler la dejó vacía en los 23 tickets que la traían (medido el 2026-12-11) | C1: se vacía |
| `c92` | *(fila nueva, 2026-12-11, al clasificar las diferencias de C1)* vacía en la factura: 7,980 de 7,980 conversiones de Kepler desde el 1-sep, sin las de la Suite. Sólo 2 tickets traían un valor, y en los dos la factura quedó vacía. El plan la copia | ✅ C1, 2026-12-11: se vacía, igual que `c86`. La prueba de finanzas subió a 33 columnas, con el «sí» de Francisco |
| La dirección (`c33`–`c35`) | ~~la del ticket~~ ⚠️ **Corregido el 2026-12-11: la del maestro (`kdud`) AL CONVERTIR.** Con nombre, el ticket se armó con el maestro y casi siempre coinciden (la del ticket acierta 5,625 de 5,628; la del maestro de hoy, 5,587). En los 44 donde difieren, la factura sigue al maestro de ese momento: 3 llevan la del maestro, que ya salía en documentos anteriores; 41 la del ticket, porque el maestro cambió después (en ninguna, un documento anterior a la factura traía la de hoy). CONTADO es el que decide: la del maestro 3,391 de 3,392, la del ticket 1,219 | C1: la del maestro, como ya la tomaba el armador |
| El nombre de la factura (`c32`) | *(fila nueva, 2026-12-11)* Con nombre, el del maestro al convertir: 3 facturas llevan el del maestro y no el del ticket (las mismas que cambiaron de dirección), y en las 21 donde difiere del maestro de hoy, ningún documento anterior a la factura traía el nombre de hoy. CONTADO conserva el tecleado en el ticket: 3,391 de 3,392 | C1: el del maestro con nombre; CONTADO, el del ticket |
| El nombre en la póliza (`kdc2AAMM.c6`) | el de la factura (con nombre, el del maestro) cortado a 40 caracteres: 18,686 de 18,780 renglones (lo demás, el nombre se editó en la factura). 388 clientes tienen más de 40. En las pólizas de la U-D-12 de noviembre el más largo mide 40 (65 de 8,499) y ninguno termina en espacio. ⛔ NO MEDIDO: el tipo de la columna en Kepler (el ODS la trae como texto) | C1 corta a 40 y quita el espacio del corte; el ensayo dice si uno más largo falla |
| `c27` | ~~NO DESCIFRADA~~ ✅ **Descifrada el 2026-12-11: la factura copia la del ticket tal como está al convertir, y el ticket la recibe del corte.** El ticket nace sin ella (`ticket-kepler.armador.ts`, MCP.40) y el corte la llena. La liga correcta es el documento del corte (`U-D-23`) de la apertura del ticket (`kdue.c16` = «Caja N-apertura», con `kdm1.c80` del ticket), no el folio que se probó antes. Conversiones a mano desde el 1-oct, sin las de la Suite: capturadas antes de ese documento, 5,562 de 5,562 vacías; después, 154 de 154 copiadas el mismo día y 447 de 448 otro día; sin documento del corte, 101 de 101 copiadas (tickets de días pasados). Lo de «mixta» era la hora: la Suite convierte con el corte cerrado y clona el ticket vivo, así que la copia es lo correcto | C1: no se pisa. ✅ CSU.45 no se toca: de las 2,924 UD1201 de la Suite, ninguna se capturó antes del corte de su apertura (829 después; 2,095 de días pasados, de tickets sin documento del corte) y todas llevan la del ticket |
| Cartera (`kdue`) | ninguna UD1201 con nombre la escribe desde el 2-oct (38 sólo el 1-oct) | igual que CONTADO |
| Pólizas que faltan | 7 de 5,603 UD1201 hechas a mano no tienen ningún renglón de póliza en el ODS (6 de la 01 del 4-nov, 1 de la 08). ⛔ NO MEDIDO por qué | el escritor escribe la suya; el control compara factura y póliza |
| La global y los tickets con nombre | en la 08 el 9-dic la global tomó 707 tickets, todos CONTADO. **En la red, medido el 2026-12-11 sucursal por sucursal: ninguna global viva de 2026 apunta a uno de los 19,960 tickets con nombre del año**; control del instrumento: con la misma llave, 653,560 tickets de CONTADO sí aparecen en una global | ✅ confirmado: aquí no existe la carrera con la global de CSU.45 |
| **La baja** | desde el 1-oct, 32 bajas de UD1201 nacidas de ticket, **todas de facturas hechas a mano; 0 de las 2,167 de la Suite**. Reemplazos: 7 por otra UD1201, 3 por U-D-5 (1 cruzó de mes) | **condición antes del canario** |

**Lo que toca (heredado).**

- `tickets-sin-factura.ts` (CSU.35): la consulta filtra CONTADO y el ticket no trae su cliente.
- `tickets-sin-factura.pasada.ts` (CSU.41): manda `cliente: 'CONTADO'` y el interruptor `factura_no_fiscal`, que ya está encendido en las ocho tiendas.
- `kepler-factura-no-fiscal-sink.adapter.ts` (CSU.39): hace tres cosas que asumen CONTADO.
  - Rechaza el ticket que no es de CONTADO.
  - Lee la dirección de CONTADO.
  - Pone el nombre de la póliza.
- `factura-no-fiscal.armador.ts` (`platform-core`): ya acepta `cuentaVentas` (MCP.40.1.2). Los cambios de C1 (`c19`, `c86`, el nombre del maestro, 40 caracteres; la dirección y `c27` resultaron ya correctas; `c92` vacía) los heredan CSU y MCP.40: se repite `csu38-plan-prod.js --v1` y la batería de MCP.40.
- MCP.40 decide la cuenta con otra regla, la historia de pólizas del cliente (`cuentaDeVentas`, anexo TK D11). Esa regla se negaría con los 4 clientes que tienen dos cuentas en su historia. Dos reglas para el mismo acto van contra la ley 9.
- «Docto previo» de Kepler oculta el ticket que una factura viva cubre (§5, #4). Por eso la cajera no puede hacer la U-D-5 sin dar antes de baja la UD1201.

**Decisiones.**

| # | Decisión | Opciones | Elegida / recomendación |
|---|---|---|---|
| D1 | ¿Qué clientes? | a) sólo RFC genérico · b) todos | ✅ **b** — Francisco, 2026-12-10: la UD1201 es un resguardo; si el cliente pide CFDI, se da de baja y se hace su U-D-5. ✅ ratificada por Edgar el 2026-12-11 |
| D2 | ¿Cuándo entra un ticket? | a) corte cerrado y efectivo completo, como CONTADO · b) además, esperar al día siguiente | ✅ **a** — Francisco, 2026-12-10 («la misma ruta»). Consecuencia: la Suite puede ganarle a la cajera que factura tarde, y entonces toca una baja. Medido el 2026-12-10 en la 08: 18 de 699 tickets con nombre se facturaron después de su día |
| D3 | ¿Interruptor? | a) el mismo de CONTADO · b) uno propio por sucursal | **b** (Claude): CONTADO ya está encendido en las ocho; los tickets con nombre empiezan apagados, con canario en la 08 y tope 1 |
| D4 | ¿Cuenta de ventas? | a) catálogo `kduj` por el grupo del cliente · b) la historia del cliente (MCP.40) | **a** (Claude): 5,592 de 5,596, y es un dato de Kepler con dueño (ley 5). El escritor la lee en el Kepler vivo. Edgar decide si MCP.40 se muda a la misma regla ahora o después |
| D5 | ¿Qué fechas? | a) todo 2026 · b) desde el 1-oct · c) también 2025 | **a** (Claude): con la fecha del ticket (D2 del anexo), las pólizas caen en su mes, igual que CONTADO de marzo y abril. Los 3 tickets de nov-2025 caen en otro ejercicio: se ven y no se convierten hasta que Contabilidad lo diga |
| D6 | ¿Quién convierte? | la misma llave `FINANCE_CORTES_CONVERTIR` · otra llave | **la misma** (Claude): es el mismo acto, y la ley 8 pide una llave por acto |
| D7 | ¿Qué sabe Contabilidad? | — | ✅ **ACEPTADA — Edgar, 2026-12-11.** Contabilidad queda enterada y de acuerdo: la baja borra la póliza del mes original sin hacer reversa (§3), el plazo para que un cliente pida su CFDI y la lista de pólizas por mes (CSU.41) |
| D8 | ¿Qué ve la cajera? | — | Recomendación de Claude: el folio de la UD1201 de cada ticket convertido, para encontrarlo al darlo de baja, y un aviso a las cajeras: «un ticket barrido no aparece en Docto previo mientras su UD1201 esté viva» |

**✅ Firma de Edgar, 2026-12-11.** Quedan firmadas **D1–D8** (D7 aceptada el mismo día, abajo) tal como están arriba: todos los clientes (D1), el
ticket entra con su corte cerrado y efectivo completo (D2), interruptor propio por sucursal con canario en la 08 y
tope 1 (D3), la cuenta de ventas sale del catálogo `kduj` (D4), todo 2026 (D5), la misma llave
`FINANCE_CORTES_CONVERTIR` (D6) y la cajera ve el folio de la UD1201 (D8).

✅ **D7 queda ACEPTADA — Edgar, 2026-12-11.** Contabilidad queda enterada y de acuerdo con lo que cambia para
ella: que la baja borra la póliza del mes original sin hacer reversa (§3), el plazo para que un cliente pida su
CFDI y la lista de pólizas por mes (CSU.41). **Con esto el canario de la 08 ya no espera a nadie.**

⚠️ **El universo se mueve: la firma es sobre una REGLA, no sobre una lista.** Arbitrado contra `pg-prod` el
2026-12-11 (sólo lectura, `system_identifier` verificado): los tickets con nombre en `A`/`N` con saldo eran **575 el
10-dic y 551 el 11-dic, −24 en un día**; entran ~**3.9 por día** que siguen sin factura, así que en los 21 días de un
sprint cambia ~81, el 26 % del conjunto. Lo que se barra el día de correr serán los que cumplan el criterio ESE día,
no estos 317: la cifra de C0 dimensiona el trabajo, no es la lista que se va a convertir.

✅ **El filtro `c43 IN ('A','N')` queda arbitrado, no heredado.** Venía de la pestaña de CONTADO, donde el estado
`R` es 4 de 2,563; en clientes con nombre es **122 de 673, uno de cada seis** (77 en la 04), así que parecía un
filtro copiado sin revalidar. Se midió con la liga de `SQL_FACTURAS_DE_LOS_TICKETS` (cabecera `c36`/`c37`/`c38`/`c39`
de `U-D-5`/`U-D-12`, y renglón `c19`/`c20`/`c21`/`c22` de las globales `U-D-6`): **los 122 en `R` están cubiertos al
100 % por una factura viva** — `N` lo está en 129 de 491, y `A` en 50 de 60. Excluirlos es correcto. ⛔ Que no se
«arregle» más adelante ampliando el filtro: `ERP_KEPLER.md` se contradice sobre `c43` (la línea 906 contra la 1518),
y la respuesta no está en el documento sino en esta medición.

**Condición antes del canario:** se da de baja en Kepler una UD1201 escrita por la Suite, en el ensayo. Pasa si queda
la factura en `C`, sin renglones y sin póliza, con `kdc126` restado; el ticket vuelve a `A` con su saldo y su `c24`; y
aparece en «Docto previo». Es la métrica 2 de este anexo, que CSU.40 dejó pendiente; sirve para CONTADO y para los
tickets con nombre. La corre Edgar en `md`.

**Rebanadas.**

| Orden | Capa | Qué | Quién la usa primero |
|---|---|---|---|
| 0 | C0 | Lo de arriba. La global en la red quedó medida el 2026-12-11 (ninguna toma un ticket con nombre). ✅ `c27` descifrada el 2026-12-11 | — |
| 1 | C0 | 🧪 2026-12-11. La consulta trae el cliente (clave, nombre, RFC, grupo y cuenta de `kduj`), y la clase convertible se aplica igual a los tickets con nombre. Testigo: los conteos de arriba y los 6 + 1 de la 08 del 9-dic. Abajo, «Rebanada 1» | Francisco, sólo ver (`csu46-tickets-con-nombre-prod.js`) |
| 2 | C1 | 🧪 2026-12-11. El armador: `c19` del ticket, `c86` vacía, el nombre del maestro, el de la póliza a 40 y la cuenta de `kduj`. ~~La dirección del ticket, `c27` por su regla~~: la dirección ya era la del maestro y `c27` no lleva regla (arriba). Pasa si `csu38` con nombre llega a 100 % fuera de D5 y de las ediciones humanas, y si CONTADO `--v1` no baja de 282 de 288. ⚠️ Ese 282 se midió con las facturas de la Suite dentro del testigo; abajo, «Rebanada 2». Las diferencias quedaron clasificadas y `c92` va vacía: `csu38` sin FALLA en los dos universos | — |
| 3 | C2 | 🧪 2026-12-11 en código y contra un Postgres local; ⬜ el ensayo en `md` y la baja, de Edgar. El escritor acepta tickets con nombre: lee la cuenta y el cliente en el Kepler vivo (el cliente tiene que existir en `kdud`), y la pasada manda el cliente del ticket. Lleva su interruptor propio (D3), los `GRANT` de lectura de `kduj` y el ensayo en `md` con la baja. Abajo, «Rebanada 3» | Edgar (ensayo) |
| 4 | C3 | 🧪 2026-12-11 en código, en pruebas, contra un Postgres local y en una prueba visual con la API simulada; ⬜ falta que la use su papel en la 08. La pestaña lee, muestra y encola los tickets con nombre sólo donde la sucursal tiene su interruptor: el cliente y su RFC en el ticket, cuántos por día, el folio de la UD1201 convertida (D8). Los doce pasos de la skill `diseno`, abajo, en «Rebanada 4» | Francisco en la 08 |
| 5 | C4 | El canario en la 08 con tope 1, la cajera da de baja una UD1201 de la Suite y hace la U-D-5, y se avisa a Contabilidad. Después se abre a las demás | la cajera de la 08 |

**Rebanada 1 (C0) — 🧪 2026-12-11, sólo lee.** Lo que hay:

- La consulta de la pestaña se arma para los dos casos, `sqlTicketsSinFactura('contado' | 'con_nombre')`. La de CONTADO
  sale idéntica, carácter por carácter, a la que lee hoy el servicio. La de nombre cambia el filtro de cliente y trae:
  - el cliente del ticket (`c10`);
  - el nombre que lleva el ticket (`c32`, el que copia la póliza);
  - la ficha del cliente en `kdud` y las cuentas de su grupo en `kduj`, en una lista que se corta en 2 para que un
    cliente o un grupo repetido no duplique el ticket.
- El clasificador es el mismo (`ticketSinFactura`). El cliente sólo aparta lo que de otro modo se convertiría:
  - `sin_cliente` cuando el ticket no trae cliente, o el cliente falta o está repetido en `kdud`;
  - `sin_cuenta` cuando el grupo falta en `kduj`, está repetido o no trae una cuenta válida;
  - un cliente sin grupo va a la cuenta del catálogo de la UD1201.
- El código está en `tickets-con-nombre.ts`. El servicio, la pestaña y la pasada **no lo usan todavía**: siguen leyendo
  sólo CONTADO.
- 31 pruebas con los 7 tickets reales del 9-dic y cada caso negativo de la ficha que cabe en C0. 11 mutantes, los 11
  mueren.
- El guion `database/scripts/csu46-tickets-con-nombre-prod.js` se corrió contra `pg-prod` con fecha de corte
  2026-12-11, con 12 controles en verde:
  - el universo es de 551 tickets, el mismo número que midió Edgar;
  - el testigo (la consulta de CONTADO invertida a mano, como se midió el C0 del 10-dic) trae los mismos 551 tickets, y
    el clasificador de la pestaña les da la misma clase. La única diferencia es 1 convertible que el cliente aparta:
    su cliente no está en `kdud`;
  - los 7 tickets de la 08 caen donde deben;
  - los 122 tickets en `R` siguen cubiertos;
  - cada sucursal se lee en menos de 2 s.
- Al corte quedan **317 convertibles** en las 8 tiendas:
  - por cuenta: 92 a `401-001`, 47 a `401-003`, 132 a `401-004` y 46 a la cuenta del catálogo;
  - 3 son de 2025, que se ven y no se convierten (D5);
  - el resto de los 551: 179 ya facturados con saldo fantasma, 37 con otro medio de pago, 11 que no cuadran, 4 sin
    costo estándar, 2 con el corte abierto y 1 sin cliente.

**Rebanada 2 (C1) — 🧪 2026-12-11, sólo el armador; no escribe nada nuevo en Kepler.** Commits locales `c3b6ead03` y, para `c92`, el siguiente; sin push.

- Lo que cambió en `factura-no-fiscal.armador.ts` (`platform-core`; lo heredan CSU y MCP.40):
  - `c19` se copia del ticket, y vacío va `0`;
  - `c86` va vacía;
  - el nombre del maestro (`kdud.c3`) va a `c32` y a la póliza; sin nombre (CONTADO) queda el del ticket;
  - el concepto de la póliza se corta a 40 caracteres, sin el espacio del corte;
  - `c92` va vacía (agregada al clasificar las diferencias, abajo);
  - `c27` no se pisa y la dirección ya era la del maestro (arriba).
- Quien llama al armador pasa lo suyo. El escritor de CSU lee `c19` del ticket, y sigue con la dirección de CONTADO y
  sin nombre hasta C2. MCP.40 pasa el descuento y el nombre de su cliente.
- 11 pruebas nuevas en `platform-core`, con nombres inventados. 13 mutantes, y los 13 mueren. La prueba que ya existía
  en finanzas sube de 31 a 33 columnas por `c86` y `c92`, con el «sí» de Francisco. En verde: las 280 de los cortes de
  finanzas y las 85 de MCP.40; se saltan las de ensayo contra base real, como antes.

⚠️ **El testigo era circular, y el 282 del criterio no se puede usar.** `csu38-plan-prod.js` comparaba también las
UD1201 que escribió la Suite (`c67` = `SUITE`), o sea el plan contra sí mismo. En `--v1` eran 2,097 de 2,183 facturas;
sin ellas quedan 86 de Kepler. Por eso «no bajar de 282 de 288» no se cumple ni se niega: es otro universo. Sobre el
mismo universo, sin las de la Suite, el armador de antes da 273 de 288 y el de C1 da 274.

**Las diferencias, clasificadas** (`csu38` contra las conversiones de Kepler capturadas desde el 1-oct: `--con-nombre`
compara 5,598 facturas y `--v1` 84). Una diferencia sale de FALLA sólo con la evidencia de ESE caso. Si no la tiene,
queda en rojo.

| Causa | La evidencia del caso | Dónde y cuántas |
|---|---|---|
| D5 (importes que Kepler recalcula) | firmada | `c13`–`c16`, `c42` y la póliza (`c5`, `c9`) |
| El maestro cambió después | la factura lleva lo del ticket, y ningún documento del cliente anterior a ella trae lo de hoy | nombre 11, dirección 31 / 27 / 35, concepto de póliza 41 |
| Una persona eligió otro vendedor | el de la factura no es el del ticket ni el de quien captura | con nombre: cabecera 36 y renglones 440 |
| Una persona cambió la fecha | la fecha de la factura no es la del ticket, y su `c18` es la de la factura | 5, las cinco de la 08 |
| Una persona cambió un campo libre | la factura trae otra referencia (`c24`) u otra condición de pago (`c30`) que su ticket, y el plan copió la del ticket | `c24` 1 y `c30` 1, las dos de la 08 |
| Una persona cambió un renglón | el producto del renglón de la factura no es el del ticket | 2 renglones de la 03 (`--v1`) |
| Un documento posterior la consumió | sus renglones están ligados en otro documento vivo (U-A-25) | estado 11, renglón `c24` 64 |
| El corte cambió el ticket | la nota del ticket lo dice y la factura es anterior al corte | 1 |
| Kepler no escribió la póliza | ni en el mes del documento ni en el de captura | 7 |
| Costo vacío en Kepler | `c50` vacío en el renglón de la factura | 4 |
| D4 (la cuenta del catálogo y no la del grupo) | firmada | 4 |

Las reglas que sostienen las causas nuevas, medidas el 2026-12-11 sobre 7,980 conversiones de Kepler desde el 1-sep,
sin las de la Suite:

- **Vendedor.** La factura copia el del ticket en 7,182 de 7,223 con nombre. Antes se apartaba también el del maestro.
  Ya no: de las 90 cuyo ticket y maestro traen vendedores distintos, 89 se quedan con el del ticket y 1 toma el del
  maestro.
- **Fecha.** En 389 la fecha de la factura no es la del ticket, y la Suite no cambia la fecha nunca. Kepler deja en `c18`
  la del ticket en 381 de ellas y la de la factura en 8, así que el plan, que copia, acierta en lo que la Suite escribe.
- **`c24`.** Kepler copia la del ticket en 7,620. Cambia en 359: en 357 una persona la escribió sobre una vacía. De los
  191 tickets que ya traían una, 189 la conservan.
- **`c30`.** Kepler copia la del ticket en 7,978. De los 61 tickets pagados sólo con el medio `c87` —el de la factura que
  dice «TRANSFERENCIA»—, 60 se quedan en «Pago de contado».

Al clasificar quedó en rojo **`c92`, en 1 factura con nombre**: su ticket traía `0` y la factura quedó vacía. No era
una edición, sino una regla que le faltaba al armador (arriba, la fila de `c92`), y se agregó el mismo día.

✅ **Resultado con `c92` vacía, contra prod el 2026-12-11: `csu38` corre sin ninguna FALLA en los dos universos.**
`--v1` da 282 de 296 comparaciones al 100 % y `--con-nombre` 281 de 304. El total ya no es 288 porque cada causa se
cuenta en su propio renglón.

Lo que no llega al 100 % es D5, las ediciones de una persona y lo que pasó fuera de la conversión: el maestro o el
corte cambiaron después, un documento consumió la factura, Kepler no escribió su póliza (7), el costo vino vacío (4) y
las 4 sueltas de D4. Cada caso tiene su evidencia en la tabla. Con eso se cumple el criterio de la rebanada, leyendo
«ediciones humanas» como esta lista entera.

**Rebanada 3 (C2) — 🧪 2026-12-11 en código y contra un Postgres local; nada encola todavía un ticket con nombre.**
Commit local, sin push. Lo que falta es de Edgar (abajo).

- **La cola** (`finance.ticket_invoice_kepler_writes`) gana `customer_code`. Vacío es CONTADO, como hasta hoy; con
  valor, la clave del cliente del ticket. Un `CHECK` impide guardar ahí `CONTADO` o una clave en blanco. Con eso la
  pasada sabe qué interruptor y qué tope le tocan a cada renglón sin preguntarle a Kepler.
- **El interruptor propio (D3):** el tipo `factura_no_fiscal_con_nombre` en `commercial.kepler_push_switch`, con un
  renglón para la 08, apagado y con tope 1. La migración es `20261211021924_csu46_tickets_con_nombre_cola_e_interruptor.js`.
  Se probó en la base local, dentro de una transacción con ROLLBACK: sube dos veces sin duplicar, sus `CHECK` niegan lo
  que deben, baja y vuelve a subir.
- **La pasada** agrupa por sucursal y por tipo. Cada tipo lee su interruptor y cuenta contra su tope sólo lo que él
  escribió hoy. Al escritor le manda el cliente sólo cuando el ticket es con nombre. Lo de CONTADO sale igual que antes,
  con los mismos textos.
- **El escritor** (`kepler-factura-no-fiscal-sink.adapter.ts`) trabaja con el ticket bloqueado, como en CSU.39, y para un
  ticket con nombre:
  - rechaza un cliente vacío o `CONTADO` antes de conectarse;
  - rechaza el ticket si ya no es del cliente que se confirmó: no se factura a nombre de otro;
  - lee en el Kepler vivo la ficha del cliente (`kdud`) y las cuentas de su grupo (`kduj`), con la misma regla de C0
    (`clienteDelTicket`, ley 9). Si el cliente falta o está repetido, o el grupo falta en `kduj` o está repetido, no
    escribe;
  - pone el nombre y la dirección del maestro y la cuenta de ventas del grupo; sin grupo, la del catálogo (D4).

  El camino de CONTADO no cambia y no lee `kduj`.
- **Los permisos:** `ops/prod/kepler-grants/csu46_tickets_con_nombre.sql` da a `kepler_push` la lectura de `kduj`,
  que ningún archivo daba, y repite la de `kdud`. Dar el permiso no enciende nada.
- **Pruebas:**
  - 9 del escritor con un Kepler de mentira y 9 de las piezas de la pasada;
  - 1 de la pasada completa contra un Postgres real, con el rol de la app (`app_runtime`, con RLS) y los permisos que
    tiene en prod (medidos el 2026-12-11), en una transacción con ROLLBACK. Cada tipo ya escribió uno hoy: CONTADO
    (tope 3) escribe dos, y el con nombre (tope 2) escribe uno y se detiene. Corre con `CSU_TEST_DB_URL` y se niega a
    correr contra prod; sin la variable se salta;
  - 15 mutantes, y los 15 mueren: 11 del escritor y de la pasada, y 4 del SQL del servicio contra la base real;
  - en verde, las 299 pruebas de los cortes de finanzas. Se saltan los dos ensayos contra Kepler. El ensayo de CSU.39
    no se tocó: el de los tickets con nombre es un archivo aparte.
- ⛔ **NO MEDIDO:** el escritor contra un Kepler real. Eso lo mide el ensayo
  (`kepler-factura-no-fiscal-sink.con-nombre.ensayo.spec.ts`), que arma todo y termina en ROLLBACK. Tampoco se midió el
  universo a escala con el arnés de CSU.41.

**Lo que falta de C2, en orden:**

1. Empujar los commits locales y esperar el CI (Francisco).
2. Aplicar la migración en prod, sola, con `aplicar-migracion.sh` (Edgar).
3. Dar el permiso en la 08 (Edgar): primero
   `node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/csu46_tickets_con_nombre.sql --servidores 08` para revisar,
   y después lo mismo con `--aplicar`.
4. Correr el ensayo con nombre en `md` con un ticket convertible de la 08 y su cliente (Edgar).
5. Dar de baja en el ensayo una UD1201 de la Suite: es la condición antes del canario (Edgar).

Hasta C3 nada encola un ticket con nombre. Por eso esto llega a prod inerte: el interruptor está apagado y la cola no
tiene ningún ticket con nombre que mandar.

**Rebanada 4 (C3) — 🧪 2026-12-11 en código, en pruebas, contra un Postgres local y en una prueba visual con la API
simulada; ⬜ falta que la use su papel en la 08 (ley 15).** Commit
local, sin push. La pestaña «Tickets sin factura» lee, muestra y pone en cola los tickets de un cliente con nombre.

**Lo que se decidió, y por qué.** Los tickets con nombre se leen, se ven y se encolan **sólo en la sucursal que tiene
su interruptor** (el renglón `factura_no_fiscal_con_nombre`; hoy sólo la 08, apagado y con tope 1). En las demás, la
pestaña queda exactamente como antes, cifra por cifra. Hay dos razones:

- **Ley 12.** «Por convertir» no puede contar tickets que ahí no se pueden convertir.
- **Ley 15.** Lo nuevo se apaga por sucursal.

Se probó antes otra salida, la de leerlos en todas y bloquearlos al validar. Se quitó: inflaba «Por convertir» en siete
sucursales con tickets que nadie podía convertir.

**Los doce pasos de la skill `diseno`, sobre la pantalla entera.**

1. **Propósito.** El acto es el de siempre: convertir a UD1201 los tickets de un corte que ninguna factura cubrió. Ahora
   incluye los de un cliente con nombre. La frase: *«¿qué tickets de este corte se convierten ahora, y a nombre de
   quién?»*. Es una sola pregunta: el cliente es un dato del ticket, no un segundo acto.
2. **Quién entra.** Finanzas (Ingresos), en escritorio, con `FINANCE_CORTES_VER`, y convierte con
   `FINANCE_CORTES_CONVERTIR` (D6: la misma llave). Primero Francisco, en la 08. ⛔ **El uso NO está MEDIDO:**
   `node .claude/skills/pm/uso.js` falló («client password must be a string»), y el guion de sólo lectura que lo mide
   (`C:\DEV\_tmp\csu46-c3\medir.js`, fuera del repo) lo corre Francisco. Tampoco se midió el tiempo de la lectura con la
   segunda consulta en la 08, aunque la 08 es la única que la paga.
3. **El estado real.** Es el de C0 (arriba): los convertibles con nombre de la 08 que nadie facturó, que cambian cada
   día. Hoy ninguno está en la cola: la migración no está en prod.
4. **Qué ve, en orden.** No cambió:
   - la tira de cifras: «Por convertir» agrega «· N a nombre de un cliente» sólo si hay;
   - el aviso de la escritura: una frase más sobre los tickets con nombre (si se escriben, con su tope, o si quedan en
     cola hasta que se habilite su escritura);
   - los días: bajo «Se pueden convertir», «N a nombre de un cliente»;
   - el día y su corte: en cada ticket, el nombre del cliente y, debajo, su RFC y su clave.

   La respuesta del día dice «Se pueden convertir N tickets (M a nombre de un cliente)…». El aviso de «Convertir» dice
   qué pasa con cada tipo, cada uno con su interruptor.
5. **Qué no ve.**

   | Pieza | Decisión | Por qué |
   |---|---|---|
   | El grupo del cliente | no se muestra | no decide nada; lo que decide es la cuenta |
   | La cuenta de ventas del grupo | en la póliza simulada del día (`401-004` en lugar de `401-001`) | es donde se lee una cuenta, junto a las otras |
   | Un «0 a nombre de un cliente» | no se dibuja | un día sin tickets con nombre no lleva la cifra (ley 12) |
   | Los tickets con nombre de una sucursal sin interruptor | no se leen | ley 12 y ley 15, arriba |

6. **El mapa de desglose.**

   | Cifra | Dónde se abre | Qué contiene |
   |---|---|---|
   | «· N a nombre de un cliente» en «Por convertir» | la tabla de días | cada día con su «N a nombre de un cliente» |
   | «N a nombre de un cliente» de un día | el día (el mismo endpoint `dia`) | los tickets, cada uno con su cliente |
   | «Cliente sin ficha» y «Grupo sin cuenta» en «Para revisar» | el filtro «Para revisar» y luego el día | el ticket con su causa, que termina en «Se corrige en Kepler» |
   | La conversión de un ticket con nombre | la fila del ticket o «Ya convertidos» | el folio de la UD1201 y el nombre del cliente (D8) |

7. **Accesibilidad.**
   - La búsqueda llega por el nombre del cliente, su clave, su RFC, y por «cliente» a todos los de nombre.
   - El RFC va en monoespaciada.
   - Nada depende del color: las dos clases nuevas son texto.
   - Los documentos:
     - el ticket se ubica por su documento (`UD100x-folio`);
     - la UD1201, por su folio, en la fila (D8);
     - ninguno tiene archivo, porque la UD1201 no fiscal no lleva CFDI ni UUID, y la pantalla no lo promete.
8. **Ligas.**
   - De dónde viene: del ticket de Kepler y su corte de caja.
   - A dónde va: a la UD1201 (folio en la fila) y a su póliza del mes del ticket, que Contabilidad ve en «Pólizas
     escritas» (CSU.41).
   - Si el cliente pide CFDI: a la baja en Kepler y la U-D-5. El pie del día lo dice: *«primero se da de baja su UD1201:
     mientras esté viva, el ticket no aparece en «Docto previo»»* (D8).
9. **¿Le toca a esta pantalla?** Sí: es el mismo acto y la misma llave (D6). La baja y la U-D-5 viven en Kepler, con la
   cajera.
10. **La maqueta** (la fila de un ticket, en el día):

    ```
    ☐  UD1004-0011073  · 09/12/26 · corte 0000347   $  …   Se puede convertir
       NOMBRE DEL CLIENTE EN SU FICHA
       RFC XAXX010101000 · clave 20625
    ```

    Lo demás de la fila se conserva tal cual (CSU.42 y CSU.43).
11. **Criterios de aceptación**, en la pantalla viva:
    - en la 08, los días con tickets con nombre dicen cuántos, y en una sucursal sin interruptor las cifras son las de
      antes, una por una;
    - el RFC encuentra el ticket;
    - a 390 px el nombre largo se parte sin desplazar la página (`overflow-wrap: anywhere`);
    - el aviso de «Convertir» nombra los dos tipos sólo cuando encoló los dos.
12. **Lo que la interfaz NO puede resolver**, que es lo que ordena el trabajo:
    - la migración de C2 en prod (Edgar). ⛔ El código de C2 y C3 lee `customer_code`: la migración va **antes** de que
      el commit llegue a prod, y el vigía frena el despliegue mientras esté pendiente;
    - el `GRANT` de `kduj` en la 08, el ensayo en `md` y la baja ensayada (Edgar, C2);
    - encender el interruptor de la 08 (Edgar, después de lo anterior);
    - el aviso a las cajeras (C4). D7 ya no frena: Edgar la aceptó el 2026-12-11, con Contabilidad de acuerdo;
    - ⛔ **condición antes del canario** (B2 de la revisión, abajo): después de dar de baja en Kepler una UD1201 que
      escribió la Suite, el renglón sigue diciendo «Escrita», porque la bitácora no lee el estado de la factura. Leerlo
      es C0 (la UD1201 en el ODS); se resuelve antes de que la use la 08 o la baja se dice a mano en el ensayo.

**La revisión de diseño, con un agente nuevo y sobre la pantalla entera** (skill `auditoria-diseno`, 2026-12-11).
Dijo «no pasa»: tres que bloquean, once importantes y quince menores. Lo que se corrigió en esta rebanada y lo que se
declara:

| # | Lo que encontró | Qué se hizo |
|---|---|---|
| B1 | La nota del ticket en cola decía «lo escribe la siguiente pasada» aunque su escritura estuviera apagada o en su tope | ✅ La nota se dice con la escritura de su tipo: «Espera a que se habilite su escritura en Kepler», el tope de hoy, o «la siguiente revisión de la cola» sólo si es verdad. El reintento conserva su motivo |
| B2 | Tras la baja en Kepler, el renglón sigue «Escrita» | ⬜ Condición antes del canario (arriba). Es de antes de C3 |
| B3 | «Se pueden convertir» contaba lo que ya estaba en la cola (CSU.35 lo ve sin factura hasta que su UD1201 llega al ODS) | ✅ El servidor quita de esa cifra lo que ya está en la conversión y no se vuelve a mandar; el «en cola» sigue en su columna. Vale también para los de contado |
| I1 | Convertir y la respuesta del día no decían qué pasa con los de nombre | ✅ Las dos lo dicen: cuántos van a nombre de un cliente y si quedan en cola |
| I2 | «Sigue mañana» es falso con tope 1 y cinco en cola | ✅ Los de nombre dicen su ritmo: «sale a 1 factura por día, del ticket más viejo al más nuevo». El texto de contado no cambia |
| I3 | Con contado apagada y los de nombre encendidos, la primera frase decía que la Suite no escribe nada; «Para Sistemas» repetía motivos y numeraba la sucursal | ✅ La frase dice «los tickets de contado»; los motivos del interruptor de los de nombre ya no se suman |
| I4 | El universo no se decía por sucursal | ✅ Bajo la lista de días: qué tickets se ven en esa sucursal; el vacío lo dice igual |
| I5 | «Cliente» en la búsqueda no los encontraba | ✅ |
| I6 | La causa no decía qué cliente ni qué grupo | ✅ `causa` en llano, sin nombres de tablas: qué cliente o qué grupo se corrige en Kepler |
| I7 | «Contado» dice dos cosas: el botón «Convertir a factura contado no fiscal» (CSU.43) y los tickets sin cliente | ⬜ El rótulo del botón es de CSU.43; lo decide Francisco o Edgar |
| I8 | A 390 px, «N a nombre de un cliente» dentro de una celda numérica podía cortarse | ✅ Se cortaba: la prueba visual lo midió fuera de su tarjeta. En la tabla apilada cada pieza suelta de la celda era una columna; ahora van juntas en un bloque, y el texto va en la letra del cuerpo, no en la de las cifras |
| I9 | No hay cómo sacar un ticket de la cola | ⬜ Declarado: el escritor vuelve a leer el ticket en el Kepler vivo, y uno facturado a mano entre tanto termina en «No se escribió» |
| I10, I11 | «Escritas por la Suite» y «Pólizas escritas» sin columna de cliente; el ámbar recargado | ⬜ De antes de C3, deuda con nombre |
| M1 | Dos renglones de venta en la póliza decían lo mismo | ✅ La venta que sólo usan los de nombre dice «la cuenta de su grupo» |
| M3 | «CONTADO» en mayúsculas, «encienda» y «habilite» mezclados | ✅ «de contado» y «habilite» |
| M5 | `font-weight: 600` fuera de la escala | ✅ `--fw-medium` |
| M12 | «clave» vacía | ✅ Sólo si hay clave |
| M2 | Huecos en la ayuda | ✅ «Se puede convertir», «A nombre de un cliente», «Validar», «Póliza» y «Estados» |
| M4, M6–M11, M13–M15 | Menores de antes de C3 | ⬜ Deuda con nombre, fuera de esta rebanada |

**Lo que cambió en el código.**

- **El contrato** (`tickets-sin-factura.contract.ts`):
  - las clases `sin_cliente` y `sin_cuenta`;
  - el cliente del ticket (clave, nombre, RFC, cuenta);
  - `con_nombre` por día;
  - `configuracion_con_nombre`, con `habilitada`.
- **El servicio:**
  - lee la segunda consulta sólo con `habilitada`, y cruza las facturas una sola vez para los dos tipos;
  - la simulación abona a la cuenta del grupo (D4), con la regla única de C0 (`clienteDelTicket`, ley 9);
  - «Convertir» guarda `customer_code` al encolar y al volver a encolar, con el cliente de hoy;
  - el aviso dice qué pasa con cada tipo.
- **La pantalla:**
  - el cliente en el ticket y en «Ya convertidos»;
  - «N a nombre de un cliente» en el día y en la tira;
  - las dos clases en «Para revisar»;
  - la frase de la escritura y el avance del día por tipo: con CONTADO en su tope y los de nombre apagados, cada uno
    dice su porqué, en lugar de un «sigue mañana» para todo;
  - tres entradas de ayuda (`context-help`).
- **Lo que corrigió la revisión** (la tabla de arriba):
  - el servidor: `sinLoQueYaEstaEnLaConversion` antes de resumir los días (B3); `causa` del cliente en llano (I6);
  - la pantalla: `notaDeLaConversion` (B1), el ritmo de la cola de los de nombre (I2), la frase con contado apagada (I3),
    el universo bajo la lista (I4), «cliente» en la búsqueda (I5), la frase de los de nombre al convertir y en la respuesta
    del día (I1), la cuenta del grupo en la póliza (M1), y las cinco entradas de ayuda.

**Pruebas.**

- **16 de las reglas puras de finanzas.** La simulación con la cuenta del grupo, el conteo por día, el aviso (con sólo
  CONTADO es el texto de antes, letra por letra) y Validar con las dos clases nuevas.
- **18 de la pantalla.** Con cada control, sin tickets con nombre dice exactamente lo de antes.
- **2 de «Convertir» contra un Postgres real**, con el rol de la app (`app_runtime`, con RLS) y lo que manda la
  pantalla, en una transacción con ROLLBACK (ley 6). Lo de mentira es sólo la lectura del ODS. Corre con
  `CSU_TEST_DB_URL` y se niega a correr contra prod.
  - Los tres tickets juntos: CONTADO entra sin cliente, el de nombre con su clave, y el rechazado que se vuelve a
    confirmar se lleva el cliente de hoy.
  - Sólo uno con nombre, nuevo: el aviso habla sólo de su escritura, y lo no marcado no se toca.
- **16 mutantes, y los 16 mueren:** 6 del servicio contra la base real, 4 de las reglas de finanzas y 6 de la pantalla.
  Uno vivía (que el INSERT no devolviera el cliente) hasta que se agregó el segundo caso. El control sin mutar pasa en
  los tres comandos.
- **Las correcciones de la revisión, con sus pruebas:** 6 más de finanzas (lo que ya está en la cola sale de «Se pueden
  convertir»; la causa en llano, sin nombres de tablas), 14 más de la pantalla (la nota, el ritmo, la frase con contado
  apagada, convertir, la respuesta, la cuenta del grupo, la causa y la búsqueda), y un tercer caso contra la base real:
  después de convertir, la lista de días (`estado`) ya no cuenta lo que acaba de entrar a la cola. **21 mutantes más, y
  los 21 mueren** (2 del servicio contra la base real, 4 de finanzas y 15 de la pantalla).
- **Las suites de antes, en verde:**
  - los cortes de finanzas: 320 pruebas; se saltan 6, las 4 contra base real y los 2 ensayos, sin sus variables;
  - la pestaña en la vista: 75 pruebas;
  - el tipado de finanzas: los mismos 411 errores de antes, ninguno en estos archivos;
  - `check:pantalla`: las 13 reglas, con 0 fallas nuevas.
- **Validación visual, con la API simulada.** Se compiló la vista desde una copia limpia de lo commiteado más estos
  cambios, y se recorrió con Playwright en cuatro perfiles: escritorio 1440 × 900, Fold 7, celular 390 px y oscuro.
  Las lecturas (GET y `/validar`) son simuladas, con una 08 de cinco tickets (dos de contado y dos con nombre, uno
  de cada tipo en cola, y uno cuyo cliente no tiene ficha) y una 07 sin interruptor; cualquier otra escritura recibe 403.
  - **152 comprobaciones en verde y 0 en rojo** (38 por perfil). Entre ellas: la frase del universo bajo la lista, el
    texto de los de nombre dentro de su celda, la nota honesta de cada ticket en cola, la causa con la clave del cliente,
    las cuentas de la póliza (del día y validada), «cliente» en la búsqueda (3 de 5), el diálogo de Convertir con la
    frase de los de nombre (Cancelar no manda nada) y la 07 igual que antes salvo la frase del universo.
  - **El control negativo:** con un estilo inyectado que obliga a esos textos a una sola línea cortada, en celular salen
    exactamente los 2 rojos que deben salir (el texto fuera de su celda y un nombre de cliente cortado).
  - **Miré las capturas:** la lista de días en escritorio, en celular (la tarjeta con el texto dentro) y en oscuro; el
    día con las notas, la causa, el RFC y la clave; el diálogo de Convertir en celular.
  - ⛔ **Lo que no prueba:** no es el equipo de Francisco ni datos reales. Falta que la use su papel en la 08 (ley 15),
    después de la migración y el ensayo en `md`.
- La pantalla no está declarada en `scripts/tipos-de-pantalla.json`; es de antes de la regla. Su tipo es `bandeja`.

**Pruebas.** La regla de cada columna se mide contra las 5,603 conversiones hechas a mano (el testigo es lo que escribió
Kepler, no el plan; desde el 2026-12-11 `csu38-plan-prod.js` aparta también las que escribió la Suite, `c67` = `SUITE`).
Casos negativos, cada uno con su caso real:

- el ticket con pago mixto;
- el corte abierto;
- el cliente que no está en `kdud`;
- el grupo que no está en `kduj`;
- el nombre de más de 40 caracteres;
- la cajera que convierte el mismo ticket mientras la Suite lo escribe (el ticket bloqueado y el `WHERE` con lo leído, CSU.39).

A escala: los 317 en la base real local con el arnés de CSU.41. El ensayo en `md`, con `ROLLBACK`, y la baja. El
simulacro con gente es el canario de la 08.

**Lo que esto no resuelve:**

- los 179 con saldo fantasma (igual que en CONTADO, §9);
- los 37 pagados con otro medio, que CSU.44 tampoco convierte en CONTADO;
- las 7 facturas hechas a mano sin póliza;
- el CFDI: la U-D-5 sigue en Kepler.

## 8g. La pestaña después del arranque: dónde está el trabajo hoy (CSU.47) — 2026-12-14

> **Pedido** (Edgar, 2026-12-14, al auditar la pestaña): *«filtros, buscadores, todo eso que le hace falta»* · *«sí,
> hazlo y corrígela»*. **Tamaño:** mediano (sólo la pestaña y un campo de lectura en la API; no escribe en Kepler, sin
> migración, sin permiso nuevo). **Evidencia:** pantalla de prod con las respuestas reales de prod (nivel A, API simulada
> con sólo lectura), base de prod en sólo lectura (nivel B) y el código (nivel C).

La ficha de §8b se escribió para el rezago de tres días viejos de la 03. Con la escritura encendida en las ocho tiendas,
el trabajo cambió de forma: es **el día de ayer, de cada tienda**. Los doce pasos, contra lo que se midió:

| # | Paso | Lo medido y lo que se decide |
|---|---|---|
| 1 | Propósito | ¿Qué día de qué tienda convierto ahora? (una pregunta, sin «y») |
| 2 | Quién entra | Desde el 11-dic, una persona de Finanzas convierte cada día, pero sólo en tres tiendas; antes convertían cuentas de administración. Entra en computadora (10 persona-días) y Dirección en celular (2) |
| 3 | El estado real | Cinco tiendas tenían tickets por convertir que nadie abría: la pantalla muestra una sucursal a la vez. En la 01, el día de ayer (833 tickets) estaba en el renglón 43 de 57, porque los días se ordenaban del más viejo al más nuevo. 180 tickets del 11-dic de la 01 salían en rojo («No se escribió», «Revisar») aunque otra factura ya los cubría: la global del día, o Kepler ya los tenía facturados |
| 4 | Qué ve primero | La bandeja de todas las sucursales (la de más importe, arriba) y, en una tienda, el día más nuevo con algo que convertir arriba |
| 5 | Qué no ve | El nombre de la tabla de pólizas de Kepler (`kdc…`): sale de la pantalla y se queda en el Excel. Tampoco el aviso de la escritura cuando no pide nada (encendida y sin tope). La cifra del botón «Pólizas escritas» se quita: contaba otro universo que la vista (la sucursal, de siempre, contra el mes, de todas) |
| 6 | Desglose | Bandeja → tienda (y su día más grande) → día → corte → ticket. Ya facturados: ticket → factura `UD1201` → qué pasó, con su motivo |
| 7 | Accesibilidad | Columnas «Día» e «importe» ordenables. Lo ya facturado, en tabla paginada y con la búsqueda del día (eran 546 renglones de lista). La dirección guarda la sucursal (o «todas»), el día, la vista, el mes y el filtro. Esc en la búsqueda la borra sin cerrar el día |
| 8 | Ligas | Ticket → factura `UD1201` → póliza (sin cambio) |
| 9 | ¿Le toca? | Sí. Las pólizas son de Contabilidad: se quedan en su vista, ahora con filtro de sucursal y búsqueda, y sus cifras cuentan lo que se ve |
| 10 | Maqueta | Abajo |
| 11 | Criterios | Abajo |
| 12 | Lo que la pantalla no resuelve | Quién convierte cada tienda (decisión de Edgar). La edad del dato de Kepler por tienda: la Suite la mide por tabla, no por tienda |

```
Tickets sin factura                         [cargado ahora] [?] [Actualizar]
La venta de mostrador sin factura, por día.
Sucursal [Todas las sucursales ▾]   Ver [Días por convertir | Pólizas escritas]

Por convertir, por sucursal          N tickets por $X con impuestos
Sucursal          Se pueden convertir   El día con más      No se escribieron
Padre Hidalgo     924 · $…              13/12/26 · 833      —
8 Esquinas        730 · $…              13/12/26 · 726      —
Yurécuaro         311 · $…              …                   —
…  (tocar una tienda abre la tienda y su día más grande)
```

**Decisiones de esta ficha** (de diseño, anunciadas; ninguna toca dinero ni escribe en Kepler):

- Los días van **del más nuevo al más viejo**, primero los que tienen algo que convertir. Esto reemplaza el orden de §8b.
- Un «no se escribió» que **ya cubrió otra factura** no pide nada: va en gris, con su motivo en palabras («Ya lo cubre
  la factura global del día», «Kepler ya facturó sus renglones»). No suma a «Revisar» ni a «no se escribieron». La API
  lo cuenta por día (`rechazado_cubierto`). En la lista de ya facturados, «Lo cubrió otra factura» se dice sólo si el
  motivo lo dice; si no, «Ya no está sin factura».
- **Todas las sucursales** es una opción del selector (`?sucursal=todas`). La pantalla abre en una sucursal, como
  antes, para no cambiar el camino de quien convierte hoy. Que abra en «todas» lo decide Edgar.
- Tras convertir, el panel pasa solo al siguiente corte que tenga algo que marcar, y lo dice con un aviso. No pasa si
  algún marcado no entró: primero se lee por qué.
- Los errores del servidor ya no se pintan tal cual (regla 20).

**Criterios de aceptación** (verificables en la pantalla viva):

1. En una tienda, el primer renglón es el día más nuevo con tickets por convertir.
2. El 11-dic de la 01 no muestra «Revisar»: dice «366 escritas · 180 ya los cubrió otra factura».
3. «Todas las sucursales» lista las tiendas del alcance, la de más importe arriba; una que no se pudo leer lo dice en
   su fila y se reintenta sola, sin tirar las demás.
4. Buscar un folio encuentra el ticket aunque ya esté facturado.
5. Esc en la búsqueda con texto la borra y el día sigue abierto, con sus marcas.
6. La dirección vuelve al mismo lugar al recargar.
7. Ningún texto de la pantalla nombra una tabla de Kepler.

**Rebanada 1 (CSU.47), 2026-12-14 🧪.** C2: `conRechazosCubiertos` en la pasada y el campo `rechazado_cubierto` del
contrato (3 pruebas). C3: todo lo de arriba (20 pruebas nuevas; 3 pruebas de antes cambian, por el orden y el nombre de
la tabla; la prueba negativa del rojo viejo falla como debe). Defecto de antes, hallado al mirar la bandeja: el selector
pedía Morelia Madero como `32`, su alias de Wincaja, en vez de `07`; se corrige en `SUCURSALES_POS`, que también usa
Facturas de contado. **Mirado** con el frente compilado en local y las respuestas reales de prod (API simulada, escrituras
bloqueadas), en escritorio, oscuro y 390 px: los criterios 1 a 7 y convertir un corte (pasa solo al siguiente y lo
dice). **No mirado:** Alto Contraste de Windows, lector de pantalla y el equipo de quien convierte. `ngc` sin errores, con su control; `check:pantalla`,
`check:tipo-pantalla` (la pestaña se declara `bandeja`), `check:templates`, `check:texto`, `check:estilos` y
`check:cifra` en verde.

**Queda como deuda con nombre:** la edad del dato por tienda; buscar un ticket en toda la tienda (hoy, en el día); un
endpoint de resumen por sucursal (la bandeja lee las tiendas de tres en tres con el endpoint de siempre); el selector de
corte nativo (`<select>`) por `p-select`; aligerar el día (un día de 911 tickets pesa 521 KB, la tercera parte en la
simulación por ticket, que no se pinta).

## 8h. El contrato de tabla en las seis tablas (CSU.48) — 2026-12-14

**Lo que pasó.** CSU.47 salió a prod el mismo día y Edgar preguntó: *«faltaron muchas cosas como poner un rango de
fechas, un total, poder ascendente o descendente las fechas… ¿por qué esa falta de criterio al generar interfaces?»*.
La causa: la corrección salió de la lista de hallazgos de la auditoría, no de lo que toda tabla tiene que tener. Ninguna
compuerta lo vio. Él contestó *«sí, hazlo en las cinco tablas y la skill»*. Al hacerlo, la compuerta nueva encontró una
sexta tabla: la póliza que se escribiría, con Cargo y Abono, sin orden y sin decir si cuadra.

**Las seis tablas, y lo que lleva cada una:**

| Tabla | Se ordena por | Renglón de total |
|---|---|---|
| Todas las sucursales | sucursal, lo que se puede convertir, el día con más, lo que no se escribió | sucursales leídas · tickets e importe · no escritos (una que no se pudo leer no suma un cero) |
| Días de una sucursal | día, lo que se puede convertir, lo que no se convierte, la conversión | días · tickets e importe · no se convierten · escritas |
| La póliza que se escribiría | cuenta, cargo, abono | cargos, abonos y **«cuadra»** o **«difieren por $…»** |
| Tickets del corte o del día | ticket, total, IVA, qué es, conversión | tickets · total · IVA · IEPS de lo que deja ver la búsqueda, todas las páginas |
| Ya facturados | ticket, factura, total, qué pasó | tickets · total |
| Pólizas escritas | factura, ticket, fecha, póliza, total, escrita | facturas · total |

**El rango de la fecha del ticket** va en la barra de filtros, con un solo selector para los días, la bandeja y las
pólizas. Se guarda en la dirección (`desde`, `hasta`). Con rango, la tira de cifras, la tabla y su total cuentan **el
mismo universo**: la respuesta de cada sucursal se recorta a sus días dentro del rango y su `por_clase` se vuelve a sumar
de esos días (`conRango`). Sin rango manda el total del servidor, como antes. «Ver todos» quita el filtro y el rango.

**Decisiones de diseño (de Claude, anunciadas):** el total suma en centavos; la casilla del renglón de total va vacía y
oculta al lector; a 390 px el total sobrevive al apilado como una ficha más, porque `dense-table.css` esconde el pie y
deja a cada pantalla traer el suyo; la regla global no se toca, porque cambiaría todas las pantallas a la vez.

**Lo que va a quedar para todas las pantallas:**

- la skill `diseno` §5a, «El contrato de tabla» (T.1 a T.6) y la lección, *corregir una auditoría no es parchar sólo sus
  hallazgos*; tres renglones en `auditoria-diseno/VALORES.md` §8;
- `npm run check:contrato-tabla`, que frena una tabla nueva con fecha o monto sin orden, o con dinero y sin pie. Nace
  con 619 fallas selladas en 187 archivos (394 de orden y 225 sin total, sobre 559 tablas); `push: false`, como
  `tipo-pantalla`, hasta que Edgar decida qué compuertas de interfaz frenan (D4 del anexo de EA).

**Medido.** 14 pruebas nuevas de las reglas: rango, totales, póliza y fechas de ida y vuelta. Prueba negativa: si
`conRango` no vuelve a sumar `por_clase`, 3 pruebas en rojo. La compuerta tiene 15 casos en su `--self-test`, y su
control es esta pantalla: quitar el orden de «Fecha» o el pie de pólizas la pone en rojo. **Mirado** con el frente
compilado en local y las respuestas reales de prod (escrituras bloqueadas):

- en claro y oscuro: el total de la tira es igual al del pie con y sin rango, en los días, la bandeja y las pólizas;
- el orden asc/desc en las seis tablas;
- la póliza dice «cuadra»;
- a 390 px, el campo de fechas y el total apilado.

**No miré:** Alto Contraste de Windows, lector de pantalla, ni el equipo de quien convierte.

**Límite de la compuerta, declarado:** sólo reconoce dinero y fechas por el rótulo de la columna. Una columna cuyo
dinero se nombra en el sub-rótulo («Se pueden convertir · importe») no cuenta, y quitarle el pie no da rojo. Rango,
dirección, «N de M» y exportar (T.3 a T.6) siguen a mano.

## 8i. La global de contado, pedida desde la Suite (CSU.GL) — ficha GRANDE · propuesta de Francisco, 2026-12-14; ✅ firmada por Edgar el mismo día

**El pedido literal** (Francisco, 2026-12-14): *«FACTURA GLOBAL CONTADO TIMBRADA DESDE LA SUITE»*. Reabre dos
decisiones firmadas: la **D1 de este anexo** (§6, «no toca factura global») y la **DC de la fase PDV** (Edgar,
2026-12-12: «la factura global la sigue haciendo Kepler; el emisor CFDI de la Suite sigue dormido»). Medido en
`pg-prod`, sólo lectura, el 2026-12-14; los guiones, en `C:\DEV\_tmp\fg-suite\` (fuera del repo). Este documento no
lleva importes: van en la tarjeta de decisiones, fuera del repo.

```
FICHA: CSU.GL — la global de contado, pedida desde la Suite y timbrada por Kepler
1. Acto:       timbrar desde la Suite la factura global diaria (U-D-6) de los tickets de contado de una sucursal
2. Quién:      Contabilidad la pide, en escritorio (D4) · Ingresos convierte tickets del mismo día en esta pestaña y ve
               qué ya entró · las cajeras dejan de hacerla · Edgar enciende por sucursal
3. Cuándo:     diario, al día siguiente del corte; no es un evento con gente a la vez; el cierre de año queda fuera
               del piloto (D7)
4. Tamaño:     GRANDE — tres papeles: sí · escribe en Kepler y timbra ante el SAT: sí · cambia lo que leen esta
               pestaña, NCC y las ventas: sí · evento: no
5. Datos:      «Lo medido», abajo; testigo = el XML timbrado (`fiscal.cfdis`, serie {suc}UD0601) y la póliza de Kepler
6. Heredado:   «Lo que toca», abajo
7. Decisiones: D1–D7 y R0, abajo: propuesta de Francisco (2026-12-14), firmadas por Edgar el mismo día (PR #779)
8. Rebanadas:  R0 medir → R1 sólo lectura → R2 armar el alta → R3 pedirla con interruptor → R4 botón y piloto
9. Pruebas:    abajo; simulacro con Contabilidad antes del piloto, con fecha de Edgar
```

**Lo medido (C0).**

| Qué | Hoy |
|---|---|
| Cuántas | Una `U-D-6` por sucursal y día, con todas sus cajas: 244 vivas y 3 canceladas del 14-nov al 14-dic, capturadas por 22 usuarios de Kepler distintos |
| Qué escribe Kepler en un paso | cabecera; renglones ligados al ticket (`c19`–`c23`); póliza D en `kdc2AAMM` (115 cargo; 205-001, 205-002 y 401-001 abono, la misma forma que la `UD1201`; 108 pólizas `U-D-6` en diciembre); el ticket a `F` con pendiente 0; y el CFDI con su PAC |
| El CFDI | serie `{suc}UD0601`; **un concepto por ticket** (`NoIdentificacion` = `UD10cc-folio-nn`, `01010101`, `ACT`, «Venta», cantidad 1); IVA 16 %, IVA 0 % e IEPS 8 % dentro de cada concepto (IEPS en 228 de 229 globales); `InformacionGlobal` con periodicidad 01; forma 01, `PUE`; el total del CFDI difiere de `kdm1.c16` en centavos |
| Nombre del receptor | depende de la sucursal: la 06 «PUBLICO EN GENERAL», la 04 «CLIENTE CONTADO», las otras seis «CONTADO» (229 XML desde el 14-nov) |
| Quién la hace desde el acuerdo del 13-dic | el 14-dic, Contabilidad hizo las de 01–04 al día siguiente (un mismo usuario, de 16:40 a 17:05); en 05–08 la hizo la cajera el mismo día: la carrera de CSU.45 sigue abierta ahí |
| El timbrador de la Suite | `libs/fiscal/src/lib/emision` (PAC SW): un emisor configurado y **0 CFDI timbrados**; no calcula IEPS ni mezcla tasas en un concepto, y pone `Meses` según la fecha del timbre |
| Lo que la global hace mal | re-toma renglones ya facturados que quedaron con `c24` (detector de CSU.45) · factura la pieza devuelta (`AUD-DAT.45`, fase NCC) · choca con la conversión del mismo día (CSU.45, 11-dic) |

**Cómo da de alta Kepler la global (lectura del programa, sin tráfico).** El cliente de Kepler guarda en su carpeta
`temp` la pantalla «Factura global» (`md_fac_glob.kpl`, versión `9.5-1.07`). Su `Alta()` hace **la misma llamada que la
Suite ya habla para los cobros** (CC.40): `AsXSP("libKDoc","DocNew", frn.dataPag())`, con `k_modo = f_global` y
`k_cfdi` versión 4.0 («todo se ejecuta como 1 solo proceso en servidor»). Los tickets viajan como renglones del
formulario (`k_mov`), cada uno con su documento previo (`k_natPrv`, `k_grpPrv`, `k_tipPrv`, `k_folPrv`); la persona
los elige en el diálogo `md_FE4doc_prvGl`, que no está en la carpeta. La periodicidad y el mes (`k_periodo`,
`k_meses`, `k_yearFG`) son campos de la pantalla. **Lo que contesta:** la lista de tickets va en el formulario, así que
la opción A es posible en principio. **Lo que no contesta (R0):** si el servidor revisa el pendiente al guardar (la
carrera del 11-dic dice que no), cómo se serializa el formulario byte por byte, cuánto tarda con miles de renglones y
qué regla usa el diálogo para ofrecer tickets.

**La ventana que escoge los tickets (2026-12-14, leída después de una global real).** Francisco timbró a las 21:15 la
global del 14-dic de la 04 (`0000311`) desde la pantalla de Kepler; el cliente bajó el diálogo `md_FE4doc_prvGl`
(«Documentos previos», `9.5-1.00`) y se leyó. Medido en prod, sólo lectura: entraron todos los tickets de contado del
día, todos quedaron en `F` con pendiente 0, y los dos que no entraron ya tenían su factura. Lo que dice el programa:

- **Sí deja escoger ticket por ticket.** La lista sale del procedimiento del servidor `k_doctosPrv`, filtrada por
  cliente (`CONTADO`) y por un rango de fechas; todos llegan marcados en `S` y cada uno se puede pasar a `N`. Con esto,
  la condición de D2 se cumple: la Suite puede pedir sólo los tickets que pasan su regla.
- **El rango de fechas, si nadie lo cambia, es el mes entero** (del 1 al 31). Quien la hace lo acota al día. Qué
  documentos ofrece `k_doctosPrv` (por saldo o por pendiente) está en el servidor y sigue sin leerse.
- **Frena si alguna caja de los tickets sigue abierta** («Las siguientes cajas están abiertas, debe cerrarlas para
  continuar»). El freno está en la pantalla, no en `DocNew`: la Suite tiene que hacer la misma revisión antes de pedir.
- **Los renglones de cada ticket se agregan a la global, y abrir la ventana dos veces los repite** (lo dice el propio
  código). La Suite arma la lista una sola vez y no repite un ticket.
- El nombre del receptor es el del cliente `CONTADO` del catálogo de esa sucursal (en la 04, «CLIENTE CONTADO»): se
  confirma lo inferido en D5.

**R0, medido (2026-12-14, 21:30–21:36).** Francisco lo hizo esa noche, después del horario y sin esperar el visto de
Edgar (decisión suya). Pasos: ya timbrada la global del día de la 04 (`0000311`), dos ventas reales y chicas en la
caja 3, el corte de esa caja y la global `0000312` sólo con esas dos. La captura con `pktmon` corrió en la laptop; se
descifró con la contraseña tachada y se borró. Lo que contestó:

- **El alta es una sola llamada**, `libKDoc.DocNew`, con `k_modo = f_global` y `k_cfdi` 4.0 `f_global`: 13.5 KB para
  2 renglones. Lleva la cabecera de la pantalla:
  - sucursal, almacén, grupo y tipo;
  - cliente `CONTADO` con su RFC, régimen y nombre;
  - periodo, mes y año;
  - uso, método y forma de pago;
  - totales.

  Lleva también **un renglón `k_mov` por partida de cada ticket**, con su referencia: `k_natPrv` = `D`,
  `k_grpPrv` = `10`, `k_tipPrv` = la caja, `k_folPrv` y `k_parPrv`. Al final va la sesión (`k_session`).
- **Kepler contestó en 2.4 s.** La respuesta trae `ok=1`, el folio, la póliza D (115 cargo, 401-001 abono) y el UUID
  del timbre, más su propio registro para deshacer (`xmlRollback`) del documento y del CFDI. **Alta, póliza y timbre
  son un solo paso del servidor**, como se esperaba en la forma A.
- **En prod (sólo lectura):** la global tiene sus 2 renglones ligados a los tickets, los 2 tickets quedaron en `F` con
  saldo y pendiente 0, y la póliza está en `kdc22612`.
- ⚠️ **La sesión viaja con el usuario y el rol que manda el cliente.** D6 (un usuario de Kepler propio para la Suite)
  aplica también a esto.
- **Lo que esto le ahorra a R2:**
  - La pieza del protocolo que la Suite ya usa para los cobros (CC.40) lee el alta real de la global y la vuelve a
    escribir **byte por byte** (13,530 de 13,530; un byte cambiado sale distinto). Falta llenar la forma, no el
    transporte.
  - La pantalla no arma los renglones: le pide al servidor la lista (`k_doctosPrv`) y los renglones de cada ticket
    (`k_docto`) con el mismo protocolo. R2 puede pedir lo mismo en vez de deducir el mapeo. Cruzados con el ticket en
    el ODS (sólo 2 renglones sencillos, así que prueba poco), los campos coinciden con columnas de `kdm2`, salvo
    `k_docto` (se arma con caja, folio y partida), `k_ivaDoc` y `k_doctoN` (configuración de documentos, `kdmm`) y
    `k_inv` (parece la existencia del momento).
  - ~~Falta capturar esas dos llamadas.~~ **Corregido el 2026-12-15:** la respuesta con los renglones (`k_docto`) sí quedó
    completa, y de las preguntas quedó el tamaño exacto, que alcanzó para reconstruirlas (R2, abajo). De la lista
    (`k_doctosPrv`) sólo falta la respuesta, y R2 no la usa: los tickets los escoge la Suite.
- **Lo que R0 no contesta:**
  - si el servidor rechaza un ticket ya facturado. No se prueba sobre lo vivo: va al ensayo de R3, en una copia;
  - el tiempo con una global de cientos de tickets (R2, contra una copia);
  - qué documentos ofrece `k_doctosPrv`.

  En la captura se perdió una trama: la respuesta de 272 bytes al primer turno de la sesión. Esa trama no era del
  alta.

**Las tres formas.**

| | A · la Suite elige y pide, Kepler timbra | B · la Suite timbra con su PAC | C · la Suite sólo prepara y revisa |
|---|---|---|---|
| Quién timbra | Kepler: su folio, su póliza, su PAC, su XML | la Suite (despierta el emisor dormido; el certificado de sello va al PAC SW, credencial de Edgar) | Kepler, como hoy |
| Lo que falta | R0 | IEPS, tasas mezcladas, un concepto por ticket, el mes del periodo y, aparte, escribir en Kepler documento, póliza y ticket: dos escrituras que no pueden ser una (CFDI vivo sin documento si la segunda falla) | — |
| Arregla la causa | sí | sí | no: detecta |

**Decisiones.**

| # | Decisión | Opciones | Propuesta de Francisco (2026-12-14) | Edgar (2026-12-14, PR #779) |
|---|---|---|---|---|
| D1 | ¿Quién timbra? | A · B · C (arriba) | **A**, con C como primera rebanada | ✅ **A**, C primero. El emisor de la Suite sigue dormido; la DC de PDV se mantiene: la global la sigue timbrando Kepler |
| D2 | ¿Qué tickets entran? | a) contado, de un corte cerrado, sin otra factura viva y sin lo devuelto · b) lo que toma Kepler hoy | **a**; si R0 dice que el alta no deja elegir, la Suite no la pide y avisa (C). **R0, 14-dic: la ventana sí deja escoger ticket por ticket** | ✅ **a** |
| D3 | ¿Cuándo? | a) al día siguiente, con los cortes del día cerrados · b) el mismo día, al cerrar la última caja | **a**; mientras se arma y después de timbrada, la Suite ya no convierte tickets de ese día | ✅ **a** |
| D4 | ¿Quién la pide? | a) Contabilidad, con un botón por sucursal y día · b) automática | **a**; automática, a decidir tras un mes sin fallas | ✅ **a** |
| D5 | Nombre del receptor | a) «PUBLICO EN GENERAL» en las 8 · b) lo de hoy | **a**, con el visto bueno del contador; parece ser el nombre del cliente de contado en el catálogo de Kepler de cada sucursal: se corrige aparte, sin esperar | ✅ **a**, con el visto bueno del contador antes de cambiar el catálogo |
| D6 | ¿Usuario de Kepler propio? | a) sí, antes del piloto · b) el de una persona | **a**, el mismo que pide CC: es la marca para cuadrar lo que pidió la Suite, y la contraseña viaja sin cifrar | ✅ **a**: no se usa la contraseña de ninguna persona |
| D7 | Piloto | a) la 04, una global, fuera de horario, sin las del 30-dic al 2-ene · b) otra | **a**; pasadas las dos pruebas de R0, **de la sucursal de menor operación a la de mayor** (Francisco, 2026-12-14). Por tickets por día, medido del 14-nov al 14-dic: 04 (piloto) → 05 → 06 → 02 → 07 → 08 → 01 → 03. La 08 no es la de más tickets, pero sí la de la global con más renglones | ✅ **a**, en ese orden |
| R0 | ¿Se mide el alta? | sí · lo platicamos | **sí**, cualquier día después del horario (Francisco, 2026-12-14): ya timbrada la global del día, se hacen **2 tickets de prueba** y se timbra una global sólo con esos 2, capturando el tráfico en la laptop. **Hecho el 2026-12-14 a las 21:35 (`0000312`), por decisión de Francisco, sin esperar el visto: ver «R0, medido».** La captura se borra (lleva la contraseña). Recomendación: en la 04 (la del piloto, donde Contabilidad ya timbra al día siguiente) y que los 2 tickets sean una venta real y chica, para no cancelar nada | ✅ **Dado por bueno**, pero timbró un CFDI real sin el visto: **el siguiente timbre real no sale sin el visto de Edgar**. Lo que falta medir (rechazo de un ticket ya facturado, tiempo con cientos de tickets) va contra una copia, nunca sobre lo vivo |

**Lo que toca.** Esta pestaña (CSU.35–48): la conversión y la global no pueden tomar el mismo día a la vez (D3) · el
cliente de Kepler de CC.40 (`libs/platform-core/src/lib/kepler/cliente/`) y su sesión por turnos · el timbrador de la
Suite, que sigue dormido con A · la fase NCC, que decide cómo se compensa lo ya devuelto · la DC de PDV y el ADR de
PDV, que se enmiendan si Edgar firma D1.

**Rebanadas.**

| Item | Capa | Qué | La usa primero | Espera |
|---|---|---|---|---|
| CSU.GL.0 | C0 | R0: cómo da de alta Kepler la global (leído el programa; falta la captura) | — | — |
| CSU.GL.1 | C0–C3 | R1: por sucursal y día, qué debe entrar y qué tomó Kepler; sólo lee | Contabilidad | D2, D3 y el «sí» |
| CSU.GL.2 | C1 | R2: el armador del alta reproduce byte por byte una global ya timbrada, sin mandarla | — | D1 y CSU.GL.0 |
| CSU.GL.3 | C2 | R3: pedir el alta, con interruptor por sucursal, tope 1 y usuario propio | — | D4, D6 |
| CSU.GL.4 | C2–C4 | R4: la ruta, su permiso y su reparto, el botón de Contabilidad y el piloto en la 04 | Contabilidad | D5, D7 |

**R1, construida (CSU.GL.1, 2026-12-15; sin soltar).** Sólo lee: la global se sigue haciendo en Kepler y la pantalla no
ofrece timbrar. Control: `node database/scripts/csugl1-factura-global-prod.js <desde> <hasta>` (sólo lectura).

La regla (D2 y D3), por ticket de contado del día de venta:

1. otra factura viva lo cubre todo → **ya con factura**, también si esa factura tuvo una devolución, completa o parcial;
2. su caja no ha cerrado → **espera su corte**;
3. lo demás → **debe entrar**; si una factura cubre una parte, entra el resto.

Contra eso se compara lo que llevan las globales vivas: lo que sobra es **de más** (facturado dos veces), lo que falta,
**de menos**, y si la factura no suma lo que llevan sus tickets del día, **difiere**. Cada parte se mide con las cantidades
del ticket y su total con impuestos, porque los renglones de la global van sin impuestos. Una global viva cuyos renglones
no han llegado a la Suite se pone en su día, para que nadie la timbre dos veces. Hoy no se lee: se timbra al día siguiente.

**Medido en prod, del 16-nov al 14-dic** (8 sucursales, 29 días, 200 globales completas dentro del rango; leído el 15-dic en
la mañana):

- La cabecera de cada global es lo que suman sus tickets y el XML (199 de 200) es la cabecera. Ninguna queda sin su día.
- De 229 días con global, 149 cuadran, 77 llevan algo **de más** (113 tickets) y 5 algo **de menos** (7 tickets).
- **Los 113 de más vienen de devoluciones.** Para devolver un ticket de contado, la caja primero lo convierte en factura y
  devuelve contra ella; el ticket vuelve a quedar vivo y la global lo toma otra vez. La ventana de Kepler deja marcarlos en
  `N` (arriba): se puede evitar hoy, sin esperar a R3. R3 los tiene que excluir. Cómo se corrige lo ya timbrado es de NCC.

**Lo que R1 no ve, dicho en su ayuda:** una devolución hecha sin decir de qué factura salió (Kepler no guarda la liga).
**Límites que no se construyen:** una factura con renglones de dos tickets (0 casos desde el 1-nov); si el SAT tiene viva la
global (`estatus_sat` dice «desconocido» en todas); dos facturas vivas del mismo ticket cuentan como una (es de CSU.45). Una
global del 2-nov difiere de sus tickets por unos pesos: es un renglón de 2,400 piezas, y Kepler redondea el precio sin
impuestos antes de multiplicar (medido con R2). No falta ni sobra ningún ticket; la pantalla todavía lo marca «difiere».

**La pantalla de R1.** Pestaña «Factura global» en Cortes y arqueos, después de «Tickets sin factura» (idea de Francisco), en
`/finanzas/cortes-sucursales/factura-global`, con el permiso y el alcance por sucursal de Cortes. Tipo `bandeja`.

1. **Ve, en orden:** los días que ya se pueden timbrar, el más viejo primero; luego los que esperan un corte.
2. **No ve:** lo ya timbrado (a un clic, con lo que sobró, faltó o difiere). Lo que no tiene nada que timbrar se cuenta al
   pie, y la sucursal de la que no llegó venta se nombra.
3. **Alcance:** del renglón al día en un clic; ahí, qué sigue, cada ticket con su motivo y sus documentos, el total por caja,
   la factura y su XML. Orden, total, Excel y la dirección guarda los filtros. Rango de 31 días o menos, hasta ayer.
4. **Ligas:** viene del corte de cada caja; lo que faltó lleva a «Tickets sin factura» con la sucursal y el día puestos.
5. **Le toca:** a Contabilidad (D4).

**R2, en prod (CSU.GL.2, 2026-12-15; PR #797).** Arma la solicitud y no la manda: no hay red ni base de datos, y nadie
la llama todavía. Tres piezas en `libs/finance/src/lib/cortes-sucursales/` y dos compartidas con los cobros:

- `factura-global.calculo.ts`: las cuentas de la pantalla, leídas del programa. Dos cosas que no se adivinan: el precio se
  redondea a centavos antes de multiplicar, y el IEPS de cada renglón no se redondea, sólo la suma.
- `factura-global-docnew.armador.ts`: lo que se le pregunta a Kepler por cada ticket, si su caja sigue abierta, y el
  formulario completo con lo que conteste.
- En platform-core, `cliente/formulario.ts` (combos, sesión y números, que nacieron en el cobro) y `cliente/consultas.ts`
  (las preguntas de una pantalla a su servidor).

**Medido:**

| Contra qué | Resultado |
|---|---|
| El alta real de R0, armada con la respuesta que Kepler le dio a la ventana (fuera del repo: lleva el nombre de una persona) | idéntica, 13,530 bytes de 13,530 |
| Las preguntas de la ventana, por su tamaño en la captura | iguales: 532, 1,512 y 160 bytes |
| Los renglones de las 487 globales timbradas del 16-oct al 14-dic, calculados desde sus tickets | 945,719 de 945,719 |
| IEPS, IVA y total de esas globales | 487 de 487, al centavo |
| El armador completo con ellas | arma 486; la otra mezcló ventas de dos días y la Suite hace una por día (D4) |

El control se repite con `node database/scripts/csugl2-cuentas-global-prod.js <desde> <hasta>` (sólo lectura). Si se redondea el
IEPS por renglón, fallan 465 de las 487: el control distingue. **La Suite sabe cuánto va a sumar la factura antes de pedirla.**

**Lo que niega, con su motivo:** un ticket ya facturado, cancelado, de otro día, de otro cliente o repetido · uno del que
Kepler facturaría otra cantidad que la que la Suite revisó · una tasa que no es de la casa · una caja sin el IVA por producto
· una venta de más de dos días, que Kepler no deja fechar · **una venta que se timbraría en otro mes**.

**Lo que se supo de paso.** El documento lleva la fecha de la venta, no la del timbrado, aunque se haga uno o dos días después.
Las 487 van a Diario, Efectivo, PUE y S01 (en las que tienen XML). Uno de cada cuatro días lleva un ticket a medias, del que
sólo entra lo que falta.

**Lo que R3 tiene que resolver antes del piloto:**

1. **El tamaño.** Un renglón pesa 1.8 KB: la global más grande del periodo (7,830 renglones) son unos 14 MB, y la Suite manda
   sin comprimir. El alta más grande que se ha mandado por este camino es de 46 KB. Se prueba en la copia; si no pasa, se
   escribe la compresión.
2. ~~**Cómo contesta Kepler por un ticket con IEPS.**~~ **Medido el 2026-12-16** con un ensayo en seco (abajo). Sigue sin verse uno
   con descuento o a medias: ese día no hubo. Si lo que Kepler facturaría no es lo que la Suite revisó, el armador se niega.
3. **El último día del mes.** En dos meses nunca se timbró en el mes siguiente: qué periodo debe llevar lo dice Contabilidad.
4. **La respuesta del alta no se guarda ni se registra completa:** sólo `ok`, folio, póliza y UUID, como ya lo hace el cobro.

**El ensayo en seco de un día completo (2026-12-16, 00:34; venta del 15 en la 04).** Francisco abrió la ventana, cargó los 213 tickets y salió
sin timbrar. La captura no trae ningún `DocNew`, y el día siguió sin global. Descifrada sin la contraseña y borrada. Contra eso, la Suite:

| Qué | Resultado |
|---|---|
| Los tickets que ofrece Kepler y los que toma la Suite | los mismos 213, cada uno por el mismo importe |
| La pregunta por los 213 (158,916 bytes) y la de la caja | idénticas, byte por byte, a las de la pantalla |
| Subtotal, IEPS, IVA y total de los 623 renglones (400 con IEPS, 147 con IVA) | los cuatro iguales a los de la pantalla, al centavo |
| Controles: un peso de más en un ticket; sin el último ticket | se niega; da otro total |

La factura no suma lo mismo que los tickets: son unos pesos por redondeo, ya en la pantalla de Kepler. Lo que enseñó y no se sabía:
**Kepler parte en tramas de 2,000,000 de bytes una respuesta más grande** (ésta fue de 3.1 MB, en dos). La Suite la junta: probado con las
tramas tal como llegaron, y de todos modos pregunta de 50 en 50. Contestar por los 213 le tomó 10 segundos. ⛔ **NO MEDIDO:** cuánto tarda
en timbrar un día completo; eso es del ensayo en la copia.

**R3a, construida (CSU.GL.3.1, 2026-12-15; sin soltar).** El escritor: pregunta, arma, revisa y pide. Nace apagado y nadie lo
llama: la tabla de pedidos es R3b, y el botón y su permiso, R4. En `factura-global.escritor.ts` y `factura-global.encabezado.ts` (folio,
almacén, cliente y agente, leídos del ODS), con `ops/prod/kepler-cliente/factura-global.ts` para el ensayo.

- **El orden:** ¿ya hay global de ese día? → ¿Kepler tiene tickets que la Suite no conoce? → ¿alguna caja sigue abierta? →
  se arma → **se repite todo justo antes de pedirla**, y si algo cambió no se manda → se pide.
- **Lo que contesta:** escrita · rechazada (con lo que dijo Kepler) · sin enviar · **en duda**. Sin respuesta no se da por
  fallida: se busca en Kepler, y sólo es nuestra si lleva los mismos tickets. Si Kepler dice «no» y la global está, también es duda.
- **El ensayo** (`--ensayar`) llega hasta tener la solicitud lista y se detiene. Para pedirla (`--dar-de-alta`) exige que el
  servidor esté declarado como copia y que se escriban sucursal, día, cuántos tickets y cuánto suman.

| Contra qué | Resultado |
|---|---|
| Un Kepler simulado aquí, con los tickets reales de la 04 del 14-dic | el ensayo suma lo mismo, y los mismos tickets, que las dos globales que timbró Kepler ese día |
| Ese simulado: rechaza · timbra y no contesta · se le pide dos veces | rechazada · en duda · la segunda no sale |
| La lectura de prod (sólo lectura): un día sin global, dos con global, uno con la caja abierta | arma el primero; niega los otros tres, con su motivo |
| Romper el escritor a propósito, de una cosa a la vez | 24 de 24 los caza su prueba |
| El día más grande (7,830 renglones), simulado | 7.7 s de ida y vuelta; antes de arreglar cómo se recibe, 43.5 s |

**Dos cosas que R2 traía mal y se corrigieron aquí.** El armador sólo aceptaba tickets «nunca facturados», y Kepler también
deja facturar los que tuvieron una factura cancelada o a medias: un día con uno de ésos no se habría podido pedir. Y el guion de
los cobros (`alta-cobro-cfdi.ts`) dejó de empaquetar, porque a su lista de piezas le faltaban dos; ningún trabajo del CI lo ve.

**R3b, construida (CSU.GL.3.2, 2026-12-15; sin soltar).** Los pedidos. Una persona pide la global de un día y queda guardada; el
*worker* se la manda a Kepler y anota qué pasó. **Nace apagada y ninguna ruta la llama: el botón, su permiso y el reparto del permiso son
de CSU.GL.4**, para que la llave nazca junto con lo que abre. Las reglas, en `factura-global.pedido.ts`; la tabla
`finance.global_invoice_kepler_writes`, en la migración `20261215194457`.

- **Quién la manda.** El worker y no la API: el día más grande ocupa cerca de 1 GB de memoria y detiene el proceso 1.2 s (medido en R3a).
  Lo despierta el pedido, sin reloj.
- **Una por sucursal y día.** Lo impide un índice único, no una pregunta previa: con doble clic, dos personas o dos workers sale una sola.
- **Se revisa tres veces que sea lo que la persona vio:** al pedirla (cuántos tickets y cuánto suman), antes de mandarla (los mismos
  tickets, cada uno por lo mismo) y en el escritor, contra el Kepler vivo. Si algo cambió, no se manda y dice qué.
- **Los estados:**

| Estado | Qué significa | Cómo sale |
|---|---|---|
| pendiente | pedida, sin mandar | se manda; si pasa una hora, caduca: no se timbra por sorpresa |
| escribiendo | el worker la está pidiendo | con lo que contesta Kepler; si pasan 25 minutos, el proceso murió y queda en duda |
| **en duda** | se mandó y no se sabe si quedó | ⛔ nunca se repite sola: se busca en Kepler. Si a los 15 minutos no está, una persona la descarta y dice por qué (R4 puso la espera: antes se podía descartar mientras Kepler la estaba timbrando) |
| escrita | Kepler la tiene | si allá la cancelan, el día se puede volver a pedir |
| rechazada · descartada · de baja | en Kepler no hay nada | se puede pedir otra |

- **No se cruza con la conversión a factura no fiscal (U-D-12).** Las dos toman los tickets de contado del día: con tickets en la cola de
  conversión no se pide la global, y con la global en proceso no se confirma una conversión.
- **Para encenderla hacen falta tres cosas a la vez:** en el secreto `kepler-push` (lo leen la API y el worker),
  `KEPLER_FACTURA_GLOBAL_ESCRITURA=encendida` y el usuario de Kepler de la Suite (`KEPLER_GLOBAL_*`; el de los cobros no sirve), y el
  interruptor de la sucursal. Sólo la 04 tiene interruptor: apagado y con tope
  de 1 al día. `DISABLE_FACTURA_GLOBAL=true` la apaga entera.

| Contra qué | Resultado |
|---|---|
| De punta a punta aquí (el servicio y la pasada del worker, un Postgres real con el rol de la app y un Kepler simulado), con los tickets reales de la 04 del 14-dic | los mismos tickets y el mismo total que timbró Kepler ese día |
| Ese simulado: rechaza · corta sin escribir · timbra y no contesta · cancelada en Kepler | rechazada · en duda · escrita, con aviso de comprobar el timbre · se vuelve a pedir |
| Un Postgres real: doble clic, dos workers, apagada, tope, el día cambió, proceso muerto, otro tenant, borrar | 13 de 13 |
| Romperla a propósito, de una cosa a la vez | 41 de 41 las caza su prueba |

**Falta de R3:** el ensayo en la copia (CSU.GL.3.4). Comprimir lo que se manda (CSU.GL.3.3) queda en pausa: el mensaje viaja partido en
tramas chicas, iguales a las que Kepler ya acepta con los cobros, así que sin comprimir sólo tarda más en la red. Se hace si el ensayo
enseña que estorba. ⛔ **NO MEDIDO:** el día más grande dentro del
worker de producción, que tiene 2 GB de tope y hace otras cosas a la vez. Se mide en ese ensayo, antes de pasar de la 04.

**R4, construida (CSU.GL.4, 2026-12-15; sin soltar).** El botón de Contabilidad, su permiso y su reparto. **Nace apagado:** mientras
ninguna sucursal esté encendida, la pestaña se ve como hoy. El piloto (D7) no empieza hasta el ensayo en la copia y el visto de Edgar.

- **El permiso** es `FINANCE_CORTES_TIMBRAR_GLOBAL` («Timbrar la factura global»), sólo para el puesto `contabilidad` (D4). Ver los pedidos
  sólo pide ver Cortes. Pedir, buscar y descartar piden la llave y alcance de escritura en la sucursal. Lo reparte la migración
  `20261215220801`, que cuenta cuántas personas alcanzan la llave *y* la pantalla, y **se detiene si no hay ninguna**. Va a prod antes que el
  código, y la gente tiene que volver a entrar. **Medido en prod el 2026-12-15** (sólo lectura): las 6 personas con ese puesto ya ven Cortes
  y las 6 pueden escribir en todas las sucursales, así que la migración no se detiene y el botón les aparece a todas. **Sólo Contabilidad**
  (Edgar, 2026-12-15, por medio de Francisco) **y dos cuentas por su nombre, `superoot` y `superuser`** (Francisco, 2026-12-16). El
  acceso total de la plataforma por sí solo no basta: a las otras 8 personas que lo tienen la pantalla no les enseña el botón y el
  servidor les contesta 403. Las tres rutas exigen la llave de la persona, y a esas dos cuentas se la da la misma migración en
  `identity.user_permissions`, no el código. Medido el 2026-12-16: las dos pueden escribir en todas las sucursales.
- **La ruta:** `finance/cortes-sucursales/factura-global/pedidos` (lista, pedir, `:id/buscar`, `:id/descartar`). La pantalla manda cuántos
  tickets y cuánto suman, no cuáles: los saca otra vez el servidor, y si algo cambió no la pide y dice qué.
- **El botón** vive al pie del panel del día (`factura-global-timbrar.component.ts`), con lo mismo que dice arriba. Pregunta antes, y el foco
  cae en «Revisar otra vez». La pantalla vuelve a leer cada 4 segundos sólo mientras hay algo en curso.

| Qué pasa | Qué ve la persona |
|---|---|
| Lista, en una sucursal encendida | «Timbrar global» |
| La está haciendo Kepler | «Timbrando»; se puede cerrar. Si a los 2 minutos no se ha mandado, «Cancelar pedido» |
| Quedó | folio, folio fiscal, póliza y quién la pidió, y «Abrir siguiente» |
| No se sabe si quedó | «Por confirmar», primero en la lista: sólo «Buscar en Kepler»; sin ella a los 15 minutos, «Descartar pedido» con su porqué |
| Kepler dijo que no | por qué, y se puede intentar otra vez |
| Sin la llave · con el tope del día lleno · con más de dos días · sucursal apagada | sin botón, y dice quién o dónde se timbra |

**La ficha de la pantalla (cambia lo de R1 en):** 1, primero va lo que está por confirmar · 2, sin sucursal encendida no aparece nada nuevo ·
3, de la lista al botón, un clic; con la pregunta, dos · 4, al terminar ofrece la que sigue · 5, la timbra Contabilidad; los demás con Cortes
sólo ven cómo va.

| Contra qué | Resultado |
|---|---|
| El servidor, con un Postgres real y un Kepler simulado | 157 de 157 |
| La pantalla: reglas y componente | 69 de 69 |
| La pantalla armada y con respuestas simuladas, en escritorio, Fold 7 y celular, claro y oscuro | 354 de 354 |
| La migración del permiso: subir, repetir, bajar, sin nadie que alcance, con un `false` puesto a mano | limpia; se detiene donde debe |
| Romper las reglas a propósito, de una cosa a la vez | 56 de 56 las caza su prueba (34 de la pantalla, 22 del servidor) |

⛔ **Sin probar:** con una persona de Contabilidad y con un Kepler de verdad (es CSU.GL.3.4 y el piloto).

**Lo que falta de afuera para ensayar de verdad:** una copia del *servidor de aplicación* de Kepler (no sólo de su base), que no
timbre ante el SAT, y un usuario de Kepler para la Suite (D6). Los da Sistemas. Kepler trae un parámetro de pruebas de
timbrado (`K_TEST`, hoy en 0); no se ha probado qué hace.

**De dónde salió la pantalla de R4: la maqueta (2026-12-14, fuera del repo).** La misma pestaña, con el botón de timbrar dentro del detalle y
arriba de todo la global que quedó sin respuesta de Kepler. Los cuatro caminos que no son el feliz: falta un corte → no hay
botón · un ticket se facturó mientras se revisaba → no se timbra y pide confirmar el nuevo total · Kepler no contestó → sólo
deja buscarla, no pedirla otra vez · sucursal fuera del piloto → «Se hace en Kepler».

**Pruebas (A.3b).** Cada escenario con su respuesta: corte abierto → *frena* · ticket que se convierte mientras se
arma → *frena* (se relee antes de pedir) · devolución del mismo día → *corrige* (entra sin lo devuelto, D2) · ticket con
otra factura viva → *frena* ese ticket · la cajera ya hizo la global del día → *frena* · Kepler se cae a la mitad →
se lee si timbró antes de reintentar · doble clic → una global viva por sucursal y día · la del 31 timbrada el 1 → el
mes del periodo · escala de la 08 (la global con más renglones de la red) · el mismo ticket dos veces en la lista → *frena* (la pantalla de
Kepler lo permite). Contra una copia, nunca sobre lo vivo; un
control por familia de fallas.

**No medido.** El tiempo del alta con miles de renglones (la prueba de R0 lleva 2 tickets: lo mide R3 contra una copia; armarla tarda menos de un segundo); si el servidor revisa el pendiente; qué
documentos ofrece `k_doctosPrv` en el servidor (la ventana ya se leyó: ver arriba).
**El piloto, timbrado (CSU.GL.4.2, 2026-12-17, 01:06).** La venta del 16-dic de la 04, pedida por Francisco desde la pestaña con
`superoot`: Kepler la timbró en poco más de un minuto (folio `0000314`), con los mismos tickets que enseñaba la pantalla. Fue con el
visto de Edgar y sin el ensayo en la copia (CSU.GL.3.4), que Edgar decidió no esperar; el usuario de Kepler es el de los cobros de la
Suite (D6). ⚠️ El total timbrado difiere en unos pesos de la suma de los tickets que pidió la Suite: falta que Contabilidad mire la
póliza y el CFDI. El mismo día Edgar abrió las ocho tiendas como canario, con tope de 3 por día (CSU.GL.4.3). El detalle, en el tracker.

### R5. La factura impresa y su XML (CSU.GL.5) — ficha, mediano · propuesta de Francisco, 2026-12-17; ✍️ firmada por Edgar el 2026-12-17

**Firma (2026-12-17, en persona).** Edgar contestó **D8 a** y **D9 a**. Confirmó además D4 (timbran Contabilidad, una persona de
Finanzas operativo y los dos usuarios de acceso total) y D7 (la 05 sigue cuando Contabilidad revise la póliza y el CFDI del piloto). Después, el mismo día, Edgar abrió las ocho tiendas a la
vez como canario, con tope de 3 por día (CSU.GL.4.3), en lugar del orden de D7.

**Acto.** Imprimir la factura global o guardarla en PDF, y descargar su XML, desde el panel del día. Hoy se entra a Kepler por las dos
cosas. **Quién.** Contabilidad y Finanzas operativo, al terminar de timbrar y cuando el contador la pide. **Tamaño.** Mediano: dos
papeles, y R5b guarda un dato nuevo. No escribe en Kepler ni timbra nada. **Crítica del plan con Codex** (sólo lectura, 2026-12-17):
cambió D9 y agregó las comprobaciones de R5b; lo que encontró está incorporado abajo.

**Medido (2026-12-17, sólo lectura).**
- **El XML de una global tarda, y a veces no llega.** De las 758 de los últimos 90 días, 23 (3 %) no lo tienen, la más vieja desde el
  1-nov: el carril de emitidas de ContPAQi trae la cabecera y no pide el XML (`--xml` está apagado). De las otras 735, 249 llegaron por la
  descarga del SAT y de 486 no se identificó la vía. La del piloto no había llegado 14 h después de timbrada.
- **La respuesta de Kepler al timbrar ya trae el CFDI completo** y hoy la Suite lo tira. Con la de R0: el sello valida contra el
  certificado, con un centavo cambiado deja de validar (control), y todos los datos son los del XML que mandó ContPAQi.
- **La cadena original se arma desde el propio comprobante**, no se toma la que manda Kepler (ésa no probaría que lo guardado es lo
  sellado). Con 46 globales reales de las 8 sucursales: las 46 validan; con un centavo o un ticket cambiado, se rechazan las 46.
- «Ver factura» ya descarga el XML, pero pide `FISCAL_CFDI_VER`, que abre **todo** el almacén de CFDI, no sólo las globales.
- El PDF de Kepler pesa decenas de MB y corta en el borde los sellos y la cadena original.
- **La muestra** (hecha con una global real, fuera del repo): 5 hojas y 95 KB con un día normal de la 04; 22 hojas y 248 KB con el día
  más grande de la red. Cuadra contra su XML, y el QR se lee y lleva al folio, al total y al sello de esa factura. Si algún ticket trae
  descuento sale una columna más (sin ella ese renglón no cuadraba a la vista); si no, la hoja es la misma.
  **Diseño de la hoja: aprobado por Francisco el 2026-12-17.**

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| D8 | ¿Quién la imprime y baja su XML? | a) quien ya ve la pestaña, y sólo de facturas globales · b) darle `FISCAL_CFDI_VER` a cada persona | **a**: b abre documentos que no tienen que ver con esto. Es lo mismo que ya hacen la bandeja de gastos (PGP.122 S.13) y los avisos de entrega (PQ.151) |
| D9 | ¿De dónde sale el XML recién timbrada? | a) de la respuesta de Kepler, guardado en el pedido de la global · b) de la respuesta de Kepler, guardado en `fiscal.cfdis` · c) se espera a que llegue | **a**: queda en el mismo paso que marca la global como hecha, y no lo lee nadie más. Con b la fila se adelanta horas al cierre mensual, al cruce de ingresos y a las cancelaciones; c deja 3 de cada 100 sin XML |

**Rebanadas.**
- **R5a — imprimir, PDF y XML** de cualquier global cuyo XML ya llegó. Sin migración. La ruta `:uuid/xml` sólo entrega una emitida, de
  ingreso, con la serie de una global y de una sucursal en el alcance de quien pregunta. El visor de «Ver factura» es el que ya existe y
  aprende a leer de esa ruta, así que deja de pedir `FISCAL_CFDI_VER` en esta pestaña. `con_xml` sale de la misma fila que el UUID.
  Archivos: `factura-global.{sql,ts,service,controller}`, `factura-global.contract.ts`, `cfdi-visor.component.ts`,
  `finanzas-factura-global.component.ts` y uno nuevo para el documento.
- **R5b — disponibles al momento de timbrar:** de la respuesta de Kepler se toma **sólo** el nodo del comprobante y se guarda en
  `finance.global_invoice_kepler_writes` (una columna nueva, que puede ir vacía), en la misma transacción que lo pasa a `escrito`. Antes se
  comprueba: el sello contra el comprobante, que el timbre sea de ese sello, y que UUID, serie, folio y total sean los de la global que
  Kepler confirmó. Si algo no coincide no se guarda, se registra cuál comprobación falló y la global queda timbrada igual. Cuando el XML
  está en `fiscal.cfdis`, se usa ése. Lo demás de la respuesta no se guarda ni se registra. Archivos: `factura-global.{escritor,kepler,pedido,
  bitacora}`, `factura-global.pedidos.service.ts`, uno nuevo para el comprobante y una migración.
- **Lo que R5b no cubre:** si la respuesta de Kepler se pierde y la global se confirma después, su XML llega como hoy. Tampoco se verifica
  el sello del SAT (hace falta su certificado): el QR la abre en su verificador.

**R5b, en código (2026-12-17, sin soltar).** Lo que se construyó y lo que se midió para decidirlo (en `pg-prod`, sólo lectura):
- **El sello se verifica en una pieza compartida**, `libs/platform-core/src/lib/sat/cfdi-sello.ts`. Arma la cadena original del Anexo 20
  con el propio comprobante y la verifica con su certificado. Además pide un solo timbre, y que sea de ese sello. Se probó con las 734
  globales de las 8 sucursales que tenían XML en los últimos 90 días: las 734 validan y sus datos son los de su fila. Con un centavo más en
  el total o en un importe, o con otro folio, se rechazan las 734. Tarda hasta 80 ms por factura.
- **El total se compara con el margen de redondeo de la pestaña, no al centavo.** El total que Kepler guarda en su cabecera coincide al
  centavo con el del XML sólo en 15 de 733. Dentro del margen con que la pestaña ya dice «cuadra», coinciden 732 de 733. Comparando al
  centavo casi ninguna se guardaría. La que queda fuera del margen se queda sin el XML de la respuesta y le llega por ContPAQi, como hoy.
- **De la respuesta se toma un solo camino fijo**: `resLib › KDMX › CFDI › resLibFE › XMLsat › cfdi:Comprobante`, con un nodo de cada
  nombre en cada paso. No se busca a fondo.
  - Lo demás de la respuesta no se guarda ni se registra.
  - La bitácora y el aviso sólo dicen qué comprobación falló, sin valores.
- **Si guardar el XML falla, la global queda escrita sin él.** El pedido dice por qué, sólo con el código del error. Lo guarda únicamente el
  proceso que gana el paso a `escrito`.
- **El panel y la descarga leen el XML del pedido mientras no llega a `fiscal.cfdis`.** Cuando llega, manda el de `fiscal.cfdis`. Si el
  folio fiscal del pedido no es el que trae `fiscal.cfdis`, no se usa.
- **Diferencias con la ficha:**
  - No se tocaron `factura-global.kepler` ni `factura-global.bitacora`: la bitácora ya guarda lo que se le pasa, y sólo si gana el paso.
  - Sí se tocaron `factura-global.{sql,ts,service}`, para leer el XML del pedido.
  - La migración `20261217224940` agrega la columna `kepler_cfdi_xml` y una restricción: sólo puede tener XML un pedido con folio
    fiscal, y sólo en `escrito` o `de_baja`.
- **Las pruebas se probaron rompiendo el código** (en una copia fuera del repo, una cosa a la vez): de 38 roturas, las pruebas cazan 37.
  - La que queda no cambia nada: el lector de XML ya tolera el BOM.
  - Que el servicio use `guardarConclusion` sólo lo caza la prueba contra Postgres real.
  - Al correrlas apareció una prueba que fallaba 1 de cada 64 veces: cambiaba la primera letra del sello por «A», y a veces ya era «A».
    Se corrigió y pasó 15 de 15 veces.
- **La prueba contra un Postgres real** (`factura-global.comprobante.base-real.spec.ts`, con el rol de la app y RLS) se corrió en local
  el 2026-12-17, en un contenedor desechable, junto con la de R3: 20 de 20. ⚠️ El CI no la corre, porque no tiene `CSU_TEST_DB_URL`.
- ⚠️ **NO MEDIDO:**
  - **Cuánto tarda la cabecera de la global en llegar al ODS.** El panel lista la global desde ahí, así que «recién timbrada» quiere decir
    «en cuanto llega su cabecera». Se mide con la primera global real que se timbre con R5b.

**Pruebas (A.3b).** XML que no ha llegado → lo dice y no ofrece un PDF vacío · UUID que no es de una global → 404 · sello que no valida →
no se guarda y la global queda timbrada igual · comprobante de otro folio, total o UUID → no se guarda · dos procesos con el mismo pedido →
guarda el que ganó la transición · sucursal fuera del alcance → 403 · el XML llega después a `fiscal.cfdis` → se usa ése · un día con
descuento · el día más grande · la hoja impresa contra su XML: tickets, impuestos y total · el QR leído con un lector.

**Lo que no entra.** Mandarla por correo, cancelarla, y el PDF de otras facturas (las de proveedor traen otros complementos). Tampoco
completar las que ya están sin XML: se arregla con `--xml` en el carril de emitidas, pero ése lo pediría para todo el histórico y su costo
está **sin medir**.

### R6. La global de la semana (CSU.GL.6) — ficha GRANDE · propuesta de Francisco, 2026-12-20; ✍️ firmada por Edgar

**Firma (en la tarjeta de decisiones; lo confirmó Francisco el 2026-12-29).** Edgar contestó «Sí» a la recomendación de cada
decisión: **D14 a**, **D15 a**, **D16 a**, **D17 a**, **D19 b**, **D20 a** y **D21 a**; en **D18**, que se decide antes de pasar a una de
las cuatro sucursales donde trabaja la conversión, y en **D22**, que Contabilidad revisa en Kepler los tickets que quedaron dos veces y,
de preferencia, cancela sus facturas no fiscales. Siguen con el contador D15, D17 y el plazo de 24 horas.

**Acto.** Pedir desde la Suite **una** factura global por sucursal y semana, en lugar de una por día. La semana va de lunes a domingo y
se corta al fin de mes. **Para qué** (Francisco): menos globales que timbrar y revisar, y que el cliente tenga hasta el cierre de la
semana para pedir su factura a nombre sin chocar con la global. **Quién.** La pide Finanzas operativo el lunes, y Contabilidad revisa la
póliza y el CFDI. Las dos, en su computadora de oficina. **Cuándo.** El piloto es en Yurécuaro, con la semana del 4 al 10 de
enero de 2027, que la Suite pide el lunes 11 (D20). **Tamaño.**
Grande: escribe en Kepler y timbra ante el SAT, la usan dos papeles y cambia reglas que leen otras piezas (el control «Cuadra», la bandeja de tickets sin factura y la conversión masiva). No es un evento con gente
a la vez. **Crítica del plan con Codex** (sólo lectura, 2026-12-20): encontró cuatro huecos graves, los cuatro comprobados en el código
(ver «Lo que la crítica cambió», abajo). ⛔ Lo que más preocupa: **que dos pedidos no se traslapen no impide que un ticket se facture dos
veces**; hay caminos que quedan fuera de esa garantía.

**Medido (2026-12-20, sólo lectura en `pg-prod` y en el programa de Kepler).**
- **Kepler ya la permite.** `md_fac_glob.kpl` tiene el combo `k_periodo`, con el catálogo de periodicidad del SAT (el bimestral, sólo
  para persona física), y los combos de mes y año (`k_meses`, `k_yearFG`). La ventana que escoge los tickets (`md_FE4doc_prvGl`) los
  busca por rango de fechas, y por omisión toma el mes. La fecha del documento no puede ir al futuro ni más de 2 días atrás (`Fecha()`).
  El combo lo llena `kepler_ods.kdfe33satper`, igual en las nueve bases de Kepler: `01` Diario, `02` Semanal, `03` Quincenal,
  `04` Mensual y `05` Bimestral. La semana va como «Semanal», `02`, en el mismo lugar donde hoy va «Diario», `01`; cómo viaja byte por
  byte lo dice el testigo de R6a.
- **Nadie la ha hecho.** Todas las globales de 2026 con XML dicen periodicidad `01` (diario). En 60 días, sólo una global tomó tickets
  de más de un día.
- **Una semana pesa varias veces un día.** La semana más grande de una sucursal grande es casi 5 veces el día más grande que se ha
  timbrado. Ese día lo timbró Kepler; desde la Suite sólo se ha timbrado un día chico. En las dos sucursales más chicas, la semana cabe en
  lo que Kepler ya timbra en un día. El CFDI lleva un concepto por ticket: el del día más grande pesa menos de 1 MB.
- **11 de las 52 semanas de 2026** (de lunes a domingo) cruzan de un mes a otro.
- **Casi todos los clientes piden su factura a nombre el mismo día** (97 %).
- ⚠️ **La conversión masiva (CSU.45) compite con la global.** Está encendida en las 8 sucursales y convierte un ticket en cuanto su
  corte está cerrado. Casi siempre lo hace al día siguiente, con una persona que la confirma. En cuatro sucursales toma entre la sexta parte y
  casi la mitad de los tickets de contado; en las otras cuatro, ninguno. En una sucursal semanal tendría la semana entera para tomarlos antes que la
  global (D18). Ya pasó con el día: el 11 de diciembre, en Padre Hidalgo, la global de Kepler y la conversión tomaron los mismos tickets
  con minutos de diferencia. Lo resuelve Contabilidad aparte (D22).
- **La solicitud de alta sólo viaja al timbrar.** La pantalla de Kepler manda el `DocNew` completo, con su periodicidad, al aceptar
  (`Alta()`); antes sólo pide la lista de tickets (`k_doctosPrv`, con el rango como `fec:'inicio'-'fin'`) y los renglones de cada uno
  (`k_docto`), y ésos ya se capturaron en R0. Un ensayo en seco no puede enseñar la solicitud de una semana: por eso el testigo salió de
  un alta real (abajo).
- **Ya hay una semanal, y es el testigo (2026-12-28).** Francisco timbró en Kepler la `0000320` de Yurécuaro con «Semanal», fechada el
  domingo 27, con los tickets pendientes del 24, el 26 y el 27, y con la captura corriendo. Su solicitud es igual a la de la diaria
  `0000316` campo por campo, en el mismo orden y con los mismos campos en cada renglón; sólo cambia `k_periodo`, de «Diario» `01` a
  «Semanal» `02` en sus ocho hijos, además de lo propio de cada documento (folio, fecha, `k_vence` e importes). `k_extra3` va en «0»
  porque la pantalla lo recalcula al cambiar la fecha; la Suite lo manda vacío, como en las diarias que Kepler ya aceptó, y desde CFDI 3.3
  la pantalla no lo usa. Cuadra con tres controles: los renglones y los tickets por día de la solicitud, los de la global en el ODS y los
  tickets que estaban pendientes antes de timbrar. El XML todavía no llega a `fiscal.cfdis`: su periodicidad se lee cuando llegue.
- ⚠️ **La semana no cabe en una trama.** La pantalla parte la solicitud en tramas de menos de 2,000,000 bytes, siempre en el límite de una
  cadena; la Suite hoy la manda en una sola (`enmarcar`, `libs/platform-core/src/lib/kepler/cliente/mensaje.ts`), y nunca ha mandado una
  de más de 2 MB. La de la `0000320`, sólo tres días de una de las dos sucursales más chicas, ya iba en dos. Que Kepler acepte una trama más grande está
  NO MEDIDO, y el precedente de tramas mal cortadas es que el servidor cierra la conexión sin escribir nada. Partirla como la pantalla va
  en R6a, antes de pedir cualquier semana. Testigos: las solicitudes de la `0000316` y la `0000320`.
- **Cuánto tarda el alta.** Tres altas reales (la `0000314` desde la Suite, la `0000316` y la `0000320` en Kepler) van a unos 0.16 s por
  ticket más unos 35 s: la de la `0000320` tardó dos minutos. A ese ritmo, la semana de una sucursal chica cabe en los 10 minutos que la
  Suite espera la respuesta (`ESPERA_DEL_ALTA_MS`), y la de una grande no.
- **El plazo del SAT:** la global se emite a más tardar 24 horas después del cierre del periodo. Lo confirma el contador.

**Heredado: lo que hoy está amarrado a un día.**

| Pieza | Hoy | Con la semana |
|---|---|---|
| `factura-global-docnew.armador.ts` | `k_periodo` fijo en «Diario»; la fecha es la del día de venta; cada ticket, de ese día; a lo más 2 días atrás y en el mismo mes | el periodo y su rango; cada ticket, dentro del rango; la fecha, el último día del periodo (D17) |
| `enmarcar` en `libs/platform-core/.../kepler/cliente/mensaje.ts` (compartido por toda escritura en Kepler) | una sola trama, del tamaño que sea | tramas de menos de 2,000,000 bytes cortadas en el límite de una cadena, como la pantalla; lo de menos de 2 MB sigue saliendo igual, byte por byte |
| `factura-global.sql.ts` y `factura-global.ts` (R1) | los tickets y el estado, por día | por periodo; un día de una semana abierta no está «por timbrar» |
| `finance.global_invoice_kepler_writes` | un pedido vivo por sucursal y día (índice único) | un pedido vivo por sucursal y periodo, y la base niega dos que se traslapen |
| `factura-global.pedidos.service.ts` | pedir, la exclusión con la conversión y la búsqueda en Kepler, por día | por rango |
| interruptor `factura_global` | encendido en las 8, con tope de 3 por día | igual; una semanal cuenta como una |
| la pestaña y su botón | un panel por día | la semana con sus días; el botón, al cerrar la semana |
| `database/scripts/csugl1-factura-global-prod.js` | el control, por día | por periodo |
| bandeja de tickets sin factura y conversión masiva | convierte al cerrarse el corte | D18 |
| el PDF (R5) | ya escribe «02 Semanal» | sin cambio |
| devoluciones de más (NCC, `global-de-mas`) | busca la global hasta 15 días después de la venta | sin cambio: la semana cabe |

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| D14 | ¿Qué sucursales y en qué orden? | a) piloto en Yurécuaro una semana, y luego de menor a mayor (el orden de D7); las tres grandes, después de un ensayo en seco de su semana · b) las 8 a la vez · c) sólo las chicas | **a** (Francisco, 2026-12-20): las grandes no están medidas |
| D15 | ¿Qué semana? | a) de lunes a domingo, cortada al fin de mes: la semana que cruza son dos globales · b) sin cortar | **a** (Francisco): el CFDI lleva un solo mes, y así el IVA de cada mes no se mueve. Lo confirma el contador |
| D16 | ¿Quién la pide? | a) Finanzas operativo, el lunes; Contabilidad revisa · b) Contabilidad | **a** (Francisco). Cambia lo que firmó D4: la llave se queda en las personas que ya la tienen y no se le da al puesto |
| D17 | ¿Qué fecha llevan el documento y su póliza? | a) el último día del periodo (el domingo o el fin de mes) · b) el día en que se timbra | **a**: como hoy, que lleva la del día de venta, y deja la venta en su mes. Lo confirma el contador |
| D18 | ¿Qué hace la conversión masiva en una sucursal semanal? | a) sigue igual, y la global de la semana toma lo que quede · b) no toca la semana abierta y espera a la global | Se decide antes de pasar a una de las cuatro sucursales donde convierte; el piloto no la necesita. Es fiscal: Edgar con el contador |
| D19 | ¿Y un ticket con una tasa que no es de la casa? | a) frena la semana entera, como hoy frena el día · b) se deja fuera, se dice cuál y la semana sale | **b**: con la semana, un solo renglón frena siete días, y el plazo es de 24 horas. El ticket se queda en Kepler para Contabilidad |
| D20 | ¿Cuál es la primera semana? | a) del 4 al 10 de enero de 2027, pedida el lunes 11 · b) antes | **a**: deja fuera la temporada y la semana del 28 de diciembre, que cruza de año |
| D21 | ¿Y si un día de una semana ya tiene su global (timbrada en Kepler por costumbre, o diaria antes del cambio)? | a) la Suite no pide la semana, dice cuál global lo cubre, y el resto se timbra en Kepler · b) la Suite pide una global complementaria con lo pendiente | **a**: el cambio a semanal empieza siempre un lunes por fecha de venta, así que sólo pasa por un error de proceso; b exige reconocer la global ajena ticket por ticket, y es la parte más delicada del plan |
| ~~D23~~ | ~~¿Quién timbra la primera semana del piloto?~~ | — | **Ya no hace falta** (2026-12-28): el testigo «Semanal» existe (la `0000320`, arriba), así que la Suite pide desde la primera semana del piloto |

**Lo que la crítica cambió (Codex, 2026-12-20; cada hallazgo grave comprobado en el código por Claude el mismo día).**
- **La conversión no vería la global de la semana.** La bandeja de tickets sin factura y el escritor de la conversión buscan la global
  que cubre un ticket sólo a ±5 días de su venta (`VENTANA_GLOBAL_DIAS`, `tickets-sin-factura.ts:45` y
  `kepler-factura-no-fiscal-sink.adapter.ts:245`). Un ticket del lunes en una global fechada el domingo queda a 6 días: la conversión lo
  volvería a facturar **aunque la semana ya haya salido bien**. Va en R6b: una sola ventana, compartida por los dos caminos, con una
  prueba lunes→domingo en el ODS y en Kepler. D18 no lo resuelve por sí sola.
- **El fin de mes hoy está prohibido.** `primerDiaTimbrable` y `motivoDeLaFecha` niegan una venta de otro mes
  (`factura-global-docnew.armador.ts:279-292`). Con el corte de D15, la global de los últimos días de cada mes se pide ya en el mes
  siguiente. Va en R6a, con su testigo: el primer domingo fin de mes del piloto es el 31 de enero de 2027, y la primera semana que se
  parte en dos es la del 29 de marzo al 4 de abril.
- **«Encontrar nuestra global» se hace hoy por la cantidad de tickets.** Si la respuesta de Kepler se pierde, la Suite da por suya la
  única global del día con el mismo número de tickets (`camposDeLaVerificacion`, `factura-global.pedido.ts:135`). En una semana, otra
  global con la misma cantidad de tickets distintos se le adjudicaría, y dos globales en el rango no se reconocerían. Va en R6b:
  prevenir por ticket (ninguna global viva tomó ya alguno, sin importar la fecha de su cabecera), recuperar por la identidad de los
  tickets, y comprobar una cancelación por el folio guardado.
- **El candado y la base son por día.** La global y la conversión se excluyen con un candado por sucursal y día (`candadoDelDia`,
  `factura-global.bitacora.ts:28`), y el pedido con un índice único por día al que apunta el `ON CONFLICT` del alta
  (`factura-global.bitacora.ts:81`). Va en R6b: la semana toma el candado de cada uno de sus días, en orden; la base niega traslapes con
  una restricción por rango (ya hay precedente con `btree_gist` en `20261217134701_ne44a_el_sueldo_pactado_con_vigencia.js`); el
  `ON CONFLICT` se cambia con ella; y la protección vieja no se quita hasta que la nueva esté puesta.
- **Más fechas que cambiar:** la lista de tickets que se le pide a Kepler (`k_doctosPrv`) manda el mismo día en los dos extremos, el
  formulario lleva también `k_vence`, la comparación de tickets contra Kepler pregunta por un día, y la bitácora, la pantalla y el
  control (`csugl1`) leen por día: un control pedido desde el miércoles compararía media semana contra una global completa.
- **Los tiempos de espera son de un día.** Hoy un pedido `escribiendo` se da por interrumpido a los 25 min y uno en duda se puede
  descartar a los 15. El alta crece con los tickets (arriba, «Cuánto tarda el alta»): la semana de una grande pasaría de los 10 minutos
  que la Suite espera hoy. ⚠️ NO MEDIDO en una grande; el ensayo en seco no lo mide (se detiene antes del alta): la condición para subir
  de sucursal es el alta real del piloto, su respuesta y la recuperación ante una desconexión.
- **D19 b cambia la confirmación.** La tasa rara aparece al armar la solicitud, cuando la persona ya confirmó cuántos tickets e importe.
  Si se adopta, la persona ve qué ticket queda fuera, y por qué, antes de confirmar.
- **El cliente de operaciones** (`ops/prod/kepler-cliente/factura-global.ts`) puede dar de alta sin pasar por la bitácora. Hoy se
  frena si no apunta a una copia. Decisión de Claude: se queda como está, por día; la semana sólo aprende a prepararse y ensayarse ahí.

**Lo que esto no puede resolver.** Kepler no sabe que una sucursal es semanal: si alguien timbra el día en Kepler, la semana toma lo
que quede. La ventana de Kepler abierta dos veces sigue pudiendo facturar un ticket dos veces cuando se timbra en Kepler. Si el lunes es
inhábil, el plazo de 24 horas lo resuelve el proceso, no la Suite. Una semanal chica ya se aceptó (la `0000320`). ⚠️ **NO MEDIDO:** si
Kepler y el timbrador aceptan el CFDI de una semana de las grandes, y cuánto tarda y cuánta memoria pide en el worker. El ensayo en seco de D14 mide lo segundo, que es armarla en la
Suite; lo primero sólo lo dice su primera alta real. Antes de pasar una grande, Edgar y el contador deciden qué se hace si su semana no se
puede timbrar el lunes.

**Rebanadas.**
- **R6a — la regla y la solicitud del periodo (C1), sin migración.** El periodo es `{desde, hasta, periodicidad}` y se corta al fin de
  mes. La solicitud dice «Semanal», el mes y el año, exige cada ticket dentro del rango y lleva la fecha del último día (D17). Se puede
  pedir desde el día siguiente al cierre y hasta 2 días después, aunque eso ya sea el mes siguiente. Cambian también la lista que se le
  pide a Kepler, `k_vence` y la comparación de tickets. **El testigo:** la solicitud «Semanal» de la `0000320`, capturada al timbrarla en
  Kepler el 2026-12-28, comparada byte por byte como en R0 y R2. La Suite parte la solicitud en tramas como la pantalla (testigos: la
  `0000316` y la `0000320`), y lo que hoy cabe en una trama sale igual que antes. El ensayo con `--ensayar` mide el tiempo y la memoria
  de armarla, que R3 dejó sin medir.
  **Hecho, en local (2026-12-29), 🧪.** El armador lleva la regla (`periodoSemanal`, `motivoDelPeriodo`) y el escritor pide a Kepler
  la lista y compara los tickets por rango. Contra el testigo, los campos del periodo de la `0000320` (`k_periodo`, `k_meses`,
  `k_yearFG`, `k_fecha`, `k_vence`, `k_plazo`, la leyenda y la condición) salen iguales byte por byte y en el mismo orden, y la diaria
  sigue igual a la `0000312`. La solicitud entera no se pudo comparar: en las dos capturas se perdió la respuesta de la ventana de
  tickets. Las tramas: la Suite corta las solicitudes reales de la `0000316` y la `0000320` en los mismos bytes que la pantalla (ninguna
  trama pasa de 1,999,990 bytes y todas terminan al final de una cadena), y lo que cabe en una trama sale idéntico a hoy. Decisión de
  herramienta (Claude): las tramas partidas se comprimen con coincidencias LZO1X, porque el compresor de hoy sólo escribe literales y
  una trama de 2 MB crecería en lugar de achicarse; cada trama se descomprime y se compara antes de salir, y un mensaje que no se sabe
  partir no sale (la sesión queda como estaba). De paso, el ensayo de `ops/prod/kepler-cliente` no armaba desde R5b (le faltaba
  `cfdi-sello`). ⚠️ **NO MEDIDO:** que Kepler acepte una solicitud partida por la Suite (lo dice la primera alta del piloto: `--ensayar`
  se detiene antes), el compresor nuevo contra el descompresor de Kepler (se probó contra el de la Suite) y el tiempo y la memoria de
  armar una semana grande: el ensayo `--semana` los imprime, pero no se ha corrido.
- **R6b — el pedido por periodo (C0 y C2).** Una migración: el pedido guarda su periodo y su periodicidad (el de un día es un periodo de
  un día), y la base niega dos pedidos vivos que se traslapen. La periodicidad de cada sucursal es un dato con vigencia (desde qué
  lunes), con quién la cambió y por qué (ley 5). El servicio, la exclusión con la conversión y la búsqueda en Kepler, por rango. Y lo que
  pidió la crítica: la restricción por rango junto con su `ON CONFLICT`, el candado de cada día de la semana, una sola ventana para que la
  conversión vea la global de la semana, y la global reconocida por sus tickets, no por cuántos son.

  **Hecho, en local (2026-12-29), 🧪.** La migración `csugl62` le da al pedido su primer día (`period_start`; vacío es un día, como los
  de antes) y su periodicidad, con dos CHECK que dicen qué es un periodo (la semana empieza en lunes o en día 1 y acaba en domingo o en
  fin de mes; la diaria es un día) y una exclusión por rango: dos pedidos vivos que se traslapen no caben. El índice único por día se
  queda, porque el código de antes lo nombra en su `ON CONFLICT` mientras se despliega el nuevo; el nuevo inserta sin nombrarlo. La
  periodicidad vive en `finance.global_invoice_periodicity` (desde qué lunes, quién y por qué; la app sólo agrega renglones, con RLS),
  sembrada con el piloto de D20. Sin renglón, la sucursal es diaria. El servicio pide la semana con su último día y toma el candado de
  cada uno de sus días, en orden; la conversión de tickets y la global se excluyen por rango. En Kepler la global se reconoce por sus
  tickets (`caja|folio`), no por cuántos son, y se busca entre las fechadas en el periodo y las que tomaron alguno de sus tickets; una
  global cancelada se confirma por el folio guardado, y si el periodo tiene otra, no se pide otra más. La conversión y la global miran la
  misma ventana: 5 días antes y 15 después (antes, ±5 volvía a ofrecer un ticket del lunes que ya iba en la global del domingo). Probado:
  13 pruebas nuevas de unidad y 14 contra un Postgres 18 desechable con el rol de la app, entre ellas la carrera de una conversión a medio
  confirmar contra la semana; de 8 mutaciones, 7 ponen una prueba en rojo, y la octava es equivalente (la vigencia sólo admite lunes).
  Seis pruebas de antes cambian, con el visto del dev en turno (ley 16): reconocían la global por cuántos tickets tenía o miraban ±5 días.
  ⚠️ **NO MEDIDO:** cuánto tarda en la sucursal más grande la búsqueda por tickets (lee los renglones de las globales de 21 días), y si
  el alta de una semana cabe en `ESPERA_DEL_ALTA_MS` y `MINUTOS_ESCRIBIENDO`: los dice el piloto. Lo que pide al soltar: la migración,
  antes que el código.
- **R6c — la pestaña y el control (C3).** La semana con sus días, una «semana abierta» en lugar de «por timbrar», y el botón cuando
  cierra. El control `csugl1` juzga por periodo.

  **Hecho, en local (2026-12-29), 🧪.** La lista lee la periodicidad de cada sucursal (`leerVigencias`, con RLS) y, en la semanal, arma
  un renglón por semana: su fecha es el domingo (o el fin de mes) si ya cerró, y ayer si no. Mientras no cierra y no tiene global, su
  estado es `semana_abierta`; una global la gana y lo demás queda de menos (D21). Lo pedido se lee a semanas enteras hasta ayer, una
  lectura por cada rango distinto; la sucursal diaria se lee como antes. El panel de una semana trae sus días (también los que no
  vendieron) y cada ticket y caja con su día; el turno se distingue por día. La pestaña dice «Semana abierta» y desde cuándo se timbra,
  su total es «hasta ahora» y tiene filtro y cifra propios; el renglón va del lunes al domingo; el panel cambia «Por caja» por «Por día»;
  la pregunta al timbrar y los avisos nombran la semana, y una liga con un día a media semana abre su semana. Una semana se pide hasta 2
  días después de su cierre aunque ya sea el mes siguiente (`desde_semana`). Las piezas del periodo pasaron a
  `factura-global.periodo.ts`, sin dependencias, para que el control las cargue. El control `csugl1` junta por periodo y, con
  `--semanal=SUC:LUNES`, ensaya una sucursal como semanal sin escribir nada. Probado: 18 pruebas de unidad del servidor, una contra un
  Postgres 18 desechable con el rol de la app (la pestaña decide cada día igual que la base), y 18 de la pantalla; dos mutaciones ponen
  cada una su prueba en rojo. En prod, sólo lectura: las diarias dan bien los cinco controles, igual que antes; con las dos sucursales
  que timbraron la semana del 21 de diciembre ensayadas como semanales, cada semana cuadra con sus globales, y el control pedido desde el
  miércoles lee las semanas enteras y da lo mismo. Leídas por día, esas mismas globales salían «difiere» todos los días: es lo que este
  tramo arregla. Una prueba de antes cambia, con el visto del dev en turno (ley 16): contaba dos lecturas de la base y ahora son tres,
  porque también se lee la periodicidad, del mismo alcance. ⚠️ **NO MEDIDO:** la pantalla con la cuenta de Finanzas operativo y en su
  equipo (la mira el piloto), y una semana cortada en fin de mes con datos reales (la primera del piloto es la del lunes 29 al miércoles 31 de marzo). Lo que pide
  al soltar: R6b antes, con su migración.
- **R6d — el piloto (C4).** Yurécuaro. Finanzas operativo pide desde la Suite la semana del 4 al 10 de enero el lunes 11. Contabilidad revisa la póliza y el CFDI (también la fecha de la póliza, que el
  formulario solo no prueba), y el control dice «Cuadra». Para subir a la siguiente sucursal hace falta medir el alta real: cuánto tardó,
  su respuesta y la recuperación ante una desconexión. Luego la escalera; las tres grandes, después de su ensayo en seco y de D18.

**Pruebas (A.3b).** Una semana normal · una que cruza de mes (dos globales) · pedirla antes de que cierre → no · pedirla 3 días tarde → no ·
un día de la semana que ya tiene su global → lo que diga D21 · un pedido diario y uno semanal que se traslapan → la base niega el segundo ·
un ticket del lunes dentro de la global del domingo → ningún camino de conversión lo vuelve a ofrecer · una conversión del miércoles y la
semana pedidas a la vez → sólo pasa una · dos personas piden la semana a la vez → un solo pedido vivo · la respuesta del alta se pierde →
se recupera por sus tickets, y otra global con la misma cantidad de tickets no se le adjudica · el alta sigue corriendo tras una
desconexión → el periodo no se libera antes · el cierre de diciembre pedido en enero → mes y año originales · la semana de un día que deja
el corte de mes → sigue siendo semanal · un ticket con una tasa que no es de la casa (D19) · una caja abierta el domingo · pasar una
sucursal a semanal a media semana → empieza el lunes siguiente, y lo pedido antes conserva su periodo · el control pedido desde el
miércoles → no inventa diferencias · la semana más grande de las chicas, en el ensayo · una solicitud de más de 2 MB partida por la Suite →
corta donde cortó la pantalla en la `0000316` y la `0000320` (la prueba usa datos inventados: las solicitudes reales llevan importes y no
entran al repo), y una de menos de 2 MB → la misma trama de hoy · cada control también sin su
falla. La simulación corre en el CI contra Postgres real (`factura-global.pedidos.base-real.spec.ts`). No hay copia de Kepler
(PQ.187): el simulacro es el piloto mismo, con el interruptor sólo en Yurécuaro y Contabilidad mirando.

## 8j. La baja en Kepler se ve en la Suite (CSU.50) — ficha, mediano; D1 decidida por Edgar el 2026-12-13

*Nació como CSU.47, código repetido con el §8g; el PR #769 y los comentarios del código lo citan así. En prod desde el 2026-12-15.*

**De dónde sale.** El 2026-12-13, 60 tickets de la 01 (Padre Hidalgo) del 11-dic tenían dos facturas vivas: la UD1201
de la Suite y la global `UD601-0000225` que la sucursal timbró esa noche (CSU.45). Contabilidad dio de baja en Kepler
las 60 UD1201 (decisión 1, opción a) y se midieron limpias: factura en `C`, sin póliza, el ticket saldado por la global.
Pero la bitácora sigue diciendo `escrito` en las 60, así que la pestaña las cuenta como escritas y «Pólizas escritas»
las lista con una póliza que Kepler ya borró. La misma baja es la condición de CSU.46 (§8f): cuando la cajera dé de
baja una UD1201 con nombre para hacer la U-D-5, la Suite tiene que enterarse. Edgar decidió el 2026-12-13 que la Suite
lo lea en Kepler (D1). Medido en `pg-prod`, sólo lectura, el 2026-12-13; los guiones, en `C:\DEV\_tmp\csu47\` (fuera
del repo). Este documento no lleva importes.

```
FICHA: CSU.50 — la UD1201 que Kepler dio de baja deja de contar como escrita
1. Acto:       decir, de cada UD1201 que escribió la Suite, si sigue viva en Kepler o se dio de baja, y no contar la
               dada de baja como escrita ni su póliza en el total del mes
2. Quién:      Finanzas (Ingresos), en los días de la pestaña, en escritorio · Contabilidad, en «Pólizas escritas», por
               mes · quien da la baja (Contabilidad o la cajera) lo hace en Kepler y no usa esta pantalla
3. Cuándo:     al abrir la pestaña o la lista; uso diario, sin evento con gente a la vez (sin veda)
4. Tamaño:     MEDIANO — dos papeles: sí (Finanzas y Contabilidad) · escribe: no, pero maneja dinero: sí (el total de
               pólizas del mes) · cambia lo que otra pieza lee: sí (la cuenta de escritas y el total que Contabilidad
               cuadra) · módulo nuevo, tres papeles o escribe en Kepler: no · evento: no
5. Datos:      la tabla de abajo; testigo = el estado (`kdm1.c43`) de las UD1201 de la Suite en el ODS
6. Heredado:   ver «Lo que toca»
7. Decisiones: D1 de Edgar; D2–D6 abajo
8. Rebanadas:  una sola, C0 → C4, abajo
9. Pruebas:    abajo; la simulación es el ensayo de baja de CSU.46 en `md`, y el testigo vivo, las 60 de la 01
```

**Lo medido (C0).**

| Qué | Medido el 2026-12-13 | Qué decide |
|---|---|---|
| La bitácora | 3,673 `escrito` y 180 `rechazado` (todos los rechazados, de la 01 del 11-dic) | el universo |
| El estado en el ODS de las UD1201 de la Suite | 3,613 vivas (`N`), 60 dadas de baja (`C`, las 60 de la 01) y **0 sin encontrar** | el testigo |
| La serie | la Suite aparta el folio siempre en la serie 1 (`reservarFolioKepler`, `serie: 1`): 2,840 de 2,840 en la 03 | la búsqueda lleva `c5 = 1` |
| Espacios en el folio | 0 de 14,611 UD1201 de la red, en `c6` y en `c39` | se compara sin `btrim`: con `btrim` el índice no sirve |
| La llave | con la llave primaria completa de `kdm1` (`sucursal`, `c1`, `U`, `D`, `12`, `1`, folio) se encuentran las 3,673 | sin índice nuevo ni migración |
| La liga al ticket | la UD1201 encontrada por su folio apunta a su ticket (`c36` = `D`, `c37` = 10, `c38` caja, `c39` folio) en 3,673 de 3,673 | se verifica en la misma búsqueda (D4) |
| El costo en una sucursal | la 03 (2,840 renglones): 20.6 ms; con la llave completa, 6.8 ms | sin problema |
| El costo de todas las escritas | `polizas()` lee todas las escritas de todos los meses para los totales, así que crece cada día. Uniendo por sucursal y filtrando el folio: **5.3 s**. Con la llave completa, **2.9 s**: el planeador estima 1 fila de `kdm1` por los filtros de `c36`/`c37`, devuelve 9,752, empareja cada escrita con todas las UD1201 de su sucursal y descarta 8.1 millones de pares; un `LATERAL` sin `LIMIT` se aplana en el mismo plan. `LATERAL` con `LIMIT 1`: **59 ms**; unir sólo por la llave: 44 ms; una segunda consulta con la lista de folios: 45 ms | D2 |
| El retraso del ODS | ⛔ NO MEDIDO: cuánto tarda en aparecer en `kdm1` una UD1201 recién escrita | D4: la que no se encuentra no se pinta como baja |

**Lo que toca (heredado).**

- `bitacora()` de `tickets-sin-factura.service.ts` lee la bitácora sola. La usan:
  - `estado()`, para los días;
  - `dia()`, para «ya convertidos»;
  - `polizas()`, para la lista de Contabilidad.
- `diasConConversion` y `conversionDto` (`tickets-sin-factura.pasada.ts`) cuentan por `status`.
- `escritasHoy()` es el tope del día y cuenta escrituras (D5).
- El contrato `tickets-sin-factura.contract.ts`: `ConversionTicketDto`, `DiaSinFacturaDto`, `PolizaEscritaDto` y `PolizasEscritasDto.meses`.
  Tocar `libs/contracts` mete a `view` al CI.
- En la pantalla, `finanzas-tickets-sin-factura.component.ts`:
  - «Escritas por la Suite» en la tira de cifras;
  - «ya convertido» y la etiqueta de la conversión en el renglón del ticket;
  - el avance del día («En la conversión: N escritas») y su respuesta («N tickets ya están en la conversión»);
  - «Ya facturados en Kepler» del día;
  - la vista «Pólizas escritas» y su exportación.
- **La bitácora no cambia.** `escrito` dice lo que hizo la Suite, y lo asentado no se edita (ley 3). La baja es un
  documento de Kepler, y la Suite lo lee.

**Decisiones.**

| # | Decisión | Opciones | Elegida / recomendación |
|---|---|---|---|
| D1 | ¿Cómo se entera la Suite? | a) lee el estado en Kepler al mostrar · b) la pasada marca la bitácora · c) nadie: se avisa a mano | ✅ **a** — Edgar, 2026-12-13 (decisión 3 de la tarjeta de la doble factura). La bitácora no se toca |
| D2 | ¿Cómo se lee? | `LATERAL` con `LIMIT 1` · unir por la llave · segunda consulta | **`LATERAL` con `LIMIT 1`** (Claude, de herramienta): el plan no depende de lo que estime el planeador (una búsqueda por renglón, 59 ms con las 3,673), y la liga se verifica en la misma búsqueda |
| D3 | ¿Qué hace «Pólizas escritas» con una dada de baja? | a) se queda en la lista marcada «Dada de baja en Kepler», fuera del conteo y del total · b) sale de la lista | **a** (Claude, de diseño): Contabilidad cuadra contra Kepler, y la póliza que Kepler borró tiene que poder encontrarse. Cada mes dice cuántas se dieron de baja, y el Excel lleva la columna |
| D4 | ¿Y la que no está en el ODS, o la de liga rota? | — | (Claude) La que no se encuentra sigue contando como escrita y dice «Escrita · Sin dato de Kepler»: no se pinta como baja ni como viva (ley 12). La de liga rota (el folio es de una UD1201 de otro ticket) se dice y no cuenta como viva. Hoy, 0 y 0 |
| D5 | ¿La dada de baja cuenta para el tope del día? | a) sí · b) no | **a** (Claude): el tope limita cuántas veces escribe la Suite en Kepler en un día, y una baja no deshace la escritura |
| D6 | ¿Se vuelve a convertir el ticket cuya UD1201 se dio de baja? | a) no: se ve y se cuenta aparte · b) se vuelve a poner en cola solo | ✅ **a — aprobada por Francisco, 2026-12-13.** Con nombre, a la baja le sigue la U-D-5 (§8f, D1), y las 60 de la 01 las cubrió la global. Si un ticket queda sin factura después de la baja, la pestaña lo dice («su UD1201 se dio de baja») en lugar de «ya convertido», y se decide con el caso en la mano. Volver a encolarlo solo podría duplicar otra vez con la global |

**La rebanada.**

| Capa | Qué | Cómo se prueba |
|---|---|---|
| C0 | ✅ Medido arriba (13-dic: `c0`, `c0b`, `c0c`). Sin migración: la llave primaria de `kdm1` basta | — |
| C1 | Una función pura convierte el estado de Kepler y la liga en `viva`, `de_baja`, `sin_ver` o `liga_rota`. Escritas = `viva` + `sin_ver`; dadas de baja, aparte | Pruebas de unidad con los cuatro casos. La prueba negativa: contar la dada de baja como escrita pone la prueba en rojo |
| C2 | `estadoEnKepler()` lee el estado de las escritas que devuelve `bitacora()`, con `LATERAL` + `LIMIT 1` por la llave completa; si no hay escritas, no lee el ODS. Lo usan `estado()`, `dia()` y `polizas()`; la pasada no. El contrato gana `en_kepler` en la conversión y en la póliza, `en_kepler` por estado en el día, `fuera` en las pólizas del mes y `de_baja` en cada mes. Conteo y total sin las dadas de baja ni las de liga rota | Contra Postgres real (`tickets-sin-factura.en-kepler.base-real.spec.ts`), con una UD1201 en `C`, una en `N`, una que no está, una de liga rota y una en otra serie. ⚠️ Como las otras `base-real` de la carpeta, pide `CSU_TEST_DB_URL` y **el CI la salta**: corrió en Postgres local, no en el CI. ✅ La duración de `polizas()`, medida en prod en sólo lectura el 2026-12-13 (`c1.sql`): la bitácora 7 ms y el estado de las 3,674 escritas 173 ms con la caché fría (una búsqueda por la llave primaria por escrita), contra el criterio de 2 s. Testigo: 60 dadas de baja, 3,614 vivas, 0 sin dato y 0 con la liga rota |
| C3 | «Dada de baja en Kepler» donde hoy dice «Escrita» o «ya convertido». «Escritas por la Suite» sin ellas, con cuántas se dieron de baja. En «Pólizas escritas», el conteo y el total sin ellas, el renglón marcado, la cuenta de bajas en cada mes y la columna en el Excel | Pruebas de la pantalla y prueba visual en los tres perfiles |
| C4 | Francisco abre la 01 del 11-dic y ve 306 escritas vivas y 60 dadas de baja. Contabilidad ve diciembre con las 60 marcadas y fuera del total. Testigo: el conteo de `c43` en el ODS en ese momento. Después, el ensayo de baja de CSU.46 en `md`: el ticket vuelve a quedar sin factura, y la pestaña lo dice | La persona del papel lo usa antes de anunciarlo |

**Las cinco preguntas (C3).**

```
Ficha de pantalla: /finanzas/cortes-sucursales (pestaña Tickets sin factura)
1. Ve, en orden: arriba, «Escritas por la Suite» sin las dadas de baja y cuántas se dieron de baja; en el día, cada
   ticket con el estado de su UD1201 en Kepler
2. No ve: una cifra de escritas o un total de pólizas que incluya facturas que Kepler ya canceló
3. Alcance: la dada de baja sigue a un clic, marcada en «Pólizas escritas» de su mes, con su folio UD1201 para
   ubicarla en Kepler
4. Ligas: viene de la escritura (CSU.39–46) y de la baja en Kepler; va a la póliza del mes que cuadra Contabilidad
5. Le toca: sí; la baja se hace en Kepler, no aquí
```

El tipo: los días son una bandeja y las pólizas, una lista. La pestaña no está declarada en
`scripts/tipos-de-pantalla.json`; es deuda heredada, y CSU.50 no le agrega estructura.

**Lo que esto no resuelve:**

- volver a convertir un ticket después de su baja (D6);
- el aviso de que hay dos facturas vivas: después de la decisión 2 (Contabilidad timbra la global al día siguiente) se
  ofreció un guion diario y está sin decidir;
- el retraso del ODS, que no está medido.

## 9. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| ADR-129 sin ratificar | Edgar | escribir en Kepler un documento con póliza es decisión explícita (ADR-092, ADR-120) | leerlo y firmarlo |
| Permisos en el servidor de la 03 (y la 02 para sus 10) | Edgar (contraseña de superusuario) | `INSERT` en `kdm1`/`kdm2` y `UPDATE` de `kdm1.c42`/`c43` ya existen por otros carriles (PQ.22, GP.12.0e): verificar por servidor; faltan `UPDATE (c24)` en `kdm2`, `INSERT` en las `kdc2AAMM` de los meses y `UPDATE` de las columnas de `kdc126` | `ops/prod/kepler-grants/csu39_factura_no_fiscal.sql` (CSU.39) |
| **Saldo fantasma: 1,560 tickets / $503,782.14** | Edgar · Contabilidad | globales vivas apuntan sus renglones, pero Kepler dejó el ticket en `N`, con saldo y con `c24` pendiente (03: 15 y 26-ago; 07 y 08: 2-oct) | hallazgo, no trabajo de este anexo: decidir si se corrige en Kepler |
| Pólizas de meses pasados | Contabilidad | D2 escribe en el mes del ticket (marzo, abril) | CSU.41 lista por mes lo escrito |
| ~~La consulta de la red tarda 3.7 s~~ La pantalla pasa de 500 ms | — | la consulta no usaba `ix_ncc1_kdm2_origen_ticket`, que ya existe, y leía toda la historia de la sucursal | `[CSU.35b]` 🧪 (2026-12-29): consulta por bloques de fecha, sin índice nuevo. Siguen sobre el tope la primera entrada por un enlace directo y Pólizas |
| ⚠️ **Desde el 1 de enero la pantalla ofrece convertir lo del año pasado** | Edgar · Contabilidad, antes del 31-dic | Validar y Convertir rechazan un ticket de otro año (`kdc126` es del año en curso), pero la lista lo sigue contando en «Por convertir» y deja marcarlo | decidir qué se hace con lo de diciembre que no se alcance a convertir; en código, sacarlo de lo convertible con su motivo («de otro año: a mano en Kepler») |
| Alguien convierte el mismo ticket en Kepler a la vez | — | dos capturas | el `UPDATE` del ticket repite en el `WHERE` estado, saldo y `c24` leídos; el folio choca en la llave (ADR-092 regla 2) |
| Kepler cambia su configuración (como `kdue` en octubre) | — | `kdmm` puede cambiar | el escritor lee `kdmm` (`c7`, `c19`–`c22`) y no escribe si difiere de lo medido |

## 10. DoD

- [ ] Métrica 1 re-medida con la consulta del servicio y comparada con §4; métrica 2 = 100 % en el canario
- [ ] Cada capa verificada o declarada NO MEDIDA; los controles de CSU.35 en el script de prod
- [ ] El escritor ejercido contra una base real con el payload de la pantalla, y una baja desde Kepler sobre una factura de la Suite
- [ ] Toda compuerta nueva rota a propósito una vez
- [ ] Lo genérico en `libs/` (`kepler-contable`, `kepler-filas`, `reservarFolioKepler`), sin un escritor de pólizas propio
- [ ] Tracker, log, CHANGELOG, roadmap de `CLAUDE.md` y ADR-129 al día; Edgar firma D1–D3, D5 y D7
- [ ] En prod, o escrito por qué no

## Bitácora

- **2026-12-01, mañana** — Análisis del proceso con capturas de Francisco. Huella de Kepler medida con 3 conversiones
  y 1 baja hechas a mano, y fotos antes/después con controles nulo y positivo. D1–D3 elegidas por Francisco. CSU.35 🧪
  con el criterio de `c24`.
- **2026-12-01, tarde** — P6 en Kepler: la hipótesis «oculta los días con global viva» cayó (5 de 5 aparecieron). La
  regla real (oculta lo que una factura viva apunta) mostró que `c24` no es testigo: 1,373 de los 3,705 «convertibles»
  ya estaban en una global. CSU.35 rehecho sobre la factura viva: 2,332 convertibles. D5 firmada (copiar importes).
- **2026-12-01, noche** — CSU.38 🧪: el plan reproduce lo que escribe Kepler (v1: 282 de 288 comparaciones al 100 %, el
  resto D5). Hallazgos: la cuenta de ventas depende del vendedor (rutas → `401-004`), no del catálogo; `c27` se copia en
  tickets de días pasados. `c50` ≈ `kdik.c16` en 20 de 33 renglones de hoy (CSU.36 sigue abierto).
- **2026-12-01, noche** — CSU.39 🧪: el escritor, probado contra una base real local con el caso `0000437`, escribe lo
  mismo que Kepler. Permisos y ensayo en `md` listos para Edgar.
- **2026-12-01, noche** — CSU.41 🧪: la API (ver, simular, confirmar, pólizas por mes), la bitácora, el interruptor y la
  pasada del worker; probado de punta a punta contra base real local con el 26-abr (595 tickets). La primera corrida
  falló por el arnés, no por el código: la factura «de una persona» llevaba un folio inventado (9999999), el siguiente
  (MAX+1) ya no cabía en siete dígitos y la Suite rechazó lo que seguía con ese motivo — lo correcto; el arnés ahora
  toma el folio del contador, como Kepler. Y la consulta de «¿ya lo escribió la Suite?» trae también la póliza: sin
  ella, un `COMMIT` en duda dejaba a Contabilidad un renglón sin número. Para encender (Edgar): ADR-129 y D7, los `GRANT`, el ensayo en `md`, `KEPLER_FACTURA_NO_FISCAL_ESCRITURA`
  en el secreto `kepler-push` del worker, la migración y el interruptor de la 03; con tope 1, el primer día es el canario.
- **2026-12-01, noche** — CSU.42 🧪: la pestaña, con los doce pasos (§8b) escritos antes de la plantilla. Prueba visual
  sin servidores en escritorio, Fold 7, celular, oscuro y sin la clave (93 comprobaciones; la negativa en rojo). La prueba
  encontró lo que la compuerta no: a 390 px el panel del día recortaba la póliza y los tickets (`dt-stack` mide el
  contenedor y el panel no tenía `.dt-scope`), y `check:templates-types` atribuyó a «otras sesiones» cinco errores que
  eran de este archivo sin commitear (con `--all` salen). Hallazgos globales que no son de esta pantalla: el diálogo de
  confirmación de la app se estira a todo el ancho en escritorio y la «×» de los avisos mide 24 px con el dedo.
- **2026-12-02** — Revisión independiente del código antes del PR (sin bloqueadores). Se corrigió lo confirmado: el alcance de
  escritura al confirmar, Kepler caído (la pasada se caía y dejaba renglones «escribiendo»; luego intentaba 500 tickets contra el
  servidor caído), el costo `c50` en 0 sin avisar, la liga `c37`/`c38` comparada como texto (son numeric), el tope de `en_duda`,
  la cola revisada cada hora en vez de una vez al día, la fecha imposible como 500 y dos frases de la pantalla que afirmaban de
  más. Un control de CSU.35 caducó con el día (3 tickets del 1-dic ya están en su global) y quedó con los 14 de días viejos.
- **2026-12-02** — **CSU.36 🧪: `kdm2.c50` descifrado.** Es el costo estándar de la ficha de la sucursal (`kdii.c77`, unidad
  base) vigente al escribir la factura, no `kdik.c16`. Con el ticket del mismo día coincide con el `c63` que el POS congeló
  en él (29,186 de 29,291 en la red desde el 1-oct); las capturadas el 2-dic, 156 de 156; `0000432`, 24 de 24 (con
  `kdik.c16`, 11: ése era el «13 de 21 fallan»). El escritor lo lee del Kepler vivo y rechaza el ticket con un producto sin
  costo estándar: el 26-abr real trae 4 con el `40216`, que ya no tiene ficha en la 03. Arneses 22/22 y 47/47, 3 mutantes.
- **2026-12-04** — **CSU.35c 🧪: un producto sin costo estándar se ve antes de confirmar.** CSU.35 clasificaba
  «convertible» un ticket con un producto sin `kdii.c77` en la ficha de la sucursal, y el escritor lo rechazaba después
  («No se escribió»). Ahora la consulta trae de cada renglón el producto y su costo de la ficha (por la llave de `kdii`) y
  la clase nueva `sin_costo` aparta, **sólo entre lo que se convertiría**, el ticket que lleva uno: la pantalla lo cuenta
  en «Para revisar en Kepler» y la causa nombra el producto. En prod: 5 tickets / $908.44 en la 03 (el 6.º con producto
  sin costo, del 15-ago, sigue «ya facturado»); convertibles 2,264 → 2,259. Testigo independiente en SQL (sin el cruce de
  JS): 6 tickets con un producto sin costo, ninguno convertible; con la regla quitada, el control sale rojo. La consulta de
  la 03: 439 → 490 ms (mediana de 5). El escritor conserva su rechazo (la ficha puede perder el costo después de
  confirmar: el arnés lo ensaya así). Hallazgo, no clase: **219 fichas de la 03 tienen `c77` = 0.01**, un costo de relleno
  que Kepler usaría igual. Arnés CSU.41 50/50 (ya no fija «595» ni «póliza 494»: el día cambió en prod y lo cuenta un SQL
  sobre lo copiado); 8 mutantes en rojo; validación visual 53/0 en escritorio, Fold 7, celular y oscuro (negativa: 7 en rojo).
- **2026-12-05** — **CSU.43 🧪: se marcan los tickets, se validan y se convierten sólo esos.** Pedido de Francisco (§8c):
  casillas por ticket, un botón «Validar» que revisa la selección antes de convertir sin escribir nada, y «Convertir a
  factura contado no fiscal». La regla de los dos botones es UNA (`evaluarSeleccion`, la misma con que confirmar encola un
  día), y el servidor la vuelve a aplicar al convertir: la marca no decide nada. `POST …/validar` es nuevo; `POST
  …/confirmar` acepta `tickets` y devuelve los que no entraron con su motivo (sin el campo, el día completo como antes).
  En la pantalla, convertir se enciende sólo con la validación de la selección actual y manda sólo los que pasaron.
  Probado contra base real local con el payload de la pantalla (arnés CSU.41, 59/59: 3 marcados que pasan, uno sin costo
  estándar y uno que no existe; convertir encola exactamente esos 3; mandarlos otra vez no encola nada y cada uno dice
  «Ya está en cola»); 14 mutantes en rojo (uno sólo lo ve la base real: convertir ignorando la selección). La prueba
  visual encontró dos cosas que no ve ninguna compuerta: la barra fija se pegaba 20 px abajo del borde del panel (el
  relleno de `.sp-body`) y la lista asomaba por esa franja; y en el celular, fija, tapaba el 30 % de la pantalla — ahí ya
  no es fija.
- **2026-12-07** — **CSU.45 🧪: el día en curso se ve y se convierte con su corte cerrado** (§8e). Francisco preguntó
  por qué la pestaña no mostraba los cortes del día y decidió que el único límite sea el corte cerrado. La espera de tres
  días pasa a cero: 1,646 tickets del día ($505,890.29 con impuestos) se pueden convertir, 1,252 esperan su corte.
  Consecuencia declarada: lo que se convierte antes de la global del día sale de ella.
- **2026-12-10** — **CSU.46: los tickets de clientes con nombre** (§8f). La auditoría de los tickets del 9-dic de Morelia
  Abastos encontró que la global sólo toma CONTADO y que el ticket con nombre que nadie factura a mano se queda fuera, sin
  que la pestaña lo vea. Francisco propuso barrerlos con la misma ruta, todos, con la UD1201 como resguardo (D1, D2). C0
  medido en sólo lectura: la cuenta de ventas sale del catálogo de grupos `kduj` (5,592 de 5,596), y el plan de CSU.38
  reproduce 259 de 288 columnas; cinco reglas cambian el armador (`c19`, `c86`, la dirección, el nombre de la póliza a 40,
  `c27`). Dos hallazgos que tocan lo que ya está en prod: `c27` no está descifrada y las 70 conversiones de CONTADO del
  mismo día la llevan copiada (CSU.45); y ninguna de las 2,167 UD1201 de la Suite se ha dado de baja (CSU.40 sigue
  pendiente). Corrección a la auditoría: de los 7 tickets del 9-dic, uno se pagó en parte con otro medio.
- **2026-12-11** — **CSU.46 rebanada 1 (C0) 🧪** (§8f). Edgar firmó la ficha: D1–D6 y D8, con D7 pendiente con
  Contabilidad. Agregó al anexo dos mediciones: el universo se mueve, y el filtro de `c43` es correcto.
  - La consulta con nombre y su clasificador quedaron en código y sólo leen.
  - El guion contra prod corrió con fecha de corte 2026-12-11. Da 551 tickets, los mismos que midió Edgar, y 317
    convertibles, igual que el testigo. Los 7 tickets de la 08 caen donde deben.
  - La global en la red quedó medida: ninguna global viva de 2026 toma un ticket con nombre (CONTADO sirvió de control del
    instrumento). Con eso, aquí no existe la carrera que CSU.45 tiene con la global.
  - Falta de C0: descifrar `c27`. Sigue C1, el armador.
- **2026-12-11** — **CSU.46 rebanada 2 (C1) 🧪** (§8f). El armador, commit local `c3b6ead03`, sin push:
  - `c19` del ticket, `c86` vacía, el nombre del maestro en la factura y en la póliza, y el concepto de la póliza a 40;
    10 pruebas nuevas y 12 mutantes muertos.
  - `c27` quedó descifrada: el ticket la recibe del corte y la factura la copia. CSU.45 no se toca.
  - La ficha decía que la dirección era la del ticket, y era falso: es la del maestro al convertir, como ya hacía el
    armador. Quedó corregida, tachada.
  - El testigo `csu38` era circular: comparaba las UD1201 de la Suite contra el plan (2,097 de 2,183 en `--v1`). Desde
    hoy las aparta, y por eso el 282 de 288 del criterio no sirve para comparar.
  - Las diferencias quedaron clasificadas, cada una con la evidencia de su caso. Hay tres causas nuevas: la fecha, un
    campo libre y un renglón cambiados por una persona. Al vendedor ya no se le aparta el del maestro: 89 a 1. En `--v1`
    no queda ninguna FALLA; con nombre queda `c92`, una regla nueva (vacía en 7,980 de 7,980).
  - `c92` quedó vacía: la prueba de finanzas subió a 33 columnas con el «sí» de Francisco, y el mutante muere. `csu38`
    corre sin FALLA en los dos universos. Sigue C2: el escritor.
- **2026-12-11** — **CSU.46 rebanada 3 (C2) 🧪** (§8f), commit local, sin push:
  - La cola gana `customer_code` (vacío = CONTADO), y hay un interruptor propio, `factura_no_fiscal_con_nombre`: la 08,
    apagado y con tope 1 (D3). La migración se probó en la base local con ROLLBACK: sube dos veces, baja y vuelve a
    subir.
  - La pasada agrupa por sucursal y tipo; cada tipo usa su interruptor y su tope. El escritor recibe el cliente,
    comprueba que el ticket siga siendo suyo y lee `kdud` y `kduj` en el Kepler vivo con la regla de C0. CONTADO no
    cambia.
  - El permiso de lectura de `kduj` quedó en `csu46_tickets_con_nombre.sql`.
  - 19 pruebas nuevas (una, la pasada contra un Postgres real con el rol de la app) y 15 mutantes muertos.
  - Falta lo de Edgar: la migración en prod, el permiso en la 08, el ensayo en `md` y la baja. Nada encola todavía un
    ticket con nombre (eso es C3), así que llega a prod apagado.
- **2026-12-14** — **CSU.GL** (§8i): pedido de Francisco, *«factura global contado timbrada desde la Suite»*. C0 medido
  (sólo lectura): una `U-D-6` por sucursal y día, un concepto por ticket con IVA e IEPS, póliza y ticket a `F` en el
  mismo paso; el timbrador de la Suite nunca ha timbrado. Leído el programa de Kepler: la global se da de alta con la
  misma llamada `DocNew` que CC.40, con los tickets como renglones. Ficha GRANDE; D1–D7 y R0 propuestos por Francisco
  (todos como la recomendación); espera a Edgar. Sin código.
- **2026-12-14** — **CSU.GL.0**: Francisco fija cómo se mide R0. Cualquier día después del horario se hacen 2 tickets
  de prueba y se timbra una global sólo con esos 2, con la captura en la laptop; al día siguiente se timbra la global
  del resto del día. Responde de paso si la pantalla de Kepler deja elegir los tickets (D2) y si la global del día
  siguiente deja fuera los 2 ya facturados (el pendiente). Timbra un CFDI real: espera el visto de Edgar.
- **2026-12-14** — **D7**: pasadas esas dos pruebas, se entra de la sucursal de menor operación a la de mayor
  (Francisco). Medido en prod, sólo lectura, por tickets por día del 14-nov al 14-dic: 04 → 05 → 06 → 02 → 07 → 08 → 01 → 03.
- **2026-12-14, 21:36** — **R0 medido** (`CSU.GL.0`). Francisco hace 2 ventas reales en la caja 3 de la 04, el corte y
  la global `0000312` sólo con esas dos, con la captura corriendo. Resultado: `DocNew` en una sola llamada, respuesta en
  2.4 s con el folio, la póliza y el UUID; en prod, los tickets quedaron en `F` con pendiente 0. Se hizo sin esperar el
  visto de Edgar, por decisión de Francisco. Captura descifrada y borrada. En el decodificador: `pktmon` marca como
  Ethernet las tramas Wi-Fi (802.11), y una trama sin importancia se perdió.
- **2026-12-14, 21:15** — Francisco timbra desde Kepler la global del 14-dic de la 04 (`0000311`) y con eso el cliente
  baja la ventana de tickets (`md_FE4doc_prvGl`), que se lee: deja escoger ticket por ticket, el rango por omisión es
  el mes, frena con una caja abierta y repite renglones si se abre dos veces. En prod (sólo lectura): todos los tickets
  de contado del día quedaron en `F` con pendiente 0. Sin captura del tráfico: eso sigue pendiente para R0.
- **2026-12-15** — CSU.GL.1 (R1) 🧪: regla, API, pantalla y guion de control. Dos revisiones independientes encontraron lo que
  las pruebas no veían: una global tardía seguía «por timbrar», una factura anterior a su ticket no se veía, lo de una caja
  abierta se confundía con lo ya facturado, y la paginación y el foco de la pantalla. Corregido, cada caso con su prueba.
- **2026-12-17, 01:06** — **Primera global timbrada desde la Suite** (`CSU.GL.4.2`): la 04, venta del 16-dic, por Francisco, con el visto de Edgar; poco más de un minuto. El total difiere en unos pesos de los tickets: por revisar con Contabilidad.
  Pide imprimirla y bajar su XML desde la Suite: ficha R5 en §8i, con una muestra del PDF. La respuesta de Kepler ya traía el CFDI completo.
- **2026-12-29** — **CSU.35b 🧪: la pantalla carga por bloques, con tope de 500 ms** (Edgar). Dos causas de la espera: la búsqueda de facturas
  no usaba un índice que ya existe, y cada acto (abrir un día, validar, convertir) releía toda la sucursal.
  - La consulta quedó partida en lecturas cortas con rango de fechas, y la pantalla pide los días en cuatro bloques: hoy y
    ayer, 2 a 7, 8 a 31 y más de 31 días. Mientras falte uno, las cifras salen marcadas como parciales y un renglón dice
    qué fechas cuentan. Abrir un día, validar y convertir leen sólo ese día. Sin índice nuevo ni migración.
  - Con el código real contra prod, en sólo lectura y desde la laptop (base y reglas, sin navegador): la apertura pasó de
    500 ms en 0 de 22 corridas (la peor, 480); el bloque de más de 31 días tarda ~1 s, va al final y se anuncia.
  - Testigo: la consulta anterior sobre las 8 tiendas y toda la historia, de contado y con nombre. 0 tickets distintos.
    Además, una prueba contra base real con las clases escritas a mano, y 3 mutantes en rojo.
  - Dos consultas a la vez por petición, no más: el pool es de 10 conexiones por réplica. Con una sola, 1 de 12 pasó de 500.
  - En el navegador (Chromium, el componente real con datos simulados y las demoras medidas): al volver a entrar, 31 días en
    438 ms de mediana. ⚠️ La primera entrada pasa del tope: 554 a 649 ms de mediana según la corrida, porque los datos se
    piden hasta que baja y arranca el código de la pantalla.
  - Con el «sí» de Edgar, la barra de Cortes y arqueos adelanta ese código (`preload` en `PageTab`): un segundo después de
    abrir una pestaña hermana, con el navegador desocupado y sólo a quien ve la pestaña. Medido con un clic real: 31 días en
    425 ms de mediana, 455 la peor de 6; con las peores demoras de prod, 539. Quien entra directo por un enlace la primera
    vez sigue sobre el tope. No se usó el `preload` de las rutas porque baja para todos los usuarios. 6 pruebas, 3 mutantes.
  - La prueba visual encontró lo que ninguna compuerta vio: al llegar cada bloque las cifras crecían, la tira pasaba a dos
    renglones y empujaba la tabla (salto de 0.48). Con columnas fijas y renglones de espera quedó entre 0.02 y 0.07; en
    celular, 0.10. Se miró en escritorio, 820 y 390 px, oscuro, con un bloque fallido y en «Todas las sucursales».
  - NO MEDIDO: la pantalla con la cuenta del papel, su equipo y la ruta por HTTP. Pólizas sigue sobre el tope (lee todo el
    historial).
  - Con el «sí» de Edgar, dos pruebas que ya existían en `tickets-sin-factura.arranque.spec.ts` conocen la ruta `dias`; si
    pide otra llave, salen en rojo.
  - **Auditoría de diseño de la pantalla entera, por un agente independiente: no pasó a la primera.** Corregido, cada caso con
    su prueba: un bloque que no había llegado se pintaba en ceros («ninguno», «nada en cola»); el Total y «El día con más» no
    decían que eran parciales; tras un fallo el selector decía una sucursal y las cifras eran de la anterior; «Las sucursales
    no contestaron» salía con las otras partes en camino; los renglones cambiaban de lugar y se rehacían con cada bloque; el
    lector de pantalla oía ocho avisos por carga.
  - Mientras falten fechas la bandeja va en el orden del selector; el de §8g (la que más tiene, primero) entra al completarse.
    Los días conservan el suyo: con él, los que se pueden convertir no cambian de lugar al llegar un bloque. «Reintentar» por
    sucursal ya no existe: cada bloque trae a todas.
  - Medido otra vez en el navegador, alternando la versión anterior y la corregida: con un clic a los 0.3 s de abrir Cortes, 31
    días en 486 ms de mediana y 2 de 9 sobre 500; ya adelantado, 419 y 0 de 5. Salto, entre 0.04 y 0.07. 20 pruebas de la
    carga por bloques y 10 mutantes en rojo.
  - La compuerta «cascada» frenó el primer push: la pantalla forzaba la tira de cifras con 9 `::ng-deep`. La tira tiene ahora la
    opción `stable` (columnas fijas y lugar guardado; quien no la pide queda igual). Comparado en el navegador contra la versión
    anterior: 505 medidas en 5 anchos, de 320 a 1440 px, y 0 distintas.
  - Queda pendiente, ya existía y no es de este cambio: cerrar el panel del día con tickets marcados no pregunta (`app-side-peek`
    ya tiene `sucio`); si la red se corta al convertir, el aviso dice «nada se puso en cola» sin saberlo; el Total de Pólizas y
    el de la tabla de días suman las dadas de baja en Kepler, que las cifras de arriba excluyen (contra D3 de §8j); «Escritas
    por la Suite» lleva a Pólizas de todas las sucursales; y textos fuera del vocabulario.
