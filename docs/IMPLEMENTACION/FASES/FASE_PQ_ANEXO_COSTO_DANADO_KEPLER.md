# Anexo de PQ — El costo dañado en Kepler: el detector y el arreglo (`[PQ.112.9]`, 2026-12-05)

> Fase **PQ** (`/compras/pedido`). Nace del [anexo R](FASE_PQ_ANEXO_RECEPCION_EN_KEPLER.md): `[PQ.112.2]` midió que
> Kepler no convierte unidades en ningún paso, `[PQ.112.8]` contuvo las OC de la Suite en `CJA` y `[PQ.112.7]` (DR6)
> cerró la llave. Lo que entró ANTES sigue en Kepler. Este anexo es su C0.
> Todo lo medido: `pg-prod` en sólo lectura (`system_identifier` 7688376744939610156), 2026-12-05.

## 1. El pedido

Francisco: *«una vista para detectar qué movimientos fueron hechos con unidades y precios erróneos por cómo se va
disparando el costo promedio vs costo estándar, y sugerir el arreglo para después hacerlo directamente en la
Suite»*. `[PQ.112.7]` cerró la llave (las OC de la Suite nacen en unidad base desde la noche del 02-dic: 101 de 101
renglones de cajas enteras, con 12 de bulto, medidos el 05-dic), pero lo que entró antes sigue en Kepler y se propaga.

## 2. Cómo valúa Kepler, medido

- Las salidas salen a **valor / existencia** de `kdik`, `(c7+c8−c9)/(c4+c5−c6)` (`c5`/`c8` entradas y `c6`/`c9` salidas
  acumuladas). En 1,654 productos donde esa cifra y `c16` difieren, la última salida fue a valor/existencia en
  **1,634** y a `c16` en **3**. `c16` es el costo de la última entrada ([ERP_KEPLER §2.1](../../ERP_KEPLER.md) lo
  llamaba promedio; corregido).
- No hay movimientos de sólo valor (0 en 120 días): el costo se corrige con ajustes que mueven cantidad. El `N-A-30`
  entra al promedio vigente por defecto (668 de 782) pero acepta otro costo (146 de 782).
- ⚠️ Leer `kdik.c6` como «existencia» es un error (son salidas acumuladas). La lista del 02-dic de costos dañados
  (fuera del repo) arrastra ese error en sus columnas de existencia y valuación.

## 3. Cómo se propaga, con un caso

El 17210 en la 00, que recibe y reparte el mismo día:

| Fecha | Documento | Qué pasó | Existencia | Promedio |
|---|---|---|---|---|
| 28-nov | `X-A-40` 0010404 | entran 10 «CJA» —eran 10 bultos de 20 PAQ— por $4,224.14 | 0 → 10 | → $422.41 |
| 02-dic | `U-D-41` 0002015 | salen 200 PAQ a la 07, valuados al promedio: **$84,482.80** | 10 → −190 | $422.41 |
| 03-dic | `U-A-50` en la 07 | la 07 los recibe al costo del renglón: $4,224.00 | — | sano |

Hoy la 00 dice existencia **−190** y valor **−$80,258.66**: el sobrevalor no viajó, quedó como hueco. **Cancelar la
entrada mala y recapturarla no lo tapa** (Compras lo hizo con 3 casos el 02-dic): el 68514 de la 08 quedó con promedio
**negativo** (−$188.30) y sus ventas del 04-dic salieron con costo negativo.

## 4. La ficha del día también puede estar mal

23 productos recibieron el mismo costo y precio (61.28 / 61.28 / 1102.95, precio $80.08) en las 9 sucursales, ficha
por ficha, el 02-dic de 19:47 a 20:37 y el 03-dic de 18:26 a 19:01 (hora de México); al 05-dic, 21 siguen así en alguna
sucursal (dos, en las 9). Ninguna venta salió a $80.08 (603 remisiones y 17 facturas desde el 02-dic). Ningún camino de
producción de la Suite escribe `kdii`. Antes pasó con otro valor (564.96) que ya se corrigió. Por eso el detector
juzga contra dos fichas.

## 5. El detector: `analytics.v_kardex_entry_cost_anomaly`

Una fila por ENTRADA anómala del almacén principal, desde el 01-sep, sin documentos cancelados. Cada entrada se
compara contra dos fichas: la del día (`analytics.kepler_ficha_history`, desde el 04-nov; antes, su primera versión
entera) y la de hoy. **Es anómala sólo si NINGUNA de las dos la da por sana**: una ficha pegada no puede inventar un
patrón contra una entrada que la otra ficha explica. Gana un patrón (primero contra la ficha del día); sin patrón, se
mide contra la ficha más cercana.

| Patrón | Regla | Qué significa | Corrección |
|---|---|---|---|
| `box_counted_as_base_unit` | renglón fuera de la unidad base, costo ÷ referencia ≈ el factor de esa unidad (o de la caja, si la unidad no está en la ficha), ±25 % | contó cajas como unidades base: existencia corta, promedio inflado | cantidad × factor, costo ÷ factor — **la única que se calcula** |
| `box_price_on_base_unit` | renglón en unidad base a costo ≈ factor de caja | o la cantidad va en cajas o el precio es de caja: lo decide la factura | — |
| `smaller_unit_counted_as_base_unit` | renglón fuera de la unidad base a menos de ⅓ de la referencia | parece una unidad menor contada como base (los ZUKO: sobres contados como paquetes) | **ninguna**: da un «n» sugerido, porque el precio no lo fija (los ZUKO salen 7 u 8 según la sucursal) |
| `cost_out_of_range` | sin patrón, > 3× o < ⅓ | precio mal capturado, sin firma de unidad | — |

Cada fila trae el promedio antes (última salida de un día anterior) y después: calculado con el modelo acumulado de
Kepler sobre la existencia previa `c17` (también con existencia negativa) y observado en la primera salida de un día
posterior. `inherits_current_avg` marca un AJUSTE (documento N) capturado al promedio vigente: no es la causa, sólo
heredó el daño. Una compra o un traspaso traen su propio costo, así que repetir el mismo error NO es heredar.
`references_compared` dice contra cuántas fichas se juzgó (8 entradas sólo tuvieron una).

## 6. El arreglo: `analytics.v_kepler_cost_repair`

Una fila por plaza × producto con daño HOY: `root_anomaly` (con entrada culpable, y no resuelta: si todas sus
entradas tuvieron un ajuste después y el producto está sano, ya no se lista) · `avg_not_positive` (existencia positiva
con valor ≤ 0) · `avg_out_of_range` (promedio a más de 3× de la referencia) · `value_without_stock` (existencia 0 con
valor de al menos una unidad y al menos $100: deforma el promedio de la próxima entrada).

- **Referencia:** la ficha de hoy. Si su costo saltó 3× o más contra la última versión con OTRO costo (sin cambiar la
  unidad base), gana la versión que respalda la mediana del promedio de las **otras** sucursales con existencia y valor
  positivos; el promedio de la propia sucursal no cuenta, porque es el que el error dañó (el REYMA de la 03 tiene
  $2,030 por paquete contra $21.64). Sin otras sucursales, la de hoy, declarada `card_today_unverified`.
- **Paso 1 — poner en cero:** `N-D-30` de toda la existencia si es positiva, `N-A-30` si es negativa, al promedio
  vigente; por lo medido en §2 deja existencia y valor en 0. Con existencia 0 y valor: meter 1 unidad y sacarla.
- **Paso 2 — cargar lo real:** `N-A-30` de la existencia meta al costo de referencia.
- **Calculable** sólo si toda la causa es «caja contada como unidad base», sin ajuste después, con meta no negativa
  y con costo de referencia. Meta = existencia de Kepler + lo que faltó en esas entradas. **Todo lo demás pide
  conteo** (`needs_count`) y no dibuja ni la cantidad del paso 2 ni el efecto: sin contar no se sabe si está mal la
  cantidad o el costo (el Trompo de la 00: 11,400 a $2.26 contra $69 de ficha y de red), y revaluar inventaría valor.
- `value_effect` = lo que sube o baja el valor del inventario con el arreglo (sólo en los calculables).

## 7. Controles y tamaño (05-dic)

- **Control positivo:** de los 42 costos dañados de la lista del 02-dic salen 39; los otros 3 son las entradas que
  Compras canceló y recapturó (Kepler borró su kardex).
- **Control negativo:** los productos con ficha pegada (Snickers, Boing, Totis, agua gasificada, Kisses) no salen.
- **Contra Postgres real:** `test-newdb-pq1129-costo-danado.js`, **24 de 24**, con el SQL pasado por la conversión
  real de knex, tres mutantes de datos y **cinco mutantes del código** que la ponen en rojo (la expresión regular con
  signo de interrogación, una compra que «hereda», la red que se cuenta a sí misma, arreglo calculable con cualquier
  causa, y sin la regla de «ninguna ficha la da por sana»).
- **Tamaño:** **426 entradas anómalas** desde el 01-sep (~15 s; 340 causas, 86 ajustes que sólo heredaron) y **857
  plaza × producto con daño** (~19 s): **88 con arreglo calculable** ($6.1 M de efecto absoluto) — ésos van primero —,
  152 con causa raíz que pide conteo, 324 con promedio fuera de rango, 63 con valor ≤ 0 y 230 con valor sin
  existencia.
- **Sin juzgar, y se declara:** 788 entradas en unidad base de 479 plaza × producto cuya ficha no tiene estándar
  (`.01` o vacío). Ninguna entrada FUERA de unidad base queda sin referencia.

## 8. La revisión independiente (05-dic) y lo que cambió

Antes de enviar el PR, una revisión con ojos frescos (sólo lectura) encontró 13 defectos confirmados. Se corrigieron:
el «n» de la unidad menor se inventaba de cualquier precio barato; una ficha pegada colaba un patrón contra una
entrada que la otra ficha daba por sana; el mismo error repetido se leía como «hereda»; precio de caja, unidad menor y
fuera de rango producían planes «calculables»; la red incluía a la propia sucursal; el desempate por la ficha más
cercana no se aplicaba; el salto de la ficha sólo comparaba las dos últimas versiones; el promedio estimado suponía un
reinicio con existencia negativa; un plan sin referencia vaciaba la existencia sin recargarla; las causas ya resueltas
seguían listadas; la existencia 0 con valor no se veía. También: el cruce con cancelados ahora exige el mismo almacén
(`kdm1.c1`, 6,297 de 6,297), los ajustes posteriores cuentan cualquier documento N, y la versión de la ficha se toma
entera. ⛔ Y al corregir apareció uno más, que la prueba no veía: **el cliente pg de knex convierte TODO signo de
interrogación del SQL en $n, también dentro de una cadena**, así que una expresión regular con `?` habría llegado rota a
prod y las vistas habrían salido casi vacías sin error. La migración ya no lleva ninguno y la prueba usa la conversión
real de knex.

## 9. Lo que NO hace

No escribe en Kepler: que la Suite capture los ajustes es **DR11** (§10). Límites declarados: el kardex no trae hora
(el orden dentro de un día no se conoce); sólo almacén principal, no rutas; si el mismo error está en varias
sucursales, la mediana de la red también se contamina (el PEPPER 17182); la meta es una sugerencia. Siguen C2
(lectura por sucursal; si no alcanza, materializar de noche, que es costo y no copia) y C3 (pantalla en Compras e
Inventarios). Mientras tanto, la lista sirve para que Compras corrija a mano en Kepler los casos calculables.

## 10. Decisión a firmar

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **DR11** (2026-12-05) | ¿La Suite escribe en Kepler los ajustes que propone el detector del costo dañado? | (a) no: la Suite muestra el arreglo y Compras lo captura en Kepler · (b) sí, con interruptor por sucursal, ensayo con ROLLBACK y una persona que firma cada ajuste | **(a) primero.** Kepler no tiene triggers: un ajuste escrito por la Suite tiene que dejar kardex, existencia y valuación como los deja Kepler, y eso no tiene testigo (es lo mismo que pide D37 en el anexo R). **(b)** cuando la comparación del testigo de `[PQ.112.1]` (anexo R: qué columnas cambia una orden de entrada) cubra también el `N-A-30`/`N-D-30`. |

## 11. Items

- **`[PQ.112.9]`** 🧪 2026-12-05 — **C0 — El detector del costo dañado en Kepler y su arreglo.** Dos vistas derivadas en
  vivo del ODS: `analytics.v_kardex_entry_cost_anomaly` (qué entrada, con qué patrón, cómo movió el promedio) y
  `analytics.v_kepler_cost_repair` (qué hacer hoy en Kepler, en dos pasos, con su efecto en el valor sólo cuando es
  calculable). Migración `20261205090001` (sólo vistas). Controles: 39 de 42 de la lista del 02-dic (los 3 restantes,
  cancelados y recapturados), cero falsos positivos de las fichas pegadas, prueba contra Postgres real 24/24 con cinco
  mutantes de código. Falta: aplicar la migración, C2 (lectura), C3 (pantalla) y **DR11**.

## 12. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-05 | **Revisión independiente antes del PR**: 13 defectos confirmados, todos corregidos (§8), y uno más al corregir: knex convierte todo signo de interrogación del SQL, también dentro de cadenas. Con eso, 857 plaza × producto, **88 calculables** y el resto pide conteo sin dibujar efecto; prueba 24/24 con cinco mutantes de código en rojo | Claude |
| 2026-12-05 | **C0 del detector**, pedido de Francisco. Medido: Kepler valúa las salidas a valor/existencia de `kdik` (1,634 de 1,654; `c16` es la última entrada) y no tiene movimientos de sólo valor; el 17210 de la 00 quedó en −190 y −$80,258.66 por 10 «CJA» que eran bultos; 23 productos con un costo y precio pegados en las 9 sucursales (02 y 03-dic). Nace **DR11** | Claude |
