# Anexo PDV — La factura que el cliente pide desde el QR del ticket (ficha, sin código)

> Anexo de [`FASE_PDV_PUNTO_DE_VENTA.md`](FASE_PDV_PUNTO_DE_VENTA.md), línea **V3** del plan de valor (§0.1e). Pedido de
> Edgar a través de la sesión «Auditoría del punto de venta», 2026-12-18: la ficha del **camino 2**. El cliente escanea
> el QR, deja sus datos fiscales y quien factura la emite **en Kepler, como hoy**, sin volver a teclearlos. No timbra en
> la Suite ni toca la global (D6 de la fase). El camino 3 (autofactura completa) queda fuera.
>
> **Estado:** ficha para el «sí» de Edgar. **No hay código.** Todo lo medido es de prod, en sólo lectura, el
> 2026-12-18, sobre los 28 días del 20-nov al 17-dic, salvo donde se dice otra fecha.

## La ficha

```
FICHA: Factura pedida por QR
1. Acto:       que quien factura en la sucursal emita en Kepler la factura de un ticket con los datos que el
               cliente dejó desde el QR, sin teclearlos
2. Quién:      el cliente (su celular, sin cuenta) · quien factura en la sucursal (hoy 57 usuarios de Kepler,
               de 3 a 11 por sucursal) · Contabilidad, sólo si el ticket ya entró en la global · Jurídico,
               el aviso de privacidad
3. Cuándo:     sin fecha. Con el QR en el ticket, depende de que la caja de la Suite venda de verdad (D1 y R4 de
               la fase PDV); con el QR fijo en el mostrador (D1 de abajo), sirve con los tickets de Kepler de hoy.
               No es un evento con gente a la vez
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
| **El cliente en la caja de la Suite** (`[PDV.CLI]`) | El ticket guarda clave y RFC del cliente registrado | Al cliente ya registrado no le hace falta el QR: su factura sale del ticket (cuando la caja venda de verdad) |
| **Escritura por DocNew** (CAU) | La Suite da de alta en Kepler un documento que **Kepler timbra** (los cobros `U-A-7`) | Camino para D5 (b): la `U-D-5` sin que nadie la teclee, respetando D6 (timbra Kepler) |
| El emisor CFDI de la Suite | Dormido, 0 timbres (D6) | No se toca |

## 4. Decisiones (de Edgar, con recomendación)

| # | Decisión | Opciones | Recomendación (y por qué) |
|---|---|---|---|
| **D1** | Dónde está el QR | (a) en el ticket de la caja de la Suite · (b) un QR fijo en el mostrador y en la reimpresión del ticket: el cliente teclea sucursal, folio y total del ticket de Kepler | **(b) primero.** (a) no tiene tickets reales hasta que la caja venda (D1 de la fase sin respuesta). Con (b) se mide el uso con los tickets de hoy; folio, total y fecha deben coincidir con el ODS, así que un dato inventado no entra. (a) llega sola con la caja |
| **D2** | Quién recibe el pedido, y dónde | (a) la sucursal del ticket, en una bandeja en Tienda · (b) una persona central | **(a).** Hoy facturan 57 personas de sucursal, el 95.6 % el mismo día. La bandeja avisa al llegar y dice cuántos esperan. El pedido que ya no se puede facturar en sucursal (D4) pasa a Contabilidad |
| **D3** | El cliente nuevo | (a) el pedido sólo trae los datos y quien factura da de alta al cliente en Kepler · (b) el pedido entra a Alta de clientes y la Suite da de alta al cliente en Kepler con el escritor que ya existe | **(b).** Las 1,117 facturas con RFC necesitaron al cliente dado de alta, y ésa es la captura más larga. Usa una pieza que ya existe, con su interruptor |
| **D4** | El ticket que ya está en la global o ya se convirtió en `U-D-12` (§12 R4) | (a) se acepta siempre y va a Contabilidad, que cancela la global (motivo 04) y la reexpide · (b) se acepta el día del ticket y el siguiente; después, el QR dice que se pida en la sucursal | **(b), con el convertidor saltándose los tickets con pedido.** Cubre el 96.8 % de lo que se factura hoy (mismo día o siguiente). Cancelar una global es de Contabilidad y no debe abrirse a cualquiera con un celular. Lo demás sigue como hoy, en el mostrador (R5) |
| **D5** | Quién emite la factura | (a) quien factura, en Kepler, como hoy, con los datos del pedido a la vista · (b) la Suite da de alta la `U-D-5` en Kepler por DocNew y Kepler la timbra | **(a) en la primera entrega y (b) después**, con ensayo fuera de horario y su interruptor (ley 7), como los cobros de CAU. (b) respeta D6: timbra Kepler |
| **D6** | Cómo le llega la factura al cliente | (a) Kepler la manda (si está configurado: **NO MEDIDO**) · (b) la Suite le avisa por correo con la liga | **(b)**, pero hasta arreglar la autenticación de correo del dominio (hoy a Hotmail llega como spam). Antes, la página del QR dice cuándo y por dónde la recibe |
| **D7** | El aviso de privacidad (§12 R9, `[PDV.CLI]` CLI.1) | Un texto propio · el mismo de CLI.1 | **El mismo texto, una sola aprobación de Jurídico.** La página lo muestra antes de enviar; los datos sólo sirven para facturar; nada de fines comerciales sin consentimiento aparte |

**Lo que esta ficha no puede resolver:** el puesto de quien factura en cada sucursal (NO MEDIDO); que el QR no sustituye
facturar en el mostrador al momento (§12 R5); que no se pide la constancia (§12 R6: la página no la exige, sólo la
acepta para leer los datos); el texto legal del aviso (Jurídico).

## 4b. La liga del QR y la seguridad de la página pública

> Encargo de Edgar, relayado por la sesión de la caja el 2026-12-18: *«para diseñar use mucha seguridad ya que estamos
> exponiendo la liga de la empresa, y que use las skills de diseño `diseno` y `auditoria-diseno`»*. La página es
> pública: se llega desde un papel que puede acabar en manos de cualquiera. Esta sección es **propuesta**: entra con la
> firma de D1–D7 y se vuelve a revisar con `auditoria-diseno` antes de R1.

**Dos entradas, una sola página.** Se publica en el dominio público de la Suite (el mismo que ya sirve
`/deposito/:token`, por el túnel). Es **el mismo origen** que la API, así que **no se toca CORS**. Tampoco hace falta
una credencial nueva (ver el formato del ticket de la caja).

| Entrada | Liga | Qué prueba que quien llega tiene el ticket |
|---|---|---|
| **QR fijo** del mostrador y de la reimpresión (D1 b, tickets de Kepler) | `<dominio>/factura`, **sin ningún dato del ticket** | El cliente teclea sucursal (por nombre), folio, fecha y **total al centavo**; los cuatro deben coincidir con el ticket en `kepler_ods` |
| **QR del ticket de la caja de la Suite** (R5) | `<dominio>/factura/t/<token>` | El `token`: **16 bytes al azar** (128 bits) en base64url, 22 caracteres. No se puede adivinar ni recorrer |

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
| S1 | **No se puede recorrer ni adivinar** | Folio + fecha + total al centavo en el QR fijo; 128 bits en el del ticket. Nunca un id consecutivo en la liga |
| S2 | **La respuesta no distingue** «no existe», «no coincide» y «aún no llega» | Un solo mensaje: «No encontramos ese ticket. Si lo acabas de pagar, intenta en unos minutos; si no, pide tu factura en la sucursal». Se revisa además que el tiempo de respuesta tampoco los distinga |
| S3 | **Límites**: por dirección y por ticket | `@Throttle` propio por dirección, más apretado que el global (el molde de `/deposito`: 10 búsquedas y 3 envíos por minuto). **Y por ticket**: 5 intentos fallidos al día sobre la misma sucursal y folio lo bloquean 24 h, para que no se pueda adivinar el total de un folio que se conoce |
| S4 | **Lo que se revela, sólo después de la prueba**, y sólo lo que trae el papel | Sucursal, fecha y total. Nunca los artículos, el cajero, el cliente ni el RFC de otra solicitud. Si el ticket ya tiene solicitud: «Este ticket ya tiene una solicitud de factura», sin mostrar con qué datos |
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
| R0 | **El ticket facturable**, sólo lectura: dados sucursal, caja, folio, total y fecha, dice si existe, si ya tiene factura viva (`U-D-5`, `U-D-12` o global) y cuál. Mide dónde guarda Kepler la razón social, el CP fiscal y el correo del receptor | Facturas de contado, como columna |
| R1 | **La página del QR fijo** (D1 b) y el pedido, único por ticket, con el aviso de privacidad (D7) y las validaciones de Alta de clientes. El convertidor se salta los tickets con pedido abierto; el pedido vence al día siguiente (D4 b). No escribe en Kepler | Una sucursal de las de más volumen (La Piedad Abastos o Zamora Centro), con personal interno primero |
| R2 | **La bandeja de la sucursal** en Tienda (D2 a): el pedido con sus datos para copiar, el estado tomado del testigo (R0), no de un clic | Quien factura en esa sucursal |
| R3 | **El cliente nuevo por Alta de clientes** (D3 b), con su interruptor | La misma sucursal |
| R4 | **La `U-D-5` por DocNew** (D5 b), con ensayo fuera de horario | La misma sucursal, una semana |
| R5 | **El QR en el ticket de la caja** (D1 a), cuando la caja venda de verdad | El piloto de la caja |

## 6. Pruebas (A.3b: en el CI o en una copia, nunca sobre lo vivo)

- **El ticket:** no existe · el total no coincide · ya tiene factura viva · ya entró en la global · se convirtió en
  `U-D-12` mientras el cliente llenaba la página.
- **El pedido:** dos pedidos al mismo ticket (el segundo se rechaza, no se duplica) · el pedido vence · el
  convertidor no toca un ticket con pedido abierto, y sí lo toca cuando vence.
- **Los datos:** RFC inválido · régimen y uso que el catálogo del SAT no admite juntos · razón social que no coincide
  con el RFC (el timbre la rechaza en CFDI 4.0: se valida antes con lo que ya hace Alta de clientes) · CP inexistente.
- **El abuso (§4b):** muchos pedidos desde el mismo origen (límite) · un folio tecleado al azar (no encuentra ticket) ·
  el mismo folio con totales distintos (al quinto fallo se bloquea 24 h) · «no existe», «no coincide» y «aún no llega»
  dan el mismo mensaje · un token inventado o de 21 caracteres · la respuesta no trae artículos, cajero ni el RFC de
  otra solicitud · la base guarda el hash del token, no el token · el registro no imprime RFC ni correo · los endpoints
  públicos no aceptan un `tenant_id` de la petición.
- **La privacidad:** la bandeja sólo muestra los pedidos de su sucursal y a quien tiene la llave de facturar.
- **Simulacro antes de poner el QR:** una semana en la sucursal de R1, con cinco tickets de prueba de personal interno
  (cliente nuevo, cliente que repite, ticket del día anterior, ticket ya facturado, datos con error), con la persona que
  factura usando la bandeja en su equipo.
