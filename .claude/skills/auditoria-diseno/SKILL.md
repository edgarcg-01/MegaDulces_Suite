---
name: auditoria-diseno
description: Protocolo para AUDITAR una pantalla ya construida de esta suite (no para construirla — eso es la skill `diseno`). Los seis cruces que ninguna compuerta hace, la disciplina de instrumento, los tres niveles de evidencia y (§3d) la tabla de valores numéricos que comparten diseño y desarrollo — contraste, escala tipográfica, espaciado, alturas, color, carga, movimiento y tiempos — con su veredicto por capa. OBLIGATORIO antes de decir que una pantalla está bien, mal, "es un asco" o "quedó limpia". También (§9) para revisar el PLAN de una fase antes de construir su interfaz: observaciones de diseño con severidad que se agregan al doc de fase. Se invoca con auditar, auditoría, revisar pantalla, review de UI, "está feo", "no se entiende", "qué le falta a esta pantalla", legibilidad, QA de frontend, observaciones de diseño al plan, revisión de diseño de una fase, rediseño.
---

# Auditoría de diseño — el protocolo

> ⭐⭐ **La ley está en [`docs/ESTANDAR_DE_INTERFACES.md`](../../../docs/ESTANDAR_DE_INTERFACES.md),
> no acá.** Ese documento define **cuándo una interfaz está bien** —cinco capas: veracidad,
> alcance, comprensión, sencillez, respeto— y vale para cualquier pantalla de cualquier app. Esta
> skill es su **procedimiento**: con qué comandos de ESTE repo se comprueba cada capa. Si los dos
> se contradicen, gana el estándar y hay que corregir acá.
>
> **Para quién es esto:** la próxima sesión o el próximo dev que tenga que juzgar una pantalla de
> esta suite. No enseña a diseñar — eso es [`diseno`](../diseno/SKILL.md) y `DESIGN.md`. Enseña a
> **encontrar lo que está mal en algo que ya existe**, que es otro oficio.
>
> ⭐⭐ **Se audita contra lo mismo con que se construye** (Edgar, 2026-12-07: *«debe existir una de
> creación y una de auditoría»*): la [hoja corta](../../../docs/REGLAS_DE_INTERFAZ.md), el
> [vocabulario](../../../docs/VOCABULARIO_DE_PANTALLA.md) y los [tipos de pantalla](../../../docs/TIPOS_DE_PANTALLA.md)
> se leen enteros (unos 13 KB entre los tres) antes de auditar. Un hallazgo que los contradice cita la
> regla, el término o el tipo. Si la pantalla cumple los tres y aun así está mal, el hallazgo es de la
> hoja: se propone el cambio a Edgar, que la firma. La accesibilidad y el rendimiento de una pieza del
> navegador (diálogo, foco, tabla, INP) se contrastan además con su guía de `modern-web-guidance`, citando su id.
>
> ⛔ **Se audita la pantalla ENTERA en cada estado, no el diff**, y la hace alguien que no la construyó. Leer sólo
> lo que cambió dio «nada que rehacer» en el preconteo del 13+13 (2026-12-07); un agente nuevo, sobre la pantalla
> entera, encontró tres afirmaciones falsas. Cada texto que promete una consecuencia se contrasta con el servidor.

Nace el **2026-10-20**, de una auditoría de `/finanzas/caja-general` en la que el usuario encontró
**tres defectos graves que la auditoría no vio**, y los encontró *preguntando*. Cada regla de acá
tiene su caso medido: si alguien la quiere borrar, que primero explique el caso.

---

## 0. Cuándo manda esta skill

| Vas a… | Skill |
|---|---|
| escribir o cambiar un componente | `diseno` |
| **juzgar una pantalla que ya existe** | **ésta**, y después `diseno` para arreglarla |
| **revisar el PLAN de una fase antes de construir su C3** | **ésta, §9** — sin tocar la pantalla |

⛔ **No se audita leyendo el código y llamándolo UX.** Eso es revisión de código con otro nombre, y
es exactamente cómo se pasó por alto una columna rotulada «Origen» que mostraba otra cosa: el
bloque se leyó, parseó bien como Angular, y nadie se sentó en la silla de quien la usa.

---

## 1. Primero: declará tu nivel de evidencia

⭐⭐ **Antes del primer hallazgo, decí con qué lo estás mirando.** Un hallazgo inferido escrito con
tono de medición es peor que no tenerlo: se cita después como si se hubiera comprobado.

| Nivel | Qué es | Qué podés afirmar |
|---|---|---|
| **A — Pantalla viva** | la app corriendo, medida en el navegador | todo: alto, contraste, pliegue, foco, recorte |
| **B — Base de datos** | consultas de sólo lectura contra prod | volúmenes, cobertura, huecos, si un número cierra |
| **C — Fuente** | leer el componente | estructura, qué primitivos usa, qué condiciones existen |

⛔ **Con nivel C no se afirma nada visual.** Ni «se ve apretado», ni «no entra», ni «la jerarquía
está mal». Eso se **declara como no medido** (ADR-056).

> **El caso:** la auditoría de Caja General corrió **tres días enteros en nivel C y B**, con la API
> local en 500, y entregó hallazgos con tono de medición. La mitad de lo que importaba —que una
> columna mentía, que la lista mostraba el 40 % de sus filas— **no se ve en el fuente**.

Si estás en nivel C y el trabajo exige A: **pedí que levanten la API antes de seguir**, no después
de entregar.

⛔ **Y «no hay navegador» no es excusa para saltarse capas enteras.** El contraste se calcula de los
tokens; la carga se cuenta en una captura; la comprensión se lee. Ver §3c: esas tres capas se
entregan siempre, en el nivel que haya, con lo que no se pudo medir declarado.

---

## 2. Los cuatro ejes, y qué compuerta cubre cada uno

Medido el 2026-10-20: **41 reglas ejecutables** — 31 compuertas en `scripts/compuertas.js` más la
nº 32, `pantalla`, que por dentro son las 10 reglas de `check-pantalla.js`. ⚠️ No son 42: `pantalla`
ya está entre las 32 y sumarla otra vez la cuenta dos veces. Reparten desigual:

| Eje | Documentado en `DESIGN.md` | Compuerta |
|---|---|---|
| **1 · Veracidad** | §Jerarquía del dato:1428 · ADR-056 | ⚠️ **una**: `cifra recorrible` cubre el Cruce 1. Los otros cinco de §3, a mano |
| **2 · Alcance** | §10:1318 (Tesler) · §D.7 teclado · §O:1366 | ⚠️ sólo `teclado` y `sin emojis` |
| **3 · Comprensión** | §Jerarquía del dato:1428 · §Ing.UI 2:1078 · §P:1411 | ⚠️ `pantalla` (desde `[AUD.3]`) — pero mide **presencia de piezas**, no jerarquía |
| **4 · Sencillez** | **§10 Leyes de interacción:1318 (BINDING)** | ❌ ninguna (`[AUD.5]`) |
| **5 · Respeto** | §10:1338 (estado sucio) · §Ing.UI 9 · §V (INP) | ❌ ninguna |
| *(transversal)* **Visual** | §Typography:507 · §Color:544 · §Motion:685 · §R:1155 | ✅ `estilos` · `tokens CSS` · `motion` |
| *(transversal)* **Accesibilidad** | §Ing.UI 3:1084 (WCAG AA piso, APCA Lc≥75) | ⚠️ **contraste y `forced-colors`: nada** (`[AUD.4]`) |

> ⛔⛔ **ESTA TABLA SE CORRIGIÓ EL 2026-10-20 Y EL ERROR VALE CONTARLO.** Nació con cuatro ejes
> —visual, accesibilidad, comprensión, sencillez— que son los que Edgar nombró al pedir la
> auditoría, y se escribió **antes** que el estándar. O sea que **no nombraba VERACIDAD**… y
> veracidad es donde vivió **cada uno** de los defectos grandes de esa semana: una columna
> rotulada «Origen» que mostraba otra cosa, un libro que publicaba 248 y pintaba 100, un cero
> publicado por una lectura fallida.
>
> ⭐ Quien siguiera esta tabla auditaría cuatro ejes y **no miraría el que más cobra**. Los seis
> cruces de §3 sí lo cubren, pero un mapa que no nombra el territorio manda a otro lado. Las
> cinco capas de acá son las del estándar, en su orden; **visual** y **accesibilidad** son
> transversales —se verifican en las cinco— y por eso quedan abajo, no porque importen menos.

⛔ **`DESIGN.md` no cabe en una ventana de contexto** (1,767 líneas). Entrá por su «Mapa del
documento» (línea 70) y leé el tramo con `sed -n`. *Leer un fragmento por grep y dar la regla por
cumplida es el modo de fallar acá.*

---

## 3. ⭐⭐ Los seis cruces que NINGUNA compuerta hace

**Acá vive el valor de esta skill.** Las compuertas verifican **presencia de piezas**: que haya
`LoadState`, `MetricStrip`, píldora de frescura. Ninguna detecta que un rótulo mienta ni que una
lista esconda la mitad de sus filas. Estos seis cruces sí, y los seis encontraron un defecto real.

### Cruce 1 — Toda cifra publicada se tiene que poder RECORRER

> Si el encabezado dice **N**, la lista tiene que poder llegar a **N**.

⭐ **Desde el 2026-10-20 esto tiene compuerta** (`[AUD.10]`), la primera de la capa Veracidad:

```bash
npm run check:cifra        # ninguna lista NUEVA se topa en silencio
npm run check:cifra:self   # los cinco controles de la compuerta
```

Marca cuando se dan **las dos**: llama a un método con tope **sin mandarlo**, y **no mira la
señal** (`has_more`…) en la vecindad de esa llamada. Nace con **34 pantallas selladas**.

⛔ **Lo que la compuerta NO ve, y por eso el cruce se sigue haciendo a mano:** si el contrato no
tiene señal de tope **ninguna**. Medido: de 35 servicios con `limit`, **sólo 2 respuestas declaran
`has_more`**. Para esas, el cruce manual sigue siendo lo único:

```bash
grep -n "limit" <el servicio del backend>        # ¿la lista tiene tope?
grep -n "has_more\|total" <el componente>        # ¿alguien mira el aviso de tope?
```

> **El caso (`[CG.127]`):** el libro publicaba **248 movimientos** y pintaba **100**. Las 148
> restantes —**$1,943,998.57**, del 7 al 15 de octubre, en medio del rango— no se veían ni se
> anunciaban. Causas: `cargar()` no mandaba `limit` (el servidor usa 100) y **`has_more` llegaba y
> nadie lo miraba**. ⛔ Y un paginador solo lo habría **empeorado**: diría «1–25 de 100» con total
> seguridad mientras el encabezado dice 248.

### Cruce 2 — Todo rótulo tiene que decir lo que su celda MUESTRA

> Leé el encabezado. Después leé la celda. Preguntate qué creería alguien que no escribió el código.

> **El caso (`[CG.125]`):** la columna **«Origen»** pintaba `m.autofill`, o sea **si el motor
> propuso la cuenta contable** — nada que ver con de dónde salió el dinero. 233 movimientos con
> `U-A-5 0000015 · CONTADO` escrito al lado salían todos como **«manual»**. ⭐ Un rótulo que nombra
> una cosa y muestra otra **es peor que no tener la columna**: se lee, se cree, y manda a buscar un
> problema que no existe. Lo encontró el usuario **preguntando «¿a qué te refieres con origen?»**.

### Cruce 3 — El nombre del contenedor tiene que cubrir TODO lo que contiene

> **El caso (`[CG.123]`):** el diálogo «Tu jornada» contenía dos bandejas de trabajo pendiente y el
> **Historial completo, con su propio rango de fechas y sus propios calendarios**. Dos de sus tres
> regiones no eran «tu jornada». Un título que describe un tercio de lo que contiene **desorienta**.

### Cruce 3b — De cada elemento: qué muestra, por qué, si hace falta, y de qué universo

Edgar, 2026-12-07: *«qué se está mostrando, por qué, ¿es necesario? Este tipo de cuestionamiento de cada cosa nos
ayuda a evaluar las interfaces correctamente.»* Cuatro preguntas, a **cada** renglón, cifra y botón:

1. **¿Qué muestra?** — lo que la plantilla pinta, no lo que el rótulo promete.
2. **¿Por qué está?** — la tarea que sirve. «Porque ya estaba» no es una respuesta: si nadie puede decirla, sale.
3. **¿De qué universo es, y lo dice?** — ¿este nivel, este anaquel, el folio, este teléfono, esta persona? Dos
   universos que se ven iguales son un rótulo que miente aunque cada palabra sea cierta.
4. **¿Qué pasa cuando crece?** — busca el tope en la plantilla, en el servicio y en lo que se guarda en el
   teléfono, y mira **si se filtra antes o después de cortar**. Cortar y después filtrar pierde lo que se busca.

```bash
grep -n "slice(0,\|length >= \|break;\|TOPE\|limit" <componente> <servicio>   # cada tope, con su orden
```

> **El caso (`[EA.1.7]`, conteo del inventario):** «Lo anotado en este anaquel» salía de una lista de **todo el
> folio cortada en 15**, se filtraba al anaquel **después**, y pintaba **los últimos 5** sin decir que había más.
> Cada renglón sumaba el producto de **todos los niveles** sin decir cuál. Con 15 productos anotados después en otros
> anaqueles, el anaquel actual se veía vacío: la persona creía haber perdido lo contado y no sabía si miraba el
> nivel o el anaquel. Ninguna compuerta lo vio; lo vio Edgar en el piso.

### Cruce 4 — Lo que SE VE no es lo que está en la plantilla

```bash
# Antes de contar nada, buscá los plegables y su estado INICIAL.
grep -n "signal(false)\|signal(true)\|computed(" <componente> | grep -i "abierto\|ver\|mostrar"
```

> **El caso:** se midió «875 líneas de plantilla» y casi se concluyó de ahí. Pero el Historial nace
> plegado y el cuadre nace abierto: **lo visible al abrir eran 683 líneas, 3 rejillas y 39 cifras**.
> Auditar la plantilla en vez de la pantalla **infla todo y desacredita el resto del informe**.

### Cruce 5 — Dos vistas del mismo dato tienen que traer el mismo universo

> **El caso:** `armarReporte()` pedía **500** filas y la pantalla **100**. El reporte impreso y la
> pantalla mostraban universos distintos del mismo periodo, y nada lo decía.

### Cruce 6 — Lo que VIAJA contra lo que se PINTA

```sql
-- Si el backend hace SELECT *, medí el peso de lo que nadie usa.
SELECT count(*), pg_size_pretty(sum(length(<columna_gorda>))::bigint) FROM <tabla> WHERE <rango>;
```

> **El caso:** el listado bajaba `firma_png` —un PNG en base64— por fila, **sin que la tabla pinte
> ninguna**: **1,386 kB de firmas contra 17 kB de texto, el 98.8 % del payload**. Eso era lo que
> hacía caro subir el tope, y por lo tanto **lo que mantenía la lista truncada**.

---

## 3b. Las 18 leyes, con su pregunta de auditoría

⛔ **Medido el 2026-10-20: diez de las dieciocho no aparecían en ninguna capa ejecutable.** Viven
en `DESIGN.md` `§Ing.UI 1:1068` (fundamento cognitivo) y `§10:1318` (interacción + resiliencia),
y **la tabla completa —qué exige cada una al generar y qué se mira al auditar— está en
[`diseno` §3d](../diseno/SKILL.md).** Acá va el recorrido, para no auditar sólo las que uno recuerda:

| Bloque | Las leyes | En una línea, qué buscás |
|---|---|---|
| **Percepción** `§Ing.UI 1` | Gestalt · Hick · Fitts · Doherty · Carga cognitiva · Lectura Z/F | grupos por espacio y no por cajas · decisiones simultáneas · 44px en touch · INP medido · **¿hace falta explicarla para entenderla?** |
| **Interacción** `§10.1–7` | Tesler · Miller · Jakob · Proximidad numérica · Von Restorff · Poka-yoke · Keyboard-first | qué se escondió «por limpieza» · bloques de >6 · patrones reinventados · «Borrar» pegado a «Guardar» · el error como primer recurso · la tarea sin mouse |
| **Resiliencia** `§10.8–12` | Estado sucio · Datos añejos · Fallos parciales · Idempotencia visual · Postel | ¿se pierde lo tecleado? · ¿se ve la edad del dato? · ¿un lote parcial se reporta como falla total? · ¿el doble clic cobra dos veces? · ¿rechaza `1,250.00` por la coma? |

> ⭐ **La ley no se cita como etiqueta.** «Viola Hick» no es un hallazgo; «hay 23 acciones planas
> en la barra y ninguna curaduría» sí. `DESIGN.md` lo pide textual: *el mecanismo perceptual, no
> la ley suelta*.

---

## 3c. ⛔⛔ La ficha de las capas que se saltan: carga, comprensión, accesibilidad, retrabajo

Los seis cruces de §3 traen procedimiento, y los seis son de **veracidad y alcance**. Carga visual,
comprensión y accesibilidad sólo aparecían como nombres de capa, sin instrumento. **Lo que tiene
pasos se hace; lo que sólo tiene nombre se salta.** Por eso esta ficha va en **todo** informe, haya o
no hallazgos con pesos.

> **El caso (2026-11-03, `/finanzas/calendario-pagos`).** Dos auditorías seguidas miraron sólo
> veracidad y alcance, y Edgar preguntó *«¿y la carga visual, comprensión, accesibilidad? ¿eso no
> lo evalúas?»*. Medidas después, en minutos y **sin navegador**:
>
> - los avisos de error, en ámbar sobre blanco, a **2.15:1**: lo menos legible de la pantalla (uno lo
>   había escrito la misma sesión que auditaba);
> - **~70 controles y ~58 cifras** en la primera pantalla; «31 pagos» repetido **6 veces**;
> - **19 elementos ámbar con 3 significados** distintos;
> - un `aria-live` que anunciaba **~19 veces** por carga.
>
> En el repo, `--warn-fg` aparece como color de texto en **336 lugares de 144 archivos** y `--ok-fg`
> en **280 de 143** (candidatos: no todos fallan). La excusa fue «no hay pantalla viva», y **ninguna
> de las tres capas la necesita para empezar**.

⭐ **El costo de estas capas no viene en pesos, y aun así es costo.** La queja del PM del 29-oct fue
*«la interfaz abruma a la gente»*: una pantalla que abruma deja de usarse, y entonces no hay pesos
que proteger. §7 pide «cuánto cuesta en la unidad del negocio»; aquí la unidad es **conteos**
(controles, repeticiones, ratios). No se deja al final porque no traiga signo de pesos.

### Carga visual — se cuenta (en la pantalla viva o en una captura)

| Variable | Cómo se mide | Qué lo vuelve hallazgo |
|---|---|---|
| Controles accionables en la primera pantalla | contarlos, y aparte cuántos hay **por renglón** | muchas decisiones a la vez (Hick); en cada fila compiten más de 3 |
| Cifras a la vista | montos y conteos, por separado | cifras que nadie necesita para decidir |
| **El mismo dato repetido** | cuántas veces aparece cada hecho (el total, el conteo, el faltante), en cualquier forma | ⭐ la carga más barata de quitar: repetir no informa nada nuevo |
| Avisos al mismo tiempo | rojos + ámbar + banners visibles juntos | más de uno compitiendo por «lo primero» |
| Color: elementos por tono × **papeles** de cada tono | contar y escribir qué significa cada uso | un tono con más de un significado; presupuesto: neutro + acción (sólo el botón principal) + rojo (sólo lo que está mal) |
| Niveles reales de tamaño de letra | `--fs-*` de cada pieza en el CSS del componente | menos de 3 niveles (§Q.5), o lo primario del mismo tamaño que lo terciario |
| Marco contra trabajo | alto desde el borde hasta la primera fila de trabajo, entre el alto visible | el marco se come la pantalla (con nivel A se mide en px; en captura, se declara aproximado) |

### Comprensión — se lee como quien no escribió el código

| Variable | Cómo se mide |
|---|---|
| **La prueba de la frase** | escribir la pregunta que contesta la pantalla. Si hace falta «y», contesta dos: **¿cuál es la de hoy, y ocupa el lugar más grande?** |
| Rótulos falsos o ambiguos | cada rótulo contra el número o la celda que acompaña (Cruce 2), y además: ¿se puede leer de dos maneras? («captura $X»: ¿verbo o sustantivo?) |
| Términos sin definir en pantalla | listar cada término del oficio («tope», «ventana», «por confirmar»). ⛔ Lo que vive sólo en un `title` **no cuenta como definido**: sin mouse no existe |
| Números sin unidad ni sentido | signos raros («$-950.8K libre»), porcentajes topados, códigos sin rótulo («CEDIS 0000304») |

### Accesibilidad — el contraste se CALCULA, no se espera al navegador

1. **Contraste de cada token usado como color de texto**, en claro **y** en oscuro. Se sacan del
   CSS del componente los `color:var(--x)` y su fondo, se resuelven en `libs/design-tokens/tokens.css`
   y se calculan con la fórmula de WCAG. AA pide **4.5:1** para texto normal y **3:1** para texto
   grande (≥24 px, o ≥18.66 px en negritas). El instrumento, **con sus controles** (§4):

   ```js
   // node <scratchpad>/contraste.js — los dos controles TIENEN que dar 21.00 y ~4.48
   const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
   const L = (h) => { const n = parseInt(h.slice(1), 16); return 0.2126 * lin(n >> 16 & 255) + 0.7152 * lin(n >> 8 & 255) + 0.0722 * lin(n & 255); };
   const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return ((x + 0.05) / (y + 0.05)).toFixed(2); };
   console.log('CONTROL', ratio('#000000', '#FFFFFF'), ratio('#777777', '#FFFFFF'));
   console.log('--warn-fg/blanco', ratio('#F59E0B', '#FFFFFF')); // 2.15 — NO pasa como texto
   ```

   ⭐ **Ya medido:** como color de texto sobre blanco, `--warn-fg` da **2.15** y `--ok-fg` **3.30**.
   Los dos fallan AA. Para texto van `--warn-soft-fg` y `--ok-soft-fg`; los `-fg` sueltos son para
   rellenos, iconos y bordes.
2. **`aria-live` ruidosos:** cada región viva y **cuántas veces se actualiza** en una carga normal.
   Un contador que avanza por tandas habla en cada tanda.
3. **El color nunca va solo:** cada estado lleva palabra o icono, además del tono.
4. **Teclado:** la tarea se termina sin mouse; el atajo está escrito en pantalla. Por código se
   revisa que exista; recorrerlo de verdad es nivel A.
5. **Objetivos táctiles de ≥44 px** con puntero `coarse`; **`forced-colors`**, que con nivel C se
   declara NO MEDIDO.

**Cuánto de accesibilidad está cubierto** (contado el 2026-11-04 sobre `VALORES.md` §2): de **24
parámetros, 3 tienen compuerta** — `check:estilos` (que el anillo de foco exista), `check:teclado`
(filas operables) y `check:pantalla` P/TBL (ayuda en un `title`, sólo advertencia). El contraste
tiene el script de arriba, que se corre a mano. **Nunca se midieron** `forced-colors`, zoom, reflujo
a 320 px ni lector de pantalla; en el repo no hay axe, pa11y ni Lighthouse.

### Retrabajo — se cuenta en el PROCESO, no en la vista

Agregado el **2026-11-04** (Edgar). Retrabajo es todo lo que obliga a la persona a **hacer dos
veces lo mismo**: volver a capturar, corregir después, reintentar un envío, confirmar lo que el
sistema ya sabía. No se ve en una captura de la vista de entrada: aparece al recorrer el proceso
entero (§5 paso 6), y por eso se salta.

| Variable | Cómo se mide | Qué lo vuelve hallazgo |
|---|---|---|
| **Perder lo capturado** | teclear algo y salir por el menú, por `Esc` y recargando | sale sin preguntar «¿Descartar cambios sin guardar?» |
| **Doble envío** | doble clic rápido en cada botón que escribe | se manda dos veces, o el botón no se apaga en el **primer** clic |
| **Lote parcial** | forzar una falla en 1 de N (simulando la respuesta, con escrituras bloqueadas) | se reporta como falla total, o los que fallaron **no quedan seleccionados** para reintentar |
| **Dato pedido dos veces** | listar cada dato que la persona teclea en el proceso | uno ya estaba capturado o el sistema ya lo sabía (WCAG 3.3.7) |
| **Corregir después** | meter `1,250.00`, `$1250`, un espacio al final, un RFC mal | se rechaza lo que se entiende, o el error llega **al enviar** y no al salir del campo |
| **Clics que sólo confirman** | contar los clics del proceso con **N registros**, separando los que deciden | hay clics que confirman algo que el sistema ya sabía (caso: Pagos, 30 → 6) |
| **Proceso que no termina** | comparar los endpoints del controlador con los que llama la pantalla | una acción existe en el backend y la pantalla no la ofrece (caso: `fallo` y `cerrar`) |

⛔ **Hoy el retrabajo se audita sólo en la pantalla, a mano.** No existe una métrica de retrabajo
medida en producción: lo pendiente está en §8. Un hallazgo de retrabajo cuesta **en clics, en
capturas repetidas o en registros duplicados**, y ésa es su unidad para §7 punto 3. Perder o
duplicar trabajo es 🔴 en el veredicto de §3d.

⛔ **Sin pantalla viva, la ficha se entrega igual.** Contraste, aria, color solo, términos y
repeticiones salen del código y de una captura. Lo que de verdad pide nivel A (px reales, recorrido
con teclado, `forced-colors`, lector de pantalla, el recorrido de retrabajo) va en una línea
**«NO MEDIDO»**, nunca se omite.

---

## 3d. ⭐ La tabla de valores — el contrato entre diseño y desarrollo

Nace el **2026-11-04** de un pedido de Edgar: los parámetros de evaluación, **con los valores que
usa un diseñador** al entregar y que un dev puede comprobar. Hasta hoy los umbrales estaban
repartidos en `tokens.css`, `DESIGN.md` (1,704 líneas) y el estándar; quien evaluaba los recordaba
a medias o los sacaba de la literatura general, que en varios casos **no es el valor de esta suite**
(el clásico «LCP < 2.5 s» contra la regla de Edgar: **una consulta de más de 500 ms no funciona**).

**Dónde están los valores:** en [`VALORES.md`](VALORES.md), junto a esta skill — **leelo entero
antes de evaluar**, no por grep. Son 18 secciones: veracidad · contraste y accesibilidad ·
visibilidad · jerarquía y tipografía · espacio y responsivo · capas · color · tablas · formularios
· texto y formatos · carga · movimiento · gráficas · IA · rendimiento · pruebas con personas · las
**12 contradicciones entre fuentes** · lo que todavía no tiene instrumento.

Cada renglón trae **Pasa** (el valor que lo aprueba), **Nivel** (la evidencia mínima, §1),
**Instrumento** (qué lo comprueba hoy) y **Fuente** (la ley que cobra, §7 punto 4).

⭐ **La columna Instrumento es la que más enseña:** de **165 renglones, 132 se comprueban sólo a
mano** (contado el 2026-11-04). Una compuerta en verde no prueba el renglón — casi todas miden **presencia** de una
pieza, no que la pieza diga la verdad. Y tres instrumentos que parecen cubrir algo no corren:
`check:pantalla` no está en el CI, y `check-voseo.js` y `check-sucursal-pipe.js` no están
conectados a ningún carril.

⛔ **Los valores que más se equivocan de memoria** (los dos primeros los equivocó esta misma
sección el día que nació):

- el anillo de foco va con **`--focus-ring`**; `--action-ring` es el halo y como `outline` da 1.44:1;
- `--action` en claro es **`#C8401A`** (5.00:1 con blanco) desde el 2026-10-26, no el sunset `#F05A28` (3.39:1);
- la consulta de carga es **< 500 ms**, no el «LCP < 2.5 s» de la literatura;
- el oscuro de Operations es zinc **`#09090B` / `#18181B`**, no el `#111111` que todavía dice `DESIGN.md`.

### Lo que el diseño entrega para que esto se pueda evaluar

Un diseño (en Figma, en Stitch o en papel) que llega sin esto **no se puede evaluar contra la
tabla**, y lo que falte se va a inventar al construirlo:

1. **Las ocho preguntas de [`diseno` §0b](../diseno/SKILL.md)**, contestadas por escrito, y la
   prueba de la frase.
2. **Primario · secundario · terciario** nombrados, con su token `--fs-*` / `--fw-*`.
3. **Sólo tokens**: ningún color, espacio, radio o duración fuera de las escalas de `VALORES.md`.
4. **Todos los estados**: `hover` · `focus-visible` · `active` · `disabled` · cargando · vacío ·
   falló · dato añejo · lote parcial. El camino feliz solo no se evalúa.
5. **Claro, oscuro y `forced-colors`**, y la variante `pointer: coarse` si la usa `apps/vendor`.
6. **El proceso entero con N registros**, no la vista de entrada con uno (§5 paso 6).
7. **El texto literal**, en tuteo: títulos, vacíos con su acción, errores con «Reintentar»,
   sucursales por nombre. Un «Lorem ipsum» o un «No data found» en el diseño se vuelve el texto final.
8. **Los casos de borde dibujados**: un monto de 8 dígitos, un nombre de 80 caracteres, la lista
   vacía, la lista topada («10 de 428») y el ancho de 390 px.

### El veredicto — por capa, nunca un promedio

⛔ **No se calcula un puntaje global.** Un promedio deja que diez renglones visuales en verde tapen
una cifra falsa, que es exactamente lo que el estándar prohíbe: *una pantalla hermosa que publica
un número falso ya hizo daño*. El veredicto se da por capa y en orden:

| Resultado | Cuándo |
|---|---|
| 🔴 **No pasa** | **cualquier** ✗ en Veracidad (§1); un ✗ en Visibilidad que esconde lo que define el estado (§3); un ✗ en Formularios que **pierde o duplica trabajo** (cambios sin guardar, doble clic, lote parcial reportado como total); o IA que actúa sola sobre dinero (§14) → bloquea pasar C3 a 🚀 (§9) |
| 🟠 **Pasa con deuda** | ✗ en Contraste y accesibilidad, Jerarquía, Color, Tablas, el resto de Formularios, Texto, Carga, Gráficas o Rendimiento: se arregla en la fase |
| 🟡 **Pasa con deuda menor** | ✗ sólo en Espacio, Capas o Movimiento: deuda con nombre |
| ✓ **Pasa** | ningún ✗ **y** los NO MEDIDO escritos, con su nivel faltante |

Los números de sección son los de `VALORES.md`.

⚠️ Un informe con todos los renglones en ✓ y ningún NO MEDIDO, hecho sin pantalla viva, **es falso
por construcción**: la mitad de la tabla pide nivel A.

---

## 4. ⛔⛔ Disciplina de instrumento

**Tres instrumentos fallaron en una sola sesión**, y los tres habrían metido una conclusión falsa
en el informe:

| Instrumento | Qué dijo | Qué era |
|---|---|---|
| `scrollHeight` | «hay 269px de scroll» | `overflow-y:hidden` propagado: la rueda no movía nada |
| helper de contraste | «el título es invisible, 1.05» | parseaba `color(srgb …)` con la fórmula de `rgb(0-255)`; el valor real ~19:1 |
| emparejador de etiquetas | devolvía la línea de apertura para todo | regex mal armada — **dos veces seguidas** |

**La regla, y es corta:**

> ⭐⭐ **Todo instrumento que escribas arranca con un CONTROL: una pregunta cuya respuesta ya
> conocés por otro camino. Si no acierta el control, el instrumento se tira — no la medición.**

```js
// Así se ve un control que sirve:
console.log('CONTROL 1206-2081 (todo el diálogo):', balance(1206, 2081), ' <- debe dar neto 0');
```

Y dos corolarios que ya costaron:

- ⛔ **Si una compuerta te dice «esto no es tuyo» sobre un archivo que SÍ tocaste, no le creas.**
  `check-template-types` clasificó 4 errores míos como «de otras sesiones» porque mis cambios
  estaban sin commitear. **Un verde sobre el universo equivocado se lee igual que un verde.**
- ⛔⛔ **«tipa (0 errores)» de `check:pantalla` NO tipa la plantilla, y `check-template-types.js`
  sin commits pendientes revisa el árbol COMMITEADO.** Medido el 2026-10-20 con un control
  (`{{ metodoQueNoExiste() }}` en `/finanzas/caos`): las dos dijeron verde. `npx ngc -p
  apps/view/tsconfig.app.json --noEmit` sí lo marcó (`TS2339`). Para lo que acabás de escribir,
  ése es el instrumento — y arrancalo con el mismo control.
- ⛔ **Cruzá toda cifra nueva contra una que ya mediste.** Un conteo diario de «178 capturas» convivía
  con un total de 236 filas en todo el libro: **imposible, y se reportó igual**. El cruce lo habría
  cazado en el momento (el real era 40).

---

## 5. El recorrido, en orden

⛔ **Primero el diseño en grande, después los detalles** (Edgar, 2026-10-26: *«revisa el diseño en
general, estructura, colores, jerarquía de información; no puedes basar tu diseño en pequeñas
cosas»*). Antes de cualquier acento o ratio suelto, contesta con la pantalla viva:

0. **El análisis de propósito de [`diseno` §0a](../diseno/SKILL.md)** (los doce pasos: propósito,
   quién entra, estado real medido, mapa de desglose…), con el ejemplo resuelto de Pagos. Una
   auditoría que no sabe para qué existe la pantalla audita celdas. Dentro de él van **las ocho
   preguntas de [`diseno` §0b](../diseno/SKILL.md)**, contestadas por escrito ANTES de lo demás: qué debe ver el usuario y en qué orden · qué no · qué accesibilidad necesita la
   información · si está ligada a otro proceso (¿se ve el folio de origen y de destino?) · si este
   proceso la debe ver · quién sigue y cómo se entera · qué puede salir distinto y su salida · qué número
   va a mejorar. *Caso (2026-10-29): `/compras/oc-abiertas` arrancaba por la orden más vieja y
   no decía de qué requisición salía cada OC; se auditó la celda y no se hizo esta pregunta.*
0b. **El tipo de la pantalla** ([`TIPOS_DE_PANTALLA.md`](../../../docs/TIPOS_DE_PANTALLA.md)): el que declara en
   `scripts/tipos-de-pantalla.json` o, si no declara, el que decide la pregunta de la persona. Contrasta lo que
   va arriba, lo que lleva y lo que no lleva contra la anatomía de su tipo. Una pantalla que hace el trabajo
   de dos tipos es hallazgo de **estructura**, no de detalle. *Cifra: de 41 pantallas leídas el 2026-12-07,
   15 hacían el de dos o tres.*
1. **Estructura:** ¿cuánto de la primera pantalla es marco y cuánto trabajo? (medir dónde empieza el trabajo).
2. **Jerarquía:** mide la escala tipográfica REAL de lo que contesta la pantalla contra lo que la rodea.
   Si un encabezado de columna es más grande que el veredicto, ése es el hallazgo principal.
3. **Color:** ¿cuántos roles cumple el color de acción? Cuenta los elementos. Si son decenas, no significa nada.
4. **Agrupación:** ¿se agrupa con espacio o con cajas? Cuenta los contenedores anidados.
5. **Flujo por rol:** ¿qué ve primero cada persona que entra, y es lo suyo?
6. **El proceso ENTERO, no la vista de entrada** (Edgar, 2026-10-26: *«desde que entro al módulo
   hasta que termino el proceso»*). Cada paso, cada diálogo, **el botón principal apretado** (¿hace
   algo visible?), **un guardado que falla** (¿la pantalla sigue mostrando lo que no se guardó?) y
   **cada estado del dato** — a medio preparar, autorizado, con un pago rebotado. Si el estado no
   existe hoy, se **simula** transformando la respuesta GET en el navegador y se **bloquean las
   escrituras** (`page.route`: todo lo que no sea GET → 403). *El caso: en `/finanzas/calendario-pagos`
   la vista de entrada se veía bien; con datos, la tabla se encimaba, el botón principal no hacía nada
   y un pago rebotado no aparecía en el veredicto.*
7. **Los cuatro principios del PM** (Edgar, 2026-10-26: *«la menor cantidad de interacción humana, la
   menor cantidad de colores innecesarios, accesibilidad y visibilidad de información en todo
   momento, opción de desglose»*). La ley está en `ESTANDAR_DE_INTERFACES.md` §2.5, §3.10 y §4.7;
   aquí, cómo se mide cada uno:
   - **Interacción:** cuenta los clics para terminar el proceso con N registros (no con uno) y
     separa los que DECIDEN de los que sólo confirman algo que el sistema ya sabía. Y compara los
     endpoints del controlador contra los que la pantalla llama: *en Pagos, `fallo` y `cerrar`
     existían y la pantalla no los ofrecía — el proceso no se podía terminar.*
   - **Color:** cuenta elementos con color por tono y los papeles que cumple cada tono. Presupuesto:
     neutro + acción (sólo el botón principal) + rojo (sólo lo que está mal).
   - **Visibilidad:** cuenta lo que está plegado al entrar y cuánto texto esconde; el texto cortado
     con «…»; y las cifras que animan (un conteo de 900 ms publica montos que no existen).
   - **Desglose:** todo total tiene que abrirse a sus renglones sin salir de la pantalla.
8. **La ficha de §3c** —carga, comprensión, accesibilidad y retrabajo, con cifra—, en **todo** informe. Es la
   parte que se salta cuando nadie la pide, y es la que dice si la pantalla abruma.
9. **La tabla de valores de §3d**, renglón por renglón (✓ · ✗ · NO MEDIDO), y su **veredicto por
   capa**. Es lo que permite que un diseñador y un dev lleguen a la misma conclusión.

Los detalles (acentos, un ratio, 10 px) van **después**, como síntomas de esto. *El caso:
`/finanzas/calendario-pagos` — se entregaron 12 detalles y no se dijo que el veredicto medía 14 px
contra 16 px de los encabezados de columna, ni que había 47 textos en naranja de acción.*

```bash
# 1 · ¿La pantalla usa el sistema, o es deuda? Cero hits = el hallazgo principal es ése.
M=apps/view/src/app/modules/<ruta>
for p in app-load-state app-metric-strip app-freshness-pill app-side-peek app-segmented \
         app-context-help app-page-tabs surf-table comm-num p-tag p-table; do
  printf "%-22s %s\n" "$p" "$(grep -rho "$p" $M | wc -l)"
done

# 2 · El contrato de producto (10 reglas). Desde [AUD.3] frena el push si sumás una falla NUEVA.
npm run check:pantalla -- <modulo>     # una, con chequeo de tipos (~10 s)
npm run check:pantalla                 # el barrido: sólo lo nuevo pone rojo
#   desde [EA.2.8] la receta depende del tipo; un aviso TIP.* se lee como pregunta, no como falla
npm run check:tipo-pantalla            # el tipo declarado existe en la tabla firmada
npm run check:texto                    # texto prohibido por el vocabulario: código interno, tablas, error crudo

# 3 · Las compuertas estáticas
npm run check:templates                # el literal cierra, el CSS parsea
node scripts/check-template-types.js   # ⭐ los tipos DENTRO de la plantilla (NG8001, NG8007…)
npm run check:estilos                  # escala --fs-*, hex crudo, foco sin anillo

# 4 · Los seis cruces de §3. Acá está lo que las compuertas no ven.

# 5 · La ficha de §3c: contraste de cada token de texto (script con controles), aria-live,
#     conteos de carga sobre la pantalla o una captura, la prueba de la frase.

# 6 · Sólo con nivel A: medí la pantalla viva (chrome-devtools / playwright).
```

⚠️ **`vitest` NO tipa las plantillas y `check:pantalla` tampoco.** Un `<p-sortIcon>` que en PrimeNG
v22 se llama `p-sort-icon` pasa las dos y muere en `Build & typecheck`. **Corré
`check-template-types.js`** — es la única local que lo ve.

---

## 6. Trampas que ya cobraron, al auditar

- ⚠️⚠️ **Un acento grave en un comentario dentro de `template:` o `styles:` cierra el literal.** Ya
  pasó **14 veces**. Con número par de acentos el archivo parsea y revienta después, así que
  `check:templates` **pasa en verde**. El barrido que sirve, pase lo que pase (el acento grave va
  entre comillas simples para que el shell no lo expanda):

  ```bash
  git diff -U0 -- <archivo> | grep "^+" | grep '`'
  ```

- ⛔ **Reusar un nombre de propiedad en una clase larga no da error: gana la última declaración.**
  `grep -n "<nombre>"` **antes** de nombrar cualquier miembro en un componente de >1,000 líneas.
  (Costó: `opcionesCaja` ya existía en un componente de 8,000 líneas.)
- ⚠️ **Un doble que nombra un método que el servicio no tiene no simula nada**: el componente llama
  al real y la prueba verde mide el camino sano. (Costó: `recurrentes` en vez de
  `recurrentesSinRegla`.)
- ⚠️ **Mover algo a un panel angosto activa `@container` AJENAS** (reglas móviles de `styles.css`) y
  rompe tablas que nadie tocó.
- ⚠️ **La indentación miente** en archivos que pasaron por refactors. Para delimitar un bloque,
  contá etiquetas con substrings literales y **validá el conteo sobre el bloque entero** (neto 0).

---

## 7. Cómo se entrega un hallazgo

Cada uno lleva las cuatro, o no se entrega:

1. **Qué está mal**, en una frase, desde la silla de quien usa la pantalla.
2. **Con qué se midió** — nivel A, B o C. Si es C y es visual: **«sin validación visual»**.
3. **Cuánto cuesta**, en la unidad del negocio. *«148 filas invisibles por $1,943,998.57»* mueve;
   *«falta paginación»* no.
4. **Qué regla de `DESIGN.md` cobra**, con su sección. Un hallazgo sin regla es una opinión.

⛔ **Y lo que no se pudo medir se DECLARA, nunca se dibuja como cero ni como verde** (ADR-056).

⛔ **El informe no está completo sin la ficha de §3c ni la tabla de §3d con su veredicto por
capa**, aunque ninguno de sus renglones traiga pesos. En carga y comprensión, el punto 3 («cuánto cuesta») se dice en conteos: *«“31 pagos”
repetido 6 veces»*, *«avisos de error a 2.15:1»*.

---

## 8. Lo que esta skill NO cubre todavía

Declarado para que nadie lo dé por hecho:

- ⛔⛔ **`check:pantalla` SÓLO MIRA `apps/view`.** Su `ROOT` está fijo en
  `apps/view/src/app/modules`, así que **`apps/portal` y `apps/vendor` no tienen ninguna
  compuerta de contrato de producto**. Medido el 2026-10-20:

  | App | Pantallas | Compuerta de contrato |
  |---|---:|---|
  | `apps/view` | 267 | ✅ `pantalla` |
  | `apps/vendor` | 17 | ❌ **ninguna** |
  | `apps/portal` | 9 | ❌ **ninguna** |

  ⚠️ Y por eso la línea base «247 de 267 con falla» **es de una sola app**, no del repo. Las 26
  pantallas de las otras dos no están medidas: **no se sabe si cumplen**, que no es lo mismo que
  decir que cumplen (ADR-056). ⭐ Se agrava porque `DESIGN.md` ya declara que esas dos apps tienen
  **0 componentes compartidos** — o sea que son justo donde más probable es que haya deuda.
  ⚠️ Y `apps/portal` es **Storefront**, otro surface: varias reglas de acá (densidad compacta, sin
  ilustraciones) **no aplican tal cual**. Extender la compuerta no es cambiar una ruta.

- **`[AUD.4]` contraste** — cero compuertas. Ni WCAG AA ni `forced-colors` (Alto Contraste de
  Windows, que `DESIGN.md` llama «el tercer modo» y la flota **es** Windows). Hoy se mide a mano,
  con el script de §3c. Línea base del 2026-11-03: `--warn-fg` (2.15:1) como color de texto en
  **336 lugares de 144 archivos**, `--ok-fg` (3.30:1) en **280 de 143**. Son candidatos, no fallas
  confirmadas: falta saber el fondo y el tamaño de cada uno.
- **`[AUD.5]` sencillez** — las 7 leyes de §10 son BINDING y automatizables (Miller: >6 campos sin
  separador · Tesler: datos vitales tras acordeones · Von Restorff: destructiva nunca en `--action`
  · Hick: `⌘K` con 20+ destinos) y ninguna tiene instrumento.
  ⭐ **El primer candidato ya está nombrado por el Cruce 1**: *toda cifra publicada en un encabezado
  tiene que poder recorrerse en su lista*. Esa sola habría cazado las 148 filas invisibles.
- **Accesibilidad automática** — 3 de 24 parámetros con compuerta (§3c). ⭐ **La propuesta más
  barata:** `@axe-core/playwright` dentro de las pruebas e2e de Playwright que ya existen
  (`e2e/`). Cubriría de una vez contraste calculado sobre lo pintado, etiquetas, ARIA y `scope` de
  tablas. ⚠️ Esas pruebas corren a mano y no están en el CI: conectar axe sin conectarlas no frena
  nada. Pendiente de decidir; no hay item en el tracker.
- **Métrica de retrabajo en producción** — **no existe** (Edgar, 2026-11-04: medirla). Tres
  señales propuestas, ninguna medida todavía; todas en sólo lectura contra prod:

  | Señal | Dónde | Qué tiene que resolverse antes de creerla |
  |---|---|---|
  | **Envíos rechazados**: tasa de 4xx por ruta que escribe (`POST`/`PUT`/`PATCH`) | `analytics.ui_usage` (`fecha · metodo · ruta · role_name → hits, errores_4xx`); lector: `.claude/skills/pm/uso.js` | ⚠️ el 4xx **no distingue el código**: un 400/422 (validación) es retrabajo, un 401/403/404 casi nunca. Hipótesis hasta separar por código |
  | **Correcciones**: registros cancelados, revertidos o editados poco después de crearse | las tablas de cada módulo | primero averiguar qué tablas guardan el estado y **la fecha del cambio**; sin esa fecha no se puede medir |
  | **Duplicados**: el mismo registro capturado dos veces en minutos | las tablas de cada módulo | definir «el mismo» por tabla (folio, importe, persona, hora) y probarlo con un control negativo |

  El entregable sería **una lista de pantallas ordenada por retrabajo medido**, para auditar a mano
  primero donde más cuesta. ⛔ Hasta que exista, «esta pantalla no genera retrabajo» **no se puede
  afirmar**: se escribe NO MEDIDO.

---

## 9. Revisión de diseño de un PLAN — antes de que exista la pantalla

Nace el **2026-10-26** de un pedido de Edgar: *«toma el rol [de diseñador UI crítico] y a cada plan
de cada módulo genérale las observaciones y agrégalas a las fases»*. La razón es de costo: una
columna rotulada «Origen» que muestra otra cosa se corrige en el plan con una línea; en la pantalla,
después de que alguien la creyó, cuesta una auditoría y una reescritura.

**Cuándo:** al escribir el plan (paso 2 de [`METODO_DE_TRABAJO.md`](../../../docs/METODO_DE_TRABAJO.md))
y **antes del primer item C3**; otra vez si cambia el alcance de C3.

**Qué es y qué no:**

- Es **nivel C por definición**: se lee el plan, no la pantalla. Nada visual se afirma como medido.
- ⛔ **No se audita la pantalla en esta pasada** — ni `check:*`, ni navegador, ni base. Eso es §5.
- Si la fase ya está construida, cada observación es **un criterio a verificar** en la pantalla, no
  un defecto medido, y así se escribe.

**Dónde y con qué forma:** al final del plan principal de la fase, una sección
`## Observaciones de diseño UI — revisión del plan (AAAA-MM-DD)`. El ejemplo canónico es la de
[`FASE_ECA_ESTADO_CUENTA_ACREEDORES.md`](../../../docs/IMPLEMENTACION/FASES/FASE_ECA_ESTADO_CUENTA_ACREEDORES.md):

1. La nota de evidencia (nivel C) y la escala de severidad.
2. **La prueba de la frase** (estándar §4.0b): la pregunta que contesta cada pantalla, en una
   oración. Si necesita «y», es conflación y se propone el corte.
3. **La jerarquía propuesta** (§Q.5): primario · secundario · terciario, en una línea.
4. Una tabla `# · Sev · Observación y costo · Ley · Criterio de aceptación`, con ids `XX.UI.n`,
   **6 a 14 por plan**, la más cara primero.

| Sev | Qué significa |
|---|---|
| 🔴 | la pantalla afirmaría algo falso, escondería lo que importa o perdería/duplicaría trabajo → **bloquea pasar C3 a 🚀** |
| 🟠 | se resuelve dentro de la fase |
| 🟡 | mejora; si no entra, deuda con nombre |

**La vara**, la misma de §7 adaptada al papel:

- ⛔ **Si la observación serviría igual para cualquier otro plan, no va.** «Agregar `LoadState`»
  sólo entra si el plan describe algo que lo contradice, citando dónde.
- El costo va **con las cifras que el propio plan midió**, y con su fecha si son viejas. No se
  inventan cifras.
- La ley se cita **por su mecanismo**, nunca como etiqueta.
- El criterio nombra **la pieza del sistema** que lo resuelve y, si hay texto para la pantalla, el
  texto literal en tuteo mexicano.
- Orden de búsqueda: **veracidad primero** (rótulos, cifras recorribles, ceros que son «no medido»,
  universos y **unidades**), después alcance, comprensión, sencillez y respeto, y al final los no
  negociables (sucursal por nombre, dark + `forced-colors`, IA que se ve como propuesta de un
  motor, ≥44 px en `coarse`).
- Lo que el plan **declara como hueco o hipótesis** es el lugar más probable de una 🔴: la pregunta
  es si la pantalla lo va a declarar o lo va a dibujar como dato firme.

**Después:** las 🔴 se vuelven items de C3 al abrir esa capa, y la revisión en nivel A (§5) es la que
las da por cerradas — nunca la revisión del plan.
