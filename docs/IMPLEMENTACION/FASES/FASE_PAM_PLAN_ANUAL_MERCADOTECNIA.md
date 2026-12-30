<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — está en `docs/IMPLEMENTACION/FASES/FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.INDICE.md`, que NO se versiona.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Si falta, generalo con `npm run docs:indices`.

<!-- INDICE-AUTO:FIN -->
# Fase PAM — Plan anual de Mercadotecnia 2027 (el calendario comercial)

> El método que la gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).
> **Ficha completa** (con las 29 decisiones, lo medido y las pruebas): Claude Doc privado
> <https://claude.ai/artifact/LkRjGUewLqLaWBfcscxAFP>. **Maqueta** de las cinco pantallas:
> <https://claude.ai/artifact/FZ4uiE5DvMBBvAhx2pgwKi>. Las dos son privadas: Francisco las comparte.
> Aquí va lo que cabe en un repo público: sin montos, sin cuotas y sin nombres de proveedores.

```
OBJETIVO: que cada acción comercial de 2027 quede en la Suite con lo que provocó, para que Marketing
          decida la siguiente con ese resultado.
MÉTRICA:  acciones del año con su impacto medido — HOY: 0 (prod, 2026-12-16, sólo lectura: ni un acuerdo
          MKTN001 en Acuerdos, ni un intento de alta en 30 días) → META de R0: cada MKTN001 de enero de
          2027 en Acuerdos · META de la fase: toda acción con su resultado (R2) · fecha: por fijar (Francisco)
CAPA TOPE: C4
ÁREA:      Trade
DUEÑO:     Francisco (R0–R4); valida Edgar
ESTADO:    🔨 — R0 en curso; R1.1, el calendario del mes, en prod con #868 (2026-12-23); R1.2, el acuerdo nace en el calendario, en prod con #885 (2026-12-23), con su migración aplicada; R1.3, el plan del proveedor, con su ficha firmada: Edgar dio su «sí» el 2026-12-23; C0, la base, en prod con #902 (2026-12-24); C1, las reglas y el avance, en prod con #912 (2026-12-24); C2a, el servicio del plan, en prod con #916 (2026-12-24); C2b, la liga dentro de Acuerdos, en prod con #928 (2026-12-28); C3a, las pantallas Planes del año y Plan del proveedor, en prod con #930 (2026-12-29); C3b, lo de Acuerdos, en prod con #934 (2026-12-29); C4, carreras, escala y alto contraste medidos en una copia local (2026-12-29); faltan la llave en prod, el uso con su papel y el ensayo de enero; R1.4, TOP 52 y folleto, con su ficha en la fase (2026-12-29): Francisco contestó D53 a D62 y espera el «sí» de Edgar con D63 a D67
```

**Qué es y qué no.** El calendario es la columna vertebral de la gestión mercadológica: el termómetro de
ofertas y promociones. Dice qué se ofertó, remató, presentó o sembró, cuándo, con qué medio y con qué impacto
(incremento o sustitución de venta), y une lo que Mega Dulces necesita con la inversión que los proveedores
traen en sus planes anuales (el *push* y el *pull*). El folleto y el TOP 52 son partes, no el todo.

**Lo que ya existe lo construyó David, y desde el 2026-12-18 lo lleva Francisco de punta a punta**, porque
David dejó el proyecto. Se extiende, no se rehace: Acuerdos MKTN001 en prod
(`/mkt/acuerdos`, [`FASE_MKT_ANEXO_ACUERDOS_PROVEEDOR.md`](FASE_MKT_ANEXO_ACUERDOS_PROVEEDOR.md), `[MKT.32]`–`[MKT.71]`),
el Ranking ([`FASE_MKT_RANKING_PROMOCIONES.md`](FASE_MKT_RANKING_PROMOCIONES.md)), la medición de activaciones
([`FASE_MKT6_MEDICION_ACTIVACION.md`](FASE_MKT6_MEDICION_ACTIVACION.md)) y el plan maestro de Growth
([`FASE_G_GROWTH_CAMPANAS.md`](FASE_G_GROWTH_CAMPANAS.md), ⏸️). Esta fase no reabre G: toma de ella lo que el
plan anual necesita y lo dice item por item.

---

## 0. Ficha — antes de la primera línea de código

| | |
|---|---|
| **Acto** | Decidir la siguiente acción comercial sabiendo qué provocó cada una de las anteriores. |
| **Quién** | La jefatura de Marketing planea y autoriza (una cuenta) · las auxiliares registran (cuatro cuentas con el papel `marketing`, medido el 2026-12-17; la ficha decía tres) · Compras pone necesidades e inversión · Dirección consulta. En computadora, en oficina. |
| **Cuándo** | Cada semana, y una vez al año para armar el plan. Desde el 1 de enero de 2027 todo vive en la Suite: sin hoja de cálculo (D28). |
| **Tamaño** | Grande (§A.5): submódulo nuevo; cuatro papeles; maneja dinero (inversión del proveedor y cuota del folleto); no escribe en Kepler. |
| **Datos** | Ya existen: la venta diaria de Kepler por vista, la bitácora de precios, los códigos de promoción y el grupo del producto (`analytics.v_product_taxonomy`). Falta: qué acción fue, con qué propósito y por qué medio; eso lo agrega R1 al acuerdo. |
| **Heredado** | Acuerdos MKTN001, Ranking, Productos nuevos, Temporadas de Compras, Caducidades, Campañas de Presupuesto y el plan anual de Compras. |
| **Decisiones** | 29, todas contestadas por Francisco el 2026-12-17 (§4). |
| **Rebanadas** | R0 Acuerdos en la Suite y tres casos · R1 Registro · R2 Impacto · R3 Tejido · R4 Cobro y resultado al proveedor (§3). La primera que lo usa es la jefatura de Marketing. |
| **Pruebas** | Automáticas por regla, simulación de un año completo con acciones ficticias y simulacro con la jefatura antes de cada rebanada que escribe (§3, «Pruebas»). |
| **Firma de Edgar** | **Sí, el 2026-12-17**: está de acuerdo con la ficha y la maqueta. |

---

## 1. Qué problema resuelve

- **Nadie sabe qué provocó una acción.** Medido en prod el 2026-12-16 (30 días, sólo lectura): Marketing usa
  Sell-out casi a diario, pero Acuerdos, Incentivos y «quién vendió» están en cero; ni un intento de alta de un
  MKTN001. Las hojas MKTN001 se siguen llenando en computadora y firmando en papel.
- **Lo que dejó huella en Kepler no siempre se notó en la venta.** El 2026-12-17 se midieron a mano las ofertas,
  el TOP y el Aniversario de 2026: la mayoría de los productos del TOP estaban en el rango que pide la regla, y aun
  así no hay efecto visible en la venta. Sin el registro de la acción no se puede separar el incremento de la
  sustitución. Las cifras están en la ficha.
- **Dirección ya pidió el indicador:** «venta incremental de productos o marcas intervenidas».
- **El TOP, el folleto y los eventos** quedaron fuera del calendario de Compras y sin dueño en el sistema.

---

## 2. Qué NO incluye

- **Predecir** el resultado de una acción: se mide lo que pasó.
- **Bajar métricas de redes sociales.**
- **Escribir en Kepler.** La oferta se sigue dando de alta en Kepler como hoy; la Suite la registra y la mide.
- **Diseñar el folleto** ni el flyer del TOP.
- **Pagar a capitanes** ni incentivos de venta.
- **Cambiar las temporadas de Compras**: se leen (D20).
- **Rehacer Acuerdos.** R1 lo extiende; no nace un segundo registro de acuerdos (ley 9).

---

## 3. Las rebanadas y sus capas

Cada rebanada recorre C0 → C4, delgada y verificada, antes de abrir la siguiente.

### R0 · Acuerdos en la Suite y tres casos — sin código

**Al terminar se puede:** mandar la carta 2027 que pide el plan anual del proveedor; tener cada MKTN001 de 2027
en Acuerdos desde el primer día; y ver, medidas a mano, tres acciones de 2026 (un evento, una oferta y un producto
nuevo). El TOP y el folleto se anotan en el mismo acuerdo hasta que R1 les dé su lugar.
**Se cierra cuando:** la jefatura reconoce los tres resultados y cada MKTN001 de enero de 2027 está en Acuerdos.

| # | Item | Estado | Verificado contra |
|---|---|---|---|
| PAM.0.1 | **La jefatura de Marketing tiene la llave de Acuerdos** (`MKT_AGREEMENTS_GESTIONAR` y `_VER`) | ✅ 2026-12-17 | Prod, sólo lectura, verificada por `system_identifier`: `jefe_marketing` y `marketing` con las dos llaves en `true`; las cinco cuentas entraron después del reparto (2026-10-01 y 2026-10-21), así que su sesión ya la trae |
| PAM.0.2 | **Carta 2027 a proveedores**, que pide su plan anual y explica TOP 52, folleto y eventos | 🔨 borrador | Faltan las fechas y los montos 2027 (Francisco) antes de mandarla; D1–D7 y D21–D23 |
| PAM.0.3 | **Cada MKTN001 de 2027 en Acuerdos**, capturado por Marketing con la pantalla que ya existe | ⬜ | Conteo en prod de los acuerdos de enero contra las hojas MKTN001 de enero |
| PAM.0.4 | **Tres acciones de 2026 medidas a mano** (evento, oferta, producto nuevo) | 🔨 medidas el 2026-12-17 | Falta que la jefatura reconozca los resultados |
| PAM.0.5 | **Recibir lo que deja David en Mercadotecnia.** Medido el 2026-12-18: no deja PRs abiertos ni ramas de MKT; su último PR de MKT es el #697, fusionado el 2026-12-04. Sus documentos siguen diciendo «en local» en `[MKT.32]`–`[MKT.42]`, que entraron con ese PR. Nunca se hicieron `[MKT.33]`, `[MKT.34]`, `[MKT.36]`, `[MKT.39]`, `[MKT.43]` ni `[MKT.44]`: PAM los toma en R2 y R4 | ✅ 2026-12-18 | Los documentos de MKT, G y `[MKT.6]`, el tracker y la fila de G en el roadmap ya dicen lo que hay en prod. Medido ese día, en sólo lectura: el commit que sirve prod (`798ffc967`, que contiene el #697), las nueve migraciones de MKT en el ledger y las filas de sus tablas |

### R1 · Registro

**Al terminar se puede:** ver el año y el mes de Mercadotecnia sobre las temporadas que confirma Compras; abrir
cada acuerdo desde el calendario, a partir del plan del proveedor, dentro de una campaña o como oportunidad con su
motivo, con su actividad del catálogo, su medio y si es *push* o *pull*; apartar TOP y folleto con sus avisos;
armar el aviso a sucursales; y cargar el plan anual de cada proveedor (de febrero a enero) con su avance:
comprometido, contratado, ejecutado y cobrado. **Se cierra cuando:** pasa un mes sin acciones «sin explicar».

Este es el modelo del 2026-12-20 («todo converge en el calendario»), validado por Edgar en la ficha: el plan del
proveedor pasa de R3 a R1 y la propuesta de acciones detectadas en Kepler pasa de R1 a R2.

**Orden de entrega.** R1 se entrega en tramos, cada uno de C0 a C4, y la jefatura usa cada tramo antes de abrir
el siguiente. Francisco pidió empezar por la plataforma de trabajo del jefe de Marketing (2026-12-21).

| Tramo | Al terminar se puede | Toca la base |
|---|---|---|
| **R1.1 · Calendario del mes** | Ver en un mes qué corre, qué arranca y qué espera mano, sobre las temporadas de Compras | No |
| R1.2 · El acuerdo nace en el calendario | Abrir un acuerdo desde un día, con su campaña u oportunidad, actividad, medio y *push*/*pull* | Sí, columnas nuevas en el acuerdo (PAM.1.1) |
| R1.3 · Plan del proveedor | Cargar el plan de febrero a enero y ver lo comprometido, lo firmado y lo cumplido; en prod antes de que lleguen los planes, a fines de enero de 2027 | Sí, tablas nuevas y la liga en el acuerdo (PAM.1.7) |
| R1.4 · TOP 52 y folleto | Apartar lugares con su cupo, y que dos personas no tomen el último; en prod antes del lunes 1 de febrero, por la feria | Sí, tablas nuevas de lugares, reglas y excepciones, y la llave de la jefatura para autorizar (PAM.1.8) |
| R1.5 · Aviso a sucursales | Armar el aviso desde el acuerdo, que hoy se escribe en Excel | Sí |

#### R1.1 · Calendario del mes — la ficha

| | |
|---|---|
| **Acto** | Ver en un mes qué corre, qué arranca y qué espera mano en Mercadotecnia. |
| **Quién** | La jefatura de Marketing (una cuenta) y las auxiliares (cuatro), en computadora, en oficina. Medido en prod el 2026-12-21, últimos 30 días: la jefatura entró 20 días, sobre todo a Sell-out y a Temporadas; Acuerdos tiene cero filas. |
| **Cuándo** | Desde el lunes 4 de enero de 2027, cuando entren los primeros MKTN001 de R0. |
| **Tamaño** | Mediano dentro de la fase grande firmada (§A.5): lo usan dos papeles; sólo lee; no escribe ni cambia una regla o un dato que otra pieza lea; no muestra montos. La lectura de Acuerdos suma un campo (abajo). |
| **Datos** | Los acuerdos, por la lectura de Acuerdos que ya existe, con su alcance: a quien gestiona le llega el monto, pero aquí no se pinta. La lectura suma un campo, `closed_on`: el día (de México) en que se cerró el acuerdo, sacado de `closed_at`, que ya existe; es el fin de un «hasta agotar». Las temporadas, por la lectura de Temporadas de Compras que ya existe: las siete de 2027 están confirmadas desde el 2026-12-20, y las dos cuentas de Marketing tienen la llave de verlas (medido el 2026-12-21). Nada nuevo en la base. |
| **Heredado** | La bandeja, el expediente y la alta de Acuerdos; Temporadas de Compras; la entrada de `/mkt`, que hoy abre en Ranking. |
| **Decisiones** | Ninguna nueva de negocio (usa D20). De proceso, anunciada: `/mkt` abre en el calendario para quien gestiona acuerdos; quien sólo ve sigue entrando a Ranking. |
| **Pruebas** | Unitarias de «vigente en el día» (hasta agotar abierto y cerrado, cancelada con y sin fin, cerrada, cruza de mes, temporada de un día); de cada cifra contra sus renglones; del día de cierre en la hora de México; la pantalla con la cuenta de la jefatura, a 1440 y a 390 px, en claro y en oscuro. |

**Ficha de pantalla** (tipo `tablero`: «¿cómo vamos este mes y dónde meto la mano?»):

1. **Ve, en orden:** cuatro cifras: corren y arrancan en el mes (cada una con la del mes anterior al lado),
   borradores y esperando al proveedor (de cualquier mes); el mes de lunes a domingo, con la franja de cada
   temporada y, en cada día, cuántos corren y qué arranca o termina, en palabras; y el día elegido, con sus
   acuerdos.
2. **No ve:** montos (su base se declara en R4); campañas, TOP, folleto y plan del proveedor, que llegan en R1.2
   a R1.4; los acuerdos cancelados, a un clic con su conteo. Un «hasta agotar» cerrado corre hasta el día en que
   se cerró; uno abierto se dibuja hasta hoy, porque lo que sigue no se sabe, y se declara con su conteo.
3. **Alcance:** cada cifra y cada día abren sus acuerdos en la tabla de abajo (con orden por columna, total y
   búsqueda por folio o proveedor); desde Borradores y Esperando, la bandeja de Acuerdos con su pestaña puesta
   (sólo ahí cuentan lo mismo: corren y arrancan son del mes y la bandeja cuenta todo); Esperando trae los días
   que lleva, lo más viejo arriba; cada acuerdo abre su expediente; el mes, la vista y la búsqueda viven en la
   dirección; el mes se recorre con teclado (flechas, Inicio, Fin, AvPág y RePág), con los atajos escritos en
   pantalla. Sin exportar: nadie concilia ni firma con esta tabla.
4. **Ligas:** viene de Temporadas (Compras) y de Acuerdos; «Nuevo acuerdo» abre la alta con la fecha del día.
5. **Le toca:** sí; es la casa de Mercadotecnia. Lo pendiente se resuelve en la bandeja de Acuerdos, no aquí.

**Archivos:** `apps/view/src/app/modules/comercial/mkt-calendario.ts` (lo que se dibuja, puro, con su prueba) ·
`apps/view/src/app/modules/comercial/pages/mkt-calendario.component.ts` (con su prueba) · la ruta en
`app.routes.ts` · la entrada del menú en `layout.component.ts` y `authz-tree.ts` · el inicio de `/mkt` en
`permission.guard.ts` · la pestaña por dirección en `mkt-acuerdos.component.ts` · la fecha del día en
`mkt-acuerdo-alta.component.ts` (las dos ligas, con su prueba aparte en `mkt-calendario.ligas.spec.ts`) · el tipo
en `scripts/tipos-de-pantalla.json` · el día de cierre en la lectura de Acuerdos: `promo-agreements.service.ts` y
`promo-agreements.mapper.ts` de `libs/commercial`, con su prueba aparte en `promo-agreements.mapper.cierre.spec.ts`,
y el campo en el tipo de la vista.

**Deuda con nombre:** la lectura de Acuerdos trae todos los acuerdos y el calendario recorta el mes. El filtro
por rango en el servidor entra antes de que la lectura pase de 2,000 acuerdos.

#### R1.2 · El acuerdo nace en el calendario — la ficha

| | |
|---|---|
| **Acto** | Registrar, al dar de alta un acuerdo, de dónde nace y qué acción es: plan del proveedor, campaña u oportunidad con su motivo; la activación del catálogo; si mueve al canal, al consumidor o en el piso; y con qué medios se anuncia. |
| **Quién** | Las auxiliares registran (cuatro cuentas con el papel `marketing`) y la jefatura revisa y autoriza (una cuenta, `jefe_marketing`), en computadora, en oficina. Dirección da de alta las campañas del año en Presupuesto › Campañas, que ya existe (D33). |
| **Cuándo** | Cada vez que se negocia un MKTN001. Lo capturado desde el 4 de enero de 2027 con la pantalla de hoy se clasifica después con una acción aparte. Salió a prod el 2026-12-23 con #885: no toca el alcance del inventario, así que la veda no la frena (el 5 de enero no sale nada de ningún módulo). |
| **Tamaño** | Mediano dentro de la fase grande firmada (§A.5): lo usan dos papeles; escribe; cambia el acuerdo, que ya leen el calendario, la bandeja, el expediente, la vista de la sucursal, la conciliación de sell-out, el Ranking y los acuerdos de Compras. No es un submódulo nuevo ni escribe en Kepler. Necesita el «sí» de Edgar antes del código. |
| **Datos** | **Ya existe:** el acuerdo (`commercial.promo_agreements`). Su carátula se escribe en `crear` y `editarBorrador` (las dos por `carátula()`); el estado, en `autorizar`, `terminar` (cerrar, no cumplió, cancelar) y `descartarBorrador`. Las campañas de Presupuesto (`budget.campaigns`, D19) no tienen filas en prod (medido el 2026-12-20), sólo las da de alta quien tiene `PRESUPUESTOS_GESTIONAR` y pueden no tener fechas. Mercadotecnia las lee por una vista que publica Presupuesto (`budget.v_campaign_options`, con `security_invoker` y sin el presupuesto), no por su tabla (ley 7). Las temporadas ya las lee R1.1. **Nuevo:** tres listas cortas con dueño, la jefatura, cada una en su tabla para que una referencia no apunte a la lista equivocada: activaciones con su «mueve» de origen (D8, D24, D25 y D36), medios (D35) y motivos de oportunidad (D30 y D34), sembradas con lo firmado. Al acuerdo se le agregan: de dónde nace, la campaña, el motivo y su nota, la activación, el «mueve», «sin medios» y quién clasificó y cuándo; los medios van en una tabla por acuerdo. **La temporada no se guarda:** sale de las fechas («la toma de sus fechas», en la maqueta); si un acuerdo cruza dos, se ven las dos; si Compras mueve sus fechas, la temporada lo sigue. |
| **Heredado** | Alta, expediente, bandeja y vista de sucursal de Acuerdos; Calendario del mes (R1.1); Campañas de Presupuesto. |
| **Decisiones** | De negocio: D33 a D36, contestadas por Francisco el 2026-12-23. De Edgar, con su «sí»: D37 a D39 (§4). De proceso, anunciadas: la temporada sale de las fechas; el alta y la edición no aceptan una campaña cerrada, y «Clasificar» sí, porque lo de antes pudo correr en una campaña que ya terminó; la sucursal no ve nada nuevo (D18); el calendario pinta las campañas con fechas y lista aparte las que no las tienen; los acuerdos «sin clasificar» se cuentan y se ven a un clic, nunca como cero. |
| **Pruebas** | Abajo. El valor esperado sale de casos armados a mano, no del código. |

**Cómo queda el acuerdo**

| Campo | Valores | Regla |
|---|---|---|
| Nace de | plan del proveedor · campaña · oportunidad | obligatorio al dar de alta, al editar un borrador y al autorizar |
| Campaña | una campaña de Presupuesto | obligatoria si nace de una campaña; opcional si nace del plan del proveedor (un acuerdo del plan puede correr dentro de una campaña); no va con oportunidad. En el alta y la edición, no cerrada |
| Motivo de oportunidad | lista corta y una nota | obligatorio si nace como oportunidad |
| Activación | catálogo de la carta (D8), sólo las activas; una que se desactive conserva su nombre en lo viejo | obligatoria |
| Mueve | push (al canal) · pull (al consumidor) · piso de venta · push y pull (D36) | se llena solo con la activación (D24) y se puede cambiar; las de «cualquiera de las dos vías» lo piden |
| Medios | uno o varios, o «sin medios» | uno de los dos, nunca vacío |
| Quién y cuándo lo clasificó | usuario y hora | lo pone el servidor; cambia sólo si cambia la clasificación, no si se corrige la mecánica |

El plan del proveedor todavía no existe como dato (llega en R1.3): en R1.2 «nace del plan del proveedor» es la
marca, y R1.3 lo liga al plan del año. Los acuerdos de enero de 2027 todavía van contra los planes que los
proveedores mandaron en diciembre de 2025.

**Por dónde pasa cada camino que escribe**

| Camino | Qué cambia |
|---|---|
| `crear` | exige la clasificación y escribe acuerdo y medios en la misma transacción |
| `editarBorrador` | igual; recibe al usuario para saber quién cambió la clasificación |
| `autorizar` | no autoriza un borrador sin clasificar, también los de antes de R1.2 (D37) |
| `clasificar` (nuevo) | sólo uno sin clasificación, en `autorizado`, `vigente`, `cerrado` o `no_cumplio`; nunca cancelado ni descartado (D38). Bloquea el acuerdo (`leerParaCiclo`, `FOR UPDATE`), revisa, guarda acuerdo y medios, y confirma todo junto. Si ya está clasificado, 409 sin tocar autor ni hora |
| `terminar`, `descartarBorrador` | sin cambio; se serializan con `clasificar` por el mismo bloqueo |

**Las listas, sembradas con lo firmado**

- **Activaciones (D8, D24, D25 y D36), con su «mueve»:** al canal (push): sembrado en RD Detalle, concurso de
  fuerza de ventas, plática Coffee Break, combo changarrero y combo de mayoreo · al consumidor (pull): TOP 52,
  folleto, reel patrocinado, rifa, remate, eventos magistrales, eventos de temporalidad, degustación y precio bajo
  sin apoyo · en el piso de venta: capitanía de marca, cabecera, roba espacios, exhibición adicional y combo en
  punto de venta · push y pull: introducción de producto nuevo.
- **Medios (D35):** flyer del TOP, folleto, reel, WhatsApp y punto de venta. Los demás medios del plan anual los
  pide la jefatura.
- **Motivos de oportunidad (D30 y D34):** sobrexistencia, caducidad, producto nuevo y baja rotación.

**Ficha de pantalla**

*Alta del acuerdo* (`/mkt/acuerdos/nueva`, tipo `captura`; se abre desde un día o desde una campaña del calendario):

1. **Ve, en orden:** lo que ya pide hoy (proveedor, fechas, mecánica…) y, junto a las fechas, el bloque «En el
   plan del año»: nace de, campaña o motivo, activación, mueve y medios. La campaña llega puesta si se abrió desde
   ella; la fecha, si se abrió desde un día.
2. **No ve:** el TOP y el folleto como lugares (R1.4), el plan del proveedor como avance (R1.3), montos de la
   campaña.
3. **Alcance:** las listas se buscan por nombre; la activación sugiere el «mueve»; con teclado de punta a punta.
4. **Ligas:** viene del calendario (día o campaña); va al expediente.
5. **Le toca:** sí; es donde nace el acuerdo.

*Expediente del acuerdo* (`/mkt/acuerdos/:id`, tipo `detalle`): suma el bloque «En el plan del año» (temporada,
que sale de las fechas; nace de; activación; mueve; medios). Si el acuerdo no está clasificado, el bloque dice
«Sin clasificar» y ofrece «Clasificar»; en un borrador, «Autorizar» dice que falta clasificarlo.

*Calendario del mes* (`/mkt/calendario`, tipo `tablero`): las campañas con fechas se pintan como franja junto a
las temporadas, y las que no tienen fechas se listan debajo; la tabla del día suma activación, nace de y mueve;
una cifra «Sin clasificar» abre esos acuerdos; «Nuevo acuerdo» desde una campaña la deja puesta.

**Lecturas que cambian:** la lista (resumen) y el expediente traen los campos nuevos; los medios se agregan por
acuerdo, sin multiplicar renglones; la vista de la sucursal no cambia. El endpoint de las listas se registra
antes de `@Get(':id')`.

**Pruebas**

- *Dominio (unitarias):* nace de campaña sin campaña, frena; oportunidad sin motivo, frena; oportunidad con
  campaña, frena; campaña cerrada en el alta, frena, y en «Clasificar», pasa; activación inactiva, frena; medios y
  «sin medios» a la vez, o ninguno de los dos, frena; el «mueve» sale de la activación y se puede cambiar; una de
  «push y pull» lo pide; autorizar un borrador sin clasificar, frena; clasificar uno ya clasificado, cancelado o
  descartado, frena; no cumplió, pasa.
- *Contra base real, con el rol de la app y el payload de la pantalla (ley 6):* alta completa; la campaña de otro
  tenant no se ve ni se liga; falla el segundo medio y no queda el acuerdo; repetir «Clasificar» da 409 sin
  cambiar autor ni hora; dos personas clasifican a la vez, entra una; clasificar mientras otro cancela, se
  serializan; correr la migración dos veces deja lo mismo.
- *Las pruebas que ya existen:* `promo-agreements.it.spec.ts` da de alta acuerdos sin clasificación, así que su
  ayudante de alta tiene que traerla, sin cambiar ningún caso. Es una prueba de `main`: Francisco dio el permiso el
  2026-12-23.
- *Pantalla:* alta desde un día y desde una campaña, expediente, «Clasificar» y calendario con campañas, con la
  cuenta de una auxiliar y la de la jefatura, a 1440 y a 390 px, en claro y en oscuro.
- *Ensayo:* una auxiliar da de alta un acuerdo real del mes y clasifica uno de enero antes de anunciarlo.

**Archivos (estimado):** una migración generada, idempotente paso por paso (tres listas, columnas en el acuerdo,
medios por acuerdo y la vista de campañas, con `tenant_id`, auditoría y RLS) · las reglas puras con su prueba en
`libs/commercial` · `promo-agreements.service.ts` (alta, edición, autorizar, clasificar y listas), su
controlador y el mapper, con pruebas aparte · el ayudante de alta de `promo-agreements.it.spec.ts` · el servicio
de la vista · la alta, el expediente y el calendario de la vista, con pruebas aparte.

**Deuda con nombre:** la jefatura edita las listas desde la Suite cuando exista su llave (PAM.1.3); hasta
entonces, un cambio lo pide la jefatura y entra con migración (D39). Repetir el alta crea otro borrador (ya pasaba
antes de R1.2): se descarta a mano, y la llave de idempotencia del alta queda como deuda de Acuerdos.

**Revisión del plan:** Codex lo criticó en sólo lectura el 2026-12-23 (once hallazgos). Los que cambiaron la
ficha se comprobaron en el código: `autorizar` no pasaba por la carátula, existe el estado `no_cumplio`, la prueba
de integración da de alta sin los campos nuevos y la sucursal lee acuerdos por `listarPorSucursal`.

#### R1.3 · Plan del proveedor — la ficha

| | |
|---|---|
| **Acto** | Registrar el plan que cada proveedor compromete con Mega Dulces para su año, de febrero a enero: mes por mes, qué actividad, en qué temporada o campaña, en qué canal y con cuánto. Y ver, renglón por renglón, cuánto de eso ya se firmó con acuerdos MKTN001 y cuánto ya cumplió el proveedor. |
| **Quién** | Las auxiliares (`marketing`) capturan el plan con lo que manda el proveedor o con lo que se acuerda en la feria. La jefatura (`jefe_marketing`) lo revisa y lo marca como comprometido. Dirección lo consulta. El proveedor no entra a la Suite: recibe su estado de inversión en R4. En computadora, en la oficina y en la feria. |
| **Cuándo** | La carta 2027 sale antes del 4 de enero y le pide al proveedor su plan; la fecha límite que propone, el viernes 29 de enero, se confirma en la carta. En la feria del 8 al 12 de febrero se revisa y se firman los acuerdos. Durante el año, cada MKTN001 que nace del plan se liga a su renglón, y en la feria de julio se da seguimiento. **Tiene que estar en prod antes del 29 de enero**, para capturar cada plan conforme llega. |
| **Tamaño** | **Grande** por la cuenta (§A.5): lo usan dos papeles y Dirección lo consulta; escribe y maneja dinero; cambia el acuerdo, que ya leen el calendario, la bandeja y el expediente; y es una pantalla nueva, «Planes». No escribe en Kepler ni se usa en un evento con gente a la vez, así que no lleva veda. Por ser grande, todas sus decisiones se firman antes del código y se simula a escala del año. Edgar dio su «sí» el 2026-12-23. |
| **Datos** | **Ya existe:** el acuerdo (`commercial.promo_agreements`). Desde R1.2 dice si nace del plan del proveedor, pero sólo como marca. Su proveedor del catálogo (`supplier_id`) es opcional, porque hay marcas fuera del catálogo. Su `monto` queda vacío si no se pactó y es antes de IVA (D41; la pantalla lo dice desde #891). **Cerrar** un acuerdo quiere decir que el proveedor cumplió y hay prueba: nota de crédito, cajas o pago; la evidencia de que la acción corrió en cada sucursal se lleva aparte, por canal. Un acuerdo puede correr en varios canales y sucursales. El Plan de trabajo de Compras (PQ.3.11) no tiene tabla propia: es la reunión `work_plan` del año, en Citas, con acuerdos de texto por área; no tiene montos, meses ni productos, va en año de calendario, por la clave de Kepler del proveedor, y tiene dueño y llaves de Compras. **Nuevo:** el plan del proveedor, sus renglones, su evidencia, la liga del acuerdo a un renglón, una vista del avance para Compras y una llave para la jefatura (abajo). |
| **Heredado** | Alta, expediente y bandeja de Acuerdos; la clasificación de R1.2 y sus activaciones; el calendario del mes (R1.1); las campañas de Presupuesto (`budget.v_campaign_options`); las temporadas de Compras; la validación de archivos de Acuerdos. El Plan de trabajo de Compras no se toca. |
| **Decisiones** | De negocio: D42 a D47 y D50 a D52, contestadas por Francisco el 2026-12-23 con la recomendación; D41, contestada antes y en prod con #891. De Edgar, firmadas con su «sí» el 2026-12-23: D40, D48 y D49, con la recomendación (§4). De proceso, anunciadas: abajo. |
| **Pruebas** | Abajo. El valor esperado sale de casos armados a mano y de un plan real del año anterior sumado a mano, no del código. |

**Lo nuevo**

- **El plan del proveedor:** uno vigente por proveedor del catálogo y por año; un plan cancelado no ocupa el lugar.
  Estados: borrador → comprometido → cerrado; se cancela con motivo sólo si no tiene acuerdos firmados ligados.
  Guarda quién lo comprometió, cuándo y la evidencia de que el proveedor lo aceptó (su correo). Lleva versión,
  para que dos personas no se pisen al capturar el borrador. «Plan 2027» va de febrero de 2027 a enero de 2028 (D45).
- **Sus renglones:** el mes, uno de los doce del año del plan; la temporada o la campaña, opcional; la activación;
  el canal (punto de venta, RD y vecinal, mayoreo o todos), que es descriptivo y no se compara con los canales del
  acuerdo (D46); el tipo de apoyo (dinero, producto o promocional); una descripción, y **el valor en pesos antes de
  IVA**. El producto se valora a su costo de compra y el promocional al valor de su factura (D42); el producto se
  describe con su valor, sin la cantidad como número (D43). Un renglón se cancela con motivo sólo si no tiene
  acuerdos firmados.
- **En el acuerdo:** la liga a un renglón. Cada acuerdo va completo a un solo renglón, que elige la persona (D51);
  varios acuerdos pueden ir contra el mismo.
- **Una vista del avance** para que Compras la lea después, con conteos y porcentajes, sin montos. Los montos sólo
  los entrega la API de Mercadotecnia a quien tiene la llave de gestionar Acuerdos.
- **En la base:** las tablas llevan `tenant_id`, auditoría y RLS, con GRANT a `app_runtime`; el índice único va con
  `tenant_id`; la migración se genera y es idempotente paso por paso.

**A qué plan y renglón va un acuerdo**

- El año del plan sale de la **fecha de inicio** del acuerdo, siempre, también en «hasta agotar» o si cruza de
  enero a febrero.
- El renglón lo elige la persona, y el monto completo cuenta ahí. Si el mes del renglón no es el del inicio, la
  pantalla avisa sin frenar.
- Un acuerdo que nace del plan trae el proveedor del catálogo, en el alta, en la edición y al clasificar (D50). Si
  el proveedor tiene plan comprometido para la fecha de inicio, la liga es obligatoria; sin plan, queda «del plan,
  sin renglón» hasta ligarse (D44).

**Cómo se cuenta el avance (D49)**

| Cifra | Qué suma | Qué no entra |
|---|---|---|
| Comprometido | El valor de los renglones del plan comprometido. Un plan cerrado conserva su comprometido | Los renglones cancelados. Un plan en borrador se ve aparte, «por comprometer» |
| Firmado | El monto de los acuerdos ligados autorizados, vigentes o cerrados | Borradores y cancelados. Los acuerdos sin monto se cuentan aparte, nunca como cero |
| Cumplido por el proveedor | Lo de los acuerdos cerrados: los que tienen prueba de nota de crédito, cajas o pago | — |
| No cumplió | Aparte, el monto de los cerrados como «no cumplió» | No entra en firmado ni en cumplido |
| Ejecutado en sucursal y cobrado cuadrado | No en R1.3: el primero llega en R2 y el segundo en R4. R1 decía «ejecutado y cobrado»: es un recorte y queda por escrito | — |

También se ven, a un clic, los acuerdos que nacen del plan y no tienen renglón. **Choque de nombres:** la bandeja
de Acuerdos llama hoy «Comprometido» a la suma de lo autorizado y lo vigente, que aquí es «firmado». R1.3 la
renombra a «Firmado», para que «Comprometido» sea sólo lo del plan. Va con D49.

**Por dónde pasa cada camino que escribe**

Todos los caminos que tocan un plan toman primero el mismo candado, por proveedor y año, así no chocan aunque el
plan todavía no exista. El orden de bloqueo es candado → plan → renglón → acuerdo.

| Camino | Qué hace |
|---|---|
| `crearPlan` | Abre el borrador; si ya hay uno vigente para ese proveedor y año, devuelve ése, aunque dos personas lo creen a la vez |
| `guardarRenglones` | Sólo en borrador; agrega, cambia y quita renglones en una transacción; si otra persona guardó antes, «otra persona cambió este plan: recarga» |
| `comprometer` | De borrador a comprometido, con la llave de la jefatura (D48); exige al menos un renglón y la evidencia; si ya estaba comprometido, no cambia quién ni cuándo |
| `ajustar` | En un plan comprometido, con la llave de la jefatura: agrega un renglón o cancela uno sin firmados, con motivo (D47); la evidencia es opcional (D52); lleva llave de idempotencia, así que repetirlo no duplica |
| `cerrar`, `cancelar` | Con la llave de la jefatura; se cierra al terminar el año; sólo se cancela un plan sin acuerdos firmados |
| `crear`, `editarBorrador` del acuerdo | Si nace del plan, exigen el proveedor del catálogo y, si hay plan comprometido para su fecha de inicio, el renglón. Al editar se revisa otra vez: si cambian proveedor, fecha u origen y la liga ya no corresponde, frena |
| `autorizar` | Revisa lo mismo: un borrador anterior al compromiso del plan no se autoriza sin renglón |
| `clasificar` (R1.2) | Si se clasifica como «plan del proveedor» y hay plan comprometido, pide el renglón en la misma transacción |
| `ligarAlPlan` (nuevo) | Para los acuerdos del plan que quedaron sin renglón; repetir la misma liga no hace nada; cambiarla da 409 |
| `corregirLiga` (nuevo) | La jefatura cambia el renglón de un acuerdo, con motivo; queda quién, cuándo y por qué |
| `terminar` (cancelar, no cumplió), `descartarBorrador` | La liga se conserva para el historial, pero sale del firmado según la tabla de arriba |

**Ficha de pantalla**

*Planes del año* (`/mkt/planes`, tipo `bandeja`):

1. **Ve, en orden:** la tira (comprometido, firmado y cumplido del año, y cuántos acuerdos del plan no tienen
   renglón); los planes en borrador que esperan a la jefatura; los comprometidos, del menor al mayor avance firmado.
2. **No ve:** lo ejecutado en sucursal (R2) ni lo cobrado (R4); tampoco a qué proveedores se les mandó carta y no
   han contestado: la Suite no lo sabe y se dice NO MEDIDO.
3. **Alcance:** búsqueda por nombre o clave del proveedor, el año en la dirección, orden en cada columna y total al pie.
4. **Ligas:** cada plan abre su detalle; el firmado de cada fila abre sus acuerdos con el filtro puesto.
5. **Le toca:** sí; el Plan de trabajo sigue en Compras.

*Plan del proveedor* (`/mkt/planes/:id`, tipo `detalle`; en borrador, ahí se capturan los renglones):

1. **Ve:** proveedor, año, estado y su tira; los renglones por mes con su avance y sus acuerdos; una sola acción
   primaria según el estado: «Marcar comprometido» en borrador (jefatura) o «Nuevo acuerdo» desde un renglón
   comprometido.
2. **No ve:** montos ni la evidencia del proveedor, si sólo tiene la llave de ver Acuerdos; ve conteos.
3. **Alcance:** renglones por mes; captura en tabla con teclado.
4. **Ligas:** cada acuerdo abre su expediente; «Nuevo acuerdo» abre la alta con proveedor, origen y renglón puestos.
5. **Le toca:** sí.

**En otras pantallas:** la alta del acuerdo pide el renglón al elegir «plan del proveedor»; el expediente dice «A
cuenta de su plan 2027», con el mes y la actividad, y lleva al plan; la bandeja de Acuerdos dice «Firmado» donde
hoy dice «Comprometido» (con D49); el calendario del mes no cambia.

**Pruebas**

- *Dominio (unitarias):* frenan un renglón sin valor, en cero o negativo; un mes fuera del año; comprometer sin
  renglones o sin evidencia; editar un renglón comprometido; cancelar un renglón o un plan con acuerdos firmados;
  un acuerdo del plan sin proveedor del catálogo; un acuerdo del plan sin renglón cuando hay plan comprometido (en
  el alta, la edición, autorizar y clasificar); un renglón de otro proveedor, de otro año o cancelado; una edición
  que deja la liga sin sentido. El año sale de la fecha de inicio, también en «hasta agotar» y cruzando de enero a
  febrero. El avance no cuenta borradores, cancelados ni «no cumplió» en firmado; cumplido cuenta sólo lo cerrado;
  lo que no tiene monto va aparte y nunca suma cero; un plan cerrado conserva su comprometido.
- *Contra base real, con el rol de la app y lo que manda la pantalla (ley 6):* dos `crearPlan` a la vez dejan uno;
  si dos personas guardan el borrador, la segunda recibe «recarga»; repetir `ajustar` no duplica; ligar mientras
  otro cancela el renglón se serializa; comprometer mientras se autoriza un acuerdo sin renglón se serializa; otro
  tenant no ve nada; si falla un renglón no queda ninguno; correr la migración dos veces deja lo mismo.
- *Cuadre (ley 4):* la suma del plan es la de sus renglones; el firmado se recorre acuerdo por acuerdo y no se
  multiplica por los canales del acuerdo; testigo: un plan real del año anterior, capturado en una copia local y
  sumado a mano.
- *Escala:* setenta planes sintéticos de treinta y seis renglones en una copia local; se mide el tiempo de la
  bandeja y del detalle.
- *Las pruebas que ya existen:* la de la bandeja de Acuerdos (`mkt-acuerdos.component.spec.ts`) lee «Comprometido».
  Es una prueba de `main`: cambiarla a «Firmado» se pide con permiso explícito al llegar al código.
- *Pantalla:* con la cuenta de una auxiliar y la de la jefatura, a 1440, en el Fold y a 390 px, en claro y en oscuro.
- *Ensayo:* una auxiliar captura el primer plan real que llegue en enero, y la jefatura lo marca comprometido antes
  de anunciarlo.

**De proceso, anunciadas:** candado por proveedor y año, con el orden de bloqueo de arriba; un plan vigente por
proveedor y año; versión del borrador; llave de idempotencia en `ajustar`; la evidencia en un registro propio del
plan, con la validación de archivos de Acuerdos (su guardado está atado al acuerdo); la vista para Compras, sin
montos; el calendario no cambia en R1.3.

**Archivos (estimado):** una migración generada, idempotente paso por paso (plan, renglones, evidencia, liga en el
acuerdo, vista del avance y la llave nueva repartida a `jefe_marketing`) · en `libs/commercial`, las reglas puras y
el avance con su prueba, un servicio y un controlador del plan con prueba contra base real, y la liga en
`promo-agreements.service.ts` (alta, edición, autorizar, clasificar, `ligarAlPlan` y `corregirLiga`) · en la vista,
el servicio, la bandeja y el detalle del plan, la alta, el expediente y la bandeja de Acuerdos, la ruta, el menú y el
tipo de pantalla, con pruebas aparte.

**Deuda con nombre:** el Plan de trabajo de Compras lee el avance por la vista; la cantidad de producto con unidad
y factor (D43); lo ejecutado en sucursal (R2) y lo cobrado cuadrado (R4); la propuesta «Plan Sell Out» que hoy se
escribe en Word cada diciembre podría salir de la Suite, fuera de R1.3.

**Revisión del plan:** Codex la criticó en sólo lectura el 2026-12-23 (trece hallazgos). Sostiene la tabla propia y
la separación de Compras. Los que cambiaron la ficha se comprobaron en el código, entre ellos: el proveedor del
catálogo es opcional en el acuerdo; cerrar quiere decir que el proveedor cumplió; un plan cancelado no puede ocupar
el lugar; el borrador necesita versión; la evidencia no puede usar el guardado de Acuerdos; los canales del acuerdo
multiplicarían el firmado; la edición, autorizar y clasificar también revisan la liga. El borrador con las
respuestas vive en un Claude Doc privado: <https://claude.ai/artifact/EHKLAw6dcU3pQZzAED5BGo>.

**C3 en dos (de proceso, anunciado el 2026-12-28).** C3a son las dos pantallas nuevas, «Planes del año» y «Plan del
proveedor», con su ruta, su lugar en el menú, la llave de la jefatura en Roles y el tipo de cada pantalla. C3b es lo
que cambia en Acuerdos: la alta y «Clasificar» piden el renglón, el expediente dice «A cuenta de su plan» y lleva al
plan, «Nuevo acuerdo» sale desde un renglón comprometido y la bandeja de Acuerdos dice «Firmado» (cambiar su prueba
pide permiso). Mientras C3b no llegue sigue lo que la bitácora advierte de D50: la alta deja elegir «plan del
proveedor» sin proveedor del catálogo y el servidor lo rechaza.

De proceso en C3a, anunciadas:

- La API de la bandeja trae la lista de los acuerdos del plan sin renglón, no sólo la cuenta, para que esa cifra se
  abra a sus acuerdos. A quien sólo ve le llega la cuenta.
- Comprometidos y cerrados van en una sola tabla, y su total es el de la tira (un plan cerrado conserva su
  comprometido, D49). Los cancelados se ven a un clic.
- En diciembre la bandeja abre el plan del año siguiente.
- Un renglón nuevo propone el mes, la activación y el canal del anterior.
- La captura se ordena por mes y por valor sin que eso cuente como cambio, y el valor entra al renglón al salir del campo.
- Los errores dicen lo de Mercadotecnia (sin permiso, sin respuesta del servidor), no el texto común, que habla del almacén.
- La llave de la jefatura aparece en Roles como «Autorizar planes de proveedor», sin ruta propia.
- La bandeja no dice a qué proveedores se les mandó la carta y no han contestado: la Suite no lo sabe y no hay cifra
  que pintar.

De proceso en C3b, anunciadas:

- «Nuevo acuerdo» sale de los renglones activos de un plan comprometido. En un borrador no se ofrece: el acuerdo
  quedaría «del plan, sin renglón».
- El año del plan sale de la fecha de inicio (D45). Sin fecha, la alta conserva el renglón que se trajo del plan y dice
  que con la fecha se confirma.
- Si el renglón es de otro mes que la fecha de inicio, la pantalla lo avisa con el texto del servidor; el acuerdo cuenta
  completo en ese renglón.
- Con un proveedor escrito a mano, la alta y «Clasificar» dicen que el plan del proveedor sólo admite proveedores del
  catálogo, en vez de dejar que el servidor lo rechace. Eso cierra lo que la bitácora advertía de D50.
- En un borrador guardado, cambiar o quitar el renglón pide el motivo, como el servidor (hasta 300 caracteres).
- «Ligar al plan» y «Corregir la liga» son un solo diálogo. Ligar lo ve quien gestiona Acuerdos, en un acuerdo del plan
  sin renglón y no cancelado; corregir, sólo la jefatura, con motivo.
- «Ver su plan» se abre en otra pestaña, para no perder lo capturado.
- La lista de renglones no se ensancha más que la pantalla: un renglón largo baja de línea.
- La bandeja de Acuerdos dice «Firmado» (D49); Francisco dio permiso para cambiar su prueba. Su columna de monto se
  ordena y la tabla lleva su total, como pide el contrato de tabla. El pie suma la pestaña que se ve; la tira suma lo
  autorizado y lo vigente, que incluye lo que espera al proveedor. Cada uno dice qué cuenta. En el teléfono la tabla se
  apila y esconde su pie, así que el mismo total va debajo de ella.

#### R1.4 · TOP 52 y folleto — la ficha

| | |
|---|---|
| **Acto** | Apartar un lugar del TOP 52 (un producto del lugar 1 al 300 en una semana) o del folleto (un contrato de 24, 12 o 6 ediciones), cada uno con su MKTN001, sin pasar del cupo y sin que dos personas se queden con el mismo lugar. |
| **Quién** | Las auxiliares (`marketing`) apartan y capturan. La jefatura (`jefe_marketing`) autoriza, captura las reglas del año (cupos, inversión mínima y cuotas) y es la única que decide sobre lo ya autorizado: aceptar menos de la lista, liberar, mover o cancelar (D63). Compras y Dirección consultan. En computadora, en la oficina y en la feria. |
| **Cuándo** | Los contratos del folleto se firman en enero y el TOP corre desde la semana del lunes 4 de enero. Hasta que R1.4 llegue, se capturan en Acuerdos con «TOP 52» o «Folleto: N ediciones» en Conceptos, como dice R0. En la feria del 8 al 12 de febrero los proveedores escogen semanas y ediciones, y varias personas apartan a la vez. **Tiene que estar en prod antes del lunes 1 de febrero** (D66). |
| **Tamaño** | **Grande** por la cuenta (§A.5): lo usan dos papeles y Dirección lo consulta; escribe y maneja dinero (la inversión del TOP y la cuota del folleto); cambia el acuerdo, que ya leen el calendario, la bandeja, el expediente, el Ranking y el avance del plan; son dos pantallas nuevas; y en la feria la usan varias personas a la vez, así que lleva veda (D66). No escribe en Kepler. Por ser grande, todas sus decisiones se firman antes del código y se simula a escala del año. |
| **Datos** | **Ya existe:** el acuerdo (`commercial.promo_agreements`) trae su proveedor del catálogo, que es opcional (`supplier_id`); sus fechas; si es abierto, topado o por volumen (`presupuesto_tipo`: si la pantalla no lo manda, el servidor pone «topado»); el monto antes de IVA, que puede ir vacío (D41); y sus códigos de producto (`promo_agreement_codes`), **cada uno con sus propias fechas**, que el Ranking prefiere a las del acuerdo. Desde R1.2 trae la activación («TOP 52» y «Folleto» ya están en la lista), el medio («Flyer del TOP» y «Folleto») y el «mueve»; desde R1.3, la liga a un renglón del plan. Sus estados: borrador, autorizado, vigente (heredado), cerrado, no cumplió y cancelado; no hay cierre automático. **Hoy autorizar y cancelar piden la misma llave que tienen las auxiliares.** La venta por producto y mes de toda la empresa (Kepler y Wincaja, cada sucursal con su fecha de corte) está en `analytics.mv_sellout_monthly`, que se refresca de noche y marca los códigos de promoción. ⚠️ En ella Wincaja va sin impuestos y Kepler con impuestos (AUD-DAT.33); los impuestos de Wincaja que ya usa Presupuesto (`analytics.mv_wincaja_tax_daily`) están por día, sucursal y canal, **sin producto**, y en 2026 cuatro sucursales todavía vendían en Wincaja (D57). El proveedor de cada producto según Kepler está en `analytics.v_product_supplier`, que distingue «ligado», «sin liga» y otros dos casos. Medido en prod el 2026-12-20: cero acuerdos de Mercadotecnia. **Nuevo:** los lugares del TOP y del folleto, las reglas con vigencia, el lugar del producto por trimestre, la llave de la jefatura y la excepción a la lista. |
| **Heredado** | La alta, el expediente y la bandeja de Acuerdos; la clasificación de R1.2; el plan del proveedor de R1.3, con su liga y su candado (un acuerdo de TOP o de folleto puede ir a cuenta de su plan, como cualquier otro); el calendario del mes (R1.1); el candado por transacción que ya usan el folio y el plan; la llave de idempotencia del ajuste del plan. |
| **Decisiones** | De negocio: D53 a D62, contestadas por Francisco el 2026-12-29 con la recomendación. De Edgar, con su «sí» a R1.4: D63 a D67 (§4). De proceso, anunciadas: abajo. |
| **Pruebas** | Abajo. Lo esperado sale de casos armados a mano, del lugar en el negocio medido aparte el 2026-12-17 y de los contratos del folleto 2026 que lleva Marketing. |

**Lo nuevo**

- **El lugar del TOP:** la semana, de lunes a domingo y nombrada por su lunes (D53: 2027 tiene 52, del 4 de enero al
  27 de diciembre); el proveedor y el producto, los dos del catálogo; el lugar del producto en el negocio, con el
  trimestre y el corte con que se midió, que se fijan al apartar; el acuerdo; su número de plaza; quién lo apartó y
  cuándo. Un lugar por proveedor y semana, y un producto una sola vez por semana. El producto del TOP es el del lugar;
  los códigos del acuerdo pueden ser más, para medir.
- **El lugar del folleto:** el año y la edición, de la 1 a la 24 (del 1 al 15 y del 16 a fin de mes; año de
  calendario, D55); el contrato, que es el acuerdo; el proveedor; su número de plaza; y el producto o la descripción de
  lo que sale (D56). Un contrato no toma dos veces la misma edición.
- **El contrato del folleto:** un MKTN001 por contrato de 24, 12 o 6 ediciones distintas del mismo año (D54). La
  pantalla propone el bloque y, si una edición está llena, se escoge otra del mismo año. Un proveedor puede tener dos
  contratos.
- **La plaza:** cada semana y cada edición tienen tantas plazas como su cupo; cada lugar vivo ocupa una. La base no deja
  dos lugares vivos en la misma plaza ni una plaza más allá del cupo de la regla que aplica (D64).
- **Las reglas del año:** el cupo del TOP por semana, el cupo del folleto por edición, la inversión mínima del TOP y la
  cuota de cada contrato del folleto, todo antes de IVA y con vigencia (D60). Las captura la jefatura en la Suite; la
  migración no las siembra, porque el repo es público.
- **La excepción a la lista:** la regla que aplicó, el importe de lista, el importe aceptado, el motivo, quién y cuándo.
  Se pierde si cambian el monto, el producto o el tipo de contrato (D62).
- **El lugar tiene su propia máquina, muy chica:** apartado → liberado, en el mapa compartido de estados, como el plan y
  su renglón. Un lugar liberado no vuelve: mover es liberar uno y apartar otro. Guarda quién, cuándo y por qué.
- **El lugar del producto en el negocio:** los doce meses cerrados antes del trimestre en que se aparta, de toda la
  empresa, sin códigos de promoción y con las devoluciones restadas, en una sola base con impuestos: a lo vendido en
  Wincaja se le suman su IVA y su IEPS renglón por renglón, con los cortes y filtros de Presupuesto (D57). Uno por
  producto, con desempate fijo, así que el corte es exacto en 300. Se calcula antes de tomar el candado, no dentro.
- **En la base:** las tablas llevan `tenant_id`, auditoría y RLS, con GRANT a `app_runtime`; los índices únicos van con
  `tenant_id`; la llave de idempotencia es única en la base; la migración se genera y es idempotente paso por paso.

**Qué frena y qué avisa**

| Caso | Qué hace |
|---|---|
| El producto está después del lugar 300, o no vendió en esos doce meses | **Frena** y dice en qué lugar está |
| El producto no tiene clave del catálogo, o es un código de promoción | **Frena**: se elige del catálogo |
| El proveedor ya tiene un lugar esa semana, o el producto ya está en ella | **Frena** y dice cuál |
| La semana o la edición ya está llena | **Frena**; en un contrato, pide escoger otra edición del mismo año |
| Dos personas apartan el último lugar | **Entra una**; la otra ve quién lo tomó |
| La jefatura cambia el cupo mientras alguien aparta | Se ordenan: una regla a la vez; un cupo nuevo no puede quedar debajo de lo ya apartado en sus fechas |
| TOP o folleto sin monto al autorizar | **Frena** (D62) |
| El monto queda debajo de la lista vigente | **Frena**, salvo la excepción de la jefatura (D62) |
| El TOP sin «abierto» o «topado» elegido | **Frena**: el servidor no pone «topado» por su cuenta en un TOP (D62) |
| No hay reglas capturadas para esa fecha | **Frena** con «Falta capturar las reglas de 2027» (D60) |
| Faltan menos de 14 días para la semana o para el cierre de la edición | **Avisa** y el lugar se aparta igual |
| La semana o la edición ya pasó | **Avisa** y se registra, para lo que se firmó en enero antes de R1.4 |
| Kepler liga el producto a otro proveedor | **Avisa** y pide confirmar; si Kepler no lo liga a nadie, lo dice aparte (D59) |
| A 14 días de su semana o de su edición, el acuerdo del lugar sigue sin autorizar | **Avisa** en la pantalla; el lugar no se libera solo (D58) |
| Un lugar del folleto llega al cierre sin producto ni descripción | **Avisa** (D56) |

**Quién puede qué (D63)**

| Acto | Auxiliar | Jefatura |
|---|---|---|
| Apartar, liberar o mover un lugar de un borrador | Sí | Sí |
| Poner el producto del folleto antes del cierre | Sí | Sí |
| Autorizar el acuerdo | No | Sí |
| Aceptar menos de la lista | No | Sí |
| Liberar o mover un lugar de un acuerdo autorizado | No | Sí |
| Cancelar un acuerdo autorizado | No | Sí |
| Cambiar el producto del folleto después del cierre | No | Sí |
| Capturar las reglas del año | No | Sí |

Se revisa en el servidor, con el acuerdo ya bajo candado, no sólo en la pantalla.

**Por dónde pasa cada camino que escribe**

El orden de los candados es uno solo para todo Acuerdos: proveedor y año del plan → plan → renglón → reglas → semanas y
ediciones, por fecha → acuerdo → lugares → folio. Primero se lee sin candado qué hay que tomar, después se toman los
candados en ese orden y se vuelve a leer; si algo cambió entre la lectura y el candado, el servidor contesta 409
«recarga», como ya hace la liga del plan. Los caminos que hoy toman primero la fila del acuerdo (cancelar, editar,
autorizar) pasan a este orden cuando el acuerdo tiene lugares. Toda alta nueva corre en una sola transacción: el
borrador, su clasificación, medios, códigos, la liga al plan y los lugares, todo o nada.

| Camino | Qué hace |
|---|---|
| `apartarTop` (nuevo) | Crea el borrador del MKTN001 ya clasificado (TOP 52, flyer del TOP, *pull*, las fechas de la semana, el producto en sus códigos, abierto o topado elegido) y su lugar. Si nace del plan del proveedor, pasa por la misma revisión de liga que la alta de hoy |
| `nuevoContratoFolleto` (nuevo) | Crea el borrador del contrato y sus 24, 12 o 6 lugares, todo o nada |
| `asignarLugares` (nuevo) | A un acuerdo que ya existe y no está cerrado, cancelado ni en «no cumplió»: lo capturado en R0 o un borrador. Pide el proveedor del catálogo y la activación TOP 52 o Folleto; si el acuerdo ya está autorizado, sólo la jefatura |
| `liberar` (nuevo) | Con motivo; según la tabla de arriba |
| `cambiarSemana` (nuevo) | Sólo en borrador: mueve el lugar, las fechas del acuerdo y las de sus códigos en la misma transacción, y vuelve a revisar la liga al plan (el año sale de la fecha de inicio). Un TOP autorizado no cambia de semana: se sustituye (D61) |
| `sustituirTop` (nuevo) | La jefatura cancela el TOP autorizado con motivo y nace el borrador de la otra semana, que dice a quién sustituye, en un solo paso (D61) |
| `cambiarEdicion` (nuevo) | Mueve un lugar del contrato a otra edición del mismo año, dentro de la vigencia del contrato; en un contrato autorizado, sólo la jefatura. El acuerdo no cambia |
| `ponerProducto` (nuevo) | El producto o la descripción de un lugar del folleto, con la versión del lugar para que la segunda persona no pise a la primera; hasta el cierre, quien gestiona Acuerdos; después, la jefatura |
| `crear` (alta ordinaria) | No ofrece TOP 52 ni Folleto: nacen en sus pantallas |
| `editarBorrador` | Si el acuerdo tiene lugares: no cambia proveedor ni activación, y sus fechas siguen cubriendo su semana o sus ediciones. Cambiar el monto o el tipo de contrato quita la excepción |
| `clasificar` (R1.2) | Puede dejar un acuerdo de R0 como TOP 52 o Folleto; queda «sin lugar» y la pantalla ofrece asignarlo |
| `agregarCodigo` | No cambia el producto del TOP: los códigos de más son para medir |
| `autorizar` | El TOP, con su lugar, monto y abierto o topado; el folleto, con tantos lugares como su contrato; el monto contra la lista o con su excepción vigente; con la llave de la jefatura |
| Cancelar | Libera los lugares en la misma transacción, sólo en la rama que cancela; con lugares y autorizado, sólo la jefatura |
| `descartarBorrador` | Libera los lugares y guarda quién; hoy no recibe a la persona, así que se le agrega |
| `cerrar`, «no cumplió» | Los lugares se quedan: son historia |
| `fijarCanales`, `ligarAlPlan`, `corregirLiga` | No tocan los lugares |
| Reglas del año (nuevo) | La jefatura abre una vigencia nueva; una con lugares apartados no se edita, se cierra y se abre otra |

Todos los caminos nuevos llevan llave de idempotencia: repetir con la misma llave devuelve lo que ya se hizo, y la
misma llave con otros datos es un choque. La unicidad de proveedor por semana no la sustituye: un proveedor sí puede
tener dos contratos del folleto.

**Ficha de pantalla**

*TOP 52* (`/mkt/top`, tipo `bandeja`). La pregunta: «¿qué semanas del TOP tienen lugar libre o esperan su acuerdo?».

1. **Ve, en orden:** la tira (lugares apartados del trimestre, cuántos autorizados y cuántos sin autorizar a menos de
   14 días); las semanas que necesitan mano, la más cercana arriba; después, las semanas del trimestre, cada una con
   sus lugares (proveedor, producto, lugar en el negocio y estado del acuerdo) y los libres con «Apartar».
2. **No ve:** lo vendido ni si la oferta corrió en caja (R2); el estado de inversión del proveedor (R4); montos, si sólo
   tiene la llave de ver.
3. **Alcance:** el trimestre y el año en la dirección; búsqueda por proveedor o producto; cada lugar abre su acuerdo;
   se recorre con teclado.
4. **Ligas:** «Apartar» abre el diálogo con la semana puesta y la lista de los 300 con su lugar; cada lugar abre el
   expediente; el proveedor abre su plan.
5. **Le toca:** sí.

*Folleto* (`/mkt/folleto`, tipo `bandeja`). La pregunta: «¿qué ediciones del folleto necesitan mano?».

1. **Ve, en orden:** la tira (contratos del año por tipo, lugares ocupados del año y ediciones llenas); las ediciones
   que cierran en los próximos 14 días con lugares sin producto ni descripción, o sin autorizar; las 24 ediciones con su
   cupo, sus fechas y su cierre.
2. **No ve:** si la cuota alcanza para imprimir, porque falta el costo de impresión de cada edición (NO MEDIDO); el
   diseño.
3. **Alcance:** cada edición abre sus lugares; los contratos, a un clic; búsqueda; total al pie.
4. **Ligas:** «Nuevo contrato» abre el diálogo, que propone el bloque de ediciones y deja cambiar una llena; cada lugar
   abre su acuerdo.
5. **Le toca:** sí.

**En otras pantallas:** el expediente lleva un bloque «Espacios» (la semana, el producto y su lugar; o las ediciones
del contrato), con liberar, mover y sustituir según la llave; la alta ordinaria ya no ofrece TOP 52 ni Folleto; la
bandeja de Acuerdos no cambia; el calendario del mes marca el TOP y el folleto (anunciada); Roles muestra la llave
nueva; «Reglas del año» es un diálogo de la jefatura que se abre desde las dos pantallas.

**Pruebas**

- *Dominio (unitarias):* frenan un producto en el lugar 301, sin venta o con código de promoción; un segundo lugar del
  proveedor o del producto en la semana; una plaza de más; la misma edición dos veces en un contrato; un contrato que no
  cabe en el año; un TOP sin monto o sin abierto o topado; un monto debajo de la lista sin excepción; una excepción
  después de cambiar el monto; apartar sin reglas vigentes. Los productos 299, 300 y 301 se ordenan con su impuesto y el
  desempate es siempre el mismo. Un lugar apartado en enero para mayo usa el lugar del primer trimestre. La regla que
  aplica es la de la fecha de la semana o de la primera edición. La edición 1 va del 1 al 15 de enero y la 24 del 16 al
  31 de diciembre. Avisan los 14 días, la semana pasada, el producto de otro proveedor y el que Kepler no liga.
- *Contra base real, con el rol de la app y lo que manda la pantalla (ley 6), con dos conexiones:* dos auxiliares por el
  último lugar del TOP y del folleto: entra una; el mismo producto de dos proveedores en una semana: entra uno; dos
  contratos del mismo proveedor a la vez: entran los dos si hay cupo; la jefatura cambia el cupo mientras alguien aparta;
  cambiar de semana mientras otra persona cancela: ni se traban ni queda un lugar huérfano; autorizar mientras otra
  persona libera; una auxiliar que cancela un TOP autorizado: rechazado; un contrato de 24 que falla en la edición 23: no
  queda nada; la respuesta que se pierde después de confirmar: el reintento devuelve lo mismo; mover de diciembre a enero:
  lugar, acuerdo, códigos y plan quedan de acuerdo; cerrar y «no cumplió» conservan los lugares; otro tenant no ve nada;
  correr la migración dos veces deja lo mismo.
- *Cuadre (ley 4):* los lugares ocupados de cada semana y de cada edición son la suma de sus lugares vivos y lo que dice
  la pantalla; los lugares de un contrato son su tipo. Testigos: el lugar en el negocio, contra el ranking medido aparte
  el 2026-12-17, diciendo cuántos productos cambian de lado del 300 al poner una sola base; el impuesto de Wincaja por
  producto, contra el total que ya usa Presupuesto; los contratos del folleto 2026, capturados en una copia local, contra
  el registro de Marketing.
- *Escala:* las 52 semanas y las 24 ediciones llenas en una copia local; se mide el tiempo de las dos pantallas y del
  cálculo del lugar en el negocio, también con varias personas apartando a la vez como en la feria (tope: 500 ms).
- *Las pruebas que ya existen:* las de Acuerdos de `main` que esperen que una auxiliar autorice o cancele cambian sólo
  con permiso explícito, al llegar al código.
- *Pantalla:* con la cuenta de una auxiliar y la de la jefatura, a 1440, en el Fold y a 390 px, en claro, en oscuro y
  en alto contraste.
- *Simulacro (grande con veda, D66):* antes de la feria, la jefatura y una auxiliar apartan a la vez el último lugar de
  una semana en una copia, con sus cuentas; Edgar lo aprueba por escrito a más tardar el viernes 5 de febrero.
- *Ensayo:* una auxiliar captura de punta a punta el primer contrato real del folleto y la jefatura lo autoriza.

**De proceso, anunciadas:** el orden de los candados y el «leer, tomar, volver a leer» de arriba; la llave de
idempotencia se fija al abrir el diálogo y es única en la base; el lugar en el negocio se guarda en el apartado con su
trimestre y su corte, porque es un hecho del acto y no una copia del ranking; se registran lugares de semanas y
ediciones que ya pasaron, con su aviso, para que los contratos firmados en enero tengan sus primeras ediciones; quien
aparta una edición que ya cerró pone el producto o la descripción en el mismo paso; el calendario del mes marca, sólo
leyendo, cada lunes con «TOP: N de M» y la franja de cada edición con su día de cierre.

**Archivos (estimado):** una migración generada e idempotente (lugares del TOP y del folleto con su plaza, reglas con
vigencia, la excepción, la máquina del lugar en el mapa compartido, la función del lugar en el negocio y la llave nueva
repartida a `jefe_marketing`) · en `libs/commercial`, una carpeta de espacios con sus reglas puras y su prueba, un
servicio y un controlador con prueba contra base real, y los cambios en `promo-agreements.service.ts` y su controlador
(la llave de autorizar y cancelar, editar, clasificar, descartar con la persona, el orden de candados, las operaciones
internas que reciben la misma transacción) · el contrato en `libs/contracts` · en la vista, las pantallas TOP 52 y
Folleto, el diálogo de reglas, el bloque del expediente, la alta sin TOP ni Folleto, las marcas del calendario, la ruta,
el menú, el árbol de permisos y el tipo de pantalla, con pruebas aparte.

**Deuda con nombre:** diseñar el flyer o el folleto, y publicarlos; avisar cuando el descuento alcanza la inversión del
proveedor, o cuando la oferta arrancó y el precio sigue igual (R2, porque lee la venta); la lista del TOP y del folleto
en el estado de inversión del proveedor (R4); si la cuota del folleto cubre la impresión, porque falta el costo de cada
edición; el aviso a sucursales (R1.5).

**Revisión del plan:** Codex la criticó en sólo lectura el 2026-12-29 (quince hallazgos). Sostiene el acuerdo como
documento, los lugares aparte, la liberación con historia y que nada se libere solo por fecha. Catorce se comprobaron en
`origin/main` y cambiaron la ficha: autorizar y cancelar piden hoy la llave de las auxiliares; los códigos del acuerdo
traen sus propias fechas, que el Ranking prefiere, así que mover una semana tiene que moverlas; el servidor pone
«topado» si la pantalla no lo manda; el impuesto de Wincaja que ya existe no trae producto; descartar un borrador no
recibe a la persona; el orden de los candados estaba incompleto; faltaban la alta ordinaria, la edición, clasificar y
agregar código; la excepción a la lista tiene que perderse si cambia el monto; el cupo necesita su propio freno en la
base y un orden con el cambio de reglas; un contrato de 12 no puede ser a la vez «seguido» y «cambiar la llena». Uno no
se sostuvo: Codex leyó una copia atrasada y dijo que la liga al plan no estaba en Acuerdos; en `origin/main` sí está,
desde #928. El borrador con las respuestas vive en un Claude Doc privado:
<https://claude.ai/artifact/SV8QNmQe7VxxnmNEC7hTEy>.

#### R1 completo

| Capa | # | Item | Estado |
|---|---|---|---|
| C0 | PAM.1.1 | El acuerdo guarda tipo de actividad, *push*/*pull*, medio, lugar del TOP, edición del folleto, anticipación y resultado. La temporada no se guarda: sale de las fechas (R1.2). Se extiende la tabla que existe (sin copias; migración generada e idempotente) | 🔨 R1.2 (nace de, activación, mueve y medios) en prod con #885 (2026-12-23), migración aplicada; falta el ensayo con una auxiliar. El lugar del TOP y la edición del folleto no van en columnas del acuerdo: van en tablas propias, con R1.4, si Edgar firma D64 (PAM.1.8) |
| C1 | PAM.1.2 | Reglas que frenan o avisan: TOP sólo del lugar 1 al 300 del negocio y sin repetir proveedor en la semana; cupo de lugares del TOP por semana y de la edición del folleto; menos de 14 días de anticipación avisa; no se autoriza sin MKTN001 ni con un producto sin clave; cancelada sin motivo y cerrada sin resultado no pasan | ⬜ Lo del TOP y el folleto va en R1.4 (PAM.1.8) |
| C1 | PAM.1.3 | **Quién autoriza.** Hoy las auxiliares también tienen `MKT_AGREEMENTS_GESTIONAR` (levanta, edita, autoriza y cierra); la ficha dice que autoriza la jefatura. Propuesta: una llave aparte para autorizar (ley 8, una llave por acto), repartida sólo a la jefatura | ⬜ R1.4 la adelanta con D63, que espera a Edgar (PAM.1.8) |
| C2 | PAM.1.4 | Apartar un lugar del TOP o del folleto es completo o no ocurre: dos personas por el último lugar, entra una (ley 6) | ⬜ Va en R1.4 (PAM.1.8) |
| C3 | PAM.1.5 | Pantallas Año, TOP 52 y Folleto, y los dos bloques nuevos del expediente (maqueta, pantallas 1 a 4). El mes es R1.1 | 🔨 R1.1 en prod (#868, 2026-12-23); TOP 52 y Folleto van en R1.4 (PAM.1.8); Año ⬜ |
| C4 | PAM.1.6 | Migración una por una fuera de horario hábil; la llave nueva repartida en prod; la jefatura la usa con un mes real | ⬜ |
| C0–C4 | PAM.1.7 | R1.3, el plan del proveedor: plan y renglones en tabla propia, la liga del acuerdo a un renglón, el avance y la llave de la jefatura (ficha arriba) | 🔨 C0, la base, en prod con #902 (`/api/health` sirve `e28f74df3` el 2026-12-24; el vigía no despliega con una migración pendiente, así que `20261223193928` está aplicada). C1, las reglas y el avance, en prod con #912 (`/api/health` sirve `12732f66a` el 2026-12-24), con 66 pruebas armadas a mano. C2a, el servicio y la API del plan, en prod con #916 (`/api/health` sirve `29e4fdb55`, que lo contiene, el 2026-12-28), con 13 pruebas contra Postgres real y 13 mutantes rojos. C2b, la liga dentro de Acuerdos (alta, edición, clasificar, autorizar, «ligar al plan» y «corregir la liga»), en prod con #928 (`/api/health` sirve `ae3836d50`, que lo contiene, el 2026-12-28), con 10 pruebas contra Postgres real y 9 mutantes rojos. C3a, las pantallas «Planes del año» y «Plan del proveedor», en prod con #930 (`/api/health` sirve `099321081`, que lo contiene, el 2026-12-29), con 50 pruebas de la vista y una contra Postgres real, y miradas en la pantalla con la API simulada. C3b, lo de Acuerdos (la alta, el expediente, «Clasificar», «Nuevo acuerdo» desde el plan y «Firmado»), en prod con #934 (`/api/health` sirve `bddb61b9d`, que lo contiene, el 2026-12-29), con 45 pruebas nuevas de la vista, seis mutantes rojos y miradas con la API simulada. C4, lo que se mide sin personas, el 2026-12-29 en una copia local: las tres carreras con dos conexiones y la escala de setenta planes de treinta y seis renglones, que cuadra y contesta en 30 ms la bandeja y en 15 ms el detalle, con cinco mutantes rojos; y las pantallas en alto contraste. Faltan el testigo del cuadre (un plan real del año anterior), la llave repartida en prod, el uso con su papel y el ensayo de enero |
| C0–C4 | PAM.1.8 | R1.4, TOP 52 y folleto: los lugares en tabla propia con su plaza numerada, las reglas del año con vigencia, la excepción a la lista, el lugar del producto en el negocio y la llave de la jefatura para autorizar (ficha arriba) | ⬜ Ficha en la fase; Francisco contestó D53 a D62 el 2026-12-29 con la recomendación; espera el «sí» de Edgar con D63 a D67. Grande con veda: en prod antes del lunes 1 de febrero, por la feria del 8 al 12 |

### R2 · Impacto

**Al terminar se puede:** ver, por acción, cuánto vendió de más, cuánto le quitó a otros productos del mismo
grupo o a otras presentaciones, y cuánto vendió por cada peso del proveedor. **Se cierra cuando:** la jefatura
repite o cancela una acción por su resultado.

| Capa | # | Item | Estado |
|---|---|---|---|
| C0 | PAM.2.1 | Lo vendido por acción reutiliza `[MKT.33]` y `[MKT.36]` (código + vigencia, mismo cálculo que el Ranking) y la medición de `[MKT.6]`; la sustitución, por `analytics.v_product_taxonomy` y `analytics.v_product_family`. No `catalog.products.category_id` | ⬜ |
| C1 | PAM.2.2 | El método de la venta normal (la base contra la que se compara) y los casos que no se miden: agotado, dos acciones juntas, sucursal sin historia | ⬜ |
| C3 | PAM.2.3 | El resultado en el expediente y en el tablero del año | ⬜ |

### R3 · Tejido

**Al terminar se puede:** armar el año con las necesidades de Compras (temporadas, productos nuevos, caducidades)
y los planes anuales de los proveedores en el mismo calendario. **Se cierra cuando:** el plan 2028 se arma aquí.

| # | Item | Estado |
|---|---|---|
| PAM.3.1 | Leer temporadas, productos nuevos y caducidades de donde ya viven, sin copiarlos | ⬜ |
| PAM.3.2 | El plan anual del proveedor entra como acuerdos de su año | ⬜ |

### R4 · Cobro y resultado al proveedor

**Al terminar se puede:** mandarle a cada proveedor su estado de inversión: lo aplicado, lo cobrado, lo que
provocó cada promoción y lo que falta cubrir (maqueta, pantalla 5). **Se cierra cuando:** un proveedor recibe su
PDF y lo cobrado cuadra con sus notas de crédito.

| # | Item | Estado |
|---|---|---|
| PAM.4.1 | El estado de inversión en PDF, sobre `[MKT.43]`, con lo cobrado a la vista (D29; `[MKT.43]` lo traía apagado). Sólo sus productos y sus acuerdos; importes sin impuestos | ⬜ |
| PAM.4.2 | Lo cobrado cuadra en tres controles: la suma, uno por acuerdo y las notas de crédito del proveedor como testigo (ley 4) | ⬜ |

⛔ Antes del primer item C3: la skill `diseno` y la sección «Observaciones de diseño UI — revisión del plan» al
final de este doc (`auditoria-diseno` §9). La maqueta no se ha mirado en pantalla: es un punto de partida, no un
visto bueno de diseño.

### Pruebas (de la ficha)

Se escriben antes que el código y el valor esperado sale de un caso armado a mano, no del código que prueba.

- **Impacto:** sin efecto en fechas sin acción; sustituyó a otro producto; adelantó la compra; agotado, no se
  puede medir; dos acciones juntas se miden juntas; sucursal sin historia, fuera; un cambio de precio de menos de
  un centavo se ignora.
- **Frenos:** la oferta vence antes de su semana; sin MKTN001 autorizado; producto sin clave (se elige del
  catálogo); dos personas por el último lugar del folleto, entra una; cuenta de sucursal o de otra empresa; TOP
  después del lugar 300; contrato que cae en una edición llena.
- **Avisos:** el descuento alcanza la inversión; un ticket con más regalos de los pactados; la acción arrancó y el
  precio sigue igual (avisa al día siguiente).

---

## 4. Decisiones

D1 a D32 están en la ficha, con su recomendación y su respuesta. Firma de Edgar a la ficha: 2026-12-17; al cambio «todo converge en el calendario», 2026-12-20. D33 a D39 son de R1.2, D40 a D52 de R1.3 y D53 a D67 de R1.4; sus fichas están en §3.

| # | De qué tratan | Estado |
|---|---|---|
| D1–D7, D21–D23 | La carta 2027: qué pide al proveedor, reglas del TOP 52 y del folleto, eventos, saldo a favor y abierto o topado | Contestadas por Francisco; marcadas «Firmada» |
| D8–D13, D24–D27 | El termómetro: qué se registra de cada acción y cómo se mide | Contestadas por Francisco |
| D14–D20 | Cómo se construye: qué extiende Acuerdos, qué se lee de Compras (D20, temporadas) | Contestadas por Francisco; marcadas «Firmada» |
| D28 | Dónde se lleva el año 2027: en la Suite desde el primer día, sin hoja de cálculo | Contestada por Francisco |
| D29 | El estado de inversión del proveedor muestra lo cobrado, para que cuadre con sus notas de crédito | Contestada por Francisco; se aplica en `[MKT.43]`, que la traía apagada |
| D30–D32 | El acuerdo nace del plan del proveedor, de una campaña o como oportunidad con su motivo; el plan del proveedor se cumple en pesos sin impuestos; qué es temporada y qué es campaña | Contestadas por Francisco el 2026-12-20; en la ficha siguen como sugerencia sin aceptar |
| D33–D36 | R1.2: las campañas del año las da de alta Dirección en Presupuesto; «baja rotación» se suma a los motivos de oportunidad; los medios con que arranca la lista; «mueve» con cuatro valores, como la maqueta | Contestadas por Francisco el 2026-12-23 |
| D41 | R1.3: el monto que se pacta en un acuerdo es antes de IVA, y la alta, la bandeja y el expediente lo dicen | Contestada por Francisco el 2026-12-23; en prod con #891 |
| D37–D39 | R1.2: no se autoriza un borrador sin clasificar; «Clasificar» se usa una sola vez en lo ya autorizado, cerrado o no cumplido, sin tocar lo pactado; las listas no se editan desde la Suite hasta PAM.1.3 | Firmadas: Edgar, con su «sí» a R1.2 (2026-12-23) |
| D42–D47, D50–D52 | R1.3: lo que el proveedor da en especie se valora a su costo de compra o al valor de su factura, y el producto se describe con su valor; ligar el acuerdo a un renglón es obligatorio si hay plan comprometido; «Plan 2027» va de febrero a enero; los canales del renglón; un plan comprometido no se edita, se ajusta; el acuerdo del plan trae el proveedor del catálogo y va completo a un renglón; el ajuste pide motivo, y el correo del proveedor sólo al comprometer | Contestadas por Francisco el 2026-12-23, con la recomendación |
| D40, D48, D49 | R1.3: el plan lleva tabla propia de Mercadotecnia y no extiende el Plan de trabajo de Compras; una llave nueva, sólo para la jefatura, compromete, ajusta, cierra y cancela el plan; el avance muestra comprometido, firmado y cumplido, con «no cumplió» aparte (lo ejecutado llega en R2 y lo cobrado en R4) | Firmadas: Edgar, con su «sí» a R1.3 (2026-12-23), con la recomendación |
| D53–D62 | R1.4: la semana del TOP va de lunes a domingo y se nombra por su lunes; un contrato de 12 o de 6 son ediciones distintas del mismo año, y la llena se cambia por otra; el folleto va en año de calendario; el producto del folleto se pone antes del cierre y después lo cambia la jefatura; el lugar 1 al 300 se cuenta en una sola base con impuestos; un lugar sin autorizar no se libera solo; el producto de otro proveedor avisa, no frena; cupos, inversión mínima y cuotas en una lista con vigencia que captura la jefatura; un TOP se mueve sólo en borrador y el autorizado se sustituye; el monto es obligatorio al autorizar, el TOP es abierto o topado elegido, y aceptar menos de la lista deja quién y por qué | Contestadas por Francisco el 2026-12-29, con la recomendación |
| D63–D67 | R1.4, para Edgar: una llave nueva, «Autorizar acuerdos», sólo para `jefe_marketing`, que adelanta PAM.1.3 (D63); los lugares en tablas propias con su plaza numerada, que corrige PAM.1.1 (D64); el código en paralelo, sin soltarlo a prod antes de que la jefatura use R1.3 en el ensayo de enero (D65); la feria es un evento con veda: nada nuevo desde el lunes 1 de febrero y el simulacro aprobado a más tardar el viernes 5 (D66); una vista materializada chica del IVA y el IEPS de Wincaja por producto y mes, sólo si C0 mide más de 500 ms (D67) | Esperan el «sí» de Edgar a R1.4 |

---

## 5. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| Montos y fechas 2027 de la carta | Francisco | La carta no sale sin ellos | Que los fije antes del 4-ene-2027 |
| Dinero en juego NO MEDIDO | Francisco | Las hojas MKTN001 de 2026 no están en la Suite | El archivo digital de 2026 de Marketing |
| Los documentos de MKT no dicen lo que hay en prod | Francisco | David dejó el proyecto el 2026-12-18 | PAM.0.5 |
| Temporadas 2027 en prod | Compras | R3 las lee (D20) | Que Compras las cargue |
| Sin tarjeta en el Tablero PM, y las de G y MKT con el dueño anterior | Francisco con Edgar | 🔨 pide dueño y cierre comprometido | Tarjeta de PAM con dueño y la fecha de cierre de R0; Francisco como dueño en las de G y MKT |
| R1.4 en prod antes del lunes 1 de febrero | Francisco con Edgar | La feria del 8 al 12 de febrero la usan varias personas a la vez (veda, D66), y D65 no suelta R1.4 antes de que la jefatura use R1.3 | El «sí» de Edgar a D63–D67, el ensayo de R1.3 en la primera quincena de enero y el simulacro aprobado a más tardar el viernes 5 de febrero |
| Las reglas 2027 del TOP y del folleto (cupos, inversión mínima y cuotas) | Francisco | R1.4 no deja apartar sin ellas (D60) y el repo no las siembra | Que la jefatura las capture en la Suite en cuanto llegue R1.4 |

---

## 6. Definición de Terminado

- [ ] 1. Métrica de la cabecera **remedida**, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Todo endpoint que escribe **ejercido contra base real** con el payload de la pantalla; los escenarios de falla **simulados con su control y a escala real**, y el simulacro con la jefatura **aprobado** (método §A.3b)
- [ ] 4. Toda compuerta nueva **rota a propósito una vez**, rojo verificado
- [ ] 5. Todo primitivo genérico en `libs/` compartido **o** deuda con nombre en el tracker
- [ ] 6. Tracker + `03_LOG_REVISIONES.md` + estado de las fases del roadmap al día
- [ ] 7. **En prod y ya lo usó la jefatura de Marketing**, o escrito por qué no y qué falta
- [ ] 8. **Ninguna advertencia abierta**: cada NO MEDIDO o riesgo es un candado o una firma de Edgar

---

## 7. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-16 | Uso de Mercadotecnia medido en prod (sólo lectura): Acuerdos en cero | Francisco y Claude |
| 2026-12-17 | Ficha escrita y corregida; Francisco toma el proyecto completo y Edgar valida (hablado con David); 29 decisiones contestadas; maqueta de cinco pantallas | Francisco y Claude |
| 2026-12-17 | Edgar da su «sí» a la ficha y la maqueta | Edgar |
| 2026-12-17 | Permiso de Acuerdos medido en prod (PAM.0.1); fase abierta en el repo (#820) | Claude |
| 2026-12-18 | David deja el proyecto de Mercadotecnia; Francisco lo toma de punta a punta, también Acuerdos, Ranking y Sell-out | Francisco |
| 2026-12-18 | Documentos de MKT corregidos contra prod (PAM.0.5). Hallazgo: los números `[MKT.45]`–`[MKT.52]` del plan de G se reutilizaron para otras piezas | Claude |
| 2026-12-23 | R1.1, el calendario del mes, llega a prod con #868; mirado sólo leyendo, con superadmin | Claude |
| 2026-12-23 | Ficha de R1.2 escrita y criticada por Codex en sólo lectura; Francisco contesta D33 a D36 y da permiso para tocar el ayudante de alta de la prueba de integración de Acuerdos | Francisco y Claude |
| 2026-12-23 | Edgar da su «sí» a R1.2 y firma D37 a D39 | Edgar |
| 2026-12-23 | El squash de #857 había devuelto a su versión anterior la ficha de R1.2 (y el ticket en espera de caja de Edgar); se restauraron con #883 | Claude |
| 2026-12-23 | R1.2 en código, de C0 a C3: reglas con prueba unitaria; alta, edición, autorizar y «Clasificar» contra Postgres 18 local con `app_runtime` (12 casos, con una prueba negativa en rojo); alta, expediente y calendario en 1440, Fold y 390 px, claro y oscuro, con la API simulada. No medido: dos personas clasificando a la vez con dos conexiones. Falta el ensayo con una auxiliar | Claude |
| 2026-12-23 | R1.2 en prod con #885 (fusionado por Edgar); Edgar aplicó la migración `20261223132102` antes de soltar y `/api/health` sirvió `374ef1932`. Salió antes del 5 de enero porque no toca el alcance del inventario | Edgar y Claude |
| 2026-12-23 | Ficha de R1.3, el plan del proveedor, escrita y criticada por Codex en sólo lectura; Francisco contesta D41 y el monto del acuerdo dice «sin IVA» desde #891 | Francisco y Claude |
| 2026-12-23 | Francisco acepta las recomendaciones de D42 a D47 y D50 a D52, y la ficha de R1.3 pasa a la fase (PAM.1.7); espera el «sí» de Edgar con D40, D48 y D49 | Francisco y Claude |
| 2026-12-23 | Edgar da su «sí» a R1.3 y firma D40, D48 y D49 con la recomendación (lo avisó Francisco) | Edgar |
| 2026-12-23 | R1.3 C0, la base: plan, renglones, evidencia, liga del acuerdo con su historial, vista sin montos y la llave de la jefatura. De proceso, anunciadas: el estado del plan y del renglón pasa por la máquina compartida; la base frena editar un plan comprometido y una liga sin sentido; cada cambio de liga lo anota la base; lo que no es dinero lleva descripción | Claude |
| 2026-12-24 | R1.3 C1, las reglas y el avance, puras y sin base: el plan, sus renglones, la liga del acuerdo y la cuenta de D49 en centavos enteros, con el mismo redondeo que la vista. De proceso, anunciadas: «no cumplió» también impide cancelar un renglón o un plan, porque se firmó y su estado de inversión lo tiene que decir; el último renglón de un plan comprometido no se cancela, se cancela el plan; un acuerdo sólo se liga a un renglón activo de un plan comprometido o cerrado, y con el plan en borrador queda «del plan, sin renglón»; al editar, la liga ya guardada se conserva aunque su renglón se cancele, y al autorizar no; «ligar al plan» acepta acuerdos cerrados y «no cumplió», no cancelados; el avance cuenta los acuerdos de cualquier renglón del plan, igual que la vista, y el porcentaje es de lo firmado con monto, con los sin monto al lado; repetir comprometer, cerrar o cancelar no cambia quién ni cuándo | Claude |
| 2026-12-24 | R1.3 C2a, el servicio y la API del plan del proveedor (`commercial/supplier-plans`). De proceso, anunciadas: C2 se entrega en dos, C2a el plan y C2b la liga dentro de Acuerdos; el candado por proveedor y año lo toman también guardar, la evidencia, comprometer, ajustar, cancelar y cerrar; guardar el borrador manda el borrador entero, y lo que no viene se quita (sólo en borrador); repetir un ajuste con su llave devuelve el renglón que ya se agregó, y la misma llave en otro plan es un choque; el dinero viaja en centavos enteros con su moneda y su base dichas; a quien sólo ve Acuerdos el plan le da conteos y porcentajes, sin montos, sin la lista de acuerdos y sin la evidencia, así que no hace falta el corte por plaza; la evidencia la suben y la abren quienes gestionan Acuerdos; «dos `crearPlan` a la vez dejan uno» pide dos conexiones y se mide en la simulación de C4 | Claude |
| 2026-12-28 | R1.3 C2b, la liga del acuerdo a su renglón dentro de Acuerdos: el alta, la edición, clasificar y autorizar la revisan con el candado del plan, y hay dos caminos nuevos, «ligar al plan» (quien gestiona Acuerdos) y «corregir la liga» (la jefatura, con motivo). De proceso, anunciadas: un borrador puede cambiar de renglón con motivo, que queda en el historial, y lo firmado se corrige sólo con «corregir la liga»; si entre la lectura y el candado alguien cambió el proveedor, la fecha o el origen, el servidor contesta 409 «recarga» en vez de escribir con lo viejo; lo que la persona manda mal es 400, y lo que cambió en la base desde que abrió la pantalla (renglón cancelado, plan sin comprometer, acuerdo ya ligado) es 409; al autorizar, todo es 409; el expediente dice «a cuenta de su plan» sólo a quien gestiona Acuerdos, y el historial de la liga todavía no viaja por la API. ⚠️ D50 se ve en prod antes de C3: la pantalla de hoy deja capturar «plan del proveedor» sin proveedor del catálogo y el servidor lo rechaza con 400, hasta que C3 lo pida. Con permiso de Francisco, las dos pruebas viejas de Acuerdos contra base real arman su base igual que las del plan y su alta lleva proveedor del catálogo; ningún caso cambia. Siguen rojas por la sucursal «01», que la base del CI no tiene, como ya lo estaban en `main`. NO MEDIDO: ligar mientras otra persona cancela el renglón pide dos conexiones y va con la simulación de C4 | Francisco y Claude |
| 2026-12-28 | R1.3 C3a, las pantallas «Planes del año» (`/mkt/planes`, bandeja) y «Plan del proveedor» (`/mkt/planes/:id`, detalle), en código, con la ruta, el menú, la llave de la jefatura en Roles y el tipo de cada pantalla. C3 se parte en dos; C3b es lo de Acuerdos (§3). La revisión de diseño del plan dejó trece observaciones (§8): C3a cumple doce en el código y la del rótulo de Acuerdos espera a C3b; mirarla en la pantalla sumó una catorce, la captura en el Fold, que queda como deuda. Miré las dos pantallas con la API simulada en siete casos (1440, Fold y 390 px; claro y oscuro; jefatura, auxiliar y quien sólo ve) y corregí siete defectos que sólo se veían ahí (§8). Pruebas: 23 de las funciones puras y 27 de las dos pantallas, con lo esperado armado a mano; una contra Postgres real con el rol de la app para la lista de acuerdos sin renglón; cinco mutantes rojos. La prueba nueva contra base real cede cuando se cruza con otra que aparta las mismas tablas: sin eso, junto a base y servicio, trababa la base local 3 de 3 veces; con eso, 26 de 26 tres veces. Hallazgo fuera de C3a: las cinco pruebas que ya apartan esas tablas se traban entre sí cuando corren a la vez en la base local (18 fallas por corrida, iguales con y sin la nueva); en el CI pasan por tiempo. La de Acuerdos falla 17 de 20 también sola, por la sucursal «01», como en el CI de `main`. NO MEDIDO: la pantalla con la cuenta real de una auxiliar, `forced-colors`, dos personas a la vez y la escala de setenta planes, que van con C4 | Claude |
| 2026-12-28 | R1.3 C3b, lo de Acuerdos: la alta y «Clasificar» piden el renglón del plan del proveedor; el expediente dice «A cuenta de su plan» y lleva al plan, con «Ligar al plan» y, para la jefatura, «Corregir la liga»; «Nuevo acuerdo» sale de un renglón comprometido con el proveedor, el origen y el renglón puestos; la bandeja de Acuerdos dice «Firmado», con su monto ordenable y su total. Lo anunciado de proceso está en §3. Con permiso de Francisco, la prueba de la bandeja de Acuerdos espera «Firmado» en vez de «Comprometido»; ningún otro caso cambia. Pruebas: 45 nuevas, de las funciones puras y de las pantallas, con lo esperado armado a mano; seis mutantes rojos (enero cuenta en el plan del año anterior, el plan cerrado no obliga, no se manda cualquier renglón, la respuesta vieja no pisa a la nueva, corregir sin la llave de la jefatura, corregir sin motivo). Miré las pantallas con la API simulada en cuatro casos y corregí tres defectos del teléfono que sólo se veían ahí (§8). NO MEDIDO: la pantalla con la cuenta real de una auxiliar, `forced-colors`, dos personas a la vez y la escala de setenta planes, que van con C4 | Francisco y Claude |
| 2026-12-29 | R1.3 C4, lo que se mide sin personas, en una copia local de la base de desarrollo con la migración de R1.3 (`supplier-plans.simulacion.it.spec.ts`: escribe y confirma, por eso corre sólo con `TP_SIM_DB` y no en el CI). Tres carreras con dos conexiones de verdad, con el orden de llegada forzado por una tercera que retiene una tabla: dos personas que abren el plan del mismo proveedor y año reciben el mismo; ligar mientras se cancela el renglón no deja un firmado a cuenta de un renglón cancelado, y cancelar mientras se liga un firmado no cancela; comprometer mientras se autoriza un acuerdo sin renglón no lo firma sin renglón. En las cuatro, quien llega segundo espera en el candado del plan y decide con lo que dejó el primero. Escala: setenta planes de treinta y seis renglones y 980 acuerdos; la bandeja contesta en 30 ms y el detalle en 15 ms (diecinueve de cada veinte veces; el tope es 500 ms), y cada plan y la tira del año cuadran con lo sembrado, sumado aparte del código. Cinco mutantes rojos: sin el candado, abrir a la vez le da un error a la segunda persona; ligar deja un firmado a cuenta de un renglón cancelado (la base no lo frena, porque revisa antes de que la cancelación se confirme); cancelar le da un error a quien liga; autorizar firma sin renglón en un plan ya comprometido; y un avance que cuente «no cumplió» como firmado no cuadra. Las pantallas de C3a y C3b, en alto contraste: cada control lleva su anillo de foco, y la pestaña elegida, los estados y los totales se leen sin color. NO MEDIDO: el testigo del cuadre (un plan real del año anterior, capturado en una copia local y sumado a mano), la pantalla con la cuenta real de una auxiliar y de la jefatura, el lector de pantalla, la llave repartida en prod y el ensayo de enero | Claude |
| 2026-12-29 | Ficha de R1.4, TOP 52 y folleto, escrita y criticada por Codex en sólo lectura: quince hallazgos, catorce comprobados en `origin/main` y uno que no se sostuvo, porque Codex leyó una copia atrasada. Francisco acepta las recomendaciones de D53 a D62 y la ficha pasa a la fase (PAM.1.8); espera el «sí» de Edgar con D63 a D67 | Francisco y Claude |

---

## 8. Observaciones de diseño UI — revisión del plan de R1.3 (2026-12-28)

> Nivel C: se leyeron la ficha de R1.3 (§3) y la API de C2a, no una pantalla, así que nada visual está medido aquí.
> 🔴 la pantalla afirmaría algo falso, escondería lo que importa o perdería trabajo, y no pasa a prod sin mirarlo en
> la pantalla viva · 🟠 se resuelve dentro de la fase · 🟡 mejora o deuda con nombre. La última columna dice qué hizo
> C3a en el código; la que las cierra es la revisión con la pantalla viva, no ésta.

**La prueba de la frase.** *Planes del año:* «¿qué plan de proveedor del año necesita que alguien actúe?». Arriba van
los borradores que esperan a la jefatura y después los comprometidos, del menor al mayor avance firmado; la tira
dice cuánto se comprometió, se firmó y se cumplió. *Plan del proveedor:* «¿cómo va el plan de este proveedor,
renglón por renglón?». En borrador la pregunta es qué le falta para comprometerse, y la pantalla lo dice en una línea.

**Jerarquía.** Primario: la acción del estado y la cifra que la decide (en la bandeja, lo comprometido y lo firmado
del año; en el detalle, el estado y lo que falta). Secundario: las tablas de planes y de renglones. Terciario: la
clave del proveedor, quién y cuándo, el historial.

| # | Sev | Observación y costo | Ley | Criterio de aceptación | C3a |
|---|---|---|---|---|---|
| PAM.UI.1 | 🔴 | La tira suma lo comprometido de los planes comprometidos y de los cerrados (D49). Si los cerrados viven en otra tabla, el pie de «Comprometidos» no da la cifra de la tira y nadie la puede recorrer | 12 | Una tabla «Comprometidos y cerrados · N» cuyo pie es la cifra de la tira; los cancelados detrás de «Ver cancelados (N)», con «N cancelados, sin monto comprometido» | Hecho, con prueba que compara el pie y la tira |
| PAM.UI.2 | 🔴 | «Acuerdos sin renglón» va en la tira y la API de C2a sólo daba la cuenta: la cifra no se podía abrir, y son justo los acuerdos que hay que ligar (D44) | 12 | La cifra abre la lista: proveedor, plan, folio y monto sin IVA, y cada acuerdo abre su expediente. Quien sólo ve recibe la cuenta | Hecho: la API trae la lista a quien gestiona, con prueba contra Postgres real |
| PAM.UI.3 | 🔴 | Quien sólo tiene la llave de ver Acuerdos recibe conteos y porcentajes. Si la pantalla dibuja las columnas de dinero vacías o en cero, afirma que no hay dinero | 12 y D49 | Sin la llave de gestionar no hay «$» en ninguna parte: «% firmado» y acuerdos firmados; sin la evidencia; la pantalla no pide los catálogos | Hecho, con prueba |
| PAM.UI.4 | 🔴 | El borrador se captura a mano, hasta treinta y seis renglones por plan (la escala de la ficha). Salir sin guardar o chocar con otra persona no puede borrarlo en silencio | 13 | Salir con cambios pregunta «¿Descartar cambios sin guardar?», también al cerrar la pestaña. El 409 de versión pone el aviso del servidor —«Otra persona cambió este plan mientras lo capturabas: recarga para ver lo último.»— y «Al recargar se pierde lo que no se guardó.», con «Recargar»; nada se recarga solo | Hecho, con prueba |
| PAM.UI.5 | 🔴 | El ajuste agrega un renglón a un plan comprometido. Un doble clic o un reintento después de un corte no puede agregarlo dos veces | 6 y 13 | La llave de idempotencia se fija al abrir el diálogo y viaja igual en cada reintento; el botón se apaga en el primer clic | Hecho, con prueba de la llave repetida |
| PAM.UI.6 | 🟠 | «Comprometido» dice dos cosas: en la bandeja de Acuerdos es lo autorizado más lo vigente, y en el plan, lo que el proveedor prometió. Juntos, alguien suma dos cosas distintas | 12 | En Planes, «Comprometido» es sólo el plan y «Firmado» lo de los acuerdos; la bandeja de Acuerdos dice «Firmado» | Hecho: Planes en C3a; la bandeja de Acuerdos en C3b, con permiso de Francisco para cambiar su prueba |
| PAM.UI.7 | 🟠 | Cada estado del plan tiene una sola acción primaria, y la auxiliar no compromete. Si no ve qué falta, espera sin saber a quién | 11 | Con cambios, «Guardar»; sin cambios y con la llave de la jefatura, «Marcar comprometido», que confirma con el total; a la auxiliar, lo que falta (renglones, el correo de aceptación) o «Listo para que la jefatura lo marque comprometido.» | Hecho; «Nuevo acuerdo» desde un renglón comprometido, en C3b |
| PAM.UI.8 | 🟠 | Treinta y seis renglones con mes, activación, canal, apoyo y valor: teclear lo mismo en cada uno es el retrabajo más grande de la pantalla | 13 y contrato de tabla | Enter agrega un renglón y el foco va a él; el nuevo propone el mes, la activación y el canal del anterior; se ordena por mes y por valor sin marcar cambios; el pie lleva cuántos renglones y el total sin IVA | Hecho |
| PAM.UI.9 | 🟠 | El servidor rechaza un renglón con su número. Un aviso general obliga a buscar cuál de treinta y seis; y «1,250.00» o «$1250» son formas normales de escribir un monto | 13 | El error se pinta en el renglón que lo causó; el valor acepta comas y «$»; el renglón incompleto no se manda | Hecho, con prueba |
| PAM.UI.10 | 🟠 | Cancelar un renglón o el plan con acuerdos firmados, o con «no cumplió», lo frena el servidor. Ofrecer el botón para que falle es un error a propósito | 3 y 13 | El botón sólo aparece cuando se puede; si no, el renglón dice «Con acuerdos firmados». Cancelar pide motivo y va lejos de la acción primaria | Hecho |
| PAM.UI.11 | 🟠 | El texto común de errores de la vista habla del almacén («permiso de inventario», «WiFi de la bodega»). En Mercadotecnia es falso | 12 | 403: «Tu usuario no tiene permiso para {acción}. Pídele a un administrador el permiso de Planes de proveedor.» Sin respuesta: «No hubo respuesta del servidor al {acción}. Revisa la conexión y vuelve a intentar.» | Hecho; el texto común no se toca |
| PAM.UI.12 | 🟠 | La llave de la jefatura no estaba en el árbol de permisos: no se podía dar desde Roles, y sólo la tiene el puesto que nombró la migración | 8 | «Autorizar planes de proveedor» aparece en Roles, sin ruta propia | Hecho; repartirla en prod es C4 |
| PAM.UI.13 | 🟡 | El plan 2027 va de febrero a enero (D45) y la carta sale en diciembre. Abrir la bandeja en el año en curso manda en diciembre al plan que ya termina | 11 | En diciembre abre el plan del año siguiente; el año va en la dirección y se cambia con flechas | Hecho |
| PAM.UI.14 | 🟡 | Medido en la pantalla: en el Fold (750 px) la captura no se apila y la tabla se desplaza de lado dentro de su marco; el valor queda fuera de la vista. La ficha pone la captura en computadora, en la oficina y en la feria | 13 | Si el ensayo muestra que se captura en el teléfono, apilar la captura por debajo de ~56rem o poner el valor junto al mes | Deuda con nombre; se decide con el ensayo (C4) |

**Revisión en la pantalla (nivel A, 2026-12-28).** La vista de desarrollo de la copia limpia con C3a, servida desde disco y
con la API simulada (datos de ejemplo con la forma del contrato; toda escritura bloqueada salvo «Guardar», que contesta
el choque de versión). Siete casos: la jefatura a 1440, en el Fold y a 390 px, en claro y en oscuro (escritorio y
celular), la auxiliar y quien sólo ve. Lo que se comprobó solo: la tira y el pie dan lo mismo; la cifra de acuerdos sin
renglón abre sus dos acuerdos; «Guardar borrador» toma el lugar de «Marcar comprometido» al cambiar un valor y manda los
36 renglones con su versión; el choque de versión pone el aviso y lo tecleado sigue ahí; quien sólo ve no tiene un «$»
ni acciones, y la pantalla no le pide los catálogos; la página no se desplaza de lado en ningún caso. Lo que se vio en
las capturas y se corrigió: el nombre del proveedor pegado a su clave y el folio pegado a su estado; el buscador que
cortaba su texto; «Renglones · 11» con doce a la vista (ahora «y 1 cancelado»); los porcentajes rotulados igual que el
dinero (ahora «% firmado» y «% cumplido»); el título partido palabra por palabra a 390 px; un espacio antes de los dos
puntos en «Cancelado por …:»; y el valor de la captura, que salía «12500.00» si venía guardado y como se tecleó si no
(ahora siempre «12,500.00» al salir del campo, sin que cuente como cambio). Al primer intento la pantalla marcó en rojo
y no mandó unos renglones de ejemplo que eran promocionales sin descripción: era el dato de la prueba, no la pantalla.
No se midió: `forced-colors`, el lector de pantalla, el contraste calculado de cada texto ni la pantalla con la cuenta
real de una auxiliar.

**Revisión en la pantalla de C3b (nivel A, 2026-12-28).** La misma vista, con C3a y C3b, y la API de Acuerdos simulada;
las escrituras contestan 403 y se revisa lo que se mandó. Cuatro casos: la jefatura a 1440 y a 390 px, en oscuro, y la
auxiliar. Lo que se comprobó solo: el plan comprometido ofrece «Nuevo acuerdo» en sus once renglones activos y no en el
cancelado, y el borrador no lo ofrece; el clic abre la alta con el proveedor, «Plan del proveedor» y el renglón; sin
fecha lo dice, y con la fecha aparece el renglón elegido y el aviso de que es de marzo y el acuerdo de abril; el
expediente dice «A cuenta de su plan 2027 · …»; «Corregir la liga» lo ve la jefatura y no la auxiliar, pide otro
renglón y el motivo, y manda los dos; «Ligar al plan» pide el renglón y lo manda; el 403 se avisa; la bandeja dice
«Firmado» con su «sin IVA», la columna de monto se ordena y el pie dice cuántas promociones y cuántas sin monto; la
lupa del buscador de Planes se pinta. Lo que se vio y se corrigió, los tres en el teléfono: el selector del renglón, con
su texto largo, ensanchaba el diálogo y lo cortaba por la derecha (el contenido medía 477 px en 388); la lista, al
abrirse, medía 587 px y ensanchaba la pantalla entera, así que la opción no se podía tocar; y la bandeja de Acuerdos,
apilada, escondía su total. Ahora el selector se ajusta al ancho, la lista no pasa del ancho de la pantalla, un renglón
largo baja de línea y el total va debajo de la tabla apilada; las tres pruebas salen rojas con el build anterior.
Hallazgo de C3a: la lupa del buscador de «Planes del año» no se pintaba, porque PrimeNG 22 retiró la
forma en que se ponía; lo frenó el CI, se corrigió en #930, y la revisión visual de C3a no lo vio. No se midió:
`forced-colors`, el lector de pantalla, el contraste calculado de cada texto ni la pantalla con la cuenta real de una
auxiliar.
