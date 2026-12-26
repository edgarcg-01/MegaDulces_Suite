# Propuesta TLS — Telemarketing, de la llamada al embarque, sin abrir Kepler

> **Para Edgar.** Es una propuesta: no abre una fase ni pide código. Pide tu firma a la ficha (§0) y tus respuestas a
> las decisiones (§5). Si la apruebas, el PM le da fila en el estado de las fases, dueño y fecha.
> Escrita el 2026-12-17 a partir de una lectura del repo (código y documentos). **No se consultó producción.** Todo
> lo que dice «en prod» o «prendido» viene de los documentos y se confirma en la rebanada R0.

```
OBJETIVO: que Telemarketing y el almacén hagan cada paso del pedido de Telemarketing en la Suite, y que Kepler
          lo reciba escrito por la Suite.
MÉTRICA:  pasos del pedido de Telemarketing que se capturan en la Suite ÷ pasos totales, por sucursal
          HOY (R0, 2026-12-18, 30 días): 37 % (01 38 % · 06 38 % · 08 33 %) → META: los pasos de R1, al 100 % en la piloto
CAPA TOPE: C4 (escribe en Kepler)
ÁREA:      Comercial (Telemarketing) · Almacén · Logística
DUEÑO:     Desarrollo (D8), en cuanto Edgar lo asigne · fecha de cierre: pendiente
ESTADO:    ⬜ aprobada por Edgar el 2026-12-18; espera su fila en el estado de las fases
```

**Qué significa «dejar Kepler atrás».** Nadie de Telemarketing ni del almacén abre Kepler para estos pasos. Kepler
**sigue** siendo donde quedan los documentos: la factura timbrada, la existencia, el kardex y la contabilidad viven
ahí, y ContPAQi los lee de ahí. La Suite no reemplaza a Kepler; escribe en él por el camino que ya usa: una pieza por
documento, con interruptor por sucursal, tope diario y ensayo en copia (ley 7). **No se escribe con `INSERT` sueltos**:
una captura de Kepler escribe varias tablas a la vez (un pago a proveedor son 8 escrituras,
[`ERP_KEPLER.md` §3.z.5](../../ERP_KEPLER.md)), y saltarse una deja a Kepler descuadrado sin avisar.

---

## 0. Ficha

| | |
|---|---|
| **Acto** | Llevar un pedido de Telemarketing de la cotización hasta el camión sin abrir Kepler |
| **Quién** | Capturista de Telemarketing · Crédito (autoriza) · surtidor · checador · cargador · Logística (unidad, chofer, guía). Cuántas personas por papel: NO MEDIDO |
| **Cuándo** | Sin fecha (la pone el PM). Ninguna rebanada se suelta en la veda de un inventario |
| **Tamaño** | **Grande**: lo usan más de tres papeles y escribe en Kepler (método §A.5) |
| **Datos** | Kepler por el ODS: pedido `U-D-40` con `c27='TELEMARK'` y estatus en `kdm1.c11`; cantidades por etapa en `kdm2.c51–c54`; embarque `U-D-41` con unidad `c83`, chofer `c84` y guía `c86`; factura `U-D-8` ([`ERP_KEPLER.md` §3.y–3.y.3](../../ERP_KEPLER.md)). El chofer casi siempre viene vacío en Kepler (§3.y.1) |
| **Heredado** | Más de veinte piezas que ya escriben en Kepler (§2). Las que toca: COT.7, GP.A, GP.12, alta de cliente y cobro. Choca con la decisión **D26** de la fase GP: la salida por embarque sigue en Kepler |
| **Decisiones** | D1–D9 (§5). Las que frenan: D1 (alcance de la autorización), D6 (la copia de Kepler) y D2 (reabrir D26, sólo para R5) |
| **Rebanadas** | R0 medir → R1 prender lo hecho → R2 seguimiento → R3 decodificar → R4 cancelar → R5 salida por embarque → R6 devoluciones (§3) |
| **Pruebas** | Por rebanada, en la copia de Kepler (D6). Escenarios: el mismo pedido movido en Kepler y en la Suite a la vez · corte de red a mitad de una escritura · repetir el envío (no duplica) · pedido cancelado en Kepler a medio camino · interruptor apagado en medio. Simulacro con gente en la sucursal piloto antes de prender |
| **Firma de Edgar** | **Sí**, 2026-12-18. Respuestas transmitidas por Desarrollo; falta pegar aquí el mensaje original |

---

## 1. Qué problema resuelve

Hoy un pedido de Telemarketing se captura en dos lugares. La Suite ya cotiza, manda el pedido, autoriza, surte,
checa y carga. Pero los pasos que la Suite no escribe en Kepler (o que escribe con el interruptor apagado) se vuelven
a teclear en Kepler. Así se trabaja doble, y los dos sistemas pueden decir cosas distintas del mismo pedido. La
pantalla de Checar ya lo enseña: avisa de pedidos que llegaron checados en Kepler sin pasar por la Suite.

## 2. Qué ya existe

Leído en el código el 2026-12-17. «Prendido» sale de los documentos y lo confirma R0.

| Paso | Pieza que ya escribe en Kepler | Estado según los documentos |
|---|---|---|
| Cotización → pedido `U-D-40` | `libs/commercial/src/lib/commercial-quotes/kepler-pedido-tlmk-sink.adapter.ts` (COT.7) | Prendido en las 9 sucursales, sin tope (R0, 2026-12-18; el doc de COT.7 decía 4 y tope 1) |
| Autorizar (`c11` CREADO→AUTORIZADO) | `libs/finance/src/lib/customer-ledger/autorizacion-pedidos.*` (GP.A) | Primera autorización real el 2026-11-24 |
| Surtido, checado, embarcado (sólo el estatus) | `libs/commercial/src/lib/commercial-picking/kepler-pedido-{surtido,checado,embarcado}*` (GP.12) | Construido, **apagado**; nunca ha escrito en un Kepler real ([anexo ST §14](FASE_GP_ANEXO_SURTIDO_TLMK_2026-12-09.md)) |
| Alta de cliente | `libs/commercial/src/lib/customer-onboarding/kepler-cliente-sink.adapter.ts` | Construido; prendido: NO MEDIDO |
| Cobro de la factura (`U-A-7`, `U-A-5`) | `libs/finance/src/lib/customer-ledger/kepler-cobro-sink.adapter.ts` (CC.33, CB.103) | Ensayado en real el 2026-11-27 |
| Ajuste del saldo de una factura | `libs/finance/src/lib/customer-ledger/kepler-ajuste-abono-sink.adapter.ts` (GP.R.3) | Construido |
| Seguimiento del pedido hasta la factura (sólo lee) | `quote-tracking.service.ts` + `apps/view/src/app/modules/televenta/components/quote-tracking.component.ts` (GP.9.1) | Construido; sin validación con Telemarketing: NO MEDIDO |
| Logística toma el viaje de Kepler sin recapturarlo (sólo lee) | «Nuevo embarque» (EMB.12) | 🧪 según el tracker |
| La hoja de ruta del chofer | Guía de reparto (EMB.56) | 🔨 según el tracker |

**Lo que está escrito y espera el «sí» de Edgar** (tracker, 2026-12-15; ficha en el [anexo ST §14.2–14.4](FASE_GP_ANEXO_SURTIDO_TLMK_2026-12-09.md)):
GP.12.6 reintento automático de los estatus pendientes hacia Kepler (D-K5) · GP.12.7 escribir los pedidos con
diferencias, midiendo antes con `database/scripts/foto-estatus-pedido.js` · GP.ST.17 y GP.ST.18 checar y cargar con
cortes de señal (llave por escaneo). **R1 no se prende sin GP.12.6**: sin reintento, un estatus que no llegó a Kepler
se queda sin llegar.

**Lo que no existe:**

| Paso | Qué hay hoy | Molde que se puede seguir |
|---|---|---|
| Salida por embarque `U-D-41` (saca inventario, pone la guía) | Nada; D26 la deja en Kepler | El estatus EMBARCADO (GP.12.5) y el clonado de documentos del pago (`kepler-pago-sink.adapter.ts`) |
| Asignar unidad, chofer y guía en Kepler | Nada; el pedido de Telemarketing **vacía** `c83`, `c84` y `c86` al crearse (`kepler-pedido-tlmk-sink.adapter.ts:104`) | Va con la salida por embarque |
| Cancelar o modificar un pedido que ya está en Kepler | La Suite lo rechaza: «se cancela allá, no aquí» (`commercial-quotes.service.ts:1467`) | Cancelar OC (PQ.110) y requisición (KR.7) desde la Suite |
| Devolución o nota de crédito de Telemarketing | Las devoluciones de preventa (MCP.72) **leen** la nota de Kepler; no la escriben | Ampliar MCP.72 |
| Factura fiscal timbrada | Sólo la factura **no fiscal** (CSU.39) | Fuera de alcance (D3) |

## 3. Rebanadas

Cada una recorre C0→C4, se ensaya en la copia de Kepler (D6) y la usa su papel antes de abrir la siguiente.

| # | Qué entrega | Quién la usa primero | Código nuevo | Depende de |
|---|---|---|---|---|
| **R0** | **Medir HOY**, sólo lectura: por paso y por sucursal, cuántos pedidos de Telemarketing de los últimos 30 días movió la Suite y cuántos Kepler. Qué interruptores están prendidos. Si el catálogo de choferes trae filas en el ODS | PM | Una consulta | — |
| **R1** | **Prender lo hecho** en la sucursal piloto, en el orden del [anexo ST §14.1](FASE_GP_ANEXO_SURTIDO_TLMK_2026-12-09.md): estatus de surtido, checado y embarcado. COT.7 sin tope y en más sucursales. Alta de cliente | Surtidor, checador, cargador, Telemarketing | Poco (GP.12.6) | D1, D4, D6, permisos GP.12.0e, GP.12.6 |
| **R2** | **El seguimiento** (GP.9.1) validado con Telemarketing: dónde va su pedido sin preguntarle al almacén | Telemarketing | Poco | R1 |
| **R3** | **Decodificar**, sólo lectura, qué escribe Kepler en: salida por embarque, asignación de transporte, cancelación de pedido y nota de crédito sobre factura. Cada una queda en `ERP_KEPLER.md` como la §3.z.5 | — | No | — |
| **R4** | **Cancelar o modificar** un pedido desde la Suite | Telemarketing, Crédito | Sí | R3, D1 |
| **R5** | **Salida por embarque** con unidad, chofer y guía desde la Suite | Logística | Sí | R3, **D2** |
| **R6** | **Devoluciones de Telemarketing** (ampliar MCP.72) | Telemarketing, Crédito | Sí | R3 |

### Lo que midió R0 (2026-12-18)

Script: `database/scripts/medir-tls-r0.js` (sólo lee, se niega fuera de prod). Pedidos de Telemarketing de los últimos
30 días, sin cancelados; sólo aparecen las sucursales 01, 06 y 08. Paso hecho en la Suite ÷ pedidos que llegaron a ese
paso en Kepler:

| Sucursal | Alta | Autorizar | Surtir | Checar | Cargar |
|---|---|---|---|---|---|
| 01 | 99.8 % | 84.6 % | 0.4 % | 0 % | 0 % |
| 06 | 99.8 % | 83.4 % | 0 % | 0 % | 0 % |
| 08 | 83.0 % | 75.4 % | 0 % | 0 % | 0 % |

- **La oficina ya trabaja en la Suite; el almacén no.** Alta y autorización ya pasan casi todas por la Suite. Surtir,
  checar y cargar se hacen en Kepler: en la 01, 3 pedidos se surtieron en la Suite y ninguno se checó ni se cargó ahí.
- ⛔ **Esto cambia R1.** Prender los interruptores de estatus no mueve la métrica si nadie surte en la Suite: el
  problema de R1 es que el almacén **use** Surtir, Checar y Cargar para Telemarketing, y luego que eso llegue a Kepler.
- Los interruptores de surtido, checado y embarcado ya existen **sólo para la 01**, apagados y con tope 1. Las tres
  bandejas están vacías: la Suite nunca ha intentado escribir esos estatus.
- El cobro (`cobro`) está apagado en las 9 sucursales.
- El catálogo de choferes del ODS tiene filas en las 9 sucursales: R5 puede elegir chofer de una lista.
- **Lo que no afirma:** alta se empareja por sucursal y folio, sin serie. Y un pedido surtido en la Suite que no
  guardó su folio de Kepler no se cuenta. Las dos cosas pueden mover algunos puntos, no el 0 % del almacén.

### Lo que dijo el almacén de la 01 (2026-12-18)

Cuestionario de cinco preguntas al almacén; lo transmitió Desarrollo.

- **Ven el pedido en la Suite, pero lo mueven en Kepler**: ahí le ponen AUTORIZADO, luego SURTIDO, y así cada paso.
- Una persona sí llegó a surtir en la Suite (son los 3 pedidos de R0).
- Lo más lento hoy: **checar y embarcar**.
- Lo que quieren hacer en la Suite: cotizaciones, traspasos, surtido, checado y embarque.

**La causa:** surtir en la Suite es trabajo doble, porque la Suite no le pasa el estatus a Kepler y hay que volver a
ponerlo allá. Por eso nadie la usa. **R1 sí es prender la escritura de GP.12**, pero en este orden:

1. **Ensayar** surtido, checado y embarcado con el paquete `ops/prod/ensayo-estatus-pedido-kepler/` (2026-12-18). Corre
   los adaptadores reales de GP.12, con las sentencias sobre copias temporales de la cabecera y los renglones, y su
   COMMIT se vuelve ROLLBACK: no escribe en `md.*` y no timbra (las copias no llevan los disparadores de Kepler).
   Probado en local contra un Kepler de imitación, con las pruebas negativas. Tiene que correr **desde `md`**, porque
   Kepler sólo acepta a `kepler_push` desde ahí (así se ensayaron los otros 12 escritores; la autorización, el
   2026-11-24 en la 08). Lo corre quien tiene el maestro de `kepler_push` y la llave de `md`: Edgar o el PM. Los
   `*.ensayo.spec.ts` de vitest no sirven para esto: desde una laptop no hay conexión a Kepler. ⬜ Falta que Edgar
   diga si este ensayo cuenta como la «prueba local» de D6 o si espera la copia de `md_01`.
2. **Los permisos de GP.12.0e** aplicados por el PM (el ensayo dice si ya están).
3. **GP.12.6**, el reintento automático: con el almacén ya usando la Suite, un estatus que no llega no puede esperar a
   que alguien apriete «Reintentar».
4. **Prender en la 01** surtido → checado → embarcado, uno por uno, con tope 1 y subiéndolo. El embarcado exige que
   el checado lo haya escrito la Suite (`porQueNoSeEmbarca`), así que el orden no se puede saltar.
5. **Simulacro** con el almacén de la 01 antes de pedirles que dejen de mover el estatus en Kepler.

**Lo que esto no resuelve:** embarcar sigue necesitando Kepler para la salida por embarque (`U-D-41`, con unidad,
chofer y guía), porque D26 la deja allá. Embarcar es una de las dos cosas que más les duelen, así que **D2 se vuelve
urgente**: con «sin límite» (D1), la recomendación cambia a reabrir D26 en cuanto R3 la decodifique. Los traspasos no
son de Telemarketing: van en su propio frente (el interruptor `traspaso` ya está prendido en las 9 sucursales, con
tope 5).

R0 a R3 no escriben ningún documento nuevo en Kepler. R1 prende lo que ya existe y sólo le suma el reintento de GP.12.6. El riesgo crece de R4 en adelante.

## 4. Qué NO incluye

- **La factura fiscal timbrada**: se queda en Kepler (D3).
- **El pago de viaje** (comisión y viáticos) como solicitud y comprobación de gasto en Kepler. Las dos mitades
  existen: «Pagos de viaje» (EMB) calcula; PGP.122 y PGP.123 escriben la solicitud y la comprobación. Conectarlas es
  del frente de Logística (D7).
- **La app del chofer** (VJ), la entrega con firma y el flete: tienen su fase.
- **Preventa y venta de sucursal**: sólo Telemarketing.

## 5. Decisiones de Edgar

| # | Pregunta | Opciones | Recomiendo | Por qué |
|---|---|---|---|---|
| **D1** | ¿Qué abarca la autorización para escribir en Kepler? | a) por escrito, por documento y sucursal · b) general | **a)** | Cada documento es otro riesgo: un estatus no es lo mismo que una salida que mueve inventario |
| | ✅ **Edgar (2026-12-18): b) sin límite de alcance.** «Dejar Kepler atrás y usar sólo la Suite para todo Mega Dulces.» | | | Lo que no cambia es **cómo** se escribe: cada documento con su pieza, interruptor por sucursal, tope y ensayo (ley 7). Sin límite de alcance no quiere decir sin ensayo |
| **D2** | ¿Se reabre D26 para que la Suite haga la salida por embarque (R5)? | a) no, hasta que R1 lleve un mes estable y R3 esté decodificada · b) sí, ya | **a)** | Mueve inventario y de ahí sale la factura; el estatus todavía no se ha escrito nunca en real |
| **D3** | ¿La factura fiscal se queda en Kepler? | a) sí · b) la Suite la arma | **a)** | Es lo fiscal; no se gana nada si el resto no está estable |
| **D4** | ¿Qué sucursal es el piloto? | a) 01, como dice el anexo ST §14.1 · b) otra | **a)** | El orden de encendido ya está escrito para la 01 |
| **D5** | Si la Suite falla a media jornada, ¿se puede volver a Kepler ese día? | a) sí, con el paso a paso ensayado · b) no | **a)** | Sin regreso, una falla de la Suite detiene el almacén |
| **D6** | ¿Contra qué Kepler se ensaya? Es la **D-K2** del anexo ST, todavía abierta | a) una copia levantada por Sistemas · b) ROLLBACK sobre el vivo | **a)** | El 14-dic, un recorrido **a mano** por las pantallas del Kepler vivo de la 01 dejó una factura timbrada (anexo ST, D-K2). No fue un ensayo: ningún ensayo con ROLLBACK ha timbrado nada |
| | ✅ **Edgar (2026-12-18): pruebas locales, sin timbrar nada.** | | | Por aclarar: de dónde sale la copia local de Kepler (respaldo de qué sucursal, quién lo da). «Local» es una base de prueba, **no** levantar el backend (Nunca 3): se ejerce con pruebas contra la base, como los `*.ensayo.spec.ts` |
| **D7** | ¿El pago de viaje en Kepler va aquí o en el frente de Logística? | a) Logística · b) aquí | **a)** | Es otro papel y otro dinero; este frente es el pedido |
| **D8** | Dueño y fecha de cierre | — | — | Sin dueño no pasa a 🔨 |
| | ✅ **Edgar (2026-12-18): lo lleva Desarrollo, si él lo asigna.** Fecha de cierre: pendiente | | | |
| **D9** | Una vez prendida una sucursal, ¿qué pasa si alguien mueve el pedido en Kepler? | a) la Suite no escribe encima, avisa y lo manda a «por revisar» · b) se prohíbe en Kepler | **a)** | Kepler no se puede bloquear desde afuera; la Suite sí puede negarse a pisar |

## 6. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| No hay copia de Kepler para ensayar | Edgar / Sistemas | D-K2 abierta | D6 |
| Permisos por columna para escribir estatus | PM | GP.12.0e sin correr en prod | Que el PM corra `ops/prod/kepler-grants/gp120e_estatus_pedido.sql` |
| No sabemos qué escribe Kepler en la salida por embarque ni en la cancelación | Desarrollo | Sin decodificar | R3 |
| Doble captura en la transición | Encargado de la sucursal | La gente sigue usando Kepler por costumbre | D9 y el aviso que ya existe en Checar |
| Los documentos se contradicen con el código | Desarrollo | El anexo ST y la fase SU dicen «sin código» para piezas de GP.12 que sí existen | Corregirlos en R0, antes de que alguien planee sobre ellos |
| Piezas sólo en una máquina local | Desarrollo | MCP.72 (molde de R6) no está en `origin/main` | Subirlo por su PR |

## 7. Definición de Terminado

- [ ] **1.** Métrica remedida en la sucursal piloto, antes y después
- [ ] **2.** Cada capa verificada o declarada NO MEDIDA
- [ ] **3.** Cada escritura ejercida contra la copia de Kepler con lo que manda la pantalla; escenarios de §0 simulados; simulacro con gente aprobado
- [ ] **4.** Cada compuerta nueva rota a propósito una vez
- [ ] **5.** Primitivos compartidos en `libs/` o como deuda con nombre
- [ ] **6.** Tracker, log y estado de las fases al día
- [ ] **7.** En prod, y Telemarketing y el almacén de la piloto ya no abren Kepler para estos pasos
- [ ] **8.** Ninguna advertencia abierta sin candado o firma

## 8. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-17 | Propuesta escrita a partir de una lectura del repo (Kepler, logística, Telemarketing y surtido). Sin código, sin consultar prod | Desarrollo, Claude |
| 2026-12-17 | Se agregan EMB.12 y EMB.56 a lo que existe, GP.12.6/12.7 y GP.ST.17/18 como pendientes de firma (R1 depende de GP.12.6), y la contradicción entre documentos y código como riesgo | Desarrollo, Claude |
| 2026-12-18 | Edgar: sí a la ficha · D1 sin límite de alcance · D6 pruebas locales sin timbrar · D8 lo lleva Desarrollo. Sin contestar: D2–D5, D7, D9 y la fecha de cierre | Edgar, vía Desarrollo |
| 2026-12-18 | ✅ R0 medido en prod (sólo lectura): 37 % de los pasos en la Suite. La oficina sí (alta y autorización); el almacén no (surtir, checar y cargar ≈ 0 %). R1 se replantea: primero que el almacén use la Suite | Desarrollo, Claude |
| 2026-12-18 | Cuestionario al almacén de la 01: ven el pedido en la Suite y mueven el estatus en Kepler; lo más lento es checar y embarcar. Causa: trabajo doble. R1 queda como ensayo → permisos → GP.12.6 → prender en orden → simulacro. D2 sube de prioridad | Desarrollo, Claude |
| 2026-12-18 | GP.12.6 en código (commit local): reintento por evento, no por reloj, por la regla «ningún cron». Hueco encontrado: un pedido cuyo checado sigue pendiente al terminar la carga no entra a EMBARCADO | Desarrollo, Claude |
| 2026-12-18 | Edgar dice que sí al ensayo (copias temporales + ROLLBACK desde `md`) como la prueba sin timbrar de D6. Desde la máquina de Desarrollo no se puede correr: no está el maestro y `md` no acepta su llave. Lo corren Edgar o el PM | Edgar, vía Desarrollo |
| 2026-12-18 | Hueco del embarcado cerrado (commit local): un pedido cuyo checado llegó tarde a Kepler también embarca, en la misma vuelta que escribe su checado. Simulación contra Postgres real, 4 de 4 | Desarrollo, Claude |
| 2026-12-18 | Paquete de ensayo `ops/prod/ensayo-estatus-pedido-kepler/` para surtido, checado y embarcado (copias temporales + ROLLBACK, sin credenciales), probado en local con sus pruebas negativas; lo corre en `md` quien tiene el maestro. Se corrige D6: la factura timbrada del 14-dic salió de un recorrido a mano, no de un ensayo | Desarrollo, Claude |
