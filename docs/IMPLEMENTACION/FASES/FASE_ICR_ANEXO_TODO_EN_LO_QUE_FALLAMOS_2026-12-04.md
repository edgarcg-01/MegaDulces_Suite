<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — 55 KB, 578 líneas, 13 secciones.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Buscá tu tema acá y leé sólo ese tramo: `sed -n 'DESDE,HASTAp' docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_TODO_EN_LO_QUE_FALLAMOS_2026-12-04.md`.
> Lo genera `npm run docs:indices` — no lo edites a mano.

| Desde | Hasta | KB | Sección |
|---:|---:|---:|---|
| 25 | 62 | 2 | ICR · Anexo · Todo en lo que fallamos: código, errores, interfaces y pruebas (2026-12-04) |
| 63 | 90 | 2 | 0. En una página |
| 91 | 120 | 7 | 1. Lo que dejaron los datos del piso |
| 121 | 150 | 5 | 2. El código del servidor |
| 151 | 183 | 4 | 3. El código del teléfono |
| 184 | 242 | 6 | 4. Las interfaces |
| 243 | 254 | 1 | 5. Las pruebas |
| 255 | 268 | 2 | 6. Los patrones que explican casi todo |
| 269 | 294 | 2 | 7. Qué se arregla primero |
| 295 | 315 | 2 | 8. Cómo se verifica que funcione |
| 316 | 331 | 1 | 9. Lo que no se midió |
| 332 | 592 | 19 | 10. Cruce con lo que ya estaba escrito antes del 2-dic |
| 593 | 603 | 2 | Bitácora |

<!-- INDICE-AUTO:FIN -->
# ICR · Anexo · Todo en lo que fallamos: código, errores, interfaces y pruebas (2026-12-04)

> ⛔⛔ **2026-12-08: este análisis predijo las fallas del primer 13+13 real y no frenó ninguna.** Sus candados
> no llegaron al código a tiempo. Lo que se aprendió de eso son las reglas 21–24 de `CLAUDE.md`:
> [la bitácora del día](FASE_ICR_ANEXO_PRUEBA_13MAS13_ABASTOS_2026-12-08.md#por-qué-lo-escrito-no-frenó-nada--el-análisis-de-fondo).

> **Pedido de Edgar, 2026-12-04:** *«el sistema falló, y no sólo en estructura, sino en código, en errores,
> en mal diseño de interfaces. Necesito que llegues a entender en todo lo que fallamos».*
>
> **Para:** Edgar y el equipo de desarrollo, antes de construir la opción C.
>
> **Cómo se hizo.** Cuatro revisiones independientes, en sólo lectura, sobre `origin/main` `caefbb53d` (4-dic)
> y sobre los datos de prod del folio `INV-2026-00023` (Yurécuaro, 2-dic):
>
> 1. el código del servidor;
> 2. el código del teléfono (la cola sin red);
> 3. el diseño de las pantallas contra el [estándar de interfaces](../../ESTANDAR_DE_INTERFACES.md);
> 4. un forense de los datos del folio.
>
> El forense **reprodujo primero las cifras ya publicadas**: 4,779 capturas, 284 «deshacer», 66.8 % de
> coincidencia, 395 en desacuerdo, 415 a cero y 31 ceros. También reconstruyó `count_1` y `count_2` desde la
> bitácora en 3,111 de 3,111 renglones-vuelta. El hallazgo más llamativo (§1, F1) se volvió a medir aparte, con
> otra consulta.
>
> **Lo que no se repite aquí** y vive en sus anexos: [cadena de fallas](FASE_ICR_ANEXO_PREVENCION_Y_DEPURACION_2026-12-03.md)
> (C1–C7), [errores del día](FASE_ICR_ANEXO_ERRORES_INVENTARIO_YURECUARO_2026-12-02.md),
> [auditoría del proceso](FASE_ICR_ANEXO_AUDITORIA_DE_PROCESO_2026-12-03.md) y
> [por qué falló y cómo no vuelve](FASE_ICR_ANEXO_POR_QUE_FALLO_Y_COMO_NO_VUELVE_2026-12-04.md) (G1–G8). Este
> anexo agrega lo que esos no vieron. ⚠️ **Corregido el mismo día (§10):** varios hallazgos ya estaban escritos
> en [`inventario-fisico.md`](../../MODULOS/inventario-fisico.md) (25 al 27 de noviembre), y tres de ellos
> estaban abiertos en el tracker cuando se contó. §10 cruza los tres documentos y agrega G10 (roles) y G11
> (vuelta sin autorizar).
>
> **Montos:** a costo, **sin IVA**, con el costo de Kepler de hoy (después del ajuste del 3-dic). Pueden
> diferir unos puntos de los anexos anteriores.

---

## 0. En una página

**El sistema falló en cinco frentes a la vez, y cada uno tapaba al otro.**

| Frente | Lo peor, medido | Hallazgos |
|---|---|---|
| **El piso, visto en los datos** | Dos cuadrillas contaron **el anaquel equivocado** en la vuelta 2 y el sistema lo aceptó sin decir nada. **1 de cada 5 capturas de la tarde fue rechazada** por el servidor (327 de 1,711) y el teléfono no lo dijo en voz alta | 23 |
| **El código del servidor** | Un número final que **no se recalcula** cuando llega otra captura. **Acepta capturas en anaqueles cerrados**, y aceptó 22 después de firmar el acta. El desempate (tercer conteo) **no se puede capturar desde ninguna pantalla** | 20 |
| **El código del teléfono** | **Cerrar sesión, o que la sesión venza, borra la base del teléfono con capturas sin subir.** La cola no tiene tiempo límite: una petición colgada detiene todo | 24 |
| **Las interfaces** | Un toque de más declara un nivel **«vacío»**. «Todos están vacíos» es el botón principal. Un anaquel cerrado con faltantes se pinta **«Cerrado» en verde**. «**Inventario terminado**» sale con sólo teclear un folio de acuse | 29 |
| **Las pruebas** | Las pruebas contra base real **no pueden ponerse en rojo**: el CI se traga su código de salida. 18 + 4 specs **leen el texto del código** en vez de ejercerlo | 5 |

### Lo que más importa entender

1. **El sistema afirmaba antes de saber.** El teléfono decía «anotado», «deshecho» y «ya subió» por lo que
   *pidió*, no por lo que el servidor *aceptó*. El servidor decía «resuelto» con un número que ya no
   correspondía. La pantalla decía «terminado» porque alguien tecleó un folio.
2. **Lo rechazado y lo perdido no dejaban rastro audible.** 579 capturas rechazadas en el día: el código
   del rechazo no se guardó, el teléfono lo puso detrás de un chip y la lista local siguió sumándolas.
3. **Nada frenaba en el momento.** El servidor aceptó capturas en anaqueles cerrados, de productos que no
   son del anaquel y después del acta. El teléfono dejó cerrar con capturas sin subir.
4. **El error no fue de la gente, fue de los eventos del sistema.** El desacuerdo por persona va de 17 % a
   62 %, sin un grupo de «malos contadores». Los peores porcentajes se explican por el anaquel equivocado y
   los recuentos sumados tras las recargas. Los picos de error caen **detrás de cada despliegue**.
5. **Las pruebas daban verde sin medir.** Por eso ninguno de estos defectos frenó una soltada.

---

## 1. Lo que dejaron los datos del piso

| # | Hallazgo | Medición | Qué falló |
|---|---|---|---|
| **F1** ⭐ | **En la vuelta 2 se contó el anaquel equivocado, dos veces** | Lo capturado como **TA13** (47 productos) son **47 de TA01 y 0 de TA13**. Lo capturado como **TB07** (41) son **37 de TA07 y 0 de TB07**. Las cantidades son iguales a las de la vuelta 1 de esos anaqueles. Resultado: 85 productos al doble, y **105 productos propios de TA13 y TB07** ($47.9 mil) nunca contados en la vuelta 2. *Control independiente: otra consulta sobre la bitácora, 4-dic* | El servidor aceptó un anaquel entero de productos que **no son de su mapa**, sin una pregunta. La compuerta no compara la cobertura entre vueltas. La persona de «TB07» queda como la peor del folio (61.6 % de desacuerdo) **sin haber contado mal**. Causa física (etiqueta, cola o lectura): **no medida** |
| **F2** | **117 renglones con una vuelta exactamente al doble de la otra** | En 95 la cifra baja cuadra con Kepler. Origen: 84 por la misma cantidad en dos anaqueles (57 de ellos son F1), 23 por la misma captura repetida unos 25 min después, 7 por una sola captura ya al doble. $37.8 mil | Recapturas que nadie frenó |
| **F3** | **Recuentos sumados tras las recargas** | 72 renglones repetidos exactos, **1,097 piezas** de más ($21.7 mil). 59 tienen una salida de la app entre las dos mitades. Los dos casos masivos: **TA02** (19 renglones, recontado después del despliegue de las 15:38) y **TD03** (22, después del de las 17:32) | El modo «sumar» suma lo recapturado; la lista del teléfono no sobrevivió o no se vio; el servidor no avisa de una recaptura |
| **F4** | **Por qué no coinciden las vueltas** (481 renglones) | Unidad distinta: 66 renglones, **$133.0 mil (la causa más cara)**. Anaqueles distintos: 115, $67.5 mil. Doble: 117, $37.8 mil. Otras: 107, $28.8 mil. Difieren en 1: 66, $2.6 mil | Unidad y ubicación sin barreras |
| **F5** | **1 de cada 5 capturas de la tarde, rechazada** | `POST …/count` desde las 18:00 de México: **327 de 1,711 con error 4xx (19 %)**; en las dos fechas UTC, 579 (la primera incluye los folios de prueba de la mañana). **Sólo 63 tienen motivo conocido** («sin nombre»). Cero errores 5xx. *Fuente: telemetría de uso de la Suite; las llamadas exitosas cuadran con la bitácora* | El servidor no guarda por qué rechaza; el teléfono lo esconde (I1); la lista local sigue sumando lo rechazado (T11) |
| **F6** | **Cerrar el anaquel también fallaba** | `POST …/rack/finish`: **44 de 107 con 4xx (41 %)**. Lecturas del supervisor con 4xx: tablero 144, compuerta y personas 56 cada una, resolver 189 | Permisos y estados mal resueltos en el carril del supervisor (9 de 28 contadores tenían el rol `sin_acceso` y permiso por persona) |
| **F7** | **Capturas aceptadas en anaqueles ya cerrados** | 36 llegaron después del cierre; **25 se tomaron en el teléfono después del cierre**, todas en anaqueles que cerró **otra persona**. TA13 lo cerró el capitán a las 18:59 con 3 personas contando. **22 entraron después de firmar el acta** y siguen vivas | El servidor no mira si el anaquel o la vuelta están cerrados (S4) |
| **F8** | **211 renglones resueltos en un solo clic** | Todos con la misma hora (18:59:59), por el capitán, con la nota «Se toma el único conteo como final». Ninguno revisado uno por uno. Desde la vuelta 1 sola, +$35.5 mil neto | Una acción masiva que convierte «contado una vez» en verdad, sin pedir nada |
| **F9** | **Lo que el sistema escribió como verdad** (2,319 renglones) | Dos vueltas iguales y = Kepler: 654. Cero automático «tras recuento»: **415, −$89.6 mil, con 0 recuentos**. Negativo de Kepler llevado a 0: 191. **Sin número final: 672**: si se publicara la última vuelta (el `COALESCE`), darían −$157.3 mil de faltante y +$122.9 mil de sobrante | Lo no resuelto, a un paso de publicarse como contado |
| **F10** | **Dos ciegos que coinciden y no cuadran no se resolvieron** | 276 renglones con v1 = v2 distintos de Kepler quedaron sin número final (−$18.6 mil) | Ninguna regla dice qué hacer con el acuerdo contra el libro |
| **F11** | **La cola del teléfono se atrasó, no el servidor ni el reloj** | p90 de llegada: 25 s a las 16:15 y **55–68 s de 17:45 a 18:15**; el servidor tardó 74–100 ms por captura. **0 de 174 tardías** se explican por un reloj desfasado. 17 ráfagas de capturas separadas por minutos llegaron en el mismo segundo | La cola sin tiempo límite (T3) en la red saturada por el sondeo de ~1 MB/s del supervisor (corregido a las 18:20). Causa de red **inferida** |
| **F12** | **La app se recargó ~18 veces por persona** | 493 cargas de los 28 contadores; picos de 45 (15:30) y **50 a las 18:45**, después del despliegue de las 18:40. 16 cargas de `/login` de 10 contadores. 526 salidas de la app (15.9 h ocultas en total) | Despliegues a media cuenta y recargas que el candado no cubre (T20) |
| **F13** | **Contadores que volvieron a entrar a media cuenta** | 3 de 28 con su último login dentro de su conteo, seguidos de un hueco (29, 9 y 16 min). Es un piso: sólo queda el último login | Riesgo de borrado de la base del teléfono (T1). **Lo borrado no se puede medir** |
| **F14** | **«Corregir» borró otros niveles** | 17 `replace` borraron **252 piezas** ($4.9 mil) capturadas por la misma persona en otro nivel del mismo anaquel. Ej.: SKU 83340 en BB04 perdió 81 | La identidad de la captura ignora el nivel (S8) |
| **F15** | **73.5 % de las capturas se teclearon sin código** | 3,304 de 4,495; ese camino guarda factor 1. Unidades «500» (35), «250» (10), «400» (2), «CAJA» (13), «KGS» (2), «PAQUETE» (3) | Unidad libre y el código escaneado no viaja (T10) |
| **F16** | **Ceros tecleados** | 31; 26 siguen vivos; 12 con Kepler mayor que cero | Un cero entra como cantidad |
| **F17** | **«Sin nombre» que no cuentan** | 63 capturas, 465 piezas; **60 nunca entraron a la bitácora**: no suman a ningún renglón. Sólo 3 resueltos | La salida para lo no reconocido no termina en el folio |
| **F18** | **El error está repartido** | Desacuerdo por persona: mediana 34.6 %, de 16.7 % a 61.6 %. Las 5 peores tienen el 32 % de los desacuerdos con el 25.5 % de los renglones. Bodega 52.2 % contra tienda 31.9 %. Sin cansancio que crezca con la hora: los picos coinciden con recargas y latencia | No es un problema de personas: es del sistema y del método |
| **F19** | **Asignaciones tardías y sin anaquel** | Las 30 asignaciones se crearon a las 15:47, con 20 personas ya capturando, y ninguna con anaquel | La preparación se hizo en vivo |
| **F20** | **Jornadas que no se cierran** | 37 de 56 siguen «activas»; una se abrió después de la última captura de su persona | Reapertura automática al abrir la app (T6) |
| **F21** | **El desempate nunca existió** | 0 terceros conteos contra 737 renglones en desacuerdo | El tercer conteo no tiene pantalla (S3) |
| **F22** | **Orden de llegada invertido** | 36 de 4,467 pares llegaron al revés del orden del teléfono; el «corregir» se resuelve por orden de llegada | Riesgo confirmado de corrección pisada (T15) |
| **F23** | **El folio de prueba ensució el día** | 224 capturas de folios de prueba de 11:41 a 15:15 | La práctica y el real comparten almacén |

---

## 2. El código del servidor

`libs/commercial/src/lib/commercial-inventory/`, líneas en `origin/main`. Los arreglos de la cadena C1–C7
**siguen todos sin hacerse**.

| # | Sev. | Defecto | Evidencia | En Yurécuaro |
|---|---|---|---|---|
| **S1** | crítico | **El número final no se recalcula.** Una captura o un deshacer posteriores dejan el renglón en `counted` con el `final_qty` viejo, la causa vieja y el `resolved_by` de quien no puso ese número. Al marcar `discrepancy` tampoco se borra el final, y el cierre sólo frena con `final_qty` nulo | `inventory-count.service.ts:2563`, `:2805`, `:2880-2886`, `:4569` | **88** renglones con final y sin estar resueltos. La variante de «pisar lo resuelto a mano» no ocurrió (0) |
| **S2** | crítico | **«Encontrado» en el recuento no guarda cantidad**, cuenta como recontado y el producto **pasa a cero igual** con el rótulo «no encontrado tras recuento» | `compuerta/compuerta.service.ts:636-700`, `compuerta.ts:567`, `inventory-count.service.ts:4732` | No ocurrió: 0 recuentos. Es el camino diseñado |
| **S3** | alto | **El tercer conteo no se puede capturar.** `count_3` sólo se escribe con `recount`, y el único llamador en el frontend no existe | `inventory-count.service.ts:2351`, `comercial.service.ts:1795` | **0** terceros contra **737** en desacuerdo |
| **S4** | alto | **Acepta capturas en anaqueles y vueltas cerradas, y después del acta.** La vuelta de cada anaquel la abre el servidor sin supervisor; el teléfono la repite en `capture_pass` y el servidor le cree (corregido en §10.2) | `niveles-del-rack.ts:158-185`, `inventory-count.service.ts:2350` | **36** tras el cierre, **22** tras el acta (F7) |
| **S5** | alto | **Carrera al calificar.** Se califica en otra transacción, después del commit y sin candado | `inventory-count.service.ts:2853-2906` | El mecanismo existe; en este folio, 0 casos medidos |
| **S6** | alto | **«Ponerle nombre» da por resuelto lo que no entró**: no mira la respuesta de la captura, y la captura responde 200 sin escribir cuando «lo cuenta otro» | `sin-nombre/sin-nombre.service.ts:279`, `inventory-count.service.ts:2402` | 0 de 3 resueltos; 60 de 63 «sin nombre» no entraron nunca (F17) |
| **S7** | alto | Un nivel con sólo «sin nombre» cuenta como no visitado, y al nombrar entra en un nivel declarado vacío | `niveles-del-rack.ts:205-225` | 0 casos |
| **S8** | alto | **«Corregir» borra lo de otros niveles**: la identidad de la captura es (anaquel, persona), sin el nivel | `inventory-count.service.ts:1698`, `:2533` | **17 casos, 252 piezas** (F14) |
| **S9** | alto | **La escritura a Kepler puede duplicarse**: el COMMIT en Kepler va dentro de la transacción de la Suite y el lote se marca después; el escritor no es idempotente | `ajuste-kepler/ajuste-kepler.service.ts:720-757`, `kepler-inventario-sink.adapter.ts:110` | No aplicó: el ajuste se corrió desde `md` |
| **S10** | alto | **Cada captura hace fila detrás del candado del folio** durante ~15 consultas, varias sobre vistas del ODS, sin tiempo límite | `inventory-count.service.ts:1851` | El servidor tardó 74–100 ms en promedio, con un máximo de 1.7 s. **No fue el cuello de este día** |
| **S11** | medio | Un renglón con sólo la vuelta 2 no tiene salida legítima (no se califica, no se resuelve, no bloquea) | `:2969`, `:3117`, `:4562` | 53 renglones |
| **S12** | medio | La cola excluye por anaquel y la segregación por producto: quien contó P en A recibe la vuelta 2 de B, donde no puede capturar P | `inventory-rack-queue.service.ts:643`, `inventory-count.service.ts:2395` | 13 «dejados para otra persona» |
| **S13** | medio | **El motivo de un rechazo no se guarda en ningún lado** | — | 579 rechazos, 516 sin motivo (F5) |
| **S14** | medio | Tres costos distintos para el mismo folio; el tablero pinta $0 cuando falta el costo | `:3449`, `:4824`, `ajuste-kepler.service.ts:216` | — |
| **S15** | medio | El cuerpo de la captura no se valida (el DTO es una `interface`) | `:460` | Riesgo bajo |
| **S16** | medio | `catch` vacíos; uno en la compuerta da por cubierto lo que no pudo leer, y dos dentro de una transacción no la rescatan | `compuerta.sql.ts:737`, `:1874` | — |
| **S17** | medio | Asignar contadores borra y reinserta a todos, sin anaquel; quien sale de la lista recibe 403 en lo que tenía en cola | `:4467-4481` | Asignaciones a las 15:47 sin anaquel (F19) |
| **S18** | medio | «Llevas N» mide la vuelta del folio, no la del anaquel, y no acredita a quien fue «desplazado» | `:3696-3716` | — |
| **S19** | medio | Los folios cíclicos leen y escriben `commercial.stock`, una tabla muerta, y no llegan a Kepler | `:2482`, `:5519` | No aplica a Yurécuaro |
| **S20** | medio | La compuerta sólo bloquea por ubicaciones cerradas (`CONDICIONES_QUE_BLOQUEAN = ['ubicaciones_cerradas']`) | `compuerta.ts:295` | Acta firmada con 395 en desacuerdo |

---

## 3. El código del teléfono

`comercial-inventory-count.component.ts` (C) y `core/services/inventory-offline.service.ts` (S).

| # | Sev. | Defecto | Evidencia | En Yurécuaro |
|---|---|---|---|---|
| **T1** | crítico | **Cerrar sesión, o que la sesión venza (401), borra la base del teléfono con capturas sin subir.** La cuenta de «pendientes» que decide si se borra suma **sólo las visitas** de vendedores. También borra la lista de lo anotado y la preferencia del teclado | `core/services/auth.service.ts:283`, `libs/ui-web/src/session-cleanup.ts:231`, `auth.interceptor.ts:107` | 3 contadores volvieron a entrar a media cuenta (F13); **lo borrado no se puede medir** |
| **T2** | alto | Después de ese borrado la base queda cerrada y **«Anotar» se queda girando para siempre**, sin aviso (no hay `try/finally`) | `auth.service.ts:292`, C:4307-4323 | Huecos de 9–29 min tras el login (F13), compatibles |
| **T3** | alto | **La cola no tiene tiempo límite**: un envío colgado detiene todos los demás | S:900, S:849 | 17 ráfagas; p90 de hasta 68 s (F11) |
| **T4** | alto | **`await flush()` no espera al envío que ya va**: terminar, cerrar el anaquel o deshacer creen que la cola se vació. Sin niveles, «Terminé» ni siquiera intenta subir | S:849, C:2802, C:3842, C:3852 | Capturas que llegan después del cierre (F7) |
| **T5** | alto | La consulta de «¿ya tiene nombre?» reenvía la captura **incompleta y como reemplazo** | S:256-266 | 0 casos medidos |
| **T6** | alto | **Abrir la app después de «Terminar» reabre la jornada** y aparta un anaquel. Es un parche incompleto del 2-dic | C:2753, `inventory-count.service.ts:6061` | 37 jornadas siguen «activas» (F20) |
| **T7** | alto | **Si la app se recarga sin red, no se puede contar**: la captura depende de que el servidor conteste, y dice «No tienes folios para contar» | C:539, C:2665, C:176 | No se puede medir en el servidor |
| **T8** | alto | Sin anaquel, la captura va a la vuelta **del folio**, que puede ir atrás de la del anaquel | `conteo-fase.ts`, C:3176 | 0 casos en este folio |
| **T9** | alto | Una respuesta tardía de la búsqueda **pone el producto equivocado**: no cancela la anterior | C:4107-4153 | No se puede medir: el código escaneado no viaja |
| **T10** | alto | **La unidad marcada depende de quién reconoció el producto** (teléfono o servidor), y el código escaneado no viaja | C:3599, C:4116, S:914 | **73.5 %** de capturas sin código guardado; la unidad es la causa más cara (F4) |
| **T11** | medio | **La lista del teléfono no refleja lo rechazado** y dice «deshecho» antes de saberlo | C:3461, C:2249 | 579 rechazos que siguieron sumando en «llevas» (F5) |
| **T12** | medio | Deshacer «lo que no subió» puede dejar contada una captura que sí subió | S:577-584 | No se puede medir |
| **T13** | medio | Dos pestañas sin candado entre ellas | S, C:2434 | Plausible: la gente entraba escribiendo la dirección |
| **T14** | medio | La lista anotada se corta a 400 y con ella la regla de segregación | C:4390 | Nadie pasó de 331 |
| **T15** | medio | La cola se ordena por la hora del teléfono y el servidor por la de llegada | `cola-de-captura.fallo.ts` | 36 pares invertidos (F22) |
| **T16** | medio | Escanear la etiqueta del nivel con el foco en la cantidad sale como «Eso parece un código» | C:4215, C:709 | No se puede medir |
| **T17** | medio | «Interrupción registrada» se afirma sin esperar al servidor, y el error se traga | C:2568-2578 | — |
| **T18** | medio | El aviso de «sin catálogo descargado» casi nunca puede salir: cuenta llaves, no productos | C:312, C:3971 | — |
| **T19** | medio | **Sondeos que no se pausan** con la pantalla oculta; el catálogo completo se vuelve a bajar cada 10 min | C:4046, C:2190, C:3997 | Batería **no medida** |
| **T20** | medio | El candado de recarga tiene dos huecos (`unrecoverable` y el botón de error) | `app.component.ts`, `app-error-outlet.component.ts:349` | 50 recargas a las 18:45 (F12) |
| **T21** | medio | «Lo contaste en el primer conteo» dice «No se anotó», pero la captura ya se envió | C:4323, C:4365 | — |
| **T22** | medio | **Todos los mensajes duran 2.5 s**, también los errores | C:143 | — |
| **T23** | medio | El teclado de la app no protege del doble toque | C:3532 | 1 caso confirmado: SKU 89225, 22 contra 2 |
| **T24** | medio | Las pruebas de la pantalla **leen el texto del archivo**: ninguna monta la pantalla | `*.pantalla.spec.ts`, `offline-wipe.spec.ts` | — |

---

## 4. Las interfaces

Leídas del código (**sin validación visual**: lo que sólo se ve en un teléfono está al final). La capa es la
del [estándar](../../ESTANDAR_DE_INTERFACES.md).

### 4.1 Contador

| # | Sev. | Defecto | Capa | Evidencia |
|---|---|---|---|---|
| **I1** | crítico | **Lo rechazado llega en silencio y escondido.** Todo el estado de la cola vive dentro de un desplegable cerrado («Falta que hagas algo (N) · Ver qué»); el rechazo no suena, no vibra y no reemplaza al «✓ Anotado» ya mostrado | Veracidad, alcance | C:238-490, C:1993, C:2974. Con F5: 1 de cada 5 capturas de la tarde |
| **I2** | crítico | **Tocar un nivel o escanear su etiqueta lo vuelve «vacío» sin preguntar** al tocar «Terminé» | Veracidad | `conteo-niveles.ts:192-206` («se declara vacío SOLO, sin preguntar») |
| **I3** | crítico | **«Todos están vacíos» es el botón principal** y cierra el anaquel en un toque | Sencillez | C:600, C:3391 |
| **I4** | crítico | «Faltan N productos» se avisa **después** de cerrar, 2.5 s, con «Si ya no están ahí, sigue»; sin niveles, «Terminé» cierra sin preguntar | Sencillez (prevenir) | `enviarCierre` |
| **I5** | alto | «¿Ya terminaste? **Lo que no subió se sigue subiendo**»: falso, la cola sólo sube con la app abierta | Veracidad | C:1251 |
| **I6** | alto | Sin anaquel, la pantalla dice «Escanea un producto» y «Sin anaquel asignado» a la vez, sin botón para reintentar | Comprensión | `conteo-niveles.ts:156`, C:686 |
| **I7** | alto | «Deshacer» borra sin confirmar, con un aviso que no dice qué borró | Respeto | C:743, C:1232 |
| **I8** | alto | **El contador tiene que elegir a qué vuelta van sus capturas**: [Mandarlas a la vuelta 1] [A la vuelta 2] | Comprensión | C:468-474 |
| **I9** | medio | «Reenviar de todos modos» es un ícono sin confirmación que pisa la captura más nueva | Sencillez | C:457 |
| **I10** | alto | **Caja y paquete se distinguen por tres letras** («Cja», «Paq»), sin el factor, y viene marcada la última unidad usada | Veracidad | `conteo-niveles.ts:312-333`, C:3599. El caso Milky Way |
| **I11** | medio | El cambio de vuelta no se anuncia y «Ya estoy ahí» es el botón principal, sin escanear nada | Comprensión | C:551-569, C:3275 |
| **I12** | medio | Los errores importantes salen como avisos de 2.5 s abajo al centro, donde está «Anotar» | Comprensión | C:143 |
| **I13** | medio | Se puede empezar a contar sin el catálogo descargado | Alcance | C:306-316 |

### 4.2 Supervisor y detalle del folio

| # | Sev. | Defecto | Capa | Evidencia |
|---|---|---|---|---|
| **I14** | crítico | **Un anaquel cerrado con faltantes se pinta «Cerrado» en verde**; no se puede reabrir | Veracidad | `inventory-supervisor-panel.component.logic.ts:59`, panel:663, :472-496 |
| **I15** | alto | **No existe la lista de personas.** Una persona sólo aparece si lleva más de 15 min sin capturar | Alcance | `abrirPersona()` sólo la llama una prueba; `personas()` no está en la plantilla |
| **I16** | alto | «Empezar el 2.º conteo» afirma algo que ya pasó (la cola la entrega por anaquel), y hay otro botón con otra regla en el detalle | Veracidad | logic:491, session-detail:216 |
| **I17** | alto | «Sí está» en el recuento no pide cantidad (y en el servidor pasa a cero: S2) | Alcance | panel:365, :1344 |
| **I18** | medio | Nombrar un «sin nombre» alcanza a todas las capturas del mismo código sin decir cuántas | Sencillez | `inventory-sin-nombre-aviso.component.ts` |
| **I19** | medio | «Ir a la compuerta» puede no llevar a ningún lado | Alcance | session-detail:211 |
| **I20** | alto | **«Resolver» propone el 1.er conteo como cantidad final y la causa es opcional**, aunque el cierre exige causa; no hay asignación de causa en lote | Sencillez | session-detail:1585, :621. Con F8: 211 en un clic |
| **I21** | medio | Cuatro nombres para la vuelta: vuelta, fase, conteo, C1 | Comprensión | session-detail:211-432 |
| **I22** | medio | Cantidades sin unidad al resolver | Veracidad | session-detail:606, :618 |
| **I23** | medio | «Ver diferencias» lleva a una lista que puede no tener lo que bloquea | Comprensión | session-detail:1554 |
| **I24** | medio | **Cada pantalla mide el avance con otra regla** (productos, anaqueles, ubicaciones, productos al 100 %) | Veracidad | sessions:255-271 y otras tres |

### 4.3 Ajuste, indicadores e informe

| # | Sev. | Defecto | Capa | Evidencia |
|---|---|---|---|---|
| **I25** | crítico | **«Inventario terminado: todos los documentos tienen acuse de Kepler»** sale con que alguien teclee un folio de acuse; no lee la existencia de Kepler | Veracidad | `comercial-inventory-ajuste-kepler.component.ts:81` |
| **I26** | medio | Un total que suma piezas, kilos y cajas; «Generar de nuevo» sin confirmar | Veracidad | misma pantalla |
| **I27** | crítico | **«La existencia quedó en lo contado»** con sólo que el folio esté reconciliado, aunque el acuse diga «pendiente» | Veracidad | `comercial-inventory-indicadores.component.ts:451` |
| **I28** | alto | El **Informe final** para Dirección y Prevención no tiene puerta; el detalle llama «Reporte final» a los indicadores | Alcance | `app.routes.ts:2231` |
| **I29** | medio | Diferencias históricas: montos sin decir si llevan IVA | Veracidad | `comercial-inventory-variance.component.ts` |

### 4.4 Lo que sólo se puede validar en un teléfono real

El alto de la barra fija; si los avisos tapan «Anotar» con el teclado abierto; si el lector cae en la cantidad
y la regla «parece un código» lo atrapa; toques fallidos en la tira de niveles (48 px) y entre «Corregir» y
«Deshacer»; el contraste al sol y en oscuro; vibración y sonido distintos para anotado, reconocido y error;
en la tableta del supervisor, el mapa de 57 anaqueles y los botones de sólo ícono; y una hora real de
conteo con el teléfono bloqueado a ratos (cola y batería).

---

## 5. Las pruebas

| # | Sev. | Defecto | Evidencia |
|---|---|---|---|
| **P1** | crítico | **Las pruebas contra base real no pueden ponerse en rojo.** `echo "rc=$?"` toma el código de `tee`, no el de las pruebas; las de integración corren sin `pipefail`; el job no está en lo que exige `sellar` | `.github/workflows/ci.yml:1264-1265`, `:1295-1296` |
| **P2** | alto | **22 specs leen el texto del código** (`readFileSync` + `toContain`) en vez de ejercerlo; una «prueba» que lo no contado no es cero busca un `if` en el fuente mientras `cerrarNoContadosTrasActa` sí lo vuelve cero | `inventory-count.no-contado-no-es-cero.spec.ts:78`; 18 en el servidor, 4 en la pantalla |
| **P3** | alto | **Ninguna prueba ejerce el orden de llegada, la concurrencia ni la red lenta**: el cliente de pruebas contesta al instante | `inventory-offline.service.spec.ts` |
| **P4** | alto | **Ninguna pantalla del conteo se monta** en una prueba: enviar, deshacer, retomar, terminar y buscar no tienen prueba de conducta | `*.pantalla.spec.ts` |
| **P5** | medio | La prueba del borrado al cerrar sesión pasa con `pendientes=3` escrito a mano, cuando quien llama nunca cuenta inventario (T1) | `offline-wipe.spec.ts` |

---

## 6. Los patrones que explican casi todo

| Patrón | Dónde se ve | Qué lo corta |
|---|---|---|
| **1. Afirmar antes de saber** | «Anotado», «deshecho», «registrada», «ya subió», «Cerrado» en verde, «Inventario terminado», «La existencia quedó en lo contado», «tras recuento», un final que no se recalcula | Cada rótulo se deriva de lo que el **servidor aceptó** o de lo que se **leyó** de Kepler; si no se pudo, dice «no sé» |
| **2. Lo rechazado o perdido no deja rastro** | 579 rechazos sin motivo guardado, escondidos; borrado de la base al cerrar sesión; descartes del teléfono; «sin nombre» que no entran | El motivo de todo rechazo se guarda; el rechazo se anuncia donde salió «Anotado»; nada se borra con capturas sin subir; cada teléfono reporta enviadas contra aceptadas |
| **3. Nada frena en el momento** | Anaquel ajeno, anaquel cerrado, después del acta, cierre con cola sin subir, nivel «vacío» por un toque, cero tecleado | El servidor niega con motivo; el teléfono no cierra con cola sucia; lo destructivo pregunta nombrando qué |
| **4. Dos definiciones del mismo hecho** | Vuelta del folio contra la del anaquel; unidad del teléfono contra la del servidor; orden del teléfono contra el de llegada; cuatro avances; tres costos; cola por anaquel contra segregación por producto | Una sola definición en `libs/`, usada por todos |
| **5. Lo atómico partido en dos** | Calificar después del commit; Kepler antes de marcar el lote; nombrar sin leer el resultado; deshacer en el teléfono sin el servidor | Lo que debe pasar junto va en la misma transacción, o se marca «en curso» antes |
| **6. La conveniencia en el lugar de la decisión** | «Todos están vacíos» como principal; «Resolver» que propone el 1.er conteo; 211 renglones en un clic; elegir la vuelta | Lo destructivo es secundario y pide confirmar; lo masivo dice cuántos y cuánto vale |
| **7. Pruebas que no muerden** | CI que se traga el rojo; specs que leen texto; sin concurrencia ni red lenta | §8 |

---

## 7. Qué se arregla primero

Por lo que cuesta no arreglarlo, no por tamaño. Cada grupo se cierra con la prueba negativa del caso real.

| Orden | Grupo | Hallazgos | Por qué primero |
|---|---|---|---|
| **1** | **Que la red de pruebas muerda** | P1, P2, P4 | Sin esto, cualquier arreglo de abajo puede volver a romperse sin que nadie lo vea. Es de horas |
| **2** | **No perder capturas** | T1, T2, T3, T4, T7, T12 | Lo perdido no se recupera ni se mide |
| **3** | **No publicar lo que no se sabe** | S1, S2, S6, I14, I25, I27, G3, G4 | Esto es lo que llega a Kepler y a Dirección |
| **4** | **Frenar en el momento** | S4, F1 → **G9**, I2, I3, I4, T21, G1, G2, G7, **G10**, **G11** (§10.3) | Corta los errores más caros donde nacen |
| **5** | **Que el rechazo se oiga** | S13, I1, T11, I5, I12, T22 | 1 de cada 5 capturas de la tarde |
| **6** | **La unidad** | I10, T10, F15, R3b | La causa más cara del desacuerdo: $133 mil |
| **7** | **El supervisor ve lo que importa** | I15, I16, I17, I20, I24, F8 | Hoy no ve a la gente ni lo que se cerró mal |
| **8** | **Lo demás** | S3, S5, S7–S12, S14–S20, T5, T6, T8, T9, T13–T20, T23, I6–I9, I11, I13, I18, I19, I21–I23, I26, I28, I29 | Medio, o ya cubierto por la opción C |

**G9 (pieza nueva, de F1):** una captura de un producto que **no está en el mapa de ese anaquel** pregunta
«¿Estás en TA13? Este producto es de TA01». Si en un anaquel la mayoría de lo capturado es de otro, el
teléfono frena y pide escanear la etiqueta del anaquel. Prueba negativa: repetir TA13 de la vuelta 2 y que
se frene a la tercera captura.

⚠️ **La opción C sola no habría atrapado a tiempo a F1.** Sin segunda vuelta, el anaquel equivocado sale
como «sobra» en los productos de TA01 (recuento inmediato) y como «esperando» en los de TA13, pero hasta
que se cierren otros anaqueles. G9 lo frena mientras se cuenta.

---

## 8. Cómo se verifica que funcione

Al 100 % no se puede demostrar. Lo que sí se puede es que cada falla de este anexo tenga una prueba que la
haga fallar, y que en el piso el sistema diga en el momento si algo se pierde. Siete niveles; ninguno
reemplaza al siguiente.

| Id | Nivel | Qué demuestra | Terminado cuando |
|---|---|---|---|
| **V1** | Un criterio escrito por pieza (los requisitos del plan, §13.2, más G1–G9) | Qué quiere decir «funciona» | Cada pieza con su criterio y su prueba nombrada |
| **V2** | Pruebas de las reglas con casos generados: la suma por ubicación es el total, nada a cero con Kepler positivo sin búsqueda, la misma captura enviada 5 veces cuenta 1, un renglón resuelto no cambia sin volver a calificarse | La lógica | Corren en el CI y una regla rota a propósito las pone en rojo |
| **V3** | Pruebas contra Postgres real en el CI con el cuerpo que manda la pantalla, **obligatorias para el módulo** (P1 arreglado) | Transacciones, candados, permisos, RLS | Romper una aserción frena `sellar` |
| **V4** | **Repetir Yurécuaro**: las 4,779 capturas, en su orden y con sus horas, contra una base de pruebas. Cada hallazgo F de este anexo es una prueba que sale roja con el código de hoy y verde con el arreglo | Que lo que ya pasó no vuelve a pasar | Todos los F reproducidos; ninguno se puede repetir |
| **V5** | Mutar el código crítico a propósito y ver que alguna prueba lo atrapa | Que las pruebas sirven | Ninguna mutación de los archivos críticos sobrevive sin ser vista |
| **V6** | **Castigar al teléfono**: cortar la red, bloquear la pantalla, matar la app, vencer la sesión, dos pestañas, una soltada a media cuenta, desordenar la cola; después, 28 contadores y 4 supervisores simulados | Que no se pierde ni se duplica nada | Enviadas = aceptadas + rechazadas con motivo, en cada escenario |
| **V7** | **Ensayo de piso** (R6) con los teléfonos y lectores reales y un anaquel de referencia; lo verifica alguien que no lo construyó | Todo junto, con personas | Acta del ensayo con su commit |

**Y el día del conteo:** cada teléfono reporta cuántas capturas envió y el servidor cuántas aceptó y rechazó,
con su motivo. Si no cuadra, alarma. **Sin V3, V4, V6 y V7 en verde con ese commit, no se suelta.**

---

## 9. Lo que no se midió

- **El motivo de cada rechazo** (403, 409 o 400): la telemetría sólo separa 4xx de 5xx, por día y por rol.
  El día de las 18:00 en adelante también incluye reintentos del 3-dic.
- **Lo que el teléfono descartó o borró**: no deja rastro (T1, T12). Es justamente la falla.
- **La causa física del anaquel equivocado** (F1): etiqueta mal puesta, la cola que entregó otro anaquel o una
  lectura de cámara.
- **La hora en que cada despliegue llegó a prod**: se usó la hora del commit, salvo la de las 18:40.
- **El historial de logins**: sólo queda el último; F13 es un piso.
- **Batería y red de la tienda.**
- **Todo lo de §4.4**: sólo en un teléfono real.
- Los hallazgos de código marcados como mecanismo sin caso medido (S5, S7, T5, T8) **existen en el código**;
  que no hayan ocurrido en este folio no los absuelve.

---

## 10. Cruce con lo que ya estaba escrito antes del 2-dic

Edgar pidió el 4-dic cruzar este anexo contra dos documentos anteriores. El primero es
[`inventario-fisico.md`](../../MODULOS/inventario-fisico.md) (§9 a §9f), con los defectos del módulo medidos
del 25 al 27 de noviembre. El segundo son los errores que reportó la operación
([errores del día §1b](FASE_ICR_ANEXO_ERRORES_INVENTARIO_YURECUARO_2026-12-02.md)). Hay que añadir la
[auditoría del proceso §4](FASE_ICR_ANEXO_AUDITORIA_DE_PROCESO_2026-12-03.md).

Se hizo con dos revisiones independientes en sólo lectura sobre `origin/main` `2118454da` (4-dic). Las
citas clave se volvieron a leer aparte: la identidad de la captura, la vuelta 2, el aterrizaje del menú y el
campo «máximo de productos». `inventario-fisico.md` también numera sus defectos F1…F42; aquí se citan como
**M-F1…M-F42** para no chocar con los F de §1.

### 10.1 Los defectos de `inventario-fisico.md`: 41, no 42

M-F21 nunca existió.

| Situación al 2-dic | Cuántos | Cuáles |
|---|---:|---|
| Con arreglo en `main` antes del conteo | 30 | M-F1–F9, F11, F13–F15, F17, F18, F20, F22–F24, F26, F27, F31, F32, F35, F36, F38, F39, F41, F42 |
| **Abiertos o a medias** | **6** | **M-F25, M-F28, M-F29, M-F33, M-F34, M-F37** |
| Sin confirmar, retirados o que no son de código | 5 | M-F10, M-F19 · M-F16 · M-F12, M-F30, M-F40 |

**De los 6 abiertos, 3 se repitieron en Yurécuaro con el mismo mecanismo.** Ya estaban escritos y en el
tracker:

| Defecto escrito antes | Item, estado hoy | Lo que pasó en Yurécuaro | En este anexo | En `main` hoy |
|---|---|---|---|---|
| **M-F33**: la recaptura pisa en silencio (27-nov). El arreglo cubrió entre anaqueles, no dentro del mismo | `[ICR.M18]` ⬜ desde el 30-nov | 17 «corregir» borraron **252 piezas** de otro nivel del mismo anaquel | F14, S8 | **Presente**: la identidad es anaquel + persona, sin nivel (`inventory-count.service.ts:1698-1699`, `:1737`, `:2533`) |
| **M-F37**: una captura que sube tarde se rechaza callada | `[ICR.M5]` 🔨 | **327 de 1,711** capturas de la tarde rechazadas, sin motivo guardado | F5, S13, I1, T11 | **Presente**: el estado va detrás de un chip plegado y los avisos duran 2.5 s (contador `:143`, `:238-240`) |
| **M-F34**: la bitácora de lecturas existe y nadie la puede ver | `[ICR.M19]` ⬜ | La operación pidió «el historial general de lecturas» y no apareció (§1b #4) | I15 | **Presente**: `GET :id/aisle-progress` (`inventory-count.controller.ts:363`) no tiene quien lo llame en `apps/` |

Los otros tres no aplicaban a un inventario total:

- **M-F25**: el campo «máximo de productos» de abrir folio todavía concatena. Es un `p-inputnumber` sin la
  directiva `appCantidadFisica`, en `comercial-inventory-sessions.component.ts:475`.
- **M-F28**: el folio todavía se siembra desde varias fuentes, y la rama `commercial` va sin `qty > 0`
  (`inventory-count.service.ts:1266-1295`, `:1486-1490`).
- **M-F29**: es un dato de prod y no se midió aquí.

**Ninguno de los 30 arreglados volvió a fallar con el mismo mecanismo.** Pero en **diez casos** la pantalla
reconstruida el 1 y 2 de diciembre resolvió el caso medido y abrió el de al lado:

| Arreglo anterior | Lo que pasó en su lugar |
|---|---|
| M-F3 y F4: «resolver» sin conteo y mostrando el teórico | Resolver propone `count_1` y la causa es opcional (I20). Se resolvieron 211 renglones en un clic (F8) |
| **M-F20**: avisaba que «un camino nuevo pondría el almacén en cero» | El camino se construyó a propósito, `cerrarNoContadosTrasActa` (`:4732`): **415 renglones a cero** con el rótulo «tras recuento» y sin recuento (F9, S2). Su prueba sólo busca el `if` en el texto (P2) |
| M-F24 y F26: la unidad se nombra y el selector sale siempre | El selector nuevo preselecciona la última unidad usada y abrevia sin factor (`conteo-niveles.ts:313-333`, I10). Fue la causa más cara: $133 mil |
| M-F32: «terminé este anaquel» | Existe, y se usó para cerrar 112 productos sin acabar (errores del día §2). Además, «vacío» se marca con un toque (I2, I3, I14) |
| M-F35: el mismo producto en dos anaqueles ya suma | Se capturó en dos anaqueles en la misma vuelta (84 productos, errores del día §2) |
| M-F11, M-F15, M-F19, M-F22 | Fallas de permisos (F6), del permiso por persona (§1 17:32), avisos de 2.5 s (I1, T22) y un error de carga pintado como «No tienes folios» (T7) |

**Lo que este anexo presentaba como nuevo y ya estaba escrito.** El encabezado decía que este anexo agrega «lo
que esos no vieron». Para estos hallazgos no es cierto, y se corrige aquí:

- **S8 y F14** eran M-F33 con `[ICR.M18]`.
- **S13, I1 y T11** eran M-F37 con `[ICR.M5]`.
- **I15** era M-F34 con `[ICR.M19]`.
- **T1** («lo que sólo vive en el teléfono no existe para el servidor») era el §9c #2 del 25-nov, con otro
  disparador: un teléfono perdido, no el cierre de sesión.
- **T7** era el §9b fila 1 y una variante de M-F22.
- **S19** era el §9 y M-F28.
- **I24** era el §9b fila 2.
- **I25** era el §9c #6.

La barra de avance que sólo mide la primera vuelta (§9b) se «arregló» dos veces: `aef8e94ed`
(`[ICR.M23]`) y `66883e4ba` (`[ICR.M32]`). Aun así, `[ICR.M19]` sigue ⬜ y el servidor sigue calculando
`coverage_pct` sólo con `count_1` (`:3444-3445`).

⭐ **La lección no es «faltó documentar»: los tres que costaron estaban escritos, con item y estado.**
Quedaron ⬜ o 🔨 y el folio se abrió igual. Lo que faltó es una regla: **un defecto escrito y abierto sobre
el camino de captura bloquea abrir un folio real**. Pasa a ser la decisión **D-F13** (§10.5).

### 10.2 Los errores que reportó la operación (§1b): dos no estaban aquí

| # | Error reportado | Lo que dice el código hoy | En este anexo |
|---|---|---|---|
| **1** | **Roles: tenían acceso y sólo entraban escribiendo la dirección** | **La hipótesis del anexo de errores no se sostiene.** Decía que el menú sólo lee el rol. Los permisos del token juntan rol, roles extra y permiso por persona (`login-core.ts` ~200-290), y el menú lee ese mapa ya unido. **Lo que sí lo explica son tres cosas medidas:** (a) en el área Conteo, quien tiene VER + CONTAR **aterriza en «Diferencias»**, porque «Contar» va al final de la lista de aterrizaje (`almacen-tabs.ts:331-340`, `:488`). (b) La puerta «Inventario físico» de Mi trabajo lleva a `/almacen/inventory/sessions`, que exige SUPERVISAR o ASIGNAR (`app.routes.ts:2206`), así que el contador termina en «sin acceso». (c) **Estar asignado al folio** abre la ruta de contar (`contar-inventario.guard.ts`), pero ni el menú ni el aviso de Mi trabajo lo toman en cuenta (`mi-trabajo.component.ts:981`). Además, un permiso dado a media sesión sólo se refresca al recargar, y escribir la dirección recarga | **No estaba.** Pasa a ser **G10** |
| 2 | Sin red no reconocía el producto | Empezar no se frena sin catálogo: primero llama al servidor y después descarga | T7, T18, I13 |
| 3 | Se borraban productos | (a) «Deshacer» sí llega al servidor, sin confirmar qué borra. (b) Deshacer algo que no había subido lo quita de la cola sin avisar al servidor. (c) **Matiz:** hoy lo rechazado **no** se borra del teléfono: queda «rechazado», pero el servidor no guarda ni la captura ni el motivo. (d) Cerrar sesión borra la base del teléfono | G6, T1, T11, T12, I7, S13 |
| 4 | No apareció el historial general | Ver M-F34 arriba | I15, M-F34 |
| **5** | **Pasaron a la 2.ª vuelta sin que el supervisor autorizara** | **La abre el servidor, anaquel por anaquel, sin supervisor.** Al cerrar la vuelta 1 de un anaquel, `finish` crea la vuelta 2 de ese anaquel como libre (`inventory-rack-queue.service.ts:893-904`), y la cola la entrega a quien pida (`:640-650`). `advancePass`, el único paso del supervisor, sólo mueve la fase del folio. Lo que se capturó en una vuelta que ya no corresponde casi siempre **se acepta** (S4) | **Sólo implícito** (S4, T8, I8, I16). Además, [por qué falló](FASE_ICR_ANEXO_POR_QUE_FALLO_Y_COMO_NO_VUELVE_2026-12-04.md) §3 lo descartaba porque «en la opción C no hay segunda vuelta», pero **el código de hoy sí la tiene**. Pasa a ser **G11** |
| 6 | Diseño en teléfonos | Los arreglos del día siguen en `main`. Falta la lista de lo que Edgar vio | §4.4, V7 |
| 7 | Unidades | No es lista cerrada: una unidad desconocida se acepta con factor `null` (`:2242-2264`) | I10, T10, F15 |
| 8 | Batería | Los sondeos no se pausan con la pantalla oculta | T19 |
| 9 | La cola sin red, tarde | Sí hay «N por subir» visible. Pero cerrar el anaquel o terminar **no** revisan la cola: el `flush` se traga el error y cierra igual | G7, T3, T4 |

**Corrección a S4 (§2):** decía «la vuelta la decide el teléfono». Es impreciso: la vuelta de cada anaquel
la **abre el servidor** al cerrar la vuelta 1, el teléfono la repite en `capture_pass` y el servidor le
cree.

**Los arreglos del día (§1 de errores) siguen en `main`.** Los 22 commits están y ninguno se revirtió.
Quedan parciales:

| Commit | Lo que dejó sin cubrir |
|---|---|
| `91b9230e4` | Al candado de recarga le quedan dos huecos (T20) |
| `a446ab3f7` | Retomar reabre la jornada aun después de «Terminar» (T6) |
| `76710e8d7` | Sólo limita a una recarga cada 10 s (T19) |
| `e9be31cbe` | Sólo para quien tiene CONTAR, no para quien está asignado (G10) |
| `d90312708` | La unidad sale de Kepler, pero se acepta texto libre |
| `49704adaf` | El supervisor ve la vuelta 2, pero no la controla (G11) |
| `18f435bf7` | «Lo no encontrado pasa a cero» es el camino que G4 retira |

⚠️ Los permisos «temporales» del 2-dic sólo lo dicen en una nota: no tienen vencimiento ni nada que los
retire. Si siguen vigentes en prod **no se midió**.

### 10.3 Las dos piezas nuevas

- **G10. Quien va a contar llega a «Contar».**
  - Para quien tiene CONTAR o está asignado a un folio vivo, «Contar» es el aterrizaje del área Conteo.
  - La puerta de Mi trabajo lleva a una pantalla donde esa persona sí entra.
  - El aviso «Tienes el conteo X» también sale para quien sólo está asignado.
  - Prueba negativa con tres usuarios: uno con permiso sólo por persona, uno sólo asignado y uno con
    VER + CONTAR. Ninguno escribe la dirección.
  - Tanda 2, junto a G1.
- **G11. Ninguna vuelta ni recuento empieza sin la orden del supervisor.**
  - La vuelta 2 de un anaquel, o el recuento dirigido de la opción C, nace bloqueada. La libera el
    supervisor, por anaquel o en bloque.
  - El servidor rechaza, con motivo guardado (S13), lo capturado para una vuelta que no está abierta.
  - Si la opción C retira la vuelta 2 ciega, se retira **del código**, no sólo del plan.
  - Prueba negativa: cerrar la vuelta 1 de un anaquel y verificar que la cola no entrega su vuelta 2 hasta
    que el supervisor la libere.
  - Tanda 2, junto a G4.

En §7 se suman al grupo 4 (frenar en el momento): **G10** porque sin ella el contador no llega a contar,
**G11** porque es el freno de la vuelta. Al grupo 7 se suma M-F34 (el historial), y al grupo 8, M-F25
y M-F28.

### 10.4 Los patrones de la auditoría del proceso que este anexo no tomaba

[La auditoría del proceso](FASE_ICR_ANEXO_AUDITORIA_DE_PROCESO_2026-12-03.md) §4 tiene doce patrones. §6 de
este anexo sólo recoge del todo dos: reglas derivadas en cada pantalla (4.2) y pruebas verdes que no medían
(4.12). Los demás **son causas del código descrito aquí** y no tenían grupo:

| Patrón (auditoría §4) | Dónde se ve en este anexo | Qué se hace |
|---|---|---|
| 4.1 Máquina de estados implícita | S4, S11, G11 | El folio, el anaquel y la vuelta pasan a ser estados con transiciones permitidas en `libs/`. Es la base de G1, G7 y G11 |
| 4.3 Servicio monolito (6,435 líneas) | Todo §2 | Partirlo por estado antes de la tanda 2, para que cada pieza G tenga su archivo y su prueba |
| 4.4 Modo del folio como bandera | F23 | Un modo por folio, declarado: real, prueba o capacitación |
| 4.5 Default que apaga la seguridad | S20 | Ya es regla del proyecto: los defaults de seguridad nacen encendidos |
| 4.8 Permisos descubiertos en el piso | F6, §10.2 #1 | G10 más la verificación de cuentas del día anterior |
| 4.9 Flujo descubierto construyendo | §1b completo | El ensayo de piso (V7) antes del folio real |
| 4.10 A lo ancho antes de cerrar | M-F33, M-F34, M-F37 | La regla D-F13 |
| 4.6, 4.7, 4.11 | I25, T19, V4 a V7 | Ya cubiertos a medias en §8 |

### 10.5 Decisión nueva

- **D-F13. ¿Un defecto escrito y abierto sobre el camino de captura bloquea abrir un folio real?**
  ✅ **Sí: el folio real sólo se abre con la firma de Edgar** — Edgar, 2026-12-04. Al abrir un folio que no es de prueba, el sistema lista los items ICR abiertos
  marcados como «camino de captura». Si hay alguno, pide la firma de Edgar con la lista a la vista. Hoy
  serían `[ICR.M5]`, `[ICR.M18]` y `[ICR.M19]`.

### 10.6 Al terminar, no cabe más gente en un anaquel

Lo reportó Edgar el 4-dic: al final del conteo, más de dos personas no podían estar en un anaquel para
ayudarse a terminarlo.

**Medido en prod** (sólo lectura, folio de Yurécuaro del 2-dic):

- Mientras quedaban niveles, la ayuda **sí** juntó gente: de 18:13 a 18:48, 20 ayudantes recibieron 39
  niveles en 12 anaqueles-vuelta, y tres anaqueles llegaron a tener 6 personas. En todo el folio, 99 de
  112 anaqueles-vuelta los terminó una sola persona.
- **Al final se trabó.** De 18:48 a 19:07, **26 de 28 personas** estaban en «recontador», esperando sin
  nada que hacer. El sistema les asignó **cero** recuentos.
- Mientras tanto, **11 anaqueles-vuelta** (todos de la vuelta 2) seguían abiertos y cerraron entre 18:51 y
  18:59. Dos de ellos los terminó **una sola persona**, sin un solo nivel cedido.

**Por qué, en el código** (`inventory-level-help.service.ts`, `[ICR.Z1.16]`):

1. La ayuda se reparte **por nivel**, y cada nivel tiene **un solo dueño**. Un segundo que captura en él
   recibe `409 NIVEL_DE_OTRO`.
2. Sólo se parte un tramo con **dos niveles pendientes o más**: `partirMitadSuperior` no devuelve nada con
   menos, y `elegirTramo` filtra `pendientes.length >= 2`. Un anaquel al que le queda un nivel no admite
   a nadie.
3. Nadie ayuda en un anaquel donde tuvo una vuelta anterior (segregación). En la vuelta 2 eso deja fuera
   a una parte de la cuadrilla.

El tope no es «dos personas»: es **una persona por nivel pendiente, y sólo si quedan dos o más**. Al final
de cada anaquel quedan uno o dos niveles, y el resto de la gente se va a esperar. Y la espera no tenía
trabajo, porque el recuento todavía no era una cola.

**No medido:** cuántas veces alguien intentó capturar en un nivel ajeno y recibió el 409. El rechazo no se
guarda (S13).

**Pieza nueva:**

- **G12. Al final, nadie espera sin trabajo.**
  - La ayuda sigue siendo **por nivel**, y un nivel **nunca** se asigna a dos personas: lo decidió Edgar
    el 4-dic (D-F14). Así cada renglón tiene un solo autor, que es lo que la muestra de la opción C (F3)
    necesita para calificar a cada contador.
  - «Recontador» deja de ser una sala de espera. Sin anaquel ni parte de nivel, la cola entrega trabajo de
    la opción C: recuento dirigido (F2), búsqueda (G4), muestra (F3) o barrido (F10), nunca de lo que
    contó esa persona. Como G11 hace nacer bloqueado el recuento, el supervisor ve «N personas esperando y
    M recuentos por liberar» y los libera con un toque.
  - Métrica: minutos con gente esperando mientras hay trabajo liberable. En Yurécuaro: hasta 26 personas
    durante 19 minutos. Meta: cero.
  - Prueba negativa 1: un anaquel con un nivel pendiente, tres personas libres y recuentos liberados. El
    nivel sigue con una sola persona y las otras dos reciben recuento. Con la regla de hoy, esperan
    (rojo). Un segundo que captura en un nivel ajeno recibe el rechazo, con motivo guardado (S13).
  - Prueba negativa 2: con recuentos pendientes y gente esperando, el aviso aparece. Si se apaga, la
    prueba se pone roja.
  - C2 (la cola) y C3 (el aviso del supervisor). Grupo 7 de §7.

**Decisión nueva:**

- **D-F14. ¿Cómo se reparte el final?** ✅ **Por niveles; nunca el mismo nivel a dos personas** — Edgar, 2026-12-04. Se
  proponía partir el nivel por producto; con la decisión, G12 se queda en su otra mitad: que nadie espere
  sin trabajo.

### 10.7 Los productos de cada anaquel cambian: G1 no puede creerle al mapa

Lo dijo Edgar el 4-dic, sobre D-F11: «no sabemos qué productos están asignados por rack, porque cambian
constantemente».

**Medido en prod** (sólo lectura, `commercial.bin_assignments` contra lo capturado en el folio de
Yurécuaro del 2-dic):

- El mapa de Yurécuaro se levantó del 28 al 30 de noviembre, **2 a 4 días antes** de contar: 2,105
  asignaciones, de las que ya se habían dado de baja 76.
- De los **1,963** pares producto × anaquel del mapa, **1,764 (90 %)** se encontraron en ese anaquel,
  **93 (5 %)** se encontraron en otro y **106 (5 %)** no se encontraron en ninguno.
- Visto del otro lado, de los **2,151** pares que se contaron, el mapa predijo 1,764 (82 %). Otros 128
  eran productos que el mapa no tenía en ningún lado.
- Seis de las ocho sucursales **no tienen mapa** (§ «Por qué, en nueve datos» del plan).

⭐ **La regla, en palabras de Edgar (4-dic): el mapa «lo podemos usar como información, pero no como verdad
absoluta».** Nada se niega, se acepta ni pasa a cero porque el mapa lo diga.

**Edgar tiene razón en lo que importa:** el mapa no es la verdad del anaquel. Aun recién hecho, 1 de cada
10 renglones ya no estaba donde decía, y en la mayoría de las sucursales no existe. Una compuerta que exija
**creerle** pondría al contador a firmar «aquí no está» unas cuatro veces por anaquel, y en seis sucursales
no tendría nada que comparar.

**Pero el aviso solo ya se probó y no sirvió:** en Yurécuaro salió 91 veces y no evitó un solo anaquel
cerrado con productos sin contar (por qué falló, §5). Por eso G1 se reformula en vez de retirarse:

- **G1 (reformulada). El cierre se niega por la estructura del anaquel, no por el mapa.**
  - Lo que no cambia es el anaquel: sus niveles. El cierre se niega mientras haya un nivel sin captura y
    sin «nivel vacío» marcado. Eso vale también donde no hay mapa.
  - El mapa entra como **«la última vez estaba aquí»**, no como «debe estar aquí». Al cerrar, el teléfono
    muestra esa lista y cada producto se resuelve con **un toque**: «lo conté» o «no está aquí». Obliga a
    mirar, no a creer. Sin firma: la firma se queda para «nivel vacío».
  - «No está aquí» **no pasa a cero**: manda el producto a la cola de búsqueda (G4) si Kepler dice que
    hay existencia, y **le quita esa asignación** al mapa.
  - **El conteo reescribe el mapa:** lo encontrado en cada anaquel queda asignado ahí. La tabla ya tiene
    `origin_count_id` y `removed_by_count_id`, pero el folio de Yurécuaro no escribió ninguna. Así el
    siguiente conteo arranca con un mapa de días, no de meses.
  - Prueba negativa: un anaquel con un nivel sin tocar no cierra, haya mapa o no. Un producto del mapa que
    no está se resuelve en un toque, va a búsqueda y deja de estar asignado ahí.
- **G9 se apoya en el cartel, no en el mapa.** Para saber que el contador está en el anaquel correcto, se
  escanea el cartel del anaquel al abrirlo y el de cada nivel (DG4). El mapa sólo pregunta («este producto
  estaba en TA01»); nunca frena por sí solo.
- **G12 tampoco depende del mapa:** Edgar decidió el 4-dic (D-F14) que la ayuda sigue siendo **por
  nivel** y que un nivel nunca se asigna a dos personas.

D-F11 cambia de «¿se niega por el mapa?» a: **¿se niega el cierre por estructura (cada nivel con captura o
«vacío»), con el mapa sólo como lista de un toque?** ✅ **Sí** — Edgar, 2026-12-04 («en todo lo demás, lo que recomiendas»).

---

## Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-04 | Anexo creado a pedido de Edgar: cuatro revisiones independientes (servidor, teléfono, interfaces, datos de prod) con 101 hallazgos, 7 patrones, el orden de arreglo y los 7 niveles de verificación. F1 (anaquel equivocado) verificado aparte con una consulta propia | Claude |
| 2026-12-04 | §10, a pedido de Edgar: cruce con `inventario-fisico.md` (41 defectos; 6 abiertos al contar y 3 de ellos repetidos en Yurécuaro: `[ICR.M5]`, `[ICR.M18]`, `[ICR.M19]`) y con los 9 errores que reportó la operación. Se agregan G10 (quien va a contar llega a «Contar») y G11 (ninguna vuelta sin la orden del supervisor), y la decisión D-F13. Se corrige S4 y la frase «lo que esos no vieron» | Claude |
| 2026-12-04 | §10.6, reportado por Edgar: al terminar no cabe más gente en un anaquel. Medido en prod: de 18:48 a 19:07, 26 de 28 personas esperaron sin trabajo mientras 11 anaqueles cerraban, dos de ellos con una sola persona. La ayuda se parte por nivel, con un dueño y sólo si quedan dos pendientes. Entran G12 y D-F14 | Claude |
| 2026-12-04 | §10.7, por lo que dijo Edgar sobre D-F11 (los productos de cada anaquel cambian). Medido: el mapa de Yurécuaro, hecho 2 a 4 días antes, acertó 1,764 de 1,963 pares (90 %), y 6 de 8 sucursales no tienen mapa. G1 se reformula: el cierre se niega por estructura (cada nivel) y el mapa es una lista de un toque que el conteo reescribe. G9 se apoya en el cartel; D-F14 decidida por Edgar: por niveles, nunca el mismo a dos personas | Claude |
| 2026-12-04 | §10.7: la regla de Edgar, «el mapa como información, no como verdad absoluta» | Claude |
| 2026-12-04 | Edgar decidió D-F2, D-F3, D-F6, D-F9 a D-F14 (D-F13: el folio real sólo se abre con su firma; D-F14: por niveles, nunca el mismo a dos personas; las demás como se recomendaban). G12 deja de partir el nivel. Sigue abierta D-F7 | Claude |
