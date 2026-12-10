# Qué nos falta para generar buenas interfaces — investigación (anexo de EA, 2026-12-07)

```
PREGUNTA: la IA genera interfaces distintas entre sí, genéricas, con textos sin sentido y con información
          de más. ¿Qué nos falta para que genere buenas?
PEDIDO:   Edgar, 2026-12-07.
MÉTODO:   cuatro frentes — (1) consistencia, medida en el código de apps/view; (2) el texto que ve el
          usuario, extraído de 1,140 archivos; (3) el sistema que guía la generación: documentos, skills,
          compuertas, proceso e historial de git; (4) práctica externa, con fuentes. Uso por pantalla
          medido en producción (sólo lectura, telemetría del frontend, 30 días). Las cifras que sostienen
          cada conclusión se re-verificaron a mano contra el código o contra la fuente.
NIVEL:    C — código y documentos. NINGUNA pantalla se vio encendida para esta investigación.
EVIDENCIA: los cuatro informes completos, en FASE_EA_INVESTIGACION_INTERFACES/ (01 a 04).
ESTADO:   D3 firmada por Edgar el 2026-12-07: vive DENTRO de EA. A1 y A2 firmados por Edgar el mismo
          día (docs/REGLAS_DE_INTERFAZ.md y docs/VOCABULARIO_DE_PANTALLA.md); la clave de producto se llama SKU.
          El resto de §6, abierto.
```

---

## 1. La respuesta, en una pantalla

**No nos faltan reglas: tenemos unos 400 KB de guía de diseño.** Nos faltan las cosas que hacen que una regla
se cumpla sin que alguien la tenga que recordar:

1. **Piezas para armar.** No existe ni un componente de pantalla compartido. Cada pantalla se escribe desde
   cero, y cada una inventa su botón, su encabezado, su pastilla de estado y su «no hay datos».
2. **Ejemplos de lo que está bien.** La guía es, en buena parte, relato de lo que salió mal. No hay una sola
   pantalla de referencia por tipo ni una captura, y la skill prohíbe copiar a la pantalla vecina sin decir qué
   copiar en su lugar.
3. **Un contrato de texto.** Nada fija la voz, el largo ni el vocabulario. Al contrario: varias reglas piden
   explicar cada número, y la regla «botones y avisos cortos, sin párrafos» vive sólo en la memoria privada de
   una máquina.
4. **La decisión escrita antes de generar.** Qué decide la persona en esa pantalla, qué ve primero y qué no
   debe ver. El método lo pide; se escribe en 3 de cada 100 planes.
5. **Ojos sobre la pantalla antes de soltarla.** Nadie ve la pantalla encendida antes de que llegue a la gente.
   Hoy la ve Edgar, y ahí empieza el retrabajo.

**Dos agravantes:**

- **La guía no cabe en lo que la IA lee de una vez, y se contradice.** Lo obligatorio para generar una
  pantalla suma 4–5 veces el límite que el propio `CLAUDE.md` fija. El bloque de diseño de `CLAUDE.md`, el
  único que llega a todas las sesiones, trae cuatro datos ya retirados.
- **La compuerta de pantallas premia poner piezas, no que hagan falta.** Desde que frena el push, casi toda
  pantalla nueva nace con tira de cifras y píldora de frescura, sea un tablero o un formulario. Eso empuja a
  que todas se vean iguales y carguen información que nadie pidió.

**Y un hallazgo que cambia cómo se lee una regla nuestra:** «lo que no se pudo medir se declara» (regla 11,
ADR-056) es correcta para el **dato**, pero en la pantalla se está cumpliendo **con palabras**. A una cajera, el
arqueo le dice «Frescura sin medir» y, al pasar el dedo, «No hay latido del carril que trae los turnos»
(`tienda-arqueo.component.ts:110`). La regla debe cumplirse con un **estado visual** (gris, sin cifra, con
una acción), no con una frase del vocabulario de los desarrolladores.

---

## 2. Los síntomas, medidos

### 2.1 «Muchas interfaces distintas»

| Trabajo | Cuántas formas hay hoy | Evidencia |
|---|---|---|
| Botón | **775 combinaciones de clases** en 1,493 `<button>` a mano, más `pButton` (328 archivos) y `<p-button>` (136). La directiva compartida `hlmBtn`: **0 usos**. 126 pantallas con dos o más botones primarios | `01` §1 · `finanzas-caja-ventanilla.component.ts:369,372` |
| Estado vacío | **210 archivos** con su propia clase, junto a `app-load-state` (202) y `.comm-empty` (51); 203 de 344 pantallas mezclan dos o más | `01` §5 |
| Pastilla de estado | 162 archivos definen la suya, junto a `p-tag` (209). «Cancelado» sale gris en 11 lugares y rojo en 8 | `mkt-acuerdos-ciclo.ts:99` contra `compras-orden-detalle.component.ts:263` |
| Tamaño de letra | 2,059 `font-size` escritos a mano, **109 valores** contra 10 de la escala. `--fs-md` no existe y se usa en 27 archivos: `check:tokens` lo tiene como deuda «pendiente de diseño», esperando una decisión que nadie ha tomado | `scripts/check-css-tokens.js:255` |
| Encabezado de página | 103 de 344 pantallas no usan `surf-page-head`; 30 lo redefinen en sus estilos | `01` §2 |
| Tabla | 18 combinaciones de clases sobre 567 `p-table`; la canónica, en el 4 %. El 84 % de las `<table>` a mano no usa la base | `01` §3 |
| Búsqueda | 4 formas; dos funciones compartidas **con el mismo nombre y reglas distintas** | `libs/ui-web/src/search/buscar-en-cliente.ts:57` contra `shared/util/busqueda-multitoken.util.ts:21` |
| «¿Descartar cambios?» | 3 caras; una es el `confirm` nativo del navegador, en Pedido, Entradas y Arqueo | `core/guards/unsaved-changes.guard.ts:26` |
| Piezas compartidas en `vendor` y `portal` | **0** | `diseno/SKILL.md:413` |

### 2.2 «Diseños genéricos»

- **La compuerta impone una receta.** Pantallas de `apps/view` según cuándo nacieron:

  | Nacidas | Tira de cifras | `load-state` | Píldora de frescura |
  |---|---:|---:|---:|
  | antes del 2026-10-19 (255) | 44 % | 28 % | 25 % |
  | desde que `check:pantalla` frena el push (94) | **89 %** | **97 %** | **93 %** |

  La compuerta cumple lo que pide, pero lo que pide es **presencia** (`scripts/check-pantalla.js:67-130`). La
  propia skill lo admite: «una pantalla con `MetricStrip` arriba y un muro gris abajo pasa en verde»
  (`diseno/SKILL.md:232-236`). Es una correlación; parte puede venir de la skill, que pide lo mismo.
- **Sin tipos de pantalla ni referencias, la IA cae en su receta por defecto.** La práctica externa coincide:
  en un sistema operativo, el remedio contra lo genérico no es «más creatividad», es ser específico de la tarea
  (`04` §1.4).
- **Matiz:** la guía de Anthropic sobre diseño frontend lista como rasgos típicos de IA el casi-negro `#111` y
  la tipografía monoespaciada en etiquetas de datos, dos rasgos de «Mercado». Valen porque son una decisión
  explícita, no un default; conviene que la hoja de reglas lo diga.

### 2.3 «Textos sin sentido e información de más»

- **Párrafos.** Entre **645 y 839 bloques de más de 25 palabras**, el 16–20 % de todo el texto visible (el
  rango sale de no saber qué rama de cada `@if` se ve). Se juntan en Pedido, Bancos, Calendario de pagos y Mi
  trabajo (un tercio de sus palabras está en párrafos). **Surtir, Revisión de pedidos y Tienda en vivo no tienen
  ni uno**: se puede.
- **Jerga interna a la vista.** 383 textos con el vocabulario de las reglas de veracidad («sin medir»,
  «testigo», «derivado del ERP»); 175 con términos de ingeniería (motor, feed, ODS, API); 50 con nombres de
  tablas o columnas (`kdm1`, `analytics.erp_purchase_orders`); 18 con códigos internos (`ADR-021`, `P-06` en
  Mi trabajo). Pedido le dice al comprador que capturar la cadencia «es el siguiente paso»
  (`compras-pedido-real.component.ts:1419`).
- **Errores crudos.** En 659 lugares el mensaje del servidor se pinta tal cual. 83 caen al inglés del navegador
  («Http failure response…»), que es lo que ve un teléfono sin red. 312 avisos se titulan sólo «Error». El 28 %
  de los 2,960 mensajes del API trae nombres de campo («brand_id inválido»). El traductor bueno
  (`motivoHttp`) existe y lo usan 14 archivos.
- **Lo que se pierde en el teléfono.** Al apilar la tabla, el encabezado se oculta y queda el rótulo de cada
  celda; 18 rótulos pierden lo que decía el encabezado. En OC abiertas, «Total con IVA» en escritorio es
  «Total» en el teléfono (`compras-oc-abiertas.component.ts:246` y `:270`), en la misma pantalla del incidente
  que originó la regla de montos. `check:montos` sólo lee el encabezado.
- **Vocabulario que cambia.** «cj» y «Cja» en la misma pantalla; «pz», «pza», «pzs» y «piezas»; «OC» y
  «orden de compra»; 231 rótulos con Mayúsculas Al Estilo Inglés; 61 usos de voseo en texto de interfaz (la
  compuerta `check-voseo.js` existe y no la corre nadie).
- **Información de más.** 80 de 208 subtítulos de página pasan de 20 palabras, y varios narran la tabla de
  abajo («Una fila por producto, una columna por almacén»). Etiquetas muestra siempre «· impresión aislada ✓»,
  un diagnóstico para soporte. El diccionario de ayuda pesa **324 KB**, más que `DESIGN.md`, y nada le pone
  techo.

### 2.4 Lo que cuesta, y dónde

- **Retrabajo.** En 90 días, 2,077 commits tocaron interfaz y el 35 % son `fix`. Entre el **8 y el 15 %** son
  retrabajo de texto o estructura («ya no dice», «quita», «aviso», «rediseño»). Es un rango, no una cifra: el
  patrón tiene falsos positivos y también se le escapan casos (`03` §6).
- **Concentración.** Caja General recibió 188 commits, Calendario de pagos 141, Pedido 98. Las tres
  pantallas más grandes de la app (9,976, 6,839 y 6,720 líneas) están entre las más usadas.
- **Dónde importa.** De 212 pantallas con uso, **25 se llevan el 80 %**, y Mi trabajo sola casi un tercio. Lo
  que se arregle ahí lo ve casi todo el mundo.

---

## 3. Por qué pasa: los huecos del sistema

Ordenados por cuánto explican los síntomas: **(I)** inconsistencia · **(G)** genérico · **(T)** texto sin
sentido · **(M)** información de más.

| # | Hueco | Explica | Evidencia |
|---|---|---|---|
| 1 | **No hay piezas ni plantillas.** Cero componentes Angular en `libs/`; las piezas canónicas viven dentro de `apps/view` y las otras dos apps no pueden usarlas. `DESIGN.md` declara sin componente: formulario, tabla, vacío, pastilla, pasos y buscador | I, G | `libs/ui-web/src/index.ts:8-11` · `DESIGN.md:428` |
| 2 | **No hay referencias.** Cero capturas en `docs/`. El «ejemplo resuelto» de la skill es un análisis, no una pantalla, y la pantalla que analiza tiene 6,839 líneas y 141 commits en 90 días | I, G | `diseno/EJEMPLO_CALENDARIO_PAGOS.md:13-15` |
| 3 | **Nadie ve la pantalla.** La regla 3 impide servir la app en local y no hay vista previa por cambio. El e2e cubre ~21 de 355 páginas, no compara capturas y no corre en el CI. La Definición de Terminado no tiene paso visual; la plantilla de PR no pide captura | I, G, T, M | `METODO_DE_TRABAJO.md:232-246` · `.github/pull_request_template.md` |
| 4 | **No hay contrato de texto, y varias reglas premian explicar.** «Todo número no trivial lleva su lectura en llano al lado»; la regla P de `check:pantalla` pide ayuda contextual; «declarar lo no medido» se lee como «escribir que no se midió» | T, M | `ESTANDAR_DE_INTERFACES.md:198` · `check-pantalla.js:85-89` |
| 5 | **La decisión no tiene un paso previo.** Las cinco preguntas de la skill están escritas en 9 de 282 docs de fase y en 40 de 936 commits de UI. Ningún instrumento las exige | M, G | `diseno/SKILL.md:76-77,99-100` |
| 6 | **Las compuertas miden presencia, y ninguna de UI frena el despliegue.** Las del CI van en un job con `continue-on-error`; el sello `sellar` sólo espera `build` y `secret-scan`; el resto corre en el pre-push local y depende de que cada máquina lo tenga instalado. Voseo y código de sucursal: escritas y desconectadas | G, M | `ci.yml:407` y `:1333` (en `HEAD`) |
| 7 | **La guía es enorme, mitad relato y contradictoria.** 164–215 KB obligatorios contra el límite de 40 KB; entre 24 y 45 % es historia de incidentes; 17 contradicciones entre `CLAUDE.md`, `DESIGN.md`, el estándar y las skills, 12 de ellas detectadas el 2026-11-04 y sin resolver. Los números de línea que la skill cita de `DESIGN.md` se corrieron unas 68 líneas | I | `03` §1 · `auditoria-diseno/VALORES.md:303-321` |
| 8 | **La base no está decidida.** La licencia de PrimeNG sigue abierta; 9 de 10 decisiones de `DESIGN.md` esperan firma desde el 2026-10-03; `modern-web-guidance` no está en git; cada máquina tiene skills y memorias distintas | I | `DESIGN.md:70` · `DESIGN.md:1506-1580` |

**La contradicción más cara** es la del bloque de diseño de `CLAUDE.md` (`CLAUDE.md:259-262`): dice Fraunces
(retirada el 2026-06-24), paleta Stone (hoy Zinc), fondo oscuro espresso (retirado el 2026-09-14) y
«migración pendiente» (aplicada en junio). Es lo único de diseño que llega a **toda** sesión, haya cargado la
skill o no.

---

## 4. Qué hacen otros

Las diez prácticas de mayor impacto para un equipo como el nuestro. El detalle, con más fuentes y su costo
estimado, está en `04_PRACTICA_EXTERNA.md`.

1. **Guía en capas: corta siempre cargada, el resto consultable.** Atlassian comparó un `DESIGN.md` de 80 KB
   contra su catálogo consultable (servidor MCP): el archivo gastó cerca del doble de tokens, tardó más
   (6 min 46 s contra 5 min 1 s) y hacía que el agente **re-creara componentes en vez de usarlos**. En otro
   artículo reporta, con el catálogo, 11 % menos errores de lint y tareas 34 % más rápidas (cifras propias, sin
   método publicado). Con 500 instrucciones a la vez, los mejores modelos cumplen el 68 %.
   [Atlassian, DESIGN.md](https://www.atlassian.com/blog/how-we-build/atlassians-design-md-is-here-what-we-learned-testing-portable-design-context-in-practice) ·
   [Atlassian, MCP](https://www.atlassian.com/blog/ai-at-work/teaching-ai-to-speak-our-design-language) ·
   [IFScale](https://arxiv.org/abs/2507.11538)
2. **Un catálogo que la IA consulta, con validación.** PrimeNG publica su propio servidor MCP con
   `validate_usage`, que contrasta el uso de un componente contra su API. [primeng.dev/mcp](https://primeng.dev/mcp)
3. **Cinco o seis tipos de página fijos.** SAP Fiori los llama *floorplans*; Cloudscape, *patterns*. Cada
   pantalla declara el suyo antes de nacer.
   [SAP Fiori](https://www.sap.com/design-system/fiori-design-web/v1-154/page-types/floorplans/when-to-use-which-floorplan) ·
   [Cloudscape](https://cloudscape.design/patterns/)
4. **Una página de referencia por tipo, que se copia.** Los ejemplos guían mejor que las listas de reglas.
   [Anthropic, context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
5. **Lo que no admite excepción se ejecuta, no se pide:** sólo tokens y sólo componentes del sistema, con un
   conteo periódico de lo hecho a mano. [stylelint-declaration-strict-value](https://www.npmjs.com/package/stylelint-declaration-strict-value)
6. **La prioridad de contenido, escrita antes de diseñar:** qué ve primero, qué después, qué no.
   [A List Apart, priority guides](https://alistapart.com/article/priority-guides-a-content-first-alternative-to-wireframes/)
7. **No explicar la interfaz.** El texto de ayuda sólo entra con evidencia de que alguien se equivocó; las
   cosas se nombran como las nombra quien las usa.
   [GOV.UK, writing for user interfaces](https://www.gov.uk/service-manual/design/writing-for-user-interfaces)
8. **Glosario con términos vetados, revisado en el CI**, contando como error sólo lo que nunca da falso
   positivo. [Shopify Polaris, content](https://shopify.dev/docs/apps/design/content) ·
   [PatternFly, terminology](https://www.patternfly.org/ux-writing/terminology) ·
   [GitLab con Vale](https://docs.gitlab.com/development/documentation/testing/vale)
9. **Revisión por captura con una rúbrica de sí/no:** un LLM filtra, una persona firma; y regresión visual de
   cada página de referencia. [Playwright, snapshots](https://playwright.dev/docs/test-snapshots)
10. **Pruebas cortas en el piso:** primer clic y rondas de cinco personas. Si el primer clic es correcto, 87 %
    completa la tarea; si no, 46 %.
    [Bailey y Wolfson, primer clic](https://link.springer.com/content/pdf/10.1007/978-3-642-02806-9_1.pdf) ·
    [NN/g, 5 usuarios](https://www.nngroup.com/articles/why-you-only-need-to-test-with-5-users/)

---

## 5. Qué nos falta — propuesta, en orden

Ordenada con la regla de siempre: **mucho efecto y poco esfuerzo primero.** Esfuerzo: S (días), M (semanas),
L (más).

### A. Se puede empezar ya

| # | Qué | Ataca | Esfuerzo | Primer paso |
|---|---|---|---|---|
| A1 ✅ [`REGLAS_DE_INTERFAZ.md`](../../REGLAS_DE_INTERFAZ.md) | **Una hoja de reglas de interfaz que quepa**: las 15–20 reglas que más cuestan, en imperativo, sin relatos, de 6 KB o menos, cargada siempre por la skill `diseno`. Corregir el bloque de diseño de `CLAUDE.md`. La historia se queda donde está | I, G, T | S | Borrador con las reglas de más retrabajo de §2 |
| A2 ✅ [`VOCABULARIO_DE_PANTALLA.md`](../../VOCABULARIO_DE_PANTALLA.md) | **Contrato de texto** (parte de la hoja): tuteo; botón = verbo + objeto; ningún párrafo que explique cómo funciona el sistema; vocabulario del usuario y sus abreviaturas únicas (pieza, caja, orden de compra); términos vetados (ODS, latido, carril, testigo, motor, feed, nombres de tablas, códigos ADR y del tracker); todo error pasa por `motivoHttp`; lo no medido se dice con un estado visual, no con una frase | T, M | S | Glosario corto de 30–50 términos |
| A3 🧪 [`check-texto-pantalla.js`](../../../scripts/check-texto-pantalla.js) | **Compuertas de texto que se ejecutan**: conectar `check-voseo.js`; una nueva para términos vetados, códigos internos y error crudo (sólo reglas sin falsos positivos, con su prueba negativa); `check:montos` también lee el rótulo de la celda | T | S | Conectar voseo y medir el rojo de hoy |
| A4 🧪 [`check-ficha-pantalla.js`](../../../scripts/check-ficha-pantalla.js) | **La ficha de decisión antes de generar**: las cinco preguntas como plantilla corta en el commit o PR de UI; la compuerta verifica que exista (no que sea buena) | M, G | S | Plantilla de 10 líneas |
| A5 🧪 [`check-pantalla.js`](../../../scripts/check-pantalla.js) | **`check:pantalla` deja de exigir la misma receta**: tira de cifras y frescura sólo donde el tipo de pantalla lo pide. Lee la tabla firmada de B1; la pieza que el tipo no pide sólo avisa | G, M | S, tras B1 | — |

### B. Necesita una decisión

| # | Qué | Ataca | Esfuerzo | Depende de |
|---|---|---|---|---|
| B1 🧪 [`TIPOS_DE_PANTALLA.md`](../../TIPOS_DE_PANTALLA.md) | **Cinco o seis tipos de pantalla** (quedaron siete, medidos contra 41 pantallas): bandeja de trabajo, lista-reporte, ficha, captura paso a paso, tablero y escaneo en piso. Cada pantalla declara el suyo | I, G, M | S | D2 |
| B2 | **Una pantalla de referencia por tipo**, elegida entre las que ya existen y llevada al estándar (candidatas de piso: Surtir y Revisión de pedidos, que ya no tienen párrafos), con su captura a 390 px y en escritorio | I, G | M | B1 |
| B3 | **Ver la pantalla antes de soltarla**: extender el arnés de `e2e/inventario-fisico` (bundle de producción, API simulada, sin escrituras, compatible con la regla 3) a las 25 pantallas de más uso; captura por cambio, rúbrica de sí/no y regresión visual de las referencias | I, G, T, M | M | D4 |
| B4 | **Componentes de página compartidos** en una librería que hospede Angular, para las tres apps | I | L | D1, D3 (toca configuración de Nx) |
| B5 | **Catálogo consultable para la IA**: el MCP de PrimeNG, si PrimeNG se queda | I | S | D1 |

**Orden recomendado:** A1 y A2 juntas → A3 → B1 y B2 → B3 → A5 → B4 y B5 cuando se decida D1. La evaluación
por apartado que EA ya hace (frente 1, inventario 13+13) sigue igual: es la revisión de lo que existe; esta
propuesta ataca **cómo se genera** lo que viene.

---

## 6. Decisiones de Edgar

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| D1 | **Base de componentes** | PrimeNG con licencia · quedarse en la versión abierta · nativo + propio | Es tuya, y bloquea B4 y B5. Lo demás (A1–A4, B1–B3) no la espera |
| D2 | **Los tipos de pantalla** | aprobar la lista de B1 · ajustarla | ✅ **Firmada por Edgar el 2026-12-07**: siete tipos, después de leer 41 pantallas (se agregó `catalogo` y `escaneo` pasó a `piso`) |
| D3 | **Dónde vive este trabajo** | dentro de EA (firmar su D1 «transversal») · fase nueva | ✅ **Firmada por Edgar el 2026-12-07: dentro de EA**, como frente «cómo se genera», con A1 y A2 primero. Equivale a firmar la D1 (b) del plan de EA |
| D4 | **Qué compuertas de UI frenan** | ninguna (hoy) · sólo las de texto sin falsos positivos y tokens · todas | **Sólo las sin falsos positivos**: frenar con ruido enseña a saltarse la compuerta |
| D5 | **Dueño y cierre** | — | Claude levanta, escribe y mide; Edgar firma la hoja (A1–A2) y los tipos (B1) |
| D6 | **Las nueve decisiones de diseño abiertas** de `DESIGN.md` (D-1 a D-10) y el paso de 16 px de la escala tipográfica | — | Una sesión de revisión; varias se resuelven con «la que ya está en el código» |

---

## 7. Lo que no se midió

- **Ninguna pantalla se vio encendida.** Contraste, jerarquía pintada y carga visual quedan fuera; todo efecto
  visual de este documento es inferencia del código.
- **Cuántas máquinas tienen el pre-push instalado**: de eso depende que corran las compuertas locales.
- **Cuántos tokens consume de verdad la guía** (estimado en 45–60 mil, sin tokenizador).
- **El retrabajo exacto**: 8–15 % es un rango.
- **El peso de cada variante por uso** (cuántas personas ven cada forma de botón o de vacío).
- **Sin fuente primaria:** cómo medir la adopción de componentes en plantillas Angular, y Vale aplicado a
  texto en español dentro de plantillas.
