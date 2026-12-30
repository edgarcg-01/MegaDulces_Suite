#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * LA LISTA DE COMPUERTAS. Una sola, para los dos runners que las corren.
 *
 * ── Por qué existe este archivo ─────────────────────────────────────────────────────────────
 *
 * Había DOS listas, en dos archivos, con forma distinta:
 *
 *   · `scripts/gate-push.js`  → `GATES`      {nombre, script, ms}   — 8 entradas, corre al push
 *   · `scripts/check-all.js`  → `COMPUERTAS` {nombre, cmd, que}     — 23, corre a mano
 *
 * Las dos funcionaban perfecto por separado, y por eso la divergencia no se vio: medido el
 * **2026-10-01**, `check-dense-tables` y `check-css-tokens` estaban SÓLO en el push. O sea que
 * `npm run check` —cuyo encabezado dice literalmente *"corre todas las que existen"*— no las
 * ejecutaba. Una de las dos era la compuerta de tablas densas escrita la semana anterior.
 *
 * **Con una sola lista eso no se puede escribir:** para que una compuerta entre al push tiene
 * que estar declarada acá, y al estarlo ya entra en `npm run check`.
 *
 * ── Qué NO se unificó, y por qué ────────────────────────────────────────────────────────────
 *
 * Los dos **runners** siguen separados: hacen trabajos distintos. El del push intersecta los
 * hallazgos con TUS archivos y tiene que terminar en ~2.5 s; el de `check-all` corre todo e
 * imprime cada resultado aunque otro falle. Lo que se unifica es la LISTA, no quien la ejecuta.
 *
 * Y las de Nx (`lint`/`typecheck`/`test`/`build`) **no viven acá**: su comando depende de un
 * `base` que `check-all` calcula en tiempo de corrida desde git. Se quedan allá, declaradas
 * junto al `nx()` que las arma.
 *
 * ── La forma de una entrada ─────────────────────────────────────────────────────────────────
 *
 *   nombre  el que se imprime. Corto: `check-all` lo alinea en columna (`padEnd(11)`).
 *   script  archivo dentro de `scripts/`. El runner del push necesita la RUTA, no un comando.
 *   cmd     comando libre, para lo que no es un script de `scripts/` o lleva argumentos.
 *           Se usa `cmd` **o** `script`, nunca los dos.
 *   que     qué cubre, en una línea. Es lo que `check-all` imprime al lado del resultado.
 *   push    true = entra a la compuerta de `git push`. ⛔ Criterio de admisión, heredado de
 *           `gate-push.js`: escaneo estático, sin red, sin DB, y medido por debajo de ~3 s.
 *           Una entrada con `push: true` **tiene que traer `script`** (el runner arma la ruta).
 *   ms      lo que tardó la última vez que se midió, en la máquina de trabajo.
 *           ⚠️ Es DOCUMENTACIÓN: ningún código lo lee. El criterio que pretende sostener
 *           ("si pasa de 5 s, sacalo de acá") no lo verifica nadie — se comprueba a mano.
 *
 *           ⛔⛔ `[PVI.18]` **NO SIRVEN PARA DECIDIR SI UNA COMPUERTA NUEVA ENTRA.** Medido el
 *           2026-10-09, las 14 con `push`, cada una SOLA en serie y después las 14 en
 *           `Promise.all` como las corre `gate-push.js:322`:
 *
 *               compuerta      declara    sola   junta   junta/sola
 *               tablas densas     1146     225    1100      x4.89
 *               mig-colisiones    1362     296    1094      x3.70
 *               búsqueda           198     289     708      x2.45
 *               tokens CSS        1318     281     624      x2.22
 *               primeng           2084     892    1500      x1.68
 *               set-bind          2273    1513    2225      x1.47
 *               templates         2521    3851    5266      x1.37
 *               estilos           3106    5768    6689      x1.16
 *
 *           Tres cosas que esa tabla deja dicho, y las tres contradicen algo que se afirmó
 *           antes en este archivo:
 *
 *            1. **Los `ms` declarados están viejos en LAS DOS DIRECCIONES.** `estilos` dice
 *               3,106 y sola tarda **5,768**; `tablas densas` dice 1,146 y tarda **225**. No son
 *               "pisos" ni "mediciones en aislamiento que subestiman ~2×" (lo afirmé yo y es
 *               falso): son números de fechas distintas que nadie volvió a tomar.
 *            2. **La inflación es al revés de lo que parece.** No se inflan las pesadas: se
 *               inflan las LIVIANAS. `estilos`, la que más recorre el repo, es la que MENOS se
 *               infla (×1.16); `tablas densas`, la más liviana, la que más (×4.89). El castigo
 *               de la concurrencia es **aditivo y parecido para todas** (+178 a +1,415 ms,
 *               mediana ~+500), así que el COCIENTE es grande justo donde el denominador es
 *               chico. Una regla que diga "la liviana se parece a la realidad" tiene el signo
 *               invertido.
 *            3. ⚠️ Un ×0.91 sale de comparar el `ms` DECLARADO contra la corrida concurrente.
 *               Eso no mide contención: mide cuánto envejeció el número.
 *
 *           ⇒ Para decidir si una compuerta entra, la única cifra que significa algo es **la
 *           PARED de la rueda completa, medida hoy, con y sin ella**. Hoy: ~6.9 s las 14.
 *   final   true = va DESPUÉS de las de Nx en `check-all`. Hoy sólo `boot`, que necesita el
 *           compilado que produce `build`.
 */

const COMPUERTAS = [
  // Las tres propias primero: son segundos y atrapan lo que ninguna herramienta estándar ve.
  { nombre: 'templates', script: 'check-template-literals.js', que: 'literales de template enteros, CSS que parsea', push: true, ms: 2521 },
  // [AUD-DAT.23] La hermana de `templates`, para lo que esa NO puede ver: `check-template-literals`
  // recorre solo `*.component.ts`. El 2026-10-02 un acento grave dentro de un comentario SQL de un
  // knex.raw en un SERVICIO de NestJS se commiteo, llego a origin/main, tiro el build del PR y
  // -como ci-green se sella con build- freno el despliegue. La compuerta de componentes escaneo
  // 368 archivos y dio verde: el roto no era un componente. Septima vez en el proyecto, primera
  // que para la tuberia. Una compuerta que pasa sobre un archivo que no inspecciona se lee igual
  // que una que lo aprobo.
  { nombre: 'sql-backticks', script: 'check-sql-backticks.js', que: 'ningun comentario SQL lleva acentos graves (rompen el template literal)', push: true, ms: 900 },
  // `[DEPLOY.2]` El tag de una imagen base es `base-<12 hex>` del sha256 de SUS ENTRADAS del repo.
  // Si se toca `ops/prod/Dockerfile.pg` y nadie bumpea el tag del manifiesto, el aplicador pide una
  // imagen que YA EXISTE: no hay error de build, el despliegue termina bien, `/api/health` contesta
  // el commit nuevo -- y el contenedor sigue corriendo lo viejo. La falla es SILENCIOSA.
  // ⛔ Esta compuerta existia desde antes y NO ESTABA EN NINGUNA LISTA: ni aca, ni en `.github/`.
  // Medido el 2026-11-30: `Dockerfile.pg` se quedo 30 dias atras del mismo arreglo que ya se le
  // habia hecho a su gemela `Dockerfile.backup` (61767704d, 2026-10-31), tiro el despliegue con
  // `exit code 100`, y al arreglarlo el commit salio SIN el bump del tag. Las dos desincronizaciones
  // del mismo par las encontro una persona mirando, no un automatismo. Por eso entra al push.
  // ⭐ Y frena a QUIEN LO CAUSA, no al de al lado: el texto del hallazgo nombra `ops/prod/Dockerfile.pg`
  // --la entrada que cambio--, no solo el yaml, asi que `clasificar()` lo cruza con los archivos de
  // ESE push. Verificado con prueba negativa, abajo.
  { nombre: 'base-tags', script: 'check-base-image-tags.js', que: 'el tag base-<hash> del manifiesto coincide con el hash de sus entradas (si no, prod sirve la imagen VIEJA sin error)', push: true, ms: 450 },
  // `[CSU.11]` Kepler cancela en la CABECERA (kdm1.c43='C') y deja la aplicacion viva en kdm5 con su monto:
  // 854 de 70,478 en prod (2026-10-21), $171,986.56 de cobrado falso en Cortes de octubre y 13 facturas
  // "pagadas" que no lo estaban. Se habia corregido 3 veces, consumidor por consumidor. La regla vive en
  // `analytics.kepler_kdm5_vigente`; esta compuerta impide leer kdm5 crudo. Estatica, sin DB, ~0.3 s.
  // El catalogo (lo que una vista recreada desde pg_get_viewdef no deja en el repo) lo mira `check:kdm5-vigente:db`.
  { nombre: 'kdm5-vigente', script: 'check-kdm5-vigente.js', que: 'nadie suma kepler_ods.kdm5 crudo: las aplicaciones se leen vigentes (sin cancelados)', push: true, ms: 300 },
  // `[PGP.267]` Los escritores de Kepler llevaban `kdc126` y `kdcn26` fijos: el 1 de enero de 2027 habrían sumado en 2026, sin
  // error. Estática, ~0.5 s, sin lista de excepciones.
  { nombre: 'tabla-del-anio', script: 'check-tabla-del-anio.js', que: 'ningún escritor de Kepler lleva escrito el año de una tabla (kdc126, kdcn26): sale de su póliza', push: true, ms: 500 },
  // `[PURGA.6]` El repo es PÚBLICO y su historial guardaba volcados de prod, un estado de cuenta y un .env real
  // (2026-10-27). Frena capturas/descargas en la raíz, volcados, cachés y .env reales. Estática, ~0.1 s.
  { nombre: 'basura', script: 'check-basura.js', que: 'ningún archivo basura versionado (volcados, .env real, cachés, capturas en la raíz)', push: true, ms: 100 },
  // `[CSU.12]` El índice navegable de los 7 documentos grandes. `package.json` lo anunciaba y el script NO existía:
  // sin generador, git fusiona el bloque línea por línea y deja dos versiones intercaladas (log 0/452, tracker 0/141
  // filas válidas en main el 2026-10-21, dos veces el mismo día). ~0.3 s, estático.
  // ⛔ SIN `push`: gate-push cruza las rutas de la salida con tus archivos y su regex no reconoce `docs/`, así que
  //    en el push quedaría muda — y un rojo que no se ve es peor que ninguno. Decisión de admisión: del lead.
  { nombre: 'docs-indices', cmd: 'node scripts/docs-indices.js --check', que: 'el índice navegable de los documentos grandes está al día (si no: npm run docs:indices)' },
  // `[PROC.4]` Un item del tracker con DOS renglones: el tablero afirma dos estados a la vez. No es que
  // alguien elija mal un número — lo deja `merge=union`, que ante dos ediciones del MISMO renglón conserva
  // la vieja y la nueva. Medido el 2026-12-18: 48 ids repetidos sobre 2,727, ninguno idéntico a su gemelo
  // ([PQ.3.5] decía a la vez «sin validación visual» y «/api/health lo sirve»). Estática, ~50 ms.
  // ⛔ SIN `push`: como `docs-indices`, mide un archivo de `docs/` y gate-push no cruza esas rutas, así que
  //    en el push quedaría muda. Corre en el CI, con su prueba negativa delante.
  { nombre: 'tracker-duplicados', cmd: 'node scripts/check-tracker-duplicados.js', que: 'ningún item del tracker aparece en dos renglones (si no: conservá el vigente y borrá el superado)' },
  // [IC.24] La OTRA hermana de `templates`, para lo que esa tampoco puede ver: los TIPOS dentro
  // de la plantilla. `check-template-literals` mira que el literal este entero y que el CSS
  // parsee; `tsc -p tsconfig.app.json` NO compila plantillas (para TypeScript son strings); y el
  // unico con `strictTemplates` es `nx build`, prohibido en local. El 2026-10-08 entro a main una
  // pantalla cuyo (onRowSelect)="f($event.data)" pasaba `T | T[] | undefined` a un parametro `T`
  // -- PrimeNG lo declara asi porque [(selection)] admite single y multiple -- y LAS TRES
  // compuertas locales dieron verde. Lo encontro el CI, o sea despues del push.
  // ⚠️ Montar el componente en un spec TAMPOCO lo cubre, y se midio: el TestBed compila en JIT y
  //    no aplica `strictTemplates` (con el error puesto, la prueba de "monta" siguio verde).
  // ⛔ SIN `push: true`: son ~57 s solo `view`, muy por encima del criterio de admision (~3 s).
  //    Por default solo frena por lo COMMITEADO que falta pushear -- en un arbol que comparten
  //    10 sesiones, "sin commitear" no es "mio" sino de todos, y frenar a alguien por el borrador
  //    ajeno es el defecto que esta compuerta estaria introduciendo en vez de resolviendo.
  { nombre: 'templates-types', cmd: 'node scripts/check-template-types.js', que: 'los tipos DENTRO de las plantillas de Angular (strictTemplates), que ni check:templates ni tsc ni un spec ven' },
  // [CD.12] Un marcador de conflicto sin resolver. Ya entro al repo una vez y rompio el build
  // (2026-09-26, `fix([RA-PRO.60-62]): resolver marcador de conflicto en compras.service`), y
  // hasta hoy NADA lo miraba: `pre-commit` solo corria gitleaks. Con 11 sesiones sobre el mismo
  // arbol (medido 2026-10-02) el que lo commitea no es el que ve el build roto.
  // ⛔ SIN `push: true` a proposito: el barrido completo son 4,216 archivos y 7.6 s, muy por
  //    encima del criterio de admision (~3 s). Donde si corre es en `.githooks/pre-commit`,
  //    acotado a lo staged: 94 ms, y ataja ANTES de que el commit exista. Aca queda para el
  //    barrido entero de `npm run check`.
  { nombre: 'conflicto', cmd: 'node scripts/check-conflict-markers.js', que: 'ningun marcador de conflicto sin resolver (rompe el build de todas las sesiones)' },
  // `[ETQ.GATE]` Esta compuerta corria SÓLO en el CI, y asi llegaron #350 y #351 con 12 y 4 violaciones
  // (`any`, metodos de controller sin tipo de retorno, `trx: any`): el pre-push dio verde, el CI dio rojo,
  // y se descubrio 5 minutos despues del push, con el PR ya abierto. Entra al push porque cumple lo que
  // importa: es estatica, sin red, sin DB, y SOLO mira las lineas que TU rama escribio (ratchet por linea,
  // no por archivo), asi que la deuda vieja de un service no te frena.
  // ⚠️ Medido el 2026-10-13 con la regla de `[PVI.18]` (pared de la rueda completa, con y sin ella, 3 corridas):
  //      · push SIN controller/service tocado:  3.4 s -> 3.6 s   (+0.2 s; sale en ~0.6 s)
  //      · push CON 5 archivos de frontera:     3.45 s -> 5.3 s  (+1.9 s; la compuerta sola tarda ~5.2 s concurrente)
  //    Pasa el ~3 s del criterio de admision en el peor caso, y se admite igual porque ese peor caso es
  //    justo el push que la necesita. Si la rueda crece mas, esta es la primera candidata a salir.
  // ⛔ En el push solo frena lo que viaja en ESE push (`gate-push.js` intersecta la salida con tus archivos).
  { nombre: 'boundary', script: 'lint-boundary-gate.js', que: 'sin `any` nuevo en el borde HTTP (ADR-052)', push: true, ms: 3075 },
  { nombre: 'provenance', cmd: 'node scripts/check-provenance.js', que: 'un número publicado declara con qué se calculó (ADR-056)' },
  // `[CG.22]` Las dos que siguen atrapan defectos de UI **mudos**: build verde, typecheck verde,
  // cero errores en consola, y la pantalla no funciona. La única forma de verlos era abrirla.
  //   · reactividad: un `computed()` sobre un campo plano queda congelado. Pasó el 14-sep en
  //     `almacen-analisis-bi` —con spec de la lección incluido— y volvió a pasar el 22-sep en
  //     `finanzas-caja-general`, donde dejó el botón **Guardar** inhabilitado de por vida.
  //     Un spec que prueba el principio no revisa el código que se escribe después.
  //   · primeng: API que la v22 retiró y que Angular deja pasar como atributo HTML muerto.
  //     `pTemplate="footer"` en un `p-dialog` abre el diálogo SIN BOTONES (GOTCHAS §59).
  { nombre: 'reactividad', script: 'check-signal-reactivity.js', que: 'ningún computed() depende de un campo plano mutable', push: true, ms: 1801 },
  // `[THR.1]` `@Throttle({ default })` y `@SkipThrottle()` a secas NO limitan ni saltan nada: los tiers se llaman
  // short/medium/long y el guard ignora cualquier otro nombre sin avisar (GOTCHAS §84). Medido 2026-10-16: 4 endpoints
  // con un LLM de pago por uso creían tener tope. Deuda declarada con ratchet en el propio script.
  // `[OPS.ING.2]` md instala SÓLO los guiones que dice `ops/prod/guiones-del-host.txt`: uno que otro llama y nadie
  // lista no llega nunca, callado. Estático, sin red ni `sh` (el instalador de verdad se prueba en `:self`).
  { nombre: 'guiones-host', script: 'check-guiones-host.js', que: 'todo guion que llaman los guiones del host de md está en la lista que md instala, y nadie los sube desde una laptop', push: true, ms: 80 },
  { nombre: 'throttle', script: 'check-throttle-names.js', que: 'todo @Throttle/@SkipThrottle usa un tier que el servidor configura (si no, no limita nada)', push: true, ms: 698 },
  { nombre: 'primeng', script: 'check-primeng-api.js', que: 'sin API de PrimeNG retirada en v22 (falla muda)', push: true, ms: 2084 },
  //   · track: `@for (i of skel; track i)` sobre `Array.from({ length: 8 })` repite la llave
  //     (ocho `undefined`) y Angular escupe NG0955 cada vez que aparece el esqueleto. Salió al
  //     abrir Cortes en un navegador real ([CSU.13]); estaba copiado en 27 @for de 15 archivos más. [CSU.15]
  { nombre: 'track', script: 'check-track-llave.js', que: 'ningún @for usa como llave el elemento de un arreglo de relleno (NG0955)', push: true, ms: 1159 },
  //   · spec-vivo: un archivo de prueba que no CARGA reporta 0 tests, no fallas — el total de
  //     la suite sigue creciendo y nadie mira la línea de archivos. Medido el 2026-10-06:
  //     13 archivos de libs/ así, 166 pruebas sin correr una sola vez, entre ellas el candado
  //     del teclado de todas las tablas.
  //   · import-colgado: un archivo VERSIONADO que importa una ruta relativa SIN VERSIONAR compila en
  //     todas las laptops (tsc resuelve contra el disco) y revienta en el CI, que construye desde el commit.
  //     Medido 2026-11-26: tiro `main` por TERCERA vez al empujar 74 commits, y lo cazaba recien
  //     `Imagenes (GHCR)`, el paso mas lento y mas tarde del carril. Resuelve contra `git ls-files`, NO
  //     contra el disco: mirar el disco es exactamente como se escapa.
  { nombre: 'import-colgado', script: 'check-import-colgado.js', que: 'ningun archivo versionado importa una ruta relativa que no esta versionada', push: true, ms: 420 },
  { nombre: 'spec-vivo', script: 'check-spec-vivo.js', que: 'ningún spec de libs/ importa de "vitest" (cargaría en cero)', push: true, ms: 180 },
  //   · sidebar-tabs: una pantalla que sólo está en una barra de pestañas, para quien no
  //     conoce la pestaña, NO EXISTE — es la lección que `[AU.3]` ya había dejado escrita y
  //     que nadie podía sostener sin compuerta. Medido el 2026-10-09: **81 pantallas** en esa
  //     situación, entre ellas las cinco de Ruta Directa y las cuatro de MKT, que no tenían
  //     entrada por sidebar en ningún proyecto.
  { nombre: 'sidebar-tabs', script: 'check-sidebar-tabs.js', que: 'toda pestaña tiene entrada en el sidebar de su proyecto', push: true, ms: 120 },
  /**
   * ⛔ **Las cuatro de abajo faltaban acá, y el encabezado de este archivo dice "corre todas las
   * que existen".** Hallado el 2026-10-01: `check-dense-tables` y `check-css-tokens` vivían en
   * `gate-push.js` y NO en esta lista, así que `npm run check` —la compuerta que alguien corre a
   * mano antes de entregar— no las ejecutaba. **Dos registros de compuertas que hay que mantener
   * sincronizados a mano ya divergieron**; mientras sean dos listas, agregá en las DOS.
   *   · tablas densas / tokens CSS: estaban sólo en el push.
   *   · teclado / búsqueda: nacen en las dos el mismo día ([KBD.1] / [KBD.2]).
   */
  { nombre: 'tablas densas', script: 'check-dense-tables.js', que: 'ninguna tabla nueva sin salida en un teléfono (DESIGN §553)', push: true, ms: 1146 },
  { nombre: 'tokens CSS', script: 'check-css-tokens.js', que: 'sin var(--token) inexistente: la declaración se cae en silencio', push: true, ms: 1318 },
  // `[PR.V9]` Nace de un reporte con captura: el expediente del motor imprimia emojis en
  // parrafos de la interfaz, con la regla "iconos, nunca emojis" escrita desde hace rato y
  // nada que la vigilara. Un emoji lo pinta la fuente del SISTEMA OPERATIVO: el mismo
  // parrafo sale distinto en Windows, en Android y en el navegador del vendedor.
  { nombre: 'sin emojis', script: 'check-no-emoji-ui.js', que: 'el texto que ve el usuario no lleva emojis (iconos, nunca emojis)', push: true, ms: 420 },
  { nombre: 'teclado', script: 'check-keyboard-nav.js', que: 'lo que se hace con el mouse se puede hacer con el teclado (DESIGN D.7)', push: true, ms: 197 },
  /**
   * `[AUD.3]` — **Las 10 reglas de contrato de producto existían y NO LAS CORRÍA NADIE.**
   *
   * `check-pantalla.js` nació en `[AUD.1]` y quedó fuera de los dos runners: no estaba en este
   * registro, así que ni `npm run check` ni el push lo tocaban. Verificado el 2026-10-19: cero
   * menciones en `ci.yml` y cero en el `pre-push`. Corría sólo si alguien se acordaba — y la
   * skill `diseno` lo pide, pero una skill es una instrucción, no un mecanismo. Es la misma
   * forma de fallar que el encabezado de este archivo ya documenta dos veces (`tablas densas` y
   * `tokens CSS` sólo en el push; `motion` y `estilos` sólo en `ci.yml`), y la misma lección que
   * costó los 9 Python huérfanos: **no faltaba la regla, faltaba el mecanismo.**
   *
   * Lo que midió el no-ejecutarse: **247 de 267 pantallas con falla, 629 fallas** (§2 matriz de
   * estados 206 · §9 frescura 198 · Q.1 answer-first 152).
   *
   * ⛔ Por eso NACE CON DEUDA SELLADA (`check-pantalla.deuda.json`, 2026-10-19) y frena sólo lo
   * NUEVO. Encendida en duro sobre el árbol entero, nacería roja para los cuatro y la apagarían
   * el primer día — que es exactamente cómo se muere una compuerta.
   *
   * ⚠️ Tres cambios hicieron falta para que pudiera ser compuerta, y los tres eran defectos:
   * sin argumento salía con `exit 1` y un texto sin rutas (que `gate-push` lee como deuda ajena
   * y deja pasar), imprimía el nombre del componente en vez de la ruta, y terminaba en
   * `process.exit(0)` SIEMPRE — o sea que no podía ponerse roja ni queriendo.
   */
  { nombre: 'pantalla', script: 'check-pantalla.js', que: 'ninguna falla NUEVA de contrato de producto: answer-first, 3 estados, frescura, teclado (DESIGN)', push: true, ms: 241 },
  /**
   * `[AUD.10]` — **La PRIMERA compuerta de la capa Veracidad**, que no tenía ninguna.
   *
   * Las 32 de arriba verifican **presencia de piezas** o propiedades del archivo. Ninguna caza
   * que la pantalla **afirme algo que no es** — y ahí vivió todo el daño medido esta semana.
   *
   * El caso, en producción el 2026-10-20: el libro de Caja General publicaba **248 movimientos
   * y pintaba 100**. **148 filas, $1,943,998.57**, invisibles y sin aviso. Dos omisiones de una
   * línea: no se mandaba `limit` y `has_more` llegaba y nadie lo miraba.
   *
   * ⛔ Y un paginador lo habría EMPEORADO: publica «1–25 de 100» con total seguridad mientras el
   * encabezado dice 248. La confianza que da un control es parte de lo que afirma.
   *
   * Marca sólo cuando se dan **las dos** cosas: llama a un método con tope sin mandarlo **y** no
   * mira ninguna señal (`has_more`, `truncad`…). Nace con **27 pantallas selladas** y frena lo
   * NUEVO. ⚠️ El primer intento dio 41 **con falsos adentro** —`this.cortes()` es una lectura de
   * signal, no una llamada— y se arregló exigiendo DOS segmentos (`this.svc.x(`). Lo destapó
   * verificar dos hallazgos a mano antes de sellar, no el `--self-test`.
   */
  /**
   * `[PQ.165]` Todo monto dice si lleva impuestos. Nace del incidente del 2026-11-26/27: una OC de
   * $202,496.92 y un «esperado $175,767» sin base hicieron preguntar si el IVA se cobraba dos veces, y el
   * pedido valuaba SIN impuestos lo que se paga CON (GOTCHAS §96). Heurística de TEXTO sobre `<th>` y KPIs
   * `format: 'currency'`; nace con 479 hallazgos sellados en 181 archivos y el flujo de compras en cero.
   * Medido: 267–837 ms (tres corridas). `:self` con 12 casos, 4 en rojo a propósito.
   */
  /**
   * `[PQ.167]` La hermana: toda CANTIDAD de mercancía dice su unidad (cajas, piezas, paquetes, kg). Nace
   * de un Excel de requisición que rotulaba «Piezas» lo que eran cajas y de la misma palabra
   * («Existencia») en cajas en una pantalla y en piezas en otra. 119 sellados en 65 archivos.
   */
  { nombre: 'cantidad con unidad', script: 'check-cantidad-con-unidad.js', que: 'toda cantidad NUEVA de mercancía dice su unidad (cajas, piezas, paquetes, kg)', push: true, ms: 600 },
  { nombre: 'monto con base', script: 'check-monto-con-base.js', que: 'todo monto NUEVO dice si lleva IVA o no (con IVA / sin IVA / con impuestos / a precio)', push: true, ms: 840 },
  /**
   * `[EA.2.3]` LA PARTE QUE SE EJECUTA DE LA HOJA CORTA (`docs/REGLAS_DE_INTERFAZ.md`, firmada por Edgar el
   * 2026-12-07). Las reglas de texto existían por escrito y ninguna corría.
   *
   *  · `texto de pantalla` (reglas 14, 18 y 20): códigos internos (ADR-051, [PQ.165]), nombres de tablas
   *    (analytics.erp_x, kdm1), «ODS», avisos titulados «Error» y el error del servidor pintado sin
   *    `motivoHttp`. Lee con el árbol de TypeScript: comentarios, `console.*`, comparaciones y enlaces de
   *    plantilla quedan fuera. Sólo entran reglas revisadas a mano en TODOS sus hallazgos de texto. Nace con
   *    **1,002 sellados en 241 archivos** (641 errores crudos, 311 «Error», 23 «ODS», 14 códigos, 13 tablas);
   *    cuadra con la investigación EA, que contó 659 y 312 con otro extractor.
   *  · `voseo` (regla 12): existía desde antes y NO lo corría nadie. Entra con trinquete: 56 usos sellados
   *    en 24 archivos (los `.spec.ts` ya no cuentan: no son pantalla).
   *  · y `monto con base` (regla 21) también lee el rótulo del teléfono (`data-label`): +106 sellados.
   *
   * Las tres, selladas sobre `origin/main` y no sobre el árbol compartido. `:self` con 26, 23 y 17 casos;
   * 12 de 12 mutantes muertos. ⚠️ Admisión al push, medida el 2026-12-07 con la rueda completa, tres
   * vueltas, sin/con las dos nuevas: 16.4/16.8 s, 16.1/17.0 s y 17.4/20.8 s (mediana ~+1 s). Solas pasan el
   * criterio de ~3 s por poco o nada: texto 3.3–3.7 s, voseo 2.6 s. Se aceptan porque frenan lo que ninguna
   * otra mira; si la rueda duele, la primera que sale es `voseo` (recorre también apps/api y libs).
   */
  { nombre: 'texto de pantalla', script: 'check-texto-pantalla.js', que: 'ningún texto NUEVO de pantalla con código interno, tabla, «ODS», aviso «Error» o error del servidor sin motivoHttp', push: true, ms: 3500 },
  { nombre: 'voseo', script: 'check-voseo.js', que: 'ningún voseo NUEVO en texto de pantalla (la interfaz habla de tú)', push: true, ms: 2600 },
  /**
   * `[EA.2.4]` LA FICHA DE PANTALLA: el commit que cambia una pantalla trae las cinco preguntas de `diseno` §0b
   * (o «no aplica» con su motivo). Medido el 2026-12-07: 964 commits de pantalla desde el 2026-10-29, 0 con ficha.
   * `push: false` porque no es un escaneo del árbol sino de COMMITS: la frena `.githooks/commit-msg` antes de que
   * el commit exista, `gate-push` la avisa (CAPA 3b) y el CI la marca desde `ci-green`. Aquí, sin argumentos,
   * revisa tus commits sin empujar (`origin/main..HEAD`). `:self` con 31 casos (9 contra un repo git temporal
   * con el hook real); 11 de 11 mutantes muertos.
   */
  { nombre: 'ficha', script: 'check-ficha-pantalla.js', que: 'cada commit sin empujar que cambia una pantalla trae su ficha (las cinco preguntas de diseno §0b)', push: false, ms: 400 },
  /**
   * `[EA.2.7]` EL TIPO DE PANTALLA: cada pantalla ruteada de `view` y `vendor` declara uno de los siete tipos de
   * `docs/TIPOS_DE_PANTALLA.md` en `scripts/tipos-de-pantalla.json`. Las 342 que ya existían y nadie ha declarado
   * viven en `check-tipo-pantalla.deuda.json` y no frenan; frena una pantalla NUEVA sin tipo. Los siete salieron de
   * leer 41 pantallas reales (2026-12-07): la propuesta de seis no alcanzaba (faltaban catálogo y el piso sin
   * escáner). `push: false` hasta que Edgar decida qué compuertas de UI frenan (D4 del anexo de EA); el CI la marca.
   * `:self` con 19 casos contra un repo de prueba; 16 de 16 mutantes muertos.
   */
  { nombre: 'tipo-pantalla', script: 'check-tipo-pantalla.js', que: 'cada pantalla nueva declara su tipo (bandeja, lista, detalle, captura, catalogo, tablero, piso)', push: false, ms: 800 },
  /**
   * `[CSU.48]` EL CONTRATO DE TABLA: en cada `<p-table>` de `view`, la columna de fecha o de dinero se ordena y la tabla
   * con dinero lleva su renglón de total. Nace del 2026-12-14: tickets sin factura salió a prod con cinco tablas, dos
   * columnas ordenables y ningún total, con todas las compuertas de pantalla en verde; lo vio Edgar. 619 fallas en 187
   * archivos selladas al nacer (394 de orden, 225 sin total). `push: false`, como `tipo-pantalla`, hasta que Edgar decida
   * qué compuertas de UI frenan (D4 del anexo de EA). `:self` con 15 casos, el control es la pantalla que la hizo nacer.
   */
  { nombre: 'contrato de tabla', script: 'check-contrato-tabla.js', que: 'ninguna tabla NUEVA sin orden en sus fechas y montos ni sin renglón de total (skill diseno §5a)', push: false, ms: 400 },
  /**
   * `[PGP.230]` Si un CFDI sirve lo decide la norma fiscal (`normaFiscalDelCfdi`, anexo NF de PGP), no una comparación
   * a mano. Nace del 2026-11-30: el ajuste de abono filtraba con `estatus_sat <> 'Cancelado'`, que el CHECK de la columna
   * hace imposible (sólo minúsculas): el filtro no excluía nada. Rojo SIEMPRE ante un valor imposible (libs, apps y
   * migraciones); sellada por archivo para las comparaciones de estatus/uso/régimen a mano en el servidor (40 en 14
   * archivos al nacer). Medido: 937–1,227 ms (tres corridas, recorre las migraciones). `:self` con 18 casos más el
   * archivo de antes del arreglo; 8 en rojo a propósito.
   */
  { nombre: 'norma fiscal', script: 'check-norma-fiscal.js', que: 'ningún estatus de CFDI imposible y ninguna regla NUEVA de la norma fiscal escrita a mano (normaFiscalDelCfdi)', push: true, ms: 1100 },
  { nombre: 'cifra recorrible', script: 'check-cifra-recorrible.js', que: 'ninguna lista NUEVA se topa en silencio: o manda limit, o declara que se topó (ESTANDAR §1.2)', push: true, ms: 900 },
  { nombre: 'búsqueda', script: 'check-busqueda.js', que: 'ningún buscador con .toLowerCase().includes() (DESIGN D.8)', push: true, ms: 198 },
  /*
   * `[ICR.13+13.TZ]` **El pipe `date` de Angular IGNORA un nombre de zona IANA** y cae a la zona del reloj de la
   * máquina; sólo entiende desfase (`-0600`) o `UTC`/`GMT±n`. Medido el 2026-12-14 sobre el mismo instante: con
   * `'America/Mexico_City'` da 12:30 en una máquina de México y 18:30 en el runner del CI. ⛔ Es invisible donde se
   * desarrolla — lo delató el CI, que corre en UTC, con la prueba E14 del 13+13 roja días y verde en la laptop.
   * Marca el nombre IANA, que siempre es un error; NO el pipe sin zona (346 usos, 113 sobre un sello de tiempo),
   * que sólo a veces lo es: marcarlos enseñaría a ignorarla. Medido: 907 ms sobre 5,373 archivos. `--self-test` con
   * 15 casos, 4 en rojo a propósito — dos de los verdes los encontró ella misma (`'s/d'` de un ternario tiene la
   * forma `Region/Ciudad`), y por eso la región se ancla contra la lista real de la base IANA.
   */
  { nombre: 'zona-angular', script: 'check-zona-angular.js', que: 'nadie le pasa a Angular un nombre de zona IANA: el pipe date lo IGNORA y pinta la hora del reloj de quien mira', push: true, ms: 907 },

  /*
   * `[ICR.R1.1d]` **Un recorte de codigo fuente cuyo limite nadie comprobo.** Decenas de pruebas leen un archivo,
   * recortan el cuerpo de una funcion y miran que hay dentro. `indexOf` devuelve **-1** cuando no encuentra, y
   * `slice(i, -1)` NO falla: devuelve desde `i` hasta el final del archivo, asi que el instrumento mide todo lo
   * que viene despues. Medido el 2026-12-15, los dos casos que la pagan: `precedencia-del-factor` acusaba a una
   * funcion limpia por algo que estaba 200 lineas mas abajo (12,000 de 12,001 caracteres), y `anden-menu` media
   * 4,817 donde el metodo tiene 368. Las dos eran rojas en la maquina de cada dev y verdes en el CI, porque la
   * causa inmediata era el CRLF de Windows. ⚠️ Y como falla depende de la asercion: con `not.toContain` da falso
   * ROJO; con `toContain`, falso VERDE, que no se ve nunca. Marca el `.slice(` que recibe un `indexOf(` dentro de
   * sus propios argumentos: esa forma es justo la que impide comprobar el -1. Nace con 133 sellados en 59
   * archivos, y la lista solo baja. Medido: 580 ms sobre 2,028 specs. `--self-test` con 14 casos, 6 en rojo a
   * proposito; cuatro de los verdes existen porque estas pruebas CITAN codigo dentro de cadenas y comentarios.
   */
  { nombre: 'recorte-sin-control', script: 'check-recorte-sin-control.js', que: 'ningun recorte de codigo fuente calcula su limite con un indexOf sin comprobar el -1: slice(i, -1) devuelve el resto del archivo y la prueba mide otra cosa', push: true, ms: 580 },
  /*
   * `[ICR.R1.1e]` **Una suite contra base real que se salta sola sin que nadie lo vea.** Medido el 2026-12-15:
   * **645 pruebas de 57 archivos** de la bateria del inventario salian `skipped` y la corrida se leia verde,
   * exit 0. Cada archivo creia declararlo con `if (!URL) console.log('NO MEDIDO: ...')`, y ahi estan los dos
   * defectos, los dos invisibles: (1) un `console.log` a nivel de modulo **NO SE VE en vitest** cuando el
   * archivo no ejecuta ninguna prueba -- medido con un spec que imprimia por cinco vias, `console.log`, `.warn`
   * y `.error` no salen, solo `process.stdout.write` y `process.stderr.write`, y el nombre de un `describe.skip`
   * tampoco se lista: **0 avisos en 645 saltadas**; (2) si la variable apunta a una base que no es local, el
   * archivo se salta **en silencio**, y estas suites ESCRIBEN. Exige que la decision pase por la pieza
   * compartida `baseRealDisponible()` (ley 9), que declara por stderr y LANZA contra una base ajena. Marca un
   * `*.spec.ts` que importa `knex` o `pg`, lee una variable de entorno con pinta de URL de base (el nombre dice
   * DB/DATABASE o termina en _URL) y se salta con `.skip`/`.skipIf`/`.runIf` sin importar el helper. ⭐ **Nace
   * SIN deuda**: los 30 que quedaban --el mismo defecto bajo otros nombres de variable, CAJA_TEST_DB_URL,
   * CADUCIDADES_TEST_DB_URL, CSU_TEST_DB_URL y seis mas-- se pasaron al helper en el mismo commit, asi que
   * `[]` es la linea base y cualquier reincidencia frena. Medido: 351 ms sobre 2,158 specs. `--self-test` con
   * 17 casos, 6 en rojo a proposito; cuatro de los verdes existen porque estos specs CITAN el patron viejo en
   * su cabecera, y el 17 es un falso positivo propio: `sat-lists.config.spec.ts` lee `EFOS_CSV_URL`, un CSV del
   * SAT que no es una base, y por eso hace falta el filtro del cliente de Postgres. Prueba negativa hecha
   * ademas sobre un archivo real: revertido a la guardia vieja da exit 1 nombrando archivo, linea y variable.
   */
  { nombre: 'guardia-base-real', script: 'check-guardia-base-real.js', que: 'ninguna suite contra base real se salta sola en silencio: la decision pasa por baseRealDisponible(), que declara por stderr y lanza si la base no es local', push: true, ms: 351 },
  // `[DS.1]` / `[DS.3]` Las dos de la auditoría del design system (2026-10-02/03). ⚠️ Nacieron
  // cableadas SÓLO en `ci.yml` — o sea que `npm run check` no las corría y el push tampoco, que
  // es **el mismo defecto que este archivo existe para que no se pueda escribir**, en el otro
  // sentido (el encabezado cuenta que el 01-oct `tablas densas` y `tokens CSS` estaban sólo en
  // el push). Lo encontró la pregunta "¿queda algo pendiente?", no una corrida. Registradas acá
  // el 2026-10-03, que es lo que las mete en los DOS runners de una.
  { nombre: 'motion', script: 'check-motion.js', que: 'ninguna animación de Operations pasa el techo de 350ms (DESIGN §Motion)', push: true, ms: 376 },
  { nombre: 'estilos', script: 'check-estilos.js', que: 'escala --fs-*, hex crudo, breakpoints en px, foco sin anillo y anillo hecho con el halo --action-ring (DESIGN pre-vuelo 2/6/12c y §R)', push: true, ms: 3106 },
  // `[OPS]` La cascada de DESIGN.md §S/§R, medida. El doc marca BINDING que `!important` y
  // `::ng-deep` no suban y que la cascada viva en `@layer`; medido sin instrumento tres veces, las
  // tres cifras empeoraron (::ng-deep 317→370→580, !important 971→961→1092, @layer 0→0→0). Es un
  // RATCHET con el conteo de hoy sellado: frena si CRECEN. `@layer=0` es aviso, no corta (nace roja
  // = se apaga). El propio §S lo pedía: «una métrica declarada sin instrumento es una intención».
  { nombre: 'cascada', script: 'check-cascada.js', que: '::ng-deep y !important no crecen; la cascada de §S va en @layer (DESIGN §S/§R)', push: true, ms: 787 },
  // `[NX.3]` Es la única de las cuatro que atrapa un defecto INVISIBLE en la máquina de quien lo
  // introduce: el contexto de Docker sólo se ejerce en el contenedor, y ahí el síntoma no
  // menciona ni Docker ni el COPY. Costó un deploy caído antes de existir.
  { nombre: 'docker-ctx', script: 'check-docker-context.js', que: 'los Dockerfiles copian lo que los configs de proyecto importan de la raíz', push: true, ms: 235 },
  // `[CT.9]` El handle que dice "producción" tiene que SER producción. Medido el 2026-09-25,
  // tres días después del corte: `FLEET_DB_URL` seguía apuntando a Railway, **que no se apagó**.
  // Los dos clústeres tienen una base llamada `railway`, los dos responden, y el equivocado va
  // 23 migraciones atrás — o sea que un guion que pide prod no falla, **triunfa en el lugar
  // equivocado**. Arrastró a la suite de regresión entera, que lo lee ANTES que
  // `DATABASE_URL_NEW`. Sin red hasta prod reporta NO MEDIDO y sale 0: no se pinta verde lo que
  // no se pudo comprobar, ni se rompe el trabajo de quien no tiene acceso.
  { nombre: 'destino-prod', cmd: 'node scripts/check-prod-target.js', que: 'el handle de "prod" es el clúster de prod, y no puede escribir' },
  // `[NX.7]` Va ANTES del typecheck a propósito: si los dos mapas de `paths` divergen, el
  // typecheck sale rojo con TS2307 "Cannot find module", que se lee como un error del código y
  // no lo es. Medido el 2026-09-18: así estaba —5 errores, cero de ellos reales— porque a
  // `tsconfig.ts7.json` le faltaban 6 alias y le sobraban 3 de una lib que ya no existe.
  { nombre: 'ts7-paths', script: 'check-ts7-paths.js', que: 'el mapa de `paths` del typecheck no se desfasó del build', push: true, ms: 105 },
  // Un `.ps1` con ParserError no falla una línea: NO COMPILA ENTERO y el script no ejecuta ni su
  // primera instrucción. Medido el 2026-09-22: así estuvo `backup-db.ps1` durante 12 días, con la
  // tarea "corriendo" a diario y cero respaldos de prod. Y hay 26 `.ps1` versionados, varios
  // desatendidos en cajas de sucursal. Nada de esto lo ve eslint ni el typecheck.
  { nombre: 'powershell', cmd: 'node scripts/check-powershell.js', que: 'los 26 `.ps1` compilan (un ParserError los deja mudos, no rojos)' },
  // Editar una migración YA APLICADA en prod no la re-corre → el cambio no llega a prod pero sí a
  // un `migrate:latest` fresco. Patrón que ya cobró cuatro veces (#122/#128/#133/#138). Sólo toca
  // la red (prod) si el diff modifica algún archivo de migración; si no, sale verde sin conectar.
  { nombre: 'migrations', cmd: 'node database/scripts/check-applied-migrations.js', que: 'no se edita una migración ya aplicada en prod (llega a fresh, no a prod)' },
  // Knex ordena por NOMBRE COMPLETO, no por el timestamp: dos migraciones con el mismo prefijo se
  // aplican en orden alfabético, o sea al azar respecto de la intención. Con ~10 sesiones poniendo
  // el timestamp a mano no es teórico — medido el 2026-09-30: `20260930120000` con CINCO archivos.
  // Sólo marca lo que TODAVÍA se puede renombrar: un archivo ya en main o ya aplicado en prod está
  // congelado, y renombrarlo deja el ledger apuntando a un archivo inexistente.
  { nombre: 'mig-colisiones', script: 'check-migration-collisions.js', que: 'dos migraciones no comparten timestamp (knex las ordena por nombre, no por fecha)', push: true, ms: 1362 },
  // ⭐ Prod congelada 3 HORAS el 2026-09-30: código commiteado apuntando a archivos sin trackear.
  // Compilar en el árbol de trabajo compila el commit MÁS lo sucio de las ~10 sesiones, y ahí esos
  // archivos SÍ existen; Docker compila el commit pelado. Un build local verde no dice nada sobre
  // un commit. Por eso este candado lee el ÁRBOL DE GIT, nunca el disco. Validado: contra
  // `af6a88d0` encuentra las 4 referencias rotas y ninguna de más.
  // ⭐ `[PVI.18]` **Volvió a pasar el 2026-10-09** y este candado lo detecta EXACTO: `main` quedó
  // irreproducible porque `finanzas-presupuesto.component.ts` importaba un archivo sin trackear
  // (`[PVI.15]`). Nadie lo corrió antes de empujar — **costaba 141 s**, y una compuerta que nadie
  // corre no es una compuerta. El costo no era leer 27 MB: era **arrancar git 1,879 veces**
  // (~86 ms por `git show`, contra 113 ms del `ls-tree` entero). Con `git cat-file --batch`:
  // **141 s → ~8.7 s, 16×**, misma salida verificada contra los dos refs.
  // ⛔ SIGUE SIN `push: true`, y la decisión es de Edgar. ⚠️ El costo NO es «8.7 s contra un
  // criterio de ~3 s»: `gate-push.js:322` corre las compuertas en `Promise.all`, así que lo que
  // el equipo espera es la **PARED**, no la suma. Medido en vivo, 3 rondas, corriéndolas de
  // verdad en paralelo:
  //
  //     hoy, las 14          6,747 / 6,745 / 7,241 ms   →  ~6.9 s
  //     con commit-wiring   11,358 / 11,043 / 10,831 ms →  ~11.1 s     (+4.2 s, +61 %)
  //
  // ⛔ Acá yo había escrito que «los `ms` están medidos en aislamiento y subestiman ~2×».
  // **Es falso y lo refuta la tabla de la cabecera**: están viejos en las dos direcciones
  // (`tablas densas` declara 1,146 y sola tarda 225) y la inflación por concurrencia es
  // ADITIVA, no un factor — se nota más en las livianas, no en las pesadas. La única cifra que
  // decide es la pared de la rueda completa, medida hoy.
  //
  // El argumento a favor no es el tiempo: es que su modo de falla es TOTAL (un checkout limpio
  // no compila) y que **ninguna otra compuerta local puede verlo**, porque todas compilan el
  // árbol de trabajo, donde el archivo sí existe.
  { nombre: 'commit-wiring', cmd: 'node scripts/check-commit-wiring.js', que: 'lo que el commit referencia viaja EN el commit (no sólo en tu árbol de trabajo)' },
  // [ODS.1] Una lista de sucursales escrita a mano falla HACIA ABAJO y en silencio: el proceso
  // recorre menos ramas de las que hay, no da error, y no puede reportar faltantes porque una rama
  // que no mira no puede faltarle nada. Ya cobró dos veces (Morelia fuera de `mv_sales_blended`
  // por $1.64M; y el reconciliador nocturno sin mirar 07/08, con 2,987 pedidos fantasma en el ODS).
  { nombre: 'sucursales', script: 'check-branch-catalog.js', que: 'la lista de sucursales sale del catálogo canónico, no de una cadena a mano', push: true, ms: 668 },
  // [VL.16] Postgres rechaza parámetros ligados en `SET` (42601). El 2026-09-23 esa forma en
  // `login-core.ts` dejó el login de PROD devolviendo 500 a todo el mundo y hubo que volver la
  // versión anterior en caliente. El mismo defecto en `freshness.ts` era peor: caía en un `catch`
  // que reporta "no se pudo medir", o sea un bug disfrazado de dato ausente. El repo YA lo tenía
  // escrito en un comentario de `store.service.ts` — un comentario no frena nada.
  //
  // ⭐ `push: true` agregado el 2026-10-09, y lo obliga una medición: el 09-oct `[TES.12]`
  // escribió LA MISMA LÍNEA, 16 días después del incidente y con esta compuerta ya existiendo.
  // Entre las 09:34 y las 11:31 TRES sesiones la arreglaron — dos de ellas sobre algo que ya
  // estaba arreglado en `main`. La compuerta corría en `npm run check` y nadie corre
  // `npm run check` antes de commitear; al push no llegaba. Cumple el criterio de admisión:
  // escaneo estático, sin red, sin DB, 2,273 ms medidos (tope ~3 s).
  //
  // ⚠️ Esos 2,273 ms se midieron EN AISLAMIENTO el mismo día. La corrida concurrente da 2,071,
  // de donde se concluyó ×0.91 («no se infla; las que se inflan son las pesadas que compiten por
  // disco»). ⛔ **Ese ×0.91 es un artefacto**: compara el `ms` DECLARADO contra la rueda, o sea
  // mide cuánto envejeció el número, no la contención. Medida SOLA hoy, ésta tarda **1,513 ms**
  // y en la rueda **2,225** → ×1.47, con +712 ms de castigo, igual que todas. Y el signo de la
  // regla estaba invertido: la que MENOS se infla es `estilos` (×1.16), la más pesada. Tabla
  // completa y el porqué —el castigo es aditivo, así que el cociente explota donde el
  // denominador es chico— en la cabecera, junto a la definición de `ms`.
  //
  // ⭐ **Y el `2,273` tampoco era un número viejo: lo medí hoy, tres corridas, 2,273/2,176/2,330.**
  // Re-medido unas horas después, CINCO corridas: 1,461/1,567/1,558/1,672/1,583. Mismo comando,
  // misma máquina, mismo día, **−32 %**. La dispersión DENTRO de cada tanda es chica (±7 % y
  // ±13 %); entre tandas es enorme. ⇒ La variable no es la antigüedad ni el método: es **cuántas
  // de las ocho sesiones estaban trabajando en ese momento**. Un `ms` suelto en esta máquina no
  // es reproducible ni contra sí mismo, así que **sólo es comparable contra otro medido en la
  // MISMA corrida** — que es exactamente por qué la única cifra que decide una admisión es la
  // pared de la rueda completa, con y sin la compuerta, tomadas una al lado de la otra.
  { nombre: 'set-bind', script: 'check-set-bind-param.js', que: 'sin parámetros ligados en sentencias SET (Postgres 42601)', push: true, ms: 2273 },
  // [MSH.2] H2: la confidencialidad de la cola de RH se rompe cuando alguien escribe una consulta NUEVA a `servicedesk.requests` sin saber
  // que existe lo confidencial. La lista de lectores es CERRADA: uno nuevo rompe el build y quien lo agrega escribe por qué es seguro.
  { nombre: 'sd-confid', script: 'check-service-desk-confidential-reads.js', que: 'sólo los lectores listados leen servicedesk.requests (lo confidencial no se filtra por una consulta nueva)', push: true, ms: 150 },
  // `[LE4.E7]` Los cinco detectores del libro de efectivo tenían su compuerta desde el 2026-12-06 y **nadie la corría**:
  // no estaba acá, ni en el CI, ni en los hooks. Medida el mismo día: 90 ms, estática, sin red ni DB. Entra al push.
  { nombre: 'vigilancia', script: 'check-vigilancia.js', que: 'cada detector del libro sale en cashbook.vigilar(), reporta universo, tiene dueño y un caso que lo pone en rojo', push: true, ms: 100 },
  /**
   * `[LE.E3]` El gasto de sucursal que no cayó en su caja. ⚠️ **Lo que entra al push es la PRUEBA
   * NEGATIVA, no la medición**: el veredicto necesita leer `cashbook.*` y `analytics.*` de una base
   * viva, y eso no cabe en una compuerta de push (estática, sin red, sin DB). La medición se pide
   * con `npm run check:gasto-sin-caja`, desde dentro de la LAN.
   *
   * ⭐ Por eso el script **corre el `--self-test` cuando no recibe argumentos**: `gate-push` ejecuta
   * el archivo pelado, y un script que ahí imprime su ayuda y sale en 0 es una compuerta que aprueba
   * siempre. Medida el 2026-12-07: 122/160/166 ms, tres corridas en la misma tanda.
   */
  { nombre: 'gasto-sin-caja', script: 'check-gasto-sin-caja.js', que: 'la compuerta del gasto de sucursal se puede poner roja, verde y NO MEDIDA — 7 de 7 mutantes muertos', push: true, ms: 150 },
  /**
   * `[LE.E4]` Una hoja de gastos que mezcla sucursales no se puede reponer contra UNA caja.
   * Igual que la de arriba: al push entra la **prueba negativa**, la medición se pide con
   * `npm run check:reposicion-por-caja` desde dentro de la LAN. 111/114/115 ms, misma tanda.
   */
  { nombre: 'repo-x-caja', script: 'check-reposicion-por-caja.js', que: 'la compuerta de la hoja por caja se puede poner roja, verde y NO MEDIDA — 7 de 7 mutantes muertos', push: true, ms: 120 },
  /**
   * `[LE.E5]` De CAOS no sale un peso sin una orden que alguien firmó (ADR-112).
   * Igual que las dos de arriba: al push entra la **prueba negativa**; la medición contra la
   * base se pide con `npm run check:caos-sin-orden` desde dentro de la LAN.
   *
   * ⚠️ Medida contra prod el 2026-12-07: **NO MEDIDA**, y lo que hay del otro lado de ese
   *    silencio son **199 retiros por $6,465,570.00 en efectivo**, cero órdenes, cero arqueos
   *    y cero topes de cajón. Control de RLS hecho: el mismo conteo con y sin
   *    `app.tenant_id`, así que el cero es un cero y no una ceguera.
   * 180/182/203 ms, misma tanda.
   */
  { nombre: 'caos-sin-orden', script: 'check-caos-sin-orden.js', que: 'la compuerta del retiro sin orden se puede poner roja, verde y NO MEDIDA — 8 de 8 mutantes muertos', push: true, ms: 190 },
  /**
   * ⭐⭐ `[AUD.2026-12-07]` LAS DOCE QUE EXISTÍAN Y NO CORRÍA NADIE.
   *
   * Tercera vez que este archivo recibe el mismo hallazgo, y por eso vale escribir la cifra: el
   * **2026-10-14** eran 7 de 31; el **2026-12-06**, 18 de 46 (y ahí entraron `check:montos` y
   * `check:unidades`, que `CLAUDE.md` nombra como reglas del proyecto); medido hoy sobre las **50**
   * declaradas en `package.json`, **13 no las corría nadie** — ni este catálogo, ni el CI, ni los
   * hooks. Una de ellas, `check:dev-destino`, sí corre: la dispara `npm run dev`; lo huérfano ahí
   * era su `:self`. Quedan **12**, y entran todas acá.
   *
   * ⛔ **Y entran sabiendo que varias están en ROJO hoy**, porque esconderlas para que el tablero se
   * vea verde es exactamente lo que las dejó sin correr. Medido el 2026-12-07:
   *
   *   · `k3s`: **8 de 178** — 7 Deployments sin la etiqueta `singleton` (dozzle, deploy-log, las
   *     cuatro de glitchtip, garage) y uno sin `migracion`. Son manifiestos, no código.
   *   · `dedup-por-llave`: **2** — un `LIKE` sobre prosa dentro de una existencia negada en
   *     `caja-cola.sql.ts:54`, sin declarar, y una entrada de `DEUDA_DECLARADA` que ya sobra.
   *   · `importer-sin-agenda`: **3 carriles con latido y sin quién los dispare.**
   *   · `cobro-monto-desfasado` y `camioneta-sin-cobro`: rojas contra prod, con su hallazgo escrito.
   *
   * ⭐ **Que estén rojas NO frena a todo el equipo, y ésa es la razón por la que se pueden activar
   * hoy en el push:** `gate-push` intersecta los hallazgos con **TUS** archivos (su `--self-test` lo
   * prueba: *«la roja ajena sigue siendo deuda (no frena)»*). Así que el rojo de `caja-cola.sql.ts`
   * sólo frena a quien toque `caja-cola.sql.ts`, que es justamente a quien hay que avisarle.
   *
   * ── El criterio de a dónde va cada una, medido, no supuesto ─────────────────────────────────
   *
   * Se corrió cada `:self` **apuntando a una base inalcanzable** (`127.0.0.1:1`) para separar las
   * que son estáticas de las que no. Las que siguieron en verde son estáticas de verdad; las que
   * salieron en 1 necesitan la base, y en el CI **medirían el entorno, no el cambio**.
   *
   *   `push: true`  → estática, sin red ni base, bajo ~3 s (el criterio de siempre).
   *   `push: false` → entra a `npm run check`, que es una lista que alguien corre.
   */
  // ── Estáticas y rápidas: entran al push. ms medidos el 2026-12-07, misma tanda.
  { nombre: 'nomina-repo', script: 'check-nomina-repo.js', que: 'nadie suma sobre la nomina del ODS sin decir que repositorio (la misma nomina esta TRES veces)', push: true, ms: 900 },
  { nombre: 'caja-control', script: 'check-caja-sin-control.js', que: 'ningún archivo NUEVO lee el Access «Control» (el histórico sí, declarado)', push: true, ms: 894 },
  { nombre: 'k3s', script: 'check-k3s-manifests.js', que: 'los manifiestos de k3s declaran singleton/migracion y no le ponen sonda de entrega a un Job', push: true, ms: 880 },
  { nombre: 'dedup-llave', script: 'check-dedup-por-llave.js', que: 'un descuento anti-duplicado va por LLAVE, no por un LIKE sobre prosa (GOTCHAS §86)', push: true, ms: 851 },
  { nombre: 'imp-agenda', script: 'check-importer-sin-agenda.js', que: 'ningún carril con latido se queda sin quién lo dispare (un carril que no corre no escribe rojo: no escribe nada)', push: true, ms: 1022 },

  // ── Necesitan base o red: NO al push, sí a `npm run check`. ms medidos contra prod el 2026-12-07.
  // ⚠️ Las de `database/scripts/` van por `cmd`, NO por `script`: el runner arma la ruta con
  //    `path.join(RAIZ, 'scripts', g.script)` y con `script` buscaria el archivo en la carpeta
  //    equivocada. Por eso ninguna de ellas puede llevar `push: true` sin mover el archivo.
  { nombre: 'corte-cobro', cmd: 'node database/scripts/check-corte-sin-cobro.js', que: 'cada corte de sucursal tiene su cobro en Kepler', push: false, ms: 3271 },
  { nombre: 'prov-borrado', cmd: 'node database/scripts/check-proveedor-borrado-con-pagos.js', que: 'ningun proveedor borrado se queda con pagos colgando', push: false, ms: 1532 },
  { nombre: 'cobro-oculto', cmd: 'node database/scripts/check-cobro-escondido.js', que: 'ningun cobro se esconde por colision de folio', push: false, ms: 1551 },
  { nombre: 'cobro-monto', cmd: 'node database/scripts/check-cobro-monto-desfasado.js', que: 'el cobro se excluye por origen_ref, no por monto', push: false, ms: 1509 },
  { nombre: 'camioneta', cmd: 'node database/scripts/check-camioneta-sin-cobro.js', que: 'ninguna camioneta entrega sin su cobro', push: false, ms: 4398 },
  { nombre: 'bandeja-res', cmd: 'node database/scripts/check-bandeja-residuo.js', que: 'la bandeja vacia es lo unico que prueba que el carril corrio', push: false, ms: 2638 },
  { nombre: 'suite-pub', script: 'check-suite-publica.js', que: 'la suite se abre entera desde todos los orígenes revisados', push: false, ms: 18876 },
  { nombre: 'compuerta-ci', cmd: 'sh ops/prod/test-compuerta-ci.sh', que: 'el candado `ci-green` se mueve solo cuando build y secret-scan pasan', push: false },
  // `[OPS.MIG]` Con un ssh falso: sin red, sin base y sin tocar prod. Fuera del push porque lee `origin/main` y tarda
  // ~8 s, y el criterio de admisión del push es ~3 s. Caso: sin la llave de md, `--pendientes` daba 1,732 con rc 0.
  { nombre: 'mig-ledger', cmd: 'sh ops/prod/test-aplicar-migracion.sh', que: 'aplicar-migracion.sh no lista ni aplica nada si no puede leer el ledger de prod', push: false, ms: 8053 },

  /**
   * ⭐⭐ `[ETQ-FIT.4]` LA ETIQUETA SE MIDE RENDERIZADA, Y EN LOS DOS ESCENARIOS.
   *
   * La etiqueta de anaquel es **papel**: sale de la impresora, se pega en el mostrador y el
   * cliente le cree. Un renglón cortado ahí no es un defecto visual, es un precio a medio
   * imprimir. Y no se puede juzgar leyendo el código —el defecto vive en la geometría—, así que
   * el único juez es el arnés, que la renderiza de verdad sobre un corpus congelado de 220
   * etiquetas reales de prod.
   *
   * ⛔ Estaba escrito y había que acordarse de correrlo. Se corrió dos veces en toda su vida, y
   * las dos por un reporte del mostrador: *"salen mal en otros equipos"*. Un arnés que depende de
   * que alguien se acuerde no es una compuerta, es una herramienta.
   *
   * ⭐ Van LOS DOS escenarios. El segundo (`--sin-fuentes`) mide la etiqueta como sale en un
   * equipo que no tiene las tres tipografías, que es exactamente el reporte que abrió esto:
   * medido antes de arreglarlo, **48 de 220 salían rotas**. Con una sola de las dos corridas, la
   * mitad del riesgo queda sin vigilar.
   *
   * Cuesta ~40 s cada una y no toca red ni base: el corpus está congelado en el repo y las
   * tipografías se incrustan desde `assets/fonts`.
   */
  { nombre: 'etiqueta-gate', cmd: 'node scripts/check-etiqueta-gate.js',
    que: 'el arnés de la etiqueta sigue sin excepciones y sigue siendo compuerta' },
  { nombre: 'etiqueta', cmd: 'node scripts/etiqueta-geometria.js compuerta',
    que: 'la etiqueta impresa no recorta un renglón ni un precio (220 reales, renderizadas)' },
  { nombre: 'etiqueta-sin-fuentes', cmd: 'node scripts/etiqueta-geometria.js compuerta --sin-fuentes',
    que: 'y sigue entera en un equipo SIN las tres tipografías — el reporte que abrió esto' },
  // `[VL.19]` LA ÚLTIMA, y la que faltaba: **compilar no es arrancar**.
  //
  // Va DESPUÉS de `build` porque necesita el compilado (si está rancio lo rehace solo). El
  // 2026-09-24 un commit llegó a `main` y a producción sin arrancar: `nx build api`, `typecheck`,
  // `lint` y las 159 pruebas de `libs/finance` en verde, y el proceso muriendo en el arranque
  // porque un módulo no importaba al que exporta uno de sus proveedores. El grafo de inyección lo
  // resuelve Nest al LEVANTAR, y nadie levantaba nada antes de producción.
  //
  // Cuesta ~4 s cuando el compilado está fresco. La caída costó dos ventanas y una reversión.
  { nombre: 'boot', script: 'check-boot.js', que: 'el API ARRANCA (build verde ≠ proceso vivo)', final: true },
];

/**
 * ⛔ El único defecto que la unificación NO elimina sola, así que se revienta acá.
 *
 * `gate-push` no corre un comando: hace `path.join(RAIZ, 'scripts', g.script)` y ejecuta ese
 * archivo. Una entrada con `push: true` pero sin `script` —porque alguien la declaró con `cmd`,
 * que es la forma mayoritaria del registro— le pasaría `undefined` a `path.join`, que **no tira**:
 * arma `…/scripts/undefined` y la compuerta falla por "no existe el archivo", o peor, el runner
 * la cuenta como una corrida más. Un fallo de declaración disfrazado de fallo de compuerta.
 *
 * Revienta al CARGAR el módulo, no al correr la compuerta: los dos runners lo requieren antes de
 * hacer nada, así que el error sale en el primer `git push` y dice exactamente qué entrada es.
 */
for (const g of COMPUERTAS) {
  if (g.push && !g.script) {
    throw new Error(
      `compuertas.js: "${g.nombre}" está marcada push:true pero no declara \`script\`. ` +
      'La compuerta de push necesita la RUTA del archivo, no un comando — pasale `script` ' +
      "(el nombre dentro de `scripts/`) en vez de `cmd`.",
    );
  }
  if (g.cmd && g.script) {
    throw new Error(
      `compuertas.js: "${g.nombre}" declara \`cmd\` Y \`script\`. Es uno o el otro: con los dos, ` +
      'cada runner podría elegir distinto y correrían cosas diferentes con el mismo nombre.',
    );
  }
}

/** Las que corren al hacer `git push`. Todas traen `script` — lo garantiza la guarda de arriba. */
const DEL_PUSH = COMPUERTAS.filter((g) => g.push);

/** El comando de una entrada, venga por `cmd` o por `script`. */
const comandoDe = (g) => g.cmd ?? `node scripts/${g.script}`;

module.exports = { COMPUERTAS, DEL_PUSH, comandoDe };
