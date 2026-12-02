<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — 39 KB, 334 líneas, 8 secciones.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Buscá tu tema acá y leé sólo ese tramo: `sed -n 'DESDE,HASTAp' docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_BRECHA_DECISIONES_2026-12-01.md`.
> Lo genera `npm run docs:indices` — no lo edites a mano.

| Desde | Hasta | KB | Sección |
|---:|---:|---:|---|
| 20 | 47 | 2 | ICR — Decisiones del frente rápido (M1–M59, 27-nov → 1-dic-2026) contra el plan de «cuadre a cero» |
| 48 | 61 | 2 | 0. Lo esencial en diez líneas |
| 62 | 133 | 10 | 1. Tabla de decisiones |
| 134 | 198 | 6 | 2. Veredicto de cada decisión contra el plan de cuadre a cero |
| 199 | 221 | 6 | 3. Los conflictos, en detalle, con recomendación |
| 222 | 275 | 6 | 4. El piloto de Yurécuaro según las fuentes |
| 276 | 345 | 6 | 5. Items M1–M59: estado y qué hace el plan nuevo con cada uno |
| 346 | 354 | 1 | 6. Higiene documental pendiente (para quien integre) |

<!-- INDICE-AUTO:FIN -->
# ICR — Decisiones del frente rápido (M1–M59, 27-nov → 1-dic-2026) contra el plan de «cuadre a cero»

> **Anexo de la Fase ICR · brecha contra el plan de cuadre a cero.** Análisis de sólo lectura sobre `origin/main` (commit `a60facf67`, el que corre en prod según `/api/health`), hecho por un agente analista el 2026-12-01 por encargo del PM. Insumo de la **capa 2** del [plan](FASE_ICR_PLAN_CUADRE_A_CERO.md). Lo marcado NO VERIFICADO es inferencia.

<!-- INDICE-AUTO:INICIO -->
<!-- INDICE-AUTO:FIN -->

> **Qué es.** Análisis de sólo lectura. Extrae las decisiones que Edgar (PM) y Claude tomaron en el frente
> que construyó ICR durante el piloto de Yurécuaro, y las compara con
> `docs/IMPLEMENTACION/FASES/FASE_ICR_PLAN_CUADRE_A_CERO.md` (local, sin commitear; fuente de verdad del plan nuevo).
>
> **Fuentes leídas (todas desde `origin/main` = `a60facf67`):** `docs/MODULOS/inventario-flujo-completo.md` ·
> `FASE_ICR_ANEXO_CONTEO_TRIMESTRAL_2026-11-27.md` (entero) · `FASE_ICR_ANEXO_SUPERVISOR_2026-12-01.md` ·
> `FASE_ICR_ANEXO_ANATOMIA_INVENTARIO_FISICO_KEPLER_2026-11-27.md` (§1.5, §8) · `FASE_ICR_INVENTARIO_POR_RECORRIDO.md` (§4) ·
> sección ICR del tracker (líneas 308–360) · los 68 commits con `ICR` desde el 2026-11-25 (cuerpos completos).
> Del árbol local, sólo el plan nuevo y su anexo de línea base (A1–A9).
>
> **Testigo de prod:** `GET /api/health` devolvió `commit: a60facf67` el 2026-12-01 → **todo el código de M1–M59 está
> desplegado**. Las migraciones individuales **NO VERIFICADAS** (no se tocó la base).
>
> **Convenciones:** `E#` = decisión de Edgar · `C#` = decisión de Claude · **NO VERIFICADO** = inferencia mía.
> Reglas del plan citadas como **R1…R8**:
> R1 lo no contado queda en 0 · R2 negativos entran al conteo · R3 compuerta de cobertura antes del cero ·
> R4 no se ajusta antes de investigar · R5 cada diferencia con causa · R6 separación de funciones ·
> R7 ajuste contra la foto del corte · R8 costo coherente con la unidad. Y las reglas de etapa (p. ej. «E4: un dueño por ubicación»).

---

## 0. Lo esencial en diez líneas

1. El frente rápido **comparte el esqueleto** del plan nuevo: trimestral, tienda cerrada, escalonado, conteo ciego de doble vuelta, cola de racks con dueño único, sobrante que se da de alta solo, segregación en el cierre, acuse en Kepler. La mayoría de las decisiones están **ALINEADAS**.
2. Hay **cuatro conflictos de fondo con las reglas madre**, los cuatro técnicos y ninguno requiere a Edgar para decidir la dirección (D-Z1 ya está firmada):
   - **R2:** el folio no siembra negativos (`qty_stock_units > 0 ∪ ubicados`) y la vista del ERP los aplasta a 0;
   - **R7 + R2:** el escritor a Kepler (`[ICR.K]`) calcula la diferencia contra la existencia **viva** de Kepler al escribir, **con piso en 0**;
   - **R3:** la cola de racks deja fuera, también en el folio total, los racks sin productos asignados (8 de 56 en Yurécuaro);
   - **R1:** el principio «un no-contado nunca es cero» está escrito en el código y en el flujo.
3. Tres conflictos **sí son de Edgar**: «cuentan oficinas **y la propia sucursal**» (R6) · «el libre puede **unirse** a un rack ocupado» (dueño único) · la excepción que dejó escribir en prod desde la laptop para los ensayos.
4. **Piloto:** el 1-dic fue un **ensayo** con Edgar supervisando y contando en vivo. Salieron ~36 arreglos en un día. **Ningún folio se reconcilió y nunca hubo segunda vuelta**: el porcentaje que cambia entre vueltas sigue **NO MEDIDO**.
5. **Higiene:** M13–M59 **no tienen fila en el tracker** (regla 19). El ID `ICR.M12` está **duplicado**. El plan nuevo cita `[ICR.M18]`, que **no existe** en origin.

---

## 1. Tabla de decisiones

### 1a. Decisiones de Edgar

| # | Fecha | Decisión | Cita textual (si existe) | Fuente |
|---|---|---|---|---|
| E1 | 11-27 | Sólo el trimestral (se poda el cíclico, el ABC como disparador y el modo sin congelar) | — | Acta §1 #1 · `d254b7454` |
| E2 | 11-27 | Los anaqueles estarán rotulados | — | Acta §1 #2 |
| E3 | 11-27 | Firma el ajuste a Kepler: la Suite escribe en el ERP | «nosotros vamos a escribir en Kepler lo necesario» | Acta §1 #3 · Anatomía Kepler · `1af0ac6c9` |
| E4 | 11-27 | Se cierra la sucursal para contar | — | Acta §1 #4 |
| E5 | 11-27 | Escalonadas, empezando por Yurécuaro (la más chica, como canario) | — | Acta §1 #5 |
| E6 | 11-27 | **Cuentan oficinas y la propia sucursal** | — | Acta §1 #6 |
| E7 | 11-27 | El conteo se hace desde la Suite (reafirmado después de que Claude advirtió el riesgo de la fecha) | — | Acta §1 #7 |
| E8 | 11-27 | Mostrar qué rack se está contando | — | Acta §1 #8 |
| E9 | 11-27 | Protocolo ordenado y sin duplicados: un rack tiene un solo dueño a la vez | — | Acta §1 #9, §4.1 |
| E10 | 11-27 | Prevenirse de cada error que pueda pasar | — | Acta §1 #10 |
| E11 | 11-27 | Un producto ya contado en otro rack **se avisa y se suma**, no se niega | — | Acta §1 #11, §4.3 |
| E12 | 11-27 | Regla general: **«no negarlo, sólo advertirlo»**. Única negación que queda: la misma persona no hace la 1.ª y la 2.ª vuelta (A1) | «No negarlo, sólo advertirlo» | Acta §4.4 · tracker M2 |
| E13 | 11-27 | Fin de cola: se pasa solo a la 2.ª vuelta; **el que queda libre puede unirse a un rack ocupado**; el supervisor puede liberar un rack; el historial es del rack, no de la persona | — | Acta §4.6 y bitácora |
| E14 | 11-27 | Abrir la fase por encima del cupo y luego retirar el tope de fases entero | «abrámoslo» | `b62c6bc5a`, `623db3529` |
| E15 | 11-27 | Equipo: 7 personas de oficina (2 líderes y 5 capturistas). La hoja dice «02 de diciembre» | — | Acta §6c · `943dfe325` |
| E16 | 11-27 | Excepción para simular desde la laptop contra la API de **prod**, con un proxy que sólo deja escribir en el módulo de inventario | «excepción autorizada por Edgar el 2026-11-27» | Acta §3.2e |
| E17 | 11-28 | Orden de recorrido: los racks se pegaron seguidos (no pares y nones) | «están asignados por pares y nones y los pegamos seguidos» | Acta §3.2d |
| E18 | 11-30 | El sistema asigna el rack; la persona sólo cuenta | «debemos asignar todo automáticamente para dejar lo menos posible al error humano» | `8b2e27334` [M8b] |
| E19 | 11-30 | La pantalla del contador va sin marco | «está viendo demasiada información» | `882359c2a` [M22] |
| E20 | 11-30 | Seguir optimizando contra el error humano (de ahí el aviso al cerrar un rack a medias) | «sigue buscando qué más se puede optimizar y tener menos errores humanos» | `51be8e1f7` [M20] |
| E21 | 12-01 | El universo del folio no se limita a lo que el ERP cree que hay: entran los productos ubicados aunque el ERP diga 0 | «Jamás debemos limitar los productos» | `a827b231e` [M26] |
| E22 | 12-01 | En inventarios no hay god mode (sólo `superoot`); quien cuenta un folio no ve su teórico ni lo opera | «en inventarios no existe god mode, sólo para superoot» · «muestra una interfaz que no debería ser de contador» | `20f3ef021` [M27] · `69c857085` [M28] |
| E23 | 12-01 | La ceguera se arregla de fondo, no con parches → se niega todo por omisión | «estás haciendo pequeños parches y no arreglas las cosas de profundidad» | `5783fc4e0` [M52] |
| E24 | 12-01 | Con el código roto se busca por nombre o SKU, también sin red y por palabras sueltas | «cuando el código de barras está mal no permite buscar un producto por nombre o SKU» | `ddb89b469` [M34] · `c97005454` [M39] · `314d3f155` [M48] |
| E25 | 12-01 | Poder borrar o editar un producto ya contado | «dar la opción de borrar o editar un producto que ya se contó» | `1252873ae` [M37] |
| E26 | 12-01 | Poder avanzar de fase con advertencia, diciendo qué falta y dónde | «dejemos dejar cerrar con advertencia o que decir dónde están los productos o lo que falta» | `136ff5142` [M38] |
| E27 | 12-01 | Un control para no perder lo contado | «hay que generar un control de que uno no pierda información como antes» | `2770fe6b0` [M41] |
| E28 | 12-01 | Unidades: primero «contar en cajas declarando las piezas» (M44); después «si es caja se declara en caja… por eso el selector» y «nada de parches» (M55/M56). **Quedó así: quien cuenta declara la unidad, nunca el factor** | ver cita | `107fd9422` [M44] · `653273696` [M46] · `e98a211bb` [M55/M56] |
| E29 | 12-01 | Kilos y fracciones (medio kilo) en el selector | «mismo problema con las unidades en kg, medio kilo o así; te mencioné mil veces el selector» | `24e94ec8c` [M59] |
| E30 | 12-01 | Supervisor: las discrepancias se calculan solas; «cancelar» menos a mano; **el equipo no se edita durante el conteo**; el equipo se divide solo entre supervisores | «la vista del supervisor no está bien del todo planteada…» | `80d2d51d6` [M53] · Anexo Supervisor |
| E31 | 12-01 | Que Claude diga qué debe ver el supervisor | «necesito que tú también me digas qué debe ver el supervisor» | `ed6504450` [M54] |
| E32 | 12-01 | Toda métrica sale de un análisis generado; se adopta el cuadre a cero (D-Z1) | «toda métrica la debemos de sacar de un análisis que se genere» | Plan nuevo (bitácora) · anexo de línea base |

### 1b. Decisiones de Claude (de diseño o de proceso, anunciadas)

| # | Fecha | Decisión | Fuente |
|---|---|---|---|
| C1 | 11-27 | D1: la unidad de trabajo es la ubicación en orden de recorrido, no el SKU | FASE_ICR §4 |
| C2 | 11-27 | D2: reutilizar el modelo de olas de surtido (**de hecho no se cumplió**: se construyó una cola propia, `inventory_count_rack_state`) | FASE_ICR §4 · `840192bd7` |
| C3 | 11-27 | D3: el teórico sale sólo del ODS | FASE_ICR §4 |
| C4 | 11-27 | D4: no se cuenta en pieza suelta (no hay factor). **Superada** por E28 | FASE_ICR §4 |
| C5 | 11-27 / 11-28 | D5: la ubicación se captura mientras se cuenta. Y el 11-28 (§3.2b): **detener la asignación previa producto↔rack**, porque el conteo la produce y precargarla puede romper el conteo ciego | FASE_ICR §4 · Acta §3.2b |
| C6 | 11-27 | D7 resuelto así: la captura guarda el rack (en la bitácora) y el renglón sigue siendo por producto | `db1db5829` [M3] |
| C7 | 11-27 | Umbral de recuento obligatorio; el 0 exige confirmación aparte; **no se inventa la tolerancia (es de Edgar)** | `db1db5829`, `f67b6c639` [M7] |
| C8 | 11-27 | Identidad de una captura: `(renglón, rack, persona, vuelta)`. Mismo rack y misma persona **reemplaza**; otro rack u otra persona **suma** | `db1db5829` [M3] · Acta §4.2 |
| C9 | 11-27 | Un código ambiguo **pregunta, no adivina**. Normalización: exacto primero | `db1db5829` [M10] |
| C10 | 11-27 | `[ICR.K]`: la cantidad del movimiento es la **diferencia calculada contra la existencia de Kepler al escribir, con piso en 0**; el costo se marca `costo_no_confirmado` | `1af0ac6c9` · Anatomía §1.5 · puerto `kepler-inventory-adjustment-sink.port.ts:92` (verificado en el código) |
| C11 | 11-28 / 11-30 | La cola lee el catálogo vivo con una vista derivada (`v_warehouse_racks` sobre `warehouse_bins`); el rack se identifica por su bin de nivel más bajo | Acta §3.2c · `8b2e27334` |
| C12 | 12-01 | La cola siembra **sólo los racks que tienen algo del folio**, también en el folio total: 48 de 56; **8 quedan sin que nadie pase a mirarlos** | `3b6076feb` [M24] |
| C13 | 12-01 | Universo del folio = `qty_stock_units > 0` ∪ productos ubicados. Los 1,033 que están en cero y sin ubicación quedan fuera de la lista (si aparecen, entran como sobrante) | `a827b231e` [M26] · `inventory-count.service.ts:979` (verificado) |
| C14 | 11-27 → 12-01 | **«Un no-contado nunca es cero»**: reconciliar se bloquea mientras quede un renglón sin contar. Forzar el avance mueve la fase, no el dinero, y lo que falta se resuelve uno por uno | Acta §2.1/§3.4 · `136ff5142` [M38] · flujo §Fase 2 |
| C15 | 11-30 | Al cerrar un rack, aviso «faltan N del catálogo», sin bloquear; `null` donde no hay cómo saberlo | `51be8e1f7` [M20] |
| C16 | 11-30 / 12-01 | Tope de 1,000,000 por captura, verificado **después** de convertir; tope de 10,000 por factor | [M14] · [M47] · [M44] |
| C17 | 11-30 / 12-01 | Las discrepancias se comparan solas: al avanzar de fase y por renglón al completarse. No mandan el folio a `review` | [M15] · [M53] |
| C18 | 12-01 | En una recaptura en el mismo rack, el servidor no decide si se suma: se ofrece el botón «Sumar: 12 + 8 = 20» | `7568bcd6d` [M33] |
| C19 | 12-01 | Un renglón que nace de un escaneo toma su teórico del ERP **en ese momento** (antes era 0 fijo) | `fdd32e638` [M45] |
| C20 | 12-01 | Un rack está «detenido» con 15 minutos sin capturas; el orden es por riesgo | `ed6504450` [M54] |
| C21 | 12-01 | Jerarquía del factor de caja: código > ERP `display_box_factor` (control: 17 de 17) > catálogo. Si no se sabe, la captura se guarda como se declaró y reconciliar se bloquea (`sin_equivalencia`) | `e98a211bb` [M55/M56] · `aed882edd` [M58] |
| C22 | 12-01 | La ceguera va por clase y niega por omisión; las rutas del contador se abren con `@ContadorPuede()` | `5783fc4e0` [M52] |
| C23 | 11-27 | Las llaves se reparten **por persona**, no por rol: 5 con CONTAR, 2 líderes con SUPERVISAR + ASIGNAR, y una 8.ª persona sólo con RECONCILIAR | Acta §6c |
| C24 | 11-30 | Propuesta A10: «valor en riesgo» con dos cifras (lo resuelto y lo que está en disputa, como cota). **Pendiente de Edgar** | Acta §7 A10 |
| C25 | heredado | Reconciliar escribe un ajuste **absoluto** en `commercial.stock` (tabla muerta por `[CANON.7.5]`), valúa al costo del ERP congelado al reconciliar, y el candado de congelación mira `commercial.stock_movements` (102 filas) | Acta §2.1–2.2 · `3e6e4ea62` |
| C26 | 12-01 | Límite de peticiones más alto, sólo en las rutas de escaneo | [M30] |

---

## 2. Veredicto de cada decisión contra el plan de cuadre a cero

| # | Veredicto | Por qué (regla del plan) |
|---|---|---|
| E1 | ALINEADA | El objetivo del plan es el inventario físico total trimestral |
| E2 | ALINEADA | Etapa 2: etiquetas en cada ubicación, sólo con el mapa aprobado |
| E3 | ALINEADA (el qué) | Etapa 7: «ajuste aprobado y con acuse de Kepler». El **cómo** (C10) está en conflicto |
| E4 | ALINEADA | Etapa 1: fecha con la tienda cerrada. El plan propone **domingo** (A8); el piloto fue entre semana: es ajuste de fecha, no conflicto |
| E5 | ALINEADA | Etapa 1: varias tiendas una tras otra, piloto primero |
| E6 | **EN CONFLICTO** | R6: «quien custodia la mercancía no cuenta»; en el plan, el encargado **sólo atestigua** |
| E7 | ALINEADA | Toda la fase supone la Suite |
| E8 | ALINEADA | Etapa 4: por ubicación, en recorrido |
| E9 | ALINEADA | Etapa 4: cada ubicación tiene un solo dueño a la vez |
| E10 | ALINEADA | §9: errores típicos y la etapa que los previene |
| E11 | ALINEADA | Etapa 4/5: el producto que está en varias ubicaciones se cuenta en todas |
| E12 | ALINEADA, con una acotación | Al **capturar** no se niega nada. La negación del plan está en otro lugar: R3, en el **cero** (sin acta de cobertura no se aplica). Son compatibles si «no negar» se lee sólo como regla de captura |
| E13 | **EN CONFLICTO** (en la parte de unirse) | Etapa 4: «cada ubicación tiene un solo dueño a la vez»; §9 «doble conteo». La 2.ª vuelta automática, liberar y el historial del rack sí están ALINEADOS |
| E14 | NEUTRA | Gobierno del tablero |
| E15 | ALINEADA, con un hueco | R6 se cumple con gente de oficina, pero falta la 8.ª persona (A7) y el **capitán de otra sucursal** (etapa 1) |
| E16 | **EN CONFLICTO** | §12.3 C2: «nunca la laptop contra prod». Además dejó dato sucio (INV-2026-00011; 68 renglones con teórico falso) |
| E17 | ALINEADA | Etapa 1: mapa de la tienda |
| E18 | ALINEADA | Etapa 4: dueño único, sin elegir de un menú |
| E19 | ALINEADA | §13.2 contador |
| E20 | ALINEADA | Etapa 5: la lista de «pasan a cero» empieza en el cierre de cada rack |
| E21 | ALINEADA | Etapa 4: «contar todo lo que existe»; etapa 5: lista de sobrantes |
| E22 | ALINEADA | Etapa 4: conteo ciego; R6 |
| E23 | ALINEADA | Ciego por construcción |
| E24 | **EN CONFLICTO leve** | Etapa 4: «se escanea el producto que se tiene en la mano; **nunca se elige de una lista**» |
| E25 | ALINEADA | Corregir deja rastro (R5, auditable). El plan además pide distinguir «vacío a propósito» de «borrado» |
| E26 | ALINEADA | Mueve la fase, no el dinero: R3 y R4 siguen en pie |
| E27 | ALINEADA | §13.3: «lo que no llegó» |
| E28 | ALINEADA, con un hueco | Etapa 4: «se anota lo que se ve y el sistema convierte». Pero la etapa 2 pide un factor **verificado abriendo una caja por familia**, y C21 lo toma del ERP. Ver K12 |
| E29 | ALINEADA | Etapa 2: dulce a granel con báscula |
| E30 | ALINEADA (con un matiz) | §13.2 supervisor. Matiz: «el equipo no se edita» choca con el **equipo de recuento** que pide la etapa 5 si no se declara al abrir. Ver K13 |
| E31 | ALINEADA | §13.2 |
| E32 | ALINEADA | Es el origen del plan |
| C1 | ALINEADA | Etapa 4 |
| C2 | NEUTRA (no cumplida) | ADR-056 / regla 16: dos repartidores de trabajo. La cola propia funciona; D2 quedó sin cerrar |
| C3 | ALINEADA | Una sola fuente. El filtro que la acompaña (C13) está en conflicto |
| C4 | NEUTRA (superada por E28) | — |
| C5 | NEUTRA | El plan pide **mapa de ubicaciones**, no asignación de productos. Pero la etapa 5 («recontar en todas sus ubicaciones posibles») y C15 sí la usan: la bitácora de este conteo tiene que alimentar el mapa del siguiente |
| C6 | ALINEADA | Etapa 4: «dejar dicho dónde estaba cada cosa» |
| C7 | ALINEADA | Etapa 1 «Tolerancias»: el plan ya trae la propuesta (clase A todo; B y C doble llave). Falta la firma de Edgar |
| C8 | **EN CONFLICTO** | Etapa 4: «3 cajas + 2 displays + 7 piezas». Capturar la misma pieza en otra unidad, en el mismo rack, **reemplaza**. M33 midió 3 de 61 productos en dos repisas del mismo rack |
| C9 | ALINEADA | §9: sabor o tamaño cruzado |
| C10 | **EN CONFLICTO** | R7: el ajuste es `conteo − foto del corte`; aquí se calcula contra Kepler **vivo**. R2: el **piso en 0** trata un negativo como 0 (un producto en −5 contado en 3 deja −2 en vez de 3). R8 sí se respeta: el costo se declara no confirmado |
| C11 | ALINEADA | derive-no-copy; mapa único |
| C12 | **EN CONFLICTO (crítico)** | R3 / etapa 5: «100 % de ubicaciones cerradas contra el mapa». Con cuadre a cero, un rack que nadie mira **borra mercancía real** |
| C13 | **EN CONFLICTO** | R2 y etapa 3: la foto lleva «todos los productos con existencia distinta de cero, **negativos incluidos**». `v_erp_stock_on_hand` aplasta los negativos (D-EX10: 227 celdas en Yurécuaro), y `> 0` los excluye |
| C14 | **EN CONFLICTO** (con R1), compatible con R3 | Antes del acta de cobertura, «no-contado ≠ 0» es correcto. Después del acta, R1 manda llevarlo a 0. Hoy no existe ese paso: hay que resolver uno por uno, y el flujo lo dice como regla permanente |
| C15 | ALINEADA | R3 (advierte; el corte lo hace la compuerta) |
| C16 | ALINEADA | §9: caja contada como pieza; dedazos |
| C17 | ALINEADA | R4: comparar no es ajustar |
| C18 | ALINEADA (parche de C8) | — |
| C19 | ALINEADA en intención; conflicto menor | R7: el teórico tiene que salir de la **foto del corte**, no de una lectura viva a la hora del escaneo. Con la tienda cerrada da lo mismo; con movimiento, no |
| C20 | ALINEADA | §13.2 supervisor: «ubicaciones tomadas > X min sin capturas» |
| C21 | ALINEADA parcial | R8 y etapa 2 (ver K12) |
| C22 | ALINEADA | Etapa 4: ciego |
| C23 | ALINEADA, incompleta | Etapa 7: aprobación **escalonada por monto** y captura por un **tercero**: hoy hay una sola llave de cierre |
| C24 | ALINEADA | Etapa 0 «neta y bruta juntas»; R11 del repo. Pendiente de firma |
| C25 | **EN CONFLICTO** | R7 (es absoluto y contra otro libro), R8 (valúa sin verificar la unidad: el caso de $949.25 la pieza, A1b), y el candado de congelación mira una tabla muerta |
| C26 | NEUTRA | Operación |

---

## 3. Los conflictos, en detalle, con recomendación

> Leyenda de la última columna: **Edgar** = es de negocio o de personas, o él firmó lo contrario · **Claude/PM** = técnico, cabe dentro de D-Z1 ya firmada.

| # | Conflicto | Recomendación | ¿Quién decide? |
|---|---|---|---|
| **K1** | **Los negativos no entran al folio** (C13 + D-EX10). Hay 191–794 negativos por tienda (A2) que el conteo nunca ve: un negativo que no se encuentra no pasa a 0 | **Cambiar la decisión.** La foto del corte se toma de `kdil` **sin piso**, con todo lo `≠ 0`. Los negativos son renglones del folio y entran a la lista de «sobrantes» (etapa 5) si aparecen, o a «pasan a cero» si no. Va con su antes/después (regla 15): cuántos renglones más tiene el folio | Claude/PM (D-Z1 ya firmó R2) |
| **K2** | **`[ICR.K]` escribe la diferencia contra Kepler vivo y con piso en 0** (C10). El ajuste del plan va del día +1 al +10: para entonces la tienda ya vendió, y un ajuste contra lo vivo **borra esa venta**. Además deja mal cualquier negativo | **Cambiar.** El puerto recibe `(contado, foto_del_corte)` y escribe `contado − foto` como `N-A-30`/`N-D-30`, sin piso. Aún no escribió nada en Kepler (cero escrituras), así que el cambio es barato. Se vuelve a medir la semántica de Kepler (§1.5 midió que **es** una diferencia, pero no **contra qué momento**) | **Edgar**: cambia qué número escribe la Suite en el ERP, y el ensayo y el canario los autoriza él (Anatomía §8) |
| **K3** | **La cola excluye racks sin productos asignados también en el total** (C12): en Yurécuaro, 8 de 56 nunca se entregan. Lo que haya ahí sale como faltante y, con cuadre a cero, se borra | **Cambiar.** En un folio `full`, la cola siembra **todas** las ubicaciones del mapa (más el andén, la bodega y el montón «sin rack»); el filtro queda sólo para el cíclico. La cobertura (etapa 5) se mide contra el mapa, no contra la cola | Claude/PM |
| **K4** | **«Un no-contado nunca es cero»** (C14) contra R1 | **Conservar hasta el acta de cobertura y ajustar el plan para describir la transición:** (1) antes del acta, no-contado ≠ 0, como hoy; (2) la etapa 5 arma la lista «pasan a cero» con lo no contado + lo capturado en 0 + `faltan_del_catalogo` (C15); (3) un **segundo equipo** la recuenta; (4) con el acta firmada, una acción en bloque lleva lo confirmado a 0 con la causa «pasa a cero — recontado». Hay que reescribir la regla 3 de `inventario-flujo-completo.md` y la §3.4 del acta | Claude/PM. Que la acción en bloque exija el acta es la compuerta, y no se relaja |
| **K5** | **Unirse a un rack ocupado** (E13) contra «un dueño por ubicación». Con la regla de suma, dos personas en la misma repisa **duplican** mercancía; el aviso lo mitiga, pero depende de que alguien lo lea | Unirse **parte el rack por niveles**: cada nivel (bin) tiene su dueño y la identidad de la captura baja al nivel (ver K6). Liberar y retomar se conservan tal cual | **Edgar** (lo firmó él) |
| **K6** | **Identidad `(rack, persona)` = reemplazar** (C8). Contradice «3 cajas + 2 displays + 7 piezas» y pierde el producto que está en dos repisas del mismo rack (3 de 61) | (a) Una captura puede llevar **varias líneas de unidad** en un solo acto; (b) la identidad baja a la **ubicación fina** (bin/nivel); (c) corregir pasa a ser un acto **explícito** (el «Corregir» de M37), no una consecuencia callada de volver a escanear | **Edgar**: el protocolo §4.2 «mismo rack corrige» lo acordó él |
| **K7** | **Cuentan oficinas y la sucursal** (E6) contra R6 | La gente de la sucursal **guía y atestigua** (sabe dónde está cada cosa), y entra al recuento **acompañada**, nunca como 1.º o 2.º conteo sola. Si Edgar quiere que cuente, que sea sólo en una vuelta con contraparte de oficina en la otra (la negación A1 ya impide que una persona sea su propio testigo) | **Edgar** (personas). Es la pregunta A8 del acta, todavía abierta |
| **K8** | **Buscar por nombre** (E24) contra «nunca se elige de una lista» | **Conservar y ajustar el plan:** es la excepción cuando el código es ilegible. La captura guarda **cómo se identificó** (escaneo / SKU / nombre) y las que entraron por nombre van a la **muestra dirigida** de la etapa 5 | Claude/PM (avisar a Edgar) |
| **K9** | **Ensayos desde la laptop contra prod** (E16) contra §12.3 | Los ensayos siguientes van en el stack de desarrollo, o en un almacén ficticio declarado en prod con su limpieza escrita. Limpiar lo que quedó: INV-2026-00011, INV-2026-00015/17 si fueron ensayo, y los 68 renglones con teórico falso | **Edgar** (fue su excepción) |
| **K10** | **El reconciliar heredado** (C25): ajuste absoluto en una tabla muerta, valuación sin verificar la unidad, candado sobre una tabla de 102 filas | **Reemplazar en la capa 2:** el reconciliar calcula `contado − foto`, valúa a costo **sin IVA** y sólo con costo coherente con la unidad (si no, se declara), y entrega a `[ICR.K]`. El candado de congelación deja de ser necesario con el ajuste contra la foto (R7). Revisar si el candado de «reservado por pedidos» puede frenar un cero legítimo | Claude/PM. La política de valuación la firma Edgar con las tolerancias |
| **K11** | **El teórico del renglón que nace en el conteo se lee en vivo** (C19) | Leerlo de la foto del corte. Si la foto lleva todo lo `≠ 0` (K1), este caso sólo queda para productos que de verdad están en 0 | Claude/PM |
| **K12** | **El factor de caja sale del ERP** (C21) y no de una tabla verificada en el anaquel (etapa 2). Y hay dos mediciones que no cuadran: ERP contra catálogo **coinciden en 21 de 511 (4.1 %)** (M44, M46) y **17 de 17** (M56) | Agregar la procedencia `verificado_en_anaquel` (tabla de la etapa 2) en la cima de la jerarquía. Antes, **reconciliar las dos mediciones**: lo más probable es que midan universos distintos (todo el catálogo contra los códigos de caja con factor de un almacén), **NO VERIFICADO** | Claude/PM |
| **K13** | **El equipo no se edita durante el conteo** (E30) contra el «equipo de recuento» y los relevos de la etapa 5 | Al abrir se declaran **tres** grupos: contadores, recuento y mesa de control. Lo que no se edita a media vuelta es quién es contador (por la ceguera), no quién recuenta | **Edgar** (fue su decisión, aunque el ajuste es menor) |
| K14 | **D2 (reutilizar las olas de surtido) no se cumplió**: hay una cola propia (C2) | Declararlo como deuda con nombre (ADR-056) o retirar D2 con su porqué. No bloquea | Claude/PM |

---

## 4. El piloto de Yurécuaro según las fuentes

### 4.1 Qué pasó

| Fecha | Hecho | Fuente |
|---|---|---|
| 11-27 | Acta: el módulo **nunca se usó** (7 folios, máximo 3 artículos contados, ninguna 2.ª vuelta). 2,024 artículos con existencia, 0 ubicaciones. Nadie de la sucursal tenía la llave de contar (E8) | Acta §3.1, §5.1 |
| 11-28 | Claudia Martínez da de alta **286 ubicaciones / 47 racks / 5 pasillos** entre las 09:27 y las 10:35; 184 asignaciones en A1–A4 (8.8 %). Hoy hay además **38 ubicaciones de bodega** (A5); **cuándo se dieron de alta: NO VERIFICADO** | Acta §3.2 · línea base A5 |
| 11-28 | **E10**: la cola leía `warehouse_aisles` (0 filas en Yurécuaro). El recorrido caminaba 1.88× lo necesario (pares y nones) | Acta §3.2c, §3.2d |
| 11-28 | Simulación de las dos pantallas sobre **Padre Hidalgo** (INV-2026-00011, 6 artículos): la regla reemplazar/sumar funciona; fallan S1–S6 (sin aviso, chip truncado, «Discrepancias 0» sin calcular, un dedazo de 1212) | Acta §3.2e |
| 11-30 | Se engancha la cola (M8b, 56 racks). Auditoría de diseño: **12 hallazgos, veracidad 🔴** | Acta, bitácora |
| 12-01 | **Ensayos** («ensayo», «ensayo 2») con Edgar supervisando y contando en vivo; contadores «David» y «Viviana», 4 participantes superadmin. Folio `1e688403`: 250 renglones, **192 con 1.ª vuelta, 0 con 2.ª**, racks 6 cerrados / 3 tomados / 13 libres. INV-2026-00017, folio vivo de 2 personas. **~36 arreglos (M24–M59) desplegados ese mismo día** | Anexo Supervisor §2 · commits M24–M59 · A6/A7 |
| 12-01 | Los commits hablan del conteo real como «**mañana**»: 2,143 productos × 2 vueltas = 4,286 capturas, 48 racks. → el conteo real sería el **2-dic** (la fecha A0 se resolvió por la hoja del equipo; **NO VERIFICADO**) | `c480ecf9e` [M30], `182b31668` [M29] |
| 12-01 (línea base) | 14 folios: 12 cancelados, 2 en conteo (INV-15, INV-17), **0 reconciliados** | A6 |

**Resultado hasta donde llegan las fuentes:** ningún inventario cerrado, ninguna 2.ª vuelta, ningún ajuste a Kepler. El piloto sirvió para **endurecer la captura** (contador, sin red, unidades, ceguera), no para medir el cierre.

### 4.2 Qué falló (agrupado)

- **Frontera entre piezas** (el patrón que más se repitió): dos catálogos de racks (E10, M25); un contrato del frontend con 8 de ~20 campos (el aviso existía y se tiraba, M13); la vuelta del folio contra la vuelta del rack (M8b); la rama de inventario sin `product_id` (M58); varias fuentes de unidad y sólo se consultaba una (M36, M56, M59).
- **Números que mentían:** 100 % de avance con la mitad por hacer (M23, M32); «Discrepancias 0 · $0» sin calcular (S5, M15); un teórico 0 inventado (68 renglones, 898 piezas, **signo de la diferencia invertido**, M45); factor 1 por defecto (M55); «sin subir» que nunca bajaba (M51).
- **Dedazos:** 1212 (S4); 1,000,000 CJA × 18 = 18 millones de piezas (M47).
- **Ceguera rota:** superadmin/contadores veían el teórico y podían quitarse del equipo (M27, M28); 18 de 29 rutas sin guard (M52).
- **Operación:** 429 por límite de peticiones (M30); descarga sin red que se colgaba (M40); modo oscuro ilegible (M35); el login borraba lo tecleado (M21); una migración que falló en prod (M44b); `main` roja por un generador (M42).

### 4.3 Lecciones registradas en las fuentes

- **Los defectos viven en la frontera**: cada pieza era correcta sola y ninguna prueba cruzaba (M25, M13, M58).
- **Un límite verificado antes de una conversión no limita nada** (M47).
- **Una migración no está probada hasta que se aplica** contra una base real (M44b).
- **Callar es indistinguible de «se perdió»**: la pantalla tiene que decir que el trabajo está a salvo (M41).
- **Estar dentro del viewport no es verse**: medir con `elementFromPoint` (M12 pantalla).
- **Un respaldo claro sobre un token inexistente rompe el modo oscuro en silencio** (M35).
- **Varias fuentes contestan la misma pregunta y se consultaba una** (M56, M58, M59).
- **La ceguera es del folio, no del rol, y se niega por omisión** (M52).
- **Un cero redondo se audita**: «Valor en riesgo $0» (A10).

### 4.4 Qué datos del piloto sirven como medición para el plan

| Indicador del plan (etapa 8) | Dato del piloto | Calidad |
|---|---|---|
| **Ritmo** (renglones por hora-persona) | **61.9 capturas/hora-persona** (INV-2026-00017: 27 capturas, 2 personas, 26.2 min activos). INV-00015: 1,136/h con 12 capturas en 0.6 min (es artefacto). 1.ª simulación: 113 capturas, 3 personas, una jornada (sin duración publicada). `1e688403`: 192 renglones en la 1.ª vuelta (sin tiempo) | Muestra chica; A7 ya la declara «no es un ritmo». **Inferencia, NO VERIFICADA:** a 61.9/h, 4,286 capturas ≈ 69 horas-persona, unas 14 h con 5 contadores |
| **Renglones que cambian entre vueltas** | **NO MEDIDO**: 0 segundas vueltas en toda la historia | Es el hueco que decide si la 2.ª vuelta es total o dirigida |
| Retrabajo (capturas pisadas) | **11 de 24 (46 %)** en el histórico; 3 de 61 productos en dos repisas del mismo rack | Útil como línea base de §13.2 (el plan lo cita como `[ICR.M18]`: **corregir la cita**, ese ID no existe) |
| Exactitud (primera vuelta contra teórico) | 163 de 192 renglones difieren (85 %) | ⛔ **No publicable como diferencia** (Anexo Supervisor §2): sólo sirve como cota superior antes del 2.º conteo |
| Universo / cobertura | Folio total 2,029 → **2,143** (+114 ubicados que el ERP da en 0, el 5.6 %); 56 racks, **23 sin catálogo**, **8 excluidos de la cola**; recorrido 1.88× con pares y nones | Directo para K3 y para la etapa 1 |
| Unidades | 70.5 % (1,420 de 2,016) con una sola unidad; 42 códigos de caja en el folio, sólo 3 con factor en el catálogo y 42 en el ERP; 13 de 160 sin unidad antes de M36 | Base para la tabla de presentaciones (etapa 2) |
| Códigos | 7 ambiguos (el rack desempata 2); antes de M48 el buscador por nombre fallaba **216 de 231 (93.5 %)**; 10 % sin código de barras | Muestra dirigida (K8) |
| Equipo y permisos | 7 de oficina; 1 sin cuenta; nadie de la sucursal con la llave; hace falta una 8.ª persona para el cierre | Etapa 1 (roles) |
| Vara de Kepler (sep-26) | 1,567 capturados, **610 ajustados (39 %)**, sobrantes $116,053 y faltantes $64,541 (con IVA o sin IVA: **no dicho**; regla de montos), neto +$51,512 → exactitud 61 % (= A1) | Línea base de exactitud |
| Tiempos de preparación | Alta de 286 ubicaciones por 1 persona en ~68 min (≈4.2/min); asignación producto↔rack ~6/min | Dimensiona la etapa 1 |

---

## 5. Items M1–M59: estado y qué hace el plan nuevo con cada uno

> **Estado:** para M1–M12 se da el del tracker en origin; a la derecha, lo que muestran los commits. M13–M59 **no tienen fila en el tracker**: su código está **en prod** (`a60facf67`) y casi todo lleva «sin validación visual» o «NO MEDIDO en dispositivo».
> **Propuesta:** Conserva · Mejora (se conserva y se cambia) · Reemplaza · Cierra (absorbido).

| Item | Qué | Estado | Propuesta |
|---|---|---|---|
| M1 | El contador ve su rack y su lista filtrada | ⬜ tracker · cubierto de hecho por M8b (la lista no se filtra: rompería el ciego) | **Cierra** (absorbido por M8b) |
| M2 | «No es de tu rack» pasa de rechazo a aviso | ⬜ tracker · el reparto por pasillo se retiró en M53; **NO VERIFICADO** si queda algún rechazo | Conserva; cerrar verificando |
| M3 | Bitácora con cantidad y rack; `count_N` = suma | 🧪 tracker · en prod | **Mejora** (K6: identidad por ubicación fina y varias unidades) |
| M4 | La recaptura avisa antes de pisar | ⬜ tracker · cubierto por M13 (avisa después) y M33 («Sumar») | **Mejora** (K6: corregir como acto explícito) |
| M5 | Cuántos escaneos faltan por subir | 🔨 tracker · continuado por M41, M43 y M51 en prod | Conserva |
| M6 | Mostrar la cuenta al contar en cajas | 🔨 tracker · «corregir el factor» queda reemplazado por M55/M56 | Conserva la cuenta; **reemplaza** la corrección por la tabla verificada (K12) |
| M7 | Umbral obligatorio | 🧪 | **Mejora**: tolerancias del plan (A todo; B/C doble llave), con la firma de Edgar |
| M8 | Cola de racks (toma, terminé, 2.ª vuelta, unirse, liberar) | 🔨 tracker · en prod vía M8b | **Mejora** (K3: todas las ubicaciones; K5: unirse = partir por nivel) |
| M8b | La cola lee `warehouse_bins`; el sistema asigna | sin fila · en prod | Conserva |
| M9 | Preparación de Yurécuaro (racks, orden, productos) | ⬜ tracker · racks y orden hechos el 11-28; productos al 8.8 % | **Reemplaza** por las etapas 1–2 (mapa aprobado + cuenta física del capitán) |
| M10 | El cero del escáner; ambiguo = 409 | 🧪 | Conserva |
| M11 | Los códigos de caja resuelven | 🧪 | Conserva |
| M12 (exportador) | N-D-30 / N-A-30 / N-A-45, sucursal desde `kepler_code` | 🧪 | **Mejora**: respaldo manual de ICR.K, con la diferencia contra la foto (K2). ⚠️ **ID duplicado** con «M12 pantalla con el teclado abierto» (`19be218a1`): renombrar uno |
| M13 | Pintar el aviso «ya se contó en otro rack» | en prod | Conserva |
| M14 | Tope de 1,000,000 | en prod | Conserva (junto con M47) |
| M15 | Comparar al pasar a revisión | en prod | Conserva |
| M16 | «Llevas N» de la vuelta activa | en prod | Conserva |
| M17–M19 | — | **No existen en origin** | El plan cita `[ICR.M18]`: corregir la cita (el 11/24 sale de la auditoría del 11-30) |
| M20 | Aviso «faltan N del catálogo» al cerrar un rack | en prod · en la prueba de M30 llegó `undefined` (**NO VERIFICADO** si se arregló) | **Mejora**: alimenta la lista «pasan a cero» (K4) |
| M21 | El login borraba lo tecleado | en prod | Conserva (es de toda la suite) |
| M22 | Contador sin marco | en prod | Conserva |
| M23 | Avance con 2 vueltas (lista) | en prod | Conserva |
| M24 | La cola sólo siembra racks con algo del folio | en prod | **Mejora / corrige** (K3) |
| M25 | La validación de rack mira el catálogo vivo | en prod | Conserva |
| M26 | Universo = existencia > 0 ∪ ubicados | en prod | **Mejora** (K1: foto ≠ 0 con negativos) |
| M27 | Sin god mode; el contador no ve su teórico | en prod | Conserva |
| M28 | El contador no opera su folio | en prod | Conserva |
| M29 | La cola se siembra una vez | en prod | Conserva (revisar al aplicar K3) |
| M30 | Límite de peticiones para escanear | en prod | Conserva |
| M31 | Campo de código sin autocorrección | en prod | Conserva |
| M32 | Tablero al 100 % falso; «calcular» de un solo sentido | en prod | Conserva |
| M33 | «Sumar» en la recaptura; unidad sin red | en prod | **Mejora** (K6) |
| M34 | Buscar por nombre | en prod | Conserva **con marca** (K8) |
| M35 | Modo oscuro | en prod | Conserva |
| M36 | La unidad también sale de `products` | en prod | Conserva |
| M37 | Borrar o corregir | en prod | **Mejora**: distinguir «borrado» de «vacío a propósito» |
| M38 | Lista de faltantes por anaquel + forzar la fase | en prod | **Mejora**: se vuelve la lista «pasan a cero» + el acta de cobertura (K4) |
| M39 | Sin red, buscar por SKU y nombre | en prod | Conserva |
| M40 | Descarga con tope de tiempo | en prod | Conserva |
| M41 | «Guardado y subido» | en prod | Conserva |
| M42 | Arreglo de `main` roja | cerrado | — |
| M43 | Contraste y «ver cuáles» | en prod | Conserva |
| M44 | El contador declara el factor + `unit_source` | en prod · superado por M55/M56 | **Reemplazado** (se queda la columna `unit_source`) |
| M45 | El renglón nacido en el conteo toma el teórico del ERP | en prod | **Mejora** (K11: de la foto) |
| M46 | Selector siempre + «Otra unidad… cuántas piezas» | en prod | Se conserva el selector. «Cuántas piezas» queda **reemplazado** por M55/M56 (**NO VERIFICADO** si se quitó de la pantalla) |
| M47 | Tope después de convertir | en prod | Conserva |
| M48 | Buscador de la casa | en prod | Conserva |
| M49 | Identificar dentro del folio | en prod | Conserva |
| M50 | Una corrección deja un solo renglón | en prod | Conserva |
| M51 | «Sin subir» separado de lo ambiguo | en prod | Conserva |
| M52 | La ceguera niega por omisión | en prod | Conserva |
| M53 | Discrepancias automáticas; retiro de «equipos por pasillo»; «cancelar» escondido; equipo fijo | en prod | Conserva; **mejora** el equipo (K13) |
| M54 | Tablero de anaqueles + silencio | en prod | Conserva (base de la supervisión de la etapa 4) |
| M55/M56 | Resolvedor de factor con procedencia; `sin_equivalencia` bloquea | en prod | **Mejora** (K12) |
| M57 | La lista de folios la ve el contador | en prod | Conserva |
| M58 | `product_id` dentro del folio para el factor | en prod | Conserva |
| M59 | Decimales y kg | en prod | Conserva |
| ICR.K | Escritor del ajuste a Kepler | 0 escrituras · encenderlo lo autoriza Edgar | **Mejora / cambia** (K2) |

**Resumen:** de ~60 items, el plan nuevo **conserva** unos 40 tal cual, **mejora** 15 (casi todos por K1–K6 y K11–K13), **reemplaza** 3 (M9, M44 y la mitad de M6/M46) y **cierra** M1. Lo que el frente rápido **no construyó** y el plan exige es entero de las etapas 1–3 y 5–7: mapa aprobado con cuenta física, foto del corte con folios por tipo, acta de cobertura, lista «pasan a cero» con recuento por otro equipo, catálogo cerrado de causas, aprobación escalonada y ajuste contra la foto.

---

## 6. Higiene documental pendiente (para quien integre)

1. **M13–M59 sin fila en `01_TRACKER_PROGRESO.md`** (regla 19); el tracker de M1–M12 está atrasado frente a los commits (M1, M4, M8 y M9).
2. **`ICR.M12` duplicado** (exportador contra pantalla con el teclado abierto).
3. **El plan nuevo cita `[ICR.M18]`**, que no existe.
4. Mediciones que se contradicen sobre el factor ERP contra catálogo: 4.1 % contra 17 de 17 (K12).
5. Montos de la vara de Kepler sin decir si llevan IVA (regla de montos).
6. Dato sucio de los ensayos en prod (INV-2026-00011; 68 renglones con teórico falso en el folio del ensayo).
