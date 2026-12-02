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

---

## Segunda corrida (2026-12-01): A11–A13

> A1–A9 se repitieron **idénticas** en esta corrida. Lo nuevo:

| # | Hallazgo | Medición | Qué NO dice |
|---|---|---|---|
| H13 | **El costo de HOY es coherente con la unidad en ~98 %** de los productos con existencia: entre 19 y 62 incoherentes por sucursal (0.7–1.9 %), según el veredicto que ya existe en `v_kepler_standard_cost`. Control independiente: de 68 marcados «costo de caja», en 62 la última compra pagó ese precio y en **0** el de la unidad base. El caso de [A1b] (SKU 20607) tiene hoy costo correcto: el error vivía en el renglón del acta de junio | A11, A11b, A11c | Entre 69 y 394 por sucursal **no se pueden juzgar** (sin costo o sin estándar): se declaran, no se dan por buenos |
| H14 | ⭐ **La existencia de las tiendas cuenta los traspasos**: `kdil` es igual al kardex completo en 99.79–100 % de los productos de 01–08, y los documentos de traspaso están en el kardex en más del 99.9 %. **La foto del corte que sale de `kdil` es coherente en tiendas** | A12, A12b | Que coincida con el «Balance de inventario» de Kepler: ninguna tienda está arbitrada contra ese reporte |
| H15 | ⚠️ **El fantasma de CEDIS no lo explica «c9 no cuenta traspasos»**: en sus SKU fantasma, `kdil`, el kardex y la existencia del último movimiento coinciden; sólo el Balance de Kepler dice 0. La causa sigue abierta | A12c | La causa |
| H16 | **El factor de caja del ERP es confiable**: coincide con la ficha de Kepler en 770 de 771. La contradicción «4.1 % contra 17 de 17» era de universo: 95.8 % de los códigos de caja vienen de Wincaja sin factor. Pero **78 códigos de caja traen un 1 de relleno**, no un dato | A13 | — |

## A11 · Costo incoherente con la unidad base: productos con existencia ≠ 0, por sucursal (01–08)

> Árbitro: el veredicto que YA existe, `v_kepler_standard_cost.peldano_reposicion` (kdik.c16 contra los peldaños de la ficha c77/c78/c79 de la MISMA sucursal). de_caja = c16 casa con el costo de la unidad dos o tres (±25 %): costo de caja sobre una cantidad en base. inverosimil = c16 < la mitad del costo base. no_resuelto = c16 ≥ 2× la base sin casar con ningún peldaño. sin_juicio = sin costo en kdik, sin estándar en la ficha o sin fila en la vista (no se puede juzgar: se declara). 2º testigo, al lado y NO sumado: cat_contradice = `v_erp_unit_cost.veredicto = contradicho_por_factor` (kdik contra el CATÁLOGO). salidas_fuera = el costo promedio de lo que YA salió (kdik.c9/c6) fuera de [0.5×, 2×] la base de la ficha: la historia de la valuación quedó contaminada aunque el c16 de hoy esté bien.

| suc | con_existencia | coherente_base | de_caja | inverosimil | no_resuelto | incoherente | pct_incoherente_de_juzgables | sin_juicio | cat_contradice | salidas_fuera |
|---|---|---|---|---|---|---|---|---|---|---|
| 01 | 4186 | 3730 | 23 | 21 | 18 | 62 | 1.6 | 394 | 106 | 468 |
| 02 | 3211 | 3054 | 16 | 23 | 5 | 44 | 1.4 | 113 | 66 | 198 |
| 03 | 3595 | 3415 | 19 | 25 | 15 | 59 | 1.7 | 121 | 108 | 312 |
| 04 | 2252 | 2123 | 15 | 12 | 13 | 40 | 1.8 | 89 | 65 | 195 |
| 05 | 2499 | 2384 | 20 | 18 | 8 | 46 | 1.9 | 69 | 55 | 139 |
| 06 | 3428 | 3239 | 20 | 14 | 5 | 39 | 1.2 | 150 | 64 | 193 |
| 07 | 2968 | 2818 | 6 | 12 | 1 | 19 | 0.7 | 131 | 61 | 164 |
| 08 | 3422 | 3195 | 31 | 11 | 0 | 42 | 1.3 | 185 | 84 | 203 |

_8 filas · 1593 ms_

## A11b · CONTROL de A11: el caso conocido, Yurécuaro (04) SKU 20607 «VUALA VAINILLA», por cada costo que lo toca

> Respuesta conocida por otro camino [A1b]: el sobrante del acta del 15-jun-2026 se valuó a $949.25 la PZA, y la ficha dice PZA $12.49 · PAQ×6 · CJA×60. Misma regla de peldaños de la vista, aplicada a cada costo. Si el renglón «acta» NO sale marcado, la regla no ve el caso y A11 no vale.

| costo_de | costo | base_ficha | razon | veredicto_peldano | veredicto_de_la_vista_hoy |
|---|---|---|---|---|---|
| kdik.c16 HOY (con el que se valuaría el ajuste) | 12.49 | 12.49 | 1.00 | base | base |
| kdik.c9/c6 (promedio de lo que YA salió) | 457.43 | 12.49 | 36.62 | no_resuelto | base |
| acta 15-jun-2026, sobrante N-A-30 (kdm2.c12) | 949.25 | 12.49 | 76.00 | no_resuelto | base |

_3 filas · 7 ms_

## A11c · CONTROL de A11 por un testigo independiente: la última compra (X-A-40 en el kardex) de cada producto juzgado

> Si «de_caja» es real, la última compra debió registrarse en otra unidad que la base y a un precio que casa con c16, nunca con el costo base de la ficha. compra_casa_c16 / compra_casa_base = precio de la compra (kdij.c13/c11) a ±10 % del c16 / del costo base de la ficha.

| grupo | productos | con_compra_en_kardex | compra_en_unidad_base | compra_casa_c16 | compra_casa_base |
|---|---|---|---|---|---|
| base | 23966 | 13225 | 11822 | 10717 | 9825 |
| unidad_dos | 127 | 46 | 7 | 40 | 0 |
| unidad_tres | 23 | 22 | 1 | 22 | 0 |

_3 filas · 1460 ms_

## A12 · ¿kdil (c4 + c8 − c9) es la suma del kardex kdij (todas las entradas y salidas, traspasos incluidos)? Por sucursal, TODOS los SKU del almacén principal

> kdil.c4 = 0 en todas las filas de 00–08 (medido), así que kdil acumula desde el inicio de la ventana del kardex. cuadra = |kdil − (ΣE − ΣS)| < 0.001. CONTROL 1 (respuesta conocida): los SKU SIN ningún traspaso (U-D-41 ni U-A-50) deben cuadrar. Prueba de poder: si c9 NO contara los traspasos, c9 = ΣS − Σ(U-D-41) en los SKU que tienen salida por traspaso: la columna c9_sin_traspasos cuenta esos casos. La fila 00 (CEDIS/oficinas, excluida del plan) va como CONTRASTE, no como cifra.

| suc | kardex_desde | skus | cuadran | pct | control_sin_traspaso | control_cuadran | con_traspaso | con_traspaso_cuadran | con_salida_traspaso | c9_cuenta_traspasos | c9_sin_traspasos |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 00 | 2024-08-09 | 5166 | 3417 | 66.14 | 1505 | 1476 | 3661 | 1941 | 3659 | 2166 | 40 |
| 01 | 2026-06-27 | 4869 | 4859 | 99.79 | 967 | 967 | 3902 | 3892 | 3694 | 3684 | 0 |
| 02 | 2026-01-29 | 4559 | 4559 | 100.00 | 1253 | 1253 | 3306 | 3306 | 1035 | 1035 | 0 |
| 03 | 2025-01-09 | 4879 | 4877 | 99.96 | 1836 | 1835 | 3043 | 3042 | 140 | 140 | 0 |
| 04 | 2026-02-18 | 3165 | 3165 | 100.00 | 1036 | 1036 | 2129 | 2129 | 122 | 122 | 0 |
| 05 | 2026-03-17 | 3459 | 3459 | 100.00 | 1447 | 1447 | 2012 | 2012 | 314 | 314 | 0 |
| 06 | 2026-08-14 | 4013 | 4006 | 99.83 | 1069 | 1069 | 2944 | 2937 | 2412 | 2412 | 0 |
| 07 | 2026-09-07 | 3533 | 3533 | 100.00 | 1409 | 1409 | 2124 | 2124 | 56 | 56 | 0 |
| 08 | 2026-09-18 | 3979 | 3979 | 100.00 | 1052 | 1052 | 2927 | 2927 | 2647 | 2647 | 0 |

_9 filas · 5899 ms_

## A12b · Los documentos de traspaso (U-D-41 enviado, U-A-50 recibido) contra el kardex de la misma sucursal, en su ventana

> Testigo independiente de kdil/kdij: los renglones de los documentos (kdm2, sin duplicados, cabecera no cancelada c43 <> C, almacén principal), de la fecha en que arranca el kardex de la plaza hasta antier. Si un traspaso falta en el kardex, también falta en kdil (A12).

| suc | doc | renglones_doc_sku | en_kardex | misma_cantidad | unidades_doc | unidades_en_kardex |
|---|---|---|---|---|---|---|
| 00 | U-A-50 | 121 | 121 | 121 | 30963 | 30963 |
| 00 | U-D-41 | 19941 | 18883 | 18883 | 5565779 | 5216211 |
| 01 | U-A-50 | 7562 | 7561 | 7561 | 2681900 | 2681900 |
| 01 | U-D-41 | 101334 | 101202 | 101202 | 2725772 | 2725772 |
| 02 | U-A-50 | 10380 | 10380 | 10380 | 659102 | 659102 |
| 02 | U-D-41 | 5614 | 5614 | 5614 | 39811 | 39811 |
| 03 | U-A-50 | 10429 | 10429 | 10429 | 1048227 | 1048227 |
| 03 | U-D-41 | 156 | 156 | 156 | 13472 | 13472 |
| 04 | U-A-50 | 6904 | 6904 | 6904 | 200756 | 200756 |
| 04 | U-D-41 | 102 | 102 | 102 | 3075 | 3075 |
| 05 | U-A-50 | 4212 | 4212 | 4212 | 322682 | 322682 |
| 05 | U-D-41 | 375 | 374 | 374 | 11132 | 11132 |
| 06 | U-A-50 | 3597 | 3597 | 3597 | 1055508 | 1055508 |
| 06 | U-D-41 | 47802 | 47721 | 47721 | 1057912 | 1057912 |
| 07 | U-A-50 | 3817 | 3817 | 3817 | 321498 | 321498 |
| 07 | U-D-41 | 49 | 49 | 49 | 5274 | 5274 |
| 08 | U-A-50 | 2555 | 2555 | 2555 | 933228 | 933228 |
| 08 | U-D-41 | 18727 | 18727 | 18727 | 931553 | 931553 |

_18 filas · 7146 ms_

## A12c · CONTRASTE: los SKU «fantasma» de la sucursal 00 que el Balance de Kepler da en 0 — kdil, kardex y la existencia que Kepler calculó en su último movimiento

> Si kdil = kardex también aquí, el fantasma NO es «c9 no cuenta los traspasos»: es que la salida no está en el kardex de 00. kepler_tras_ultimo = kdij.c17 (existencia ANTES del movimiento, la calcula el cliente de Kepler) ± c11 del último renglón. Los cuatro primeros son los que el reporte da en 0; los cuatro últimos los que cuadran al dígito (memoria del 2026-12-01).

| sku | balance_kepler | kdil | kardex | salidas_traspaso | kepler_tras_ultimo |
|---|---|---|---|---|---|
| 42029 | 0 | 189636 | 189646 | 2660 | 189646 |
| 65012 | 0 | 89388 | 89388 | 1212 | 89388 |
| 02202 | 0 | 77040 | 77040 | 5040 | 77040 |
| 42055 | 0 | 66368 | 66368 | 612 | 66368 |
| 08057 | 11648 | 11648 | 164864 | 60432 | 11648 |
| 59038 | 64512 | 64512 | 334147 | 230765 | 64512 |
| 63018 | 11544 | 11544 | 51408 | 26184 | 11544 |
| 70070 | 12540 | 12540 | 27740 | 12680 | 12540 |

_8 filas · 14 ms_

## A13 · Factor de caja: el del código CJA del catálogo contra el del ERP (`display_box_factor`), con las DOS definiciones lado a lado

> Grano: un código de barras CJA vivo (`catalog.product_barcodes`). f_erp = GREATEST(COALESCE(resolved_product_box_factor.box_factor,1),1), la misma expresión de `v_erp_stock_on_hand`. def_M44 = coinciden / TODOS los códigos CJA (el ERP siempre «tiene» factor: su vacío se publica como 1). def_M56 = coinciden / códigos CJA que SÍ traen factor. cod_sin_factor = el código no trae factor (NULL): no puede coincidir ni contradecir. erp_default = el factor del ERP es el 1 de relleno (source=default). Árbitro tercero: la ficha de Kepler (v_kepler_unit_ladder, el peldaño rotulado CJA, 01–08; ficha_ambigua = plazas con factores distintos).

| universo | codigos_cja | coinciden | def_m44_pct | con_factor_en_codigo | def_m56_pct | cod_sin_factor | sin_factor_de_wincaja | coinciden_1_contra_relleno | coinciden_mayor_a_1 | cod_mayor_a_1 | erp_default | con_ficha_cja | erp_igual_ficha | cod_con_factor_y_ficha | cod_igual_ficha | ficha_ambigua |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 · folio INV-2026-00010 (01) — universo de M44 | 521 | 21 | 4.0 | 22 | 95.5 | 499 | 499 | 7 | 14 | 14 | 14 | 473 | 473 | 15 | 14 | 0 |
| 2 · folio INV-2026-00017 (04) — el folio vivo de M56 | 42 | 3 | 7.1 | 3 | 100.0 | 39 | 39 | 2 | 1 | 1 | 2 | 40 | 40 | 1 | 1 | 0 |
| 3 · almacén 04 entero (kdil) — «los del almacén» de M56 | 526 | 17 | 3.2 | 17 | 100.0 | 509 | 509 | 3 | 14 | 14 | 5 | 483 | 483 | 14 | 14 | 0 |
| 4 · catálogo entero | 1471 | 42 | 2.9 | 43 | 97.7 | 1428 | 1428 | 12 | 30 | 30 | 78 | 771 | 770 | 31 | 30 | 0 |

_4 filas · 554 ms_
