# Anexo ALC — Una identidad, una puerta, una lectura (Francisco, 2026-12-07)

> Extiende el [anexo concentrador](FASE_ALC_ANEXO_CONCENTRADOR_2026-12-03.md) de la
> [Fase ALC](FASE_ALC_ALTA_DE_CLIENTES.md). **No es una fase nueva**: es el orden que le faltaba al
> concentrador antes de que la Suite pueda colgar del cliente cosas nuevas (domicilios, mapa, DENUE).
> El método que lo gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).

```
OBJETIVO: que cada cliente tenga UNA identidad, que se dé de alta por UNA puerta y que la Suite lo
          lea de UN solo lugar — antes de ponerlo en el mapa
MÉTRICA:  clientes activos (venta U-D en 90 días) con identidad limpia
          HOY: 84 % (1,846 de 2,192), medido el 2026-12-07 → META: la pone el dueño (ver D-e)
CAPA TOPE: C0 (paso 1 en código y probado; pasos 2–5 sin empezar)
ÁREA:      Comercial / Crédito y Cobranza
DUEÑO:     NO ASIGNADO (ver D-e)
ESTADO:    🔨 (paso 1 🧪)
```

---

## 0. El pedido, literal, y cómo cambió

1. *«Ahora los domicilios que tenemos en nuestros clientes, dados de alta en el catálogo de clientes,
   para ubicarlos en el mapa, y ligar lo que dice DENUE y el domicilio de nuestros clientes: ¿cómo
   avanzamos en eso?»*
2. Al medirlo salió que el mismo cliente vive en cinco lugares que no se hablan. Francisco:
   *«Me preocupa lo disperso que está nuestro catálogo de clientes, y la poca estructura consolidada.
   Antes de hacer lo siguiente, ¿cómo lo ordenamos este relajo?»*
3. Se propusieron cinco pasos y cuatro decisiones. Francisco: *«Sí, avanza.»*

**Cómo cambió:** el mapa y DENUE (el pedido original) pasan a ser el **paso 5**. Sin una identidad,
cada punto en el mapa sería «un cliente según uno de los cinco lugares», y ligarlo con DENUE
amarraría el censo a una ficha que quizá es la copia equivocada.

---

## 1. Lo medido HOY (2026-12-07, `pg-prod` en sólo lectura, verificado por `system_identifier`)

### 1.1 Cinco puertas por donde entra un cliente

| Puerta | Qué deja | Medido |
|---|---|---|
| Kepler (las 9 bases) | la ficha `kdud`, clave por clave | **3,133 claves** |
| Alta de clientes (ALC) | solicitud ligada a una clave de Kepler | 81 ligadas desde el 21-nov |
| App del vendedor | un `V-…` en `commercial.customers`, **sin clave de Kepler** | **560 vivos**, 150 en 90 días |
| Wincaja | `wincaja.clientes`, una **copia** | 27,774 claves de 21 orígenes; ⚠️ sin cargarse desde el **2026-09-22** |
| Prospectos | CRM de Kepler (`kdudp`) y DENUE | 18 y 2,808 |

### 1.2 Y la Suite lo lee de muchas formas

- **13 vistas** leen `kepler_ods.kdud` directo, y **17 archivos de código** también. Cada una decide
  a su manera qué es «el nombre», «el RFC» o «cliente interno».

### 1.3 La identidad, contada por la vista nueva (`analytics.v_customer_identity`, `[ALC.10.1]`)

**3,700 identidades** (3,133 claves de Kepler + 567 clientes de la Suite sin clave), todas con llave
única:

| Estado | Qué quiere decir | Identidades | De los activos |
|---|---|---:|---:|
| `clean` | una clave, un RFC (o ninguno), lo mismo en todas sus bases | 2,556 | **1,846** |
| `no_kepler_code` | existe en la Suite y **no** en Kepler (casi todos de la app del vendedor) | 567 | — ⁽¹⁾ |
| `shared_rfc` | su RFC lo usa otra clave | 322 | 154 |
| `divergent` | dice algo distinto según la base (nombre, dirección, CP…) | 178 | 159 |
| `disputed_key` | **dos RFC propios** según la base: pueden ser dos clientes distintos | 48 | 20 |
| `internal` | cuenta interna (punto de venta, ruta, telemarketing) | 29 | 13 |

⁽¹⁾ «Activo» se mide por documentos U-D de Kepler; un cliente sin clave no tiene cómo aparecer ahí.
Por eso la métrica cuenta 2,192 activos y no incluye a estos 567: **queda declarado, no medido**.

Las banderas se enciman (un cliente puede estar en varias); el estado toma la más grave:

| Bandera | Identidades |
|---|---:|
| Sin RFC propio (genérico o vacío) | **2,590 de 3,700 (70 %)** |
| RFC con forma imposible | 9 |
| Con RFC compartido con otra clave | 357 |
| Con casillas que no coinciden entre bases | 317 |
| Con dos RFC propios | 52 |
| Claves que no están en las 9 bases | 614 |
| Con ficha en la Suite | 1,450 |
| Que Wincaja reconoce por RFC (copia al 22-sep) | 620 |

### 1.4 Lo que importa para el mapa (el pedido original)

- Tienen ubicación en la Suite **331 de 3,133 claves de Kepler (11 %)**, y **557 de 560** clientes de la
  app del vendedor. ⛔ **Lo que hoy está en el mapa es, casi todo, lo que NO tiene clave de Kepler.**
- Domicilios de entrega (`kdudent`): **794 clientes** tienen al menos uno (5,215 renglones, replicados
  entre bases). **35** tienen dos o más números de domicilio distintos, y **56** tienen dos o más
  *textos* distintos: en ~21 clientes **el mismo domicilio dice otra cosa según la base**. Eso es
  divergencia de domicilio, y la vista de hoy no la ve (cuenta números): queda para el paso 5.

---

## 2. Lo que creímos y se cayó (para que nadie lo repita)

| Lo que se creyó | Lo que era | Cómo se vio |
|---|---|---|
| «384 clientes con más de un domicilio» | 384 eran renglones; **231** son pares (sucursal, cliente) con 2+ renglones, y **35** clientes tienen 2+ domicilios de verdad | contando de tres formas (§1.4) |
| `commercial.customers.code = kdud.c2` | da **0**: la llave es `K{sucursal}-{clave}` | el cruce no encontró a nadie |
| El tipo de documento está en `kdm1.c5` | está en **`c4`**; con `c5` salían 44 clientes activos | contra el número de clientes que venden |
| El genérico es `XAXX…`/`XEXX…` | también `XAX010101000` (una X de menos), en 35 fichas de 4 claves, que pasaba por **propio** | revisando los RFC «propios» más repetidos |
| `contpaqi_ods.sat_c_codigopostal` es el catálogo de CP | son los 96 estados; el de CP es `kepler_ods.kdfe33satcp` | contando filas |
| «74 claves son dos clientes distintos» (`[ALC.7.4]`) | la vista cuenta **52** con dos RFC propios (19 entre las que están en las 9 bases). ⚠️ **NO reconciliado**: la consulta del 74 no está en el repo | `[ALC.10.1b]` |
| «38 RFC propios en 79 claves» (`[ALC.6]`) | aquel universo era el concentrador (2,614); en las 9 bases son **357** identidades con RFC compartido. No se contradicen: miden otra cosa | universo distinto, declarado |

---

## 3. El plan: cinco pasos, por capas

| Paso | Qué | Capa | Item | Estado |
|---|---|---|---|---|
| **1. Hacer visible el desorden** | La vista `analytics.v_customer_identity`: una fila por cliente, con todas sus claves y lo que no cuadra. Sin tabla nueva, sin cron | C0 | `[ALC.10.1]` | 🧪 |
| **2. Una sola lectura** | `analytics.v_customer_master` gana RFC, CURP, teléfono y correo, y las 13 vistas y 17 lectores leen de ahí (inventario primero). La vista del paso 1 deja de tocar `kdud` | C0→C1 | `[ALC.10.2]` | ⬜ |
| **3. Una sola puerta** | La app del vendedor deja de crear `V-…` por su cuenta: manda una solicitud de Alta de clientes, **con su ubicación** | C1→C3 | `[ALC.10.3]` | ⬜ (espera D-b) |
| **4. Bandejas humanas** | Lo que una persona tiene que decidir: 52 claves con dos RFC, los RFC compartidos y las 317 que divergen. **Nada se fusiona solo** (D12) | C3 | `[ALC.10.4]` | ⬜ |
| **5. Domicilios, mapa y DENUE** | Colgados de la identidad: domicilios de entrega con su divergencia, ubicación y la liga con DENUE | C0→C3 | `[ALC.10.6]` | ⬜ |

Y aparte: `[ALC.10.5]` qué hacer con la copia de Wincaja (D-c).

**El orden importa:** el paso 2 antes que el 4 porque una bandeja que lee su propia versión del
cliente es la lectura número 31; el paso 3 antes que el 5 porque cada `V-…` nuevo es un punto en el
mapa sin clave que ligar.

### 3.1 Cómo está hecho el paso 1 (`[ALC.10.1]`)

- Migración `20261207132241_alc10_identidad_del_cliente.js` (se generó con `nueva-migracion.js`).
  Vista `security_invoker` (ADR-057): respeta el RLS de quien pregunta.
- ⛔ **Lo que no se ve se declara.** Si quien pregunta no tiene tenant, `commercial.customers` y
  `wincaja.clientes` (RLS forzada) le devuelven cero filas. La vista lo detecta y publica
  `suite_codes` y `wincaja_*` en **NULL (no medido)**, nunca `{}` ni 0, que se leerían como «no
  está en la Suite».
- El nombre y el RFC «de la clave» son los que más bases repiten; el empate se rompe por orden
  alfabético para que la vista dé siempre lo mismo.
- ⚠️ Deuda con nombre `[ALC.10.2]`: el RFC se lee de `kdud` porque `v_customer_master` no lo trae.
- **Candado:** `database/tests/test-newdb-alc10-identidad-cliente.js`, registrado en
  `run-all-tests.js`. Datos sintéticos en una transacción con ROLLBACK. **26 ✓ · 0 ✗** en una base
  desechable armada como la del CI (`dev-bootstrap-empty-db.js`, todas las migraciones), con tres
  pruebas negativas (un mutante por promesa: el genérico mal escrito, el doble conteo, la guarda de
  visibilidad). **Rojo verificado** instalando la vista con la regla vieja: 25 ✓ · 1 ✗.
  `down()` y `up()` dos veces: sin error.
- **Medido en prod sin crearla** (el SELECT de la migración, en sólo lectura): 3,700 filas, entre
  0.6 y 1.2 s por consulta; 3.2 s cruzada con los clientes activos. `app_runtime` y `dev_ro` ya
  pueden leer las 6 relaciones de las que depende.

---

## 4. Decisiones

| # | Decisión | Recomendación y por qué | Estado |
|---|---|---|---|
| **D-a** | ¿Qué es «un cliente»? | **La clave de Kepler; el RFC es evidencia, no identidad.** 2,590 de 3,700 (70 %) no tienen RFC propio: con el RFC como llave, siete de cada diez clientes no tendrían identidad | Espera a Edgar |
| **D-b** | ¿La app del vendedor sigue creando clientes sola? | **No: manda una solicitud de Alta de clientes con su ubicación.** Hoy hay 560 `V-…` sin clave de Kepler (150 en 90 días), y son justo los que están en el mapa | Espera a Edgar |
| **D-c** | ¿Qué hacemos con Wincaja? | **Fuera por ahora; se liga sólo por RFC y se publica su fecha.** La copia no se carga desde el 22-sep. Retirarla borraría una tabla (regla 5): eso se decide en `[ALC.10.5]`, no aquí | Espera a Edgar |
| **D-d** | ¿Fase nueva o extensión? | **Extensión del anexo concentrador de ALC.** Es el mismo problema (el maestro de clientes) y ALC ya está 🔨 | ✅ Tomada (proceso), 2026-12-07 |
| **D-e** | Dueño, meta y fecha | Las bandejas del paso 4 caen en Crédito y Cobranza (D12 del concentrador). Falta **quién** responde por ALC.10, **qué %** de identidad limpia y **para cuándo** | Espera a Edgar |

---

## 5. Lo que este anexo NO incluye

- ⛔ No fusiona, no da de baja y **no escribe en Kepler** (D12 del concentrador: mezclar dos clientes
  mezcla sus saldos).
- No geocodifica: el proveedor de mapas y sus términos siguen pendientes (ADR-025: lo de DENUE se
  puede guardar; lo de Mapbox/Google, no). Es del paso 5.
- No toca Wincaja ni su tabla.
- No retira ninguna de las 13 vistas: el paso 2 empieza por su inventario.
- La lista caso por caso (qué claves están en disputa, con su nombre) **no va al repo**: lleva datos
  de clientes y el repo es público.

---

## 6. Definición de Terminado (de ALC.10)

- [ ] 1. La métrica remedida, antes/después publicado (HOY: 84 %, 1,846 de 2,192)
- [ ] 2. Cada capa verificada o declarada NO MEDIDA — paso 1: C0 verificado en una base desechable y
      su SELECT medido en prod; falta aplicar la migración en prod
- [ ] 3. Todo endpoint que escribe, ejercido contra base real (pasos 3 y 4)
- [x] 4. Toda compuerta nueva rota a propósito una vez — el candado del paso 1, rojo verificado
- [ ] 5. Primitivos en `libs/` o deuda con nombre — `[ALC.10.2]` (RFC desde `kdud`); `RFC_NORM` y
      `RFC_KIND` son SQL, el gemelo en TS es `validarRfc` (`[ALC.9]`)
- [ ] 6. Tracker, `03_LOG_REVISIONES.md` y roadmap de `CLAUDE.md` al día
- [ ] 7. En prod

---

## 7. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-07 | Pedido del mapa y DENUE → medida la dispersión → «antes, ordenemos el relajo» → «sí, avanza». Escrito este anexo y construido el paso 1 (`[ALC.10.1]`): la vista, su candado con tres negativas (26 ✓ en una base desechable, rojo verificado) y su SELECT medido en prod en sólo lectura. **La migración no está aplicada en prod.** | Francisco + Claude |
