<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — 232 KB, 2216 líneas, 35 secciones.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Buscá tu tema acá y leé sólo ese tramo: `sed -n 'DESDE,HASTAp' docs/IMPLEMENTACION/FASES/FASE_ICR_ESPECIFICACION_INVENTARIO_13-13.md`.
> Lo genera `npm run docs:indices` — no lo edites a mano.

| Desde | Hasta | KB | Sección |
|---:|---:|---:|---|
| 47 | 58 | 1 | Inventario 13+13 · Especificación (La Piedad Abastos, 8-dic-2026) |
| 59 | 70 | 1 | 1. Qué es |
| 71 | 85 | 3 | 2. El flujo, en orden |
| 86 | 96 | 1 | 3. Quién hace qué |
| 97 | 109 | 1 | 4. Las reglas que nunca se rompen |
| 110 | 116 | 1 | 5. Qué significa «funciona» |
| 117 | 120 | 1 | 6. Plan B por pieza |
| 121 | 131 | 1 | 7. Fuera de alcance el 8 (declarado) |
| 132 | 145 | 1 | 8. Lo que falta para firmar |
| 146 | 177 | 5 | 9. Objetivos y entregables |
| 178 | 179 | 1 | 10. Avance y hallazgos |
| 180 | 203 | 3 | O3 · La red — hecha en local, falta verla en el CI |
| 204 | 223 | 2 | O2 · El modelo — hecho |
| 224 | 254 | 3 | O6 · La estructura en la base (C0) — hecha en local |
| 255 | 323 | 6 | O6 · El motor (C1) — hecho en local |
| 324 | 382 | 6 | O6 · La API del recuento (C2) — hecha en local |
| 383 | 458 | 6 | O6 · Las pantallas (C3) — diseño, escrito antes de construir |
| 459 | 562 | 13 | O6 · Las pantallas (C3) — hechas en local |
| 563 | 614 | 6 | O4 · El simulador de piso — diseño, escrito antes de construir |
| 615 | 772 | 14 | O4 · El simulador de piso — hecho en local |
| 773 | 865 | 9 | O7 · El catálogo de escenarios — diseño, escrito antes de construir |
| 866 | 1160 | 31 | O7 · El catálogo de escenarios — hecho en local |
| 1161 | 1233 | 13 | O5 · Los arreglos del conteo — diseño, escrito antes de construir |
| 1234 | 1575 | 38 | O5 · Los arreglos del conteo — hechos en local |
| 1576 | 1635 | 6 | O8 · El plan B — diseño, escrito antes de construir |
| 1636 | 1771 | 11 | O8 · El plan B — hecho en local |
| 1772 | 1814 | 7 | O9 · La tabla pieza por pieza — propuesta, espera la firma de Edgar |
| 1815 | 1874 | 6 | O13 · El protocolo del día — borrador, lo revisa Edgar |
| 1875 | 1943 | 4 | O11 · La Piedad lista — lo que se puede medir desde el sistema |
| 1944 | 2034 | 6 | O12 · La gente lista — lo que se puede medir desde el sistema, y la capacitación en borrador |
| 2035 | 2075 | 3 | RC · El recuento completo de quien contó poco lo ordena el supervisor — hecho en local |
| 2076 | 2123 | 4 | F · La firma del acta — hecha en local |
| 2124 | 2155 | 4 | SIM · Lo que destapó el simulacro — arreglado en local |
| 2156 | 2237 | 7 | O8 · La vigilancia — tres listas de pistas, hechas y probadas en local |
| 2238 | 2263 | 11 | Bitácora |

<!-- INDICE-AUTO:FIN -->
# Inventario 13+13 · Especificación (La Piedad Abastos, 8-dic-2026)

> **Estado:** borrador para firma de Edgar · escrito el 2026-12-04.
> **Al firmarse se congela.** Un cambio después de la firma necesita una firma nueva y su renglón en la
> bitácora. Todo lo que se construya y se pruebe para el 8 se verifica **contra este documento**. Si no
> está aquí, no se hace.
>
> Sale de: [plan de ICR](FASE_ICR_PLAN_CUADRE_A_CERO.md) §20 (D-F1 a D-F14) y la
> [opción C](FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md) §3.

---

## 1. Qué es

Un **inventario total con cuadre a cero** que se hace **en un solo día**:

- se cuenta **una vez, a ciegas**;
- lo dudoso lo **recuenta otra persona**, también a ciegas;
- de cada contador se recuentan **13 renglones al azar, y 13 más** si sale un error;
- el acta se firma **sólo si la exactitud medida llega a 95 %**.

El nombre viene de esa muestra. En el código, el folio es total (`type = 'full'`) con el método
`trece_mas_trece` (`inventory_counts.method`), que convive con el de siempre (`dos_vueltas`).

## 2. El flujo, en orden

| # | Paso | Regla | Decisión |
|---|---|---|---|
| 0 | **Antes de abrir** | Croquis con anaqueles y niveles, y carteles puestos. Cada contador entra con **su propia cuenta** y llega a «Contar». Se mide el wifi del piso y los teléfonos están cargados. El folio se abre como 13+13, con la hora de corte y los movimientos congelados | D-F7 |
| 1 | **Conteo** | Cada contador recibe un anaquel de la cola y escanea su cartel. Cuenta nivel por nivel sin ver el teórico, y escanea el producto que tiene en la mano. El anaquel sólo cierra cuando cada nivel está contado o **declarado vacío y confirmado**, y cuando el teléfono tiene **0 por subir**. La ayuda es por nivel, **nunca el mismo nivel a dos personas** | D-F11, D-F14 |
| 2 | **Reparto** al cerrar cada anaquel | Se compara el **total del producto** en todas sus ubicaciones contra Kepler, con tolerancia de **±2 % o 1 pieza**. Cada producto cae en uno de cinco: **aceptado**, **recontar**, **sobrante por verificar**, **buscar**, o **se resuelve solo** (Kepler ≤ 0 y no se encontró nada). Lo que salió de menos espera a que cierren todas sus ubicaciones | D-F2, D-F9 |
| 3 | **Recuento dirigido** | Lo hace **otra persona**, a ciegas: no ve el primer conteo ni Kepler. Hay tres testigos. Si el recuento coincide con el primer conteo o con Kepler, eso decide. Si los tres difieren, el supervisor hace un tercer conteo | D-F5 |
| 4 | **Muestra 13+13** | Se sortean con semilla registrada **13 renglones** de lo que contó cada persona, y los recuenta gente de fuera, a ciegas. **1 error** → se sortean 13 más. **2 errores** → se recuenta **todo lo suyo**. Un anaquel con 2 errores se recuenta completo. **Quien contó 26 renglones o menos** recibe la misma muestra; recontar todo lo suyo es **decisión del supervisor, persona por persona** («Recontar todo lo suyo» en el panel, con su firma y su hora). Antes del 2026-12-07 era automático, y los folios abiertos antes lo conservan | D-F6, D-F8, D-RC |
| 5 | **Barrido** | **1 de cada 10 anaqueles cerrados**, sorteado: otra persona escanea todo lo que ve. Atrapa lo que estaba ahí y nadie anotó | — |
| 6 | **Búsqueda** | Lo que Kepler tiene en positivo y nadie encontró **lo busca otra persona**. Sólo pasa a cero si no aparece. **Nada pasa a cero solo** | G4 |
| 7 | **Alto temprano** | Si 4 de los primeros 5 contadores escalan, se pausa **15 minutos** la asignación de anaqueles y se repasan los 3 errores más frecuentes. Los recuentos no se pausan | D-F10 |
| 8 | **Acta** | Se firma sólo si se cumplen las cinco: (1) todos los anaqueles cerrados; (2) recuentos, búsquedas y terceros conteos resueltos; (3) la **exactitud, en su límite inferior, ≥ 95 %**; (4) nadie escalado tiene recuento pendiente; (5) el barrido está hecho. Forzar una firma exige motivo; cada renglón forzado queda marcado y cuenta como no verificado | D-F3, D-F12 |
| 9 | **Ajuste en Kepler** (después, no el 8) | Con fecha del corte, una sola vez y con acuse. **Lo enciende Edgar** | — |

## 3. Quién hace qué

| Rol | Qué hace | Qué no hace |
|---|---|---|
| **Contador** | Cuenta su anaquel y los niveles que le toquen de ayuda | Ver el teórico; recontar lo suyo |
| **Recontador de fuera** | Recuento dirigido, muestra, barrido y búsqueda | Recontar algo que contó él |
| **Supervisor** (1 por cada 8) | Ve quién tiene qué anaquel y desde hace cuánto, los escalados y el avance; hace el tercer conteo; decide si a quien contó poco se le recuenta todo | Ver el teórico o las diferencias mientras se cuenta; repartir (reparte el sistema) |
| **Capitán del folio** | Abre el folio, vigila el alto temprano, prepara el acta y **la firma** (o Dirección; D-FIRMA) | — |
| **Dirección** | Firma el acta si no la firmó el capitán (D-FIRMA). Una sola firma basta | Ver el tablero o el teórico (la clave de firmar no los abre) |
| **Edgar** | Firma cualquier folio real con defectos abiertos (D-F13) y enciende el ajuste | — |

## 4. Las reglas que nunca se rompen

Se revisan **después de cada escenario** del simulador y **cada hora** el día 8:

1. Lo que mandaron los teléfonos = lo aceptado + lo rechazado con su motivo.
2. Nada pasa a cero sin que alguien lo haya buscado.
3. Cada nivel cerrado tiene captura o un «vacío» declarado por una persona.
4. Un nivel tiene un solo dueño a la vez.
5. Nadie recuenta lo que contó.
6. Quien recuenta no vio el primer conteo ni Kepler.
7. El número final de cada renglón y la exactitud del folio se calculan **dos veces**, por el sistema y por un recálculo independiente, y coinciden.
8. El acta no dice «cumple» si alguna de sus cinco condiciones no está medida.

## 5. Qué significa «funciona»

- **Simulador:** cientos de escenarios del flujo 13+13 en verde, con las ocho reglas intactas en cada uno, y cada regla clave rota a propósito pone alguna prueba en rojo.
- **Fallas:** cada falla catalogada del sistema o de la gente tiene su control (el sistema frena, avisa, o lo cubre un script) o está declarada **NO MEDIDA**.
- **Ensayo del lunes 7:** recorre los pasos 0 a 8 sobre 3 a 5 anaqueles con teléfonos reales. Al final se decide pieza por pieza si sigue. El folio de prueba se cancela y se verifica limpio antes del 8.
- **El 8 no se suelta nada a prod.**

## 6. Plan B por pieza

Si una pieza de los pasos 2 a 6 falla el ensayo, **ese paso se hace el 8 con una lista** que sale de una consulta de sólo lectura cada hora, y gente. El proceso sigue siendo el 13+13; lo único que cambia es la herramienta.

## 7. Fuera de alcance el 8 (declarado)

| Qué | Cómo se cubre el 8 |
|---|---|
| Unidad de lista cerrada (caja / pieza) | Instrucción en la capacitación y un script que marca las diferencias que cuadran con el factor |
| Freno del anaquel equivocado (G9) | Escanear siempre el cartel, y un script de anaqueles que repiten a otro |
| Mapa producto → anaquel | Es información, no verdad (principio 11). La Piedad no lo tiene |
| Máquina de estados completa en `libs/` | Deuda con nombre, para después del 8 |
| Ajuste en Kepler el mismo día | Va después, encendido por Edgar |
| Preconteo sellado de la bodega y zonas reservadas a gente capacitada | Propuesto el 2026-12-07 en su [anexo](FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md), para después del 8. El 8: la bodega la cuenta la gente capacitada, de palabra, y si a otro le toca un anaquel de bodega el supervisor se lo suelta. Se mide el tiempo y la exactitud de la bodega contra el piso para decidir |

## 8. Lo que falta para firmar

- [ ] Número de **contadores** y de **recontadores de fuera** el 8.
- [ ] **Hora de corte** y hora de inicio.
- [ ] Edgar aprueba el alcance mínimo (§2 a §7).
- [ ] **D-O4-1** (el alto temprano hoy no pausa nada) y **D-O4-2** (el lugar que se brincan se da de baja): medidas por el simulador, en §10 «O4 · hecho en local».
- [ ] **D-O7-1** (¿los dos arreglos del servidor, captura tardía y recaptura, entran antes del 8?) y **D-O7-2** (¿el error de muestra se le quita al contador cuando el recuento dirigido le da la razón?): medidas por el catálogo, en §10 «O7 · hecho en local».
- [ ] **D-O5-1** (¿preguntar cada nivel sin captura se queda para **todos** los folios, no sólo el 13+13?), **D-O5-2** (¿se cierra «Resolver renglón» en un 13+13?) y **D-O5-3** (¿el servidor aprende a cancelar una captura «sin nombre» deshecha?): salen de los arreglos y de las revisiones a ciegas, en §10 «O5 · hechos en local».
- [ ] **D-O8-1** (¿una captura sin equivalencia de unidad fuerza siempre un recuento, aunque su número coincida con Kepler?): sale del plan B, en §10 «O8 · hecho en local». Y la firma de la **tabla pieza por pieza** (§10 «O9») y la revisión del **protocolo del día** (§10 «O13»).

**Firma:** ______________________ (Edgar) · fecha: ____________

---

## 9. Objetivos y entregables

Sin fechas, salvo el 8 (decisión de Edgar, 2026-12-04). Cada objetivo **se cierra con su entregable y su
criterio de aceptación**, no con el paso del tiempo. Varios avanzan a la vez: sólo esperan a los que
aparecen en «depende de».

| # | Objetivo | Entregable | Aceptación: se da por hecho cuando… | Depende de |
|---|---|---|---|---|
| **O1** | Saber qué se construye | Esta especificación, firmada | §8 completo y la firma de Edgar | — |
| **O2** | Que la especificación sea verificable | **El modelo**: la máquina de estados (pasos, transiciones permitidas y prohibidas) y las 8 reglas de §4 como verificaciones ejecutables | Cada paso de §2 tiene sus transiciones; cada regla, una función que la revisa | O1 |
| **O3** | Que una prueba en rojo signifique algo | **La red**: el CI falla cuando falla una prueba, y las pruebas contra base real bloquean el inventario. Una base de prueba local con todas las migraciones | Una prueba rota a propósito pone el CI en rojo. La base de prueba se verifica por su identificador y no es prod | — |
| **O4** | Poder ensayar sin gente | **El simulador de piso**: arma el almacén, crea a los contadores y corre el flujo completo con los servicios reales, con semilla | Un escenario de resultado conocido da ese resultado. La misma semilla da lo mismo dos veces | O2, O3 |
| **O5** | Que el conteo no pierda ni invente | **Los arreglos del conteo**: una vuelta desde la pantalla; el teléfono no pierde capturas (cerrar sesión, «Anotar» girando, envío sin tiempo límite, cierre con pendientes); un nivel es vacío sólo si alguien lo confirma; el cierre por niveles sin hueco; nada pasa a cero solo; «Sí está» y «Corregir» ocultos | Cada arreglo pasó de rojo a verde y tuvo revisión a ciegas | O3 |
| **O6** | Que el 13+13 exista en el sistema | **Las piezas del 13+13**: reparto, cola de recuento ciego (dirigido, muestra, escalamiento), barrido, búsqueda, exactitud con su intervalo, firma condicionada, alto temprano, pantalla mínima del supervisor y modo recuento del teléfono | Cada paso de §2 corre en el simulador con las 8 reglas intactas, y el recálculo independiente coincide | O2, O4 |
| **O7** | Saber cómo falla antes de que falle | **El catálogo de escenarios**: cientos de variantes del camino normal, fallas simples, fallas combinadas al azar y la repetición de Yurécuaro. Cada uno con su ID y su semilla | Todos en verde o declarados NO MEDIDOS. Cada regla clave rota a propósito pone alguna prueba en rojo | O4, O5, O6 |
| **O8** | Tener plan B y vigilancia | **Los scripts de operación** (sólo lectura): listas de recuento, muestra y búsqueda; caja contra pieza; anaqueles que repiten a otro; niveles declarados vacíos; rechazos; «0 por subir»; exactitud | Cada script, corrido sobre las capturas de Yurécuaro, da un resultado que ya se conocía | — |
| **O9** | Decidir con evidencia | **La tabla pieza por pieza**: va en el sistema o va por plan B | Cada pieza tiene su evidencia de O7 o su plan B de O8. La firma Edgar | O7, O8 |
| **O10** | Que lo probado sea lo que corre | **La entrega a prod**: empujar, CI, migraciones y soltar | `/api/health` sirve el commit probado | O9 |
| **O11** | La Piedad lista | Croquis verificado (anaqueles, niveles, sin cabeceras dadas de alta como pasillos), carteles, punto de partida de Kepler, wifi medido, teléfonos y lectores probados | Verificación en sólo lectura y lista firmada por el encargado | — |
| **O12** | La gente lista | Lista de contadores, recontadores de fuera y supervisores, cada uno con su **cuenta personal** y su permiso; capacitación de una página; estimación de la carga de recuento | Cada persona entró con su cuenta y llegó a su pantalla | — |
| **O13** | La operación del día escrita | **El protocolo** en una página: quién vigila qué cada hora, a quién se llama, qué se hace si se cae el sistema o la red, y cuándo aplica el alto temprano | Revisado por Edgar | — |
| **O14** | Probar con gente real | **El simulacro**: los pasos 0 a 8 sobre 3 a 5 anaqueles con teléfonos reales. Al final se decide pieza por pieza si sigue, y se congela. El folio de prueba queda cancelado y verificado limpio | Cada pieza tiene su «sigue» o «se apaga» | O10, O11, O12, O13 |
| — | **Inventario 13+13** | **Martes 8 de diciembre** | — | O14 |
| **O15** | Cerrar y aprender | El acta; el escritor del ajuste comparado contra un documento capturado a mano en un Kepler de práctica; una sola corrida con acuse; el análisis de lo aprendido | El ajuste coincide con el acta y se aplicó una sola vez | el 8 |

**Lo que se puede empezar ya, en paralelo:** O1, O3, O8, O11, O12 y O13.

**La ruta crítica**, la cadena que decide si se llega al 8: O2 → O4 → O6 → O7 → O9 → O10 → O14. Si un
eslabón no cierra a tiempo, sus piezas van por plan B (§6). El 8 no se mueve.

---

## 10. Avance y hallazgos

### O3 · La red — hecha en local, falta verla en el CI

| Pieza | Dónde | Evidencia |
|---|---|---|
| Base de prueba local | Clúster propio en `127.0.0.1:5442`, armado desde cero con `dev-bootstrap-empty-db.js`, el mismo camino que el CI | Su identificador no es el de prod. Todas las migraciones registradas; las que asertan datos del ERP quedan declaradas en `public._dev_bootstrap_log` |
| La compuerta del inventario | `scripts/check-pruebas-del-inventario.js` y su deuda declarada | Rojo si una prueba falla o se salta sin estar declarada, si un archivo no carga, si no corrió nada, o si una declarada ya pasa o ya no existe. Su prueba negativa (`--self`) rompe cada regla: 12 de 12 dan rojo |
| El job del CI | `pruebas-inventario` en `ci.yml`: todo el inventario contra Postgres, en serie | Sin `continue-on-error`. Fuera de `sellar` por ahora (no frena el despliegue de lo demás) |
| Arnés | Dos pruebas exigían la base de UNA laptop y en cualquier otra parte se saltaban (10 pruebas); un `sku` nulo tumbaba la simulación en el CI | Arreglado: las 10 corren y pasan |

**La línea base que la red destapó** (2026-12-04, todo el inventario en serie contra la base de prueba):
868 pruebas, 848 verdes, **20 rojas**, 0 saltadas. En el CI de `main` el mismo día: 19 rojas y 19 saltadas,
con el job en verde. Las 20 quedan declaradas, cada una con su motivo y el objetivo que la saca:

| Familia | Rojas | Por qué | La saca |
|---|---:|---|---|
| Compuerta del acta | 10 | El 2-dic (prueba de campo) el acta dejó de frenarse por recuentos, sobrantes, fuera de recorrido y muestra, y el folio pasa solo a revisión al cerrar el último anaquel. Las pruebas esperan las cinco condiciones | **O6**: el 13+13 vuelve a exigir las cinco (§2 paso 8) |
| Avance de la vuelta | 4 | El 2-dic la vuelta del total termina con los anaqueles cerrados y ya no lista producto por producto | ✅ **Saldada con O5 (2026-12-06)**: las cuatro abren ahora un folio cíclico, donde ese avance sigue existiendo |
| Folio de prueba | 4 | El 2-dic la zona del supervisor pasó a ser el pasillo; la prueba pide la zona «T» | ✅ **Saldada con O5 (2026-12-06)**: ahora piden «TA» |
| Mini-simulación de punta a punta | 1 | Llega a la exportación y el ajuste sale vacío | **O15** (el escritor del ajuste). Decía O4: el simulador de piso termina en el acta y no exporta, así que no la saca |
| Lotes FEFO | 1 | Una migración posterior cambió la función del disparador; no es del conteo | Su fase (CANON.7.4c) |

⛔ **Dos decisiones del 2-dic chocan con el 13+13** y O5/O6 las revierten para el método nuevo: (1) el acta
ya no exige las cinco condiciones, y (2) **«lo no encontrado pasa a cero»**, que contradice la regla 2.

### O2 · El modelo — hecho

`libs/commercial/src/lib/commercial-inventory/trece-mas-trece/`: `reglas.ts` (las reglas puras, cada
constante con su decisión), `modelo.ts` (el folio con su bitácora de eventos: lo que §2 prohíbe, lo rechaza
con su código), `invariantes.ts` (las 8 reglas sobre la bitácora, con un recálculo independiente para la
regla 7) y `piso.ts` (un almacén con su verdad y gente que se equivoca con semilla; el germen de O4). El
intervalo de Wilson y el sorteo con semilla viven en `libs/platform-core` (Q3).

Evidencia: 29 pruebas en verde, entre ellas cada una de las 8 reglas rota a propósito. Además, 5 mutaciones
de reglas clave del modelo ponen al menos una prueba en rojo.

**Hallazgos del modelo** (antes de escribir una línea del sistema):

| # | Hallazgo | Qué cambia |
|---|---|---|
| M1 | Con Kepler en **1** y nada encontrado, la diferencia es de 1 pieza y «cabe» en la tolerancia de D-F2: se **aceptaba y pasaba a cero sin búsqueda**. Lo atrapó la regla 2 | Cero encontrado contra Kepler positivo **nunca se acepta por tolerancia**: espera o se busca. O6 debe hacer lo mismo en el sistema |
| M2 | **Un conteo perfecto con 3 contadores no firma.** Su muestra es de 39 renglones, todos bien, y el límite inferior queda en 93.5 %. Para afirmar 95 % sin un solo error hacen falta unos **73 renglones** de muestra (6 contadores) | El acta del simulacro (3 a 5 anaqueles) **no va a cumplir la condición 3 por diseño**: ahí se prueba la firma forzada con motivo, y se dice antes. En La Piedad, con más de 6 contadores, la muestra alcanza |
| M3 | Un producto ya decidido que aparece después en otro anaquel (o en el barrido) quedaba con la decisión vieja | Una captura nueva de un producto decidido lo regresa al reparto |
| M4 | Con Kepler negativo, «vale Kepler» podía dejar un número físico negativo | El número final nunca es negativo |

### O6 · La estructura en la base (C0) — hecha en local

Edgar, 2026-12-04: «lo primero es generar la estructura de 13+13». Va antes del simulador: el simulador
prueba piezas, y las piezas necesitan dónde quedar escritas.

Migración `20261204163437_icr_13_13_estructura_cola_acta_y_teorico.js`. **Extiende lo que existe**
(regla 2) y crea una sola tabla:

| Del modelo | En la base | Qué niega la base |
|---|---|---|
| El folio y su método | `inventory_counts`: `method` (`dos_vueltas` por omisión, `trece_mas_trece`), `method_params` (los parámetros congelados al abrir), `sample_seed` (la semilla del sorteo), `paused_until` / `paused_reason` (alto temprano) | Un 13+13 con doble vuelta, sin semilla o sin parámetros; una pausa sin motivo |
| La cola de recuento ciego (dirigido, tercer conteo, búsqueda, muestra, recuento completo, escalamiento, anaquel, barrido y sus hallazgos) | `inventory_count_recounts`, que ya era «la lista de recuentos»: `status`, `quantity`, `excluded_user_ids`, `reviewed_user_id`, `sample_round`, `aisle_id`, `taken_by`/`taken_at`, `cancel_reason`, `parent_id` | **Regla 5**: quien contó no toma ni hace la tarea. Hecha sin cantidad, tomada sin quién, cancelada sin motivo. Dos tareas vivas del mismo producto o renglón |
| El acta y la firma | `inventory_count_coverage_acts`: `method`, `cumple`, `forced_reason`, `exactitud_inferior`, `exactitud_meta`, `exactitud_medida`, `conditions` (las cinco) | **Regla 8**: «cumple» con una condición sin medir o sin cumplir, o con la exactitud bajo la meta; firma forzada con menos de 10 caracteres de motivo; dos actas del mismo folio |
| Los recontadores de fuera, y cuándo terminó cada contador | `inventory_count_assignments`: rol `recounter`; `work_finished_at` (la cola dio por terminado al contador: de ahí se sortea su muestra) | Un rol inventado; un recontador o supervisor «terminado» |
| Quién vio el teórico | **Nueva** `inventory_count_book_views` (tenant, RLS, auditoría) | Que la cola le dé un recuento a quien vio ese teórico (regla 6) se hace en el servicio, que lee esta tabla |

Lo que ya existe no cambia. `result`, `recounted_by`, `recounted_at` e `item_id` dejaron de ser NOT NULL
en la columna (una tarea nace pendiente), pero las cuatro listas de hoy los siguen exigiendo por CHECK.
Hay **un** camino de producción que inserta (`compuerta.service.ts`), y manda los cuatro.

**Prueba:** `trece-mas-trece/estructura.it.spec.ts`, 20 de 20 en la base de prueba. Cada CHECK se
rompe a propósito y tiene que fallar con el nombre de su restricción. La migración se aplicó, se
volvió a aplicar (es idempotente), se deshizo y se aplicó de nuevo.

**Lo que encontró la prueba:** un 13+13 **sin parámetros pasaba**. `jsonb_typeof(NULL) = 'object'` da
NULL, y un NULL hace pasar el CHECK. Se revisaron todos los CHECK contra NULL y se protegió
`jsonb_array_length`, que truena si no recibe un arreglo.

**Sin probar:** RLS (la conexión de pruebas es superusuario y lo salta) y la aplicación en producción
(va fuera de horario, una por una, cuando Edgar lo diga).

### O6 · El motor (C1) — hecho en local

**El modelo decide y la base es su bitácora.** No se escribió una segunda implementación de las reglas en
los servicios: cada acción del piso que importa al 13+13 llama a `reconciliador.ts`, que:

1. toma un candado por folio (las reconciliaciones de un folio van de una en una);
2. lee lo que la base registró y reconstruye el folio en el modelo (`entradas-de-la-base.ts` arma los hechos en
   orden de tiempo, `repeticion.ts` los aplica). El conteo entra como hechos; los recuentos pasan por los
   comandos del modelo, que es la compuerta (reglas 5 y 6);
3. compara las tareas vivas del modelo con las de la cola por su llave de contenido: inserta lo que falta,
   cancela con su motivo lo que ya no se pide, y pausa el folio si toca el alto temprano.

Es estado deseado contra estado real: correrlo dos veces no cambia nada la segunda (se prueba), y lo que no
se pudo reconstruir se devuelve (inconsistencias, hechos no modelados, capturas cuyo `count_1` no cuadra con
el servicio) en vez de callarse.

**Enganchado en los servicios reales:**

| Acción | Qué hace en un folio 13+13 |
|---|---|
| Abrir (`openCount`, `method: 'trece_mas_trece'`) | Congela parámetros, firmante y semilla; niega un 13+13 cíclico o con doble vuelta. La semilla no viaja en la respuesta |
| «Dame el siguiente» (`takeNext`) | El recontador de fuera no recibe anaquel. Con el alto temprano, no se entregan anaqueles ni ayuda (a quien ya tiene uno no se le quita). Quien se queda sin nada **termina**: se escribe `work_finished_at` y corre el motor (se sortea su muestra) |
| «Terminé este anaquel» (`finish`) | Al cerrar un anaquel entero corre el motor: reparto y sorteo del barrido |
| «Unirme» (`join`) | Se niega (regla 4: un nivel, un dueño). La ayuda sigue siendo por niveles |

⛔ **El motor nunca frena el conteo.** Corre después de que la acción se confirmó, en su propia transacción:
no alarga los candados de la tabla de la cola, y si falla se registra como NO MEDIDO y lo reintenta la
siguiente acción. Al contador no se le devuelve nada del motor: veredictos, pausa y acta son del supervisor.

**Rendimiento.** Para reconstruir en cada acción, el modelo se indexó. El folio completo de 60 anaqueles,
2,500 productos y 12 contadores pasó de 42.5 s a 38–68 ms, con las mismas decisiones: las huellas de los
números finales, del acta y de la bitácora son idénticas antes y después.

**Pruebas:**

| Prueba | Qué prueba | Cómo se sabe que mide |
|---|---|---|
| `repeticion.spec.ts` (13) | Reconstruir desde los hechos da las mismas decisiones que el piso, en 7 escenarios (entre ellos uno del tamaño de La Piedad) | Quitar una captura o un cierre cambia el folio; una tarea que el modelo no pide, un recontador excluido o una captura fuera del croquis se declaran |
| `reconciliador.it.spec.ts` (11, base real) | Lo que el modelo pide se escribe; correrlo dos veces no cambia nada; tercer conteo; búsqueda; la escalada cancela con motivo; la pausa; el contador terminado | 5 mutaciones del reconciliador y de la reconstrucción: las 5 en rojo |
| `enganches.it.spec.ts` (9, servicios reales) | Abrir, la cola, la pausa, el término, «unirse» y el cierre | 5 mutaciones de los enganches: las 5 en rojo |

**Hallazgos de C1:**

| # | Hallazgo | Qué cambió |
|---|---|---|
| C1-1 | El nivel declarado vacío es un renglón del contador (se muestrea), pero la base exigía producto en la muestra, y su índice único no distinguía un NULL | `item_id` NULL = nivel vacío; el índice único usa COALESCE. Con su prueba negativa |
| C1-2 | El sorteo del barrido podía elegir dos veces el mismo anaquel; la base lo niega (una tarea viva por anaquel) | El modelo no vuelve a sortear un anaquel con barrido |
| C1-3 | Quien se iba sin volver a pedir anaquel se quedaba sin muestra, y la condición 4 del acta no se podía medir | Al cerrar el último anaquel se termina a todos y se sortea su muestra |
| C1-4 | La cola siembra siempre el montón «sin rack». En un 13+13, a quien cerraba su anaquel le tocaba el montón en vez de terminar (sin muestra), y el acta habría dicho «todos los anaqueles cerrados» con el montón abierto. Lo encontró la prueba con los servicios reales | Un folio 13+13 no tiene montón: lo que esté fuera de los anaqueles (piso, andén) va al croquis como un nivel más (O11) |
| C1-5 | Quitar el motor de «Terminé» no puso ninguna prueba en rojo: en el escenario el contador terminaba justo después, y el motor de «terminó» lo cubría | Prueba nueva: cerrar sin terminar ya deja el recuento dirigido en la cola |
| C1-6 | La base guarda la hora del INICIO de cada transacción: dos acciones simultáneas pueden quedar en un orden distinto por milisegundos | Declarado. El reconciliador lo corrige en la siguiente acción. Por lo mismo, O4 necesita una transacción por acción |

**Declarado, no resuelto:**

- ~~**C2**: tomar, recontar, buscar, barrer y «ver el teórico», y el estado del folio para el supervisor.~~
  Hecho: ver la sección siguiente.
- ~~**Pantallas (C3)**: el teléfono ya muestra el motivo de «pausado» y «terminado» (muestra el motivo de toda
  respuesta sin anaquel), pero no es una pantalla hecha para eso. «Atiende ahora» lista al contador 13+13 que
  terminó como si esperara recuento: la pantalla del supervisor 13+13 lo tiene que mostrar como «terminó».~~
  Hecho en C3: en pausa el teléfono dice cuándo se reanuda y vuelve a pedir solo (C3-11); en un 13+13 el detalle
  del folio ya no pinta «Atiende ahora» y el panel muestra a cada contador como «contando» o «terminó».
- Un anaquel que el supervisor suelta después de que todos los contadores terminaron se queda sin quien lo
  cuente: va al catálogo de escenarios (O7) y al protocolo del día (O13).
- Una captura de un contador ya terminado no entra a su muestra, y el motor todavía no lo declara: va a las
  reglas de operación (O8).
- El arnés del simulador (O4) trata «pausado» como si la persona hubiera terminado: se corrige con O4.
- **Sin probar:** RLS (superusuario) y dos reconciliaciones simultáneas del mismo folio (las serializa el
  candado; no hay prueba con dos conexiones).

### O6 · La API del recuento (C2) — hecha en local

**Cada acción de recuento pasa primero por el modelo.** `trece-mas-trece/recuento13.service.ts` reconstruye el
folio desde la base con la misma función que usa el motor, le pide al modelo que tome, recuente, busque o barra,
y escribe sólo si el modelo lo acepta. Si lo rechaza, contesta con el código del modelo y no toca la base. Las
reglas siguen viviendo en un solo lugar.

Las rutas (`recuento13.controller.ts`, bajo `commercial/inventory/counts/:id/trece/`):

| Ruta | Quién | Qué hace |
|---|---|---|
| `POST recuento/siguiente` | Recontador de fuera; supervisor del folio | Toma la tarea más vieja que el modelo le deja tomar a esa persona. Si ya trae una, devuelve ésa. Si no hay ninguna, dice por qué («no eres recontador», «tú lo contaste», «viste su teórico») |
| `POST recuento/:tarea/hacer` | Quien la tomó | Recibe `cantidad`, `encontrado` o `vistos` (barrido, nivel por nivel). Corre el motor en la misma respuesta: un dirigido que no coincide ya deja su tercer conteo. Entrega la siguiente tarea, ya tomada |
| `POST recuento/:tarea/soltar` | Quien la tomó; un supervisor del folio | La devuelve a la fila |
| `GET estado` | Supervisor (`SUPERVISAR`) | Veredictos, pausa, acta, tareas por tipo, quién trae qué y desde cuándo, quién terminó, si el motor está al día, y lo que no se pudo reconstruir |
| `POST teorico` | Supervisor | El teórico de UN producto. Deja huella antes de responder. Si la persona traía una tarea de ese producto, la tarea vuelve a la fila |

⛔ **Ninguna respuesta de recuento trae el teórico, el primer conteo, cantidades de otros ni de quién es la
muestra**, y ninguna dice si el recuento «coincidió». El estado del supervisor tampoco lleva cantidades: un
supervisor puede hacer un tercer conteo, y no debe haber visto el primero.

**Pruebas:**

| Prueba | Qué prueba | Cómo se sabe que mide |
|---|---|---|
| `recuento13.it.spec.ts` (12, servicios reales, base real) | Un piso con su verdad conocida: un contador anota X de más y nadie ve V. El contador no recibe recuentos. El recontador recibe primero el dirigido. Una cantidad inválida o una tarea ajena no escriben nada. El tercer conteo nace en la misma respuesta y sólo lo toma un supervisor. Ver el teórico quita el recuento (regla 6). Soltar. El barrido con su hallazgo y sus rechazos. El recorrido completo llega a X = 10 y V = 6, y **el acta cumple las cinco condiciones**. El estado no lleva cantidades. Los dos guards se prueban contra la base | 12 mutaciones, las 12 en rojo: los dos guards, saltarse el modelo al tomar y al recontar, apagar el motor, quitar la huella o la liberación del teórico, una tarea que filtra el teórico, el barrido sin hallazgos o aceptando un producto fuera del folio, y soltar sin ser el dueño |
| `contar-o-asignado.guard.spec.ts` (+3), `no-contador-del-folio.guard.spec.ts` (+1) | La forma de las consultas de los guards | Las mutaciones de arriba |
| `modelo.spec.ts` (+1) | Un barrido que ve el mismo producto en dos niveles | Rojo con el modelo anterior y rojo con el testigo anterior de la regla 7 |

**Hallazgos de C2:**

| # | Hallazgo | Qué cambió |
|---|---|---|
| C2-1 | **El guard de ceguera no cubría el 13+13.** Sólo cerraba los folios de doble vuelta, y el 13+13 es de una. Sus contadores podían abrir pantallas de supervisor con el teórico, y el recontador de fuera no estaba cubierto en ningún folio | El guard cierra al contador y al recontador en un 13+13. Lee el método con `to_jsonb`, así que no falla si la migración aún no está aplicada. Probado contra la base |
| C2-2 | El recontador de fuera no podía entrar a ninguna ruta: el guard de asignación sólo aceptaba contadores | Cada ruta declara qué papeles del equipo la abren (`@PapelesDelFolio`). Sin la marca, nada cambia. No se tocó el constructor del guard (#414) |
| C2-3 | **El barrido perdía el segundo nivel.** Si veía el mismo producto no anotado en dos niveles del anaquel, sólo contaba el primero. El testigo «independiente» de la regla 7 copiaba el mismo salto, así que no podía verlo | Cuentan los dos niveles, en el modelo y en el testigo. El error de completitud sigue siendo uno por producto |
| C2-4 | Ver el teórico con una tarea tomada de ese producto la dejaba atorada: el modelo ya no acepta el recuento de esa persona | `teorico` la devuelve a la fila en la misma transacción |
| C2-5 | Un supervisor puede hacer el tercer conteo, así que ver el primer conteo le rompe la regla 6 igual que ver el teórico | El estado del supervisor no lleva cantidades. Los renglones cuyas capturas no cuadran se listan sin números |

**Declarado, no resuelto:**

- ⛔ **Las pantallas de supervisor que ya existen muestran el teórico de un folio 13+13 sin dejar huella** en
  `inventory_count_book_views`, y la regla 6 depende de esa huella. Un supervisor que vio el teórico ahí y
  luego hace el tercer conteo no queda detectado. Va a C3/O5: o esas pantallas dejan huella en un 13+13, o se
  les cierran a quien puede hacer tercer conteo. **C3 las cerró** para el supervisor del folio en las rutas que
  llevan el folio (C3-3); las que no lo llevan siguen abiertas (ver «Declarado» de C3).
- **El barrido no da de alta un producto que no está en el folio.** Lo rechaza con `PRODUCTO_FUERA_DEL_FOLIO`.
  Dar de alta un renglón hoy sólo lo hace `submitCount`; repetirlo aquí sería un segundo camino (ADR-056). Es
  deuda con nombre, y va al catálogo de escenarios (O7) y al protocolo del día (O13).
- Un supervisor del folio que no tenga `SUPERVISAR` puede hacer el tercer conteo, pero no ve el estado ni el
  teórico. Va a O12: el permiso se reparte con la lista de la gente.
- Soltar una tarea borra quién la tenía, y la bitácora del modelo pierde ese «tomó y soltó». No cambia ninguna
  decisión.
- El recuento hace tres reconstrucciones por acción (validar, motor, siguiente). En la prueba son milisegundos.
  Con el folio de La Piedad se mide en O4. **Medido (O4, K5):** con 2,500 productos, hacer un recuento tarda dos
  décimas de segundo en promedio y menos de media en el peor caso, en la base local.
- **Sin probar:** RLS (superusuario), dos recontadores pidiendo a la vez (los serializa el candado; no hay
  prueba con dos conexiones) y las rutas por HTTP (se prueban los servicios y los guards por separado).

### O6 · Las pantallas (C3) — diseño, escrito antes de construir

Antes de diseñar se recorrió el camino completo de una persona, de abrir el folio a firmar el acta, y aparecieron
tres huecos que **ninguna pantalla puede tapar** (paso 12 de la skill `diseno`). Por eso se dicen primero y entran
a C3:

| # | Hueco | Por qué una pantalla sola no lo resuelve |
|---|---|---|
| C3-1 | **No había forma de asignar a un recontador de fuera.** `POST :id/assignments` sólo aceptaba contador y supervisor; las pruebas de C1 y C2 los insertaban directo en la base | Sin la asignación, el recontador no entra a ninguna ruta del recuento |
| C3-2 | **No había forma de abrir un 13+13 desde la pantalla.** `method` existe en la API desde C1, pero el diálogo «Abrir folio» no lo manda, y para un total fuerza la doble vuelta | El folio del ensayo tendría que abrirse a mano contra la API |
| C3-3 | **El supervisor del folio veía el teórico sin dejar huella.** Las pantallas que ya existen (detalle del folio, productos, indicadores) lo muestran sin pasar por `book_views`, y el supervisor del folio es quien hace el tercer conteo (regla 6) | Esconderlo en la pantalla no lo cierra: la API lo seguiría sirviendo. Se cierra en el guard |

**Tres superficies.** Ninguna tiene uso medido: no hay un folio 13+13 en prod ni recontadores asignados (O12),
así que el paso 2 y el paso 3 de la skill quedan **NO MEDIDOS** y se miden en el ensayo (O14).

#### 1 · «Recontar» en el teléfono (`/almacen/inventory/recuento`)

| Paso | Decisión |
|---|---|
| Propósito | Cerrar **un** recuento ciego. La frase: *«¿cuánto hay de lo que me tocó recontar?»* |
| Quién | Recontador de fuera (asignado `recounter`) y supervisor del folio (tercer conteo). En el piso, con el teléfono |
| Nivel 0 | La tarea que trae: **qué** (producto en grande, su clave), **dónde** (anaquel y nivel, o los anaqueles donde se anotó), **qué se pide** en palabras y con su unidad, y **un** botón: «Listo». Sin tarea: por qué, y «Buscar otra vez» |
| Qué no ve | El teórico, el primer conteo, de quién es la muestra, si coincidió, cuántas tareas hay para otros. Del motor, sólo un aviso si no corrió (`NO_MEDIDO`) |
| Desglose | No hay cifras que abrir: es una pantalla de captura. El único número es el que la persona escribe |
| Accesibilidad | Teclado numérico (`inputmode="numeric"`), Enter envía, el botón abajo al alcance del pulgar con `safe-area`, objetivos de 44 px, el lector de códigos teclea en el campo del barrido. Nada depende sólo del color |
| Ligas | Llega desde «Mi trabajo». Lo que entrega lo decide el motor en la misma respuesta (un dirigido que no coincide ya deja su tercer conteo), y la respuesta trae la siguiente tarea: **cero clics entre una y otra** |
| ¿Le toca? | Sólo el recuento. El conteo de anaqueles sigue en `/almacen/inventory/count`; el estado, en la pantalla del supervisor |
| No resuelve | Es **en línea**: sin red no se envía (lo escrito se queda en el campo y se dice). El conteo tiene cola sin red y el recuento no; en el ensayo se mide si hace falta, y si falla el plan B es la lista (§6). El barrido no da de alta un producto fuera del folio (C2) |

```
┌─────────────────────────────┐
│ ← Recontar · INV-0042       │
│ RECUENTO                    │
│ Chocolate Turín 20 g        │
│ 7501234                     │
│ Cuéntalo todo. Se anotó en: │
│ BR01 · BR02                 │
│ ┌─────────────────────────┐ │
│ │ Piezas            [ 12 ]│ │
│ └─────────────────────────┘ │
│ Soltar                      │
│ ┌─────────────────────────┐ │
│ │         Listo           │ │  ← pegado abajo
│ └─────────────────────────┘ │
└─────────────────────────────┘
```

El barrido cambia el cuerpo: la tira de niveles del anaquel, un campo para el código (el lector teclea ahí) o el
nombre, la cantidad, y la lista de lo anotado por nivel con «Quitar». El botón dice «Terminé el barrido».

#### 2 · El supervisor del 13+13 (`/almacen/inventory/sessions/:id/trece`)

| Paso | Decisión |
|---|---|
| Propósito | Saber **qué le falta al acta** y destrabarlo. La frase: *«¿qué detiene el acta ahora?»* |
| Quién | Supervisor del folio (1 por cada 8) y el capitán. Puede ser en el piso, con el teléfono |
| Nivel 0 | El veredicto del acta: «cumple» o **la primera condición que falta**, en palabras; cada condición no medida dice NO MEDIDA. Arriba de todo, la pausa del alto temprano si la hay. Debajo, **lo que espera**: tareas pendientes y tomadas por tipo, y las tomadas hace más de 15 minutos con quién y «Soltar». Un botón primario sólo si hay tercer conteo pendiente: «Hacer un tercer conteo» (lleva a «Recontar») |
| Qué no ve | Cantidades, teórico, diferencias, primer conteo (C2-5). El teórico de **un** producto se pide aparte y el aviso dice antes qué cuesta: quien lo ve ya no puede recontarlo |
| Desglose | Condición del acta → su detalle (lo trae `estado`). Tareas por tipo → pendiente / tomada / hecha en la fila. Tomadas → persona, desde cuándo, Soltar. Contadores → contando o terminó, con la hora. Muestras → veredicto por persona y ronda. Motor → al día o lo que no cuadra, plegado |
| Accesibilidad | Personas por nombre, nunca por id. La edad del dato a la vista y «Actualizar». Estados con texto, no sólo color |
| Ligas | Llega desde la lista de folios y desde el detalle del folio, que en un 13+13 manda aquí. Lleva a «Recontar» (tercer conteo) |
| ¿Le toca? | El estado del 13+13. Los anaqueles (quién tiene cuál y desde cuándo) vienen del tablero que ya existe, sin cantidades. Equipo, cancelar y acta de corte siguen en el detalle del folio para quien **no** es supervisor del folio |
| No resuelve | ~~Firmar el acta del 13+13 todavía no tiene ruta~~: la tiene desde el 2026-12-08 (§10 · F); lo que no tiene es el ajuste a Kepler (O15). Un supervisor que vio el teórico en **otra** pantalla antes de que lo asignaran no queda marcado |

#### 3 · Abrir un 13+13 y armar su equipo (diálogos de la lista de folios)

- **Abrir folio** (total): el método se elige, «13+13» o «Dos vueltas». El 13+13 no lleva doble vuelta y la
  pantalla no la fuerza.
- **Asignar quién cuenta**: en un 13+13 aparece una tercera lista, «Recontadores de fuera», con la misma gente
  que se puede asignar a contar.

**Criterios de aceptación** (se revisan con la pantalla viva): a 390 px no hay scroll horizontal; los objetivos
miden 44 px en táctil; el campo de cantidad abre el teclado numérico; un doble toque en «Listo» no envía dos
veces; ninguna respuesta ni plantilla de «Recontar» o del supervisor trae el teórico (lo prueban las pruebas, no
el ojo); el supervisor del folio recibe 403 en las rutas del folio que revelan el teórico.

### O6 · Las pantallas (C3) — hechas en local

**Lo construido.** Las tres superficies del diseño de arriba, más las dos puertas por las que se llega a ellas:

| Pieza | Dónde | Qué hace |
|---|---|---|
| «Recontar» (teléfono) | `/almacen/inventory/recuento` · `comercial-inventory-recuento.component.ts` + `recuento-13.logic.ts` | Entrega la tarea que toca, pide el número en su unidad y, al enviar, pinta la siguiente que ya viene en la respuesta. Con un solo folio entra directo; con varios pregunta en cuál. No tiene guard de permiso: los folios salen de las asignaciones de quien entra |
| Panel del supervisor | `/almacen/inventory/sessions/:id/trece` · `comercial-inventory-trece.component.ts` + `trece-panel.logic.ts` | Arriba, la primera condición que detiene el acta. Debajo, lo que espera por tipo, las tareas tomadas hace más de 15 minutos con «Soltar», las cinco condiciones, las personas y los anaqueles. Se relee sola cada minuto. El teórico de un producto se pide aparte, con el aviso antes |
| Abrir y armar equipo | Lista de folios (`comercial-inventory-sessions.component.ts`) | «Abrir folio» deja elegir el método. «Asignar» muestra «Recontadores de fuera» sólo en un 13+13 y avisa si alguien queda en dos listas. Cada 13+13 en curso se abre en su panel desde la fila, el folio, el botón y el teclado |
| Entrada | «Mi trabajo» | Un aviso para quien recuenta («Recontar») o para quien sólo supervisa («Ver», a su panel). Sale de las asignaciones, no de los permisos |
| Detalle del folio | `comercial-inventory-session-detail.component.ts` | En un 13+13 que se está contando ya no pinta el panel de dos vueltas: da la liga al panel 13+13. Al supervisor del folio, a quien el servidor le niega el avance, lo lleva a su panel |
| Teléfono del contador | `comercial-inventory-count.component.ts` + `conteo-pausa.ts` | Durante la pausa del alto temprano dice a qué hora se reanuda el reparto, vuelve a pedir anaquel solo al terminar y ofrece «Pedir anaquel» (hallazgo C3-11) |
| Ayuda | Diccionario, entrada `inventario-13-13` | Define cada tipo de tarea, las cinco condiciones, «NO MEDIDA», la pausa y qué cuesta ver el teórico. Sigue a §1–§3 de este documento |

**Lo que C3 cerró en el servidor** (los tres huecos del diseño, y dos piezas que las pantallas necesitaban):

| # | Qué cambió |
|---|---|
| C3-1 | `POST :id/assignments` acepta `recounter`, sólo en un 13+13. Guardar el equipo de un 13+13 ya no borra y reinserta, así que nadie pierde su «terminó». Nadie puede ser contador y recontador a la vez (409 `CONTADOR_Y_RECONTADOR`), y no se puede quitar a quien ya recontó |
| C3-2 | «Abrir folio» manda `method`. El cuerpo exacto que arma la pantalla está fijado con un literal en el frontend, y **ese mismo literal** abre un folio contra la base en `recuento13.it.spec.ts` (regla 13) |
| C3-3 | El guard de ceguera niega al supervisor del folio las rutas del folio que no estén marcadas (403 `SUPERVISOR_CIEGO_DEL_13_13`). Están marcadas las que necesita: equipo (leer y guardar), tablero de anaqueles, `trece/estado` y `trece/teorico` |
| — | `GET trece/mios`: los folios 13+13 en curso donde quien pregunta recuenta o supervisa, con su papel. Lo usan «Recontar» y «Mi trabajo» |
| — | La tarea y el teórico dicen su **unidad**, resuelta igual que en el conteo (hallazgo C3-6) |

**Pruebas:**

| Prueba | Qué prueba | Cómo se sabe que mide |
|---|---|---|
| `recuento13.it.spec.ts` (18, +6; servicios y controladores reales, base real) | Asignar recontadores y sus tres rechazos. Abrir un 13+13 con el cuerpo de la pantalla; el folio nace sin firmante. «Mis folios» por papel. El guard sobre los controladores reales: las rutas marcadas abren al supervisor del folio y a nadie más del equipo. El buscador del folio pasa sus dos guards para el recontador y el supervisor. El teórico dice su unidad | 14 mutaciones, las 14 en rojo, con un control en verde antes de mutar |
| `recuento13.arranque.spec.ts` (3, nuevo) | El grafo de Nest del recuento: el servicio ganó una dependencia y vitest no emite `design:paramtypes` (#414) | Lee los decoradores reales |
| `comercial-inventory-recuento.component.spec.ts` (12, pantalla montada con HTTP falso) | Qué, dónde y en qué unidad; teclado numérico; doble toque en «Listo» envía una vez; sin red lo escrito se queda; un decimal no se envía; `?folio=` propio entra y uno ajeno no; cargando, vacío y error se pintan distinto; un 403 es «no tienes folios»; la edad de lo leído está a la vista; ninguna petición toca el teórico | Mutaciones F07–F11 y F25–F27 |
| `comercial-inventory-trece.component.spec.ts` (10, pantalla montada) | El veredicto va antes que lo que espera; la tira dice sus cifras desde el primer pintado; montar y releer no piden el teórico; «Soltar» y el tercer conteo sólo para el supervisor del folio, y no en pausa; doble toque en «Soltar» envía una vez; el tablero caído es NO MEDIDO; la ayuda se alcanza con un botón | Mutaciones F01–F06 y F21 |
| `trece-panel.logic.spec.ts` (25) y `recuento-13.logic.spec.ts` (11) | La primera causa del acta; lo no medido nunca es «cumple»; el límite de 15 minutos; cada tipo que el panel nombra tiene su definición en la ayuda. Leer la cantidad: enteros, nada se redondea | Mutaciones F11 y F17–F20 |
| `comercial-inventory-sessions.trece.spec.ts` (9) | El cuerpo de «Abrir folio» (el literal de C3-2); a dónde abre cada folio; contador y recontador a la vez; el orden del guardado | Mutaciones F12–F16 |
| `mi-trabajo.component.spec.ts` (+5, pantalla montada) | El aviso se pide sin la clave de contar; quien recuenta va a «Recontar» y quien sólo supervisa a su panel; sin folios o con error no se pinta nada | Mutaciones F22–F24 |
| `comercial-inventory-session-detail.trece.spec.ts` (3) | La redirección al panel y la rama del 13+13 | ⚠️ Es un candado sobre el texto de la fuente, no una pantalla montada |
| `conteo-pausa.spec.ts` (16) | Cuándo vuelve a pedir anaquel el teléfono (ni antes de 20 segundos ni después de 5 minutos, aunque su reloj esté mal) y qué hora dice, en hora de México. Que la pausa esté conectada en la pantalla | La lógica, directa. La conexión es un candado sobre la fuente con 7 negativas: esa pantalla no se puede montar en una prueba |

Mutaciones del frontend: **27, las 27 en rojo**. Cada mutación corre contra un control del mismo conjunto de pruebas,
sin mutar, y se anota qué prueba la cazó. En total C3 suma 91 pruebas de frontend (86 en siete archivos nuevos y 5
en «Mi trabajo») y 9 de backend.

Compuertas: `check:pantalla` sin fallas nuevas en las cinco pantallas tocadas (el panel cumple las diez reglas;
«Recontar» declara una, ver C3-10); tipos de plantillas (`ngc`, `strictTemplates`) limpios en todo el workspace;
`check:tokens --todo` sin tokens sin respaldo en lo de C3 (el barrido marca uno, en un archivo ajeno de Caja
General); `tsc` de `libs/commercial` con los mismos 106 errores ajenos de la línea base (ninguno en
`trece-mas-trece/`); la compuerta del inventario contra Postgres en verde (980 pruebas: 960 verdes y las 20 rojas que ya estaban declaradas como deuda en O3; ninguna saltada).

**Hallazgos de C3:**

| # | Hallazgo | Qué cambió |
|---|---|---|
| C3-4 | **Toda tarea decía «Recuento en un nivel».** La plantilla le pasaba al rótulo la tarea entera en vez de su tipo. Las pruebas montadas no lo afirmaban; lo cazó la compuerta de tipos de plantillas | Corregido, con la aserción que faltaba (el texto y el nombre accesible) |
| C3-5 | **La pantalla mandaba al capitán como firmante del acta.** §3 dice que la firma Edgar (D-F13) | «Abrir folio» ya no manda firmante: el folio nace sin él. La pregunta se cerró el 2026-12-08: firma el capitán del folio o Dirección (D-FIRMA, §10 · F) |
| C3-6 | **La unidad del renglón viene vacía en un folio total.** La tarea habría preguntado «¿cuántas?» sin decir de qué, y el teórico habría dicho «10» sin unidad en todo el folio real. La prueba del teórico no afirmaba la unidad | La tarea y el teórico resuelven la unidad con el mismo resolvedor que el conteo (la ficha de Kepler de la sucursal). Si no se puede leer, la pantalla lo dice |
| C3-7 | «Mis folios» estaba detrás del guard de asignación, que a quien no tiene folio le contesta 403 y lo anota como un bloqueo. «Mi trabajo» lo pregunta por cada persona que entra a la Suite, y casi nadie tiene un 13+13 | La ruta no lleva ese guard y contesta una lista vacía. La consulta sólo lee las asignaciones de quien pregunta, sin cantidades |
| C3-8 | **La tira de cifras del panel contaba desde cero.** En una pantalla que se relee cada minuto habría publicado «0 terceros conteos» de un folio con uno esperando. Ninguna prueba afirmaba esas cifras | Las cifras salen con su valor final, y la prueba las afirma |
| C3-9 | La prueba de los guards sobre controladores reales no cubría el buscador del folio, que vive en otro controlador y lo usan el barrido y el panel | Agregada, con dos mutaciones |
| C3-11 | **La pausa del alto temprano dejaba al contador sin salida.** La cola contesta «pausado» con la hora en que termina, pero el teléfono sólo pide anaquel al iniciar la jornada, y su botón «Reintentar» sólo sale si falló la red. Terminada la pausa, había que salir y volver a entrar. El tipo de la pantalla ni conocía ese estado | El teléfono guarda la pausa, dice a qué hora se reanuda, vuelve a pedir solo y ofrece «Pedir anaquel». Es el sobrante de C1 («no es una pantalla hecha para eso») |
| C3-10 | **«Recontar» nunca había pasado por `check:pantalla`**: tenía tres fallas nuevas que habrían frenado el push. Pintaba «cargando», «vacío» y «error» a mano, y no decía la edad de lo que mostraba (una tarea tomada la puede soltar el supervisor) | Usa la pieza compartida de estados y dice cuándo se leyó. La tira de cifras no aplica: es una pantalla de captura de una sola tarea, ciega por diseño. Queda como deuda declarada en `check-pantalla.deuda.json`, igual que «Contar» |

**Lo que falló en los instrumentos**, porque decide cuánto se les puede creer:

- **Una prueba pasaba acompañada y fallaba sola.** La de la ayuda esperaba un segundo a una carga diferida. Las
  mutaciones tenían un solo control con todas las pruebas juntas, y por eso las seis del panel salieron «rojas»
  con dos fallas cada una: una era constante. Ahora el control va por conjunto de pruebas y se anota el nombre de
  la que cae.
- **Una mutación salió verde:** tratar como cumplida una condición sin medir. Faltaba el caso «no medida, pero
  marcada como cumplida». Agregado; ya sale roja.
- **`check:tokens` medía cero archivos.** Se acota a lo que git ve con cambios, y los archivos nuevos sin versionar
  no cuentan. Se corrió con `--todo`, y con una negativa.
- **Un campo «se vaciaba» sólo en la prueba.** El formulario escribe su valor inicial un instante después de pintar,
  y la prueba tecleaba antes. No era un defecto de la pantalla.

**Criterios de aceptación:**

| Criterio | Estado |
|---|---|
| El campo de cantidad abre el teclado numérico | Probado (atributo `inputmode`) |
| Un doble toque en «Listo» no envía dos veces | Probado |
| Ninguna respuesta ni plantilla trae el teórico | Probado (API en C2, pantallas en C3) |
| El supervisor del folio recibe 403 en las rutas que revelan el teórico | Probado contra la base |
| A 390 px no hay scroll horizontal; los objetivos miden 44 px | ⛔ **Sin validación visual.** Nadie ha visto estas pantallas en un navegador ni en un teléfono: el servidor no se levanta en local. Se mide en el ensayo (O14) |

**Declarado, no resuelto:**

- ✅ ~~**La firma del acta 13+13 no tiene ruta ni firmante fijado.**~~ Resuelto el 2026-12-08: firma el capitán del
  folio o Dirección (D-FIRMA, §10 · F).
- **«Recontar» es sólo en línea.** Sin red no envía; lo escrito se queda y se dice. Si el wifi del piso falla, el
  plan B es la lista (§6).
- **La unidad es la nativa, sin conversión.** Quien recuenta contesta en la unidad que se le pide; no hay escalera
  de caja y pieza como en el conteo.
- Soltar una tarea y pedir otra puede devolver la misma: es la más vieja que esa persona puede tomar.
- Salir de «Recontar» con un barrido a medias pierde lo anotado sin avisar.
- Las pantallas de existencia que no llevan el folio en la URL no pasan por el guard del folio. Un supervisor del
  folio puede ver ahí la existencia de un producto sin dejar huella. Sigue abierto de C2, y va a O5.
- Un supervisor que vio el teórico en otra pantalla antes de que lo asignaran al folio no queda marcado.
- El panel pide el permiso de supervisar. Quien supervise el folio sin ese permiso puede hacer el tercer conteo,
  pero no ve el panel. Va a O12, con la lista de la gente.
- La pausa en el teléfono del contador no se ha visto correr: la decisión está probada y la conexión tiene candado,
  pero esa pantalla no se monta en una prueba. Se ejerce en el ensayo (O14).
- **Sin probar:** las rutas por HTTP de punta a punta (se prueban servicios, controladores y guards por separado),
  y dos personas guardando el equipo a la vez.

### O4 · El simulador de piso — diseño, escrito antes de construir

**La pregunta que contesta:** ¿el 13+13, de punta a punta y con los servicios reales, llega al resultado que
debe? Sin gente y sin teléfonos.

**Lo que ya había, y por qué no alcanzaba.** `simulador-de-piso.arnes-it.ts` nació con O2 como germen: daba
de alta un almacén y ponía a contar a N personas con los servicios del conteo. Ninguna prueba lo usaba.
No abría el folio como 13+13, no tenía recontadores, no hacía un solo recuento, trataba la pausa como si la
persona hubiera terminado, y corría todo en una sola transacción.

**Decisiones de diseño:**

| # | Decisión | Por qué |
|---|---|---|
| S1 | Cada acción del piso es **una transacción confirmada**, abierta por el `TenantKnexService` real | C1-6: la base guarda la hora en que EMPIEZA la transacción. Dentro de una sola, todas las horas empatan y el motor reconstruye el folio en otro orden. Además, «el motor corre después de que la acción se confirmó» sólo existe si hay confirmaciones |
| S2 | Cada corrida vive en una **base desechable**: una copia de la base de prueba (`CREATE DATABASE … TEMPLATE`) que se borra al terminar | Se confirma de verdad sin dejar nada en la base de prueba, y sin un limpiador tabla por tabla que algún día se quede corto. Medido: la copia tarda unos 5 segundos |
| S3 | En la base desechable **ningún identificador sale al azar**: los que da de alta el simulador salen de la semilla, y los que genera el sistema, de una secuencia | El sorteo de la muestra usa el identificador de la persona y el del renglón. Con identificadores al azar, la misma semilla sortearía otra muestra en cada corrida y un escenario que falla no se podría repetir |
| S4 | La gente actúa **por turnos fijos**: en cada turno cada persona hace UNA cosa (pedir, contar un nivel, cerrar, tomar una tarea o hacerla) | El mismo orden de acciones en cada corrida. No hay dos acciones a la vez (declarado abajo) |
| S5 | Quien recuenta contesta **con lo que la tarea le dice** —código de anaquel, código de nivel, SKU— contra la verdad física del almacén | Es lo que tiene la persona en el teléfono. Si la tarea no dice dónde, no se puede hacer, y eso se registra como tropiezo |
| S6 | La pausa del alto temprano dura unos turnos del simulador. Pasado el plazo, **el simulador adelanta el reloj** (mueve `paused_until`) | No se pueden esperar 15 minutos reales por escenario. Es lo único que el simulador escribe sin pasar por un servicio, además del alta del almacén |
| S7 | El veredicto se lee **de la base**: el folio se reconstruye con la función del motor y se revisan las 8 reglas, que el motor esté al día, lo que no se pudo modelar y las capturas contra `count_1` | El simulador no se cree a sí mismo. Lo que él «sabe que hizo» sólo se usa para la regla 1 (lo enviado = lo aceptado + lo rechazado con motivo) |
| S8 | El resultado esperado de cada escenario se calcula **a mano o por un camino propio**, desde la verdad física, y nunca con el modelo | Un esperado que sale del modelo sólo prueba que el modelo se parece a sí mismo |

**Escenarios de resultado conocido** (la aceptación de O4):

| # | Escenario | Resultado conocido |
|---|---|---|
| K1 | **Piso perfecto.** Kepler tiene lo que hay y nadie se equivoca | Cada número final es la verdad. Cero recuentos dirigidos, terceros conteos y búsquedas. Toda la muestra acierta. El barrido no encuentra nada nuevo |
| K2 | **Respuesta conocida, a mano.** Un almacén chico donde cada producto es un caso de §2: bien contado; contado de más; Kepler mal y el conteo bien; los tres testigos distintos; un producto que Kepler tiene y no está; uno que está y el contador se brincó | Cada producto termina en su verdad, por el camino que dice §2: recuento dirigido, tercer conteo del supervisor o búsqueda. Lo que no está termina en cero **con su búsqueda hecha** |
| K3 | **El que se equivoca siempre.** Dos contadores con más de 26 renglones; uno anota mal todo y el otro todo bien | El primero sale escalado al segundo error y se recuenta todo lo suyo; el segundo aprueba con 13 de 13. Los números finales son la verdad |
| K4 | **Alto temprano.** Cinco contadores, cuatro se equivocan siempre | La pausa se escribe. Se mide **en qué momento** del conteo llega: cuántos anaqueles estaban cerrados y cuánta gente seguía contando |
| K5 | **La Piedad.** 60 anaqueles, 2,500 productos, 12 contadores, con errores, diferencias de Kepler y productos que no están | No tiene resultado cerrado: se mide cuánto tarda cada acción con un folio de ese tamaño, y que las 8 reglas sigan intactas |

**La misma semilla, dos veces:** K2 se corre en dos bases desechables distintas y la huella (todo lo que pasó
y todo lo que quedó, con nombres en vez de identificadores) tiene que ser idéntica. Con otra semilla tiene
que ser distinta.

**Controles del instrumento (regla 12).** Un simulador que no puede salir en rojo no mide nada:

- un recontador que miente deja un número final que no es la verdad, y la comparación lo señala;
- sobre un folio sano se rompe la base a propósito —se borra una búsqueda hecha, se le atribuye un recuento
  a quien contó, se deja huella de que el recontador vio el teórico, se cambia una captura, se reabre un
  anaquel— y cada rotura tiene que cambiar el veredicto, por su causa;
- mutaciones de los servicios: las reglas clave rotas a propósito, corridas contra el simulador, para saber
  qué ve y qué no.

**Lo que el simulador NO ejerce** (declarado desde el diseño): los guards de las rutas y RLS (llama a los
servicios con la sesión de cada persona, como superusuario); dos acciones a la vez; el teléfono sin red y
sus reintentos; la firma del acta (todavía no tiene ruta: D-F13); el ajuste en Kepler. La prueba roja
declarada de la mini-simulación del método anterior («el ajuste sale vacío») no la saca este simulador: es
de la exportación del método de dos vueltas.

### O4 · El simulador de piso — hecho en local

**Qué es.** Una prueba que arma un almacén, da de alta a la gente, abre un folio 13+13 y corre la jornada
completa con los servicios reales: pedir anaquel, contar nivel por nivel, cerrar, tomar un recuento, hacerlo, el
tercer conteo del supervisor, hasta el acta. Cada acción es una transacción confirmada, en una base que se
copia al empezar y se borra al terminar. Al final no le cree a lo que él mismo hizo: vuelve a leer la base.

| Archivo (en `trece-mas-trece/`) | Qué hace |
|---|---|
| `base-desechable.arnes-it.ts` | Copia la base de prueba, fija los identificadores para que no salgan al azar y la borra al terminar. Sólo acepta un servidor local, compara el identificador del servidor contra el de producción y sólo crea o borra bases con el prefijo `sim13_` |
| `piso.ts` | Genera el almacén desde una semilla: anaqueles, niveles, productos, niveles vacíos, productos en dos lugares, diferencias de Kepler y productos que Kepler tiene y no están. Define cómo se equivoca la gente |
| `simulador-de-piso.arnes-it.ts` | Corre la jornada por turnos y lee el resultado de la base: números finales, tareas, veredictos, acta, las 8 reglas, si el motor quedó al día y los tiempos por acción |
| `simulador-de-piso.it.spec.ts` | Los escenarios, con su resultado esperado calculado por un camino propio, y los controles del instrumento |

**La aceptación de O4, medida** (base local, una corrida completa: 42 pruebas en 59 segundos, de los que 5 a 6
son la copia de la base):

| # | Escenario | Tamaño | Resultado | Tiempo |
|---|---|---|---|---|
| K2 | Respuesta conocida, a mano | 2 anaqueles, 7 productos, 1 contador, 1 recontador | Cada producto termina en su verdad por el camino que dice §2: lo contado de más, con recuento dirigido; los tres testigos distintos, con tercer conteo del supervisor; lo que no está, en cero **con su búsqueda hecha**; lo que el contador se brincó, aparece. El acta cumple las cinco condiciones | 1 s |
| K1 | Piso perfecto | 12 anaqueles, 220 productos, 6 contadores, 3 recontadores | Cada número final es la verdad. Cero recuentos dirigidos, terceros conteos y búsquedas. 78 de 78 en la muestra. Dos barridos que no encuentran nada nuevo. El acta cumple, con la exactitud que da la cuenta a mano | 8 s |
| K3 | El que se equivoca siempre | 4 anaqueles, 70 productos, 2 contadores, 2 recontadores | El que anota todo mal sale escalado al segundo error, se cancela lo que faltaba de su muestra y se recuenta todo lo suyo. El otro aprueba con 13 de 13. Los números finales son la verdad. El acta **no** cumple, y sólo por la exactitud (M2) | 4 s |
| K4 | Alto temprano | 9 anaqueles, 150 productos, 5 contadores, 3 recontadores | Cuatro escalados, la pausa se escribe, los números finales son la verdad. La pausa llega tarde: ver O4-4 | 15 s |
| K5 | Tamaño La Piedad | 60 anaqueles de 5 niveles, 2,500 productos, 12 contadores, 4 recontadores, 2 supervisores. La gente se equivoca en 3 de cada 100 renglones y se brinca 1 de cada 100. Kepler difiere en 1 de cada 10 productos y tiene 75 que no están en el piso | Las 8 reglas intactas. El acta cumple, con límite inferior de 95.7 %. 2,562 de 2,575 productos terminan en su verdad (99.5 %): ver O4-5 | 5 min |

Con todo el inventario junto y en serie, como lo corre el CI, la compuerta pasa: 1,024 pruebas, 1,004 verdes, las
20 rojas declaradas y ninguna saltada (antes de O4 eran 980).

K5 no corre con las demás: tarda cinco minutos. Se pide con `SIM13_K5=1`. Se corrió tres veces y dio lo mismo las
tres: 286 turnos, 4,733 llamadas a los servicios, la misma acta y los mismos 13 desvíos.

**La misma semilla da lo mismo dos veces.** K3 se corre en dos bases distintas y la huella —todo lo que pasó y
todo lo que quedó, con nombres en vez de identificadores— es idéntica, igual que el identificador del folio. Con
otra semilla, la muestra cae en otros renglones. ⚠️ El diseño decía K2; se usa K3 porque K2 no sortea muestra
(su contador anota 7 renglones y se recuenta completo), y el sorteo es justo lo que una semilla puede cambiar.

**Controles del instrumento (regla 12).** Sobre el folio sano de K2 se rompe la base a propósito, dentro de una
transacción que se revierte, y se vuelve a leer. Cada rotura cambia el veredicto por su causa:

| Rotura | Lo que dice la lectura |
|---|---|
| Se borra la búsqueda hecha de lo que no apareció (regla 2) | El motor ya no está al día: falta esa búsqueda |
| El recuento queda a nombre de quien contó (regla 5) | La base lo rechaza sola (`ck_inv_recounts_13_ciego`). Quitando de la tarea quién contó, lo ve la lectura |
| Queda huella de que el recontador vio el teórico (regla 6) | `RECONTADOR_VIO_EL_TEORICO` |
| Una captura cambia después de aceptada (regla 1) | Lo aceptado ya no es lo enviado, y las capturas no cuadran con el conteo |
| Se borra el «vacío» de un nivel de un anaquel cerrado (regla 3) | Nivel cerrado sin captura ni «vacío» |
| Una captura queda a nombre de quien nunca tuvo el anaquel (regla 4) | Lo señala por persona y nivel |
| Se reabre un anaquel cerrado | Tareas que el modelo ya no pide |
| Un recontador miente | El sistema no tiene cómo saberlo: el piso queda sano. La comparación contra la verdad física señala el producto |

**Mutaciones de los servicios** (cada una rompe una regla del producto; se corre el simulador y, aparte, las
pruebas del motor y de la API):

| Qué se rompió | El simulador | Modelo, motor y API (78 pruebas) |
|---|---|---|
| La muestra sortea 12 renglones en vez de 13 | Rojo (5) | Rojo |
| Se escala al tercer error, no al segundo | Rojo (4) | Rojo |
| El recuento completo aplica hasta 60 renglones, no hasta 26 | Rojo (9) | Rojo |
| Un anaquel se recuenta completo con 1 error, no con 2 | **Rojo (1)** | **Verde** |
| El barrido pasa por 1 de cada 5 anaqueles, no de cada 10 | **Rojo (1)** | **Verde** |
| El alto temprano pide 5 escalados de 5 | Rojo (2) | Rojo |
| Lo no encontrado pasa a cero sin búsqueda (regla 2) | Rojo (6) | Rojo |
| Lo contado de más se acepta | Rojo (7) | Rojo |
| El recuento que coincide con Kepler deja el número del primer conteo | Rojo (9) | Rojo |
| No hay tercer conteo: vale el recuento | Rojo (1) | Rojo |
| Ningún renglón de la muestra cuenta como error | Rojo (7) | Rojo |
| La tolerancia sube a 50 % | Rojo (18) | Rojo |
| La tarea sale sin la clave del catálogo (O4-1) | Rojo (31) | Rojo |
| La tarea cancelada contesta «no es tuya» (O4-2) | Rojo (3) | Rojo |
| La tarea nace sin la lista de quién no puede recontarla (regla 5) | Rojo (1) | Rojo |
| La fila de recuento se reparte al revés | **Verde** | Rojo (9) |
| Las tareas de una tanda nacen en el mismo instante (O4-3) | **Verde** | Rojo (1) |
| La cola no respeta la pausa | **Verde** | Verde. Rojo en `enganches.it.spec.ts` (3) |

De 18, el simulador ve 15. Dos de ellas —el anaquel que se recuenta con un error y el barrido de más— **sólo** las
ve él: las otras 78 pruebas se quedan verdes. Las tres que no ve, y por qué:

- **La fila al revés.** Ningún resultado conocido depende del orden en que se reparten las tareas: la jornada llega
  al mismo final. La ven las pruebas de la API.
- **La misma hora para toda la tanda.** En la base desechable los identificadores salen de una secuencia, así que
  el desempate por identificador también da siempre el mismo orden. El defecto sólo existe con identificadores al
  azar, que es como corre producción. La ve una prueba nueva del motor contra la base de prueba.
- **La pausa.** En una jornada entera nadie llega a la cola mientras está en pausa: es el hallazgo O4-4, visto
  desde el otro lado. La ve la prueba de los enganches, que pone la pausa a mano.

**En la pantalla «Recontar»**, 10 mutaciones del cambio de la tarea retirada (no reconocer cada código, no pedir
la siguiente, no avisar, dejar la tarea vieja a la vista, no borrar el aviso): las 10 en rojo. Una no la veía
ninguna prueba —el aviso no se borraba al volver a buscar— y se le escribió la suya.

**Hallazgos de O4.** Los tres primeros eran defectos del producto y están arreglados. Los dos siguientes son
del método: están medidos y esperan decisión.

| # | Hallazgo | Qué cambió |
|---|---|---|
| O4-1 | **En un folio total, la tarea de recuento llegaba sin la clave del producto.** El renglón del folio total no guarda la clave: vive en el catálogo. Quien recuenta recibía el nombre y no el código | La tarea y el teórico toman la clave del catálogo, como ya hacía el conteo. Probado contra la base |
| O4-2 | **Una tarea que el motor cancela mientras alguien la trae dejaba a esa persona atorada.** Pasa en cada escalamiento: al segundo error se cancela lo que faltaba de la muestra, y alguien ya traía una. Ni «Listo» ni «Soltar» la aceptaban, y el mensaje decía «no es tuya». En K4 pasó 8 veces | El servicio contesta `TAREA_CANCELADA`. La pantalla retira la tarea, lo dice en una línea y pide la siguiente sin otro toque. Hace lo mismo si la tarea ya no es de la persona porque el supervisor la soltó |
| O4-3 | **El orden de la fila de recuento dependía del azar.** Las tareas de una misma tanda nacían con la misma hora y el desempate era el identificador. Dos corridas de la misma jornada repartían distinto | Cada tarea de una tanda nace un microsegundo después de la anterior, en el orden en que el motor la pidió, y la fila se ordena en la base |
| O4-4 | ⚠️ **El alto temprano llega cuando ya no hay nada que pausar.** En K4, la pausa se escribe con los 9 anaqueles cerrados, cero libres y nadie contando: nadie tuvo que esperar. Es estructural: la muestra de una persona se sortea cuando la cola ya no tiene anaquel que darle, y su veredicto llega después. Cuando cuatro de los primeros cinco escalan, el conteo ya terminó | **Nada. Decisión de Edgar** (abajo) |
| O4-5 | ⚠️ **Un producto que está en dos lugares, y en uno se lo brincan, se da de baja en parte.** El conteo queda corto contra Kepler y sale un recuento dirigido, que vuelve al lugar donde sí se anotó, confirma esa parte y el método la toma por diferencia real. En K5: 13 de 2,575 productos no terminan en su verdad, **los 13 de menos**. 11 son esto. Los otros 2 se anotaron mal y el número malo coincidió con Kepler. (Con el arreglo de O7-10, medido al cerrar O5: 12, y 10 son esto.) Lo que se brincan en **todos** sus lugares sí se encuentra: va a búsqueda | **Nada. Decisión de Edgar** (abajo) |
| O4-6 | Las reglas 3 y 4 no se pueden revisar sobre el folio reconstruido: la reconstrucción aplica el conteo como hechos y no guarda quién tenía el anaquel | El simulador las mide en la base: niveles cerrados sin captura ni «vacío», y capturas de quien no tenía el nivel |

**M2, confirmado con los servicios reales.** Con 2 contadores el acta no puede afirmar 95 % aunque todo esté
bien (K3: 13 de 15 en la muestra). Con 6 contadores y piso perfecto sí (K1). Con 12 contadores que se
equivocan 3 de cada 100 veces, cumple con 95.7 % (K5).

**Lo que cuesta cada acción con un folio del tamaño de La Piedad** (K5 corrido solo; base local, no es
producción). Lo que importa es que no se dispara con el tamaño: el folio creció 11 veces y la acción más cara,
4 a 5 veces.

| Acción | Veces | Media | Máxima | Con 220 productos (K1) |
|---|---:|---:|---:|---:|
| Anotar un renglón | 2,980 | 15 ms | 28 ms | 16 ms |
| Pedir anaquel | 12 | 134 ms | 144 ms | 18 ms |
| Cerrar un anaquel (corre el motor) | 60 | 93 ms | 182 ms | 41 ms |
| Pedir una tarea de recuento | 557 | 64 ms | 132 ms | 12 ms |
| Hacer un recuento (corre el motor) | 1,120 | 162 a 226 ms según el tipo | 374 ms | 41 a 56 ms |

Esto contesta lo que C2 dejó pendiente: el recuento reconstruye el folio tres veces por acción, y con el folio
de La Piedad son dos décimas de segundo.

**El trabajo de recuento, en tareas** (K5; las tasas de error son supuestas, no medidas en piso): 2,980
renglones anotados generaron 1,120 tareas de recuento (15 son terceros conteos del supervisor). 442 de ellas, el
39 %, salen de los 2 contadores que
escalaron de 12. El conteo terminó en el turno 31 y el recuento en el 286, con 12 personas contando y 4
recontando. Un turno no es un minuto, pero la proporción dice dónde está la fila.

**Decisiones que esperan a Edgar:**

- **D-O4-1 · El alto temprano (paso 7).** Hoy no pausa nada, porque llega tarde. Opciones: (a) dejarlo como
  aviso al supervisor, sin esperar que detenga el conteo; (b) sortear la muestra de cada persona al cerrar sus
  primeros anaqueles, y no al final, para que el veredicto llegue con el conteo vivo; (c) quitarlo.
  Recomendación: (a) para el 8, y (b) como cambio de método después, con su prueba.
- **D-O4-2 · El lugar que se brincan.** Opciones: (a) aceptarlo el 8 y revisar la lista de «confirmados de
  menos» antes del ajuste en Kepler, que no es el 8; (b) cuando el recuento confirma un número **menor** que
  Kepler, mandar el producto a búsqueda por la diferencia, en vez de darlo por bueno; (c) subir el barrido. El
  costo de (b), medido en K5: 129 productos terminaron debajo de Kepler con su recuento hecho, así que serían 129 búsquedas más sobre 1,120 tareas de recuento, para recuperar 11 productos. Recomendación: (a) para el 8, con esa lista como paso obligado de
  O15, y (b) sólo si el ensayo muestra que la gente se brinca lugares más de lo supuesto. El error va siempre
  hacia dar de baja mercancía que está en el piso, así que no se deja sin dueño.

**Declarado, no resuelto:**

- **Lo que el simulador no ejerce:** los guards de las rutas y RLS (llama a los servicios con la sesión de cada
  persona, como superusuario); dos acciones a la vez (los turnos son fijos); el teléfono sin red y sus
  reintentos; la firma del acta (D-F13); el ajuste en Kepler; un barrido que encuentra un producto que no está
  en el folio.
- **K5 no tiene resultado cerrado calculado a mano.** Sus cifras (13 desvíos, 11 y 2) quedaron fijadas como
  medición de esa semilla: si el método cambia, esa prueba cambia y se vuelve a medir.
- **La gente del simulador se equivoca al azar y parejo.** En piso los errores se agrupan: una persona, una
  zona, un tipo de producto. Las tasas de K5 son supuestas. El ensayo (O14) da las reales.
- ⛔ **Sin validación visual** del cambio de la pantalla «Recontar» (la tarea retirada): está probado con el
  componente montado, nadie lo ha visto en un teléfono. `check:pantalla` tipa y no suma fallas contra la deuda
  sellada.
- La prueba roja declarada de la mini-simulación del método anterior («el ajuste sale vacío») no la saca O4: se
  re-apuntó a O15, que es quien rehace el escritor del ajuste.
- **Falta verlo en el CI.** El simulador corre con las demás pruebas del inventario (el job de O3), y ahí va a
  crear y borrar su copia de la base por primera vez. K5 no entra: se corre a pedido y, si no se pide, no se
  registra como prueba saltada.

### O7 · El catálogo de escenarios — diseño, escrito antes de construir

**La pregunta que contesta:** cuando el piso no se porta como en los cinco escenarios de O4, ¿qué hace el 13+13?
Para cada forma conocida de fallar, una de cuatro respuestas, medida: el sistema **frena**, el método **lo
corrige**, el sistema **avisa**, o **no lo cubre**. Esa tabla es la evidencia que pide O9.

**Lo que ya había, y por qué no alcanzaba.** O4 dejó el simulador y cinco escenarios. La gente del simulador
sólo sabía fallar de dos maneras: anotar mal una cantidad y brincarse un producto. Las fallas medidas en
Yurécuaro son otras: el anaquel equivocado, la unidad, la captura doble, el cero tecleado, lo que sube después
de cerrar, el que se va a media cuenta. Ninguna tenía escenario.

**Decisiones de diseño:**

| # | Decisión | Por qué |
|---|---|---|
| E1 | El catálogo es **código** (`catalogo.ts`): una lista de entradas, cada una con su ID, su semilla, lo que siembra y lo que se espera. Armar un escenario es una función pura, sin base | Un catálogo en un documento se desfasa del que corre. Así, listar el catálogo y correrlo leen lo mismo |
| E2 | El **ID es estable**: familia y número (`N-037`, `F-06`, `C-112`, `Y-1`). Un escenario que se retira deja su hueco | Un ID que cambia de significado no sirve para citar una evidencia en O9 |
| E3 | Muchos escenarios corren en **una misma base desechable**; cada uno con su almacén, su gente y sus identificadores propios | La copia de la base cuesta 5 segundos: una por escenario serían 30 minutos sólo de copias. El arnés de O4 ya separa los identificadores por escenario |
| E4 | Cada falla se siembra **en un lugar, en una persona o en una tarea**, y es función pura de la semilla | La cola decide qué anaquel le toca a quién: una falla atada al orden no se repetiría |
| E5 | Un rechazo **esperado** no es un tropiezo: queda registrado como intento, con su código, y la prueba exige ese código | Si «el sistema frena» se prueba con «algo falló», un rechazo por otra causa pasa por bueno |
| E6 | **Dos revisiones por escenario.** La general, igual para todos: el piso terminó o se sabe por qué no; las 8 reglas; el motor al día; ningún tropiezo fuera de los intentos esperados; y **cada producto que no termina en su verdad tiene una causa declarada**. La particular, sólo en las fallas simples: su respuesta esperada | La general es la que permite correr cientos sin escribir cientos de resultados a mano |
| E7 | La causa de cada desvío se calcula **por un camino propio**: la verdad física lugar por lugar, lo que se tecleó, Kepler y lo que contestó quien recontó. Nunca con el modelo. Una causa que no está en la lista pone el escenario en rojo | Es la regla S8 de O4. Un desvío sin causa es un defecto que todavía no tiene nombre |
| E8 | **Dos corridas.** «Siempre», con las demás pruebas del inventario: todas las fallas simples y una muestra fija de las otras familias. «Completo», a pedido (`SIM13_CATALOGO=1`), partible en trozos, con un renglón de resultado por escenario | Cientos de escenarios tardan minutos. La compuerta de cada cambio no puede tardar eso |
| E9 | **La repetición de Yurécuaro es sintética**: un piso del tamaño de Yurécuaro con sus fallas, a las tasas que se midieron, y con verdad conocida | De Yurécuaro se conocen las capturas, no lo que había en los anaqueles. Sin verdad no hay contra qué comparar el resultado |

**Las familias:**

| Familia | Qué es | Cuántos | Qué se le exige |
|---|---|---|---|
| **N** | Variantes del camino normal: tamaño del almacén, estado del piso (vacíos, productos en dos lugares, Kepler distinto de la verdad, productos que no están) y gente (perfecta, con errores parejos, uno malo, unos lentos). Nadie hace nada raro | más de 200 | La revisión general |
| **F** | Fallas simples: un piso chico y sano, con **una** falla sembrada | una por falla | La general y su respuesta esperada |
| **C** | Fallas combinadas al azar: de dos a cuatro fallas escogidas por la semilla | más de 100 | La revisión general |
| **Y** | La repetición de Yurécuaro: chica (para correr siempre) y de tamaño real (a pedido) | 2 | La general, y se mide: cuánto termina en su verdad, qué dice el acta y cuánto trabajo de recuento sale |

**Las fallas simples, y lo que la especificación dice que debe pasar.** La columna «se espera» es la hipótesis; el
resultado medido va en la sección de lo hecho.

| ID | Falla sembrada | De dónde sale | Se espera |
|---|---|---|---|
| F-01 | Anota mal una cantidad, fuera de la tolerancia | K2 | Lo corrige el recuento dirigido |
| F-02 | Anota mal por una pieza (cabe en la tolerancia) | D-F2 | No lo cubre, por decisión: queda lo anotado |
| F-03 | Se brinca un producto que Kepler sí tiene | Yurécuaro, causa 3 | Lo corrige la búsqueda |
| F-04 | Se brinca un producto que Kepler tiene en cero | — | No lo cubre: sólo el barrido, 1 de cada 10 anaqueles |
| F-05 | Producto en dos lugares, y se brinca uno | O4-5 | No lo cubre (D-O4-2) |
| F-06 | Cuenta el anaquel equivocado: teclea en el suyo lo que hay en otro | Yurécuaro F1 | Se mide |
| F-07 | Cuenta cajas donde iban piezas | Yurécuaro F4 | Lo corrige el recuento dirigido |
| F-08 | Captura dos veces el mismo producto | Yurécuaro F2, F3 | Lo corrige el recuento dirigido |
| F-09 | El teléfono reenvía la misma captura | V2 | Cuenta una sola vez |
| F-10 | Teclea cero en un producto que sí está | Yurécuaro F16 | Se mide |
| F-11 | Declara vacío un nivel que tiene producto | Causa 3 | Lo corrige la búsqueda |
| F-12 | Una captura sube después de cerrar el anaquel | Yurécuaro F7, G7 | Frena con motivo; el producto va a búsqueda |
| F-13 | Captura en un anaquel que tiene otra persona | Yurécuaro F5 | Frena con motivo |
| F-14 | Quiere cerrar con un nivel sin contar y sin declarar vacío | Causa 3 | Frena, y dice qué nivel falta |
| F-15 | Deja el anaquel a medias y se va; el supervisor lo suelta | Operación | Avisa mientras está tomado; otro lo termina |
| F-16 | Deja el anaquel a medias y nadie lo suelta | Operación | Avisa: el acta no cumple |
| F-20 | Quien recuenta se equivoca en un recuento dirigido | — | Lo corrige el tercer conteo |
| F-21 | Quien recuenta se equivoca en la muestra de un buen contador | — | Se mide |
| F-22 | Quien busca dice «no está» y sí está | G4 | No lo cubre: la búsqueda es un solo testigo |
| F-23 | El supervisor se equivoca en el tercer conteo | — | No lo cubre |
| F-24 | Toma una tarea y se va; el supervisor la suelta | Operación | Avisa mientras está tomada; otro la hace |
| F-25 | Toma una tarea y se va, y nadie la suelta | Operación | Avisa: el acta no cumple |
| F-26 | No hay recontadores de fuera | §8 | Avisa: el acta no cumple |
| F-27 | La misma persona como contador y recontador | Regla 5 | Frena al armar el equipo |
| F-28 | Otra persona quiere hacer una tarea que no tomó | O4-2 | Frena con motivo |
| F-29 | El teléfono manda dos veces el mismo recuento | V2 | Cuenta una sola vez |
| F-30 | El motor falla una vez y después hay más acciones | C1 | Se repone solo en la siguiente acción |
| F-31 | El motor falla en la última acción del conteo | C1 | Se mide: ¿quién lo vuelve a correr? |
| F-32 | Kepler en negativo, con el producto en el piso y sin él | Yurécuaro F9 | Con producto: se verifica el sobrante. Sin él: se resuelve solo |
| F-33 | Un producto que está en el piso y Kepler no conoce | Sobrantes | Se mide |

**Lo que el catálogo NO mide** (declarado desde el diseño; cada uno sigue con su plan B o su prueba en otra capa):

- Los permisos, las cuentas inactivas y RLS (Yurécuaro F6): el simulador llama a los servicios como superusuario.
- Dos acciones en el mismo instante. Los turnos son fijos.
- El teléfono: sin red, recargas, la base local, la cola que se atrasa (Yurécuaro F11 a F13). El catálogo siembra
  el **efecto** en el servidor (la captura que llega tarde, la que llega repetida), no la causa.
- El freno del anaquel equivocado (G9) y la unidad de lista cerrada: están fuera de alcance el 8 (§7). F-06 y F-07
  miden qué pasa sin ellos.
- La firma del acta, forzar una firma y una captura después del acta: la firma todavía no tiene ruta (D-F13).
- El ajuste en Kepler.
- **La repetición literal de Yurécuaro** (sus 4,779 capturas en su orden): no hay verdad física contra la que
  comparar, las capturas son del método de dos vueltas, y traerlas a un repositorio público es decisión de Edgar.

**Controles del instrumento (regla 12):**

- la revisión general se rompe a propósito: un desvío al que se le quita su causa pone el escenario en rojo, y un
  intento esperado que no llega, también;
- cada falla simple se compara contra el mismo piso **sin** la falla: si los dos dan lo mismo, la falla no se
  sembró;
- un escenario da la misma huella solo que corrido después de otros en la misma base;
- las mutaciones de los servicios de O4, y las nuevas de cada freno que el catálogo ejerce, corridas contra la
  parte «siempre» del catálogo.

### O7 · El catálogo de escenarios — hecho en local

**Qué es.** Una lista de 385 escenarios, cada uno con su ID y su semilla, que corre sobre el simulador de piso
de O4: los servicios reales, una base desechable, una transacción por acción. Contesta, falla por falla, qué hace
el 13+13 cuando el piso no se porta como en los cinco escenarios de O4. La tabla «falla → respuesta» de abajo es
la evidencia que pide O9, y no se escribe a mano: sale del archivo de resultados de la corrida.

| Archivo (en `trece-mas-trece/`) | Qué hace |
|---|---|
| `catalogo-de-escenarios.arnes-it.ts` | La lista: cuatro familias, el ID y la semilla de cada escenario, lo que siembra y cómo se arma. Armar es una función pura, sin base |
| `simulador-de-piso.arnes-it.ts` (ampliado) | La gente del simulador ahora sabe fallar de 15 maneras más: el anaquel equivocado, la captura doble, el reenvío, lo que sube tarde, cerrar con hueco, irse a media cuenta, meterse en el anaquel de otro, y sus equivalentes del recuento. Un rechazo esperado queda como **intento**, con su código, y no como tropiezo |
| `revision-del-catalogo.arnes-it.ts` | La revisión general, igual para todos: el piso quedó sano, cada falla sembrada llegó al piso, y **cada producto que no termina en su verdad tiene una causa** calculada por un camino propio (la verdad física, lo que se tecleó, Kepler y quién contestó mal), nunca con el modelo |
| `respuestas-de-las-fallas.arnes-it.ts` | La revisión particular de cada falla simple: lo que se midió (`hoy`) y, donde eso no es lo que la especificación pide, lo pedido (`debe`) |
| `catalogo-de-escenarios.it.spec.ts` | Corre el catálogo contra la base y los cuatro controles del instrumento |
| `catalogo-de-escenarios.spec.ts` | Sin base: que la lista sea la que dice ser (12 pruebas) |

**Las familias y lo que corre cada vez:**

| Familia | Qué es | En el catálogo | Con las demás pruebas («siempre») |
|---|---|---:|---:|
| **F** | Fallas simples: un piso chico y sano con **una** falla sembrada, más sus dos controles sin falla | 35 | 35 |
| **N** | Variantes del camino normal: 5 tamaños × 4 estados del piso × 4 conductas de la gente × semillas, y 4 de 20 anaqueles | 228 | 20 |
| **C** | De dos a cuatro fallas escogidas por la semilla, sobre un piso con errores parejos | 120 | 10 |
| **Y** | La repetición de Yurécuaro, sintética: sus fallas a las tasas medidas y con verdad conocida | 2 | 1 (la chica) |

El catálogo completo se pide con `SIM13_CATALOGO=1` (se parte con `SIM13_PARTE=i/n`); la repetición de tamaño
real, con `SIM13_Y=1`; un escenario o una familia, con `SIM13_SOLO=F-06` o `SIM13_SOLO=C-`.

**La aceptación de O7, medida** (base local):

| Familia | Escenarios | Pasan | Productos | En su verdad | Fuera, por causa | Defectos declarados | Recuentos sin lugar | Acta cumple | Con alto temprano | Tiempo |
|---|---:|---:|---:|---:|---|---|---:|---:|---:|---:|
| F | 35 | 35 | 1231 | 1217 (98.9 %) | lugar sin anotar 8 · nadie lo anotó y Kepler no lo tiene 2 · testigo equivocado 2 · dentro de tolerancia 1 · el barrido lo vio y se perdió 1 | O7-1 2 · O7-2 1 · O7-10 1 | 0 en 0 | 9 | 0 | 83 s |
| N | 228 | 228 | 17404 | 17394 (99.9 %) | lugar sin anotar 8 · dentro de tolerancia 1 · anotado mal y coincidió con Kepler 1 | — | 0 en 0 | 147 | 0 | 1473 s |
| C | 120 | 120 | 7755 | 7711 (99.4 %) | lugar sin anotar 21 · testigo equivocado 8 · el barrido lo vio y se perdió 8 · capturado donde no está 6 · dentro de tolerancia 1 | O7-1 47 · O7-10 8 | 19 en 12 | 75 | 0 | 963 s |
| Y | 2 | 2 | 3087 | 3004 (97.3 %) | dentro de tolerancia 43 · el barrido lo vio y se perdió 35 · capturado donde no está 3 · lugar sin anotar 1 · anotado mal y coincidió con Kepler 1 | O7-10 35 · O7-1 25 | 87 en 2 | 2 | 1 | 2253 s |

**385 de 385 escenarios pasan.** «Pasa» quiere decir tres cosas: el piso quedó sano, cada falla sembrada llegó
al piso, y cada producto que no termina en su verdad tiene una causa que el escenario admite o un defecto
declarado. No quiere decir que todo termine en su verdad: eso es la columna «En su verdad». Al correr, la primera
parte termina en rojo por las cuatro pruebas «debe» que estaban declaradas en ese momento (F-12, F-12b, F-17 y
F-34); todo lo demás, en verde.

⛔ **Estas cifras son de antes del arreglo de O7-10**, que entró después, con O5. Por eso la tabla trae la causa
«el barrido lo vio y se perdió»: 1 producto en la familia F, 8 en 7 de las 120 combinadas y 35 en las dos
repeticiones de Yurécuaro. Con el arreglo se volvió a correr el catálogo completo, también la repetición de
tamaño real: esa causa quedó en cero. Las cifras de después están en «O5 · Los arreglos del conteo — hechos en
local».

**La repetición de Yurécuaro, por separado** (el renglón «Y» suma las dos):

| | Chica (Y-1) | De tamaño real (Y-2) |
|---|---:|---:|
| Piso | 8 anaqueles, 4 contadores, 2 recontadores | 56 anaqueles, 28 contadores, 6 recontadores |
| Productos revisados | 189 | 2,898 |
| En su verdad | 179 (94.7 %) | 2,825 (97.5 %) |
| Fuera: dentro de la tolerancia | 4 | 39 |
| Fuera: el barrido lo vio y se perdió (O7-10) | 3 | 32 |
| Fuera: capturado donde no está | 2 | 1 |
| Fuera: lugar sin anotar | 1 | 0 |
| Fuera: anotado mal y coincidió con Kepler | 0 | 1 |
| Capturas tardías aceptadas (O7-1) | 2 | 23 |
| Recuentos cuya tarea salió sin ningún lugar | 4 | 83 |
| Contadores escalados | 3 de 4 | 27 de 28 |
| Alto temprano | no | sí |
| Recuentos hechos: dirigidos · de escalamiento · búsquedas · terceros conteos | 73 · 109 · 53 · 18 | 1,079 · 2,171 · 678 · 173 |
| Acta | cumple (límite inferior 98.2 %) | cumple (límite inferior 99.7 %) |
| Tiempo | 23 s | 37 min |

⭐ **Lo que dice la repetición de tamaño real.** Con las fallas de Yurécuaro a sus tasas, casi todos los
contadores salen escalados (27 de 28) y el 13+13 termina recontando casi todo el piso: 2,171 recuentos de
escalamiento y 1,079 dirigidos sobre 2,898 productos. El número final queda bien y el acta cumple, pero el
trabajo es el de un segundo conteo completo, hecho por los recontadores. Es evidencia para O9, y para D-O4-1: el
alto temprano se disparó, y hoy no pausa nada.

**Qué hace el 13+13 con cada falla** (la evidencia para O9). Cuatro respuestas: **frena** (el servicio rechaza
con un código, o reconoce la repetición y no la cuenta dos veces), **corrige** (la acción entra y el método la
arregla), **avisa** (el piso no termina y el acta dice por qué) y **no cubre** (el número final queda mal, o
entra algo que una regla prohíbe, y nada lo señala). «Tareas hechas de más» es contra el mismo piso sin la
falla, y cuenta sólo las que alguien hizo. En negativo se hizo menos que en el piso sano: porque algo quedó sin
hacer (F-16, F-25, F-26), o porque a quien se fue con 6 renglones se le recuentan los 6 en vez de una muestra de
13 (F-15). Las fallas que usan una cantidad mal anotada como vehículo (F-20, F-23, F-28 a F-31) cargan también
ese recuento.

| ID | Falla sembrada | Respuesta | Por dónde | Tareas hechas de más | En su verdad | Acta |
|---|---|---|---|---:|---|---|
| F-00 | Control: el piso base de un contador, sin ninguna falla | — | — | — | 30 de 30 | no (85.6 %) |
| F-00b | Control: el piso base de dos contadores, sin ninguna falla | — | — | — | 66 de 66 | no (91.8 %) |
| F-01 | Anota mal una cantidad, fuera de la tolerancia | Corrige | recuento dirigido | +14 | 30 de 30 | cumple |
| F-02 | Anota mal por una pieza (cabe en la tolerancia) | **No cubre** | tolerancia (D-F2): una pieza de diferencia se da por buena y queda lo anotado | 0 | 29 de 30 | no (85.6 %) |
| F-03 | Se brinca un producto que Kepler sí tiene | Corrige | búsqueda (Kepler lo tiene y nadie lo anotó) | +1 | 30 de 30 | no (86.3 %) |
| F-04 | Se brinca un producto que Kepler tiene en cero (uno en cada anaquel) | **No cubre** | nadie lo anotó y Kepler lo tiene en cero: no hay con qué abrirle tarea. El barrido lo ve y hoy no lo da de alta (deuda de C2) | 0 | 28 de 30 | no (87.0 %) |
| F-05 | Producto en dos lugares, y se brinca uno (uno en cada anaquel) | **No cubre** | el recuento dirigido confirma el lugar anotado y el otro lugar se pierde (D-O4-2). Sólo el barrido lo ve | +2 | 29 de 30 | no (87.1 %) |
| F-06 | Cuenta el anaquel equivocado: teclea en el suyo lo que hay en otro | Corrige | búsqueda de lo que no se anotó, recuento dirigido de lo que se anotó donde no está, y escalamiento del contador. Es la falla más cara de la tabla | +48 | 30 de 30 | cumple |
| F-07 | Cuenta cajas donde iban piezas | Corrige | recuento dirigido (las cajas no cuadran con Kepler) | +1 | 30 de 30 | no (86.3 %) |
| F-08 | Captura dos veces el mismo producto | Corrige | el servidor acepta la segunda captura y la SUMA; el recuento dirigido lo arregla porque el doble no cuadra con Kepler | +14 | 30 de 30 | cumple |
| F-09 | El teléfono reenvía la misma captura | Frena | idempotencia del `scan_uuid`: contesta `duplicate` y cuenta una vez | 0 | 30 de 30 | no (84.8 %) |
| F-10 | Teclea cero en un producto que sí está | Corrige | búsqueda: un cero tecleado se trata como «nadie lo anotó» (sólo si Kepler lo tiene) | +1 | 30 de 30 | no (87.1 %) |
| F-11 | Declara vacío un nivel que tiene producto | Corrige | búsqueda de cada producto del nivel (Kepler los tiene) | +25 | 30 de 30 | cumple |
| F-12 | Una captura sube después de cerrar el anaquel | **No cubre** | el servidor ACEPTA la captura con el anaquel ya cerrado (regla 3). El número queda bien; la regla, rota | 0 | 30 de 30 | no (86.3 %) |
| F-12b | Una captura sube después de cerrar el ÚLTIMO anaquel, con todo el piso ya cerrado | **No cubre** | el servidor ACEPTA la captura con todo el piso ya cerrado (regla 3). La búsqueda que se había abierto se hace igual y el número queda bien, una sola vez | +1 | 30 de 30 | no (85.6 %) |
| F-13 | Captura en un anaquel que tiene otra persona | Frena | 409 `RACK_NO_ES_TUYO` | 0 | 66 de 66 | no (91.8 %) |
| F-14 | Quiere cerrar con un nivel sin contar y sin declarar vacío | Frena | 409 `NIVELES_SIN_DECLARAR`, y dice qué nivel falta | 0 | 30 de 30 | no (84.8 %) |
| F-15 | Deja el anaquel a medias y se va; el supervisor lo suelta | Corrige | el supervisor suelta el anaquel y otra persona lo termina; el nivel ya contado no se vuelve a contar (la tira de niveles) | -7 | 66 de 66 | no (83.8 %) |
| F-16 | Deja el anaquel a medias y nadie lo suelta | Avisa | acta, condición 1: «abiertos: A002». La cola reparte como ayuda los niveles que quedan, menos el que tenía quien se fue | -14 | 60 de 66 | no (81.3 %) |
| F-17 | Retoma un anaquel que otro dejó a medias y recuenta lo que ya estaba contado | Corrige | el servidor acepta y SUMA la recaptura del nivel ya contado (regla 4); el recuento dirigido lo arregla porque el doble no cuadra con Kepler | +9 | 66 de 66 | no (86.5 %) |
| F-20 | Quien recuenta se equivoca en un recuento dirigido | Corrige | tercer conteo, del supervisor (el contador y quien recontó no coinciden) | +2 | 30 de 30 | no (86.3 %) |
| F-21 | Quien recuenta se equivoca en la muestra de un buen contador | Corrige | recuento dirigido: el número queda bien. Pero el contador sale ESCALADO sin haberse equivocado: el error de la muestra no se le quita cuando el dirigido le da la razón | +23 | 30 de 30 | cumple |
| F-22 | Quien busca dice «no está» y sí está (uno en cada anaquel) | **No cubre** | la búsqueda es un solo testigo: «no está» se da por bueno. Sólo el barrido lo ve | +2 | 29 de 30 | no (87.1 %) |
| F-23 | El supervisor se equivoca en el tercer conteo | **No cubre** | el tercer conteo decide: lo que cuente el supervisor queda | +15 | 29 de 30 | cumple |
| F-24 | Toma una tarea y se va; el supervisor la suelta | Corrige | el supervisor suelta la tarea y otra persona la hace | 0 | 30 de 30 | no (86.3 %) |
| F-25 | Toma una tarea y se va, y nadie la suelta | Avisa | el acta no cumple: la tarea sigue tomada y su condición lo dice | -1 | 30 de 30 | no (85.6 %) |
| F-26 | No hay recontadores de fuera | Avisa | el acta no cumple: nadie tiene veredicto de muestra (condición 4), la exactitud no se puede medir (3) y el barrido está sin hacer (5) | -14 | 30 de 30 | no |
| F-27 | La misma persona como contador y recontador | Frena | 409 `CONTADOR_Y_RECONTADOR`, al armar el equipo | 0 | 30 de 30 | no (85.6 %) |
| F-28 | Otra persona quiere hacer una tarea que no tomó | Frena | 409 `TAREA_NO_ES_TUYA` | +14 | 30 de 30 | cumple |
| F-29 | El teléfono manda dos veces el mismo recuento | Frena | 409 `TAREA_NO_ES_TUYA` al reenvío: cuenta una vez, pero el teléfono recibe un error por un recuento que sí entró (no es idempotente) | +14 | 30 de 30 | cumple |
| F-30 | El motor falla una vez y después hay más acciones | Corrige | la siguiente acción vuelve a correr el motor; queda UN error registrado | +1 | 30 de 30 | no (86.3 %) |
| F-31 | El motor falla en la tanda que sale al cerrar el último anaquel | Corrige | la siguiente acción de recuento vuelve a correr el motor; queda UN error registrado | +14 | 30 de 30 | cumple |
| F-32 | Kepler en negativo: un producto que está en el piso y uno que no | Corrige | recuento dirigido del sobrante; el negativo que no está en el piso se queda en cero, sin tarea | +1 | 31 de 31 | no (86.3 %) |
| F-33 | Un producto que está en el piso y Kepler no conoce | Corrige | se da de alta el renglón y el sobrante se verifica con recuento dirigido | +1 | 30 de 30 | no (87.1 %) |
| F-34 | Producto en dos lugares, se brinca uno, y Kepler no coincide con lo que hay (uno en cada anaquel) | **No cubre** | el barrido ve el lugar que nadie anotó, pero el recuento dirigido que sale después sólo manda a donde se anotó en el primer conteo: lo que el barrido vio se vuelve a perder | +4 | 28 de 30 | no (87.1 %) |

De 33 fallas: **6 las frena** el servicio, **16 las corrige** el método, **3 las avisa** el acta y **8 no las
cubre**. De las 8 que no cubre, tres son decisiones ya tomadas del método (la tolerancia, el tercer conteo
decide, la búsqueda es un solo testigo), dos dependen del barrido (el lugar que se brincan y el producto que
Kepler tiene en cero) y tres son defectos del servidor (O7-1, dos veces, y O7-10).

⭐ **Después de esta medición, O7-10 se arregló en O5**: F-34 pasó a «corrige» y la cuenta queda en 17 que
corrige y 7 que no cubre. La tabla de arriba es la que se midió en O7, antes del arreglo.

**Hallazgos:**

| # | Qué se encontró | Evidencia | Qué sigue |
|---|---|---|---|
| **O7-10** | ⛔ **Lo que el barrido ve en un lugar que nadie anotó se vuelve a perder.** Cuando un barrido ve un producto donde nadie lo anotó, el motor reabre el producto. Si la suma nueva cuadra con Kepler, ahí termina y queda bien (F-05). Si no cuadra, sale un recuento dirigido, y la tarea le dice a la persona «Se anotó en…» leyendo sólo las capturas del primer conteo: el lugar que el barrido vio no aparece. Quien recuenta y quien hace el tercer conteo cuentan el lugar anotado, coinciden entre sí, y el producto termina de menos. Si nadie lo había anotado en ningún lado (lo encontró una búsqueda), la tarea sale sin ningún lugar y la pantalla dice «No se sabe dónde se anotó: búscalo en toda la sucursal», aunque el sistema sí sabe dónde lo vio el barrido. **Es el único hallazgo de esta lista que deja un número mal después de que alguien vio la mercancía** | F-34; además 8 productos en 7 de las 120 combinadas, 3 en la repetición chica de Yurécuaro y 32 en la de tamaño real. Recuentos cuya tarea salió sin ningún lugar: 19 en 12 combinadas, 4 y 83 en las repeticiones | ✅ **Arreglado en O5**: la tarea dice también dónde lo vio el barrido, y F-34 termina en su verdad. La causa queda como alarma: ningún escenario la admite. Las cifras de esta sección son de antes del arreglo |
| **O7-1** | **El servidor acepta una captura que llega con el anaquel ya cerrado.** La regla 3 dice que nada entra a un anaquel cerrado. El número queda bien (si la búsqueda ya estaba abierta se hace igual y no se duplica), pero entra un conteo que nadie puede revisar. Es el hallazgo F7 de Yurécuaro (36 capturas) | F-12, F-12b; además en 27 de las 120 combinadas (47 capturas tardías aceptadas), en la repetición chica de Yurécuaro (2) y en la de tamaño real (23) | Prueba «debe» en rojo, declarada. El arreglo está diseñado en O5 y **no construido**: espera la decisión D-O7-1 |
| **O7-2** | **Quien retoma un anaquel que el supervisor soltó puede volver a capturar el nivel que ya estaba contado, y el servidor lo suma.** La pantalla enseña la tira de niveles («contado»), pero nada lo impide. El conteo queda al doble; lo arregla el recuento dirigido, y sólo porque el doble no cuadra con Kepler. Costo medido: 16 tareas más que el mismo caso sin recontar (F-15): 6 recuentos dirigidos, 9 de recuento del anaquel y un barrido | F-17 | Prueba «debe» en rojo, declarada. El arreglo está diseñado en O5 y **no construido**: espera la decisión D-O7-1 |
| **O7-3** | **Un error de quien recuenta escala a un buen contador.** Si quien recuenta la muestra se equivoca, el error se le carga al contador. El recuento dirigido después le da la razón al contador y el número queda bien, pero el error no se le quita: con dos sale escalado y se le recuenta todo. Costo medido: 19 recuentos de escalamiento, 2 dirigidos y un barrido más, para un contador que no anotó nada mal | F-21 | Decisión D-O7-2 |
| **O7-4** | **La carrera del nivel vacío.** La cola le da a quien ayuda un nivel que el dueño ya revisó sin capturar nada (estaba vacío). El «Terminé» del dueño recibe 409 `NIVEL_DE_OTRO`. El servidor frena bien. Qué hace la pantalla del dueño con ese rechazo no se ha visto | 17 escenarios que no la sembraban: 10 variantes del camino normal (N-074, N-113, N-146, N-185, N-197, N-198, N-213, N-214, N-216, N-221) y 7 combinadas (C-001, C-016, C-018, C-029, C-034, C-073, C-080). En el simulador, el dueño vuelve a leer la tira y cierra en su siguiente turno; los 17 terminan sanos | ⛔ Sin validación en la pantalla. Al ensayo (O14): que el dueño pueda cerrar después del aviso |
| **O7-5** | **El reenvío de un recuento contesta con un error.** Cuenta una sola vez, pero el teléfono recibe 409 «Esa tarea no está tomada por ti» por un recuento que sí entró. La captura del conteo sí es idempotente (contesta `duplicate`); el recuento, no | F-29 | Menor. No entró en O5: queda declarado |
| **O7-6** | **El anaquel equivocado se corrige, y sale caro.** Quien teclea en su anaquel lo que hay en otro deja 16 búsquedas, 14 recuentos dirigidos, 26 de escalamiento y un barrido más en un piso de 2 anaqueles: 48 tareas hechas de más, contra 14 del piso sano. Todo termina en su verdad. El freno que lo evitaría (G9) está fuera de alcance el 8 (§7) | F-06 | Plan B del 8: el supervisor verifica el anaquel al entregar. Evidencia para O9 |
| **O7-7** | **El barrido es lo único que ve tres de las siete fallas que el método no cubre**, y cae en 1 de cada 10 anaqueles. En el mismo escenario, el lugar que cae en el anaquel barrido termina en su verdad y el otro no (F-05, F-22). Lo que el barrido ve y no es renglón del folio, hoy no se da de alta (F-04; deuda de C2). Y aun cuando lo ve, si la suma nueva no cuadra con Kepler se vuelve a perder (O7-10) | F-04, F-05, F-22, F-34 | Evidencia nueva para D-O4-2. La deuda del barrido sigue en C2 |
| **O7-8** | **El acta dice «0 tareas pendientes» con 14 tareas pendientes.** La condición 2 cuenta recuentos dirigidos, búsquedas y terceros conteos; la muestra y el barrido van en las condiciones 4 y 5. El acta no cumple, y lo dice, pero ese renglón se lee mal | F-26 | Texto de la pantalla del acta. A O10 |
| **O7-9** | **Un piso chico y sano no llega al 95 %.** Con un contador y 13 de 13 en su muestra, el límite inferior es 85.6 %; con dos, 91.8 %. El acta cumple en las fallas que provocan una segunda ronda (26 revisados), no en el piso sin fallas. Es M2, con su cifra. En el catálogo completo, 81 de las 228 variantes del camino normal no cumplen el acta, y las 81 por esa condición (límite inferior entre 86.9 % y 94.9 %): 31 de 64 con 2 contadores, 45 de 64 con 3, 3 de 16 con 5 y 2 de 16 con 6; ninguna con 1 contador y 10 productos (ahí se recuenta el piso entero) ni con 8. Un piso perfecto de 3 contadores donde nadie se equivoca queda en 94.9 %. Con los 12 contadores de La Piedad no pasa: K5 cumple | F-00, F-00b, la columna «Acta» de la tabla y la familia N | Ninguna acción para el 8. En el ensayo (O14), si el piso de prueba es chico, el acta no va a cumplir y eso no es una falla |

**Lo que se arregló en el instrumento** (no en el producto):

- El simulador, al retomar un anaquel que otro dejó a medias, recontaba el nivel ya contado. La pantalla no hace
  eso: enseña la tira de niveles y se continúa (§4.6). Ahora el simulador lee la tira, y recontar es una falla
  aparte (F-17).
- La causa de un desvío se buscaba en un orden que llamaba «sin renglón» a lo que nadie anotó y Kepler tiene en
  cero. «Sin renglón» queda sólo para lo que alguien anotó, o Kepler tiene, y aun así no es renglón del folio:
  ningún escenario lo admite.
- Con 2 anaqueles, el barrido cae en uno: la mitad del piso, no la décima parte. Tapaba la falla en F-05 y F-22
  según la semilla. Esas fallas (y F-04) se siembran ahora en los dos anaqueles, y la prueba exige las dos
  mitades: la que el barrido vio, corregida; la otra, no.
- ⛔ **El simulador contestaba cero a un recuento dirigido cuya tarea no traía ningún lugar.** No era una decisión:
  el ciclo que suma lo que hay en cada lugar de la tarea no daba ninguna vuelta. Un cero por defecto (regla 11).
  En la primera corrida de la repetición de Yurécuaro de tamaño real dejó en cero 76 productos que la búsqueda
  había encontrado y el barrido había vuelto a ver. Ahora la persona del simulador hace lo que la pantalla dice
  («búscalo en toda la sucursal»), y cada caso queda contado en el resultado.
- ⛔ **La causa «lugar sin anotar» perdonaba de más.** Admitía cualquier producto de menos con un lugar sin anotar,
  y en esa misma corrida tapó 108 productos: los 76 del cero del simulador y 32 que eran O7-10. Ahora son dos
  causas: nadie vio el lugar (límite del método, D-O4-2), o el barrido lo vio y se perdió (defecto, O7-10). La
  segunda se cuenta aparte y sólo se admite donde el escenario siembra que alguien se brinque un lugar.
- **Diferencias con el diseño:** el catálogo vive en `catalogo-de-escenarios.arnes-it.ts` (el diseño decía
  `catalogo.ts`); se agregaron F-12b, F-17 y F-34; los defectos del servidor ya encontrados se **cuentan** en la
  revisión general en vez de poner en rojo a cada escenario que siembra esa falla. Se perdona sólo la violación
  exacta que produce la falla sembrada (esa persona, ese nivel); la misma regla rota en otro lugar es un rojo.

**Controles del instrumento (regla 12):**

| Control | Resultado |
|---|---|
| La revisión particular de cada falla, aplicada al piso **sin** la falla | Da rojo en las 33, y también en las 4 «debe» |
| La revisión general, rota a propósito de seis maneras: un producto fuera de su verdad sin causa, una causa que el escenario no admite, una falla sembrada que no llega al piso, un defecto declarado atribuido a otra persona, un servicio que falla sin que el guion lo espere y alguien que se va sin que le suelten lo que traía | Cada una da su rojo, con su texto |
| Cada falla simple tiene su revisión, ninguna revisión está de más, y cada defecto declarado tiene su prueba «debe» | Cumple |
| Aislamiento: F-06 corrida sola, en otra base, contra F-06 corrida después de las demás | La misma huella |
| El catálogo sin base: IDs y marcas sin repetir, armar dos veces da lo mismo, cada falla siembra algo y en un lugar que existe, las partes reparten sin perder ni repetir, y la repetición de Yurécuaro siembra a sus tasas (±40 %) | 12 pruebas |

**Mutaciones** (cada una rompe una regla del producto y se corre la familia F; «rojo» = aparece un rojo que no
es de los cuatro declarados, y entre paréntesis cuántas pruebas lo dan):

*Las 18 de O4 (reglas del método y del motor)*

| Qué se rompió | La familia F del catálogo |
|---|---|
| La muestra sortea 12 renglones en vez de 13 | Rojo (2) |
| Se escala al tercer error, no al segundo | Rojo (1) |
| El recuento completo aplica hasta 60 renglones, no hasta 26 | Rojo (8) |
| Un anaquel se recuenta completo con 1 error, no con 2 | Rojo (1) |
| El barrido pasa por 1 de cada 5 anaqueles, no de cada 10 | **Verde** |
| El alto temprano pide 5 escalados de 5 | **Verde** |
| Lo no encontrado pasa a cero sin búsqueda (regla 2) | Rojo (6) |
| Lo contado de más se acepta | Rojo (11) |
| El recuento que coincide con Kepler deja el número del primer conteo | Rojo (10) |
| No hay tercer conteo: vale el recuento | Rojo (2) |
| Ningún renglón de la muestra cuenta como error | Rojo (9) |
| La tolerancia sube a 50 % | Rojo (11) |
| La tarea sale sin la clave del catálogo (O4-1) | Rojo (34) |
| La tarea cancelada contesta «no es tuya» (O4-2) | Rojo (2) |
| La fila de recuento se reparte al revés | Rojo (3) |
| Las tareas de una tanda nacen en el mismo instante (O4-3) | Rojo (2) |
| La tarea nace sin la lista de quién no puede recontarla (regla 5) | **Verde** |
| La cola no respeta la pausa | **Verde** |

*Los frenos que el catálogo ejerce*

| Qué se rompió | La familia F del catálogo |
|---|---|
| Se puede capturar en el anaquel de otra persona | Rojo (1) |
| Se puede cerrar un anaquel con un nivel sin contar ni declarar vacío | Rojo (1) |
| La misma persona entra como contador y recontador | Rojo (1) |
| Cualquiera hace la tarea que otro tomó (se quita sólo la guarda del servicio) | **Verde** |
| La captura reenviada no se reconoce como repetida | Rojo (1) |
| La tira de niveles nunca dice «contado» | Rojo (5) |
| El motor que falla al cerrar un anaquel no deja registro | Rojo (2) |
| Cualquiera hace la tarea que otro tomó (se quitan la guarda del servicio y la del modelo) | Rojo (1) |

*El catálogo mismo, contra su prueba sin base*

| Qué se rompió | La prueba sin base |
|---|---|
| La repetición de Yurécuaro se brinca el triple de lugares | Rojo (1) |
| La marca del escenario tiene un solo carácter | Rojo (1) |
| Las partes repiten la familia F | Rojo (1) |
| Una falla simple no siembra nada | Rojo (1) |

De 30, la familia F ve 25. Las cinco que no ve, y por qué:

- **El barrido de 1 de cada 5.** Los pisos de la familia F tienen 2 anaqueles: con una regla o con la otra el
  barrido cae en uno. La ve el simulador de O4.
- **El alto temprano de 5 de 5.** En la familia F hay uno o dos contadores: nunca hay cinco primeros. La ven el
  simulador de O4 y las pruebas del motor.
- **La tarea sin la lista de quién no puede recontarla.** En estos pisos quien recuenta nunca es quien contó, así
  que la lista no cambia a quién le toca. La ven el simulador de O4 y las pruebas del motor.
- **La pausa.** Ningún piso de la familia F llega a la pausa. La ve la prueba de los enganches, que la pone a mano.
- **Cualquiera hace la tarea de otro, quitando una sola guarda.** Hay dos guardas en fila que contestan lo mismo:
  la del servicio y la del modelo. Quitar la primera no cambia la respuesta, y por eso nada se pone rojo.
  Quitando las dos, la falla F-28 se pone roja. No es un hueco del catálogo: es defensa repetida.

Las cuatro primeras razones salen de leer los pisos de la familia F; la quinta se midió. Las mutaciones se
corrieron antes del arreglo de O7-10, y **otra vez con los arreglos de O5 puestos**: las mismas 25 vistas y las
mismas 5 sin ver (sección «O5 · Los arreglos del conteo — hechos en local»).

**Decisiones que esperan a Edgar:**

- **D-O7-1 · ¿Los dos arreglos del servidor que faltan entran antes del 8?** Son **O7-1** (rechazar la captura
  que llega con el anaquel cerrado) y **O7-2** (no sumar la recaptura de un nivel que ya contó otro). Cada uno
  tiene su prueba «debe» ya escrita y su arreglo diseñado en O5. Los dos están en `submitCount`, el camino por el
  que entra cada conteo del día 8. Recomendación: **después del 8**, con plan B operativo: antes de «Terminé», el
  contador ve que su teléfono no tenga capturas por subir (desde O5 el servidor además exige que el teléfono lo
  declare al cerrar); y quien retoma un anaquel soltado no vuelve a contar los niveles marcados «contado». Los dos
  casos terminan con el número bien por el recuento, y tocar el camino de la captura a dos días del inventario
  arriesga más de lo que arregla. Si el ensayo del 7 muestra capturas tardías en cantidad, se revisa.
  El tercero, **O7-10**, ya entró con O5: era un cambio de lectura (la consulta que arma la tarea), no del camino
  por el que entra un conteo.
- **D-O7-2 · ¿El error de muestra se le quita al contador cuando el recuento dirigido le da la razón?** Hoy no
  (O7-3). Opciones: (a) dejarlo: un error es un error, venga de quien venga; (b) quitarlo cuando el dirigido
  confirma lo que anotó el contador, y cargárselo a quien recontó. Recomendación: (b), después del 8, como cambio
  de método con su prueba. Para el 8: el supervisor sabe que un escalado puede venir de quien recuenta, y lo
  mira antes de mandar a recontar todo.
- **D-O4-2, con evidencia nueva.** F-05 muestra en un solo escenario las dos mitades: el lugar brincado que cae
  en el anaquel barrido termina en su verdad; el otro termina en lo anotado, con su recuento dirigido
  «confirmándolo». La recomendación de O4 no cambia.

**Declarado, no resuelto:**

- ⛔ **Dos defectos del servidor siguen ahí** (O7-1 y O7-2). Están declarados: cada uno tiene su prueba «debe»
  en rojo, en la deuda de la compuerta. Su arreglo está diseñado en O5 y espera la decisión D-O7-1. El tercero
  (O7-10) se arregló en O5.
- ⛔ **Todo lo medido es en la base local.** Falta verlo en el CI. Con las demás pruebas del inventario corre la
  parte «siempre» (66 escenarios); el catálogo completo y la repetición de tamaño real se piden a mano.
- ⛔ **Permisos y RLS: NO MEDIDO aquí.** El catálogo llama a los servicios directamente, sin pasar por los guards
  ni por las políticas de fila. Eso lo cubren las pruebas de API de C2 y C3.
- ⛔ **Acciones simultáneas: NO MEDIDO.** El simulador hace una acción a la vez, en turnos fijos. Dos teléfonos
  que mandan en el mismo instante (dos «Terminé», dos personas que toman la misma tarea) no se ejercen. Las
  carreras que el catálogo encontró (O7-4) son de orden, no de simultaneidad.
- ⛔ **El teléfono: NO MEDIDO.** Sin red, la base local del teléfono y sus reintentos, y qué hace la pantalla
  del dueño cuando el servidor contesta `NIVEL_DE_OTRO` al cerrar (O7-4). Sin validación visual.
- ⛔ **Lo que el supervisor ve a media jornada: NO MEDIDO.** El catálogo revisa el estado final y el acta, no lo
  que el panel enseña mientras algo sigue tomado.
- ⛔ **Quién vuelve a llamar al motor si falla en la última acción del día.** Si el motor falla al cerrar el
  último anaquel y nadie hace otra acción, nada lo vuelve a correr. El error queda en el registro del servidor
  y no tiene destinatario. No hay prueba de punta a punta.
- **La repetición literal de Yurécuaro no se hizo.** Y-1 y Y-2 son sintéticas: las fallas de Yurécuaro, a las
  tasas que se midieron allá, sobre un piso inventado del que se conoce la verdad. Volver a pasar las capturas
  reales de Yurécuaro no deja una verdad contra la cual revisar.
- La firma del acta (D-F13) y el ajuste en Kepler quedan fuera del catálogo.
- **La repetición de tamaño real corrió una vez con el instrumento corregido**, y antes del arreglo de O7-10. La
  primera corrida no cuenta: el simulador contestaba cero a los recuentos sin lugar (está en «Lo que se arregló
  en el instrumento»). Con el arreglo de O7-10 se volvió a correr al cerrar O5: está en su sección «hecho».
- **El catálogo completo se volvió a correr con los arreglos de O5** (2026-12-06): los 384 escenarios de F, N, C
  y Y-1, y aparte Y-2. Está en la sección «hecho» de O5.

### O5 · Los arreglos del conteo — diseño, escrito antes de construir

O5 pide que el conteo **no pierda ni invente**. Antes de diseñar se leyó cada pieza de la lista de §9 en el
código de hoy (servidor, teléfono y pantallas), contra el anexo «Todo en lo que fallamos» y contra lo que el
catálogo de O7 midió. Ninguna cifra de esta sección es nueva: son lecturas del código y hallazgos ya publicados.

**Lo que se encontró** (estado del código el 2026-12-06, antes de tocar nada):

| # | Lo que pide O5 | Hallazgo | Cómo está hoy |
|---|---|---|---|
| 1 | Una vuelta desde la pantalla | — | La pantalla de un 13+13 ya no enseña el avance de vuelta. **El servidor sí lo acepta**: `advance-pass`, «calcular diferencias» y la firma del acta de cobertura del método anterior no miran el método del folio |
| 2 | Nada pasa a cero solo | G4, S2 | Por esas mismas tres puertas, un folio 13+13 puede llegar a `cerrarNoContadosTrasActa`, que pone en cero todo lo que nadie contó, con la causa «no encontrado tras recuento» y sin búsqueda. La regla 2 quedaría rota sin que el motor del 13+13 se entere |
| 3 | Cerrar sesión no borra capturas | T1 | La cuenta que decide si se borra la base del teléfono suma sólo las visitas de vendedores. Con capturas de inventario sin subir, la base se borra |
| 4 | «Anotar» no se queda girando | T2 | Guardar la captura en el teléfono no tiene `try/finally`: si la base local falla, el botón gira para siempre y no hay aviso |
| 5 | El envío tiene tiempo límite | T3 | El envío de una captura no tiene tiempo límite. Uno colgado detiene todos los demás |
| 6 | El anaquel no cierra con pendientes | T4, G7 | «Terminé» pide subir lo pendiente, pero esa petición regresa de inmediato si ya hay un envío en curso, y después cierra **aunque no haya subido nada**. El servidor no puede saberlo |
| 7 | Un nivel es vacío sólo si alguien lo confirma | I2, I3 | Un nivel cuya etiqueta se escaneó **o se tocó**, y que no tiene captura, se declara vacío **sin preguntar**. «Todos están vacíos» es el botón principal de la ventana y cierra el anaquel en un toque |
| 8 | El cierre por niveles, sin hueco | G1, D-F11 | El servidor exige los niveles sólo si la pantalla manda la lista o si el anaquel ya tiene una captura con nivel. Un anaquel sin capturas, cerrado desde una pantalla que no manda la lista, cierra con todos sus niveles sin visitar. Además existe «Está vacío» para el anaquel entero, que no deja un vacío por nivel: el motor del 13+13 no lo puede leer |
| 9 | «Sí está» y «Corregir» ocultos | I17, S8 | «Sí está» ya no se pinta en un 13+13 (vive en el panel del método anterior), pero su ruta del servidor sigue abierta. «Corregir» sigue en el teléfono: reemplaza **todo lo que esa persona anotó de ese producto en el anaquel**, sin mirar el nivel. Corregir el nivel 4 borra lo anotado en el nivel 2 |
| 10 | Lo que el barrido vio se queda | O7-10 | La tarea de recuento dirigido dice «Se anotó en…» leyendo sólo el primer conteo. El lugar donde el barrido vio el producto no aparece, y el producto termina de menos |

**Las decisiones de diseño, con su porqué:**

| # | Decisión | Por qué |
|---|---|---|
| D1 | **Un folio 13+13 no sale por las puertas del método anterior.** `advance-pass`, «calcular diferencias», la firma del acta de cobertura, el registro de recuentos «Sí está / No está», «fuera de recorrido» y la muestra por zona contestan 409 `FOLIO_13_13` y no escriben nada. Además `cerrarNoContadosTrasActa` se niega a tocar un 13+13 | Una sola razón cubre «una vuelta» y «nada pasa a cero solo»: el 13+13 tiene su propio camino (reparto, búsqueda, acta de cinco condiciones) y las puertas viejas lo saltan. Se cierran en el servidor porque ocultar un botón no detiene a una pantalla vieja ni a una llamada directa. La guarda de adentro existe aparte porque es el único lugar donde algo pasa a cero sin persona |
| D2 | **El cierre del anaquel se niega por estructura, en el servidor, para un 13+13.** (a) Los niveles se exigen siempre que el anaquel los tenga. (b) «Está vacío» para el anaquel entero se guarda como un vacío **por nivel**, con el nombre de quien lo confirmó; con capturas vivas se sigue rechazando. (c) El cierre tiene que traer `por_subir`, y tiene que ser 0: sin el dato, 409 `CIERRE_SIN_POR_SUBIR`; con pendientes, 409 `CAPTURAS_POR_SUBIR` | (a) y (b): la regla 3 se revisa sobre la base, y un nivel sin captura ni vacío con nombre la rompe aunque la pantalla se haya portado bien. (c): el servidor no puede ver la cola del teléfono; lo que sí puede es **negarse a cerrar si el teléfono no declara que está vacía**. Una pantalla vieja guardada en el teléfono no manda el dato y no puede cerrar: tiene que actualizarse. Es la misma regla que el modelo ya tiene (`cerrarAnaquel` exige 0 por subir) |
| D3 | **En un 13+13 la captura sólo suma.** El servidor rechaza `capture_kind` distinto de `add` con 409 `SOLO_SUMA_EN_13_13`, y el teléfono no enseña «Corregir»: se deshace la captura y se anota otra vez | «Corregir» reemplaza por anaquel y persona, no por nivel (S8). En un método que cuenta por nivel, eso borra un nivel entero sin decirlo. Es la única pieza de O5 que toca el camino por el que entra una captura, y sólo toca el modo que borra: una captura normal (`add`) entra igual que hoy |
| D4 | **Todo nivel sin captura se pregunta.** Escanear o tocar la etiqueta ya no declara nada. «Todos están vacíos» deja de ser el botón principal: marca todos como «Vacío» a la vista y el cierre se confirma con un segundo botón que **nombra los niveles** | I2 e I3. La regla del 2-dic («escaneado y sin captura = vacío solo») ahorraba un toque por nivel y dejaba pasar el caso que más cuesta: escanear la etiqueta, distraerse y cerrar. El anexo del 4-dic y §2 paso 1 piden que el vacío lo confirme una persona. Aplica a todos los folios: la pantalla «Contar» es una sola |
| D5 | **El teléfono no cierra el anaquel con capturas por subir.** «Terminé» espera a que termine el envío en curso, vuelve a intentar, y si queda algo dice «Faltan N por subir» y no cierra. «Por subir» = lo que el servidor todavía no contestó. Lo rechazado con motivo no cuenta (ya tiene respuesta) y se sigue viendo en su aviso | G7 y la regla 1. Con D2(c), el servidor verifica lo que el teléfono declara. El cierre que «se completa solo» cuando vuelve la red (G7, segunda mitad) **no entra**: es una cola de cierres pendientes, y un cierre que nadie ve ocurrir es otro lugar donde perderse. La persona vuelve a tocar «Terminé» |
| D6 | **El envío de una captura tiene 60 segundos**, igual que el envío de visitas. Si se agota, la tanda se corta y lo que falta se reintenta en la siguiente | Reenviar una captura que el servidor sí aplicó no duplica (se reconoce por su `scan_uuid`), así que cortar es seguro. Se corta la tanda entera porque, si la red no contesta, las demás van a esperar lo mismo una por una |
| D7 | **Cerrar sesión, o que la sesión venza, no borra el teléfono si hay capturas de inventario sin subir.** La cuenta de pendientes suma las capturas que el servidor no ha contestado y las rechazadas que la persona todavía no atiende | T1. Es el mismo freno que ya protege las visitas de los vendedores; faltaba contar lo del inventario |
| D8 | **O7-10 entra:** la tarea de recuento dirigido y de tercer conteo lista los lugares del primer conteo **y los lugares donde un barrido vio el producto**, cada uno con su origen. La pantalla lo dice en dos partes: «Se anotó en: …» y «Un barrido lo vio en: …» | Es el único hallazgo de O7 que deja un número mal después de que alguien vio la mercancía. El cambio es de lectura: la consulta que arma la tarea |
| D9 | **O7-1 (captura que llega con el anaquel cerrado) y O7-2 (recaptura de un nivel que ya contó otro) quedan diseñados y NO se construyen** hasta que Edgar conteste D-O7-1 | Los dos viven en el camino por el que entra cada conteo. Con D2(c) y D5 la captura tardía honesta deja de existir (el anaquel no cierra con pendientes), así que O7-1 queda para la anomalía. Y hay un costo que se razonó leyendo el motor y **no se ha medido**: rechazar una captura tardía honesta puede dejar el número peor que aceptarla (el producto quedaría como «lugar sin anotar»). El diseño de O7-1 es rechazar con 409 `ANAQUEL_CERRADO`; el de O7-2, rechazar el mismo producto en el mismo nivel anotado por otra persona (409 `YA_ANOTADO_EN_ESTE_NIVEL`), sin decir cuánto. Sus pruebas «debe» siguen en rojo, declaradas |

**La pantalla «Contar»: las cinco preguntas** (se contestan antes de tocar la plantilla):

1. *¿Qué debe ver la persona, y en qué orden?* Lo mismo que hoy: su anaquel, el nivel donde está y lo que lleva anotado. Lo único que cambia de lugar es el momento de cerrar: si hay capturas por subir, eso es lo primero que ve, con su número.
2. *¿Qué no debe ver?* «Corregir» en un 13+13, y «Todos están vacíos» como botón principal. No se agrega ninguna pieza fija a la pantalla: los avisos nuevos salen sólo cuando aplican.
3. *¿Qué accesibilidad necesita?* Los dos avisos nuevos («Faltan N por subir», «No se guardó») son `role="alert"`, con texto, no sólo color. El botón de confirmar vacíos nombra los niveles en su texto. Todo se alcanza con el lector y con teclado, como el resto de la pantalla.
4. *¿Está ligada a otro proceso?* Sí: cerrar el anaquel dispara el reparto del 13+13. Por eso el cierre espera a que el teléfono esté al día.
5. *¿Le toca a esta pantalla?* Sí. Lo que no le toca (avance de vuelta, calcular diferencias) ya vive en otra y en un 13+13 no se enseña.

⚠️ **Sin validación visual:** los cambios de «Contar» se prueban con pruebas montadas y de lógica. Verlos en un teléfono real es parte del simulacro (O14).

**Cada arreglo, su prueba y su mutación:**

| Arreglo | La prueba que pasa de rojo a verde | Se rompe a propósito |
|---|---|---|
| D1 · las puertas viejas | Contra base real: en un folio 13+13 abierto, cada una de las seis rutas contesta 409 `FOLIO_13_13`, el folio sigue en `counting`, ningún renglón tiene número final y no hay acta. Control: las mismas rutas en un folio de dos vueltas siguen funcionando (sus suites de siempre). La guarda de `cerrarNoContadosTrasActa` se ejerce directamente | Quitar cada guarda, una por una |
| D2 · el cierre | Contra base real: (a) cerrar sin la lista un anaquel sin capturas → 409 `NIVELES_SIN_DECLARAR`; (b) «Está vacío» deja un vacío por nivel con el nombre de quien cerró, y el motor lo lee; (c) sin `por_subir` → 409; con 1 → 409; con 0 cierra. Control: un folio de dos vueltas cierra como hoy sin el dato | Quitar (a), (b) y (c) por separado; aceptar `por_subir` ≥ 0 |
| D3 · sólo suma | Contra base real: `replace` y sin tipo → 409 en un 13+13 y la bitácora no cambia; `add` entra. Control: `replace` sigue funcionando en dos vueltas. Montada: «Corregir» no se pinta en un 13+13 y sí en dos vueltas | Quitar la guarda; pintar «Corregir» siempre |
| D4 · vacíos | Lógica: escaneado y sin captura → se pregunta. Montada: «Todos están vacíos» no cierra; el botón de confirmar nombra los niveles y es el que cierra. Las dos pruebas que hoy **fijan el defecto** se invierten | Devolver los «vacíos solos»; cerrar en el primer toque |
| D5 · por subir | Servicio del teléfono, con HTTP y base local falsos: una petición de subir hecha mientras otra va en camino **espera** a que termine. Montada: con 1 por subir, «Terminé» no llama al cierre y dice cuántas faltan; con 0, cierra y manda `por_subir: 0` | Regresar de inmediato si ya hay envío; cerrar con pendientes |
| D6 · tiempo límite | Servicio del teléfono: un HTTP que nunca contesta se corta, la captura queda para reintento, y la siguiente petición de subir sí envía | Quitar el tiempo límite |
| D7 · cerrar sesión | Con una captura de inventario sin subir, cerrar sesión no borra la base; con cero, sí. Hoy la única prueba le pasa el número a mano | Dejar de sumar el inventario |
| T2 · «Anotar» | Montada: si la base local falla al guardar, el botón deja de girar, sale «No se guardó» y no se pinta «Anotado» | Quitar el `finally` |
| D8 · O7-10 | La prueba «debe» de F-34 pasa a verde y sale de la deuda; `hoy` de F-34 pasa a «corrige». La familia F, la corrida «siempre» y el catálogo completo se vuelven a medir | Volver a leer sólo el primer conteo |

**Lo que NO entra en O5, declarado:**

- **O7-1 y O7-2** (D9): diseñados, esperan D-O7-1.
- **I1** (lo rechazado vive dentro de un aviso plegado): no se toca. Con D5 lo rechazado no impide cerrar; si no se atiende, ese producto queda sin anotar y lo cubren la búsqueda o el barrido. Se dice en la capacitación (O12).
- **T7** (recargar la aplicación sin red impide contar), **T12** y **T21**: no se tocan.
- **El cierre que se completa solo al volver la red** (D5).
- **«Salir del conteo»** con capturas por subir: sigue sin negarse. Salir no cierra ningún anaquel ni cambia el folio; las capturas siguen subiendo.
- **La firma del acta 13+13 y el ajuste**: siguen sin ruta (D-F13, O15). Con D1, un folio 13+13 no tiene ninguna salida hasta que exista la suya. Es a propósito: el folio del ensayo se cancela (§5).
- **Las 8 pruebas con deuda de O5** (4 del avance de vuelta, 4 del folio de prueba) son del método de dos vueltas: esperan el comportamiento anterior al 2-dic. Se llevan al comportamiento vigente **después** de los arreglos de arriba; si no alcanza, siguen declaradas con su motivo.

**La revisión a ciegas.** Al terminar, alguien que no vio este diseño ni las conclusiones recibe sólo el
cambio y las reglas de §2 y §4, y busca defectos. Lo que encuentre se arregla o se declara, y se publica en la
sección «hecho».

### O5 · Los arreglos del conteo — hechos en local

**Qué es.** Los diez arreglos del diseño de arriba, construidos en el servidor y en el teléfono, cada uno con una
prueba que estaba en rojo antes del cambio y quedó en verde después; y cinco rondas más, con lo que
encontraron seis revisiones a ciegas. Nada de esto está en producción: todo se midió en la base de prueba local y en las pruebas
del teléfono. Los cambios de pantalla **no se han visto en un teléfono real**.

**Lo que se construyó:**

| Arreglo | Qué hace ahora | Dónde |
|---|---|---|
| D1 · las puertas del método anterior | En un folio 13+13, avanzar de vuelta, «calcular diferencias», firmar el acta de cobertura, «Sí está / No está», «fuera de recorrido» y la muestra por zona contestan 409 `FOLIO_13_13` y no escriben nada. `cerrarNoContadosTrasActa` tiene su guarda propia: en un 13+13 nada pasa a cero solo | `trece-mas-trece/no-aplica-al-13.ts`, `inventory-count.service.ts`, `compuerta/compuerta.service.ts` |
| D2 · el cierre del anaquel | En un 13+13: (a) los niveles se exigen siempre; (b) «Está vacío» para el anaquel entero deja un vacío por nivel con el nombre de quien cerró; (c) el cierre trae `por_subir` y tiene que ser 0 (409 `CIERRE_SIN_POR_SUBIR` sin el dato, 409 `CAPTURAS_POR_SUBIR` con pendientes) | `inventory-rack-queue.service.ts` |
| D3 · sólo suma | En un 13+13 el servidor rechaza «Corregir», la captura sin tipo, la «segunda vuelta» y el desempate, cada uno con su motivo. «Mis folios» dice el método de cada folio, y con eso el teléfono no enseña «Corregir» en un 13+13 | `inventory-count.service.ts`, pantalla «Contar» |
| D4 · vacíos | Todo nivel sin captura se pregunta al tocar «Terminé»; haber escaneado o tocado su etiqueta ya no lo declara vacío. «Todos están vacíos» sólo marca; el cierre lo confirma otro botón, que nombra los niveles («Confirmar vacíos: niveles 3, 4 y 5») | `conteo-niveles.ts`, pantalla «Contar» |
| D5 · por subir | «Terminé» espera al envío en curso y vuelve a contar lo que falta por subir. En un 13+13, si queda algo, dice cuántas faltan y no cierra. El cierre lleva el número que se leyó (`por_subir`) | `inventory-offline.service.ts`, `comercial.service.ts`, pantalla «Contar» |
| D6 · tiempo límite | El envío de una captura tiene 60 segundos. Si se agota, la captura queda para reintento y la tanda se corta | `inventory-offline.service.ts` |
| D7 · cerrar sesión | La cuenta que decide si se borra la base del teléfono suma las capturas de inventario que el servidor no ha recibido. Si no se puede contar, no se borra | `offline-wipe.ts`, `auth.service.ts` |
| T2 · «Anotar» | Si la base del teléfono no guarda la captura, el botón se suelta, no se pinta «Anotado» y sale «No se guardó. Toca «Anotar» otra vez…» | pantalla «Contar» |
| D8 · O7-10 | La tarea de recuento dirigido y de tercer conteo dice dónde se anotó el producto **y** dónde lo vio un barrido | `trece-mas-trece/recuento13.service.ts`, `recuento-13.logic.ts` |
| El detalle del folio | En un 13+13 no enseña la frase del folio total («pasa a cero después del recuento»), ni «Calcular discrepancias», ni «Reconciliar» | `comercial-inventory-session-detail.component.ts` |

D9 se cumplió: O7-1 y O7-2 **no se construyeron** y esperan D-O7-1.

**Lo que se hizo distinto del diseño, y por qué:**

- **Las pruebas «montadas» del diseño no existen.** La pantalla «Contar» no se puede montar en una prueba: arrastra
  el lector de códigos y las piezas nativas del teléfono. Lo que hay en su lugar son dos cosas: la lógica sacada a
  funciones puras, que sí se ejercen (qué se pregunta, cuándo se cierra, qué aviso sale), y pruebas que **leen la
  fuente** de la pantalla y revisan que cada pieza esté conectada, cada una con su negativa. Las segundas miden
  que la pieza **está**, no que la pantalla **se porta** así. La conducta se ve en el simulacro (O14).
- **D4 quedó en dos caminos.** Contestar «Vacío» nivel por nivel cierra al contestar el último: cada nivel tuvo
  su toque. «Todos están vacíos» marca todos y **no** cierra; el cierre lo da el botón que los nombra. Al marcar,
  el foco vuelve al campo de escaneo, para que el Enter del lector no caiga sobre ese botón.
- **Se agregó una pieza que el diseño no traía.** Si el servidor rechaza el cierre porque falta otro nivel, los
  vacíos ya confirmados en ese intento se vuelven a mandar junto con el siguiente. Sin eso el rechazo los
  deshacía y la pantalla volvía a preguntar lo mismo sin fin.
- **T2 es un `try/catch`, no un `finally`.** Con `finally` el botón se soltaba pero la pantalla seguía y pintaba
  «Anotado». Ahora, si no se guardó, se detiene ahí y lo dice. El aviso se va con el siguiente escaneo.
- **D5 detiene sólo a un 13+13.** La primera versión detenía a todo folio, porque la pantalla «Contar» es una
  sola. La revisión a ciegas mostró el costo (H3, abajo) y se acotó: en un folio de dos vueltas el anaquel cierra
  como siempre. D4, en cambio, sí aplica a todos los folios.

**Las 8 pruebas con deuda de O5: saldadas.** Las ocho medían cosas del método de dos vueltas que cambiaron el
2-dic, no defectos:

- **Folio de prueba (4).** Pedían la muestra de la zona «T»; desde el 2-dic la zona del supervisor es el pasillo.
  Ahora piden «TA».
- **Avance de vuelta (4).** Fijan el avance producto por producto (la lista de lo que falta con su ubicación y la
  línea «[Avance forzado] … N producto(s) sin contar»). Desde el 2-dic un folio **total** termina su vuelta por
  anaqueles cerrados, y ese avance quedó sólo en los **cíclicos**. Las cuatro abren ahora un cíclico: miden lo
  mismo, donde todavía existe.

Con eso la deuda declarada baja de 23 a 15 pruebas. De las 15, tres ya no dicen «O5»: son las «debe» de O7-1 y
O7-2, y esperan D-O7-1.

**La revisión a ciegas.** La hizo un agente aparte, que recibió sólo el cambio (código y pruebas) y las reglas de
§2 y §4: no vio este diseño, ni el tracker, ni la bitácora. Su consigna era encontrar por dónde el conteo todavía
pierde o inventa. No ejecutó nada: todo lo suyo es lectura, y cada hallazgo se comprobó contra el código antes de
decidir qué hacer con él. Su veredicto: nada detiene el inventario; cuatro hallazgos importantes, una prueba que
pasaba con el defecto puesto y varios menores.

| # | Lo que encontró | Qué se hizo |
|---|---|---|
| H1 | Un nivel cuya captura se quedó en el teléfono (espera a que la persona diga el producto o la unidad, o el servidor la rechazó) se preguntaba «¿vacío?». Un toque lo declaraba vacío, con nombre y con mercancía | **Arreglado.** Cuando el servidor dice que faltan niveles, la pantalla mira primero su cola. Por un nivel con una captura que no ha entrado no pregunta: lo dice («El nivel 3 tiene una captura que no ha entrado al folio…») y el anaquel no cierra |
| H2 | «Deshacer» una captura cuyo envío se quedó sin respuesta la borraba del teléfono, aunque quizá sí había entrado al folio. «Tecleé 60, deshice, anoté 6» podía terminar en 66 sin que nada lo delatara | **Arreglado.** Una captura cuyo envío terminó sin respuesta (minuto agotado, red caída, error del servidor) queda marcada como «quizá entró». «Deshacer» ya no la borra: manda el deshacer, que espera a que su captura entre y sale después. Si el servidor contesta con motivo que no entró, se quitan las dos |
| H3 | El bloqueo de D5 aplicaba a todo folio. En uno de dos vueltas, una captura que el servidor nunca contesta dejaba a ese teléfono sin poder cerrar ningún anaquel | **Arreglado.** Sólo un 13+13 se detiene, y el cierre lleva el número leído en lugar de un cero fijo. En un 13+13 el bloqueo es el diseño (D2c): un teléfono que no puede subir no cierra, y se llama a Sistemas (protocolo, O13) |
| H4 | Si la captura se guardaba pero fallaba el refresco de los contadores, la pantalla decía «No se guardó». La persona la anotaba otra vez y entraba doble | **Arreglado.** Ese fallo ya no se avisa: la captura está guardada |
| H6 | «Sí, está vacío» no tenía tiempo límite: una petición colgada dejaba los botones girando | **Arreglado.** 15 segundos, igual que «Terminé» |
| H8 | Si el servidor nombra un nivel que la tira del teléfono no trae (el croquis cambió a media cuenta), la pantalla ni preguntaba ni se refrescaba | **Arreglado.** La tira se vuelve a pedir |
| H10a | El aviso de «por subir» decía «Toca «Terminé»…» también cuando lo disparaba «Sí, está vacío» | **Arreglado.** Nombra el botón que se tocó |
| H10b | El detalle de un 13+13 seguía ofreciendo «Reconciliar», que ahí sólo puede contestar 409 | **Arreglado en la pantalla.** El servidor sigue contestando con el lenguaje del método anterior (pide un acta de cobertura que en un 13+13 no se firma): el efecto es correcto y el mensaje no. Se corrige con el cierre del 13+13 (O15) |
| P1 | La prueba «dos que esperan salen uno tras otro» pasaba con el defecto puesto: no había nada que mandar dos veces | **Arreglada.** Ahora llega una captura mientras esperan, y quitar la espera la pone en rojo |
| H5 | «Resolver renglón» no está entre las puertas cerradas al 13+13. Deja escribir una cantidad final que el motor del 13+13 no lee | **Declarado: es decisión de Edgar** (D-O5-2, abajo) |
| H7 | La cola del teléfono no dice de quién es cada captura | **Declarado** (abajo): un teléfono, una persona |
| H9 | «Terminé» espera el envío sin tope total: con muchas capturas pendientes y red lenta el botón gira sin decir cuánto falta | **Declarado.** Cada envío tiene su minuto; el total no tiene tope ni texto |
| H10c | Los rechazos propios del 13+13 («sólo suma», «una vuelta») caen en el teléfono como un rechazo cualquiera y se reintentan solos | **Declarado.** Sólo pasa con una pantalla sin actualizar o con una cola de otro día |
| H10d | El aviso de cierre se apaga con el contador de todo el teléfono, y la compuerta cuenta por folio: pueden no coincidir | **Declarado** |
| H10e | El mensaje «cierra y vuelve a abrir» supone que eso actualiza la aplicación | **Declarado: NO MEDIDO** |
| P2 | Las pruebas de la pantalla leen su fuente: miden que la pieza está, no la conducta. Ninguna habría visto H1 | **Declarado** (ya estaba). Lo nuevo de H1 y H2 sí se ejerce: son funciones puras y la cola real del teléfono, con base y servidor de mentira |
| P3 | Un control del servidor sólo afirma «no contesta `FOLIO_13_13`», y ejecuta puertas con efecto sobre un folio que usan pruebas posteriores | **Declarado** |
| P4 | Sin prueba: que el vacío de anaquel conserve al autor de un vacío ya declarado; «vacío» en un anaquel partido; el ayudante que cierra «mi parte» sin `por_subir`; el camino sin la columna del método; las tablas de muestra en «no escriben nada» | **Declarado** |

Un caso que la revisión abrió y **no** se arregló: una captura atorada en el teléfono puede entrar **después** de
que su anaquel cerró, si la persona la resuelve tarde. Es de la familia de O7-1 y espera la misma decisión.

**Las revisiones siguientes.** Los arreglos de una revisión también son un cambio, y la aceptación de O5 pide
revisión a ciegas de **cada** arreglo. Así que cada ronda de arreglos se mandó a otro agente, con la misma
consigna y sólo con ese cambio y las reglas de §2 y §4. Ninguno ejecutó nada, y cada hallazgo se comprobó contra
el código antes de decidir. Fueron seis revisiones. Todas las posteriores a la primera cayeron sobre lo mismo:
qué hace «Deshacer» con una captura de la que el teléfono **no sabe** si entró al folio.

**Segunda revisión** (sobre los arreglos de la primera). El arreglo de H2 tenía cuatro huecos propios, y el de H1
miraba la cola del teléfono en un solo camino de tres.

| # | Lo que encontró | Qué se hizo |
|---|---|---|
| H-A | Una captura de un código que el servidor no conoce no se pierde: el servidor la guarda aparte («sin nombre») y entra al folio cuando el supervisor le pone nombre. El teléfono la trataba como «no entró»: «Deshacer» la borraba de aquí, y la captura entraba después sin que nadie pudiera anularla | **Arreglado en el teléfono.** Una «sin nombre» ya no se borra de aquí ni se tira con su deshacer. El deshacer sale, el servidor lo rechaza mientras la captura no tenga nombre, y se reintenta. Lo que falta está declarado: el servidor no sabe cancelar una «sin nombre» (D-O5-3) |
| H-B | La marca «quizá entró» se ponía **después** de la respuesta. Si la aplicación se cerraba a media petición, la captura quedaba sin marca y «Deshacer» la borraba habiendo entrado | **Arreglado.** La marca se escribe antes de mandar |
| H-D | Un 403 quitaba la marca. Pero el 403 lo da la puerta de entrada (el anaquel ya no es de esa persona), antes de que el servidor revise si esa captura ya había entrado: no prueba nada sobre un envío anterior | **Arreglado.** Un 403 conserva la marca que hubiera |
| H-E | «Deshacer» podía borrar del teléfono una captura que la tanda estaba mandando en ese instante | **Arreglado.** Con un envío en curso, «Deshacer» no borra: manda el deshacer. Leer y borrar van en una transacción de la base del teléfono |
| H-F | Sólo el rechazo del servidor miraba la cola del teléfono. La primera pregunta de «Terminé» y «Sí, está vacío» no: un anaquel con capturas atoradas se podía declarar vacío. Y una cola que no se pudo leer contaba como cero | **Arreglado.** Los tres caminos miran la cola. Si no se puede leer, ni se pregunta ni se cierra, y se dice |
| H-H | Si el supervisor suelta el anaquel mientras la persona lo cuenta, la pantalla se quedaba en un anaquel que ya no era suyo | **Arreglado.** Vuelve a pedir anaquel |
| H-J, S5 | Quitar una captura fallaba si sólo fallaba el refresco de los contadores; y la tanda no avisaba cuando una captura y su deshacer se iban juntas | **Arreglados** |
| C3, C4 | El aviso de H1 decía «resuélvela» sin decir dónde ni a quién avisar | **Arreglado** (el texto final está en la última fila de la tercera revisión) |
| H-C, H-G, H-I | Tres callejones y cuentas que no cuadran | **Declarados** (abajo) |

**Tercera revisión** (sobre los arreglos de la segunda). Dos de esos arreglos abrían un hueco cada uno.

| # | Lo que encontró | Qué se hizo |
|---|---|---|
| 1 | El deshacer de una «sin nombre» no garantizaba nada: cuando el supervisor la nombra, el número entra y su deshacer podía tardar hasta 30 minutos. Mientras, la bandeja seguía ofreciendo «Buscar el producto» por lo deshecho, y elegirlo lo metía al folio | **Arreglado en parte.** Al saber que la nombraron, el deshacer sale en la siguiente tanda. Lo deshecho ya no se ofrece en «Falta que hagas algo». **Sigue declarado**: si el teléfono está apagado cuando la nombran, el deshacer no sale hasta que esa persona vuelva a abrir el folio |
| 2 | «Sin nombre» se deducía del estado de la fila. Si la persona elegía un producto en el teléfono y el servidor rechazaba ese envío, la deducción se perdía y «Deshacer» la borraba de aquí | **Arreglado.** Que el servidor la guardó se anota como dato en la fila, cuando el servidor lo contesta |
| 3 | **Callejón que abrió el arreglo de H-D.** Una captura «quizá entró» y luego rechazada con 403 no se podía quitar, y su deshacer esperaba para siempre contando como «por subir». En un 13+13, ese teléfono no cerraba ningún anaquel más. Pasa justo con el plan B: el supervisor suelta el anaquel de un teléfono atorado | **Arreglado.** Un deshacer sólo espera a una captura que va a salir sola. Si no, sale, y la respuesta del servidor resuelve la duda (tabla de abajo) |
| 4 | El deshacer de una «sin nombre» viaja con el código: si el servidor resolviera el código antes de ver que es un deshacer, lo guardaría como otra «sin nombre» | **Descartado contra el servidor**: el deshacer entra por su propia puerta, antes. Por si cambia, la consulta «¿ya tiene nombre?» nunca reenvía un deshacer |
| 5 | Ninguna prueba mide que las transacciones de la base del teléfono sean atómicas, ni usa esa base de verdad | **Declarado** (abajo) |
| 6 | Tras deshacer, «Falta que hagas algo» seguía mostrando la fila | **Arreglado.** Deshacer vuelve a leer las listas |
| 7 | Con dos pestañas abiertas, «se van las dos» no es atómico | **Declarado.** En el teléfono la aplicación corre en una sola vista |
| menores | El aviso mandaba a «resolver» una captura que, en un folio de dos vueltas, sólo esperaba señal. La marca y el estado se escribían en dos pasos, y los dos borrados, en dos | **Arreglados.** El aviso dice: «El nivel 3 tiene una captura que no ha entrado al folio. Si no sube sola, resuélvela en «Falta que hagas algo» o avisa a tu supervisor. Luego toca «Terminé».» |

**Cuarta revisión** (sobre los arreglos de la tercera). Tres hallazgos, los tres consecuencia de esos arreglos.

| # | Lo que encontró | Qué se hizo |
|---|---|---|
| 1 | Para no ofrecer lo deshecho, las listas escondían también el deshacer que esperaba. Un deshacer rechazado con 403, de una captura que sí había entrado, quedaba invisible: la pantalla decía «Todo lo que contaste ya se subió» con el número deshecho vivo en el folio | **Arreglado.** Un deshacer que no ha subido nunca se esconde, y su fila dice «Deshacer de 12 · …» en lugar de pintarse como una captura |
| 2 | «El servidor dice que esa captura no está en el folio → se van las dos» podía borrar una captura que salió sólo con su código, quedó guardada allá como «sin nombre», y cuya respuesta se perdió | **Arreglado.** La regla sólo aplica a una captura que salió con su producto. Las demás se quedan, con su deshacer a la vista |
| 3 | El deshacer sólo se adelantaba cuando el teléfono preguntaba «¿ya tiene nombre?». Si la captura deshecha entraba por un reintento, su deshacer seguía esperando, y «por subir» decía cero: un 13+13 podía cerrar el anaquel con ese número | **Arreglado.** Cuando entra una captura que la persona ya deshizo, su deshacer pasa a «por subir» en ese momento |
| 4 | Las listas escondían lo deshecho y los contadores lo seguían contando («1 espera que digas qué producto», y abajo nada) | **Arreglado.** Cuentan lo mismo que se ve |
| 5 | Si la aplicación moría entre dos escrituras, la captura deshecha reaparecía como rechazada | **Arreglado**: se invirtió el orden de las dos escrituras |
| 6 | Un deshacer espera a toda captura que «sale sola». Si esa captura nunca recibe respuesta, el deshacer tampoco sale y cuenta como «por subir» | **Declarado.** Es el mismo callejón de un teléfono que no puede subir (abajo) |

**Quinta revisión** (sobre los arreglos de la cuarta). Su veredicto: nada grave; no encontró ninguna secuencia
nueva en la que una captura se pierda, se duplique o se borre habiendo entrado. Lo que sí encontró:

| # | Lo que encontró | Qué se hizo |
|---|---|---|
| 1 | El deshacer de una «sin nombre» se pintaba como un rechazo cualquiera: «El servidor la rechazó (404): Esa captura no está en el folio» | **Arreglado.** La fila dice «Se deshace cuando el supervisor le ponga nombre a ese código. Avísale.» Si a ese deshacer lo rechazan por otra causa, dice esa causa |
| 2 | La fila «Deshacer de…» puede seguir pintada después de que el deshacer ya se aplicó: la lista sólo se vuelve a leer cuando la tanda rechazó o descartó algo | **Declarado.** Es anterior a O5 y se corrige al volver a abrir la bandeja |
| 3 | Lo dio como plausible, sin confirmar: una captura que salió sólo con su código y quedó «quizá entró» pierde la marca con un rechazo con motivo; si un envío anterior la hubiera dejado guardada como «sin nombre», «Deshacer» la borraría de aquí | **Se arregló de más y se retiró** (sexta revisión, hallazgo 2) |
| 4 | La prueba de los contadores pasaba con el filtro de las rechazadas quitado: sólo traía una captura deshecha, y de otro estado | **Arreglada.** Trae una deshecha en cada estado que no sube solo |
| 5 | Cuentas que no cuadraban con las listas: el contador de reemplazadas contaba lo deshecho; un deshacer que se suelta conservaba sus rechazos anteriores (al siguiente rechazo saltaba a la espera larga); y «¿a qué vuelta va?» seguía ofreciendo lo deshecho | **Arreglados los dos primeros.** El tercero se arregló y se retiró (sexta revisión, hallazgo 1) |
| menores | El encabezado y los avisos dicen «captura(s)» también cuando cuentan una fila de deshacer. La consulta «¿ya tiene nombre?» no espera a la tanda en curso (anterior a O5). Sin prueba: el orden de las dos escrituras, y que la fila «Deshacer de…» se pinte (sólo se revisa leyendo la fuente) | **Declarados** |

**Sexta revisión** (sobre los arreglos de la quinta). Su veredicto: nada grave. Pero dos de sus hallazgos eran
regresiones que esa misma ronda había metido, y una regresión no se declara: se quita.

| # | Lo que encontró | Qué se hizo |
|---|---|---|
| 1 | Esconder lo deshecho de «¿a qué vuelta va?» abría un callejón. Una captura que espera vuelta nunca sale sola; su deshacer espera detrás; y sin la fila nadie puede darle vuelta. El teléfono diría «1 por subir» para siempre, sin nada que tocar | **Retirado.** La lista vuelve a mostrarla: al elegirle vuelta entra, y su deshacer la anula en la misma tanda. Queda la incoherencia de origen (el contador no la cuenta y la lista sí): **declarada** |
| 2 | El arreglo del hallazgo 3 de la quinta guardaba la duda de una captura «sólo código» ante cualquier rechazo. Con eso, la captura y su deshacer quedaban rechazados para siempre en casos comunes (código que coincide con dos productos, anaquel de otra persona), sin gesto que los resuelva | **Retirado.** El arreglo salió de leer mal el servidor: se tomó por revisión del anaquel lo que es el estado del folio y las reglas del 13+13. Leído otra vez: el servidor reconoce una captura repetida **antes** de cualquier rechazo, y busca el código **antes** de revisar el anaquel. Un rechazo con motivo sí dice que la captura no está en el folio; lo único que no prueba nada es el 403, que ya conservaba la duda. Queda una prueba que lo fija con dos respuestas distintas; estuvo en rojo contra el arreglo retirado |
| menores | El letrero decía «se deshace sola», y eso sólo pasa con el teléfono encendido. Tres pruebas montaban filas que no ocurren en la realidad. El próximo reintento se calcula con filas que la lista ya no muestra | El letrero quedó en «Se deshace cuando el supervisor le ponga nombre a ese código. Avísale.». Las tres pruebas se fueron con lo retirado. Lo demás, **declarado** |

De la última ronda quedó sólo lo que la sexta revisión dejó sin hallazgo: el letrero del deshacer que espera
nombre, el contador de reemplazadas, y reiniciar los rechazos de un deshacer al soltarlo. Después de la sexta
revisión no se agregó código: se quitó. Por eso no hubo séptima.

**Cómo quedó «Deshacer»**, que es donde cayeron cinco de las seis revisiones:

| La captura… | «Deshacer» hace |
|---|---|
| nunca salió del teléfono | La quita de aquí. El folio nunca la vio |
| salió una sola vez y el servidor la rechazó con motivo | La quita de aquí |
| ya subió | Manda un deshacer y el servidor la saca de la suma |
| salió y no hubo respuesta, y se sigue reintentando sola | Manda un deshacer, que espera a que la captura entre y sale detrás |
| «quizá entró» y el servidor ya no la deja pasar | Manda el deshacer de una vez. Si el servidor lo aplica, la captura sí había entrado y queda deshecha. Si contesta que no está en el folio, y la captura salió con su producto, se van las dos. Si contesta 403, no se sabe: el deshacer queda a la vista y se reintenta |
| quedó guardada en el servidor como «sin nombre» | Manda el deshacer. El servidor lo rechaza mientras no tenga nombre; queda a la vista y se reintenta. Cuando la nombran y entra, el deshacer sale |

**Por qué se paró en la sexta.** Cada revisión encontró menos y más lejos: la primera, un nivel con mercancía que
se declaraba vacío con un toque; la quinta, un letrero y tres cuentas; la sexta, dos callejones que había abierto
la propia quinta revisión al arreglarse. La regla para parar fue ésta: se arregla lo que tiene una secuencia
confirmada en la que el conteo pierde o inventa; lo demás se declara con su plan B. La última ronda ya no cumplía
esa regla —arreglaba cuentas que no cuadraban y un hallazgo sin confirmar— y fue justo la que metió las dos
regresiones. Lo que queda declarado está abajo, y lo que necesita una decisión, en D-O5-3.

**Las mediciones:**

| Qué | Antes | Después |
|---|---|---|
| Servidor, los arreglos (contra la base de prueba) | 7 rojas de 19 | 39 en verde, en dos archivos |
| Teléfono: la cola y el cierre de sesión | 9 rojas de 51 | las 51 en verde |
| Teléfono: la pantalla «Contar» y su lógica | 31 rojas de 65 | 66 en verde |
| Las 8 con deuda | 8 rojas de 44 | las 44 en verde |
| Segunda ronda (lo de la primera revisión) | 26 rojas de 143 | las 143 en verde |
| Tercera ronda (segunda revisión) | 25 rojas de 168 | las 168 en verde |
| Cuarta ronda (tercera revisión) | 15 rojas de 156 | 157 en verde |
| Quinta ronda (cuarta revisión) | 5 rojas de 129 | 162 en verde |
| Sexta ronda (quinta revisión), como se escribió | 5 rojas de 87 | 167 en verde |
| Sexta ronda, al retirar lo que objetó la sexta revisión | 3 rojas de 86 contra lo retirado | 210 en verde, en cuatro archivos |
| Todo el inventario del servidor, en serie (medido tras la primera ronda; después sólo cambiaron el teléfono y la prueba de K5) | — | 1,120 pruebas: 1,105 verdes y 15 rojas, las 15 declaradas. La compuerta sale en verde; con el registro de deuda anterior sale en rojo y nombra las 8 saldadas |
| Las pruebas del teléfono, corrida amplia | — | 102 archivos, 1,251 pruebas, todas verdes |
| Tipos de la aplicación del teléfono | 0 errores | 0 errores |
| Contrato de pantalla («Contar» y el detalle) | — | sin fallas nuevas |

En las rondas del teléfono, el «antes» se midió sobre los archivos que traían pruebas nuevas y el «después» sobre
todos los archivos del conteo; por eso los totales de las dos columnas no coinciden.

**Roto a propósito (regla 12).** Cada mutación quita o tuerce una sola guarda y corre las pruebas que deben verla:

- **Servidor: 20 de 20 vistas.**
- **Teléfono: 103 de 103 vistas.** En la primera pasada, una no se vio: «Terminé» podía dejar de preguntar por los
  niveles sin captura y ninguna prueba se ponía roja (la afirmación sólo buscaba la llamada, no la condición). Se
  apretó la afirmación y se le agregó su negativa. En la última pasada completa, ya sobre el código final, se
  vieron 102 de 103: un «Deshacer» podía dejar de esperar a su captura y ninguna prueba se ponía roja, porque en
  todas las pruebas la captura iba primero en el envío. El orden del envío sale del reloj del teléfono; si el
  reloj se atrasa, el deshacer queda primero y lo único que lo detiene es esa espera. Se agregó esa prueba y la
  mutación, corrida sola, ya se ve.

**El catálogo completo, con los arreglos puestos** (base local). Es la corrida que O7 dejó pendiente: los 384
escenarios de las familias F, N, C y la repetición chica de Yurécuaro, y aparte la de tamaño real.

| Familia | Escenarios | Pasan | Productos | En su verdad | Fuera, por causa | Defectos declarados | Recuentos sin lugar | Acta cumple |
|---|---:|---:|---:|---:|---|---|---:|---:|
| F | 35 | 35 | 1,231 | 1,218 (98.9 %) | lugar sin anotar 8 · nadie lo anotó y Kepler no lo tiene 2 · testigo equivocado 2 · dentro de tolerancia 1 | O7-1 2 · O7-2 1 | 0 | 9 |
| N | 228 | 228 | 17,404 | 17,394 (99.9 %) | lugar sin anotar 8 · dentro de tolerancia 1 · anotado mal y coincidió con Kepler 1 | — | 0 | 147 |
| C | 120 | 120 | 7,755 | 7,721 (99.6 %) | lugar sin anotar 22 · capturado donde no está 6 · testigo equivocado 5 · dentro de tolerancia 1 | O7-1 47 | 0 | 75 |
| Y-1 | 1 | 1 | 189 | 184 (97.4 %) | dentro de tolerancia 4 · lugar sin anotar 1 | O7-1 2 | 0 | 1 |
| Y-2 (tamaño real) | 1 | 1 | 2,898 | 2,857 (98.6 %) | dentro de tolerancia 39 · anotado mal y coincidió con Kepler 1 · lugar sin anotar 1 | O7-1 23 | 0 | 1 |

**384 de 384 escenarios pasan**, con el mismo sentido de «pasa» que en O7. La primera parte de la corrida termina
en rojo por las tres pruebas «debe» que siguen declaradas (F-12, F-12b y F-17); lo demás, en verde.

Comparado escenario por escenario con la corrida de O7 (la de antes de estos arreglos): **11 escenarios mejoran,
ninguno empeora y 373 quedan igual**. Lo que cambió:

- **«El barrido lo vio y se perdió» pasa de 12 productos a 0** (F-34, siete de las combinadas y Y-1). Es el
  arreglo de O7-10 (D8): la tarea ya dice dónde vio el producto un barrido.
- **Las tareas de recuento que salían sin ningún lugar pasan de 19 a 0** en las combinadas, y de 4 a 0 en Y-1.
- **Tres productos dejaron de terminar con un testigo equivocado** (C-015, C-040 y C-114), y dos de Y-1 dejaron
  de quedar capturados donde no están.
- **Un producto cambió de causa y no de resultado** (C-045): antes se perdía después del barrido; ahora queda
  como «lugar sin anotar», que es una causa que el escenario admite. Sigue fuera de su verdad.
- Las actas que cumplen son las mismas: 232 de 384.

**La repetición de tamaño real (Y-2)** se corrió dos veces, y las dos dan lo mismo renglón por renglón. Deja
2,857 de 2,898 productos en su verdad (98.6 %; antes de estos arreglos, 2,825). «El barrido lo vio y se perdió»
pasa de 32 a 0; las tareas de recuento sin lugar, de 83 a 0; los terceros conteos, de 173 a 136. Escalan 27 de 28
contadores, igual que antes. El acta cumple, con el límite inferior en 99.7 %. Se corrió dos veces porque la
primera arrancó antes de que otra sesión guardara y fusionara cambios en el mismo árbol; la segunda, con el árbol
quieto, es la que cuenta, y la primera queda como repetición.

**El folio de tamaño La Piedad del simulador (K5)**: 12 de 2,575 productos quedan fuera de su verdad (antes 13),
los 12 de menos. Diez son un lugar que nadie anotó y que ningún barrido pisó; en cinco de ellos el barrido sí vio
el otro lugar del producto, y la tarea ya lo dice. Dos son una cantidad anotada mal. El producto que antes se
perdía después del barrido se recuperó. El acta cumple, con el límite inferior en 95.7 %. Lo que queda no es
O7-10: es el límite del método que ya estaba declarado (D-O4-2 y O4-5). La prueba vieja afirmaba 13 y se puso
roja con el arreglo: ésa fue su negativa. Ahora afirma 12, que diez son un lugar sin anotar, y nombra los cinco que el barrido sí vio.

**Las 30 mutaciones de O7, otra vez, con estos arreglos puestos:** 25 vistas y 5 sin ver, mutación por mutación
igual que antes. Las cinco sin ver son las que O7 ya explicó (el barrido de 1 de cada 5, el alto temprano de 5 de
5, la ceguera de la tarea, la pausa, y la guarda repetida).

**Declarado, no resuelto:**

- ⛔ **Sin validación visual.** Ningún cambio de «Contar» ni del detalle se ha visto en un teléfono. Las pruebas
  de la pantalla leen su fuente: miden que la pieza está, no cómo se ve ni cómo se siente. Va al simulacro (O14).
- ⛔ **D4 cambia una regla del PM del 2-dic** («escaneado y sin captura = vacío solo»). El diseño lo dijo y la
  especificación lo pide (§2 paso 1), pero el cambio aplica a **todos** los folios, no sólo al 13+13: cada nivel
  sin captura cuesta ahora un toque. Edgar lo tiene que saber antes del simulacro (D-O5-1).
- ⛔ **Con D1, un folio 13+13 no tiene salida** hasta que exista la firma de su acta (D-F13) y su ajuste (O15).
  Es a propósito. El folio del ensayo se cancela.
- ⛔ **En un 13+13, un teléfono que no puede subir no puede cerrar su anaquel.** Es el diseño (D2c), y tiene un
  costo: si una captura se queda sin respuesta para siempre, esa persona se detiene. Plan B para el 8: se llama a
  Sistemas y el supervisor suelta el anaquel (protocolo, O13).
- ⛔ **El teléfono no sabe de quién es cada captura** (H7). Con D7, cerrar sesión ya no borra las capturas sin
  subir. Si otra persona entra en ese mismo teléfono, la cola las manda con la sesión de la segunda. En un 13+13
  el servidor rechaza una captura en un anaquel que no es de quien la manda, así que quedarían como rechazadas en
  el teléfono de otra persona; qué pasa de punta a punta **NO SE MIDIÓ**. Plan B para el 8: un teléfono, una
  persona; no se presta un teléfono con capturas por subir (protocolo, O13).
- ⛔ **Lo rechazado y lo que espera a una persona no detienen el cierre.** «Por subir» cuenta sólo lo que la red
  sube sola. Desde la segunda ronda, el nivel de una captura así ya no se puede declarar vacío (H1) y el anaquel
  no cierra mientras ese nivel no tenga otra captura. Pero si el nivel sí tiene otras capturas, el anaquel cierra
  y esa captura queda fuera: lo cubren la búsqueda o el barrido (es I1, que el diseño dejó fuera).
- ⛔ **«Quizá entró» es una marca del teléfono, no una consulta al servidor.** Después de un envío sin respuesta
  el teléfono no pregunta si la captura entró: la vuelve a mandar, y el servidor la reconoce por su identificador.
  Mientras no haya respuesta, la captura y su deshacer se quedan en la cola.
- ⛔ **Lo que quedó apuntado a O5 desde C2 y no entró.** Las pantallas de existencia que no llevan el folio en la
  dirección no pasan por el guard del folio: un supervisor del folio puede ver ahí la existencia de un producto
  sin dejar huella, y la regla 6 depende de esa huella. No estaba en la lista de O5 de §9 ni en su diseño, y no
  se tocó. Sigue abierto y **no tiene objetivo que lo saque**. Plan B para el 8: quien pueda hacer tercer conteo
  no abre las pantallas de existencia durante el inventario (protocolo, O13).
- **Un hallazgo fuera del 13+13.** En un folio total de dos vueltas, «avanzar igual» con motivo **no deja su
  línea en las notas** si todavía no se ha repartido ningún anaquel: la línea sólo se escribe cuando hay
  anaqueles abiertos. Lo destapó una de las pruebas con deuda. No se arregló: es del método anterior, y en un
  13+13 esa puerta está cerrada (D1).
- **Tipos de las pruebas del teléfono.** El código de la aplicación tipa con cero errores. Las pruebas del
  teléfono traen 179 errores de tipos en otros módulos, ninguno en los archivos de O5 al medirlo en la primera
  ronda; después de la segunda no se volvió a contar. No hay medición de «antes» de ese total.
- ⛔ **El servidor no sabe cancelar una «sin nombre» deshecha.** Si la persona deshace una captura de un código
  que el servidor no conoce, el deshacer sólo se puede aplicar cuando el supervisor la nombra y entra al folio.
  Con el teléfono encendido, sale en la siguiente tanda. Con el teléfono apagado o sin red cuando la nombran, el
  número entra al folio y se queda hasta que esa persona vuelva a abrirlo. Arreglarlo de raíz pide una columna y
  una migración (D-O5-3). Plan B para el 8: el supervisor nombra los «sin nombre» pronto y con los teléfonos
  encendidos, y un «Deshacer de…» a la vista en un teléfono se le avisa (protocolo, O13).
- ⛔ **Los callejones de un teléfono que no puede subir** (2.ª y 4.ª revisión). En un 13+13, una captura que
  nunca recibe respuesta no se puede quitar, y su deshacer espera detrás: las dos cuentan como «por subir» y ese
  teléfono no cierra anaqueles. Es el mismo plan B: Sistemas, y el supervisor suelta el anaquel.
- **Un nivel cuya única captura es «sin nombre», ambigua o rechazada no cierra** hasta que alguien la resuelva
  (2.ª revisión). El aviso manda a «Falta que hagas algo» o al supervisor.
- **«Por subir» no es «lo que falta por entrar»** (2.ª revisión). Cuenta lo que la red sube sola, incluido un
  deshacer en espera; no cuenta una captura rechazada que quizá entró. Es de la familia de O7-1.
- **Un deshacer rechazado que ya no tiene arreglo se queda a la vista.** Pasa cuando la captura quizá entró, el
  servidor contesta 403 y el anaquel nunca vuelve a ser de esa persona. No pierde ni inventa, pero el teléfono no
  ofrece cómo descartarlo. Se le avisa al supervisor.
- **Una captura que espera vuelta y que la persona ya deshizo** se sigue ofreciendo en «¿a qué vuelta va?», y el
  contador de arriba no la cuenta (6.ª revisión). Sólo pasa en folios de varias vueltas, deshaciendo con una
  tanda en curso.
- **Rótulos y refrescos** (4.ª a 6.ª revisión). El encabezado y los avisos dicen «captura(s)» también cuando
  cuentan una fila de deshacer. La fila «Deshacer de…» puede seguir pintada después de aplicarse, hasta reabrir
  la bandeja. El próximo reintento se calcula con filas que la lista ya no muestra.
- **NO MEDIDO: que las transacciones de la base del teléfono sean atómicas.** Las pruebas de la cola usan una
  base de mentira, y el repo no tiene con qué simular la real. Tampoco se midió con dos pestañas abiertas (en el
  teléfono la aplicación corre en una sola vista), ni un doble toque rápido en «Terminé».
- **NO MEDIDO: tres preguntas que la sexta revisión dejó abiertas sobre el servidor.** Si un folio puede volver a
  admitir conteos después de dejar de admitirlos (un deshacer descartado no se suelta). Si en un folio cuya
  existencia viene del catálogo propio, y no de Kepler, el servidor guarda como «sin nombre» una captura que el
  teléfono trata como rechazada. Y si nombrar un «sin nombre» reconoce una entrada posterior de la misma captura.
- **Las mutaciones del teléfono se corrieron dentro del árbol compartido**, porque no hay otra copia donde
  correrlas. Cada una restaura su archivo, y al final se verificó que no quedara ninguna. El corredor se detuvo a
  mano tres veces; una dejó una mutación puesta en un archivo, que se restauró y se verificó.
- **Una prueba quedó en rojo una ronda entera sin verse.** La quinta ronda cambió una línea que una prueba de
  otro archivo busca letra por letra. No se repitió la corrida amplia después de esa ronda; la de la sexta la
  mostró y se corrigió. La corrida amplia va después de **cada** ronda, no sólo al final.
- Todo lo medido es en la base local y en las pruebas del teléfono. Falta verlo en el CI.

**Decisiones que esperan a Edgar:**

- **D-O5-1 · ¿Se queda D4 para todos los folios?** Cada nivel sin captura se pregunta, también en dos vueltas.
  Recomendación: sí. El toque extra es el precio de que un nivel con mercancía no se declare vacío por descuido.
- **D-O5-2 · ¿Se cierra «Resolver renglón» en un 13+13?** (H5) Hoy un supervisor puede fijar una cantidad final
  en un renglón de un 13+13; el motor no la lee, así que no cambia el resultado, pero deja un número que no viene
  del método. Recomendación: cerrarla junto con el cierre del 13+13 (O15), no antes del 8. No se midió si cerrarla
  hoy deja sin salida a las capturas sin equivalencia de unidades.
- **D-O5-3 · ¿El servidor aprende a cancelar una «sin nombre» deshecha?** Hoy depende de que el teléfono esté
  encendido cuando el supervisor la nombra. Hacerlo en el servidor pide una columna y una migración.
  Recomendación: después del 8; para el 8, la línea de protocolo de abajo.
- **D-O7-1** sigue abierta (¿O7-1 y O7-2 entran antes del 8?). Recomendación, la misma: después del 8.
- **Para el protocolo (O13)**, seis líneas que salen de aquí: un teléfono, una persona; el teléfono que no puede
  subir llama a Sistemas y el supervisor suelta su anaquel; el anaquel que no cierra por un código «sin nombre»
  pide al supervisor que lo nombre; el supervisor nombra los «sin nombre» pronto y con los teléfonos encendidos;
  un «Deshacer de…» a la vista se le avisa al supervisor; y quien hace tercer conteo no abre las pantallas de
  existencia.

### O8 · El plan B — diseño, escrito antes de construir

**Qué se construye ahora, y qué no.** O8 pide nueve scripts de sólo lectura. Esta tanda construye los cuatro que
son **plan B** de los pasos 3 a 6 (§6): las listas de **recuento dirigido**, **búsqueda**, **muestra** y
**barrido**. Son los que deciden si el 8 se puede trabajar cuando una pieza del sistema no pasa el ensayo. Los
cinco de **vigilancia** (caja contra pieza, anaqueles que repiten a otro, niveles declarados vacíos, rechazos y
«0 por subir») y el de **exactitud** quedan **sin construir** en esta tanda, y así se declara en O9.

**Para qué caso sirve.** Dos fallas distintas llevan al plan B, y la lista tiene que servir en las dos:

- **El motor no repartió** (no creó las tareas, o creó otras): la lista no puede salir de las tareas del sistema.
  Tiene que salir de lo que sí está escrito: las capturas, los cierres y la foto de Kepler del folio.
- **El motor repartió, pero la pantalla «Recontar» no sirve en el piso**: la lista dice lo mismo que las tareas, y
  cada renglón trae además cómo va su tarea en el sistema (pendiente, tomada, hecha), para no repetir lo ya hecho.

**Decisiones:**

| | Decisión | Por qué |
|---|---|---|
| P1 | Un solo archivo, `database/scripts/icr/plan-b-13-13.js`, en JavaScript sin compilar | El día 8 se corre con `node` desde una computadora, sin construir nada. Igual que los demás scripts de `icr/` |
| P2 | Sólo lectura: una transacción `READ ONLY` con tiempo límite; imprime el nombre del servidor, nunca la dirección completa | Corre contra producción con gente contando |
| P3 | **No usa el motor.** Lee las capturas vivas, los cierres y Kepler, y reparte con su propia copia de las reglas (la tolerancia, los cinco cajones, el pliegue de «deshacer», el sorteo con semilla) | Si el motor es lo que falló, una lista que dependa de él falla igual. Además es el segundo cálculo de la regla 7 para el reparto |
| P4 | La copia de las reglas se amarra con una **prueba de paridad** contra las originales (`reglas.ts`, `niveles-del-rack.ts`, `sorteo-con-semilla.ts`) | Dos implementaciones se separan solas con el tiempo. La prueba se pone roja el día que una cambia y la otra no |
| P5 | **El resultado conocido es el del propio sistema.** El simulador de piso corre con cero recontadores: al terminar el conteo, las tareas pendientes que dejó el motor son la respuesta, y cada lista del script tiene que ser **idéntica**, tarea por tarea | Es un oráculo que no escribí yo a mano, sobre los servicios reales y con base real |
| P6 | **Ciego.** Ninguna lista trae cantidades: ni lo contado ni Kepler. Hay una clave aparte (`--clave`) para quien decide con los tres testigos | Reglas 5 y 6: quien recuenta no vio el primer conteo ni Kepler. Una lista impresa con cantidades las rompe |
| P7 | Cada renglón dice **quién no puede recontarlo** (quien lo contó) | Regla 5. En el sistema lo cuida la cola; en papel lo cuida el supervisor con la lista |
| P8 | La muestra se sortea **igual que el sistema**: misma semilla del folio, misma llave, misma regla de 26 renglones o menos | La muestra que ve el supervisor y la que saca el script tienen que ser la misma, o nadie puede auditar el sorteo |
| P9 | Lo que el script no puede usar **se dice en la salida**, nunca se calla: capturas fuera del croquis, capturas sin equivalencia, folio sin semilla | Regla 11 |

**Lo que el plan B NO hace** (declarado):

- No recibe los recuentos hechos en papel. La lista dice qué recontar; el número recontado se anota en la hoja.
  Decidir con los tres testigos lo hace el capitán con la clave. Si el recuento no entra al sistema, el acta del
  sistema no se puede firmar por la condición 2, y eso es una decisión de Edgar (D-F13), no del script.
- No aplica los recuentos que el sistema sí registró: reparte como al terminar el primer conteo. Por eso cada
  renglón trae el estado de su tarea.
- No hace el escalamiento ni el anaquel con dos errores: salen de los resultados de la muestra, que en plan B
  están en papel. La segunda ronda de 13 se pide a mano, por persona.

**El resultado conocido de Yurécuaro** (aceptación de §9). El anexo de fiabilidad publicó cómo se habría repartido
ese folio: 1,114 aceptados, 449 por recontar, 46 sobrantes por verificar, 464 por buscar y 246 que pasan a cero
solos, de 2,319 renglones. Se corre el script sobre el mismo folio, en producción y en sólo lectura, y se compara.
No tiene que dar lo mismo al renglón, porque aquel cálculo y las reglas de hoy difieren en tres puntos que ya se
conocen: la tolerancia de hoy es simétrica; un cero tecleado contra Kepler positivo hoy se busca, no se recuenta
(hallazgo del modelo); y aquél leía el total que guardó el servicio, éste suma las capturas. La aceptación es que
**cada renglón que cambie de cajón caiga en una de esas tres causas**; uno sin causa es un defecto.
⚠️ Medido hoy: producción todavía no tiene las columnas del método (la migración no está aplicada). El script lo
tolera: sin semilla en el folio, la pide por argumento y lo dice.

**Pruebas y controles (reglas 12 y 13):**

- Paridad de las copias: los cinco cajones sobre una rejilla de cantidades, el pliegue sobre secuencias con
  «deshacer», y el sorteo sobre varias semillas y poblaciones.
- Contra el simulador, con base real: un piso sano, uno con gente que se equivoca, uno con fallas sembradas
  (captura doble, anaquel equivocado, niveles vacíos) y uno **a medio contar**, donde lo que salió de menos todavía
  espera. En cada uno, las cuatro listas contra las tareas del sistema.
- Controles: con la tolerancia cambiada, la lista deja de coincidir con el sistema; con otra semilla, la muestra es
  otra; una lista con una cantidad adentro pone roja la prueba del ciego.
- Mutaciones sobre el script: se tuerce una regla a la vez y las pruebas tienen que verla.

### O8 · El plan B — hecho en local

**Qué es.** Un script de sólo lectura que saca, de lo que está escrito en la base, las cuatro listas con las que se
puede trabajar el 8 si una pieza del sistema no pasa el ensayo: **recuento dirigido**, **búsqueda**, **muestra** y
**barrido**. No usa el motor: reparte con su propia copia de las reglas. Al probarlo contra un folio real encontró
un **defecto del motor** (O8-1, abajo), que quedó corregido y con prueba. Nada de esto está en producción.

**Lo que se construyó:**

| Pieza | Qué hace | Dónde |
|---|---|---|
| El script | Lee capturas, cierres, niveles declarados vacíos y la foto de Kepler del folio, en una transacción de sólo lectura con tiempo límite. Reparte al último cierre de anaquel y arma las cuatro listas. Cada renglón dice dónde se anotó, **quién no puede recontarlo** y cómo va su tarea en el sistema | `database/scripts/icr/plan-b-13-13.js` |
| Las listas son ciegas | Ninguna trae lo contado ni Kepler. La clave (contado, Kepler y cajón) sale aparte, con `--clave`, y avisa en pantalla que es sólo para quien decide | el mismo |
| Lo que no puede usar, lo dice | Capturas sin nivel o fuera del croquis, de un recontador, sin equivalencia de unidad, posteriores al último cierre; folio sin semilla o sin parámetros; base sin las columnas del método | el mismo, bloque «DECLARADO» |
| Paridad de las reglas | La tolerancia, los cajones, el pliegue de «deshacer» y el sorteo del script, cruzados contra los originales (`reglas.ts`, `niveles-del-rack.ts`, `sorteo-con-semilla.ts`) en una rejilla de cantidades y en 1,000 secuencias al azar | `trece-mas-trece/plan-b.spec.ts` |
| Contra el motor, con base real | El simulador de piso corre sin recontadores; las tareas vivas que deja el motor son la respuesta, y cada lista del script tiene que ser idéntica, con sus excluidos | `trece-mas-trece/plan-b.it.spec.ts` |
| Contra el servicio | Lo contado que usa el script, renglón por renglón, contra el `count_1` que escribió el servicio de captura | el mismo |

**Cómo se usa** (desde la raíz del repositorio; por omisión lee la base del `.env`, y sólo imprime el nombre del servidor):

```text
node database/scripts/icr/plan-b-13-13.js <FOLIO>                      resumen: cuántos hay en cada lista y lo declarado
node database/scripts/icr/plan-b-13-13.js <FOLIO> recuento --csv       la lista de recuento dirigido, para imprimir
node database/scripts/icr/plan-b-13-13.js <FOLIO> busqueda --csv       lo que Kepler tiene y nadie anotó (sólo con todo cerrado)
node database/scripts/icr/plan-b-13-13.js <FOLIO> muestra --csv        13 renglones por contador que ya terminó (--ronda 2 para la segunda)
node database/scripts/icr/plan-b-13-13.js <FOLIO> barrido --csv        1 de cada 10 anaqueles cerrados
node database/scripts/icr/plan-b-13-13.js <FOLIO> recuento --clave     ⛔ con cantidades: sólo para quien decide con los tres testigos
```

**El hallazgo O8-1 — el motor repartía con lo tecleado, no con lo convertido.** La bitácora de capturas guarda dos
cantidades: `quantity` es lo que la persona **tecleó**, en la unidad que eligió («7» cajas); `quantity_native` es
eso **convertido a la unidad de Kepler** («70»), y es lo que el servicio suma en `count_1`. El motor (y el plan B,
que copió la misma lectura) usaban `quantity`. Todo lo que se tecleara en cajas se habría comparado contra Kepler
sin convertir: «7 cajas de 10» contra un Kepler de 70 se iba a recuento dirigido, con el contador marcado como
excluido, y un producto mal contado podía darse por bueno si el número tecleado coincidía por casualidad.

- **Por qué no se vio antes.** El simulador de piso nunca tecleó en cajas: en todos sus pisos las dos columnas
  valían lo mismo. La prueba de paridad del plan B (script contra motor) pasó a la primera porque **los dos
  estaban mal igual**. El segundo testigo del motor (capturas contra `count_1`) sí lo habría gritado en el piso,
  pero ninguna prueba lo ponía en esa situación.
- **Cómo se vio.** La aceptación de este objetivo pedía correr el script sobre el folio real de Yurécuaro y explicar
  cada renglón que cambiara de cajón. Cambiaron 117 de 2,319; 103 no tenían ninguna de las causas previstas. En los
  103, el total guardado por el servicio era la suma de `quantity_native`. En ese folio, 226 renglones tienen al
  menos una captura tecleada en una unidad distinta de la de Kepler.
- **Qué se cambió.** El motor lee `quantity_native` (`trece-mas-trece/entradas-de-la-base.ts`); el plan B, igual.
  El simulador aprendió a teclear en cajas declarando las piezas por caja (`enCajasDe`), por el servicio real.
  `bitacora-de-la-base.ts`, que tenía la misma lectura y **no tiene quien lo use**, se corrigió también; queda
  como candidato a retirarse.
- **De rojo a verde.** El mismo piso (K3, la misma semilla) en piezas y en cajas de 2: antes del arreglo, en cajas
  el motor abría 212 tareas contra 122 y el segundo testigo señalaba 36 renglones; después, las mismas 122 tareas,
  los mismos veredictos, la misma acta y los mismos números finales.
- **Una captura sin equivalencia** (se tecleó una unidad de la que nadie sabe cuántas piezas trae) entra con el
  número tal como se tecleó, que es lo que el servicio tiene en `count_1`, y **se declara**, en el motor y en el
  script. Casi siempre saldrá a recuento porque no coincide con Kepler. Si coincidiera por casualidad, se daría por
  buena: es un límite declarado (D-O8-1). En Yurécuaro hay 11 capturas así. La pantalla «Contar» ofrece ese camino
  a propósito («Otra unidad…»: se cuenta en esa unidad sin saber cuántas piezas trae), así que el 8 habrá capturas
  así, y cada una suma un recuento.

**La aceptación: Yurécuaro contra el resultado conocido.** El folio de Yurécuaro, en producción y en sólo lectura,
contra el reparto que publicó el anexo de fiabilidad (2,319 renglones):

| Cajón | Resultado conocido | Plan B antes del arreglo | Plan B después |
|---|---:|---:|---:|
| Aceptados | 1,114 | 1,006 | 1,103 |
| Por recontar | 449 | 543 | 446 |
| Sobrantes por verificar | 46 | 46 | 46 |
| Por buscar | 464 | 468 | 468 |
| Pasan a cero solos | 246 | 256 | 256 |

Después del arreglo, 2,305 renglones caen en el mismo cajón y 14 cambian, todos con causa:

- **4** son un cero tecleado contra un Kepler positivo: hoy se **buscan** (hallazgo del modelo); el cálculo viejo
  los mandaba a recontar o los aceptaba. Era una de las tres causas previstas.
- **10** sólo cambian de **nombre**: cero contado contra un Kepler en cero o negativo. El cálculo viejo los llamaba
  «aceptados» y el método los llama «pasan a cero solos». Ninguno pide trabajo. **Esta causa no estaba prevista en
  el diseño**; se declara aquí.
- Las otras dos causas previstas no aparecieron: la tolerancia simétrica no movió ningún renglón, y la suma de las
  capturas vivas dio el `count_1` guardado en **2,319 de 2,319** renglones. Ese último dato es, además, la primera
  vez que el pliegue de «deshacer» y «reemplazar» se compara contra un folio real completo.

**Mediciones** (base de prueba local, verificada por su identificador):

- Plan B: 66 pruebas verdes (22 sin base, 44 con base). En 20 pisos terminados, 9 detenidos a medio contar
  y 6 tecleados en cajas, las cuatro listas del script son las tareas vivas del motor, con sus excluidos.
- Mutaciones del script (se tuerce una regla a la vez y las pruebas tienen que verla): **28 de 28 vistas**. En la
  pasada completa se vieron 23. Las otras cinco destaparon cuatro huecos de prueba, cada uno cerrado con su prueba
  (la frontera exacta de 26 renglones; el nivel declarado vacío que ya tenía capturas; la semilla dada por
  argumento, en la muestra; la captura con un nivel de fuera del croquis), y un defecto del instrumento de
  mutaciones, que contaba como «no vista» una mutación que revienta el armado de los pisos. Esa última (buscar el
  folio sólo por número) se ve así: revienta el armado, no una aserción.
- Mutaciones del motor, para el hallazgo: **2 de 2 vistas**. Repartir con lo tecleado lo ven la prueba directa del
  reconciliador, el piso en cajas del simulador y los pisos en cajas del plan B. No declarar la captura sin
  equivalencia lo ve la prueba del reconciliador.
- La suite completa del inventario después de tocar el motor: 1,188 pruebas, 1,173 verdes y **15 rojas, las mismas
  15 declaradas** en la deuda de la compuerta antes de este objetivo (ninguna nueva, ninguna menos). Antes de O8
  eran 1,120 con las mismas 15. Después de esa corrida se agregaron 2 pruebas sin base.
- Tipos, en la carpeta del 13+13 con la configuración de pruebas: 0 errores (había 1, de un spec de este objetivo).
  El resto de la librería trae errores de tipos en pruebas de otros módulos, que no se tocaron ni se contaron antes.
- La compuerta de las pruebas del inventario (`scripts/check-pruebas-del-inventario.js`), con todo lo anterior ya
  puesto: 1,190 pruebas, 1,175 verdes, 15 rojas, 0 saltadas, 15 declaradas como deuda. Pasa.

**Lo que NO se hizo, o no se midió** (regla 11):

- De los nueve scripts que pide O8 se construyeron **cuatro**, los que son plan B de los pasos 3 a 6. Los cinco de
  vigilancia (caja contra pieza, anaqueles que repiten a otro, niveles declarados vacíos, rechazos y «0 por subir»)
  y el de exactitud **no se construyeron**. O9 lo tiene que decir pieza por pieza.
  *(Después de escribir esto se construyeron tres de los cinco de vigilancia: ver «O8 · La vigilancia», más abajo.)*
- El script **no recibe** los recuentos hechos en papel, **no decide** con los tres testigos, **no aplica** los
  recuentos que el sistema sí registró (cada renglón dice cómo va su tarea) y **no hace** el escalamiento ni el
  anaquel con dos errores.
- La **segunda ronda** de la muestra no tiene paridad contra el motor: sólo se probó que no repite renglones de la
  primera.
- El reparto «al último cierre», con anaqueles todavía abiertos, se comparó contra el motor en **9 pisos**
  detenidos a medio contar. No se probó con el folio real a medio contar.
- En producción, hoy, el script no puede comparar contra tareas del sistema ni usar la semilla del folio: la
  migración del método no está aplicada. Lo dice en su salida. La muestra de Yurécuaro se sorteó con una semilla
  dada por argumento, sólo para ejercer el camino.
- El script coincidió con el motor desde la primera corrida con base; los rojos de esa etapa fueron de las pruebas,
  no del script. Por eso la confianza sale de los controles, de las mutaciones y de Yurécuaro, no de un «rojo a
  verde» del script.
- El arreglo del motor se probó con cajas de factor **declarado por quien cuenta**. La unidad con factor
  **verificado del catálogo** y la **captura mixta** escriben la misma columna, pero no se ejercieron en el simulador.
- Después de corregir el motor **no se volvió a correr** el catálogo completo (385 escenarios) ni el piso de tamaño
  La Piedad: con las demás pruebas corrió la parte «siempre». El cambio sólo se nota cuando lo tecleado y lo
  convertido difieren, y eso el catálogo nunca lo hace.
  *(Se volvieron a correr el mismo día, con el arreglo puesto: el catálogo, 384 de 385 escenarios en verde o con su
  defecto declarado —las 3 pruebas rojas son la deuda de O7-1 y O7-2, y la repetición de Yurécuaro de tamaño real no
  se corrió—; y el piso tamaño La Piedad (K5), en verde.)*
- La pantalla «Contar» no se tocó, y nada de esto se ha visto en un teléfono.

**Decisión que espera a Edgar:**

- **D-O8-1.** Una captura sin equivalencia de unidad entra hoy al reparto con el número tecleado y se declara.
  ¿Debe forzar siempre un recuento, aunque el número coincida con Kepler? Recomendación: sí, pero después del 8;
  para el 8, el supervisor revisa las que el motor y el script declaran (en Yurécuaro fueron 11 de 2,093).

### O9 · La tabla pieza por pieza — propuesta, espera la firma de Edgar

**Qué es.** Para cada pieza del flujo de §2: con qué evidencia se cuenta, qué no se midió, qué plan B tiene si no
pasa el ensayo del lunes 7, y qué se propone. La decisión final de cada pieza se toma **al terminar el ensayo**
(O14: «sigue» o «se apaga»). Esta tabla es el punto de partida para esa decisión, no la decisión.

**Cómo leerla.** «Sistema» quiere decir: la pieza va el 8 en el sistema si pasa el ensayo. «Plan B listo» quiere
decir que, si no pasa, hay una lista de sólo lectura con la que se hace ese paso con gente
(`database/scripts/icr/plan-b-13-13.js`, §10 «O8 · hecho en local»). «Sin plan B» quiere decir que no hay
herramienta de reemplazo construida: si la pieza falla, se hace a mano y así se declara.

| Paso | Pieza | Evidencia medida (todo en la base de prueba local) | Lo que NO se midió | Si falla el ensayo | Propuesta |
|---|---|---|---|---|---|
| 0 | Abrir el folio como 13+13 y armar el equipo | El cuerpo exacto que manda la pantalla abre un folio contra la base (O6·C3). El simulador abre y arma equipo por los servicios reales en los 385 escenarios. La misma persona como contador y recontador se frena (F-27) | La pantalla en un navegador real. Que cada persona tenga su cuenta y su permiso en producción (O12) | **Sin plan B.** Sin folio 13+13 no hay 13+13 en el sistema. Es lo primero que prueba el ensayo | Sistema |
| 1 | Conteo: la cola de anaqueles, captura por nivel, vacíos confirmados, cierre con 0 por subir | Diez arreglos, cada uno de rojo a verde, y 103 mutaciones del teléfono vistas (O5). El servicio frena la captura en anaquel ajeno, el cierre con un nivel sin declarar y el reenvío (F-13, F-14, F-09). Tecleando en cajas, el reparto es el mismo que en piezas (O8-1) | El teléfono real, sin red y con dos personas a la vez. Qué hace la pantalla del dueño cuando la cola le dio su nivel vacío a otra persona (O7-4). La unidad con factor del catálogo y la captura mixta en el simulador | **Sin plan B:** el conteo es la fuente de todo lo demás. Dos defectos del servidor siguen abiertos con su instrucción de piso (O7-1 captura tardía, O7-2 recaptura; D-O7-1) | Sistema |
| 2 | Reparto al cerrar cada anaquel | El motor contra el modelo en 385 escenarios (O7). Un segundo cálculo independiente (el plan B) da las mismas listas en 35 pisos, y sobre el folio real de Yurécuaro explica 2,319 de 2,319 renglones (O8). El defecto de la unidad (O8-1) quedó corregido y con prueba | En producción: la migración del método no está aplicada | **Plan B listo:** `resumen` y las cuatro listas | Sistema |
| 3 | Recuento dirigido y tercer conteo | La cola ciega, quién no puede recontar y el tercer conteo, por los servicios reales (O6·C2, K2, F-01, F-20). La tarea dice dónde se anotó y dónde lo vio un barrido (O7-10, arreglado) | La pantalla «Recontar» en un teléfono real. **No cubre:** si el supervisor se equivoca en el tercer conteo, su número queda (F-23) | **Plan B listo:** lista `recuento`, y la clave para quien decide. ⚠️ Un recuento hecho en papel no entra al sistema: la condición 2 del acta no se cumple ahí y firmar pasa a ser decisión de Edgar (D-F13) | Sistema |
| 4 | Muestra 13+13 y escalamiento | 13 renglones por contador, de otra persona; un error pide 13 más y dos escalan (K1, K3, K4). El sorteo se repite con la misma semilla en dos bases | Un error de quien recuenta escala a un buen contador (O7-3, D-O7-2). La segunda ronda del plan B no tiene paridad contra el motor | **Plan B a medias:** lista `muestra`, rondas 1 y 2. El escalamiento y el anaquel con dos errores se llevan a mano: no se construyeron | Sistema |
| 5 | Barrido | 1 de cada 10 anaqueles cerrados, sorteado, con quién no puede barrerlo (K1, O7-7) | Lo que el barrido ve y no es renglón del folio hoy no se da de alta (F-04, deuda de C2) | **Plan B listo:** lista `barrido` | Sistema |
| 6 | Búsqueda | Lo que Kepler tiene y nadie anotó se busca, y sólo pasa a cero con su búsqueda hecha (F-03, F-10, F-11, regla 2) | **No cubre:** quien busca dice «no está» y sí está (F-22); sólo el barrido lo ve | **Plan B listo:** lista `busqueda`, que sólo sale con todos los anaqueles cerrados | Sistema |
| 7 | Alto temprano | La pausa se escribe cuando 4 de los primeros 5 escalan (K4) | Medido: cuando la pausa llega ya no queda ningún anaquel por asignar, así que no pausa nada (D-O4-1) | **Sin plan B.** El capitán mira los veredictos en el panel y detiene la entrega de anaqueles de palabra | No depender de esta pieza el 8. La decide D-O4-1 |
| 8 | Acta: las cinco condiciones y la exactitud con su límite inferior | El acta no dice «cumple» con una condición sin medir; ocho roturas de la base cambian el veredicto, cada una por su causa (O4). La exactitud coincide con la cuenta a mano (K1) | Un renglón del acta se lee mal: dice «0 tareas pendientes» con muestra y barrido pendientes (O7-8). El guion de exactitud independiente **no se construyó** | **Sin plan B.** Si falla, la exactitud se calcula a mano con la clave del plan B, y eso no es un acta del sistema (D-F13) | Sistema |
| — | Panel del supervisor | Quién tiene qué anaquel, escalados y avance; el supervisor del folio no ve el teórico (O6·C3) | Lo que enseña a media jornada, con cosas todavía tomadas | **Plan B listo:** `resumen` cada hora: cuántos hay en cada lista y qué contadores terminaron | Sistema |
| — | Vigilancia de las ocho reglas, cada hora | El motor compara lo que reconstruye contra el `count_1` del servicio y lo escribe en el registro del servidor. El simulador revisa las ocho reglas al final de cada escenario | De los cinco guiones de vigilancia de O8 hay **tres** (caja contra pieza, anaqueles que repiten a otro, niveles vacíos por persona): dan pistas, no veredictos, y sus umbrales se calibraron con un solo folio (§10 «O8 · La vigilancia»). Rechazos y «0 por subir» **no se construyeron**. El aviso del registro no tiene destinatario | **Herramienta parcial.** El capitán corre cada hora el `resumen` del plan B y el de la vigilancia (`vigilancia-13-13.js`), lee lo «DECLARADO» y manda a mirar lo que señalen | Decir el hueco en el protocolo (O13) |

**Lo que esta tabla no puede decir, y decide el ensayo:**

- **Nada se ha visto en un teléfono real.** Toda la evidencia es de pruebas con los servicios reales contra una
  base de prueba local, y de pruebas de la lógica de las pantallas. Sin validación visual.
- **Nada está en producción.** La entrega (O10) espera el «empújalo» de Edgar; después van el CI, la migración
  del método, soltar y repartir permisos.
- **Dos personas a la vez** sobre el mismo anaquel o la misma tarea no se ejercieron (el simulador hace una
  acción a la vez), ni los permisos y las políticas de fila en el catálogo de escenarios.
- **La carga de recuento** del día depende de cuánto se teclee mal y de cuántos recontadores haya (§8). Con el
  defecto de la unidad sin corregir habría sido mucho mayor: en el folio de Yurécuaro mandaba a recontar 97
  productos de más.

**Lo que Edgar firma aquí:** que estas son las piezas, que la propuesta de cada una es la de la última columna, y
que las cuatro piezas «sin plan B» (abrir, conteo, alto temprano y acta) y el hueco de vigilancia se aceptan como
están para el ensayo. Las decisiones abiertas que tocan esta tabla: D-O4-1, D-O7-1, D-O7-2, D-O8-1 y D-F13.

**Firma:** ______________________ (Edgar) · fecha: ____________

### O13 · El protocolo del día — borrador, lo revisa Edgar

Una página para el capitán del folio y los supervisores. Lo que va en blanco lo llena Edgar (§8).

**Quién es quién el 8**

| Papel | Nombre | Cómo se le localiza |
|---|---|---|
| Capitán del folio | ____________ | ____________ |
| Supervisores (1 por cada 8 contadores) | ____________ | ____________ |
| Sistemas, de guardia todo el día | ____________ | ____________ |
| Quien decide un plan B y firma el acta | Edgar | ____________ |

Hora de inicio: ________ · Hora de corte de Kepler: ________ · Folio: ________

**Antes de abrir (paso 0)**

1. Cada persona entra con **su** cuenta, en **su** teléfono, y llega a su pantalla («Contar» o «Recontar»). Un teléfono, una persona: no se presta un teléfono con capturas por subir.
2. Carteles puestos en cada anaquel. Wifi medido en el piso. Teléfonos cargados.
3. A cada contador se le dice, de palabra: escanea siempre el cartel del anaquel; cuenta nivel por nivel; si cuentas en cajas o paquetes, **elige esa unidad en la pantalla**; nunca teclees cajas como si fueran piezas. Si la pantalla no sabe cuántas piezas trae esa caja, el producto saldrá a recuento: es lo esperado. Antes de «Terminé», tu teléfono dice 0 por subir.

**Cada hora, en punto**

| Quién | Qué mira | Si ve esto | Hace esto |
|---|---|---|---|
| Supervisor | Su panel: quién tiene qué anaquel y desde cuándo | Un anaquel tomado hace mucho y sin avance | Va con la persona. Si se fue, **suelta** el anaquel para que otro lo termine. Quien lo retoma **no vuelve a contar** los niveles marcados «contado» |
| Supervisor | Los códigos «sin nombre» | Hay alguno | Lo nombra pronto, con los teléfonos encendidos. Si un teléfono enseña «Deshacer de…», que le avisen |
| Supervisor | Las tareas de recuento tomadas | Una tarea tomada hace mucho | Va con la persona. Si se fue, suelta la tarea |
| Capitán | El resumen del plan B, desde una computadora: `node database/scripts/icr/plan-b-13-13.js <FOLIO>` | La lista de recuento crece mucho más rápido que lo que se recuenta | Avisa a Edgar: hacen falta más recontadores o hay un error que se repite |
| Capitán | Lo «DECLARADO» de ese resumen | Capturas fuera del croquis, sin equivalencia de unidad o de un recontador | Las anota y manda a alguien a verlas: esas capturas no las cubre ninguna lista |
| Capitán | El resumen de la vigilancia: `node database/scripts/icr/vigilancia-13-13.js <FOLIO>`, y la lista que traiga algo (`unidad`, `repiten`, `vacios`) | Un par de anaqueles que repiten; un producto cuya diferencia cuadra con otra unidad; una persona señalada por niveles vacíos | Manda al supervisor **al anaquel**, a mirar. Son pistas: no se corrige ninguna cantidad desde la hoja, y la hoja **no se le enseña** a quien cuenta ni a quien recuenta (trae cantidades) |
| Capitán | Los veredictos de la muestra en el panel | Dos o más contadores escalados | Ver «Alto temprano», abajo |

**A quién se llama**

| Qué pasa | A quién | Qué se hace mientras |
|---|---|---|
| Un teléfono no sube sus capturas y no puede cerrar su anaquel | Sistemas | Esa persona no cambia de teléfono ni cierra sesión. Si no se resuelve, el supervisor suelta el anaquel y Sistemas guarda ese teléfono tal como está |
| Un anaquel no cierra por un código «sin nombre» | Supervisor | Lo nombra; la persona vuelve a tocar «Terminé» |
| «Terminé» contesta que un nivel es de otra persona | Supervisor | La cola le dio ese nivel a quien ayuda. La persona vuelve a abrir su anaquel y cierra con los niveles que le quedan |
| La pantalla «Recontar» no da tareas, o da algo que no tiene sentido | Capitán, y él a Sistemas | El capitán saca la lista del plan B de ese paso y la reparte en papel |
| Quien hace tercer conteo necesita ver la existencia de un producto | Nadie | **No abre las pantallas de existencia** durante el inventario: quien recuenta no ve Kepler |

**Si se cae el sistema o la red**

- **Se cae la red del piso y el sistema sigue arriba.** Se sigue contando: el teléfono guarda las capturas. **Nadie cierra sesión ni cambia de teléfono.** Los anaqueles no cierran hasta que vuelva la red y el teléfono diga 0 por subir. El supervisor anota la hora.
- **Se cae el sistema.** Se detiene la entrega de anaqueles nuevos. Cada quien termina de contar el nivel en que está y espera. Sistemas avisa cuándo volvió. Al volver, cada teléfono sube lo suyo antes de «Terminé».
- **El sistema está arriba pero una pieza del recuento no sirve** (reparto, recuento dirigido, muestra, barrido o búsqueda). Ese paso se hace con su lista del plan B, impresa, y gente: `recuento`, `muestra`, `barrido` o `busqueda` (la búsqueda sólo sale con todos los anaqueles cerrados). La lista dice quién **no** puede recontar cada renglón. El número recontado se anota en la hoja. La clave con cantidades (`--clave`) sólo la ve quien decide. ⚠️ Lo que se recuenta en papel no entra al sistema: el acta del sistema no se puede firmar sola, y esa firma es de Edgar.
- **No se suelta nada a producción el 8.** Un arreglo de programa ese día no es una opción.

**Alto temprano**

Aplica si **4 de los primeros 5 contadores** que reciben veredicto salen escalados. El capitán detiene 15 minutos la entrega de anaqueles nuevos, **de palabra** —medido en el simulador, la pausa del sistema llega cuando ya no queda anaquel por asignar—, junta a los contadores y repasa los tres errores más frecuentes. Los recuentos no se detienen. Un escalado puede venir de un error de quien recuenta: el supervisor lo mira antes de mandar a recontar todo lo de esa persona.

**Al final**

El acta se firma sólo con sus cinco condiciones cumplidas y medidas. Si alguna no se cumple, no se fuerza: se le lleva a Edgar con el motivo. El ajuste en Kepler **no** es el 8.

**Lo que este protocolo no cubre** (declarado): no hay guion para los rechazos ni para lo que un teléfono tiene por subir; las tres listas de vigilancia que sí hay (unidad, anaqueles que repiten, niveles vacíos) son pistas con umbrales calibrados en un solo folio; el aviso que el servidor escribe cuando sus dos cuentas no cuadran no le llega a nadie; y nada de esta página se ha ensayado todavía con gente. El ensayo del lunes 7 la corrige.

### O11 · La Piedad lista — lo que se puede medir desde el sistema

Medido el 2026-12-06 en producción, en sólo lectura. Esto cubre la mitad de O11 que vive en la base (el croquis y
el punto de partida de Kepler). La otra mitad es física y la firma el encargado: carteles, wifi, teléfonos y
lectores. **De esa mitad no hay ninguna medición.**

**El croquis que el folio va a usar**

| Qué | Medido |
|---|---:|
| Niveles activos (cada uno es una etiqueta que se escanea) | 317 |
| Anaqueles (el folio reparte y cierra por anaquel) | 66 |
| Pasillos de tienda | 7 (A a G) |
| Anaqueles de bodega | 1, con un solo nivel |
| Niveles sin anaquel, o dados de baja | 0 |
| Códigos de nivel repetidos | 0 |
| Códigos que no siguen la regla zona + pasillo + anaquel + nivel | 0 |

El croquis se capturó el 2026-12-04, casi todo en dos horas y por una sola persona. No tiene cambios desde ese día.
Es más grande que el piso con el que se ensayó en el simulador (60 anaqueles): 66.

**Lo que el encargado tiene que confirmar parado frente al anaquel.** El sistema no puede saber si un hueco en la
numeración es un anaquel que no existe o uno que faltó capturar. Lo que no esté en el croquis **no se puede
contar**: no tiene etiqueta que escanear y ningún paso del método lo echa de menos.

| Dónde | Lo que se ve en el croquis | La pregunta |
|---|---|---|
| Pasillo D | Hay anaqueles del 1 al 14, sin el 11 ni el 13 | ¿Existen el 11 y el 13? |
| Pasillo F | Del 1 al 6 están todos; del 7 al 26 sólo los pares (faltan diez) | ¿Los nones no existen, o faltó capturarlos? |
| Anaquel F16 | Tiene los niveles 1, 2, 3 y 5 | ¿Existe el nivel 4? |
| Anaqueles F12, F26 y G01 | Un solo nivel cada uno | ¿Son anaqueles de un nivel, o cabeceras o exhibidores dados de alta como anaquel? |
| Pasillo G | Un solo anaquel, de un solo nivel | ¿Es un pasillo? |
| Anaquel F08 | Dos niveles | ¿Correcto? |
| Anaqueles E01, E03, E04 y F01 | Ocho niveles cada uno (lo normal son cinco) | ¿Correcto? |
| Bodega | **Toda la bodega es un anaquel con un nivel** | Ver abajo |

**La bodega es una sola ubicación.** Quien cuente la bodega anota todo en un nivel. El método funciona así, pero
pierde tres cosas ahí: el cierre por niveles no detecta un tramo sin contar, el recuento dirigido manda a «la
bodega» sin decir dónde, y el barrido de la bodega es volver a recorrerla entera. Si la bodega es grande, conviene
partirla en ubicaciones antes del 8. Es decisión del encargado y de Edgar; partirla es capturar etiquetas, no
programar.

**Cinco niveles no tienen tipo de ubicación** (el de bodega y cuatro del pasillo D). No estorba: el método sólo
pide que el nivel esté activo y no dado de baja (`niveles-del-rack.ts`). Se anota para que nadie lo lea después
como un defecto del conteo.

**El punto de partida de Kepler**

| Qué | La Piedad Abastos | Yurécuaro (referencia) |
|---|---:|---:|
| Renglones del libro con existencia distinta de cero | 3,198 | 1,642 |
| De ellos, con existencia negativa | 361 | 47 |

El libro es casi el doble que el de Yurécuaro y trae más de siete veces sus negativos. Un negativo que nadie anota
al contar no sale a búsqueda: pasa a cero solo. Los que sí se anotan salen a recuento o a verificación de sobrante.
El simulador se ensayó con 2,500 productos; aquí hay 3,198 renglones de libro, más lo que aparezca sin estar en el
libro.

La sucursal tiene cuatro folios anteriores, todos cancelados en junio. No hay ningún folio abierto.

**Lo que NO se midió** (regla 11):

- Nada físico: carteles impresos y pegados, cobertura de wifi en cada pasillo y en la bodega, teléfonos cargados,
  lectores que lean las etiquetas de nivel.
- Si el croquis corresponde al piso. Lo de arriba son las rarezas que se ven en los datos, no una verificación.
- Cuánto tarda en abrirse el folio con un libro de este tamaño. En el simulador, con 2,500 productos, abrió sin
  problema; con 3,198 no se ha abierto ninguno. Se ve en el simulacro (O14), que abre un folio sobre esta sucursal.
- La frescura del libro al momento del corte: depende de la hora de corte (§8), que no está decidida.

### O12 · La gente lista — lo que se puede medir desde el sistema, y la capacitación en borrador

Medido el 2026-12-06 en producción, en sólo lectura. La lista de personas la da Edgar (§8); esto dice con qué
cuentas y permisos se parte hoy, y cuánto falta.

**Las cuentas**

| Qué | Medido |
|---|---:|
| Cuentas activas de La Piedad Abastos | 11 |
| De ellas, de una persona (las otras son de un dispositivo o de un puesto compartido) | alrededor de 9 |
| De ellas, que deben cambiar su contraseña al entrar | 5 |
| Fichas de personal de la sucursal sin acceso al sistema | 62 |
| Personas asignadas al último folio de Yurécuaro, como referencia | 30 contadores y 5 supervisores |

**No alcanza con la gente que hoy tiene cuenta en la sucursal.** Yurécuaro, con la mitad del libro, asignó a 35
personas. Aquí hay unas 9 cuentas personales. O se dan de alta cuentas para el personal de la sucursal, o cuentan
personas de otras sucursales con su propia cuenta. Las dos cosas llevan tiempo y se hacen **antes** del simulacro:
el simulacro pide que cada persona entre con su cuenta y llegue a su pantalla.

⛔ Regla del método: **una persona, una cuenta**. Con una cuenta compartida, «nadie recuenta lo suyo» y «la
muestra es de cada contador» dejan de significar algo: la base no puede distinguir a dos personas que entran igual.

**Los permisos**

| Para | Qué pide el sistema | Quién lo tiene hoy |
|---|---|---|
| Contar | Estar asignado al folio como contador. No pide permiso de puesto | Nadie: se asigna al abrir el folio |
| Recontar | Estar asignado al folio como recontador. No pide permiso de puesto | Nadie: se asigna al abrir el folio |
| Abrir el folio y ver el panel del supervisor | El permiso de supervisar inventario | 5 puestos (15 cuentas, **ninguna de la sucursal**) y 8 personas a título personal (**una de la sucursal**) |
| Armar el equipo | El permiso de asignar | Los mismos puestos, 3 personas a título personal y el encargado de tienda |
| Tercer conteo | Estar asignado al folio como supervisor o recontador. No pide permiso de puesto | Nadie: se asigna al abrir el folio |
| Autorizar el ajuste del saldo (después del 8) | El permiso de reconciliar | 4 de esos puestos y 3 personas a título personal |

Dos consecuencias para el 8:

- **El encargado de la sucursal puede armar el equipo pero no abrir el folio ni ver el panel.** Si va a supervisar,
  le falta el permiso de supervisar. Es una decisión de Edgar (quién supervisa), y repartirlo es un cambio de
  permisos en producción: se hace cuando esté la lista.
- **Cinco personas van a tener que cambiar su contraseña la primera vez que entren.** Que sea en el simulacro, no
  el 8 a la hora de empezar.

La entrega del 13+13 **no creó ningún permiso nuevo**: usa los que ya existían. Lo que falta repartir es a
personas, no una clave nueva.

**La carga de recuento, estimada.** Es una proporción tomada de Yurécuaro y aplicada al libro de La Piedad. No es
una medición: Yurécuaro se contó con el método anterior y con las fallas que documenta el anexo de fiabilidad.

| | Yurécuaro (medido, 2,319 renglones) | La Piedad (estimado, 3,198 renglones de libro) |
|---|---:|---:|
| Recuentos dirigidos y sobrantes por verificar | 492 (21 %) | alrededor de 680 |
| Productos por buscar | 468 (20 %) | alrededor de 650 |
| Muestra | — | 13 renglones por contador, en la primera ronda |

Cuántos recontadores hacen falta depende de cuánto tarda una persona en un recuento, y eso **no está medido**: el
simulador mide al sistema (un par de segundos por recuento), no a la gente. Se mide en el simulacro, con reloj.

**Capacitación de una página — borrador.** Para leerla en voz alta antes de empezar. Los nombres de los botones son
los de la pantalla. **Sin validación visual:** se escribió leyendo el programa, no viendo un teléfono; el
simulacro la corrige.

> **Si cuentas** (pantalla «Contar»)
>
> 1. Entra con **tu** cuenta, en un teléfono que sólo usas tú hoy. No lo prestes y no cierres sesión hasta el final.
> 2. Toca **«Pedir anaquel»**. Ve al anaquel que te tocó.
> 3. Escanea la **etiqueta del nivel** donde vas a empezar. Cuenta ese nivel completo antes de pasar al siguiente.
> 4. Escanea un producto y escribe **cuántas hay**. Si contaste en cajas o en paquetes, **elige esa unidad** donde
>    dice «¿En qué contaste?». Nunca escribas cajas como si fueran piezas.
> 5. Si la unidad en que contaste no aparece, usa **«Otra unidad»** y escribe su nombre. Ese producto lo va a
>    recontar otra persona: es normal.
> 6. Si el código no aparece, toca **«No aparece: anotar sin nombre»** y sigue. Tu supervisor le pone nombre después.
> 7. Si te equivocaste, toca **«Deshacer»** en esa captura y vuelve a anotarla. No la «compenses» con otra.
> 8. Un nivel sin nada: el teléfono te lo va a preguntar. Contesta **«Sí, está vacío»** sólo si lo viste vacío.
> 9. Al terminar el anaquel, el teléfono tiene que decir que **no queda nada por subir**. Si no sube, no cambies de
>    teléfono: avisa a tu supervisor.
> 10. Cuenta lo que ves, no lo que crees que debería haber. Nadie te va a enseñar cuánto dice el sistema.
>
> **Si recuentas** (pantalla «Recontar»)
>
> 1. Entra con tu cuenta y toca **«Recontar»**. El teléfono te da una tarea a la vez.
> 2. Lee qué te pide: contar un producto **en toda la sucursal**, contarlo **sólo en un nivel**, **buscarlo**, o
>    **anotar todo lo que veas** en un anaquel.
> 3. Escribe el número **en la unidad que dice la pantalla**. Si no hay nada, escribe 0.
> 4. No preguntes cuánto contó la otra persona ni abras las pantallas de existencia. Tu número vale porque no viste
>    el de nadie.
> 5. Si no puedes hacer una tarea, suéltala para que la tome otro; no la dejes tomada.

**Lo que NO se midió** (regla 11): si las personas que van a contar saben usar la pantalla; cuánto tarda una persona
en contar un anaquel o en hacer un recuento; si las cuentas que deben cambiar contraseña pueden entrar; y la
lista misma, que no existe todavía.

### RC · El recuento completo de quien contó poco lo ordena el supervisor — hecho en local

**El pedido (Edgar, 2026-12-07):** «consideremos opcional el que si contó menos de tantos renglones se recuente todo.
Es decisión del supervisor». Al preguntarle el alcance contestó **persona por persona**.

**Cómo queda:**

- Un folio 13+13 **nuevo** nace con `method_params.version = 2` y `recuento_completo_automatico: 0`. Quien contó 26
  renglones o menos recibe la muestra normal (13, o todos los suyos si contó menos de 13).
- En el panel, junto a cada contador que lo admite, el supervisor del folio ve «contó N renglones · Recontar todo lo
  suyo». Pide confirmar. Al ordenarlo se cancela lo vivo de su muestra y nacen las tareas de recuento completo de lo que
  todavía no tiene segundo conteo.
- La orden queda en la base: `full_recount_ordered_by` y `full_recount_ordered_at` en la asignación de ese contador
  (migración `20261207174528`). El motor la repite como cualquier otra acción, y el plan B la lee igual.
- Lo admite quien **ya terminó**, contó 26 renglones o menos, no está escalado ni se le recuenta ya todo, y tiene algo
  sin segundo conteo. El servidor rechaza cada otro caso con su código y su motivo.
- **Un folio abierto antes** (versión 1, sin la clave) se lee con la regla vieja: automático. El folio del 8 sigue igual.

**Lo que también se arregló:** con 13 renglones o menos y un error en la primera ronda, la segunda ronda no tiene de
dónde sortear. La muestra se quedaba en curso para siempre y la condición 4 del acta nunca se medía. Ahora resuelve
**aprobado**: todo lo suyo ya tiene segundo conteo.

**Pruebas:** el modelo (44), el plan B en unidad, una prueba nueva contra la base (6: parámetros, muestra, rechazos 403,
409 y 400, la orden escrita y repetida, la paridad con el plan B y el folio viejo) y el panel (7 nuevas). Cada una con su
negativa en rojo: sin la entrada de la orden en la repetición, sin el candado del supervisor, sin el corte del folio
automático en el panel.

**Lo que no se midió:** la pantalla no se vio en un teléfono (**sin validación visual**). Nada de esto está empujado ni
en producción.

**Deuda con nombre:**

- **[ICR.13+13.RC.2]** El simulador, el catálogo y los recorridos de la cola, del reconciliador y del recuento se
  escribieron con la regla automática. Corren con ella a propósito (abren su folio con
  `recuento_completo_automatico: 1`). Hay que pasar sus respuestas a la regla nueva.
- **[ICR.13+13.RC.3]** La llave de una tarea de muestra es `muestra|renglón`, sin la persona. Si dos personas
  contaron el mismo renglón y a las dos les toca en su muestra, la base guarda una sola tarea; la segunda nace hasta que
  la primera se hace. Converge, pero en ese momento el plan B lista dos y el motor una. Sólo pasa con el defecto O7-2
  (el servidor acepta recapturar un nivel que ya contó otra persona). Con la regla vieja casi no se veía, porque los
  pisos chicos iban a recuento completo. Lo destapó la regla nueva en el escenario F-17.

### F · La firma del acta — hecha en local

**La decisión (D-FIRMA, Edgar, 2026-12-08):** el acta la firma **el capitán del folio o Dirección**; una sola firma
basta, y se firma con la sesión, sin volver a pedir la contraseña. ⚠️ No es D-F13 (abrir un folio real con defectos
abiertos pide la firma de Edgar): este documento llamaba D-F13 a las dos cosas, y §3 y §10 · O6 · C3 ya están
corregidos.

**Cómo queda:**

- **Servidor:** `POST :id/trece/acta/firmar`. La ruta abre a `SUPERVISAR` o a la clave nueva
  `COMMERCIAL_INVENTORY_FIRMAR_ACTA`; adentro sólo firma el capitán del folio (`captain_user_id`) o quien tiene la
  clave. Con el folio bloqueado (candado del 13+13 y la fila), el acta se **recalcula desde la base**: lo que la pantalla
  tenía no cuenta. Si el motor no está al día, 409 `MOTOR_NO_AL_DIA`; si el acta no cumple, 409 `ACTA_NO_CUMPLE`
  con las condiciones que faltan; si ya está firmada, 409 `ACTA_YA_FIRMADA`; si no es capitán ni Dirección, 403
  `NO_PUEDE_FIRMAR`.
- **Lo que escribe:** el acta tal como estaba, en `inventory_count_coverage_acts` (con `como`: capitán o Dirección),
  y el folio pasa a `ready_to_reconcile`: ya no se cuenta ni se recuenta. ⛔ **No ajusta ninguna existencia**: el
  ajuste del 13+13 (O15) no existe. Un folio de prueba firmado se queda así; no pasa a `reconciled` porque el ciclo ABC
  lee los conciliados sin excluir la prueba.
- **Lo que lee:** `estado` trae `firma`: quién firmó y cuándo, o por qué quien mira todavía no puede firmar.
- **El permiso:** la clave se reparte a `direccion` (migración `20261208073136`, idempotente; no pisa un `false`
  puesto a mano, y se niega a terminar si el rol no queda con la clave).
- **El panel:** «Firmar el acta» pide confirmar («se cierra el conteo: ya no se aceptan capturas ni recuentos. No
  cambia la existencia»). Firmada, dice quién y cuándo, y que el ajuste en Kepler todavía no está en la Suite. Quien
  entra sólo con la clave ve el acta y la firma; no el tablero, la reserva de bodega ni el teórico (esos piden
  `SUPERVISAR`). La lista de folios lo lleva al panel de un 13+13 que se cuenta o ya se firmó, y a nada más.
- **No está:** forzar la firma con motivo (§2 paso 8). Es decisión de Edgar.

**Probado:**

| Qué | Cómo |
|---|---|
| Servidor, contra base real | `firma-del-acta.it.spec.ts` (8 casos). El folio sale del simulador de piso: K2 (el acta cumple) dos veces y K3 (no cumple, por la exactitud). Quien no es capitán ni tiene la clave: 403, y `estado` le dice por qué. El capitán firma: el folio pasa a `ready_to_reconcile` y queda una sola acta. Una segunda firma: 409, también con la clave. Recontar después: 409. Dirección firma sin ser capitán. En K3, ni el capitán ni Dirección firman y el folio se sigue contando |
| La negativa | Quitar la guarda del acta: el caso K3 pasa a rojo («NO RECHAZÓ»), y vuelve a verde al devolverla |
| Pantallas | 7 casos montados nuevos en el panel (un doble toque manda una sola firma, «Todavía no», rechazo del servidor, el motivo en palabras, API vieja, Dirección sin tablero ni teórico) y 2 en la lista |
| Compuertas | Plantillas tipadas en todo el workspace, `check:pantalla` sin fallas nuevas, `lint:boundary` |

**Lo que falta, con nombre:**

- **F.1:** aplicar la migración en prod (una por una) y que Dirección vuelva a entrar: el permiso viaja en la sesión.
  Hasta entonces sólo firma el capitán.
- **F.2:** el capitán sin `SUPERVISAR` no llega al panel. Hoy el capitán se elige entre quienes supervisan; si no
  fuera así, firma Dirección.
- **F.3 (hallazgo, sin tocar):** el panel 13+13 y `inventory-supervisor-panel.logic.ts` rotulan un estado `closed` que
  el CHECK de `inventory_counts` no admite (open, counting, review, ready_to_reconcile, reconciled, cancelled). No
  llega nunca, así que no miente; es código muerto.
- **Sin validación visual.** Contra prod, NO MEDIDO.

### SIM · Lo que destapó el simulacro — arreglado en local

El simulacro en prod de la noche del 7 de diciembre (folio de prueba INV-2026-00024, cancelado al terminar) dejó siete
hallazgos de pantalla y de proceso, listados en el log del 2026-12-08. Edgar: «arreglemos entonces lo que el simulacro
destapó». Cada uno, con lo que se hizo:

| # | Lo que se vio | Qué era | Qué se hizo |
|---|---|---|---|
| A | Abrir un folio de prueba decía «congela los movimientos… ábrelo con la tienda cerrada» junto a «No congela la tienda» | Real: el texto del método no miraba si era de prueba | La línea del método sale de `lineaDelFolio(método, prueba)`: un folio de prueba dice que no congela, y el aviso de la hora de corte dice que la tienda sigue vendiendo |
| B | «Guardar equipo» no avisaba | **Falso positivo**: el aviso existe (dura 3 s) y la captura se tomó después | Nada; se declara |
| C | Quien llegó sin anaquel leía «Terminaste» sin haber contado, y «Escanea un producto» dos veces debajo | Real: la cola daba por terminado a quien nunca tuvo anaquel | La cola distingue: sin una captura ni un anaquel cerrado por esa persona, dice «No quedó anaquel ni nivel para ti: ya los tienen otras personas. Avisa a tu supervisor.» En «Contar», el campo y la instrucción se pliegan en un 13+13 cuando la cola contestó «terminado» (un error de red no pliega) |
| D | El panel decía «terminó 23:23» de quien no anotó nada | Real | `estado` trae `renglones` por contador; con 0, el panel dice «terminó sin anotar productos». Una API vieja sin el dato sigue mostrando la hora |
| E | «17 tareas pendientes» contra «Tareas que esperan 36» | Dos universos con el mismo nombre: la condición 2 cuenta los recuentos de producto; la tira, todas las tareas | La condición 2 nombra su universo: «N recuentos de producto por hacer, M productos en espera» |
| F | El folio decía que el supervisor recuenta y «Recontar» le contestaba «no eres recontador»; la pregunta decía «¿Cuántas PAQ hay?» | Real, dos defectos | Al supervisor sin terceros conteos se le dice «No hay terceros conteos pendientes. Los demás recuentos los hacen los recontadores.», y el texto del folio dice que el tercer conteo lo hace el supervisor. La unidad va en palabras y con su género: «¿Cuántos paquetes hay?», «¿Cuántas cajas hay?», «3 cajas» |
| G | Un escalado manda a recontar todo lo de esa persona encima de los dirigidos: los mismos productos, dos veces | Regla de negocio, no defecto de pantalla | **D-SIM1, espera a Edgar** (abajo) |

De paso salieron de la pantalla los textos que rompían la regla 18 de `REGLAS_DE_INTERFAZ.md`: «(regla 5)» y
«(regla 6)» en los motivos y en el aviso del teórico, «todavía no está en la Suite» (ahora «Falta el ajuste en
Kepler.») y «Este servidor todavía no firma el acta» (con una API vieja ya no se ofrece firmar, sin explicarlo).

**D-SIM1 · ¿El recuento completo de un escalado absorbe los dirigidos abiertos de esa persona?** Recomendación: **sí**.
Al escalar, los dirigidos todavía pendientes de esa persona se cancelan, porque el recuento completo los cubre, y los
ya hechos valen como recuento de ese producto. Así nadie recuenta el mismo producto dos veces y el acta no espera dos
números del mismo renglón. La alternativa, sacar del recuento completo los productos que ya tienen un dirigido, deja
el recuento completo con huecos que hay que explicar. No se programa nada sin la firma.

**Pruebas:** contra base real, `recuento13.it.spec.ts`, `enganches.it.spec.ts` y `firma-del-acta.it.spec.ts`
(50 de 50). Cada arreglo tiene su caso: quien llega sin anaquel (y el control de quien sí contó), el supervisor sin
terceros conteos, y los renglones por contador con la condición 2. En pantalla: el módulo comercial completo
(1,236 de 1,236), con los casos nuevos del panel, de la lista de folios, de «Recontar» y la conexión de «Contar»
leída de la fuente, con su prueba negativa. **Sin validación visual.**

### O8 · La vigilancia — tres listas de pistas, hechas y probadas en local

**Qué es.** Un segundo script de sólo lectura, hermano del plan B, que cubre lo que §7 deja fuera de alcance el 8 y
promete vigilar con un script: la **unidad equivocada** (caja o paquete contra pieza) y el **anaquel equivocado**
(un anaquel contado con los productos de otro). Suma una tercera lista: los **niveles declarados vacíos, por
persona**. Las tres son **pistas para mandar a alguien a mirar**; ninguna decide nada, ninguna escribe nada y
ninguna entra al acta.

**Para qué pregunta sirve cada lista:**

| Lista | La pregunta | Cuándo sale un renglón |
|---|---|---|
| `unidad` | ¿Qué productos tienen una diferencia contra Kepler que desaparece si se contó en una presentación y se guardó como otra? | Lo anotado no coincide con Kepler, y existe un par de presentaciones (la pieza, las que el folio vio y la escalera de Kepler de esa sucursal) con el que lo anotado queda a 10 % o menos de la diferencia original y a 15 % o menos de Kepler. Dice en qué presentación se habría contado, como cuál se guardó y cuánto sería |
| `repiten` | ¿Qué pares de anaqueles tienen casi los mismos productos? | Comparten 5 productos o más, y esos son la mitad o más del anaquel más chico. Dice quién contó cada uno |
| `vacios` | ¿Quién declara vacíos muchos de los niveles que trabaja? | Una fila por persona. Se **señala** a quien declaró vacíos 3 niveles o más que son el 30 % o más de los que trabajó. Cuenta aparte los niveles declarados vacíos donde esa misma persona sí anotó algo |

**Cómo se usa** (desde la raíz del repositorio; lee la base del `.env`, en una transacción de sólo lectura con
tiempo límite):

```text
node database/scripts/icr/vigilancia-13-13.js <FOLIO>                    el resumen: cuántos hay en cada lista
node database/scripts/icr/vigilancia-13-13.js <FOLIO> unidad             la lista de unidad (también: repiten, vacios)
node database/scripts/icr/vigilancia-13-13.js <FOLIO> repiten --csv      la misma lista, para abrir en hoja de cálculo
node database/scripts/icr/vigilancia-13-13.js <FOLIO> unidad --vuelta 2  sobre los recuentos (por omisión, el primer conteo)
```

⛔ **Estas hojas no son ciegas.** La de unidad trae lo anotado y Kepler: es para el capitán y el supervisor, y lo
dice en su primera línea. **No se le da a quien cuenta ni a quien recuenta.** Lo que señalan se resuelve yendo al
anaquel, o esperando al recuento que el método ya manda; no se corrige ninguna cantidad desde la hoja.

**Aceptación: sobre las capturas de Yurécuaro da lo que ya se conocía** (folio `INV-2026-00023`, leído de
producción en sólo lectura):

| Lista | Primer conteo | Segundo conteo | El hecho conocido |
|---|---|---|---|
| `repiten` | 0 pares entre 49 anaqueles | 2 pares entre 48 | **TA13 repite a TA01 al 98 %**: es el anaquel equivocado que se encontró a mano en ese inventario (G9). El control está en el primer conteo: ningún par |
| `unidad` | 14 productos de 1,609 | 16 de 1,502 | El primero de la lista es el **producto que se guardó como 19 cajas de 192 habiendo contado 19 paquetes de 6**: anotado 3,650, Kepler 125, sería 114 |
| `vacios` | 35 niveles, 13 personas, 3 señaladas | 50 niveles, 15 personas, 4 señaladas | 35 + 50 = 85, que es el total de niveles declarados vacíos en ese folio. De esta lista **no había un hecho conocido** contra qué compararla: sólo cuadra su suma |

**Hallazgos:**

| # | Qué se halló | Qué se hizo |
|---|---|---|
| V-1 | **La primera versión de `unidad` no veía el caso conocido.** Pedía que la hipótesis coincidiera con Kepler dentro de la tolerancia del método (2 % o una pieza) y sólo conocía las presentaciones que el folio había visto. El caso conocido falla las dos: lo real eran unas 114 piezas contra un Kepler de 125 (9 % de diferencia), y el paquete de 6 nunca se tecleó en ese folio: está en la escalera de Kepler | Se cambió el criterio (que la hipótesis borre casi toda la diferencia y quede cerca de Kepler) y se lee la escalera de la sucursal del folio. Rojo a verde: el caso pasó de no salir a encabezar la lista. Queda como prueba con su control: sin la presentación de 6, no sale |
| V-2 | **Un segundo par que no se conocía: TA07 y TB07 comparten el 95 % en el segundo conteo.** Mismo número de anaquel en dos pasillos | **No se investigó**: el folio está cancelado. Se anota porque es justo el error que la lista busca, y porque dice que el caso de G9 no fue el único |
| V-3 | Con cantidades chicas la tolerancia mínima de una pieza hacía pasar cualquier hipótesis (3 contra 1 «cuadraba» con una unidad de 2) | El límite del 10 % de la diferencia lo frena. Prueba con el caso y su vecino que sí debe salir |

**Cómo se probó:**

- **Sin base** (`trece-mas-trece/vigilancia.spec.ts`), 18 pruebas: los dos casos conocidos con su forma real, y por
  cada regla el caso que no debe salir y el umbral torcido que lo hace salir; el armado completo desde capturas
  (usa la cantidad convertida y no la tecleada, respeta «deshacer», lee la escalera, declara lo que no puede ver).
- **Mutaciones:** se torcieron 21 reglas del script, una por una, y las pruebas se pusieron rojas en las **21**.
  Las pruebas pasaron en verde a la primera, así que la confianza sale de aquí y de Yurécuaro. Antes de mutar, al
  revisar las pruebas contra la lista de mutaciones, se endurecieron cinco casos que no habrían visto la suya (lo
  que ya coincide, Kepler en cero, la mejor de dos hipótesis, el mínimo de productos en común y la captura
  deshecha); eso se vio por análisis, no se midió con la versión floja.
- **Con base real:** las dos corridas sobre el folio de Yurécuaro de arriba. **No hay prueba con base en el CI**
  para este script: su lectura sólo se ejerció contra producción, en sólo lectura.

**Lo que NO se hizo, o no se midió** (regla 11):

- De los cinco scripts de vigilancia que pide O8 quedan **dos sin construir**: **rechazos** y **«0 por subir»**. El
  de **exactitud** tampoco se construyó. «0 por subir» vive en cada teléfono y no en la base: desde un script no se
  puede ver.
- Los umbrales (10 %, 15 %, 5 productos, 50 %, 3 niveles, 30 %) se calibraron con **un solo folio**, el de
  Yurécuaro. En La Piedad pueden dar de más o de menos; están arriba del script y se cambian en un lugar.
- `unidad` **no ve** el error cuando Kepler también está mal por mucho, cuando el producto sólo tiene la pieza
  como presentación conocida (57 de 1,609 en Yurécuaro) ni en las capturas sin equivalencia (11). Lo dice en su
  bloque «DECLARADO».
- La escalera que usa es la **capturada** en Kepler, sin el testigo de costo que el servicio exige para convertir.
  Aquí sólo propone una hipótesis; no convierte nada.
- `repiten` **no distingue** el anaquel equivocado de dos anaqueles que de verdad tienen el mismo surtido. Por eso
  manda a mirar y no acusa. En el primer conteo de Yurécuaro no hubo ningún par, así que ahí no es ruido; en La
  Piedad no se sabe.
- De las 14 y 16 pistas de `unidad` sólo se confirmó la primera. Las demás **no se revisaron una por una**: no se
  sabe cuántas son errores de unidad y cuántas coincidencia.
- No se corrió sobre un folio del método 13+13 (no existe ninguno todavía): Yurécuaro es de dos vueltas. El script
  lee las mismas tablas en los dos métodos.

---

## Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-04 | Borrador. Nombre «Inventario 13+13», decidido por Edgar | Claude, pedido por Edgar |
| 2026-12-04 | §9 objetivos y entregables sin fechas (salvo el 8), decidido por Edgar | Claude |
| 2026-12-04 | O3 hecho en local (base de prueba, compuerta con su negativa, job del CI); O2 hecho (modelo, 8 reglas, piso simulado). §10 con la línea base y los hallazgos M1–M4 | Claude |
| 2026-12-04 | O6·C0: la estructura del 13+13 en la base (migración 20261204163437) con 18 pruebas negativas; la prueba cazó un CHECK que un NULL dejaba pasar. Pedido de Edgar: la estructura antes que el simulador | Claude |
| 2026-12-04 | O6·C1: el motor (reconciliador) y sus enganches en la cola real; modelo indexado (42.5 s → 38–68 ms, mismas decisiones); 33 pruebas nuevas con 10 mutaciones cazadas; hallazgos C1-1 a C1-6 (el montón «sin rack» no cabe en un 13+13) | Claude |
| 2026-12-04 | O6·C2: la API del recuento (siguiente, hacer, soltar, estado, teórico), cada acción por el modelo antes de escribir; 17 pruebas nuevas y 14 mutaciones cazadas; hallazgos C2-1 a C2-5 (el guard de ceguera no cubría el 13+13; el barrido perdía el segundo nivel y el testigo de la regla 7 copiaba el defecto) | Claude, pedido por Edgar («sigue con C2») |
| 2026-12-05 | O6·C3: las pantallas («Recontar», el panel del supervisor, abrir y armar equipo, la entrada en «Mi trabajo», la ayuda) y lo que necesitaron del servidor (asignar recontadores, el guard del supervisor del folio, «mis folios», la unidad de la tarea y del teórico); 100 pruebas nuevas y 41 mutaciones en rojo; hallazgos C3-4 a C3-11 (toda tarea decía «Recuento en un nivel»; la pantalla mandaba al capitán como firmante; el teórico salía sin unidad; la pausa dejaba al contador sin salida). Sin validación visual | Claude, pedido por Edgar («sigue con C3») |
| 2026-12-05 | O4: el simulador de piso (servicios reales, una base desechable por corrida, una transacción por acción, semilla). Cuatro escenarios de resultado conocido (K1 a K4) y uno de tamaño La Piedad (K5); la misma semilla da la misma huella en dos bases; 8 roturas de la base, cada una con su veredicto; 18 mutaciones de servicios (el simulador ve 15, las otras 3 las ven otras pruebas) y 10 de la pantalla. Tres defectos del producto arreglados (O4-1 a O4-3: la tarea de recuento sin clave, la tarea cancelada en la mano, la fila ordenada al azar) y dos hallazgos del método, medidos, que esperan decisión (O4-4: el alto temprano llega cuando ya no hay nada que pausar; O4-5: un producto en dos lugares, con uno brincado, se da de baja en parte). Sin validación visual | Claude, pedido por Edgar («sigue con O4») |
| 2026-12-06 | O7: el catálogo de escenarios, hecho en local. 385 escenarios en cuatro familias (35 fallas simples, 228 variantes del camino normal, 120 combinadas y 2 repeticiones de Yurécuaro), cada uno con ID y semilla: los 385 pasan o tienen su defecto declarado. De 33 fallas simples, el servicio frena 6, el método corrige 16, el acta avisa 3 y 8 no se cubren. Diez hallazgos (O7-1 a O7-10): tres son defectos del servidor, y el que dejaba un número mal (O7-10) se arregló después, en O5. La repetición de Yurécuaro de tamaño real termina con 97.5 % de los productos en su verdad y 27 de 28 contadores escalados. 30 mutaciones: la familia F ve 25 y las otras 5 tienen su razón escrita. Falta verlo en el CI; O7-1 y O7-2 esperan D-O7-1; el catálogo completo y la repetición grande no se han vuelto a correr con los arreglos de O5 | Claude, pedido por Edgar («sigue con O7») |
| 2026-12-06 | O5: los arreglos del conteo, hechos en local. Diez arreglos en el servidor y en el teléfono, cada uno de rojo a verde: en un 13+13 las puertas del método anterior contestan 409; el anaquel no cierra sin sus niveles ni con capturas por subir; la captura sólo suma; cada nivel sin captura se pregunta; el envío tiene tiempo límite; cerrar sesión no borra lo que no ha subido. Seis revisiones a ciegas y cinco rondas de arreglos sobre lo que encontraron, casi todo en «Deshacer» una captura de la que el teléfono no sabe si entró. La última ronda metió dos regresiones; la sexta revisión las mostró y se retiraron en vez de declararse. Mutaciones: servidor 20 de 20; teléfono 103 de 103 (102 en la pasada completa sobre el código final, y la que faltaba pidió una prueba nueva). El catálogo de O7, repetido con los arreglos puestos: 384 de 384, con 11 escenarios mejor y ninguno peor. Sin validación visual y sin CI; esperan decisión D-O5-1, D-O5-2 y D-O5-3 | Claude, pedido por Edgar («sigue con O5», «cierra O5 y deja el commit armado») |
| 2026-12-06 | O8: el plan B, hecho en local. Un script de sólo lectura (`database/scripts/icr/plan-b-13-13.js`) saca las listas de recuento dirigido, búsqueda, muestra y barrido sin usar el motor; son ciegas y dicen quién no puede recontar cada renglón. En 35 pisos simulados sus listas son las tareas del motor. **Al correrlo sobre el folio real de Yurécuaro encontró un defecto del motor (O8-1):** repartía con lo tecleado («7» cajas) y no con lo convertido a la unidad de Kepler («70»); la paridad no lo veía porque el script copiaba la misma lectura, y el simulador nunca tecleaba en cajas. Corregido en el motor y en el script, de rojo a verde (el mismo piso en cajas abría 212 tareas contra 122). Yurécuaro después del arreglo: 2,305 de 2,319 renglones en el mismo cajón que el resultado conocido y 14 con causa. 28 de 28 mutaciones del script y 2 de 2 del motor vistas. De los nueve scripts de O8 se construyeron cuatro; los de vigilancia y el de exactitud, no | Claude, pedido por Edgar («sigue entonces») |
| 2026-12-06 | O9 y O13, en borrador: la tabla pieza por pieza (evidencia, lo no medido, plan B y propuesta de cada paso) y el protocolo del día en una página. Las dos esperan a Edgar: la tabla, su firma; el protocolo, su revisión y los nombres | Claude |
| 2026-12-06 | O10, primera mitad: el código del 13+13 está en `main` (commit `73bc1a562`). La compuerta local frenó el primer intento por un tipo de retorno faltante en `setAssignments`; se corrigió y entró. El CI lo selló (`ci-green`): compilación y escaneo de secretos en verde, y el job nuevo «Inventario contra Postgres real» corrió por primera vez en el CI y pasó. **No verdes:** «Caja General · base real», que ya venía roja en los cinco commits anteriores de `main`; y «Lint & test», por dos errores de lint de este commit en scripts de análisis (corregidos en el commit siguiente). En ese mismo job el paso de pruebas se canceló por tiempo a los 20 minutos: 12 proyectos pasaron (entre ellos `commercial` y `api`), `whatsapp` falló por tiempo de espera en tres suites que este commit no toca (no se midió si ya fallaba antes) y las pruebas de `view` no terminaron: **NO MEDIDO en el CI**. **Falta:** aplicar la migración `20261204163437` en producción, soltar, repartir los permisos y leer `/api/health`. Producción sigue en el commit anterior. ⚠️ Mientras la migración esté pendiente, cualquier «soltar» deja el despliegue detenido | Claude, autorizado por Edgar («te autorizo») |
| 2026-12-06 | O10, segunda mitad: **el 13+13 está en producción.** La migración `20261204163437` se aplicó sola (lote 1366) y se verificó en sólo lectura: columnas y tabla nueva en su lugar, ningún CHECK sin validar, permisos iguales a los de la tabla hermana, los 20 folios existentes como `dos_vueltas`. Antes de soltar se corrió en el CI la prueba de arranque del API y del worker sobre el mismo commit (el cambio agrega servicios y controladores, y eso sólo falla al arrancar): verde. Soltado; `/api/health` sirve `a241da631` y una ruta nueva del método contesta 401 donde una inventada contesta 404. **Lo que esto NO dice:** nadie ha abierto un folio 13+13 en producción ni ha visto las pantallas en un teléfono (O14), y los permisos no se han repartido (O12): hasta entonces el módulo no está entregado. El despliegue sacó también `[LE.E1]` y `[LE.E2]`, de otra sesión, que ya estaban sellados | Claude, autorizado por Edgar («te autorizo», dos veces: empujar, y después migrar y soltar) |
| 2026-12-06 | O11, la mitad que vive en la base, medida en producción en sólo lectura: el croquis de La Piedad Abastos existe (317 niveles en 66 anaqueles) y la bodega entera es un solo nivel; ocho rarezas de numeración que el encargado confirma frente al anaquel; el libro de Kepler es casi el doble que el de Yurécuaro, con 361 negativos. Lo físico (carteles, wifi, teléfonos, lectores) **no se midió**: lo firma el encargado | Claude, pedido por Edgar («sigue») |
| 2026-12-06 | O12, lo que se ve desde el sistema, y la capacitación de una página en borrador: con las cuentas que hoy tiene la sucursal no alcanza para un equipo como el de Yurécuaro; contar y recontar se dan por asignación al folio; abrir el folio pide un permiso que ningún puesto de la sucursal trae. Carga estimada: unos 680 recuentos y 650 búsquedas. Espera a Edgar: la lista de personas, las cuentas que faltan y quién abre el folio | Claude |
| 2026-12-06 | O8, la vigilancia: un script de sólo lectura con tres listas de pistas (unidad equivocada, anaqueles que repiten a otro, niveles vacíos por persona). Sobre el folio de Yurécuaro encuentra los dos hechos conocidos (el anaquel equivocado, al 98 %, y el producto de 19 paquetes guardados como cajas); la primera versión no veía el segundo y se corrigió. Halló además un segundo par de anaqueles al 95 % que no se conocía. 18 pruebas y 21 de 21 mutaciones en rojo. La tabla O9 y el protocolo O13 se actualizaron: ya no dicen que no hay guiones. Siguen sin construir rechazos, «0 por subir» y exactitud | Claude |
| 2026-12-06 | Con el arreglo del motor de O8 puesto se volvieron a correr, en local contra la base de prueba, el catálogo completo y el piso tamaño La Piedad. Catálogo: 384 escenarios, todos pasan o tienen su defecto declarado; las 3 pruebas rojas son las de la deuda ya declarada (O7-1 y O7-2, esperan D-O7-1); la repetición de Yurécuaro de tamaño real no se corrió (pide `SIM13_Y=1`). K5 (60 anaqueles, 2,500 productos, 12 contadores): 48 de 48 pruebas en verde. Las pruebas de pantallas del teléfono que el CI no alcanzó a medir (su paso se corta a los 20 minutos) se corrieron en local: 16 de 16 archivos, 463 pruebas en verde | Claude |
| 2026-12-07 | Pedido de Edgar: pre-capturar la bodega y que la cuente gente capacitada. Escrito como [anexo](FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md), fuera del 8 (§7): zonas reservadas primero y preconteo sellado si lo justifica lo medido el 8. Cambia el diseño previo: el sello no lleva cantidad (rompería la ceguera del recuento) y la muestra de quien preconteó se hace antes de sellar. Espera D-PB1 a D-PB6 | Claude, pedido por Edgar |
| 2026-12-08 | F, hecho en local: la firma del acta (D-FIRMA, Edgar: «capitán y/o Dirección», con la sesión). `POST :id/trece/acta/firmar` recalcula el acta con el folio bloqueado, la guarda y deja el folio en `ready_to_reconcile`, sin ajustar existencias. Clave nueva `COMMERCIAL_INVENTORY_FIRMAR_ACTA` para Dirección (migración `20261208073136`). Probado contra base real con folios del simulador (8 casos, con su negativa) y en pantalla. Se separa D-FIRMA de D-F13, que el documento mezclaba | Claude, pedido por Edgar |
| 2026-12-07 | RC, hecho en local: el recuento completo de quien contó 26 renglones o menos deja de ser automático y lo ordena el supervisor del folio, persona por persona (pedido de Edgar). Los folios abiertos antes conservan la regla automática. Se arregló una muestra que se quedaba en curso para siempre (13 renglones o menos con un error). Deuda nueva: RC.2 y RC.3 | Claude, pedido por Edgar |
