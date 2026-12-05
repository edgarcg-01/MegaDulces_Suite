<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — 123 KB, 1803 líneas, 35 secciones.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Buscá tu tema acá y leé sólo ese tramo: `sed -n 'DESDE,HASTAp' docs/ERP_KEPLER.md`.
> Lo genera `npm run docs:indices` — no lo edites a mano.

| Desde | Hasta | KB | Sección |
|---:|---:|---:|---|
| 48 | 67 | 1 | ERP Kepler — decode y flujo hacia la plataforma |
| 68 | 103 | 2 | 1. Qué es Kepler y por qué duele |
| 104 | 127 | 5 | 2. Tablas clave decodificadas |
| 128 | 252 | 7 | 2.1 La escalera de unidades y el costo (decodificado 2026-08-31) |
| 253 | 268 | 1 | 2.2 Existencia y ventas — validadas contra Kepler (2026-08-31) |
| 269 | 322 | 4 | 2.3 ⚠️ La sucursal `00` de Kepler es OFICINAS, **no** el CEDIS |
| 323 | 371 | 4 | 2.4 ⭐ La forma del schema, medida (auditoría estructural 2026-09-11) |
| 372 | 391 | 1 | 2.5 ⭐ La historia de precio que ya teníamos y nadie lee |
| 392 | 428 | 3 | 2.6 ⭐ El DESCUENTO DEL CLIENTE vive en `kdud.c17` (decodificado 2026-09-28) |
| 429 | 545 | 7 | 2.7 ⭐ El PRECIO POR VOLUMEN vive en `kdpv_prod_util`, y su nivel **NO se puede derivar** (decodificado 2026-10 |
| 546 | 590 | 3 | 2.8 ⭐ Diccionario de columnas extraído de las FORMAS `.kpl` (2026-10-16) |
| 591 | 621 | 4 | 2.9 ⭐ Los códigos SIMBÓLICOS: promociones, bonificaciones y ajustes viven en `kdii` a $0.01 (medido 2026-10-22 |
| 622 | 660 | 2 | 3. El modelo de documentos (género · naturaleza · tipo) |
| 661 | 819 | 10 | 3.1 ⭐⭐ El DESCUENTO de una venta son DOS capas distintas, y no se explican entre sí |
| 820 | 942 | 10 | 3.y ⭐ El EMBARQUE `U-D-41` y su cabecera logística (decodificado 2026-09-17) |
| 943 | 1022 | 6 | 3.y.3 ⭐ El PEDIDO `U-D-40` y sus cantidades por etapa (decodificado 2026-10-06) |
| 1023 | 1074 | 3 | 3.y.4 ⭐ Códigos de barras: TRES casillas por unidad (corregido 2026-10-06) |
| 1075 | 1104 | 1 | 3.x ⭐ El folio es POR SUCURSAL, no global — y es diseño, no un defecto |
| 1105 | 1158 | 3 | 3.z ⭐⭐ `kdm1.c45` — POR QUÉ CUENTA se movió el dinero (decodificado 2026-09-22) |
| 1159 | 1207 | 3 | 3.z.1 ⭐⭐ El COBRO `U-A-5` no es una venta: es lo que la salda (decodificado 2026-10-14) |
| 1208 | 1239 | 2 | 3.z.2 ⭐⭐ QUIÉN vendió está en el TICKET (`c12` → `kduv`), y se pierde al agregar (2026-10-14) |
| 1240 | 1300 | 3 | 3.z.3 ⛔⛔ `kdm1.c1` lleva SUCURSAL **+ RUTA**, y el anti-réplica canónico las descarta (2026-10-14) |
| 1301 | 1335 | 2 | 3.z.4 ⭐⭐ Qué facturas paga cada pago a proveedor — y por qué el RFC del acreedor no es de fiar (2026-10-21) |
| 1336 | 1377 | 4 | 3.z.5 ⭐⭐ Qué ESCRIBE un pago a proveedor (`X-D-26` / `X-D-25`) — las 8 escrituras, deducidas (2026-11-04, `[PG |
| 1378 | 1489 | 6 | 3.c ⭐⭐ El CRM de Kepler: prospectos y cotización `U-D-35` (decodificado 2026-09-22) |
| 1490 | 1527 | 3 | 3.d ⭐ La NOTA DE CRÉDITO / DEVOLUCIÓN sobre un ticket: va a la FACTURA, no al ticket (decodificado 2026-10-10, |
| 1528 | 1585 | 4 | 3.x El kardex (`kdij`) y el reparto entre sucursales — `[NP.16]`, medido 2026-10-09 |
| 1586 | 1613 | 2 | 4. Cómo llega Kepler a la plataforma — el pipeline `kepler_ods` |
| 1614 | 1670 | 4 | 4.1 ⛔⛔ ANTES DE MEDIR EL ODS: asegurate de estar mirando PRODUCCIÓN |
| 1671 | 1721 | 3 | 4.2b ⛔⛔⛔ LA CAUSA RAÍZ: `ods_repl` no puede leer las tablas NUEVAS (2026-09-12) |
| 1722 | 1747 | 2 | 4.2 ⏰ La bomba de calendario — fecha exacta: **2027-01-01** |
| 1748 | 1812 | 5 | 5. Reglas de oro (te ahorran bugs de datos) |
| 1813 | 1832 | 1 | 6. Importers / feeds relevantes |
| 1833 | 1840 | 1 | 7. Conexiones y credenciales |
| 1841 | 1850 | 1 | 8. Para profundizar |

<!-- INDICE-AUTO:FIN -->

# ERP Kepler — decode y flujo hacia la plataforma

> Guía para devs que van a tocar feeds, importers, finanzas, compras o analytics.
> El decode nació de ingeniería inversa sobre los datos — trátalo como conocimiento vivo:
> verificá contra el dato real antes de asumir. **Este doc NO contiene credenciales ni hosts**
> (esos viven en el vault / `.env`, ver Etapa 2 del roadmap de equipo).
>
> **Auditoría estructural del Kepler crudo: 2026-09-11/12.** Censo de las 8 réplicas + arbitraje
> contra dos POS vivos. Lo medido está en **§2.4** (forma del schema), **§2.5** (historia de precio
> nativa), **§3** (los 4 ejes del doctype) y **§4.1/4.2** (la ruta al ODS y su fecha de vencimiento).
> En esa pasada se corrigieron **cinco contradicciones internas de este mismo archivo**.
>
> ⛔ **Y la auditoría se equivocó ella misma, en grande:** su primera versión reportó un incidente de
> producción inexistente porque midió `platform_test` (la réplica **dev**) creyéndola prod. Leé
> **§4.1** antes de medir cualquier cosa del ODS, y el caso completo en
> [`VERDAD_ABSOLUTA.md`](VERDAD_ABSOLUTA.md) §13.3. El decode estructural **no** quedó afectado: se
> midió contra las réplicas y los POS, que sí son la fuente correcta para preguntas de estructura.

---

## 1. Qué es Kepler y por qué duele

Mega Dulces corre **Kepler**, un ERP retail/distribución mexicano. Su schema está **ofuscado a propósito**:
tablas `kdXX` (`kdii`, `kdm1`, `kdil`…) y columnas `c1, c2, c3…` **sin nombres ni comentarios**. Todo el
"significado" se dedujo cruzando datos, forms `.kpl` del ERP y comportamiento observado.

**Regla de oro para investigar Kepler:** buscar por **nombre de tabla + contenido**
(ej. `WHERE x::text ILIKE '%FUMIGACION%'`), nunca por nombre de columna (no existen).

Hay **una DB Kepler por rama**, y hoy son **ocho**: `00` … `07` (ver §2.3 — ⚠️ la `00` es **OFICINAS**,
no el CEDIS; `06` Canindo y `07` Morelia Madero entraron después de que se escribiera este doc).
Cada rama tiene su propio `kdii`, `kdil`, etc. Referencias exhaustivas en:
- [`docs/IMPLEMENTACION/KEPLER_CATALOGO_TABLAS.md`](IMPLEMENTACION/KEPLER_CATALOGO_TABLAS.md) — barrido curado por dominio.
- [`docs/IMPLEMENTACION/KEPLER_TABLAS_COMPLETO.md`](IMPLEMENTACION/KEPLER_TABLAS_COMPLETO.md) — inventario de tablas.

**Cuántas tablas hay, re-medido 2026-10-16** (censo automatizado de las **9 ramas** vía
`scripts/kepler/kepler-structure.mjs` contra las réplicas read-only; la auditoría manual de
2026-09-11 daba 322–358/371/315 sobre 8 ramas): **328–367 por rama**, **377 en la unión**,
**324 comunes a las 9**, **53 con drift**. La rama más completa (`kepler_md_00`) tiene **367 tablas
y 6,348 columnas**. Sigue siendo cierto: *depende de la rama*, y una consulta contra una rama
**puede no compilar en otra**. El drift son tablas de período (`kdc2YYMM`) y módulos instalados en
unas ramas y no en otras (nómina `kdrh*`, variantes `kdfe33*`).

> ⭐ **Estructura ≠ significado.** El esqueleto completo (tablas, columnas, tipos, PKs) **no está
> ofuscado**: se lee de `information_schema` y está en
> [`IMPLEMENTACION/KEPLER_ESTRUCTURA.json`](IMPLEMENTACION/KEPLER_ESTRUCTURA.json) (100% de las
> 6,348 columnas). El **significado** de las columnas `cN` sí requiere ingeniería inversa, y es
> parcial por naturaleza:
> [`IMPLEMENTACION/KEPLER_ESTRUCTURA_ANOTADA.json`](IMPLEMENTACION/KEPLER_ESTRUCTURA_ANOTADA.json)
> cruza el esqueleto con el diccionario de formas (§2.8) → **87 columnas con significado desde las
> formas (1.37%)**. Las tablas transaccionales (`kdm1`, `kdm2`, `kdik`, `kdmm`) salen 0 por esa vía:
> su decode vino de inferencia sobre datos (§2 de este doc), no de un catálogo editable. ⛔ Y no hay
> atajo por el binario: §3 probó que los nombres `cN` **no están** en los `.dll` del cliente.

---

## 2. Tablas clave decodificadas

| Tabla | Qué es | Columnas clave |
|---|---|---|
| **`kdii`** | Maestro de productos (por sucursal) | `c1`=SKU · `c2`=nombre · `c7`=código de barras (EAN) · `c8`=clave familia · `c84`=piezas por caja (⚠️ ver regla 5) · **`c33`=mínimo · `c34`=punto de reorden · `c35`=máximo** · **`c11`/`c80`/`c83`=rótulos de la escalera de unidades** (uni1/uni2/uni3 — ver §2.1) · `c90`=precio configurado (respaldo; sólo coincide ~58% con lo cobrado) |
| **`kdil`** | Existencia/acumulados **por almacén** | ⚠️ `c1`=**ALMACÉN (no sucursal)** — filtrá por la columna `sucursal` + `c1`=almacén principal · `c3`=SKU · **existencia = `c4`(inicial) + `c8`(entradas) − `c9`(salidas)** — ⚠️ `c9` es **SALIDAS**, NO la existencia (ver §2.2) · `c6/c7`=última compra/venta |
| **`kdik`** | Valuación **por almacén** | ⚠️ **`c1`=ALMACÉN** (igual que `kdil` — ver regla 7, que lo omitía) · `c2`=SKU · ⛔⛔ **`c6` NO es la existencia: son las SALIDAS acumuladas** — es la MISMA cifra que `kdil.c9`, medido **3,155 de 3,155** SKUs de la sucursal 04 el 2026-11-28, al dígito. Es la misma trampa que este archivo ya advierte para `kdil.c9`, repetida una línea más abajo. Leído como existencia da **9.4× de más** (359,772 contra 38,390 en Yurécuaro) y **889 razones distintas**, varias menores que 1 — por eso no parece un problema de unidad y cuesta ver. ⚠️ Entonces `c9/c6` **no es el costo de lo que hay**, es el costo promedio de **lo que salió**: útil, pero no lo que el rótulo promete. · `c9`=valor a costo · **`c16`=costo unitario NETO almacenado** (es el que leemos; ver §2.1) · ⚠️ `c8` **NO es** existencia×costo (casa sólo 43.4%) |
| **`kdpv_prov_prod`** | **Costo por proveedor por producto** (la pantalla "Costos por Proveedor por Productos") | `c1`=**código de proveedor** · `c2`=SKU · `c3`=descripción · **`c4`=Costo Uni Mayor** · `c5`/`c6`/`c7`=**% Desc 1/2/3** · **`c8`/`c9`/`c10`=Total Uni 1/2/3** (los 3 peldaños de la escalera) |
| **`kdpv_bitacora_precios`** | **Historia NATIVA de precio, con el peldaño** (⭐ ver §2.5 — la teníamos y nadie la lee) | `c1`=fecha (sin hora) · `c2`=hora **como texto** · `c3`=SKU · **`c4`=unidad del peldaño** (`CJA`/`PAQ`/`PZA`/`KG`/`BTO`…) · `c5`=descripción · **`c6`=precio anterior · `c7`=precio nuevo · `c8`=diferencia** · `c9`=motivo (vacío en la práctica) |
| **`kdm1`** | Encabezados de documentos (200 cols) — compras, ventas, ajustes | `c1`=sucursal · **`c2/c3/c4/c5`=género/naturaleza/grupo/tipo** (4 ejes → `kdmm.c1/c2/c3/c4`; ver §3) · `c9`=fecha del documento ⚠️ **puede venir en el FUTURO** (medido: hasta 2026-12-31) · `c10`=forma de pago · **`c68`=fecha de CAPTURA** ← la que sirve para ventanas |
| **`kdm2`** | Detalle/líneas de documentos (1.26M filas) | `c8`=SKU · `c9`=cantidad · `c32`=fecha (≈ header) |
| **`kdmm`** | **Catálogo de tipos de documento** (la piedra Rosetta) — PK `(c1,c2,c3,c4)`, 170 filas | **`c1`=género · `c2`=naturaleza · `c3`=grupo · `c4`=tipo** · `c5`=descripción · **`c8`=¿afecta inventario?** · `c19/c20`=cuenta cargo/abono · ⚠️ **NO confundir con la tabla `doctype`** (§3) |
| **`kdud`** | **Maestro de CLIENTES** (31 cols) — PK `(sucursal, c2)`, replicado a las 9 ramas | `c2`=clave · `c3`=nombre · `c4`/`c5`/`c6`=dirección/colonia/estado · `c10`=RFC · `c12`=vendedor · `c13`=grupo · `c14`=zona · `c15`=límite de crédito · `c16`=días de crédito · **⭐ `c17`=% de DESCUENTO DEL CLIENTE** (ver §2.6) · `c18`=% descuento 2 (**vacío o 0 en las 19,908 filas: muerto**) · `c27`=CP · ⚠️ `c28`/`c29` = `0.0000` en el 100%, no son descuento |
| **`kdudp`** | **Prospectos del CRM** — gemelo de `kdud` (clientes), 110 cols · ver §3.c | **`c2`=clave (PK)** · `c3`/`c43`=nombre · `c13`=sector→`kduj` · `c14`=zona→`kduk` · `c31`=medio→`kdvmedios` · `c52`=tamaño→`kdvtamano` · `c49`=contacto · `c81`=alta · `c82`=estatus · ⚠️ llave real `(sucursal, c2)`: el catálogo se propaga a las 7 ramas |
| `kdvcontactos` · `kdvavance` | CRM: contactos del prospecto · **embudo con % de cierre** | `kdvcontactos.c1`=clave del prospecto · `kdvavance` = A1 CONTACTO 10 … A7 CIERRE 100 · A8 RECHAZO 0 — ⛔ `kdvcontactos` **NO está en el ODS**; `kdvavance` **no existe en la rama 01** (§3.c) |
| `kdid/kdie/kdif/kdig` | Catálogos: unidad / depto / línea / **proveedor** | `kdig` = proveedores (línea de negocio ≈ marca) |
| `kdij` | Kardex de movimientos con fecha inline (595k) | |
| `kdc2YYMM` | Pólizas contables por mes | |
| `kdb1` | Cuentas bancarias | |
| `kdxd/kdxe/kdxf` | CxP proveedores (estado de cuenta / saldos / facturas-cobros) | **`kdxd`** catálogo: `c2` clave · `c3` nombre · `c10` RFC · `c12` agente · **`c13` grupo** (11 códigos; nombres deducidos en `GRUPOS_KEPLER`) · `c14` zona · `c15` límite · `c16` días. **`kdxe`** documentos: `c1` almacén · `c2` acreedor · `c3` naturaleza (`A` sube la deuda / `D` la baja) · `c4/c5` tipo/subtipo (nombre en `kdmm` `c1='X'`) · `c6` folio · `c7` fecha · `c10` vence (1800 = sin fecha) · `c11` importe · `c16` referencia · `c18` concepto (`kdxv`) · **`c20` saldo GUARDADO** (lo baja cada pago: ver §3.z.5). **`kdxf`** casamiento: cargo `(c4,c5,c6)` aplicado al abono `(c7,c8,c9)` por `c10` — 30,073 de 30,073 son D→A (medido 2026-10-07). Prefijos de clave: `C` compra · `G` gasto (`GB` bancos = comisiones) · `A` préstamos · `TC` tarjetas · `B.B.FAC` factoraje · `TI` sucursales (traspaso interno). Ver [`FASE_ECA`](IMPLEMENTACION/FASES/FASE_ECA_ESTADO_CUENTA_ACREEDORES.md). |

**No existe tabla de conteo físico** — Kepler ajusta inventario vía documento (`kdm1`/`kdm2`).
La "existencia actual" del reporte NO está en `kdii`; se deriva de `kdil`/`kdik`.

### 2.1 La escalera de unidades y el costo (decodificado 2026-08-31)

Kepler NO guarda "un" costo por producto: guarda una **escalera de hasta 3 peldaños**, y el costo
existe en cada peldaño. El monto vive en `kdpv_prov_prod`, el **rótulo** del peldaño en `kdii`:

| peldaño | monto | rótulo | ejemplo `00303` | ejemplo `99029` |
|---|---|---|---|---|
| uni1 | `kdpv_prov_prod.c8` | `kdii.c11` | `PZA` $11.08 | `500` $8.30 |
| uni2 | `kdpv_prov_prod.c9` | `kdii.c80` | `PAQ` $55.40 | `KG` $16.60 |
| uni3 | `kdpv_prov_prod.c10` | `kdii.c83` | `CJA` $553.97 | `BTO` $415.00 |

`c4` (**Costo Uni Mayor**) repite el peldaño más alto que esté lleno. Los rótulos NO son fijos: pueden
ser `PZA/PAQ/CJA` pero también `500/KG/BTO` (azúcar a granel), `CUB`, `SER`, `250`, `2KG`…

⚠️ **La escalera puede estar CORRIDA.** Si `kdii.c83` viene vacío, el producto tiene sólo 2 peldaños y
el costo de caja vive en `c9`, no en `c10` (ej. `91059 TURIN 16KG`: `500 / CJA / ""` → `c8`=$144.75,
`c9`=$4,632.00, `c10`=0). **Leer un peldaño fijo es el bug**: tomar `c10` a ciegas da 0, y tomar el
más alto no-cero da el costo de caja donde esperabas el unitario — un error de ~32×. Éste es el
origen del problema de unidades que arrastra CANON.0.1.

**El factor de caja real se deriva de la escalera**: `c4 / c8` = unidades del peldaño base por unidad
mayor. Verificado: `91059` → 4632.00/144.75 = **32** × 500 g = 16 KG ✓ (el nombre dice "16KG");
`70344` → 1130.00/56.50 = **20** × 500 g = 10 KG ✓.

**`kdik.c16` = costo unitario NETO, en el peldaño BASE, promedio móvil POR SUCURSAL.** Medido contra
lo que realmente pagamos (entradas `X-A-40`, 90 d): mediana de la razón **1.000**. No es costo
estándar ni último costo — sólo 20.2% coincide exacto con la última compra, mientras que concuerda
92.1% con la valuación `c9/c6` (que *es* promedio por construcción). Cada sucursal promedia **sus**
entradas: mismo centro, deriva propia (19.6%–52.8% idénticos al CEDIS, sin markup de traspaso).

> ⛔ **Re-medido el 2026-12-05 (`[PQ.112.9]`): `c16` NO es el promedio, es el costo de la última entrada.** El
> promedio móvil con que Kepler valúa cada salida es **valor / existencia** de `kdik`: `(c7+c8−c9)/(c4+c5−c6)`, con
> `c5`/`c8` las entradas y `c6`/`c9` las **salidas** acumuladas (cantidad / valor). En 1,654 productos donde esa cifra y
> `c16` difieren más de 2 %, la última salida fue a valor/existencia en **1,634** y a `c16` en **3**. Coinciden en ~82 %
> de los productos sólo porque casi siempre la última entrada ≈ el promedio. ⚠️ Por eso arriba «`c9/c6`» no es una
> valuación: es el costo medio de lo que SALIÓ; y quien lea `c6` como existencia se equivoca (son salidas acumuladas).

#### 2.1.1 ⭐⭐ La fórmula de Kepler, decodificada desde su propia ficha (2026-09-15)

La pantalla **"Estructura de Unidades para POS"** del catálogo de Kepler es una rejilla de 3 filas ×
6 campos, y cada celda tiene su columna en `kdii`. El mapeo quedó fijado contra la ficha real del
SKU `96158` (los valores coinciden al centavo, no es suposición):

| fila de la ficha | Unidades | Factor | Costo | %Margen | PV | Cód. barras |
|---|---|---|---|---|---|---|
| **Base** | `c11` | 1 | **`c77`** | **`c87`** | `c90` | `c7` |
| **Unidad Dos** | `c80` | `c81` | **`c78`** | **`c88`** | `c91` | `c82` |
| **Unidad Tres** | `c83` | `c84` | **`c79`** | **`c89`** | `c92` | `c85` |

*(`96158`: `c11`=PZA · `c77`=145.00 · `c87`=23.2600 · `c90`=178.73 · `c7`=96158.)*

**Las dos ecuaciones, validadas contra las 76,219 filas del maestro:**

```text
(1)  costo_peldaño_N = costo_base × factor_N      Unidad Dos  68,526/69,487 = 98.6%
                                                  Unidad Tres 19,409/19,703 = 98.5%
(2)  PV_peldaño_N    = costo_peldaño_N × (1 + margen_N/100)   a escala solo 32.3%
```

`14030`: 22.34 × 1.264 = **28.24** = `c90` exacto; 223.44 × 1.107 = **247.35** = `c91` exacto.

⭐ **De (1) se despeja el factor sin depender de que alguien lo capture:**

```text
factor_N = costo_peldaño_N / costo_base
```

Medido contra el factor que Kepler sí tiene capturado: **52,231 de 53,112 = 98.3%** dan el mismo
entero, mediana derivado/capturado **1.00000** exacta.

⛔ **El PRECIO no sirve para derivar la unidad y el COSTO sí** — y la razón es estructural, no
empírica: `PV2/PV1 = factor × (1+m2)/(1+m1)`. El margen por peldaño es distinto (`14030`: 26.40% en
la base contra 10.70% en la caja), así que la razón de precios trae el margen adentro. *El costo es
lineal en el factor; el precio no.* Intentarlo con el precio acierta **10.7%** — medido antes de
descartarlo.

⚠️ **El peldaño "caja" es el de MAYOR FACTOR, no el último rotulado.** `14030` trae `u2=CJA` con
factor 10 y `u3=PZA` **rotulada pero vacía** (factor 0, costo 0): tomar el último rótulo lo declara
"sin dato" cuando su factor está capturado y es correcto. Es la escalera corrida de §2.1.

⚠️ **Sin rótulo de Unidad Dos ni Tres, el factor es 1 — y eso es un DATO, no un hueco.** Lo dice la
propia ficha al pie: *"La facturación es siempre sobre la unidad Base, Los inventarios están en la
unidad Base"*. Distinto de `c84 ∈ {0,1}`, que sí es ambiguo (§5 regla 5): ahí se mira el **factor**,
acá el **rótulo**. Medido: 840 SKUs con una sola unidad.

##### ⛔ HIPÓTESIS REFUTADA: el nombre del producto NO es testigo de la unidad

Esta subsección existe porque el error se cometió acá, en esta misma investigación (2026-09-15).
Buscando productos cuyo factor 1 "mentía", se presentaron como prueba casos con el empaque escrito
en el nombre:

```text
96158  RIFA DENNY SUPER GRANDE C/DULCE /160   publicaba 1   "el nombre dice 160"
96177  RIFA SURTIDA DENNY C/DULCE /50         publicaba 1   "el nombre dice 50"
87201  BOT SABRIMINIS SOBRE /50               publicaba 1   "el nombre dice 50"
```

**La ficha del ERP dice lo contrario.** `96158` es **Base = Pieza, Factor 1**, costo $145.00,
%Margen 23.26, PV $178.73, **sin Unidad Dos ni Tres**. El `/160` describe el contenido de la rifa
(160 oportunidades), no un empaque. Ese `1` era el dato, y la "prueba" era ruido.

Verificado después contra los testigos reales: de los 985 productos sin factor, sólo **61** traen un
`/NN` al final del nombre, y de los **601** que el ERP declara de una sola unidad **ninguno** es
contradicho por lo pagado al proveedor, por la escalera de unidades ni por `v_unit_truth`
(1 sólo en Wincaja, declarado aparte).

**Regla, y vale para el nombre, la descripción y el gramaje del empaque:** son *contexto*, nunca
fuente. El factor sale de `kdii` (rótulo + factor capturado, o el costo del peldaño) y punto. Si el
ERP está mal, **se corrige la ficha en Kepler** — no se compensa en una vista ni en una pantalla.

*Auditado 2026-09-17: los ocho resolvedores de unidad (`v_product_box_factor`,
`v_warehouse_box_factor`, `v_product_box_factor_consensus`, `v_product_unit_ladder`, `v_unit_truth`,
`v_unit_rung_audit`, `v_wincaja_unit_audit`, `v_erp_sales_line_units`) están limpios: ninguno
infiere unidad ni factor del nombre.*

**Resolvedor canónico: `analytics.v_kepler_unit_ladder`** (vista derive-no-copy, grano
**sucursal × sku**, sin `mode()`), con `factor_caja` + `factor_source` ∈ `capturado` ·
`derivado_del_costo` · `unidad_unica` · `capturado_contradice_al_costo` · `rotulo_sin_factor_ni_costo`.
Medido al crearla: 67,372 filas capturado · 6,605 unidad única · **343 derivadas del costo** ·
849 donde Kepler se contradice a sí mismo · 1,465 sin dato.

**Cross-check independiente:** `kdpv_prov_prod` valida el factor de caja desde una fuente distinta a
`v_product_box_factor`. Medido: **5,568 de 5,571** coinciden. Sirve como validador de DQ, no como
fuente primaria.

### 2.2 Existencia y ventas — validadas contra Kepler (2026-08-31)

Mismo protocolo que el costo (§5 regla 0): contra un hecho independiente + prueba de unidad
explícita. **Las dos salieron limpias** — el costo era el único roto.

| | vs Kepler | mediana de la razón | prueba de unidad |
|---|---|---|---|
| **Existencia** (suc 03, 2,793 SKUs) | 97.9% exacta | **1.0000** | 0.0% en `bf` · 0.0% en `1/bf` |
| **Ventas importe** (suc 01/03/05) | 89–96% exacta | **1.0000** | — |
| **Ventas unidades** | 88–94% exacta | **1.0000** | 0.0% en `bf` · 0.0% en `1/bf` |

**⚠️ `kdil.c9` NO es la existencia — son las SALIDAS.** La existencia es
`c4`(inicial) + `c8`(entradas) − `c9`(salidas), y así la calcula `import-branch-stock-live.js`.
Leer `c9` a secas da razón **0.1557** contra la existencia real (coincide sólo en 1.6% de los SKUs).
Esta tabla decía lo contrario hasta hoy.

### 2.3 ⚠️ La sucursal `00` de Kepler es OFICINAS, **no** el CEDIS

Corrección de Edgar, 2026-08-31. Es la confusión más cara del modelo porque está **en el nombre**:

| | qué es | dónde vive | evidencia |
|---|---|---|---|
| **Kepler `sucursal='00'`** | **OFICINAS** — centraliza compra, tránsito y contabilidad | Kepler (Postgres, en el ODS) | **cero** líneas de mostrador `U-D-10` en 30 d; las que venden son 01–06 |
| **CEDIS real** | el bodegón que surte a la red | **WINCAJA** — `BPIRAPUATO`, archivo `0 BPIRAPUATO MOV.MDB` | `wincaja.branches`: `status='live_on_wincaja'`, *"CEDIS/bodegón Irapuato"* |

**Consecuencias medidas:**

- ✅ **CORREGIDO 2026-09-07 (mig `20260907210000`).** Nuestro almacén `code='00'` se llamaba
  **"Cedis Oficinas"**, un nombre que juntaba las dos cosas justo en la cabecera que lee el
  operador. Hoy se llama **`CEDIS BPIRAPUATO`** y el nombre coincide con la fuente: `kepler_code`
  es NULL y `wincaja_source_branch = '00'`, o sea que desde la mig `20260902170000` su existencia
  sale del **CEDIS de verdad**, no de oficinas. Medido el 2026-09-07: **201 SKUs con existencia,
  183,213 unidades base, $6,481,431** a costo promedio, última venta 2026-09-04 (los 149 SKUs que
  esta tabla citaba eran de la ruta anterior por `commercial.stock`).
  ✅ Y su **plaza también se corrigió** (mig `20260907220000`, autorizada por Edgar el mismo día):
  apuntaba a la zona **OFICINAS**, que es plaza de La Piedad, cuando el CEDIS está en **Irapuato**.
  Queda en **NULL** — no hay zona de Irapuato y crearle una con cero usuarios sería inventar
  estructura; es el precedente que `20260829130000` fijó para `04`. Medido antes de tocar:
  `warehouses.zone_id` **no filtra nada por sí sola** (es el default que propone el alta de usuarios;
  `UsersService.derivarZona()` devuelve `undefined` = *"no toques lo que ya tiene"*) y **0 usuarios**
  tienen el `00` como almacén, así que ningún alcance cambió. En la misma migración se cerró el hueco
  de `[ID.23]` que dejaba `MD-30`/`MD-32` sin plaza (su seed filtraba a códigos de 2 dígitos) mientras
  las zonas `MORELIA ABASTOS` y `MORELIA MADERO` tenían 10 y 4 usuarios y ningún almacén.
- ⚠️ **Desactualizado, se conserva por trazabilidad:** *"`wincaja.branches` apunta el CEDIS a
  `warehouse_code='MD-00'`, que no existe en `commercial.warehouses`: la existencia del CEDIS real
  no está modelada."* Ese crosswalk sigue diciendo `MD-00`, pero la vista canónica **no une por el
  código** sino por `wincaja_source_branch` (justamente para no perder el CEDIS en silencio — ver
  el comentario en `20260902170000_erp_stock_on_hand_view.js`), así que la existencia del CEDIS
  **sí está modelada** desde el 2026-09-02.
- Hay **~11 importers** con comentarios del tipo *"CEDIS '00'"* que en realidad hablan de oficinas.
  Funcionan bien (la lógica de incluir/excluir `00` es correcta para lo suyo); lo que engaña es el
  nombre. Uno ya lo había notado: `import-stock-movements.js` escribe `CEDIS '00'='Cedis Oficinas'`.
- Traer el CEDIS de verdad al pipeline es justamente el objetivo de la [`FASE_CA`](IMPLEMENTACION/FASES/FASE_CA_CEDIS_ACCESS_ODS.md)
  (Access 97 → ODS), y por eso esa fase advierte que el `md_00` Postgres que hoy leen finanzas y
  compras **es data de PRUEBA, no el CEDIS vivo**.

**Al escribir cualquier consulta:** `sucursal='00'` te da oficinas. Si querés el CEDIS, la fuente es
Wincaja (`w00` / `wincaja.*` con `source_branch='00'`), no Kepler.

**Trampas al comparar ventas** (las tres las pisé antes de que salieran los números):

1. **El doctype de venta es `U-D-10`** ("Ticket Contado Caja N"), naturaleza **D**. `U-A-10` es
   *"Entrada por Devolución"* — leelo de `kdmm`, no lo adivines.
2. **El SKU de `kdm2` es `c8`**, no `c3` (`c3` es la naturaleza del documento). Verificable: 777,425
   líneas de `c8` existen en `kdii`; de `c3`, cero.
3. **⚠️ Los folios se RECICLAN.** Unir `kdm2`→`kdm1` por `(sucursal, c1, c2, c3, c4, c6)` filtrando
   la fecha **sólo en el encabezado** hace que líneas viejas con folio repetido se peguen a
   encabezados recientes: infló las ventas de Kepler a **$8.59M contra $4.34M reales (2×)**. Usá la
   fecha propia de la línea (`kdm2.c32`) o acotá las dos puntas.

### 2.4 ⭐ La forma del schema, medida (auditoría estructural 2026-09-11)

Censo sobre las 8 réplicas + **arbitraje contra dos POS vivos** (`md_02` y `md_03`, sólo catálogo).
Todo lo de abajo está medido, no supuesto.

| Qué | Medido | Qué significa para vos |
|---|---|---|
| **Llaves primarias** | **100%** de las tablas tienen PK | La identidad SÍ existe, y es **natural compuesta** de columnas `cN` (`kdm1`=6 cols, `kdm2`=7, `kdij`=9, `kdii`=1, `kdud`=**`c2`**, no `c1`). No hay surrogates. |
| **Llaves foráneas** | **CERO**, en las 8 réplicas **y en los dos POS** | No hay integridad referencial declarada en todo el ERP. Lo que la sostiene es la aplicación. |
| **UNIQUE / CHECK** | **CERO** / **CERO** | Ninguna regla de negocio está expresada en el motor. |
| **Triggers de usuario** | **CERO** | Nada se dispara solo. |
| **`NOT NULL`** | **100% de las columnas** | ⭐⭐ **Kepler no puede expresar "no hay dato".** La ausencia se codifica con centinelas: `''`, `0`, y fechas `1800-01-01` (visto en `kdik.c3`). *Un cero de Kepler puede ser un cero o puede ser un vacío, y el tipo no los distingue.* |
| **Nombres de columna** | **~96%** son `cN` opacas | Sólo **21 de 340** tablas tienen columnas con nombre, y son los módulos nuevos (`crdcredit`, `doctype`, `webuser`, `orgbranch`, `orglogtbl_*`, `pos95*`). |
| **Columnas muertas** | `kdm1` **126 de 200** · `kdm2` **23 de 70** · `kdik` 58/109 · `kdue` 8/31 | Más de la mitad del schema core está 100% vacío. **Y una columna muerta se ve idéntica a un cero legítimo.** |
| **Tipos** | `numeric(15,2)`×464 (exacto) pero **`double precision`×190** | El dinero está mezclado: parte exacto, parte flotante. ⚠️ **`kdik.c16` —nuestro costo de existencia canónico— es `double precision`.** |
| **Índices** | ver abajo ⚠️ | |

⚠️ **Las "columnas muertas" NO son iguales en todas las ramas.** Excluyendo `md_07` (que tiene 3 días
de vida y contamina el conteo), hay **8 columnas en `kdm1` y 4 en `kdm2`** que están vacías en una
rama y **con dato en otra**. Descartar una columna mirando una sola sucursal es un error medido.

⚠️⚠️ **La réplica NO tiene los índices del POS.** Arbitrado:

| | réplica | POS vivo |
|---|---|---|
| índices `md_02` | **341** (sólo los de PK) | **810** |
| índices `md_03` | **337** | **808** |
| versión Postgres | 18.6 | **16.4** |

O sea: **todo lo que consultamos contra las réplicas corre sin ~470 índices por rama.** Explica los
tiempos que la Fase AX tuvo que arreglar con índices de expresión. Las columnas **sí** están completas
(0 columnas del POS faltan en la réplica), así que la replicación no corre riesgo por ahí.

**Integridad de hecho, sin una sola FK** (medido, y es buena noticia):

- `kdm2` → `kdm1`: **0 huérfanos de 924,835**. La convención se cumple.
- `kdm1` → `kdmm` (doctype): **2 huérfanos de 627,577** encabezados en las 8 ramas.
- `kdik` → `kdii` (existencia → catálogo): **132 filas fantasma** en las 8 (la `03` aporta 86).
  ⚠️ **Su valor está SIN MEDIR**: `kdik.c8` no pasó la prueba de unidad, ver §7 de
  [`VERDAD_ABSOLUTA.md`](VERDAD_ABSOLUTA.md).
- `kdm1` sin líneas en `kdm2`: 3,462 (2.5%) — **la mayoría es legítima** (cobros, gastos,
  transferencias no tienen renglón de producto). Pero **262 `U-D-5` "Factura TK Contado"** y
  **103 `U-D-8` "Factura Telemarketing"** sin una sola línea sí son anomalía.

**Kepler no sabe en qué sucursal está.** `orgbranch` —el catálogo de sucursales del ERP— tiene **2
filas genéricas en inglés** (`B001 Main branch` / `W01 Main store`) en *todas* las ramas. Cada
instalación se cree la única. **La dimensión `sucursal` no sale del dato: sale de a qué base te
conectaste.** Es un invento nuestro, y por eso existe el concentrado.

### 2.5 ⭐ La historia de precio que ya teníamos y nadie lee

`kdpv_bitacora_precios` es una **bitácora nativa de cambios de precio, con el peldaño de unidad en
cada renglón**. Medido en `md_02`: **905,546 filas**, del **2024-10-12 a hoy**, 8,426 productos,
14 unidades distintas. En `kepler_ods` hay **5.6M filas**. **Ningún archivo de `libs/`, `apps/` ni
`services/` la consulta** (verificado por grep).

⚠️ **Pero el 94.5% es ruido de recálculo**: 856,078 de esas filas son cambios de **menos de un
centavo** (`15.6000 → 15.6049`). Los cambios reales (≥ $0.01) son **49,468 (5.5%)**. Quien la use
tiene que filtrar `abs(c8) >= 0.01` o va a "descubrir" un millón de cambios de precio que nunca pasaron.

⚠️ La columna de unidad trae basura junto con lo bueno: `CJA`, `PAQ`, `PZA`, `KG`, `BTO`, `CUB`… y
también **`500` y `250`** (números como unidad) — la misma patología de rótulos que describe §2.1.

Lo mismo aplica a **`orglogtbl_YY`**, la bitácora nativa de cambios por tabla (`k_table`, `k_mode`,
`k_date`, `k_user`): **2.48M filas de 2026** en el ODS, y tampoco la consulta nadie. Las dos son
candidatas directas del hueco *"cero historia de datos maestros"* que declara la Fase VP.3.

---

### 2.6 ⭐ El DESCUENTO DEL CLIENTE vive en `kdud.c17` (decodificado 2026-09-28)

El descuento comercial que un cliente trae negociado **no se teclea en cada venta**: está en el
maestro, en **`kdud.c17`**, y Kepler lo **copia a la cabecera de cada documento** como `kdm1.c19`
(el %) y `kdm1.c13` (el monto). Es un descuento **de documento**, no de renglón.

**Cómo se verificó** (contra prod, no contra una copia):

| prueba | resultado |
|---|---|
| ¿El valor del maestro llega al documento? (`kdud.c17` vs `kdm1.c19`, sep-2026, `U-D-8/10/12` con cliente) | **533 de 578 exacto = 92.2%** |
| ¿Los que no cuadran son ruido? | No: **45** documentos salieron con `c19='0'` teniendo el maestro `2` o `3` — *el descuento no se aplicó*. Otros 70 llevan % sin que su rama lo tenga (el maestro **difiere entre sucursales**) |
| ¿Es un nivel de lista o un porcentaje? | **Porcentaje.** Los valores son `2`, `2.5`, `3`, `5` — un `2.5` descarta "lista 2 / lista 3" |
| ¿Cuánto se descontó de verdad? | `Σ importe − total` del documento. Medido en `07 U-D-10 s4 f0000513`: **$147.43 sobre $4,914.44 = 3.0000%** exacto |

⛔ **`kdm1.c13` NO es lo que se descontó.** En ese mismo documento `c13` dice **$135.26** y lo
realmente descontado fue **$147.43**: `c13` está **sin impuesto** y el total está **con** impuesto.
Es la evidencia concreta detrás de la regla de la Fase TK — *el descuento se mide como diferencia,
el declarado sólo se imprime al lado*.

⚠️ **El descuento del cliente NO toca el renglón.** En ese documento `kdm2.c66 = c12` en 42 de 51
renglones: el precio de lista del renglón y el cobrado son el mismo. Las dos capas conviven y son
independientes — la del renglón es precio negociado por producto, la del documento es la del
cliente. Por eso `kdm1.c13` y la suma del descuento de renglón **no se explican entre sí**
(Fase TK §2.4: 435 de 609 facturas difieren, error medio $183).

**Universo, medido sobre las 19,908 filas de `kdud`:** 993 filas (cliente × rama) traen descuento
— `2%` (708), `3%` (274), `2.5%` (9), `5%` (2). `c18` ("descuento 2") está **vacío o en 0 en el
100%**: está muerto, no lo leas. `c28`/`c29` tampoco son descuento (`0.0000` en todas).

⚠️⚠️ **La vista `analytics.v_erp_wholesale_customers` sólo ve una parte.** Filtra
`c2 ~ '^C[0-9]{4}$'` (el padrón de mayoreo de telemarketing) y con eso deja fuera **136 de las 993
filas con descuento (13.7%)** — entre ellas toda la familia SUPER TOMY, cuyas claves son numéricas
(`20361`). No es un defecto de esa vista, que nació acotada a su padrón a propósito: es que **hoy
no existe ningún resolvedor del descuento del cliente para el resto de los canales**. Detalle y
consecuencias en [`FASE_DC`](IMPLEMENTACION/FASES/FASE_DC_DESCUENTOS_CLIENTE.md).

### 2.7 ⭐ El PRECIO POR VOLUMEN vive en `kdpv_prod_util`, y su nivel **NO se puede derivar** (decodificado 2026-10-07)

De esta tabla cuelga todo el mayoreo que cobra la Suite (`analytics.product_volume_tiers` →
`resolvePriceForQty`), y **no estaba documentada acá**. Tiene **dos ejes, no uno**:

| col | qué es | universo medido |
|---|---|---|
| `c1` | SKU | — |
| `c2` | **presentación** (`PAQ`, `CJA`, `KG`…) | se convierte a la unidad base con la escalera de `kdii` (§2.1) |
| **`c3`** | **NIVEL DE PRECIO** | exactamente `0`, `1`, `2`, `3` en todo el catálogo |
| `c4` | cantidad mínima | — |
| `c7` | precio | — |

⛔ **Aplastar `c3` contra `c4` cuesta dinero, y ya costó.** `product_volume_tiers` agrupaba sólo
por cantidad con `min(price)`, así que cualquiera que alcanzara el mínimo se llevaba el precio del
nivel más profundo. SKU `83652`: la Suite publicaba **$54.66 a qty 10 donde Kepler cobra $71.15**
(−23.2 %, y 15.0 % **bajo el costo de la ficha**). 729 SKUs tenían niveles compitiendo. Arreglado
en `[PV.1]`/`[PV.2]`.

**El nivel 0 es el estándar** — el precio del cliente sin nivel asignado. Arbitrado con dinero
(ADR-059) sobre `83652`: lo cobrado fue `77.25` a qty 1-2, `71.15` a qty 5 y 10, `70.51` a qty 30.
**Nadie pagó nunca los niveles profundos de ese SKU**, ni siquiera superando su `c4`.

#### ⭐ `[E.22]` Corrección (2026-10-21): en las escaleras DISJUNTAS el nivel SÍ es un escalón de volumen

La refutación de abajo se hizo sobre `83652`, cuya escalera está **encimada** (varios niveles con
el mismo rango de cantidad). Pero **el 93 % de las escaleras de `kdpv_prod_util` son disjuntas**:
cada tramo empieza después de que termina el anterior (95,377 de 102,448 con ≥ 2 tramos). El caso
que lo destapó: `89008` PAQ = `1: 3-5 $55.00 · 2: 6-9 $53.16 · 3: 10+ $51.76`, sin nivel 0, y
Kepler cobró en 120 días **exactamente el tramo que contiene la cantidad** en el 100 % de los
renglones de venta (lista $55.93 de 1 a 2).

**Arbitrado a escala con dinero** (ADR-059; 60 d, ventas `U-D` 5/6/8/10/12, 1.6 M renglones):

| escalera | cuando «el tramo de su cantidad» y «el primer tramo» difieren, Kepler cobró… |
|---|---|
| **disjunta** | el tramo de su cantidad **4,275** veces · el primer tramo **26** (99.4 %) |
| encimada | 1,880 contra 2,294: ninguna regla gana → niveles por transacción, como dice abajo |

**Regla vigente (motor de cotizaciones y pedidos, `quote-pricing.service.ts`):** escalera
disjunta → el tramo cuyo `[c4, c5]` contiene la cantidad (abajo del primero: lista; en un hueco
entre tramos: ninguno). Escalera encimada → nivel 0 (lo de abajo, sin cambio).

⚠️ **Lo que sigue sin derivarse, declarado:** aun en las disjuntas, Kepler cobra su tramo en el
54.6 % de los renglones; el **28.6 % sale a precio de lista** (no se aplicó el volumen) y el 15.9 %
**por debajo** del tramo. Quién decide eso (cajero, cliente, canal) no está medido. En
telemarketing (doc 8) el tramo se cumple en el 62.9 %.

#### ⭐⭐ `[E.23]` El precio ORIGINAL del renglón (`kdm2.c66`) es la UNIDAD MAYOR que cabe, prorrateada (2026-10-21)

Kepler cobra la cantidad al precio de la unidad más grande de `kdii` (`c11`/`c80`/`c83`, factores
`c81`/`c84`, precios `c90`/`c91`/`c92`) que cabe entera en ella, prorrateado a la unidad del renglón.
144 PZA de `02195` (CJA de 144 a $2,197.95) → `c66` = **15.2635416667**, cobrado $15.26; la pieza
sola lista $22.20. Arbitrado contra lo cobrado donde las dos reglas difieren: **pedidos de
telemarketing 30 d, 7,284 contra 280; mostrador `U-D-10` 3 d, 5,087 contra 218**. No depende de la
ranura (u2 prorratea 3,197 de 3,654; u3 4,087 de 6,047, el resto es deriva de precio).

**Desde `c66` el cobrado (`c12`, a centavos) se decide por PRECEDENCIA** (`[E.24]`, 2026-10-22 —
corrige «el más barato de tres» de E.23, que acertaba 10,871 contra 11,171 de 12,723):

1. **Si la cantidad completa una unidad mayor:** el tramo de `kdpv_prod_util` de **esa** unidad por
   las que caben enteras, prorrateado; sin tramo, `c66`. **El tramo de la unidad propia no cuenta**
   (03004 × 28 PAQ: tramo del PAQ $36.02, cobrado $39.83 = la CJA prorrateada).
2. **Si no:** el tramo de la propia unidad que contiene la cantidad, **aunque sea más caro que la
   lista** (40509 × 50 PAQ: lista $11.99, cobrado el tramo $12.76); sin tramo, la lista.
3. **La promo `descuxq` es la de la unidad que se cobró** (la mayor si aplicó, con su umbral en
   unidades mayores); si esa unidad no tiene promo, no hay promo. 313 de 324 renglones con unidad
   mayor y promo (70001 × 20 PAQ: el PAQ tiene 5 %, la CJA nada → cobrado sin promo).

Donde precedencia y mínimo difieren, Kepler cobró la precedencia **304** veces y el mínimo **4**.

⚠️ Esto **explica buena parte** del «28.6 % a lista / 15.9 % abajo del tramo» del bloque de arriba:
medidos contra la lista de la propia unidad, los renglones prorrateados caían ahí. **Excepción por
transacción, declarada:** el ~3.7 % que no se prorratea se concentra en una capturista (3 pedidos
de un solo cliente con renglones prorrateados y sin prorratear dentro del MISMO pedido): es
decisión de captura, no regla. Instrumento: `scripts/kepler/replay-cotizacion/`
(AUDITORIA_COTIZACIONES §11–§12).

#### ⛔ Qué determina el nivel: NO se pudo derivar, y las cuatro hipótesis están REFUTADAS

Medido sobre 90 días de ventas reales (`U-D`), 58,362 renglones cuyo `kdm2.c66` casa con algún
nivel dentro de $0.01. **86.1 % casa con UN solo nivel**, así que el cruce distingue y los conteos
significan algo (sin ese control el resto no valdría nada):

| hipótesis | prueba | veredicto |
|---|---|---|
| Es un **escalón de volumen** (`c4` es el quiebre) | `83652` vendió a qty 10 y 30 — por encima del `c4=10` del nivel 3 — y se quedó en nivel 0 | ❌ |
| Lo asigna el **maestro de clientes** | `kdud` tiene 31 columnas, todas decodificadas (§2.6 y tabla §1): ninguna es un nivel. `c17` ya se descartó como lista porque toma `2.5` | ❌ |
| Es el **grupo del cliente** (`kdud.c13`) | Cada grupo abarca varios niveles: `2VP01` tiene 0/1/2/3, `3M001` tiene 0/1/3 | ❌ |
| Lo registra el **renglón** (`kdm2`) | Ninguna columna numérica de `kdm2` tiene universo `{0,1,2,3}`; las más chicas son `c20` (0-41) y `c21` (0-10). El renglón guarda el precio resultante, no el nivel | ❌ |

⭐ **Y la medición que cierra la puerta:** el nivel **no es estable por cliente**.

```
729 clientes siempre en un nivel  →   3,452 renglones  (4.7 c/u — poco volumen, coincidencia)
244 clientes MEZCLAN niveles      →  47,303 renglones  (194 c/u — el volumen real)
```

**El 93.2 % de los renglones viene de clientes que mezclan**, y dentro de ésos sólo el 67.9 % está
en su nivel dominante. Un atributo del cliente no se comporta así.

**Conclusión: el nivel es una decisión POR TRANSACCIÓN de quien captura, no una regla derivable.**
La Suite no puede replicarla, así que publica el **nivel 0** y deja los demás fuera.

⚠️ **El precio que eso implica, declarado:** los niveles 1-3 se usan en ~48 % de los renglones que
casan, así que a un cliente que en el mostrador compra en nivel 1 la Suite le va a cotizar nivel 0
— **de más**. Es el error elegido a propósito: cobrar de menos sale en silencio y por debajo del
costo; cobrar de más lo levanta el cliente o lo corrige el vendedor. Si algún día aparece el
mecanismo (una pantalla de Kepler, un manual, o alguien de ventas que lo explique), esto se vuelve
derivable y la decisión se revisa.

⚠️ **Lo que NO se probó:** si el nivel lo fija el **vendedor**, la **ruta** o el **canal**. Se
descartaron cliente, grupo, cantidad y renglón; esos tres quedan abiertos y son la primera piedra
si alguien retoma el decode.

---

### 2.8 ⭐ Diccionario de columnas extraído de las FORMAS `.kpl` (2026-10-16)

Las formas del cliente atan cada campo de pantalla a su columna: `OnChange="Cambio(N,campo)"` →
`tabla.cN`, contra el alias que fija `kdb.open("a," & tabla_base)`. El mecanismo y su verificación
(3 decodes conocidos reproducidos) están en [`KEPLER_CLIENTE.md`](KEPLER_CLIENTE.md) §5. El extractor
es `scripts/kepler/kpl-decode.mjs`; el volcado completo (120 bindings, **87 columnas, 7 tablas**:
kdii, kdud, kdudent, kduv, kdcp, kdm_rutas, kdxd),
en [`IMPLEMENTACION/KEPLER_DICCIONARIO_FORMAS.json`](IMPLEMENTACION/KEPLER_DICCIONARIO_FORMAS.json).

El extractor reconoce **dos convenciones** del mismo `fun Cambio(numero_campo,...)`: la de alias
(`"datos,a,1,"` con `kdb.open("a," & tabla_base)`) y la directa (`tabla_base & ",1,"`, p.ej.
`cxpcatpropag` → `kdxd`). Cada columna guarda su `aliases` map, que revela el clúster de tablas
relacionadas de la forma (p.ej. proveedores: `kdxd`+`kdxv`/`kdxk`/`kdxj`/`kdxe`).

> ⛔ **La etiqueta es el RÓTULO DE PANTALLA, no la semántica verificada del dato.** No sustituye la
> prueba de unidad de §5 regla 0. `kdii.c7` sale como "1" (etiqueta inútil que el parser conserva
> como vino). Úsalo como pista de *qué mira esa casilla*, y verificá contra el dato antes de
> publicar un número.

**Columnas nuevas de más valor** (no estaban en este doc; rótulo tal cual la pantalla):

| Columna | Rótulo | Para qué |
|---|---|---|
| `kdii.c23` · `c24` | Precio lista proveedor · Descuento proveedor | escalera de costos (ADR-051) |
| `kdii.c95`–`c98` | Unidad Dos · Unidad Tres | [`UNIDADES_DE_MEDIDA.md`](UNIDADES_DE_MEDIDA.md) |
| `kdii.c101` | Días de Caducidad | FEFO |
| `kdii.c25` · `c26` | Producto substituto · equivalente | FLT |
| `kdii.c99` | Obsoleto? | catálogo |
| `kduv.c4` · `c5` · `c6` | Comisión s/ventas · s/utilidad · s/cobros | comisiones de vendedor |
| `kdud.c28` · `c29` | Comisiones S/Venta · S/Cobro | cartera (⚠️ ver abajo) |
| `kdudent.*` | Dirección · Ciudad · Teléfono · Contacto · Correo · Ruta Asignada | sucursales de entrega del cliente |
| `kdxd.c17` · `c18` · `c19` | Descuento 1 · 2 · 3 (del **proveedor**) | escalera de costos (ADR-051), CXP/ECA |

**⚠️ Tres choques con el decode curado — se declaran, NO se sobrescriben** (el rótulo contradice lo
medido; resolver con prueba de unidad antes de tocar §2):

| Columna | Este doc (medido) | Rótulo de la forma | Qué hacer |
|---|---|---|---|
| `kdii.c8` | "clave familia" | **"Proveedor"** | reconciliar: ¿familia o proveedor? |
| `kdii.c84` | "piezas por caja (regla 5)" | **"Unidad Tres"** | ¿es el factor del 3er peldaño de la escalera? probar unidad |
| `kdud.c29` | "`0.0000` en el 100%, muerto" | **"Comisiones: S/Cobro"** | el campo existe con esa intención pero está vacío en los datos: ambas son ciertas |

Reproducir: `node scripts/kepler/kpl-decode.mjs "Z:/Kepler/K95_Dev/temp" salida.json` y
`node scripts/kepler/kpl-compare.mjs salida.json` (compara contra todos los `.md` del repo).

### 2.9 ⭐ Los códigos SIMBÓLICOS: promociones, bonificaciones y ajustes viven en `kdii` a $0.01 (medido 2026-10-22)

Kepler no permite una línea de venta sin precio, así que **lo que no es mercancía también es un código de `kdii`** y lleva un precio de **$0.01**. No se venden como producto y **no llevan etiqueta**. Disparó el hallazgo el **09089** («10 CJS OREO BASE 9 KG = GRATIS 1 CJ MAS»), que la etiquetera trataba como «precio 0: ponle precio».

| Qué se midió en producción (solo lectura) | Cifra |
|---|---:|
| Códigos con **$0.01 en la pieza (`c90`) en TODAS las plazas** | **206** |
| …y además el paquete/caja (`c91`) ≤ $0.01 (la forma que usa la regla) | **203** |
| Códigos con «= GRATIS» en el nombre | **188** |
| Códigos con precio ≤ $0.05 en alguna plaza | **318** |
| …de ésos, con «= GRATIS» en el nombre | **186** |
| **La regla (nombre «= GRATIS» O $0.01 en todas) marca, de esos 318** | **215** (12 sólo por nombre · 29 sólo por el $0.01) |
| …y deja sin marcar (productos reales con un hueco de precio) | **103** |

Tipos que aparecen: **promociones** («5 CJS … = GRATIS 1 CJ …», «$15,000 MONDELEZ = GRATIS …»), **bonificaciones** («1 EN 10 EN GUMMY POP», «3X2 EN CH POOSH», «PEGAR 2 SABRITONES A CADA …»), **ajustes** («PACA DE CARTON P/RECICLAR», «PARA GENERAR VENTAS NC») y **placeholders** («* DESCONTINUADO»). Un typo («= GRATUS», `00040`) existe.

⚠️ **Cómo se distinguen de un producto sin precio** (`[ETQ-PROMO.1]`, `codigo-simbolico.ts`): el nombre trae «= GRATIS» **o** el precio es exactamente **$0.01 en todas las plazas**. ⛔ Un precio en **0.00** NO es señal: un producto nuevo sin precio está a 0 en todas las plazas y sí hay que ponerle precio. ⛔ $0.01 en UNA plaza tampoco: un producto real puede tener un precio de paso en una tienda.

⚠️ **Quién consume la regla** (`esCodigoSimbolico`, `libs/contracts`): el mensaje de «por qué no hay precio» de la etiquetera, la marca «Promoción» de su buscador, el **buscador del mostrador** («¿Te pidieron algo?»: su ventana NO consulta existencia ni anota faltante de una promoción, porque la existencia de un código simbólico es 0 por construcción), el **verificador de precios** (`es_promocion` en vivo, `pm` en el respaldo, formato 4) y el buscador del mostrador. **El verificador NO pasa por `v_label_prices`**: lee `kdii` directo y por eso **mostraba el $0.01 como precio** hasta `[ETQ-PROMO.2]`.

⚠️ `v_label_prices` sólo emite filas con `c90 > 0.05`: estos códigos **nunca** aparecen ahí, y cualquier consumidor que lea «ausente de esa vista» como «sin precio» los confunde con un producto pendiente de precio. Medir contra `kepler_ods.kdii`, no contra la vista.

⛔⛔ **El código de una promoción SE REUTILIZA: lo que cambia es la descripción** (aviso de ventas, medido en prod 2026-11-02). En las ventas de PH (`kdm2`, `c2='U'`, `c3='D'`), de **117** códigos «= GRATIS» vendidos, **25** salieron con **varias** promociones distintas bajo el MISMO código (hasta **3**). Ej.: `04023` fue «3 CJS MINI PPR = GRATIS 7 EXH CRAYON» y después «1 CJ MINI PPR = GRATIS 2 EXH PPR 30 GR»; `95489` regaló un «GREEN PACK» y después un «CEREAL MICHEL».
- **La identidad de una promoción es código + descripción**, nunca el código solo. Agrupar ventas «por promoción» con `c8` mezcla campañas distintas.
- **La línea vendida guarda la descripción de ESE momento en `kdm2.c10`** (verificado contra `kdii.c2`). Para historia, agrupar por (`c8`, `c10`). Para lo vigente, la descripción actual es `kdii.c2`.
- ⚠️ Cualquier copia del nombre por SKU (`catalog.products.nombre`, un caché, una etiqueta impresa) **queda vieja en cuanto la promoción cambia**: leer `kdii` en vivo.
- ⚠️ `kdii` **no trae vigencia** de estos códigos: «¿está vigente?» no se puede afirmar desde ahí; se DECLARA (o se deriva de ventas recientes con la descripción actual, diciendo la regla).
- Las promociones por cantidad de `kdpv_descuxq` **no** tienen este problema: su SKU es el del producto real (en PH, 120 de 3,209 SKUs con dos descripciones, todas renombres del mismo producto).

---

## 3. El modelo de documentos (género · naturaleza · tipo)

Todo en Kepler es un **documento** clasificado en `kdmm`. **Son CUATRO ejes, no tres**
(género · naturaleza · grupo · tipo), y el apareo con `kdm1` va **corrido en uno**:

```
kdm1.c2  →  kdmm.c1   género      (N · U · X — y sólo esos tres)
kdm1.c3  →  kdmm.c2   naturaleza  (A · D)
kdm1.c4  →  kdmm.c3   grupo       (el número: 10, 30, 37, 40…)
kdm1.c5  →  kdmm.c4   tipo
```

Verificado 2026-09-11 en las 8 ramas: **2 encabezados de 627,577** no casan con `kdmm`. El decode es
sólido — pero el corrimiento es exactamente el tipo de error que devuelve un número plausible.

> ⚠️ **NO confundas `kdmm` con la tabla `doctype`.** Son dos catálogos distintos que hablan de lo
> mismo con **alfabetos distintos**, y `doctype` es la tentadora porque tiene columnas con nombre:
>
> | | `kdmm` (170 filas) | `doctype` (81 filas) |
> |---|---|---|
> | idioma | español, los documentos **reales** de esta instalación | inglés, la taxonomía **abstracta del producto** |
> | "género" | `c1` ∈ **`N` · `U` · `X`** | `k_gender` ∈ **`N` · `P` · `S`** |
> | para qué | ⭐ **es la piedra Rosetta, la que hay que leer** | modelo interno del ERP; no aparea con `kdm1` |
>
> Que las dos tengan una columna llamada "género" y que una de ellas esté en inglés y legible **no
> la vuelve la buena**. `kdm1` aparea con `kdmm`.

Los más importantes:

**Ventas** (género `U`, naturaleza `D`):
- `U-D-10` = venta POS/mostrador (el grueso). En `kdm1`: `c2='U' c3='D' c4=10`.

⭐⭐ **`c5` del ticket es LA CAJA, no una serie fiscal.** `kdmm` lo dice con todas sus letras:
`U-D-10` tipo N = **"Ticket Contado Caja N"** (1 a 5, en las 7 sucursales). O sea que el contador
de folios no es por sucursal sino **por sucursal × caja**: medido, el folio `0018665` existe **7
veces** — sucursales 02, 03 y 04, y dentro de la 03 en sus cuatro cajas, con fechas de marzo a
agosto y totales de $27.50 a $244.20. La llave completa del ticket es `(sucursal, c4, c5, folio)`,
que es lo que `analytics.erp_sale_tickets` publica como `folio_digital` (`03UD1001-0018665`).

### 3.1 ⭐⭐ El DESCUENTO de una venta son DOS capas distintas, y no se explican entre sí

Decodificado en la Fase TK (2026-09-18) y medido sobre 30,549 tickets y 29,353 renglones:

| capa | dónde vive | qué es | dónde aplica |
|---|---|---|---|
| **de precio** | **`kdm2.c66`** (lista) vs `c12` (cobrado), unidad BASE | el precio se bajó al cobrar | mostrador, telemarketing y crédito |
| **del documento** | `kdm1.c13` (importe) + `c19` (%) | descuento comercial sobre el total | **sólo** telemarketing y crédito |

⛔ **No son el mismo número y uno no explica al otro.** De 609 facturas `U-D-8`, sólo **172**
cuadran entre el descuento de cabecera y la suma del descuento de renglón; **435 difieren en más
de $1**, con error medio de **$183**. Conviven.

⛔ **En el ticket de mostrador (`U-D-10`) la cabecera NO sirve: `c13` = 0.00 en el 100%** de los
30,549 documentos, y `c13 = c9 × c12` exacto en el 100% de los renglones. Por el camino obvio —el
mismo que usa el anexo de telemarketing— el descuento del mostrador *no existe*. Está en `c66`.

⛔ **No derivar el precio de lista del CATÁLOGO.** Comparar `c12` contra `kdii.c90/c91/c92` (el PV
del peldaño vendido) da **1.9% de renglones cobrando POR ENCIMA de lista**, contra **0.10%** con
`c66`: 18× peor. La razón es estructural, no de calidad — `kdii` es el precio de HOY y el renglón
trae el de la venta. Ya está refutado; no reintroducirlo.

⚠️⚠️ **`c66` NO EXISTE ANTES DEL 2026-08-13.** Medido mes a mes sobre `U-D-10`: de enero a julio
de 2026 está vacía en el **100%** de ~1,046,000 renglones; en agosto arranca (39% vacía; la
sucursal `02` el día 13, la `03` el 14, pleno desde el 14) y en septiembre queda en 0.02%. **El
descuento de una venta sólo se puede afirmar a partir de esa fecha.** Para todo lo anterior el ERP
no guarda con qué precio se comparaba, así que la vista devuelve **`NULL`, nunca `0`** — un cero
ahí se lee como *"no costaba nada"* en un documento que cobró dinero (ADR-056).

⚠️ **`kdm2` no guarda la HORA.** Ni `c32` ni ninguna de las 10 columnas `timestamp` de `kdm1`
(`c9,c18,c41,c68,c91,c101,c188,c191,c195,c197`): todas en `00:00:00` en los 10,716 documentos de
la ventana medida. Una reimpresión no puede poner la hora del navegador en su lugar.

Otras columnas del renglón, verificadas de paso: **`c17` = tasa de IVA** (0 o −16) y **`c18` = tasa
de IEPS** (0 o −8); `c24` repite la cantidad y `c26` es el costo del renglón. En la cabecera,
**`c14` = IVA** y **`c15` = IEPS** del documento, y el precio del renglón **YA TRAE los impuestos**
(Σ`kdm2.c13` = `kdm1.c16` en 6,745 de 6,756 tickets = 99.84%).

⭐ `[E.25]` (2026-10-22, pedidos de telemarketing): **la tasa de la ficha `kdii.c18`/`c19` = la del
renglón `kdm2.c17`/`c18` en 2,011 de 2,011**, y todas son ≤ 0 (incluidas en el precio; sólo 3 SKUs
traen las dos). Con ella, `c14` y `c15` se reproducen **al centavo en 79 de 79 pedidos**: neto del
renglón = importe × (1 − `c19` %), sin redondear; IEPS sobre la base e IVA sobre (base + IEPS);
se redondea la **suma**. ⚠️ Con cantidades fraccionarias (KG) `c16` suma los renglones **sin
redondear** cada uno (1.03 KG × $66.15 → `c13` = 68.13, pero entra 68.1345): la cabecera puede quedar
1 centavo arriba de Σ`c13` — explica parte del 0.16 % de arriba.

**Compras** (género `X`, naturaleza `A`) — la cadena que hay que entender para finanzas/compras:
```
X-A-30 Requisición      (c8=N, no mueve nada)
  → X-A-35 Orden de compra   (c8=N)
    → X-A-37 Vale de entrada (c8=N, solo comprobante de recepción)
      → X-A-40 Orden de entrada (c8=S ← AQUÍ ENTRA EL INVENTARIO)
        → X-A-20 Aplica Orden Entrada (c19=511 compras / c20=201 proveedores ← nace la póliza y la CxP)
```
Compra directa `X-A-5` hace inventario + CxP de golpe.
**Devoluciones** `X-D-30/35/40`. **Pago a proveedor** `X-D-20/25/26`.

⛔⛔ **Traspasos: `N-A-6` / `N-D-6` están MUERTOS. Corregido el 2026-10-13** (`[KR.0]`, Fase KR).

Esta línea decía *"Traspasos (género `N`): `N-A-6` entrada / `N-D-6` salida (sin proveedor, mueve
entre almacenes)"*, y el decode del catálogo es correcto —`kdmm` los declara así, `N-A-6` =
«Entrada Traspaso sucursal», `c8='S'`, cuentas `114-001`/`114-006`—. Lo que es falso es que se
usen: **cero documentos en las NUEVE sucursales** (`md_00`…`md_08`, contados uno por uno).

⚠️ Y el único género `N` con volumen real **no es mercancía**: `N-A-26` son **1,154
transferencias BANCARIAS** (`c5` = «Transferencia bancaria», naturaleza egreso, cuenta `102` →
`102`). Leerlo como traspaso de almacén mete tesorería en el inventario.

⭐⭐ **Dónde está el traspaso de verdad: género `U`, y SÍ tiene documento de solicitud.**

```
U-D-40 Pedido        (c8=N, no mueve nada · c27='SUCURSAL' · c63='PD-')
  → U-D-41 Embarque Sucursal   (c8=S ← SALE el inventario)
    → U-A-50 Recepción Traspaso Suc   (c8=S ← ENTRA en el destino)
```

Medido en `md_00`, 120 días: **955 pedidos, 951 con `c27='SUCURSAL'`, y 886 (92.8 %) derivaron en
su embarque** por el back-pointer `c37='40'`/`c39`=folio.

⚠️ **El destino NO es un almacén: es un pseudo-cliente `TI###`** en `c10` (*"TRASPASO ZAMORA
CENTRO"*). ⛔ **Y no se puede inferir del número de sucursal** — `02` La Piedad Abastos es
`TI008`, `03` 8 Esquinas es `TI002`. La equivalencia vive en **`md.pv_suc_ip`** (`c1` = sucursal,
`c7` = `TI###`), verificada contra el uso real:

| sucursal | 00 | 01 | 02 | 03 | 04 | 05 | 06 | 07 | 08 |
|---|---|---|---|---|---|---|---|---|---|
| `TI###` | 000 | 001 | **008** | **002** | **003** | **007** | 006 | **009** | **004** |

⚠️ **`c11` en `U-D-40` es el ESTADO del flujo**, no la referencia que es en `X-A-30`:
`AUTORIZADO` → `SURTIDO` → `CHECADO` → `EMBARCADO`. `c31` vale `Ped` (en la requisición, `Req`).

⚠️ **`md.kdfolio` tiene fila `PD-` con 74,439**, pero el folio máximo real de `U-D-40` en `md_00`
es **`0001081`** sobre 1,077 documentos: la secuencia observada es **densa desde 1** y no
corresponde a ese contador. Queda **sin explicar** si Kepler lo consulta para algo.

Lo que esto costó saber: la Fase KR diseñó medio sprint sobre la premisa de que el traspaso no
tenía documento. Es el **73 % de las requisiciones** ($11.8M).

⚠️ **El folio NO es único entre doctypes** — el mismo número de folio puede existir en `X-A-37` y `X-A-40`.
Nunca joinees solo por folio; incluí el doctype. (Ver `reference_kepler_orden_entrada_xa2001` en las notas.)

⚠️ **Y tampoco es único entre servidores: la misma recepción se captura DOS VECES.** La sucursal
la captura en su Kepler y **oficinas** (servidor `192.168.9.95`, que en el ODS es la sucursal
`'00'`) la vuelve a capturar en el suyo. No son réplicas —cada una tiene su propio folio, su
propio vale y su propia póliza— y se distinguen por el detalle:

| | sucursal (`01`–`06`) | oficinas (`'00'`) |
|---|---|---|
| renglones | los productos reales (12–20 en promedio) | casi siempre **uno** de concepto: SKU `0000x` `VENTAS AL 0 %` con el total |
| qué es | la recepción operativa, movió inventario | la captura **contable** |
| canónica | **sí** | no (es el espejo) |

Dos trampas al aparearlas: los importes **no siempre casan al centavo** porque son dos capturas
independientes (visto: `$79,009.21` vs `$79,007.79`, $1.42), y **el nombre del proveedor no es la
misma llave** porque cada servidor tiene su catálogo (`DIONICIO CALDERON` en la sucursal es
`BOTANAS CALDERON` en oficinas). El apareo vive en `analytics.erp_goods_receipt_dedup` con regla y
score, lo dudoso queda `propuesto` hasta que una persona lo dictamine, y la vista
`analytics.erp_goods_receipts` **sólo oculta los pares vigentes** — porque ocultar la copia de
oficinas es afirmar que esa compra no existe. Lo mantiene
`database/importers/kepler/detect-goods-receipt-duplicates.js`. La práctica arrancó en ene-2026 y
viene subiendo: **55% de las recepciones de sucursal en ago-2026** ya tienen copia en oficinas.

⭐⭐ **Y en el servidor de oficinas (`'00'`), `c12` dice DE QUÉ PLAZA es la orden de entrada**
(decodificado 2026-10-01, `[DM.19]`). Es el **centro de compra**, y su catálogo es
**`kepler_ods.kdxv`** (`c2` = código, `c3` = descripción). El ERP lo escribe con todas sus letras:

| `c12` | `kdxv.c3` | plaza |
|---|---|---|
| `C-001` | COMPRA PROVEEDOR CEDIS | CEDIS (**el propio**) |
| `C-002` | COMPRA PROVEEDOR PADRE HIDALGO | Padre Hidalgo (01) |
| `C-003` | COMPRA PROVEEDOR 8ESQUINAS | 8 Esquinas (03) |
| `C-004` | COMPRA PROVEEDOR LA PIEDAD ABS | La Piedad Abastos (02) |
| `C-005` | COMPRA PROVEEDOR YURECUARO | Yurécuaro (04) |
| `C-010` | COMPRA PROVEEDOR MORELIA ABAST | Morelia Abastos (08) |
| `C-011` | COMPRA PROVEEDOR MORELIA MADER | Morelia Madero (07) |
| `C-020` | COMPRA PROVEEDOR ZAMORA CANIND | Canindo (06) |
| `C-021` | COMPRA PORVEEDOR ZAMORA CENTRO *(sic)* | Zamora Centro (05) |

⚠️ **La misma columna significa otra cosa en otro doctype**: en el traspaso `U-D-41` y en la venta,
`c12` es el **vendedor/cajero**. El decode de `kdm1` es **por doctype**, no por columna.

⛔ **`kdxv` colisiona entre ramas**: `C-010` es *"MORELIA ABAST"* en la `00` y *"PADRE HIDALGO"* en
la `01`, que lo reusó. **El join lleva `sucursal` siempre** — mismo modo de falla que los dos
vocabularios de `kepler_doc_tipo`.

⛔ **La serie numérica vieja (`001`…`012`) NO sirve para esto.** En la rama `00`, `001` se llama
"CEDIS", pero de los 137 documentos que traen el segundo testigo **72 la contradicen** (pureza
47%); y entre ramas tiene dos vocabularios enteros (`001` = "CEDIS" en una, "COMPRA E INSUMOS LA
PIEDAD ABA" en ocho). La regla que discrimina es `c3 ILIKE 'COMPRA P%VEEDOR%'`, que de paso
atrapa el typo del ERP.

**Segundo testigo dentro del documento:** `c11` trae `<plaza>-<remisión del proveedor>` y concuerda
con `c12` en **99.6%**. No es la serie del proveedor — el prefijo `30` abarca **108 proveedores
distintos**. Cobertura: `c12` al 99.5% de los documentos, `c11` al 82%.

Resolvedor: `analytics.v_erp_goods_receipt_origin` (ver `VERDAD_ABSOLUTA.md` §5).

---

### 3.y ⭐ El EMBARQUE `U-D-41` y su cabecera logística (decodificado 2026-09-17)

`U-D-41` = **Embarque**, serie **1 = Telemarketing** / **2 = Sucursal** (la etiqueta sale de
`kdmm`, no se quema en código). Es la pantalla *Almacenes › Control de Pedidos › Salida por
Embarque*. Cadena: **Pedido `U-D-40` → Embarque `U-D-41` → Factura `U-D-8`**, por `c37`+`c39`.

**El decode no se dedujo por estadística — se ancló a una captura de la pantalla de Kepler**
(UD4101-0000713, sucursal 06 “Canindo”, 15-sep-2026) y se comprobó campo por campo:

| en la pantalla | columna | nota |
|---|---|---|
| Transporte Asignado | **`c83`** | → `kdm_transporte` (`c2` descripción, `c3` placas, `c4` chofer asignado) |
| Chofer | **`c84`** | → `kdm_chofer` |
| Guía de Embarque | **`c86`** | agrupa VARIOS embarques: es **el viaje** |
| Resp. Surtido / Checado / Embarque | **`c80` / `c81` / `c82`** | ⛔ sus catálogos **no** están en el ODS: quedan en código |
| Vendedor | `c12` | → `kduv.c2` |
| Fecha de Pago · Descuento Cliente | `c18` · `c19` | ⚠️ `c18` se contradice en el 10.9% (anterior al propio embarque) |
| Subtotal / IEPS / IMPORTE | — · `c15` · `c16` | |
| Cliente · destino | `c10` · `c32`–`c35` | |

**⛔ El PEDIDO `U-D-40` NO usa este mapa** (2026-11-06, `[COT.37]`). Su panel «Telemarketing» se
ancló a una captura del pedido 0003826 de Padre Hidalgo contra su fila en el ODS:
**Responsable Surtido = `c100`** (no `c80`) y **«Dirección Envío» = `c115`** (no `c85`). Medido en
los pedidos TELEMARK del personal, todas las sucursales desde sep-2026: mientras no se embarca,
`c85` = `0` en el 100 % y la dirección va en `c115` (vacía si el cliente no tiene filas en
`kdudent`); al embarcar, Kepler iguala `c85` a `c115` (2,658 de 2,668). Leer `c85` como la
dirección de un pedido abierto da 0; de uno embarcado coincide con `c115`.

**⭐ La GUÍA es el viaje; el EMBARQUE es la parada.** Medido 2026: ~2,500 guías agrupan ~5,700
embarques (hasta 32 paradas en una), y de las 388 multiparada **386 llevan una sola unidad y
388/388 un solo chofer**. Mapear 1 embarque = 1 viaje inventa más de 3,000 viajes que no
existieron. Por eso son dos vistas: `analytics.erp_shipment_headers` (parada) y
`analytics.erp_shipment_trips` (viaje).

**⛔ El embarque NO referencia una ruta.** Se sondearon las 200+ columnas de `kdm1` contra
`kdm_rutas` (clave y nombre): el único “match” masivo lo producía una fila **vacía** del
catálogo de la suc 01, que empareja con toda columna vacía; y `c34` coincide porque es el
**municipio** y las rutas se llaman como los pueblos (ZIROSTO, PENJAMO…). `ruta_declarada` va
NULL a propósito.

**⚠️ DOS TRAMPAS DE CLAVE que ya cobraron, las dos en la misma sesión:**

1. **El relleno de ceros no coincide.** El documento escribe `001`/`0010`/`00017`; el catálogo
   usa 5 dígitos en 208 de 211 filas. Con igualdad literal resuelve el **27%**; normalizando,
   el **100%**.
2. **…pero normalizar a ciegas atribuye mal.** El espacio de claves cortas es **local a la
   sucursal y está reusado**: `00009` = MARIA CANDELARIA SALGADO MORALES en las 8 ramas, pero
   `09` en la **suc 05** es **BENJAMIN ALONZO ZARAGOZA**, otra persona. Normalizar siempre
   ponía **582 de 3,870 embarques (15%) a nombre del chofer equivocado**. Regla correcta:
   **exacto → normalizado → NULL**, con el método expuesto en `transporte_metodo` /
   `chofer_metodo`. Y el catálogo además tiene **altas duplicadas** de la misma unidad
   (`00018` y `018`, ambas SUBURBAN P6X-164-D): sin un `DISTINCT ON` que las colapse, el JOIN
   **duplica embarques**.

**⛔ El embarque no es cartera.** No tiene saldo ni aplicaciones; la deuda la manda `kdue`
(ver `analytics.erp_shipment_billing`). Excepción: en la suc 02 el embarque *sí* es el cargo.

**⭐⭐ Su contraparte es `U-A-50` «Recepción Traspaso Suc», y LA LIGA ES EL DESTINO, NO LA FECHA**
(medido 2026-10-06, `[DM.20]`). La recepción apunta al embarque por un back-pointer explícito
—`parent_group=41` + `parent_serie` + `parent_folio`, que en pantalla es el campo **«Embarque Suc
Origen»**— y además nombra al CEDIS como «Proveedor» (`TI000`). Como el folio es **por sucursal**
(§3.x), ese back-pointer **no es único** y hay que desempatar.

⛔ **No se desempata por fecha.** La premisa intuitiva —*«la recepción nunca es anterior a la
salida»*— **es falsa**: las dos plazas fechan el mismo movimiento por su cuenta. Medido sobre los
1,720 pares donde el destino declarado **y** la cantidad coinciden, el desfase va de **−2 a +63
días**, mediana 0, y **24 son negativos**. El caso que lo destapó: embarque CEDIS `UD4102-0000748`
del **28-sep** recibido con `UA5001-0000377` del **26-sep**, 301.34 piezas idénticas.

✅ **Se desempata por el destino que el embarque declara** (`dest_code` → el almacén que recibe).
De los 1,724 pares con cantidad exacta, **1,720 (99.77 %)** coinciden también en destino: dos
testigos que no comparten origen (uno de la cabecera, otro de los renglones). ⚠️ Y hay que
hacerlo: un embarque dirigido a una **RUTA** (`RD 5xx`) comparte folio con recepciones de sucursal,
y desempatar por fecha le acreditaba **39 recepciones que nunca existieron, por $494,300**.

#### 3.y.1 Lo que la cabecera NO trae y Kepler sí tiene (EMB.12, medido 2026-10-05)

Medido directo en los POS de Padre Hidalgo (`md_01`) y Canindo (`md_06`), 60 días. **Corrige dos
afirmaciones de arriba**: la ruta sí se puede derivar, y los catálogos de responsables sí llegan al
ODS (el esquema de `kepler_ods` los trae; falta confirmar filas en prod).

| Dato | Dónde está | Nota |
|---|---|---|
| **Ruta de la parada** | `kdm1.c10` (cliente) + **`c85` (domicilio de entrega)** → `kdudent.c13` → `kdm_rutas` | **100%** en ambas sucursales; sólo 4 de 715 contradicen `kdm_rutas2`. `c85` vacío = domicilio `1` (declararlo). La clave de ruta es **por sucursal**. |
| Orden de visita | `kdm_rutas2.c4` por (ruta, cliente `c2`, domicilio `c3`) | Es una clave de orden (`9.50` entre `9` y `10`), no km. |
| Domicilio | `kdudent`: `c1` cliente · `c2` número · `c3` calle · `c5` ciudad · `c6` teléfono · **`c13` ruta** | El cliente C1087 va a Zinapáro con `c85=2` y a Churintzio con `c85=3`. |
| Facturación | `kdm1.c43` | `F` = 879/879 con factura hija `U-D-8`; `R` también; `N` sin factura; `A` sin decodificar. |
| Usuario que capturó | `kdm1.c67` | Valores como `VIVIANA`, `01JZICO`: no es zona. |
| Hora de captura | `kdm1.c69` (`HH:MM`) | **No es la hora de salida** (Telemarketing de PH captura entre 18:00 y 19:50). |
| Nota de almacén | `kdm1.c24`–`c26` | Dos dialectos: PH «CJ 13 PQ 1 UB 3», Canindo «10 CAJAS A-1». **UB / A-1 = ubicación en el andén**, no un conteo. «CJ n» cuadra con los renglones en el 77% (327/424). |
| Cajas | `kdm2.c54` en la **unidad de manejo** `c55` (CJA/BTO/PAQ/KG…), `c58` = piezas por empaque | `c9 = c54 × c58` en el 100%. Cajas = `c54` donde `c55` ∈ {CJA, BTO}; el resto son sueltos. Fuente mejor que la nota. |
| Peso | **No existe** | `kdii` no trae kg ni volumen por producto. Sólo se conocen los kilos de renglones vendidos por KG. |
| Estado por renglón | `kdm2.c28` CREADO → AUTORIZADO → SURTIDO → CHECADO → EMBARCADO | El pedido `U-D-40` lleva el mismo flujo en `kdm1.c11` y ya trae la unidad (`c83`) antes de la guía. |
| Responsables | `c80` surtidor → `kdm_cat_sur` · `c81` checador → `kdm_cat_che` · `c82` embarcador → `kdm_cat_emb` | ⚠️ Clave corta colisionada: en checadores de PH `1` = JUAN DIEGO y `01` = IRENE. Exacto → normalizado → NULL. |
| Chofer vacío | `c84` lo **precarga** el chofer asignado a la unidad (`kdm_transporte.c4`) | 10 de 30 unidades de PH no tienen chofer asignado; la `00008` (la que más embarca) trae chofer en el **0.2%** de sus embarques. |
| **Llegada del traspaso** | `U-A-50` en la sucursal destino: `c10` = origen `TI###`, **`c37/c38/c39` = el `U-D-41-2` que la envió** | PH → Canindo: 18 de 19 con recepción, mismo importe al centavo, 1–5 días después **en esa muestra**. Es la confirmación de entrega que sí existe (para traspasos). ⛔ **No ligar por fecha**: en general el desfase va de −2 a +63 días y el folio se repite entre plazas — se liga por el back-pointer y el destino (ver arriba, `[DM.20]`). |
| Serie 2 | `c10` = `TI###` (sucursal, ver `pv_suc_ip`) o `RUTA 2x`/`RD 50x` (camión de ruta) | Una misma guía puede mezclar serie 1 (venta con impuestos) y serie 2 (traspaso **a costo**): no se suman. |

Vistas: `analytics.erp_shipment_stops`, `analytics.erp_shipment_stop_load`,
`analytics.v_kepler_responsables` (mig `20261006210000`).

#### 3.y.2 El gasto del embarque en Kepler (medido 2026-10-05)

Solicitud `X-A-15` → Gasto `X-A-10` (`c37/c39` apunta a la solicitud) → Pago `X-D-26`. **Los
renglones del gasto viven en `kdm6`, no en `kdm2`**: `c8` cuenta · `c9` texto · `c11` importe ·
**`c12` concepto** (`kdco`: código → nombre → cuenta) · **`c13` proyecto** (`kdcp`, p. ej.
«PRESUPUESTO 2026 CANINDO TLMKT») · **`c16` departamento** (`kdc3`, p. ej. «TLMKT CANINDO»,
«RD PADRE HIDALGO», «LOGISTICA GENERAL»). En la póliza (`kdc2YYMM`) el mismo concepto va en `c20`
y los segmentos en `c13`/`c21`.

- ⛔ **Cada gasto aparece dos veces en `kdm6`**: en la solicitud y en el gasto. Contar uno.
- El grano más fino es **sucursal × departamento × concepto × día**. No hay departamento por
  unidad, por ruta individual ni por guía; la unidad, el chofer y el periodo **sólo vienen en el
  texto libre** (`kdm1.c24`–`c26`: «combustible para la unidad RAM 4000», «viáticos del 24/09 al
  01/10»).
- Cuentas de logística: **602** (`-003` combustibles, `-004` casetas, `-007…-012/-018`
  mantenimiento, `-013` permisos, `-015` viáticos y comisiones, `-021` pensión), **514** (fletes,
  combustible y casetas de compras/traspasos), **611-006** combustibles ventas. ⚠️ El combustible
  de reparto se está registrando en `611-006` y no en `602-003`.
- No existe concepto de **hospedaje** de logística (sólo «hotel administración», `608-005`) ni
  concepto que use `602-006` (macheteros).
- Desde el corte del 1-oct las sucursales registran su propio gasto; antes todo pasaba por el CEDIS.

### 3.y.3 ⭐ El PEDIDO `U-D-40` y sus cantidades por etapa (decodificado 2026-10-06)

`U-D-40` = **Pedido**, pantalla *Ventas › TeleMarketing › Pedido Telemarketing* y *Almacenes ›
Control de Pedidos › Pedido de Sucursal*: **es la misma pantalla (`pv_tk.kpl`) y el mismo
documento**. Los separa sólo el **Origen** (`c27` = `TELEMARK` / `SUCURSAL`). Anclado a la captura
de `UD4001-0002781` (PH, cliente `RUTA 21`, 05-oct-2026), comprobado campo por campo:

| en la pantalla | columna | valor en el 2781 |
|---|---|---|
| Origen | **`c27`** | `SUCURSAL` |
| Estatus | **`c11`** | `EMBARCADO` (`CREADO → AUTORIZADO → SURTIDO → CHECADO → EMBARCADO`) |
| Folio · prefijo | `c6` · `c63` | `0002781` · `PD-` |
| Cliente · vendedor | `c10` · `c12` | `RUTA 21` · `00021` |
| Resp. Surtido / Checado / Embarque | **`c100` / `c102` / `c103`** | `06` / `03` / `02` |
| Transporte / Chofer / Dir. envío / Guía | `c83` / `c84` / `c85` / `c86` | `00013` / `00014` / `1` / `0001644` |
| Hora ticket | `c62` | `18:10` |
| IVA / IEPS / Importe | `c14` / `c15` / `c16` | `22.59` / `183.90` / `22,591.35` |

⛔ **Los responsables cambian de columna según el documento:** en el pedido son `c100`/`c102`/`c103`;
en el embarque `U-D-41` son `c80`/`c81`/`c82` (§3.y).

**El embarque apunta a su pedido** con `c37` = tipo del padre (`'40'`) y `c39` = folio del pedido.
Verificado: embarque `0002683` → `c37='40'`, `c39='0002749'`.

**Renglón (`kdm2`):** cantidad **pedida / surtida / checada / embarcada** = **`c51` / `c52` / `c53` /
`c54`**, en la unidad de **`c55`** (la presentación, p. ej. `BTO`); `c9` es la cantidad en la unidad
de `c11` (p. ej. `KG`). El orden se probó porque las columnas se llenan **en el mismo orden en que
avanza el estatus** (21 días, 29,551 renglones): `CREADO`/`AUTORIZADO` sólo traen `c51`;
`SURTIDO` agrega `c52`; `CHECADO` agrega `c53`; `EMBARCADO` las cuatro.

**Ubicación por etapa, por renglón:** **`c59` = ubicación de surtido** (la carreta), **`c60` = de
checado**, **`c61` = de embarque** (la estiba o posición en el camión). Anclado al embarque 2683:
`c61 = 8` en todos los renglones, igual que la pantalla. En la pantalla de Kepler estas columnas
quedan **a la derecha, fuera de la vista**, y hay que desplazar la tabla para llenarlas.
⛔ **Casi no traen dato real** (embarcados, 21 días): PH `c59`/`c60` vacíos en el **100%** y `c61`
lleno en 33%; Morelia Abastos y CEDIS ~0%; Canindo las llena en ~66–70% pero **el 99% es el número
de la etapa** (`1`/`A1` en surtido, `2`/`A2` en checado, `3`/`A3` en embarque): relleno para
pasar, no una carreta. Ninguna carreta real (p. ej. 52) aparece entre los valores frecuentes.

**Tres trampas:**
1. **`kdm2.c28` NO es el estatus del renglón: es la ETAPA EN QUE SE AGREGÓ.** En 21 días, 921
   renglones embarcados (~3.2%) nacieron después del pedido: 375 en `SURTIDO`, 377 en `CHECADO`,
   169 en `EMBARCADO`. Esos renglones **no tienen `c51`** (y los de checado/embarque tampoco
   `c52`). Ejemplo: POPULAR CAM GRANDE (17111) del pedido 2749 nació en `CHECADO` y no tiene
   cantidad surtida. El estatus del pedido lo manda `kdm1.c11`. **Hipótesis:** la "Cant. Ped" de
   la pantalla es `c56` (llena en el 100%) y `c51` es la cantidad original del pedido.
2. ~~`c51` y `c52` no siempre están en la misma unidad~~ — **resuelto el 2026-11-13 (`[GP.12.0a]`):**
   las cuatro cantidades van en la unidad de `c55` (surtida = pedida en 45,320 de 45,551 renglones
   embarcados en 30 días, las 9 sucursales). El 102–103 % venía de los renglones sin `c51` (trampa 1).
   **`c56` = cantidad vigente** (sigue a la última etapa), **`c9` = `c56 × c58`** (unidad base),
   **`c57` = precio por presentación**. Al bajar una cantidad, Kepler **recalcula el importe**:
   `c13` = `round(c9 × c12, 2)` (47,626 de 47,626 renglones) y `kdm1.c16` =
   `round(Σc13 × (1 − c19/100), 2)` (2,884 de 2,885 pedidos, incluidos los 508 con diferencia).
   ⚠️ **Un pedido cancelado** queda `c43 = 'C'`, con $0 y sin renglones, pero **conserva su `c11`**
   (180 en 30 días; 70 de 94 «en SURTIDO»): filtrar `c43` antes de contar por estatus.
   ⚠️ *Estatus Surtido* copia lo pedido (surtida < pedida en 146 de 47,626 renglones): la
   diferencia aparece en el checado (`c53`) o el embarque (`c54`). Detalle:
   `FASES/FASE_GP_PLAN_IMPLEMENTACION.md` §2.1.
3. **No hay hora por etapa.** Sólo `c62` (ticket) y `c69` (sin decodificar: 18:27 en el pedido,
   19:30 en su embarque). El tiempo de surtido/checado/embarque **no existe en Kepler**.
   ⭐ **Corregido el 2026-11-19 (`[GP.12.0a]`, foto antes/después de 71 cambios de estatus):** `c69`
   es la hora (`HH:MM`) de la **última** captura y Kepler la sobrescribe en cada etapa; la hora de
   cada etapa sólo se ve si alguien lee el pedido entre una y otra.

⭐ **Qué escribe cada captura en el `U-D-40`** (`[GP.12.0a]`, 2026-11-19; detalle en
`FASES/FASE_GP_PLAN_IMPLEMENTACION.md` §2.2):
- **«Estatus Embarque» deja `kdm1.c43 = 'A'`.** Es la **Salida por Embarque** (`U-D-41`, otra
  captura, minutos u horas después) la que lo pasa a `'F'`, deja **`c42` (saldo) en 0** y pone
  `c83` (transporte) y **`c86` (guía, el mismo número que su `U-D-41`: 2,839 de 2,840)**, y deja
  `kdm2.c24` en 0. En 30 días, `c43 = 'F'` en 2,830 embarcados (todos con salida y saldo 0) y
  `'A'` en 73 (68 sin salida).
- **`c85`** pasa de `'0'` a número en el embarque: el domicilio de entrega.
- **Surtido** vacía `kdm1.c30` y `c88`, pone `c83`/`c84` en `'0'`, y en `kdm2` vacía `c62`/`c63`
  de todos los renglones; los renglones en cero **se borran** y los demás se renumeran (`c7`).
- **Checado** cambia una unidad **borrando y volviendo a crear** el renglón: el nuevo trae
  `c28 = 'CHECADO'`, otra `c55` y no tiene `c51`/`c52`.

**Sucursal ≠ tienda.** Los pedidos `SUCURSAL` van a clientes internos de tres clases: `TI00x`
(tiendas), `RD 50x` (reparto directo) y `RUTA nn`. Nacen `AUTORIZADO` (nunca `CREADO`). Fase GP.

### 3.y.4 ⭐ Códigos de barras: TRES casillas por unidad (corregido 2026-10-06)

Pantalla *Catálogo de productos › Estructura de Unidades para POS*: tres unidades (Base / Dos /
Tres), cada una con **tres casillas de código**. Anclado a capturas de `78158` (LECHITA SANTA
CLARA) y `06001` (CHOC SNICKERS /6), sucursal 01, cada código ubicado en `kdii`:

| Unidad | Nombre · factor | Casilla 1 | Casilla 2 | Casilla 3 |
|---|---|---|---|---|
| Base | `c11` · 1 | `c7` | `c93` | **`c102`** ⭐ nuevo |
| Dos | `c80` · `c81` | `c82` | `c95` | **`c96`** ⭐ corregido |
| Tres | `c83` · `c84` | `c85` | sin decodificar | sin decodificar |

⛔ **Dos correcciones al decode que usan el verificador (`kp.service.ts`) y `barcode-compute.js`:**
1. **`c102` no estaba**: es la tercera casilla de la unidad base (`7501055377213`, `7502271917405`).
2. **`c96` SÍ es un código**: la tercera casilla de la unidad dos (`7502271917412` en el 06001).
   Se había descartado como "código interno" porque a veces trae cosas como `CB2383139`, pero es
   una casilla libre: el valor depende de lo que se capturó.

Las casillas 2 y 3 de la unidad tres venían vacías en las dos capturas: **quedan sin decodificar**.

⭐ **Los rellenos `CB…` son un oráculo del orden de las casillas** (medido el 2026-12-02, sólo lectura,
`[VAC.COD.1]`). Kepler llena la casilla que nadie usó con `CB` + presentación + casilla + la clave
del producto (`33252`: `c93` = `CB1233252`, `c102` = `CB1333252`, `c95` = `CB2233252`, `c96` =
`CB2333252`). En las tiendas 01–08 hay **129,980** valores `CB` en las 9 casillas y **todos**
terminan en la clave de su propio producto; la posición coincide con la tabla de arriba en el 99.4 %.
No están impresos en ningún empaque: `esRellenoDeKepler` (contrato `codigo-de-barras`) los separa
de un código real para mostrar.

⚠️ **Lo que el oráculo encontró y no se decodificó** (`[VAC.COD.3]`): en ~60 productos los rellenos
numeran `c96` = 32, `c97` = 23 y `c98` = 33 (en el resto, `c96` = 23 y `c97`/`c98` vacías), y `c97`
trae **406** códigos con forma de código de barras, casi todos DUN-14 de caja (`10022000287141` en el
`88033`). El orden **no depende de la sucursal** (las 9 dan las mismas firmas): depende del producto.
Hasta tener una captura de la pantalla de Kepler de uno de esos productos, `c97`/`c98` no se leen.

**Cobertura medida** (renglones de pedido `U-D-40` embarcados en PH, 21 días, según la unidad en
que se pidió y si esa unidad tiene un EAN de 8–14 dígitos en alguna de sus casillas):

| Unidad pedida | Renglones | Con EAN |
|---|---|---|
| Base | 6,888 | 94% |
| Dos | 2,739 | 51% |
| Tres (caja) | 2,366 | **1%** con EAN: el 99% trae `C`+clave (`C06001`) |

**El `C`+clave SÍ está impreso**: Mega Dulces **reetiqueta todo al ingresar** con ese código
(Francisco, 2026-10-06). O sea que `c85` es escaneable aunque no sea un EAN.

⚠️ La tabla `catalog.product_barcodes` (importer `import-product-barcodes.js`) **no es la fuente**:
es un importer, contra la regla principal. Para escanear se lee `kdii` **de la misma sucursal**,
igual que el verificador.

---

### 3.x ⭐ El folio es POR SUCURSAL, no global — y es diseño, no un defecto

Medido en prod sobre `analytics.expense_requests` (X-A-15, 2026-09-17):

```
suc 00:  9,478 solicitudes · folios 1 … 9478
suc 02:    252 solicitudes · folios 1 …  252
suc 03:     97 solicitudes · folios 1 …   97
suc 04:     24 solicitudes · folios 1 …   24
```

**Cada sucursal tiene su propio contador, arranca en 1 y no deja huecos** — el último folio
es exactamente el conteo de la sucursal. Los rangos se solapan por construcción: **252 folios
viven en más de una plaza**.

Y no son duplicados: de esos 252, **CERO son el mismo documento**. El folio `0000001` son
cuatro gastos genuinamente distintos (fechas, importes y beneficiarios diferentes, uno por
sucursal).

⛔ **Consecuencia: `folio` solo NO identifica un documento. La llave es `(sucursal, folio)`.**
Una búsqueda por folio suelto resuelve a una fila arbitraria entre las plazas que lo comparten
— y si de esa fila sale un importe, el cuadre corre contra el dinero de otra tienda. Falla en
silencio: no hay error, sólo un número que no cuadra. *Ya nos costó: GX.11 (el cuadre por
visión del expediente de gasto leía el importe de la sucursal equivocada).*

⚠️ **No intentar unificar la secuencia.** Sería reescribir Kepler —read-only para nosotros—
y rompería la identidad de todos los documentos históricos.

---

### 3.z ⭐⭐ `kdm1.c45` — POR QUÉ CUENTA se movió el dinero (decodificado 2026-09-22)

Es la columna que contesta *"¿este documento tocó la caja o el banco, y cuál?"*. Resuelve contra
**`kdb1`**, el catálogo de cuentas de tesorería, por `kdb1.c1`:

| `kdb1` | `c1` clave | `c2` nombre | `c3` | `c5` cuenta contable |
|---|---|---|---|---|
| caja | `0011` | **CAJA GENERAL** | `EFECTIVO` | `102-0011` |
| caja | `0010` | CAJA CHICA PADRE HIDALGO | `EFECTIVO` | `102` |
| caja | `0030` | CAJA CHICA MORELIA ABASTOS | `EFECTIVO` | `102` |
| caja | `0040` | CAJA CHICA 8 ESQUINAS | `EFECTIVO` | `102-0040` |
| caja | `0050` | CAJA CHICA CANINDO | `EFECTIVO` | `102` |
| banco | `1463` | BANAMEX 1463 | `002496700783014636` | `102-1463` |
| banco | `4885` · `4166` · `2169` … | BBVA / BAJÍO / SANTANDER … | la CLABE | `102-NNNN` |
| puente | `2103` | FACTORAJE | — | `210` |

⭐ **`c3` es el discriminante caja-vs-banco**: trae la CLABE en las cuentas bancarias y la palabra
`EFECTIVO` en las de caja. ⛔ **No usar `c5`**: tres de las cinco cajas tienen `102` pelado, igual
que cualquier subcuenta de banco sin sufijo, así que por ahí no se distinguen. Y **no enumerar
claves a mano**: `analytics.kepler_bank_movements` lo hacía (`c1 IN ('0010','0011','0040')`) y
dejaba `0030` y `0050` clasificadas como banco.

`c47` es la cuenta **destino** cuando el documento es un traspaso (`N-A-26`): dos piernas, una por
cuenta.

**Lo que esto permite, medido (2026-09-22, réplicas `md:5433`, 5 meses cerrados):** la CAJA GENERAL
del Access `Control` es exactamente `c45='0011'` en Kepler.

| | caja `.mdb` | Kepler `c45='0011'` |
|---|---|---|
| egresos abr–ago (`X-D-25/26/60` + `X-A-45`) | $44,108,221.92 | $44,123,427.09 · **Δ 0.03 %** |
| ingresos julio (`U-A-5`) | $10,452,178.12 | $10,452,158.24 · **Δ $19.88** |

⚠️ **La caja AGRUPA**: ~1.5 cobros de Kepler por renglón del Access (razón 1.49–1.59 de abril a
julio; 1.08 en agosto). El dinero cuadra, el conteo de renglones no — y no es un error de nadie.

⚠️ **El folio colisiona entre doctypes de egreso.** `0000011`, `0000029`, `0000030`… existen a la
vez en `X-A-45`, `X-D-26` y `X-D-60`. Con `(sucursal, folio)` no alcanza acá: la llave de un
movimiento de tesorería es **`(sucursal, doc_tipo, folio, clave_banco)`**.

⛔ **El pago NO dice qué gasto paga.** En los `X-D-26` de la caja, `c37` vale `'0'` en el **100 %**
y `c39` viene vacío; su póliza sólo mueve `201 (C) / 102 (A)` — el pasivo y el efectivo, nunca la
cuenta de gasto. Para saber a qué cuenta va un egreso de caja hay que declararlo aparte
(`finance.caja_classify_rules`), no derivarlo del documento.

⛔ **Cruzar por importe miente.** Control negativo corrido contra una ventana placebo de Kepler
desplazada 180 días: **23–34 % de "aciertos"** puros por densidad. Cualquier conciliación por monto
tiene que publicar su piso de ruido o no significa nada.

Lo consume `analytics.kepler_bank_movements` (vista derive-no-copy sobre `kepler_ods.kdm1` ⋈ `kdb1`),
que ya trae `flujo` entrada/salida/traspaso, `signo`, anti-réplica y exclusión de cancelados.

---

### 3.z.1 ⭐⭐ El COBRO `U-A-5` no es una venta: es lo que la salda (decodificado 2026-10-14)

`kdmm` dice **`U-A-5-1` = «Cobro PUE»** (pago en una sola exhibición). Su hermano fiscal es
**`U-A-7-1` «Cobro CFDI»**, y el PUE es **8× más grande**: 6,111 documentos / **$118.5 M** contra
1,138 / $16.0 M en 90 días.

**Dónde cae en la taxonomía.** En `kdm1`, `c2 = 'U'` es el universo de clientes y `c3` da la
dirección: **`D` = cargo** (sube la deuda del cliente: una venta) · **`A` = abono** (la baja). Todo
el grupo `U-A` son abonos — `U-A-7` Cobro CFDI · `U-A-20` Devolución · `U-A-21` Nota de crédito ·
`U-A-35` Nota de crédito · `U-A-40` Anticipo · `U-A-50` Recepción de traspaso.

**⭐ Lo que de verdad lo define: contra qué cargo se aplica** (`kdm5`, donde `(c3,c4)` es el abono y
`(c8,c9,c10)` el cargo que salda):

| cargo que salda | qué es | aplicaciones | monto |
|---|---|---|---|
| **`U-D-13-1`** | **Factura Crédito No Fiscal** | **24,988** | **$469,893,930.95** |
| `U-D-23-1` | Corte de Caja POS | 576 | $7,924,726.20 |
| `U-D-12-1` | Factura Contado No Fiscal | 899 | $4,718,541.21 |
| `U-D-41-1` | Embarque Telemarketing | 125 | $62,547.28 |
| `U-D-5-1` | Factura TK Contado | 52 | $31,585.71 |
| `U-D-60-1` | Documento por Cobrar | 1 | $1,000.00 |

**El 98 % del dinero salda factura de crédito no fiscal** ⇒ en esta empresa, `U-A-5` es **el cobro de
la venta a crédito de ruta**.

> ⛔⛔ **`[CSU.11]` Una aplicación de `kdm5` NO dice si su documento sigue vivo.** Kepler cancela en la cabecera (`kdm1.c43 = 'C'`, importe 0) y deja la aplicación en `kdm5` con su monto: medido el 2026-10-21, **854 de 70,478** aplicaciones son de documentos cancelados. **Toda suma de aplicaciones lee `analytics.kepler_kdm5_vigente`** (mismas columnas, sin las canceladas), nunca `kepler_ods.kdm5`; la compuerta `check:kdm5-vigente` lo hace cumplir. Ver GOTCHAS §89 y ADR-098.

⛔⛔ **NO leer la glosa como si fuera el tipo de documento.** `c24` dice cosas como
*«VENTA RV CANDY SALGADO 25-09-2026»* o *«DEPOSITO EFECTIVO CAJA GENERAL M.M. 08/10/2026»* porque la
persona describe **qué está cobrando** o **dónde lo depositó**, no qué documento capturó. Leerlo al
revés hace decir *«el ingreso de Caja General es la venta de ruta»* cuando lo correcto es **«es la
COBRANZA de la venta de ruta»** — la venta es el `U-D-13`, y el `U-A-5` llega después, cuando el
repartidor vuelve con el dinero. *Ya costó una afirmación publicada; ver `FASE_CG_PATRONES_Y_ACCESIBILIDAD`.*

**⚠️ `U-A-5` NO es un documento de caja.** Por dónde entra el dinero, 90 días:

    banco .... 4,971 docs · $98,415,092.33 · 83.0 %
    caja ..... 1,108 docs · $19,780,334.47 · 16.7 %
    puente ...    32 docs ·    $342,298.63 ·  0.3 %

Sólo su porción en efectivo pasa por Caja General. ⭐ Pero **acotado a la cobranza de RUTA el
efectivo es el 99.7 %** (975 de 987 docs, $17.26 M) — o sea *«ruta ⇒ efectivo»* es regla confiable y
*«cobranza ⇒ efectivo»* no lo es.

⛔ **El método de pago (`c31`) NO distingue efectivo de banco**: vale `Tra` en el **100 %** de los
`X-D-26` de caja **y** de banco. Lo que declara el efectivo es la **cuenta de tesorería** `c45`
(ver §3.z): elegir `0011 CAJA GENERAL / EFECTIVO` **es** declararlo.

### 3.z.2 ⭐⭐ QUIÉN vendió está en el TICKET (`c12` → `kduv`), y se pierde al agregar (2026-10-14)

El cobro agrega por depósito y ahí se borra quién vendió — pero **el dato nace en el ticket y casi
nunca falta**:

    kdm1.c12  (en los U-D-10 «Ticket Contado Caja 2»)  →  kepler_ods.kduv.c2 → c3   (400 filas)

**Cobertura medida, 30 días, las 8 plazas: 94,827 tickets · 99.5 % con vendedor** — peor caso 98.5 %
(suc 08), cuatro plazas al 100 %. **43 códigos activos y los 43 resuelven a nombre.** Tampoco es sólo
el ticket de mostrador: `U-D-6` factura global **100 %** · `U-D-12` no fiscal **99.6 %** · `U-D-5`
factura TK **90.4 %**.

⭐ `kduv` **distingue las dos naturalezas**, que es lo que sirve para agrupar: el **piso** de la
sucursal (`SUC MORELIA MADERO PISO`, `SUCURSAL 8 ESQUINAS PISO`) contra la **ruta o la persona**
(`RUTA VECINAL PH 01`, `GUILLERMO HERNANDEZ`, `GLORIA CALDERON`).

**El caso que lo decodificó**, un corte repartido a lápiz entre dos personas:

    2V003   39 tickets  CON0001167 → CON0001217   $24,418.16   GUILLERMO HERNANDEZ
    2V001   12 tickets  CON0001174 → CON0001195   $16,914.88   JOSEPH AGUSTIN GUERERRO
                                                   ───────────
                                                   $41,333.04   = el corte U-D-23, al centavo

⚠️ **Tres trampas, cada una costó un intento:**
1. **`c81` (caja) está VACÍO en el ticket**; el campo vivo es **`c80` = APERTURA**. Filtrar por `c81`
   devuelve 0 filas, y leer eso como «el ticket no trae vendedor» es falso.
2. **`analytics.cash_cuts.folio` es la APERTURA, no el folio del documento.** El corte de arriba es
   el `U-D-23` folio **`0000024`**, cajero `C04`; la «29» es su apertura. ⛔ Ligar `cash_cuts` ⋈
   `kdm1` por folio **no empata**.
3. **El importe de un reparto no es ningún documento.** $24,418.16 no aparece en `kdm1` — está
   registrado **39 veces**. Buscar el total y concluir «no se registró» es el error.

### 3.z.3 ⛔⛔ `kdm1.c1` lleva SUCURSAL **+ RUTA**, y el anti-réplica canónico las descarta (2026-10-14)

**`c1` no es sólo la plaza.** Los valores compuestos (`01-001`…`01-006`) son **rutas**, confirmado
por Edgar y verificado contra el padrón de vendedores:

    01-001 → RD Urbano Olivares Victorino     01-004 → RD García Hurtado Víctor Hugo
    01-002 → RD Fuentes Montes Enrique        01-005 → RD Martínez Patlán Mariano
    01-003 → RD Hurtado Orozco Joaquín        01-006 → RD TORRES JORGE ANTONIO

⇒ El filtro canónico **`btrim(c1) = sucursal`** (§3.z, Fase PO) los descarta a todos. Medido en
prod, 90 días:

| tabla | filas | pasa | **RUTA descartada** | réplica real |
|---|---|---|---|---|
| **`kdm1`** documentos | 302,492 | 295,260 | **7,229** | **3** |
| `kdm5` aplicaciones | 68,543 | 67,408 | 0 | 1,135 |
| `kdxe` cuentas por pagar | 52,535 | 51,797 | 0 | 738 |

⭐ **En `kdm1` descarta 2,410 rutas por cada réplica real.** En `kdm5` y `kdxe` hace exactamente lo
que se diseñó. **No es una política global: es UNA TABLA.**

Lo que se pierde en `kdm1`, 90 días — **$5,869,974.50**:

    U-D-10  Ticket Contado Caja 2   7,127   $4,385,771.68
    U-D-23  Corte de Caja POS          61   $1,049,130.53
    U-A-50  Recepción Traspaso Suc     30     $316,478.71
    U-A-5   Cobro PUE                   6     $117,972.97

⚠️⚠️ **Y no es que crezca: SE EXTIENDE A NUEVOS TIPOS DE DOCUMENTO.** Las rutas son las mismas
**seis** desde agosto; lo que cambia es la mezcla:

    mes    filas   monto          ticket prom.   rutas    U-D-23   U-A-5
    jun       59   $  169,873        $2,879        2        —        —
    ago    1,280   $  890,231        $  695        6        —        —
    sep    4,036   $2,629,148        $  651        6        0        0
    oct    1,913   $2,350,596        $1,229        6       61        6     ← medio mes

El promedio saltó de $651 a $1,229 **por mezcla, no por rutas más grandes**: entraron cortes a
$17,199 cada uno. ⇒ Arrancó sólo con tickets y desde octubre las rutas emiten también **su corte y
su cobro** con código compuesto — justamente los dos documentos que cierran el circuito
venta → corte → cobro.

**Los objetos afectados** (leen `kdm1`): `analytics.kepler_bank_movements` · `mv_new_products` ·
**`mv_product_margins_30d`** (publica MARGEN) · `v_erp_sales_line_units` · `expense_documents` ·
`mv_caja_autofill_entidad`. **No afectados** (leen `kdm5`/`kdxe`, donde el filtro acierta): las 11
vistas de compras y pagos.

⛔⛔ **NO RELAJAR EL FILTRO EN BLOQUE, y la prueba es de la misma tarde.** En
`analytics.kepler_bank_movements`, cambiarlo a `split_part(c1,'-',1) = sucursal` **DUPLICA $118k**:
salen **52,548 filas para 52,542 llaves únicas**, porque esos documentos entran también por la otra
pierna de la vista. En los tickets **no duplica nada** (cero réplica real).

⇒ **Se mide por VISTA, no por tabla**, y cada una necesita su propio control de duplicados **antes**
de tocarle el filtro. Dos vistas sobre `kdm1` pueden necesitar decisiones opuestas.

⚠️ **Dos cabos con nombre:** el código `RD027` vende **$209,325.35 en 30 días** y **no existe en
`kduv`** (0 filas) — se declara sin resolver, nunca se cae al nombre genérico de otra plaza. Y hay
**645 tickets / $310,060 sin vendedor** (`c12` vacío), concentrados en `01-005`.

---

### 3.z.4 ⭐⭐ Qué facturas paga cada pago a proveedor — y por qué el RFC del acreedor no es de fiar (2026-10-21)

**Kepler sí guarda qué facturas liquida cada pago.** La cadena, medida contra las pólizas de ContPAQi
de 2026 (`[CP.8.63]`, `database/scripts/cadena-pago-kepler-contpaqi.js`):

```text
banco (finance.bank_movements)
  │ L1  pago kdm1 X-D-25/26/60, c10 LIKE 'C%': c45 = últimos dígitos de la cuenta (3041 = Banorte 3041),
  │     importe ±$1 (Kepler suele traer centavos de menos), fecha Kepler −2…+7 días   → 89.5 %, placebo 0
pago ──L2── kdxf: cargo (c4,c5,c6) aplicado al abono (c7,c8,c9) por c10              → 89.0 %
entrada kdxe c3='A', c4=20 (Aplica Orden Entrada): c11 importe, c16 referencia = folio a mano («0-F-2734»)
  │ L3  CFDI: RFC del acreedor + total ±$1; si no, últimos dígitos del folio de c16 (≤ 3 % de diferencia)
CFDI → UUID
```

- Las notas también casan en `kdxf` contra la entrada: cargo **55** = nota de crédito, **40** = devolución
  de compra. Kepler aplica las notas por entrada y registra notas internas sin CFDI: en 2026 sus X-D-55
  suman $59.5 M contra $23.3 M de notas CFDI — **no ligan 1 a 1** con los CFDI de egreso.
- `c45 = '0011'` en el pago = **Caja General (efectivo)**. 103 proveedores de remisión se pagan así
  (2,725 pagos, $35.67 M en 2026) y no facturan.

⛔⛔ **`kdxd.c10` (RFC del acreedor) está mal capturado a menudo** y rompe L3: dedazos (PCP920**5**23**H**QA
por PCP920**4**23**K**QA), guiones y cortado («CCO-820507-BV»), cero por letra, el RFC de **otra razón social**
o el de una persona física en el acreedor de un proveedor grande. Validarlo **siempre** contra los
emisores de CFDI antes de usarlo, y repararlo sólo si la respuesta es única: tal cual → sin guiones →
a ≤ 2 ediciones de un emisor → por el nombre (`c3`). De 795 acreedores con pagos: 242 tal cual, 1 por
formato, 23 por parecido, 160 por nombre, **369 sin resolver**. Con la reparación la cadena completa pasa
de 701 a 855 pólizas (`[CP.8.71]`).

Lo que Kepler **no** trae y sí trae ContPAQi: el complemento de pago del proveedor (REP) y la relación
nota → factura están en el ADD de ContPAQi (`Pagos_Doc_Rel`, `CfdiRelacionados`), no en Kepler —
`FASE_CP8_ATERRIZAJE.md` §3.5 `[CP.8.64]`.

---

### 3.z.5 ⭐⭐ Qué ESCRIBE un pago a proveedor (`X-D-26` / `X-D-25`) — las 8 escrituras, deducidas (2026-11-04, `[PGP.71]`)

**Para qué sirve:** antes de escribir un pago desde la Suite (fase PGP, O3), y para leer cualquier
pago de Kepler sin asumir que vive en una sola tabla. El detalle, con las mediciones y lo que queda
abierto, está en [`FASE_PGP_PAGO_A_PROVEEDOR.md`](IMPLEMENTACION/FASES/FASE_PGP_PAGO_A_PROVEEDOR.md) §4.

**Cómo se dedujo, para que se pueda repetir:**
- En el Kepler vivo (`md_00`) **no hay disparadores, funciones ni reglas** en el schema `md`: todo lo
  escribe el programa cliente.
- `pg_stat_user_tables` deja ver inserciones, cambios y borrados de **las 360 tablas** sin permiso
  sobre cada una. En un día de operación sólo se escribieron 46, y las 46 están en el ODS: las 118 que
  el ODS no replica no se tocan en la operación normal.
- Cada regla se probó contra el estado acumulado (saldos, pólizas, acumulados), con control placebo
  donde aplicaba. Universo: 471 pagos por transferencia a proveedores de compra de oficinas,
  ago–nov 2026.

| # | Tabla | Qué guarda | Regla |
|---|---|---|---|
| 1 | `kdm1` | el documento | `c16`=`c42` importe · `c11` referencia · `c12` concepto (`kdxv`) · `c45` cuenta de tesorería (`kdb1`) · `c81`/`c82`/`c84` IVA redondeado / sin redondear / IEPS, proporcionales a lo aplicado de cada factura · `c85` banco destino (código ABM de la CLABE) · `c48` la sucursal del concepto, en texto. `c81`, `c82`, `c84` y `c17` son `varchar` |
| 2 | **`kdm5`** | **un renglón por factura** | `c7` renglón · `c8 c9 c10 c11` la factura · `c12`=`c13` aplicado · `c14` la referencia del proveedor. ⚠️ El pago **no** usa `kdm2` |
| 3 | `kdxe` (`c3='D'`) | el renglón de cuentas por pagar | `c11`=`c17` importe · `c16` referencia · `c18` concepto · `c22` cuenta de tesorería · `c20` remanente sin aplicar (0 si se aplicó todo) |
| 4 | `kdxf` | las aplicaciones | cargo `(c4,c5,c6)` = el pago · abono `(c7,c8,c9)` = la factura · `c10`=`c11` aplicado |
| 5 | `kdxe.c20` de la factura | **el saldo de la factura, GUARDADO** | `c20 − aplicado` (2,075 de 2,083 facturas abiertas; placebo 45 de 1,224) |
| 6 | **`kdxg`** | acumulados del acreedor por mes | **abonos** `c35`–`c46` (enero–diciembre) += importe; **cargos** `c47`–`c58`. Votación unánime en los 12 meses. `c5` no casa con el saldo (sin deducir) |
| 7 | **`kdc2AAMM`** | **la póliza contable**, una tabla por mes (`kdc22610` = oct-2026) | tipo `E` (egreso) · `c1` número = **MAX+1 por mes y tipo** (1..1,070 sin huecos en octubre) · un abono `102` (bancos) por el total y un cargo `201` (proveedores) por factura · `c15`–`c19` el documento. Sin renglones de IVA |
| 8 | **`kdc126`** | catálogo de cuentas con acumulados por mes | **cargos** `c27`–`c38`, **abonos** `c63`–`c74` → `201` cargo y `102` abono del mes. Un segundo juego casi igual (`c51`–`c62` / `c75`–`c86`) que no está decodificado |

**Lo que NO toca:** `kdcn26` (acumulados por centro de costo, que viven en `kdm6`; ningún pago a compra
trae `kdm6`), `kdm2` y la entrada `kdm1` de la factura (su `c42` sigue igual al total).

**El cheque (`X-D-25`)** escribe lo mismo, con `c31='Che'` y `c11 = CHEQUE <número del cheque>` (medido 2026-11-26 en los `X-D-25` de Tesorería: `CHEQUE 5377`, `CHEQUE 17228`; a veces con dos espacios. No es `CH-<folio>`, como decía esta línea), en su propio contador `KFXD2501`. Lo escribe la Suite al cobro desde `[PGP.171]`. **La
«transferencia a no proveedor» (`N-A-26`)** es otra cosa: sólo escribe `kdm1`, sin cuentas por pagar.

**⭐ El motor de documentos de Kepler.** `kdmx_26` (y `kdmx_25`) guarda el XML con el que el programa
da de alta algunos documentos (`k_docXml`: `Operacion ALTA`, los campos `k_67`, `k_81`… que son las
columnas de `kdm1`, y la póliza armada con su `npoliza`/`tpoliza`). Lo usan la nota de crédito
(`X-D-55`), el anticipo a proveedor (`X-D-60`) y `X-A-45`, **no** la transferencia `X-D-26`. Si ese
motor se puede invocar desde fuera, escribir un documento por ahí haría las 8 escrituras con la
contabilidad de Kepler en vez de reproducirla. Es la pregunta abierta al proveedor de Kepler.

**`orglogtbl_26` no es una bitácora de documentos:** sólo registra sesiones (`sysConnect_26`, `sysUser`).

### 3.c ⭐⭐ El CRM de Kepler: prospectos y cotización `U-D-35` (decodificado 2026-09-22)

La sucursal **01 Padre Hidalgo** empezó a capturar prospectos y cotizaciones en el módulo CRM de
Kepler (`crmcatpropag.kpl` = catálogo de prospectos · `crmopecotpag.kpl` = cotización). Es el paso
previo al cliente, y va a ser el CRM de la Suite.

> ⚠️ **Esto contradice el censo del 2026-09-14**, que clasificó `kdcrm*` y `kdv*` como *"features de
> Kepler sin usar — 0 filas en las 8 ramas"* y por eso quedaron fuera del ODS. **Ya no están
> vacías.** Un censo de cobertura caduca cuando el ERP estrena un módulo; la frase "0 filas" es una
> medición con fecha, no una propiedad de la tabla.

**Medido contra `192.168.10.10:1977/md_01`** (el POS de la rama 01 — dato vivo) y contra
`192.168.0.245:5432/platform_test` (mirror de dev, ⚠️ `max(kdm1.c68)` de la rama 01 = **2026-09-09**,
o sea atrasado). **Prod (Railway) NO medido**: esa sesión no tenía la credencial.

#### El prospecto es `kdudp` — el gemelo de `kdud`, no una tabla de CRM

110 columnas, misma forma que el catálogo de clientes. Verificado campo por campo contra la
pantalla de captura:

| Pantalla | `kdudp` | Resuelve contra | Ejemplo medido |
|---|---|---|---|
| Clave | **`c2`** (es la PK, como en `kdud`) | — | `100` |
| Nombre | `c3` y `c43` | — | ABARROTES ROMO |
| Dirección · Colonia · Municipio · CP | `c4` `c5` `c6` `c27` | `kdvcolonia` | CALZADA DE LOS INDIOS · SANTA FE · `LAP` · 59330 |
| Estado · País | `c35` `c36` | — | `MICH` · `MEX` |
| Tel 1 | `c7` | — | 352999999 |
| RFC | `c10` | — | ABR260928ASW |
| Correo · Contacto | `c41` `c49` | — | ROMO@ABARROTESROMO.COM · SERAFINO ROMO |
| **Sector** | `c13` | **`kduj`** (`c1`→`c2`) | `1M001` = TELEMARKETING LA PIEDAD |
| **Zona** | `c14` | **`kduk`** (`c1`→`c2`) | `01` = ZONA LA PIEDAD |
| **Medio publicitario** | `c31` | **`kdvmedios`** (→`kdvtipomedio`) | `001` = WHATS APP (`ELECT`) |
| **Tamaño** | `c52` | **`kdvtamano`** | `03` = MEDIANA |
| Fecha de alta · Estatus | `c81` `c82` | — | 2025-11-26 · `A` = Activo |

El **contacto** vive aparte en **`kdvcontactos`**, ligado por `c1` = clave del prospecto
(`c3` nombre · `c6` título → `kdvtitulos` · `c8` tel · `c12` correo · `c14` puesto).

#### ⭐ `kdvavance` es el embudo, y trae la probabilidad de cierre

| `c1` | `c2` | `c3` (%) |
|---|---|---|
| A1 | CONTACTO | 10 |
| A2 | CITA | 20 |
| A3 | PRESENTACION | 40 |
| A4 | COTIZACION | 70 |
| A5 | NEGOCIACION | 80 |
| A6 | COTIZACION ACEPTADA | 90 |
| A7 | CIERRE | 100 |
| A8 | RECHAZO | 0 |

⚠️ **La tabla `kdvavance` NO EXISTE en la rama 01** (sí en la 00 y la 02): el módulo CRM **no está
desplegado igual en todas las sucursales**. Un `SELECT` a ciegas por rama revienta, no devuelve
vacío.

⛔ **La "Etapa" de la pantalla (`Lead`) NO se resolvió.** Apunta a `kdudp.c79='1'`, pero no aparece
en `kdvavance` ni en ningún catálogo que se haya podido localizar — puede ser una lista fija del
formulario. **Queda declarado, no supuesto.**

#### La cotización es un documento normal: `U-D-35-1`

No hay tabla de cotizaciones. Entra por el mismo par encabezado/detalle que el resto del ERP, y
**`kdmm` la rotula** (nunca adivinar el doctype): `U/D/35/1 = "Cotización"`, prefijo `KFUD3501`.

| Pantalla / impreso | `kdm1` | Medido |
|---|---|---|
| Serie · folio | `c2='U' c3='D' c4=35 c5=1` · `c6` · `c63` prefijo | `UD3501-0000001` |
| Fecha · Vencimiento | `c9` · `c18` | 2026-09-22 |
| **Prospecto** | **`c10`** y `c81` | `100` → `kdudp.c2` |
| RFC · nombre · dirección (snapshot) | `c22` · `c32` `c33` `c34` | congelados en el documento |
| Moneda · paridad | `c7` · `c8` | PESOS · 1 |
| Condiciones · Comentarios | `c30` · `c24` | Pago de contado · PRUEBA PARA LA MEGADUCLES SUITE |
| Captura (fecha · hora · usuario) | `c68` · `c69` · `c67` | 2026-09-22 · 22:27 · `61` |

Renglones en **`kdm2`** con la llave de siempre `(sucursal, c1, c2, c3, c4, c6)` + `c7` renglón:
`c8` SKU · `c9` cantidad · `c10` descripción · `c11` unidad (`PAQ`) · `c12` precio · `c13` monto.

⛔ **`kdm1.c10` NO es el cliente en este doctype — es el PROSPECTO.** En una venta `U-D-10` esa
misma columna trae la clave de `kdud`. Reusar el join de ventas contra `kdud` devuelve vacío, o
peor: casa con un cliente que existe por casualidad con esa clave.

⛔ **Los IMPORTES de `U-D-35` NO están decodificados, y no se deben suponer.** Las **3**
cotizaciones que existen en todo el universo (rama 01 folio 1 · ramas 02 y 03 folio 1) están **en
ceros**: subtotal, descuento, flete, IVA, IEPS y total salen `0.00` en pantalla y en el impreso. El
decode de importes de `kdm1` está hecho para la **venta**, no para este doctype; y en la misma
condición quedan `Descuentos` (las 3 casillas), `Plazo`, `Referencia` y `Vendedor` — vacíos en las
tres. **Se decodifican cuando exista una cotización con precios.**

#### Qué llega al ODS y qué no (medido tabla por tabla, 2026-09-22)

| | tablas |
|---|---|
| ✅ **ya replicadas** | `kdudp` (111 cols = las 110 + `sucursal`, **no se pierde ninguna**) · `kdm1` · `kdm2` · `kdmm` · `kduj` · `kduk` · `kdvavance` · `kdvmedios` · `kdvtipomedio` · `kdvtamano` · `kdvtitulos` · `kdvcolonia` · `kdvtipocontacto` · `kdcrmparam` |
| ⛔ **fuera del ODS** | **`kdvcontactos`** (el contacto del prospecto — hoy **con dato**) · `kdcrmcomen` · `kdcrmdoctos` · `kdcrmcatcomen` · `kdcrmcatcompe` · `kdvcaucierr` · `kdvsegmtoava` · `kdvdoctos` · `kdvzip` · `kdvalrfc40` (estas nueve, todavía en 0 filas) |

⭐ **Consecuencia de diseño: el CRM se deriva, no se importa.** Con `kdudp` + `kdm1`/`kdm2` ya en
`kepler_ods`, prospectos y cotizaciones salen por **vista `derive-no-copy`**, sin importer y sin
tabla espejo. El único que hay que sumar a la replicación es `kdvcontactos`.

#### Dos trampas que ya están puestas

1. ⛔ **La llave del prospecto es `(sucursal, clave)`.** `kdudp` aparece **idéntico en las 7 ramas
   00–06** con la misma clave `100` — el catálogo se propaga entre plazas. Agrupar por `clave` sola
   multiplica por 7 cualquier conteo de prospectos. Es el mismo principio que §3.x para el folio.
2. ⛔ **Existe un CLIENTE distinto con el mismo nombre.** `kdud.c2='10256'` = "ABARROTES ROMO"
   (SAN MARTIN 183, RFC genérico `XAXX010101001`) no es el prospecto `kdudp.c2='100'` (CALZADA DE
   LOS INDIOS, RFC `ABR260928ASW`). **Cruzar prospecto↔cliente por nombre los funde.**

⚠️ **Hipótesis NO verificada:** `kdudp.c1` (vacío en los 2 prospectos que hay) sería la *Clave de
cliente* que la pantalla muestra en gris — el enganche prospecto→cliente al convertirlo. No hay
ningún prospecto convertido con qué probarlo; **no construir la conversión sobre esto sin medirlo.**

### 3.d ⭐ La NOTA DE CRÉDITO / DEVOLUCIÓN sobre un ticket: va a la FACTURA, no al ticket (decodificado 2026-10-10, `[MCP.7.1]`)

Kepler **nunca** aplica la nota al ticket `U-D-10`: la aplica a la factura que nace del ticket. La
cadena se lee en los campos de **documento origen** de `kdm1` (`c36` naturaleza · `c37` tipo ·
`c38` serie/caja · `c39` folio), siempre **tipo + serie + folio** (el folio no es único entre tipos):

```
ticket U-D-10 (caja c5, folio c6)
  ← factura U-D-5 (fiscal) o U-D-12 (cliente CONTADO): c36='D', c37=10, c38=caja del ticket, c39=folio del ticket
    ← nota U-A-21 (NC/dev POS fiscal) o U-A-25 (NoFis POS): c36='D', c37=tipo factura, c38=serie, c39=folio factura
```

- **Medido en prod, 2026:** 189/189 U-A-21 → U-D-5 y 475/475 U-A-25 → U-D-12 encuentran su factura,
  con cliente y fecha correctos; 9,383/9,391 U-D-5 y 4,412/4,412 U-D-12 encuentran su ticket.
- **Testigo independiente:** el saldo de la factura (`c42`) = total − Σ notas ligadas (176/183 y
  437/459; el resto, centavos). Nota cancelada: `c43='C'` y `c16=0`.
- **`kdm2`** repite la liga por renglón (`c19`–`c22` documento origen, `c23` renglón): sirve para
  saber **qué productos** se devolvieron.
- ⭐ **`kdm2.c50` de la `U-D-12` = el costo estándar de la ficha (`kdii.c77`) de esa sucursal, por unidad BASE, vigente
  al CAPTURAR la factura** (`[CSU.36]`, medido el 2026-12-02 en la red desde el 1-oct, 32,748 renglones). No es
  `kdik.c16` (promedio móvil: 113 de 156 el 2-dic, contra 156 de 156), ni el costo del ticket (`c62`/`c63`, que el clon
  copia tal cual: coinciden sólo si el estándar no cambió entre la venta y la factura — 29,186 de 29,291 del mismo día),
  ni va por el factor (`c58` ≠ 1: 32 de 45 = `c77`, 0 = `c77`×`c58`). Un producto sin costo trae `c77 = .01` y eso se copia.
  ⚠️ Para medirlo en un día pasado, el testigo del `c77` de ese día es el `c63` de los tickets de ese SKU ese día
  (el ODS sólo guarda el `c77` de HOY).
- **⛔ No sirven para esta liga:** `kdm5` (en sucursales no hay aplicaciones de U-A-21/25),
  `kdue` (trae cargo y abono del cliente pero sin folio que los una) ni
  `analytics.erp_receivable_documents` (no incluye el tipo 10).
- **⛔ El estado del ticket (`c43`) NO es señal:** 'A'/'R' sólo por el camino U-A-21 y con
  CONTADO hay 2,333 tickets 'A' sin cadena; el camino U-A-25 deja el ticket en 'F'.
- **⛔ Notas sin documento origen** (en la 04, 2026: 24 U-A-21 y 104 U-A-25) **no se ligan**. Buscarlas
  por cliente + importe da candidato único en 6 de 52: no se hace. La nota se debe hacer **desde la
  factura del ticket** en Kepler.
- **Uso:** `analytics.erp_ticket_credit_notes(sucursal[], caja[], folio[])` (función, mig
  `20261010042824`): por lote, en vivo, 97 ms por 300 tickets. Como vista tardaba ~1 s por 300.
- Ejemplo: `04UD1003-0002051` $326.80 ← `UD0501-0001768` (saldo 0.00) ← `UA2101-0000106` $326.80
  «CUCHARA ERA MAS GRANDE».

### 3.x El kardex (`kdij`) y el reparto entre sucursales — `[NP.16]`, medido 2026-10-09

**`kdij` es la historia de movimientos de inventario por almacén** (2.1 M renglones, 635 MB). Decodificado
contra un producto real y contra sus documentos:

| columna | qué es |
|---|---|
| `sucursal` / `c1` | la rama / el almacén (`c1 = sucursal` = almacén principal; las rutas son `01-002`…) |
| `c2` | siempre `1` (numérico) |
| `c3` | el SKU |
| `c4`-`c5`-`c6`-`c7` | el documento: género, naturaleza, tipo, serie (`X-A-40-1`, `U-D-10-2`…) |
| `c8` / `c9` | folio / renglón |
| `c10` | la fecha del movimiento |
| `c11` / `c12` | cantidad y su unidad **tal como las trae el renglón** (`kdm2.c9` / `kdm2.c11`, 5,897 de 5,897 entradas `X-A-40`): **no convierte con `c58`** — si el renglón dice `CJA`, el kardex dice `CJA` (ver `[PQ.112.2]` abajo) |
| `c13`=`c14` · `c21`=`c22` | importe del renglón (`kdm2.c13`) · importe a costo (`kdm2.c26`). En una salida, `c13/c11` = el costo promedio de ese momento |
| `c15` · `c16` · `c19` · `c20` | proveedor/cliente (`kdm1.c10`) · concepto (`kdm1.c12`) · referencia del renglón (`kdm2.c28`) · moneda |
| `c17` | ⭐ **la existencia ANTES del movimiento** (la calcula el cliente de Kepler; medido 2026-11-24, `[PQ.112.1]`) |
| `c29` | el primer dígito del renglón (5,798 de 5,798) |
| `c30` | `E` entrada / `S` salida |
| `c37`-`c41` | el documento de origen (`A-37` para la orden de entrada, `D-41` para la recepción de un traspaso) |

⭐ **`[PQ.112.1]`/`[PQ.112.2]` (2026-11-24):** una orden de entrada deja exactamente un `kdij` por renglón y sus 42
columnas salen del renglón y su cabecera (salvo `c17`, `c29`, `c30`). Kepler **no convierte la unidad en ningún paso**
(OC → vale → orden → kardex), y `kdil` suma crudo. El costo que queda es **promedio móvil** (552 casos contra 3 de
«última entrada»; 7.7 % sin regla). Detalle y el hallazgo de las OC en `CJA` escritas por la Suite:
[anexo R §3b](IMPLEMENTACION/FASES/FASE_PQ_ANEXO_RECEPCION_EN_KEPLER.md).

⭐ **Se consulta por su llave** `(sucursal, c1, c2, c3)`: el barrido de la primera entrada de ~1,200 SKUs
en las 9 sucursales tarda **0.8 s**. ⚠️ No hay índice por `c3` solo: sin fijar `sucursal`/`c1` es un
recorrido completo.

**La compra física es `X-A-40` (orden de entrada), no `X-A-20`.** La aplicación contable (`X-A-20`, la
que leen `erp_goods_receipt_lines` y Productos nuevos para fechar la compra) llega días después: en 33
de 1,207 productos nuevos el kardex trae una entrada anterior (en uno, 3 meses). Primeras entradas
medidas: `X-A-40` 837 · `N-A-30` (ajuste) 97 · `U-A-50` (traspaso) 71 · otros 20 · sin kardex 182.

**El reparto entre sucursales son dos documentos que cuadran:**

| documento | dónde | qué es |
|---|---|---|
| `U-D-41` con destino (`kdm1.c10`) `TI###` | la que reparte | traspaso a otra sucursal |
| `U-A-50` (origen `D-41`) | la que recibe | la recepción de ese traspaso |
| `U-D-41` con destino `RUTA nn` / `RD nnn` | la que carga | carga a camión de ruta |
| `U-D-41` con destino de cliente y `kdm1.c27 = 'TELEMARK'` | la que surte | **remisión de telemarketing**: se factura después como `U-D-8` a los mismos clientes → YA es venta |

Medido en 30 días: 1,207 remisiones de telemarketing, 804 traspasos `TI`, 265 cargas a ruta, y nada más.
En un producto, 26 cajas mandadas con `U-D-41 TI` = 26 cajas recibidas con `U-A-50`.
⚠️ **No sumar las remisiones de telemarketing como reparto ni como venta aparte:** se cuentan dos veces.

⛔ **La existencia (`kdil`) es la SUMA CRUDA del kardex, sin convertir rótulos.** Medido 2026-10-09 sobre los
productos nuevos: en 4,781 de 4,959 plaza×producto (96.4%) `sum(kdil.c4 + c8 - c9)` = la suma de `kdij.c11` con
signo por `c30`, sin mirar `c12`. Si la ficha cambia de unidad base (paquete → pieza), los renglones viejos quedan
en el rótulo viejo y se suman como si fueran de la base nueva: 180 paquetes cuentan como 180 piezas. 173
plaza×producto de 50 productos nuevos estaban así. Un ajuste de inventario (`N-A-30` / `N-D-30`) posterior lo
corrige (fija la existencia por conteo). Productos nuevos lo declara como «existencia en duda» (`[NP.16]`).

---

## 4. Cómo llega Kepler a la plataforma — el pipeline `kepler_ods`

Este es el corazón de la integración. **No leemos las DBs de sucursal directo desde la app.**

```
8 DBs Kepler — ramas 00..07, Postgres 16.4 en el POS
        │  ① replicación lógica nativa (WAL).  Publicación FOR TABLES IN SCHEMA md.
        │     MEDIDO 2026-09-11: las 8 conectadas, lag 1–28 SEGUNDOS.  ✓ sano
        ▼
  kepler_md_00 … kepler_md_07   (réplicas en :5433, mismo schema md.*, Postgres 18.6)
        │  ② replicate-ods-live.js — normaliza y consolida en UNA tabla por entidad
        │     MEDIDO EN PROD 2026-09-12: paridad Δ=0 en 6 de 8 ramas, frescura del día.  ✓ sano
        ▼
  kepler_ods.*   ← LA FUENTE CANÓNICA (single-DB, columna `sucursal`)
        │  vistas "derive-no-copy" (erp_collections, erp_customers, kepler_bank_movements…)
        ▼
  analytics.* / commercial.*  → endpoints → frontend
```

- **`kepler_ods.*`** es el modelo canónico: una tabla por entidad Kepler, con columna `sucursal`.
  **Todo lo que necesite dato de Kepler debe leer de acá**, no de las ramas ni de bases intermedias
  viejas (`KP_CONCENTRADA`, `Mega_Dulces`).
- ⚠️ **La rama `00` de Kepler SÍ está en el pipeline** (réplica `kepler_md_00`, suscripción activa).
  Lo que **no** está es el **CEDIS de verdad**, que corre sobre **Access 97** y es otra cosa
  (Fase CA). Este doc decía que "el CEDIS (00)" estaba fuera del pipeline — mezclaba las dos, ver §2.3.
- Runbook operacional del pipeline: [`docs/IMPLEMENTACION/RUNBOOK_REPLICACION_LOGICA.md`](IMPLEMENTACION/RUNBOOK_REPLICACION_LOGICA.md).
- Modelo canónico y anti-desincronización: [`docs/MODELO_CANONICO_DATOS.md`](MODELO_CANONICO_DATOS.md).

### 4.1 ⛔⛔ ANTES DE MEDIR EL ODS: asegurate de estar mirando PRODUCCIÓN

> **`DATABASE_URL_NEW` del `.env` NO es producción.** Apunta a
> **`192.168.0.245:5432/platform_test`**, la réplica de **desarrollo**. Producción es Railway
> (`trolley.proxy.rlwy.net/railway`, en el `.env` bajo `FLEET_DB_URL`). Ver
> [`reference_prod_db_connection_topology`] y `VERDAD_ABSOLUTA.md` §13.3.
>
> ⚠️ **Esta sección afirmó durante un día un incidente de producción que no existía** — ODS con 2–7
> días de atraso, sucursal 07 ausente, cinco jobs muertos — porque midió `platform_test` creyéndola
> prod. **Si vas a publicar una cifra del ODS, declará contra qué host y qué nombre de base la
> mediste**; el nombre de la variable de entorno no alcanza.
>
> ⚠️ Y al enmascarar la credencial para no filtrarla, **no recortes el destino**:
> `sed 's#://[^@]*@#://***@#'` conserva host y base. Un `grep -oE '@[0-9.]+:[0-9]+'` esconde
> justamente la palabra `test`.

**Estado real de PROD, medido el 2026-09-12** contra las 8 réplicas:

| | medido |
|---|---|
| Paridad `kdm1` réplica vs `kepler_ods` | **Δ = 0** en 6 de 8 ramas; **−6** (suc 03) y **−3** (suc 07) = filas en vuelo |
| Frescura | `max(c68)` = **el día** en las 8 ramas |
| Sucursal 07 | **completa**: 9,551 productos · 2,704 existencias · 1,916 de 1,919 encabezados |
| Carriles | `ods_live_hot` y `ods_live_mirror` **latiendo**, con 151 y 114 filas en la pasada |

**Cobertura de tablas (censo clasificado 100%, 2026-09-14):** de las **371** del universo Kepler
(unión de las 8 réplicas), `kepler_ods` replica **236**. Las **138** restantes **NO son hueco de
datos**, medido: **76 vacías** (0 filas en las 8 ramas — features de Kepler sin usar: CRM `kdcrm*`,
cotizaciones `kdv*`, promos, variantes `kdm3/4/7/9`, `kdpord2/3/4/8`, `webuser`, `kdtriggers`) +
**55 módulos no consumidos** (43 fiscal-CFDI `kdfe*` · 8 RH/nómina `kdrh*` · 4 POS `pos95*`) +
**7 de período** (`kdc2YYMM` + anuales, los maneja la rotación). El ODS espeja las 236 que cargan
el dato comercial/inventario/movimientos; lo de afuera es vacío, fuera de alcance, o período.

> ⚠️ **Ese renglón caducó en parte, medido el 2026-09-22.** La rama 01 estrenó el módulo **CRM**:
> `kdudp` (prospectos) y `U-D-35` (cotización) **tienen dato** y sus catálogos también
> (`kdvmedios`, `kdvtamano`, `kdvtipomedio`, `kdvcolonia`, `kdvtitulos`, `kdvavance`). Casi todos
> ya estaban replicados igual, pero **`kdvcontactos` quedó afuera y hoy tiene filas**. Decode
> completo en **§3.c**. *La lección: «0 filas en las 8 ramas» es una medición con fecha, no una
> propiedad de la tabla — un censo de cobertura hay que re-correrlo cuando el ERP estrena módulo.*

**Lo que SÍ está abierto en prod** (verificado, no supuesto):

- ⚠️ **El carril pierde filas por encima de su baseline.** `cdc_reconcile` termina en `error` con
  *"ventana 3d · huecos **536** · repuestas 536 · sobrantes 14,599"* contra un umbral de 50 y un
  baseline conocido de **48–167 huecos / 3 días**. El reconciliador **las repone todas** — o sea que
  el dato publicado está bien — pero la causa del goteo no está diagnosticada.
- ⚠️ **14,599 "sobrantes"** = filas en el ODS que ya no están en el origen: **DELETE no propagado**
  (el ODS es UPSERT-only, regla 2).
- ✅ **`db_health_scan` y `analytics_refresh` SÍ corren** (`host=api`: son `@Cron` del NestJS, no del
  crontab de `md`): `last_finish` hace minutos, `status=ok`. ⛔ **Corrección 2026-09-12:** una versión
  anterior de esta sección los declaró *"muertos desde 2026-07-31"* — **falso**, deducido de
  `last_start`, columna congelada por el bug OBS.8. El `health_watchdog` los reportaba **vivos** y
  acertaba: lee `last_finish`, no `last_start`. Ver `VERDAD_ABSOLUTA.md` §7 / §13.2.
- ⛔ **Lo que SÍ queda abierto: la alarma no sale del edificio.** `health_watchdog` sin
  `WATCHDOG_WEBHOOK_URL` ni `SMTP_*` (*"canal externo: NINGUNO"*): la única salida es la campana del
  tablero — inútil si lo caído es el API que la muestra. Necesita una URL que sólo el dueño puede dar.

### 4.2b ⛔⛔⛔ LA CAUSA RAÍZ: `ods_repl` no puede leer las tablas NUEVAS (2026-09-12)

**Toda tabla que Kepler cree de hoy en adelante nace invisible para la replicación, en silencio.**

```sql
-- medido en los 6 POS alcanzables, idéntico en todos:
default_privileges en schema md:  sa(r):platform_ro=r/sa  |  postgres(r):ods_repl=r/postgres
                                  ▲ el rol que CREA          ▲ un rol que NO crea nada
```

El `ALTER DEFAULT PRIVILEGES` quedó **cruzado**. Las tablas de Kepler las crea **`sa`**, y bajo `sa`
sólo se declaró `platform_ro`. A **`ods_repl`** —el usuario con el que corre el **tablesync**— se le
declaró el default bajo `postgres`, que no crea tablas. El runbook
[`RUNBOOK_REPLICACION_LOGICA.md`](IMPLEMENTACION/RUNBOOK_REPLICACION_LOGICA.md) **sí** manda las dos
líneas; en la realidad sólo entró una.

**Cómo falla:** el worker de tablesync intenta el `COPY`, no tiene `SELECT`, falla y **reintenta para
siempre**. La tabla queda en `pg_subscription_rel` con `srsubstate='d'`. ⚠️ **La suscripción sigue
`enabled`, el apply worker sigue sano y el lag sigue en segundos** — sólo esa tabla no llega.
`sub_md_00` acumulaba **9,568 `sync_error_count`** por esta vía sin que nada se pusiera rojo.

**Medido el 2026-09-12** — la cobertura explicativa es total:

| observación | causa |
|---|---|
| `kdc22608` (ago) replicó en las 7 ramas | `has_table_privilege('ods_repl', …)` = **true** (hubo un `GRANT` explícito después de crearla) |
| `kdc22609` (sep) **no** replica en 01–06 | = **false** |
| las ramas `00` y `07` **sí** tienen septiembre | su `kdc22609` sí quedó legible |
| las 7 tablas `kdrh*`/`kdfe33nomem` de la `00`, trabadas desde siempre | = **false** |

**El arreglo (requiere `sa` o superusuario en CADA POS — `platform_ro` no alcanza):**

```sql
-- 1) la línea que faltaba: evita que vuelva a pasar con CADA tabla futura
ALTER DEFAULT PRIVILEGES FOR ROLE sa IN SCHEMA md GRANT SELECT ON TABLES TO ods_repl;

-- 2) destrabar lo que ya está en 'd' — UNA tabla por sentencia, NO `ON ALL TABLES`
GRANT SELECT ON md.kdc22609 TO ods_repl;
```

⚠️ **No usar `GRANT SELECT ON ALL TABLES IN SCHEMA md` en horario hábil.** Toma lock sobre las ~330
tablas y las retiene hasta el commit: es un POS con cajas cobrando. Grant por tabla, auto-commit.

✅ **No hace falta re-ejecutar el `REFRESH`**: las tablas ya quedaron enroladas en `d` y el tablesync
reintenta solo — en cuanto el `GRANT` entre, completan y se ponen en `r`.

⚠️ **La rama `06` necesita un paso extra antes**: su `REFRESH` aborta con
`relation "md.kdrhaspent" does not exist` — el POS creó esa tabla y la réplica nunca la recibió
(el DDL no se replica). Hay que crearla en el suscriptor primero. De las 8 réplicas sólo `md_07` la
tiene, así que el DDL hay que sacarlo del POS de la `06`, **no** copiarlo a ojo desde la `07`.

### 4.2 ⏰ La bomba de calendario — fecha exacta: **2027-01-01**

Kepler crea tablas nuevas al cambiar el período (`kdc2YYMM` mensual; `kdcn<YY>`, `kdmx_<YY>`,
`orglogtbl_<YY>` anuales) y **la replicación lógica no replica DDL**. Si el suscriptor no tiene la
tabla, el apply worker muere con `target relation does not exist` y **reinicia cada 5 s para siempre**:
la réplica se congela entera, con la suscripción en `enabled` y el latido en verde.

Medido en las **8** réplicas (2026-09-11): todas cubiertas hasta **`kdc22612`** (dic-2026) y las tres
familias anuales hasta **`_27`**.

> ⛔ **El primer mes sin cobertura es `kdc22701` — enero de 2027 — y cae en las 8 ramas a la vez.**
> Las tres familias anuales aguantan hasta 2028-01-01.
>
> ✅ **El desactivador SÍ corre.** `ensure-monthly-tables.js` lo invoca `reconcile-ods-window.js`, que
> en prod late como el job **`cdc_reconcile`** (última corrida: el mismo día). ⚠️ **Corrección:** una
> versión anterior de esta sección decía que estaba *"escrito y nunca levantado"* citando `CLAUDE.md`
> — ese estado es viejo; el job existe en `analytics.cron_runs` de producción.
>
> ⚠️ Lo que **sí** queda por verificar es si pre-crea con margen o **justo al cambiar el mes**: si
> corre después de que Kepler ya escribió en la tabla nueva, la carrera la gana Kepler y la réplica
> se congela igual. **Corregido de paso:** el header de `ensure-monthly-tables.js` dice que "el 1 de
> enero de 2027 vencen las cuatro familias a la vez"; hoy ya no — las tres anuales están pre-creadas
> para 2027 y sólo vence la mensual.

---

## 5. Reglas de oro (te ahorran bugs de datos)

> ### 0. NUNCA ADIVINES UNA COLUMNA. INVESTIGÁ LA FUENTE.
>
> Kepler no tiene nombres de columna ni comentarios: es `c1, c2, c3…` sobre **322–358 tablas por rama**
> (371 en la unión; medido §2.4 — este párrafo decía "226"). Eso vuelve
> **irresistible** suponer — y toda suposición sobre un `cN` termina en dinero mal calculado, porque
> nadie la ve fallar: devuelve un número plausible.
>
> Antes de usar un `cN` en código, **probalo contra una verdad externa**:
> - **Contrastalo con un hecho independiente.** ¿El costo? contra lo que realmente pagamos. ¿El precio?
>   contra lo que realmente cobró el PdV. Si la mediana de la razón no da ~1.000, no es lo que creés.
> - **Probá la unidad explícitamente.** ¿La razón se pega a 1, a `bf`, o a `1/bf`? Es la prueba que
>   destapó ADR-051 (3.3 pp de margen falso) y la que confirmó §2.1.
> - **Buscá el placebo.** Corré el mismo test sobre la ventana espejo *anterior*. Un 78% que también
>   da 78% hacia atrás no es señal, es rotación.
> - **Pedí la pantalla.** Una captura del Kepler real decodifica en un minuto lo que la aritmética
>   tarda horas en inferir — y encima la verifica renglón por renglón. `kdpv_prov_prod` salió así.
> - **Escribí cómo lo verificaste**, no sólo la conclusión. El que venga necesita poder re-correr la prueba.
>
> Y cuando la fuente no alcance para decidir, **declaralo** — no lo dibujes como cero ni lo publiques
> con `%`. Un dato ausente que se declara cuesta una consulta; uno que se adivina cuesta un trimestre
> de decisiones. Corolario operativo: **un descubrimiento vacío nunca es un estado válido** — es la
> fuente inalcanzable disfrazada de éxito (ver [`GOTCHAS.md`](GOTCHAS.md) §30).

1. **Derivar, no copiar.** Si `analytics.*` necesita un dato de Kepler que ya está en `kepler_ods`, hacé una
   **vista/MV** sobre `kepler_ods`, no un importer que copie a otra tabla. Copiar = split-brain garantizado
   (el mismo atributo escrito por N feeds a N cadencias). Tabla real solo para dato **propio** de la app o
   snapshots point-in-time correctos (ej. `order_lines.unit_price`).
2. **El ODS es UPSERT-only → no propaga hard-DELETE.** Una vista sobre `kepler_ods` puede mostrar SKUs
   descontinuados para siempre. (Se está resolviendo con CDC por WAL; hasta entonces, tenelo en cuenta.)
3. **`units` NO es la verdad; usá `revenue`.** Hay un quiebre de datos de unidades (inflado ~3.9× desde
   oct-2025 por un tema de factor de caja). Para demanda/rotación anclá a **revenue**, no a unidades.
4. **RLS no aplica a vistas/MVs.** Si derivás una tabla tenant-scoped desde `kepler_ods` (que es single-tenant
   crudo), tenés que reinyectar `tenant_id` explícito o rompés el aislamiento. Ver [`docs/GOTCHAS.md`](GOTCHAS.md) §1.
5. **Box factor: usá `analytics.v_product_box_factor`, NUNCA `kdii.c84` crudo.** `c84 IN (0,1)` **no**
   significa "no tiene caja" — significa "Kepler no lo capturó". Medido 2026-08-31: 7,247 SKUs marcados
   así y **6,135 sí tienen escalera de unidades real** en `kdpv_prov_prod` (factor mediano 16×). Tomar
   `c84` a ciegas falla en 4 de cada 5. Tampoco lo adivines del nombre. Ver §2.1.
6. **`kepler_ods` filtra por `sucursal`, no por `c1`** (la PK de catálogos es `(sucursal, c1)`).
7. **En las tablas de detalle (`kdil`, **`kdik`**, `kdij`, `kdue`, `kdxe`, `kdpv_descuxq`), `c1` es el ALMACÉN, no la sucursal.** En `kepler_ods`/`kp.*` la rama real es la columna `sucursal` (agregada al concentrar); `c1` es el almacén dentro de la rama. Para existencia de rama: `WHERE sucursal='03' AND c1='03'` (almacén principal).
   ⚠️ **`kdik` faltaba en esta lista** (agregado 2026-09-11, medido).
   ⛔⛔ **Y esta confusión NO se ve fallar.** En **7 de las 8 ramas hay un solo almacén y su código es
   igual al de la sucursal** (`md_04` → almacén `04`), así que tratar `c1` como sucursal **devuelve el
   resultado correcto**. La única que lo delata es la **`03`, que tiene tres almacenes** (`01`=3 filas,
   `02`=3,664, `03`=4,561). Un bug que sólo existe en una sucursal es un bug que se atribuye a "datos
   sucios de esa tienda" durante meses.
   ⭐ **Y POR QUÉ la `03` tiene almacenes ajenos: arrastra la RÉPLICA de otra rama.** La base
   `md_03` guarda sus propios documentos **más una réplica de `md_02`** — no es corrupción, es cómo
   está montada. Por eso el filtro de la nota 7 no es higiene opcional: sin `AND c1 = <nº de la
   rama>` estás contando documentos de **La Piedad** como si fueran de **8 Esquinas**.
   Los totales con `kp.*` **cuadran igual** (~3.4M en `kdm2`): no hay inflado, hay mala atribución.
   ⛔ **Ya cobró, el 2026-10-02:** la vista `v_erp_physical_count_variance` de `[IC.0]` atribuyó
   **220 cabeceras del almacén `02`** a 8 Esquinas. Había pasado su smoke en verde (10/0) y cuadraba
   contra el ODS al centavo — porque se verificó **contra sí misma**. Lo encontró el candado que la
   cruzó con una segunda implementación (`[IC.3]`).
   ⚠️ Este párrafo estuvo escrito desde el 2026-08-24 en `docs/IMPLEMENTACION/ARQUITECTURA_DATOS.md`,
   un documento **sin un solo enlace entrante** que nadie leyó — y el bug se cometió igual. Se
   rescató acá al retirarlo. *Documentar algo donde nadie lo busca no es documentarlo.*
   ⚠️ **La existencia NO es `kdil.c9`** — eso son las SALIDAS. Es `c4`+`c8`−`c9` (alineado con §2.2; la
   contradicción interna que arrastraba esta regla quedó cerrada 2026-09-12).
8. **La notación `X-A-30` = género(`c2`)·naturaleza(`c3`)·grupo(`c4`) en `kdm1`.** El número (30/35/40…) es el **grupo** (`kdm1.c4` = `kdmm.c3`), no el "tipo". Validado vivo 2026-08-25.

---

## 6. Importers / feeds relevantes

Viven en [`database/importers/`](../database/importers/). Los principales de Kepler:
- `kepler/replicate-ods-live.js` — el normalizer que alimenta `kepler_ods` (dos carriles: ctid + hash-delta).
  ⚠️ **Dos cosas que el carril de `ctid` NO puede ver, por diseño:**
  **(1)** un **hard-DELETE** en origen no se propaga (el UPSERT no borra; raro en un ERP, pero pasa);
  **(2)** un **`VACUUM FULL`** reescribe los `ctid` de la tabla entera, así que el carril pierde su
  referencia y deja de reconocer lo que ya shipeó. El `autovacuum` normal **no** mueve tuplas vivas y
  no tiene ese efecto. Las dos se resuelven igual: la pasada **`--full`** del nocturno reconcilia.
  ⚠️ Rescatado el 2026-10-02 de `docs/IMPLEMENTACION/ARQUITECTURA_DATOS.md` al retirarlo — era el
  **único** lugar del repo donde estaba escrito lo del `VACUUM FULL`, y ese doc no tenía un solo
  enlace entrante.
- `kepler/import-kepler-*.js` — cargas específicas (stock, precios, rotación, proveedores, uom, bank-movements…).
- `mega_dulces_sync.js` — sync nocturno legacy (en retiro a favor del ODS).

Casi todos son **idempotentes** y corren en **dry-run por default** (necesitan `--apply`). Leé el header de
cada uno antes de correrlo.

---

## 7. Conexiones y credenciales

**No están en este doc a propósito.** Las connection strings (réplicas locales, ODS, ramas) viven en `.env` /
el vault del equipo. Pedilas al lead por el canal seguro (Etapa 2 del roadmap). Nunca las pegues en código,
commits ni chat.

---

## 8. Para profundizar

| Doc | Para qué |
|---|---|
| [`KEPLER_CATALOGO_TABLAS.md`](IMPLEMENTACION/KEPLER_CATALOGO_TABLAS.md) | Barrido curado de tablas por dominio |
| [`KEPLER_TABLAS_COMPLETO.md`](IMPLEMENTACION/KEPLER_TABLAS_COMPLETO.md) | Inventario de las 330 tablas |
| [`RUNBOOK_REPLICACION_LOGICA.md`](IMPLEMENTACION/RUNBOOK_REPLICACION_LOGICA.md) | Operar el pipeline de replicación |
| [`MODELO_CANONICO_DATOS.md`](MODELO_CANONICO_DATOS.md) | Fuente única por entidad, anti-desync |
| [`GOTCHAS.md`](GOTCHAS.md) | Trampas de RLS/knex/migraciones al tocar estos datos |
