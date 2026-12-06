# LE · Plan v4 — una cuenta por cada caja, el gasto entra donde ocurre, y la bóveda no entrega sin permiso

> **Pedido de Edgar, 2026-12-06:** *«actualiza o genera el plan para mejorar este módulo de caja.
> Mencionar también que para las reposiciones mi idea es que se metan los gastos a la caja de cada
> sucursal, para saber los gastos o lo que se le da a cada sucursal.»*
>
> **Reemplaza al [plan v3](FASE_LE_PLAN_V3_EL_MOTOR_SE_SUPERVISA_SOLO_2026-12-04.md)** y recoge, en
> un solo orden, lo que hoy vive repartido en ocho documentos de LE y diez de CG (§1).

```
OBJETIVO: que cada caja de efectivo de la empresa —la bóveda, Caja General y las 9 sucursales—
          tenga su propia cuenta en el libro; que el gasto se registre en la caja donde ocurre;
          y que ninguna salida de la bóveda ocurra sin que el sistema la autorice.

MÉTRICA:  tres, porque son tres cosas distintas y se mueven por separado.

  M1 · Cajas con cuenta propia en el libro
       HOY: 1 de 10 (sólo Caja General de oficinas). Las 9 sucursales no existen
            como cuenta: 26 cuentas vivas en cashbook, ninguna de sucursal.
       META: 10 de 10.

  M2 · Pesos de salida de efectivo que se pueden ver con el nombre de la caja que los puso
       HOY: 0 % — $0 de $16,049,631.54 con impuestos (1,612 salidas, 1-oct a 4-dic).
       META: la fija Edgar con D1.

  M3 · Dispensaciones de la bóveda que el sistema autorizó ANTES de entregar el billete
       HOY: 0 de 565 ($24,629,830.00 en 6 meses). El control existe de fábrica
            y está apagado en los 6 grupos del equipo.
       META: 100 % de lo que el equipo trata como retiro.

CAPA TOPE: C3
ÁREA:      Finanzas
DUEÑO:     ⛔ sin asignar — D1
MEDIDO:    2026-12-06 contra pg-prod (system_identifier 7688376744939610156) en sólo
           lectura, y contra la consola del equipo de efectivo en sólo lectura.
           M2 es del 2026-12-04 y se arrastra con su fecha: no se volvió a medir hoy.
```

---

## 1. Por qué un plan v4, y qué deja de estar suelto

El módulo de caja tiene hoy **dieciocho documentos**: ocho de LE y diez de CG. Ninguno está mal;
el problema es que **nadie puede leer dieciocho documentos antes de mover una línea**, y entre
ellos las decisiones se repiten, se contradicen en las fechas y se esperan unas a otras.

Este plan **no agrega un anexo más**. Es el índice ejecutable: dice qué se hace, en qué orden y
quién firma qué, y manda sobre los demás cuando discrepen.

| Documento | Qué aporta | Qué pasa con él |
|---|---|---|
| [Plan v3 · «el motor se supervisa solo»](FASE_LE_PLAN_V3_EL_MOTOR_SE_SUPERVISA_SOLO_2026-12-04.md) | el motor de partida doble, ya encendido | **reemplazado** por éste |
| [Anexo · reposición por caja](FASE_LE_ANEXO_REPOSICION_POR_CAJA_2026-12-04.md) | la medición de las 9 cajas y los tres huecos | **vigente**, es el C0 de §5 |
| [Anexo · gasto en efectivo](FASE_LE_ANEXO_GASTO_EN_EFECTIVO_2026-12-04.md) | si el gasto estaba autorizado | **vigente**, hermano del anterior |
| [Anexo · registro de irregularidades](FASE_LE_ANEXO_REGISTRO_DE_IRREGULARIDADES_2026-12-06.md) | las 30 irregularidades y la bandeja única | **vigente**, es el C1 de §6 |
| [Anexo · la caja cerrada](FASE_LE_ANEXO_CAJA_CERRADA_2026-12-05.md) | nada entra sin anuncio, nada sale sin orden | **vigente** |
| [Anexo · cuadre](FASE_LE_ANEXO_CUADRE.md) · [una sola Caja General](FASE_LE_ANEXO_UNA_SOLA_CAJA_GENERAL.md) | ya aplicados | **históricos** |
| Los diez `FASE_CG_*` | la pantalla de Caja General | **vigentes como diseño**, no como plan |

---

## 2. Lo medido hoy

### 2.1 El motor está construido y **sin alimentar**

`cashbook` no es un plan: son **23 tablas en producción**. El problema no es que falte; es que las
que le dan **criterio** están **vacías**.

| Pieza | Filas | Lectura |
|---|---:|---|
| `entries` · `entry_lines` | **960** · **1,926** | el motor **funciona**: partida doble real, descuadre 0 |
| `accounts` | **26** | las custodias que existen (§3) |
| `findings` | 25 | la bandeja, viva |
| **`withdrawal_orders`** | **0** | ⛔ **no hay una sola orden de retiro.** Sin esto, «ninguna salida sin orden» (ADR-112) no tiene contra qué comparar |
| **`authorization_rules`** | **0** | ⛔ la regla que debería autorizar **no está escrita** |
| **`drawer_limits`** | **0** | ⛔ ninguna caja declara cuánto puede tener |
| **`counts`** | **0** | ⛔ **ningún arqueo**: el libro nunca se ha contrastado contra el billete |
| **`machine_users`** | **0** | ⛔ nadie del equipo está ligado a una persona de la Suite |
| `business_days` | **1** | ⛔ una sola jornada, la del **27-oct**, en estado `abierta` **desde hace 40 días** |

⭐ **Ésta es la foto que ordena todo el plan.** No hay que construir un motor: hay que **darle de
comer**. Cinco tablas en cero son cinco controles que no pueden fallar porque nunca arrancaron, y
una jornada que lleva 40 días abierta es un libro que **no ha cerrado nunca**.

### 2.2 El equipo de efectivo, leído de su propia configuración

> Sesión de administrador en **sólo lectura** el 2026-12-06, autorizada por Edgar. Se leyeron los
> mismos `GET` que la consola pide al cargar. **No se guardó nada, no se aprobó nada.**

**a) El control de autorización está apagado en los SEIS grupos.** No es que GERENTE sea la
excepción: `requestAuthIfReqExceedsPeriodLimit = 0` en los seis. **El equipo nunca ha pedido
autorización a nadie**, y la bandeja responde hoy `{"requests":[]}`.

**b) Los topes, tal como están:**

| Grupo | Tope diario | Tope por operación | Puertas físicas | Usuarios |
|---|---:|---:|---|---|
| SUPERVISOR | **2,000** | **500** | — | **ninguno** |
| **GERENTE** | `0` | `-1` | ⛔ **`safe` y `refill`** | 3 |
| INGENIERO · Aux Caja · Vendedores · Básico | `-1` | `-1` | — | 1 · 2 · 1 · 0 |

- ⛔ **El único grupo con un tope real está vacío.** SUPERVISOR tiene $2,000 al día y $500 por
  operación, y **nadie pertenece a él**. El tope existe, configurado y sin usar.
- ⛔ **Sólo GERENTE puede abrir las puertas físicas** de la caja fuerte y de la recarga
  (`maintenanceDoorsAvailable`). Las mismas 3 personas que dispensan. Es una **quinta puerta** que
  no estaba en el conteo anterior, y no se cierra con reglas de software.
- La semántica de `dailyLimit = 0` deja de importar en la práctica: **una dispensación de
  $1,014,000.00 pasó**, así que ese `0` no frena nada.

**c) El equipo conoce 16 operaciones; nosotros vemos 7.** Las otras nueve están habilitadas y
nunca se han usado: *Vaciar Bolsa, Vaciado Manual, Mover a Bolsa, Dotación Manual, Recolección de
Cassette, Traspasar, Depósito y Dispensación de Bóveda Virtual, Recolección de Bandeja*. ⚠️ Una
operación habilitada que nunca se usó es una puerta que **nadie está mirando**: el día que alguien
la use, ningún control la espera.

**d) «Vaciar Stocks» no tiene tope que exceder — ahora leído de la configuración.** Los únicos
campos de monto en un grupo son el tope diario, el tope por operación —explícitamente del modo
*free float*, que es dispensar— y el de cambio. **No existe campo de límite para «Vaciar Stocks»,
«Mover a Bolsa» ni «Dotar».** Sin límite que exceder, la autorización no se puede disparar. Esto
confirma lo medido esta mañana, pero **ya no por inferencia**: por lectura directa.

### 2.3 ⚠️ Una corrección a lo publicado esta mañana

Esta mañana escribí que el campo `depWithAmountRequests`, vacío en los 1,647 movimientos,
probaba que **la bandeja de autorización no se había ejercido nunca**. **Eso estaba mal.** Al leer
la configuración aparece `depositWithAmountActive: false`: ese campo pertenece a otra función —el
depósito con monto declarado— que simplemente **está apagada**. No dice nada sobre la bandeja.

Lo que sí sostiene la conclusión, y se midió: la referencia obligatoria (565 de 565 en Dispensar
contra 0 de 16 en Vaciar Stocks) y, ahora, **la ausencia del campo de límite** en §2.2d. La
conclusión no cambia; **uno de sus tres apoyos era falso y se retira**.

---

## 3. El modelo: tres niveles de custodia, y las nueve cajas que faltan

El dinero vive en tres niveles, y cada nivel es **una cuenta con dueño**:

```
   BÓVEDA              el equipo de efectivo. Guarda el billete. No decide nada.
      │                   ↓ dispensar (contra orden)        ↑ depositar
   TESORERÍA           Caja General, oficinas. De aquí sale el dinero de la empresa.
      │                   ↓ reposición (contra gasto)       ↑ rendición
   LAS NUEVE CAJAS     una por sucursal. Fondo fijo. Aquí ocurre el gasto.
```

Hoy el libro tiene **26 cuentas**: la bóveda, Caja General en pesos, dólares y documentos, las
rutas por rendir, tránsito a banco, cambio de divisas, apertura y suspenso. **Ninguna es la caja de
una sucursal.** Ése es el hueco que cierra el pedido de Edgar.

---

## 4. ⭐⭐ La reposición como la pide Edgar: el gasto entra a la caja de la sucursal

> *«para las reposiciones mi idea es que se metan los gastos a la caja de cada sucursal, para saber
> los gastos o lo que se le da a cada sucursal»*

### 4.1 Qué cambia, en una frase

Hoy la reposición es **un monto que se le entrega a una zona**. Con el cambio, la reposición pasa a
ser **el espejo exacto de los gastos que esa sucursal ya documentó**: no se repone un monto, se
repone **lo gastado**.

### 4.2 Por qué eso contesta las dos preguntas, y una tercera

| La pregunta | De dónde sale la respuesta |
|---|---|
| *«¿qué gasta cada sucursal?»* | la suma de lo que salió de su caja |
| *«¿qué se le da a cada sucursal?»* | la suma de lo que entró a su caja por reposición |
| ⭐ *«¿cuánto debería tener ahora mismo?»* | **el saldo de su caja** — y eso **nadie lo puede contestar hoy** |

La tercera no la pediste y es la que convierte esto en un control: un saldo que se puede predecir
es un saldo que se puede **contrastar contra el billete**.

### 4.3 La decisión de fondo: fondo fijo, o cuenta corriente

| | **(a) Fondo fijo** *(recomendada)* | (b) Cuenta corriente |
|---|---|---|
| Cómo funciona | la caja arranca con un monto `F`; gasta; se le repone **exactamente lo que comprobó**; vuelve a `F` | se le entrega dinero cuando pide; el saldo flota |
| Qué se puede afirmar | **«esta caja debe tener `F` menos lo que gastó y aún no comprobó»** | «esta caja tiene lo que tenga» |
| Cómo se detecta un faltante | **solo, por aritmética**: el saldo no vuelve a `F` | no se detecta: falta e «todavía no le reponen» se ven igual |
| Qué cuesta | fijar `F` por sucursal **una vez** | nada |

⭐ **Recomiendo (a), y es la razón de fondo de todo el plan:** con fondo fijo, **la caja se supervisa
sola**. El fondo es una constante, así que cualquier desvío es una resta, no una sospecha — y eso
es exactamente lo que pediste cuando dijiste que esta caja no tiene supervisor y tiene que
mantenerse supervisada automáticamente.

Con (b) hace falta alguien que mire. Con (a) hace falta una resta.

### 4.4 Cómo se ve, en asientos

```
  Fondo inicial      CAJA:06  +25,000      ←  CAJA_MXN  −25,000     (una vez)

  Gasto del día      GASTO    + 1,340      ←  CAJA:06   − 1,340     (lo captura quien gasta)
                     CAJA:06 queda en 23,660 — y eso es lo que debe haber en el cajón

  Reposición         CAJA:06  + 1,340      ←  CAJA_MXN  − 1,340     (exactamente lo comprobado)
                     CAJA:06 vuelve a 25,000
```

**Tres propiedades que salen gratis de escribirlo así:**

1. **La reposición no se teclea.** Es la suma de los gastos comprobados y no repuestos. Un monto
   distinto **no se puede capturar**, porque no hay dónde.
2. **El saldo de la caja es una predicción**, no un reporte. Contarlo y compararlo es un arqueo.
3. **Quien repone no elige el monto.** Deja de ser una decisión y pasa a ser una consecuencia —
   que es la forma de quitar al supervisor sin quitar la supervisión.

### 4.5 La `00` no se repone, pero sí se ve

A Caja General de oficinas **no se le repone**: es de donde sale el dinero. Pero son
**$8,791,585.04 — el 54.8 % de todo el efectivo que sale** — y hoy están excluidos por una
constante en el código, así que **no tienen pantalla**. «No se le repone» y «no se ve» se
confundieron en una sola regla; se separan.

### 4.6 El gasto se captura donde ocurre

⛔ Si el gasto lo teclea alguien en oficinas tres días después, esto no funciona: el saldo de la
caja nunca es cierto y el arqueo siempre falla por un motivo legítimo. **El gasto lo registra quien
lo hace, el día que lo hace, desde donde está** — con la cuenta ya elegida por su sucursal y la
sucursal ya elegida por su usuario. Dos datos: cuánto y de qué. Lo demás se deriva.

---

> ⭐ **El cómo está en el [plan de entregables](FASE_LE_PLAN_V4_ENTREGABLES_2026-12-06.md)**:
> diez entregables con sus archivos reales, sus migraciones, sus pruebas negativas y sus ocho
> compuertas. Esta sección es el resumen; ahí está el detalle de ingeniería.

## 5. La ingeniería

### 5.1 Las nueve cajas son **nueve filas**, no nueve módulos

`cashbook.accounts` ya tiene `holder_kind` y `holder_ref`, y ya los usa para las rutas
(`POR_RENDIR:RUTA:27`). Las cajas de sucursal entran por la misma puerta:

```sql
INSERT INTO cashbook.accounts (code, name, class, holder_kind, holder_ref, witness)
SELECT 'CAJA:' || s.codigo, 'Caja · ' || s.nombre, 'fisica', 'sucursal', s.codigo,
       'arqueo ciego'
  FROM (…las 9 sucursales…) s
ON CONFLICT (tenant_id, code) DO NOTHING;
```

⭐ **Nueve filas, cero código nuevo.** Esto es lo que vale de haber construido el motor con
custodias genéricas en vez de con una tabla por caja: la décima sucursal será otra fila.

### 5.2 El fondo fijo es un límite, y la tabla ya existe

`cashbook.drawer_limits` está en producción y **vacía**. El fondo fijo es su primer uso real: una
fila por caja con su monto, su vigencia y quién lo fijó. Que sea una fila y no una constante es lo
que permite cambiarlo sin desplegar — y deja **quién lo cambió y cuándo**.

### 5.3 La reposición es una **vista**, no un proceso

Lo que una sucursal tiene por recuperar es:

```
  por_reponer(caja) = Σ gastos comprobados  −  Σ reposiciones aplicadas
```

Las dos sumas ya son asientos. **No hay un estado nuevo que mantener**, no hay un `status` que se
pueda quedar atrás, y no hay un trabajo nocturno que lo recalcule. Es la resta de dos columnas del
mayor que ya existe.

⛔ Esto es deliberado y es la lección de las cinco tablas en cero de §2.1: **un número derivado no
se puede quedar sin alimentar.** Cada vez que se materializa un saldo, nace un trabajo que lo
mantenga, y ese trabajo es el que falla en silencio.

### 5.4 El arqueo cierra el circuito

`cashbook.counts` está vacía: **el libro nunca se ha contrastado contra el billete**. Con fondo
fijo, el arqueo se vuelve trivial de interpretar — se cuenta el cajón y se compara contra un número
que el sistema ya predijo. La diferencia, si la hay, **nace como hallazgo con dueño**, no como una
conversación.

Y se cuenta **a ciegas**: la pantalla no muestra el esperado antes de capturar. Un arqueo que te
dice la respuesta no es un arqueo.

### 5.5 La bóveda: el sistema autoriza antes de entregar

Lo de §2.2 convertido en orden de trabajo:

1. **Quitarle a GERENTE la configuración del equipo y la gestión de usuarios.** Hoy los 3 que
   retiran pueden cambiar su propio tope. Mientras eso siga, todo lo demás es decorativo.
2. **Poner usuarios en SUPERVISOR**, que ya tiene topes configurados y está vacío.
3. **Bajar el tope de GERENTE y prender «pedir autorización al exceder»** — con tope bajo, **todo**
   retiro cae a la bandeja.
4. **La Suite aprueba** contra orden vigente, jornada abierta y límite. La plomería ya existe: el
   adapter hace POST autenticado desde hace meses.
5. **Prueba negativa, obligatoria:** pedir un retiro sin orden y **ver que el equipo no entrega el
   billete**. Hasta que eso se vea con los ojos, el control es una intención (regla 12).

⚠️ **Alcance honesto:** esto cubre **$24.6 M** de dispensaciones y **deja fuera $2.98 M** de
«Vaciar Stocks», que no tiene tope que exceder (§2.2d). Esa puerta se cubre por el otro lado: cada
«Vaciar Stocks» **nace como hallazgo abierto** hasta casarse con un depósito en tránsito.

### 5.6 Qué hace esto *automáticamente*, sin nadie mirando

| Lo que antes necesitaba un supervisor | Lo que lo reemplaza |
|---|---|
| revisar que la reposición sea razonable | **no se teclea**: es la suma de lo comprobado |
| revisar que la sucursal no guarde de más | el fondo es constante: **sobra o falta es una resta** |
| revisar que el retiro de bóveda esté justificado | **la regla contesta** contra orden vigente |
| revisar que el gasto tenga comprobante | sin comprobante **no hay reposición**, y el saldo lo delata |
| darse cuenta de que algo quedó abierto | la jornada abierta **40 días** sería un hallazgo, no un dato |

---

## 6. El orden, por capas

### C0 · Dato — *lo que hay que saber antes de construir*

| | Qué | Por qué primero |
|---|---|---|
| `LE4.0.1` | Separar, de los $8.79 M de la `00`, cuánto es gasto propio de oficinas y cuánto se pagó por cuenta de otra sucursal | la consulta **ya existe** y no se ha corrido; el número decide cómo se presenta la `00` |
| `LE4.0.2` | Ligar los usuarios del equipo de efectivo con las personas de la Suite (`machine_users`, hoy en 0) | sin esto, ningún movimiento de bóveda tiene autor |
| `LE4.0.3` | Medir cuánto efectivo tiene hoy cada sucursal, contándolo | es el `F` de partida; sin esto el fondo fijo arranca de un número inventado |

### C1 · Dominio

| | Qué |
|---|---|
| `LE4.1.1` | Las 9 cuentas de caja + la `00` visible (§5.1) |
| `LE4.1.2` | El fondo fijo en `drawer_limits` (§5.2) |
| `LE4.1.3` | El gasto se asienta contra la caja de su sucursal |
| `LE4.1.4` | `por_reponer` como vista (§5.3) |
| `LE4.1.5` | El arqueo y su diferencia como hallazgo (§5.4) |
| `LE4.1.6` | La regla de autorización de bóveda (§5.5), **contra `withdrawal_orders` cargadas** |

### C2 · API y base

Cerrar la jornada del 27-oct y abrir el ciclo diario · los endpoints de gasto, arqueo y reposición
· el carril que aprueba contra el equipo, **ejercido una vez contra una solicitud real**.

### C3 · UI

Una pantalla por rol, no una por tabla: **el que gasta** captura dos datos desde la sucursal · **el
que cuenta** ve un campo vacío · **el que repone** ve una lista de montos que no puede editar ·
**Dirección** ve las diez cajas y su saldo.

⛔ Antes de dibujar cualquiera de las cuatro, las cinco preguntas por escrito de la skill `diseno`.

---

## 7. Decisiones

⭐ **Primero, las que se retiran.** El embudo tiene **65 renglones esperándote**; este plan cierra
dos en vez de abrirlos:

- ~~**D56** · ¿quién lee la configuración del equipo?~~ → **resuelta hoy**: se leyó (§2.2).
- ~~**D52** · ¿quién investiga el Suspenso?~~ → **ya no hace falta nadie**: el mecanismo quedó
  probado al peso; se atribuye solo.

**Lo que sí necesita tu firma — cuatro, y las cuatro son de dinero o de personas:**

| # | Decisión | Recomendación |
|---|---|---|
| **D1** | **Dueño y fecha de cierre** de este plan | Sin esto la fase cae a ⏸️ sola. Es la única que bloquea a las otras tres |
| **D2** | **El fondo fijo de cada sucursal**: ¿cuánto debe tener cada caja? | Arrancar con lo que hoy tienen (`LE4.0.3`) y ajustar a los 30 días con el gasto real. **Es dinero: es tuya** |
| **D3** | **Los permisos del equipo de efectivo**: quitarle a GERENTE la configuración y la gestión de usuarios, poner gente en SUPERVISOR, bajar el tope y prender la autorización | **Sí, y es lo primero.** Son 3 personas y un equipo físico. **Coordinarlo con Sistemas en una sola pasada**, junto con rotar la clave de fábrica |
| **D4** | **La clave de fábrica** del equipo sigue activa y está escrita en un repositorio **público** | **Rotarla ya.** Al rotarla hay que actualizar **los dos** secretos (`ingest-env` y `feeds-env`) en la misma ventana, o la ingesta se queda sin sesión |

⚠️ **D3 y D4 son la misma visita al equipo.** Hacerlas juntas, o la segunda deja fuera de servicio
lo que hizo la primera.

---

## 8. Lo que NO se midió

- **M2 no se volvió a medir hoy.** El 0 % de $16,049,631.54 es del **2026-12-04** y se arrastra con
  su fecha. Antes de abrir C1 hay que re-medirlo: dos días de movimiento no lo cambian, pero la
  regla es la regla.
- **Cuánto efectivo hay hoy en cada sucursal.** Nadie lo sabe: es `LE4.0.3`, y hasta tenerlo el
  fondo fijo no tiene punto de partida.
- **Si el tope diario del equipo suma todas las operaciones de salida o sólo las dispensaciones.**
  Los nombres de los campos dicen que sólo dispensaciones; **no se probó** subiendo un tope y
  excediéndolo, porque eso es escribir en la configuración de una caja viva.
- **El formato de la bandeja con una solicitud viva.** Se vio su forma (`{"requests":[]}`) pero
  **vacía**: no se sabe qué trae un renglón real.
- **Las nueve operaciones habilitadas y nunca usadas** (§2.2c): no se midió si alguna tiene control
  propio.
- **Nada de este plan existe todavía.** Es un plan. Lo único construido es lo de §2.1.

---

## 9. Definición de Terminado

1. Las 10 cajas tienen cuenta y saldo, y el saldo se puede contrastar contra el billete.
2. El gasto se captura en la sucursal, el día que ocurre, en dos datos.
3. La reposición **no se teclea**: sale de los gastos comprobados.
4. Cada peso que sale de una caja dice de qué caja salió (M2).
5. Ninguna dispensación de bóveda ocurre sin que el sistema la autorice, **y hay una prueba
   negativa corrida** que lo demuestra (M3).
6. La jornada abre y cierra todos los días, y una jornada abierta de más **es un hallazgo**.
7. Lo que no se pudo medir está **declarado**, no dibujado en cero.

---

## 10. Bitácora

| Fecha | Qué pasó |
|---|---|
| 2026-12-06 | Plan v4, pedido por Edgar. Reemplaza al v3 y ordena los 18 documentos del módulo. Tres aportes: **(1)** la medición de hoy muestra que el motor está construido y **sin alimentar** —`withdrawal_orders`, `authorization_rules`, `drawer_limits`, `counts` y `machine_users` en **cero**, y la jornada del 27-oct lleva **40 días abierta**—; **(2)** la idea de Edgar sobre reposición se formaliza como **fondo fijo por sucursal**, que es lo que permite que la caja se supervise sola; **(3)** la configuración del equipo de efectivo se leyó en sólo lectura: la autorización está apagada en **los 6 grupos**, el único grupo con tope real **está vacío**, y sólo GERENTE puede abrir las puertas físicas. Se retiran D52 y D56; quedan cuatro decisiones |

---

*Medido el 2026-12-06 contra `pg-prod` en sólo lectura (`system_identifier` 7688376744939610156) y
contra la consola del equipo de efectivo en sólo lectura, sin guardar ni aprobar nada. Sin nombres
de personas asociados a conducta: el repositorio es público.*
