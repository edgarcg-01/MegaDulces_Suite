<!-- INDICE-AUTO:INICIO -->

> **Índice navegable** — está en `docs/IMPLEMENTACION/FASES/FASE_UB_ANEXO_PLANOGRAMA.INDICE.md`, que NO se versiona.
> ⛔ **No intentes leer este archivo entero: no cabe en una ventana de contexto.**
> Si falta, generalo con `npm run docs:indices`.

<!-- INDICE-AUTO:FIN -->
# UB · Anexo — El croquis de la sucursal se configura (UB.PL)

> **OBJETIVO** — Que el catálogo de ubicaciones pueda describir **la tienda que existe**, no una
> rejilla: anaqueles, cabeceras, islas y cajas, cada uno con su forma y su lugar, configurables por
> sucursal. Hoy la captura sólo sabe generar paralelepípedos y todo lo que no es un pasillo tiene
> que robarse una letra de pasillo.
>
> **MÉTRICA** — Piezas que hoy mienten sobre lo que son: **60 de 315 ubicaciones de Padre Hidalgo
> (19 %)** están dadas de alta como «pasillos D a H» y son **cabeceras**. Almacenes con croquis:
> **0 de 9** — el dato no existe en ninguna parte. → **META:** 0 piezas obligadas a robar una letra,
> y Padre Hidalgo con su croquis configurado, antes de replicar a las otras ocho.
>
> **CAPA TOPE** C3 · **ÁREA** Almacén / Tienda · **DUEÑO** Edgar (PM) · **ESTADO** 🔨
>
> **Con qué se midió:** `pg-prod` en sólo lectura, `system_identifier` **7688376744939610156**,
> el 2026-11-26. Anexo de [`FASE_UB_UBICACIONES.md`](FASE_UB_UBICACIONES.md); **no es fase nueva**:
> el tablero marca **10 fases 🔨 contra un cupo de 4**, así que no se abre nada.

---

## 1. En una pantalla

La captura masiva genera el **producto cartesiano** `pasillos × racks × niveles`
(`expandLocationRange`). Eso alcanza para una bodega de anaqueles paralelos y para nada más. Cuando
Padre Hidalgo quiso registrar sus **cabeceras** —las puntas de anaquel donde va la exhibición—, la
única forma de expresarlas fue **inventarles letras de pasillo**: D, E, F, G y H, con 2 racks cada
una. El mapa las dibuja como cinco pasillos más, porque los datos dicen que lo son.

El problema no es el dibujo: **es que el dato no puede decir la verdad.**

| Lo medido hoy (2026-11-26) | |
|---|---:|
| Ubicaciones con formato en Padre Hidalgo | **315** |
| …de ellas, anaqueles de pasillo (A, B, C · 17 racks × 5 niveles) | 255 |
| …de ellas, **cabeceras disfrazadas de pasillo** (D–H · 2 racks × 6 niveles) | **60** |
| Asignaciones vivas que cuelgan de esas ubicaciones | **51** en 40 productos |
| Almacenes con catálogo con formato | 1 de 9 (CEDIS quedó en 1 tras deshacer su lote) |
| Almacenes con croquis | **0** — no existe la tabla, ni la columna, ni el concepto |

## 2. Cómo cambió el pedido

| # | Lo que se pidió (cita) | Efecto |
|---|---|---|
| 1 | *«agregué cabeceras a Padre Hidalgo, sin embargo el esquema visual no lo amerita como tal»* | El mapa dibuja D–H como pasillos. Primer diagnóstico: era de presentación |
| 2 | *«necesito que el esquema visual acompañe el diseño de la sucursal»* | Se plantearon 4 opciones de dibujo; Edgar eligió **planta editable arrastrando** |
| 3 | *«los 2 racks de cada cabecera son dos cabeceras distintas»* | Una «cabecera» de hoy son **dos piezas**, no una con dos caras |
| 4 | ⭐ *«necesito arreglemos esto de raíz, desde que se genera la captura masiva»* | **Deroga tratarlo como un arreglo de dibujo.** El trabajo es el modelo y la captura |
| 5 | ⭐ *«hagamos que todo sea configurable, para poder moldear correctamente el croquis o planograma de la sucursal»* | El croquis es **dato configurable por sucursal**, no una convención escrita en el código |

## 3. El universo y el trabajo — son dos números

- **Universo:** 9 almacenes. Ninguno tiene croquis.
- **Trabajo de este anexo:** **Padre Hidalgo**, 315 ubicaciones y 8 piezas (3 anaqueles + 5
  cabeceras). Es el único con catálogo real y el piloto de la fase UB.
- ⛔ **No** se replica a las otras ocho hasta que PH esté configurado y alguien lo haya usado en
  piso. Un croquis equivocado replicado nueve veces cuesta nueve veces.

## 4. Lo que creíamos y cayó

| # | Lo que se creía | Lo que midió prod |
|---|---|---|
| 1 | El problema era el dibujo del mapa | El dibujo es correcto **para los datos que hay**: D–H están guardados como pasillos |
| 2 | Las cabeceras tienen dos caras | Son **dos cabeceras distintas** (Edgar, 2026-11-26) |
| 3 | CEDIS tenía 375 ubicaciones | Quedó en **1**: su lote del 8-oct se deshizo. El andamio generado nunca fue un censo |
| 4 | Rehacer el catálogo se lleva las asignaciones | Sobrevivieron: **51 vivas en 40 productos** tras rehacer PH hoy |

## 5. Decisiones a firmar

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D1** | ¿El **código** de ubicación cambia? | (a) sigue en 5 caracteres `[TB][A-Z][01-99][1-6]`; (b) se le agrega la pieza | **(a)**. Cambiarlo rompe el CHECK de la base, `normalizeBinCode` del escáner y el ancho de CODE128 ya calibrado. Hoy mismo costó dos `main` rotas tocar cosas de las que algo depende. **Lo que no cabe en el código se guarda al lado** — igual que el frente par/non de `[UB.RF.18]`, que se deriva |
| **D2** | ¿Se renombran las cabeceras D–H? | (a) se conservan; (b) se renombran al pasillo que encabezan | **(a)**. Ya tienen asignaciones colgadas y pudo haber etiquetas impresas (**NO MEDIDO**). Lo que cambia es **qué dice el sistema que son**, no cómo se llaman |
| **D3** | ¿Dónde vive la pieza y su lugar? | (a) columnas nuevas en `warehouse_bins`; (b) **tabla de piezas** con las ubicaciones colgando | **(b)**. La posición es **del mueble**, no de cada nivel: con (a) habría que repetir x/y en las 6 filas de una cabecera y mantenerlas iguales a mano |
| **D4** | ¿Quién configura el croquis? | (a) `ALMACEN_UBICACIONES_GESTIONAR` (ya existe y está repartido a 3 roles); (b) clave nueva | **(a)**. Es el mismo acto que dar de alta ubicaciones. Clave nueva = un permiso más que repartir (regla 20) |
| **D5** | ¿El croquis es por almacén o por almacén y zona? | (a) por almacén; (b) **por almacén y zona** | **(b)**. Bodega y tienda son plantas distintas del mismo almacén; el mapa ya se mira por zona |
| **D6** | ¿Qué pasa con lo capturado hoy? | (a) se conserva y se le deriva la pieza; (b) se rehace desde el editor | **(a)**. Las 8 piezas de PH se derivan solas de lo que ya hay (pasillo + tipo); nadie recaptura y las 51 asignaciones no se tocan |

## 6. Qué NO incluye

- **No cambia el código de ubicación** ni las etiquetas impresas (D1).
- **No replica a las otras 8 sucursales**: sólo Padre Hidalgo (§3).
- **No es un editor de layout con medidas reales** (metros, escala, puertas, refrigeradores): el
  croquis es **topológico** — qué pieza está dónde respecto de las otras, no cuántos metros mide.
- **No toca el recorrido de surtido** más allá de lo que ya hace `defaultPickSequence`: ordenar por
  el croquis es un frente posterior, cuando el croquis exista y alguien lo haya validado en piso.
- No toca CORS ni credenciales (regla del repo).

## 7. El orden de los frentes

| Orden | Frente | Por qué va ahí |
|---:|---|---|
| 1 | **C0 · La pieza existe en la base** | Sin dónde guardar «qué es» y «dónde está», todo lo demás es dibujo. Es el árbitro de las capas de arriba |
| 2 | **C1 · Las reglas de la pieza, puras** | Qué tipos hay, qué forma tiene cada uno, qué códigos genera, cuándo dos piezas chocan. Se prueba sin base ni pantalla |
| 3 | **C2 · La API del croquis** | Leer y escribir el croquis; crear una pieza en vez de un rango |
| 4 | **C3 · El editor y el mapa** | Arrastrar las piezas y que el mapa dibuje el croquis. **No se detalla hasta que C0 y C1 tengan árbitro** (método §1) |

## 8. Las capas

### C0 — La pieza existe (dato)

- **[UB.PL.1]** `commercial.warehouse_fixtures`: una fila por **pieza** (anaquel, cabecera, isla,
  caja, mostrador), con `tenant_id`, `warehouse_id`, `zona`, `tipo`, `pasillo` (la letra que ya usa),
  `racks`, `niveles`, `fila`, `columna`, `orden`, audit fields. `warehouse_bins` gana
  `fixture_id` NULL. Migración idempotente.
- **[UB.PL.2]** Las 8 piezas de Padre Hidalgo se **derivan** de lo que ya existe (pasillo + tipo) y
  cada ubicación queda apuntando a la suya: 0 recapturas, 0 asignaciones tocadas. Con su control:
  315 de 315 ubicaciones con pieza, y las 51 asignaciones intactas antes y después.

### C1 — Las reglas de la pieza (dominio, puro)

- **[UB.PL.3]** Catálogo de tipos de pieza con su forma: cuántos racks admite, cuántos niveles, si
  tiene dos frentes (anaquel de pasillo sí, cabecera no) y cómo se dibuja.
- **[UB.PL.4]** El generador de códigos **por pieza** reemplaza al rango cartesiano: una pieza sabe
  qué códigos produce. `expandLocationRange` queda como el caso particular «anaquel de pasillo».
- **[UB.PL.5]** Validación: dos piezas no pueden ocupar la misma celda del croquis ni la misma letra
  de pasillo en la misma zona, y una pieza no puede generar un código que ya existe.

### C2 — La API (no se detalla hasta que C0 y C1 tengan árbitro)

- **[UB.PL.6]** `GET/PUT` del croquis de un almacén y zona · `POST` de una pieza (crea sus
  ubicaciones) · mover una pieza sin tocar sus ubicaciones.

### C3 — El editor y el mapa

- **[UB.PL.7]** 🚀 El mapa dibuja el croquis configurado: cada pieza como lo que es, y una cabecera
  sin corredor. En prod desde el 2026-11-26 (`ee60f28fd`).
- **[UB.PL.10]** 🚀 **El botón que armaba el croquis no decía nada.** Medido en prod ese mismo día:
  Edgar lo tocó a las 14:23:04, se armaron **8 piezas** en Padre Hidalgo (3 anaqueles y 5 cabeceras
  — la derivación sí las distingue) y la pantalla quedó **idéntica**, así que lo tocó seis veces más
  y sacó un `ThrottlerException`. Causa: el aviso vivía dentro de `@if (hayCroquis())`, y una pieza
  recién armada nunca cumple esa condición — **rama muerta por construcción**. Ahora el aviso vive
  fuera, el botón se apaga mientras arma y el segundo clic no vuelve a pedir.
- **[UB.PL.8]** 🧪 **El editor acomoda las piezas arrastrando** (permiso de D4, resuelto como
  `ALMACEN_UBICACIONES_GESTIONAR`: 4 roles ya repartidos, sin clave nueva). El mouse arrastra y el
  teclado toma y suelta **por el mismo camino**. ⭐ Un arrastre es **una** petición: `acomodar`
  devuelve sólo las piezas que se movieron. ⛔ El servicio escribe en dos pasadas porque
  `commercial_fixtures_celda_unica` no se puede diferir.

### Fuera del plan original — el tope del nivel

- **[UB.NV.1]** 🚀 **El nivel pasa de 1–6 a 1–9**, pedido por Edgar el 2026-11-26. Medido ese día en
  prod: **11 racks ya estaban topados en el 6** y no había forma de dar de alta el entrepaño
  siguiente. ⛔ Nueve es el techo: el código son 5 caracteres con el nivel en el último, y
  `defaultPickSequence` le reserva un solo dígito. Pasar de 9 es cambiar el código y cada etiqueta
  ya pegada. Migración `20261126151952` **aplicada a prod** (386 ubicaciones, los dos CHECK
  verificados); afloja en vez de apretar, así que ninguna fila vieja queda fuera de regla.

## 9. Riesgos y bloqueos

| Bloqueo / riesgo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| El croquis de PH que se configure puede no ser el real | Edgar / encargado de PH | Nadie midió la planta; el sistema no la conoce | Que alguien de la tienda lo mire **en la tienda**, no en la oficina |
| Etiquetas ya impresas de D–H | **NO MEDIDO** | No hay registro de qué se imprimió | D2 lo evita: los códigos no cambian |
| El checkout compartido | Equipo | 95 archivos `.ts` sucios y piezas sin versionar de las que otras sesiones dependen | Hoy rompió `main` **tres veces, de dos sesiones**. Cada commit de este anexo se verifica **sobre el commit**, no sobre el árbol |

## 10. Definición de Terminado

- [ ] 1 · La métrica se volvió a medir al cerrar: 0 piezas robando una letra de pasillo.
- [ ] 2 · Cada capa tiene su árbitro antes de que se construya la de arriba.
- [ ] 3 · Las compuertas del repo en verde, con prueba negativa en cada regla nueva.
- [ ] 4 · Lo que no se pudo medir está declarado (ADR-056), empezando por la planta real de PH.
- [ ] 5 · Tracker y `03_LOG_REVISIONES.md` al día; ADR si D1 o D3 se deciden distinto.
- [ ] 6 · El permiso de D4 verificado **repartido en prod**, no sólo declarado (regla 20).
- [ ] 7 · Alguien de Padre Hidalgo usó el croquis en piso y dijo si se parece a su tienda.

## 11. Segunda vuelta (2026-11-27/28) — el pasillo es una FILA DE RACKS

> ⛔⛔ **La primera vuelta modeló mal la pieza, y el error se sostuvo cinco items.** Una pieza se
> guarda con **una fila y una columna**, como si fuera un bloque entero. Edgar lo cortó en una
> frase: *«separemos cada pasillo en racks, para que se puedan poner cabeceras entre racks. existen
> cabeceras entre mitades de pasillo.»* Un pasillo **no es un bloque**: es una **fila ordenada de
> racks**, y entre dos racks cualesquiera cabe una cabecera — que, puesta en medio, **parte el
> pasillo en dos mitades y abre el paso**.
>
> ⭐ Lo encontró **mirando una maqueta**, no una compuerta. Es el tercer defecto seguido de esta
> fase que encuentra una persona viendo la pantalla (`[UB.PL.10]`, `[UB.PL.15]`, éste).

### 11.1 Lo que se midió, y con qué

Todo contra **prod**, el 2026-11-27: la pantalla viva (`megadulcessuite.com/almacen/ubicaciones`,
nivel A) y consultas de sólo lectura a `pg-prod`.

| # | Lo que se creía | Lo que midió prod |
|---|---|---|
| 5 | Las cabeceras de PH son **cinco** (D a H) | Son **siete**: `tienda_cabecera` cubre **D, E, F, G, H, J y K** (150 de 471 ubicaciones). `I` es `tienda_piso`. J y K se venían tratando como pasillos — en el código y en el croquis |
| 6 | Una cabecera cabe en el catálogo de formas | **J y K tienen 9 racks** cada una y `FIXTURE_KINDS.cabecera.racksMax` es **4**. O están mal clasificadas, o son **varias cabeceras bajo una misma letra** → **D7** |
| 7 | El croquis dibuja lo que hay | Dibuja las **siete cabeceras con nones, pares y un corredor en medio**. `dosFrentes: false` dice que ese corredor **no existe**. El propio contrato lo advierte: *«dibujarla con corredor en medio es dibujar algo que no existe»* |
| 8 | La pantalla deja agregar un mueble | **No.** `POST /fixtures` existe en el controlador y `crearPieza()` en el servicio del frontend: **ningún componente los llama**. La única forma de que una pieza exista es `derivar()`, que la saca de ubicaciones **que ya estaban** — así que una cabecera nueva no entra hasta que alguien capture sus códigos, y los códigos no se capturan bien porque no hay dónde decir que es cabecera |
| 9 | El croquis reemplazó a la lista vieja | **Conviven**: 160 racks dibujados y **98 distintos** ⇒ **62 salen dos veces**. Todo A, B y C está en el croquis **y otra vez** en la lista «Pasillo A…K» de abajo |
| 10 | El croquis cabe en la pantalla | **7.4 pantallas** (6,484 px de alto). Las 6 caras quedan **una debajo de la otra en una columna de 194 px**, tirando **1,695 px de 1,889** de ancho. La lista vieja, que sí dibuja a lo ancho, resuelve los **once** pasillos en 1,962 px |
| 11 | El pie de la pantalla explica el dibujo | Lo **contradice**: dice «el 01 queda enfrente del 02» y el croquis enfrenta **C·pares con B·nones**. Las dos no pueden ser ciertas — y la correcta es la del croquis: nones y pares son **las dos caras del mismo rack**, espalda con espalda |
| 12 | Las cifras de la cabecera se leen solas | «CON PRODUCTO ASIGNADO **5** · de 471» son **ubicaciones**; la caja del rack A01 dice «**47**» y son **productos**. Mismas palabras, distinta unidad, a la vista al mismo tiempo (regla de `check:unidades`) |

**El estado real de Padre Hidalgo**, que es el que manda sobre el resto:

| letra | tipo | racks | niveles | ubicaciones |
|---|---|---:|---:|---:|
| A · B · C | anaquel | 22 · 22 · 18 | 5 · 6 · 5 | 301 |
| I | anaquel | 5 | 4 | 20 |
| D E F G H | **cabecera** | 2 c/u | 6 | 60 |
| J · K | **cabecera** | 9 c/u | 5 | 90 |

⭐ Y lo que no cambia por nada de esto: **5 ubicaciones con producto de 471**. El croquis dejó de
ser el cuello; el cuello son las asignaciones.

### 11.2 El modelo que reemplaza al de la primera vuelta

| | Primera vuelta | Segunda vuelta |
|---|---|---|
| Qué es un pasillo | un bloque de `racks × niveles` | una **lista ordenada de posiciones de rack**, cada una con su frente non y su frente par |
| Dónde está una pieza | `fila` y `columna` de la pieza | un **ancla**: a qué pasillo se pega y **entre qué dos racks** |
| Una cabecera a la mitad | no se puede decir | `ancla = (pasillo, índice)`; en medio **parte** el pasillo, en una punta no |
| Orientación | implícita, siempre apilado | **por pasillo**: parado o acostado, sin que cambie nada por dentro |
| El corredor | se dibujaba como pieza | **no se configura**: es el espacio que queda libre entre dos muebles |

⛔ **El corredor dejó de ser un objeto.** Eso es lo que destraba el resto: si el corredor es
«lo que no está ocupado», una cabecera puede ir a la mitad, a tres cuartos o donde la tienda la
tenga **sin una sola regla nueva**, y un pasillo acostado se dibuja igual que uno parado.

Maqueta con los 98 racks reales, para mirar antes de construir:
`https://claude.ai/artifact/XmEfWjawWN4baFrh9wGViP` (privada; se comparte desde su menú).

### 11.3 Decisiones a firmar

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **D7** | J y K son cabeceras de **9 racks** contra un máximo de 4 | (a) subir `racksMax`; (b) **partirlas** en varias cabeceras; (c) dejarlas y declarar la excepción | **(c) hasta que alguien las vea en piso.** Partirlas cambia códigos ya impresos (D1/D2) y subir el máximo borra la pregunta sin contestarla. ⛔ Quien decide esto es **quien conoce la tienda**, no la oficina |
| **D8** | ¿El ancla mueve los códigos? | (a) **no**: el código sigue siendo `[TB][A-Z][01-99][1-9]` y el ancla vive al lado; (b) el código refleja la posición | **(a)**, por lo mismo que D1: el CHECK de la base, `normalizeBinCode` del escáner y las etiquetas impresas dependen del formato. **Mover un mueble no debe reimprimir una etiqueta** |
| **D9** | ¿Qué pasa con la lista «Pasillo A…K» que duplica el croquis? | (a) se borra; (b) queda como vista alterna | **(a)**. Son 62 de 160 racks dibujados dos veces; dos dibujos del mismo hecho se contradicen el día que uno se actualice y el otro no |

### 11.4 Las capas de esta vuelta

#### C0 — El ancla existe (dato)

- **[UB.PL.16]** ⬜ La posición deja de ser `fila`/`columna` de pieza. Una cabecera se guarda
  **anclada**: a qué pieza se pega y **después de cuál de sus posiciones de rack** (0 = antes del
  primero, N = después del último). Migración idempotente que **afloja**: las columnas viejas se
  conservan y nadie queda fuera de regla. ⛔ Va **antes** que el código desplegado (regla:
  una migración nunca exige lo que la API en prod no manda).
- **[UB.PL.17]** ⬜ Cada pieza guarda su **orientación** (parada / acostada) por pasillo y zona.
  Por omisión, parada: ninguna sucursal cambia de dibujo el día que entra.

#### C1 — Las reglas del ancla (dominio, puro)

- **[UB.PL.18]** ⬜ Función pura que, dado un pasillo y sus anclas, devuelve **los tramos**: cuántos
  racks de cada lado y dónde queda el paso. Con prueba negativa: un ancla en una punta **no** parte
  el pasillo; una en medio sí, y la suma de los tramos es el total de racks.
- **[UB.PL.19]** ⬜ Dos anclas no pueden caer en la misma ranura, y un ancla no puede apuntar a una
  posición que el pasillo no tiene. Prueba negativa ejercida.

#### C2 — La API

- **[UB.PL.20]** ⬜ **Enganchar `POST /fixtures`**: agregar un mueble desde la pantalla, eligiendo
  qué es. ⛔ Es un endpoint que **escribe**: no está probado hasta que una prueba lo ejerció contra
  base real con el payload de la pantalla (regla 13).
- **[UB.PL.21]** ⬜ Guardar y leer el ancla y la orientación en el mismo viaje que el acomodo
  (`acomodar` ya devuelve sólo lo que se movió; se extiende, no se duplica).

#### C3 — El mapa y el editor

- **[UB.PL.22]** ⬜ El mapa dibuja **rack por rack**, con una ranura entre cada dos racks. Una
  cabecera soltada ahí parte el pasillo y lo dice en palabras («Partido en 2: 5 + 6 racks»).
  Las cabeceras se dibujan **de una sola cara, sin corredor**.
- **[UB.PL.23]** ⬜ Se borra la lista «Pasillo A…K» (D9) y el croquis queda como **único dibujo**.
  Métrica de cierre: racks dibujados == racks distintos.
- **[UB.PL.24]** ⬜ El pie deja de contradecir el dibujo, y cada cifra dice **su unidad**
  (ubicaciones contra productos). `npm run check:unidades` en verde sobre la pantalla.
- **[UB.PL.25]** ⬜ Cada pasillo se para o se acuesta desde la pantalla, y el croquis entra en
  **una pantalla** de alto.

### 11.5 Qué NO incluye esta vuelta

- **No cambia el código de ubicación** ni reimprime etiquetas (D8).
- **No decide dónde va cada cabecera de Padre Hidalgo**: el plano de papel las ubica, **ningún dato
  del sistema lo dice**, y no se inventa. Quedan en «sin lugar», se usan igual, y se declara.
- **No reclasifica J y K** hasta que alguien las vea en piso (D7).
- No replica a las otras 8 sucursales.

### 11.6 Lo que sigue sin medir

- **Dónde va parada cada una de las 7 cabeceras y el pasillo I.** Es lo único que separa al croquis
  de estar completo, y es de la tienda, no del sistema.
- Si el croquis configurado **se parece a Padre Hidalgo**: nadie de la sucursal lo ha mirado
  (punto 7 de la DoD, abierto desde el 2026-11-26).

## 11b. Tercera vuelta (2026-12-17) — el plano libre en cuadros

> **Pedido de Edgar, textual:** *«ya solo falta que todo se pueda mover y ser movible a toda posición,
> partir pasillos, poner cabeceras entre pasillos, etc.»* Se le ofrecieron dos caminos —la rejilla
> mejorada o un plano libre— y **eligió el plano libre en cuadros** (firmado el 2026-12-17).

**Lo medido ese día en prod** (sólo lectura, `system_identifier` verificado): 35 caras vivas en 22
piezas de 4 almacenes, **6 colocadas** (todas de Padre Hidalgo), nadie movió el croquis desde el
2026-12-04. La rejilla no podía: poner nada arriba del renglón 1 ni entre dos renglones, mover un
mueble entero, poner algo en medio de un corredor, ni partir un pasillo — la base además rechazaba
«nones del 1 al 9», más de 4 caras por mueble y más de 40 × 60.

⛔ **Hallazgo al probar la migración:** la columna `mira` nació `varchar(8)` e «izquierda» tiene nueve
letras. **Ninguna cara ha podido mirar a la izquierda nunca**; la base lo rechazaba con un error de
largo (0 caras mirando a la izquierda en prod). Se arregla en la misma migración.

### El modelo

| | Rejilla (`[UB.PL.11]`) | Plano en cuadros (`[UB.PL.26]`) |
|---|---|---|
| Qué es una posición | una celda = un mueble entero | un **cuadro**; **un rack ocupa un cuadro**, así que el largo sale de los racks y nadie mide metros |
| Dónde está una cara | su celda y hacia dónde mira | su **primer cuadro** y hacia dónde mira; corre a lo ancho si mira arriba o abajo, a lo alto si mira a un lado |
| El corredor | lo que queda entre dos renglones, fijo | **el espacio vacío** entre muebles: se pone ahí lo que haya en la tienda |
| La regla física | una cara por lado en cada celda | **una cara por lado en cada cuadro**, cuadro por cuadro |
| Partir un pasillo | no se podía | se corta una cara en un rack y queda en dos tramos («nones del 1 al 11» y «del 13 al 21»), cada uno movible |
| Lo de enfrente | la celda vecina | se camina desde cada rack por el corredor vacío hasta la primera cara que mire de regreso |

⭐ **Reemplaza a la segunda vuelta en lo que todavía no se había construido**: `[UB.PL.16]` (el ancla),
`[UB.PL.17]` (la orientación por pasillo, que ahora es la mira de cada cara y el giro del mueble),
`[UB.PL.18]` y `[UB.PL.19]` (los tramos). Una cabecera entre dos mitades de pasillo se dice partiendo
el pasillo y poniéndola en el paso. `[UB.PL.20]` a `[UB.PL.25]` siguen vigentes y se construyen sobre
el plano.

⚠️ **Lo que no dice todavía:** el sentido de los racks a lo largo del mueble sigue la convención
(izquierda a derecha, arriba abajo). Una tienda que numere al revés lo verá al revés hasta que se
decida guardar el sentido.

### Las rebanadas

| | Qué | Estado |
|---|---|---|
| **R1** C0+C1 | Migración que afloja los candados (16 caras, tramos de nones y pares, 120 × 120, `mira` de 12 letras) y el dominio puro en `libs/contracts/src/http/warehouse-plano.contract.ts`: mover varias caras en un solo gesto, todo o nada; mover y girar el mueble entero; qué tiene enfrente; partir y unir; y pasar el croquis de la rejilla al plano sin cambiar lo que dice | ✅ en prod |
| **R2** C2 | La API valida y guarda con el dominio nuevo: un arrastre, una petición; partir y unir en una transacción. `PUT fixtures/plano/acomodo`, `POST fixtures/caras/:id/partir` y `POST fixtures/caras/unir`, con el permiso de dibujar la planta. El plano se lee bloqueado (`FOR UPDATE`) y se revisa con lo que hay en la base, no con lo que manda la pantalla; los lugares se escriben en dos pasadas, para que un pasillo partido se recorra entero sin chocar consigo mismo. Unir retira la otra cara, no la borra | ✅ en prod |
| **R3** C3 | El editor: arrastrar a cualquier cuadro, girar, partir y unir, mover el mueble completo, deshacer, con teclado. Al entrar, las 6 caras de hoy se pasan al plano con `deLaRejillaAlPlano` | ✅ en prod; mirado el 2026-12-19 sin mover nada (el arrastre se ejerce en las pruebas, no sobre el plano vivo) |
| **R4** C3 | El Mapa de consulta dibuja el plano, también en 390 px. ⛔ Veda: el Mapa es el universo del inventario 13+13; sin inventario en los 7 días (Edgar, 2026-12-17) | ✅ en prod; mirado el 2026-12-19 en escritorio y a 390 px táctil, claro y oscuro |
| **R5** C1+C3 | `[UB.PL.24]`: el panel del rack dice qué tiene enfrente leyéndolo del plano, y no con aritmética; las cabeceras dejan de decir «nones» y «enfrente del 02» | ✅ en prod; mirado el 2026-12-19 |

⭐ **Hasta R3 la pantalla no cambia.** La migración sólo afloja, así que puede llegar a prod antes
que el código que la usa; el editor de la rejilla sigue igual hasta que lo reemplace el del plano.

### R3 — la ficha del editor (2026-12-17)

**Lo medido antes de escribirla.** El editor de hoy (Mapa → «Acomodar el croquis») es una rejilla
de celdas: un renglón por mueble, un corredor fijo entre renglones, y sólo se agrega al final. En
prod hay 6 caras colocadas, todas en Padre Hidalgo, y nadie mueve el croquis desde el 4-dic. ⭐ El
croquis de consulta **sólo usa el orden** de `fila` y `columna`, no la distancia: quita los
renglones y lugares vacíos antes de dibujar. Por eso pasar esas 6 caras al plano no cambia el
dibujo, salvo el rótulo «pasillo C» de cada corredor, que hoy se lee del renglón inmediato y en el
plano ese renglón es el corredor vacío. R3 lo corrige leyendo el renglón dibujado anterior.

**Tipo.** El Mapa es un `tablero`, y un tablero no lleva captura (`TIPOS_DE_PANTALLA`). Acomodar es
una `captura` que se abre **encima** del Mapa, en una ventana (`p-dialog`) desde el mismo botón
«Acomodar el croquis»; al cerrarla, el croquis ya muestra lo acomodado. El editor es su propia pieza
(`croquis/plano-editor.component.ts`) y su lógica, pura y con pruebas, vive aparte
(`plano-editor.logica.ts`). El croquis de consulta dibuja sólo los renglones y lugares ocupados
(`plantaOcupada`, en contracts), con las caras ya puestas en su lugar de dibujo: recorrer los 120 × 120
cuadros del plano para dibujar seis caras era el costo que avisó la sesión del Mapa.

| # | Pregunta | Respuesta |
|---|---|---|
| 1 | Qué ve, en orden | El plano en cuadros con las caras donde están, recortado a lo que ocupan más un margen para seguir poniendo; al lado, la bandeja «Fuera del plano» con su cuenta. La cara tomada se resalta y su lugar se dice en una línea («Anaquel A · nones: fila 5, columna 1, mira abajo»), con «Guardando…» mientras la petición va en camino |
| 2 | Qué no ve | Mientras acomoda, ni las capas del croquis (estado, trabajo, volumen) ni la rejilla de pasillos: son el mismo plano visto de otra forma. Tampoco los 120 × 120 cuadros: el plano crece cuando una cara se acerca al borde |
| 3 | Accesibilidad | Arrastrar con mouse o dedo. Teclado: Tab recorre las caras, Enter toma, flechas mueven un cuadro (a una cara fuera del plano la ponen en el primer cuadro libre), Shift + flechas mueven el mueble entero, R gira la cara (Shift + R el mueble), Esc la deja sin mover, Ctrl + Z deshace. Los atajos se escriben en pantalla. 44 px en táctil; a 390 px el plano se desplaza dentro de su caja, nunca la página. Cada movimiento se anuncia al lector |
| 4 | Ligas | Lo que se acomoda aquí es lo que dibuja el croquis del Mapa y lo que usará el recorrido 3D (`[UB.RC]`). Qué racks lleva una cara y su nombre siguen en el panel de configurar que ya existe. No toca ubicaciones ni códigos |
| 5 | Le toca | Sí: es «Acomodar el croquis» del Mapa, con el permiso de dibujar la planta |

**Acciones.** Soltar guarda al momento: un gesto, una petición; si el servidor lo rechaza, la cara
vuelve a donde estaba y la línea dice por qué. Partir se ofrece sobre la cara tomada («Partir en el
rack…»); unir aparece cuando dos tramos del mismo mueble quedan tocándose. Deshacer regresa el
último gesto con otra petición, no con un cambio local. «Listo» cierra la ventana; no hay «Guardar», y mientras una petición va en camino no se puede cerrar.
Mientras una petición va en camino no sale otra (el doble toque no duplica).

**El paso de la rejilla al plano.** Una migración de datos
(`20261217103214_ub_pl26_r3_el_croquis_pasa_al_plano.js`) convierte las caras colocadas con la misma
regla que `deLaRejillaAlPlano` (en prod, las 6 de Padre Hidalgo pasan a las filas 1, 3, 5 y 7),
y comprueba dentro de la misma transacción que no se perdió ninguna y que cada una quedó donde se
calculó. Una prueba carga la migración y compara su regla con la del dominio. Deja una marca en el
comentario de la columna `fila`, así que correrla dos veces no convierte dos veces, y su bajada
regresa cada cara a su renglón y lugar de antes. Se aplica en cuanto el código queda sellado, para
que la ventana con el plano viejo y el código nuevo sea de minutos: en esa ventana el croquis se ve
igual, porque sólo usa el orden.

### R4 — la ficha del Mapa (2026-12-17)

**Lo medido antes de escribirla** (prod, sólo lectura, `system_identifier` verificado):

- **El Mapa se usa en teléfono.** En los últimos 30 días, `/almacen/ubicaciones` sumó 32 persona-días
  en celular (11 personas: surtido, piso de tienda, encargados, supervisión) contra 55 en computadora.
  Por eso 390 px es la mitad del trabajo, no un ajuste al final.
- **El plano de hoy:** 35 caras en 4 almacenes, 6 colocadas (Padre Hidalgo, filas 1, 3, 5 y 7, todas en la
  columna 1, ninguna de lado), y nadie las ha movido desde que R3 llegó a prod. Las caras más largas
  tienen 11 racks: a 44 px en táctil miden unos 500 px, más que los 390 de un teléfono.
- **El inventario no lee el dibujo.** El conteo y el reparto de racks leen las ubicaciones, no el
  croquis; R4 sólo cambia cómo se dibuja el croquis del Mapa, no qué racks existen ni sus códigos.

**Lo que el Mapa dice mal desde que existe el editor del plano.** El croquis de consulta todavía
usa sólo el **orden** de fila y columna (`plantaOcupada`): quita los cuadros vacíos y alinea cada renglón
a la izquierda. Con las 6 caras de hoy no se nota, pero el editor ya permite tres cosas que el Mapa
dibuja distinto de como son:

1. Una cara **de lado** (mira a la izquierda o a la derecha) se dibuja acostada, como si mirara arriba.
2. Un mueble en la columna 30 se dibuja pegado a la orilla izquierda, debajo de uno de la columna 1: el
   Mapa dice que están alineados y no lo están.
3. Lo que se puso en medio de un corredor, o una cabecera entre las dos mitades de un pasillo partido,
   aparece pegado a sus vecinos, sin el paso que hay entre ellos.

Y una cuarta, de los 3 almacenes que nadie ha acomodado: su croquis propuesto sale de la rejilla vieja
(`acomodoPropuesto`). Dibujado a escala, sus muebles se encimarían, porque en la rejilla un pasillo de
22 racks ocupaba una celda y en el plano ocupa 11 cuadros. La propuesta se arma directo en el plano:
los anaqueles uno debajo de otro, con un cuadro de corredor entre cada par que se mira, y las piezas de
una sola cara (cabeceras, cajas) de pie a la derecha, una tras otra. Si aun así no cabe en el plano, el
croquis dice que nadie lo ha acomodado en vez de dibujar algo encimado.

**Tipo.** Sigue siendo el `tablero` del Mapa. R4 cambia una pieza de él: el croquis se dibuja **a
escala**. Un rack es un cuadro, y el cuadro de consulta es la misma celda de rack que ya se toca hoy
(28 px con mouse, 44 px en táctil). No hay una escala aparte que alguien tenga que leer. No se
agrega ninguna cifra, botón ni captura. La regla de dónde va cada cara sale del dominio que ya existe
(`huellaDeCara`, `correALoAncho`, `queTieneEnfrenteEnElPlano`) y se arma en una lógica pura y con pruebas
(`croquis/plano-mapa.logica.ts`), para que el componente del Mapa, que ya pasa de 2,300 líneas, sólo la
pinte.

| # | Pregunta | Respuesta |
|---|---|---|
| 1 | Qué ve, en orden | Lo mismo que hoy arriba (zona, capas, la tira), y el croquis con cada mueble **donde está**: a su distancia de los demás, con los corredores como el espacio vacío que son y cada cara de lado dibujada de pie. El corredor lleva su rótulo («pasillo B») en el espacio entre las dos caras que se miran. El plano se recorta a lo que está ocupado, sin margen: en el Mapa no se pone nada. Un hueco de más de 3 cuadros se dibuja de 3, con una marca de corte: cien cuadros vacíos serían 4,400 px de nada en un teléfono. Debajo, sólo a quien puede corregirlo, un renglón por mueble dibujado con ubicaciones más allá de sus racks («Anaquel de pasillo C: hay ubicaciones hasta el rack 22 y el mueble tiene 18 racks. Corrígelo en «Acomodar el croquis».»): el croquis las dibuja, así que ahí el mueble se ve más largo que en el editor. Si el tipo de mueble no admite tantos racks (una cabecera lleva hasta 4 y la D llega al 9), no se manda a una corrección imposible: se dice el tope y que se revisen esas ubicaciones. Y un renglón por cada par de caras que se cruzan a media tira, que en el dibujo quedarían una sobre otra |
| 2 | Qué no ve | La cuadrícula vacía: los cuadros sin mueble no se dibujan como casillas, sólo dejan el espacio. Tampoco fila, columna ni «mira»: son palabras del editor; aquí la posición se ve |
| 3 | Accesibilidad | A 390 px el croquis se desplaza a lo ancho **dentro de su caja**, y la página no; a lo alto se desplaza con la página, porque un desplazamiento vertical dentro de otro atrapa el dedo. Cada rack conserva 44 px en táctil. **Dos caras espalda con espalda se dibujan una junto a la otra, cada una con su tira entera**, no a media celda como en el editor: el Mapa se toca con el dedo para ver un rack, y 22 px no se alcanzan. Eso estira el mueble doble al doble de grueso, y es la única licencia de escala. Teclado como hoy: una parada de Tab, flechas y Enter. Las flechas recorren las caras en orden de lectura (de arriba abajo, de izquierda a derecha); en una cara de lado, arriba y abajo recorren sus racks y los lados cambian de cara. Al lector, cada mueble se anuncia con su nombre y, si está de lado, «de lado» |
| 4 | Ligas | Dibuja lo que se acomoda en «Acomodar el croquis» (R3), así que al cerrar esa ventana el Mapa ya muestra lo nuevo. Las capas de estado, trabajo y volumen pintan las mismas celdas: no cambian. La rejilla de pasillos de abajo y el panel del rack, tampoco. El recorrido 3D (`[UB.RC]`) leerá el mismo plano |
| 5 | Le toca | Sí: el croquis es del Mapa. No toca ubicaciones, códigos, permisos ni la API, ni lleva migración |

**Lo que se encontró al escribirlo** (medido en prod el mismo día): cuatro muebles tienen ubicaciones
más allá de los racks que dicen (en Padre Hidalgo, el pasillo C dice 18 y llega al 22; las cabeceras D,
F y G dicen 2 y llegan al 9, 4 y 6). Esconder esos racks sería mentir por omisión, así que se dibujan
y se dice. Y tres defectos del dibujo de antes que R4 corrige de paso, porque a escala se verían: una
cara de «todos» (una cabecera) dibujaba sólo los nones de su pasillo, cada tramo de un pasillo partido
dibujaba el frente entero, y un mueble sobre un pasillo sin ubicaciones decía «No guarda códigos»
(los guarda; nadie los ha dado de alta).

⚠️ **Lo que R4 no toca:** el frente de los pares se sigue rellenando hasta el rack par siguiente (un
pasillo de 5 racks dibuja un rack 6 «sin dar de alta»), igual que la rejilla de pasillos. Una prueba
de la capa de trabajo lo cuenta así, y cambiarla pide la firma de Edgar.

**Pruebas antes de que lo use alguien.** La lógica, con casos que fallarían hoy: el mueble de la
columna 30, la cara de lado, el pasillo partido con su cabecera en medio, el espalda con espalda y la
propuesta de un almacén sin acomodar, que no se encima. El componente se monta con las 6 caras de
Padre Hidalgo y debe dibujarse igual que hoy, salvo el corredor, que pasa a ser el espacio vacío. Los
cambios hechos a propósito a la regla (escala, orientación, recorte) tienen que poner las pruebas en
rojo. Al final, una auditoría con un agente nuevo y la revisión en pantalla a 390 px y en escritorio,
en claro, oscuro y Alto Contraste.

**Lo que dijo la auditoría** (agente nuevo, sobre el código del Mapa entero, antes del commit). Trece
hallazgos; lo que cambió por ellos:

- **Una isla de cuatro caras o dos muebles en esquina se encimaban**, porque cada cuadro tenía dos
  pistas. Ahora tiene tres (orilla, centro, orilla): la cara acostada va en la orilla que mira y corre
  por los centros; la de pie, igual en el otro eje. Lo que se cruza de verdad a media tira se dice.
- **El aviso de racks de más mandaba a una acción imposible** a las cabeceras (tope 4, la D llega al 9).
  Ahora es un renglón por mueble, con la unidad, y dice el tope cuando no se puede corregir ahí.
- **El nombre de un mueble ensanchaba el dibujo**: una cara de 3 racks con un nombre largo se veía de 5.
  El nombre ahora se acomoda al largo de sus racks, y el rótulo del corredor no empuja nada.
- **Cambiar a la capa de volumen movía los muebles**: la pared ocupaba lugar. Ya no lo ocupa, y en una
  cara de pie va a su costado.
- **No se sabía de qué lado mira una cara**: la regleta de números va ahora del lado del frente.
- Los huecos largos se cortan; los botones de capa llegan a 44 px en táctil; un mueble sin un solo rack
  no dibuja una tira vacía; cada mueble es un grupo y no una región (siete regiones saturaban al lector).
- **Se declara, no se arregla:** en una cara de pie, «abajo» recorre sus racks y «derecha» pasa a la
  cara siguiente; es lo que la ficha pidió, pero nadie lo ha probado con un lector de pantalla.

De paso: el selector de tipo del alta no tenía `name` y, con el permiso de gestionar, tronaba en modo
de desarrollo (en prod no truena). Ahora lo tiene.

⚠️ **Sin validación visual.** Los dos navegadores automáticos de esta máquina están ocupados por otras
sesiones desde la revisión de R3. R4 sale con sus pruebas montadas (el lugar de cada mueble se mide en
el DOM), pero nadie ha mirado la pantalla a 390 px ni en oscuro. La revisión queda pendiente para cuando
se libere un navegador; si Edgar prefiere que no salga sin ella, se frena.

⛔ **Veda.** El Mapa es el universo del inventario 13+13. R4 no toca lo que se cuenta, pero sí la
pantalla que se mira para ubicarse. Si hay un inventario con fecha en los próximos 7 días, R4 no sale
a prod hasta después (D13 del frente de Ubicaciones, que espera a Edgar). Medido hoy: el único folio
abierto (`INV-2026-00029`) espera conciliación desde el 8-dic, y nadie está contando.

### R5 — «enfrente», leído del plano (`[UB.PL.24]`, ficha del 2026-12-17)

**Lo que pedía el item y lo que queda.** `[UB.PL.24]` nació el 2026-11-28 con dos defectos de
veracidad: el pie decía «el 01 queda enfrente del 02» mientras el croquis enfrentaba otras caras, y
una cifra de ubicaciones convivía con una de productos bajo las mismas palabras. **Re-medido hoy, los
dos ya no están:** la cifra dice «Ubicaciones con producto» desde `[UB.RF.31]`, y el croquis ya no
contradice al pie, porque R3 pasó al plano lo que decía la rejilla y R4 lo dibuja a escala. En Padre
Hidalgo las 6 caras colocadas dejan cada pasillo con sus nones enfrente de sus pares, cruzando su
corredor (C en las filas 1 y 3, B en 3 y 5, A en 5 y 7), y espalda con espalda los pares de C con los
nones de B, y los pares de B con los nones de A.

**Lo que sigue siendo falso** (medido en prod, sólo lectura): el panel del rack deduce el frente y el
rack de enfrente con aritmética (`rackFace`, `rackOpuesto`), sin mirar el plano.

1. **Las cabeceras.** Una cabecera tiene una sola cara (`dosFrentes: false`), y el panel de cada uno de
   sus racks dice «Frente de nones, enfrente del D02», cuando el D02 está a su lado. Son **26 racks**:
   18 de Padre Hidalgo (4 cabeceras) y 8 de Yurécuaro (2).
2. **Lo que se mueva en el editor.** En cuanto alguien parta un pasillo, gire una cara o ponga una isla
   en medio del corredor, la cuenta deja de ser cierta también en los anaqueles. El editor existe desde
   R3; nadie lo ha usado todavía.
3. **Lo que no está en el plano.** 76 racks de La Piedad Abastos cuelgan de pasillos sin mueble, y en 3
   almacenes nadie acomodó el croquis. El panel afirma igual qué tienen enfrente.

El pie repite la misma cuenta como regla general («cada pasillo tiene dos frentes… el 01 queda enfrente
del 02»), y tampoco vale para las cabeceras.

⚠️ **Lo que el plano no sabe.** El texto de noviembre afirmaba que nones y pares son las dos caras
del mismo mueble, espalda con espalda. El plano de hoy, que viene de la rejilla, dice lo contrario: se
miran cruzando su corredor. R5 no decide cuál es cierta. El panel dirá lo que diga el plano, y el plano
lo corrige quien conoce la tienda, en «Acomodar el croquis». Que alguien de Padre Hidalgo lo mire una
vez cierra la duda.

**Tamaño: chico.** Una función nueva en el dominio del plano, con sus pruebas, y una pieza del Mapa.
No lleva dato, API, permiso ni migración, y no toca lo que se cuenta.

**La regla.** `rackDeEnfrenteEnElPlano(caras, racks, cara, rack)` va en `warehouse-plano.contract.ts`,
junto a `queTieneEnfrenteEnElPlano`, porque el recorrido 3D y el surtido van a necesitar lo mismo (ley
9). Desde el cuadro de ese rack se camina hacia donde mira su cara, por el corredor vacío, hasta el
primer cuadro ocupado. Si ahí hay una cara mirando de regreso, devuelve esa cara y el rack que cae en
ese cuadro; si es una espalda, o no hay nada, devuelve que no hay frente. Es la misma caminata que la
de la cara entera, ahora por un solo rack.

**Tipo.** Sigue siendo el `tablero` del Mapa. Cambian dos piezas: el panel del rack y el pie del
croquis. No se agrega ninguna cifra, botón ni captura.

| # | Pregunta | Respuesta |
|---|---|---|
| 1 | Qué ve, en orden | En el panel del rack, debajo de «Rack C01 · tienda»: de qué mueble es («Anaquel de pasillo C, nones»; una cabecera dice «Cabecera D», sin nones ni pares) y qué tiene enfrente, cruzando el pasillo: «Enfrente: C02». Si enfrente hay otro mueble, su nombre («Enfrente: B05, de la isla»). Si enfrente no hay ningún frente, «Enfrente no hay otro frente» |
| 2 | Qué no ve | La afirmación cuando no se sabe. Un rack que no está en el plano dice «Todavía no está en el croquis» y nada de lo que tiene enfrente. En un almacén que nadie acomodó, la propuesta no cuenta como plano: el croquis la dibuja como propuesta, pero el panel no afirma con ella lo que hay enfrente. Y el pie pierde la regla general de los dos frentes; se queda la explicación del número del cuadro |
| 3 | Accesibilidad | Es texto, así que se lee con el lector igual que hoy, dentro del panel que ya abre el clic, el toque o Enter. Ninguna cifra cambia de lugar |
| 4 | Ligas | Lee el mismo plano que dibuja el croquis (R4) y que se acomoda en el editor (R3): al mover una cara, el panel cambia solo. La rejilla de pasillos de abajo no cambia (es de `[UB.PL.23]`) |
| 5 | Le toca | Sí: el panel es del Mapa. Ninguna otra pantalla dice qué hay enfrente de un rack (buscado en las tres apps) |

**Pruebas antes de que lo use alguien.**
- La regla, con el plano de Padre Hidalgo tal cual está en prod: C01 da C02, C17 da C18, y B01 da B02
  y no C02, que es su espalda.
- Más casos: una cabecera de pie con nada enfrente; un pasillo partido, donde cada tramo da su rack;
  una isla en medio del corredor, que tapa al de enfrente; una cara más corta que la de enfrente, que
  deja sin rack a sus últimos cuadros; y un rack fuera de toda cara.
- El panel, montado: el C01, el D01 de una cabecera, un rack sin mueble y uno de un almacén con
  propuesta. El pie, sin la regla de los dos frentes.
- Las mutaciones de la caminata (dirección, espalda, rack del cuadro) tienen que dar rojo.

### R6 — agregar y retirar un mueble desde el editor (`[UB.PL.20]`, ficha del 2026-12-19)

**El acto.** Quien configura la tienda agrega un mueble que no existe todavía (una cabecera entre dos
pasillos, una isla, una caja o un mostrador) desde «Acomodar el croquis», y lo suelta en su lugar. Es la
mitad del pedido de Edgar que R1–R5 no cubren: hoy se mueve, se parte y se gira **lo que ya existe**,
pero no se puede **poner** algo nuevo.

**Lo que hay hoy** (medido en prod, sólo lectura, 2026-12-19):
- 34 muebles vivos en 4 almacenes (25 anaqueles y 9 cabeceras); **ninguna caja ni mostrador**, que no
  tienen códigos y por eso no pueden nacer de otro modo que dándolos de alta.
- Ningún componente llama a `POST fixtures` (`crearPieza` del servicio de la pantalla). Todo mueble nació
  de «Recoger las que faltan» (`derivar`), que los saca de ubicaciones **ya capturadas**.
- El camino de hoy para una cabecera nueva es de tres pantallas: capturar sus códigos en «Captura
  masiva», apretar «Recoger las que faltan», y cambiarle el tipo de anaquel a cabecera. Se está usando
  ahora mismo: **hoy** Padre Hidalgo dio de alta 125 ubicaciones de bodega en 7 letras, y ninguna tiene
  mueble todavía.

**Lo heredado.** `POST fixtures` ya existe y ya hace casi todo: valida la forma (`expandFixture`: tope
de racks y niveles por tipo), niega una letra que ya es de otro mueble de la zona (`cabeEnElCroquis`),
crea los códigos que falten, **cuelga los que ya existan sin tocarlos** y hace nacer al mueble con sus
caras **sin lugar**. Le falta: no está probado contra base real (ley 6), todavía valida el lugar con
la rejilla vieja (`fila`/`columna`), y **no hay cómo retirar un mueble** (no existe `DELETE fixtures/:id`):
sin eso el ciclo no está completo. ⛔ *Corregido el 2026-12-21:* la pantalla **sí** tiene «Retirar del
croquis» en el panel del mueble desde el 8-dic (`[UB.CR.3.19]`), pero llama a una ruta que el servidor
nunca recibió (`[UB.VN.5]` quedó sin empujar): en prod ese botón falla siempre. R6a le da la ruta; R6b
cambia su texto a lo que ahora pasa con los códigos.

**Tamaño: mediano.** Toca la API (una prueba contra base real y una ruta nueva para retirar) y el
editor (una ventana chica y una acción). No lleva migración ni permiso nuevo: es la misma llave de
dibujar la planta (`ALMACEN_UBICACIONES_GESTIONAR`, ya repartida). Cuántas personas la tienen hoy:
NO MEDIDO.

**Decisiones para Edgar.**

| | Pregunta | Recomendación y por qué |
|---|---|---|
| D-R6.1 | ¿Agregar un mueble crea sus códigos de ubicación en el mismo paso? | **Sí.** Es lo que ya hace el endpoint, y es lo que quita las tres pantallas de hoy. Los códigos que ya existan con esa letra se cuelgan sin cambiar; ninguno se borra ni se renombra. Una caja o un mostrador no crean ninguno |
| D-R6.2 | ¿Se puede retirar un mueble? | **Sí, con candado:** sólo si ninguna de sus ubicaciones tiene producto asignado ni existencia. Si tiene, la pantalla dice cuántas y no deja. Se retira, no se borra: sus códigos se quedan, sin mueble, y vuelven a aparecer en «Recoger las que faltan» |
| D-R6.3 | ¿Cuándo sale a prod? | **Después del 29-dic.** El Mapa es el universo del inventario, y hay inventarios del 26 al 29 (la veda de CEDIS empieza hoy y la de Padre Hidalgo el lunes 21). Como lo sellado se suelta solo, el código no entra a `main` hasta el 30-dic: hasta entonces se hace y se prueba fuera de `main` |

**Tipo.** El editor es una `captura` dentro del `tablero` del Mapa. Se agrega un botón y una ventana
chica; no cambia ninguna cifra del Mapa.

| # | Pregunta | Respuesta |
|---|---|---|
| 1 | Qué ve, en orden | En el editor, junto a la bandeja de caras sin lugar, «Agregar mueble». Abre una ventana con cuatro campos: qué es (cabecera, isla, anaquel, caja o mostrador, con su ayuda de una línea), su letra, cuántos racks y cuántos niveles, con los topes del tipo ya puestos. Debajo, en una línea, lo que va a pasar: «Se crean 8 ubicaciones nuevas; 2 ya existían y sólo se cuelgan de este mueble». Al guardar, el mueble aparece en la bandeja, listo para arrastrarlo |
| 2 | Qué no ve | Fila y columna: el lugar se da arrastrando, como todo lo demás del plano. Para una caja o un mostrador no se piden letra, racks ni niveles |
| 3 | Accesibilidad | La ventana se abre y se cierra con teclado y devuelve el foco a su botón (la misma pieza que «Acomodar el croquis»). Una letra repetida se dice al escribirla, no al guardar. Retirar está en el panel del mueble, separado de lo diario, y pide confirmación con lo que pasa con sus códigos |
| 4 | Ligas | Los códigos nuevos son los mismos que crea «Captura masiva», y salen en «Imprimir etiquetas». Un mueble retirado devuelve sus códigos a «Recoger las que faltan» |
| 5 | Le toca | Sí: dibujar la planta vive en el editor. La captura de códigos sueltos sigue en «Captura masiva» |

**Rebanadas.**
- **R6a (C2):** una prueba contra Postgres con el rol de la app y el cuerpo que manda la pantalla
  (crea; cuelga los códigos que ya existen sin tocarlos; niega la letra repetida; caja sin códigos; un
  segundo clic no duplica). En el plano, el mueble nace sin lugar. `DELETE fixtures/:id` con el candado
  de D-R6.2, todo o nada.
- **R6b (C3):** el botón, la ventana y la acción de retirar en el editor, con su prueba montada y la
  auditoría con agente nuevo.

**Pruebas antes de que lo use alguien.** Las de R6a contra base real, y sus mutaciones en rojo (sin el
candado de retirar, sin el control de letra repetida). El editor, montado. Antes de soltarlo, se mira
en prod sin crear nada: el botón, la ventana, y el mensaje con la cuenta de códigos.

## 12. Bitácora

| Fecha | Qué |
|---|---|
| 2026-11-26 | Anexo abierto. Medido: 60 de 315 ubicaciones de PH son cabeceras dadas de alta como pasillos; 0 de 9 almacenes con croquis; 51 asignaciones vivas. Tablero: 10 fases 🔨 contra cupo de 4 ⇒ **anexo, no fase nueva** |
| 2026-11-28 | **Segunda vuelta** (§11): el pasillo es una **fila de racks** y la cabecera se ancla **ENTRE** dos (Edgar, mirando la maqueta). Medido en prod el 27-nov: las cabeceras son **7 y no 5** (J y K también), **62 de 160 racks** se dibujan dos veces, el croquis mide **7.4 pantallas** usando 194 px de 1,889, el pie **contradice** al dibujo y `POST /fixtures` **no tiene un solo consumidor**. Items `[UB.PL.16]`–`[UB.PL.25]`, decisiones **D7–D9** |
| 2026-12-17 | **Tercera vuelta** (§11b): Edgar elige el **plano libre en cuadros** sobre la rejilla mejorada. R1 (C0+C1, `[UB.PL.26]`): la migración afloja tres candados y arregla `mira`, que no admitía «izquierda»; el dominio del plano queda en contracts con 22 pruebas y 12 mutaciones en rojo. Reemplaza a `[UB.PL.16]`–`[UB.PL.19]`, que no se habían construido |
| 2026-12-17 | **R3** (C3, `[UB.PL.26]`): el editor del plano abre en una ventana encima del Mapa. Arrastrar, tocar y tocar, o teclado (flechas, Shift + flechas, R, Esc, Ctrl + Z); partir, unir y deshacer, cada gesto una petición. La migración pasa las 6 caras de Padre Hidalgo de la rejilla al plano, con su testigo contra el dominio. Lógica con 25 pruebas, editor montado con 13, dibujo con 5, migración con 4; y las mutaciones de la migración y del componente, en rojo |
| 2026-12-17 | **Ficha de R4** (C3): el Mapa dibuja el plano a escala. Medido: el Mapa se usa 32 persona-días en celular contra 55 en computadora; el inventario no lee el dibujo. Hoy el croquis dice mal tres cosas que el editor ya permite (la cara de lado, la distancia entre muebles, lo que está en medio del corredor), y la propuesta de los almacenes sin acomodar se encimaría a escala. Edgar: no hay inventario en los próximos 7 días; arranca el código |
| 2026-12-17 | **R4** (C3, `[UB.PL.26]`): el Mapa dibuja el plano a escala, con tres pistas por cuadro, los huecos largos cortados y la propuesta armada en el plano. La auditoría con agente nuevo dio 13 hallazgos: 12 arreglados (islas y esquinas encimadas, un aviso que mandaba a una corrección imposible, nombres que ensanchaban el dibujo, la capa de volumen que movía los muebles) y 1 declarado. Lógica con 26 pruebas, Mapa montado con 19, batería del Mapa 204 de 204 y 14 mutaciones en rojo. Sin validación visual |
| 2026-12-17 | **R4 en prod** (`45528ee4a`, `/api/health` a las 15:31), sin validación visual. **Ficha de R5** (`[UB.PL.24]`): re-medido, el pie ya no contradice al croquis y la cifra ya dice su unidad; lo que queda falso es el panel del rack, que deduce «enfrente» con aritmética y lo afirma en 26 racks de cabecera, en lo que no está en el plano y en lo que se mueva en el editor. Se deriva del plano. Tablero: `[UB.PL.21]`, `[UB.PL.22]` y `[UB.PL.25]` pasan a reemplazados por `[UB.PL.26]` |
| 2026-12-17 | **R5** (C1+C3, `[UB.PL.24]`): el panel del rack dice qué tiene enfrente leyéndolo del plano (`rackDeEnfrenteEnElPlano`), y lo que el plano no sabe lo dice. Una cabecera deja de decir «nones» y «enfrente del D02». Dominio con 15 pruebas, panel montado con 8, 8 mutaciones en rojo. Sin validación visual. De paso se reponen en el tracker los renglones de `[UB.PL.21]`, `[UB.PL.22]`, `[UB.PL.24]`, `[UB.PL.25]` y `[UB.PL.26]`, que dos commits de otras sesiones armados sobre una copia vieja habían devuelto a su texto anterior |
| 2026-12-19 | **Mirado en prod R3, R4 y R5**, en Padre Hidalgo, zona Tienda: escritorio y celular táctil de 390 px, claro y oscuro, sin mover nada del plano. El panel del rack dice bien qué tiene enfrente (C01 frente a C02, B01 frente a B02, A22 frente a A21, C19 frente a C20) y el croquis enfrenta las caras cruzando su corredor, con las espaldas juntas. Salieron dos defectos y se arreglaron el mismo día (`6396864d9`): en celular táctil los racks se salían del marco de su mueble, y al cerrar «Acomodar el croquis» el teclado caía en la página. Mirado después en prod: en táctil los 6 muebles contienen sus racks, cuadros de 44 × 44, la página no se desplaza a lo ancho; en escritorio, igual que antes (28 × 36); al cerrar con clic o con teclado el foco vuelve a «Acomodar el croquis», y la equis se lee «Cerrar». Queda a la vista, sin tocar: arriba dice «14 de 16 caras» y el almacén tiene 20 (las cabeceras «pares» que sobran; su limpieza espera la autorización de Edgar) |
| 2026-12-19 | **Ficha de R6** (`[UB.PL.20]`): agregar y retirar un mueble desde el editor, la mitad del pedido («poner cabeceras») que R1–R5 no cubren. Medido: ningún componente llama a `POST fixtures`, los 34 muebles nacieron de «Recoger las que faltan», no hay cajas ni mostradores, no hay cómo retirar un mueble, y hoy mismo Padre Hidalgo dio de alta 125 ubicaciones de bodega que todavía no tienen mueble. Mediano. Esperan a Edgar tres decisiones: que agregar cree los códigos, retirar con candado, y soltarlo después del 29-dic por la veda del inventario |
| 2026-12-21 | Edgar firma D-R6.1, D-R6.2 y D-R6.3. **R6a** (C2) hecha y probada, **sin empujar** (D-R6.3): el alta acepta la llave que genera la pantalla y el segundo clic no duplica; la letra se guarda en mayúscula (antes se guardaba como llegaba); `POST fixtures/simular` da la cuenta de códigos sin escribir; `DELETE fixtures/:id` retira con el candado de producto asignado o existencia y deja los códigos sin mueble. Contra Postgres local armado desde las migraciones de `main`, con `app_runtime`: 13 de 13, cinco mutaciones en rojo, y las 14 pruebas de ubicaciones 172 de 172 en serie (en paralelo chocan entre sí, también con el código de `main`). Hallazgo: «Retirar del croquis» falla en prod desde el 8-dic porque su ruta nunca llegó al servidor. Commit sin rama `8acc8a693` |
| 2026-12-21 | **R6b** (C3) hecha y probada, **sin empujar** (D-R6.3), en un solo commit sin rama con R6a: `82bfb3d0b`. La ventana «Agregar mueble» vive en la bandeja del editor; propone letra, racks y niveles, ofrece las letras con ubicaciones sueltas, y dice con la cuenta del servidor qué pasa con los códigos (nuevas, que se suman, que siguen de baja, que se quedan fuera). Una revisión independiente encontró 4 defectos altos y 10 medios, arreglados todos; uno era del servidor: la misma llave con otro mueble devolvía el viejo, y ahora es 409. Croquis y Mapa 272 de 272, ubicaciones contra base 174 de 174, 17 mutaciones en rojo. Sin validación visual hasta soltarlo después del 30-dic |
