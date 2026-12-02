# ICR · Anexo — Análisis de línea base del cuadre a cero (2026-12-01)

> Pedido por Edgar el **2026-12-01**: *«toda métrica la debemos de sacar de un análisis que se genere»*.
> Este anexo es la **salida literal** de [`database/scripts/icr/analisis-cuadre-a-cero.js`](../../../database/scripts/icr/analisis-cuadre-a-cero.js),
> corrido contra **producción en sólo lectura** (verificado por `system_identifier`), más su lectura.
> **Cada cifra del [plan](FASE_ICR_PLAN_CUADRE_A_CERO.md) cita una de estas mediciones (A1…A9).** Una cifra sin
> medición se declara NO MEDIDA. Para refrescarlo: `node database/scripts/icr/analisis-cuadre-a-cero.js <salida.md>`.

## Lectura — lo que dicen los números, y lo que NO

| # | Hallazgo | Medición | Qué NO dice |
|---|---|---|---|
| H1 | **La empresa ya hace un inventario trimestral en Kepler** (marzo, junio y septiembre de 2026 en 02, 03, 04 y 05; septiembre en 01 y 06), fuera de la Suite | A1 | Cuánto tardó cada uno ni quién contó |
| H2 | **Entre 23 % y 61 % de los productos contados cuadraron** con el sistema en septiembre; el resto llevó ajuste. Yurécuaro sube trimestre a trimestre (45 → 54 → 61 %); 8 Esquinas está plana (42 → 42 → 42 %) | A1 | Que el 61 % sea «bueno»: la referencia publicada es 95–98 % (GAO) |
| H3 | **07, 08, 06 (agosto) y el CEDIS registraron carga inicial, no un conteo**: todo lo contado entró como sobrante | A1 | — |
| H4 | ⭐ **Lo que nadie contó sigue en positivo, y casi no se mueve.** Tras el último inventario, entre 48 y 550 productos por sucursal que ya existían no se contaron y hoy siguen con existencia. De ellos, **77–95 % no se ha vendido desde entonces**, contra **10–23 % en lo que sí se contó** (control). Es la firma de la existencia fantasma que el cuadre a cero viene a borrar | A3 | Que TODO sea fantasma: puede haber mercancía muerta en un lugar que nadie revisó. Por eso cada uno exige recuento antes del cero |
| H5 | **Hay entre 191 y 794 productos con existencia negativa** por sucursal | A2 | Cuántos se resolverían solos con un documento atrasado |
| H6 | ⛔ **El valor de las diferencias de Kepler no es confiable**: el sobrante más caro de Yurécuaro en junio se valuó a $949.25 la **pieza** de un producto de 60 g, que es el costo de una caja | A1b | Cuántos renglones tienen el mismo defecto: NO MEDIDO |
| H7 | ⛔ **La regla «una diferencia múltiplo del empaque es error de unidad» no tiene señal aquí**: las diferencias son múltiplo del factor **menos** veces (6.9 % y 10.0 %) que lo simplemente contado (11.9 %, control) | A4 | Que no haya errores de unidad: sólo que esta prueba no los encuentra |
| H8 | **Sólo 2 de 8 tiendas tienen mapa de ubicaciones** (Padre Hidalgo: 471 de tienda; Yurécuaro: 286 de tienda y 38 de bodega). Las otras seis, cero o casi cero | A5 | Cuántas ubicaciones físicas tiene cada tienda: NO MEDIDO (lo cuenta el capitán) |
| H9 | **La Suite no ha cerrado un solo inventario**: 14 folios, 12 cancelados, 2 abiertos hoy, 0 reconciliados | A6 | — |
| H10 | **El ritmo de conteo todavía no se puede medir**: 27 capturas de 2 personas en el arranque del piloto | A7 | Ningún ritmo: se vuelve a correr al cerrar el folio |
| H11 | **El domingo las tiendas no operan**: 5 documentos de venta en 90 días, contra 1,825–5,053 los demás días | A8 | Las horas exactas de cada sucursal (el documento es un corte de caja, no un ticket) |
| H12 | **La clase A tiene entre 281 y 811 productos por sucursal** | A9 | — |

---

system_identifier: `7688376744939610156` (prod viva)

## A1 · Inventarios físicos registrados en Kepler, por sucursal y fecha (exactitud por renglón)

> exactitud = productos contados que NO generaron ajuste / productos contados. tipo = carga_inicial cuando todo lo contado entró como sobrante (no es un conteo).

| suc | fecha | contados | sobrantes | faltantes | tipo | exactitud_pct |
|---|---|---|---|---|---|---|
| 00 | 2026-09-30 | 127 | 127 | 0 | carga_inicial | 0.0 |
| 01 | 2026-09-11 | 2861 | 897 | 1296 | conteo | 23.3 |
| 02 | 2025-11-19 | 3 | 0 | 2 | conteo | 33.3 |
| 02 | 2025-11-20 | 9 | 3 | 1 | conteo | 55.6 |
| 02 | 2025-11-21 | 2403 | 632 | 1105 | conteo | 38.1 |
| 02 | 2025-11-27 | 3 | 0 | 3 | conteo | 0.0 |
| 02 | 2025-11-28 | 162 | 54 | 109 | conteo | 4.9 |
| 02 | 2026-01-08 | 2141 | 615 | 1016 | conteo | 34.3 |
| 02 | 2026-01-29 | 2289 | 2286 | 24 | carga_inicial | 0.0 |
| 02 | 2026-03-21 | 2360 | 431 | 644 | conteo | 54.4 |
| 02 | 2026-06-16 | 2261 | 438 | 763 | conteo | 46.9 |
| 02 | 2026-09-23 | 2370 | 422 | 722 | conteo | 51.7 |
| 03 | 2026-03-24 | 2233 | 491 | 807 | conteo | 41.9 |
| 03 | 2026-06-23 | 2104 | 468 | 758 | conteo | 41.7 |
| 03 | 2026-09-22 | 2228 | 474 | 826 | conteo | 41.7 |
| 04 | 2026-03-25 | 1610 | 323 | 559 | conteo | 45.2 |
| 04 | 2026-06-15 | 1623 | 313 | 434 | conteo | 54.0 |
| 04 | 2026-09-17 | 1567 | 264 | 346 | conteo | 61.1 |
| 05 | 2026-03-31 | 2095 | 430 | 500 | conteo | 55.6 |
| 05 | 2026-06-17 | 1974 | 367 | 472 | conteo | 57.5 |
| 05 | 2026-09-10 | 2089 | 382 | 480 | conteo | 58.7 |
| 06 | 2026-08-14 | 2873 | 2873 | 0 | carga_inicial | 0.0 |
| 06 | 2026-09-04 | 2948 | 591 | 601 | conteo | 59.6 |
| 07 | 2026-09-07 | 2539 | 2539 | 0 | carga_inicial | 0.0 |
| 08 | 2026-09-18 | 2908 | 2907 | 0 | carga_inicial | 0.0 |

_25 filas · 2119 ms_

## A1b · Control del valor: los 8 sobrantes más caros de Yurécuaro 15-jun-2026

> Si el costo unitario viene en otra unidad que la cantidad, el valor de la diferencia es falso.

| sku | unidad | sobrante | contado | costo_unit | importe |
|---|---|---|---|---|---|
| 20607 | PZA | 370 | 198 | 949.25 | 351223 |
| 31126 | PZA | 930 | 864 | 112.89 | 104988 |
| 08057 | PZA | 242 | 256 | 249.15 | 60294 |
| 88031 | PZA | 455 | 413 | 106.25 | 48344 |
| 02101 | PZA | 165 | 170 | 248.91 | 41070 |
| 95848 | PZA | 188 | 200 | 102.00 | 19176 |
| 42055 | PZA | 152 | 162 | 87.12 | 13242 |
| 65008 | PZA | 170 | 144 | 68.82 | 11699 |

_8 filas · 156 ms_

## A2 · Universo HOY por sucursal: productos con existencia positiva y negativa (almacén principal)

> Con cuadre a cero, un negativo no encontrado pasa a 0: entra al folio. sin_costo = existencia ≠ 0 sin costo en kdik.

| suc | positivos | negativos | sin_costo |
|---|---|---|---|
| 01 | 3394 | 794 | 391 |
| 02 | 2875 | 338 | 106 |
| 03 | 3099 | 498 | 94 |
| 04 | 2035 | 219 | 81 |
| 05 | 2309 | 191 | 62 |
| 06 | 3066 | 363 | 149 |
| 07 | 2701 | 268 | 130 |
| 08 | 3015 | 408 | 184 |

_8 filas · 318 ms_

## A3 · Lo NO contado en el último inventario que existía antes y HOY sigue en positivo, con su CONTROL

> «ya existía» = última compra anterior al inventario. pct_sin_venta = de esos, cuántos no se han vendido desde. CONTROL = la misma proporción en lo que SÍ se contó.

| suc | ultimo_inventario | no_contado_positivo | pct_sin_venta | control_pct_sin_venta_contados |
|---|---|---|---|---|
| 01 | 2026-09-11 | 278 | 84.5 | 10.2 |
| 02 | 2026-09-23 | 373 | 94.1 | 18.8 |
| 03 | 2026-09-22 | 550 | 94.9 | 10.6 |
| 04 | 2026-09-17 | 288 | 92.4 | 23.0 |
| 05 | 2026-09-10 | 290 | 92.8 | 16.5 |
| 06 | 2026-09-04 | 48 | 77.1 | 14.4 |
| 07 | 2026-09-07 | 0 | — | — |
| 08 | 2026-09-18 | 0 | — | — |

_8 filas · 11855 ms_

## A4 · Diferencias que son múltiplo exacto de un factor de empaque (2026, sucursales 01–06), con CONTROL

> CONTROL = cantidades contadas en las actas. Si las diferencias no son más «múltiplo» que lo contado, la regla «múltiplo = error de unidad» no tiene señal aquí.

| grupo | con_factor | pct_multiplo |
|---|---|---|
| control: contado | 31370 | 11.9 |
| faltante | 8614 | 6.9 |
| sobrante | 8599 | 10.0 |

_3 filas · 811 ms_

## A5 · Ubicaciones dadas de alta por sucursal y zona (T = tienda, B = bodega)

> El mapa es el universo de cobertura del cuadre a cero.

| suc | zona | ubicaciones | con_orden | pasillos |
|---|---|---|---|---|
| 00 | T | 1 | 1 | 1 |
| 01 | T | 471 | 471 | 11 |
| 03 | (sin zona) | 1 | 0 | 0 |
| 04 | B | 38 | 38 | 3 |
| 04 | T | 286 | 286 | 5 |
| 05 | (sin zona) | 3 | 0 | 0 |

_6 filas · 14 ms_

## A6 · Folios de conteo de la Suite por estado

| status | folios | desde | hasta | reconciliados |
|---|---|---|---|---|
| cancelled | 12 | 2026-06-15 | 2026-12-01 | 0 |
| counting | 2 | 2026-12-01 | 2026-12-01 | 0 |

_2 filas · 6 ms_

## A7 · Ritmo de captura en los folios vivos (huecos de más de 10 min no cuentan)

> Muestra chica: es el arranque del piloto, no un ritmo. Se vuelve a correr al cerrar el folio.

| folio | slot | personas | capturas | min_activos | capturas_por_hora_persona |
|---|---|---|---|---|---|
| INV-2026-00015 | count_1 | 1 | 12 | 0.6 | 1136.4 |
| INV-2026-00017 | count_1 | 2 | 27 | 26.2 | 61.9 |

_2 filas · 5 ms_

## A8 · Documentos de venta POS (U-D-10) por día de la semana, últimos 90 días, sucursales 01–08

> isodow 1 = lunes … 7 = domingo. Es un documento por corte de caja, no por ticket: mide cuándo opera la tienda, no cuánto vende.

| dia | docs | primera_hora | ultima_hora |
|---|---|---|---|
| 1 | 2264 | 07 | 17 |
| 2 | 5053 | 06 | 20 |
| 3 | 2055 | 07 | 20 |
| 4 | 2036 | 07 | 17 |
| 5 | 3010 | 06 | 20 |
| 6 | 1825 | 07 | 18 |
| 7 | 5 | 12 | 14 |

_7 filas · 2696 ms_

## A9 · Clases ABC vigentes por sucursal (analytics.v_abc_class)

| suc | clase | productos |
|---|---|---|
| 01 | A | 616 |
| 01 | B | 1012 |
| 01 | C | 3209 |
| 02 | A | 646 |
| 02 | B | 919 |
| 02 | C | 2982 |
| 03 | A | 811 |
| 03 | B | 990 |
| 03 | C | 3054 |
| 04 | A | 496 |
| 04 | B | 647 |
| 04 | C | 2011 |
| 05 | A | 281 |
| 05 | B | 635 |
| 05 | C | 2526 |
| 06 | A | 514 |
| 06 | B | 860 |
| 06 | C | 2623 |
| 07 | A | 699 |
| 07 | B | 945 |
| 07 | C | 1878 |
| 08 | A | 699 |
| 08 | B | 987 |
| 08 | C | 2277 |

_24 filas · 637 ms_
