# Fase MCP — Mesa de Control de Preventa (pedidos de vendedor.megadulcessuite.com)

> **ADR-089 propuesto** · planeada 2026-10-08 · estado **🔨 EN CURSO — MCP.1 y MCP.4 en prod (backend, PR #318) · MCP.2 en código (pantalla), §6**
>
> **Tesis:** el pedido de preventa cruza **dos sistemas** y nadie ve el recorrido completo. Se
> **levanta y se surte en la Suite**, se **cobra en Kepler** (ticket de caja), y la **entrega de
> conformidad** vuelve a la Suite. La mesa de control junta las tres partes: el repartidor, al
> entregar, **elige en su celular el documento de Kepler** del cliente (lectura del ODS, sin
> escribir en Kepler) y queda ligado al pedido `PD-`; la cajera **imprime la guía de carga** que el
> repartidor firma; y al volver, el repartidor **liquida contra esa guía** en lugar de la tira de
> ingresos reimpresa. El surtido se trabaja con el **mismo motor** que telemarketing y sucursal
> (Fase GP).

Pedido de Francisco (2026-10-08):

> *"la mesa de control de pedidos levantados por la aplicación de vendedor.megadulcessuite.com, que
> son los que se levantan en preventa, el vendedor va avanzando y en sucursal van gestionando su
> surtido y entrega. Me gustaría que se gestionara como se gestiona el módulo de surtido que hoy da
> servicio a telemarketing y pedidos de sucursal."*

Y la precisión del flujo (misma conversación):

> *"el pedido sí termina cobrado en Kepler: el levantado y surtido van por la Suite, luego el cobro
> va por Kepler, el pescar el ticket por parte de la Suite, y la entrega de conformidad por la Suite."*

---

## 1. Lo medido antes de planear (prod, solo lectura, 2026-10-08)

| Medición | Valor |
|---|---|
| Pedidos de preventa (`requested_delivery_date` no nula) en estado `confirmed` | **27** |
| De ésos, con la fecha de entrega ya vencida | **27 de 27** (de 2 a 110 días) |
| De ésos, que alguna vez entraron a una ola de surtido de la Suite | **0** |
| Olas de surtido creadas en prod, de cualquier origen | **0** (el motor existe y nunca se ha usado) |
| Autores (60 días) | vendedor_ruta 19 · supervisor_ventas 3 · direccion 2 |
| Sucursales (60 días) | Yurécuaro (04) 7 · Morelia Madero (MD-32) 7 · Padre Hidalgo (01) 5 · La Piedad Abastos (02) 5 |
| Tamaño | 3 renglones en promedio, 13 el máximo |
| Fecha de entrega pedida | mismo día 8 · al día siguiente 12 · a 2 días 4 |

### 1.1 ⭐ Los "vencidos" no están atorados: se cobraron en Kepler y la Suite no se enteró

Buscando tickets de Kepler (`analytics.erp_sale_tickets`, `U-D-10`) del **mismo cliente, en la
misma sucursal, hasta 10 días después** de capturar el pedido:

| Pedido | Pedido $ | Ticket candidato | Fecha | Cobrado $ | Caja / cajero |
|---|---|---|---|---|---|
| PD-2026-00052 | 348.34 | 04UD1003-0002102 | 01-oct | 286.98 | Caja 3 · RUTA VECINAL YURECUARO |
| PD-2026-00053 | 1,700.12 | 04UD1003-0002097 | 01-oct | 1,564.75 | Caja 3 |
| PD-2026-00054 | 2,276.51 | 04UD1003-0002098 | 01-oct | 1,873.86 | Caja 3 |
| PD-2026-00055 | 1,474.78 | 04UD1003-0002099 | 01-oct | 1,154.32 | Caja 3 |
| PD-2026-00056 | 2,928.31 | 04UD1003-0002101 | 01-oct | 2,559.76 | Caja 3 |
| PD-2026-00057 | 150.75 | **4 candidatos** (247.31 · 1,242.59 · 626.62 · 201.99) | 01–02 oct | — | Caja 3 |
| PD-2026-00059 | 247.23 | **2 candidatos** (15.30 Caja 1 · 179.32 Caja 3) | 02-oct | — | — |

Tres cosas que de aquí salen y gobiernan el diseño:

1. **El flujo que describió Francisco ya ocurre** en Yurécuaro: el pedido se surte, la Caja 3 (la de
   ruta vecinal) cobra el ticket **con la clave del cliente**, y la Suite lo sigue mostrando como
   "confirmado vencido". Al menos **7 de los 27** tienen ticket; la mesa los reconcilia el primer día.
2. **Lo cobrado casi nunca es igual a lo pedido** (5 de 5 pares claros cobran entre 8% y 22% menos).
   Puede ser surtido incompleto, precio distinto o renglones quitados. **La diferencia es el dato**:
   se muestra, no se esconde ni se "cuadra" sola.
3. **Cliente + fecha no basta como llave**: PD-00057 tiene 4 tickets candidatos y PD-00059 tiene 2.
   Ligar por heurística sin confirmación inventaría parejas (ver §2.2).

En Yurécuaro, la Caja 3 cobró 276 tickets en 30 días y 223 traen un cliente real; la Caja 1
(mostrador) cobró 4,698 y **4,688 son público general**. La caja de ruta es una señal fuerte.

⚠️ Los clientes que el vendedor da de alta en campo (código `V-…`) **no tienen clave de Kepler**
(`erp_customer_code` nulo; p. ej. PD-00061, PD-00050, PD-00048, PD-00045). Su ticket sale a
público general o a otra clave, y **no se puede pescar por cliente**.

### 1.2 Cómo viaja hoy el pedido (verificado en código)

1. El vendedor arma el pedido en `apps/vendor` (`/vendor/take-order`), que es **sólo preventa**.
2. `POST /commercial/orders/:id/place` → `draft → confirmed`, **sin apartar inventario**.
3. `avisarSucursal` inserta en `commercial.order_notifications` y avisa en vivo a quien tenga ese
   almacén y `COMMERCIAL_PICKING_GESTIONAR`. **Sólo 1 de 6 almacenistas tiene `warehouse_id`**.
4. El pedido aparece en el pool de `/reparto/surtido` (Fase SU), **otra pantalla** distinta a la
   del almacén para telemarketing y sucursal (`/almacen/pedidos`, Fase GP).
5. Hoy, "entregar" es `POST /:id/fulfill`: **descuenta `commercial.stock` y emite CFDI solo (FE.5)**.
   ⛔ Con el cobro en Kepler, eso **duplicaría la venta**: Kepler ya emitió el ticket y descontó su
   inventario. La entrega de conformidad de preventa **no puede** ser el `fulfill` de hoy (§2.3).

### 1.3 Dos mundos de surtido que no se cruzan

| | Telemarketing / Sucursal | Preventa (vendedor) |
|---|---|---|
| Dónde nace | Kepler (`U-D-40`) | Suite (`commercial.orders`, `PD-`) |
| Dónde se cobra | Kepler | **Kepler (ticket `U-D-10`)** |
| Tablero | `/almacen/pedidos` (GP.1) | ninguno; `/comercial/orders` lo esconde por defecto |
| Surtido | GP.3 "tomar siguiente" | `/reparto/surtido` (Fase SU) |
| Origen en el motor | `source='kepler'` | `source='suite'` |

El motor (`commercial-picking`) ya une los dos en `lineasDePedidos`; lo que está partido son las
pantallas y el armado automático: `waves/auto` sólo arma Suite, `waves/auto-kepler` sólo Kepler, y
`tomarSiguiente` sólo arma desde Kepler cuando no hay olas libres.

### 1.4 Inconsistencias que el plan resuelve

1. **"Preventa" tiene dos definiciones** en el código (`place()`: tiene fecha de entrega; `list()`:
   autor `customer_b2b`). No hay columna que lo diga.
2. `/comercial/orders` abre en `pending_approval` y **no muestra** los pedidos del vendedor; su
   `list()` no filtra por sucursal.
3. El pool de surtido de la Suite no tiene alcance por sucursal (declarado en GP §8.3).
4. `orders.route_id` está muerto; la ruta sale de `customers.sales_route`.

---

## 2. El recorrido real del pedido (Francisco, 2026-10-08)

```
 SUITE        (SUITE)            SUITE           KEPLER              SUITE + papel         SUITE (celular)               SUITE + caja
Capturado ─► [Alta de cliente] ─► Surtido ─► Cobrado (documento) ─► En ruta (guía firmada) ─► Entregado (elige documento) ─► Liquidado
              sólo si es nuevo     y checado   la cajera lo emite      el repartidor lo pesca      de conformidad                 contra la guía
```

1. **Capturado** — el vendedor levanta el `PD-` en `apps/vendor`. *(ya existe)*
2. **Alta de cliente** — sólo si el cliente es nuevo (código `V-…`, sin clave de Kepler). El pedido
   **no se surte** hasta que el cliente esté dado de alta en Kepler. Hoy el alta va por WhatsApp; se
   moverá a un **embudo de altas dentro de la Suite** (módulo aparte, §6). Mientras, la mesa muestra
   el pedido como *"Esperando alta de cliente"*.
3. **Surtido** — **en cuanto el pedido está en la Suite** (D5): entra al pool de surtido por orden de
   llegada, y la fecha de entrega sólo desempata. Se surte y se checa con el motor de GP.
4. **Cobrado en Kepler** — el surtidor entrega lo surtido a la cajera y ella emite el **documento de
   Kepler a nombre del cliente** (ticket). Desde ese momento el documento existe y la Suite lo ve
   por el ODS.
5. **En ruta** — el repartidor o el vendedor **pesca sus pedidos en el celular** (los toma a su
   nombre). La cajera **imprime la guía de carga** desde la Suite y **el repartidor la firma**: es la
   constancia de lo que se lleva (D8).
6. **Entregado** — en casa del cliente, al abrir el `PD-25` de *Cliente X*, el celular **despliega
   los documentos de Kepler de ese cliente** y el repartidor **selecciona el que está entregando**.
   Esa selección es la liga pedido↔documento: la hace quien tiene la mercancía en la mano, no un
   algoritmo (D2/D6). Registra la conformidad (completo / con diferencia / no se pudo).
7. **Liquidado** — al volver, **el que entregó liquida al cajero contra la guía** (D9): lo
   entregado se cobra (efectivo o transferencia), lo no entregado regresa. Reemplaza la práctica de
   hoy de **reimprimir la tira de ingresos de la caja y firmarla**.

**Si no se entrega:** el pedido vuelve a *"En caja"* con el mismo documento y sale otro día, en
cualquier guía. Si tampoco se logra, pasa a *"Por devolver en Kepler"*: la cajera aplica la
devolución de mercancía y la nota de crédito en Kepler, y la Suite cierra el pedido como
**devuelto** cuando ve esos documentos.

### 2.1 Dónde vive cada pantalla

| Quién | Dónde | Qué hace |
|---|---|---|
| Encargado de sucursal | `/almacen/pedidos` → origen **Preventa** | Ve todos los pedidos de su sucursal por etapa, con semáforo; corrige ligas; reagenda o cancela |
| Almacenista | Motor de GP ("Tomar siguiente") | Surte y checa |
| Cajera | Mesa (vista de caja) | Ve lo surtido que le llega, **imprime la guía de carga**, recibe la **liquidación** |
| Repartidor / vendedor | `apps/vendor` (`/rider/*` y "Por entregar") | Pesca sus pedidos, elige el documento de Kepler al entregar, registra conformidad |

### 2.2 La liga pedido ↔ documento de Kepler

- **La hace el repartidor al entregar**, eligiendo entre los documentos del cliente que la Suite le
  muestra. Candidatos: misma sucursal, mismo cliente (`erp_customer_code`), fecha ≥ surtido, y
  **no ligados ya** a otro pedido. Fuente: `analytics.erp_sale_tickets` (vista viva sobre el ODS,
  **sin importer ni copia**).
- Si hay **un solo** candidato se le ofrece preseleccionado; **igual lo confirma él**.
- Si **no aparece ninguno** (la cajera no lo ha emitido, o el ODS viene atrasado), el celular lo dice
  con la frescura del dato y deja entregar marcando *"sin documento"*; la mesa lo sigue mostrando
  hasta que se ligue.
- **Sólo se guarda la liga** (dato propio, HITL): `commercial.order_kepler_tickets (tenant_id,
  order_id, sucursal, folio_digital, ligado_por, ligado_en, origen: celular|mesa)` con **UNIQUE por
  documento** (un documento no se liga a dos pedidos). El encargado puede corregirla desde la mesa.
- **Diferencia pedido vs cobrado**: por renglón (`kdm2` del documento contra `order_lines`) y total;
  se muestra, no se ajusta sola.

### 2.3 La guía de carga (sustituye el papel improvisado)

- **Una guía por ruta** (D12): si el repartidor pescó pedidos de dos rutas, salen dos guías y
  firma las dos. Cada guía lleva folio propio, ruta, repartidor, fecha, sucursal y por renglón **PD-, cliente, documento de Kepler (si ya existe), importe y forma de cobro
  esperada**, más total a liquidar.
- Se imprime para **firma del repartidor** (D8). El PDF reusa el patrón de documentos de la Suite
  (Fase AX). La guía queda guardada: es la base de la liquidación.
- Firma en papel por ahora; la firma en pantalla queda como mejora posterior.

### 2.4 La liquidación contra la guía (sustituye la tira de ingresos reimpresa)

- Al regresar, la cajera abre **las guías del repartidor** (una por ruta) y ve, por pedido: entregado / con
  diferencia / no entregado, con el importe del documento de Kepler.
- **Esperado = Σ documentos entregados** (con su diferencia declarada), **separado en efectivo y
  transferencia** (D11): el repartidor registra en el celular cómo pagó cada cliente. El efectivo
  se cuenta (**arqueo** por denominación); la transferencia se liquida con su referencia. Cada
  diferencia queda registrada con nombre.
- Lo **no entregado** regresa al almacén y **se deja para otro día con el mismo documento** (D10):
  vuelve al estado *"En caja"* y sale otro día en la guía de su ruta (D12). Si tampoco se
  logra, la mesa lo marca *"aplicar devolución y NC en Kepler"*; la cajera lo hace en Kepler y la
  Suite lo cierra cuando ve la devolución en el ODS (I1). La Suite no escribe en Kepler.
- Reusar `commercial.rider_liquidations` (Fase LM: arqueo por denominación, folio `LIQ-`), hoy casi
  sin uso (4 cortes abiertos desde julio): hay que extenderla para colgarle la guía y los documentos
  de Kepler.

### 2.5 La entrega no factura ni mueve inventario

El `fulfill` de hoy **emite CFDI (FE.5) y descuenta `commercial.stock`**. Con la venta en Kepler eso
**duplicaría la venta**. La entrega de preventa usa una transición propia (p. ej. `delivered`) que
sólo registra la conformidad, la liga y quién entregó. Es el riesgo #1 de la fase.

### 2.6 La etapa se deriva

`orders.status` + `wave_orders.stage` + documento ligado + guía + liquidación. No hay una segunda
columna "etapa". El semáforo es contra `requested_delivery_date`. Lo que no se puede medir se
declara (ADR-056): sin documento ligado no hay "cobrado" aunque el cliente haya pagado.

---

## 3. Sprints

| Sprint | Qué | Depende de |
|---|---|---|
| **MCP.1** | **Datos**: una definición de preventa + `GET /warehouse/presale` con etapa derivada, semáforo, vendedor, ruta, sucursal; alcance por sucursal con `ScopeService`. Contrato en `libs/contracts`. Bloqueo *"Esperando alta de cliente"* para clientes sin clave de Kepler. | — |
| **MCP.2** | **Tablero del encargado**: origen "Preventa" en `/almacen/pedidos` (master-detail de GP.1), etapas, filtros, ficha con recorrido y diferencia pedido↔cobrado; reagendar y cancelar con motivo. | MCP.1 |
| **MCP.3** | **Surtido al llegar**: el pool y "Tomar siguiente" de GP incluyen preventa por orden de llegada (fecha de entrega desempata). Checado de GP.4 se hereda. | GP.3a ✅ · coordinar con GP.3b |
| **MCP.4** | **Documentos de Kepler del cliente**: endpoint de candidatos (vista sobre `erp_sale_tickets`, sin importer) + tabla de liga `order_kepler_tickets` (UNIQUE por documento) + diferencia por renglón. Candado con prueba negativa. | MCP.1 |
| **MCP.5** | **Pescar pedidos y guía de carga**: el repartidor/vendedor toma sus pedidos en el celular; la cajera imprime la guía (PDF) para firma. | MCP.4 |
| **MCP.6** | **Entregar en el celular**: al abrir el pedido se despliegan los documentos de Kepler del cliente, se elige el entregado, conformidad (completo / diferencia / no se pudo). **Sin CFDI ni stock.** | MCP.4 + MCP.5 |
| **MCP.7** | **Liquidación contra la guía**: pantalla de caja, esperado vs entregado, arqueo, diferencia con nombre; documentos no entregados señalados para Kepler. Extiende `rider_liquidations`. | MCP.6 |
| **MCP.8** | **El vendedor ve el avance** y **avisos que sí llegan** (hoy dependen de `users.warehouse_id`, 1 de 6 almacenistas). | MCP.1 |
| **MCP.9** | **Indicadores**: entregado a tiempo, horas captura→entrega, diferencia pedido↔cobrado por vendedor y producto, diferencias de liquidación. | MCP.7 |

**MVP = MCP.1 → MCP.2 + MCP.4 → MCP.6**: la sucursal ve sus pedidos y el repartidor liga el
documento al entregar. **MCP.7** (liquidación) es el que retira el papel de la tira de ingresos.

---

## 4. Decisiones

**Respondidas por Francisco (2026-10-08):**

| # | Decisión |
|---|---|
| **D1** | El pedido **se cobra en Kepler**: levantado y surtido en la Suite, cobro con documento de Kepler a nombre del cliente, conformidad en la Suite. *(Corrige la primera respuesta, "vive sólo en la Suite".)* ⚠️ **Enmienda propuesta (Francisco, 2026-12-05):** el cobro sigue en Kepler, pero el ticket y su factura no fiscal **los escribe la Suite** con un botón de la cajera al terminar la revisión — [anexo TK](FASE_MCP_ANEXO_TK_TICKET_EN_KEPLER_2026-12-05.md), ADR-132 ⏳ (lo firma Edgar). Mientras no se firme y encienda, rige la D1 original. |
| **D2 / D6** | **El repartidor o el vendedor** entrega y, en su celular, **elige el documento de Kepler** que está entregando. No se necesita que la cajera anote el `PD-` en Kepler. |
| **D3** | Los 27 vencidos se muestran y la sucursal decide. |
| **D4** | La mesa la opera **el encargado de cada sucursal**, dentro de `/almacen/pedidos`. |
| **D5** | **Se surte en cuanto el pedido está en la Suite** (orden de llegada). |
| **D7** | Cliente nuevo → **embudo de altas de clientes** en la Suite (manual o PDF); el pedido no se surte hasta que esté dado de alta. **Módulo aparte** (§6). |
| **D8** | La cajera **imprime la guía de carga** y **el repartidor la firma** como constancia de lo que se lleva. |
| **D9** | **El que entrega cobra al cliente y liquida al cajero contra la guía.** Se retira la tira de ingresos reimpresa y firmada. |

| **D10** | Pedido **no entregado** → **se deja para otro día** con el mismo documento de Kepler (vuelve a salir en otra guía). Si tampoco se logra, en Kepler se aplica **devolución de mercancía y nota de crédito** al documento. La Suite lo señala y lo sigue; la devolución y la NC se hacen en Kepler. |
| **D11** | El repartidor cobra **en efectivo y por transferencia**. La liquidación separa las dos. |
| **D12** | Un repartidor **sí lleva repartos de varias rutas**, pero **cada ruta lleva su propia guía**. La guía es por (ruta, día, repartidor); un repartidor puede firmar varias guías el mismo día. |

**Respondidas por David (2026-11-20, MCP.28–30, sobre una maqueta navegable):**

| # | Decisión |
|---|---|
| **D13** | El buscador de pedidos busca **global** (folio, cliente, productos, monto) y **por palabras**, en los últimos **60 días**, cancelados y entregados incluidos. |
| **D14** | El **supervisor** ve en el buscador los pedidos de su equipo, **sólo para consultar**: los cambia quien los levantó. |
| **D15** | El día de entrega se cambia con el **calendario libre** desde hoy, **domingos incluidos** («en ocasiones sí trabajan en domingo»), con **motivo obligatorio** y en el **mismo guardado** que los productos. |
| **D16** | Un pedido en dos sucursales se mueve **entero** (opción A de la maqueta). |

**Respondidas por David (2026-11-24, MCP.31–35):**

| # | Decisión |
|---|---|
| **D17** | En **Revisión de pedidos** (caja) se quita «Está bien»: **un escaneo marca bueno el renglón entero**, cualquiera que sea la cantidad (David eligió esto sobre «cada escaneo suma»; queda dicho que así no se cuenta pieza por pieza). Lo que faltó se corrige y, al traerlo, se escanea para pasar a bueno. |
| **D18** | La **etiqueta del pedido** (QR + código de barras + folio + cliente) sale en la **impresora de tickets** (80 mm), la misma para el surtidor (al terminar en Surtir) y la cajera (en Revisión). Corregida por David el 2026-11-24 al verla impresa: antes el surtidor la mandaba a la TSC («cada quien en la suya»). |
| **D19** | El **lector pedido-entrega** va en la **app del vendedor** (cámara) **y en la Suite** (Revisión y Surtir, con el escáner de mano). |
| **D20** | **Pasar a venta**: sólo las cotizaciones de la **app del vendedor** (las de telemarketing van a Kepler por COT.7, decisión de Edgar). Un toque **pide el día y manda el pedido** al surtidor. |
| **D21** | Al pasar a venta, **el precio es el de hoy** («que los precios estén actualizados»); se enseña contra lo cotizado antes de confirmar. |
| **D22** | El catálogo de cotizar enseña la **existencia** de la sucursal. |
| **D23** | El **QR de la etiqueta abre el pedido en la cámara de CUALQUIER celular**, con o sin usuario, y **con montos**: almacén, caja, vendedor, chofer y cliente (David, 2026-11-25: «quiero que funcione para todos sin excepciones»; aprobado por Edgar, comunicado por David). La autoridad es una liga **firmada que vence a los 30 días**. Advertencia dicha a David: la liga es una llave al portador; quien vea la bolsa ve lo que compró ese cliente y cuánto. |

**Respondida por Edgar (2026-12-14, MCP.66, propuesta de Francisco):**

| # | Decisión |
|---|---|
| **D24** | La vendedora **puede cancelar desde su app con el surtido empezado sólo si** el surtidor avisó «no hubo nada» (MCP.27), el surtido no se cerró y el pedido no tiene documento en Kepler. Todo lo demás de la regla de MCP.18/MCP.21 queda igual, y el motivo sigue obligatorio, ya marcado en «No hay lo que pidió». Opción A de tres; se descartaron B (que lo cancele Comercial: ya puede y no lo hizo en 0 de 32) y C (que el aviso cancele solo: contradice MCP.27). Detalle en §6.12. |

**Respondidas por Edgar (2026-12-15, MCP.49 y MCP.50, pedido de David):**

| # | Decisión |
|---|---|
| **D26** | Se abren **las dos**: primero R1 (en Revisión, elegir la unidad del producto que reemplaza) y después R2 (contar el mismo producto en otra unidad). **Condición: primero MCP.46**, que el 2026-12-14 estaba probado sólo en la máquina de David y no en `main`; se sube, lo usa una cajera en su equipo y después arranca la R1. La unidad y el factor los pone el servidor desde el catálogo, también para el «cambiar por otro producto» de MCP.46. Detalle en §6.13. |
| **D27** | En la R2 **no** se pone más de lo que faltó: hasta lo que faltó, hacia abajo, con `topeEnUnidad` como en Surtir; lo de más va por «Se queda con lo de más» (MCP.46). El precio del selector dice si lleva impuestos (medido antes de que lo vea una cajera; sin medir, no muestra precio). |

Decisiones de implementación de Claude (anunciadas a David el 2026-11-24): los productos sin código de barras
conservan «Marcar bien a mano» (sin eso el pedido no se podría terminar); el código de barras del pedido codifica
sólo números (`99` + año + folio a 6) porque el folio completo no cabe en 32 mm, y el QR lleva el folio completo;
la existencia de cotizar sale de la **misma lectura** que «Tomar pedido»; pasar a venta **no se frena** si falta
existencia (ADR-115: el vendedor captura sin bloqueo).

Todas las decisiones de diseño están tomadas. Lo que queda abierto es de implementación (§4.1).

### 4.1 Pendientes de implementación (no bloquean el arranque)

| # | Qué | Para qué sprint |
|---|---|---|
| ~~**I1**~~ | ✅ **Resuelto 2026-10-10 (MCP.7.1):** la NC / devolución (U-A-21 / U-A-25) se aplica a la factura del ticket (U-D-5 / U-D-12) y se liga por los campos de documento origen de `kdm1`. Ver §6.7 y `docs/ERP_KEPLER.md` §3.d. | MCP.7 |
| ~~**I2**~~ | ✅ **Resuelto por Francisco (2026-10-08): máximo 2 reintentos** — *"sólo 2 entregas más, se empieza a maltratar la mercancía"*. El pedido sale la primera vez y puede salir 2 veces más; si al 3er intento no se entrega, va a devolución + NC en Kepler. Constante `MAX_REINTENTOS_ENTREGA = 2` en el motor. | MCP.7 |
| ~~**I4**~~ | ✅ **Resuelto (MCP.4.1, 2026-10-08): Morelia Madero cobra en Kepler como 07** (confirmado por Francisco). Medido: `MD-32` se dio de **baja** el 2026-09-11 y lo reemplazó el almacén `07` "Morelia Madero" (`kepler_code = '07'`), así que los pedidos nuevos ya caen solos en la 07. Para los 7 viejos que apuntan a `MD-32`: mig `20261008040859` le escribe `kepler_code = '07'`, y la mesa busca por la sucursal Kepler del almacén (`kepler_code`) y recorta el alcance **por sucursal**, no por almacén vivo (antes los escondía al encargado). Simulado en prod: PD-00028 con 3 posibles y PD-00032 con 2; los otros 5 son de clientes sin clave → *Esperando alta*. | MCP.4 |
| **I3** | Comprobante de transferencia: ¿basta la referencia capturada, o se pide foto? Su cruce con el banco es de la Fase CB, no de ésta. | MCP.7 |

---

## 5. Riesgos y lo que se hereda

- **Doble venta** si la entrega reusa el `fulfill` de hoy (CFDI + stock). Transición propia (§2.5).
- **Documento equivocado elegido en el celular**: UNIQUE por documento, diferencia visible en la mesa
  y en la liquidación, y el encargado puede corregir la liga.
- **Frescura del ODS**: un documento recién emitido puede tardar en verse; el celular declara la
  hora del dato en lugar de decir "no hay".
- **Sin señal en ruta**: elegir el documento necesita datos frescos. Precargar los documentos de los
  clientes de la guía al pescar los pedidos (los de ese día ya existen porque se cobraron antes de
  salir) y guardar la selección para subirla al recuperar señal.
- **Inventario**: la preventa no aparta (Fase SU §3.2); al surtir puede faltar.
- **Árbol compartido**: GP.3b está en vuelo en otra sesión; MCP.3 se coordina con ella.
- **Dos caminos para mover la entrega (2026-11-20):** el de la tarjeta (MCP.29) revisa D1, pide motivo y deja
  historia; el botón «Mover» de Carga (`PATCH /commercial/orders/:id/delivery-date`) no hace nada de eso y puede
  mover un pedido que el surtidor ya tomó. **Dueño: el PM (Edgar)** decide si Carga pasa por la misma regla o se
  retira el botón; no se tocó en MCP.29 para no salir de su alcance.

## 6. Estado de implementación

### 6.1 MCP.1 + MCP.4 — backend (🧪 en código, 2026-10-08)

| Pieza | Dónde |
|---|---|
| Contrato | [`libs/contracts/src/http/warehouse-presale.contract.ts`](../../../libs/contracts/src/http/warehouse-presale.contract.ts) |
| Motor puro (etapa, semáforo, bloqueo de liga, comparación por renglón) + 22 pruebas | [`libs/commercial/src/lib/presale-control/`](../../../libs/commercial/src/lib/presale-control/) |
| Endpoints | `GET /warehouse/presale` · `GET /warehouse/presale/:id` · `GET :id/candidates` · `POST :id/link` · `POST :id/unlink` |
| Migración | `20261008012420_mcp4_order_kepler_documents.js` (RLS forzado, prueba negativa de la llave dentro) |

**Permisos (sin claves nuevas, sin re-login):** ver = `ALMACEN_PEDIDOS_VER` (el del tablero de GP);
ligar/desligar = `COMMERCIAL_PICKING_GESTIONAR` (lo tiene el encargado de sucursal).

**Verificado:**
- `tsc` de la API sin errores · `lint:boundary` ✅ · `check:sql-backticks` ✅ · `check:provenance` ✅.
- 24 pruebas del motor; la regla "clave de otra sucursal" se rompió a propósito y su prueba se puso roja.
- La consulta principal corrida **contra prod en solo lectura** (con la tabla de ligas sustituida por
  una vacía, porque aún no existe allá): **27 pedidos en 147 ms**, ~100 ms por sucursal para contar
  documentos posibles; Yurécuaro da 1/1/1/1/1 posibles y 4 y 2 en PD-00057/PD-00059, igual que la
  medición a mano.

**Hallazgos de la validación:**
- **16 de los 27** pedidos son de clientes **sin clave de Kepler** → quedan en *Esperando alta*.
- La clave de Kepler es **por sucursal**: se exige que la del cliente coincida con la del pedido.
- Morelia Madero: ver **I4**.

### 6.2 Revisión independiente antes del PR (2026-10-08)

Un revisor con ojos frescos leyó el diff completo. Lo que se arregló:

| # | Hallazgo | Arreglo |
|---|---|---|
| 1 | Las vistas `analytics.erp_sale_tickets` / `_lines` **no tienen RLS**: otro tenant con la misma clave de cliente podía ver y ligar tickets de Mega Dulces | `tenant_id = ?` en TODA lectura de esas vistas |
| 2 | Una liga en un pedido que luego se canceló **bloqueaba el documento para siempre** | Desligar se permite también en `cancelled`; al ligar, la liga colgada de un pedido cancelado se libera con autor y motivo; "ocupado" ya no cuenta los cancelados |
| 4 | Filtrar por `folio_digital` (concatenación) no usa índice | Se filtra por sucursal + prefijo + folio: **82→10 ms** la cabecera y **436→9 ms** los renglones (medido en prod) |
| 5 | La comparación usaba el precio de lista y Kepler cobra el precio con descuento | Precio del pedido = `line_subtotal / quantity` |
| 6 | La migración no ponía `lock_timeout` sobre `orders` | `SET LOCAL lock_timeout = '3s'` |
| 7 | La prueba negativa podía dar verde por la llave del PEDIDO | Elige pedidos sin liga y sólo acepta `ux_okd_documento_vivo`; además fija `app.tenant_id` por el RLS forzado |
| 8 | Un borrador se podía consultar por id | El camino por id filtra `confirmed/fulfilled/cancelled` |
| 9 | El tope de 30 candidatos se aplicaba antes de ordenar | Se leen 100, se ordenan por productos en común y se devuelven 30. En prod, PD-00057 (4 candidatos) queda con el correcto primero: comparte 1 de 1 producto, los otros 0 |
| 10–14 | Ventana de posibles sin tope, recorte silencioso a 500, 400 sin usuario, candado antes del alcance | Ventana de 60 días; `truncated`; 401; alcance antes del `FOR UPDATE` |

**Refutado con medición:** el hallazgo 3 decía que un ticket cancelado en Kepler se ofrecía como
candidato y proponía filtrar `kdm1.c43 = 'C'`. En los tickets de caja (`U-D-10`) **no existe ningún
`C` en 30 días**: ahí `c43` es el estado de **facturación** (`F` 85,838 · `N` 962 · `R` 33 · `A` 15;
ver `ERP_KEPLER.md`). La cancelación de un ticket de caja **no está decodificada**: queda **declarada**
(I5) en vez de inventar un filtro.

| # | Pendiente | Para |
|---|---|---|
| **I5** | Decodificar cómo se ve en `kepler_ods` un ticket de caja cancelado, para no ofrecerlo como candidato. | MCP.4 |

**NO verificado (declarado):** no se levantó la API (regla del proyecto), así que no hay prueba HTTP
de los 5 endpoints; ligar/desligar no se probó contra una base porque la tabla todavía no existe en
prod y prod es de solo lectura para esta sesión.

**Para desplegar:** aplicar la migración `20261008012420` en prod **antes** del código (sin la tabla,
la lista responde 500) · redeploy api.

### 6.3 MCP.2 — pantalla del encargado (🧪 en código, 2026-10-08)

Pestaña **Preventa** junto al Tablero de Kepler en Almacén › Pedidos (`/almacen/pedidos/preventa`).
Mismo permiso del tablero (`ALMACEN_PEDIDOS_VER`); ligar y corregir exigen `COMMERCIAL_PICKING_GESTIONAR`.
Superuser y Guillermo no son `isAdmin` en el frente (rol principal `direccion`), pero su mapa de
permisos incluye el de `superadmin`: ven y operan la pantalla.

Revisión independiente: 12 hallazgos, todos corregidos — las respuestas de un pedido anterior ya no
pisan el panel del nuevo (peticiones canceladas al cambiar de pedido; las acciones de ligar no se
cancelan, sólo dejan de pintar), la lista recargada descarta respuestas viejas y vuelve a leer el
panel si el pedido cambió por fuera, se limpian filtros que dejaron de existir, el total cobrado
declara los documentos sin total en vez de sumarlos como 0, y ajustes de accesibilidad.

**Verificado:** `nx build view` · eslint · compuertas de plantillas, tokens, tablas, teclado,
búsqueda, estilos y animación · 54 pruebas de pestañas y guards. **No verificado:** el navegador.

### 6.4 MCP.5 — pescar pedidos y guía de carga (🧪 en código, 2026-10-08)

| Pieza | Dónde |
|---|---|
| Celular | `apps/vendor` — `/rider/llevar` (botón **Llevar** en la barra del repartidor) y `/vendor/llevar` (acceso en **Mi día**) |
| Caja | `apps/view` — Almacén › Pedidos › **Guías de carga** (`/almacen/pedidos/guias`) |
| API | `GET /field/presale`, `POST /field/presale/load`, `POST /field/presale/unload` · `GET /warehouse/presale-guides`, `POST /warehouse/presale-guides/:id/print` |
| Tablas | `commercial.load_guides`, `load_guide_orders`, `load_guide_sequences` (mig `20261008041458`) |
| Permiso | `PREVENTA_GUIAS_GESTIONAR` (mig `20261008041459`), derivado de quien tiene el arqueo de caja |

**Decisiones de diseño, con lo medido:**
- **No se reusaron** `logistics.delivery_guides` (cuelga de embarques y choferes de flota) ni
  `commercial.home_deliveries` (su entrega factura y mueve inventario; la preventa se cobra en Kepler).
- **Quién ve qué en el celular.** El repartidor ve por el alcance de su rol (`repartidor` = todas).
  El vendedor sólo lo que él levantó: medido, **13 de 19** `vendedor_ruta` no tienen sucursal en su
  ficha y con el alcance no verían nada.
- **Una guía ABIERTA por (repartidor, sucursal, ruta, día)** (llave `ux_load_guides_abierta`). Al
  imprimirse se congela (`snapshot`) y lo que se pesque después va en una guía nueva.
- **La cajera no tenía ninguna clave de pedidos** (sólo el arqueo): permiso propio repartido a los
  roles que ya cuentan la caja.
- El PDF usa `AnexoVentaService.renderPdf` (el Chromium compartido), con las dos firmas: quien recibe
  la carga y quien la entrega en caja. El importe por pedido es el del documento de Kepler si ya
  está ligado; si no, el del pedido.
- **Pescar no entrega, no factura y no mueve inventario.**

**Probado:** las 4 migraciones de la fase con `up()` real en el Postgres de Docker, dos veces
(idempotencia), dentro de una transacción deshecha; y una prueba de integración de punta a punta
contra Postgres (pescar, rechazo de doble pesca, quitar, imprimir, reimprimir, nueva guía después
de imprimir, la mesa en **En ruta**), también deshecha. Esa prueba encontró dos defectos que ya se
corrigieron: Knex acumulaba instrucciones al reusar el constructor de esquema, y la reimpresión
devolvía el contador anterior. La de MD-32 chocaba con la llave única si MD-32 seguía vivo.

**Revisión independiente (13 hallazgos, todos atendidos):**
- **Crítico — quitar mientras se imprime:** `descargar` ahora toma el MISMO candado de la guía que
  `imprimir`; antes un pedido podía quedar en el papel firmado y libre a la vez.
- **Pedido cancelado después de pescarlo:** al imprimir sale de la guía (renglón `quitado` con
  motivo) y no se suma.
- **Lo no entregado ya no queda atorado:** nueva acción de caja **"Regresó sin entregar"** (con
  motivo) en guías impresas → renglón `regreso` y el pedido vuelve a "Para llevar" (D10). El conteo
  de reintentos para la regla de 2 (MCP.7) sale de esos renglones.
- **Guías abiertas de días anteriores** siguen en el celular y en la caja hasta imprimirse.
- **El PDF se genera dentro de la transacción:** si falla, la guía no queda impresa.
- **Modo god por rol complementario** (superuser, guillermo_lopez): se resuelve en el controlador
  con los roles frescos y no pasa por `ScopeService`, que sólo mira el rol principal.
- **La caja traduce su alcance a la sucursal Kepler** (`32` → `07`), igual que la mesa.
- **El filtro de "para llevar" va en el SQL** (sin guía viva y con cliente dado de alta), antes del
  tope de filas; por ids no hay tope.
- **Candado después del alcance** al pescar e imprimir; textos que decían algo falso corregidos;
  la clave nueva no se escribe en roles de administrador (entran por modo god); `piso_tienda`
  también la recibe porque también hace arqueo.
- **Declarado sin cambiar:** `COMMERCIAL_ORDERS_FULFILL` lo tienen roles que no reparten
  (marketing, telemarketing, etc.); con él sólo ven los pedidos que ellos mismos levantaron.

**No probado:** HTTP de los endpoints, el PDF real con Chromium, la concurrencia real entre dos
sesiones (el candado se razonó y se revisó, la prueba integrada corre en una sola transacción) y
las pantallas en el navegador.

### 6.5 MCP.6 — entrega de conformidad en el celular (🧪 en código, 2026-10-08)

**Qué hace (D2, D9, D10):** en una guía **ya impresa** (firmada), cada pedido tiene **Entregar**.
El celular trae el pedido, sus renglones y los documentos de Kepler del cliente: primero el que ya
ligó la caja, si lo hay, y si no el que comparte más productos con el pedido. El repartidor elige
el documento que entrega, dice si fue **completo** o **con diferencia** (con nota) y cuánto cobró
en **efectivo** y en **transferencia** (con referencia). El efectivo se propone con el total del
documento, y si lo cobrado no cuadra la pantalla avisa, pero no bloquea: puede haber una diferencia
real. **No se pudo entregar** (con motivo) saca el pedido de la guía y lo deja para otro día.

**Dónde vive:** todo en el renglón de la guía (`commercial.load_guide_orders`): `status
'entregado' | 'no_entregado'`, `delivered_at/by`, `delivery_outcome`, `delivery_note`,
`cash_amount`, `transfer_amount`, `transfer_ref`. Mig `20261008141401`, con CHECK por estado
(entregado ⇔ campos de entrega; quitado/regreso/no_entregado ⇔ `removed_*`), pago sin negativos y
con referencia si hay transferencia, nota obligatoria con diferencia, índice único de un solo
entregado por pedido, y prueba negativa dentro de la migración.

**⛔ Lo que NO hace, a propósito:** no pasa el pedido a `fulfilled`. El reintento de CFDI (FE.5)
factura todo pedido `fulfilled` sin UUID cuyo cliente tenga datos fiscales, y `fulfill()`
descuenta `commercial.stock`: las dos cosas ya ocurrieron en Kepler. La mesa deriva **Entregado**
del renglón (`etapaDe` con `entregado_en_guia`), y lo entregado sale de "para llevar" y de la
ventana de abiertos.

**La liga desde el celular:** el mismo `ligarDocumento` de la mesa con origen `celular`. Si es el
mismo documento que ya estaba ligado no hace nada, y si el pedido trae **otro** documento
responde 409 (eso se corrige en la mesa, no en la calle).

**Revisión independiente (15 hallazgos; 14 atendidos):**
- **No se entrega un pedido cancelado:** la entrega lee el estado del pedido con candado y exige
  `confirmed`, también cuando el documento ya venía ligado de la mesa.
- **Carrera con la mesa:** entregar y "no se entregó" toman el candado del PEDIDO y luego el de la
  guía (mismo orden que pescar). Con el pedido entregado, la mesa ya **no liga ni desliga**, y
  `cancel()` de pedidos se niega (va por devolución + NC en Kepler). El renglón guarda el
  documento entregado (`delivered_folio_digital`): el cobro queda atado a ése.
- **Guías impresas de días anteriores** con pedidos sin entregar siguen en el celular.
- **Sin preselección a ciegas:** se marca el documento sólo si ya está ligado, si es el único o si
  comparte productos con el pedido; los importes empiezan vacíos y hay un atajo "Cobré el total".
  Con documento ligado sólo se ofrece ése.
- **Reintento seguro:** repetir la misma entrega (falla de red) responde bien; lo contrario, 409 claro.
- **Documento que todavía no llega al ODS:** el texto pide NO marcar "no se pudo entregar".
- **Lo que volvió sin entregarse** (`no_entregado` y `regreso`) sigue en la guía con su motivo,
  tachado y fuera del total; la caja ve la referencia de la transferencia.
- **Topes** de largo y de importe en servidor e inputs (antes daban 500); `down()` reversible con
  datos (convierte a `regreso`, declarado destructivo); foco, Escape y `inert` en la hoja.
- **Declarado sin cambiar:** `detalleCampo` relee el pedido dos veces (costo, no error).

**Declarado, sin cambiar:** "Por entregar" de `apps/vendor` (lee `confirmed`) sigue mostrando los
pedidos entregados en guía; la conformidad no lleva firma del cliente; se aceptan importes en cero
(entrega a crédito o pagada antes). La regla de dos intentos y la liquidación son MCP.7.

### 6.6 MCP.7 — liquidación contra la guía (🧪 en código, 2026-10-10)

**Qué hace (D9, D10, D11, I2):** en **Almacén › Pedidos › Guías de carga**, la sección **Por
liquidar** agrupa las guías impresas por quien entregó. **Liquidar** abre el panel:
- **Lo que se espera:** documentos de Kepler entregados, transferencias declaradas (cada una con
  su referencia), efectivo declarado y *documentos − lo declarado*.
- **Efectivo contado:** arqueo por denominación (el catálogo compartido de `libs/contracts`).
- **Cuadre:** contado contra declarado. La nota es obligatoria si no cuadra, **o** si hay
  `unexplained_difference`: lo que Kepler cobró en un pedido entregado «completo» y nadie declaró
  (un «con diferencia» ya trae su nota por pedido).
- Al confirmar sale el **comprobante en PDF** (`LQP-AAAA-NNNNN`) para que lo firmen los dos;
  sustituye la tira de ingresos reimpresa. Se reimprime desde su foto, marcado REIMPRESIÓN.

**No se liquida:** con pedidos en camino; con un pedido cancelado después de imprimir (se ve en la
guía y la caja registra su regreso); si los renglones crudos de la guía no coinciden con lo que
muestra la mesa; si quien liquida es quien entregó (salvo modo god); o si lo declarado cambió
mientras se contaba (409, se recargan las cifras).

**Regla de reintentos (I2):** un pedido sale una vez y puede salir 2 veces más. Al tercer fallo
(`regreso` o `no_entregado`) ya no se puede pescar y la mesa lo marca «Devolución y NC en Kepler».
La constante vive en `libs/contracts` (`PRESALE_MAX_REINTENTOS`) para que motor y pantallas lean
el mismo número.

**⛔ Desviación del plan (§2.4):** no se extendió `commercial.rider_liquidations`. Su esperado sale
de `commercial.payments` (la preventa no escribe ahí), su llave es un corte por repartidor y día (y
puede haber dos vueltas) y la cajera no tiene su permiso. Se calcó su patrón en
`commercial.load_guide_liquidations`. Protege `PREVENTA_GUIAS_GESTIONAR`, el permiso que ya tiene
la caja.

**Revisión independiente:** 2 altos (pedido cancelado escondido que dejaba liquidar en camino; cobro
de Kepler no declarado que salía «cuadra») y 9 medios (total del documento entregado y no de la
liga actual, liquidar parte de las guías, rezago y orden de la lista, reimprimir una guía liquidada,
vista previa vieja, autoliquidación, ventana bloqueada, panel atascado en error, índice de
fallidos), todos atendidos.

**Comprobante (pedido de Francisco, 2026-10-10):** arriba los **pendientes** (regresan a la
sucursal: motivo y valor de lo que regresa —el documento de Kepler o, si aún no hay, el total del
pedido, marcado—) y abajo los **entregados y liquidados**, cada bloque con su subtotal.

**Pendiente:** revisar cada transferencia contra el banco queda para la conciliación bancaria (I3).

### 6.7 MCP.7.1 — el pedido se cierra con la nota de crédito de Kepler (🧪 en código, 2026-10-10; resuelve I1)

**Qué hace:** cuando Kepler aplica devolución / nota de crédito al ticket del pedido, la mesa lo ve
en vivo y el pedido pasa a la etapa nueva **Devuelto con NC** (cerrado, sin semáforo, ya no se
puede llevar). El detalle muestra la nota, su factura, fecha, importe y motivo; el total «cobrado en
Kepler» de la mesa es neto de notas.

**Decode (medido en prod, solo lectura):** Kepler no aplica la nota al ticket sino a la **factura
que nace del ticket** (U-D-5 fiscal / U-D-12 CONTADO), y la nota (U-A-21 / U-A-25) apunta a esa
factura. La cadena va por los campos de documento origen de `kdm1` (`c36`–`c39`). Detalle,
cobertura y testigo en [`docs/ERP_KEPLER.md` §3.d](../../ERP_KEPLER.md).

**Decisiones de Francisco (2026-10-10):**
- **Sólo se cierra si la nota cubre TODO el ticket** (tolerancia de centavos). Una nota parcial se
  muestra («NC parcial $X de $Y») y el pedido sigue abierto.
- **Notas sin documento origen no se adivinan.** La mesa pide hacerlas **desde la factura del
  ticket** en Kepler para que se liguen solas.

**Cómo se lee:** `analytics.erp_ticket_credit_notes(sucursal[], caja[], folio[])`, una función de
solo lectura (mig `20261010042824`) derive-no-copy sobre `kepler_ods`: recibe el lote de tickets y
busca primero sus facturas (97 ms por 300 tickets; como vista, ~1 s). Sólo cuentan las notas del
mismo cliente y con fecha posterior al ticket.

**Declarado:** un pedido devuelto sigue `confirmed` en `orders` (no se toca, igual que la entrega),
así que permanece en la lista de la mesa como «Devuelto con NC»; el marcador de factura cancelada se
supone `c43='C'` (no medido); los tickets con más de una factura hija suman todas sus notas.

### 6.8 MCP.3 + MCP.8 — surtido al llegar, pedido por pedido, y avance para la vendedora (🧪 en código, 2026-10-14)

**Pedido de David (2026-10-14):** el surtidor de cada sucursal recibe en vivo los pedidos de preventa
de SU sucursal, separados por día; al tocar el aviso del pedido de hoy se le abre para surtirlo;
confirma si hubo todo o manda un reporte con lo que sí hubo a la vendedora. La vendedora monitorea
sus pedidos: si ya los tomó el surtidor, y cuál se cobró en Kepler.

**Decisiones de David:** (1) lo que no hubo **se quita del pedido y el total se recalcula**; (2) el
pedido registra **quién lo surtió y la hora en que tocó «Empezar a surtir»**.

**Qué se construyó:**
- **Bandeja del surtidor** `/almacen/surtir-preventa` (permiso `COMMERCIAL_PICKING_VER`; empezar y
  cerrar `COMMERCIAL_PICKING_GESTIONAR`, que es lo que trae el rol `surtidor`). Pestañas Hoy /
  Mañana / Próximos; lo vencido va en Hoy con sus días de atraso; dentro del día, por llegada (D5).
  Se refresca sola (20 s mientras se ve) y el aviso en vivo `order_to_pick` la adelanta. El aviso de
  la campana lleva `data.route` con `?pedido=`, así que tocarlo abre el pedido.
- **Surtido por pedido** en `commercial.presale_picks` (mig `20261014095517`): quién empezó y a qué
  hora, quién cerró, `outcome` completo / con faltantes y el reporte congelado (lo que se quitó, lo
  que se ajustó, total antes y después). Un pedido se surte una vez (UNIQUE); sólo quien empezó lo
  cierra; el CHECK de cierre lleva prueba negativa en la migración.
- **Lo que no hubo se quita**: `CommercialOrdersService.recortarTrasSurtido` borra los renglones en
  cero y recorta los parciales **en la misma transacción** del cierre, re-tarifica con el motor (el
  precio de Kepler depende de la cantidad) y suelta `erp_gross_total` si el motor no puede. Sólo para
  preventa confirmada (no aparta inventario). Si no hubo NADA, no se cierra: se pide cancelarlo.
- **Coexistencia con las olas**: el pool de la consola excluye lo que ya se surte por pedido, y la
  Mesa muestra *En surtido* al empezar y *En caja* al cerrar (`etapaDe` con `pick`).
- **Aviso en vivo**: además de `identity.users.warehouse_id`, ahora alcanza a quien tiene la clave
  de la sucursal en `warehouse_code` (la que usa el alcance y la que tienen llena los surtidores).
- **«Mis pedidos»** en `apps/vendor` (`/vendor/mis-pedidos`, con globito de reportes sin ver): la
  línea de tiempo por pedido y el reporte. Avisos a la vendedora en vivo (`presale_pick`) y por push.

**Cobrado en Kepler — se detecta, no se liga.** D2/D6 dicen que la liga pedido↔documento la hace
quien tiene la mercancía en la mano, no un algoritmo. Para que la vendedora vea «cobrado» sin romper
eso, la pantalla **detecta** el cobro y lo muestra como *por confirmar*: un solo ticket del cliente,
del día en que se terminó de surtir o después, sin liga a otro pedido y con todos los productos que
quedaron. Si dos tickets cumplen (el cliente compró dos veces), no se adivina. La detección consulta
el ODS por pedido, así que se limita a los 12 más recientes con surtido cerrado.

**Declarado / fuera de alcance:**
- El motor de GP («Tomar siguiente») sigue armando sólo Kepler: la preventa se surte por este camino.
- No hay checado de la preventa (la etapa *En caja* sale del cierre del surtido, no de un checado).
- La pantalla de la vendedora no escucha el socket: se refresca por sondeo y por el push.
- Aplicar la migración en prod **antes** de desplegar (el código lee la tabla).

### 6.9 MCP.28 + MCP.29 + MCP.30 — buscar pedidos y mover el día de entrega (🧪 en código, 2026-11-20)

**Pedido de David (2026-11-20):** «vamos a agregar un buscador en la sección de pedidos, porque normalmente
llega a haber problemas y tenemos que buscar algún pedido pasado o del día… hazlo tokenizado»; «al modificar el
pedido, que no sea sólo en productos sino también en fechas»; y «hay otra sección donde hay pedidos, agrégale
también un buscador» (Por entregar). Los problemas, en sus palabras: «el cliente dice uy ese día no estoy, no
quiero ese producto, cosas así». Maqueta navegable aprobada antes de construir (local, fuera del repo).

| Capa | Estado | Verificado contra / Prueba |
|---|---|---|
| C0 | no aplica | Sin vista ni migración. La historia del cambio de día va en `order_status_history` (`confirmed → confirmed`, el CHECK lo permite) con `snapshot.delivery_date {from,to}` |
| C1 | 🧪 | `reagendar.engine.ts` (≥ hoy en México, domingos sí) 6 casos; `justificantes.engine` acción `rescheduled` +2 (uno negativo); `smart-search` opción `wholeWordUpTo` +3 (sin la opción, el SQL de siempre); `buscar-pedidos.spec.ts` 5 |
| C2 | 🧪 · prueba real NO MEDIDA en local | `GET /vendor/presale-status/search`, `?q=` en `GET /commercial/orders`, `requested_delivery_date` en `POST /orders/:id/modify`. `buscar-y-reagendar.it.spec.ts` (10 casos, código real como `app_runtime`, payload de `VendorService.modificarPedido`): **se saltó en local** (la base local estaba apagada); la corre el paso de integración del CI |
| C3 | 🧪 · sin validación visual | `vendor-mis-pedidos.buscar-fecha.spec.ts` 8 y `vendor-pending.buscar.spec.ts` 4; módulo vendor 458/458; un sabotaje (quitar «sólo si es tuyo») salió en rojo. `check:pantalla` **no cubre `apps/vendor`** (su raíz es `apps/view`): no medido por compuerta |
| C4 | ⬜ | Sin migración. Falta PR, CI, despliegue y verlo en prod desde el menú |

**Lo que cambia:** ver `docs/MODULOS/vendedor-mis-pedidos.md` (2026-11-20). En corto: buscador por palabras en
Mis pedidos (60 días, todos los estados, el supervisor también ve lo de su equipo sólo para consultar); «Día de
entrega · Cambiar» en la tarjeta, que se guarda con el mismo «Guardar cambios» y un motivo, sin reabrir el pedido y
moviendo el grupo entero; buscador de pedidos en Por entregar contra el servidor, y el aviso «Se muestran los 200
más recientes de N».

**Declarado / fuera de alcance:**
- El botón «Mover» de Carga (`PATCH /orders/:id/delivery-date`) sigue igual: no revisa D1 ni pide motivo (§5).
- Un día movido junto con «Agregar otro producto» se rechaza («guarda primero el día»).
- La búsqueda de Por entregar va por `/api/commercial/orders/**`, que el service worker guarda con `freshness`
  (8 s): con señal muy lenta podría mostrar la respuesta guardada de la misma búsqueda. Sin señal no pregunta: lo dice.
- NO MEDIDO: cuántos pendientes hay de verdad detrás del «200 por entregar» de la captura de David; si los cancelados
  y entregados desaparecen de la lista del día en prod (leído en el código: `diasCerrados: 0`).
- **Revisión independiente (agente verificador, 2026-11-20): 8 afirmaciones, 0 refutadas.** Corregido en el mismo PR:
  las líneas de tiempo de Comercial, Almacén y el **portal del cliente** pintaban la fila nueva como «Confirmado →
  Confirmado · motivo» sin decir el día — ahora el servidor la escribe «Cambió el día de entrega del … al … · motivo»
  (`razonDeHistoria`, en `getHistory` y en el detalle de la mesa); un pedido borrado daba «ya se entrega ese día»
  (ahora 404); faltaba `updated_by`; «#4» no encontraba nada (una palabra corta con signo va como pedazo).
  **Queda declarado:** el camino «productos + día» (reabre → re-agenda → mueve) no se ejerció contra una base real
  (necesita precios y existencia de verdad); `commercial.order_stock_notices` guarda la fecha vieja (hoy nadie lee
  esa columna); en ese camino la reapertura y el cambio de día tienen la misma hora y su orden en «Por qué cambió»
  puede salir al revés; con `group=true` la búsqueda de la lista sólo ve los renglones del principal (hoy nadie la
  llama así).

### 6.11 MCP.36 — el QR de la etiqueta abre el pedido en cualquier celular (🧪 en código, 2026-11-25)

**Pedido de David (2026-11-25), al probar la etiqueta con la cámara de su celular:** «cuando escaneen cualquiera de
los dos códigos debe MOSTRAR EL PEDIDO DE ESE CLIENTE», «para todos sin excepciones». Decisión D23 (§4).

**Por qué no funcionaba:** el QR guardaba sólo el texto `PD-2026-00039`. La cámara lo leía, pero un texto no abre
nada. Las **barras no pueden abrir nada desde la cámara del celular** (la del iPhone no lee CODE128; Lens sólo
muestra el número): siguen siendo para la pistola y los lectores de la Suite.

| Capa | Estado | Verificado contra / Prueba |
|---|---|---|
| C0 | no aplica | Sin tabla ni migración: la liga va firmada (mismo patrón que el enlace del estado de cuenta, `customer-deposits.service.ts`). La consulta pública, corrida contra el Postgres LOCAL en sólo lectura con un pedido real: 17 campos, 3 renglones, la suma de renglones = total |
| C1 | 🧪 | `pedido-etiqueta.spec.ts` 14: la liga se lee de vuelta, también con el teclado en español de la pistola; un folio que sólo aparece en la firma NO se lee; las etiquetas impresas antes (folio solo y barras) se siguen leyendo; `pasoDelPedido` dice lo que no conoce. **Sabotaje** (quitar la lectura de la liga) → rojo aquí y en la app del vendedor |
| C2 | 🧪 · arranque no verificado | `GET /api/commercial/etiqueta-pedido/firma/:folio` (`COMMERCIAL_PICKING_GESTIONAR` o `PREVENTA_GUIAS_GESTIONAR`, los de Surtir y Revisión) y `GET /api/commercial/pedido-publico/:folio?k=` (`@Public`, 30 por minuto). `pedido-etiqueta.service.spec.ts` 6: dominio público aunque se imprima desde la IP de la oficina; firma alterada, de OTRO pedido, vacía, de SESIÓN o vencida → 403; un pedido que no existe no se firma. **Sabotaje** (no comparar el folio de la firma) → rojo. Typecheck de `libs/commercial`: 0 errores en lo nuevo. No escribe en la base |
| C3 | 🧪 · sin validación visual en vivo | `/pedido/:folio`, pública (en `RUTAS_PUBLICAS`): cliente → paso → total y productos; un monto sin dato se dice «—». Surtir y Revisión imprimen con la liga; si no llega en 4 s, la etiqueta sale con el folio solo y lo DICE. Almacén + auth + interceptor 980/980; vendedor 11/11; `check:pantalla -- almacen` 39 → 39; `check:templates-types` OK. **Sabotaje** (quitar `pedido` de las rutas públicas) → rojo. El QR con la liga (254 caracteres), dibujado a 48 mm y 203 ppp, se lee idéntico |
| C4 | ⬜ | Sin migración. Falta PR, CI, despliegue y **escanear una etiqueta impresa** con un celular sin sesión |

**Decisiones de implementación de Claude:** la liga la arma el **servidor** con el dominio público
(`origenPublicoParaEnlace`): quien imprime está en la IP de la oficina, que no abre desde datos móviles. La firma usa
una **clave propia** derivada de la de sesión: una liga de etiqueta nunca sirve como sesión, ni una sesión como liga.
El folio va a la vista en la liga para que los lectores de la Suite lo sigan sacando. El QR pasa de 38 a **48 mm**
y con bordes nítidos, porque la liga lo hace más denso.

**Declarado / NO MEDIDO:** la impresión real y la lectura del QR impreso con la cámara de un celular; el arranque
de la API con los controladores nuevos (no se levanta el backend local); que el permiso de quien imprime esté
repartido en prod (no se midió hoy). Una etiqueta impresa ANTES de esto no abre con la cámara (se sigue leyendo con
la pistola); deja de importar en cuanto se entrega su pedido.

### 6.10 MCP.31 a MCP.35 — revisar escaneando, etiqueta del pedido, lector, pasar a venta y existencia al cotizar (🧪 en código, 2026-11-24)

**Pedido de David (2026-11-24):** en Revisión «quitar el botón de “sí está” por un método en donde lo que ya calificó
el surtidor y dejó listo lo va a jalar y lo va a escanear… y cuando le digan que algo falta pueda modificar y ya
después escanear para que pase por bueno»; «que se imprima un QR y uno de barras para que cuando el vendedor llegue lo
lea y sepa de qué es y para quién… lo pueden generar los surtidores y las cajeras… agregar el lector de
pedido-entrega»; «que las cotizaciones se puedan hacer pedido… con un botón de pasar a venta»; «que los precios estén
actualizados, además agregas las existencias en el catálogo de las cotizaciones». Decisiones D17–D22 (§4).

| Capa | Estado | Verificado contra / Prueba |
|---|---|---|
| C0 | no aplica | Sin migración. El esquema ya tenía `commercial.quotes.order_id` («linaje hacia el pedido en firme»), `accepted_at` y el CHECK `order_only_when_accepted`; nadie los llenaba |
| C1 | 🧪 | `cotizacion-a-pedido.engine.spec.ts` 4 (negativas: de otro, de telemarketing, cerrada, sin cliente); `pedido-etiqueta.spec.ts` 6 (ida y vuelta, `'` por `-`, un EAN-13 y una etiqueta del checado NO son pedido); `revision-caja.spec.ts` 28 (escribir el nombre NO confirma; **sabotaje** de esa regla salió en rojo); `pedido-etiqueta-impresion.spec.ts` 8; `cotizacion.spec.ts` 8 (sin lectura dice «Sin dato», una lectura de más de 6 h no es número) |
| C2 | 🧪 · probado contra Postgres real local | `POST /api/commercial/orders/from-quote/:quoteId` (`COMMERCIAL_ORDERS_CONFIRMAR`: el mismo de `POST /orders/:id/place`, con el que la app ya manda cada pedido; su reparto en prod NO se midió hoy). `pasar-a-venta.it.spec.ts` **4/4 contra el Postgres local** como `app_runtime`, payload de `VendorQuoteService.pasarAVenta`: vista previa sin escritura, venta confirmada y ligada, segundo toque devuelve el mismo pedido, 3 negativas sin nada escrito. **Sabotaje** (quitar la protección del doble toque) → rojo. Typecheck `libs/commercial`: 0 errores nuevos |
| C3 | 🧪 · sin validación visual | App del vendedor 682/682; almacén 949/949 (Revisión 31, Surtir 130); `check:templates-types` de las 4 apps sin errores; `check:pantalla -- almacen` 39 → 39 fallas, ninguna nueva en Revisión ni Surtir (no cubre `apps/vendor`) |
| C4 | ⬜ | Sin migración. Falta PR, CI, despliegue, verlo en prod desde el menú y **imprimir una prueba** en la impresora de tickets |

**Lo que cambia:** `docs/MODULOS/almacen-revision-de-pedidos.md`, `almacen-surtir.md` y `vendedor-mis-pedidos.md`
(2026-11-24). En corto: en Revisión se escanea en lugar de «Está bien» (a mano sólo lo que no tiene código); la
etiqueta del pedido sale en la impresora de tickets desde «Surtido terminado» y desde Revisión; escanear esa etiqueta
abre el pedido en Revisión y en Surtir, y en la app del vendedor la cámara lo busca; la cotización del vendedor se
pasa a venta en un toque con precios de hoy, y su catálogo dice la existencia.

**Declarado / fuera de alcance:**
- **Regla del faltante en Revisión (corregida por David el 2026-11-24):** escanearlo lo completa cuando la cajera lo
  está atendiendo: lo tiene abierto en grande, o ya lo señaló, tocó, contó o dejó esperando al surtidor. Si en grande
  hay otro producto, el primer escaneo sólo lo trae al frente. La primera versión exigía dos escaneos aun con la
  tarjeta abierta («cuando te lo traiga, escanéalo»); el segundo podía ser la misma pieza, así que no protegía nada. Reemplaza la regla de MCP.10.3 («la pieza de un pedido de 1 caja sólo señala»): con D17 sí confirma.
- La etiqueta sale **una por toque** en la impresora de tickets; si el pedido va en varias bolsas, se imprime una por bolsa. (El formato TSC de 3 por fila se retiró el 2026-11-24: en la de tickets salía mal.)
- NO MEDIDO: cómo salen impresas y si la cámara o el lector de mano leen el QR de 16 mm y las barras; las pantallas
  en un navegador y en el teléfono; el camino de pasar a venta con renglones en caja/paquete contra factores reales de
  Kepler (la prueba usa piezas); si la bandeja de Surtir trae pedidos ya surtidos (si no, «ya se surtió · Reimprimir»
  casi no se verá).
- Telemarketing sigue pasando a pedido por COT.7 (Kepler), con la escritura apagada: decisión de Edgar, no se tocó.

### 6.12 MCP.66 — la vendedora cancela el pedido en el que «no hubo nada» (⬜ ficha aprobada, 2026-12-14: Edgar firmó D24)

*Nació como MCP.41, código que ya era el de las cantidades que se reescribían en la toma; el PR #777 lo cita así.*

**Pedido de Francisco (2026-12-14, con la captura de «Pedidos» de un vendedor):** *«para cancelar pedidos por no tener
existencia, desde la interfaz del vendedor»*. Al medirlo salió que el caso ya estaba decidido y que dos piezas chocan.

**Lo medido (prod, sólo lectura, 2026-12-14):**

| Hecho | Cifra |
|---|---|
| Avisos «no hubo nada» del surtidor desde MCP.27 (primero el 25-nov) | 32 |
| De ellos, cancelados | **0**: los 32 siguen `confirmed` |
| Con el día de entrega ya pasado | 29 de 32 |
| Con más de 7 días desde el aviso | 19 de 32 |
| Vendedores / almacenes | 7 / 5 |
| En una guía de carga | 0 |
| Surtidos de 30 días que terminaron con faltante parcial (fuera de esta ficha) | 849 de 2,906 (29 %); 0 cancelados después |

**Por qué se atoran (leído en el código):**
1. MCP.27 (decisión de Edgar, 20-nov: «botón de aviso»; el pedido no se cierra en cero, **lo cancela la vendedora**):
   el surtidor marca «no hubo nada», `presale_picks.empty_reported_at` se llena y la vendedora recibe «cancélalo para
   que no se quede abierto».
2. MCP.18 D1 + MCP.21 (decisión de David, 11-nov): la vendedora no cancela **su** pedido desde la app en cuanto el
   surtido empezó (`POLITICA_CORREGIR = 'hasta_que_empiece_el_surtido'`, `bloqueoParaCorregir(…, 'cancelar')`), y la
   tarjeta sólo ofrece «Cancelar» si `!p.started` (`cambiable()`). El aviso vacío siempre llega con el surtido empezado,
   así que la app nunca deja hacer lo que el aviso pide.
3. `PresaleSellerOrder` no trae `empty_reported`: la tarjeta dice «Surtiendo» de un pedido en el que no hubo nada
   (ley 12: el rótulo dice algo distinto de lo que pasó). Caso de la captura: PD-2026-03781.
4. Comercial (`/comercial/orders`, `COMMERCIAL_ORDERS_CANCELAR`) no tiene ese freno (sólo aplica a «es suyo»), pero
   nadie canceló ninguno de los 32.

**Ficha (propuesta de Francisco, 2026-12-14; aprobada por Edgar el mismo día):**

| | |
|---|---|
| Acto | La vendedora cancela su pedido cuando el surtidor avisó que no hubo nada |
| Quién | Vendedora (app de vendedores); el surtidor ya avisa (MCP.27) |
| Cuándo | Al recibir el aviso, o al ver la tarjeta |
| Tamaño | **Mediano** (§A.5): dos papeles, escribe (cancela y libera lo apartado) y cambia una regla que otra pieza lee (D1). Sin Kepler: el cobro en Kepler (MCP.40) ocurre en caja, después de la revisión, y estos pedidos nunca llegan ahí |
| Datos | `presale_picks.empty_reported_at/by/by_name` (ya existen, MCP.27); sin migración |
| Heredado | `cancel()` de `commercial-orders.service.ts`, `bloqueoParaCorregir` (`justificantes.engine.ts`), `vendor/presale-status`, tarjeta de `vendor-mis-pedidos`, hoja de motivo `vendor-motivo-sheet`, `MOTIVOS_CANCELAR` (`sin_existencia` = «No hay lo que pidió») |

**D24 — ✅ firmada por Edgar el 2026-12-14 («sí», opción A; propuesta de Francisco; queda en §4).** ¿Cuándo puede la vendedora cancelar con el surtido
empezado? **Sólo si el surtidor avisó «no hubo nada», el surtido no se cerró y el pedido no tiene documento en Kepler.**
Todo lo demás de D1 queda igual. *Por qué:* cumple la decisión de MCP.27 («lo cancela la vendedora») sin abrir lo que
D1 cerró (renglones cambiando bajo la mano del surtidor), porque en este caso no hay nada que surtir. El motivo sigue
obligatorio (D4) y llega ya marcado en «No hay lo que pidió».

**Una rebanada, C1 → C4:**
- **C1:** la excepción de D24 en `bloqueoParaCorregir` (o junto a ella), con sus negativas: surtido empezado sin aviso
  → sigue bloqueado; aviso con el surtido cerrado → bloqueado; con documento en Kepler → bloqueado; de otra persona →
  sin cambio.
- **C2:** `PresaleSellerOrder.empty_reported` (aditivo: una app vieja lo ignora); el `cancel` sin cambio de ruta ni de
  permiso.
- **C3:** la tarjeta dice «No hubo nada · cancélalo» en lugar de «Surtiendo», con «Cancelar» y el motivo ya marcado.
  Ficha de pantalla en el commit (skill `diseno`).
- **C4:** las vendedoras cancelan los atorados desde su app (no se tocan por fuera: regla 11). Métrica: avisos sin
  cancelar, 32 → 0.

**Pruebas:** las unitarias de la regla con sus negativas y una mutante (quitar la condición del aviso pone en rojo);
contra Postgres real con el rol de la app y el cuerpo que manda la pantalla (cancelar el pedido avisado libera lo
apartado y escribe la historia con el motivo; el no avisado da 409 y no escribe); la tarjeta en el teléfono de una
vendedora.

**Fuera de esta ficha:** cancelar un pedido surtido a medias (849 en 30 días). La mercancía ya salió del anaquel y
habría que regresarla (GP.16): es otra decisión.

### 6.13 En Revisión, elegir la unidad del producto (MCP.49, MCP.50) (🧪 en código, 2026-12-14; Edgar firmó D26 y D27 el 2026-12-15)

> ✅ **Firmada por Edgar el 2026-12-15** (respuesta en el PR #774), con cuatro condiciones: primero MCP.46 en `main` y
> usado por una cajera; unidad y factor desde el catálogo en el servidor; el precio del selector dice si lleva impuestos;
> simulacro y uso por la cajera en su equipo antes de soltarlo. Queda en §4. Es **mediana**: escribe cantidades que se cobran (método §A.5, pregunta 2) y la R2 cambia una regla
> del servidor que hoy rechaza el caso. El código ya está escrito (abajo); faltan las condiciones de la firma.

**Pedido de David (2026-12-14), con una captura de Revisión («¿Cuántos vienen? 0 cajas · deben ser 1»):** *«cuando vayan a
cambiar [o] modificar pedidos, hay que dejarlos seleccionar la unidad de medida que se maneje con ese producto»*. Al
preguntarle cuál de los dos casos era: **«las dos»**.

**Lo que pasa hoy** (leído en el código el 2026-12-14):

- **Cambiar por otro producto (MCP.46) toma siempre la primera unidad.** `elegirSustituto` usa `c.units[0]`
  (`apps/view/src/app/modules/almacen/pages/almacen-revision-preventa.component.ts:1238`). El buscador ya trae todas
  las unidades del candidato con su precio de Kepler (`PresaleSubstituteCandidate.units`, `libs/contracts/src/http/presale-picking.contract.ts:195`),
  pero la pantalla no deja elegir. Si el sustituto viene en paquetes y su primera unidad es la caja, hoy no se puede.
- **Contar el mismo producto en otra unidad no existe en Revisión.** En Surtir sí: «Surtir en otra unidad» (MCP.17,
  `almacen-surtir.component.ts:701`, `GET …/lines/:lineId/other-units` con `COMMERCIAL_PICKING_GESTIONAR`,
  `presale-picking.controller.ts:109`). En Revisión, si no llegó la caja completa y vienen 8 paquetes, la cajera sólo
  puede poner 0 cajas. Si intenta ponerlo como «otro producto», el servidor lo rechaza: *«ya está en el pedido:
  cuéntalo en su renglón»* (`validarSustitutos`, `presale-review.engine.ts:326`).
- ⚠️ **El servidor confía en la unidad y el factor que manda la pantalla.** `validarSustitutos` exige que vengan
  `qty_unit` y `qty_factor > 0`, pero no comprueba que sean una unidad real de ese producto
  (`presale-review.engine.ts:330-333`). Con un selector de unidades eso tiene que cerrarse en el servidor, no en la pantalla.

```
FICHA: MCP.49 + MCP.50 — en Revisión, lo que llegó se pone en la unidad que la cajera tiene en la mano
1. Acto:       que la cajera ponga lo que llegó en caja, paquete o pieza —del mismo producto o del que lo reemplaza—
               sin perder la venta por no tener la caja completa
2. Quién:      cajera / revisora de la sucursal (PC con lector) · el vendedor y el cliente reciben el pedido cobrado ·
               cuántas personas: NO MEDIDO
3. Cuándo:     sin fecha ni evento con gente. Después de tu «sí»
4. Tamaño:     MEDIANO. Escribe cantidades que se cobran; la R2 cambia una regla del servidor (validarSustitutos)
5. Datos:      sin tabla ni columna nueva. Las unidades y su factor salen de lo que ya usan Surtir y el buscador de
               sustitutos (precio de Kepler por sucursal). Testigo: lo físico en la mesa y el total del pedido = suma
               de renglones (como en MCP.46)
6. Heredado:   MCP.13 (sustituto con su unidad, al surtir) · MCP.17 (mismo producto en otra unidad, con topeEnUnidad y
               same_product) · MCP.46 (cambiar en Revisión, agregarSustitutos, la nota «cambiado en caja») ·
               «ya está en el pedido» de validarSustitutos
7. Decisiones: D26 y D27 (abajo; eran D24 y D25, renumeradas porque D24 ya era la de MCP.66)
8. Rebanadas:  R1 (MCP.49) selector de unidad al «Cambiar por otro producto»: botones con las unidades del candidato y
                  su precio; si tiene una sola, no aparece. El servidor valida que la unidad y el factor sean del
                  producto (los toma del catálogo, no de la pantalla)
               R2 (MCP.50) «Contar en otra unidad» en un renglón que quedó corto: unidades más chicas del mismo
                  producto (reusa otherUnits con una ruta y llave de Revisión), con el tope de topeEnUnidad; el
                  servidor acepta el mismo producto sólo en una unidad más chica y hasta lo que faltó
9. Pruebas:    reglas puras con mutantes en rojo: elige PAQ → manda PAQ y su factor · factor alterado → 400 (negativa) ·
               unidad que el producto no tiene → 400 · mismo producto en la misma unidad → sigue rechazado ·
               en otra unidad más chica → entra, hasta lo que faltó; uno más → 400 · producto con una unidad → sin
               selector. Contra Postgres local con el payload de la pantalla (test-newdb-revision-caja.js, sin cambiar
               sus casos existentes): total = suma de renglones. Simulacro: un pedido de 1 CJA revisado con 8 PAQ
               en la pantalla local, antes de que lo use una cajera
```

| # | Decisión | Opciones | Recomendación | Por qué |
|---|---|---|---|---|
| **D26** | ¿Se abre MCP.49 + MCP.50? | a) las dos · b) sólo R1 · c) esperar | **a)** | Lo pidió David para los dos casos; la R1 casi no toca el servidor y la R2 copia lo que Surtir ya probó |
| **D27** | En la R2, ¿se puede poner **más** de lo que faltó en otra unidad? (faltó 1 CJA de 24, vienen 3 PAQ de 10 = 30) | a) no: hasta lo que faltó, hacia abajo, como Surtir (`topeEnUnidad`) · b) sí, y el pedido sube | **a)** | Es la misma regla que el surtidor ya usa; si el cliente se queda con lo de más, ya existe «Se queda con lo de más» (MCP.46) |

**Firmado (2026-12-14):** Edgar dio el «sí» a la ficha, comunicado por David; se tomaron las recomendaciones, D24 a) y
D25 a). Construido el mismo día:

| Capa | Estado | Verificado contra / Prueba |
|---|---|---|
| C0 | no aplica | Sin tabla, columna ni migración. Unidades y factor: la escalera de Kepler de la sucursal (`escalerasDeAlmacen`, la misma de Surtir) |
| C1 | 🧪 | `validarSustitutos` acepta el mismo producto sólo con `same_product`; `unidadDelSustituto` (nueva) toma unidad y factor de la escalera y pone el tope. `presale-review.unidades.spec.ts` 9 casos, 2 mutantes en rojo |
| C2 | 🧪 | `finish` escribe la unidad de la escalera (ya no la de la pantalla); ruta nueva `GET …/presale-review/:id/lines/:lineId/other-units` con `PREVENTA_GUIAS_GESTIONAR`. `test-newdb-revision-caja.js` §[8] contra Postgres local: 49/49 |
| C3 | 🧪 · sin validación visual | Selector de unidad al cambiar de producto y «Contar en otra unidad». `almacen-revision-preventa.unidades.spec.ts` 5 casos, 2 mutantes en rojo; `check:pantalla` 0 fallas |
| C4 | ⬜ | Sin migración ni permiso nuevo (la llave de la caja ya está repartida). Falta subirlo, CI y verlo en prod desde el menú |

**Lo que no se midió:** cuántas revisiones terminan hoy con un faltante que se pudo cubrir en otra unidad (se lee en las
revisiones guardadas, en sólo lectura y con permiso); si el precio de Kepler que muestra el selector lleva impuestos
(mismo NO MEDIDO que MCP.46).

### 6.14 MCP.79 — la liquidación con todos los medios, contra los tickets de Kepler (🧪 en código, 2026-12-23)

**El problema.** La liquidación de MCP.7 cuadraba el efectivo contado contra lo que la vendedora *declaró*. Lo que
entraba por tarjeta, cheque, crédito o retiro no se contaba en ningún lado, y la diferencia contra Kepler se explicaba
con una nota libre. El arqueo de tienda sí cuenta esos medios; la liquidación no. Decisión del dev: **se cuenta una sola
vez, en la liquidación** (no en el arqueo de la ruta).

**Qué cambia para la cajera.** Al liquidar escribe el efectivo (por denominación, como antes) y **lo demás que entrega**:
tarjeta, transferencia, créditos, cheques y retiros. La pantalla suma y lo pone contra el total de los tickets de Kepler:
«Cuadra», «Faltan $X» o «Sobran $X». Si no cuadra, escoge la incidencia (faltante justificado, billete falso, robo, error
de cobro, otro) y escribe por qué. Arriba del tope no la puede cerrar ella: la cierra quien autoriza en preventa.

| Capa | Qué | Verificado contra / prueba |
|---|---|---|
| C0 | Migración `20261223001905`: `commercial.presale_liquidation_settings` (tolerancia, tope, medios; RLS, `GRANT SELECT` a `app_runtime`, sembrada para el primer tenant) y en `load_guide_liquidations` `counted_media`, `kepler_difference`, `incident_type`, `authorized_by`, `rules`. Cuatro CHECK: los dos modos no se mezclan, la incidencia lleva nota, sin incidencia sólo si se midió y cuadró, arriba del tope hay quién autorizó. El `down` se niega si ya hay liquidaciones nuevas | `load-guide.liquidacion-medios.it.spec.ts`: cada CHECK frena su caso (con prueba de que una fila válida sí entra) |
| C1 | La regla vive en `libs/contracts/src/money/liquidacion-cuadre.ts` (`cuadreContraKepler`, `motivosParaLiquidar`), la misma para pantalla y servidor | `liquidacion-cuadre.spec.ts`: 16 casos, incluidos los que deben frenar |
| C2 | `POST liquidar` acepta `counted_media` e `incident_type`; valida montos estrictos, medios de la regla, que los tickets de Kepler no cambiaron desde la vista previa (409), el tope también sin medios (403) y guarda `rules` con `measured`/`balanced`. La vista previa trae la regla y si quien pide puede autorizar | 9 pruebas contra Postgres real, rol `app_runtime`, transacción revertida; con los candados quitados se ponen en rojo |
| C3 | `/almacen/preventa-guias`, diálogo de liquidar: medios, barra «Recibido vs tickets de Kepler», incidencia, aviso del tope; el historial dice Cuadra / Faltan / Sobran / No medido según lo que decidió la regla. PDF y ticket con el desglose y el veredicto | `check:pantalla` 4 → 4 (0 nuevas), `check:templates`, `ngc` sin errores. **Sin validación visual con la cajera en su equipo** |
| C4 | Sin cambios de CI | La migración la aplica Edgar en prod, una por una, **antes** de soltar |

**Lo NO MEDIDO.** (1) La pantalla no se ha visto con la cuenta de la cajera en su equipo. (2) La `it.spec` corre sólo en
local: el job de integración del CI corre las de `libs/finance`. (3) Dos `it.spec` que aplican su migración dentro de una
transacción chocan (deadlock) si corren en paralelo contra la misma base; en serie pasan.

**Decisiones abiertas (Edgar).**
- **D-79.1** Arriba del tope, ¿basta la llave de autorizar en preventa, o debe ser una segunda persona distinta de quien
  liquida (código de un solo uso, como en devoluciones)? Hoy, una encargada que liquida se autoriza a sí misma.
- **D-79.2** ¿Cada medio distinto del efectivo exige su referencia (últimos dígitos, folio del cheque)? Hoy sólo el monto.
- **D-79.3** El medio con que Kepler registró el cobro, ¿se captura al cobrar o se queda en la liquidación? Escribir el
  medio en Kepler es ley 7 (interruptor y ensayo).

**Pendiente para usarse.** Migración en prod; repartir `PREVENTA_DEVOLUCION_AUTORIZAR` a la encargada (hoy no lo tiene
nadie en prod, así que arriba del tope sólo cerraría superadmin); la app de la vendedora («¿Cómo te pagó?») va en
R2 (§6.15).

### 6.15 MCP.79 R2 — la vendedora dice cómo le pagaron y ve su hoja de liquidación (🧪 en código, 2026-12-23)

**El problema.** Con R1 la cajera cuenta tarjeta, créditos y cheques, pero no tiene contra qué compararlos: la vendedora
sólo podía decir efectivo y transferencia. Un pedido pagado con tarjeta quedaba «con diferencia» y, en devoluciones, se
leía como «sin cobrar» (como si el cliente no hubiera pagado).

**Qué cambia para la vendedora** (`/vendor/llevar`, al entregar). «¿Cómo te pagó?»: con un toque, *Efectivo*, *Tarjeta*
o *Crédito* por el total del ticket; *Parte y parte* abre los importes (efectivo, transferencia y los medios de la regla,
cheque incluido). Al cambiar de documento, lo elegido se borra. Nada se llena sin que lo toque (decisión de MCP.6). Al pie de cada guía impresa, **Mi hoja de
liquidación**: lo que entrega en caja por medio, contra sus tickets de Kepler («cuadra», «te faltan $X», «llevas $X de
más» o «no se puede comparar» si un ticket no trae total), lo que regresa a caja y lo que falta por entregar.

**Qué cambia para la cajera y la encargada.** En la liquidación, junto a cada medio, «declaró $X»; el cuadre suma lo
declarado en todos los medios. La mesa dice «Cobró … + tarjeta …». El comprobante que se firma dice tarjeta, crédito y cheque por pedido y en
el subtotal. Si lo declarado trae otro medio, la caja tiene que contarlo: liquidar sin medios (una pantalla vieja)
contesta 409. En devoluciones, un pedido pagado con tarjeta o cheque dice «Se pagó con tarjeta o cheque» y no se
regresa en efectivo; una venta a crédito no es cobro: queda «sin cobrar» y su nota baja lo que el cliente debe.

| Capa | Qué | Verificado contra / prueba |
|---|---|---|
| C0 | Migración `20261223074601` (va **después** de `20261223001905`): `commercial.load_guide_orders.declared_media` jsonb; CHECK: sólo en entregados, objeto con sólo `tarjeta`/`creditos`/`cheques`, cada valor número ≥ 0; `presale_returns_collected_ck` admite `otro_medio` (tarjeta o cheque). El `down` se niega si ya hay medios declarados o devoluciones con `otro_medio` | `load-guide.entrega-medios.it.spec.ts`: el CHECK frena 4 formas malas y deja entrar una válida; el `down` se niega |
| C1 | La suma vive en `libs/contracts/src/money/hoja-de-liquidacion.ts` (`validarMediosDeclarados`, `importeEstricto`, `sumaMedios`, `hojaDeLiquidacion`): la misma para la app, la cajera y el servidor. Devoluciones: `comoSeCobro` → `otro_medio`; `motivosParaCerrar` no regresa en efectivo lo cobrado con otro medio | `hoja-de-liquidacion.spec.ts` (10) y `devoluciones.reglas.medios.spec.ts` (3), con sus casos que frenan |
| C2 | `POST field/presale/deliver` acepta `declared_media` (400 si un medio no se recibe en la ruta o la caja lo apagó, o un importe no es importe); el GET y las acciones del celular traen `payment_media` (`campoConMedios`); la vista previa y el cuadre suman lo declarado | 8 pruebas contra Postgres real con el cuerpo de la app, rol `app_runtime`, transacción revertida (incluyen el 409 sin medios contados, el crédito como «sin cobrar» y el comprobante); tres mutaciones (medios apagados ignorados, devoluciones sin medios, sin el candado del 409) las ponen en rojo. Una revisión adversarial encontró 6 defectos, corregidos antes del PR |
| C3 | App: «¿Cómo te pagó?» y «Mi hoja de liquidación». View: «declaró $X» en la liquidación, «Cobró» en la mesa, el cobro `otro_medio` en devoluciones | `check:templates`, `ngc` de vendor y view sin errores; `check:pantalla -- almacen-preventa` 7 → 7 (0 nuevas). ⚠️ `check:pantalla` no audita `apps/vendor`. **Sin validación visual en el teléfono de la vendedora** |
| C4 | Sin cambios de CI | La migración la aplica Edgar en prod, una por una, **después** de la de R1 y **antes** de soltar |

**Lo NO MEDIDO.** (1) La pantalla no se ha visto en el teléfono de una vendedora con su cuenta. (2) Las `it.spec` de
commercial corren sólo en local. (3) Sin señal: la entrega ya pedía conexión (no hay cola sin señal para entregar); R2 no
cambia eso.

**Decisiones abiertas (Edgar).**
- **D-R2.1** «Crédito» = el cliente se queda a deber y firma la nota. Se asumió; si la ruta no da crédito, la caja lo
  apaga en la regla y desaparece de la app.
- **D-R2.2** Lo pagado con tarjeta o cheque no se regresa en efectivo en una devolución (hoy frena, también la parte
  que fue en efectivo; ¿se reembolsa a la tarjeta, o se regresa en efectivo la parte en efectivo?).
- **D-R2.3** El medio que la vendedora declara no se escribe en Kepler ni se sincroniza con el medio de pago del ticket
  (MCP.77): escribir en Kepler es ley 7.

## 7. Fuera de alcance

- **Embudo de altas de clientes** (D7): módulo propio, fase aparte. Esta fase sólo **bloquea** el
  surtido de clientes sin clave de Kepler y lo **declara** en la mesa.
- Escribir en Kepler (opción B de GP, diferida). La Suite **lee** los documentos, no los crea ni los
  cancela.
- Venta desde el camión / autoventa (Fase VR).
- Pedidos del portal B2B del cliente (`customer_b2b`).
