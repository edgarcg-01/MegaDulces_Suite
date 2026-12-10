# Fase CB · Anexo EC — Todo lo que trae el estado de cuenta, escrito en Kepler y clasificado

> Anexo de [`FASE_CB_CONCILIACION_BANCARIA.md`](FASE_CB_CONCILIACION_BANCARIA.md). Método:
> [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md). Junta en un solo plan los escritores que faltan y los que ya
> existen, con **un entregable por frente que se cumple sólo cuando la Suite ya está escribiendo esa información, bien
> escrita y bien clasificada**. No reemplaza a los anexos de cada frente: los ordena y les pone la misma vara.

```
OBJETIVO:  Que cada movimiento del estado de cuenta tenga una clase y, si le toca a la Suite, su documento en Kepler
           escrito por la Suite, correcto al centavo y visible en el Cuadre 3 vías; lo que no le toca, declarado con dueño.
MÉTRICA 1 (escrito, sin cobranza): movimientos del mes cuyo documento en Kepler escribió la Suite
           HOY: nov-2026 30.1 % (822 de 2,731) · 1–7 dic 80.4 % (499 de 621) → META: 98 % en enero de 2027 (D2)
MÉTRICA 2 (escrito, cobranza): depósitos de cobranza cuyo documento escribió la Suite
           HOY: nov 0 de 2,694 · 1–7 dic 0 de 552 → META: la que firmen D3, D6 y CSU (sin firma, 0 declarado)
MÉTRICA 3 (correcto): documentos de la Suite que casan con su renglón del banco en el Cuadre 3 vías
           HOY: 1–7 dic 98 % (436 de 444; 7 de los 8 explicados, `[CB.120]`) → META: 100 % casa o declarado con causa
MÉTRICA 4 (clasificado): movimientos sin categoría al cierre del mes
           HOY: nov 91 ($8.88 M) · 1–7 dic 23 ($0.88 M) → META: 0 sin dueño al cierre de enero de 2027
CAPA TOPE: C3
ÁREA:      Finanzas (Tesorería) · Contabilidad para E2
DUEÑO:     ⬜ falta (D1) · CIERRE: ⬜ falta (D1; se propone 2027-01-31 para E0–E2)
ESTADO:    ⬜ propuesta (2026-12-08)
```

**Con qué se midió:** `pg-prod`, `system_identifier` 7688376744939610156, **sólo lectura**
(`default_transaction_read_only = on`), el 2026-12-08 por la mañana. Universo: `finance.bank_movements` con
`sync_source = 'banco'` (la descarga del banco), por día del banco; quién escribió cada documento casado sale de la
cabecera en Kepler (`kdm1.c67`, «SUITE» o una persona) por `bank_recon_matches` y `analytics.bank_movement_legs`. La
métrica 3 es la de `[CB.120]` (2026-12-07). ⚠️ La cobranza sin documento de la primera semana de diciembre incluye
el atraso normal de captura (1–3 días): **no** es todo trabajo perdido.

---

## 1. En una pantalla

Pedido de Edgar, 2026-12-08: *«genera un plan donde entregables sea que ya estemos escribiendo esa información
correctamente escrita y clasificada»*. Viene de dos pedidos anteriores que siguen vigentes: *«nada debe pedir escribir a
mano y nada debe estar rezagado»* y *«automatizar todo lo que salga de los estados de cuenta»*.

En noviembre la descarga del banco trajo **5,425 movimientos por $195 M**. La Suite escribió en Kepler el 15 % de las
piezas (34 % de los pesos), una persona tecleó el 72 % y el 13 % no tiene documento. En la primera semana de diciembre
el cambio es grande: sin la cobranza, **la Suite ya escribe el 80 %**. La cobranza —casi la mitad de las piezas— sigue
100 % a mano.

| Clase (1–7 dic) | Movimientos | Suite | Persona | Sin documento | Qué la escribe hoy |
|---|---:|---:|---:|---:|---|
| Traspasos entre cuentas | 79 | 79 | 0 | 0 | CB-TR ✅ |
| Comisiones y su IVA | 364 | 320 | 12 | 32 | CB.62 ✅ |
| Pagos a proveedor (mercancía, logística de compras) | 55 | 53 | 2 | 0 | PGP, desde el Calendario ✅ |
| Gasto de venta y logístico (incluye compras con tarjeta) | 53 | 44 | 9 | 0 | CB-TJ y PGP ✅ |
| Sin categoría | 23 | 0 | 0 | 23 | nadie — **E1** |
| Compras con tarjeta que esperan (categoría compra_tarjeta) | 35 | 0 | 0 | 35 | la bandeja de CB-TJ: esperan a una persona o las captura Finanzas — **E0** |
| Nómina, servicios, otros | 12 | 3 | 2 | 7 | nómina fuera (§5) |
| **Cobranza** | **552** | **0** | **275** | **277** | a mano, 5 personas — **E3–E5** |

---

## 2. Qué es «escrita correctamente» y «clasificada»

Las dos palabras del pedido, convertidas en algo que se mide:

- **Escrita correctamente**: el documento de Kepler (a) lo escribió la Suite, (b) casa con **su** renglón del banco al
  centavo, en la cuenta y la sucursal del cargo, y (c) se ve así en el Cuadre 3 vías, que es la fuente de Finanzas
  ([`[CB.120]`](../01_TRACKER_PROGRESO.md)). Lo que no casa se **declara** con su causa; no se da por bueno.
- **Clasificada**: el movimiento tiene **una** clase (cada peso, una explicación) y esa clase coincide con el documento
  que lo explica en Kepler (una comisión con un gasto de comisiones, un traspaso con un traspaso). La precisión de esa
  coincidencia **no se ha medido** todavía (`[CB.131.1]`).
- **Ya estamos escribiendo** (el entregable): el escritor está en prod y encendido, escribe solo cuando llega la
  descarga, la métrica de su clase está medida en prod en un mes cerrado y Finanzas ya no captura esa clase.

---

## 3. Lo que creíamos y cayó

| # | Lo que decía (análisis del 2026-12-04 al 07) | Lo que midió prod el 2026-12-08 |
|---|---|---|
| 1 | «77 de 241 pagos a proveedor se capturan a mano» | En diciembre son **2 de 55**: casi todo ya nace en el Calendario |
| 2 | «Finanzas captura a mano el 81.5 % de las comisiones» | En diciembre la Suite escribe **320 de 364** con su IVA |
| 3 | «Los traspasos los teclean 2 personas con días de atraso» | En diciembre los **79** los escribió la Suite |
| 4 | «Las compras con tarjeta son la categoría compra_tarjeta» | No: una compra de la tarjeta 4166 toma la clase de su gasto (venta, logístico) cuando su documento casa. **compra_tarjeta** es la compra que todavía no tiene documento: del 1-nov al 7-dic son **69, todas de la 4166**, y son exactamente las 56 que esperan a una persona más las 13 que captura Finanzas en la bandeja de `[CB.113]` (medido el 2026-12-08). No es un hueco de clasificación: es lo pendiente de CB-TJ |

---

## 4. Los entregables

Cada uno se cumple cuando **ya** está pasando, no cuando el código existe.

| # | Entregable: «ya escribimos…» | Clases | Criterio verificable | Estado | Espera |
|---|---|---|---|---|---|
| **E0** | **…lo que ya escribe la Suite, y está bien escrito** | traspasos, comisiones e IVA, pagos del Calendario, compras con tarjeta | En un mes cerrado: ≥ 98 % escrito por la Suite **y** ≥ 99 % casa en el Cuadre; cero capturas a mano de esas clases | 🔨 casi: 80 % sin cobranza, 98 % casa | soltar CB.113; D4; D8 |
| **E1** | **…cada movimiento con su clase** | sin categoría, SPEI devueltos, pago de crédito, traslado de valores | Al cierre de cada mes: 0 sin categoría sin dueño; la clase coincide con el documento de Kepler en ≥ 99 % | ⬜ | nada |
| **E2** | **…los cargos que el banco cobra solo** | cuotas fijas de comisión, arrendamiento, seguros, intereses | En un mes cerrado: 100 % escritos por la Suite, al acreedor y la cuenta que pide Contabilidad | ⬜ (`[PGP.216]`, `[PGP.217]`) | D5 para arrendamiento y créditos |
| **E3** | **…los depósitos de terminal de las tiendas** | cobranza: abono de terminal → `U-A-5` | En cada tienda encendida: la Suite escribe sus depósitos y la tienda ya no los teclea (cero cobros dobles) | 🔨 código en prod, **apagado** (CB-DT) | **D3** (DDT1, DDT2, DDT3) |
| **E4** | **…los cobros a clientes de crédito** | cobranza: `U-A-7` | La Suite aplica el cobro el día que llega, al cliente que lo dice su referencia | ⬜ sin código | **D6** |
| **E5** | **…el efectivo de la venta de tienda** | cobranza: depósito en efectivo → `U-A-5` | Igual que E3, para el efectivo | ⚠️ C0 medido el 2026-12-09 ([anexo CB-EF](FASE_CB_ANEXO_EFECTIVO_DE_TIENDA_2026-12-09.md)): el banco prueba el 74 % del dinero, pero no dice la tienda ni el día de venta | **DEF1** (la llave al depositar) y firmas de CSU |

---

## 5. Qué NO incluye

- **Nómina**: el banco no puede arbitrarla (el archivo de dispersión no trae los mismos importes y Kepler la guarda tres
  veces). Queda declarada: la teclea una persona, con dueño en RH.
- **Pagos a proveedor que no nacen en el Calendario**: no es código; es que nazcan en el Calendario (y en diciembre ya son
  2). Si vuelven a crecer, se mide y se trata en PGP.
- **Corregir en Kepler lo que ya escribió una persona**: este anexo escribe hacia adelante.
- **Credenciales y diales nuevos** del secreto `kepler-push`: los enciende Edgar; el plan sólo dice cuáles.
- **La revisión contable** de las cuentas que usa cada escritor (por ejemplo, la 203 contra la 201 en las compras con
  tarjeta): se le pregunta a Contabilidad (D5), no se decide aquí.

---

## 6. Decisiones a firmar

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D1** | Dueño y cierre del anexo | (a) Edgar, cierre 2027-01-31 para E0–E2 · (b) otro dueño | **(a)**: E0–E2 no esperan a nadie fuera de Finanzas y Contabilidad; enero es el primer mes cerrado con todo encendido |
| **D2** | Las metas | (a) las de la cabecera · (b) otras | **(a)**: 98 % sin cobranza ya es alcanzable (diciembre va en 80 % con E1 y E2 pendientes); 100 % de casado o declarado ya es casi cierto (98 %) |
| **D3** | Encender los depósitos de terminal (CB-DT: DDT1, DDT2, DDT3) | (a) tienda por tienda, con su orden de dejar de teclear · (b) esperar el detalle de liquidaciones del banco (DDT5) | **(a)**: es lo de más volumen; sin la orden de la tienda habría cobro doble, por eso va tienda por tienda |
| **D4** | La revisión de lo que la Suite escribe sola (compras con tarjeta) | (a) una lista «escritas solas por revisar» con «Reparto correcto» · (b) quitar la promesa de revisión | **(a)**: el reparto acierta sin cambios en 46 % de las compras; sin revisión, «escrita correctamente» no se puede afirmar |
| **D5** | Quién en Contabilidad da de alta a la arrendadora y a los créditos como acreedores, y confirma las cuentas | (a) una persona con nombre · (b) Finanzas | **(a)**: es la condición de `[PGP.217]` (DCR6 ya dice que sí) |
| **D6** | Referencia de pago por cliente de crédito | (a) abrirlo con Crédito y Cobranza · (b) dejar E4 fuera | **(a)**, pero **fuera de las metas de este anexo** hasta que se firme: el banco dice quién pagó en menos del 3 % de los depósitos |
| **D7** | Nómina fuera del anexo | sí · no | **Sí** (§5) |
| **D8** | Finanzas deja de capturar cada clase en cuanto su escritor está encendido (como D3 de CB.62 y DTJ3 de CB-TJ) | sí · no | **Sí**: si no, el candado frena el escritor o hay documento doble |

---

## 7. El orden

| Orden | Frente | Por qué va ahí |
|---|---|---|
| 1 | **E0** | Ya escribe; falta cerrarlo: soltar CB.113, que Finanzas deje de capturar la tarjeta y medir un mes cerrado. Dinero alto, esfuerzo chico |
| 2 | **E1** | $8.9 M sin explicar en noviembre; son reglas y un aviso, no escritores nuevos. Alto · S |
| 3 | **E2** | Cuotas fijas sin decisión pendiente (S–M); arrendamiento y créditos cuando D5. Mientras no se escriban, Kepler no baja el capital de los créditos |
| 4 | **E3** | El de más volumen (~700 al mes), pero espera D3 |
| 5 | **E4 · E5** | Esperan D6 y las firmas de CSU; aquí sólo su C0 |

---

## 8. Las capas por entregable

### E0 · Lo que ya escribe, bien escrito

| # | Capa | Item | Estado | Verificado contra |
|---|---|---|---|---|
| CB.130.1 | C0 | La medición de las cuatro métricas, reproducible y de sólo lectura, por clase y por mes: `node scripts/medir-escrito-y-clasificado.js [desde] [hasta]` (sin fechas, el mes pasado) | 🧪 2026-12-08: reproduce lo medido a mano (1–7 dic: M1 80.4 %, M2 0 de 552, M3 98.1 %, M4 23); se niega fuera de pg-prod y con fechas imposibles (negativas verificadas) | la medición a mano del mismo día |
| CB.130.2 | C2+C3 | El Cuadre 3 vías dice, **por clase**, cuánto escribió la Suite, cuánto a mano y cuánto sin documento (la métrica vive en la pantalla fuente de Finanzas, no en un reporte aparte) | ⬜ | CB.130.1 |
| CB.130.3 | — | Soltar `[CB.113]` y verlo en prod; DTJ3 firmada y Finanzas deja de capturar la cuenta 4166 | 🚀 2026-12-08: en prod (`abaab2db1`, medido en `/api/health`), vista en escritorio y 390 px, claro y oscuro. La validación y una tercera auditoría encontraron arreglos, ya corregidos:
el peor estaba en prod: al corregir la sucursal, la ventana decía «no tiene reparto anterior» de una sucursal que sí lo tenía, porque el servidor sólo mandaba las formas de la propuesta (ahora manda las 3 más usadas de cada otra sucursal; medido: 58 de 58 las reciben). Además, el «usado N veces» decía el universo de la sucursal pegado a «esta tarjeta», el distintivo mostraba el departamento cuando lo que difería era el proyecto, la propuesta sin sucursal quedaba elegida sin verse y lo elegido se perdía al recargar. Falta DTJ3 y ver los arreglos en prod | `/api/health` y la pantalla en prod |
| CB.130.4 | C1 | Los 3 traspasos que no casan: la cuenta sin descarga pasa a «usar el banco» sola cuando cuadra (`[CB.120.2]`) | ⬜ | el Cuadre |
| CB.130.5 | C1–C3 | La revisión de lo escrito solo (D4) | ⬜ | la lista vacía al cierre de mes |
| CB.130.6 | C0 | Las 32 comisiones e IVA sin documento de la primera semana: atraso o detenidas, cada una con su causa (CB.62) | ✅ 2026-12-08: de las 13 comisiones, **10 son cuotas fijas** (renta de terminal, banca por internet, una penalización) que ningún escritor toma —es `[PGP.216]`— y 3 son variables de CB.62; los 19 IVA son los de esas mismas | el concepto de cada cargo contra quién lo escribió |

### E1 · Cada movimiento con su clase

| # | Capa | Item | Estado | Verificado contra |
|---|---|---|---|---|
| CB.131.1 | C0 | Qué son las sin categoría (91 en noviembre, 23 en diciembre), por concepto, contra el árbitro | ✅ 2026-12-08, abajo: casi todo es **lo que nadie capturó en Kepler**, no una regla que falte | la categoría que puso Tesorería en su libro a esos mismos conceptos |
| CB.131.2 | C1 | Las reglas que faltan, **en el motor de categoría que ya existe** (`motor-de-categoria.ts`), sin un clasificador nuevo (ADR-056) | 🧪 2026-12-08: sólo una —el SPEI devuelto, abajo—; las de texto se descartaron con el árbitro | CB.131.1 |
| CB.131.3 | C1 | El SPEI devuelto: la salida y su regreso se casan y se explican juntos (`devolucion-spei.ts`) | 🧪 2026-12-08: casa 3 de 3 en noviembre ($1.84 M), los tres correctos; 10 pruebas puras + 4 contra Postgres real, con dos negativas verificadas | el banco (el depósito dice «devuelto», mismo importe al centavo, mismo banco) |
| CB.131.4 | C3 | Lo que se queda sin clase aparece, con su dueño, en la bandeja que ya existe en Bancos (movimientos por explicar), no en una nueva | ⬜ | `check:pantalla` sin fallas nuevas |

**`[CB.131.1]`, primera vuelta** (prod, sólo lectura, 2026-12-08, del 1-nov al 7-dic; conceptos con los números
tapados). Lo que hay dentro de «sin categoría», de mayor a menor:

| Concepto del banco | Movimientos | Importe | Qué parece | Clase que le tocaría |
|---|---:|---:|---|---|
| Pago transferencia SPEI | 14 | $2.66 M | sin texto que diga a quién | **sin medir**: hay que casarlo con un documento |
| SPEI enviado a Santander que **regresó** | 2 | $1.50 M | su par está en «SPEI devuelto» (2 por $1.50 M) | salida y regreso se anulan: devolución |
| SPEI enviado a Bajío «traspaso a BB» | 1 | $1.00 M | traspaso a una cuenta propia que CB-TR no casó (**no** es el que regresó: ese fue el de Santander del mismo día) | traspaso — se revisa en CB-TR |
| Pago interbancario | 2 | $0.64 M | sin medir | sin medir |
| SPEI a Banamex y a Citi | 6 | $1.35 M | pagos a terceros | pago a proveedor, si casa con el Calendario |
| Cheques pagados por cámara de compensación | 3 | $0.42 M | cheques | pago con cheque |
| Retiro de depósito electrónico | 11 | $0.42 M | sin medir | sin medir |
| SPEI a Santander «S11» que regresó | 1 | $0.34 M | su par: «SPEI devuelto … S11» | devolución |
| Cobro automático de recibo de préstamo | 1 | $0.34 M | pago de un crédito | pago de crédito (E2) |
| Pago de tarjeta de crédito | 6 | $0.27 M | pago de tarjeta | **sin medir** de qué tarjeta |
| Pago a cuenta de tercero | 10 | $0.26 M | sin medir | sin medir |
| Disposición de crédito líquido | 12 | $0.20 M | cobro del periodo de una línea de crédito | pago de crédito (E2) |

**Contra el árbitro** (la categoría que puso Tesorería en su libro a los mismos conceptos, en los meses en que la ponía),
casi ningún texto decide la clase:

| Concepto | Lo que dijo Tesorería | Conclusión |
|---|---|---|
| Pago transferencia SPEI, cheques, pago a cuenta de tercero | compra de mercancía en 80–90 %, **sólo cuando había documento** en Kepler | una regla de texto erraría 1 de cada 5–10. La clase la da el documento, y el que falta **nadie lo capturó**: el motor ya los marca «Kepler no lo tiene», con su responsable |
| Retiro de depósito electrónico | nómina en 55 de 69 | lo mismo: la nómina que no se capturó (fuera del anexo, D7) |
| Disposición de crédito líquido | comisión bancaria en 32, traspaso en 6 (por $10 M) | contradictorio: **no** se adivina; lo decide Contabilidad (D5) |
| Cobro automático de préstamo, pago de tarjeta de crédito | nunca los clasificó (aparecen en diciembre) | sin árbitro: no hay regla posible todavía |
| SPEI enviado que el banco devolvió | — (el banco lo dice: «SPEI DEVUELTO», mismo importe) | **la única regla con testigo**: `[CB.131.3]` |

**`[CB.131.3]`, el SPEI devuelto.** La salida casa con su regreso si está en la misma cuenta, tiene el mismo importe al
centavo, va al mismo banco y el regreso llega ese día o hasta 5 después. Además, **nunca casa una salida que ya tiene
documento en Kepler**. Con prod a la mano hubo que afinarla dos veces:

- el 20-nov salieron dos SPEI iguales a Santander, uno con su traspaso en Kepler y otro sin nada, y el banco devolvió el
  segundo;
- el 26-nov salieron dos de $1 M sin documento, uno a Bajío y otro a Santander, y Santander devolvió el suyo.

Ya afinada, casa los 3 de noviembre, los tres correctos: **$1.84 M dejan de estar «sin explicar»**. Corre dentro de la
conciliación, después del documento, así que lo que Kepler ya tiene manda. Lo demás de E1 deja de ser trabajo de
clasificación: es captura que falta, y se ve en la bandeja de movimientos por explicar con su responsable.

### E2 · Los cargos que el banco cobra solo

| # | Capa | Item | Estado | Verificado contra |
|---|---|---|---|---|
| `[PGP.216]` | C0→C2 | Cuotas fijas de comisión: cómo las captura hoy Finanzas (C0); el armador de CB.62 y `gasto-kepler.armador.ts`, sin escritor propio (C1); la pasada al llegar la descarga, con su prueba contra base real (C2) | 🔨 C0 2026-12-08: CB.62 **no** las toma —del 1 al 7 de diciembre hubo 16 (renta de terminal, afiliación TPV, banca por internet, una penalización): la Suite escribió 0, una persona 6 y 10 siguen sin documento—. Desde el 20-oct (lo que trae la descarga): **32 cuotas, sólo 8 en Kepler (25 %)**, todas de una persona: un pago `X-D-26` **al banco como acreedor** (Santander, Banorte), sucursal 00, casi siempre a la cuenta **702-002** con departamento 1-09-04, y una sola a 611-003 con su IVA (la de CB.62). ⛔ Antes de escribir, Contabilidad decide la cuenta (D5) | el contrato de `[PGP.210]` y el Cuadre |
| `[PGP.217]` | C0→C2 | Arrendamiento, seguros e intereses, después de D5 | ⬜ | el estado de cuenta del crédito |

### E3 · Los depósitos de terminal

Los items viven en [el anexo DT](FASE_CB_ANEXO_DEPOSITOS_DE_TERMINAL.md) (`[CB.101]`–`[CB.105]`). Lo que este anexo le
agrega es el criterio de terminado de §4: **por tienda encendida**, la Suite escribe y la tienda ya no teclea.

### E4 · E5

Sólo C0 hasta su firma. E4: cuántos depósitos traen hoy una referencia que diga el cliente, y cuánto cuesta dársela a
cada uno. E5: lo que ya midió CSU.

---

## 9. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| Finanzas sigue capturando una clase ya encendida | Edgar (D8) | Costumbre; nadie le dijo | D8, y el Cuadre por clase (CB.130.2) que lo hace visible |
| Una cuenta no usa la descarga del banco | Tesorería | Falta bajar un archivo desde el 31-jul | `[CB.120.2]` y bajar el archivo |
| El tope del día frena un escritor | Edgar | Tope de 100 por sucursal | Medir cuántas se quedan por el tope en un mes |
| El cambio de año en los proyectos de Kepler (`9-50-26-…`) | Contabilidad | El reparto lleva el año en el código | Revisarlo antes del primer cargo de enero |
| La cobranza sin documento parece trabajo perdido y es atraso | — | La captura lleva 1–3 días | Medir siempre con el mes cerrado |

---

## 10. Definición de Terminado

- [ ] 1. Las cuatro métricas **remedidas** con un mes cerrado (enero de 2027), antes y después publicado
- [ ] 2. Cada entregable verificado **o declarado NO MEDIDO** (ADR-056)
- [ ] 3. Todo escritor nuevo **ejercido contra base real** con el cuerpo que manda la pasada
- [ ] 4. Toda regla o compuerta nueva **rota a propósito una vez**, rojo verificado
- [ ] 5. Ningún clasificador ni bandeja nuevos: lo genérico vive en `libs/` o es deuda con nombre
- [ ] 6. Tracker, `03_LOG_REVISIONES.md` y roadmap de `CLAUDE.md` al día
- [ ] 7. **En prod y encendido**, o escrito por qué no y qué falta

---

## 11. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-08 | Anexo propuesto con la medición de noviembre y del 1 al 7 de diciembre. Falta D1–D8 | Claude, a pedido de Edgar |
| 2026-12-08 | Corregido el mismo día: la categoría compra_tarjeta no es un hueco de clasificación, es lo pendiente de CB-TJ (69 = 56 que esperan a una persona + 13 de Finanzas). Primera vuelta de `[CB.131.1]` | Claude |
| 2026-12-08 | `[CB.113]` en prod y validada en pantalla, con tres arreglos. `[CB.130.1]` (el script de las métricas) y `[CB.130.6]` cerrados. `[CB.131.1]` contra el árbitro: lo sin categoría es captura que falta, no reglas. `[CB.131.3]` (SPEI devuelto) en código: $1.84 M explicados. `[PGP.216]` C0: las cuotas fijas no las escribe nadie | Claude |
| 2026-12-08 | En prod (`a23899fd6`) y validado: el SPEI devuelto ya clasificó $1.84 M de noviembre, y la pantalla de compras con tarjeta, con los arreglos de la tercera auditoría, vista en escritorio y 390 px, claro y oscuro. `[CB.113]`, `[CB.130.1]`, `[CB.131.2]` y `[CB.131.3]` cerrados | Claude |
