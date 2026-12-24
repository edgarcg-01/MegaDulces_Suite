# Onboarding — Plataforma Mega Dulces

> De cero a API + frontend corriendo en tu máquina. Meta: **< 1 día**.
> Si algo de esta guía ya no coincide con la realidad, **corrígela en el mismo PR** — es responsabilidad de todos mantenerla viva.

---

## 0. Qué es esto (5 min de lectura)

Monorepo **Nx** con el backend (NestJS) y varios frontends (Angular) de la plataforma B2B / trade-marketing de Mega Dulces. Multi-tenant desde el origen (`tenant_id` + RLS de Postgres).

**Antes de escribir código, leé en este orden:**
1. [`CLAUDE.md`](CLAUDE.md) — contexto del proyecto, fases, reglas críticas. Se auto-carga en cada sesión de Claude Code.
2. [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — el mapa del sistema: apps, dominios, DBs, feeds, servicios externos.
3. [`docs/GLOSSARY.md`](docs/GLOSSARY.md) — términos de dominio y nombres internos (Thot/Horus/Maat, Kepler, fases…).
4. [`docs/ERP_KEPLER.md`](docs/ERP_KEPLER.md) — decode del ERP Kepler y el pipeline `kepler_ods` (si vas a tocar feeds/finanzas/compras).
5. [`docs/GOTCHAS.md`](docs/GOTCHAS.md) — trampas técnicas ya vividas (RLS, migraciones, permisos). **Antes de tocar DB o permisos.**
6. [`DESIGN.md`](DESIGN.md) — sistema de diseño. **Obligatorio antes de tocar UI.**
7. [`docs/IMPLEMENTACION/INDEX.md`](docs/IMPLEMENTACION/INDEX.md) — mapa de toda la documentación.
8. [`docs/IMPLEMENTACION/01_TRACKER_PROGRESO.md`](docs/IMPLEMENTACION/01_TRACKER_PROGRESO.md) — qué está hecho y qué falta.

---

## 1. Prerrequisitos

| Herramienta | Versión | Nota |
|---|---|---|
| **Node.js** | **22 LTS** — `.node-version` = `22.23.4` | Es el Node del CI (`node-version: 22` en los 3 workflows) y el de la imagen de prod (`node:22-bookworm-slim`). `engines` acepta también 24 porque hay laptops en 24, pero **lo único que se verifica corre en 22**. |
| **npm** | 10+ | Viene con Node 22. |
| **Docker Desktop** | reciente | Para el stack de DBs local (Postgres + pgvector + Redis). |
| **Git** | 2.40+ | |
| **VSCode + extensión Claude Code** | — | El flujo de trabajo del equipo es con Claude Code (ver §7). |

> **Windows**: usá **Git Bash** o **PowerShell**. Los scripts del repo corren en ambos, pero ojo con los gotchas de arranque de la API (§4).

---

## 2. Setup paso a paso

```bash
# 1. Clonar
git clone <repo-url> Trade_marketing
cd Trade_marketing

# 2. Instalar deps (usar ci, no install — respeta el lockfile)
#    PUPPETEER_SKIP_DOWNLOAD evita bajar Chrome (~120MB) que casi nunca se usa localmente.
PUPPETEER_SKIP_DOWNLOAD=true npm ci

# 3. Levantar las DBs locales (Postgres 5432 + pgvector 5433 + Redis 6379)
npm run dev:up

# 4. Crear tu .env desde el template MÍNIMO de dev (DBs locales ya configuradas)
cp .env.dev.example .env
#    Ya apunta a las DBs del Docker de arriba. Solo pegá las API keys que vayas a
#    usar (Anthropic, Cloudinary, etc.) — pedilas al lead por canal seguro; NO están
#    en el repo (§6). El API arranca igual sin ellas (se saltan esos flujos).
#    Para el env COMPLETO (prod/feeds/todos los servicios) está `.env.example`.

# 5. Correr migraciones (legacy + nueva DB multi-tenant) y seeds
npm run migrate:latest    # DB legacy
npm run migrate:new       # DB multi-tenant (postgres_platform)
npm run seed:new          # seeds baseline (tenant mega_dulces, roles, superoot)
npm run seed:testdata     # data de prueba comercial (brands/products/prices/customers/stock)
```

> Atajo: `npm run dev:bootstrap` hace up + ambas migraciones de un jalón.

> ⛔ **`migrate:new` sobre una base vacía NO llega al final** (2026-10-01): se detiene en la migración 88 (necesita el tenant, que crea la semilla `01`) y más adelante en la 435 —de las 975 que había ese día— (necesita `kepler_ods.*`, que crea la ingesta del ERP y no una migración). Hasta que se corrija este paso, la base de desarrollo se arma desde un dump **solo de estructura** de prod **o, sin acceso a prod, con el script de arranque** (2026-10-02): `npm run dev:bootstrap-vacia -- --url postgresql://postgres:postgres@127.0.0.1:PUERTO/BASE` (ver abajo). Ver [`docs/GOTCHAS.md` §75](docs/GOTCHAS.md).

> 🧪 **`npm run dev:bootstrap-vacia`** levanta una base desde cero completando lo que prod tiene por historia (las tablas de `kepler_ods.*` vacías desde el snapshot, perfiles, zonas, extensiones…) y **marca como aplicadas sin ejecutar** las ~70 migraciones que asertan sobre datos reales del ERP, dejándolas listadas en `public._dev_bootstrap_log`. **Esa base NO es prod**: sirve para probar un esquema (estructura, CHECK, RLS, permisos), **no** para medir nada del ERP. Se niega a correr si el host no es local, si el clúster tiene bases ajenas al stack, o si el clúster ya trae el `search_path` fijado por rol (**un clúster, una base**: las migraciones lo fijan por rol, o sea para todo el servidor — corré el stack en un Docker propio, no en el Postgres nativo de tu máquina).

> ⛔ **La «alternativa del lead» ya no existe.** Acá decía que se podía apuntar `DATABASE_URL_NEW` a `192.168.0.245:5432/postgres_platform`: ese espejo **no se usa desde el 2026-09-12** y hoy **ni conecta** (`3D000`), aunque `pg_database` lo siga listando. Si tu `.env` todavía lo trae, es exactamente la trampa que cierra [`GOTCHAS.md` §75](docs/GOTCHAS.md) — cambialo. El destino de desarrollo es el **Docker local**; la estructura real de prod sale del dump de arriba, **nunca** de apuntar el `.env` a prod.

---

## 3. Verificar que todo quedó bien

```bash
# Build de las 4 apps deployables (mismo comando que corre el CI)
npx nx run-many -t build -p api view portal vendor --configuration=production

# Regression suite (necesita la API arriba en :3334 — ver §4)
npm run regression
```

Si el build pasa, tu entorno está sano. La regression completa necesita la API corriendo + DBs sembradas.

---

## 4. Arrancar las apps

### Todo junto — `npm run dev` (recomendado)

```bash
npm run dev        # candado de destino + API (watch) + frontend `view`, atados
```

Levanta las dos piezas con `concurrently -k`: **si una muere, la otra también**. Eso cierra un
defecto medido el 2026-12-04 en la máquina del lead — el `nx serve view` llevaba **7½ horas**
sirviendo mientras la API local ya estaba caída, así que toda pantalla con datos respondía **502**
y nada lo avisaba.

⛔ **Antes de arrancar mira a dónde apunta tu `.env`, y se niega si no es local**
([`scripts/dev-destino.js`](scripts/dev-destino.js)). Imprime el **host** de cada URL de base o de
cola, nunca la URL — lleva usuario y contraseña. *Cifra: ese mismo día la API local sostuvo
**7 conexiones** a `192.168.0.222:5434` —prod VIVA— durante 80 minutos, con cuatro variables del
`.env` apuntando ahí.* No lee una lista fija de nombres: mira **todo** el `.env`, así que la
variable que se agregue mañana también queda cubierta. Su prueba negativa, con cinco casos:
`npm run check:dev-destino:self`.

Si de verdad necesitás arrancar contra un destino remoto, la salida existe y es ruidosa:
`PERMITIR_DEV_CONTRA_PROD=si npm run dev`. Está ahí para que nadie borre el candado del
`package.json` — usarla deja rastro en la terminal; borrarlo, no.

Cada pieza por separado, cuando necesitás sólo una:

### Backend (API NestJS)

```bash
npm run api        # nx serve api  (modo simple)
# o con hot-reload:
npm run api:dev    # build --watch + node --watch dist/apps/api/main.js
```

> ⚠️ **Gotcha Windows**: `nx serve api` a veces falla con `ENAMETOOLONG`. Si te pasa, corré:
> ```bash
> npx nx build api && node dist/apps/api/main.js
> ```
> Esa es la forma confiable de arrancar la API en Windows.

La API levanta en **`127.0.0.1:3334`** (`API_PORT`, default 3334 — ver `apps/api/src/main.ts`),
que es el mismo puerto al que apunta el proxy del front (`apps/view/proxy.conf.json`)
y el que asume la regression. Swagger en `/api`.

### Frontends (Angular)

```bash
npm run view       # app principal (dashboard/admin/comercial/logística/vendor/televenta)
nx serve portal    # portal B2B del cliente
nx serve vendor    # app del vendedor (mobile-first)
```

Las 4 apps deployables son: **`api`**, **`view`**, **`portal`**, **`vendor`**.

---

## 5. Estructura del repo

> ⚠️ **La ingesta NO corre en tu máquina ni en la de nadie del equipo.** Vive en el servidor
> Linux `md` (`192.168.0.222`) desde el 2026-09-11: los ~13 carriles que alimentan `kepler_ods`
> son contenedores declarados en `ops/vl/`. Si venís a tocar un importer, leé primero
> [`ops/README.md`](ops/README.md) — **editar un importer es un deploy a prod**, y el despliegue
> tiene su propio script (`ops/vl/deploy.sh`).

```
apps/
  api/         → backend NestJS (todos los módulos de negocio)
  view/        → frontend admin/operaciones + módulos /portal y /vendor embebidos
  portal/      → portal B2B standalone (deploy separado)
  vendor/      → app vendedor standalone (Capacitor → Android)
libs/          → código compartido (design-tokens, whatsapp, finance, trade, logistics, platform-core…)
database/
  migrations*/     → migraciones Knex (¡nunca borrar aplicadas! ver §6)
  seeds*/          → seeds
  importers/       → cargadores de data (Kepler, Wincaja, testdata…)
  scripts/         → utilerías one-off (cutover, backfills, sync)
  tests/           → smoke tests (test-newdb-*.js = DB directo · http-*.js = E2E vía API)
  run-all-tests.js → runner de la regression suite
docs/IMPLEMENTACION/ → tracker, ADRs, log de revisiones, specs por fase
ops/           → qué corre en el SERVIDOR de ingesta (md) — leer ops/README.md
  vl/          → compose, agenda del cron, despliegue (deploy.sh) y runbooks de la mudanza
  ingest/      → Dockerfile de la imagen de los carriles + healthcheck de entrega
```

---

## 6. Reglas críticas (leer SÍ o SÍ)

Estas reglas nacieron de errores ya vividos en el proyecto. Romperlas cuesta caro.
El catálogo completo de trampas técnicas (RLS, transacciones, migraciones, permisos, dinero, cron)
está en **[`docs/GOTCHAS.md`](docs/GOTCHAS.md) — léelo antes de tocar DB o permisos.**

### ⛔ Nunca sin autorización explícita del lead
- **No borrar tablas ni columnas** en ninguna DB.
- **No borrar archivos de migración ya aplicados** → Knex valida `knex_migrations` vs filesystem y entra en *crash loop* ("directory corrupt"). Ya nos pasó.
- **No tocar CORS ni credenciales** (decisión pendiente del lead).
- **No hacer `git push` directo a `main`** (ver §8).
- **No `git add -A`** — commiteá archivos explícitos. El entorno tiene threads concurrentes y `-A` arrastra basura ajena.

### 🔐 Secretos
- El `.env` real **nunca** se commitea. Solo `.env.example` (sin valores).
- Los secretos reales (API keys, connection strings de prod) los pedís al lead por un canal seguro — **no** por chat/commit.
- Si alguna vez expones una credencial, **avísale al lead y rótenla de inmediato** (hay un incidente abierto de creds de prod pendientes de rotar).

### ✅ Convenciones
- **Migraciones idempotentes**: `if (!(await knex.schema.hasColumn(...)))` antes de `addColumn`. Siempre.
- Tablas nuevas: **`tenant_id UUID NOT NULL` + audit fields + RLS forzado**.
- Naming **snake_case** en DB. URLs/DTOs/columnas nuevas en **inglés** (español solo para términos de dominio: `exhibicion`, `folio`).
- Usar `Logger` de NestJS, **nunca** `console.log` en código nuevo.
- TZ del backend: `America/Mexico_City`. En `@Cron`, **fijar `timeZone` MX** o corre 6h tarde.
- Queries a tablas con RLS: usar `TenantKnexService.run()` o devuelven **0 rows** silenciosamente.

---

## 7. Cómo trabajamos con Claude Code

El desarrollo de este proyecto se apoya fuerte en **Claude Code**. Puntos clave para el equipo:

- **`CLAUDE.md` es la memoria compartida** — se auto-carga en cada sesión. Si aprendés algo no obvio del dominio, va ahí (o en `docs/`), no en tu cabeza.
- **La primera vez, orientá a tu Claude:** decile *"Leé `docs/CLAUDE_ONBOARDING.md` y seguí el protocolo para entender el proyecto."* Eso lo guía a leer los docs correctos en orden y armar el modelo mental antes de tocar código.
- **La memoria personal de Claude (`~/.claude/memory/`) es local a tu máquina** — no se comparte entre devs. El conocimiento que debe verlo todo el equipo va a `docs/` o `CLAUDE.md`.
- **Actualizá el tracker al cerrar cualquier item**: `01_TRACKER_PROGRESO.md` (estado ⬜→🔨→🧪→🚀→✅) y `03_LOG_REVISIONES.md` (al cerrar sprint). Es mandatorio, no opcional.
- **Decisiones técnicas relevantes → un ADR** en `02_DECISIONES_ARQUITECTURA.md`.

---

## 8. Flujo de Git (equipo de 4)

> ⭐ **SE TRABAJA SOBRE `main`.** Decisión de Edgar, 2026-10-08: commiteás y empujás a `main`, sin
> rama por feature. **Esta sección decía lo contrario** («el push directo a `main` ya no aplica») y
> quedó al revés. Las razones y lo que las motivó están en [`CLAUDE.md`](CLAUDE.md) arriba de todo.
>
> ⛔ **Una rama sólo se justifica si el trabajo no puede entrar a `main` a medias.** Si la abrís: va
> contra `main`, **nunca apilada sobre otra rama** (§8.0b explica por qué: un PR contra otra rama
> **no corre CI**), y se borra al mergear.

### 8.0 Lo primero, una sola vez por máquina

```bash
npm run hooks:install
```

Apunta git a `.githooks/`, que trae **tres** compuertas — y sin este comando **ninguna corre**:

| Hook | Qué hace |
| --- | --- |
| `pre-commit` | **(1)** Marcador de conflicto sin resolver → **bloquea** (94 ms sobre lo staged). Ya entró al repo una vez y rompió el build: `fix([RA-PRO.60-62]): resolver marcador de conflicto en compras.service`. **(2)** Escaneo de secretos con **gitleaks**. Existe desde el 2026-07-24, se escribió *después de una fuga de credenciales de prod al repo* — y nació «opt-in», mencionado sólo en el CHANGELOG. Medido el 2026-09-30: `core.hooksPath` estaba **sin configurar**, o sea que llevaba **dos meses sin correr para nadie**. |
| `pre-push` | Corre 13 gates estáticos sobre **tus** archivos (en paralelo). No te frena con la deuda preexistente del repo: te la informa aparte. ⛔ **Acá decía que «bloquea el push directo a `main`» y era FALSO** — medido el 2026-10-08: la palabra `main` no aparece ni una vez en `.githooks/pre-push`, y los pushes directos pasan. Hoy además sería al revés de la regla. |
| `post-checkout` | Avisa cuando **cambiaste la rama de un árbol compartido** y cuando tu línea lleva >20 commits sin sincronizar. No bloquea: corre después del hecho. Ver §8.1. |

⛔ **Acá decía que «hoy `main` no tiene protección del lado de GitHub» y es FALSO desde el
2026-10-02.** Medido el 2026-10-08, `main` exige `Build & typecheck (affected)` + `Secret scan
(gitleaks)`, y bloquea force-push, borrado e historia no lineal. ⚠️ Pero **`enforce_admins` está en
`false`**, así que el admin las saltea y nadie más: de los últimos 40 commits, **30 son pushes
directos de Edgar y cero de los otros cuatro**, que entran 100% por PR. O sea que "se trabaja sobre
`main`" hoy es cierto para **una** persona; para que valga para el equipo hay que decidir qué pasa
con esos checks.

⭐ **Lo que de verdad separa un commit roto de producción NO es ninguna de esas dos cosas: es
`ci-green`.** El job `sellar` sólo mueve esa rama marcadora si `build` + `secret-scan` pasan, y
`ops/prod/auto-deploy.sh` se niega a desplegar un commit que el sello no bendijo. `main` puede
ponerse roja — lo rojo no llega a prod, pero tampoco llega nada más hasta que la arregles.

> `npm run hooks:check` te dice si quedó activo · `npm run hooks:uninstall` lo desactiva.
> El escape de emergencia es `git push --no-verify`, y deja rastro: el CI lo va a marcar igual.

---

1. **Trabajás sobre `main`.** `git switch main && git pull --rebase` antes de empezar.
   ⭐ Eso **no** significa todos sobre el mismo checkout: **una sesión, un worktree**
   (`git worktree add -B <tema> /c/tmp/<tema> origin/main`). Trabajar todos sobre la misma rama y
   trabajar todos sobre el mismo *árbol* son cosas distintas, y la segunda es la que rompe:
   medido el 2026-10-08, el checkout compartido quedó divergido y **nadie podía ni traer ni
   empujar**, y un rebase falló dos veces porque otra sesión escribía mientras tanto.
2. **Commits** con la convención del tracker: `feat([RA.11]): descripción` — el código entre brackets viene del tracker.
3. **Empujás a `main`.** El `pre-push` corre tus 13 gates antes de dejarte. Si algo sale rojo, es
   **tuyo** (la deuda ajena se informa aparte y no frena).
4. **Antes de empujar, aplicá el protocolo de §8.0b.** Sigue valiendo entero: fundir `origin/main`
   y volver a probar, las reglas de migraciones, y declarar los cambios de comportamiento. Con
   push directo importa **más**, no menos: ya no hay un PR donde el CI corra antes de que entre.
5. **Una rama sólo si el trabajo no puede entrar a `main` a medias.** Va contra `main`, **nunca
   apilada sobre otra** (§8.0b dice por qué: un PR contra otra rama **no corre CI**), y se borra al
   mergear — `delete_branch_on_merge` está prendido. ⚠️ Hay un barredor semanal
   ([`.github/workflows/ramas-abandonadas.yml`](.github/workflows/ramas-abandonadas.yml)) que borra
   lo que lleva 30 días sin PR abierto; si aparcás algo a propósito, anotalo en
   [`.github/ramas-protegidas.txt`](.github/ramas-protegidas.txt) o lo perdés.
6. ⛔ **Acá decía «al menos 1 review de otro dev» y describe algo que no ocurre.**
   `required_approving_review_count` es **ninguna** y 1 de los últimos 25 PRs mergeados tuvo
   reseña. Se deja escrito porque una línea que describe un proceso inexistente se cita para dar
   por revisado lo que nadie miró. Si se quiere revisión de verdad, se prende en la protección.
7. ⛔ **Y decía «mergear a `main` despliega a producción en ≤5 min»: FALSO desde `[CD.22]`.** El
   vigía ya no mira `main` sino **`prod-release`**, que mueve una persona con
   `sh ops/prod/soltar.sh`. Empujar a `main` **no** despliega: deja el commit sellado y listo para
   soltar. Detalle en [`ops/prod/RUNBOOK-despliegue.md`](ops/prod/RUNBOOK-despliegue.md) §0.1.

---

### 8.0b Antes de pedir revisión — el protocolo previo al PR

> **Origen:** feedback de Edgar en #304 y #305 (2026-10-08), lo que valoró en #336 (2026-10-09), el rojo del CI de #346 (2026-10-09) y lo que costó llevar #349/#350/#351 (etiquetas) a verde (2026-10-10, puntos 8–13) y la barra compacta de Cambios de precio (2026-10-14, puntos 14–17) y la auditoría de diseño del PM sobre el verificador de precios más lo que costó llevar VAC a verde (2026-10-14, puntos 18–25) y el ciclo de PRV.2/MS.DICTADO (2026-10-16, puntos 32–33). Cada punto es algo que **ya costó** o que **sí se valoró**: se midió al mergear, no es teoría. La plantilla del PR trae las mismas casillas; esta sección dice **por qué** y **cómo**.

**1. El PR apunta a `main`. Siempre. No se apilan PR sobre ramas de feature.**
- **Por qué:** el CI sólo corre con `pull_request: branches: [main]`. Un PR apuntado a otra rama **nunca se compila**: #305 llegó con 411 líneas que ningún compilador había visto. Y **re-apuntar la base no dispara el CI** (GitHub corre con `opened`/`synchronize`; cambiar la base no es ninguno): lo dispara un *push*.
- **Y el squash rompe la cadena:** el PR #1 entra aplastado, con un SHA que no coincide con ninguno de sus parches, así que `git rebase origin/main` del PR #2 **re-aplica y choca** con los commits del #1. Hubo que trasplantar por cherry-pick.
- **Cómo:** si el sprint B depende del A, **espera a que A se fusione** y abre B contra `main`. Si ya hay una cadena: rama nueva desde `origin/main` + `git cherry-pick` de **tus** commits (`git log --oneline pAnterior..pTuyo`), y **empuja** para que corra el CI.

**2. La rama va al día con `main` — y se vuelve a probar después.**
- **Por qué:** #304 llevaba 14 commits de atraso: su CI verde describía **un `main` que ya no existía**. GitHub aprueba la rama contra el `main` de hace un rato y mergea contra el de ahora, **sin recompilar el resultado**; `main` se rompió dos veces el 2026-10-08 exactamente así.
- **Cómo:** al final, `git fetch origin && git merge origin/main` (o rebase), y **vuelve a correr** build + tests de lo afectado. Si hubo conflicto en `database/run-all-tests.js`, compara **conjuntos**, no conteos.

**3. Migraciones: sin colisión de marca, y jamás renombrar una aplicada.**
- **Por qué:** tres de mis migraciones usaron marcas contiguas a las de `main`; otro PR tomó `…330000` mientras el mío estaba abierto y Edgar tuvo que renombrar la mía. **Renombrar una migración ya aplicada** deja `knex_migrations` apuntando a un archivo que no existe → *«migration directory is corrupt»*, que ya frenó el aplicador dos veces. `main` lleva cinco colisiones de marca de un solo día, **todas aplicadas y por tanto irreparables**.
- **Cómo:**
  - Corre `npm run check:mig-colisiones` **al abrir el PR y otra vez justo antes del merge** (vive en `Lint & test`, que **no es obligatoria**: nadie lo hace por ti). Necesita `PROD_DB_URL` en tu `.env` (sólo hace `SELECT` del ledger): **sin ella no se pone verde a propósito** —no puede distinguir una migración recién escrita de una ya aplicada, y recomendaría justo el renombre que rompe prod—. Sin la URL usa `npm run check:mig-colisiones -- --solo-git`: es un análisis **parcial**, y así hay que reportarlo en el PR («sin ledger de prod»), no como verde.
  - La marca es la **hora real de creación** (`AAAAMMDDHHMMSS`), no «la siguiente del hueco».
  - Si hay colisión y la otra **ya se aplicó**, la tuya cambia **antes** de aplicarse; si la tuya también se aplicó, **no la renombres**: avisa al lead.
  - Una migración **aditiva que el código nuevo lee** va **antes** del código; una que cambia lo que el código viejo lee, con él o después. Dilo en el PR.

**4. Declara lo que cambia para quien ya usa la función.**
- Qué comportamiento cambia, **para quién** y qué se rompe (p. ej. «poner en espera ahora exige motivo: una integración por API sin `pause_reason` recibe 400»), y **lo que el PR NO incluye**. Es lo que Edgar valoró de #304: *«casi nunca se dice»*.

**5. Pruebas con evidencia.** Pega lo que corriste y el resultado (conteos, no «pasa»); si es una compuerta o una defensa, la **prueba negativa** (rómpela a propósito y muestra el rojo).

**6. Si cambias un tipo compartido (`libs/contracts`), recorre TODOS sus consumidores — y no escribas «compila» sin haberlo medido.**
- **Por qué:** #346 (MSH.2) volvió `priority` nullable en el contrato (`SdPriority | null`) y tres plantillas de `apps/view` indexaban `PRIORITY_LABEL[t.priority]` → **`TS2538: Type 'null' cannot be used as an index type`**, que tiró `Build & typecheck`. `nx test view` pasó **2657 verdes** porque **vitest no tipa las plantillas Angular**; y el PR decía «la app compila», cosa que nadie había medido. Un test verde no es una compilación.
- **Cómo:** `git grep` del campo cambiado en `apps/*` y `libs/*` **incluidas las plantillas** (`{{ x[campo] }}`, `[attr.data-p]`, `@if`); estrechar el tipo con `@if (campo) {…}` en vez de indexar a ciegas. En el PR di la evidencia real: o pegas el build, o dices «lo compila el CI» (si no se compila en local, que es la regla de sesión), y **no pides revisión con `Build & typecheck` en rojo**.

**7. Lo que Edgar valoró en #336 — mantenerlo en los PR de seguridad y de base de datos.**
- Las pruebas **intentan violar la defensa y esperan el error exacto** (`ERRCODE 23514`), no sólo el camino feliz; y cada defensa se prueba **apagándola** una por una.
- Si el PR es **más estricto que el plan**, dilo (aquí: se prohibió también el sentido inverso, normal → confidencial).
- Los triggers y funciones multi-tenant **filtran por `tenant_id`** en el `SELECT` que hacen (ahí es donde se rompen en silencio).
- Declara qué RLS tienen las tablas que tocas y **verifícalo contra producción** (`relrowsecurity` y `relforcerowsecurity`), en vez de suponerlo; y mide que la marca de tiempo de la migración no solape con `main`, los PR abiertos y lo ya aplicado.

**8. Corre a mano lo que SÓLO corre en CI.** Hasta el 2026-10-13 el `pre-push` (`scripts/gate-push.js`) **no** corría el `Boundary type gate` (`scripts/lint-boundary-gate.js`) y el CI sí: #350 y #351 llegaron a `Lint & test` con 12 y 4 violaciones (`any`, métodos de controller sin tipo de retorno, `trx: any`) y quedaron en rojo hasta arreglarlas. Si tu diff toca un `*.controller.ts` o `*.service.ts`, corre `node scripts/lint-boundary-gate.js` **con tu trabajo ya commiteado** (en mitad de una fusión sin commitear el gate ve también los archivos ajenos que trae `main` y da falsos rojos; me pasó con 9 violaciones que no eran mías). **Desde `[ETQ.GATE]` (2026-10-13) el `pre-push` ya lo corre** —sólo sobre las líneas que tu rama escribió, y sólo bloquea lo que viaja en ese push—, así que en una máquina con `npm run hooks:install` ya no hace falta correrlo a mano. **La regla general no cambia: antes de empujar, mira qué pasos tiene `ci.yml` que el `pre-push` no tiene, y corre esos** (hoy: build/typecheck, tests y los gates caros de Nx).

**9. Prueba el directorio ENTERO del módulo que tocaste, no un filtro por nombre.** Cambié la firma de `addBulk` y corrí sólo la prueba del componente: `etiqueta-hoja.spec.ts` comprobaba **como texto** esa firma y el CI lo atrapó. `nx test view -- modules/tienda`, no `-- tienda-cambios-precio`.

**10. Después de fusionar `main`, busca lo que tu PR y lo recién entrado hacen por duplicado — aunque git no marque conflicto.** `agruparPorCodigo` quedó en dos archivos distintos (la app, en #349; `libs/contracts`, en #350) y la fusión fue limpia. Dos copias de una regla es justo lo que `libs/contracts` existe para evitar: compara los cuerpos, deja una y reexporta la otra, y que las pruebas de ambas sigan pasando contra la que quedó.

**11. Entre PR abiertos también hay conflictos — compruébalo, no lo recuerdes.** Dos PR limpios contra `main` pueden chocar entre sí: `git merge-tree --write-tree origin/<ramaA> origin/<ramaB>`. Escribí en una descripción que #350 y #351 «no tocan los mismos archivos» y era falso (chocan en `commercial-labels.service.ts`). Declara el orden de fusión y el conflicto que le queda al segundo.

**12. Cada cifra y cada afirmación de la descripción se verifica contra el diff.** «55 pruebas nuevas» con un desglose que sumaba 64; «0 commits de atraso» después de que `main` avanzó; «ya compila» sin haber compilado. Tras el último push, **relee la descripción** buscando lo que cambió: conteos, atraso contra `main`, y toda función que se haya quitado (una descripción que sigue prometiendo una descarga que ya no existe es una afirmación falsa).

**13. Una mutación que no se aplicó parece una prueba que pasa.** Con archivos CRLF, `str.replace` de Python puede no cambiar nada y la prueba «sobrevive» sin haber probado. La mutación **afirma que el reemplazo ocurrió** (`assert a in s`) antes de correr la prueba, y se restaura el archivo y se vuelve a correr en verde.

**14. Antes de tocar un archivo de frontend: carga la skill `diseno` y MIDE la pantalla — y vuelve a medirla al terminar.** En «Cambios de precio» (ETQ-CAMBIOS.10) escribí a mano un resumen de cuatro cifras en una línea; la skill dice que re-estilar a mano lo que ya existe es el antipatrón #1, y la cargué **después** de editar. El auditor lo confirmó: mi versión agregó una falla nueva (`Q.1 answer-first`) que `main` no tenía. Orden: (1) skill `diseno` y el inventario de `shared/components`; (2) `npm run check:pantalla -- <módulo>` **antes** de editar y guarda la lista; (3) edita; (4) vuelve a correrlo: **ninguna falla nueva** (que 247 pantallas ya fallen algo no es excusa para sumar una más).

**15. Si una pieza compartida no tiene la variante que necesitas, extiéndela de forma ADITIVA — no la reimplementes en la pantalla.** `app-metric-strip` no tenía una versión compacta, así que ganó `density="compact"`, con el default sin cambio para las otras 96 pantallas que lo usan. Tres pruebas lo sostienen: *el default no cambia nada*, *la variante marca el contenedor* y *compactar no pierde ninguna métrica ni su nota* (ahorrar espacio no es quitar información). Después se rompe a propósito cada pieza (el consumidor deja de pedir la variante; el componente ignora la opción) y se verifica el rojo.

**16. Scripts de edición: a un archivo, nunca `node -e "…"` con texto de documentación.** El shell expande los acentos graves: mi `CHANGELOG` salió con «Para eso  gana » (los nombres `app-metric-strip` y `density="compact"` se ejecutaron como comandos y desaparecieron) y hubo que corregirlo. Escribe el script con la herramienta de archivos y córrelo con `node ruta/script.js`. Y **no se invoca Python** (regla de `CLAUDE.md`: deja procesos huérfanos). Tras editar, lee el diff buscando huecos como ese.

**17. Lo que no pudiste ver, se declara — con lo primero que probablemente haya que ajustar.** La regla del proyecto prohíbe levantar la app en local, así que un cambio de CSS/maquetación llega **sin validación visual**. En el PR di (a) que no se vio, (b) qué se midió en su lugar (auditor, pruebas, gates) y (c) qué es lo más probable de ajustar (aquí: el margen entre filas y cómo bajan los controles en pantalla angosta). Un «se ve bien» que nadie vio es una afirmación falsa (punto 12).
**Observaciones de la auditoría de diseño del PM sobre el verificador de precios (2026-10-14) y lo que costó el ciclo VAC — puntos 18–25, más 30–31 (el incidente de arranque de #414; el 26–29 los agrega #417).** Los 18–22 salen del feedback del PM (una auditoría de diseño sobre `/tienda/verificador`), con su origen; los 23–25 salen de lo que costó llevar esa rama a verde. ⚠️ La numeración puede chocar con la de otros PR abiertos que también agregan puntos (#406, #407): quien entre segundo la renumera.

**18. Antes de dar brillo a un bloque de precios, comprueba que la escalera de precios es COHERENTE.** *Origen: hallazgo 1 de la auditoría.* Un mayoreo o un «ahorro» que, por unidad, resulta peor que otra opción visible en la misma pantalla (aquí: a partir de 3 piezas, comprar suelto a mayoreo sale más barato que el paquete o la caja) vuelve visible una oferta que no conviene, y **mejorar su presentación amplifica el defecto**. No es un hallazgo de pantalla: no se esconde ni se «arregla» con UI. **Cómo:** calcula el precio por unidad base de cada presentación y comprueba que no sube al comprar más; si no, **decláralo en el PR** con su dueño (Precios/Comercial) y con el conteo de SKUs afectados **o «no medido»**, y no cambies el aspecto de lo que contradice.

**19. Una cifra se compara siempre en la MISMA unidad: no pegues un total a un porcentaje unitario, ni dos mínimos en unidades distintas.** *Origen: hallazgos 2 y 3.* «Te ahorras $16.77 (6.5% menos c/u)» pegaba el ahorro de 3 piezas a un descuento por pieza y se leía como si el % aplicara al total; «3 piezas» y «12 paquetes» (144 piezas, 48× de distancia) compartían recuadro. **Cómo:** la cifra principal va **por unidad**, el total de apoyo; cada umbral es un bloque con su mínimo dicho también en la unidad base. La equivalencia se calcula **una vez, en el servidor**, no en cada pantalla.

**20. Un dato que se calcula, se manda y nunca se pinta es un hallazgo.** *Origen: hallazgo 2.* `ahorro_por_unidad` se calculaba en el backend, viajaba en el contrato y en el codec offline y tenía **cero** referencias en la pantalla. **Cómo:** al tocar un contrato, `git grep` de cada campo en las plantillas; el que no tiene consumidor se pinta o se retira, no se deja viajando.

**21. Diseña para la distancia real de uso y para la carga de decisión — y si negocio decide otra jerarquía, se documenta, no se resuelve en silencio.** *Origen: hallazgo 4 y la decisión de 0Sistemas.* Un kiosco se lee a 1–2 m: la unidad en versalitas chicas y atenuadas deja una cifra «sin unidad», y cinco precios a la vez con dos cifras héroe compiten. La auditoría pedía una sola cifra héroe; **0Sistemas decidió que el mayoreo manda**. Cuando la decisión choca con el sistema (aquí, `--action` fuera de CTA/foco), el conflicto se **expone**, decide el dueño, y la excepción queda **acotada y escrita en DESIGN** con su razón — no se aplica en silencio ni se extiende a otras pantallas.

**22. Una maqueta o una auditoría NO es una medición: reproduce sus cifras con el dato real antes de llevárselas a otro.** Las cifras del hallazgo 1 salían de **mi mockup**, no del SKU real. Antes de llevar un hallazgo a un dueño (Precios), reprodúcelo con el dato de prod o dilo: «sale de un mockup, no medido». **Y en la documentación del cierre, relee cada afirmación contra lo que mediste**: en este ciclo corregí dos que no podía sostener (un conteo de pruebas «de partida» y un vínculo con una sección que no había leído).

**23. Si cambias CÓMO falla una API, recorre a sus consumidores y prueba cada camino de fallo.** *Origen: VAC.L3.* `200 {ok:false, error}` ante un fallo de la base **filtraba el mensaje de Postgres y el kiosco lo pintaba como «producto no encontrado» sin mirar su respaldo**. Pasar a un 503 con código estable sólo es correcto si el consumidor lo trata como «el servidor falló»: se comprobó y se dejó una prueba. **Cero filas por un defecto es indistinguible de cero filas por desuso** (error ≠ vacío): descarta el defecto antes de culpar a la gente.

**24. No corras `npm run check` en local: incluye `nx build api` y la compuerta `boot`, que intenta LEVANTAR el API.** Va contra la regla de no compilar ni levantar el backend. En #414 murió al cargar `pdf-lib` (dependencia ausente del `node_modules` compartido) antes de abrir conexiones: fue suerte, **y además esa muerte tapó justo lo que `boot` existe para ver** (ver 30 y 31). **Para validar sin compilar:** las compuertas sueltas (`check:templates`, `check:templates-types`, `check:estilos`, `check:motion`, `check:teclado`, `check:tokens`, `check:pantalla -- <módulo>`, `node scripts/lint-boundary-gate.js`), los **tipos de la API con `npx tsgo -p tsconfig.ts7.json`** (sólo chequea, no genera), `npx vitest run` dentro de `apps/view` y `apps/api` (`NX_DAEMON=false`) y `npx eslint <archivos>`. Al terminar, `npx nx daemon --stop`. Si una compuerta sale roja, **averigua si es tuya** (cruza sus archivos con `git diff --name-only origin/main`) antes de decir que lo es o que no.

**25. Un candado nuevo se MUTA, y una compuerta «ratchet» se corre antes de dar por buena una propiedad propia.** Todos los candados de este ciclo se probaron rompiendo a propósito lo que vigilan (4 de 4, cada vez); un test que pasa **a la primera** puede estar mirando otra cosa. Y `check:estilos` cuenta `font-size: var(--vf-…)` como literal (sólo exime `var(--fs-…)`): una propiedad propia para bajar un tamaño **subía el tope**; el token de la escala lo evitó.

**Lo que dejó el ciclo ETQ-CAMBIOS.11 (columnas del PDF de Compras) — puntos 26–29.** Se aplicaron además al propio PR los puntos 19, 20 y 23 de la auditoría del PM: salieron tres cambios de código **después** de dar el PR por terminado, así que conviene **recorrer los puntos 18–25 contra tu diff ANTES de abrirlo**, no después. ⚠️ Numeración sujeta a renumeración si otro PR abierto agrega puntos.

**26. Un dato que el ERP no guarda no se «deriva»: se pregunta de dónde sale y, si no hay, se EMPIEZA a guardar — declarando que arranca vacío.** *Origen: «costo anterior» del PDF de Compras.* Kepler sólo tiene el costo de hoy (`kdii.c77/c78/c79`); no existe su historia en ninguna tabla. En vez de inventarlo, se guardó una foto diaria propia (una fila **sólo cuando cambia**) y la pantalla dice desde qué día existe. **Cómo:** (a) la tabla es de historia/snapshot, que es de las pocas permitidas por la regla de cero importers; (b) lleva latido y umbral en `CRON_JOBS` (sin umbral el sensor da verde incondicional); (c) lo anterior a la primera foto es **«sin dato»**, nunca un cero.

**27. Una lectura OPCIONAL dentro de una transacción va en SAVEPOINT, y distingue error de vacío.** Postgres aborta **toda** la transacción cuando falla una consulta: la historia del costo (que puede no existir si la migración no se aplicó) tumbaba la lista de cambios entera. `trx.transaction(...)` crea el savepoint; la lista degrada y **avisa** (`costo_historial_error`), separado de «todavía no hay foto» (punto 23).

**28. Pruebas con base SIMULADA prueban la lógica, no el SQL — si no puedes ejecutar el SQL, entrégalo con su verificación de sólo lectura y dilo.** Aquí no había Docker, base local ni credencial de lectura de prod. Se entregó `database/scripts/verificar-cambios-compras.js` (sólo lee) que comprueba la tabla, la foto simulada y la **hipótesis que sostiene toda la pantalla** (que el rótulo de la unidad de la bitácora casa con el de la ficha, ≥ 90 %). Una hipótesis sin verificar se escribe en el PR como tal. Y cuando una decisión de dueño contradice tu recomendación (aquí: costos visibles a todo el que usa etiquetas), **se hace como lo pidió y queda escrita con su porqué**.

**29. Sumar columnas a una tabla existente cambia su CLASE de problema: corre `node scripts/check-dense-tables.js` antes de pushear.** La tabla de Cambios de precio pasó de 5 a 11 columnas y la compuerta `tablas densas` del `pre-push` la bloqueó: sin salida en estrecho es ilegible en un teléfono. Si las columnas son **campos de un registro**: `.dt-scope` en el contenedor, `.dt-stack` en la tabla y `data-label` + `role="cell"` en **cada** `<td>` (DESIGN_TABLES §6). Subir el umbral de la compuerta no es una salida.

**30. Si tocas un controlador, un provider o un constructor de Nest, lo que se puede romper es el ARRANQUE — y ni `nx build`, ni `vitest`, ni el CI lo ven.** *Origen: [VAC.FIX], 2026-10-15.* #414 tiró la API en producción (CrashLoopBackOff; `TypeError: Cannot read properties of undefined (reading 'constructor')` en `@nestjs/swagger`) con **los checks requeridos del CI en verde**: `kp.controller.ts` tipó un parámetro decorado con `VerificadorPrecioQuery`, que es a la vez el **esquema Zod (valor)** y su **tipo** (la convención de `libs/contracts`, inofensiva en todos lados menos ahí). `emitDecoratorMetadata` ve el valor homónimo y emite **el objeto Zod** en `design:paramtypes`; Swagger lo lee esperando una clase y muere al arrancar. **Reglas:** (a) un parámetro **decorado** (`@Query`, `@Body`, `@Param`…) **no se tipa con un nombre que también sea un valor**: alias local de sólo tipo (`type PrecioQuery = VerificadorPrecioQuery`); (b) al agregar un decorador o cambiar una firma inyectada, escribe una prueba que lea **la metadata que Nest/Swagger realmente leen** (`Reflect.getMetadata('design:paramtypes', Clase.prototype, 'metodo')`) y compruebe **primero que hay metadata** (sin `emitDecoratorMetadata` la lista sale vacía y pasaría sin medir nada) — el modelo es `kp.controller.spec.ts`; (c) **una prueba por regex sobre el texto fuente NO sustituye esto**: las dos que había fijaban el renglón que mataba el arranque y lo daban por bueno; (d) si no puedes demostrar el arranque, **escríbelo en el PR**: «arranque no verificado: toqué decoradores/inyección en X». Ningún job del CI levanta la API (deuda **VP.5**, `ci.yml`), así que el sustituto es la prueba de metadata, no confiar en el verde.

**31. Una compuerta roja por una causa ajena NO es «ajena»: para TU cambio es NO MEDIDA.** *Origen: #414.* Mi `npm run check` dio `boot` en rojo por `pdf-lib` ausente y lo clasifiqué en el PR como «roja y ajena a esta rama»; pero `boot` murió **al cargar el módulo, antes de que Nest construyera el grafo de inyección**, o sea que **no pudo ver el defecto que yo había introducido**. Clasificar una roja como ajena responde «¿la causé yo?» y deja sin responder la pregunta que importa: **«¿qué debía verificar esta compuerta sobre MI diff, y quién lo verificó?»**. **Cómo:** por cada compuerta roja o que no corrió, escribe en el PR qué cubría y **cómo lo cubriste a mano o que queda NO MEDIDO**; un rojo ajeno que tapa la única compuerta que miraba tu riesgo (arranque, RLS, migraciones) **frena el PR hasta que lo cubras**, no se anota al pie.

**32. Un script que edita archivos calcula el contenido nuevo ANTES de abrir el archivo para escribir — y después se mira `git diff --stat`.** Complementa el 16 (que dice *qué* herramienta usar). Un script de documentación mío hacía `open(ruta,'wb').write(f(contenido))`: el `open` en modo escritura **vacía el archivo antes de evaluar `f`**, así que cuando `f` falló (un ancla que no existía) el plan legal quedó en **0 bytes** en el árbol; sólo se salvó porque estaba en el índice. Lee, calcula, y **recién entonces** escribe (`const out = fn(texto); writeFileSync(ruta, out)`); si un ancla no aparece **exactamente una vez**, el script se detiene sin tocar nada. Y tras cualquier edición por script, `git diff --stat`: un archivo que perdió todas sus líneas —o 14 líneas en blanco ajenas, como me pasó con un `.replace(/\n\n\n+/g…)` que colapsó todo el CHANGELOG— se ve ahí al instante.

**33. Si la función manda contenido de personas a un proveedor externo, la regla de quién queda fuera va en el SERVIDOR.** El dictado de la Mesa de Servicio manda audio a Groq: lo que alguien cuenta en RH (una queja, un acoso) no debe viajar a un tercero sin que legal lo apruebe. La pantalla esconde el botón, pero **la pantalla es un cliente entre varios**: el servidor rechaza (403) y también sin área (400/404, *fail-closed*). Se prueba **apagando la regla y mostrando el rojo**, y el PR dice **qué sale, a quién y qué se excluye**. Si el proveedor no está configurado en un entorno, la función lo dice y la alternativa (escribir) sigue sirviendo.

> **Sobre «observaciones de PM»:** los puntos 32–33 salen de lo que costó este ciclo, **no** de comentarios de revisión: #389 se mergeó con CI verde y sin comentarios de nadie. Cuando el PM o Edgar comenten un PR, su feedback entra aquí con su origen, no se reconstruye de memoria.

**Observaciones del PM sobre Cortes/Sucursales (2026-10-21) y lo que costó `[CSU.10]` — puntos 39–44.** La pantalla tardaba tanto que la petición fallaba («tarda demasiado» y «no sirve» eran el mismo síntoma); el PM pidió el origen y no un parche, una meta de carga y la prueba en local antes del PR.

**39. Un bug que aparece en «algunos registros» se busca en el MECANISMO, no se parcha registro por registro.** *Origen: PM — «hay un bug en los cortes; queremos el origen del problema para no estar parchando por corte».* Antes de tocar un registro, busca el JOIN que puede elegir mal: un `LATERAL … LIMIT 1` sin desempate sobre una llave que **se repite** (aquí: el folio de turno se reusa el mismo día y en la misma caja, ya documentado en SM.35, y el arqueo se casaba sólo por sucursal + caja + folio), una ventana de fechas que deja entrar dos candidatos, una copia que se sincroniza con atraso. Cuenta cuántos casos tiene el patrón y arréglalo en su **propio** item: un arreglo que cambia cifras no viaja con uno de rendimiento (regla 15).

**40. Una pantalla operativa carga en ≤ 0.5 s — y «tarda» o «no sirve» se diagnostica en la pestaña Network, no de oídas.** *Origen: PM — «debemos optimizar el tiempo de carga a 0.5 segundos, no más».* Abre DevTools → Network, filtra por la ruta de la API y recarga: la fila **roja** es la que falló; `Headers → Status Code` dice dónde se cortó (500 la API, 502/504/524 el proxy o el túnel por tiempo) y `Timing → Waiting for server response` cuánto tardó. ⚠️ La fila de la **navegación** de la página (`/finanzas/…`, sin `/api`, «Provisional headers», sólo *Stalled*) la atiende el service worker y no es la llamada de datos. El PR trae el tiempo **antes y después** medidos.

**41. Medir rendimiento contra una base vacía no es medir: banco local a escala de prod, en una transacción con ROLLBACK.** *Origen: PM — «primero realiza pruebas en local y asegura que la carga sea de 0.5 segundos».* Sin datos, cualquier consulta responde en milisegundos. Carga volúmenes tomados de mediciones **documentadas** de prod (filas y **ancho** de fila: `kdm1` pesa ~870 B por fila; sin relleno el escaneo es más barato que en prod), haz `ANALYZE` dentro de la misma transacción, corre la versión vieja y la nueva **sobre los mismos datos**, reporta la mediana en caliente y la fría aparte, y declara lo que el banco no reproduce (hardware, tablas que no simulaste, el resto de la API). Plantilla: `database/scripts/csu-cortes-bench-local.js`. Contra prod, sólo lectura: `csu-cortes-paridad-prod.js`.

**42. Un `LATERAL` por fila contra una vista pesada es cuadrático — y un CTE agregado sin `MATERIALIZED` puede volver a serlo.** Cortes ejecutaba la vista `analytics.erp_collections` (un `DISTINCT ON` sobre todos los cobros de la historia) **una vez por corte**: 88,615 ms en el banco, contra 192 ms después. La primera reescritura medía 456 ms con **2 %** de los datos: el planner inlineó el agregado de cobros y lo recalculó por corte (`GroupAggregate … loops=504`). Lee `loops=` en `EXPLAIN ANALYZE` y, si un agregado se repite por fila, decláralo `AS MATERIALIZED`. Una vista cara se consulta **una vez** con la lista exacta de llaves (`= ANY` sobre sus columnas de `DISTINCT ON`, que es lo que deja bajar el filtro) y se casa en memoria.

**43. Para que entre un índice de expresión, el predicado se escribe con la MISMA expresión — sumado con AND, sin reemplazar el original.** `ix_kdm1_abono_doc` es `(btrim(sucursal), btrim(c1), (c4)::integer, (c5)::integer, btrim(c6))`; un filtro `m.c4::text IN ('21','25')` no lo usa. Agregar `(m.c4)::integer IN (21, 25)` **además** del original deja entrar el índice sin cambiar qué filas pasan: el original sigue filtrando, y la redundancia sólo puede quitar lo que el original ya quitaba.

**44. Optimizar es misma salida: compruébalo campo por campo y rompe la comprobación a propósito.** Una prueba de paridad corre la SQL **de antes** (sacada de un commit con `git show`, no copiada a mano) y la nueva sobre los mismos datos y compara el JSON con llaves ordenadas, con fixtures de los casos borde (llave repetida entre sucursales, réplica cruzada, fila sin detalle, cancelados, fuera de ventana). Su prueba negativa quita una condición del JOIN y **tiene** que salir en rojo; si sigue verde, la paridad no mide nada (punto 13). `database/scripts/csu-cortes-paridad-local.js [--mutar]`. ⚠️ **La paridad prueba el SQL, no el `.ts`:** un acento grave en un comentario SQL (`-- … ‹a› …` escrito con backticks) **cierra el template literal** y el archivo no compila, pero el extractor lo saltaba y Postgres ignora el comentario — paridad verde sobre código roto. Lo atrapó el `pre-push` (`sql-backticks` + `boundary`); ahora el extractor también lo rechaza. Corre `node scripts/check-sql-backticks.js` antes de empujar SQL nuevo.

**45. Un documento CANCELADO en Kepler no suma en ningún lado — y la regla vive en UNA fuente, no en cada consulta.** *Origen: PM — «omitir los montos de todos los que tengan estatus CANCELADO en Kepler; corregirlo de raíz y no estar parchando cada vez que salga un error».* Kepler cancela en la cabecera (`kdm1.c43 = 'C'`) y deja vivas las aplicaciones de `kdm5`. Se había corregido tres veces, consumidor por consumidor, y una de esas veces el filtro quedó en la fecha y no en el monto. Antes de escribir un filtro en tu consulta, pregúntate si la regla ya tiene casa. Si no la tiene, créasela (una vista derivada que se verifica sola) y ponle candado (`check:kdm5-vigente`, con `--db` para lo que vive en la base). Si tu PR suma documentos de Kepler, declara cómo excluye los cancelados. GOTCHAS §89 · ADR-098.

**Observaciones del PM sobre los cancelados de Kepler (2026-10-21) y lo que costó `[CSU.11]`/`[CSU.12]` — puntos 46–51.** El PM pidió que lo cancelado en Kepler no cuente en ningún lado, de raíz, y luego «sigue con los proveedores». Cada punto ya costó algo ese mismo día.

**46. Antes de corregir un dominio, mide en el CATÁLOGO de prod qué lo SUMA de verdad — no corrijas un monto que nadie lee.** *Origen: PM — «sigue con los proveedores».* Los $13.3 M de pagos cancelados aplicados a entradas parecían el problema. Medido en `pg_depend`/`pg_get_viewdef`: **ninguna** vista ni función de prod los sumaba. El daño estaba en otro lado: la cabecera, con $3.18 M en gastos y $1.45 M en pronto pago. Arreglar lo que se ve grande sin medir habría dejado intacto lo que sí pegaba.

**47. «Cancelado» en la cabecera no pone en cero todo lo que cuelga del documento.** Kepler deja `c16 = 0`, pero sobreviven tres cosas:
- el descuento `c84`;
- el importe que otra tabla agrega (`expense_doc_accounting`);
- las líneas de `kdm2`.

Si tu vista lee dinero de `kdm1`, filtra `btrim(coalesce(x.c43,'')) <> 'C'`. Si a propósito no lo hace (el ticket POS U-D-10, donde `c43` no es señal), decláralo en `check:kdm5-vigente:db`. Las aplicaciones se leen de `analytics.kepler_kdm5_vigente` (GOTCHAS §89).

**48. Tras fusionar `main`, el índice navegable se REGENERA con `npm run docs:indices`, nunca se desplaza a mano.** Git fusiona el bloque `INDICE-AUTO` línea por línea y deja dos versiones intercaladas. El mismo día, el log quedó con **0 de 452** filas válidas, dos veces. Comprueba con `npm run check:docs-indices` antes de empujar.

**49. La rama de tu PR puede recibir commits de otros —el lead fusiona `main` en ella—: mira el remoto antes de empujar, y NUNCA la fuerces.** `git ls-remote origin refs/heads/<rama>`. Si no es tu último commit, construye encima: fusiona con un commit cuyo árbol sea el tuyo ya validado. `--force-with-lease` lo atajó con «stale info»: es para eso.

**50. Medir en local exige las MISMAS llaves e índices que prod — si no, la cifra miente en cualquier sentido.** La vista canónica busca la cabecera por `kdm1_pkey`. Prod la tiene; las tablas del ODS local no tienen llaves. En local tardó **más de 46 s**, en prod **175 ms**. Antes de medir, compara `pg_indexes` de las tablas que tocas en los dos lados.

**51. Un rojo que no llegó a comparar NO es un rojo: es NO MEDIDO.** Dos negativos de la paridad salieron «rojos» sin probar nada:
- uno por un `SET LOCAL statement_timeout` que la migración dejó vivo en la transacción de la prueba;
- otro porque la mutación (quitar el casado por folio) corrió **44 min** sin terminar sobre datos a escala.

Una prueba que no llega a comparar sale con un código distinto y lo dice. La mutación rompe la condición sin quitarla, para no volver patológica la consulta.

**Observaciones del PM sobre el buscador de Cortes (2026-10-21, `[CSU.13]`) — puntos 52–55.**

**52. Omitir un monto no es esconder el documento: lo que no suma se VE, marcado, y se encuentra.** *Origen: PM — «este corte cancelado no me aparece».* CSU.11 sacó del corte los cobros cancelados para que no sumaran, y con eso quedaron **invisibles**: quien buscaba el folio no encontraba nada y no sabía por qué. Lo correcto es separar las dos preguntas: no suma (fuera del total) y existe (se muestra con su etiqueta y se encuentra con el buscador). Si para mostrarlo hace falta una fuente nueva, que sea el complemento exacto de la que ya existe, verificado al crearse (vigentes + canceladas = total). Una segunda copia de la regla no sirve.

**53. Un buscador entiende los folios como los escribe la gente, no como los guarda el sistema.** *Origen: PM — «au501-00076» para `UA0501-0000076`.* Las letras van al revés, al tipo le falta el cero y el folio trae otra cantidad de ceros. Con búsqueda por fragmentos, ninguna de esas formas casa. Un folio se compara **por número**: el documento publica sus variantes cortas, la consulta se lleva a esa forma, y un terminador evita que el 76 traiga el 761. Pruébalo con lo que escribió la persona, no con el folio bien escrito.

**54. Una pantalla no está lista hasta verla en un navegador real, con la consola limpia.** *Origen: PM — «¿por qué la búsqueda no me aparece?».* Al abrir `localhost:4200` con el navegador del agente aparecieron dos defectos que ninguna compuerta vio:
- la **lupa en 0 px**: `p-inputicon` no tiene `styleClass` en PrimeNG 22, así que `styleClass="pi pi-search"` queda como atributo muerto; va `class="pi pi-search"` estático (corregido en CSU.15: el `class` sí llega, ver punto 59);
- **NG0955** por `track i` sobre un esqueleto de `undefined`: va `track $index`.

El criterio de cierre es la pantalla abierta, la acción probada y `list_console_messages` sin advertencias. «Sin validación visual» se declara (punto 17) sólo cuando de verdad no se pudo abrir.

**55. «No lo veo en local» se diagnostica antes de tocar código: qué sirve el servidor, qué tiene el navegador, y si el API está arriba.** Tres causas distintas se vieron igual:
- el servidor sí entregaba el cambio (el texto estaba en el *chunk*);
- el navegador tenía la pestaña vieja y no había service worker;
- `nx serve api` se reinició al tocar el backend, y el login dio «Error de conexión» unos segundos.

Revisa en ese orden: `curl` del *chunk*, DevTools › Application › Service Workers, `curl` a `/api/health`. Y avisa antes de tocar el backend mientras alguien prueba.

**56. En una pantalla resumen → detalle, elegir un elemento deja a la vista sólo ESE elemento: el resto se oculta, no se queda ocupando el espacio.** *Origen: PM, sobre «Por sucursal» en Cortes: «cuando se seleccione una sucursal las demás se oculten para optimizar la vista y el espacio».*

Con una sucursal elegida, las otras 7 filas empujaban la lista de cortes, que es lo que se vino a ver, fuera de la pantalla. La forma:
- un `computed` con lo visible (todas, o sólo la elegida);
- el encabezado dice cuántas quedaron ocultas, con «ver todas»;
- otro clic sobre la misma fila también las regresa.

Que se pueda volver sin buscar el botón es parte del requisito. Lo oculto se declara con su número; no desaparece en silencio.

**57. Si dos PR abiertos tocan el mismo bloque de documentación, el segundo en entrar resuelve con una FUSIÓN ordenada y `npm run docs:indices`, sin renumerar lo que ya entró.** *Lo que costó el 2026-10-21.* #439 (puntos 46–51, CSU.12) y #441 (52–55, CSU.13) insertaban en el mismo lugar de §8.0b y de la fase. Además, cada fusión de `main` en la rama del PR volvió a intercalar el índice: el log quedó en 2/229, dos veces el mismo día.

Lo que funcionó:
1. **Anticiparlo:** declarar el choque y el orden de fusión en el PR, comprobado con `git merge-tree`.
2. **Cuando el primero entra:** fusionar `main` en la rama del segundo con un commit cuyo árbol se arma así:
   - la versión de `main` de cada documento, más SÓLO lo que agrega este PR, en orden numérico;
   - después, regenerar los índices con el generador de `main`.
3. **Antes de empujar:**
   - comprobar que ningún archivo quedó con marcas de conflicto;
   - comprobar que la compuerta que tocaron los dos conserva los cambios de ambos;
   - revisar el remoto con `ls-remote`, porque el lead pudo haber fusionado otra vez.

**58. Un defecto que encontraste en UNA pantalla se busca en todo el repo y se cierra con una compuerta, no sólo donde lo viste.** *Lección de CSU.13 → CSU.15 (2026-10-21).* La lupa en 0 px y el NG0955 aparecieron en Cortes, pero eran el mismo renglón copiado en otras pantallas:
- 36 `p-inputicon` y 28 `p-iconfield` con `styleClass`;
- 27 `@for … track i` sobre un esqueleto, en 15 archivos.

Mi primer conteo decía «3 pantallas» porque busqué una sola forma de escribirlo. La forma que funcionó:
1. **Inventario con comando sobre `origin/main`**, con todas las variantes, no sobre tu árbol.
2. **Arreglo mecánico**, con un script que imprime cada cambio, y el conteo del diff contra el inventario.
3. **La compuerta va en la familia que ya existe** (punto 12). `p-inputicon`/`p-iconfield` entraron a `SIN_STYLECLASS` de `check:primeng` con techo 0. El `track` no es de PrimeNG y tiene su compuerta propia, `check:track`.
4. **La negativa se corre contra el `main` sin barrer**, y debe salir roja con el número exacto del inventario (36 + 28 y 28). Si sale otro número, el detector o el inventario están mal.

**59. Antes de escribir POR QUÉ falla una API, mídelo: la explicación también es una cifra.** *Lección de CSU.15.* En CSU.13 escribí que «PrimeNG 22 pisa el `class` de `p-inputicon`» y receté meter un `<i>` adentro. En el navegador, el `class` estático **sí** llega: lupa de 14 px con su glifo. Lo único que se pierde es `styleClass`, porque el componente no tiene esa entrada; su única entrada es `hostName`.

La explicación sin medir empujaba a un arreglo más grande (reescribir 64 etiquetas) cuando bastaba con cambiar una palabra, y se copió al protocolo (punto 54). La evidencia barata son dos:
- las `inputs` del componente en `node_modules/primeng/fesm2022/*.mjs`;
- `getBoundingClientRect().width` y `getComputedStyle(el, '::before').content` en el navegador.

**Lo que dejó el ciclo ETQ-PROMO.1 (el mensaje «precio 0, ponle precio») — puntos 60–63.** ⚠️ Numeración sujeta a renumeración si otro PR abierto agrega puntos.

**60. Un mensaje que da una INSTRUCCIÓN es una afirmación: verifícala contra el dato antes de darla por buena.** *Origen: el 09089.* La pantalla decía «está en Kepler con precio 0: hay que ponerle precio en Kepler» y mandaba a alguien a arreglar algo que **no se arregla**: el precio era $0.01 (no 0) y el código es una promoción, no un producto. «Reconoce el código» era cierto; lo falso era lo que **pedía hacer**. **Cómo:** antes de cambiar el texto, saca el universo con un comando de solo lectura (cuántos códigos, en cuántas plazas, con qué precio) — aquí 318 códigos sin precio en alguna plaza, 203 a $0.01 en todas — y escribe la regla sobre eso, no sobre el único ejemplo de la captura.

**61. Una regla de detección por NOMBRE cubre una parte: mide su cobertura, y combina señales independientes cada una con su negativa.** «= GRATIS» cubría **186 de 318** códigos sin precio y dejaba fuera **29** («3X2 EN…», «1 EN 10 EN…», el typo «= GRATUS»). El $0.01 en todas las plazas cubría **203** y dejaba fuera **12** promociones que en alguna tienda sí cotizan. Juntas marcan **215** y quedan **103** sin marcar (productos reales con un hueco de precio). **Dos señales, cualquiera basta** — y se dejó fuera a propósito el caso que parece obvio (**0.00**), porque un producto nuevo sin precio es exactamente eso y debe seguir pidiendo precio. Mide también los falsos positivos y escribe las pruebas **negativas** (producto real sin precio → sigue `sin_precio`; «no se pudo medir» (`null`) no se vuelve promoción).

**62. El SQL de un PR se ejerce contra producción en SOLO LECTURA con el texto EXACTO extraído del archivo, no reescrito.** Reescribir la consulta «parecida» en un script de prueba valida la copia, no el código. Aquí el script extrajo el SQL del servicio por expresión regular, lo corrió con 7 SKU conocidos (los simbólicos salen `true`, los productos reales `false`; 2 ms) y compara contra lo esperado. Es el punto 35 aplicado con una trampa menos.

**63. Si el checkout compartido está atrasado o sucio, trabaja en una COPIA desechable, no en él.** `git archive origin/main | tar -x -C C:/tmp/<nombre>` + un *junction* a `node_modules`; ahí corren `vitest`, `tsgo` y las compuertas que no leen git, y los commits se arman con plumbing sin mover HEAD (ver el punto 38). ⛔ **Al terminar: `Remove-Item <copia>\node_modules` (o `cmd /c rmdir`) ANTES de borrar la carpeta** — al revés se lleva el `node_modules` real de todas las sesiones. Lo que **no** corre ahí: las compuertas que miden contra git (`Boundary type gate`, `pre-push`); se corren sobre el árbol real o sobre un `git archive` de la rama.

**64. Armar commits y rama desde un árbol compartido y sucio: índice temporal + `commit-tree` + `update-ref`; nunca `checkout`.** *Origen: este ciclo (#425 y #426), con el checkout de otra rama abierto y con cambios de varias sesiones.* Receta: `GIT_INDEX_FILE=<temp> git read-tree origin/main` → `git update-index --add --cacheinfo 100644,<blob>,<ruta>` → `git write-tree` → `git commit-tree <tree> -p <padre> -F msg` → `git update-ref refs/heads/<rama> <commit>` → `git push`. El árbol de trabajo y `HEAD` no se mueven. **Trampas que cobraron** (detalle en [`docs/GOTCHAS.md` §90](docs/GOTCHAS.md)): los blobs son LF y el árbol está en CRLF (`core.autocrlf=true`); `String.replace(a, texto)` interpreta `$'` y `$&` en `texto`; Git Bash convierte `ref:ruta` en una ruta de Windows. **Antes de limpiar el árbol**, comprueba archivo por archivo que su contenido ya está en la rama (fusión con `main` == lo que está en el PR) y deja un respaldo; y mira si alguien dejó cosas en el índice compartido (`git status`, dos columnas): en este ciclo aparecieron preparados con `git add` archivos que yo no había tocado.

**Lo que dejó el ciclo ETQ-PROMO.2 (verificador y buscadores) — puntos 65–69.**

**65. Una consulta de verificación con el ESCAPE roto no da error: da CERO, y el cero se lee como «no hay» — y yo lo publiqué.** *Origen: las cifras de ETQ-PROMO.1.* Publiqué «la regla marca 203 de 318» y eran **215**: mi consulta tenía `~* '=\\s*GRATIS'` dentro de un template literal (escape comido) y el nombre no casaba con nada; la «unión» era sólo el $0.01. **Cómo se vio:** el mismo script daba `0` donde `ilike '%= GRATIS%'` daba 188. **Regla:** (a) una cifra que sale **0 donde debía haber algo** se desconfía antes de publicarla; (b) la cifra de **cobertura de una regla** se cuenta **con la regla del código** (la misma función, traída al script), no con una consulta paralela que la imita; (c) al descubrir el error, se **corrige en todos los lugares** (docs, comentarios, descripción del PR) y se dice en el log.

**66. Una regla que necesitan DOS pantallas vive en `libs/contracts`, y un snapshot offline que cambia de forma SUBE SU FORMATO.** La regla de «código simbólico» nació en `libs/commercial` para la etiquetera y el verificador —que lee `kdii` directo, sin pasar por la vista— mostraba el mismo defecto con otra cara. Mover la regla (un primitivo, ADR-056) evitó la tercera copia. Y como el respaldo del kiosco vive 12 h en el navegador, agregar `pm` **sube `VERIFICADOR_SNAPSHOT_FORMATO` (3→4)**: el kiosco lo declara «formato anterior» y se re-descarga solo; sin subirlo, un respaldo viejo seguiría mostrando el centavo sin avisar.

**67. «Pruébalo primero en local» es parte de la entrega: datos sintéticos REVERSIBLES, un árbol que se pueda ejecutar y los pasos exactos.** La base local (`:5442`) tiene `kdii` y el catálogo **vacíos**: sin sembrar, la pantalla no tiene nada que mostrar y «lo probé» sería falso. Se siembra un conjunto mínimo y marcado (aquí 5 productos × 9 plazas, con script `--borrar`), se verifica que **reproduce el defecto original** (la vista de etiquetas NO emite las promociones, como en producción), y se entrega con la lista de qué mirar y qué NO debe aparecer. Lo que no se puede ver desde aquí (la pantalla en el navegador) se declara. **Y la prueba en local no es un trámite: aquí CAMBIÓ una decisión** (la primera versión ocultaba las promociones del buscador; al verlas, Edgar pidió que sí se encuentren, marcadas). Las 23 pruebas automáticas verificaban que la regla se cumpliera, no que fuera la correcta: ninguna lo habría detectado.

**68. Alinear dos pantallas es comparar lo que HACEN con el concepto, no sólo cómo lo muestran.** *Origen: «alinéalo».* Una decisión de producto sobre un concepto (aquí: «una promoción se muestra marcada y al final») se aplica a TODAS las superficies que lo muestran, o se declara la excepción con nombre — y en el PR se dice cuál quedó distinta. Al abrir la segunda superficie resultó que no era un buscador sino el flujo de **faltantes**: elegir un resultado consultaba la existencia y **anotaba solo** un faltante, así que una promoción (existencia 0 por construcción) habría registrado una venta perdida. **Cómo:** al alinear, lee qué ESCRIBE o consulta cada camino (elegir, escanear, teclear la clave exacta), no sólo qué pinta; mide si el daño ya ocurrió (aquí 0 de 79 reportes, riesgo latente) antes de afirmarlo; y ocultar un elemento de una lista **no cierra la ruta** que lo alcanza por otro camino.

**69. Un gate local que mira el `HEAD` NO ve commits armados por plumbing: el `pre-push` dio verde y el CI dio rojo.** El `Boundary type gate` del CI marcó 2 `any` nuevos en `kp.service.ts` que el `pre-push` no vio: `lint-boundary-gate.js` toma su base de `merge-base origin/main HEAD` y el `HEAD` del checkout compartido no es mi rama. **Cómo (receta, con negativa):** antes de empujar una rama armada sin mover el `HEAD`, corre el gate con los SHAs de la rama: `NX_BASE=<origin/main> NX_HEAD=<sha-de-la-rama> node scripts/lint-boundary-gate.js` — debe salir **rojo** sobre la punta con el defecto y **verde** sobre la corregida. Y lee el rojo del CI de TU PR aunque «Lint & test» sea informativo: aquí era el único aviso.

**70. Ante una instrucción de alcance ambigua, confirma la decisión ANTES de construir.** *Origen: PM/Edgar, MS.ADJ — «el D1 déjalo, o está con intención de poder insertar un link de Drive»; después: «SOBRA ESTE TIPO DE ARCHIVOS, no se van a agregar .doc, .xls, .ppt ni .pptx, SOLO IMÁGENES Y PDF».* Leí «déjalo» como «amplía los tipos» y construí un validador por familias de Office y texto (24 pruebas) que hubo que **descartar**. La decisión pendiente (qué tipos, y a qué costo) va en la fase como una fila `D#` con sus consecuencias y se pregunta; se construye cuando el dueño la cierra. Preguntar costaba una línea; no hacerlo costó una capa entera y su documentación.

**71. «Ya está en el navegador» se comprueba, no se supone — y un E2E contra el servidor equivocado no vale.** *Origen: MS.ADJ; es el caso concreto del punto 55.* En el 4200 y el 3334 corrían `nx serve` de **otra copia** del proyecto (`C:\tmp\etq-promo2`), no de este árbol: la persona arrastró un archivo y el navegador lo abrió, porque el formulario servido era el viejo. Yo había escrito «el API se recompila solo» sin comprobarlo, y un E2E que corrí contra ese API dio 201 donde esperaba 400 (ese servidor no tenía el tope de 22 MB). **Antes de pedir que se pruebe y antes de correr un E2E:** de qué carpeta sale el proceso que atiende el puerto y si el bundle servido trae una cadena que sólo existe en tu cambio. Un resultado obtenido contra otro servidor se descarta, y se dice que se descartó.

**72. Quien levanta los servidores es la persona; la sesión no compila ni sondea puertos.** *Origen: Edgar, MS.ADJ — «ese paso solo lo ejecuto yo, para que no chequen los puertos y no se abran puertos innecesarios».* La sesión entrega los comandos exactos (puerto, proxy, variables) y espera el «ya está arriba». Si la persona pide expresamente que la sesión lo levante, se hace UNA vez, se lee la línea de «listo» del archivo de salida de la tarea (no se sondea el puerto) y se avisa. Si el auto mode lo bloquea («Modify Shared Resources»), se informa y se pide la regla de permiso: no se rodea.

**73. Una tabla nueva con FK `RESTRICT` hacia una existente obliga a recorrer a todos los que BORRAN de la existente — las limpiezas de los tests incluidas.** *Origen: MS.ADJ.* `request_links` referencia `request_messages`; la limpieza de `http-service-desk-test.js` borraba mensajes sin borrar antes los enlaces y se cayó a la mitad, dejando **41 usuarios y 123 tickets** de prueba en la base local compartida. Es la regla de CLAUDE.md (14) llevada de `NOT NULL`/PK a las FK: `grep` del nombre de la tabla referida buscando `.del()`, `DELETE`, `TRUNCATE` y scripts de limpieza. Y una limpieza que falla se completa a mano ANTES de repetir la suite: la siguiente corrida sólo limpia lo suyo.

**74. Antes de nombrar una variable de entorno nueva, `grep` en el `.env`: puede existir ya con otro sentido.** *Origen: MS.ADJ.* Hice que el E2E leyera `API_BASE`; el `.env` ya la define como `http://localhost:3334` **sin `/api`** (la usan otros tests): todas las rutas dieron 404 y el síntoma (login 404) apuntaba a un usuario o a un tenant. Se renombró `SD_API_BASE`. Un 404 en TODAS las llamadas de una suite que antes pasaba es la base o la ruta, no el código bajo prueba.

**75. Una zona de soltar archivos lleva guardián del documento y su prueba negativa; el filtro de la pantalla es cortesía, no seguridad.** *Origen: MS.ADJ.* Si un `drop` cae fuera de una zona que lo cancele, el navegador **abre el archivo en la pestaña y se pierde lo escrito**. `appArchivoDrop` cancela `dragover`/`drop` del documento sólo cuando traen `Files` (arrastrar texto no se toca); sus pruebas sueltan dentro, fuera, texto y Word/Excel, y quitar el `preventDefault` del guardián pone una en rojo. El tipo se vuelve a validar en el servidor (firma, nombre y tope del envío): la pantalla sólo responde antes. Y `check:pantalla` lista como «pantalla» a toda pieza (`sd-adjuntos` suma 3 fallas que no le aplican): está en el tracker como `[AUD.W]`.

**76. Una tabla de bitácora no cuenta hechos: mide cuántos VALORES distintos hay antes de diseñar la pantalla.** *Origen: ETQ-HISTORIAL.* El SKU 92013 tiene 687 filas en una plaza y **21 precios distintos** en dos años: Kepler reescribe el mismo cambio 5–10 veces por día (676 de 686 pasos repiten el precio). Una lista con «todo lo que hay» habría publicado 700 renglones donde hay 21 hechos. Se midió primero con una consulta de sólo lectura y por eso la pantalla trae las dos vistas (filas y tramos) y una regla que **no funde A→B→A** (sólo vecinas): fundirlas globalmente borra que el precio volvió.

**77. `value()` de un `rxResource` en ERROR lanza: léelo detrás de `hasValue()`, y prueba el estado de error.** *Origen: ETQ-HISTORIAL.* La pantalla se habría caído justo cuando la lectura falla, que es cuando más hay que decir «no se pudo leer» (error ≠ vacío). Lo cazó una prueba de DOM que fuerza el error; sin ella el defecto sólo aparece en producción, un día que la bitácora no responda.

**78. Mide prod UNA consulta a la vez, con `statement_timeout` corto y sin `EXPLAIN ANALYZE` pesado — y si la base se cae, se deja de consultar.** *Origen: ETQ-HISTORIAL.* A las ~10:05 `pg-prod` entró en «recovery mode» mientras corría mi 3.ª consulta (de sólo lectura). No se sabe si fue la causa; lo que sí se sabe es que no se debe reintentar a ciegas. Se dejó de consultar, se avisó, y al recuperarse se repitió lo mismo **sin `ANALYZE`** (plan sin ejecutar + `SELECT` plano medido desde el cliente). La causa sigue sin conocerse y así se declara.

**79. Un buscador que contesta OTRA pregunta que la pantalla donde lo pones va en su propia pantalla.** *Origen: PM, ETQ-HISTORIAL — «no me gusta el buscador metido en Cambios de precio».* «Cambios de precio» contesta *qué etiquetas quedaron viejas hoy*; el historial contesta *qué precio ha tenido este producto*. Dos preguntas, dos pantallas: la prueba de la frase («si necesitas “y”, son dos») lo habría dicho antes de construir el panel lateral. Se corrigió en local, antes del PR, gracias a que se revisó con datos sembrados.

**80. Un ajuste de JavaScript no es la razón por la que algo cabe: la caja tiene que caber SIN él, y la compuerta tiene que medirla sin él.** *Origen: mostrador, ETQ-CODIGO — «sólo está saliendo 3 números en el código».* La etiqueta de un SKU de 5 dígitos imprimió «Código: 207»: el renglón es `nowrap` + `overflow:hidden` en 34 mm, a su cuerpo de arranque mide 134 px contra 129, y sólo se salvaba si `fitMeta` corría y medía bien. Es el mismo defecto que ETQ-FIT.1 ya había cerrado en los renglones de precio. Y **el arnés tenía 8 invariantes y ninguno miraba este renglón**: daba verde con la etiqueta rota. Antes de abrir el PR de una pieza de maquetación con `overflow:hidden`: (a) ¿hay un tope en CSS que la haga caber con el JavaScript apagado?; (b) ¿hay un invariante que mida **ese** renglón sin ajustes, con su prueba negativa (quita el tope a propósito y verifica el rojo; aquí dieron 2 etiquetas, una de ellas nunca reportada)?; (c) ¿qué otros renglones con `overflow:hidden` siguen sin invariante (el de las etiquetas en promoción, por ejemplo)? Si el reporte viene de un equipo y no hay captura, **la causa de fondo se declara abierta**, no se inventa.

**81. Después de fusionar `main` en tu rama, el diff contra `main` tiene que tener el tamaño que esperas — «sin conflictos» no quiere decir «sin daño».** *Origen: ETQ-CODIGO, PR #476.* El tracker y el log se fusionan con `merge=union` (`.gitattributes`): cuando la misma fila cambió en los dos lados, **conserva las dos versiones y no avisa**. Al fusionar `main` en la rama del #476 (para que GitHub recalculara un `DIRTY` que `git merge-tree` desmentía), `git merge-tree` salió limpio y el PR quedó con **dos** `[ETQ-CODIGO]` (🧪 y ✅) y **dos** `[ETQ-HISTORIAL]` (otra persona había tocado esa fila en `main`). Lo delató el número: el cambio era 1 línea por 1 y el diff decía **3 agregadas y 0 quitadas**. Antes de empujar una fusión: (a) `git diff --stat origin/main <commit>` y comparar contra lo que tu cambio de verdad toca (una fila que cambia de estado es `1 +, 1 −`, nunca `+` sin `−`); (b) contar la fila que tocaste: `git show <commit>:<archivo> | grep -c '\[TU-ITEM\]'` tiene que dar **1**; (c) si se duplicó, rehacer el archivo **desde el de `main`** aplicando sólo tu cambio, no limpiar a mano la fusión. Vale para todo archivo con `merge=union` (tracker, log, CHANGELOG).

**82. Un pedido visual que APAGA una declaración se plantea con opciones antes de hacerlo — no se quita en silencio ni se sella deuda.** *Origen: PM/0Sistemas, VAC.U16 — «ocultar la frescura».* La frescura del verificador es la declaración de la regla 11 y la mide la compuerta `§9` de `check:pantalla`: quitarla habría frenado el push o sellado deuda nueva. Se preguntó con tres caminos (sólo en kiosco · siempre · a la ayuda) y se eligió **sólo en kiosco**: la clienta no la ve, el operador sí, la compuerta pasa sin trucos. **Cómo:** antes de ocultar o quitar algo de una pantalla, pregunta si es una DECLARACIÓN (frescura, procedencia, «sin medir», respaldo); si lo es, el conflicto se dice con opciones y quien pide decide. Y la decisión va con prueba (aquí: en kiosco no aparece, fuera sí).

**83. «Optimiza» se pregunta y se mide por TRAMO antes de tocar — y se dice qué parte no se puede bajar desde el código.** *Origen: PM/0Sistemas, VAC.P1 — «optimizar el módulo» → «que la carga del producto al escanear sea más rápida».* La primera palabra no decía qué eje (velocidad, código, plan pendiente): se preguntó. Después se midió en prod, sólo lectura: ~280 ms por escaneo desde la tienda, **~200 de red/túnel** (fuera del código), **63 de la consulta** y el resto despreciable. Prometer «más rápido» sin ese desglose habría vendido como mejora de 280 ms lo que es una de ~60. **Cómo:** `curl -w` contra el dominio y contra la LAN (la resta es la red) + `EXPLAIN (ANALYZE, BUFFERS)` de la consulta, UNA a la vez (punto 78); el PR dice cuánto se espera ganar de punta a punta, no sólo en la consulta.

**84. Reescribir una consulta para que use un índice es un cambio de RESULTADO hasta que se prueba lo contrario: mismas filas, con negativa, y el índice con la expresión EXACTA.** *Origen: VAC.P1.* Las 7 `OR` sobre `TRIM(col)` pasaron a un arreglo con `@>` (un GIN). Antes de escribir el código: (a) comparar la WHERE nueva contra la vieja en prod sobre una muestra de **todas** las columnas, con códigos cortos, con ceros, y basura (aquí 428 códigos, 3,815 filas, 0 diferencias); (b) la negativa: quitar una columna a propósito tiene que diferir (sin `c85`: 9 filas contra 0); (c) ver el plan con el índice a escala (tabla temporal con `ROLLBACK` en local) y con la migración real sobre la tabla real; (d) la expresión del índice y la de la consulta, iguales al carácter y comentadas en los dos lados. Y ojo con las pruebas que leen el SQL como texto: una buscaba `LPAD` en mayúsculas y cazó el cambio a `lpad` (se volvió a `LPAD`; para Postgres es la misma función).

**85. Una migración de índice `CONCURRENTLY` se escribe para sobrevivir a su propio fallo, y el código no debe depender de que ya esté aplicada.** *Origen: VAC.P1.* `transaction:false` (CONCURRENTLY no corre en transacción) y `SET`/`RESET lock_timeout` en vez de `SET LOCAL`; si un intento anterior dejó el índice `INVALID`, `IF NOT EXISTS` lo daría por hecho: se borra antes. El aplicador de prod fija `lock_timeout` en 15 s (skill `entrega` §5): en una tabla que el CDC escribe en vivo se crea primero el índice a mano y luego se registra la migración. Y el código nuevo tiene que funcionar —igual de lento, no roto— si llega antes que el índice: así el orden de migración y despliegue no tumba nada.

**86. Un PR que toca el tracker, el log o el CHANGELOG puede quedar sin CI: GitHub no aplica `merge=union`. Después de cada fusión de `main` en tu rama, confirmá que el CI arrancó sobre TU commit, y pedí el merge en cuanto quede verde.** *Origen: el PM en #469 (fusionó en lineal: «GitHub no aplica `merge=union`»), y #486 (MS.AVISO, 2026-11-05).* Tu `git` fusiona esos archivos con el driver `union` y sale limpio; GitHub hace la fusión de prueba **sin** el driver, ve un conflicto real y marca el PR `DIRTY` — y mientras lo vea así **no lanza el CI** del `pull_request`. En #486 una fusión de `main` empujada a las 10:43 quedó **3 h en `BLOCKED` con cero compuertas** registradas; la siguiente, empujada en un momento en que `main` no había vuelto a tocar el log, sí corrió. Después de empujar: `gh run list --branch <rama> --limit 1` tiene que mostrar **tu SHA**; si no aparece, el PR sigue `DIRTY` para GitHub aunque `git merge-tree` diga limpio. Y un PR de documentación pierde la carrera contra `main`: avisá al PM que lo fusione **en cuanto quede verde**, no al final del día.

**87. El permiso de notificaciones del navegador es POR SITIO: antes de probar una notificación del sistema, confirmá el permiso en el sitio que estás probando.** *Origen: MS.AVISO.2, 2026-11-07.* El usuario tenía el permiso dado en `megadulcessuite.com`; en `localhost:4200` nunca lo había dado, y la primera prueba «detrás de otro programa» (SRV-2026-04658) no sacó nada en Windows — parecía que el arreglo fallaba y no había medido nada. Antes de la prueba: en la consola del sitio, `Notification.permission` tiene que dar `"granted"`; si da `"default"`, se da desde el candado de la barra y se recarga (la Suite lee el permiso al cargar). Y el centro de notificaciones de Windows (`Win + N`) dice **de qué sitio** viene cada una: ahí se distingue «no salió» de «salió de otro lado».

**88. Antes de interpretar «no salió nada», confirmá qué servidor estaba mirando el usuario y que tu disparo llegó.** *Origen: MS.AVISO.2, 2026-11-07.* El primer «no pude ver nada» venía de una pestaña de **producción** (la consola decía `megadulcessuite.com`), mientras la solicitud de prueba se había levantado en la base **local**. Otro intento no se ejecutó: la API local se había caído y el script lo dijo (`fetch failed`), la pantalla no. Antes de cada intento: la dirección en la captura del usuario es la del entorno que probás, la API responde (`curl …/api/health`), y el disparo devolvió su folio y quedó en la base (`servicedesk.notification_log` con `sent`).

**89. Una regla que depende de `document.hidden` o `document.hasFocus()` no se prueba con el navegador automatizado: se prueba con la spec forzando el estado, y se confirma en el navegador real con evidencia.** *Origen: MS.AVISO (2026-11-04) y MS.AVISO.2 (2026-11-07).* Playwright reporta la página **visible y con foco** aunque la ventana esté minimizada (`Browser.setWindowBounds`) o haya otra pestaña al frente; el foco sólo se libera apagando `Emulation.setFocusEmulationEnabled`, y `hidden` nunca da `true`. Lo que vale: (a) la spec fija el estado (`Object.defineProperty(document, 'hidden', …)`, `vi.spyOn(document, 'hasFocus')`) y se **muta** la condición en las dos direcciones (en MS.AVISO.2: sólo `hidden` → 1 rojo; siempre `true` → 2 rojos); (b) la confirmación final es el Chrome del usuario con su captura, y en el PR va la tabla folio · hora · situación · resultado.

**90. Al agregar un valor a un contrato o a un enum compartido, se buscan TODAS las listas escritas a mano que lo traducen — un `switch`, un mapa de etiquetas, un `default` — no sólo los tipos.** *Origen: PM, P2.9 paso 3.* El paso 2 llevó las unidades de caducidad de 4 a 7 y pasó **784 pruebas** y el typecheck; el detalle de Almacén seguía pluralizando con un `switch` de 4 casos cuyo `default` devolvía `pz`: un renglón en «paquete» se leía **«3 pz»**, en prod desde el 2026-11-04. Un `default` que contesta algo plausible no lo marca ningún compilador. Antes de pedir revisión: `git grep` de los valores viejos (`'caja'`, `'pieza'`…) y de las funciones que los traducen; cada lista que aparezca se reemplaza por la del contrato o se justifica en el PR.

**91. La validación visual se hace con SECUENCIAS, no con cada caso aislado: producto A, luego B, luego quitar el producto.** *Origen: PM, P2.9 paso 3 (validación en local).* Cada producto por separado se veía bien. En secuencia aparecieron dos defectos: el producto sin presentaciones **heredaba la unidad del anterior**, marcada sin que nadie la eligiera (el mismo «se asume pieza» que el paso 0 midió), y al quitar el producto **seguía el aviso «Unidad base (PAQ)»** sin producto en pantalla. El estado que sobrevive entre capturas es justo lo que una prueba por caso no ve. En los pasos para el PM, escribe la secuencia, no la lista de casos.

**92. Una prueba negativa que sale VERDE no prueba nada: se agrega el caso que sí distingue, y se vuelve a romper.** *Origen: P2.9 paso 3.* Rompí a propósito «la plaza del almacén» y las 6 pruebas siguieron verdes: el respaldo a otras plazas devolvía el mismo resultado porque cada SKU de prueba existía en una sola plaza. Hizo falta un SKU en **dos plazas con bases distintas** (y la otra plaza ordenando antes) para que la negativa diera 2 rojos. Reporta en el PR qué se rompió y cuántos rojos dio; «la negativa pasa» sin ese número no es una prueba.

**93. Las pruebas contra base real usan identificadores de prueba PROPIOS por archivo; vitest corre los archivos a la vez.** *Origen: P2.9 paso 3.* Dos specs sembraban el mismo almacén `93`: corridas juntas, una encontraba el almacén de la otra y abortaba — y corridas solas pasaban, así que el rojo parecía intermitente. Elige códigos que no use ninguna otra spec (`git grep` del código antes de usarlo) y dilo en el encabezado del archivo. **Recaída (P2.9 paso 4, 2026-11-20):** la spec del paso 3 eligió `94` mirando sólo las constantes de UN archivo vecino, y `expediente-dias` lo usaba como `COD_D`: juntas, una moría en `commercial_warehouses_tenant_code_unique`. El `git grep` va sobre **todo el repo** y sobre el valor literal (`'94'`), no sobre el nombre de la constante; y se corre el módulo **entero** junto, no sólo tu archivo.

**94. Lo que el PM hace «mal» al validar es un hallazgo de diseño, no un error del PM: se anota con su cifra y va a un item aparte.** *Origen: PM, P2.9 paso 3.* Dos veces se tecleó un NOMBRE en el campo de código y la pantalla contestó «no está en el catálogo». Si a quien valida le pasa, al de sucursal también. No se arregla dentro del PR que se está validando (cambia el alcance), pero tampoco se pierde: va al doc de la fase como hallazgo con su propuesta, y el PR lo menciona.

**95. Lo que la vista previa ya muestra mal se DECLARA en la vista previa, no al imprimir.** *Origen: PM, `[ETQ-OFERTA.1]` («hay que realizar la corrección para que salga bien ANTES de imprimir»).* Las etiquetas en oferta del 06001 y el 65124 se veían encimadas en la vista de hoja. La etiqueta ya calculaba su veredicto (`data-etq-fit="overflow"`), pero sólo se leía al apretar Imprimir, decía «precio desbordado» cuando el problema eran los renglones, y no frenaba. Un veredicto que sólo aparece en el último paso es un falso verde para todos los pasos anteriores. Antes de pedir revisión de algo que se imprime o se exporta: ¿dónde se ve el veredicto ANTES de mandar? Si no se ve, es un item con nombre (`[ETQ-OFERTA.2]`).

**96. Un reporte con foto de tienda se reproduce con el MODELO REAL de prod en la app real, antes de tocar código.** *Origen: PM, `[ETQ-OFERTA.1]`.* La foto decía «se desconfigura». El modelo de prod del 06001 en la plaza 08, sacado con el mismo SQL de `resolveForLabels`, dio la cifra exacta del defecto: 6 renglones en 13.49 mm donde hacían falta 20.99. Después la revisión en `:4200`, con ese modelo simulado en `/store/labels/resolve`, mostró el arreglo con los datos del reporte y no con un caso inventado. Un fixture sintético habría probado otra etiqueta.

**97. Un tope MEDIDO para un diseño no vale para su variante: se vuelve a medir, o se declara.** *Origen: `[ETQ-OFERTA.1]`.* `MAX_RENGLONES = 4` se midió con el «Código» a la izquierda. En oferta el «Código» baja a la columna de los renglones y se suman «Precio normal» y «Oferta 1 a N», así que el mismo 4 dejaba 6. El arnés no armaba la oferta: era deuda declarada desde `[ETQ-CODIGO.2]`, y el defecto entró justo por ahí (**52 de 238** promos vigentes). Cuando una constante dice «medido», el PR nombra en qué variante se midió y qué variantes quedan sin medir.

**98. Una regla escrita dos veces se separa: la segunda copia le PREGUNTA a la primera.** *Origen: `[ETQ-OFERTA.1]`.* La cola de la etiquetera replicaba `renglones` + `recortar` para decir «N no entra». La réplica no sabía de la oferta y decía «1 no entra» sin que se recortara nada (contaba el mayoreo que la oferta ya consumía). Ahora instancia la etiqueta sin vista (`runInInjectionContext`) y lee `renglonesOcultos`. Antes de copiar una regla a otro archivo, `git grep` de su nombre: si ya existe, se llama, no se reescribe.

**99. La hipótesis de quien arregla se manda a REFUTAR antes de arreglar, con la cifra que la distinguiría.** *Origen: `[ETQ-FUENTE.2]`.* Mi hipótesis del código cortado era «la impresión ensancha el texto», y el arreglo que traía en la mano era que `fitMeta` no creciera sobre el tope CSS. Un verificador midió el ancho en 5 resoluciones y en media print, y salió idéntico: la hipótesis cayó. La causa era el cruce de tipografías del iframe. Aquel arreglo habría achicado el código en **128 de 221** etiquetas sanas por una causa equivocada. Escribe la hipótesis con la medición que la rompería, y córrela.

**100. Si otra sesión está a mitad de un `merge` en el árbol compartido, no se commitea ahí: el PR se arma con un índice aparte.** *Origen: `[ETQ-OFERTA.1]`.* `git status` mostraba `MERGE_HEAD`, un conflicto ajeno y 540 entradas en el índice. Con un `merge` en curso, `git commit -- rutas` falla («cannot do a partial commit during a merge»); y con `-a` o sin pathspec te llevas el merge ajeno. Se arma con `GIT_INDEX_FILE` temporal sobre `origin/main` + `commit-tree` (ver punto 38), después de comprobar que cada archivo tocado es **igual en `HEAD` y en `origin/main`**: si difiere, el árbol trae trabajo que no es tuyo.

**101. Fusionar no cierra el item: después del despliegue se vuelve con el MISMO instrumento del «antes» y se mueve el estado.** *Origen: PM/0Sistemas, VAC.P1 — «revisa el estado actual y qué tenemos pendiente».* #507 se fusionó el 2026-11-08, la migración se aplicó esa noche y prod sirvió el cambio, pero el tracker siguió diciendo 🧪 cuatro días: el estado real sólo apareció porque alguien preguntó. Un item de rendimiento se cierra con la medición DESPUÉS, en prod, con el mismo instrumento y el mismo dato de muestra que el antes (aquí `EXPLAIN (ANALYZE, BUFFERS)` con el mismo EAN y `curl -w` a la misma ruta: 62–66 ms → 0.7 ms, ~75 → 15–24 ms), y en ese momento el tracker pasa a ✅ —o a 🚀 si falta una validación con nombre, como la del mostrador. **Cómo:** el PR que mete un cambio medible deja escrito qué se re-mide después y con qué; quien suelta (o la siguiente sesión que pregunte por el estado) lo corre y abre el PR de cierre.

**102. «¿Ya está en prod?» se contesta con testigos, no con «el PR se fusionó».** *Origen: VAC.P1, misma revisión.* Tres, y cada uno contesta algo distinto: (a) el código — `git merge-base --is-ancestor <merge-del-PR> <commit-de-/api/health>` (no basta comparar SHAs: prod sirve un commit POSTERIOR que lo contiene); (b) la migración — su fila en `public.knex_migrations` (la de `public`, no la de `identity`); (c) el objeto — que exista y, si es un índice `CONCURRENTLY`, que `pg_index.indisvalid` sea `true` (un intento fallido deja uno `INVALID` que el CDC mantiene y nadie usa). Y si el código depende del objeto, (d) el plan: que la consulta real lo use. Cualquiera que falte se dice «no medido», no «desplegado».

**103. Antes de mandar a alguien a configurar desde una pantalla, confirmá en el código que la pantalla tiene ese control.** *Origen: MS.8.1, 2026-11-11.* Le di a Sistemas cinco pasos para crear la cola de Compras «desde `/servicio/configuracion` → nueva cola». **Ese botón no existía**: la API creaba colas (`POST /service-desk/config/queues`), la pantalla sólo agregaba categorías, preguntas y miembros a colas existentes. Se perdió una vuelta y la persona creyó haber hecho algo mal. Antes de escribir «en la pantalla X, botón Y»: `grep` del método de la API en el componente (`createQueue` en `servicio-configuracion.component.ts` daba 0). Si no está, se dice y se ofrece el camino real (aquí: una migración de siembra, y el botón como item aparte, `[MS.8.3]`).

**104. Un candado sin salida es un defecto: a cada regla que cierra una puerta, probale el camino para volver a abrirla.** *Origen: MS.8.2, Mantenimiento, 2026-11-10.* H1 (`[MSH.2]`) dice que una cola confidencial sólo la cambia su coordinación —ni el god-mode—, y es correcto para RH. Pero la pantalla dejaba **marcar** confidencial a una cola **sin coordinación**: «Mantenimiento» (0 miembros) quedó trabada, nadie podía quitar la marca ni nombrar a alguien, y cada intento contestaba 403 sin que la persona supiera por qué. La única salida era un `UPDATE` a mano en prod. Al escribir un candado: (a) ¿qué estado lo deja sin nadie que lo abra? — prevenirlo en el servidor (aquí: no se marca confidencial sin coordinación); (b) la salida mínima para el estado ya trabado, con su negativa (aquí: el god-mode sólo puede QUITAR la marca, sólo sin coordinación NI solicitudes).

**105. Antes de un commit en el checkout compartido, mirá si hay una fusión a medias de otra sesión: `ls .git/MERGE_HEAD`.** *Origen: MS.8.1, 2026-11-11.* `git status` mostraba **534 archivos en stage** y un conflicto en `FASE_VAC_…`: otra sesión estaba a mitad de bajar `main`. Un `git commit -- <rutas>` ahí **cierra la fusión de otro** con tu commit adentro. Lo que se hace: sacar lo tuyo del árbol (al scratchpad), trabajar en una copia exportada de `origin/main` (`git archive` + `mklink /J node_modules`; quitar el enlace con `rmdir` ANTES de borrar la copia) y armar el commit con índice temporal.

**106. «Ya lo hice en la pantalla» se verifica leyendo la base, no aceptándolo: y si no quedó, se busca por qué el servidor lo rechazó antes de pedir que lo repita.** *Origen: MS.8.2, 2026-11-11.* Sistemas dijo dos veces «listo, ya le quité la opción de confidencial»; la lectura de prod (solo lectura) mostraba la cola sin cambios y `updated_at` del día anterior. No era la persona: el servidor contestaba 403 (punto 104). Pedir que lo repita habría gastado otra vuelta. Lo que vale: la fila en prod (`updated_at`, `updated_by`) contra la hora del intento, y si no cambió, leer la regla del servidor que decide ese cambio.

**107. Un candado que FRENA la acción principal de una pantalla se prueba contra lo que sirve prod, no contra una réplica armada a mano.** *Origen: `[ETQ-FUENTE.3]`, 2026-11-12.* `[ETQ-FUENTE.2]` hizo que la impresión esperara sus tipografías y no imprimiera sin ellas. En la réplica de prueba la hoja se enlazaba con ruta **absoluta** (`/styles.css`) y todo pasaba. Prod la enlaza **relativa** (`styles-244AHPMP.css`) y la resuelve un `<base href="/">` que el iframe no copiaba: el iframe la pedía en `/tienda/…`, recibía **404**, y **ninguna tienda pudo imprimir** hasta el hotfix #536. Antes de soltar un freno: `curl` del `index.html` de prod y la réplica con **ese** `<head>` (sus rutas relativas, su `<base>`, sus hojas con hash). Y en la revisión local se aprieta el botón que el freno protege, no sólo se mira la pantalla. Si no se puede probar así, el freno sale primero como **aviso** y frena en un segundo PR, ya medido.

**109. Un resumen de decisiones pendientes RE-MIDE el dato de cada una, y separa las que son del dueño de las técnicas.** *Origen: PM/0Sistemas, VAC — «dame un resumen de las decisiones de Edgar pendientes».* Las cifras que el plan daba para cada decisión eran de septiembre, y se re-midieron antes de resumir: el precio corregido a mano (D2) seguía en **0 de 80,036** filas, y el latido de frescura (D3) tenía **0 filas** —no era una elección entre fuentes, era una fuente que no existía—. Y de cinco «pendientes», dos (D3 y D5) no eran del dueño: CLAUDE.md dice que las de herramienta, diseño y proceso las toma quien desarrolla. **Cómo:** cada decisión del resumen lleva el dato medido HOY que la decide, con su control (el total no es cero, así que el cero dice algo), y se dice cuáles no le tocan a quien pregunta. Una decisión cuyo dato ya no es cierto se contesta mal.

**110. «Mídelo» se mide con el instrumento de la PANTALLA, y la primera cifra se ataca antes de publicarla.** *Origen: PM/0Sistemas, VAC.H1 — «H1 mídelo».* La escalera de precios rota se midió con el respaldo del propio kiosco (los mismos números que pinta el verificador), contrastado al centavo contra el endpoint en vivo. **La primera corrida dio 1,309 productos y era falsa:** la mediana del sobrecosto era $0.10 (redondeo) y los peores casos eran errores de unidad —un mayoreo de $14.64 sobre una pieza de $58, y uno de **$1** sobre un paquete de $22.64 cuyo «9.1 % de ahorro» se calculaba contra otra tabla—. Con controles quedaron **166** reales, más 199 que el propio código ya declara dudosos por unidad, contados aparte. **Cómo:** (a) un umbral bajo el cual la diferencia es redondeo; (b) el control de unidad contra el valor que se MUESTRA, no contra el porcentaje que trae el dato (ese porcentaje puede venir de otra fuente); (c) la clase que el código ya marca dudosa va en su propia fila; (d) revisar a mano los cinco peores antes de dar la cifra. Y una lista por producto con precios **no va al repo, que es público**: se entrega aparte.

**111. Lo que nadie va a hacer pronto se difiere CON NOMBRE; no se deja como ⚠️ que bloquea la fase.** *Origen: PM/0Sistemas, VAC — «acepta la revisión y que quede con su nombre».* La fase VAC estuvo un mes sin cerrarse porque `[VAC.ATERRIZAJE]` esperaba una revisión en el mostrador que no tenía fecha, mientras el roadmap ya la daba por entregada. Se aceptó la fase y la revisión pasó a su propio item, `[VAC.VISUAL]` ⏸️, con QUÉ se revisa, QUIÉN la aceptó así y QUÉ destraba (D5). **Cómo:** cuando el DoD de una fase espera algo sin dueño ni fecha, se le pregunta al dueño si la acepta sin eso; si sí, el pendiente sale a un item ⏸️ con su contenido, y la fase cierra.

**112. «Compruébalo» empieza por buscar quién ya resolvió la misma pregunta: reusar su lector y declarar a qué otras pantallas les cambia el dato.** *Origen: PM/0Sistemas, VAC.D4 — «D3 compruébalo».* La frescura por sucursal ya existía (`analytics.ods_branch_checks`, carril `ods_live_hot`, 9 de 9 sucursales revisadas hace menos de un minuto) y ya la usaban la existencia del vendedor y Cortes, con un lector propio (`lecturaDeSucursales`). Se exportó ese lector en vez de escribir la cuarta copia de la consulta (ADR-056). Y el endpoint que cambió (`/api/sucursales`) también lo lee `/tienda/caja`, que deja de decir «sin medir»: **se dijo en el PR**. **Cómo:** `git grep` de la tabla o el concepto antes de escribir la consulta; si hay lector, se reusa; y `grep` del campo que cambia (`datos_al`) para nombrar a todos sus consumidores.

**113. Antes de etiquetar un commit con un código del plan, revisa su espacio de nombres: una DECISIÓN no es un ITEM.** *Origen: VAC.D3/D4, error mío.* En el plan VAC «D2» y «D3» son decisiones, pero los items que las ejecutan se llaman `VAC.D3` («override manual, decisión D2») y `VAC.D4` («frescura, decisión D3»); `VAC.D2` es otra cosa (los códigos como vista). Etiqueté el código con el número de la decisión y se corrigió antes del commit. **Cómo:** `grep -n "VAC.Dn"` en el plan antes de usar el código; si el número ya nombra otra cosa, gana el del plan.

**114. Cuando le pidas a alguien levantar algo desde una copia de trabajo, dale el `cd` exacto, qué le falta a la copia y dónde está el original.** *Origen: observación del PM en MSP, 2026-11-19.* Pedí «levantá la API desde `C:\tmp\mspr`» y la persona preguntó **dos veces** «¿dónde está mi `.env`?»: la copia exportada no lo trae (son credenciales y no las copio yo), y yo no había dicho dónde estaba ni cómo copiarlo. Lo que va en el pedido: la ruta del original (`C:\proyectos\Suite MD\MegaDulces_Suite\.env`), el comando para copiarlo, el `cd` a la copia, el comando para levantar y qué tiene que decir el prompt antes de lanzarlo.

**115. «Ya está arriba» se verifica antes de medir: el `uptime`, el `dist/` de la copia y una ruta NUEVA que responda 401 y no 404.** *Origen: observación del PM en MSP, 2026-11-19.* Dos veces seguidas «ya está arriba» era la API del checkout compartido: la primera llevaba **17.5 h** (`uptime` 63,135 s en `/api/health`); la segunda se había compilado a las 09:35 en `MegaDulces_Suite/dist`, donde `requests/:id/decision` aparecía **0 veces**, y la copia no tenía `dist/`. Correr la matriz contra ella habría medido el código viejo: la prueba HTTP vale sólo con la API compilada DESDE la copia que se prueba. Las tres señales, antes de la primera prueba: `uptime` de segundos, `<copia>/dist/apps/api/main.js` con hora nueva y que contenga la ruta nueva, y la ruta nueva contestando 401 sin token.

**116. La matriz HTTP con el payload real —con su adjunto— prueba el ORDEN de las puertas, que el dominio no ve.** *Origen: MSP, 2026-11-19.* `puedeLevantarEnCola` tenía 31/31 y 6 mutantes en rojo, pero el alta subía los adjuntos al bucket **antes** de llamarla: la cajera con foto recibía «Almacenamiento no configurado» (400) en vez del 403, y en prod la Suite habría subido y descartado archivos de alguien que no podía levantar. Regla: un 403 sale antes de cualquier efecto (bucket, aviso, Kepler), como ya hacía `[MS.3.11]`; la transacción lo vuelve a verificar y es la que manda. En la matriz, mandá la negativa de permiso **con** el adjunto del formulario, no con el cuerpo mínimo.

**117. Una negativa HTTP exige su MENSAJE, no sólo el código.** *Origen: MSP, 2026-11-19.* Tres negativas «→ 400» (sin observaciones, sin sucursal, y la de permiso) salían verdes con el 400 del bucket. Es el mismo error que en la base —donde cada negativa ya exigía el NOMBRE de la restricción— una capa arriba. Cada `check` de una negativa compara el estado **y** una expresión de su mensaje (`/«Observaciones»/`, `/ubicación/`), y las que necesitan el adjunto usan el cuerpo que pasa la evidencia en ese entorno.

**118. Mutantes sobre una API viva (`nx serve` en modo watch): esperá el marcador del mutante en `dist/` Y el reinicio, y descartá la corrida que cruce un reinicio.** *Origen: MSP, 2026-11-19.* Tras editar, `dist/` se escribe ~13 s antes de que el proceso nuevo escuche: una corrida salió **0/0** y la siguiente terminó con `uptime` de 8 s. Además el login admite **5 intentos por minuto** (`@Throttle` de `auth-mt`) y la matriz usa 5: la corrida siguiente dio **39 rojos por 429**, todos en cascada. Lo que se hace: comentario `// MUTANTE-X` buscable en `dist/`, `uptime` antes y después de cada corrida, un minuto entre corridas, la prueba **aborta** si falta un token, y anota cada usuario **al insertarlo** (el que se creó antes del login fallido quedó huérfano en la base local). Al terminar: `grep -rn MUTANTE` en el código y en `dist/`.

**119. Antes de declarar ajeno un rojo del CI, medilo sobre la BASE del PR, no contra un `origin/main` que ya se movió.** *Origen: MSP #567, 2026-11-19.* `Lint & test` dio rojo por `primeng` (24 > 21). Un `git diff origin/main <rama>` de dos puntos me mostró dos `pButton` «agregados por mí»: eran de un commit de `main` posterior (`mkt-ranking`), y además `aria-label`. Lo que vale: atribuir con tres puntos (`git diff origin/main...<rama>`: mi diff suma **0**) y correr la compuerta sobre `git archive <merge-base>` (ya daba 24). Y si en el mientras `main` toma el mismo número que tu ADR (aquí ADR-122, por `[VER]`), el que entra se renumera (ADR-124) en una fusión, sin reescribir la rama.

**120. Cuando un cambio hace que el sistema deje de hacer algo que antes hacía, el PORQUÉ lo declara el servidor: la pantalla que lo infería se vuelve mentirosa.** *Origen: P2.9 paso 4, 2026-11-20.* FEFO pasó a fechar en la unidad base y a NO fechar sin factor. La pantalla deducía el motivo de «no se fechó» (sin producto → «no está en el catálogo»; con producto → «no hay existencia sin fecha»): con la conversión habría dicho «no hay existencia» de un renglón con 1,000 sin fechar al que sólo le faltaba el factor de Kepler. Antes de pedir revisión de un cambio así: `git grep` de quién muestra el resultado (aquí `estadoFefo`, en 3 pantallas), persistir el motivo junto al dato (`fefo_motivo`, con CHECK), y una negativa que pruebe que la frase vieja ya **no** sale.

**121. Una especificación que llega de afuera se mide contra lo que ya existe, y su plan sube al Tablero PM ANTES del código.** *Origen: observación del PM en `[MDT.4]`, 2026-11-19 — «antes de continuar elabórame todo el plan de trabajo para subirlo al Tablero PM».* La spec proponía «solicitudes a un área» como módulo nuevo en `/vales`. Medida contra el repo, contradecía D8b de `FASE_MDT` («la Mesa es la cola de solicitudes a un área») y repetía lo que la Mesa ya hace: colas, categorías, coordinación, evidencia y avisos. El PM decidió reorientarla a la Mesa (D1) y pidió el plan completo antes de seguir: quedó como `MS.9` en la tarjeta #98 del Tablero PM, con lo medido en prod ese día (Mantenimiento: 4 solicitudes, 0 cerradas) y las decisiones D5–D7 para Edgar. Escribirla primero habría abierto un segundo lugar para la misma cola (ADR-056). **Cómo:** `git grep` del concepto y de las tablas que la spec propone; si un módulo ya lo cubre, se plantea como decisión «reorientar» con recomendación; el plan —capas, items, decisiones abiertas y cifras medidas hoy— va al Tablero; el doc de fase y los items del tracker se escriben cuando el dueño lo aprueba.

**122. Un commit de documentación a `main` también es rama + PR: la autorización se pide así, no como «push».** *Origen: cierre de `[MSP]`, 2026-11-21.* Propuse «un commit de docs en `main`», lo armé fuera del árbol y el `pre-push` pasó; GitHub lo rechazó: `GH006: Protected branch update failed … 2 of 2 required status checks are expected` (`Build & typecheck` + `Secret scan`). Pedir después la rama y el PR costó otra vuelta con el usuario. **Cómo:** al proponer el cierre, decí «rama `docs/<tema>` desde `origin/main`, PR detallado y merge a mano en cuanto pasen los dos checks obligatorios» (skill `entrega` §1: un PR de docs pierde la carrera con `--auto`); la rama se borra al fusionar. Así entró #589.

**123. Para destrabar un PR en conflicto mientras `main` está rojo, resolvé el choque EN la rama; no le fusiones `main`.** *Origen: #539 `[MSH.4]`, 2026-11-21.* #539 estaba DIRTY porque `main` metió `test-newdb-presupuestos.js` en el mismo hueco de `database/run-all-tests.js`. La fusión de `main` a la rama no se pudo empujar: el `pre-push` cuenta como tuyos todos los archivos que cambian entre la rama remota y tu commit (`archivosDelPush` en `scripts/gate-push.js`), así que una fusión le suma los de `main`, y `main` ya estaba rojo en `check:motion` (48 → 49, `panel-lateral.component.css`, CI de `709c0e129`). Entró un commit de un renglón (`e2260b1c0`, el registro de RH baja debajo de `mantenimiento-seed`) y GitHub pasó a MERGEABLE, con los dos checks obligatorios en verde. **Cómo:** (a) el commit mínimo que quita el choque, nunca `--no-verify`; (b) comprobá que fusiona limpio con `git --attr-source=4b825dc642cb6eb9a060e54bf8d69288fbee4904 merge-tree --write-tree --name-only <rama> origin/main` (el árbol vacío apaga `merge=union`, que GitHub no aplica); (c) el CI del PR corre sobre `refs/pull/N/merge`, o sea contra el `main` del momento; (d) declaralo en el PR: «fusionar `main` antes de revisión» queda pendiente hasta que `main` esté verde en esa compuerta.

**124. En el plan, la migración va «después del merge y antes de soltar»; nunca «antes del merge».** *Origen: `[RE.ETQ]` y `[MSP]`, la misma semana.* Dos planes lo escribieron al revés: `RE.ETQ` lo corrigió dentro de #571 y `FASE_MSP` en el PR de su cierre. `aplicar-migracion.sh` se niega a aplicar un archivo que no está en `origin/main` —la compuerta que evita el caso del 2026-10-08—, así que «antes del merge» no se puede cumplir, y quien siga el plan al pie de la letra se frena o busca cómo saltarse la compuerta. En MSP se hizo bien a pesar del plan: merge a las 18:28 UTC, migraciones a las 19:35 UTC (batch 1213 y 1214). **Cómo:** el paso de despliegue de un plan dice merge → `ci-green` → `aplicar-migracion.sh` una por una → `soltar.sh` → `/api/health` (skill `entrega`).

**125. Un job informativo en verde no dice que tus suites pasaron: compará sus ❌ contra los de `main` y explicá cada uno que sólo esté en tu PR.** *Origen: #539 `[MSH.4]`, 2026-11-21.* `Pruebas contra Postgres real` sale `success` aunque fallen suites, porque es medición y no bloquea: en #539 y en `main` había **242 ❌** cada uno. Al compararlos, uno solo era del PR: `PRV.2` («ninguna cola exige aviso todavía») se pone rojo porque la siembra de RH crea la cola `rh` ligada al aviso `rh`. Estaba rojo desde la primera corrida del PR (2026-11-12) y nadie lo vio en 9 días; en el cierre de este ciclo estuve a un renglón de escribir «Postgres en verde». **Cómo:** bajá los logs de los dos jobs (`gh api --allow-escape-sequences …/actions/jobs/<id>/logs`), quedate con las líneas `❌`, quitá la hora y la duración, y `comm -13 main pr`. Cada renglón que quede es tuyo hasta que demuestres lo contrario; el que sólo está en `main` (aquí `VERDAD_ABSOLUTA 19`) se nombra como inestable o ajeno, no se calla.

**126. Antes de prometer que un flujo «ya cabe en lo que hay», recorré el camino EN LA PANTALLA: de dónde sale cada lista que la persona va a elegir.** *Origen: `[MSP.5]`, 2026-11-24.* Propuse un piloto «sin código» con Trasladar + Orden de servicio. El servidor sí aceptaba trasladar a Presupuestos (D8), pero el diálogo «Transferir a otra área» armaba su lista con el **catálogo de «Nueva solicitud»**, que esconde Presupuestos a quien no está en sus 3 puestos: la coordinación de TI nunca la habría visto. Lo encontré al escribir la guía, antes de empujar, y hubo que construir `[MSP.5.0]`. **Cómo:** por cada paso del flujo, abrí el componente y seguí de qué endpoint sale el selector (`grep` de la señal que alimenta el `p-select`); si reusa la lista de OTRA acción, hereda sus filtros. Una acción que no es «levantar» necesita su propia lista.

**127. El `cd` va DENTRO del bloque de comandos, no en la frase de arriba.** *Origen: `[MSP.5.0]`, 2026-11-24 (afina el 114).* Escribí «desde `C:\tmp\msp50`» en la frase y en el bloque sólo `npm run api`: la API se levantó desde el checkout compartido, y la ruta nueva contestó **404**. El punto 115 lo cazó antes de medir. **Cómo:** cada bloque que le pidas correr a alguien empieza con `cd <ruta exacta>`, y después de su «ya está arriba» comprobá una ruta NUEVA (401 y no 404) antes de cualquier prueba.

**128. Una copia de `main` puede necesitar paquetes que el `node_modules` compartido no tiene: instalalos SÓLO en la copia, nunca con `npm install` en el checkout compartido.** *Origen: `[MSP.5.0]`, 2026-11-24.* La vista de la copia no levantaba (`ERR_CONNECTION_REFUSED`): `main` ya usaba `qrcode-generator` (lo trajo #610 ese mismo día) y el `node_modules` enlazado no lo tenía. Un `npm install` en el checkout compartido habría reacomodado los paquetes de todas las sesiones según un `package-lock` viejo. **Cómo:** antes de pedir que levanten la copia, corré `node scripts/check-template-types.js` en ella: un `TS2307 Cannot find module` es un paquete que falta. Ponelo en `<copia>/apps/<app>/node_modules/<paquete>` (`npm pack <paquete>@<versión de main>` + `tar -x`) y comprobá con `require.resolve(..., { paths: [<archivo que lo importa>] })` que resuelve desde ahí.

**129. Para probar en pantalla un flujo de coordinación, creá un coordinador sintético SIN god-mode; y recordá que el límite de inicios de sesión lo comparten la pantalla y la prueba HTTP.** *Origen: `[MSP.5.0]`, 2026-11-24.* Las cuentas locales (`felipe_galvan`, `prueba_cortes`) son superadmin, y por D7 un superadmin no da dictamen aunque sea miembro de la cola: el «Autorizar» de la pantalla se estrelló con un 403. Hizo falta un `local_msp5_coord` sintético, con permisos y membresía, que se borra con el mismo `--borrar` de los datos de prueba. Después, la prueba HTTP se cortó con un **429** porque los inicios de sesión de la prueba en pantalla gastaron el cupo de 5 por minuto. **Cómo:** una corrida cortada por 429 es **NO MEDIDA**, no roja: esperá un minuto y volvé a correrla. Y lo que el superadmin ve y una persona común no (las notas internas, el botón del dictamen) se prueba con la prueba HTTP y su usuario sin privilegios, no se da por visto en la pantalla.

**130. La evidencia en pantalla de un repo PÚBLICO no se commitea en el repo: va al repo privado del PM y se enlaza desde el PR.** *Origen: `[MSP.5.0]`, 2026-11-24.* GitHub no deja adjuntar imágenes a un PR desde la terminal, y el navegador automatizado sólo escribe dentro de `.playwright-mcp/` (ignorado por git). Las capturas se movieron a una carpeta de evidencia y se subieron en **un solo commit** a `edgarcg-01/MegaDulces_PM`, en `evidencia/<código>/`, con un `LEEME.md` que dice qué muestra cada una y qué no se midió. El PR y la tarjeta las enlazan. **Cómo:** sólo datos sintéticos de la base local, nunca de prod; nombrá las capturas por paso (`01-…`, `02-…`); y si una captura enseña un defecto ajeno al PR, decilo como hallazgo con su deuda con nombre, no lo escondas.

**131. «Confirma que la fuente sea el ODS» se contesta recorriendo el camino DATO POR DATO, y se prueba con un cambio real del dueño del dato.** *Origen: PM/0Sistemas, VAC.D1 — «para que al momento de actualizar Compras no tengamos problemas».* En el verificador, precio y presentaciones venían del ODS en vivo, pero el mayoreo pasaba por `commercial.product_label_prices`, una tabla que recalcula un importer **sin latido**: ese día iba al día, y si se detenía nadie se enteraba. El testigo que lo confirmó no fue una lectura del código: Compras limpió el 18016 en Kepler, el ODS lo trajo, la tabla se recalculó y prod lo mostró sin desplegar nada. **Cómo:** una tabla por dato (de dónde sale, por qué carril, cada cuánto, quién lo escribe y si deja latido); un intermediario sin latido es un riesgo aunque hoy cuadre; y la prueba es un cambio real seguido hasta la pantalla.

**132. «Está inventado» se arbitra con dinero antes de decirlo: el número puede existir en el ERP y no cobrarse nunca, o cobrarse con otro nombre.** *Origen: PM/0Sistemas, VAC.PAQ.1 — «nos está mostrando información inventada».* El «paquete» del 18016 no lo inventaba la Suite: Kepler tenía escalones de una unidad `PAQ` que el producto no tiene. Contra lo cobrado (regla 10), en 606 de 620 productos esos precios nunca se cobraron en 60 días, y en **14** sí, pero a la PIEZA. Un primer conteo mío tomó como cobrados 44 renglones a $123.50 que eran la caja prorrateada de la lista vieja (el escalón era $123.51): la tolerancia de un centavo mezcló dos hechos. **Cómo:** contra los renglones de venta (`kdm2`: `c12` cobrado, `c66` lista, `c9` cantidad), sólo cuenta lo que ÚNICAMENTE explica el precio sospechoso; y antes de quitar algo de pantalla, buscar el caso donde quitarlo sería una regresión (aquí el PAQ real de factor 1, `95684`).

**133. Un cambio en un servicio corre también las pruebas de la PANTALLA que lo leen como texto.** *Origen: VAC.PAQ.1, error mío.* `verificador-procedencia.spec.ts` (en `apps/view`) lee `kp.service.ts` como texto; cerré `[VAC.PAQ.1]` corriendo sólo `apps/api` y un candado (`et.mayoreo.map(compactarTier)`) quedó rojo en el commit local. **Cómo:** `git grep -l "<archivo-del-servicio>" -- '*.spec.ts'` antes de commitear, y correr todas las suites que lo nombran, de cualquier app.

**134. «Ya lo fusioné» se verifica con testigos antes de contestar, y la respuesta dice cuál faltó.** *Origen: PM/0Sistemas, #627 — «ya lo fusioné, revisa si llegó a prod».* El PR seguía **abierto**: cero eventos de merge en su historial, `main` sin una sola línea del cambio, `ci-green` y `prod-release` sin contenerlo. Contestar «aún no se despliega» habría mandado a buscar el problema en el carril de entrega, cuando faltaba el primer paso. **Cómo:** `gh pr view <n> --json state,mergedAt,mergeCommit`, `git merge-base --is-ancestor <merge> <ci-green|prod-release|commit de /api/health>` y un `grep` del cambio en `origin/main`; se reporta el PRIMER testigo que falla (punto 102), con lo que sigue después de él (fusionar → sellar → soltar → `/api/health`).

**135. Un PR que toca tracker, log o CHANGELOG se fusiona EN CUANTO sale verde, y quien lo lleva lo vigila hasta entonces.** *Origen: PM/0Sistemas, #627 — «arréglalo, monitorea y me avisas».* En una tarde: el CI salió rojo porque `main` estaba roto por otro equipo (un componente cableado sin versionar), y después el PR quedó `DIRTY` **dos veces** porque `main` avanzó con commits que tocaban el tracker y el log (GitHub no aplica `merge=union`, punto 86). **Cómo:** (a) si el rojo es de `main`, se confirma contra `main` y, cuando `main` vuelve a verde, un commit vacío relanza el CI (no hace falta fusionar si no hay conflicto); (b) si queda `DIRTY`, se rehacen los docs sobre el `main` nuevo y se empuja un commit de fusión con ese árbol, sin unir a mano (punto 81); (c) cada empuje se confirma con `gh run list --branch` sobre el SHA nuevo; (d) se avisa «listo» sólo con las obligatorias en verde y `MERGEABLE`, y se pide fusionar ya.

**136. Sólo Edgar fusiona: el aviso de «listo» es para él, y hasta que fusiona, quien abrió el PR lo mantiene fusionable.** *Origen: PM/0Sistemas, #627 — «el detalle es que no podemos fusionar ni mergear, sólo Edgar».* Medido ese día: `edgarcg-01` es administrador del repo y `0SistemasMD` tiene escritura. Mi aviso de «listo para fusionar» iba dirigido al usuario, que no puede fusionar, y el PR esperó: en las 22 h que estuvo abierto (2026-11-25 20:55 → 11-26 18:59 UTC) quedó en conflicto cuatro veces. **Cómo:** el «listo» va en un comentario del PR dirigido a Edgar —con su `@` sólo si el usuario lo autoriza— o en un texto que el usuario le pasa: el SHA, las dos obligatorias en verde, `MERGEABLE`, si trae migraciones y en qué orden se sueltan. Mientras tanto aplica el 135.

**137. Cuando lo que falta en pantalla es un dato maestro de otra área, se le entrega la LISTA a su dueño; la pantalla no lo rellena.** *Origen: PM/0Sistemas, `89036` — «revisando con Compras es una actividad que les toca; dame la lista … para que los revise Compras».* El `89036` no mostraba mayoreo «desde 3» porque en Kepler ninguno de sus escalones tenía descuento: la pantalla decía la verdad. Rellenar un «desde 3» por regla habría publicado un precio que la caja no cobra (regla 10, punto 132). Con el mismo instrumento de la pantalla había **538** productos cuyo primer descuento empieza en 6 o en 10 y **245** sin descuento en ningún escalón; las dos listas fueron a Compras en CSV, **fuera del repo público**. El testigo fue el propio reporte: el 2026-12-02 el `89036` ya publicaba «desde 3 paquetes, $17.76» en prod, sin desplegar nada. **Cómo:** (a) contar cuántos más están igual; (b) la lista va al dueño del dato con la consulta que la armó, nunca al repo; (c) en el repo quedan la cifra y la deuda con nombre; (d) cuando el dueño avisa, se vuelve a medir el caso del reporte.

**138. Un pedido que choca con una decisión anterior se cumple respetando el MOTIVO de esa decisión, y su prueba negativa se conserva y se amplía.** *Origen: PM/0Sistemas, `[VAC.HIS.1]` — «una opción del historial que muestre los códigos que se pasan … en pequeño y en forma discreta».* El 2026-09-14 se quitó del verificador el feed de «últimas consultas», porque cualquiera que pasaba por el mostrador leía qué escaneó el cliente anterior y a qué precio. Un historial nuevo podía reabrir eso sin que nadie lo notara. **Cómo:** antes de diseñar, `git grep` del concepto en tracker, ADR y specs (aquí, la negativa que exige que no exista `.vf-feed`); escribir en una línea el motivo de la decisión; cumplir el pedido sin ese motivo (cerrado por omisión, sólo códigos —ni precio ni nombre—, en memoria, los últimos 20); y la prueba de entonces se queda, ahora exigiendo además que arranque cerrado y que, abierto, no salgan precio ni nombre.

**139. Un decode de Kepler se importa del primitivo, no se copia; y cuando el documento lo corrige, se buscan todas las copias.** *Origen: `[VAC.COD.1]`, encontrado por un pedido de pantalla, no por una compuerta.* `ERP_KEPLER.md` §3.y.4 corrigió las casillas de código el 2026-10-06; el buscador de producto del servidor lo adoptó el 2026-11-14 (`KDII_CASILLAS_DE_CODIGO`) y el verificador siguió con su copia de agosto, sin `c102` y con `c96` «sin unidad». Medido el 2026-12-02 (tiendas 01–08): escanear el paquete daba el precio de la pieza en **235** productos y **71** salían «no encontrado». **Cómo:** antes de leer una casilla de `kdii`, `git grep -nE "\bc(7|82|85|93|95|96|102)\b" -- apps libs` y usar `KDII_CASILLAS_POR_PRESENTACION`; quien corrige un decode en el documento barre las copias en el mismo PR o las deja como deuda con nombre en el tracker.

**140. Una prueba de componente asevera el `textContent`, no lo que se ve: Angular quita los espacios entre elementos.** *Origen: `[VAC.COD.1]` y `[VAC.HIS.1]`.* Con `gap` los códigos se veían separados, pero el texto real era «Pieza0060017506174512248» para el lector de pantalla y al copiar. Lo cazó la prueba que leía el texto, no la vista. **Cómo:** separar con `&ngsp;` o con texto real, y aseverar la cadena con sus espacios.

**141. Una cifra que dos pantallas publican sale de la MISMA vista y la arma la MISMA función; antes de arreglarla en una, se busca quién más la publica.** *Origen: `[VAC.MAY.1]`, un reporte del mostrador (`70500`, «el mayoreo sale mal»).* La etiquetera armaba el mayoreo con `analytics.v_label_presentations`, que tiene una fila por presentación, el tramo de mostrador y un veredicto. El verificador lo armaba con `analytics.v_label_prices`, dos columnas con los niveles aplastados. Los arreglos del verificador (`[TDA.4]`, `[VAC.PAQ.1]`, `[VAC.CUB.1]`) parcharon la segunda, y nadie vio que, desde el 2026-10-07 (`[ETQ.NIV.1]`), la primera ya resolvía lo que faltaba. Medido el 2026-12-23 (tiendas 01–08), al pasar a una sola regla cambian 216 pares producto × tienda, y 7,442 productos ganan el escalón de su caja. **Cómo:**
- `grep` del nombre de la cifra en `apps/api` y `services/` antes de tocarla;
- si sale de dos lugares, se elige uno y el otro queda como deuda con nombre;
- la regla va en una función pura que importan los dos caminos (en vivo y sin red), no en dos copias.

**142. Al cambiar la fuente de una regla, toda prueba de «no se publica» lleva un control que SÍ se publica.** *Origen: `[VAC.MAY.1]`.* Con la vista nueva, los fixtures de las guardas de `[TDA.4]` ya no traían filas, y «sin umbral no se publica» daba verde porque no había nada que publicar. Una prueba negativa sin su positivo pasa igual con la guarda rota. **Cómo:** en la misma prueba, un caso con todo igual salvo la condición, que sí sale. Y una mutación: la guarda apagada tiene que poner algo en rojo (aquí, 4 pruebas).

**143. Al pasar una tarjeta del Tablero (privado) a un doc del repo (público): fuera nombres, cuentas y hallazgos de seguridad abiertos, y antes se busca si el código del item ya existe.** *Origen: `[MS.9]`, tarjetas #35, #98 y #118.* La #98 traía 35 nombres con su cuenta y el detalle de hallazgos de seguridad abiertos de la Bitácora de Apps Script, que sigue en uso. Además, el código MS.9 ya figuraba en el post-MVP de octubre con otro significado. **Cómo:**
- nombres y cuentas pasan a puesto y conteo, con «en la tarjeta» donde haga falta;
- un hallazgo de seguridad abierto se nombra («hay hallazgos; están en la tarjeta») sin describirlo;
- `git grep -n "<código>" -- docs` antes de usar un código en el repo; si ya existía, se anota en los dos lugares.

> 🤖 Los comentarios de `nx-cloud` («AI Fix») en los PR son ruido del bot (la organización de Nx Cloud está deshabilitada): no son feedback ni hay que atenderlos.

---

### 8.1 Si trabajás con varias sesiones de Claude en la MISMA carpeta

Esto aplica a la máquina de trabajo de Edgar, no a los devs remotos. **Medido el 2026-10-02:
11 sesiones sobre el mismo árbol, el mismo `.git/index` y la misma rama.**

Git tiene **una sola rama activa por árbol de trabajo**. No es una convención: es físico. Así
que todo lo de abajo sale de daños reales, no de preferencias.

**1. Nadie hace `git switch`.** Una sesión fija la rama del día; el resto trabaja donde esté.
Un `switch` arrastra a las otras diez a mitad de su tarea, en silencio.
*Pasó dos veces el 2026-10-02 en una sola sesión*: la primera la movió de `main` a
`integra/trabajo-local-2026-10-02`; la segunda, de vuelta a `main` — y **dejó dos commits de
compuertas en la rama que quedó atrás**, con los archivos desaparecidos del disco. El
`post-checkout` existe para que eso se vea en el acto en vez de descubrirse comparando SHAs.

**2. Commitear SIEMPRE con pathspec:** `git commit -q -F msg -- ruta1 ruta2`.
El índice es compartido: un `git commit` sin rutas se lleva lo que otra sesión dejó stageado.
Antes de cada uno: `git diff --cached --stat`.

**3. Sincronizar a diario, no al final.** Los conflictos no vienen del volumen, vienen de la
**edad**: los 5 PRs abiertos del mismo día estaban `CLEAN` y el único de 3 días, `DIRTY`.
El `post-checkout` avisa pasados **20** commits de divergencia — umbral medido, no estimado:
con **42** costó **9 conflictos** traer **4** commits remotos.

**4. Resolver conflictos por BLOQUE, nunca por archivo.** `git checkout --ours/--theirs` toma
el archivo **entero** y tira lo que el otro lado cambió en zonas que ni estaban en conflicto.
*Medido en `ops/prod/deploy.sh`*: `--ours` habría borrado `SERVICIOS_DEF="registry backup"` y
el cambio a `pgprod.sh`, que no tenían nada que ver con el bloque en disputa.

**5. Antes de descartar un lado, probá que el otro es superconjunto.**
`git log --oneline <rama-A> -- <archivo>` contra `<rama-B>`. Así se salvaron 300 líneas de
`commercial-analytics.service.ts`: una rama traía `IG.7→IG.8→IG.9→IG.10` y la otra la foto
vieja de `IG.7`; «el que tiene más líneas gana» habría acertado por casualidad, y la próxima no.

**6. Un solo nombre para la rama de integración.** Hoy conviven cinco formas
(`integrate/local-*`, `integrate/local-5-*`, `integra/trabajo-local-*`, `integra/pendientes-*`,
`integra/todo-*`) porque cada sesión inventa la suya. **La forma es `integra/<tema>-<AAAA-MM-DD>`.**

**7. Lo que NO está versionado puede ser trabajo ajeno en vuelo.** Antes de borrar un `.tmp-*/`
o un `.txt` suelto de la raíz, mirá `git status`: si no es tuyo y no está en git, es de otra
sesión. *El 2026-10-02 una sesión borró 4 capturas que `docs/CAOS_CASH_SYSTEM.md` cita por
nombre; commitear ese borrado habría dejado el doc apuntando a archivos inexistentes.*

**Antes de pedir review, localmente:**
```bash
npx nx affected -t lint          # lint de lo que tocaste
npx nx affected -t test          # tests de lo que tocaste
npx nx run-many -t build -p api view portal vendor --configuration=production
```

---

### ⚠️ Qué está forzado de verdad hoy, y qué no — medido el 2026-09-30

No hay ninguna protección del lado de GitHub. **Ninguna.** El repo pasó a privado y la cuenta está
en plan free, así que GitHub responde `403` tanto a `branches/main/protection` como a `rulesets`:

> *"Upgrade to GitHub Pro or make this repository public to enable this feature."*

Esto **no es un descuido de nadie**: la compuerta no existe porque el plan no la incluye. La línea
que antes decía *"`main` está protegida"* quedó de cuando el repo era público — y era falsa desde
entonces, porque aun con protección `required_status_checks` estaba en `null`.

Lo que eso costó, medido sobre los 30 días previos:

| Qué se midió | Resultado |
| --- | --- |
| Commits a `main` que entraron por **push directo**, sin PR | **~58 de 60** |
| De los últimos 20 pushes a `main`: **rojos** | **15** |
| …de esos mismos 20: **verdes** | **1** |

El CI **no está roto** — corre y atrapa defectos reales. El problema es que corre *después* del
merge, sobre la rama de la que se deploya.

⛔ **Y no va a haber protección de GitHub: la cuenta no pasa a Pro** (decisión del 2026-09-30).
Esto no es un pendiente, es el escenario definitivo. Volver el repo a público también la
desbloquearía, y se descartó: los docs traen IPs internas, hostnames de DB y cifras del negocio.

**Entonces la compuerta se mueve a donde SÍ somos dueños — hay dos, y sólo una manda:**

| | Dónde vive | Fuerza |
| --- | --- | --- |
| **`.githooks/pre-push`** (§8.0) | tu máquina | **Débil.** Se evade con `--no-verify` y no existe para quien no corrió `npm run hooks:install`. Sirve por rapidez: te dice en 2.5 s lo que el CI te diría en 5 min. |
| **`[CI.SELLO]`** | el servidor `md` | ⭐ **Fuerte.** Nadie la evade. |

⭐ **Cómo funciona `[CI.SELLO]`**: producción dejó Railway el 2026-09-22 y hoy la despliega
`ops/prod/auto-deploy.sh` desde `md`. Cuando el CI pasa `build` + `secret-scan`, el job `sellar`
mueve la rama marcadora **`ci-green`** al commit probado. El auto-deploy **se niega a desplegar un
commit que `ci-green` no haya bendecido**.

O sea: **`main` puede ponerse roja, pero lo rojo no llega a producción.** El merge no está
protegido; el despliegue sí. Es menos de lo que daría Pro, y es lo que se puede tener gratis.

- Qué frena: build roto (el código no compila) · secreto filtrado. Nada más.
- Qué **no** frena, a propósito: lint, tests y compuertas de estilo (`verify`). Hoy están rojos por
  deuda preexistente, y exigirlos dejaría a producción sin despliegues desde el primer día. Se
  declaran en el CI. Apretar esto exige antes partir `verify` en dos y medir.
- Si el CI todavía no terminó, el deploy **espera** (reintenta cada 5 min); recién a los 30 min lo
  considera falla y grita en Salud BD.
- Escape de emergencia, en `md`: `AUTO_DEPLOY_SIN_CI=1 sh ~/ops/prod/auto-deploy.sh`.
- El candado tiene su propia prueba, con dos casos negativos: `npm run check:compuerta-ci`.

**Y sigue habiendo una cosa que sólo hace una persona:** mirar el CI antes de aprobar un PR.
`ci-green` cuida producción, no la calidad de lo que entra a `main`.

---

### 8.1 Si clonaste el repo ANTES de tener acceso de escritura

⚠️ El repo **era** público y hoy es **privado** (y además se renombró a `MegaDulces_Suite`). Si
clonaste en esa época sin ser colaborador, tus commits
probablemente quedaron en tu `main` local, que **no se puede empujar** (está protegida). Los cambios
no se pierden; hay que moverlos a una rama.

```bash
# 1. Aceptá la invitación de colaborador que te llegó por correo (o en
#    https://github.com/edgarcg-01/MegaDulces_Suite/invitations). Sin eso, el push rebota con 403.
#
#    ⚠️ El repo se renombró: si tu clon es viejo, tu `origin` todavía dice `Trade_marketing`.
#       GitHub redirige, pero conviene corregirlo:
#         git remote set-url origin https://github.com/edgarcg-01/MegaDulces_Suite.git

# 2. Mirá qué tenés: commits propios en main local + lo que no esté commiteado.
git log --oneline origin/main..HEAD      # tus commits que no están en el remoto
git status --short                        # lo que aún no commiteaste

# 3. Pasá TODO eso a una rama con nombre (no pierde nada: sólo mueve el puntero).
git switch -c feat/<descripción-corta>

# 4. Si te quedaron cambios sin commitear, commiteálos ahora en la rama.
git add <archivo> [<archivo>...]          # archivo por archivo — NUNCA `git add -A`
git commit -m "feat([CÓDIGO]): descripción"

# 5. Devolvé tu main local a donde está el remoto, para no arrastrar divergencia después.
git fetch origin
git switch main && git reset --hard origin/main
git switch feat/<descripción-corta>

# 6. Empujá la rama y abrí el PR.
git push -u origin feat/<descripción-corta>
gh pr create --base main --fill
```

⚠️ **`git add -A` no**, nunca. En este repo varias personas editan el mismo working tree y los mismos
archivos; barrer todo con `-A` se lleva trabajo ajeno al commit. Pasó **cuatro veces** en una sola
sesión de trabajo. Verificá `git diff <archivo>` antes de agregarlo.

⚠️ **Antes de crear una migración**, mirá `public.knex_migrations` en **prod**, no sólo el filesystem:
con 4 personas los timestamps chocan, y una migración puede estar aplicada sin que el archivo exista
en tu clon (ver `docs/GOTCHAS.md`).

---

## 9. Troubleshooting rápido

| Síntoma | Causa / fix |
|---|---|
| `nx serve api` → `ENAMETOOLONG` (Windows) | Usar `nx build api && node dist/apps/api/main.js`. |
| Query devuelve 0 rows sin error | Falta `TenantKnexService.run()` (RLS forzado). |
| Migración crashea el boot / "directory corrupt" | Alguien borró/renombró una migración aplicada. **No borrar migraciones aplicadas.** |
| `@Cron` corre 6 horas tarde | Falta `timeZone: 'America/Mexico_City'` en el decorador. |
| Dinero llega como string y rompe cálculos | Postgres `numeric` → string en JS. Envolvé en `Number()`. |
| `npm ci` se cuelga bajando Chrome | Prefijá `PUPPETEER_SKIP_DOWNLOAD=true`. |
| El build pasa en local pero rompe en CI | Verificá con `--configuration=production` (budgets de Angular + TS estricto). No confíes en `nx serve`. |
| Nx cachea un resultado viejo | Agregá `--skip-nx-cache` para forzar el rebuild real. |

---

## 10. Reset de entorno

```bash
npm run dev:down            # baja los contenedores (conserva data)
npm run dev:reset           # baja + BORRA volúmenes + vuelve a levantar limpio
```

---

**¿Algo faltó o quedó desactualizado?** Editá este archivo en tu PR. Un onboarding que miente es peor que no tener onboarding.
