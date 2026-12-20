# Fase G · Anexo — Reportes de Mercadotecnia: un solo generador, unidades de medida y clientes

> **Para:** el PM (tarjeta #96 de MKT, frente G3 sell-out) · **Fecha:** 2026-12-03 · **Estado (medido el 2026-12-18):** en prod con
> #697 (2026-12-04), salvo [MKT.62], que no se construye. Desde el 2026-12-18 lo lleva Francisco (David dejó el proyecto).
> **Pedido de Mercadotecnia** (lo comunicó el dev de MKT): los reportes deben poder sacarse por **fechas · marca ·
> cajas · monto · canales de venta · vendedores · cliente distinto al que se le haya vendido · código único de
> promoción**, y ahora además **elegir la unidad de medida que ellos usan** (cajas, piezas, paquetes, kilos).
> Decisión del dev (2026-12-03): **un solo lugar, sin duplicar**; se eligió la **opción B** (abajo).
> Cada cifra cita su medición: prod en **sólo lectura** (`pg-prod`, `system_identifier`
> verificado), 2026-12-03.

---

## 1. Lo que piden contra lo que ya existe

| Foco pedido | ¿Existe? | Dónde |
|---|---|---|
| Fechas | ✅ | Sell-out (desde/hasta) · Reporte MKT (semana o rango, [MKT.58]) |
| Marca | ✅ | Sell-out es **por marca** · Reporte MKT filtra **por proveedor** |
| Cajas | 🟡 | Sell-out ✅ · Reporte MKT ❌ (cuenta paquetes de promoción, §4) |
| Monto | ✅ | Los dos (en el Reporte MKT el dinero sólo está contrastado en mostrador) |
| Canales de venta | ✅ | Los dos |
| Por vendedores | ✅ | Sell-out (`/sell-out/by-vendor`) · Reporte MKT (secciones Vendedores) |
| Por cliente distinto | 🟡 | **Ya existe** el evaluador RR-PROMO en *Comercial › Ventas por ruta › Promoción* (§3) — sin preventa y sin «dejaron de comprar» |
| Código único de promoción | ✅ | Reporte MKT: cada promoción es su código de Kepler, con canal y sucursal |
| **Unidad de medida** | 🟡 | Sell-out deja elegir *Cajas / Unidad del ERP* **en pantalla**, pero **el Excel y el PDF salen siempre en cajas** (§2) |

⭐ La mayor parte ya está construida. Lo que falta son **tres huecos concretos** (§2, §3, §4) y **que
Mercadotecnia llegue a lo que ya existe** (opción B).

## 2. Opción B — un solo generador, MKT lleva un acceso

El generador de sell-out se queda donde está (**Comercial › Reportes de venta**, `/comercial/sell-out`): lo usan
13 puestos (medido 2026-12-03). Moverlo a MKT o copiarlo dejaría dos versiones que se separan.

| Cambio | Qué hace |
|---|---|
| Menú de **Promociones MKT** + «Sell-out» | Lleva a `/comercial/sell-out`; permiso `COMMERCIAL_SELLOUT_VER` |
| Menú de **Comercial** › «Promociones» | Antes iba a `/comercial/promotions` → `/mkt/promotions` (página vacía); ahora va a `/mkt`, cuyo inicio manda a cada quien a lo que puede ver (Mercadotecnia → Ranking). **Mismo permiso que antes**: no cambia quién lo ve |

Quién ve cada acceso (permisos de prod, 2026-12-03):

| Puesto | «Sell-out» en MKT | «Promociones» en Comercial |
|---|:-:|:-:|
| jefe_marketing, marketing, direccion, telemarketing, credito_cobranza, superadmin | ✅ | ✅ |
| compras, gerente_compras, compras_operaciones, encargado_tienda, finanzas, repartidor | ❌ (no entran a MKT; siguen por Comercial) | ❌ |
| customer_b2b | ❌ | ✅ (sin cambio: termina en la misma página que antes) |

Demostrado en el stack local con un usuario `jefe_marketing`: MKT → Sell-out → Comercial › Reportes de venta →
«Promociones» → de vuelta al Ranking.

## 3. Unidades de medida

**Qué unidad más chica conoce Kepler de cada producto** (`analytics.v_kepler_unit_ladder.u1_label`, venta de
Kepler del 2026-11-03 al 2026-11-30 en `analytics.v_sellout_daily`, pesada por dinero):

| Unidad base en Kepler | % de la venta |
|---|---:|
| Paquete (`PAQ`) | 60.2 % |
| Pieza (`PZA`) | 18.6 % |
| Kilo (`KG`, granel) | 11.6 % |
| Sin ficha en Kepler | 7.4 % |
| Rótulos sin unidad (`500`, `250`, `400`) y otros (`CJA`, `CUB`, `BTO`) | 2.2 % |

Lo que sale de ahí:

- **Cajas:** se puede en lo que tiene ficha (la caja la da la ficha de Kepler de cada sucursal; el sell-out ya la
  calcula con `v_unit_truth`).
- **Kilos:** el granel ya viene en kilos. **No se convierte a cajas** ([UNIDADES_DE_MEDIDA.md §7](../../UNIDADES_DE_MEDIDA.md) regla 3).
- **Paquetes:** son la unidad base del 60.2 % de la venta.
- **Piezas:** sólo existen en el **18.6 %**. En los productos que Kepler vende por paquete, **Kepler no guarda
  cuántas piezas trae el paquete**: inventarlo viola la regla 10. Donde no hay pieza, el renglón sale en su unidad,
  con su rótulo — nunca convertido a la fuerza ni en cero.

⇒ La opción correcta ya existe en pantalla: **«Cajas» o «Unidad de Kepler»** (cada renglón dice PZA, PAQ o KG).
El hueco es que **el archivo no la respeta**: `GET /sell-out.xlsx` y `.pdf` sólo reciben `measure`, nunca la unidad
(`commercial-analytics.controller.ts`), y Mercadotecnia trabaja con el Excel.

## 4. Clientes

**Ya existe** el evaluador de incentivos **RR-PROMO** (`route-promo.service.ts`, pantalla dentro de
`/comercial/ventas-por-ruta`, permiso `COMMERCIAL_ROUTE_SALES_VER`, que ya tienen jefe_marketing y marketing): mide
**clientes distintos**, piezas, tickets o monto, por producto o por marca, en ruta, vecinal, mayoreo y mostrador,
con el **detalle por cliente** y su Excel/PDF. Su ejemplo canónico es literalmente el pedido: *«solo participan
clientes distintos a los que se les haya vendido una o más piezas»*.

Límites medidos (`analytics.v_kepler_sales_lines`, semana 2026-11-03 → 2026-11-09):

- **El 56.4 % del dinero es «CONTADO»**: venta de mostrador sin cliente identificado. Un reporte por cliente sólo
  dice algo de **mayoreo (29.2 % del dinero), preventa (9.9 %) y crédito (1.8 %)**.
- ~~Preventa no es canal del evaluador~~ (**corregido el mismo día**): «preventa» y «vecinal» son la MISMA venta con dos nombres
  (el sell-out y `v_kepler_sales_lines` la llaman `preventa`; el evaluador, `vecinal`; misma regla `RUTA VECINAL%` / vendedor `NVNNN`).
  El evaluador **ya la cuenta**.
- ⭐ **Mercadotecnia ya tiene su propio cálculo por cliente distinto**: «Incentivos de venta» (`/mkt/incentivos`, en su menú),
  tipo `por_cliente` = clientes distintos de la semana por vendedor.
- **«Clientes que dejaron de comprar» no existe.** Se puede derivar de la misma vista + `analytics.v_customer_master`
  (nombre del cliente), sin tabla nueva ni importer; la consulta de una semana tarda ~2.5 s.

## 5. El Reporte MKT y las cajas

El Reporte MKT cuenta **paquetes de promoción** = veces que se aplicó el código de la promoción en Kepler. Un
paquete no es una unidad del producto (un 3x2 de 10 paquetes son 30 piezas, de las que se cobraron 20). Las
«cajas del producto» que el ranking ya calcula son **toda la venta del producto en la semana, no sólo la que se
vendió con la promoción** (`mkt-ranking.service.ts`, consulta de `ventaProd`). Convertir paquetes a cajas exige
saber **qué trae cada paquete**, y Kepler no liga código de promoción → contenido (ya registrado como D9 del anexo
de acuerdos con proveedor).

## 6. Items propuestos

| Item | Qué | Capas | Estado |
|---|---|---|---|
| **[MKT.60]** | Opción B: «Sell-out» en el menú de MKT y «Promociones» de Comercial → `/mkt` | C3 | ✅ en prod con #697 (2026-12-04; medido el 2026-12-18); la entrada «Sell-out» va a `/mkt/sell-out` ([MKT.69]) |
| **[MKT.69]** | **El sell-out se queda en el módulo de MKT** (PM, 2026-12-04): la MISMA pantalla de Comercial › Reportes de venta montada en `/mkt/sell-out` con el mismo permiso (`COMMERCIAL_SELLOUT_VER`, ya repartido en prod a `marketing` y `jefe_marketing`). Mercadotecnia no sale de su menú; en esa casa no se pinta la barra de Comercial. **Sin copia**: el PM permitía replicar el código, y el dev eligió montar el mismo componente para que cada arreglo llegue a los dos. Comercial conserva `/comercial/sell-out` | C3 | ✅ en prod con #697 (2026-12-04; medido el 2026-12-18) |
| **[MKT.61]** | El Excel y el PDF del sell-out salen en la unidad elegida (Cajas / Unidad de Kepler), con el rótulo de cada renglón y los totales declarados en cajas | C2 · C3 | ✅ en prod con #697 (2026-12-04; medido el 2026-12-18). El rótulo por renglón en prod sigue NO MEDIDO (§9) |
| **[MKT.65]** | «Por plaza» (el formato del ejemplo de MKT) respeta la unidad elegida; la celda que junta unidades distintas sale «—» en archivo y pantalla (`SellOutCell.unit_mixta`) | C1 · C2 · C3 | ✅ en prod con #697 (2026-12-04; medido el 2026-12-18) |
| **[MKT.66]** | «Agregar al Excel» en el sell-out (decisión del dev, 2026-12-03: casillas en pantalla, todas apagadas por default): **Vecinal en su propia columna** (sólo «Por plaza»; también en la tabla) · hoja **Vendedores** · hoja **Promociones** (con aviso de qué es el monto) · hoja **Clientes distintos** (Kepler con cliente; declara los tickets sin cliente) · **monto neto de descuentos** (sólo con Medida Monto/Ambas; NO es «sin IVA») | C1 · C2 · C3 | ✅ en prod con #697 (2026-12-04; medido el 2026-12-18) |
| **[MKT.62]** | ~~Preventa como canal del evaluador de clientes + acceso a él desde el menú de MKT~~ | — | ❌ **no se construye** (2026-12-03): el evaluador ya cuenta la vecinal (= preventa) y MKT ya tiene su cálculo por cliente distinto en «Incentivos de venta». Un acceso al RR-PROMO desde MKT daría dos herramientas para la misma pregunta con reglas distintas |
| **[MKT.63]** | Hoja «Dejaron de comprar» en «Agregar al Excel»: clientes que compraron la marca en el periodo inmediato anterior (mismo largo, D3-a) y no en éste, con sucursal (por nombre), canal, vendedor, tickets, productos y última compra; avisa si el periodo no ha terminado; sin montos | C1 · C2 · C3 | ✅ en prod con #697 (2026-12-04; medido el 2026-12-18) |
| **[MKT.64]** | Columna opcional «Cajas del producto (toda su venta)» en Activas del Reporte MKT (D4-b): toda la venta del producto que activa la promoción, con o sin ella, en cajas de la ficha de cada sucursal; lo que no tiene factor se declara aparte; nunca «cajas de la promoción» | C1 · C2 · C3 | ✅ en prod con #697 (2026-12-04; medido el 2026-12-18), con [MKT.59] |
| **[MKT.67]** | Menú de MKT: **Ranking · Acuerdos · Sell-out**, cada una con su entrada en el menú lateral; la lista de secciones de la pantalla deja sólo el Ranking (con una pestaña ya no se pinta). Objetivos, Incentivos, Resultado y Descuentos de caja **no se borran**: siguen vivas por su URL, y Objetivos por el botón «Objetivos» del Ranking | C3 | ✅ en prod con #697 (2026-12-04; medido el 2026-12-18). D6: Objetivos, Incentivos, Resultado y Descuentos de caja salieron del menú y siguen vivas por su URL |
| **[MKT.68]** | **Códigos de promoción libres y ocupados** en el expediente, junto a «Agregar código» («¿Qué código está libre?»): Mercadotecnia reutiliza los códigos de Kepler y hoy busca a mano cuál está libre. **Ocupado** = venta en los últimos 28 días en cualquier canal —mostrador, vecinal, mayoreo **y la ruta de las camionetas**, que la historia de Kepler no trae— u otra promoción de la Suite con fechas que se pisan. «Usar» lleva el código al formulario y corre la revisión de [MKT.55]; no anota nada. Los códigos simbólicos que no son promoción («VENTAS AL 8% IEPS») se marcan y van al final. Reescribe `GET mkt-ranking/codigos-kepler` (sin consumidor ni uso en prod) en vez de crear otro | C1 · C2 · C3 | ✅ en prod con #697 (2026-12-04; medido el 2026-12-18) |

## 7. Decisiones para el PM

- **D1 · Opción B.** (a) Aprobarla tal como está · (b) moverlo a MKT. **Recomiendo (a)**: un solo generador, cero
  copias, y Compras/tiendas no notan el cambio.
  **Resuelta por el PM el 2026-12-04** (lo comunicó el dev): el sell-out se queda en el módulo de MKT, con permiso de
  replicar el código. Se hizo sin replicar —el mismo componente en `/mkt/sell-out`, [MKT.69]—, que cumple lo pedido y
  conserva (a): un solo generador.
- **D2 · Piezas donde Kepler sólo conoce el paquete (60.2 % de la venta).** (a) Se muestran en paquetes con su
  rótulo · (b) capturar piezas por paquete (dato nuevo, otra fase). **Recomiendo (a)**; (b) sólo si alguien con
  nombre lo necesita para decidir algo.
- **D3 · «Dejaron de comprar»: contra qué periodo.** (a) El inmediato anterior del mismo largo · (b) el mismo
  periodo del año pasado. **Recomiendo (a)**: el año pasado mezcla la sucursal `00` antes del corte del 1-oct.
- **D4 · Cajas en el Reporte MKT.** (a) No ofrecerlas hasta tener el contenido del paquete · (b) mostrar la venta
  total del producto rotulada «no sólo la de la promoción» · (c) capturar el contenido del paquete en la alta
  ([MKT.32]). **Recomiendo (a) ahora y (c) cuando la alta esté en prod.** — *El dev pidió construirlo (2026-12-03): se hizo
  (b) como columna **apagada por default** y rotulada «toda su venta», que no inventa nada; (c) sigue siendo la meta.*
- **D7 · Códigos libres y ocupados ([MKT.68]).** Funcionalidad nueva, pedida por el dev el 2026-12-04. Dos reglas
  que nadie de Mercadotecnia confirmó: (a) **28 días sin venta** en ningún canal = libre (la misma ventana que ya usa
  [MKT.55]); (b) los nunca vendidos desde ene-2025 se ofrecen como libres, después de los que llevan más tiempo sin
  venta. **Recomiendo aprobarla con (a) y (b) y confirmarlas con Jefe de Mercadotecnia en el piloto.**
- **Hallazgo (no se arregló):** el buscador de proveedores de la alta ordena alfabéticamente, sin poner primero la
  coincidencia exacta. Medido en local: al escribir «HERSHEY», «HERSHEY MEXICO SA DE CV» sale en el lugar 9, detrás de
  8 personas que se apellidan HERNANDEZ. Quien elige la primera opción liga la promoción al proveedor equivocado (pasó
  en la prueba local de la alta del 2026-12-04). Cae en la fase BU (un solo buscador).
- **D6 · Menú de MKT reducido al Ranking ([MKT.67]).** Mercadotecnia pidió (por medio del dev, 2026-12-03) que de la
  lista quede sólo el Ranking y que Acuerdos tenga entrada propia. Revierte [MKT.20] («una sola entrada») y **saca del
  menú pantallas que sí se usan**: en prod, 30 días a la fecha (`analytics.ui_usage`), `jefe_marketing` abrió Objetivos
  6 días, Incentivos 5, Descuentos de caja 2 y Resultado 2 (su API es `/api/commercial/promo-sellout`). Quien sólo sube evidencia
  (plaza) pierde el acceso a Resultado desde el menú. (a) Ratificarlo · (b) dejar también Incentivos en el menú.
  **Recomiendo (a) si Mercadotecnia lo confirma por escrito**: regresar una sección es descomentar un renglón de
  `promos-tabs.ts`.
- ~~**D5 · Preventa en el evaluador de clientes.**~~ **Ya no aplica** (2026-12-03): el evaluador ya cuenta la vecinal, que es
  la misma venta que «preventa» ([MKT.62] ❌).

## 8. Riesgos que siguen abiertos (de G3)

Las cifras del sell-out siguen **sin arbitrar** contra ContPAQi ([MKT.48]), con la venta vecinal contada doble
([MKT.49]), bruto/neto sin definir ([MKT.50]) y productos fuera del catálogo que se pierden ([MKT.51]). Elegir la
unidad no arregla nada de eso: un reporte para proveedor sigue saliendo con esas salvedades.

## 9b. Prueba: generar el reporte pedido con lo que ya existe (stack local, 2026-12-03)

Se intentó sacar **todo lo pedido** con los endpoints que usa la pantalla, tomando como molde el Excel de
ejemplo que trajo Mercadotecnia (sell-out mensual de una empresa). Base local con **datos de demostración**:
dice si cada pieza **sale y con qué forma**, no si las cifras de prod están bien.

⭐ **El ejemplo sale de nuestro propio generador:** es el formato **«Por plaza»** del sell-out
(`buildPlazaXlsx`): mismo título, las mismas 15 columnas plaza × canal (SUCURSAL / MAYOREO / RUTAS), CAJAS y
MONTO, productos sin venta en cero y fila TOTAL.

| Necesidad | ¿Sale? | En qué archivo | Observación |
|---|:-:|---|---|
| Fechas | ✅ | todos | Mes, trimestre, año o rango |
| Marca | ✅ | todos | — |
| Cajas | ✅ | Por plaza · sucursal × canal | — |
| Monto | 🟡 | Por plaza · sucursal × canal | El encabezado dice «MONTO» **sin decir si lleva IVA** (regla de montos; ligado a [MKT.50]) |
| Canales | 🟡 | Por plaza (SUCURSAL/MAYOREO/RUTAS) · sucursal × canal (Mostrador/Vecinal/Ruta/Mayoreo) | ~~El sell-out no tiene columna Preventa~~ (corregido el mismo día): **sí la tiene, rotulada «Vecinal»** (`sellout_channel_map`: `preventa` → «Vecinal»; el ranking de MKT llama «preventa» a la misma venta vecinal). En «Por plaza» va **sumada dentro de la columna SUCURSAL** |
| Vendedores | 🟡 | Sell-out modo vendedor | Mayoreo por vendedor y Vecinal por ruta; **Reparto (RD) sale por sucursal, no por persona**; sin preventa; **sólo en cajas** |
| Cliente distinto | ❌ en el sell-out | Evaluador RR-PROMO (otra pantalla, otro archivo) | NO MEDIDO en local: su fuente (`v_seller_sales_lines`) necesita la «pierna Kepler» de la migración `20260929120000`, que no se puede aplicar en la base local |
| Código de promoción | 🟡 | Sell-out «Solo promos» (cada código es un renglón) · ranking de MKT (por código, canal, sucursal y vendedor) | **Los dos dan distinto «dinero de la promoción»**: el sell-out suma el renglón del código (precio de regalo, centavos); el ranking, la venta del paquete. Un proveedor recibiría dos cifras |
| **Unidad** | 🟡 | sucursal × canal · solo promos | ⛔ **El formato «Por plaza», el del ejemplo, ignora la unidad: sale siempre en cajas.** El modo vendedor, también |

**Dictamen: no cumple como UN reporte.** El formato que Mercadotecnia ya usa cubre fechas, marca, cajas, monto
y canales (5 de 9). El resto existe repartido en **tres herramientas y cinco archivos**, con dos huecos que
cambian decisiones: **clientes** (no está en el sell-out) y **dinero de la promoción** (dos definiciones).
Lo más barato y de más valor: que **«Por plaza» respete la unidad** (extensión de [MKT.61], misma capa C2).

## 9. Bitácora

| Fecha | Qué | Evidencia |
|---|---|---|
| 2026-12-03 | Medición de unidades, clientes y permisos en prod (sólo lectura); demo local de la opción B | Consultas en el scratchpad de la sesión; capturas `opcion-b/` |
| 2026-12-03 | **[MKT.61]** en código: `SellOutExportService.buildXlsx/buildPdf` reciben `unidad` (`caja`\|`base`); `GET sell-out.xlsx/.pdf` aceptan `?unidad=base`; la pantalla la manda. En unidad del ERP: cantidad cruda con su rótulo como formato de número (sigue siendo número en Excel), la fila mixta sin total («—»), totales de columna en cajas rotulados «cjs» y nota. «Por plaza» sigue en cajas (como en pantalla) | `sell-out-export.service.spec.ts` 10 ✓ · `sell-out-unidad.spec.ts` 2 ✓ · **mutaciones**: ignorar la unidad → 3 rojas; no mandar el parámetro → 1 roja · tsc de `libs/commercial` sin errores en lo tocado · `check:pantalla comercial` 155 fallas, **0 nuevas** · `check:templates-types` ✅ · API local arranca con el `@Query` nuevo · muestra con datos inventados renderizada a PDF y revisada |
| 2026-12-03 | La descarga real desde `/comercial/sell-out` daba 500 en el stack local: la base local tenía `mv_sellout_monthly` sin `monto_neto` (su ledger marcaba la migración como aplicada) y sin `v_product_box_factor_consensus`. No era del cambio. Se alineó **sólo la base local** con un script de un uso (fuera del repo, con candados de host y `system_identifier`, ensayo con ROLLBACK antes del commit) | antes: `42703 column s.monto_neto does not exist`; después: las dos vistas con `monto_neto` y la consulta corre |
| 2026-12-03 | **[MKT.61] descarga medida en navegador** (stack local, usuario `jefe_marketing`, datos de demostración): Comercial › Reportes de venta → Año 2026 → una empresa → XLSX en Cajas, luego «Unidad del ERP» → XLSX y PDF. Los tres `200`; sólo los dos últimos llevan `unidad=base`. El archivo en unidad del ERP trae título «en unidad del ERP», encabezado «UNIDAD ERP», «TOTAL (en cajas)» con formato `cjs` y la nota; el de cajas no cambia | `XLSX` releído con ExcelJS; PDF renderizado a PNG y revisado |
| 2026-12-03 | Prueba de §9b: seis archivos generados en local (Por plaza, sucursal × canal, vendedores, solo promos, clientes, ranking por código). Para que salieran se crearon **en la base local** `analytics.v_route_plaza` y `analytics.sellout_channel_map` (sus migraciones, con ensayo previo); sin la segunda el modo vendedor daba 500 por un error tragado dentro de la transacción | archivos y scripts en el scratchpad de la sesión; `api3.log` |
| 2026-12-03 | **[MKT.65]** en código: `marcarUnidadCelda` marca `unit_mixta`; `buildXlsx` y `buildPlazaXlsx` comparten `celdaCantidad`/`celdaTotalFila`/`filaTotales`; el controller pasa la unidad también a «Por plaza»; el PDF y la pantalla ponen «—» en la celda mezclada. La celda ya no toma el rótulo de la fila cuando ella no lo trae | `sell-out-export.service.spec.ts` 14 ✓ (4 nuevas) · **mutación**: sin la regla de la celda mezclada y sin unidad en plaza → 2 rojas · `sell-out-unidad.spec.ts` 2 ✓ · tsc de `libs/commercial`: 0 errores en lo tocado · descarga real local de «Por plaza» con `unidad=base`: título «en unidad del ERP», «UNIDAD ERP», «TOTAL (en cajas)», nota |
| 2026-12-03 | **[MKT.66]** en código: `extras=csv` en `GET sell-out`/`.xlsx`/`.pdf`; «Por plaza» abre «VECINAL <plaza>» junto a su sucursal (`vecinal_aparte`); el Excel suma hojas Vendedores/Promociones/Clientes en el mismo libro (`OpcionesArchivo`); `sellOutClientes` nuevo (lee `v_kepler_sales_lines`, cuyo `preventa` es la vecinal con el mismo decode del sell-out, [VEC.7.1]); pantalla con «Agregar al Excel», recordado entre visitas | exportador 20 ✓ (6 nuevas) · **mutación**: sin hojas extra y sin neto → 2 rojas · pantalla 4 ✓ · tsc: 0 errores en lo tocado · `check:pantalla` 0 nuevas · `check:templates` ✅ · **cuadre**: con y sin vecinal aparte el gran total es idéntico y SUCURSAL+VECINAL = SUCURSAL de antes en las 15 plazas · recorrido real en local: 5 casillas → tabla con 8 columnas VECINAL → Excel con 4 hojas, `CAJAS · MONTO · MONTO NETO`, Clientes con «tickets sin cliente identificado» arriba |
| 2026-12-03 | **[MKT.63]** en código: `sellOutPerdidos` + `periodoAnterior` (servicio), hoja en el exportador, casilla «Hoja Dejaron de comprar». Identidad del cliente = su código: **medido en prod (sólo lectura)**, de 2,719 códigos que aparecen en varias sucursales 2,557 (94 %) tienen el mismo nombre en todas; en oct-2026 contar por código da 1,452 y por sucursal+código 1,475 | exportador 26 ✓ (6 nuevas) · **mutación**: periodo anterior sin el +1 y sucursal sin nombre → 3 rojas · local: nov contra oct, 8 de 319 clientes no volvieron, hoja con sucursal por nombre y canal «Vecinal» |
| 2026-12-03 | **[MKT.64]** en código: `cajasDeProductos` (lógica pura, reusa `enFiltro`), `ventaTotalProductos` en `venta()` (las líneas de `venta()` sólo traen tickets con promoción), campo `productos_cajas`, columna apagada por default. **Arbitrado en prod (sólo lectura)**, oct-2026, 12 SKU más vendidos: contra el sell-out de Kepler la diferencia es (1) las **camionetas**, que [MKT.64] sí suma con la regla del ranking, y (2) en sucursales de −0.2 % a −4.2 %, que son las **re-facturas**: con ellas las líneas cuadran con el sell-out a ±0.3 % (59108: 58,134 vs 58,088). [MKT.64] las excluye como el ranking; el sell-out las suma ([MKT.49]). Se declara en el subtítulo | lib 4 ✓ + view 3 ✓ nuevas · **mutación**: sin dividir entre el factor → 3 rojas · specs de MKT existentes: lib 159 ✓, view 85 ✓ · `check:pantalla` mkt-ranking 0 fallas · local: DM002 → 163 cajas = 3,912 piezas ÷ 24 |
| 2026-12-03 | NO MEDIDO: [MKT.64] la parte de camionetas contra el sell-out (usa la misma pierna que el ranking, sin contraste propio) · el PDF del Reporte MKT con la columna nueva, visto (sólo pruebas del armador) · [MKT.63] con datos reales |
| 2026-12-03 | NO MEDIDO: [MKT.66] con datos reales (la base local es de demostración: los conteos de clientes no dicen nada del negocio) · la pantalla a 390 px (la rejilla se apila en una columna por diseño, sin captura) · el PDF no lleva las hojas extra ni el neto (sí la columna vecinal) — declarado en el rótulo «Agregar al **Excel**» | — |
| 2026-12-03 | NO MEDIDO en navegador: **el rótulo por renglón (PZA/PAQ/KG) y la fila mixta**. En la base local `analytics.v_unit_truth` no tiene ningún `base_label` (0 de 112,320 filas), así que la API manda `unit: null` y el archivo sale sin rótulo, que es lo correcto («no se inventa»). Esos dos casos sólo están cubiertos por las pruebas unitarias y la muestra con datos inventados; se miden en prod después del despliegue | consulta local a `v_unit_truth`; JSON de `/sell-out` (22 filas, `base_label` null en todas) |
| 2026-12-03 | **[MKT.67]** en código: `PROMOS_TABS` = sólo Ranking (los otros renglones comentados, con su porqué); menú lateral de MKT = Ranking (`/mkt/ranking`, mismas llaves) · Acuerdos (`/mkt/acuerdos`, las tres llaves de su guard) · Sell-out | `promos-tabs.spec` 7 ✓ · **mutación**: devolver Acuerdos a la lista → 3 rojas · tsc: 0 errores en lo tocado · local con `jefe_marketing`: `/mkt` cae en el Ranking, 0 listas de secciones en Ranking y Acuerdos, menú «Ranking · Acuerdos · Sell-out» con Acuerdos activo y «Nueva promoción» a la vista (capturas) |
| 2026-12-03 | NO MEDIDO: [MKT.67] con un usuario de plaza (sólo `MKT_AGREEMENT_EVIDENCE_SUBIR`): por código ve sólo «Acuerdos»; sin captura | — |
| 2026-12-04 | Prueba de la alta en local: **MKT-0001** levantada desde `/mkt/acuerdos/nueva` con `jefe_marketing` (alta 201 · evidencia 201 · autorizar 201; fila leída en la base local, identificador verificado antes de escribir). Encontró el hallazgo del buscador de proveedores (D7) | capturas en el scratchpad de la sesión |
| 2026-12-04 | **[MKT.68]** en código: `clasificarCodigos` (regla pura, reusa `rangosSeCruzan` y `mecanicaDePromocion`) · `codigosKepler` reescrito sobre `leerPromosKepler`, la línea, las camionetas y `ultimasVentas` (en caché) · diálogo en el expediente. **Medido en prod (sólo lectura, hoy):** 225 códigos; 105 con venta en la línea en 28 días (1.4 s), 33 en camionetas (0.2 s), **1 (`83775`) sólo en camioneta**: sin la ruta habría salido libre; por venta, 106 ocupados y 119 libres | lib 5 ✓ · view 4 ✓ · **mutación**: sin la venta reciente → 2 rojas, sin el cruce de fechas → 1 roja · lib MKT 167 ✓ · `check:pantalla` expediente 0 fallas · tsc: 0 errores en lo tocado · local: 4 entradas inválidas → 400, diálogo «Libres 222 · Ocupados 10», ocupados con «(mayoreo, mostrador, vecinal, ruta)», «Usar» llena el campo y corre [MKT.55], 0 escrituras |
| 2026-12-04 | **[MKT.68] de punta a punta en local, escribiendo** (base local verificada por su identificador; sólo se permitían escrituras a promociones): en MKT-0001 «Usar» el primer libre (`00249`) → «Agregar» 201 → se levantó MKT-0002 (HERSHEY MEXICO, ligado al catálogo, 15 dic → 15 ene) → desde MKT-0002 `00249` sale **ocupado** «Está en otra promoción en estas fechas · MKT-0001» y desaparece de los libres (222/10 → 221/11) → anotarlo igual da 409 con el aviso de cruce | filas leídas en la base local; capturas en el scratchpad |
| 2026-12-04 | **[MKT.69]** en código: ruta `/mkt/sell-out` (mismo componente y guard que Comercial, `data.casa = 'mkt'`), la pantalla oculta la barra de Comercial en esa casa, el menú de MKT apunta ahí. Permiso medido en prod (sólo lectura): `COMMERCIAL_SELLOUT_VER` = true en `marketing` y `jefe_marketing` | `mkt-sell-out-casa.spec` 3 ✓ (árbol real de rutas) · **mutación**: sin guard ni marca de casa → 1 roja · `check:pantalla` comercial-sell-out 0 NUEVAS (3 en deuda declarada, de antes) · local: entrando por el menú de MKT, URL `/mkt/sell-out`, «Sell-out» activo en MERCADOTECNIA, 0 barras de Comercial, tabla con 50 filas, XLSX descargado; `/comercial/sell-out` intacto con su barra |
| 2026-12-04 | **[MKT.58] «Sin venta en su canal»** en Ranking › Vendedores (pedido del dev: «que estén ahí aunque no vendan»): sale de la **plantilla de rutas** —vecinal: rutas del catálogo con persona asignada y clave de Kepler; ruta directa: camionetas de la configuración de comisiones que no son ya rutas vecinales— y no de la venta. «Sin venta» sólo si no hay ni un ticket en NINGÚN canal; si vendió por otro, se dice dónde («No vendió en vecinal; sí en crédito, telemarketing, mostrador (69 tickets)»). Sucursales y Telemarketing no tienen plantilla en la Suite: ahí no se pinta y la nota lo dice. Sin plantilla en el canal la pantalla dice «No hay plantilla…», nunca «todos vendieron». **Medido en prod (sólo lectura), semana 48:** quien vendió sin promociones ya salía ([MKT.58]: +12 Sucursales, +4 Telemarketing, +2 Ruta directa); faltaban las camionetas **321 y 322** (sin venta) y la ruta **20005** (vendió, pero no vecinal). La regla real, corrida con esos datos, da exactamente esos 3; `1V002` (en la configuración de comisiones, pero vende vecinal) NO sale | lib `mkt-plantilla-ruta.spec` 4 ✓ + view `mkt-sin-venta.spec` 5 ✓ · **mutación**: sin excluir a quien ya vendió → 2 rojas; todo «sin venta» → 1 roja · lib MKT 172 ✓ · view ranking 45 ✓ · tsc 0 en mkt-ranking · `check:pantalla` 0 · consulta nueva 0.15 s la semana / 0.7 s el mes (prod) · local: base sin plantilla → «No hay plantilla de rutas…» en Todos/Vecinal/Directa y el grupo no se pinta en Sucursales/Telemarketing; con el resultado de prod inyectado: 3 / 1 / 2 filas por pestaña |
| 2026-12-04 | **[MKT.70]** En el panel de la promoción del Ranking, «Objetivos» sube ARRIBA (debajo de sus cifras, antes de «Dónde se vendió»): el dev la abría y no podía editar «al instante» porque la sección ([MKT.52], ya en `main`) quedaba al fondo, debajo de dos tablas. Sólo se movió el bloque de la plantilla; la lógica y lo que se guarda no cambian | pantalla 40 ✓ · `check:pantalla` 0 · con la foto de prod (sólo lectura): orden «Objetivos · Dónde se vendió · En qué sucursales», primer campo a 275 px en una pantalla de 900 (se ve sin bajar) |
| 2026-12-04 | **[MKT.71] Objetivo global de la promoción** (el dev eligió «aparte de los renglones» sobre «repartirlo»): columna `commercial.mkt_ranking_promos.objetivo_global_semanal` (migración `20261204124625_mkt71_objetivo_global_promo`, generada, idempotente, CHECK 0 < x ≤ 1,000,000; aplicada SÓLO en local); sin filtros el avance de la promoción se mide contra el global (prorrateado como los renglones), con filtro de canal/sucursal/zona manda la suma de los renglones (el global no se reparte); la respuesta trae `objetivo_fuente`, `objetivo_renglones` y `objetivo_global_semanal`; `PUT promos/:id/objetivo-global` (GESTIONAR), crea el renglón de una promo de Kepler sólo si se fija. **Pulido de «Objetivos»** con la maqueta `docs/maquetas/MKT71-objetivos-panel-pulido.html` (aprobada sin ocultar canales): sucursal una vez con sus canales debajo y subtotal (color del servidor), cajas sin borde para el automático, tarjeta del objetivo de la promoción con su avance, pie pegado abajo. Medido en prod antes (sólo lectura): `mkt_ranking_promos` 2 renglones; 2 promociones con 11 objetivos | lib `mkt-objetivo-global.spec` 4 ✓ · view `mkt-objetivo-global.spec` 4 ✓ · lib MKT 176 ✓ · tsc 0 en mkt-ranking · `check:pantalla` 0 antes y después · migración local: ensayo, aplicar y re-aplicar OK; CHECK rechaza 0, −5 y 1,000,001 · **endpoint contra la base local con el payload de la pantalla**: 750 → 200, fila `750.00` por `prueba_mkt`, el Ranking mide contra el global; 0 y «abc» → 400 sin tocar la fila; sin sesión → 401; vacío → 200 y vuelve a la suma (fila null) · pulido con la foto de prod: 8 sucursales / 19 canales, borde de la automática transparente, pie a la vista a media lista, 0 errores |
| 2026-12-04 | **Pruebas antes del PR** ([MKT.58] «Sin venta», [MKT.70], [MKT.71]): nuevas — pantalla `mkt-ranking.component.spec` «objetivos en el panel» 7 (monta el componente: orden, grupos por sucursal, cajas fija/automática, global, guardar global + renglón en ese orden, falla del global, vaciar = null, sin permiso), servicio `complemento.spec` «sin venta» 5, servicio `venta.spec` «global» 7, contra Postgres `mkt-objetivo-global.db.spec` 1 (migración ×2, guardar/leer la fila, CHECK, quitar; `MKT_DB_TEST_URL`, sin ella NO MEDIDO) · **mutación**: «Guardar» sin mandar el global → 3 rojas · corridas completas: lib mkt-ranking + rutas + analytics + promo-agreements 373 ✓ (20 saltadas: pruebas contra base de otros módulos), view comercial + menús 1,014 ✓ · `ngc` 0 errores · `tsc` de las pruebas: 0 en lo tocado (se arregló `texto(el: Element)` y el `fuera` del dato de prueba) | **Ajeno, NO MEDIDO para este cambio:** `layout-multitarea.spec` 19 rojas por `sinMarco` de [ICR.M22] (`882359c2a`, otra sesión) · `mkt-ranking.kepler.spec`(264) error de tipo previo · aviso NG8113 `SucursalPipe` sin uso en el expediente desde [MKT.42] |
| 2026-12-04 | NO MEDIDO / PENDIENTE: [MKT.71] la migración en prod (la aplica Edgar o el PM, una por una) · la prueba con un rol sin GESTIONAR (403) — en local no hay un usuario de sólo VER · la pantalla a 390 px |
| 2026-12-04 | NO MEDIDO: [MKT.58] «Sin venta en su canal» con la plantilla real en pantalla (la base local no la tiene; se vio con el resultado de prod inyectado) · los nombres reales de la plantilla (salen de `leerQuienTrabajaLasRutas`) | — |
| 2026-12-04 | NO MEDIDO: [MKT.68] el tiempo de la primera carga en prod (la última venta histórica tarda ~3 s y va en caché 30 min) · la pantalla a 390 px · con datos reales (la base local es de demostración) | — |
| 2026-12-18 | **Medido en prod** (sólo lectura): [MKT.57], [MKT.60], [MKT.61], [MKT.63]–[MKT.69] están en prod con #697 desde el 2026-12-04, y la migración de [MKT.71] se aplicó ese mismo día. David dejó el proyecto; lo lleva Francisco | Francisco y Claude |
