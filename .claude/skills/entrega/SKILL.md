---
name: entrega
description: El carril de entrega de esta suite, de punta a punta — revisar y mergear PRs, bajar (pull) sobre el árbol compartido, empujar (push) y SOLTAR a producción. OBLIGATORIO antes de tocar `git pull`, `git push`, `gh pr merge`, `soltar.sh` o `aplicar-migracion.sh`, y antes de afirmar que algo "ya está en prod". Se invoca con PR, pull request, mergear, revisar PRs, bajar cambios, pull, empujar, push, soltar, deploy, desplegar, producción, prod, migración, ci-green, prod-release, vigía, "por qué no llega a prod", "cuántos commits faltan".
---

# El carril de entrega — de un commit a producción

> ⛔ **Esta skill existe porque el carril tiene cuatro compuertas y ninguna avisa de la
> siguiente.** Medido entre el 2026-10-21 y el 2026-10-24: producción se quedó **23 horas**
> sin actualizarse con dos tramos ya sellados esperando, y cada vez que alguien dijo "ya lo
> solté" la causa real estaba una compuerta más abajo.

## La cadena, y dónde se corta

```
commit → push (pre-push: 25 compuertas sobre el ÁRBOL)
       → CI (compuertas sobre el COMMIT)
       → sellar mueve ci-green         ← sólo si build + secret-scan pasan
       → MIGRACIONES, una por una      ← §5; van ANTES de que el vigía llegue
       → el cron de md despliega       ← cada 5 min, mira `main` SELLADO; frena con UNA migración pendiente
       → /api/health contesta el commit nuevo
```

⛔⛔ **`prod-release` NO está en esa cadena, y `SOLTAR_AUTOMATICO` tampoco.** Lo medido el 2026-12-27:
el cron de `md` corre `auto-deploy.sh` cada 5 min, y ese script hace `RAMA="${AUTO_DEPLOY_BRANCH:-main}"`
sin que nadie exporte esa variable, así que **despliega `main`**; `grep -c SOLTAR_AUTOMATICO` sobre él da
**0**. La prueba que no depende de leer el script: ese día prod servía `66316e714` = `main` = `ci-green`,
con `prod-release` un commit atrás en `1ef9ba876`. Detalle y consecuencias, en §4.

⭐ **Cada flecha es un lugar donde el tramo se detiene en silencio.** Antes de decir "está en
prod", preguntá a `/api/health`, que es el único testigo que no depende de dónde escribió nadie.

```bash
curl -s http://192.168.0.222:30080/api/health   # {"status":"ok","commit":"…","uptime":…}
git ls-remote origin refs/heads/ci-green refs/heads/prod-release
```

---

## 1 · Revisar y mergear PRs

### ⛔⛔ La mergeabilidad que reporta GitHub es una CACHÉ, y miente

Medido el 2026-10-22 sobre #424, #425, #427, #439, #441 y #443: GitHub decía `CONFLICTING`
y `git` fusionaba **sin un solo conflicto**. La API lo confesó:

```
mergeable=false  state=dirty  base=04444f1c4     ← main ya iba en 072c50db2
```

Calcula contra una base vieja y no recalcula sola. **No le creas: medí vos.**

```bash
git fetch origin -f "refs/heads/<rama>:refs/remotes/br/<n>" --quiet
git merge-tree --write-tree br/<n> origin/main   # exit 0 y cero CONFLICT = fusiona limpio
```

Si `merge-tree` sale limpio y GitHub insiste, **empujá la fusión a la rama del PR** — eso la
obliga a recalcular y además deja al PR al día:

```bash
T=$(git merge-tree --write-tree br/<n> origin/main)
C=$(git commit-tree "$T" -p br/<n> -p origin/main -m "merge: traer main a <rama>")
git push origin "$C:refs/heads/<rama>"
```

### Qué compuertas deciden de verdad

⛔⛔ **Mergear y sellar NO exigen lo mismo, y confundirlos deja la migración aplicada y el
código sin desplegar.** Son dos listas distintas:

| | cuántas | cuáles |
|---|---|---|
| **para mergear** (protección de rama) | **2** | `Build & typecheck` · `Secret scan` |
| **para sellar** (`needs` de `sellar` = llegar a prod) | **5** | las dos de arriba **+** `Inventario contra Postgres real` **+** `Escala del inventario` **+** `Pantallas del inventario (e2e)` |

```bash
# la lista de verdad, medida y no recordada -- la hace cumplir check-sello-exige.js dentro de build
grep -n "^const EXIGE" scripts/check-sello-exige.js
```

⭐ **O sea que «verde para mergear» ya NO quiere decir «va a llegar a prod».** Las tres del
inventario entraron al sello el 2026-12-08 (ADR-134 D5) y el 2026-12-16 (`[ICR.R6a]`/`[ICR.R6b]`),
y esta skill siguió diciendo «esas dos y de ninguna más» hasta el 2026-12-16. *Cifra: ese día se
mergearon dos PRs con esa regla vieja; sus migraciones se aplicaron y su código se quedó afuera,
con prod **7 horas** atrás sirviendo un commit anterior.* Antes de decir «ya entró», mirá el job
**«El sello no se movió (por qué)»**, que nombra cuál de los cinco frenó.

`Lint & test`, `CGP-D.1` y `Pruebas contra Postgres real` sí pueden estar rojas y el PR se mergea
y **se suelta** igual — a propósito, porque exigirlas con la deuda actual dejaría a prod sin
despliegues.

⚠️ Eso tiene un costo que conviene decir en voz alta: **`main` sale a producción con
compuertas rojas**. Si mergeás con una roja, nombrala; no la dejes pasar como si no existiera.

### ⭐ Un rojo de `main` contamina a todos los PRs

El 2026-10-23, `landing-guards.spec.ts` fallaba **1 de 4,068 pruebas** en `main`, y por eso
los PRs #450 y #451 aparecían rojos. **No era de ellos.** Antes de diagnosticar uno, mirá si el
mismo rojo está en `main`: si está, el PR no tiene nada que arreglar y se destraba solo
cuando entre el arreglo.

### Antes de mergear, dos preguntas que ahorran un revert

- **¿Es duplicado?** #452 y #453 agregaban **la misma entrada al mismo archivo**, hechos en
  paralelo por dos personas. Mergear los dos duplica el renglón.
- **¿Está superado?** #429 movía el selector de ruta *junto al campo Caja*; #440 ya había
  **quitado ese campo** y estaba en producción. Mergearlo era un retroceso disfrazado de
  avance. Compará la intención contra lo que `main` ya tiene, no contra la fecha del PR.

### Merges y drafts

- Un **draft** es decisión de su autor. No se marca listo por cuenta propia.
- `--auto` sirve, pero **un PR de documentación pierde la carrera**: `main` se mueve más
  rápido que su CI y vuelve a chocar. Para esos, mergear a mano en cuanto pase.

---

## 2 · Bajar (pull) sobre un árbol que no es tuyo

> Desde ADR-138 cada sesión trabaja en su worktree, y ahí basta `git fetch origin && git merge origin/main`. Esta sección
> vale para el checkout compartido mientras tenga trabajo de otras sesiones.

⛔ **El checkout es compartido por ~8 sesiones.** Un `git merge` que pisa archivos vivos de
otra sesión destruye trabajo que nadie commiteó.

### El orden que funciona

```bash
git fetch origin --prune --quiet
# 1. medir el choque
git diff --name-only HEAD...origin/main | sort -u > /tmp/entran.txt
git status --porcelain | awk '{print $NF}' | sort -u > /tmp/sucio.txt
comm -12 /tmp/entran.txt /tmp/sucio.txt          # los que chocan
# 2. respaldar SIEMPRE antes de apartar
git diff HEAD -- <archivos> > "$SCRATCH/vivos.patch"
git stash push -m "vivos antes del pull" -- <archivos>
git merge origin/main --no-edit
git stash pop
```

⚠️ **El diff de tres puntos no ve lo que está en el ÍNDICE.** Medido el 2026-10-23: el primer
`comm` dio 4 archivos, el merge falló igualmente por otros 8 que estaban *staged*. Si el merge
aborta nombrando archivos que tu medición no tenía, apartá esos también y repetí — no es un
error tuyo, es que `HEAD...origin/main` mide otra cosa.

⚠️ **`git stash pop` puede fallar por archivos que ni siquiera pediste.** Un stash guarda el
estado del índice completo, así que al aplicarlo choca con lo que otra sesión tocó mientras
tanto. La salida es el respaldo:

```bash
git apply --3way --whitespace=nowarn "$SCRATCH/vivos.patch"
```

### Los conflictos que vas a ver, y cuál es el arreglo

| Lo que choca | Por qué | Qué hacer |
|---|---|---|
| El bloque `INDICE-AUTO` de un `.md` | lo generan los dos lados | **regenerarlo**, nunca fusionarlo a mano |
| `CHANGELOG.md`, tracker, log | `merge=union` conserva los dos lados | dejar que union resuelva |
| Numeración (ADR, GOTCHAS §, puntos de ONBOARDING) | los dos lados tomaron el mismo número | **renumerar el que entra**, no pisar |

Para regenerar un índice sin tocar el árbol, usá el generador del repo sobre una copia:

```js
const { generar, DOCS } = require('<repo>/scripts/docs-indices.js');
// cfg = DOCS.find(d => d.archivo === 'docs/GOTCHAS.md'); generar(texto, cfg)
```

⭐ **`merge=union` duplica las filas del índice.** Medido: `03_LOG_REVISIONES.md` tenía **499
filas para 252 secciones**. Regenerar no sólo resuelve el choque: repara eso.

⭐ **La numeración choca más de lo que parece** — cuatro veces en una semana (ADR-098,
GOTCHAS §85, el protocolo del PR, GOTCHAS §90). Antes de insertar, medí el máximo real:

```bash
grep -oE '^## [0-9]+\.' docs/GOTCHAS.md | tr -d '#. ' | sort -n | tail -1
```

---

## 3 · Empujar

### ⛔⛔ El `pre-push` lee el ÁRBOL; el CI lee el COMMIT

Las dos direcciones muerden:

- Un defecto que está **sólo en el commit** pasa el hook y revienta en el CI.
- Un defecto que está **sólo en el árbol** —hasta un archivo **sin versionar de otra
  sesión**— bloquea tu push aunque tu commit no lo toque.

Medido el 2026-10-22: `pedido-negociacion-panel.component.ts`, `??` en el árbol, frenaba el
push de **todas** las sesiones. ⛔ No se evade con `--no-verify` ni se mueve el archivo de
otro: **se le pregunta a quien lo está escribiendo** (`ListAgents` + `SendMessage`).

### Commitear sin pisar a nadie

```bash
git commit -- <rutas>     # pathspec SIEMPRE; nunca `git add -A`, nunca `--amend`
```

Si el archivo que tenés que tocar trae además trabajo vivo de otra sesión, armá el commit
**fuera del árbol** y empujá sólo lo tuyo:

```bash
git show HEAD:<ruta> > "$SCRATCH/f.ts"      # partir de HEAD, no del árbol
# …aplicar SÓLO tus cambios a esa copia…
BLOB=$(git hash-object -w "$SCRATCH/f.ts")
export GIT_INDEX_FILE="$SCRATCH/idx"; rm -f "$GIT_INDEX_FILE"
git read-tree origin/main
git update-index --cacheinfo 100644,"$BLOB",<ruta>
T=$(git write-tree); git diff --stat origin/main "$T"    # ⭐ verificá que sea SÓLO lo tuyo
C=$(git commit-tree "$T" -p origin/main -m "…")
git push origin "$C:refs/heads/main"
```

### Cuando una compuerta te frena

Hay tres respuestas, y **sólo dos son legítimas**:

1. **Arreglar el defecto.** Casi siempre es real y del lote.
2. **Arreglar la compuerta**, si mide mal — con **prueba negativa**: rompela a propósito y
   verificá el rojo antes de dar por bueno el arreglo.
3. ⛔ `--no-verify`. No.

⚠️ **Una compuerta puede estar mintiendo, y pasa seguido.** Casos medidos:

- `check-no-emoji-ui`: **103 de 165** hallazgos eran falsos (no seguía comentarios HTML
  multilínea).
- `check-cifra-recorrible`: marcaba `.movimientos(` de **cualquier** servicio porque otro
  servicio distinto declara ese método con `limit`. **24 de 34** pantallas selladas eran ese
  falso positivo.
- La misma compuerta no reconocía `«mostrando 30 de 990»` como declaración del tope, porque
  sólo buscaba el nombre `has_more` — y frenaba **el commit que arreglaba su propio caso**.

⭐ La señal de que una compuerta miente: **te pide algo imposible de cumplir** (mandar un
`limit` a un método que no lo acepta). Un rojo imposible enseña a usar `--no-verify`, que es
justo la puerta que esa familia de candados existe para cerrar.

### Antes de empujar un cambio de tipos, comprobalo

```bash
npx tsc --noEmit -p libs/<dominio>/tsconfig.json
```

Dos veces en esta semana un tipado "obvio" tiró el build y dejó `main` roja (`TS2345` por
`unknown` donde el consumidor exigía `string`; `TS2339` por un campo sin declarar). ⭐ **La
lección: declarar un contrato exige recorrer a QUIÉN le pasás cada campo, no sólo quién lo
lee.** No es `nx build` —eso está prohibido—, es un typecheck acotado que no emite nada.

### ⛔⛔ El build de la api corre a 2 GB, no a los 4 que el Dockerfile pide (medido 2026-12-03)

`Dockerfile` línea ~168 pone `NODE_OPTIONS="--max-old-space-size=4096 …"` antes de
`npx nx run-many -t build -p view,api`. **Ese número no llega al proceso que construye la api.**
Medido en el registro del job `construir (api)` de `f851b7fa7`:

```
> nx run api:build:production
Mark-Compact 2044.0 (2085.9) -> 2040.9 (2085.7) MB
FATAL ERROR: Ineffective mark-compacts near heap limit
RpcExitError: Process 173 exited [SIGABRT]
```

⭐ **Lo MEDIDO** es esto: murió contra un techo de **~2,086 MB**, el *default* de Node, **no contra los
4,096 que esa misma línea pide**. O sea que el flag no llegó al proceso que construye.

⚠️ **Lo INFERIDO** —no medido— es el porqué: la tarea corre en un **proceso que Nx lanza aparte**
(`RpcExitError: Process 173`) y Nx le arma el entorno, así que `NODE_OPTIONS` se queda en el padre.
La alternativa (un demonio de Nx viejo, arrancado sin el flag) **está descartada**: el `Dockerfile`
fija `NX_DAEMON=false` en la línea 123. Antes de arreglarlo, confirmá el mecanismo imprimiendo
`process.env.NODE_OPTIONS` y `v8.getHeapStatistics().heap_size_limit` desde dentro de la tarea.

⭐ **La consecuencia que importa: la api llevaba tiempo construyéndose al ~98 % de un techo que nadie
eligió.** Cualquier commit podía tirarla. El 2026-12-03 le tocó a `baa568d7b` (OBS.0.3, que agregó
`libs/platform-core/src/lib/mail/*` y 8 exports al barril) — pero ése es el último gramo, no la causa.

**El control que lo aísla:** se relanzó el job del commit anterior (`68492787d`) en el mismo runner y
**pasó**. O sea que no es el runner ni la imagen: es el código de los dos últimos commits, y el otro
de los dos sólo **quita** dos imports.

⛔ **Subir el `4096` NO arregla nada**, porque ese valor nunca se aplicó. El arreglo es hacer que el
límite alcance al trabajador de Nx — y eso **sí sube** la memoria real de la construcción, en la
máquina donde este mismo build ya mató a `pg-prod` **dos veces** (ver el comentario de `[OPS.MEM.1]`
en el propio `Dockerfile`). Por eso no se toca de paso: va junto con la cuenta de memoria de `md`.

**Cómo verificarlo la próxima vez, sin construir nada en local:**

```bash
gh run view --log <run-id> | grep "construir (api)" | grep -E "nx run api:build|Mark-Compact|FATAL"
```

Si el número antes de `(…)` ronda **2,0xx MB**, el límite del Dockerfile **no se está aplicando**; si
ronda 4,0xx, sí se aplica y entonces el problema es de verdad el tamaño del bundle.

---

## 4 · Soltar

### ⛔⛔ No hace falta soltar: lo que SELLA sale solo, en ≤5 min (medido el 2026-12-27)

**Quien despliega es un cron de `md`**, cada 5 minutos, y **no mira `prod-release` ni el interruptor**:

```
*/5 * * * * flock -n /tmp/auto-deploy.lock /bin/sh $HOME/ops/prod/auto-deploy.sh
```

- `auto-deploy.sh:49` → `RAMA="${AUTO_DEPLOY_BRANCH:-main}"`, y **el cron no exporta esa variable**.
- `grep -c SOLTAR_AUTOMATICO auto-deploy.sh` → **0**. Nunca lo consulta.
- `~/ops/prod/vigia.env:7` sí trae `AUTO_DEPLOY_BRANCH=prod-release`, pero lo leen `vigia-ci-green.sh`
  y `vigia-despliegue.service`, **no** el cron. Hay **dos vigías activos a la vez y el del cron gana**.

⭐ **Sí exige el sello**, y no está en `auto-deploy.sh` —ahí las menciones de `ci-green` son todas
comentarios— sino en `~/ops/prod/compuerta-ci.sh`, que `auto-deploy.sh:497` (`[CI.SELLO]`) invoca antes
de construir. Despliega si HEAD **es** `ci-green` o está **detrás** (`merge-base --is-ancestor`); un
`main` más nuevo que el sello queda `ESPERANDO` 1800 s y después `FRENADO`. **En el log del 25 al 27 de
diciembre, ~576 pasadas: 256 FRENADO · 16 ESPERANDO · 8 SELLADO.** No es decorativa.

⚠️ **Pero falla abierto, y está decidido así**: `auto-deploy.sh:519` dice *«Si `ci-green` no se puede
traer, esto NO frena: no haber medido no es motivo para bloquear un despliegue (ADR-056)»*. Son
**cuatro** salidas `exit 30` en `compuerta-ci.sh` (no existe el directorio, no resuelve el SHA, falla el
`fetch`, no existe `ci-green`). En esos dos días **no disparó ninguna**. Antes de "arreglarlo", leé esa
línea: discutirlo es discutir el ADR-056 aplicado acá, no un bug.

**Lo que se sigue de esto, y cambia cómo se trabaja:**

- ⛔ **En veda, el único freno es NO EMPUJAR.** Apagar `SOLTAR_AUTOMATICO` no sirve y mover
  `prod-release` tampoco. *Cifra: 8 despliegues en 2 días son 8 reinicios de la API, y el 8-dic uno
  cayó con gente contando.*
- ⛔ **Un regreso por `soltar.sh --volver <sha>` mueve `prod-release`, que el cron no mira**: no se
  aplicaría, y a los 5 min el cron volvería a poner `main`. Si hace falta regresar, primero medí cuál
  de los dos vigías está mandando.
- **La migración, en cuanto empujás.** Si el código la necesita y no está, el vigía frena y reintenta
  cada 120 s: no se pierde nada, pero prod espera.
- **El testigo es `/api/health`**, nunca `prod-release` — desde el 27-dic las dos puntas están
  desfasadas y `prod-release` no es testigo de nada.

### ⛔ SOLTAR NO ES DESPLEGAR

`soltar.sh` mueve `prod-release`: **es la orden, no la ejecución**. Y hoy ni siquiera es la orden que
se obedece, porque el cron que manda mira `main` (arriba). Decir "ya lo solté" y que prod no cambie es
lo normal; y que prod cambie **sin que nadie suelte** también.

### El orden obligatorio

⛔ **La migración va ANTES de empujar, no antes de soltar** — porque ya no hay un «soltar» que
espere: en cuanto el CI sella, el cron despliega en ≤5 min.

```bash
# 1. migraciones pendientes: PRIMERO, una por una (el envoltorio exige que estén en origin/main,
#    así que el push va antes -- pero entonces corré del push al aplicar, sin pausas)
sh ops/prod/aplicar-migracion.sh --pendientes
sh ops/prod/aplicar-migracion.sh <archivo.js>      # ⛔ nunca migrate:latest

# 2. ¿selló? -- cuando ci-green alcanza a main, el despliegue ya salió o sale en minutos
git ls-remote origin refs/heads/ci-green refs/heads/main

# 3. el testigo, SIEMPRE -- no `prod-release`
curl -s http://192.168.0.222:30080/api/health
```

⛔ **Una sola migración pendiente congela el despliegue entero.** De un `CREATE INDEX` o un
`GRANT` la compuerta no puede extraer ningún objeto, así que declara `NO_MEDIDO` y **frena**
— no adivina. Eso costó las 23 horas. **Aplicala apenas empujes, siempre.**

### Verificar que llegó

```bash
curl -s http://192.168.0.222:30080/api/health
ssh superoot@192.168.0.222 'tail -8 ~/ops/prod/auto-deploy.log'
```

⛔ **El registro NO es el testigo.** Un despliegue corrido a mano escribe su salida en la
sesión de quien lo lanzó y **no deja un renglón**: el log puede terminar en `FALLO` mientras
producción ya sirve el commit nuevo. Quien lo lea después concluye lo contrario de lo que pasó.

⚠️ **El vigía no reintenta un `fetch` caído.** Trata "se cayó la red un segundo" igual que
"el build está roto": guarda el SHA y no vuelve a intentar. Un parpadeo dejó prod **1 h 50
min** sin el despliegue ya aprobado. Si el log dice `no reintento`, comprobá la causa —
`ls-remote` y la llave— y relanzá a mano.

---

## 5 · Migraciones

⛔ **Son el único paso de este carril que toca datos de verdad**, y el que más seguido frena
el despliegue. Van **antes** de soltar, **una por una**, y nunca con `migrate:latest` — en
prod hay **DOS** `knex_migrations` (`public` es la real con 1,300+ filas; `identity` está
vacía y gana por el `search_path` de `postgres`).

```bash
sh ops/prod/aplicar-migracion.sh --pendientes
sh ops/prod/aplicar-migracion.sh <archivo.js>
```

El envoltorio se niega si el archivo **no está en `origin/main`** — por eso el push va antes.
Es la compuerta que evita el caso del 2026-10-08: ocho migraciones aplicadas desde commits que
nunca se empujaron, cada una dejando el ledger nombrando un archivo que la imagen no tiene, y
con eso **la siguiente migración de cualquiera** bloqueada.

### ⛔⛔ `--pendientes` mide UNA de CUATRO carpetas

Medido el 2026-10-24. `aplicar-migracion.sh` tiene `DIR=database/migrations-newdb` fijo, y el
repo tiene cuatro:

| carpeta | archivos | |
|---|---:|---|
| `database/migrations-newdb` | 1,332 | la única que el script mira |
| `database/migrations` | 89 | legacy Railway, hasta jun-2026 |
| `database/migrations-hr` | 2 | **fuera del alcance** |
| `database/migrations-products` | 1 | **fuera del alcance** |

⭐ Y lo que apareció al mirarlas: **ninguna de esas tres figura en `public.knex_migrations`**,
pero el esquema `hr` **tiene 21 tablas**. O sea que existen por otro camino y el ledger no lo
sabe — y `[RH.1.8]` (los relojes checadores) vive encima de eso.

**Por eso «cero pendientes» no se dice sin decir de qué carpeta.** Si vas a afirmarlo entero:

```bash
for d in database/migrations*; do printf "%-32s %s\n" "$d" "$(ls "$d" | wc -l)"; done
```

⚠️ Y `migrations-products` contiene `load_products_from_json` — **un importer disfrazado de
migración**, que es justo lo que la regla principal del proyecto prohíbe. No se aplica: se
declara.

### Revisar una migración ANTES de aplicarla

```bash
grep -ioE "MATERIALIZED VIEW|CREATE INDEX CONCURRENTLY|CREATE INDEX|CREATE TABLE|ADD COLUMN|NOT NULL|DELETE FROM|UPDATE [a-z_.]+ SET|GRANT" <mig>
```

| Lo que aparece | Qué comprobar |
|---|---|
| `NOT NULL` en tabla **nueva** | sin riesgo — no hay caminos de inserción viejos |
| `NOT NULL` en tabla **existente** | recorrer **todos** los caminos que insertan ahí (`grep` del nombre de la tabla). Costó 8 días de arqueos sin poder cerrarse |
| `DROP` de vista o matvista | los **`GRANT` no sobreviven**: registrá la ACL antes y verificala después |
| `CREATE MATERIALIZED VIEW … WITH DATA` | si la fuente filtra por `current_tenant_id()` y la sesión no trae `app.tenant_id`, **nace con cero filas y sin error** (GOTCHAS §87.1) |
| `DELETE` / `UPDATE` masivo | ⛔ no en horario hábil |
| `CREATE INDEX CONCURRENTLY` | ver abajo |

```sql
-- la ACL, antes y después de un DROP
SELECT relacl FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='<esquema>' AND c.relname='<objeto>';
```

⚠️ Leé lo que **imprime** la migración, no sólo su `OK`. Las buenas declaran lo que movieron
(«4 roles», «217 filas», «esperado −149,915.32 → −28,784.79»), y ahí se ve si tocó lo que
decía. Si además reparte permisos: **las personas afectadas tienen que volver a entrar**, el
JWT trae los permisos.

### `CREATE INDEX CONCURRENTLY` — la trampa que costó un día

El aplicador fija **`lock_timeout` en 15 s**, a propósito, para que una migración no haga cola
delante del tráfico. Sobre una tabla con escritura continua eso es una carrera que no se gana:
falla, **y deja un índice `INVALID`** que el CDC mantiene en cada escritura sin que sirva para
leer.

⭐ Lo que hay que saber: **`CONCURRENTLY` no bloquea las escrituras** — su lock sólo choca con
DDL y autovacuum. Esperarlo es seguro. Lo que falla es el timeout, no la operación.

```bash
# 1. ¿hay una transacción vieja? CIC espera a TODAS las anteriores
ssh superoot@192.168.0.222 "sh ~/ops/prod/pgprod.sh -At -c \"SELECT pid, age(now(),xact_start), left(query,60) FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND now()-xact_start > interval '30 seconds' ORDER BY xact_start\""
# 2. limpiar un INVALID anterior, si quedó
ssh superoot@192.168.0.222 "PGOPTIONS='-c lock_timeout=30000' sh ~/ops/prod/pgprod.sh -At -c 'DROP INDEX CONCURRENTLY IF EXISTS <esquema>.<ix>'"
# 3. crearlo con margen, FUERA del aplicador
ssh superoot@192.168.0.222 "PGOPTIONS='-c lock_timeout=900000 -c statement_timeout=0' sh ~/ops/prod/pgprod.sh -At -c 'CREATE INDEX CONCURRENTLY IF NOT EXISTS …'"
# 4. y recién entonces la migración, que lo encuentra hecho y registra el ledger
sh ops/prod/aplicar-migracion.sh <mig>
```

⚠️ Una consulta que filtra por el nombre del objeto **se cuenta a sí misma**. Excluí siempre
`pid <> pg_backend_pid()`; si no, vas a "medir" que algo sigue corriendo cuando es tu propio
`SELECT`.

### Las huérfanas: una fila del ledger sin archivo

`--pendientes` también lista **huérfanas** — nombres que el ledger de prod tiene y el repo ya
no. Importan porque su efecto no es cosmético: **el envoltorio copia ese archivo al pod en
CADA migración** para que `knex.migrate.list()` no aborte con *«the migration directory is
corrupt»*. Es trabajo repetido sobre un diagnóstico falso. Se resuelve mirando por qué sobra
esa fila, **no borrando el archivo del repo**. ⛔ En 2026-10 se creyó que el archivo faltaba y se
devolvió al repo; el síntoma siguió, porque la causa era otra (ver justo abajo).

⭐⭐ **Corregido el 2026-12-03: no hay huérfanas, hay una fila DUPLICADA — y ésa es la causa.**
`20260921200000_budget_sales_plan_method_fallback.js` **sí está en `origin/main`**; lo que pasa es
que `public.knex_migrations` tiene **dos filas con ese nombre** (lotes `511` y `1`):

```sql
SELECT name, count(*), string_agg(batch::text, ',') FROM public.knex_migrations
 GROUP BY name HAVING count(*) > 1;
```

Eso es lo que hace que el envoltorio imprima «el ledger nombra 1 archivo(s) que el pod no tiene» y
copie el archivo al pod **en cada migración**. El diagnóstico anterior —«el archivo falta»— era
falso, y por eso el remedio de entonces (devolver el archivo) no apagó el síntoma.

⛔ **El instrumento de la resta engaña DOS veces.** Medido el 2026-12-03, con 1,660 archivos en
`origin/main` y 1,660 filas en el ledger (1,659 nombres distintos):

1. La salida de `pgprod.sh` por ssh trae **`\r`**. Sin `tr -d '\r'`, la resta da **todo pendiente y
   todo huérfano a la vez** — un resultado tan absurdo que se nota, pero que cuesta una vuelta.
2. Aun con el `\r` limpio, `comm -13` reporta la fila repetida como «sólo en el ledger», o sea **la
   acusa de huérfana**. Es el mismo error de lectura de hace dos sesiones, con otro disfraz.

**Antes de llamar huérfano a un nombre, `grep -c` en los dos lados.** Si aparece en los dos, no
falta: sobra una fila, y eso se arregla en el ledger —con cuidado— no en el repo.

```bash
ssh superoot@192.168.0.222 "sh ~/ops/prod/pgprod.sh -At -c 'SELECT name FROM public.knex_migrations'" \
  | tr -d '\r' | sort > /tmp/ledger.txt
git ls-tree --name-only origin/main database/migrations-newdb/ | sed 's|.*/||' | sort > /tmp/repo.txt
comm -23 /tmp/repo.txt /tmp/ledger.txt   # pendientes
comm -13 /tmp/repo.txt /tmp/ledger.txt   # «huérfanas» — verificá cada una con grep -c antes de creerle
```

⚠️ **Y el instrumento sigue sin ser el script.** `--pendientes` no se pudo correr tampoco esta vez.
Lo medido es que **ledger y repo coinciden salvo por esa fila repetida**, no que el script esté de
acuerdo.

---

## Lo que nunca cambia

- ⛔ **Nada de compilar ni levantar el backend en local.** Compila el CI; se verifica leyendo
  prod. Un `tsc --noEmit` acotado es la única excepción, y no emite nada.
- ⛔ **Una sesión, un worktree, un PR** (ADR-138, 2026-12-24; reemplaza «nada de ramas ni worktrees»). El checkout
  compartido no se edita. Los comandos están en `CLAUDE.md`, «El carril».
- ⛔ **Nada de Python.** Un `python - <<EOF` mal formado no falla: espera `stdin` para siempre.
- ⛔ **`git commit -- <rutas>`**, nunca `git add -A`, nunca `--amend`.
- ⭐ **Lo que no se pudo medir se DECLARA** — nunca se dibuja como cero ni como verde.
- ⭐ **Un gate sin prueba negativa es una intención.**

## Cómo se reporta

Decí **qué se midió y con qué**, no sólo el resultado. «Prod sirve `abc1234`, uptime 49 s»
vale; «ya está desplegado» no, porque no dice quién lo vio.

Y si una medición tuya resultó mal, corregila explícitamente en el mismo mensaje en que la
reemplazás. En este carril, una afirmación vieja que nadie retiró manda a la siguiente
persona a buscar el defecto donde no está.
