# Anexo DV de la fase MCP — Devoluciones de preventa desde la Suite (`[MCP.72]`)

```
OBJETIVO: que un pedido de preventa ya cobrado se devuelva, completo o en parte, con registro, autorización y
          seguimiento en la Suite, y que nadie lo cancele dejando su ticket vivo en Kepler
ESTADO:   🧪 rebanadas 1 a 3 construidas, sólo en local y sin repartir permisos · rebanada 4 fuera
PIDE:     David, 2026-12-16: hacerlo en la Suite con una pieza propia, aparte de la fase NCC
ESCRIBE EN KEPLER: no (rebanadas 1 a 3). La 4 sí, y no se abre con esta firma
```

## 1. Ficha

| | |
|---|---|
| **Acto** | Devolver un pedido de preventa ya cobrado. |
| **Quién** | Cajera de sucursal (`cajero`): registra y entrega el dinero, en la computadora de la caja. Encargada y auxiliar de encargada: autorizan. Comercial: deja de poder cancelar lo cobrado. |
| **Cuándo** | No es un evento. Fecha y sucursal piloto: las fija Edgar (DV9). |
| **Tamaño** | **Grande:** tres papeles, maneja dinero y cantidades, cambia la regla de cancelar que otras piezas usan. |
| **Datos** | §2. Testigo: el ticket y la nota en el ODS de Kepler. |
| **Heredado** | §3 |
| **Decisiones** | §5 (DV1–DV10) |
| **Rebanadas** | §4: 1 candado · 2 registrar y autorizar · 3 nota, dinero y cierre · 4 escribir la nota (después) |
| **Pruebas** | §6 |
| **Visto bueno** | De palabra, comunicado por David el 2026-12-16 («me dieron luz verde, desarrollalo»). Se construyó con las recomendaciones de DV1 a DV10. **La firma por escrito de Edgar sigue pendiente** |

## 2. Lo medido (pg-prod, sólo lectura, 2026-12-16, 90 días)

| Qué | Resultado |
|---|---|
| Pedidos con ticket ligado | 114 (88 los cobró la Suite, todos en la 01) |
| Pedidos cancelados con liga | **0** |
| Cancelados ya agendados | 7. Buscando tickets del mismo cliente e importe sin ligar: 0. El cruce reconoce 96 de los 114 ligados |
| Notas de crédito sobre esos 114 tickets | **0** |
| Notas en las cajas donde caen esos pedidos (01 caja 4 · 02 caja 2 · 04 caja 3 · 07 caja 4) | 114: 80 parciales, 32 totales, 2 canceladas |
| Notas sin documento origen en esas cuatro sucursales | 156: no se sabe de qué caja son |
| Pedidos no entregados en guía | 2 |

**Límites:** esas cajas pueden cobrar también mostrador, y la de la 02 sale de un solo pedido. En las demás
sucursales no hay pedidos ligados, así que su caja de ruta es **NO MEDIDA**.

**Lectura honesta:** el candado previene algo que no se ha visto ocurrir, y hoy no hay devoluciones en pedidos
ligados. La pieza se justifica por las notas de esas cajas y por el cobro desde la Suite, no por un daño medido.

## 3. Heredado: qué existe y dónde choca

| Pieza | Qué hace hoy | Qué obliga |
|---|---|---|
| `commercial-orders.service.ts` `cancel()` | Único servicio que cancela. Frena lo entregado; **no mira el ticket** | El candado va aquí, en cualquier estado del pedido |
| `reopenEnTrx`, `modificarAgendado`, `moverEntregaEnTrx` | Reabren o cambian el pedido sin mirar el ticket | Si no llevan el mismo freno, se reabre y luego se cancela |
| `presale-control.service.ts` `unlink()` | Suelta el ticket con un motivo; pide `COMMERCIAL_PICKING_GESTIONAR`, que también tiene el surtidor | Desligar y cancelar se salta el candado (DV2) |
| La liga del ticket cobrado a mano | Suele nacer **al entregar**, no al cobrar | El candado por liga no ve lo cobrado a mano y sin entregar: también debe mirar los tickets posibles (DV1) |
| `ticket-kepler.service.ts` `cobrar()` | Escribe en Kepler y liga en otra transacción | Una cancelación en medio deja el ticket ligado a un cancelado: cobrar debe revisar de nuevo el estado |
| Reparto a domicilio, «el cliente rechazó» | Marca la parada y después llama a `cancel()` | El freno no debe dejar la parada rechazada con el pedido vivo |
| `analytics.erp_ticket_credit_notes` | Ya encuentra la nota por ticket | Se reutiliza; no se hace otro detector |
| `estadoNotaCredito` | Compara las notas contra **todo** el ticket | Una devolución parcial se compara contra su propio importe |
| `commercial.order_returns` (GP.16) | Regreso a piso de un pedido **cancelado** en Kepler; uno por pedido | Es otro acto y su tabla no acepta este caso. Se copia su patrón, no su tabla |
| `compararRenglones` | Avisa diferencias de precio y cantidad | No sirve para el importe a devolver |
| Corte de sucursal (CSU.7) y arqueo ciego | El primero resta la nota en el turno donde **se hizo**; el segundo no la resta | Dinero y nota en turnos distintos descuadran a dos cajeras (DV4) |
| Customer 360 y feedback comercial | Suman pedidos confirmados y entregados | Lo devuelto seguiría contando como venta: la rebanada 3 deja el dato para restarlo |

**Decisiones firmadas que esto enmienda:** D10 (la devolución se hace en Kepler y la Suite la sigue) y el §5 del
[anexo TK](FASE_MCP_ANEXO_TK_TICKET_EN_KEPLER_2026-12-05.md) (devoluciones fuera de alcance): se agregan registro y
autorización; la nota sigue en Kepler. **No se cambia** que una nota parcial deja el pedido abierto (MCP.7.1): se cierra
la devolución, no el pedido.

**Cruce con [NCC](FASE_NCC_NOTAS_CREDITO_CLIENTES.md) (Francisco):** su R4/D5 es la autorización de devoluciones y
recomienda medir antes de decidir. Este anexo la adelanta sólo para preventa. Edgar debe firmar sabiéndolo (DV8).

## 4. Rebanadas

### 1 · Candado (`[MCP.72.1]`)
- **Dado** un pedido con ticket ligado, **cuando** alguien intenta cancelarlo, reabrirlo o modificarlo, **entonces** la
  Suite lo frena, muestra el folio y dice que va por devolución.
- **Dado** un pedido sin liga con un ticket posible del mismo cliente, **cuando** se cancela, **entonces** pide revisar
  ese ticket antes.
- **Dado** un ticket que cobró la Suite, **cuando** alguien intenta desligarlo, **entonces** pide el código de la encargada o de la auxiliar.
- **Dado** un pedido sin ticket, **entonces** se cancela igual que hoy.

### 2 · Registrar y autorizar (`[MCP.72.2]`)
- La cajera busca el ticket por folio; si el pedido no está ligado, lo liga ahí.
- Elige renglones **del ticket**, cantidad, motivo y destino: vuelve a venta o merma. Un producto puede partirse en dos.
- El importe sale del ticket, con impuestos, y **reparte el descuento de cabecera** entre los renglones. Sin ese reparto se
  devuelve de más.
- Lo devuelto, sumando devoluciones anteriores, nunca pasa de lo vendido en el ticket.
- La encargada o la auxiliar autoriza con código de un solo uso, o rechaza con motivo. **Nadie autoriza lo que registró**, validado por usuario y no por rol.
- Estados: `solicitada` → `autorizada` | `rechazada`; `solicitada` o `autorizada` sin nota → `cancelada`.

### 3 · Nota, dinero y cierre (`[MCP.72.3]`)
- Ya autorizada, la pantalla dice desde **qué factura** hacer la nota en Kepler y por cuánto.
- La Suite encuentra la nota. Cada devolución guarda **su** folio, para que dos parciales no se cierren con la misma.
- Si la nota no trae documento origen, se captura el folio a mano, con autor y motivo.
- El dinero se entrega **hasta que existe la nota y en el mismo turno**. Se guarda caja, turno y medio de pago.
- Si el pedido no se entregó y nadie pagó, hay nota pero no hay dinero que regresar.
- `autorizada` → `con_nota` → `cerrada`. Si después cancelan la nota en Kepler, la lista lo avisa.
- Lista propia de pendientes por sucursal y antigüedad: no depende de los días que guarda la Mesa.

### 4 · Escribir la nota desde la Suite — **no se firma aquí**
Espera la respuesta del contador, leer cómo nace una nota en Kepler, ensayo en una copia e interruptor por sucursal.

### Capas

| Capa | Qué | Estado |
|---|---|---|
| C0 | Devoluciones, renglones, códigos e intentos: `tenant_id`, RLS forzado, sin DELETE, índice único por nota; un disparador cuida los estados (`20261216164815`) | 🧪 en base desechable |
| C1 | `devoluciones.reglas.ts` · `authorization-code.ts` en `platform-core`, para reusarse | 🧪 |
| C2 | `warehouse/presale-returns` (9 rutas) y código en `unlink` · `PREVENTA_DEVOLUCION_REGISTRAR` y `_AUTORIZAR`, sin paso libre de administrador | 🧪 contra base real; permisos sin repartir |
| C3 | «Devoluciones de clientes», `/almacen/pedidos/devoluciones`, tipo bandeja · el código, también en la Mesa | 🧪 vista en local con datos simulados (PC y 390 px, claro y oscuro) |
| C4 | Migraciones y reparto de permisos; se prende por sucursal | ⬜ |

### Lo que quedó distinto de lo escrito arriba

- **Estados:** no hay `con_nota`; la nota se busca al abrir la lista y `autorizada` pasa a `cerrada` al confirmarla.
- **Pedido sin ligar:** no se liga desde aquí; la pantalla manda a ligarlo en su detalle, para no tener dos lugares que ligan.
- **Mismo turno:** se exige el mismo **día**. El turno de la nota no se ha medido en Kepler. Dinero con nota de otro día lo cierra sólo quien autoriza, con razón.
- **Cuánto se regresa:** lo cobrado menos lo que el cliente aún debe. Si no hay registro del cobro, quien cierra dice si salió efectivo.
- **Piloto sólo efectivo:** un ticket pagado por transferencia no se puede registrar.
- **Nota a mano:** tiene que existir en Kepler, sin cancelar y sin ser de otra factura; importe y fecha se leen de ahí.

### Cómo se autoriza: código de un solo uso (pedido de David, 2026-12-16)

1. La cajera registra la devolución. Queda pendiente.
2. La encargada o la auxiliar la abre **en su propia sesión**, ve folio, productos, importe y motivo, y toca «Generar código».
3. Salen 6 números. La cajera los teclea en su pantalla y la acción se autoriza a nombre de quien generó el código.

| Regla | Valor propuesto |
|---|---|
| Para qué sirve | **Una sola solicitud.** Si cambia el importe o un producto, el código deja de servir |
| Vigencia | 2 minutos y un solo uso; generar otro anula el anterior |
| Intentos | 5 fallidos anulan el código; además, límite por cajera |
| Quién lo genera | Sólo personas con la llave de autorizar, de esa sucursal. Sin paso libre para administradores |
| Quién no | La persona que registró la solicitud, aunque tenga la llave |
| Qué se guarda | La huella del código, nunca los números; quién lo generó, quién lo usó, cuándo y para qué. También los fallidos |
| Dónde se ve | Sólo en la pantalla de quien autoriza: no por WhatsApp, correo ni avisos |

**Nada se borra:** la acción cancela o revierte y deja rastro (ley 3).

**A qué aplica al inicio:** autorizar una devolución y desligar un ticket que cobró la Suite. Quitar productos en Revisión
antes de cobrar sigue igual: pedir código ahí frenaría el trabajo diario.

**Cruce con DH de [PDV](FASE_PDV_PUNTO_DE_VENTA.md) (firmada por Edgar, 2026-12-14):** en las cajas de tienda el supervisor
autoriza con un QR de su teléfono, en lugar de un PIN fijo, y aún no está construido. Es la misma idea; aquí se teclean números
porque la Suite tiene conexión y no se ha medido si los lectores leen QR. El registro de autorizaciones se hace como pieza
compartida para que después acepte también el QR (ley 9).

**La llave se da por persona o puesto, no por rol:** `encargado_tienda` también lo tienen otros puestos (por ejemplo,
promotoras), según `MATRIZ_ACCESOS.md`.

## 5. Decisiones

| # | Decisión | Recomendación | Quién |
|---|---|---|---|
| DV1 | Pedido sin liga con un ticket posible del mismo cliente | Avisar y pedir confirmación; no bloquear, porque puede ser otra compra | Edgar |
| DV2 | Quién desliga un ticket que cobró la Suite | Encargada o auxiliar, con motivo y código | Edgar |
| DV3 | Quién autoriza y desde qué monto | Encargada o auxiliar de encargada, siempre, en el piloto; el monto, cuando haya datos | Edgar |
| DV4 | Cuándo sale el dinero | Con la nota hecha y en el mismo turno | Edgar |
| DV5 | Por qué medio se regresa | Por el mismo con que se pagó; el piloto, sólo efectivo | Edgar |
| DV6 | Pedido cobrado y no entregado | Conservar los 2 reintentos de D10; devolución antes sólo si el cliente ya no lo quiere | Edgar |
| DV7 | Devuelto completo y hay que volver a cobrar | Con un pedido nuevo: el cobro actual encuentra el ticket anterior y no deja repetir | Edgar |
| DV8 | Pieza propia de preventa, aparte de NCC R4 | Sí para preventa, con Francisco avisado y sin escribir la nota | Edgar |
| DV10 | Cómo se autoriza | Código de un solo uso, atado a la solicitud y con 2 minutos de vigencia (§4) | Edgar |
| DV9 | Sucursal piloto y fecha | Padre Hidalgo: ahí se cobraron todos los de la Suite | Edgar |

**2026-12-18, respuesta de Edgar a DV1–DV10:** «sí», con lo recomendado. Su mensaje, que pasó el dev: *«continua desarollados y lo de
las guias de carga quiero que vuelvan al metodo viejo»*. Se le avisó que **DV8 enmienda su D10** («la devolución se hace en Kepler»), y sólo para preventa. Encender
sigue siendo decisión suya: antes van la migración, el reparto de permisos por persona y la prueba con una cajera y una
encargada.

Cada parte de un pedido agrupado tiene su ticket, así que el candado y la devolución van **por parte** (técnica, anunciada).

## 6. Pruebas

- **Por capa:** descuento de cabecera, granel, dos parciales, cantidad de más, la misma persona registra y autoriza, otra
  sucursal, doble clic. Código vencido, repetido, de otra solicitud, de otra sucursal y con 5 fallos: todos rechazados. Base real con el rol de la app.
- **Simulación:** cobrar y cancelar a la vez; nota en otro turno, sin origen, cancelada después o por otro importe; red caída.
- **Con gente:** una cajera y una encargada, en su equipo, antes de prenderlo.
- **Pruebas que ya existen:** las llaves nuevas piden renglón en `landing-guards.spec.ts`. Es una lista de excepciones y se
  pide permiso antes de tocarla (ley 16).

## 7. Riesgos

| Riesgo | Frena | Dueño |
|---|---|---|
| **SAT:** la devolución no fiscal mete la pieza devuelta a la factura global (NCC: 333 de 356). Esta pieza no lo arregla ni lo provoca, pero lo haría más visible | La rebanada 4 | Contador · Francisco |
| Notas fiscales de caja sin liga (NCC: 237 desde octubre): no cierran solas | No: folio a mano | — |
| El corte puede decir «cuadra» aunque falte la nota | No: lo vigila la lista de devoluciones | Encargada |
| Cuántos clientes de preventa traen descuento de cabecera: **NO MEDIDO** | La rebanada 2 | Claude, con autorización para leer |
| Si Kepler deja hacer la nota en otra caja u otro día: **NO MEDIDO** | La rebanada 3 | Cajera |

**No toca** Caja General, el arqueo ciego ni los cortes.

## 8. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-16 | Medición en prod en sólo lectura (§2) y lectura del código por cuatro lectores y un verificador. El verificador corrigió tres puntos: el candado por liga no bastaba, el descuento de cabecera hacía devolver de más y las notas fiscales no cierran solas. Ficha escrita, sin código. Falta la firma de Edgar | David + Claude |
| 2026-12-16 | Rebanadas 1 a 3 construidas en local. Pruebas contra Postgres real con el rol de la app y seis fallas sembradas a propósito que sí las ponen rojas. Al armar la Mesa se vio que el contrato no declaraba el origen `suite` del ticket y la pantalla lo rotulaba «ligado en la mesa»: corregido. `landing-guards.spec.ts` no se tocó: las dos llaves abren la ruta. **NO MEDIDO:** pantalla con cuentas y datos reales, clientes con descuento de cabecera, nota en otra caja u otro día, turno de la nota. Falta: firma escrita, migración antes de soltar, reparto por persona y prueba con una cajera y una encargada | David + Claude |
| 2026-12-16 | David pide que autoricen sólo encargadas y auxiliares, con un código de un solo uso. Se agrega al §4 y como DV10; se cruza con DH de PDV | David + Claude |
| 2026-12-17 | Hueco del candado (§3: `moverEntregaEnTrx`): a un pedido cobrado se le podía cambiar el día. Ahora se frena en `moverEntregaEnTrx`, el único camino de «Modificar» con fecha y de `PATCH …/delivery-date`, y en cada parte del grupo: si una está cobrada, no se mueve ninguna. El aviso dice «no se cambia de día», sin mandar a devolución. Prueba nueva en `pedido-cobrado.it.spec.ts`: 8 de 8 contra Postgres real; quitando el freno, la nueva sale roja y las otras 7 siguen verdes. Regresión: `commercial-orders`, devoluciones y reparto a domicilio, 236 de 236. NO MEDIDO: en pantalla. Queda dicho: un ticket cancelado en Kepler sigue frenando mientras su liga esté viva (la Suite no lee esa cancelación); se resuelve quitando el documento en la Mesa | David + Claude |
| 2026-12-18 | Edgar contesta «sí» a DV1–DV10, con lo recomendado. Su mensaje lo pasó el dev (§5). La pieza sale en su PR cuando entre el #827. Antes de usarla: migración, reparto por persona y prueba con una cajera y una encargada | el dev + Claude |
