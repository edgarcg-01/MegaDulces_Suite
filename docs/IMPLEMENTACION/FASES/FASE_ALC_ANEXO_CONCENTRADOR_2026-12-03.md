# Anexo ALC — «Ahora nosotros seremos el concentrador» (Edgar, 2026-12-03)

> **Pedido literal, registrado sin interpretar:** *«ahora nosotros seremos el concentrador»*,
> después de preguntar *«¿ya podemos ser un concentrador de clientes?»*.
>
> **Cómo lo acota Claude:** la Suite pasa a ser el **maestro del catálogo de clientes** — el lugar
> donde la ficha nace **y donde cambia** — y escribe en las 10 bases de Kepler. Hoy la fase sólo
> contempla el **alta**; el cambio de una ficha ya existente no está construido, y es justo lo que
> produce la divergencia medida acá abajo.
>
> Anexo de [`FASE_ALC_ALTA_DE_CLIENTES.md`](FASE_ALC_ALTA_DE_CLIENTES.md). No lo reemplaza: el §13
> de esa fase sigue siendo la lista de encendido de D1-b.

---

## 1. Qué es hoy el concentrador (medido el 2026-12-03, sólo lectura, `pg-prod`)

`kepler_ods.pv_suc_ip` lo nombra: clave **`SC`**, «Sistema Concentrador», marcado con `c6 = 'SC'`.
Es un **décimo servidor Kepler**, no una sucursal. La forma `md_cat_cli.kpl` corrida ahí repite la
escritura en las nueve con la librería del cliente `pv_sc_lib`; **la base no replica nada** (§4.1).

**Y sigue funcionando.** Testigo independiente de la bitácora: las claves más nuevas de cinco
dígitos (tramo `21000`–`21150`, las altas recientes) viven en **8.93 bases en promedio, y 145 de
151 en las nueve**. El concentrador propaga.

| Universo | Cifra |
|---|---:|
| Claves distintas en `kepler_ods.kdud` | **3,091** |
| Filas (clave × base) | 24,118 |
| Bases que el ODS trae | **9 de 10** — `SC` **no está ingestado**: cero filas |

---

## 2. El problema no es el alta: es el CAMBIO

El alta propaga. Lo que **no** propaga es editar una ficha ya existente en la base de una sucursal.
Medido directamente sobre el dato (no sobre la bitácora), entre las **2,476 claves que viven en las
nueve bases**:

| Lo que diverge | Claves |
|---|---:|
| El **nombre** no es el mismo en todas | **104** |
| El **RFC** no es el mismo en todas | **147** |
| ⛔ La misma clave es **dos clientes distintos** según la base (RFC propio, no genérico) | **74 de 1,116** (6.6 %) |

Control del instrumento: la misma consulta con un valor fijo en lugar del RFC devuelve **0**
colisiones, como debe.

**Las 381 claves que viven en una sola base no son el problema**: 333 están en la sucursal `02` y
son claves de **dos y tres dígitos**, mientras el catálogo real usa cinco. Es herencia vieja de esa
base, no altas locales de hoy.

### ⚠️ Una medición que NO sobrevivió su control, y por eso no se usa

La bitácora `kdlogmov` parecía decir que el concentrador **dejó de propagar en enero de 2026**:
2,358 movimientos sobre `KDUD` repetidos en las nueve bases hasta dic-2025, y **cero** desde
ene-2026 — el mismo corte, en bloque, en **todas** las tablas (`KDFEDIR`, `KDCO`, `KDT1`, `KDMM`…).

Es falso como conclusión. El testigo independiente del §1 (las claves nuevas sí llegan a las nueve)
la refuta, y el volumen de la propia bitácora cae de **20,268 renglones en oct-2025 a ~1,000 al
mes** en 2026. Lo que cambió es **qué registra Kepler**, no qué propaga.

**NO MEDIDO:** por qué la bitácora dejó de registrar la propagación en ene-2026. Hasta saberlo,
`kdlogmov` no sirve para afirmar que algo se escribió en las nueve.

---

## 3. Las capas (C0 → C3)

### C0 · Dato — *el maestro que no leemos*
- ⚠️ **Corregido el mismo día:** esta línea decía «`SC` entra a la ingesta como décima base». No se
  puede: `pv_suc_ip` trae a `SC` **sin host ni puerto** (§5.2). El diseño **deja de depender de él**
  (§5.3) y lo que queda de C0 es la **vista de divergencia** derivada del ODS (§5.5), sin tabla
  nueva. Métrica de salida: por clave y casilla, en qué bases no coinciden.

### C1 · Dominio — *construido, menos el cambio*
- Hecho: el armador (30 columnas de `kdud`, 19 de `kdfedir`), la serie por zona, la reserva de clave
  antes de escribir, la idempotencia por RFC.
- **Falta: el plan de CAMBIO de una ficha** (`UPDATE` casilla por casilla, no `INSERT`), con la
  misma disciplina: qué casilla cambia, en qué bases estaba distinta, y qué queda después.

### C2 · API — *el candado que falta es de configuración, no de código*
- La conexión `KEPLER_PUSH_URL_SC` y los `GRANT` en las 10 (§13 de la fase, puntos 2 y 3).
- El **ensayo** `[ALC.2.9]` desde `md` contra las 10 (escribe y hace ROLLBACK). **Nunca se corrió.**
- Endpoint de cambio de ficha, detrás del mismo `kepler_push_switch` y su tope diario.

### C3 · UI
- La pantalla de alta existe. **Falta la de corregir una ficha** y ver, antes de escribir, en qué
  bases dice otra cosa — que es donde se vuelven visibles las 104 y las 147.

---

## 4. Decisiones

| # | Decisión | Recomendación de Claude | ✅ firma |
|---|---|---|---|
| **D10** | ¿La Suite sólo da de alta, o también **cambia** la ficha? | **También cambia.** El alta ya propaga sola; lo único que cierra la divergencia (104 nombres, 147 RFC) es que el cambio salga de un solo lugar. Sin esto, «ser el concentrador» no mejora nada medible | ✅ **Edgar, 2026-12-03: «aprobado, hazlo»** |
| **D11** | ¿Se cierra la forma `md_cat_cli.kpl` en Kepler para que no haya **dos** maestros? | **Todavía no.** Primero el canario de una sucursal con tope de 1/día; cerrarla recién cuando la Suite haya escrito en las 10 sin incidente. Cerrarla es trabajo de Sistemas, no nuestro | ✅ **Edgar, 2026-12-03: «aprobado, hazlo»** |
| **D12** | Las **74 claves que hoy son dos clientes distintos**, ¿qué se hace con ellas? | **No fusionar en automático.** La Suite las **declara** en una lista para que Crédito y Cobranza dictamine una por una. Un merge automático mezcla saldos de dos personas | ✅ **Edgar, 2026-12-03: «aprobado, hazlo»** |
| **D13** | ¿Qué se hace con el concentrador `SC`? | ⚠️ **Reemplazada el mismo día, al medir.** La primera versión decía «que entre a la ingesta como décima base». Medido después: `pv_suc_ip` trae a `SC` **sin host, sin puerto, sin nada**, mientras las nueve sucursales traen los suyos. No hay dirección que configurar ni base que replicar. Recomiendo: **el concentrador es OPCIONAL y se DECLARA**, igual que en `[CXC.48]`, y la colisión de clave se vuelve imposible por diseño (§5.3) en vez de evitarse escribiendo en él. Para Sistemas queda **una pregunta, no una tarea**: ¿dónde corre el Sistema Concentrador y tiene base propia? | ✅ **Edgar, 2026-12-03: «aprobado, hazlo»** |
| **D14** | ¿La Suite deja de tomar el consecutivo de Kepler y usa un **bloque propio** por zona? | **Sí** (§5.3). Es lo único que quita la dependencia de `SC` sin pedirle nada a nadie. Aire medido: **8,849 a 9,747 claves libres** en cada serie, contra ~110 altas al mes en la zona más activa | ✅ **Edgar, 2026-12-03: «aprobado, hazlo»** |

---

## 5. Cómo se construye (análisis, 2026-12-03)

### 5.0 La tesis: la Suite no es un maestro nuevo, es la ÚNICA PUERTA

⛔ **No se crea una tabla espejo del catálogo de clientes.** Sería una segunda materialización de
algo que ya vive en Kepler y se lee por el ODS (regla 2). «Ser el concentrador» **no** es guardar el
catálogo: es que **todo cambio pase por una sola puerta**, quede registrado y se escriba en todas
las bases. Kepler sigue siendo donde el dato vive; el ODS sigue siendo por donde se lee.

Lo que la Suite sí posee: **el acto de escribir**, su registro, y **la declaración de lo que no
coincide**.

### 5.1 ⛔ Primero: el primitivo ya existe DOS veces (ADR-056)

Hoy el mismo acto —escribir una casilla de `md.kdud` en varias bases de Kepler— está construido dos
veces, con reglas distintas:

| | `kepler-cliente-sink.adapter.ts` (ALC) | `kepler-telefono-cliente.adapter.ts` (`[CXC.48]`) |
|---|---|---|
| Qué hace | **INSERTA** la ficha entera (30 + 19 columnas) | **ACTUALIZA** una casilla (`c7`) |
| Bases | 10, el concentrador primero | 9 + el concentrador si está |
| Sin concentrador | **se niega en todas** | **lo omite y lo declara** |
| Bitácora | un renglón `ALTA` | un renglón **por casilla**, con el valor anterior |

Un tercero cierra mal la fase. **Lo primero del plan es UNO solo**, en `libs/`:
`KeplerFichaClienteSink` — *«escribí estas casillas de esta clave en estas bases»*, casilla por
casilla, cada una con su renglón en `kdlogmov` y su valor anterior. El **alta** es ese primitivo con
todas las casillas y la fila que no existe; el **cambio** es el mismo con las casillas que cambian.

⭐ La forma de `[CXC.48]` es la que gana, y no por gusto: **casilla por casilla** es lo que hace
seguro no escribir en el concentrador. Si alguien edita otro dato ahí, su propagación no regresa el
valor viejo de las casillas que nosotros tocamos.

### 5.2 La regla del concentrador: opcional y declarado

Medido: `kepler_ods.pv_suc_ip` lista a `SC` **sin host ni puerto** (las nueve sucursales sí los
traen). No hay conexión que configurar. Que el sink de ALC se niegue sin `SC` es, hoy, **la única
razón por la que no escribe**: las 9 filas del interruptor `cliente` están **encendidas** y aun así
**0 de 50 solicitudes** llegaron a Kepler.

→ El concentrador sale como `omitida` **con su motivo**, nunca callado.

### 5.3 La clave, sin depender de `SC`: un bloque propio por zona

Es el único riesgo real de no escribir en el concentrador: que `SC` asigne más tarde la misma clave
a otro cliente y su propagación pise nuestra ficha, **en silencio**.

No se resuelve detectando: se resuelve **haciéndolo imposible**. La Suite toma su consecutivo en un
**bloque disjunto, muy por encima** del de Kepler. Aire medido hoy:

| Zona | Consecutivo de Kepler | Claves libres hasta el fin de la serie |
|---|---:|---:|
| 1 · La Piedad | 10828 | **9,171** |
| 2 · Morelia | 21150 | **8,849** |
| 3 · Zamora | 30252 | **9,747** |

Contra **~110 altas al mes** en la zona más activa (96 claves nuevas entre el 2026-11-07 y el
2026-12-03 en la serie 2), un bloque que empiece 2,000 por encima del consecutivo tarda **más de año
y medio** en ser alcanzado, y el margen se vuelve a medir antes de agotarse.

⚠️ Esto **cambia D2**: la clave deja de ser «la siguiente de Kepler». A cambio, deja de depender de
una base a la que no tenemos dirección. El número sigue diciendo su zona.

### 5.4 Escribir es un acto de tres tiempos, y el tercero no se salta

1. **Preguntar a todas.** Si una base no contesta, **no se escribe en ninguna** (regla de `[CXC.48]`):
   una ficha distinta por sucursal es justo lo que se quiere evitar.
2. **Escribir casilla por casilla**, cada base en su propia transacción, con `FOR UPDATE` sobre la
   fila y el renglón de bitácora con el valor anterior.
3. ⛔ **Releer y declarar.** Nada se reporta como escrito sin volver a leerlo. Una ficha que quedó a
   medias se ve **a medias, con el nombre de las bases que faltaron** — nunca como éxito ni como
   silencio.

### 5.5 La divergencia se PUBLICA; no se arregla sola

Una **vista derivada del ODS** (sin tabla nueva, sin cron): por clave, en qué casillas las bases no
coinciden y qué dice cada una. Es lo que alimenta la pantalla de corrección (C3) y lo que convierte
las 104, las 147 y las 74 en una cola de trabajo con dueño, en vez de una cifra en un doc.

⛔ **Nada se unifica en automático.** Elegir cuál de dos nombres es el bueno es un dictamen; elegir
entre dos RFC es un dictamen fiscal; fusionar dos claves mezcla saldos de dos personas.

### 5.6 Lo que NO se construye

- Tabla espejo del catálogo de clientes en la Suite (regla 2).
- Un `cron` que empareje bases por la noche. El dato se escribe **por evento**, cuando alguien
  decide; la divergencia se **lee** derivada, cuando alguien la mira.
- Un importer de `kdud` (regla 1).
- Fusión o baja automática de claves repetidas.

### 5.7 El orden, y por qué ése

| Paso | Qué | Por qué va aquí |
|---|---|---|
| 1 | El primitivo único `KeplerFichaClienteSink` en `libs/` | Sin esto, el paso 2 inventa el tercer adaptador |
| 2 | Concentrador opcional + bloque de clave propio | Desbloquea el alta **hoy**: es lo único que falta |
| 3 | Canario: una sucursal, tope 1/día, releído en dos bases | Regla 13: lo que escribe no está probado hasta ejercerlo contra base real |
| 4 | La vista de divergencia | Hace visible el daño antes de construir la pantalla |
| 5 | El **cambio** de ficha (C1/C2) y su pantalla (C3) | Es el valor real; descansa sobre 1 y 4 |
| 6 | La cola de las 74 claves en disputa | Dictamen humano, al final |

⚠️ **NO MEDIDO**: dónde corre el Sistema Concentrador y si tiene base propia. `pv_suc_ip` lo nombra
sin dirección. Mientras no se sepa, el diseño **no depende de él** — y por eso puede avanzar.

---

## 6. Lo que este anexo NO incluye

- Limpiar el maestro viejo (sigue fuera, §6 de la fase): se **declara**, no se fusiona.
- Retirar el Sistema Concentrador de Kepler. Sigue dando de alta y propagando a las nueve; lo que
  cambia es que la Suite **ya no lo necesita** para escribir (§5.2) ni para no chocarle la clave
  (§5.3).
- Clientes del portal B2B y prospectos (`kdudp`).

---

## 7. El plan: cómo funcionamos como concentrador

> **Pedido literal (Edgar, 2026-12-09):** *«necesito que antes me generes un plan de cómo
> funcionaremos como concentrador»*. Escrito sobre una medición de ese día contra prod en sólo
> lectura (`system_identifier` 7688376744939610156). Las secciones 5.x dicen **cómo se construye**;
> ésta dice **cómo opera**, y corrige lo que la medición de hoy cambió.

### 7.0 La regla, en una frase

**Un cliente es UNO, tiene UN expediente en la Suite, y cada sucursal sólo guarda su clave.**

De ahí salen las cuatro reglas de operación, y ninguna es negociable por conveniencia:

| # | Regla | Qué impide |
|---|---|---|
| **R1** | **La ficha se edita en UN solo lugar: la Suite.** En Kepler se teclea sólo lo que la Suite todavía no sabe hacer, y eso se declara | Que dos personas corrijan el mismo cliente en dos bases y ninguna gane |
| **R2** | **La Suite escribe en TODAS las bases donde ese cliente existe, o en ninguna.** Si una base no acepta, el cambio queda pendiente y **se ve**; no se aplica a medias | La divergencia que hoy medimos: 214 renglones en claves vivas |
| **R3** | **La identidad no se fusiona sola.** Dos claves que parecen el mismo cliente las dictamina una persona de Crédito y Cobranza | Mezclar el saldo de dos personas distintas (D12) |
| **R4** | **Lo que la Suite no puede ver, lo dice.** Una base caída, un campo que no sabe escribir, un cambio hecho a mano en Kepler: se declara, nunca se dibuja como «al día» | Creer que somos el concentrador cuando en realidad somos una de dos puertas |

### 7.1 Qué es la identidad — y por qué hoy no existe

El concentrador necesita **dos piezas**: una ficha por cliente, y una tabla que diga **qué clave
tiene ese cliente en cada sucursal**. Las dos existen en la base de prod. Medido el 2026-12-09:

| Pieza | Estado hoy |
|---|---|
| `commercial.customers` — la ficha | **2,042 vivas**, pero no son identidades: su `code` tiene la forma `K<sucursal>-<clave>`, y **1,474 de 1,480 casan sucursal Y clave** contra el maestro replicado. Es decir, guarda **la foto de UNA sucursal**: 1,462 de 1,471 claves aparecen **una sola vez** |
| `commercial.customer_branch_keys` — la liga identidad ↔ clave por base | **existe y tiene 0 filas** |

⭐ **Ése es el hallazgo que ordena todo el plan.** La tabla correcta ya está construida y nunca se
usó, y la que sí se llenó guarda al cliente aplastado contra una sucursal. Así que «ser el
concentrador» **no empieza escribiendo**: empieza por **construir la identidad**, que hoy no
existe en ninguna de las dos.

Y la ficha está casi vacía donde importa: de 2,042, llevan **RFC 180 (8.8 %)**, teléfono 223
(11 %), sucursal 182 (8.9 %) y **ruta 0**. Un expediente que no tiene el RFC no puede arbitrar
cuál de dos RFC es el bueno.

**El universo que hay que cubrir:** 2,249 claves vivas, de las cuales **2,118 (94 %) viven en las
nueve bases** — 20,053 pares (clave, base). La Suite hoy conoce **1,427 de 2,249 (63 %)**, cada
una por una sola sucursal.

### 7.2 Las cinco cosas que le pasan a un cliente, y quién manda en cada una

| | Lo que pasa | Hoy | Como concentrador |
|---|---|---|---|
| **1** | **Nace** un cliente | La Suite ya lo hace y propaga: 145 de 151 claves nuevas llegaron a las nueve bases | Igual, y además **nace con identidad**: una fila de ficha y nueve de clave por base |
| **2** | **Cambia** su ficha (nombre, RFC, domicilio, teléfono) | Se teclea en Kepler, en una base, a mano. **El camino de cambio en la Suite tiene 0 líneas** | La persona edita en la Suite; la Suite escribe en las nueve o en ninguna (R2), y lo pendiente se ve |
| **3** | **Alguien lo cambió por fuera**, directo en Kepler | **No nos enteramos** (§7.3, bloqueo B1) | La Suite compara contra su expediente y lo levanta como diferencia para dictaminar |
| **4** | **Aparece dos veces** (dos claves, un cliente) | `[ALC.6.2]` los lista; nadie los dictamina | Una persona dictamina; la Suite deja la ficha ganadora y marca la otra, **sin fusionar sola** (R3) |
| **5** | **Se da de baja** (o se reactiva) | **No existe**: ni endpoint ni pantalla ni columna. Lo único que se cancela hoy es una *solicitud* de alta que no se va a dar | **Entra al alcance** (Edgar, 2026-12-10, §7.7). No se borra: se cambia de estado, con motivo y reversible, en las nueve |

### 7.3 Los tres bloqueos duros, medidos hoy

⛔ Ninguno se resuelve escribiendo más código de escritura. Van **primero**.

**B1 · No podemos ver un cambio.** `kepler_ods.kdud` tiene 31 columnas y **ninguna es de tiempo**;
`kepler_ods._sync_status` guarda `last_push_at` **por tabla, no por fila**; y no hay ninguna tabla
propia con historial del maestro. O sea: **sabemos qué dice Kepler hoy, no qué cambió ni cuándo**.
Sin eso, el caso 3 del §7.2 es imposible y R4 no se puede cumplir. *Qué lo resuelve: que la Suite
guarde su propio expediente y compare contra la réplica; no hace falta tocar Kepler ni la ingesta.*

**B2 · El motor de escritura nunca ha escrito.** 109 solicitudes en toda la historia del módulo,
**0 escritas en Kepler, 0 claves reservadas**, con el interruptor encendido en las nueve desde hace
una semana. Extender a 20,053 pares un motor que no se ejercitó una sola vez es construir sobre
algo sin probar. *Qué lo resuelve: el canario de `[ALC.7.9]` — una ficha real, releída en dos bases.*

**B3 · La identidad no existe** (§7.1): `customer_branch_keys` en cero y la ficha atada a una
sucursal.

### 7.4 El orden del trabajo

Por capas, como pide el método: **ninguna sube hasta que la de abajo está verificada**.

| Capa | Item | Qué entrega | Depende de |
|---|---|---|---|
| **C0** | `[ALC.7.10]` | **La identidad se puebla**: una ficha por cliente y sus claves por base en `customer_branch_keys`, derivadas del maestro replicado. Control: los 20,053 pares quedan ligados o declarados | — |
| **C0** | `[ALC.7.11]` | **El expediente propio**: la ficha de la Suite guarda las casillas que hoy sólo viven en Kepler (RFC, nombre, domicilio), con quién y cuándo la dejó así. Es lo que vuelve medible el caso 3 y levanta B1 | `[ALC.7.10]` |
| **C1** | `[ALC.7.9]` | **El canario**: UNA ficha real escrita por la Suite y releída en dos bases. Levanta B2 | el bloqueo de zona (D15) |
| **C1** | `[ALC.7.1]` | **Un solo escritor** (ADR-056): hoy el primitivo está dos veces | `[ALC.7.9]` |
| **C1/C2** | `[ALC.7.2]` | **El CAMBIO**: `UPDATE` casilla por casilla, todas las bases o ninguna (R2), con lo pendiente visible | `[ALC.7.1]`, `[ALC.7.11]` |
| **C2** | `[ALC.7.12]` | **El vigía de la puerta de atrás**: compara expediente contra réplica y levanta lo que alguien cambió por fuera (caso 3, R4) | `[ALC.7.11]` |
| **C3** | `[ALC.7.3]` | **Fichas que no coinciden** — ✅ construida el 2026-12-09, probada, esperando empuje | — |
| **C3** | `[ALC.7.3b]` | El botón de corregir, encima de `[ALC.7.2]` | `[ALC.7.2]` |

⭐ **Por qué C0 primero y no la escritura:** las tres cosas que la divergencia pide resolver —RFC 62,
Nombre 49, Domicilio 65— son **dictámenes**, y un dictamen necesita un expediente contra el cual
decidir. Hoy no hay ninguno: la ficha de la Suite trae RFC en 8.8 % de los casos.

### 7.5 Decisiones que esperan al PM

| # | Decisión | Recomendación de Claude |
|---|---|---|
| **D17** | ¿Cuál es el expediente: `commercial.customers` arreglada, o uno nuevo? | **Arreglar la que existe.** Partir su `code` en identidad + clave por base y poblar `customer_branch_keys`; 1,474 de 1,480 casan, así que la liga se deriva sin adivinar. ⛔ Una tabla nueva sería la segunda materialización que la regla 2 prohíbe |
| **D18** | ¿La Suite se vuelve la **única** puerta, o convive con el tecleo en Kepler? | **Convive, y se mide.** R1 como regla escrita desde el día uno, pero cerrar la puerta de Kepler es trabajo de Sistemas (D11) y sólo cuando el vigía `[ALC.7.12]` lleve un mes sin levantar sorpresas |
| **D19** | Un cambio que una base rechaza, ¿se revierte en las demás o queda pendiente? | **Queda pendiente y se ve.** Revertir en ocho bases por una caída deja al cliente peor que antes; lo que R2 prohíbe es *dar por bueno* lo aplicado a medias, no aplicarlo |
| **D20** | ¿Quién dictamina RFC y nombre? | **Crédito y Cobranza**, que ya tiene la llave y ya la usa. 175 clientes vivos a dictaminar, no es una campaña: es trabajo de bandeja |
| **D22** | ⛔ **¿Las ligas derivadas entran a `commercial.customer_branch_keys`?** | **Medido el 2026-12-09, y el riesgo que la frenaba resultó ser cero.** Sobre 3,268 pedidos de preventa: **3,112 (95.2 %) no cambian**, 137 tampoco (su cliente no tiene liga), y **19 (0.6 %) ganan una clave que hoy no tienen** — los mismos 19 que hoy frena el bloqueo `cliente_de_otra_sucursal`. **Ninguno cambiaría de una clave a otra**, y es estructural: la vista replica la clave de la propia ficha, nunca inventa una. El único riesgo —un pedido que cambiaba el texto por los ceros a la izquierda— se eliminó haciendo que la vista conserve el original. **Recomiendo encender**, empezando por esos 19 y mirando que su documento de Kepler ligue |
| **D23** | ⛔ **¿Qué impide dar de baja a un cliente?** (§7.7) | **Que el saldo advierta, no que impida.** Medido el 2026-12-10: 1,143 claves sin venta en 12 meses (techo: tickets de 8 de 9 sucursales), **395 deben dinero** y 748 no. Un cliente que cerró y debe es justo el que hay que dejar de surtir |
| **D21** | Dueño y cierre comprometido de `[ALC.7]` | Sin esto la fase cae sola a ⏸️ por el método §3.0b. Sigue sin dueño desde el 2026-12-03 (es **D16**, aún sin firmar) |

### 7.6 Cómo se sabe que funcionó

Cuatro cifras, medidas hoy, que el plan tiene que mover. **Ninguna es una opinión:**

| Métrica | Hoy (2026-12-09) | Meta |
|---|---:|---|
| Pares (clave, base) con identidad en la Suite | **0** de 20,053 | 100 % ligados o declarados |
| Fichas escritas en Kepler por la Suite | **0** de 109 solicitudes | la primera (canario), después sin tope |
| Clientes vivos cuya ficha difiere entre bases | **175** (214 renglones) | que no crezca, y que cada uno tenga dictamen o esté en bandeja |
| Casillas que la Suite sabe cambiar | **0** | las seis que divergen: RFC, Nombre, Domicilio 1 y 2, Código postal, Estado |

⚠️ **Lo que este plan NO promete:** limpiar el maestro viejo, retirar el Sistema Concentrador de
Kepler, ni tocar clientes del portal B2B y prospectos (`kdudp`). Siguen fuera, igual que en §6.

---

### 7.7 El ciclo completo es el mínimo (Edgar, 2026-12-10)

> *«Siempre debemos cumplir con esos objetivos. Al nosotros ser un concentrador debemos llevar el
> control de todo, que un CRUD siquiera es básico para cualquiera.»*

**Qué lo produjo:** se midió, contra el código y no contra el plan, si el módulo cubre el ciclo de
una ficha. **No lo cubre, y lo que existe es el CRUD de la *solicitud de alta*, no el del cliente.**
El controlador tiene 20 caminos —crear la solicitud, verla, cancelarla, escribirla en Kepler,
ligarla, el crédito—, y sobre una ficha **ya dada de alta** no hay **ninguno** que la cambie ni que
la baje (`grep` de baja / desactivar / suspender en `libs/commercial` y en las pantallas de
comercial: **vacío**).

| | El acto, sobre el **cliente** | Hoy, medido | Item |
|---|---|---|---|
| **C** | Nace | La pantalla existe, el motor **nunca escribió**: 0 de 109 solicitudes | `[ALC.7.1]` |
| **R** | Se consulta | Sólo se llega por el problema: la bandeja muestra los **175 que no coinciden**, no los 2,249. **No hay forma de abrir un cliente cualquiera** | `[ALC.7.14]` ⬜ |
| **U** | Cambia | **Cero endpoints.** Se teclea en Kepler, en una base | `[ALC.7.2]` ⬜ |
| **D** | Se da de baja | **Cero.** Ni el concepto existe | `[ALC.7.13]` ⬜ |

⭐ **La «D» no es `DELETE`.** Una ficha tiene ventas, cobranza y facturas colgando: borrarla deja
papeles sin dueño, y la ley 3 ya lo prohíbe. Son **dos actos distintos**: *dar de baja* (estado
reversible, con motivo, en las nueve) y *fundir* con su duplicado — y de los dos, **fundir ya tiene
motor** (`GET`/`PUT duplicados`); la baja no tiene nada.

**El tamaño de la baja, medido el 2026-12-10 en `pg-prod` (`system_identifier` 7688376744939610156),
sólo lectura:**

| | Cuántas | Qué significa |
|---|---:|---|
| Claves distintas en el maestro | **3,051** | el universo |
| Sin una sola venta en 12 meses | **1,143** | ⚠️ **techo, no cuenta**: los tickets cubren **8 de las 9** sucursales (01–08), así que la novena puede estar vendiéndole a algunas |
| …de ésas, **deben dinero** | **395** | la baja está **impedida** hasta decidir qué pasa con su cartera |
| …de ésas, **no deben nada** | **748** | candidatas limpias |

Control del instrumento: 707,844 tickets del 2025-01-01 al 2026-12-10, y 1,194 claves con saldo en
total — las dos fuentes están vivas, así que el 395 no es un cero disfrazado.

**D23 — ⛔ qué impide dar de baja a un cliente.** Es de Edgar: *deber dinero* (395 fichas quedarían
fuera), *tener pedidos sin surtir*, las dos, o nada y la baja se puede siempre con motivo.
**Recomendación:** que el saldo **no** impida la baja pero sí la **advierta** en la pantalla —
un cliente que cerró el negocio y debe es exactamente el que hay que dejar de surtir, y seguir
vendiéndole porque no se le puede bajar es el defecto, no la protección. Sin esta firma el acto no
se construye.

## 8. Bitácora

- **2026-12-09** · Edgar: *«mide cuántos pedidos cambiarían de clave»* (D22). **El riesgo que yo mismo
  había levantado resultó ser cero**, y conviene decirlo con el mismo énfasis con que lo frené:
  de **3,268 pedidos de preventa** (18-jun a hoy), **3,112 no cambian**, 137 tampoco, y **19 ganan
  una clave que hoy no tienen** — los mismos 19 que hoy frena `cliente_de_otra_sucursal`.
  **Ninguno pasaría de una clave a otra distinta**, y no es suerte: la vista replica la clave de la
  propia ficha a las demás bases, así que esa rama es **imposible por construcción** (control: 0).

  ⭐ Lo único que apareció fue fino y se quitó de raíz: **1** pedido cambiaba el *texto* de la clave
  porque la vista devolvía la forma normalizada sin ceros. Casar normalizando es correcto;
  **devolver así, no**. Ahora casa con la forma normalizada y entrega el original (81 ligas
  conservan sus ceros). Uno de 3,268 es justo la diferencia que nadie revisa.
- **2026-12-09** · Edgar firma **D17**: *«D17 aprobado, arregla commercial.customers»*. Construido
  `[ALC.7.10]` **por derivación, no por materialización**: `commercial.v_cliente_claves_por_sucursal`
  (**13,486 ligas, 1,517 fichas, 9 bases**) y `v_cliente_sin_clave_de_sucursal`, que **declara con su
  motivo** las 525 que no se derivan. Ejercida contra prod con `BEGIN…ROLLBACK` desde `md`: dos
  controles en cero, idempotente y `down` verificado.

  ⚠️ **Dos correcciones de lo que yo mismo había escrito horas antes, y las dos cambian el plan:**

  **(a) La derivación no sale de partir el `code`.** El §7.1 decía que la clave vivía aplastada en
  `code` con la forma `K<sucursal>-<clave>`. Es cierto, pero **irrelevante**: `commercial.customers`
  tiene **35 columnas** —no 25, como me devolvió una tabla truncada— y trae `erp_customer_code` y
  `erp_source_branch` **dedicadas**, llenas en 1,540 fichas, con **1,534 casando sucursal y clave**
  contra el maestro: **60 fichas más** que parseando el string, y sin adivinar un formato.

  **(b) `commercial.customer_branch_keys` NO es el lugar donde poner esto.** Parecía la tabla obvia
  —existe, está vacía y se llama como el problema—, y al leer quién la usa resultó ser la liga
  **manual** de `[MCP.3.13]`, cuyo contenido **decide con qué clave se factura** un pedido de
  preventa. Poblarla con 13,486 ligas derivadas le cambia el significado **y la facturación de un
  módulo vivo**. Eso se frena y se firma (**D22**, `[ALC.7.10b]`), no se mete en una migración.
  ⭐ El defecto estaba en la **frontera** entre dos piezas, como casi siempre.
- **2026-12-09** · Edgar: *«necesito que antes me generes un plan de cómo funcionaremos como
  concentrador»*. Escrito como **§7**, sin abrir documento nuevo (regla 24). Lo que la medición de
  ese día cambió respecto del plan del 3-dic, y que no estaba escrito en ninguna parte:

  **(a) La identidad del cliente no existe.** `commercial.customer_branch_keys` —la tabla que liga
  un cliente con su clave en cada sucursal— **está construida y vacía (0 filas)**, y
  `commercial.customers` guarda al cliente **atado a una sucursal**: su `code` tiene la forma
  `K<sucursal>-<clave>` y **1,474 de 1,480 casan sucursal y clave** contra el maestro replicado,
  con **1,462 de 1,471 claves apareciendo una sola vez**. O sea que lo que hay es la foto de una
  sucursal por cliente, que es lo contrario de un concentrador. **Ser el concentrador no empieza
  escribiendo: empieza construyendo la identidad** (`[ALC.7.10]`).

  **(b) No podemos ver un cambio.** `kepler_ods.kdud` tiene 31 columnas y **ninguna es de tiempo**;
  `kepler_ods._sync_status` guarda `last_push_at` **por tabla, no por fila**; y no hay historial del
  maestro en ninguna tabla propia. Sabemos qué dice Kepler hoy, **no qué cambió ni cuándo** — y sin
  eso no se puede cumplir la regla de declarar lo que entró por fuera (`[ALC.7.12]`).

  **(c) El expediente está vacío donde importa**: de 2,042 fichas vivas, **RFC en 180 (8.8 %)**,
  teléfono en 223 (11 %) y **ruta en 0**. Un dictamen de «cuál de dos RFC es el bueno» no tiene hoy
  contra qué decidirse (`[ALC.7.11]`).

  **El universo, medido:** 2,249 claves vivas, **2,118 (94 %) en las nueve bases**, 20,053 pares
  (clave, base); la Suite conoce **1,427 de 2,249 (63 %)**. Divergencia sólo del catálogo vivo:
  **214 renglones en 175 clientes** — RFC 62, Nombre 49, Domicilio 65, Código postal 23, Estado 15.

  ⛔ **Espera al PM: D17–D21** (§7.5), y siguen abiertas **D15** y **D16**.
- **2026-12-09** · Edgar: *«necesito que ahora nosotros seamos el concentrador y todo lo que haga falta
  nosotros escribirlo; dimensiona el tamaño del módulo»*. **Dimensionado contra prod** (sólo lectura,
  `system_identifier` 7688376744939610156). No se abrió documento nuevo (regla 24): el tamaño vive acá
  y el trabajo, en items.

  **El maestro creció y la divergencia también**, seis días después del §1 y el §2:

  | | 2026-12-03 | 2026-12-09 |
  |---|---:|---:|
  | Claves en `kdud` | 3,091 | **3,156** |
  | Filas (clave × base) | 24,118 | **24,708** |
  | Claves en las nueve bases | 2,476 | **2,539** |
  | Renglones de divergencia | 848 en 312 claves | **859 en 320 claves** |

  La divergencia, por casilla: **RFC 172 · Nombre 166 · Dirección-1 145 · Código postal 139 ·
  Dirección-2 134 · Estado 83 · Tel-1 15 · Email 3 · CURP 2.** Las tres que importan son identidad
  (RFC), nombre y domicilio — las tres que un dictamen humano tiene que resolver una por una.

  ⛔⛔ **Y el hallazgo que ordena todo lo demás: el motor nunca escribió.** **0 de 109 solicitudes
  escritas, 0 claves reservadas**, en toda la historia del módulo — con el interruptor `cliente`
  encendido en las nueve desde el 2026-12-02, el concentrador ya opcional (`[ALC.7.1b]`), el bloque
  de clave propio (`[ALC.7.1c]`) y la pantalla apuntando al botón desde el 2026-12-08
  (`[ALC.7.6]`). Hoy además **no tiene candidato**: de las 3 solicitudes vivas, 2 ya existen en
  Kepler con ese RFC en su sucursal y la 3ª tampoco tiene zona.

  **Qué está construido y qué no**, contra el orden del §5.7:

  | Paso | Estado medido |
  |---|---|
  | 1 · primitivo único | ⬜ **siguen DOS adaptadores**: `kepler-cliente-sink` (250 líneas, `commercial`) y `kepler-telefono-cliente` (161, `finance`). ADR-056 sigue abierto |
  | 2 · concentrador opcional + bloque propio | ✅ `[ALC.7.1b]`, `[ALC.7.1c]` |
  | 3 · canario | ⬜ **nunca bajó a item** → se abre `[ALC.7.9]` |
  | 4 · vista de divergencia | ✅ `[ALC.7.4b]` — y lleva **0 consumidores**: 859 renglones que nadie mira |
  | 5 · el CAMBIO de ficha + su pantalla | ⬜ **no existe una sola línea**: `grep` de `UPDATE` sobre `kdud` en el módulo, vacío |
  | 6 · las 74 claves en disputa | ⬜ `[ALC.7.4]` |

  El módulo hoy: **20 archivos, 5,042 líneas, 20 endpoints, una pantalla** — todo eso es el **alta**.
  El CAMBIO es la otra mitad, y corre sobre **2,539 claves que viven en las nueve bases** en vez de
  sobre una fila nueva.

  ⭐ **Recomendación de orden, distinta a la del §5.7:** el canario (`[ALC.7.9]`) va **antes** del
  primitivo único. Unificar dos adaptadores y montar el CAMBIO encima de un motor que nunca corrió es
  refactorizar y extender sobre cero evidencia (reglas 13 y 26). El §5.7 ponía el primitivo primero
  *«para que el paso 2 no invente el tercer adaptador»*, y el paso 2 **ya está hecho**: esa razón se
  gastó.

  ⛔ **Nuevo freno medido, no previsto en este anexo:** `[ALC.7.8]` — la fila
  `10000 CLIENTES ZONA LA PIEDAD` **no existe** en el catálogo de las bases `01`, `06`, `07` y
  `08`, aunque cada una ya tiene ~700 clientes en esa zona. Sin zona no hay serie, y sin serie la
  Suite no puede dar clave. Debajo: **263 clientes son zona `10000` en la base `02` y `01` en la
  base `01`** — el mismo cliente, dos respuestas, que es exactamente la divergencia que esta fase
  vino a cerrar, en una casilla que el §2 no había contado.

  **Espera a Edgar: D15** (¿la Suite lee el catálogo de zonas del concentrador, o sólo declara que
  falta mientras Sistemas agrega el renglón en las cuatro bases?) y **D16** (dueño y cierre
  comprometido de `[ALC.7]`, que sigue ⬜ con la mitad de sus hijos abiertos).
- **2026-12-03** · Edgar: *«aprobado, hazlo»* sobre D10–D14. Construido en el mismo día:
  **(a)** el concentrador pasó a opcional —y con eso se quitó el freno que tenía parada la escritura
  entera: el `bloqueoDeEscritura` exigía las 10 conexiones, y `SC` no tiene dirección—;
  **(b)** la clave toma el bloque propio (`PISO_SUITE`: 5000 de contado, 500 de crédito);
  **(c)** `omitida` entró al contrato y no cuenta como escrita en ningún conteo;
  **(d)** la vista de divergencia (§5.5), ejercida contra prod: **848 renglones en 312 claves, 472 ms**,
  con sus dos controles.
  ⚠️ **Lo que NO se hizo todavía**: unificar los dos adaptadores en un solo primitivo (§5.1) —se
  alineó la regla, no se fusionó el código—, el canario, el cambio de ficha y su pantalla.
  ⛔ **Las pruebas de frontend quedaron NO MEDIDAS**: el entorno de Angular está roto en todo el
  árbol compartido (134 de 134 en rojo en un módulo que nadie tocó, `TestBed.initTestEnvironment`),
  porque `node_modules` es del 2026-11-24 y le faltan **29 de 213** dependencias declaradas, entre
  ellas `reflect-metadata`. Reinstalar es decisión de una persona: en el checkout compartido le
  tumba las pruebas a las siete sesiones mientras corre.
- **2026-12-03** · Edgar: *«ahora nosotros seremos el concentrador»*. Medido el estado del maestro en
  prod (sólo lectura) y escrito este anexo. Una medición intermedia (la bitácora `kdlogmov`) se
  **descartó por fallar su control** y queda registrada en §2 para que nadie la repita.
