# Anexo ALC — Una identidad, una puerta, una lectura (Francisco, 2026-12-07)

> Extiende el [anexo concentrador](FASE_ALC_ANEXO_CONCENTRADOR_2026-12-03.md) de la
> [Fase ALC](FASE_ALC_ALTA_DE_CLIENTES.md). **No es una fase nueva**: es el orden que le faltaba al
> concentrador antes de que la Suite pueda colgar del cliente cosas nuevas (domicilios, mapa, DENUE).
> El método que lo gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).

```
OBJETIVO: que cada cliente tenga UNA identidad, que se dé de alta por UNA puerta y que la Suite lo
          lea de UN solo lugar — antes de ponerlo en el mapa
MÉTRICA:  clientes activos (venta U-D en 90 días) con identidad limpia
          HOY: 84 % (1,846 de 2,192), medido el 2026-12-07
          META (D-e, validada por Edgar el 2026-12-14): 100 % de las claves que empiezan con C
          (crédito; hoy 77.8 %, 274 de 352) y 96 % de las numéricas (hoy 86.2 %, 1,566 de 1,817)
          al 2026-12-24 — medido el 2026-12-08
          AVANCE al 2026-12-15, sin las cuentas internas: C 77.9 % (275 de 353) · numéricas 86.4 % (1,614 de 1,869)
CAPA TOPE: C3 (pasos 1, 2b, 2f y 2g en prod; del paso 4, R1 y R2 en código, §3.4; 3 y 5 sin empezar)
ÁREA:      Comercial / Crédito y Cobranza
DUEÑO:     Perla (D-e, validada por Edgar el 2026-12-14)
ESTADO:    🔨 (paso 1 ✅, paso 2 🔨, paso 4 🔨)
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

- **14 vistas** leen `kepler_ods.kdud` directo (el 2026-12-07 eran 13; entró `transfers_monthly`), y
  **17 archivos de código** lo mencionan (11 lo leen de verdad; 6 sólo en comentarios). Cada una decide
  a su manera qué es «el nombre», «el RFC» o «cliente interno». Inventario completo: §3.2.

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
| **1. Hacer visible el desorden** | La vista `analytics.v_customer_identity`: una fila por cliente, con todas sus claves y lo que no cuadra. Sin tabla nueva, sin cron | C0 | `[ALC.10.1]` | ✅ |
| **2. Una sola lectura** | `analytics.v_customer_master` gana RFC, CURP, teléfono y correo, y las 14 vistas y 11 lectores leen de ahí (inventario primero, §3.2). La vista del paso 1 deja de tocar `kdud` | C0→C1 | `[ALC.10.2]` | 🔨 |
| **3. Una sola puerta** | La app del vendedor deja de crear `V-…` por su cuenta: manda una solicitud de Alta de clientes, **con su ubicación** | C1→C3 | `[ALC.10.3]` | ⬜ (D-b validada; va después del 4 por la fecha) |
| **4. Bandejas humanas** | Lo que una persona tiene que decidir: 52 claves con dos RFC, los RFC compartidos y las 317 que divergen. **Nada se fusiona solo** (D12) | C0→C4 | `[ALC.10.4]` | 🔨 ficha validada el 2026-12-16 (**§3.3**); R1 y R2 en código (**§3.4**) |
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

### 3.2 Paso 2: lo que encontró el inventario (`[ALC.10.2a]`, 2026-12-08, `pg-prod` en sólo lectura)

**Quién lee el catálogo de clientes de Kepler:**

- **14 vistas** leen `kdud` directo. Cinco de ellas alimentan a otra (la cartera, la cascada de
  precio, los ingresos diarios, la cobranza y las rutas), así que un cambio en una se propaga.
- **11 archivos de código** lo leen de verdad: analítica comercial, cotizaciones (la existencia del
  cliente, y la ficha para escribir el pedido en Kepler), televenta, alta de clientes, depósitos de
  cobranza, autorización de pedidos, su aviso automático, teléfonos de cartera y límites de crédito.
- **7 archivos** leen `analytics.erp_customers` (la vista «nombre de un cliente por su clave»): el
  estado de cuenta (×4 consultas), el escáner de cartera, los depósitos (×2), las promos de ruta,
  Thot, la lista de Clientes 360 y el panel de clientes del Command Center.

**Lo que no cuadra, medido:**

| Hallazgo | Cifra | Item |
|---|---|---|
| `erp_customers` rellenaba la clave a 5 dígitos (`lpad`, que además **recorta**: `000012` → `00001`) | 3,138 claves → 3,025 llaves; **93 juntaban clientes distintos**. Quien la cruza con la clave tal cual: **351 claves sin nombre** (17 con venta en 90 días) y **60 con el nombre de OTRO cliente** (15 con venta) | `[ALC.10.2b]` 🧪 |
| La venta por cliente que usa Clientes 360 (`customer_product_sales`) la llena un **importer** que rellena igual | 206 claves caen en una cubeta compartida (52 con venta en 180 días; en 5 cubetas venden 2+ clientes a la vez); **2.5 %** de la venta a 180 días, que no se puede repartir | `[ALC.10.2c]` |
| Esa misma tabla trae claves que **no existen** en el catálogo de Kepler | **1,335 claves, 18.7 % de la venta a 180 días**: 1,112 numéricas de 5 dígitos y 222 con forma `R####` | `[ALC.10.2c]` |
| «Cliente interno» tiene **tres definiciones** que no coinciden | 35 claves son internas para una y no para otra (8 al revés); 16 internas en el maestro son «cliente final» en otra, y 22 que el maestro llama externas son ruta o interno | `[ALC.10.2e]` |
| El nombre cambia según la base | **166 claves** tienen 2 o más nombres entre bases | `[ALC.10.4]` (bandeja) |
| Los depósitos buscan el nombre por clave **sin sucursal** y sin orden | el nombre que se muestra del depósito puede cambiar entre dos consultas iguales (hoy 1 depósito declarado, sin ambigüedad: latente) | `[ALC.10.2f]` 🧪 |
| La ficha 360 de la Suite cruza la venta del ERP por el código de la ficha (`K01-…`) | **0 de 1,476 fichas K** encuentran su venta; por el puente de 2b la encuentran las que no comparten cubeta ni clave | `[ALC.10.2g]` 🧪 |
| La cartera de ruta (`v_route_cartera_erp`) va a `kdud` por RFC, teléfono y correo | 1,432 filas: 85 con RFC, 120 con teléfono, 17 con correo | `[ALC.10.2d]` |

**Cómo se arregló `erp_customers` (`[ALC.10.2b]`):**

- Una fila por clave **tal cual**. Rellenar sin recortar tampoco servía: igual juntaba 92 llaves,
  porque las claves de 2 y 3 dígitos chocan con las de 5. Las 6 columnas y su orden no cambian.
- La regla del nombre, «la fila con RFC primero», **no se cumplía, ni en la vista vieja**: miraba
  `c10 IS NOT NULL` y Kepler nunca deja el RFC nulo (0 de 24,647 fichas; 703 lo traen vacío). En los
  hechos era «la sucursal menor». Corregida (vacío no es RFC), **49 claves ganan su RFC**, 38 de ellas
  con venta en 90 días. La prueba lo había dado por bueno porque sus datos sintéticos usaban nulo.
- Columna nueva al final, `sales_code`: el puente a la venta del importer, **sólo si esa cubeta es
  de una sola clave**; si la comparten, NULL. Clientes 360 la cruza por ahí y lo que no tiene puente
  se ve **«Sin dato»**, nunca $0. Thot responde que no se puede separar, en vez de «no compró».
- Columna nueva `one_customer` (2026-12-14, la encontró la revisión previa al PR): si la clave es **un solo
  cliente en todas sus sucursales** (el mismo nombre, sin contar acentos ni signos, y a lo más un RFC
  propio). `[TDA.A4.1]` ya había medido que 141 de 1,574 claves son otra persona según la plaza, y la
  venta no dice sucursal. La usa Cliente 360. Es estricta a propósito: un nombre escrito de dos formas se
  queda sin venta, no con la ajena.
- **Antes → después**, medido con el SQL de la migración en sólo lectura (2026-12-08):

  | | Antes | Después |
  |---|---:|---:|
  | Filas | 3,025 | **3,138** |
  | Claves sin nombre | 351 | **0** |
  | Claves con el nombre de otro | 60 | **0** |
  | Buscar una clave (como el estado de cuenta) | 56 ms | **4 ms** |
  | Clientes 360: filas con venta / venta a 180 días | 2,120 / 100 % | 2,091 / 97.5 % + 206 «Sin dato» |

- ⚠️ NO MEDIDO: si una clave que no es de Kepler cae en la cubeta de una que sí, el importer las
  suma y nada lo puede ver. Se arregla de raíz en `[ALC.10.2c]`.
- **Candado:** `database/tests/test-newdb-alc10-2b-erp-customers-por-clave.js`. **21 ✓ · 0 ✗** en
  una base desechable armada como la del CI, leyendo como `app_runtime`, con ocho negativas (la vista
  vieja, el puente sin mirar si la cubeta es compartida, la cubeta sin contar las «NO USAR», el RFC
  mirando sólo si es nulo, y cuatro de `one_customer`). **Rojo verificado** bajando la
  migración: 7 ✓ · 6 ✗. `down()` y `up()` dos veces, sin error. El candado del paso 1 sigue en 26 ✓.
- Pantalla: `check:pantalla` igual antes y después (3 de deuda, 0 nuevas), las plantillas tipan
  (negativa en rojo). **Mirada el 2026-12-14** con datos inventados, en escritorio (claro y oscuro), Fold 7
  y celular: 52 de 52. De paso salió un error que ya estaba en prod: con dos filas abiertas, las dos
  mostraban las compras de la última (un cliente que compra decía «Sin compras.»). Ahora se abre una a la
  vez y la respuesta tardía de un cliente no se pinta en otro.
- ⚠️ La lista trae 200 clientes ordenados por compra y las filas «Sin dato» quedan al final: se
  encuentran por nombre. Se acaba al derivar la venta por clave (`[ALC.10.2c]`).
- ⚠️ Una clave que es dos personas según la sucursal sigue mostrando **un** nombre en el estado de cuenta
  y la cartera, que no cruzan por sucursal. Ya pasaba; va a la bandeja de `[ALC.10.4]`.

**El nombre en los depósitos (`[ALC.10.2f]`):** el depósito del banco no dice de qué sucursal es, así
que leer el nombre «por sucursal y clave» no se puede. Se usa la misma regla que `erp_customers`
(`nombre-de-la-clave.ts`), con las «NO USAR» al final en vez de fuera, para que sigan validando que la
clave existe. Sucursal + clave es única en `kdud` (24,647 de 24,647), así que el orden no empata.
Hoy cambia 0 nombres (1 depósito declarado, sin ambigüedad); cuesta 25 → 90 ms por 500 claves.
Candado `test-newdb-alc10-2f-nombre-de-la-clave.js`, con el SQL del producto: **13 ✓**, seis negativas.

**La venta del ERP en Cliente 360 (`[ALC.10.2g]`):** el cálculo de la etapa del cliente (nuevo, activo,
en riesgo, perdido) cruzaba la venta por el código entero de la ficha y no encontraba a nadie. Ahora
cruza por el puente de 2b, sólo si la clave es de una ficha y sólo si es un solo cliente en todas sus
sucursales (`one_customer`): la venta no dice sucursal.
**Simulado en prod en sólo lectura el 2026-12-14**, con la regla final y un control que reproduce lo
guardado en 2,052 de 2,054 fichas:

| Etapa | Antes | Después |
|---|---:|---:|
| Nuevo | 1,352 | **938** |
| Activo | 585 | **834** |
| En riesgo | 88 | **170** |
| Perdido | 32 | **115** |

437 fichas cambian de etapa y entra la venta del ERP que faltaba (con o sin IVA: **NO MEDIDO**). Sin `one_customer`, 8 fichas
quedarían en otra etapa con una venta que quizá no es suya.

⚠️ **Corrección (2026-12-14): las alertas de abandono NO suben.** Este anexo y la tarjeta de D-f decían
«de 81 a 256» y «el motor de decisiones de 579 a 931»: eran **sumas de etapas** (en riesgo + perdido;
activo + en riesgo), no alertas. La alerta (`churn_risk`) y los dos avisos de reorden exigen además un
ritmo de pedidos **en la Suite** (`cadence_days`), que este cambio no toca. Para esos clientes la última
compra sólo puede acercarse. Medido en prod el 2026-12-14: las alertas **bajan de 42 a 32** (se van 10, no
nace ninguna; críticas 25 → 19) y los clientes por reordenar de 135 a 124. Control: las 45 que guarda
`customer_360` son las 45 `churn_risk` abiertas.

Depende de que la migración de 2b esté aplicada. Candado
`test-newdb-alc10-2g-customer-360-venta-erp.js` (escribe en `customer_360`, como `app_runtime`): **19 ✓**, cinco negativas.

---

### 3.3 El paso 4: que resolver un caso sirva de algo (`[ALC.10.4]`, ficha validada por Edgar el 2026-12-16)

⚠️ **Corrección.** Este anexo y la tarjeta decían que las bandejas del paso 4 «todavía no existen». Falso desde
el 2026-12-09: Edgar construyó la mayoría en `[ALC.6.2]` (repetidos), `[ALC.7.3]` (fichas que no coinciden) y
`[ALC.7.2]` (corregir). **No se hace ninguna bandeja nueva**: se completan ésas.

```
FICHA: que resolver un caso del catálogo de clientes cuente y llegue a Kepler
1. Acto:       resolver un cliente que no cuadra, hasta que la ficha en Kepler quede bien
2. Quién:      Perla (Crédito y Cobranza) decide · las 2 gestoras la suplen · Edgar y Francisco ven el avance.
               Computadora, en oficina
3. Cuándo:     meta validada: 2026-12-24. No es un evento con gente a la vez
4. Tamaño:     GRANDE — escribe, cambia una regla que otra pieza lee, y la rebanada 4 escribe en Kepler
5. Datos:      analytics.v_customer_identity (una fila por clave) y commercial.v_cliente_divergencia_kepler;
               decisiones en customer_duplicate_reviews y customer_field_changes. Sin tabla nueva.
               Testigo: la ficha en las nueve bases
6. Heredado:   ver «Lo que choca»
7. Decisiones: D-g, D-h y D-i (§4)
8. Rebanadas:  R0 acceso → R1 lo resuelto cuenta → R2 repetidos en las 9 bases → R3 corregir desde el caso →
               R4 escribir en Kepler
9. Pruebas:    abajo
```

**Lo medido en prod el 2026-12-15 (sólo lectura).** Activos = venta U-D en 90 días; las cuentas internas (1 y 2)
salen de la cuenta, porque nunca pueden quedar «limpias» y con ellas el 100 % sería imposible:

| Grupo | Activos | Limpios | Meta | Faltan | Si cuentan las decisiones (D-g) | Lo que queda es corregir en Kepler |
|---|---:|---:|---:|---:|---:|---|
| Empieza con C | 353 | 275 (77.9 %) | 353 | 78 | hasta 286 (81.0 %) | **las 67** que quedan |
| Numérica | 1,869 | 1,614 (86.4 %) | 1,795 | 181 | hasta 1,723 (92.2 %) | **72** de 146 |

- **Nadie ha empezado:** 0 decisiones sobre repetidos y 0 correcciones pedidas en la Suite.
- **Perla no tiene la llave por su puesto** (`finanzas_operativo`, que comparten 8): ni la de corregir ni la de
  ver lo que no coincide. Si la tiene por persona: **NO MEDIDO**. Las tienen `credito_cobranza` (2 personas),
  `direccion` (3) y `supervisor_ventas` (5).
- **Repetidos: 126 grupos** con alguna clave activa; la bandeja de hoy ve **39**, porque sólo lee la base del
  concentrador, y deja fuera **87**. En **90** de los 126 sólo una clave sigue vendiendo; en **36** venden dos o
  más. En **57** el nombre es el mismo.
- **No coinciden: 213 claves, 373 datos** (RFC, código postal, nombre, calle, colonia). En **247** de los 373 sólo
  **una** sucursal dice otra cosa.
- **Dos RFC propios: 22 claves.** En 13 el nombre es el mismo, o sea que parece un RFC mal tecleado; en 9 también
  cambia el nombre.

**Lo que choca con lo heredado:**

| Pieza | Qué hace hoy | Qué le falta |
|---|---|---|
| Repetidos (`[ALC.6.2]`) | guarda «es el mismo» o «no es duplicado» | lee una base de nueve, y la decisión no la lee nadie |
| No coinciden (`[ALC.7.3]`) | muestra qué sucursal se sale | manda a corregir a Kepler; no lleva a la corrección que ya existe |
| Corregir (`[ALC.7.2]`) | asienta el cambio por dato y por base | nace `pendiente` y **nada lo escribe**: `escribirCasillasEnBase` sólo lo usa el teléfono (`[CXC.48]`), y el GRANT `alc72` no consta corrido |
| La vista de identidad | decide «limpio» leyendo sólo Kepler | una decisión humana no la mueve |
| El RFC normalizado | la bandeja le quita `&` y `Ñ`; la vista los conserva | una sola regla, o una decisión no encuentra su grupo |

**Rebanadas** (cada una se usa antes de abrir la siguiente):

| # | Qué se entrega | Capas | Quién la usa primero |
|---|---|---|---|
| **R0** | Perla entra con sus llaves y empieza con lo que ya existe: los 39 grupos visibles. Sin código | C4 | Perla |
| **R1** | Lo resuelto cuenta (D-g) y se ve el avance por grupo contra la meta, separado en «Kepler ya lo dice» y «lo resolvió una persona» | C0→C3 | Francisco y Perla |
| **R2** | Repetidos en las 9 bases: de 39 a 126 grupos con clave activa; primero los que tienen una sola viva | C1→C3 | Perla |
| **R3** | Desde «no coinciden» se abre la corrección con los valores de cada sucursal. El valor lo escoge la persona: nunca se propone la mayoría (Edgar) | C3 | Perla |
| **R4** | Lo corregido se escribe en Kepler con el primitivo de `[ALC.7.1]`: interruptor por sucursal, apagado; ensayo con ROLLBACK; una sucursal primero | C1→C2 | Perla, con 5 clientes |

**Pruebas y simulacro:**

| Falla que se simula | Qué debe pasar |
|---|---|
| Una base no contesta a media corrección | las demás quedan escritas, ésa queda pendiente **y se ve** (D19); repetir no duplica |
| Alguien corrigió en Kepler antes que la Suite | `ya_estaba`, sin pisar nada |
| El valor anterior en Kepler ya no es el que la persona vio | no se escribe y se vuelve a preguntar |
| Se decide «no es duplicado» y después otra clave entra al mismo RFC | el grupo vuelve a quedar pendiente |
| Se decide «es el mismo» y la clave retirada sigue vendiendo | no cuenta como resuelta |
| Quien no tiene la llave | no ve el botón y el servidor contesta 403 |

Control: la suma de los estados tiene que dar los mismos activos antes y después de R1. Simulacro de R4: 5 clientes
de una sucursal en una copia, antes de encender.

**Lo que esta ficha no resuelve:**

- Las **9 claves que pueden ser dos personas**: separarlas es dar de alta otra clave y mover saldos. Con 9 casos no
  se hace pantalla; se ven uno por uno (`[ALC.7.4]`). Las 2 que empiezan con C sí estorban al 100 %.
- Las 42 activas de **otra forma** (22 limpias, 10 divergen, 10 internas) siguen sin meta.
- Que una clave retirada se dé de baja en Kepler: es `[ALC.7.13]`.
- ⚠️ **La fecha.** El 100 % de las C no se alcanza sólo decidiendo: 67 de 78 piden corregir en Kepler. Depende de D-h.
  Perla puede corregir en Kepler (Francisco, 2026-12-16); en cuáles de las nueve bases: **NO MEDIDO**.

### 3.4 R1 y R2, construidas juntas (`[ALC.10.4.1]` y `[ALC.10.4.2]`, 2026-12-16)

**La regla vive en un solo lugar:** `commercial.v_customer_identity_resolution` (migración `20261216192359`), una
fila por clave. Dice si está resuelta y quién la resolvió: Kepler, una persona, o nadie todavía, con su motivo.
De ahí leen el avance y la bandeja de repetidos, así que las dos agrupan y normalizan el RFC igual.

| Qué cambia | Antes | Ahora |
|---|---|---|
| Decidir un grupo | no movía nada | mueve el avance al momento, como pide D-g |
| Repetidos que se ven | 39 grupos, los del concentrador | los de las nueve bases: 126 con alguna clave que vende; los demás, en «Sin venta reciente» |
| Orden de la lista | por nombre igual | primero los que tienen una sola clave viva (90 de 126) |
| Decidir con la lista vieja | guardaba una parte del grupo | el servidor lo frena y dice qué clave falta |
| Una decisión equivocada | sin regreso en pantalla | «Cambiar», en «Todos» |
| El avance | se medía a mano | **Comercial › Avance de clientes**: lo que falta contra la meta, por qué, y de ahí a decidir o a la ficha |

**Dos cosas que no estaban en la ficha:**

- **Una tabla, `commercial.customer_identity_goals`.** La ficha decía «sin tabla nueva», pero la meta (100 %, 96 % y
  24 de diciembre) habría quedado escrita en el código. La ley 5 pide que sea un dato con dueño y vigencia. La app sólo la lee.
- **Las claves con C salían como «claves viejas, ya no se usan para vender»** en Fichas que no coinciden, aunque 353
  vendieron en 90 días. Son justo las de la meta del 100 %. Corregido: ahora aparecen en su lista. Cuántas se mueven en
  prod: **NO MEDIDO**.

**Probado:** la migración de ida, de vuelta y repetida; su candado (37 ✓, con 10 alteraciones a propósito que salen en
rojo); servidor contra Postgres real con el rol de la app; y la pantalla con los servicios reales y datos sembrados por
motivo, que dan los mismos 353/275/78 y 1,869/1,614/181 del 15 de diciembre.

**NO MEDIDO:** los tiempos en prod. Con volumen parecido en una base de prueba, el avance y la bandeja tardan cerca de un
segundo cada uno. Y falta que Perla lo use: eso es R0 y cierra las tres.

---

## 4. Decisiones

**Cómo se decide** (Francisco, 2026-12-08): el dev en turno responde primero, con la recomendación
delante, y Edgar después **valida, negocia o impone**. Cada decisión lleva los dos tiempos. Las
respuestas se dieron en la [tarjeta de decisiones](https://claude.ai/artifact/1P8hcyDfCDpM6ZUWJFG58d); las de D-g a D-i, en la [del paso 4](https://claude.ai/artifact/LzWLA7Yix4ZssLfVt7fqe4).

| # | Decisión | Recomendación y por qué | Propuesta del dev | Edgar |
|---|---|---|---|---|
| **D-a** | ¿Qué es «un cliente»? | **La clave de Kepler; el RFC es evidencia, no identidad.** 2,590 de 3,700 (70 %) no tienen RFC propio: con el RFC como llave, siete de cada diez clientes no tendrían identidad | Francisco, 2026-12-08: **la clave de Kepler** (la recomendada) | ✅ **Validada**, Edgar, 2026-12-14 |
| **D-b** | ¿La app del vendedor sigue creando clientes sola? | **No: manda una solicitud de Alta de clientes con su ubicación.** Hoy hay 560 `V-…` sin clave de Kepler (150 en 90 días), y son justo los que están en el mapa | Francisco, 2026-12-08: **que mande solicitud de alta** (la recomendada) | ✅ **Validada**, Edgar, 2026-12-14 |
| **D-c** | ¿Qué hacemos con Wincaja? | **Fuera por ahora; se liga sólo por RFC y se publica su fecha.** La copia no se carga desde el 22-sep. Retirarla borraría una tabla (regla 5): eso se decide en `[ALC.10.5]`, no aquí | Francisco, 2026-12-08: **fuera por ahora** (la recomendada) | ✅ **Validada**, Edgar, 2026-12-14 |
| **D-d** | ¿Fase nueva o extensión? | **Extensión del anexo concentrador de ALC.** Es el mismo problema (el maestro de clientes) y ALC ya está 🔨 | — | ✅ Tomada (proceso), 2026-12-07 |
| **D-e** | Dueño, meta y fecha | Las bandejas del paso 4 caen en Crédito y Cobranza (D12 del concentrador). Faltaba **quién** responde por ALC.10, **qué %** de identidad limpia y **para cuándo** | Francisco, 2026-12-08: **Perla**; **100 % de las claves con C** (crédito) **y 96 % de las numéricas**; **al 2026-12-24** (ver abajo) | ✅ **Validada**, Edgar, 2026-12-14, **con la fecha sin mover**: la tarjeta le decía que el 24-dic no alcanza |
| **D-f** | ¿Se envían juntos `[ALC.10.2b]`, `[ALC.10.2f]` y `[ALC.10.2g]`? | **Sí, en un solo PR.** Los tres leen el mismo dato corregido y el de Cliente 360 no corre sin la migración del primero. ~~Las alertas de abandono suben de 81 a 256~~ ⚠️ Esta razón era falsa: las alertas bajan de 42 a 32 (§3.2, corregido después de validarse; la decisión no cambia) | Francisco, 2026-12-14: **los tres juntos** (la recomendada) | ✅ **Validada**, Edgar, 2026-12-14 |
| **D-g** | ¿Cuenta como resuelto lo que decide una persona? | **Sí, con dos reglas**: «no es duplicado» cuenta de inmediato; «es el mismo» cuenta para la clave que se queda, y la retirada sólo cuando deja de vender. El avance separa «Kepler ya lo dice» de «lo resolvió una persona», y si otra clave entra al mismo RFC el grupo vuelve a pendiente. Sin esto, 120 activos nunca salen de la lista: `v_customer_identity` sólo lee Kepler | Francisco, 2026-12-16: **sí, con esas dos reglas** (la recomendada) | ✅ **Validada**, Edgar, 2026-12-16 |
| **D-h** | ¿Cómo llegan las correcciones a Kepler, y quién lo construye? | **Las escribe la Suite**, apagado y primero una sucursal; lo construye la sesión de Francisco sobre `[ALC.7.1]` (aunque `[ALC.7.2]` es de Edgar) y Edgar corre el permiso `alc72_cambio_ficha_cliente.sql`. Si el viernes 2026-12-18 no está, las 67 claves con C se corrigen a mano en Kepler | Francisco, 2026-12-16: **la Suite las escribe; a mano si no hay permiso el 18** (Perla sí puede corregir en Kepler) | ✅ **Validada**, Edgar, 2026-12-16, **con quién construye**: la sesión de Francisco |
| **D-i** | ¿Qué acceso se le da a Perla? | **Las tres llaves, sólo a ella y no a su puesto** (`finanzas_operativo` lo comparten 8): `COMMERCIAL_ALTA_CLIENTES_KEPLER` (ver lo que no coincide), `COMMERCIAL_CUSTOMERS_CORREGIR` (corregir) y `COMMERCIAL_ALTA_CLIENTES` (decidir repetidos). Las 2 gestoras de Crédito y Cobranza la suplen: ya las tienen | Francisco, 2026-12-16: **las tres, sólo a ella** (la recomendada) | ✅ **Validada**, Edgar, 2026-12-16 |

**D-e, medido el 2026-12-08** (activos = venta U-D en 90 días, en sólo lectura):

| Grupo de clave | Activos | Limpios hoy | Meta | Faltan |
|---|---:|---:|---:|---:|
| Empieza con C | 352 | 274 (77.8 %) | 100 % | 78: 62 divergen entre bases, 13 comparten RFC, 2 en disputa, 1 interna |
| Numérica | 1,817 | 1,566 (86.2 %) | 96 % | ~179 de 251: 142 comparten RFC, 88 divergen, 19 en disputa, 2 internas |
| Otra forma | 40 | 20 | sin meta | queda declarado: la propuesta no las nombra |

- ⚠️ «Empieza con C» **casi** es crédito, no siempre: de esas 352, **305** tienen límite o plazo en
  alguna base y 47 no; y **26** claves numéricas sí tienen crédito. Se mide por la forma de la
  clave, como se propuso, y se declara.
- ⚠️ En la tarjeta la meta dice **98 %**, y la nota la parte en 100 % y 96 %. Partida da **96.6 %**
  de los dos grupos juntos, no 98 %. Se toma la partida (es la que dice a quién), y así la vio
  Edgar en la tarjeta al validarla.
- 78 + ~179 ≈ 257 clientes a resolver en 16 días. ~~En bandejas que todavía no existen~~ ⚠️ corregido en §3.3:
  existen casi todas. Con la fecha del 24-dic, el paso 4 pasa adelante del 3.
- ⚠️ **Al 2026-12-14 quedan 10 días y la fecha se validó sin cambio.** Es la fecha comprometida; que no
  alcanza está dicho antes de empezar, no después.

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

- [ ] 1. La métrica remedida, antes/después publicado (HOY: 84 %, 1,846 de 2,192; partida el 2026-12-08: C 77.8 %, numéricas 86.2 %)
- [ ] 2. Cada capa verificada o declarada NO MEDIDA — paso 1: C0 verificado en una base desechable y
      su SELECT medido en prod; las dos migraciones aplicadas en prod (comprobado el 2026-12-15)
- [ ] 3. Todo endpoint que escribe, ejercido contra base real (pasos 3 y 4)
- [x] 4. Toda compuerta nueva rota a propósito una vez — el candado del paso 1, rojo verificado
- [ ] 5. Primitivos en `libs/` o deuda con nombre — `[ALC.10.2]` (RFC desde `kdud`); `RFC_NORM` y
      `RFC_KIND` son SQL, el gemelo en TS es `validarRfc` (`[ALC.9]`); la venta por cliente sigue
      saliendo de un importer que rellena la clave (`[ALC.10.2c]`)
- [ ] 6. Tracker, `03_LOG_REVISIONES.md` y roadmap de `CLAUDE.md` al día
- [ ] 7. En prod

---

## 7. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-07 | Pedido del mapa y DENUE → medida la dispersión → «antes, ordenemos el relajo» → «sí, avanza». Escrito este anexo y construido el paso 1 (`[ALC.10.1]`): la vista, su candado con tres negativas (26 ✓ en una base desechable, rojo verificado) y su SELECT medido en prod en sólo lectura. **La migración no está aplicada en prod.** | Francisco + Claude |
| 2026-12-08 | Paso 1 enviado (PR #725). «Continuamos» → paso 2: inventario de quién lee el catálogo (§3.2) y primer arreglo, `[ALC.10.2b]`: `erp_customers` por la clave tal cual (351 sin nombre y 60 con el de otro → 0 y 0), con su puente a la venta y «Sin dato» donde no se puede repartir. Candado 13 ✓ con rojo verificado. Siete hallazgos más quedan con su item (`[ALC.10.2c]`–`[ALC.10.2g]`, y los nombres que cambian según la base en la bandeja de `[ALC.10.4]`). **Nada aplicado en prod.** | Francisco + Claude |
| 2026-12-08 | Francisco respondió las cuatro decisiones en la tarjeta (D-a, D-b, D-c como se recomendaron; D-e: Perla, 100 % de las claves con C y 96 % de las numéricas, al 24-dic) y fijó cómo se decide: **el dev en turno propone, Edgar valida, negocia o impone**. Medida la meta partida: C 77.8 % (274 de 352), numéricas 86.2 % (1,566 de 1,817). | Francisco + Claude |
| 2026-12-08 | «Arreglos menores»: `[ALC.10.2f]` (el nombre en los depósitos, el mismo cada vez) y `[ALC.10.2g]` (Cliente 360 encuentra la venta del ERP: 464 fichas cambian de etapa, simulado en prod), ambos 🧪 con su candado. De paso, la regla del RFC de `[ALC.10.2b]` no se cumplía (Kepler nunca deja el RFC nulo): corregida, 49 claves ganan su RFC. **Nada aplicado en prod.** | Francisco + Claude |
| 2026-12-14 | **Edgar validó las cinco decisiones** en la tarjeta (D-a, D-b, D-c, D-e y la nueva D-f, «los tres juntos»), sin notas y con la fecha del 24-dic igual. Sigue: enviar `[ALC.10.2b]`+`[ALC.10.2f]`+`[ALC.10.2g]` en un PR y empezar el paso 4 (bandejas) antes que el 3. | Edgar + Francisco + Claude |
| 2026-12-14 | Preparado el PR de 2b+2f+2g sobre el `main` del día. La revisión independiente encontró que Cliente 360 le habría dado a una ficha la venta de **dos personas con la misma clave** en sucursales distintas: corregido con `one_customer`. También el cruce de compras entre filas de Clientes 360 (ya estaba en prod). Las cuatro suites en verde (21, 13, 19 y 26) y la pantalla mirada (52 de 52). PR #784 fusionado el mismo día; falta aplicar la migración en prod. Medido en prod con la regla final: 437 fichas cambian de etapa. **Corregida una cifra falsa**: las alertas de abandono no suben de 81 a 256, bajan de 42 a 32. | Francisco + Claude |
| 2026-12-15 | Comprobado en prod: la migración `20261208144243` está aplicada y las alertas guardadas pasaron de 45 a 34. Francisco validó Clientes 360 con datos reales y se le avisó a Edgar, en una tarjeta aparte, de la cifra corregida. | Francisco + Claude |
| 2026-12-16 | «Avanzamos» → antes de programar el paso 4 se miró lo que ya había: las bandejas existen (Edgar, 9–14 dic) y lo que falta es el efecto. Medido el tamaño en prod y escrita la ficha (§3.3) con D-g, D-h y D-i. **Nada programado.** | Francisco + Claude |
| 2026-12-16 | Francisco aprobó las tres como se recomendaron y confirmó que Perla puede corregir en Kepler. Preparada la [tarjeta de Edgar](https://claude.ai/artifact/LzWLA7Yix4ZssLfVt7fqe4) para D-g, D-h y D-i. **Nada programado hasta su respuesta.** | Francisco + Claude |
| 2026-12-16 | Tarjeta «Ordenar clientes: tres decisiones para el paso 4». Francisco propuso en las tres y **Edgar validó D-g, D-h y D-i** como se propusieron, y dio por enterada la corrección: las bandejas sí existen (`[ALC.6.2]`, `[ALC.7.2]`, `[ALC.7.3]`) y se completan, no se hacen nuevas. Al 2026-12-15: C 275 de 353 (77.9 %), numéricas 1,614 de 1,869 (86.4 %); 0 decisiones de repetidos y 0 correcciones en la Suite. Plan en orden, cada entrega la usa Perla antes de abrir la siguiente: **R0** Perla entra con los 39 grupos que ya se ven (D-i) → **R1** lo resuelto cuenta (D-g) → **R2** repetidos en las 9 bases (39 → 126 grupos) → **R3** corregir desde el caso, el valor lo escoge la persona → **R4** escribir en Kepler, apagado y una sucursal primero (D-h y el permiso `alc72`). Fuera: 9 claves que parecen dos personas según la sucursal, en `[ALC.7.4]`. **NO MEDIDO:** si Perla ya tiene alguna de las tres llaves por persona, y si puede corregir en el Kepler de las nueve bases. | Edgar + Francisco + Claude |
| 2026-12-16 | Construidas **R1 y R2 juntas** (§3.4): la migración, el avance, la bandeja de las nueve bases y las pruebas. Van juntas porque separadas R1 sale mal: un grupo decidido con las dos claves que se veían en el concentrador nacería «falta decidir otra vez» si en las nueve bases tiene tres. Todo en local; **nada aplicado en prod**. | Francisco + Claude |
