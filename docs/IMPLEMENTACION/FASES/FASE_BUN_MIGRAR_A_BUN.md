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
ESTADO:    🔨  (abierta el 2026-12-30, **únicamente hasta la rebanada R1**)
```

> ⚠️ **Esta ficha es la fusión de dos.** El 2026-12-30 dos sesiones abrieron la fase BUN el mismo día
> sin verse, porque ninguna de las dos llegó a `main`: una creó este archivo y la otra
> `FASE_BUN_MIGRACION_A_BUN.md`, con su propia medición y la compuerta `BUN.1.1`. Edgar decidió el
> 2026-12-31 quedarse con **una sola**, con este nombre y el contenido de las dos. El archivo
> duplicado se borró en el mismo commit. *Cifra de la lección: los dos commits llevaban 1 y 2 días
> atascados en el checkout compartido, 143 commits atrás de `main`.*

⛔ **R2, R3 y R4 siguen en ⬜** y no se construyen hasta tener la cifra de R1 y una firma nueva de Edgar.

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
| **Firma de Edgar** | **2026-12-30, sólo hasta R1**: *«si, abrila hasta la primera rebanada»*. Antes había elegido el alcance completo —*«Todo: runtime, pruebas y producción»*— y lo acotó al ver las cifras de §4 |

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

**⚠️ Riesgo de seguridad, SIGUE ABIERTO:** si Bun carga por su cuenta el archivo de credenciales de la carpeta donde
corre, cualquier `bun <script>` en la raíz del checkout principal tomaría las de **producción viva**. `BUN.0.1` sigue
**NO MEDIDO**: el 2026-12-31 el intento de medirlo con un archivo de mentira en una carpeta vacía lo **frenó el candado
de la regla 7**, que mira el nombre del archivo y no distingue la prueba del original. Es el candado funcionando, y no
se evade. Para cerrarlo hace falta la documentación de Bun, o que Edgar levante el candado para esa prueba.

⭐ **Lo que sí se midió el 2026-12-31:** todo lo que esta fase corrió con Bun fue dentro de un **worktree**, y un
worktree nace **sin credenciales** (medido: sólo los tres `.env.example` versionados, ninguno real). El riesgo no se
materializó, pero vale entero para el checkout principal. **Hasta cerrar `BUN.0.1`, Bun se corre sólo desde un worktree.**

---

## 4. Las capas

### C0 · Medir antes de decidir

| # | Item | Estado | Lo medido, o contra qué se verifica |
|---|---|---|---|
| BUN.0.1 | Se sabe si Bun carga el archivo de credenciales solo y cómo se apaga | ⚠️ **NO MEDIDO** | Lo frenó el candado de la regla 7 (§3). Mitigación vigente: Bun sólo se corre desde un worktree, que nace sin credenciales |
| BUN.0.2 | Se sabe cuánto tarda instalar con npm y con Bun, y cuánto pesa en la imagen `api` | ◐ **sin objeto** | `npm ci` sale omitido por la caché en las 7 corridas (11–19 s): el instalador no es el cuello, y por eso salió del plan |
| BUN.0.3 | Se sabe si Bun instala **las mismas versiones** que el lock de hoy | ⬜ | Sólo hace falta si vuelve el instalador. Comparación paquete por paquete; toda diferencia se lista |
| BUN.0.4 | Se sabe qué dependencias de la API no cargan en Bun | 🧪 **parcial** | Medido 2026-12-30: **Nest, rxjs, socket.io y dayjs cargan**; **knex es el único que rompe**. `sharp`, `@duckdb/node-api`, `puppeteer`, `mssql` y OpenTelemetry siguen **NO MEDIDOS** |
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

### Rebanadas

| Rebanada | Qué cambia | Estado y condición |
|---|---|---|
| **R1 · Pruebas que ya corren** | Los 1,864 specs limpios corren en Bun, con `BUN.1.1` verificando que los dos corredores cuenten lo mismo | 🔨 **abierta**, firmada el 2026-12-30 |
| R2 · knex | Los 340 specs de knex. El arreglo medido son **445 archivos** que pasan `import { Knex }` a `import type` (ninguno lo usa como valor; 427 ya lo escriben así) | ⬜ espera la cifra de R1 |
| R3 · Angular | Los 639 specs con `TestBed` | ⬜ espera la cifra de R1 |
| R4 · Producción | La API y el worker corren en Bun | ⬜ `BUN.0.4` sin faltantes, R1 en uso y **firma aparte** de Edgar |

### R1 · Items

| # | Item | Estado | Qué lo cierra |
|---|---|---|---|
| BUN.1.1 | **La compuerta**: `scripts/comparar-corredores.js` compara vitest contra `bun test` archivo por archivo, y falla si no cuentan las mismas pruebas o no dan el mismo veredicto | 🧪 | Sus tres casos: control negativo con datos armados, un caso verde y un caso rojo. ⛔ Quedó **sin re-verificar** después de quitarle `shell: true` |
| BUN.1.2 | La compuerta corrida sobre los 2,846 specs, con la tabla de diferencias publicada | ⬜ | BUN.1.1 re-verificado |
| BUN.1.3 | Con la cifra de BUN.1.2, Edgar decide si R1 se adopta, se acota o se cierra en ❌ | ⬜ | BUN.1.2 |

---

## 5. Decisiones

| # | Decisión | Recomendación | Estado |
|---|---|---|---|
| **D1** | ¿Hasta dónde llega «migrar a Bun»? | Rebanada por rebanada, con su medición | ✅ **Edgar, 2026-12-30: hasta R1 y nada más.** Primero eligió el alcance completo y lo acotó al ver las cifras |
| **D2** | ¿Producción (R4) entra en esta fase? | No: es el único paso que puede tumbar la suite, y su ganancia no está medida | ⬜ Edgar — se firma aparte, nunca en veda |
| **D3** | ¿Bun reemplaza a vitest, o convive? | Convivir hasta que `BUN.1.2` publique su tabla. Reemplazarlo hoy apagaría el único testigo que ve lo que Bun no carga | ⬜ Edgar, con la cifra de R1 |
| **D4** | Fecha de cierre de R1 | Comprometerla cuando `BUN.1.1` esté re-verificado | ⬜ Edgar |

Si C0 no muestra una ganancia clara, la fase se cierra en ❌ con sus números. Ese también es un resultado válido.

---

## 6. Riesgos y bloqueos

| Bloqueo | Dueño | Causa | Qué lo destraba |
|---|---|---|---|
| ⚠️ **No se sabe si Bun toma las credenciales de la carpeta donde corre** | Edgar | El candado de la regla 7 frenó la prueba (§3) | La documentación de Bun, o que Edgar levante el candado para esa prueba. Mientras: Bun sólo desde un worktree |
| No se puede fijar la META | Claude | Falta la tabla de `BUN.1.2` | BUN.1.1 re-verificado, y después BUN.1.2 |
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
