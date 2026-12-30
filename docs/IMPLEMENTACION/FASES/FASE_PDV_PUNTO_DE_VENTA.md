# Fase PDV — Punto de venta de mostrador en la Suite

> Plan pedido por Edgar el 2026-10-31. Método: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> Maquetas, benchmark y plan visual: lienzo privado de Edgar en claude.ai («Punto de Venta Suite»);
> quien lo necesite se lo pide para que lo comparta.

```
OBJETIVO: que la cajera de mostrador cobre en una caja de la Suite al menos igual de rápido que en Kepler,
          que todo lo que pase en la caja (quitar, cancelar, descontar, abrir el cajón) quede registrado
          con quién, qué y por qué, y que cada ticket llegue a Kepler idéntico al que hoy graba su caja.
MÉTRICA 1 (rastro):    eventos de caja registrados con autor, autorizador y motivo
                       HOY (2026-10-31): 0 — Kepler no guarda F10 ni la «Baja» de ticket, y
                       commercial.pos_line_voids tiene 0 filas → META: 100 % en las cajas de la Suite
MÉTRICA 2 (gemelo):    tickets de Kepler reproducidos al centavo por el motor de la Suite
                       HOY: NO MEDIDO (el motor para mostrador no existe) → META: ≥ 99.5 % de los
                       90,428 tickets del 3 al 30 de octubre, con el residuo clasificado por causa
MÉTRICA 3 (velocidad): tickets por caja-hora en el pico
                       HOY: p50 15 · p90 37 · p99 61 (28 d, resolución de minuto) → META: no bajar en el
                       piloto, y los segundos por ticket medidos desde el primer día (PDV.8 da la línea base)
CAPA TOPE: C3
ÁREA:      Comercial (Tienda / Sucursales)
DUEÑO:     Edgar (decisiones y fase) · desarrollo: NO ASIGNADO · operación del piloto: encargado(a) de Yurécuaro
ESTADO:    🔨 abierta el 2026-12-12 como «caja local primero» (§0, ADR-135). Antes: ⬜ por cupo (2026-10-31)
```

**Con qué se midió.** `pg-prod` (`system_identifier 7688376744939610156`), usuario de sólo lectura con
`SET default_transaction_read_only = on`, el 2026-10-31 entre 11:34 y 12:07. Ventana: 3 al 30 de octubre
de 2026 (28 días), por fecha de valor `kdm1.c9`. **Mostrador** = `U-D-10` con `c1 = sucursal`, sin ruta
vecinal ni ruta (la misma clasificación de `analytics.v_kepler_ticket_count`). Las consultas están en el
§14. Además se leyó el fuente de la caja de Kepler en la caché del cliente de desarrollo
(`D:\K95_Dev\temp\pv_tk.kpl`, `PV_abre_caja.kpl` y las cuatro de promociones, fechadas 2026-10-31).

**Prioridad (criterios del PM).** Dinero en juego **Alto**: todo el efectivo del mostrador pasa por la
caja, y el motor de precio decide lo que se cobra. Esfuerzo **XL** (~13 semanas de construcción más
piloto y despliegue). Prioridad **2**. Su pedazo **M** que se lleva el dinero —el gemelo y el motor de
precio único— ya existe como deuda con nombre, **`[VAC.L2]` «resolver único»** (⏸️ en el tracker): se
puede trabajar como ese item **sin abrir fase**, con PDV.4 como árbitro.

---

## 0. La caja local primero (pedido de Edgar, 2026-12-12) — manda sobre lo que contradiga más abajo

> «necesito dos cosas importantes: que este deje de depender de Kepler pero pueda funcionar en sincronía con la base
> de datos. punto 2: necesito que pueda ser 100% offline y al menos funcionar en una red LAN para que no pierda la
> información y mantener un protocolo adecuado» — Edgar, 2026-12-12, después de la auditoría de `/tienda/caja`.

```
FICHA: PDV-OFF — caja de mostrador local primero
1. Acto:       la cajera cobra un ticket completo sin Kepler, sin internet y sin LAN, sin perder ningún evento
2. Quién:      cajera (caja Windows) · encargada/supervisor (autoriza por LAN) · Tesorería (corte) · central (conciliador)
               · 8 sucursales, 37 cajas, 61 usuarios
3. Cuándo:     piloto en una caja de Yurécuaro (R5); arranque y corte son eventos con gente a la vez → veda
4. Tamaño:     GRANDE — las cinco preguntas de A.5 dan sí: 3+ papeles, dinero, cambia lo que leen el ODS y Kepler,
               módulo nuevo que escribirá en Kepler, arranque con gente
5. Datos:      catálogo y precio de Kepler por el ODS (copia versionada en caja y nodo); el ticket NACE en la caja
6. Heredado:   /tienda/caja (práctica) · el verificador con respaldo · la cola sin red de apps/vendor (que tira a
               «muertos» tras N intentos: aquí NO) · el arqueo ciego · todo lo que lee U-D-10 del ODS ·
               la escritura de tickets en Kepler de ADR-132
7. Decisiones: DA–DG firmadas (abajo) · D0 sigue siendo de Dirección General
8. Rebanadas:  R0–R5 (abajo)
9. Pruebas:    cada rebanada con sus negativas contra base real en el CI; R2 con el simulacro de fallas en una copia
               (cable fuera, nodo apagado, sin internet, caja muerta a mitad de un cobro, luz cortada); R2c con
               el ensayo del talonario de contingencia en la sucursal piloto
```

### 0.1 Decisiones

| # | Decisión | Firma |
|---|---|---|
| **DA** | La caja y la central son el **libro del ticket**; Kepler recibe una copia después y sigue con inventario, cartera, contabilidad y factura global | ✅ Edgar, 2026-12-12 |
| **DB** | El ticket llega a Kepler por un **servicio del proveedor**. Respaldo, mientras no conteste: la escritura de ADR-132 (preventa), detrás de su interruptor por sucursal | ✅ Edgar, 2026-12-12 · costo y plazo del proveedor NO MEDIDOS |
| **DC** | La **factura global** la sigue haciendo Kepler con la copia; el emisor CFDI de la Suite sigue dormido | ✅ Edgar, 2026-12-12 |
| **DD** | El **nodo de cada sucursal es su servidor de Kepler**, con un **Postgres propio de la Suite** (servicio y puerto aparte, nunca la base ni las tablas de Kepler): junta las cajas por LAN, sirve la app, valida autorizaciones y reenvía — ver 0.2b | ✅ Edgar, 2026-12-12 (el mismo día reemplazó «un equipo chico por sucursal», a propuesta suya) · equipo sin costo; acceso de administrador y aviso al proveedor pendientes |
| **DE** | **Precios y promociones** se siguen configurando en Kepler; la caja vende con la copia y dice su edad | ✅ Edgar, 2026-12-12 |
| **DF** | **Usuarios para un día entero sin internet**, en el nodo de la sucursal (no en Kepler), sólo huellas, refrescados por evento y con **vencimiento de 72 h** sin hablar con la central — ver 0.2 | ✅ Edgar, 2026-12-12 («firmo DF con 72 h») |
| **DG** | **Caja siempre operativa, nivel 3**: local primero + respaldo físico (réplica a una caja vecina, turno de la cajera y no del equipo, no-break, actualizaciones sólo fuera de horario) + contingencia en papel con talonario foliado preregistrado — ver 0.2c | ✅ Edgar, 2026-12-12 · costo de los no-break NO MEDIDO |
| **DH** | **El supervisor autoriza con su teléfono** (opción B): el teléfono muestra un QR firmado, de un solo uso y que vence en segundos, y el **lector de la caja lo lee** como un producto. Reemplaza el PIN de supervisor y el de quien recibe un retiro. Sin teléfono: un **PIN de respaldo** de seis números por persona, que la central comprueba (cambia los códigos impresos) | ✅ Edgar, 2026-12-14 (0.1b); el PIN de respaldo, 2026-12-23 |
| **DI** | **Un solo ticket en espera por caja** (F3). Con uno esperando, el de la pantalla se cobra; en espera no se entrega la mercancía, y cancelarlo lo autoriza la encargada y lo ve Prevención | ✅ Edgar, 2026-12-24 (antes cabían tres) |
| **DJ** | **La caja se usa como en la operación real** (se acaba el modo práctica): sin registrar no vende; vende sólo quien trabaja en la sucursal con el permiso de caja; la encargada confirma el fondo al abrir y el corte al cerrar; el turno es de quien lo abrió, y para que venda otra persona primero se corta. Con conexión ningún PIN pasa sin comprobarse. Lo simulado sigue marcado (`practica: true`): no va a Kepler, no se factura y no se suma con ventas | ✅ Edgar, 2026-12-26 |
| **DK** | **En la caja autorizan la encargada de tienda, el jefe de zona y Dirección General**; nadie se autoriza a sí mismo. A Dirección se le agrega la llave a su rol; el jefe de zona ya la alcanza por el suyo | ✅ Edgar, 2026-12-26 |
| **DL** | **La caja puede pedir la autorización a distancia** cuando nadie que autorice está en la tienda. (1) Todo menos el retiro, que mueve billetes y se autoriza ahí. (2) Le llega al jefe de zona; si en un minuto no contesta, también a Dirección. (3) Vence a los cinco minutos. (4) Sin límite de monto al empezar. (5) Se prende por sucursal, primero en Yurécuaro. Quien autoriza ve qué, cuánto, quién y por qué, y su teléfono firma ese contenido: la firma no sirve para otra solicitud. El PIN no se dicta | ✅ Edgar, 2026-12-26 |
| **DM** | **«Punto de venta» es la pantalla de las cajas de la Suite** (`/tienda/punto-de-venta`), sacada sólo del libro de la caja, sin Kepler: Resumen, Tickets, Turnos y efectivo, Ventas y Por cajera. La ven la encargada (sólo su sucursal), los jefes de zona, Prevención y Dirección; las cajeras no, porque dice cuánto debe haber en la gaveta, y quien tiene su turno abierto tampoco ve lo suyo. Reemplaza la sección «Caja de la Suite» de Arqueo de caja. Marcar un movimiento como revisado queda para una segunda etapa | ✅ Edgar, 2026-12-26 |
| D0 | Que la Suite opere la caja con dinero real (§6) | ⬜ Dirección General: R0–R3 no cobran en real y avanzan sin ella; R5 la exige |

### 0.1b DH — el supervisor autoriza con su teléfono (✅ firmada: opción B, 2026-12-14)

Edgar pidió cambiar el PIN de supervisor por el teléfono. Se compararon dos sentidos y se firmó el B:

| | A · la caja muestra el QR y el teléfono lo lee | **B · el teléfono muestra el QR y el lector de la caja lo lee** |
|---|---|---|
| Sin internet | sólo con red local, y la cámara del navegador exige https | **sí**: el teléfono firma y la caja comprueba con las llaves que ya trae con los usuarios (DF) |
| Que esté presente | no lo prueba: una foto del QR se autoriza desde otro lado | **lo prueba**: el teléfono tiene que estar frente al lector |
| Equipo | cámara del teléfono | que el lector lea QR desde una pantalla (**sin medir**) |

- **Por qué cambia algo:** hoy el PIN de práctica no se valida (`pin_sin_validar`); con el teléfono, cada autorización
  queda a nombre de la persona real (`authorized_by`).
- **Cómo funciona:** el supervisor registra su teléfono una vez en la Suite (la llave de firma se genera en el teléfono y
  no se puede exportar; la central guarda la pública y la reparte con los usuarios al nodo y a la caja). Para autorizar
  abre «Autorizar» y el teléfono muestra un QR con su clave, la hora y un contador, firmado. La caja lo acepta si la
  firma es buena, la persona tiene la llave del acto, no tiene más de unos segundos y el contador no se usó antes en
  esa caja. Una captura del QR sirve una sola vez y sólo esos segundos.
- **Alfabeto:** sólo `[A-Z0-9]`. El lector teclea como teclado, y un símbolo puede salir distinto según la
  distribución del teclado de la caja.
- **Dónde aplica:** quitar un renglón pasados los 15 s, cancelar un ticket y quien recibe un retiro.
- **Sin teléfono (DG, siempre operativa):** el PIN de respaldo (Edgar, 2026-12-23: el QR es lo que se usa y el PIN queda de
  respaldo). La central guarda sólo su huella y lo bloquea a los cinco fallos en 15 minutos. Sin red no se puede comprobar:
  pasa y queda marcado `pin_sin_validar`, que Arqueos por cajera muestra como «PIN sin comprobar».
- **Quién autoriza:** quien tiene `STORE_POS_AUTORIZAR` y la sucursal en su alcance, medido en cada autorización. Nadie se
  autoriza a sí mismo: si la única encargada está cobrando, autoriza otra persona con la llave.
- **Un solo uso:** con red lo decide un índice único de la central, para todas las cajas a la vez. Sin red, cada caja sólo
  sabe de los códigos que ella usó: el mismo código podría pasar en dos cajas sin red dentro del mismo minuto.
- **En la caja sin https** (nodo en http, DD): `crypto.subtle` no existe y la firma se comprueba con una librería chica,
  como la huella del libro (R1a).

| # | Rebanada | Estado | Se cierra cuando |
|---|---|---|---|
| QR.0 | **¿El lector lee QR desde una pantalla?** Paso nuevo del censo (`ops/cajas/censo-caja.ps1` v2) con `ops/cajas/qr-prueba.gif`: 154 caracteres de `[A-Z0-9]`, el largo y el alfabeto del código real; la ficha dice si lo leyó completo, mal o nada, y en cuánto tiempo | 🔨 herramienta lista | una caja por sucursal probada; si algún lector no lee QR, se decide antes de QR.1 (cambiar lector o quedarse en A ahí) |
| QR.1 | Registrar el teléfono y que muestre su código (`/tienda/autorizar`) y el PIN de respaldo | 🔨 | el teléfono de un supervisor real muestra un código que la central comprueba |
| QR.2 | La caja de práctica lee el código, lo comprueba (la central; sin red, la caja) y anota la autorización con la persona | 🔨 | prueba negativa: firma mala, vencido, repetido y persona sin la llave, rechazados |
| QR.3 | Códigos impresos de contingencia | ❌ | los reemplaza el PIN de respaldo (Edgar, 2026-12-23) |
| QR.4 | Quitar el PIN que nadie comprueba | 🔨 con conexión ya no pasa; sin conexión pasa y queda «sin validar» | cada sucursal tiene a alguien registrado y, con red, ninguna autorización queda como `pin_sin_validar` |

### 0.1c Lista para conectar la terminal bancaria (`[PDV.TPV]`, pedido de Edgar, 2026-12-14)

**Por qué.** La solicitud de tienda del 2026-10-05 (punto 4) pide crédito y débito por separado y la referencia, como en
Kepler. Además, en `[CB.101.6]` se midió que la cajera escoge mal entre crédito y débito: el depósito coincide con su
columna sólo en el 8 % de los casos. Si la terminal habla con la caja, la forma, la autorización y el importe los dice
ella, y el cobro se liga con su abono del banco sin que nadie lo teclee.

**Lo que ya quedó en la caja (sin banco todavía):**

- **Las formas de pago en un solo catálogo** (`caja-libro/formas-de-pago.ts`): Enter efectivo (SAT 01), F2 crédito
  (04), F3 débito (28) y F4 transferencia (03). Todo lo que no es efectivo pide la referencia del comprobante: el número
  de autorización o la clave de rastreo, de 4 a 30 letras o números. Una forma que el catálogo no conoce no se sella.
- **Cada pago del ticket lleva** `forma` (el código), `forma_sat`, `referencia`, `origen` (`manual` o `terminal`) y
  `terminal` (autorización, últimos 4, identificador de la terminal y afiliación, o `null`). Es el contrato que llenará
  la terminal; hoy lo llena la cajera. ⚠️ Cambió la forma de los pagos de `ticket_cerrado`, que sólo tenía datos de
  práctica, y ningún camino del servidor lee esos pagos todavía.
- **El enchufe** (`caja-libro/terminal-de-pago.ts`): la interfaz `TerminalDePago` (`disponible()`, `cobrar()`), inyectada
  con `TERMINAL_DE_PAGO`. Hoy vale `SIN_TERMINAL`: no está disponible y la caja pide la referencia a mano. Lo que conteste
  una terminal sólo se aplica si está aprobado, trae autorización, es tarjeta y es **el importe pedido al centavo**. Si
  la terminal no contesta, la caja vuelve a la referencia a mano: la terminal suelta sigue siendo el respaldo (DG).

**Lo que falta, y de quién es:**

| # | Rebanada | Estado | Se cierra cuando |
|---|---|---|---|
| TPV.0 | Formas, referencia y enchufe en la caja de práctica | 🔨 en código, 12 pruebas | una venta de práctica con crédito, débito y transferencia queda en el libro con su referencia y su clave del SAT |
| TPV.1 | **Tesorería pide a cada banco** la documentación de integración, un ambiente de pruebas, los modelos que aceptan y el costo (texto abajo) | ⬜ Tesorería | cada banco contesta por escrito |
| TPV.2 | El agente local habla con la terminal por la red de la tienda y la caja lo llama (el mismo agente que el plan contempla para cajón e impresora, §9 D5) | ⬜ espera TPV.1 | un cobro en el ambiente de pruebas del banco entra al libro con `origen: terminal` |
| TPV.3 | Censo de terminales: modelo, banco y conexión de cada una (el censo de cajas no las mide: son aparatos aparte) | ⬜ | la tabla del censo tiene todas las terminales |
| TPV.4 | Encenderla en una caja real | ⬜ espera D0 y la firma de Edgar | una semana sin cobro sin referencia en esa caja |

**El pedido a los bancos** (para que Tesorería lo mande a BBVA, por Total POS, y a Banorte, por Interredes / Payworks;
puede ir junto con el pedido del detalle de liquidaciones, `[CB.101.5]`):

> Buen día. En Mega Dulces estamos preparando nuestro sistema de punto de venta para que cobre con tarjeta en las
> terminales que ya nos renta su banco, sin que la cajera teclee el importe en la terminal. Les pedimos:
>
> 1. La documentación técnica para integrar la terminal con un punto de venta propio (cómo se conecta, por red o por
>    cable, y qué mensajes manda y recibe).
> 2. Un ambiente de pruebas y una terminal de pruebas para ensayar antes de cobrar en real.
> 3. Qué modelos de terminal aceptan esa integración y si las que tenemos hoy sirven o hay que cambiarlas.
> 4. Qué datos regresa la terminal en cada cobro: crédito o débito, número de autorización, referencia, últimos cuatro
>    dígitos, identificador de la terminal y afiliación.
> 5. El costo, los cambios de contrato o de comisión, y si piden alguna certificación.
> 6. Si la terminal puede seguir cobrando por su cuenta cuando no hay comunicación con el punto de venta.
>
> Quedamos atentos.

### 0.1d Clientes registrados en la caja (`[PDV.CLI]`, pedido de Edgar, 2026-12-14)

**Lo firmado** (Edgar, 2026-12-14, con las tres recomendaciones): aparecen **sólo los clientes de Alta de clientes ya
ligados a Kepler** (sin clave, Kepler no puede facturarlos), **de todas las sucursales** (un cliente compra donde le
queda) y la cajera ve **clave, nombre y RFC**; nada de dirección, teléfono, crédito ni constancia. Sin crédito ni precio
especial: hoy ningún ligado los tiene aprobados. Es la decisión D7 (§6): opcional y con una tecla.

**Lo que hace:**

- **Servidor** — `GET commercial/pos/customers` (`libs/commercial/src/lib/commercial-pos/pos-clientes.ts`), con la llave
  de la caja (`STORE_POS_LIBRO_SUBIR`), no la de Alta de clientes, que abre la bandeja entera. Lee
  `commercial.customer_onboarding_requests` (estado `ligada`, una vez por clave: gana la liga más reciente) y, por cada
  cliente, en qué bases de Kepler (`kepler_ods.kdud`) su clave tiene el **mismo RFC** y en cuáles es **otra persona**.
  No copia nada. Medido en prod: 69 ms.
- **Caja** — `F5 Cliente`: busca por nombre, nombre comercial, RFC o clave (sin acentos, cualquier orden), `↑↓` y
  `Enter` lo pone en el ticket; `Enter` vacío lo regresa a público en general. Si en el Kepler de esa sucursal la clave
  es de otra persona, **frena**; si su ficha no está, **avisa** y deja ponerlo. La lista se guarda en el equipo para
  vender sin red y dice de cuándo es.
- **Libro** — `ticket_cerrado` lleva `cliente: { clave, nombre, rfc }` o `null`. Cuando exista el paso que copia los
  tickets a Kepler (R4), el ticket entra allá a su nombre y se puede facturar; ese paso vuelve a revisar clave y RFC en
  la base de destino.

**Pendiente:**

| # | Qué | Estado | Se cierra cuando |
|---|---|---|---|
| CLI.0 | Lo de arriba, en la caja de práctica | 🔨 en código, 11 pruebas + 2 contra Postgres real | una venta de práctica a nombre de un cliente ligado queda en el libro con su clave y su RFC |
| CLI.1 | El aviso de privacidad simplificado que pide D7, en el ticket o en el mostrador | ⬜ Jurídico | el texto aprobado está en la caja |
| CLI.2 | El cliente en el ticket impreso y en la pantalla del cliente | 🔨 en código, 5 pruebas | el ticket impreso de práctica dice el nombre y el RFC |

**CLI.2, cómo quedó.** Hasta hoy la caja no imprimía ningún ticket de venta. Ahora, ya cobrado, `F9` imprime el ticket de
práctica en el mismo rollo de 80 mm de las reimpresiones de Kepler (`comercial/ticket-venta.ts`, un solo formato de ticket): arriba
«TICKET DE PRÁCTICA» con la fecha y la hora, el cliente con su clave y su RFC (o «Público en general»), quién atendió, cada
partida con su precio de mayoreo e impuesto, los totales (los mismos que la pantalla, de `totalesCaja`), cómo se pagó con su
referencia, el cambio y al pie «no es comprobante». La pantalla del cliente muestra a nombre de quién va el ticket.
⚠️ No es el ticket legal: le faltan el RFC y el régimen del emisor, el domicilio de la sucursal y un folio consecutivo
(§12 R1), y el aviso de privacidad (CLI.1). Esos entran cuando la caja venda de verdad.

### 0.1e Qué gana Mega Dulces con una caja propia — el plan de valor (`[PDV.VAL]`, pedido de Edgar, 2026-12-15)

> Edgar preguntó *«¿qué valores agregados le podemos dar a un PDV generado por nosotros?»* y pidió dejarlo como plan.
> Una caja que sólo cobra igual que la de Kepler no paga su costo: el valor está en lo que Kepler no deja hacer. Cada
> línea sale de un hecho ya medido en §1 y §4; lo que no está medido lo dice. Es lo que sigue **después** de la primera
> versión: no cambia el alcance de §7, lo ordena para cuando se abra.

**La condición de todo el plan.** Nada de esto vale mientras la caja sea de práctica. El valor empieza cuando la caja
manda el ticket a Kepler (D1, R4, con interruptor y ensayo: ley 7) y cuando el ticket impreso es el legal (§12 R1).
Mientras convivan las dos cajas, la cajera hace doble trabajo, así que el piloto de Yurécuaro (D4) debe ser corto.

**Las nueve líneas, ordenadas por dinero contra esfuerzo** (la regla de Edgar; el tamaño de cada una se cuenta con las
cinco preguntas del [método §A.5](../../METODO_DE_TRABAJO.md#a5-el-tamaño-se-cuenta-no-se-supone) al abrirla, no antes):

| # | Línea | Qué gana el negocio | El hecho que la justifica | Ya hecho en la caja | Lo que falta |
|---|---|---|---|---|---|
| **V1** | **Control del efectivo y excepciones por cajera** | Saber por primera vez el faltante real por cajera y por turno | En Kepler, borrar no deja huella: 0 tickets cancelados y 0 capturas en la bitácora manual en 28 días. El «contado» del corte es igual al esperado en el 92.2 % de los cortes: no es un conteo | Nada se borra; quitar pide supervisor y motivo; apertura y retiro pieza por pieza; libro con cadena íntegra (R1) | ⚠️ Corregido el 2026-12-15: el faltante por cajera **ya existe** (Arqueos por cajera y Revisión, del arqueo ciego, en las ocho sucursales). Lo que faltaba son las excepciones de la caja —quitados, cancelados, gaveta abierta a mano—, que sólo guarda el libro de la caja: R1 en código (abajo) |
| **V2** | **El efectivo, de la caja al banco** | Cada peso con un solo camino: retiro → Caja General → depósito → banco | El banco prueba el depósito de efectivo pero no dice de qué sucursal ni de qué cortes viene | El retiro de la caja tiene folio, piezas y autorización | Ligar el folio del retiro con su entrada a Caja General y con el depósito, y verlo en el Cuadre 3 vías |
| **V3** | **El cliente identificado y la factura sin recaptura** | Historial de compra por cliente, precio o crédito por cliente, aviso al volver lo que suele comprar; la factura desde el ticket sin volver a teclear | 99.2 % de los tickets van a «CONTADO»; ~58 facturas al día se hacen desde un ticket y hoy se recapturan | `F5` pone al cliente ligado, el ticket lo guarda con clave y RFC (PDV.CLI) | Que el ticket a su nombre llegue a Kepler (R4) y se facture de ahí; después, el QR de autofactura (fuera de la primera versión, §7) y la meta de identificación (D7, Dirección) |
| **V4** | **Evidencia de promociones para cobrarle al proveedor, y sell-out** | Cada promoción que paga un proveedor queda probada con ticket, sucursal y hora; el sell-out por producto y hora se le puede mostrar o vender | NO MEDIDO: cuánto se deja de cobrar hoy a los proveedores por promociones. Se mide antes de abrir la línea | El libro guarda cada renglón con su precio y su escalón | La medición de lo que se deja de cobrar; el reporte por proveedor y promoción, desde el libro y no desde Kepler |
| V5 | **Un solo precio, explicado** | Menos diferencias en caja y en etiqueta; ticket promedio más alto con el aviso de mayoreo | Conviven cuatro resolvedores de precio que no coinciden (§4 #8); el gemelo reproduce el 99.74 % de los renglones (§17) | El motor de cotizaciones en la caja; «lleva N más» y la pantalla del cliente con el ahorro de cada renglón | Que etiqueta, verificador y caja usen el mismo resolvedor (`[VAC.L2]`) |
| V6 | **Siempre vende** | La sucursal no deja de cobrar si se cae la red o el servidor de Kepler | Hoy la caja de Kepler depende del servidor de la sucursal (§1) | Vende sin red y envía sola al volver (R1, probado en prod); DG nivel 3 firmada | R2b y R2c (§0.2b, §0.2c) |
| V7 | **Tarjeta sin doble captura** | Sin teclear el importe dos veces; cada cobro con tarjeta se casa solo con el abono del banco | La terminal hoy va suelta (§7) | La caja lista para la terminal (`[PDV.TPV]`, §0.1c) | TPV.1: Tesorería manda el pedido a los bancos; después, el agente local |
| V8 | **El inventario se mueve al vender** | Faltantes por sucursal al momento, sugerido de pedido, aviso de caducidad al cobrar | El sugerido de Kepler nunca se configuró | La venta queda en el libro al momento | Leer el libro para faltantes y sugerido; cruzar con caducidades de Tienda |
| V9 | **Cambios en días, sin el proveedor** | Lo que Edgar pide en la caja sale en días | El proveedor vuelve a descargar sus programas en cada apertura: nada se corrige desde fuera (§1) | La caja es código nuestro | Nada aparte: llega con la primera versión |

**El orden que se recomienda:**

1. **V1 y V2, efectivo.** Mueven dinero directo, la mitad ya está construida y no dependen de nadie fuera.
   V1 se puede abrir con la caja de práctica: el tablero lee el libro que ya existe.
2. **V3, cliente y factura.** Quita la recaptura diaria y abre el historial; depende de R4.
3. **V4, promociones.** Es la que más encaja con trade marketing, pero primero se mide cuánto dinero hay.
4. V5 a V8 avanzan con sus propios items (`[VAC.L2]`, R2b/R2c, `[PDV.TPV]`); V9 llega sola.

**Lo que decide Edgar** (con recomendación):

| # | Pregunta | Recomendación |
|---|---|---|
| DV1 | ¿Se abre V1 (tablero de excepciones por cajera) antes de que la caja venda de verdad? | ✅ **Sí**, firmada por Edgar el 2026-12-15 |
| DV2 | ¿Se mide primero el dinero de V4 (promociones sin cobrar al proveedor)? | ✅ **Sí**, firmada por Edgar el 2026-12-15; medida el mismo día: abajo |
| DV3 | ¿Qué meta de clientes identificados se pone para el piloto? | La pone Dirección (D7); sin meta, V3 no se puede medir |

**Cómo se mide cada línea al cerrarla** (antes y después, en el mismo universo): V1, faltante por cajera y turno con su
arqueo ciego; V2, depósitos ligados a su sucursal y corte; V3, tickets con cliente y facturas sin recaptura; V4, dinero
cobrado a proveedores con evidencia del libro; V5, renglones al centavo entre caja, etiqueta y verificador; V6, minutos sin
vender por falla; V7, cobros con tarjeta casados con el banco; V8, faltantes avisados antes de agotarse.

**V1, R1: cómo quedó** (2026-12-15; ficha mediana con el «sí» de Edgar a D1–D3: vive en Arqueos por cajera, la práctica
se muestra marcada y aparte, sin umbral).

- **La caja anota la gaveta.** Cada vez que el sensor ve la gaveta pasar de cerrada a abierta, la caja escribe
  `gaveta_abierta` con su motivo: `cobro_efectivo`, `apertura_turno`, `retiro`, `arqueo` o `calibracion` si la abrió
  la caja en los 3 s anteriores, y `sin_orden` si no: ésa es la excepción («abierta a mano»). Que la impresora vuelva a
  contestar no cuenta como apertura. Sin sensor no hay aperturas, y la pantalla dice «Sin dato», no cero.
- **La central lo cuenta del libro.** `GET commercial/pos/exceptions` (llave `RECONCILIATION_VER`, la de la pestaña,
  recortado a las sucursales de cada quien): por sucursal y cajera de la Suite, tickets, quitados con supervisor y su
  importe (bajar uno cuesta un precio), correcciones en 15 s, cancelados, gaveta abierta a mano y retiros, con impuestos;
  práctica y real nunca se suman. Trae los actos detrás de cada cifra (tope 1,000, y lo dice si hay más) y la edad del
  libro. Sólo lee `commercial.pos_events` e `identity.users`: nada de Kepler.
- **La pantalla.** «Caja de la Suite», al final de Arqueos por cajera, con el periodo de la ventana de arriba; cada cajera
  se abre a sus actos («Quitó Paleta · Cliente ya no lo quiere · ticket P-000001 −$37.50»).
- **Probado:** 9 pruebas de la regla de la gaveta y del acto, 4 del texto en pantalla, 4 de la llave y el periodo, y 7
  contra Postgres real (corren en el CI: importes a mano, día de México, alcance, tope y otro tenant). La consulta se
  ejerció en prod con el rol de la app sobre los 17 actos de práctica y cuadró a mano. Mutación de la regla de la gaveta: rojo.
- **Auditoría de diseño** (nivel C, agente que no la construyó): sus dos 🔴 se arreglaron antes de soltar —la sección
  no se refrescaba con «Actualizar» ni con la encuesta de 60 s, y con más de 1,000 actos el aviso de tope no decía
  cuántos faltaban de cada cajera (ahora «Se ven N de M», y una prueba contra Postgres real fija que las cifras de cada
  cajera suman lo mismo que sus actos)—, y tres 🟠: la petición vieja se cancela, los rótulos dicen su base y la práctica
  va en su propio grupo. **Deuda con nombre:** tickets y retiros todavía no se abren a sus actos; «Sin dato» en la gaveta
  no distingue una caja sin sensor de una cajera que sólo cobró con tarjeta, y un sensor que se desconecta a media
  jornada da una cifra incompleta (el libro no registra cuándo hubo sensor). La página de arriba trae deuda propia que la
  auditoría también nombró (una falla de carga se pinta como «no hubo cortes», 600 cortes sin aviso de tope).
- **Falta:** que Edgar la mire en prod con su cuenta; R2, quién autorizó (llega con el QR del supervisor, DH).

**DV2, cómo salió la medición** (2026-12-15, prod en sólo lectura). Lo que se deja de cobrar a los proveedores por
promociones **no se puede medir hoy**, y no por falta de consulta: el dato que decide qué promoción paga un proveedor
no está en ninguna base.

- **El pacto no existe como dato.** `commercial.promo_agreements` (el formato MKTN001 del módulo MKT.1) tiene cero
  filas: los pactos viven en papel o en MDTask. Las promociones de Kepler (`kepler_ods.kdpv_descuxq`) dicen producto,
  umbral, porcentaje y vigencia, pero no quién las paga, y el renglón de venta no dice qué promoción se le aplicó.
- **Lo que sí se midió:** el descuento de mostrador (sólo desde el 2026-08-14, cuando Kepler empezó a guardar el precio
  de lista en el renglón), la parte que se puede atribuir a una promoción vigente por sucursal, producto y unidad (casi
  toda de una sucursal), y lo que ya se cobra con notas de proveedor por promoción o apoyo. Las cifras quedan fuera de
  este documento, que es público.
- **NO MEDIDO:** la venta de telemarketing y crédito (el cruce de documentos no terminó en tiempo razonable), el valor
  de la mercancía «gratis» (sale a un centavo y no deja importe), y la resta entre lo pactado y lo cobrado.
- **Decisión que se desprende:** V4 no sube en el orden. El paso barato es que trade marketing capture los MKTN001 en
  MKT.1 (o se traigan de MDTask) y, con un mes de pactos capturados, se vuelve a medir. Con eso la caja de la Suite
  podría ligar cada renglón a su promoción y a quién la paga; sin eso, ningún reporte puede decir cuánto se reclama de menos.

### 0.1f La caja no depende de Kepler (DI, Edgar, 2026-12-15)

> *«Nuestro PDV no debe depender de nada de Kepler, debe adaptarse en la estructura de la base de datos, pero debe
> mantenerse su sistema autónomo y no deben abrir para nada Kepler.»* — Edgar, 2026-12-15.

**Cómo se lee:** la caja y la central son el libro (DA); Kepler recibe una copia después (R4), y para eso el dato de la
caja tiene la forma que Kepler necesita (claves de producto y cliente, unidades, formas de pago). Pero la caja **no
consulta a Kepler para operar** y la cajera **no abre Kepler** en ningún momento: ni turno, ni retiro, ni corte, ni precio.
Lo que la caja necesita le llega por la central y lo guarda en el equipo.

**Lo que hoy todavía depende de Kepler** (medido en el código de `/tienda/caja` el 2026-12-15), cada una con lo que la
reemplaza:

| # | Dependencia | Dónde | La reemplaza |
|---|---|---|---|
| AUT.1 | ⚠️ Corregido el 2026-12-15: el precio **no** se le pedía a Kepler. Cada escaneo le preguntaba a la central de la Suite (que lo arma del ODS) y, si tardaba más de 2.5 s, usaba la copia del equipo; con esa copia anotaba **0 % de IVA e IEPS** en el libro | `VerificadorService.buscar` | ✅ R1 en prod y mirado (2026-12-15): la caja cobra de su copia, con las tasas, y la central sólo la refresca; 200 de 200 coinciden con la consulta en vivo |
| AUT.2 | F8 hace el arqueo real sobre el turno de Kepler; la caja lee los turnos de Kepler y avisa «Kepler pide retiro» | `ArqueoService` (turnos de Kepler), `elegirTurnoDeCaja` | ✅ R1 y R2 en prod y mirados (2026-12-15): el turno, el retiro y el corte son de la caja y salen de su libro, y la encargada ve la diferencia de cada corte |
| AUT.3 | Los límites de la gaveta están escritos en el código, y PDV.5 decía traerlos de Kepler | `avisoGaveta`, `maximoGaveta` | ✅ R1 en prod y mirado (2026-12-15): la regla vive en la Suite, por sucursal y con excepción por caja, con dueño y vigencia; cada turno guarda la que regía al abrir. ✅ R2 en prod y mirado (2026-12-16): la pantalla «Límites de la gaveta» para fijarla, con su llave |
| AUT.4 | Al poner un cliente, la caja frena si en la ficha de Kepler de su sucursal la clave es de otra persona | `pos-clientes.ts` (central), sobre `kepler_ods.kdud` | ✅ R1 en prod y mirado (2026-12-16, D1 y D2 de Edgar): la lista sale sólo de Alta de clientes, entran también los que esperan su clave, y la caja ya no frena ni avisa por el Kepler de su sucursal. R2 (2026-12-16): la respuesta deja de mandar los campos de Kepler, y la revisión de la clave pasa a R4, que es donde se copia a Kepler |
| AUT.5 | La copia de precios del equipo se bajaba entera cada 30 min: entre una bajada y otra, un precio que cambió en el ODS no llegaba a la caja | `actualizarPrecios`, `REFRESCO_COPIA_CAJA_MS` | ✅ R1 en prod y mirado (2026-12-21, pedido de Edgar, `1491c2dc8`): al cerrar cada ticket la caja compara la huella de su copia con la de la lista vigente y pide sólo los productos que cambiaron |

AUT.1 a AUT.3 son rebanadas por abrir, con su ficha; ninguna se toca en V1.

**AUT.1, R1: cómo quedó** (2026-12-15; ficha mediana con el «sí» de Edgar y **DA1: la copia se refresca cada 30 min**).

- **La caja cobra de su copia.** Cada escaneo, y el verificador de F6, se resuelven contra la copia de precios guardada
  en el equipo, sin red. Sólo si no hay copia de esa sucursal con la que se pueda cobrar (ninguna, o de un formato
  anterior) se le pregunta a la central, como antes. La edad no invalida la copia: sin red se sigue vendiendo y la
  cabecera dice «Copia de precios hace N min»; pasados 45 min sin refrescarse dice «Precios de hace N: no se han
  podido actualizar». «Turno y equipo» trae «Actualizar precios» para hacerlo al momento.
- **La copia lleva las tasas** (formato 6): IVA e IEPS de cada producto, con la misma función que la respuesta en vivo
  (`tasasDeFila`), así que con red y sin ella cobra lo mismo. Medido en prod antes de escribirla: ninguna ficha de las
  sucursales revisadas trae la tasa vacía. **DA2**: si una copia no trae tasas, el producto no entra al ticket; nunca
  más un 0 % inventado. Subir el formato hace que el verificador de tienda y el checador del vendedor vuelvan a bajar
  su copia una vez.
- **Un código en dos productos se declara** también desde la copia, con sus candidatos (`[TDA.9]`); antes la copia se
  quedaba con el primero.
- **Rótulos:** «Precios de Kepler» y «Kepler no contestó en vivo» ya no existen; lo que queda con «Kepler» en la caja
  es el turno y el arqueo de AUT.2.
- **Probado:** 10 pruebas de la copia (sin red no sale ninguna petición; las tasas, el 0 % medido contra el hueco, el
  código ambiguo, el formato viejo, otra sucursal, el refresco de 30 min) y 3 de paridad de tasas en el servidor.
  Mutaciones (quitar la ambigüedad, inventar el 0 %): rojo.
- **R2 (2026-12-16, pedido de Edgar: «sigue con AUT.1 R2»):** cada renglón del ticket guarda en el libro
  `precio_de`: `{ fuente: 'copia', copia_al }` si el precio salió de la copia del equipo (la de cobrar o el respaldo),
  con la hora en que la central armó esa copia, o `{ fuente: 'central', copia_al: null }` si salió de la consulta en
  vivo. Antes, un precio de la copia del equipo no se distinguía en el libro de uno en vivo. Un renglón armado antes del
  cambio se sella con `null` («no se sabe»), nunca con un dato inventado. Un solo camino agrega renglones a la caja
  (`agregarPorCodigo`), y por ahí pasa. Sin tabla, sin permiso y sin cambio en la pantalla. Probado: 4 pruebas
  (la regla y el ticket sellado que la central acepta); 643 de la tienda en verde. ✅ **En prod y mirado** (`e9e3fcd67`):
  en Yurécuaro, práctica, un ticket cobrado de la copia del equipo armada un minuto antes guardó en el libro
  `precio_de: { fuente: 'copia', copia_al }` con esa hora; los tickets de antes del cambio no traen el dato.

**AUT.2, R1: cómo quedó** (2026-12-15; ficha mediana con el «sí» de Edgar a DT1, DT2 y DT3).

- **Lo medido antes de escribir:** desde la caja nunca se guardó un arqueo real. Su libro sólo lo usó la cuenta de
  prueba, y esa cuenta no tiene ningún conteo en el Arqueo. El Arqueo de Tienda sí está vivo y no se toca. Además, el
  turno de la caja vivía sólo en memoria: una recarga perdía el fondo y los retiros, aunque el libro sí los tenía.
- **DT1 — dentro de la caja manda su propio turno.** F7, F8 y el cierre ya no leen los turnos de Kepler ni guardan
  arqueos en ellos, y se quitaron los avisos «Kepler pide retiro», «retiros en Kepler sin contar» y «caja · folio» de
  Kepler. El arqueo de un turno de Kepler se sigue capturando en Arqueo de Tienda hasta que la venta sea real (R4).
- **El turno sale del libro.** Al abrir la pantalla con el libro activo, la caja busca el último `turno_abierto` sin
  `corte` ni `turno_cerrado` después y rearma el fondo, los retiros y el efectivo cobrado (lo aplicado en efectivo;
  el cambio ya va descontado). Mientras el turno siga abierto, sus actos no se podan de la copia local aunque pasen
  los días de copia. Si el libro no se puede leer, la caja lo dice y no inventa un turno.
- **DT2 — el corte se cuenta a ciegas.** F7, el botón «Corte» y «Corte y cierre del turno» abren el conteo pieza por
  pieza. Al entregarlo se anota el acto `corte` con lo contado, lo esperado (fondo + efectivo cobrado − retiros,
  calculado con el libro, no con la memoria de la pantalla) y la diferencia (contado − esperado: negativa, faltó
  dinero), y el turno se cierra. El `corte` cierra el turno por sí solo: si `turno_cerrado` no alcanza a guardarse,
  no queda abierto ni se cuenta dos veces. La cajera ve «contaste $X» y nunca la diferencia. No hizo falta migración:
  el tipo `corte` ya estaba en el protocolo y en el CHECK de la base.
- **DT3 — un turno, una cajera.** Salió «Relevo de cajera»: el relevo es un corte y una apertura nueva. El corte
  guarda quién abrió el turno (`cajera`) y quién contó (`actor`). Para cortar ya no se pide el permiso del Arqueo:
  quien abre el turno lo puede cerrar, y así ningún turno se queda sin salida.
- **El límite de la gaveta** (aviso y máximo) ahora aplica siempre, porque el retiro propio siempre lo puede bajar.
  Sigue escrito en el código: es AUT.3.
- **Probado:** 8 pruebas nuevas, con los actos que arma la pantalla y sellados por el libro: el turno rearmado y su
  esperado hecho a mano (efectivo, tarjeta y pago mixto), un turno anterior que no se mezcla, el corte que cierra
  solo, el acto que la central aceptaría y un monto faltante que frena en vez de sumarse como cero. También la poda:
  el turno abierto no se poda, y ya cerrado sí. Mutaciones (podar el turno abierto; contar como efectivo cualquier
  forma de pago): 4 en rojo. Toda la tienda: 39 archivos y 603 pruebas en verde.
- **Falta:** la diferencia del corte para la encargada, que es R2 (abajo). `elegirTurnoDeCaja` queda sin uso en la caja;
  se quita junto con su prueba cuando nadie más la pida.

**AUT.2, R2: cómo quedó** (2026-12-15; la segunda rebanada de la misma ficha).

- **Dónde se ve:** en Arqueos por cajera, la sección «Caja de la Suite» trae la columna **«Corte»**, con lo contado
  contra lo esperado. Dice «Faltan $X», «sobran $Y», los dos por separado (nunca se netean: un faltante tapado por un
  sobrante es justo lo que hay que ver), «Cuadra» o «Cuadran sus N cortes». Sin corte en el periodo dice «Sin corte»,
  no «Cuadra», y un corte que no trae lo esperado se cuenta aparte («1 sin lo esperado»). Cada corte se abre en la
  misma fila: hora, lo contado contra lo esperado, quién contó si no fue la cajera, y la diferencia con su signo.
- **A quién se le atribuye:** a la cajera que abrió el turno (DT3), aunque haya contado otra persona. Una cajera que
  sólo cortó en el periodo (su turno se abrió antes y no vendió en él) también tiene su renglón.
- **De dónde sale:** `GET commercial/pos/shift-closings`, sólo del acto `corte` del libro, sin Kepler, con la misma
  llave que las excepciones (`RECONCILIATION_VER`): lo ve quien supervisa los arqueos, nunca la cajera. La diferencia
  se calcula una vez, en la consulta (contado − esperado). Va en su propio endpoint porque la prueba de llaves de las
  excepciones fija las dos funciones que lee su servicio, y no se cambia una prueba que ya existe. Si los cortes no se
  pueden leer, las excepciones se siguen viendo y la columna dice «No se leyó», con «Reintentar».
- **Probado:** 5 pruebas de integración contra Postgres en el CI, con `app_runtime` y la transacción revertida:
  - por cajera, con importes hechos a mano;
  - el corte contado por otra persona se le atribuye a la cajera del turno;
  - un corte sin lo esperado se cuenta aparte;
  - el día de México, el alcance por sucursal y el tope;
  - paridad entre las cifras de cada cajera y sus cortes;
  - otro tenant no ve nada.

  Además, 2 pruebas de la llave y 5 de la pantalla (faltante y sobrante sin netear, la cajera que sólo cortó, ningún
  corte de otra sucursal mezclado). ngc de la sección: 0 errores, con un control que sí da rojo.
- **Falta:** mirarla en prod con un corte de práctica hecho en la caja.

**AUT.3, R1: cómo quedó** (2026-12-15; ficha mediana con el «sí» de Edgar a DL1–DL4).

- **Lo medido antes:** en Kepler el límite se teclea al abrir cada turno. Hay cajas con muchas combinaciones distintas
  en tres meses, valores imposibles (cero, o el aviso arriba del máximo) y algunos diez veces mayores. El par más usado
  es estable por sucursal, y en las dos tiendas grandes cambia de caja a caja. Por eso la regla es de la sucursal con
  excepción por caja, y no se copia de Kepler.
- **Las decisiones (Edgar):**
  - **DL1:** la regla es de la sucursal; una caja puede tener la suya, y la de la caja gana.
  - **DL2:** la fija quien supervisa (supervisor y Dirección), no la encargada. Con su propia llave, en R2.
  - **DL3:** sin regla, la caja dice «Sin límite de gaveta fijado» y sigue vendiendo. No se inventa un número.
  - **DL4:** cada turno usa la regla que regía al abrir y la guarda en `turno_abierto`.
- **Dónde vive:** `commercial.pos_cash_limits`, con aviso y máximo en pesos, vigencia por fecha (desde incluido,
  hasta excluido), quién la fijó y por qué. Las de una misma sucursal y caja no se pueden encimar en el tiempo (la base
  lo impide). La app sólo la lee: cambiarla queda para R2, con su llave.
- **Cómo llega a la caja:** `GET commercial/pos/cash-limits/current` da la regla que rige hoy para el equipo. La caja
  la baja al abrir y cada 30 min, sin pasar por el service worker, y la guarda en el equipo para abrir turno sin red. Al
  abrir el turno, la regla viaja dentro del acto: si después se cambia, ese turno no.
- **En pantalla:** el menú dice el aviso y el máximo del turno, o «sin límite de gaveta». Sin regla, la caja dice
  «Sin límite de gaveta fijado» y no frena. Con regla, el aviso y el freno de siempre. Los números que estaban escritos
  en el código ya no existen.
- **Probado:**
  - 8 pruebas contra Postgres en el CI, con `app_runtime`: la vigencia que termina el día que empieza la siguiente, la
    caja que gana sólo para sí, sin regla, equipo sin registrar, otro tenant, que la app no puede escribir, y que dos
    reglas encimadas se rechazan mientras una de caja convive con la de su sucursal;
  - la migración prueba sus propios casos negativos al aplicarse;
  - 3 de la llave y 12 de la caja (umbrales exactos, la vigencia, el acto sellado por el libro y rearmado, el turno
    viejo sin regla, la regla a medias que frena, lo guardado en el equipo y la descarga sin service worker);
  - mutaciones (ignorar el límite al medir el nivel, no guardarlo en el acto, no revisar el alcance): rojo en las tres.
    Toda la tienda: 42 archivos y 622 pruebas en verde.
- **En prod y mirado** (2026-12-15, Yurécuaro, práctica): sin regla fijada, la caja dice «Sin límite de gaveta fijado»,
  el turno guarda `limite_gaveta: null` en la central y vuelve igual al recargar. Al aplicarla, la prueba negativa de la
  migración la frenó sin defecto: leía la primera línea del error de knex, que es el SQL. Ahora compara el código y la
  restricción de Postgres.
- **Falta:** R2, la pantalla para fijar la regla, con su llave repartida a supervisor y Dirección. Mientras no haya
  regla, la caja dice que no la tiene.

**AUT.3, R2: cómo quedó** (2026-12-15; pedido de Edgar sobre DL1–DL4 ya firmadas).

- **La pantalla:** `/tienda/limites-gaveta`, «Límites de la gaveta», tipo `catalogo`. Arriba, cuántas cajas hay y
  cuántas están sin límite. Un renglón por lugar donde rige una regla: «Toda la sucursal» o la caja que tiene la suya.
  Primero las sucursales con cajas sin límite. La fila abre la ficha con la regla, las anteriores y «Quitar límite».
  «Fijar límite» abre una ventana con la sucursal, para quién, el aviso, el máximo y por qué; desde un renglón, la
  sucursal y la caja ya vienen puestas.
- **La llave (DL2):** `STORE_POS_LIMITE_FIJAR`, repartida por la migración a `supervisor`, `direccion` y
  `superadmin`. Ver, fijar y quitar piden esa llave. El alcance que se exige es el de lectura, porque Dirección tiene
  escritura «none» en todas las sucursales (ID.17). La llave autoriza el acto y el alcance dice en qué sucursales.
- **Cambiar no es editar (ley 3):** fijar una regla siempre es desde hoy. La que regía para el mismo lugar termina hoy;
  si había empezado hoy mismo (un error de dedo), se anula, porque nunca rigió sola un día. Quitar es lo mismo sin una
  nueva. La app sólo puede insertar y escribir las columnas del cierre y de la anulación. Un trigger frena editar el
  aviso, el máximo o el dueño, rehacer un cierre o borrar, también al dueño de la tabla. Cada turno ya abierto se queda
  con la suya (DL4).
- **Idempotente:** cada ventana manda su identificador. El mismo envío dos veces guarda una regla. Si el servidor
  rechaza, el siguiente intento va con otro identificador; si no contestó, con el mismo.
- **Probado:**
  - la migración prueba sus propios casos negativos al aplicarse;
  - 10 pruebas contra Postgres como `app_runtime`: fijar, anular el mismo día, terminar otro día, la regla de caja,
    quitarla, el envío repetido, montos imposibles, cajas ajenas o dadas de baja, reabrir lo terminado y otro tenant;
  - 8 de las llaves y del alcance;
  - 12 de la pantalla (renglones, cuenta, montos tecleados, el doble clic, el identificador del reintento, que la
    tabla no se descuadre y que quitar pida confirmación con el botón de peligro).
- **Mirado en prod (2026-12-16, con superadmin):** se fijó un límite de prueba muy alto para toda la sucursal de
  Yurécuaro, tecleado con `$` y comas y con doble clic. Quedó una sola regla y la caja de Yurécuaro la bajó con la
  misma id. Después se quitó desde la ficha: como empezó ese día quedó anulada, con su motivo, y la ficha la muestra en
  «Antes». La tabla quedó sin reglas vivas.
  - **Dos defectos encontrados al mirar y arreglados:** en los renglones «Sin límite» las celdas «—» llevaban una
    clase con `display: block` y se apilaban en una columna; y la confirmación de quitar pintaba «Cancelar» y «Quitar
    límite» iguales. Ahora quitar va en rojo de peligro y «Cancelar» discreto. Cada uno tiene su prueba, que da rojo
    con la versión anterior.
  - **No mirado con supervisor ni con Dirección**, que son los papeles que la usan: falta que una persona de cada uno
    entre de nuevo (la llave llega con el siguiente inicio de sesión) y la abra.
- **Fuera de R2:** programar una regla para otro día y ver qué límite tuvo cada turno pasado. El límite de cada turno
  ya está en su `turno_abierto` y en el menú de la caja.

**AUT.4, R1: cómo quedó** (2026-12-16; ficha mediana con el «sí» de Edgar, **D1 (b)** y **D2 (a)**).

- **Medido antes:** de los clientes ligados, la caja no frenaba a ninguno en las 8 sucursales; avisaba de 3, todos en
  una sola sucursal. Tres altas esperaban su clave de Kepler y no salían en la caja. O sea que la revisión contra Kepler
  no frenaba a nadie, pero la caja seguía dependiendo de los maestros de clientes de Kepler.
- **La lista sale sólo de la Suite.** `GET commercial/pos/customers` lee Alta de clientes y nada de `kepler_ods`:
  - los ligados, una vez por clave (gana el alta más reciente);
  - los que esperan su clave (D1), una vez por alta y con `clave: null`. No se juntan por RFC, porque el genérico de
    público en general lo comparten clientes distintos.
- **La frescura** es la de la tabla de la Suite, leída en la misma consulta; ya no la de las fichas de Kepler.
- **El ticket guarda al cliente por su alta:** `{ id, clave, nombre, rfc }`, con la clave en `null` si aún no la tiene.
  Una copia del equipo bajada antes trae clientes sin alta; esos van con `id: null`, nunca `undefined` (el libro no lo
  admite). La caja muestra «clave pendiente» y el papel imprime el nombre sin paréntesis.
- **El freno sale de la caja (D2).** «En el Kepler de esta sucursal la clave es de otra persona» ya no lo ve la cajera.
  Se revisa al copiar el ticket a Kepler y le toca a Comercial (AUT.4 R2, junto con R4). La respuesta sigue mandando
  `sucursales` y `otra_persona` vacíos sólo para que una caja con la versión anterior en caché no truene; se quitan en R2.
- **Probado:**
  - 3 pruebas contra Postgres como `app_runtime`:
    - la lista, con fichas de Kepler que contradicen el alta;
    - una negativa: sin la tabla `kepler_ods.kdud` la lista sale igual, y una consulta que sí la lee truena;
    - otro tenant;
  - 3 de la llave y la frescura (la de frescura da rojo con el controlador anterior);
  - las de la caja: búsqueda del que espera su clave, el ticket con `null`, la copia vieja, el papel y que la revisión
    por sucursal ya no exista.
- **Mirado en prod (2026-12-16, Yurécuaro, práctica, con superadmin):**
  - la caja listó a los ligados y a los que esperan su clave;
  - uno que espera su clave salió como «clave pendiente», sin freno ni aviso;
  - uno ligado salió con su clave;
  - en el libro, el primer ticket guardó el alta vigente del cliente (no la cancelada) con `clave: null`, y el segundo,
    su alta y su clave;
  - el turno se abrió y se cerró con su corte, como estaba.
  - **Hallazgo anterior a AUT.4, arreglado el mismo día (abajo):** justo después de cobrar, F5 no hacía nada ni avisaba (la caja sólo
    atendía F8, F9 y el escaneo hasta empezar otro ticket).
  - **Pruebas contra la base en el CI** (corrida del 16 de diciembre sobre `51d479d82`): las de AUT.3 R2 pasaron
    (10 de 10 y 8 de 8). La de AUT.4 truena al sembrar: un RFC de prueba de 14 caracteres en una columna de 13. Era
    defecto de la prueba, no de la caja; se corrige en el commit de este renglón. ✅ **Medido** en la corrida sobre
    `c18418664` (16 de diciembre, en la noche): las 3 de `pos-clientes` pasaron contra Postgres real, ninguna saltada, y
    también las de la caja que corren ahí (`pos-caja` 7, `pos-excepciones` 7, `pos-limites` 8, `pos-limites-fijar` 10).

**AUT.4, R2: cómo quedó** (2026-12-16; pedido de Edgar: «haz 1 y 3 y la lista para Comercial»). ✅ En prod y mirado
(`b1ec27ec6`): la caja de Yurécuaro pidió la lista y cada cliente llegó sólo con `id`, `clave`, `nombre`,
`nombre_comercial` y `rfc`.

- **Por qué no se hizo la revisión al copiar a Kepler:** ese paso es R4, que no ha empezado (espera DB: el ticket llega a
  Kepler por un servicio del proveedor, con costo y plazo NO MEDIDOS). Sin traductor no hay dónde revisar.
- **La revisión quedó escrita en R4** (tabla de rebanadas, §0.5): antes de mandar un ticket con cliente, su clave tiene que
  existir en el Kepler de esa sucursal con el mismo RFC; si no, el ticket no sale a su nombre y queda para Comercial.
- **La respuesta ya no trae `sucursales` ni `otra_persona`.** Medido antes en prod: sólo superadmin había pedido la
  lista, y la caja no tenía ninguna venta real, así que ninguna caja con la versión anterior podía tronar. Prueba nueva
  sin base (la forma de cada cliente): verde con el cambio, roja con el servicio anterior.
- **Lo que hoy encontraría R4** (medido en prod, sólo lectura, 2026-12-16): ningún cliente ligado tiene su clave a
  nombre de otra persona en ninguna sucursal. Tres altas recientes no tienen ficha en el Kepler de La Piedad Abastos
  y sí en las otras ocho; no es atraso de la ingesta, porque esa base sí tiene las demás altas de esos días. La lista,
  con nombres, se le entregó a Comercial fuera del repo (el repo es público).

**AUT.5, R1: cómo quedó** (2026-12-21; pedido de Edgar: «mientras todo esté sano debe tomar los precios del ODS; cada
ticket nuevo debemos detectar los cambios de precios y sólo actualizar los que hayan cambiado»). ✅ En prod y mirado
(`1491c2dc8`, 2026-12-21).

- **Cuándo revisa:** al cerrar cada ticket (mientras el cliente se va, para que el siguiente ya cobre al día) y cada
  30 min. Al abrir el turno se sigue bajando la copia completa: es la red de seguridad.
- **Cómo:** la caja manda la huella de su copia (`GET /kp/precios-huella`). Si es igual a la de la lista vigente de su
  sucursal, no baja nada y la cabecera cuenta la edad desde esa comprobación. Si no, compara producto por producto y
  pide sólo los distintos (`GET /kp/precios-de`, de 400 en 400); con demasiados cambios, otro formato o sin copia,
  baja la completa.
- **Nunca se queda con una mezcla sin comprobar:** después de meter lo que cambió, la copia nueva tiene que dar
  exactamente la huella del servidor; si no la da (la lista cambió entre las dos llamadas), baja la completa.
- **Lo que ya está en el ticket conserva el precio con que se escaneó.** Sin red, o si la central no contesta, la caja
  sigue con la copia del equipo y la cabecera dice su edad, como antes.
- **La huella** es la misma función en la central y en la caja (`libs/contracts/src/http/huella-catalogo.ts`), del
  producto tal como viaja, con el proveedor por nombre (su índice cambia cuando entra un proveedor nuevo). La central
  guarda la lista armada por sucursal y sólo la rearma si cambió la fuente en el ODS o pasaron 15 min; cien cajas
  preguntando a la vez arman una sola.
- **Pruebas:** la huella (con vectores publicados de FNV-1a), la central (cien preguntas a la vez arman una lista; la
  fuente cambia y se rearma) y la caja (igual, con cambios, mezcla que no cuadra → copia completa, central sin la ruta),
  cada una con su prueba en contra. En el navegador (`e2e/caja-pdv/14`): la paleta sube de precio en el «servidor», el
  ticket cobrado conserva el precio viejo y el siguiente cobra el nuevo sin bajar la lista entera; contra la caja de
  prod anterior, las dos pruebas salen en rojo.
- **Mirado en prod (2026-12-21):** en Yurécuaro y en Padre Hidalgo, la huella que calcula la caja sobre la lista completa
  (`/kp/precios-todos`) es la misma que da la central, y una huella falsa da «distinta» con las huellas por producto;
  `/kp/precios-de` trae los mismos productos que la lista completa. Con la caja desplegada, la prueba nueva y la batería
  entera pasan. La pregunta tarda 10–80 ms con la lista ya armada; la primera que arma cada pod tarda 1–3 s, de fondo.

### 0.2 DF — los usuarios en la sucursal (✅ firmada: 72 h)

**Sí, pero en el nodo de la Suite, no en las bases de Kepler.** Con DD el nodo vive en el servidor de Kepler de la
sucursal, pero en el Postgres propio de la Suite (0.2b), no en sus tablas:

- **No en Kepler.** Sus bases son del proveedor (ley 7: escribir afuera pide interruptor y ensayo) y sus usuarios
  (`kdku`) no son los de la Suite: no traen permisos ni PIN de supervisor. Insertar ahí no le sirve a la caja.
- **En el nodo, una copia derivada de `identity`** con los usuarios de esa sucursal y los supervisores con alcance en
  ella: usuario, **huella** de la contraseña y del PIN (nunca el texto), sus claves de caja y su vigencia. La caja guarda
  la de sus propias cajeras, para el día en que ni el nodo conteste.
- **Se refresca por evento** cuando la central cambia a alguien, y **vence**: si el nodo lleva más de N horas sin
  hablar con la central (**N = 72 h**, firmado por Edgar), pide supervisor para entrar. Es lo que acota el riesgo de
  que una baja no haya llegado.
- **La sesión sin internet la firma el nodo** con una llave propia de su sucursal; la central sólo la acepta para
  eventos de esa sucursal. Esa llave es una credencial: se crea y se guarda en `md`, no en el repo.
- ⚠️ Es una **copia de tabla** (regla ⛔2): la autorizó Edgar con DF el 2026-12-12, sólo para este fin y sólo con
  huellas. Ninguna otra tabla se copia al nodo con esta firma.
- Para que el día sin internet funcione **desde que se prende la caja**, además de DF hacen falta R2 (el nodo sirve la
  app) y R3 (el catálogo baja por el nodo). Con R1 sola, la caja vende sin red sólo si ya tenía sesión y catálogo.

### 0.2b DD — el nodo es el servidor de Kepler de la sucursal

Propuesta de Edgar el 2026-12-12 («usemos el servidor de cada sucursal para concentrar sus ventas y escribir los
usuarios en la misma»). Medido ese día, sólo en lectura, en **3 de 9** (Padre Hidalgo, Canindo, Morelia Madero; las
otras 6 no aceptan conexión desde la laptop, sólo desde `md`):

| Dato | Medido | Qué implica |
|---|---|---|
| Sistema | Windows, PostgreSQL 16.4 | El servicio del nodo corre en Windows |
| Replicación | `wal_level = logical`, 1 de 10 slots en uso | La central ya jala de ahí; las ventas pueden subir por el mismo camino |
| Carga | 34 a 67 de 500 conexiones; bases de 1.3 a 3.5 GB | Sobra espacio para lo de la caja |
| Permisos | `platform_ro` es de sólo lectura | Instalar pide la cuenta de administrador (Sistemas o el proveedor) |
| Reinicios | arrancaron el 28-nov, el 10-dic y el 11-dic | Se reinician seguido: la caja vende con el nodo apagado (ya es el diseño) |

- **Postgres propio, no una base dentro del de Kepler**: una actualización o restauración del proveedor no toca lo
  nuestro, no se edita su `pg_hba.conf`, y la ley 7 queda limpia (no escribimos en lo de Kepler).
- **El servicio del nodo corre con un usuario de Windows propio**, y la llave que firma las sesiones sin internet se
  guarda cifrada con ese usuario (DPAPI): el soporte remoto del proveedor entra a ese equipo.
- Si muere el disco del servidor caen las dos cajas, la de Kepler y la de la Suite. No se pierde dinero (cada caja
  guarda lo suyo hasta que la confirma alguien, y además la caja vecina por DG), pero la sucursal vende en contingencia
  hasta cambiar el equipo — igual que hoy.
- ⬜ **NO MEDIDO**: disco libre, memoria y CPU; quién tiene la cuenta de administrador; si esos servidores tienen
  respaldo; por qué se reinician tan seguido; las otras 6 sucursales (se miden desde `md`, sólo lectura). Va en R2,
  antes de instalar nada, junto con el aviso al proveedor (que se junta con la pregunta de DB).

### 0.2c DG — siempre operativa (nivel 3)

**Meta:** ninguna falla de una sola pieza detiene la venta más de un minuto, y ninguna pierde un ticket cobrado.

- **Respaldo físico (R2b):** cada evento sube al nodo al instante y también a una caja vecina por LAN, así que la
  muerte de un equipo no se lleva lo que no alcanzó a subir. El turno es de la cajera, no del equipo: sigue en otra
  caja. La app no se actualiza en horario de venta; cada caja guarda la versión anterior y se puede regresar, y la
  versión es fija por sucursal (ley 15: se apaga por sucursal).
- **No-break (R2c):** en cajas, servidor y router de cada sucursal; meta de 30 a 60 min. Antes de comprar se miden
  las cajas por sucursal (el censo de PDV.0) y los no-break que ya existen.
- **Contingencia en papel (R2c):** un talonario foliado por sucursal, **preregistrado** (cada folio existe en la
  central antes de usarse: una nota no se inventa ni se duplica). Al volver, cada nota se captura como «venta de
  contingencia» firmada por el supervisor y entra al mismo libro. ⚠️ Pide un tipo de evento nuevo: hoy la lista
  cerrada del protocolo tiene 12 y no lo incluye (sube la versión del protocolo en R2c).
- Mientras la caja de Kepler siga instalada (hasta después de R5), es un respaldo más.

### 0.3 La arquitectura

```
 CAJA (base local)  ──LAN──▶  NODO DE SUCURSAL  ──WAN──▶  CENTRAL (md, pg-prod)  ──traductor──▶  Kepler
   ⇅ caja vecina (DG)          (servidor Kepler,
                                Postgres propio)
 vende sola                    junta las cajas            commercial.pos_events      (DB, con interruptor)
                               sirve la app, autoriza     conciliador vs ODS
```

| Se cae | Sigue |
|---|---|
| Internet | Todo: venta, autorizaciones y retiros por LAN; la central se pone al día después |
| La LAN de una caja | Esa caja vende sola; el PIN del supervisor se valida contra la copia de DF |
| El nodo | Las cajas siguen y suben directo a la central si hay internet |
| La caja | Lo que ya llegó al nodo o a la caja vecina está a salvo; la cajera sigue su turno en otra caja (DG) |
| La luz | Siguen cajas, servidor y router con no-break, 30 a 60 min (DG) |
| Todo a la vez | Se vende con el talonario de contingencia y se captura al volver (DG) |
| Kepler | Nada: la caja nunca le pregunta para vender |

### 0.4 El protocolo (decisión técnica; código en `libs/contracts/src/pos/protocolo-caja.ts`)

1. Todo acto es un **evento que no se edita ni se borra**; cancelar también es un evento. Doce tipos, lista cerrada.
2. Cada evento lleva **UUID**, la **caja** y su **consecutivo sin huecos**, la **huella SHA-256** de su texto canónico
   (JSON con llaves ordenadas) y la **huella del anterior**: cambiar o quitar uno rompe la cadena.
3. **Se escribe primero en la caja**: no hay «Cobrado» ni ticket impreso antes de que el evento quede en su base.
4. **Al menos una vez + idempotente**: la central deduplica por `event_id`; repetir un lote da «duplicado», nunca error.
5. La caja borra su copia sólo hasta la **marca de agua** (1…N todos guardados) que devuelve la central; los huecos se
   nombran y se reenvían. Con el nodo (R2) la caja espera la confirmación de los dos.
6. **Ningún rechazo se tira**: se conserva y se muestra (huella alterada, consecutivo ocupado, cadena rota, sucursal
   distinta…). Un rechazo es una alarma, no un reintento.
7. **El precio viaja con la venta**; la central no recalcula: verifica y marca la diferencia.
8. **Cada caja tiene su serie de folios**; las ventas sólo se agregan, así que no hay conflictos entre cajas. Sin red se
   vende aunque la existencia quede negativa, con marca.
9. **La app se sirve desde el nodo**, o sin internet no carga.
10. **Kepler va detrás de una capa que traduce y no decide** (ley 7), con conciliador al centavo contra el ODS y alarma
    por evento.

### 0.5 Rebanadas

| # | Qué | Quién la usa primero | Estado |
|---|---|---|---|
| R0 | El libro de eventos en la central y su entrada idempotente; antes, el turno que elige la caja (punto 1 de la auditoría) | nadie en real: la ejerce el CI contra base real | ✅ en prod (0.6): 18 casos contra base en verde en el CI |
| R0b | El libro por HTTP (`/api/commercial/pos/devices`): registrar, listar, dar de baja, leer el estado y subir un lote, con dos claves propias repartidas (PDV.26) | el CI, con el payload de la caja | ✅ en prod (0.6b): 7 casos contra base en verde, permisos medidos en prod, matriz regenerada |
| R1a | Sin pantalla: cómo arma la caja cada evento (compartido con la central), el libro en IndexedDB y la subida que aplica la respuesta | las pruebas; en el navegador, con R1b | 🔨 en código (0.6c) |
| R1b | Los actos de la caja de práctica se anotan en el libro y la pantalla dice qué falta subir | Edgar, en una caja de prueba | 🧪 probada en prod con Playwright (0.6c) · falta la firma de Edgar |
| R2 | El nodo en el servidor de Kepler (Postgres propio) y la doble confirmación; simulacro de fallas en una copia | Edgar y una encargada | ⬜ antes: medir los 9 servidores, acceso de administrador y aviso al proveedor (DD) |
| R2b | Réplica a la caja vecina, turno que se mueve de caja, actualizaciones fuera de horario y regreso de versión | Edgar y una encargada | ⬜ (DG) |
| R2c | No-break y contingencia en papel: talonario preregistrado, evento de venta de contingencia, ensayo en la sucursal piloto | encargada de Yurécuaro | ⬜ (DG) · costo NO MEDIDO |
| R3 | El catálogo versionado y los usuarios (DF, 72 h) bajan por el nodo | encargada de Yurécuaro | ⬜ espera R2 |
| R4 | El traductor a Kepler y el conciliador. Antes de mandar un ticket con cliente, revisa que su clave exista en el Kepler de esa sucursal con el mismo RFC; si no, el ticket no sale a su nombre y queda para Comercial (AUT.4 R2) | Tesorería | ⬜ espera DB |
| R5 | Piloto en Yurécuaro con la caja de Kepler de respaldo | 3 cajeras | ⬜ espera D0 |

### 0.6 Lo que entregó R0 (2026-12-12)

- **Migración** `20261212091902_commercial_pos_libro_de_la_caja`: `commercial.pos_devices` y `commercial.pos_events`.
  Llave `(tenant_id, event_id)`, único `(tenant_id, device_id, seq)`, CHECK de la cadena, texto canónico guardado (con
  él se recalcula la huella sin el código), disparador que impide UPDATE, DELETE y TRUNCATE aun al dueño, RLS forzado y
  a `app_runtime` sólo SELECT e INSERT.
- **Protocolo** en `libs/contracts/src/pos/protocolo-caja.ts` (alias `@megadulces/contracts/pos/protocolo-caja`), con 16
  pruebas puras (valores escritos a mano, vector estándar de SHA-256 como control).
- **Entrada** en `libs/commercial/src/lib/commercial-pos/pos-libro.ts`: registrar caja e ingerir lote, con candado por
  caja, SAVEPOINT por evento y la cadena verificada contra los dos vecinos guardados. **Prueba contra base real**
  (`pos-libro.it.spec.ts`, 18 casos, como `app_runtime`): duplicados, desorden, huella alterada, id suplantado,
  consecutivo ocupado, cadena rota por los dos lados, lote mixto, inmutable aun para el dueño, recálculo desde lo
  guardado, marca en SQL = marca pura, y RLS. ⚠️ En esta máquina se **salta** (no hay Postgres local: Docker no
  responde); **corre en el job de integración del CI**, y no está verde hasta que ese job lo diga.
- **Caja** (`/tienda/caja`): el arqueo ya no va al turno más viejo (`elegirTurnoDeCaja`, 9 pruebas; el mutante con la
  regla vieja deja 4 en rojo); sólo turnos de hoy, y los de ayer sólo de madrugada; con dos turnos abiertos no elige y
  manda a Arqueo de Tienda; los turnos se vuelven a leer antes de cada retiro, arqueo y cierre, y «no pude leerlos» ya
  no se confunde con «no hay turno»; «Mi arqueo» sólo con
  `STORE_ARQUEO_CAPTURAR` (punto 5); cerrar el turno de práctica sin turno de Kepler ya funciona (punto 6); el aviso
  dice que la práctica no aplica promociones (punto 3).
- **Revisión independiente (2026-12-12)**, un agente que leyó el código sin las conclusiones de quien lo escribió:
  6 defectos confirmados y 7 plausibles, todos arreglados en el mismo commit salvo los dos de diseño de abajo:
  - el CHECK de la cadena dejaba pasar `prev_hash` NULL con `seq > 1` (`false OR NULL` pasa un CHECK);
  - con varios turnos abiertos la caja se trababa: el máximo de la gaveta de práctica frenaba el ticket y F8 ya no lo
    bajaba;
  - la lista de turnos se leía una vez y la caja decidía con ella;
  - el turno colgado de ayer seguía llevándose el retiro de hoy;
  - fechas que `Date.parse` acepta y Postgres no (30 de febrero, `+20:00`) y largos sin tope pasaban la forma, se
    rechazaban en la base y dejaban un hueco eterno;
  - un `seq` sin tope envenenaba la marca;
  - además: el candado distinguía mayúsculas, el aislamiento no se verificaba, dar de baja una caja tiraba lo que hizo
    antes sin red, se aceptaban llaves desconocidas y objetos que no son JSON, y volver a registrar una caja dada de baja
    callaba.
- **Deuda con nombre:**
  - **(R1) La huella no lleva llave.** Desde R0b, rehacerla exige además una sesión con `STORE_POS_LIBRO_SUBIR` y
    alcance de escritura en la sucursal de la caja; dentro de esa sucursal, quien conozca el `device_id` y un hueco
    todavía gana el primero que llega. Lo cierra la firma por caja (llave generada en la caja al registrarse, la central
    guarda la pública) antes de cobrar en real.
  - **(R1) La caja borra sólo lo confirmado.** Un evento se borra si su resultado fue `nuevo` o `duplicado` y está bajo
    la marca; la marca sola no basta (regla 4 del protocolo).
  - **(R1) Un `base_rechazo` permanente dejaría un hueco.** Con la validación estricta ya no se conoce ningún caso; si
    aparece, hace falta un evento terminal que la marca pueda saltar.
  - La marca recorre los eventos de la caja (O(n)); si se mide lento, se guarda en `pos_devices`.

### 0.6b Lo que entregó R0b (2026-12-12)

- **Endpoints** en `libs/commercial/src/lib/commercial-pos/pos-caja.controller.ts`, bajo `/api/commercial/pos/devices`:

  | Acto | Ruta | Llave |
  |---|---|---|
  | Registrar una caja | `POST /` | `STORE_POS_CAJA_REGISTRAR` |
  | Las cajas de una sucursal, con lo subido | `GET /?warehouse_code=` | cualquiera de las dos |
  | Dar de baja (definitiva, con motivo) | `POST /:id/retire` | `STORE_POS_CAJA_REGISTRAR` |
  | Hasta dónde llegó (marca y huecos) | `GET /:id/state` | cualquiera de las dos |
  | Subir un lote | `POST /:id/events` | `STORE_POS_LIBRO_SUBIR` |

- **El alcance se verifica antes de tocar el libro**, con la sucursal GUARDADA de la caja, no la del cuerpo. Quien
  registra, da de baja o sube sale de la sesión.
- **Cambiar el nombre de una caja no existe, a propósito**: `app_runtime` sólo puede tocar las columnas de la baja; una
  caja mal nombrada se da de baja y se registra otra.
- **Reparto** (migración `20261212110910_pdv_r0b_reparto_llaves_de_la_caja`), medido en prod el 2026-12-12 antes de
  escribirla: `LIBRO_SUBIR` a cajero, auxiliar_tienda, piso_tienda, encargado_tienda y superadmin (los mismos que hoy
  capturan el arqueo); `CAJA_REGISTRAR` a encargado_tienda y superadmin. Imprime cuántas personas alcanzan cada llave
  por las tres vías y frena si hay gente en esos roles y nadie la alcanza.
- **Pruebas:** `pos-caja.llaves.spec.ts` (13: la llave de cada acto y el orden alcance → libro; quitar la verificación
  del alcance al subir deja 2 en rojo) y `pos-caja.it.spec.ts` (7 casos contra base real: baja, lista, sucursal y que la
  app no reescriba una caja; en local se saltan).
- ⛔ **Defecto de R0 hallado por su prueba en el CI y medido en prod (2026-12-12):** el esquema `commercial` da a
  `app_runtime` UPDATE y DELETE por omisión (`ALTER DEFAULT PRIVILEGES` de `20260526100001`), así que las dos tablas
  nacieron editables por la app. El libro seguía inmutable por el disparador, pero la app podía cambiar la sucursal de
  una caja, que es justo lo que el endpoint usa para el alcance. Lo cierra `20261212111808_pdv_r0b_el_libro_de_la_caja_no_se_edita_desde_la_app`
  (REVOKE y el control dentro de la migración). La de R0 se aplicó antes en prod (lote 1429) para destrabar el
  despliegue: las tablas están vacías y ningún código desplegado escribe en ellas.
- ⚠️ El tope de cuerpo JSON de la API es 2 MB: un lote de 500 eventos cabe si cada uno pesa menos de ~4 KB. La caja (R1)
  parte el lote también por bytes.
- ✅ Matriz de accesos regenerada desde prod (sólo lectura) el 2026-12-12, con la migración `20261212111808` ya aplicada.

### 0.6c Lo que entregó R1a (2026-12-12) — sin pantalla todavía

- **El armado del evento vive en el contrato**, junto a lo que valida la central (`libs/contracts/src/pos/protocolo-caja.ts`):
  la hora con su zona, el siguiente eslabón, el sello (no sella lo que la central rechazaría), qué hacer con cada
  respuesta (`confirmado`, `guardado`, `reintentar`, `esperar_registro`, `alarma`) y el lote partido por número y
  por bytes (1.5 MB, bajo el tope de 2 MB de la API).
- **El libro del equipo** (`apps/view/src/app/modules/tienda/caja-libro/`): `LibroCaja` es la lógica, sin IndexedDB
  ni HTTP; `AlmacenDexie` guarda una base por EQUIPO (`md-caja-libro`) con el consecutivo como llave, y
  `LibroCajaService` la arma con la API: sube al iniciar, cada 30 s, al volver la red y después de cada acto, y pide al
  navegador almacenamiento persistente.
- **Un consecutivo sin huecos aunque haya dos pestañas**: el eslabón se arma bajo Web Locks; sin ellas (`http://` en
  la LAN, R2) cae a un candado de la pestaña, el almacén rechaza el consecutivo repetido y la caja lo vuelve a armar.
- **La huella funciona sin contexto seguro**: WebCrypto cuando existe y, si no, SHA-256 en JavaScript, comparado contra
  `node:crypto` con acentos, ñ, emoji y los bordes del relleno.
- **Nada se tira**: un rechazo de verdad queda como alarma con su motivo y no se reenvía; lo único que se borra es lo
  confirmado bajo la marca, y aun eso se guarda 3 días en el equipo.
- **Pruebas:** contrato 25 (9 nuevas) y caja 19 (libro 12, huella 4, candado 3). Negativas: sin candado, 20 actos a la
  vez chocan; una constante del SHA alterada deja 3 en rojo; el candado de respaldo sin fila deja 1 en rojo. La prueba
  del libro halló un defecto antes de salir: la vuelta de huecos pisaba una alarma con «reintentar».
- ⬜ **No miré** `AlmacenDexie` en un navegador: no hay IndexedDB en las pruebas (jsdom) y no se agrega una dependencia
  para eso. Se ejerce en R1b, en la caja de práctica, antes de declararla.

**R1b (2026-12-12), la pantalla `/tienda/caja`:**

- **Qué se anota:** abrir turno (billetes y monedas), renglón quitado o bajado (con motivo, y si fue corrección
  inmediata o con supervisor), ticket cobrado (renglones, precio e importe con impuestos, pagos y cambio), ticket
  cancelado, retiro y cerrar turno. Todos con `practica: true`: el traductor a Kepler (R4) no manda ninguno. El escaneo
  de cada renglón no se anota: el ticket cobrado lleva sus renglones.
- **La pantalla confirma después de guardar:** «cobrado», «turno abierto» o «retiro registrado» salen sólo si el acto
  quedó en el libro; mientras se guarda, las teclas esperan (un Enter doble no lo repite); si falla, lo dice y Enter
  reintenta.
- **Registrar la caja es el interruptor, caja por caja:** sin registro la caja sigue como la práctica de antes y la nota
  dice «la venta no se guarda»; quien tiene la llave ve «Caja sin registrar» y la registra en «Turno y equipo» con un
  clic (el nombre, «Caja N», se propone solo). Registrada, la nota dice «no va a Kepler».
- **Una sola pieza dice el estado del libro**, con palabra e icono: «Todo enviado», «N por enviar», «Sin conexión: N
  guardados en la caja», «Sesión vencida…», «Tu usuario no puede enviar la caja…» (no es lo mismo la red que el
  permiso) y, en rojo, «N rechazados: avisa a Sistemas».
- **Pruebas:** caja 29 (actos 3, aviso 7, más las 19 de R1a) y las 542 de tienda en verde; la pantalla tipa sin errores.
- ✅ **Probada en prod con Playwright (2026-12-12, pedido de Edgar)**, por la pantalla y con la sesión de `superoot`, en
  Yurécuaro (prod `7755d5e92`): registrar «Caja 1» con un clic, abrir turno, 5 tickets (2 sin red), quitar un renglón
  con autorización, cancelar un ticket, un retiro y cerrar turno. En la base de prod: 10 eventos, consecutivos 1–10 sin
  hueco ni doble, cada huella recalculada con `node:crypto` igual a la guardada, la cadena íntegra y todos con
  `practica: true`. Los dos tickets sin red ocurrieron a las 13:11:33 y 13:11:38 y llegaron a las 13:12:15, cuando volvió
  la red; la pantalla dijo «2 movimientos guardados en la caja» mientras tanto y «Todo enviado» al volver.
- ⛔ **Lo que la prueba halló:** sin red, el aviso decía «se reintenta solo» en vez de «Sin conexión»: el service worker
  de la Suite contesta 504 cuando no hay red, no estado 0. Corregido (504 o `navigator.onLine` falso = sin red), con su
  prueba y su negativa.
- La caja de prueba («Caja 1», Yurécuaro) quedó registrada en prod y su identidad vive en el navegador de la prueba.
- El uso actual de `/tienda/caja` quedó **sin medir**: el instrumento de uso dio cero también para el arqueo.
- **Billetes y monedas (2026-12-14, pedido de Edgar).** La apertura y el retiro se cuentan con el mismo catálogo que el
  arqueo (`DENOMINACIONES_MXN`: billetes de $1,000 a $20 y monedas de $20 a 50¢), pieza por pieza. Antes la apertura
  juntaba las monedas en un solo importe y el retiro sólo aceptaba billetes de $1,000 a $100. El libro guarda
  `denominations` con la llave del catálogo, la misma forma que `reconciliation.blind_counts.denominations` (así la
  moneda de $20 no se confunde con el billete), y el importe lo calcula el acto con `totalDenominaciones`. Una llave
  desconocida o piezas a medias frenan el acto (prueba negativa; el mutante sin el freno da rojo). Cambia la forma de
  `turno_abierto` y `retiro` (`billetes`/`monedas_importe` → `denominations`): los 10 eventos de la prueba del 12-dic
  llevan la forma vieja y son de práctica; quien lea el libro lee las dos.
- ⛔ El arreglo del 504 se dio por empujado el 2026-12-14 (`b393ded86`) y **no estaba en `main`**: el commit existía sólo
  en esta máquina. Entra junto con el de billetes y monedas.

### 0.1g El programa local de la caja: impresora y gaveta (`[PDV.AGT]`, D1–D5 firmadas por Edgar, 2026-12-17)

**Por qué:** el navegador no alcanza a la impresora de tickets en las dos formas que hay. La Star BSC10 de red (una, en
oficina) no se le puede hablar desde una página, y las BSC10 por USB (las demás cajas) no aparecen como puerto COM
(medido el 2026-11-03: USB002, el navegador no la ve). Es la «V2 de D-I3» que el plan ya preveía.

**Qué es:** un programa chico en la PC de cada caja (`ops/cajas/agente/agente-caja.js`, Node sin dependencias). Escucha
sólo en `127.0.0.1:17411`, así que funciona sin red hacia el servidor (DI). No decide nada: recibe bytes y los manda a la
impresora, y devuelve el byte de estado (DLE EOT 1) que la caja ya sabe leer.

| D | Decisión firmada |
|---|---|
| D1 | Programa propio en Node, no QZ Tray. Después le toca la terminal de pago (TPV.2) |
| D2 | Sólo lo usa la Suite: origen de la lista, `Host` de la propia PC y una llave que se da a la primera caja que se empareja |
| D3 | La caja arma el ticket en ESC/POS con el mismo texto de hoy (`cuerpoTicketVenta`); sin programa, imprime por el navegador como antes |
| D4 | En USB (R2) primero se mide si Windows deja leer el sensor; si no, se abre sin sensor y se declara |
| D5 | Instalador con arranque solo, lo instala Sistemas caja por caja con el censo; la dirección de las impresoras de red se reserva en el router |

**Lo medido en la Star BSC10 LAN** (firmware 1.4, ESC/POS, 72 mm, una sola sesión en el 9100): `GS V 66 n` («avanza y
corta») hace que el ticket no salga; `GS V 1` corta bien; con 4 renglones de avance el corte queda pegado al texto (se
usan 6); `ESC p` abre la gaveta y el sensor cambia de `0x16` (cerrada) a `0x12` (abierta) en menos de medio segundo.

**Lo medido desde la caja de la Suite en prod** (2026-12-17, Yurécuaro, práctica): Chrome pide una sola vez por PC el
permiso de red local; `upgrade-insecure-requests` de la CSP no estorba la llamada a `127.0.0.1`. Al cobrar en efectivo la
gaveta abrió sola y la caja dijo «abierta» al segundo; F9 mandó el ticket sin diálogo y salió completo y cortado.
NO MEDIDO: después de imprimir, la caja mostró un momento «La impresora no reporta la gaveta» y luego volvió a
«Gaveta cerrada»; no se midió cuánto deja de contestar la impresora mientras imprime.

**R3, el instalador** ([`ops/cajas/README.md`](../../../ops/cajas/README.md)): `armar-instalador.js` arma una carpeta con
`node.exe` (Node 24, comparado contra la huella que publica nodejs.org) y los scripts; `instalar.ps1 -Impresora <IP>` lo
deja en la carpeta del usuario, arrancando solo con Windows y con un vigilante que lo levanta si se cae. Pide Windows 10
u 11 de 64 bits. La caja se vuelve a emparejar sola si el programa se reinstala, y «Turno y equipo» dice su versión y si
la impresora contesta (cierra PDV.UI.7). **Medido el 2026-12-17:** la Star BSC10 de red acepta una sola conexión y no
tiene tiempo límite; si el programa se cierra de golpe puede quedarse ocupada (1 de 3 cierres forzados: más de 200 s;
otro: 126 s). Cerrar en orden la deja libre en ~3 s, por eso el instalador le pide salir antes de detenerlo (4 de 4
reinstalaciones sin espera). NO MEDIDO: qué hace un corte de luz de la PC con la Star prendida, y el instalador sin
permisos de administrador.

**La Star con tiempo límite** (2026-12-17, autorizado por Edgar): su «#9100 Data Timeout» sólo ofrece 0, 30, 40, 60,
120, 180 o 300 s; se puso en 30, el mínimo. Con eso, 11 de 11 cierres forzados volvieron a imprimir en 7 s (antes, 2 de 5
quedaron ocupados 126 s y más de 200 s), y la conexión viva no se cortó en 90 s. Se pone así en cada Star de red al
instalar ([`ops/cajas/README.md`](../../../ops/cajas/README.md)). Hallazgo: su página de configuración aceptaba la
contraseña de fábrica.

**Rebanadas:** R1 esta PC con la Star de red · R2 una caja con BSC10 por USB, y se mide el sensor · R3 instalador, arranque
solo, «Preparar caja» dice qué impresora tiene (cierra PDV.UI.7) y el censo lo cuenta.

### 0.1i La caja contra fallas y contra el robo (`[PDV.SEG]`, pedido de Edgar, 2026-12-17)

**Por qué.** Antes de manejar dinero real (D0), Edgar pidió dos pruebas: tratar de romper la caja y averiguar cómo podría
robar una cajera. Las hicieron dos agentes el 2026-12-17: la de romper, en la caja de práctica de Yurécuaro (sin abrir la
gaveta ni imprimir) y con pruebas nuevas; la de robo, leyendo la caja y el servidor y consultando prod sólo para leer.
Quedan como pruebas que corren solas: `caja-adversarial.spec.ts`, `caja-fraude.spec.ts`, `caja-seguridad.spec.ts` y
`ops/cajas/agente/agente-caja.adversarial.test.js`. Una prueba «HALLAZGO» pasa mientras el hueco siga abierto y se pone
en rojo al cerrarlo.

**Lo que está bien:** lo subido al servidor no se altera ni se borra (trigger y permisos de sólo insertar); el servidor
revisa la secuencia y la huella de cada acto; la cajera no ve lo esperado ni sus diferencias; no se cancela un ticket ya
cobrado; lo quitado y lo cancelado siempre se anotan. **El problema de fondo:** la caja anota sólo lo que ella decide, y
el servidor acepta el contenido de cada acto sin recalcularlo.

| # | Rebanada | Estado | Se cierra cuando |
|---|---|---|---|
| S1 | Lo que se cierra en la caja sin decisión: la corrección sin supervisor sólo la abre el escaneo y alcanza para lo escaneado (antes «+» y «−» quitaban cualquier renglón); F4 conserva la cantidad y sólo en esos 15 s (bajaba 10 a 1 sin rastro); «1,000» en piezas se pregunta (entraba como 1); la tarjeta pide importe mayor que 0 y una referencia con números que no sea un signo repetido; al cobrar se lee el turno del libro (otra ventana pudo cortarlo); el renglón recortado mide 42 también en la impresora; el programa de la caja (1.2.1) no imprime dos veces un envío repetido ni se cae con la llave vacía | ✅ en prod, mirado en práctica el 2026-12-18 | — |
| S2 | La gaveta que se abre para un retiro o un corte que no se hace (F8 o F7 y Esc, o recargar a medio conteo) queda anotada y la ve la encargada: la caja anota la orden (`gaveta_abierta` con `orden: true`) antes de abrir, y el tablero cuenta y lista cada orden cuyo siguiente acto de dinero no es su retiro o su corte | ✅ en prod, mirado en práctica el 2026-12-18 | — |
| S3 | Cada producto se anota al escanearlo: un ticket que queda abierto (recargar con el efectivo cobrado) es alarma | ⬜ | diseño |
| S4 | El folio no se repite al recargar ni entre ventanas | ⬜ | lo trabaja otra sesión, sin commitear desde el 2026-12-17 |
| S5 | La central recalcula lo esperado del corte con los actos del turno, y decide ella si una caja es de práctica | ⬜ | diseño |
| S6 | El fondo lo asigna Tesorería o la encargada y se cuenta entre dos | ⬜ | decisión de Edgar |
| S7 | Cada transferencia y cada tarjeta se concilian con el banco (V7 y TPV cubren sólo tarjeta) | ⬜ | decisión de Edgar |
| S8 | El retiro: quién recibe (QR.1–QR.2) y cuánto entró a Caja General (V2) | ⬜ | QR y V2 |
| S9 | El turno amarrado a su cajera: otra persona no vende ni corta en él | ⬜ | diseño |
| S10 | Quien opera no revisa: 6 personas (2 cajeros y 4 auxiliares) tienen también el rol de encargado y ven sus propios cortes | ⬜ | decisión de Edgar |
| S11 | Las PC de caja sin herramientas del navegador ni borrado de datos (sin eso se puede alterar el libro antes de que suba) | ⬜ | política de Chrome, sin medir |
| S12 | En real, sin libro activo no se cobra | ⬜ | condición de D0 |
| S13 | **Devolución del ticket entero** (D9; Edgar, 2026-12-20: «arranca con devoluciones»). F2 abre los tickets cobrados del turno, del más nuevo al más viejo; F10 devuelve el elegido con motivo (1–4) y PIN de supervisor (en práctica no se valida, como al cancelar). Se anota `ticket_devuelto` con `reembolsos` forma por forma y `efectivo`; el dinero regresa en la misma forma (ley R7): el efectivo sale de la gaveta, que se abre sola con motivo `devolucion`, y **baja lo esperado del corte** (`turnoDelLibro.efectivo_devuelto`); tarjeta y transferencia, por el banco con su referencia. Sólo del turno abierto: después del corte se devuelve en Kepler. Un ticket devuelto no se devuelve otra vez. Lleva migración (amplía el CHECK de actos) | 🧪 en prod; probado en el navegador con la caja de prod y la API simulada (2026-12-21: efectivo con PIN, tarjeta, ticket a medias, y el corte da lo esperado); falta con la gaveta y la terminal de verdad | se mira en prod: devolver uno en efectivo y uno con tarjeta, y el corte da lo esperado |
| S14 | **Reimpresión con registro** (PDV.25). Toda impresión, la del cobro (F9) y la de F2, se anota `ticket_impreso` con su número de copia ANTES de mandarse; desde la segunda el papel dice «COPIA n». La copia trae el mismo total pero sin el QR de factura (el código vive sólo en la pantalla del cobro; al libro va su huella) ni el renglón de ahorro por mayoreo | 🧪 en prod; probado en el navegador con la caja de prod (2026-12-21): el papel dice «TICKET DE PRÁCTICA - COPIA 1» y el libro anota las copias 0 y 1; falta con la impresora | se mira en prod con la impresora |
| S15 | La encargada ve devoluciones y copias impresas en las excepciones de Arqueos, por cajera: columna «Devueltos y su importe con impuestos», «· n copias impresas» junto a sus tickets, y cada una en el detalle con su folio, su motivo o su número de copia (la impresión original no es excepción) | 🧪 en prod; **mirado** el 2026-12-21: Yurécuaro marca «Devueltos 2 · $54.88», las dos devoluciones de práctica de $27.44 | se mira en Arqueos con la devolución de práctica |
| S16 | La bandeja de facturas marca un ticket devuelto y la página del QR no lo factura. La liga dice «Este ticket se devolvió» y el pedido se rechaza (410 con `motivo: 'devuelto'`, que la página distingue del plazo vencido). En la bandeja, un ticket devuelto sin folio fiscal es «Devuelto» y pasa a lo resuelto; uno devuelto **después** de facturarse sigue «Facturada» por el SAT pero sube a pendientes como **«Falta nota de crédito»**, con su cifra arriba. La devolución se busca en el libro del mismo equipo de caja (los `ticket_id` son de cada equipo), con un índice parcial nuevo (migración) | 🧪 en prod; **mirado** el 2026-12-21 con P-000002 de Yurécuaro: el cliente pidió la factura, la cajera lo devolvió (F2 → F10), la liga dice «Este ticket se devolvió» y la bandeja lo pasa a resueltas como «Devuelto». Falta ver «Falta nota de crédito» con una factura real | se mira en prod: devolver un ticket de práctica con pedido de factura y ver la liga y la bandeja |
| S17 | **El folio no se repite en el mismo equipo.** La caja empezaba en `P-000001` cada vez que se abría (medido en prod el 2026-12-21: P-000001 trece veces en el mismo equipo de Yurécuaro), y con folios repetidos «devolver P-000001» o «la copia de P-000001» no dicen cuál ticket es. El libro guarda en la identidad del equipo el folio más alto que anotó (sobrevive a la poda de la copia local) y la caja sigue desde ahí. ⚠️ Entre dos equipos de la misma sucursal el folio todavía se puede repetir: la serie por caja es decisión pendiente | ✅ prod (`04c2d2b4b`, 2026-12-21) | mirado contra el bundle de prod: `e2e/caja-pdv/11-folio-al-recargar` estaba en rojo antes del arreglo («Ticket P-000001» tras recargar) y en verde después |
| S18 | **Las teclas esperan mientras la caja guarda; no se tiran.** Medido con la batería e2e el 2026-12-18: tres «−» seguidos bajaban una pieza y dejaban «--» en la línea de comandos; F8 justo después de cobrar no abría el retiro; el código que el lector mandaba en ese instante perdía su Enter y se quedaba escrito sin entrar. Ahora la tecla se forma y se atiende al terminar de guardar, en orden (`caja-libro/teclas-en-espera.ts`). La guarda del doble cobro sigue: un Enter o una tecla F igual a la última atendida, antes de un segundo y sin nada en medio, se descarta | ✅ prod (`b7a01197c`, 2026-12-21) | mirado contra el bundle de prod: `12-teclas-en-espera` (F8 y el lector) y la de «−» de `02` estaban en rojo sin el arreglo y en verde después; la batería entera de la caja, 55 de 55, incluidas las de doble cobro de `03` |
| S19 | **El retiro no saca más efectivo del que hay en la gaveta.** Reportado el 2026-12-21: la caja aceptaba cualquier retiro (medido en el bundle de prod: «Retiro R-0001 por $1,000.00» con $507.50 en la gaveta). Ese retiro deja lo esperado del corte en negativo y esconde un faltante. Ahora, al confirmar con el PIN, la caja lee lo esperado del libro (fondo + efectivo cobrado − devuelto − retirado, lo mismo que usa el corte) y, si el retiro es mayor, lo rechaza sin decir cuánto hay y regresa al conteo (`caja-libro/retiro-cabe.ts`). ⚠️ Lo revisa la caja, no la central: el libro de la caja es la fuente del turno | 🧪 en `main` | `e2e/caja-pdv/13-retiro-sin-efectivo`: dos en rojo contra el bundle de prod sin el arreglo y el control en verde; se miran en verde al desplegar |

**La gaveta bajo control (`[PDV.SEG]` G, Edgar, 2026-12-18).** El 18-dic el sensor de la gaveta dejó de avisar: el pulso la abría y la Star seguía diciendo «cerrada» (era el cable). La caja cortaba la conexión al calibrar y dejaba de abrirla al cobrar, sin decir por qué. Edgar: «debemos generar un sistema para que esto no vuelva a pasar» y «necesitamos mucho control en la gaveta; generar situaciones de riesgo y fallo para poder resolverlas».

| # | Rebanada | Estado | Se cierra cuando |
|---|---|---|---|
| G1 | Cada apertura que manda la caja se revisa 3.5 s después; dos seguidas que el sensor no ve = «sensor caído» (una sola puede ser un cajón trabado). Una que sí ve lo limpia | ✅ en prod (`1f42981ba`) | — |
| G2 | La cabecera lo dice fijo y en rojo: «Gaveta sin sensor: revisa su cable a la impresora» | ✅ en prod (`1f42981ba`), mirado con el simulador el 2026-12-18 | — |
| G3 | «Sensor caído» va al libro como acto `gaveta_sensor` (`caido` con su causa: `calibracion`, `no_confirma` o `declarado`; o `restablecido`) y la encargada lo ve en las excepciones de Arqueos, por cajera, con su hora. Lleva migración (amplía el CHECK de `pos_events`, aplicada el 2026-12-18, lote 1510) | ✅ en prod (`c2d993be9`), mirado el 2026-12-18: una caída provocada con el simulador llegó al libro (`gaveta_sensor` caído, `declarado`) y Arqueos dice «sensor caído 1 vez» | — |
| G4 | El instalador del programa de la caja prueba el sensor al instalar | ⬜ | decisión de Edgar |
| G5 | Si al conectar el sensor no avisa, la gaveta queda conectada «sin sensor» (se guarda), lo dice y sigue abriendo al cobrar. Ya conectada sin sensor, el menú ofrece «Volver a conectar la gaveta» (el simulador encontró que no había cómo recalibrar sin recargar) | ✅ en prod (`1f42981ba` y `c2d993be9`), mirado con el simulador: «Volver a conectar la gaveta» recalibra y anota «restablecido» | — |
| G6 | **Situaciones de riesgo y falla**, que corren solas: `gaveta-riesgos.spec.ts` (impresora simulada, en local) y un simulador sobre la caja real que intercepta al programa de la caja sin abrir la gaveta física. Controles: abrirla con la llave queda «sin_orden» (R1), el cobro con su motivo (R2), la impresora o el programa que se caen se dicen y se recuperan solos (R3, R4), tres aperturas son tres (R10). Arreglados (Edgar: «arregla R5, R6 y R9, y haz G3»): **R5** la orden que no llega a la impresora se dice («No se abrió la gaveta…»); **R6** una orden que no llegó no cuenta contra el sensor, ni al cobrar ni al conectar; **R8** con G3; **R9** el sensor en corto que se queda en «abierta»: tras 30 s la cajera tiene «Ya está cerrada», la caja sigue sin sensor y queda en el libro como `declarado`. **Sigue abierto R7 (robo):** con el sensor desconectado a medio turno y sin cobros en efectivo, abrirla con la llave no deja rastro; la Star no distingue un sensor desconectado de una gaveta cerrada | R5, R6 y R9 ✅ en prod (`c2d993be9`), mirados con el simulador el 2026-12-18 («No se pudo abrir la gaveta para conectarla…»; «Ya está cerrada» a los 30 s, y la caja sigue sin sensor). Nota: con un sensor en corto, la «apertura» que ve antes de declararla queda como «sin orden»; la caída `declarado` que le sigue la explica. R7 ⬜ | R7 firmado como aceptado o cerrado con G4 |


Menores, sin rebanada todavía: el corte ciego se puede deducir sumando lo que se ve; la hora es la del equipo; no hay
tope de cantidad; a granel con 4 decimales el papel no
cuadra; si la orden de abrir la gaveta falla no se avisa; no se puede entregar un corte de $0. El tope del retiro (que no
pase de lo que hay) **no** se pone: le diría a la cajera cuánto hay y rompería el corte ciego; lo cierra S8.

### 0.1h El ticket impreso: venta, retiro y corte (`[PDV.TKT]`, DT1–DT5 firmadas por Edgar, 2026-12-17)

**Por qué.** En la prueba de punta a punta (2026-12-17) el ticket de venta salió desacomodado: se armaba a 45
caracteres, el ancho del navegador, y la Star de red imprime 42 por ESC/POS; cada renglón lleno se partía y dejaba la
fecha, el folio y los centavos solos abajo. Edgar pidió además imprimir el retiro y el corte, autorizados.

| # | Decisión | Estado |
|---|---|---|
| DT1 | El ancho lo dice el programa de la caja por impresora (`columnas`, 42 si no lo dice); la letra chica de la Star se descartó | ✅ Edgar, 2026-12-17 |
| DT2 | Ticket de mostrador compacto: la partida en dos renglones, sin código ni impuesto por renglón (van en los totales). Misma función de la Suite con un modo «mostrador»; la reimpresión de Kepler no cambia | ✅ Edgar, 2026-12-17 |
| DT3 | El corte es ciego también en el papel: lo contado por denominación, sin lo esperado ni la diferencia (ésa la ve la encargada en Arqueos) | ✅ Edgar, 2026-12-17 |
| DT4 | Dos copias del retiro (una va con el dinero, otra se queda con la cajera) y una del corte (va con el dinero) | ✅ Edgar, 2026-12-17 |
| DT5 | El corte se suma a lo que el supervisor autoriza con su teléfono (DH). Mientras no exista (QR.1–QR.2), el papel dice «PIN sin validar (práctica)», nunca «autorizó» | ✅ Edgar, 2026-12-17 |

| # | Rebanada | Estado | Se cierra cuando |
|---|---|---|---|
| T1 | El ancho por impresora y el ticket de mostrador compacto | 🔨 en código | Edgar ve en la Star un ticket sin renglones partidos |
| T2 | El ticket de retiro, dos copias, con quien entrega y quien recibe | ⬜ | sale al registrar el retiro |
| T3 | El ticket de corte, ciego, una copia | ⬜ | sale al entregar el corte |
| T4 | La autorización real del retiro y el corte | ⬜ | llega con QR.1–QR.2 |
| T7 | **La opción B del ticket** (Edgar, 2026-12-18: «construye la b, con el código de barras»): marca en doble ancho y alto, datos fiscales en letra chica (hoy [RFC], [RÉGIMEN] y [DOMICILIO]: no hay de dónde leerlos), partidas en columnas (código y descripción; cantidad, P.U., impuesto con su tasa e importe), cada impuesto con su tasa en los totales, TOTAL y Cambio en doble alto con aire, el folio en CODE128. El QR sale sólo cuando exista la página para facturar (T6); mientras, dice «Pídela en caja con el folio…». Pieza nueva `ticket-mostrador.ts` (bloques con estilo → ESC/POS con PC850) | 🔨 en código; impreso en la Star y visto por Edgar | la caja de práctica lo imprime con F9 en prod |
| T6 | El QR para pedir la factura (opción B del ticket) | ⬜ | va con su ficha, [`FASE_PDV_ANEXO_FACTURA_POR_QR_2026-12-18.md`](FASE_PDV_ANEXO_FACTURA_POR_QR_2026-12-18.md) (tamaño grande; **D1–D7 firmadas por Edgar el 2026-12-18**, como las recomienda la ficha). La ficha recomienda primero un QR fijo en el mostrador y en la reimpresión de Kepler (D1 b), y el QR impreso en el ticket de la caja al final (su R5), cuando la caja venda de verdad. Hallazgo: el convertidor de tickets sin factura los vuelve `U-D-12` a la mañana siguiente en cuatro sucursales, y el QR deja de servir ese día (su R0 lo resuelve) |
| T5 | El ticket por WhatsApp al cliente que tiene número (camino A: lo manda la Suite por Meta, ADR-006) | ⬜ | falta el número de empresa con Meta, el costo por mensaje (NO MEDIDO) y el aviso de privacidad. Medido el 2026-12-17: 2 de 195 altas de la Suite traen teléfono y 99 de 2,068 clientes tienen WhatsApp |

---

## 1. En una pantalla

Hoy las 8 sucursales cobran en la caja de Kepler (programa `pv_tk.kpl`, «Ventas 1.39/1.42»). Funciona,
pero: lo que se borra en la caja no deja rastro, el «contado» del corte lo pone el propio sistema, el
cliente casi nunca se identifica, la caja depende del servidor de Kepler de cada sucursal, y nada de eso
se puede corregir desde la Suite porque el proveedor re-descarga sus programas en cada apertura
([`FASE_BP`](FASE_BP_BITACORA_POS.md) §4). La propuesta es una caja de la Suite que vende sin red, deja
rastro de todo y **sigue mandando a Kepler el mismo ticket**: Kepler continúa siendo el libro de
inventario, cartera, contabilidad y factura global.

| Hecho medido (28 d salvo que se diga) | Cifra |
|---|---|
| Tickets de mostrador | **90,428** · 3,230 por día · 8 sucursales |
| Cajas con venta / usuarios que capturan | **37** cajas (5·5·5·3·3·4·5·7) · **61** usuarios |
| Tickets por día por sucursal | Zamora Centro 154 · Yurécuaro 169 · Canindo 253 · La Piedad Abastos 320 · Morelia Madero 339 · Morelia Abastos 586 · Padre Hidalgo 650 · 8 Esquinas 759 |
| Renglones por ticket (24–30 oct, 25,352 tickets) | promedio **4.85** · mediana 3 · p90 11 · máximo 135 · 4,017 SKUs |
| Presentación vendida (renglones) | paquete **67.0 %** · pieza 25.1 % · kilo **7.0 %** (12.6 % del dinero) · gramajes fijos 0.9 % · caja 0.04 % |
| Renglones con 3 o más | **19.6 %** (el mayoreo arranca en 3) |
| Ritmo por caja-hora | p50 15 · p90 37 · **p99 61** · máximo 76; pico de la red a las 13 h; operación de 6 a 21 h |
| Forma de pago (24–30 oct, por dinero) | efectivo **80.2 %** · crédito 9.7 % · débito 9.2 % · transferencia 0.9 % · cheque 0 |
| Tickets con cambio / con pago combinado | **80.8 %** / 0.5 % |
| Tickets a «CONTADO» (sin cliente) | **99.2 %** |
| Facturas hechas desde ticket (`U-D-5`) | 1,613 (+66 canceladas) — ~58 por día en la red |
| Factura global (`U-D-6`) | 271: una diaria por sucursal (dos en algunos días) |
| Notas de crédito/devolución de mostrador | `U-A-21` 204 (+15 canceladas) · `U-A-25` 161 |
| Cortes de caja cerrados (`analytics.cash_cuts`) | 957 · **65 %** abiertos por una persona y cerrados por otra · **92.2 %** con «contado» = esperado al centavo |
| Tickets `U-D-10` cancelados (`c43='C'`) | **0** |
| Capturas de la bitácora manual de la Suite (`commercial.pos_line_voids`) | **0** (todas las semanas) |

---

## 2. El pedido, literal, y cómo se interpretó

> «genremos un punto de venta para suite, podemos usar como infromaicon el de kepler. pero consideremos
> todos los putnos de evnta del mundo e invesiguremos como hace hace el mejor punto de evnta del mundo.
> analiza cada paron, visualiza cada apartado o punto. necesito un plan de impleemntacuino muy concreto»
> — Edgar, 2026-10-31, con captura de la «Apertura de Caja» de Kepler.

| # | Lo que se pidió | Qué se entregó |
|---|---|---|
| 1 | Punto de venta para la Suite, tomando el de Kepler como información | Este plan, ⬜, con el decode de la caja de Kepler (§5, §6) |
| 2 | Investigar los POS del mundo y el mejor | Benchmark de 13 sistemas en 17 patrones (§11) + requisitos de México (§12) |
| 3 | Analizar cada patrón | Cada patrón: quién lo hace mejor, qué hace Kepler, qué hará la Suite (§11 y lienzo) |
| 4 | Visualizar cada apartado | 13 pantallas maquetadas en el lienzo; venta y cobro operables |
| 5 | Plan de implementación muy concreto | Capas C0→C3 con items `PDV.N`, árbitro, compuertas y piloto (§9) |

No se escribió código ni se abrió la fase: el tablero tiene 6 🔨 contra 4.

---

## 3. El universo y el trabajo

- **Universo:** 8 sucursales, 37 cajas, 61 usuarios; en 28 días 90,428 tickets de mostrador, 2,904 de
  ruta vecinal cobrados en caja y 203 de ruta (Canindo).
- **Trabajo de la primera versión:** el **mostrador de contado** (los 90,428). La ruta vecinal y la ruta
  siguen en la caja de Kepler (D10).
- **Trabajo del piloto:** **una caja de Yurécuaro** (la sucursal de menor volumen después de Zamora
  Centro: 169 tickets al día en 3 cajas, 97.6 % efectivo).

---

## 4. Lo que se suponía y lo que midió prod

| # | Se suponía | Lo que se midió (2026-10-31) |
|---|---|---|
| 1 | El ticket de Kepler no guarda la forma de pago | Sí la guarda en `kdm1`: `c83` efectivo neto, `c84` crédito, `c85` débito, `c86` cheque, `c87` transferencia, `c88` otro, `c97` = «efectivo recibido\|cambio». **Suman `c16` en 25,582 de 25,582 tickets** (24–30 oct) |
| 2 | Un ticket cancelado queda como `c43='C'` | **0** tickets `C` en 28 días. El fuente tiene dos caminos: `Cancela()` «deja huella» (`k_opeCancela`) y `Baja()` «borra totalmente… no deja huella» (`k_opeDel`) |
| 3 | La caja de Kepler graba con SQL | Graba con **`kdb.sp("k_opeIns", …)`**, un procedimiento del servidor de aplicación de Kepler que mueve documento, inventario y folios. No existe como función de Postgres (0 funciones `k_*` en la réplica `kepler_md_04`) |
| 4 | El mayoreo depende de que la cajera lo aplique | En 5 SKUs de Yurécuaro (1–30 oct) **todos** los renglones con 3 o más se cobraron al peldaño de `kdpv_prod_util` (p. ej. 96505: 24 de 24 a $5.97 contra $6.55 de lista) |
| 5 | El «contado» del corte es el conteo de la cajera | No: en **92.2 %** de los 957 cortes es igual al esperado al centavo. Ya estaba medido que `c25` lo pone Kepler (= `c15` en 85 %) y que el conteo real vive en `reconciliation.blind_counts` (arqueo ciego de la Suite, casi sin uso) |
| 6 | Hay mostradores en Wincaja | Las 8 sucursales cobran en Kepler; la última en migrar fue Morelia Abastos (2026-09-19, `analytics.v_branch_erp_cutover`) |
| 7 | En el mostrador se identifica al cliente | 99.2 % de los tickets van a «CONTADO» |
| 8 | La Suite no tiene un motor de precio como el de Kepler | Lo tiene: `QuotePricingService` replica la precedencia E.22–E.24 arbitrada contra tickets `U-D-10` ([`ERP_KEPLER.md`](../../ERP_KEPLER.md) §2.7). Pero conviven **cuatro** resolvedores que no coinciden (cotización, `v_label_prices`, verificador, `resolvePriceForQty`) |
| 9 | La Suite no puede timbrar | Tiene un emisor CFDI 4.0 por PAC en código (`libs/fiscal/.../emision`), **dormido: 0 timbres**. Despertarlo duplicaría la global que hace Kepler |

---

## 5. La caja de Kepler, leída en su fuente

| Pieza | Lo que hace | Dónde |
|---|---|---|
| Apertura de caja | Sucursal, caja, turno, usuario asignado, **importe inicial**, **monto de aviso de retiro**, **máximo en caja**, autorización del gerente con contraseña. Escribe `kdpv_folio_caja` | `PV_abre_caja.kpl` |
| Captura | Rejilla con F9 buscar, **F10 modificar con PIN** (sin registro), F11 existencia, F12 ficha | `pv_tk.kpl` |
| Grabado | `k_opeIns` + `k_tipos_docto` (folios) + `k_inv` (inventario); después escribe `kdm2.c55`, saldos de promoción y `kdpv_folio_caja.c49` (efectivo acumulado) | `pv_tk.kpl` ~1419–1446, 2615–2645 |
| Retiro de efectivo | Efectivo en gaveta = `c49` + efectivo del ticket − `c48` (retiros); al pasar el aviso **sugiere** y al pasar el máximo **obliga** a retirar | `pv_tk.kpl` ~2631–2653 |
| Promociones | 4 tipos con vigencia, tope por sucursal y saldo: descuento por volumen (`kdpv_descuxq`), por monto (`kdpv_descuxm`), regalo por volumen (`kdpv_gratisxq`) y por monto (`kdpv_gratisxm`) | `PV_descux*.kpl`, `PV_gratisx*.kpl` |
| Ticket impreso | Formato propio con código de barras | `PV_tk_fto.kpl` |
| Límites de Yurécuaro | Aviso **$10,000** · máximo **$15,000** (`analytics.cash_cuts.cash_limit`/`cash_limit_max`) | medido |

⚠️ Se lee de la caché del cliente de desarrollo; el proveedor la cambia sin aviso (BP §4.3) y las
sucursales pueden correr versiones distintas. Lo que se construya debe verificarse contra datos, no contra
el fuente.

---

## 6. Decisiones

| # | Decisión | Opciones | Recomendación (y por qué) | Firma |
|---|---|---|---|---|
| **D0** | ¿La Suite opera la caja de mostrador? | Sí, por compuertas · No, sólo la acompaña | **Sí, por compuertas.** Hoy no: ADR-086 (Dirección: lo operativo «será historia de otro momento»), ADR-110 («cobrar sigue pasando en Kepler») y ADR-092 (sólo se escribe la requisición). Lo que el mostrador no puede tener en Kepler —rastro, conteo ciego, cliente, venta sin el servidor local— sólo llega operando la caja. El gemelo (C0) no depende de esta firma | Dirección General |
| **D1** | ¿Cómo llega el ticket a Kepler? | (a) el proveedor expone su alta de documento como servicio · (b) la Suite clona un ticket real por SQL (patrón KR) · (c) Kepler recibe un resumen por turno | **(a).** `k_opeIns` hace folio, inventario, saldos y gaveta de una vez; replicarlo a mano es el riesgo que trabó el canario KR (no se pudo dar de baja). (b) sólo como respaldo y sólo después de KR.17. (c) se descarta: rompe todo lo que lee el ticket del ODS (tienda en vivo, TK, sell-out, comisiones, global) | Edgar y Dirección (costo y plazo del proveedor: NO MEDIDOS) |
| D2 | Dónde corre la caja | Web servida desde md · app instalable que vende sin red · servidor local por sucursal | **App instalable sin red**: base local, cola persistente con UUID, folio propio. Hoy la caja depende del servidor de Kepler en la LAN; una caja en la nube sin modo sin red agregaría un modo de falla nuevo | Técnica · decidida |
| D3 | Qué aplicación | Módulo de `apps/view` · app nueva | **`apps/caja`** nueva, a pantalla completa, con el patrón offline de `apps/vendor`. La supervisión vive en Suite › Tienda (`/tienda/cajas`), con entrada en el menú | Técnica · decidida |
| D4 | Piloto | — | **Yurécuaro, una caja con serie nueva** creada desde la pantalla de Kepler (nunca por SQL), con la caja de Kepler de respaldo | Edgar (personas) |
| D5 | Hardware | Impresión del navegador · impresora de red con SDK · agente local | **Impresión del navegador en modo kiosco** (ya probada en la reimpresión de TK) con cajón por el driver; lector como teclado con prefijo y Enter; báscula por Web Serial. Agente local sólo si el censo (PDV.6) lo pide. Nunca WebUSB en Windows | Técnica · tras el censo |
| D6 | Factura | Kepler timbra · la Suite timbra | **Kepler sigue timbrando**: factura por ticket en mostrador y global diaria. El emisor de la Suite queda dormido. Autofactura: otra fase | Técnica · decidida |
| D7 | Identificar al cliente | Obligatorio · opcional | **Opcional, una tecla** (teléfono, QR del portal o RFC), con aviso de privacidad simplificado. La meta de identificación la pone Dirección | Dirección (meta) |
| D8 | Precio y promociones | Motor nuevo · el de cotizaciones | **El de cotizaciones**, sacado a funciones puras en `libs/` que corren en la caja y en el servidor: cierra `[VAC.L2]`. Promociones y escalera se siguen configurando en Kepler. El «nivel de precio» por transacción (ERP_KEPLER §2.7) pasa a ser una elección visible, con motivo y autorización | Técnica · decidida |
| D9 | Devoluciones | — | **Primera versión:** cancelar antes del corte, con supervisor. La devolución de otro día sigue en Kepler (factura del ticket + nota) hasta que D1 lo permita | Técnica · decidida |
| D10 | Ruta vecinal cobrada en caja | — | **Fuera de la primera versión** (2,904 tickets en 28 días siguen en Kepler) | Técnica · decidida |

---

## 7. Qué NO incluye

- Reemplazar Kepler: inventario, cartera, contabilidad, compras y la factura global siguen allá.
- Timbrar CFDI en la Suite y el portal de autofactura.
- Terminal bancaria integrada (en la primera versión la cajera teclea el monto en la terminal y captura
  autorización y últimos 4 dígitos).
- Venta a crédito (`U-D-9` tuvo 0 documentos en 28 días), apartados, ruta vecinal, telemarketing y el CEDIS.
- Lealtad por puntos y promociones nuevas.
- Por regla del repo: credenciales de PAC o de terminales, CORS, y cualquier escritura en Kepler sin D1.

---

## 8. El orden

| Orden | Frente | Por qué va ahí |
|---|---|---|
| 1 | **El gemelo y el motor único** (PDV.1–PDV.4, PDV.11–PDV.12) | Dinero que se decide hoy con 4 resolvedores distintos; sirve aunque la caja no se construya; no pide firmas |
| 2 | Censo, conectividad y cronómetro (PDV.6–PDV.8) | Baratos, y sin ellos D5 y la métrica 3 se deciden a ciegas |
| 3 | D0 y D1 (PDV.9) | Bloquean el piloto, no el trabajo de arriba |
| 4 | C1 y C2 restantes | Sólo con G0 |
| 5 | C3 | Sólo con G1 |
| 6 | Piloto y despliegue | Sólo con G2 |

---

## 9. Las capas

### C0 · Dato — 2 semanas

| # | Item | Estado | Verificado contra |
|---|---|---|---|
| PDV.1 | El ticket de mostrador completo en `analytics.erp_sale_tickets` (se extiende la vista; no hay tabla nueva): hora `c62`, usuario `c67`, apertura `c80`, formas de pago `c83`–`c88`, recibido y cambio `c97` | ⬜ | Σ formas de pago = `c16` (hoy 25,582/25,582) |
| PDV.2 | El renglón completo en `analytics.erp_sale_ticket_lines`: presentación capturada (`c55`) y asentada (`c11`), lista (`c66`), IVA (`c17`), IEPS (`c18`), promoción | ⬜ | Σ renglones = `c16` al centavo en los 90,428 |
| PDV.3 | Catálogo de caja por sucursal (vista `derive-no-copy`): presentaciones y factores (`kdii` `c11/c80/c81/c83/c84`), precio por presentación (`c90`–`c92`), escalera (`kdpv_prod_util`), 4 promociones con saldo y vigencia, impuestos (`c18/c19`) y código de barras por presentación | ⬜ | 200 códigos leídos del anaquel de Yurécuaro resuelven a la presentación y precio que cobra Kepler |
| PDV.4 | **El gemelo**: reproducir los 90,428 tickets renglón por renglón (precio, impuestos, promoción, total), extendiendo `scripts/kepler/replay-cotizacion/` | 🔨 | ≥ 99.5 % al centavo; el resto clasificado (nivel de precio, captura manual, promoción) |
| PDV.5 | La gaveta de Kepler decodificada (`kdpv_folio_caja` `c43`–`c49`: fondo, límites, efectivo acumulado, retiros) | ⬜ | `c49` contra Σ efectivo de los tickets del turno |
| PDV.6 | Censo de las 37 cajas: PC, navegador, impresora, cajón, lector (sufijo), báscula y su etiqueta. **Herramienta lista (2026-11-03):** [`ops/cajas/censo-caja.ps1`](../../../ops/cajas/censo-caja.ps1) (sólo lee; mide equipo, pantallas, navegador, impresoras y su puerto, COM, lectores, latencia; prueba el sufijo del lector en vivo) y [`consolidar-censo.js`](../../../ops/cajas/consolidar-censo.js). Fichas: 0 de 37 | 🔨 | Ficha con foto por caja, de cada encargado |
| PDV.7 | Cortes de red por sucursal en 30 días, leídos del atraso de la réplica lógica | ⬜ | Si no hay historial, se instrumenta y se declara NO MEDIDO |
| PDV.8 | Línea base de velocidad: 100 tickets cronometrados en hora pico en 2 cajas de Kepler | ⬜ | Segundos por ticket, por renglón y de cobro, con forma de pago |
| PDV.9 | D0 y D1 firmadas | ⬜ | Firmas escritas en §6 con fecha |

**Compuerta G0:** PDV.4 ≥ 99.5 % (o el residuo aceptado por escrito) y PDV.9.

### C1 · Dominio — 3 semanas

| # | Item | Estado | Prueba que lo ejerce |
|---|---|---|---|
| PDV.11 | Motor de precio único: la precedencia de `QuotePricingService` en funciones puras de `libs/`, mismas en servidor y caja (cierra `[VAC.L2]`) | ⬜ | El gemelo sobre este motor da lo mismo que PDV.4 |
| PDV.12 | Impuestos incluidos en el precio al público, base derivada y redondeo de Kepler | ⬜ | IVA e IEPS de los 90,428 al centavo |
| PDV.13 | Ticket = serie de eventos con UUID y marcas de tiempo (primer escaneo, total, pago, impresión); nada se borra. Se generaliza `commercial.pos_line_voids` (0 filas) en vez de abrir otra bitácora | ⬜ | Borrar o editar un evento lo rechaza la base |
| PDV.14 | Turno = cajero + gaveta: fondo contado, retiros con folio, aviso y máximo, cierre ciego por denominación reusando `reconciliation_blind_counts`, conciliación por supervisor | ⬜ | Un relevo de cajera obliga a contar al entregar |
| PDV.15 | Permiso de tres valores por acción (permitido / pide autorización / negado); autorización con credencial propia | ⬜ | Una cajera no puede autorizarse a sí misma |
| PDV.16 | Folio de caja asignado en el dispositivo y ligado al folio de Kepler | ⬜ | Dos cajas sin red no repiten folio |
| PDV.17 | Matriz de operaciones sin red, como dato | ⬜ | Cada operación bloqueada tiene su prueba |

El núcleo (catálogo local, cola, cobro, corte) vive en `libs/` para que Venta en Ruta
([`FASE_VR`](FASE_VR_VENTA_EN_RUTA.md)) lo use después (ADR-056).

### C2 · API — 2 semanas

| # | Item | Estado | ¿Escribe? | Prueba contra base real |
|---|---|---|---|---|
| PDV.20 | `GET /pos/catalog?warehouse=` instantánea + cambios desde versión | ⬜ | no | < 500 ms |
| PDV.21 | `POST /pos/sessions`, `/drops`, `/close` | ⬜ | sí | En el CI, con el payload de las pantallas 1, 11 y 12 |
| PDV.22 | `POST /pos/tickets` por lote, idempotente por UUID; no recalcula lo cobrado (lo verifica y marca la diferencia) | ⬜ | sí | El mismo lote dos veces deja un ticket |
| PDV.23 | `POST /pos/approvals` + aviso al celular por el WebSocket `/store` | ⬜ | sí | Vencida o de otra sucursal → rechazada |
| PDV.24 | Envío a Kepler según D1, ticket por ticket, y conciliador contra el ODS al centavo, con alarma por evento (no nocturno) | ⬜ | sí (Kepler) | En el entorno que fije D1 |
| PDV.25 | Consulta, reimpresión «COPIA» y cancelación, reusando la búsqueda TK | ⬜ | sí | Toda reimpresión queda en bitácora |
| PDV.26 | Claves `STORE_POS_CAJA_REGISTRAR` (encargada) y `STORE_POS_LIBRO_SUBIR` (quien opera la caja) en `libs/contracts`, **repartidas** por la migración `20261212110910` | 🔨 | sí (permisos) | Verificado leyendo prod después de aplicarla |

**Compuerta G1:** todos los endpoints que escriben ejercidos en el CI; el envío a Kepler probado en el
entorno de D1.

### C3 · UI — 4 semanas

| # | Item | Estado | `check:pantalla` antes → después |
|---|---|---|---|
| PDV.30 | `apps/caja`: instalable, base local, cola persistente | ⬜ | app nueva |
| PDV.31 | Apertura, venta, búsqueda con presentación, cobro y ticket de 80 mm (reusa `ticket-venta.ts`) | 🔨 | sin fallas nuevas |
| PDV.32 | Consulta, reimpresión, cancelación, autorización en caja y en celular | ⬜ | sin fallas nuevas |
| PDV.33 | Retiro, corte ciego y pantalla al cliente | 🔨 | sin fallas nuevas |
| PDV.34 | Hardware según el censo | 🔨 | probado en la caja piloto |
| PDV.35 | `/tienda/cajas`: supervisión por excepción, con menú y permiso | ⬜ | < 500 ms |
| PDV.36 | Observaciones de diseño del plan (§13) convertidas en items | ⬜ | — |

**Compuerta G2:** 3 cajeras de Yurécuaro cobran 30 tickets reales cada una en igual o menos segundos que
la línea base de PDV.8.

### Piloto y despliegue

| # | Item | Estado |
|---|---|---|
| PDV.50 | Piloto: Yurécuaro, una caja con serie nueva en Kepler, 2 semanas, con la caja de Kepler de respaldo | ⬜ |
| PDV.51 | Antes y después de las tres métricas, con la misma consulta | ⬜ |
| PDV.52 | Una sucursal por semana: Zamora Centro, Canindo, La Piedad Abastos, Morelia Madero, Morelia Abastos, Padre Hidalgo, 8 Esquinas | ⬜ |

**Compuerta G3, por sucursal:** 0 tickets sin llegar a Kepler, 100 % de los eventos con rastro y el
corte cuadrado o con su diferencia explicada.

**Semanas estimadas** (un desarrollador; las corrige el dueño): C0 2 · C1 3 · C2 2 · C3 4 · piloto 2 +
2 de holgura · despliegue 7.

---

## 10. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| D0 sin firmar | Dirección General | ADR-086 y ADR-110 dicen que cobrar sigue en Kepler | Firma de D0 y un ADR que acote ADR-110 al mostrador (texto en §15) |
| D1 sin respuesta | Edgar | No hay forma documentada de dar de alta un `U-D-10` desde fuera | Respuesta del proveedor de Kepler, con costo y plazo |
| Cupo | Edgar | 6 🔨 contra 4 | Cerrar o pausar 3 para abrir ésta (el gemelo puede avanzar como `[VAC.L2]` sin abrirla) |
| Escritura a Kepler apagada | Edgar | Canario KR: no se pudo dar de baja el documento escrito | Desplegar KR.17 y un canario que pruebe la baja desde la pantalla de Kepler |
| Nivel de precio por transacción | Comercial | Lo decide quien captura; no es derivable | PDV.4 mide cuánto pesa en mostrador; Comercial fija la regla |
| IEPS de la distribuidora e IVA del agua embotellada (`59000`, `59108` con IVA 0) | Contabilidad | A validar contra LIEPS art. 2 fr. I J / art. 8 y LIVA art. 2-A | Revisión del contador; si algo está mal, se corrige en Kepler y el gemelo lo sigue |
| El proveedor cambia su caja sin aviso | Edgar | Versiones distintas por sucursal | El gemelo corre de continuo y alarma por desviación |
| Hardware y conectividad sin medir | encargados de sucursal · dev de C0 | Nadie lo ha levantado | PDV.6 y PDV.7 |

---

## 11. Benchmark mundial, en corto

Se revisaron Square, Shopify POS, Toast, Lightspeed (X y R), Clover, Odoo (código fuente), Oracle Xstore,
Microsoft Dynamics 365 Commerce, SAP Customer Checkout, Loyverse, NCR Emerald y Toshiba ELERA, y prácticas
de caja de Aldi, Costco, Sam's Club y Apple. Fuentes oficiales o código; NCR y Toshiba sólo publican
marketing (NO VERIFICADO cómo operan sin red). El detalle por patrón, con sus fuentes, está en el lienzo.

**Las 10 lecciones, de mayor a menor impacto para un mostrador de mayoreo:**

1. **Nada se borra:** anular es un evento con autorizador y motivo (ARTS *VoidsLineItem*, Xstore, Toast).
2. **Idempotencia desde la caja:** UUID por ticket + llave única + cola persistente (Odoo, Square).
3. **Teclado primero y la presentación en el código:** `N*código`; el código de la caja agrega una CJA
   (soportar el ITF-14 a propósito); el kilo por báscula o etiqueta con prefijo 2.
4. **Un solo motor de precio determinista y explicado** (no «gana la promoción creada primero»).
5. **Turno = cajero + gaveta,** cierre ciego por denominación y conciliación con umbral (D365, Xstore, Odoo).
6. **Matriz de operaciones sin red** con contador de pendientes; crédito y devoluciones sin ticket, sólo con red.
7. **Excepciones por cajero y por autorizador** (Toast): anulación después del total, cajón sin venta.
8. **Hardware por red o agente local,** no WebUSB en Windows; el cajón por la impresora y como evento.
9. **El resumen del turno se deriva del detalle** (Odoo: un asiento por sesión; D365: cierre por turno).
10. **Menos pantallas al cobrar:** efectivo rápido desde el total (Toast), impresión automática, ticket con
    código, segundos por ticket medidos.

---

## 12. México: lo que la ley le pide a la caja

No sustituye la revisión del contador. Lo marcado NO VERIFICADO no se confirmó en fuente oficial.

| # | Requisito | Fundamento |
|---|---|---|
| R1 | Ticket con RFC y régimen del emisor, domicilio de la sucursal, fecha, folio consecutivo, cantidad, descripción y total | CFF 29-A fr. I y III; RMF 2.7.1.21; LFPC 12 |
| R2 | Precio total con impuestos visible; IEPS incluido en el precio al público | LFPC 7 Bis; LIEPS 19 fr. II |
| R3 | Global por sucursal (CP de la sucursal) a más tardar 24 h después del cierre; un concepto por ticket con su folio; IVA e IEPS desglosados — **hoy la hace Kepler, diaria** | RMF 2.7.1.21; Guía de llenado del CFDI global |
| R4 | Ticket ya incluido en una global que el cliente pide facturar: cancelar la global con motivo 04 y reexpedir, o egreso relacionado. No hay plazo de «mismo mes»; el límite es que la global siga cancelable | FAQ de cancelación SAT 2026; CFF 29-A (reforma 2026) |
| R5 | Facturar en mostrador al momento: el portal no puede ser el único medio | Criterio 01/CFF |
| R6 | No exigir la Constancia de Situación Fiscal | CFF 83 fr. IX (2026) |
| R7 | Devolución = CFDI de egreso; reembolso en la misma forma de pago salvo que el cliente acepte otra | Guía (Apéndice 2); LFPC 92 |
| R8 | IVA 0 % a dulce, chocolate y botana; 16 % a chicle, bebidas distintas de la leche, jarabes y saborizantes. IEPS 8 % a confitería, chocolate y botana ≥ 275 kcal/100 g | LIVA 2-A; LIEPS 2 fr. I J |
| R9 | Aviso de privacidad (simplificado en caja) y consentimiento aparte para fines comerciales | LFPDPPP 2025 |
| R10 | Báscula conforme a NOM-010 y con verificación vigente de PROFECO (periodicidad NO VERIFICADA) | NOM-010-SCFI-1994 |

Pagos: ENIF 2024 reporta **85.2 %** de pago en efectivo en compras de $500 o menos (coincide con el
80.2 % medido). Terminales con API para recibir el monto desde el software: Mercado Pago Point (API de
Orders), Clip Pin Pad (API para punto de venta), NetPay Smart PinPad, Kushki/Billpocket; Getnet y Banorte
NO VERIFICADO. La Ley de Economía Digital (aprobada en octubre de 2026, pendiente de publicarse) deja el
pago digital voluntario salvo en sectores que designe Hacienda.

---

## 13. Observaciones de diseño UI — revisión del plan (las 5 preguntas, `diseno` §0b)

Superficie: **Operations**. Se cargó la skill `diseno` antes de maquetar. Las maquetas usan los tokens de
`libs/design-tokens/tokens.css` (Hanken Grotesk, Geist Mono para cifras, `--action` sólo en la acción
principal, claro y oscuro).

| Pantalla | 1 · Qué ve y en qué orden | 2 · Qué NO ve | 3 · Accesibilidad de la información | 4 · Ligada a | 5 · ¿Le toca? |
|---|---|---|---|---|---|
| Apertura | Quién abre, el fondo que cuenta y los límites | El esperado de otros turnos | PIN personal; conteo por pieza, la caja suma | Gaveta de Kepler (`kdpv_folio_caja`) | Sí: sin turno no hay venta |
| Venta | Campo de captura, el ticket (lo último arriba de la vista), el total enorme | Costos, márgenes, existencias de otras sucursales | Teclado completo con el atajo escrito; escanear suma al renglón; mayoreo y «faltan N» en el renglón | Catálogo derivado del ODS; ticket → Kepler | Sí |
| Buscar | Resultados y la presentación con su precio y escalera | Productos sin precio para la sucursal | Búsqueda sin acentos ni orden; existencia de otras sucursales con la hora del dato | Catálogo de caja (PDV.3) | Sí |
| Cobro | Por cobrar, recibido, cambio; billetes rápidos | Totales del turno | Exacto en una tecla; el ticket sólo cierra en saldo cero | Gaveta del turno; formas de pago `c83`–`c88` | Sí |
| Ticket 80 mm | Lo que la ley pide (R1), ahorro por mayoreo, código | Folio de Kepler (lo ve la consulta) | Código para facturar y devolver | Global del día; factura por ticket en Kepler | Sí |
| Pantalla al cliente | Renglones, total, cambio, el siguiente peldaño | Nada interno | Letra para leerse a 1–2 m | — | Sí |
| Consulta | El ticket, su estado en Kepler y su bitácora | Tickets de otras sucursales | Por código, folio o fecha + total | `U-D-10` del ODS; conciliador | Sí |
| Sin conexión | Que la caja sigue; cuántos tickets en cola; qué no se puede | Detalle técnico | Estado con texto, no sólo color | Cola → Kepler | Sí |
| Autorización | Qué se pide, el efecto en el total, el motivo, la credencial | Historial de la cajera (lo ve el tablero) | Motivos de catálogo; aprobar desde el celular | Bitácora del ticket | Sí |
| Celular del supervisor | La petición y su efecto | Otras sucursales | Aprobar o rechazar en un toque, con huella o PIN | Bitácora; tablero | Sí |
| Retiro | Que hay que retirar, el conteo, quién recibe | Cuánto «debería» haber (conteo ciego) | Conteo por pieza; comprobante en dos copias | Gaveta; corte | Sí |
| Corte | Conteo ciego; después, al supervisor, esperado contra contado | El esperado, antes de entregar el conteo | No cierra con tickets pendientes | Corte `U-D-23` y cobro `U-A-5` (D1); CSU | Sí |
| Tablero `/tienda/cajas` | El veredicto, los turnos, las excepciones por cajera y por autorizador | Venta por producto (vive en Tienda › En vivo) | Cada número abre sus tickets; las cajas de Kepler dicen NO MEDIDO, no 0 | Bitácora; cortes; CSU | Sí: encargado y supervisor |

⛔ Antes del primer item C3 esta tabla se revisa con `auditoria-diseno` §9 y sus 🔴 se vuelven items.

---

## 13b. Auditoría de diseño de `/tienda/caja` construida (`auditoria-diseno`, 2026-11-03)

**Evidencia.** Nivel **A con datos de prueba**: la pantalla viva en el front local, con todo `/api`
contestado por Playwright (el respaldo de precios con 6 h de edad, el precio vivo en 503, un turno de
Kepler que pide retiro). Más nivel **C** (el componente). **Sin nivel B**: no se leyó producción,
por pedido de Edgar. El medidor de contraste arrancó con su control (negro/blanco = 21, blanco/blanco = 1).
Script y capturas: `scratchpad/auditoria-caja.js`, en la sesión del 2026-11-03.

**La frase.** *¿Cuánto cobro y está bien lo que llevo?* Una sola pregunta; la venta no es conflación.
Pero la **cabecera** contesta otra: *¿en qué estado están mi turno, el de Kepler y la gaveta?*
**Jerarquía medida:** primario = el total (56 px/700, domina) · secundario = el ticket (producto e
importe 18 px) · terciario = código, tasa y teclas (13 px). Está bien resuelta.

**Lo que está bien, medido:**
- El color de acción va en **6 elementos**: captura, modo, renglón seleccionado, empujón y Cobrar.
- Contraste ≥ 5:1 en claro y oscuro: texto tenue 5.28 y 5.25; Cobrar en oscuro 5.23.
- La venta se hace completa con teclado; `250 F12` cobra en un gesto.
- A 1024 px no hay desplazamiento horizontal.
- Las compuertas no marcan nada nuevo (`check:pantalla` con 0 nuevas, `estilos`, `templates`, `templates-types`).

| # | Sev | Hallazgo y costo | Ley | Criterio de aceptación |
|---|---|---|---|---|
| PDV.UI.1 | 🔴 | **La frescura miente.** Con el precio vivo caído, todos los renglones salieron del respaldo de **hace 6 h**, y la píldora dijo **«Precios de Kepler ahora»**. Mide el `datos_al` del ODS de la sucursal, no la fuente de cada precio. `buscar()` sí devuelve `origen` y `snapshotAl`, pero la caja los ignora. Costo: el gemelo midió **125 renglones en un día** con cambio de lista a media jornada; con respaldo viejo se cobran con el precio anterior y nadie lo ve | ADR-056 · DESIGN §9 frescura · Datos añejos §10 | Si algún renglón del ticket salió del respaldo, la píldora dice **«Precios del respaldo de hace 6 h»** en tono de aviso, y el renglón lleva la marca «respaldo». Con todo vivo, dice «en vivo» |
| PDV.UI.2 | 🔴 | **«Cobrado $0.00».** Al cobrar sólo con tarjeta, el rótulo dice «Cobrado» y la cifra grande es el **cambio** (0). Se lee «no se cobró nada», justo en el momento de entregar la mercancía | Cruce 2 (rótulo contra celda) · Q.2 | Sin efectivo, la cifra grande es lo cobrado ($6.55) con su forma de pago. «Cambio» sólo aparece cuando hay efectivo |
| PDV.UI.3 | 🔴 | **El botón «Retiro F8» y la tecla F8 hacen cosas distintas.** Con el turno de Kepler abierto, la tecla abre el **arqueo real** («Mi arqueo · se guarda en Arqueo de Tienda»). El clic abre el **retiro de práctica** («Retiro de efectivo · conteo ciego»), que no llega a ningún lado mientras Kepler pide el retiro. El mismo rótulo hace dos cosas según la mano | Jakob (un rótulo, un efecto) · Cruce 2 | El botón llama al mismo manejador que la tecla |
| PDV.UI.4 | 🔴 | **«Práctica: no guarda ni manda a Kepler» es falso a medias.** El arqueo (F7, F8, Cerrar turno) **sí guarda** en Arqueo de Tienda, y la gaveta **sí abre** de verdad. La cajera cree que nada cuenta y entrega un corte real | Ley 0 del estándar · Cruce 3 (el nombre cubre todo lo que contiene) | El aviso dice **«Práctica: la venta no se guarda ni va a Kepler · el arqueo sí se guarda»**, y el panel de arqueo repite que es real |
| PDV.UI.5 | 🟠 | **En un ticket largo, el último escaneo queda fuera de vista.** Con 23 renglones, el último no se ve en la tabla (medido) y la selección queda abajo, escondida. Lo compensa la caja «Último escaneo», pero la tabla no acompaña al ojo | Doherty (la vista sigue la acción) · Keyboard-first | Al agregar o seleccionar un renglón, la tabla se desplaza hasta él |
| PDV.UI.6 | 🟠 | **La cabecera mezcla dos mundos y crece.** Ocupa 4 textos de estado + 6 botones: **2 renglones (89 px) a 1366 y 3 (124 px) a 1024**, y el trabajo empieza en **y = 213 de 768** (28 % es marco). Junta el turno de práctica («fondo $1,000 · 0 retiros») con el real de Kepler («caja 1 · folio · pide retiro») sin separarlos. Es la raíz de UI.3 | Hick · Gestalt (agrupar por mundo) · Tesler | Lo de Kepler va en un solo grupo rotulado «Kepler». «Pantalla del cliente» y «Conectar gaveta», que se usan una vez al día, van en un solo botón «Preparar caja». A 1366 cabe en un renglón |
| PDV.UI.7 | 🟠 | **«Conectar gaveta» se ofrece donde no puede funcionar.** En la 44Caja1 la Star BSC10 va por USB002, que el navegador no ve (medido el 2026-11-03). El botón abre un selector con sólo COM1 vacío | Poka-yoke · Ley 0 | Mientras no exista el agente local, el botón vive en «Preparar caja» y, si no hay puerto que conteste, dice «Esta caja necesita el agente de gaveta» |
| PDV.UI.8 | 🟠 | **A 1024 px el ticket cabe en 3 renglones**: el nombre del producto se parte en 3 líneas («LEVI / CHAROLA / 855/50») por la columna angosta. **NO MEDIDO** cuántas de las 37 cajas tienen 1024×768 (censo PDV.6) | Fitts/densidad · DESIGN §R | A 1024 el panel derecho baja a su mínimo y la columna Present. se funde en Cantidad («1 PAQ»): el nombre cabe en 2 líneas |
| PDV.UI.9 | 🟠 | **En Alto Contraste, «Cobrar» deja de parecer botón**: con `border: 0` queda como texto suelto (medido con `forced-colors`). Es la acción principal de la pantalla, en una flota de Windows | DESIGN §Ing.UI 3 (el tercer modo) | `.cj-cta` lleva un borde transparente de 2 px que Alto Contraste pinta |
| PDV.UI.10 | 🟡 | **El empujón de mayoreo va en el color de acción** (#C8401A, casi rojo): «Lleva 2 más y queda en $16.68» se lee como error. Hace un papel distinto (información) con el mismo tono que Cobrar | DESIGN §Color (acción sólo en CTA/activo/foco) | Tono neutro fuerte o verde de ahorro, como en la pantalla del cliente |
| PDV.UI.11 | 🟡 | **«mayoreo · antes $6.55» se parte en 3 líneas** dentro de Precio (verde, a 1366) y estira el renglón | Proximidad numérica | Una línea: «$5.97 · antes $6.55» |

**No medido, declarado:**
- Datos y volúmenes reales (sin nivel B), y el peso de `/api/kp/precios-todos` (Cruce 6).
- El INP con un ticket largo.
- Puntero táctil (`coarse`).
- Las resoluciones reales de las 37 cajas (PDV.6).
- La impresora y la gaveta reales dentro de la Suite.

⛔ Las cuatro 🔴 se cierran antes de que la caja deje de ser práctica, y se dan por cerradas con otra
pasada en nivel A, no con esta tabla.

**Segunda pasada en nivel A (2026-11-03, mismo script y mismos datos):**
- **Cerrados:**
  - **UI.1**: el aviso dice «Precios del respaldo de hace 6 h: Kepler no contestó en vivo» y cada renglón lleva «precio de respaldo».
  - **UI.2**: «Cobrado con tarjeta $6.55».
  - **UI.3**: el botón y la tecla F8 abren lo mismo.
  - **UI.4**: «la venta no se guarda ni va a Kepler · el arqueo sí se guarda».
  - **UI.5**: con 23 renglones, el último queda a la vista.
  - **UI.9**: Cobrar conserva su borde en Alto Contraste.
  - **UI.10** y **UI.11**.
- **Siguen abiertos:** UI.6 (la cabecera; con el aviso de respaldo ocupa más), UI.7 y UI.8.

**Tercera pasada (2026-11-03, mismo script):**
- **UI.6 cerrado.** Lo de una vez al día (pantalla del cliente, gaveta, cerrar turno, fondo y retiros de práctica) se mudó a un menú «Turno y equipo»; Kepler va en su grupo rotulado. Medido: a **1366 la cabecera pasa de 89 a 53 px (un renglón)** y el trabajo empieza en y = 142 (antes 178); a **1024, de 124 a 89 px** (dos renglones). El aviso de práctica se acortó a «la venta no se guarda · el arqueo sí» (el panel de arqueo ya dice «se guarda en Arqueo de Tienda»).
- **UI.7 cerrado.** «Conectar gaveta» vive en el menú y avisa que sólo sirve con la impresora por COM. Un puerto que no contesta (el COM1 vacío de Yurécuaro) ya no deja la gaveta como «conectada sin sensor»: dice «Ese puerto no contesta como impresora de tickets… esta caja necesita el agente de gaveta». Probado con la impresora falsa: cerrada al conectar, abierta al conectar y puerto mudo.
- **Sigue abierto:** UI.8 (espera el censo PDV.6).
- **Pedido de Edgar en la misma pasada:** «es muy complicado saber cuándo estoy en verificador o pasando un producto».
  - En la caja: el verificador pone la captura con borde punteado, una banda negra «VERIFICADOR DE PRECIOS · Lo que escanees NO entra al ticket · Esc vuelve a la venta» y el ticket apagado al 35 %.
  - En la pantalla del cliente: la consulta con el lenguaje de `/tienda/verificador` (nombre, «Por paquete», precio grande, escalones de mayoreo, de dónde salió el precio y «Esta consulta no se agregó a tu compra»).

---

## 14. Las consultas

Todas de sólo lectura sobre `pg-prod` (identidad verificada por `system_identifier`).

```sql
-- Volumen por sucursal y canal (3–30 oct). Mostrador = no vecinal ni ruta.
SELECT btrim(h.sucursal), canal, count(*) FILTER (WHERE estado<>'C') AS tickets, count(DISTINCT h.c5) AS cajas
FROM (SELECT h.*, coalesce(btrim(h.c43),'') estado,
        CASE WHEN btrim(v.c3) ILIKE 'RUTA VECINAL%' OR btrim(h.c12) ~ '^[0-9]+V[0-9]' THEN 'vecinal'
             WHEN btrim(v.c3) ILIKE 'RUTA %' OR btrim(h.c12) ~ '^1V' THEN 'ruta'
             WHEN btrim(h.sucursal)='06' AND btrim(h.c67) ~ '^500[1-9]$' THEN 'ruta'
             ELSE 'mostrador' END canal
      FROM kepler_ods.kdm1 h LEFT JOIN kepler_ods.kduv v ON v.sucursal=h.sucursal AND btrim(v.c2)=btrim(h.c12)
      WHERE h.c2='U' AND h.c3='D' AND h.c4=10 AND btrim(h.c1)=btrim(h.sucursal)
        AND h.c9::date BETWEEN '2026-10-03' AND '2026-10-30') h
GROUP BY 1, 2;

-- Formas de pago del ticket contra su total (24–30 oct): 25,582 de 25,582 cuadran.
SELECT count(*) FILTER (WHERE abs(efe+tc+td+chq+tr+otro - total) <= 0.01) AS cuadran, count(*) AS tickets
FROM (SELECT c16 total, coalesce(nullif(regexp_replace(c83,'[^0-9.-]','','g'),'')::numeric,0) efe,
             coalesce(nullif(regexp_replace(c84,'[^0-9.-]','','g'),'')::numeric,0) tc,
             coalesce(nullif(regexp_replace(c85,'[^0-9.-]','','g'),'')::numeric,0) td,
             coalesce(nullif(regexp_replace(c86,'[^0-9.-]','','g'),'')::numeric,0) chq,
             coalesce(nullif(regexp_replace(c87,'[^0-9.-]','','g'),'')::numeric,0) tr,
             coalesce(nullif(regexp_replace(c88,'[^0-9.-]','','g'),'')::numeric,0) otro
      FROM kepler_ods.kdm1 WHERE c2='U' AND c3='D' AND c4=10 AND btrim(c1)=btrim(sucursal)
        AND c9::date BETWEEN '2026-10-24' AND '2026-10-30' AND btrim(c12) !~ '^[0-9]+V[0-9]') t;

-- Tickets por caja-hora (hora del ticket en c62, al minuto).
SELECT percentile_disc(ARRAY[.5,.9,.99]) WITHIN GROUP (ORDER BY n)
FROM (SELECT btrim(sucursal), c5, c9::date, split_part(btrim(c62),':',1), count(*) n
      FROM kepler_ods.kdm1 WHERE c2='U' AND c3='D' AND c4=10 AND btrim(c1)=btrim(sucursal)
        AND c9::date BETWEEN '2026-10-03' AND '2026-10-30' AND btrim(c62) ~ '^[0-9]{1,2}:[0-9]{2}'
      GROUP BY 1,2,3,4) ch;   -- (en la medición se excluyeron además vecinal y ruta)

-- «Contado» del corte igual al esperado al centavo: 882 de 957.
SELECT count(*) FILTER (WHERE efectivo_contado = efectivo_esperado), count(*)
FROM analytics.cash_cuts WHERE cerrado AND business_date BETWEEN '2026-10-03' AND '2026-10-30';
```

Renglones y presentación: `kdm1 ⋈ kdm2` por `(btrim(sucursal), btrim(c1), c4::int, c5::int, btrim(c6))`
**con la fecha del renglón `kdm2.c32` = la del ticket** (los folios se reciclan, ERP_KEPLER §2.3), 24–30 oct.

---

## 15. Para registrar cuando se abra

No se tocó `CLAUDE.md` ni `02_DECISIONES_ARQUITECTURA.md`: el 2026-10-31 los dos tenían cambios sin
commitear de otra sesión (fila LE y ADR-112), y una edición aquí viajaría en su commit.

- **Fila del roadmap** (`CLAUDE.md`):
  `| **PDV** | Punto de venta de mostrador: caja de la Suite que vende sin red, deja rastro y manda el mismo ticket a Kepler | ⬜ |`
- **ADR propuesto** (número siguiente libre): *«La caja de mostrador de la Suite vende sin red y Kepler sigue
  siendo el libro»* — acota ADR-110 al mostrador cuando se firme D0; hereda ADR-056, ADR-059, ADR-083
  (mismo motor que cotizaciones) y la propuesta ADR-032 de Venta en Ruta (el dispositivo es la fuente de
  la venta; el servidor acepta y concilia).
- **Tracker:** los items `PDV.N` pasan a `01_TRACKER_PROGRESO.md` cuando la fase se abra; el gemelo puede
  avanzar antes como `[VAC.L2]`.

---

## 16. Definición de Terminado

- [ ] 1. Las tres métricas remedidas, antes/después publicado
- [ ] 2. Cada capa verificada o declarada NO MEDIDA (ADR-056)
- [ ] 3. Todo endpoint que escribe ejercido contra base real con el payload de la pantalla
- [ ] 4. Toda compuerta nueva rota a propósito una vez, rojo verificado
- [ ] 5. El núcleo de venta en `libs/`, compartido con VR, o deuda con nombre
- [ ] 6. Tracker, `03_LOG_REVISIONES.md`, roadmap y ADR al día
- [ ] 7. En prod en las 8 sucursales, o escrito por qué no y qué falta

---

## 17. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-10-31 | Plan, medición de prod, lectura del fuente de la caja de Kepler, benchmark y maquetas. Estado ⬜ por cupo | Claude (pedido de Edgar) |
| 2026-10-31 | Anexo [`FASE_PDV_ANEXO_CAJERO.md`](FASE_PDV_ANEXO_CAJERO.md): qué ve el cajero (psicología y visual), gramática de teclado con las teclas de Kepler (F9/F10/F11), una sola pantalla para vender y cobrar. Reemplaza al §13 en la pantalla de venta | Claude (pedido de Edgar) |
| 2026-10-31 | Anexo [`FASE_PDV_ANEXO_IMPLEMENTACION.md`](FASE_PDV_ANEXO_IMPLEMENTACION.md): plan por capas con tablas, módulos, endpoints y componentes, lo que se reusa del repo y las decisiones D-I1 a D-I4 | Claude (pedido de Edgar) |
| 2026-11-02 | [PDV.4] Gemelo, primera corrida (1 día: 1–2 nov, todas las sucursales): `REPLAY_DOC=UD10` en `scripts/kepler/replay-cotizacion/`. 4,939 tickets · 21,844 renglones · $1,682,767.70: **98.8 % de los renglones al centavo** (meta G1: 99.5 %); 4,713 tickets con todos sus renglones exactos, y en los 4,713 el importe = `c16` y el IVA/IEPS por tasa de producto cuadran. Diferencias: lista distinta 125, sin precio ($0.01) 63, presentación de 500 g 49, promoción que Kepler no aplicó 18, escalón 10. Control del motor re-anclado (02195 quedó viejo por cambio de precio en Kepler) | Claude (pedido de Edgar) |
| 2026-11-02 | [PDV.4] Hallazgos del gemelo: (1) los 125 renglones con lista distinta son TODOS del 1-nov, día en que Kepler cambió precios a media jornada (el motor cotiza con el precio de hoy); medida la lógica sobre los 21,656 renglones con la misma lista: **99.64 % al centavo**. (2) Promoción por cantidad con `saldo = 0` (`saldo_estado = sin_control`): el motor la aplica, el mostrador NO. En tickets U-D-10 de 14 días, reglas de umbral 1: `con_saldo` cobra bajo lista en 93 % (15,892 de 17,084); `sin_control` sólo en 26.5 % (195 de 736). En telemarketing la señal es débil (51 % vs 40 %). El cambio al motor espera el antes/después del replay en U-D-10 **y** U-D-40 | Claude (pedido de Edgar) |
| 2026-11-02 | [PDV.4] Motor: promoción con saldo 0 en tienda que lleva saldo = no se aplica (`motivoPromoSinSaldo`). Antes/después mismo universo: telemarketing idéntico (340/345); mostrador 18 → 1 promo indebida, lógica 99.64 % → 99.74 %. [PDV.31] `/tienda/caja` (modo práctica) y `/tienda/caja/cliente` en la Suite, commit 9c348ee1f | Claude (pedido de Edgar) |
| 2026-11-03 | Auditoría de diseño de `/tienda/caja` en nivel A con datos de prueba (§13b): 4 🔴 (la frescura dice «ahora» con precios del respaldo de 6 h · «Cobrado $0.00» con tarjeta · el botón Retiro y la tecla F8 hacen cosas distintas · «Práctica: no guarda» es falso para el arqueo y la gaveta), 5 🟠 y 2 🟡 | Claude (pedido de Edgar) |
| 2026-11-03 | [PDV.34] La gaveta se calibra por CICLO (`calibrarGaveta`): al conectar se lee el nivel, se manda el pulso y se vuelve a leer; el de antes es «cerrada» sólo si el pulso lo cambió. Antes se suponía cerrada al conectar: conectada abierta, quedaba invertida y dejaba cobrar con la gaveta abierta. Sin cambio, no calibra y lo dice. Prueba con mutante (el comportamiento viejo la pone roja) y nivel A con la impresora falsa: cerrada al conectar → calibra; abierta al conectar → no calibra. Sigue ABIERTO: con la gaveta desconectada o sin sensor se deja cobrar (decisión al salir de práctica) | Claude |
| 2026-11-03 | [PDV.6] Herramienta del censo en `ops/cajas/` (script de la caja + consolidador, con control: la ficha de 44Caja1 da «Star BSC10 · USB → agente», 1024 px y lector con Enter; la TSC y la Brother no se confunden con la de tickets). [PDV.UI.6][PDV.UI.7] cabecera de un renglón a 1366 y «Conectar gaveta» que no finge. Estados al día: PDV.4, 6, 31, 33 y 34 pasan a 🔨 (tenían código o corridas con ⬜). NO MEDIDO: PS 2 en un Windows 7 real; la detección `usbprint` en una caja real | Claude |
| 2026-12-12 | Auditoría de `/tienda/caja` (pedido de Edgar): el arqueo de la caja se guardaba en el turno abierto MÁS VIEJO (uno colgado desde enero se llevaba el retiro de hoy), sin prueba del componente, sin aviso de que la práctica no aplica promociones. Edgar pide la caja local primero y firma DA–DE (§0, ADR-135). R0 en código: protocolo, libro, entrada idempotente con prueba contra base real, y los puntos 1, 3, 5 y 6 de la auditoría | Claude (pedido de Edgar) |
| 2026-12-12 | Edgar firma **DF** (usuarios en el nodo, vencen a las 72 h sin central), cambia **DD** (el nodo es el servidor de Kepler de cada sucursal, con un Postgres propio de la Suite; medidos 3 de 9: Windows, PostgreSQL 16.4, replicación lógica activa, reinicios frecuentes) y firma **DG** (siempre operativa, nivel 3: réplica a caja vecina, no-break y talonario de contingencia preregistrado). Nuevas rebanadas R2b y R2c (§0.2b, §0.2c) |
| 2026-12-12 | R0 y R0b en prod (las 18 y las 7 pruebas contra base en verde en el CI; matriz regenerada). R1a en código: el armado del evento en el contrato, el libro del equipo en IndexedDB con su subida, huella con respaldo para http en la LAN y candado entre pestañas; 19 pruebas de la caja, que hallaron una alarma pisada por la vuelta de huecos. |
| 2026-12-12 | R1b en código: `/tienda/caja` anota cada acto en el libro de la caja antes de confirmarlo, el aviso dice si ya se envió y por qué no, y registrar la caja es el interruptor caja por caja. Falta que Edgar la use en prod. |
| 2026-12-12 | R1 probada en prod con Playwright (pedido de Edgar): 10 actos de práctica en Yurécuaro, 2 sin red, llegaron todos sin hueco ni doble y con la cadena íntegra. Halló que sin red el aviso no decía «Sin conexión» (el service worker contesta 504): corregido. |
| 2026-12-14 | Billetes y monedas en la caja (pedido de Edgar, tras auditar el Arqueo): apertura y retiro con el catálogo completo del arqueo, pieza por pieza, guardados con la llave del catálogo; el arreglo del 504, que no había llegado a `main`, entra con él |
| 2026-12-14 | DH firmada (opción B): el supervisor autoriza con un QR que muestra su teléfono y lee el lector de la caja, en vez del PIN. QR.0 lista: el censo de cajas prueba si el lector lee QR desde una pantalla (script v2 y `qr-prueba.gif`) |
| 2026-12-14 | `[PDV.TPV]` La caja queda lista para la terminal bancaria (plan §0.1c): crédito, débito y transferencia por separado (F2, F3, F4), con su clave del SAT y la referencia del comprobante; cada pago guarda su origen (`manual` o `terminal`) y los datos de la terminal; el enchufe `TerminalDePago` hoy vale «sin terminal». 12 pruebas nuevas, con mutación. El pedido para que Tesorería lo mande a BBVA y a Banorte quedó en §0.1c. |
| 2026-12-14 | `[PDV.CLI]` Clientes registrados en la caja (plan §0.1d, las tres recomendaciones firmadas por Edgar): `F5` busca entre los ligados de Alta de clientes, de todas las sucursales, y el ticket guarda clave, nombre y RFC; frena si en el Kepler de esa sucursal la clave es de otra persona. `GET commercial/pos/customers` con la llave de la caja, 69 ms en prod. 11 pruebas y 2 contra Postgres real (corren en el CI); mutación del freno: rojo. |
| 2026-12-14 | `[PDV.CLI]` CLI.2, el cliente en el ticket impreso: la caja no imprimía tickets de venta; ya cobrado, `F9` imprime el ticket de práctica en el rollo de las reimpresiones de Kepler, con el cliente, su RFC, cómo pagó y el cambio, y la pantalla del cliente dice a nombre de quién va. 5 pruebas con valores a mano; las del ticket de Kepler siguen igual; mutación (el renglón quitado en el papel): rojo. Falta lo legal del ticket (§12 R1). |
| 2026-12-15 | `[PDV.VAL]` El plan de valor de una caja propia (§0.1e, pedido de Edgar): nueve líneas ordenadas por dinero contra esfuerzo, cada una con el hecho medido que la justifica, lo ya hecho y lo que falta; orden recomendado efectivo → cliente y factura → promociones; DV1–DV3 esperan a Edgar. Sin código | Claude (pedido de Edgar) |
| 2026-12-15 | `[PDV.VAL]` **DV2 medida** (§0.1e): lo que se deja de cobrar a proveedores por promociones no se puede medir porque los pactos (MKTN001) no están en ninguna base; V4 no sube hasta que trade marketing capture los pactos en MKT.1 | Claude (pedido de Edgar) |
| 2026-12-15 | `[PDV.AUT]` **AUT.1 R1** (§0.1f): la caja cobra de la copia de precios del equipo (formato 6, con IVA e IEPS), la refresca cada 30 min (DA1 de Edgar) y sin tasas no cobra (DA2). Corregido: el precio nunca se le pedía a Kepler; el defecto real era el 0 % de impuestos anotado desde la copia | Claude (pedido de Edgar) |
| 2026-12-15 | `[PDV.AUT]` **AUT.2 R1** (§0.1f, DT1–DT3 firmadas): el turno, el retiro y el corte son de la caja y salen de su libro; el turno se rearma al recargar, el corte es ciego y cierra el turno, y la caja ya no lee ni escribe turnos de Kepler | Claude (pedido de Edgar) |
| 2026-12-15 | `[PDV.AUT]` **AUT.2 R2** (§0.1f): la columna «Corte» en «Caja de la Suite» de Arqueos por cajera, con faltante y sobrante por cajera del turno, sin netear, y cada corte desglosado; sale del acto `corte` del libro (`GET commercial/pos/shift-closings`) | Claude (pedido de Edgar) |
| 2026-12-15 | `[PDV.AUT]` **AUT.1, defecto encontrado al medir en prod**: el service worker guarda `/kp/precios-todos` hasta 12 h (grupo `verificador-catalogo`, estrategia `performance`), así que el refresco de cada 30 min recibía la misma copia vieja y la guardaba con la hora de ahora. Medido: sin el header llegaba la copia de formato 5 armada antes del despliegue; con `ngsw-bypass`, la de formato 6 al momento. La descarga ya manda `ngsw-bypass`; sin red sigue la copia del equipo | Claude |
| 2026-12-15 | `[PDV.AUT]` **AUT.1 y AUT.2 mirados en prod** (Yurécuaro, práctica): la copia de formato 6 llegó al momento y 200 de 200 productos coinciden con la consulta en vivo; turno con fondo, venta, retiro, dos recargas y corte ciego, y la columna «Corte» dice «Faltan $29.91», igual que la cuenta a mano. Hallazgo anterior a AUT.2: el folio del ticket vuelve a P-000001 al cargar la pantalla (contador en memoria) | Claude |
| 2026-12-15 | `[PDV.AUT]` **AUT.3 R1** (§0.1f, DL1–DL4 firmadas): el límite de la gaveta sale de la Suite (`commercial.pos_cash_limits`, por sucursal con excepción por caja, con dueño y vigencia), la caja lo baja y lo guarda, y cada turno guarda el que regía al abrir; sin regla dice «Sin límite de gaveta fijado» | Claude (pedido de Edgar) |
| 2026-12-15 | `[PDV.AUT]` **AUT.3 R2 en código** (§0.1f): «Límites de la gaveta» (`/tienda/limites-gaveta`) para fijar y quitar el límite por sucursal o por caja, con la llave `STORE_POS_LIMITE_FIJAR` repartida a supervisor y Dirección (DL2); cambiar es fijar otra desde hoy (la anterior termina o, si empezó hoy, se anula) | Claude (pedido de Edgar) |
| 2026-12-16 | `[PDV.AUT]` **AUT.3 R2 en prod y mirado** (§0.1f): migración aplicada (la llave llega a supervisor, Dirección y superadmin); en Yurécuaro se fijó un límite de prueba, la caja lo bajó y se quitó, y quedó anulado con su motivo. Al mirar salieron dos defectos de la pantalla, arreglados con su prueba: los «—» de los renglones sin límite se apilaban, y la confirmación de quitar no distinguía el botón de peligro. Falta verla con supervisor y Dirección | Claude (pedido de Edgar) |
| 2026-12-16 | `[PDV.AUT]` **AUT.4 R1 en código** (§0.1f; «sí» de Edgar, D1 (b) y D2 (a)): los clientes de la caja salen sólo de Alta de clientes, entran los que esperan su clave, el ticket guarda el alta del cliente y la caja ya no frena ni avisa por el Kepler de su sucursal; ese choque pasa a revisarse al copiar a Kepler | Claude (pedido de Edgar) |
| 2026-12-16 | `[PDV.AUT]` **AUT.4 R1 en prod y mirado** (§0.1f): en Yurécuaro, práctica, uno que espera su clave salió con «clave pendiente» y sin freno, y uno ligado con su clave; el libro guardó el alta de cada uno y la clave en `null` para el primero. Hallazgo anterior: justo después de cobrar, F5 no hace nada ni avisa | Claude (pedido de Edgar) |
| 2026-12-16 | `[PDV.AUT]` **AUT.4 R2** (§0.1f): la lista de clientes de la caja deja de mandar los campos de Kepler, la revisión de la clave pasa a R4 y Comercial recibe la lista de las tres altas sin ficha en el Kepler de La Piedad Abastos. Ningún cliente tiene su clave a nombre de otra persona | Claude (pedido de Edgar) |
| 2026-12-16 | `[PDV.AUT]` **AUT.1 R2** (§0.1f): cada renglón del ticket dice en el libro de qué copia salió su precio (la del equipo con su hora, o la central en vivo); antes la copia del equipo no se distinguía de un precio en vivo. **Mirado en prod** (`e9e3fcd67`, Yurécuaro, práctica): el renglón guardó la copia con la hora en que se armó | Claude (pedido de Edgar) |
| 2026-12-17 | `[PDV.AGT]` **R1 en código** (§0.1g, D1–D5 firmadas): el programa local de la caja (12 pruebas contra una impresora de red falsa, en el CI) y, en la caja, el ticket en ESC/POS y la gaveta por el programa con la misma calibración. Probado desde esta PC contra la Star de red: un ticket con acentos salió completo y cortado, y el pulso abrió la gaveta con el sensor cambiando. Falta verlo desde la caja de la Suite en prod | Claude (pedido de Edgar) |
| 2026-12-17 | `[PDV.CLI]` **Dos hallazgos de la capacitación**: (1) al contar el fondo, el retiro o el corte no se podía volver a corregir una denominación, sólo empezar de nuevo con Esc; ahora ↑ ↓ o un clic en la fila vuelve a ella con su número puesto, Enter salta a la siguiente que falta contar y el paso de confirmar no deja pasar una sin contar. (2) Con peso o piezas sólo se podía poner el código; ahora `1.58*palomita` busca «palomita» y el producto elegido entra con 1.58. **Mirado en prod** (`884da0588`, Yurécuaro, práctica): `2*palomita` encontró las palomitas y la elegida entró con 2 piezas; `1.5*palomita 450` se rechazó por ser de pieza; en un retiro, ↑ volvió a $500 con su 2 puesto, se corrigió a 3 y Enter siguió en $200, y un clic en $1,000 volvió a ella con su 1 | Claude (hallazgos de la capacitación) |
| 2026-12-17 | `[PDV.AGT]` **R1 ✅ en prod y mirado** (`f87f0c1bf`, con la CSP que deja a la caja hablar con `127.0.0.1:17411`): en Yurécuaro, práctica, «Conectar gaveta» se emparejó con el programa y calibró por la Star de red; un cobro en efectivo abrió la gaveta sola y la caja dijo «abierta» al segundo; F9 dijo «Ticket enviado a la impresora.» y el ticket salió completo y cortado (lo vio el usuario). Chrome pide el permiso de red local una vez por PC. Queda R2 (BSC10 por USB) y R3 (instalador) | Claude (pedido de Edgar) |
| 2026-12-17 | `[PDV.AGT]` **R3 en código** (§0.1g): instalador del programa de la caja (armar la carpeta con `node.exe` verificado, instalar, arranque solo, vigilante, desinstalar, `-Buscar` y `-Reemparejar`), salida en orden del programa, re-emparejamiento solo de la caja y su estado en «Turno y equipo», y el censo cuenta qué cajas pueden instalarlo. Probado en esta PC con la Star de red: instala, no deja dos copias, se levanta solo a los ~5 s, actualizar conserva la configuración, desinstalar no deja nada. Hallazgo: un cierre forzado puede dejar ocupada a la Star más de 200 s; el cierre en orden lo evita al actualizar o quitar. Falta verlo desde la caja en prod | Claude (pedido de Edgar) |
| 2026-12-18 | `[PDV.TKT]` **T7 en código: la opción B del ticket**, con las partidas en columnas y cada impuesto con su tasa, por pedido de Edgar al ver el papel («puede tener IEPS y/o IVA y debemos especificar»; «código, descripción, P.U., importe»). Impresa en la Star con los datos del 17-dic y un chicle con IVA 16 %: subtotal, IVA 16 %, IEPS 8 % y TOTAL cuadran. Pruebas con prueba negativa: sin el aire, los totales fallan; con el QR sin página, fallan dos | Claude (pedido de Edgar) |
| 2026-12-18 | `[PDV.TKT]` **Lo que sabe hacer la Star de red, medido en papel** (la opción B impresa por ESC/POS y vista por Edgar): letra de doble ancho y alto, negritas, doble alto, centrado, letra B de 56 columnas, acentos con la tabla PC850 (`ESC t 2`), código de barras CODE128 del folio con su texto (`GS k 73`) y QR (`GS ( k`, modelo 2) salen bien; el «·» sale como guion. El único defecto: los renglones de doble alto (TOTAL, Cambio) quedan pegados a sus vecinos; se les da aire con `ESC J` antes y después. Las maquetas y la prueba están en un artifact privado de Edgar. Edgar firma D1–D7 de la factura por QR (T6) | Claude (pedido de Edgar) |
| 2026-12-18 | `[PDV.SEG]` **S1 y S2 en prod y mirados** (`56c4bae7a`, Yurécuaro, práctica, con las órdenes a la impresora bloqueadas en la pestaña para no abrir la gaveta): «+» y luego dos «−» pidió supervisor en el segundo; F4 dentro de los 15 s cambió a CJA conservando las 3, y fuera de ellos lo rechazó; «1,000*00038» preguntó y no entró; F8 y Esc apareció en Arqueos como «Abrió la gaveta para un retiro y no lo hizo», y la apertura del corte que sí se entregó no apareció | Claude (pedido de Edgar) |
| 2026-12-18 | `[PDV.SEG]` **S2 en código**: la gaveta abierta para un retiro o un corte que no se hizo. La caja anota la orden antes de abrir; el servidor marca cada orden cuyo siguiente acto de dinero en ese equipo no es su retiro o su corte, sin depender del sensor. La columna de Arqueos dice «Gaveta abierta sin venta, retiro ni corte». El SQL se corrió sólo lectura en prod (sin órdenes todavía: 0) y con un caso armado a mano que marcó justo las 3 aperturas sin su acto y no las 2 con él | Claude (pedido de Edgar) |
| 2026-12-18 | `[PDV.SEG]` **La caja contra fallas y contra el robo** (pedido de Edgar): dos pruebas, de romper y de robo, con 22 y 12 hallazgos; quedan como pruebas que corren solas. S1 en código: la corrección sin supervisor, F4, «1,000», la referencia de tarjeta, el turno leído del libro al cobrar, el renglón de 42 en la impresora y dos defectos del programa de la caja (1.2.1). Cada arreglo con su prueba negativa. S2–S12 anotadas para priorizar (§0.1i) | Claude (pedido de Edgar) |
| 2026-12-17 | `[PDV.TKT]` **El ticket impreso** (pedido de Edgar, tras la prueba de punta a punta): DT1–DT5 firmadas y T1 en código. El ticket de venta se arma al ancho que dice el programa de la caja (1.2.0, `columnas`; 42 si no lo dice) y en modo «mostrador»: la fecha y el folio en un renglón, cada partida en dos sin código ni impuesto. La reimpresión de Kepler no cambia (sus pruebas, intactas, pasan). Prueba nueva con el ticket real del 17-dic: a 42 ningún renglón pasa del ancho; con el ancho ignorado, 4 de 5 en rojo. T5 (WhatsApp) agregado | Claude (pedido de Edgar) |
| 2026-12-17 | `[PDV.AGT]` **Prueba de punta a punta en prod, en práctica** (Yurécuaro, la PC de Sistemas con la Star de red y su gaveta): corte del turno anterior, apertura con fondo, ticket con precio por volumen, cambio de presentación, renglón quitado con supervisor, verificador de precio, cliente registrado, cobro en efectivo con el cambio correcto y la gaveta abierta sola, ticket impreso y cortado con el cliente arriba (lo vio Edgar), ticket cancelado con supervisor, retiro con el PIN de quien recibe y corte final. En la revisión de arqueos se ven todos los actos y el corte «contó $784.50 de $784.28 esperados · +$0.22», que cuadra con fondo + venta − retiro. Sin defectos. Lo no medido: la caja de una sucursal, sin administrador, el corte de luz y R2 | Claude (pedido de Edgar) |
| 2026-12-17 | `[PDV.AGT]` **R3 en prod y mirado** (`874eeb5bb`): con el programa reinstalado (sin llave) y la caja con la llave vieja, al recargar la caja se emparejó sola, lee la gaveta por él («Gaveta cerrada») y «Turno y equipo» dice «Programa de la caja 1.1.0 · impresora contesta». La Star de Sistemas quedó con «#9100 Data Timeout» en 30 s: 11 de 11 cierres forzados volvieron a imprimir en 7 s. Falta: una caja de sucursal, sin administrador, y R2 (BSC10 por USB) | Claude (pedido de Edgar) |
| 2026-12-16 | `[PDV.CLI]` **El aviso de un escaneo se quita cuando el siguiente producto entra** (pedido de Edgar): «No encontrado» se quedaba en pantalla junto al producto que sí entró. Ahora los trece avisos del escaneo se marcan como tales y el siguiente producto que entra los quita; los demás (la gaveta, la impresión) se quedan. **Mirado en prod** (`6b1a752b4`, Yurécuaro, práctica): «No encontrado» de un código que no existe se quitó al entrar el siguiente producto | Claude (pedido de Edgar) |
| 2026-12-16 | `[PDV.CLI]` **F5 justo después de cobrar** (pedido de Edgar): empieza el siguiente ticket y abre la búsqueda del cliente, como al escanear su primer producto. El botón «Cliente» hacía lo mismo y decía «El cliente se elige antes de cobrar». El aviso del ticket cobrado y la barra de teclas lo dicen. **Mirado en prod** (`4d7300386`, Yurécuaro, práctica): F5 tras cobrar P-000001 abrió el ticket siguiente vacío con la búsqueda; P-000002 se guardó en el libro con GASOLINERAS DEL LERMA, clave 10859 | Claude (pedido de Edgar) |
| 2026-12-15 | `[PDV.VAL]` Edgar firma DV1 y DV2 y el «sí» a la ficha de V1 (D1–D3). Medido: el faltante por cajera ya lo da Arqueos por cajera, así que V1 se recorta a las excepciones de la caja. **V1 R1 en código** (§0.1e): la caja anota la gaveta con su motivo, `GET commercial/pos/exceptions` las cuenta del libro y «Caja de la Suite» las muestra al final de Arqueos por cajera. Y **DI** (§0.1f): la caja no depende de Kepler ni lo abre; quedan cuatro dependencias con nombre (AUT.1–AUT.4) | Claude (pedido de Edgar) |
