# ICR · Anexo — El conteo trimestral: cómo funciona hoy, cómo debe funcionar, y el piloto de Yurécuaro

> **Qué es esto.** El acta de la conversación con Edgar del **2026-11-27**, en la que la fase ICR
> pasó de «inventario por recorrido» en abstracto a **un trimestral concreto, en una sucursal, con
> fecha**. Recoge lo que se midió, lo que se decidió, el protocolo acordado y lo que queda abierto.
>
> **Para quién.** Para la próxima sesión y para el dev que siga; §4 y §5 son además lo que la gente
> de Yurécuaro tiene que tener en la mano el día del conteo.
>
> **Lo medido** sale de pg-prod en **sólo lectura** (`system_identifier` 7688376744939610156) y del
> fuente, el 2026-11-27. Lo que no se pudo medir **se declara**.

---

## 1. El cambio de alcance, y lo que firmó Edgar

**Sólo trimestral.** Queda fuera el conteo cíclico entero: el programador de rotación, los ritmos,
el ABC como disparador y el modo «sin congelar» con ajuste relativo. Queda **una sola cosa**: cuatro
veces al año, en una sucursal, se cuenta todo contra Kepler y el resultado vuelve a Kepler.

| # | Lo que decidió Edgar el 2026-11-27 | Consecuencia |
|---|---|---|
| 1 | **Sólo el trimestral** | Se poda medio módulo; lo que queda se puede hacer bien |
| 2 | **Los anaqueles estarán rotulados** | El barrido por recorrido es posible. ⚠️ Hoy **no** lo están |
| 3 | ⭐ **Firma el ajuste a Kepler** | El lazo se cierra en el ERP, no en una copia. Ver §3.1 |
| 4 | **Se cierra la sucursal para contar** | Corte limpio: el folio va congelado y el ajuste es absoluto |
| 5 | **Escalonadas, empezando por Yurécuaro** | La más chica es el canario |
| 6 | **Cuentan oficinas y la propia sucursal** | La segregación de funciones es cumplible: hay quien no contó |
| 7 | ⛔ **El conteo se hace desde la Suite** | Reafirmado después de que Claude advirtiera el riesgo de la fecha |
| 8 | **Hay que mostrar qué rack se está contando** | §4 |
| 9 | **Protocolo ordenado, sin conteos duplicados** | §4 |
| 10 | **Prevenirnos de cada error que pueda pasar** | §5 |
| 11 | ⭐ **Producto ya contado en otro rack: se AVISA y se suma; no se niega** | §4.3 |
| 12 | ⭐⭐ **«No negarlo, sólo advertirlo»** — regla general | §4.4 |

**El próximo trimestral es el martes 1-dic-2026.** Desde que se decidió hay **un solo día hábil**
(lunes 30-nov).

---

## 2. Cómo funciona HOY el conteo, de punta a punta

Nadie lo tenía escrito completo. Es la base para discutir qué cambia.

### 2.1 La vida de un folio

**Abrir.** Se elige sucursal, tipo (total o cíclico), **si se congelan los movimientos**, **si se
exige doble conteo ciego** y un **umbral de tolerancia** en por ciento. Al abrir, el sistema crea un
renglón por producto con lo que el ERP dice que hay. **Esa cifra queda congelada en el renglón** y
no se vuelve a leer en todo el folio.

**Repartir.** Se asigna gente al folio como contador o supervisor, y opcionalmente **por pasillo**:
si todas las filas de asignación de una persona traen pasillo, queda acotada y el servidor le
rechaza lo que no es suyo. Si alguna no trae, cuenta todo.

**Contar.** Ciego de verdad: el servidor **nunca** devuelve el teórico, ni al registrar. Se escanea,
se captura cantidad, y se guarda en el turno que toca (1.º, 2.º o 3.er conteo). Desde `[IC.F24]`
además **se declara la unidad** y se guarda normalizada a la del teórico, con el testigo de la
conversión. ⭐ Si se escanea algo que **no está en el folio**, se da de alta solo con teórico 0: es
el sobrante.

**Calcular diferencias.** Sin doble conteo, el valor final es el primer conteo. Con doble conteo:
los dos iguales → ése es el valor; difieren → **tercer conteo**, que desempata coincidiendo con uno;
el tercero tampoco coincide → **discrepancia** al supervisor. Y encima el umbral: **aunque los dos
coincidan**, si la diferencia contra el teórico se pasa del por ciento, no se auto-resuelve.

**Resolver.** El supervisor fija la cantidad final y **le pone motivo**. Con umbral activo, una
diferencia material **sin motivo bloquea el cierre**.

**Reconciliar.** Es lo mejor construido del módulo. Para autorizar tienen que pasar todas:

- **ni un SKU sin contar** — *un no-contado NO se trata como cero*;
- ninguna discrepancia abierta, ningún renglón sin valor final, ninguna diferencia material sin motivo;
- si el folio dice «congelar» y **hubo movimientos** de esos productos desde que se abrió, **se niega**
  (el ajuste absoluto borraría esas ventas);
- **quien contó o resolvió no puede autorizar** — segregación de funciones, en código.

Y aplica el ajuste congelando el costo del momento para valuar la merma. Un producto **sin costo
conocido queda en nulo, no en cero**.

### 2.2 Dónde termina — y la aclaración

El ajuste se escribe en **`commercial.stock`** (o en `inventory.warehouse_stock`), tablas de la
Suite. **Kepler no se entera solo.**

⚠️ **Aclaración, porque en la conversación se dijo mal:** *sí existe* el camino de vuelta al ERP y
está construido — `GET /counts/:id/kepler-export` arma el archivo del ajuste en formato Kepler,
`POST .../ack` registra el **acuse** de que alguien ya lo capturó allá (con folio y persona) y
`GET .../status` dice si está emitido, capturado o sin emitir. **No escribe en el ERP**; el lazo lo
cierra una persona. Lo que es cierto es que **nunca se usó**: `inventory_kepler_exports` está vacía.

⛔ Y queda en pie la incoherencia de fondo: en modo `erp` el folio **compara contra el ODS** (Kepler)
y **corrige `commercial.stock`**. Compara contra un libro y corrige otro.

⭐⭐ **Peor: ese otro libro está muerto, y por decisión.** Medido el 2026-11-27: las 8 sucursales
tienen su última escritura en `commercial.stock` el **2026-11-25 a las 16:05:04.041** — **el mismo
milisegundo para todas**, o sea una última corrida. El motivo está en el código:
*«RETIRADO 2026-11-25 `[CANON.7.5]` (Edgar: "hay que matar ese importer")»*, y el commit se llama
**«la existencia es el ODS y punto»**. El CEDIS quedó parado desde el 16-oct y un almacén de Morelia
desde el 10-sep.

Así que la reconciliación **escribe su ajuste en una tabla que nadie va a volver a alimentar**. Las
484 diferencias contra el ODS en Yurécuaro no son un importer que falla: son **dos días de ventas
que esa tabla ya no ve**. ⚠️ Para el martes no bloquea nada —lo que cierra el ciclo es el archivo de
exportación con su acuse— pero quien compare la existencia de la Suite contra Kepler después del
conteo **no va a cuadrar, y no por el conteo**. Retirar las copias es trabajo posterior al piloto y
está encargado aparte.

---

## 2.3 ⭐⭐ Cómo registra Kepler un inventario físico — y cuándo fue el último

> Esto **no estaba documentado en ningún lado** y cambia el final del proceso. Lo contesta el
> catálogo de tipos de documento del propio ERP (`kepler_ods.kdmm`), no una suposición.

Kepler tiene una familia completa para esto, y las sucursales **la usan**:

| Documento | Cómo lo llama Kepler |
|---|---|
| **`N-A-45`** | **Captura inventario físico** |
| **`N-A-30`** | **Entrada Inventario físico** (los sobrantes) |
| **`N-D-30`** | **Salida inventario físico** (los faltantes) |
| `N-A-20` · `N-D-5` | «Entradas por ajuste» · «Salida por ajuste» — el ajuste chico del día a día, que se usa **todos los días** en todas las sucursales |

### El último inventario físico fue en septiembre, y fue escalonado

Medido sobre `kdm1`: **una sucursal por día**, exactamente el modelo que Edgar describió.

| Fecha | Sucursal |
|---|---|
| 10-sep | 05 Zamora Centro |
| 11-sep | 01 Padre Hidalgo |
| **17-sep** | **04 Yurécuaro** |
| 18-sep | 08 Morelia Abastos |
| 22-sep | 03 8 Esquinas |
| 23-sep | 02 La Piedad |
| 30-sep | 00 CEDIS |

### Y así se ve uno hecho: Yurécuaro, 17-sep-2026

| Documento | Folio | Renglones | Importe |
|---|---|---:|---:|
| `N-A-45` Captura inventario físico | 1/0000003 | **1,567** | $679,888.72 |
| `N-A-30` Entrada (sobrantes) | 1/0000004 | **264** | $116,053.19 |
| `N-D-30` Salida (faltantes) | 1/0000003 | **346** | $64,540.70 |

⭐ **Eso es la vara del martes**: la última vez se capturaron **1,567 artículos** y se ajustaron
**610** —264 sobrantes contra 346 faltantes—, con un neto de **+$51,512** a favor. Hoy Yurécuaro
tiene **2,024** artículos con existencia, así que la captura de septiembre cubrió el 77 % de lo que
hoy habría que contar; lo que falte explicar de esa diferencia **no se asume**, se pregunta.

### Lo que esto corrige del exportador

⛔ `keplerAdjustmentExport` rotula cada línea con `kepler_doc: 'InvIn' | 'InvOut'` y declara
`doc_type_hint: 'PhysInv (Physical inventory) / InvIn+InvOut'`. **Esos nombres no existen en
Kepler**: son inglés inventado. Los reales son `N-A-45`, `N-A-30` y `N-D-30`.

⛔ Además `kepler_branch` sale de un `^KEPLER-(\w+)$` sobre el código del almacén. El de Yurécuaro
es `04`, así que **saldría `null`**: el archivo no diría a qué sucursal de Kepler va.

⛔ Y lo que devuelve es **JSON**, no algo que alguien pueda capturar. Nadie captura JSON.

---

## 3. Lo medido el 2026-11-27

### 3.1 El módulo nunca se usó

| Folio | Tipo | Sucursal | Artículos | Con 1.er conteo | Con 2.º | Personas |
|---|---|---|---:|---:|---:|---:|
| INV-2026-00004 | full | La Piedad | 3,664 | **1** | 0 | 1 |
| INV-2026-00005 | full | La Piedad | 3,664 | **0** | 0 | 0 |
| INV-2026-00006 | full | La Piedad | 3,666 | **3** | 0 | 1 |
| INV-2026-00007 | full | Padre Hidalgo | 2,093 | **0** | 0 | 0 |
| INV-2026-00008 | full | La Piedad | 3,664 | **0** | 0 | 0 |
| INV-2026-00009 | full | Padre Hidalgo | 2,094 | **3** | 0 | 2 |
| INV-2026-00010 | full | Padre Hidalgo | 3,364 | **2** | 0 | 1 |

⭐ **Los siete son totales, y el máximo que alguien contó fue tres artículos de tres mil seiscientos.
Nunca hubo un segundo conteo. Nunca participaron más de dos personas.** Seis se abrieron en tres días
de junio y se cancelaron todos.

**No estamos arreglando un proceso que batalla: estamos diseñando uno que nunca corrió.** Nada de lo
construido está validado por el uso — ni el conteo ciego, ni el doble conteo, ni el reparto.

### 3.2 Yurécuaro, el piloto

⭐ **Actualizado el 2026-11-28, 11:00.** Esa mañana Claudia Martínez (supervisor) dio de alta el
catálogo entero de la sucursal: **286 ubicaciones en 47 racks**, entre las 09:27 y las 10:35, en
cinco lotes de captura. Lo que sigue son las dos mediciones, para que se vea qué cambió en un día.

| | 11-27 | 11-28 |
|---|---:|---:|
| Artículos con existencia en el ODS | 2,024 | **2,016** |
| Filas en el ODS (con y sin existencia) | 3,144 | 3,144 |
| **Ubicaciones dadas de alta** | 0 | **286** |
| **Racks** | 0 | **47** |
| Pasillos | 0 | **5** (A, B, C, D, E) |
| Asignaciones producto↔ubicación, vivas | 0 | **184** |
| Productos con ubicación, **de los 2,016** | 0 | **178 — el 8.8 %** |
| Artículos con código de barras | 1,828 (90 %) | *(no re-medido)* |

La existencia baja de 2,024 a 2,016 porque es existencia viva: la sucursal vendió. No es una
corrección, es el dato de otro día.

#### Lo que el catálogo nuevo SÍ resuelve

**El reparto de racks ya se puede usar.** Los 47 racks traen `pick_sequence` completo (ni uno nulo),
así que la cola puede entregar «el siguiente rack» en orden de recorrido desde hoy:

| Pasillo | Racks | Ubicaciones | Tipo |
|---|---:|---:|---|
| A | 15 | 90 | piso |
| B | 15 | 90 | piso |
| C | 9 | 54 | piso |
| D | 4 | 24 | 3 cabeceras + 1 piso |
| E | 4 | 28 | 4 cabeceras |

Eso cierra el bloqueo que §6 daba por abierto el 27-nov («Yurécuaro no tiene ni un pasillo»).

#### Lo que NO resuelve, y hay que decidir antes del martes

- ⛔ **Las 286 ubicaciones son zona `T` — piso de venta. Cero de bodega.** Es **F29 otra vez**,
  idéntico a Padre Hidalgo. Si Yurécuaro guarda mercancía en un espacio aparte, ese espacio no
  tiene un solo rack y **nadie lo puede contar por recorrido**. Hay que preguntarlo, no suponerlo.
- ⚠️ **46 de 286 (16 %) son `tienda_cabecera`**, y los pasillos D y E son **casi puras cabeceras**
  (D: 18 de 24 · E: 28 de 28). Es el patrón del [anexo de planograma de PH](FASE_UB_ANEXO_PLANOGRAMA.md),
  donde 60 de 315 cabeceras estaban dadas de alta como pasillos. Acá al menos vienen **tipadas**
  como cabecera, lo que es mejor; falta confirmar con quien capturó que D y E son de verdad dos
  bloques de cabeceras y no dos pasillos mal armados.
- ⚠️ **Las 184 asignaciones están todas en el pasillo A, racks 1 a 4** (60 · 48 · 38 · 38). Los
  racks A5–A15 y los pasillos B, C, D y E tienen **cero**. El ritmo medido es de ~6 por minuto, o
  sea unas **5.6 horas** para los 2,016. Ver §3.2b: la recomendación es **no hacerlas**.

#### 3.2b ⭐⭐ La asignación previa no es la ruta crítica — y conviene parar

Para contar por recorrido hacen falta **dos cosas distintas**, y sólo una es requisito:

1. **El catálogo de racks**, para repartir el trabajo y que nadie contara lo mismo dos veces.
   ✅ **Está completo.**
2. **La asignación producto↔rack**, que dice qué se espera en cada rack. ⬜ Al 8.8 %.

La segunda **no hace falta para contar**, y hay tres razones para no terminarla antes del martes:

- ⭐ **El conteo la produce.** Si el contador escanea un producto parado frente a `TA051`, el
  sistema aprende que ese producto vive ahí. Capturar los 2,016 a mano y después contarlos es
  **hacer el mismo trabajo dos veces**, y la segunda vez con mejor dato (el físico, no el supuesto).
- ⛔ **Puede romper el conteo a ciegas.** El folio se abre con `blind_double_count`; si la pantalla
  del rack muestra lo que «debería» haber ahí, deja de ser ciego y el segundo conteo pierde su
  valor como control. Lo que se gana en comodidad se paga en veracidad.
- El **aviso de «este producto ya se contó en otro rack»** (§4.3) no depende de la asignación: se
  dispara contra lo contado **en este folio**, que es un hecho de hoy y no un supuesto de ayer.

**Lo que sí hay que terminar antes del martes** está en §6b, y es otra cosa: que los 47 racks
estén **rotulados físicamente** con su código (`TA011`…), porque si el contador no puede leer en
qué rack está parado, ninguna de las protecciones de §4 funciona.

#### 3.2c ⛔⛔ E10 — La cola de racks NO ve el catálogo que se cargó: son dos tablas distintas

**Medido el 2026-11-28 al intentar simular el conteo.** La simulación no llegó a correr: se detuvo
en el primer paso, porque la cola arranca vacía.

| Pieza | Tabla que usa | Filas de Yurécuaro |
|---|---|---:|
| El catálogo que cargó Claudia, desde `/almacen/ubicaciones` (fase UB) | `commercial.warehouse_bins` | **286** (47 racks) |
| La **cola de racks** del conteo, que siembra `inventory_count_rack_state` | `commercial.warehouse_aisles` | **0** |

`commercial.warehouse_aisles` tiene **4 filas en toda la base**, las cuatro de Padre Hidalgo, del
**19 de junio de 2026**, con `grid_row = 0, grid_col = 0` — ni siquiera tienen posición. Es el
catálogo muerto que **F30** ya nombraba, y la cola nueva (`[ICR.M8]`) se construyó encima de él.

⛔ **Consecuencia, si el martes se corre así:** la cola siembra **cero racks** y un solo montón «sin
rack». Todo el protocolo de §4 —tomar un rack, verlo en el tablero, pedir el siguiente, cerrarlo—
queda sin efecto: una sola bolsa para todas las personas, que es exactamente el conteo duplicado
que el protocolo existe para impedir.

Y hay un segundo defecto encima: la cola **ordena por `warehouse_aisles.walk_sequence`**, una
columna que **no existe en prod**. La migración que la agrega (`20261127181143`) está **sin
aplicar**, así que hoy ese `ORDER BY` fallaría.

#### La causa: dos pantallas para el mismo catálogo

| Pantalla | Ruta | Escribe en | Filas vivas |
|---|---|---|---:|
| **Ubicaciones** (fase UB, ADR-090) | `/almacen/ubicaciones` | `warehouse_bins` | **762** |
| **Pasillos** («layout 2D del almacén») | `/comercial/inventory/aisles` | `warehouse_aisles` | **4** |

Claudia usó la primera, que es la viva y la que tiene código, nivel, tipo y orden de recorrido. El
conteo lee la segunda. **Nadie se equivocó**: las dos pantallas existen, las dos dicen que sirven
para mapear el almacén, y ninguna avisa que la otra es la que el conteo mira.

#### El arreglo propuesto, y por qué es acotado

⭐ **Que la cola lea el catálogo vivo**, con la identidad del rack derivada de lo que ya existe:

- el **rack** es el grupo `(zona, pasillo, rack)` de `warehouse_bins`;
- su **identidad** es el `id` del bin de nivel más bajo de ese rack — determinista, estable, ya está
  en la base, no se inventa nada ni se copia (`derive-no-copy`);
- su **orden de recorrido** es `min(pick_sequence)` del rack, que ya está calculado.

En el servicio son **cuatro lugares** (la siembra, dos `LEFT JOIN` y el `ORDER BY`), no las 73
menciones de `aisle_id`: la columna sigue llamándose igual, cambia a qué apunta. Y la migración
`20261127181143` **no está aplicada**, así que su llave foránea se corrige antes de aplicarla —
sin tocar ninguna migración ya aplicada.

⛔ **No está probado.** El cambio toca el camino que ESCRIBE, y la regla 13 pide ejercerlo contra
Postgres real con el payload de la pantalla antes de darlo por bueno.

---

#### 3.2d ⚠️ Pares y nones: el orden de recorrido no corresponde al local

Edgar, 2026-11-28: *«están asignados por pares y nones y los pegamos seguidos»*.

El sistema genera el orden con [`[UB.RF.18]`](../../../libs/contracts/src/http/warehouse-locations.contract.ts),
que asume **dos frentes enfrentados a los lados de un corredor**: baja por los nones y vuelve por
los pares. Medido en Yurécuaro, el pasillo A sale así:

```
el sistema dice:   1 · 3 · 5 · 7 · 9 · 11 · 13 · 15 · 14 · 12 · 10 · 8 · 6 · 4 · 2
el local es:       1 · 2 · 3 · 4 · 5 · 6  · 7  · 8  · 9  · 10 · 11 · 12 · 13 · 14 · 15
```

| Pasillo | Racks | Camina el sistema | Camina el seguido | De más |
|---|---:|---:|---:|---:|
| A · B | 15 c/u | 27 c/u | 14 c/u | **+13 c/u** |
| C | 9 | 15 | 8 | +7 |
| D · E | 4 c/u | 5 c/u | 3 c/u | +2 c/u |
| **Total** | **47** | **79** | **42** | **+37** |

*(unidad: posiciones de anaquel; el instrumento se controló contra un pasillo de 4 racks de
respuesta conocida)*

⭐ **El dato que importa: de 42 entregas de «el siguiente rack», 37 mandan a un anaquel NO contiguo
— el 88 %.** El recorrido completo camina **1.88 veces** lo necesario.

**No corrompe el conteo** —cada rack se cuenta igual de bien—, pero vacía de sentido el orden de
recorrido, que es justo lo que la cola usa para repartir.

**El arreglo es barato y no toca los códigos:** `pick_sequence` es un número por ubicación,
editable. Recalcularlo en orden seguido son 286 filas. ⛔ Lo que hay que resolver **antes del
lunes** es el origen: la captura asume el modelo de dos frentes, así que lo que se cargue el lunes
—los pasillos que faltan y las otras sucursales— **vuelve a nacer con el mismo orden**. La captura
tiene que preguntar cómo es el pasillo: *dos frentes enfrentados* o *una sola fila seguida*.

#### 3.2e ⭐⭐ La simulación de las DOS pantallas (2026-11-28) — nivel A, pantalla viva

Pedido de Edgar: *«podemos simular dos pantallas a la vez, la del supervisor y la del contador»*.

**Cómo se montó.** Frontend local (`nx serve view`) contra la API de **producción**, con el proxy
que corta toda escritura salvo el módulo de inventario físico (excepción autorizada por Edgar el
2026-11-27). Dos **contextos de navegador aislados** —sesiones independientes de verdad, no dos
pestañas compartiendo `localStorage`—: una en `/almacen/inventory/sessions` (supervisor) y otra en
`/almacen/inventory/count` (contador). Folio **`INV-2026-00011`**, cíclico de 6 artículos, Padre
Hidalgo, abierto como prueba el 27-nov.

⛔ Se corrió sobre **Padre Hidalgo y no sobre Yurécuaro**, porque Yurécuaro no tiene folio y porque
—§3.2c— su selector de rack vendría vacío. Lo que se prueba acá es **el mecanismo**, no la
sucursal.

##### Lo que FUNCIONA, probado

| | Qué se probó | Resultado |
|---|---|---|
| 1 | **Las dos pantallas se hablan** | el contador registra y el supervisor pasa de `1/6` a `2/6` y «hace 0 min» |
| 2 | **El contador puede decir en qué rack está** | el selector «¿En qué rack estás?» existe y funciona |
| 3 | ⭐⭐ **La regla madre de §4.1 está construida y es correcta** | ver abajo |
| 4 | **La bitácora guarda el rack** | las tres capturas quedaron con su rack, cantidad, unidad, factor y hora |
| 5 | **El conteo es ciego** | en ningún momento apareció el teórico |

⭐⭐ **El punto 3 es el hallazgo bueno del día.** Se capturó el mismo producto tres veces:

| # | Cantidad | Rack | Qué hizo el servidor |
|---|---:|---|---|
| 1 | 1212 | P-01 | lo guardó |
| 2 | 12 | P-01 — **el mismo** | **pisó**: corrección, 1212 → 12 |
| 3 | 5 | P-02 — **otro** | **sumó**: 12 + 5 = **17** |

`count_1 = 17.000`, medido en base. Es exactamente la regla que se acordó —*mismo rack corrige,
otro rack suma, porque el producto está en los dos lados*— y **ya está funcionando en producción**.
Esto corrige lo que decía **F35** («el mismo producto en dos racks se pierde»): no se pierde.

##### Lo que NO funciona

| # | Qué pasó | Por qué importa el martes |
|---|---|---|
| **S1** | ⛔ **El aviso que pidió Edgar no existe.** Al contar el mismo producto en otro rack **no apareció una sola palabra**. Sumó bien, pero en silencio | Era la protección central de §4.3: *«avisar, no negar»*. Hoy nadie se entera de que ese producto ya estaba en otro rack, ni de que su número se sumó al de otra persona |
| **S2** | ⚠️ **El chip del rack se trunca a «P-»** | El contador **no puede verificar** en qué rack el sistema cree que está, que es justo lo que Edgar pidió mostrar |
| **S3** | ⚠️ **«Últimos conteos» muestra los tres envíos** (1212, 12, 5) **los tres rotulados «1er conteo»**, sin decir cuál quedó ni que se sumaron. El valor vigente —17— **no aparece en ningún lado** | Es un historial de ENVÍOS que se lee como el estado. Quien revise su trabajo ve tres números distintos del mismo producto y ninguna marca de cuál vale |
| **S4** | ⚠️ **1212 unidades se aceptaron sin un solo aviso** | El umbral del folio es 0.00. Es `[ICR.M7]` visto en vivo: con cero, un dedazo de tres dígitos entra como si nada |
| **S5** | ⚠️ El supervisor muestra **«Discrepancias 0» y «Valor en riesgo $0»** sin haber calculado nada | Un cero que no se midió se lee como «todo bien» (regla 11) |
| **S6** | ⚠️ El panel **«En vivo» quedó en «Esperando conteos…»** y no mostró la captura | ⛔ **NO MEDIDO contra prod**: puede ser el websocket a través del proxy local. Hay que volver a verlo sin proxy |

##### Lo que queda sucio, declarado

El folio de prueba `INV-2026-00011` quedó con el **SKU 70001 (LA ROSA MAZAPAN /30) en 17 unidades**,
que es un número de simulación, no un conteo. Es un folio de prueba de la propia sesión —no de la
operación— y hay que **cancelarlo antes del martes** para que no se confunda con uno real.

#### 3.2f ⭐⭐ `[ICR.M12]` El rediseño de la pantalla del contador

> *«Estoy viendo demasiados errores de diseño en interfaz. No dice el producto, toma pasillos
> inventados y no los de ubicaciones, no existe el botón para decir qué unidad de medida es,
> debemos considerar que el teclado va a salir y debemos ser específicos con qué debe ver el
> usuario.»* — Edgar, 2026-11-28

Los cuatro señalamientos se midieron en la pantalla viva. **Tres son ciertos, uno es más grave de
lo que parecía y uno resultó ser otra cosa.**

##### Lo medido, antes de tocar nada

| # | Señalamiento | Qué se midió | Veredicto |
|---|---|---|---|
| 1 | **No dice el producto** | El nombre aparece **sólo después de resolver el código** (Enter, o el Enter que manda el escáner). Mientras se teclea a mano la pantalla está muda — y **202 de 2,016 artículos de Yurécuaro (10 %) no tienen código de barras**, o sea que se teclean | ⚠️ **Cierto a medias**, y empeora: una vez resuelto, el nombre quedaba **fuera de la vista** al enfocar la cantidad |
| 2 | **Pasillos inventados, no los de ubicaciones** | Es **E10** (§3.2c), confirmado contra la API: el selector sirve `warehouse_aisles` — 4 filas de Padre Hidalgo de junio— y para Yurécuaro devuelve `[]` | ⛔ **Cierto, y es el bloqueo del martes** |
| 3 | **No hay botón de unidad** | El selector existe, **pero sólo cuando el producto declara más de una unidad**. Medido en Yurécuaro: **1,420 de 2,016 (70.5 %) tienen una sola** y ven un texto fijo que no se puede cambiar; 393 (19.5 %) ven el selector; 202 (10 %) no tienen ninguna. **345 de esos productos tienen caja** | ⛔ **Cierto en 7 de cada 10 casos** |
| 4 | **El teclado va a salir** | Con el teclado abierto quedan **~420 px**. El campo de código empezaba en **y=476**, la cantidad en y=569 y el botón de registrar en **y=642** | ⛔ **Cierto, y era lo peor: CERO píxeles de trabajo visibles** |

⭐ Y una corrección a lo que esta sesión había reportado antes: **el aviso de «ya se contó en otro
rack» no hay que construirlo — ya está construido y se tira en el camino.** El servidor devuelve
`capture_mode` (`first` / `correction` / `added`), `other_captures` (con el rack y el nombre de
quién contó), `previous_own_qty` y `scanned_unit`. La interfaz del frontend —
`InventoryCountResult`— declara **8 campos de los ~20 que llegan**, así que para TypeScript esos
datos no existen y **nadie los usa: 0 menciones en el componente**. Es el patrón de siempre: el
defecto vive en la frontera entre las dos piezas, no dentro de ninguna.

##### Las cinco preguntas, contestadas antes de tocar la plantilla

| | Pregunta | Respuesta |
|---|---|---|
| 1 | **¿Qué ve y en qué orden?** | La persona está **de pie, con un producto en la mano y el teclado abierto**. En ese momento sólo importan cuatro cosas, en este orden: **dónde estoy parada** (el rack) · **qué tengo en la mano** (el producto) · **en qué unidad y cuánto** · **confirmar**. Nada más se gana su lugar |
| 2 | **¿Qué NO ve?** | El título y el subtítulo —son una instrucción que se lee una vez, antes de empezar, y pagan 170 px—; el progreso del folio completo, que es del supervisor; y «Terminar» no comparte fila con lo que se toca cien veces por hora |
| 3 | **¿Qué accesibilidad?** | Todo arriba del teclado, no debajo. «Terminar» con área táctil de 44 px (Fitts en puntero grueso). El rack **pegado**: un rack que se ve sólo cuando no estás capturando no evita ninguna confusión |
| 4 | **¿Ligada a otro proceso?** | Sí: la cola de racks (tomar/cerrar) y el tablero del supervisor, que ve el avance en vivo |
| 5 | **¿Le toca a esta pantalla?** | El avance del folio entero es del supervisor. Acá va **«llevas N»**, que es lo de la persona |

##### Lo que se cambió, y lo que midió cada cambio

El instrumento mide **quién pinta el píxel** (`elementFromPoint`), no la posición: la primera
versión usaba `getBoundingClientRect` y dio «visible» para piezas que la captura mostraba
tapadas. Viewport de **390 × 420 px** — un celular con el teclado abierto.

| # | Cambio | Por qué |
|---|---|---|
| 1 | **El encabezado se va mientras se cuenta** | título y subtítulo son una instrucción que se lee una vez; pagaban 170 px. El campo de código pasó de **y=476 a y=338** |
| 2 | **Fase y progreso se funden**, con la barra en 3 px | dos bloques pagaban ~140 px arriba del trabajo |
| 3 | **Zona pegada: el rack Y el producto** | las dos únicas cosas que no pueden perderse mientras se teclea. El rack se iba 135 px fuera al enfocar la cantidad |
| 4 | **El avance sale de lo pegado** | «llevas N» se mira al levantar la vista; adentro, la barra crecía a 150 px y tapaba la unidad |
| 5 | **Cantidad y unidad, en una fila** | son un dato solo: «12 PAQ» es una frase; separadas por 56 px, la unidad caía detrás de la barra — y desplazar **no lo arreglaba**, la página ya está al final del scroll |
| 6 | **`--ic-pegado` se mide en runtime** (`ResizeObserver`) | la barra mide distinto con producto o sin él, y con selector de rack o sin él: cualquier constante falla en algún estado |
| 7 | **«Terminar» a icono de 44 px, apartado** | es lo único irreversible; no comparte fila con lo que se toca cien veces por hora |
| 8 | **El hueco de racks se declara** | un selector que no se pinta se lee como «no hace falta elegir rack» |
| 9 | ⛔ **El selector de rack: `display: flex`, no `block`** | la clase cae sobre el mismo elemento que PrimeNG marca `.p-select`; con `block` el rótulo, la «×» y el chevron **se apilan** y se leía «P-». **Esta regla venía de antes de `[ICR.M12]`** — era el «chip truncado» que vio Edgar |
| 10 | **La etiqueta del rack es el CÓDIGO** (`TA011`), no código + nombre | es lo que está rotulado en el anaquel, y es contra lo que la persona compara |

##### El resultado, medido

| Pieza | Antes | Después |
|---|---|---|
| Rack | fuera | **se ve** |
| Producto | fuera | **se ve** |
| Unidad | fuera | **se ve** |
| Cantidad | fuera | **se ve** |
| Registrar | fuera (222 px por debajo) | **se ve** |

**De 0 de 5 a 5 de 5**, con el teclado abierto. Compuertas: `check:pantalla -- comercial` da
**0 NUEVAS**; `check:cascada` dice que **ningún archivo de este árbol creció** (lo rojo ya venía
en `origin/main`).

⚠️ **Lo que NO se probó:** un escáner físico, un celular real y el teclado real del sistema
operativo — el viewport de 420 px es una **simulación** de lo que el teclado deja. Va en la hoja
del lunes (§6b).

##### Lo que queda pendiente de este frente

1. ⛔ **Conectar los campos que el servidor ya manda** (`capture_mode`, `other_captures`,
   `previous_own_qty`): es **el aviso que pidió Edgar** y sólo falta declararlos en
   `InventoryCountResult` y pintarlos.
2. ⛔ **La unidad en el 70.5 % de los casos.** No se puede ofrecer «cajas» donde el catálogo no la
   declara sin inventar el factor —y el del ERP coincide con el del catálogo en 21 de 511 (4.1 %)—.
   La salida honesta es **preguntarle a quien tiene la caja en la mano** cuántas piezas trae, y
   mostrar la multiplicación con el factor suelto. Es trabajo de pantalla **y** de backend.
3. **E10**, que es backend y necesita desplegarse.

### 3.3 Los hallazgos nuevos

Van al doc del módulo como **F31–F35**; acá el resumen de por qué importan para el martes.

| # | Hallazgo | Por qué importa el martes |
|---|---|---|
| **F31** | **La pantalla del contador no menciona la palabra «pasillo» ni una vez.** Quien está acotado se entera **chocando**: escanea y el servidor lo rechaza | Nadie sabe dónde le toca |
| **F32** | **No hay orden de recorrido entre pasillos ni «terminé mi rack».** Hay posición en cuadrícula para dibujar un mapa, no un primero-segundo-tercero | Nadie puede pedir el siguiente, y al final no se distingue «no está» de «nadie llegó» |
| **F33** | **No hay deshacer.** Una captura sólo se pisa con otra, **en silencio**: 24 → 12 queda 12, sin aviso | Un dedazo se vuelve el inventario |
| **F34** | **La bitácora de escaneos existe y nadie la puede ver**: `inventory_count_scan_log` guarda quién y cuándo, pero **no hay endpoint ni pantalla**, y **no guarda ni la cantidad ni el rack** | El supervisor no puede auditar nada en vivo |
| **F35** | ⛔⛔ **El mismo producto en dos racks se pierde.** El renglón es uno por producto: el segundo que lo encuentra recibe *«ya tiene un primer conteo de otra persona»* y **esa mercancía no se cuenta** — sale como faltante | En una distribuidora de dulces, producto en anaquel **y** en bodega es lo normal |

Y dos que ya estaban escritos y se confirman: **F29** (el catálogo de ubicaciones es del piso de
venta; de bodega hay cero) y **F30** (el reparto por pasillo ya está construido entero, apuntando al
catálogo muerto de cuatro filas).

### 3.4 Lo que sí está bien, y conviene no romperlo

- El conteo **es ciego de verdad** (el servidor no devuelve el teórico ni al registrar).
- **Nadie pisa el conteo de otra persona** en el mismo turno.
- El **sobrante** se da de alta solo, con teórico 0.
- **Un no-contado nunca es cero**, con defensa en dos capas.
- **Segregación de funciones** en el desempate y en la autorización.
- El **costo se congela al reconciliar**, y sin costo conocido queda nulo, no cero.
- La **idempotencia** por `scan_uuid`: un mismo escaneo reenviado no duplica.
- ⭐ Existe **asignación masiva** de productos a pasillo por **marca**, clase ABC, rango de SKU o
  lista (`POST /inventory/aisles/assign`). Es lo que vuelve viable mapear Yurécuaro en un día: no
  hay que ubicar producto por producto.

---

## 4. El protocolo acordado

### 4.1 La regla madre

> **Un rack tiene un solo dueño a la vez.**

1. El contador entra al folio. El sistema le entrega **el siguiente rack libre en orden de
   recorrido** y **se lo bloquea**.
2. Cuenta todo lo que hay ahí.
3. Marca **«terminé este rack»**.
4. El sistema le entrega el siguiente libre.

**No hay duplicados por construcción**: tomar un rack es exclusivo. **No hay racks olvidados**: todos
están en la cola y el supervisor ve cuáles siguen libres. **Nadie pregunta qué sigue.** Y el que es
rápido toma más, así que la carga se empareja sola.

**Segunda vuelta:** cuando un rack termina la primera, entra a la cola de la segunda, y el sistema
**nunca** se lo da a quien lo contó la primera vez.

**El montón «sin rack» es un rack más**, el último de la cola, y alguien tiene que cerrarlo. Así nada
queda fuera.

### 4.2 Qué identifica a una captura

> **producto + rack + persona + vuelta**

| Caso | Qué hace |
|---|---|
| Mismo producto, **mismo rack, misma persona** | **Corrige**: *«ya habías contado 24 aquí, ¿lo cambias a 12?»* |
| Mismo producto, **otro rack** | **Suma**, con aviso |
| Mismo producto, **otra persona, mismo rack** | **Suma**, con aviso que dice quién |

Así la corrección propia sigue siendo corrección, y la mercancía partida entre anaquel y bodega no se
pierde (cierra **F35**).

### 4.3 Qué dice el aviso, exactamente

Al contador se le dice **dónde**, no **cuánto**:

> *Este producto ya se contó en el rack 3. ¿Agregas lo de aquí?*

⭐ **La cantidad ajena no se le muestra, a propósito:** el conteo es ciego, y decirle «ya hay 24» le
da un número al que anclarse. Saber que está en otro lado es lo que necesita.

**El supervisor sí ve todo**: cada captura con su rack, su persona, su hora y su cantidad. Esa
bitácora tiene un segundo uso: **dice dónde está realmente cada producto**, y eso alimenta el mapa de
ubicaciones para el trimestre siguiente.

### 4.4 «No negarlo, sólo advertirlo» — y la única excepción

Hoy hay tres bloqueos al contar. **Dos son de confusión y se vuelven aviso**: «no es de tu rack» y
«ya lo contó otro». Nunca se le niega a alguien contar lo que tiene enfrente.

⛔ **El tercero se queda como negación**, y hay que decidirlo (§7): **la misma persona no puede hacer
el primer y el segundo conteo del mismo producto.** Eso no previene una confusión — previene que el
doble conteo ciego sea teatro. Con una sola persona no hay dos testigos, hay uno escribiendo dos
veces.

⭐ La línea es ésa: **nunca se niega contar lo que tenés enfrente; sí se niega que una persona sea su
propio testigo.**

### 4.5 Lo que hay que cambiar por debajo

Hoy el renglón guarda **un número por producto**, y la bitácora de escaneos **no guarda ni la
cantidad ni el rack**.

Para que el protocolo funcione, **cada captura pasa a ser la unidad real**: se guarda con su cantidad
y su rack, y el conteo del producto es la **suma** de sus capturas. El renglón conserva su número para
comparar contra el teórico, pero pasa a ser **derivado**.

Es la decisión **D7** del plan, resuelta por el lado barato: **sin tabla nueva**, agregándole columnas
a `inventory_count_scan_log`.

⚠️ Eso **cambia cómo se forma un número** (regla 15): va con su medición antes/después. Hoy la
bitácora tiene 11 filas y los 7 folios viejos están cancelados, así que el antes/después es trivial —
pero se mide igual y se escribe.

### 4.6 Qué pasa cuando se acaban los racks

**Lo normal: la cola no se vacía de golpe.** Cuando se terminan los racks de primera vuelta, quien
termina **pasa automáticamente a la segunda** — los racks ya cerrados están esperando su segundo
conteo, y el sistema nunca le da a nadie uno que esa misma persona contó. Mientras queden racks sin
su segunda vuelta, hay trabajo.

**Cuando sí se vacía y alguien sigue contando**, el que quedó libre **puede unirse a ese rack**. Lo
que lo vuelve seguro es el aviso de §4.3: si escanea algo que el otro ya contó ahí, la pantalla se lo
dice en el momento.

⭐ **El traslape se anuncia solo.** Se reparten el rack físicamente —«vos las de arriba, yo las de
abajo»— y si por error se pisan, se enteran al instante y no al final. ⛔ Sin ese aviso esto sería
peligrosísimo: con suma, dos personas contando la misma repisa **duplican la mercancía**.

**Y el caso que va a pasar:** alguien se va, se le muere el teléfono, o le tocó un rack enorme y no
avanza. Su rack queda bloqueado a su nombre y nadie más lo puede tomar. Por eso el supervisor
necesita **liberar un rack**. Al liberarlo:

- **lo ya capturado se queda** — es mercancía contada de verdad;
- quien lo tome **ve lo que ya se contó en ese rack**, para **continuar**, no para recomenzar.

⭐ De ahí sale una simplificación: **el histórico es del RACK, no de la persona.** Casi siempre es lo
mismo, porque quien cuenta está solo; y cuando no lo está —relevo, o dos juntos— es la única forma de
que el que llega no vuelva a contar lo ya contado.

**El supervisor ve** qué rack tiene cada quién y **desde hace cuánto**. Eso le dice a quién ir a
ayudar y qué rack liberar, sin preguntarle a nadie.

---

## 5. Los errores previstos y qué los previene

✅ ya previsto · 🔨 por construir · ⛔ necesita decisión

### 5.0 Lo que se revisó y está LIMPIO

⭐ Va primero porque un riesgo descartado con una medición también es resultado, y porque evita que
la próxima sesión gaste el día en estos cuatro.

| Lo que se sospechaba | Lo medido el 2026-11-27 | Veredicto |
|---|---|---|
| El **catálogo duplicado** parte el folio en dos renglones por producto | De los 2,024 artículos de Yurécuaro: **0 SKUs repetidos, 0 sin SKU**, 5 con nombre repetido | **No aplica acá.** El problema general del catálogo (887 SKUs duplicados en la empresa) no cae en este universo |
| El **teórico está atrasado** y todas las diferencias salen mal | El feed de existencia de Kepler (`kepler_ods.kdil`) tiene **1 segundo** de antigüedad | **Falso.** El ODS es vivo |
| Dos capturas simultáneas del mismo renglón **se pisan** | `submitCount` toma el renglón con `FOR UPDATE` | **Falso.** No hay carrera |
| No se puede registrar **«aquí no hay nada»** | La validación admite `quantity >= 0` | **Falso.** El cero es capturable, que es lo que vuelve un hueco un faltante contado |
| Se pueden abrir **dos folios del mismo almacén** y pisarse | Hay **dos** guardas: una sola sesión viva por (almacén, ritmo), y además **ningún SKU puede estar en dos folios vivos** — con el motivo escrito en el código: *«el segundo ajuste pisaría al primero»* | **Falso.** Bien guardado, en dos capas |
| Alguien puede abrir el folio contra **la fuente equivocada** | La fuente **no se elige a mano**: el servicio prueba el ODS primero y sólo baja a las copias si el ODS no devuelve nada. Yurécuaro tiene 2,024 filas ahí | **Falso.** El folio del martes nace contra Kepler sí o sí |
| `public.products` es un **segundo catálogo** que diverge del del ODS | Es una **vista** sobre `catalog.products`: mismas 14,986 filas, **0 divergencia** | **Falso.** Es un alias, no un catálogo |

### 5.1 Los nueve patrones nuevos (2026-11-27)

> ⛔⛔ **E8 va primero porque es el único que, solo, impide que el martes ocurra.**

| # | Patrón | Lo medido | Qué lo previene | |
|---|---|---|---|:--:|
| **E8** | ⛔⛔ **Nadie en Yurécuaro puede contar.** Y no es que les falte la llave: a tres de ellos **está puesta en «no»**, explícitamente | Las **8** personas de la sucursal —4 cajeras, la encargada de tienda, el de etiquetas, un vendedor de ruta y el verificador— tienen **0** de las llaves de contar, supervisar y reconciliar. En toda la empresa pueden contar **24** (17 de oficina, 3 de Padre Hidalgo, 2 de la 06, 2 sueltas). Los únicos roles operativos con la llave son `almacenista` y `superadmin`. ⚠️ `almacenista` **puede contar pero no supervisar**: no ve el avance de nada | **Repartir las llaves el lunes**, y que cada persona **vuelva a entrar** después (los permisos viajan en la sesión: sin eso, el martes es 403). Es acción de Edgar, no de Claude: son personas y es producción | ⛔ |
| **E9** | ⛔ **Cuatro de cada diez códigos pueden no machear.** La resolución compara la cadena **tal cual**, sin normalizar | En el folio de Yurécuaro conviven **1,468 códigos de 13 dígitos y 786 de 12**, más 36 de 8 y 20 de 14. **117** de los de 12 ya empiezan con cero, y **16 códigos existen en las dos formas a la vez**. Un lector configurado para EAN-13 le pone un cero adelante a un UPC-A y deja de machear: hasta **786 productos, el 39 % del folio**. ⚠️ Y los 20 de 14 dígitos **empiezan con `0`**: son EAN-13 ya rellenados en nuestros propios datos | Probar el lector el lunes (**§6b, la hoja de ocho disparos**) y normalizar en el servidor: exacto primero, sin ceros a la izquierda después. **Control medido:** normalizar lleva los ambiguos de **7 a 9** sobre 2,313. ⛔ Los 9 ambiguos **se preguntan, no se adivinan** — hoy una CUCHARA y un TENEDOR comparten código | 🔨 |
| **E1** | ⛔ **El umbral de recuento nace en CERO**, así que la red de seguridad está **apagada por defecto**: ni el count-back («aunque los dos coincidan, si la diferencia es grande va a revisión») ni la exigencia de motivo en una diferencia material | `recount_threshold_pct` `notNullable().defaultTo(0)` (migración `20260618190000`), y los dos guards son `if (umbral > 0)` | **Fijarlo al abrir el folio.** Es lo más barato y lo que más protege | 🔨 |
| **E2** | ⛔ **Contar en cajas multiplica el error y el factor no se puede verificar.** Una caja mal convertida son 24 unidades de diferencia | **1,905 de 2,024** artículos de Yurécuaro tienen factor de caja. De los **133 productos** con código de caja —que son **134 pares** producto-código, porque uno tiene dos—, **123 pares discrepan** del factor del ERP y **11 coinciden** (corregido el 2026-11-27: antes decía «133» donde iban pares, y 123+11 no cuadraba) | Que la pantalla **muestre la cuenta antes de aceptar** —«3 cajas × 24 = 72 paquetes»— y deje corregir el factor ahí | 🔨 |
| **E3** | ⛔ **La foto del teórico envejece.** El folio congela el teórico **al abrirse**; si se abre el día antes, cada diferencia carga un día de ventas | El ODS es vivo (1 s), así que el desfase lo introduce **el momento de abrir**, no la ingesta | **El folio se abre el martes**, con la sucursal ya cerrada. El lunes se preparan racks y mapeo, no el folio | ⛔ |
| **E4** | ⛔ **Lo capturado y no sincronizado se pierde callado.** Un reenvío no duplica (idempotencia por `scan_uuid`), pero una captura **nueva** que sube cuando el folio ya cambió de estado **se rechaza** y nadie se entera | El guard de estado corre después del de idempotencia: el replay pasa, la captura nueva no | Que la pantalla diga **cuántos escaneos faltan por subir**, y que nadie se vaya con la cola en rojo | 🔨 |
| **E5** | ⛔ **La mercancía que está pero no está ahí**: lo surtido y no facturado sigue contando como existencia en Kepler y está en el andén; igual lo apartado y las devoluciones sin procesar | No medido: depende del día. Se declara | Que **el andén sea un rack más** en la cola, con dueño. Y decir antes de empezar qué se cuenta y qué no | ⛔ |
| **E6** | ⛔ **El permiso nuevo no aplica hasta volver a entrar**: los permisos viajan en la sesión | Regla conocida del proyecto (el JWT trae los permisos) | Cada persona **entra y sale una vez el lunes**, con su cuenta y su dispositivo | 🔨 |
| **E7** | ⛔ **CORREGIDO el 2026-11-27: a los 196 sin código NO se los busca por nombre — esa búsqueda no existe.** El servidor resuelve por código de barras o por SKU, nunca por nombre, y la pantalla del contador no tiene campo de búsqueda. Se cuentan **tecleando el SKU**, y **sólo con red**: el catálogo local está indexado por código de barras, así que sin señal el SKU tampoco resuelve | **196 de 2,024** (10 %) sin código, casi todos de marca propia | Que la gente sepa que a ésos se les teclea el **SKU**. Es hueco de **alcance**, no de offline, y hoy no tiene arreglo chico | ⛔ |

### 5.2 Antes de empezar

| Qué puede pasar | Qué lo previene | |
|---|---|:--:|
| Un rack existe y no está dado de alta: nadie lo cuenta y nadie lo nota | La cola de racks, y el montón «sin rack» que alguien tiene que cerrar | 🔨 |
| Productos mapeados al rack equivocado | **No bloquear**: el que está parado ahí manda, cuenta, y el sistema corrige el mapa | 🔨 |
| Hay movimientos durante el conteo | El folio se abre congelado y la reconciliación **se niega** si los hubo | ✅ |
| Alguien no puede entrar o le falta permiso | Se prueba **el lunes**, persona por persona | 🔨 |
| Dos personas con la misma cuenta | Rompe el doble conteo y la segregación. Cada quien la suya, verificado el lunes | 🔨 |

### 5.3 Contando

| Qué puede pasar | Qué lo previene | |
|---|---|:--:|
| Dos personas cuentan el mismo rack | La toma exclusiva | 🔨 |
| Dos personas se unen al mismo rack y **se pisan** | El aviso de §4.3 lo anuncia en el momento | 🔨 |
| Alguien se va, o se le muere el teléfono, con un rack tomado | El supervisor **libera** el rack; lo capturado se queda y quien lo toma **ve qué falta** | 🔨 |
| Capturás encima de tu propio conteo sin querer | Avisar y pedir confirmación. Hoy lo pisa en silencio (**F33**) | 🔨 |
| Otro captura algo que vos ya contaste | Se avisa y **se suma**, ya no se rechaza (**F35**) | 🔨 |
| Escaneás el producto de al lado | Doble conteo ciego + umbral: dos personas tendrían que errar igual | ✅ |
| Contás en cajas y el sistema entiende piezas | La unidad se declara y queda el testigo (`[IC.F24]`); falta que la pantalla la diga **en grande** | ✅ / 🔨 |
| Se cae el internet | Hay cola local con `scan_uuid` idempotente. ⚠️ **Nunca se probó con varias personas** | ✅ / 🔨 |
| Se muere el teléfono con escaneos sin subir | Que la pantalla diga **cuántos faltan por sincronizar** | 🔨 |
| Aparece algo que el ERP no tenía | Se da de alta solo, con teórico cero | ✅ |
| Alguien captura un número absurdo | El umbral lo manda a revisión aunque los dos coincidan | ✅ |
| El mismo escaneo se reenvía (doble toque, reintento) | Idempotencia por `scan_uuid`: no suma ni pisa | ✅ |

### 5.4 Al cerrar

| Qué puede pasar | Qué lo previene | |
|---|---|:--:|
| No se alcanza a contar todo y el folio no cierra | Los racks cerrados dicen «aquí ya barrimos»: lo no contado en un rack cerrado es **faltante**, no olvido | 🔨 |
| Quien contó quiere autorizar | Bloqueado en código. ⚠️ Hay que **designar desde el lunes** quién autoriza, y que esa persona **no cuente** | ✅ / ⛔ |
| El ajuste se queda en la Suite | Exportar + **acuse** de captura en Kepler. Sin acuse, el trimestre que viene reaparece la misma diferencia | ✅ |
| Se reconcilia dos veces | Bloqueado | ✅ |

---

## 6. Lo que NO llega al martes, dicho antes

Con **un solo día hábil**, y porque el martes la sucursal está cerrada y un fallo cuesta el día
entero:

- **El ajuste escrito por la Suite directo en Kepler.** La firma está dada, pero escribir en el ERP
  tiene su propio carril (documento, canario, verificación): es de semanas. **Para el martes el lazo
  se cierra con el archivo de exportación y su acuse**, que ya existe.
- **La regla de cierre por rack** (que lo no contado en un rack cerrado valga como faltante). Lo que
  sí puede estar es el **«terminé mi rack» informativo**, para que el supervisor vea el avance.
- **Las ubicaciones físicas de Yurécuaro.** ⭐ **Resuelto a medias el 2026-11-28:** el catálogo ya
  existe —**286 ubicaciones en 47 racks, 5 pasillos**, con orden de recorrido completo (§3.2)—, así
  que el reparto por rack **sí se puede usar el martes**. Lo que falta es **físico**: que los racks
  estén rotulados con su código (`TA011`…). Y falta la **bodega**: las 286 son del piso de venta.

⛔ **El prerrequisito que no es de Claude** —dar de alta los racks— **se cumplió el 2026-11-28**:
lo hizo Claudia Martínez en una hora. Queda el rótulo físico, y queda decidir si la bodega entra.

---

## 6b. La lista de verificación del LUNES 30-nov

> Una hoja. Si algo de acá queda en rojo el lunes a las seis de la tarde, **se dice** — no se
> descubre el martes con la sucursal cerrada.

### De la sucursal (Yurécuaro)

- [ ] **Los racks dados de alta**, con su nombre tal como la gente los llama, en
      `/almacen/inventory/aisles`.
- [ ] **Los racks en orden de recorrido**: el número que dice cuál se camina primero.
- [ ] **Los productos repartidos entre racks**, con la asignación masiva **por marca** (y por rango
      de SKU o clase ABC donde ayude). No hace falta producto por producto.
- [ ] **El andén decidido**: ¿lo surtido y no facturado se cuenta? Si sí, es un rack más (E5).
- [ ] **Los rótulos puestos**, si alcanzan. No es bloqueante para el martes —se trabaja por rack, no
      por ubicación fina— pero es lo que hace barato el trimestre siguiente.

### De las personas

- [ ] **Cada quien con SU cuenta.** Dos personas con la misma rompen el doble conteo y la
      segregación de funciones.
- [ ] **Cada quien entró y salió una vez**, desde el dispositivo que va a usar (E6: el permiso nuevo
      no aplica hasta volver a entrar).
- [ ] **Designado quién autoriza** la reconciliación — de oficinas — y **esa persona no cuenta**.
- [ ] Sabido **cuánta gente** va, para repartir racks.

### De los dispositivos

- [ ] Cargados, y con el escáner probado contra un producto real — **la hoja de abajo**.
- [ ] **Probado el modo sin internet con varias personas a la vez.** Nunca se hizo.
- [ ] **Cada dispositivo abre el folio CON red** antes de empezar: si llega sin conexión, no se
      descarga el catálogo y ese teléfono no puede resolver ningún código.

### ⭐ La prueba del escáner — ocho disparos, con productos reales de Yurécuaro

> ⛔ **Esto no se puede medir desde la base: hay que apretar el gatillo.** Lo que decide el día no
> es qué código tenemos guardado, sino **qué cadena escupe el lector**. Son cinco minutos y evita
> descubrir el martes que el 39 % del folio «no existe».
>
> Para cada disparo se anota **exactamente** lo que aparece en el campo, dígito por dígito, y si el
> producto se reconoció.

| # | Qué probar | Código guardado | Producto | Qué se espera, y qué significa si falla |
|---|---|---|---|---|
| 1 | **UPC-A de 12** ⬅ el crítico | `719886052026` | PELON PELO RICO TAM BLS 12P (caja) | Si el lector devuelve **13 dígitos con un `0` adelante**, no va a machear. Son **786 productos, el 39 % del folio** |
| 2 | **UPC-A de 12**, segunda prueba | `719886211713` | PELON PELO RICO TAM BLS 12P (pieza) | Mismo SKU que el 1 pero en otra unidad: confirma que el lector no mezcla |
| 3 | **EAN-13** | `7622210529688` | HALLS TUBO XTRA STRONG LYPTUS (pieza) | Tiene que salir idéntico. Es el caso sano |
| 4 | **EAN-13 de caja** | `7622210426987` | HALLS TUBO XTRA STRONG LYPTUS (caja) | Al escanear la caja, ¿la pantalla ofrece contar en cajas? |
| 5 | **EAN-8** | `80050315` | KINDER BARRITA / 18 | ¿El lector lo alarga a 13? Son 36 códigos |
| 6 | **Catorce dígitos** | `07503057269015` | LEVI CHAROLA 855/50 (caja) | ⚠️ Empieza con `0`: **es un EAN-13 rellenado a 14**. La prueba de que el relleno ya pasó en nuestros propios datos |
| 7 | ⛔ **Código ambiguo** | `0001002010103` | **CUCHARA GRANDE BIO** *y* **TENEDOR MEDIANO**, los dos de Reyher | Hoy el sistema elige uno **al azar**. Tiene que preguntar, no adivinar. Hay 7 así en el folio |
| 8 | **Sin código: se teclea el SKU** | SKU `00213` | `AGUINALDO ESPECIAL / MEGA DULCES` (432 unidades) | ⛔ **No hay búsqueda por nombre en esta pantalla** (corregido el 2026-11-27). Son **196 productos (10 %)**: se cuentan tecleando su SKU y **sólo con red**. Probar justamente eso |

**Los otros dos códigos ambiguos que conviene conocer**, porque son productos que se parecen y están
juntos en el anaquel: `018804060113` (JARRITOS GUMMIES **y** JARRITOS SOUR GUMMIES, Canel's) y
`4500000500112` (ALTOS BAJA CORTADA **y** ALTOS ROLLO BAJA).

⭐ **Si el disparo 1 devuelve el cero de adelante**, el arreglo del servidor —probar el código tal
cual y después sin ceros a la izquierda— deja de ser conveniente y pasa a ser **obligatorio antes
del martes**. Ya está encargado, y su control negativo está medido: normalizar lleva los códigos
ambiguos de **7 a 9** sobre 2,313, o sea dos más.

### Del sistema (Claude)

- [ ] El contador **ve su rack** y su lista llega filtrada a lo suyo (**F31**).
- [ ] El rechazo *«no es de tu rack»* se vuelve **aviso** (decisión de Edgar: no negar, advertir).
- [ ] **La bitácora visible**: cada captura con su persona, su hora, su cantidad y su rack (**F34**).
- [ ] La recaptura propia **avisa antes de pisar** (**F33**).
- [ ] La pantalla dice **cuántos escaneos faltan por subir** (**E4**).
- [ ] Al contar en cajas, la pantalla **muestra la cuenta** antes de aceptar (**E2**).

### El martes, antes de empezar

- [ ] **La sucursal cerrada** y sin movimientos.
- [ ] **El folio se abre ese día**, no antes (**E3**).
- [ ] **El umbral de tolerancia puesto** al abrir — no viene puesto (**E1**).
- [ ] **Doble conteo ciego** encendido o apagado, decidido a conciencia (A5).

---

## 6c. El equipo del conteo, y el reparto de llaves listo para aplicar

Edgar mandó la lista el 2026-11-27: **siete personas, todas de oficina**, dos líderes y cinco
capturistas. ⚠️ Su encabezado dice **«02 de diciembre del 2026»**, que es **miércoles**, y en la
conversación la fecha fue «el martes» (1-dic). **Sin resolver**; todo lo de acá vale para el día que
sea.

### Lo medido contra prod el 2026-11-27

| En la lista | Papel | Usuario | Rol | Qué puede hoy |
|---|---|---|---|---|
| Paula Lissett Alaniz Chávez | capturista | ⛔ **no existe** | — | **No tiene cuenta.** Lo más parecido es Carmen Alaniz, cajera de Morelia Madero: otra persona |
| **Ivonne Cruz Oceguera** | **líder** | `ivonne_cruz` | finanzas_operativo | **nada** |
| Camila Verdines Naranjo | capturista | `camila_verdines` | prevencion_auxiliar | **nada** |
| Ernesto Zárate Pérez | capturista | `ernesto_zarate` | contabilidad | **nada** |
| **María Guadalupe Sánchez** | **líder** | `guadalupe_sanchez` | prevencion_auxiliar | **nada** |
| Gerardo Ramírez Castro | capturista | `gerardo_ramirez` | auxiliar_compras | **nada** |
| Tania Solorio Sánchez | capturista | `tania_solorio` | administrativo | **nada** |

Las cuatro llaves —contar, supervisar, reconciliar, asignar— están en **`false` para las seis que
existen**, líderes incluidas.

⚠️ **Cuidado con el nombre**: existe también **Ivette** Cruz Oceguera (`ivette_cruz`, superadmin).
Dos nombres casi iguales, personas distintas. Es el tipo de confusión que deja la llave en quien no
era.

### El padrón de Yurécuaro, medido el 2026-11-28

La sucursal tiene **8 cuentas activas**, y **ninguna puede contar**:

| Rol | Personas | Llaves de inventario |
|---|---:|---|
| `cajero` | 4 | **ninguna** |
| `encargado_tienda` | 1 (Guadalupe Meléndez) | ver · ajustar · gestionar ubicaciones — ⛔ **no contar, no supervisar, no reconciliar** |
| `etiquetas_anaquel` · `vendedor_ruta` · `verificador_precios` | 3 | **ninguna** |

Y hay **17 cuentas más** del padrón de la sucursal (`mt.yurecuaro-centro.N`) que son, por los
nombres, la gente de la foto que mandó Edgar: están **desactivadas** y con rol `sin_acceso`. Cero
overrides por persona para la sucursal 04.

⭐ **La única persona que hoy puede contar, supervisar y reconciliar en Yurécuaro es Claudia
Martínez (`claudia_mata`, rol `supervisor`)** — la misma que capturó las 286 ubicaciones. Si no se
reparte nada antes del martes, el conteo lo haría ella sola **y se autorizaría a sí misma**, que es
exactamente lo que la segregación de funciones existe para impedir.

⚠️ Claudia aparece **dos veces** en el padrón: su cuenta de trabajo (`claudia_mata`, supervisor,
activa) y una del padrón de sucursal (`mt.yurecuaro-centro.2`, `sin_acceso`, inactiva). Al repartir
llaves, la que importa es la primera.

### ⛔ El problema que la lista crea, y que no se arregla configurando

Si las siete cuentan o supervisan, **no queda nadie que pueda cerrar el folio**: la reconciliación
rechaza a quien contó o resolvió, y eso está en el código. **Hace falta una octava persona que no
toque el conteo.** Es decisión de Edgar, no configuración.

### Por persona, no por rol

| Vía | Alcance | Veredicto |
|---|---|---|
| Cambiar los **roles** (`finanzas_operativo`, `prevencion_auxiliar`, `contabilidad`, `auxiliar_compras`, `administrativo`) | **27 personas** ganarían la llave, para servir a 6 | ⛔ No |
| **Permiso por persona** (`identity.user_permissions`, con `allow`, `granted_by` y `nota`) | exactamente las 7 | ✅ Sí. El mecanismo ya se usa: **1,121** permisos por persona vivos, 22 de inventario |

### El reparto propuesto

| Quién | Llaves |
|---|---|
| Los **5 capturistas** (Camila, Ernesto, Gerardo, Tania, y Paula cuando tenga cuenta) | `COMMERCIAL_INVENTORY_CONTAR` |
| Las **2 líderes** (Ivonne, Guadalupe) | `COMMERCIAL_INVENTORY_SUPERVISAR` + `COMMERCIAL_INVENTORY_ASIGNAR` — reparten racks y ven el avance, **sin contar** |
| La **octava persona**, por definir | `COMMERCIAL_INVENTORY_RECONCILIAR`, y nada más |

⛔ **Y después de repartir, cada persona tiene que volver a entrar**: los permisos viajan en la
sesión. Sin eso, el día del conteo recibe 403 (**E6**).

⭐ **Lo que falta para poder aplicarlo**: que Edgar confirme la fecha, nombre a quién firma el
cierre, diga si la gente de Yurécuaro también cuenta —hoy **ninguna de las 8 de la sucursal puede**,
y son las que saben dónde está cada cosa— y autorice el alta de Paula.

**La carga de trabajo, con este equipo:** 2,024 artículos entre 5 capturistas son **~405 cada uno**;
con doble conteo ciego, **~810**.

---

## 7. Lo que queda abierto

| # | Pregunta | Recomendación | Quién firma |
|---|---|---|---|
| **A1** | ¿Se conserva la negación de que **una misma persona haga el 1.er y el 2.º conteo** del mismo producto? | **Sí.** Es lo único que hace real al doble conteo ciego | Edgar |
| **A2** | ¿Cuántos racks tiene Yurécuaro y **cuánta gente** cuenta? | Define cuántos racks por persona y si el día alcanza | Edgar |
| **A3** | **Quién autoriza** la reconciliación, y que no cuente | De oficinas, designado desde el lunes. ⭐ Medido: reconciliar lo pueden **12 personas**, todas de oficina o compras, así que la segregación se cumple sola | Edgar |
| **A0** | ⛔ **¿La fecha es el martes 1 o el miércoles 2 de diciembre?** La hoja del equipo dice «02 de diciembre», la conversación dijo «el martes» | Resolver antes de cualquier otra cosa: corre todo el plan | Edgar |
| **A7** | ⛔ **Quién es la octava persona** que firma el cierre sin haber contado. Las siete de la lista cuentan o supervisan, y la reconciliación rechaza a quien contó | Alguien de oficina, con **sólo** la llave de reconciliar. No se arregla configurando: hace falta la persona | Edgar |
| **A8** | **¿La gente de Yurécuaro también cuenta**, o van sólo los siete de oficina? | Son los que saben dónde está cada cosa. Y hoy **ninguna de las 8 de la sucursal puede contar** | Edgar |
| **A9** | **El alta de Paula Lissett Alaniz Chávez**, que no tiene cuenta | Crear usuario, no repartir llave | Edgar |
| **A6** | ⛔⛔ **A quién se le reparte la llave de contar** (E8). Hoy **nadie en Yurécuaro la tiene**, y a tres les está puesta en «no» | Claude prepara el diff exacto de llaves por persona en cuanto Edgar diga quiénes cuentan. **Sin esto el martes no ocurre** | Edgar |
| **A4** | **Quién mapea** los productos a los racks de Yurécuaro | Alguien de la sucursal, el lunes, por marca | Edgar |
| **A5** | ¿El trimestral corre con **doble conteo ciego**? Duplica el trabajo (2,024 → 4,048 capturas) | **Sí** en el piloto: es lo que protege del escaneo equivocado, que es invisible | Edgar |
| **A10** | ⛔ **«Valor en riesgo» publica sólo el dinero YA ACEPTADO.** Suma la varianza de los renglones `resolved`; una discrepancia abierta aporta **cero**, y cuando nace de un desempate fallido del doble conteo ni siquiera se le escribe `variance`. Un folio con N discrepancias abiertas muestra «Valor en riesgo $0» al lado de «Discrepancias N»: el indicador vale lo mínimo cuando el riesgo es máximo | Publicar **dos** cifras distintas: lo resuelto (como hoy) y **lo que está en disputa**, acotado por `COALESCE(\|variance\|, \|count_1 − count_2\|) × costo`, rotulado como cota y no como hecho. Lo que no se pueda valuar se **declara**, no se suma como 0 | Edgar — cambia qué significa un número de dinero |

---

## 8. Bitácora

| Fecha | Qué pasó |
|---|---|
| 2026-11-27 | Conversación con Edgar. Se acota la fase **sólo al trimestral**, se fija el piloto (**Yurécuaro, martes 1-dic**) y se acuerda el protocolo de toma de rack. Se mide que **el módulo nunca se usó** (máximo 3 artículos contados de 3,666) y aparecen **F31–F35**. Edgar firma el ajuste a Kepler, el cierre de la sucursal para contar, y la regla **«no negarlo, sólo advertirlo»**. Quedan abiertas A1–A5. |
| 2026-11-27 | Edgar resuelve el fin de cola (§4.6): se pasa solo a la segunda vuelta, el libre **puede unirse** al rack ocupado porque el aviso anuncia el traslape, y el supervisor puede **liberar** un rack. De ahí sale que **el histórico es del rack, no de la persona**. |
| 2026-11-27 | Siguen los patrones. **E8**: medido con las tres vías del permiso, **nadie en Yurécuaro puede contar** — es el único hallazgo que, solo, impide el martes. **E9**: la resolución del código de barras no normaliza y conviven dos formatos (1,468 de 13 dígitos contra 786 de 12), así que hasta el 39 % del folio podría no machear; se agrega la **hoja de ocho disparos** (§6b) porque eso sólo se mide apretando el gatillo. Y se descubre que `commercial.stock` **está muerta por decisión** (`[CANON.7.5]`, 2026-11-25): la reconciliación escribe en una tabla que ya nadie alimenta. Cuatro riesgos más descartados con medición (§5.0). |
| 2026-11-27 | Edgar pide buscar más patrones de error. Se agregan **E1–E7** (§5.1) y, antes, los **cuatro riesgos descartados con medición** (§5.0): el catálogo duplicado no toca a Yurécuaro, el ODS no está atrasado, no hay carrera entre capturas y el cero sí es capturable. El más grave de los nuevos: **el umbral de recuento nace en cero**, o sea que la red de seguridad está apagada salvo que se encienda al abrir el folio. Se agrega la **lista de verificación del lunes** (§6b). |
| 2026-11-28 | **Yurécuaro ya tiene catálogo.** Claudia Martínez (supervisor) dio de alta **286 ubicaciones en 47 racks y 5 pasillos** entre las 09:27 y las 10:35, con orden de recorrido completo: el reparto por rack **se puede usar el martes** y cae el prerrequisito que §6 daba por abierto. Lo que aparece al medirlo: las 286 son **zona `T`, piso de venta — cero de bodega** (F29 otra vez, idéntico a PH); **46 son cabeceras** y los pasillos D y E son casi puras cabeceras; y la asignación producto↔rack va en **184 vivas, el 8.8 % de los 2,016 artículos**, toda en el pasillo A. Se recomienda **parar esa captura** (§3.2b): el conteo produce la asignación, y precargarla puede romper el conteo a ciegas. Del padrón: de las **8 cuentas activas de la sucursal ninguna puede contar**, las 17 del padrón de la foto están **inactivas con rol `sin_acceso`**, y la única habilitada es Claudia — la misma que capturó, o sea que contaría y se firmaría sola (§6c). |
| 2026-11-28 | **La simulación del martes se detuvo en el primer paso, y ahí estaba el bloqueo.** **E10**: la cola de racks siembra desde `commercial.warehouse_aisles` —**4 filas en toda la base**, todas de Padre Hidalgo, de junio— y el catálogo que cargó Claudia vive en `warehouse_bins`. **El martes la cola arrancaría con cero racks**: una sola bolsa para todos, que es el conteo duplicado que el protocolo existe para impedir. La causa son **dos pantallas para el mismo catálogo** (`/almacen/ubicaciones` escribe una, `/comercial/inventory/aisles` la otra) y ninguna avisa cuál mira el conteo. El arreglo propuesto —que la cola lea el catálogo vivo, con el rack identificado por su bin de nivel más bajo— toca **cuatro lugares** del servicio y la migración `20261127181143`, que **no está aplicada** (§3.2c). Y **3.2d**: el orden de recorrido asume dos frentes enfrentados (`[UB.RF.18]`) y los racks se pegaron seguidos — **37 de 42 entregas de «siguiente rack» mandan a un anaquel no contiguo (88 %)** y el recorrido camina **1.88×**. Lo que hay que arreglar antes del lunes es la captura, o lo que se cargue vuelve a nacer con el mismo orden. |
| 2026-11-28 | **Simulación de las dos pantallas, en vivo** (§3.2e). Dos contextos de navegador aislados —supervisor y contador, sesiones separadas— contra la API de producción. **Se hablan**: el contador registra y el supervisor pasa de `1/6` a `2/6`. ⭐⭐ Y el hallazgo bueno: **la regla madre de §4.1 ya está construida y es correcta** — el mismo producto capturado en el mismo rack **pisa** (1212 → 12) y en otro rack **suma** (12 + 5 = **17**, medido en base). Eso corrige **F35**: el producto en dos racks no se pierde. Lo que falta: ⛔ **el aviso de «ya se contó en otro rack» NO existe** —sumó en silencio, y era la protección central de §4.3—; el **chip del rack se trunca a «P-»**, así que el contador no puede verificar dónde está; «Últimos conteos» muestra los tres envíos como «1er conteo» sin decir cuál quedó, y el valor vigente (17) no aparece; **1212 unidades entraron sin un aviso** (el umbral en cero, `[ICR.M7]` en vivo); y el supervisor publica «Discrepancias 0 · Valor en riesgo $0» sin haber calculado nada. ⚠️ El folio de prueba `INV-2026-00011` quedó con el SKU 70001 en 17 unidades: **cancelarlo antes del martes**. |
| 2026-11-30 | ⭐⭐ **El sistema asigna el rack; la persona sólo cuenta** (`[ICR.M8b]`). Edgar: *«debemos asignar todo automáticamente para dejar lo menos posible al error humano»*. Al ir a conectarlo apareció que la cola de racks —757 líneas, su prueba de integración y su tabla **ya aplicada en prod**— **no tenía un solo endpoint**: cero consumidores en todo el repo y `inventory_count_rack_state` en **0 filas**. Se había construido el mecanismo y nunca se le abrió la puerta. Lo hecho: la cola pasa a leer las ubicaciones reales por **vista derivada** (`commercial.v_warehouse_racks` sobre `warehouse_bins`, `security_invoker`) — Yurécuaro entra con **56 racks** contra 0 del catálogo viejo, Padre Hidalgo con 93 contra 4, y `warehouse_aisles` no se toca; se escribe el controlador (5 endpoints) y se registra el servicio; y la pantalla **deja de elegir**: recibe su rack y «Terminé» cierra y trae el siguiente en un viaje. Eran **3 toques por rack × 56 = 168** sólo para decir dónde estás. Eso cierra **E10**. |
| 2026-11-30 | **Tres defectos encontrados construyendo, los tres silenciosos.** ⛔⛔ `[ICR.M8b]` la captura mandaba `capture_pass` **del folio** y no **del rack**: con doble conteo ciego la 2.ª vuelta de un rack habría caído en `count_1` y **pisado la 1.ª**, dejando un testigo donde deben ir dos y con un número plausible. ⭐⭐ `[ICR.M13]` **el aviso que Edgar pidió el 27-nov ya estaba construido y se tiraba en la frontera**: el servidor manda `capture_mode`, `other_captures` (rack y persona) y `previous_own_qty`, el sincronizador hacía `await post(...)` sin leer la respuesta y el contrato del frontend declaraba **8 campos de ~20**. Ahora se pinta, en ámbar y sin botón de acción: no hay nada que arreglar, se informa. ⛔ `[ICR.M14]` **nada acotaba la cantidad** — un código escaneado dentro del campo entraba como el conteo *y* dejaba ese producto sin contar. Tope de **1,000,000** en pantalla y en servidor: nueve veces el máximo histórico (**110,844**) y por debajo del **98.3 % de los códigos de barras**, que tienen 12 a 14 dígitos. Me pasó a mí el 28-nov (un `1212` en un folio de prueba de producción). |
| 2026-11-30 | **Auditoría de diseño del módulo completo** (agente, nivel C+B, sin pantalla viva — declarado; el informe completo y la ficha §3c quedan en el scratchpad). **12 hallazgos**, veredicto **veracidad 🔴 no pasa**. Arreglados hoy: `[ICR.M15]` **comparar los conteos ya no pide un clic** —`advancePass` llama a `computeDiscrepancies` al pasar a revisión; entre el 100 % y ese clic la pantalla publicaba «Discrepancias 0 · Valor en riesgo $0» sobre un inventario completo y sin comparar, y no se podía resolver ni una fila— y `[ICR.M16]` **«llevas N» sumaba las tres pasadas** mientras el resto del avance mide sólo la activa, así que al arrancar la Fase 2 se leía el marcador de la Fase 1 contra un avance en cero. Quedan abiertos, con su cifra: el **«valor en riesgo» publica sólo lo ya resuelto** (A10, decisión de Edgar porque cambia qué significa un KPI de dinero); **reescanear dentro del MISMO rack sigue pisando** y **11 de 24 capturas del histórico (46 %) pisaron a otra** —ahora al menos avisa—; la **barra de avance llega a 100 % con la mitad del trabajo** (cuenta sólo `count_1`, y 7 de 8 folios son de doble conteo); resolver discrepancias es **de una en una**; y cinco más de carga, contraste y retrabajo. |
