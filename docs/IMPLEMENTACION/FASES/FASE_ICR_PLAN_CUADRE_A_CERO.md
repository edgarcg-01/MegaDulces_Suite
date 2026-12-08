<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — 94 KB, 998 líneas, 28 secciones.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Buscá tu tema acá y leé sólo ese tramo: `sed -n 'DESDE,HASTAp' docs/IMPLEMENTACION/FASES/FASE_ICR_PLAN_CUADRE_A_CERO.md`.
> Lo genera `npm run docs:indices` — no lo edites a mano.

| Desde | Hasta | KB | Sección |
|---:|---:|---:|---|
| 40 | 133 | 7 | Fase ICR — Inventario físico total con «cuadre a cero»: qué se busca, cómo se construye y cuándo está terminad |
| 134 | 149 | 2 | Por qué, en nueve datos |
| 150 | 163 | 1 | Qué NO incluye |
| 164 | 179 | 1 | Las nueve etapas |
| 180 | 198 | 2 | Etapa 0 · Reglas madre |
| 199 | 220 | 2 | Etapa 1 · Planeación (4 a 2 semanas antes) |
| 221 | 241 | 2 | Etapa 2 · Preparación física (2 semanas a 1 día antes) |
| 242 | 259 | 1 | Etapa 3 · Corte (la hora cero) |
| 260 | 288 | 3 | Etapa 4 · Conteo |
| 289 | 317 | 3 | Etapa 5 · Cobertura, recuento dirigido y muestra (antes de liberar a la cuadrilla) |
| 318 | 344 | 2 | Etapa 6 · Conciliación: cero diferencias sin explicar (mismo día o al siguiente) |
| 345 | 366 | 2 | Etapa 7 · Ajuste y cierre contable y fiscal (día +1 a +10) |
| 367 | 395 | 3 | Etapa 8 · Indicadores y lecciones (antes de 14 días, y cada trimestre) |
| 396 | 420 | 2 | 9. Errores típicos y la etapa que los previene |
| 421 | 435 | 1 | 10. Lo que no tiene evidencia (y cómo se va a medir) |
| 436 | 448 | 1 | 11. Cómo se va a expandir este plan |
| 449 | 490 | 3 | 12. Cómo se construye: Claude de PM, agentes de desarrollo |
| 491 | 540 | 4 | 13. Cómo se evalúa una interfaz de esta fase |
| 541 | 709 | 14 | 14. Capa 2 · Construcción por capas: la opción C y lo que falló |
| 710 | 740 | 3 | 15. Dos principios que atraviesan todo el trabajo |
| 741 | 768 | 3 | 16. Capa 3 · Usuarios e interfaces (resumen y decisiones del PM) |
| 769 | 803 | 5 | 17. Capa 4 · Diseño por usuario (resumen y decisiones del PM) |
| 804 | 893 | 11 | 18. Las preguntas de Edgar del 2026-12-01, y dónde se resuelven |
| 894 | 942 | 3 | 19. Cuántos supervisores y qué hacen (Edgar, 2026-12-01) |
| 943 | 969 | 2 | 20. Decisiones |
| 970 | 984 | 2 | 21. Riesgos y bloqueos |
| 985 | 1019 | 2 | 22. Definición de terminado |
| 1020 | 1038 | 7 | Bitácora |

<!-- INDICE-AUTO:FIN -->
# Fase ICR — Inventario físico total con «cuadre a cero»: qué se busca, cómo se construye y cuándo está terminado

> **Qué es este documento.** El plan de **qué se busca en cada etapa** de un inventario físico total
> con cuadre a cero, de las reglas madre a los indicadores. Es la **primera capa** de un plan que se
> va a expandir tres veces (§11): (2) las capas de desarrollo de cada etapa, (3) los usuarios y las
> interfaces que cada etapa necesita, y (4) el diseño de interfaz según el usuario.
>
> **De dónde sale cada cosa.**
> - **[I]**: la [investigación](FASE_ICR_ANEXO_INVESTIGACION_CUADRE_A_CERO_2026-12-01.md), con fuentes públicas (GAO-02-447G, ISA/NIA 501, LISR/CFF/LIVA/RLISR, NIF C-4, estudios académicos, firmas de conteo).
> - **[A1]…[A9]**: el [análisis de línea base](FASE_ICR_ANEXO_ANALISIS_LINEA_BASE_2026-12-01.md), generado contra prod en sólo lectura por [`analisis-cuadre-a-cero.js`](../../../database/scripts/icr/analisis-cuadre-a-cero.js).
> - **[A10]**: la medición del evento, que todavía no existe.
> - **[R]**: recomendación propia, sin fuente directa.
> - **[opción C]**, **[todo]**, **[por qué falló]**, **[PREV]** y **[errores]**: los anexos del 2 al 4 de diciembre (tabla «Cómo está armado este plan», abajo).
> - Una cifra sin corchete **no existe**: se escribe **NO MEDIDO**.
>
> Reemplaza a [`FASE_ICR_INVENTARIO_POR_RECORRIDO`](FASE_ICR_INVENTARIO_POR_RECORRIDO.md), que queda
> como historia. Pedido por Edgar el 2026-12-01: *«necesito primero un plan de lo que se busca etapa
> por etapa»*.

> ⭐ **Reestructurado el 2026-12-04 con el método nuevo**, a pedido de Edgar (*«estructura nuevamente el
> plan en base a la nueva metodología»*). Tres cosas cambiaron desde el 1-dic:
>
> 1. **El método de conteo es la opción C** (D-F1 y D-F8, Edgar, 2026-12-03). Se cuenta una vez, se
>    recuenta lo dudoso y se firma por un número medido. Antes se contaba todo dos veces.
> 2. **Se midió en qué falló el sistema**: 101 hallazgos más 3 defectos que ya estaban escritos y se
>    repitieron. Cada uno entra aquí como pieza con su prueba.
> 3. **El plan se ordena por capas** (C0 dato → C1 reglas → C2 servicios → C3 pantallas), como manda el
>    [método de trabajo](../../METODO_DE_TRABAJO.md), y cierra con su definición de terminado (§22).
>
> Las etapas 0 a 8 («qué se busca») se conservan, con la 4 y la 5 reescritas para la opción C. La §14
> anterior (tandas T0–T4, construidas en una noche entre el 1 y el 2 de diciembre) se reemplaza; la
> versión anterior está en git, `46d753d88`.

```
OBJETIVO: que cada tienda cierre su inventario físico total con «cuadre a cero» contando UNA vez, y que
          se firme sólo cuando un número medido dice que quedó exacto: sin borrar mercancía real, sin
          perder capturas y con cada peso de diferencia explicado o declarado.
MÉTODO:   opción C (D-F1 y D-F8, Edgar, 2026-12-03): una vuelta ciega · recuento dirigido con tres
          testigos · muestra 13 + 13 por contador · filtro de Kepler · firma si la exactitud del
          inventario llega a la meta.
MÉTRICAS: (1) inventarios totales cerrados con acta de cobertura y firma por exactitud
              HOY 0 (2026-12-04): Yurécuaro se ajustó en Kepler sin acta firmada; PH se contó en Kepler,
              en papel → META 1, en la siguiente sucursal
          (2) exactitud del inventario que se firma (límite inferior)
              HOY NO MEDIDA (89.2 % en la simulación sobre Yurécuaro) → META ≥ 95 % (D-F3)
          (3) desacuerdos causados por el sistema (anaquel, unidad, captura doble)
              HOY 63 % de los desacuerdos (Yurécuaro) → META < 10 %
          (4) capturas rechazadas o descartadas sin motivo guardado en el servidor
              HOY 327 de 1,711 en la tarde de Yurécuaro, sin motivo en ninguna → META 0
          (5) contado de menos con prueba de venta
              HOY al menos 13.6 % (PH, Kepler, 11-sep) → META ≤ 5 %, medido de 60 a 90 días después
CAPA TOPE: C3
ÁREA:      Comercial (Operaciones de tienda) + Contraloría/Fiscal
DUEÑO:     Edgar (firma) y Claude (PM del día a día) — D-F7, Edgar, 2026-12-04. Tablero PM #129
CIERRE:    ensayo de piso el lunes 2026-12-07 (R6); «Inventario 13+13» el martes 2026-12-08 en
           La Piedad Abastos (02) — D-F7. Cierre comprometido en el tablero: 2026-12-08.
           Trabajo por objetivos y entregables: FASE_ICR_ESPECIFICACION_INVENTARIO_13-13.md §9
ESTADO:    🔨 · etapas 0–8 escritas (1-dic) · método opción C (3-dic) · plan por capas (4-dic) ·
           construcción de la opción C ⬜
```

### Cómo está armado este plan

| Parte | Secciones | Qué contesta |
|---|---|---|
| **1 · Qué se busca** | Etapas 0 a 8, §9 a §11 | Qué tiene que pasar en cada etapa del inventario y cuándo está terminada |
| **2 · Cómo se construye** | §12 a §19 | Quién construye, cómo se evalúa una interfaz, **las capas C0→C3 con cada pieza** (§14), usuarios y diseño |
| **3 · Cómo se cierra** | §20 a §22 | Decisiones pendientes, riesgos con dueño y la definición de terminado con sus siete niveles de verificación |

**Los anexos y para qué sirve cada uno.** Este plan manda sobre ellos. El detalle vive en el anexo; aquí
sólo va lo que ordena el trabajo.

| Anexo | Qué tiene | Su papel hoy |
|---|---|---|
| [Opción C](FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md) | El método paso a paso, la simulación sobre Yurécuaro, las piezas con su prueba y los requisitos (§13) | **Fuente del método** y del detalle de cada pieza |
| [Todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) | 101 hallazgos con `archivo:línea`, el orden de arreglo, V1–V7 y el cruce con lo ya escrito (§10) | **Fuente de lo que se arregla** |
| [Por qué falló](FASE_ICR_ANEXO_POR_QUE_FALLO_Y_COMO_NO_VUELVE_2026-12-04.md) | Las fallas de PH y Yurécuaro contra el plan; las piezas G1–G8 | Cruce falla → pieza |
| [Prevención y depuración](FASE_ICR_ANEXO_PREVENCION_Y_DEPURACION_2026-12-03.md) | La cadena C1–C7 que produjo el faltante publicado | Casos de prueba (Q5) |
| [Errores del día](FASE_ICR_ANEXO_ERRORES_INVENTARIO_YURECUARO_2026-12-02.md) | Lo que pasó el 2 y 3 de diciembre, hora por hora | Historia |
| [Auditoría del proceso](FASE_ICR_ANEXO_AUDITORIA_DE_PROCESO_2026-12-03.md) | Los 12 patrones de ingeniería que produjeron el módulo | Reglas de construcción (§14.1) |
| [`inventario-fisico.md`](../../MODULOS/inventario-fisico.md) | Los 41 defectos medidos del 25 al 27 de noviembre | Deuda escrita; los abiertos bloquean (D-F13) |
| Capas 3 y 4, brechas, investigación, línea base | Los anexos del 1-dic | Siguen vigentes donde este plan no dice otra cosa |

**Las piezas tienen un prefijo por origen:**

- **R, F, Q, P**: del anexo de la opción C.
- **G1–G12**: de las fallas medidas.
- **S, T, I**: hallazgos del anexo «todo en lo que fallamos» (servidor, teléfono, interfaces).
- **M-F**: defectos de `inventario-fisico.md`.
- **DG1–DG5**: decisiones de diseño de §17. Se llamaban G1–G5 y se renombraron para no chocar con las
  piezas de las fallas.

---

## Por qué, en nueve datos

| # | Dato | Medición |
|---|---|---|
| 1 | **Ya se hace un trimestral, pero en Kepler, y cuadra poco**: en septiembre, entre **23.3 % y 61.1 %** de los productos contados no llevaron ajuste. La referencia publicada es 95–98 % | [A1] · [I: GAO] |
| 2 | ⭐ **Lo no contado conserva su saldo y casi todo es fantasma**: después del último inventario, **48–550 productos por tienda** no se contaron y siguen en positivo; **77–95 %** no se ha vendido desde entonces, contra **10–23 %** de lo que sí se contó (control) | [A3] |
| 3 | **Hay 191–794 productos en negativo por tienda** | [A2] |
| 4 | ⛔ **El valor de las diferencias de Kepler no es confiable**: un producto de 60 g quedó valuado a $949.25 la pieza (costo de caja) | [A1b] |
| 5 | **La Suite nunca terminó un inventario**: 14 folios, 0 reconciliados (al 1-dic). Yurécuaro, el 2-dic, se ajustó en Kepler sin acta de cobertura firmada | [A6] · [errores §3] |
| 6 | ⭐ **Contar dos veces no dio seguridad**: en Yurécuaro las dos vueltas ciegas coincidieron en **66.8 %** de los productos, y la segunda se equivocó más que la primera | [opción C §2] |
| 7 | **El faltante publicado salió de lo que nunca se resolvió**: **$147,125 de $234,106 (63 %)** vienen de renglones sin cantidad fijada, y **415** renglones pasaron a cero sin recuento | [prevención] · [todo §1, F9] |
| 8 | **En PH, al menos 13.6 % se contó de menos**, con prueba de venta, y sólo 7 de 120 hojas salieron limpias | [opción C §2b] |
| 9 | **El sistema falló en código, teléfono, interfaces y pruebas**: 101 hallazgos. Ejemplos: el anaquel equivocado aceptado sin aviso, 1 de cada 5 capturas de la tarde rechazada sin que el teléfono lo dijera, y pruebas que no pueden ponerse en rojo. **3 de esos defectos ya estaban escritos y abiertos** | [todo §0, §10] |

---

## Qué NO incluye

| Lo que alguien podría suponer | Por qué no entra |
|---|---|
| El cuadre a cero en los conteos **cíclicos** | Sólo aplica a folios totales. Los cíclicos conservan su regla (§14.1, principio 4) |
| Contar todo dos veces | Lo reemplaza la opción C. La vuelta 2 ciega **se retira del código**, no sólo del plan (G11) |
| Un porcentaje de acierto por persona | La muestra 13 + 13 **separa**, no mide: dice «aprobado» o «a recuento» (opción C §3, paso 4) |
| Escribir en Kepler sin acuse ni fecha del corte | El ajuste va contra la foto del corte, idempotente y con acuse (etapa 7) |
| Rehacer los expedientes de Prevención | Se integran como catálogo de causa raíz (§16, U6); su pantalla propia queda fuera |
| Otras sucursales antes del ensayo | Sin ensayo, la sucursal cuenta con la versión anterior o se mueve la fecha (R1, R6) |
| Arreglar todo lo que reportaron las cuatro revisiones antes de contar | Entra lo del mínimo (§14.5). Lo demás va al grupo 8, con nombre en el tracker |

---

## Las nueve etapas

| Etapa | Qué se busca | Cuándo |
|---|---|---|
| **0 · Reglas madre** | Que todos cuenten con las mismas reglas | Se fijan una vez |
| **1 · Planeación** | Que el día del conteo no haya improvisación | T-4 a T-2 semanas |
| **2 · Preparación física** | Que lo que se va a contar esté ordenado, separado y sin pendientes | T-2 semanas a T-1 día |
| **3 · Corte** | Saber exactamente qué cifra se compara y qué movimientos quedan fuera | El día, hora cero |
| **4 · Conteo** | Contar todo lo que existe, una sola vez, sin ver el teórico, sin poder anotar mal ni perder una captura | El día |
| **5 · Cobertura, recuento y muestra** | **Probar que no se saltó nada y medir qué tan exacto quedó** antes de aplicar el cero | El día, mientras se cuenta y antes de liberar a la cuadrilla |
| **6 · Conciliación** | Que cada diferencia tenga su causa | Mismo día o el siguiente |
| **7 · Ajuste y cierre** | Que el resultado quede en el ERP, en la contabilidad y defendible ante el SAT | Día +1 a +10 |
| **8 · Indicadores y lecciones** | Saber si mejoró, y por qué | Antes de 14 días, y cada trimestre |

---

## Etapa 0 · Reglas madre

**Qué se busca:** que el método esté fijado **antes** de cualquier conteo, y que nadie lo reinterprete el día del evento.

| Regla | Qué dice | Por qué |
|---|---|---|
| **Cuadre a cero** | La existencia final es exactamente lo contado. Lo no contado queda en **0**. Un negativo no encontrado pasa a **0**. El ajuste es absoluto | Definición de Edgar (2026-12-01). Dato 2 y dato 3 [A3, A2] |
| **La cobertura es el control principal** | El cero no se aplica sin probar que se recorrieron **todas** las ubicaciones | Con cuadre a cero, un rack saltado **borra mercancía real** [R]; ante el SAT, un faltante se presume venta (LIVA arts. 8 y 11; CFF art. 59 fr. V) [I] |
| **Separación de funciones** | Quien custodia la mercancía no cuenta, no captura el ajuste y no lo aprueba | El control más fuerte del GAO [I] |
| **No se ajusta antes de investigar** | Primero recuentos e investigación, después el ajuste | GAO, textual [I] |
| **Cero diferencias sin explicar** | Cada peso tiene una causa. Lo que no se explica se declara como **merma desconocida**; nunca se fuerza | Conciliación bancaria; un ajuste sin causa es señal de fraude [I] |
| **Neta y bruta, juntas** | Se publican la diferencia neta y la bruta | Un faltante y un sobrante se cancelan y esconden errores [I] |
| **Se cuenta una vez y se firma por exactitud** | Una vuelta ciega; el segundo conteo es dirigido y una muestra por contador. El acta se firma sólo si la exactitud del inventario llega a la meta, no porque se terminó de contar | D-F1, D-F8 (Edgar, 2026-12-03). Contar dos veces dio 66.8 % de acuerdo en Yurécuaro [opción C §2] |
| **Lo escrito y abierto bloquea** | Un defecto documentado y abierto sobre el camino de captura impide abrir un folio real sin la firma de Edgar | D-F13, propuesta. Tres defectos escritos se repitieron en Yurécuaro [todo §10.1] |

**Terminada cuando:** las ocho reglas están escritas en el instructivo y firmadas por Edgar. Ya firmó la primera (2026-12-01) y la séptima (2026-12-03).

---

## Etapa 1 · Planeación (4 a 2 semanas antes)

**Qué se busca:** que el día del conteo **no haya ninguna decisión pendiente**: quién, cuándo, dónde, cuántos y con qué reglas.

| Qué se hace | Detalle | Fuente |
|---|---|---|
| **Un responsable único del evento** | Un coordinador para la red y un capitán por evento, de **otra** sucursal u oficina | [I: GAO] |
| **Fecha con la tienda cerrada** | **Domingo**: en 90 días hubo 5 documentos de venta en domingo, contra 1,825–5,053 los otros días | [A8] |
| **Instructivo escrito** | Método, corte, roles, unidades, tolerancias, causas, qué no se cuenta. Se revisa cada 1–2 años | [I: GAO, NIA 501 A4] |
| **Mapa de la tienda** | Cada mueble, rack y nivel con número único: **tienda, bodega, andén, zonas de dañado, devolución y consignación, y camionetas de ruta**. Se corrigen ubicaciones duplicadas. El capitán **cuenta las ubicaciones físicas** para tener contra qué comparar el mapa | [I: Rally House, RGIS] · hoy sólo 2 de 8 tiendas tienen ubicaciones dadas de alta [A5] |
| **Cuadrilla dimensionada con el ritmo propio** | No hay estándar público confiable: el ritmo se mide en la piloto | [I] · ritmo propio **NO MEDIDO** (27 capturas en el arranque [A7]) |
| **Roles** | Coordinador, capitán, supervisor (**1 por cada 8 contadores**), contadores, recuento, mesa de control, encargado (sólo atestigua), Contraloría | [I: GAO] |
| **Equipo de recuento dimensionado** | Por el tamaño esperado de la lista de «pasan a cero»: **48–550 productos por tienda** | [A3] |
| **Verificación del día anterior** | Cuentas activas, permisos por las tres vías (rol, persona y asignación al folio), catálogo descargado en cada teléfono y que cada quien aterrice en «Contar». La apertura lo exige | R10, G10 · el 2-dic, 11 contadores tenían la cuenta inactiva y se arregló contando [errores §1] |
| **Tolerancias** | Clase A: investigar **todo** (281–811 productos por tienda). B y C: doble llave (%, pesos o unidades) | [A9] · [I: 4 de 6 sitios del GAO investigaban todo] |
| **Varias tiendas: una tras otra** | Piloto primero; corregir el instructivo; luego las demás. Contadores de otras sucursales | [R] |
| **Convenio con un banco de alimentos** | Para caduco y dañado: evita avisar al SAT caso por caso | RLISR art. 109 [I] |

**Terminada cuando:** fecha, capitán, cuadrilla, mapa aprobado y tolerancias firmadas; instructivo entregado a la cuadrilla.

---

## Etapa 2 · Preparación física (2 semanas a 1 día antes)

**Qué se busca:** que **lo que se va a contar esté ordenado, separado y sin pendientes**, para que el día del conteo sólo se cuente.

| Qué se hace | Detalle | Fuente |
|---|---|---|
| **Etiquetas en cada ubicación** | Se ponen sólo con el mapa aprobado; después no se mueve ningún mueble | [I] |
| **Orden** | Juntar cajas abiertas del mismo producto; frente uniforme | [I] |
| **Separar lo que no es venta normal** | Dañado, caduco, devoluciones, consignación, mercancía de terceros y lo facturado sin entregar, cada uno en su ubicación del mapa y con letrero | [I: GAO, NIA 501] |
| ⭐ **Pre-conteo de cajas cerradas** | Unos días antes se cuentan y se **sellan** con la cantidad escrita en la cinta. Si el sello está roto el día del conteo, se recuenta | [I: AccountingTools, SURA] |
| **Lento movimiento y obsoleto** | Se pre-cuenta el día anterior | [I] |
| **Tabla de presentaciones verificada** | Caja, display y pieza con su factor, **verificado abriendo una caja por familia** | [I] · ⚠️ La regla «diferencia múltiplo del empaque = error de unidad» **no tiene señal** en nuestros datos [A4]: la tabla se verifica en el anaquel, no se deduce |
| **Dulce a granel** | Báscula; peso promedio con muestra de 50–100 piezas, sin el envase | [I: Mettler Toledo, proveedor] |
| **Promociones armadas** | Se desarman antes, o se convierten en el sistema | [R] |
| **Saneamiento de registros** | Revisar los negativos (191–794 por tienda) y capturar recepciones, traspasos y devoluciones pendientes **antes** del conteo | [A2] · [I: GAO] |
| **Congelar traspasos** | Desde 1–2 días antes, desde y hacia la tienda | [R] |

**Terminada cuando:** ubicaciones etiquetadas = mapa = cuenta física; preconteos firmados; zonas especiales separadas; negativos revisados; traspasos congelados.

---

## Etapa 3 · Corte (la hora cero)

**Qué se busca:** saber **exactamente contra qué cifra** se compara lo contado y **qué movimientos quedan fuera**, para que ningún documento se cuente dos veces ni se pierda.

| Qué se hace | Detalle | Fuente |
|---|---|---|
| **Hora de corte** | Fija, con la tienda cerrada | [I] |
| **Último y primer folio** | Por tipo de documento (venta, recepción, traspaso de salida y de entrada, devolución): el último antes del corte y el primero después | [I: AccountingTools, NIA 501] |
| **Recepciones** | Lo recibido antes, sellado «antes del inventario». Lo que llega después se aparta **sin abrir** como «después del inventario» | [I] |
| **Embarques** | Lo que no salió sigue en inventario; lo surtido sin facturar se lista por documento | [I] |
| **Tránsito entre tiendas** | No cuenta en ninguna de las dos hasta que se recibe; se lista por folio | [I: modelo retail] |
| **Foto del teórico** | Se congela **en el corte**, con **todos** los productos con existencia distinta de cero, **negativos incluidos** | [I: SAP] · [A2] |
| **Tienda y bodega** | Nada se mueve entre ellas hasta que las dos estén contadas | [I] |

**Terminada cuando:** acta de inicio firmada con la hora, los folios de corte y la foto del teórico guardada.

---

## Etapa 4 · Conteo

**Qué se busca:** **contar todo lo que existe, una sola vez, sin ver el teórico**, dejando dicho dónde
estaba cada cosa y quién la contó, **sin que el sistema deje anotar mal ni pierda una captura**.

Reescrita el 2026-12-04 para la opción C. El paso a paso completo, con la regla de cada cajón, está en el
[anexo de la opción C](FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md) §3, pasos 0 y 1.

| Qué se hace | Detalle | Pieza · fuente |
|---|---|---|
| **Prevenir en la captura (paso 0)** | Renglón **producto × anaquel**, unidad de **lista cerrada** con su factor y aviso de captura doble. En Yurécuaro estas tres causas fueron el 63 % de los desacuerdos | R3a, R3b, P2 · [opción C §2] |
| **Una sola vuelta, a ciegas (paso 1)** | Cada contador recibe su anaquel de la cola; nunca ve el teórico. **No hay segunda vuelta** | G11 · [I: GAO, 10 de 12 sitios] |
| **Llegar a contar sin buscar la puerta** | Quien tiene CONTAR o está asignado al folio aterriza en «Contar» | G10 · [todo §10.2] |
| **Se está en el anaquel correcto** | La ubicación se abre escaneando su cartel (DG4). Una captura de un producto que no es del mapa de ese anaquel pregunta; si la mayoría es de otro anaquel, el teléfono frena | G9, DG4 · [todo §1, F1] |
| **Cada ubicación se cierra, aunque esté vacía** | El cierre se **niega** mientras haya un nivel sin captura y sin «vacío» marcado. El mapa no manda, porque los productos cambian de anaquel: sale como «la última vez estaba aquí» y cada producto se resuelve en un toque; lo que no está va a búsqueda. El conteo reescribe el mapa. **Un cero no se teclea** | G1, G2 · [PREV C1, C4] |
| **No se cierra con capturas sin subir** | Sin red, el cierre espera y se completa solo | G7 · [todo T3, T4] |
| **Nada se pierde ni se borra sin rastro** | Cerrar sesión no borra capturas sin subir. Todo lo que el teléfono quita o descarta llega al servidor con su motivo. El rechazo **se oye**: aviso que no se va solo | T1, T2, G6, S13, I1 · [todo §3, §10.2] |
| **Se escanea el producto que se tiene en la mano** | Nunca se elige de una lista ni se toma de la etiqueta del anaquel | [I] |
| **Se anota lo que se ve** | «3 cajas + 2 displays + 7 piezas». El sistema convierte con el factor verificado | DG5 · [R] |
| **Productos parecidos** | Al anotar se confirma sabor y tamaño, no sólo la marca | [I: guía MX] |
| **Supervisión** | 1 supervisor por cada 8 contadores. Ve quién tiene qué anaquel y desde hace cuánto. **No ve el teórico ni las diferencias** mientras se cuenta. No reparte: el sistema reparte | DG1 · §19 |
| **Al terminar, nadie espera sin trabajo** | La ayuda es por nivel, uno por persona y nunca el mismo a dos (D-F14). Quien no alcanza nivel recibe recuento, búsqueda o muestra; nadie espera con trabajo pendiente. En Yurécuaro, 26 de 28 personas esperaron 19 minutos | G12 · [todo §10.6] |
| **Durante el conteo no se suelta nada** que no arregle el conteo | Cada soltada recargaba todos los teléfonos | R9 · [errores §1] |

**Terminada cuando:** todas las ubicaciones del mapa están cerradas con captura o con «aquí no está»
firmado, y **ningún teléfono tiene capturas sin subir**.

---

## Etapa 5 · Cobertura, recuento dirigido y muestra (antes de liberar a la cuadrilla)

**Qué se busca:** **probar que no se saltó nada y medir qué tan exacto quedó**, antes de aplicar el cero.
Con cuadre a cero, ésta es la etapa que más importa. En la opción C, **aquí vive el segundo conteo**: ya
no es una vuelta completa, es un recuento dirigido más una muestra.

El detalle está en el [anexo de la opción C](FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md) §3,
pasos 2 a 6.

| Qué se hace | Detalle | Pieza · fuente |
|---|---|---|
| **Reparto al cerrar cada anaquel (paso 2)** | El sistema compara el **total del producto** en todas sus ubicaciones contra Kepler y reparte en aceptado, recontar, sobrante por verificar, buscar o pasa a cero solo. Lo que va de menos espera a que se cierren las otras ubicaciones del producto. El recuento empieza mientras otros siguen contando | F1, F11 · [opción C §3] |
| **Kepler sirve de testigo, o se declara que no** | Antes de abrir se mira si la sucursal tuvo carga inicial o un inventario anterior. Sin punto de partida, Kepler no filtra | G8, R3d · [por qué falló §1] |
| **Tres testigos deciden lo recontado (paso 3)** | El primer conteo, el recuento y Kepler. El recuento es **ciego**: no ve el primer conteo ni Kepler. Si los tres difieren, hay tercer conteo del supervisor | F2 · [opción C §3] |
| ⭐ **La muestra por contador (paso 4)** | **13** renglones al azar de todo lo que contó cada persona, y **13** más si sale un error. Con 2 errores se recuenta todo lo suyo. Se sortea con semilla registrada y la cuenta gente de fuera, a ciegas | F3, Q3 · D-F6, D-F8 |
| **Barrido de completitud** | En 1 de cada 10 anaqueles cerrados, otra persona escanea todo lo que ve. Atrapa lo que estaba y nadie anotó | F10 |
| **Escalamiento (paso 5)** | Persona con 2 errores o más: se recuenta todo lo suyo. Anaquel con 2 errores: se recuenta completo | F4 |
| **Alto temprano** | Si 4 de los primeros 5 contadores escalan, se pausa la asignación y se repasan los errores | D-F10 · [por qué falló §5.3] |
| **Nada pasa a cero sin buscarlo** | Pasa a cero sólo lo que Kepler tenía en 0 o negativo sin nada encontrado, o lo que otra persona buscó y no encontró. Se retira `cerrarNoContadosTrasActa` | G4 · [PREV C7] |
| **Ninguna vuelta ni recuento empieza sin la orden del supervisor** | Nace bloqueado y lo libera él | G11 · [todo §10.2] |
| **Lo que está fuera del recorrido** | Tránsito, mercancía en manos de terceros y camionetas de ruta, declarados antes del cero | [I] |
| **El acta sólo se firma si (paso 6)…** | (1) todos los anaqueles están cerrados; (2) recuentos, búsquedas y terceros conteos están resueltos; (3) la **exactitud del inventario** (límite inferior) llega a la meta; (4) nadie escalado tiene recuento pendiente; (5) el barrido está hecho. Lo forzado queda marcado y cuenta como no verificado | F5, G5 · D-F3, D-F12 |

**Terminada cuando:** el **acta de cobertura** está firmada con las cinco condiciones cumplidas. El panel
dice «cumple» sólo si se midió; si falta la muestra, dice «muestra incompleta». **Sin acta, el cero no se
aplica.**

---

## Etapa 6 · Conciliación: cero diferencias sin explicar (mismo día o al siguiente)

**Qué se busca:** que **cada diferencia tenga una causa**, y que lo que no la tenga quede declarado.

**La ecuación, por producto:** inventario inicial + entradas − salidas = teórico, comparado contra lo físico [I].

**Orden de investigación** (de lo barato a lo caro) [I: AccountingTools] [R]:

1. **Recuento** por otra persona.
2. **Corte**: un documento del lado equivocado de la hora.
3. **Producto parecido**: faltante de uno y sobrante de otro de la misma familia → una reclasificación, no dos ajustes.
4. **Mal ubicado**: otra ubicación u otra tienda → traspaso, no merma.
5. **Unidad o costo**: contra la tabla verificada en la etapa 2. ⚠️ El múltiplo del empaque **no** sirve como pista en nuestros datos [A4].
6. **Captura**: dígitos cambiados, renglón doble.
7. **Merma conocida** no registrada (caducidad, daño).
8. Lo que queda es **merma desconocida**, declarada con nombre y monto.

| Regla | Detalle | Fuente |
|---|---|---|
| **Código de causa obligatorio** | De un catálogo cerrado (un sitio del GAO usaba 22) | [I: GAO] |
| **Investigación en 24 horas** | El mismo día o al siguiente | [I: GAO] |
| ⛔ **Documento previo al corte que aparece después** | **No mueve la existencia**: la mercancía ya está en lo contado. Sólo cambia la causa de la diferencia | [R] |

**Terminada cuando:** cada renglón con diferencia tiene causa y evidencia, y la suma de las causas más la merma desconocida declarada es igual a la diferencia bruta.

---

## Etapa 7 · Ajuste y cierre contable y fiscal (día +1 a +10)

**Qué se busca:** que el resultado **quede en el ERP y en la contabilidad**, aprobado por quien no contó, y **defendible ante el SAT**.

| Qué se hace | Detalle | Fuente |
|---|---|---|
| **Aprobación escalonada por monto** | Aprueba quien no contó; captura un tercero; actas de inicio y de cierre firmadas | [I: GAO] |
| **El inventario termina con el último ajuste**, no con el último conteo | | [I: guía MX] |
| **Ajuste contra la foto del corte** | Se calcula `conteo − foto` y se aplica como diferencia: el efecto es el cero al corte, sin borrar lo vendido después | [R] |
| ⛔ **Valuación con costo coherente** | A costo, **sin IVA** y dicho; sólo con un costo cuya unidad coincide con la cantidad. Lo que no tenga costo coherente se declara | [I: NIF C-4] · [A1b] |
| **Un ajuste aprobado no se edita** | Se corrige con un contraajuste ligado | [R] |
| **Contabilidad** | Toda pérdida va a costo de ventas del periodo; valuación al menor entre costo y valor neto de realización | [I: NIF C-4] |
| **Riesgo fiscal del faltante** | Se presume venta (LIVA arts. 8 y 11) e ingreso (CFF art. 59 fr. V); si lo omitido pasa del 3 % del costo del inventario, el SAT puede estimar la utilidad (CFF art. 55 fr. III c) | [I] |
| **Robo** | Acta ante el Ministerio Público (LISR art. 25 fr. V y art. 37) | [I] |
| **Caduco o dañado** | Donación primero, con aviso (RLISR art. 108); destrucción con aviso de 30 días (art. 107); o el convenio (art. 109) | [I] |
| **Obligación legal** | Un inventario físico **total** al año, al cierre (LISR art. 76 fr. IV; RLISR art. 110). El trimestral del 4.º trimestre puede serlo, con roll-forward al 31-dic | [I] |
| **Evidencia** | Instructivo, actas, capturas, bitácora del corte, reporte de diferencias, reconteos y aprobaciones. Se conservan 5 años (CFF art. 30) | [I] |

**Terminada cuando:** ajuste aprobado y con **acuse de Kepler**; póliza entregada a Contabilidad; expediente fiscal completo.

---

## Etapa 8 · Indicadores y lecciones (antes de 14 días, y cada trimestre)

**Qué se busca:** saber **si el inventario mejoró el registro, y por qué**, con números generados por el sistema y comparados contra la línea base.

| Indicador | Cómo se mide | Línea base hoy | Fuente de la medición |
|---|---|---|---|
| **Cobertura** | Ubicaciones cerradas / ubicaciones del mapa | Debe ser 100 %; sin mapa en 6 de 8 tiendas | [A5] → [A10] |
| **Exactitud por renglón** | Productos sin diferencia / productos contados; también por clase ABC | **23.3–61.1 %** (sept.) | [A1] → [A10] |
| **No contados con existencia después del inventario** | Productos con existencia que no se contaron | **48–550 por tienda**; debe ser **0** con cuadre a cero | [A3] |
| **Negativos** | Productos con existencia negativa | **191–794 por tienda**; debe ser 0 al cerrar | [A2] |
| **Pasan a cero y sobrantes** | Cuántos, cuánto valen y qué % confirmó el recuento | NO MEDIDO | [A10] |
| **Diferencia bruta y neta** | A costo coherente, % del inventario | **No confiable hoy** | [A1b] → [A10] |
| **% de la diferencia bruta explicada** | Explicada por causa / bruta | NO MEDIDO | [A10] |
| **Merma conocida y desconocida** | Por separado | NO MEDIDO; referencia 1.6 % de la venta (ANTAD, NRF) | [I] → [A10] |
| **Faltante sin explicar / costo del inventario** | Contra el 3 % del CFF art. 55 | NO MEDIDO | [A10] |
| **Ritmo** | Renglones por hora-persona | NO MEDIDO (27 capturas) | [A7] → [A10] |
| **Tiempo del corte al ajuste** | Horas | NO MEDIDO | [A10] |
| **Exactitud del inventario que se firma** | Límite inferior: lo verificado cuenta como verificado; lo aceptado sin revisar carga el error estimado con la muestra | NO MEDIDA (89.2 % en la simulación sobre Yurécuaro) | [opción C §3, §5] |
| **Tareas de la segunda pasada / productos del folio** | Recuentos, búsquedas y muestra | 100 % más terceros conteos (Yurécuaro, dos vueltas) | [opción C §6] |
| **Desacuerdos causados por el sistema** | Anaquel, unidad y captura doble / desacuerdos | 63 % (Yurécuaro) | [opción C §2] |
| **Capturas sin motivo guardado** | Rechazadas o descartadas sin fila en el servidor | 327 rechazadas en la tarde de Yurécuaro, ninguna con motivo | [todo F5, S13] |
| **Contado de menos con prueba de venta** | Lo vendido antes de la siguiente entrada superó lo contado | al menos 13.6 % (PH, 11-sep) | [opción C §2b] |

**Lecciones:** reunión con la lista de diferencias por causa y cambios al instructivo antes de la siguiente tienda [R].

**Terminada cuando:** el análisis del evento está corrido y publicado contra la línea base, y las acciones de la reunión tienen dueño.

---

## 9. Errores típicos y la etapa que los previene

| Error | Lo previene | Etapa |
|---|---|---|
| ⛔ **Rack saltado, que con cuadre a cero borra mercancía real** | Mapa + cuenta física + 100 % cerrado + lista de «pasan a cero» recontada | 1, 4, 5 |
| Doble conteo | Ubicación con dueño único + nada se mueve entre tienda y bodega | 3, 4 |
| Caja contada como pieza | Tabla de presentaciones **verificada** + se anota lo que se ve | 2, 4 |
| Sabor o tamaño cruzado | Escanear lo que se tiene en la mano + reclasificar pares | 4, 6 |
| Documento del otro lado del corte | Folios antes y después + lo recibido tarde se aparta sin abrir | 3 |
| Contar lo que no es nuestro | Separado y con letrero antes del conteo | 2 |
| Valor de la diferencia falso | Costo coherente con la unidad [A1b] | 7 |
| Ajustar sin investigar | No se ajusta hasta terminar + código de causa obligatorio | 0, 6 |
| Quien contó, aprueba | Separación de funciones | 0, 7 |
| ⛔ **Contar el anaquel equivocado** (Yurécuaro: TA13 eran los productos de TA01) | Abrir la ubicación con su cartel (DG4) + pregunta con producto de otro anaquel (G9) | 4 |
| ⛔ **Cerrar un anaquel con productos sin contar** | El cierre se niega y nombra lo que falta (G1) | 4 |
| **Un cero tecleado como «aquí no hay»** | «Aquí no hay» es un botón con firma (G2) | 4 |
| ⛔ **Pasar a cero sin buscar** (415 en Yurécuaro) | Sólo Kepler ≤ 0 o «buscar» terminado por otra persona (G4) | 5 |
| ⛔ **Capturas perdidas o rechazadas sin que nadie lo sepa** | Nada se borra en el teléfono sin avisar al servidor; el rechazo se oye; el anaquel no cierra con cola sucia (T1, G6, G7, S13) | 4 |
| **Pasar a otra vuelta sin la orden del supervisor** | Ninguna vuelta ni recuento sin su orden (G11) | 4, 5 |
| **Gente esperando al final mientras otros terminan solos** | Un nivel por persona y quien espera recibe trabajo (G12) | 4, 5 |
| **El contador no encuentra dónde contar** | Aterriza en «Contar» (G10) + verificación del día anterior (R10) | 1, 4 |
| **Soltar una versión a media cuenta** | No se despliega con un total en conteo (R9) | 4 |

---

## 10. Lo que no tiene evidencia (y cómo se va a medir)

| Hueco | Cómo se cierra |
|---|---|
| Ritmo de conteo propio | [A10] en la piloto |
| ~~Si el segundo conteo debe ser total~~ | ✅ Decidido: una muestra por contador (D-F8). Falta calibrar sus umbrales y la meta con el anaquel de referencia del ensayo (R6) |
| La exactitud real de un conteo (no el acuerdo entre dos) | El anaquel de referencia del ensayo (R6) |
| Cuántas ubicaciones físicas tiene cada tienda | Cuenta física del capitán (etapa 1) |
| Cuántos costos vienen en otra unidad | Nueva consulta del análisis |
| Umbrales de auditoría de las firmas de conteo | No los publican [I]; se fijan con el dato de la piloto |
| Cómo cuentan las cadenas mexicanas | Información interna; no se encontró [I] |
| Merma de ANTAD posterior a 2018 | No se encontró [I] |

---

## 11. Cómo se va a expandir este plan

| Capa | Qué agrega a cada etapa | Estado |
|---|---|---|
| **1 · Qué se busca** | Este documento | ✅ 2026-12-01 |
| **2 · Capas de desarrollo** | Por etapa: dato (C0), reglas (C1), servicios (C2) y pantallas (C3) que la sostienen, con lo que ya existe en la Suite y lo que falta | ✅ 2026-12-01 → **§14** |
| **3 · Usuarios e interfaces** | Por etapa: qué persona actúa, qué tiene que ver y hacer, y en qué interfaz | ✅ 2026-12-01 → **§16** y su [anexo](FASE_ICR_ANEXO_CAPA3_USUARIOS_E_INTERFACES_2026-12-01.md) |
| **4 · Diseño de interfaz por usuario** | Por usuario: las cinco preguntas de `diseno` §0b, densidad, dispositivo y orden de lectura | ✅ 2026-12-01 → **§17** y su [anexo](FASE_ICR_ANEXO_CAPA4_DISENO_POR_USUARIO_2026-12-01.md) |
| **5 · Método de conteo** | La opción C: una vuelta, recuento dirigido, muestra por contador y firma por exactitud | ✅ 2026-12-03 → etapas 4 y 5 y su [anexo](FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md) |
| **6 · Lo que falló y el plan por capas** | Cada falla medida como pieza con su prueba, ordenada C0→C3, con decisiones, riesgos y terminado | ✅ 2026-12-04 → §14 y §20 a §22 |

---

## 12. Cómo se construye: Claude de PM, agentes de desarrollo

> Propuesta del 2026-12-01 (Edgar: *«necesito que tú seas el PM y pongas agentes desarrolladores»*).
> Se ejerce cuando Edgar firme P1–P4.

### 12.1 Los papeles

| Papel | Quién | Hace | No hace |
|---|---|---|---|
| **PM / integrador** | Claude (sesión principal) | Escribe la spec de cada item con sus criterios de aceptación; reparte; revisa cada diff; corre las compuertas; **commitea con pathspec**; actualiza tracker, log y ADR | Escribir el código que él mismo aprueba |
| **Analista** | Agente de sólo lectura | Capas 2 y 3 del plan: qué existe en el código, qué falta, qué puesto actúa ([`MATRIZ_ACCESOS`](../../MATRIZ_ACCESOS.md)) | Editar |
| **Desarrollador** | Un agente por item | Implementa **un** item dentro de una lista cerrada de archivos, con sus pruebas (incluida la negativa) | Commitear, empujar, tocar archivos fuera de su lista, levantar el backend, Python |
| **Verificador** | Agente independiente | Recibe **el código, no la conclusión**, e intenta refutarlo: rompe la compuerta, recorre todos los caminos que insertan (regla 14), recorre los consumidores de `libs/contracts` | Arreglar lo que encuentra: lo reporta |
| **Diseño** | Agente con la skill `diseno` | Capa 4; las cinco preguntas por escrito; revisión del plan con `auditoria-diseno` §9 antes de C3 | Construir pantallas sin las cinco preguntas |

### 12.2 El ciclo de cada item

1. **Spec** (PM): criterios verificables, archivos permitidos, compuertas que debe pasar.
2. **Desarrollo** (agente): código + prueba que lo ejerce + prueba negativa.
3. **Verificación** (otro agente): intenta refutar; sin hallazgos críticos, sigue.
4. **Integración** (PM): diff revisado línea por línea (el árbol compartido trae versiones viejas), compuertas locales, `git commit -- <rutas>`, tracker.
5. **Aterrizaje**: lo suelta Edgar (regla 6), carril de la skill `entrega`; testigo único `/api/health`.

### 12.3 La compuerta de calidad, por capa

| Capa | No sube sin |
|---|---|
| **Plan (capas 2–4)** | `plan-eng-review` del plan y `auditoria-diseno` §9 sobre las pantallas |
| **C0 · dato** | Vista `derive-no-copy` sobre el ODS (sin importer, sin copia); cifra contrastada contra un testigo independiente del mismo grano; unidad probada; migración generada con `nueva-migracion.js`, idempotente, `check:mig-colisiones`; antes/después si cambia un número (regla 15) |
| **C1 · reglas** | En `libs/`; prueba con control y con negativa; la compuerta **rota a propósito** una vez |
| **C2 · servicios** | Todo endpoint que escribe, ejercido contra Postgres real (CI o stack de desarrollo, **nunca la laptop contra prod**) con el payload de la pantalla; `design:paramtypes` si se toca un decorador |
| **C3 · pantallas** | Skill `diseno` + cinco preguntas; `check:pantalla` antes y después sin fallas nuevas; `check:montos` y `check:unidades`; <500 ms; lo no visto se declara «sin validación visual» |
| **Fase** | Las 7 de la Definición de Terminado del método |

### 12.4 Lo que el repo impone a los agentes

- **Un solo árbol compartido, sin ramas ni worktrees** (regla 8): los agentes trabajan en paralelo **sólo sobre archivos que no se tocan entre sí**; dos items sobre el mismo archivo van en serie. Sólo el PM commitea.
- **No se compila ni se levanta el backend** (regla 3): lo que no puede probarse sin levantarlo se declara y lo prueba el CI.
- Las capas van **en orden** (C0 → C1 → C2 → C3): dentro de una capa hay paralelo; entre capas, no.

---

## 13. Cómo se evalúa una interfaz de esta fase

> Propuesta del 2026-12-01 (Edgar: *«las interfaces son bastante importantes y muchas veces no se
> les da el valor que necesitan; ¿cómo vamos a evaluar una buena interfaz?»*). La ley es
> [`ESTANDAR_DE_INTERFACES.md`](../../ESTANDAR_DE_INTERFACES.md); los valores, [`VALORES.md`](../../../.claude/skills/auditoria-diseno/VALORES.md).
> Lo que esta sección agrega es **el cuarto momento**, que hoy no existe: medir la interfaz **en uso**.

**Una buena interfaz, en una frase:** *nada afirma lo que no es, todo lo que importa se alcanza, y
la persona termina su tarea sin ayuda, sin repetir trabajo y sin dudar.*

### 13.1 Los cuatro momentos

| Momento | Qué se evalúa | Con qué | Quién | Si falla |
|---|---|---|---|---|
| **1 · Antes de construir** (capas 3 y 4) | Por usuario: las cinco preguntas de `diseno` §0b, la prueba de la frase, los 8 entregables del diseño (todos los estados, casos de borde, texto literal) y **la tarea con su criterio de éxito escrito antes** | `auditoria-diseno` §9 sobre el plan | Agente de diseño escribe; **otro** agente revisa | No se abre C3 |
| **2 · Al construir** | Lo que una máquina puede comprobar | `check:pantalla`, `check:cifra`, `check:montos`, `check:unidades`, `check:teclado`, `check:estilos` | El desarrollador; el PM al integrar | No se commitea. ⚠️ Necesarias, no suficientes: miden **presencia**, no verdad |
| **3 · Antes de soltar** | Las 5 capas del estándar en **pantalla viva** (nivel A) con la tabla de valores, más la ficha de carga, comprensión, accesibilidad y retrabajo | `auditoria-diseno` completa; veredicto **por capa, nunca promedio** | Agente auditor que **no** la construyó | 🔴 en Veracidad, Visibilidad o pérdida de trabajo: no sale a prod |
| **4 · En uso** ⭐ nuevo | ¿La gente termina su tarea, rápido, sin repetir y sin ayuda? | **Métricas generadas por el sistema** (sección de interfaz en [A10]) + observación en la piloto | El análisis; Edgar lee | Se reabre la pantalla con el dato |

### 13.2 Qué significa «buena» para cada usuario de esta fase

| Usuario | Dónde | Su tarea | Buena es… | Se mide con |
|---|---|---|---|---|
| **Contador** | Teléfono y escáner, de pie, en el pasillo | Contar una ubicación y cerrarla | Toma su rack sin elegir, escanea y captura sin mirar dos veces, sabe siempre qué le falta subir, no pierde nada sin red | Segundos por captura y por ubicación; **% de capturas corregidas o pisadas** (11 de 24, 46 %, en la bitácora de capturas medida el 2026-11-30); rechazos del servidor; cola sin subir al terminar |
| **Supervisor** | Tableta o laptop | Saber si va a tiempo y quién está detenido | Contesta «¿puedo cerrar, y si no qué falta?» **de un vistazo** | Tiempo desde que abre la pantalla hasta liberar o reasignar; ubicaciones tomadas > X min sin capturas |
| **Mesa de control** | Laptop | Pasar la compuerta | Ve las 4 condiciones y cada lista sin buscar | Tiempo del fin del conteo al acta de cobertura |
| **Contraloría** | Escritorio | Investigar y aprobar | Cada diferencia trae su sospecha; cada monto dice su base; nada se aprueba dos veces | Renglones investigados por hora; % aprobados sin causa (debe ser 0) |
| **Capitán / Edgar** | Cualquiera | Saber si el inventario sirvió | Ve el antes y después contra la línea base | Que la pantalla y el análisis den la misma cifra |

### 13.3 Las métricas de uso que hay que construir (no existen hoy)

La suite **no mide** tiempo de tarea, éxito ni abandono (`VALORES.md` §16). Para esta fase se agregan
a [A10], generadas de lo que el sistema ya registra (capturas, toma y liberación de racks, rechazos)
y, donde falte, de eventos nuevos:

- **Éxito de tarea**: ubicaciones cerradas / tomadas; liberadas por el supervisor = abandono.
- **Tiempo de tarea**: por captura, por ubicación, del corte al acta, del acta al ajuste.
- **Retrabajo**: capturas corregidas o pisadas, reenvíos, códigos ambiguos, unidad no declarada.
- **Lo que no llegó**: capturas que quedaron en el teléfono al terminar.
- ⛔ Cada métrica arranca con su **control** (una respuesta conocida por otro camino), como manda el estándar.

### 13.4 En la piloto, además, con personas

Tres a cinco contadores reales, una tarea cada uno, observados sin ayudarles. Se anota: si terminaron,
cuánto tardaron, dónde dudaron. Al final, la facilidad de la tarea en escala 1–7 (referencia de la
industria: **5.5**, `VALORES.md` §16). Con cinco personas aparecen la mayoría de los problemas de uso;
con más se repiten.

---

## 14. Capa 2 · Construcción por capas: la opción C y lo que falló

> **Reescrita el 2026-12-04.** La versión del 1-dic (análisis de brecha por etapa y tandas T0–T4) se
> construyó entera entre el 1 y el 2 de diciembre y se usó en Yurécuaro el mismo día. Ninguna de sus
> compuertas se ejerció ([auditoría del proceso](FASE_ICR_ANEXO_AUDITORIA_DE_PROCESO_2026-12-03.md) §3).
> Sigue en git (`46d753d88`), y sus anexos de brecha siguen sirviendo como mapa del código
> ([backend](FASE_ICR_ANEXO_BRECHA_BACKEND_2026-12-01.md) ·
> [pantallas](FASE_ICR_ANEXO_BRECHA_PANTALLAS_2026-12-01.md) ·
> [decisiones](FASE_ICR_ANEXO_BRECHA_DECISIONES_2026-12-01.md)).
>
> **Cómo se lee esta sección:**
> - **La capa dice el orden**: C0 → C1 → C2 → C3. Una capa no sube hasta que la de abajo está
>   verificada (método §1).
> - **El grupo dice la prioridad** dentro de cada capa: es el orden de arreglo del anexo
>   [todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §7.
>   1. que las pruebas muerdan;
>   2. no perder capturas;
>   3. no publicar lo que no se sabe;
>   4. frenar en el momento;
>   5. que el rechazo se oiga;
>   6. la unidad;
>   7. el supervisor ve lo que importa;
>   8. lo demás.
> - **«Mín.»** marca lo que va sí o sí antes de la siguiente sucursal.
> - El detalle de cada pieza, con su «terminado cuando», está en el anexo que la nombra. Aquí sólo va
>   lo que ordena el trabajo.
> - **Las secciones anteriores todavía citan las tandas viejas.** Se leen así: T0 → §14.2,
>   T1 → §14.3 (C0), T2 → §14.4 (C1), T3 → §14.5 (C2) y T4 → §14.6 (C3).

### 14.1 Principios de orden

Los cinco del 1-dic siguen vigentes. Se agregan cinco que salieron de las fallas.

| # | Principio | Por qué |
|---|---|---|
| 1 | **La red de seguridad va primero**: prueba contra base real para cada endpoint que escribe, **antes** de cambiar su lógica | Cambiar una regla sin red es adivinar si se rompió algo |
| 2 | **La compuerta antes del cero**: ninguna regla que ponga en cero se activa sin la compuerta que la frena, rota a propósito una vez | En Yurécuaro, `cerrarNoContadosTrasActa` puso **415** renglones en cero sin recuento (todo F9) |
| 3 | **La foto del corte va aparte**: la siembra lee una vista sin piso en 0, sin tocar `analytics.v_erp_stock_on_hand` | Esa vista alimenta otras pantallas |
| 4 | **El cuadre a cero sólo aplica a folios totales** | Los cíclicos conservan su regla |
| 5 | **Nada escribe en Kepler sin fecha del corte, sin ser idempotente y sin acuse** | Un escritor contra el Kepler vivo borra lo vendido después del corte |
| 6 ⭐ | **Primero, que las pruebas puedan ponerse en rojo** | Hoy el CI se traga el código de salida de las pruebas contra base real, y 22 specs leen el texto del código en vez de ejercerlo (todo P1, P2). Ningún defecto de Yurécuaro frenó una soltada |
| 7 | **Lo nuevo no entra a `inventory-count.service.ts`** (6,435 líneas): nace en su propio archivo, y el estado del folio, del anaquel y de la vuelta vive en **una máquina de estados en `libs/`** | Auditoría del proceso, patrones 4.1 y 4.3. Las fallas de captura en anaquel cerrado, vuelta sin autorizar y acta forzada son transiciones que nadie declaró |
| 8 | **Una sola definición de «lo contado»**, en `libs/`, que sólo vale lo resuelto | Cuatro lugares calculaban `COALESCE(final_qty, count_3, count_2, count_1)` sin mirar el estado (G3) |
| 9 | **Un defecto escrito y abierto en el camino de captura bloquea abrir un folio real** (D-F13: sólo se abre con la firma de Edgar) | `[ICR.M5]`, `[ICR.M18]` y `[ICR.M19]` estaban escritos y abiertos el 2-dic y se repitieron (todo §10.1) |
| 10 | **Un default de seguridad nace encendido**, y lo que no se pudo medir **no deja firmar** | El umbral de recuento en 0 apagaba la red (M-F36). La compuerta bloqueaba sólo por ubicaciones (S20) |
| 11 | **El mapa producto → anaquel es información, no verdad absoluta** (Edgar, 2026-12-04): sirve para mostrar «la última vez estaba aquí» y ordenar la búsqueda; nada se niega, se acepta ni pasa a cero porque el mapa lo diga | Los productos cambian de anaquel. El de Yurécuaro, hecho 2 a 4 días antes, acertó 90 %, y 6 de 8 sucursales no tienen mapa ([todo §10.7](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md)) |

### 14.2 Antes de C0 · La red y las reglas del proceso

| Id | Qué | Corrige | Grupo | Mín. |
|---|---|---|---:|:---:|
| **P1** | El job de pruebas contra base real puede salir en **rojo**: `pipefail`, código de salida propio, y su rojo se ve en el PR | Todo P1 | 1 | ✅ |
| **P2** | Las specs del módulo que leen el texto del código pasan a **ejercerlo** | Todo P2, P4 | 1 | ✅ |
| **Q5** | Banco de casos de Yurécuaro como pruebas de regresión. Incluye **repetir las 4,779 capturas** contra una base de prueba (V4) | Por qué falló §3 | 1 | ✅ |
| **R1** | El acta de apertura anota el commit ensayado; otro commit da 409 | Auditoría §3 | 1 | ✅ |
| **R9** | No se despliega con un inventario total en conteo, salvo arreglo del conteo | Errores §1 (18:34) | 2 | ✅ |
| **R10** | El día anterior se verifican cuentas, permisos por las tres vías y catálogo en el teléfono; la apertura lo exige | Errores §1 (14:09); todo §10.2 #1 | 4 | ✅ |
| **Q6** | La apertura de un folio real lista los items abiertos del camino de captura y pide la firma de Edgar (D-F13) | Todo §10.1 | 1 | ✅ |
| **R11, Q1, Q2** | Firmante en cada decisión; cada pieza con código en el tracker y ADR de la opción C; la fase en 🔨 sólo con dueño y fecha | Método §3.0b | — | ✅ |

### 14.3 C0 · Dato

| Id | Qué | Corrige | Grupo | Mín. |
|---|---|---|---:|:---:|
| **R3a** | Renglón **producto × anaquel**, identidad de la captura **por nivel**; el total por producto se suma solo. Recorre todos los caminos que insertan (regla 14) | M-F33 / `[ICR.M18]`, todo S8 y F14 (252 piezas borradas) | 3 | ✅ |
| **R3b** | Cantidad con unidad de **lista cerrada** y su factor | PREV C3; todo I10, T10, F15; M-F26 | 6 | ✅ |
| **R3c** | Costo congelado al corte en cada renglón | Valor de desacuerdos NO MEDIDO | 8 | ✅ |
| **R3d** | La existencia al corte arbitrada contra el kárdex de la sucursal (ADR-059) | Opción C §11 | 3 | ✅ |
| **G8** | ¿Kepler sirve de testigo? Carga inicial o inventario anterior | Por qué falló §1 (PH) | 3 | ✅ |
| **G3** ⭐⭐ | Una sola definición de «lo contado» en `libs/` | PREV C5 | 3 | ✅ |
| **F0** | Tabla de la muestra y del barrido, con `tenant_id`, auditoría y RLS; vista con los dos números por folio, anaquel y persona | Opción C §3 | 3 | ✅ |

### 14.4 C1 · Reglas

| Id | Qué | Corrige | Grupo | Mín. |
|---|---|---|---:|:---:|
| **R2** | **Máquina de estados** del folio, el anaquel y la vuelta, en `libs/`. Ninguna transición fuera de ella; una prueba las recorre todas | Todo S4, S11; auditoría 4.1 | 4 | ✅ |
| **G11** | Ninguna vuelta ni recuento empieza sin la orden del supervisor. Lo capturado para una vuelta no abierta se rechaza con motivo guardado. La vuelta 2 ciega se retira del código | Todo §10.2 #5 | 4 | ✅ |
| **G1** | El cierre del anaquel se **niega por estructura** (cada nivel con captura o «vacío»); el mapa es una lista de un toque y el conteo lo reescribe (D-F11) | PREV C1; todo §10.7 | 4 | ✅ |
| **G2** | Un cero no se teclea: «aquí no hay» es un botón con firma | PREV C4; todo F16 | 4 | ✅ |
| **G9** | Producto fuera del mapa del anaquel: pregunta; con mayoría de otro anaquel, frena | Todo F1 (TA13, TB07) | 4 | ✅ |
| **G12** | La ayuda sigue por nivel, uno por persona, nunca el mismo a dos (D-F14); al supervisor le llega «N esperando, M por liberar» | Todo §10.6 (26 de 28 esperando) | 7 | ✅ |
| **G4** ⭐⭐ | Pasa a cero sólo Kepler ≤ 0 sin nada encontrado, o «buscar» terminado por otra persona. Se retira `cerrarNoContadosTrasActa` | PREV C7; M-F20; todo F9 | 3 | ✅ |
| **G5** | Lo forzado se marca y cuenta como no verificado (D-F12) | PREV C2 | 3 | ✅ |
| **F1, F11** | Reparto en cajones con el total del producto en todas sus ubicaciones | Opción C §3, paso 2 | 3 | ✅ |
| **F2** | Tres testigos, recuento **ciego** | Opción C §3, paso 3 | 3 | ✅ |
| **F3, F4, F10** | Muestra 13 + 13 por contador, escalamiento y barrido de completitud | Opción C §3, pasos 4 y 5 | 3 | ✅ |
| **F5** | La firma del acta con sus cinco condiciones y la exactitud del inventario | PREV C6; todo S20 | 3 | ✅ |
| **Q3** | Intervalo y sorteo con semilla, en `libs/` | Regla 16 | 3 | ✅ |
| **R5** | Cada tipo de folio es una política; el folio de prueba pasa a un almacén de práctica | Auditoría 4.4; todo F23 | 8 | después |

### 14.5 C2 · Servicios

| Id | Qué | Corrige | Grupo | Mín. |
|---|---|---|---:|:---:|
| **S1, S2** | El número final se recalcula cuando llega otra captura; «encontrado» sin cantidad no pasa a cero | Todo S1, S2 | 3 | ✅ |
| **S13, G6** | Todo rechazo y todo lo que el teléfono quita o descarta queda en el servidor con su motivo | M-F37 / `[ICR.M5]`; todo F5, S13 | 5 | ✅ |
| **G7** ⭐ | El anaquel no se cierra ni reparte con capturas sin subir | Todo T3, T4; errores §1b #9 | 2 | ✅ |
| **P2s** | Aviso de recaptura en el servidor (P2 de la opción C) | Todo F3, F14 | 4 | ✅ |
| **F6** | Servicios `recuento-dirigido` y `fiabilidad`: colas de recuento, búsqueda y muestra a la par del conteo | Opción C §8 | 3 | ✅ |
| **G12s** | Quien espera recibe recuento, búsqueda, muestra o barrido, nunca de lo suyo; si sólo hay recuentos bloqueados (G11), el supervisor ve «N esperando, M por liberar» | Todo §10.6 | 7 | ✅ |
| **R7** | El escritor a Kepler, comparado contra un documento capturado a mano en un Kepler de práctica | Todo S9; errores §4 | 3 | antes del ajuste |
| **R8** | El monitoreo manda sólo lo que cambió; las pantallas no recargan todo | Todo T19; errores §1 (18:20) | 8 | después |
| **R4** | Partir el servicio viejo por estado, cada parte con su red | Auditoría 4.3 | 8 | después |
| **S6** | Nombrar un «sin nombre» verifica el resultado | Todo S6, F17 | 3 | ✅ |

⛔ Todo servicio que escribe se ejerce contra Postgres real con el payload de la pantalla (regla 13),
nunca desde la laptop contra prod.

### 14.6 C3 · Pantallas y teléfono

**El teléfono del contador**

| Id | Qué | Corrige | Grupo | Mín. |
|---|---|---|---:|:---:|
| **T1, T2** | Cerrar sesión, o que la sesión venza, **no borra** capturas sin subir; «Anotar» no se queda girando | Todo T1, T2 | 2 | ✅ |
| **T3, T4, T12** | La cola tiene tiempo límite, no corre dos vaciados a la vez y no quita nada sin avisar al servidor | Todo T3, T4, T12 | 2 | ✅ |
| **T7** | Sin red y sin catálogo, el teléfono lo dice **antes** de empezar y no deja iniciar | Todo T7, T18; errores §1b #2 | 2 | ✅ |
| **G10** | Quien tiene CONTAR o está asignado aterriza en «Contar» | Todo §10.2 #1 | 4 | ✅ |
| **I2, I3, I4** | «Vacío» nunca con un toque de más; «Todos están vacíos» deja de ser el botón principal | Todo I2, I3, I4 | 4 | ✅ |
| **I1, I5, I12, T11, T22** | El rechazo **se oye**: aviso que no se va solo, con qué renglón y por qué | M-F37; todo F5 | 5 | ✅ |
| **I10, T10** | La unidad no se preselecciona por la última usada y siempre dice su factor | M-F26; todo I10 | 6 | ✅ |
| **F7** | Recontar, revisar y buscar: el renglón ya elegido y «dónde buscar» | Opción C §8 | 3 | ✅ |

**El supervisor, el cierre y el informe**

| Id | Qué | Corrige | Grupo | Mín. |
|---|---|---|---:|:---:|
| **F8** | Panel de cierre: exactitud del inventario, completitud y lo que falta para firmar | Opción C §4 | 7 | ✅ |
| **I14** | Un anaquel cerrado con faltantes nunca se pinta «Cerrado» en verde | Todo I14 | 3 | ✅ |
| **I15** | La lista de personas y el **historial general de lecturas** (quién leyó qué, dónde y cuándo) | M-F34 / `[ICR.M19]`; errores §1b #4 | 7 | ✅ |
| **I16, I17, I24** | El avance cuenta las dos fases de trabajo; el supervisor ve quién está detenido y qué se cerró mal | `[ICR.M19]`; todo I16, I17, I24 | 7 | ✅ |
| **I20** | Resolver no propone `count_1`; la causa es obligatoria | M-F3, M-F4; todo I20, F8 | 7 | ✅ |
| **I25, I27** | «Inventario terminado» y «la existencia quedó en lo contado» sólo con el acuse de Kepler leído, no tecleado | Todo I25, I27 | 3 | ✅ |
| **F9, I28** | Los dos números en el acta y el informe final, con entrada desde el menú | Opción C §8; todo I28 | 8 | después |

⛔ Cada pantalla, antes de darse por buena:

- La skill `diseno` y las cinco preguntas, por escrito, antes de escribir.
- `check:pantalla` antes y después, más menos de 500 ms por consulta.
- El permiso repartido en prod.
- Probada **en los teléfonos reales con lector**, con alguien sin capacitación.
- Auditada en pantalla viva por otro agente (§13.1, momento 3).

### 14.7 El ensayo

| Id | Qué | Mín. |
|---|---|:---:|
| **R6** | Inventario total en el almacén de práctica, con 10 personas o más, sus teléfonos y lectores, y red lenta: vuelta única, recuento, muestra, acta y ajuste ensayado. **Un anaquel de referencia** contado con calma por dos personas es la verdad contra la que se calibran D-F2, D-F3 y D-F6 | ✅ |
| **V6** | Antes del ensayo: el teléfono forzado sin red, bloqueado y recargado, y una prueba de carga con 28 contadores y 4 supervisores simulados | ✅ |

⛔ **Sin ensayo, la sucursal no cuenta con la versión nueva** (R1): se cuenta con la anterior o se mueve la
fecha.

### 14.8 Conflictos con lo que se decidió en el piloto (1-dic), al día

| # | Decisión del piloto | Resolución del 1-dic | Hoy (4-dic) |
|---|---|---|---|
| K1 | Los negativos no entran al folio | Entran, por la vista sin piso | Sigue |
| K2 | El escritor a Kepler calcula contra el Kepler vivo | Contra la foto del corte | Hecho (`[ICR.K8]`); falta R7 |
| K3 | La cola deja fuera los racks sin productos asignados | En folios totales entran todos | Sigue |
| K4 | «Un no contado nunca es cero» | Hasta el acta; después, lo recontado pasa a 0 | **Se reemplaza por G4**: lo que se construyó puso en cero sin recontar |
| K5 | El que queda libre se une a un rack ocupado | Partiendo el rack por niveles | Sigue; depende de R3a |
| K6 | Una captura en el mismo rack reemplaza a la anterior | La identidad baja al nivel | **No se hizo y costó 252 piezas**: R3a |
| K7 | Cuentan oficinas y la propia sucursal | El encargado nunca cuenta; recuento siempre de fuera | Sigue; también la muestra (D-F5) |
| K8 | Probar desde la laptop contra prod | No se repite | Sigue |

---

## 15. Dos principios que atraviesan todo el trabajo

> Edgar, 2026-12-01: *«todo trabajo debe involucrar 2 cosas importantes: 1. la menor cantidad de
> clics, tratar de optimizar el siguiente paso del usuario. 2. automatizar todo proceso que se pueda
> generar en automático para dejar lo menos posible al error humano»*. Aplica a cada item, cada
> pantalla y cada brief a un agente. Una entrega que no los cumple no pasa la integración.

| Principio | Qué exige | Cómo se comprueba |
|---|---|---|
| **1 · Menos clics y el siguiente paso listo** | Cada pantalla deja **preparado** lo siguiente: el próximo rack, la próxima diferencia, la acción por defecto con el foco puesto. Ningún clic sólo para confirmar lo que el sistema ya sabe | Clics o toques de la tarea **con N registros**, antes → después, en cada entrega (anexo de valores §11) |
| **2 · Lo que el sistema puede hacer, lo hace** | Antes de diseñar un paso humano: *¿lo puede hacer el sistema solo?* Si sí, se automatiza y la persona sólo decide la **excepción** | Cada tarea humana se marca **DECISIÓN** (se queda) o **CAPTURA/CONFIRMACIÓN** (se automatiza o se justifica) |

⚠️ **El límite**: se automatiza el acto, no un control que frena dinero. La aprobación del ajuste,
el motivo de «avanzar igual» y la causa de una diferencia sin evidencia **son decisiones** y se quedan
humanas.

### 15.1 Lo que el sistema hace solo, etapa por etapa

| Etapa | Lo hace el sistema | Lo decide una persona |
|---|---|---|
| **1 · Planeación** | Propone fecha (domingo [A8]), cuadrilla con el ritmo medido y tamaño del equipo de recuento con [A3] | Confirmar fecha y nombres |
| **2 · Preparación** | Lista de negativos a sanear [A2], de cajas a preconteo y de ubicaciones sin etiqueta; congela traspasos al acercarse el corte | Corregir lo que tiene documento |
| **3 · Corte** | Al llegar la hora: **toma la foto, registra el último y primer folio de cada tipo y la lista de tránsito**, sin que nadie los capture | — |
| **4 · Conteo** | Asigna la ubicación, entrega la siguiente al cerrar, preselecciona la unidad del código escaneado, manda la segunda vuelta a otra persona | Contar, y decir «vacía» |
| **5 · Cobertura** | Calcula la compuerta en vivo, arma las listas de «pasan a cero» y sobrantes, **reparte los recuentos** a personal ajeno, genera la muestra por zona | Firmar el acta |
| **6 · Conciliación** | Calcula las diferencias, **propone la causa** (documento del corte, par en la familia, sin venta desde el último conteo) y la aplica sola cuando la evidencia es un documento | Confirmar o elegir la causa sin evidencia |
| **7 · Ajuste** | Arma el ajuste contra la foto, lo valúa, y **al aprobarse lo exporta a Kepler, arma la póliza y el expediente** | Aprobar |
| **8 · Indicadores** | **Corre el análisis al cerrar** y lo compara con la línea base | Las lecciones |

---

## 16. Capa 3 · Usuarios e interfaces (resumen y decisiones del PM)

> El detalle —diez papeles, matriz etapa × usuario, 23 interfaces con sus cinco preguntas, clics y
> siguiente paso, y la separación de funciones— está en el
> [anexo de la capa 3](FASE_ICR_ANEXO_CAPA3_USUARIOS_E_INTERFACES_2026-12-01.md).

**Lo que encontró:**
- **El sistema sólo conoce 3 de los 10 papeles**: hay llave para contar, supervisar y reconciliar. Coordinador, capitán, mesa de control, recuento, encargado como testigo, aprobador por monto y Fiscal no tienen llave.
- **Dos llaves juntan oficios que el plan separa**: «supervisar» abre, vigila, ve el teórico, resuelve y fuerza; «reconciliar» aprueba, exporta y acusa.
- **12 puntos donde hoy no se cumple la separación de funciones**. Los más caros: el encargado de la tienda arma el equipo que cuenta su propia tienda y puede dar de baja ubicaciones del mapa (con cuadre a cero, eso es el universo de lo que se borra).
- **23 interfaces**: 5 se conservan, 4 se mejoran, el folio actual se parte en cuatro, 1 se retira («Pasillos»), 1 por decidir (expedientes de Prevención) y **11 son nuevas**. La más importante es la **compuerta de cobertura**, de la mesa de control.
- **11 decisiones humanas por evento**; todo lo demás lo hace el sistema (§15) o es testigo (contar, recontar, la cuenta física del capitán), que por definición no se automatiza.

**Decisiones del PM (se agregan a la capa 2):**

| # | Decisión | Por qué |
|---|---|---|
| U1 | **Las llaves se parten por papel**: se crean las que faltan (coordinar, mesa de control, recontar, aprobar ajuste por monto, exportar a Kepler) y «supervisar» y «reconciliar» dejan de juntar oficios | Sin llaves separadas, la separación de funciones no se puede expresar (ADR-054: el permiso es una clave). Va a T2, con la regla 20: no está entregado hasta que la llave está **repartida** en prod |
| U2 | **El equipo de una tienda no lo arma su encargado**: asignar se acota por sucursal y el custodio no puede asignarse ni asignar a su gente como contadores sin pareja externa (K7) | Hoy lo puede hacer; es el punto más caro de los 12 |
| U3 | **Dar de baja una ubicación del mapa durante un evento abierto queda bloqueado**, y fuera de él lo hace quien no custodia la tienda | Con cuadre a cero, borrar una ubicación borra lo que había en ella |
| U4 | **El folio admite el papel «recuento»** además de contador y supervisor | El recuento dirigido tiene que ir a personal ajeno, y hoy no hay cómo nombrarlo |
| U5 | **Dirección ve los indicadores sin la llave de supervisar** | Hoy sólo entra por superadmin |
| U6 | **Los expedientes de Prevención se integran a la investigación por causa** como su catálogo de causa raíz, en vez de convivir como tercer catálogo | Un solo catálogo (§14, etapa 6); la integración se detalla en T2 |

**Lo que sigue siendo de Edgar**, y no bloquea nada hasta la piloto: los **nombres** de coordinador, capitán, mesa, investigación y aprobación; los **montos** de la aprobación escalonada (después de medir los costos, D-Z4); quién atiende lo Fiscal; y quién captura el acuse en Kepler.

---

## 17. Capa 4 · Diseño por usuario (resumen y decisiones del PM)

> Las 11 interfaces prioritarias, cada una con su frase, las cinco preguntas, orden de lectura con
> tokens, esqueleto para el dispositivo de su usuario, todos los estados, clics hoy → meta, lo que hace
> el sistema solo y el texto literal: [anexo de la capa 4](FASE_ICR_ANEXO_CAPA4_DISENO_POR_USUARIO_2026-12-01.md).
> Nivel C: lo visual queda NO MEDIDO hasta construir.

**Decisiones del diseño que el PM adopta** (DG1–DG5; hasta el 2026-12-04 se llamaban G1–G5):

| # | Decisión | Por qué |
|---|---|---|
| DG1 | **El supervisor nunca ve el teórico ni las diferencias durante el conteo**; las diferencias aparecen en la etapa 6, para quien investiga | El supervisor habla con los contadores: si ve el teórico, la ceguera se rompe por voz. Contradice el «nivel 2» del [anexo del supervisor](FASE_ICR_ANEXO_SUPERVISOR_2026-12-01.md); gana este plan, que es más nuevo |
| DG2 | **«Sin señal» se distingue de «detenido»** en la supervisión | Un teléfono sin red no está detenido; reasignar su ubicación duplicaría el conteo |
| DG3 | **La cuenta física del capitán es ciega**: el número del mapa aparece después de que cuenta la zona | Si ve el número antes, la cuenta deja de ser testigo |
| DG4 | **La ubicación se cierra escaneando su cartel**, con «Cerrar sin cartel» y «Reabrir» como excepción | Cero clics extra en el caso normal, y el cierre prueba que la persona estaba ahí |
| DG5 | **Una captura admite varias presentaciones del mismo producto** | Es lo que se ve en el anaquel («3 cajas + 2 displays + 7 piezas») |

**Sus 4 observaciones 🔴 entran como items obligatorios antes de que una pantalla salga a prod:**

| # | Observación | Resolución del PM | Tanda |
|---|---|---|---|
| ICR.UI.1 | La firma del acta podía quedar hecha con la sesión de la mesa y no la del capitán | El acta la firma **la persona** con su propia autenticación en ese momento, no la sesión abierta | T3 |
| ICR.UI.2 | «Detenido» es falso sin red: el servidor guarda la hora de subida, no la de captura | **La captura viaja con su hora de captura** del teléfono, y la supervisión se calcula con ella | T2 |
| ICR.UI.3 | La compuerta podría habilitar el acta con datos viejos o con una lectura fallida | La compuerta se calcula **en el servidor, en el momento de firmar**; con una lectura vieja o fallida el botón se apaga y lo dice | T2 |
| ICR.UI.4 | «Cobertura» cuenta dos universos distintos | **Cobertura = ubicaciones del mapa cerradas.** La cifra vieja (productos × vueltas) se renombra o se retira | T2 |

**Además:**
- **ICR.UI.5** 🟠 corrigió el orden de la lista de «pasan a cero» (etapa 5): primero lo que sí se vendió.
- **ICR.UI.7** 🟠: **la muestra por zona aprobada pasa a ser la quinta condición del acta.** No ataba a nada.
- ⭐⭐ **ICR.UI.8** 🔴 (Edgar, 2026-12-01: *«hacer notorio el rack que se está escribiendo; hacer aún más notorio el cambio de rack, [tu rack ahora es E…] con ventana emergente»*). En la pantalla de prod el rack es un chip chico junto a «Terminé», y al cambiar de rack el código cambia **en silencio**: el contador puede seguir capturando en el anaquel anterior y la captura queda en el rack equivocado. Resolución: (1) **el rack es el ancla de la pantalla**: arriba, en tipografía grande, siempre visible mientras se escanea, con la vuelta; (2) **el cambio de rack es una ventana que bloquea**: «Tu anaquel ahora es **TC061** (Tienda · pasillo C)», con «Ya estoy ahí» que, con `ICR.Z.P2`, se cumple **escaneando la etiqueta del anaquel** (un toque menos y sin poder confirmarlo de lejos); (3) **una captura que no corresponde al rack** (el mapa dice que el producto vive en otro) avisa en el momento (`ICR.Z1.13`). Criterio del auditor: *el contexto en el que se escribe (dónde estoy, qué vuelta) se lee de un vistazo, y todo cambio de contexto se anuncia y se confirma; nunca cambia en silencio.* | T1
- ⭐ **Comida entre vueltas** (Edgar, 2026-12-01): la cuadrilla come entre fases para bajar la fatiga, pero no todos terminan la vuelta 1 al mismo tiempo. La cola ya suelta la vuelta 2 **por anaquel** (quien termina no espera), así que la comida va **en dos turnos** que decide el capitán cuando el tablero muestra la vuelta 1 sin anaqueles por empezar; antes de comer se termina el anaquel y se toca «Terminé». En T2 el tablero del supervisor separa vuelta 1 y vuelta 2 y avisa «la vuelta 1 terminó» (dato para el turno de comida y para la compuerta), sin botón de «iniciar vuelta 2» para los contadores.
- **Contraste:** dos combinaciones de tokens fallan AA: `--fg-3` sobre fila seleccionada en oscuro (4.41) y `--border-color` como único borde de un campo (1.27 en claro, 1.19 en oscuro). Cambiar `tokens.css` necesita aprobación (`DESIGN.md`), así que va como **deuda con nombre** a resolver antes de T4: los campos de estas pantallas llevan un borde que sí pase 3:1.

---

## 18. Las preguntas de Edgar del 2026-12-01, y dónde se resuelven

> Medido ese día contra prod en sólo lectura (`system_identifier` verificado) para contestar con
> números, no de memoria.

### 18.1 ¿Todas las fuentes salen del ODS y están verificadas?

**No todas salen del ODS, y es correcto que no.** Hay dos familias:

| Familia | Qué es | Estado |
|---|---|---|
| **Del ERP, por el ODS** | Foto del libro (`v_inventory_count_book`), documentos del corte (`v_inventory_cut_documents`), costo, factor, historia de inventarios | ✅ Verificadas con testigo: puente producto por producto con 0 diferencias en 8 sucursales [A2]; existencia = kardex con traspasos 99.79–100 % [A12]; factor = ficha 770 de 771 [A13]; costo coherente ~98 % [A11]. **Las dos vistas ya están aplicadas en prod** (2026-12-01 21:49) y dan lo verificado (Yurécuaro: 2,029 positivos y 217 negativos) |
| **Datos propios de la Suite** | El mapa (`warehouse_bins`), qué producto va en qué ubicación (`bin_assignments`), el folio, las capturas, la cola de racks | Son datos que el ERP no tiene; nacen aquí (regla del proyecto: tabla real sólo para datos propios). **Su calidad NO está verificada** contra lo físico: eso es la cuenta del capitán (etapa 1) |

**Lo que NO está verificado y dónde se cierra:** el «Balance de inventario» de Kepler contra el ODS en tiendas [A12, NO MEDIDO] → T1; 69–394 productos por sucursal sin costo juzgable [A11] → se declaran en la valuación (etapa 7, T2); 78 códigos de caja con factor de relleno [A13] → tabla de presentaciones verificada (etapa 2); el mapa contra la realidad → cuenta física del capitán (etapa 1, F2).

### 18.2 ¿Ya se planteó la relación de las tablas?

**A medias.** Existen la anatomía de Kepler (acta, entrada y salida) y los tres anexos de brecha con `archivo:línea`, pero **no hay un mapa único del modelo de datos del inventario**: 18 objetos entre tablas y vistas (`inventory_counts`, `inventory_count_items` 24 mil renglones, `inventory_count_scan_log`, `inventory_count_rack_state`, `inventory_count_assignments`, `warehouse_bins` 800, `bin_assignments` 2 mil, las vistas de existencia y ubicación, y el catálogo muerto `warehouse_aisles`). → **Nuevo item `ICR.Z0.7` · Mapa de datos del inventario** (T1): cada tabla con su grano, sus llaves, quién escribe, quién lee y qué queda muerto.

### 18.3 ¿Qué pasa cuando un producto está en varias ubicaciones?

**Es la norma, no la excepción.** En Yurécuaro, de 1,644 productos ubicados, **358 (22 %) están en 2 o más ubicaciones**, 294 en 2 o más racks, **227 en tienda Y bodega**, y uno llega a 5 ubicaciones.

- **Lo que ya está resuelto en el diseño:** se cuenta **por ubicación** y la existencia del producto es la **suma** de todas sus ubicaciones (`ICR.Z1.1`); cada ubicación tiene un solo dueño (`ICR.Z1.2`) y la identidad de la captura baja al nivel (`ICR.Z1.3`), así que dos repisas no se pisan.
- ⛔ **El hueco que la pregunta destapa:** si el producto se cuenta en la tienda pero **se olvida en la bodega**, no llega a cero y **no aparece en la lista de «pasan a cero»**: se borra la parte de la bodega en silencio. → **Nuevo item `ICR.Z1.12` · «Faltó en una de sus ubicaciones»** (etapa 5, T2): la compuerta agrega una lista por (producto × ubicación conocida): un producto asignado a una ubicación que se cerró **sin capturarlo**, y con diferencia negativa, se recuenta **en esa ubicación** antes del cero. Con 227 productos en tienda y bodega en una sola sucursal, sin esta lista el cuadre a cero no es seguro.

**Yurécuaro, la piloto, medido el 2026-12-01** (Edgar: *«Yurécuaro es el que está al 100 % con
ubicaciones»*): el **mapa** está completo —324 ubicaciones, 286 de tienda y 38 de bodega—, pero la
**asignación de productos a ubicaciones** no: de 2,029 productos con existencia, **1,542 (76 %)**
tienen ubicación; 487 no. De los 217 negativos, sólo 35 tienen ubicación. Hay 71 ubicaciones sin
ningún producto asignado (55 de tienda, 16 de bodega) y 67 productos asignados sin existencia.
- Contar no depende de la asignación: se cuenta lo que hay en cada ubicación, esté asignado o no.
- ⛔ **Pero el REPARTO sí dependía de ella** (medido el 2026-12-01 en el código de prod `c02e0ef60`): la cola sólo siembra los racks que tienen algún producto del folio asignado, así que en un folio total de Yurécuaro **8 de 56 racks no se le darían a nadie** (BA02–BA04 en bodega; TB15 y TC06–TC09 en tienda) — y un rack que nadie visita es justo lo «no contado» que el cuadre a cero existe para eliminar. Edgar: *«lo importante es que todo sea escaneado, no dónde se encuentre»*. → **Nuevo item `ICR.Z1.15` (T1): la cola reparte TODAS las ubicaciones activas del mapa**, tengan o no asignación; un rack vacío se cierra «vacío a propósito» (pieza `closed_empty` de la compuerta) y lo que se escanee ahí propone su asignación (`ICR.Z0.8`). Para el 2-dic se cubre en el procedimiento (guía).
- Lo que sí depende: dirigir el recuento de «pasan a cero» y la lista de `ICR.Z1.12`. Para los 487 sin ubicación, el recuento tiene que **buscar**, no ir a un lugar.
- ⭐ **Decisión del PM (principio 2): la captura completa el mapa sola** → nuevo item **`ICR.Z0.8`**. Cada producto contado en una ubicación donde no estaba asignado queda propuesto como asignación, con su origen «encontrado en el conteo». Después de la piloto, el mapa de productos de Yurécuaro sale casi completo sin que nadie lo capture.
- **Lotes y caducidad (N4):** quedan **fuera de la piloto** y se evalúan con el ritmo ya medido; decisión del PM por defecto, Edgar la puede revertir.

#### 18.3b El mismo producto, otra vez en el MISMO anaquel: ¿reemplaza o suma? (Edgar, 2026-12-01: *«en vez de reemplazar es mejor sumarlos»*)

**Hoy (prod `c02e0ef60`):** la segunda captura de la misma persona, en el mismo rack y la misma vuelta, **reemplaza** a la primera; la pantalla dice «reemplazó tu captura de 12» y ofrece **«Sumar: 12 + 6 = 18»** en un toque (`ICR.M33`). Sin señal el aviso llega hasta que vuelve.

**Medido el 2026-12-01** (folios 00016 y 00017, `inventory_count_scan_log`): **48 recapturas** de ese tipo; **21 traen la MISMA cantidad**, la mayoría a menos de 30 s de la anterior (doble toque o doble escaneo); el resto son correcciones (1,000,000 → 9; 130 → 0; 7 → 0) o casos ambiguos (60 → 8 a los 7 min). ⚠️ Universo chico y en parte de prueba: el 00016 se canceló.

**Decisión del PM: Edgar tiene razón en el destino, no en sumar a ciegas.**
- Sumar es lo que pasa en el piso (el producto está en el frente y al fondo, en dos repisas) y **le quita al contador la suma de cabeza**; además hace la cola sin red **independiente del orden** (sumar no depende de cuál sube primero), que es la clase de defecto que costó cuatro rechazos del verificador en T0.
- Pero sumar a ciegas convierte en conteo de más las 21 repeticiones idénticas y cada corrección. Por eso → **nuevo item `ICR.Z1.14` (T1): sumar por defecto con dos candados**: (1) la pantalla muestra el acumulado del producto en ese anaquel, «llevas 18 (12 + 6)», con **«Deshacer»** de la última captura en un toque; (2) **misma cantidad, mismo producto y anaquel en menos de 60 s** → pregunta «¿otra vez 9?» con **«Sumar» / «Era el mismo»**. Corregir un número queda en **«Corregir»**, explícito. La ventana de 60 s se calibra con las recapturas del conteo del 2-dic.
- **Mañana 2-dic no cambia** (nada se suelta antes del conteo, P5): la guía dice contar todo el producto del anaquel antes de capturarlo y tocar «Sumar» si aparece más.

### 18.4 ¿Cómo sabe el contador lo que ya contó y no se brinca a otro rack por accidente?

| Riesgo | Control | Dónde |
|---|---|---|
| Contar en el rack equivocado | La ubicación **se abre y se cierra escaneando su cartel** (DG4); las capturas quedan en la ubicación del cartel, no en la que el sistema creía | Etapa 4 · T2/T4 |
| Escanear un producto que el mapa pone en otro lado | **Aviso, no negación** (regla de Edgar): «Este producto también está en B-03; ¿estás en T-12?» — dice **dónde**, nunca **cuánto** | Etapa 4 · nuevo `ICR.Z1.13` |
| Cerrar un rack a medias | Al cerrar, **«faltan 3 del mapa en este rack»** antes de confirmar (ya existe, `[ICR.M20]`) | Etapa 4 · conservar |
| No saber qué ya contó | La lista de **lo recién contado en ese rack**, con corregir o borrar (ya existe, `[ICR.M37]`) | Etapa 4 · conservar |
| Que dos personas cuenten lo mismo | Dueño único por ubicación y nivel; unirse parte el rack por niveles (K5) | Etapa 4 · T2 |
| Saltarse un rack entero | La compuerta: cobertura 100 % de ubicaciones | Etapa 5 · T2 |

⛔ **Requisito físico que no estaba escrito:** para cerrar escaneando el cartel, **cada ubicación necesita una etiqueta con código de barras impresa por el sistema**. → **Nuevo item `ICR.Z.P2` · Impresión de carteles de ubicación** (etapa 2).

### 18.5 ¿Cuánto control humano necesita el sistema?

Lo midió la capa 3: **11 decisiones humanas por inventario**, más los **testigos**, que por definición no se automatizan: contar, recontar y la cuenta física del capitán. Todo lo demás lo hace el sistema (§15.1).

| Tipo | Cuántas | Ejemplos |
|---|---|---|
| **Decisión** (se queda humana) | 11 | Fecha y nombres, firmar el acta de cobertura, causa de una diferencia sin evidencia, aprobar el ajuste, motivo de «avanzar igual» |
| **Testigo** (humano por definición) | 3 | Contar, recontar, contar las ubicaciones del mapa |
| **Excepción** | según el día | «Ubicación vacía», reenviar una captura rechazada, elegir un producto ambiguo |
| **Automático** | todo lo demás | Corte, foto, folios, reparto de racks, listas de la compuerta, causa con documento, exportación, análisis |

### 18.6 Lo que todavía no se había planteado

| # | Hueco | Etapa · tanda |
|---|---|---|
| N1 | **Producto olvidado en una de sus ubicaciones** (18.3) | 5 · T2 · `ICR.Z1.12` |
| N2 | **Carteles de ubicación con código de barras** para abrir y cerrar escaneando (18.4) | 2 · T3 · `ICR.Z.P2` |
| N3 | **Mapa de datos del inventario** (18.2) | — · T1 · `ICR.Z0.7` |
| N4 | **Lotes y caducidad**: el dulce caduca y ya existen lotes FEFO en la Suite; el conteo no los captura | 4 · decidir si entra al trimestral |
| N5 | **Contingencia del día**: sin internet en toda la tienda, batería, teléfonos y escáneres de repuesto, a quién llamar | 1 · procedimiento |
| N6 | **El portal B2B y los pedidos** que entran el domingo del conteo: congelarlos o declararlos como fuera del corte | 3 · T1 |
| N7 | **Limpiar los datos de prueba en prod** (folio `INV-2026-00011` con teórico falso) antes de medir la piloto | — · T0 |
| N8 | **La prueba contra Postgres real es informativa en el CI**: una red de seguridad que no bloquea se ignora | — · decisión del PM: obligatoria para los archivos de `commercial-inventory` |
| N9 | **Retirar lo muerto**: catálogo `warehouse_aisles`, escritura en `commercial.stock`, la prueba HTTP del reparto por pasillo | — · T2 |
| N10 | **Capacitación y aviso a las sucursales** antes de la piloto | 1 · procedimiento |

---

## 19. Cuántos supervisores y qué hacen (Edgar, 2026-12-01)

> *«Evaluando el funcionamiento del sistema, idealmente cuántos supervisores deben existir y cuál es
> su rol a la hora de trabajar?»* Respuesta para Yurécuaro, con lo medido y lo que todavía no.

### 19.1 El tamaño del trabajo, medido

| Dato | Cifra | Medición |
|---|---|---|
| Ubicaciones a recorrer | 324 (286 tienda, 38 bodega) | [A5] |
| Productos con existencia, más negativos | 2,029 + 217 | [A2], vista del libro |
| Capturas esperadas por vuelta (producto × ubicación) | **~2,500**: 2,029 asignaciones vivas más los 487 productos sin ubicación | §18.3 |
| Ritmo de captura | **~62 por hora-persona**, provisional: muestra de 27 capturas | [A7] — NO MEDIDO de verdad hasta la piloto |

### 19.2 La cuadrilla que sale de esos números (estimación; se recalcula con [A10] después de la piloto)

~2,500 capturas ÷ 62 por hora ≈ **40 horas-persona por vuelta**. En un domingo con ~8 horas de conteo:

| Papel | Con segunda vuelta total | Con un conteo + muestra + recuento dirigido (D-Z2) |
|---|---|---|
| Contadores | ~10 | ~6 |
| **Supervisores de zona** | **2** (1 por cada 8 contadores [I: GAO]) | **1–2** |
| Equipo de recuento | 2 (una pareja) | 2 |
| Mesa de control | 1 | 1 |
| Capitán | 1 | 1 |

**Recomendación del PM para la piloto: 2 supervisores de zona**, uno para la tienda (286 ubicaciones, muchas y chicas) y uno para la bodega (38 ubicaciones, pocas pero con cajas cerradas y pesadas, donde más pesa el error de unidad). Ninguno de los dos supervisa la zona de su propia tienda si es personal de ella (K7).

### 19.3 Qué hace un supervisor de zona mientras se cuenta

**Lo que el sistema ya hace por él** (§15): repartir los racks, entregar el siguiente al cerrar, mandar la segunda vuelta a otra persona, detectar quién lleva mucho tiempo con un rack.

**Lo que le queda, en orden de frecuencia:**

| # | Tarea | Por qué es suya |
|---|---|---|
| 1 | **Ver el veredicto de su zona**: «faltan 12 ubicaciones; nadie detenido» o «Juan lleva 25 min en B-07» | Es la única pregunta que contesta su pantalla (P3a, capa 4) |
| 2 | **Distinguir «detenido» de «sin señal»** antes de actuar | Reasignar a alguien que sólo perdió la señal duplica el conteo (DG2) |
| 3 | **Liberar o reasignar una ubicación** cuando de verdad alguien se fue o no avanza | Es una decisión: el sistema no sabe por qué se detuvo |
| 4 | **Hacer la muestra por zona** en los dos sentidos (anaquel → captura y captura → anaquel) | Es la quinta condición del acta (§17). Si su zona no pasa, manda recontarla entera con otro equipo |
| 5 | **Resolver dudas en el piso**: un producto que nadie reconoce, una caja abierta, mercancía que no es de la tienda | Atención en persona; no se automatiza |
| 6 | Avisar a la mesa de control cuando su zona está cerrada | Alimenta la compuerta |

**Lo que NO hace:** contar su propia zona; ver el teórico o las diferencias durante el conteo (DG1: rompería el conteo ciego por voz); aprobar el ajuste; firmar el acta (la firma el capitán).

⚠️ **Hoy la empresa tiene un solo «Supervisor de inventarios»** (capa 3) y en el ensayo del 1-dic supervisó Prevención, que choca con «quien audita no opera». Para la piloto hacen falta **dos personas con la llave de supervisar** que no sean de Prevención ni encargados de la tienda. Los nombres son de Edgar.

---

## 20. Decisiones

Cada decisión llega con su recomendación (método §3.0c). Las de la opción C tienen su detalle en el
[anexo](FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md) §7.

| # | Decisión | Recomendación | Estado |
|---|---|---|---|
| **D-Z1** | Adoptar el cuadre a cero | — | ✅ Edgar, 2026-12-01 |
| **D-F1** | Cómo se hace el segundo conteo | Opción C | ✅ Edgar, 2026-12-03 |
| **D-F8** | Qué es el segundo conteo | Una muestra de todo lo que contó cada contador | ✅ Edgar, 2026-12-03 |
| **D-F7** ⭐ | **Dueño de la fase y fecha de la siguiente sucursal** | — | ✅ **Edgar y Claude; ensayo lun 2026-12-07 e «Inventario 13+13» mar 2026-12-08 en La Piedad Abastos** — Edgar, 2026-12-04 (corregida el mismo día: primero se escribió enero por error) |
| **D-F2** | Tolerancia de «coincide con Kepler» | ±2 % o 1 pieza; granel ±1 % por peso | ✅ Edgar, 2026-12-04 |
| **D-F3** | Meta para firmar | Exactitud del inventario, límite inferior ≥ 95 % | ✅ Edgar, 2026-12-04 |
| **D-F6** | Umbrales de la muestra 13 + 13 | Bueno hasta 3 %, a recuento desde 15 % | ✅ Edgar, 2026-12-04 |
| **D-F9** | ¿Se conserva el filtro de Kepler? | Sí | ✅ Edgar, 2026-12-04 |
| **D-F10** | Qué hace el alto temprano | Pausar 15 min la asignación y repasar los 3 errores más frecuentes | ✅ Edgar, 2026-12-04 |
| **D-F11** | ¿El cierre del anaquel se niega? Revisada el 4-dic: los productos de cada anaquel cambian | Sí, **por estructura** (cada nivel); el mapa sólo como lista de un toque (G1, todo §10.7) | ✅ Edgar, 2026-12-04 |
| **D-F12** | ¿Se puede forzar un cierre o una firma? | Sí, con motivo y marca en cada renglón (G5) | ✅ Edgar, 2026-12-04 |
| **D-F13** | ¿Un defecto escrito y abierto en el camino de captura impide abrir un folio real? | Sí: el folio real sólo se abre con la firma de Edgar (Q6) | ✅ Edgar, 2026-12-04 |
| **D-F14** | Cómo se reparte el final | Por niveles; nunca el mismo nivel a dos personas (G12) | ✅ Edgar, 2026-12-04 |
| D-Z2, D-Z3, D-Z4, D-Z8 | Las del 1-dic (§16, §18) | En sus secciones | Edgar |

⭐ **Todas las que bloqueaban están decididas** (D-F1 a D-F14, al 2026-12-04). Los umbrales (D-F2, D-F3,
D-F6) se calibran en el ensayo del lunes 7 de diciembre.

---

## 21. Riesgos y bloqueos

| Riesgo o bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| ⛔ **La Piedad Abastos tiene 0 ubicaciones en la Suite** (medido el 2026-12-04, sólo lectura) | PM | Sin anaqueles ni niveles no hay cola de conteo, ni ayuda por nivel (G12), ni cierre por estructura (G1). Yurécuaro tenía 324 ubicaciones en 56 anaqueles; PH, 471 en 93 | Croquis de la sucursal capturado y carteles impresos **antes del ensayo**: el croquis es estructura y se puede levantar en 2 o 3 días (Yurécuaro lo hizo del 28 al 30 de noviembre). El mapa de productos es opcional (principio 11) |
| ⛔ **Un solo día entre el ensayo y el inventario** (7 y 8 de diciembre) | PM | Lo que el ensayo encuentre no se arregla a tiempo, y es el patrón del 1 y 2 de diciembre | Las pruebas técnicas (V4 repetir Yurécuaro, V6 teléfono forzado y carga) van por objetivos (especificación 13+13, §9: O3 a O9) y se cierran **antes** del ensayo; el 7 sólo se ensaya, no se construye, y cierra con **sigue / no sigue** por pieza: la pieza que falla el ensayo se apaga el 8 y va por plan B (§6 de la especificación), no se parcha |
| Con el error de hoy, la muestra 13 + 13 manda a recontar casi a todos | PM | En Yurécuaro, 27 de 28 contadores escalarían | Bajar el error antes de contar: R3a, R3b, G9 y la bodega primero. El ensayo mide cuánto bajó |
| **El ensayo necesita un almacén de práctica** separado del real | PM + Sistemas | El folio de prueba ensució el día real (todo F23) | R5, en su mínimo: el almacén de práctica |
| Los permisos «temporales» del 2-dic pueden seguir vigentes | PM | Sólo lo dicen en una nota; no vencen | Medirlo en prod en sólo lectura, y R10 |
| La meta D-F3 queda mal calibrada | PM | Una sola sucursal simulada | El anaquel de referencia del ensayo |
| Se repite construir todo en una noche y usarlo al día siguiente | PM | Pasó el 1 y 2 de diciembre | R1 (commit ensayado), R6 (ensayo), Q6 (lo abierto bloquea) |
| Lo que sólo se ve en un teléfono real no se prueba | PM | Las pantallas se probaron en navegador | Ensayo con los teléfonos y lectores del equipo (V7) |

---

## 22. Definición de terminado

La fase se marca ✅ cuando se cumplen las siete del [método](../../METODO_DE_TRABAJO.md) §5 y los siete
niveles de verificación del anexo
[todo en lo que fallamos](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md) §8.

**Las siete del método:**

- [ ] 1. **Las cinco métricas de la cabecera, remedidas** sobre el folio de la siguiente sucursal, con
  antes y después publicados. La (5) se mide de 60 a 90 días después.
- [ ] 2. Cada capa (§14.3 a §14.6) verificada o declarada **NO MEDIDA**.
- [ ] 3. Todo endpoint que escribe, ejercido contra base real con el payload de la pantalla.
- [ ] 4. Toda compuerta nueva rota a propósito una vez: G1, G4, G7, G9, G11, G12, F5 y Q6 como mínimo.
- [ ] 5. Los primitivos (máquina de estados, «lo contado», intervalo y sorteo) en `libs/`, o deuda con
  nombre.
- [ ] 6. Tracker, `03_LOG_REVISIONES.md`, roadmap de `CLAUDE.md` y el ADR de la opción C, al día.
- [ ] 7. En prod, contado en la siguiente sucursal y firmado por exactitud, o escrito por qué no.

**Los siete niveles de verificación:**

| Nivel | Qué prueba | Cuándo |
|---|---|---|
| **V1** | Cada pieza con su criterio y su prueba negativa | Al cerrar cada pieza |
| **V2** | Pruebas de propiedad: el reparto, la muestra y «lo contado» con datos generados | C1 |
| **V3** | Pruebas contra Postgres real en el CI, **obligatorias** (P1) | Desde el principio |
| **V4** | Repetir las 4,779 capturas de Yurécuaro contra una base de prueba: no se repite ninguna falla del banco Q5 | Antes del ensayo |
| **V5** | Pruebas de mutación sobre el reparto, la firma y el paso a cero | C1 y C2 |
| **V6** | El teléfono forzado (sin red, bloqueado, recargado) y carga con 28 contadores y 4 supervisores | Antes del ensayo |
| **V7** | El ensayo de piso con el anaquel de referencia (R6) | Antes de la sucursal |

**Mientras se cuenta**, una conciliación: lo enviado por los teléfonos es igual a lo aceptado más lo
rechazado con motivo. Si no cuadra, se detiene la asignación.

---

## Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-04 | **D-F7 decidida por Edgar**: dueños Edgar y Claude; ensayo el lunes 2027-01-04 e inventario el martes 2027-01-05 en La Piedad Abastos. Tarjeta #129 en el Tablero PM (antes ICR no tenía tarjeta y la caducidad la mandaba a ⏸️). Dos riesgos nuevos en §21: la sucursal tiene 0 ubicaciones capturadas, y hay un solo día entre ensayo e inventario | Claude, pedido por Edgar |
| 2026-12-04 | Principio 11 (§14.1), de Edgar: el mapa producto → anaquel es información, no verdad absoluta | Claude, pedido por Edgar |
| 2026-12-04 | **Edgar decidió D-F2, D-F3, D-F6 y D-F9 a D-F14** (§20): D-F13, el folio real sólo se abre con su firma; D-F14, la ayuda por niveles y nunca el mismo nivel a dos personas; las demás como se recomendaban. Queda abierta **D-F7** (dueño y fecha) | Claude, pedido por Edgar |
| 2026-12-04 | **D-F11 revisada**: Edgar dijo que no se sabe qué productos tiene cada anaquel porque cambian. Medido ([anexo §10.7](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md)): el mapa de Yurécuaro, hecho 2 a 4 días antes, acertó 1,764 de 1,963 pares (90 %), y 6 de 8 sucursales no tienen mapa. G1 pasa a negar el cierre por estructura (cada nivel) y el mapa queda como lista de un toque que el conteo reescribe; D-F14 decidida por Edgar: por niveles, nunca el mismo a dos personas | Claude, pedido por Edgar |
| 2026-12-04 | **Al terminar no cabía más gente en un anaquel** ([anexo §10.6](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md)), reportado por Edgar: la ayuda se parte por nivel, con un dueño por nivel y sólo si quedan dos pendientes. De 18:48 a 19:07, 26 de 28 personas esperaron sin trabajo mientras 11 anaqueles cerraban. Entran G12 (etapa 4, §14.4, §14.5) y D-F14 | Claude, pedido por Edgar |
| 2026-12-04 | **Plan reestructurado con el método nuevo**, pedido por Edgar: cabecera con las cinco métricas de la opción C y el dueño pendiente (D-F7); etapas 4 y 5 reescritas para la opción C (una vuelta, recuento dirigido, muestra por contador, firma por exactitud); etapa 0 con dos reglas nuevas; §9 con los errores de Yurécuaro; **§14 rehecha por capas C0→C3** con cada pieza, su falla, su grupo de prioridad y si es mínima (reemplaza las tandas T0–T4 del 1-dic, en `46d753d88`); nuevas §20 decisiones, §21 riesgos con dueño y §22 terminado con V1–V7. Las decisiones de diseño de §17 pasan a DG1–DG5 | Claude |
| 2026-12-04 | **Cruce con lo que ya estaba escrito** ([anexo §10](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md)), pedido por Edgar: de los 41 defectos de `inventario-fisico.md` (25 al 27 de noviembre), 6 seguían abiertos al contar y 3 se repitieron en Yurécuaro con el mismo mecanismo (`[ICR.M5]` capturas rechazadas sin aviso, `[ICR.M18]` recaptura que pisa, `[ICR.M19]` historial). De los 9 errores que reportó la operación, dos no tenían pieza: **G10** (quien va a contar llega a «Contar»: el menú lo mandaba a Diferencias o a «sin acceso») y **G11** (la vuelta 2 la abre el servidor por anaquel sin el supervisor). Decisión nueva D-F13: un defecto escrito y abierto en el camino de captura impide abrir un folio real | Claude |
| 2026-12-04 | **Todo en lo que fallamos** ([anexo](FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md)), pedido por Edgar: cuatro revisiones independientes (servidor, teléfono, interfaces, datos de prod) con 101 hallazgos. Lo más grave: dos cuadrillas contaron el anaquel equivocado en la vuelta 2 y el sistema lo aceptó; 1 de cada 5 capturas de la tarde fue rechazada sin que el teléfono lo dijera; cerrar sesión borra capturas sin subir; el número final no se recalcula; «Inventario terminado» sale sin leer Kepler; las pruebas contra base real no pueden ponerse en rojo. Orden de arreglo y 7 niveles de verificación (V1–V7) | Claude |
| 2026-12-04 | **Por qué fallaron los inventarios y cómo no se repite** ([anexo](FASE_ICR_ANEXO_POR_QUE_FALLO_Y_COMO_NO_VUELVE_2026-12-04.md)), pedido por Edgar: las fallas de PH (Kepler en papel, libro sin punto de partida) y de Yurécuaro, cruzadas contra el plan de la opción C. 5 no tenían pieza y 3 la tenían a medias: entran G1–G8 (negar el cierre del anaquel incompleto, una sola definición de «lo contado», nada a cero sin búsqueda, lo forzado marcado, capturas sin subir frenan el cierre…) y el banco de casos de Yurécuaro (Q5). Regla de alto temprano para el día del conteo. Medido en `main`: 0 de 7 arreglos de la cadena hechos. Decisiones D-F10 a D-F12 a Edgar | Claude |
| 2026-12-03 | **El segundo conteo deja de ser total** ([anexo](FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md)), pedido por Edgar: en Yurécuaro las dos vueltas coincidieron en 66.8 % y la 2.ª fue peor testigo que la 1.ª. **Edgar eligió la opción C**: se cuenta una vez; Kepler decide qué se recuenta, una muestra al azar mide la fiabilidad del primer conteo y la persona o el anaquel que falla se recuenta completo. Plan de los 11 cambios por tandas, con el ensayo antes de la siguiente sucursal. **Cruzado el mismo día contra los requisitos y el estándar de calidad** (anexo §13): 12 hallazgos corregidos; la firma se decide con la **exactitud del inventario**, no con la del primer conteo, que recontar no sube; recuento ciego, barrido de completitud y 26 requisitos con su prueba. **Edgar decidió (D-F8) que el segundo conteo es una muestra por contador** (13 + 13 sobre todo lo que contó), y se midió la línea base en el último inventario de Kepler de PH: al menos 13.6 % contado de menos. D-F2, D-F3 (propuesta: ≥ 95 %), D-F6 (umbrales), D-F7 y D-F9 esperan a Edgar | Claude, pedido por Edgar |
| 2026-12-03 | **Auditoría del proceso** ([anexo](FASE_ICR_ANEXO_AUDITORIA_DE_PROCESO_2026-12-03.md)): las compuertas de este plan (§12.4 capas en orden y archivo compartido en serie, §14.1 la red primero, §14.3 tandas T0→T4, l.625 nada se suelta antes del conteo, CIERRE en febrero) **no se ejercieron**: el plan se construyó entero la noche del 1-dic y se usó en Yurécuaro el 2-dic. Doce patrones de error de ingeniería con evidencia y once cambios de proceso con criterio verificable | Claude, pedido por Edgar |
| 2026-12-01 | **Capa 2 escrita** (§14) sobre tres análisis de brecha contra `origin/main` `a60facf67`: ~40 piezas se conservan, 15 se mejoran, 3 se reemplazan; faltan las etapas 1–3 y 5–7. Cinco principios de orden (red de seguridad, compuerta antes del cero, foto aparte, sólo folios totales, Kepler con fecha del corte), cinco tandas T0–T4 y ocho conflictos con el piloto resueltos por el PM (K1–K8). Edgar delegó la conducción de la fase: *«tú eres el PM… sólo consúltame en caso de preguntas muy complejas»* | Claude (PM) |
| 2026-12-01 | **Capa 1: qué se busca, etapa por etapa.** Edgar pidió partir del resumen de la investigación (etapas 0–8 del inventario) y expandir después con capas de desarrollo, usuarios e interfaces, y diseño por usuario. Cada etapa con su qué se busca, técnicas con fuente, cifras del análisis y criterio de terminado. La versión anterior, organizada por fases de construcción, se reutilizará en la capa 2 | Claude, pedido por Edgar |
| 2026-12-01 | Análisis de línea base A1–A9 generado contra prod; D-Z1 (adoptar el cuadre a cero) firmada por Edgar | Claude, pedido por Edgar |
