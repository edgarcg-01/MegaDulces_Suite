# ICR · Anexo · Auditoría del PROCESO que construyó el módulo de conteo (2026-12-03)

> **Qué es.** Una auditoría de **cómo se diseñó y se construyó** el módulo de folios de conteo
> físico (`/almacen/inventory/sessions` y todo lo que cuelga de él), no de si el inventario de
> Yurécuaro salió bien. Busca **patrones de error de ingeniería** que se repiten, y los rastrea hasta
> el plan que los produjo.
>
> **Para:** Edgar (PM) y el equipo de desarrollo, **antes del siguiente inventario total**.
> Lo complementa, no lo repite: [errores del inventario de Yurécuaro](FASE_ICR_ANEXO_ERRORES_INVENTARIO_YURECUARO_2026-12-02.md)
> (qué falló en el piso) y [prevención y depuración](FASE_ICR_ANEXO_PREVENCION_Y_DEPURACION_2026-12-03.md).
>
> **Fuentes y nivel de evidencia.** El código en `main` (lectura), el historial de git del módulo y
> los anexos del plan. **No se consultó la base de producción.** Cada cifra cita su commit, archivo o
> línea; lo que no se midió se dice. Las cifras de líneas y commits se midieron el 2026-12-03.

---

## 0. Resumen en cinco frases

1. El plan **diagnosticó bien las reglas del negocio** (cuadre a cero, compuerta de cobertura,
   foto del corte, segregación de funciones) y **pasó por alto la forma del código**: máquina de
   estados, primitivos de unidad y de avance, modos del folio y un servicio de 6,435 líneas.
2. El plan tenía **sus propias compuertas** (capas en orden, tandas T0→T4, un archivo compartido
   se toca en serie, nada se suelta antes del conteo, cierre del piloto en febrero) y **ninguna se
   ejerció**: el plan se escribió el 1-dic en la tarde, se construyó entero esa noche y se usó en
   un inventario real al día siguiente.
3. Por eso **el primer ensayo de punta a punta fue el inventario real**: 14 defectos del sistema se
   arreglaron con la gente contando, y cada arreglo soltado recargaba los teléfonos.
4. La premisa más cara —**que insertar el documento en Kepler mueve la existencia**— no la puso a
   prueba ningún anexo; la palabra «disparador» no aparece en el plan.
5. Los mismos defectos se arreglan **varias veces** porque cada regla vive en la pantalla o en el
   método que la necesitó, no en una pieza compartida.

---

## 1. Qué hace el módulo

Lleva un inventario físico de punta a punta:

| Etapa | Qué hace | Dónde vive |
|---|---|---|
| Abrir | Folio con la foto del teórico (o del libro al corte), equipo, capitán, umbral | `openCount`, `openCycleCount` |
| Repartir | Cola de anaqueles con un dueño a la vez; ayuda por niveles | `inventory-rack-queue.service.ts` |
| Contar | Captura en teléfono, sin red, a ciegas, por nivel, en varias unidades | `submitCount`, pantalla del contador |
| Supervisar | Avance en vivo, gente, mapa, «atiende ahora» | detalle del folio, `supervisor/` |
| Vueltas | Dos conteos ciegos, recuentos, acta de cobertura | `advancePass`, `compuerta/` |
| Conciliar | Diferencias, causas, segunda firma, cuadre a cero | `computeDiscrepancies`, `reconcile` |
| Ajustar | Lotes N-A-30/N-D-30 a Kepler con fecha del corte, acuse, contraajuste | `ajuste-kepler/`, `kepler-inventario-sink.adapter.ts` |
| Informar | Indicadores, rastro por producto, informe para Dirección y Prevención | `indicadores/`, `informe/` |

**Tamaño medido:** ~32,000 líneas de backend en `libs/commercial/src/lib/commercial-inventory`,
**154 endpoints (63 escriben)**, ~25 tablas `inventory_count_*`, 31 páginas de inventario en el
frontend y **47 migraciones**, de las cuales **17 son del 1 al 3 de diciembre**.

**Uso real antes del 2-dic:** 14 folios en toda la historia, **0 reconciliados** (12 cancelados,
2 en conteo) según la línea base [A6] del plan. Ninguna segunda vuelta completa y ningún ajuste a
Kepler antes de Yurécuaro ([brecha de decisiones](FASE_ICR_ANEXO_BRECHA_DECISIONES_2026-12-01.md) §4).

---

## 2. Cómo se generó esta estructura (la línea de tiempo)

| Cuándo | Qué | Evidencia |
|---|---|---|
| jun–nov 2026 | Fases I, IC, ABC, M1–M59: el módulo crece por **frentes rápidos** sobre un solo servicio | 203 commits antes del 1-dic |
| 27-nov | Plan «por recorrido»: piloto en Yurécuaro el **1-dic** | [`FASE_ICR_INVENTARIO_POR_RECORRIDO`](FASE_ICR_INVENTARIO_POR_RECORRIDO.md) l.33 |
| 1-dic, día | Ensayos con el equipo: 192 renglones con 1.ª vuelta, **0 con 2.ª**, ningún cierre | brecha de decisiones l.230 |
| 1-dic, 21:25–23:51 | Plan nuevo de **cuadre a cero** en cuatro capas + 5 anexos de brecha y mapa de datos (~500 KB) | `d0755555d`, `53f5f1a73`, `7b2504282` |
| 1-dic | El plan fija **CIERRE: piloto en Yurécuaro el 28-feb-2027** y tandas T0→T4 en orden | [plan](FASE_ICR_PLAN_CUADRE_A_CERO.md) l.63, §14.3 |
| 2-dic, 00:00–01:00 | El PM entrega **23 decisiones** a los agentes; la 23 es «nada queda pendiente: se construye ya todo el plan» | [bitácora de agentes](FASE_ICR_ANEXO_BITACORA_DE_AGENTES_2026-12-02.md) §3 |
| 2-dic, 00:00–07:00 | ~20 agentes (A–T) construyen **todas las tandas a la vez**; lo compartido va a un commit de integración de 53 archivos y +4,561 líneas | `2b4d6e9a5` |
| 2-dic, 01:20 | Mini-simulación: 7 anaqueles, 11 productos, base local, una transacción | `c94b8a21a` |
| 2-dic, mañana | Auditoría visual y prueba de campo: 7 de los 14 arreglos del día salen de ahí | anexo de errores §1 |
| 2-dic, 15:24–19:06 | **Inventario real**: 2,319 productos, 57 anaqueles, 28 contadores, 4,779 capturas | anexo de errores, resumen |
| 2-dic, 11:33–18:34 | 14 arreglos del sistema, 6 de ellos de permisos, soltados con la gente contando | anexo de errores §1 |
| 3-dic, 09:40 | Se descubre que Kepler **no tiene disparadores**: el escritor no movía la existencia | `57a6b159b` |

**Del plan escrito al inventario real pasaron ~18 horas.** El plan decía febrero.

---

## 3. Auditoría del plan contra sus propias reglas

El plan es bueno en lo que pide. El problema es que **lo que pide no se cumplió**, y nadie lo frenó.

| # | Lo que el plan exigía | Dónde | Lo que pasó |
|---|---|---|---|
| 1 | Cierre del piloto el **28-feb-2027** | plan l.63 | Se usó en un inventario real el 2-dic |
| 2 | «Las capas van **en orden** (C0 → C1 → C2 → C3): dentro de una capa hay paralelo; entre capas, no» | plan §12.4 | Las cuatro capas en paralelo la misma noche (decisión 23) |
| 3 | Tandas T0→T4; **T4 (pantallas) exige T3 y las capas 3 y 4 escritas** | plan §14.3 | Capa 4 escrita a las 21:50; pantallas construidas desde las 00:00 |
| 4 | «Dos items sobre el mismo archivo **van en serie**» | plan §12.4 | Varios agentes editaron `inventory-count.service.ts` a la vez; «las mutaciones de C reescribieron `inventory-count.service.ts` ~20 s cada una» (bitácora §6) |
| 5 | «**La red de seguridad va primero**»: prueba contra base real para los 7 endpoints que escriben, **antes** de cambiar su lógica | plan §14.1 principio 1 | La red (agente N, T0) se construyó la misma noche y en paralelo con los agentes que cambiaban esa lógica, no antes |
| 6 | «Mañana 2-dic no cambia (**nada se suelta antes del conteo**, P5)» | plan l.625 | Se soltó el módulo reconstruido entero, y 14 arreglos durante el conteo |
| 7 | El escritor a Kepler «con fecha del corte, idempotente y registrado» | plan §14.1 principio 5 | Se cumplió en el diseño; **nadie midió si escribir el documento mueve la existencia**. La fecha también quedó mal (3-dic) y se corrigió con un script |
| 8 | Se ejerce cuando Edgar firme P1–P4 | plan l.332 | No hay registro de esa firma en el plan ni en la bitácora |
| 9 | «Mucho dinero, poco esfuerzo» y DoD de 7 puntos del método | `METODO_DE_TRABAJO.md` | El cierre del 2-dic se hizo **sin acta de cobertura firmada** y el ajuste se aplicó **sin el reconteo** que el propio reporte recomendaba (anexo de errores §3) |

⛔ **El patrón:** el plan **declaraba** las compuertas pero **no tenía quién las hiciera valer**. El
mismo agente era PM, integrador y autor de las decisiones (26 de 58 en la brecha de decisiones las
tomó Claude), y la fecha del evento real nunca entró como restricción al plan: el plan decía febrero
mientras la brecha de decisiones (l.231) anotaba que el conteo real era «mañana».

---

## 4. Los patrones de error de ingeniería, con evidencia

Para cada patrón: qué se ve en el código, cuántas veces se pagó y **si el plan lo vio antes**.

### 4.1 La máquina de estados del folio es implícita

- **Qué se ve:** el estado es texto suelto. `inventory-count.service.ts` tiene ~45 asignaciones de
  `status` y cada método vigila sus propias transiciones. El CHECK de la tabla admite `open` y
  `ready_to_reconcile`, que nadie escribe ([sesiones](../../../apps/view/src/app/modules/comercial/pages/comercial-inventory-sessions.component.ts) l.1-6).
- **Cuántas veces se pagó:** las guardas llegan **una por incidente**:
  - `[ICR.T1.D1]` `computeDiscrepancies` regresaba a revisión un folio reconciliado y el ajuste se
    aplicaba **dos veces** (`755f00dfd`).
  - `[ICR.M32]` «Calcular discrepancias» era una puerta de un solo sentido: ninguno de los 22
    endpoints de escritura regresaba un folio de `review` a `counting`. Se arregló **ocultando el
    botón**, no en el servidor (`66883e4ba`).
  - `[ICR.Z1.6]` «calcular» era una puerta lateral para saltarse el acta.
- **¿El plan lo vio?** **No, y dio falsa seguridad**: la brecha de backend marcó «Un reconciliado
  no se toca → **CONSERVAR**» (l.109) revisando sólo `resolveItem`.

### 4.2 Las reglas del negocio se derivan en cada pantalla

- **Avance al 100 % con la mitad por contar:** arreglado en la lista (`[ICR.M23]`, 30-nov) y otra vez
  en el detalle (`[ICR.M32]`, 1-dic: «es el MISMO defecto que no porté»), y sigue abierto en la barra
  del supervisor (`[ICR.M19]`, anexo de errores §1b). `items_counted` no se corrigió porque «otra
  pantalla lo usa con ese significado»: se protegió un campo ambiguo y el cálculo quedó en el frontend.
- **Unidades:** **29 de 127 commits** del módulo desde el 20-nov tratan de unidad, caja, equivalencia
  o kilos. En el inventario real quedaron unidades sin normalizar («500», «CAJA», «KGS» junto a CJA y
  KG) y 38 productos caja contra paquete. `docs/UNIDADES_DE_MEDIDA.md` ya existía.
- **«Lo no contado no es cero»:** arreglado en tres lugares (`[IC.F20]` «defensa en profundidad»,
  `[ICR.M45]`, `[ICR.Z1.24]`). Lo que el teléfono descarta **no llega al servidor** y no se puede
  auditar (anexo de errores §1b renglón 3).
- **¿El plan lo vio?** **Vio los síntomas, no la causa.** Capa 3 (l.458) y capa 4 (`ICR.UI.4`) piden
  que «cobertura» y «avance» cuenten lo mismo, pero el remedio es un cruce entre pantallas, no una
  definición única. La brecha de backend marcó «Unidad declarada y factor» como **CONSERVAR** (l.68).

### 4.3 Un servicio que lo hace todo, y un código que se lee como bitácora

- `inventory-count.service.ts`: **6,435 líneas, 83 métodos**. `submitCount` mide ~900 líneas,
  `openCount` ~435, `reconcile` ~350. Cita **374 claves de ticket** en sus comentarios: el comentario
  explica por qué el parche es correcto y el parche se queda.
- `comercial-inventory-count.component.ts`: **4,518 líneas**.
- **Consecuencia directa:** como todo item toca el mismo archivo, el trabajo en paralelo obligó a
  «piezas propias» + un commit de integración gigante, y los defectos aparecieron en las uniones
  (tipos, `any`, specs rojas por textos de otro agente; bitácora §6).
- **¿El plan lo vio?** **No.** La brecha cita el servicio hasta la línea 4087 sin comentar su tamaño;
  partió la pantalla P3 («cuatro pantallas en una») pero no el servicio.

### 4.4 Cada modo del folio es una bandera que cruza todo el código

- Total, cíclico, ciego, cuadre a cero y prueba se ramifican en todos lados: el folio de prueba tiene
  **~67 referencias en 10 archivos** (cola, compuerta, informe, ajuste, exportación, candado de SKU);
  `esCuadreACero` y sus variantes aparecen en 9 archivos.
- **Se pagó:** el folio de prueba chocó con el real el día del conteo (`eeeaa6b2e`, `4a56daa57`).
- **¿El plan lo vio?** **Lo prescribió.** Brecha de backend l.173: «La regla nueva tiene que depender
  del tipo/ritmo»; brecha de pantallas l.79: «modo cuadre a cero»; capa 3 agrega «P1-pre» y «P1-rec»
  como modos de la misma pantalla.

### 4.5 Un valor por defecto que apaga la seguridad

- `recount_threshold_pct NOT NULL DEFAULT 0` y los candados preguntan `if (umbral > 0)`: **8 de 8
  folios** de la historia (al 27-nov) tenían la red de recuento apagada (`[ICR.M7]`).
- **¿El plan lo vio?** Lo vio y lo difirió: «no se inventa la tolerancia (es de Edgar)» (brecha de
  decisiones C7). La decisión 21 fijó después 5 % por defecto.

### 4.6 Un supuesto sobre Kepler que nadie midió antes de escribir

- El 27-nov se dio por hecho «el ajuste se escribe en Kepler» (`1af0ac6c9`). El 3-dic, al aplicar el
  ajuste de Yurécuaro, se encontró que **Kepler no tiene disparadores**: el escritor insertaba el acta,
  la entrada y la salida, y **no movía ni una pieza** (`57a6b159b`). El mismo día, redondeo a 2
  decimales en una base de 3 (`d4b223cd1`) y fecha equivocada (`701da5e14`).
- **El arreglo es la deuda de más riesgo del módulo:** el escritor ahora **replica el programa de
  Kepler** (kárdex `kdij`, saldo `kdil`/`kdik`, costo promedio) por ingeniería inversa de 2,240
  renglones. Si el programa cambia, el escritor diverge en silencio.
- **¿El plan lo vio?** **No.** La brecha de backend (l.104) dice «NO SE HA EJERCIDO CONTRA KEPLER. Ni
  una vez», pero se preocupa por **qué número** escribir, no por **si escribir mueve la existencia**.
  El mapa de datos (l.255) declara que no consultó las llaves de `kdil`, `kdij` ni `kdm1`.

### 4.7 «En vivo» quiere decir «recargar todo»

- Cada evento del socket recargaba el tablero completo del supervisor: ~1 MB casi cada segundo
  (`76710e8d7`). Antes ya había 429 a media cuenta (`[ICR.M30]`).
- **Se trató el síntoma:** un tope de una recarga cada 10 s (`auditTime(10_000)`, [detalle](../../../apps/view/src/app/modules/comercial/pages/comercial-inventory-session-detail.component.ts) l.1206),
  reintentos automáticos del 429 y un límite de peticiones más alto. El evento sigue sin traer lo que
  cambió. El consumo de batería quedó **NO MEDIDO**.
- **¿El plan lo vio?** **No, y lo presupuso:** capa 4 (l.333) «la lista se refresca cada pocos
  segundos», sin presupuesto de carga.

### 4.8 Los permisos se descubrieron en el piso

- **54 endpoints** exigen la misma clave, `SUPERVISAR`. La separación entre contador y supervisor llegó
  por partes (`[ICR.M27]`, `[ICR.M28]`, `[ICR.M57]`, `[ICR.UI.16]`), y el día del conteo hubo **6 commits
  de permisos** con 11 cuentas inactivas descubiertas esa misma tarde.
- **¿El plan lo vio?** **Sí, con fuerza** (capa 3 l.72: «`SUPERVISAR` es una llave de cinco oficios»),
  pero no lo convirtió en un paso de preparación con fecha (regla 20 de `CLAUDE.md`).

### 4.9 El flujo operativo se descubrió construyendo la pantalla

- El panel del supervisor se rehízo **tres veces en un día** (`[ICR.UI.9]`, `[ICR.UI.12]`, `[ICR.UI.14]`);
  la compuerta pedía pasos imposibles en el piso (`[ICR.Z1.24]`).
- **¿El plan lo vio?** **Lo provocó:** capa 3 y capa 4 se escribieron el mismo día con C0–C2 abiertos y
  **18 preguntas sin contestar**; capa 4 detecta que «dos anexos dicen cosas distintas del supervisor»
  (l.1360) y aun así se construyó esa noche.

### 4.10 Se construyó a lo ancho antes de cerrar un solo folio

- ABC, IRA, indicadores, rastro, informe, investigación, riesgo y ~25 tablas, **antes** de que un folio
  completo recorriera abrir → contar → conciliar → ajustar.
- **¿El plan lo vio?** Vio el síntoma («sirvió para endurecer la captura… **no para medir el cierre**»,
  brecha de decisiones l.234) y **prescribió más ancho**: 23 interfaces, 11 nuevas, etapas 1–3 y 5–7
  completas.

### 4.11 El primer ensayo de punta a punta fue el inventario real

- La simulación (`c94b8a21a`) fue de 7 anaqueles y 11 productos, en base local, sin teléfonos reales,
  sin red lenta, sin service worker, sin permisos reales y sin concurrencia. El inventario real: 57
  anaqueles, 2,319 productos, 28 personas.
- Lo que sólo el piso enseñó: despliegues que recargaban los teléfonos, cola que mandaba a 14 de 14 al
  mismo pasillo, lector físico que escondía el teclado, cola sin red que subió hasta 1 h 53 min tarde.
- **¿El plan lo vio?** Todo lo no medido se mandó «a la piloto» (capa 3 l.385, l.471), y la piloto era
  una tienda real. Ningún anexo recomienda posponer.

### 4.12 Pruebas verdes que no medían

- Hubo que corregir «33 pruebas rancias» (`a1d7d1e89`) y specs que **no cargaban** (`[IC.F1]` dos veces,
  `[ICR.M8]`). Un verde que no corre no es un verde.

---

## 5. Causas raíz

| Causa | Patrones que explica |
|---|---|
| **Se saltó el método de capas.** Estado, unidad, «sin contar» contra cero, avance y modo nunca quedaron como piezas base en C0/C1; cada pantalla o método los resolvió por su cuenta | 4.1, 4.2, 4.4, 4.5 |
| **La planeación miró las reglas del negocio y no la forma del código.** Ningún anexo propuso partir el servicio, hacer explícitos los estados, un primitivo de unidad o el modo como política; todo fue aditivo | 4.1, 4.3, 4.4 |
| **La fecha del evento real no fue una restricción del plan.** El plan decía febrero y el conteo era al día siguiente; las compuertas del plan no tenían quién las hiciera valer | 4.9, 4.10, 4.11, sección 3 |
| **Velocidad con agentes en paralelo sobre un monolito.** El paralelo exige archivos separados; aquí todo pasa por un archivo, así que el paralelo produjo integraciones gigantes y defectos en las uniones | 4.3, 4.12 |
| **Premisas externas no medidas** (Kepler mueve la existencia; el tiempo real cabe en recargas) | 4.6, 4.7 |

---

## 6. Qué cambiar en el proceso, con criterio verificable

| # | Cambio | Criterio de terminado |
|---|---|---|
| 1 | **Fecha del evento como compuerta.** Un inventario total sólo se abre con el módulo en una versión que pasó el ensayo del punto 6 **antes** de esa fecha; si no, se cuenta con la versión anterior o se mueve la fecha | El acta de apertura cita el commit ensayado; prueba negativa: abrir con otra versión da 409 |
| 2 | **Máquina de estados en un solo archivo** (`folio-estados.ts`): tabla de transiciones, un único candado en el servidor, y una spec que recorre la matriz completa | Ningún `update({ status })` fuera de ese archivo (compuerta `grep`); la spec falla si se agrega un estado sin transición |
| 3 | **Piezas base en C0/C1:** `Cantidad { valor, unidad, factor, medido }` con unidad de lista cerrada; «sin contar» como `null` con tipo; avance y cobertura calculados **una vez**, en el servidor | Las pantallas no calculan avance (compuerta `grep`); `check:unidades` en verde sobre el módulo |
| 4 | **Partir `inventory-count.service.ts`** por etapa: apertura, captura, vueltas, conciliación, escritura a Kepler. Los comentarios de historia salen al tracker | Ningún archivo del módulo por encima de ~1,000 líneas; los agentes en paralelo sin archivo compartido |
| 5 | **El modo del folio como política** (`PoliticaDeFolio` por tipo); el folio de prueba como **almacén de práctica**, no como bandera | Las referencias al folio de prueba fuera de la política bajan de ~67 a 0 |
| 6 | **Ensayo de piso obligatorio**: un folio total en un almacén de práctica, con los teléfonos reales y su lector, red lenta, ≥10 personas, las dos vueltas, la compuerta, el cierre y un ajuste **ensayado** contra Kepler | Acta del ensayo con su commit; las fallas del ensayo cerradas antes de la fecha |
| 7 | **Escritor a Kepler contra un testigo:** antes de cada cambio, capturar un documento igual **a mano en Kepler** y comparar kárdex y saldo renglón por renglón contra lo que escribe la Suite | Spec de equivalencia contra un documento hecho por el programa; prueba negativa con un renglón alterado |
| 8 | **Eventos con lo que cambió**, no recargas; presupuesto de carga por pantalla (KB por minuto por supervisor) | Medido con 4 supervisores y 28 contadores simulados, por debajo del presupuesto |
| 9 | **Despliegues congelados durante un conteo vivo**, salvo el arreglo que el conteo necesita | El vigía no despliega con un folio total en `counting` sin una marca explícita |
| 10 | **Permisos y cuentas del equipo verificados el día anterior**, por las tres vías (rol, persona, folio) | Lista del equipo con su verificación firmada en el acta de apertura |
| 11 | **El PM no es también el que decide y el que integra.** Las decisiones que cambian el alcance o la fecha las firma Edgar; las compuertas las corre un verificador que no construyó | Cada decisión con firmante en la bitácora; la integración con el veredicto del verificador citado |

---

## 7. Lo que esta auditoría no midió

- **No se consultó prod**: las cifras de uso salen de la línea base [A6], de comentarios del código y
  del anexo de errores. La cifra «8 de 8 folios» es del 27-nov; «14 folios, 0 reconciliados» es del 1-dic.
- La clasificación de commits por tema (29 de 127 sobre unidades) es **por palabras del asunto**: puede
  contar de más o de menos.
- Las líneas de los anexos citadas salen de dos lecturas por agentes, verificadas a mano en las tres
  más cargadas (brecha de backend l.104, l.109 y l.173; brecha de decisiones l.229-234).
- No se midió cuánto del código actual es **muerto** (endpoints sin pantalla, como `aisle-progress`).

---

## Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-03 | Auditoría del proceso: 12 patrones de error de ingeniería con evidencia, el plan auditado contra sus propias compuertas y 11 cambios de proceso con criterio verificable. Pedido por Edgar | Claude |
