# UB · Anexo — Cómo se genera una interfaz de este módulo (UB.IU)

> **OBJETIVO** — Que las pantallas de Ubicaciones se diseñen contra **el aparato y la tarea reales**,
> con la respuesta antes que la herramienta y el mínimo de desplazamiento. No es un documento de
> estilo: es el **orden de preguntas** que hay que contestar antes de maquetar, y lo que se midió al
> aplicárselo a las tres pantallas que existen hoy.
>
> **MÉTRICA MEDIDA HOY (2026-12-07)** — En el Mapa, que es la pantalla más usada del módulo, el
> panel que contesta *«¿qué hay en este rack?»* **cae debajo del mapa entero por debajo de ~908 px
> de ancho** — o sea, en todos los celulares. Y el módulo **es de celular**: `/almacen/ubicaciones`
> suma **26 persona-días en celular contra 36 en computadora**, y `/almacen/ubicaciones/asignacion`
> **18 en celular contra 10** — ahí la mayoría del uso es teléfono. → **META:** que en 390 px de
> ancho la respuesta esté **antes** que la herramienta, sin auto-scroll que lo disimule.
>
> **CAPA TOPE** C3 · **ÁREA** Almacén / Tienda · **DUEÑO** pendiente · **ESTADO** ⬜
>
> **Pedido literal (Edgar, 2026-12-07):** *«necesito que analices el cómo generar interfaces. La
> menor cantidad de scroll, accesibilidad de la información. Necesito que seas crítico a la hora de
> diseñar una interfaz.»* Alcance fijado por él en el mismo mensaje: **sólo el módulo de
> Ubicaciones y sus submódulos.**
>
> Anexo de [`FASE_UB_UBICACIONES.md`](FASE_UB_UBICACIONES.md). Se apoya en
> [`ESTANDAR_DE_INTERFACES.md`](../../ESTANDAR_DE_INTERFACES.md) y en la skill `auditoria-diseno`;
> si se contradicen, gana el estándar.

---

## 0. Con qué se midió

| Nivel | Qué se usó |
|---|---|
| **B — base** | `pg-prod` en sólo lectura (`system_identifier` 7688376744939610156) y `node .claude/skills/pm/uso-movil.js`, que da persona-días en celular contra computadora |
| **C — fuente** | las tres plantillas, y **el CSS**, de donde sale por cálculo el ancho en que el panel de detalle se va para abajo |
| **A — pantalla viva** | ⚠️ **PARCIAL (2026-12-07 14:02).** Lo único medido en navegador es la **regla de acomodo**: el quiebre de **908 px**, con sus dos controles. ⛔ Siguen NO MEDIDOS el pliegue real, dónde empieza el trabajo en píxeles, el recorrido con teclado, `forced-colors`, los objetivos táctiles y el lector de pantalla — la suite pide usuario y contraseña (`[UB.IU.5]`) |

⚠️ **Y una trampa de instrumento que ya costó una conclusión falsa en esta misma sesión:**
`uso-movil.js` recibe un patrón que empieza con `/`, y **Git Bash lo convierte en una ruta de
Windows**. La primera corrida contestó *«nadie la abrió desde celular»* — y era mentira: el patrón
real había quedado en `C:/Program Files/Git/almacen/...`. Se corre así:

```bash
MSYS_NO_PATHCONV=1 node .claude/skills/pm/uso-movil.js '^/almacen/ubicaciones'
```

---

## 1. El hecho que reordena todo: esto es un módulo de celular

| Ruta | Pantalla | Celular (pd) | Personas | Computadora (pd) |
|---|---|---:|---:|---:|
| `/almacen/ubicaciones` | **Mapa** | **26** | 12 | 36 |
| `/almacen/ubicaciones/asignacion` | **Asignación** | **18** | 7 | 10 |
| `/almacen/inventory/ubicaciones` | **Contenido** | 1 | 1 | 2 |

Persona-días en 30 días; es **cota inferior**. Puestos que entran por celular: almacenista,
auxiliar de tienda, encargado de tienda, supervisor y surtidor — o sea, **la gente que está parada
frente al anaquel**, que es donde este módulo tiene sentido.

Dos lecturas, y las dos cambian decisiones:

1. **Asignación se usa más en el teléfono que en la computadora.** Diseñarla pensando en un
   monitor es diseñarla para la minoría.
2. ⚠️ **Contenido está prácticamente desierta**: 1 persona-día de celular y 2 de computadora en 30
   días, y la única persona que entró por celular tiene puesto `sin_acceso`. **Es una de las dos
   pantallas que se arreglaron hoy** (`[UB.VN.7]`). El arreglo es correcto y entra igual —el
   defecto era real—, pero el orden de prioridad medido es **Asignación › Mapa › Contenido**, y no
   era el que se había supuesto.

---

## 2. Hallazgos

### 🔴 H-IU1 · La respuesta vive debajo de la herramienta, y hay un auto-scroll que lo disimula

El Mapa arma su cuerpo con `.ub-split { display:flex; flex-wrap:wrap }`, el mapa a
`flex:999 1 36rem` y el panel de detalle a `flex:1 1 20rem`, con `gap:.75rem`. De ahí sale, **por
cálculo sobre el CSS**, un punto de quiebre de **36 + 20 + 0.75 = 56.75rem ≈ 908 px**.

⭐ **MEDIDO EN NAVEGADOR el 2026-12-07 (14:02): el punto de quiebre es exactamente 908 px.** Se
ejecutaron las reglas reales (`.ub-split` / `.ub-block` / `.ub-side`) en Chrome sobre un contenedor
de ancho variable y se buscó por bisección el ancho en que el panel deja de estar a la altura del
mapa: **envuelve por debajo de 908 px**, con `font-size` de raíz medido en **16 px** (1rem = 16 px,
control). **Controles del instrumento:** a 1600 px **no** envuelve, a 300 px **sí** — los dos dieron
lo esperado. A **390 px**, mapa y panel miden **390 px cada uno, apilados**. H-IU1 queda
**confirmado como hecho de CSS**. ⚠️ Lo que esto **no** es: la pantalla viva. Mide la regla de
acomodo, no el marco de la página, el pliegue real ni el recorrido — eso sigue en `[UB.IU.5]`,
bloqueado porque la suite pide usuario y contraseña.

Entonces:

- **por arriba de ~908 px** el detalle se acomoda **al lado** del mapa y se alcanza sin desplazarse;
- **por debajo** —todo celular, toda tablet en vertical, toda ventana angosta— el detalle
  **envuelve y cae después del mapa completo**, que incluye la rejilla de la planta y el editor del
  croquis con su bandeja de piezas sin lugar.

En orden de plantilla, el panel del rack empieza **unas 344 líneas después** del encabezado. Y esto
**ya se sabía**: `[UB.RF.35]` le agregó un `scrollIntoView` porque el panel nacía muy abajo.

⭐ **La crítica, y es la que vale para todo el módulo: un auto-scroll no es una jerarquía, es la
confesión de que el orden está mal.** Mueve la pantalla por la persona en vez de poner primero lo
que vino a buscar, le quita el control de dónde está parada, y deja de funcionar en cuanto alguien
toca la pantalla mientras tanto. La cura de `DESIGN.md §Q.1` es answer-first: **la respuesta antes
que la herramienta**, no la respuesta al final con un empujón.

- **Cuánto cuesta:** las **26 persona-días de celular y 12 personas** del Mapa — el uso principal.
- **Criterio de aceptación:** con 390 px de ancho, el panel del rack seleccionado se ve **sin
  desplazarse** desde el momento en que se toca el rack, y `irAlDetalle()` deja de hacer falta
  (si sigue ahí «por si acaso», el criterio no está cumplido).

### 🟠 H-IU2 · No se pliega nada: todo lo que existe, existe al mismo tiempo

| | Mapa | Contenido | Asignación |
|---|---:|---:|---:|
| Líneas de plantilla | 476 | 444 | 335 |
| `<section>` | 5 | 3 | 4 |
| **Plegables (`<details>`)** | **0** | **0** | 1 (abierto) |
| Botones | 33 | 18 | 30 |
| Condicionales de plantilla | 61 | 28 | 41 |
| Niveles de tamaño de letra | 7 | 4 | 6 |

**Cero plegables en las dos pantallas más grandes.** Todo lo que la pantalla sabe hacer está
desplegado a la vez: imprimir carteles, el editor del croquis, la leyenda, la rejilla, el detalle.
Tesler dice que la complejidad no se elimina, se traslada — y acá se trasladó **a la persona, en
forma de desplazamiento**.

⚠️ Y **siete niveles de tamaño de letra en el Mapa** no son jerarquía: por arriba de tres o cuatro,
los escalones dejan de distinguirse y el efecto es el contrario. (`§Q.5` pide tres explícitos:
primario, secundario, terciario.)

- **Criterio:** cada pantalla declara por escrito sus tres niveles, y lo que no contesta la
  pregunta de la pantalla **nace plegado y con su conteo visible** («Croquis · 22 piezas»), nunca
  desplegado «porque cabe».

### 🟠 H-IU3 · El Mapa contesta dos preguntas al mismo tiempo

La prueba de la frase: *«¿dónde está cada cosa en esta sucursal?»* **y** *«¿cómo está dibujada la
planta de esta sucursal?»*. Son dos: **consultar** y **configurar**. El editor del croquis —arrastrar
caras, configurar piezas, la bandeja «sin lugar»— vive en la misma pantalla que la consulta, y
empuja el detalle todavía más abajo.

Configurar la planta se hace **una vez** y lo hacen 25 personas con `GESTIONAR`; consultar el mapa
se hace **todos los días** y lo hacen todas. Que lo raro empuje a lo frecuente es el reparto al
revés.

- **Criterio:** el editor del croquis vive detrás de un modo explícito o en su propia pantalla, y
  el Mapa abre en consulta. *(Ya existe el precedente: `enCaptura()`, `enCarretas()` y `enRevision()`
  son modos; el croquis es el único que quedó mezclado.)*

### 🟡 H-IU4 · La accesibilidad de la información se mide en toques, y no está escrita

Nadie puede decir hoy, por escrito, a cuántos toques está cada dato de este módulo: *dónde está un
producto · qué hay en un nivel · qué hay en un rack · qué tiene asignado una sucursal entera*.
Eso es lo que `diseno §0a` paso 6 llama **el mapa de desglose**, y sin él cada pantalla lo inventa:
por eso la misma pregunta se contesta en tres lugares con tres formas distintas.

- **Criterio:** una tabla, en el plan, de **cada cifra → dónde se abre → qué contiene → endpoint
  que ya existe**. Una cifra sin renglón ahí no se puede recorrer, y entonces no se publica.

---

## 3. El método: seis preguntas, en este orden, antes de maquetar

Esto es lo que pidió Edgar —*el cómo*—, y está ordenado para que cada respuesta condicione a la
siguiente. Se contestan **por escrito**, en el plan o en el commit.

| # | Pregunta | Instrumento | Lo que decide |
|---|---|---|---|
| 1 | **¿En qué aparato se usa, medido?** | `MSYS_NO_PATHCONV=1 node .claude/skills/pm/uso-movil.js '^/<ruta>'` | ⛔ **No se supone.** El ancho de diseño es el del aparato real: acá, **390 px**, no un monitor |
| 2 | **¿Cuál es el acto, en una frase sin «y»?** | escribirla | si necesita «y», son dos pantallas o dos modos (H-IU3) |
| 3 | **¿En qué posición del DOM cae la respuesta, en el ancho más chico?** | leer el orden de la plantilla + el `flex-basis` de cada columna | **es el número que gobierna el scroll.** Si la respuesta no es de las primeras, el orden está mal — y ningún `scrollIntoView` lo arregla (H-IU1) |
| 4 | **¿Qué nace plegado?** | contar `<details>` y su estado inicial | presupuesto: lo que no contesta la pregunta de la pantalla nace plegado **con su conteo** (H-IU2) |
| 5 | **¿A cuántos toques está cada dato, y de qué universo es?** | el mapa de desglose de `diseno §0a` paso 6 | cada lista dice si es del nivel, del rack o del folio — dos universos que se ven iguales son un rótulo que miente (H-IU4) |
| 6 | **¿Qué se quita?** | contar las piezas de marco antes de la primera fila de trabajo | **antes de agregar, quitar o derivar.** Un número que el sistema puede sacar solo es un número que nadie tiene que leer |

⭐ **La regla corta, si hay que quedarse con una:** *la respuesta antes que la herramienta, y lo
que no contesta la pregunta nace plegado.* Las otras cinco preguntas son cómo se comprueba.

⛔ **Y las dos cosas que NO son cura** —ya documentadas en `diseno §3a` y que este módulo tiene a
mano—: achicar la tipografía (entra más y se lee menos: el Mapa ya va en siete niveles) y mover la
pantalla por la persona (el auto-scroll).

---

## 4. Los entregables

- **`[UB.IU.1]`** — C3 · **El Mapa abre en consulta; el croquis pasa a modo propio** (H-IU3), como
  ya lo son captura, carretas y revisión. *Criterio:* la prueba de la frase del Mapa se contesta sin
  «y».
- **`[UB.IU.2]`** — C3 · **El detalle del rack deja de caer debajo del mapa en 390 px** (H-IU1).
  *Criterio:* al tocar un rack, su panel se ve sin desplazarse, y `irAlDetalle()` se retira. Prueba
  negativa: con el panel cerrado, tocar un rack lo abre **arriba**, no abajo.
- **`[UB.IU.3]`** — C3 · **Cada pantalla declara sus tres niveles y pliega lo que no contesta su
  pregunta** (H-IU2), con el conteo visible en el rótulo del plegable.
- **`[UB.IU.4]`** — C3 · **El mapa de desglose del módulo**, por escrito: cada cifra, dónde se abre,
  qué contiene y con qué endpoint (H-IU4). Es requisito para `[UB.IU.1]`–`[UB.IU.3]`, no un anexo
  posterior.
- **`[UB.IU.5]`** — ⬜ · **La medición que falta: nivel A.** Abrir Mapa y Asignación en **390 px**
  con los datos de La Piedad Abastos y medir en píxeles dónde empieza el trabajo, el recorrido con
  teclado, `forced-colors` y los objetivos táctiles. Sin esto, todo lo de arriba es estructura, no
  pantalla.

---

## 5. Lo que este anexo NO midió

- **El marco de la página en píxeles.** El punto de quiebre de **908 px ya está medido en
  navegador** (§H-IU1, con sus dos controles), pero **dónde empieza el trabajo** —cuántos píxeles
  se come el encabezado antes de la primera fila, y cuánto queda para la lista— **sigue sin
  medirse**: exige la pantalla viva, con sesión.
- **El recorrido con teclado, `forced-colors`, el zoom, el reflujo a 320 px y el lector de
  pantalla** en las tres pantallas.
- **Si el auto-scroll de `[UB.RF.35]` molesta en la práctica** o pasa inadvertido. Se critica su
  *papel estructural* —tapar un orden equivocado—, no su comportamiento observado.
- **El contraste no hace falta medirlo otra vez**: se calculó el 2026-12-07 y los tokens de texto
  de estas pantallas **pasan AA** en claro y en oscuro (ver el anexo del nivel). No es por ahí.

---

## 6. Segunda pasada (2026-12-07, 14:40) — patrones de mal diseño en TODO el módulo

> **Pedido de Edgar:** *«sigamos buscando patrones de malos diseños y buscando dónde podemos
> mejorar las mismas.»* **Alcance:** Ubicaciones y sus submódulos, La Piedad Abastos.
> **Nivel de evidencia:** **C** (fuente) + **B** (prod, sólo lectura) + el cálculo de contraste con
> sus controles. ⛔ Sigue sin haber pantalla viva: nada de lo de abajo afirma cómo **se ve**.

### Lo primero: el módulo no son 3 pantallas, son 11 superficies

Medido con `npm run check:pantalla -- almacen`: hay **2 rutas** (`/almacen/ubicaciones` y
`…/asignacion`, más `/almacen/inventory/ubicaciones`) pero **11 superficies** que el auditor
reconoce como pantalla. Cinco de ellas viven **dentro** de la página del Mapa como componentes
hijos: `UbicacionesCaptura`, `UbicacionesCarretas`, `UbicacionesEtiquetasNivel`,
`UbicacionesRevisionMapa`, `UbicacionesTipoInventario` — más los carteles y el editor del croquis.

### 🔴 H-IU5 · Ninguna pantalla del módulo dice la edad de su dato, y el dato cambia cada minuto

La deuda sellada en `scripts/check-pantalla.deuda.json`, textual:

| Superficie | Reglas que incumple |
|---|---|
| `almacen-ubicaciones` (Contenido) | `Q.1` · `§9` · **`D.8`** |
| `almacen-ubicaciones-mapa` | `§2` · `§9` |
| `ubicaciones-captura` | `Q.1` · `§2` · `§9` |
| `almacen-por-capturar` | `Q.1` · `§2` · `§9` · `O.4` |
| `anden-ubicacion` | `Q.1` · `§2` · `§9` |

**`§9` (frescura) falla en las 5.** `Q.1` (answer-first) en 4 de 5. No es una coincidencia de
estilo: es que **nadie decidió qué contesta cada pantalla ni cuándo lo midió**.

- **Por qué importa acá y no en cualquier pantalla:** medido el 2026-12-07, entre las 14:06 y las
  14:17 entraron **80 asignaciones nuevas** en Abastos — 11 minutos. Dos personas con la pantalla
  abierta están viendo universos distintos y **ninguna de las dos tiene cómo saberlo**. Una
  pastilla de frescura cuesta una línea y convierte «está mal el sistema» en «recarga».
- **Mejora:** `<app-freshness-pill>` en las tres pantallas principales, con la hora de la lectura,
  y recarga al volver a la pestaña. **Prueba negativa:** dejar la pestaña 10 min, asignar desde
  otra sesión, y verificar que la pastilla se pone en ámbar.

### 🔴 H-IU6 · El Mapa es un contenedor cuyo nombre cubre una fracción de lo que contiene (Cruce 3)

`almacen-ubicaciones-mapa.component.ts`: **1,738 líneas, 33 botones, 9 campos**. Dentro conviven,
en la misma página: la rejilla de la planta · el detalle del rack · el **editor del croquis** con su
bandeja de piezas · la **impresión de carteles y etiquetas** · el **alta masiva** · las **carretas**
· la **revisión del mapa** · el **tipo de inventario**.

- **La prueba de la frase falla con todas las letras:** no hay una pregunta, hay siete.
- **Mejora:** separar por acto, no por pantalla. Lo que es **consulta** (ver la planta, ver qué hay
  en un rack) se queda; lo que es **configuración** (croquis, alta masiva, tipo de inventario) y lo
  que es **operación periódica** (revisión del mapa, impresión) se abren en su propio lugar, con su
  propio permiso. ⛔ No es «plegar»: plegado sigue costando los 33 botones de barrido visual.

### 🟠 H-IU7 · Aplanamiento medido: cuando todo es secundario, nada es primario (Q.5)

Contando **sólo** `color:` de texto (no `border-color`, ver la nota de instrumento):

| Pantalla | atenuado (`--text-muted`) | enfatizado (`--text-main`) | razón |
|---|---:|---:|---:|
| `almacen-ubicaciones` | 16 | 3 | **5.3 : 1** |
| `almacen-ubicaciones-mapa` | 20 | 9 | 2.2 : 1 |
| `almacen-ubicaciones-asignacion` | 9 | 6 | 1.5 : 1 |

La pantalla de **Contenido** tiene cinco veces más texto apagado que destacado: la vista rebota sin
encontrar dónde empezar. Asignación, que es la que mejor está, tiene 1.5:1.
**Mejora:** declarar por escrito los tres niveles de cada pantalla (*primario = …, secundario = …,
terciario = …*) y recortar lo terciario, en vez de atenuarlo.

### 🟠 H-IU8 · La celda «bloqueada» del mapa no llega al piso de contraste en modo claro

`.ub-c-bloqueada { background:var(--bad-soft-bg); color:var(--bad-fg) }` →
**#DC2626 sobre #FEE2E2 = 3.95 : 1**, por debajo del piso AA de 4.5 para texto normal. En oscuro da
5.15 y sí pasa. **El arreglo ya existe en los tokens:** `--bad-soft-fg` (#991B1B) sobre el mismo
fondo da **6.80 : 1**. Es un cambio de una palabra.

⚠️ **Latente, no ardiendo:** en Abastos hay **0 ubicaciones `bloqueada`** hoy, así que esa celda no
se está pintando. Se arregla porque es barato, no porque esté costando.

### 🟠 H-IU9 · «Ya estaba aquí» se decide contra una lista topada en 100

En `ubicaciones-captura-rack`, `yaAqui()` pregunta si el producto está en `yaEstaban()`, que viene
de `products(..., limit: 100)`. En un rack con más de 100 productos, un producto **que sí estaba**
se pinta **sin** la marca «ya estaba aquí». La pantalla avisa del tope en prosa (línea 110), pero el
**renglón sigue afirmando algo falso**, y es el renglón el que se lee.

⚠️ **Latente:** el rack más cargado de Abastos tiene **86** productos. Ningún rack pasa de 100 hoy.
**Mejora:** cuando `totalYa() > yaEstaban().length`, la marca de ese renglón no debe decir «no
estaba», debe decir **«no se pudo comprobar»** — es la regla de declarar lo no medido, aplicada a
una insignia.

### 🟡 H-IU10 · El buscador del catálogo es un `.includes()`, y existe uno único en el repo

`almacen-ubicaciones.component.ts:776` arma `code + label + tipoLabel`, baja a minúsculas y hace
`.includes(q)`. Es la falla `D.8` ya sellada. No normaliza acentos, no tolera tokens en otro orden,
y **no usa `applySmartSearch`**, que es el buscador único de la fase BU. Buscar `053 BA` no
encuentra `BA053`.
**Mejora:** es el consumidor número 23 de `applySmartSearch` — cambio chico, y retira una falla
sellada en vez de agregar deuda.

### Lo que se midió y **no** es defecto

Se dice porque evita que la próxima sesión lo vuelva a levantar:

- **`--bad-fg` como texto sobre fondo normal sí pasa AA**: 4.83 en claro, 7.19 en oscuro. Sólo falla
  sobre `--bad-soft-bg` (H-IU8).
- **Los avisos usan los tokens correctos**: `--warn-soft-fg` (6.37) y `--ok-soft-fg` (6.49), no los
  `-fg` crudos que fallan. Esta es una de las pocas familias de pantallas del repo que lo hace bien.
- **Cero tablas crudas, cero `confirm()`/`alert()` nativos** en las 6 pantallas.
- **Tres superficies cumplen las 10 reglas**: `almacen-ubicaciones-asignacion`,
  `ubicaciones-captura-rack` y `ubicaciones-carretas`.
- **El `total` del servidor es correcto en todas**, y Asignación lo recorre bien («van N de T»).

### ⛔ Nota de instrumento: una medición se descartó

La primera pasada contó los colores de texto con `color:\s*var\(--…\)`, que **también casa
`border-color:`**. Eso produjo un hallazgo falso —`--warn-border` a 1.25 : 1 como texto— que no
existe: esa línea es el borde de la celda, y su texto es `--warn-soft-fg`. El conteo de H-IU7 está
hecho con el patrón corregido. **Se descartó el instrumento, no la medición.**

---

## 7. Lo arreglado el 2026-12-07 (tarde)

### ✅ H-IU8 · El contraste de la celda «bloqueada»

`almacen-ubicaciones-mapa`: el texto pasa de `--bad-fg` a `--bad-soft-fg`. Medido con sus controles
(negro/blanco = 21.00, gris medio = 4.48): **3.95 → 6.80** en claro y **5.15 → 7.50** en oscuro. El
**borde** se queda con `--bad-fg`: un borde pide 3:1, no 4.5:1, y es lo que hace reconocible la
celda de lejos.

### ✅ H-IU10 · El buscador del catálogo

`almacen-ubicaciones` pasa de `.includes()` sobre un bloque concatenado a **`coincideBusqueda`**, el
buscador único del repo (fase BU, `@megadulces/ui-web`). **Control negativo, corrido:** el buscador
viejo devuelve `false` para `«051 ba»`, `«botanica»` y `«pasillo 052»`, y `true` para el caso fácil
`«ba051»` — o sea que las pruebas nuevas **fallaban antes y pasan ahora**. 5 pruebas nuevas,
11/11 en el archivo, 224/224 en las 14 suites de Ubicaciones.

⭐ **Y algo que apareció al escribir la prueba:** la pantalla **abre filtrada a «Con producto»**. Con
**114 niveles vacíos (31 %)** en Abastos, quien busca una ubicación recién creada no la encuentra, y
el buscador arreglado no lo salva: el filtro corre antes. Queda como `[UB.VN.13]` — **buscar debe
mirar todas**, o el filtro debe decir en el vacío que hay N fuera de él.

### 🔨 H-IU11 · «No deja acceder a la cámara y no se puede asignar» (PM, 2026-12-07)

**Lo que se encontró:** los dos lectores de `apps/view` —`product-scan-field` (el de Asignación) y
`scan-field` (el de Contenido y el Andén)— tenían un **`catch` vacío** que tiraba el error y pintaba
**el mismo texto** para tres causas distintas: permiso negado, teléfono sin cámara y cámara ocupada
por otra aplicación. Además el fallo **no se registraba en ningún lado**: medido el 2026-12-07, hay
**cero** constancias de cámara en prod.

⭐⭐ **Y el primitivo que hacía falta ya existía, probado, en `libs/`:** `motivoSinCamara`,
`camaraDisponible` y `TEXTO_SIN_ACCESO_A_CAMARA` en `@megadulces/ui-web`, con su spec. Los dos
lectores de `apps/view` lo reinventaron peor. Es el caso de ADR-056 otra vez, y esta vez costó un
reporte de campo que no se puede diagnosticar.

**Lo hecho:** los dos lectores usan ahora el primitivo compartido, así que el mensaje dice la causa
real; y emiten un `output` **nuevo** (`falloCamara`, con el nombre del error y si el contexto es
seguro) que las dos pantallas de Ubicaciones registran como incidente `camara_no_abrio`. Es `output`
nuevo a propósito: **los 6 consumidores de `sinCamara` no cambian**.

⛔ **Esto NO arregla el equipo que falla, y hay que decirlo así.** Vuelve el fallo **nombrable y
contable**: a partir del próximo despliegue sabremos cuántas veces pasa, en qué pantalla y con qué
nombre de error. Sin eso, la siguiente vez se empieza de cero.

**Lo que ya se puede descartar, medido hoy:** no es que falte HTTPS. `http://192.168.0.222:30080`
**ni siquiera arranca la app** (pide sus 9 recursos por https en ese puerto y fallan), así que todo
equipo que abre la suite está en `https://megadulcessuite.com`, donde `getUserMedia` sí existe. Si
el permiso se pide y aun así no se puede asignar, lo probable es **permiso negado** o **cámara
tomada por otra app** — y hasta hoy las dos se leían con el mismo texto.
