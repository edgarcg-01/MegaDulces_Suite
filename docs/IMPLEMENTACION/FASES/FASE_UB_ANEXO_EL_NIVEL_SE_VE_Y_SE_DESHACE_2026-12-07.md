# UB · Anexo — El nivel se ve y se deshace (UB.VN)

> **OBJETIVO** — Que quien asigna productos a las ubicaciones **vea lo que hay en el nivel que está
> tocando**, completo y sin topes escondidos, y que **pueda deshacer lo que dio de alta mal**: una
> asignación, un nivel, un rack, un pasillo o un mueble del croquis.
>
> ⛔⛔ **ALCANCE: SÓLO LA PIEDAD ABASTOS (02)** — Edgar, 2026-12-07: *«estamos en Abastos
> únicamente.»* Todas las cifras de este anexo se **remidieron acotadas a esa sucursal** a las
> **14:25 del 2026-12-07**. Las del universo completo (4 sucursales) quedan en §2 como contexto,
> rotuladas, **porque medían una sucursal que no es la nuestra**.
>
> **MÉTRICA MEDIDA HOY (2026-12-07, 14:25, sólo Abastos)** — De los **55 racks con producto**,
> **15 (27 %) tienen más productos que el tope con el que la pantalla los pide**, y detrás de ese
> corte quedan **82 niveles** cuyo contenido puede verse incompleto —o vacío— sin que nada lo diga.
> Y por el camino que ofrece la suite se han dado de baja **0 ubicaciones**, porque el
> único camino que existe exige abrir una revisión de piso que **nunca se ha abierto
> ni una vez** (0 revisiones en Abastos) — las 69 bajas que hoy existen se hicieron **por SQL,
> fuera de la pantalla**.
> → **META:** que el renglón del nivel diga la verdad sobre su universo, y que exista un camino de
> baja que una persona pueda recorrer sin ritual previo.
>
> **CAPA TOPE** C3 · **ÁREA** Almacén / Tienda · **DUEÑO** pendiente (D5) · **ESTADO** ⬜
>
> **Pedido literal (Edgar, 2026-12-07):** *«necesito que al dar clic se pueda desplegar una lista
> con los productos asignados en ese nivel. Llevar un mejor control visual para la persona que está
> asignando, tanto el producto como el nivel. Poder borrar pasillos, niveles, productos, racks,
> etc. Audita esto que te estoy pidiendo y documéntalo para generar entregables.»*
>
> Anexo de [`FASE_UB_UBICACIONES.md`](FASE_UB_UBICACIONES.md). **No es fase nueva**: UB ya está 🔨.

---

## 0. Con qué se midió — nivel de evidencia

| Nivel | Qué se usó | Qué se puede afirmar de acá |
|---|---|---|
| **B — base** | `pg-prod` en **sólo lectura**, `system_identifier` **7688376744939610156**, el 2026-12-07 | volúmenes, cobertura, huecos, cuántos registros caen detrás de cada tope |
| **C — fuente** | los cinco componentes de `apps/view/.../almacen` y los tres servicios de `libs/commercial/src/lib/warehouse-locations` | qué endpoints existen, qué tope pide cada pantalla, en qué orden filtra |
| **A — pantalla viva** | **NO MEDIDO** | ⛔ nada de esta auditoría afirma altura, pliegue, recorrido con teclado, `forced-colors` ni lector de pantalla. Eso exige abrir las pantallas con datos de La Piedad Abastos y queda como criterio de aceptación, no como hallazgo |

El contraste **sí** se calculó, que no necesita navegador: el instrumento se corrió con sus dos
controles obligatorios y los acertó (negro sobre blanco **21.00**, `#777777` sobre blanco **4.48**).

---

## 1. En una pantalla

El módulo de ubicaciones **está caliente**: en los últimos 45 días el listado de productos se pidió
**13,930 veces en 15 días distintos**, y se crearon asignaciones con **4,522 llamadas en 8 días**.
No es una pantalla dormida que haya que justificar; es donde 25 personas están trabajando ahora.

Lo que el pedido de Edgar toca son dos huecos reales, y los dos ya tienen cifra:

1. **Ver** — las dos pantallas que muestran «qué hay en esta ubicación» piden los productos **del
   rack entero, cortados en 50**, y recién después filtran al nivel. Cortar primero y filtrar
   después pierde justo lo que se busca. Con racks de hasta **86 productos** en Abastos, hay **82 niveles**
   donde ese renglón puede mentir por omisión.
2. **Borrar** — de las cinco cosas que Edgar nombra (pasillo, nivel, producto, rack, «etc.»),
   **una sola se puede deshacer hoy desde la pantalla sin condiciones**: el producto. El rack sólo
   dentro de un ritual que nadie ha usado; el nivel, el pasillo y el mueble del croquis, **de
   ninguna forma**.

---

## 2. El universo, medido en producción — **La Piedad Abastos (02)**, 2026-12-07 14:25

⛔ **Éste es el universo del trabajo** (Edgar: *«estamos en Abastos únicamente»*).
`system_identifier` **7688376744939610156** (prod viva). Todas las filas son del **mismo instante**.

| | Abastos (02) |
|---|---:|
| Niveles vivos (`familia='ubicacion'`, `estado<>'baja'`) | **367** |
| Racks (zona+pasillo+rack) | **89** |
| Pasillos | **11** |
| Asignaciones de producto vivas | **2,132** |
| Niveles **con** producto | **253** |
| Niveles **vacíos** | **114 (31 %)** |
| Racks sin un solo producto | **34 de 89 (38 %)** |
| Racks **con** producto | **55** |
| Racks por encima del tope de 50 productos | **15 de 55 (27 %)** |
| Productos en el rack más cargado | **86** |
| Niveles detrás del corte | **82** |
| Piezas del croquis (familia ≠ `ubicacion`) | **0** — en Abastos **no hay ninguna** |
| Niveles `bloqueada` | **0** |
| **Revisiones de mapa en toda la historia de Abastos** | **0** |
| **Ubicaciones dadas de baja** | **24** — resto del pasillo TF tras rehacerlo. Antes del 2026-12-07: **0** |

> ⚠️ **Estas cifras son de DESPUÉS de las bajas de hoy, y eso las mueve.** El 2026-12-07 se
> quitaron en Abastos **402 asignaciones**, **387 de ellas por pedido de Edgar en esta sesión**
> (97 de TA03/TA05/TA07 + 290 de todo el pasillo **TF**). Antes de esa operación, Abastos tenía
> **2,432** asignaciones vivas y menos niveles vacíos. Quien compare con una medición anterior a
> las 14:00 va a encontrar la diferencia acá, no en un defecto.

> **Contexto, NO es el universo del trabajo** — el mismo corte en las 4 sucursales (13:17, antes de
> las bajas): 1,174 niveles (PH 471 · Yurécuaro 324 · Abastos 378 · CEDIS 1), 241 racks, 31
> pasillos, 4,414 asignaciones vivas, 613 niveles vacíos (52 %), 126 racks sin producto, 22 piezas
> de croquis, 0 revisiones y 0 bajas. Se conserva **rotulado** para que nadie lo lea como Abastos.

Quién puede gestionar ubicaciones hoy: **25 personas en 4 roles** — surtidor (12),
encargado de tienda (10), encargado de bodega (2), supervisor (1).

> ⭐ **Este universo se mueve mientras se lo mide, y vale decirlo.** La primera pasada de esta
> auditoría contó **319** niveles en La Piedad Abastos; media hora después eran **378**. No fue un
> error de la consulta: **se dieron de alta 62 ubicaciones en esa sucursal entre las 12:00 y las
> 13:17 del 2026-12-07**, mientras se escribía este anexo. Las cifras de arriba son todas del
> mismo instante (13:17). La lectura que importa: el módulo **se está cargando ahora**, en la
> sucursal del trabajo, que hoy concentra 2,132 asignaciones, así que el costo de H1 crece todos los días.
>
> ⭐⭐ **Vuelto a medir el 2026-12-07 y sigue pasando, más rápido:** entre las **14:06 y las 14:17**
> se dieron de alta **80 asignaciones nuevas** en Abastos — 11 minutos, 0 niveles nuevos. **Hay
> gente asignando mientras se escribe esto.** Por eso toda cifra de este anexo lleva su hora, y por
> eso una baja masiva se hace **midiendo antes y después en la misma transacción**, nunca comparando
> contra un conteo de hace media hora.

> ⚠️ **Cómo se re-mide esto, porque es fácil equivocarlo:** hay que agrupar por **`warehouse_id`
> además de** zona, pasillo y rack. Los códigos de ubicación **se repiten entre sucursales**:
> agrupando sólo por `left(code,4)` salen 79 racks / 42 con más de 50 / 127 niveles, que son cifras
> de otro universo. Las de este anexo **filtran por `warehouse_id` = Abastos** y agrupan por
> `left(code,4)`, que dentro de UNA sucursal sí identifica al rack. ⭐ Y por eso acotar importa:
> «TA03» existe en Abastos **y** en Yurécuaro, así que cualquier baja o conteo que no filtre por
> sucursal toca la que no es.

> ⚠️ **Escritura en prod del 2026-12-07, 13:40 — pedida por Edgar.** Se **quitaron** (baja suave:
> `deleted_at`, `deleted_by`, con rastro) las **97 asignaciones vivas de TA03, TA05 y TA07 de La
> Piedad Abastos**: 39 + 36 + 22. Control antes/después: 97 → 0, y las **115** de los mismos
> códigos en Yurécuaro quedaron intactas. Se replicó exactamente lo que hace el botón «Quitar»
> (`remove()`), no un `DELETE` físico. ⛔ Se hizo por SQL porque **no existe un «quitar todos los
> productos de este rack»** — es `[UB.VN.4]`, sin construir. Las cifras de la tabla de arriba son
> de **antes** de esta operación.
>
> ⚠️ **Segunda y tercera escritura en prod del 2026-12-07 — pedidas por Edgar** (*«borremos también
> todos los productos del TF»*). Se quitaron, con el mismo camino de `remove()`, las **290
> asignaciones vivas de todo el pasillo TF de La Piedad Abastos** (69 niveles, 248 productos
> distintos, racks TF01–TF26). Control antes/después: **290 → 0**, y **0** asignaciones fuera de
> TF tocadas en la ventana. Padre Hidalgo tiene 12 niveles TF con **0** asignaciones: no se tocó.
> Las dos operaciones suman **387 bajas suaves** de asignación, todas reversibles y con su rastro.
>
> ⭐⭐ **Y a las 14:17, también pedido por Edgar** (*«borremos todo el TF»*): se dieron de baja las
> **69 ubicaciones del pasillo TF de Abastos** — `estado='baja'`, `active=false`, `motivo_estado`
> escrito con la razón real (no se copió el motivo «el anaquel no existe en el piso», que habría
> sido falso). Control antes/después: **69 vivas → 0 vivas, 69 de baja**, y **0 ubicaciones fuera
> de TF tocadas**. ⛔ Antes se verificó que **nada cuelga de esos niveles**: 0 asignaciones vivas,
> 0 filas de existencia (`stock_lot_locations`), 0 carretas, 0 conteos de inventario y 0 etiquetas
> impresas. Las 312 asignaciones ya borradas conservan su rastro.
>
> ⭐ **Esto es la PRIMERA baja de ubicaciones en la historia del módulo**, y hay que decir cómo se
> hizo: **por SQL, sin el ritual**. El único camino que existe en la suite (`deactivate()`) exige
> abrir una revisión de piso y marcar el rack «no existe» — H9. Se replicó exactamente lo que ese
> camino escribe en la fila, nada más. **No sustituye a `[UB.VN.5]`**: lo confirma.
>
> ⭐⭐ **Cuarta escritura, 14:25 — Edgar rehízo el pasillo TF con su forma real.** Pidió 14 racks
> con su número de niveles (TF01 8 · TF02 6 · TF03 7 · TF04 5 · TF05 9 · TF06 1 · TF08 5 · TF10 1
> · TF12 5 · TF14 1 · TF16 4 · TF18 4 · TF20 1 · TF22 1) = **58 ubicaciones**. Se **reactivaron 45**
> que ya existían (conservan su id, su historial y sus 312 asignaciones borradas) y se **dieron de
> alta 13** que faltaban. Controles: **58 activas, 0 activas fuera de lo pedido, 0 del pedido sin
> activar**; las **24** restantes (TF24, TF26 y los niveles sobrantes) quedan de baja.
>
> ⭐ **El `pick_sequence` se calculó con la fórmula del propio contrato** (`defaultPickSequence`:
> serpentina, impares subiendo y pares bajando), no a ojo. Control: la fórmula reproduce
> **120925** para `TF165`, que es el valor que esa fila ya tenía en prod.
>
> ⭐ **Lo que esto enseña del módulo:** el alta masiva de 58 ubicaciones con una forma irregular
> —racks de 1, de 4, de 9 niveles, y saltos TF06→TF08→TF10— **no se puede hacer desde la pantalla**:
> la captura masiva sólo sabe generar rejillas parejas. Es el mismo hallazgo del anexo del
> planograma, ahora con un caso real: **el pasillo de verdad no es una rejilla**.

### Cuatro cosas que se midieron y **no** son defectos

Se dicen porque ahorran que alguien las vuelva a buscar, y porque un informe donde todo falla no
se puede creer:

- **La consulta del catálogo no está topada y no es cara.** `GET /warehouse/locations` no lleva
  `LIMIT` —devuelve el almacén completo— y, con sus tres subconsultas por fila, **corre en 6.4 ms**
  para las 378 ubicaciones de La Piedad Abastos, todo por índice. ⚠️ Medido como `postgres`, o sea
  **con RLS fuera**; los índices son compuestos por `tenant_id`, así que debería sostenerse con el
  rol de la aplicación, pero eso queda NO MEDIDO. *(El comentario del componente que dice que este
  endpoint «corta en 1000 sin avisar» habla de otro endpoint: está desactualizado.)*
- **Un doble clic no duplica una asignación.** El índice único parcial
  `commercial_bin_assignments_unico_en_ubicacion` sobre `(tenant_id, bin_id, product_id,
  presentacion, papel) WHERE deleted_at IS NULL` lo impide en la base. Queda por ver **cómo se le
  cuenta a la persona** el segundo clic (nivel A).
- **El `total` que devuelve el servidor siempre fue el correcto.** Se verificó al construir
  `[UB.VN.2]`: el CTE cuenta con `FILTER` sobre el universo ya filtrado, así que `rack=BB01`
  devuelve `total: 60` con 50 filas. **H2 es íntegramente de pantalla**: el dato bueno viaja y
  nadie lo mira.
- **El Excel de asignaciones es atómico y lo dice bien.** `bulkApply` corre en una transacción y
  traduce el choque `23505` a *«Mientras revisabas, alguien más asignó algunas de estas
  presentaciones. Vuelve a revisar el archivo»* — con su siguiente paso. 🟡 El costo es que un
  renglón en conflicto tira el lote entero y hay que rehacerlo; con **6 usos en 45 días** no
  justifica tocarlo todavía.

---

## 3. Qué hay hoy, pantalla por pantalla

### 3.1 Ver lo que hay en un nivel

| Pantalla | ¿Despliega los productos del nivel? | Cómo los pide |
|---|---|---|
| **Contenido** (`/almacen/ubicaciones`) | Sí, al abrir la ubicación | productos **del rack**, `limit: 50`, filtrados al nivel **después** |
| **Asignación** (`…/asignacion`) | Sí, en el bloque «Aquí» | **idéntico**: rack, `limit: 50`, filtrado al nivel después |
| **Mapa** (`…/mapa`) | **No: su universo es el RACK, no el nivel** | rack, `limit: 25`, **sin filtrar después** — ⚠️ **no tiene el defecto de H1.** Ya publicaba `total` y un escape («Ver los 97 en Asignación»); lo que le faltaba era **decir el corte con palabras** en vez de insinuarlo con un botón |
| **Captura masiva** | No, y no le toca | — |

El endpoint `GET /warehouse/locations/products` **topa en 100 como máximo absoluto** y las dos
pantallas que sí filtran por nivel piden 50, y **ninguna de las dos lee el `total`** que la respuesta trae.

### 3.2 Borrar

| Lo que Edgar pide borrar | ¿Existe hoy? | Dónde, y con qué condición |
|---|---|---|
| **Un producto** de una ubicación | ✅ **Sí** | `DELETE /warehouse/locations/assignments/:id` — botón «Quitar» en Contenido, Asignación y Captura por rack. No borra: marca `deleted_at` con quién y cuándo |
| **Un rack** | ⚠️ **Sólo con ritual** | `POST …/map-review/:id/racks/:rack/deactivate`: hay que **abrir una revisión de piso**, marcar el rack «No existe» y que ningún producto asignado ahí tenga existencia. **0 revisiones abiertas en la historia → 0 racks dados de baja** |
| **Un nivel suelto** | ❌ **No** | ningún endpoint da de baja un nivel. La columna `estado='baja'` existe en la tabla y **sólo la escribe la revisión de piso**, siempre por rack completo |
| **Un pasillo** | ❌ **No** | no existe el concepto como objeto: un pasillo es una letra dentro del código |
| **Un mueble del croquis** | ❌ **No** | hay `POST`, `PUT` y `PATCH` de piezas, y `DELETE` de una **cara**; no hay `DELETE` de la pieza. Las 22 piezas de prod no se pueden retirar |
| **Un lote de captura** | ✅ Parcial | `POST …/batches/:id/undo`, sólo mientras ninguna de sus ubicaciones tenga mercancía. 8 usos en 45 días |
| *(fuera del módulo)* un bin | ⚠️ Existe y falla | `DELETE /commercial/inventory/bins/:id` borra de verdad, pide **otro permiso** (`COMMERCIAL_INVENTORY_ASIGNAR`) y **se niega si la ubicación tuvo alguna vez un producto asignado**, aunque ya esté quitado. Su propio mensaje manda «dala de baja desde Mantenimiento», que no existe |

---

## 4. Hallazgos

Severidad: 🔴 afirma algo falso, esconde lo que importa, o pierde/duplica trabajo (bloquea pasar a
🚀) · 🟠 se resuelve dentro de la fase · 🟡 mejora con nombre.

### 🔴 H1 · «N productos ya están aquí» sale de una lista cortada ANTES de filtrar al nivel

`almacen-ubicaciones.component.ts:864` y `almacen-ubicaciones-asignacion.component.ts:1254` piden
los productos **del rack** con `limit: 50` y **después** se quedan con los del nivel abierto. En un
rack de 86 productos, los 36 que no entraron en el corte desaparecen del renglón del nivel sin que
nada lo anuncie. Si todos los productos de ese nivel cayeron fuera del corte, el nivel se lee como
**vacío**.

- **Cuánto cuesta:** **15 de 50 racks con producto (30 %)** pasan de 50 en Abastos, y **82 niveles** cuelgan de
  ellos. Es exactamente el defecto `[EA.1.7]` que Edgar encontró en el conteo del inventario, en
  otra pantalla: cortar y después filtrar.
- **Medido con:** nivel B (prod) + C (fuente).
- **Ley:** `auditoria-diseno` Cruce 3b punto 4 y Cruce 1 — *si el encabezado dice N, la lista tiene
  que poder llegar a N*.
- **Criterio de aceptación:** el contenido de un nivel se pide **por nivel**, no por rack; si aun
  así se topa, la pantalla lo dice con palabras («se muestran 50 de 86»). Prueba negativa: un rack
  sembrado con 60 productos en un nivel tiene que mostrar el aviso.

### 🔴 H2 · El conteo y la lista del mismo nivel salen de fuentes distintas

En Contenido, el número que se pinta junto a cada ubicación (`productosDe`) viene de
`GET /warehouse/locations`, que lo calcula en la base y es correcto. La lista de nombres que se
despliega al abrirla viene del listado truncado de H1. **El encabezado dice 28 y la lista puede
pintar 4**, sin que nada explique la diferencia.

- **Cuánto cuesta:** los mismos 82 niveles, con el agravante de que acá la contradicción es
  visible en la misma pantalla y entrena a desconfiar del número bueno.
- **Ley:** Cruce 1 (cifra recorrible) y Cruce 5 (dos vistas del mismo dato, mismo universo).
- **Criterio:** conteo y lista salen de la misma consulta, o el desacuerdo se declara.

### 🔴 H3 · Dar de baja una ubicación sólo se puede dentro de un ritual que nadie ha usado

La única escritura de `estado='baja'` en todo el código vive en
`warehouse-map-review.service.ts:280`. Para llegar ahí hace falta abrir una revisión de piso,
emitir veredicto «No existe» sobre el rack y que ningún producto asignado tenga existencia. En
producción hay **0 revisiones abiertas**, así que por el camino de la suite se han dado de baja
**0** ubicaciones. Las **69** que hoy están de baja en Abastos (todo el pasillo TF) se hicieron
**por SQL, fuera de la pantalla** — que es exactamente la prueba de que el camino no se puede
recorrer.

Mientras tanto hay **114 niveles vacíos (31 %)** y **34 racks sin un solo producto (38 %)** en el
mapa. No todos sobran —muchos son espacio que todavía no se usa—, pero **hoy no hay forma de
distinguir «vacío porque falta llenarlo» de «vacío porque no existe»**, y tampoco de corregir el
segundo caso.

- **Ley:** `ESTANDAR_DE_INTERFACES` §retrabajo — *un proceso que no se puede terminar*; y la regla
  del repo de que un endpoint existente que la pantalla no ofrece es un hueco, no un detalle.
- **Criterio:** desde el catálogo, una persona con `ALMACEN_UBICACIONES_GESTIONAR` puede dar de
  baja **un nivel** y **un rack** sin abrir una revisión, con la misma protección de hoy (no se da
  de baja lo que tiene existencia) y dejando quién, cuándo y por qué.

### 🟠 H4 · El croquis se puede dibujar pero no corregir

Hay `POST`, `PUT` y `PATCH` de piezas y `DELETE` de una cara, pero **no hay `DELETE` de una pieza**.
Las 22 piezas dadas de alta en prod no se pueden retirar: una isla capturada por error queda en el
croquis para siempre. El anexo del planograma nació justamente de que *el dato no podía decir la
verdad*; esto lo repite del otro lado.

- **Criterio:** una pieza sin ubicaciones vivas se retira; con ubicaciones vivas, el error dice
  cuántas son y cómo liberarlas.

### 🟠 H5 · El borrado de bin que sí existe está roto por diseño para este módulo

`DELETE /commercial/inventory/bins/:id` se niega si la ubicación **tuvo alguna vez** una asignación,
incluso ya quitada (`commercial.bin_assignments` conserva las filas). Con **172 asignaciones ya
quitadas** en prod, ese camino está cerrado en los lugares donde más se trabajó. Además pide un
permiso de otra familia y su mensaje de error manda a una pantalla de «Mantenimiento» inexistente.

- **Criterio:** o se arregla el predicado (`deleted_at IS NULL`) y el mensaje, o se declara que ese
  endpoint no es el camino y la baja vive en `warehouse/locations`. **Recomendación: lo segundo** —
  una baja suave conserva el rastro; un `DELETE` duro de una ubicación que tuvo mercancía borra
  historia.

### 🟠 H6 · Al asignar, no se ve que el producto ya está en otro lado

**588 productos están asignados en más de un nivel, y 370 de ellos dentro de la misma zona de
tienda.** Un producto en tienda y en bodega es legítimo; **370 veces repetido dentro de la misma
zona** es, casi siempre, alguien que no sabía que ya tenía lugar. La pantalla de asignación muestra
los lugares del producto **sólo cuando se abre el producto**; en el camino rápido —escanear la
ubicación y disparar claves— no los dice.

- **Ley:** Poka-yoke (`DESIGN.md` §10) — *el error como primer recurso*: hoy el duplicado se crea
  sin fricción y se descubre después.
- **Criterio:** al leer una clave que ya tiene lugar en la misma zona, el renglón lo dice **antes**
  de guardar, con el código del lugar que ya tiene y la opción de mover en vez de duplicar.

### 🟡 H7 · «Quitar» y «Cambiar» no se distinguen del resto

En Asignación los dos botones son `p-button-text p-button-secondary`, del mismo peso que «Volver» y
«Terminar aquí». Von Restorff pide que la destructiva no se confunda con la navegación; la
confirmación en dos pasos que ya existe («¿Quitar TA01?» → «Sí, quitar») mitiga pero no resuelve que
el primer clic sea indistinguible.

- **Señal de que importa:** `assignments/:id` acumula **7 respuestas 4xx** sobre 225 llamadas, y
  `POST assignments` **9 sobre 4,522**. El conteo mezcla cambiar y quitar; no alcanza para concluir
  —se declara **NO MEDIDO** cuál de los dos falla—, pero es el renglón a separar antes de tocar.

### 🔴 H8 · La llave que manda sobre borrar una ubicación no la tiene nadie de almacén

`DELETE /commercial/inventory/bins/:id` —el único borrado duro de una ubicación en toda la suite—
pide `COMMERCIAL_INVENTORY_ASIGNAR`. Medido en prod: esa clave la tienen **8 roles y 8 personas**, y
son **crédito y cobranza (2), jefe de marketing (2), compras, tesorería, prevención y supervisor**.
**Ni un surtidor, ni un encargado de tienda, ni un encargado de bodega.**

Las 25 personas que sí gestionan ubicaciones tienen la otra clave (`ALMACEN_UBICACIONES_GESTIONAR`).
O sea que el acto está repartido al revés de quien lo necesita, y por eso nunca se ejerció.

- **Ley:** regla 20 del proyecto — *un módulo no está entregado hasta que su permiso está repartido*;
  y la regla de que el alcance de un permiso se mide por tres vías, no por el nombre del rol.
- **Criterio:** la baja de una ubicación vive bajo `ALMACEN_UBICACIONES_GESTIONAR` (D2), y la clave
  ajena deja de ser el camino (D4).

### 🟠 H9 · Hay un catálogo de pasillos muerto, sin pantalla pero con CRUD vivo

⚠️ **Corrijo lo que creí al empezar a medir esto:** la pestaña «Pasillos» **ya no existe** — Edgar la
quitó en su auditoría visual del **2026-12-02**, justamente porque leía el catálogo muerto. El dato
lo confirma: el endpoint tuvo **48 llamadas en 45 días y la última fue el 2026-11-30**; desde que se
quitó la pestaña, cero.

Lo que **sigue vivo** es todo lo de abajo: la ruta `/almacen/inventory/aisles`, el componente, y el
controlador `/commercial/inventory/aisles` completo, con `GET`, `POST`, `PATCH`, **`DELETE`** y
`POST assign`. Sobre qué opera:

| | |
|---|---:|
| Filas en `commercial.warehouse_aisles` | **4**, en **1** almacén |
| Racks reales, en `commercial.warehouse_bins` | **89** en Abastos (241 en los 3 almacenes) |
| Filas de `commercial.stock` con `aisle_id` puesto — lo que escribe el «mapeo SKU → pasillo» | **0 de 59,270** |

Es decir: existe hoy un **«borrar pasillo»** en la suite —justo lo que Edgar pide— y borra una fila
de un catálogo que nada lee, mientras el pasillo de verdad es una letra dentro del código de la
ubicación y no se puede tocar. Dejarlo montado es dejar una trampa con nombre correcto.

- **Ley:** Cruce 3 y Cruce 5 — dos superficies que dicen gobernar lo mismo y una no gobierna nada.
- **Criterio:** se retira la ruta, el componente, el controlador y el servicio, o se declara por
  escrito por qué se conservan y hasta cuándo (D7). La columna `commercial.stock.aisle_id` se
  resuelve aparte: está vacía, así que retirarla no pierde nada, pero **borrar una columna en prod
  exige confirmación** (D8).

### 🟠 H10 · Las suites de integración de este módulo se traban entre ellas

Hallado al construir `[UB.VN.2]` y `[UB.VN.5]`, y **es anterior a este trabajo**: corriendo en
paralelo —el modo por omisión de vitest— `warehouse-label-prints.it.spec.ts` muere con
`deadlock detected` insertando en `commercial.warehouses`. Se reprodujo **3 de 3 veces excluyendo
los archivos nuevos**, así que no lo causa este cambio: son varias `*.it.spec.ts` con transacciones
largas sobre las mismas tablas de la misma base. **En serie pasan las 12 suites y sus 163 pruebas.**

⚠️ Cada suite de integración nueva es un participante más en esa rifa. Esto no es de UB —toca a
quien decida cómo corren esas suites en el CI— pero se escribe acá para que no se vuelva a
descubrir desde cero: un rojo intermitente que nadie entiende enseña a ignorar el rojo.

---

## 5. Ficha de carga, comprensión, accesibilidad y retrabajo

Se entrega siempre, haya o no hallazgos con pesos.

**Carga visual** — NO MEDIDA en pantalla viva. De la fuente: Asignación declara **seis** niveles de
tamaño de letra (`--fs-h2`, `h3`, `lg`, `body`, `sm`, `xs`) y Contenido **cuatro** — las dos pasan
el piso de tres de `§Q.5`. El panel «Aquí» abre desplegado (`<details open>`), así que su contenido
cuenta como visible. **El mismo dato repetido:** el conteo de productos de una ubicación aparece
hasta tres veces en Contenido (la píldora de la fila, el filtro «Con producto (N)» y el encabezado
del detalle); conviene que digan lo mismo (H2) antes que reducirlos.

**Comprensión** — La prueba de la frase:

- Contenido: *«¿qué hay en cada ubicación de este almacén?»* — una pregunta, pasa.
- Asignación: *«¿dónde va este producto?»* **y** *«¿qué hay en esta ubicación?»* — **necesita “y”**:
  son dos modos (producto / «Aquí») conviviendo. No es defecto por sí mismo —el oficio es ese, ir
  y venir— pero explica por qué «ya están aquí» se lee como si fuera del rack: **el rótulo “Aquí”
  no dice de qué universo habla**. Que lo diga es parte de H1.

**Accesibilidad** — El contraste **pasa**, y vale decirlo con número porque es lo que más se asume
mal: todos los tokens usados como color de texto en estas pantallas superan AA en claro y en
oscuro — `--bad-fg` **4.83** (claro) y **6.40** (oscuro), `--text-muted` **6.91**, `--text-faint`
**5.28 / 5.25**. Ninguna usa los `--warn-fg` / `--ok-fg` crudos que fallan: usan las variantes
`-soft-fg`, que es lo correcto. Las regiones vivas son 4 en Asignación y 2 en Contenido, cantidad
razonable. **NO MEDIDO:** `forced-colors`, zoom, reflujo a 320 px, lector de pantalla, objetivos
táctiles de 44 px reales y el recorrido completo con teclado.

**Retrabajo** — El que se puede contar sin navegador: **370 duplicados dentro de la misma zona**
(H6) es trabajo hecho dos veces, y cada uno habrá que deshacerlo. **NO MEDIDO:** si el doble clic
en «Asignar» crea dos filas, si salir del modo «Aquí» pierde lo tecleado, y cómo se reporta un
Excel de asignaciones que falla en 1 de N. Los tres se verifican en pantalla viva.

---

## 6. Los entregables

Por capas, como manda el método: el dato primero, la pantalla al final. Los dos primeros ítems son
los que hacen verdadero lo que la pantalla ya promete; sin ellos, ampliar el despliegue agranda la
mentira.

### C0 · El dato

- **`[UB.VN.1]`** — **Contar lo que hay en un nivel, por nivel.** `GET /warehouse/locations` ya trae
  `productos_asignados` por código: se verifica que cuente lo mismo que una consulta directa a
  `commercial.bin_assignments` para los 558 niveles con producto, y se declara la diferencia si la
  hay. *Criterio:* el conteo del catálogo y el de la base coinciden en los 558, o se publica en
  cuántos no y por qué.

### C2 · La API

- **`[UB.VN.2]`** — **El contenido de un nivel se pide por nivel.** `GET /warehouse/locations/products`
  acepta `?bin=<código completo>` además de `?rack=`, filtra **en el servidor** y devuelve `total`.
  *Criterio:* para `BA051` con 28 productos devuelve 28 y `total: 28`; prueba negativa con un rack
  de 86 donde el filtro por rack trunca y el filtro por nivel no.
- **`[UB.VN.3]`** — **Dar de baja un nivel.** `PATCH /warehouse/locations/:id/estado` con
  `{estado:'baja'|'bloqueada'|'activa', motivo}`, permiso `ALMACEN_UBICACIONES_GESTIONAR`. Se niega
  si hay existencia acomodada; quita las asignaciones sin existencia igual que hoy hace la revisión
  de piso, y deja quién, cuándo y por qué. *Criterio:* ejercido contra base real con el payload de
  la pantalla, incluida la prueba negativa (ubicación con existencia → se niega con el nombre de
  los productos).
- **`[UB.VN.4]`** — **Dar de baja un rack y un pasillo.** El mismo acto sobre el conjunto, con la
  cuenta por delante: *«vas a dar de baja 5 niveles y a quitar 12 productos»*, y confirmación
  explícita. Reusa el servicio de `[UB.VN.3]`, no lo duplica (ADR-056). *Criterio:* un pasillo con
  un solo nivel con existencia **no se da de baja a medias**: o entra todo o no entra nada.
- **`[UB.VN.5]`** — **Retirar una pieza del croquis.** `DELETE /warehouse/locations/fixtures/:id`,
  permitido cuando la pieza no tiene ubicaciones vivas; si las tiene, el error dice cuántas.
- **`[UB.VN.6]`** — **Arreglar o retirar el borrado de bin ajeno (H5).** Según D4.

### C3 · La pantalla

- **`[UB.VN.7]`** — **El nivel se despliega con todo lo suyo.** Al dar clic en un nivel, la lista de
  sus productos sale de `[UB.VN.2]`, dice de cuántos es (*«los 28 de BA051»*, no «28 productos ya
  están aquí») y, si se topa, lo dice con palabras. Vale para Contenido, Asignación («Aquí») y el
  Mapa: **una sola implementación**, no tres. ⚠️ Corregido el 2026-12-07 al construirlo: en el Mapa lo que se comparte es **el aviso de tope**, no el rótulo por nivel — su universo es el rack y cambiárselo sería inventar un modo nuevo, fuera de alcance.
- **`[UB.VN.8]`** — **Control visual del que asigna.** En el renglón de cada producto de la lista:
  dónde más está ese producto en esta zona, para no duplicarlo (H6); y en el encabezado del nivel,
  cuántos lleva y de qué tipo es el nivel. *Criterio:* al leer una clave que ya tiene lugar en la
  misma zona, el aviso aparece **antes** de guardar, y ofrece mover.
- **`[UB.VN.9]`** — **Las bajas, desde donde se ve el error.** «Dar de baja» en el nivel abierto, en
  el rack del mapa y en la pieza del croquis, con la cuenta por delante, confirmación en dos pasos y
  **Deshacer** en el aviso, como ya hace «Quitar». La destructiva se distingue de la navegación
  (H7). *Criterio:* `npm run check:pantalla -- almacen` sin fallas nuevas, y la pantalla recorrida
  con datos de La Piedad Abastos (2,132 asignaciones) **antes** de declararla.

### Limpieza

- **`[UB.VN.10]`** — **Retirar la superficie muerta de pasillos** (H9, según D7): ruta
  `/almacen/inventory/aisles`, `ComercialInventoryAislesComponent`, los 7 métodos de
  `comercial.service.ts`, el controlador `/commercial/inventory/aisles` y
  `warehouse-aisles.service.ts`. *Criterio:* `grep` de `warehouse_aisles` y de `inventory/aisles`
  deja de dar resultados fuera de migraciones; ninguna pantalla viva pierde una función que hoy
  cumpla. ⛔ `bin-location.service.ts:188` todavía lo referencia: hay que recorrerlo, no borrar a
  ciegas. **La tabla NO se borra** — eso es otra decisión y otro riesgo.
- **`[UB.VN.11]`** — **Declarar o retirar `commercial.stock.aisle_id`** (H9, según D8): **0 de
  59,270 filas** la tienen puesta. Si se conserva, queda documentada como muerta en
  `ARQUITECTURA_DATOS.md`; si se retira, va en su propia migración, con confirmación de Edgar.

---

## 7. Lo que espera al PM

| # | Decisión | Recomendación |
|---|---|---|
| **D1** | ¿Baja **suave** (`estado='baja'`, se conserva el rastro) o borrado duro? | **Suave.** Una ubicación que tuvo mercancía es historia del inventario; borrarla rompe lo que la revisión de piso y el conteo leen hacia atrás |
| **D2** | ¿Quién puede dar de baja? Hoy `GESTIONAR` son **25 personas**, 12 de ellas surtidores | **Restringirlo.** Dar de baja un pasillo entero no es acomodar. Propuesta: la baja de **un nivel** con `GESTIONAR`; la de **rack o pasillo**, sólo encargado y supervisor. ⛔ Si se crea una clave nueva, hay que repartirla en prod antes de dar el módulo por entregado (regla 20) |
| **D3** | ¿Se puede dar de baja algo con existencia acomodada? | **No**, igual que hoy: primero se mueve la mercancía. El error nombra los productos |
| **D4** | H5: ¿arreglar `DELETE /commercial/inventory/bins/:id` o retirarlo de este flujo? | **Retirarlo** de este flujo y dejar la baja en `warehouse/locations`. Arreglarlo deja dos caminos con dos permisos para el mismo acto |
| **D5** | **Dueño y fecha de cierre.** Sin los dos, el bloque cae a ⏸️ solo (método §3.0b) | — |
| **D6** | ¿Entra ahora o después de la simulación de mini inventario? | **H1 y H2 entran antes**: la gente va a mirar niveles en el piso y hoy pueden leerse vacíos siendo falso |
| **D7** | H9: ¿se retira la superficie muerta de pasillos (ruta, componente, controlador, servicio) o se conserva? | **Retirarla.** Ya le quitaste la pestaña el 2-dic; lo que queda es un `DELETE` de pasillo que funciona y no gobierna nada. Conservarla es conservar una trampa con el nombre correcto |
| **D8** | H9: ¿se retira la columna `commercial.stock.aisle_id`, vacía en 59,270 filas? | **Sí, pero con tu confirmación explícita**: borrar una columna en prod no se hace sin firma. Si preferís, se deja y se documenta como muerta |

---

## 8. Lo que esta auditoría NO midió

Se declara, no se dibuja como verde (ADR-056):

- **La pantalla viva.** Alto, pliegue, jerarquía percibida, recorrido con teclado, `forced-colors`,
  objetivos táctiles de 44 px y lector de pantalla: **nada de eso se afirma acá**. Nivel A pendiente.
- **Qué falla en los 4xx.** Las 7 respuestas de `assignments/:id` mezclan `PATCH` y `DELETE`, y los
  códigos no están separados: no se sabe si es validación (retrabajo) o permiso.
- **El doble envío, el estado sucio y el lote parcial** de estas pantallas.
- **Si los 114 niveles vacíos de Abastos sobran.** Se midió que están vacíos, no que no existan en el piso.
  Esa pregunta la contesta la revisión de mapa — que es justamente lo que nadie ha abierto.
