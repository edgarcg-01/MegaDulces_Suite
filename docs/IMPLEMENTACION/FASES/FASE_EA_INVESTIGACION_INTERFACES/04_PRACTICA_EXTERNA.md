# Cómo los equipos y sistemas de diseño serios logran interfaces consistentes, específicas y con buen contenido (también cuando las genera una IA)

> **Índice** (sección → línea → KB). Leer por tramos: `sed -n 'DESDE,HASTAp'`.
>
> - 0. Resumen: qué ataca qué → línea 32 → 1 KB
> - 1. Generación de UI con LLMs y agentes: cómo restringen la salida → línea 50 → 16 KB
> - 2. Contenido y UX writing → línea 212 → 8 KB
> - 3. Patrones y arquetipos de página: fijar la estructura → línea 320 → 4 KB
> - 4. Gobernanza: medir la adopción y evitar la deriva → línea 368 → 4 KB
> - 5. Interfaces operativas en teléfono para trabajadores de piso → línea 418 → 4 KB
> - 6. Proceso: definir la tarea antes de diseñar, y probar barato → línea 470 → 4 KB
> - 7. Lo que no se pudo citar con fuente primaria → línea 525 → 1 KB


**Investigación externa (web), 2026-12-07.** Para un equipo de 4 devs que genera casi todas sus pantallas con Claude Code (Angular + PrimeNG + Tailwind), con usuarios operativos sin capacitación (~97 % en teléfono, en piso) y oficinas en escritorio.

**Síntomas a atacar** (se usan como etiquetas en todo el informe):
- **[INC]**: interfaces inconsistentes entre módulos.
- **[GEN]**: diseño genérico «de IA».
- **[TXT]**: textos sin sentido, o que narran cómo funciona el sistema.
- **[MÁS]**: información innecesaria en pantalla.

**Cómo leer las fuentes.**
- **[P]** es fuente primaria: el dueño del sistema, el autor del estudio o la norma.
- **[S]** es secundaria: resumen, blog de terceros o fragmento de buscador sin leer la página entera.
- Lo que no se pudo citar va marcado **«sin fuente primaria»**.
- Las cifras de costo para un equipo de 4 son **estimación propia**, no salen de ninguna fuente.
- Varias fuentes canónicas son anteriores a 2024 (NN/g 2000–2020, GOV.UK 2018). Se usan porque siguen vigentes y se marca su año.

---

## 0. Resumen: qué ataca qué

| Práctica | INC | GEN | TXT | MÁS | Costo para 4 |
|---|:-:|:-:|:-:|:-:|---|
| Catálogo cerrado consultable bajo demanda (MCP o skill) en vez de prosa larga siempre cargada | ●● | ● | | | Bajo–medio |
| Arquetipos de página fijos (floorplans) como plantillas de código | ●● | ●● | | ●● | Medio (una vez) |
| Una página de referencia canónica por arquetipo | ●● | ●● | ● | ● | Bajo |
| Compuertas deterministas: lint de tokens y uso de componentes como hook o CI | ●● | ● | | | Bajo |
| Vocabulario controlado + lint de contenido (Vale) | ● | | ●● | | Bajo–medio |
| Regla «no explicar la interfaz; ayuda sólo con evidencia» | | | ●● | ●● | Muy bajo |
| Content-first / priority guide por pantalla antes de generar | | ● | ●● | ●● | Bajo por pantalla |
| Revisión por captura con rúbrica (LLM juez como filtro, persona decide) + regresión visual | ●● | ● | ● | ● | Medio |
| Reglas de teléfono en piso (objetivos ≥1 cm, una cosa por pantalla, reconocer > recordar) | ● | | | ●● | Bajo |
| Pruebas cortas con usuarios reales en piso (primer clic, 5 usuarios) | | ● | ●● | ●● | Bajo–medio, recurrente |
| Medir la deriva y gobernar las excepciones (snowflakes) | ●● | | | | Bajo, recurrente |

---

## 1. Generación de UI con LLMs y agentes: cómo restringen la salida

### 1.1 Un catálogo cerrado, consultable bajo demanda, en lugar de prosa larga [INC][GEN]

**Qué hacen.** Los sistemas maduros exponen sus componentes, tokens, ejemplos y reglas como **datos estructurados que el agente consulta cuando los necesita**, vía servidor MCP, registro o `llms.txt`, en vez de un documento largo cargado siempre.

- **Atlassian** partió su sistema de diseño en esquemas legibles por máquina (componentes, iconos, tokens, reglas de lint y guías), escritos en TypeScript junto al código. Desde esa única fuente genera el servidor MCP, la skill y los `DESIGN.md` [P]. Medido contra agentes sin MCP, reporta:
  - 4.9 % más precisión en el código y 11 % menos errores;
  - tareas 34 % más rápidas, con 16 % menos tokens y 26 % menos llamadas a herramientas;
  - hasta 52 % más precisión en consultas puntuales.
  - Fuente: https://www.atlassian.com/blog/ai-at-work/teaching-ai-to-speak-our-design-language (2 jun 2026).
- **La prueba que más importa para este equipo: Atlassian comparó un `DESIGN.md` de 80 KB con su MCP y su skill.** El archivo único gastó en promedio 7.21 M de tokens frente a 3.75 M del MCP (≈92 % más), con ≈2.7× más varianza entre corridas. Además:
  - «carga todo, cada vez»;
  - como excluía la guía de código, los agentes tendían a **re-crear componentes en vez de importarlos**.
  - Su recomendación: si el agente soporta MCP o skills, usarlos, y acompañarlos de reglas de lint que hacen cumplir el estándar «sin gastar un solo token».
  - Fuente [P]: https://www.atlassian.com/blog/how-we-build/atlassians-design-md-is-here-what-we-learned-testing-portable-design-context-in-practice (15 jun 2026). Los autores advierten que no es un estudio concluyente.
- **PrimeNG ya tiene MCP oficial** (`@primeng/mcp`), de sólo lectura, con 8 herramientas [P]: `list`, `search`, `get_component` (entradas y salidas de Angular), `get_guide`, `get_example`, `get_setup`, **`validate_usage`** (contrasta el uso de un componente contra los metadatos de su API) y `version`. Fuente: https://primeng.dev/mcp. También publica `llms.txt` y `llms-full.txt`: https://primeng.org/llms.
- **shadcn**: su servidor MCP permite «explorar, buscar e instalar» componentes de un registro, propio o de terceros, desde lenguaje natural [P]: https://ui.shadcn.com/docs/mcp. El registro tipa los ítems, y entre esos tipos están `registry:block` («componentes complejos de varios archivos») y `registry:page` («páginas o rutas»). Es decir, **plantillas de página como unidad instalable** [P]: https://ui.shadcn.com/docs/registry/registry-item-json. Es ecosistema React; para Angular la idea se adapta, no el producto.
- **v0 (Vercel)**: el registro con tokens, fuentes, componentes y *blocks* le da a v0 «un punto de partida y contexto sobre tu sistema de diseño». Vercel recomienda no alterar los primitivos base, porque v0 está entrenado en las implementaciones por defecto y «puede batallar con personalizaciones» [P]: https://v0.app/docs/design-systems (guía *legacy*; la vigente es «Design Systems 2.0»).
- **Figma MCP + Code Connect**:
  - Code Connect liga cada componente de Figma con su componente de código, y esa liga viaja al agente.
  - La herramienta `create_design_system_rules` escanea el repo y genera un archivo de reglas (tokens, librerías, nomenclatura).
  - Figma reporta, de pruebas internas y de clientes alfa, salida «más consistente».
  - Fuentes [P]: https://www.figma.com/blog/design-systems-ai-mcp/ (6 ago 2025) · https://help.figma.com/hc/en-us/articles/32132100833559-Guide-to-the-Dev-Mode-MCP-Server
- **Storybook MCP**: expone un manifiesto de componentes (props, historias, imports, descripciones), herramientas de vista previa y `test-run` [P]: https://storybook.js.org/docs/ai/mcp/overview. **Para Angular sólo funciona con el builder Vite** (`@storybook/angular-vite`); con Webpack no está soportado [P]: https://storybook.js.org/docs/ai/manifests.
- **Cloudscape (AWS)** publica `llms.txt`, cada página en Markdown y la API de cada componente en JSON. Recomienda «reglas de dirección» cortas enviadas con cada prompt (p. ej. «importa de `@cloudscape-design/components`») [P]: https://cloudscape.design/gen-ai/ai-tools/llms-txt-files/ (28 oct 2025).

**Por qué funciona.** El agente deja de **inventar** componentes y valores plausibles y pasa a **buscarlos**. Hardik Pandya (Atlassian) lo resume así: «Los LLM derivan, fabrican tokens y empiezan cada sesión de cero» [P]: https://hardik.substack.com/p/expose-your-design-system-to-llms (3 mar 2026).

**Costo para 4.**
- Conectar el MCP de PrimeNG: minutos.
- Catálogo propio (componentes y arquetipos de la suite) como skill corta + índice: 1–3 días.
- Generarlo desde código, para que no se desfase: 1–2 semanas.

### 1.2 Reglas cortas siempre cargadas; el resto, bajo demanda [INC][TXT]

**Qué dicen las fuentes.**
- **Claude Code (documentación oficial)** [P]: https://code.claude.com/docs/en/best-practices
  - «Keep CLAUDE.md short»: cada línea de `CLAUDE.md` «toma un poco de la atención de Claude en *cada* tarea, sea relevante o no».
  - Debe contener sólo lo que Claude no puede deducir del código: comandos para verificar, dónde el código engaña, decisiones que no están en el repo y lo que hubo que corregir dos veces.
  - «Si Claude sigue ignorando una línea que *sí* está en CLAUDE.md, agregar IMPORTANT probablemente no lo arregle»: o el archivo creció tanto que la línea se pierde, o es una regla sin excepciones y va en un hook.
  - Los procedimientos van en **skills**, que el modelo sólo lee completas cuando la tarea las pide.
- **Anthropic, ingeniería de contexto** [P]: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
  - El objetivo es «el conjunto más pequeño posible de tokens de alta señal».
  - Contra las listas de casos: los equipos «meten una lista interminable de casos borde en el prompt… No lo recomendamos».
  - Lo que sí recomienda: «un conjunto curado de ejemplos diversos y canónicos»; «para un LLM, los ejemplos son las “imágenes” que valen más que mil palabras».
  - Existe una «altura correcta»: ni lógica rígida codificada en el prompt ni guía vaga.
- **Evidencia cuantitativa (IFScale, Distyl AI, NeurIPS 2025)** [P]: https://arxiv.org/abs/2507.11538
  - Con 500 instrucciones simultáneas, los mejores modelos de frontera cumplen sólo ≈68 %.
  - Hay sesgo hacia las instrucciones que aparecen primero.
  - **Implicación:** ~400 KB de guía en prosa son cientos o miles de instrucciones; ninguna IA las sigue todas a la vez.
- **Cursor** recomienda reglas de menos de 500 líneas, partidas por tema, con ejemplos concretos o referencias `@archivo` [P]: https://cursor.com/docs/rules
- **Anthropic sobre su skill de frontend:** es un prompt de ≈400 tokens, puesto en una skill «para que tareas no relacionadas no lo carguen» [P]: https://claude.com/blog/improving-frontend-design-through-skills

**Cómo se ve en la práctica.**
- Tres capas:
  1. siempre cargado, ≤1 pantalla: los no-negociables y los comandos de verificación;
  2. skills por oficio y arquetipo, ≤1–2 KB cada una, con ejemplos;
  3. referencia larga consultable: catálogo y MCP.
- Lo que tiene cero excepciones sale de la prosa y pasa a hook o lint (ver 1.5).

**Costo para 4.** Reescribir la guía en tres capas: 1–2 semanas de un dev con revisión de los demás. El ahorro en tokens y en retrabajo es recurrente.

### 1.3 Ejemplos canónicos y páginas de referencia [INC][GEN]

- **Anthropic**: ejemplos diversos y canónicos, no reglas exhaustivas (fuente en 1.2) [P].
- **NN/g evaluó herramientas de prototipado con IA** sobre un caso real [P]: https://www.nngroup.com/articles/ai-prototyping/ (24 oct 2025)
  - Los prompts largos y detallados (componentes, lenguaje visual, estados de interacción) dieron resultados cercanos al diseño humano.
  - Un adjunto de referencia funcionó mejor todavía: «cuanto más alta la fidelidad del archivo adjunto, más fiel la traducción». El marco de Figma fue lo más preciso.
  - Con prompts vagos, varias herramientas interpretaron «página de perfil» como un widget de red social: **eligieron el patrón equivocado**.
- **Cursor**: incluir ejemplos concretos o referenciar archivos con `@archivo` [P] (fuente en 1.2).

**Práctica.** Una página real y aprobada por arquetipo (bandeja, lista, ficha, captura, tablero) que el agente **copia y adapta**, citada por ruta en la skill del arquetipo.

**Costo para 4.** Bajo: elegir o pulir 5–6 pantallas existentes. Esas pantallas pasan a ser el estándar vivo.

### 1.4 Cómo evitar la estética genérica de IA («AI slop») [GEN]

**Lo que Anthropic documenta sobre sus propios modelos** [P]:
- **Convergencia distribucional.** Sin guía, el modelo cae en las elecciones «seguras» que dominan los datos de entrenamiento: «fuentes Inter, degradados morados sobre blanco, animación mínima».
- Al prohibir esos defaults, el modelo converge en defaults nuevos (p. ej. Space Grotesk), así que hay que pedir variación explícita.
- Fuente: https://claude.com/blog/improving-frontend-design-through-skills

**La skill oficial `frontend-design`, versión vigente** [P]: https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md
- Lista los rasgos en los que hoy se agrupa el diseño generado por IA:
  - el «kit SaaS de tarjetas»: contenido picado en tarjetas idénticas, un mismo radio para todo, la misma sombra gris y degradados como adorno;
  - una etiqueta en MAYÚSCULAS espaciadas sobre cada título;
  - metadatos unidos con puntos medios («A · B · C»);
  - «→» pegado a enlaces y botones;
  - casi-negro teñido (#0B0B0B, #111) en lugar de negro;
  - monoespaciada para etiquetas de datos pequeñas;
  - numeración 01/02/03 cuando el contenido no es una secuencia.
- Su criterio: «son defaults, no decisiones»; son legítimos si el brief los pide, pero no hay que gastar la libertad en ellos.
- Su proceso, en dos pasadas:
  1. escribir un plan de diseño compacto (paleta de 4–6 valores, tipos y sus roles, maqueta ASCII de la disposición, principios);
  2. revisarlo contra el brief y corregir lo que «se lea como el default genérico», **antes** de codificar.
- Autocrítica: «toma capturas para revisar… una imagen vale 1000 tokens».

> **Observación para este equipo:** dos de esos rasgos coinciden con tokens declarados en «Mercado»: el oscuro zinc `#111111` en Operations y Geist Mono. Según la propia skill, no es un error si fueron **decisión**. Conviene que lo sea explícitamente.

**Matiz importante para software operativo** (síntesis propia, apoyada en NN/g): el remedio contra lo genérico en un ERP **no es «ser más creativo»**. Es ser **específico de la tarea y del propio sistema**.
- NN/g describe el fallo típico de los prompts vagos como «layouts Frankenstein»: piezas correctas por separado, sin jerarquía, con «repetición sin propósito que sólo agrega ruido» y énfasis visual que contradice la prioridad del contenido [P]: https://www.nngroup.com/articles/vague-prototyping/ (5 dic 2025).
- NN/g recomienda dar **datos de muestra realistas** (incluso en JSON) para que la IA agrupe bien la información.
- Sin especificación visual, las salidas resultan «planas e intercambiables» [P] (fuente en 1.3).

**Prácticas.**
- La skill de diseño lista los rasgos genéricos prohibidos *para Operations*.
- Cada pantalla se genera **con datos reales o realistas** (nunca lorem ipsum).
- El agente escribe primero la jerarquía (qué es primario, secundario, oculto) y luego codifica.

**Costo.** Muy bajo.

### 1.5 Lo que no admite excepción se ejecuta, no se pide [INC]

- **Claude Code** [P] (fuente en 1.2):
  - «Si algo tiene que pasar cada vez, conviértelo en hook, regla de denegación o configuración administrada. CLAUDE.md es para guías, y Claude puede decidir que una guía no aplica».
  - Un hook `Stop` puede devolver al agente a trabajar hasta que pase la verificación.
  - Advierte no exagerar: un hook es para reglas con **cero** excepciones.
- **Hardik Pandya (Atlassian)** [P] (fuente en 1.1):
  - el sistema tiene una capa de tokens con alias y un `token-audit.js` en CI que rechaza (sale con código 1) todo valor de CSS escrito a mano;
  - resultado medido en un proyecto: **418 valores hardcodeados en 28 archivos → 0**;
  - «La documentación te dice qué existe. Esto además bloquea lo que no debería existir».
- **Herramientas existentes:**
  - `stylelint-declaration-strict-value`: obliga a usar variables, funciones o palabras clave en las propiedades que elijas, p. ej. `/color$/` [P]: https://npmjs.com/package/stylelint-declaration-strict-value
  - La regla `use-design-tokens` de Mozilla: colores sólo por token [P]: https://firefox-source-docs.mozilla.org/code-quality/lint/linters/stylelint-plugin-mozilla/rules/use-design-tokens.html
  - `primer/colors` y `primer/spacing` de GitHub Primer [S]: https://npmjs.com/package/stylelint-config-primer
  - `validate_usage` del MCP de PrimeNG [P] (fuente en 1.1).
- **Atlassian**: acompañar el MCP con lint, que hace cumplir el estándar sin gastar tokens [P] (fuente en 1.1).

**Lo que falta en Angular.** No hay un equivalente directo de `react-scanner` para detectar en las plantillas elementos ad-hoc (p. ej. `<button>` crudo en vez de `p-button`, o tablas a mano). Hay que escribir un script sobre el parser de plantillas de Angular (`@angular/compiler`) o un `grep` acotado. **Sin fuente primaria.**

**Costo para 4.** Bajo: 1–3 días por regla, con su prueba negativa.

### 1.6 Evaluación con capturas: LLM-juez con rúbrica, y sus límites [INC][GEN][MÁS]

- **Anthropic, documentación de evaluaciones** [P]: https://platform.claude.com/docs/en/test-and-evaluate/develop-tests
  - Las rúbricas deben ser «detalladas y claras», con reglas de reprobación automática.
  - Pedir al modelo que razone antes de puntuar y descartar ese razonamiento.
  - **Probar la confiabilidad del juez antes de escalarlo.**
- **Claude Code** [P] (fuente en 1.2): una «captura del navegador junto al mockup» como verificación que el agente puede correr. También `/verify`, que construye la app y mira el resultado.
- **Lo que dice la investigación sobre jueces multimodales:**
  - **UICrit** (UIST 2024, Google/Berkeley): 3,059 críticas de 7 diseñadores sobre 983 pantallas. Few-shot con críticas reales y *visual prompting* mejoraron 55 % la retroalimentación del LLM, que aun así **queda por debajo de expertos humanos** [P]: https://arxiv.org/abs/2407.08850
  - **«MLLM as a UI Judge»** (oct 2025): GPT-4o, Claude y Llama «aproximan las preferencias humanas en algunas dimensiones pero divergen en otras». Sirven como evaluadores tempranos para descartar opciones, **no reemplazan** la investigación con usuarios [P]: https://arxiv.org/abs/2510.08783
  - **DesignPref** (nov 2025) reporta que incluso las calificaciones de diseñadores con rúbrica son ruidosas por desacuerdo entre ellos [S, sólo resumen]: https://arxiv.org/html/2511.20513v1
- **Un modelo de rúbrica bien hecha:** NN/g convirtió sus guías de mensajes de error en 12 criterios puntuados 1–4 (visibilidad, comunicación, eficiencia), con calificación A–D [P]: https://www.nngroup.com/articles/error-messages-scoring-rubric/ (jun 2023).

**Práctica recomendada** (síntesis):
- Usar el juez para criterios **objetivos y binarios**: ¿hay texto que explica la interfaz?, ¿más de un botón primario?, ¿algún monto sin «con IVA / sin IVA»?, ¿objetivos táctiles <48 px?, ¿se usó el arquetipo correcto?
- No usarlo para «¿está bonito?».
- La firma final es de una persona, mirando la captura **en teléfono**.

**Costo para 4.** Medio: rúbrica y harness de capturas, 3–5 días; después, recurrente y barato.

### 1.7 Regresión visual [INC]

- **Playwright** `toHaveScreenshot()` compara contra una imagen de referencia, con tolerancias (`maxDiffPixels`, `maxDiffPixelRatio`) y máscaras para zonas dinámicas.
- Advierte que el render varía por SO, navegador y hardware, así que las referencias se generan en un entorno fijo (p. ej. el CI) [P]: https://playwright.dev/docs/test-snapshots
- **Uso aquí:** una captura por arquetipo y por pantalla crítica, en viewport de teléfono y de escritorio. Detecta que un cambio a un componente compartido rompió otras pantallas.
- **Costo para 4.** Medio. El riesgo es el mantenimiento de las referencias: conviene empezar por 5–10 pantallas.

---

## 2. Contenido y UX writing

### 2.1 No explicar la interfaz; texto de ayuda sólo con evidencia [TXT][MÁS]

- **GOV.UK Service Manual** [P]: https://www.gov.uk/service-manual/design/writing-for-user-interfaces (2018, vigente)
  - «Si te encuentras teniendo que explicar cómo funciona la interfaz, es señal de que algo salió mal».
  - «Sólo agrega texto de ayuda si la investigación con usuarios muestra que lo necesitas».
  - «Pon primero las palabras importantes y quita las innecesarias».
- **NN/g:**
  - Las instrucciones al inicio de un formulario casi no se leen y se olvidan con las interrupciones, que en móvil son comunes [P]: https://www.nngroup.com/articles/required-fields/
  - Los usuarios evitan leer ayuda, y en especial instrucciones [P]: https://www.nngroup.com/articles/help-and-documentation/
  - La gente escanea; leer todo o casi todo «es extremadamente raro» [P]: https://www.nngroup.com/articles/how-people-read-online/ (2020)
- **Anthropic, skill `frontend-design`** [P] (fuente en 1.4):
  - «Nombra las cosas por lo que el usuario entiende en lenguaje simple, no por cómo está construido el sistema. Un usuario gestiona notificaciones, no la configuración de un webhook».
  - «Cada elemento escrito hace exactamente un trabajo».
  - «Las palabras están en un diseño por una razón: hacerlo más fácil de entender y usar. Son contenido, no decoración».
- **Shopify (Polaris / guías de apps):** «Evita duplicar contenido, como agregar un título de página bajo la barra de título» y «evita bloques de texto grandes» [P]: https://shopify.dev/docs/apps/design/content

**Por qué funciona.** El texto que narra el sistema es carga cognitiva extrínseca: nadie lo lee y compite con lo importante.

**Regla operable para el agente:**
- Prohibidos los párrafos explicativos en pantallas de operación.
- Todo texto debe ser rótulo, valor, acción, estado o error.
- La ayuda se agrega sólo con evidencia de una persona que se equivocó.

**Costo.** Muy bajo.

### 2.2 Brevedad, verbo primero y lo importante adelante [TXT]

- **Microsoft Writing Style Guide, «Top 10 tips»** [P]: https://learn.microsoft.com/en-us/style-guide/top-10-tips-style-voice (actualizada 2026)
  - «Bigger ideas, fewer words… Shorter is always better».
  - «Get to the point fast. Lead with what's most important».
  - «Be brief… Prune every excess word».
  - «Start each statement with a verb. Edit out *you can*».
  - Ejemplo de la guía: «Invalid ID» se reemplaza por un mensaje que dice qué se espera.
- **Shopify:** los llamados a la acción empiezan con un verbo fuerte; voz activa; títulos, viñetas y frases cortas [P] (fuente en 2.1).
- **Anthropic skill:** el CTA dice exactamente qué pasa («Guardar cambios», no «Enviar») [P] (fuente en 1.4).
- **NN/g, *information scent*:** los rótulos vagos («Más», «Ver más») dan poca señal de lo que hay detrás; hay que nombrar el destino [P]: https://www.nngroup.com/articles/information-scent/

**Costo.** Muy bajo; se vuelve parte de la rúbrica (1.6).

### 2.3 Vocabulario controlado y glosario de términos de usuario [INC][TXT]

- **Shopify:** «Usa un solo sustantivo, verbo o frase para describir una cosa, acción o concepto específico» [P] (fuente en 2.1).
- **PatternFly (Red Hat)**, terminología de acciones [P]: https://www.patternfly.org/ux-writing/terminology
  - *Add*: meter algo existente en un contenedor.
  - *Create*: algo nuevo; ni *New* ni *Add*.
  - *Remove*: sacar de un contenedor sin borrar.
  - *Delete*: borrar por completo; acción destructiva.
  - *Change* no se recomienda: usar *Edit*.
- **Adobe Spectrum, «In-product word list»:** lista de términos preferidos y a evitar, porque «el lenguaje consistente construye la confianza del usuario». Ejemplos: «turn on/turn off» en vez de «enable/disable» por demasiado técnico; nada de «click/tap» [P]: https://spectrum.adobe.com/page/in-product-word-list/
- **IBM Carbon:** «La gestión de terminología promueve el uso consistente de términos estandarizados» [P]: https://carbondesignsystem.com/guidelines/content/overview
- **Anthropic skill:** «Una acción conserva el mismo nombre en todo el flujo: el botón que dice “Publicar” produce un aviso que dice “Publicado”» [P] (fuente en 1.4).
- **GOV.UK, principio 9, «Be consistent, not uniform»:** «Debemos usar el mismo lenguaje y los mismos patrones de diseño donde sea posible» [P]: https://www.gov.uk/guidance/government-design-principles

**Práctica.** Un archivo de glosario corto, en español, con:
- el término de usuario;
- los sinónimos prohibidos;
- los términos internos o técnicos que **nunca** salen a pantalla (nombres de tablas, de procesos, de sistemas);
- los verbos de acción canónicos.

Ese archivo alimenta al agente (skill) y al linter (2.5).

**Costo.** Bajo: 1–2 días el primer corte, y después se amplía.

### 2.4 Mensajes de error y estados vacíos [TXT]

- **GOV.UK Design System** [P]: https://design-system.service.gov.uk/components/error-message/
  - Decir qué salió mal y cómo arreglarlo, en lenguaje llano, sin jerga técnico-interna.
  - Sin «por favor», sin «oops», sin «válido/inválido».
  - **Mensajes plantilla por tipo de error** (vacío, demasiado largo, formato), en vez del genérico «Este campo es obligatorio».
  - El mismo mensaje junto al campo y en el resumen.
  - «Léelo en voz alta».
- **NN/g:** errores junto a su origen, sin culpar al usuario, conservando lo que escribió, con una corrección accionable [P]: https://www.nngroup.com/articles/error-message-guidelines/ (may 2023). Rúbrica en 1.6.
- **Anthropic skill:** «Los errores no se disculpan y nunca son vagos sobre qué pasó. Una pantalla vacía es una invitación a actuar» [P] (fuente en 1.4).
- **Carbon:** el patrón de estado vacío reemplaza el elemento que mostraría el contenido [P]: https://carbondesignsystem.com/patterns/empty-states-pattern/

**Costo.** Bajo: un catálogo de 10–20 mensajes plantilla para los casos repetidos (sin conexión, sin permiso, sin datos, dato no medido, validación).

### 2.5 Lint de contenido en CI (Vale) [TXT][INC]

- **Vale** es un linter de prosa de código abierto (Go, MIT) [S]: https://vale.sh
  - Revisa Markdown, HTML y comentarios contra reglas en YAML: existencia, sustitución, capitalización, consistencia.
  - Maneja vocabularios `accept.txt` / `reject.txt`; lo de `reject.txt` se marca como error.
  - Sólo las alertas de nivel *error* hacen fallar el CI.
- **GitLab** usa *error* para marca y para lo que rompe la documentación, y *warning* para el estilo general [P]: https://docs.gitlab.com/development/documentation/testing/vale
- **Datadog** documenta su uso [P]: https://www.datadoghq.com/blog/engineering/how-we-use-vale-to-improve-our-documentation-editing-process
- **Práctica recomendada por las guías:** nivel *error* sólo para reglas con cero falsos positivos (términos vetados, nombres internos, capitalización de marca). El estilo, como *suggestion*.

**Aplicado a UI en Angular** (síntesis; **sin fuente primaria** para esta integración):
- Correr Vale sobre las plantillas `.html` o sobre los textos extraídos.
- Empezar con una sola regla de *error*: «términos internos prohibidos en pantalla», alimentada por el glosario (2.3).
- Vale no trae un paquete de estilo en español confiable: las reglas se escriben a mano (**sin fuente primaria**).

**Costo.** Bajo–medio: 2–4 días para la primera regla con prueba negativa.

### 2.6 Menos información en pantalla [MÁS]

- **NN/g:**
  - Cada elemento extra compite con los relevantes y reduce su visibilidad (heurística 8) [P]: https://www.nngroup.com/articles/aesthetic-minimalist-design/
  - Quitar la carga cognitiva extrínseca [P]: https://www.nngroup.com/articles/minimize-cognitive-load/
- **NN/g, aplicaciones complejas** [P]: https://www.nngroup.com/articles/complex-application-design/ (2020)
  - «Reducir el desorden sin reducir capacidad»: *staged disclosure*, mostrar lo avanzado sólo cuando aplica.
  - «Hacer visualmente prominente lo importante», quitando gráficos y ruido no esenciales.
- **GOV.UK, «question protocol»:** sólo preguntar algo si sabes por qué necesitas la respuesta y qué harás con ella [P]: https://www.gov.uk/service-manual/design/form-structure

---

## 3. Patrones y arquetipos de página: fijar la estructura

**Idea central.** Los sistemas empresariales no dejan que cada pantalla invente su estructura. Definen **un número pequeño de tipos de página** y una guía de «cuál usar para qué tarea».

- **SAP Fiori, *floorplans*** [P, por fragmentos; la página directa respondió 403]: https://www.sap.com/design-system/fiori-design-web/v1-154/page-types/floorplans/when-to-use-which-floorplan
  - *List report*: encontrar objetos en un conjunto grande y actuar sobre ellos, con vistas predefinidas.
  - ***Worklist***: **procesar uno por uno un conjunto comparativamente pequeño de ítems**. Es la bandeja de trabajo, distinta del *list report*, que se enfoca en filtrar.
  - *Object page*: ver, crear o editar un objeto.
  - *Overview page* y *analytical list page*: KPI + tabla.
  - *Wizard*: tareas largas o poco conocidas, por secciones, con resumen de solo lectura antes de enviar.
  - *Initial page*: ir directo a un objeto.
- **SAP Fiori elements**, las plantillas ejecutables de esos floorplans [P]: https://www.sap.com/design-system/fiori-design-web/v1-136/discover/frameworks/sap-fiori-elements
  - «aseguran la consistencia de diseño… reduciendo el desarrollo de front-end»;
  - existen porque las apps pasaron «de decenas a cientos a miles»;
  - advertencia: «demasiadas extensiones pueden… anular los beneficios» [S]: https://pages.community.sap.com/topics/fiori-elements/faq
- **Cloudscape (AWS)** define los patrones como «combinaciones reutilizables de componentes que resuelven problemas comunes», y fija las variantes de cada uno [P]: https://cloudscape.design/patterns/
  - ver recursos: tabla, tarjetas, vista dividida;
  - detalle: página, con pestañas, o como hub;
  - crear: en una página o en varias;
  - editar: en página o en línea;
  - borrar: en un clic, con confirmación simple o con confirmación adicional;
  - tableros.
- **IBM Carbon, «Create flows»:** modal, panel lateral, *tearsheet* angosto o ancho, o página completa, según la complejidad y si el usuario necesita seguir viendo la página [P]: https://carbondesignsystem.com/community/patterns/create-flows (sección ya no mantenida; verificar en la plataforma nueva).
- **PatternFly:**
  - *primary-detail*: lista a la izquierda y detalle a la derecha; en móvil, sólo la lista [P]: https://www.patternfly.org/patterns/primary-detail/design-guidelines
  - Para contenido denso y repetitivo, tabla o *data list*, no tarjetas [P]: https://www.patternfly.org/components/card/design-guidelines
- **Salesforce, caso «cookie-cutter»** [P, con conflicto de interés]: https://www.salesforce.com/blog/a-cookie-cutter-design-may-be-what-your-users-need/ (2023)
  - Una organización pública tuvo 20 años de layouts distintos por equipo; los usuarios huían a hojas de cálculo personales.
  - Con una plantilla universal de página de registro volvieron a capturar en el sistema.
  - «El buen diseño se construye sobre la memoria muscular».
- **GOV.UK, captura:** «empieza con una cosa por página»: una pieza de información, una decisión o una pregunta. Ayuda a entender qué se pide, a usar móvil y a recuperarse de errores. Se fusionan páginas sólo si la investigación lo justifica [P]: https://www.gov.uk/service-manual/design/form-structure · https://design-system.service.gov.uk/patterns/question-pages

**Por qué reduce la variación.** El agente (o la persona) ya no decide la estructura, sólo **cuál arquetipo** aplica y qué datos van en cada ranura. La variación queda acotada al contenido.

**Propuesta para este equipo** (síntesis propia, sin fuente que la prescriba): 6 arquetipos, cada uno con componente o plantilla Angular, skill de ≤1 pantalla, página de referencia y captura de regresión.
1. **Bandeja de trabajo** (worklist): lo que pide decisión hoy, uno por uno.
2. **Lista-reporte**: buscar, filtrar, exportar.
3. **Ficha de objeto**: encabezado con estado y acción primaria, y secciones.
4. **Captura paso a paso**: una cosa por pantalla en teléfono.
5. **Tablero**: pocos indicadores con su desglose.
6. **Escaneo o captura rápida en piso**.

La regla para el agente: **declarar el arquetipo antes de generar**. Si ninguno aplica, se trata como *snowflake* (ver 4.3).

**Costo para 4.** Medio y de una sola vez: 2–4 semanas repartidas, extrayendo de pantallas buenas existentes. Después baja el costo de cada pantalla nueva.

---

## 4. Gobernanza: medir la adopción y evitar la deriva

### 4.1 Medir el uso del sistema contra lo ad-hoc [INC]

- **Brevo (Sendinblue)** [P]: https://engineering.brevo.com/how-to-track-design-system-adoption/
  - Corre `react-scanner` mensual sobre todos los repos con GitHub Actions y publica en Metabase.
  - Mide: proyectos que usan el sistema, instancias, componentes distintos por proyecto, versiones desactualizadas y **la proporción de componentes del sistema contra componentes legacy**.
- **Productboard** eligió `react-scanner` en vez de escribir su propio parser [S]: https://productboard.com/blog/how-we-measure-adoption-of-a-design-system-at-productboard
- **Omlet** hace lo mismo como producto (uso del sistema contra alternativas propias), sólo para React [S].
- **Figma, «Design systems 104»** [P]: https://www.figma.com/blog/design-systems-104-making-metrics-matter/ (feb 2025)
  - athenahealth revisa cada mes las desvinculaciones (*detaches*) de componentes: «Si alguien desvincula un componente, quiero saber por qué». Así encontró un bug.
  - Microsoft usa la analítica para ver qué se desvincula o no se usa, porque los equipos no siempre reportan.
  - Una tasa alta no siempre es mala.
- **Zeroheight** advierte que el conteo bruto de usos puede engañar [S]: https://zeroheight.com/help/guides/how-to-measure-the-dev-side-of-a-design-system/

**Para Angular** (sin herramienta establecida; **sin fuente primaria**): un script mensual que cuente
- componentes del sistema contra elementos crudos equivalentes en plantillas;
- valores de color y espaciado escritos a mano (la métrica de Hardik, 1.5);
- pantallas que no declaran arquetipo.

Se publica como tendencia, no como meta.

**Costo.** Bajo: 1–2 días el script, minutos al mes.

### 4.2 Evitar que la guía y el código diverjan [INC]

- **Atlassian:** «La documentación que se desvía del código es peor que no tener documentación». Por eso genera la documentación para agentes desde esquemas junto al código, y al cambiar un componente corre evals y chequeos [P] (fuente en 1.1).
- **Hardik Pandya:** una rutina de sincronización marca los archivos de especificación que quedaron rancios tras una actualización del sistema [P] (fuente en 1.1).

### 4.3 Un patrón por tarea, y un proceso explícito para las excepciones [INC][GEN]

- **GOV.UK, «consistente, no uniforme»:** mismo lenguaje y mismos patrones donde sea posible, sin camisa de fuerza; cuando se encuentra algo mejor, se comparte y se cambia el patrón [P] (fuente en 2.3).
- **Brad Frost, proceso de gobernanza** [P]: https://bradfrost.com/blog/post/a-design-system-governance-process/
  - Ante trabajo nuevo, se decide si es un *snowflake* (algo único de un producto) o parte del sistema.
  - Cada *snowflake* termina en uno de tres desenlaces, tomados del enfoque de Mike Rivera: se incorpora al sistema, se declara antipatrón y no se permite, o sigue como excepción.
- **SAP**, el límite de las extensiones (3).

**Práctica.** Cuando el agente no encuentra arquetipo o componente, **no inventa en silencio**: deja una nota «snowflake: por qué», y una persona decide entre los tres desenlaces.

### 4.4 Contribución y deprecación [INC]

- **GOV.UK:** dos estados. «Trial» (prueba) pasa a estable a los 6 meses sin retroalimentación negativa; los componentes que no se adaptan se deprecan [P]: https://design-system.service.gov.uk/community/component-lifecycle-statuses/
- **VA.gov** tiene una escala de madurez y mantiene lo deprecado ≈3 meses señalando la alternativa [S]: https://design.va.gov/about/maturity-scale
- **Adobe Spectrum:** los tokens pasan por introducido → activo → deprecado → retiro planeado → retirado, y lo deprecado apunta a su reemplazo [S]: https://opensource.adobe.com/spectrum-design-data/spec/evolution/
- **Secuencia práctica:** marcar → advertir (lint en *warning*) → bloquear usos nuevos (lint en *error*) → migrar → borrar [S, guías de practicantes].

**Costo.** Bajo si se apoya en el mismo lint de 1.5.

---

## 5. Interfaces operativas en teléfono para trabajadores de piso

### 5.1 Objetivos táctiles grandes y separados [MÁS indirecto: obliga a priorizar]

- **NN/g:** mínimo **1 cm × 1 cm** físico, basado en Parhi, Karlson y Bederson (9.6 mm con una mano), con espacio entre objetivos. **Más grande si el usuario está en movimiento** [P]: https://www.nngroup.com/articles/touch-target-size/
- **Material / Android:** 48 × 48 dp (≈9 mm) con ≥8 dp de separación [P]: https://support.google.com/accessibility/android/answer/7101858
- **Material, densidad** [P]: https://material.io/design/layout/applying-density.html (Material 2, en beta)
  - La densidad compacta sirve para tablas y formularios largos en apps ricas en datos.
  - Los componentes de mayor densidad no cumplen accesibilidad: el usuario tiene que **optar** por ellos.
- **WCAG 2.2:**
  - 2.5.8 (AA) pide ≥24 × 24 px CSS, con excepciones por espaciado;
  - 2.5.5 (AAA) pide 44 × 44.
  - El 24 es un compromiso para todo tipo de puntero, no un ideal táctil [P]: https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- **Zebra (guías de UI, v26, 2018):** botones pensados para usarse con guantes [S, PDF no leído completo]: https://design.zebra.com/res/Zebra_UI_Guidelines.pdf
- **Hoober (2013):** el 49 % de quienes usan una sola mano sostienen el teléfono en posiciones variadas. No hay que asumir un solo agarre [P]: https://uxmatters.com/mt/archives/2013/02/how-do-users-really-hold-mobile-devices.php

**Implicación para piso.** La densidad «compact++» de escritorio no se traslada al teléfono. El arquetipo de piso necesita su propia escala: ≥48 px, acción primaria al alcance del pulgar.

### 5.2 Reconocer en vez de recordar [TXT][MÁS]

- **NN/g, heurística 6:** minimizar la carga de memoria haciendo visibles los elementos, acciones y opciones. Reconocer es más fácil que recordar porque ofrece más pistas [P]: https://www.nngroup.com/articles/recognition-and-recall/
- **Aplicación** (síntesis): escanear o elegir de una lista en vez de teclear códigos; mostrar lo último usado; mostrar el contexto (dónde estoy, qué cuento) siempre visible.

### 5.3 Prioridad de contenido en pantalla chica [MÁS]

- **NN/g, «Defer secondary content»:** la primera pantalla muestra sólo lo necesario para el punto principal; lo secundario va después [P]: https://www.nngroup.com/articles/defer-secondary-content-for-mobile/
- **NN/g, informe sobre intranets móviles y apps empresariales** [P]: https://media.nngroup.com/media/reports/free/Mobile_Intranets_and_Enterprise_Apps.pdf
  - el espacio limitado obliga a priorizar;
  - la divulgación progresiva es un intercambio: oculta lo no pertinente, pero entierra lo útil detrás de un toque.
- **NN/g, tablas en móvil** [P]: https://www.nngroup.com/articles/mobile-tables/ (2017)
  - con contenido verboso caben ≈2 columnas legibles;
  - fijar encabezado y primera columna;
  - dejar al usuario elegir columnas;
  - rotar el teléfono es último recurso.
- **GOV.UK, una cosa por página** para captura (3).

### 5.4 Reducir la captura y las acciones fuera de lugar [MÁS]

- **Microsoft, arquitectura de referencia para apps de primera línea:**
  - autollenado de campos y UI condicional para reducir captura y errores;
  - acciones restringidas por rol (aprobar o rechazar) que aparecen sólo cuando corresponden, para reducir rutas de error y «fatiga de decisión»;
  - operación sin conexión.
  - Fuente [P]: https://learn.microsoft.com/en-us/power-platform/architecture/reference-architectures/modernize-frontline-applications
- **Walmart, Me@Walmart:** consolidó varias apps dispersas en una sola app de asociado (horarios, comunicación, métricas, reabasto) [P, comunicado corporativo]: https://corporate.walmart.com/news/2021/06/03/walmart-unveils-all-in-one-associate-app-me-walmart-and-gives-740-000-associates-a-new-samsung-smartphone. **No hay fuente primaria pública de su proceso de investigación UX.**
- **«Legible en 5 segundos», «≤2 toques por tarea primaria»:** aparecen en guías de terceros para apps de primera línea. **Sin fuente primaria.**

### 5.5 Investigar en el piso, no en la oficina [TXT][MÁS]

- **NN/g, estudios de campo e indagación contextual:** observar en el entorno real revela lo que no sabrías preguntar. Hay que evitar que el participante «resuma su trabajo en vez de hacerlo» [P]: https://www.nngroup.com/articles/field-studies/

---

## 6. Proceso: definir la tarea antes de diseñar, y probar barato

### 6.1 La tarea y la decisión primero [GEN][MÁS]

- **Jobs-to-be-done:** entender por qué el cliente «contrata» algo en una circunstancia dada (Christensen, Hall, Dillon y Duncan, *HBR*, sep 2016) [P]: https://hbr.org/2016/09/know-your-customers-jobs-to-be-done
- **Top Tasks (Gerry McGovern):** identificar el puñado de tareas que más importan (casi siempre menos de 10) y «des-enfocar» lo que no [P]: https://alistapart.com/article/what-really-matters-focusing-on-top-tasks/
- **OOUX / ORCA (Sophia Prater)** [S]: https://blog.logrocket.com/ux-design/object-oriented-ux-ooux/
  - modelar los **objetos** del dominio, sus relaciones, su contenido y sus acciones **antes** de los flujos;
  - el orden es mapa de objetos, relaciones, inventario de contenido e inventario de acciones;
  - útil para que el mismo objeto (pedido, corte, producto) se vea igual en todos los módulos.
- **GOV.UK, «Start with user needs»:** «lo que piden no siempre es lo que necesitan» [P]: https://www.gov.uk/guidance/government-design-principles

### 6.2 Content-first: escribir el contenido y su prioridad antes de la pantalla [TXT][MÁS][GEN]

- **Defra (gobierno del Reino Unido), 17 mar 2026**, proceso en 8 pasos [P]: https://defradigital.blog.gov.uk/2026/03/17/doing-content-first-design-at-defra-part-one
  1. Fijar la meta.
  2. Priorizar el contenido con una *priority guide*.
  3. Hacer una crítica para acordar el orden.
  4. Escribir el contenido sin pensar en componentes: qué necesita saber y qué necesita hacer el usuario.
  5. Criticar sólo las palabras.
  6. Investigar con usuarios usando el documento de texto.
  7. Construir la interfaz alrededor del contenido aprobado.
  8. Probar el flujo.
  - Sin métricas reportadas: los beneficios son cualitativos.
- ***Priority guides*:** lista del contenido real, de más a menos importante, anotada con su funcionalidad, sin layout, **antes** de diseñar pantallas [P]: https://alistapart.com/article/priority-guides-a-content-first-alternative-to-wireframes/
- **NN/g:** probar el layout con contenido real y revisar [P]: https://www.nngroup.com/articles/layout-vs-content/
- **NN/g, IA:** los datos de muestra realistas mejoran cómo la IA agrupa la información [P] (fuente en 1.4).

**Para un equipo que genera con IA, el *priority guide* es el mejor «prompt»:**
- qué ve el usuario y en qué orden;
- qué no ve;
- qué decide;
- qué hace después.

Escrito y revisado **antes** de que el agente toque código.

**Costo.** Bajo: 15–30 min por pantalla.

### 6.3 Revisión por pantalla [INC][TXT][MÁS]

- **Evaluación heurística con varios evaluadores independientes** [P]: https://www.nngroup.com/articles/how-to-conduct-a-heuristic-evaluation/
- **Rúbrica explícita**, como la de errores de NN/g (1.6).
- **Crítica de contenido separada de la crítica visual** (Defra, 6.2).

### 6.4 Pruebas cortas con usuarios reales [GEN][TXT][MÁS]

- **Prueba de primer clic (Bailey y Wolfson):** si el primer clic es correcto, la probabilidad de completar la tarea es 0.87; si es incorrecto, 0.46 [P]: https://link.springer.com/content/pdf/10.1007/978-3-642-02806-9_1.pdf. MeasuringU encontró 80 % contra 14 % en pruebas de árbol [S]. Es asociación, no causa.
- **5 usuarios por ronda, muchas rondas pequeñas** (estudios cualitativos) [P]: https://www.nngroup.com/articles/why-you-only-need-to-test-with-5-users/ (2000). NN/g aclara que para métricas cuantitativas hacen falta ≥20.
- **Prueba de 5 segundos:** mide qué se entiende y recuerda de un vistazo; **no** mide usabilidad ni la tarea completa [S]: https://smashingmagazine.com/2023/12/five-second-testing-case-study. Útil para preguntar «¿qué tienes que hacer en esta pantalla?».
- **En piso:** probar en el teléfono real, con la mano ocupada y con interrupciones (5.5).

**Costo para 4.** Una ronda de 5 personas en piso ≈ medio día. Si se hace cada 2–4 semanas sobre las pantallas nuevas, es el control más barato contra [TXT] y [MÁS].

---

## 7. Lo que no se pudo citar con fuente primaria

- La herramienta para medir uso de componentes en **plantillas Angular** (equivalente a react-scanner): ver 4.1.
- La integración de **Vale con plantillas Angular** y un paquete de estilo **en español**: ver 2.5.
- Las cifras de «≤2 toques» y «legible en 5 s» para apps de primera línea: ver 5.4.
- El proceso de investigación UX de Walmart para Me@Walmart: ver 5.4.
- La página «When to use which floorplan» de SAP se citó por fragmentos del buscador, porque el sitio respondió 403 a la lectura directa.
- El artículo original de OOUX (A List Apart) y el de *job stories* (Alan Klement) no se pudieron leer; se citó una fuente secundaria (OOUX) o se omitió (*job stories*).
- Las cifras de costo para un equipo de 4 son estimación propia.
