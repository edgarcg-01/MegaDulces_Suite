# FASE MSH — La Mesa de Servicio de Recursos Humanos (cola confidencial)

> **Estado:** 🔨 **MSH.1 (base de datos), MSH.2 (lógica y pruebas) y MSH.3 (pantalla) construidos 2026-10-08**; **PRV.2 (consentimiento del aviso de privacidad) construido 2026-10-12**; **MSH.1–MSH.3 y PRV.2 en producción** (medido 2026-11-12: las dos migraciones en `public.knex_migrations`, `privacy_notices` con 0 avisos, ninguna cola `rh`); **R8, R2 y R4 resueltos por el dueño de la Mesa el 2026-11-12** (ver «Decisiones 2026-11-12»); **borrador del aviso (PRV.1) listo para Legal** en [`FASE_MSH_AVISO_DE_PRIVACIDAD_RH`](FASE_MSH_AVISO_DE_PRIVACIDAD_RH.md); MSH.4 y MSH.5 sin código; **la parte legal queda pendiente** y es condición para encender la cola. Diseñado 2026-10-06. Segunda cola de la Mesa después de Mantenimiento ([`FASE_MS7_MANTENIMIENTO`](FASE_MS7_MANTENIMIENTO.md)); hereda de ADR-081 y del diseño de MS.7. **ADR por asignar** (la numeración 082 y 083 ya está ocupada). **2026-12-24: la siembra (MSH.4, PR #539) se cerró sin fusionar el 2026-11-25; RH pidió su área el 2026-12-18, y espera el «sí» de Edgar (ver «Estado 2026-12-24», antes de §6).**
> **Nombre de los sprints (cambio 2026-10-07):** esta fase es **MSH** («Mesa de Servicio · Humanos»), sus sprints son **MSH.0–MSH.4** y el archivo se llama `FASE_MSH_MESA_DE_SERVICIO_HUMANOS.md`. Antes se llamaban `RH.0–RH.4` y el archivo `FASE_RH_MESA_DE_SERVICIO.md`, **códigos que chocaban con la Fase RH de la migración de Mega Talento** ([`FASE_RH_MIGRACION_MEGA_TALENTO`](FASE_RH_MIGRACION_MEGA_TALENTO.md): `[RH.0.x]`, `[RH.1]` asistencia, `[RH.2]` reclutamiento, `[RH.3]` bot, `[RH.4]` retiro de Railway). **Esta fase NO es esa**: es la cola confidencial de RH dentro de la Mesa de Servicio. Si ves `RH.n` sin prefijo, es Mega Talento; si ves `MSH.n`, es este plan.
> **Origen:** `PLAN_MESA_SERVICIO_RH.md` + `PROMPT_CLAUDE_CODE_RH.md` (Sistemas), contrastados con el código real. Este documento reemplaza a ambos como fuente: trae el plan ajustado, la matriz de **20 casos** y el prompt maestro corregido (Apéndice).
> **Para quién:** Sistemas (dueño de la Mesa), RH (Lesly Berber y Tania Solorio), Edgar (revisión) y el dev que lo construya.

---

## 1. Qué se quiere (decisiones ya tomadas por Sistemas)

| # | Tema | Decisión |
|---|---|---|
| 1 | Confidencialidad | Se define **al levantar el ticket**: todo ticket que se levante a RH **nace confidencial**. |
| 2 | Marca | Una marca de confidencial **a nivel de cola** habilita el flujo confidencial. |
| 3 | Prioridad | RH **no tiene prioridad, ni semáforo, ni «urgente»**; no se hacen las dos preguntas de impacto. |
| 4 | Coordinación | **Lesly Berber y Tania Solorio** (rol coordinador). Por ahora no hay técnicos. |
| 5 | Administrador | **No ve** los tickets confidenciales de RH. Sólo información básica (que existe el registro y si se resolvió). |
| 6 | Transferencia | Un ticket de RH **no sale a una cola no confidencial**; entre las coordinadoras se reasigna (**R3, confirmado por Sistemas el 2026-10-06**). |
| 7 | Reportes | Sólo agregados, con un **mínimo de casos**. |
| 8 | Alcance v1 | La receta ya establecida para agregar un área + la verificación cruzada. |
| 9 | Fuera de v1 | Tickets padre-hijo (altas de empleado), campos extra, SLA calibrado, ruteo por ubicación y definir «urgente» en RH. |

---

## 2. Lo medido antes de ajustar el plan

**Veredicto: se puede construir**, con una dependencia que el plan daba por cumplida y siete fugas que no cubría.

### 2.1 El prerrequisito no está cumplido
El plan decía «MS.7 (PR #269) se cierra hoy; RH no arranca hasta que esté mergeado y sus migraciones aplicadas». **El PR #269 está mergeado, pero es sólo el documento del plan.** En el código **no existe** `queue_members`, el acceso por cola, transferir entre colas ni la pantalla de miembros; `puedeVer` sigue siendo `esAgente || solicitante` (`requests.service.ts`). RH necesita esas piezas, así que el orden real es:

`MS.7.1` miembros por cola → `MS.7.6` acceso por cola → `MS.7.11` transferir → `MS.7.13` avisos por cola → `MS.7.17` configuración de colas → `MS.7.18` Mi trabajo y reportes → **RH**.

**Compuerta de entrada de MSH.1:** `MS.7.1` y `MS.7.6` mergeados y verificados (**construidos el 2026-10-06**, ver [`FASE_MS7`](FASE_MS7_MANTENIMIENTO.md); `accesoATicket` ya existe y ya devuelve `completo | basico | ninguno`). Y `MS.7.6` se diseña **ya con el hueco para la confidencialidad** (una función única `accesoATicket` que devuelve `completo | basico | ninguno`): reescribir `puedeVer` dos veces sería peor que una.

### 2.2 Lo que el plan no cubría (con evidencia)

| # | Hallazgo | Evidencia en el código | Qué se hace |
|---|---|---|---|
| H1 | **El administrador puede agregarse a sí mismo** como coordinador de RH y verlo todo. | Los miembros se editan desde Configuración / `/admin/personas`. | Sólo un **coordinador de esa cola** administra sus miembros; el cambio queda visible para RH. |
| H2 | **No hay un solo punto de control.** | **9 archivos** leen `servicedesk.requests`: `requests`, `sla`, `reports`, `notifications`, `agents` (service-desk) y `me-work.ts`, `me-tasks.ts` (`libs/trade`, que miden «por asignar» y «a tu cargo» **sin mirar cola ni confidencialidad**), más `request-state.ts` y `task.contract.ts` (declaraciones). | Un helper único de visibilidad **más un candado estático**: si un archivo fuera de una lista blanca lee la tabla, el build falla (patrón de los `check:*`). Es la forma real de cumplir «se aplica en API y en base de datos». |
| H3 | **El título se copia fuera del ticket.** | `notification_log.payload` guarda el `title` y la campana lo lee de ahí; el correo va como `[folio] título`; el aviso de `sla.service` también. | El texto neutro se aplica **al escribir**, no al mostrar. |
| H4 | **Adjuntos por URL prefirmada.** | `detail()` firma la URL con **600 s** de vida (`attachments.service.ts`). La matriz sólo puede garantizar el acceso **al emitirla**; una URL reenviada vale 10 minutos. | Vida corta en confidenciales (propuesta 60 s) y declararlo como límite. |
| H5 | **«Sin prioridad» no es sólo configuración.** | `requests.priority` es `NOT NULL` con CHECK; el barredor de SLA marca falla «sin política para <prioridad>»; la bandeja ordena por prioridad; `SdPriority` viaja tipada por toda la API y la pantalla. | La base conserva un valor **neutro interno que nunca se publica**; la cola declara `uses_priority=false` y `sla_enabled=false` → la API manda `priority: null`, no hay plazo, el barredor la salta, la pantalla no pinta chip. Evita volver nulable la columna y tocar los 11 sitios. |
| H6 | **La marca no es inmutable por sí sola.** | `app_runtime` tiene `UPDATE` sobre `requests`. | **Trigger** que rechace cambiar `confidential` (y sacar el ticket a una cola no confidencial). Una regla de código no basta. |
| H7 | **Quien levanta ≠ el solicitante.** | La Mesa deja levantar un ticket **a nombre de otra persona**: un agente de TI podría mandarlo a RH. | Lo ven sólo el solicitante y los miembros de RH; levantar a nombre de otro hacia una cola confidencial sólo lo hacen miembros de esa cola. |
| H8 | **Reportes y KPIs.** | `reports.service` cubre todas las colas con SQL directo; `stats` también. | Excluir lo confidencial del global; el de RH va aparte, con mínimo de casos y revisión de **supresión complementaria** (que no se deduzca restando totales). |
| H9 | **Bitácora de Sistemas.** | El puerto hoy no hace nada, pero la unificación está preparada. | El puerto filtra confidenciales, con test. |

### 2.3 RLS por ticket en la base: **no ahora**
Hoy la base sólo fija el tenant por sesión (`app.tenant_id`). Agregar el actor tocaría `TenantKnexService`, **compartido por todo el repo**. Además el cron de SLA, los avisos y «Mi trabajo» corren **sin actor** y verían 0 filas de RH: se leería «estoy al día», un valor por defecto disfrazado (ADR-056). Alternativa: trigger de inmutabilidad + candado estático + (si hace falta después) separar el texto sensible a una tabla propia con RLS por pertenencia.
**Límite declarado:** quien tenga acceso directo a la base como superusuario puede leer y editar. Esto protege de la aplicación, no del administrador de base de datos.

---

## 3. Decisiones de diseño

### 3.1 Propuestas (no resueltas: confirmar con Sistemas/RH antes del sprint que las usa)

| # | Duda | Propuesta |
|---|---|---|
| **R1** (A) | ¿Dónde vive la marca? | `queues.confidential`; al crear el ticket **se copia y ya no cambia** (trigger). El ticket **no puede** declararse confidencial ni no confidencial por el cliente: la base lo fija desde la cola. |
| **R2** (B) ✅ | ¿Qué es «información básica» del administrador? | Folio, cola, fecha de alta, estado y fecha de resolución. **Sin** título, descripción, hilo, adjuntos, ni nombre del solicitante, **ni conteos por categoría**. La **API** tampoco envía los campos ocultos (no basta esconderlos en pantalla). **Confirmado tal cual por el dueño de la Mesa el 2026-11-12.** |
| **R3** (C, D) ✅ | ¿Qué significa «sólo entre responsables» y qué pasa al salir de RH? | **Un ticket de RH NO se puede transferir a una cola no confidencial** (si no, los miembros de TI verían un ticket de RH). Entre Lesly y Tania se usa **reasignar**, no transferir. Hacia otra cola confidencial: sólo un coordinador, y sólo hacia un coordinador de la cola destino. **Confirmado por Sistemas el 2026-10-06.** |
| **R4** (E) ✅ | Mínimo de casos en reportes. | `queues.report_min_cases`, configurable; propuesta inicial **5**. Bajo el mínimo se muestra «—». **Confirmado tal cual el 2026-11-12.** |
| **R5** (F) | SLA sin prioridad. | v1 **sin SLA en RH**: se declara «—», nunca 0. El SLA calibrado queda para después. |
| **R6** (G) | Responsable por omisión. | Ninguno (son dos coordinadoras): el ticket queda «Sin asignar» y lo ven ambas. |
| **R7** (H) ✅ | Categorías. | **Resuelto por Sistemas el 2026-10-06: las 10 de §3.3** (nómina, vacaciones y permisos, incapacidades, altas y bajas, constancias y documentos, credenciales y uniformes, capacitación, conflicto laboral, prestaciones y préstamos, datos personales y expediente). Se afinan con RH al abrir. La ubicación es opcional. |
| **R8** ✅ | **¿Cómo llega un ticket a RH?** (las decisiones 1 y 2 del plan dicen «redirige la solicitud a RH»). | **Resuelto por el dueño de la Mesa el 2026-11-12: las DOS puertas.** (a) La persona **elige explícitamente el área RH** al levantar el ticket (con el aviso «esta solicitud será confidencial»); y (b) un botón **«Reporte confidencial»** en el formulario de cualquier área, que **manda el reporte a la cola RH** para que sólo lo vea RH. Cómo se respeta R1 con (b): ver «Decisiones 2026-11-12» y **MSH.5**. ~~Sin un botón de «reporte confidencial» dentro de otra cola~~ (propuesta anterior, reemplazada). |
| **R9** | ¿Quién ve un ticket levantado a nombre de otra persona? | Sólo el solicitante y los miembros de RH (H7). |

### 3.3 Categorías de RH (resueltas por Sistemas el 2026-10-06)

Son las más comunes del departamento; se **siembran en MSH.4 como configuración** (nada de código) y se afinan con RH cuando abra. Toda la cola es confidencial, así que ninguna categoría necesita su propia marca. Ninguna exige ubicación.

| Categoría | Peticiones típicas |
|---|---|
| Nómina | Aclarar un pago o un descuento, recibo de nómina no recibido o con error, pago incompleto o retrasado, aguinaldo, PTU, finiquito o liquidación |
| Vacaciones y permisos | Solicitar vacaciones, consultar días disponibles, permiso con o sin goce de sueldo, cambio de turno, día por evento personal |
| Incapacidades | Entregar una incapacidad del IMSS, dudas sobre el pago durante la incapacidad, reincorporación |
| Altas y bajas | Alta de nuevo empleado, renuncia, baja, trámites de IMSS e Infonavit, entrega de documentos de ingreso |
| Constancias y documentos | Carta laboral o constancia de trabajo, constancia de sueldo para un crédito, constancia de semanas cotizadas, copia de contrato |
| Credenciales y uniformes | Credencial nueva o por pérdida, reposición de uniforme o equipo de seguridad |
| Capacitación | Solicitar un curso, constancias de capacitación, dudas sobre la inducción |
| Conflicto laboral | Queja contra un compañero o jefe, acoso, discriminación, desacuerdo con una sanción |
| Prestaciones y préstamos | Fondo de ahorro, préstamo de nómina, seguro de vida o gastos médicos, vales, beneficios |
| Datos personales y expediente | Cambiar domicilio, cuenta bancaria, estado civil, beneficiarios o contacto de emergencia; corregir datos en el expediente |

⚠️ «Altas y bajas» y «Datos personales y expediente» disparan trámites con **otras áreas** (TI crea el usuario, Mantenimiento entrega equipo): hoy no se pueden coordinar desde la Mesa. Es el caso de los **tickets padre-hijo** (fuera de v1) y por eso un ticket de RH **no sale** a otra cola (R3).

### 3.2 Reglas que se heredan de la Mesa
Folio único `SRV-AAAA-NNNNN`; mismos estados para todas las áreas más motivo de pausa; quién atiende qué área vive en `queue_members` (coordinador/técnico) y las claves `SERVICIO_*` siguen siendo capacidades; todo es **configuración, nunca lógica por nombre de cola**; no hay permisos nuevos.

---

## 4. Modelo de datos (MSH.1, todo aditivo e idempotente)

| Objeto | Cambio |
|---|---|
| `servicedesk.queues` | `+ confidential boolean NOT NULL DEFAULT false`, `+ uses_priority boolean NOT NULL DEFAULT true`, `+ sla_enabled boolean NOT NULL DEFAULT true`, `+ report_min_cases integer NOT NULL DEFAULT 5` (CHECK ≥ 1). TI y Mantenimiento quedan idénticos. |
| `servicedesk.requests` | `+ confidential boolean NOT NULL DEFAULT false`. **Trigger `BEFORE INSERT`**: fija `confidential` desde la cola (no se puede falsificar). **Trigger `BEFORE UPDATE`**: rechaza cambiar `confidential`, y rechaza mover un ticket confidencial a una cola no confidencial. |
| `notification_log` | Sin esquema nuevo: en confidenciales el `payload` se **escribe** neutro (H3). |
| Contrato (`libs/contracts`) | `SdRequestRow.priority: SdPriority \| null`, `confidential: boolean`, y un DTO `SdRequestBasic` (la vista del administrador). El cambio de tipo de `priority` toca pantallas de TI y Mantenimiento: lleva regresión. |

**Sin permisos nuevos** → sin re-login.

---

## 5. Plan por sprints (BD → lógica → pantalla)

Una rama y un PR por sprint. Migraciones aditivas, idempotentes y reversibles, **nunca contra producción**. Orden: base, lógica con pruebas, pantalla.

| Sprint | Contenido | Se cierra cuando |
|---|---|---|
| **MSH.0** Reconocimiento | **Hecho como análisis (§2).** Queda: confirmar en el código del momento que `MS.7.1` y `MS.7.6` están mergeados y que `accesoATicket` existe. | Compuerta de entrada verificada y R1–R9 respondidas. |
| **MSH.1** ✅ Base de datos | Columnas de cola, `requests.confidential` y sus **dos triggers**. Pruebas de subida y reversa en copia. | Un ticket no puede cambiar su marca ni salir a una cola no confidencial, ni por SQL con `app_runtime`. |
| **MSH.2** ✅ Lógica y pruebas | `accesoATicket` completo (incluye `basico` para el administrador); `queue_members` de una cola confidencial sólo los edita su coordinador (H1); **candado estático** de lecturas (H2); `me-work`/`me-tasks` acotados por cola (H2); avisos neutros **al escribir** (H3); URL prefirmada corta (H4); modelo sin prioridad y barredor que salta la cola (H5); levantar a nombre de otro (H7); transferencia (R3); reportes con mínimo y supresión complementaria (H8); filtro del puerto de Bitácora (H9). | Cada regla probada **rompiéndola a propósito**. TI y Mantenimiento sin regresión. |
| **MSH.3** ✅ Pantalla | Aviso «esta solicitud será confidencial» al elegir RH; formulario sin preguntas de prioridad; **sin semáforo ni chip** en listados y fichas de RH; vista limitada del administrador; bandera y mínimo de casos en `/servicio/configuracion`. Todo en español. | E2E pasando. |
| **MSH.4** Siembra y verificación cruzada | La cola RH **sólo con configuración** (cola confidencial, sin prioridad ni SLA, categorías validadas, Lesly Berber y Tania Solorio coordinadoras, con `SERVICIO_ATENDER`+`SERVICIO_COORDINAR` individuales; la cola ligada al código de aviso `rh`, SIN sembrar el aviso: se carga con el texto aprobado; sin aviso vigente el servidor rechaza con 409). **Nace apagada**: se enciende sólo con PRV.0/PRV.1/PRV.3 aprobados. Se siembra **por migración**, no desde «Nueva área»: desde MS.8.2 la pantalla no deja crear una cola confidencial sin coordinación. Se corre la **matriz de 20 casos**. | Matriz en verde, caso por caso; los fallos se reportan, no se maquillan. |
| **MSH.5** Botón «Reporte confidencial» (R8-b, 2026-11-12) | En el formulario de cualquier área, el botón cambia el destino a la cola RH (no marca confidencial un ticket de otra cola: R1 intacta). Sólo aparece con la cola RH encendida. | Casos 21–24 de «Decisiones 2026-11-12», cada uno con su negativa. |

**Regla de entrada de MSH.4:** nunca se siembra la cola antes de que el acceso por cola y la confidencialidad pasen sus pruebas.
**Fuera de v1:** tickets padre-hijo (altas de empleado), campos extra, SLA calibrado, ruteo por ubicación y definir «urgente» en RH.

### Avance — MSH.1 construido (2026-10-08)

- **Decisiones R1, R4 y R5 aprobadas para construir** por el dueño de la Mesa el 2026-10-08, tal como están escritas arriba (la marca vive en la cola y el ticket la copia sin poder cambiarla; mínimo de 5 casos; RH v1 sin prioridad ni SLA). ⚠️ Siguen **pendientes de validar con RH** antes de MSH.4; R2, R6, R8 y R9 no se usaron todavía y siguen como propuestas.
- **Migración `20261008160900_servicedesk_confidencial_base`** (aditiva, idempotente, reversible; marca con la hora real de creación). **Ninguna cola es confidencial todavía** (la siembra es MSH.4): TI y Mantenimiento quedan exactamente como estaban y ningún ticket existente cambia.
  - `queues.confidential`, `uses_priority` (default `true`), `sla_enabled` (default `true`), `report_min_cases` (default 5, CHECK ≥ 1) y `requests.confidential`.
  - **Tres defensas en la base** (R1: «una regla de código no basta»; `app_runtime` tiene `UPDATE`): (1) `BEFORE INSERT` en `requests` — la marca **se copia de la cola** y no se puede falsificar, ni hacia arriba ni hacia abajo; (2) `BEFORE UPDATE OF confidential, queue_id` en `requests` — la marca **no cambia nunca** y el ticket sólo se mueve a una cola de **su misma clase**; (3) `BEFORE UPDATE OF confidential` en `queues` — la marca de una cola **con tickets** (también dados de baja) no se cambia.
  - Son `SECURITY INVOKER` a propósito (leen `queues` con el RLS de quien escribe) y se disparan sólo con `UPDATE OF <columnas>`: el resto de los UPDATE de `requests` no paga nada.
- **⭐ Dos cosas que van MÁS ALLÁ del plan, declaradas:** (a) el plan prohibía sacar un ticket confidencial a una cola no confidencial; la base ahora garantiza el **invariante completo** `requests.confidential = queues.confidential` de su cola, o sea **también se rechaza el sentido contrario** (un ticket normal no entra a una cola confidencial: quedaría con la marca equivocada); (b) el **tercer trigger** (sobre `queues`) no estaba en el plan: sin él, apagar la marca de la cola dejaría tickets confidenciales dentro de una cola «normal» que ve TI. Una cola **sin** tickets sí se puede ajustar (es lo que hace la siembra).
- **Lo que NO se bloquea en la base (regla de MSH.2):** confidencial → **otra** confidencial es posible a nivel de base; *quién* puede es R3 (sólo coordinación hacia coordinación). Tampoco se impide al `confidential` de una cola dejar a una cola **vacía** en el estado equivocado: depende de quién edita colas (MSH.2).
- **`down` se NIEGA** si ya hay una cola o un ticket confidenciales (borrar la columna les quitaría la marca en silencio: justo lo que esto previene).
- **Pruebas:** `test-newdb-confidencial-base` **32 aserciones**, cada defensa con su negativa y su control positivo, **también actuando como `app_runtime`**; **cada trigger apagado por separado pone en rojo lo suyo** (sin el INSERT: 11 rojos; sin el de `requests`: 7; sin el de `queues`: 5). Regresión: smoke de la Mesa **130/0** y E2E **730/0** con los triggers activos (la inserción de tickets pasa por el trigger y nada se rompió).
- **Despliegue:** puede aplicarse en cualquier momento — el código actual no lee las columnas nuevas (`accesoATicket` ya espera `confidential`, que ahora llega siempre `false`) y los triggers sólo restringen lo confidencial, que aún no existe. Una por una, con `apply-one-migration-prod.js`, como siempre.
- **Siguiente (hecho en MSH.2):** lógica: `accesoATicket` completo con `basico`, candado estático de las 9 lecturas de `servicedesk.requests`, avisos neutros al escribir, URL prefirmada corta, modelo sin prioridad, levantar a nombre de otro y R3.

### Avance — MSH.2 construido (2026-10-08)

Lógica de la cola confidencial, **sin migración nueva** (usa las columnas de MSH.1) y **sin pantalla** (MSH.3). Hoy ninguna cola es confidencial, así que nada cambia para TI ni Mantenimiento: lo nuevo se activa cuando MSH.4 siembre la cola de RH.

- **Acceso por ticket** (`accesoATicket` → `completo | basico | ninguno`): el administrador (god-mode) ve un ticket confidencial en **vista limitada** — folio, cola, estado y fechas; **la API no envía** título, descripción, hilo, adjuntos, quien reportó, categoría ni quien lo atiende (`basic: true`). Quien es de la cola lo ve completo; el resto, **404**.
- **Sin oráculo (R2):** con cualquier filtro de contenido (texto, categoría, ubicación, prioridad, persona) el god-mode **no recibe** filas confidenciales ni su conteo; si no, buscar «despido» respondería si hay un caso. Quien es de la cola puede filtrar lo que quiera en la suya.
- **H1 — quién administra la cola:** una cola confidencial (miembros, categorías, campos, la cola misma) **sólo la administra su coordinación**, no el god-mode. Las banderas `confidential`, `uses_priority`, `sla_enabled` y `report_min_cases` (entero 1–1000) se editan desde la configuración y se validan; el trigger de MSH.1 impide cambiar `confidential` con tickets.
- **H2 — candado estático** `scripts/check-service-desk-confidential-reads.js` (registrado como `sd-confid` en `compuertas.js`, entra al push, 150 ms): lista **cerrada** de los 10 archivos que mencionan `servicedesk.requests`, cada uno con la razón por la que es seguro; un lector nuevo **rompe el build**. Tiene `--self-test` (control + 3 negativas) y se probó con un archivo lector falso. `me-work` y `me-tasks` ya estaban acotados por cola/asignado (MS.7.18).
- **H3 — avisos neutros al escribir:** el aviso de un ticket confidencial lleva «Solicitud confidencial», sin el título ni el texto del comentario (campana, correo, WhatsApp y `notification_log.payload`); la prioridad no se publica. **H4:** la URL prefirmada de un adjunto confidencial vive **60 s** (600 s las demás). **H9:** la Bitácora no recibe eventos de tickets confidenciales (y si no puede saberlo, **no manda el lote**).
- **R5 — sin prioridad ni SLA:** en una cola con `uses_priority=false` / `sla_enabled=false` se guarda la prioridad neutra interna (`media`, que nunca se publica), la API devuelve `priority: null`, no se calculan plazos, no hay semáforo, cambiar la prioridad da **409** y el barrido del SLA **salta la cola**. `reanudar` sin SLA sólo libera la pausa.
- **H7 — a nombre de otro:** levantar una solicitud confidencial **a nombre de otra persona o de otra área** exige ser **miembro real** de esa cola (`esMiembroDeCola`; el god-mode no cuenta). **R3 — traslado:** un ticket confidencial no sale a una cola normal ni uno normal entra a una confidencial (**409**, con el mensaje de cada caso).
- **H8 — reportes:** lo confidencial **no entra a los reportes de varias áreas** (tampoco al global del god-mode) y el reporte de su cola sólo lo pide **su coordinación** (el god-mode recibe 403 y ni la ve en el selector). Pasa por el **mínimo de casos** de la cola (`report_min_cases`): con menos, el reporte entero se **suprime** (`suprimido`, ninguna cifra); cada categoría/ubicación/recurrente con menos casos se oculta y, si queda **una sola** oculta, **también la visible más chica** (si no, `total − visibles` la revelaría). Lo ocultado se declara en `no_medido`. También el tablero del god-mode y la carga de agentes **no cuentan** lo confidencial.
- **Pruebas:** 43 aserciones nuevas del E2E HTTP (bloque 35, con usuarios de permiso mínimo: coordinación y técnico de RH, administrador, solicitante, TI) → **773 ✅ / 0 ❌** (base 730); service-desk **274** specs (+3 archivos de dominio nuevos o ampliados con sus negativas); `contracts` 469; smokes `test-newdb-service-desk` 130/0 y `test-newdb-confidencial-base` 32/0. **Cada defensa se probó rompiéndola a propósito** (5 mutaciones juntas: anti-oráculo, aviso neutro, barrido del SLA, exclusión en reportes y administración por el god-mode → 8 rojos exactos, cada uno en la aserción que le toca).
- **Cambios de comportamiento (declarados):** (1) el contrato ahora trae `priority: SdPriority | null`, `basic?`, `confidential?` y las banderas de cola (la app compila; las etiquetas de prioridad con `null` se vuelven seguras en MSH.3); (2) el tablero del god-mode, la carga de agentes y los reportes globales excluyen lo confidencial — hoy no hay nada confidencial, así que ningún número cambia.
- **Límites que se DECLARAN:** (a) un superusuario de la base (o quien tenga `postgres`) **sí lee** los tickets — la confidencialidad es de aplicación y de roles de la API, no cifrado; (b) el requisito «un cambio de miembros de RH debe ser visible para RH» se cumple **por construcción** (sólo su coordinación puede cambiarlos); no hay un aviso aparte; (c) **arranque de la cola:** el god-mode no puede agregar miembros a una cola confidencial, así que **la siembra de la primera coordinación es por script/SQL (MSH.4)**; (d) la URL de 60 s y el filtro de la Bitácora **no se midieron de punta a punta** (no hay bucket en el entorno de prueba y el puerto de Bitácora no hace nada hoy): se cubren con los specs de `vidaDeUrlAdjunto` y `sinConfidenciales`; (e) los subtotales de `totales` (resueltos, abiertos…) de un reporte que sí pasa el mínimo no se suprimen por separado.
- **Despliegue:** **primero** la migración de MSH.1 (este código lee `queues.confidential`, `uses_priority`, `sla_enabled`, `report_min_cases` y `requests.confidential`; sin ellas la API falla), **luego** el código. No hay migración propia ni permiso nuevo → sin re-login.
- **Siguiente (hecho en MSH.3):** MSH.3 (pantalla): aviso «esta solicitud será confidencial», formulario sin preguntas de prioridad, sin semáforo ni chip, vista limitada, banderas en `/servicio/configuracion`, etiquetas con `priority: null`.

### Avance — MSH.3 construido (2026-10-08)

La pantalla de la cola confidencial, sobre el contrato de MSH.2. **Sin migración, sin permiso nuevo, sin endpoint nuevo.** Hoy ninguna cola es confidencial, así que ninguna pantalla cambia para TI ni Mantenimiento hasta que MSH.4 siembre RH.

- **Nueva solicitud:** al elegir una categoría de un área confidencial aparece, **antes** de escribir, el aviso «Esta solicitud será confidencial: sólo la verán tú y el equipo de [área]. Quien administra la Mesa de Servicio no verá su contenido.» (sólo ahí). En un área sin prioridad **no se pregunta** impacto, riesgo ni «Me impide trabajar», ni se promete que «el sistema propone la prioridad»; lo enviado va neutro (no arrastra un «bloquea» marcado antes en otra área).
- **Bandeja y ficha — sin semáforo:** donde la API manda `priority: null` no se pinta chip de prioridad (ni «—» disfrazado de chip), ni «Sin plazo», ni «Afecta», ni el selector «Cambiar prioridad». Las filas y fichas confidenciales llevan la marca «Confidencial».
- **Vista limitada del administrador:** la fila se rotula «Solicitud confidencial» (sin categoría, persona ni prioridad) y la ficha muestra sólo folio, área, estado y fechas, con una nota que dice por qué; **sin hilo, sin acciones, sin quién reportó ni quién atiende**. No es esconder con CSS: el servidor ya no envía esos datos (MSH.2) y la pantalla no pinta nada que los sugiera.
- **Configuración (`/servicio/configuracion`):** por cola, tres casillas (**Confidencial**, **Usa prioridad**, **Mide plazos**) que mandan sólo la que cambió, y — en una cola confidencial — el **mínimo de casos del reporte** (entero 1–1000: uno inválido no viaja y se avisa por qué). Una cola sin prioridad no ofrece «Prioridad sugerida por». Lo que el servidor rechaza (p. ej. confidencial con solicitudes ya levantadas, o editar una cola ajena) se muestra con su razón.
- **Reportes:** un reporte **suprimido** (menos casos que el mínimo) muestra «Reporte no disponible» con el mínimo y el motivo, **sin KPIs, tablas ni ceros**; sin prioridades no se pinta la tabla «Por prioridad».
- **Ayudas puras** (`servicio/confidencial.ts`, con spec): `etiquetaPrioridad` (null → sin etiqueta), `tituloVisible`, `plazoDeFila`, `avisoConfidencial`.
- **Pruebas:** 4 specs de componente nuevos + 1 de ayudas (**+31 aserciones**, `nx test view` 2543 ✅ / 3 ❌ — los 3 son de otros módulos: guard de landing de Compras y QR de Caja General, ya rojos en `main`); cada defensa con su **negativa** y su control, y **probadas rompiéndolas** (con la vista limitada, el «Afecta» y el selector de prioridad apagados, 3 de 4 aserciones de la ficha se ponen en rojo). Gates estáticos limpios (template-literals, tokens, primeng, tablas densas).
- **Cambios de comportamiento (declarados):** una fila o ficha con `priority: null` ya no muestra chip ni «Afecta»; hoy sólo ocurre en áreas sin prioridad (ninguna existe aún).
- **Lo que NO se hizo / se DECLARA:** (a) **sin validación visual en navegador** — la regla del proyecto es no levantar `nx serve` en sesión; está cubierto por pruebas de DOM y falta mirarlo en pantalla antes de MSH.4; (b) la tarjeta de **plazos (SLA) por cola** no avisa que una cola «sin plazos» los ignora; (c) en «Nueva solicitud» el bloque «a nombre de otra persona» sigue visible hacia un área confidencial (el servidor lo rechaza con 403 salvo para miembros del área; la pantalla no sabe la membresía); (d) la casilla «Confidencial» no se deshabilita aunque la cola tenga solicitudes: la base lo impide y la pantalla muestra el motivo.
- **Despliegue:** sólo código de `apps/view`, después de MSH.2 en el servidor. Sin re-login.
- **Siguiente:** MSH.4 — siembra de la cola RH y la matriz de 20 casos (necesita a Lesly Berber y Tania Solorio como usuarias, la validación de RH de R1/R4/R5 y la revisión legal/privacidad).

### Avance — PRV.2 construido (2026-10-12) — consentimiento del aviso de privacidad

Primer paso de código del plan legal ([`FASE_MSH_PRIVACIDAD_Y_RETENCION`](FASE_MSH_PRIVACIDAD_Y_RETENCION.md)); es una de las **condiciones para abrir RH** y es independiente de la siembra (MSH.4). **Hoy no cambia nada para nadie**: ninguna cola exige aviso todavía.

- **Qué hace:** una cola puede exigir un aviso de privacidad (`queues.privacy_notice_code`). Levantar un ticket ahí exige haber aceptado la **versión vigente** del aviso: el formulario muestra el aviso y una casilla sin marcar que **bloquea el envío**, y **el servidor** rechaza el ticket si falta (400), si el aviso cambió (400) o si no hay versión publicada (409, *fail-closed*). Se guarda **quién aceptó, qué versión y con qué ticket**, en la misma transacción que el ticket.
- **El consentimiento es de la persona titular:** si quien atiende levanta el ticket a nombre de otra persona, **su casilla no consiente por ella** (409 hasta que la persona acepte).
- **La evidencia no se reescribe** (en la base, no en el código): el texto de un aviso publicado no se edita, el estado sólo avanza (borrador → vigente → retirado) y las aceptaciones no se modifican ni se borran desde la API.
- **Migración `20261012081459_servicedesk_privacidad_consentimiento`** (aditiva, idempotente, reversible; `down` se niega si ya hay aceptaciones). **No siembra ningún aviso.**
- **Pruebas:** `test-newdb-privacidad-consentimiento` **38 ✓** (cada defensa con su negativa y su control; **cada una apagada por separado pone en rojo lo suyo**: ambos triggers, el índice de una sola vigente y el permiso de UPDATE/DELETE); función pura de decisión (9 casos, 283 en `service-desk`); 7 specs del formulario (`view` 2931 ✅); bloque 36 del E2E HTTP. ⚠️ **El bloque 36 del E2E está escrito y con sintaxis verificada pero NO se corrió**: la regla del proyecto impide levantar el backend en la sesión; hay que correrlo (`http-service-desk-test.js`) antes de abrir RH.
- **Despliegue:** migración **antes** del código (el servicio lee `queues.privacy_notice_code` y las dos tablas nuevas). Sin permisos nuevos → sin re-login.
- **Declarado, no construido:** pantalla de administración de avisos (se publican por SQL o desde la siembra de MSH.4); el texto del aviso (PRV.1, legal); quién consiente cuando se levanta a nombre de una persona que nunca ha aceptado (pregunta para legal).

### Decisiones 2026-11-12 — R8, R2/R4 y el borrador del aviso

Las tomó el dueño de la Mesa. Lo que se midió en producción ese día (sólo lectura, `system_identifier` verificado):

- **MSH.1, MSH.2, MSH.3 y PRV.2 están en producción**: las dos migraciones están aplicadas y la pantalla vive en el
  código desplegado.
- `servicedesk.privacy_notices` tiene **0 avisos** y **no existe** una cola `rh`.
- `lesly_berber` y `tania_solorio` existen y están activas con rol `administrativo`, pero **sólo pueden reportar**: no
  tienen `SERVICIO_ATENDER` ni `SERVICIO_COORDINAR`.

**1. La parte legal queda pendiente.** El dueño pidió un aviso estándar como punto de partida:
[`FASE_MSH_AVISO_DE_PRIVACIDAD_RH`](FASE_MSH_AVISO_DE_PRIVACIDAD_RH.md) (PRV.1, **borrador para Legal**). Trae:

- el aviso integral;
- el simplificado y el texto de la casilla, que ya caben en las restricciones de `privacy_notices` (909 y 168
  caracteres con los `[…]`);
- la línea corta;
- la lista de lo que Legal revisa.

**PRV.0, PRV.1 aprobado y PRV.3 siguen siendo condición para ENCENDER la cola**, no para construirla.

**2. R8 — las dos puertas.**

- **(a) Elegir el área RH:** ya existe (MSH.3).
- **(b) El botón «Reporte confidencial»:** es nuevo y se construye en **MSH.5**. Para no romper R1 (la marca vive en
  la cola y el cliente no la declara), el botón **no vuelve confidencial un ticket de TI, Mantenimiento ni Compras**:
  **cambia el destino a la cola RH**. El ticket nace en RH y hereda la marca de la base, como cualquier ticket de RH.

Lo que hace el botón (diseño a confirmar en la revisión de pantalla, no en el negocio):

- conserva el título y la descripción que la persona ya escribió;
- **descarta** la categoría y las preguntas del área de origen, porque no aplican a RH, y pide elegir una categoría de RH;
- muestra el aviso «será confidencial» y la casilla del aviso de privacidad;
- **no deja rastro en la cola de origen**: no se crea un ticket allá ni se avisa a sus miembros.

**Sólo se muestra si existe una cola RH encendida**. Sin ella el botón no aparece, para que nunca prometa algo que no
puede cumplir.

**3. R2 y R4 se confirman tal cual:** el administrador ve folio, cola, fechas y estado; los reportes tienen un mínimo
de 5 casos.

**Casos que MSH.5 agrega a la matriz (§6):**

| # | Caso | Esperado |
|---|---|---|
| 21 | Desde el formulario de TI, la persona pulsa «Reporte confidencial» y envía | El ticket nace en **RH**, `confidential = true`; los miembros de TI no lo ven, ni en lista, ni en la búsqueda, ni en los avisos |
| 22 | Mismo caso, con categoría y preguntas de TI ya llenas | El ticket de RH **no** guarda las respuestas de TI |
| 23 | Con la cola RH apagada o inexistente | El botón no aparece y la API rechaza el envío a RH |
| 24 | Sin marcar la casilla del aviso | No se envía (PRV.2, 400) |


### Estado 2026-12-24 — RH pide su área, y el PR #539 se cerró sin fusionar

- **El PR #539** era la siembra de MSH.4: la cola `rh` confidencial y apagada, las 10 categorías, las dos coordinadoras
  del plan con sus llaves y la cola ligada al aviso `rh`. **Se cerró sin fusionar el 2026-11-25, sin comentario.** El
  código sigue en `refs/pull/539/head`.
- **RH pidió su área el 2026-12-18.** Ese día se le preguntó a Edgar (tarjeta #35 del Tablero) por qué se cerró y si
  aprueba rehacer la siembra apagada mientras Legal revisa. Sin respuesta al 2026-12-24: ese día Edgar fusionó el PR
  de docs que lo dejó escrito (#913), pero la tarjeta sigue sin contestar.
- **Medido el 2026-12-24 (prod, sólo lectura):** no existe el área `rh`, no hay áreas confidenciales y hay 0 avisos de
  privacidad. Las dos coordinadoras del plan siguen sin `SERVICIO_ATENDER` ni `SERVICIO_COORDINAR`; la jefatura de
  Capital Humano tiene las dos y no estaba en el plan.
- **Recomendación:** rehacer la siembra sobre el `main` de ese día, **apagada** y probada en una copia. Apagada no expone
  nada: sin un aviso vigente, el servidor rechaza cualquier solicitud a RH (PRV.2, en prod). Queda lista para encender
  el día que Legal apruebe.
- **Lo que falta para encender, en orden:**
  1. El «sí» de Edgar, y el motivo del cierre de #539 para corregirlo antes de rehacerla.
  2. Que RH confirme quién coordina: las dos del plan, la jefatura o las tres.
  3. Legal: las 6 decisiones de PRV.0, el aviso aprobado (PRV.1) y el procedimiento manual con su responsable (PRV.3).
     El paquete está armado fuera del repo; falta saber a quién se le manda. Se le suma una pregunta de
     [`FASE_MS9`](FASE_MS9_SALIDAS_TIEMPO_Y_BITACORA.md) (D35: medir la productividad de cada persona).
  4. La migración en prod después del merge, el re-login de quien coordine, cargar el aviso aprobado y encender.

---

## 6. Matriz de verificación cruzada (20 casos)

Todas deben **fallar al intentar ver o filtrar** el ticket confidencial, salvo las del solicitante y las de RH.

| # | Quién | Intenta | Resultado esperado |
|---|---|---|---|
| 1 | Agente de TI | Abrir el ticket por URL directa | Denegado |
| 2 | Coordinador de Mantenimiento | Verlo en bandeja, búsqueda y «Mi trabajo» | No aparece |
| 3 | Administrador | Abrir el detalle | Sólo campos básicos, y la **API** tampoco envía los ocultos |
| 4 | Otro solicitante | Abrirlo | Denegado |
| 5 | El solicitante | Abrir su ticket | Lo ve completo |
| 6 | Lesly y Tania | Ver tickets de RH | Ven todos los de RH, ninguno de TI ni Mantenimiento |
| 7 | Cualquiera | Descargar un adjunto sin acceso al ticket | Denegado al emitir la URL (la ya emitida vence ver #19) |
| 8 | Sistema | Avisos por correo, WhatsApp y campana | Texto neutro; destinatarios sólo solicitante y miembros de RH |
| 9 | Sistema | Reportes con pocos casos | «—» bajo el mínimo; no se deduce restando totales |
| 10 | Agente no coordinador | Transferir el ticket | Denegado |
| 11 | Coordinador de RH | Transferir a una cola **no confidencial** | Denegado (R3). A otra confidencial sólo hacia un coordinador de esa cola |
| 12 | Cualquiera | Quitar la marca a un ticket ya creado | Imposible, ni por API ni por SQL con `app_runtime` ni cambiando la cola |
| 13 | Sistema | Pruebas existentes de TI y Mantenimiento | Siguen pasando |
| **14** | Agente de TI | «Mi trabajo» (por asignar / a tu cargo) | Los conteos **no incluyen** tickets de RH |
| **15** | Cualquiera | Leer la campana y `notification_log` | Sin título del ticket confidencial |
| **16** | Administrador | Agregarse como miembro o coordinador de RH | Denegado; sólo un coordinador de RH administra sus miembros |
| **17** | Sistema | Barredor de SLA sobre RH | Sin avisos y **sin «falla: sin política»** |
| **18** | Agente de TI | Levantar un ticket a nombre de otra persona hacia RH | Denegado; sólo miembros de RH |
| **19** | Cualquiera con una URL de adjunto reenviada | Abrirla pasada su vida corta | Expirada |
| **20** | Sistema | Puerto de Bitácora | No recibe eventos de tickets confidenciales |

Más una **prueba de build**: el candado estático falla si un archivo nuevo, fuera de la lista blanca, lee `servicedesk.requests`.

---

## 7. Riesgos y límites declarados

| Riesgo | Tratamiento |
|---|---|
| Fuga por canales secundarios (avisos, adjuntos, búsqueda, «Mi trabajo», reportes, Bitácora) | Cubiertos en H2–H9 y en la matriz. |
| Confidencialidad sólo en la interfaz | Se prueba en API y base (trigger + candado). |
| Reportes que identifican a una persona por celdas pequeñas | Mínimo de casos y supresión complementaria. |
| Superusuario de base de datos | **Límite conocido**, no se resuelve en v1 (§2.3). |
| URL prefirmada reenviada | Vida corta; límite declarado. |
| Datos personales sensibles | Que quien lleve lo legal/privacidad revise el **aviso de privacidad y la retención** antes de abrir RH. |
| Migraciones manuales, una por una | Checklist de orden en cada PR. |

---

## 8. Preguntas abiertas

1. ~~**R3:**~~ ✅ resuelto el 2026-10-06: un ticket de RH **no** sale a una cola no confidencial.
2. ~~**R8:**~~ ✅ resuelto el 2026-11-12: **las dos puertas** (elegir RH y el botón «Reporte confidencial», MSH.5).
3. ~~**R2/R4:**~~ ✅ confirmados tal cual el 2026-11-12.
4. ~~**R7:**~~ ✅ resuelto el 2026-10-06 (las 10 categorías de §3.3); sólo falta afinarlas con RH al abrir.
5. **Alta de usuarios:** medido el 2026-11-12: `lesly_berber` y `tania_solorio` existen y están activas, pero **sin** `SERVICIO_ATENDER` ni `SERVICIO_COORDINAR`. Se les otorgan en la migración de MSH.4. **Remedido el 2026-12-24:** siguen sin las dos llaves; la jefatura de Capital Humano sí las tiene, así que RH confirma quién coordina.
6. **Legal:** ⏳ **pendiente** (decisión del dueño, 2026-11-12). Ya existe el borrador del aviso para revisar: [`FASE_MSH_AVISO_DE_PRIVACIDAD_RH`](FASE_MSH_AVISO_DE_PRIVACIDAD_RH.md). Faltan las 6 decisiones de PRV.0, la aprobación de PRV.1 y PRV.3. **2026-12-24:** el paquete para Legal (PRV.0, PRV.1, PRV.3 y la D35 de MS.9) está armado fuera del repo; falta saber a quién se le manda.
7. **El cierre del PR #539** (2026-11-25, sin comentario): ⏳ se le preguntó a Edgar el 2026-12-18 (tarjeta #35 del Tablero).

---

## Apéndice — Prompt maestro corregido para Claude Code

**Cómo usarlo:** abre Claude Code en la raíz del repo en **modo plan**; **no copies ningún `CLAUDE.md`** (el repo ya tiene el suyo); pega el bloque. Ejecuta **un sprint a la vez** con los prompts de seguimiento. **Cambios respecto al original:** el prerrequisito se verifica **en el código** (no por el número de PR), ya no pide redescubrir lo medido (§2), trae las propuestas R1–R9 para que sólo pregunte lo que sigue abierto y añade el candado estático y los 20 casos.

```
Rol: eres el ingeniero y program manager de la extensión de la Mesa de Servicio a Recursos Humanos (RH) en el repo de la Suite de Mega Dulces.

# Lee primero (y respétalo, no sobrescribas nada)
- CLAUDE.md del repo.
- docs/IMPLEMENTACION/FASES/FASE_MSH_MESA_DE_SERVICIO_HUMANOS.md  (ESTE es el plan: hallazgos H1–H9, propuestas R1–R9, sprints y la matriz de 20 casos).
- docs/IMPLEMENTACION/FASES/FASE_MS7_MANTENIMIENTO.md  (el diseño multi-área del que RH depende).

# Compuerta de entrada (verifícala EN EL CÓDIGO, no por número de PR)
Comprueba que existen y están mergeados: la tabla servicedesk.queue_members, el acceso por cola en libs/service-desk (reemplazo de puedeVer) y una función de acceso por ticket. El PR #269 es SOLO el documento del plan: no cuenta. Si falta algo, DETENTE y dime exactamente qué falta. Nunca se siembra la cola RH antes de que el acceso por cola y la confidencialidad pasen sus pruebas.

# Contexto ya establecido
- Stack: NestJS 11 + Knex + PostgreSQL con RLS forzado por tenant_id (libs/service-desk, schema servicedesk.*), Angular 18 + PrimeNG (apps/view/src/app/modules/servicio), contratos en libs/contracts, vitest y E2E en database/tests/http-service-desk-test.js.
- Folio único SRV; mismos estados para todas las áreas más motivo de pausa; quién atiende qué área vive en queue_members (coordinador/tecnico); las claves SERVICIO_* son capacidades; NO hay permisos nuevos; agregar un área es CONFIGURACIÓN, nunca lógica por nombre de cola.

# Decisiones tomadas por Sistemas (no las cuestiones)
1) Todo ticket levantado a RH nace confidencial. 2) La marca vive a nivel de cola. 3) RH no tiene prioridad, semáforo ni "urgente"; no se hacen las dos preguntas de impacto. 4) Coordinan Lesly Berber y Tania Solorio (rol coordinador), sin técnicos por ahora. 5) El administrador NO ve los tickets confidenciales de RH, sólo información básica. 6) Los reportes de RH son sólo agregados con mínimo de casos. 7) Fuera de v1: padre-hijo, campos extra, SLA calibrado, ruteo por ubicación, definir "urgente". 8) R3 CONFIRMADO: un ticket de RH NO se transfiere a una cola no confidencial; entre las dos coordinadoras se reasigna. 9) Las 10 categorías de RH están decididas (FASE_RH §3.3): nómina, vacaciones y permisos, incapacidades, altas y bajas, constancias y documentos, credenciales y uniformes, capacitación, conflicto laboral, prestaciones y préstamos, datos personales y expediente.

# Hallazgos ya medidos (úsalos, no los redescubras; verifica sólo que sigan vigentes)
H1 el administrador puede agregarse como miembro de RH; H2 hay 9 archivos que leen servicedesk.requests, incluidos me-work.ts y me-tasks.ts (libs/trade); H3 el título se copia a notification_log.payload, al correo y al aviso de SLA; H4 las URLs de adjunto duran 600 s; H5 requests.priority es NOT NULL con CHECK y el barredor de SLA falla sin política; H6 app_runtime puede hacer UPDATE sobre requests; H7 se puede levantar a nombre de otra persona; H8 los reportes y stats cubren todas las colas; H9 el puerto de Bitácora no filtra. No se usa RLS por ticket (ver §2.3 del plan).

# Propuestas a confirmar conmigo (pregúntamelas; no las des por hechas)
R1 la marca la fija la base desde la cola y es inmutable (trigger). R2 "información básica" = folio, cola, fecha de alta, estado y fecha de resolución, sin título, descripción, hilo, adjuntos, solicitante ni conteos por categoría, y la API tampoco envía lo oculto. R4 mínimo de casos configurable por cola, inicial 5, bajo el mínimo "—". R5 RH sin SLA en v1, se declara "—", nunca 0. R6 sin responsable por omisión: "Sin asignar" visible a ambas. R7 (resuelta) ubicación opcional en las categorías de RH. R8 la persona elige RH explícitamente al levantar el ticket, sin botón de "reporte confidencial" en otras colas. R9 un ticket levantado a nombre de otra persona lo ven sólo el solicitante y los miembros de RH.

# Reglas que no se negocian
- Una rama y un PR por sprint. Migraciones aditivas, idempotentes y reversibles; nunca contra producción; en prod se aplican una por una con apply-one-migration-prod.js, nunca migrate:latest.
- Tablas nuevas con tenant_id y RLS forzado. Orden: base de datos, luego lógica con pruebas, al final la pantalla.
- Cada regla de acceso, prioridad o SLA se prueba rompiéndola a propósito una vez y viendo el rojo.
- Lo que no se pudo medir se declara ("—"), no se dibuja como 0.
- La confidencialidad se aplica en la API y en la base (trigger + candado estático), no sólo en la interfaz. Los avisos neutros se escriben neutros, no se enmascaran al mostrar.
- Interfaz y mensajes en español. No inventes reglas de negocio: ante una duda, pregunta.

# Qué hacer ahora (Sprint MSH.0, SOLO LECTURA: no modifiques archivos)
1. Ejecuta la compuerta de entrada y dime el resultado.
2. Verifica que H1–H9 siguen vigentes en el código de hoy y corrige lo que haya cambiado (con rutas de archivo).
3. Revisa cómo MS.7.6 implementó el acceso por ticket y qué falta para que devuelva completo | basico | ninguno.
4. Entrégame: (a) hallazgos nuevos o cambios respecto a H1–H9, (b) el diseño detallado de MSH.1–MSH.4 con archivos a tocar, (c) la lista blanca inicial del candado estático de lecturas de servicedesk.requests, (d) las preguntas que sigan abiertas (R3 y R7 ya están resueltas) y cualquier otra que encuentres.
5. Termina y espera mi aprobación. No avances a MSH.1.
```

### Prompts de seguimiento (uno por sprint, tras aprobar MSH.0)

**MSH.1 — Base de datos**
```
Ejecuta el Sprint MSH.1 del plan aprobado. Rama nueva. Sólo base de datos: columnas confidential / uses_priority / sla_enabled / report_min_cases en queues, requests.confidential y los DOS triggers (BEFORE INSERT fija desde la cola; BEFORE UPDATE rechaza cambiar la marca y sacar un confidencial a una cola no confidencial). Migraciones aditivas, idempotentes y reversibles; tenant_id y RLS en lo nuevo. Pruébalas en una copia, con subida y reversa, y demuestra con app_runtime que NO se puede quitar la marca por SQL. No toques lógica ni pantalla. Resume cómo aplicarlas una por una.
```

**MSH.2 — Lógica y pruebas**
```
Ejecuta el Sprint MSH.2. Rama nueva. En libs/service-desk (y los puntos de libs/trade que lean servicedesk.requests): acceso por ticket completo|basico|ninguno con vista básica del administrador (la API no envía campos ocultos); edición de miembros de una cola confidencial sólo por su coordinador; candado estático de lecturas con lista blanca; me-work y me-tasks acotados por cola; avisos neutros escritos neutros (correo, WhatsApp, campana, notification_log, aviso de SLA); URL de adjunto de vida corta en confidenciales; modelo sin prioridad (priority null en la API, barredor de SLA que salta la cola); levantar a nombre de otro hacia cola confidencial; transferencia según R3; reportes con mínimo de casos y supresión complementaria; filtro del puerto de Bitácora. Escribe las pruebas de los casos 1–20 de la matriz y rompe cada regla a propósito una vez. Corre vitest y el E2E: TI y Mantenimiento no deben tener regresiones.
```

**MSH.3 — Pantalla**
```
Ejecuta el Sprint MSH.3. Rama nueva. En Angular: aviso "esta solicitud será confidencial" al elegir RH, formulario sin preguntas de prioridad, sin semáforo ni chip de prioridad en ningún listado ni ficha de RH, vista limitada del administrador, y la bandera de confidencial y el mínimo de casos en /servicio/configuracion. Todo en español. Corre el E2E y revisa en navegador.
```

**MSH.4 — Siembra y verificación cruzada**
```
Ejecuta el Sprint MSH.4. Rama nueva. Primero confirma que el acceso por cola y la confidencialidad pasan sus pruebas. Después crea la cola RH SOLO con configuración (sin lógica por nombre): cola confidencial, sin prioridad ni SLA, categorías validadas con RH, Lesly Berber y Tania Solorio como coordinadoras. Corre la matriz de 20 casos de FASE_MSH_MESA_DE_SERVICIO_HUMANOS.md y entrégame el resultado caso por caso. Los fallos se reportan, no se maquillan.
```
