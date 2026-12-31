# Fase CAU — Cobranza automática: de la factura al siguiente pedido sin que nadie capture

> El método que la gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> Nace del pedido de Edgar del 2026-12-12: *«necesito agilizar el proceso de la recepción de sus pagos»*. Las
> decisiones D1–D7 las firmó ese mismo día (*«sigamos tu recomendación»*).

```
OBJETIVO: que el pago de un cliente de crédito se registre y se timbre en Kepler solo, y que su siguiente pedido pase sin supervisión
MÉTRICA:  cobros CFDI (U-A-7) de la 01, 06 y 08 registrados sin captura de una persona
          — HOY: 0 de 1,023 (capturados del 12-nov al 11-dic, medido el 2026-12-12)
          → META: en la 06, todos los depósitos con referencia de cliente y factura exacta, registrados por la Suite
            el mismo día que llega la descarga del banco · fecha: la pone el dueño
          Segunda métrica — días del pago a su cobro en Kepler: HOY mediana 1, p90 3 (mismo corte); 352 de 1,023 el mismo día
CAPA TOPE: C4
ÁREA:      Finanzas
DUEÑO:     Edgar y Claude (2026-12-12)
ESTADO:    🔨 (R1)
```

Medido en `pg-prod` (`system_identifier` 7688376744939610156), rol `edgar`, sólo lectura: `kepler_ods.kdm1`, cobros
`U-A-7` no cancelados de la 01, 06 y 08, por fecha de captura (`c68`); los días son `c68 − c9` (captura menos fecha
de pago que teclea la persona). Ninguno lleva capturista `SUITE`: la única alta de la Suite (`08/U-A-7/0000671`,
11-dic) salió con el usuario `07` de una persona, y por eso no se distingue (ver R1).

---

## 0. Ficha

| | |
|---|---|
| **Acto** | Registrar en Kepler, sin captura, el cobro timbrado de un depósito de cliente de crédito. |
| **Quién** | Crédito y Cobranza (`credito_cobranza`, 2 personas, computadora de oficina): deja de capturar los casos claros y atiende sólo lo que la Suite no puede decidir · Tesorería: sube la descarga del banco a hora fija (D1) · el cliente: recibe su factura con liga y referencia, paga, y escoge qué facturas paga (D3) · Crédito: recibe el aviso de cada pedido que pasó solo (ya existe, `[GP.A.3.c]`) |
| **Cuándo** | Uso diario, sin evento con gente a la vez (sin veda). Piloto en la 06 (D7). Nada contra el puerto 1801 de Kepler en horario hábil (regla de `[CC.40]` R2). |
| **Tamaño** | **Grande.** Dos papeles o más · escribe dinero y timbra ante el SAT · cambia la cartera, el Cuadre 3 vías y la autorización de pedidos, que otras piezas leen · escribe en Kepler · manda mensajes a clientes (hacia afuera) |
| **Datos** | Depósito = `finance.bank_statement_lines` (liga exacta `'banco:'‖line_key`) · cliente = referencia `sucursal + código` (D2) contra `kdud` de la **misma** sucursal · factura = `analytics.customer_receivables_current` · cobro y timbre = Kepler, por su propia alta (`libKDoc.DocNew`) · importes **con impuestos**: la factura PPD lleva IVA y el cobro es el total · fecha del pago = la del banco, que va al complemento · testigo = lo que hoy teclea la capturista (`kdm1.c10`, `kdm5`) |
| **Heredado** | Fase CC: `[CC.31]` facturas que cuadran · `[CC.38]` la bandeja del banco (R1 sombra, R2 clic) · `[CC.40]` el alta por `DocNew`, ya timbró una vez y dejó la factura en cero · `cancelarCobroSinTimbre`. Fase CXC: cartera por evento, enlace personal del cliente (`[CC.20]`), mensaje y PDF del estado de cuenta (`[CXC.47]`). Fase GP: autorización de pedidos por evento (`[GP.A.3]`, encendida, sólo TELEMARK) y su aviso. **Choques:** CC.38 arranca con un clic; aquí el clic es sólo la etapa de prueba y la meta es sin clic · el enlace de `[CC.20]` es por cliente; la referencia por facturas (D3) es nueva · la cartera se publica por `customer_receivables_current`: la autorización se entera del cobro sólo cuando la cola la recalcula |
| **Decisiones** | D1–D7 (§4), firmadas el 2026-12-12. **No resuelve:** el depósito en efectivo sin referencia (el banco no dice quién depositó), la transferencia sin ordenante (sólo BBAJIO lo trae), el pago de más (va a saldo a favor y lo atiende una persona), ni la CLABE por cliente (producto del banco, D1) |
| **Rebanadas** | R1 cobro automático en la 06 → R2 la descarga diaria → R3 la factura sale con su liga y su referencia → R4 un pago, varias facturas → R5 el recordatorio por atraso → R6 el pase automático más allá de telemarketing (§3) |
| **Pruebas** | §3, por rebanada. Simulacro: R1 una semana **en sombra** en la 06 contra lo que teclea la capturista, antes de cualquier escritura sin clic |
| **Firma de Edgar** | Decisiones D1–D7: 2026-12-12. Dueño, fecha de cierre y el orden de las rebanadas: **pendiente** |

---

## 1. Qué problema resuelve

- **Una persona captura cada cobro.** Del 12-nov al 11-dic, los 1,023 cobros CFDI de la 01, 06 y 08 los tecleó
  alguien; la mediana es un día entre el pago y su captura, y uno de cada diez espera tres días o más.
- **Mientras el cobro no está en Kepler, el cliente sigue debiendo** para la Suite y para Kepler: su siguiente
  pedido se detiene por deuda aunque ya haya pagado. El motor de autorización ya re-decide cuando la cartera
  cambia (`[GP.A.3.a]`, disparo `cartera_sucia`): lo que falta es que la cartera cambie a tiempo.
- **El SAT**: un pago de factura PPD sin complemento timbrado deja la factura abierta (`[CC.22]`). El complemento se
  emite a más tardar el día 5 del mes siguiente; un cobro atrasado en diciembre se vuelve problema fiscal en enero.

---

## 2. Qué NO incluye

- **Escribir en las tablas de Kepler para el cobro.** Se probó dos veces y no timbra (`[CC.38]` R0): el cobro sale
  sólo por la alta de Kepler (`DocNew`), que guarda y timbra de un tirón.
- **El depósito en efectivo sin referencia y la transferencia sin ordenante**: siguen en la bandeja «A mano» de
  `[CC.38]`, con la ayuda de `[CC.31]`.
- **Repartir por el historial de referencias**: apuntó al cliente equivocado 12 veces en 74 (`[CC.38]`).
- **WhatsApp a clientes**: espera ADR-006 (Meta exige plantillas aprobadas para escribir primero). R3 y R5 salen
  por correo.
- **Un cron.** Todo disparo es un evento (Edgar, 2026-11-10: «ningún cron»); el único que depende del calendario,
  el recordatorio por atraso, se cuelga de un evento que ya existe (D5).
- **Cobrar el pago de más**: el sobrante queda como saldo a favor y lo decide una persona.

---

## 3. Las rebanadas, cada una C0 → C4

### R1 — Cobro automático de los casos claros en la 06

Es `[CC.38]` R1–R3 llevado al final: de la sombra al clic, y del clic a sin clic.

| # | Capa | Item | Estado | Verificado contra |
|---|---|---|---|---|
| CAU.1.1 | C0 | **Usuario de Kepler sólo para la Suite** en la 06 (y la 08), con los permisos mínimos del alta y la cancelación de cobros. Es la **marca**: hoy el alta de la Suite sale como `07` y no se distingue de una persona | ⬜ | `kdm1.c67` del primer cobro escrito con él |
| CAU.1.2 | C1 | La propuesta (cliente por referencia o RFC, factura `exacta`, forma de pago) como **función pura**: [`propuesta-cobro.ts`](../../../libs/finance/src/lib/bank/cobros-clientes/propuesta-cobro.ts) | ✅ | 22 pruebas propias con sus negativas (código de otro cliente, misma clave con factura exacta en dos bases, RFC genérico, RFC de dos cuentas, forma de pago ambigua); rota a propósito una vez, rojo verificado. Sombra retroactiva: abajo. **Cerrado 2026-12-17 con su testigo, Kepler:** en la sombra del 15-nov al 15-dic, 17 propuestas con el mismo cliente y la misma factura que tecleó la persona (CAU.1.5), y la primera alta real de la Suite (Morelia Abastos, 16-dic) quedó escrita con su folio en Kepler |
| CAU.1.3 | C2 | Interruptor por sucursal y por acto («cobro CFDI desde el banco»), nace apagado · llave de idempotencia = renglón del banco · se relee Kepler justo antes de `DocNew` · respuesta ilegible = **incierto**, se verifica antes de repetir | ✅ 2026-12-17: las cuatro piezas en prod y ejercidas, con dos altas reales de la Suite (Morelia Abastos 0000754 el 16-dic y Canindo 0001113 el 17-dic, las dos timbradas) y ninguna doble en la bitácora | 2026-12-14, primera rebanada: **C0** la bitácora `finance.bank_customer_payment_kepler_writes` (un renglón por depósito, mismo corte que la de terminal) y la llave `FINANCE_BANK_COBRO_CLIENTE_REGISTRAR` a `credito_cobranza` (D4 de `[CC.38]`); **C1** [`peticion-alta.ts`](../../../libs/finance/src/lib/bank/cobros-clientes/peticion-alta.ts), de la propuesta lista a la petición de alta, con 10 pruebas y su mutante en rojo. Lo medido para armarla: la sesión de Kepler escucha en el mismo servidor que su Postgres (el host sale de `KEPLER_PUSH_URL_<NN>`); 7 de cada 10 depósitos no traen hora y entonces va la hora del alta, como la persona (inferido: las horas tecleadas se reparten por la jornada); ⚠️ la forma `03` se niega hasta medir su texto en Kepler fuera de horario. **Segunda rebanada (C2), mismo día:** el motor [`registrar-cobro.motor.ts`](../../../libs/finance/src/lib/bank/cobros-clientes/registrar-cobro.motor.ts) (busca en Kepler antes de reclamar → reclama → `DocNew` → guarda; doble clic `ya_estaba`, dos a la vez `ocupado`, respuesta ilegible `en_duda` y la vuelta siguiente verifica antes de repetir) con 20 pruebas y dos mutantes en rojo; `POST finance/bank/cobros-clientes/:line_key/registrar` con la llave, la propuesta recalculada por el servidor y `{ ensayo: true }` sin `DocNew`; una conexión a Kepler por clic; la prueba de base `test-newdb-cau13-alta-cobros-clientes.js` (corre en el CI). Las dos llaves de la sesión (`KEPLER_COBRO_ROL`, `KEPLER_COBRO_NOMBRE`) ya están en el secreto y en su maestro. Medido en prod, sólo lectura: las 6 listas del 1 al 14-dic se recalculan igual por depósito y en las 6 se resuelven la clave del banco y el nombre de la sucursal; 3 (efectivo) arman su petición y 3 (transferencia) se detienen en la `03`. **Tercera rebanada (C3), mismo día:** en Bancos › «Cobros de clientes», el panel de un depósito listo que Kepler no tiene ofrece un solo botón, «Registrar en Kepler», si el servidor lo marca `registrable` (sucursal con el interruptor encendido y forma de pago medida) y la persona tiene la llave; si no, una línea dice por qué. Confirmación de una línea, se deshabilita al primer clic y la respuesta queda en su renglón con el folio; la columna «En Kepler» dice lo que registró la Suite aunque el ODS aún no lo vea. 7 pruebas del servidor (`conRegistro` y las sucursales encendidas, todas las del secreto) y 8 de la vista, con tres mutantes en rojo. Una auditoría de un agente nuevo sobre la pantalla entera halló 3 defectos que frenaban (el reintento de un alta sin confirmar con la confirmación de siempre, un error de red que decía «vuelve a intentar» cuando pudo haber timbrado, el motivo del servidor pintado tal cual) y 6 a corregir; arreglados con su prueba. El tipo de pantalla no se declara aquí: la ruta es `finanzas-bancos.component.ts`, que hospeda 14 vistas de tipos distintos (cierre, conciliación, bandejas) y sigue en `check-tipo-pantalla.deuda.json`; declararla `bandeja` por esta vista sería falso, y partir Bancos es un rediseño aparte. Hoy no aparece en ninguna sucursal: el interruptor está apagado en todas. **Ensayo en la 06 (2026-12-15, 09:25, en horario por decisión de Edgar):** desde `md` en un pod de un solo uso con la imagen del `worker` (ya no hay Docker en `md`), con la credencial leída del secreto dentro de `md` (no pasa por la sesión): los cuatro turnos contestaron y el formulario coincide con el preparado; `DocNew` no se mandó. Verificado después: el último cobro de la 06 sigue en el folio que había (el previsto no existe) y el 1801 siguió contestando. Antes, el escritor se negó dos veces y con razón: a una factura con saldo de un centavo (Kepler no la ofrece abierta) y a un cliente con régimen `612`. ⚠️⚠️ **El armador sólo conoce el régimen `616`** (el único medido en un alta real); el régimen no está en el ODS, sólo lo da `GetDatosCliente`. Sonda de sólo lectura sobre 8 clientes de la 06 con factura sin pagos: 2 son `616`, 2 son `612` y 4 llegan **sin régimen y sin la factura** (por medir por qué). **Resuelto el mismo día:** Kepler saca esas descripciones de sus catálogos SAT (`md.kdfe33satrf` y `md.kdfe33satfopg`), que `kepler_push` no puede leer pero el ODS replica (19 regímenes y 22 formas, iguales en las nueve bases); lo medido (`616`, `01` y `03`) coincide letra por letra. Desde `02a4b35cc` el régimen y la forma de pago se leen de ahí y ya no hay lista en el código; una clave ausente, vacía o sin descripción se sigue negando (pruebas negativas, mutante en rojo; la consulta probada en prod con el rol de la app). **Segundo ensayo en la 06 (11:25):** un cliente `612` en efectivo y otro `612` con transferencia (`03`): los dos `ensayada`, sin `DocNew`; el folio que sigue no se movió y el 1801 siguió arriba. ⚠️ El ensayo no manda `DocNew`: que Kepler acepte una transferencia y un `612` sólo lo prueba la primera alta real. **Los 4 «sin régimen ni factura», medido:** sus facturas son `U-D-13` (crédito no fiscal) y `U-D-12` (contado no fiscal), sin los campos del CFDI y de clientes sin CP fiscal; el cobro CFDI (`U-A-7`) sólo salda la `U-D-8` (8,357 de 8,357 aplicaciones, seis sucursales), y las no fiscales se cobran con `U-A-5`. Desde `4813494cd` una factura exacta que no es `U-D-8` va a mano con su motivo («La factura no es fiscal») y la petición del alta lo vuelve a negar; con dos meses de prod, ningún renglón de la bandeja cambia. **Validación visual (2026-12-15, en el navegador de Edgar, ancho de celular, diciembre):** la línea de alcance dice «Hoy se registran a mano en Kepler, en todas las sucursales»; los 6 que se registrarían solos dicen «Ya registrado igual en Kepler» con su folio, y su panel muestra el cobro de la persona y no ofrece botón; «A mano · 52» lista cada depósito con su motivo. ⚠️ El botón «Registrar en Kepler» y su confirmación **no se vieron**: piden una sucursal encendida y un depósito que Kepler no tenga. **La 06 encendida (2026-12-15, orden de Edgar):** `KEPLER_COBRO_CFDI_BANCO_ESCRITURA_06=encendida` agregada al secreto `kepler-push` con `patch` (110 → 111 llaves, ninguna perdida) y anotada en su maestro; la `api` se reinició por turnos (2 réplicas, sin corte) y los dos pods nuevos la leen. Antes de encender: prod ya servía el catálogo y el arreglo de las no fiscales; 13 personas alcanzan la llave por las tres vías (`credito_cobranza` y `superadmin`); la bitácora, en 0 filas. La pantalla dice ahora «Se registran desde aquí en Canindo; en las demás sucursales, a mano en Kepler». Ese día no había depósito de la 06 por registrar (el único listo ya estaba en Kepler). Para apagar: quitar la llave del secreto y reiniciar la `api`. Falta: ver el botón y su confirmación en el primer depósito que lo pida, y revisar esa primera alta contra Kepler y el SAT. **La 08 encendida (2026-12-16, ~09:10, orden de Edgar):** misma maniobra que la 06 (`patch` del secreto, su maestro, reinicio de la `api`); los pods nuevos la leen y la bandeja dice `registro_activo` = 06 y 08. Ese día no había depósito de la 08 por registrar. **La 01, pendiente:** Edgar también la pidió; va primero el ensayo fuera de horario (la regla del 1801), con uno de los dos depósitos del 15-dic de un cliente de la 01 que Kepler aún no tiene, y si sale `ensayada` se enciende igual | ensayo en la 06 fuera de horario; doble envío y reintento no duplican |
| CAU.1.4a | C2 | La lectura de la bandeja, **en sombra**: `GET finance/bank/cobros-clientes` ([`cobros-clientes.service.ts`](../../../libs/finance/src/lib/bank/cobros-clientes/cobros-clientes.service.ts)). Para cada depósito, la propuesta con el saldo que la factura tenía ese día y, si está lista, el cobro de Kepler que la atestigua (`coincide` · `otra_factura` · `otro_cliente` · `sin_cobro`). Sólo lee, con `FINANCE_BANK_VER`; máximo 62 días | 🧪 | 2026-12-14, contra prod en sólo lectura con la consulta y el armado del servicio: la misma cifra de la sombra del 12-dic (9 listas, 9 coinciden) en unos 2 s; la semana del 7 al 14, 5 listas y 5 coinciden. Prueba negativa del testigo, rota a propósito: 2 en rojo |
| CAU.1.4 | C3 | Bancos › «Cobros de clientes» (ficha de pantalla en `[CC.38]`; en R1 es tipo `lista`, sin botón, porque es la semana en sombra): arriba lo que Kepler registró distinto, luego «se registrarían solos» y «a mano» con su motivo; cada cliente por su nombre (`kdud.c3` de su sucursal); los que no traen clave ni RFC se cuentan en palabras. «Registrados sin timbre» llega con CAU.1.3 | ✅ | **Miré en prod el 2026-12-17** (sesión de Edgar, diciembre): 15 de 1,757 depósitos se registrarían solos y Kepler no dice otra cosa en ninguno; 12 ya en Kepler, entre ellos los dos que registró la Suite sin clic («Registrado por la Suite», Morelia Abastos 16-dic y Canindo 17-dic); los 3 de Padre Hidalgo, «Nadie lo ha registrado en Kepler» (la 01 sigue apagada); 55 a mano; cada cliente por nombre y sucursal; los que no traen clave ni RFC, contados en una línea. 2026-12-14: `check:pantalla` 0 fallas, `ngc` de la app entera sin errores; 5 pruebas de la vista y 1 del nombre en el armado (sin nombre, `null`, nunca la clave). Prod en sólo lectura, la consulta y el armado del servicio: del 1 al 14-dic, 1,375 depósitos, 6 listos y los 6 iguales a lo tecleado, 33 a mano (31 con nombre); la ventana de la sombra sigue en 9 de 9 y la lectura de cuentas en las mismas 25,231 filas. La validación visual que faltaba es la de arriba |
| CAU.1.5 | C4 | Una semana **en sombra** (0 propuestas distintas de lo tecleado) → una semana **con clic** (0 dobles, 0 mal aplicados) → **sin clic** en la 06 | ✅ 2026-12-17: la sombra se cumplió (abajo); la semana con clic se saltó por decisión firmada de Edgar (CAU.1.8, 2026-12-16), y el automático lleva dos altas reales timbradas sin dobles ni mal aplicadas. 🔨 (histórico) **La sombra se cumple, pero casi no hay a quién aplicarla** (medido el 2026-12-15 con la bandeja de prod, del 15-nov al 15-dic). De 3,099 depósitos, la Suite propone **9**; en los 9 Kepler registró lo mismo (0 con otra factura, 0 con otro cliente, 0 sin cobro). Sólo **1** es de la 06, y ya lo había registrado la persona, así que hoy no hay nada que registrar con clic. A mano: 58 sin factura exacta, 12 por un RFC que no identifica, 8 por la forma de pago y 1 por un código desconocido. Todos los demás no traen referencia. La semana con clic espera a CAU.3.5 (la referencia en la factura impresa). **Los 21 que no son «sin factura exacta», revisados uno por uno:** 9 son de un RFC de persona que Kepler también tiene en «depósito por identificar», 1 de un RFC con dos cuentas en la misma sucursal (en otro cliente pasa lo mismo) y 1 de un RFC sin cuenta: bien a mano. Las 8 de forma de pago son dos textos del banco que no se leían: «Abono Interbancario» ya se lee como `03` (1 cobro en Kepler desde septiembre, capturado `03`); «Abono por cobranza» (ventanilla con referencia, 7 casos) la persona lo capturó `01` en 15 de 15 cobros desde septiembre, y aunque puede ser cheque, **Edgar decidió el 2026-12-15 que se registra como `01`**. Con las dos, la Suite propondría 17 en el mes en vez de 9. **Medido en prod con `e54f9a282` (2026-12-15, mismo periodo):** 17 propuestas, 3 de la 06, 0 a mano por forma de pago; en las 17 Kepler tiene el mismo cliente y la misma factura. En forma de pago coinciden 16: en la otra (08, 27-nov) el banco dice «SPEI Recibido», la Suite propone `03` y la persona capturó `01`; el siguiente depósito del mismo cliente, también SPEI, lo capturó `03`. El testigo de la bandeja comparaba cliente y factura, no forma de pago, y esa diferencia salía como «coincide»: desde el mismo día es `otra_forma_de_pago` y sale arriba, en «Kepler dice otra cosa», con la forma de cada lado. | lo que teclea la capturista; el Cuadre 3 vías con la marca del usuario Suite |
| CAU.1.6 | C4 | Aviso de cobro de la Suite **sin timbre** a las 48 h, a Crédito y Tesorería | 🔨 rebanada 1 en prod (`5124ecd48`, 2026-12-15): se cuenta al leer, sin cron. Un alta `escrito` de la bitácora sin su nodo de pago (`kdfe33pagm1`) en el ODS a las 48 h, y que Kepler no canceló, sale arriba de Bancos › Cobros de clientes («Registrados sin timbre») y en la campana de quien tiene `FINANCE_BANK_COBRO_CLIENTE_SIN_TIMBRE` (credito_cobranza, tesoreria y superadmin: 14 personas, que deben volver a entrar). La consulta se probó en prod como `app_runtime`, en sólo lectura: un cobro timbrado, uno cancelado y uno inexistente dieron lo esperado. Mutantes: quitar el filtro de timbrado o el de 48 h da rojo. **Rebanada 2, el botón para cancelar desde la Suite: en espera del primer caso real** (decisión de Edgar, 2026-12-15). `cancelarCobroSinTimbre` de CC.38 no sirve aquí: exige capturista `SUITE` y póliza 102/115, y lo de CAU lo escribe Kepler por `DocNew`. La salida es `ValidaDocCancel` → `DocCancel`, sin medir. Desde noviembre, ningún cobro de `DocNew` ha quedado sin timbre, así que no hay con qué ensayar. Con el primer caso se mide `DocCancel` (capturando la cancelación que haga una persona en Kepler) y se arma el botón; mientras tanto, el aviso dice que se cancele en Kepler. | prueba negativa con un cobro de prueba sin UUID |
| CAU.1.7 | C3 | **Los pagos del banco en Crédito**: el detalle del cliente muestra sus depósitos de 30 días y registra el cobro en Kepler con un clic, sin ir a Bancos | ✅ 2026-12-17: las tres rebanadas en prod y miradas; el «no se enciende todavía» de la tercera quedó superado por CAU.1.8 (encendido en Canindo y Morelia Abastos con tope 50). 🔨 (histórico) 2026-12-16, orden de Edgar («la menor cantidad de clics y de interfaces»). Lo medido antes de ubicarla (`ui_usage`, 26 días): `credito_cobranza` abrió el detalle del cliente ~1,300 veces y la bandeja de Bancos › Cobros de clientes **ninguna** (sólo `superadmin`). **C2:** `GET finance/bank/cobros-clientes/cliente/:sucursal/:cliente` con `FINANCE_BANK_VER` (que `credito_cobranza` ya tiene, igual que la de registrar): la misma propuesta, testigo y registro que la bandeja, leída sólo de lo que toca al cliente (depósitos con su código o su RFC, las fichas de los códigos y RFC que esos depósitos traen, los cobros de Kepler de esos importes): la bandeja entera tarda de 3 a 5 s y el detalle se abre a cada rato. Sin recorte, las consultas de la bandeja quedan iguales. **C3:** una pieza arriba de las facturas: primero lo que Kepler dice distinto, luego lo que falta registrar (con «Registrar en Kepler» si está encendida la sucursal y la persona tiene la llave; si no, por qué va a mano), luego lo que va a mano con su motivo; lo que ya está en Kepler sólo se cuenta. Las palabras son las de Bancos (mismas funciones). Sin llave de Bancos no se muestra. 8 pruebas de la vista (mutante en rojo: 4 de 8) y 6 de la API. **Miré en prod (`b15ae5216`, 2026-12-16):** la paridad contra la bandeja de los mismos 30 días, cuenta por cuenta, con lo que manda la pantalla (propuesta, motivo, testigo, registrable, bloqueo, factura, forma de pago, registro y folio de Kepler): **401 de 401 cuentas iguales** (749 renglones); el detalle tarda ~0.4 s contra ~2.6 s de la bandeja. En pantalla, el detalle de un cliente de Padre Hidalgo muestra sus dos depósitos del 15-dic justo arriba de las dos facturas que saldan («En Padre Hidalgo se registra a mano en Kepler», porque la 01 sigue apagada), uno a mano con su motivo y uno ya en Kepler contado. El renglón a mano pintaba un «—» suelto: quitado (`1538f6b6a`). El botón «Registrar en Kepler» **no se vio**: hoy ningún depósito de la 06 o la 08 lo pide. **Rebanada 2, mismo día: la lista de Crédito avisa.** Arriba de la lista, una línea con los clientes que tienen pagos del banco que Kepler no tiene igual (30 días), cada uno con su sucursal, su importe y si Kepler dice otra cosa; un clic abre su detalle, donde se registran, y al registrar la línea se vuelve a leer. `GET finance/bank/cobros-clientes/pendientes` es la bandeja contada por cliente: tarda lo que ella (3 a 5 s), así que llega después de la lista, dice «buscando» mientras tanto y no la detiene. Lo que va a mano no se cuenta (la Suite no sabe si ya se aplicó). La regla «ya en Kepler» vive una sola vez en `@megadulces/contracts` (`cobroYaEnKepler`) y una prueba la compara con el tono de Bancos en las 35 combinaciones de testigo y registro. 3 pruebas del servidor (mutante en rojo: 2 de 9) y 2 de la vista. **Miré en prod (`ee9ad99df`):** la línea llega ~5.7 s después de abrir Crédito, con la lista ya pintada; dice 2 clientes (uno de Morelia Abastos con «Kepler dice otra cosa», el SPEI capturado como efectivo del 27-nov, y uno de Padre Hidalgo con 2 depósitos), y un clic abre el detalle con el caso explicado. **Rebanada 3, mismo día: sin clic, construido y APAGADO.** Edgar aprobó «que la Suite registre sola, sin clic». Sin reloj: la subida del estado de cuenta, cuando entran abonos, emite `cobros_clientes_banco` dentro de su transacción (sólo si lo guardado se confirma), y un oyente del worker (`CobrosClientesSinClicAvisoService`, el patrón de compras con tarjeta) corre una pasada: los depósitos listos de los últimos 7 días, registrables, que Kepler no tiene y que la Suite nunca intentó, de sucursales con `KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_<NN>=encendida` (además del de escritura). Uno por uno, por el mismo motor del botón (busca en Kepler antes de reclamar; la bitácora por renglón no duplica); lo rechazado o en duda no se reintenta solo; lo que no alcance queda con su botón en Crédito y la pasada siguiente lo vuelve a ver. Late en `cron_runs` (`cobros_clientes_sin_clic`). `DISABLE_COBROS_CLIENTES_SIN_CLIC=true` apaga el oyente. ⚠️ **No se enciende todavía:** el plan (CAU.1.5) pide antes una semana con clic sin dobles ni mal aplicados, y hasta hoy la Suite no ha registrado ningún cobro con clic. Se enciende por sucursal cuando la primera alta real se revise contra Kepler y el SAT; al encenderlo se reinician la `api` **y el `worker`** (el worker lee el mismo secreto y sólo lo relee al arrancar). 7 pruebas (el interruptor, los candidatos, la pasada, el oyente sólo en el worker), mutante en rojo | la misma lista que la bandeja filtrada por el cliente |
| CAU.1.8 | C2–C3 | **Que «por registrar» se registre solo, con tope, y el apartado «Registrados por la Suite»** | ✅ 2026-12-16, orden de Edgar: «automaticemos el por registrar y que se haga solo · encendámoslo con tope de 50 en todas · agreguemos un apartado de escritas por Suite». **Tope:** `KEPLER_COBRO_CFDI_BANCO_SIN_CLIC_TOPE_DIA` en el secreto (dato, ley 5); cuenta lo que la Suite intentó sola ese día en todas las sucursales, salga como salga; sin la línea o ilegible es 0 y no registra nada solo. Lo que no cabe se queda «por registrar» con su botón. **Apartado:** `GET .../cobros-clientes/escritas?dias=` y `app-cartera-escritas-suite` en Crédito › Cartera, debajo de los pagos por registrar: lo que pide revisión (no entró, en duda, sin timbre a las 48 h) siempre a la vista; lo demás a un clic; cada renglón abre el detalle del cliente. ⚠️ **Advertencia firmada por Edgar el mismo día:** la bitácora estaba en 0 filas — el primer registro real lo hará la Suite sola, sin un registro con clic revisado antes. «En todas» = el automático se enciende en toda sucursal que ya registra (Canindo y Morelia Abastos); las demás necesitan su ensayo fuera de horario y su interruptor de registro antes. 🚀 **En prod el 2026-12-16** (`60c99206d`), encendido en el secreto (tope 50; automático en Canindo y Morelia Abastos). La pasada que corre al arrancar el worker hizo **el primer registro real de la Suite, y fue automático**: Morelia Abastos, U-A-7 0000754; Kepler contestó «timbrado» con UUID, la factura quedó saldada y el depósito salió de «por registrar». ✅ **Cerrado el mismo día, 13:49:** el nodo de timbre (`kdfe33pagm1`) apareció en el ODS y el apartado de Cartera lo pinta «Timbrado» (mirado en la pantalla viva) |
| CAU.1.9 | C1–C2 | **La ficha que manda el cliente se liga sola a su cobro** cuando el banco y Kepler la confirman | ✅ 2026-12-17. **Mirado en prod** (`5d558ed1d`, base en sólo lectura): las tres fichas «por revisar» que el banco confirmaba se ligaron solas la noche del 16 a sus cobros, firmadas `suite:automatica`; el latido `fichas_clientes_liga_automatica` en `ok`, desde el worker; en «Ligadas» dicen «· sola» (`081002718`). 🔨 2026-12-16, orden de Edgar viendo Cobranza › Fichas de clientes: «la liga se tiene que hacer en auto». **Regla:** la del botón «Ligar las N que el banco confirma» (`seLigaSola`): un solo abono del banco que le corresponde, ya conciliado a un cobro de Kepler del MISMO cliente, y ninguna otra ficha que reclame ese abono; nunca una rechazada. La liga es el mismo `ligar`, firmada `suite:automatica`. **Sin reloj:** `FichasLigaAutomaticaService` en el worker escucha los dos avisos que despiertan la conciliación (`bancos_movimientos`, `caja_fuente`) y mira después de su espera más un margen; además `enviar` la intenta al recibir la ficha. Late en `cron_runs` (`fichas_clientes_liga_automatica`); se apaga con `DISABLE_FICHAS_LIGA_AUTOMATICA`. ⚠️ Si la conciliación tarda más que el margen, la ficha se liga en el siguiente aviso. Lo que no se liga solo se queda por revisar con su botón | en prod, las fichas «por revisar» que el banco confirma pasan a «ligadas» sin clic; el testigo es la pestaña «Ligadas» y el latido |

#### Lo medido al arrancar R1: la sombra retroactiva (2026-12-12)

La función de CAU.1.2 corrida sobre **todos** los depósitos de la descarga del 12-nov al 8-dic (2,664), contra lo que
tecleó la persona en Kepler (`kdm1`/`kdm5` y el nodo de pago del complemento, `kdfe33pagm1`: fecha y forma de pago).
Prod, sólo lectura, `system_identifier` 7688376744939610156. El script vive fuera del repo porque lee datos de
clientes. Las facturas vivas en la fecha del depósito se reconstruyen sumando al saldo de hoy las aplicaciones de 3
días antes en adelante: es una aproximación, y por eso esta sombra **no reemplaza** la semana en sombra con la
capturista (CAU.1.5).

| | Depósitos |
|---|---:|
| Propuestos para registrarse solos | **9** — **9 aciertos**: el mismo cliente, la misma factura y la misma fecha de pago que tecleó la persona; **0 errores** |
| A mano: sin código ni RFC que identifique | 2,596 |
| A mano: cliente claro, ninguna factura cuadra sola | 38 |
| A mano: RFC del ordenante de varias cuentas | 15 |
| A mano: cliente y factura claros, el banco no dice si fue efectivo o transferencia («ABONO POR COBRANZA») | 6 |

- ⛔ **Lo que esto cubre hoy es muy poco: 9 de 814 cobros CFDI de la 01, 06 y 08 en la ventana (≈ 1 %)**, uno solo
  en la 06. No se reproduce el 18 % de `[CC.38]`, que partía del cobro (el cliente ya conocido); esta sombra parte
  del banco, como trabajará la Suite. **La palanca no es el código, es la referencia**: casi ningún cliente la pone.
  Eso sube el peso de R3 (la liga con su referencia) y de D2 (pedirla), y baja el de pulir R1.
- ⭐ **La forma de pago sale del banco, y ahí la Suite acierta más que la captura.** El primer alta de la Suite
  (`08/U-A-7/0000671`) fue un depósito **en efectivo** y su complemento dice `01` con la hora del depósito: correcto
  (la nota de `[CC.40]` R3 decía «SPEI» y se corrigió). En la sombra, un cobro que llegó por **SPEI** lo timbró la
  persona como **efectivo (`01`)**: un complemento con la forma de pago equivocada ante el SAT. No se tocó; queda
  para Crédito y Cobranza.
- ⛔ **Los 38 «sin factura exacta» tienen todos facturas vivas en la base `00`** (la concentradora de antes del corte
  del 1-oct) además de la de su sucursal: 28 clientes. Un cobro de la sucursal no puede aplicarse a una factura de
  la `00` (otra base de Kepler). **Quién cobra y dónde se aplica lo que quedó en la `00` es una pregunta abierta.**
- ⛔⛔ **La regla 2 de D3 —«de la más vieja a la más nueva»— coincide con lo que aplicó la persona en 2 de 30 casos**
  (contando sólo la sucursal del cliente), y casi nunca empieza por la misma factura: la persona paga facturas
  recientes, no las más viejas. Parte puede ser la aproximación del saldo (notas de crédito o restos de centavos en
  facturas viejas), pero el patrón es claro. **D3 se vuelve a llevar a Edgar antes de construir R4** (§4).

### R2 — La descarga del banco llega todos los días

Sin esto, «automático» significa «cuando alguien suba el archivo» (hoy, cada 1 a 5 días; un abono tardaba unos 3 en
llegar a la Suite, `[CC.21]`).

| # | Capa | Item | Estado | Verificado contra |
|---|---|---|---|---|
| CAU.2.1 | C0 | Medir el retraso real banco → Suite por cuenta, últimos 30 días | ✅ | 2026-12-14, prod en sólo lectura: fecha del movimiento contra la primera carga del renglón (`bank_statement_lines.created_at`, que no se repite al volver a subir), en **días hábiles**. De 2,949 depósitos de 30 días, el **92 %** llegó a la Suite a más tardar el día hábil siguiente; el peor, a los 5. Las cuentas se cargan casi todos los días hábiles, por la mañana. ⭐ **El «3 días» de `[CC.21]` ya no vale**: en días de calendario la cola larga es el fin de semana (lo del viernes entra el lunes). Lo que queda es el mismo día: un depósito de hoy entra mañana, y eso sólo lo cambia una conexión directa (CAU.2.3) |
| CAU.2.2 | C4 | Una persona y una hora límite para subir la descarga cada día (D6 del [anexo BFU](FASE_CB_ANEXO_BANCO_FUENTE_UNICA.md)) | ⬜ | ⚠️ firma de Edgar con Tesorería |
| CAU.2.3 | C4 | Edgar pregunta al banco por conexión directa y por CLABE o referencia por cliente (D1) | ⬜ | ⚠️ respuesta del banco |
| CAU.2.4 | C3 | «La descarga de hoy no ha llegado» visible en Bancos, por cuenta | ✅ | Ya existía: el aviso de `[CB.59]` arriba del Cierre de Bancos («Faltan descargas del banco: N de M cuentas no llegan a ayer», con el nombre de cada cuenta), con su prueba en `bancos-descargas-aviso.component.spec.ts`. No se construyó otro (ley 9) |

### R3 — La factura sale con su liga y su referencia

| # | Capa | Item | Estado | Verificado contra |
|---|---|---|---|---|
| CAU.3.1 | C0 | Medir cuántos clientes de crédito de la 01, 06 y 08 tienen correo y teléfono utilizables (`kdud.c11`, `kdud.c7`) | ✅ | 2026-12-12, abajo |
| CAU.3.2 | C1 | La referencia `MD` + sucursal + código (D2, D11), con su lector, que acepta lo que el banco deja en el concepto: `referenciaDePago` junto a `leerCodigosDeCliente` | 🧪 | ida y vuelta para `C####`, numéricos y de dos letras, dentro del texto del banco; negativa: un número suelto nunca es cliente (rota a propósito, rojo verificado). Los códigos con espacio o guion no tienen referencia y van a mano |
| CAU.3.5 | C4 | **La línea en la factura impresa de Kepler** (D10), en las facturas de crédito de la 06 primero: *«Para pagar: deposita o transfiere y escribe en la referencia o el concepto: `MD` + sucursal + código de cliente»* (sucursal = `kdm1.c1`, cliente = `kdm1.c10`; para la cuenta `C1001` de la 06, `MD06C1001`) | ⬜ | ⚠️ quien administra el formato de impresión de Kepler; testigo: una factura impresa y el primer depósito que la traiga |
| CAU.3.7 | C3 | **La referencia llega al cliente por lo que Crédito ya le manda** (D2, D10, D11), sin esperar a CAU.3.5: el WhatsApp del estado de cuenta (al cliente y al vendedor) y el PDF del estado de cuenta piden *«escriba en la referencia o el concepto: `MD06C3040`»* (en prod con `f0b0050da`; el bundle servido trae los dos textos), y la página personal del cliente (`/deposito/:token`) la muestra con «Copiar referencia», salvo mientras revisa una ficha. La regla se mudó a contracts (`referenciaDePagoDeCliente`) y `referenciaDePago` de finance la delega: lo que se imprime es lo que el lector del banco lee. Sin saldo, o con un código que no cabe, no se pide ninguna | 🔨 | `estado-cuenta-referencia-de-pago.spec.ts` (ida y vuelta impresión → `leerCodigosDeCliente`, negativa de códigos que no caben; la del PDF, rota a propósito, rojo verificado) y `estado-cuenta-mensaje.referencia.spec.ts`. Miré el PDF de prod de un cliente con saldo el 2026-12-17: la referencia salía, pero al final de la página 2, después de las pagadas; con `272e46ff9` va enseguida de las abiertas, la nota ya no pide el comprobante a quien escribió su referencia y la flecha de cada abono deja de salir como cuadro vacío (`estado-cuenta-orden-del-pago.spec.ts`, rojo contra main verificado). Testigo pendiente: el primer depósito que traiga la referencia |
| CAU.3.6 | C0 | **La credencial de Kepler de la Suite en el secreto `kepler-push` de prod** (D12): llaves `KEPLER_COBRO_USUARIO` y `KEPLER_COBRO_CONTRASENA`, agregadas con `kubectl patch` (nunca recrear el secreto: borra llaves que sólo viven ahí) | ✅ | 2026-12-14: las dos llaves están en el secreto y en el archivo maestro; el usuario y la contraseña se compararon en `md` sin imprimir su valor. Pendiente aparte, fuera de horario: el endurecimiento del clúster que guarda el secreto (lo lleva Edgar) |

#### Lo medido para R3 (2026-12-12, prod, sólo lectura)

Las 555 cuentas con factura viva de la 01, 06 y 08:

| | 01 | 06 | 08 | Total |
|---|---:|---:|---:|---:|
| Cuentas | 301 | 108 | 146 | 555 |
| Con correo válido | 65 | **9** | **2** | 76 (14 %) |
| Con teléfono de 10 dígitos | 112 | **11** | 96 | 219 (39 %) |
| Con código numérico, no `C####` (todas «cliente final») | 166 | 8 | 42 | 216 |

- ⛔ **D4 («correo primero») no alcanza**: 14 % de las cuentas, y en la 06 —el piloto— 9 de 108. Por teléfono,
  la 06 tiene 11. **La 06 no tiene canal digital**: ni correo ni teléfono. El único papel que llega al 100 % de los
  clientes es la **factura impresa** que viaja con el pedido (la imprime Kepler, no la Suite). D4 se vuelve a llevar
  a Edgar (D9).
- ⛔ **216 de las 554 cuentas tienen un código numérico** (`25025`), no `C####`: el formato de D2 no los cubre, y
  un número suelto no se puede leer del texto del banco, que trae folios, recibos y cuentas. Hace falta una marca
  fija delante (D10).
| CAU.3.3 | C2 | Al nacer la factura de un cliente de crédito (evento del ODS sobre `kdm1`), el correo con la factura, su liga y su referencia, por **bandeja de salida** en la misma transacción (ley 6), con interruptor por sucursal | ⬜ | ensayo con un correo interno; un reenvío no duplica |
| CAU.3.4 | C3 | En la ficha del cliente: qué se le envió, cuándo y si rebotó | ⬜ | `check:pantalla` |

- **CAU.3.3 medido el 2026-12-18** (prod, sólo lectura, últimos 30 días): sólo Padre Hidalgo, Zamora Abastos y
  Morelia Abastos venden a crédito. Las facturas de crédito de clientes con correo en Kepler son 515 en Padre
  Hidalgo (45 clientes, unas 17 al día), 47 en Zamora Abastos (7 clientes) y **ninguna** en Morelia Abastos.
  ⛔ **El PDF de la factura de Kepler no está en la Suite**: el XML timbrado llega a `fiscal.cfdis` por la descarga
  del SAT con unas 18 horas de retraso, y no hay quien lo convierta en PDF. O sea que el correo «al nacer» sólo
  puede salir **al día siguiente**, con el XML y sin el PDF. El valor que queda es la referencia de pago, que
  ya le llega a los clientes con atraso por el recordatorio (CAU.5) y el estado de cuenta (CAU.3.7). No se
  construye sin el «sí» de Edgar.

### R4 — Un pago, varias facturas

| # | Capa | Item | Estado | Verificado contra |
|---|---|---|---|---|
| CAU.4.1 | C1 | La regla de reparto como **dato con dueño y vigencia** (ley 5): 1) lo que escogió el cliente en su liga; 2) si no, de la más vieja a la más nueva, la última parcial; 3) lo que sobra, a saldo a favor, sin automatizar (D3) | ⬜ Medido el 2026-12-17 en la bandeja (30 días, 31 depósitos «sin factura exacta», 30 con cuenta identificada): **ninguno** es la suma exacta de facturas abiertas, ni de la más vieja hacia adelante ni en ninguna combinación (ni con $1 de tolerancia). 5 son menores que la factura más vieja y 6 pasan de todo lo abierto (probable cobro ya capturado a mano). O sea: automatizar el reparto exacto no resuelve ninguno; sólo la regla 2 con la última parcial alcanzaría los 24 restantes, y ésa es la regla de imputación que confirma el contador (CAU.4.4). **Hallazgo del mismo día:** 26 de esos 31 ya tenían en Kepler un cobro de su cliente por el mismo importe (Crédito ya los había tecleado). Desde `bb3bb5365` la bandeja los dice («Ya está en Kepler», con su folio), los pone al final de «A mano» y no los cuenta como por decidir; Cartera tampoco. Es la misma regla que ya apagaba «Repartir» | lo que aplicó la persona en noviembre; la regla 2 hoy coincide sólo en 49 de 270: **se mide cuánto falla antes de encenderla** |
| CAU.4.2 | C3 | En la liga del cliente: sus facturas abiertas, escoge cuáles paga, y la liga le da la referencia de **ese** pago | ⬜ | prueba con un cliente interno |
| CAU.4.3 | C2 | El alta con varias facturas (un complemento con varios documentos relacionados) por `DocNew` | ⬜ | ensayo en la 06 fuera de horario; el testigo es Kepler |
| CAU.4.4 | — | Confirmar con el contador la regla de imputación del pago (el deudor escoge; si no, cuál) | ⬜ | ⚠️ contador |
| CAU.4.5 | C1–C3 | **Crédito reparte, la Suite timbra**: en el detalle del cliente, el depósito que no cuadra con una sola factura se reparte entre las facturas que escoge la persona (la última puede ser parcial) y la Suite da de alta en Kepler **un** cobro CFDI con todas ellas | 🔨 2026-12-16, elección de Edgar entre tres caminos. **C1–C3 en prod** el mismo día (`1508cd610`, `fb25ec656`, `5fa2b3c62`); falta C4. **Lo que se vio en prod, con la primera versión:** 73 renglones decían «por repartir», casi todos en cuentas del mismo código **sin una sola factura** (el código del banco no trae sucursal: el depósito cae en las nueve, y el cobro previo de Crédito sólo se buscaba en la cuenta mirada), y ninguno llegaba a la lista de Crédito (sólo contaba depósitos «lista»). Arreglado: se ofrece sólo en la cuenta cuyas facturas vivas, fechadas hasta el depósito, alcanzan el importe, y nunca si Kepler tiene el cobro en cualquiera de sus cuentas; la lista dice «N por repartir». Después del arreglo: 6 depósitos en 5 clientes (06 y 08), lista y detalle de acuerdo; el diálogo cuadra al centavo y el monto se lee entero (el campo se salía de su columna). **Lo medido ese día** (30 días, solo lectura): 63 depósitos con cliente claro y sin factura exacta; Crédito ya cobró 53 con un solo cobro, 47 con un abono parcial; «de la más vieja a la más nueva» coincide en 2 de 53, «de la más nueva a la más vieja» en 10 de 53; en 41 Crédito dejó abiertas facturas más viejas a propósito (siguen abiertas); ninguna referencia del banco trae el folio de la factura; la combinación única de facturas completas falla 2 de 7. **Ficha** — *acto:* repartir un depósito entre facturas y timbrar su cobro · *quién:* Crédito (llave `FINANCE_BANK_COBRO_CLIENTE_REGISTRAR`) · *cuándo:* al revisar el detalle del cliente · *tamaño:* grande (escribe en Kepler), dentro de la ficha firmada de la fase · *datos:* la propuesta del servidor (cliente claro: `sin_factura_exacta`, `varias_facturas_exactas`, `varias_cuentas`), las facturas fiscales vivas de ESA cuenta y la forma de pago que dice el banco · *heredado:* el motor, la bitácora y el escritor de CAU.1.3; el armador ya acepta varias facturas y abonos, sólo medido con una · *decisiones:* D3 (lo escoge la persona; la suma es el depósito al centavo; lo que sobra no se automatiza), ninguna nueva · *rebanadas:* C1 la regla pura → C2 el registro con la elección (sin migración: la lista viaja en la evidencia y en `invoice_docto`) → C3 el reparto en el detalle → C4 el ensayo en Canindo fuera de horario y el primero real con una persona de Crédito · *pruebas:* la regla con sus negativas (cuenta ajena, factura no fiscal, de otra cuenta, mayor que su saldo, repetida, suma distinta), el motor con la lista, el armado de Kepler con varias facturas | ensayo sin `DocNew` en Canindo; el testigo es Kepler (`kdm5`: las facturas y montos que escogió la persona) |
| CAU.4.6 | C1–C2 | **La Suite reparte sola** (Edgar, 2026-12-18: «hagámoslo en automático, todo proceso que se pueda automatizar»). La pasada sin clic, después de los depósitos que cuadran, reparte los que no, con el mismo motor, la misma revisión (`repartirCobro`) y el mismo tope. Regla (`repartoAutomatico`): la factura viva que vale exactamente el depósito (la más vieja si hay varias); si no, de la más vieja a la más nueva y la última en parte; sólo fiscales fechadas hasta el depósito. **No reparte** si dos de las cuentas que reconoce el depósito tienen algo por cobrar, si ya se intentó, o si Kepler tiene cualquier cobro de cualquiera de esas cuentas desde 3 días antes del depósito (Crédito pudo capturarlo partido). Ventana de 7 días. Interruptor `KEPLER_COBRO_CFDI_BANCO_REPARTO_SIN_CLIC_<NN>`. Toma la regla 2 de CAU.4.1 sin esperar al contador (CAU.4.4): la decide Edgar. ⛔ **Corrección del mismo día:** la primera versión pedía que el depósito reconociera una sola cuenta, y medido en la bandeja de 30 días los 12 depósitos «sin factura exacta» que esperaban a Crédito reconocían **9 cuentas cada uno** (el mismo código en las nueve sucursales): no habría repartido ninguno. Ahora pide una sola cuenta **con algo por cobrar**, contando sólo las sucursales donde la Suite registra cobros: encendido el 2026-12-18 a las 14:07, la primera pasada no repartió ninguno porque todos esos códigos tienen además remisiones viejas abiertas en CEDIS, y CEDIS tiene remisiones abiertas de 349 clientes con **cero** cobros en Kepler en 120 días (ningún depósito se aplica ahí). De los 6 depósitos de esa semana, 4 los frena un cobro reciente en Kepler (Crédito ya está capturando) y 2 quedan para la Suite. ⛔ **El primer intento real (15:38) se rechazó sin escribir nada**: Kepler no ofreció en el formulario del cobro la factura más vieja, porque está timbrada **PUE** (no lleva complemento de pago; `kdfe33m1.c26`). El motor lee la cartera viva de Kepler antes del alta, así que frenó solo. Ahora la cartera trae el método de pago y el reparto automático no reparte si el cliente debe una factura viva PUE o sin timbre (medido: 7 PUE en 5 clientes y 14 sin timbre en 11): el dinero pudo ser para ella y decide Crédito | 🔨 `7a741dacb`, `623d52bf2`, la regla de CEDIS (`f6c59277b`) y la de PPD: 15 pruebas; 10 mutantes en rojo; la consulta, ejercida con `app_runtime`. Interruptor encendido en las 8 sucursales el 2026-12-18 14:07 | El primer reparto real se revisa contra Kepler (`kdm5`, folio y UUID): el alta con varias facturas (CAU.4.3) nunca se ha hecho |

### R5 — El recordatorio por atraso

**Ficha (2026-12-17, «sí, arranca el recordatorio por correo», Edgar).**
- *Acto:* mandar por correo, al cliente con saldo vencido, su estado de cuenta en PDF con su referencia de pago.
- *Quién:* nadie lo opera. Lo dispara la cartera. Crédito fija la política y lee qué salió.
- *Cuándo:* una vez al día por cuenta como máximo, con el primer aviso de cartera (`cartera_sucia`) después de la
  hora de la política, y sólo si ya corrió el recálculo completo del día. El recálculo completo corre entre las 00:30
  y las 07:00; mandar a esa hora no sirve, de ahí la hora.
- *Tamaño:* mediano. Un papel, sin dinero ni Kepler, pero **sale hacia afuera**: nace apagado por sucursal, y se
  ensaya con todos los envíos desviados a un buzón interno.
- *Datos:*
  - cuentas vencidas de `analytics.customer_receivables_current`;
  - el correo de la ficha de Kepler (`kdud.c11`);
  - el PDF de `[CXC.47]` con su referencia.
  - **Medido el 2026-12-17:** 81 cuentas vencidas con correo válido sin contar la `00` (65 de Padre Hidalgo, 9 de
    Canindo, 2 de Morelia Abastos), 72 correos distintos, 27 de Hotmail. A Hotmail hoy cae en spam: falta DKIM y
    DMARC del dominio.
- *Heredado:* `MAILER_PORT` (SMTP de Google), `EstadoCuentaClienteDocument`, `MiradaAlAviso` y `PgListenService`, y
  `latirCron`.
- *Decisiones:* D5. La política vive en el secreto, como el tope de CAU.1.8, y sin ella no sale nada:
  - interruptor por sucursal;
  - días de atraso mínimos;
  - días entre recordatorios;
  - tope diario;
  - hora desde;
  - buzón de ensayo.
- *Rebanadas:*
  - C0: la bandeja de salida `finance.customer_payment_reminders`, un renglón por cuenta y día.
  - C1: la regla pura.
  - C2: el oyente, el armado y el envío con el PDF adjunto.
  - C3: en el detalle de Cartera, qué se le mandó y cuándo.
  - C4: el ensayo al buzón interno y el encendido por sucursal (Edgar).
- *Pruebas:*
  - la regla con sus negativas: sin correo, sin atraso, enviado hace poco, tope, sucursal apagada y la `00`;
  - un día sin aviso no manda dos al siguiente;
  - repetir la pasada no duplica.

| # | Capa | Item | Estado | Verificado contra |
|---|---|---|---|---|
| CAU.5.1 | C1 | La política (a cuántos días, cada cuánto, tope de envíos) como dato con dueño | 🔨 2026-12-17: `leerPolitica` en [`recordatorio-por-atraso.regla.ts`](../../../libs/finance/src/lib/customer-ledger/recordatorio-por-atraso.regla.ts), del secreto: `CAU_RECORDATORIO_<NN>=encendido`, `_DIAS_VENCIDO`, `_CADA_DIAS`, `_TOPE_DIA`, `_HORA_DESDE`, `_ENSAYO_A`, `_RESPONDER_A`; sin la política completa no sale nada. Sólo cuentas de cliente final, nunca restos de centavos, nunca la `00`, y lo vencido no pasa del saldo neto (los pagos no asignados lo bajan). 15 pruebas, mutante en rojo | ⚠️ los números los fija Crédito y Cobranza (falta) |
| CAU.5.2 | C2 | Se dispara en **la primera corrida del día** de `drain_customer_receivables`, que ya recalcula todo (D5): ningún reloj nuevo | 🔨 2026-12-17: `RecordatorioPorAtrasoService` (worker) escucha `cartera_sucia` y corre con el primer aviso después de la hora, si el recálculo completo de hoy ya está en `analytics.receivables_refresh_runs` (el completo corre de madrugada: mandar a esa hora no sirve). La bandeja `finance.customer_payment_reminders` (migración `20261217142305`): se anota en `pendiente` en una transacción y la llave por cuenta y día impide el doble; cada envío se reclama antes. Las tres consultas de lectura, ejercidas en prod como `app_runtime` en sólo lectura | 6 pruebas del servicio (apagado no toca la base, sin recálculo espera, la segunda pasada no manda otra vez, ensayo al buzón, fallido no se reintenta; mutante en rojo) y `test-newdb-cau5-recordatorios-por-atraso.js` en el CI |
| CAU.5.3 | C2 | El correo con el mensaje y el PDF que ya existen (`[CXC.47]`) | 🔨 2026-12-17: el PDF de Cartera adjunto (`MAILER_PORT` gana `adjuntos`, aditivo) y el texto de `mensajeRecordatorio`: cuánto, desde cuándo y la referencia `MD`. Sale como «Crédito y Cobranza · Mega Dulces». **Ensayo encendido el 2026-12-17** (Edgar: 01, 06 y 08; 3 días de atraso, cada 7 días, tope 50 al día, desde las 9:00; todo a `credito@`, que también recibe las respuestas): la primera pasada anotó 50 y los 50 salieron a `credito@`, ninguno a un cliente y ninguno fallido. **Defecto hallado en el ensayo:** dos pasadas se cruzaron y un renglón salió dos veces (51 envíos para 50). Arreglado en `74698d8cb`: una pasada a la vez y el reclamo gana sólo de `attempts` 0 a 1 (`recordatorio-por-atraso.concurrencia.spec.ts`, 4 pruebas; tres mutantes, cada uno en rojo). **Falta:** que Crédito revise en `credito@` lo que recibiría cada cliente, y el sí de Edgar para quitar `CAU_RECORDATORIO_ENSAYO_A`; antes, el SPF/DKIM del dominio (a Hotmail cae en spam) | lo mismo que hoy se envía a mano |

### R6 — El pase automático más allá de telemarketing

| # | Capa | Item | Estado | Verificado contra |
|---|---|---|---|---|
| CAU.6.1 | — | Se abre **después de un mes estable** de R1 en la 06 (D6) | ⬜ | ⚠️ firma de Edgar al cumplirse el mes |

---

## 4. Decisiones

| # | Decisión | Firmada |
|---|---|---|
| **D1** | Detectar el pago: preguntar al banco por conexión directa y por CLABE o referencia por cliente; mientras, una persona y una hora fija suben la descarga diaria | 2026-12-12 |
| **D2** | La referencia es `sucursal + código de cliente` (el maestro no está sincronizado entre bases), en el concepto de la transferencia y en la ficha; desde la liga, la referencia queda atada a las facturas escogidas | 2026-12-12 |
| **D3** | Reparto: lo que diga el cliente → de la más vieja a la más nueva, la última parcial → lo que sobra a saldo a favor, sin automatizar | 2026-12-12 · ✅ **corregida el mismo día** («tus recomendaciones son acertadas»): el punto 2 se medía en 2 de 30 (R1, sombra), así que **sin elección del cliente el pago va a mano**, y la liga de R3 le pide escoger facturas |
| **D4** | Canal: correo primero; WhatsApp con plantillas cuando se decida ADR-006 | 2026-12-12 |
| **D5** | El recordatorio por atraso se cuelga de la primera corrida del día de la cartera por evento | 2026-12-12 |
| **D6** | El pedido pasa solo sólo en telemarketing (como hoy) hasta un mes estable de R1 | 2026-12-12 |
| **D7** | Piloto: la 06 | 2026-12-12 |
| **D8** | **El orden cambia**: R3 (la factura con su referencia) va antes de terminar R1, y Crédito y Cobranza pide a los clientes su referencia en cada depósito. Sin referencia, R1 cubre ≈ 1 % | 2026-12-12 |
| **D9** | Las facturas vivas en la base `00` (anteriores al corte del 1-oct): quién las cobra y dónde se aplica el pago es un pendiente de Crédito y Cobranza, **fuera de CAU** | 2026-12-12 |
| **D10** | **El canal de R3**, ya que el correo llega al 14 % (6 % en la 06): la referencia **impresa en la factura** de Kepler (llega al 100 %; la cambia quien administra el formato de Kepler) y, donde hay teléfono, WhatsApp cuando se decida ADR-006 | 2026-12-12 |
| **D11** | **La forma de la referencia**, igual para todos: `MD` + sucursal + código (`MD06C1001`, `MD0825025`); el lector sigue aceptando el `C####` suelto que ya usan algunos | 2026-12-12 |
| **D12** | **El usuario de Kepler de la Suite es, por ahora, el `07`** (Edgar, 2026-12-12), guardado en el secreto de prod. ⚠️ No reemplaza CAU.1.1: es el usuario de una persona, con permisos de SUPERADMIN, y el Cuadre no distingue lo que escribe la Suite de lo que escribe esa persona | 2026-12-12 |

---

## 5. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| Sin usuario propio de Kepler | ⬜ Sistemas | El alta usa el `07` de una persona (D12), SUPERADMIN y con una contraseña muy corta; el protocolo de Kepler la manda **en claro** por la red de la sucursal en cada mensaje, así que guardarla cifrada protege el disco, no la red | CAU.1.1: usuario propio, contraseña larga, permisos mínimos |
| `DocNew` timbra y no tiene vuelta atrás | dueño de R1 | Un error es un CFDI vivo ante el SAT | interruptor, idempotencia, relectura antes de escribir; la salida es la cancelación de Kepler (`DocCancel`) |
| El servicio de Kepler de la 08 dejó de escuchar ~2 min tras pruebas (2026-12-11) | dueño de R1 | Sesiones colgadas, causa no probada | nada contra el 1801 en horario hábil |
| La descarga llega cuando alguien la sube | Tesorería | Archivo manual | CAU.2.2 y CAU.2.3 |
| No se sabe cuántos clientes tienen correo | dueño de R3 | No medido | CAU.3.1 |

---

## 6. Definición de Terminado

- [ ] 1. Métrica de la cabecera **remedida**, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla; los escenarios de falla **simulados con su control y a escala real**, y el simulacro con gente **aprobado** (método §A.3b)
- [ ] 4. Toda compuerta nueva **rota a propósito una vez**, rojo verificado
- [ ] 5. Todo primitivo genérico en `libs/` compartido **o** deuda con nombre en el tracker
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + estado de las fases del roadmap al día
- [ ] 7. **En prod y ya lo usó la persona que lo va a usar**, o escrito por qué no y qué falta
- [ ] 8. **Ninguna advertencia abierta**: cada NO MEDIDO o riesgo es un candado o una firma de Edgar, y cada lección apunta a su estructura

---

## 7. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-12 | Pedido de Edgar; análisis del flujo contra lo que existe; medido el HOY; D1–D7 firmadas; ficha escrita | Edgar · Claude |
| 2026-12-12 | Edgar firma D10, D11 y D12. CAU.3.2 cubre ya los códigos numéricos (`MD` + sucursal + código). Quedan para Edgar: la línea en la factura de Kepler (CAU.3.5) y la credencial en el secreto de prod (CAU.3.6) | Edgar · Claude |
| 2026-12-12 | Edgar firma D3 corregida, D8 y D9. R3 arranca: CAU.3.1 medido (correo 14 %, teléfono 39 %, la 06 casi sin ninguno; 216 códigos numéricos) y CAU.3.2 (la referencia, 🧪). Quedan D10 (canal) y D11 (forma de la referencia) | Edgar · Claude |
| 2026-12-12 | Dueños: Edgar y Claude («nosotros somos los dueños, arranca»). R1 arranca: CAU.1.2 (propuesta pura, 🧪) y la sombra retroactiva — 9 de 9 aciertos, ≈ 1 % de cobertura; la regla 2 de D3 no se sostiene (2 de 30); facturas vivas en la `00` | Edgar · Claude |
| 2026-12-14 | CAU.3.6 ✅ (la credencial en el secreto de prod), CAU.1.4a 🧪 (la lectura en sombra) y CAU.1.4 🧪: la pestaña Bancos › «Cobros de clientes», sólo lee, con el nombre de cada cliente. Lo que sigue en R1 es la semana en sombra con la capturista (CAU.1.5) y, aparte, la escritura con su interruptor (CAU.1.3). Pendiente de Edgar: quién administra el formato de la factura de Kepler (CAU.3.5) | Claude |
| 2026-12-18 | **Edgar ordena encender todo «para tener información»**, sabiendo que las sucursales nuevas no tenían ensayo ni revisión de su configuración en Kepler y que el correo de prueba llega a Hotmail como spam (escogió «Todo, con correo a clientes»). Encendidos el registro y el registro sin clic en 01, 02, 03, 04, 05 y 07 (ya estaban 06 y 08; la 00 no, porque CEDIS no lleva cartera de clientes), con el mismo tope de 50 al día entre todas. El recordatorio, en 02, 03, 04, 05 y 07, y **sin modo ensayo: va a los clientes**. El puerto 1801 contestó en las 9. Primera pasada, a los 45 s del reinicio: 2 cobros de Padre Hidalgo escritos y timbrados (folios 0001635 y 0001636, con UUID). El recordatorio a clientes **salió el mismo día**, a las 12:21: el ensayo del 18 sólo había usado 21 de los 50 del tope, y los 29 restantes fueron a clientes (24 de Padre Hidalgo, 4 de La Piedad Abastos, 1 de Yurécuaro), todos «enviado» y ninguno a credito@. Cartera ya lo pinta como último contacto («con el estado de cuenta por correo, recordatorio automático»). *Corrección: en un primer momento se dijo que salía hasta el día siguiente* | Edgar · Claude |
| 2026-12-19 | Un depósito de Canindo, cobrado en Kepler por 36 centavos menos, se seguía ofreciendo para repartir: la regla pedía el importe al centavo. Medido: 3 en 30 días, ninguno duplicado. Arreglado (`082905e64`): hasta un peso menos cuenta como el mismo cobro, y el servidor niega el reparto. Edgar pide revisar la nueva función de Crédito y reestructurar sus pantallas: §8, propuesta con D13–D17 por firmar. Edgar agrega el control de depósitos (qué falta depositar, qué ya se depositó, qué falta ligar del banco): medido, sale de la conciliación que ya existe; 70 cobros sin depósito ligado, 53 de ellos a la BB 3660, sin descarga desde el 31-ago (D18) | Edgar · Claude |
| 2026-12-20 | Medido qué pantalla de hoy usa Crédito (§8.3b): casi todo en Cartera y Por autorizar; Sin límite y Depósitos identificados, nadie. Y los pedidos detenidos: casi todos se autorizan a mano y la regla autoriza sola muy pocos, por límites de Kepler que no alcanzan o faltan. Maqueta v3 (Crédito con dos pestañas, seis pantallas) y **Edgar firma D13–D19** como se recomendaron; D19 corrige los límites en Kepler antes de la pantalla. Items CAU.8.1–CAU.8.8 | Edgar · Claude |

---

## 8. La nueva función de Crédito y Cobranza, y sus pantallas (propuesta del 2026-12-19, firmada el 2026-12-20)

> Pedido de Edgar, 2026-12-19: *«con este cambio de cobros automáticos, revisa cuál sería la nueva función de
> crédito y cobranza»*, y *«una re-estructuración de las interfaces»*. Es **grande** (dos papeles, cambia pantallas
> que otros leen y retira pantallas con su llave). **Edgar firmó D13–D19 el 2026-12-20, las siete como se
> recomendaron** (*«sí, firmo D13 a D19 como recomiendas»*), sobre la maqueta versión 3 (§8.4).

### 8.1 Lo medido

`pg-prod`, sólo lectura, los 30 días al 2026-12-19. Cobros = `kdm1` U-A-7 no cancelados; uso = `analytics.ui_usage`
del rol `credito_cobranza` (cuenta llamadas a la API, no pantallas abiertas).

- **Lo automático casi no pesa todavía.** 980 cobros CFDI en Kepler de Padre Hidalgo, Canindo y Morelia Abastos
  (las únicas con cobros de crédito); la Suite registró **4** (0.4 %). Crédito sigue capturando unos 33 al día.
- **El 70 % es efectivo** (692): 227 clientes y 11 vendedores; la mitad salda **varias** facturas en un cobro. Llega
  al banco en depósitos que no dicen de quién son: está fuera de CAU desde el principio (§2).
- **El 30 % es transferencia** (288), y sólo **12** traen el código del cliente en el texto del banco.
- **La Suite pierde la carrera.** De los 141 cobros cuyo depósito sí traía el código, en **97** Crédito lo capturó
  antes de que el depósito llegara a la Suite: la descarga llega al día siguiente del movimiento (tres días después
  de un fin de semana). La Suite lo reconoce como «ya en Kepler» y no lo duplica, pero no le quita trabajo a nadie.
- **El control de depósitos ya existe a medias, y nadie lo ve.** La conciliación del cierre de bancos
  (`finance.bank_recon_matches`) liga cada movimiento del banco con su documento de Kepler, cobros incluidos:
  - **Cobrado y depositado**: 910 de los 980 cobros tienen su depósito ligado.
  - **Cobrado sin depósito ligado**: 70 (56 en efectivo), de 4 a 30 días. **53 son de la cuenta BB 3660**, casi todos
    de Canindo: la cuenta está dada de alta en la Suite pero **su último movimiento es del 31-ago**. O su descarga dejó
    de subirse, o Crédito captura los cobros a una cuenta que ya no recibe depósitos; ninguno de los dos se ve hoy.
  - **Depositado sin documento** («falta ligar»): 485 entradas del banco sin conciliar en 30 días, 333 con más de 3
    días. La mayoría son ventas de tienda, no cobros de clientes; separar la cola de clientes ya lo hace
    Depósitos por identificar (`[CSU.51]`), que tiene **cero** identificaciones desde que existe: sólo está en el
    menú de Telemarketing.
- **El día de Crédito en la Suite** (días con uso, de 30): la ficha del cliente en Cartera, 24 días, unas 45 al día;
  enviar el estado de cuenta por WhatsApp, 24 días, unas 37 al día; cerrar centavos sueltos (Ajuste Abono), 19;
  documentos de venta y guía de cobranza, 18; autorizar pedidos, 5; la bandeja de cobros del banco, **4**.
- ⚠️ **NO MEDIDO**: qué pantalla abre cada quién (el registro es por llamada, no por pantalla), quién de las tres
  personas hace cada tarea y cuánto tiempo le toma. Se mide con ellas antes de la primera rebanada.

### 8.2 La función nueva

> ⭐⭐ **El principio (Edgar, 2026-12-24):** *«hoy no debemos deshacer nada de lo que hace Suite, porque fue un
> complemento de lo que le hace falta a Kepler; sólo debemos reestructurar en base a lo que hoy automatizamos».*
> Lo que Crédito hace en Kepler sigue en Kepler, igual que hoy; nada de lo que ya hace la Suite se quita; las
> pantallas de Crédito en la Suite se reordenan **sólo alrededor de lo automatizado**.
>
> ⭐⭐ **Y cómo (Edgar, el mismo día, sobre la maqueta v4):** *«no está bien estructurado decir “lo que hizo Suite”,
> sino respetar cada módulo pero llevando un control y siempre dejando claro lo que se escribió por Kepler».* No hay una
> pantalla aparte de lo automático: **cada módulo se queda** y lleva arriba su propio control de lo que la Suite
> escribió en Kepler, y **cada renglón dice quién lo escribió** con la misma marca en todos (§8.4, maqueta v5).

**El menú de Crédito y cobranza de Kepler, contra lo que la Suite automatizó** (medido el 2026-12-23):

| Kepler › Crédito y cobranza | Lo que hace la Suite sola | Lo que le queda a Crédito |
|---|---|---|
| Operación › Cobros | registra el cobro (U-A-7) del depósito cuyo cliente sabe, desde el banco (CAU.6) | capturar el resto **después de revisar lo que la Suite ya registró** (§8.9) |
| Operación › Asigna Cargo/Abono | reparte el depósito que paga varias facturas (CAU.4.6) | asignar lo que no cuadra |
| Operación CFDI › Factura de recepción de pago | Kepler timbra el complemento al registrar la Suite el cobro | nada, en lo que registró la Suite |
| Operación CFDI › Autorización de Pedidos | la regla autoriza sola lo que puede; autorizar o regresar desde la Suite se escribe en Kepler (`kdm1.c11`) | decidir lo que la regla detiene |
| Reportes › Estados de cuenta, Guía de cobranza | el recordatorio sale solo por correo a los clientes (CAU.5) | llamar a quien no responde |
| Consultas en pantalla | Cartera y la ficha del cliente las leen del ODS (consulta, no automatización) | — |
| *(no existe en Kepler)* | Depósitos (cobro contra banco) y el aviso de cobro duplicado | revisarlos |
| Catálogos (clientes, grupos, vendedores, zonas), Abonos, Anticipos, Bonificaciones, Cargos, Documentos de cargo, Cheque devuelto, Notas de crédito, Modifica asignación, cancelar un cobro | **nada** | **siguen igual en Kepler**: aquí van el alta de clientes, los límites, las devoluciones y las notas de descuento de Telemarketing |

Hoy Crédito es sobre todo **capturista**: teclea en Kepler cada cobro. Con CAU, la Suite registra lo que sabe de
quién es, y a Crédito, **además de lo que sigue haciendo en Kepler**, le tocan cuatro trabajos en la Suite, cada uno
en su módulo y cada uno con su control de lo que la Suite escribió en Kepler:

1. **Cobros de clientes**: antes de capturar un cobro en Kepler, ver si ya dice «lo escribió la Suite»; atender los
   que tienen problema en Kepler (duplicado, cancelado) y decidir los que faltan en Kepler (de quién es un depósito sin
   referencia, cómo se reparte un pago que no cuadra, el pago de más, la factura PUE o sin timbre, el cobro que Kepler
   rechazó o dejó sin timbre). Es lo que evita capturar dos veces el mismo cobro.
2. **Por autorizar**: decidir los pedidos que la regla detiene, viendo cuáles autorizó sola la regla. El límite y el
   alta del cliente se siguen corrigiendo en el catálogo de Kepler (D19); la Suite no los escribe.
3. **Depósitos**: controlar que lo cobrado llegó al banco (D18); sólo lee.
4. **Cartera**: la ficha del cliente, como hoy, diciendo en cada movimiento quién lo escribió en Kepler.

Cobrar (a quién buscar hoy) sigue en Cartera y en la guía de cobranza, como hoy; el correo ya sale solo.

⛔ **Hoy esa función es una promesa: la Suite hace 4 de cada 1,000.** Mientras el efectivo no diga de quién es y el
banco llegue un día tarde, Crédito sigue capturando casi todo. Lo que mueve el volumen, de mayor a menor:

| | Palanca | Volumen que toca | Estado |
|---|---|---|---|
| **L1** | **El cobro en efectivo se captura donde se recibe el dinero**: quien cobra en ruta marca en la Suite qué facturas le pagaron (la Suite ya arma la guía de cobranza en Facturación) y la Suite registra el cobro al cuadrar el depósito | 70 % | Fase nueva: CAU la dejó fuera (§2) |
| **L2** | **La descarga del banco el mismo día** (CAU.2.2 y CAU.2.3) | las transferencias con referencia: hoy la persona gana 97 de 141 | ⬜ espera a Tesorería y al banco |
| **L3** | **La referencia en cada pago**: en la factura impresa (CAU.3.5) y en lo que Crédito ya manda (CAU.3.7, en prod) | hoy 12 de 288 transferencias la traen | CAU.3.5 ⬜ espera a quien administra el formato de Kepler |

### 8.3 Las pantallas de hoy

Nueve pantallas en tres menús (inventario del 2026-12-19, contra el código):

| Pantalla | Qué hace Crédito ahí |
|---|---|
| `/finanzas/cartera` (Por cliente) y su ficha | ve la deuda, manda el estado de cuenta, registra o reparte un pago del banco, cierra centavos, anota compromisos |
| `/finanzas/cartera/dia` (Por día) | ve qué vence cada día; sólo lee |
| `/finanzas/cartera/por-autorizar` | autoriza o rechaza pedidos; acusa los que pasaron solos |
| `/finanzas/cartera/limites` (Sin límite) | ve los clientes sin límite en Kepler; sólo lee |
| `/finanzas/cobranza` (Cobros · Abonos sin cobro · Fichas de clientes) | liga comprobantes, dice de quién es un abono, revisa las fichas que sube el cliente |
| `/finanzas/bancos?view=cobros` (Cobros de clientes) | registra en Kepler; ve lo sin timbre y lo que Kepler dice distinto |
| `/finanzas/depositos-por-identificar` | dice de qué cliente es un depósito |
| `/telemarketing/documentos` (Facturación) | arma e imprime la guía de cobranza |
| `/comercial/alta-clientes` | decide crédito, plazo y descuento del cliente nuevo |

Lo que está mal en el conjunto:

- **Registrar un cobro en Kepler está en tres lugares, con dos escritores**: la ficha de Cartera y Bancos › Cobros
  de clientes usan el de CAU, que timbra; Cobranza › Fichas de clientes usa el de `[CC.33]`, que **no timbra** y
  está apagado en las nueve sucursales (`commercial.kepler_push_switch`, medido el 2026-12-19).
- **Decir de quién es un depósito está en tres lugares** (Abonos sin cobro, Fichas de clientes, Depósitos por
  identificar), y **los pagos del banco pendientes se ven en tres** (la banda de Cartera, la ficha y Bancos).
- **La deuda del cliente se ve en cuatro pantallas** (Por cliente, Por día, Por autorizar, Facturación).
- **Dos pantallas se llaman igual** («Crédito de clientes»: Cartera y Por autorizar).
- **Lo que Crédito usa no está donde lo busca**: Depósitos por identificar sólo está en el menú de Telemarketing,
  Cobros de clientes vive dentro de Bancos y Depósitos identificados no está en ningún menú.
- **Llaves cruzadas**: Sin límite y Por autorizar piden en el servidor `FINANCE_PEDIDOS_AUTORIZAR`, distinta de la
  de su ruta: quien ve Cartera sin poder autorizar ve las pestañas y recibe un error.

### 8.3b Lo medido el 2026-12-20: qué se usa y qué pasa con los pedidos detenidos

`pg-prod`, sólo lectura, 30 días. El uso sale de `commercial.portal_telemetry_events` (`web_vital`, una marca por
página cargada): son **días distintos en que alguien de Crédito abrió la pantalla**, no clics, y no distingue la
pestaña. En el mes aparecen 2 de las 3 personas del puesto.

| Pantalla de hoy | Días de uso de Crédito | Dónde queda (maqueta v3) |
|---|---|---|
| Cartera | 33 | se parte en Por cobrar, Clientes y Lo que hizo la Suite; los pagos por repartir van a Por decidir. El resumen de venta y días de cobro no es trabajo de Crédito: **sin lugar decidido** |
| Por autorizar | 25 | Crédito › Pedidos detenidos |
| Bancos (la pestaña de cobros no se distingue) | 24 | lo registra la Suite; lo que no puede, a Por decidir |
| Cobranza › comprobantes | 5 | Depósitos, y el comprobante del cliente en Por decidir |
| Crédito por día | 2 | Por cobrar |
| Sin límite | 0 | Crédito › Límites |
| Depósitos por identificar | 0 (sólo Telemarketing y Dirección) | Por decidir para Crédito; Telemarketing y Tesorería la siguen usando |
| Depósitos identificados | 0, de ningún puesto | Depósitos |
| Cartera de Comercial | 0 | no cambia: es de Comercial |

**Los pedidos detenidos** (`finance.order_authorizations`, 30 días): 1,564 autorizados a mano, 3 no autorizados, 1
escalado y 2 que Kepler rechazó; la regla autorizó sola **10**. Unos 68 al día. Por qué se detuvieron (un pedido trae
varias): pasa su límite en 1,087, vencido fuera de la gracia en 1,147, sin límite en Kepler en 384 (de **116
clientes**), sucursal sin la autorización automática encendida en 638. Fueron 316 clientes; **los 30 que más se
detienen suman 671 de las 1,570 decisiones a mano**. El motivo escrito es casi siempre una letra. ⭐ El límite de
Kepler no es la política real; la real es «casi todo se autoriza». Por eso D19 corrige los límites antes de la
pantalla, y la pantalla guarda como motivo las razones del sistema.

### 8.4 La propuesta: cada módulo con su control de Kepler (maqueta v5, 2026-12-24; antes, seis y luego cuatro pantallas)

> ⭐⭐ **Lo vigente: la versión 5 (Edgar, 2026-12-24, §8.2; «si, cambia el documento de la fase», 2026-12-26).** No hay
> pantalla «Lo que hizo la Suite» ni «Por decidir» aparte: **cuatro módulos que ya existen**, cada uno con un control
> arriba de lo que la Suite escribió en Kepler y una columna «En Kepler» en cada renglón. Donde lo de abajo choca con
> esto, gana esto.
>
> | Módulo de la Suite | Su módulo en Kepler | Qué escribe la Suite en Kepler | Su control arriba | Qué cambia |
> |---|---|---|---|---|
> | **Cobros de clientes** | Cobros · Factura de recepción de pago | el cobro (U-A-7) de un depósito cuyo cliente sabe; Kepler timbra el complemento | escritos por la Suite, con problema en Kepler (duplicado o cancelado), faltan en Kepler, capturados por Crédito | Bancos › Cobros de clientes pasa al menú de Crédito y cobranza sin cambiar su trabajo; lo que faltaba en Kepler («Por decidir») se decide aquí; el control de §8.9 se muda aquí |
> | **Por autorizar** | Autorización de pedidos | la autorización del pedido, la de la regla y la de Crédito (`kdm1.c11`) | autorizados por la regla, a mano, no autorizados (no tocan Kepler), esperan | se reordena por riesgo (§8.8, D25–D27) en la misma pantalla |
> | **Cartera** | Consultas · Estados de cuenta | nada; el recordatorio por correo no va a Kepler | — | la ficha se queda; gana la columna «Quién lo escribió en Kepler» y el aviso de duplicado |
> | **Depósitos** | no existe en Kepler | nada: sólo lee | — | gana la columna «En Kepler» y el filtro por quién escribió el cobro |
>
> **La misma marca en los cuatro**, con palabras y no sólo color: «En Kepler · lo escribió la Suite» (con su folio),
> «En Kepler · capturado a mano» (borde punteado; Kepler no dice quién lo capturó, así que no se le pone nombre), «Falta en
> Kepler», «No va a Kepler». Una sola pieza de interfaz para los cuatro (ley 9): `app-marca-kepler`, en
> `apps/view/src/app/shared/components/marca-kepler/`.
>
> Sin cambio: Sin límite y Depósitos por identificar; en Kepler, todo lo de la última fila de la tabla de §8.2.

> **Ajuste del 2026-12-24, primera vuelta (versión 4, reemplazado por la versión 5 de arriba).** Quedan **cuatro** pantallas, una por
> cada cosa automatizada: **Lo que hizo la Suite**, **Por decidir**, **Depósitos** (en prod) y **Pedidos detenidos**
> (la autorización de pedidos que ya existe, reordenada por riesgo; deja de ser pestaña de «Crédito» porque Límites
> sale). Salen de la propuesta, porque repetirían lo que Kepler o la Suite ya hacen:
>
> - **Límites** (CAU.8.5, D28): el límite se corrige en el catálogo de clientes de Kepler (D19).
> - **Por cobrar** y **Clientes**: Cartera, su vista por día, Sin límite y la ficha del cliente **se quedan como
>   están**; no se retiran.
>
> El alta de clientes, las devoluciones y las notas de descuento de Telemarketing siguen en Kepler sin pantalla en la
> Suite. La tabla de abajo se conserva como registro de lo firmado el 2026-12-20; donde choca con este ajuste, gana el
> ajuste.

La maqueta, con su mapa y sus hallazgos, es un artefacto privado de Edgar (versión 3, 2026-12-20). Lo que cambió
contra la tabla de abajo (que es la del 2026-12-19 y se conserva por lo que retira):

- **Crédito** es pantalla propia con dos pestañas: **Pedidos detenidos** (bandeja: ¿qué pedidos detenidos por
  crédito decido hoy?; autorizar guarda solo las razones; no autorizar pide el motivo) y **Límites** (lista: ¿qué
  límites hay que corregir en Kepler para que los pedidos pasen solos?; la Suite no escribe el límite, D1-b). Sale
  de Por decidir el «Para decidir» de Por autorizar y los clientes nuevos.
- **Por decidir** queda con depósitos y cobros.
- **Depósitos** sustituye para Crédito a Cobranza › comprobantes, Depósitos por identificar y Depósitos
  identificados.

Una entrada en el menú de Finanzas. Cada pantalla contesta **una** pregunta y tiene su tipo
([`TIPOS_DE_PANTALLA.md`](../../TIPOS_DE_PANTALLA.md)):

| Pantalla | Tipo | La pregunta | Qué junta | Qué se retira |
|---|---|---|---|---|
| **Por decidir** | bandeja | ¿Qué espera hoy una decisión mía? | depósitos que la Suite no pudo aplicar (sin cliente, varias cuentas, no cuadra, pago de más, PUE), cobros rechazados, en duda o sin timbre, pedidos detenidos por crédito, fichas que subió el cliente, clientes nuevos por decidir; cada renglón con **una** acción y su motivo | Bancos › Cobros de clientes (vista «A mano»), Cobranza › Abonos sin cobro y Fichas de clientes, la cola de clientes de Depósitos por identificar, el «Para decidir» de Por autorizar, la banda de pagos por registrar de Cartera |
| ~~**Por cobrar**~~ (fuera desde el 2026-12-24: Cartera se queda como está) | bandeja | ¿A quién le cobro hoy? | vencidos y compromisos que vencen, del mayor vencido al menor; en el renglón, el último contacto (correo automático, WhatsApp, rebote) y los botones de contacto | Cartera › Por día |
| ~~**Clientes**~~ (fuera desde el 2026-12-24: la ficha de Cartera se queda como está) | lista → detalle | ¿Cómo está este cliente? | la ficha de hoy, **única** fuente de la deuda: estado de cuenta, facturas, pagos, compromisos, límite; «sin límite» es un filtro | Cartera › Sin límite. Por autorizar y Facturación abren esta ficha en vez de repetir la deuda |
| **Depósitos** (Edgar, 2026-12-19) | tablero | ¿Está en el banco todo lo cobrado, y todo lo del banco tiene su cobro? | por sucursal y día: **cobrado y depositado**, **falta depositar** (cobro en Kepler sin depósito ligado, con su edad, su vendedor y su cuenta) y **falta ligar** (entrada del banco de un cliente sin cobro en Kepler); arriba de todo, **las cuentas cuya descarga no llega**, porque lo que va a ellas no se puede controlar. Cada cifra abre sus documentos. Sale de la conciliación que ya existe (`bank_recon_matches`), sin otra liga | la cola de clientes de Depósitos por identificar (que pasa a este apartado) |
| **Lo que hizo la Suite** | lista | ¿Qué registró, repartió, autorizó o envió la Suite sola? | cobros escritos y repartidos, pedidos que pasaron solos, recordatorios enviados y rebotados; acuse del día | la banda «Registrados por la Suite» de Cartera y «Pasaron solos» de Por autorizar |

Se quedan donde están: la guía de cobranza (Facturación, que es de Telemarketing), el alta de clientes (Comercial)
y Cobranza › Cobros, los comprobantes de cobros ya capturados, hasta medir quién la usa (17 consultas en 30 días).

### 8.5 Decisiones de Edgar (firmadas el 2026-12-20, las siete como se recomendaron)

| # | Decisión | Recomendación |
|---|---|---|
| **D13** | La función de Crédito pasa a ser decidir lo que la Suite no puede, cobrar, cuidar el riesgo y revisar lo automático (§8.2) | **Sí**, y se le anuncia a Crédito cuando L1 o L2 muevan el volumen: hoy sería anunciar algo que no pasa |
| **D14** | El orden: L2 (la descarga el mismo día: una persona y una hora) primero, porque cuesta poco; L1 (el efectivo de ruta) como fase propia, que es la que mueve el 70 %; las pantallas en paralelo | **Sí**, en ese orden |
| **D15** | Las pantallas y lo que retiran (§8.4), en rebanadas: después de Depósitos (D18), **Por decidir** (junta seis lugares), luego Lo que hizo la Suite, Por cobrar y Clientes | **Sí**. Cada pantalla vieja se retira hasta que Crédito hizo su día completo en la nueva, en su computadora (ley 15), con su llave recorrida en las tres capas |
| **D16** | Retirar el escritor viejo de cobros (Fichas de clientes › «Registrar el cobro en Kepler»: no timbra y está apagado en las nueve) | **Sí**: un solo camino que escribe cobros (ley 9) |
| **D17** | Por autorizar y Sin límite piden en la ruta la misma llave que en el servidor, y se esconden a quien no la tiene | **Sí** (ley 8) |
| **D18** | **El control de depósitos** (pedido de Edgar, 2026-12-19): la pantalla Depósitos (§8.4) va **primero**, antes que Por decidir, porque es dinero que hoy nadie ve: cobros sin depósito ligado de hasta 30 días y una cuenta sin descarga desde el 31-ago. Antes de construirla, Tesorería dice qué pasa con la BB 3660 | **Sí**, y lo de la BB 3660 hoy mismo, sin esperar a la pantalla |
| **D19** | **Que Crédito corrija en Kepler** los límites de los 30 clientes que más se detienen y ponga el de los 116 que no tienen, antes de la pantalla nueva (§8.3b). Es trabajo de personas, en Kepler | **Sí**: quita la mayor parte de las decisiones a mano sin escribir código |

Con la maqueta v3, **D15 se lee así**: primero Depósitos (D18) y Crédito (las dos pestañas), luego Por decidir, Lo que
hizo la Suite, Por cobrar y Clientes. Depósitos por identificar no se retira: la siguen usando Telemarketing y
Tesorería.

Con el ajuste del 2026-12-24 (§8.4), **D15 queda así**: Depósitos (en prod), Pedidos detenidos, Por decidir y Lo que
hizo la Suite. Por cobrar, Clientes y Límites salen; Cartera y Sin límite se quedan como están. Mientras Lo que hizo la
Suite no tenga pantalla propia, su control vive en Cartera (§8.9).

Con la versión 5 (§8.4), **D15 queda así**: Depósitos (en prod) → la marca de Kepler y el control en **Cobros de
clientes** y en **Cartera** (lo que evita los duplicados) → **Por autorizar** reordenado (espera D25–D27) → la marca en
**Depósitos**. No se crea ninguna pantalla nueva y no se retira ninguna.

### 8.6 Lo que sigue después de la firma

| # | Capa | Item | Estado | Verificado contra |
|---|---|---|---|---|
| CAU.8.1 | — | Tesorería dice qué pasa con la cuenta BB 3660 (D18) | ⬜ ⚠️ Edgar con Tesorería | la descarga llega, o la cuenta se da de baja |
| CAU.8.2 | — | Crédito corrige en Kepler los límites de los 30 que más se detienen y pone los 116 que faltan (D19) | ⬜ ⚠️ Edgar con Crédito | `finance.order_authorizations`: autorizadas solas contra a mano, antes y después |
| CAU.8.3 | C0–C4 | **Depósitos** (tablero), sobre `bank_recon_matches`; ficha en §8.7 | 🚀 R-D1 en prod y abierta a Crédito, Finanzas operativo, Tesorería y Dirección (2026-12-21); falta el ensayo de Crédito (D24) para ✅ | la cifra contra la conciliación; el día de Crédito en ella |
| CAU.8.4 | C0–C4 | **Por autorizar** reordenado por riesgo y con su control de Kepler, en la misma pantalla; el motivo se guarda solo | ✅ PROD 2026-12-30 (`7ee680009`). Ficha y D25–D27 firmadas (2026-12-26); el umbral que salió es el de **D-H3** (más de 120 días de vencido; sale de `TOPES_VIGENTE_FIRMADOS`, el mismo tope de la autorización vigente), no el de D27: Edgar lo eligió ese día. Miré en prod (2026-12-30, escritorio y 390 px, claro y oscuro): los pedidos con más de 120 días de vencido salen arriba con «Riesgo alto: pide motivo · vencido desde hace N días (más de 120)», y los demás, sin aviso. Queda abierto: a 390 px la tabla no se apila (tres columnas apretadas) | `order_authorizations` con el motivo armado; el día de Crédito en ella |
| CAU.8.5 | C0–C4 | ~~**Crédito › Límites** (lista): veces detenido, límite de Kepler, qué lo detiene~~ | ❌ retirada el 2026-12-24 (Edgar): el límite se corrige en el catálogo de Kepler (D19) | — |
| CAU.8.6 | C0–C4 | **La marca de Kepler y el control de cada módulo** (versión 5): primero Cobros de clientes (con lo que falta en Kepler y el control de §8.9) y la columna en Cartera; después la columna en Depósitos. Sustituye a «Por decidir» y «Lo que hizo la Suite», que ya no se construyen | ✅ PROD 2026-12-30 (`7ee680009`). Cobros de clientes y Cartera escritos y probados (2026-12-26): en Cobros de clientes, la marca en las dos vistas y el control de §8.9 arriba (los sin timbre salen una sola vez: abajo sólo los que el control de 30 días ya no ve); en la ficha del cliente de Cartera, la marca en cada pago del banco, y lo que ya está en Kepler se ve con quién lo escribió en vez de sólo contarse. En Depósitos (2026-12-26), la columna «En Kepler» en cada cobro (lo escribió la Suite o capturado a mano, contra la bitácora; «Sin dato» si no se leyó, nunca «a mano» por omisión), el aviso del cobro a mano que podría repetir uno de la Suite (la regla de duplicados de `[CAU.1.9]`) y el filtro «Quién lo escribió en Kepler», que acota toda la pantalla; la consulta corrió en prod con el rol de la app. Los cuatro módulos escritos y probados. Cobros de clientes con ruta propia en el menú de Crédito, `/finanzas/credito/cobros-clientes` (2026-12-26): la misma pieza de Bancos con su mes en la dirección; la ruta pide la llave de sus datos (`FINANCE_BANK_VER`) y el menú la muestra a quien registra o atiende los sin timbre (las 2 personas de Crédito ya tienen todas las llaves, contadas por las tres vías). La lista principal sólo la había abierto superadmin en 30 días. `check-pantalla` aprende que el envoltorio sin datos de UNA página hereda las piezas de presencia de la alojada (cuatro negativas). Ya no vive en Bancos (Edgar autorizó editar sus dos pruebas de `main`, 2026-12-26): la vista sale de la barra de Bancos, el enlace viejo `/finanzas/bancos?view=cobros` lleva a la ruta nueva con su mes, y la campana de los sin timbre apunta a Crédito. Salió el 2026-12-30 en el mismo commit que CAU.8.4. Miré en prod (2026-12-30, escritorio y 390 px, claro y oscuro): Cobros de clientes en el menú de Crédito, con la marca en cada renglón («lo escribió la Suite» y «capturado a mano»); la ficha de un cliente de Cartera, con sus pagos del banco marcados; Depósitos, con el filtro «Quién lo escribió en Kepler» y la marca; el enlace viejo con `period=2026-11` abre Cobros de clientes en noviembre. La campana no se pudo ver: no había cobros sin timbre; su enlace a la ruta nueva se confirmó en el código que sirve prod. Quedan abiertos: a 390 px la marca se corta por la derecha y no se ve el folio; Cobros de clientes tarda unos 20 s en cargar; el encabezado cuenta como «se registrarían solos» los mismos depósitos que en el mismo renglón dice que «ya están en Kepler» | la marca contra la bitácora `bank_customer_payment_kepler_writes` y contra `kdm1`; el día de Crédito capturando con el control a la vista |
| CAU.8.7 | C2 | Retirar el escritor viejo de cobros de Fichas de clientes (D16) | ⬜ | un solo camino escribe cobros |
| CAU.8.8 | C3 | Por autorizar y Sin límite piden en la ruta la llave del servidor (D17) | ⬜ | las tres capas de la llave |

⛔ **Veda del inventario**: del 26 al 29 de diciembre no sale nada a prod, de ningún módulo.

- **Antes de la primera rebanada**: una mañana con Crédito, en su equipo, midiendo qué abre, en qué orden y cuánto
  tarda (lo NO MEDIDO de §8.1), y las cinco preguntas de [`diseno` §0b](../../../.claude/skills/diseno/SKILL.md)
  por escrito para Cobros de clientes con su control.
- **Cada pantalla, C0 → C4**: lo que lee (C0), el motivo y la acción de cada renglón (C1), el endpoint que ya existe
  o el que falta (C2), la pantalla con sus tres estados (C3) y el día completo de Crédito en ella antes de retirar la
  vieja (C4).
- **La métrica de la fase cambia de lado**: además de los cobros que registra la Suite, se cuenta lo que queda
  **por decidir** al cierre de cada día; la función nueva está terminada cuando ese número, y no la captura, es el
  trabajo de Crédito.

### 8.7 Ficha de CAU.8.3 — Depósitos (firmada por Edgar el 2026-12-21, con D20–D24 como se recomiendan)

> Pedido de Edgar, 2026-12-20: *«sí, arranca con la ficha de Depósitos»*. Medido en `pg-prod`, sólo lectura, ese día.
> Firma, 2026-12-21: *«SI»* al «sí» de la ficha y a D20–D24 como se recomiendan.
> Aquí van conteos; los importes viven en la maqueta privada (el repo es público).

```text
FICHA: Depósitos
1. Acto:       saber qué cobro de crédito todavía no está en el banco
2. Quién:      Crédito (credito_cobranza, 2 personas con cuenta; finanzas_operativo lee), en su computadora, en
               oficina. Tesorería es dueña del aviso de cuentas sin descarga. Dirección lee.
3. Cuándo:     uso diario; no es un evento. Primer uso real: el 24-dic si sale el 23; si no, después de la veda (30-dic)
4. Tamaño:     GRANDE (A.5): dos papeles o más (sí); maneja dinero (sí); lee piezas que otra pantalla ya usa (sí);
               inaugura el apartado Crédito, un submódulo nuevo (sí); evento con gente (no). No escribe nada.
5. Datos:      ver la tabla de abajo
6. Heredado:   ver la tabla de abajo
7. Decisiones: D20–D24, abajo; y lo que esto no puede resolver
8. Rebanadas:  R-D1 falta depositar y cuentas sin descarga · R-D2 falta ligar · R-D3 retirar lo viejo
9. Pruebas:    abajo; el simulacro es la mañana de Crédito con su cuenta (D24)
```

**Datos (C0), medidos el 2026-12-20.** El cobro es el U-A-7 de Kepler no cancelado (`analytics.erp_collections`,
`doc_prefix = 'UA0701'`; la cuenta, `kdm1.c45`). Que llegó al banco lo dice la conciliación de Bancos
(`finance.bank_recon_matches`), que ya liga cada cobro con su renglón del estado de cuenta. Hasta qué día está
cargado cada banco, `max(finance.bank_movements.movement_date)` de la cuenta que concilia esa cuenta de Kepler.

| Clase (la de `clasificarLlegada`) | Qué significa | Cobros, 60 días |
|---|---|---|
| **En el banco** | la conciliación lo ligó con un renglón del banco | 1,682 |
| **Falta depositar** | el banco ya está cargado después de esa fecha y la conciliación no lo ligó | 31 (20 de más de 30 días) |
| **Todavía no se sabe** | el banco no está cargado hasta esa fecha | 101, **todos de la BB 3660** (97 de Canindo), que no trae movimientos desde el 31-ago |
| **Sin cuenta** o **cuenta que Bancos no concilia** | | 0 |
| **Control** | la suma por clase da el total de cobros de la vista | 1,682 + 31 + 101 = **1,814** ✓ |

- Las cuentas con la descarga atrasada son cinco (dos de Santander, el factoraje, la BB 3660 y Caja General), pero
  **sólo la BB 3660 recibe cobros de crédito**: la banda de arriba muestra sólo las cuentas que reciben cobros, para
  no avisar de lo que no toca a Crédito.
- ⚠️ **Los cobros de los últimos días llegan incompletos**: en Kepler hay 7 cobros con fecha del 17-dic y 1 del
  18-dic, contra unos 40 en un día hábil normal. Hay dos explicaciones posibles: Crédito los captura después con
  la fecha del depósito, o no se han capturado. Todavía no sé cuál es (NO MEDIDO); decide cuántos días se espera
  antes de llamar «falta ligar» a una entrada del banco (D21).
- «Falta ligar» (la entrada del banco de un cliente que no tiene cobro en Kepler) lo calcula la cola de clientes de
  Depósitos por identificar en TypeScript, no en SQL: su conteo de hoy está **NO MEDIDO**. Se mide leyendo ese
  endpoint en prod antes de R-D2. El conteo crudo del 2026-12-19 (485 entradas sin conciliar en 30 días) mezcla
  ventas de tienda.

**Heredado (C1–C2): no se construye ningún motor nuevo (ley 9).**

| Pieza que ya existe | Qué hace hoy | Cómo la usa Depósitos | Choque posible |
|---|---|---|---|
| `cortes-sucursales/llegada-al-banco.ts` (`[CSU.26]`): `SQL_LLEGADA` y `clasificarLlegada` | dice dónde está cada depósito de un corte de tienda; ya acepta cualquier `U-A-*` | la misma consulta y la misma clase, con `UA0701` | si se cambia, cambia la pantalla de Cortes: no se toca; si algo falta, va con sus pruebas. Su comentario midió que 1,298 depósitos pasaban de 90 s antes de su arreglo: con 1,814 cobros hay que medir el tiempo (C2) |
| `depositos-por-identificar` (`[CSU.51]`), cola de clientes | dice de qué cliente es una entrada del banco; la usan Telemarketing y Dirección | R-D2: «falta ligar» es esa cola, recortada a clientes | su llave `FINANCE_BANK_IDENTIFICAR_CLIENTES` ya la tiene Crédito (2 personas, por puesto), pero la pantalla no está en su menú |
| `collection-deposits/ficha-en-banco.ts` (`[CC.21]`) | dice si la ficha que subió el cliente entró al banco | no la usa: el comprobante del cliente va a Por decidir | — |
| `/finanzas/depositos-identificados` | cero visitas en 30 días, de ningún puesto | se retira en R-D3, después del día de Crédito | su llave, recorrida en las tres capas antes de quitarla |

**Decisiones de Edgar.**

| # | Decisión | Recomendación |
|---|---|---|
| **D20** | El universo: sólo los cobros de clientes (U-A-7) de todas las sucursales; los cortes de tienda (U-A-5) siguen en Cortes, que ya los mide con la misma pieza | **Sí**: Depósitos es de Crédito; mezclar la venta de tienda es el ruido que dejó sin uso a Depósitos por identificar |
| **D21** | Cuándo se dice «falta»: un cobro es «falta depositar» sólo si el banco ya está cargado **después** de su fecha (la regla de `clasificarLlegada`: el último día del libro no cuenta como cubierto); una entrada del banco es «falta ligar» a partir del **tercer día hábil** sin cobro | **Sí**. Los tres días salen de lo que tarda Crédito en capturar; se ajusta cuando se mida el atraso del 17 y 18-dic |
| **D22** | La ventana: por omisión los últimos 60 días, con rango de fechas; arriba, siempre, lo que tiene más de 30 días aunque quede fuera del rango | **Sí**: hoy 20 de los 31 «falta depositar» tienen más de 30 días, y una ventana de 30 los escondería |
| **D23** | Una llave nueva para ver Depósitos, repartida a Crédito, finanzas_operativo, Tesorería y Dirección; la pantalla no escribe nada | **Sí** (ley 8): reusar la llave de identificar clientes le daría Depósitos a Telemarketing |
| **D24** | El simulacro de esta pantalla es una mañana de Crédito usándola en prod con su cuenta y su computadora, antes de anunciarla. Como la pantalla sólo lee, no hay folio de prueba ni copia | **Sí**: no escribe, así que verla en prod no interviene en nada |

**Lo que esto no puede resolver**: los 101 cobros de la BB 3660 siguen sin poderse revisar hasta que Tesorería traiga
la descarga de esa cuenta o diga por qué no llega (CAU.8.1). La pantalla lo dice arriba como «todavía no se sabe»,
nunca como «falta». El efectivo sigue sin decir de qué cliente es (L1).

**Rebanadas, cada una C0 → C4.**

| Rebanada | Qué entrega | Quién la usa primero |
|---|---|---|
| **R-D1** | Por sucursal: en el banco, falta depositar (con su edad, cliente, vendedor y cuenta), todavía no se sabe, y arriba las cuentas que reciben cobros y no tienen descarga. Cada cifra abre sus cobros, y cada cobro, su renglón del banco | Crédito, en su computadora |
| **R-D2** | Falta ligar: las entradas de clientes sin cobro, desde la cola de `[CSU.51]`, y la decisión de cada una manda a Depósitos por identificar mientras no exista Por decidir | Crédito |
| **R-D3** | Retirar para Crédito Depósitos identificados y Cobranza › comprobantes, con su llave recorrida en las tres capas | después del día completo de Crédito en R-D1 y R-D2 (D15) |

**Pruebas (A.3b).**

- **C0**: el testigo es la conciliación de Bancos. La suma por clase da el total de cobros de la vista (hoy 1,814), y
  cinco cobros de «falta depositar» se revisan a mano contra el estado de cuenta.
- **C1**: cada clase con un caso que la cumple y otro que la rompe: ligado; el banco cargado sólo hasta el día del
  cobro (no cubierto); cuenta que Bancos no concilia; cobro cancelado después de ligarse; un depósito que paga dos
  cobros (pareo de grupo).
- **C2**: el endpoint corre en el CI contra base real con el rol de la app y su tenant (RLS), y responde en menos de
  500 ms con el volumen de 60 días (1,814 cobros).
- **Simulación**: el banco llega tarde (todavía no se sabe, no «falta»), una cuenta sin descarga (banda de arriba),
  un cobro capturado tarde con fecha atrasada, y el ODS detenido (se ve la edad del dato, nunca ceros). Cada
  escenario tiene su control: sin la falla, el mismo caso pasa.
- **Simulacro**: D24.
- **Calendario**: R-D1 en prod a más tardar el 23-dic y la mañana de Crédito el 24; si no alcanza, el 30-dic. Del 26
  al 29 no sale nada.

**Lo que cambió al construir R-D1 (2026-12-21), para la firma de Edgar.**

- **Una quinta clase, «Falta ligar»** (afina D21). Al revisar a mano los «falta depositar» contra el estado de cuenta,
  43 de 93 tenían en el banco un depósito del **mismo importe al centavo**, a 10 días o menos, que la conciliación no
  ligó a nada; 13 de ellos en **otra cuenta** que la capturada en Kepler. Eso no prueba que sea el mismo dinero, pero
  tampoco es «falta depositar»: se muestra aparte, con el depósito posible, y se pide a Tesorería que lo ligue. Con
  60 días: 25 falta depositar, 3 falta ligar; de antes del periodo, 25 y 40. La suma de las cinco clases da el total.
- **Un cobro sin documento en la conciliación** ya no cae en «falta»: es «todavía no se sabe», con su motivo.
- **Un hallazgo de dato (C0)**: un cobro de la 08 se capturó a una cuenta y su depósito entró a otra. Es lo que
  «Falta ligar» deja ver; no se corrige desde la Suite.
- **Tiempo**: la lectura entera tarda de 0.5 a 0.8 s según la carga de prod, arriba de los 500 ms de C2. ⚠️ Advertencia
  para firmar.
- ⚠️ **No hecho todavía de las pruebas de arriba**: el endpoint no ha corrido en el CI con el rol de la app (se
  midió con lecturas como superusuario), y el pareo de grupo no tiene su caso propio. Se cierran antes de anunciar la
  pantalla, o Edgar firma la excepción.
- **Auditoría de la pantalla**: un auditor que no la construyó la reprobó (🔴) en su primera versión: la tira mezclaba
  el periodo con lo de antes sin decirlo, no seguía a la sucursal elegida, y lo que no se sabía podía leerse como
  «todo en el banco». Corregido: un solo universo, la sucursal acota toda la pantalla, cada cifra que trae lo de antes
  lo dice, y la lista vacía no dice «todo bien» si hay cobros sin aclarar. La segunda versión no la ha vuelto a ver
  el auditor. Falta la ayuda contextual del diccionario (aviso, no falla).

**Cierre de R-D1 antes de abrirla (2026-12-21, pedido de Edgar: «todo listo antes de seguir sacando interfaces»).**
La llave se retiró de los cuatro puestos (migración `20261221111920`); sólo superadmin la ve hasta cerrar esto. Esto
reemplaza las dos notas de arriba que decían «no hecho todavía» y «el auditor no ha vuelto a ver».

- ✅ **Contra la base real, con el rol de la app.** Cada consulta de Depósitos corrió en prod como `app_runtime`, en
  sólo lectura: devuelve lo mismo que como superusuario, renglón por renglón. Control negativo: con otro tenant en la
  sesión, cero llaves y cero movimientos del banco. La frescura también se lee con ese rol.
- ✅ **El pareo de grupo tiene sus casos**: un depósito que paga dos cobros (los dos «en el banco»), un cobro pagado con
  dos depósitos, y el límite declarado: dos cobros depositados juntos y sin ligar siguen «falta depositar».
- ✅ **Ayuda contextual** `credito_depositos`, con cada término de la pantalla.
- ✅ **Segunda auditoría (v2)**, del mismo auditor independiente, en nivel C: 🔴 otra vez, por dos defectos de veracidad.
  Corregidos los dos y los diez 🟠:
  - un cobro que la conciliación ligó con un pase débil decía «En el banco» sin matiz, cuando Cortes, con la misma
    pieza, dice «probable». Ahora dice «En el banco, probable» (en prod: 4 cobros);
  - «Total de lo que ves» sumaba todas las páginas; ahora dice «Total de los N cobros, todas las páginas»;
  - el titular contaba sólo «Falta depositar»; ahora cuenta todo lo que no está confirmado en el banco y de qué se compone;
  - un cobro sin documento en la conciliación caía en «sin cuenta de banco», y uno en Caja General contaba «en el banco».
    Ahora el primero es «todavía no se sabe» y el segundo, «en otra cuenta». En prod hoy hay cero casos de los dos: las
    cifras no se movieron (mismas cinco clases, mismo total); una prueba nueva recorre el camino real y da rojo sin el
    arreglo;
  - el aviso de la cuenta sin estado de cuenta sigue a la sucursal y se recorre («Ver esos cobros»); el número junto a
    cada sucursal es el de la tarjeta elegida y lo dice; un rango entero antes del 1 de agosto se rechaza con el porqué;
    el lector de pantalla oye la cifra de cada tarjeta; una lectura que falla (vendedor, depósitos del mismo importe) se
    dice en vez de pintarse como dato; el panel dice cuando un abono trae otros cobros; búsqueda con espera de 250 ms,
    25 filas por página, «Ver todos los cobros» y exportar sin archivos dobles.
  - Sin hacer, del 🟡: el título «Depósitos» junto a «Depósitos por identificar» en el menú (se resuelve al retirar la
    vieja, R-D3), el calendario que no deja teclear la fecha y los botones de sucursal de ~30 px en pantalla táctil (es
    la pieza compartida `app-segmented`).
- ◐ **Tiempo**: un índice nuevo de la conciliación por folio y las lecturas en paralelo bajan el camino crítico de
  ~0.9 s a ~0.55 s con el rol de la app. Sigue arriba de 0.5 s. Causa medida: con el rol de la app Postgres no usa
  trabajadores en paralelo porque `current_tenant_id()` está marcada `PARALLEL UNSAFE` (la consulta de cobros tarda
  0.17 s como superusuario y 0.31 s como la app). Cambiar esa función toca a toda la Suite: va aparte. ⚠️ Advertencia
  para firmar.
- ⚠️ **No medido**: la pantalla en el navegador (nivel A): 390 px, modo oscuro, Alto Contraste, teclado y lector de
  pantalla. Se mira en prod con superadmin antes de devolver la llave.

**Abierta el 2026-12-21, con el «sí» de Edgar.** Edgar la miró en prod (`b4d3a1794`) con superadmin. Esto cambia las
dos últimas líneas de arriba:

- ✅ **Tiempo**: en el registro de la API de prod, una carga real de 60 días tardó 479 ms (85 ms llaves, 339 ms cobros y
  llegada, 38 ms vendedores y depósitos sin ligar). Una sola medición; con la base cargada se han visto hasta 0.59 s.
  La causa de fondo (`current_tenant_id()` sin paralelo) sigue aparte.
- ✅ **Nivel A, en prod**: escritorio, 731 px, 390 px, claro y oscuro, y el panel de un cobro. Ninguna página se desplaza
  de lado; el titular suma sus tres partes; a 390 px las filas se apilan, el total se ve y los botones de sucursal
  miden 44 px en táctil (resuelve ese 🟡).
- ⚠️ **No medido todavía**: Alto Contraste de Windows, sólo teclado, lector de pantalla y un teléfono real.
- **La llave**: migración `20261221174340` la devuelve a `credito_cobranza`, `finanzas_operativo`, `tesoreria` y
  `direccion`; la alcanzan 22 personas, ensayado antes con ROLLBACK. Quien tenga la sesión abierta vuelve a entrar.
- **Limpieza**: se borró `veredicto` (el titular viejo) y sus dos pruebas, con permiso de Edgar; `respuesta` las
  reemplaza y tiene las suyas.
- **Sigue**: el ensayo de Crédito en su equipo (D24), el 24-dic; si no alcanza, el 30, por la veda del 26 al 29.

### 8.8 Ficha de CAU.8.4 — Pedidos detenidos (firmada por Edgar el 2026-12-26, con D25–D27 como se recomiendan; Límites retirada el 2026-12-24)

> **Con la versión 5 (§8.4):** «Pedidos detenidos» no es una pantalla nueva: es **Por autorizar** que cambia en su
> lugar, con su control de Kepler arriba. R-P3 ya no retira una pantalla. Lo demás de esta ficha sigue igual.
>
> **Sin interruptor por sucursal (Edgar, 2026-12-26: «sí, suéltalo directo el 30 sin interruptor»).** El cambio es chico,
> se deshace con un revert y la parte del servidor entra para todas las sucursales al desplegar, con o sin interruptor en
> la pantalla. Se suelta el 30-dic, se mira en prod en cuanto llega (escritorio y 390 px) y ese día se le avisa a Crédito
> que autorizar ya no pide motivo salvo en riesgo alto. Excepción firmada a la ley 15.

> Pedido de Edgar, 2026-12-22: *«si, siguye»*, tras abrir Depósitos. Medido en `pg-prod`, sólo lectura, ese día, sobre
> `finance.order_authorizations` de los últimos 30 días. Aquí van conteos; los importes se le dan a Edgar en privado.

```text
FICHA: Pedidos detenidos (CAU.8.4)
1. Acto:       decidir hoy cada pedido detenido por crédito (el límite se corrige en Kepler, D19)
2. Quién:      Crédito (credito_cobranza) decide; Dirección General recibe lo que se le pasa; Finanzas operativo lee.
               En su computadora, en oficina. Hoy una sola persona toma 98 de cada 100 decisiones.
3. Cuándo:     todos los días, varias veces; no es un evento
4. Tamaño:     GRANDE (A.5): dos papeles o más (sí); escribe y maneja dinero (sí); cambia una regla que otra pieza lee
               (el motivo obligatorio, sí); autorizar escribe en Kepler (sí: el camino ya existe y no cambia);
               evento con gente (no)
5. Datos:      los de la bandeja de hoy, sin fuente nueva (tabla de abajo)
6. Heredado:   Por autorizar (25 días de uso en 30), que se retira en R-P3; Sin límite se queda como está
7. Decisiones: D25–D27, abajo (D28 retirada el 2026-12-24)
8. Rebanadas:  R-P1 Pedidos detenidos · R-P3 retirar Por autorizar (R-P2 Límites, retirada)
9. Pruebas:    abajo; el ensayo es un día de Crédito decidiendo en la pantalla nueva con su cuenta
```

**Lo medido (30 días):**

| Hecho | Cifra |
|---|---|
| Pedidos autorizados a mano | 1,655, de 319 clientes; 94 de cada 100, el mismo día que llegan |
| Autorizados solos por la regla | 16 |
| No autorizados (rechazar o pasar a Dirección) | 4 |
| Autorizados con un motivo de 1 a 3 letras | 1,637 de 1,655: el motivo obligatorio no registra nada |
| Por qué se detuvieron (un pedido puede tener varias) | vencido 1,223 · pasa su límite 1,154 · sucursal sin autorización automática 638 · sin límite en Kepler 395 |
| Combinación más común | pasa su límite y tiene vencido: 917 |
| Clientes por razón | 205 con vencido · 188 pasan su límite · 117 sin límite |
| Concentración | 30 clientes suman 707 decisiones (43 %); 10 suman 501 |
| Vencido de más de 90 días, autorizado igual | 640 pedidos, de 72 clientes |
| Saldo más pedido de más de 3 veces su límite, autorizado igual | 691 pedidos |

⭐ **La política real no es la de Kepler.** Se autoriza casi todo, también con más de 90 días de vencido o tres veces el
límite. Eso no lo arregla una pantalla: lo deciden Edgar y Crédito (D19 corrige los límites; D27 pide la política).

**Lo que se reutiliza, sin fuente nueva:** la bandeja (`GET finance/receivables/autorizacion-pedidos`) ya trae, por pedido,
las razones de la regla en palabras, el límite, el saldo, los otros pedidos abiertos y cómo paga el cliente; la decisión
(`POST finance/autorizacion-pedidos/:sucursal/:serie/:folio`) ya escribe en Kepler detrás de su interruptor. La llave es la que ya está repartida
(`FINANCE_PEDIDOS_AUTORIZAR`).

**Decisiones (firmadas por Edgar el 2026-12-26: «firmo D25 a D27 como recomiendas»; D28 retirada):**

> **Cómo quedó D25 en el servidor (C2, 2026-12-26):** autorizar sin escribir nada guarda como motivo las razones de la
> regla en palabras («Autorizado por Crédito aunque excede $X su límite»); si la persona escribe algo, se guarda tal
> cual. Las razones y los números van siempre, además, en la foto de la regla de cada decisión. **D27:** con más de 90
> días de vencido o con lo comprometido arriba de 3 veces el límite, autorizar sin motivo da 400; los dos umbrales
> viven en `RIESGO_ALTO` del contrato (⬜ ley 5: pasan a una tabla con dueño cuando exista). Sin límite en Kepler no
> se calcula un múltiplo. Pruebas: `autorizacion-motivo.spec.ts`, con prueba negativa (sin el candado, 2 rojas).

| # | Decisión | Recomendación y por qué |
|---|---|---|
| **D25** | **Autorizar sin escribir motivo**: el servidor guarda las razones de la regla en palabras («pasa su límite; vencido desde hace 41 días») y una nota opcional. Rechazar, regresar y pasar a Dirección siguen pidiendo el motivo | **Sí**: hoy 99 de cada 100 motivos no dicen nada; así queda el porqué real y se quitan ~1,650 capturas al mes |
| **D26** | **El orden de Pedidos detenidos**: arriba lo de más riesgo (vencido más viejo, luego cuántas veces su límite), con la razón en palabras en el renglón y un solo botón «Autorizar» | **Sí**: 94 de cada 100 se deciden el mismo día; lo que importa es que lo riesgoso no se pierda entre lo rutinario |
| **D27** | ⚠️ **Reemplazada por D-H3 (2026-12-29)**: el motivo se pide sólo con más de 120 días de vencido. Lo que sigue es la decisión original. **Política de crédito**: con más de 90 días de vencido o más de 3 veces su límite, ¿se sigue autorizando con un clic, se pide motivo escrito o va a Dirección? | **Motivo escrito en esos dos casos**, mientras D19 corrige los límites: son 4 de cada 10 autorizaciones y es donde está el riesgo. Decide Edgar: es dinero |
| ~~**D28**~~ | **Retirada el 2026-12-24 (Edgar, §8.2): el límite se corrige en el catálogo de Kepler.** Era: Límites lista los clientes detenidos en 30 días con su límite de Kepler, su saldo, cuántas veces se detuvo, cuántas se autorizó igual y qué hacer, en palabras: poner límite, revisar límite o cobrar lo vencido | **Sí**: es la lista de trabajo de D19, y Sin límite (que nadie abre) cabe adentro |

**Rebanadas:**

1. **R-P1 · Pedidos detenidos.** C2: la decisión acepta autorizar sin motivo y guarda las razones (D25, D27); C3: la pantalla,
   oculta (sólo superadmin) hasta mirarla en prod y hacer el ensayo. Por autorizar sigue viva.
2. ~~**R-P2 · Límites.**~~ Retirada el 2026-12-24.
3. **R-P3 · Retirar Por autorizar**, después del día de Crédito en Pedidos detenidos, con su llave revisada (no dejar
   una llave sin puerta). Sin límite se queda como está.

**Calendario:** R-P1 lista y oculta a más tardar el 24-dic; se abre después de la veda (30-dic) con el ensayo de Crédito.
*(2026-12-26: el C2 se escribió el 26 y se empuja el 30 junto con el C3; el ensayo de Crédito se recorre a la semana
del 30.)*
Del 26 al 29 no sale nada.

**Pruebas:**

- Unidad: el motivo armado sale de las razones de la regla; autorizar con nota la conserva; rechazar, regresar y pasar a
  Dirección sin motivo dan 400 (prueba negativa: quitar el guardia la pone roja); con D27, riesgo alto sin motivo da 400.
- Contra la base real, con `app_runtime` y RLS, en sólo lectura: la bandeja devuelve lo mismo que como
  superusuario; otro tenant, cero.
- Nivel A en prod: escritorio, 390 px, claro y oscuro, el panel y el doble clic en «Autorizar» (no repite).
- Ensayo: un día de Crédito decidiendo en la pantalla nueva con su cuenta; se compara contra Por autorizar ese día.
- **No se prueba en prod escribiendo**: autorizar escribe en Kepler. El ensayo usa pedidos reales del día, como hoy.

### 8.9 El control de lo que escribe la Suite, mientras no hay pantalla propia (en prod desde el 2026-12-22)

> Pedido de Edgar, 2026-12-22: *«necesito que sí o sí ya exista una interfaz o un control de lo que se está escribiendo
> por Suite; hoy Crédito y Cobranza está duplicando cobros por no saber cuáles ya aplicó Suite»*.

**Lo que pasaba:** la banda «Registrados por la Suite» de Cartera escondía justo los cobros que la Suite ya había
registrado y timbrado; sólo mostraba los que tenían problema. Crédito capturó a mano en Kepler un cobro que la Suite ya
había registrado el día anterior: dos CFDI de pago por un solo depósito. Crédito lo canceló en Kepler.

**Lo que hay ahora, en Finanzas › Cartera** (`a2ad70a7c`, `6e0b86956`):

- La sección se llama **«Ya registrados por la Suite en Kepler: no los captures otra vez»** y muestra siempre lo que la
  Suite registró en los últimos 7 días: día del depósito, importe, cobro en Kepler y facturas.
- **Duplicado en Kepler**, arriba y en rojo: otro cobro vivo de la misma sucursal, por el mismo importe (±0.50) y con
  fecha de 3 días antes a 5 después del depósito, que no salió de la Suite. Dice los dos folios y cuál cancelar.
- **Cancelado en Kepler**: un cobro de la Suite que alguien canceló en Kepler se sigue viendo 7 días, con su aviso de
  que sus facturas vuelven a quedar por pagar.

**Lo que no hace:** no impide capturar en Kepler; lo detecta después. La regla para Crédito es revisar esta sección
antes de capturar un depósito. Con la versión 5 (§8.4, CAU.8.6) este control se muda a **Cobros de clientes**, sin
perder nada, y en Cartera quedan la columna «Quién lo escribió en Kepler» y el aviso de duplicado en la ficha.

Pruebas: la búsqueda de duplicados corrió en prod como `app_runtime`, en sólo lectura, y encontró el único duplicado
real; las pruebas de la banda dan rojo si se les quita la regla de duplicado o la de cancelado.

### 8.10 Ficha de CAU.8.10 — Crédito «Hoy» y la autorización vigente (firmada por Edgar el 2026-12-29, D-H1 a D-H5 como se recomiendan)

**Por qué existe.** Edgar, 2026-12-29: las pantallas de la versión 5 *«me parecen mal diseñadas»*. Se diseñaron desde
lo que la Suite automatizó, no desde lo que cada papel hace en el día, y faltó medir quién entra a cada pantalla y con
qué volumen (pasos 2 y 3 de la skill `diseno` §0a). Lo medido ese día, en prod y en sólo lectura, sobre los últimos 14
días:

- **Autorizar pedidos** es la tarea de más volumen: unos 60 al día (de 35 a 113), decididos casi todos por una sola
  persona del papel Finanzas operativo, no de Crédito. El motivo que se escribe es una letra en 708 de 744 casos, y en
  14 días hubo 2 rechazos. En la pantalla de hoy cada pedido pide 3 clics y escribir el motivo: unos 180 clics al día.
- **3 de cada 4 pedidos autorizados** eran de un cliente que una persona ya había autorizado en los 7 días anteriores.
- Con la regla de riesgo alto de D27 (más de 90 días vencido o más de 3 veces el límite), **3 de cada 4** pedidos
  autorizados cuentan como riesgo alto: el botón de autorizar en bloque de la versión 5 cubre sólo 1 de cada 4.
- **Crédito** (2 personas) abre fichas de Cartera y manda unos 40 WhatsApp al día, con unos 4 clics por cliente. No
  abre la lista de Cobros de clientes, y abrió Depósitos 6 veces en 14 días.
- **Los cobros de crédito** se siguen capturando a mano en Kepler: unos 40 al día, contra 1 a 6 que registra la Suite.

```text
FICHA: Crédito «Hoy» y la autorización vigente
1. Acto:       Crédito decide sólo lo que el sistema no puede decidir solo.
2. Quién:      Finanzas operativo (quien autoriza pedidos, 1 persona, computadora, oficina) · Crédito y cobranza
               (2 personas, computadora, oficina) · Dirección firma los topes. Hoy autorizan pedidos en la Suite
               tres sucursales: Padre Hidalgo, Canindo y Morelia Abastos.
3. Cuándo:     después de la veda de diciembre; la rebanada 1 corre en sombra desde la semana del 2027-01-05. No es
               un evento con gente a la vez.
4. Tamaño:     grande. Lo usan tres papeles, maneja dinero, cambia una regla que el motor de autorización ya lee y
               escribe AUTORIZADO en Kepler.
5. Datos:      decisiones y números de cada pedido, de finance.order_authorizations (regla.numeros, regla.motivos,
               created_by); el testigo es el estado del pedido en Kepler. Cartera y WhatsApp, del ODS. Cobros: los
               U-A-7 de Kepler y la bitácora finance.bank_customer_payment_kepler_writes. Los topes son un dato con
               dueño y vigencia (ley 5), no números en el código.
6. Heredado:   el motor de autorización automática ([GP.A]), con su interruptor por sucursal y sus parámetros: la
               regla nueva es un segundo camino dentro de ese motor, no otra pieza. Choca con D27 y con el botón de
               autorizar en bloque de la versión 5. Toca Por autorizar y la pestaña Cobranza de Cartera.
7. Decisiones: D-H1 a D-H5, abajo, firmadas. No resuelve: seguir surtiendo a clientes con más de 120 días de
               vencido (es de Dirección); por qué 19 de cada 20 cobros no se registran solos (rebanada 4); los
               límites en Kepler (D19).
8. Rebanadas:  R1 la regla en sombra · R2 encenderla en Morelia Abastos, luego Padre Hidalgo y Canindo · R3 la
               pantalla «Hoy» · R4 medir por qué los cobros no se registran solos (ficha aparte).
9. Pruebas:    cada tope con un caso que lo cumple y otro que lo rompe; una repetición de 12 días con datos
               inventados en el CI (el repo es público); los escenarios y el simulacro, abajo.
```

**La autorización vigente (D-H1).** Un pedido se autoriza solo si se cumplen las cinco:

1. Una persona le autorizó un pedido a ese cliente en los **últimos 7 días**, y Kepler no lo rechazó.
2. Este pedido no pasa de **1.2 veces** el pedido más grande que se le autorizó en 30 días.
3. Lo que debe, con este pedido, no pasa de **1.1 veces** lo más alto que se le autorizó en 30 días.
4. Su vencido no pasa de **1.1 veces** el más alto autorizado, y su atraso no crece más de **7 días** sobre el más
   largo autorizado.
5. No está bloqueado en Kepler.

Y **nunca** si tiene más de **120 días de vencido** (D-H2). La medida de 30 días es «lo que una persona ya aprobó»: no
se exige que el cliente no haya empeorado desde la última vez, porque el saldo y el vencido crecen solos día a día y
esa versión dejaba pasar sólo 183 de 752.

**Simulada sobre las 752 decisiones de 12 días hábiles** (2026-12-15 a 2026-12-29):

| Versión | Pasan solas | Quedan para una persona, al día |
|---|---:|---:|
| Hoy | — | unas 63 |
| Las cinco condiciones | 364 | unas 32 |
| **Las cinco y nunca con más de 120 días (la firmada)** | **232** | **unas 43** |
| Las cinco y nunca con más de 90 días | 193 | unas 47 |

Control: los 2 pedidos que una persona rechazó no pasan solos en ninguna versión. El único rechazado que pasaría lo
rechazó Kepler al escribirlo, no una persona: en automático también falla y vuelve a la fila.

**Las decisiones, firmadas el 2026-12-29:**

| | Decisión |
|---|---|
| D-H1 | La autorización vigente con las cinco condiciones de arriba. |
| D-H2 | El sistema nunca autoriza solo a un cliente con más de 120 días de vencido; una persona sí puede. |
| D-H3 | El motivo obligatorio queda sólo para más de 120 días de vencido (reemplaza los umbrales de D27, que lo pedían en 3 de cada 4 pedidos y se contestaban con una letra). Lo pediría en unos 3 de cada 10. |
| D-H4 | Los pedidos los sigue decidiendo Finanzas operativo; Crédito los ve en «Hoy». |
| D-H5 | El 2026-12-30 sale un PR sólo con el control de duplicados (la marca de quién escribió cada cobro en Kepler) y los arreglos chicos; el rediseño de las cuatro pantallas de la versión 5 espera a esta ficha. |

**Las rebanadas:**

- **R1 · La regla en sombra (C0 → C2).** Durante una semana calcula, para cada pedido de la bandeja, si habría pasado
  solo y por qué no, y lo guarda junto a la decisión de la persona. No escribe nada en Kepler. Pasa si ningún pedido
  que una persona rechazó habría pasado solo, y si la cuenta de cada día coincide con la que se hace a mano sobre
  `finance.order_authorizations`.

  **Cómo quedó construida (2026-12-29, 🔨 en la rama `credito-hoy`, sin soltar):**
  - La regla es `evaluarVigente` en `libs/contracts/src/finance/autorizacion-vigente.contract.ts`. Es pura y lleva
    los topes de D-H1 y D-H2 como constantes firmadas (`TOPES_VIGENTE_FIRMADOS`). ⛔ Antes de R2 tienen que vivir como
    dato con dueño y vigencia (ley 5). Eso pide una migración, que aprueba Edgar.
  - La bandeja (`leerBandeja`) lee de la bitácora las autorizaciones de esos clientes en 31 días (`PREVIAS_SQL`) y
    le pone a cada pedido con crédito su `vigente`: si pasaría y, si no, por qué en palabras.
  - Al decidir, `fotoDeLaRegla` guarda ese veredicto en `regla.vigente`, junto a lo que hizo la persona. No hace
    falta migración: `regla` ya es `jsonb`.
  - Las autorizaciones viejas no traen foto. Su vencido y su atraso se leen del texto de la condición 3, que escribe
    la misma regla. Medido en prod el 2026-12-29: se leen los 1,308 textos de 31 días, sin una falla.
  - `PREVIAS_SQL` se corrió en prod con el rol de la app (`app_runtime`) y el tenant puesto: 809 autorizaciones de 63
    clientes, en 2 ms.
  - Pruebas: 18 de la regla (cada tope en su borde y roto, y el texto que escribe la regla leído de vuelta) y 6 del
    cableado. El control negativo, con dos topes rotos a propósito, da 2 rojos.

  **La cuenta de la semana**, sobre lo que se decidió con la sombra puesta:

  ```sql
  SELECT (created_at AT TIME ZONE 'America/Mexico_City')::date AS dia,
         count(*) FILTER (WHERE regla->'vigente'->>'pasaria' = 'true')                         AS pasaria_solo,
         count(*) FILTER (WHERE regla->'vigente'->>'pasaria' = 'true' AND accion = 'rechazar') AS pasaria_y_se_rechazo,
         count(*) FILTER (WHERE regla->'vigente' IS NULL OR regla->'vigente' = 'null')         AS sin_sombra,
         count(*)                                                                              AS decisiones
    FROM finance.order_authorizations
   WHERE NOT automatica AND created_at >= '<día en que se soltó R1>'
   GROUP BY 1 ORDER BY 1;
  ```

  R1 pasa si `pasaria_y_se_rechazo` es cero toda la semana y `pasaria_solo` queda cerca de lo simulado (≈ 1 de cada 3).
- **R2 · Encenderla por sucursal (C2 → C4).** Primero Morelia Abastos, la de menos volumen, con tope diario e
  interruptor; después Padre Hidalgo y Canindo. Quien autoriza ve lo que pasó solo y puede revertirlo.
- **R3 · La pantalla «Hoy» (C3 → C4).** Una entrada para Crédito con tres listas: los pedidos que sí piden decisión;
  los clientes a cobrar hoy, con WhatsApp desde el renglón (de 4 clics por cliente a 1 o 2); y los cobros que piden
  revisión en Kepler. Lleva su ficha de pantalla y se mide en clics con el volumen real antes de soltarla.
- **R4 · Por qué los cobros no se registran solos.** Se mide antes de diseñar nada: es donde está el mayor trabajo a
  mano. Sale con su propia ficha.

**Los escenarios de la simulación** (cada uno con su control sin la falla): el cliente empeora; un pedido mucho más
grande que los autorizados; cliente bloqueado; Kepler rechaza la escritura; el dato del ERP tiene más de 15 minutos
(no pasa solo); la regla corre dos veces sobre el mismo pedido (no duplica); la sucursal está apagada. **Simulacro:**
quien autoriza, con su cuenta, en una copia de la Suite, antes de encender R2.

### 8.11 La maqueta v10 — un módulo, un submódulo por tarea (firmada por Edgar el 2026-12-31, D-V1 a D-V4 como se recomiendan)

La maqueta está en el lienzo de Crédito y cobranza, página «Versión 10 · 31 dic», con su ficha de ocho preguntas
y dos revisiones: un agente nuevo que vio sólo las capturas, y la sesión «Experto en diseño». Corrige la v9 con el
recorrido completo: lo que se ve después de cada botón, los volúmenes medidos y los casos que salen distinto.

**El menú de Crédito y cobranza:** Pedidos por autorizar (Finanzas operativo) · Cobros · Cobranza · Clientes y
límites (Crédito). Devoluciones y notas siguen en Kepler.

**Los volúmenes con los que se dibujó**, medidos en prod en sólo lectura:

| Qué | Cuánto | De dónde |
|---|---|---|
| Pedidos que quedan para una persona | unos 43 al día | simulación de D-H1/D-H2 (232 de 752 pasan solos en 12 días hábiles) |
| De ésos, con más de 120 días (piden motivo, uno por uno, no entran al lote) | unos 18 al día | D-H3: 3 de cada 10 decisiones |
| Depósitos sin clave ni RFC que terminan en un cobro capturado a mano en Kepler | unos 34 por día hábil | diciembre, mismo importe de −1 a +5 días; control con el importe movido: 0 |
| Cobros que Kepler no aceptó | 3 en diciembre | `finance.bank_customer_payment_kepler_writes` |
| Pedidos viejos o de ruta vecinal, aparte | unos 810 | 809 medidos el 2026-12-03 |

**Clics al día, antes y después:** autorizar, de unos 190 clics y 47 motivos a unos 65 y 18; cobrar por WhatsApp,
de 4 clics por cliente a 1; Crédito abre una entrada (Mi trabajo) en lugar de seis pantallas en tres menús.

| | Decisión |
|---|---|
| D-V1 | Autorizar un pedido espera **5 segundos con «Deshacer»** antes de escribir en Kepler; durante esos segundos el foco ya está en el siguiente. Con 43 seguidos y Enter, un Enter de más autorizaba sin querer. Un cobro se sigue cancelando en Kepler. |
| D-V2 | **Sale «Hoy»** (reemplaza la R3 de §8.10): cada papel ve lo suyo en **Mi trabajo**. Hoy trae cartera vencida, cartera sobre límite y abonos sin ligar (`libs/trade/src/lib/users/me-work.ts`); le faltan los pedidos por autorizar y los cobros por decidir. |
| D-V3 | **Autorizar varios** con casillas y una ventana que enseña todos antes de escribir, con sucursal, por qué no pasó solo y el total; se puede quitar uno. Si fallan algunos, «Se autorizaron N de M» y los que fallaron se quedan marcados con lo que dijo Kepler. Los de más de 120 días no entran al lote. |
| D-V4 | Al **rechazar** un pedido, quien lo capturó recibe un aviso en su campana con el motivo. Hoy nadie le avisa: el rechazo no toca Kepler y el pedido sigue sin autorizar. |

**Lo que no se midió:** cuántos de los depósitos sin cliente traerían una propuesta de cliente (una sola factura
viva del mismo importe); cuántos esperan acumulados; los conteos de Depósitos (falta depositar, falta ligar,
todavía no se sabe) son de la pantalla del 2026-12-30.

**Lo que sigue:** el paso a código va por rebanadas con su ficha, y la primera es la que Edgar ponga en prioridad.
Nada de esto está construido todavía.

### 8.12 Ficha de CAU.8.12 — Cobros › Asignar cliente (firmada por Edgar el 2026-12-31, D-A1 a D-A3 como se recomiendan)

Es la primera rebanada de la v10. Va primero porque mueve dinero: mientras un depósito sin clave no se aplica, la
cartera se ve más alta, se detienen pedidos de clientes que ya pagaron y Cobranza les vuelve a cobrar. Pedidos por
autorizar (D-V1, D-V3) va después: ahorra clics, no dinero.

```
FICHA: Cobros › Asignar cliente
1. Acto:       registrar en Kepler el cobro de un depósito sin clave ni RFC, eligiendo a qué cliente pertenece
2. Quién:      Crédito (2 personas, computadora, oficina); Prevención y Finanzas lo ven sin botón
3. Cuándo:     primera semana de enero, en las sucursales con la escritura de cobros encendida; no es un evento
4. Tamaño:     grande: escribe en Kepler (que timbra el complemento de pago), maneja dinero y cambia una regla
               que la propuesta de cobro ya usa
5. Datos:      depósitos de finance.bank_statement_lines; facturas vivas y su saldo al día del depósito de
               analytics.customer_receivables_current (con lo aplicado después regresado, como saldoAlDia);
               clientes de kepler_ods.kdud; testigo: el cobro U-A-7 que Crédito capturó a mano (kdm1)
6. Heredado:   proponerCobro se detiene en «sin_referencia» (hoy sólo se cuenta); repartirCobro reparte sólo con
               cliente claro; registrar-cobro.motor y .kepler escriben el cobro con interruptor por sucursal y
               bitácora (de ahí la marca «La Suite»); la revisión de cobros de Kepler del mismo importe ya existe
7. Decisiones: D-A1 a D-A4 (abajo)
8. Rebanadas:  R1 medir el universo (C0) · R2 el servidor (C1–C2) · R3 la pantalla con sus estados (C3) ·
               R4 una persona de Crédito con su cuenta en una sucursal (C4)
9. Pruebas:    ya capturado a mano (frena) · cliente sin factura de ese importe (pasa al reparto) · dos personas
               a la vez (uno escribe) · Kepler rechaza · factura no fiscal o PUE · depósito de contado (no
               entra) · se cae la conexión (no dice «registrado»); cada uno con su control sin la falla
```

| | Decisión |
|---|---|
| D-A1 | Entran a «Sin cliente» sólo los depósitos de las cuentas que reciben cobros de crédito, menos los que la conciliación ya ligó a otro documento. |
| D-A2 | La propuesta por importe siempre pide un clic; nunca se registra sola. |
| D-A3 | El permiso es la misma llave con la que Crédito ya registra cobros en Cobros de clientes. |

**Lo medido antes de firmar** (depósitos de diciembre, en sólo lectura): de los depósitos sin clave ni RFC, unos 34
por día hábil terminan en un cobro capturado a mano en Kepler. De ésos, 3 de cada 10 tenían una sola factura viva del
mismo importe; la Suite habría propuesto al cliente correcto en 95 de cada 100 (por eso D-A2). La mayoría de los demás
se pagaron contra varias facturas: van por la búsqueda y el reparto.

**R1 · lo medido (2026-12-31):**

- De los depósitos sin clave de diciembre, la conciliación de Bancos ligó la mitad a ventas de contado (U-A-5), un
  cuarto a cobros de crédito (U-A-7) y unos pocos a otros documentos; la sexta parte quedó sin ligar.
- **Cuándo llega cada uno.** El depósito entra a la Suite, en la mitad de los casos, al día siguiente de llegar al
  banco; Crédito captura el cobro en Kepler, en la mitad de los casos, a los dos días. De los cobros capturados a mano,
  cuatro de cada diez se capturaron después de que el depósito ya estaba en la Suite, y otros cuatro el mismo día. La
  pantalla llega a tiempo para la mayoría, no para todos.
- **El ruido.** Una venta de contado tarda en ligarse, en la mitad de los casos, un día después de entrar a la Suite
  (en nueve de cada diez, una semana). Mientras no se liga, se vería en «Sin cliente» como si fuera de un cliente.
- **Por cuenta.** Seis cuentas reciben casi sólo cobros de crédito (tres de cada cuatro depósitos sin clave son
  cobros) y concentran dos tercios de los cobros. Tres cuentas son mixtas (uno de cada cinco es cobro) y traen casi
  todo el resto. Las demás casi no reciben cobros.
- La tabla de cuentas no dice cuál recibe cobros de crédito (`finance.bank_accounts.kind` es «bank» en todas y
  `kepler_link` está vacío): D-A1 necesita ese dato con dueño.

**D-A4 (firmada por Edgar el 2026-12-31, como se recomienda):** cada cuenta lleva una marca «recibe cobros de
crédito», que pone Crédito (ley 5: una regla es un dato con dueño). Es una fecha, no un sí/no: desde ese día sus
depósitos sin clave entran a «Sin cliente», y el atraso que Crédito ya capturó a mano no. Se arranca con las seis
cuentas casi sólo de crédito; las mixtas entran cuando la pantalla deje marcar «no es de un cliente».

**R2 · el servidor (escrito el 2026-12-31, sin empujar):**

- Migración `cau812_cuentas_que_reciben_cobros_de_credito`: tres columnas en `finance.bank_accounts`
  (`credit_collections_since`, `_set_by`, `_set_at`). No marca ninguna cuenta: el repo es público y los alias no se
  escriben en él.
- `GET finance/bank/cobros-clientes/sin-cliente`: los depósitos que pasan D-A1, cada uno con la factura que cuadra por
  importe (si hay una sola) y los cobros de Kepler del mismo importe entre un día antes y cinco después.
- `GET …/cuentas` y `PUT …/cuentas/:id/cobros-de-credito`: Crédito pone o quita la marca, con su nombre y la hora.
- El registro de siempre (`POST …/:lineKey/registrar` con el reparto) acepta el cliente que eligió Crédito sólo si el
  depósito no trae clave ni RFC, lo pidió una persona (D-A2) y pasa D-A1 en el servidor. Si Kepler ya tiene un cobro de
  ese cliente por ese importe, se niega. Lo demás (factura fiscal, PPD, viva, la suma al centavo) es el reparto de CAU.4.5.
- La llave es la de registrar cobros (D-A3); poner la marca usa la misma.

**Lo medido en R2:**

- **Sombra de diciembre**, con el código nuevo y los datos de prod leídos en sólo lectura: la Suite propone una sola
  factura en 315 de los 2,807 depósitos sin clave. De las 221 que Crédito cobró a mano, 211 fueron al cliente que la
  Suite propone (95 de cada 100, lo mismo que R1). Hoy sólo 27 de las 315 saldrían registrables: 248 porque Crédito ya
  saldó la factura a mano (en tiempo real no estaría saldada) y 40 porque la factura no es fiscal y su cobro se captura
  en Kepler.
- **La lectura de «ya ligado»** se ejerció en prod como `app_runtime`, en una transacción de sólo lectura: escrita como
  `EXISTS` por renglón pasaba de 60 segundos; calculada una vez y unida tarda 75 ms y cuenta lo mismo (2,825 ligados).
- ⛔ **NO MEDIDO:** escribir la marca contra la base real con el rol de la app (la columna no existe hasta aplicar la
  migración); el método de pago (PPD o PUE) no entró a la sombra; el job de pruebas contra Postgres del CI sólo arma
  las tablas de caja y no corre nada de Bancos. La primera escritura de la marca, en R4, es la prueba con gente y se
  mira en la base al momento.
