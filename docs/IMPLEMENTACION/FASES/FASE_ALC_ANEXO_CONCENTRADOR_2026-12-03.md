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

## 7. El plan: la máquina, no el tablero

> **Reescrito el 2026-12-10 por pedido de Edgar:** *«hay que basarnos en la ingeniería que lleva
> detrás, el proceso, y no tanto en el resultado»*. La versión anterior describía el estado del dato
> (cuántas fichas divergen, cuántas claves hay). Ésta describe **el mecanismo**: qué pieza garantiza
> qué, por dónde viaja un cambio, qué pasa cuando falla, y qué invariante sostiene cada una.
> Las cifras siguen, pero como **instrumento del diseño**, no como marcador.

### 7.0 Qué es el concentrador, como máquina

Tres piezas y nada más. Si alguna falta, no es un concentrador: es un formulario.

| | La pieza | Qué garantiza | Cómo se sabe que funciona |
|---|---|---|---|
| **P1** | **Registro de identidad** — una fila por cliente real, con sus N claves por base colgando | Que «el mismo cliente» sea una afirmación verificable y no un parecido de nombres | Dos claves distintas resuelven a la misma identidad, y se puede decir por qué |
| **P2** | **Repartidor idempotente** — toma un hecho (nace, cambia, se da de baja) y lo lleva a las nueve bases | Que el hecho ocurra **completo o quede pendiente y visible**, y que repetirlo no duplique | Correrlo dos veces deja el mismo estado; una base caída no corrompe a las otras ocho |
| **P3** | **Reconciliador** — vuelve a leer y compara contra lo que creemos | Que lo que entró por otra puerta **se detecte**, no que no exista | Un cambio hecho a mano en Kepler aparece como diferencia en la siguiente pasada |

⭐ **P2 ya está construido y nunca ha corrido. P1 y P3 no existen.** Ése es el estado real, y de ahí
sale el orden del trabajo.

### 7.1 El proceso real, medido — y por qué el motor no es el cuello

Lo que se midió el 2026-12-10 en `pg-prod` (`system_identifier` 7688376744939610156, sólo lectura),
sobre `commercial.customer_onboarding_requests`:

| Lo medido | Cuánto | Qué dice del proceso |
|---|---:|---|
| Solicitudes desde el 2026-11-21 | **116** | la pantalla se usa |
| …`ligada` | **98** | se cierran |
| …`cancelada` | **15** | |
| …`lista_para_kepler` (vivas hoy) | **3** | |
| …`credito_por_aprobar` | **0** | el camino de crédito **nunca se ejerció** |
| **Intentos de escritura a Kepler** (`kepler_write_started_at`) | **⛔ 0** | el botón **nunca se oprimió**, ni una vez |
| Ligadas a una clave **que ya existía** en Kepler | **98 de 98** | |
| Mediana entre crear la solicitud y ligarla | **2 minutos** (80 de 98 en menos de 10) | |

**El diagnóstico que esto obliga:** el motor de escritura no falló — **nunca se llamó**. Y la
mediana de dos minutos no se explica con «el cliente ya existía desde antes»: significa que la
persona está capturando **en los dos lados casi al mismo tiempo**. El alta real ocurre en Kepler y
la Suite la registra después. Hoy somos un **espejo**, no una puerta.

⚠️ Y la adopción es desigual: la sucursal **08 concentra 59 de las 116** solicitudes (51 %); cuatro
sucursales tienen una o ninguna. Un proceso que vive en una sucursal no es un proceso.

> ⭐ **Consecuencia de ingeniería, no de producto:** construir el cambio, la baja y el vigía encima
> de P2 sin haberlo ejercido ni una vez es apilar tres funciones sobre un motor **no probado en
> campo**. Por eso la primera rebanada no agrega función: **ejerce la que hay** (§7.6, R1).

### 7.2 La ingeniería que ya está construida (inventario, 2026-12-10)

Esto es lo que hay en el repo y en prod **hoy**. Importa porque define qué es barato y qué es caro.

| | Pieza | Dónde | Estado |
|---|---|---|---|
| **A** | **Sink de escritura a Kepler**, 250 líneas | `kepler-cliente-sink.adapter.ts` | Construido, con ensayo contra las 10 bases. **0 ejecuciones reales** |
| **B** | **Reserva de clave que no escribe** (`reservarClave`) | mismo | Lee la serie en las 10 bases **antes** de tocar ninguna: sirve de prueba de vida |
| **C** | **Idempotencia por clave + RFC** | mismo | Misma clave con el mismo cliente → `ya_estaba`; con otro → `rechazada` y no toca. Reintentar completa sólo lo que faltó |
| **D** | **Transacción por servidor** | mismo | Cada base en la suya. ⛔ **No hay transacción entre bases**: «las nueve o ninguna» **no está garantizado** |
| **E** | **Bloque de claves propio** (`PISO_SUITE`) | `kepler-cliente.armador.ts` | La Suite cuenta donde Kepler no llega: dos altas simultáneas no chocan |
| **F** | **Escritura casilla por casilla** | mismo | Lo que alguien edite en Kepler no regresa un valor viejo encima de lo nuestro |
| **G** | **Interruptor por sucursal con tope diario** | `commercial.kepler_push_switch` | **9 encendidos** desde el 2026-12-02, tope 10/día, `genera_orden` apagado |
| **H** | **Máquina de estados de la solicitud** | `alta-clientes.rules.ts` | 4 estados, con su regla de entrada. ⛔ Es de la **solicitud**, no del **cliente** |
| **I** | **Lectura con IA** de constancia y documentos | `customer_onboarding_readings` | **131 lecturas** guardadas |
| **J** | **Motor de duplicados** | `duplicados.ts` + `customer_duplicate_reviews` | Tabla **en 0**: el motor existe, nadie dictamina |
| **K** | **Tres vistas derivadas** | `v_cliente_claves_por_sucursal`, `v_cliente_divergencia_kepler`, `v_cliente_sin_clave_de_sucursal` | Vivas; cero materialización |
| **L** | **`customer_360`** | `commercial.customer_360` | **2,044 filas**: ya es media ficha |
| **M** | **El permiso** `COMMERCIAL_ALTA_CLIENTES_KEPLER` | `identity` | Repartido a **9 personas** en prod |

⛔ **Lo que NO existe, y hay que decirlo junto al inventario:** `customer_branch_keys` **en 0** (la
identidad se deriva, no se guarda), **ningún** historial de cambios, **ninguna** columna de tiempo
en el maestro replicado, **ningún** endpoint que modifique o baje una ficha ya creada.

### 7.3 Los invariantes — qué tiene que ser verdad siempre, y quién lo hace cumplir

El plan se juzga contra esta tabla, no contra una pantalla. **Un invariante sin quién lo haga
cumplir es una intención**, y aquí hay cuatro.

| | El invariante | Hoy lo hace cumplir | Hueco |
|---|---|---|---|
| **I1** | Un cliente real = **una** identidad | Nada. `ux_customers_erp_link` sólo evita repetir el par (sucursal, clave) | ⛔ Sin P1 |
| **I2** | Una identidad tiene **a lo más una** clave por base | La vista derivada lo **calcula**; ningún índice lo **impide** | ◐ Sin candado |
| **I3** | Un hecho ocurre en las nueve **o queda pendiente y visible** | La transacción por servidor (D). Entre servidores, nadie | ⛔ Falta la bandeja de pendientes |
| **I4** | Repetir un hecho **no duplica** | ✅ La clave + RFC del sink (C), y el bloque propio (E) | — |
| **I5** | Todo cambio dice **quién, cuándo y por qué** | La solicitud sí (`linked_by`, `kepler_write_by`). El **cliente** no | ⛔ Sin historial |
| **I6** | Ningún estado se queda **sin salida** | La solicitud sí (4 estados, todos con salida). El **cliente no tiene estados** | ⛔ Sin baja ni reactivación |
| **I7** | Lo que entra **por otra puerta** se detecta | Nada **todavía** — pero sí hay cómo: la foto fechada de `analytics.kepler_ficha_history` (2026-12-10) | ⛔ Sin P3, con camino |
| **I8** | Nada se escribe afuera **sin interruptor y ensayo** | ✅ Los cuatro candados del sink (G + el ensayo) | — |

De ocho invariantes, **dos están sostenidos por código** (I4, I8) — y los dos los sostiene la pieza
que nunca ha corrido.

### 7.4 El CRUD, acto por acto, con su mecánica

No «qué pantalla falta», sino **por dónde viaja cada acto** y qué lo garantiza.

| | Acto | Entrada | Mecánica | Lo que falta |
|---|---|---|---|---|
| **C** | **Nace** | Constancia leída (I) o captura | reservar clave (B) → armar casilla por casilla (F) → escribir por servidor (D) → guardar resultado | Nada técnico: **falta ejercerlo** (0 intentos) |
| **R** | **Se consulta** | Nombre, clave o RFC | Hoy sólo se llega **por el problema**: la bandeja de divergencia | `[ALC.7.14]` buscar cualquiera |
| **U** | **Cambia** | Un campo de la ficha + motivo | **Reusa B→F→D tal cual**: cambiar es escribir las mismas casillas con otro valor | `[ALC.7.2]` el verbo, la bandeja de pendientes (I3) y el historial (I5) |
| **D** | **Se da de baja** | Motivo, reversible | ⛔ **Medido el 2026-12-11: `kdud` NO tiene casilla de estatus** (§7.12). El camino que queda es apagar el efecto —límite en 0, vendedor vacío— por `UPDATE`, como `[CXC.48]` | `[ALC.7.13]` + D23 + **D25** |
| **+** | **Se funde** con su duplicado | Dictamen de una persona | Motor hecho (J); la ficha perdedora apunta a la ganadora, **sin fusionar sola** | Sólo pantalla |

⭐ **Lo que esta tabla revela y la versión anterior no decía:** *cambiar*, *dar de baja* y *fundir*
**no son tres motores**: son el mismo camino `B→F→D` con otro verbo. El costo real de las tres
juntas es menor que el de la primera, y la mayor parte de ese costo es **la bandeja de pendientes
(I3) y el historial (I5)**, que las tres comparten.

### 7.5 Qué más podemos cumplir con lo que ya tenemos

El inventario de §7.2 hace baratas estas cosas. Ninguna pide una pieza nueva de infraestructura.

| | Qué | Qué reusa | Qué le falta |
|---|---|---|---|
| **1** | **El cambio de ficha** (el acto más pedido) | B, C, D, E, F, G completos | el verbo y la bandeja |
| **2** | **La baja y la reactivación** | lo mismo que 1 | D23 firmada |
| **3** | **Dictaminar duplicados** | J (motor y tabla, en 0) | una pantalla de bandeja |
| **4** | **El expediente nace con lo que ya guardamos** | I (131 lecturas) + L (2,044 filas de `customer_360`) | ligar las dos a la identidad |
| **5** | **Repartir condiciones comerciales** (límite de crédito, días) | el mismo repartidor; el dato ya está en `analytics.customer_receivables` | decidir si el ERP o la Suite manda en el crédito |
| **6** | **El permiso ya está repartido** (M, 9 personas) | — | nada: ningún acto nuevo de clientes necesita repartir llaves |

⭐⭐ **Corrección del 2026-12-10, y cambia el plan: detectar un cambio por fuera (I7) SÍ se puede,
y en este mismo sistema ya se hace.** Este párrafo decía hasta hoy que era imposible porque «el dato
de origen no trae cuándo cambió». Lo primero es cierto y lo segundo no se sigue:
`analytics.kepler_ficha_history` resuelve exactamente eso para la ficha de **producto** —misma fuente,
sin marca de tiempo— guardando una **foto fechada** (`observado_at` + `operacion`) y comparándola
contra la anterior. **105,748 filas** en prod al 2026-12-10, desde el 4-nov. No hay que inventar el
método: hay que aplicarlo al cliente (`[ALC.7.11]` + `[ALC.7.12]`, en ese orden).

⭐⭐ **Segunda corrección del 2026-12-10: el patrón no hay que nombrarlo, hay que EXTRAERLO — ya
está construido y corriendo.** Este párrafo lo dejaba como intención para «el día que se toque otro
maestro». Buscar antes de crear (ley 9) encontró que `reservar → armar → repartir idempotente →
reconciliar` **ya existe entero** en `finance`, para el vale de gasto (`[PGP.122.6]`,
`solicitud-gasto.service.ts`): reclamo atómico `pending|retry → writing` confirmado **antes** de
hablar con Kepler, marca idempotente que el escritor busca antes de escribir, bitácora **por
servidor** (`expense_request_kepler_attempts`), `writing` huérfano a los 10 min → `in_doubt` que
pregunta por la marca, y escalera de reintentos `[5,15,60,60,60,60]` → `stuck`. **991 intentos
registrados en prod**: no es un diseño, es una pieza con kilometraje.

⛔ Y en `finance` ya hay **cinco** tablas de escritura a Kepler con la misma forma
(`bank_transfer`, `bank_terminal`, `ticket_invoice`, `bank_card_purchase`, `expense_request`).
La ley 9 no se cumple nombrándola: se cumple extrayendo. `[ALC.7.15]` copia los **mismos nombres de
columna y los mismos estados** para que la unificación (`[ALC.7.16]`) sea mecánica; no se generaliza
la de `finance` en caliente, porque tiene 991 filas vivas de Tesorería.

### 7.6 El orden: rebanadas delgadas, cada una C0 → C4

Cada rebanada se cierra **mirando el resultado**, y ninguna empieza antes de que la anterior esté
verificada (método §1).

| | Rebanada | Por qué va aquí | Cómo se verifica |
|---|---|---|---|
| **R1** | **El canario: escribir UNA ficha real** y releerla en dos bases | Es la única que convierte a P2 de «construido» en «probado». Todo lo demás se apoya en ella | La ficha existe en las nueve con la misma clave; correrlo otra vez da `ya_estaba` |
| **R2** | **La bandeja de pendientes** (I3) | Sin ella, «las nueve o ninguna» es una frase. Y R3–R5 la comparten | Se apaga una base a propósito: el hecho queda pendiente, visible, y al reintentar entra |
| **R3** | **El cambio de un campo** (`[ALC.7.2]`) | Reusa B→F→D + R2; es el acto que el negocio hace a diario | Un campo cambia en las nueve; el rechazo de una queda visible |
| **R4** | **Identidad + historial** (`[ALC.7.10]`, `[ALC.7.11]`, I1, I5) | Hasta aquí no hacía falta: R1–R3 operan sobre una clave | Dos claves resuelven a una identidad; cada cambio dice quién y por qué |
| **R5** | **La baja** (`[ALC.7.13]`, I6) | Es R3 con otro verbo, pero pide D23 | Una ficha baja en las nueve y se reactiva |
| **R6** | **El vigía** (`[ALC.7.12]`, I7) | Último porque depende del historial de R4 | Se cambia una ficha a mano en Kepler y aparece en la siguiente pasada |

⛔⛔ **El orden cambió el 2026-12-10, con D24 firmado: R2 va ANTES que R1.** Dos razones medidas, y
la segunda es de seguridad:

**(a) R1 no tiene insumo, y es peor de lo que decía este párrafo.** Decía «dos ya existen en Kepler
y la tercera es de Padre Hidalgo». Medido de nuevo contra el maestro con el mapa correcto de
casillas (RFC = `kdud.c10`, nombre = `c3`; la medición anterior buscó el RFC en `c7`, que es
**Tel. 1**, y por eso no encontró nada): **las tres ya existen en Kepler** — CINEPOLIS en las 9
bases, SAFER JOURNEYS en las 9, Instituto Cervantes en 8. El canario no espera una zona: espera que
**alguien deje de teclear primero en Kepler**, que es justamente lo que D24 decide.

**(b) Volar el canario sin bandeja es inseguro.** El sink escribe por servidor **sin transacción
entre servidores**. Si la quinta base no contesta, cuatro ya quedaron escritas y **nada registra que
faltan cinco**. R2 es lo que convierte «las nueve o ninguna» de frase en pieza, y es lo que hace que
el canario se pueda soltar sin dejar un cliente partido en nueve bases.

✅ **R2 está construida y ensayada contra prod** (`[ALC.7.15]`, 2026-12-10): bitácora por servidor
con la forma de `[PGP.122.6]`, y los pendientes **derivados** (`v_customer_kepler_pendientes`), no
materializados. Ensayo con `BEGIN…ROLLBACK` desde `md`: **27 pendientes = 3 en vuelo × 9**, cero
ligadas coladas, y tres pruebas negativas en verde — un `escrito` saca ese servidor, un `rechazado`
posterior lo devuelve con su motivo, y el `CHECK` rechaza un servidor inventado. ⭐ **El ensayo
encontró lo que leer el SQL no**: el primer criterio metía las 98 solicitudes ya **ligadas** y daba
**909 pendientes** cuando lo pendiente son 27 — 882 falsos, y una bandeja así no la mira nadie. Una
ligada sí entra **si la Suite llegó a intentar algo**, que es el caso en que pudo quedar partida
(verificado: aparece con las 8 bases que le faltan).

### 7.7 Cómo se prueba cada pieza (el proceso de verificación)

| | Qué se prueba | Con qué | Su prueba negativa |
|---|---|---|---|
| El sink | las 10 conexiones y los `GRANT` | `kepler-cliente-sink.ensayo.spec.ts` | apagar una conexión: el ensayo tiene que ponerse rojo |
| La idempotencia | correr el mismo hecho dos veces | el canario de R1 | con otro RFC en la misma clave: `rechazada`, sin tocar |
| La bandeja (I3) | una base caída | R2 | con las nueve vivas: cero pendientes |
| El reconciliador | un cambio por fuera | R6 | sin cambios: cero diferencias, no «cero porque no mira» |
| Toda cifra publicada | contra su testigo | `VERDAD_ABSOLUTA.md` | un control que sólo pueda dar un número **no** es un control |

⭐ Y la regla que ya nos costó: **el recorte del instrumento es una afirmación**. `analytics.erp_sale_tickets`
cubre **8 de las 9** sucursales, así que todo lo que se derive de «no ha vendido» es un **techo**,
nunca una cuenta.

### 7.8 El ciclo completo es el mínimo (Edgar, 2026-12-10)

> *«Al nosotros ser un concentrador debemos llevar el control de todo, que un CRUD siquiera es
> básico para cualquiera.»*

Lo que se midió contra el **código**: el CRUD que existe es el de la **solicitud de alta**, no el
del **cliente**. Sobre una ficha ya dada de alta no hay ningún camino que la cambie ni que la baje
(`grep` de baja / desactivar / suspender en `libs/commercial` y en las pantallas de comercial:
vacío). La «D» **no es `DELETE`** (ley 3): es un estado reversible con motivo, o fundirse con su
duplicado.

**El tamaño de la baja, medido el 2026-12-10, sólo lectura:**

| | Cuántas | Qué significa |
|---|---:|---|
| Claves distintas en el maestro | **3,051** | el universo |
| Sin una sola venta en 12 meses | **1,143** | ⚠️ **techo, no cuenta**: los tickets cubren 8 de 9 sucursales |
| …de ésas, **deben dinero** | **395** | la baja está impedida hasta decidir qué pasa con su cartera |
| …de ésas, **no deben nada** | **748** | candidatas limpias |

Control del instrumento: 707,844 tickets del 2025-01-01 al 2026-12-10 y 1,194 claves con saldo, o
sea que el 395 no es un cero disfrazado.

### 7.9 Decisiones que esperan al PM

| # | Decisión | Recomendación de Claude |
|---|---|---|
| **D24** | ⛔ **La doble captura.** ¿La Suite se vuelve la puerta y se deja de teclear en Kepler, o aceptamos ser un espejo? | ✅ **Decidida el 2026-12-10 por Edgar: la puerta, arrancando por la 08.** Fecha, lo que la destraba y cómo se revierte: **§7.11** |
| **D23** | ⛔ **Qué impide dar de baja** (§7.8) | **Que el saldo advierta, no que impida.** 395 de 1,143 deben; un cliente que cerró y debe es justo el que hay que dejar de surtir |
| **D22** | ¿Las ligas derivadas entran a `customer_branch_keys`? | **Medido: riesgo cero.** 0 pedidos alterados, 19 destrabados |
| **D26** | ⛔ **¿Una pantalla de clientes o dos?** (§7.14) | **(a) La que existe pasa a mostrar el maestro.** La ley 9 es la que más caro ha salido acá; (b) la rompe a propósito y (c) ahorra mejor el riesgo. **Pendiente de Edgar**  **FIRMADA (a), 2026-12-11 — hecha (`eec126c0a`).** |
| **D27** | **¿Qué casillas se corrigen desde la Suite?** (§7.4, el acto U) | ✅ **FIRMADA (Edgar, 2026-12-11): sólo identidad** — nombre, dirección, CP, los tres teléfonos, RFC, CURP y correo. **Fuera** vendedor, grupo, zona, límite de crédito, plazo y descuento, aunque el vendedor sea **el que más diverge** (351 de las 2,802 claves que viven en dos o más bases): mueven dinero o la relación comercial, y su divergencia puede ser legítima —a un cliente lo puede atender otro vendedor en Morelia que en La Piedad—, así que igualarlos desde la Suite cambiaría a quién le toca la comisión. Hecho en `[ALC.7.2]` |
| **D19** | Un cambio que una base rechaza | **Queda pendiente y se ve** (I3, R2) |
| **D18** | ¿Única puerta o convivencia? | ✅ **Cerrada con D24**: era la misma pregunta con la cifra que faltaba |
| **D20** | ¿Quién dictamina RFC y nombre? | **Crédito y Cobranza**: ya tiene la llave y es trabajo de bandeja |
| **D21** | Dueño y cierre comprometido de `[ALC.7]` | ✅ **Decidida el 2026-12-11 por Edgar: él es el dueño y la fase cierra el martes 22-dic.** Movida en el Tablero PM y verificada leyéndolo de vuelta. ⛔ **Y de paso cae lo que esta misma fila decía:** «sigue sin dueño desde el 2026-12-03» era **falso** — el tablero ya traía dueño y cierre el 19-dic, y el tablero manda sobre esta tabla (`CLAUDE.md`). Lo que Edgar decidió fue **correr la fecha tres días**, no estrenarla |

### 7.10 Cómo se sabe que funcionó

Cuatro cifras, y las cuatro valen **cero** hoy. Son de la **máquina**, no del tablero.

| | La cifra | Hoy | Cuándo está bien |
|---|---|---:|---|
| **M1** | Fichas escritas por la Suite y releídas en las nueve | **0** | ≥ 1 cierra R1; sostenido, cierra el canario |
| **M2** | Cambios repartidos con su resultado por base | **0** | el acto existe y deja rastro |
| **M3** | Hechos pendientes por una base caída, **visibles** | **0** *(no hay bandeja: es ausencia, no salud)* | un pendiente se ve y se reintenta sin duplicar |
| **M4** | Cambios hechos por fuera, detectados | **0** *(no hay instrumento; ya NO «imposible»: ver §7.5)* | la primera pasada del vigía da un número, cualquiera |

⛔ Los ceros de **M3** y **M4** no son buenas noticias: son **ausencia de instrumento**. Pintarlos
en verde sería exactamente lo que la ley 12 prohíbe.


### 7.11 El arranque por la 08 — la fecha, y qué la destraba

> Decidido por Edgar el **2026-12-10**. Todo lo de abajo se midió ese día contra `pg-prod` en sólo
> lectura (`system_identifier` 7688376744939610156).

**El interruptor nunca fue el obstáculo.** `commercial.kepler_push_switch` con `tipo='cliente'` está
**encendida en las nueve sucursales** (00 a 08). La Suite puede escribir en Kepler hoy mismo y no lo
hace nadie: **cero fichas escritas por la Suite en los últimos 30 días, en las nueve**. Lo que falta
no es código ni configuración — es que la persona que captura pueda terminar el acto.

**En la 08, esa persona es una sola.** De las 59 solicitudes de los últimos 30 días, **52 las creó un
mismo usuario** (puesto `direccion`, adscrito a la 08), y ese mismo usuario **liga 50 de las 55**
después de teclear al cliente en Kepler. Entre crear la solicitud y ligarla pasan **1.6 minutos de
mediana** (p90: 9.5 minutos). Ese hueco **es** la doble captura: no son dos áreas que se pasan el
trabajo, es una persona tecleando lo mismo dos veces.

**⚠️ Corregido el mismo día: la llave NO es el obstáculo.** Este párrafo decía que esa persona no podía
apretar «Escribir en Kepler», y estaba contado sobre `identity.role_permissions` nada más. Un permiso se
alcanza por **tres vías**: la excepción personal de `identity.user_permissions` —viva y muy usada: **1,411
filas, 146 personas, 292 llaves**—, los roles extra de `identity.user_roles`, y el puesto de la ficha.
Contadas las tres, la llave la alcanzan **15 personas activas**, y **quien crea las 52 solicitudes de la 08
es una de ellas**: carga tres roles —`direccion`, `supervisor_ventas` y **`superadmin`**— y es el tercero
el que se la da. ⭐ Contar un permiso por el `role_name` de la ficha **no es contarlo**.

**Entonces el canario no lo destraba un permiso: lo destraba el uso.** En la 08 hay **12 personas que pueden
capturar y 2 que pueden escribir**, y `commercial.customer_kepler_attempts` tiene **0 filas**: el botón no
falló nunca — **nunca se apretó**. Eso corre todo el peso del arranque al prerrequisito que sigue sin
cumplirse, que es **que nadie ha visto correr la pantalla**.

**Lo que la ley 8 sí reclama, y queda como `[ALC.7.19]`:** hoy la 08 puede escribir sólo porque alguien
**carga `superadmin`**. Un `direccion` o una Gerencia de Zona sin ese tercer rol **no cierra el acto**, y
medir «quién puede» mirando a un superusuario es justo lo que la ley prohíbe. Edgar decidió el reparto el
2026-12-10: **Gerencia de Zona, Dirección y Crédito y Cobranza** — con la salvedad de que «Gerencia de Zona»
es `supervisor_ventas` en `MATRIZ_ACCESOS.md` y **ese `role_name` cubre también a «Supervisor de Ventas
Ruta Directa»**: el modelo de permisos no los separa.

> ⚠️ **Una trampa de medición que conviene dejar escrita.** Preguntar
> `permissions -> 'COMMERCIAL_ALTA_CLIENTES_KEPLER' IS NOT NULL` responde **42 puestos**; preguntar
> `(permissions ->> 'COMMERCIAL_ALTA_CLIENTES_KEPLER')::boolean` responde **2**. La diferencia son
> **40 puestos que tienen la llave presente con valor `false`**. La convención de `CLAUDE.md`
> (`permissions -> 'KEY' IS NULL`) sirve para **diferencias** —detectar que una llave falta del todo—,
> no para contestar quién puede hacer algo. Presencia no es concesión.
>
> ⛔⛔ **Y aun bien escrita, esa consulta sigue sin contestar la pregunta**, porque mira **una** de las tres
> vías. Las tres, en el orden en que mandan: `identity.user_permissions` (excepción por persona, gana sobre
> todo), `identity.user_roles` (roles extra), y `users.role_name` (el puesto de la ficha). La consulta
> buena está en el `up` de la migración de `[ALC.7.19]`. Medida de la diferencia el 2026-12-10: **2 puestos
> → 15 personas**, y la que importaba estaba sólo en la tercera columna.

#### El calendario

| Cuándo | Qué pasa | De quién depende |
|---|---|---|
| **vie 11-dic** | La pantalla `/comercial/alta-clientes` se recorre **con el papel que la va a usar y en su equipo**, en computadora y en celular, claro y oscuro. Sigue en producción **sin que nadie la haya visto correr**. ⚠️ Lo único medido al 2026-12-11 es el contrato, no la vista: las tres pantallas de alta **tipan limpio y cumplen las 13 reglas**, y el módulo no trae ninguna falla nueva — eso **no** es haberla mirado | Claude, con la persona de la 08. **Bloqueado: hace falta un usuario para entrar a `https://interno.megadulcessuite.com`** |
| **lun 14-dic** | ✅ La llave **ya se repartió** el 2026-12-10 (`[ALC.7.19]` y `[ALC.7.20]`, las dos en prod). Queda **un alta real de punta a punta**: la Suite escribe, se relee en las nueve bases y se mira la ficha en Kepler | Claude lo corre y mira el resultado; necesita una solicitud real de la 08 |
| **mar 15-dic** | **La 08 deja de teclear en Kepler.** Toda alta nueva de esa sucursal entra por la Suite | la persona de la 08 |
| **mar 22-dic** | Se mira la semana: M1 y M2 de §7.10 contra cero, y cuántas altas volvieron a teclearse a mano | Claude; decide Edgar si siguen las otras ocho |

**Si los dos días de preparación no se cumplen, la fecha se mueve.** La ley 15 pide que lo use su papel, en
su equipo y con datos reales antes de salir; soltar el lunes sin eso sería repetir los 9 errores de
pantallas que nadie usó con su papel.

> ⚠️ **Corregido el 2026-12-11: este calendario nació con TODOS los días de la semana mal.** Decía «jue
> 11-dic», «vie 12-dic», «lun 15-dic» y «lun 22-dic»; el 11 es **viernes**, el 12 es **sábado** —un día sin
> nadie para ensayar—, y el 15 y el 22 son **martes**. Se conservan las **fechas**, que son las que Edgar
> aprobó, y se mueve el ensayo del sábado al **lunes 14**. ⭐ La lección, que es de método y no de este
> calendario: **el día de la semana de una fecha se calcula, no se supone** —`date -d 2026-12-15 +%A`—,
> igual que cualquier otra cifra que se publica.

#### Cómo se recorre la pantalla (lo hace Edgar con la persona de la 08)

> Decidido el 2026-12-11: el recorrido lo hace Edgar, no Claude. Esta lista es para los dos, y sirve
> igual para las otras ocho sucursales cuando les toque.

**Antes de abrirla — y esto no es un detalle:**

- Se entra por `https://interno.megadulcessuite.com/comercial/alta-clientes`. **Por la IP la pantalla
  sale en blanco sin un solo error** (GOTCHAS §93).
- Con **su** usuario y en **su** equipo. No con el de Edgar: lo que se quiere saber es qué ve ella.
- ⚠️ **Primero que capture un cliente de verdad.** Medido el 2026-12-11: su alcance es `{07, 08}`
  —una regla de `identity.user_scopes`, que la limita **aunque cargue `superadmin`**— y ahí hay **69
  ligadas, 16 canceladas y CERO pendientes**; las cuatro que están «por dar de alta» son de La Piedad y
  Zamora, fuera de su alcance. Sin una solicitud viva la pantalla abre vacía y **el botón «Abrir la
  escritura a Kepler» no aparece en ningún lado** — que es exactamente lo único que nunca se ha apretado.

**Qué mirar, en este orden:**

| | Qué | Qué sería una falla |
|---|---|---|
| 1 | **Lo primero que ve al entrar.** Abre en «Pendientes» | que su primer acto sea cambiar de pestaña |
| 2 | **Los seis contadores** (Pendientes, Crédito por aprobar, Por dar de alta, Ligadas, Canceladas, Todas) | que un número no cuadre con las filas que muestra al abrirlo |
| 3 | **Las tres cifras de arriba** | que una no se pueda abrir, o lleve a otras filas |
| 4 | ⭐ **El botón «Abrir la escritura a Kepler»** | que no aparezca; que no diga en qué sucursales falta; que el doble clic escriba dos veces |
| 5 | **Cargando, vacío y error** se ven distintos (para el error, quitarle el wifi un segundo y recargar) | que los tres se vean igual, o que el error se vea como vacío |
| 6 | **En su celular** | que la tabla no se apile, que haya que mover de lado, que el botón principal no se alcance con el pulgar |
| 7 | **Claro y oscuro** | que algo se pierda contra el fondo |

**Y se cierra con dos preguntas, que valen más que la lista:** *¿qué te sobra de esta pantalla?* y
*¿qué buscaste y no encontraste?*

⚠️ Lo medido el 2026-12-11 es el **contrato**, no la vista: las tres pantallas de alta tipan limpio y
cumplen las 13 reglas, y el módulo no trae ninguna falla nueva (95 pantallas auditadas, 0 nuevas). Eso
**no** sustituye a este recorrido.

#### Cómo se revierte, si algo sale mal

Apagar el renglón de la 08 en `commercial.kepler_push_switch` (`tipo='cliente'`): una fila, sin
despliegue, y la persona vuelve a teclear en Kepler como hoy. Las fichas que la Suite ya escribió **no
se tocan**: quedan en Kepler como cualquier otra, con su marca `SUITE AC-<folio>`.

#### Lo que NO cambia todavía

Las otras ocho sucursales siguen con doble captura hasta que la semana de la 08 cierre en verde. Y la
forma `md_cat_cli.kpl` de Kepler **sigue abierta** (D11): esto es un canario, no el cierre de la
puerta vieja.


### 7.12 ⛔ La baja no tiene dónde vivir — y el CRUD que sí existe mira otra tabla (2026-12-11)

**Lo que §7.4 daba por hecho era falso.** Su fila **D** decía «un campo de estatus en `kdud`: el
mismo camino que U». Medido hoy contra prod en sólo lectura: **`md.kdud` no tiene casilla de
estatus.**

| Lo que se midió | Resultado |
|---|---|
| Columnas de `kepler_ods.kdud` | **30** (`c1`…`c30`) más `sucursal`; ninguna `_synced_at`, ninguna `_deleted` |
| Casillas con forma de bandera | `c19`: 24,886 vacías y **2** con `'2'` · `c17` es el % de descuento · `c25` es texto libre |
| Casillas que el alta deja vacías (`c18`…`c26`) | `c20`, `c21`, `c22`, `c23`: **cero filas con algo** en las 24,888 · `c18`: 16 · `c24`: 257 · `c26`: 4 |
| Un centinela en grupo o vendedor | `c13` son **24 listas de precio** (`2V001`…), `c12` son claves de vendedor. **Ningún «BAJA»** |
| Una tabla hermana que guarde el estado | `kdudp` tiene 110 columnas y **18 filas** (parámetros) · `kdudent` son domicilios · `kepler_ods.shadow` es el hash de la ingesta |

⭐ **Y el ODS no puede suplirlo:** sólo espeja. Si una ficha desaparece en Kepler, desaparece de la
vista en la siguiente pasada **sin dejar renglón**. Cuadra con lo que ya sabíamos: *Kepler no tiene
disparadores, la existencia la mueve el programa*.

**El maestro, de paso, es más chico de lo que veníamos diciendo:** esas 24,888 filas son **3,176
claves distintas** repetidas por base — 2,559 viven en las nueve, 380 en una sola. La cifra de filas
no es la cifra de clientes.

#### Lo segundo, y pesa más: el ciclo completo YA existe, sobre otra tabla

`libs/commercial/src/lib/commercial-customers/` publica **C-R-U-D entero** sobre
`commercial.customers`, con `COMMERCIAL_CUSTOMERS_GESTIONAR` en cada acto que escribe:

| Verbo | Endpoint | ¿Lo llama una pantalla? |
|---|---|---|
| **C** | `POST /commercial/customers` | **no** |
| **R** | `GET /commercial/customers` | sí |
| **U** | `PATCH /commercial/customers/:id` | **no** |
| **D** | `DELETE /commercial/customers/:id` — *«soft-delete (deleted_at + active=false)»* | **no** |
| + | `POST /commercial/customers/from-store` | sí |

**Tres de los cuatro actos no tienen puerta.** Y la baja **nunca se ejerció**: de las 2,923 filas con
`deleted_at`, **2,922 se escribieron el mismo día** (2026-06-22) y **las 2,923 tienen `deleted_by`
vacío** — fue un script, no una persona. Una fila quedó incoherente (`active = true` con `deleted_at`
puesto): la tabla lleva **dos** marcas de estado que pueden discrepar entre sí.

**Y esa tabla no es el maestro:** 2,049 clientes vivos, de los que 1,547 traen clave del ERP y
**1,542 existen de verdad en `kdud`** — el **48.6 %** de las 3,176 claves. Los otros 502 viven sólo
en la Suite. Nada de lo que se escriba ahí llega a Kepler.

> ⛔ Es la ley 9 (*una sola pieza por acto*) rota en dos: `customer-onboarding` crea y escribe en
> Kepler pero no cambia ni da de baja; `commercial-customers` hace las cuatro sobre una sombra
> parcial que no sale de la Suite. **Ninguno de los dos es el concentrador.**

#### D25 — dónde vive la baja (espera a Edgar)

| | Camino | Qué pasa en Kepler | Qué cuesta |
|---|---|---|---|
| **a** ⭐ | La baja vive en la **Suite** (una marca, con motivo y quién), y en Kepler se apaga el efecto: **límite en 0 y vendedor vacío**, por `UPDATE` casilla por casilla — el camino que ya existe en `[CXC.48]` para el teléfono | el cliente deja de poder comprar a crédito; la ficha y su histórico siguen ahí | un GRANT de `UPDATE`, el verbo, y unificar las dos tablas |
| **b** | Sólo en la Suite, sin tocar Kepler | **nada**: quien venda desde Kepler no se entera | barato, y miente |
| **c** | Borrar la ficha en Kepler | irreversible, y se lleva el histórico | ⛔ no |

**Recomiendo (a)**, con la baja guardada en **una sola** marca, no en dos.

### 7.13 Qué falta para cerrar el 22-dic — reanálisis medido el 2026-12-11

**El ciclo, acto por acto, contra lo que hay en prod hoy:**

| | Acto | Dónde está de verdad | Qué le falta |
|---|---|---|---|
| **C** | Nace | Construido entero. **Ejercido cero veces**: las 103 solicitudes ligadas las tecleó una persona en Kepler y `kepler_written_at` está vacío en todas | el **GRANT** `[ALC.7.21]`; sin él ni siquiera se puede *pedir* una clave |
| **R** | Se consulta | ⛔ **Corregido**: existe `/comercial/customers` («Clientes B2B»), que **sí** busca y lista — pero sobre la sombra: alcanza **1,539 de 3,177** claves | `[ALC.7.14]`: que alcance el maestro entero |
| **U** | Cambia | **No existe** | `[ALC.7.1]` y un GRANT de `UPDATE` sobre `md.kdud` que tampoco existe |
| **D** | Se da de baja | Libro en prod (ledger 1415 y 1416), verbo, tres endpoints y **30 casos verdes** con dos pruebas negativas | la **pantalla**, el **reparto de su llave**, y el efecto en Kepler |

#### ⛔ El choque de calendario que hay que resolver antes de prometer la U

`[ALC.7.1]` —un solo primitivo de escritura de ficha— es la llave de **dos** cosas: el cambio (**U**)
y el apagado en Kepler de la baja (**D**). Y toca `kepler-cliente-sink.adapter.ts`, que es **el camino
del alta**: por la ley 10, está en **veda** desde 7 días antes del canario de la 08. El canario es el
**martes 15** y se revisa el **22**, que es el día del cierre. O sea: **la U no entra antes del cierre
si se hace por el camino obvio.**

⭐ **La salida, y no cuesta más:** el primitivo se extrae del **adaptador del teléfono**
(`[CXC.48]`), que ya hace exactamente lo que falta —`SELECT … FOR UPDATE` → `UPDATE` casilla por
casilla → renglón en `kdlogmov`— y **no está en el camino del alta**. La baja lo usa; el alta migra
después del 22. Eso saca a la U y a la D de la veda sin tocar el canario.

#### El orden de lo que queda, por lo que destraba

| | Qué | Quién | Bloquea a |
|---|---|---|---|
| 1 | **El GRANT del alta** (`[ALC.7.21]`) | **Edgar** (pide su contraseña) | el canario del 15 y todo el acto **C** |
| 2 | **Repartir `COMMERCIAL_CUSTOMERS_BAJA`** | **Edgar** | que la **D** se pueda ejercer (ley 8) |
| 3 | **La pantalla de la baja** (C3 de `[ALC.7.13]`) | Claude | — |
| 4 | **El primitivo desde el teléfono** (`[ALC.7.1]`, por la salida de arriba) | Claude | la **U** y el apagado de la **D** |
| 5 | **El GRANT de `UPDATE`** sobre `kdud` | **Edgar** | que 4 sirva de verdad |
| 6 | **Buscar un cliente cualquiera** (`[ALC.7.14]`) | Claude | el acto **R** |

**Lo que NO cabe antes del 22, y conviene decirlo ahora:** `[ALC.7.22]` (unificar los dos módulos),
`[ALC.7.16]` (una sola bandeja para todo el ERP), `[ALC.7.11]` (el expediente) y `[ALC.7.12]` (el
vigía de la puerta de atrás). Son estructurales y piden su propia fase.

#### Dos huecos que el plan no tenía y ahora sí

- **El saldo de un cliente no tiene fuente en la Suite.** Medido hoy: `commercial.customers.balance`
  está en **cero en los 2,050** vivos —columna muerta, no un saldo— y `commercial.orders` lleva
  **3,420 `confirmed` contra 7 `fulfilled`**, o sea que su estado no avanza y contar «sin surtir» ahí
  no mide nada. Por eso **D23 no se puede instrumentar todavía** aunque se decida: la baja avisa «no
  se pudo medir» en vez de dibujar un cero.
- **502 fichas vivas sólo existen en la Suite** (sin clave de ERP). Nunca van a tener ficha en Kepler
  y el plan no dice qué son ni qué les toca.

### 7.14 ⛔ Corrección: la pantalla de clientes SÍ existe, y se llama en inglés (2026-12-11)

**Lo que escribí mal hoy, horas antes, y de dónde salió el error.** Al abrir la **C3** de la baja
busqué las pantallas de clientes con un `ls | grep cliente` y concluí que **ninguna** dejaba llegar
a un cliente del maestro, y que la **D** «no tenía puerta». El archivo se llama
`comercial-customers.component.ts`, **en inglés**, y la búsqueda en español no lo vio. Es el mismo
defecto de instrumento que ya había cometido con `softDelete` el día anterior, en esta misma fase.

**Lo que hay de verdad, medido contra prod:**

| | Medido |
|---|---|
| `/comercial/customers` — «Clientes B2B» | **978 líneas, viva y registrada**, con permiso `COMMERCIAL_CUSTOMERS_VER` |
| Lo que ofrece | crear · buscar · filtrar (activos, con ruta, crédito) · editar · **desactivar**, con su confirmación · acceso al portal B2B |
| A cuántas claves llega | **1,539 de 3,177**. Quedan **1,643 claves del maestro** fuera de su alcance, y 5 fichas de la Suite traen una clave que el maestro no conoce |
| Qué NO sabe | en cuántas bases de Kepler vive la ficha, si difieren entre sí, y **su «desactivar» no llega a Kepler** |

⭐ **Y lo que sí se sostuvo, con mejor instrumento que el de la mañana:** en los **72 días** que
cubre `analytics.ui_usage`, sus dos endpoints tienen **7,043 llamadas y las 7,043 son `GET`**. Cero
`POST`, cero `PATCH`, cero `DELETE`. **El ciclo está construido y nadie lo ejerce**: se mira, no se
escribe. Eso no lo arregla una pantalla nueva.

#### ⛔ La decisión que esto abre, y que no es mía — **D26**

Hay **dos** candidatas para el acto de dar de baja, y construir la segunda sin decidir empeora la
ley 9 (una sola pieza por acto), que es justo lo que `[ALC.7.22]` ya tiene abierto:

| | Qué | A favor | En contra |
|---|---|---|---|
| **(a)** ⭐ | **La pantalla que existe pasa a mostrar el maestro**: su lista deja de ser la sombra y es las 3,177 claves; su «desactivar» asienta en el libro de `[ALC.7.13]` | una sola pantalla de clientes; la ley 9 se cumple en vez de romperse más; no hay que enseñar nada nuevo | toca una pantalla **viva que 12 puestos abren**, a cuatro días del canario, y nadie la ha mirado con su papel |
| **(b)** | **Una pantalla nueva** para el maestro, y la de B2B se queda como está | no toca nada vivo antes del canario | **dos pantallas de clientes**: la segunda contradice la ley 9 y el equipo tendría que saber cuál abrir |
| **(c)** | **Nada antes del 22**: la baja se queda con su API y sin botón, y las dos se funden en enero con `[ALC.7.22]` | riesgo cero sobre el canario | la **D** del ciclo cierra el 22 **sin puerta**, y el ciclo completo era el mínimo (§7.8) |

**Recomendación: (a).** La ley 9 es la que más caro ha salido en esta fase, y (b) la rompe a
propósito para ahorrar riesgo que (c) ahorra mejor. Si el riesgo sobre el canario pesa más, **(c)**
es honesta y (b) no lo es.

## 8. Bitácora

- **2026-12-10** · Edgar firma **D24** (*«sí, empieza»*): **la Suite se vuelve la puerta**, con fecha
  y arrancando por la **08**. Lo que la medición de hoy agregó, y que reordena el trabajo:

  **(a) La doble captura, ahora por sucursal.** La **08** lleva **55 de 59 ligadas y CERO intentos de
  escritura**: ya captura en la Suite, y la clave se la sigue dando Kepler a mano. No es que la
  sucursal no haya adoptado la Suite — la adoptó, y teclea dos veces.

  **(b) Las tres solicitudes que esperan «ser escritas en Kepler» YA están en Kepler**, capturadas a
  mano, en las nueve bases (CINEPOLIS 9, SAFER JOURNEYS 9, Cervantes 8). Es el peor caso posible para
  el módulo y la prueba más fuerte de D24: el motor no falló, **nunca hubo nada que escribir**.

  ⚠️ **Y una corrección de instrumento que casi publica un cero falso:** la primera medición buscó el
  RFC en `kdud.c7`, que es **Tel. 1** — el mapa real es `CASILLAS_KEPLER` (RFC `c10`, nombre `c3`).
  Dio «0 coincidencias» y habría concluido que las tres eran candidatas al canario, que es lo
  contrario de lo medido. ⭐ Además: **`kdud.c1` está vacía en las 24,780 filas** — la clave es `c2`,
  y cualquier consulta que imprima `c1` como clave está publicando una columna muerta.

  **(c) Dos piezas que el plan daba por inexistentes, y están construidas** (ley 9, buscar antes de
  crear): el motor completo de escritura idempotente con bandeja por servidor
  (`[PGP.122.6]`, **991 intentos** en prod) y el método para detectar cambios hechos por fuera sin
  marca de tiempo en la fuente (`analytics.kepler_ficha_history`, **105,748 filas**). Las dos
  correcciones están en §7.5, y las dos **abaratan** lo que faltaba.

  **Construido hoy:** `[ALC.7.15]` (R2, la bandeja), ensayado contra prod con `BEGIN…ROLLBACK` —
  detalle y pruebas negativas en §7.6.

  ⛔ **Sigue abierta D15** (la zona de Padre Hidalgo) y sigue sin dueño **D16**. *(D21 se cerró el 2026-12-11; ver §7.9.)*

- **2026-12-10** · Edgar: *«re-hazme el plan, hay que basarnos en la ingeniería que lleva detrás, el
  proceso, y no tanto en el resultado»*. **§7 reescrita entera.** Al inventariar la maquinaria
  apareció el hallazgo que reordena todo, y es de **proceso**, no de código:
  `kepler_write_started_at` está en **0 en las 116 solicitudes** — el botón de escribir en Kepler
  **nunca se oprimió, ni una vez**. Las **98 ligadas lo están a claves que YA existían**, con una
  **mediana de 2 minutos** entre crear la solicitud y ligarla (80 de 98 en menos de 10). Eso no es
  «el cliente ya existía»: es que **se captura en los dos lados a la vez**. Hoy la Suite es un
  **espejo**, no una puerta — y eso es **D24**, la decisión que destraba o entierra el concentrador.
  Además, la **08 hace 59 de las 116** solicitudes (51 %): la adopción vive en una sucursal.
  ⭐ Lo que el inventario también mostró, y la versión anterior no decía: **cambiar, dar de baja y
  fundir no son tres motores**, son el mismo camino `reservar → armar → repartir` con otro verbo;
  lo caro que comparten es la **bandeja de pendientes (I3)** y el **historial (I5)**.
  ⛔ Y lo que no se puede con lo que hay: **detectar un cambio por fuera (I7)** — el dato de origen
  no trae cuándo cambió, así que no es cuestión de esfuerzo. De **ocho invariantes**, sólo **dos**
  (I4 y I8) están sostenidos por código, y los dos los sostiene la pieza que nunca ha corrido.
  La numeración de §7 cambió: las referencias del tracker y de esta bitácora se reapuntaron en el
  mismo commit.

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

  **(a) La derivación no sale de partir el `code`.** El §7.1 de entonces (hoy §7.3, reescrito) decía que la clave vivía aplastada en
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

  ⛔ **Espera al PM: D17–D24** (§7.9), y siguen abiertas **D15** y **D16**.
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
- **2026-12-10** · Edgar decide el reparto de la llave de Kepler: *«jefes de zona, direccion y credito y
  cobranza»* (`[ALC.7.19]`, migración escrita y **sin aplicar**). Medir ese reparto **tumbó la premisa de
  §7.11 escrita horas antes**: la llave ya la alcanzaba quien captura en la 08, por `superadmin`. La
  corrección queda **en el mismo §7.11**, no en una nota al pie.
- **2026-12-10** · Edgar: *«ponle fecha a D24 y arranca con la 08»*. **D24 y D18 quedan cerradas**
  (§7.11). Al medir los prerrequisitos apareció que el interruptor ya estaba encendido en las nueve y
  que el obstáculo es **una sola persona sin la llave**, no el código.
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
- **2026-12-11** · ✅ **D26 (a) hecha, de punta a punta (`eec126c0a`).** La pantalla
  `/comercial/customers` lee el **maestro** (3,177 claves) y no la ficha de la Suite (1,539):
  **1,643 claves que nunca mostró** ahora se encuentran, cada una dice en cuántas de las nueve
  bases de Kepler vive, y **166 avisan que se llaman distinto según la sucursal**. Su botón de
  desactivar dejó de escribir `deleted_at` a secas y llama al verbo del libro de `[ALC.7.13]`,
  **por `erp_customer_code`** — porque **9 claves tienen dos fichas vivas** y apagar una dejaba
  viva a su gemela. El acuse declara lo que NO pasó: *en Kepler el cliente sigue comprando*.
  La vista quedó **aplicada en prod** (ledger 2330) después de que el vigía frenara el despliegue
  por ella; verificada desde afuera: `security_invoker = true`, 3,177 filas.
  ⚠️ Dos cosas que esto NO cierra: la pantalla **sigue sin validación visual**, y
  `COMMERCIAL_CUSTOMERS_BAJA` **sigue sin repartir**, así que el acto todavía no se puede ejercer.
  ⭐ Medido de paso: `check:tokens` en modo acotado **dice ✅ sobre 0 archivos** cuando el trabajo
  no está commiteado — así se me colaron cuatro `var()` a tokens inexistentes (`--fs-1`, `--fs-2`),
  que sólo aparecieron al correrla con `--todo`. Correr una compuerta acotada antes del commit no
  mide nada.
- **2026-12-11** · Medido el maestro para la **D** del ciclo: `kdud` no tiene casilla de estatus,
  y el C-R-U-D que sí existe (`commercial-customers`) mira una sombra del **48.6 %** que no llega a
  Kepler. §7.12, y la fila **D** de §7.4 corregida: su premisa era falsa.
- **2026-12-11** · **D21 cerrada**: Edgar es el dueño de `[ALC.7]` y la fase cierra el **martes 22-dic**
  (tablero movido del 19 al 22 y verificado). Quedan **11 días naturales y 7 hábiles**, y el 22 es el
  **mismo día** en que se mira la semana del canario de la 08: el cierre no tiene holgura para un arreglo.
- **2026-12-11** · **Reanálisis del plan completo** (§7.13), pedido por Edgar. El ciclo, acto por
  acto: **C** construido y ejercido cero veces, **R** sólo por el problema, **U** inexistente, **D**
  con C0, C1 y C2 en pie (30 casos verdes). ⛔ Y el choque que hay que resolver antes de prometer la
  **U**: `[ALC.7.1]` toca el camino del alta, que está en **veda** hasta el 22 — o sea, hasta el día
  del cierre. La salida: extraer el primitivo del adaptador de **teléfono**, que hace lo mismo y no
  está en veda. Dos huecos nuevos: el **saldo no tiene fuente** en la Suite (la columna está en cero
  en los 2,050 vivos y los pedidos no avanzan de estado), y **502 fichas** viven sólo en la Suite.
- **2026-12-11** · ⛔ **Corrección (§7.14): la pantalla de clientes existe y se llama en inglés.**
  Escribí que la **D** «no tenía puerta» y es falso: `/comercial/customers` hace el ciclo completo
  sobre `commercial.customers`. Mi `grep` en español no vio `comercial-customers.component.ts` —el
  mismo defecto que con `softDelete` el día anterior—. Lo que sí se sostiene, y con mejor medición:
  **7,043 llamadas en 72 días y las 7,043 son `GET`**; el ciclo está construido y **nadie lo
  ejerce**. Abre **D26**: una pantalla de clientes o dos.
- **2026-12-11** · `[ALC.7.14]` C0 y C2: `commercial.v_cliente_maestro` (3,177 claves, ejercida
  contra prod en 167 ms antes de escribirla) y dos endpoints bajo `COMMERCIAL_CUSTOMERS_VER`.
  **166 claves se llaman distinto según la base y 173 tienen RFC distinto**: la vista lo publica y
  no elige. 12 casos verdes y dos pruebas negativas.

### 7.15 La U construida, de C0 a C2 — lo medido el 2026-12-12

Con **D27** firmada (sólo identidad), el acto **U** quedó construido hasta la capa C2. Lo que se midió
al hacerlo, y que cambia cómo hay que leer el maestro:

- **El valor anterior no es uno.** Por eso el libro `commercial.customer_field_changes` guarda **una
  fila por casilla y por base** (ledger 1426). De las 2,802 claves que viven en dos o más bases,
  difieren el nombre en 202, la dirección en 178, el RFC en 244 y el teléfono en 101. Un libro con un
  solo `old_value` tendría que elegir una base y mentir sobre las otras ocho.
- ⭐ **Los números de «basura» del maestro estaban inflados.** Limpiando el retorno de carro primero,
  los RFC que pasan de 13 caracteres son **128**, no 310: más de la mitad era un `\r` pegado, porque
  `btrim()` de Postgres **no lo quita**. Lo que sí es real: de 24,266 RFC, **314** no tienen formato
  válido; **98** códigos postales no son cinco dígitos; **9** CURP traen 19 caracteres.
- **El tope de largo de cada casilla NO se puede medir desde aquí.** Vive en Kepler, y en el ODS todas
  son `text` sin tope. Lo único medible es el valor más largo que ya convive: nombre 72, direcciones
  40, estado 31, correo 42. Eso es un **piso conocido**, no un tope, así que el largo **avisa** y no
  bloquea. El formato sí bloquea, porque ése sí se sabe.
- ⭐ **Una prueba encontró un defecto del propio diseño**: normalizar el código postal a dígitos
  convertía `abcde` en vacío, y el servicio lo leía como «vaciar la casilla a propósito». Habría
  borrado el dato bueno de Kepler sin que nadie lo pidiera. Ahora se distingue el vacío de origen del
  vacío por normalización.
- **Llave propia, no `GESTIONAR`.** A `COMMERCIAL_CUSTOMERS_GESTIONAR` la alcanzan **10 puestos**,
  entre ellos cajero, marketing y telemarketing; corregir una ficha escribe en las nueve bases. La
  llave nueva `COMMERCIAL_CUSTOMERS_CORREGIR` se repartió a los mismos tres de la baja (ledger 1427):
  **11 personas, 11 sin contar `superadmin`** — la prueba de la ley 8.
- **Deuda con nombre**: el teléfono (`c7`) queda en **dos** libros, éste y `finance.customer_phone_changes`
  de `[CXC.48]`, que tiene 0 filas y nunca se ejerció. No se funden hoy porque `finance` y `commercial`
  no se importan entre sí. Para que no haya dos verdades **al leer**, la vista `v_customer_field_changes`
  une los dos.

⚠️ **Lo que falta, y no se pinta de verde:** la **C3** (la pantalla del cambio), el **GRANT `alc72`**
sin correr —por eso toda fila nace `kepler_status = pendiente` y la ficha en Kepler sigue diciendo lo
de antes— y el recorrido con una persona de verdad (ley 15).
