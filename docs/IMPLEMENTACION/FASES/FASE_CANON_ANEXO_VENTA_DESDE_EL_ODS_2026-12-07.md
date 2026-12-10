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
