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
ESTADO:    🔨 — R0 en curso; R1.1, el calendario del mes, en prod con #868 (2026-12-23)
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
| R1.3 · Plan del proveedor | Cargar el plan de febrero a enero y ver su avance; antes de la feria del 8 al 12 de febrero de 2027 | Sí, tabla nueva |
| R1.4 · TOP 52 y folleto | Apartar lugares con su cupo, y que dos personas no tomen el último (PAM.1.4) | Sí |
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

#### R1 completo

| Capa | # | Item | Estado |
|---|---|---|---|
| C0 | PAM.1.1 | El acuerdo guarda tipo de actividad, *push*/*pull*, medio, temporada, lugar del TOP, edición del folleto, anticipación y resultado. Se extiende la tabla que existe (sin copias; migración generada e idempotente) | ⬜ |
| C1 | PAM.1.2 | Reglas que frenan o avisan: TOP sólo del lugar 1 al 300 del negocio y sin repetir proveedor en la semana; cupo de lugares del TOP por semana y de la edición del folleto; menos de 14 días de anticipación avisa; no se autoriza sin MKTN001 ni con un producto sin clave; cancelada sin motivo y cerrada sin resultado no pasan | ⬜ |
| C1 | PAM.1.3 | **Quién autoriza.** Hoy las auxiliares también tienen `MKT_AGREEMENTS_GESTIONAR` (levanta, edita, autoriza y cierra); la ficha dice que autoriza la jefatura. Propuesta: una llave aparte para autorizar (ley 8, una llave por acto), repartida sólo a la jefatura | ⬜ |
| C2 | PAM.1.4 | Apartar un lugar del TOP o del folleto es completo o no ocurre: dos personas por el último lugar, entra una (ley 6) | ⬜ |
| C3 | PAM.1.5 | Pantallas Año, TOP 52 y Folleto, y los dos bloques nuevos del expediente (maqueta, pantallas 1 a 4). El mes es R1.1 | 🔨 R1.1 en prod (#868, 2026-12-23); Año, TOP 52 y Folleto ⬜ |
| C4 | PAM.1.6 | Migración una por una fuera de horario hábil; la llave nueva repartida en prod; la jefatura la usa con un mes real | ⬜ |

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

Las 29 están en la ficha, con su recomendación y su respuesta. Firma de Edgar a la ficha: 2026-12-17.

| # | De qué tratan | Estado |
|---|---|---|
| D1–D7, D21–D23 | La carta 2027: qué pide al proveedor, reglas del TOP 52 y del folleto, eventos, saldo a favor y abierto o topado | Contestadas por Francisco; marcadas «Firmada» |
| D8–D13, D24–D27 | El termómetro: qué se registra de cada acción y cómo se mide | Contestadas por Francisco |
| D14–D20 | Cómo se construye: qué extiende Acuerdos, qué se lee de Compras (D20, temporadas) | Contestadas por Francisco; marcadas «Firmada» |
| D28 | Dónde se lleva el año 2027: en la Suite desde el primer día, sin hoja de cálculo | Contestada por Francisco |
| D29 | El estado de inversión del proveedor muestra lo cobrado, para que cuadre con sus notas de crédito | Contestada por Francisco; se aplica en `[MKT.43]`, que la traía apagada |

---

## 5. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| Montos y fechas 2027 de la carta | Francisco | La carta no sale sin ellos | Que los fije antes del 4-ene-2027 |
| Dinero en juego NO MEDIDO | Francisco | Las hojas MKTN001 de 2026 no están en la Suite | El archivo digital de 2026 de Marketing |
| Los documentos de MKT no dicen lo que hay en prod | Francisco | David dejó el proyecto el 2026-12-18 | PAM.0.5 |
| Temporadas 2027 en prod | Compras | R3 las lee (D20) | Que Compras las cargue |
| Sin tarjeta en el Tablero PM, y las de G y MKT con el dueño anterior | Francisco con Edgar | 🔨 pide dueño y cierre comprometido | Tarjeta de PAM con dueño y la fecha de cierre de R0; Francisco como dueño en las de G y MKT |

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
