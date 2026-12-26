# Anexo PDV — La factura que el cliente pide desde el QR del ticket (ficha, sin código)

> Anexo de [`FASE_PDV_PUNTO_DE_VENTA.md`](FASE_PDV_PUNTO_DE_VENTA.md), línea **V3** del plan de valor (§0.1e). Pedido de
> Edgar a través de la sesión «Auditoría del punto de venta», 2026-12-18: la ficha del **camino 2**. El cliente escanea
> el QR, deja sus datos fiscales y quien factura la emite **en Kepler, como hoy**, sin volver a teclearlos. No timbra en
> la Suite ni toca la global (D6 de la fase). El camino 3 (autofactura completa) queda fuera.
>
> **Estado:** ✅ **firmada por Edgar el 2026-12-18**: D1 (a), sólo el ticket de la caja, y D2–D7 como se recomiendan.
> **R0 lo toma la sesión de la caja** («Auditoría del punto de venta»); la sesión de finanzas sigue con cobranza y
> cartera. **Todavía no hay código.** Todo lo medido es de prod, en sólo lectura, el
> 2026-12-18, sobre los 28 días del 20-nov al 17-dic, salvo donde se dice otra fecha.

## La ficha

```
FICHA: Factura pedida por QR
1. Acto:       que quien factura en la sucursal emita en Kepler la factura de un ticket con los datos que el
               cliente dejó desde el QR, sin teclearlos
2. Quién:      el cliente (su celular, sin cuenta) · quien factura en la sucursal (hoy 57 usuarios de Kepler,
               de 3 a 11 por sucursal) · Contabilidad, sólo si el ticket ya entró en la global · Jurídico,
               el aviso de privacidad
3. Cuándo:     sin fecha. El QR va sólo en el ticket de la caja de la Suite (D1, Edgar, 2026-12-18), así que
               depende de que la caja venda de verdad y de que su ticket llegue a Kepler (DB y R4 de la fase
               PDV, en espera del proveedor). No es un evento con gente a la vez
4. Tamaño:     GRANDE (ver abajo)
5. Datos:      §2
6. Heredado:   §3
7. Decisiones: §4
8. Rebanadas:  §5
9. Pruebas:    §6
```

**El tamaño, contado** ([método §A.5](../../METODO_DE_TRABAJO.md#a5-el-tamaño-se-cuenta-no-se-supone)):

| Pregunta | Respuesta |
|---|---|
| ¿Lo usan dos papeles o más? | **Sí**: el cliente, quien factura y, a veces, Contabilidad |
| ¿Escribe algo, o maneja cantidades o dinero? | **Sí**: el pedido, con el ticket y su total |
| ¿Cambia una regla o un dato que otra pieza ya lee? | **Sí**: el convertidor de tickets a factura no fiscal (§3) debe saltarse los tickets con pedido |
| ¿Es un módulo nuevo, lo usan tres papeles o más, o escribe en Kepler? | **Sí**: una página pública nueva, tres papeles, y el alta del cliente en Kepler si se toma D3 (b) |
| ¿Se usa en un evento con gente a la vez? | No |

Es **grande**: la ficha va arriba de su doc (este anexo) y cada decisión se firma antes de la rebanada que la usa.

## 2. Lo que dice prod hoy (sólo lectura)

**Las facturas que salen de un ticket** son las `U-D-5` («Factura TK Contado»), ligadas a su ticket `U-D-10` por la
cabecera (`kdm1.c37 = 10`, `c38` caja, `c39` folio; [`ERP_KEPLER.md` §3.d](../../ERP_KEPLER.md)).

| Lo medido | Cifra |
|---|---|
| `U-D-5` no canceladas | **2,064**, unas **74 al día** (en noviembre eran unas 58: §4 de la fase); 2,063 con su ticket |
| Por sucursal, al día | La Piedad Abastos 20.3 · Morelia Abastos 15.9 · Zamora Centro 15.3 · Morelia Madero 6.4 · Yurécuaro 5.4 · Padre Hidalgo 5.0 · 8 Esquinas 2.8 · Canindo 2.8 |
| A **público en general** (RFC genérico en el CFDI, `kdfe33m1.c34`) | **947 (46 %)**: no las pidió un cliente con RFC |
| Con **RFC del cliente** | **1,117**, de **486 RFC** distintos |
| De ésas, a una clave cuya ficha en Kepler ya tiene ese RFC | **1,117 de 1,117**: Kepler exige al cliente dado de alta antes de facturar |
| De RFC que facturaron dos veces o más en los 28 días | **864 de 1,117 (77 %)**, de 233 RFC: sus datos ya están en Kepler |
| Facturas del mismo día del ticket | **1,972 (95.6 %)**; 25 al día siguiente; 63 después; 3 antes |
| La hora de captura | de 14 a 19 h, el 59 %; 91 a las 21 h |
| Quién las captura (`kdm1.c67`) | **57 usuarios** de Kepler; el puesto de cada uno está **NO MEDIDO** |
| Globales (`U-D-6`) | 221 vivas y 7 canceladas |

**Lo que se lee de eso:**

- La recaptura de hoy tiene dos partes. Para el 77 % (clientes que repiten), es **buscar al cliente y al ticket**: los
  datos fiscales ya están en Kepler. Para el resto (unas 253 facturas en 28 días), además hay que **dar de alta al
  cliente** con sus datos, y ésa es la que más pesa. Cuántas de esas 253 fueron altas nuevas está **NO MEDIDO**.
- El QR sirve sobre todo al cliente nuevo. Al que repite le sirve que el pedido llegue solo, sin que tenga que esperar
  en el mostrador.
- Los datos del receptor del CFDI 4.0 que se ven en el ODS (`kdfe33m1`) son RFC (`c34`), régimen (`c39`) y uso (`c38`;
  usados en 28 días: `D01`, `G01`, `G03`, `I03`, `S01`). **Dónde guarda Kepler la razón social, el CP fiscal y el correo
  del receptor está NO MEDIDO**: se mide en R0 antes de diseñar el pedido.

**Lo que ya tenemos del cliente, para no pedirlo** (medido el 2026-12-18, por la forma del dato; se confirma en R0):

| Dato | Dónde | Lo medido |
|---|---|---|
| Sucursal, caja, folio, fecha y total | El ticket de la caja, por su token | Todo: el cliente no teclea nada del ticket |
| Cliente y RFC, si la cajera lo puso | El ticket (`[PDV.CLI]`) | Todo, cuando se registró en la venta |
| Razón social del receptor | La última factura de ese RFC, `kdfe33m1.c35` | 1,167 de 1,247 facturas con RFC (20-nov a 17-dic); 495 valores para 491 RFC |
| Régimen y uso | La última factura de ese RFC, `c39` y `c38` | En todas |
| CP | Ficha del cliente, `kdud.c27` | 996 de 1,007 clientes con RFC (sucursal 01). **Que sea el domicilio fiscal y no el de entrega: NO MEDIDO** |
| Correo | Ficha del cliente, `kdud.c11` | Sólo 47 de 1,007 (4.7 %). `kdfe33m1` no trae correo ni el CP del receptor |

**Dónde vive hoy en la Suite:** en ningún lado como pedido. Lo que existe es de lectura:
**Finanzas › Cortes y arqueos › Facturas de contado** (`[CSU.30]`) lista las `U-D-5` y `U-D-12` con su ticket, y es el
testigo de «este ticket ya se facturó».

## 3. Lo heredado (lo que toca y puede chocar)

| Pieza | Qué hace hoy | Qué cambia o qué choca |
|---|---|---|
| ⛔ **Convertidor de tickets sin factura** (`[CSU.35]`–`[CSU.45]`, `finance.ticket_invoice_kepler_writes`) | Convierte en `U-D-12` (no fiscal) cada ticket sin factura en cuanto su corte cierra, en **Padre Hidalgo, La Piedad Abastos, 8 Esquinas y Morelia Abastos**: 10,173 escritas desde el 7-dic, a una mediana de unas **34 horas** desde la medianoche del día del ticket (la mañana siguiente) | **El choque principal.** Kepler ya no ofrece un ticket que una factura viva cubre (medido en `[CSU.35]`). Un pedido que llegue después de la conversión obliga a cancelar la `U-D-12` en Kepler. **El convertidor debe saltarse los tickets con pedido abierto**, y el pedido debe vencer para no detener el ticket para siempre |
| **Alta de clientes** (`libs/commercial/.../customer-onboarding`) | Valida el RFC, lee la constancia, tiene los catálogos de régimen y uso, busca el CP y da de alta al cliente en Kepler (escritor con interruptor) | La página del QR usa **estas** piezas, no otras (ley 9). Con D3 (b), el cliente nuevo entra por aquí |
| **La liga pública del cliente** (`/deposito/<token>`, CAU) | Página sin cuenta, con liga firmada | El patrón para la página del QR: sin cuenta, firmada, con límite de uso |
| **Facturas de contado** (`[CSU.30]`) | Lista las facturas de ticket con su ticket | Es el testigo de «ya facturado»; el pedido se cierra al verla ahí, no porque alguien lo marque |
| **El cliente en la caja de la Suite** (`[PDV.CLI]`) | El ticket guarda clave y RFC del cliente registrado | Si el ticket trae al cliente con RFC, el QR no le pide nada: un botón (§4b) |
| **Escritura por DocNew** (CAU) | La Suite da de alta en Kepler un documento que **Kepler timbra** (los cobros `U-A-7`) | Camino para D5 (b): la `U-D-5` sin que nadie la teclee, respetando D6 (timbra Kepler) |
| El emisor CFDI de la Suite | Dormido, 0 timbres (D6) | No se toca |

## 4. Decisiones (de Edgar, con recomendación) — ✅ firmadas el 2026-12-18 como se recomiendan, D1 en (a)

| # | Decisión | Opciones | Recomendación (y por qué) |
|---|---|---|---|
| **D1** | Dónde está el QR | (a) en el ticket de la caja de la Suite · (b) un QR fijo en el mostrador y en la reimpresión del ticket: el cliente teclea sucursal, folio y total del ticket de Kepler | ✅ **Decidida por Edgar, 2026-12-18: sólo (a)**, «usemos sólo el ticket de la caja». El ticket ya trae todos sus datos, así que el cliente no teclea nada del ticket. La recomendación era (b) primero; se descarta. Costo: no hay QR hasta que la caja venda de verdad |
| **D2** | Quién recibe el pedido, y dónde | (a) la sucursal del ticket, en una bandeja en Tienda · (b) una persona central | **(a).** Hoy facturan 57 personas de sucursal, el 95.6 % el mismo día. La bandeja avisa al llegar y dice cuántos esperan. El pedido que ya no se puede facturar en sucursal (D4) pasa a Contabilidad |
| **D3** | El cliente nuevo | (a) el pedido sólo trae los datos y quien factura da de alta al cliente en Kepler · (b) el pedido entra a Alta de clientes y la Suite da de alta al cliente en Kepler con el escritor que ya existe | **(b).** Las 1,117 facturas con RFC necesitaron al cliente dado de alta, y ésa es la captura más larga. Usa una pieza que ya existe, con su interruptor |
| **D4** | El ticket que ya está en la global o ya se convirtió en `U-D-12` (§12 R4) | (a) se acepta siempre y va a Contabilidad, que cancela la global (motivo 04) y la reexpide · (b) se acepta el día del ticket y el siguiente; después, el QR dice que se pida en la sucursal | **(b), con el convertidor saltándose los tickets con pedido.** Cubre el 96.8 % de lo que se factura hoy (mismo día o siguiente). Cancelar una global es de Contabilidad y no debe abrirse a cualquiera con un celular. Lo demás sigue como hoy, en el mostrador (§12 R5) |
| **D5** | Quién emite la factura | (a) quien factura, en Kepler, como hoy, con los datos del pedido a la vista · (b) la Suite da de alta la `U-D-5` en Kepler por DocNew y Kepler la timbra | **(a) en la primera entrega y (b) después**, con ensayo fuera de horario y su interruptor (ley 7), como los cobros de CAU. (b) respeta D6: timbra Kepler |
| **D6** | Cómo le llega la factura al cliente | (a) Kepler la manda (si está configurado: **NO MEDIDO**) · (b) la Suite le avisa por correo con la liga | **(b)**, pero hasta arreglar la autenticación de correo del dominio (hoy a Hotmail llega como spam). Antes, la página del QR dice cuándo y por dónde la recibe |
| **D7** | El aviso de privacidad (§12 R9, `[PDV.CLI]` CLI.1) | Un texto propio · el mismo de CLI.1 | **El mismo texto, una sola aprobación de Jurídico.** La página lo muestra antes de enviar; los datos sólo sirven para facturar; nada de fines comerciales sin consentimiento aparte |

**Lo que esta ficha no puede resolver:** el puesto de quien factura en cada sucursal (NO MEDIDO); que el QR no sustituye
facturar en el mostrador al momento (§12 R5); que no se pide la constancia (§12 R6: la página no la exige, sólo la
acepta para leer los datos); el texto legal del aviso (Jurídico).

## 4b. La liga del QR y la seguridad de la página pública

> Encargo de Edgar, relayado por la sesión de la caja el 2026-12-18: *«para diseñar use mucha seguridad ya que estamos
> exponiendo la liga de la empresa, y que use las skills de diseño `diseno` y `auditoria-diseno`»*. La página es
> pública: se llega desde un papel que puede acabar en manos de cualquiera. Entró con la firma de D1–D7
> (2026-12-18) y se vuelve a revisar con `auditoria-diseno` antes de R1.

**Una sola entrada: el QR del ticket de la caja** (D1). La liga es `<dominio>/factura/t/<token>`. El `token` son
**16 bytes al azar** (128 bits) en base64url, 22 caracteres: no se puede adivinar ni recorrer, y quien lo tiene tiene
el papel. La página se publica en el dominio público de la Suite (el mismo que ya sirve `/deposito/:token`, por el
túnel). Es **el mismo origen** que la API, así que **no se toca CORS**, y no hace falta una credencial nueva.

**Lo que el cliente llena** (pedido de Edgar: «son datos que ya tenemos»):

| Caso | Qué teclea | Cómo |
|---|---|---|
| El ticket ya trae al cliente con RFC (la cajera lo puso) | **Nada**: un botón, «Pedir mi factura» | Se factura a ese cliente. La página no muestra sus datos; dice «a nombre del cliente registrado en tu compra» |
| El teléfono ya pidió una factura antes | **Nada**: un botón | El teléfono recuerda los datos del cliente, sólo si la persona marca «Recordar en este teléfono». Se guardan en el teléfono, no en la liga |
| El RFC ya facturó con nosotros (el 77 % de las facturas con RFC) | **Sólo el RFC** | Se usan razón social, régimen, uso y CP de su última factura y de su ficha. La página dice «Ya tenemos tus datos» **sin mostrarlos** (S4). Si cambiaron, «Mis datos cambiaron» abre los campos |
| Cliente nuevo | RFC, razón social, régimen, CP y uso (5 campos) | Con los catálogos y validaciones de Alta de clientes. El uso se propone según el régimen |

El correo es opcional mientras D6 espera (la factura llega por correo sólo cuando el del dominio deje de caer en spam).
Leer la constancia con la cámara, para no teclear los 5 campos del cliente nuevo, queda para después (S10).

**El token de la caja, y lo que la caja tiene que anotar** (funciona sin red):
1. Al cerrar la venta, la caja genera el token con `crypto.getRandomValues` (16 bytes → base64url, sin relleno). Nunca
   se deriva del folio, de la hora ni de un contador.
2. Lo guarda **con el ticket**, en claro, para la reimpresión: el mismo ticket conserva siempre la misma liga.
3. Lo manda con el ticket cuando sincroniza. **El servidor guarda sólo su `sha256`**, con índice único
   `(tenant_id, token_hash)`: una copia filtrada de la base no deja armar ligas.
4. Imprime la liga completa en el QR (unos 50 caracteres; modelo 2, tamaño 6, medido en la Star BSC10).
5. Si el ticket se cancela, su token muere con él.

*Por qué no una firma (HMAC):* firmar sin red exige una llave en cada caja, y de un navegador una llave se puede
extraer. Con una llave filtrada se fabrican ligas de **cualquier** ticket. El token al azar no reparte ninguna llave
y no necesita una credencial nueva. Si alguien propone firmar, eso es una credencial nueva y la autoriza Edgar
(CLAUDE.md, ⛔ 7).

**Reglas de la superficie pública** (se prueban en §6):

| # | Regla | Cómo |
|---|---|---|
| S1 | **No se puede recorrer ni adivinar** | 128 bits al azar en la liga. Nunca un folio ni un id consecutivo |
| S2 | **La respuesta no distingue** «no existe» y «aún no llega» | Un solo mensaje: «No encontramos ese ticket. Si lo acabas de pagar, intenta en unos minutos; si no, pide tu factura en la sucursal». Se revisa además que el tiempo de respuesta tampoco los distinga |
| S3 | **Límites**: por dirección y por ticket | `@Throttle` propio por dirección, más apretado que el global (el molde de `/deposito`: 10 búsquedas y 3 envíos por minuto). **Y por ticket**: con un mismo token se prueban como mucho 3 RFC distintos, para que un ticket no sirva para averiguar qué RFC son clientes |
| S4 | **No se revela nada que no traiga el papel** | Sucursal, fecha y total. Nunca los artículos, el cajero, el cliente del ticket ni los datos guardados de un RFC: «Ya tenemos tus datos» no muestra la razón social, el CP ni el correo. Si el ticket ya tiene solicitud: «Este ticket ya tiene una solicitud de factura», sin mostrar con qué datos |
| S5 | **Una solicitud por ticket** | Índice único `(tenant_id, sucursal, caja, folio)`; reenviar no duplica (ley 6) |
| S6 | **Sin sesión, sin llaves, sin datos internos** | Ruta sin guardia de sesión, sin el menú ni el marco de la Suite y sin nombres de módulos. `@Public()` sólo en los endpoints de esta página. El tenant lo fija el servidor (de la fila del token o de la configuración del sitio público), nunca la petición; las consultas van con `SET LOCAL app.tenant_id` (ley 8) |
| S7 | **No escribe en Kepler** | La página sólo crea la solicitud en la Suite. El alta del cliente (R3) y la factura (R4) son actos del personal, detrás de sus interruptores |
| S8 | **Datos validados antes de aceptarlos** | RFC con su forma y su dígito verificador; régimen y uso que el catálogo del SAT admite juntos; CP que existe; razón social requerida (CFDI 4.0); correo con forma válida. Se reutilizan las validaciones de Alta de clientes |
| S9 | **Aviso de privacidad antes de enviar** (D7) | Visible antes del botón, con la liga al texto completo. Los datos sólo sirven para facturar |
| S10 | **Sin subir archivos en R1** | La constancia no se pide (§12 R6) y subir archivos abre la superficie (tamaño, tipo, almacenamiento). Si se agrega después, va con el molde de `/deposito` (tipos y tamaño acotados, almacenamiento privado) |
| S11 | **Los registros no guardan datos personales** | El `Logger` no imprime RFC, correo ni razón social; la dirección se guarda en hash para los límites |
| S12 | **La página no se indexa** | `noindex` y nada de datos en el título ni en la liga |

**Diseño:** la página se construye con la skill `diseno` y se juzga con `auditoria-diseno`. Las cinco preguntas se
escriben antes de generarla. Tipo `captura`, en la superficie Storefront: el cliente no es personal de la Suite y llega
desde un celular, así que se revisa a 390 px.

## 5. Rebanadas (cada una recorre C0 → C4)

| # | Qué | Quién la usa primero |
|---|---|---|
| R0 | **El ticket facturable**, sólo lectura: dado un ticket de la caja, dice si su copia ya llegó a Kepler, si ya tiene factura viva (`U-D-5`, `U-D-12` o global) y cuál. Y **los datos que ya tenemos de un RFC** (§2): confirma que `kdfe33m1.c35` es la razón social y que `kdud.c27` es el CP fiscal | Facturas de contado, como columna |
| R1 | **El token en la caja y la página del QR** (D1 a): la caja genera y guarda el token y lo imprime; la página pide lo mínimo (§4b) y crea el pedido, único por ticket, con el aviso de privacidad (D7) y las validaciones de Alta de clientes. El convertidor se salta los tickets con pedido abierto; el pedido vence al día siguiente (D4 b). No escribe en Kepler | El piloto de la caja, con personal interno primero |
| R2 | **La bandeja de la sucursal** en Tienda (D2 a): el pedido con sus datos para copiar, el estado tomado del testigo (R0), no de un clic | Quien factura en esa sucursal |
| R3 | **El cliente nuevo por Alta de clientes** (D3 b), con su interruptor | La misma sucursal |
| R4 | **La `U-D-5` por DocNew** (D5 b), con ensayo fuera de horario | La misma sucursal, una semana |

### R0 · C0 medido (2026-12-18, sesión de la caja; prod, sólo lectura)

**Cómo sabe Kepler que un ticket ya tiene comprobante** (ticket = `U-D-10`, llave sucursal + caja `c5` + folio `c6`):

| Comprobante | Dónde está la liga | Medido |
|---|---|---|
| Factura del ticket `U-D-5` y no fiscal `U-D-12` | En la cabecera de la factura: `kdm1.c37 = 10`, `c38` caja, `c39` folio (lo que ya usa `[CSU.30]`) | Todas con su ticket |
| **Factura global `U-D-6`** (y `U-D-7`) | **En cada renglón de su detalle**: `kdm2.c19 = 'D'`, `c20 = 10`, `c21` caja, `c22` folio del ticket. La cabecera de la global y la del ticket no traen nada | Una global de Yurécuaro del 17-dic: 2,686 renglones |

**Cobertura de un día** (tickets del 15-dic, revisados el 18): en Yurécuaro, 319 de 320 tickets en la global; en la sucursal 05, 180 de 197; en La Piedad Abastos (03, con el convertidor), 655 en la global y 741 convertidos en `U-D-12`. **Ningún ticket quedó sin comprobante.**

**Ningún ticket se timbra dos veces:** de 2,063 `U-D-5` (20-nov al 17-dic, todas las sucursales), **0** tienen su ticket también en una global: Kepler lo saca de la global. ⚠️ **Corregido el 2026-12-18 (medición de la sesión de finanzas):** 130 de 11,430 `U-D-12` vivas desde el 20-nov tienen su ticket también en una global `U-D-6`. **Ninguna la escribió el convertidor de la Suite** (ninguna está en `finance.ticket_invoice_kepler_writes`, ni por folio ni por sucursal, caja y folio): las capturaron personas en Kepler, que lo permite (18 capturistas distintos, en las 8 sucursales). No dejan saldo en la cartera ni tienen cobros aplicados: no es doble timbre ni doble cobro; a lo más, la venta del ticket aparece en dos documentos de Kepler. Esta línea decía antes que «el convertidor no debía tocarlos»: atribuía mal el origen.

**Los datos del cliente, contra el testigo del SAT** (el último CFDI de ingreso emitido a cada RFC en 30 días, `fiscal.cfdis`, 565 RFC):

| Dato | En Kepler | Igual al CFDI |
|---|---|---|
| Razón social | `kdfe33m1.c35` | **549 de 562** (97.7 %): ✅ es la razón social |
| Régimen | `kdfe33m1.c39` | 556 de 562 (98.9 %) |
| Uso | `kdfe33m1.c38` | 525 de 562 (93.4 %): cambia de una factura a otra |
| CP fiscal | `kdud.c27` | El del CFDI está entre los de la ficha en 545 de 563 (96.8 %); **25 RFC tienen CP distintos según la sucursal** |

**Lo que cambia para R1:** los datos que ya tenemos de un RFC salen **de su último CFDI timbrado** (`fiscal.cfdis`: `receptor_nombre`, `receptor_domicilio`, `receptor_regimen`), que el SAT ya validó, y no de la ficha de Kepler, que puede traer otro CP según la sucursal. `kdfe33m1` queda de respaldo para la razón social. `fiscal.cfdis` llega al 17-dic: su carga continua es un riesgo que R1 mide.

### R1 · cómo se parte (sesión de la caja, 2026-12-18, «empiézalo ya» de Edgar)

| # | Qué | Estado |
|---|---|---|
| R1a | **El código en la caja.** Al cobrar, la caja genera el código (16 bytes al azar, 22 caracteres) y anota en `ticket_cerrado` sólo su huella (`factura_token_sha256`), con la misma pieza que sella el libro (`huella.ts`: WebCrypto o JavaScript puro sin https). El código en claro vive en la pantalla para el QR de ese ticket; el QR no sale mientras `URL_FACTURA_PUBLICA` sea nula. Sin índice todavía: 76 eventos en `pos_events`; el índice entra con la tabla de pedidos (R1c), porque una migración que sólo crea un índice frena el despliegue | ✅ en prod (`5addcbf1a`): la caja anota la huella en cada ticket de práctica desde el 2026-12-18 |
| R1b | **La consulta pública** `GET /api/commercial/factura/:código` (`pos-factura-publica*.ts`): busca por la HUELLA del código; responde sólo sucursal (por nombre), fecha, total y `practica` o `por_confirmar` (S4); el tenant lo fija el servidor (`FACTURA_PUBLICA_TENANT_ID`, luego `DEFAULT_TENANT_ID`, luego Mega Dulces, como los demás procesos sin sesión, S6); la forma se revisa antes de buscar y «no existe», «aún no llega» y «no es un código» dan el mismo mensaje (S1, S2); `@Public()` con 10 por minuto (S3). `por_confirmar` queda hasta que R0 diga si Kepler ya lo tiene | ✅ en prod (`ef92a326c`): medido el 2026-12-18, un código inexistente y uno mal formado dan el mismo 404 con el mismo mensaje (S1, S2). El camino con un código real lo prueba `pos-factura-publica.it.spec.ts` en el CI; en prod no se miró |
| R1c | **El pedido** `POST /api/commercial/factura/:código`: tabla `commercial.pos_factura_pedidos`, uno por ticket (único por su evento `ticket_cerrado`, no por folio, porque el folio de la caja todavía se repite), y `pos_factura_consultas_rfc` (los RFC probados por código, en huella). Sin RFC, a nombre del cliente del ticket; con sólo el RFC, con su **último CFDI vigente** (`fiscal.cfdis`, lo medido en R0); con los cinco datos, con los catálogos del SAT de Alta de clientes, **sacados a `catalogos-sat.ts`** para que los dos usen los mismos (ley 9; Alta de clientes llama a la pieza nueva y sus 154 pruebas siguen igual). Aviso aceptado antes de guardar (S9), vence el día siguiente (D4 b), 3 RFC por código (S3), la respuesta nunca repite los datos (S4); 3 envíos por minuto. La migración se validó en prod como tablas temporales que se revierten | ✅ en prod (`98165b78b`; migración aplicada el 2026-12-18, lote 1509, con su prueba negativa) |
| R1d | **La página** `/factura/t/:código`, tipo `captura`, con `diseno` y `auditoria-diseno` y el aviso de privacidad (S9, S12). Dueño: la sesión de la caja (Edgar, 2026-12-18). En `apps/view`, al tope y sin sesión como `/deposito/:token` (`factura` en `RUTAS_PUBLICAS`). Pide lo mínimo de §4b: con el cliente en el ticket, un botón; si no, el RFC; si ese RFC no ha facturado, los cinco datos con los catálogos del SAT de Alta de clientes (`GET …/:código/catalogos`, sólo con un código válido); «Recordar en este teléfono» guarda los datos en el teléfono, nunca en la liga. `noindex` y `no-referrer`; el título sin datos; el código nunca se muestra ni se guarda. Medido: el registro de uso guarda el patrón de la ruta (`:codigo`), no el código. ⚠️ **El aviso de privacidad es un BORRADOR** (D7 espera el texto de Jurídico): por eso el QR sigue sin imprimirse (`URL_FACTURA_PUBLICA` nula) | 🔨 en código |
| R1d.2 | **«Guardar mis datos para mis próximas compras», con el celular** (Edgar, 2026-12-19: «que se muestre opción de guardar sus datos para futuras compras y agregue el número de teléfono»). Una sola casilla (reemplaza a «Recordar en este teléfono»): guarda en el teléfono y pide el registro; al marcarla se pide el celular (10 dígitos de México, se acepta como lo teclean). Queda en el pedido (`registrar`, `celular`; migración 20261219114247 con sus dos restricciones); sin la casilla el celular no se guarda (S11). Decisiones tomadas por defecto y anunciadas: el alta NO es automática desde la página (la confirma la sucursal en R2/R3, D3 b); la caja buscará por una huella del celular, no por el número (paso 4); sin «mandarme tickets por WhatsApp» hasta que exista (T5); sin código por SMS en la primera entrega. El aviso de privacidad (borrador) ya menciona el celular: Jurídico (D7) | 🔨 en código | la sucursal ve en su bandeja (R2) quién pidió registrarse, y la caja lo encuentra por su celular |
| R1e | **El convertidor** se salta los tickets con pedido abierto, y el pedido vence (D4 b) | ⏸️ no aplica todavía (medido el 2026-12-18): el convertidor (`libs/finance/.../tickets-sin-factura.*`) lee sólo tickets de Kepler y no toca `commercial.pos_events`; los tickets con QR salen de la caja de la Suite, que es de práctica y no llega a Kepler. Entra como condición de D0: cuando la caja venda en real, el convertidor se salta el ticket con pedido abierto (`pos_factura_pedidos` abierto y `vence_at` futuro). El vencimiento ya está en R1c |
| R2a | **La bandeja de la sucursal**, «Facturas pedidas» en Tienda (D2 a, tipo bandeja). Arriba lo que pide algo (un folio que no cuadra, luego lo que vence primero); «Atender» abre los datos para facturar en Kepler, cada uno con su botón de copiar, y quién pidió registrarse con su celular. Quien factura da el **folio fiscal (UUID)** del CFDI que timbró: la bandeja propone los CFDI vigentes emitidos a ese RFC desde que llegó el pedido («Es ésta»), o se pega. **El estado lo deriva el testigo** (`fiscal.cfdis`, por su índice único): por facturar, esperando al SAT, facturada, revisa el folio (otro RFC o cancelada) o venció; nunca un clic. El folio va a `commercial.pos_factura_pedido_cfdis` (sólo insertar; corregir es dar otro; un CFDI no sirve para dos pedidos; migración 20261219115738). Medido: 467,086 folios del testigo, todos en mayúsculas y únicos. Llave nueva `STORE_POS_FACTURA_ATENDER` | 🔨 en código; llave repartida a cajero y encargado de tienda (Edgar, 2026-12-20; migración 20261220150243) | con la llave repartida, una sucursal atiende un pedido de práctica y el SAT lo confirma |
| R2b | «Registrar cliente» desde la bandeja: el pedido con `registrar` entra a Alta de clientes con sus datos (R3, D3 b). **Un clic**: la bandeja arma la solicitud con lo que el cliente ya capturó (RFC, razón social, régimen, uso, CP, correo y el celular como primer teléfono de la ficha) y la manda al alta que ya existe (`POST commercial/customer-onboarding`, ley 9): su revisión, sus duplicados en Kepler y su alta en Kepler con interruptor siguen siendo de Alta de clientes. Cajero y encargado de tienda ya tenían `COMMERCIAL_ALTA_CLIENTES` (medido en prod); escribir en Kepler sigue siendo de `…_KEPLER`. Un pedido de práctica o con RFC genérico no ofrece el botón. La bandeja liga cada pedido con la solicitud más reciente de su RFC que no esté cancelada y la muestra en vez del botón («Registro ALC-… : falta darlo de alta en Kepler», «Ya es cliente de Kepler (clave …)»). Si el RFC ya es cliente de Kepler, el alta lo frena y la bandeja dice que no hace falta registrarlo otra vez. Origen de la solicitud: `manual` (no hay origen «factura por QR»; el folio del ticket va en sus comentarios) | 🧪 | R3 |
| R3b | **La caja encuentra al cliente por su celular (F5).** La cajera teclea los 10 dígitos como los dicta el cliente (con espacios, guiones o +52) y la caja lo busca entre los clientes de Alta de clientes por la huella del celular (SHA-256 de `celular-v1:` + 10 dígitos), de los teléfonos 1 a 3 de su ficha. El número no sale del servidor ni queda en el equipo: la cajera no ve teléfonos (PDV.CLI). ⚠️ Un celular tiene pocos dígitos: la huella lo saca de la vista, no lo hace irrecuperable. Las huellas bajan aparte (`GET commercial/pos/customers/phone-prints`, la llave de la caja) y se guardan en el equipo; sin ellas, la caja dice que no puede buscar por celular en vez de decir «ninguno». Un celular en dos clientes muestra los dos | 🧪 | R3 |

**Lo que sigue de R0 (C1 → C3):** una función de sólo lectura que, dado (sucursal, caja, folio) de un ticket, diga si existe en Kepler y cuál comprobante lo cubre (`U-D-5`, `U-D-12`, global o ninguno), con el índice que la sostenga en `kdm2` (hoy se busca por la cabecera de la global). Los tickets de la caja de la Suite todavía no llegan a Kepler: se prueba con tickets de Kepler.

## 6. Pruebas (A.3b: en el CI o en una copia, nunca sobre lo vivo)

- **El ticket:** no existe · el total no coincide · ya tiene factura viva · ya entró en la global · se convirtió en
  `U-D-12` mientras el cliente llenaba la página.
- **El pedido:** dos pedidos al mismo ticket (el segundo se rechaza, no se duplica) · el pedido vence · el
  convertidor no toca un ticket con pedido abierto, y sí lo toca cuando vence.
- **Los datos:** RFC inválido · régimen y uso que el catálogo del SAT no admite juntos · razón social que no coincide
  con el RFC (el timbre la rechaza en CFDI 4.0: se valida antes con lo que ya hace Alta de clientes) · CP inexistente.
- **Lo que ya tenemos (§4b):** ticket con cliente registrado (cero campos) · RFC que ya facturó (sólo el RFC, y la
  página no muestra sus datos) · «Mis datos cambiaron» reemplaza lo guardado · el teléfono no recuerda nada si la
  persona no lo marca.
- **El abuso (§4b):** muchos pedidos desde el mismo origen (límite) · un token inventado o de 21 caracteres · «no
  existe» y «aún no llega» dan el mismo mensaje · un cuarto RFC distinto con el mismo token se rechaza · la respuesta no
  trae artículos, cajero ni los datos guardados de un RFC · la base guarda el hash del token, no el token · el registro
  no imprime RFC ni correo · los endpoints públicos no aceptan un `tenant_id` de la petición.
- **La privacidad:** la bandeja sólo muestra los pedidos de su sucursal y a quien tiene la llave de facturar.
- **Simulacro antes de poner el QR:** una semana en la sucursal de R1, con cinco tickets de prueba de personal interno
  (cliente nuevo, cliente que repite, ticket del día anterior, ticket ya facturado, datos con error), con la persona que
  factura usando la bandeja en su equipo.
