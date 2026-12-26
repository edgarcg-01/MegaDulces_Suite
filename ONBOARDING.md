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

> ⛔ **La API no se compila ni se levanta en local sin autorización del lead** («Nunca» 3 de [`CLAUDE.md`](CLAUDE.md)): compila
> el CI. Lo que sigue sobre la API es para cuando esa autorización existe. El frontend sí se levanta (`npm run view`).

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

Están en [`CLAUDE.md`](CLAUDE.md): los once «Nunca», el carril y las 16 leyes. Tu Claude las carga solo; vos leelas una
vez completas. Las trampas técnicas ya vividas (RLS, transacciones, migraciones, permisos, dinero, cron) están en
[`docs/GOTCHAS.md`](docs/GOTCHAS.md): **leelo antes de tocar la base o un permiso.**

### 🔐 Secretos
- El `.env` real **nunca** se commitea. Sólo `.env.example`, sin valores.
- Las llaves y conexiones de producción se piden al lead por un canal seguro, **no** por chat ni commit.
- Si se expone una credencial, **se avisa al lead y se rota de inmediato**.

---

## 7. Orientar a tu Claude (la primera vez)

Decile: *«Leé `ONBOARDING.md` §7 y seguilo.»* Y para Claude, en este orden:

1. **Leé** [`CLAUDE.md`](CLAUDE.md), [`ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`GLOSSARY.md`](docs/GLOSSARY.md) y
   [`GOTCHAS.md`](docs/GOTCHAS.md).
2. **Según la tarea, leé además:**

   | Vas a tocar… | Leé primero |
   |---|---|
   | La base, consultas o RLS | `GOTCHAS.md` §1 a §3 y [`ARQUITECTURA_DATOS.md`](docs/ARQUITECTURA_DATOS.md) |
   | Un permiso o un papel | `GOTCHAS.md` §4 y [`MATRIZ_ACCESOS.md`](docs/MATRIZ_ACCESOS.md) |
   | Datos del ERP, finanzas o compras | [`ERP_KEPLER.md`](docs/ERP_KEPLER.md) y [`UNIDADES_DE_MEDIDA.md`](docs/UNIDADES_DE_MEDIDA.md) |
   | Una cifra que alguien va a leer | [`VERDAD_ABSOLUTA.md`](docs/VERDAD_ABSOLUTA.md) |
   | Una pantalla | la skill [`diseno`](.claude/skills/diseno/SKILL.md) |
   | Una fase | su documento en `docs/IMPLEMENTACION/FASES/` |

3. **Quedate con estos seis modelos**, que no son obvios:
   - **RLS.** Toda tabla de negocio tiene `tenant_id` y seguridad por renglón. Sin `TenantKnexService.run()`, la
     consulta devuelve **cero filas sin error**.
   - **Dominios aislados.** Los `libs/*` no se importan entre sí: se comunican por puertos cableados en
     `apps/api/src/composition/*`.
   - **El ODS es la fuente.** Los datos del ERP se leen de `kepler_ods` por vista, no de la base de la sucursal.
   - **La petición entera va en UNA transacción.** Un `try/catch` que se traga un error de base y sigue consultando
     termina en `25P02` o en un rollback silencioso. Se usa un SAVEPOINT.
   - **Un permiso nuevo toca varios lugares** (`GOTCHAS.md` §4). Si falta uno, da 403 o deja una puerta que rebota.
   - **Una migración aplicada no se borra ni se renombra**: la API deja de arrancar («directory corrupt»).
4. **Al terminar, resumile a tu dev en 5 o 6 líneas** qué es el proyecto, cómo se divide, cuál es su área y las trampas
   que más le importan.

La memoria de Claude (`~/.claude/`) es de tu máquina y no se comparte. Lo que debe saber el equipo va a `docs/`.

---

## 8. Cómo entra un cambio (equipo de 4)

El carril está en [`CLAUDE.md`](CLAUDE.md#el-carril-una-sesión-un-worktree-un-pr) y vale igual para los cuatro. Paso a paso:

```bash
git fetch origin
git worktree add --no-track -b <tema> .claude/worktrees/<tema> origin/main
cd .claude/worktrees/<tema>                           # y ahí se abre Claude Code
# ...trabajar, y por cada avance:
git commit -m "feat([CÓDIGO]): qué cambia" -- <rutas>
git fetch origin && git merge origin/main             # al final, y se vuelve a probar lo afectado
npx nx affected -t lint && npx nx affected -t test
git push -u origin <tema>
gh pr create --base main
# cuando el PR entró, desde la carpeta principal:
git worktree remove .claude/worktrees/<tema> && git branch -D <tema>
```

- ⛔ **`--no-track` no es adorno.** Sin él la rama nace siguiendo a `origin/main`, y un `git push` con otra configuración
  apunta a `main`.
- ⛔ **No enlaces `node_modules` ni copies el `.env` al worktree.** Las dependencias se resuelven solas desde la carpeta
  principal, y borrar un worktree con un enlace adentro ya destruyó las de todas las sesiones.
- **Lo que no está commiteado es lo único que se pierde.** Commiteá seguido, aunque sea a mitad de la tarea.
- **Mirá el CI por job, no el color general.** Uno de sus jobs puede estar en rojo y GitHub marcar «success».
- **Quién mergea.** Desde el 2026-12-29, cada dev mergea **su** PR cuando todos los jobs están en verde (menos
  `Caja General · base real`). Si toca un archivo de [`CODEOWNERS`](.github/CODEOWNERS), espera la aprobación de Edgar. GitHub
  todavía no lo exige: se cumple a mano. Claude pide confirmación antes de cada push, PR o merge.
- **Auto-merge: preparado y apagado.** `node scripts/auto-merge.js` dice cómo está. Cuando Edgar lo encienda, en tu PR corres
  `gh pr merge <n> --auto --squash` y GitHub lo mergea en cuanto pasen los jobs que exige y, si toca `CODEOWNERS`, Edgar lo
  apruebe. Desde ese día ya no se puede empujar directo a `main`. No espera a las Pantallas del inventario: ésas las miras tú.
- **Mergear es desplegar.** Quien mergea se queda hasta ver su commit en `/api/health`. En veda no se mergea nada.
- **Si algo salió mal**, se abre un PR que revierte el commit y pasa por el mismo CI. Si no puede esperar, se le avisa a Edgar.
- **Migraciones:** las aplica Edgar en producción. Una pendiente puede frenar el despliegue de todos, así que se le avisa al abrir el PR.

### 8.0 Lo primero, una sola vez por máquina

```bash
npm run hooks:install      # npm run hooks:check dice si quedó activo
```

Sin este comando **no corre ninguna** compuerta local:

| Hook | Qué hace |
|---|---|
| `pre-commit` | Frena un marcador de conflicto sin resolver y un secreto (gitleaks). |
| `commit-msg` | No deja crear un commit sin el código de su tarjeta. |
| `pre-push` | Corre las compuertas estáticas sobre **tus** archivos. La deuda ajena la informa, no te frena. |
| `post-checkout` | Avisa si cambió la rama de un árbol compartido o si tu línea quedó más de 20 commits atrás. |

### 8.0b Antes de abrir el PR — el protocolo

Vive en [`docs/PROTOCOLO_DEL_PR.md`](docs/PROTOCOLO_DEL_PR.md), con la misma numeración. Donde un documento dice
«ONBOARDING §8.0b, punto N», es el punto N de ese archivo. La plantilla del PR trae las casillas.

### 8.1 Qué separa un cambio de producción

| | Qué exige | Qué pasa si falla |
|---|---|---|
| **Entrar a `main`** | `Build & typecheck` y `Secret scan` | El PR no se puede mergear. |
| **Llegar a producción** | Lo anterior y la batería del inventario | El commit no se sella, y no se despliega nada hasta arreglarlo. |
| **`Lint & test`** | Nada lo exige todavía | `main` queda en rojo, y **con `main` en rojo sólo entra el arreglo**. |

Lo sellado se despliega solo (ADR-133). Mergear **sí** llega a producción, y cada despliegue reinicia la API. El
testigo de que llegó es `http://192.168.0.222:30080/api/health`, que contesta el commit que está corriendo. El detalle
está en la skill [`entrega`](.claude/skills/entrega/SKILL.md).

### 8.2 De quién es cada cosa

**Una fase, un dueño.** El dueño de cada fase es el que dice el
[Tablero PM](https://github.com/users/edgarcg-01/projects/2). Antes de tocar la fase de otro se le avisa. ⚠️ **PQ y PGP
tienen hoy a dos personas trabajando a la vez**: falta que Edgar diga de quién son.

Estas zonas las tocan todos, y ahí es donde el equipo se pisa. Se avisa antes y se entra con un PR chico:

| Zona | Cuidado |
|---|---|
| Migraciones (`database/migrations-newdb/`) | Traer `main` justo antes de generarla. Nunca reordenar ni borrar una aplicada. |
| Permisos (`libs/contracts`, `authz-tree.ts`, `permission-meta.ts`) | Son varios lugares a la vez: `GOTCHAS.md` §4. |
| Cableado (`apps/api/src/composition/*`, `app.module.ts`) | Cada módulo nuevo agrega una línea en el mismo lugar. |
| Menú y mapa de la Suite (`layout.component.ts`, `suite-map.ts`) | Igual. |
| Diseño (`libs/design-tokens`, `DESIGN.md`) y CI (`.github/`) | Los revisa el lead. |
| Datos del ERP (`kepler_ods`, `ops/`) | Los mantiene el lead: un dato nuevo se coordina con él. |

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
