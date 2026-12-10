# LE · Plan v4 · Entregables — qué código se escribe, en qué orden, y qué prueba cada uno

> **Pedido de Edgar, 2026-12-06:** *«arma el plan para generar el código y la ingeniería que habrá
> por detrás, en entregables. Sin embargo quiero que ya tengas bien analizado todo: efectivo de caja
> chica, CAOS, reposición, seguridad ante desvíos, seguridad ante no reportado, reportes, arqueos,
> etc. Necesito que tengas abordado bien cada punto.»*
>
> Es el **cómo** del [plan v4](FASE_LE_PLAN_V4_UNA_CUENTA_POR_CADA_CAJA_2026-12-06.md), que es el
> **qué**. Diez entregables, cada uno con sus archivos reales, su migración, sus pruebas y la
> compuerta que lo sostiene.

---

## 0. Cómo leer esto, y qué cuenta como entregado

Un **entregable** es una tanda de trabajo que termina en algo que **se puede ver funcionando en
producción**. No es una capa, no es un sprint y no es un documento. Cada uno trae seis cosas:

| | Qué significa |
|---|---|
| **Entrega** | la frase que se puede decir en voz alta cuando está listo |
| **Toca** | los archivos **reales** del repo, con su ruta |
| **Migración** | el DDL, o «ninguna» |
| **Reglas** | lo que el código decide, dicho en una línea cada una |
| **Pruebas** | incluida **la negativa**: romperlo a propósito y ver el rojo (regla 12) |
| **Criterio** | el número que tiene que moverse, y contra qué se mide |

⛔ **Nada cuenta como entregado sin su prueba negativa.** Una compuerta que nunca se vio en rojo es
una intención, y este módulo ya tiene cinco tablas que lo demuestran (§1.2).

---

## 1. Lo primero: casi nada de esto es código nuevo

### 1.1 El tamaño de lo que ya existe

| Dónde | Producción | Pruebas |
|---|---:|---:|
| `libs/finance/src/lib/caja/` | **71 archivos** | 63 |
| `libs/finance/src/lib/cashbook/` | **15 archivos** | 15 |
| `cashbook` en la base | **23 tablas**, con cadena de hashes y RLS | — |

**Y lo que esos archivos ya resuelven es, en buena parte, lo que íbamos a pedir:**

- ⭐ [`codigo-orden.ts`](../../../libs/finance/src/lib/cashbook/codigo-orden.ts) — *«ningún peso sale
  de la máquina sin una orden»*. **Ya está implementado**: cada orden vigente lleva un código corto
  que la cajera teclea al inicio de la referencia de CAOS; con él el libro sabe contra qué asentar,
  sin él el retiro cae a Suspenso. El formato se eligió **midiendo** 148 retiros antes de fijarlo.
- ⭐ [`cashbook-ventanilla.service.ts`](../../../libs/finance/src/lib/cashbook/cashbook-ventanilla.service.ts)
  — **1,290 líneas**: pagar un documento de Kepler en un solo acto, con orden, con firma de
  Tesorería cuando falta autorización, y sin que el importe viaje desde la pantalla.
- [`reposicion-en-ventanilla.ts`](../../../libs/finance/src/lib/cashbook/reposicion-en-ventanilla.ts)
  · [`plan-de-pago.ts`](../../../libs/finance/src/lib/cashbook/plan-de-pago.ts) ·
  [`hoja-gastos.engine.ts`](../../../libs/finance/src/lib/caja/hoja-gastos.engine.ts) — la hoja de
  reposición y el veredicto de cada pago.
- [`caja-arqueo.engine.ts`](../../../libs/finance/src/lib/caja/caja-arqueo.engine.ts) — el arqueo
  completo pieza por pieza, con la regla de que **un rubro vacío es «no se contó», no cero**.
- `GET /store/arqueo/cajas` — el arqueo **por sucursal, caja y turno**, y **ciego**.
- `CONCEPTOS_RETIRO` ya incluye `gasto_sucursal` → **«Gasto de la sucursal (caja chica)»**.
- [`carril-caos.ts`](../../../libs/finance/src/lib/cashbook/carril-caos.ts) — si la máquina numera
  un movimiento y falta un número, **el libro se detiene** en vez de seguir con un hueco.

⭐⭐ **La conclusión que ordena este plan: no hay que construir el módulo. Hay que ENCENDERLO, UNIR
sus dos mitades y CERRAR sus controles.** El riesgo número uno de esta fase no es equivocarse: es
escribir el archivo 72 haciendo lo que ya hace uno de los 71.

### 1.2 Y lo que está construido y apagado

Medido hoy contra `pg-prod`, sólo lectura:

| Pieza | Filas | Qué significa |
|---|---:|---|
| `entries` · `entry_lines` | **960** · **1,926** | el motor funciona |
| **`cashbook.verify_chain()`** | **0 problemas** | ⭐ la cadena de hashes está **íntegra** en los 960 asientos… **y es la primera vez que alguien la corre**: ningún código de producción la llama |
| `withdrawal_orders` | **0** | el código de orden existe; **ninguna orden se ha emitido** |
| `authorization_rules` | **0** | no hay regla escrita |
| `drawer_limits` | **0** | ninguna caja declara cuánto debe tener |
| `counts` | **0** | el libro **nunca** se contrastó contra el billete |
| `machine_users` | **0** | ningún movimiento de bóveda tiene autor |
| `business_days` | **1** | la jornada del **27-oct** lleva **40 días abierta** |

⛔ **Cinco tablas en cero son cinco controles que no pueden fallar porque nunca arrancaron.** Ése es
el patrón que este plan ataca, y la razón de que cada entregable cargue su prueba negativa.

### 1.3 Los dos mundos, y la frontera que nadie cruza

```
  MUNDO SUCURSAL  (SM.*)                     MUNDO OFICINAS  (LE.*)
  ──────────────────────────                 ──────────────────────────
  turnos de Kepler                           cashbook: 960 asientos
  sangrías / retiros de caja                 CAOS: la bóveda
  arqueo por caja y turno, ciego             Ventanilla: orden + firma
  CONCEPTOS_RETIRO                           hoja de reposición
   └─ gasto_sucursal  «caja chica»  ────┐    caja-reposicion.engine.ts
                                        │
                      ⛔ AQUÍ NO HAY NADA ──→  no existe la cuenta
                                               CAJA:<sucursal>
```

**El gasto de caja chica nace en el mundo de la izquierda y se repone en el de la derecha, y no hay
una cuenta que los una.** Por eso la reposición es de zona y no de caja, por eso nadie puede decir
cuánto efectivo tiene una sucursal, y por eso $16 M salieron en 65 días sin que se pueda nombrar la
caja que los puso.

⛔ **Medido hoy, y es la cifra que más duele:** `finance.cash_arqueos` tiene **25 arqueos** desde el
6-nov… **todos de la `00`**, la caja de oficinas. **Las nueve sucursales: cero.** Nadie ha contado
nunca su efectivo por este sistema.

---

## 2. La arquitectura objetivo, en un dibujo

```
                 ┌───────────────────────────────────────────────┐
                 │  BÓVEDA (CAOS)   cuenta BOVEDA_CAOS           │
                 │  guarda el billete · no decide nada           │
                 └───────────────┬───────────────────────────────┘
       dispensar │ ← la máquina PIDE PERMISO (E5)   ↑ depositar
                 ▼
                 ┌───────────────────────────────────────────────┐
                 │  TESORERÍA       cuenta CAJA_MXN / USD / DOC  │
                 │  Caja General, oficinas · de aquí sale todo   │
                 └───────────────┬───────────────────────────────┘
      reposición │ ← ESPEJO del gasto comprobado (E4)  ↑ rendición
                 ▼
   ┌─────────┬─────────┬─────────┬─────────────────────────────────┐
   │ CAJA:01 │ CAJA:02 │   …     │  CAJA:08   ← fondo fijo  (E2)   │
   │   aquí ocurre el gasto, y aquí se cuenta el billete  (E3, E6) │
   └─────────────────────────────────────────────────────────────────┘
```

Tres niveles, una sola tabla de cuentas, **un solo libro**. Lo que cambia de nivel es un asiento con
dos piernas; nunca un campo que alguien actualiza.

---

## 3. Los entregables

### ⭐ E1 · La jornada vuelve a latir

> Sin esto no corre nada más: la Ventanilla ya se niega a trabajar sin apertura, y por eso lleva
> 40 días sin emitir una orden.
>
> ── **Medido de punta a punta el 2026-12-06, y casi nada de E1 es código** ──
>
> | | |
> |---|---|
> | Jornada abierta | **1, la del 27-oct — 40 días** |
> | Asientos posteriores | **0.** Los 960 asientos del libro son **todos** del 27-oct. Cerrar esa jornada y abrir hoy **basta**: no hay 40 jornadas que abrir |
> | ¿`close_day` funciona? | **Sí, desde hoy.** Ejercido revertido: cierra, sella `closing_seq 960` y su hash, y `vigilar()` corre al cerrar sin abrir nada nuevo. Lo que lo reventaba era el **sexto defecto de E7** |
> | ¿Hay quién firme? | **Sí, 3 personas** con `finanzas.caja_firma`: Tesorería (principal) y dos de Dirección |
> | ¿El permiso está repartido? | **Sí**: 42 personas gestionan y autorizan, 45 ven. Regla 20 cumplida |
> | ¿La pantalla existe? | **Sí** — la Ventanilla tiene «Registrar el conteo» y el cierre |
> | ⛔ **Lo único que falta** | **un arqueo de cierre.** `cashbook.counts` tiene **0 filas en toda su historia** |
>
> ⭐ **Y ahí está la frontera que §1.3 llama «los dos mundos»**: los arqueos **sí ocurren** —61 en
> los últimos 30 días en `analytics.caja_arqueos`— pero **todos del almacén `20`** (oficinas),
> **ninguno de las sucursales**, y el último es del **19-nov: hace 17 días**.
>
> ⛔⛔ **El control que debía gritar esto no podía, y es un defecto de diseño que conviene no
> repetir.** `cashbook.vigilar()` —los cinco detectores de E7— se llama desde **un solo lugar en
> toda la base**: `cashbook.close_day`. O sea que la vigilancia del libro corre **cuando la jornada
> cierra**. Un detector de «la jornada no cierra» metido ahí adentro sería **ciego por
> construcción**: sólo hablaría en el instante en que el problema deja de existir. Por eso
> `check:jornada` vive **afuera** y no es un detector más.
>
> ✅ **`check:jornada` escrita y medida (2026-12-06).** `scripts/check-jornada.js`: el veredicto es
> una **función pura**, así que su prueba negativa **no necesita base** y pasa **10 de 10** —
> incluido el borde exacto de las 36 h y el caso que importa: **una tabla vacía no es verde, es
> `NO MEDIDO`**. Contra prod, en sólo lectura: **966.5 h, 40 días, ROJO**. ⛔ No entra al push
> (necesita base); al CI entra su `:self`.
>
> ⭐ **El arreglo de fondo no es esta compuerta, es `LE.S.8` del plan v3** («el día se cierra por
> evento: el primer hecho de un día nuevo cierra el anterior, ningún cron»). Mientras el cierre
> dependa de que alguien se acuerde, los 40 días vuelven. ⛔ **Pero `LE.S.8` necesita una firma
> antes del código**: un cierre por evento **no tiene dos personas**, y hoy `close_day` exige
> `p_user` y `p_auth` distintos y con puesto que firma caja. Decidir si un día puede cerrarse sin
> firma humana —y con qué veredicto nace— es de Edgar, no del código.

| | |
|---|---|
| **Entrega** | *«el libro abre y cierra todos los días, y una jornada que se queda abierta se grita»* |
| **Toca** | `libs/finance/src/lib/caja/caja-jornadas.query.ts` · `cash-opening.engine.ts` · `libs/finance/src/lib/cashbook/cashbook.service.ts` |
| **Migración** | ninguna — `business_days` ya tiene `state`, `closed_by`, `closing_seq`, `closing_hash` |
| **Reglas** | cerrar exige que el Suspenso del día esté en 0 o explicado · el cierre sella `closing_seq` y `closing_hash`: lo cerrado no se reescribe · abrir sin cerrar el anterior **no se puede** |
| **Pruebas** | contra base real: abrir, asentar, cerrar, intentar asentar con fecha cerrada → rechazo con su frase |
| **Prueba negativa** | dejar una jornada abierta 48 h en el entorno de pruebas y **ver la compuerta en rojo** |
| **Compuerta** | `check:jornada` — una jornada abierta más de 36 h es rojo, con su `:self` |
| **Criterio** | jornadas abiertas de más: **hoy 1 (40 días)** → 0 |

---

### ⭐⭐ E2 · Las nueve cajas existen y tienen fondo

| | |
|---|---|
| **Entrega** | *«cada sucursal tiene su caja en el libro, con un fondo declarado y su saldo»* |
| **Toca** | migración nueva · `libs/finance/src/lib/cashbook/identidad.ts` (los códigos de cuenta) · `cashbook.service.ts` |

**Migración — y acá hay un hallazgo que obliga a tocar DDL.** `cashbook.drawer_limits` hoy es
`(id, tenant_id, amount_minor, set_by, set_by_puesto, …)`: **no tiene `account_id`**. Guarda **un
límite global**, no nueve fondos. Para el fondo fijo por sucursal hace falta la columna, y entra
**expand/contract** para no romper al único consumidor:

```sql
-- 1) expand: la columna llega NULLABLE. El límite global de hoy es el de account_id IS NULL.
ALTER TABLE cashbook.drawer_limits
  ADD COLUMN IF NOT EXISTS account_id uuid REFERENCES cashbook.accounts(id),
  ADD COLUMN IF NOT EXISTS valid_from date NOT NULL DEFAULT current_date;

-- 2) un fondo vigente por caja, y uno solo
CREATE UNIQUE INDEX IF NOT EXISTS ux_drawer_limit_vigente
  ON cashbook.drawer_limits (tenant_id, coalesce(account_id, '00000000-0000-0000-0000-000000000000'::uuid), valid_from);

-- 3) las nueve cuentas, por la misma puerta que ya usan las rutas por rendir
INSERT INTO cashbook.accounts (tenant_id, code, name, class, holder_kind, holder_ref, witness, currency)
SELECT :tenant, 'CAJA:' || s.codigo, 'Caja · ' || s.nombre, 'fisica', 'sucursal', s.codigo, 'arqueo ciego', 'MXN'
  FROM (VALUES …las 9…) AS s(codigo, nombre)
ON CONFLICT (tenant_id, code) DO NOTHING;
```

| | |
|---|---|
| **Reglas** | el fondo es **una fila con vigencia**, no una constante: cambiarlo no exige desplegar y deja quién y cuándo · una caja viva **sin fondo vigente** es un defecto, no un cero |
| **Pruebas** | la migración corre dos veces seguidas sin cambiar nada (idempotente) · el límite global anterior sigue leyéndose igual |
| **Prueba negativa** | crear una caja sin fondo y **ver la compuerta en rojo** |
| **Compuerta** | `check:cajas-con-fondo` + `:self` |
| **Criterio** | ⚠️ **corregido al medirlo: 0 de 9 → 9 de 9.** El catálogo del ERP (`analytics.v_erp_branch_catalog`) trae **9** filas consistentes: la `00` Cedis Oficinas y las ocho sucursales `01`–`08`. El plan decía «1 de 10» |

⭐ **Nueve filas, cero módulos.** Esto es lo que vale de haber construido las custodias genéricas:
`holder_kind` / `holder_ref` ya sostienen `POR_RENDIR:RUTA:27`. La décima sucursal será otra fila.

> ✅ **EN PROD, 2026-12-06 — lote 1365** (`20261206201714_le_e2_una_caja_por_sucursal`).
> `CAJA:00` … `CAJA:08`: **0 → 9**, cuentas totales 26 → 35, y `drawer_limits` ganó `account_id`
> y `valid_from`. **M1 cumplida: 9 de 9.**
>
> ⭐ **Sanidad verificada DESPUÉS de aplicar**, no antes: la cadena sigue íntegra (**0 problemas
> en 960 asientos**), los cinco detectores de E7 conservan sus universos (960 · 0 · 0 · 3 · 2) y
> **no abrieron ni un hallazgo nuevo** —nueve cuentas físicas nuevas en cero podían haber
> disparado un falso positivo y no lo hicieron—, las nueve quedan en saldo 0 con las viejas
> intactas, y `CAJA_MXN` sigue siendo **única**, así que el arqueo de cierre no se confunde.
>
> ⛔ **El SQL de arriba NO corre, y conviene que quede escrito por qué.** Usa
> `holder_kind = 'sucursal'`, y el vocabulario real de `accounts_holder_kind_check` es
> `ninguno | empleado | ruta | concepto`. **Es el mismo defecto que el sexto de E7**: un CHECK
> cerrado que el plan no ejerció. La migración lo ensancha **con su porqué**: una caja de sucursal
> tiene un titular real, y meterla en `concepto` sería mentir sobre qué es — el ruteo de un
> hallazgo necesita saber **de quién es la caja** para encontrarle dueño.
>
> ⭐ **Las cajas se DERIVAN del catálogo, no se listan.** Una lista escrita a mano se desactualiza
> en silencio el día que abre la décima sucursal; una derivación no. Es la regla principal del
> proyecto aplicada a una siembra — y fue lo que corrigió la cifra de 10 a 9.
>
> ⚠️ **Ninguna nace con fondo**, a propósito. Cuánto efectivo hay hoy en cada sucursal **nadie lo
> sabe** (§6), y escribir un monto supuesto sería exactamente el defecto que E7 acaba de arreglar.
> Nacen **sin fondo vigente**, que es un estado que `check:cajas-con-fondo` ve y nombra: un hueco
> declarado, no un cero dibujado.
>
> ✅ **Ejercida contra pg-prod en `BEGIN … ROLLBACK`**: 0 → **9 cajas**, cubre el universo del
> catálogo (**9 de 9**), la segunda corrida da `INSERT 0 0` (idempotente) y el límite global de hoy
> se sigue leyendo igual. El `down()` **se niega** si alguna caja ya tiene asientos.

---

### ⭐⭐ E3 · El gasto de la sucursal entra a su caja — el puente entre los dos mundos

> Es **el entregable central**. Sin él, E4, E6, E8 y E9 no tienen de dónde leer.

| | |
|---|---|
| **Entrega** | *«cuando una sucursal gasta efectivo, el libro lo sabe el mismo día y contra su caja»* |
| **Toca** | `libs/finance/src/lib/caja/caja-arqueo.engine.ts` (ahí vive `gasto_sucursal`) · `libs/finance/src/lib/cashbook/reglas.ts` · **nuevo** `libs/finance/src/lib/cashbook/gasto-de-sucursal.ts` (puro) · `cashbook.service.ts` |
| **Migración** | ninguna: `entries.event_kind` + `event_ref` + `meta` ya lo sostienen |

> ⛔⛔ **`[LE.E3] MEDIDO` el 2026-12-06, y la fuente de este entregable estaba equivocada.**
> El plan decía que el gasto nace de un **retiro de arqueo con concepto `gasto_sucursal`**. Medido
> contra pg-prod, ese concepto se usó **4 veces en toda la historia, $25,755.00 con impuestos**, en
> dos sucursales. Es el **0.16 %** del dinero que este entregable promete.
>
> ⭐ **El dinero sale por otro lado, y ya tiene testigo**: las salidas de la clave de banco `0011`
> de cada sucursal —el mismo predicado que ya corre en `consultasReposicion.docs()`—. Remedido hoy:
> **1,629 salidas, $16,164,495.38 con impuestos**, 1-oct a 6-dic, **las 9 sucursales y ninguna sin
> caja**. Y su llave sirve: **1,629 `origen_ref` distintos para 1,629 filas**, cero choques. Por eso
> E4 puede ser su espejo: las dos nombran el mismo hecho con el mismo `origen_ref`.
>
> ⚠️ **M2 se movió**: $16,049,631.54 (4-dic) → **$16,164,495.38** (6-dic), 1,612 → 1,629 salidas.
>
> ⛔ **Y dos cosas que la base dijo y el plan no sabía:**
>
> 1. **Las nueve cajas de `[LE.E2]` nacieron con `tracks_pieces = true` y así no pueden recibir
>    este gasto.** El armador exige piezas en toda pierna de una cuenta que las lleva, y el gasto de
>    Kepler **no trae denominaciones** (ningún ERP las trae). Corregido en `20261206233950` — y la
>    corrección **no es un `UPDATE`**: ensayado contra prod, `trg_cashbook_cuenta_estable` lo
>    rechazó con *«una cuenta no cambia de identidad ni se reabre: se cierra y se abre otra»*.
>    Tampoco se puede borrar una cuenta virgen, ni como `postgres`. Así que se cierran las nueve y
>    se abren nueve `CAJA_CHICA:0X`; `CAJA:0X` queda quemado porque el único de (tenant, code) **no
>    es parcial**. ⚠️ De paso: el `down()` de `[LE.E2]` **no puede correr** — hace `DELETE` y el
>    disparador lo rechaza.
> 2. ⛔⛔ **Una caja sin fondo no puede gastar.** `cashbook_saldo_no_negativo` + `allows_negative =
>    false` (que para una cuenta física es obligatorio, `cashbook_cuenta_fisica_no_negativa`) ⇒ el
>    **primer** asiento de gasto aborta mientras el saldo sea 0. **E3 no asienta un solo peso hasta
>    que Tesorería entregue el fondo**, y el fondo es una decisión de Edgar más un acto, no un
>    número que el libro pueda inventarse. *(Ver D-E3 en §9.)*
>
> ⛔ **14 salidas con fecha FUTURA** (6-dic): 8 el 7-dic en las sucursales 07 y 08, 6 el 10-dic en la
> 00, **$89,341.46 con impuestos**. Misma familia que los 3 cobros con fecha futura que tumban el
> carril de ingreso. La regla **no las asienta**: salen sin regla, con su motivo escrito.
>
> ✅ **Lo construido y probado hoy (C1, puro):**
> `libs/finance/src/lib/cashbook/gasto-de-sucursal.ts` + `CUENTA.cajaSucursal` en el contrato +
> `armar()` exportado (un solo armador, ADR-056) + la migración `20261206233950`.
> **21 pruebas verdes**, la suite entera de `cashbook` en **129 verdes**, y **prueba negativa
> corrida: 7 de 7 mutantes muertos** (la fecha futura, la unidad, el sin-centro, el silencio como
> comprobante, lo extemporáneo, las piezas y la llave). Migración ensayada contra prod en
> `BEGIN … ROLLBACK`: 9 cerradas, 9 abiertas, 0 con piezas, 0 sin renglón de saldo, `CAJA_MXN`
> intacta. ⬜ **NO MEDIDO:** el asiento contra la base — no puede correr hasta que haya fondo.
>
> ✅ **La migración está EN PROD, lote 1367** (2026-12-06). Las nueve `CAJA:0X` quedaron **cerradas**
> y nacieron `CAJA_CHICA:00`…`CAJA_CHICA:08`, ninguna con piezas, ninguna sin renglón de saldo,
> `CAJA_MXN` intacta. Libro verificado después: **0 problemas en 960 asientos**, los cinco
> detectores con sus universos (960 · 0 · 0 · 3 · 2) y **cero hallazgos nuevos**.
>
> ⛔ **El primer intento de aplicarla FALLÓ, y vale la pena que quede escrito.** El aplicador abortó
> con *«permission denied for view v_erp_branch_catalog»* porque la siembra estaba dentro de
> `cashbook_owner`. Medido con `has_table_privilege`, que es lo que contesta esta pregunta:
> **`app_runtime` lee el catálogo pero no puede escribir la cuenta; `cashbook_owner` escribe la
> cuenta pero no puede leer el catálogo.** Ninguna consulta puede pedir los dos permisos a la vez,
> así que el catálogo se lee **antes** de cambiar de rol y las filas viajan como parámetros.
> La transacción del aplicador dejó producción **intacta** y nada entró al ledger.
>
> ✅ **El centro SÍ se resuelve, y ahora está medido (2026-12-07).** Era lo único de la regla que
> quedaba en manos de quien la llama, sin cifra. El catálogo es `kepler_ods.kdxv`, **con el código
> en `c2` y el nombre en `c3`** —no al revés: el primer intento unió por `c1` y dio **0 de 1,637**,
> que es el aviso de que el nombre de una columna no es su significado—. Resolviendo contra el
> `kdxv` **de su propia sucursal**:
>
> | Caso | Salidas | Monto con impuestos |
> |---|---:|---:|
> | nombre útil → `EGRESO:<nombre>` (**26 cuentas distintas**) | **1,590** | **$15,539,728.98** |
> | sin centro → Suspenso | 30 | $523,850.21 |
> | nombre que es un punto → Suspenso | 15 | $152,678.64 |
> | centro que su catálogo no conoce → Suspenso | 2 | $31,536.01 |
>
> **96.1 % del dinero cae en una cuenta con nombre**, y el 3.9 % restante va a Suspenso **con su
> causa separada**, no revuelto. Las 26 cuentas son un catálogo manejable, no una explosión.
>
> ⛔ **Y queda probado por qué el código NO sirve como llave global: 8 de 32 códigos significan
> cosas distintas según la sucursal**, y no por ortografía — `003` es *COMISIONES VENTAS* en una y
> *COMPRAS MORELIA* en otra; `011` tiene **seis** significados. Usar el código mezclaría comisiones
> con compra de mercancía. La regla exige **al menos una letra** en el nombre: un `EGRESO:.` no
> significa nada y además juntaría conceptos de varias sucursales en un renglón.

**Las reglas, una por línea:**

1. ⭐ **Corregida al medirla:** una **salida de la clave `0011`** de la sucursal asienta
   `EGRESO:<centro> ← CAJA_CHICA:<sucursal>`. Si la salida **no trae centro** (30 de 1,629,
   $523,850.21) la contraparte va a **Suspenso** —la regla 1 del libro, B46—, nunca a un bucket
   inventado. ⛔ El centro llega **resuelto a nombre**, no como código: los códigos **chocan entre
   sucursales** (el `007` de la 01 no es el de la 08) y derivarlos a una cuenta global mezclaría
   negocios distintos.
2. **Idempotencia por `event_ref`**: el mismo retiro no se asienta dos veces aunque el carril repita.
   El `UNIQUE (tenant_id, event_kind, event_ref)` es la red, no un `if` en el servicio.
3. El gasto **sin comprobante** entra igual —ocultarlo sería peor— pero nace **marcado**, y lo
   marcado no se repone (E4).
4. El gasto se captura **donde ocurre y el día que ocurre**: dos datos, cuánto y de qué. La sucursal
   y la cuenta salen del usuario, no de un selector.
5. ⛔ **Nada se asienta con fecha de jornada cerrada.** Si llega tarde, entra a la jornada viva con
   `value_at` real y `meta.extemporaneo` — y eso **es un hallazgo**, no una corrección silenciosa.

| | |
|---|---|
| **Pruebas** | ⛔ **contra base real, con el payload exacto de la pantalla** (regla 13). Un endpoint que escribe no está probado hasta eso |
| **Prueba negativa** | mandar el mismo retiro dos veces y verificar que hay **un** asiento · mandar uno con fecha cerrada y ver el rechazo con su frase |
| **Compuerta** | `check:gasto-sin-caja` ✅ **entregada el 2026-12-07** — rojo cuando una caja **con fondo** tiene gasto sin asentar; **NO MEDIDA** mientras ninguna lo tenga (ver abajo) |
| **Criterio** | gastos de sucursal asentados contra su caja: **hoy 0** → 100 % de los nuevos |

> ⛔ **La compuerta se entregó corrigiendo su propia definición, y vale la pena decir por qué.** El
> plan decía «un gasto de sucursal que no cayó en su cuenta es rojo». Escrito así, **hoy se pondría
> roja 887 veces por algo que ningún dev puede arreglar**: una caja en cero no puede gastar, así que
> el gasto sin asentar no es una falla del carril sino la consecuencia de que el fondo no existe —y
> el fondo espera a **D-E3**, que es de Edgar—. Una compuerta que pide lo imposible enseña a
> ignorarla, que es exactamente cómo mueren. Así que distingue tres estados en vez de dos:
>
> | Estado de la caja | Veredicto |
> |---|---|
> | con fondo, y le falta asentar gasto | **rojo**, con su caja y su monto con impuestos |
> | con fondo, y todo asentado | verde — y **declara** cuántas cajas no pudo revisar |
> | **sin fondo** (todas, hoy) | **NO MEDIDA**, con el universo escrito. Nunca verde (regla 11) |
> | sin cajas visibles, o sin jornada | **NO MEDIDA**: `cashbook.accounts` lleva FORCE RLS y «no hay» se lee igual que «no veo» |
>
> **Medido contra prod el 2026-12-07** (sólo lectura): las 9 cajas en cero, y **887 salidas de
> Kepler sin asentar por $10,613,931.73 con impuestos** desde el 2026-10-27. El piso **no está
> escrito a mano**: es `min(business_date)` de `cashbook.business_days` —la única jornada que
> existe—, porque antes de que el libro abriera nadie prometió asentar nada, y un piso elegido a
> mano deja el universo del tamaño que uno quiera. Prueba negativa: **16 casos y 7 de 7 mutantes
> muertos**; uno de ellos **sobrevivió a la primera** porque la prueba comparaba por subcadena y
> «502 salida(s)» contiene «2 salida(s)» — un control por subcadena sobre un número no mide.

---

### ⭐ E4 · La reposición es el espejo del gasto, no un monto que alguien teclea

| | |
|---|---|
| **Entrega** | *«la reposición no se captura: es lo que la caja comprobó y aún no recupera»* |
| **Toca** | `libs/finance/src/lib/caja/caja-reposicion.{engine,query,service,controller}.ts` · `hoja-gastos.engine.ts` · `libs/finance/src/lib/cashbook/reposicion-en-ventanilla.ts` · `libs/contracts/src/finance/hoja-gastos.contract.ts` |

**Migración: ninguna.** `por_reponer` es **una vista**, no una tabla:

```
   por_reponer(caja) = Σ gastos comprobados  −  Σ reposiciones aplicadas
```

Las dos sumas ya son asientos. ⛔ **Deliberadamente no se materializa**: cada saldo que se
materializa nace con un trabajo que lo mantenga, y ese trabajo es el que falla en silencio — que es
exactamente lo que dejó `analytics.customer_receivables` vacía en prod.

**Dos cambios de comportamiento, los dos medidos el 2026-12-04:**

1. **La hoja pasa de zona a caja.** Hoy `ZONAS_HOJA_GASTOS` declara **dos** zonas y **10 de 39
   hojas mezclan dos sucursales**: por eso ninguna contesta *«¿de qué caja es este peso?»*.
2. **La `00` se ve aunque no se reponga.** `caja-reposicion.engine.ts:50` la excluye con
   `SUCURSALES_SIN_REPOSICION`. La razón era buena —a la `00` no se le repone— pero *«no se le
   repone»* se confundió con *«no se ve»*, y así **$8,791,585.04, el 54.8 % del efectivo que sale**,
   quedó sin pantalla. Se separan: **excluida de reponer, incluida en ver**.

| | |
|---|---|
| **Reglas** | un pago que ya va en una orden vigente **no vuelve a entrar** (ya implementado) · lo anterior a la apertura del libro no entra · un gasto marcado sin comprobante **no se repone** y se ve por qué |
| **Prueba negativa** | pedir la reposición de un gasto ya repuesto → rechazo · forzar un monto distinto a la suma → **no hay dónde capturarlo** |
| **Compuerta** | `check:reposicion-por-caja` ✅ **entregada el 2026-12-07** — rojo cuando una hoja **nacida desde que la sucursal tiene caja** no cae en UNA sola caja viva |
| **Criterio** | **M2: hoy 0 % de $16,049,631.54 (medido 4-dic)** → la meta la fija Edgar |

> ⭐ **Lo que la compuerta le puso número al punto 1, el 2026-12-07.** El plan decía «10 de 39 hojas
> mezclan dos sucursales»; remedido hoy son **10 de 40, y son $1,024,189.14 con impuestos — el 65 %
> de todo el dinero que pasó por una hoja** ($1,581,415.90 en 265 renglones vigentes). La causa no es
> captura: es la **grana**. `canindo` es la sucursal `06` y nunca mezcla; `morelia` **son dos**, la
> `07` y la `08`. Y las otras **seis sucursales nunca usaron una hoja**.
>
> ⛔ **Esas 40 hojas NO ponen la compuerta en rojo, a propósito.** Están pagadas y cerradas, y las 40
> nacieron **antes** de que existiera una caja contra la cual reponerse. Un rojo por lo que ya
> ocurrió es el que enseña a usar `--no-verify`. El piso **no se escribe a mano**: es
> `min(created_at)` de las cajas de sucursal vivas —hoy el **2026-12-06**—, y el histórico se
> **declara en cada corrida**, verde o roja, en vez de esconderse.
>
> | Qué encuentra | Veredicto |
> |---|---|
> | hoja desde el piso que **mezcla sucursales** | **rojo**, con su folio y su monto con impuestos |
> | hoja desde el piso cuya sucursal **no tiene caja viva** | **rojo**: tampoco se puede reponer |
> | hoja desde el piso **sin ni un renglón vigente con sucursal** | **rojo** |
> | todas en una sola caja | verde — y el histórico sigue declarado |
> | **ninguna hoja desde el piso** (hoy) | **NO MEDIDA**: no es que estén bien, es que no hubo |
> | ninguna caja visible | **NO MEDIDA**: FORCE RLS, «no hay» se lee igual que «no veo» |
>
> Prueba negativa: **15 casos y 7 de 7 mutantes muertos**.

---

### ⭐⭐ E5 · CAOS pide permiso **antes** de entregar el billete

> El giro de este entregable: **el código de orden ya existe**. Hoy clasifica el retiro *después*
> de que el billete salió. Lo que cambia es que la máquina deja de pedir perdón y empieza a pedir
> permiso.

**Dos mitades, y la primera no es código.**

**a) La configuración del equipo** (decisión D3 del plan v4, de Edgar + Sistemas):

1. Quitarle a GERENTE la **configuración del equipo** y la **gestión de usuarios**. Hoy las 3
   personas que retiran pueden cambiar su propio tope. ⛔ Mientras esto siga, lo demás es decorativo.
2. Poner usuarios en **SUPERVISOR**, que ya tiene $2,000 al día y $500 por operación configurados
   **y está vacío**.
3. Bajar el tope de GERENTE y **prender «pedir autorización al exceder»** — con tope bajo, **todo**
   retiro cae a la bandeja.
4. **Rotar la clave de fábrica** (D4), actualizando **los dos** secretos (`ingest-env` y
   `feeds-env`) en la misma ventana.

**b) El carril que aprueba:**

| | |
|---|---|
| **Toca** | `database/importers/caos/caos-adapter.js` (añadir los dos métodos) · **nuevo** `libs/finance/src/lib/cashbook/autorizacion-caos.ts` (puro: la decisión) · `cashbook-caos.carril.ts` · reusa `codigo-orden.ts` |
| **Migración** | `authorization_rules` ya es `(event_kind, threshold_minor)`; alcanza |

**La decisión, en una función pura que no habla con nadie:**

```
aprobar(solicitud, estado) →
    si no hay jornada abierta                  → RECHAZA («el libro está cerrado»)
    si el código no verifica                   → RECHAZA («código inválido»)
    si no hay orden vigente con ese código     → RECHAZA («sin orden»)
    si monto > orden.amount_minor − used_minor → RECHAZA («excede la orden»)
    si quien pide no es quien la tiene         → RECHAZA («no es tuya»)
    en otro caso                               → APRUEBA, y consume used_minor
```

⭐ Que sea **pura** es lo que permite probar las seis ramas sin una caja fuerte enfrente.

| | |
|---|---|
| **Reglas** | ⛔ **fail closed**: si la Suite no contesta, la reserva **caduca sola a los 15 min y no se entrega** · el camino de excepción —aprobar a mano en la consola— **nace como hallazgo abierto**, nunca como silencio · toda decisión se asienta: quién, cuándo, contra qué orden |
| **Pruebas** | las 6 ramas en spec puro · el carril contra base real · ⛔ **ejercido una vez contra una solicitud viva** antes de declararlo |
| **Prueba negativa** | ⛔⛔ **obligatoria y presencial: pedir un retiro sin orden vigente y VER que el equipo no entrega el billete.** Hasta que eso se vea con los ojos, el control es una intención |
| **Compuerta** | `check:caos-sin-orden` ✅ **entregada el 2026-12-07** — y no con dos estados sino con **tres**, por lo mismo que E3: hoy **no puede** ser verde ni roja. ⭐ **El piso es DERIVADO, no escrito**: la primera orden que se emitió. Antes de ella nadie pudo pedir una, y reclamarla hacia atrás es reclamar lo imposible. ⛔⛔ **Medido contra prod el 2026-12-07, con control de RLS** (el mismo conteo con y sin `app.tenant_id`, así que el cero es un cero y no una ceguera): **199 retiros de CAOS por $6,465,570.00 en efectivo** —todos del 2026-10-27, asentados por el carril `libro-caos` leyendo la máquina, no por una persona en una ventanilla— contra **0 órdenes emitidas, 0 arqueos (`cashbook.counts`), 0 topes de cajón (`cashbook.drawer_limits`) y 199 de 199 sin `authorized_by`**. La compuerta dice **NO MEDIDA** y nombra el monto: *«No es que estén bien: es que no hay con qué decirlo.»* · 16 casos, **8 de 8 mutantes muertos**. ⚠️ **NO MEDIDO y declarado**: el cruce que decide si un retiro está ordenado vive en el SQL (`state IN ('vigente','usada')`) y el `:self` lo recibe ya resuelto — se ejercerá el día que exista una orden contra la cual hacerlo, porque una prueba contra una tabla vacía no prueba nada |
| **Criterio** | **M3: hoy 0 de 565 ($24,629,830.00)** → 100 % de lo que el equipo trata como retiro |

⚠️ **Alcance honesto, medido:** esto cubre **$24.6 M** y **deja fuera $2,978,250.00** de «Vaciar
Stocks», que **no tiene campo de límite** en la configuración del equipo y por lo tanto no puede
disparar la autorización. Esa puerta se cubre en E8, por el otro lado.

---

### E6 · El arqueo llega a las nueve cajas

| | |
|---|---|
| **Entrega** | *«el billete de cada caja se cuenta, a ciegas, y la diferencia tiene dueño el mismo día»* |
| **Toca** | `libs/finance/src/lib/caja/caja-arqueo.{engine,service,controller}.ts` · `libs/contracts/src/finance/arqueo-caja.contract.ts` · `cashbook.service.ts` |
| **Migración** | ninguna: `counts` ya trae `blind`, `upto_seq`, `expected_minor`, `witness_by` |

⭐ **`counts.upto_seq` es la pieza fina que ya está construida y conviene no perder:** el arqueo se
compara contra el libro **en una posición exacta**, no «contra el saldo de ahora». Sin eso, un
asiento que entra mientras se cuenta convierte un arqueo bueno en una diferencia falsa.

| | |
|---|---|
| **Reglas** | ⛔ **ciego**: la pantalla no muestra el esperado antes de capturar · **un rubro vacío es «no se contó», no cero** (ya implementado) · la diferencia **no se ajusta**: nace como hallazgo con dueño y se cierra con un asiento (`findings.closing_entry_id`) · con fondo fijo, el esperado es `F − por_reponer`, que el sistema ya predijo |
| **Cadencia** | la fija Edgar (D5). Recomendado: **semanal por sucursal** y **al cambio de responsable**, siempre |
| **Prueba negativa** | capturar un conteo distinto al esperado y verificar que **nace el hallazgo**, no un ajuste |
| **Compuerta** | `check:arqueo-cadencia` — una caja sin arqueo dentro de su cadencia es rojo |
| **Criterio** | sucursales con arqueo en los últimos 7 días: **hoy 0 de 9** → 9 de 9 |

> ⛔⛔ **La PRIMERA cuenta de una caja la ABRE; no acusa a nadie.** Este entregable dice —con razón—
> que la diferencia *«nace como hallazgo con dueño»*. Pero el libro dice que `CAJA_CHICA:0X` tiene
> cero **porque nunca la miró**, no porque falte el dinero: juntar las dos cosas convertiría el
> efectivo que la tienda siempre tuvo en un sobrante a nombre de una persona. La apertura es un
> acto distinto y va **antes** del primer arqueo.
>
> ✅ **Construido y probado el 2026-12-07:** `aperturaDeCajaChica` en `reglas.ts` —`CAJA_CHICA:0X`
> contra Apertura, llave `apertura:<cuenta>:<fecha>` para que no se abra dos veces, el desglose
> contado guardado en `meta` (la cuenta no lleva piezas a propósito) y su ausencia **declarada**
> como `NO MEDIDO`—. Contar **cero** es un resultado legítimo y **no produce asiento**: el libro ya
> dice cero, y que se haya contado vive en el conteo. Es un evento de los que **siempre autoriza
> otra persona**, así que nadie abre su propia caja solo. **15 pruebas verdes y 8 de 8 mutantes
> muertos.** ⬜ **NO MEDIDO:** el camino real pasa por `create_request` + `authorize_request` y eso
> pide base real con el payload de la pantalla.
>
> ⭐ **Esto es, además, lo que destraba E3**: la apertura es la que pone el fondo, y el fondo es lo
> único que falta para que un gasto pueda asentarse. Ver **D-E3**.

---

### ⭐ E7 · Seguridad ante **desvíos** — cuando el peso se fue mal y hay rastro

> **🔨 EN CÓDIGO desde el 2026-12-06** (Edgar: *«empieza con E7, los cinco controles que ya existen»*).
> Escrito: la migración `20261206145407_le4_e7_vigilancia_con_destinatario`, la prueba contra
> base real `database/tests/test-newdb-cashbook-vigilancia.js` y la compuerta
> `npm run check:vigilancia` con su `:self`.
>
> ✅ **Verificado acá:** la compuerta corre en verde, y su prueba negativa la pone **roja de seis
> formas** (detector fuera del pase · sin caso en rojo · sin universo · saltándose la puerta única ·
> prueba sin control negativo · prueba borrada). El lint pasa limpio.
>
>
> ── **Revisión de la migración, 2026-12-06** (Edgar: *«revisa la migración antes»*) ──
>
> Se revisó antes de aplicarla, contra pg-prod en sólo lectura. Aparecieron **cinco defectos**, y
> la compuerta estaba **verde con los cinco adentro** — mide estructura, no semántica:
>
> | # | Defecto | Cómo se midió | Arreglo |
> |---|---|---|---|
> | **A** | ⛔ **Bloqueante.** `dueno_de` nacía bajo `SET LOCAL ROLE cashbook_owner` y lee `identity`. `cashbook_owner` **no tiene SELECT** sobre `identity.users` ni sobre `identity.position_responsibilities`. Como la cadena es `close_day → vigilar → abrir_hallazgo → dueno_de`, **la jornada no se habría podido cerrar** | `has_table_privilege` → **false** en las dos | nace con el rol de la migración, como `_firma_de_caja` y `_firma_del_puesto` (las dos únicas de `cashbook` que leen `identity`: **`owner = postgres`**), + precondición que para la migración si ese rol tampoco puede leerla |
> | **B** | La siembra del catálogo corría sin `app.tenant_id` contra una tabla con FORCE RLS | `current_tenant()` sin fijar → **NULL** | `set_config` por tenant, y **la siembra se cuenta**, no se declara |
> | **C** | La prueba del reverso **medía cero contra cero**: `post_entry(p)` llama `_post(p, NULL, NULL, NULL)` y `_post` toma la reversa del **argumento**, nunca del jsonb | leído de `pg_get_functiondef` en prod | la prueba arma la reversa por el camino real (`create_request` + `authorize_request`, autorizada por otro) y **verifica que quedó escrita antes de medir** |
> | **D** | Un hallazgo sin dueño se abría **callado** — justo la falla que E7 viene a arreglar | 25 de 25 hallazgos de hoy, `owner_user` nulo | sin renglón en el catálogo → falla; con ruteo que no resuelve a nadie → se abre **y lo dice** (`detail.sin_destinatario`) |
> | **E** | Los días del Suspenso se contaban desde el primer movimiento **de la historia**: una cuenta limpiada y vuelta a ensuciar publicaría una edad falsa | leído del SQL | se cuentan desde la última vez que el saldo pasó por cero |
>
> ⭐ La compuerta se extendió con la regla que habría cazado a **A**: ninguna función que lea
> `identity` puede nacer bajo el rol dueño del esquema. Su `--self-test` ahora se pone **rojo de
> siete formas**. Y la prueba ganó una sección 8: un detector sin renglón en el catálogo se rechaza.
>
> ⚠️ Lo de abajo **sigue vigente**: nada de esto se ejerció todavía contra Postgres.
> ✅ **MEDIDO Y VERDE, 2026-12-06** — corrida **47711653108**, job «Pruebas contra Postgres real»:
> la prueba corre contra un Postgres real con la migración aplicada desde cero y da
> **27 ✓ / 0 ✗ / 0 NO MEDIDO**, las ocho secciones. Cada uno de los cinco detectores se rompió a
> propósito y abrió su hallazgo **con dueño**; el control limpio da cero hallazgos con universo > 0.
>
> ⭐ **Y corre en producción.** La migración quedó aplicada (lote 1360 el `20261206145407`, lote
> 1362 el `20261206162741`). Ejercido contra prod dentro de una transacción revertida:
>
> | detector | universo | abriría | a quién |
> |---|---:|---:|---|
> | `cadena_rota` | 960 asientos | 0 | — la cadena está íntegra, y **miró** |
> | `sin_autorizacion` | 0 | 0 | no hay reglas escritas: dice «no miré nada», no «todo bien» |
> | `reverso_de_jornada_cerrada` | 0 | 0 | — |
> | `hueco_externo` | 3 | **3** | `mayra_gutierrez` |
> | `suspenso_con_saldo` | 2 | **1** | `mayra_gutierrez` |
>
> ✅ **Y existen de verdad desde hoy** (Edgar: *«córrelo en firme»*). No se esperó al cierre de
> jornada —la del 27-oct lleva 41 días abierta y ese cierre podía no llegar nunca—: `vigilar()`
> corrió con COMMIT contra prod. Los **cuatro hallazgos** quedaron abiertos, los cuatro con dueño
> (`mayra_gutierrez`), **cero sin destinatario**. Volver a correrlo abrió **0**: la idempotencia
> quedó probada en producción, no sólo en la prueba.
>
> ── **El séptimo defecto, 2026-12-06: el hallazgo publicaba un número que no era** ──
>
> Con los cuatro hallazgos ya vivos, se arbitraron sus cifras contra la fuente. Los tres de
> `hueco_externo` decían **$0.00**, y sus renglones encolados **sí traen el importe**:
> 6,993.13 + 20,410.74 + 33,925.23 = **$61,329.10 con impuestos** —el importe cobrado al cliente,
> como lo manda Kepler—. El detector pasaba `0` literal como monto. Eso es exactamente lo que la
> regla 11 prohíbe: *lo que no se pudo medir se DECLARA, nunca se dibuja como cero*. Acá sí se
> podía medir.
>
> La unidad **se arbitró, no se supuso**: contra un cobro de la misma fuente ya asentado
> (`kepler:01-002|U-A-5|0000057|0011`, `amount_minor` 1020900 = $10,209.00), el factor es **×100**.
>
> Arreglo: `20261206171143_le4_e7_el_hueco_dice_su_importe` (**lote 1363**, aplicada y verificada).
> Lo que no se puede leer se declara `medido:false` + `importe:"NO MEDIDO"` — porque
> `findings.amount_minor` es **NOT NULL** y `abrir_hallazgo` hace `coalesce(p,0)`, así que un
> importe ilegible **siempre** se guarda como 0 en la columna: el que manda es el detalle.
>
> ⭐ Y dos trampas que sólo aparecieron **midiendo antes de escribir**:
> `h.subject_ref::uuid` en el JOIN **revienta** —`subject_ref` guarda `SUSPENSO_MXN` para el
> detector de suspenso y cadena vacía para los 25 de `permiso`, y el planificador no garantiza
> filtrar por `source` antes del cast—; y un control que exija «ningún hallazgo en $0.00 con
> importe no nulo» **grita en falso** ante un payload no numérico. El control final usa la MISMA
> lectura que la corrección, con su `EXCEPTION`.
>
> ⛔ **Lo que esto costó, y queda como lección de la fase.** La primera versión llevaba **siete**
> defectos. Cinco los encontró una revisión del SQL antes de aplicarlo. El sexto —`cashbook.findings`
> cierra el vocabulario de `source` en seis valores y **ninguno** de los cinco detectores estaba—
> **no lo vio ni la revisión, ni la compuerta, ni el CI**: la revisión leyó el SQL sin ejercerlo, la
> compuerta es estática y no sabe de restricciones, y la prueba del CI moría antes de llegar ahí.
> Lo encontró **ejercer `vigilar()` contra la base real**. El séptimo tampoco: a ése no lo caza
> ninguna compuerta, porque el cero era **sintácticamente impecable**; lo cazó **arbitrar la cifra
> publicada contra su fuente**, que es lo que manda ADR-059 y lo que ninguna prueba hacía. Con `20261206145407` aplicada y sin el
> arreglo, `close_day` levantaba la excepción y **la jornada no se podía cerrar**; lo que salvó a
> producción es que llevaba 40 días abierta.
>
> ⛔⛔ **Y el agujero de proceso, que la regla 7 NO arregla:** `20261206145407` llegó a producción
> **sin que su prueba hubiera pasado nunca**. Se empujó a `main` y otra sesión la aplicó con
> `--pendientes` dos horas después; el CI que iba a medirla todavía no había terminado. Entre el
> push y el `--pendientes` no hay ninguna compuerta.
> ⚠️ **Lo que se declaraba el 2026-12-06 antes de medirlo, y quedó superado por lo de arriba:** la migración **no está aplicada en ninguna base**, y la prueba
> contra Postgres **NO SE HA CORRIDO**. No había forma segura de hacerlo desde esta máquina: el
> `.env` local apunta a **prod viva**, y los dos Postgres que escuchan en `127.0.0.1` no se
> pudieron identificar. Corre en el CI (`pruebas-db`), y hasta verla en verde **E7 no está entregado**.


Un desvío deja huella. Lo que falta no es detectarlo: es que **alguien reciba la detección**.

| # | Control | Estado hoy | Qué entrega E7 |
|---|---|---|---|
| **D-1** | **Cadena de hashes del libro.** Reescribir un asiento rompe el eslabón | ⭐ `cashbook.verify_chain()` **existe**, está **íntegra (0 problemas en 960)** y **nadie la llama** | correrla por jornada, **con destinatario**: su rojo abre hallazgo |
| **D-2** | **Maker-checker.** Quien crea no autoriza | ✅ ya es un `CHECK` de la tabla (`cashbook_autoriza_otro`) | la prueba negativa que nunca se corrió |
| **D-3** | **Reverso, nunca borrado.** `reverses_entry_id` con `UNIQUE` | ✅ construido | exponerlo: un asiento reversado se **ve** reversado |
| **D-4** | **Huecos en la numeración de la máquina.** Falta un `external_id` → el libro se detiene | ✅ `carril-caos.ts`, medido 0 huecos en 1,283 | **destinatario**: hoy el hueco va a una cola que nadie mira |
| **D-5** | **Suspenso con antigüedad.** Dinero que salió de la bóveda sin decir a dónde | 🟡 la cuenta existe; no hay alerta | Suspenso con **edad**: no el saldo, **los días** |
| **D-6** | **Techo por caja.** Con fondo fijo, una sucursal no puede perder más de `F` entre reposiciones | ⬜ no existe | E2 lo crea: **acota la pérdida máxima por adelantado** |
| **D-7** | **Retiro sin orden** | ⬜ | E5 |

⛔ **La lección que atraviesa la tabla:** de siete controles, **cinco ya están construidos** y su
problema es el mismo — *el rojo no tiene a quién avisarle*. Por eso E7 no escribe detectores nuevos:
**les pone destinatario**, por la bandeja única de hallazgos, con `owner_user` obligatorio.

| | |
|---|---|
| **Toca** | **nuevo** `libs/finance/src/lib/cashbook/vigilancia.ts` (puro: qué es un hallazgo) · `cashbook.service.ts` · `libs/finance/src/lib/caja/caja-corte-abierto-scanner.service.ts` (el patrón a seguir) |
| **Prueba negativa** | ⛔ **una por control, y las siete se corren**: romper la cadena en una copia y ver el rojo · intentar autorizar lo propio · saltar un `external_id` · dejar Suspenso 3 días |
| **Compuerta** | `check:vigilancia` — un detector que **no puede devolver un resultado distinto de 0** es rojo (es la trampa del instrumento ciego) |
| **Criterio** | detectores con destinatario: **hoy 0 de 7** → 7 de 7 |

---

### ⭐⭐ E8 · Seguridad ante lo **NO reportado** — cuando no hay rastro porque nadie escribió

> Éste es el punto difícil del pedido, y merece decirse de frente: **un sistema no puede ver lo que
> no se le contó.** Lo único que puede hacer es construir **expectativas** y gritar cuando no se
> cumplen. Un detector sin expectativa es un detector que siempre dice que todo está bien.

**Las cinco expectativas que sí tenemos, y qué silencio caza cada una:**

| | Expectativa | El silencio que caza | De dónde sale |
|---|---|---|---|
| **N-1** | **Conservación física.** La caja debe tener `F − por_reponer` | *gastó y no lo registró* · *se lo llevó* | E2 + E6. ⭐ **Es el único instrumento que ve el dinero que se fue sin papel** |
| **N-2** | **Contraparte obligatoria.** Todo asiento tiene dos piernas | *salió de la bóveda y nadie dijo a dónde* | ya construido: cae a Suspenso. E7 le pone edad |
| **N-3** | **Secuencia.** La máquina numera sin huecos | *pasó algo que no vimos* | ya construido (`carril-caos.ts`) |
| **N-4** | **Cadencia.** Una caja que reporta todos los días y deja de hacerlo | *dejó de reportar* — y el silencio **se parece a «no hubo nada»** | ⬜ **lo nuevo de E8** |
| **N-5** | **Testigo externo.** Kepler, el banco, el ODS vieron un movimiento que el libro no tiene | *se registró allá y no acá* | 🟡 existe por pedazos |

**Y el sexto, que no es software y es el que más trabaja:**

> ⭐⭐ **N-6 · El incentivo.** Con reposición contra gasto comprobado, **el gasto que no se registra
> no se recupera**. No hay que vigilar a nadie para que capture: capturar es cómo se recupera el
> dinero. Eso hace el trabajo que haría un supervisor, y lo hace todos los días.

**La regla de ingeniería que gobierna este entregable:**

⛔⛔ **Un cero por defecto es indistinguible de un cero medido.** Un detector de silencio que nunca
puede devolver otra cosa que 0 no es un control: es un adorno que da tranquilidad. Por eso **cada
detector de E8 se entrega con un caso que lo pone en rojo**, y la compuerta `check:vigilancia`
verifica justamente eso: que el instrumento **pueda** contestar distinto.

⛔ **Y el segundo filo:** *cero filas por defecto* ya se leyó aquí como *«nadie usa el módulo»* —
`finance.cash_ledger_cut_denominations` llevó 8 días en cero por un defecto y se culpó a la gente.
**Antes de concluir que una caja no gastó, hay que descartar que el carril esté roto.**

| | |
|---|---|
| **Toca** | **nuevo** `libs/finance/src/lib/cashbook/silencio.ts` (puro) · `vigilancia.ts` · `cashbook.service.ts` |
| **Migración** | ninguna — `findings` ya tiene `source`, `account_id`, `business_date`, `owner_user` |
| **Reglas** | **N-4** se declara por caja: *«esta caja reporta L-V»*; **dos días hábiles sin reportar es un hallazgo**, no un hueco · un hallazgo de silencio dice **de qué caja y desde cuándo**, nunca «falta información» · ⛔ el hallazgo **nace con dueño**: sin `owner_user` no se inserta |
| **Prueba negativa** | apagar el carril de una caja de prueba dos días y **ver nacer el hallazgo** · y al revés: un detector que no dispare en ese caso **reprueba** |
| **Compuerta** | `check:silencio` + `:self` |
| **Criterio** | cajas con cadencia declarada: **hoy 0 de 10** → 10 de 10 · días de silencio sin hallazgo: 0 |

**Lo que E8 NO puede y se declara:** si una sucursal gasta efectivo que **nunca entró** al circuito
—dinero que no pasó por la caja—, ningún control de este plan lo ve. Eso se acota por otro lado:
que **todo** ingreso de la sucursal pase por la caja, que es el anexo de la caja cerrada.

---

### E9 · Reportes — cuatro, y cada uno habilita una decisión

> Tu regla: **pocas cifras, en palabras.** Un reporte que no cambia una decisión es una pantalla que
> alguien va a tener que mantener para siempre.

| Reporte | Quién lo lee | La decisión que habilita | De dónde sale |
|---|---|---|---|
| **Las diez cajas, hoy** | Dirección | *¿dónde hay más efectivo del que debería?* | saldos (E2) |
| **Qué gastó y qué se le dio a cada sucursal** | Edgar, Finanzas | *¿el fondo de esta caja es el correcto?* → D2 | gasto (E3) + reposición (E4) |
| **Lo que espera respuesta** | el dueño de cada hallazgo | *¿qué atiendo primero?* | bandeja (E7, E8) |
| **La bóveda, de dónde a dónde** | Tesorería | *¿todo retiro llegó a su destino?* | órdenes (E5) + CAOS |

| | |
|---|---|
| **Toca** | `libs/finance/src/lib/caja/caja-posicion.query.ts` · `caja-reposicion.query.ts` · **nuevas** vistas |
| **Reglas** | ⛔ **lo que no se pudo medir se dice**: `unknown`, `measured:false`, «NO MEDIDO» — nunca un cero ni un verde · todo monto dice **si lleva impuestos** · toda cantidad dice **su unidad** |
| **Prueba negativa** | un reporte con un dato faltante **debe** mostrar «no medido»; si pinta 0, reprueba |
| **Compuerta** | `check:montos` y `check:unidades`, que ya existen |

---

### E10 · Las pantallas — una por oficio, no una por tabla

| Pantalla | Para quién | Lo único que tiene que lograr |
|---|---|---|
| **Registrar un gasto** | quien gasta, en la sucursal | **dos datos y listo**: cuánto y de qué. Sucursal y cuenta salen del usuario |
| **Contar la caja** | quien cuenta | un campo **vacío**. Nada de esperado en pantalla |
| **Reponer** | Tesorería | una lista de montos que **no se pueden editar**, y un botón |
| **Las diez cajas** | Dirección | diez renglones y un saldo |

⛔ **Antes de dibujar cualquiera de las cuatro**, las **cinco preguntas por escrito** de la skill
`diseno`, y `npm run check:pantalla` **antes y después**. *Cifra: una sesión «simplificó»
`/compras/oc-abiertas` y dejó la lista por la orden más vieja, sin el folio que la originó, con ~17
piezas de marco; lo encontró el PM, no una compuerta.*

⛔ Y la regla que manda en este módulo: **interfaces de operación para usuarios sin capacitación.**
Quien registra un gasto en una sucursal no va a leer un instructivo.

---

## 4. El orden, y por qué ése

```
  E1 jornada ──→ E2 cajas ──→ E3 gasto ──┬──→ E4 reposición ──→ E9 reportes ──→ E10 pantallas
                     │                   │
                     └──→ E6 arqueo ─────┤
                                         └──→ E8 silencio
  E5 CAOS  ← depende de D3+D4 (Edgar+Sistemas), no de código
  E7 desvíos ← se puede empezar YA: cinco de sus siete controles están construidos
```

| Orden | Entregable | Por qué ahí | Dinero en juego |
|---:|---|---|---:|
| 1 | **E1** jornada | nada corre sin esto; la Ventanilla ya se niega | — |
| 2 | **E7** desvíos | ⭐ **el más barato**: cinco controles ya existen, sólo les falta destinatario | $27.6 M vigilados |
| 3 | **E5** CAOS | ⭐ empieza **fuera del código**: D3 y D4 son una sola visita al equipo | $24.6 M |
| 4 | **E2** cajas | nueve filas | habilita todo lo de abajo |
| 5 | **E3** gasto | el puente | $16.0 M |
| 6 | **E4** reposición | espejo del gasto | $16.0 M |
| 7 | **E6** arqueo | cierra el circuito | $1.5 M/mes contado |
| 8 | **E8** silencio | necesita E2, E3 y E6 para tener expectativas | lo no reportado |
| 9–10 | **E9**, **E10** | lo último que se dibuja | — |

⭐ **E7 y E5 arrancan hoy y no se estorban**: el primero es código sobre lo ya construido, el segundo
es una visita al equipo con Sistemas.

---

## 5. Las compuertas, juntas

| Compuerta | Rojo cuando | `:self` |
|---|---|---|
| `check:jornada` | una jornada lleva más de 36 h abierta | ✔ exigido |
| `check:cajas-con-fondo` | una caja viva no tiene fondo vigente | ✔ |
| `check:gasto-sin-caja` ✅ | una caja **con fondo** tiene gasto de Kepler sin asentar (sin fondo: **NO MEDIDA**) | ✔ 16 casos, 7/7 mutantes |
| `check:reposicion-por-caja` ✅ | una hoja nacida desde que la sucursal tiene caja no cae en UNA caja viva | ✔ 15 casos, 7/7 mutantes |
| `check:caos-sin-orden` ✅ | un retiro de CAOS **posterior a la primera orden emitida** no tiene la suya vigente o usada (sin ninguna orden jamás: **NO MEDIDA**) | ✔ 16 casos, 8/8 mutantes |
| `check:arqueo-cadencia` | una caja se pasó de su cadencia | ✔ |
| `check:vigilancia` | un detector **no puede** devolver algo distinto de 0 | ✔ |
| `check:silencio` | una caja lleva 2 días hábiles sin reportar | ✔ |

⛔ **Las ocho se entregan con su prueba negativa corrida**, y el `:self` es la prueba de que la
compuerta puede ponerse roja. Una compuerta sin `:self` **no entra**.

> ⛔⛔ **Y una condición que esta fase aprendió a los golpes: la compuerta tiene que estar en una
> LISTA QUE ALGUIEN CORRE.** Medido el 2026-12-06: de las **46** compuertas declaradas en
> `package.json`, **18 no las corre nadie** — ni el catálogo de `scripts/compuertas.js`, ni el CI,
> ni los hooks. Entre ellas **`check:vigilancia`**, escrita ese mismo día para E7, y
> **`check:montos`** y **`check:unidades`**, que `CLAUDE.md` nombra como reglas del proyecto.
>
> ⭐ No es nuevo: el propio `ci.yml` ya lo dice del **2026-10-14**, cuando de 31 compuertas **7**
> no corrían en ningún lado — *«un candado que nadie corre no es un candado, es un archivo»*.
> Volvió a pasar, y con más. `vigilancia` y `jornada:self` quedan enganchadas; **las otras 16 son
> deuda con nombre**.

---

## 6. Lo que NO se midió, y se declara

- **M2 no se volvió a medir hoy.** El 0 % de $16,049,631.54 es del **2026-12-04**.
- **Cuánto efectivo hay hoy en cada sucursal.** Nadie lo sabe. Es el punto de partida del fondo fijo
  y **no existe**.
- **Si el tope diario del equipo suma todas las salidas o sólo las dispensaciones.** Los nombres de
  los campos dicen que sólo dispensaciones; **probarlo exige escribir** en la configuración de una
  caja viva.
- **El formato de la bandeja con una solicitud viva**: se vio su forma, **vacía**.
- **Las nueve operaciones del equipo habilitadas y nunca usadas**: no se midió si alguna tiene
  control propio.
- **El costo en horas de cada entregable**: no se estimó. Lo que sí está medido es qué parte **ya
  está escrita**, que es lo que de verdad mueve el costo.
- **`analytics.caja_arqueos`** (los 30,397 arqueos de Kepler desde 2013) tiene **0 marcados como
  revisados** y su último es del **19-nov**. No se diagnosticó si es desuso del campo o atraso de la
  ingesta — ⛔ y **esa distinción importa**, porque cero por defecto y cero medido se ven igual.

---

## 7. Riesgos

| Riesgo | Por qué es real aquí | Qué lo contiene |
|---|---|---|
| ⛔ **Escribir el archivo 72** | hay 71 en `caja/` y 15 en `cashbook/`; varios contestan preguntas parecidas | cada entregable nombra los archivos que **extiende**; un primitivo nuevo va a `libs/` o es deuda con nombre (ADR-056) |
| **Encender E5 con P1 abierta** | si GERENTE conserva la configuración del equipo, el control se apaga solo | D3 **antes** que el código |
| **Que el gasto se capture en oficinas** | el saldo deja de ser cierto y el arqueo falla por motivo legítimo | E3 regla 4; si no se cumple, **E6 no vale** |
| **Fondo fijo mal calibrado** | una caja que se queda sin efectivo a media semana empuja a saltarse el circuito | arrancar con lo contado y ajustar a los 30 días |
| **Cambiar un tipo de `libs/contracts`** | vitest no tipa plantillas | recorrer **todos** los consumidores |
| **Migración vs código desplegado** | una migración no puede exigir lo que la API en prod no manda | expand/contract, como en E2 |

---

## 8. Definición de Terminado

1. Las 10 cajas tienen cuenta, fondo y saldo.
2. El gasto se captura en la sucursal, el día que ocurre, en dos datos.
3. La reposición **no se teclea**.
4. Cada peso que sale dice de qué caja salió.
5. Ninguna dispensación de bóveda ocurre sin que el sistema la autorice, **con prueba negativa
   corrida y vista**.
6. Las **ocho** compuertas están en verde **y cada una se vio en rojo una vez**.
7. Los **siete** detectores de desvío y los **cinco** de silencio tienen **destinatario con nombre**.
8. Lo que no se pudo medir está **declarado**, no dibujado en cero.

---

## 9. Lo que falta decidir

Las cuatro del [plan v4](FASE_LE_PLAN_V4_UNA_CUENTA_POR_CADA_CAJA_2026-12-06.md) §7 siguen en pie
(dueño · fondo fijo · permisos del equipo · clave de fábrica), y este plan agrega **una**:

| # | Decisión | Recomendación |
|---|---|---|
| **D5** | **Cadencia del arqueo por caja** | **Semanal por sucursal, y siempre al cambio de responsable.** Diario es más de lo que la operación aguanta; mensual deja 30 días para que una diferencia se vuelva inexplicable |
| **D-E3** ⛔⛔ | **¿De cuánto es el fondo fijo de cada caja chica, y quién lo entrega?** Sin esto **E3 no asienta un peso**: la base rechaza el primer gasto sobre una cuenta física en cero (`cashbook_saldo_no_negativo`). No es un detalle de arranque, es la llave del entregable | **Arrancar con lo que la sucursal tenga HOY, contado, no con un número de política.** Cuánto hay hoy en cada sucursal **no está medido** y ningún sistema lo sabe: `finance.cash_arqueos` tiene 25 arqueos y **los 25 son de la `00`**. O sea que el fondo y el primer arqueo (E6) son **el mismo acto**, y conviene hacerlos juntos: una persona cuenta, eso abre la caja, y a los 30 días se calibra. Lo que sí es de Edgar: **a quién se le pide** y **con qué tope** |

---

## 10. Bitácora

| Fecha | Qué pasó |
|---|---|
| 2026-12-07 | `[LE.E4]` **la compuerta `check:reposicion-por-caja`, entregada y enchufada** (los tres lugares). Le puso número a lo que el plan ya sospechaba: no son 10 de 39 hojas sino **10 de 40, y son ,024,189.14 con impuestos — el 65 % de todo el dinero que pasó por una hoja**. La causa es la **grana**: `canindo` es la sucursal `06` y nunca mezcla, `morelia` **son dos** (`07` y `08`), y las otras **seis sucursales nunca usaron una hoja**. Las 40 están pagadas y nacieron antes de que hubiera caja, así que **no ponen la compuerta en rojo**: el piso es `min(created_at)` de las cajas vivas (**2026-12-06**) y el histórico se **declara en cada corrida**. Hoy: **NO MEDIDA** — ninguna hoja nació desde el piso. 15 casos, **7 de 7 mutantes muertos** |
| 2026-12-07 | `[LE.E3]` **la compuerta `check:gasto-sin-caja`, entregada y enchufada** (`package.json`, `scripts/compuertas.js` con `push: true`, y el CI junto a `g-jornada-self`). Corrige su propia definición: rojo sólo donde una caja **con fondo** dejó gasto sin asentar; con todas en cero es **NO MEDIDA**, nunca verde. Medido contra prod: **887 salidas, $10,613,931.73 con impuestos**, sin asentar desde el 2026-10-27. El piso lo pone `min(business_date)`, no una fecha escrita a mano. 16 casos, **7 de 7 mutantes muertos** — el séptimo sobrevivió a la primera porque la prueba comparaba por subcadena y «502 salida(s)» contiene «2 salida(s)» |
| 2026-12-06 | `[LE.E3]` medido y arrancado. La fuente del plan cubría el **0.16 %** del dinero (4 retiros, $25,755.00): el gasto sale de la clave `0011`, **1,629 salidas, $16,164,495.38 con impuestos**. Regla pura escrita y probada (21 verdes, 7 de 7 mutantes muertos). Dos hallazgos de la base, los dos ensayados contra prod: las cajas de E2 **no podían recibir el gasto** (`tracks_pieces`) y **una cuenta no se corrige, se cierra y se abre otra**. Y uno que frena: **una caja sin fondo no puede gastar**. Pendiente: D-E3 |
| 2026-12-06 | Plan de entregables, pedido por Edgar. Lo que lo reordenó fue medir el código antes de escribirlo: **71 archivos de producción en `caja/` y 15 en `cashbook/`**, con `codigo-orden.ts` ya implementando «ningún peso sale sin orden» y una Ventanilla de 1,290 líneas. **No hay que construir el módulo: hay que encenderlo, unir sus dos mitades y cerrarlo.** Dos hallazgos nuevos: **(1)** `cashbook.verify_chain()` existe, la cadena está **íntegra (0 problemas en 960 asientos)** y **nunca se había corrido** — ningún código de producción la llama; **(2)** `drawer_limits` **no tiene `account_id`**, así que hoy no puede guardar nueve fondos distintos: es la única migración de DDL que el plan necesita. Y la cifra que ordena E6 y E8: **25 arqueos desde el 6-nov, todos de la `00`; las nueve sucursales, cero** |

---

*Medido el 2026-12-06 contra `pg-prod` en sólo lectura (`system_identifier` 7688376744939610156),
contra la consola del equipo de efectivo en sólo lectura, y contra el código del repositorio. Sin
nombres de personas asociados a conducta: el repositorio es público.*
