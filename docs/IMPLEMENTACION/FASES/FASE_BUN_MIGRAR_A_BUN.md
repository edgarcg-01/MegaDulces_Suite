# Fase BUN — Migrar a Bun

> El método que la gobierna: [`docs/METODO_DE_TRABAJO.md`](../../METODO_DE_TRABAJO.md).

```
OBJETIVO: Que instalar, probar y construir la suite tarde menos, usando Bun donde una medición
          demuestre que gana, sin cambiar lo que ve quien la opera.
MÉTRICA:  Duración del paso «Test (affected)» del CI —
          HOY (medido 2026-12-30, 5 corridas completas): 1,378 a 2,111 s, mediana 1,605 s
          → META: se fija con la cifra de R1, con fecha
CAPA TOPE: C4 — pero **sólo R1 está abierta**, y su tope real es C2
ÁREA:      Plataforma
DUEÑO:     Claude (sesión `tope-salidas`)
ESTADO:    🔨  (abierta el 2026-12-30; el 2026-12-31 Edgar pidió seguir rebanada por rebanada, de lo pequeño a lo grande)
```

> ⚠️ **Esta ficha es la fusión de dos.** El 2026-12-30 dos sesiones abrieron la fase BUN el mismo día
> sin verse, porque ninguna de las dos llegó a `main`: una creó este archivo y la otra
> `FASE_BUN_MIGRACION_A_BUN.md`, con su propia medición y la compuerta `BUN.1.1`. Edgar decidió el
> 2026-12-31 quedarse con **una sola**, con este nombre y el contenido de las dos. El archivo
> duplicado se borró en el mismo commit. *Cifra de la lección: los dos commits llevaban 1 y 2 días
> atascados en el checkout compartido, 143 commits atrás de `main`.*

⛔ **R4 (producción) sigue en ⬜** y no se construye sin una firma aparte de Edgar. R2 quedó dentro de R1 y R3 se cerró por medición (§4).

---

## 0. Ficha — antes de la primera línea de código

| | |
|---|---|
| **Acto** | Un cambio pasa del commit a la imagen lista en menos tiempo que hoy |
| **Quién** | Los 4 devs en su máquina, el CI y la construcción de imágenes. Si se llega a la rebanada R4, también todos los que usan la suite, porque cambia el proceso que la sirve |
| **Cuándo** | Sin fecha. Ninguna rebanada que toque una imagen de producción sale en la veda de un evento en vivo |
| **Tamaño** | **Grande.** Dos papeles o más: no en R1–R3, sí en R4 · Escribe cantidades o dinero: no por sí misma, pero en R4 corre el proceso que sí lo hace · Cambia algo que otra pieza lee: **sí**, el `package-lock.json` lo leen el CI, Docker y Nx · Módulo nuevo: no · Evento con gente: no. Toda fase es grande por definición (método §A.5) |
| **Datos** | Tiempos de GitHub Actions por paso, y los archivos del repo. No toca datos del negocio |
| **Heredado** | §3 |
| **Decisiones** | D1 a D3, en §5 |
| **Rebanadas** | **R1 pruebas** (abierta) · R2 knex · R3 Angular · R4 proceso de producción. Cada una se decide con su propia medición; ninguna obliga a la siguiente. ⛔ **El instalador salió del plan por medición**, no por decisión: `npm ci` ya sale omitido por la caché en las 7 corridas, así que cambiarlo no mueve el CI (§1) |
| **Pruebas** | Mismo resultado con Node y con Bun sobre el mismo commit, en un contenedor sin credenciales. La compuerta que lo verifica es `BUN.1.1` |
| **Firma de Edgar** | **2026-12-30, sólo hasta R1**: *«si, abrila hasta la primera rebanada»*. Antes había elegido el alcance completo —*«Todo: runtime, pruebas y producción»*— y lo acotó al ver las cifras de §4. **2026-12-31**: *«vayamos rebanada por rebanada, empecemos con lo pequeño y luego con lo grande para ir viendo la optimización de tiempo»* |

---

## 1. Qué problema resuelve

El pedido literal: *«abre la fase de migrar a bun»* (Edgar, 2026-12-30). No venía con un motivo, así que se
midió dónde se va el tiempo. Fuente: los pasos de 7 corridas de `ci.yml` en `main` y 4 de `imagenes.yml`, del 2026-12-30.

| Dónde | Hoy | Qué dice para Bun |
|---|---|---|
| Instalar dependencias en el CI | `npm ci` **omitido en las 7 corridas**: la caché de `node_modules` lo cubre en 11 a 19 s por job | Un instalador más rápido casi no mueve el CI mientras el lock no cambie |
| Paso «Test (affected)» | **1,378 a 2,111 s** en las 5 corridas donde corrió completo | Es lo más caro del CI. Si Bun lo acorta, **NO MEDIDO** |
| Job «Inventario contra Postgres real», que frena el sello | 650 a 895 s (6 corridas) | Trabaja contra la base; el efecto de Bun es **NO MEDIDO** |
| Paso «Build (affected)» | 153 a 243 s (5 corridas) | Lo hacen Nx, webpack y Angular; el efecto de Bun es **NO MEDIDO** |
| Imagen `api` | 346 a 358 s cuando se reconstruye (3 corridas); 45 s con todo en caché (1) | Cuánto de eso es `npm ci`: **NO MEDIDO** |

**Prioridad según la regla de dinero × esfuerzo: 4.** Dinero en juego Bajo (beneficio indirecto; monto NO MEDIDO)
y esfuerzo estimado de una semana o más. Subirla es decisión de Edgar.

---

## 2. Qué NO incluye

- Cambiar NestJS, Angular, Nx ni PrimeNG, ni reescribir código de negocio.
- Los importers empacados con `bun build --compile`: eso es `JK.4`, de la fase [JK](FASE_JK_JENKINS_CICD.md).
- Levantar el backend en local para probarlo con Bun: sigue prohibido (`CLAUDE.md`, prohibición 3).
- Optimizar las pruebas en sí. Si C0 muestra que lo lento es la prueba y no quien la corre, el arreglo es otro item y no necesita Bun.

---

## 3. Lo heredado que puede chocar

| Pieza | Qué hace hoy | Qué hay que resolver |
|---|---|---|
| `package-lock.json` | Es la llave de la caché del CI ([`ci.yml`](../../../.github/workflows/ci.yml), líneas 213 y 499) | Dos locks a la vez se desincronizan: tiene que mandar uno solo |
| [`Dockerfile`](../../../Dockerfile), etapa `prod-deps` (línea 258) | Instala con el `package-lock.json` que **genera el build** de la API, y después fija `@redis/client` [DEPS.8] | Confirmar que Nx genera el lock equivalente para Bun |
| [`Dockerfile`](../../../Dockerfile), builds (líneas 185, 219 y 231) y `ci.yml` (300 y 2104) | Pasan `--max-old-space-size=4096` y `--import load-compiler.mjs` por `NODE_OPTIONS` | Confirmar si Bun respeta esas banderas; si no, el build se queda en Node |
| [`.npmrc`](../../../.npmrc) | `legacy-peer-deps`, reintentos y `onnxruntime-node-install-cuda=skip`, que evitó un CI rojo por un 404 | Cada ajuste necesita su equivalente o la razón para quitarlo |
| `package.json` | `postinstall: patch-package` con un parche de `@capacitor-community/background-geolocation`, y `overrides` de `ws` | El parche y el override tienen que seguir aplicándose |
| Dependencias de la API | `sharp`, `@duckdb/node-api`, `puppeteer`, `mssql`, `pg-logical-replication`, OpenTelemetry y Sentry | Que carguen y funcionen en Bun: **NO MEDIDO** |
| Ingesta y relojes ([`ops/ingest`](../../../ops/ingest/Dockerfile), [`ops/relojes`](../../../ops/relojes/Dockerfile)) | Imágenes propias con Node 20 | Quedan fuera hasta que R4 esté probada en la API |

**⚠️ Riesgo de seguridad, MEDIDO el 2026-12-31 (`BUN.0.1`):** **sí, Bun carga solo el archivo de entorno de la carpeta donde
corre.** Lo dice su documentación y se comprobó con valores inventados: en Windows con `.env.development.local` (Bun 1.3.14,
23 casos) y en un servidor de GitHub con el nombre `.env` (Bun 1.5.0). Nunca se leyó uno real. Se apaga con `--no-env-file`;
en 1.3.14 `bun install` no lo respetaba y en 1.5.0 sí.

⛔ **Bun no se corre a mano en la raíz del checkout principal.** Las pruebas entran por `scripts/prueba-bun.js`, que siempre
pasa `--no-env-file` y corre dentro del proyecto. La compuerta `comparar-corredores.js` corre en la raíz y no lo apagaba:
corregido el 2026-12-31.

---

## 4. Las capas

### C0 · Medir antes de decidir

| # | Item | Estado | Lo medido, o contra qué se verifica |
|---|---|---|---|
| BUN.0.1 | Se sabe si Bun carga el archivo de credenciales solo y cómo se apaga | ✅ | Sí lo carga; se apaga con `--no-env-file` (§3) |
| BUN.0.2 | Se sabe cuánto tarda instalar con npm y con Bun, y cuánto pesa en la imagen `api` | ✅ | Linux, 2026-12-30: `npm ci` 35 a 45 s, `bun install` 3 a 15 s. No se adopta: el CI sólo instala cuando cambia el lock (2 veces en 30 días) y Nx 23.2.1 no genera lock para Bun, así que la imagen de la API perdería sus versiones fijas |
| BUN.0.3 | Se sabe si Bun instala **las mismas versiones** que el lock de hoy | ✅ | Las 2,238 versiones coinciden (Windows, Bun 1.3.14). En Linux quedan las mismas 1,399 carpetas y el parche se aplica |
| BUN.0.4 | Se sabe qué dependencias de la API no cargan en Bun | 🧪 **parcial** | Linux, Bun 1.5.0: 104 de 120 cargan en los dos motores y **ninguna falla sólo en Bun**; 12 piezas ejercidas funcionan (Postgres, PDF y trazas incluidos). `knex` sí carga: lo que rompía era importar su **tipo** sin `import type` en un servicio que lo inyecta. **NO MEDIDO**: SQL Server, replicación lógica y la API completa |
| BUN.0.5 | Se sabe si las pruebas corren en Bun con el mismo resultado, y cuánto tardan | 🧪 **medido, y el resultado cambió el plan** | Ver abajo |

**BUN.0.5, lo que salió** (medido el 2026-12-30, Bun 1.3.14, Windows):

| Qué | Cifra |
|---|---|
| Universo | 2,846 specs · 442,059 líneas · 19 proyectos Nx |
| Specs sin `TestBed`, sin knex y sin `@nestjs/testing` | **1,864 de 2,846 (65 %)** |
| Los dos corredores sobre 6 specs donde ven **las mismas 62 pruebas** | vitest **62 s** de pared · Bun **1 s**. 62 de 62 pasan en los dos |
| Arranque en frío, Windows | node **84 ms** · bun **90 ms** → Bun **7 % más lento**. La ganancia está en cargar y transformar módulos, no en arrancar |
| Los 1,864 specs en Bun | 17,621 pasan, 835 fallan, 58 s de pared — ⛔ **cifra inflada**, ver abajo |
| Los 835 fallos, clasificados | `Export named … not found` 341 · `require` 209 · falta DOM 214 · Angular JIT 63 · temporizadores falsos 29 · otros 9 · **aserciones que de verdad fallan: 11** |

⛔⛔ **Y el hallazgo que define la rebanada: `bun test` NO REGISTRA las pruebas de un archivo que no logra
cargar.** Cuenta un solo fallo y sigue, así que «17,621 pasan» es un número inflado y leerlo como bueno es el
patrón del **instrumento ciego**. Medido sobre los mismos 30 specs de `libs/commercial`: **vitest ve 334 pruebas
(334 pasan) y Bun ve 134 (112 pasan), con sólo 8 de 30 archivos cargando enteros.** Por eso R1 **empieza por su
compuerta**, no por la migración.

**BUN.0.5 en Linux, sobre `main`** (2026-12-31, Node 22 con Vitest contra `bun test` 1.5.0 con `--parallel=3`, el mismo servidor
por renglón). Los tipos sin `import type` se corrigieron al vuelo, sin tocar el repo:

| Suite | Vitest en Node | `bun test` | Diferencias |
|---|---|---|---|
| `contracts` | 14.2 s | 0.7 s | ninguna, 3,148 pasan |
| `platform-core` | 8.4 s | 1.6 s | ninguna, 460 pasan |
| `hr` | 19.0 s | 2.5 s | ninguna, 1,193 pasan |
| `service-desk` | 3.4 s | 0.3 s | ninguna, 357 pasan |
| `fiscal`, `reconciliation`, `trade`, `whatsapp`, `ui-web` | 20.1 s | 4.1 s | ninguna |
| `logistics` | 18.2 s | 2.4 s | 1 archivo no carga (un tipo) |
| `finance` | 153.8 s | 20.1 s | 2 pruebas de 6,110 |
| `commercial` | 461.1 s | 51.9 s | 4 pruebas usan `ctx.skip` y 1 archivo importa el tipo `Response` |
| `view`, los 503 archivos sin `TestBed` | 176.1 s | 38.5 s | ninguna, 6,201 pasan |
| `apps/api` | 68.6 s | no comparable | 62 de 71 archivos no cargan: decoradores |

**`view` con Angular se queda en Node.** Media suite, el mismo servidor: Node con `vmThreads` 609 s, Bun con `threads` 777 s,
Node con `threads` 884 s. Con `forks`, en otro servidor, Bun 465 s contra 344 s de Node con `vmThreads`.

### Rebanadas

| Rebanada | Qué cambia | Estado y condición |
|---|---|---|
| **R1 · Pruebas con `bun test`** | Se adopta por partes, de lo pequeño a lo grande, y cada parte pasa por `BUN.1.1` | 🔨 firmada el 2026-12-30, y el 2026-12-31 por partes |
| R1.a | `contracts`, `platform-core`, `hr`, `service-desk` | 🧪 `BUN.1.4` |
| R1.b | `fiscal`, `logistics`, `reconciliation`, `trade`, `whatsapp`, `ui-web` | ⬜ |
| R1.c | `finance` | ⬜ |
| R1.d | `view`: los 503 archivos sin `TestBed` se separan del resto | ⬜ |
| R1.e | `commercial` | ⬜ |
| R1.f | `apps/api` | ⬜ falta la configuración de decoradores |
| R2 · knex | — | ✅ **dentro de R1**: era el `import type`, y se corrige en cada parte |
| R3 · Angular | — | ❌ **cerrada por medición**: Node con `vmThreads` es más rápido |
| R4 · Producción | La API y el worker corren en Bun | ⬜ `BUN.0.4` sin faltantes, R1 en uso y **firma aparte** de Edgar |

### R1 · Items

| # | Item | Estado | Qué lo cierra |
|---|---|---|---|
| BUN.1.1 | **La compuerta**: `scripts/comparar-corredores.js` compara vitest contra `bun test` archivo por archivo, y falla si no cuentan las mismas pruebas o no dan el mismo veredicto | ✅ | Re-verificada en Linux el 2026-12-31: control negativo, verde real y rojo real. El rojo no fue armado: atrapó 28 pruebas de `hr` que Bun no veía |
| BUN.1.2 | La compuerta corrida sobre los 2,846 specs, con la tabla de diferencias publicada | 🔨 | Se corre por partes, con cada rebanada |
| BUN.1.3 | Con la cifra de BUN.1.2, Edgar decide si R1 se adopta, se acota o se cierra en ❌ | ✅ | Edgar, 2026-12-31: seguir por partes |
| BUN.1.4 | **R1.a**: `contracts`, `platform-core`, `hr` y `service-desk` corren con `bun test` en `nx test` | 🧪 | `nx run-many -t test` de los cuatro: **43 s → 6 s** (dos vueltas, orden invertido). Compuerta verde en los cuatro, dos fallas sembradas en rojo, tipos en verde |

---

## 5. Decisiones

| # | Decisión | Recomendación | Estado |
|---|---|---|---|
| **D1** | ¿Hasta dónde llega «migrar a Bun»? | Rebanada por rebanada, con su medición | ✅ **Edgar, 2026-12-30: hasta R1 y nada más.** Primero eligió el alcance completo y lo acotó al ver las cifras |
| **D2** | ¿Producción (R4) entra en esta fase? | No: es el único paso que puede tumbar la suite, y su ganancia no está medida | ⬜ Edgar — se firma aparte, nunca en veda |
| **D3** | ¿Bun reemplaza a vitest, o convive? | Convive: `bun test` corre la suite de cada parte adoptada, y las pruebas contra Postgres real, que frenan el sello, siguen en Node con vitest | ✅ Edgar, 2026-12-31, por partes |
| **D4** | Fecha de cierre de R1 | Comprometerla cuando `BUN.1.1` esté re-verificado | ⬜ Edgar |

Si C0 no muestra una ganancia clara, la fase se cierra en ❌ con sus números. Ese también es un resultado válido.

---

## 6. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| `apps/api` no carga en `bun test` | Claude | Bun no aplica los decoradores de NestJS en ese proyecto; la causa probable, sin confirmar, es que no tiene `tsconfig.json` | R1.f |
| No se puede fijar la META | Claude | Faltan R1.b a R1.e | Medir «Test (affected)» con las partes adoptadas |
| La fase no tiene fecha de cierre | Edgar | D4 | D4 |

**Riesgo principal de R1, con su mitigación:**

| Riesgo | Por qué | Qué lo contiene |
|---|---|---|
| ⛔ Adoptar Bun leyendo «17,621 pasan» y perder en silencio las pruebas de los archivos que no cargan | `bun test` no registra lo que no logra cargar: un archivo roto cuenta como **un** fallo, no como las 20 pruebas que dejó de correr | `BUN.1.1`, que compara archivo por archivo contra vitest y **falla** si los conteos no coinciden. Es la compuerta de la fase, y por eso va antes que la migración |

---

## 7. Definición de Terminado

- [ ] 1. Métrica de la cabecera **remedida**, antes/después publicado
- [ ] 2. Cada capa verificada **o declarada NO MEDIDA** (ADR-056)
- [ ] 3. Si se llega a R4: los endpoints que escriben, **ejercidos en Bun contra base real** (no la de producción) con lo que manda la pantalla
- [ ] 4. Toda compuerta que cambie de Node a Bun, **rota a propósito una vez**, rojo verificado
- [ ] 5. Un solo lock en el repo, y ningún script que dependa del otro
- [ ] 6. Tracker, `03_LOG_REVISIONES.md` y estado de las fases al día; un ADR con lo decidido
- [ ] 7. **Los 4 devs ya instalan y prueban así**, o escrito por qué no y qué falta
- [ ] 8. **Ninguna advertencia abierta**: cada NO MEDIDO es un candado o una firma de Edgar

---

## 8. Bitácora

| Fecha | Qué pasó | Quién |
|---|---|---|
| 2026-12-30 | Fase creada en ⬜ con el HOY del CI medido. Las mediciones de Bun quedaron sin correr y son C0 | Edgar, con Claude |
| 2026-12-30 | **Otra sesión abrió la misma fase el mismo día**, sin ver ésta, y corrió las mediciones de Bun: `BUN.0.4` y `BUN.0.5` (§4). Edgar eligió primero el alcance completo y, con las cifras a la vista, lo acotó a R1 | Claude (`tope-salidas`) |
| 2026-12-31 | Las dos fichas se fusionan en ésta por decisión de Edgar, y el duplicado se borra. El commit que creó esta ficha llevaba **un día atascado** en el checkout compartido, 143 commits atrás de `main`: nunca se había empujado, y por eso la segunda sesión no podía verlo | Claude (`tope-salidas`) |
| 2026-12-31 | `BUN.0.1` se intenta medir y **lo frena el candado de la regla 7**. Se deja NO MEDIDO con su mitigación (Bun sólo desde un worktree, §3) en vez de evadirlo | Claude (`tope-salidas`) |
| 2026-12-31 | **C0 cerrada en Linux y R1.a construida.** Lo que rompía a `bun test` no era knex: eran los tipos sin `import type` en los servicios que los inyectan con un decorador; en los demás archivos no hace falta marcarlos. Una tercera sesión midió esto en paralelo desde el 2026-12-30 sin ver que la fase ya estaba en `main`; sus resultados entran en esta ficha | Claude, con Edgar |
