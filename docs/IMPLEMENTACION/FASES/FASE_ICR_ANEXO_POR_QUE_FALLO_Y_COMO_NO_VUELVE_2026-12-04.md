# ICR · Anexo · Por qué fallaron los inventarios, y cómo el sistema nuevo no repite la falla (2026-12-04)

> ⛔⛔ **2026-12-08: este análisis predijo las fallas del primer 13+13 real y no frenó ninguna.** Sus candados
> (ensayo aprobado para abrir, equipo verificado el día anterior) no llegaron al código. Lo que se aprendió de
> eso son las reglas 21–24 de `CLAUDE.md`: [la bitácora del día](FASE_ICR_ANEXO_PRUEBA_13MAS13_ABASTOS_2026-12-08.md#por-qué-lo-escrito-no-frenó-nada--el-análisis-de-fondo).

> **Pedido de Edgar, 2026-12-04:** *«ya que tenemos la estructura, ver por qué el sistema actual falló tanto
> y cómo lo solucionaremos para que el sistema generado no falle y acompañe a los resultados que se
> esperan».*
>
> **Para:** Edgar (las decisiones de §6) y el equipo de desarrollo (los items de §3, que entran al plan).
>
> **Qué hace este anexo.** No repite los análisis anteriores; los junta y los cruza contra el plan de la
> opción C. Las fuentes:
>
> - [Plan de fiabilidad, opción C](FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md): la estructura.
> - [Errores del inventario de Yurécuaro](FASE_ICR_ANEXO_ERRORES_INVENTARIO_YURECUARO_2026-12-02.md): qué falló en el piso.
> - [La cadena de fallas](FASE_ICR_ANEXO_PREVENCION_Y_DEPURACION_2026-12-03.md): qué pieza del sistema dejó pasar cada error.
> - [Auditoría del proceso](FASE_ICR_ANEXO_AUDITORIA_DE_PROCESO_2026-12-03.md): cómo se construyó el módulo.
>
> ⭐ **Lo complementa, el mismo día:** [todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md): 101 hallazgos de código, errores, interfaces y pruebas, con el
> orden de arreglo y cómo se verifica.
>
> **Lo nuevo, medido el 2026-12-04:** de las fallas que ya estaban medidas, **5 no tenían pieza en el plan
> de la opción C y 3 la tenían a medias**; y **ninguno** de los 7 arreglos de la cadena está en `main` (§2 y §4).

---

## 0. En una página

### Por qué falló

Fallaron dos sistemas distintos, por razones distintas.

**El de Kepler en papel (PH, 11-sep):** cuenta una vez y no sabe si contó bien. Guarda la suma de las
hojas, no quién contó qué. No hay nada que compare ni que frene. Y en PH el libro contra el que se ajustó
**no tenía punto de partida**: la sucursal migró a Kepler el 27-jun sin carga inicial de su almacén
principal. Resultado medido: **al menos 13.6 % de los productos contado de menos**, y nadie lo supo.

**El de la Suite en Yurécuaro (2-dic):** contó dos veces y aun así publicó números equivocados. Cinco
causas, de la más profunda a la más visible:

1. **Contar dos veces no mide nada.** Las vueltas coincidieron en 2 de cada 3 productos, y la segunda se
   equivocó más que la primera.
2. **La captura no tenía barreras.** 2 de cada 3 desacuerdos no fueron errores de contar: anaquel distinto,
   unidad distinta o captura doble.
3. **Los controles avisaban en vez de frenar.** El sistema detectó 91 veces que se cerraba un anaquel con
   productos sin contar, y las 91 veces mostró un aviso de 2.5 segundos **después** de cerrarlo.
4. **El sistema sabía que no sabía, y publicó igual.** 395 productos con las dos vueltas en desacuerdo se
   publicaron como «contado»; 415 pasaron a cero con el rótulo «tras recuento» y **no hubo ni un recuento**.
5. **Se construyó y se usó el mismo día.** 14 defectos se arreglaron con la gente contando, y cada arreglo
   recargaba los teléfonos (77 productos capturados dos veces).

⭐ **El hilo común:** el sistema no decía lo que no sabía, o lo sabía y no frenaba. Es la Ley 0 del
estándar al revés: *algo afirmó lo que no era*.

### Cómo no vuelve a fallar

| Principio | Qué quiere decir |
|---|---|
| **Frenar, no avisar** | Lo que el sistema detecta en el momento lo **niega**, con la lista de qué falta. Un aviso sobre algo ya hecho no es un control |
| **Lo que no se sabe se dice** | Un producto sin resolver nunca se publica como contado, nunca pasa a cero y nunca va a Kepler |
| **Un rótulo sólo dice lo que pasó** | «Tras recuento» sólo si hubo recuento; «firmado» sólo si la compuerta estaba en verde |
| **Cada falla de Yurécuaro es una prueba** | Los casos reales (BB02, 42037, el 285 contra 21…) se reproducen como pruebas negativas antes de soltar |
| **El sistema acompaña el resultado** | Antes, durante y después del conteo hay un número con su valor esperado y su alarma (§5) |
| **Primero se ensaya, después se cuenta** | Sin ensayo aprobado, la sucursal cuenta con la versión anterior o se mueve la fecha (R1, R6) |

### Dónde estamos

- El plan de la opción C tenía la forma correcta, pero **le faltaban 8 piezas** (G1 a G8, §3). Ya entran al
  plan.
- En `main`, **0 de 7** arreglos de la cadena de Yurécuaro (C1 a C7) están hechos (§4).
- Sin esas piezas, el sistema nuevo habría repetido 3 de las 5 causas de Yurécuaro (la 2 en parte, la 3 y
  la 4) aunque la estructura fuera buena (§2).

---

## 1. Por qué falló cada sistema, con su medición

### 1.1 Kepler en papel (PH, 11-sep-2026)

Medido en sólo lectura con
[`kepler-inventario-fisico.js`](../../../database/scripts/icr/kepler-inventario-fisico.js). Detalle en el plan,
§2b.

| Falla | Medición | Por qué importa |
|---|---|---|
| **No sabe si contó bien** | Un solo conteo, sin recuento ni muestra | Nadie puede decir si el inventario quedó bien |
| **Cuenta de menos y nadie lo ve** | **388 productos (13.6 %)**: después se vendió más de lo contado antes de que entrara mercancía. Es un piso | Cada uno se ajustó como faltante y era mercancía que estaba |
| **No sabe dónde ni quién** | 53 % de los productos en más de una hoja y sólo se guarda la suma; los contadores escritos de 54 formas y 9 hojas sin nombre | No se puede corregir a la persona ni al anaquel |
| **El error está en todas partes** | Sólo 7 de 120 hojas sin un producto contado de menos; bodega 22 % | No es un contador malo: es el método |
| **El libro no tenía punto de partida** | PH migró a Kepler el 27-jun **sin carga inicial del almacén principal** (sólo la ruta `01-006`). Las sucursales 06, 07 y 08 sí la tuvieron al cambiar de sistema ([línea base](FASE_ICR_ANEXO_ANALISIS_LINEA_BASE_2026-12-01.md), H3) | Kepler no sirvió de testigo: el 77 % de productos ajustados mide el libro, no el conteo |
| **Lo no contado se queda como estaba** | No se usó «Inventario a CERO» | Lo que no se encontró conserva su existencia en el libro |

### 1.2 La Suite en Yurécuaro (2-dic-2026, folio `INV-2026-00023`)

| Causa | Medición | Fuente |
|---|---|---|
| **1 · Contar dos veces no mide** | Coincidieron 66.8 % (968 de 1,449). En los desacuerdos, la 1.ª coincidió con Kepler 165 veces y la 2.ª, 81 | Plan §2 |
| **2 · Captura sin barreras** | De los desacuerdos: 34.5 % anaquel distinto, 15.4 % unidad distinta, 13.3 % captura doble. Además 31 ceros tecleados como conteo y unidades escritas a mano («500», «CAJA», «KGS») | Plan §2; cadena, eslabones 3 y 4; errores §1b |
| **3 · Controles que avisan** | Anaqueles cerrados con productos del mapa sin contar: 48 de 56 en la 2.ª vuelta (403 productos-anaquel) y 43 de 56 en la 1.ª (257). El sistema tenía el dato: 79 % de lo omitido estaba en el mapa de ese anaquel. Acta firmada **forzada** con la compuerta en rojo | Cadena, eslabones 1 y 6 |
| **4 · Publicó lo que no sabía** | 395 renglones en desacuerdo publicados con la última vuelta: `COALESCE(final_qty, count_3, count_2, count_1)` en 4 lugares, uno de ellos el que escribe a Kepler. 415 productos a cero «tras recuento» con **0 recuentos**. **$147,125 de $234,106 (63 %) del faltante** sale de renglones donde nunca se fijó una cantidad | Cadena, eslabones 5 y 7 |
| **5 · Construido y usado el mismo día** | Plan escrito el 1-dic en la tarde, inventario real el 2-dic: 14 defectos del sistema arreglados con la gente contando, 11 cuentas inactivas, cola sin red hasta 1 h 53 min tarde, 284 «deshacer» y descartes que no dejan rastro | Errores §1 y §1b; auditoría §2 |

**Lo que salió bien y se conserva:** el conteo ciego, la cola de anaqueles, el escáner con el catálogo del
folio sin red, el candado de recarga, el motor que marca `discrepancy` cuando las vueltas no coinciden, y el
escritor a Kepler con fecha del corte, ya corregido y verificado en 1,230 productos.

---

## 2. Cada falla contra el sistema nuevo: cuál cubre el plan y cuál no

Se tomó cada falla medida y se buscó la pieza del plan de la opción C que la impide. **Cinco no tenían
pieza y tres la tenían a medias.** Las causas 3 y 4 de Yurécuaro no aparecían en el plan: ninguna mención a negar el cierre, al
cero tecleado, al `COALESCE` ni a «tras recuento».

| # | Falla medida | ¿Cubierta en el plan C? | Pieza |
|---|---|---|---|
| 1 | Contar dos veces no mide | ✅ | Opción C: una vuelta + recuento dirigido + muestra (pasos 1 a 4) |
| 2 | Producto en dos anaqueles | ✅ | R3a (producto × anaquel) y F11 (total del producto) |
| 3 | Unidad distinta | ✅ | R3b (lista cerrada) |
| 4 | Captura doble | ✅ | Candado de recarga (ya en prod) + P2 |
| 5 | **Cerrar un anaquel con productos del mapa sin contar** | ❌ **No.** El barrido F10 revisa 1 de cada 10 anaqueles **después**; los otros 9 cierran igual que en Yurécuaro | **G1** |
| 6 | **Cero tecleado como conteo** | ❌ **No** | **G2** |
| 7 | **Publicar un renglón sin resolver como contado** | ❌ **No.** Y la opción C **agrega** estados sin resolver («esperando otras ubicaciones», «recontar», «buscar»): si un lector sigue usando el `COALESCE`, los publica como contados | **G3** ⭐⭐ |
| 8 | **Pasar a cero sin recuento** | ❌ **No.** El plan dice «pasa a cero solo» únicamente si Kepler está en 0 o negativo, pero la función vieja (`cerrarNoContadosTrasActa`) pasa a cero **todo** lo no contado, con Kepler positivo, y sigue en el código | **G4** ⭐⭐ |
| 9 | **Firmar forzado con la compuerta en rojo** | ⚠️ A medias: F5 dice que no se firma, pero el código de hoy tiene el forzado y el plan no dice qué pasa con él | **G5** |
| 10 | **Lo que el teléfono quita o descarta no deja rastro** | ❌ **No** | **G6** |
| 11 | **Capturas que suben tarde** | ⚠️ A medias: la tanda 4 pide «dice cuántas quedan sin subir», pero no frena | **G7** ⭐ |
| 12 | Permisos y cuentas el mismo día | ✅ | R10 (el día anterior, por las tres vías) |
| 13 | Desplegar durante el conteo | ✅ | R9 |
| 14 | Construir y usar el mismo día | ✅ | R1 + R6 (ensayo obligatorio) |
| 15 | Escritor a Kepler sin testigo | ✅ | R7 |
| 16 | Recargas de ~1 MB por segundo | ✅ | R8 |
| 17 | Un servicio de 6,435 líneas | ✅ | R4 (y lo nuevo nace fuera) |
| 18 | Libro sin punto de partida (PH) | ⚠️ A medias: R3d arbitra la existencia al corte contra el kárdex, pero no pregunta si el libro tiene de dónde partir | **G8** |

⭐ **La G7 es nueva con la opción C.** En Yurécuaro, una captura que subía tarde sólo atrasaba la segunda
vuelta. Ahora, al cerrar el anaquel el sistema **reparte** (paso 2): si faltan capturas por subir, lo que
estaba se va a «buscar» o a «esperando», y lo que sube después llega a un reparto ya hecho. La pieza que
en Yurécuaro era una molestia, en la opción C fabrica trabajo falso.

---

## 3. Las piezas que faltaban

Entran al plan de la opción C (§8, en su tanda). Cada una se cierra con la prueba negativa que reproduce el
caso real de Yurécuaro.

| Id | Qué | Tanda | Tamaño | Terminado cuando |
|---|---|---|---|---|
| **G1** | **El cierre del anaquel se niega** si hay productos del mapa sin captura en ese anaquel. Devuelve **la lista**, no un número, y cada uno se resuelve con «lo conté» o «aquí no está» (firmado por el contador). Corrige el orden de hoy: `faltan_del_catalogo` se calcula **después** de cerrar (`inventory-rack-queue.service.ts` ≈ l. 905-950) | 2 (C1) | M | **Prueba negativa:** con el anaquel BB02 de Yurécuaro, el cierre se niega y nombra los 12. «Aquí no está» queda en el renglón con quién y cuándo |
| **G2** | **Un cero no se teclea.** «Aquí no hay» es un botón con firma, no una cantidad | 1 (C0) | S | **Prueba negativa:** el SKU 17084 en TB05 (escaneado, `0 KG`) se rechaza y ofrece «aquí no hay» |
| **G3** ⭐⭐ | **Una sola definición de «lo contado»**, en `libs/`, que mira el estado: sólo vale lo resuelto. Reemplaza los 4 `COALESCE` (`indicadores.lectura.ts`, `rastro.lectura.ts`, `compuerta.sql.ts`, `ajuste-kepler.service.ts`). En el ajuste a Kepler es bloqueante: un renglón sin resolver no se exporta. En pantalla dice qué falta («1.er conteo 285, recuento pendiente»), y su importe va aparte, nunca sumado a la merma | 1 (C0) | M | **Prueba negativa:** el lote de ajuste del folio de Yurécuaro no trae ninguno de los 395 en desacuerdo; un `grep` de `COALESCE(.*final_qty` fuera del primitivo da 0 |
| **G4** ⭐⭐ | **Pasa a cero sólo lo que el plan dice:** Kepler en 0 o negativo y nada encontrado (paso 2), o «buscar» terminado por **otra persona** sin encontrarlo. Se retira `cerrarNoContadosTrasActa`; el rótulo «tras recuento» sólo existe si hay una fila de recuento | 2 (C1) | S | **Prueba negativa:** firmar un folio con un producto de Kepler positivo sin búsqueda: no pasa a cero, queda «sin resolver» y frena la firma |
| **G5** | **Lo forzado no se disfraza.** Si el capitán fuerza un cierre o una firma, cada renglón afectado queda marcado; la exactitud del inventario (paso 6) lo cuenta como **no verificado**, y el acta dice «firmada forzada, con N renglones sin verificar» | 2 (C1) | S | **Prueba negativa:** forzar la firma con la muestra incompleta: el acta y el panel dicen «forzada», nunca «cumple» |
| **G6** | **Todo lo que el teléfono quita o descarta llega al servidor** con su motivo: «deshacer», «deshacer antes de subir», captura rechazada | 3 (C2) | M | Las tres vías dejan fila; **prueba negativa:** una captura rechazada por el servidor aparece en el historial del supervisor y el contador recibe el aviso |
| **G7** ⭐ | **El anaquel no se cierra con capturas sin subir.** El teléfono dice «faltan N por subir» y el cierre espera a que suban; sin red, el cierre queda pendiente y se completa solo al volver la red | 3 (C2) | M | **Prueba negativa:** sin red, cerrar el anaquel no reparte nada hasta que suben todas |
| **G8** | **Antes de abrir, el sistema dice si Kepler sirve de testigo** en esa sucursal: si tiene carga inicial (`analytics.v_branch_erp_cutover`) o un inventario anterior. Si no, el paso 2 lo dice y la apertura publica la carga de recuento esperada | 1 (C0) | S | Sobre PH al 11-sep: «sin punto de partida». Sobre PH hoy: «parte del 11-sep» |
| **Q5** | **Banco de casos de Yurécuaro:** los casos reales del folio como pruebas de regresión. Corre antes de cada soltada del módulo | 0 | M | Una prueba por caso: BB02 (G1), 42037/BC01 caja contra pieza (R3b), 17084 cero (G2), 285 contra 21 (G3), los 415 a cero (G4), acta forzada (G5), los 77 dobles (P2). Cada una se rompe a propósito una vez |

**Lo que no entra como pieza nueva** (ya cubierto o fuera de la opción C):

- ~~La autorización de la 2.ª vuelta por el supervisor (errores §5, punto 14): en la opción C no hay segunda
  vuelta. Lo reemplaza el estado `recount` de R2.~~ ⚠️ **Corregido el 4-dic:** el código de hoy sí abre
  la vuelta 2 de cada anaquel sin supervisor, y el recuento dirigido necesita la misma orden. Entra como
  **G11** ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §10.2 y §10.3), junto con **G10** (roles).
- Reabrir un anaquel desde la pantalla (errores §5, punto 4): con G1, un anaquel ya no se cierra incompleto,
  y lo que se encuentra después lo resuelve el recuento. Si el ensayo muestra que hace falta, entra.
- El historial general de lecturas (errores §5, punto 13): va en F8, el panel de cierre.
- El menú que no ve el permiso por persona (errores §5, punto 10): lo verifica R10 el día anterior.

---

## 4. Estado hoy, medido en `main` (2026-12-04)

| Arreglo de la cadena | En `main` | Evidencia |
|---|---|---|
| C1 · negar el cierre del anaquel | ❌ | `inventory-rack-queue.service.ts` l. 921: «⛔ Y **no bloquea**: «no negarlo, sólo advertirlo»» |
| C2 · marcar el renglón forzado | ❌ | sin cambios desde el 3-dic |
| C3 · unidad distinta entre vueltas | ❌ | sin cambios (en la opción C la reemplaza R3b) |
| C4 · cero tecleado | ❌ | sin cambios |
| C5 · «lo contado» mira el estado | ❌ | el `COALESCE` sigue en los 4 lugares, incluido `ajuste-kepler.service.ts` l. 287 |
| C6 · la compuerta mide coherencia | ❌ | sin reglas nuevas en `compuerta/` |
| C7 · a cero sólo con recuento | ❌ | `cerrarNoContadosTrasActa` (l. 4732) sigue pasando a cero todo lo que no tiene `count_1` |
| Tamaño del servicio | 6,435 líneas | igual que el 3-dic |

Los únicos cambios de código del módulo desde el 3-dic son del escritor a Kepler (mover la existencia,
redondeo y fecha del corte). **Hoy, un inventario con la versión de `main` repetiría Yurécuaro:** los arreglos
del 2-dic quitaron las recargas, pero no las causas 2, 3 y 4.

---

## 5. Cómo el sistema acompaña los resultados esperados

El resultado que se espera está en el plan (§6): **inventario firmado exacto en al menos 95 %** y, a los
60–90 días, **contado de menos con prueba de venta en 5 % o menos** (hoy 13.6 %). El sistema lo acompaña en
cuatro momentos, cada uno con un número, lo esperado y lo que pasa si no se cumple.

### 5.1 Antes de abrir

| Qué se verifica | Lo esperado | Si no |
|---|---|---|
| Ensayo aprobado con este commit (R1, R6) | Acta del ensayo con el commit | La apertura da 409: se cuenta con la versión anterior o se mueve la fecha |
| Banco de casos de Yurécuaro (Q5) | Todos en verde | No se suelta |
| Equipo, permisos y catálogo en cada teléfono (R10) | 100 % verificado el día anterior | La apertura falla y nombra a quién falta |
| Kepler sirve de testigo (G8) | Con punto de partida | Se abre igual, y el panel avisa desde el principio que el recuento será mayor |

### 5.2 Mientras se cuenta: el panel con lo esperado

El supervisor no reparte ni decide: **ve si el folio va como se espera**. Lo que importa es la tendencia,
no cada número.

| Indicador | Lo esperado | Alarma | Qué pasa |
|---|---|---|---|
| Capturas frenadas por el paso 0 (unidad, recaptura, cero, cierre con faltantes) | **Que existan** y bajen con las horas: prueban que el freno funciona | Cero frenadas en una hora de conteo | Revisar que el freno esté encendido: un cero redondo se audita |
| Capturas sin subir (G7) | 0 al cerrar cada anaquel | Una captura de más de 2 min sin subir con red | El teléfono lo dice; el anaquel espera |
| Aceptado por Kepler al cerrar anaqueles | Igual o mejor que Yurécuaro (48 %) | Muy por debajo y con libro sano (G8) | Señal de error alto de conteo: se confirma con la muestra |
| **Regla de alto temprano** (§5.3) | Menos de 4 de los primeros 5 contadores van a recuento completo | **4 o más de los primeros 5** | El folio va al nivel de Yurécuaro: se pausa la asignación de anaqueles (D-F10) |
| Cola de recuento contra recontadores | Termina antes que el conteo + 1 h | La proyección pasa del cierre del día | El panel lo dice; el reparto mueve a quien ya terminó |
| Exactitud del inventario, límite inferior, proyectada | Sube hacia 95 % conforme se resuelve | Sin camino a 95 % con lo que falta | Dice cuánto falta y dónde |

### 5.3 La regla de alto temprano

Con el error de Yurécuaro (21 %), la muestra 13 + 13 manda a recontar completo a 27 de 28 contadores, que es
igual que contar dos veces. **Es mejor saberlo con 5 contadores que con 28.**

Probabilidad de que «4 o más de los primeros 5 van a recuento completo» se active, con contadores de 50
renglones (la mediana de Yurécuaro):

| Si el error de los contadores es… | Cada uno va a recuento | Se activa la alarma |
|---:|---:|---:|
| 3 % | 20 % | 1 de cada 100 folios |
| 5 % (la meta) | 42 % | 10 |
| 7 % (Yurécuaro sin los defectos de captura) | 60 % | 34 |
| 10 % | 73 % | 59 |
| 15 % | 92 % | 95 |
| 21 % (Yurécuaro como se contó) | 98 % | 99 |

- Con el error de la meta, la alarma suena en falso 1 de cada 10 folios; con el de Yurécuaro, 99 de cada 100.
- ⚠️ Los primeros 5 en terminar pueden ser los más rápidos y los más descuidados. Si la alarma suena, se
  confirma con los 3 siguientes antes de pausar.
- Qué se hace al sonar es decisión de Edgar (D-F10). Propuesta: pausar 15 minutos la asignación de anaqueles
  nuevos, repasar con el equipo los 3 errores que más salieron en las muestras y seguir. Los recuentos no
  se pausan.

### 5.4 Al firmar y después

| Momento | Número | Lo esperado |
|---|---|---|
| Firma (paso 6) | Exactitud del inventario, límite inferior | ≥ 95 % (D-F3). Lo forzado cuenta como no verificado (G5) |
| Firma | Renglones sin resolver | 0, y ninguno llega al ajuste (G3) |
| Firma | Pasados a cero | Sólo Kepler ≤ 0, o buscados por otra persona (G4) |
| 60 a 90 días | Contado de menos con prueba de venta | ≤ 5 %, con la misma prueba que dio 13.6 % en PH |
| 60 a 90 días | Mejora contra Kepler | Se mide por primera vez. Hoy es una estimación (36 % a 79 % menos error) |

---

## 6. Decisiones de Edgar

| # | Decisión | Recomendación |
|---|---|---|
| **D-F10** | Qué hace la regla de alto temprano (§5.3) | Pausar 15 min la asignación de anaqueles nuevos, repasar los 3 errores más frecuentes de las muestras y seguir. Los recuentos no se pausan ✅ Edgar, 2026-12-04 |
| **D-F11** | ¿G1 niega el cierre o sólo avisa? (era D2 de la cadena) | **Niega**, con «aquí no está» firmado como salida. El aviso se probó 91 veces y no evitó un caso. ⚠️ **Revisada el 4-dic** ([todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §10.7): los productos de cada anaquel cambian, así que niega por **estructura** (cada nivel) y el mapa queda como lista de un toque ✅ Edgar, 2026-12-04 |
| **D-F12** | ¿Se puede forzar un cierre o una firma? (era D3 de la cadena) | **Sí, con motivo escrito y marca en cada renglón** (G5). Negarlo paraliza el piso; dejarlo mudo es lo que pasó el 2-dic ✅ Edgar, 2026-12-04 |
| D-F2, D-F3, D-F6, D-F7, D-F9 | Siguen abiertas en el plan | Sin cambio. **D-F7 (dueño y fecha) es la que destraba todo**: sin fecha no se puede programar el ensayo |

---

## 7. Lo que no se midió

- La regla de alto temprano supone contadores de 50 renglones y el mismo error para todos. Con lotes
  desiguales, la probabilidad cambia; se calibra en el ensayo.
- El 48 % de aceptado por Kepler es de una sola sucursal (Yurécuaro); el valor esperado real lo da el ensayo.
- No se midió cuántas capturas se perdieron por los descartes del teléfono (G6): hoy no dejan rastro, y eso
  es justamente la falla.
- No se verificó si los inventarios anteriores de las otras sucursales repiten la cadena de Yurécuaro: sólo
  Yurécuaro se contó con la Suite.
- Que PH migró sin carga inicial está medido: la carga del cambio de sistema (acta N-A-45 y ajuste N-A-30
  gemelos) existe en la ruta `01-006` el 26-jun y no en el almacén `01`, cuyo primer inventario en Kepler es
  el del 11-sep. No se midió cuánto del 77 % ajustado explica eso y cuánto el conteo.

---

## Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-04 | Anexo creado: las fallas de PH y de Yurécuaro cruzadas contra el plan de la opción C. Cinco fallas sin pieza y tres a medias (G1–G8), el banco de casos (Q5) y la regla de alto temprano (§5.3). Medido en `main`: 0 de 7 arreglos de la cadena hechos. Pedido por Edgar | Claude |
