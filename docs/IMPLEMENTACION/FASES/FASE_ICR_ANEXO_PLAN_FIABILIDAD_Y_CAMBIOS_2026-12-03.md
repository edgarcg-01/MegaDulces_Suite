<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — 66 KB, 865 líneas, 16 secciones.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Buscá tu tema acá y leé sólo ese tramo: `sed -n 'DESDE,HASTAp' docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md`.
> Lo genera `npm run docs:indices` — no lo edites a mano.

| Desde | Hasta | KB | Sección |
|---:|---:|---:|---|
| 28 | 61 | 2 | ICR · Anexo · Se cuenta una vez y se mide qué tan bueno fue el conteo: el plan completo (2026-12-03) |
| 62 | 107 | 3 | 0. Lo que queremos y cómo está armado, en una página |
| 108 | 221 | 5 | 1. Antes contra ahora, con un ejemplo |
| 222 | 288 | 5 | 2. Por qué: lo que pasó en Yurécuaro |
| 289 | 447 | 9 | 3. Cómo funciona el sistema nuevo, paso a paso |
| 448 | 488 | 2 | 4. Cómo se ve el día del inventario |
| 489 | 561 | 4 | 5. El sistema nuevo simulado sobre Yurécuaro |
| 562 | 587 | 1 | 6. Qué se busca |
| 588 | 608 | 4 | 7. Decisiones |
| 609 | 709 | 12 | 8. Plan de construcción por tandas |
| 710 | 727 | 1 | 9. Lo mínimo para la siguiente sucursal |
| 728 | 745 | 1 | 10. Riesgos |
| 746 | 771 | 2 | 11. Lo que no se midió |
| 772 | 783 | 1 | 12. Opciones que se descartaron |
| 784 | 877 | 11 | 13. Requisitos y estándar de calidad: lo que el sistema tiene que cumplir y cómo se prueba |
| 878 | 893 | 4 | Bitácora |

<!-- INDICE-AUTO:FIN -->
# ICR · Anexo · Se cuenta una vez y se mide qué tan bueno fue el conteo: el plan completo (2026-12-03)

> **Qué es.** El plan para la siguiente sucursal con inventario total. Junta dos pedidos de Edgar del
> 2026-12-03:
>
> 1. *«El proceso del conteo doble no es contar todo el inventario nuevamente, sino generar un sistema
>    que nos diga la fiabilidad del primer conteo.»*
> 2. Los 11 cambios de proceso de la [auditoría del proceso](FASE_ICR_ANEXO_AUDITORIA_DE_PROCESO_2026-12-03.md) §6.
>
> **Para:** Edgar (las decisiones de §7) y el equipo de desarrollo (la construcción de §8).
>
> ✅ **Decidido por Edgar el 2026-12-03: la opción C** (D-F1), después de ver el ejemplo de §1.
>
> ⚠️ **Cruzado contra los requisitos y el estándar de calidad el mismo día (§13).** La primera versión
> no los cumplía. Lo más grave: **el número que decidía la firma no estaba definido**, y el panel de
> ejemplo marcaba ✓ con un límite inferior de 91.4 %, debajo de la meta de 92 %. Los 14 hallazgos están
> en §13.1 y ya están corregidos en el texto. La matriz de requisitos, con su prueba, está en §13.2.
>
> ✅ **Decidido por Edgar el mismo día (D-F8): el segundo conteo es una muestra estadística de todo lo que
> contó cada contador** (§3 paso 4). Y se midió la línea base contra la que se va a comparar: el último
> inventario de Kepler en PH (§2b).
>
> ⚠️ **Cruzado contra las fallas medidas el 2026-12-04** (anexo [por qué falló](FASE_ICR_ANEXO_POR_QUE_FALLO_Y_COMO_NO_VUELVE_2026-12-04.md)): 5 fallas de Yurécuaro no
> tenían pieza en este plan y 3 la tenían a medias. Lo más grave: nada impedía cerrar un anaquel con
> productos sin contar, publicar un renglón sin resolver como contado ni pasar a cero sin recuento. Las
> piezas G1–G8 y el banco de casos Q5 ya están en §8 y §9; las decisiones D-F10 a D-F12, en §7.
>
> ⛔ **Y el sistema no sólo falló en estructura** ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md), 2026-12-04): 101 hallazgos de código, teléfono,
> interfaces y pruebas que este plan no puede dar por arreglados sólo por cambiar el método. Su §7 dice qué va
> primero y su §8, cómo se verifica (V1–V7). Lo nuevo para este plan: **G9** a **G12** (§8, tanda 2) y las decisiones **D-F13** y **D-F14** (§7). Su §10 cruza
> además los defectos escritos antes en `inventario-fisico.md`: tres seguían abiertos cuando se contó y se repitieron.

---

## 0. Lo que queremos y cómo está armado, en una página

### Lo que queremos

1. **Contar una sola vez.** Nada de contar todo dos veces.
2. **Saber con un número si el inventario quedó bien, antes de firmarlo.** No firmar porque se terminó
   de contar, sino porque se midió que está bien.
3. **Que cada error se encuentre donde está** —el producto, el anaquel y la persona— **y se corrija ahí.**

### Cómo está armado

| Paso | Qué pasa | Quién |
|---|---|---|
| **0 · Prevenir** | La aplicación no deja anotar mal: renglón por anaquel, unidad de una lista, aviso de captura doble | El sistema |
| **1 · Contar** | Una sola vuelta, a ciegas, anaquel por anaquel | Contadores |
| **2 · Comparar** | El sistema compara **el total de cada producto** (todas sus ubicaciones) contra Kepler y reparte: aceptado, recontar, buscar, pasa a cero | El sistema |
| **3 · Recontar lo dudoso** | Lo que no coincide se recuenta a ciegas; deciden tres testigos (primer conteo, recuento, Kepler) | Gente de fuera |
| **4 · Muestra por contador** ⭐ | **El segundo conteo:** 13 renglones al azar de todo lo que contó cada persona, 13 más si sale un error. Más un barrido de anaqueles completos | Gente de fuera, a ciegas |
| **5 · Escalar** | Quien junta 2 errores se recuenta completo | El sistema reparte |
| **6 · Firmar** | Sólo si la **exactitud del inventario** llega a la meta (propuesta: al menos 95 %) | Capitán y supervisor |

### Dónde estamos (medido) y a dónde vamos (estimado)

| | Hoy | Con el sistema nuevo |
|---|---|---|
| Veces que se cuenta todo | 1 en Kepler (PH), 2 en la Suite (Yurécuaro) | 1, más lo dudoso y la muestra |
| Contado de menos, con prueba de venta | **al menos 13.6 %** (PH, Kepler) | **NO MEDIDO**: se mide con el primer inventario, con la misma prueba |
| Error del inventario firmado | **al menos 14 %** | **3 % a 9 %, estimado** (§5): de 36 % a 79 % menos error |
| Se sabe si quedó bien | No | Sí, con un número y su intervalo |
| Se sabe dónde y quién falló | No: Kepler guarda la suma, y el nombre a mano | Sí: renglón por anaquel y usuario por captura |

### Conclusión por ahora

- **Contar dos veces no da seguridad.** En Yurécuaro las dos vueltas coincidieron en dos de cada tres
  productos y la segunda se equivocó más. En PH ni siquiera hubo segunda vuelta.
- **Hoy se cuenta con mucho error y no se sabe dónde.** En PH, al menos uno de cada siete productos se
  contó de menos, sólo 7 de 120 hojas salen limpias y la bodega es lo peor.
- **La muestra por contador sirve, pero con el error de hoy no ahorra:** manda a recontar completo a casi
  todos. Lo demuestra rápido, y el ahorro llega cuando el error baja.
- **El orden es:** primero que no se pueda anotar mal, después contar una vez y validar, y firmar sólo si
  el número llega a la meta.
- **El plan tiene la forma correcta y no está probado.** La exactitud real sólo la da el ensayo, con un
  anaquel contado con calma como referencia.

---

## 1. Antes contra ahora, con un ejemplo

> Ejemplo teórico: una tienda de 10 productos, para ver la diferencia. Las personas se nombran por papel.

### La tienda

Tres columnas: lo que dice Kepler, lo que **de verdad** hay en el anaquel (nadie lo sabe: por eso se
cuenta) y lo que anotó la Contadora A.

| # | Producto | Kepler dice | De verdad hay | A anotó |
|---|---|---:|---:|---:|
| 1 | Gomitas | 24 | 24 | 24 |
| 2 | Paletas | 120 | 120 | 120 |
| 3 | Refresco | 36 | 36 | 36 |
| 4 | Cacahuates | 18 | 18 | 18 |
| 5 | **Chamoy** | 30 | **25** | **30** ← A se equivocó y Kepler también, con el mismo número |
| 6 | Chocolates | 48 | **30** (robo) | 30 |
| 7 | Chicles | 200 | 200 | **100** ← A contó una sola fila |
| 8 | Mazapán | 60 | 50 | **40** ← A se equivocó |
| 9 | Caramelos | −5 | 10 | 10 |
| 10 | Galletas | 12 | 12 (en bodega) | no lo encontró |

### Antes: contar todo dos veces

La Contadora A cuenta los 10. Después, el Contador B cuenta **otra vez los 10**, sin ver lo de A. B es otra
persona y trae sus propios errores:

| # | Producto | A | B | ¿Coinciden? | Qué pasó |
|---|---|---:|---:|---|---|
| 1 | Gomitas | 24 | **48** | No | B lo capturó dos veces (la app se recargó) |
| 2 | Paletas | 120 | **10** | No | B lo anotó en cajas, no en piezas |
| 3 | Refresco | 36 | 36 | Sí | |
| 4 | Cacahuates | 18 | 18 | Sí | |
| 5 | Chamoy | 30 | 25 | No | B acertó |
| 6 | Chocolates | 30 | 30 | Sí | |
| 7 | Chicles | 100 | 200 | No | B acertó |
| 8 | Mazapán | 40 | 50 | No | B acertó |
| 9 | Caramelos | 10 | 10 | Sí | |
| 10 | Galletas | — | — | — | Nadie lo encontró: a la lista de búsqueda |

Cinco desacuerdos, y **no se sabe quién tiene razón**: el supervisor cuenta los cinco por tercera vez.

- **Trabajo:** 10 + 10 + 5 = **25 conteos**, más la búsqueda.
- **Dos de los cinco desacuerdos los inventó B** (gomitas y paletas): trabajo para corregir errores que no
  existían.
- Al final **no hay un número** que diga qué tan bueno fue el conteo.

### Ahora: se cuenta una vez, y se mide

**Paso 1.** A cuenta los 10, una vez, sin ver a Kepler.

**Paso 2.** El sistema compara contra Kepler y reparte solo:

| Cajón | Productos | Por qué |
|---|---|---|
| ✅ **Aceptado** | Gomitas, Paletas, Refresco, Cacahuates, Chamoy | A y Kepler dicen lo mismo: dos testigos independientes |
| 🔁 **Recontar** | Chocolates, Chicles, Mazapán, Caramelos | A y Kepler no coinciden |
| 🔍 **Buscar** | Galletas | Kepler dice que hay y A no lo encontró |

**Paso 3.** B recuenta **sólo los 4** que no coincidieron. Deciden los tres testigos:

| Producto | A | B | Kepler | Decisión |
|---|---:|---:|---:|---|
| Chocolates | 30 | 30 | 48 | A y B coinciden: **faltan 18 de verdad**. Se pide la causa; va al ajuste |
| Chicles | 100 | 200 | 200 | B y Kepler coinciden: **A se equivocó**. Vale 200; un error a A |
| Mazapán | 40 | 50 | 60 | Los tres distintos: el supervisor cuenta **50**. Vale 50; otro error a A |
| Caramelos | 10 | 10 | −5 | A y B coinciden: **sobran 15 de verdad** |

El buscador encuentra las Galletas en la bodega: entran con esa ubicación.

**Paso 4.** La muestra revisa una parte de lo aceptado, **al azar**, por otra persona:

| Muestra | A | La revisión | Resultado |
|---|---:|---:|---|
| Paletas | 120 | 120 | ✅ Bien |
| **Chamoy** | 30 | **25** | ❌ **Encontró el error que nadie veía** |

A acumula errores (Chicles, Mazapán, Chamoy): **escala**, y se revisan **todos** sus aceptados (Gomitas,
Refresco, Cacahuates). Salen bien.

**Paso 5.** El sistema publica **dos números**, porque contestan dos preguntas distintas. En una tienda
real la muestra suma unos 300 renglones (13 o 26 por contador):

> **«El primer conteo acertó en 95 % (entre 91.9 % y 96.9 %).**
> **El inventario que se firma es exacto en 98.0 % (al menos 96.8 %). Se puede firmar el acta.»**

- El **primero** califica a la gente y al proceso: alimenta el escalamiento y el historial. Es un hecho
  pasado, así que recontar no lo cambia.
- El **segundo** es el que decide la firma. Cuenta lo que ya se verificó (recuentos, búsquedas, muestra)
  más lo aceptado que nadie revisó, estimado con la muestra. Recontar a una persona escalada lo sube.

Por debajo de la meta, **no deja firmar** hasta recontar lo que falla.

- **Trabajo:** 10 + 4 + 1 + 2 + 3 = **20 conteos**, más la búsqueda.
- **Los mismos errores reales encontrados**, incluido el Chamoy.
- **Cero errores inventados.**
- Al final **se sabe cuánto vale el conteo**, con un número.

### Lado a lado

| | Antes | Ahora |
|---|---|---|
| Quién cuenta todo | A **y** B | Sólo A |
| Qué se recuenta | Todo | Lo que no coincide con Kepler + una muestra al azar |
| Errores inventados por el segundo conteo | Sí (2 de 5) | No |
| Errores escondidos (como el Chamoy) | Se encuentran si B acierta | Los encuentra la muestra; si son muchos, se recuenta a la persona |
| Al final se sabe… | «A y B no coincidieron en tanto» | «El primer conteo acertó en X %; el inventario firmado es exacto en Y %» |
| Trabajo | 25 conteos | 20 conteos |

⚠️ **Lo que el sistema nuevo no hace:** no revisa uno por uno todo lo aceptado. Revisa una muestra y con
ella **mide** cuántos errores se esconden ahí; si son muchos, recuenta.

---

## 2. Por qué: lo que pasó en Yurécuaro

Medido sobre el folio `INV-2026-00023` (2-dic), en sólo lectura, el 2026-12-03. Es el único inventario de
la Suite con dos vueltas ciegas completas.

1. **Las dos vueltas coincidieron en 66.8 %** de los productos (968 de 1,449). Contar todo dos veces costó
   4,779 capturas y dejó dos lecturas que discrepan en un tercio.
2. **La segunda vuelta fue peor que la primera.** En los desacuerdos, la 1.ª coincidió con Kepler 165 veces
   y la 2.ª sólo 81: justo lo de las gomitas y las paletas del ejemplo.
3. **Dos de cada tres desacuerdos no fueron errores de contar:**

   | Causa | % de los desacuerdos | Se arregla con |
   |---|---:|---|
   | Lo encontraron en anaqueles distintos | 34.5 % | Comparar producto × anaquel |
   | Unidad distinta entre vueltas | 15.4 % | Unidad de lista cerrada |
   | Captura doble por las recargas | 13.3 % | Aviso de recaptura |
   | Error de contar | ~37 % | Recuento |

4. **Kepler sí sirve de testigo, porque el conteo es ciego.** Cuando el primer conteo coincidió con Kepler,
   la otra vuelta discrepó en 19.9 % de los productos; cuando no coincidió, en 51.0 %.
5. **Hoy los errores están repartidos en casi todos los anaqueles** (40 de 47 por encima de 15 %). Por eso
   la muestra **no** reemplaza al filtro de Kepler: va detrás de él, para medir.

### 2b. La línea base: el último inventario de Kepler en PH (11-sep-2026)

Medido en sólo lectura el 2026-12-03 con
[`kepler-inventario-fisico.js`](../../../database/scripts/icr/kepler-inventario-fisico.js) (sucursal y fecha como
argumentos). Es el «antes» contra el que se compara el sistema nuevo.

**Qué guarda Kepler de un inventario físico:**

| Documento | Qué es | Qué trae |
|---|---|---|
| **N-A-44 · Pre-captura** | Una **hoja** | Cabecera: folio (`NA4401-…`), ubicación escrita a mano en «Referencia» (`c11`: T01–T07, B01–B18, «TAPANCO 3», «GLOBO»…), quién contó escrito a mano en «Comentarios» (`c24`), hora (`c69`), estado (`c43`: N abierta, F ya sumada, C cancelada). Renglón: artículo, cantidad, unidad, precio, importe, factor y la ubicación otra vez (`c28`) |
| **N-A-45 · Captura** | El **acta** | La **suma** de las hojas por producto (en PH, idéntica en los 2,861 productos) |
| **N-A-30 / N-D-30** | Los **ajustes** | Sobrante y faltante por producto contra lo que decía Kepler |

**Lo que no guarda:** quién escaneó cada renglón ni a qué hora, un segundo conteo o recuento, lo que decía
Kepler en el momento, ni el anaquel dentro del pasillo. El menú tiene «Inventario a CERO», pero el 11 de
septiembre no se usó: lo que no se contó conservó su existencia.

**Lo que mostró PH:**

1. **Un solo conteo.** 120 hojas (y 1 cancelada). En las 23 ubicaciones con dos o más hojas, los equipos
   **se repartieron** la ubicación: sólo 101 de 4,014 productos se repiten entre hojas de la misma ubicación.
   No hubo segundo conteo ni duplicación al sumar.
2. **Contra Kepler, 77 % de los productos se ajustó** (exactitud 23 %). Con la tolerancia de D-F2, el filtro de
   Kepler aceptaría 44 % (Yurécuaro: 48 %). ⚠️ **Esto no mide el conteo:** el almacén principal de PH (Padre
   Hidalgo) **nunca tuvo carga inicial en Kepler**. Su kárdex arranca el 27-jun sin existencia de partida (sólo
   la ruta `01-006` se cargó, el 26-jun), y el 11-sep fue su **primer** inventario en Kepler. Lo que Kepler
   «decía» era la suma de movimientos sin punto de partida. **Kepler no fue un testigo válido para este
   inventario**; en el siguiente de PH ya lo será, porque arranca de lo contado el 11-sep.
3. **El testigo independiente: lo vendido después** (no depende del libro de Kepler: parte de lo contado). Si del 12-sep en adelante salió más de lo contado antes de
   que entrara mercancía, la mercancía existía y se contó de menos. **388 productos (13.6 %)**. Es un **piso**:
   no ve lo contado de más ni lo que no se vendió. Entre lo que coincidió con Kepler fue 6.4 %; entre lo
   ajustado, 15.7 %. Kepler sirve de testigo, pero no es perfecto: es la misma proporción que en Yurécuaro.
4. **Por hoja:** sólo **7 de 120** sin ningún producto contado de menos; en las hojas donde se puede atribuir,
   la mitad tiene 11 % o más y la peor, 38 %. **La bodega, 22 %**; la tienda, de 10 % a 25 % según el pasillo.
5. **No se puede saber dónde ni quién falló.** 1,505 productos (53 %) están en más de una hoja y Kepler sólo
   guarda la suma. Los contadores se escribieron de 54 formas distintas, y 9 hojas no tienen nombre.

⚠️ Edgar recuerda del sistema anterior 60 hojas de 45 renglones con 20 sin errores. **Los datos de PH no lo
reproducen** (7 limpias de 120). Puede ser otro inventario, otra forma de contar los errores (por ejemplo,
contra un recuento del supervisor) o un recuento que no vio estos errores. No se decide sin las hojas.

---

## 3. Cómo funciona el sistema nuevo, paso a paso

### Paso 0 · Prevenir en la captura

Lo que en Yurécuaro fue dos de cada tres desacuerdos se evita antes de contar:

| Defecto | Cómo se evita |
|---|---|
| Producto en dos anaqueles | Cada renglón es **producto × anaquel**; el total del producto se suma solo |
| Unidad distinta | Unidad de **lista cerrada** (las presentaciones de Kepler); sin factor, no se puede anotar en esa unidad |
| Captura doble | Candado de recarga (ya existe) + aviso «ya anotaste 24 aquí, ¿sumar o era el mismo?» |

### Paso 1 · Una sola vuelta, a ciegas

Cada contador recibe su anaquel de la cola, como hoy. **No hay segunda vuelta.**

### Paso 2 · Al cerrar un anaquel, el sistema reparte

| Cajón | Regla | Qué pasa |
|---|---|---|
| ✅ **Aceptado** | Coincide con Kepler (±2 % o 1 pieza, D-F2) | Queda, sujeto a la muestra |
| 🔁 **Recontar** | No coincide | A la cola de **otra persona**, sólo ese renglón |
| 🔁 **Sobrante por verificar** | Kepler en 0 o negativo y se encontró algo | Igual que recontar |
| 🔍 **Buscar** | Kepler tiene y no se encontró | Lista con «dónde buscar» (otras ubicaciones del mapa, último traspaso, última venta) |
| ⚪ **Pasa a cero solo** | Kepler en 0 o negativo y no hay nada | Se ajusta a cero sin trabajo humano |

⭐ El recuento empieza **mientras otros siguen contando**: un anaquel cerrado manda sus renglones a la cola.

⛔ **Se compara el total del producto, no el anaquel.** Kepler sabe cuánto hay en la sucursal, no en cada
anaquel. Si las gomitas están en A (10) y en B (14) y Kepler dice 24, comparar A solo da una diferencia
falsa. En PH, **53 % de los productos estaba en más de una hoja**. Cada vez que se cierra un anaquel con ese
producto, el sistema vuelve a sumar:

| Lo contado hasta ahora contra Kepler | Qué pasa | Por qué |
|---|---|---|
| **Menos** | ⏳ «Esperando otras ubicaciones»: ni se recuenta ni se busca todavía | Lo que falta puede estar en un anaquel sin cerrar |
| **Igual** | 🟢 Aceptado, **provisional** | Si aparece más en otro anaquel, pasa solo a «sobra» |
| **Más** | 🔁 A recontar **ya**, en los anaqueles donde se contó | Contar más anaqueles sólo puede subirlo: el sobrante no desaparece |

Lo que va en «menos» se decide cuando ya no puede aparecer más: al cerrarse los anaqueles donde ese
producto suele estar, si la sucursal tiene mapa de ubicaciones (hoy 2 de 8), o al cerrarse todo el
inventario, si no lo tiene. Por eso, sin mapa, el recuento de faltantes empieza más tarde. El supervisor ve
cuántos productos esperan, pero no tiene que hacer nada.

### Paso 3 · Tres testigos deciden lo recontado

| Primer conteo | Recuento | Kepler | Decisión | ¿Error de quien contó primero? |
|---|---|---|---|---|
| X | **X** | Y | Diferencia **real**: vale X, se pide la causa | No |
| X | **Y** | Y | El primero estaba mal: vale Y | **Sí** |
| X | Z | Y | Tercer conteo del supervisor; manda la mayoría | Según lo que dé |

⛔ **El recuento es ciego, igual que el primer conteo.** Quien recuenta recibe el producto y el anaquel, y
**no ve** lo que anotó el primero ni lo que dice Kepler. Si los ve, los tres testigos se vuelven uno: el
que recuenta tiende a encontrar el número que le enseñaron. El tercer conteo le llega al supervisor como
una tarea ya asignada, con la misma regla. Él no elige qué contar: resuelve la diferencia.

### Paso 4 · La muestra por contador: el segundo conteo

✅ **Decidido por Edgar (D-F8):** el segundo conteo es una **muestra estadística de todo lo que contó cada
contador**, no un conteo completo. Reemplaza a la muestra separada de 300 aceptados y al filtro de 10 + 10
de la versión anterior.

**La regla, 13 + 13** (D-F6):

1. Al terminar su trabajo, el sistema sortea **13** de sus renglones, de **todo** lo que contó: aceptados,
   recontados, en cero o en anaqueles vacíos.
2. **0 errores** → aprobado.
3. **1 error** → se sortean **13 más**; si no sale otro, aprobado.
4. **2 errores o más** → se recuenta **todo lo suyo** (paso 5). Se corta en cuanto aparece el segundo: en
   una hoja mala sale en 4 a 8 revisiones.
5. Quien contó **26 renglones o menos** se recuenta completo: la muestra ya sería todo.

«Error» es salirse de la tolerancia (D-F2), y la unidad equivocada también cuenta. Si un renglón sorteado ya
iba a recuento por Kepler, **ese mismo recuento cuenta para la muestra**, sin trabajo extra.

**Qué tan bien separa**, con un contador de 50 renglones (la mediana de Yurécuaro):

| Si se equivoca en… | Lo aprueba |
|---:|---:|
| 3 % | 80 de cada 100 veces |
| 5 % | 58 |
| 10 % | 27 |
| 15 % | 8 |
| 20 % | 4 |

⚠️ **Separa, no mide.** Con lotes de ~50 renglones, darle a cada persona un porcentaje con ±5 puntos exigiría
revisar más de la mitad de su trabajo. El panel dice «aprobado» o «a recuento», nunca «acierta en X %».

**El número del folio sale de la suma de las muestras.** Con 28 contadores y ~15 revisiones cada uno son
~400 renglones, sorteados al azar dentro de cada persona: alcanzan para el número del folio con unos ±2 puntos.
Ya no hace falta una muestra aparte.

- **Se sortea con semilla registrada**, mientras se cuenta: la persona que termina recibe su revisión mientras
  los demás siguen contando. Nadie la elige.
- La muestra la cuenta **alguien de fuera de la sucursal**, nunca quien contó (D-F5), y **a ciegas**:
  no ve el primer conteo ni Kepler.
- **El filtro de Kepler se conserva** (D-F9, propuesta). La muestra califica a la persona, pero los errores de
  un contador aprobado se quedan: uno con 3 % de error deja 1 o 2 renglones mal que nadie vio. Lo que no
  coincide con Kepler se recuenta de todos modos.
- **Por anaquel no se publica un porcentaje.** Con unos 5 renglones por anaquel, ni 5 de 5 bien permiten decir
  más que «acierta en más de 57 %». El anaquel se recuenta completo si junta 2 errores (paso 5), y nada más.

**Cuánto se recontaría en total** (Yurécuaro, 28 contadores de 16 a 143 renglones,
[`muestra-por-contador.js`](../../../database/scripts/icr/muestra-por-contador.js)):

| Si todos se equivocan en… | Se recuenta | Personas recontadas completas |
|---:|---:|---:|
| 21 % (Yurécuaro como se contó, contra la 2.ª vuelta) | 97 % del folio | 27 de 28 |
| 10 % | 79 % | 21 de 28 |
| 7 % (Yurécuaro sin los defectos de captura) | 66 % | 16 de 28 |
| 3 % | 37 % | 4 de 28 |

**Con el error de hoy, la muestra manda a recontar a casi todos**, y queda igual que el doble conteo. **El
ahorro depende de bajar el error**, empezando por el paso 0 y por la bodega (§2b). Aun así, la muestra
demuestra rápido quién cuenta bien.
- **Barrido de completitud.** La muestra de arriba revisa que **lo anotado** esté bien (de la captura al
  anaquel), no que **lo que hay** esté anotado (del anaquel a la captura). Por eso, en 1 de cada 10
  anaqueles cerrados, sorteados con la misma semilla, otra persona escanea todo lo que ve. Lo que no
  esté en la captura es un error de completitud. En Yurécuaro, la 1.ª vuelta se brincó 51 productos que
  sí estaban: «Buscar» atrapa 48, pero **3 (14.3 unidades) habrían pasado a cero solos**, porque Kepler
  no los tenía.

Con la suma de las muestras (300 a 400 renglones) y 95 % de acierto, el intervalo del folio queda así:

| Muestra del folio | Intervalo si acierta 95 % |
|---:|---|
| 100 | 88.8 %–97.8 % |
| 200 | 91.0 %–97.3 % |
| **300** | **91.9 %–96.9 %** |
| 400 | 92.4 %–96.7 % |

### Paso 5 · Escalamiento

| Quién falla | Qué pasa |
|---|---|
| Una **persona** (2+ errores en su muestra) | **Todo** lo que contó se recuenta; queda en su historial para el siguiente inventario |
| Un **anaquel** (2+ errores entre muestra y recuentos de distintas personas) | Se recuenta completo |

### Paso 6 · El acta sólo se firma si…

1. Todos los anaqueles están cerrados.
2. Recuentos, búsquedas y terceros conteos están resueltos.
3. **La exactitud del inventario que se firma** (límite inferior) llega a la meta (D-F3, propuesta 95 %).
   Se calcula así: lo verificado (recontado, buscado o revisado en la muestra) cuenta como verificado, y
   lo aceptado que nadie revisó carga el error estimado con la muestra (su límite pesimista). El
   universo son los renglones con algo contado o con existencia en Kepler: los que pasan a cero solos
   quedan fuera y se declaran aparte.
4. Ninguna persona escalada tiene recuento pendiente.
5. El barrido de completitud está hecho y lo que encontró está resuelto.

Lo que **no se midió** (muestra o barrido incompletos) **no deja firmar**.

⭐ **Por qué la firma no se decide con la fiabilidad del primer conteo.** Ese número es un hecho
pasado: recontar a una persona escalada corrige su inventario, pero no cambia lo bien o mal que contó.
Una compuerta sobre él no se podría abrir recontando, que es justo lo que el paso 5 ordena hacer.

---

## 4. Cómo se ve el día del inventario

> Guion a la escala de Yurécuaro (~2,300 productos, 57 anaqueles, 28 personas). Las horas son ilustrativas:
> el ritmo real se mide en el ensayo (R6).

| Cuándo | Qué pasa | Quién |
|---|---|---|
| **Una semana antes** | Ensayo de piso con la versión que se va a usar; su commit queda en el acta (R1, R6) | Desarrollo + 10 personas del equipo |
| **El día anterior** | El sistema verifica cuentas, permisos y catálogo en cada teléfono; se congelan los despliegues (R9, R10) | Capitán |
| **Hora 0** | Corte: la foto de Kepler | Sistema |
| **0:00–3:15** | Vuelta única, a ciegas | ~20 contadores |
| **Desde 0:30** | Recuento de los anaqueles ya cerrados, a la par | ~5 recontadores de fuera |
| **Desde 1:00** | Búsqueda de lo no encontrado | 2 buscadores |
| **Desde 0:30** | Muestra del folio y barrido de completitud: se sortean a medida que se cierran anaqueles | Recontadores |
| **Al terminar cada persona** | Su muestra (13, o 26) | Recontadores |
| **3:15–4:00** | Escalados, terceros conteos y lo que falte de la muestra | Recontadores + supervisores |
| **4:00** | El panel dice «Para firmar falta: nada» → firma | Capitán + supervisor |
| **Antes de abrir al día siguiente** | Ajuste a Kepler con la fecha del corte (R7) | Contraloría aprueba |

**El panel del supervisor** mientras se cierra:

```
Inventario que se firma    exacto en 97.9 %   (al menos 96.6 %)    meta: al menos 95 %   cumple
Primer conteo              acertó en 94.6 %   (entre 91.4 y 96.6 %)   suma de las muestras: 296
Completitud                barrido 5 de 6 anaqueles · 1 producto encontrado sin anotar (resuelto)
Personas (muestra 13+13)   24 aprobadas · 1 a recuento (D: 31 de 85) · 1 con 26 o menos: completa
Anaqueles                  55 de 57 aceptados · 2 en recuento completo (TA04, BB02)
Para firmar falta          4 de muestra · 1 barrido · recuento de D · 2 anaqueles
```

- **«Cumple» sólo aparece cuando el límite inferior llega a la meta.** Mientras falte muestra, la línea
  dice «muestra incompleta: 296 de 300». No muestra un porcentaje provisional con la palabra «cumple».
- Sin color salvo lo que está mal (estándar §3.10). Cada renglón de «Para firmar falta» abre la lista de
  lo que falta (estándar §2.5 y §3.4).

En el acta y en el informe para Dirección y Prevención queda: *«Inventario firmado exacto en 97.9 % (al menos
96.6 %). Primer conteo: acertó en 94.6 % (91.4–96.6 %), muestra de 296 (13 + 13 por contador); 1 persona a recuento; barrido de 6
anaqueles»*.

---

## 5. El sistema nuevo simulado sobre Yurécuaro

Se tomó la 1.ª vuelta como «el conteo único» y **la 2.ª como si fuera la revisión**. ⚠️ Esa revisión es
**peor** que una real (la 2.ª vuelta se equivocó más que la 1.ª), así que esto es el **peor caso**.

**Cómo se habría repartido el folio:**

| Cajón | Productos | % |
|---|---:|---:|
| Aceptado | 1,114 | 48 % |
| Recontar | 449 | 19 % |
| Sobrante por verificar | 46 | 2 % |
| Buscar | 464 | 20 % |
| Pasa a cero solo | 246 | 11 % |

**Qué habrían decidido los tres testigos** (411 recontados): 166 diferencias reales (40 %), 77 errores del
primer conteo (19 %), ~168 a tercer conteo (41 %).

**¿Se habría podido firmar?**

| | Primer conteo (en lo aceptado) | Inventario que se firma, con la muestra de 300 | ¿Firma con meta 95 %? |
|---|---|---|---|
| **Como se contó** | 77.7 % | 91.3 % (al menos 89.2 %) | **No**, y es lo correcto: quedan ~180 errores sin ver |
| **Con el paso 0** (sin los tres defectos) | 92.6 % | **97.1 %** (al menos 95.7 %) | **Sí** |

⚠️ **Corrección del 2026-12-03 (§13.1, H3).** La versión anterior ponía la meta sobre el primer conteo
(límite inferior ≥ 92 %) y decía que con el paso 0 quedaba «justo en el límite». Era falso. Con una
muestra de 300, ese criterio exige observar al menos **286 aciertos (95.3 %)**. Un conteo que de verdad
acierta en 92.6 % firmaría **4 de cada 100 veces**, y uno de 94 %, 20 de cada 100. Una compuerta que casi
nunca abre se aprende a saltar (estándar, «la ley del instrumento»).

**Cuánto trabajo:**

| | Antes (2-dic) | Ahora |
|---|---:|---:|
| Segunda pasada | 2,319 productos contados otra vez + terceros conteos | ~495 recuentos + ~464 búsquedas + ~170 terceros + ~300 de muestra ≈ **1,430 tareas** |
| Ahorro | — | **~38 %** en el primer inventario |

⚠️ **Esta cuenta es de antes de D-F8** (muestra de 300 y filtro de 10 + 10). Con la muestra por contador, el
trabajo depende de cuántos se mandan a recuento completo: con el error de Yurécuaro serían casi todos (paso 4),
y el ahorro desaparece hasta que baje el error. Se vuelve a calcular con el ensayo.

La ganancia grande del primer inventario **no es el ahorro**: es saber cuánto vale el conteo y llevar el
esfuerzo a donde está la diferencia. **Del segundo inventario en adelante** Kepler llega cuadrado y casi
todo cae en «aceptado» (NO MEDIDO: se mide con ese folio).

Instrumentos, en sólo lectura y con el folio como argumento:
[`fiabilidad-vueltas.js`](../../../database/scripts/icr/fiabilidad-vueltas.js) ·
[`fiabilidad-desacuerdos.js`](../../../database/scripts/icr/fiabilidad-desacuerdos.js) ·
[`fiabilidad-opcion-c.js`](../../../database/scripts/icr/fiabilidad-opcion-c.js) ·
[`muestra-por-contador.js`](../../../database/scripts/icr/muestra-por-contador.js) ·
[`kepler-inventario-fisico.js`](../../../database/scripts/icr/kepler-inventario-fisico.js).

### ¿Cuánto mejora respecto a Kepler?

**Estimado, no medido:** el error del inventario firmado bajaría de **al menos 14 %** (Kepler, PH, medido con lo
vendido después) a **entre 3 % y 9 %** (sistema nuevo, simulado sobre Yurécuaro): **de 36 % a 79 % menos
error**. La exactitud pasaría de 86 % como mucho a entre 91 % y 97 %.

No es una estadística todavía, por tres razones:
1. **Instrumentos distintos.** La cifra de Kepler sólo ve lo contado de menos, así que el error real de Kepler es
   mayor y la mejora real probablemente también. La del sistema nuevo sale de cuánto coincidieron las dos
   vueltas y supone que el recuento queda bien.
2. **Sucursales distintas:** PH contra Yurécuaro.
3. **El sistema nuevo no ha contado ningún inventario.**

**Cómo se vuelve un número firme:** al primer inventario con el sistema nuevo se le aplica **la misma prueba**
que a PH (lo vendido en los 2 a 3 meses siguientes) y se compara con el último inventario de Kepler **de la
misma sucursal**, medido igual. Con ~2,800 productos, cada cifra queda en ±1.3 puntos: una diferencia de 14 % a
9 % ya se distingue sin duda.

---

## 6. Qué se busca

```
OBJETIVO: se cuenta una vez; el segundo conteo es DIRIGIDO; el sistema publica qué tan bien acertó el
          primer conteo (por folio y anaquel, con su intervalo) y firma sólo si el inventario
          resultante es exacto.
MÉTRICAS: (a) tareas de la segunda pasada / productos del folio
              HOY 100 % + terceros conteos → META ≤ 65 % en el 1.er inventario de la sucursal, ≤ 35 % en el 2.º
          (b) exactitud del inventario que se firma (límite inferior)
              HOY NO MEDIDA (89.2 % en la simulación) → META ≥ 95 % (D-F3)
          (c) desacuerdos por defecto del sistema (anaquel + unidad + doble)
              HOY 63 % de los desacuerdos → META < 10 %
          (d) completitud: productos que estaban y no se anotaron, por cada 100 anaqueles barridos
              HOY NO MEDIDA (51 de 2,319 que la 1.ª vuelta se brincó en Yurécuaro) → META: se publica
              y se fija con el ensayo
          (e) contado de menos con prueba de venta (lo vendido antes de la siguiente entrada superó lo contado)
              HOY 13.6 % (PH, Kepler, 11-sep) → META ≤ 5 %, medido 60 a 90 días después, con la misma prueba
          Diagnóstico, no meta: el primer conteo acertó en (77.7 % en la simulación).
          (a)–(d) se miden con los scripts de §5 sobre el folio; (e), con kepler-inventario-fisico.js o su
          equivalente sobre el folio de la Suite.
DUEÑO:    <por fijar — Edgar>
CIERRE:   la siguiente sucursal con inventario total — FECHA <por fijar — Edgar>
```

---

## 7. Decisiones

| # | Decisión | Estado |
|---|---|---|
| **D-F1** | Cómo se hace el segundo conteo | ✅ **Opción C** — Edgar, 2026-12-03 |
| **D-F2** | Tolerancia de «coincide con Kepler» | ✅ **±2 % o 1 pieza; granel ±1 % por peso** — Edgar, 2026-12-04. Era la propuesta: ±2 % o 1 pieza; granel por peso ±1 %. |
| **D-F3** | Meta para firmar el acta | ✅ **exactitud del inventario, límite inferior ≥ 95 %** — Edgar, 2026-12-04. Era la propuesta: **exactitud del inventario que se firma, límite inferior ≥ 95 %**. Con la simulación de Yurécuaro, «como se contó» no firma (89.2 %) y «con el paso 0» sí (95.7 %): separa los dos casos. *Reemplaza a la propuesta anterior (primer conteo ≥ 92 %), que no se podía abrir recontando (§13.1, H1 y H3).* |
| **D-F4** | Tamaño de la muestra del folio | **Ya no es una muestra aparte:** el número del folio sale de la suma de las muestras por contador (~300 a 400 renglones). *Antes: 300 con peso por valor* |
| **D-F5** | Quién recuenta y revisa | Gente de fuera de la sucursal; nunca quien contó (ya decidido, K7) |
| **D-F6** | Muestra por persona | ✅ **13 + 13; bueno hasta 3 %, a recuento desde 15 %; se calibra en el ensayo** — Edgar, 2026-12-04. Era la propuesta: **13 + 13**, con un contador bueno de hasta **3 %** de error y uno a recontar desde **15 %**. Se confirma en el ensayo. *Antes: 10 + 10* |
| **D-F7** | Dueño de la fase y fecha de la siguiente sucursal | ✅ **Edgar y Claude; ensayo lun 2026-12-07 e «Inventario 13+13» mar 2026-12-08 en La Piedad Abastos** — Edgar, 2026-12-04 (corregida el mismo día: primero se escribió enero por error) |
| **D-F8** | ¿Qué es el segundo conteo? | ✅ **Una muestra estadística de todo lo que contó cada contador** — Edgar, 2026-12-03 |
| **D-F10** | Qué hace la regla de alto temprano: 4 o más de los primeros 5 contadores van a recuento completo ([por qué falló](FASE_ICR_ANEXO_POR_QUE_FALLO_Y_COMO_NO_VUELVE_2026-12-04.md) §5.3) | ✅ **pausar 15 min la asignación y repasar los 3 errores más frecuentes** — Edgar, 2026-12-04. Era la propuesta: pausar 15 min la asignación de anaqueles nuevos, repasar los 3 errores más frecuentes y seguir. |
| **D-F11** | ¿El cierre del anaquel se niega? (G1). **Revisada el 4-dic** por lo que dijo Edgar: los productos de cada anaquel cambian ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §10.7) | ✅ **se niega por estructura; el mapa, lista de un toque** — Edgar, 2026-12-04. Era la propuesta: **se niega por estructura** (cada nivel con captura o «vacío»); el mapa es una lista de un toque («lo conté» / «no está aquí») que no pasa nada a cero y que el conteo reescribe. |
| **D-F12** | ¿Se puede forzar un cierre o una firma? (G5) | ✅ **sí, con motivo y marca en cada renglón** — Edgar, 2026-12-04. Era la propuesta: **sí, con motivo y marca en cada renglón**. |
| **D-F13** | ¿Un defecto escrito y abierto sobre el camino de captura impide abrir un folio real? ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §10.5) | ✅ **sí; el folio real sólo se abre con la firma de Edgar** — Edgar, 2026-12-04. Era la propuesta: **sí**; al abrir, el sistema lista los items abiertos y pide la firma de Edgar con la lista a la vista. Hoy: `[ICR.M5]`, `[ICR.M18]`, `[ICR.M19]`. |
| **D-F14** | ¿Cómo se reparte el final? ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §10.6) | ✅ **Por niveles; nunca el mismo nivel a dos personas** — Edgar, 2026-12-04. *Se proponía partir el nivel por producto* |
| **D-F9** | ¿Se conserva el filtro de Kepler al lado de la muestra? | ✅ **sí, se conserva** — Edgar, 2026-12-04. Era la propuesta: **sí**. La muestra califica a la persona pero no corrige los errores de quien aprueba; Kepler los atrapa sin costo (en PH, lo que coincidió con Kepler trae 2.5 veces menos error). |

---

## 8. Plan de construcción por tandas

**Reglas** (las que en Yurécuaro no se cumplieron, auditoría §3):

- Una tanda no empieza hasta que la anterior pasó su compuerta. En paralelo, sólo lo que no comparte archivo.
- Lo nuevo **no entra a `inventory-count.service.ts`**: nace en su propio archivo.
- Cada item cierra con prueba contra base real y su prueba negativa; lo que escribe, con el payload de la
  pantalla (regla 13).
- Tamaño: **S** horas · **M** 1–2 días · **L** 3 días o más.

### Tanda 0 · Las reglas del proceso

| Id | Qué | Tamaño | Terminado cuando |
|---|---|---|---|
| **R1** | El acta de apertura anota el commit ensayado; abrir un inventario total con otro commit da 409 | S | Prueba con otro commit: 409 |
| **R9** | No se despliega con un inventario total en conteo, salvo marca `--arreglo-de-conteo` | S | Con folio vivo no despliega; con la marca, sí |
| **R10** | Un día antes se verifican cuentas, permisos (por rol, persona y folio) y catálogo en el teléfono; la apertura lo exige | M | La apertura falla con alguien sin verificar |
| **R11** | Cada decisión con su firmante; cada integración cita a su verificador | S | Revisión de la bitácora |
| **Q1** | Cada item de este anexo entra al tracker con su código (`[ICR.F1]`, `[ICR.R3a]`…), y la opción C va a un ADR (regla 19) | S | `grep` de los códigos en el tracker; ADR con número |
| **Q2** | La fase entra a 🔨 sólo con dueño y fecha (D-F7; método §3.0b) | S | `caducidad.js` la sostiene |
| **Q5** | Banco de casos de Yurécuaro como pruebas de regresión ([por qué falló](FASE_ICR_ANEXO_POR_QUE_FALLO_Y_COMO_NO_VUELVE_2026-12-04.md) §3): BB02, 42037/BC01, 17084, 285 contra 21, los 415 a cero, el acta forzada, los 77 dobles | M | Una prueba por caso, cada una rota a propósito una vez; corre antes de cada soltada del módulo |

### Tanda 1 · El dato (C0)

| Id | Qué | Tamaño | Terminado cuando |
|---|---|---|---|
| **R3a** | Renglón **producto × anaquel**; el total por producto se suma solo | L | Sobre Yurécuaro, los 166 «en anaqueles distintos» dejan de ser desacuerdo. ⛔ Cambia el grano de `inventory_count_items`: se recorren **todos** los caminos que insertan ahí (regla 14) y la migración no exige nada que la API desplegada no mande |
| **R3b** | Cantidad con unidad de lista cerrada y su factor | M | `check:unidades` verde; los 74 «unidad distinta» no se podrían anotar |
| **R3c** | Costo congelado al corte en cada renglón | S | El valor de los desacuerdos deja de ser NO MEDIDO |
| **R3d** | Kepler, el testigo: la existencia al corte (`expected_qty`) arbitrada contra el kárdex de la sucursal a la misma hora (regla 10, ADR-059) | M | Sobre Yurécuaro, la diferencia entre los dos por producto se publica. Si no cuadra, se declara y el reparto usa el kárdex |
| **G2** | Un cero no se teclea: «aquí no hay» es un botón con firma | S | El 17084 en TB05 (`0 KG`) se rechaza y ofrece «aquí no hay» |
| **G3** ⭐⭐ | Una sola definición de «lo contado» en `libs/`, que sólo vale lo resuelto; reemplaza los 4 `COALESCE(final_qty, count_3, count_2, count_1)`; en el ajuste a Kepler es bloqueante | M | El lote de Yurécuaro no trae ninguno de los 395 en desacuerdo; `grep` del `COALESCE` fuera del primitivo da 0 |
| **G8** | Antes de abrir, ¿Kepler sirve de testigo? Carga inicial (`analytics.v_branch_erp_cutover`) o inventario anterior | S | PH al 11-sep: «sin punto de partida»; PH hoy: «parte del 11-sep» |
| **F0** | Tabla de la muestra y del barrido (renglón, quién contó, quién revisó, resultado, motivo, semilla, probabilidad de entrar) con `tenant_id`, campos de auditoría y RLS (regla 18). Vista con los **dos números** de §3 paso 6, por folio, anaquel y persona | M | La vista reproduce §5 sobre Yurécuaro, incluidos 89.2 % y 95.7 % |

### Tanda 2 · Las reglas (C1)

| Id | Qué | Tamaño | Terminado cuando |
|---|---|---|---|
| **R2** | Los estados del folio en un solo archivo; el estado `recount` reemplaza a la «vuelta 2» | M | Ningún cambio de estado fuera del archivo; una prueba recorre todas las transiciones |
| **R5** | Cada tipo de folio es una política (tolerancias, muestra, cuadre a cero); el folio de prueba pasa a un **almacén de práctica** | M | Las ~67 referencias al folio de prueba fuera de la política bajan a 0 |
| **F1** | Reparto en cajones al cerrar el anaquel (paso 2) | M | Reproduce el reparto de §5 |
| **F2** | Los tres testigos (paso 3), con recuento ciego | S | Los tres casos con prueba; el tercer conteo nace solo. **Prueba negativa:** la tarea de recuento que recibe el teléfono no trae ni el primer conteo ni Kepler |
| **F3** | La muestra por contador (paso 4, D-F8): 13 + 13 sobre todo lo que contó cada persona, sorteada con semilla al terminar ella; corte al segundo error; el número del folio sale de la suma | M | Misma semilla, misma muestra. Un contador sembrado con 20 % de error va a recuento; uno con 0 %, aprobado. La aprobación por tasa reproduce la tabla del paso 4 |
| **F11** | El reparto compara el **total del producto** en todas sus ubicaciones; «esperando otras ubicaciones» mientras falte (paso 2) | M | Un producto en dos anaqueles, con el primero cerrado, no va a recuento; con los dos cerrados y la suma bien, se acepta |
| **F4** | El escalamiento (paso 5) | S | Un contador con errores sembrados escala; uno limpio no |
| **F5** | La firma del acta (paso 6), con sus cinco condiciones y sobre la exactitud del inventario | S | Se rompe a propósito cada condición una vez: no firma. Con la muestra incompleta, el panel dice «muestra incompleta», nunca «cumple» |
| **F10** | El barrido de completitud (paso 4): 1 de cada 10 anaqueles cerrados, sorteado | S | Un producto sembrado sin anotar aparece como error de completitud |
| **G1** | El cierre del anaquel se **niega por estructura**: mientras haya un nivel sin captura y sin «vacío» marcado. El mapa entra como «la última vez estaba aquí»: lista de un toque («lo conté» / «no está aquí»); «no está aquí» va a búsqueda y quita la asignación; el conteo reescribe el mapa ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §10.7) | M | Un nivel sin tocar no cierra, haya mapa o no; BB02 de Yurécuaro muestra sus 12 y cada uno se resuelve en un toque |
| **G9** | Una captura de un producto que no está en el mapa de ese anaquel pregunta «¿Estás en TA13? Este producto es de TA01»; si la mayoría de lo capturado es de otro anaquel, el teléfono frena y pide la etiqueta ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md), F1) | M | Repetir TA13 de la vuelta 2 de Yurécuaro: se frena a la tercera captura |
| **G10** | Quien tiene CONTAR o está asignado a un folio vivo aterriza en «Contar»; la puerta de Mi trabajo lleva a donde sí entra, y el aviso del folio también sale por asignación ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §10.2, renglón 1) | S | Tres usuarios (permiso sólo por persona, sólo asignado, VER + CONTAR) llegan a contar sin escribir la dirección |
| **G11** | Ninguna vuelta ni recuento dirigido empieza sin la orden del supervisor: nace bloqueado y lo libera él; lo capturado para una vuelta no abierta se rechaza con motivo guardado. Si la opción C retira la vuelta 2 ciega, se retira del código ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §10.2, renglón 5) | S | Cerrar la vuelta 1 de un anaquel: la cola no entrega la siguiente hasta que el supervisor la libera |
| **G12** | Nadie espera sin trabajo: la ayuda sigue siendo por nivel, un nivel por persona y nunca el mismo a dos (D-F14). Quien no alcanza nivel recibe recuento, búsqueda, muestra o barrido; si sólo hay recuentos bloqueados (G11), el supervisor ve el aviso para liberarlos ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §10.6) | M | Un anaquel con un nivel pendiente, tres personas libres y recuentos liberados: el nivel sigue con una persona y las otras dos reciben recuento; con la regla de hoy, esperan |
| **G4** ⭐⭐ | Pasa a cero sólo Kepler ≤ 0 sin nada encontrado, o «buscar» terminado por otra persona; se retira `cerrarNoContadosTrasActa` | S | Un producto de Kepler positivo sin búsqueda no pasa a cero y frena la firma |
| **G5** | Lo forzado (cierre o firma) marca cada renglón y cuenta como no verificado en la exactitud; el acta dice «forzada» | S | Forzar con la muestra incompleta: el acta dice «forzada», nunca «cumple» |
| **Q3** | El intervalo y el sorteo con semilla viven en `libs/`, no en el servicio de inventario: hoy no existen en el repo (regla 16, ADR-056) | S | Pruebas del primitivo con valores conocidos (95 de 100 → 88.8 %–97.8 %) |

### Tanda 3 · Los servicios (C2)

| Id | Qué | Tamaño | Terminado cuando |
|---|---|---|---|
| **F6** | Servicios nuevos `recuento-dirigido` y `fiabilidad`: colas de recuento, búsqueda y muestra a la par del conteo | L | Ejercidos contra Postgres real con el payload de la pantalla |
| **P2** | Aviso de recaptura en el servidor | S | Prueba con la misma cantidad en menos de 60 s |
| **G6** | Todo lo que el teléfono quita o descarta llega al servidor con su motivo | M | Una captura rechazada aparece en el historial del supervisor y el contador recibe el aviso |
| **G7** ⭐ | El anaquel no se cierra (ni reparte) con capturas sin subir; sin red, el cierre espera y se completa solo | M | Sin red, cerrar el anaquel no reparte nada hasta que suben todas |
| **R7** | El escritor a Kepler comparado contra un documento capturado **a mano** en un Kepler de práctica, renglón por renglón | M | Prueba verde y prueba negativa con un renglón alterado |
| **R8** | El monitoreo manda sólo lo que cambió; las pantallas no recargan todo | M | Con 4 supervisores y 28 contadores simulados, bajo el presupuesto |
| **R4** | Partir el servicio viejo: apertura, captura y conciliación, una por una, cada una con su red | L | Ningún archivo nuevo pasa de ~1,000 líneas |

### Tanda 4 · Las pantallas (C3)

| Id | Pantalla | Para quién |
|---|---|---|
| **F7** | Recontar, revisar y buscar: la pantalla del contador con el renglón ya elegido y «dónde buscar» | Recontador, buscador |
| **F8** | Panel de cierre (§4): exactitud del inventario, primer conteo, completitud y lo que falta para firmar | Supervisor y capitán |
| **F9** | Los dos números y el barrido en el acta y en el informe final | Dirección y Prevención |

Cada pantalla, antes de darse por buena:

- La skill `diseno` y las cinco preguntas, por escrito, **antes** de escribir. `auditoria-diseno` §9 sobre
  este plan.
- `check:pantalla` antes y después sin fallas nuevas, con `check:montos` y `check:unidades`. Cada consulta
  tarda **menos de 500 ms**.
- **Permiso propio repartido en prod** a los puestos que la usan, no sólo declarado (regla 20). Sin puerta
  en el menú, la pantalla no existe (estándar §2.4).
- **Probada en los teléfonos reales con lector**, con alguien sin capacitación: termina la tarea sin
  ayuda. El cambio de anaquel se anuncia y se confirma.
- **Sin red no se pierde nada**: lo capturado espera en el teléfono y sube al volver la red. Las tareas
  nuevas llegan cuando hay red, y el teléfono dice cuántas capturas quedan sin subir.
- El panel del supervisor sólo **muestra y resuelve diferencias**: ningún control para repartir.
- Auditoría completa en pantalla viva, por **otro** agente, antes de soltar (plan principal §13.1,
  momento 3). Lo que no se pudo ver se declara «sin validación visual».

### Tanda 5 · El ensayo

| Id | Qué | Terminado cuando |
|---|---|---|
| **R6** | Inventario total en el almacén de práctica, con 10 personas o más, sus teléfonos y lectores, red lenta: vuelta única, recuento, muestra, acta y ajuste ensayado. Con **un anaquel de referencia** contado con calma por dos personas juntas: es la verdad contra la que se calibran D-F2, D-F3, D-F4 y D-F6 | Acta del ensayo con su commit; cada falla cerrada antes de la fecha |

---

## 9. Lo mínimo para la siguiente sucursal

| Va sí o sí | Puede esperar a la siguiente |
|---|---|
| Tanda 0 completa (R1, R9, R10, R11, Q1, Q2) | R4 completo (basta con que lo nuevo nazca fuera) |
| R3a, R3b, R3c, R3d, F0 | R5 en todo el módulo (basta el almacén de práctica) |
| R2 (al menos `recount` y su candado) | R8 (mientras, el panel lee cada 10 s y sólo lo visible) |
| F1 a F6, F10, F11, Q3, P2 | F9 (el informe puede salir del script) |
| **G1 a G8 y Q5** ([por qué falló](FASE_ICR_ANEXO_POR_QUE_FALLO_Y_COMO_NO_VUELVE_2026-12-04.md)) | |
| F7, F8 | |
| R7 (antes del ajuste, no antes de contar) | |
| **R6, el ensayo** | |

⛔ **Sin ensayo, la sucursal no cuenta con la versión nueva** (R1): se cuenta con la anterior o se mueve la
fecha.

---

## 10. Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| El contador y Kepler se equivocan igual (el Chamoy) | La muestra existe para eso |
| El contador copia a Kepler | No puede: el conteo es ciego |
| Kepler muy desordenado → mucho que recontar | Sólo en el primer inventario de la sucursal |
| La muestra se elige a mano | Al azar con semilla registrada |
| Quien revisa también se equivoca | Gente de fuera, renglón suelto, sin prisa; el anaquel de referencia del ensayo mide cuánto |
| Con el error de hoy, la muestra por contador manda a recontar a casi todos (paso 4) | Bajar el error antes: paso 0 y la bodega primero. El ensayo dice cuánto bajó. Mientras tanto, la muestra al menos lo demuestra rápido |
| La meta (D-F3) queda mal calibrada | Se confirma o se ajusta con el ensayo, no con opinión. La simulación separa bien los dos casos de §5, pero es una sola sucursal |
| La muestra por contador aprueba a quien se equivoca poco (con 5 % de error, 58 de cada 100; §3 paso 4) | Sus errores los atrapa el filtro de Kepler si coinciden mal (D-F9), y entran en la exactitud del inventario. A la persona no se le publica un porcentaje |
| Quien recuenta ve el primer conteo o Kepler y lo copia | Recuento ciego, con prueba negativa (F2) |
| Un producto que estaba y nadie anotó pasa a cero solo (el caso de los 3 de Yurécuaro) | Barrido de completitud (F10) |
| Faltan recontadores | El panel muestra la cola. El reparto mueve solo a quien ya terminó; el supervisor no reparte |

---

## 11. Lo que no se midió

- **El valor en pesos** de los desacuerdos: el costo no está en los renglones del folio (R3c).
- **La exactitud**: sólo hay acuerdo entre testigos. El anaquel de referencia del ensayo es la primera
  medición de exactitud.
- **El ahorro del segundo inventario** de una sucursal: todavía no hay ninguno.
- La causa de cada desacuerdo (§2) se asignó por reglas en orden (unidad, anaquel, doble, otras); uno con
  dos causas cuenta en la primera.
- La simulación (§5) usa la 2.ª vuelta como revisión: es el peor caso. Su tolerancia es ±2 % o 1 pieza; la
  de §2 punto 4 es ±2 %, por eso los totales de aceptados difieren.
- Las horas de §4 son un guion.
- **La exactitud del inventario supone que lo recontado quedó bien.** Los tres testigos lo hacen
  probable, pero el error del recuento no está medido: lo mide el anaquel de referencia del ensayo.
- La exactitud del inventario de §5 usa una muestra de 300 calculada, no sorteada. El sorteo real da un
  intervalo que se mueve alrededor de esa cifra.
- **Kepler como testigo** (R3d): no se arbitró la existencia al corte contra el kárdex de Yurécuaro. Un
  testigo malo cuesta trabajo (más recuentos), y sólo produce un aceptado falso si se equivoca igual que el
  contador, que es lo que mide la muestra.
- **El error real de cada contador.** Lo de Yurécuaro es desacuerdo con la 2.ª vuelta (que también se equivocó), y
  lo de PH es un piso (sólo lo contado de menos). La regla 13 + 13 se calibra con el ensayo.
- **El recuerdo de 60 hojas** del sistema anterior no se pudo verificar: los datos de PH no lo reproducen (§2b).
- El barrido de completitud se dimensionó con un solo folio: 51 productos brincados y 3 que habrían
  pasado a cero solos. 1 de cada 10 anaqueles es una propuesta; el ensayo la calibra.

---

## 12. Opciones que se descartaron

| Opción | Por qué no |
|---|---|
| Seguir contando todo dos veces | Duplica el trabajo para producir un testigo que en Yurécuaro fue peor que el primero |
| Recontar sólo lo que no coincide con Kepler (sin muestra) | No mide lo aceptado: el Chamoy pasaría. Quedó **dentro** del sistema nuevo como paso 2 |
| Sólo muestreo por anaquel y persona (sin Kepler) | Hoy mandaría a recontar casi todo (40 de 47 anaqueles). Quedó dentro como paso 4 |
| Recontar por valor (los productos más caros) | Complemento: es el peso de la muestra |
| Quitar el segundo conteo sin medir nada | Deja el primer conteo sin red |

---

## 13. Requisitos y estándar de calidad: lo que el sistema tiene que cumplir y cómo se prueba

> Pedido por Edgar el 2026-12-03: *«de nada nos sirve tener una estructura adecuada si el sistema no
> cumple con los requisitos y el estándar de calidad»*. El plan se cruzó contra cuatro fuentes: las reglas
> del [plan principal](FASE_ICR_PLAN_CUADRE_A_CERO.md) (etapas 0, 4, 5 y 6, y §12.3–§13), el
> [método de trabajo](../../METODO_DE_TRABAJO.md), el [estándar de interfaces](../../ESTANDAR_DE_INTERFACES.md)
> y las 20 reglas de `CLAUDE.md`. Las cifras nuevas salen de
> [`fiabilidad-opcion-c.js`](../../../database/scripts/icr/fiabilidad-opcion-c.js) (bloque «Requisitos»).

### 13.1 Lo que no cumplía, y dónde quedó corregido

| # | Qué estaba mal | Con qué se midió | Cuánto cuesta | Regla | Corregido en |
|---|---|---|---|---|---|
| **H1** | **El número que decide la firma no estaba definido.** La compuerta era «la fiabilidad del primer conteo», que es un hecho pasado: recontar no la sube. Así no se podía cumplir «no deja firmar hasta recontar» | Lectura del paso 5 contra el paso 6 | Un acta que nunca se firma, o que se firma saltando la compuerta | Estándar, Ley 0 y §1.6 | §1 paso 5; §3 paso 6; F0, F5 |
| **H2** | **El propio plan pintaba «cumple» por debajo de la meta.** El panel decía ✓ con límite inferior de 91.4 % contra una meta de 92 %, y §1 redondeaba 91.9 % a «92 %» para decir «se puede firmar» | Intervalo de Wilson recalculado | Es el error que el plan quiere evitar: un verde que afirma lo que no es | Estándar §1.3 y §3.10; regla 11 | §1; §4 panel |
| **H3** | **La meta de 92 % sobre el primer conteo casi nunca abría.** Con 300 revisados, exigía observar al menos 286 aciertos (95.3 %). Yurécuaro con el paso 0 firmaba 4 de cada 100 veces, y el plan decía «justo en el límite» | Probabilidad binomial con el criterio de Wilson | Una compuerta que no abre se aprende a saltar | Estándar, ley del instrumento | §5; D-F3 |
| **H4** | **El filtro por persona se presentaba como medición.** Con 10 revisiones, alguien con 10 % de error pasa sin escalar el 48 % de las veces | Probabilidad de la regla 10 + 10 | Una calificación de personas sin sustento, con efecto en su historial | Estándar §1.6 | §3 paso 4; §10 |
| **H5** | **No se medía la completitud.** La muestra revisaba que lo anotado estuviera bien, no que lo que estaba se hubiera anotado. El plan principal pide los dos sentidos (etapa 5) | Yurécuaro: 51 productos que la 1.ª vuelta se brincó y la 2.ª encontró | 48 los atrapa «Buscar»; **3 (14.3 unidades) habrían pasado a cero solos** | Plan principal, etapa 5; cuadre a cero | §3 paso 4; F10 |
| **H6** | **El recuento no estaba declarado ciego.** Si quien recuenta ve el primer conteo o Kepler, los tres testigos se vuelven uno | Lectura del paso 3 contra la etapa 4 | Diferencias reales confirmadas por copia | Plan principal, etapa 4 | §3 paso 3; F2 |
| **H7** | **La muestra se sorteaba al final y con peso por valor sin corregirlo.** Dejaba 300 tareas para la última hora, y un número cargado hacia lo caro sin decirlo | Lectura del guion de §4 y del paso 4 | La hora final del inventario, y una cifra que no dice su universo | Estándar §1.6 | §3 paso 4; §4; F3 |
| **H8** | **R3a cambia el grano de la tabla de renglones** (de producto a producto × anaquel) sin recorrer quién inserta ahí | Lectura de R3a | Lo del 14-oct: un camino de inserción que no llena la columna nueva y deja la tabla en cero filas | Regla 14 | R3a |
| **H9** | **Kepler era testigo sin arbitrar.** Todo el reparto se apoya en la existencia al corte, y nadie la cruzó contra el kárdex | Ninguna: no se había medido | Si el testigo está mal, más recuentos | Regla 10; ADR-059 | R3d; §11 |
| **H10** | **El cálculo estadístico no tenía casa.** No hay intervalo ni sorteo con semilla en el repo; iba a nacer dentro del servicio de inventario | `grep` en `libs/` y `apps/api` | Primitivo duplicado en la siguiente fase que muestree | Regla 16; ADR-056 | Q3 |
| **H11** | **Faltaban las reglas del repo.** La tabla nueva sin `tenant_id` ni RLS, las pantallas sin permiso repartido, los items fuera del tracker y sin ADR, y la fase sin dueño ni fecha | Lectura de §8 contra las reglas | Un módulo desplegado que nadie puede abrir; una fase que no puede entrar a 🔨 | Reglas 18, 19 y 20; método §3.0b | Q1, Q2, F0; tanda 4 |
| **H12** | **El supervisor repartía.** «El supervisor mueve a quien ya terminó» y «tercer conteo del supervisor» sin decir quién lo asigna | Lectura de §10 contra la regla de Edgar del 2-dic | Lo que Edgar quitó de su pantalla volvía por el plan | Edgar, 2026-12-02: el supervisor sólo ve y resuelve | §3 paso 3; §10; tanda 4 |
| **H13** | **Se comparaba cada anaquel contra Kepler**, y Kepler sólo sabe el total de la sucursal. Un producto en dos anaqueles salía «no coincide» al cerrar el primero | PH: 1,505 de 2,861 productos (53 %) en más de una hoja; Yurécuaro: 34.5 % de los desacuerdos fueron «en anaqueles distintos» | Recuentos de cosas que estaban bien | Regla 10 (la unidad y el grano del testigo) | §3 paso 2; F11 |
| **H14** | **Se prometía «fiabilidad por anaquel»** con unas 5 revisiones por anaquel | Wilson: 5 de 5 bien → «más de 57 %» | Un porcentaje por anaquel sin sustento | Estándar §1.6 | §3 paso 4 |

### 13.2 Los requisitos, uno por uno, con su prueba

Cada requisito tiene **dónde se cumple** y **cómo se prueba**, incluida la prueba negativa (romperlo a
propósito y ver el rojo, regla 12). Un requisito sin prueba no está cumplido: está escrito.

**Del inventario** (plan principal):

| Id | Requisito | Item | Prueba | Negativa |
|---|---|---|---|---|
| RQ1 | Cuadre a cero: la existencia final es lo contado; lo no contado queda en 0 | F5, R7 | Folio de práctica sembrado: el ajuste deja exactamente lo contado | Un renglón contado que el ajuste no lleva: la prueba se pone roja |
| RQ2 | 100 % de ubicaciones cerradas; el vacío se cierra como 0 a propósito | F5 | Acta con todo cerrado | Un anaquel abierto: no firma |
| RQ3 | Lo que pasa a cero con existencia en Kepler lo recuenta otro equipo antes de borrarlo, primero lo que se vendió y luego por valor | F1, F7 | La lista «Buscar» sale en ese orden | Un producto con venta reciente al final: falla |
| RQ4 | Cada peso de diferencia con causa de un catálogo cerrado; se publican la neta y la bruta | F2, F9 | Suma de causas + merma desconocida = diferencia bruta | Aprobar una diferencia sin causa: rechazo |
| RQ5 | Quien custodia no cuenta; recuentos, muestra y barrido los hace gente de fuera (K7, D-F5) | F6 | Asignación con personal externo | Asignar al encargado o a quien contó: rechazo |
| RQ6 | El ajuste a Kepler lleva la fecha del corte y es igual a uno capturado a mano | R7 | Renglón por renglón contra el documento manual | Un renglón alterado: rojo |

**Del sistema nuevo** (opción C):

| Id | Requisito | Item | Prueba | Negativa |
|---|---|---|---|---|
| RQ7 | Conteo y recuento ciegos | F2, F6 | La tarea que recibe el teléfono | Con el primer conteo o Kepler en el payload: rojo |
| RQ8 | El reparto en cajones es automático al cerrar el anaquel | F1 | Reproduce el reparto de §5 sobre Yurécuaro | Un renglón fuera de su cajón: rojo |
| RQ9 | La muestra se sortea al aceptar, con semilla, y nadie la elige | F3 | Misma semilla, misma muestra | Cambiar la semilla a mano después de sortear: rechazo |
| RQ10 | Se publican dos números con su universo; la firma se decide con la exactitud del inventario | F0, F5 | La vista da 89.2 % y 95.7 % sobre §5 | Firmar con el límite inferior debajo de la meta: no firma |
| RQ11 | La completitud se mide | F10 | Un producto sembrado sin anotar aparece | Barrido pendiente: no firma |
| RQ12 | Lo no medido no deja firmar ni se pinta como «cumple» | F5, F8 | Muestra incompleta: dice «muestra incompleta» | Panel con «cumple» y muestra incompleta: rojo |
| RQ27 | El reparto compara el total del producto en todas sus ubicaciones | F11 | Producto en dos anaqueles: espera al segundo | Comparar el primer anaquel solo y mandarlo a recuento: rojo |
| RQ28 | Cada contador tiene su muestra 13 + 13 sobre todo lo que contó; a la persona no se le publica un porcentaje, sólo «aprobado» o «a recuento» | F3, F4, F8 | Contadores sembrados con 0 % y 20 % de error | Un contador sin muestra completa, o un porcentaje por persona en el panel: rojo |

**De la interfaz** (estándar y reglas de Edgar):

| Id | Requisito | Item | Prueba |
|---|---|---|---|
| RQ13 | Alguien sin capacitación, con teléfono y lector, termina su tarea sin ayuda; ve siempre su anaquel y el cambio se anuncia | F7 | En el ensayo, 3 a 5 personas observadas sin ayudarles (plan principal §13.4) |
| RQ14 | El supervisor sólo ve y resuelve diferencias | F8 | Revisión: ningún control de repartir, asignar ni configurar |
| RQ15 | Nada afirma lo que no es: «cumple» sólo con el límite inferior en la meta; montos con su base, cantidades con su unidad | F8, F9 | `check:montos`, `check:unidades` y prueba del panel |
| RQ16 | Sin red no se pierde ninguna captura | F7 | Captura en modo avión: sube al volver la red, y el teléfono dice cuántas faltan |
| RQ17 | Cada consulta en menos de 500 ms, con 4 supervisores y 28 contadores a la vez | R8 | Prueba de carga en el ensayo |

**Del método y del repo** (`CLAUDE.md` y método):

| Id | Requisito | Item | Prueba |
|---|---|---|---|
| RQ18 | Capas en orden (C0 → C3); nada nuevo dentro de `inventory-count.service.ts` | Tandas 1–4 | Una tanda no empieza sin la compuerta de la anterior |
| RQ19 | Todo lo que escribe se prueba contra base real con el payload de la pantalla | F6, P2 | En el CI, nunca la laptop contra prod (regla 13) |
| RQ20 | Toda compuerta nueva se rompe una vez a propósito | R1, R9, R10, F5 | El rojo queda registrado en la bitácora (regla 12) |
| RQ21 | Tablas nuevas con `tenant_id`, auditoría y RLS; migraciones generadas y aplicadas una por una | F0 | `check:mig-colisiones`; lectura con un usuario sin `postgres` (reglas 17 y 18) |
| RQ22 | El grano nuevo recorre todos los caminos que insertan | R3a | `grep` de la tabla; prueba por camino (regla 14) |
| RQ23 | El cálculo estadístico vive en `libs/` | Q3 | Pruebas con valores conocidos (regla 16) |
| RQ24 | El permiso de cada pantalla nueva está repartido en prod | Tanda 4 | Consulta de quién lo tiene, por las tres vías (regla 20) |
| RQ25 | Tracker, log y ADR al día | Q1 | Códigos en el tracker; ADR con número (regla 19) |
| RQ26 | Se cuenta con la versión ensayada, y no se despliega con un conteo vivo | R1, R9 | 409 con otro commit; despliegue frenado con folio vivo |

### 13.3 Cuándo el sistema cumple

1. **Cada RQ tiene su prueba en verde y su negativa en rojo**, con el commit en el que se vio.
2. **El ensayo (R6) los ejerce todos en el piso**, con el anaquel de referencia como verdad. Un RQ que el
   ensayo no pudo ejercer se declara NO MEDIDO y la sucursal no cuenta con la versión nueva (§9).
3. **Las siete de la Definición de Terminado del método**, con el antes y después de las métricas de §6
   medido con los scripts de §5 sobre el folio de la sucursal.

⛔ Lo que no cumpla un RQ de las tablas «del inventario» o «del sistema nuevo» **no sale a una sucursal**.
Los de interfaz y de repo frenan la tanda en la que viven.

---

## Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-03 | Plan escrito sobre la medición del doble conteo de Yurécuaro, con opciones A–D | Claude, pedido por Edgar |
| 2026-12-03 | **Edgar eligió la opción C** al ver el ejemplo de antes contra ahora. Anexo reestructurado alrededor de ese ejemplo: el sistema paso a paso, el día del inventario, la simulación, las tandas y lo mínimo para la siguiente sucursal. D-F2, D-F3 y D-F7 esperan a Edgar | Claude, pedido por Edgar |
| 2026-12-03 | **Cruzado contra los requisitos y el estándar de calidad** (§13): 12 hallazgos, corregidos en el texto. El más grave: la firma se decidía con un número que recontar no puede subir, y el panel de ejemplo marcaba ✓ debajo de la meta. Ahora la firma se decide con la exactitud del inventario (propuesta D-F3: ≥ 95 %); se agregan recuento ciego, barrido de completitud, muestra sorteada al aceptar y los items Q1–Q3, R3d y F10. 26 requisitos con su prueba | Claude, pedido por Edgar |
| 2026-12-03 | **Edgar decidió (D-F8): el segundo conteo es una muestra por contador** sobre todo lo que contó. Regla 13 + 13 (paso 4), que reemplaza la muestra de 300 y el filtro de 10 + 10; con el error de hoy manda a recuento a casi todos. **Línea base medida en PH** (§2b): Kepler guarda hojas (N-A-44) con ubicación y nombre a mano y el acta es su suma; al menos 13.6 % contado de menos, 7 de 120 hojas limpias. Nueva §0 con lo que queremos y la estructura; comparación por producto en todas sus ubicaciones (H13, F11); mejora estimada contra Kepler, 36 % a 79 % menos error (§5). Scripts `muestra-por-contador.js` y `kepler-inventario-fisico.js` | Claude, pedido por Edgar |
| 2026-12-04 | Cruzado contra las fallas medidas de PH y Yurécuaro ([por qué falló](FASE_ICR_ANEXO_POR_QUE_FALLO_Y_COMO_NO_VUELVE_2026-12-04.md)): entran G1–G8 y Q5 a §8 y §9, y D-F10 a D-F12 a §7. En `main`, 0 de 7 arreglos de la cadena hechos | Claude |
| 2026-12-04 | [todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md): el sistema falló también en código, teléfono, interfaces y pruebas (101 hallazgos). Entra G9 (el anaquel equivocado de la vuelta 2) | Claude |
| 2026-12-04 | Cruce con `inventario-fisico.md` y con los errores que reportó la operación ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §10): 3 defectos escritos y abiertos se repitieron. Entran G10 (quien va a contar llega a «Contar») y G11 (ninguna vuelta sin la orden del supervisor) a §8, y D-F13 a §7 | Claude |
| 2026-12-04 | Reportado por Edgar: al terminar no cabe más gente en un anaquel ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §10.6). De 18:48 a 19:07, 26 de 28 personas esperaron sin trabajo. Entran G12 a §8 y D-F14 a §7 | Claude |
| 2026-12-04 | Decisiones de Edgar: D-F2, D-F3, D-F6, D-F9 a D-F14 cerradas (§7). Después, D-F7: ensayo el 4 y inventario el 5 de enero de 2027 en La Piedad Abastos | Claude |
| 2026-12-04 | **D-F7 corregida por Edgar:** las fechas de enero eran un error; ensayo el lunes 7 y «Inventario 13+13» el martes 8 de diciembre de 2026 en La Piedad Abastos. El plan de trabajo va por objetivos y entregables, sin fechas salvo el 8 ([especificación §9](FASE_ICR_ESPECIFICACION_INVENTARIO_13-13.md)) | Claude |
| 2026-12-04 | D-F11 revisada por lo que dijo Edgar (los productos de cada anaquel cambian; [todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §10.7): el mapa de Yurécuaro acertó 90 % a 2-4 días. G1 niega por estructura y el mapa es una lista de un toque; D-F14 decidida por Edgar: por niveles, nunca el mismo a dos personas | Claude |
