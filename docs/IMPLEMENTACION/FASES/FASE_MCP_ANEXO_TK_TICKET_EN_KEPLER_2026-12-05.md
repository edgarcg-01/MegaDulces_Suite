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
ya no escribe el estado de cuenta del cliente (`kdue`), así que el saldo no le aparece al cliente; vive en `kdm1.c42`.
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
| `kdm1` al nacer | estado y saldo | nace `N` con saldo = total (3 de los 754 siguen así); la factura lo pasa a `F` y saldo 0 (744) |
| `kdm2` (1 por renglón) | los renglones | **46 de 70 columnas iguales en los 2,949.** `c7` renglón · `c8` SKU · `c9` cantidad · `c11` unidad · `c12` precio con impuestos · `c13` importe = `c9`×`c12` (**2,949 de 2,949**) · `c17` IVA (`-16`) · `c18` IEPS (`-8`) · `c24` pendiente de facturar · `c25` cliente · `c26` importe a costo · `c27` vendedor · `c32` fecha · `c55`/`c56`/`c57`/`c58` presentación, cantidad, precio y factor vendidos (15 kg = 1 BTO de factor 15) · `c65` = `c57` (2,936 de 2,949) · `c66` precio de lista |
| `kdij` (1 por renglón) | la salida de inventario | **2,949 de 2,949**: almacén `01` (el principal), `c30` = `S`, misma cantidad, unidad, costo y renglón que el `kdm2` |
| `kdil` / `kdik` | el saldo de existencia y de costo | la salida suma a `kdil.c9` y a `kdik.c9`; la existencia que va en `kdij.c17` es `c4 + c8 − c9` antes del movimiento. El escritor de inventario de ICR (`MovimientoSaldo`, ICR.K8) ya lo hace con candado |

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
| N2 | Cómo entra el ticket al **corte** de la apertura (`kdpv_folio_caja` `c15`/`c25`) y qué cambia al convertirlo | la cajera cuadra su caja con eso | la misma foto, antes y después del corte |
| N3 | `kdm2.c62`/`c63` (parecen el costo por presentación y por unidad base) y `c64` (13 renglones con valor) | la plantilla los trae de otro producto | cruce contra `kdii` y el kardex (MCP.40.0.4) |
| N4 | Si la caja viva deja reservado un folio al abrir un ticket nuevo | R3 | ensayo con la caja abierta |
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
| MCP.40.0.3 | Corte de la apertura: cómo cuenta el ticket y qué cambia al convertirlo (N2) | ⬜ | el corte que cuadra la cajera |
| MCP.40.0.4 | Columnas sin descifrar: `kdm2.c62`/`c63`/`c64` (N3) y quién decide la cuenta 401 (N5) | ⬜ | `kdii`, kardex y el catálogo contable |
| MCP.40.0.5 | Permisos en el servidor de la 01: cuáles existen ya por otros carriles y cuáles faltan (`kdij`, `kdil`, `kdik`, `kdc22612`, `kdc126`) | ⬜ | `has_table_privilege` / `has_column_privilege` por tabla |

### C1 · Dominio

| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| MCP.40.1.1 | Armador puro del ticket: pedido revisado + ficha (`kdii`) + plantilla → encabezado y renglones | ⬜ | **control:** rearmar `0004010` y `0004011` (cuadraron) columna por columna desde sus pedidos |
| MCP.40.1.2 | Armador de la factura del mismo día: el de CSU (`planFacturaNoFiscal`) con `c27` vacía y la cuenta de D11 | ⬜ | rearmar `UD1201-0003458` y `0003459` desde sus tickets |
| MCP.40.1.3 | Regla de la cuenta 401 (D11) | ⬜ | 788/788 + negativa: cliente con dos cuentas → no escribe |
| MCP.40.1.4 | Compuerta antes de escribir: cliente con clave de Kepler en la 01, revisión terminada, sin ticket vivo ligado ni con su marca, caja abierta, peso real en granel, total > 0, tope del día | ⬜ | una prueba por candado, cada una vista en rojo |

### C2 · API

| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| MCP.40.2.1 | Escritor `KeplerTicketPreventaSinkAdapter`: folio, `kdm1`, `kdm2`, `kdij`, `kdil`/`kdik`, la factura (`kdm1`, `kdm2`, ticket a `F`, póliza, `kdc126`) en una transacción. Candados: `KEPLER_TICKET_PREVENTA_ESCRITURA=encendida` · `KEPLER_PUSH_URL_01` · renglón `ticket_preventa` en `commercial.kepler_push_switch` con tope · la clave (D15) · los permisos | ⬜ | **sí** | **ensayo con ROLLBACK** contra el servidor de la 01 desde `md` (como PGP.122.11), con la foto antes/después |
| MCP.40.2.2 | `POST warehouse/presale/:id/kepler-ticket` (vista previa con `?ensayo=1`, escritura sin él) + liga automática (D14) + idempotencia (D8) | ⬜ | **sí** | Postgres del CI con el esquema `md` mínimo y el payload de la pantalla; sabotaje de la idempotencia en rojo |

### C3 · UI

| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| MCP.40.3.1 | Revisión de pedidos: «Cobrar en Kepler» con vista previa (renglones, precio, total con impuestos, aviso de presentación más barata), peso real en granel, «El cliente pide factura fiscal», y el resultado con los folios del ticket y la factura | ⬜ | medir antes de tocar |
| MCP.40.3.2 | Mesa y Tablero: el ticket escrito por la Suite se ve como tal | ⬜ | medir antes de tocar |
| MCP.40.3.3 | La caja dice si la caja 4 está abierta en Kepler (lectura de `kdpv_folio_caja` en el servidor) antes de ofrecer «Cobrar en Kepler» (D16) | ⬜ | medir antes de tocar |
| MCP.40.3.4 | (D17) La liquidación de la ruta contra la guía con los tickets escritos por la Suite, y «tu corte de la caja 4 debe decir: efectivo $X, transferencias $Y» | ⬜ | medir antes de tocar |

⛔ Antes del primer item C3: la skill `diseno` y sus 12 pasos por escrito en este doc.

### Encendido

| # | Item | Estado |
|---|---|---|
| MCP.40.4.1 | Canario: tope 1 por día en la 01 con la cajera; comparar la huella de cada ticket contra §3 y su corte | ⬜ |
| MCP.40.4.2 | Clave repartida en prod a la cajera (regla 20) | ⬜ |

---

## 7. Riesgos y bloqueos

| # | Bloqueo / riesgo | Dueño | Qué lo destraba |
|---|---|---|---|
| R1 | ~~ADR-132 sin firmar~~ **Aprobado para construir y probar** (Edgar, verbal, 2026-12-05). Lo que queda de Edgar es encender: permisos en el servidor de la 01, `KEPLER_TICKET_PREVENTA_ESCRITURA=encendida` en el secreto y el renglón `ticket_preventa` del interruptor | Edgar | la configuración final, después del ensayo con ROLLBACK verde |
| R2 | **ADR-129 sin firmar** (la factura no fiscal), y su escritor sólo se iba a encender en la 03 | Edgar | ratificarlo; la cuenta de la 01 la resuelve D11 |
| R3 | **El folio de la caja 4 lo comparte la caja viva.** Si la cajera guarda un ticket en Kepler al mismo tiempo, uno de los dos choca en la llave | — | el folio se reserva con candado (`reservarFolioKepler`) y la llave primaria rebota al segundo: la Suite deshace todo y lo dice. Alternativa, si el canario lo pide: una caja propia para la Suite (la configura Sistemas en Kepler) |
| R4 | Kepler escribe algo que la Suite no ve (N1) | — | MCP.40.0.2 antes de escribir el primero |
| R5 | El ticket no entra bien al corte de la cajera (N2) | — | MCP.40.0.3 y el canario |
| R6 | Permisos de escritura en el servidor de la 01 | Edgar (contraseña de superusuario) | script en `ops/prod/kepler-grants/`, con lo que MCP.40.0.5 mida que falta |
| R7 | Kepler cambia su configuración (`kdmm`, plantilla) | — | el escritor lee `kdmm` y la plantilla y no escribe si difiere de lo medido |
| R8 | **Las facturas de la ruta nunca se saldan** ($1.30 M no fiscal + $114 mil fiscal desde octubre, §2.2) y la Suite escribiría más igual | Contabilidad · Edgar | hallazgo, no trabajo de este anexo: decidir si la factura de la ruta debe nacer saldada o si el cobro del corte debe aplicarse a ellas |
| R9 | La revisión termina con la caja ya cerrada (el corte fue entre 16:11 y 21:35): el ticket no tiene apertura | — | D12: no se escribe y se dice; queda para la apertura del día siguiente, con esa fecha |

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
