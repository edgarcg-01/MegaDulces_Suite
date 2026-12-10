# syntax=docker/dockerfile:1.7
# ═════════════════════════════════════════════════════════════════════════════════════════════
# Trade Marketing — UN grafo, CUATRO destinos  (`[VL.20.1]`, 2026-09-24)
#
#   docker build --target runner-api    -t trade-prod-api:<commit>    .
#   docker build --target runner-worker -t trade-prod-worker:<commit> .
#   docker build --target runner-portal -t trade-prod-portal:<commit> .
#   docker build --target runner-vendor -t trade-prod-vendor:<commit> .
#
# Lo construye `ops/prod/deploy.sh` (y `ops/prod/auto-deploy.sh` para api/worker). ⭐ El ORDEN
# importa: `api` PRIMERO, porque es quien materializa `deps`/`src`/`build-api`; los otros tres
# son casi todo caché de capa.
#
# ── Por qué un solo archivo ──────────────────────────────────────────────────────────────────
# Hasta hoy esto eran CUATRO Dockerfiles (`Dockerfile`, `Dockerfile.worker`,
# `apps/portal/Dockerfile`, `apps/vendor/Dockerfile`) porque Railway exige uno por servicio, y
# porque allá un `--mount=type=cache` lleva el Service ID adentro: es **por servicio**, así que
# ningún servicio podía ver el caché de otro. Producción se mudó a `md` el 2026-09-22 y Railway
# ya no construye nada, así que la restricción murió — pero su precio seguía vivo. MEDIDO el
# 2026-09-24 sobre 7 despliegues reales del carril:
#
#   · `api` 3m31–4m46 · `worker` 1m34–1m54 · total ~5m20 por despliegue de backend.
#
#   ⭐ Y el desperdicio con nombre: **el worker recompilaba `nx build api`, la MISMA tarea que
#     la imagen de api acababa de compilar 3 minutos antes, en la misma máquina, del mismo
#     commit**. Acá los dos destinos comen del mismo `build-api`.
#
#   · 7 registros de caché de `npm ci` de ~3 GB cada uno (uno por cada forma distinta del `RUN`)
#     y 3 copias de `node_modules` de 2.85 GB. Ahora hay UN `deps` y UN `src`.
#
# ── El grafo ─────────────────────────────────────────────────────────────────────────────────
#   deps ──► src ──┬─► build-api ──┬─► prod-deps ──┐
#      │           │  (view + api) │               ├─► runner-api      (chromium + nginx)
#      │           │               └───────────────┴─► runner-worker   (chromium)
#      │           ├─► build-portal ─────────────────► runner-portal   (nginx)
#      │           └─► build-vendor ─────────────────► runner-vendor   (nginx)
#      └─ npm ci UNA vez
#
# ⚠️ Este refactor es EQUIVALENTE EN COMPORTAMIENTO. Lo único que cambia en el artefacto es el
# sello de portal/vendedor, que deja de llevar un reloj de pared (ver `build-portal`). Las
# divergencias reales entre los runners —la directiva `user` de nginx, los symlinks de log a
# stdout— se conservan como una línea propia en cada destino, NO se unifican: unificar el
# logging es una decisión de producto, no un efecto colateral de un refactor de construcción.
#
# ⛔ NO se paraleliza EN `md`. `nx run-many --parallel=1` es el valor por omisión (`[OPS.CI.8]`:
# sólo el runner de GitHub pasa `NX_PARALLEL=2`). El motivo escrito antes era la RAM
# del contenedor de Railway; el motivo vigente es mejor: acá la construcción **comparte máquina
# con producción** (el propio `auto-deploy.sh` documenta "carga 14 sobre 8 hilos").
# ═════════════════════════════════════════════════════════════════════════════════════════════


# ═══ 1. deps — `npm ci` UNA vez para las cuatro imágenes ═════════════════════════════════════
# slim ahorra ~700MB de pull en builds frescos vs `bookworm` completo. El binario nativo de
# @swc/core (la api compila con swc) es glibc → funciona en bookworm, NO en alpine/musl.
FROM node:22-bookworm-slim AS deps
WORKDIR /app

# ENV (no ARG) porque npm los lee como variables de entorno del proceso. Con ARG, npm ignora
# loglevel/fund/audit. Persisten en la imagen de la etapa, no en los runners.
ENV NPM_CONFIG_LOGLEVEL=warn \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false \
    CI=true \
    PUPPETEER_SKIP_DOWNLOAD=true \
    npm_config_onnxruntime_node_install_cuda=skip

# `npm_config_onnxruntime_node_install_cuda=skip` (2026-11-18): `onnxruntime-node` 1.17.3 (lo trae
# `@imgly/background-removal-node`) descarga en su `postinstall` los binarios CUDA (GPU) de un release de GitHub que
# ahora da **404**. Desde `f6078e401` las cuatro imágenes dejaron de construirse y el vigía se quedó esperando una
# imagen que no existe: ningún despliegue pasaba. El servidor no tiene GPU y la librería corre en CPU; la opción la
# trae el propio paquete (`script/install.js`, «skip the installation of the CUDA EP binaries»).

# Sólo los archivos que afectan a `npm ci`: el resto del código no debe invalidar esta capa.
COPY package*.json .npmrc ./

# `--prefer-offline` reusa el tarball del cache mount sin revalidar contra el registry cuando ya
# está; con el caché frío cae al registry normal. Los reintentos vienen de `.npmrc`.
# ⛔ `[OPS.CI.11]` Y además se reintenta ENTERO una vez. Los `fetch-retries` de `.npmrc` cubren
# un pedido que falla, no `EIDLETIMEOUT` (la conexión se queda callada): el 2026-12-09 eso tiró
# `construir (vendor)` de `8e2743086` a los 532 s, la imagen no existió y prod se quedó 42 min
# esperándola con 7 commits detrás. La segunda vuelta arranca con el caché que dejó la primera.
# ⭐ El id ya NO lleva el prefijo `s/<service-id>-` que exigía Railway: es un nombre legible y,
# sobre todo, es UNO SOLO — antes había cuatro cachés de npm que no se veían entre sí.
RUN --mount=type=cache,id=trade-npm,target=/root/.npm \
    npm ci --prefer-offline \
    || { echo "npm ci falló; reintento entero en 20 s [OPS.CI.11]" >&2; sleep 20; npm ci --prefer-offline; }


# ═══ 2. src — el árbol de fuentes, UNA vez ═══════════════════════════════════════════════════
# COPY granular a propósito: un `COPY . .` invalida el bundle de Angular por un cambio en un
# README. (`apps/portal/Dockerfile` y `apps/vendor/Dockerfile` hacían justamente `COPY . .`.)
#
# ⛔ `vitest.shared.ts` NO es opcional, aunque la imagen nunca corra pruebas. Los 7
# `vitest.config.ts` de `apps/`+`libs/` lo importan, y el plugin `@nx/vitest` CARGA cada uno de
# esos archivos para construir el grafo de proyectos — en CUALQUIER comando de Nx, `build`
# incluido. Sin el archivo: `NX Failed to process project graph. 7 errors occurred while
# processing files for the @nx/vitest plugin`, y el build ni empieza (`[NX.3]`).
#
# Regla general: un archivo de la RAÍZ del que dependa un config de proyecto tiene que estar en
# este COPY. El candado es `scripts/check-docker-context.js`, que corre en `npm run check`.
# ⭐ Ese candado SALTA los Dockerfiles con `COPY . .`, así que hasta hoy no vigilaba a portal ni
# a vendor. Con este archivo pasa a cubrir los cuatro destinos.
#
# `eslint.config.js` entra porque está en `nx.json → namedInputs.sharedGlobals`: sin él, el hash
# de Nx dentro del contenedor no es el mismo que el de afuera. (Lo traía el `COPY . .` de
# portal/vendor; a `view`/`api` les faltaba.)
FROM node:22-bookworm-slim AS src
WORKDIR /app

# `[NX.11]` ⛔ ACÁ NO VA `CI=true`. Medido el 2026-09-21 con un 2×2 sobre un target trivial YA
# CACHEADO (o sea: cero compilación, cero bytes que subir), 3-6 corridas por celda:
#
#                    sin CI        CI=true
#   daemon ON     4.7–7.9 s     75.7–88.6 s
#   daemon OFF    5.5–6.2 s     50.1–55.7 s
#   sin Nx Cloud  4.8–8.0 s      4.8–8.0 s
#
# El peaje de ~45–80 s POR CORRIDA aparece SÓLO en la intersección `CI=true` × Nx Cloud — ni el
# uno ni el otro por separado. Y el daemon no es la variable (con `CI` hasta empeora), así que
# `NX_DAEMON=false` se queda: es la celda más barata y evita el proceso residente.
# `CI=true` sigue puesto en `deps` y `prod-deps`, que es donde de verdad hace falta (npm no
# interactivo). Verificado: NADA de nuestro código lee `process.env.CI`.
#
# ⭐ `NX_NO_CLOUD=true` (`[VL.20.6]`): `nx.json` declara `nxCloudId` y on-prem NO se pasa ningún
# token, así que cada corrida de Nx intentaba hablar con la nube y fallaba con 401 — la latencia
# del caché remoto sin el caché remoto. Acá el caché compartido es el cache mount `trade-nx`,
# que es disco local de `md`: más rápido y sin red. Si algún día vuelve a haber varias máquinas
# construyendo, esta línea es lo que hay que revisar primero.
ENV NX_DAEMON=false \
    NX_NO_CLOUD=true \
    NPM_CONFIG_LOGLEVEL=warn \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false

COPY --from=deps /app/node_modules ./node_modules
COPY nx.json package.json package-lock.json tsconfig*.json .npmrc load-compiler.mjs vitest.shared.ts eslint.config.js ./
COPY apps ./apps
COPY libs ./libs
COPY database ./database


# ═══ 3a. build-api — `view` + `api`. Lo comen runner-api Y runner-worker ═════════════════════
# Angular con esbuild necesita @angular/compiler en el proceso de Node (`load-compiler.mjs`); el
# heap de 4096 le da margen al compilador. La api compila con SWC (`apps/api/.swcrc`) → mucho
# más liviano; el pico de memoria lo marca el bundle de Angular, no la api.
#
# `--parallel=1`: SERIE, a propósito. `--max-old-space-size` es por PROCESO y Nx le da uno a cada
# proyecto, así que con parallel=2 el techo real son 2×4GB. Ahí no muere V8 con "heap out of
# memory" (que se ve en el log) sino el contenedor con OOM-kill: el proceso se corta seco y el
# log queda a media compilación, sin ninguna línea de error. Ese modo de falla es intermitente
# porque depende de en qué instante coinciden los dos picos. Y acá, además, la construcción
# compite con producción por los mismos 8 hilos.
#
# El cache mount de Nx es lo que hace que un commit que sólo toca backend NO recompile Angular:
# `.nx/cache` no sobrevive entre builds de Docker sin él. ⭐ `id=trade-nx` es COMPARTIDO por los
# tres destinos que compilan — antes sólo existía en este archivo, y por eso el worker y las dos
# apps de Angular recompilaban siempre desde cero.
#
# ⛔⛔ `[OPS.MEM.1]` EL BUILD ES LA PRIMERA VÍCTIMA DEL OOM, NO PRODUCCIÓN (2026-10-31).
# Los tres OOM globales de `md` (28, 29 y 30-oct) cayeron DENTRO de un build de `api`, y en los tres
# el kernel mató a Postgres (`pg-prod` dos veces → prod en recovery ~20 s). Medido en el volcado del
# kernel: el proceso más grande era el `node` de esta etapa (4.4–4.9 GB anónimos + ~1 GB de esbuild)
# con `oom_score_adj=-500` — lo HEREDA de `dockerd` —, contra +862 de `pg-prod`. El kernel protegía
# el build y sacrificaba la base. Subirse el propio `oom_score_adj` no pide privilegios; los hijos
# (npx → node → esbuild) lo heredan. Probado en `md`: control -500, con esta línea 1000.
# Si `/proc` no lo permite (otro builder), la línea no hace nada y el build sigue igual.
# ⚠️ SOLA NO ALCANZA en el peor caso medido: con la cuenta del kernel (RSS + swap + adj × 32.8 GiB)
# el build con 1000 habría muerto primero el 28 y el 29-oct, pero el 30-oct el checkpointer de
# `pg-prod` (10 GB de memoria compartida, adj 862) seguía arriba por 0.3 GiB. Va JUNTO con bajar
# `shared_buffers` y subir `requests` de `pg-prod` (`[OPS.MEM.2]`, `52-pg-prod.deployment.yaml`).
#
# ⭐ `[OPS.CI.8]` EN EL RUNNER DE GITHUB, `view` Y `api` A LA VEZ (2026-12-08).
# Medido en el job `construir (api)` de `5c9938c70`: esta etapa tardaba 177 s en SERIE —
# `shared-scoring` 7 s, `api` 51 s y `view` 118 s—, y la imagen de la api es lo último que llega:
# el vigía de `md` la espera aunque el sello ya esté puesto (sello 01:57:04, imagen 01:58:16).
# `NX_PARALLEL` vale 1 por omisión, así que en `md` —donde la construcción comparte máquina con
# producción y donde nacieron los OOM de arriba— NADA cambia. Sólo `imagenes.yml` pasa 2: ahí el
# runner es una máquina aparte, y en esta etapa hay UNA sola app de Angular (`view`); la otra
# tarea es la api con SWC, liviana. El riesgo de "dos Angular a la vez" que frena el
# `--parallel` del CI no existe en esta etapa.
FROM src AS build-api
ARG NX_PARALLEL=1
RUN --mount=type=cache,id=trade-nx,target=/app/.nx/cache,sharing=locked \
    { echo 1000 > /proc/self/oom_score_adj; } 2>/dev/null || true; \
    NODE_OPTIONS="--max-old-space-size=4096 --import file:///app/load-compiler.mjs" \
    npx nx run-many -t build -p view,api --configuration=production --parallel=${NX_PARALLEL}


# ═══ 3b. build-portal ════════════════════════════════════════════════════════════════════════
# ⭐ `[CD.23]` EL SELLO SALIÓ DE LOS INSUMOS DEL BUILD — valía 65 s POR DESPLIEGUE, SIEMPRE.
#
# Acá vivía un `sed` que escribía el commit dentro de `apps/portal/src/index.html` y de
# `public/assets/version.json`. Los dos caen bajo `{projectRoot}/**/*`, o sea DENTRO del hash de
# Nx. `[VL.20.2]` ya había sacado de ahí un `date -u` —un reloj de pared— y lo volvió determinista
# por commit; eso arregló el reintento del MISMO commit (un rollback acierta). Pero entre commits
# distintos el hash cambia igual, y un despliegue normal es justamente eso: **portal y vendedor
# recompilaban Angular entero en cada despliegue, sin excepción.**
#
# MEDIDO sobre los 6 despliegues del 2026-10-05/06: `portal` 30-41 s y `vendor` 34-49 s, en 6 de
# 6, sin un solo acierto — ni siquiera en los despliegues donde su código no se tocó. En el más
# rápido (129 s en total) fueron **64 s, la mitad del despliegue, para escribir 7 caracteres**.
#
# Ahora el sello se publica en RUNTIME: `start.sh` escribe `assets/version.json` desde las
# variables que hornea el runner, y `version.json` sale de `public/` para dejar de ser un archivo
# del build. Lo que ngsw no construyó, no lo hashea; nginx lo sirve igual, en la misma URL.
#
# ⛔ `index.html` SIGUE SIN TOCARSE, ni acá ni en runtime — el comentario viejo tenía razón en
# eso: ngsw hashea sus bytes FINALES y los de `assets/**`, y mutarlos post-build deja `ngsw.json`
# desfasado → el service worker entra en loop de re-fetch (`index.html?ngsw-cache-bust`). Por eso
# los `<meta>` de sello se retiraron en vez de moverse: quien quiera el build pide
# `/assets/version.json`.
#
# ⚠️ `GIT_COMMIT_ISO` lo calcula `deploy.sh`, y ahí hay una trampa medida: `git show
# --date=format:` **NO respeta `TZ`** (usa la zona del commit), así que rotulaba `Z` una hora
# local. Va `--date=format-local:` con `TZ=UTC`. Detalle en `ops/prod/deploy.sh`.
FROM src AS build-portal
RUN --mount=type=cache,id=trade-nx,target=/app/.nx/cache,sharing=locked \
    { echo 1000 > /proc/self/oom_score_adj; } 2>/dev/null || true; \
    NODE_OPTIONS="--max-old-space-size=4096 --import file:///app/load-compiler.mjs" \
    npx nx build portal --configuration=production


# ═══ 3c. build-vendor ════════════════════════════════════════════════════════════════════════
# Mismo criterio que `build-portal`: nada de sello acá dentro. El único lector en código es la
# sonda de diagnóstico de `vendor-shell.component.ts`, que lee `window.__BUILD_VERSION__` /
# `__BUILD_TIMESTAMP__`; `apps/vendor/src/main.ts` los puebla al arrancar desde
# `/assets/version.json`, así que la sonda no cambió una línea.
FROM src AS build-vendor
RUN --mount=type=cache,id=trade-nx,target=/app/.nx/cache,sharing=locked \
    { echo 1000 > /proc/self/oom_score_adj; } 2>/dev/null || true; \
    NODE_OPTIONS="--max-old-space-size=4096 --import file:///app/load-compiler.mjs" \
    npx nx build vendor --configuration=production


# ═══ 4. prod-deps — sólo lo que el bundle de la api requiere ═════════════════════════════════
# `npm ci --omit=dev` fresco, NO `npm prune` sobre el node_modules de `deps`. Prune copia el
# árbol completo y luego borra ~60% de los inodes en overlayfs; el unlink masivo de archivos
# chicos tarda ~5min. `npm ci` escribe sólo las prod deps en capa limpia, reusando los tarballs
# que `deps` ya bajó al MISMO cache mount → sin red.
# `--ignore-scripts`: puppeteer no baja Chromium y sharp usa sus binarios precompilados @img/*.
# NO usar `npm dedupe`: en monorepos Nx el árbol ya viene plano y dedupe camina todo el árbol
# 5-7min para ahorrar <1MB.
#
# `[NX.10]` ⭐ El manifiesto es el PODADO que emite el propio build, no el de la raíz.
# El `package.json` de la raíz declara 116 deps de producción porque ahí viven juntas la api y
# las tres apps de Angular. Pero estas imágenes sólo corren DOS cosas: `node
# dist/apps/api/main.js` y `npx knex migrate:latest`. Instalar el manifiesto de la raíz metía
# todo el stack de front —`@imgly` 184MB, `@angular` 64MB, `@zxing` 29MB, PrimeNG+temas+iconos
# 26MB, chart.js/leaflet/gsap/dexie/capacitor/ngrx/zone.js— que el bundle de la api nunca pide.
#
# `apps/api/webpack.config.js` emite `generatePackageJson: true`, o sea que el build escribe en
# `dist/apps/api/` un `package.json` con las 64 deps que el grafo de imports REALMENTE usa, más
# su `package-lock.json` podado. Esa lista es DERIVADA, no mantenida a mano.
#
# ⚠️ El modo de falla que abre: un `require(variable)` no queda en el grafo de webpack → no entra
# al manifiesto → no se instala → `MODULE_NOT_FOUND` recién en el arranque de prod. Por eso el
# candado de abajo.
FROM node:22-bookworm-slim AS prod-deps
WORKDIR /app

ENV NPM_CONFIG_LOGLEVEL=warn \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false \
    CI=true

COPY .npmrc ./
COPY --from=build-api /app/dist/apps/api/package.json      ./package.json
COPY --from=build-api /app/dist/apps/api/package-lock.json ./package-lock.json
# `[DEPS.8]` El package.json RAÍZ viaja sólo para leer de él los pines de abajo. No se instala.
COPY package.json ./package.raiz.json

# El `chown` va ACÁ y no en el `COPY --from=prod-deps` de los runners. Con `--chown`, BuildKit
# tiene que crear un inodo nuevo por archivo al copiar entre etapas (no puede reusar los del
# snapshot origen); sobre un node_modules eso son decenas de miles de archivos chicos y en el
# build de prod del 2026-09-21 ese solo paso midió **1m 30s** — el 28% del build entero. Hecho
# acá queda dentro de una capa que se cachea, y los runners copian preservando el owner.
# ⛔ `[DEPS.8]` LA IMAGEN NO RESUELVE CON EL LOCK QUE PROBAMOS, Y ESO YA TIRÓ PRODUCCIÓN.
#
# `npm ci` acá corre contra el `package-lock.json` que GENERA webpack, no contra el del repo.
# Ese lock sólo conoce lo que el grafo de imports alcanzó, así que un paquete que nadie importa
# directo lo resuelve la restricción de cualquier transitivo — y puede quedar en otra versión
# que la del árbol probado.
#
# Medido el 2026-10-30 en la imagen de `0bb5273c3`: `@redis/client` quedó en **5.12.1** (lo pide
# `@keyv/redis@5.1.6`) mientras `redis`, `@redis/bloom`, `@redis/json`, `@redis/search` y
# `@redis/time-series` quedaban en **6.3.1**. Los subpaquetes 6.x cargan internos de
# `@redis/client` de SU MISMA versión, así que la API murió en el arranque con
# `Cannot find module '@redis/client/dist/lib/commands/reply-utils'` → CrashLoopBackOff, DOS
# despliegues seguidos. En el árbol del repo npm anida la 5.12.1 bajo `@keyv/redis` y hoistea
# la 6.3.1; en el lock generado ganó la de abajo.
#
# ⚠️ Un `import` explícito NO lo arregla: mete el paquete en el grafo, pero la VERSIÓN la sigue
#    eligiendo npm. Se probó en `0bb5273c3` y volvió a salir 5.12.1.
#
# ⭐ Por eso el pin se lee del `package.json` RAÍZ, que es el que declara lo que probamos
#    (`@redis/client: ^6.3.1`). Hardcodear la versión acá envejecería en silencio el día que
#    alguien suba redis.
RUN --mount=type=cache,id=trade-npm,target=/root/.npm \
    npm ci --omit=dev --ignore-scripts --prefer-offline && \
    PIN_REDIS_CLIENT="$(node -p "require('./package.raiz.json').dependencies['@redis/client'] || ''")" && \
    if [ -n "$PIN_REDIS_CLIENT" ]; then \
      echo "[DEPS.8] fijando @redis/client@$PIN_REDIS_CLIENT (el lock generado lo había dejado en $(node -p "try{require('@redis/client/package.json').version}catch(e){'ausente'}"))" && \
      npm install --omit=dev --ignore-scripts --prefer-offline --no-save "@redis/client@$PIN_REDIS_CLIENT"; \
    fi && \
    node -e "const c=require('@redis/client/package.json').version, s=require('@redis/search/package.json').version; if (c.split('.')[0] !== s.split('.')[0]) { console.error('[DEPS.8] ⛔ @redis/client '+c+' y @redis/search '+s+' son de majors distintos: la API no arrancaría. Build detenido.'); process.exit(1) } console.log('[DEPS.8] ✓ @redis/client '+c+' alineado con @redis/search '+s)" && \
    rm -f ./package.raiz.json && \
    chown -R node:node /app/node_modules

# `[NX.10.1]` El candado corre ACÁ, no en los runners. `prod-deps` es sólo fuente de un
# `COPY --from`: sus capas NUNCA se exportan a una imagen, así que el candado sale gratis del
# `exporting`. En una etapa final, en cambio, un `RUN` después del `COPY` de node_modules obliga
# a BuildKit a snapshotear y diffear un filesystem con ~60k archivos recién copiados para
# materializar esa capa — trabajo que NO aparece en el renglón del `RUN` sino en `exporting`.
#
# Las dos líneas van DESPUÉS del `npm ci` a propósito: `main.js` cambia en cada build, y copiarlo
# antes invalidaría la instalación entera en cada deploy.
#
# `[NX.8]` El segundo candado mira el MISMO artefacto buscando otra cosa: un spread de
# iterable emitido como `[].concat(`, que en runtime deja el Set/MapIterator adentro del
# array y burla cualquier guard `.length`. Son SIETE incidentes en `GOTCHAS.md`, todos con
# el build en verde. Acá es donde más vale: éste es exactamente el bundle que va a prod,
# no uno parecido compilado en otra máquina.
COPY --from=build-api /app/dist/apps/api/main.js ./main.js
COPY scripts/check-bundle-externals.js ./check-bundle-externals.js
COPY scripts/check-bundle-downlevel.js ./check-bundle-downlevel.js
RUN node ./check-bundle-externals.js ./main.js /app/node_modules \
 && node ./check-bundle-downlevel.js ./main.js \
 && rm -f ./main.js ./check-bundle-externals.js ./check-bundle-downlevel.js


# ═══ 5. Los tiempos de ejecución, en rama para compartir lo caro ═════════════════════════════
# Cache mounts de apt: BuildKit preserva /var/cache/apt y /var/lib/apt entre builds.
# ⛔ NO borrar `/var/lib/apt/lists` con `rm -rf` teniendo el cache mount activo — el mount ya
# queda fuera de la capa final. `docker-clean` se borra para que apt no auto-elimine del caché.
# (Los tres Dockerfiles viejos de worker/portal/vendor NO tenían estos mounts: cada build
# re-descargaba chromium, ~230 MB de closure, dos veces por release.)

FROM node:22-bookworm-slim AS rt-base
# ⛔ `[OPS.CI.6]` 2026-12-05 — el `: piso-comun-v1` NO hace nada dentro del contenedor (`:` es el
# no-op de sh). Está para cambiar el TEXTO del `RUN`, y con él la llave de caché de esta etapa y
# la de las dos que salen de ella (`rt-chromium`, `rt-nginx`).
# ── Por qué hizo falta, medido el 2026-12-05 sobre las imágenes publicadas de `0878998be` ──
# `api` y `worker` compartían **5 capas de 17 y 11**: las cinco de `node:22-bookworm-slim` y nada
# más. Pero `api` de hoy compartía **10 de 17** con `api` del despliegue anterior, y `worker` **8
# de 11** con el suyo. O sea que la caché SÍ acertaba — cada trabajo acertaba **la suya**. La
# corrida fría que estrenó la caché del registro fabricó CUATRO blobs distintos para el mismo
# `rt-chromium`, y desde entonces cada trabajo volvía a encontrar el propio: `cache-from` lista
# las cuatro referencias, las cuatro traen un registro válido para esa llave, y el linaje nunca
# converge solo. La suposición de `[OPS.CI.4]` («en la corrida siguiente los cuatro importan de la
# misma caché») era falsa, y por eso la compuerta `compartidas` llevaba días en rojo sin que el
# número se moviera.
# ⭐ Cambiar la llave invalida los cuatro registros viejos de un saque: la ÚNICA caché que puede
# contestar esta etapa pasa a ser `:piso`, que el trabajo `comun` escribe una sola vez por corrida
# (ver `.github/workflows/imagenes.yml`). Desde ahí los cuatro apuntan al MISMO blob.
# ⚠️ Si algún día hay que volver a forzar la convergencia, se sube el número (`v2`, `v3`…). No se
#    borra: el renglón es lo que explica por qué el `RUN` tiene un no-op adentro.
RUN --mount=type=cache,id=trade-apt-cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,id=trade-apt-lists,target=/var/lib/apt,sharing=locked \
    : piso-comun-v1 && \
    rm -f /etc/apt/apt.conf.d/docker-clean && \
    apt-get update && \
    apt-get install -y --no-install-recommends tzdata && \
    ln -sf /usr/share/zoneinfo/America/Mexico_City /etc/localtime
ENV TZ=America/Mexico_City

# ── chromium: lo comparten `api` y `worker` ──────────────────────────────────────────────────
# Cinco servicios usan Puppeteer (informes, anexo de venta, etiquetas…). `fonts-noto-color-emoji`
# porque sin él los PDF salen con cuadraditos.
FROM rt-base AS rt-chromium
RUN --mount=type=cache,id=trade-apt-cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,id=trade-apt-lists,target=/var/lib/apt,sharing=locked \
    apt-get update && \
    apt-get install -y --no-install-recommends \
        chromium \
        fonts-liberation \
        fonts-noto-color-emoji
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    PUPPETEER_SKIP_DOWNLOAD=true

# ── nginx para las dos apps estáticas (portal, vendedor) ─────────────────────────────────────
# nginx-light → ~30MB menos que nginx full. tini → PID 1 que reapea zombies y propaga SIGTERM.
# gettext → envsubst para inyectar $PORT en runtime.
# Permisos para nginx non-root: pid a /tmp, logs y cache/temp a `node`, y `sites-available`
# porque `start.sh` lo reescribe con envsubst.
FROM rt-base AS rt-nginx
RUN --mount=type=cache,id=trade-apt-cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,id=trade-apt-lists,target=/var/lib/apt,sharing=locked \
    apt-get update && \
    apt-get install -y --no-install-recommends nginx-light gettext-base tini && \
    sed -i 's|pid /run/nginx.pid;|pid /tmp/nginx.pid;|' /etc/nginx/nginx.conf && \
    sed -i '/^user /d' /etc/nginx/nginx.conf && \
    chown -R node:node /var/log/nginx /var/lib/nginx /usr/share/nginx/html /etc/nginx/sites-available && \
    ln -sf /dev/stdout /var/log/nginx/access.log && \
    ln -sf /dev/stderr /var/log/nginx/error.log
ENV PORT=10000
WORKDIR /app
RUN chown node:node /app

# ── `[OPS.CI.6]` EL PISO COMÚN, EN UN SOLO GRAFO ────────────────────────────────────────────
# Este destino no se despliega ni se publica: existe para que UN trabajo del CI construya las
# tres etapas que los cuatro servicios comparten (`rt-base` y sus dos hijas) dentro del MISMO
# grafo, y exporte su caché a una referencia única (`:piso`). Los cuatro trabajos de construcción
# la importan y así heredan el mismo blob, en vez de fabricar cada uno el suyo.
# ⭐ Es `FROM scratch` a propósito: no agrega ni una capa ni un byte de descarga. Los dos `COPY`
#    son sólo la forma de obligar a que las dos ramas entren al grafo; `/etc/os-release` pesa
#    unos cientos de bytes y nunca llega a una imagen de producción.
# ⛔ No lo borres creyendo que es un destino muerto: sin él, el trabajo `comun` no tiene qué
#    construir y la compartición vuelve a depender de la suerte de la caché.
FROM scratch AS rt-comun
COPY --from=rt-chromium /etc/os-release /piso/chromium
COPY --from=rt-nginx    /etc/os-release /piso/nginx


# ═══ 6a. runner-api — nginx (SPA + proxy) + node + chromium ══════════════════════════════════
FROM rt-chromium AS runner-api

# El nginx del api NO comparte `rt-nginx` a propósito: su config difiere en dos cosas medidas —
# conserva la directiva `user` y NO symlinkea los logs a stdout. Unificarlas mandaría el
# access.log de la app principal al log del contenedor (tope 20m×3 en el compose), que es una
# decisión de producto y no un efecto colateral de este refactor. Se deja como estaba.
RUN --mount=type=cache,id=trade-apt-cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,id=trade-apt-lists,target=/var/lib/apt,sharing=locked \
    apt-get update && \
    apt-get install -y --no-install-recommends nginx-light gettext-base tini && \
    sed -i 's|pid /run/nginx.pid;|pid /tmp/nginx.pid;|' /etc/nginx/nginx.conf && \
    chown -R node:node /var/log/nginx /var/lib/nginx /usr/share/nginx/html /etc/nginx/sites-available

WORKDIR /app
RUN chown node:node /app

# PORT lo escucha nginx (10000); API_PORT es interno de NestJS. NO deben coincidir.
ENV NODE_ENV=production \
    API_PORT=3333 \
    API_PREFIX=api \
    PORT=10000

# ⭐ `[OPS.CI.7]` `node_modules` va ANTES que el código, y no después. La llave de caché de un `COPY`
# incluye a sus capas de arriba: copiado después de `dist/apps/api` y `database`, que cambian en
# cada commit, el `COPY` se rehacía siempre y la capa de **702 MB** salía nueva en cada versión aunque
# las dependencias no hubieran cambiado (medido en `md` el 2026-12-08: distinta en cuatro versiones
# seguidas, con el `package.json` y el lock generados idénticos). Cada despliegue la bajaba entera de
# GHCR: ~3 min de los ~8 de un despliegue, ~20 veces al día. Aquí arriba su llave sólo depende del piso
# y del contenido de `node_modules`, así que la capa se reusa y `md` no la vuelve a bajar.
# SIN `--chown`: ya viene con owner `node` desde `prod-deps` (ver ese stage: 1m 30s medidos).
# ⚠️ Pensarlo dos veces antes de agregar un `RUN` después de esta línea: el diff de esa capa
# camina un filesystem con ~60k archivos recién copiados y el costo aparece en `exporting`.
COPY --from=prod-deps /app/node_modules ./node_modules
# `--chown=node:node` para que el usuario non-root pueda leerlo todo sin un `chown -R` post-copy
# (que duplicaría todos los inodos).
COPY --from=build-api  --chown=node:node /app/dist/apps/api ./dist/apps/api
COPY --from=build-api  --chown=node:node /app/database      ./database
# El bundle del SPA lo sirve SÓLO nginx. NestJS ya no usa ServeStaticModule (el fallback estático
# interceptaba todo request no-API y tiraba ENOENT con 404 JSON en Express 5).
COPY --from=build-api  --chown=node:node /app/dist/apps/view /usr/share/nginx/html

COPY --chown=node:node              nginx.conf /etc/nginx/sites-available/default
COPY --chown=node:node --chmod=755  start.sh   ./start.sh
COPY --chown=node:node --chmod=755  migrate.sh ./migrate.sh

# ── `[VL.11.C]` EL COMMIT SE HORNEA EN LA IMAGEN ─────────────────────────────────────────────
# Va acá a propósito, DESPUÉS de todos los COPY pesados: cambiar de commit invalida sólo estas
# dos capas de bytes, no las ~60k de `node_modules`.
# ⛔ Antes el commit viajaba SÓLO como prefijo de entorno en `deploy.sh recrear()`, así que
# cualquier `docker compose up` que no pasara por ahí dejaba `/api/health` diciendo `""`. Pasó
# DOS VECES el 2026-09-22, la segunda al levantar el túnel (`cloudflared` declara
# `depends_on: [api, portal, vendor]` y Compose recreó `api` sin la variable). Una imagen sabe de
# qué commit salió; preguntárselo al entorno era pedirle la verdad a quien la arranca.
ARG GIT_COMMIT_SHA=
ENV GIT_COMMIT_SHA=${GIT_COMMIT_SHA}

LABEL org.opencontainers.image.title="Trade Marketing" \
      org.opencontainers.image.description="Mega Dulces B2B + trade marketing platform" \
      org.opencontainers.image.licenses="UNLICENSED" \
      org.opencontainers.image.vendor="Mega Dulces" \
      org.opencontainers.image.revision="${GIT_COMMIT_SHA}"

EXPOSE 10000
# Sin HEALTHCHECK de Docker: el veredicto de despliegue lo da `deploy.sh` contra
# `/api/health` + el humo del login (`[VL.15.D]`, `[VL.16.D2]`).
STOPSIGNAL SIGTERM
# Non-root. UID 1000 viene en la imagen `node:*`. Defense-in-depth: si una RCE llega por la API
# o por nginx, el atacante no tiene root en el contenedor.
USER node
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "./start.sh"]


# ═══ 6b. runner-worker — el MISMO código, sin HTTP ═══════════════════════════════════════════
# `WORKER=true` (env del servicio) → `bootstrapWorker()` en main.ts: crons + cola pg-boss, sin
# HTTP/WS/nginx. Come de `build-api`, que es lo que mata la doble compilación.
FROM rt-chromium AS runner-worker
WORKDIR /app

ENV NODE_ENV=production

# SIN `--chown`: ya viene con owner `node` desde `prod-deps`. Va primero por `[OPS.CI.7]` (ver runner-api).
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build-api  --chown=node:node /app/dist/apps/api ./dist/apps/api
COPY --from=build-api  --chown=node:node /app/database      ./database

# El worker NO tiene endpoint de salud, así que acá el commit equivocado no lo ve nadie — razón
# de más para hornearlo.
ARG GIT_COMMIT_SHA=
ENV GIT_COMMIT_SHA=${GIT_COMMIT_SHA}
LABEL org.opencontainers.image.revision="${GIT_COMMIT_SHA}"

STOPSIGNAL SIGTERM
USER node
# El heap se capa por `NODE_OPTIONS` en el compose.
CMD ["node", "dist/apps/api/main.js"]


# ═══ 6c. runner-portal — Portal B2B (estático + proxy a la API) ══════════════════════════════
# nginx proxya /api y el WebSocket al backend vía $API_UPSTREAM → mismo origen para el browser,
# sin CORS. `API_UPSTREAM` va SIN default: si falta, `start.sh` aborta con mensaje claro en vez
# de un 502 silencioso.
FROM rt-nginx AS runner-portal
COPY --from=build-portal --chown=node:node /app/dist/apps/portal/browser /usr/share/nginx/html
COPY --chown=node:node             apps/portal/nginx.conf /etc/nginx/sites-available/default
COPY --chown=node:node --chmod=755 apps/portal/start.sh   ./start.sh

# `[CD.23]` El commit va ACÁ, en el runner, y DESPUÉS de los COPY — mismo criterio que
# `runner-api` (`[VL.11.C]`): cambiar de commit invalida dos capas de metadatos, no el bundle.
# Lo consume `start.sh`, que lo publica en `/assets/version.json`.
ARG GIT_COMMIT_SHA=
ARG GIT_COMMIT_ISO=
ENV GIT_COMMIT_SHA=${GIT_COMMIT_SHA} \
    GIT_COMMIT_ISO=${GIT_COMMIT_ISO}

LABEL org.opencontainers.image.title="Mega Dulces — Portal B2B" \
      org.opencontainers.image.vendor="Mega Dulces" \
      org.opencontainers.image.licenses="UNLICENSED" \
      org.opencontainers.image.revision="${GIT_COMMIT_SHA}"

EXPOSE 10000
STOPSIGNAL SIGTERM
USER node
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "./start.sh"]


# ═══ 6d. runner-vendor — App Vendedor (campo) ════════════════════════════════════════════════
FROM rt-nginx AS runner-vendor
COPY --from=build-vendor --chown=node:node /app/dist/apps/vendor/browser /usr/share/nginx/html
COPY --chown=node:node             apps/vendor/nginx.conf /etc/nginx/sites-available/default
COPY --chown=node:node --chmod=755 apps/vendor/start.sh   ./start.sh

# `[CD.23]` Ver `runner-portal`. Acá importa doble: el vendedor corre en campo, instalado como
# PWA, así que «qué build tiene este teléfono» es una pregunta de soporte, no de curiosidad.
ARG GIT_COMMIT_SHA=
ARG GIT_COMMIT_ISO=
ENV GIT_COMMIT_SHA=${GIT_COMMIT_SHA} \
    GIT_COMMIT_ISO=${GIT_COMMIT_ISO}

LABEL org.opencontainers.image.title="Mega Dulces — App Vendedor" \
      org.opencontainers.image.vendor="Mega Dulces" \
      org.opencontainers.image.licenses="UNLICENSED" \
      org.opencontainers.image.revision="${GIT_COMMIT_SHA}"

EXPOSE 10000
STOPSIGNAL SIGTERM
USER node
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "./start.sh"]
