# CANON · Anexo — La venta sale del ODS (`[CANON.2.1]`, oleada 10)

> **Pedido:** Edgar, 2026-12-07: «revisa que todo lo que no salga del ODS verdaderamente no pueda salir del mismo.
> Siempre hay que simplificar todo», y después «sigue con lo demás». La oleada 10 del
> [anexo de retiro](FASE_CANON_ANEXO_RETIRO_IMPORTERS_2026-11-05.md) es talla XL y **se planea antes de construir**.
> Este anexo es ese plan. **D4** (el push de las camionetas entra al ODS) ya está firmada (Edgar, 2026-11-17).
>
> **Estado:** plan, capa C0 medida. Nada construido. Espera D-V1…D-V4 (§5).

---

## 1. Capa C0 — lo medido hoy (prod `md`, sólo lectura, `system_identifier` 7688376744939610156)

| Qué | Medido |
|---|---|
| `analytics.sales_daily` | tabla, **3.2 GB, 5.27 M filas**. Llave `(tenant, producto, almacén, canal, día)`; **no tiene columna de fuente**: la fuente se infiere del almacén (`01`…`08`, `RUTA-2x`, `RUTA-50x`) y del canal (`tienda`, `credito`, `mayoreo`, `wincaja_*`) |
| Quién la escribe | **sólo `import-sales-fact`**, desde `mart.ventas_enriched` del consolidado: cada **~60 s** (2 días, carril `feeds-livefast`) y cada noche a las 03:00 (**13 meses**, mes por mes). Más la historia de Wincaja, congelada desde el 29-sep (sin escritor vivo) |
| De dónde sale el mart | `refresh-consolidado` cada **2 min** (720 corridas al día): por `dblink` a las 9 bases, **sólo los últimos 7 días**. Más el push de cada camioneta cada 15 min (`ruta_NN`) |
| ¿Es correcto? | `[CANON.7.6]`: 60 días × 8 sucursales, **449 de 480** sucursal-días iguales al ODS; en los **31** distintos, arbitrados contra la base de la sucursal, **el ODS acierta 31 y el mart 0**. La causa: el mart sólo rehace 7 días, y lo que Kepler corrige después nunca le llega, aunque el nocturno lo vuelva a copiar 13 meses |
| Doble conteo | el mart cuenta las rutas de Padre Hidalgo dos veces (`md_01` y `ruta_2x`); `import-sales-fact` lo deduplica en su SQL |
| Lo que el ODS NO tiene | las 5 camionetas de **Canindo** (`RUTA-501`…`505`): **~$2.2 M en 30 días** (venta a crédito y de tienda en `sales_daily`), cada una con su propio Kepler → **D4** |
| Lo intradía | las rutas de Padre Hidalgo llegan al ODS **al día siguiente** (al cerrar la camioneta); hoy sólo el push trae lo del día |

### 1.1 Quién depende de `sales_daily` (mapa del código, 2026-12-07)

⭐ **La mayoría de las pantallas YA NO la leen**: leen `analytics.mv_sales_blended` (`SALES_FACT`), que ya sale del ODS
vía `mv_kepler_sales_daily` (tabla mantenida por disparadores sobre `kdm1/kdm2` desde `[PQ.61]`). Lo que sigue atado a
`sales_daily`:

| Grupo | Lectores |
|---|---|
| **Compras / reabasto** (el corazón) | `/compras/pedido` (workbook y su Excel, venta mensual), autoabasto, inventario muerto |
| Inventario | ABC (`/inventory/abc/seleccion`) |
| Finanzas | ciclo de caja (`/finance/budget/cash-cycle`) |
| Importers de segundo nivel (8) | `sales-stats`, `demand-clean`, `inventory-health`, `replenishment-plan`, `demand-acceleration`, `sales-boxes-monthly`, `rotation`, `top-sellers` |
| Matvistas (3 con refresco) | `mv_sales_daily_wh_200d` (Mi zona), `mv_product_momentum` (Thot), `mv_sales_current_month` (**sin lector en el código**) |
| Vigilancia | `db-health` (frescura de `sales_daily`) |

Y del **mart** leen, por omisión, **5** piezas (no 7): `sales-fact`, `customer-sales` (RFM / cliente 360),
`route-push-lines`, `canindo-routes-monthly`, `reconcile-route-provenance`. Otras 3 sólo con `--source=mart`.

---

## 2. La métrica de la fase

| Métrica | Hoy | Meta |
|---|---|---|
| Sucursal-días de `sales_daily` que difieren de la base de la sucursal (60 días) | **31 de 480** | **0** |
| Corridas al día contra las 9 bases para alimentar el mart (`refresh-consolidado`) | **720** | **0** para las sucursales (queda sólo el push hasta D4) |
| Lectores por omisión del mart | **5** | **0** al cerrar D4 |

---

## 3. Dos caminos

**A — Repuntar la pierna de sucursales de `import-sales-fact` al ODS (recomendado como primer paso, talla M).**
El mismo SQL que hoy corre el mart (`mart._refresh_one`: `U/D`, `c4 IN (8,10,12)`, sin `00001/00002`), sobre
`kepler_ods.kdm1/kdm2`, que es lo que `[CANON.7.6]` comparó contra la base de cada sucursal. `sales_daily` sigue siendo
tabla (se materializa por costo: 3.2 GB que leen el pedido y 8 importers), pero **su fuente de sucursales es el ODS y
se rehace la ventana entera**, no sólo 7 días. Las rutas siguen del push (las de Padre Hidalgo ya están en el ODS al
día siguiente; lo intradía sigue del push) y Canindo del push hasta D4. Con eso, la parte de sucursales de
`refresh-consolidado` deja de tener lector y se apaga.

**B — `sales_daily` deja de ser tabla (talla XL).** Una vista sobre `mv_kepler_sales_daily` + push + historia de
Wincaja, como `mv_sales_blended`, más lo intradía. Choca con cuatro diferencias medidas en el código: `mv_kepler`
sólo tiene **días cerrados**, **no tiene costo ni tickets**, **los canales se llaman distinto** (`contado_nf`,
`preventa`) y **la regla de unidad es otra** (sin `rung_*`). Cada una cambia lo que el pedido calcula: es un cambio
de alcance de negocio, no una optimización, y va aparte (regla 15).

⭐ **Recomendación: A primero, B después de D4.** A arregla el número (31 → 0) y retira 720 corridas al día sin cambiar
qué significa ninguna columna; B se decide con D4 hecho y con los dueños del pedido mirando sus cifras.

---

## 4. Plan de A, por capas

| Capa | Item | Qué | Cómo se verifica |
|---|---|---|---|
| C0 | `CANON.2.1.1` | Comparar, para 13 meses × 8 sucursales, la pierna de sucursales del mart contra el mismo SQL sobre el ODS, por (sucursal, día, canal): filas, unidades, venta, costo | La comparación de `[CANON.7.6]` ampliada a 13 meses y al grano de `sales_daily`; cada diferencia, con su causa |
| C1 | `CANON.2.1.2` | `import-sales-fact` lee la pierna de sucursales del ODS (una sola consulta, no 9 `dblink`) | En seco contra prod: la diferencia con la tabla de hoy es exactamente la de C0 |
| C1 | `CANON.2.1.3` | `customer-sales` (RFM) lo mismo | Igual |
| C2 | `CANON.2.1.4` | Apagar la parte de sucursales de `refresh-consolidado` (el push sigue) | `mart.refresh_state` deja de moverse para `md_0x`; nadie lo lee |
| — | `CANON.2.1.5` | Borrar `mv_sales_current_month` si de verdad no tiene lector (medido en el código: ninguno) | `pg_stat_user_tables.idx_scan + seq_scan` en cero por una semana antes de borrar |

C3 no aplica: ninguna pantalla cambia; cambian los números que ya muestran (lo que hoy el mart tiene mal).

---

## 5. Decisiones

| # | Pregunta | Recomendación |
|---|---|---|
| **D-V1** | ¿A primero (repuntar, talla M) y B después de D4? | **Sí** |
| **D-V2** | Al repuntar, `sales_daily` cambia en los 31 sucursal-días que hoy están mal (y lo que salga en 13 meses). El pedido de Compras usa esa venta. ¿Se avisa a Compras antes? | **Sí**: el número de C0 por sucursal, antes de soltar |
| **D-V3** | D4 (Canindo al ODS): ¿quién y cuándo? Sin D4, el mart vive por el push | Dueño y fecha de Edgar |
| **D-V4** | Dueño y cierre comprometido de `[CANON.2.1]` | De Edgar |

---

## 6. C0 medido en 13 meses (`[CANON.2.1.1]`, 2026-12-07)

Misma huella por renglón de `[CANON.7.6]` (almacén, folio, forma de pago, sku, producto, unidad, cantidad, precio,
importe, documento), ahora del **2025-11-01 al 2026-12-06**, por (sucursal, día): `kepler_ods.kdm1/kdm2` en `pg-prod`
contra `mart.ventas` en `pgvector-md` (`kepler_consolidado`). Sólo lectura; 1–5 s por mes.

| | sucursal-días |
|---|---:|
| Comparados | **1,799** |
| Iguales al renglón | **1,642** (91.3 %) |
| Distintos | **155** |
| Sólo en el ODS | **2** |
| Sólo en el mart | **0** |

**Los 157 distintos, arbitrados contra la base de cada sucursal** (`dblink` desde `kepler_consolidado`, la misma huella):
**la base coincide con el ODS en 157 y con el mart en 0.** Neto en 13 meses: el ODS trae **$1.55 M más** sobre $298 M.

| Familia | Días | Qué es |
|---|---:|---|
| 02 y 03, nov–dic 2025 | 51 + 51 | el mart no trae el documento **tipo 8** de esos meses (la carga vieja no lo tenía); la base y el ODS sí |
| 08, sep–nov 2026 | 35 | lo que Kepler corrigió después de los 7 días que el mart rehace (es la familia de `[CANON.7.6]`) |
| 06, ago–nov 2026 | 8 | ídem, con el mart **más alto** (cancelaciones posteriores) |
| 03, 13-mar y 25/26-abr 2026 | 3 | miles de renglones que el mart nunca recibió ($466 K) |
| Sueltos (01, 02, 03, 07, 08) | 9 | un día cada uno; dos son días que el mart no tiene (07 el 20-abr, 08 el 10-sep) |

⚠️ **El instrumento tuvo un falso en su primera corrida, y se declara:** en Windows `m_2026-11.out` y `M_2026-11.out`
son el mismo archivo; el análisis dejó fuera el noviembre del mart y pintó **240 sucursal-días «sólo en el ODS» por
$64.9 M**. Se corrigió leyendo los nombres sin distinguir mayúsculas; el resultado de arriba es el corregido.

### 6.1 Un defecto que la comparación NO podía ver: el almacén 02 al doble en `sales_daily` (`[CANON.2.1.6]`)

La huella compara ODS contra mart **por sucursal**, y los dos tienen el mismo defecto, así que salen «iguales».

- **Qué es:** la base de la **03** (`192.168.40.40/md_03`) trae **clonada la historia del almacén 02** — mismos folios,
  mismos importes— del **2025-01-01 al 2026-01-07**. Es la única pareja (sucursal `md_NN`, almacén ajeno) del mart:
  **90 días, 114,068 renglones, $7.65 M**.
- **Por qué duplica:** `import-sales-fact` agrupa `mart.ventas_enriched` **por almacén** y suma, sin mirar de qué
  base vino el renglón. El 02 entra desde `md_02` y desde `md_03`.
- **Medido en `analytics.sales_daily`:** el 02 en dic-2025 publica **$6,667,585** contra **$3,334,096** de su base;
  2025-11-25, $140,042 contra $70,021. El exceso total es **$7,605,484.19**, al centavo lo que el filtro quita.
- **A quién le pega HOY:** el pedido de Compras (`/compras/pedido`, el detalle por producto) lee 24 meses de
  `sales_daily` y prorratea con **«los próximos 30 días de hace un año»**: hoy esa ventana es del 2025-12-07 al
  2026-01-06, **entera dentro del periodo duplicado** ($3.24 M de más en el 02). También el ABC y lo demás que lee
  `sales_daily` en esas fechas.
- **A quién NO:** `mv_sales_blended` (la mayoría de las pantallas) publica el 02 de dic-2025 en **$3.54 M** —su base
  más el tipo 8—: la ruta del ODS no duplica.
- **El arreglo** (aprobado por Edgar el 2026-12-07 y empujado): de cada base `md_NN` sólo se toman sus propios almacenes
  (`split_part(almacen,'-',1) = NN`; los sub-almacenes `01-00N` de la 01 pasan, un almacén nulo pasa). La prueba
  `test-localdb-sales-fact-rutas-una-vez.js` lleva 15 casos, con la negativa: sin el filtro el 02 sale al doble.
  Contra el mart real, la consulta del archivo con y sin el filtro difiere **sólo en el 02**: −$1,648,721.65 (oct),
  −$2,104,908.85 (nov), −$3,334,095.99 (dic), −$517,757.70 (ene).
- **Cuándo se corrige el dato:** el nocturno rehace 13 meses (desde el 2025-11-08): **59 días, −$5.29 M** la primera
  noche después de soltar. Lo de antes (**31 días, −$2.34 M**, del 2025-01-01 y del 9-oct al 7-nov de 2025) queda
  fuera de la ventana: una corrida a mano con `SALES_FACT_MONTHS=15`, por mes como el nocturno.
- ⛔ **Si se sigue el camino A, el filtro va también en la consulta sobre el ODS**: el ODS trae el mismo clon bajo
  la sucursal 03.

---

## 7. Ficha — la venta cuenta dos veces cada ticket convertido en nota (`[CANON.2.2]`, 2026-12-18)

> **Pedido:** Edgar, 2026-12-18: «sí, escribe la ficha del arreglo», después de pedir «revisa si algún reporte los
> cuenta dos veces» sobre el hallazgo de la factura por QR (130 notas de tickets que ya estaban en una global).
> **Estado:** ✅ **D-W1…D-W4 firmadas por Edgar el 2026-12-18, como se recomiendan** (7.4). R0 medido el mismo día
> en todas las piezas de 7.3 salvo `sales_daily` (vive en otra base) y dos consultas sueltas. Lo que escribe (R1 en
> adelante) espera el visto bueno de Comercial, dueño de las vistas (D-W4).

### 7.1 Lo medido (prod `md`, sólo lectura, 2026-12-18)

- **El defecto.** El filtro de venta de la Suite es `kdm1.c4 IN (8, 10, 12)`: factura de crédito, ticket de caja y
  **nota no fiscal `U-D-12`**. Casi toda `U-D-12` nace de un ticket (su cabecera lo dice: `c36 = 'D'`, `c37 = 10`,
  `c38` caja, `c39` folio): **11,385 de 11,388** del 20-nov al 17-dic. El ticket ya está en la suma, así que la nota
  vuelve a contar la misma venta. **Ningún filtro de venta lee `c37`.**
- **Que es la misma venta:** en la semana del 1 al 7-dic, las 756 notas de ticket tienen su ticket vivo; 536 con el
  mismo importe al centavo (las demás, no medido por qué difieren: candidato, una nota por parte del ticket).
- **Cuánto pesa** (importe de las notas de ticket sobre lo que suman los tres tipos, por mes de 2026):

| Mes | ene | feb | mar | abr | may–jun | jul | ago | sep | oct | nov | dic (al 17) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| % de la venta contada dos veces | 5.3 | 0.7 | 1.9 | 4.2 | 0.0 | 1.9 | 2.7 | 3.6 | 4.4 | 5.8 | **9.8** |

- **Por qué subió en diciembre:** el convertidor de tickets sin factura (`[CSU.35]`–`[CSU.45]`) escribió **8,782** de
  las 10,454 notas de diciembre. El convertidor hace bien su trabajo (es el comprobante del ticket); el defecto es
  que la venta cuente su nota.
- **Lo que el sell-out muestra:** en `analytics.mv_kepler_sales_daily` la nota **no siempre cae en «crédito»**: el canal
  se decide primero por el vendedor de la cabecera, así que la nota de un ticket de ruta o de ruta vecinal sale como
  «ruta» o «preventa». ⛔ **Corrección del mismo día:** el primer borrador medía el doble conteo por el canal «crédito»
  (3.4 % en la semana del 1 al 7-dic) y se quedaba corto; medido con la regla de la propia vista (renglones de notas de
  ticket, sin servicio, con producto en catálogo), lo que debe bajar coincide con las cabeceras (R0, abajo).
- **Lo que NO duplica:** las 130 notas de tickets que ya estaban en una global (las capturaron personas en Kepler, no
  el convertidor) no se cuentan una tercera vez en ningún reporte que se lea: la única vista que suma global y nota,
  `analytics.v_erp_income_daily`, no tiene lector. El ingreso de `/finanzas/ingresos` sólo lee `UD1301`.
- **La pieza que ya existía y nadie usa:** la clasificación oficial de documentos de venta
  (`20261016095921_clase_documento_venta_kepler.js`) ya declara `UD1201` como `espejo_factura`, y
  `v_kepler_sales_lines` trae `es_refactura`, pero sólo para la ruta vecinal. Las vistas de `(8, 10, 12)` no la leen.

### 7.2 La ficha

```
FICHA: la venta no cuenta dos veces el ticket que se convirtió en nota
1. Acto:       cada peso vendido se cuenta una sola vez en toda cifra de venta de la Suite
2. Quién:      Comercial (sell-out, marcas, canales, vendedores, promo por ruta), Dirección (rentabilidad),
               Presupuesto (metas), Compras (pedido, vía sales_daily), Crédito (Cartera › Resumen), Producto (ficha,
               margen, productos nuevos), Inventario (venta del informe). Escritorio, oficina. Siete papeles o más
3. Cuándo:     sin evento con gente; las escrituras pesadas (reconstruir tablas y vistas materializadas), fuera de horario
4. Tamaño:     GRANDE: lo leen tres papeles o más, maneja dinero y cambia un dato que otras piezas ya leen
5. Datos:      kdm1 (c4, c36–c39) del ODS; testigo: la suma de las notas de ticket por sucursal-día, que es
               exactamente lo que cada cifra debe bajar
6. Heredado:   ~10 vistas y tablas de Comercial y 4 consultas sueltas (7.3); metas y presupuesto calibrados sobre la
               venta inflada; el canal «crédito» del sell-out, que es casi entero espejo
7. Decisiones: D-W1…D-W4 (7.4)
8. Rebanadas:  7.5
9. Pruebas:    7.6
```

### 7.3 Quién suma `(8, 10, 12)` sin excluir la nota de ticket

Leído en el código el 2026-12-18 y **medido en prod el mismo día** (sólo lectura; definiciones vivas leídas con
`pg_get_viewdef`). La columna «Debe bajar» es el porcentaje de la cifra de la pieza que sale de notas de ticket
(testigo: las cabeceras `kdm1` con `c37 = 10`, unidas por sucursal y folio; ningún folio se repite por sucursal).

| Pieza | Dónde | Quién la lee | Debe bajar (nov · dic al 18) |
|---|---|---|---|
| `analytics.mv_kepler_sales_daily` (vigente en prod, `c4 IN (8,10,12)`, 12 → «crédito») | `20261104152847_pq61_venta_diaria_kepler_por_evento.js` | sell-out entero (`v_sellout_daily`, `mv_sellout_monthly`, `mv_sales_blended` → rentabilidad, presupuesto, metas, series, pareto, chat del sell-out) | 5.8 · 10.4 (por sucursal, abajo) |
| `analytics.v_kepler_sales_lines` (trae `es_refactura` sólo vecinal) | `20261006320000_kepler_sales_lines_canal_fiel.js` | analítica comercial, ranking y vendedoras de marketing, alta de clientes | 5.8 · 9.7 |
| `analytics.v_erp_sales_line_units` | `20260908130000_certeza_solo_costo.js` | ningún `.ts` la lee hoy (sólo otras vistas) | 5.6 · 9.5 |
| `analytics.v_kepler_seller_lines` → `v_seller_sales_lines` (su rama Kepler) | `20260929120000_promo_engine_ve_kepler.js` | promo por ruta; venta por vendedor de Cartera › Resumen | 5.8 · 9.7 |
| `analytics.mv_product_margins_30d` | `20261012083236_mv_product_margins_30d.js` | ficha de producto (margen) | 8.5 en la ventana de 30 días ⁽¹⁾ |
| `analytics.fn_new_products_movimientos` / `mv_new_products` | `20261009085241_…` | productos nuevos | la función suma `(8,10,12)` igual; la vista hereda el sell-out ⁽¹⁾ |
| `analytics.mv_kepler_standard_cost_activity` | `20260929160000_…` | costo estándar, ficha de sucursales | 8.5 en la ventana de 30 días; 3,350 claves tocadas ⁽¹⁾ |
| Venta por vendedor | `libs/finance/…/customer-ledger.service.ts` (~957), lee `v_kepler_seller_lines` | Crédito › Cartera › Resumen | 5.8 · 9.7 (la de su vista) |
| Venta del periodo | `libs/commercial/…/informe/informe.lectura.ts` (~216), `m.c4 IN (8, 10, 12)` | informe de inventario | mismo filtro; no medido por sucursal-línea |
| Venta en vivo | `libs/commercial/…/product-flow.sql.ts` (~74), `h.c4 IN (8, 10, 12)` | ficha de producto | mismo filtro que el sell-out |
| Tickets por código | `libs/commercial/…/promo-agreements.codigo-kepler.ts` (~140) | convenios de promoción | cuenta la nota como un ticket más; no medido |
| `mart.ventas` → `analytics.sales_daily` | `database/importers/kepler/sql/mart_refresh_ventas.sql` + `import-sales-fact.js` | pedido de Compras, ABC, ciclo de caja, rentabilidad y sell-out (camino A de §3) | ⚠️ **NO MEDIDO** ⁽²⁾ |

⁽¹⁾ Ventana móvil: el porcentaje es el de los últimos 30 días al 2026-12-18, no un mes calendario. En el margen y el
costo estándar la nota no infla un total, **pesa doble en un promedio**: el precio y el costo de los tickets
convertidos cuentan dos veces.

⁽²⁾ `sales_daily` sale de `mart.ventas_enriched`, en la base del consolidado (un importer, no el ODS), con el mismo
filtro `(8,10,12)` y la regla `U-D-12 → crédito`. No se midió en su base. Lo que sí se midió desde prod: su venta
va **7 % arriba del sell-out en noviembre y 13 % en diciembre**, y su canal «crédito» pesa 18 % y 20 %. La
diferencia con el sell-out no está explicada (puede ser su universo de sucursales o la venta de rutas que también
recibe); R4 la explica antes de tocarla. Por ley 1 la salida natural es que lea `mv_kepler_sales_daily` y deje el
importer, pero eso lo decide Comercial.

### 7.4 Decisiones

| # | Pregunta | Recomendación |
|---|---|---|
| **D-W1** | ¿Qué se excluye? (a) la `U-D-12` que apunta a un ticket (`c36='D' AND c37=10`); (b) toda `U-D-12` | **(a)**, escrita **una sola vez** en la clasificación oficial (`espejo_factura` cuando apunta a ticket) y leída por todas las vistas (ley 9). Hoy (a) y (b) difieren en 3 notas de 11,388 |
| **D-W2** | Las metas y el presupuesto se fijaron sobre la venta inflada. ¿Se recalculan o se comparan contra la venta nueva tal cual? | Recalcular la meta del mes en curso con la venta corregida y avisar a quien la sigue; la historia se corrige sola al reconstruir |
| **D-W3** | El canal «crédito» del sell-out desaparece casi entero (es espejo). ¿Se avisa antes a Comercial y Dirección? | **Sí**, con la cifra por sucursal y mes de R0, antes de soltar |
| **D-W4** | Dueño y fecha | Comercial aprueba el cambio a sus vistas; la sesión de finanzas lo construye si Edgar lo asigna |

### 7.5 Rebanadas

| # | Capa | Qué | Quién lo usa primero |
|---|---|---|---|
| R0 | C0 | Por cada pieza de 7.3: la cifra de nov y dic por sucursal, antes; y lo que debe bajar (la suma de notas de ticket del mismo corte) | Comercial, para D-W3 |
| R1 | C1 | La regla en la clasificación oficial y una prueba negativa: sin ella, la nota vuelve a sumar | — |
| R2 | C1–C2 | `mv_kepler_sales_daily` lee la regla; reconstrucción fuera de horario, y las vistas materializadas de abajo después | sell-out |
| R3 | C1 | Las demás vistas y las 4 consultas sueltas, una por una | cada pantalla de 7.3 |
| R4 | C1 | `mart.ventas` / `sales_daily`, junto con el camino A de §3 | Compras |

**R0 del sell-out** (`mv_kepler_sales_daily`, 2026-12-18, sólo lectura): porcentaje de su venta que debe bajar, por
sucursal y mes. Testigo: los renglones de las notas de ticket con la misma regla de la vista.

| Sucursal | sep | oct | nov | dic (al 18) |
|---|---|---|---|---|
| Padre Hidalgo | 5.3 | 4.9 | 4.0 | 10.7 |
| La Piedad Abastos | 0.3 | 0.4 | 0.1 | 15.5 |
| 8 Esquinas | 0.6 | 0.3 | 0.6 | 20.5 |
| Yurécuaro | 0.5 | 0.8 | 1.8 | 0.6 |
| Zamora Centro | 0.3 | 0.0 | 0.0 | 1.0 |
| Zamora Abastos | 0.6 | 0.3 | 0.2 | 0.3 |
| Morelia Madero | **20.3** | **19.5** | **23.2** | 17.7 |
| Morelia Abastos | 2.6 | 4.7 | 8.3 | 10.5 |
| **Red** | 3.5 | 4.4 | 5.8 | **10.4** |

Morelia Madero lleva meses con una quinta parte de su venta contada dos veces, y **es la ruta vecinal**: de sep a
dic, el 98 % al 99 % del importe de sus notas de ticket lleva vendedor de ruta vecinal (`c12 ~ '^[0-9]+V[0-9]'`).
La ruta vecinal vende con ticket y después lo factura en nota; es la «re-facturación vecinal» que
`v_kepler_sales_lines` ya marca con `es_refactura` y nadie resta. La regla de D-W1 (`c37 = 10`) la cubre sin caso
aparte. Las demás piezas de 7.3 quedaron medidas el mismo día (columna «Debe bajar»).

### 7.6 Pruebas

- Por pieza, antes y después, para nov y dic: la diferencia es **exactamente** la suma de las notas de ticket de ese
  corte (testigo: `kdm1`). Una diferencia distinta frena la rebanada.
- Prueba negativa en el CI: una nota con `c37 = 10` sobre un ticket ya contado; sin la regla, la venta sale al doble.
- Control de que no se pierde venta: la nota sin ticket (`c37` vacío) sigue contando.
- Cada pantalla se mira viva con la cuenta de su papel después de soltar (ley 15).
