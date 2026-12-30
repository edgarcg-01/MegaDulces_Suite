# Fase MCP · Anexo TK — La Suite escribe en Kepler el ticket del pedido de preventa ya revisado

> Pedido de Francisco (2026-12-05): *«vamos a evolucionar el módulo donde trabaja la cajera de vecinal, pasando a
> escribir directamente a Kepler: una vez checado el pedido, se escriba el ticket»*. Enmienda la **D1** de
> [`FASE_MCP`](FASE_MCP_MESA_CONTROL_PREVENTA.md) («el cobro va por Kepler; la Suite no escribe en Kepler») y la
> decisión de arquitectura queda en **ADR-132** (⏳ propuesto, lo firma Edgar).

```
OBJETIVO: que la cajera de la ruta vecinal deje de teclear en Kepler lo que ya revisó en la Suite: un botón escribe el
          ticket y su factura no fiscal, y el pedido queda ligado a ellos.
MÉTRICA:  pedidos de preventa cuyo documento de Kepler NO cuadra con el pedido revisado
          HOY (2026-12-05, prod, sólo lectura): 18 de 25 ligados en toda la historia ($2,876.60 de diferencia);
          y en Padre Hidalgo, los 18 pedidos de la ruta 1V001 del 3 y 4 de diciembre, sin ningún ticket ligado
          → META: 0 diferencias y 100 % ligados en los pedidos que la Suite escribe, desde el canario
CAPA TOPE: C3
ÁREA:      Comercial (preventa) · toca Contabilidad (la póliza de la factura)
DUEÑO:     ⏳ el PM lo asigna (lo pidió Francisco). MCP no tiene fila en el roadmap de CLAUDE.md.
ESTADO:    🔨 aprobado por Edgar para construir y probar (verbal, 2026-12-05; lo comunicó Francisco). El encendido
           de la escritura —permisos, variable, interruptor— lo hace Edgar. C0 medida en lo que la Suite ve (§3);
           falta la parte que sólo se ve en el servidor de la 01
```

---

## 0. En una pantalla

- **Hoy** la cajera revisa el pedido en la Suite y luego, en la caja 4 de Kepler, **vuelve a capturarlo**: primero un
  **ticket** (`U-D-10`, caja 4) y después la **factura** que lo documenta a nombre del cliente y lo saca de la factura
  global del día. Esa factura es no fiscal (`U-D-12`) 9 de cada 10 veces, y fiscal (`U-D-5`) el resto.
- **El dinero no se cobra contra esa factura**: entra por el **corte de la caja 4** (`U-D-23`), que la cajera hace al
  cerrar y que otra persona de la sucursal deposita días después en Caja General y en el banco (§2.1).
- **Con este anexo**, al terminar la revisión la cajera toca **«Cobrar en Kepler»**: ve el ticket tal como se va a escribir
  y la Suite escribe, en una sola transacción, el ticket y su factura no fiscal. El pedido queda ligado solo. Si el
  cliente pide factura fiscal, la Suite escribe sólo el ticket y la fiscal se sigue haciendo en Kepler.
- **Abrir la caja y hacer el corte siguen en Kepler** en esta versión (D16): la Suite revisa que la caja 4 esté abierta
  antes de escribir y, si no, lo dice. **El dinero de la ruta lo controla la Suite** (D17) con la liquidación contra la
  guía, que ya existe: le dice a la cajera qué debe decir su corte.
- **Lo que lo frena hoy no es código:** la firma de Edgar (ADR-132 y ADR-129), los permisos de escritura en el servidor
  de la 01 y la medición de lo que Kepler escribe en tablas que la Suite no ve.

---

## 1. Qué problema resuelve (medido el 2026-12-05)

**Las 7 pruebas del día** en Padre Hidalgo (ruta 1V001, `PD-2026-02924` … `02937`): los 7 pedidos se surtieron, la
cajera los revisó y se ligaron desde la Mesa a su ticket de la caja 4.

| Pedido | Ticket | ¿Cuadra? | Qué pasó |
|---|---|---|---|
| 02924 · 02925 | 0004001 · 0004002 | sí | el ticket se hizo a las 11:41–11:42, **dos horas antes** que el pedido (13:42) |
| 02926 | 0003999 | −$22.95 | ticket antes del pedido. 15 kg de pasta: el pedido los lleva **sueltos** (kg, $35.41) y Kepler los cobró como **1 bulto** ($33.88/kg) |
| 02927 | 0004003 | −$66.77 | ticket antes del pedido. Producto a granel: el pedido dice 22 kg, se pesaron 20.86 |
| **02928** | 0004009 | **+$283.50** | **orden correcto** (revisado 13:48, ticket 13:50) y aun así el ticket salió con **5 paquetes en vez de 1**; con 5, Kepler aplicó el precio por volumen ($72.32 contra $78.10) |
| 02936 | 0004010 | sí | el ticket salió 3 minutos antes de que terminara la revisión |
| 02937 | 0004011 | sí | orden correcto |

**La historia dice lo mismo:**
- De los **25** pedidos de preventa que alguna vez se ligaron a un ticket (desde el 5 de septiembre), **18 no cuadran**,
  con **$2,876.60** de diferencia sumada.
- Los **18 pedidos de la ruta 1V001 del 3 y 4 de diciembre no tienen ningún ticket ligado**, aunque en Kepler está el
  ticket del mismo cliente, casi siempre por el mismo importe. Que nadie «pesque» el ticket deja al pedido sin rastro.

**Y el trabajo es doble:** en los últimos 30 días, de **407** tickets de la ruta 1V001 en la caja 4, **366** terminaron
en factura no fiscal, **39** en fiscal y **2** quedaron sólo como ticket (1V002: 353 → 342 + 10 + 1). Escribir sólo el
ticket dejaría a la cajera la mitad de la captura.

---

## 2. Cómo se trabaja hoy en Kepler (medido en el ODS)

```
Suite                         Kepler (servidor de la 01)
pedido PD- revisado  ──(la cajera teclea)──▶  ticket U-D-10, caja 4, apertura del día
                                              │  · vendedor = la ruta (1V001 / 1V002)
                                              │  · descarga el inventario (kardex), saldo = total, estado N
                              ──(la cajera)──▶  factura U-D-12 (no fiscal) o U-D-5 (fiscal) desde el ticket
                                              │  · el ticket queda F con saldo 0 y ya no entra a la factura global
                                              │  · la factura queda N con saldo = total, y así se queda (§2.2)
                                              │  · la U-D-12 lleva póliza de diario
                              ──(la cajera, al cerrar)──▶  corte U-D-23 de la apertura = la venta del día
                              ──(Caja General, 1–5 días)──▶  cobro U-A-5 que salda el CORTE:
                                                              efectivo a la cuenta 0011, transferencias al banco
```

- La caja 4 de la 01 abre **una apertura por día** a nombre de la cajera (~7:30) y la cierra por la tarde
  (`kdpv_folio_caja`: `c3` apertura, `c4` 1 abierta / 0 cerrada; 171 cerradas y 2 abiertas en su historia).
- Hoy la cajera convirtió las facturas no fiscales **en bloque al final del día** (16:03–16:05) y cerró la caja a las 16:11.
- **Ninguna factura nace sin ticket:** en 30 días, en la red, **2,849 de 2,849** `U-D-12` y **2,031 de 2,032** `U-D-5`
  apuntan a un ticket. Por eso la Suite escribe los dos documentos y no «sólo la factura».
- **Para qué sirve la factura de la ruta:** saca al ticket de la factura global del día. En la 01, en 30 días (sin los
  dos últimos), **16,722 de 16,796** tickets cerrados que no son de la ruta están en una global; de los **673** de la ruta
  convertidos, sólo **4**.

### 2.1 La apertura y el corte de la caja 4 (medido el 2026-12-05)

- **La caja 4 del almacén `01` es de la ruta vecinal:** en 30 días, **754 de 759** tickets son de las rutas 1V001 y
  1V002, todos capturados por la cajera. Las otras «caja 4» de la base son de otros puntos (`01-004`, `01-006`), con su
  propia apertura.
- **Abrir la caja** = una fila en `kdpv_folio_caja` por día (`c3` número de apertura, `c4` 1 abierta / 0 cerrada, `c5`/`c6`
  fecha y hora). La cajera la abre entre 7:24 y 7:44 (aperturas 138–142). **Los 754 tickets llevan su apertura** (`c80`).
- **El corte** cierra esa fila (`c10`/`c11` fecha y hora: entre 16:11 y 21:35) y crea el documento **`U-D-23` «Corte de
  Caja POS»** al cliente `CONTADO`, con saldo = la venta de la apertura. Su total es **la suma exacta de los tickets de la
  apertura** (138–142: $29,647.20 · $29,681.00 · $18,503.65 · $16,431.80 · $19,959.64, al centavo). Kepler los cuenta como
  **efectivo esperado**, aunque el dinero llega con la ruta.
- **El depósito:** otra persona de la sucursal registra un cobro **`U-A-5` contra el corte** (no contra las facturas), **1 a
  5 días después**, partido por cuenta: efectivo a **`0011` Caja General** y lo pagado por transferencia a dos cuentas de
  banco (glosas «VENTAS dd/mm RV …», «… FACTURA»). Medido: 41 cobros para las aperturas 120–139 (10-nov a 2-dic); los
  cortes del 3, 4 y 5 de diciembre todavía no tienen cobro.
- **La Suite ya tiene la pieza que controla ese dinero y no se usa:** la liquidación de la ruta contra la guía de carga
  (`commercial.load_guide_liquidations`, MCP.7) sólo se usó el **16 de octubre** (5 liquidaciones, en 4 sucursales). Hoy el
  único control del dinero de la ruta es el corte de Kepler.

### 2.2 ⚠️ Hallazgo: las facturas de la ruta nunca se saldan

Como el cobro se aplica al corte, **las facturas de la ruta se quedan con su saldo completo**. En la 01, rutas 1V001 y
1V002, de octubre al 5 de diciembre: **1,573 facturas no fiscales por $1,303,018.23** y **95 fiscales por $114,466.00**,
en estado `N`, con saldo igual al total y **sin ningún cobro aplicado**. El anexo TF midió que desde octubre la conversión
ya no escribe el estado de cuenta del cliente (`kdue`); vive en `kdm1.c42`. ⚠️ **Las de antes de octubre sí entraron y
se ven en Kepler:** en la prueba en vivo, la pantalla de factura no fiscal mostró al cliente con «Saldo del cliente
$16,384.27» y «Crédito disponible −$16,384.27»: son sus 20 facturas no fiscales del 21-jul al 18-sep en `kdue`.
No lo arregla este anexo: es de Contabilidad y Edgar. La factura que escriba la Suite nace igual que la de Kepler.

---

## 3. Lo que escribe Kepler — la huella medida

Mismo método que el [anexo TF de CSU](FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md) §3: qué columnas son iguales en
todos los documentos que Kepler ya aceptó (se copian de una plantilla) y cuáles cambian (las arma la Suite). Muestra: los
**754 tickets** de la caja 4 de la 01 con vendedor 1V001 o 1V002, del 5-nov al 5-dic, y sus **2,949 renglones**.

### 3.1 El ticket (`U-D-10`, caja 4)

| Tabla | Qué escribe | Regla medida |
|---|---|---|
| `sqliov` `KFUD1004.01` | el contador de la caja avanza | `c4` = el siguiente folio (4012 tras el `0004011`). ⚠️ **Es el mismo contador que usa la caja viva**: ver R3 |
| `kdm1` (1) | el encabezado | **175 de 200 columnas iguales en los 754.** Cambian 25: `c6` folio · `c9`=`c18`=`c68` fecha · `c10` cliente · `c12` vendedor (la ruta) · `c14` IVA · `c15` IEPS · `c16` total · `c22` RFC · `c30` condición de pago · `c32`–`c35` nombre y domicilio · `c27`=`c80` apertura de la caja · `c42` saldo · `c43` estado · `c62`=`c69` hora · `c83` total en texto · `c97` `total\|0` · `c17`/`c19` (0, salvo 2 tickets con «8 días de factura»: 8 y 2) |
| `kdm1` importes | total e impuestos | `c16` = suma de los `kdm2.c13`; `c14` IVA y `c15` IEPS se calculan **sobre el documento**: (suma de los renglones con IVA) − esa suma ÷ 1.16, y lo mismo con 1.08. **742 de 754** al centavo en los tres; los 12 restantes difieren en 1 o 2 centavos. Ningún renglón lleva IVA e IEPS a la vez (0 de 2,949); IEPS sólo al 8 % |
| `kdm1` al nacer | estado y saldo | nace `N` con saldo = total (3 de los 754 siguen así); la factura lo pasa a `F` y saldo 0 (744) |
| `kdm2` (1 por renglón) | los renglones | **46 de 70 columnas iguales en los 2,949.** `c7` renglón · `c8` SKU · `c9` cantidad · `c11` unidad · `c12` precio con impuestos · `c13` importe = `c9`×`c12` (**2,949 de 2,949**) · `c17` IVA (`-16`) · `c18` IEPS (`-8`) · `c24` pendiente de facturar · `c25` cliente · `c26` importe a costo · `c27` vendedor · `c32` fecha · `c55`/`c56`/`c57`/`c58` presentación, cantidad, precio y factor vendidos (15 kg = 1 BTO de factor 15) · `c65` = `c57` (2,936 de 2,949) · `c66` precio de lista. **Costos y descuento** (C0.4, mismo día): `c26` = cantidad × **costo promedio** del saldo (`kdik`: `(c7+c8−c9)/(c4+c5−c6)`; 8 de 9 renglones de hoy, el noveno ya sin existencia) · `c63` = **costo estándar** de la ficha (`kdii.c77`, 9 de 9) · `c62` = costo de la presentación vendida en la ficha (= `c63` en **2,261 de 2,261** renglones de factor 1; en el bulto de 15 kg es `kdii.c79`, con `c84` = 15) · `c64` = **descuento manual en %** que teclea la cajera (13 renglones: 3, 4 y 10 %); los 829 renglones que van bajo la lista sin él son precio por volumen |
| `kdij` (1 por renglón) | la salida de inventario | **2,949 de 2,949**: almacén `01` (el principal), `c30` = `S`, misma cantidad, unidad, costo y renglón que el `kdm2`. **27 de 41 columnas iguales**; `c13` = `c21` = `kdm2.c26` (2,951 de 2,951) · `c14` = `c22` = importe **sin IVA** con el IEPS dentro (2,949 de 2,951) · `c15` cliente · `c16` vendedor · `c17` existencia antes · `c29` primer dígito del renglón |
| `kdue` (1 por ticket) | el renglón de cartera | **20 de 31 columnas iguales; 755 de 755 en todas las reglas**: `c11` = `c17` = total · `c13` IVA · `c14` IEPS · `c15` = Σ `kdm2.c26` · `c18` vendedor · `c7` fecha · `c9` días de crédito (= `kdm1.c17`) · `c10` = fecha + días |
| precio y pedido | cómo se lee el renglón del pedido | `kdm2.c12` siempre a **dos decimales** (0 de 2,962 renglones con más). En el pedido, la cantidad está en **unidad base** (= `kdm2.c9` en los tickets ligados: 50 kg = 2 CJA de 25) y lo que paga el cliente es `line_total` en **13,692 de 13,692** renglones de preventa de 30 días (con IVA: precio sin IVA + impuesto; sin IVA: precio final); los 13,692 se forman con un precio a dos decimales |
| `kdil` / `kdik` | el saldo de existencia y de costo | ⛔ **Kepler no tiene disparadores** (medido el 2026-12-03 en la 04, ICR): sin estas escrituras el ticket se ve y no mueve una pieza. La salida suma a `kdil.c9` (y `c7` fecha de la última salida) y a `kdik.c6`/`c9` (cantidad e importe a costo); la existencia que va en `kdij.c17` es `c4 + c8 − c9` antes del movimiento. El escritor de inventario de ICR (`MovimientoSaldo`, ICR.K8) ya lo hace con candado |

### 3.1b ⭐ La prueba en vivo (2026-12-05, 21:32–21:43, Francisco con su usuario de Kepler)

Una apertura, un ticket real de la ruta (cliente de la ruta, vendedor 1V001, 2 productos, $21.64 en efectivo), su
factura no fiscal y el corte, en la caja 4 de la 01. Medido en el ODS después de cada paso:

| Paso | Lo que escribió Kepler | Contra el plan |
|---|---|---|
| Apertura 143 | 1 fila en `kdpv_folio_caja`: `c4` = 1 abierta, `c5`/`c6` fecha y hora, `c7`/`c8` el usuario, `c46` límite | ✓ |
| Ticket `0004012` | `kdm1` (estado `N`, saldo = total, `c27` **vacía**, `c80` = 143, `c67` = el usuario de Kepler que captura) · 2 `kdm2` (`c24` = cantidad) · 2 `kdij` (existencia antes 286 y 631) · `kdil.c9` +3 y +1 · `kdik.c9` +$15.00 y +$2.40 · **`kdue`: 1 renglón de cartera** a nombre del cliente (total, IEPS, costo, vendedor) · **`kdpv_folio_caja.c49` += total** (la venta acumulada de la apertura) · `sqliov` `KFUD1004.01` 4012 → **4013** | ⚠️ **`kdue` y `c49` no estaban en el plan.** Comparado contra el último ticket de la cajera, el encabezado sólo difiere en las columnas variables de §3.1 |
| Factura `UD1201-0003461` | como el anexo TF: `kdm1` y 2 `kdm2` ligados al ticket, ticket a `F` y saldo 0, `kdm2.c24` a 0, póliza 4741 tipo D (`115` C $21.64 · `205-002` A $1.38 · **`401-004`** A $20.26). Sin `kdue` | ✓ y la regla de la cuenta (D11) acertó |
| Corte `UD2301-0000345` | `kdm1` `U-D-23` al cliente `CONTADO` (saldo = total, `N`, `c27` = la caja, `c31` = `Cor`, sin renglones) · `kdue` del corte · apertura cerrada (`c4` 0, `c10`/`c11` fecha y hora, `c12` quien cierra, `c15` venta, `c25` efectivo declarado, `c43` billetes) · **el corte escribe la apertura en `kdm1.c27` de sus tickets** | ✓ (lo hace Kepler, D16) |

⭐ **Cobertura medida:** los **755 de 755** tickets de la ruta del último mes tienen su renglón en `kdue`.
✅ **Confirmado en la réplica siguiente (21:46):** los tres contadores avanzaron al guardar cada documento
(`KFUD1004.01` 4012 → 4013, `KFUD1201.01` 3461 → 3462, `KFUD2301.01` 345 → 346); **ni el ticket ni el corte hacen
póliza** (`kdc22612` no recibió nada después de la factura); sólo la factura asienta, y su `kdc126` se replicó después. ⛔ **Sigue sin medir** lo que no se replica (N1): las fotos del servidor no se tomaron.

### 3.2 La factura no fiscal (`U-D-12`) desde el ticket

Ya está medida y en código: anexo TF §3 y su escritor `KeplerFacturaNoFiscalSinkAdapter` (`[CSU.39]`, ADR-129 ⏳). Lo nuevo,
medido para la 01:

- **La cuenta de ventas de la póliza es por cliente.** En noviembre y diciembre, **762 de 788** facturas no fiscales de la
  ruta vecinal de la 01 usan `401-004`. Las otras **26 son de 3 clientes**, que van **siempre** a `401-001` y nunca a
  `401-004`. La regla «la cuenta de la última factura no fiscal del mismo cliente en esa sucursal» reproduce las **788**.
  ⚠️ Ninguna columna de la ficha del cliente (`kdud`) separa a esos 3 (medido): lo que lo decide en Kepler **no está
  descifrado**.
- **Mismo día:** el escritor de CSU sólo convierte días pasados, y el anexo TF midió que `c27` (la apertura) se copia
  del ticket en un día pasado (396 de 397) y **queda vacía el mismo día** (4,517 de 4,580). Aquí la conversión es el mismo
  día.

### 3.3 ⛔ No medido todavía

| # | Qué | Por qué importa | Cómo se mide |
|---|---|---|---|
| N1 | Lo que Kepler escribe en tablas que **no se replican** al ODS (bitácoras u otras) al hacer un ticket, **y lo que hace el programa al guardar** que no queda en la base | un ticket incompleto puede romper la caja o el corte. ⛔ El ensayo del cobro (`CC.23`/`CC.24`) midió que el timbre del complemento lo pone el programa al guardar: escribir bien las tablas no era capturar el cobro | estadísticas de escritura por tabla (`pg_stat_user_tables`) en el servidor de la 01, antes y después de un ticket real de la caja 4 a hora acordada con la cajera, por el carril de ensayos desde `md` (MCP.40.0.2). El ticket y la factura no fiscal no se timbran; la fiscal (`U-D-5`) se queda en Kepler (D4) |
| ~~N2~~ | ~~Cómo entra el ticket al corte~~ ✅ **medido en la prueba en vivo** (§3.1b): el corte toma los tickets de su apertura (`c80`), les escribe `c27` y suma `c15`; el ticket sólo tiene que llevar `c80` y sumar `c49` | — | — |
| ~~N3~~ | ~~`kdm2.c62`/`c63`/`c64`~~ ✅ **descifradas el 2026-12-05** (§3.1). Queda verificar `c62` en las presentaciones de factor ≠ 1 contra los 688 renglones, en C1 | — | — |
| ~~N4~~ | ~~Si la caja reserva el folio al abrir~~ ✅ **no lo reserva**: el contador avanzó al **guardar** (4012 → 4013, §3.1b); la pantalla abierta mostraba el folio sin tomarlo | — | — |
| N5 | Qué columna de Kepler decide `401-001` contra `401-004` | §3.2 | fuera de `kdud`: `kdudp`, `kduk` o configuración contable |

---

## 4. Decisiones

**Respondidas por Francisco (2026-12-05):**

| # | Decisión | Elegida |
|---|---|---|
| **D1** | ¿La Suite escribe también la factura no fiscal o sólo el ticket? | **Las dos.** Sin la factura, el ticket cae en la factura global del día o queda abierto (§2); con ella queda a nombre del cliente, como lo hace hoy la cajera con 405 de cada 407 tickets de la ruta. *(Corregido el 2026-12-05: la razón que se dio al preguntar —«es lo que la ruta cobra»— era falsa; el cobro va contra el corte, §2.1)* |
| **D2** | ¿Se escribe solo al terminar el checado o con un botón? | **Botón de la cajera** («Cobrar en Kepler»), con la vista previa del ticket |
| **D3** | ¿Qué precio manda? | **El del pedido**: lo que la vendedora le dijo al cliente |
| **D4** | ¿El cliente con factura fiscal (`U-D-5`)? | **Se queda en Kepler**: la Suite escribe sólo el ticket y la cajera hace la fiscal |

**Respondidas por Francisco (2026-12-05, tarde):**

| # | Decisión | Opciones | Elegida |
|---|---|---|---|
| **D16** | ¿Abrir la caja y hacer el corte siguen en Kepler o los trae la Suite? | a) siguen en Kepler · b) la Suite abre la caja y escribe el corte `U-D-23` | ✅ **a, en esta versión** (Francisco: «d16 si»). El ticket sólo necesita una apertura abierta, y el corte de Kepler ya suma solo los tickets de su apertura (§2.1). Escribir el corte es otro documento con dinero, que nunca se ha medido, que pide otra firma y del que depende el depósito que registra otra persona. La Suite revisa que la caja esté abierta y, si no, dice «Abre la caja 4 en Kepler». La b queda como fase 2 si se quiere que la cajera no abra Kepler nunca |
| **D17** | ¿La Suite controla el dinero que trae la ruta? | a) sí, con la liquidación contra la guía que ya existe (MCP.7) · b) no, sigue sólo el corte de Kepler | ✅ **a** (Francisco: «d17 si»). Con los tickets escritos por la Suite, lo esperado de cada repartidor es exacto; la liquidación lo compara con lo que entrega (efectivo y transferencias) y le dice a la cajera qué debe decir su corte en Kepler. Ya está construida y no se usa desde el 16 de octubre |

**De diseño (Claude, con su porqué):**

| # | Decisión | Por qué |
|---|---|---|
| D5 | **Una transacción** en el servidor de la 01: ticket + inventario + factura + póliza. Todo o nada | un ticket sin factura es justo el estado que la cajera tendría que arreglar a mano |
| D6 | **Se copia un ticket de la propia caja 4 de la ruta** como plantilla y se pisan sólo las 25 + 24 columnas de §3.1 | 175/200 y 46/70 columnas iguales: es el método de ADR-092/ADR-113/ADR-129 |
| D7 | **La marca de la Suite** va en `kdm1.c24` = folio `PD-` (vacío en los 754 tickets medidos) y `c67` = `SUITE` | como el pedido de Telemarketing (`c24` = folio de la cotización) y la factura de CSU (`c67`); sirve para buscar antes de escribir y no duplicar |
| D8 | **Idempotencia:** antes de escribir se busca en Kepler un ticket vivo con `c24` = ese `PD-`; si existe, se liga y no se escribe | un `COMMIT` cuya respuesta se pierda no deja dos tickets |
| D9 | **Precio y presentación del pedido** (D3): el renglón lleva la unidad, la cantidad y el precio con impuestos del pedido; `c66` (precio de lista) es el de Kepler para esa presentación | el ticket cobra lo pactado y deja ver el descuento contra la lista |
| D10 | **Peso real antes de cobrar:** los renglones a granel (kg) piden la cantidad pesada | 02927: el pedido decía 22 kg y se pesaron 20.86 |
| D11 | **Cuenta de ventas:** la de la última factura no fiscal del mismo cliente en la 01; sin historia, `401-004`; si su historia tiene dos cuentas distintas, **no se escribe** y se dice por qué | 788 de 788 con esa regla; no se adivina (regla 10) |
| D12 | **Apertura:** la abierta de la caja 4 (`kdpv_folio_caja.c4 = 1`). Sin caja abierta, **no se escribe** | el ticket tiene que caer en el corte de la cajera |
| D13 | **Alcance v1:** sucursal 01, caja 4, rutas vecinales 1V001 y 1V002 | es donde se pidió y donde está medido |
| D14 | **Liga automática:** al escribir, la liga pedido ↔ ticket nace con `link_source = 'suite'` | se acaba el «pescar» el ticket |
| D15 | **Clave propia** `PREVENTA_COBRAR_EN_KEPLER` (ADR-054), repartida a la cajera | escribir en Kepler no es lo mismo que ver la guía; sin repartir no está entregado (regla 20) |

⚠️ **Consecuencia de D3 que hay que ver:** en el 02926 el pedido llevaba 15 kg **sueltos** ($35.41/kg) y Kepler los
cobró como **1 bulto** ($33.88/kg). Con D3 se cobra lo del pedido. La vista previa debe **avisar** cuando la cantidad
completa una presentación más barata, para que la cajera o la vendedora decidan (no se cambia sola).

---

## 5. Qué NO incluye

- La factura fiscal (`U-D-5`), el CFDI o el timbrado (D4).
- El cobro `U-A-5` cuando regresa la ruta, la liquidación ni el depósito (siguen como hoy).
- Cancelar o dar de baja un ticket o una factura desde la Suite: se hace en Kepler, como hoy.
- Devoluciones y notas de crédito (siguen por Kepler, FASE_MCP D10).
- Otras sucursales, otras cajas o la venta de piso (D13).
- Abrir la caja o hacer el corte desde la Suite (D16): siguen en Kepler en esta versión.
- Saldar en Kepler las facturas viejas de la ruta (§2.2): es de Contabilidad.

---

## 6. Las capas

### C0 · Dato

| # | Item | Estado | Verificado contra |
|---|---|---|---|
| MCP.40.0.1 | Huella del ticket visible en el ODS (§3.1) y regla de la cuenta 401 (§3.2) | 🧪 | 754 tickets y 2,949 renglones; 788 pólizas |
| MCP.40.0.2 | Huella completa en el servidor de la 01: foto antes/después de 2–3 tickets reales de la caja 4 (N1, N2) | ⬜ | lo que escribe la caja viva, tabla por tabla |
| MCP.40.0.3 | Corte de la apertura: cómo cuenta el ticket y qué cambia al convertirlo (N2) | 🧪 | la prueba en vivo del 2026-12-05 (§3.1b): apertura 143, ticket `0004012`, factura `0003461`, corte `0000345` |
| MCP.40.0.4 | Columnas sin descifrar: `kdm2.c62`/`c63`/`c64` (N3) ✅, importes del encabezado ✅; queda quién decide la cuenta 401 (N5) | 🧪 | `kdii`, `kdik` y los 754 tickets |
| MCP.40.0.5 | Permisos en el servidor de la 01: el archivo `ops/prod/kepler-grants/mcp40_ticket_preventa.sql` da todo lo que el escritor pide, columna por columna (sin depender de los de otros carriles), con su `-- verificar:`. ⏳ Aplicarlo en la 01 es de Edgar (contraseña de superusuario); cuáles ya existen lo dice el modo «revisa» de `kepler-sql-todos.js` | 🧪 | **Base local con un `kepler_push` que sólo tiene esos permisos**: el escritor escribe de verdad y deja lo mismo que Kepler (MCP.40.2.3) |

### C1 · Dominio

| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| MCP.40.1.1 | Armador puro del ticket (`presale-control/ticket-kepler/ticket-kepler.armador.ts`): pedido revisado + ficha + saldo + cliente + captura → columnas de `kdm1`, `kdm2`, `kdij`, `kdue`, las salidas de saldo y la suma de la apertura | 🧪 | **32/32.** Control: rearma columna por columna los tickets reales `0004012` (prueba en vivo), `0004010`, `0004011`, `0004003` (IVA, kg) y `0003999` (bulto de 15 kg); control negativo del impuesto con el ticket real `0003265` (renglón por renglón $13.14, Kepler $13.13); 8 rechazos de falla cerrada. **Sabotajes en rojo:** kárdex con IVA → rojo en `0004003`; impuestos por renglón → rojo en `0003265`. `tsc` 0 errores, eslint limpio |
| MCP.40.1.2 | Factura del mismo día (`ticket-kepler.factura.ts`): el MISMO plan de CSU (`planFacturaNoFiscal`), alimentado desde el plan del ticket, con la cuenta de ventas como opción nueva. ⭐ **El plan y la contabilidad de Kepler se mudaron a `libs/platform-core`** (ADR-056: los usan dos dominios y comercial no puede importar finanzas); en finanzas quedaron dos puentes con reexportaciones y sus 17 importadores no cambian | 🧪 | Control: la factura `UD1201-0003461` y la póliza 4741 de la prueba en vivo (cabecera, renglones, cierre del ticket y los tres asientos). Control negativo: sin la cuenta del cliente saldría `401-001`. CSU sin opciones sigue en la cuenta del catálogo. Finanzas tras la mudanza: **666/666** (pagos, traspasos, comisiones, gastos, CSU). ⛔ **Los ensayos de pago, comprobación de gasto y traspaso salían SIN las funciones contables y sin una advertencia** (esbuild no sabe si un import de TS es un tipo): sus mínimos de platform-core ahora las exportan; los 13 ensayos se empaquetan con las mismas funciones que antes. `csu38-plan-prod.js` (jiti) apunta a la ruta nueva |
| MCP.40.1.3 | Regla de la cuenta 401 (D11, `cuentaDeVentas`) | 🧪 | Sin historia → `401-004`; con historia → la del cliente; dos cuentas o una ilegible → no se escribe |
| MCP.40.1.4 | Compuerta antes de escribir (`ticket-kepler.compuerta.ts`): pedido de preventa confirmado y revisado, sucursal de la v1, sin documento ligado ni ticket con su marca, cliente con clave, vendedor de ruta, la caja de la ruta abierta **y abierta hoy** (755 de 755 tickets caen en la apertura del mismo día), peso real en granel, interruptor y tope, candados de proceso | 🧪 | 18 candados, cada uno visto dar su motivo; todo en orden → se puede; rotos varios → todos. **Sabotajes en rojo:** la factura ignorando la cuenta del cliente; la compuerta aceptando una apertura de otro día. 63/63 en `ticket-kepler`; comercial vecino 465/465; `tsc` sin errores propios (el único, TS1272 en `tenant-cache.service.ts`, sale igual con un archivo previo sin este cambio); eslint 0 errores |

### C2 · API

| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| MCP.40.2.1 | Escritor `KeplerTicketPreventaSinkAdapter` (`presale-control/ticket-kepler/kepler-ticket-preventa-sink.adapter.ts`): folio, `kdm1`, `kdm2`, `kdij`, `kdil`/`kdik`, **`kdue` del ticket y `kdpv_folio_caja.c49`** (§3.1b), la factura (`kdm1`, `kdm2`, ticket a `F`, póliza, `kdc126`) en una transacción; idempotente por la marca. Para compartir sin copiar, `kepler-filas` y la factura ESCRITA (preparar/escribir sin COMMIT) se mudaron de finanzas a `libs/platform-core` (ADR-056); CSU usa la factura compartida | 🧪 | **sí** | **Ensayo local contra una base real** (`database/scripts/mcp40-ensayo-local.js`, modelo `csu39`): reconstruye la 01 antes de la prueba en vivo y el escritor REAL escribe lo mismo que Kepler — ticket, renglones, kárdex, cartera, saldo, `c49`, factura, póliza 4741, `kdc126` de las 5 cuentas y contadores 4013/3462 (**33 comprobaciones, «Todo igual a lo que escribió Kepler»**). Negativas: repetir el pedido, caja cerrada, apertura de otro día, interruptor apagado. Un error a la mitad no deja nada escrito (sabotaje en rojo). CSU tras la mudanza: su ensayo local `csu39` sigue «Todo igual» contra la `UD1201-0000437` de Kepler (se le arregló el puente, que el PR #717 había roto, y las pólizas de marzo escritas después del 1-dic). El ensayo con ROLLBACK en `md` es MCP.40.2.3 |
| MCP.40.2.2 | `GET warehouse/presale/:id/kepler-ticket` (vista previa: la compuerta con TODOS sus motivos, caja, apertura, renglones y total con impuestos; no escribe) y `POST` (escribe y liga) — `TicketKeplerService` + `PresaleKeplerTicketController`, contrato `presale-kepler-ticket.contract.ts`. Liga automática con `link_source = 'suite'` (D14); idempotencia (D8): si Kepler ya tiene el ticket con la marca y la Suite no lo ligó, se liga ése y no se escribe otro. Clave propia `PREVENTA_COBRAR_EN_KEPLER` (D15), **nace sin repartir**. Migración `20261205230057`: tipo `ticket_preventa` en el interruptor, la fila de la 01 **apagada con tope 1**, y `suite` como origen de la liga. ⚠️ D10: el peso real del granel todavía no viaja en la petición, así que un pedido con kg a granel se rechaza siempre (falla cerrada) hasta MCP.40.3.1 | 🧪 | **sí** | **Postgres real** (`ticket-kepler.service.it.spec.ts`, base local con el esquema completo, transacción revertida, la migración aplicada con su `up()` real): 6/6 — interruptor apagado tras la migración, vista previa, cobrar pide el ticket correcto y liga con origen `suite`, el segundo clic no escribe, liga el ticket que Kepler ya tenía, sin revisión o con granel sin peso no escribe. El escritor de Kepler va simulado (en el CI no hay ERP; lo prueba el ensayo de C2.1). Sabotaje de la idempotencia en rojo. Arranque de Nest: `ticket-kepler.arranque.spec.ts` lee el grafo del módulo (con su negativa). SN.4: la clave se declaró llave de acción en `landing-guards.spec.ts` (la ruta exige `PREVENTA_GUIAS_GESTIONAR`). La migración se probó con `up`/`down` reales |
| MCP.40.2.3 | **Ensayo en `md` con ROLLBACK + los permisos**, para que Edgar sólo encienda. `KeplerTicketPreventaEnsayo` (el escritor REAL con `confirmar` cambiado por revisar y deshacer; una clase para el spec, el paquete y la prueba local) + `revisarEscrituraTicket` (lo armado = lo planeado; **ningún choque con las llaves únicas del `md` real**, leídas de `pg_index`; sin disparadores, reglas ni `GENERATED ALWAYS`; los permisos que no se ejercen, por `has_*_privilege`) + el paquete `ops/prod/ensayo-ticket-preventa/` (README con los pasos; el empaquetador comprueba que viajen las 10 funciones de platform-core) + `mcp40_ticket_preventa.sql`. La revisión de la factura se mudó a platform-core (CSU la reexporta). Con `{"apertura":"ultima"}` corre de noche y declara lo que no ejerció | 🧪 | **sí** (sólo en la prueba local) | `mcp40-ensayo-local.js`, **41/41**: el paquete corre como un `kepler_push` local con SÓLO esos permisos, revisión sin fallas y nada escrito (los contadores siguen en 4012/3461: la escritura posterior los toma). Negativas en rojo: sin el `INSERT` de `kdue` («sin permiso»), una cartera que choca con una llave única, un disparador en `kdil`, la caja cortada sin `ultima`; con `ultima` sale verde y lo declara. Después la escritura de verdad, **como ese mismo rol**, deja lo mismo que Kepler (33 comparaciones). Empaquetador: un puente que reexporta una función ausente lo frena (esbuild no). **En `md`, contra el Kepler vivo de la 01 (2026-12-06):** **VERDE** (`fallas: []`, código 0), de madrugada con `{"apertura":"ultima"}` contra la apertura 143 (cerrada). Armó y deshizo el ticket `01UD1004-0004013`, la factura `UD1201-0003462` y la póliza 4742 en `kdc22612`, $21.64 con impuestos. Control: 0 tickets con la marca y los dos contadores iguales antes y después (4013 / 3462). Ningún choque con las llaves únicas del `md` real (revisadas: `kdm1` 3, `kdm2` 1, `kdij` 1, `kdue` 6, `kdc22612` 1), sin disparadores ni reglas, y los 19 permisos que el escritor pide en `true`. **NO ejercido:** el candado «caja abierta hoy» (el ensayo lo declara en `avisos`): falta una corrida de día con la caja 4 abierta |
| MCP.40.2.4 | **Lo que encontró la revisión independiente antes del PR.** (1) El tope del día se contaba en la Suite, en una transacción que ya había terminado cuando se escribe: dos clics de pedidos distintos en el mismo segundo pasaban los dos. Ahora el servicio le pasa el tope al escritor y éste lo cuenta en `kdm1` (capturista `SUITE`, marca `PD-`, fecha de hoy) **después de bloquear la apertura**, donde se forman los dos clics; cuenta lo escrito en Kepler y no las ligas (una liga que falla después del COMMIT ya no reabre el tope). (2) El guard deja pasar todo a admin/superadmin, así que «nace sin repartir» no era verdad: el controlador lleva `@SinGodMode()`, como el ajuste de inventario a Kepler (ICR.M27); `superoot` conserva el atajo. (3) Si la liga falla después de escribir, la respuesta y el registro dicen el folio que Kepler ya tiene, para que nadie lo dé por no cobrado | 🧪 | **sí** (sólo en la prueba local) | Prueba local con escritura de verdad, **44/44**: con el ticket de la Suite ya escrito y tope 1, otro pedido no escribe; con tope 2, un segundo escribe (0004013) y un tercero no. El paquete de `md` ejerce la cuenta como `kepler_push` con sólo sus permisos. `ticket-kepler.autorizacion.spec.ts` con el `RolesGuard` real, 7/7: superadmin y admin sin la clave rebotan en GET y POST, la cajera con la clave pasa, `superoot` pasa; negativa: sin la marca, el superadmin pasaría. La carrera de la liga, en `ticket-kepler.service.it.spec.ts` (7/7). Mutantes en rojo: sin la cuenta (los 3 casos del tope), sin `@SinGodMode` (4), sin el aviso de la liga (1), sin pasar el tope (2) |

### C3 · UI

| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| MCP.40.3.1 | Revisión de pedidos: «Cobrar en Kepler» en el pedido ya revisado, para quien tiene la clave explícita: el veredicto con todos los motivos, la vista previa (renglones con cantidad e importe, total con impuestos, caja y apertura), un botón con confirmación y el resultado con los folios del ticket y la factura. Componente `components/cobrar-kepler.component.ts` + `cobrar-kepler.logica.ts`; la vista previa manda `unit_factor` para decir «2 CJA». **No incluye** el peso del granel, la factura fiscal ni el aviso de presentación más barata (3.1b–3.1d) | 🧪 | `almacen-revision-preventa`: cumple las 10 reglas antes y después, tipa con 0 errores. El panel no es página (fuera del sello): la compuerta le marca Q.1 porque busca un `MetricStrip`; abre con el veredicto. 18 pruebas nuevas (52/52 con las de la pantalla); mutante en rojo: sin el candado del doble toque salen dos cobros. `check:montos`, `check:unidades`, `check:estilos`, `check:templates` y `check:motion` en verde. **Sin validación visual** (no se levantó la app) |
| MCP.40.3.1b | **El peso real del granel (D10)**: cada renglón de kg suelto pide su peso en el panel; la vista previa lo recibe en `?weights=<renglón>:<kg>` y el `POST` en el cuerpo, y el servidor rehace el renglón con el **precio por kg del pedido** (D3) a dos decimales (`ticket-kepler.peso.ts`, pieza pura). Falla cerrada: un peso ilegible («20,86» no se adivina), de un renglón que no es granel o de otro pedido, o fuera de la mitad y el doble de lo pedido, es un motivo y no se escribe. Si se cambia un peso ya calculado, el botón de cobrar se quita hasta volver a calcular. ⚠️ **El pedido de la Suite NO se actualiza con el peso** (queda con lo pedido; el peso vive en el ticket de Kepler y en el registro del servidor): es D18, de Edgar | 🧪 | **Control con un hecho de Kepler:** el ticket `0004003` cobró el 17067 por 20.86 kg = $1,221.77 con impuestos; con 22 kg pedidos ($1,288.54) y 20.86 pesados sale ese importe y el armador lo acepta (sin el peso, lo frena). Dominio 7/7 (`ticket-kepler.peso.spec.ts`), `presale-control` 161/161; panel 58/58 con la pantalla. Mutante en rojo: sin el candado, cobra con un peso que no se calculó. `check:pantalla` de la página 10 de 10; montos, unidades, estilos y plantillas en verde. **NO MEDIDO aquí:** el caso de integración contra Postgres (`ticket-kepler.service.it.spec.ts`, con el payload de la pantalla): no hay base local; corre en el CI. **Sin validación visual** |
| MCP.40.3.1c | «El cliente pide factura fiscal» (D4): que el escritor pueda dejar sólo el ticket. Hoy el panel manda ese pedido a Kepler | ⬜ | — |
| MCP.40.3.1d | Aviso de la presentación más barata en la vista previa | ⬜ | — |
| MCP.40.3.2 | Mesa y Tablero: el ticket escrito por la Suite se ve como tal | ⬜ | medir antes de tocar |
| MCP.40.3.3 | La caja dice si la caja 4 está abierta en Kepler (lectura de `kdpv_folio_caja` en el servidor) antes de ofrecer «Cobrar en Kepler» (D16): la vista previa trae la apertura; cerrada, llega como motivo y no hay botón de cobrar | 🧪 | el mismo panel de 3.1 |
| MCP.40.3.4 | (D17) La liquidación de la ruta contra la guía con los tickets escritos por la Suite, y «tu corte de la caja 4 debe decir: efectivo $X, transferencias $Y» | ⬜ | medir antes de tocar |

⛔ Antes del primer item C3: la skill `diseno` y sus 12 pasos por escrito en este doc — están en §6b.

### Encendido

| # | Item | Estado |
|---|---|---|
| MCP.40.4.1 | Canario: tope 1 por día en la 01 con la cajera; comparar la huella de cada ticket contra §3 y su corte | 🔨 primer ticket el 2026-12-11 (bitácora); vuelta completa (entrega y liquidación) el 2026-12-12; factura no fiscal, póliza y corte medidos el 2026-12-12; falta el ticket impreso (TK.UI.2), `kdik` y lo que no se replica (0.2) |
| MCP.40.4.2 | Clave repartida en prod a la cajera (regla 20) | 🔨 repartida para el canario el 2026-12-11; falta decidir si queda fija o se retira (Edgar) |
| MCP.40.4.3 | La entrega en la guía no se atasca por «Marcar entregado»: `fulfill` y la entrega inmediata, con el candado del pedido, se niegan para un pedido cargado o entregado en una guía; la guía entrega un pedido `fulfilled` que ya tiene su liga; «No se pudo entregar» se niega para uno `fulfilled` | ✅ en prod (#747); mirado el 2026-12-12 con el pedido del canario |
| MCP.40.4.4 | «Por entregar» (app del vendedor): lo que va en una guía sale en «Van en una guía», con su folio y sin «Marcar entregado»; lo ya entregado en una guía sale de la lista y de su conteo | 🧪 en prod con #756 (2026-12-13); falta mirarlo en el teléfono de una vendedora |
| MCP.40.4.5 | Las salidas de existencia (`commercial.stock_movements`) que dejó el «Marcar entregado» del canario: decidir si se revierten | ⬜ Edgar |
| MCP.40.4.6 | «Por entregar» ofrece «Marcar entregado» en la preventa de ruta que todavía no va en una guía: marcarla la deja `fulfilled`, con salidas de existencia, y ya no se puede cargar (3 en 30 días, medido el 2026-12-13). La preventa la entrega quien la lleva en una guía en «Llevar pedidos»: el repartidor, la de los vendedores de su sucursal (el de CEDIS, la del almacén que atiende); el vendedor que reparte, sólo la suya (Francisco, 2026-12-13; el del CEDIS elige la sucursal desde MCP.40.4.7). Decidir si `fulfill` la niega, o si la pantalla manda a «Llevar pedidos» a quien la reparte y a los demás les dice quién la lleva | ⬜ Edgar |
| MCP.40.4.7 | «Llevar pedidos»: quien reparte para varias sucursales elige a cuál da servicio y ve los pedidos de ésa (la pieza de Cotizaciones: con una sucursal no se pregunta; con varias se propone la que eligió la vez pasada o la de su ficha, y si no, elige); el servidor respeta la elegida también al god; la guía nombra su sucursal | 🚀 en prod con #760 (2026-12-13); visto en local con la API simulada (celular, Fold y escritorio, claro y oscuro); falta mirarlo en el teléfono de quien reparte |
| MCP.40.4.8 | El alcance de sucursal del rol de repartidor es «todas» (2 personas activas, medido el 2026-12-13): con la regla, el rol va con «su sucursal» y «todas» sólo por persona a quien reparte desde el CEDIS; las 2 personas del CEDIS que traen la llave de repartir tienen alcance sólo del CEDIS. Se cambia desde la administración de usuarios, no en la base | ⬜ Edgar |

---

## 6b. C3 · Los doce pasos de «Cobrar en Kepler» (2026-12-06, antes de la primera línea de plantilla)

**1. Propósito.** La pantalla cierra un acto: escribir en Kepler el ticket de un pedido ya revisado. La pregunta, en una
frase: *¿puedo cobrar este pedido en Kepler ahora?*

**2. Quién entra y con qué pregunta** (medido el 2026-12-06, 30 días). `/almacen/pedidos/revision` se usa sobre todo en
computadora: 111 persona-días contra 32 en celular (6 personas). Quien **revisa** casi nunca es quien cobra: en 14 días, entre las ocho
personas que más revisan (1,384 revisiones), 734 las hicieron surtidores, 270 una cajera y el resto encargados y auxiliares de tienda. Por eso el cobro
**no puede vivir sólo en el momento de terminar la revisión**: la cajera con la clave llega a un pedido que revisó otra persona.

**3. El estado real** (prod, sólo lectura, 14 días). Entre 89 y 136 pedidos revisados por día. **Uno de cada tres lleva
granel** (kg suelto, 31 a 51 por día). En 11 de los 12 días con revisiones ningún pedido revisado quedó ligado a su ticket; el 5 de diciembre
se ligaron 11, a una mediana de 14 minutos de la revisión. El interruptor de la 01 está apagado con tope 1.
⭐ El cuello: el pedido revisado no tiene ticket ni liga, y lo que más frenará al encender no es la caja sino el granel.

**4. Qué ve, en qué orden.** Dentro del pedido ya revisado, debajo de «Este pedido ya se revisó»: (1) el veredicto —ya
cobrado con su folio, listo, o todavía no con **todos** los motivos—; (2) si está listo, el total con impuestos en grande, la
sucursal por su nombre, la caja y la apertura; (3) los renglones con su cantidad y su importe; (4) **un** botón: «Cobrar en
Kepler · $X».

**5. Qué no ve.**

| Pieza | Decisión | Por qué |
|---|---|---|
| La póliza, su tabla y la cuenta de ventas | fuera | no deciden nada para la cajera; quedan en el registro del servidor |
| El interruptor y el tope | sólo como motivo, en palabras | si frenan, llegan en la lista de motivos |
| Los renglones cuando no se puede cobrar | fuera | lo que importa ahí es qué falta; la lista del pedido ya está en la misma pantalla |
| El panel entero, sin la clave | no se dibuja | el servidor va sin god-mode: a un administrador sin la clave le contestaría 403 |

**6. El mapa de desglose.**

| Cifra | Dónde se abre | Qué contiene | Endpoint |
|---|---|---|---|
| Total con impuestos | en el panel | la suma de los renglones que se van a escribir | `GET warehouse/presale/:id/kepler-ticket` |
| Importe del renglón | en el panel | lo que paga el cliente por ese producto, con impuestos | el mismo |
| Folio del ticket y de la factura | en el resultado, seleccionables de un toque | lo que Kepler escribió | `POST warehouse/presale/:id/kepler-ticket` |

**7. Accesibilidad de la información.** Un toque desde el pedido revisado (los revisados del día ya están en la lista de la
pantalla). Sin mouse: el botón es un `button`, la confirmación es el diálogo del sistema y el resultado se anuncia con
`aria-live`. Ningún estado depende sólo del color: cada veredicto lleva icono y texto. **Documento fuente:** el ticket no
tiene archivo en la Suite; se da su folio de Kepler para ubicarlo. Abrirlo desde aquí es MCP.40.3.2.

**8. Ligas con otros procesos.** Viene de la revisión del pedido (`presale_picks.reviewed_at`). Va al ticket `U-D-10` y a
la factura `UD1201` de Kepler, y a la liga pedido ↔ ticket con origen `suite` que leen la Mesa y el Tablero. Liga rota,
nombrada: la factura fiscal (D4) se hace en Kepler y la Suite no se entera.

**9. ¿Le toca a esta pantalla?** Sí: D2 pide el botón de la cajera en Revisión. Abrir la caja y hacer el corte se quedan en
Kepler (D16); si la caja está cerrada, el panel lo dice y no ofrece abrirla. La liquidación contra la guía es otra pantalla
(MCP.40.3.4).

**10. La maqueta.** Se conserva todo lo de Revisión (un producto a la vez, botones grandes, decisiones de David). Se agrega
un bloque en el pedido revisado:

```
  Este pedido ya se revisó
  María Cajera · 15:00
 ┌──────────────────────────────────────────────────────┐
 │ Cobrar en Kepler                    preguntado hace 5 s │
 │ Listo para cobrar                                      │
 │ $21.64  con impuestos                                  │
 │ Padre Hidalgo · caja 4 · apertura 143 del 2026-12-05   │
 │ PALETA PAYASO   SKU 10449 · 2 CJA     $15.50 con imp.  │
 │ CHICLE BOLA     SKU 20871 · 3 …        $6.14 con imp.  │
 │ Si el cliente pide factura fiscal, cóbralo en Kepler.  │
 │ [        Cobrar en Kepler · $21.64        ]            │
 └──────────────────────────────────────────────────────┘
```

**11. Criterios de aceptación.** Con liga dice «ya está cobrado» y su folio, aunque el servidor conteste que no se puede. Sin
poder cobrar, se leen todos los motivos y no hay botón de cobrar. Dos toques son un cobro: el botón se apaga en el primero.
Un error sin respuesta **no** afirma que no se cobró: manda a volver a preguntar antes de reintentar. Todo monto dice «con
impuestos» y toda cantidad su unidad. La sucursal va por nombre.

**12. Lo que la interfaz no puede resolver** (decide el orden del trabajo).

- **El peso real del granel (D10).** Resuelto en MCP.40.3.1b (2026-12-06): la cajera lo teclea y el servidor recalcula.
  Queda una decisión de negocio, **D18 (Edgar): ¿el pedido de la Suite se actualiza con el peso real?** Hoy no: el pedido
  conserva los kg pedidos y su total, y el ticket de Kepler lleva lo pesado. Actualizarlo pasa por el motor de precios de la
  revisión, que puede cambiar el precio (escalas) y contradecir D3; no actualizarlo deja pedido y ticket con importes
  distintos en cada granel (el punto 3 del DoD). Recomendación: guardar el peso y el importe cobrado junto a la liga, sin
  retarificar el pedido.
- **El cliente que pide factura fiscal (D4).** El escritor hace ticket y factura no fiscal juntos; no hay forma de pedirle
  sólo el ticket. Hoy el panel le dice a la cajera que ese pedido se cobra en Kepler.
- **El aviso de la presentación más barata.** La vista previa no lo trae.
- **La clave está sin repartir y el interruptor apagado:** hasta el encendido nadie ve el panel.

## 7. Riesgos y bloqueos

| # | Bloqueo / riesgo | Dueño | Qué lo destraba |
|---|---|---|---|
| R1 | ~~ADR-132 sin firmar~~ **Aprobado para construir y probar** (Edgar, verbal, 2026-12-05). Lo que queda de Edgar es encender: permisos en el servidor de la 01, `KEPLER_TICKET_PREVENTA_ESCRITURA=encendida` en el secreto y el renglón `ticket_preventa` del interruptor | Edgar | la configuración final, después del ensayo con ROLLBACK verde |
| R2 | **ADR-129 sin firmar** (la factura no fiscal), y su escritor sólo se iba a encender en la 03 | Edgar | ratificarlo; la cuenta de la 01 la resuelve D11 |
| R3 | **El folio de la caja 4 lo comparte la caja viva.** Si la cajera guarda un ticket en Kepler al mismo tiempo, uno de los dos choca en la llave | — | el folio se reserva con candado (`reservarFolioKepler`) y la llave primaria rebota al segundo: la Suite deshace todo y lo dice. Alternativa, si el canario lo pide: una caja propia para la Suite (la configura Sistemas en Kepler) |
| R4 | Kepler escribe algo que la Suite no ve (N1) | — | MCP.40.0.2 antes de escribir el primero |
| R5 | El ticket no entra bien al corte de la cajera (N2) | — | MCP.40.0.3 y el canario |
| R6 | Permisos de escritura en el servidor de la 01 | Edgar (contraseña de superusuario) | `ops/prod/kepler-grants/mcp40_ticket_preventa.sql` (MCP.40.0.5), probado en local con un rol que sólo tiene esos permisos; se vuelve a correr cada mes por la póliza (una tabla por mes). **Aplicado en la 01 el 2026-12-06** (autorizado por Edgar; faltaban 11 de 31); la póliza de enero (`kdc22701`) todavía no existe |
| R7 | Kepler cambia su configuración (`kdmm`, plantilla) | — | el escritor lee `kdmm` y la plantilla y no escribe si difiere de lo medido |
| R8 | **Las facturas de la ruta nunca se saldan** ($1.30 M no fiscal + $114 mil fiscal desde octubre, §2.2) y la Suite escribiría más igual | Contabilidad · Edgar | hallazgo, no trabajo de este anexo: decidir si la factura de la ruta debe nacer saldada o si el cobro del corte debe aplicarse a ellas |
| R9 | La revisión termina con la caja ya cerrada (el corte fue entre 16:11 y 21:35): el ticket no tiene apertura | — | D12: no se escribe y se dice; queda para la apertura del día siguiente, con esa fecha |
| R10 | **El número de póliza es `MAX+1`** (heredado del escritor de CSU.39). Si otro programa escribe una póliza D en el mismo instante y la tabla del mes no tiene llave única, saldrían dos con el mismo número | — | el folio de la factura se reserva con candado (serializa a la Suite consigo misma, no contra Kepler); el ensayo en `md` dice si la tabla de pólizas del mes tiene llave única; el canario de 1 por día. **Medido el 2026-12-06:** `kdc22612` tiene 1 llave única y lo armado no choca con ella; **no se revisó** si esa llave cubre el número de póliza |
| R11 | **Orden de candados contra la caja de Kepler.** La Suite toma la apertura, luego los saldos y al final el contador; si el programa de Kepler los toma en otro orden, Postgres aborta una de las dos transacciones (interbloqueo) | — | **no medido**: no tenemos el código de Kepler. La transacción de la Suite dura menos de un segundo y espera a lo más 3 s (`lock_timeout`); N1 (MCP.40.0.2) puede medirlo; el canario |

---

## 8. DoD

1. La huella de los tickets del canario es la de §3, tabla por tabla, incluidas las que hoy no se ven (N1).
2. El corte de la cajera cuadra con los tickets escritos por la Suite.
3. Cero diferencias entre el pedido revisado y su ticket, y 100 % ligados, en los pedidos que la Suite escribe.
4. Las compuertas de C1 tienen su prueba negativa vista en rojo.
5. El endpoint que escribe se ejerció contra una base real con el payload de la pantalla.
6. La clave está repartida en prod a quien cobra.
7. Tracker y log al día.

---

## 9. Ficha MCP.52 — al darle «revisado», cobrar solo en Kepler e imprimir juntos ticket, etiqueta y guía (2026-12-14) · espera tu firma

> **Grande** (escribe en Kepler, mueve dinero, cambia D2 de este anexo y D12 de la fase MCP). No se escribe código
> hasta tu firma, por escrito. Pedido del dev (2026-12-14), que dice que tú lo autorizaste: *«cuando ya esté bien
> checado un pedido y le den en revisado… debe de pasarse en Kepler para que lo puedan cobrar»* y *«sale el ticket, sale
> el QR, y si llega a ser el último pedido… el ticket, el QR y la guía de carga, que es la que tienen que firmar»*. La
> «tanda» es **la de un vendedor** (el dev). Lo que no escribe ni cambia reglas ya se hizo: **MCP.51**, la etiqueta con
> QR sale sola al dar «revisado».

```
FICHA: MCP.52 · revisado = cobrado en Kepler, y la última de un vendedor saca su guía
1. Acto:       al darle «revisado», el pedido queda cobrado en Kepler sin otro toque
2. Quién:      cajera de la ruta vecinal (revisa y entrega los papeles; PC de la caja 4 con impresora de 80 mm) ·
               quien se lleva la carga (firma la guía) · Contabilidad (lee los tickets y facturas en Kepler)
3. Cuándo:     sin fecha. La sucursal 01 cobra preventa todos los días: no es un evento, pero sí hay gente operando
4. Tamaño:     GRANDE — tres papeles · escribe dinero en Kepler · cambia D2 (botón) y D12 de MCP (guía por ruta)
5. Datos:      el ticket y la factura los arma lo que ya existe (MCP.40, §3); el «último del vendedor» sale de
               commercial.orders (sus pedidos del día que aún no están revisados). Tickets tecleados a mano: los
               candidatos de Kepler del pedido, el mismo dato que usa la Mesa para ligar (TK.UI.1)
6. Heredado:   «Cobrar en Kepler» (botón, canario 01 · caja 4 · tope 1 al día; un ticket escrito el 2026-12-11) ·
               la guía de carga MCP.5 (una por repartidor, ruta y día; la arma la pesca en el celular DESPUÉS de
               cobrar; al imprimirse se congela) · la liquidación MCP.7 contra la guía · la etiqueta MCP.51
7. Decisiones: D-52.1 a D-52.6, abajo
8. Rebanadas:  R1 ticket doble (TK.UI.1) → R2 imprimir el ticket (TK.UI.2) → R3 cobro automático → R4 guía del vendedor
9. Pruebas:    abajo; ninguna sobre el Kepler vivo sin tu autorización de ese ensayo
```

| # | Decisión | Opciones | Recomendación | Por qué |
|---|---|---|---|---|
| **D-52.1** | ¿Se cambia D2 (Gerencia de la 01, 2026-12-05: «botón de la cajera») por cobro automático al dar «revisado»? | a) automático sólo cuando la compuerta pasa todo; lo que no pasa (granel sin pesar, cliente con factura fiscal, caja cerrada, ticket a mano) se queda con el botón y su motivo · b) automático siempre · c) sigue el botón | **a)** | b) escribiría tickets sin el peso real (D10) o a clientes con fiscal (D4). a) quita el toque en el caso común y no inventa nada |
| **D-52.2** | Si la escritura automática falla (red, caja cerrada a media tarde) | a) el pedido queda revisado, la pantalla dice por qué no se cobró y ofrece el botón · b) reintentar solo | **a)** | Un reintento solo contra el ERP puede chocar con lo que la cajera teclea mientras tanto. La idempotencia de D8 evita el doble de la Suite, no el de la cajera |
| **D-52.3** | Tope y alcance mientras se prueba | a) 01 · caja 4, 10 al día una semana, después sin tope · b) sin tope desde el día uno | **a)** | El tope ya existe (`tope_dia`); subirlo es configuración tuya, no código |
| **D-52.4** | ¿De dónde sale el ticket impreso? (TK.UI.2, abierto) | a) lo imprime la Suite en el rollo de 80 mm con lo que escribió, junto con la etiqueta · b) la cajera lo reimprime en Kepler con el folio | **a)** | b) la obliga a abrir Kepler, justo lo que este pedido quita |
| **D-52.5** | La guía «del vendedor» cambia D12 de MCP (una guía por repartidor y ruta, armada por la pesca) | a) al revisar el último pedido del día de un vendedor, se arma e imprime su guía con todos sus pedidos revisados; lo que llegue después va en una guía nueva (como hoy al congelarse) · b) sigue la pesca y la guía se imprime cuando el repartidor termina de pescar | **Preguntar a Gerencia de la 01** quién firma y quién liquida cuando el que carga no es el vendedor | La liquidación (MCP.7) se hace contra la guía: si la guía cambia de dueño, cambia quién responde por el dinero |
| **D-52.6** | ¿En qué papel sale la guía? | a) en el rollo de 80 mm, con el ticket y la etiqueta · b) en carta, como hoy | **a)** | Con el navegador en modo kiosco todo sale en UNA impresora sin cuadro de diálogo; en carta haría falta otra impresora y un diálogo por guía |

**Rebanadas, cada una probada antes de que la use la cajera:**

| | Qué | Capas | Antes de usarla |
|---|---|---|---|
| **R1** | TK.UI.1: si Kepler ya tiene un ticket candidato del pedido (cliente, día, caja), no se ofrece cobrar: se ofrece ligar | C0 lee → C1 compuerta → C3 | prueba con un ticket tecleado a mano en el dato de prueba: no se cobra; sin él, sí. Va primero en cualquier caso: hoy el botón puede escribir un segundo ticket |
| **R2** 🧪 | El ticket impreso desde la Suite (D-52.4, autorizada de palabra por Edgar vía el dev, 2026-12-16; **D-52.1, D-52.2, D-52.3, D-52.5 y D-52.6 siguen abiertas**) en el mismo rollo que la etiqueta | C3 | el ticket contra el que imprime Kepler para el mismo pedido, renglón por renglón |
| **R3** | Cobro automático al dar «revisado» (D-52.1, D-52.2), detrás del interruptor que ya existe, con su tope | C1 → C2 → C3 | ensayo con ROLLBACK contra la 01 como el del 2026-12-06, sólo con tu autorización; un día de pedidos simulado en el CI, con caja cerrada, granel sin pesar, cliente con fiscal y ticket a mano |
| **R4** | La guía del vendedor (D-52.5, D-52.6): detectar su último pedido del día e imprimirla en la misma tanda | C1 → C2 → C3 | simulación: pedidos que llegan tarde, un pedido cancelado, dos vendedores en la misma ruta |

**Lo que no se midió:** si hoy el interruptor de la 01 sigue encendido y con qué tope; si la PC de la caja 4 abre el
navegador en modo kiosco; cuántos vendedores tienen pedidos en la 01 por día y cuántos pedidos llegan después de que se
revisa «el último».

## 10. Ficha MCP.53 — «Tu carga»: el vendedor recibe su carga con un toque y la guía le aparece a la cajera (2026-12-14) · espera tu firma

> ⏸️ **Reemplazada el 2026-12-15 por MCP.59 (§14):** la guía la genera la cajera cuando el vendedor se la pide. Se conserva por lo
> que documenta del flujo de hoy.
>
> Reemplaza a **R4 / D-52.5** de §9: en vez de adivinar cuál es «el último pedido» del vendedor, **lo dice él** al recibir la
> carga. Pedido del dev: *«las guías tienen que valer hasta que el vendedor carga su mercancía… que le aparezca "esta es
> tu carga", le dé el visto bueno y rápidamente le aparezca la guía a la cajera».*

**Cómo funciona hoy (leído en el código el 2026-12-14):**

- El vendedor o el repartidor **pesca** pedido por pedido en `/llevar` (`LoadGuideService.campo` / `cargar`,
  `load-guide.service.ts:119-215`). Cada toque agrega pedidos a su guía `abierta` del día (una por sucursal y ruta, D12).
- Se pueden pescar **todos los pedidos confirmados con clave de cliente que no estén en otra guía**
  (`presale-control.service.ts:642-697`, `paraPescar`). No se pide que ya estén surtidos, revisados ni cobrados: la guía
  puede llevar un pedido que todavía no se le entregó.
- La cajera **no se entera** de que la guía está lista: `/almacen/pedidos/guias` sólo se actualiza con el botón
  «Actualizar» (`almacen-preventa-guias.component.ts:54`). Puede imprimir una guía a medio pescar, y **la impresión la
  congela** (`imprimir`, `:259`): lo que se pesque después va a otra guía.
- O sea: la guía vale **desde que se imprime**, no desde que el vendedor tiene la mercancía en la mano.

**La forma más sencilla:**

1. Cada pedido del vendedor que pasa por «revisado» **le aparece solo** en el celular, en «Tu carga · por recibir»,
   con sus bultos. Ya no se pesca: el sistema sabe qué es suyo (ley 13).
2. Cuando tiene todo en la camioneta, **un toque: «Recibí mi carga»**. Si le falta un bulto, destapa ese pedido con su
   motivo y no entra.
3. Ese toque **arma y congela la guía** con exactamente lo que recibió. Hoy se congela al imprimir; con esto, se congela
   al recibir.
4. La guía **sube sola** al principio de las Guías de carga de la cajera, como «Lista para imprimir», sin que ella
   actualice la pantalla. Imprime y el vendedor firma. Lo que se revise después va en una guía nueva.

```text
1. Acto:       el vendedor recibe su carga; la cajera imprime la guía que él aceptó
2. Quién:      vendedor (celular, en el andén) · cajera (PC de la caja) · repartidor si la ruta lo lleva (D-53.2)
3. Cuándo:     al terminar de cargar la camioneta, antes de salir a ruta
4. Tamaño:     MEDIANO. Contado (§A.5): dos papeles; cambia una regla que otra pieza lee (D12, y la liquidación de
               MCP.7 se hace contra la guía). No escribe en Kepler ni maneja dinero nuevo
5. Datos:      commercial.load_guides / load_guide_orders (existen); falta un dato «recibida» (quién y cuándo):
               una columna nueva, sin tocar las demás
6. Heredado:   cargar() ya arma la guía desde una lista de pedidos, con candado y sin duplicar; imprimir() ya hace el
               PDF y el congelado. Se reusan, no se reescriben
7. Decisiones: D-53.1 a D-53.5, abajo
8. Rebanadas:  R1 dato + «mi carga» y «recibí» (C0-C2) → R2 «Tu carga» en el celular (C3) → R3 la cajera la ve sola (C3)
9. Pruebas:    simulación en el CI de un día con dos vendedores, un pedido tardío, un cancelado y un bulto que falta;
               prueba negativa: la cajera no puede imprimir una guía que nadie recibió
```

| # | Decisión | Opciones | Recomendación | Por qué |
|---|---|---|---|---|
| **D-53.1** | ¿Qué pedidos le aparecen como «su carga»? | a) revisados **y** cobrados en Kepler · b) revisados, aunque falte cobrar · c) los que hoy se pescan (sólo confirmados) | **a)**, y los revisados sin cobrar aparecen en gris: «la cajera lo está cobrando» | La liquidación (MCP.7) se hace contra el ticket de Kepler. Con R3 de §9 (cobro solo al revisar) la espera desaparece |
| **D-53.2** | ¿Y cuando carga un repartidor y no el vendedor? | a) le aparecen los de su ruta del día y él recibe · b) sigue la pesca sólo para el repartidor | **Preguntar a Gerencia de la 01**, igual que D-52.5 | Quien recibe es quien firma y responde por el dinero |
| **D-53.3** | ¿Puede recibir sólo una parte? | a) sí: destapa el pedido que no recibió, con motivo, y ese no entra · b) todo o nada | **a)** | Un bulto que falta no debe frenar la ruta entera; el motivo le dice a la cajera qué revisar |
| **D-53.4** | ¿La pesca de hoy se queda? | a) se queda escondida un mes como respaldo y después se quita · b) se quita ya | **a)** | Si «Tu carga» falla en el andén, la ruta sale igual |
| **D-53.5** | ¿Cómo se entera la cajera? | a) la lista se actualiza sola cada 20 s, con la guía nueva arriba · b) aviso en vivo por socket | **a)** | Es el cambio más chico y alcanza; el socket se agrega si 20 s resulta lento |

**Lo que no se midió:** cuántas guías por día se imprimen hoy en la 01; cuánto pasa entre que se revisa el último pedido
y se imprime la guía; cuántas guías se imprimieron a medio pescar. Se mide antes de R1, en sólo lectura, para tener el
«antes».

## 11. Ficha MCP.54 — la revisión cuenta pieza por pieza lo corto, y el pedido revisado sale con su lugar (piso o repisa) (2026-12-14) · firmada de palabra (Edgar vía el dev), en código local

> Pedido de Dirección, transmitido por el dev: un área para dejar la mercancía de la ruta vecinal que ya pasó por la
> caja, en **niveles**: lo grande (cajas, bultos) en el **piso**, lo chico (bolsas de 5 a 10 paquetes) en **repisa**; que
> el sistema diga a qué nivel va cada pedido. Y en la revisión: *«cuando son 10 paquetes o 10 piezas, que pasen uno por
> uno… si dice 3 paquetes de mazapán, tienen que escanear esos 3. Cuando son más de 10, o cajas o bultos, una sola pasada
> y que confirmen la cantidad, como ahora»*. Alcance (dev, 2026-12-14): **la preventa de ruta vecinal y su revisión**
> (`/almacen/pedidos/revision`), no el Checar de Telemarketing.

**Cómo funciona hoy (leído en el código el 2026-12-14):**

- La revisión de preventa (`presale-review.service.ts`, MCP.10/MCP.42) pide por renglón **cómo se identificó** el
  producto (`identified_by`: escaneo, SKU o búsqueda) y **cuántos vinieron**, tecleado (`counted`). Un escaneo identifica;
  no cuenta. Tres paquetes de mazapán se pueden dar por buenos con un escaneo y un «3».
- No hay lugar para el pedido revisado. Las **posiciones de espera** `E01`–`E99` (GP.14,
  `20261214155907_gp14_posiciones_de_embarque.js`) existen **sólo en local**, son de Telemarketing (la fila exige un
  checado de `order_checks`) y la base **prohíbe** que una posición de espera tenga nivel (`ck_wh_bins_espera`). La
  persona escoge la posición escaneándola: el sistema no decide.

**La propuesta:**

1. **Uno por uno** — renglón en paquete (PAQ) o pieza (PZA) con **10 o menos**: cada escaneo suma 1; la cantidad sale de
   los escaneos, no se teclea. «Revisado» no se habilita hasta que cuadre o se diga el motivo de lo que falta.
2. **Una pasada** — más de 10, o en caja, bulto o cubeta: se escanea una vez y se teclea la cantidad, como hoy.
3. **El lugar** — al dar «revisado», si el pedido lleva al menos una caja, bulto o cubeta va al **N1 (piso)**; si todo va
   en bolsa, a **N2 o N3 (repisa)**. La pantalla dice «Déjalo en N2 · E05» junto con la etiqueta (MCP.51), y el vendedor
   lo ve en «Tu carga» (MCP.53): sabe dónde recogerlo.

```text
1. Acto:       que lo corto se cuente de verdad y que el pedido revisado tenga un lugar que el sistema decide
2. Quién:      cajera / checadora de la revisión (PC con pistola) · quien acomoda · vendedor de ruta vecinal (celular) ·
               cuántas personas: NO MEDIDO
3. Cuándo:     al revisar cada pedido de preventa, antes de cobrar; el lugar, al dar «revisado»
4. Tamaño:     MEDIANO. Contado (§A.5): tres papeles; cambia la regla de conteo que ya usan las cajeras (MCP.42) y
               decide dónde queda la mercancía. No maneja dinero ni escribe en Kepler
5. Datos:      sin tabla nueva (ley 2): las posiciones de espera de GP.14 (warehouse_bins familia `espera`) con su
               nivel, y staging_placements que también acepte un pedido de preventa (hoy exige check_id). GP.14 no está
               en prod: se ajusta antes de su primera migración. El «10» y el corte de nivel, como dato con dueño (ley 5)
6. Heredado:   identified_by / counted de MCP.42 · lectura de códigos con su factor (MCP.10.3) · la etiqueta sola
               (MCP.51) · GP.14 (posiciones, sólo local)
7. Decisiones: D-54.1 a D-54.5, abajo
8. Rebanadas:  R1 regla pura «¿uno por uno o una pasada?» (C1) → R2 la revisión la exige, servidor y pantalla (C2-C3) →
               R3 nivel en la posición y asignación al revisar (C0-C2) → R4 «Déjalo en N2 · E05» y en «Tu carga» (C3)
9. Pruebas:    3 PAQ exigen 3 escaneos (con 2 no se revisa) · 11 PAQ = una pasada con cantidad tecleada · 1 CJA = una
               pasada · escanear la caja de un renglón en PAQ no suma 1 paquete · pedido con una caja → N1 · todo en
               bolsa → N2/N3 · sin lugar libre en el nivel → lo dice y no inventa uno (negativa). Simulación de punta
               a punta en el CI (como preventa.simulacion.it.spec.ts), antes de que lo use una cajera
```

| # | Decisión | Opciones | Recomendación | Por qué |
|---|---|---|---|---|
| **D-54.1** | ¿El «10» se cuenta por renglón o por pedido? | a) por renglón (3 paquetes de mazapán) · b) por el pedido completo | **a)** | Es el ejemplo de Dirección, y un pedido de 40 paquetes en 8 productos sigue siendo corto por renglón |
| **D-54.2** | ¿El corte es «10 o menos» uno por uno y «más de 10» una pasada? | sí · otro número | **Sí, como dato con dueño**, y se ajusta con lo medido | Ley 5: el número no va escrito en el código |
| **D-54.3** | ¿Niveles? | a) N1 piso = lleva caja, bulto o cubeta; N2–N3 repisa = todo en bolsa · b) N1 y N2 para lo chico, N3 para cajas | **a)**, confirmar con Dirección (el pedido nombra los dos esquemas) | Lo pesado abajo; la repisa para lo que se carga con una mano |
| **D-54.4** | Pedido mixto (2 cajas + 3 paquetes sueltos) | a) todo al N1 · b) se parte: cajas al piso, bolsa a la repisa | **a)** | Quien carga no debe juntar un pedido de dos lugares |
| **D-54.5** | ¿Quién da de alta las posiciones y cuántas por nivel? | Gerencia de la 01 · almacén | **Gerencia de la 01**, contándolas en el andén | Es el espacio físico; el sistema sólo lo reparte |

**Lo que no se midió:** cuántos renglones de preventa son de 10 o menos en paquetes o piezas (dice cuánto escaneo extra
cae en la cajera); cuántos pedidos por día llevan caja; cuánto espacio hay en el andén. Se mide en prod en sólo lectura
antes de R1, para tener el «antes».

## 12. Ficha MCP.57 — la ruta vecinal se cobra completa desde la Suite y Kepler se llena por detrás (2026-12-15) · espera la firma de Edgar

> Pedido del dev, con sus respuestas del 2026-12-15. **Grande** (tres papeles, escribe dinero en Kepler, cambia D2, D11 y
> D16). Junta MCP.52 y MCP.53, que siguen esperando firma; no las repite. Nada de esto está en código.

```
1. Acto:       cobrar, imprimir, entregar y liquidar la preventa de ruta vecinal sin que la cajera abra Kepler
2. Quién:      cajera de la ruta (PC, lector, impresora de 80 mm) · quien lleva la carga (celular) · Contabilidad (lee Kepler)
3. Cuándo:     todos los días; la 01 ya cobra así, con gente operando
4. Tamaño:     GRANDE
5. Datos:      pedido y revisión (commercial.*) · Kepler vivo de la sucursal · ligas en commercial.order_kepler_documents
6. Heredado:   cobro MCP.40 · etiqueta MCP.51 · guía MCP.5 · liquidación MCP.7 · tickets y reimpresión TK.2 (`/comercial/tickets`)
               · registro de códigos VJ.COD.3 · cuenta de ventas por grupo CSU.46
7. Decisiones: D-57.1 a D-57.7
8. Rebanadas:  A cuenta de ventas → B lo chico de pantalla → C cobro solo al revisar + ticket impreso → D «Tu carga» y guía
               → E cola cuando Kepler no responde → F apertura y corte
9. Pruebas:    al pie de cada rebanada; ninguna sobre el Kepler vivo sin autorización de ese ensayo
```

**Lo que contestó el dev:** sólo ruta vecinal · el ticket sale cuando el pedido está bien y con lo que de verdad quedó · la
cajera ya no debe capturar en Kepler · al salir la mercancía se genera la guía con el total a entregar · al regreso se
compara lo que salió contra lo que entregan (efectivo y, a veces, transferencia) · si Kepler falla, las ventas se acumulan.

### 12.1 La cuenta de ventas (rebanada A, la más urgente: hoy frena cobros)

**Qué pasa:** D11 deduce la cuenta de las facturas del cliente del mes en curso y los dos anteriores. Con dos cuentas
distintas no cobra. Leído en el código, la regla tiene tres defectos, no uno:

1. **Se atora:** una sola factura suelta a otra cuenta bloquea al cliente hasta que sale de esa ventana.
2. **Puede equivocarse sin avisar:** el cliente sin facturas en la ventana va siempre a `401-004`, sin mirar qué dice Kepler
   de él. Ese caso no se rechaza, así que nadie lo ve.
3. **Dos escritores nuestros no coinciden:** para un cliente sin grupo y sin historia, «Cobrar en Kepler» usa `401-004` y
   Cortes (CSU.46) usa `401-001`. Los dos están encendidos en la 01, así que la Suite misma puede crear la mezcla que
   después la bloquea. Es una posibilidad leída en el código; no se comprobó que haya pasado.

**La regla de Kepler**, medida en CSU.46: grupo del cliente (`kdud.c13`) → cuenta del grupo (`kduj.c3`), 5,592 de 5,596. Las 4
restantes son facturas sueltas a `401-001` de clientes que en lo demás van a `401-004`: el mismo patrón de este rechazo.
Sin grupo, la del catálogo (`401-001`), 52 de 52. Esto contesta N5 (§3.3).

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-57.1** | ¿De dónde sale la cuenta? (reemplaza D11) | a) del grupo, con la misma función de Cortes (`clienteDelTicket`), movida a `libs/platform-core` · b) la historia, y el grupo sólo si se mezcla · c) como hoy | **a)** Una sola regla para los dos escritores (ley 9). b) conserva el defecto 2 |

- **Si el grupo falta, está repetido o no trae cuenta válida:** no se cobra y se dice qué corregir en Kepler y de quién.
- **Compuerta:** el motivo se enseña **antes** de «Cobrar», en la vista previa, no después de confirmar.
- **Antes de soltar, medir en prod (sólo lectura):** la consulta de abajo, sobre las facturas con nombre de la 01. Pasa si las
  diferencias son facturas sueltas explicables. Si un cliente **sin grupo** va hoy a `401-004`, se trae a esta tabla antes de
  cambiar nada.
- **Facturas ya escritas por la Suite:** la misma consulta, acotada a las nuestras, dice si alguna cayó en la cuenta
  equivocada por el defecto 2. Corregirlas es de Contabilidad.
- **Prueba existente que cambia** (ley 16, necesita permiso): `ticket-kepler.factura.spec.ts`, bloque `cuentaDeVentas`.
- Sin migración. `kepler_push` ya lee `kduj` en la 01 (CSU.46, 2026-12-13).

```sql
-- Sólo lectura. Cuenta que escribió Kepler contra la que dice el grupo del cliente (diciembre, 01).
SELECT CASE WHEN btrim(coalesce(d.c13, '')) = '' THEN 'sin grupo' WHEN j.c1 IS NULL THEN 'grupo no existe' ELSE 'con grupo' END AS caso,
       btrim(p.c3) AS cuenta_escrita, btrim(j.c3) AS cuenta_del_grupo, (btrim(m.c67) = 'SUITE') AS de_la_suite,
       count(DISTINCT m.c6) AS facturas, count(DISTINCT m.c10) AS clientes
  FROM kepler_ods.kdm1 m
  JOIN kepler_ods.kdc22612 p ON p.sucursal = m.sucursal AND p.c8 = 'D' AND btrim(p.c15) = 'U' AND btrim(p.c16) = 'D'
       AND btrim(p.c17::text) = '12' AND btrim(p.c19) = btrim(m.c6) AND btrim(p.c3) LIKE '401%'
  LEFT JOIN kepler_ods.kdud d ON d.sucursal = m.sucursal AND btrim(d.c2) = btrim(m.c10)
  LEFT JOIN kepler_ods.kduj j ON j.sucursal = d.sucursal AND btrim(j.c1) = btrim(d.c13)
 WHERE m.sucursal = '01' AND m.c2 = 'U' AND m.c3 = 'D' AND m.c4 = 12 AND coalesce(btrim(m.c43), '') <> 'C'
   AND m.c9::date >= DATE '2026-12-01' AND btrim(m.c10) <> 'CONTADO'
 GROUP BY 1, 2, 3, 4 ORDER BY 5 DESC;
```

### 12.2 Lo que pidió la caja en la pantalla (rebanada B)

| Pedido | Qué hay hoy | Propuesta | Tamaño |
|---|---|---|---|
| Que todo se maneje con teclado | Enter y Esc en las casillas; lo demás pide mouse | Flechas para moverse entre pendientes y una tecla por acción, escrita en su botón. Lo que cobra conserva su confirmación | chico |
| Guía de carga a la mano | Está en otra pestaña y sólo existe cuando el repartidor pesca sus pedidos en su celular | Botón en Revisión que abre las guías. Que aparezca sola y lista para imprimir es MCP.53 | botón: chico · MCP.53: mediano |
| Historial y reimpresión de tickets | **Ya existe** en `/comercial/tickets`: busca por folio, fecha o cliente y reimprime en ticket o carta | Botón «Tickets» en Revisión y repartir `COMMERCIAL_TICKETS_VER` a la cajera, recortado a su sucursal. No se hace otra pantalla (ley 9) | botón: chico · permiso: Edgar |
| Lo que el surtidor dio por «no hay» ya no se revisa | Sale como pendiente y la cajera tiene que escribir 0 | Se va solo a «No hubo», aparte y a la vista, con 0. Si aparece, se escanea y vuelve. Lo que llegó **a medias** sí se sigue contando | mediano (cantidades; cambia MCP.42) |
| Que el código de barras se actualice solo | VJ.COD.3 ya decide a qué casilla de Kepler va un código nuevo, pero sólo en recepción y sin escribir en Kepler | D-57.2 | mediano |

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-57.2** | ¿Quién da por bueno un código nuevo? | a) la cajera escanea, identifica el producto por SKU o nombre y confirma «Este código es de …»; queda propuesto y otra persona lo aprueba · b) se guarda solo al instante | **a)** Un código pegado al producto equivocado cobra mal en cada venta siguiente. Se rechaza si el código ya es de otro producto |
| **D-57.3** | ¿Lo que el surtidor no encontró cuenta como revisado? | a) sí, si dejó 0 y su motivo · b) no, la cajera confirma cada uno | **a)** |

### 12.3 Que la cajera deje de capturar en Kepler (rebanadas C a F)

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-57.4** | ¿Cuándo se prohíbe capturar a mano? | a) cuando pasen 10 días hábiles seguidos sin un pedido que la Suite no pudo cobrar · b) desde ya | **a)** Hoy cada rechazo tiene una sola salida: Kepler a mano. Quitarla antes deja mercancía sin cobrar |
| **D-57.5** | Kepler no responde | a) la venta queda «por pasar a Kepler» con folio de la Suite, se imprime un comprobante y sube sola en orden al volver · b) se espera | **a)**, en la rebanada E: antes hay que decidir a qué día, apertura y corte entra lo que sube tarde |
| **D-57.6** | ¿La Suite abre la caja y hace el corte? (hoy no, D16) | a) al final, medido y con ensayo · b) ya · c) nunca | **a)** Mientras tanto la cajera abre Kepler dos veces al día |
| **D-57.7** | Cliente que pide factura fiscal (hoy en Kepler, D4) | a) sigue en Kepler · b) la Suite | **a)** Es timbrado: otro proyecto |

| Rebanada | Qué queda funcionando | Pasa a la siguiente cuando |
|---|---|---|
| **A** | La cuenta sale del grupo (12.1) | la consulta no deja diferencias sin explicar |
| **B** | Teclado, botones de guía y tickets; luego «No hubo» y códigos | la cajera revisa un pedido completo sin mouse |
| **C** | Al dar «revisado» se cobra y sale el ticket (MCP.52) | 10 días sin capturas a mano |
| **D** | La cajera genera e imprime la guía del vendedor con el total a entregar (MCP.59, reemplaza MCP.53) | las guías cuadran contra sus tickets |
| **E** | Si Kepler cae, las ventas se acumulan y suben solas | simulacro en copia: cae, vuelve, y no falta ni se repite ninguna |
| **F** | Apertura y corte desde la Suite | su propia ficha |

**Control de salida contra entrega:** es la liquidación que ya existe (MCP.7): total de la guía − no entregado − transferencias
comprobadas = efectivo a entregar, contado por denominación. Falta confirmar con Caja el comprobante de la transferencia.

**Riesgo abierto (PR #788):** un ticket a mano tecleado **antes** del día de la revisión ya no frena el cobro. Mientras se
permita capturar a mano, puede cobrarse dos veces. Propuesta: avisar si hay uno del mismo cliente con el mismo total y ofrecer ligarlo.

**NO MEDIDO:** grupo del cliente rechazado · clientes de la ruta sin grupo · pedidos rechazados al día y por qué motivo · quién
de la caja tiene ya la clave de Tickets · cuántas veces al mes no responde Kepler.

## 13. Ficha MCP.58 — cliente con doble registro: uno solo en la app del vendedor, y al cobrar se elige a cuál va el ticket (2026-12-15) · espera la firma de Edgar

> Regla que pasó el dev: *«aquellos que tengan dos registros o dos RFC, al momento de cobrar hay que darle la opción de que
> escoja cuál de los dos RFC cargarán ese ticket… en los vendedores que salen a ruta… déjales un solo cliente, sólo aquellos
> que tengan doble registro»*. Nada de esto está en código.

```
1. Acto:       cobrar el pedido al registro correcto cuando el cliente tiene dos
2. Quién:      vendedor de ruta (ve un solo cliente) · cajera (elige el registro) · quien dictamina los repetidos
3. Cuándo:     el vendedor, al levantar el pedido; la cajera, justo antes de «Cobrar en Kepler»
4. Tamaño:     GRANDE (tres papeles, escribe dinero en Kepler, cambia a qué cliente va un documento)
5. Datos:      claves de Kepler (kdud) · analytics.v_customer_identity (ALC.10.1) · customer_duplicate_reviews (ALC.6.2)
6. Heredado:   bandejas de repetidos ALC.6.2 y ALC.10.4 · cobro MCP.40 · cuenta por grupo D-57.1
7. Decisiones: D-58.1 a D-58.5
8. Rebanadas:  A lista de registros ligados → B elegir al cobrar → C un solo cliente en la app
9. Pruebas:    al pie; ninguna sobre el Kepler vivo
```

**No arregla el rechazo «van a 401-001 y 401-004».** Ese rechazo lee las facturas de **una sola clave** (`historiaDeCuentas`
filtra por la clave del pedido): las del otro registro no entran. Lo corrige D-57.1. Las dos se complementan: elegido el
registro, la cuenta sale del grupo de **ese** registro.

**Ya medido en la fase ALC (prod, 2026-12-01 y 2026-12-07; no se volvió a medir):** 357 identidades comparten RFC en las 9
bases · 52 claves traen dos RFC según la base · de 38 RFC repetidos en el concentrador, 17 tienen nombre distinto y son clientes legítimos ·
120 nombres se repiten en 278 claves de negocios distintos · 69 % de las claves trae RFC genérico o vacío.
Consecuencia: **ni el RFC ni el nombre bastan para juntar dos registros solos**. Quien tiene dos RFC distintos, además, no
se detecta por RFC. Hace falta que una persona lo confirme.

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-58.1** | ¿Quién dice que dos registros son el mismo cliente? | a) una persona, en la bandeja de repetidos (ALC.10.4) · b) el sistema, por RFC o nombre | **a)** b) cobraría a un cliente lo de otro |
| **D-58.2** | ¿Se fusionan? | a) no: se ligan y las dos claves siguen vivas · b) sí | **a)** Respeta lo decidido (ALC.6.2, D12): hay pares donde las dos venden o tienen saldo |
| **D-58.3** | ¿Quién elige al cobrar? | a) la cajera, sin opción marcada de antemano · b) el vendedor al levantar el pedido | **a)** Confirmado por el dev el 2026-12-15: se elige al cobrar; el vendedor sólo ve un cliente |
| **D-58.4** | ¿Cambia el precio al elegir? | a) no, se cobra lo pactado en el pedido · b) se recalcula con la lista del elegido | **a)** (D3). Si las listas difieren, se avisa |
| **D-58.5** | ¿Cuál registro ve el vendedor? | a) el que se marcó principal en la bandeja · b) el más reciente | **a)** Conserva historial, ubicación y ruta de los dos |

**Reglas al cobrar:** sólo aparece si hay dos registros ligados **en esa sucursal** · se ve nombre, clave y RFC de cada uno ·
no se cobra hasta elegir, y la confirmación repite a cuál va · el servidor rechaza una clave que no esté ligada a ese
cliente · queda escrito quién eligió y cuándo · ya cobrado no se cambia: se corrige en Kepler · si la respuesta se pierde, reintentar conserva
el registro elegido y no escribe otro ticket.

**Reglas en la app del vendedor:** sólo se juntan los ligados; los demás no cambian · buscar por el nombre o la clave del que
no se ve también lo encuentra · pedidos, visitas y saldo de los dos se ven juntos, diciendo de cuál son · lo guardado en el
teléfono sin señal con el registro oculto se envía igual.

**Pruebas:** dos ligados → exige elegir · uno solo → no pregunta · clave ajena → 400 · ligados de otra sucursal → no se ofrecen ·
doble clic y reintento → un ticket · app sin señal → no pierde el pedido · **negativa:** mismo nombre sin ligar → siguen siendo dos.

**Medido (prod, sólo lectura, 2026-12-17):** de los **861** clientes con pedido de preventa en 60 días (todos cruzan con
`analytics.v_customer_identity`), **14, en 4 sucursales**, tienen otra clave con el mismo RFC propio en la misma sucursal. Es un
piso, no el total: sólo **40 de los 861** tienen RFC propio; los otros **821** traen RFC genérico o vacío y ahí el RFC no
distingue un doble registro (hace falta nombre y domicilio, ALC.10.4). `commercial.customer_duplicate_reviews` está **vacía**:
no hay ningún duplicado decidido todavía.

**NO MEDIDO:** cuántos de los 821 sin RFC propio tienen doble registro · si las listas de precio o el grupo de los 14 difieren.

## 14. Ficha MCP.59 — la cajera genera la guía de carga cuando el vendedor termina sus tickets (2026-12-15) · espera la firma de Edgar

> Pedido del dev: *«quiero que sea cuando el vendedor termine sus tickets, le diga a la cajera… que le genere su guía de carga
> y se imprima; éste será el nuevo método en lugar del que ya usan»*. Reemplaza a MCP.53 (§10). Nada de esto está en código.

```
1. Acto:       generar e imprimir la guía de un vendedor con lo que ya se le cobró
2. Quién:      cajera (PC de la caja). El vendedor sólo la pide de palabra y la firma
3. Cuándo:     cuando el vendedor termina sus tickets, antes de salir a ruta
4. Tamaño:     MEDIANO: dos papeles; cambia quién arma la guía, y contra ella se entrega y se liquida dinero (MCP.6, MCP.7)
5. Datos:      commercial.load_guides y load_guide_orders, como están. SIN migración: `rider_user_id` = el vendedor,
               `created_by` = la cajera
6. Heredado:   cargar() (candado, sin duplicar, partes de otra sucursal), imprimir() (PDF, congelado, reimpresión),
               «No entregado» y liquidación: no cambian
7. Decisiones: D-59.1 a D-59.7
8. Rebanadas:  R1 generar e imprimir en un paso, en el servidor → R2 botón en Revisión → R3 se quita la pesca
9. Pruebas:    al pie
```

**Hoy:** el vendedor o repartidor escoge pedido por pedido en su celular (`/llevar`) y la cajera imprime lo que él juntó. Se
puede pescar un pedido sin revisar ni cobrar, y la guía queda a nombre de quien la pescó.

**Con el cambio:**
1. El vendedor le dice a la cajera que ya terminó.
2. En Revisión, junto al nombre del vendedor, ella ve «4 cobrados · $X» y **«Generar guía de carga»**.
3. Ve la lista y el total a entregar. Si a ese vendedor le falta algo por revisar o cobrar, sale arriba, con su nombre.
4. Un toque: se crea a nombre del vendedor, se congela y se imprime. Si el papel falla, se reimprime la misma.
5. Al vendedor le aparece en el celular para entregar, igual que hoy.

⭐ **Imprimir la guía cierra la tanda** (regla del dev, 2026-12-15). Lo que el vendedor levante y se le cobre después va en una
**guía nueva**, con su propio folio, aunque sea el mismo día. La impresa no crece ni se rehace: reimprimir saca la misma hoja.
En la base ya es así: sólo puede haber una guía *abierta* por persona, sucursal y ruta, y la impresa ya no lo está.

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-59.1** | ¿Qué entra? | a) sólo lo revisado y con ticket de Kepler, aún sin guía · b) también lo revisado sin cobrar | **a)** La liquidación suma tickets: sin ticket, el total a entregar sale corto |
| **D-59.2** | ¿Y si le falta un pedido por revisar o cobrar? | a) se avisa cuáles y se puede generar sin ellos · b) no deja generar | **a)** Un pedido atorado no detiene la ruta; luego va en otra guía |
| **D-59.3** | ¿Y si la mercancía la lleva un repartidor? | a) la guía sale a nombre del vendedor, y la cajera puede cambiar quién la lleva · b) siempre el vendedor | **a)** Quien la lleva firma, entrega y responde por el dinero |
| **D-59.4** | ¿Qué pasa con escoger pedidos en el celular? | a) se quita por sucursal cuando la 01 lleve 5 días sin problema · b) se quita en todas el mismo día | **a)** Sólo la 01 cobra desde la Suite. En las demás el ticket se hace a mano y hay que ligarlo primero |
| **D-59.5** | ¿Guías abiertas con el método anterior al cambiar? | a) se imprimen y liquidan como están · b) se cancelan | **a)** Ninguna se pierde |
| **D-59.6** | ¿En qué papel sale? | a) ticket de 80 mm, con la carta a un toque · b) sólo carta, como hoy | **a)** Lo pidió el dev (2026-12-15) y coincide con D-52.6. Mismos datos, texto legal y firmas. Ya está hecho en local (MCP.61) |
| **D-59.7** | ¿Y si el cliente recoge en la sucursal un pedido ya cobrado? | a) la cajera lo quita de la lista antes de imprimir · b) entra siempre | **a)** Si entra, el vendedor firma por mercancía y dinero que no lleva |

**Hallazgo al hacer la maqueta (2026-12-15):** Revisión sólo lista vendedores con pedidos por revisar, así que el nombre
desaparece justo cuando pediría su guía. En R2 el vendedor se queda en la lista mientras tenga cobrados sin guía.

**Reglas que no cambian:** un pedido va en una sola guía · una guía por sucursal y ruta, así que un vendedor con dos rutas
imprime dos hojas en el mismo toque · quien se lleva la carga no puede liquidar su propia vuelta · entregar exige guía impresa.

**Pruebas:** vendedor con 3 cobrados y 1 sin cobrar → entran 3 y se nombra el otro · doble clic o dos cajeras → una guía · pedido
cancelado no entra · dos rutas → dos guías · falla el PDF → no queda guía a medias · otra sucursal → 404 · el vendedor
entrega desde su celular y la cajera liquida · imprime, se le cobran 2 más y genera otra vez → segunda guía sólo con esos 2, y la
primera no cambia ni en papel ni en total. **Negativa:** un pedido sin ticket no entra. La simulación
`preventa.simulacion.it.spec.ts` usa la pesca: se **agrega** el camino nuevo; la pesca se retira de ahí en R3, con permiso (ley 16).

**NO MEDIDO:** guías por día y de quién son (vendedor o repartidor) · cuántos vendedores salen con dos rutas · sucursales que hoy
usan la pesca. Se mide en prod, sólo lectura, antes de R3.

## 15. Ficha MCP.60 — lo que el surtidor marcó en 0 ya no se le pide a la cajera (2026-12-15) · espera la firma de Edgar

> Pedido del dev, entre tres opciones: que no le aparezca a la cajera. Nada de esto está en código.

```
1. Acto:       revisar un pedido sin volver a confirmar lo que el surtidor ya dijo que no hay
2. Quién:      cajera. El dato lo da el surtidor
3. Cuándo:     al revisar un pedido con faltantes
4. Tamaño:     MEDIANO: dos papeles; maneja cantidades que se cobran; cambia «la cajera cuenta todo» (MCP.42)
5. Datos:      el reporte del surtido (removed) y el resultado de la revisión. SIN migración
6. Heredado:   faltante parcial, cambio hecho por el surtidor y negados (MV.5): no cambian
7. Decisiones: D-60.1 a D-60.4
8. Rebanadas:  R1 el servidor da por resuelto lo surtido en 0 → R2 sale de la lista de la cajera
9. Pruebas:    al pie
```

**Hoy:** sale como «FALTÓ», la cajera lo busca, escribe 0 y toca «No hay». Sin eso no termina: el servidor exige cada renglón
contado (`planearRevision`). El renglón en 0 ya no se cobra hoy; eso no cambia.

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-60.1** | ¿Desaparece por completo? | a) no se pide, pero queda una línea al pie: «No hubo: 2 productos» · b) no se ve en ningún lado | **a)** Si el cliente pregunta, la cajera sabe qué faltó sin revisar nada |
| **D-60.2** | ¿Y si el producto sí venía en el carrito? | a) al escanearlo se abre para contarlo · b) dice que no es de este pedido | **a)** Con b) se aparta mercancía que el cliente sí pidió |
| **D-60.3** | ¿Y si surtió menos, pero no 0? | a) sigue saliendo · b) tampoco sale | **a)** Ahí sí hay piezas que contar y cobrar |
| **D-60.4** | ¿Cómo queda registrado? | a) como dicho por el surtidor · b) como contado por la cajera | **a)** Nadie firma un conteo que no hizo |

**Lo que se pierde:** hoy, con el faltante enfrente, la cajera puede pedírselo al surtidor o cambiarlo por otro producto. Con el
cambio sólo lo hace si abre la línea «No hubo».

**Pruebas:** 3 renglones y 1 en 0 → revisa 2 y termina · surtido parcial sigue saliendo · se escanea uno en 0 → se abre y se cobra lo
contado · el registro dice que lo marcó el surtidor · negados da el mismo número antes y después. **Negativas:** el servidor no acepta
omitir un renglón con piezas surtidas; el pedido todo en 0 no se cobra. Las pruebas de hoy que piden contar el 0 se listan y se
cambian sólo con permiso (ley 16).

**Medido (prod, sólo lectura, 2026-12-17, 30 días con 28 de revisión):** el surtidor dejó en 0 **1,631** renglones (unos 58 al
día, todos como `removed`); la cajera rescató **68 (4.2 %)**, contados con más de 0. Es un piso: 1,473 de los «no hubo» no dicen
cómo se identificaron. Con 4.2 %, se sostiene la recomendación de D-60.1 a): fuera de la lista, con la línea «No hubo: N» al pie.

**Hallazgo (misma medición):** de 15,723 renglones surtidos con más de 0, la cajera dejó **43 en 0** (34 pedidos, ninguno marcado
como devuelto) y **16 por debajo** de lo surtido. Productos negados (MV.5) no los cuenta: `vecinal-negados.engine.ts` sólo lee
lo que reportó el surtidor (`removed`/`adjusted`). El pedido sí se corrige (`presale-review.engine.ts`, `plan.quitar`).

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-60.5** | Lo surtido que la cajera deja en 0 o en menos, ¿cómo se reporta? | a) como negado · b) como diferencia de surtido (surtidor contra caja) · c) las dos | **c)**, sin prisa: son 59 en 30 días contra 1,631 del surtidor; para el cliente pesan poco, pero dicen que algo «surtido» no llegó a caja. Cambia una cifra publicada: mediano, con el «sí» de Edgar |

## 16. Ficha MCP.64 — «Cobrar en Kepler» en todas las sucursales a las que se dé el permiso (2026-12-16) · autorizada de palabra para la 05 y la 07

> Pedido del dev: *«debe ser para todas las sucursales a quienes le habilitemos el permiso»*. Origen: se repartió la clave en
> Zamora Centro y la pantalla contesta que sólo se escribe en Padre Hidalgo. **Grande** (§A.5): escribe dinero en Kepler, en
> servidores nuevos, y cambia D13. Sin código hasta la firma.

```text
1. Acto:       cobrar en Kepler, desde Revisión, el pedido de preventa ya revisado
2. Quién:      la cajera de la ruta vecinal de cada sucursal con la clave `PREVENTA_COBRAR_EN_KEPLER`
3. Cuándo:     al terminar la revisión, con la caja de la ruta abierta hoy
4. Tamaño:     GRANDE — escribe ticket, factura, kárdex, cartera y póliza en el Kepler de cada sucursal
5. Datos:      la caja de la ruta por sucursal (hoy fija en el código) · la cuenta de ventas (hoy la de la 01)
6. Heredado:   el escritor ya recibe sucursal y caja; la plantilla, la apertura y el folio se leen de cada servidor
7. Decisiones: D-64.1 a D-64.5
8. Rebanadas:  R1 el dato y el aviso · R2 Zamora Centro · R3 las demás, una por una
9. Pruebas:    al pie de cada rebanada; ninguna sobre un Kepler vivo sin autorización de ese ensayo
```

**Por qué no basta el permiso.** Son cinco candados y la clave es uno: (1) la sucursal y su caja están escritas en el código
(`SUCURSALES_V1 = ['01']`, `CAJA_RUTA_V1 = { '01': 4 }`); (2) el renglón `ticket_preventa` de `kepler_push_switch` sólo se sembró
para la 01; (3) los `GRANT` de `mcp40_ticket_preventa.sql` se piden sólo para la 01; (4) `KEPLER_PUSH_URL_NN`; (5) la clave.

**⛔ Lo que lo haría peligroso si sólo se quita el candado.** Al cliente sin facturas en tres meses se le pone la cuenta
`401-004` (`CUENTA_VENTAS_RUTA_01`), medida sólo en la 01. En otra sucursal podría asentar la venta en una cuenta equivocada
sin avisar. Por eso **D-57.1 va antes** que abrir la primera sucursal.

**La caja de la ruta, por sucursal.** Copia local del ODS, tickets `U-D-10` con vendedor de ruta, del 27-may al 13-oct-2026.
**No es prod ni está al día: se vuelve a medir antes de usarla.**

| Sucursal | Vendedor | Caja y tickets | Lectura |
|---|---|---|---|
| 01 Padre Hidalgo | 1V001, 1V002 | 4: 354 | ya abierta |
| 02 La Piedad Abastos | 1V003 | 2: 884 · 4: 33 · 5: 3 | parece la 2; los 33 de la 4 son de octubre: preguntar si cambió |
| 04 Yurécuaro | 1V004 | 3: 124 · 1: 2 · 2: 1 | la 3 |
| 05 Zamora Centro | 3V001 | 2: 90 · 4: 1 · 5: 1 | la 2 |
| 07 Morelia Madero | 2V001, 2V003 | 4: 123 | la 4 |
| 08 Morelia Abastos | 2V005 · 20005 | 9: 4 y 8: 2 · repartido entre 1 y 5 (32) | **sin caja clara**; `20005` no pasa la regla de vendedor (`1V001`) |
| 03 · 06 | — | ninguno | sin vendedor de ruta ligado: no aplica hasta tenerlo |

Se dejó fuera la caja 92: aparece igual en las ocho sucursales, con vendedores que no están en el catálogo de rutas; parecen datos de prueba de la base local.

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-64.1** | ¿Se amplía D13 a otras sucursales? | a) sí, una por una, empezando por Zamora Centro · b) todas a la vez · c) sigue sólo la 01 | **a)** Un error en ocho servidores se corrige ocho veces |
| **D-64.2** | ¿Dónde vive la caja de la ruta? | a) columna nueva en el renglón `ticket_preventa` de `kepler_push_switch` · b) seguir en el código | **a)** Es un dato con dueño (ley 5): abrir otra sucursal ya no pide desplegar |
| **D-64.3** | ¿Qué pasa donde hay permiso y la sucursal no está abierta? | a) la revisión termina normal y dice «Cobrar desde la Suite todavía no está abierto en ‹sucursal›: cobra en Kepler como siempre» · b) como hoy | **a)** Hoy el botón promete cobrar y luego dice que no |
| **D-64.4** | Arranque de cada sucursal | a) apagada, ensayo con ROLLBACK, un ticket real revisado por Contabilidad, y entonces sin tope · b) sin tope desde el inicio | **a)** Es lo que se hizo en la 01 |
| **D-64.5** | La 08: ¿qué caja usa y se acepta `20005`? | preguntar a la encargada de la 08 | No abrirla hasta tener respuesta |

**Rebanadas**
- **R1 · Dato y aviso (C0→C3), sin abrir a nadie.** La caja sale del interruptor, la 01 conserva la 4, D-57.1 aplicada, y el
  aviso de D-64.3. Una migración (columna nueva, nullable). *Prueba:* la 01 decide igual que antes; sucursal sin renglón, sin
  caja o apagada → no se escribe y lo dice; la 05 con caja 2 → llega al escritor con la 2.
- **R2 · Zamora Centro (05).** Medir en prod la caja y la cuenta, `GRANT`, conexión, ensayo con ROLLBACK, un ticket real y
  revisarlo con Contabilidad antes del siguiente.
- **R3 · 02, 04 y 07**, una por una, con el mismo carril. La 08 espera D-64.5.

**Pruebas existentes que cambian** (ley 16, necesitan permiso): `ticket-kepler.compuerta.spec.ts` y las de D-57.1.

**NO MEDIDO:** quién tiene hoy la clave en prod y en qué sucursal; si hay conexión y `GRANT` fuera de la 01; la caja de cada ruta en
diciembre; la cuenta de ventas de cada sucursal; si la póliza de diario y el catálogo `UD1201` son iguales en todas.

### 16.1 Registro de la caja de la ruta vecinal — Zamora Centro y Morelia Madero (2026-12-16, pedido del dev)

| Sucursal | **Caja** | Vendedor de ruta | Tickets de ruta en esa caja | Fuera de ella | ¿Caja sólo de la ruta? | Último visto |
|---|---|---|---|---|---|---|
| 05 Zamora Centro | **2** | `3V001` | 90 de 92 | 2: caja 5 (29-may) y caja 4 (23-jun) | **No**: 25 de sus 115 tickets son de otros vendedores | 9-oct-2026 |
| 07 Morelia Madero | **4** | `2V001`, `2V003` | 123 de 123 | ninguno | Casi: 1 de 124 es de otro vendedor | 8-oct-2026 |

- **Por mes.** Zamora Centro: todo en la caja 2 desde julio (13, 15, 45 y 11 tickets de julio a octubre). Morelia Madero: todo en
  la 4 desde que hay datos, el 8-sep.
- **Fuente:** `kepler_ods.kdm1`, tickets `U-D-10`, copia local, del 27-may al 9-oct-2026. Se excluyen las cajas 91 a 93, que son
  datos de demostración (folios `DM…`).
- ⚠️ **Falta confirmarlo en producción** (noviembre y diciembre) y con la encargada de cada sucursal. Es un registro para decidir:
  **no abre el cobro** en ninguna.
- **Para D-64.2:** en Zamora Centro el corte de la caja 2 mezcla la ruta con otras ventas; la encargada debe saberlo antes de que la
  Suite escriba ahí.

Consulta para confirmarlo en producción (sólo lectura):

```sql
SELECT sucursal, btrim(c12) AS vendedor, c5 AS caja, count(*) AS tickets, count(DISTINCT c9::date) AS dias, max(c9::date)::text AS ultimo
  FROM kepler_ods.kdm1
 WHERE btrim(c2::text) = 'U' AND btrim(c3::text) = 'D' AND btrim(c4::text) = '10' AND coalesce(btrim(c43), '') <> 'C'
   AND ((sucursal = '05' AND btrim(c12) = '3V001') OR (sucursal = '07' AND btrim(c12) IN ('2V001', '2V003')))
   AND c9::date >= DATE '2026-11-01'
 GROUP BY 1, 2, 3 ORDER BY 1, 4 DESC;
```

### 16.2 R1 en código 🧪 y lo que le toca a Edgar (2026-12-16)

**Autorización.** El dev le preguntó a Edgar por Zamora Centro (caja 2), Morelia Madero (caja 4) y la cuenta de ventas por grupo del
cliente, naciendo apagado; respuesta relatada por el dev el 2026-12-16: *«me dijo que sí»*. Es de palabra y no incluye encender.

**Qué cambió.** (1) `kepler_push_switch.caja`: la caja de la ruta es un dato; 01 = 4, 05 = 2, 07 = 4; la 05 y la 07 apagadas y con
tope 1. (2) En la 05 y la 07, la cuenta de ventas sale del grupo del cliente con la regla de Cortes, ahora una sola en platform-core
(`cuentaVentasDelGrupo`). (3) Sucursal apagada: «cobra en Kepler como siempre y liga el ticket» (D-64.3).
**La 01 no cambia:** conserva su regla por historia aunque `kepler_push` ya pueda leer `md.kduj` ahí (CSU.46). Pasarla a la del grupo
es D-57.1 (a) y va aparte, con la medición de §12.1 antes. Las demás, sin ese permiso, no escriben.

**En este orden, una sucursal a la vez, primero la 05:**

1. **En cuanto se fusione, la migración.** Siembra la 05 y la 07 apagadas, así que no espera a nada. Hasta que se aplique, el vigía
   frena **todos** los despliegues, de cualquier módulo. ⛔ Sin ella el código no sirve: el servicio lee la columna `caja` y la 01
   dejaría de cobrar.
   ```bash
   sh ops/prod/aplicar-migracion.sh 20261216090312_mcp64_caja_de_ruta_en_el_interruptor.js
   ```
2. Confirmar la caja en prod con la consulta de §16.1 y avisar a la encargada (en la 05 la caja 2 también vende a otros vendedores).
   Si es otra, se corrige con un `UPDATE` de `caja`, siempre con la sucursal apagada.
3. Permisos en Kepler, **desde `md`** con `--usuario sa` (desde la PC la 05 rechaza al superusuario: `KEPLER_PUSH_DESPLIEGUE.md` §14).
   La primera línea sólo revisa; la segunda aplica. El de Cortes (`csu46_tickets_con_nombre.sql`) ya se aplicó en 01–07 el 2026-12-13.
   ```bash
   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/mcp40_ticket_preventa.sql --servidores 05 --usuario sa
   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/mcp40_ticket_preventa.sql --servidores 05 --usuario sa --aplicar
   ```
4. Que exista `KEPLER_PUSH_URL_05` en el secreto de la API y que quien cobra en la 05 tenga `PREVENTA_COBRAR_EN_KEPLER` en `true`.
5. Ensayo con ROLLBACK desde `md` (`ops/prod/ensayo-ticket-preventa/README.md`), con `"pedido"` de la 05 (`"sucursal":"05","caja":2`).
6. Encender con tope 1, un ticket real y que Contabilidad revise su póliza y su cuenta de ventas antes de quitar el tope:
   ```sql
   UPDATE commercial.kepler_push_switch SET encendida = true, updated_at = now()
    WHERE tenant_id = '00000000-0000-0000-0000-00000000d01c' AND tipo = 'ticket_preventa' AND sucursal = '05';
   ```
7. Repetir con la 07 (caja 4).

**D-64.6 · antes de encender la 05, decide Edgar.** El freno contra cobrar dos veces busca el ticket tecleado a mano **sólo en la caja
de la ruta**. En la 05, 2 de 92 tickets de la ruta se teclearon en otra caja: si vuelve a pasar y nadie lo liga, la Suite escribiría un
segundo ticket de la misma venta. a) Buscar en todas las cajas de la sucursal (también frenaría por una compra de mostrador del mismo
cliente, y hay que medir cuánto tarda en el Kepler vivo) · b) dejarlo así y que la encargada teclee la ruta sólo en la caja 2.
Recomendación: **a)**, con la medición. No es de este cambio: en la 01 ya es así.

✅ **D-64.6 = a)**, `[MCP.64.1]` 🧪 en local (2026-12-16; «sí» de Edgar relatado por el dev). Se busca en todas las cajas de la sucursal, pero
en las que no son la de la ruta sólo cuenta el ticket **con vendedor de ruta** (`c12`): así una compra de mostrador del mismo cliente no
frena. El aviso dice la caja. Límite: si en otra caja se teclea **sin** vendedor de ruta, no se ve. **La 01 no cambia.**
⛔ **Antes de encender la 05, medir cuánto tarda en su Kepler** (corre al abrir el cobro y otra vez con la apertura bloqueada), con una
clave de cliente real de la ruta. Si pasa de medio segundo, no se enciende y se revisa el índice:
```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT c6 FROM md.kdm1
 WHERE c1 = '05' AND c2 = 'U' AND c3 = 'D' AND c4 = 10 AND (c5 = 2 OR btrim(c12) ~ '^[0-9]+V[0-9]{3}$')
   AND btrim(c10) = '<clave del cliente>' AND c9::date >= current_date
   AND coalesce(btrim(c24), '') NOT LIKE 'PD-%' AND coalesce(btrim(c43), '') <> 'C';
```

⛔ **1 de enero de 2027: riesgo para todo lo que escribe pólizas en Kepler, no sólo para esto.** El acumulado de cuentas es una tabla
por año y el código nombra la de 2026 (`md.kdc126`, en `factura-no-fiscal.escritor.ts` y en los permisos). Una póliza de enero
entraría en `kdc22701` y sumaría en el acumulado de **2026**, sin error. Volver a correr los permisos no lo arregla. Afecta también a
lo que ya está encendido (la 01 y Cortes). Falta saber el nombre de la tabla de 2027 y si Kepler ya la creó; va como item propio,
**antes del 31 de diciembre**, o se apagan esos interruptores al cerrar el año. **→ Es `[PGP.267]` (2026-12-30):** la tabla es `kdc127`,
Kepler todavía no la crea, y el orden es código en prod primero y permisos después.

**Pruebas.** 27 nuevas (compuerta, cuenta e integración con la 01, la 05 y la 07 contra Postgres local); tres mutantes en rojo (caja fija,
la 05 con la cuenta de la 01, apagada que deja pasar). La integración de la 01 que ya existía: 8 de 8, en una copia temporal que reusa el
almacén (en la base local su alta choca). Cortes 31 de 31. Migración: arriba, dos veces, abajo y arriba. **Dos casos de
`ticket-kepler.compuerta.spec.ts` cambiaron** («v1 sólo la 01» y «otra caja»): afirmaban lo que se autorizó cambiar; el dev lo
autorizó el 2026-12-16 (ley 16). Una revisión independiente antes del PR corrigió la cuenta de la 01 y los pasos de arriba. **NO MEDIDO:** Kepler real de la 05 y la 07 (llaves, disparadores, `UD1201`, grupos); la caja en nov–dic;
la regla del grupo en local (la copia trae `kduj` vacío: su cifra es la de Cortes en prod).

## 17. Ficha MCP.68 — cobrar un producto que en Kepler está en 0 (2026-12-16) · el aviso, en código 🧪; cobrar, espera la firma de Edgar

**Qué pasa:** con existencia 0 no hay costo promedio (valor ÷ existencia) y se rechaza el ticket **entero**, aunque la cajera tenga el producto en
la mano. Salía después de confirmar. **Hecho:** la vista previa ya lo dice antes, con el nombre del producto. **No hecho:** cobrarlo.

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-68.1** | ¿Con existencia 0, a qué costo sale? | a) el que use Kepler en ese caso, según la medición: última entrada (`kdik.c16`) o estándar (`kdii.c77`) · b) seguir rechazando | **a)**, sólo si uno de los dos explica casi todos los casos; si ninguno, b) |

Tamaño mediano: escribe el costo en el kárdex, el saldo y el ticket. Cambia la prueba «sin costo promedio (sin existencia)» de
`ticket-kepler.armador.spec.ts` y quizá la que junta varios motivos (ley 16: necesita permiso). Medición, en prod y sólo lectura
(`c17` = existencia antes de la salida). ⚠️ `c16` y `c77` son los de HOY: pudieron cambiar desde la salida, por eso sólo 7 días.

```sql
SELECT j.sucursal, count(*) AS salidas_en_cero,
       count(*) FILTER (WHERE j.c13 = 0) AS con_costo_cero,
       count(*) FILTER (WHERE abs(j.c13 / j.c11 - k.c16) <= 0.02 * k.c16) AS como_ultima_entrada,
       count(*) FILTER (WHERE abs(j.c13 / j.c11 - i.c77) <= 0.02 * i.c77) AS como_estandar
  FROM kepler_ods.kdij j
  JOIN kepler_ods.kdik k ON k.sucursal = j.sucursal AND k.c1 = j.c1 AND btrim(k.c2) = btrim(j.c3)
  JOIN kepler_ods.kdii i ON i.sucursal = j.sucursal AND btrim(i.c1) = btrim(j.c3)
 WHERE j.c4 = 'U' AND j.c5 = 'D' AND j.c6 = 10 AND j.c17 = 0 AND j.c11 > 0 AND j.c10::date >= current_date - 7
 GROUP BY 1 ORDER BY 1;
```

**Medido (prod, sólo lectura, 2026-12-17, 7 días, 8 sucursales):** **736** salidas de venta con existencia 0. Donde el costo de
última entrada y el estándar difieren más de 2 % (**133**), Kepler usó el de **última entrada en 105** y el estándar en 17; 11 no
coinciden con ninguno (los dos son los de hoy). Las 80 con `c16` en 0 salieron a **costo 0**; en total, 116 de 736 a costo 0.
**Lectura:** D-68.1 a) es «`kdik.c16`», y queda abierto qué hacer cuando vale 0 (Kepler lo deja en 0). Ojo: aquí el producto **sí
está**; el 0 es la existencia del sistema, no un faltante, así que no se quita del pedido ni cuenta como negado.

## 18. Cobrar desde la Suite sin callejones — MCP.69 (pantalla, en código 🧪) y MCP.70 (servidor, espera la firma de Edgar) (2026-12-16)

Se probaron juntos, en código, los cambios locales de Revisión y cobro (MCP.52.R2, 64.1, 67, 68, 73) buscando dónde se queda
atorada la cajera. Lo encontrado se partió por tamaño (método §A.5).

**MCP.69 · chico: sólo la pantalla.** No cambia qué se escribe en Kepler, ningún importe ni ningún permiso.

| Antes | Ahora |
|---|---|
| Mientras se escribía el ticket se podía pasar a otro pedido, y la cajera no sabía si se cobró ni le salía el papel | No se sale del pedido y dice «Espera: se está cobrando en Kepler». Si se va por el menú, el ticket sale igual |
| Un pedido revisado y sin cobrar no tenía por dónde volver a abrirse | «Revisados» se toca y se abre para cobrar; de otro día, se escanea su etiqueta: «Abrir para cobrarlo en Kepler» |
| Si se perdía la respuesta al terminar la revisión, saltaba al siguiente pedido sin cobrar ese | Se queda en el pedido, con «Cobrar en Kepler» |
| Dos toques a «Imprimir otra vez» eran dos papeles, y al imprimir se perdía el teclado | Un toque, un papel; el teclado vuelve al resultado |
| Sin la clave de Tickets de venta no salía el botón de reimprimir y nadie decía por qué | Lo dice |

**MCP.70 · mediano: el servidor del cobro.** Toca lo que se contesta después de escribir dinero. Sin código hasta la firma.

- **ACTO:** la cajera siempre sabe si un pedido quedó cobrado en Kepler.
- **QUIÉN:** la cajera de la ruta vecinal, en su computadora. **CUÁNDO:** antes de usarlo en más sucursales.
- **HEREDADO:** `ticket-kepler.service.ts`, `kepler-ticket-preventa-sink.adapter.ts`, `presale-kepler-ticket.contract.ts`.
- **PRUEBAS:** cortar la conexión antes, durante y después de guardar; repetir el cobro; ticket ya escrito sin ligar. En el CI o en una copia, nunca en el Kepler vivo.

| | Qué pasa hoy (leído en código, no visto en prod) | Recomendación |
|---|---|---|
| D-70.1 | Si la conexión se corta justo al guardar, la pantalla dice «No se cobró» y el ticket puede estar escrito: riesgo de cobrar dos veces | Buscar el ticket por la marca del pedido; si no se puede saber, decir «no se sabe si se cobró, vuelve a preguntar» |
| D-70.2 | Si Kepler ya tiene el ticket y la Suite no lo ligó, la cajera lee que «se liga» pero no hay botón | Botón «Ligar el ticket», que usa el mismo cobro: no escribe otro |
| D-70.3 | Dice «Listo para cobrar» y Kepler lo rechaza después de confirmar (precio que no sale a 2 decimales, importe en 0, producto sin ficha) | Avisarlo antes. Qué se cobra cuando el precio no sale exacto es regla de dinero: la dice Edgar |
| D-70.4 | Si hay otro ticket del cliente hecho a mano, manda a «Pedidos › Preventa», donde la cajera no puede ligarlo | Decidir quién liga o descarta ese ticket |

**En código 🧪 (2026-12-17, local; «sí» de Edgar de palabra, vía el dev):** D-70.1 (`resultadoDeUnFalloAlGuardar` en el
adaptador), D-70.2 (`ticket_to_link` en la vista previa y el botón «Ligar el ticket») y D-70.3 (`motivoDelRenglonSinKepler`, la
misma regla que usa el armador). **D-70.4 sigue abierta:** la ficha no trae recomendación y decide quién liga un ticket a mano.

**Respuesta de Edgar, 2026-12-18 (su mensaje, que pasó el dev: *«continua desarollados y lo de las guias de carga quiero que vuelvan al metodo viejo»*):** «sí» a D-70.1, D-70.2 y
D-70.3 como están en código. Para D-70.4 se le propuso que ligue o descarte la encargada o su auxiliar, con motivo, como en DV2:
queda **con lo propuesto y sin código**. **Sigue abierta la regla de dinero de D-70.3**, porque un «sí» no contesta qué se cobra
cuando el precio no sale exacto. Mientras no la diga, queda lo que ya hace el código: ese pedido **no se cobra desde la Suite**.
La vista previa lo avisa antes de confirmar, y la cajera corrige el precio, o lo cobra en Kepler y lo liga. El armador rechaza el
ticket completo, porque un ticket a medias es peor que ninguno.

## 19. Ficha MCP.71 — abrir la caja de la ruta y hacer su corte desde la Suite (2026-12-16) · decisiones aprobadas, en construcción

> Pedido del dev: que la caja se abra «de una vez en Suite». Relata que el PM lo quiere a la brevedad y dio el «sí». Es de palabra y anterior a
> esta ficha. **2026-12-16, después de la ficha: el dev relata el «sí» de Edgar a las 8 decisiones** (D-71.1 a D-71.8, con lo recomendado). Es de palabra: falta su comentario escrito. Cubre construir apagado; **no** cubre encender, subir ni desplegar. **Enmienda D16, D-57.6, §5 y el ADR-132**, que dejan abrir y cortar en Kepler.

```text
1. Acto:       F1 abrir la caja de la ruta · F2 hacer su corte (dos entregas)
2. Quién:      quien está de encargado en el turno abre, elige a la cajera que cobrará y entrega el fondo; la cajera cobra y cuenta
3. Cuándo:     una vez al día cada uno (en 20 de 364 días hubo dos o tres turnos)
4. Tamaño:     GRANDE — escribe en Kepler y maneja efectivo
5. Datos:      md.kdpv_folio_caja en vivo · la caja, de kepler_push_switch · la persona, de identity.user_kepler_logins
6. Heredado:   el arqueo de tienda busca el turno por la cajera (c8); el cobro exige apertura de hoy; Caja General lee los cortes
7. Decisiones: D-71.1 a D-71.8
8. Rebanadas:  F1a ver el estado · F1b abrir, con ensayo · F1c la 01 · F1d las demás, una por una · F2 el corte, con su propia medición
9. Pruebas:    doble clic, dos equipos, Kepler abriendo a la vez, la de ayer sin cortar, COMMIT sin respuesta, quien no tiene la clave
```

**No frena «Cobrar en Kepler»:** la 05, 07, 04, 02 y 08 se encienden abriendo la caja en Kepler (§16.5). **F1 va después del #805**: usa su columna `caja`.
**F1 sola quita una de las dos entradas diarias a Kepler**; la otra es el corte.

### 19.1 Lo medido en prod (2026-12-16, sólo lectura, cajas de ruta de la 01, 02, 04, 05, 07 y 08, desde el 1-oct)

| Pregunta | Resultado |
|---|---|
| ¿Qué guarda una apertura? | Un renglón. Con valor sólo `c1`–`c8`, `c13`, `c46` y `c47`; `c49` lo suben los tickets. **Las demás columnas tienen su valor por defecto en la base** (leído en el Kepler de la 01): no hay que inventarlas |
| ¿El número `c3`? | Consecutivo **por punto de venta y caja**, sin saltos en las seis. **Ningún contador lo lleva**: en 42 cajas de la red, sólo 3 coinciden con alguno, lo que da el azar. Apunta a «último + 1». En la 01 la «caja 4» también existe en `01-004` y `01-006`: se identifica por `c1` + `c2` |
| ¿Y si dos abren a la vez? | La llave primaria es (`c1`, `c2`, `c3`): la base **rechaza el número repetido**. No hay disparadores ni reglas en la tabla |
| ¿Se abre con la anterior abierta? | Desde octubre, 0 de 2,358 pares en las cajas propias. ⚠️ La réplica muestra abiertas de septiembre que ya no lo están en el Kepler de la 01: **el estado se lee en la sucursal, no en el ODS** |
| ¿Quién? | `c7` y `c8` son distintos en el 72 %: cuadra con «la encargada autoriza y asigna» (`FASE_PDV` §5) |
| ¿El fondo? | Kepler **sí tiene** dónde: `c9` es el «Monto Inicial» y el corte lo **suma al efectivo esperado**. Nadie lo llena: 0 en los 380 turnos cerrados |
| ¿Los límites? | En la 04 y la 05 casi siempre se repiten; en la 01, 02, 07 y 08 cambian cerca de la mitad de las veces o más. No se copian a ciegas |
| ¿El turno `c13`? | `01` o `02`; no depende sólo de la hora |
| ¿Corte por turno? | Uno por turno (`c11` = «Caja k-turno»); sin corte sólo los de venta en cero |
| ¿Importe del corte? | **Lo contado por forma de pago (`c25` a `c29`) menos las notas de crédito (`c30`): exacto en 363 de 363**. Las notas son `U-A-21` y `U-A-25`; ya lo había visto `[CSU.7]` |
| ¿Lo esperado? | Suma de las formas de pago de los tickets del turno (`c80`), **sin** restar las notas: tarjeta, cheque y transferencia, 363 de 363; efectivo, 357 de 363 (los otros 6, sin revisar) |

### 19.2 Decisiones

| # | Decisión | Recomendación |
|---|---|---|
| **D-71.1** | ¿Con qué usuario queda? | `c7` = encargado en turno, `c8` = la cajera que él elige (así se hace hoy, dicho por el dev, 2026-12-16), con su clave de Kepler. Una cajera por caja y turno: `c8` guarda una sola. **Nunca `SUITE`**: el arqueo perdería a la dueña del turno. Sin liga persona–clave, no abre y lo dice |
| **D-71.2** | Kepler pide la contraseña del gerente. ¿Basta con una clave de permiso de la Suite? | Sí: permiso nuevo, sólo para encargadas, aparte del de cobrar |
| **D-71.3** | ¿Dónde vive el fondo? | En la Suite. **$500 parejos en todas las sucursales** (dicho por el dev, 2026-12-16), guardados como dato; quien abre confirma la entrega. En Kepler, `c9` **se queda en 0 como hoy**: con 500 ahí, el corte esperaría $500 más |
| **D-71.4** | ¿Los límites de aviso y máximo? | Se proponen los del turno anterior y la encargada los confirma o cambia |
| **D-71.5** | ¿Segundo turno el mismo día? | Sí, si el anterior ya se cortó |
| **D-71.6** | ¿Si la de ayer sigue abierta? | No abre otra: pide el corte primero |
| **D-71.7** | ¿El corte se cuenta a ciegas? | Sí, con el conteo que ya existe en Arqueo, y los $500 aparte. La diferencia no frena, queda registrada |
| **D-71.8** | ¿Las transferencias de la ruta en el corte? | Que el ticket lleve su forma de pago real: el corte ya separa transferencia de efectivo, y Kepler deja corregirla antes de cortar. Falta ver si ese dato se conoce a la hora del corte |
| **D-71.9** | ¿Dónde se abre la caja? | **Elegido por el dev (2026-12-17): en Tienda, junto a «Cajas abiertas» (`/tienda/cajas`)**, porque abrir y cortar una caja de Kepler es un acto de caja: ahí ya se ve qué caja está abierta, el corte (F2) irá a Arqueo, al lado, y servirá para mostrador cuando llegue PDV (ley 9). En Revisión queda sólo un aviso de una línea con liga, para quien tiene la llave. Cambia la §19.4 (el panel estaba en Revisión). Implica: `/tienda/cajas` y su entrada del menú hoy piden `STORE_LIVE_VER`; deben aceptar también `PREVENTA_ABRIR_CAJA_KEPLER` sin mostrar el monitor a quien sólo abre. **Tamaño mediano (§A.5: dos papeles y cambia el acceso a una pantalla que otros usan).** «Sí» de Edgar **de palabra, vía el dev, 2026-12-17**; construido en local, apagado. Falta su firma escrita, junto con D-71.1 a D-71.8 |

### 19.3 Qué falta antes de escribir

1. **F1b:** comprobar si al abrir Kepler escribe en alguna otra tabla: comparación de antes y después en la 01, en sólo lectura, el 2026-12-17.
   Lo que el programa **valida** antes de abrir no se ve en la base; lo cubren D-71.1 a D-71.6. `PV_abre_caja.kpl` lo confirmaría, pero no está en
   `Z:\Kepler` ni en `C:\K95_Cliente`.
2. **F1b:** permiso `INSERT` en `md.kdpv_folio_caja` (hoy sólo hay lectura y `c49`), y que encargadas y cajeras tengan su clave ligada.
3. **F2:** qué columnas lleva el documento `U-D-23`, cómo se cancela un corte y el programa vigente. El importe ya está resuelto (§19.1). Se leyó una copia de
   `PV_corte_caja.kpl` de noviembre de 2025: marca los tickets con su turno (`c27`), cierra la apertura y hace una póliza, pero **no crea el `U-D-23`** que hoy
   sí nace. Es anterior al cambio del 1-oct-2026: sirve para entender la apertura y las sumas, no para copiar la escritura.

**Si falla al guardar,** se vuelve a preguntar a Kepler antes de contestar; nunca se dice «no se abrió» sin haberlo comprobado. **Caja General no se toca**;
F2 cambia documentos que lee, así que se le avisa antes.

### 19.4 Abrir la caja (F1), por capas (2026-12-16) · en código local, apagado

| Capa | Estado | Verificado contra |
|---|---|---|
| C0 | 🧪 | Migración `20261216141304_mcp71…`: libro de aperturas con RLS, fondo como dato, interruptor apagado en seis sucursales con tope 2. Sube, se repite y se deshace en un Postgres temporal. ⚠️ Va después de la de MCP.64 |
| C1–C2 | 🧪 | `presale-control/caja-ruta/`: 78 pruebas, con el rol de la app, el rol `kepler_push` y sólo los permisos de `mcp71_apertura_caja.sql`. La tabla de Kepler de la prueba lleva tipos supuestos: **contra la verdadera no se ha probado** |
| C3 | 🧪 | Panel «Caja de la ruta» en **Tienda › Cajas abiertas** (D-71.9); en Revisión, sólo un aviso con liga (`aviso-caja-ruta`). Quien sólo abre ve el panel sin el monitor, y salir a media apertura pide confirmar. Pruebas de componente: panel 12, aviso 7, Cajas abiertas 5. De navegador: 13 (`e2e/cobrar-kepler/caja-de-ruta.e2e.ts`), con `/api` simulada |
| C4 | ⬜ | Sin PR, migración, permiso en Kepler, variable ni reparto de la clave |

**Lo que frena encender**, y de quién depende:

| Qué | Dueño |
|---|---|
| El ensayo con ROLLBACK contra el Kepler vivo, con la caja cerrada (`ensayo-apertura.ts`) | Edgar |
| Comparar una apertura real en el Kepler de la 01, antes y después (lectura programada el 2026-12-17) | Dev |
| Ligar a cada encargada con su clave de Kepler y darle el permiso | Edgar |
| Declarar la llave nueva en `landing-guards.spec.ts`, que ya existía (ley 16) | Dev, con permiso |
| La firma escrita de las ocho decisiones | Edgar |

## 20. Ficha para Edgar: D-68.1 y D-60.5 (2026-12-17) · espera su firma

> Dos decisiones medianas (método §A.5), medidas hoy en prod, en sólo lectura (§13, §15 y §17). Sin código hasta su «sí».
> Van juntas porque las dos tratan de un 0, pero ⛔ **son casos opuestos**: en D-68.1 el producto **sí está** y el 0 es la
> existencia del sistema; en D-60.5 el producto **no llegó** y el 0 lo pone la cajera. Uno no se quita del pedido; el otro sí.

### 20.1 D-68.1 — a qué costo sale un producto que en Kepler está en 0

```text
1. Acto:       cobrar en Kepler un pedido revisado aunque un producto esté en 0 en el sistema
2. Quién:      la cajera de la ruta vecinal; el costo de venta lo lee Contabilidad
3. Cuándo:     al cobrar. Cuántos pedidos de preventa topan con esto: NO MEDIDO
4. Tamaño:     MEDIANO: escribe el costo en el ticket, el kárdex y la póliza; cambia pruebas que ya existen
5. Datos:      kdik.c16 (costo de última entrada), en la misma tabla que el escritor ya lee y actualiza. SIN migración
6. Heredado:   hoy se rechaza el pedido entero (ticket-kepler.armador.ts:222); la vista previa ya lo avisa antes (MCP.68 🧪)
7. Decisiones: D-68.1 y D-68.2
8. Rebanadas:  R1 existencia 0 con c16 > 0 → R2 c16 en 0, según D-68.2
9. Pruebas:    al pie
```

**Medido (prod, 7 días, 8 sucursales):** cuando la venta se hace en Kepler mismo con existencia 0 (736 salidas), Kepler usa el
**costo de última entrada**: lo hizo en 105 de los 133 casos donde ese costo y el estándar difieren; el estándar, en 17. Cuando
el de última entrada también es 0 (80 salidas), la salida queda a **costo 0**.

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-68.1** | Existencia 0 y costo de última entrada mayor que 0: ¿a qué costo? | a) última entrada (`kdik.c16`), como Kepler · b) estándar (`kdii.c77`) · c) seguir rechazando | **a)** Es lo que Kepler hace solo: la Suite traduce, no decide (ley 7) |
| **D-68.2** | Existencia 0 y última entrada también en 0 | a) costo 0, como Kepler, y el cobro lo deja dicho en su registro · b) seguir rechazando: la cajera lo cobra directo en Kepler · c) el estándar, si es mayor que 0 | **a)**, si Contabilidad no se opone. b) llega al mismo costo 0 con más clics; c) escribe algo que Kepler no hace |

**Lo que no resuelve:** si la cajera tiene la caja en la mano y Kepler dice 0, el inventario de Kepler está mal. Esta ficha
cobra igual, pero no avisa a nadie; quién se entera es otra decisión.

**Pruebas:** existencia 0 con última entrada → sale a ese costo y el kárdex queda con existencia negativa · con última entrada en 0
→ lo que diga D-68.2 · existencia negativa → sigue como hoy (MCP.40.4.2) · dos renglones del mismo producto → el segundo parte de
la existencia que dejó el primero. **Negativas:** sin ficha ni saldo del producto en `kdik` → se rechaza como hoy. Todo en el CI
o en una copia, nunca en el Kepler vivo.

**Ley 16:** cambian pruebas que ya existen, y se cambian sólo con permiso: `ticket-kepler.armador.spec.ts` «sin costo promedio
(sin existencia) no se sabe a qué costo sale» y `ticket-kepler.aviso-de-costo.it.spec.ts` (el texto del aviso).

**NO MEDIDO:** cuántos pedidos de preventa traen un producto en 0 · cuántas de las 80 salidas a costo 0 tenían un costo estándar
mayor que 0.

### 20.2 D-60.5 — cómo se reporta lo que la cajera no encontró

```text
1. Acto:       que el faltante que encuentra la cajera quede reportado igual que el del surtidor
2. Quién:      lo genera la cajera; lo lee quien consulta Monitoreo vecinal › Productos negados (MV.5)
3. Cuándo:     al terminar la revisión. Medido: 59 renglones en 30 días
4. Tamaño:     MEDIANO: cambia una cifra que ya se publica (Productos negados)
5. Datos:      review.lines (lo surtido y lo que quedó) y finished_by (quién surtió), en presale_picks. SIN migración
6. Heredado:   el pedido ya se corrige solo (presale-review.engine.ts, plan.quitar); negados sólo lee al surtidor
               (vecinal-negados.engine.ts: removed/adjusted)
7. Decisiones: D-60.5 y D-60.6
8. Rebanadas:  R1 negados cuenta lo de la cajera → R2 la diferencia surtidor contra caja
9. Pruebas:    al pie
```

**Medido (prod, 30 días):** el surtidor dejó en 0 **1,631** renglones, y ésos ya salen en negados. Aparte, de 15,723 renglones
surtidos con más de 0, la cajera dejó **43 en 0** (34 pedidos, ninguno como devolución) y **16 por debajo** de lo surtido. Esos 59 no
salen en ningún lado.

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D-60.5** | Lo surtido que la cajera deja en 0 o en menos, ¿cómo se reporta? | a) como negado (el cliente no lo recibió) · b) como diferencia de surtido (el surtidor dijo que sí y en caja no estaba) · c) las dos | **c)** Para el cliente es un negado; para almacén es una señal distinta: algo «surtido» no llegó a caja |
| **D-60.6** | Si hay diferencia de surtido, ¿quién la ve? | a) quien ya ve Productos negados · b) el responsable de almacén de la sucursal | Decide Edgar: es de personas y de permisos |

**Lo que cambia:** Productos negados sube en unos 59 renglones cada 30 días (contra 1,631 de hoy). El commit lleva la medición
antes y después (ley 16).

**Riesgo:** si la cajera puso 0 porque no lo buscó bien, contarlo como negado culpa al inventario; por eso b) lo separa.

**Pruebas:** surtido 2, caja 0 → un negado de 2 y una diferencia · surtido 2, caja 1 → negado de 1 · surtido en 0 → como hoy, sin
contarlo dos veces · la cajera rescata lo que el surtidor dejó en 0 → baja el negado, como hoy. **Negativas:** surtido 2, caja 2 →
nada · lo devuelto (`returned`) no es negado.

**NO MEDIDO:** si los 59 se concentran en ciertas personas o productos.

| Firma | Quién |
|---|---|
| D-68.1, D-68.2 (y el visto bueno de Contabilidad para el costo 0) | Edgar |
| D-60.5, D-60.6 | Edgar |
| Cambiar las dos pruebas de §20.1 (ley 16) | Edgar, por escrito |

## 21. Ficha MCP.74 — el ticket pregunta el medio de pago antes de cobrar (2026-12-17) · en código 🧪, Edgar decide en el PR

**El hueco.** El armador escribe el total entero en `c83` (efectivo) y deja `c84`–`c88` vacías
(`ticket-kepler.armador.ts`, cabecera). La pantalla «Cobrar en Kepler» no pregunta el medio. Nació así porque el
molde fueron los 754 tickets de la ruta (§5), que eran de efectivo, y la transferencia se dejó para el cobro `U-A-5`
de días después (§5, D-71.8, MCP.40.3.4). Consecuencia: un cliente que paga con tarjeta o transferencia queda en
Kepler como efectivo, y el corte (`U-D-23`) espera un efectivo que la caja no tiene.

**Lo medido en mostrador** (tickets `U-D-10`, 30 días al 2026-12-16, sólo lectura): los seis medios cuadran contra el
total en todos los tickets; se usan cuatro (`c83`, `c84`, `c85`, `c87`); `c86` y `c88`, ninguno; el 99.5 % paga con un
solo medio. Las cifras viven fuera del repo (es público). **NO MEDIDO:** cuántos pedidos de preventa se pagan con
algo que no es efectivo, y qué tarjeta es `c84` y cuál `c85` (el ODS no trae catálogo: `kdvmedios` es publicidad y
`kdrhfpag` es nómina).

```text
ACTO        La checadora dice con qué pagó el cliente antes de cobrar el ticket en Kepler
QUIÉN       Checadora/cajera que cobra la preventa · la leen la encargada del corte y Caja General
CUÁNDO      Al cobrar, antes de escribir el ticket (D3 contestada por el dev, 2026-12-17)
TAMAÑO      GRANDE — escribe dinero en Kepler; lo leen 3 papeles; cambia lo que el corte espera
HEREDADO    armador (c83 = total), MCP.68, MCP.70, MCP.71 (corte de la caja de la ruta), D-71.8, MCP.40.3.4
CAPAS       C1 el armador reparte el total en c83–c88 · C2 el cobro manda el medio · C3 selector en «Cobrar en Kepler» · C0 medir preventa
REGLAS      ley 2 (el dinero suma al centavo) · ley 7 (Kepler decide el formato: se copia el de mostrador) · ley 13 (no se cobra sin medio)
VERIFICO    C1 prueba: cada medio cae en su columna, la suma da el total, un medio desconocido frena · C2 contra Postgres real con el payload de la pantalla · C3 check:pantalla y captura
```

| # | Decisión | Recomendación |
|---|---|---|
| **D-74.1** | ¿Qué medios se ofrecen? | Los que se usan hoy en mostrador: efectivo (`c83`), tarjeta (`c84`), tarjeta (`c85`) y transferencia (`c87`) — pedido del dev: «agrégalos todos». Antes de construir, confirmar en la pantalla de cobro de Kepler cuál tarjeta es `c84` y cuál `c85` |
| **D-74.2** | ¿Se parte un pago entre dos medios? | No en la primera versión: en mostrador sólo el 0.5 % lo hace |
| **D-74.3** | ¿Hay medio por omisión? | No: la checadora elige siempre. Un «efectivo» de omisión repite el hueco de hoy |
| **D-74.4** | ¿Y lo que ya se cobró? | No se toca (ley 3): sólo los cobros nuevos |

## 22. Ficha MCP.71 F2 — el corte de la caja de la ruta desde la Suite (2026-12-18) · investigación, espera el «sí» de Edgar

> Pedido del dev (2026-12-18): *«desarrollar el cierre de la caja, investiga en kepler como funciona el cierre de caja y
> corte final para implementarlo»*. Es **F2 de §19**, la caja de la ruta (confirmado por el dev el mismo día). La caja propia de la Suite (PDV) ya
> corta a ciegas en su libro, sin Kepler (`FASE_PDV_PUNTO_DE_VENTA.md` §0.1f, AUT.2): no es esto. Sin código.

### 22.1 Cómo corta Kepler, leído en la copia de `PV_corte_caja.kpl` (noviembre de 2025)

| Paso | Qué hace | Columnas |
|---|---|---|
| 1 | Elige sucursal y caja, y busca la apertura abierta | `kdpv_folio_caja.c4` = 1 abierta, 0 cerrada; trae cajera `c8`, monto inicial `c9`, turno `c13`, retirado `c48` |
| 2 | Suma los tickets `U-D-10` del turno, por forma de pago | `kdm1.c5` = caja y `c80` = apertura. `c83` efectivo · `c84` **tarjeta de crédito** · `c85` **tarjeta de débito** · `c86` cheque · `c87` transferencia o depósito · `c88` nota de crédito |
| 3 | Arma lo esperado. Efectivo = monto inicial + efectivo de los tickets; **los retiros no se restan** | Lo real del efectivo es «retirado» (`c48`) + «lo del cajón» |
| 4 | Deja corregir el medio de un ticket **antes del corte** (F10), si no está facturado | `kdm1.c43` = N |
| 5 | La cajera captura lo real por forma de pago, y billetes, morralla y boucher | — |
| 6 | Autoriza un gerente de la sucursal con su contraseña | `kdpv_gerentes` |
| 7 | Escribe | cada ticket del turno: `kdm1.c27` = apertura · la apertura: `c4` = 0, `c10` fecha, `c11` hora, `c12` gerente, `c15–c20` esperado, `c25–c30` real, `c35–c40` = esperado − real, `c43` billetes, `c44` morralla, `c45` boucher · una póliza tipo D por el efectivo esperado. El faltante o sobrante lo deja a una póliza manual |
| 8 | Imprime el corte en hoja carta | `pv_corte_fto.kpl` |

**Lo que la copia no hace y hoy sí pasa** (desde el 1-oct): nace el `U-D-23` «Corte de Caja POS» por lo contado menos las
notas de crédito (363 de 363, §19.1), con `kdm1.c11` = «Caja ‹caja›-‹apertura›», y un cargo a CONTADO en `kdue` que después
salda un `U-A-5` (`[CSU.0]`). El programa vigente que lo crea no está en el repo ni en la caché de esta máquina.

**«Corte final».** En Kepler no hay un corte parcial y uno final: lo parcial son los **retiros**, que se acumulan en `c48`
(con aviso y máximo, §19.1 y PDV §5), y el corte es **uno por turno** y cierra la apertura.

### 22.2 Lo que sale de la lectura

1. **`c84` es crédito y `c85` es débito**: la pantalla del corte los rotula así (§22.1, paso 2). Respalda la etiqueta de
   D-74.1 en el PR #826. Falta verlo en la pantalla vigente.
2. **La Suite lee `c17`/`c27`/`c37` como «transferencia»** (`analytics.cash_cuts`, `cash-cuts-sync.service.ts`,
   `import-cash-cuts.js`), pero el corte los escribe como **tarjeta de débito**. La transferencia es `c19`/`c29`/`c39` y el
   cheque `c18`/`c28`/`c38`, que no se leen; `venta_total` = `c15+c16+c17` tampoco los suma. Lo leen `/almacen/cuadre`,
   Cortes de sucursales y la conciliación vecinal. **NO MEDIDO** cuánto cae en cada columna. No es de este frente: se avisa
   a Edgar y F2 no lo toca.

### 22.3 La ficha

```text
1. Acto:       la encargada hace el corte de la caja de la ruta desde la Suite, con el conteo ciego de la cajera, sin entrar a Kepler
2. Quién:      cajera de la ruta (cuenta a ciegas) · encargada en turno (autoriza) · Caja General (recibe el U-D-23 y lo salda) · Contabilidad (la póliza)
3. Cuándo:     una vez por turno y caja, al cierre; seis cajas de ruta (01, 02, 04, 05, 07, 08)
4. Tamaño:     GRANDE — escribe en Kepler (apertura, tickets, U-D-23 con su cargo, póliza), maneja efectivo, cuatro papeles
5. Datos:      md.kdpv_folio_caja en vivo · tickets U-D-10 del turno (c80) · notas U-A-21 y U-A-25 · conteo ciego del Arqueo · fondo de la Suite (D-71.3)
6. Heredado:   F1 (abrir, local y apagado) · Arqueo de tienda (conteo de la ruta) · analytics.cash_cuts y Cortes de sucursales leen el corte · Caja General lee el U-D-23 (no se toca: se le avisa) · MCP.74 (el medio de cada ticket hace cuadrar lo esperado por forma)
7. Decisiones: D-71.10 a D-71.15
8. Rebanadas:  F2a medir · F2b ver el corte sin escribir · F2c ensayo con ROLLBACK · F2d la 01 · F2e las demás, una por una
9. Pruebas:    doble clic, dos equipos, Kepler cortando a la vez, apertura ya cerrada en Kepler, ticket sin forma de pago, nota de crédito, COMMIT sin respuesta, cancelar un corte
```

| # | Decisión | Recomendación |
|---|---|---|
| **D-71.10** | ¿Qué escribe la Suite en Kepler? | Lo mismo que el programa vigente, campo por campo, sacado de un antes y después de un corte real. Hasta tenerlo, no se escribe: un `U-D-23` incompleto rompe lo que lee Caja General |
| **D-71.11** | ¿Lo «real» (`c25–c30`) es el conteo ciego de la cajera? | Sí. Hoy el contado es igual al esperado al centavo en la mayoría de los cortes (§19.1, PDV §4): no es un conteo. Consecuencia: el `U-D-23` sale por lo que de verdad se contó, y Caja General debe saberlo antes |
| **D-71.12** | ¿Y el faltante o sobrante? | La Suite lo deja registrado (ya lo hace el Arqueo) y no escribe póliza de diferencia: sigue manual, como pide Kepler, hasta que Contabilidad diga otra cosa |
| **D-71.13** | ¿Quién autoriza? | Una llave nueva sólo para encargadas, aparte de la de abrir (ley 8: una llave por acto). Reemplaza la contraseña del gerente |
| **D-71.14** | ¿Se corrige el medio de un ticket antes de cortar (el F10 de Kepler)? | No en la primera versión: con MCP.74 se elige al cobrar. Si sale mal, se corrige en Kepler antes de cortar, y se mide cuántas veces pasa |
| **D-71.15** | ¿Se imprime el corte? | Sí, en el ticket de 80 mm del Arqueo, no en hoja carta |

### 22.4 Qué falta medir antes de escribir (F2a)

1. Con una consulta de sólo lectura (lista, fuera del repo): qué columnas llena hoy el `U-D-23`, cuántos se cancelan, si el
   corte marca los tickets en `c27`, qué columnas de la apertura llena y si los retiros dejan documento.
2. El antes y después de un corte real en el Kepler de la 01, como el de la apertura (§19.3).
3. La pantalla vigente: abrir «Corte de Caja» en el cliente de Kepler deja su página en la caché, como pasó con `pv_tk.kpl`.
4. La póliza no se ve en el ODS (`kdc2*` no se copia, `replicate-ods-live.js`): se mira en Kepler o en ContPAQi.

## 24. Ficha MCP.89 — el cliente con dos registros: la cajera elige a cuál se carga (2026-12-29) · en PR 🧪

```text
ACTO        Elegir a qué registro de Kepler se carga el pedido de un cliente dado de alta dos veces en la sucursal
QUIÉN       La cajera, en Revisión de pedidos › Cobrar en Kepler
PEDIDO      «que la cajera decida a qué registro se lo cargará» (el dev, 2026-12-28)
TAMAÑO      Mediano: maneja dinero y cambia con qué clave se cobra. Autorizado por Edgar (2026-12-29, por medio del dev)
REGLA       Mismo nombre (sin acentos, espacios ni signos), otra clave, misma sucursal → se ofrecen los activos. Nace sin elegir
            y sin elegir no se cobra; el servidor rechaza una clave que no sea de esa lista. Con un solo registro nada cambia
DOBLE COBRO En los otros registros sólo frena un ticket a mano por el mismo total (±$1): dos tiendas pueden llamarse igual.
            Se mira en la vista previa y otra vez bajo el candado del escritor
LIGAR       La mesa ofrece también los tickets del otro registro con algún producto en común, diciendo su clave
SIN CLAVE   El pedido sin clave en la sucursal sigue sin poder cobrarse, como hoy
DEVOLUCIÓN  La nota de crédito se reconoce por la clave del ticket ligado, no sólo por la del pedido
```

**NO MEDIDO:** contra el Kepler vivo, y cuánto tarda en prod leer la última compra (se corta a los 3 s y se sigue sin ella).
**Relación con MCP.58 (§13):** cumple D-58.2, D-58.3 y D-58.4. **Cambia D-58.1:** ahí una persona confirma antes los repetidos; aquí se
ofrecen por nombre igual y decide la cajera con clave, RFC, domicilio, teléfono y última compra a la vista. Falta de MCP.58 que el
vendedor vea un solo cliente.
**No cubre:** dos registros con nombre distinto (aunque compartan RFC); el conteo «posibles» de la lista y el aviso al cancelar siguen mirando sólo la clave del pedido; y no junta los registros
en Kepler.

## Bitácora

- **2026-12-05** — Pedido de Francisco y medición C0 en el ODS (sólo lectura): §1, §2 y §3. D1–D4 respondidas por
  Francisco el mismo día. ADR-132 propuesto.
- **2026-12-05 (tarde)** — Pregunta de Francisco: *«habilitar caja y el corte, ¿lo sigue haciendo Kepler o lo traemos a la
  Suite?»*. Medido: §2.1 (apertura y corte de la caja 4, el depósito contra el corte) y §2.2 (las facturas de la ruta
  nunca se saldan). **Se corrige** lo que se había escrito: la factura no es lo que la ruta cobra; saca al ticket de la
  global, y el cobro va contra el corte. D1 sigue en pie con otra razón. D16 y D17 planteadas con recomendación, y
  respondidas por Francisco el mismo día: caja y corte siguen en Kepler; la Suite controla el dinero de la ruta.
- **2026-12-05 (noche)** — Francisco: *«ya hablé con Edgar para avanzar todo y pruebas para que él sólo haga la última
  configuración de escritura en Kepler»*. Fase a 🔨; ADR-132 aprobado para construir y probar.
- **2026-12-05 (21:32–21:43)** — Prueba en vivo con Francisco en la caja 4 (§3.1b): apertura, ticket, factura no fiscal
  y corte, medidos en el ODS paso por paso. Agrega al escritor dos escrituras que el plan no tenía: el renglón de
  cartera del ticket (`kdue`) y la venta acumulada de la apertura (`kdpv_folio_caja.c49`).
- **2026-12-05 (noche)** — C1.1: el armador del ticket, con las reglas de `kdij` y `kdue` medidas sobre los 755
  tickets, el precio a dos decimales y la lectura del renglón del pedido. 32/32 contra cinco tickets reales.
- **2026-12-05 (noche)** — C1.2–C1.4: la factura del mismo día (reusa el plan de CSU, mudado a platform-core con la
  contabilidad de Kepler), la cuenta de ventas por cliente y la compuerta. Al mudar se encontraron tres ensayos que
  habrían salido sin las funciones contables sin avisar; quedaron arreglados y comprobados.
- **2026-12-05 (noche)** — C2.1: el escritor del ticket. Ensayo local contra la prueba en vivo: escribe lo mismo que Kepler en
  todas las tablas (33/33). En el camino: `kepler-filas` y la factura escrita se mudan a platform-core (CSU las usa y su
  ensayo sigue «Todo igual»); el ensayo `csu39` estaba roto por el PR #717 y se arregló en ese mismo PR; la lista de
  precios de la ficha es `c90`/`c91`/`c92` según la presentación (280 de 290).
- **2026-12-05 (noche)** — C2.2: el endpoint. Vista previa (GET) y cobro (POST) con la compuerta leída de la base, la liga
  con origen `suite` y la recuperación por la marca; 6/6 contra Postgres real con la migración aplicada. La clave nace sin
  repartir: la reparte Edgar junto con el encendido. Queda para C3 la captura del peso real del granel (hoy se rechaza).
- **2026-12-05 (noche)** — C2.3: el ensayo en `md` con ROLLBACK y los permisos. Se probó en local con un `kepler_push` que sólo
  tiene los permisos del archivo: el paquete de `md` sale limpio sin dejar nada, las cuatro negativas salen en rojo y la
  escritura de verdad con ese rol deja lo mismo que Kepler (41/41). Falta correrlo en `md`: es lo único que ve las llaves,
  disparadores y permisos del Kepler real.
- **2026-12-06 (madrugada)** — MCP.40.2.4, antes de enviar el PR de C2: una revisión independiente del diff encontró que el
  tope del día se contaba fuera de la escritura (dos clics de pedidos distintos lo pasaban) y que admin/superadmin entraban
  sin la clave. El tope se cuenta ahora en Kepler bajo el candado de la apertura, el controlador va sin god-mode y la liga que
  falla después de escribir dice su folio. Prueba local 44/44 y cada arreglo con su mutante en rojo. Quedan declarados R10 (la
  póliza `MAX+1`, heredada de CSU.39) y R11 (el orden de candados contra el programa de Kepler, sin medir).
- **2026-12-06 (madrugada)** — Edgar autorizó aplicar los permisos en el Kepler de la 01 y correr el ensayo desde `md`.
  Antes de aplicarlos faltaban 11 de 31 y el ensayo se detenía sin tocar nada. Con ellos: VERDE (`fallas: []`, código 0), de madrugada con `{"apertura":"ultima"}` contra la apertura 143 (cerrada). Armó y deshizo el ticket `01UD1004-0004013`, la factura `UD1201-0003462` y la póliza 4742 en `kdc22612`, $21.64 con impuestos. Control: 0 tickets con la marca y los dos contadores iguales antes y después (4013 / 3462). Ningún choque con las llaves únicas del `md` real (revisadas: `kdm1` 3, `kdm2` 1, `kdij` 1, `kdue` 6, `kdc22612` 1), sin disparadores ni reglas, y los 19 permisos que el escritor pide en `true`. **NO ejercido:** el candado «caja abierta hoy» (el ensayo lo declara en `avisos`): falta una corrida de día con la caja 4 abierta.
  Edgar pidió arrancar C3 (el botón).
- **2026-12-06** — C3 arrancado por Claude a pedido de Edgar. Los doce pasos en §6b; el panel «Cobrar en Kepler» en
  Revisión (MCP.40.3.1 y 3.3) en código y probado, sin validación visual. Lo medido cambia el orden: el granel (uno de
  cada tres pedidos) va antes de quitar el tope.
- **2026-12-06 (tarde)** — MCP.40.3.1b: el peso real del granel, a pedido de Edgar. El precio por kg es el del pedido (D3);
  el control es el ticket `0004003` de Kepler (20.86 kg, $1,221.77). Queda D18 para Edgar. El caso de integración contra
  Postgres no se pudo correr en local (sin base): lo corre el CI.
- **2026-12-11** — Canario en la 01 (MCP.40.4.1), autorizado por Edgar ese día. La cajera vecinal cobró en Kepler, desde
  Revisión, el pedido PD-2026-03546: ticket `01UD1004-0004206` y factura no fiscal `UD1201-0003801`, ligados con origen
  `suite`. La venta de la apertura subió exactamente el importe del pedido y el cliente no tiene otro documento ese día.
  No medido: `kdij`/`kdik`, la póliza, el ticket impreso y el corte.
- **2026-12-11** — **La entrega se atascó.** Con el pedido ya cargado en su guía (GDC-2026-00011, impresa), la repartidora
  lo marcó «Entregado» en Pendientes (`POST commercial/orders/:id/fulfill`): pasó a `fulfilled`, dejó salidas en
  `commercial.stock_movements` y no emitió CFDI. Después, «Confirmar entrega» en la guía rebotó tres veces con «está
  fulfilled: no lo entregues, regrésalo a caja»; la guía sólo se podía liquidar registrándolo como no entregado.
  Reproducido en local con la misma frase.
  Causa: dos piezas para el mismo acto (ley 9); MCP.6 deja el pedido de la guía en `confirmed` y `fulfill` no lo sabía.
  Arreglo MCP.40.4.3, probado en local con Playwright: el pedido atascado se entrega en la guía y la guía se liquida;
  «Marcar entregado» de un pedido cargado o ya entregado en una guía rebota con el folio de la guía. La revisión
  independiente del diff encontró que `fulfill` frenaba antes de tomar el candado del pedido (una carga simultánea se
  colaba): corregido, con su prueba y su mutante en rojo. Medido en prod, sólo lectura: el único pedido `fulfilled`
  que sigue cargado es el del canario, ya ligado, y su cliente no tiene datos fiscales completos, así que el reintento
  de factura (FE.13) no lo toma. Quedan MCP.40.4.4 (Pendientes) y MCP.40.4.5 (las salidas de existencia del canario).
- **2026-12-12** — MCP.40.4.3 ✅. El arreglo (#747) llegó a prod el 2026-12-11. Al día siguiente la repartidora registró en
  «Llevar» la entrega de PD-2026-03546 al primer intento, sin errores: documento `01UD1004-0004206`, efectivo, resultado
  completo. La caja liquidó la guía GDC-2026-00011 en LQP-2026-00006: lo declarado igual a los documentos de Kepler, sin
  diferencia sin explicar, y una diferencia de centavos en el conteo con su nota. Medido en sólo lectura: el pedido quedó
  sin CFDI, con un solo ticket y la liga intacta, y ya no hay pedidos `fulfilled` cargados en una guía. Es la primera
  vuelta completa de un pedido cobrado por la Suite: cobro en Kepler, guía, entrega y liquidación.
- **2026-12-12** — MCP.40.4.1: la factura no fiscal y el corte del canario, medidos en el ODS (sólo lectura). La factura
  `UD1201-0003801` apunta a su ticket (`c36`–`c39`) y sus 7 renglones a los del ticket (`c19`–`c23`, con `c24` =
  `c31`); el ticket quedó con `c42` = 0, `c43` = `F` y `kdm2.c24` = 0 en sus 7 renglones, igual que una conversión
  hecha a mano. Ningún otro documento lo apunta; la global del día, capturada después, no lo tomó (tampoco toma ningún
  ticket de la caja 4, porque todos se facturan: lo que lo protege es `c24` = 0); la póliza de diario cuadra, con la
  cuenta de ventas de la ruta. Contra las 30 conversiones a mano del mismo día en la misma caja, la factura de la Suite no
  cambia ninguna columna que ellas no cambien, y difiere en tres, las tres esperadas: `c24` vacía (a propósito: la marca
  se queda en el ticket), `c69` igual a la del ticket (se escriben juntos) y el total igual al del ticket (a mano, Kepler
  recalcula los impuestos y mueve centavos). El corte de la apertura 148 es `UD2301-0000375`: no cuadraba con la suma de
  sus tickets por una nota de crédito `U-A-25` de la misma tarde, sobre otro ticket («cobro de producto equivocado»), que
  el corte resta; restándola, cuadra al centavo. La regla «corte = tickets − notas de crédito de la apertura» sale de este
  solo caso. Testigos de sólo lectura fuera del repo.
- **2026-12-13** — MCP.40.4.4 en código. Medido en prod, sólo lectura: de los pedidos confirmados, 19 ya se entregaron
  en una guía (14 en guías liquidadas y 5 en una impresa) y seguían en «Listos para entregar», porque la entrega en la
  guía no cambia el estado del pedido (MCP.6); otros 32 siguen cargados en guías abiertas desde septiembre–noviembre. En
  30 días el vendedor de ruta tocó «Marcar entregado» 19 veces y rebotaron 15 (el 28-nov, 9 de 12; el 5-dic, 6 de 6).
  La lista de pedidos acepta `pending_delivery`: deja fuera lo entregado en una guía no cancelada y dice la guía de lo
  cargado; la regla (`ESTADOS_EN_GUIA`) es la misma del freno de `fulfill`. La app pone lo de una guía en «Van en una
  guía», sin botones, con el folio y quién la reparte; a quien la reparte, ya impresa, la manda a «Llevar pedidos». Los
  32 de guías abiertas viejas salen ahora como «por imprimir»: es lo cierto, y sacarlos de su guía o cancelarla no es de
  esta pantalla. La auditoría de diseño (agente con ojos nuevos, nivel código) encontró y se arregló: el texto no decía
  quién registra la entrega y mandaba a «Llevar pedidos» a quien ahí no lo encuentra; un 409 no releía la lista; la
  etiqueta de origen sobraba en la guía. Lo que ya estaba queda declarado: la lista va de lo más nuevo a lo más viejo con
  tope de 200 (una bandeja pone arriba lo más urgente) y no muestra la fecha de entrega; el mensaje del servidor se pinta
  tal cual (regla 20); botones de menos de 44 px en táctil; la cantidad sin unidad y los montos sin decir si llevan IVA;
  la cantidad en color de marca no llega al contraste en claro; el error pinta su ícono en verde; siete tamaños de letra
  fuera de la escala; «Corregir» no tiene candado propio de guía (no se verificó si el freno de surtido lo cubre siempre);
  y es la tercera definición de «entregado en guía» (la de Pagos no excluye las guías canceladas). Y una que pide decisión:
  MCP.40.4.6. Testigos de sólo lectura fuera del repo.
- **2026-12-13** — MCP.40.4.7 en código. La regla (Francisco): el repartidor lleva los pedidos de todos los vendedores
  de su sucursal; el del CEDIS, que da servicio a todas, elige primero la sucursal; el vendedor que reparte, sólo los
  suyos. Medido en prod, sólo lectura: sólo el rol de repartidor trae la llave de repartir (el vendedor de ruta no, y por
  eso ya ve sólo lo suyo), y su alcance es «todas»: por el código, quien reparte en Padre Hidalgo ve en una sola lista los
  pedidos de las nueve sucursales (no se vio en su pantalla). La pieza ya existía en Cotizaciones (COT.19) y en el
  verificador. «Llevar pedidos» lee las sucursales del alcance (`GET users/me/scope`); con una no pregunta y la nombra;
  con varias propone la que eligió la vez pasada (se recuerda en el teléfono) o la de su ficha (`GET users/me/context`),
  las dos sólo si están en su alcance, y si no, pide elegir y no muestra pedidos de ninguna. Cada llamada manda
  `warehouse_codes`, que el servidor ya cruzaba con el alcance del repartidor; al god se le ignoraba (el selector habría
  dicho una sucursal y la lista habría traído todas) y ahora se le respeta. Al cambiar de sucursal no se ve la lista
  anterior ni queda lo elegido de la otra; «Mis guías de hoy» no se recorta. De paso, la guía, la recolección y las partes
  de pedidos agrupados nombran la sucursal en vez de su número. Pruebas: 5 del servidor y 13 de la pantalla; 13 mutantes,
  los 13 en rojo. Lo que sigue es de Edgar: el alcance del rol (MCP.40.4.8). Mientras siga en «todas», quien reparte en
  Padre Hidalgo ve el selector, con su sucursal ya propuesta. Revisión visual en local con la API simulada (15
  escenas: celular, Fold y escritorio, claro y oscuro): las opciones de la lista medían 29 px con el dedo y se subieron a
  44; el texto del selector se centró. Testigos de sólo lectura fuera del repo.
- **2026-12-14** — Pedido del dev (dice que con el «sí» del PM): cobrar solo en Kepler al dar «revisado» e imprimir juntos ticket, etiqueta y guía del vendedor. Revisado lo que existe: el cobro es un botón en canario (D2), TK.UI.1 y TK.UI.2 siguen abiertos y la guía hoy nace de la pesca, después de cobrar. Se hizo lo chico (MCP.51, la etiqueta sale sola); lo demás va como ficha grande en §9, D-52.1 a D-52.6, para el PM.
- **2026-12-14 (tarde)** — **TK.UI.1 🧪, el ticket doble** (el dev: *«arregla primero el ticket doble»*; R1 de la ficha §9). «Cobrar en Kepler» ya no escribe un segundo ticket a un pedido cobrado a mano: el adaptador le pregunta a Kepler en vivo por los tickets vivos del cliente en la caja de la ruta desde la captura del pedido, sin la marca `PD-` (`ticketsAMano`); el servicio descarta los ya ligados a otro pedido vivo y la compuerta dice cuál es, con su día y su total, y que se ligue en Pedidos › Preventa. La escritura lo vuelve a buscar bajo el candado de la apertura, para el ticket que entra mientras tanto. Sólo agrega un rechazo: nada nuevo se escribe. Pruebas: compuerta 3 (pura, corre en el CI) y de integración 6 contra Postgres local (el servicio con el escritor simulado; la consulta contra `md.kdm1` local con siete tickets de ejemplo; la escritura del adaptador real rechaza antes de escribir), 9/9; cuatro mutantes en rojo; `presale-control` sin base 174/174; `tsc` de libs/commercial 99 errores ajenos, 0 en estos archivos. NO MEDIDO: contra el Kepler de la 01 (ni lectura: lo decide el PM); la rama de la prueba que crea `md.kdm1` cuando la base no la tiene (la del CI). ⚠️ La prueba de integración que ya existía (`ticket-kepler.service.it.spec.ts`) compara exacto lo que recibe el escritor y ahora le llega `aMano`: espera la autorización del dev para cambiar esa línea (ley 16).
- **2026-12-14 (noche)** — Pedido del dev: la guía debe valer desde que el vendedor carga, no desde que se imprime. Leído el flujo de hoy (pesca en `/llevar`, se pescan pedidos sin revisar ni cobrar, la cajera actualiza a mano, la impresión congela). Ficha **MCP.53 «Tu carga»** en §10, mediana, reemplaza R4/D-52.5; D-53.1 a D-53.5 para el PM y Gerencia de la 01. Sin código. NO MEDIDO: guías por día y espera entre revisado e impresión.
- **2026-12-14 (noche)** — **Simulación por papeles de la preventa** (el dev: *«10 simulaciones donde juegues cada rol»*): `preventa.simulacion.it.spec.ts`, 10 escenarios encadenados con los servicios reales como `app_runtime`, en una transacción que se revierte: vendedora → surtidor → cajera que revisa → cobro en Kepler (escritor simulado) → pesca → cajera de guías → entrega → cajera que liquida. Local: **10/10**; 5 mutaciones del servicio de guías la ponen roja (liquidar la propia vuelta, entregar sin imprimir, reimprimir que recongela, imprimir un cancelado, quitar tras imprimir). **Sin fallas del producto.** Hallazgo de diseño, no de código: hoy se pescan e imprimen pedidos sin surtir, revisar ni cobrar (escenario 5) — lo resuelve MCP.53. NO MEDIDO: el job del CI y el escritor real de Kepler.
- **2026-12-14 (noche)** — Pedido de Dirección vía el dev: área de espera en niveles (piso para lo que lleva caja, repisa para lo de bolsa) y revisión pieza por pieza en renglones de 10 o menos paquetes o piezas; alcance, la preventa de ruta vecinal y su revisión. Leído: la revisión pide `identified_by` + `counted` tecleado (MCP.42); las posiciones de espera de GP.14 son sólo locales, de Telemarketing y sin nivel. Ficha **MCP.54** en §11, mediana, D-54.1 a D-54.5. Sin código. NO MEDIDO: renglones de 10 o menos, pedidos con caja por día, espacio en el andén.
- **2026-12-14 (noche)** — **MCP.54 🧪 en local** (el dev: *«Edgar ya me dio el sí y que terminemos todo ahora»*; D-54.1 a D-54.5 con la recomendación). C0: migración `20261214224033_mcp54_revision_pieza_por_pieza_y_lugar.js` (columnas `staging_*` en `presale_picks`, `ck_wh_bins_espera` admite nivel 1–3, la pregunta de la definición con sugerido 10). C1: `modoDeConteo` / `lugarDelPedido` / `elegirLugar` en contracts; `planearRevision` exige escaneos = contado sólo si el producto tiene código. C2: `finish` asigna lugar en savepoint; `GET/POST /presale-review/places` (`PREVENTA_GUIAS_GESTIONAR` / `ALMACEN_UBICACIONES_GESTIONAR`). C3: Revisión cuenta pieza por pieza (cada escaneo suma; teclear sólo admite 0), aviso «déjalo en N2 · E05 · repisa» hasta el siguiente cierre, y el lugar en la etiqueta. Pruebas: integración contra Postgres local como `app_runtime` 5/5; unitarias de contracts/engine; view 111/111 (6 archivos, 8 casos nuevos; uno atrapó que al completar con escaneos salía «completo» en vez de «bien»); `check:pantalla almacen` 0 nuevas. Mutantes en rojo (sin exigir escaneos, desempate de nivel al revés, todo a repisa, el «completo»). NO MEDIDO: CI; migración en prod; Edgar contestando la definición en /admin/definiciones (sin ella todo sigue en una pasada); dar de alta las posiciones de espera por nivel; reparto de `ALMACEN_UBICACIONES_GESTIONAR`; validación visual con la cuenta de la cajera. Límites: un escaneo de más sobre un renglón ya completo dice «ya lo revisaste» (no suma el sobrante); un código de caja escaneado en un renglón de paquetes cuenta 1; la familia «espera» la comparte Telemarketing (GP.14). No hecho: el lugar en la app del vendedor (MCP.53 «Tu carga» sigue en ficha).
- **2026-12-14 (noche)** — **MCP.54 · panel «Lugares de espera»** (el dev: *«haz el panel para dar de alta las posiciones»*). Al pie de Revisión y cerrado (lo primero son los pedidos): N1 piso, N2 y N3 repisa, siempre los tres, con cuántos lugares, cuántos pedidos esperan y sus códigos; sin lugares lo dice y, sin permiso, manda a Gerencia. Dar de alta (1 a 20, nivel elegido) sólo con `ALMACEN_UBICACIONES_GESTIONAR` y con un segundo toque que confirma (ley 13); un error de carga se dice con «Reintentar», no como «sin lugares». Lo puro en `lugares-espera.ts`. Pruebas: `almacen-revision-preventa.lugares.spec.ts` 9/9 (incluye el lugar en el aviso y en la etiqueta al cerrar); Revisión completa 120/120; 2 mutantes en rojo (sin confirmar, error pintado como vacío); `check:pantalla almacen` 0 nuevas. NO MEDIDO: validación visual con la cuenta de Gerencia y de la cajera; el reparto del permiso en prod. No hecho: quitar o desactivar un lugar desde la pantalla.
- **2026-12-15** — **MCP.55 🧪 «Quitar del pedido» en Revisión** (el dev, con el «sí» de Edgar según el dev; pidió los tres papeles). Surtidor y vendedor (antes del surtido) ya quitaban con motivo; la caja no. Ahora un producto contado se quita: no se cobra, se devuelve lo contado y lleva su porqué (por omisión «Lo pidió quitar el vendedor o el cliente»); «No quitar» lo deshace. Servidor `remove` en el cierre (`conteoQuitado`), pantalla y pruebas: integración 2/2, pantalla 4/4, almacén 1,521/1,521, 2 mutantes en rojo. Queda para decidir: el vendedor después de empezado el surtido (hoy bloqueado por `POLITICA_CORREGIR`, con su cifra).
- **2026-12-15** — **MCP.56 🧪 El vendedor pide quitar y la caja lo aplica** (el dev, «opción A»). Con el surtido empezado el vendedor ya no corrige, pero ahora PIDE quitar un producto con su motivo (Mis pedidos › «Pedir quitar un producto»); queda en el renglón (`commercial.order_lines`, 4 columnas nuevas) y en la historia, y la cajera lo ve en Revisión y lo quita con «Quitar del pedido» (MCP.55), con lo dicho por el vendedor como nota. Pruebas: integración 5/5, reglas 8/8, caja 3/3, vendedor 6/6, 4 mutantes en rojo. Antes de soltar: aplicar la migración `20261215003847`.
- **2026-12-15** — **Revisión, probando con la cajera de prueba en local** (el dev). (1) `[MCP.40.3.1]` Quien tiene la clave de cobrar en Kepler, al terminar la revisión **se queda en el pedido revisado**, donde está «Cobrar en Kepler», con «Seguir con el siguiente · <folio>» o «Volver a la lista»; antes saltaba al siguiente y el botón no se veía nunca («cuando termino de revisar un solo pedido no me sale el botón»). El botón dice «Terminar la revisión y cobrar». Sin la clave (hoy, todo prod) el flujo no cambia. (2) `[MCP.55]` `[MCP.54]` «Quitar del pedido» y «Ya lo acomodé» medían todo el ancho y aplastaban el nombre a una palabra por renglón: ahora miden su texto y en el teléfono bajan a su propio renglón. Pruebas: `almacen-revision-preventa.cobrar-al-terminar.spec.ts` 3/3 (con la clave se queda; con otro pendiente se sigue; sin la clave, el flujo de siempre), mutante en rojo (2 de 3); la pantalla 74/74; `check:pantalla almacen` 0 nuevas. Miré: las filas con el CSS real de la pantalla en una página de prueba a 1000 y 390 px, y el flujo en la pantalla viva local en la captura del dev (se quedó en el pedido revisado con «Cobrar en Kepler»). Quedan para la firma de Edgar, con maqueta: granel pesado una sola vez en la Revisión (D10/D18), venta sin cliente registrado, ticket impreso de 80 mm (cabe en la ficha MCP.52 de §9), y la liquidación de rutas con el conteo y los medios de pago de `/tienda/arqueo`.
- **2026-12-15** — **«Cobrar en Kepler» en uso real en Padre Hidalgo: dos frenos que no dejaban cobrar** (el dev, con capturas de prod; corrige el renglón de arriba: en prod ya hay quien tiene la clave). (1) `[TK.UI.1]` Los tickets a mano se buscaban desde la captura del pedido y las ventas viejas del cliente frenaban el cobro: ahora desde el día de la revisión (PR #788, mergeado). (2) `[MCP.40.2.2]` «1 renglón(es) sin clave de producto» no decía cuál: el motivo ahora nombra el producto y qué hacer, y la Revisión lo avisa ANTES de terminar (en el renglón y junto al botón), cuando todavía se puede «Quitar del pedido». Sólo a quien puede cobrar. Pruebas: `almacen-revision-preventa.sin-clave-kepler.spec.ts` 2/2 y mutante en rojo; caso nuevo en `ticket-kepler.ticket-a-mano.it.spec.ts`. NO MEDIDO: la pantalla viva con el aviso, y cuál fue el producto en prod (sin acceso a la base). Pendiente de Edgar: que el vendedor no pueda pedir un producto sin clave.
- **2026-12-15** — **`[MCP.10.2]` 🧪 La Revisión ya no pierde el avance** (el dev: *«cuando actualizo se me borra todo el trabajo»*). El avance se guardaba en el navegador, pero la sesión vencida (401) vaciaba `localStorage` con él: es el defecto de COT.50 en otra pantalla. Ahora se conserva cuando la persona no cerró la sesión, y también se guardan los motivos elegidos y la cantidad a medio escribir. Lo guardado dice de quién es: no se le presenta a otra cajera. Pruebas: `almacen-revision-preventa.avance-guardado.spec.ts` 4/4, 3 en rojo sin el arreglo. NO MEDIDO: la pantalla viva. Límites: sin señal la pantalla no abre el pedido hasta que vuelve (lo contado sigue guardado), y si el pedido cambia de renglones se empieza de nuevo.
- **2026-12-15** — **MCP.56, el aviso llega al surtidor** (el dev: *«es tarea del surtidor, no de la cajera»*), en local: Surtir trae `removal_request` en el renglón, lo enseña en ámbar y lo quita con un toque (motivo que ya existía); si lo piden con el pedido abierto, llega solo en 30 s sin borrar lo marcado. La caja lo conserva sólo como red, para lo pedido cuando el surtidor ya terminó. Pruebas nuevas: pantalla 3, base local como `app_runtime` 2; surtir 194/194; `check:pantalla` almacén 0 nuevas. Sin migración nueva. Miré en local a 390 px, con datos de prueba y hasta antes de «Terminé de surtir»; NO MEDIDO: celular real y prod. El texto del vendedor dice quién lo quita: el surtidor, o la caja si ya terminó; se cambiaron 2 líneas de su prueba con permiso del dev (ley 16). Si el vendedor se arrepiente cuando ya se quitó, al surtidor le avisa que lo surta. Falta: lo quitado aún le sale a la caja como «FALTÓ» (MCP.60), y quien surte la ruta completa de un jalón (surtir-ruta) todavía no ve el aviso: ahí lo sigue aplicando la caja.
- **2026-12-15** — **MCP.62 🧪 en local: el comprobante de liquidación también sale en el rollo de 80 mm** (el dev). Al liquidar y al reimprimir; «En carta» sólo al reimprimir. Las cuentas salen de la misma función que la carta (`bloquesDe`), y la carta quedó idéntica, carácter por carácter, a la de antes. Pruebas nuevas: 4 de formato (toda cifra de la carta está en el ticket) y 1 de pantalla. Miré el PDF con pendientes, diferencia y dos sucursales, y la reimpresión en ambos papeles con la API local. NO MEDIDO: impresora real.
- **2026-12-15** — **MCP.61 🧪 en local: la guía sale en el rollo de 80 mm** (el dev: *«el formato de guía también es en tamaño de ticket»*). «Imprimir guía» pide `paper=ticket`; «En carta» queda al lado para las sucursales sin impresora de tickets; sin el parámetro el servidor sigue dando carta. Una sola página del alto del contenido. Mismos datos congelados, texto legal y firmas. Pruebas nuevas: 4 de formato, 2 de pantalla; las de la guía y la simulación, sin cambios y en verde. Miré el PDF con 2 pedidos y la reimpresión en ambos papeles con la API local. NO MEDIDO: impresora real y su corte. El comprobante de liquidación: MCP.62.
- **2026-12-15** — **MCP.59**: regla del dev agregada a §14: imprimir cierra la tanda; lo siguiente va en guía nueva.
- **2026-12-16** — **Registro de cajas de ruta** en §16.1: Zamora Centro, la 2; Morelia Madero, la 4. Medido en la copia local hasta el 9-oct; falta confirmarlo en prod.
- **2026-12-16** — **Ficha MCP.64** en §16: cobrar en Kepler en todas las sucursales con permiso (pedido del dev). Grande: espera a Edgar. La clave repartida en Zamora Centro no basta: la sucursal y la caja están fijas en el código.
- **2026-12-15** — **Diez simulaciones de la revisión con la cuenta de cajera** (local, pantalla viva y API, 9 pedidos de prueba): permisos, lista, completo, faltantes, grande, quitar, sobrante, seis cierres mal hechos (400 y el pedido intacto), tres cierres a la vez (un 201 y dos 409) y pedidos que no le tocan (404). **Encontró MCP.63**: lo que no vino y era lo último por revisar no se podía marcar en 0. Corregido con «No vino nada» (Alt+N), que abre la casilla; el 0 se sigue escribiendo. NO MEDIDO: lector e impresora reales, cobro en Kepler, prod.
- **2026-12-15** — **Ficha MCP.59** en §14: la guía la genera la cajera cuando el vendedor termina sus tickets (pedido del dev); reemplaza MCP.53. Mediana, sin migración: espera a Edgar.
- **2026-12-15** — **Ficha MCP.58** en §13: cliente con doble registro (regla del dev). Grande: espera a Edgar. No corrige el rechazo de las dos cuentas (ése es D-57.1); usa las ligas que salgan de ALC.10.4 en vez de abrir otra lista.
- **2026-12-15** — **MCP.57, lo chico de la rebanada B, en local** (commit local, sin PR): teclado en Revisión (cada botón dice su tecla), botones «Guías de carga» y «Tickets», la pantalla usa el ancho de la PC (dos columnas al revisar) y reimprimir el ticket, también escaneando el QR de un pedido de otro día (GET `warehouse/presale-review/ticket/:code`, sólo lee). 110 pruebas de pantalla en verde; el servicio nuevo corrió contra la base local con `app_runtime`. Miré las capturas con `/api` simulado. NO MEDIDO: impresora real, API local y prod. «Tickets» y «Reimprimir» no se ven hasta repartir `COMMERCIAL_TICKETS_VER`.
- **2026-12-15** — **Ficha MCP.57** en §12 (el dev: *«que todo se haga con la interfaz de Suite y en Kepler se vaya generando por atrás»*): la ruta vecinal completa desde la Suite, en seis rebanadas, D-57.1 a D-57.7 para Edgar. Origen inmediato: un cobro frenado porque las facturas del cliente van a `401-001` y `401-004`; la regla por grupo de CSU.46 contesta N5. Sin código. NO MEDIDO: lo dice la ficha.
- **2026-12-16** — **MCP.64 R1 🧪 en local**: cobrar en Kepler en Zamora Centro y Morelia Madero, apagado (§16.2). Autorizado de palabra por Edgar, vía el dev. Faltan los siete pasos de Edgar.
- **2026-12-16** — **MCP.65 🧪 «Quitar del pedido» en la tarjeta** (el dev: *«cuando quieran cancelar un producto, dales la oportunidad»*). El producto que el vendedor pidió quitar sólo se podía quitar después de contarlo, desde «Ya revisados». Ahora el botón (Alt+R) está en la tarjeta: se escribe cuántos se devuelven y con ese Enter se quita, aunque haya menos o de más; en pieza por pieza, al escanear la última. No cambia la regla del servidor (MCP.55): lo contado es lo que regresa al almacén. Pruebas: 7 nuevas; Revisión 152 de 153 (la roja, `ir-conservando-panel`, ya está arreglada en `origin/main`); `check:pantalla` 0 nuevas. Miré: la pantalla local con la cajera de prueba, hasta el cierre contra la API local (total y motivo guardados). No miré: prod ni un lector real. Para decidir: quitar sin contar, tomando lo que dijo el surtidor.
- **2026-12-16** — **MCP.73 🧪 en local** (el dev: *«no se completa todo el producto pero le vendemos lo que hay… pregunta si el cliente quiere esa cantidad»*). La salida existía («No hay» cobraba lo contado), pero se leía como «no hay nada». Se manda lo mismo que antes. Pruebas de Revisión 237 de 237, 8 nuevas; dos que ya existían buscaban «No hay» con piezas contadas y se actualizaron con permiso del dev. Miré: la pantalla local con `/api` simulado. No miré: API real, prod, pistola.
- **2026-12-16** — **MCP.52 R2 🧪 en local** (el dev: *«no está aventando el ticket total de la venta, sólo el QR»*; D-52.4 autorizada de palabra por Edgar, vía el dev). Al contestar «escrito», la pantalla imprime el ticket con lo que se cobró: no espera a la réplica (recién cobrado, reimprimir puede contestar 404) ni pide `COMMERCIAL_TICKETS_VER`. Si el total de Kepler no es el de la pantalla, no imprime y lo dice. Límites: no desglosa IVA/IEPS ni lleva la razón social (la reimpresión sí), y si la respuesta del cobro se pierde no sale solo. Sin cambios en el servidor. Pruebas: 9 nuevas. Miré: pantalla y papel en local con `/api` simulado. NO MEDIDO: impresora de 80 mm, modo kiosco (sin él sale el cuadro de impresión) y la comparación contra el ticket de Kepler.
- **2026-12-16** — **MCP.64.1 🧪 en local** (D-64.6 = a; «sí» de Edgar, vía el dev, también a subir MCP.64 y encender la 05 con tope 1 si el ensayo sale bien). Origen: en prod las cajeras de otras sucursales ven «sólo escribe el ticket en Padre Hidalgo». El ticket de ruta tecleado en otra caja ya frena en la 05 y la 07. Pruebas nuevas 3/3 contra un Postgres temporal; 2 mutantes en rojo (sin filtro de vendedor, la 01 buscando en todas). NO MEDIDO: el tiempo de la consulta en el Kepler de la 05, la suite de integración que ya existía (sin base local en la sesión) y el CI.
- **2026-12-16** — **MCP.67 🧪 y MCP.68 (aviso) 🧪 en local** (el dev: *«el 2 y el 1 corrígelos ahora»*). MCP.67: lo único del pedido faltó y se cambió por otro producto (o se contó en otra unidad) → ya termina; el servidor contaba los renglones sin mirar el cambio. Sin sustituto sigue siendo «quedaría vacío». MCP.68: un producto en 0 en Kepler se dice antes de confirmar; cobrarlo es D-68.1 (§17). Pruebas nuevas 10, la consulta del costo contra un Postgres temporal; 3 mutantes en rojo; ninguna prueba existente cambió. NO MEDIDO: la revisión completa contra base real, la pantalla, el CI y el Kepler vivo.
- **2026-12-16** — **MCP.69 🧪 en local** (el dev: *«desarróllalo para que quede cobrar desde suite»*). Cobrar sin salirse a medias, «Revisados» y las etiquetas de otro día se abren para cobrar, y el cierre con respuesta perdida también lleva a cobrar (§18). 11 pruebas nuevas; al quitar el arreglo, fallan. Miré: la pantalla en local con `/api` simulado. NO MEDIDO: API real, Kepler, impresora y prod. MCP.70 (servidor) espera la firma de Edgar.
- **2026-12-16** — **MCP.71, abrir la caja 🧪 en local, apagado** (el dev relata el «sí» de Edgar a las ocho decisiones). Por capas en §19.4. Dos rondas de revisión y la auditoría de la pantalla encontraron 25 defectos del panel y del servidor, todos corregidos; el peor: si el primer intento no abría, el formulario volvía a la cajera propuesta y el reintento podía abrir a nombre de otra. Miré: el panel en local con `/api` simulada, a 1366 y 390 px, claro y oscuro. NO MEDIDO: Kepler real, API real, la encargada usándolo. Trampa: PrimeNG truena al segundo toque del botón de confirmar (`ObjectUnsubscribedError`) y la pantalla dice «Algo falló»; aquí se corrigió, «Cobrar en Kepler» usa el mismo diálogo y no se revisó. Pendiente de la pantalla, de antes: un refresco fallido tapa la lista de pedidos ya cargada.
- **2026-12-17** — **MCP.70 🧪 en local** (el dev relata el «sí» de Edgar a lo que falta, con la condición de no tocar lo que está en curso). D-70.1, D-70.2 y D-70.3 en código; D-70.4 queda abierta. Ticket-kepler 151 de 152 (la saltada es el ensayo en vivo) y Almacén 1780 de 1780; quitando los arreglos, las pruebas clave fallan. Miré: no miré la pantalla; sólo pruebas. NO MEDIDO: un corte real de Kepler al guardar.
- **2026-12-17** — **Cuatro mediciones en prod, sólo lectura** (autorizadas por el dev): D-68.1 en §17 (Kepler usa la última entrada; con ella en 0, costo 0), MCP.60 en §15 (la cajera rescata 4.2 % de lo surtido en 0; hallazgo de 43 + 16 que negados no cuenta → D-60.5) y MCP.58 en §13 (14 de 861 por RFC, piso: 821 sin RFC propio). Sólo conteos; sin código.
- **2026-12-17** — **Ficha para Edgar de D-68.1 y D-60.5** (§20), a pedido del dev, con las mediciones de hoy. Agrega D-68.2 (costo cuando la última entrada vale 0) y D-60.6 (quién ve la diferencia de surtido). Sin código.
- **2026-12-17** — **MCP.68 cobrar en local 🧪** (el dev: Edgar aprueba en el PR). Con existencia 0 sale al costo de la última entrada y a costo 0 si vale 0 (D-68.1 a, D-68.2 a, §20.1). Pruebas de ticket-kepler contra Postgres real 159 de 160 (la saltada es el ensayo en vivo); la nueva se rompió a propósito y salió roja. Ley 16: la tabla falsa de `aviso-de-costo.it.spec.ts` gana la columna `c16`, vacía, con permiso del dev; lo que comprueba no cambia. NO MEDIDO: en pantalla (en local no hay Kepler) y el registro durable del aviso (hoy va a la bitácora del servidor).
- **2026-12-17** — **D-71.9:** el dev elige dónde se abre la caja, en Tienda junto a «Cajas abiertas», con un aviso en Revisión. Sin código: es mediano y espera el «sí» de Edgar junto con la firma escrita de D-71.1 a D-71.8.
- **2026-12-17** — **D-71.9 construida en local, apagada.** El «sí» de Edgar llegó de palabra, vía el dev. El panel pasa a `/tienda/cajas`: la ruta, el menú y el árbol de permisos aceptan `PREVENTA_ABRIR_CAJA_KEPLER` sin dar el monitor, y la entrada de Tienda lleva ahí a quien sólo tiene esa llave. En Revisión queda un aviso que sólo aparece con la caja cerrada o abierta desde otro día. Se quitó de la lista DEUDA de `landing-guards.spec.ts` la excepción que se había agregado el 2026-12-16 para Revisión (la lista baja). Verde: vitest de `tienda`, `almacen` (aviso, panel, Revisión), `layout` y `contracts/authz`; 13 de 13 en el navegador (Edge, front local, `/api` simulada); `ngc` limpio; `check:pantalla` sin nuevas. Sigue **NO MEDIDA** la comparación de una apertura real en el Kepler de la 01: la lectura empezó con la caja ya abierta, así que no hubo antes.
- **2026-12-18** — **MCP.74 en código 🧪** (el dev: «desarróllalo ya, que Edgar lo apruebe en el PR»; se salta el «sí» previo de ADR-134 por decisión del dev y Edgar decide en el PR). El armador escribe siempre las seis columnas de pago (`c83` efectivo, `c84` crédito, `c85` débito, `c87` transferencia; `c86` vacía, `c88` en 0) y `c97` como Kepler; el servidor rechaza un medio que no es de los cuatro y, sin medio, cobra en efectivo (D-74.5 abierta). La pantalla pregunta «¿Con qué pagó?» sin ninguno marcado y no cobra hasta elegir. Pruebas: 10 unitarias del armador (un mutante `c84`↔`c85` sale rojo), 2 contra Postgres real, 5 de pantalla (la negativa sale roja al quitar la guarda); ticket-kepler 135 verdes y 1 saltada; pantalla de cobro 156 de 156. Ley 16: 12 pruebas existentes de la pantalla ganan el paso «elegir Efectivo» antes de cobrar, sin cambiar lo que comprueban (autorizó el dev). NO MEDIDO: crédito/débito de `c84`/`c85` sin confirmar con Caja; la pantalla no se vio contra un Kepler real.
- **2026-12-18** — **Ficha MCP.71 F2, el corte** (§22), a pedido del dev. Se leyó la copia de `PV_corte_caja.kpl` de noviembre de 2025: los pasos, las columnas que escribe, que `c84` es crédito y `c85` débito, y que la Suite lee como «transferencia» la columna de débito (`c17`/`c27`/`c37`; se avisa a Edgar, no se toca). GRANDE: espera el «sí» de Edgar a D-71.10–D-71.15. NO MEDIDO: el programa vigente que crea el `U-D-23` y la consulta F2a (la sesión no puede leer el `.env`). Sin código.
- **2026-12-18** — **MCP.71 F2b «ver el corte» en código 🧪, sólo local** (el dev relayó el «sí» de Edgar a §22 y pidió verlo en local antes del PR). No escribe en Kepler (D-71.10). Lo esperado se lee en vivo de `md.kdm1` como el programa de corte (tickets U-D-10 de la caja y la apertura con importe > 0, por forma `c83`…`c88`; más `c9`; sin restar retiros). Lo contado, del conteo ciego de cierre en Arqueo, y el efectivo cuadra con la misma `cuadreTurno` del Arqueo (retiros contados + cajón). El fondo va aparte (D-71.7). `GET warehouse/presale-register/cut` con la llave de abrir, así que la cajera no ve lo esperado y su conteo sigue ciego. En pantalla, Tienda › Cajas abiertas › «Revisar corte», a pedido. Pruebas: 12 unitarias del cálculo (una halló un «−$0.00»), 8 de la pantalla (prueba negativa: invertir el signo da 2 rojas), las 12 de F1 y las 5 de Cajas abiertas sin cambios, y 8 contra Postgres real que corren en el CI (en local, sin `TP_IT_DB`, NO MEDIDO). NO MEDIDO: el tiempo de la consulta contra el Kepler vivo; los tipos reales de `c80`/`c81` (se comparan como número tolerante); si la cajera aparta el fondo antes de contar (D-71.7, por confirmar con el dev). Falta: verlo el dev en local, F2a (antes/después de un corte real) y F2c (escribir).
- **2026-12-18** — **Respuesta de Edgar a MCP.70** (su mensaje, que pasó el dev: *«continua desarollados y lo de las guias de carga quiero que vuelvan al metodo viejo»*). «Sí» a D-70.1–D-70.3 (§18) y a D-70.4 con lo propuesto y sin código. Sigue abierta la regla de dinero de D-70.3. El PR del cobro (MCP.70) sale cuando entre el #828.
- **2026-12-18** — **MCP.75 en código 🧪, sólo local** («sí» de Edgar a D1, D5, D7, D8, D10 y D11, que pasó el dev con «que lo hagamos rápido… estamos frenando venta»). La causa, medida en prod en sólo lectura: el vendedor veía un legado sin sku (alta manual) con el precio de su gemelo de Kepler (VEX.3), el pedido guardaba el legado y el cobro decía «sin clave de producto en Kepler», con lo que rechazaba el ticket entero (PD-2026-04341). **MCP.75.1 (D10):** `reunir()` cobra ese renglón con el sku del gemelo (`skusDeKepler`, la misma regla); sin gemelo sigue frenando con su nombre. **MCP.75.2:** la app del vendedor (`kepler_price`) deja de ofrecer lo desactivado (D5), lo «* DESCONTINUADO» (D8) y el fantasma cuyo gemelo ya tiene precio en la lista (D11), y lo que Kepler no tiene con escalera en la sucursal tampoco se vende con el precio de la plaza (D1). Pruebas: 8 nuevas sin base, cada pieza rota a propósito y vista en rojo; dos contra Postgres que en local quedan NO MEDIDO (sin `TP_IT_DB`) y corre el CI. Las que ya existían no se tocaron. Falta: PR, prod, que una cajera cobre un pedido con fantasma y ver el catálogo en el teléfono de un vendedor; después D7 (rechazar al guardar) y D4 (el buscador).
- **2026-12-24** — **MCP.87 en PR**: el vendedor ya no da de alta clientes; la app quita «Nuevo», «Agregar cliente» y «Crear cliente nuevo» y le dice que pase los datos al encargado en turno. El cliente dado de alta en Kepler con el vendedor de la ruta aparece solo al buscarlo (sólo en rutas ligadas a Kepler). Miré la búsqueda en local a 390 px. Pendiente: retirar el formulario (sigue por `?new=1`, con 8 pruebas) y cerrar el alta en el servidor.
- **2026-12-28** — **MCP.88 en código**: el ticket que sale al cobrar la preventa (ruta vecinal) usa el diseño de la opción B de la caja de tienda (`[PDV.TKT]`): marca grande, TOTAL en doble alto, impuestos, con qué pagó y el folio en código de barras. Reusa sus bloques; aquí se dibujan en HTML porque esta caja imprime por el navegador. La respuesta del cobro lleva el IVA y el IEPS que se escribieron en Kepler (`vat_total`, `excise_total`, opcionales). No lleva QR (la página para facturar no existe), ni datos fiscales, ni cambio, ni precio de mayoreo: el cobro no los tiene. La reimpresión desde Kepler no cambia. Miré el ticket dibujado en Edge con datos de ejemplo (una hoja de 80 × 117 mm); no lo miré impreso. — David + Claude
