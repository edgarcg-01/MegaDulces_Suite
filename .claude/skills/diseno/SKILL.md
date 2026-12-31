---
name: diseno
description: Sistema de diseño "Mercado" de Mega Dulces. OBLIGATORIO antes de crear o editar cualquier archivo frontend del monorepo (componente Angular, template, styles, CSS, tokens) y para todo review, auditoría o rediseño de una pantalla. Reemplaza a las skills genéricas de diseño instaladas en este repo. Se invoca con diseño, frontend, UI, UX, pantalla, componente, tabla, card, KPI, dark mode, tokens, accesibilidad, DESIGN.md, "revisá esta pantalla", "está feo", "no llena el ancho".
---

# Mercado — el sistema de diseño de esta suite

> ⭐⭐ **Arriba de todo esto está [`docs/ESTANDAR_DE_INTERFACES.md`](../../../docs/ESTANDAR_DE_INTERFACES.md):**
> cuándo una interfaz está bien, para cualquier app, sin hablar de colores ni componentes. Su ley 0
> —*nada afirma lo que no es, y todo lo que importa se puede alcanzar*— es de la que derivan las
> reglas de acá. `DESIGN.md` y esta skill son **cómo se cumple ese estándar con el sistema
> «Mercado»**; si se contradicen, gana el estándar.

> ⛔⛔ **Antes que cualquier otra cosa de esta skill: [`docs/REGLAS_DE_INTERFAZ.md`](../../../docs/REGLAS_DE_INTERFAZ.md)**
> (la hoja corta, 22 reglas, menos de 6 KB) y, al escribir cualquier texto que vea el usuario,
> [`docs/VOCABULARIO_DE_PANTALLA.md`](../../../docs/VOCABULARIO_DE_PANTALLA.md). Léelas enteras: son lo
> que más retrabajo ha costado. Lo de abajo es el detalle; si algo de abajo choca con la hoja, gana la
> hoja, y si la hoja choca con el estándar, gana el estándar. *Por qué existe: la guía completa no cabe
> en lo que se lee de una vez y se cumplía a medias ([investigación EA, 2026-12-07](../../../docs/IMPLEMENTACION/FASES/FASE_EA_ANEXO_QUE_NOS_FALTA_PARA_GENERAR_BUENAS_INTERFACES_2026-12-07.md)).*

`DESIGN.md` (raíz del repo) es la fuente operativa y es **binding**. Esta skill no lo reemplaza: lo
vuelve ejecutable. Dice **qué medir antes de opinar, en qué orden revisar, y qué comando lo prueba**.

---

## 0. Esta skill gana sobre las genéricas

Este repo tiene instaladas `high-end-visual-design`, `design-taste-frontend`, `minimalist-ui`,
`brandkit`, `emil-design-eng` y otras. **No se usan acá.** Empujan decoración, sombras pesadas,
tipografía expresiva y "momentos editoriales": exactamente lo que la superficie Operations prohíbe.
Si una de ellas se activa junto con ésta, manda ésta. Lo único que se les toma es vocabulario, nunca
una decisión.

---

> ⭐⭐ **¿Vas a JUZGAR una pantalla en vez de construirla? Cargá
> [`auditoria-diseno`](../auditoria-diseno/SKILL.md).** Esta skill dice cómo se construye; aquélla,
> cómo se encuentra lo que está mal en algo que ya existe — y son oficios distintos. Trae los **seis
> cruces que ninguna compuerta hace** (un rótulo que miente, una lista que esconde el 40 % de sus
> filas, un contenedor cuyo nombre cubre un tercio de lo que contiene), la disciplina de instrumento
> y los tres niveles de evidencia. Nace el 2026-10-20, después de que el usuario encontrara
> **preguntando** tres defectos graves que una auditoría hecha sólo con esta skill no vio.

## 0a. ⛔⛔ El análisis empieza por el PROPÓSITO, no por los defectos (PM, 2026-11-04)

> *«El análisis debe venir desde cómo armar una pantalla, cuál es el propósito de la interfaz, qué
> debe ver el usuario; el usuario debe tener accesibilidad a cada información (desglose,
> información tras información). Debemos hacer esas cuestiones antes de generar esa interfaz.»*
> — Edgar

**El caso:** `/finanzas/calendario-pagos` tuvo tres rondas de parches y un rediseño en diez días
(`[PGP.48]`–`[PGP.53]`). Cada ronda arregló lo que se veía mal. Ninguna midió que **104 de 109
pagos armados estaban detenidos en PREPARAR**, el paso que la pantalla ponía en tercer lugar, ni
que reordenar fallaba **4 de cada 10 veces**. Eso no se ve auditando celdas: se ve preguntando
primero para qué existe la pantalla.

**Los doce pasos, por escrito y en este orden**, antes de la primera línea de plantilla. Cada uno
se apoya en el anterior; los pasos 4–9 son las cinco primeras preguntas de §0b, ahora con su base:

| # | Paso | La salida que se escribe |
|---|---|---|
| 1 | **Propósito** | el ACTO que la pantalla cierra, y la prueba de la frase (una pregunta, sin «y») |
| 2 | **Quién entra y con qué pregunta** | roles (de `MATRIZ_ACCESOS.md`) × paso del proceso × lo que hizo, **medido** en `analytics.ui_usage` (`node .claude/skills/pm/uso.js <ruta>`). ⛔ Si la pantalla es **de celular**, `ui_usage` no sirve (no sabe el dispositivo): `node .claude/skills/pm/uso-movil.js '^/<ruta>'` da persona-días en celular contra computadora — el Arqueo daba 31/31 días en `ui_usage` y en celular es 9 contra 685 |
| 3 | **El estado real** | dónde está detenido el trabajo hoy, con cifras de prod en sólo lectura. ⭐ El cuello que salga de aquí es lo primero que ve la persona |
| 4 | **Qué ve, en qué orden (nivel 0)** | lo que define el estado, sin clic, completo, con UN botón |
| 5 | **Qué no ve** | tabla: pieza de hoy → decisión → por qué |
| 6 | ⭐ **El mapa de desglose** | tabla: **cada cifra** → dónde se abre → qué contiene → endpoint que ya existe. Nivel 1 en la fila, nivel 2 en side-peek, nivel 3 otra pantalla. Una cifra sin fila aquí no se puede recorrer |
| 7 | **Accesibilidad de la información** | a cuántos clics está cada dato, por nombre, buscable, en qué orden, sin mouse, sin color. ⭐⭐ **Y el DOCUMENTO FUENTE** (Edgar, 2026-11-04: *«¿puedo ver la factura en PDF o imagen? ¿el folio interno para ubicarla?»*): desde **cada lugar donde aparece** un documento —no sólo desde uno— se **ve** su archivo y se **ubica** por su folio interno y el del tercero. Donde no hay archivo, se dice qué hay (UUID) o por qué no. Medir la cobertura (cuántos tienen archivo) es parte del paso 3 |
| 8 | **Ligas con otros procesos** | de dónde viene y a dónde va; folio de origen y de destino en la fila; ligas rotas nombradas |
| 9 | **¿Le toca a esta pantalla?** | qué vive aquí, qué se abre en otra y qué se pide a otra área |
| 10 | **La maqueta** | ASCII o captura, con lo que cambia contra hoy y lo que se conserva (las decisiones previas de Edgar se respetan) |
| 11 | **Criterios de aceptación** | de `auditoria-diseno/VALORES.md`, medibles en la pantalla viva |
| 12 | **Lo que la interfaz NO puede resolver** | huecos de dato (C0), de permisos o de otra área — se dicen PRIMERO, porque deciden el orden del trabajo |

⭐ **El ejemplo resuelto, con datos de prod:** [`EJEMPLO_CALENDARIO_PAGOS.md`](EJEMPLO_CALENDARIO_PAGOS.md).

## 0b. ⛔⛔ El cuestionario ANTES de generar — y otra vez al terminar (PM, 2026-10-29)

> *«Siempre tienen que auditar a la hora de generar una interfaz: qué debe ver el usuario, qué no,
> qué accesibilidad necesita la información, si está ligada a otro proceso, si este proceso la debe
> ver. Tienen que generarse ese cuestionamiento.»* — Edgar, después de encontrar él los errores.

Las ocho preguntas (cinco del 2026-10-29 y tres que Edgar aprobó el 2026-12-30) se **contestan por
escrito** (en el plan, el commit o el doc de fase) **antes** de la primera línea de plantilla, y se
vuelven a contestar con la pantalla terminada. Una pantalla
cuyo autor no puede contestarlas en una línea cada una no está diseñada: está maquetada.

| # | Pregunta | Qué obliga a decidir |
|---|---|---|
| 1 | **¿Qué debe ver el usuario al entrar, y en qué ORDEN?** | La tarea o decisión de esa persona. El orden por defecto es el de **lo que viene a buscar** —casi siempre lo que acaba de hacer, o sea lo más nuevo primero—, no el que dejó el código anterior |
| 2 | **¿Qué NO debe ver?** | Lo que no decide nada sale de la vista; si importa, queda a un clic con su conteo. Cada pieza (pastilla, color, botón, pestaña, aviso) se gana su lugar: antes de agregar, **quitar o derivar** |
| 3 | **¿Qué accesibilidad necesita la información?** | A cuántos clics, ordenada cómo, buscable, desglosable, por nombre y no por código. Un clic que la persona da SIEMPRE (reordenar, filtrar, abrir) es un defecto del default |
| 4 | **¿Está ligada a otro proceso?** | De dónde viene y a dónde va: el folio de origen y el de destino se ven **en la fila** y se abren. Si los datos ya traen la liga y la pantalla no la muestra, es un hueco, no un detalle |
| 5 | **¿Este proceso la debe ver?** | ¿Le toca a esta pantalla y a este rol, o vive en otra? Dos listas del mismo hecho (o una pestaña de algo muerto) se funden en una |
| 6 | **¿Quién sigue y cómo se entera?** | Al terminar, la pantalla dice qué se hizo, qué sigue y de quién es, con su enlace; y a esa persona le aparece en su pantalla. «Pídele a un administrador», sin que nada le avise a él, es un relevo roto |
| 7 | **¿Qué puede salir distinto, y cuál es su salida?** | Las tres o cuatro formas en que el caso real se sale del perfecto (llegó de más, falta un dato, se canceló). Cada una dice desde cuándo está así, quién la resuelve y con qué botón. Lo que no tiene salida aquí se va al teléfono o a Excel |
| 8 | **¿Qué número va a mejorar?** | Uno solo, con su valor de hoy: clics con N casos, minutos, rechazos, detenidos. Si nadie lo ha medido, se escribe NO MEDIDO y cómo se va a medir. Que guste no prueba que se trabaje mejor |

> **El caso que la creó (2026-10-29, `/compras/oc-abiertas`, `[PQ.28]`–`[PQ.30]`).** Una sesión de
> Claude «simplificó» la pantalla y el PM encontró, mirándola, lo que el cuestionario habría cazado:
> - **(1)** la lista arrancaba por la orden **más vieja** (orden heredado del código): para ver la
>   OC que acababa de salir había que reordenar — **un clic extra cada vez**;
> - **(4)** la OC **no decía de qué requisición salió**, aunque el dato existía (13 OC con
>   requisición de la Suite y 22 con la de Kepler, medido ese día);
> - **(2)** la sesión pulió celdas (color, pastillas) y dejó **~17 piezas de marco** antes de la
>   primera fila: arregló detalles cuando el problema era la estructura;
> - **(5)** «Internas» y «Kepler» eran dos pestañas del mismo hecho: 205 órdenes internas decían
>   «abierta» para siempre junto a las verdaderas.
>
> Ninguna compuerta (`check:pantalla`, `ngc`, vitest) dijo nada: las cinco preguntas no tienen
> instrumento. Por eso se contestan por escrito, siempre.

### La ficha va en el commit (`[EA.2.4]`, 2026-12-07)

Escríbela **antes** de generar (es la misma del plan) y pégala en el mensaje de todo commit que agrega o
cambia un `*.component.ts` o un `.html` de `apps/{view,vendor,portal}/src/app/`, una línea por respuesta:

```
Ficha de pantalla: /compras/oc-abiertas
1. Ve, en orden: la OC que acaba de salir, arriba; luego las que esperan proveedor
2. No ve: las internas cerradas (a un clic, con su conteo)
3. Alcance: buscable por folio y proveedor; la requisición de origen a un clic
4. Ligas: viene de la requisición (folio en la fila), va a la recepción
5. Le toca: sí; el pago vive en Calendario de pagos
6. Sigue: quien recibe en la sucursal; le aparece en Recibir compra
7. Distinto: el proveedor no la surte → se cancela aquí, con motivo
8. Mejora: clics para abrir la OC recién hecha, de 2 a 0
```

Los renglones 6 a 8 del ejemplo son ilustrativos. La compuerta todavía exige sólo del 1 al 5: los nuevos se
contestan igual, pero que falten no frena el commit.

⛔ **En una maqueta sí frenan las ocho** (`[EA.2.11]`, Edgar, 2026-12-31). La ficha va en un `ficha.md` junto a la
maqueta (no se sube), con un renglón más: `Revisión: <quién vio sólo las capturas, qué no entendió y qué corregiste>`.
El hook `frena-maqueta.js` no deja subirla sin eso, ni si en la conversación no consta un agente con capturas. Un
manual o un reporte pasan solos; si frena algo que no es una maqueta de la suite, su `ficha.md` dice
`Ficha de pantalla: no aplica — <por qué>`.

Si el cambio no toca ninguna decisión de diseño (un tipo, un import, un renombre):
`Ficha de pantalla: no aplica — <por qué, en una frase>`. El hook `commit-msg` frena el commit sin ficha; el
push avisa y el CI marca lo que se coló (`commit-tree`, `--no-verify`). Si armas el commit con
`commit-tree -F`, la ficha va en ese archivo. La compuerta verifica que la ficha **exista**, no que sea
buena. *Cifra: de 964 commits de pantalla desde el 2026-10-29, ninguno la traía.* Cuántos la traen hoy:
`npm run check:ficha:medir`.

### El tipo de pantalla (`[EA.2.7]`, 2026-12-07)

Antes de la ficha, escoge el tipo en [`TIPOS_DE_PANTALLA.md`](../../../docs/TIPOS_DE_PANTALLA.md) —`bandeja`,
`lista`, `detalle`, `captura`, `catalogo`, `tablero` o `piso`— y ármala con su anatomía: qué va arriba,
qué lleva y qué no. Lo decide la pregunta de la persona, no el código vecino. Si necesita dos tipos, son dos
pantallas. Una pantalla nueva se declara en `scripts/tipos-de-pantalla.json`; `npm run check:tipo-pantalla` la
revisa. *Cifra: en 41 pantallas leídas el 2026-12-07, 15 hacían el trabajo de dos o tres tipos a la vez.*
Con el tipo declarado, `check:pantalla` pide la tira de cifras y la edad del dato sólo si el tipo las pide
(`[EA.2.8]`), y avisa (sin frenar) de la pieza que el tipo no lleva: quítala o di por qué se gana el lugar.

### Un estado nuevo se recorre en TODA la pantalla (2026-12-07)

Al agregar un estado (preconteo, pausa, un folio de otro método), recorre la pantalla completa en ese estado,
no sólo la pieza nueva: cada sección, la tira de cifras, los permisos (`['counting', 'review']` escrito a mano
deja fuera al estado nuevo) y cada lista que lo muestra. Y cada texto que promete una consecuencia («se cuenta
otra vez», «se recuenta todo») se contrasta con el servidor y con el doc de la fase antes de escribirlo. La
ficha se contesta sobre la pantalla entera, no sobre el diff. *Cifra: el preconteo del 13+13 pasó sus
compuertas, su ficha y una primera revisión del diff; un agente con ojos nuevos, sobre la pantalla entera,
encontró tres afirmaciones falsas, entre ellas un sello roto que «se cuenta otra vez» y que en realidad
quedaba sin quien lo contara.*

### La plataforma: `modern-web-guidance` (2026-12-07)

Va después de la hoja, el tipo y `DESIGN.md`, nunca antes. Cuando la pieza toca una capacidad del navegador
—diálogo, popover, foco, tabla que se desplaza, container query, formulario y autocompletar, modo oscuro, LCP,
INP o CLS— busca su guía (`npx -y modern-web-guidance@latest search "<capacidad>"`) antes de inventar la
solución; sin red, las guías están en `.agents/skills/modern-web-guidance/guides/`. Son HTML, CSS y JS sin
framework: si chocan con una pieza de «Mercado» (PrimeNG, tokens, primitivos de `libs/`), **gana la nuestra**,
y de la guía se toma lo que no la contradice (accesibilidad, respaldo para navegadores viejos). No decide qué
va en la pantalla: eso lo deciden la hoja y el tipo.

## 1. Antes de escribir una línea: medir la pantalla

⛔ **No abras el archivo vecino para "ser consistente".** Ya costó: `/logistica/gasto-ruta` se
construyó copiando a `comercial-comisiones`, que estaba hecha a mano — copiar su vocabulario propagó
la violación disfrazada de consistencia, y se reimplementaron **seis** piezas que ya existían
compartidas.

```bash
# ¿La pantalla que vas a tocar usa el sistema, o es deuda?
M=apps/view/src/app/modules/<ruta-del-modulo>
for p in app-load-state app-metric-strip app-freshness-pill app-side-peek app-segmented \
         app-context-help surf-table comm-num p-tag p-table; do
  printf "%-22s %s\n" "$p" "$(grep -rho "$p" $M | wc -l)"
done
```

**Cero hits en todo = no es referencia, es deuda.** Y si vas a tocarla, el hallazgo principal es ése,
no el color de un borde.

Después, el auditor de contrato:

```bash
npm run check:pantalla -- <nombre-del-modulo>   # una  (el `--` es obligatorio: npm se come los args)
npm run check:pantalla -- --todas               # el barrido
```

> Medido 2026-10-19: **267 pantallas · 247 con falla · 629 fallas.** No es alarmismo, es la línea
> base — tu pantalla casi seguro ya falla algo antes de que la toques. Lo que **no** vale es sumar
> una falla nueva, y desde `[AUD.3]` eso **ya no depende de tu memoria**: está sellado en
> `scripts/check-pantalla.deuda.json` y el push frena si aparece una falla que no esté ahí.

| Regla | Pantallas que fallan hoy |
|---|---|
| §2 matriz de estados (sin `LoadState`: *cargando* ≡ *vacío* ≡ *error*) | 203 |
| §9 frescura (dato volátil sin edad declarada) | 197 |
| Q.1 answer-first (abre con el grid crudo, no con el veredicto) | 154 |
| O.4 rejilla fuera de `p-table` | 48 |
| D.8 búsqueda con `.includes()` | 13 |
| D.7 rejilla sin teclado | 11 |
| D.4c `role="tablist"` que no son pestañas | 3 |

---

## 2. Ubicá el surface — las reglas cambian

| Surface | App | Qué aplica |
|---|---|---|
| **Storefront** | `apps/portal` | editorial: Poppins, ilustraciones, densidad comfortable |
| **Operations** | `apps/view`, `apps/vendor` | quiet-luxury: **sin** display font, **sin** ilustraciones, densidad compacta |

Si la raíz de ruta de tu pantalla no figura en la tabla de Surfaces de `DESIGN.md`, **agregala ahí
antes de seguir**. Una tabla incompleta manda a la pantalla nueva a ningún régimen.

Norte de Operations: **Linear · Stripe · Vercel**. Es una herramienta B2B densa; debe sentirse
profesional, no decorada. El color de marca (`--action`, sunset) sólo en CTA / activo / seleccionado
/ foco. Excepción: data-viz, donde el color **codifica dato**.

---

## 3. El orden del review: macro → micro

Tokenizar hex sobre un componente que está fuera del sistema no arregla nada. El orden es:

1. **¿Usa la librería?** Operations = PrimeNG. `<select>`/`<input type=date>`/`<table>`/`confirm()`
   crudos donde va `p-select`/`p-datepicker`/`p-table`/`p-confirmDialog` → **ése es el hallazgo
   principal**, y se reconstruye.
2. **¿Patrón canónico?** `surf-page` + `surf-page-head` + la tabla como organismo primario + alta en
   `p-dialog`. Nada de formularios centrados bespoke.
3. **¿Feedback del sistema?** `p-toast` + `p-confirmDialog`. Nunca `alert()`/`confirm()` nativos.
4. **Estados:** `app-load-state` (separa los tres), skeleton dimensionado, pill de estado.
5. **Recién entonces** lo micro: tokens, `--sp-*`, `focus-visible`, a11y.

Y los 18 puntos del pre-vuelo se revisan **todos**, no un subconjunto. Un subconjunto da falsa
sensación de "revisado" y deja violaciones vivas.

---

## 3a. «Está saturada» — el diagnóstico va ANTES de la cura

⛔ **No empieces a acomodar cajas.** «Hay demasiada información» son **tres enfermedades
distintas** y la cura equivocada empeora la pantalla — queda igual de ilegible pero con mejor
tipografía. El detalle está en
[`ESTANDAR_DE_INTERFACES` §4.0](../../../docs/ESTANDAR_DE_INTERFACES.md); acá, lo operativo:

| | Enfermedad | Cura | ⛔ Si te equivocás |
|---|---|---|---|
| **A** | **Conflación**: contesta varias preguntas | **partir** | jerarquizarla deja 4 preguntas bien tipografiadas |
| **B** | **Ruido**: casi nada de lo que muestra es trabajo | **sacarlo** | paginar ruido lo deja igual de irrelevante |
| **C** | **Aplanamiento**: todo pesa lo mismo | **jerarquizar** (§3b, Q.5) | partir pierde información que sí hacía falta |

> **Las tres, medidas la misma semana en la misma pantalla:** «Tu jornada» contestaba **cuatro**
> preguntas (A) · la cola ofrecía **13,245 movimientos con 20 de trabajo real**, 1 de cada 662 (B)
> · el mismo diálogo tenía **41 atenuados contra 5 enfatizados** (C).

⭐ **La prueba de la frase, que cuesta diez segundos:** escribí en **una** oración la pregunta que
contesta la pantalla. **Si necesitás «y», son dos.** Es la forma más barata de cazar conflación
antes de maquetar nada.

⭐⭐ **Y la jugada más fuerte no es esconder: es DERIVAR.** En vez de mostrar cinco números para
que alguien los compare, mostrá la comparación. El arqueo no pide un monto *y* un desglose para
que la persona los cuadre: pide **sólo las piezas** y calcula el importe. Un número que el sistema
puede sacar solo es un número que nadie tiene que leer.

⛔ **Lo que NO es cura:** paginar (mueve el problema a la página 2, y si la lista se topa, miente)
· plegar (si era vital lo escondiste; si no, sobraba) · achicar la tipografía (entra más y se lee
menos) · quitar una columna sin más (el trabajo se traslada a la cabeza de alguien).

---

## 3b. Jerarquía del dato — las 7 reglas §Q (BINDING)

> ⛔ **Esta sección faltaba hasta el 2026-10-20**, y era el hueco más caro de esta skill: casi toda
> pantalla de Operations es **densa en cifras**, y acá sólo aparecía `Q.1` como fila de una tabla
> de estadísticas. `Q.2`–`Q.7` no se mencionaban. La fuente es `DESIGN.md:1428`, **BINDING**.

Donde hay muchos números, el riesgo #1 no es el estilo: es que la persona **no entienda qué mira,
qué significa, dónde está el problema y qué hacer**. Estas siete convierten «muchos valores» en
«una respuesta».

| | Regla | Cómo se viola |
|---|---|---|
| **Q.1** | **Answer-first.** Abre con la conclusión —veredicto / total / «¿cuadra? · cuánto · qué falta»—, no con la herramienta cruda. El dato primario domina por **tamaño + peso + posición**. | la pantalla abre en el grid |
| **Q.2** | **Explicar el número, no sólo mostrarlo.** Su lectura en llano al lado («de $X, Kepler reconoce $Y → difieren $Z»), no el Δ crudo. | se publica un delta sin decir qué significa |
| **Q.3** | **Señalar dónde está la diferencia.** La fila exacta, no sólo el total agregado. | «no cuadra $X» sin apuntar al renglón |
| **Q.4** | **Redirección desde el dato.** Todo número que evidencia algo es navegable **a su lugar de arreglo con el filtro ya puesto**. | el número denuncia y no lleva a arreglarlo |
| **Q.5** | ⭐ **Tres niveles explícitos.** Cada pantalla declara **primario / secundario / terciario** y lo expresa por **escala de tipo** (`--fs-*` + peso) **+ contraste de texto** (`--fg-1/2/3`). Nunca por color ni por más cajas. `tabular-nums` innegociable. | «jerarquía» hecha con colores y recuadros |
| **Q.6** | **Color de grupo al servicio del entendimiento.** Determinista, sutil, dark-safe, con leyenda, **nunca único portador**. | fill saturado, sin leyenda, el color es el dato |
| **Q.7** | **Abouts donde haya jerga.** `<app-context-help>` desde el diccionario versionado. | la definición vive en un `title` |

### ⛔ Lo que la compuerta NO mide, y por qué importa

`check:pantalla` tiene una sola regla de esta familia —`Q.1`— y lo que busca es literalmente
`/<app-metric-strip|<app-metric-card/`: **mide que exista la pieza, no que haya jerarquía.** Una
pantalla con `MetricStrip` arriba y un muro gris abajo **pasa en verde**.

**`Q.5` no tiene instrumento**, y eso es exactamente lo que costó:

> **Medido el 2026-10-19** en el diálogo «Tu jornada» de Caja General: **41 textos atenuados
> contra 5 enfatizados**, 39 cifras y 3 rejillas en un solo desplazamiento. Ninguna compuerta
> dijo nada. ⭐ **Cuando todo es secundario, nada es primario** y la vista rebota sin encontrar
> dónde empezar.

**Entonces `Q.2`–`Q.7` se revisan a ojo, siempre, y se declaran.** Y al nombrar los tres niveles
de una pantalla, escribilos: *«primario = el saldo; secundario = la cola; terciario = el folio»*.
Una jerarquía que no se puede decir en una línea no existe — se está maquetando, no jerarquizando.

#### ⛔⛔ Se intentó instrumentar `Q.5` el 2026-12-27, y NO se puede por archivo

No lo vuelvas a intentar por esta vía. Se contó la razón entre textos atenuados y enfatizados sobre
las **585 pantallas** que usan la escala de tipo, y se contrastó contra el testigo de arriba. La
pantalla que CONTIENE el diálogo «Tu jornada» da razón **2.2**, que es la **mediana del repo** (181
pantallas entre 1 y 2; 114 entre 2 y 3). ⭐ **La compuerta le habría dado verde a la pantalla que
motivó la regla.** El defecto vive en una región visual que no coincide con ningún límite
sintáctico, dentro de un template de **606 KB**. `Q.5` sigue cumpliéndose a mano.

⚠️ **Y los tokens que esta skill nombraba para eso estaban viejos:** decía `--fs-xl` y `--fs-2xl`,
que en todo el repo tienen **14 y 1** uso. La escala viva es `display · h1 · h2 · h3 · lg · body ·
sm · xs · micro · nano`, y el contraste `--fg-1/2/3`. Una compuerta escrita sobre los nombres
viejos no habría medido nada.

**Lo que SÍ quedó medido, y ahora frena el push** (`check:pantalla`, reglas `Q.0` y `D.13`):

| | Regla | Qué cuenta | Línea base sellada |
|---|---|---|---|
| **`Q.0`** | **una pantalla, una pregunta** | cuatro o más `p-table` de primer nivel: la conflación de §3a, que es lo que **hace imposible** la jerarquía — sin sujeto único no hay primario | **37 pantallas**; la peor, `finanzas-caja-general` con **13 tablas, 9 diálogos y 606 KB** |
| **`D.13`** | **el doble clic no repite** | un `(click)` cuyo método hace `POST/PUT/PATCH` y **no** se bloquea (`[disabled]`/`[loading]`, o `return` temprano). Ley 13, que estaba ⬜ | **73 botones con guardia contra 6 pantallas sin**; la peor, `finanzas-cuentas-pago`: `approve` y `reject` sin `[disabled]` sobre cuentas de proveedores |

⭐ **Las dos trampas que costaron rehacer `D.13` dos veces**, y que valen para cualquier compuerta
de interfaz: identificar un botón por el **nombre** de su handler marca `cerrarDetalle()` —pura
navegación— como mutación; y `.delete(` **no distingue `http.delete()` de `Set.delete()`**, con lo
que dos togglers de interfaz salían como botones de dinero. Se mira el **cuerpo** del método, no su
nombre, y `delete` sólo cuenta tipado o sobre `http`.

---

## 3d. Las 18 leyes — qué exige cada una al GENERAR y qué se mira al AUDITAR

⛔ **Auditado el 2026-10-20: de las 18 leyes que `DESIGN.md` declara binding, DIEZ no aparecían en
ninguna capa ejecutable** — ni acá, ni en el estándar, ni en la skill de auditoría. Estaban en el
papel. Fuentes: `§Ing.UI 1:1068` (el fundamento cognitivo) y `§10:1318` (interacción + resiliencia).

⭐ **La ley NO se cita como etiqueta, se aplica por su mecanismo.** «Esto viola Hick» no es un
hallazgo; «hay 23 acciones planas en la barra y ninguna curaduría» sí.

### Fundamento cognitivo — cómo se percibe (`§Ing.UI 1`)

| Ley | Al GENERAR | Al AUDITAR, la pregunta |
|---|---|---|
| **Gestalt** | Agrupar baja el parsing de *n* elementos a *k* grupos. El grupo se forma con **espaciado** (escala 4px); el borde es el ÚLTIMO recurso | ¿los grupos se ven sin cajas? ¿hay bordes haciendo el trabajo del espacio? |
| **Hick** | Recortar decisiones **simultáneas**: curaduría y progressive disclosure antes que 20 acciones planas; `⌘K` con 20+ destinos | ¿cuántas decisiones simultáneas ofrece? ¿hay curaduría o es una lista completa? |
| **Fitts** | target = f(distancia, tamaño). CTA grande y alcanzable; **≥44px en touch**. ⛔ Conflicto densidad↔Fitts: en `fine` gana densidad (32–40px), en `coarse` gana Fitts. **No se promedia — lo decide el puntero** | ¿el objetivo táctil llega a 44px en `coarse`? ¿la acción primaria está donde cae la mano? |
| **Doherty** | La latencia no es incomodidad, es **pérdida de contexto**: arriba de ~400 ms se suelta el hilo. **INP < 200 ms** es criterio de aceptación, no perf posterior. Palancas: optimistic UI, skeleton **dimensionado**, `@defer`, ceder el hilo | ¿el presupuesto está medido o supuesto? ⛔ **Y nunca se retarda a propósito** para que «se sienta» confiable |
| **Carga cognitiva** | La composición debe **reducir esfuerzo mental**. ⭐ Si un layout necesita una leyenda para entenderse, **falló** | ¿hace falta explicarla para que se entienda? |
| **Lectura Z / F** | **Z** en storefront, **F** en tablas densas. La acción principal cae donde el patrón deposita el ojo, no centrada por estética | ¿el CTA está donde mira el ojo, o donde quedó lindo? |

### Interacción — cómo se opera (`§10.1–7`)

| Ley | Al GENERAR | Al AUDITAR, la pregunta |
|---|---|---|
| **Tesler** | La complejidad no se elimina, se traslada — y acá se traslada al **código**, no a la persona. ⛔ Prohibido esconder datos vitales tras acordeones «por limpieza». **Densidad ordenada > minimalismo que esconde** | ¿lo que se plegó era secundario de verdad? ¿se ve que existe? |
| **Miller** | Ningún formulario con **>6 campos consecutivos** sin separador con título. Valor alfanumérico >6 caracteres, segmentado — **y la segmentación es CSS**: el valor copiable va intacto | ¿hay bloques de más de 6? ¿romper el *paste* por estética? |
| **Jakob** | No se reinventa lo que la persona ya conoce: tabla = Excel (filtros arriba, orden en el header, paginación abajo), buscador arriba, `⌘K`, migas | ¿inventa una interacción donde había un patrón conocido? |
| **Proximidad numérica** | El margen inferior de un grupo = **2×** la distancia `label↔input` (el label pega a SU input). En tablas, el header pega a los datos | ¿el aire entre etiqueta y dato rompe la asociación? («efecto Dribbble») |
| **Von Restorff** | La destructiva **nunca** usa `--action`: va en `--bad-fg`, **físicamente separada** de la diaria, con fricción proporcional o deshacer. **Una sola primaria por pantalla** | ¿«Borrar» está pegado a «Guardar»? ¿cuántas primarias compiten? |
| **Poka-yoke** | Prevenir antes que reportar: validación al blur, envío deshabilitado mientras es inválido, máscaras, unidades explícitas. **El error es el último recurso** | ¿deja cometer el error y después lo reporta? |
| **Keyboard-first** | Autofocus al primer campo, `Enter` envía (salvo textarea), tab order = orden visual, atajos para lo repetitivo — **y el atajo se escribe en pantalla** | ¿se completa la tarea sin mouse? ¿el atajo existe pero nadie lo sabe? |

### Resiliencia — qué pasa cuando algo sale mal (`§10.8–12`)

| Ley | Al GENERAR | Al AUDITAR, la pregunta |
|---|---|---|
| **Estado sucio** | Rastrear `isDirty`; `CanDeactivate` en navegación interna y `beforeunload` al salir. `Esc` en captura activa **pide confirmación, no descarta en silencio** | ¿se pierde lo tecleado al navegar o al cerrar? |
| **Datos añejos** | Todo dato volátil muestra **su edad** y ofrece refresh local; scroll anclado si entran filas en vivo | ¿se puede distinguir «hace 3 min» de «hace 9 horas» de un vistazo? |
| **Fallos parciales** | Toda acción masiva maneja respuesta **parcial**, nunca binaria: «48 procesados · 2 fallaron», y los fallidos **siguen seleccionados** para reintentar | ¿un lote con un error se reporta como si todo hubiera fallado? |
| **Idempotencia visual** | Todo botón que muta DB se deshabilita **síncrono en el primer clic**, antes de esperar la respuesta | ¿el doble clic del pánico cobra dos veces? |
| **Postel** | **Liberal al recibir**: normalizar antes de validar (importe con comas, fecha tecleada, folio con espacios, pegado de Excel). **Estricto al emitir**: lo que va al backend o se copia a Kepler/SAT va sin adornos. ⛔ **Liberal NO es adivinar**: la tolerancia es para la FORMA, jamás para el SIGNIFICADO — `03/04` es ambigua, se pregunta o se declara | ¿rechaza `1,250.00` por la coma? ¿asume el significado de algo ambiguo? |

---

## 3c. Lo demás que es BINDING y esta skill no traía

⛔ **Auditado el 2026-10-20: de las 13 secciones `BINDING` de `DESIGN.md`, SEIS no llegaban a
ninguna capa ejecutable** — ni a esta skill, ni al estándar, ni a la de auditoría. Se nombran acá
con su regla en una línea; el detalle está en su sección.

⚠️ **Tres de las seis daban «cubierta» en una primera medición por palabra suelta** y no lo
estaban: `overlay` caía en los tokens de interacción, `pwa` en una fila de índice y `data-viz` en
la excepción de la regla de color. **Una mención no es cobertura** — es el mismo defecto que
`Q.1` midiendo presencia de `MetricStrip`.

| Sección | Lo que exige, en una línea |
|---|---|
| **§Plataforma web moderna** `:1137` (R·S·T·U·V·W) | Responsividad por capas (4 herramientas, 4 trabajos) · **cascada con `@layer`** en vez de pelear especificidad · **overlays y controles nativos** (`<dialog>`, popover) antes que JS de plomería · motion nativo · **presupuesto de interacción: INP < 200 ms** |
| **§Layouts por sector** `:1366` (O·P) | Cada sector tiene su **layout canónico** (O.1 fiscal/contable, O.4 rejilla en `p-table`) · **P: la jerga va al diccionario versionado** con `<app-context-help>`, no a un `title` |
| **§Gráficas — data-viz** `:1456` (§G) | Contrato completo de gráficas: qué gráfica para qué pregunta, ejes, paleta `--chart-*` dark-safe, leyenda, y **el color nunca como único portador**. Acá sólo estaba nombrada como «la excepción» a quiet-luxury |
| **§Superficies con IA** `:1282` (X) | Contrato de agentic UX: las seis reglas de cómo se presenta lo que propone un motor —y **que se vea que lo propuso un motor**, no la persona |
| **§PWA / App instalable** `:1520` | Service worker obligatorio · manifest **por app, nunca copiado** · chrome del SO · **offline con contrato de UI** · a11y de superpuestos sin chrome del navegador |
| **§Safe-area** `:1546` | Notch y home indicator: nada pegado al borde sin `env(safe-area-inset-*)`. La flota incluye tablet y PWA instalada |

> ⭐ **Por qué importa que estuvieran afuera:** esta skill es la capa que se carga antes de tocar
> frontend. Una regla binding que no llega acá existe en el papel y no en el trabajo — que es,
> exactamente, lo que pasó con las siete `§Q` de jerarquía hasta el mismo día.

---

## 3e. Celular y toque (2026-11-13, [MOV])

> **De dónde sale:** las reglas de toque y de layout de las
> [Web Interface Guidelines de Vercel](https://github.com/vercel-labs/web-interface-guidelines),
> filtradas contra lo que la suite ya tenía. **No se instaló su skill**: descarga sus reglas en cada
> corrida, sin versión, y una cuarta parte son de React/Next o de copy en inglés (Title Case,
> comillas curvas) que choca con esta suite. Si sale una regla nueva allá, se trae **acá**, a mano.
>
> **Quién lo usa en celular** (último login de los últimos 30 días, medido el 2026-11-13): 32 de 147
> personas, sobre todo surtido, piso de tienda y ruta. La suite es de escritorio, pero no sólo.

**Ya resuelto en el CSS global** de `apps/view/src/styles.css`. No lo repitas por componente: si
no funciona en tu pantalla, es que algo le está ganando a la regla global.

| Regla | Dónde vive |
|---|---|
| `touch-action: manipulation` + sin destello al tocar, en `a`, `button` y los `role` interactivos | `styles.css` «Mobile baseline» |
| Campos a 16 px en táctil, para que iOS no haga zoom solo al enfocar | `styles.css`, con `!important` |
| El zoom de la persona **está permitido** (WCAG 1.4.4) | `apps/view/src/index.html` |
| Diálogos, cajones, listas de `p-select` y `side-peek` no arrastran el scroll a la página | `overscroll-behavior: contain` en `styles.css` y `side-peek` |
| Todo `p-dialog` sale a todo el ancho por debajo de 40rem, con el pie sobre el indicador del iPhone | `styles.css` «Diálogo en celular» (un `[breakpoints]` propio sigue mandando) |
| Filas y objetivos a 44 px en táctil | `tokens.css` `@media (pointer: coarse)` |
| La tabla ancha se apila en estrecho | `dense-table.css` + `check:tables` |

**Lo que tu pantalla TIENE que hacer** (nadie lo hace por ella):

| # | Regla | ⛔ Cómo se viola |
|---|---|---|
| M.1 | **Nunca bloquear el zoom** ni bajar de 16 px la letra de un campo en táctil | `maximum-scale=1`, `user-scalable=no`, `font-size: 14px !important` dentro de un `(pointer: coarse)` |
| M.2 | **El teclado correcto**: `inputmode="decimal"` en dinero y cantidad, `inputmode="numeric"` en folio o código, `enterkeyhint="search"` en una búsqueda, `autocomplete="off"` en lo que no es identidad | se abre el teclado de letras para capturar un importe |
| M.3 | **La acción principal al alcance del pulgar**: en un flujo de captura en celular, Guardar/Confirmar va en una barra pegada abajo con `padding-bottom: env(safe-area-inset-bottom)` | el botón queda al final de un formulario largo, o debajo de la barra del iPhone |
| M.4 | **El contenido del diálogo cabe en 390 px**: el ancho ya lo da la regla global, lo de adentro no (rejillas de 3 columnas, `min-width` fijos, tablas sin `.dt-stack`) | el diálogo ya ocupa la pantalla pero su formulario sigue en 3 columnas cortadas |
| M.5 | **Sin scroll horizontal de la página.** Lo que no cabe se apila (tabla) o pierde un eje (pivote, `DESIGN_TABLES.md` §6) | `min-width` fijo en un contenedor de página |
| M.6 | **Todo gesto tiene su botón**: deslizar para borrar, mantener presionado o arrastrar llevan también un botón o un atajo de teclado | una acción que sólo existe deslizando |
| M.7 | **Nada fijo pegado al borde** sin `env(safe-area-inset-*)` | barra inferior que tapa el indicador de inicio del iPhone |
| M.8 | **Listas largas**: más de ~50 renglones en táctil se paginan, se virtualizan o usan `content-visibility: auto` | 800 tarjetas apiladas que traban el desplazamiento |

**Para revisarlo**, DevTools en modo dispositivo a **390 × 844** (iPhone) y **360 × 800** (Android
chico), en claro y en oscuro. Lo que no se vio a ese ancho se declara «sin validación en celular».
⚠️ `check:pantalla` **todavía no** mide a 390 px: hoy esto se revisa a ojo.

---

## 4. Lo que no se negocia (cada una ya cobró)

- **Iconos, nunca emojis** en la UI — `<i class="pi pi-pencil">`, no ✏️. Vale también cuando hablás
  de lo que va en pantalla. Hay compuerta: `sin emojis`.
- ⛔ **Una sucursal o almacén se NOMBRA, jamás se numera** (PM, 2026-10-22: *«jamás debemos usar
  terminologías como 01 o 00, siempre por nombre»*). Ni en la celda, ni en un título, ni en una
  opción de un selector, ni en un `aria-label`, ni en lo que se GUARDA y otro lee después (notas de
  una requisición, un PDF). «07» no le dice a nadie que es Morelia Madero. En plantilla, la pipe
  `| sucursal`; en código, `warehouseName()` de `@megadulces/contracts` — el MISMO resolvedor, para
  que todo diga lo mismo. Si no conoce el código lo devuelve tal cual: no se inventa un nombre.
  *Medido el 2026-10-07: 121 códigos crudos en 64 componentes (`[SUC.1]`); el 2026-10-22,
  `/compras/pedido` todavía decía «consolida en 01», «todo a 00» y «entrega en 01, 08».*
- **Dark mode es first-class, no un pase final.** Sólo tokens que flipean por tema. Un hex o un token
  inexistente se ve bien en claro y queda roto en oscuro. Las sombras casi desaparecen en dark: la
  profundidad la lleva el **borde de 1px**.
- **Alto Contraste de Windows (`forced-colors`) es el tercer modo** y la flota es Windows. La base
  está en `libs/ui-web/src/forced-colors.css`; lo tuyo es que **ningún estado dependa sólo del color**.
- **`:host { display: block; }`** en todo componente de página. Sin eso el `<app-…>` se encoge a su
  contenido y arrastra todo. Si reportan "no llena el ancho", mirá el `:host` **antes** de la tabla.
- **Dinero con `Number()` antes de formatear.** Los `numeric` de Postgres llegan como **string** por
  JSON y `String.prototype.toLocaleString` ignora las opciones de moneda: sale sin `$` ni comas.
- **Señales, y leídas incondicionalmente.** Un `computed()` detrás de un `&&` que corta antes de leer
  el signal queda **sin dependencias y no recalcula nunca**. Hay compuerta: `reactividad`.
- **Nada de zebra striping** en tablas.
- **Motion: techo 350 ms, sólo `transform` y `opacity`**, y `prefers-reduced-motion`.
- **Toda pantalla nueva va al sidebar.** Si no está ahí, para el usuario no existe.

---

## 5. El inventario — buscá acá antes de escribir una pieza

Re-estilar a mano lo que ya existe es el antipatrón #1 y se marca en review. Todo vive en
`apps/view/src/app/shared/components/`:

| Pieza | Selector | Cuándo |
|---|---|---|
| KPIs de encabezado | `app-metric-strip` | header de KPIs de una pantalla (sin caja) |
| Tile con micro-viz | `app-metric-card` | dashboards, no headers |
| Los tres estados | `app-load-state` | **siempre** que haya carga de datos |
| Edad del dato | `app-freshness-pill` | **siempre** que el dato sea volátil |
| Detalle sin perder la lista | `app-side-peek` | detalle de más de un campo |
| Control segmentado | `app-segmented` | filtros de una opción (no `role="tablist"`) |
| Ayuda de negocio | `app-context-help` | donde haya jerga o reglas estrictas |
| Tabs de un apartado | `app-page-tabs` | con gate por permiso por tab |

Tabla: `p-table` con `class="surf-table surf-table--plain surf-table--sticky surf-table--frozen-first"`,
y `comm-num` en la celda numérica **y en su `<th>`**. Estado: `p-tag [severity]`, nunca un `<span>`
propio. La tabla cruda es legítima (PrimeNG v22 quedó bajo licencia); lo que **no** es legítimo es
reescribir su base: `surf-table--plain` ya es esa base, escrita una vez.

⚠️ `apps/portal` y `apps/vendor` tienen **0 componentes compartidos** — hueco declarado.

## 5a. ⛔⛔ El contrato de tabla: lo que TODA tabla de operación lleva sin que nadie lo pida (Edgar, 2026-12-14)

> *«Faltaron muchas cosas, como poner un rango de fechas, un total, poder ascendente o descendente las fechas…
> ¿por qué esa falta de criterio al generar interfaces?»* — Edgar, sobre `/finanzas/cortes-sucursales/tickets-sin-factura`.

**El caso (`[CSU.47]` → `[CSU.48]`).** Edgar pidió «filtros, buscadores, todo eso que le hace falta» y «corrígela». La
sesión corrigió **la lista de hallazgos de su propia auditoría** y dio el resto por cubierto. Salió a prod con **seis
tablas** y sólo **dos** columnas para ordenar, **ningún** renglón de total y **sin** rango de fechas. Las compuertas daban
verde porque miden que existan las piezas, no que la tabla sirva. Y al cerrarlo, la compuerta nueva encontró una sexta
tabla que nadie había contado: la póliza, con Cargo y Abono y sin decir si cuadraba.

**El contrato.** Se recorre en **cada** tabla de la pantalla (las de un panel, un diálogo o una vista previa también),
no sólo en la principal:

| # | Lleva | Cuándo | Cómo, con las piezas de acá |
|---|---|---|---|
| T.1 | **Orden ascendente y descendente** | en cada columna con valor: fecha, importe, conteo, nombre, folio | `pSortableColumn="<campo>"` + `<p-sort-icon field="<campo>" />`. Si la celda pinta algo calculado, el renglón lleva ese campo calculado (ordenar por `importe` no sirve para «Cargo» y «Abono») |
| T.2 | **Renglón de total** | si alguna columna es dinero o conteo | `<ng-template #footer>` que suma **lo que se ve con el filtro y la búsqueda, todas las páginas**, en centavos. Una póliza dice además si cuadra. ⚠️ A 390 px `dense-table.css` **esconde el `tfoot`** al apilar: la pantalla lo devuelve con su propia regla en `@container densetable (max-width: 34rem)` (copia la de `finanzas-tickets-sin-factura`) |
| T.3 | **Rango de fechas** | si la tabla tiene fechas y puede pasar de un mes | `p-datepicker selectionMode="range"` en la barra de filtros. La tira de cifras, la tabla y su total cuentan **el mismo** universo recortado |
| T.4 | **Búsqueda y «N de M»** | si pasa de una pantalla de filas | `filtrarPorBusqueda`; «12 de 340» al lado del título |
| T.5 | **Los filtros en la dirección** | siempre | `Location.replaceState` con el rango, la búsqueda y la vista: un enlace compartido abre lo mismo |
| T.6 | **Exportar** | si alguien concilia o firma con esa tabla | `exportXlsx` de **lo visible** |

⛔⛔ **Corregir una auditoría no es parchar sólo sus hallazgos.** Una auditoría encuentra defectos; no enumera lo que
toda tabla tiene que tener. Si la corrección sale sólo de la lista de hallazgos, lo que nunca se auditó nunca se
construye. **Cuando Edgar nombra una familia** («filtros, buscadores, todo eso»), se entrega la familia completa o se le
dice **por escrito, antes de empujar**, qué se recorta y por qué. Recortarla en silencio es decidir por él.

**Instrumento:** `npm run check:contrato-tabla` frena una tabla NUEVA con una fecha o un monto sin orden, o con dinero y
sin pie (T.1 y T.2; nace con 619 fallas selladas en 187 archivos). T.3–T.6 **no tienen compuerta**: se revisan a mano y
se escriben en la ficha de pantalla (pregunta 3, «alcance»).

---

## 6. Tokens

Tres tiers en `libs/design-tokens/tokens.css`, **archivo único para las 3 apps**. Un componente nuevo
referencia un rol, **nunca inventa un hex**.

- Canónicos: borde `--border-color` · radios `--r-sm/-md/-lg/-xl/-2xl/-pill` · texto
  `--text-main`/`--text-muted`/`--text-faint` · espaciado `--sp-1..12` (escala 4px) · tipografía `--fs-*`.
- Interacción = **alpha-overlays** sobre `--ink-rgb` (`--overlay-hover/active/selected`), que se
  voltea por modo: una definición sirve en claro y oscuro.
- ⚠️ **Hay al menos 4 dialectos fantasma** de tokens que NO existen (`--border`, `--surface-card`,
  `--radius-md`, `--text-strong`…). Un `var()` inexistente **se cae en silencio**. Hay compuerta:
  `tokens CSS`. En código nuevo, canónico siempre.

---

## 7. Las compuertas

El registro canónico es `scripts/compuertas.js` — **32 compuertas, 21 en el push** (medido
2026-10-19). No las copies a ningún lado: en este repo ya hubo dos listas que divergieron.

```bash
npm run check                    # todo
npm run check:estilos            # escala --fs-*, hex crudo, breakpoints en px, foco sin anillo
npm run check:motion             # techo de 350 ms, en ms y en s
npm run check:templates          # el literal de template cierra (ver §8)
npm run check:pantalla           # ⭐ el barrido: ninguna falla NUEVA de contrato de producto
npm run check:pantalla -- <mod>  # ⭐ UNA pantalla, con su chequeo de tipos (~10 s)
npm run check:pantalla -- --self-test   # la prueba negativa de la compuerta
```

Las **doce** que cobran una regla de `DESIGN.md`: `templates` · `templates-types` · `tokens CSS` ·
`estilos` · `motion` · `tablas densas` · `teclado` · `búsqueda` · `sin emojis` · `primeng` ·
`reactividad` · **`pantalla`**.

> ⭐ **`pantalla` entró al push el 2026-10-19 (`[AUD.3]`), y hasta ese día no la corría NADIE.**
> Estaba escrita desde `[AUD.1]` pero fuera de los dos runners —cero menciones en `ci.yml`, cero
> en el `pre-push`—, así que sólo se ejecutaba si alguien se acordaba. **Esta skill lo pedía, y
> una skill es una instrucción, no un mecanismo.** Lo que midió no ejecutarse: 247 de 267
> pantallas con falla.
>
> ⛔⛔ **El modo por módulo audita MÁS que el sello, y hasta el 2026-11-26 llamaba NUEVA a lo que el
> sello no puede contener.** El barrido audita sólo **páginas** (`/pages/`) y `--sellar-deuda` siembra
> el sello con esa misma población; pero `-- <módulo>` filtra por «la ruta contiene el nombre», así que
> arrastra diálogos, peeks y tabs. *Medido el mismo día y sobre el mismo árbol: `-- finanzas` daba **68
> fallas NUEVAS en 26 archivos** y `--todas` daba **0**; de esos 26, **ninguno** estaba en `/pages/`, y
> dos nacieron antes del sello sin que nadie los tocara después.* Y era peor que un rojo: esta skill
> manda correr justo ese modo, así que la compuerta salía **roja a mano y verde en el push**
> (`gate-push` la invoca sin argumentos → barrido). Arreglado: lo que no es página se sigue mostrando
> —son fallas reales— pero sale como «fuera del sello», no como NUEVA. La decisión vive en `esNueva()`
> y el `--self-test` la ejerce: quitarle el guardia pone la compuerta en rojo.
>
> ⛔ **Nace con la deuda sellada** en `scripts/check-pantalla.deuda.json` (ruta → ids de regla) y
> frena **sólo lo NUEVO**: encendida en duro sobre el árbol entero nacería roja para los cuatro y
> la apagarían el primer día. Si arreglás una pantalla, re-sellá con `-- --sellar-deuda`; sellar
> una falla nueva sube el piso y hay que decir por qué en el commit.

⛔ **No compiles ni levantes nada en local** (`CLAUDE.md`, regla dura: un backend local terminó con 6
conexiones a la base de **producción**). El build lo hace el CI. Las compuertas de arriba son scripts
de Node, no builds: ésas sí corren local. Para ver errores de tipos, los diagnósticos del editor leen
el servicio de lenguaje sin compilar.

---

## 8. Trampas que ningún compilador marca

- ⚠️⚠️ **Un acento grave en un comentario dentro de `template:` o `styles:` cierra el template
  literal.** El error sale desplazado (cientos de líneas abajo, o como `NG1002`) y se pierde el
  tiempo buscándolo donde no está. Ya pasó **seis veces**. Con un número par de acentos el archivo
  parsea igual y revienta después. Lo caza `npm run check:templates`.
- **Cerrar un comentario CSS dentro de un comentario CSS** sale como *warning*: el build **no frena**
  y la regla simplemente no existe en el bundle. Ya dejó una caja de aviso sin estilo en producción.
- **Reusar un nombre de propiedad en una clase larga no da error: gana la última declaración.** Antes
  de nombrar un signal en un componente de >1,000 líneas, `grep -n "<nombre>"` sobre el archivo.
- **`[hidden]` no oculta nada si el CSS declara `display`.** Usá `@if`, o su
  `.clase[hidden]{display:none}` explícito.
- **Los estilos del padre no alcanzan al componente hijo** (ViewEncapsulation Emulated). Al extraer un
  componente, los estilos viajan con él. Las clases globales de `styles.css` sí aplican.
- **Un pipe (`| date`, `| currency`) en un standalone debe importarse explícito**, o el AOT de
  producción truena y tumba el deploy — aunque el build local pase en verde.

---

## 9. Lo que NO se hace

- Maquillar colores sobre un componente que está fuera del sistema.
- Parchear strings por script sin releer el archivo completo. *Parchear texto no es diseñar pantallas*
  — así se degradó `/finanzas/solicitudes` hasta tener tres controles segmentados distintos en una
  sola pantalla y el mismo número en cuatro lugares contando universos distintos.
- Unificar dos vistas perdiendo columnas, chips o subtotales. Inventario feature×feature **antes** de
  tocar código.
- Nombrar un módulo con un verbo o con un guion explicativo. Sustantivo, y el de la máquina de
  estados: el estado es *Por revisar* → la pantalla es **Revisión**.
- Retardar algo a propósito para que "se sienta" costoso o confiable. Es fabricar una señal, que es lo
  mismo que dibujar un cero (ADR-056), movido al eje del tiempo.
- Dibujar un cero donde no hubo medición. Lo que no se pudo medir **se declara**.

---

## 10. Dónde está el detalle

| Archivo | Para qué |
|---|---|
| `DESIGN.md` | la fuente binding: pre-vuelo de 18 puntos, surfaces, inventario, reglas D, §Q, §G, PWA |
| `libs/design-tokens/tokens.css` | los valores exactos |
| `docs/DESIGN_FOUNDATIONS.md` | el *porqué* con citas (APCA vs WCAG, OKLCH, DTCG) |
| `docs/DESIGN_TABLES.md` | la spec de tablas profesionales |
| `docs/DESIGN_MOTION_KPI_CARDS.md` | motion de cards: dinamismo = dato, no decoración |
| `docs/MATRIZ_ACCESOS.md` | permisos por puesto — consultar **antes** de crear un módulo |

**Si un requerimiento choca con el sistema, se expone el conflicto y decide Edgar.** No se resuelve en
silencio.
