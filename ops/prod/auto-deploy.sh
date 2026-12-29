#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────
# `[VL.17]` DESPLIEGUE AUTOMÁTICO — corre EN `md`, mira `origin/main`, y no confía en nadie.
#
#   auto-deploy.sh              # una pasada: si origin/main cambió, construye y recrea
#   auto-deploy.sh --estado     # qué hay desplegado vs qué hay en origin/main
#   auto-deploy.sh --seco       # dice qué haría y NO toca nada
#
# ── POR QUÉ ES SEGURO AUTOMATIZARLO AHORA, Y NO LO ERA AYER ─────────────────
# Porque las tres compuertas que faltaban se pusieron hoy, y las tres se probaron rompiéndolas:
#   · `[VL.15.B]` se NIEGA a desplegar si HEAD trae migraciones que prod no tiene aplicadas.
#     Sin eso, un despliegue automático sube código que espera columnas inexistentes y revienta
#     en la cara de quien abra la pantalla, no en el build.
#   · `[VL.15.D]` verifica que `/api/health` sirva el commit que se acaba de levantar.
#   · `[VL.16.D2]` golpea el login y exige 401. "La versión correcta" no es "funciona": el
#     2026-09-23 un despliegue pasó su verificación de commit con el login devolviendo 500 a
#     TODO el mundo.
# Un despliegue automático sin esas tres es una forma de romper producción sin testigos.
#
# ── ⭐ DESPLIEGA `origin/main`, NO EL HEAD LOCAL ────────────────────────────
# Y eso lo hace MÁS seguro que el despliegue a mano de hoy, no menos: `ops/prod/deploy.sh`
# archiva el HEAD de quien lo corre, así que puede subir a producción código que nadie revisó y
# que no está en el remoto — medido el 2026-09-23, prod corrió durante horas un commit que no
# estaba en `origin/main`. Acá sólo entra lo que está en el remoto.
#
# ⛔ ESTA LÍNEA DECÍA "lo que pasó por la rama protegida" Y ERA FALSO. Medido el 2026-09-30:
# `main` **no tiene ninguna protección** — el repo es privado en plan free y GitHub responde 403
# tanto a `branches/main/protection` como a `rulesets`, y la cuenta no va a pasar a Pro. O sea
# que hasta hoy esto desplegaba lo que hubiera en `origin/main`, verde o rojo, sin que nada lo
# mirara. La compuerta que esa frase daba por hecha es `[CI.SELLO]`, más abajo: exige que el
# commit esté sellado por el CI (`build` + `secret-scan`) antes de construir.
#
# ── ⛔ AUTO-REVERSIÓN ───────────────────────────────────────────────────────
# Si el humo del login falla, vuelve SOLO a la imagen anterior. No es exceso de celo: pasó ayer
# y la reversión a mano tardó seis minutos con el login caído. Lo que lo hace decidible es que
# el humo distingue "se levantó" de "sirve"; sin esa señal, revertir automático sería adivinar.
# ⚠️ NO revierte por un fallo de RED ni por un 429 del throttler: eso es "no se pudo medir", y
#    revertir por no haber medido es peor que no revertir (ADR-056).
#
# ⚠️ LATE. Escribe `analytics.cron_runs` → se ve en Salud BD. Un carril de despliegue mudo es un
#    carril que no sabés si corre: exactamente lo que este proyecto pasó el día entero cerrando.
# ─────────────────────────────────────────────────────────────────────────────
set -u

REPO_DIR="${AUTO_DEPLOY_REPO:-$HOME/auto-deploy/repo}"
# ⚠️ El repo se RENOMBRÓ a `MegaDulces_Suite` (medido el 2026-09-30). GitHub redirige el nombre
#    viejo, así que esto venía funcionando por cortesía del redirect, no por estar bien.
REMOTO="git@github.com:edgarcg-01/MegaDulces_Suite.git"
RAMA="${AUTO_DEPLOY_BRANCH:-main}"
LLAVE="${AUTO_DEPLOY_KEY:-$HOME/.ssh/deploy_md}"
# `[OPS.CI.1]` De dónde salen las imágenes de las cuatro apps: `local` (docker build acá, como
# siempre) o `ghcr` (las construyó el workflow «Imágenes (GHCR)»; acá sólo se descargan — sin
# build en el servidor de prod no hay OOM del build ni caché de 80 GB). Se lee de
# `~/ops/prod/vigia.env` EN CADA corrida: el vigía lee ese archivo una sola vez al arrancar y
# reiniciarlo pide sudo, así que se prende y se apaga sin tocar el servicio.
IMAGENES="${AUTO_DEPLOY_IMAGENES:-}"
if [ -z "$IMAGENES" ] && [ -f "$HOME/ops/prod/vigia.env" ]; then
  IMAGENES=$(sed -n 's/^[[:space:]]*AUTO_DEPLOY_IMAGENES=//p' "$HOME/ops/prod/vigia.env" | tail -1 | tr -d "\"' ")
fi
IMAGENES="${IMAGENES:-local}"
GHCR="${AUTO_DEPLOY_GHCR:-ghcr.io/edgarcg-01}"
GHCR_ESPERA_MIN="${AUTO_DEPLOY_GHCR_ESPERA_MIN:-30}"
# `[OPS.DOCK.2]` Las imágenes pasan de GHCR al registro de `md` con `crane copy`, registro a registro, sin
# Docker: no quedan en un almacén intermedio (eran ~13 GB de imágenes que nadie corría) y el digest es el mismo que
# dejaba `docker pull`+`push` (medido el 2026-12-11 con `8921f400a`: `sha256:fc490d0f…` en los dos), así que
# k3s no nota el cambio. Binario en `~/ops/bin/crane` (v0.22.1, sha256 verificado contra `checksums.txt`).
CRANE="${AUTO_DEPLOY_CRANE:-$HOME/ops/bin/crane}"
en_registro() { # en_registro <img> <tag> — ¿el registro de md ya la tiene?
  curl -fsS -o /dev/null \
    -H 'Accept: application/vnd.docker.distribution.manifest.v2+json' \
    -H 'Accept: application/vnd.oci.image.manifest.v1+json' \
    -H 'Accept: application/vnd.oci.image.index.v1+json' \
    "http://127.0.0.1:5000/v2/$1/manifests/$2" 2>/dev/null
}
# `[VL.20.4]` `SERVICIOS` YA NO SE FIJA ACÁ: se calcula más abajo, cuando ya se sabe contra qué
# commit comparar (api y worker siempre; portal y vendedor sólo si cambiaron). Dejarlo también
# acá daría dos fuentes de verdad para lo mismo. `AUTO_DEPLOY_SERVICIOS` sigue mandando.
JOB=auto_deploy
TENANT="${CRON_TENANT_ID:-00000000-0000-0000-0000-00000000d01c}"

SECO=0; [ "${1:-}" = "--seco" ] && SECO=1
ESTADO=0; [ "${1:-}" = "--estado" ] && ESTADO=1

di() { echo "[$(date '+%F %T %Z')] $*"; }

# ── [VL.20.4] EL MAPA servicio → imagen / contenedor, UNA sola vez ──────────────────────────
# Este `case` estaba copiado TRES veces —`guardar_anteriores()`, el bucle de construcción y
# `revertir()`— cada una con su propio `*) continue`. Al sumar `portal` y `vendedor` habría
# divergido en la tercera, y la tercera es `revertir()`: o sea que el modo de falla habría sido
# **desplegar dos servicios sin nada a qué volver**, callado, hasta el día que hiciera falta.
# Verificado contra `md`: los contenedores son `prod-api`, `prod-worker`, `prod-portal`,
# `prod-vendor` (el compose los nombra así; `pg-prod` y `pg-rag` NO siguen el patrón, pero este
# carril no los toca).
img_de()  { case "$1" in api) echo trade-prod-api ;; worker) echo trade-prod-worker ;; portal) echo trade-prod-portal ;; vendor) echo trade-prod-vendor ;; *) echo '' ;; esac; }
# [K3S.22] `api2` sale del mapa: el servicio se retiró del compose el 2026-10-01. Dejarlo acá
# no es inocuo — `cont_de api2` devolvería `prod-api-2`, el carril intentaría recrear un
# servicio que ya no existe, y fallaría cada 5 minutos sobre algo que está bien.
cont_de() { case "$1" in api) echo prod-api ;; worker) echo prod-worker ;; portal) echo prod-portal ;; vendor) echo prod-vendor ;; *) echo '' ;; esac; }

# ── El diario se recorta solo ────────────────────────────────────────────────
# `md` no tiene `logrotate` a mano para un usuario sin sudo, y una pasada cada 5 minutos escribe
# todos los días para siempre. Un log sin tope es cómo el contenedor `backup` quedó sin `logging:`
# y creció sin freno (`[OBS.7]`). 4,000 líneas son ~2 semanas de pasadas.
#
# ⛔ `[OPS.CD.2]` SE RECORTA EN SU LUGAR, NO CON `mv` (2026-12-09). El vigía abre este archivo con
# `>>` ANTES de llamar a este guion y le pasa ese descriptor como salida. Con `mv` el recorte creaba
# un archivo NUEVO y el descriptor seguía apuntando al viejo, ya borrado: **todo lo que esta pasada
# escribía se perdía**. Medido el 2026-12-08 en `md`: el despliegue de `4a5d2fb12` dejó en el diario
# sólo las dos líneas del vigía («desplegando» 23:53:49, «desplegado» 23:55:41) y ninguna propia; el
# archivo quedó en 2,001 líneas. Reproducido aparte: con `mv`, 0 líneas de detalle; con `cat >`, 1.
# Pasa una vez cada ~2 semanas, y siempre en una pasada que despliega algo.
recortar_diario() {
  _log="${AUTO_DEPLOY_LOG:-$HOME/ops/prod/auto-deploy.log}"
  [ -f "$_log" ] || return 0
  if [ "$(wc -l < "$_log" 2>/dev/null || echo 0)" -gt 4000 ]; then
    tail -n 2000 "$_log" > "$_log.tmp" 2>/dev/null && cat "$_log.tmp" > "$_log" && rm -f "$_log.tmp"
  fi
}
recortar_diario

# ── `[OPS.CD.4]` AVISAR SI UN POD MURIÓ POR FALTA DE MEMORIA ────────────────────────
# ⛔ VA ACÁ, LO MÁS TEMPRANO POSIBLE, Y NO MÁS ABAJO. Casi todas las pasadas salen por un
# `exit 0` de «prod ya está al día» unas líneas después; y el día que el despliegue esté
# frenado —que es justo cuando algo anda mal— tampoco llegaría al final. Un aviso puesto
# después de la primera compuerta es un aviso que no suena los días que importan.
#
# *Cifra: el 28-dic-2026 los pods de `api` murieron OOMKilled cinco veces en una mañana y
# nadie se enteró por el sistema — se enteró Edgar porque alguien se lo dijo.*
#
# ⛔ Y NO FRENA NADA: `|| true`. El vigía existe para desplegar; si el que avisa se rompe,
# se pierde el aviso, no el despliegue.
#
# El diario sólo recibe lo que NO es rutina: 288 renglones diarios de «SIN_MUERTES» son
# la forma de que nadie vuelva a leer este archivo.
if [ "${AUTO_DEPLOY_PRUEBA:-}" != 1 ] && [ -f "$HOME/ops/prod/avisa-pod-muerto.sh" ]; then
  _av=$(sh "$HOME/ops/prod/avisa-pod-muerto.sh" 2>&1 || true)
  case "$_av" in
    SIN_MUERTES*|YA_AVISADO*) : ;;
    *) echo "$_av" | while IFS= read -r _l; do di "pods: $_l"; done ;;
  esac
fi

# Latido a prod. Nunca hace fallar el despliegue: una bitácora que tumba lo que registra es peor
# que no tenerla (mismo criterio que `backup-prod.sh`).
latir() {
  _st="$1"; _nota="$2"
  # `[OPS.ING.2]` La prueba en seco de `instalar-guiones.sh` no late: un «al día» de la prueba pisaría el
  # «desplegado X desde Y» que acaba de escribir el despliegue de verdad.
  [ "${AUTO_DEPLOY_PRUEBA:-}" = 1 ] && return 0
  sh "$HOME/ops/prod/pgprod.sh" -q >/dev/null 2>&1 <<SQL || di "aviso: el latido no se pudo escribir"
INSERT INTO analytics.cron_runs (tenant_id, job_key, label, last_start, last_finish, status, note, host, updated_at)
VALUES ('$TENANT', '$JOB', 'Despliegue automático (origin/$RAMA)', now(), now(), '$(echo "$_st" | sed "s/'/''/g")',
        '$(echo "$_nota" | sed "s/'/''/g")', 'md', now())
ON CONFLICT (tenant_id, job_key) DO UPDATE
  SET last_finish = now(), status = EXCLUDED.status, note = EXCLUDED.note, host = EXCLUDED.host, updated_at = now();
SQL
}

# ── `[OPS.ING.1]` LA INGESTA SIGUE A LA API ─────────────────────────────────────────────────────────────────────
# Hasta el 2026-11-12 los once carriles de `ingesta` (ODS, CAOS, feeds, relojes) sólo se desplegaban desde una
# laptop (`ops/vl/deploy.sh --k3s`), y este carril los excluía. Ahora, cuando la API YA sirve `DESEADO` (verificada),
# se despliega la ingesta del mismo commit, en su PROPIO paso: su falla no revierte la API (late aparte como
# `auto_deploy_ingesta`) y la de la API no llega hasta acá. El guion corre desde el checkout de este despliegue, no
# desde `~/ops/prod`: actúa la versión sellada por el CI, sin que nadie la suba.
desplegar_ingesta() {
  _ing="$REPO_DIR/ops/prod/desplegar-ingesta.sh"
  if [ ! -f "$_ing" ]; then
    di "ingesta: $DESEADO no trae ops/prod/desplegar-ingesta.sh — no se toca"
    return 0
  fi
  if AUTO_DEPLOY_IMAGENES="$IMAGENES" sh "$_ing" "$DESEADO" >/tmp/auto-deploy-ingesta.log 2>&1; then
    sed 's/^/      /' /tmp/auto-deploy-ingesta.log
  else
    sed 's/^/      /' /tmp/auto-deploy-ingesta.log
    di "⛔ la ingesta NO quedó en $DESEADO (la API sí) — detalle arriba y en el latido auto_deploy_ingesta"
  fi
}

# ── `[OPS.ING.2]` LOS GUIONES DE ESTE HOST SALEN DEL COMMIT QUE YA SE SIRVE ─────────────────────────────────────────
# Hasta el 2026-11-12, `~/ops/prod/*.sh` —este guion incluido— los subía una laptop o alguien a mano, y divergían
# callados. Ahora, con la API ya verificada en `DESEADO`, `instalar-guiones.sh` (desde el checkout, como la ingesta)
# pone los de `ops/prod/guiones-del-host.txt`, todo o nada y con la copia previa al lado. Si este guion cambió, lo
# prueba en seco antes de dejarlo puesto. El que corre AHORA no se entera: `mv` deja su inodo intacto, y la próxima
# pasada ya corre el nuevo. Su falla no toca la API (late aparte como `instalar_guiones`).
instalar_guiones() {
  _ig="$REPO_DIR/ops/prod/instalar-guiones.sh"
  if [ ! -f "$_ig" ]; then
    di "guiones: $DESEADO no trae ops/prod/instalar-guiones.sh — no se tocan"
    return 0
  fi
  if AUTO_DEPLOY_EN_CURSO=1 sh "$_ig" "$(git -C "$REPO_DIR" rev-parse HEAD)" >/tmp/auto-deploy-guiones.log 2>&1; then
    sed 's/^/      /' /tmp/auto-deploy-guiones.log
  else
    sed 's/^/      /' /tmp/auto-deploy-guiones.log
    di "⛔ los guiones del host NO quedaron en $DESEADO (la API sí) — detalle arriba y en el latido instalar_guiones"
  fi
}

# ── El repo, en SÓLO LECTURA y superficial ──────────────────────────────────
# `--depth` acotado a propósito: acá no se desarrolla, se despliega. Un clon completo de este
# repo son cientos de MB de historia que nadie va a leer en el servidor.
export GIT_SSH_COMMAND="ssh -i $LLAVE -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
if [ ! -d "$REPO_DIR/.git" ]; then
  di "primer clon de $RAMA en $REPO_DIR"
  mkdir -p "$(dirname "$REPO_DIR")"
  git clone --depth 50 --branch "$RAMA" "$REMOTO" "$REPO_DIR" >/dev/null 2>&1 \
    || { di "FALLO: no se pudo clonar. ¿La llave de despliegue está dada de alta en GitHub?"; latir error "no se pudo clonar el repo"; exit 1; }
fi

cd "$REPO_DIR" || { di "FALLO: no existe $REPO_DIR"; exit 1; }
# ⛔ El refspec va EXPLÍCITO. `git clone --depth` implica `--single-branch`, así que este clon
# tiene `remote.origin.fetch = +refs/heads/main:refs/remotes/origin/main` y nada más: un
# `git fetch origin otra-rama` **sale con éxito** y escribe sólo `FETCH_HEAD`, sin crear
# `origin/otra-rama`. Medido el 2026-10-07 al apuntar `AUTO_DEPLOY_BRANCH=prod-release`.
git fetch --depth 50 origin "+refs/heads/$RAMA:refs/remotes/origin/$RAMA" >/dev/null 2>&1 \
  || { di "FALLO: no se pudo hacer fetch de origin/$RAMA"; latir error "fetch falló (llave o red)"; exit 1; }
# ⛔ Y el reset SE VERIFICA. Antes no, y era la mitad peligrosa del defecto de arriba: con
# `origin/$RAMA` inexistente el reset fallaba callado, `HEAD` se quedaba donde estuviera —`main`—
# y `DESEADO` salía del commit EQUIVOCADO. O sea: el despliegue manual se habría visto funcionar
# mientras seguía soltando `main` en automático. Una rama que no se puede resolver es NO MEDIDO,
# no "no hay nada nuevo".
git reset --hard "origin/$RAMA" >/dev/null 2>&1 \
  || { di "FALLO: no se pudo resolver origin/$RAMA — ¿existe la rama?"; latir error "no se pudo resolver origin/$RAMA"; exit 1; }
# ⛔ `[OPS.SHA.1]` 9 caracteres FIJOS, nunca `--short`. `--short` ALARGA la abreviatura cuando el
# prefijo es ambiguo en ESTE clon, y el CI hornea siempre 9 (`imagenes.yml`, `sha9`), que es lo
# que contesta `/api/health`. Medido el 2026-11-06: `41fd0a6bb` salió como `41fd0a6bb7` acá, la
# compuerta de GHCR lo dio por «otro sello» y frenó un despliegue sano — y de haber pasado, la
# verificación del pod lo habría REVERTIDO por la misma diferencia. `DESEADO` es un RÓTULO (lo
# que dice `/api/health` y la etiqueta de la imagen); para git se usa HEAD o el sha completo.
DESEADO=$(git rev-parse HEAD | cut -c1-9)

# ⛔⛔ `[OPS.CONF.1]` 2026-10-31 — LOS MANIFIESTOS SALEN DE ESTE CHECKOUT, NO DE LA COPIA A MANO.
# Hasta hoy esto y `aplicar-k3s-prod.sh` leían `$HOME/ops/k3s`, una copia que se actualizaba a mano.
# Medido ese día contra lo vivo: faltaban 4 manifiestos que corren, `42-worker` tenía 4 variables
# (LE.4.4) que el repo no, y un arreglo aplicado en vivo ya se había perdido así una vez
# (VECTOR_SYNC_TICK_BATCH, 2026-10-16). El reset de arriba deja el checkout en `DESEADO`: lo que
# se aplica es el manifiesto DEL COMMIT QUE SE DESPLIEGA. Exportado para que lo herede
# `aplicar-k3s-prod.sh`. `K3S_DIR` puesto a mano sigue mandando.
export K3S_DIR="${K3S_DIR:-$REPO_DIR/ops/k3s}"

# ── Qué está corriendo, según la IMAGEN (no según lo que alguien anotó) ─────
# ⛔ `[OPS.DOCK.2]` Se le pregunta al Deployment `api` qué imagen pide: la etiqueta ES el commit horneado
# (`localhost:5000/trade-prod-api:<sha9>`). Antes se le preguntaba a Docker cuál etiqueta compartía ID con
# `:latest`, pero desde `[OPS.CI.1]` la imagen ya no pasaba por `:latest` de Docker en el camino de GHCR, y sin
# Docker esa pregunta no tiene a quién hacerse. Un despliegue fallido hace `rollout undo`, así que el Deployment
# vuelve a pedir la imagen anterior.
VIVO=$(KUBECONFIG=/etc/rancher/k3s/k3s.yaml k3s kubectl -n prod get deploy api \
         -o jsonpath='{.spec.template.spec.containers[?(@.name=="api")].image}' 2>/dev/null \
       | sed -n 's#^localhost:5000/trade-prod-api:\([0-9a-f]\{7,40\}\)$#\1#p')
[ -n "$VIVO" ] || VIVO=desconocido

if [ "$ESTADO" = 1 ]; then
  echo "  origin/$RAMA : $DESEADO"
  echo "  corriendo    : $VIVO"
  [ "$VIVO" = "$DESEADO" ] && echo "  ✓ al día" || echo "  ⛔ hay $(git rev-list --count "$VIVO..HEAD" 2>/dev/null || echo '?') commit(s) sin desplegar"
  exit 0
fi

if [ "$VIVO" = "$DESEADO" ]; then
  # ⛔⛔ ACÁ SE ESCRIBÍA `latir ok` A SECAS, Y ESO DIJO "ok · al día" DURANTE LOS 32 MINUTOS
  # QUE EL SITIO ESTUVO ABAJO el 2026-10-01.
  #
  # "Al día" se mide comparando el commit de origin con el que sirve la API — y la API estaba
  # perfecta. Lo que estaba muerto era `caddy`, la puerta. Una pasada SIN trabajo no medía
  # absolutamente nada y escribía verde igual: el latido confirmaba que no había nada que
  # desplegar, no que producción estuviera sirviendo (ADR-053: el latido mide ENTREGA).
  #
  # ⭐ Cuesta una llamada a kubectl. Los `Recreate` —caddy, worker, redis, los Postgres— no
  # tienen réplica de respaldo: si uno queda en cero, ES servicio abajo, no trabajo pendiente.
  _sin_vivas=''
  if command -v k3s >/dev/null 2>&1; then
    _sin_vivas=$(KUBECONFIG=/etc/rancher/k3s/k3s.yaml k3s kubectl -n prod get deploy \
      -o jsonpath='{range .items[*]}{.metadata.name}:{.spec.replicas}:{.status.availableReplicas}{"\n"}{end}' 2>/dev/null \
      | awk -F: '$2 > 0 && ($3 == "" || $3 == "0") { print $1 }' | tr '\n' ' ')
  fi
  if [ -n "$(echo "$_sin_vivas" | tr -d ' ')" ]; then
    di "⛔ al día en $DESEADO pero SIN RÉPLICAS VIVAS: $_sin_vivas"
    latir error "prod al día en $DESEADO pero estos no tienen ni una réplica viva: $_sin_vivas"
  else
    # `[OPS.ING.2]` En seco se DICE (es lo que `instalar-guiones.sh` cita como prueba); en vivo lo dice el latido.
    [ "$SECO" = 1 ] && di "SECO: al día en $DESEADO — nada que desplegar"
    latir ok "al día en $DESEADO"
    # `[OPS.ING.1]` La API ya sirve este commit: la ingesta converge a él (no-op si su código no cambió).
    # `[OPS.ING.2]` Y los guiones de este host también (no-op si ninguno cambió). Nunca en seco: la prueba en seco
    # ES la que lanza `instalar-guiones.sh`, y llamarlo desde ahí sería un ciclo.
    [ "$SECO" = 1 ] || { desplegar_ingesta; instalar_guiones; }
  fi
  exit 0
fi

di "origin/$RAMA = $DESEADO · corriendo = $VIVO ⇒ hay que desplegar"

# ── ⛔ CUARENTENA: UN COMMIT QUE YA TIRÓ PROD NO SE VUELVE A INTENTAR ────────────────────────
# Sin esto la agenda de 5 min es una máquina de repetir el incidente. Medido el 2026-09-24:
# `0e1fef3` no arrancaba (un módulo sin su import); el carril lo desplegó, el API murió, la
# reversión lo devolvió a `a2052fa1` a las 13:34:46 — y **a las 13:35:03 el siguiente disparo
# volvió a construirlo, esta vez con la caché, o sea en 3 segundos, y tiró prod de nuevo**. Dos
# ventanas de caída por un solo commit malo, y de haber seguido serían doce por hora.
#
# La cuarentena es por COMMIT, no por tiempo: reintentar dentro de 30 min el mismo binario que
# ya falló da el mismo resultado. Lo que la levanta es que alguien empuje algo distinto —
# o sea, que exista un arreglo. `--forzar` la ignora, para cuando se sabe lo que se hace.
CUARENTENA="$HOME/ops/prod/.auto-deploy-cuarentena"
FORZAR=0; [ "${1:-}" = "--forzar" ] && FORZAR=1
if [ -f "$CUARENTENA" ]; then
  _malo=$(cat "$CUARENTENA" 2>/dev/null)
  if [ "$_malo" = "$DESEADO" ] && [ "$FORZAR" = 0 ]; then
    di "EN CUARENTENA: $DESEADO ya tumbó producción en un intento anterior. No se reintenta."
    di "  Se levanta sola cuando origin/$RAMA avance a otro commit (o sea: cuando haya un arreglo)."
    di "  Para forzar igual: auto-deploy.sh --forzar"
    latir error "commit $DESEADO en cuarentena — no arranca; esperando un arreglo en origin/$RAMA"
    exit 1
  fi
  # El commit cambió: hubo un arreglo (o al menos algo distinto). Se limpia y se intenta.
  # `[OPS.ING.2]` En seco, no: «dice qué haría y NO toca nada» incluye la cuarentena.
  [ "$SECO" = 1 ] || rm -f "$CUARENTENA"
fi

# ── [VL.20.4] QUÉ SERVICIOS ENTRAN — portal y vendedor sólo si cambiaron ────────────────────
# ⛔ EL HUECO QUE CIERRA: hasta hoy este carril construía **sólo `api` y `worker`**. Medido el
# 2026-09-24, las imágenes de `portal` y `vendedor` tenían **34 horas**: un commit que tocara
# esas dos apps se mergeaba a `main` y **nunca llegaba a producción**, sin que nada lo dijera.
# (El frontend principal sí viajaba: `apps/view` va adentro de `trade-prod-api`.)
#
# `api` y `worker` van SIEMPRE, y no es pereza: `/api/health` y el humo del login son las dos
# comprobaciones de entrega de este carril, y las dos viven en el API. Además, con el grafo
# unificado el API es quien materializa `deps`/`src`/`build-api`, así que las otras imágenes
# salen casi gratis después.
#
# ⚠️ ES UNA HEURÍSTICA DE RUTAS, NO EL GRAFO DE Nx, y se declara. Lo correcto sería
# `nx show projects --affected`, pero `md` tiene el clon **sin `node_modules`**: Nx no puede
# correr acá. Entonces se hace CONSERVADORA — ante cualquier cambio compartido (o ante la duda,
# o si no se puede comparar) entran las cuatro. Equivocarse de más cuesta minutos de CPU;
# equivocarse de menos deja producción atrás sin avisar, que es el defecto que esto cierra.
# [K3S.22] Sin `api2`: el servicio se retiró del compose el 2026-10-01. ⚠️ Ojo con la lección
# que lo puso acá en primer lugar — `api2` ENTRÓ a esta lista porque NO estar en ella la dejó
# ocho horas sirviendo otra versión. Sacarla ahora es correcto sólo porque el servicio dejó de
# existir; si vuelve a haber una segunda réplica en Compose, tiene que volver a esta línea.
SERVICIOS="api worker"
_extra=''
if [ "$VIVO" != desconocido ] && git cat-file -e "$VIVO^{commit}" 2>/dev/null; then
  _cambios=$(git diff --name-only "$VIVO" HEAD 2>/dev/null)
  if echo "$_cambios" | grep -qE '^(libs/|package(-lock)?\.json|nx\.json|tsconfig|eslint\.config\.js|vitest\.shared\.ts|Dockerfile)'; then
    _extra='portal vendor'
    di "cambió algo compartido ⇒ entran también portal y vendedor"
  else
    echo "$_cambios" | grep -q '^apps/portal/' && _extra="$_extra portal"
    echo "$_cambios" | grep -q '^apps/vendor/' && _extra="$_extra vendor"
  fi
else
  _extra='portal vendor'
  di "no se pudo comparar contra $VIVO ⇒ se construyen las cuatro (conservador)"
fi
[ -n "$_extra" ] && SERVICIOS="$SERVICIOS $_extra"
# Se puede forzar la lista completa con AUTO_DEPLOY_SERVICIOS, igual que antes.
SERVICIOS="${AUTO_DEPLOY_SERVICIOS:-$SERVICIOS}"
di "servicios: $SERVICIOS"

# ═══ [K3S.27] QUÉ SE CONSTRUYE ≠ QUÉ SE DESPLIEGA DÓNDE ═════════════════════════════════════
#
# `$SERVICIOS` es "lo que cambió y hay que construir". Eso NO dice en qué mundo vive cada uno.
# Hasta el 2026-10-01 daba igual porque todos estaban en Compose; desde que `portal` y `vendor`
# viven en K3s, pasar la lista entera a `docker compose up -d` RESUCITA sus contenedores —
# la misma trampa que ya mordió con `depends_on` ([K3S.19], [K3S.23]).
#
# ⛔ ESTA LISTA Y LA ETIQUETA `migracion:` DE ops/k3s/*.yaml SON DOS DECLARACIONES DEL MISMO
# HECHO. Si se contradicen, el servicio se despliega en el mundo equivocado o en ninguno.
# Se mueven juntas, y `npm run check:k3s` compara el lado de `SERVICIOS_DEF`.
SERVICIOS_K3S="${AUTO_DEPLOY_SERVICIOS_K3S:-portal vendor worker api}"

SERVICIOS_COMPOSE=''
_s_k3s_tocados=''
for s in $SERVICIOS; do
  case " $SERVICIOS_K3S " in
    *" $s "*) _s_k3s_tocados="$_s_k3s_tocados $s" ;;
    *)        SERVICIOS_COMPOSE="$SERVICIOS_COMPOSE $s" ;;
  esac
done
SERVICIOS_COMPOSE=$(echo "$SERVICIOS_COMPOSE" | sed 's/^ *//')
# `[OPS.DOCK.2]` Lo que no vive en K3s se levanta con Compose, y md ya no tiene Docker: se dice y se frena aquí,
# antes de traer o aplicar nada, en vez de dejar un despliegue a medias.
if [ -n "$SERVICIOS_COMPOSE" ] && ! command -v docker >/dev/null 2>&1; then
  di "FALLO: $SERVICIOS_COMPOSE se despliegan con Compose y md ya no tiene Docker — muévelos a K3s"
  latir error "servicio en Compose sin Docker: $SERVICIOS_COMPOSE"; exit 1
fi
_s_k3s_tocados=$(echo "$_s_k3s_tocados" | sed 's/^ *//')
di "   en Compose: ${SERVICIOS_COMPOSE:-(ninguno)}  ·  en K3s: ${_s_k3s_tocados:-(ninguno)}"

if [ "$SECO" = 1 ]; then di "SECO: acá se construiría y recrearía ($SERVICIOS). No se toca nada."; exit 0; fi

# ── La compuerta de migraciones, ANTES de construir ─────────────────────────
# Se reusa la de `deploy.sh` en vez de reimplementarla: dos compuertas para lo mismo divergen, y
# la que se olvide de actualizar es la que va a dejar pasar el despliegue malo (ADR-056).
# ⛔ `LC_ALL=C` NO es cosmético. Sin él `sort` usa el orden de la configuración regional y `comm`
# —que exige orden byte a byte— avisa `archivo 1 no está en orden ordenado` **por stderr** y
# devuelve un resultado que no vale. Con `2>/dev/null` de por medio ese aviso no se ve, y la
# compuerta puede DEJAR PASAR una migración pendiente o inventar una que no existe. Medido el
# 2026-09-24 en `md`: los tres avisos salieron; esa vez el veredicto coincidió de casualidad
# (4 pendientes con los dos órdenes), lo cual es justo lo que vuelve invisible al defecto.
sh "$HOME/ops/prod/pgprod.sh" -At -c 'SELECT name FROM public.knex_migrations' 2>/dev/null \
  | tr -d '\r' | grep -E '\.js$' > /tmp/ad-prod.txt
if [ ! -s /tmp/ad-prod.txt ]; then
  di "FALLO: no se pudo leer public.knex_migrations — estado de migraciones NO MEDIDO. No se despliega a ciegas."
  latir error "no se pudo leer knex_migrations"; exit 1
fi

# ── [VL.21] CLASIFICA, NO SÓLO RESTA ────────────────────────────────────────
# ⛔ El 2026-09-24 esta compuerta frenó un despliegue por DOS migraciones que **no había que
# aplicar**: los nombres viejos de un renombre a medio commitear, cuyo contenido ya había
# corrido en prod bajo otro nombre. El reflejo natural —aplicarlas— habría dejado en
# `knex_migrations` una fila para un archivo que al commitearse el renombre deja de existir,
# que es el estado que este proyecto ya vivió como "directory corrupt" → crash loop.
# La lógica vive en `clasificar-migraciones.awk`, compartido con `deploy.sh`, porque dos
# compuertas para lo mismo divergen y la que se olvide es la que va a dejar pasar el error.
#
# ⭐ Y se va `comm -23` con su `LC_ALL=C`: comparar por blob de git no depende del orden, así
# que el modo de falla del `sort` regional deja de existir en vez de quedar tapado.
CLASIF="$HOME/ops/prod/clasificar-migraciones.awk"
if [ ! -f "$CLASIF" ]; then
  di "FALLO: falta $CLASIF — no se puede clasificar y no se despliega a ciegas."
  di "  Se sube con: ops/prod/deploy.sh --verificar (es el flag liviano que llama a subir_compose; --imagenes NO sincroniza guiones, construye imagenes)."
  latir error "falta clasificar-migraciones.awk en md"; exit 1
fi
git ls-tree -r HEAD database/migrations-newdb/ \
  | awk '{ n = split($4, p, "/"); if (p[n] ~ /\.js$/) print $3 " " p[n] }' > /tmp/ad-blobs.txt
CLAS=$(awk -v prod=/tmp/ad-prod.txt -f "$CLASIF" /tmp/ad-blobs.txt) || {
  di "FALLO: el clasificador de migraciones salió con error. NO MEDIDO."
  latir error "clasificador de migraciones falló"; exit 1
}
DUPS=$(printf '%s\n' "$CLAS" | grep '^DUP ' || true)
PEND=$(printf '%s\n' "$CLAS" | grep '^PEND ' | sed 's/^PEND //' || true)

if [ -n "$DUPS" ]; then
  di "ℹ️ $(echo "$DUPS" | wc -l | tr -d ' ') archivo(s) que prod no tiene pero cuyo contenido YA corrió con otro nombre (renombre a medio commitear) — NO se aplican, NO frenan:"
  echo "$DUPS" | sed 's/^DUP /      /; s/ / → ya aplicada como /2'
fi
if [ -n "$PEND" ]; then
  n=$(echo "$PEND" | wc -l | tr -d ' ')

  # ── [CD.1] PENDIENTE NO ES LO MISMO QUE BLOQUEANTE ──────────────────────────
  # Hasta hoy cualquier migración pendiente frenaba el despliegue entero. El freno es correcto
  # —el riesgo real es subir código que espera columnas inexistentes, como dice la cabecera— pero
  # era INDISCRIMINADO: un hotfix de frontend no podía salir porque alguien dejó a medio aplicar
  # una matvista de compras que ese hotfix ni nombra.
  #
  # `compuerta-migraciones.sh` contesta la pregunta que de verdad importa: ¿alguno de los
  # archivos que cambian en ESTE despliegue nombra los objetos que las migraciones pendientes
  # crean? Si no los nombra, el código nuevo no puede necesitarlos.
  #   · ACOPLADO / NO_MEDIDO -> frena igual que antes, pero diciendo QUÉ archivo y QUÉ objeto.
  #   · DESACOPLADO          -> deja pasar el código; las migraciones siguen pendientes y el
  #                             latido las sigue declarando.
  #
  # ⛔ El sesgo va del lado seguro a propósito: si no se puede extraer el objeto de una migración
  #    (p.ej. una que sólo hace GRANT), eso es NO_MEDIDO y FRENA. No se adivina (ADR-056).
  COMPUERTA="$HOME/ops/prod/compuerta-migraciones.sh"
  if [ ! -f "$COMPUERTA" ]; then
    di "FRENADO: falta $COMPUERTA — no se puede decidir si las $n pendiente(s) bloquean. NO MEDIDO."
    di "  Se sube con: ops/prod/deploy.sh --verificar (es el flag liviano que llama a subir_compose; --imagenes NO sincroniza guiones, construye imagenes)."
    latir error "falta compuerta-migraciones.sh en md"
    exit 1
  fi

  di "$n migración(es) pendiente(s) — midiendo si el código de este despliegue las necesita:"
  echo "$PEND" | sed 's/^/      /'

  # ⛔ `$VIVO` es el commit HORNEADO en la imagen, y vale `desconocido` cuando Docker no reporta
  # etiqueta. Sin él no hay diff que medir, y medir nada no es lo mismo que medir cero: frena.
  # Lo mismo si el commit vivo quedó fuera del `--depth 50` del fetch — el diff falla adentro y
  # la compuerta devuelve NO_MEDIDO, que también frena.
  if [ "$VIVO" = "desconocido" ]; then
    di "FRENADO: no se pudo determinar el commit vivo — el acoplamiento es NO MEDIDO."
    latir error "$n migración(es) pendiente(s) y commit vivo desconocido"
    exit 1
  fi

  # ⛔ EL VEREDICTO SE CAPTURA ANTES DE IMPRIMIRLO. Escribir
  #    `if ... | node ... | sed`  leería el código de salida de **sed**, que siempre sale 0, y la
  #    compuerta diría "desacoplado" SIEMPRE. Este repo ya pagó ese error dos veces en `[VL.4]`
  #    (el wrapper que confundía "lock tomado" con "el comando falló"). `/bin/sh` no tiene
  #    `PIPESTATUS`, así que se guarda la salida y recién después se formatea.
  # ⛔ `sh`, NO `node`: en el host de `md` NO HAY node (medido el 2026-10-02). La compuerta
  # nacio en JS y no podia correr acá; peor, `node` ausente devuelve 127 y la linea de abajo
  # habria leido ese no-cero como "hay acoplamiento" — o sea la feature muerta, pero con cara
  # de estar funcionando. `clasificar-migraciones.awk` ya era awk por el mismo motivo.
  SALIDA_CG=$(printf '%s\n' "$PEND" | sh "$COMPUERTA" \
       --repo "$REPO_DIR" --dir database/migrations-newdb \
       --desplegado "$VIVO" --objetivo "$(git rev-parse HEAD)" 2>&1)
  VEREDICTO_CG=$?
  printf '%s\n' "$SALIDA_CG" | sed 's/^/      /'

  if [ "$VEREDICTO_CG" -eq 0 ]; then
    di "migraciones: $n pendiente(s), pero DESACOPLADAS de este cambio — se despliega el código."
    di "  ⚠️ Siguen pendientes: aplicarlas a mano, una por una, con lock_timeout."
  else
    di "FRENADO: el código de $DESEADO necesita esquema que prod no tiene (detalle arriba)."
    di "Se aplican a mano, una por una, con lock_timeout. NUNCA migrate:latest (hay DOS knex_migrations)."
    latir error "$n migración(es) sin aplicar y ACOPLADAS al cambio — despliegue frenado"
    # ⛔ `[CD.21]` SALE 3, NO 1. FRENADO NO ES FALLADO, y confundirlos cuesta un paso a mano.
    #
    # Medido el 2026-10-05: el vigía frenó acá por la columna `reconciliation.blind_counts.secuencia`,
    # alguien aplicó la migración treinta segundos después… y el despliegue **no se relanzó solo**.
    # El vigía ya había guardado el SHA como visto —a propósito, para que un despliegue FALLIDO no
    # reintente en bucle cada 30 s— y se quedó esperando un movimiento de `ci-green` que no iba a
    # llegar. Hubo que empujarlo a mano.
    #
    # ⭐ La diferencia es real y vale separarla: cuando esto FRENA **no se rompió nada**. El código
    #    es bueno, la base está sana, y la condición que bloquea es REVERSIBLE — se levanta sola en
    #    cuanto alguien aplica la migración. Un build roto, en cambio, no se arregla esperando.
    #
    # Los otros 24 caminos de este guion siguen saliendo 1. Sólo este dice "bloqueado, reintentá".
    # Mismo patrón que `gitleaks --exit-code 7` en el pre-commit: un código propio para separar
    # "encontré algo" de "no pude correr".
    exit 3
  fi
else
  di "migraciones: prod al día"
fi

# ── `[CI.SELLO]` La compuerta de CI, ANTES de construir ─────────────────────
# Sólo se despliega un commit que el CI haya SELLADO (job `sellar` en ci.yml, que mueve la rama
# marcadora `ci-green` cuando `build` y `secret-scan` pasan).
#
# ── Por qué acá y no en GitHub ──────────────────────────────────────────────
# Porque la protección de rama no se va a comprar (decisión del 2026-09-30) y en un repo privado
# de plan free no existe. La cabecera de este archivo decía "acá sólo entra lo que pasó por la
# rama protegida" — **era falso**: `main` no tiene ninguna protección, así que hasta hoy este
# script desplegaba lo que hubiera en `origin/main`, verde o rojo. Ésta es la compuerta que esa
# frase daba por hecha.
#
# ⭐ Y es la única que NO se evade: `.githooks/pre-push` vive en la máquina de cada dev, se salta
# con `--no-verify` y no existe para quien no corrió `npm run hooks:install`. Esto corre en `md`.
#
# ── Qué frena y qué no, a propósito ─────────────────────────────────────────
#   · build roto o secreto filtrado → FRENA. Lo primero no funciona; lo segundo ya se filtró.
#   · lint/tests/estilo (`verify`)  → NO frena. Hoy está rojo por deuda preexistente y exigirlo
#     dejaría a producción sin despliegues desde el primer día. Se declara en el CI.
#
# ⚠️ "Todavía sin sello" NO es un error: el CI tarda ~4 min y la agenda dispara cada 5, así que
#    la pasada que sigue a un push normalmente llega antes que el sello. Eso late `ok` y espera.
#    Recién a los 30 min se vuelve error — para entonces no es que falte, es que falló.
# ⚠️ Si `ci-green` no se puede traer, esto NO frena: no haber medido no es motivo para bloquear
#    un despliegue (ADR-056, mismo criterio que la auto-reversión con la red caída).
# ⚠️ La lógica NO vive acá: vive en `compuerta-ci.sh`, por lo mismo que `clasificar-migraciones.awk`
#    — para que `test-compuerta-ci.sh` pueda correr EL MISMO archivo que corre en producción.
COMPUERTA_CI="$HOME/ops/prod/compuerta-ci.sh"
AVISO_CI=""   # se llena sólo si se desplegó sin compuerta; viaja hasta el latido final
if [ "${AUTO_DEPLOY_SIN_CI:-0}" = "1" ]; then
  di "compuerta CI: SALTEADA a mano (AUTO_DEPLOY_SIN_CI=1)"
elif [ ! -f "$COMPUERTA_CI" ]; then
  # ⛔ NO se frena por esto, y la primera versión SÍ lo hacía — habría parado TODOS los despliegues
  #    desde el commit que la introdujo hasta que alguien hiciera el `scp`. Los archivos de
  #    `ops/prod/` llegan a `md` a mano (igual que `clasificar-migraciones.awk`), así que "todavía
  #    no está copiada" es el estado NORMAL el día que esto se publica, no una avería.
  # ⚠️ Pero tampoco se finge verde: late `ok` con la nota que lo dice, así se ve en Salud BD que la
  #    compuerta NO está puesta. Un gate ausente que no se declara es indistinguible de uno que
  #    pasa — que es exactamente cómo este repo llegó a desplegar rojo sin que nadie lo notara.
  di "compuerta CI: NO INSTALADA — falta $COMPUERTA_CI en md. Se sigue, pero NADIE está mirando el CI."
  di "  Instalarla:  scp ops/prod/compuerta-ci.sh superoot@192.168.0.222:~/ops/prod/"
  # ⚠️ El aviso viaja hasta el latido FINAL, no se late acá: el `latir ok` del cierre pisaría a
  #    éste y en Salud BD no quedaría rastro de que se desplegó a ciegas.
  AVISO_CI=" · ⚠️ SIN compuerta de CI (falta compuerta-ci.sh en md)"
else
  VEREDICTO=$(sh "$COMPUERTA_CI" "$REPO_DIR" HEAD 2>&1); RC=$?
  case "$RC" in
    0)  di "compuerta CI: $VEREDICTO" ;;
    10) di "compuerta CI: $VEREDICTO"
        di "  El CI tarda ~4 min y esta agenda dispara cada 5; la pasada que viene lo agarra."
        latir ok "esperando el sello del CI para $DESEADO"
        exit 0 ;;
    30) di "compuerta CI: $VEREDICTO — se sigue, no se frena por no haber medido (ADR-056)." ;;
    *)  di "FRENADO: $VEREDICTO"
        di "  O falló build/secret-scan, o el job 'sellar' no corrió. Mirá: gh run list --branch $RAMA --limit 3"
        di "  Escape de emergencia: AUTO_DEPLOY_SIN_CI=1 sh \$HOME/ops/prod/auto-deploy.sh"
        latir error "$DESEADO sin sello del CI — despliegue frenado"
        exit 1 ;;
  esac
fi

# ── `[CONTEO.ABIERTO]` ¿HAY GENTE CONTANDO AHORA MISMO? ─────────────────────
# Ley 15 de `CLAUDE.md` y «Nunca» 10: el día del evento no sale a prod nada, de ningún módulo.
# Es el candado (1) de los cuatro que `docs/METODO_DE_TRABAJO.md` §5b dejó propuestos —
# «hasta que existan, estas reglas son una intención».
#
# ⭐ VA DESPUÉS DEL SELLO, NO ANTES, Y ES A PROPÓSITO: la de CI es más barata (lee un ref de
#    git) y descarta la mayoría de las pasadas; ésta abre una conexión a la base. Al revés se
#    estaría consultando prod cada 5 min para después descartar por falta de sello.
#
# ⚠️ FRENA CON `latir ok` Y `exit 0`, NO CON ERROR. Un conteo dura horas: durante Morelia
#    Abastos esta agenda corre ~96 veces. Con `latir error` Salud BD gritaría toda la jornada
#    por una compuerta que está haciendo exactamente lo suyo, y el grito que no significa nada
#    es el que se aprende a ignorar. Esperar no es fallar.
#
# ⚠️ Si falta el archivo NO se frena, por lo mismo que la compuerta de CI (ver arriba): los
#    `ops/prod/` llegan a `md` a mano, así que "todavía no está copiada" es el estado normal el
#    día que esto se publica. Se late el aviso para que la ausencia no se confunda con un verde.
COMPUERTA_CONTEO="$HOME/ops/prod/compuerta-conteo.sh"
AVISO_CONTEO=""
if [ "${AUTO_DEPLOY_SIN_CONTEO:-0}" = "1" ]; then
  di "compuerta conteo: SALTEADA a mano (AUTO_DEPLOY_SIN_CONTEO=1)"
elif [ ! -f "$COMPUERTA_CONTEO" ]; then
  di "compuerta conteo: NO INSTALADA — falta $COMPUERTA_CONTEO en md. Se sigue, pero NADIE está"
  di "  mirando si hay gente contando. Instalarla:"
  di "  scp ops/prod/compuerta-conteo.sh superoot@192.168.0.222:~/ops/prod/"
  AVISO_CONTEO=" · ⚠️ SIN compuerta de conteo (falta compuerta-conteo.sh en md)"
else
  VER_CONTEO=$(sh "$COMPUERTA_CONTEO" 2>&1); RC_CONTEO=$?
  if [ "$RC_CONTEO" -eq 0 ]; then
    di "compuerta conteo: $VER_CONTEO"
  else
    di "ESPERANDO: hay un inventario en curso — no se despliega con gente contando"
    echo "$VER_CONTEO" | while IFS= read -r L; do di "  $L"; done
    di "  Cada despliegue reinicia la API. Medido el 8-dic: se reinició con gente contando."
    di "  Escape de emergencia: AUTO_DEPLOY_SIN_CONTEO=1 sh \$HOME/ops/prod/auto-deploy.sh"
    latir ok "inventario en curso — $DESEADO espera a que cierre el conteo"
    exit 0
  fi
fi

# ── ⛔ COMPUERTA DE DISCO: no se construye sin espacio ───────────────────────────────────────
#
# **El 2026-10-08 producción se cayó por disco, y el despliegue fue quien la empujó.** El nodo
# venía bajando todo el día (45 → 40 → 34 → 31 GB, ~4 GB por despliegue, cinco despliegues);
# nadie frenó, se construyó igual, el kubelet marcó `DiskPressure=True`, puso
# `node.kubernetes.io/disk-pressure:NoSchedule` y **desalojó a `pg-prod`**. Sin base, nada
# arrancaba. La recuperación costó ~13 min y sólo empezó cuando se liberaron 46 GB a mano.
#
# ⭐ Este freno es el que faltaba. Construir seis imágenes es la operación que MÁS disco consume
# en toda la máquina, y era la única sin comprobar que hubiera dónde ponerlas. El resto de las
# compuertas (arranque, migraciones, sello, humo) miran si el código está bien; ninguna miraba si
# el servidor podía recibirlo.
#
# ⚠️ No se limita a frenar: **primero intenta resolverlo**. Llama a la poda y vuelve a medir. Si
# el espacio aparece, sigue; si no, se niega — porque desplegar acá no es "arriesgado", es la
# causa comprobada de una caída, y un despliegue que no entra es infinitamente más barato que una
# base de datos desalojada.
#
# El piso es 55 GB: el kubelet desaloja por debajo del **5 % de `nodefs`** (`evictionHard`, leído
# de `configz` el 2026-12-08; antes este comentario decía 10 %, y era falso), y un despliegue se
# come ~4 GB. Desde [OPS.DISCO.5] (2026-12-08) `/` mide 749 GB: el 5 % son 37 GB y el piso queda
# 18 GB por encima. Si el disco vuelve a crecer, este número se recalcula.
PISO_DEPLOY_GB="${AUTO_DEPLOY_PISO_GB:-55}"
libre_gb_ad() { df -BG --output=avail / 2>/dev/null | tail -1 | tr -dc '0-9'; }

_LIBRE=$(libre_gb_ad)
if [ "${_LIBRE:-0}" -lt "$PISO_DEPLOY_GB" ]; then
  di "disco: ${_LIBRE}GB libres, bajo el piso de ${PISO_DEPLOY_GB}GB — podando ANTES de construir"
  if [ -f "$HOME/ops/prod/podar-disco.sh" ]; then
    sh "$HOME/ops/prod/podar-disco.sh" 2>&1 | sed 's/^/      /' || true
  else
    di "   aviso: falta ~/ops/prod/podar-disco.sh — no se pudo podar"
  fi
  _LIBRE=$(libre_gb_ad)
  if [ "${_LIBRE:-0}" -lt "$PISO_DEPLOY_GB" ]; then
    di "FRENADO: ${_LIBRE}GB libres tras podar, sigue bajo el piso de ${PISO_DEPLOY_GB}GB."
    di "  Construir seis imágenes acá tira el nodo a DiskPressure y el kubelet desaloja pg-prod."
    di "  Qué mirar:  df -h /  ·  docker system df  ·  du -sh ~/pgbackrest ~/backups"
    di "  Escape, si sabés lo que hacés:  AUTO_DEPLOY_PISO_GB=0 sh \$HOME/ops/prod/auto-deploy.sh"
    latir error "despliegue de $DESEADO FRENADO: ${_LIBRE}GB libres < piso ${PISO_DEPLOY_GB}GB (la poda no alcanzó)"
    exit 1
  fi
  di "disco: ${_LIBRE}GB libres tras podar — se sigue"
else
  di "disco: ${_LIBRE}GB libres (piso ${PISO_DEPLOY_GB}GB)"
fi

# ── Construir y recrear ─────────────────────────────────────────────────────
# ⚠️ Las funciones se DEFINEN antes de usarlas: en `sh` no hay izado. Estaba declarada 50
# lineas mas abajo y el 2026-09-24 la corrida real imprimio `guardar_anteriores: not found` y
# siguio como si nada (`set -u` cubre variables, no comandos) — o sea que el despliegue corria
# **con la reversion desarmada**, que es justo el defecto que esta funcion existe para cerrar.
# ── ⛔ CADA SERVICIO VUELVE A **SU** IMAGEN ANTERIOR, NO A LA DEL API ────────────────────────
# La primera versión re-etiquetaba `$img:$ANTERIOR` para los dos, y `$ANTERIOR` es el commit que
# servía **el API**. Medido el 2026-09-24: `trade-prod-worker:a2052fa1` NO EXISTÍA (el worker no
# se reconstruye en cada despliegue; el suyo era `022a2604`, de 18 h antes), así que el
# `docker image inspect` fallaba, el `&&` saltaba el re-etiquetado en silencio, y
# `trade-prod-worker:latest` **se quedaba apuntando al build NUEVO que acababa de fallar**. O sea
# que la reversión devolvía el API a lo bueno y **dejaba el worker en lo roto** — quedó en bucle
# de reinicio, y el log decía `revertido.` igual.
#
# Ahora se guarda el ID de imagen de cada servicio ANTES de construir, que es la única forma de
# saber a qué volver: la etiqueta de commit puede no existir para ese servicio, pero el ID que
# estaba corriendo siempre existe.
guardar_anteriores() {
  # `[OPS.DOCK.2]` Sólo los contenedores de Compose tienen "imagen anterior" en Docker; los de K3s se revierten con
  # `rollout undo`. Sin Docker no hay nada que guardar, y la función sigue existiendo (la comprueba el bloque de abajo).
  command -v docker >/dev/null 2>&1 || return 0
  for s in $SERVICIOS; do
    c=$(cont_de "$s"); [ -n "$c" ] || continue
    _id=$(docker inspect -f '{{.Image}}' "$c" 2>/dev/null)
    [ -n "$_id" ] && eval "PREV_$s=\$_id"
  done
}

ANTERIOR="$VIVO"
# ⛔ ANTES de construir. El `docker build -t …:latest` PISA la etiqueta `latest`, así que después
# del build ya no hay forma de saber qué imagen estaba sirviendo cada servicio.
#
# ⛔ Y se comprueba que la función EXISTA. `sh` no falla ante un comando inexistente: escribe
# `not found` por stderr y SIGUE. Como la salida del carril va a un log que nadie mira en vivo,
# eso permite que el despliegue corra **con la reversión desarmada** — es lo que pasó a las 14:20
# del 2026-09-24, con la función declarada 50 líneas más abajo (en `sh` no hay izado). `sh -n`
# tampoco lo ve: es sintácticamente válido. La única forma de que se note es preguntar.
command -v guardar_anteriores >/dev/null 2>&1 || {
  di "FALLO: guardar_anteriores no está definida — la reversión quedaría sin a qué volver. No se despliega."
  latir error "auto-deploy roto: guardar_anteriores no definida"
  exit 1
}
guardar_anteriores
cd "$REPO_DIR" || exit 1
# ── [VL.20.1/.4] UN GRAFO, CUATRO DESTINOS ──────────────────────────────────────────────────
# Las cuatro apps salen del MISMO `/Dockerfile` con `--target`. Antes eran cuatro archivos
# (herencia de Railway) y **el worker recompilaba `nx build api`, la misma tarea que la imagen
# de api acababa de compilar 3 minutos antes**. Verificado el 2026-09-24 con `--progress=plain`:
# en el build del worker el paso `build-api` ahora sale `CACHED`, y el worker bajó de 1m34–1m54
# a **57 s** (de los cuales 45 s son el `COPY` de `node_modules`, que es su piso real).
#
# ⛔ EL ORDEN ESTÁ FIJO Y NO SE TOCA: `api` primero, porque es quien materializa `deps`, `src`
# y `build-api`. Por eso se recorre esta lista y no `$SERVICIOS`, que puede venir en cualquier
# orden.
#
# `GIT_COMMIT_ISO`: el sello de portal/vendedor dejó de llevar un reloj de pared (`date -u`),
# que los condenaba a nunca acertar el caché de Nx. ⚠️ `--date=format:` NO respeta `TZ` (usa la
# zona del commit); va `--date=format-local:`. Medido: con `format:` un commit de las 18:16
# -06:00 salía rotulado `18:16:50Z`, una hora falsa.
COMMIT_ISO=$(TZ=UTC git show -s --date=format-local:'%Y-%m-%dT%H:%M:%SZ' --format=%cd HEAD 2>/dev/null)

# ⛔ EL GUION Y EL REPO TIENEN QUE HABLAR EL MISMO IDIOMA, y se comprueba antes de construir.
# Este archivo vive INSTALADO en `~/ops/prod/` y el código viene de `origin/$RAMA`: son dos
# cosas que se actualizan por caminos distintos y pueden quedar desfasadas. Si esta versión
# —que construye por `--target`— se encuentra un `Dockerfile` viejo (uno por servicio), el
# `docker build` fallaría con un error de Docker que no menciona la causa.
# Se declara el desfase con el arreglo al lado (ADR-056), en vez de dejar 288 fallos por día
# con un mensaje que no se entiende.
if ! grep -q 'AS runner-api' Dockerfile 2>/dev/null; then
  di "FALLO: el Dockerfile de $DESEADO no tiene destinos (\`AS runner-api\`), pero este carril"
  di "  construye con \`--target\`. El guion instalado va ADELANTE del código de origin/$RAMA."
  di "  Arreglo: subí el commit del grafo unificado, o reinstalá la versión anterior del carril."
  latir error "auto-deploy desfasado: el Dockerfile de $DESEADO no declara runner-api"
  exit 1
fi

# ══════════════════════════════════════════════════════════════════════════════════════════
# ⛔ [RD.55] COMPUERTA DE DISCO — ANTES de construir, no después.
#
# ── Lo que pasó el 2026-10-08, medido ─────────────────────────────────────────────────────
#
#   13:00  la poda corre (al FINAL del despliegue) y declara:
#          "⛔ el disco quedó en 33GB libres, por debajo del piso de 60GB" + exit 1
#   13:00  este guion lo ignora a propósito: "aviso: la poda falló (el despliegue NO se toca)"
#   13:22  otro despliegue: se construyen SEIS imágenes más sobre ese disco
#   15:2x  disco al 95% · 27 GB · DiskPressure=True · el kubelet desaloja TODO
#          pg-prod en Error, api/portal/vendor/caddy en Pending — PRODUCCIÓN CAÍDA
#          y el host terminó reiniciándose
#
# ⭐ El defecto no era que faltara medición: la había, con el número exacto y en el log. Era
# que **medía después de gastar y no frenaba**. La poda corre al final porque limpia lo que
# el despliegue acaba de ensuciar — correcto— pero entonces NADIE mira el disco antes de
# escribirle ~6 GB de imágenes nuevas.
#
# ⚠️ Y la razón por la que el `|| di "aviso"` de abajo está escrito así también era buena: que
# una poda que falla no frene los despliegues. Las dos cosas pueden convivir — lo que no
# puede es que *nadie* frene. Acá se separa: **la poda que falla no frena; el disco sin
# espacio sí**, y son dos preguntas distintas.
#
# ── La política ───────────────────────────────────────────────────────────────────────────
#   libre >= PISO            se construye sin más
#   libre <  PISO            se poda PRIMERO y se vuelve a medir
#   libre <  CORTE después   se ABORTA el despliegue y se declara
#
# ⛔ Abortar es lo correcto aunque duela: un despliegue demorado se reintenta solo en 120 s;
# un nodo desalojado se lleva puesta la base, deja la pantalla caída y terminó en un
# reinicio. No son riesgos del mismo tamaño.
_libre_gb() { df -BG --output=avail / 2>/dev/null | tail -1 | tr -dc '0-9'; }
PISO_CONSTRUIR_GB="${AD_PISO_CONSTRUIR_GB:-60}"
CORTE_CONSTRUIR_GB="${AD_CORTE_CONSTRUIR_GB:-35}"

_l=$(_libre_gb)
if [ "${_l:-999}" -lt "$PISO_CONSTRUIR_GB" ]; then
  di "disco en ${_l}GB libres, bajo el piso de ${PISO_CONSTRUIR_GB}GB — se poda ANTES de construir"
  if [ -f "$HOME/ops/prod/podar-disco.sh" ]; then
    sh "$HOME/ops/prod/podar-disco.sh" 2>&1 | sed 's/^/      /' || true
  else
    di "aviso: falta podar-disco.sh — no se pudo liberar nada"
  fi
  _l=$(_libre_gb)
  di "disco tras la poda: ${_l}GB libres"
fi

if [ "${_l:-999}" -lt "$CORTE_CONSTRUIR_GB" ]; then
  di "⛔ ABORTO: ${_l}GB libres, por debajo del corte de ${CORTE_CONSTRUIR_GB}GB."
  di "   Construir seis imágenes acá es lo que el 2026-10-08 dejó el nodo en DiskPressure y"
  di "   tiró producción. El vigía reintenta en 120 s; el disco lo tiene que mirar una persona."
  di "   Lo que libera de verdad: docker buildx prune -af (la caché NO pierde datos, sólo"
  di "   hace lento el próximo build). Las imágenes por commit son los puntos de regreso."
  latir error "despliegue abortado: ${_l}GB libres, bajo el corte de ${CORTE_CONSTRUIR_GB}GB"
  exit 1
fi
# ══════════════════════════════════════════════════════════════════════════════════════════

# ⛔ [K3S.42] LO QUE K3s FIJA SE CONSTRUYE SIEMPRE, CAMBIE O NO.
#
# `$SERVICIOS` responde "qué cambió". Los manifiestos responden otra cosa: fijan TODAS sus
# imágenes al commit del día (`__COMMIT__`). Son dos reglas incompatibles, y cuando el diff es
# angosto —uno que no toca `libs/`, `apps/portal/` ni `apps/vendor/`— la heurística saltea
# portal y vendedor, el manifiesto igual los pide en el commit nuevo, y el despliegue entero
# se cae en la compuerta de [K3S.24].
#
# Medido el 2026-10-05: un commit que sólo tocaba `apps/view/` y `ops/prod/` dio
# `servicios: api worker`, y el despliegue murió con "el registry no tiene estas imágenes en
# :d76937fe — trade-prod-portal trade-prod-vendor". Prod quedó clavado tres commits atrás,
# con la pantalla del arqueo rota a la vista de las cajeras.
#
# ⭐ Es EL MISMO defecto que [K3S.41] ya cerró para caddy y pg, con el mismo argumento escrito
# ahí abajo: a este precio, preguntarse si hace falta cuesta más que hacerlo, y la pregunta es
# justo donde se cuela el olvido. Lo que aquel bloque no vio es que su propio `continue` sobre
# portal/vendor —"ya arriba"— sólo es cierto cuando la heurística los dejó entrar.
#
# ⚠️ El criterio NO es "las cuatro siempre": es "lo que K3s fija". Si mañana una app vuelve a
# vivir sólo en Compose, su manifiesto deja de fijarla y la heurística vuelve a mandar sobre
# ella sola. La lista sale de los manifiestos, que son la fuente de la verdad de qué se pide.
_k3s_fija=$(sed -n 's#^[[:space:]]*image:[[:space:]]*localhost:5000/\([A-Za-z0-9._-]*\):__COMMIT__.*#\1#p' \
              "${K3S_DIR:-$HOME/ops/k3s}"/*.yaml 2>/dev/null | sort -u || true)

# ── `[OPS.CI.1]` Traer de GHCR en vez de construir ──────────────────────────────────────────
# Se pide por el sha COMPLETO (sin ambigüedad de abreviatura) y se ESPERA: el CI publica unos
# minutos después de sellar y `soltar` puede llegar antes. ⛔ Se VERIFICA el `GIT_COMMIT_SHA`
# horneado contra `DESEADO`: es lo que `/api/health` va a contestar y lo que la verificación de
# abajo compara — una imagen con otro sello haría ver como fallido un despliegue que sí corrió.
# No hay vuelta silenciosa a `docker build`: si GHCR no la tiene, se frena y se dice (para
# construir acá, `AUTO_DEPLOY_IMAGENES=local`).
SHA_COMPLETO=$(git rev-parse HEAD)
traer_de_ghcr() { # traer_de_ghcr <img>
  _ref="$GHCR/$1:$SHA_COMPLETO"
  _fin=$(( $(date +%s) + GHCR_ESPERA_MIN * 60 ))
  di "trayendo $1:$DESEADO de GHCR — la construyó el CI"
  [ -x "$CRANE" ] || { di "FALLO: falta crane en $CRANE ([OPS.DOCK.2])"; latir error "auto-deploy sin crane"; return 1; }
  until "$CRANE" digest "$_ref" >"/tmp/auto-pull-$1.log" 2>&1; do
    if [ "$(date +%s)" -ge "$_fin" ]; then
      di "FALLO: GHCR no tiene $_ref tras ${GHCR_ESPERA_MIN} min — $(tail -1 "/tmp/auto-pull-$1.log")"
      di "  ¿corrió «Imágenes (GHCR)» para este commit? ¿el paquete es público?"
      latir error "GHCR sin $1:$DESEADO tras ${GHCR_ESPERA_MIN} min"; return 1
    fi
    # ⛔ `[OPS.CD.3]` Si mientras se espera la imagen ya se soltó un commit más nuevo, éste quedó
    # superado: se deja y el vigía sigue con el nuevo. El 2026-12-09 la imagen de vendor de
    # `8e2743086` no se construyó (npm, `EIDLETIMEOUT`) y el despliegue la esperó hasta el tope
    # de `GHCR_ESPERA_MIN` con 7 commits ya sellados detrás, cuyas imágenes sí existían. Sale 4,
    # antes de aplicar nada: no hay que revertir. Una lectura fallida del remoto no decide nada.
    _ahora=$(git ls-remote origin "refs/heads/$RAMA" 2>/dev/null | cut -f1)
    if [ -n "$_ahora" ] && [ "$_ahora" != "$SHA_COMPLETO" ]; then
      di "SUPERADO: $RAMA ya está en $(printf %s "$_ahora" | cut -c1-9) mientras esperaba $1:$DESEADO en GHCR — se deja $DESEADO, sigue el nuevo"
      exit 4
    fi
    sleep 30
  done
  _sello=$("$CRANE" config "$_ref" 2>/dev/null | jq -r '.config.Env[]?' 2>/dev/null \
             | sed -n 's/^GIT_COMMIT_SHA=//p')
  if [ "$_sello" != "$DESEADO" ]; then
    di "FALLO: la imagen de GHCR dice GIT_COMMIT_SHA=${_sello:-vacío} y este despliegue es $DESEADO"
    latir error "sello de $1 en GHCR (${_sello:-vacío}) distinto de $DESEADO"; return 1
  fi
  # Directo al registro de md con la etiqueta corta que piden los manifiestos. Ya no hay `:latest` local: nadie lo
  # leía desde que las apps viven en K3s, que piden la imagen por commit.
  if ! "$CRANE" copy "$_ref" "localhost:5000/$1:$DESEADO" >"/tmp/auto-copia-$1.log" 2>&1; then
    di "FALLO: no se pudo copiar $_ref al registro — $(tail -1 "/tmp/auto-copia-$1.log")"
    latir error "crane copy de $1:$DESEADO falló"; return 1
  fi
  di "  copiada a localhost:5000/$1:$DESEADO"
}
[ "$IMAGENES" = ghcr ] && di "imágenes de las apps: GHCR ($GHCR), no se construye acá"

for s in api worker portal vendor; do
  img=$(img_de "$s"); [ -n "$img" ] || continue
  # Entra si cambió, O si un manifiesto de K3s la va a pedir en este commit.
  _cambio=no
  case " $SERVICIOS " in *" $s "*) _cambio=si ;; esac
  if [ "$_cambio" = no ]; then
    if echo "$_k3s_fija" | grep -qx "$img"; then
      di "  $img no cambió, pero K3s la fija en :$DESEADO ⇒ se construye igual"
    else
      continue
    fi
  fi
  if [ "$IMAGENES" = ghcr ]; then
    traer_de_ghcr "$img" || exit 1
    continue
  fi
  di "construyendo $img:$DESEADO"
  if ! docker build -q -f Dockerfile --target "runner-$s" \
        --build-arg GIT_COMMIT_SHA="$DESEADO" --build-arg GIT_COMMIT_ISO="$COMMIT_ISO" \
        -t "$img:$DESEADO" -t "$img:latest" . >/tmp/auto-build-$s.log 2>&1; then
    di "FALLO: no compiló $img"
    tail -15 /tmp/auto-build-$s.log | sed 's/^/      /'
    latir error "build de $img falló en $DESEADO"; exit 1
  fi
done

# ═══ [K3S.41] LO QUE K3s CONSUME Y ESTE CARRIL NO CONSTRUÍA ════════════════════════════════
#
# El bucle de arriba construye las apps (salen del Dockerfile unificado por --target): las que
# cambiaron, mas las que K3s fija en este commit ([K3S.42]). Decia "las CUATRO" y no era
# cierto cuando el diff era angosto -- de ahi salia el `continue` de abajo apoyado en una
# premisa falsa.
# Pero los manifiestos de prod también consumen imágenes que NO son apps de Node —hoy
# trade-prod-caddy, mañana trade-prod-pg— y este carril nunca las tocaba.
#
# ⛔ Eso costó 32 minutos de sitio abajo el 2026-10-01: caddy migró al clúster, su manifiesto
# empezó a pedir el commit del día, nadie lo construía ni lo publicaba, y como caddy es
# Recreate el pod viejo muere antes de descubrir que el nuevo no tiene imagen.
#
# ⭐ Se construyen SIEMPRE, no "cuando cambian": medido con caché, caddy 2 s y pg 9 s. A ese
# precio, preguntarse si hace falta cuesta más que hacerlo — y la pregunta es justo donde se
# cuela el olvido. Además así el tag por commit DICE LA VERDAD: la imagen se construyó con el
# Dockerfile de ese commit, no se re-etiquetó una vieja.
_ya_publicadas=''
K3S_DIR_AD="${K3S_DIR:-$HOME/ops/k3s}"
# `[OPS.ING.1]` Sólo los manifiestos de `prod`. Los de `ingesta` (`trade-ingest`, `trade-relojes`) los despliega
# `desplegar-ingesta.sh` con etiqueta por contenido; antes se excluía `trade-ingest` por nombre, y la imagen nueva
# del lector habría caído en el `*)` de abajo y frenado el despliegue entero de la API.
_mf_prod=$(grep -l 'namespace: prod' "$K3S_DIR_AD"/*.yaml 2>/dev/null || true)
# shellcheck disable=SC2086
_imgs_k3s=$( [ -n "$_mf_prod" ] && sed -n 's#^[[:space:]]*image:[[:space:]]*localhost:5000/\([A-Za-z0-9._-]*\):__COMMIT__.*#\1#p' \
              $_mf_prod 2>/dev/null | sort -u || true)

for img in $_imgs_k3s; do
  case "$img" in
    trade-prod-api|trade-prod-worker|trade-prod-portal|trade-prod-vendor) continue ;;  # ya arriba
    trade-prod-caddy) _df=ops/prod/Dockerfile.caddy ;;
    trade-prod-pg)    _df=ops/prod/Dockerfile.pg ;;
    trade-prod-backup) _df=ops/prod/Dockerfile.backup ;;
    *)
      # ⛔ Una imagen nueva en los manifiestos que este carril no sabe construir NO se saltea en
      # silencio: eso es el defecto original repetido. Se declara y se frena (ADR-056).
      di "FALLO: el manifiesto pide $img y este carril no sabe con qué Dockerfile construirla."
      di "  Agregá el par imagen|Dockerfile acá y en publicar_prod de deploy.sh."
      latir error "auto-deploy no sabe construir $img que K3s consume"
      exit 1 ;;
  esac
  [ -f "$_df" ] || { di "FALLO: falta $_df para $img"; latir error "falta $_df"; exit 1; }
  di "construyendo $img:$DESEADO"
  if ! docker build -q -f "$_df" \
        --build-arg GIT_COMMIT_SHA="$DESEADO" --build-arg GIT_COMMIT_ISO="$COMMIT_ISO" \
        -t "$img:$DESEADO" -t "$img:latest" . >/tmp/auto-build-$img.log 2>&1; then
    di "FALLO: no compiló $img"
    tail -15 /tmp/auto-build-$img.log | sed 's/^/      /'
    latir error "build de $img falló en $DESEADO"; exit 1
  fi
done

# ═══ [DEPLOY.2] LAS IMÁGENES BASE: TAG ESTABLE, Y SÓLO SE CONSTRUYEN SI FALTAN ═════════════
#
# ⛔ POR QUÉ. `pg-prod` y `caddy` pedían `:__COMMIT__`, así que el aplicador les cambiaba el
# tag en CADA despliegue → cambiaba la plantilla del Pod → y las dos son `replicas: 1` +
# `Recreate`. O sea que cada despliegue MATABA LA BASE DE DATOS y LA PUERTA DE ENTRADA, sin
# que ninguna de las dos lleve una línea de código de la app.
#
# Medido en prod el 2026-10-13: 11 ReplicaSets de cada una, uno por despliegue con las horas
# calzando con este mismo log; el respaldo del 12-oct muerto con `FATAL: terminating
# connection due to administrator command` 5 s después de uno; y `redis` —misma estrategia,
# sin `__COMMIT__`— con 1 solo ReplicaSet en 5 días.
#
# Ahora el manifiesto trae un tag `base-<hash de sus entradas>`, que cambia sólo cuando
# cambia el Dockerfile o sus archivos. Lo vigila `npm run check:base-tags`.
#
# ⚠️ ESTE BLOQUE NO ES OPCIONAL. Sin él estas imágenes dejarían de construirse —se detectaban
# por `:__COMMIT__`, que ya no tienen— el registry no tendría el tag, y los pods quedarían en
# ImagePullBackOff. Que es exactamente la caída de 32 minutos del 2026-10-01.
_bases_k3s=$(sed -n 's#^[[:space:]]*image:[[:space:]]*localhost:5000/\([A-Za-z0-9._-]*\):\(base-[0-9a-f]\{6,\}\).*#\1 \2#p' \
              "$K3S_DIR_AD"/*.yaml 2>/dev/null | sort -u || true)

# ⚠️ Sin tubería: un `while read` del otro lado de un `|` corre en subshell y un `exit 1` de
# adentro NO corta el guion — exactamente la trampa que ya mordió en `[VL.4]`.
_LISTA_BASES=$(mktemp); printf '%s\n' "$_bases_k3s" > "$_LISTA_BASES"
while IFS=' ' read -r img tag; do
  [ -n "$img" ] && [ -n "$tag" ] || continue
  # Si el registry YA la tiene, no se toca: ése es todo el punto — que no cambie nada.
  if en_registro "$img" "$tag"; then
    di "  $img:$tag ya está en el registry — no se reconstruye (y por eso el pod NO se recrea)"
    continue
  fi
  case "$img" in
    trade-prod-caddy)  _dfb=ops/prod/Dockerfile.caddy ;;
    trade-prod-pg)     _dfb=ops/prod/Dockerfile.pg ;;
    trade-prod-backup) _dfb=ops/prod/Dockerfile.backup ;;
    *) di "FALLO: el manifiesto pide la imagen base $img:$tag y este carril no sabe construirla."
       latir error "auto-deploy no sabe construir la base $img"; rm -f "$_LISTA_BASES"; exit 1 ;;
  esac
  [ -f "$_dfb" ] || { di "FALLO: falta $_dfb para $img"; latir error "falta $_dfb"; rm -f "$_LISTA_BASES"; exit 1; }
  # `[OPS.DOCK.2]` En modo ghcr la construye el job `bases` de «Imágenes (GHCR)» y acá sólo se copia, con la
  # misma espera que las apps: el CI publica minutos después de sellar.
  if [ "$IMAGENES" = ghcr ]; then
    [ -x "$CRANE" ] || { di "FALLO: falta crane en $CRANE"; latir error "auto-deploy sin crane"; rm -f "$_LISTA_BASES"; exit 1; }
    _ref="$GHCR/$img:$tag"; _fin=$(( $(date +%s) + GHCR_ESPERA_MIN * 60 ))
    di "trayendo IMAGEN BASE $img:$tag de GHCR (cambió alguna de sus entradas)"
    until "$CRANE" copy "$_ref" "localhost:5000/$img:$tag" >"/tmp/auto-copia-$img.log" 2>&1; do
      if [ "$(date +%s)" -ge "$_fin" ]; then
        di "FALLO: GHCR no tiene $_ref tras ${GHCR_ESPERA_MIN} min — $(tail -1 "/tmp/auto-copia-$img.log")"
        di "  ¿corrió el job «bases» de «Imágenes (GHCR)»? ¿el paquete es público?"
        latir error "GHCR sin la base $img:$tag"; rm -f "$_LISTA_BASES"; exit 1
      fi
      sleep 30
    done
    di "  publicada $img:$tag"
    continue
  fi
  di "construyendo IMAGEN BASE $img:$tag (cambió alguna de sus entradas)"
  # ⛔ Sin `--build-arg GIT_COMMIT_*`: meter el commit acá volvería la imagen distinta en cada
  # despliegue otra vez, que es el bug que este bloque existe para no repetir.
  if ! docker build -q -f "$_dfb" -t "$img:$tag" -t "localhost:5000/$img:$tag" . >/tmp/auto-build-$img.log 2>&1; then
    di "FALLO: no compiló la imagen base $img"
    tail -15 /tmp/auto-build-$img.log | sed 's/^/      /'
    latir error "build de la base $img falló"; rm -f "$_LISTA_BASES"; exit 1
  fi
  if ! docker push -q "localhost:5000/$img:$tag" >/dev/null 2>&1; then
    di "FALLO: no se pudo publicar $img:$tag en el registry"
    latir error "push de la base $img:$tag falló"; rm -f "$_LISTA_BASES"; exit 1
  fi
  di "  publicada $img:$tag"
done < "$_LISTA_BASES"
rm -f "$_LISTA_BASES"

# ═══ [K3S.24] AL REGISTRY, EN CADA DESPLIEGUE ══════════════════════════════════════════════
#
# Este es el camino que despliega ~7 veces al día; `ops/prod/deploy.sh` casi no se usa. Una
# política escrita sólo en el carril que nadie corre es una política que no existe — medido con
# la poda de imágenes, que vivía ahí y dejó 80 GB de caché sin tope ([VL.20.5]).
#
# Se publica TODO lo que los manifiestos de prod consumen, incluidos los marcados preparado
# que hoy ningún pod levanta. El camino tiene que existir antes del corte, no inventarse el
# día del corte.
#
# ⭐ El día llegó: api, worker, portal, vendor y caddy ya viven en K3s. La advertencia que
# estaba escrita acá —EL DÍA QUE UNA APP MIGRE ESTO TIENE QUE FRENAR— se cumplió sin que
# nadie la aplicara, y el freno terminó costando 32 minutos de sitio abajo. Hoy frena el
# PREVUELO de aplicar-k3s-prod.sh [K3S.41], que comprueba el registry ANTES de aplicar.
# Las apps que este despliegue tocó, MÁS todo lo que los manifiestos de prod consumen del
# registry. La lista derivada es la que evita repetir lo de caddy: si mañana migra otro
# servicio, se publica solo.
_publicar=''
for s in $SERVICIOS; do
  img=$(img_de "$s"); [ -n "$img" ] && _publicar="$_publicar $img"
done
_publicar="$_publicar $_imgs_k3s"

for img in $_publicar; do
  case " $_ya_publicadas " in *" $img "*) continue ;; esac
  _ya_publicadas="$_ya_publicadas $img"
  # `[OPS.DOCK.2]` En modo ghcr `crane copy` ya la dejó en el registro: no hay copia local que retaguear.
  if en_registro "$img" "$DESEADO"; then di "en el registro: localhost:5000/$img:$DESEADO"; continue; fi
  docker image inspect "$img:$DESEADO" >/dev/null 2>&1 || continue
  docker tag "$img:$DESEADO" "localhost:5000/$img:$DESEADO" 2>/dev/null
  if docker push "localhost:5000/$img:$DESEADO" >/dev/null 2>&1; then
    di "publicada localhost:5000/$img:$DESEADO"
  else
    # ⛔ Ya NO es sólo un aviso inocuo: hay pods que lo consumen. Quien frena de verdad es el
    # PREVUELO de aplicar-k3s-prod.sh, que no aplica nada si falta la imagen — pero el
    # diagnóstico tiene que decirse acá, que es donde se rompió.
    di "⛔ no se pudo publicar $img:$DESEADO — el prevuelo de K3s va a frenar el despliegue"
  fi
done

# ═══ [K3S.26] Y LO QUE VIVE EN K3s ═════════════════════════════════════════════════════════
#
# HOY ES UN NO-OP, a propósito: los manifiestos de prod están marcados `migracion: preparado`
# —las cuatro apps corren en Compose— así que el guion no aplica nada y sale 0.
#
# ⭐ Se cablea igual, y ANTES de que haga falta. El 2026-10-01 se intentó mover `portal` y
# `vendor` al clúster y hubo que revertir en el acto, porque este carril actualizaba Compose y
# no K3s: el primer despliegue compartido los habría dejado viejos EN SILENCIO. Construir el
# camino el día del corte es cómo el corte termina haciéndose a mano.
#
# ⛔ Va ANTES del `up -d` de Compose y ABORTA si falla. Los servicios de los dos mundos son
# disjuntos (lo candadea `npm run check:k3s`), así que no hay orden "correcto" entre ellos —
# pero un despliegue a medias que reporta éxito parcial es peor que uno que no ocurrió.
if [ -f "$HOME/ops/prod/aplicar-k3s-prod.sh" ]; then
  if _k3s_out=$(sh "$HOME/ops/prod/aplicar-k3s-prod.sh" "$DESEADO" 2>&1); then
    echo "$_k3s_out" | sed 's/^/      /'
  else
    di "FALLO: no se pudo aplicar a K3s"
    echo "$_k3s_out" | sed 's/^/      /'
    latir error "apply a K3s falló en $DESEADO"
    exit 1
  fi
fi

cd "$HOME/ops/prod" || exit 1
set -a; . "$HOME/secrets/prod-compose.env"; set +a
# ⛔ [K3S.29] SÓLO SI HAY ALGO QUE LEVANTAR. `docker compose up -d` SIN argumentos no es un
# no-op: levanta TODO el perfil por defecto. Desde que `api` se fue a K3s esta lista puede
# quedar vacía en un despliegue normal, y entonces este comando tocaría `pg-prod`, `pg-rag`,
# `backup` y el `registry` — servicios que este carril no tiene por qué recrear.
if [ -n "$SERVICIOS_COMPOSE" ]; then
  docker compose -p prod up -d $SERVICIOS_COMPOSE >/dev/null 2>&1
else
  di "   nada que levantar en Compose (todo lo tocado vive en K3s)"
fi

# ── Verificar ENTREGA, no el rótulo ─────────────────────────────────────────
# ⚠️ La ventana era de 60 s y el arranque medido es de ~15 s — parecía de sobra. Pero cuando el
# despliegue va detrás de su propia construcción la máquina viene con carga 14 sobre 8 hilos, y
# 60 s dejan de ser holgura. Van 120 s.
#
# ⭐ Y no se espera en seco: si un contenedor entra en **bucle de reinicio** se corta de una, sin
# agotar la ventana. Esa distinción importa para el diagnóstico — "el proceso muere al arrancar"
# y "tardó más de lo que esperábamos" piden arreglos opuestos, y un timeout solo no los separa.
vivo_ahora=''
for i in $(seq 1 24); do
  # `[VL.20.4]` Se vigilan los contenedores que ESTE despliegue tocó, no dos fijos: con portal y
  # vendedor en la lista, dejarlos fuera sería desplegarlos sin mirar si arrancan.
  # ⚠️ [K3S.27] Sólo los de COMPOSE: un servicio que vive en K3s no tiene contenedor, y
  # `docker inspect` de uno apagado devolvería "exited" — que no es un bucle de reinicio, así
  # que este bucle lo daría por bueno sin haber mirado nada. A los pods los verifica
  # `aplicar-k3s-prod.sh`, que espera el rollout y corta ante ImagePullBackOff.
  for s in $SERVICIOS_COMPOSE; do
    c=$(cont_de "$s"); [ -n "$c" ] || continue
    _st=$(docker inspect -f '{{.State.Status}} {{.State.Restarting}} {{.RestartCount}}' "$c" 2>/dev/null)
    case "$_st" in
      *"true "*|restarting*)
        di "FALLO RÁPIDO: $c en bucle de reinicio ($_st) — el proceso muere al arrancar."
        docker logs --tail 40 "$c" 2>&1 | grep -iE "error|exception|cannot resolve|UnknownDependencies" | head -6 | sed 's/^/      /'
        revertir; latir error "$c no arranca con $DESEADO (bucle de reinicio) — revertido"; exit 1 ;;
    esac
  done
  r=$(curl -s --max-time 5 http://127.0.0.1:30080/api/health 2>/dev/null)
  vivo_ahora=$(printf '%s' "$r" | sed -n 's/.*"commit":"\([^"]*\)".*/\1/p')
  # ⛔ [K3S.30] SE ESPERA EL COMMIT ESPERADO, NO "cualquier respuesta". Esta línea decía
  # `[ -n "$vivo_ahora" ] && break` y en el mundo de Compose era correcta: `docker compose up`
  # RECREA el contenedor, así que mientras tanto el puerto está cerrado y la primera respuesta
  # ya era, por construcción, la del binario nuevo.
  #
  # En K8s eso deja de ser cierto y no un poco: el Service CONTESTA SIEMPRE. Durante el rollout
  # hay pods viejos todavía en los endpoints, así que la primera respuesta puede ser —y fue— la
  # versión ANTERIOR. Medido el 2026-10-01 19:16: el apply decía «todos los deployments al día
  # en :843521b», el pod nuevo estaba Ready, y este chequeo leyó `6bb8e4f` y REVIRTIÓ un
  # despliegue que estaba bien. Un falso rojo que deshace trabajo correcto es peor que no tener
  # chequeo: enseña a desactivarlo.
  #
  # ⚠️ Y hay un agravante propio de este Service: `sessionAffinity: ClientIP`. El curl sale
  # siempre del mismo origen (127.0.0.1), así que kube-proxy lo pega a UN pod — justamente el
  # que puede ser el viejo. Reintentar sin exigir el commit esperado no corrige eso.
  if [ "$DESEADO" = desconocido ]; then
    [ -n "$vivo_ahora" ] && break
  elif [ "$vivo_ahora" = "$DESEADO" ]; then
    break
  fi
  sleep 5
done

revertir() {
  di "REVIRTIENDO"
  # El commit queda marcado acá, en el único lugar por donde pasan TODOS los caminos de reversión.
  # Ponerlo en cada sitio de llamada es cómo se olvida en el tercero.
  echo "$DESEADO" > "$CUARENTENA" 2>/dev/null || di "aviso: no se pudo escribir la cuarentena"
  _falta=''
  for s in $SERVICIOS; do
    img=$(img_de "$s"); [ -n "$img" ] || continue
    eval "_id=\${PREV_$s:-}"
    if [ -n "$_id" ] && docker image inspect "$_id" >/dev/null 2>&1; then
      docker tag "$_id" "$img:latest"
      di "  $img → $(echo "$_id" | cut -c8-19)"
    else
      # ⚠️ Se DECLARA. Un servicio que no se pudo revertir y no lo dice es peor que uno caído:
      # el log diría `revertido.` mientras sigue sirviendo el binario malo (ADR-056).
      di "  ⛔ $img: NO se pudo revertir — no hay imagen anterior registrada"
      _falta="$_falta $img"
    fi
  done
  # ⛔ [K3S.29] Mismo blindaje que arriba: sin argumentos, `--force-recreate` recrearía TODO
  # el perfil por defecto. En un camino de REVERSIÓN eso es peor todavía.
  [ -n "$SERVICIOS_COMPOSE" ] && cd "$HOME/ops/prod" && docker compose -p prod up -d --force-recreate $SERVICIOS_COMPOSE >/dev/null 2>&1
  # ⛔ [K3S.27] Y LOS DE K3s TAMBIÉN SE REVIERTEN. Retaguear `:latest` en Docker no mueve un
  # pod: el Deployment pide una imagen por COMMIT. `rollout undo` lo devuelve al ReplicaSet
  # anterior, cuya imagen sigue en containerd. Sin esto, "revertido." sería mentira para la
  # mitad del despliegue — y mentir en el camino de reversión es peor que no tenerlo.
  # ⛔ [K3S.43] QUÉ SE REVIERTE SE **DERIVA**, NO SE ENUMERA.
  # `$_s_k3s_tocados` sale de `$SERVICIOS`, que es lo que se CONSTRUYÓ. Pero
  # `aplicar-k3s-prod.sh` le pone `:$COMMIT` a los NUEVE manifiestos de prod. Medido el
  # 2026-10-02 tras el despliegue fallido de `5e392b9`: `api worker portal vendor` volvieron a
  # `11562e4` y **`caddy` y `pg-prod` se quedaron en `5e392b9`** — con el log diciendo
  # `revertido.`. Una lista a mano se vuelve a desactualizar con el próximo servicio.
  #
  # La foto que deja `aplicar-k3s-prod.sh` dice en qué revisión estaba cada deployment ANTES.
  # Se deshacen los que SUBIERON de revisión: eso es exactamente "los que este despliegue
  # cambió". Un `apply` que no cambió nada no crea revisión, y revertirlo lo mandaría a un
  # estado anterior al que tenía — por eso no alcanza con "los que aplicamos".
  _FOTO="$HOME/ops/prod/.k3s-revisiones-previas"
  _k3s_revertir=''
  if [ -s "$_FOTO" ]; then
    while IFS='=' read -r _d _rev_antes; do
      [ -n "$_d" ] || continue
      _rev_ahora=$(KUBECONFIG=/etc/rancher/k3s/k3s.yaml k3s kubectl get deploy "$_d" -n prod \
        -o jsonpath='{.metadata.annotations.deployment\.kubernetes\.io/revision}' 2>/dev/null)
      [ -n "$_rev_ahora" ] || continue
      [ "$_rev_ahora" -gt "$_rev_antes" ] 2>/dev/null && _k3s_revertir="$_k3s_revertir $_d"
    done < "$_FOTO"
    di "  a revertir en K3s (por revisión):${_k3s_revertir:- ninguno}"
  else
    # ⚠️ Se DECLARA la degradación. Sin foto no se puede saber qué cambió, así que se cae a la
    #    lista vieja —que es incompleta— en vez de no revertir nada.
    _k3s_revertir="$_s_k3s_tocados"
    di "  ⚠️ sin foto de revisiones: revierto sólo los construidos (puede quedar algo sin revertir)"
  fi
  for s in $_k3s_revertir; do
    if KUBECONFIG=/etc/rancher/k3s/k3s.yaml k3s kubectl rollout undo "deploy/$s" -n prod >/dev/null 2>&1; then
      di "  $s (K3s) → rollout undo"
    else
      di "  ⛔ $s (K3s): NO se pudo revertir"
      _falta="$_falta $s(k3s)"
    fi
  done
  if [ -n "$_falta" ]; then
    di "revertido PARCIALMENTE — quedó sin revertir:$_falta"
  else
    di "revertido."
  fi
}

if [ -z "$vivo_ahora" ] || { [ "$vivo_ahora" != "$DESEADO" ] && [ "$DESEADO" != desconocido ]; }; then
  di "FALLO: el API sirve '${vivo_ahora:-nada}' y se levantó '$DESEADO'."
  revertir; latir error "commit no coincide tras desplegar $DESEADO — revertido a $ANTERIOR"; exit 1
fi

# ── `[VL.15.D2]` Y AHORA CADA RÉPLICA, no "una cualquiera por el balanceador" ───────────────
# El chequeo de arriba hace UN `curl` al 8080, que es Caddy, que balancea entre `api` y `api2`
# con `lb_policy cookie`: la respuesta viene de UNA de las dos, y cuál es azar.
#
# ⛔ MEDIDO EL 2026-10-01, y por eso existe esto: `prod-api` servía `13a2379` y `prod-api-2`
# servía `477319f`. **Ocho horas sirviendo DOS versiones a la vez**, repartidas por cookie — y
# este chequeo daba verde todas las veces, porque le tocaba la buena. La causa era que
# `SERVICIOS` decía `"api worker"` y nunca recreaba la segunda réplica: la que `[INFRA.2]` puso
# para que el despliegue no cortara servicio era, justamente, la que se quedaba vieja.
#
# ⚠️ `api2` NO se reconstruye —comparte `trade-prod-api:latest` con `api`, y el bucle de build
# recorre una lista fija que no la incluye— pero sí tiene que RECREARSE. Por eso entró a
# `SERVICIOS`; esto es el candado que comprueba que de verdad entró.
# ⚠️ Se le pregunta a cada contenedor DIRECTO (`docker exec`), no por el 8080: preguntarle al
# balanceador es exactamente lo que no distingue una réplica de la otra.
# ⚠️ `node`, no `curl`/`wget`: la imagen del API no los trae (verificado).
# ⛔ [K3S.30] AHORA SE LE PREGUNTA A CADA **POD**, no a contenedores que ya no existen.
#
# Este bucle iteraba `docker ps | grep '^prod-api'`. Desde que el API vive en K3s esa lista
# está VACÍA, así que el bucle no fallaba: no hacía NADA. Y lo que dejaba de hacer es
# justamente la razón por la que existe — `[VL.15.D2]` lo escribió después de medir **ocho
# horas sirviendo DOS versiones a la vez**, repartidas por cookie, con el chequeo general en
# verde porque siempre le tocaba la buena.
#
# ⭐ Una compuerta que se queda sin sujeto no avisa: simplemente deja de proteger. Y con
# `sessionAffinity: ClientIP` el chequeo general es todavía MENOS capaz de distinguir una
# réplica de otra, porque sale siempre del mismo origen y se pega a un solo pod.
#
# ⚠️ `node`, no `curl`/`wget`: la imagen del API no los trae (verificado).
_KC=/etc/rancher/k3s/k3s.yaml
# ⛔ [K3S.47] SE LE PREGUNTA SÓLO A LOS PODS DEL ReplicaSet ACTUAL, no a todo `app=api`.
#
# `[K3S.31]` saltea los que están en Terminating. Pero entre "sirviendo" y "Terminating" hay un
# estado intermedio que no tiene `deletionTimestamp` todavía: el pod viejo que K3s aún no empezó
# a matar porque el nuevo recién pasó a Ready. Ese pod está VIVO, acepta `exec` y responde — con
# el commit ANTERIOR.
#
# ⭐ MEDIDO el 2026-10-03 desplegando `fdde53f`: `aplicar-k3s-prod.sh` imprimió «✓ todos los
# deployments al día» a las 10:02:49 y UN SEGUNDO después este bucle dijo «el pod
# api-6847fccdd5-z9q5d sirve 'cd8ff3d'» y revirtió un despliegue que estaba bien. Confirmado a
# mano: un `rollout status` sobre el mismo deployment todavía imprimía dos veces «1 old replicas
# are pending termination» ANTES de dar por terminado el rollout.
#
# ⚠️ El arreglo NO es esperar más acá ni cambiar la espera del otro guion por `rollout status`:
# eso ya se evaluó y se rechazó con medición (ver `aplicar-k3s-prod.sh` §"La espera") porque son
# hasta 15 min colgado bajo `flock -n` si la imagen no está, y un despliegue trabado deja a
# producción sin carril. La pregunta estaba mal formulada: no es "¿quién está vivo?" sino
# "¿quién pertenece a la versión que acabo de desplegar?".
#
# `pod-template-hash` lo contesta exacto. Y NO debilita el candado: `[VL.15.D2]` existe porque
# hubo **ocho horas sirviendo dos versiones a la vez**, y eso era entre réplicas del MISMO
# ReplicaSet — que es justo lo que este bucle sigue recorriendo una por una.
#
# ⚠️ Si no se puede resolver el hash, se cae a la lista completa: perder cobertura en silencio
# sería peor que un falso positivo (ADR-056). El estado intermedio dura segundos; la ceguera, no.
_rs_api=$(KUBECONFIG=$_KC k3s kubectl get rs -n prod -l app=api \
            --sort-by=.metadata.creationTimestamp \
            -o jsonpath='{.items[-1:].metadata.labels.pod-template-hash}' 2>/dev/null)
if [ -n "$_rs_api" ]; then
  _sel="app=api,pod-template-hash=$_rs_api"
else
  di "aviso: no se pudo resolver el ReplicaSet actual de api — se pregunta a TODOS los pods"
  _sel="app=api"
fi
for _p in $(KUBECONFIG=$_KC k3s kubectl get pods -n prod -l "$_sel" \
              -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}' 2>/dev/null); do
  # ⛔ [K3S.31] SE SALTEAN LOS QUE SE ESTÁN MURIENDO. La primera versión de este bucle
  # preguntaba a TODOS los pods con la etiqueta `app=api`, y durante un rollout esa lista
  # incluye a los VIEJOS en estado Terminating. `kubectl exec` contra uno que se apaga no
  # devuelve nada, y "nada" se leía como desfasaje → revirtió un despliegue correcto.
  # Medido el 2026-10-01 19:21: «el pod api-68bdb57986-2n2r5 sirve 'nada'» — y ese hash era
  # el del ReplicaSet anterior.
  # ⭐ `deletionTimestamp` es la pregunta exacta: no "¿está listo?" sino "¿lo están matando?".
  if [ -n "$(KUBECONFIG=$_KC k3s kubectl get pod -n prod "$_p" -o jsonpath='{.metadata.deletionTimestamp}' 2>/dev/null)" ]; then
    di "pod $_p: Terminating, no se le pregunta"
    continue
  fi
  # Un pod vivo puede tardar un instante en aceptar `exec`. Vacío se REINTENTA; lo que no se
  # reintenta es un commit DISTINTO, que es el defecto que este candado existe para atrapar
  # (`[VL.15.D2]`: ocho horas sirviendo dos versiones a la vez).
  _k=''
  for _i in 1 2 3 4 5 6; do
    _k=$(KUBECONFIG=$_KC k3s kubectl exec -n prod "$_p" -c api -- \
          node -e 'fetch("http://127.0.0.1:10000/api/health").then(r=>r.json()).then(j=>console.log(j.commit)).catch(()=>console.log(""))' 2>/dev/null)
    [ -n "$_k" ] && break
    sleep 5
  done
  if [ "$DESEADO" != desconocido ] && [ "$_k" != "$DESEADO" ]; then
    di "FALLO: el pod $_p sirve '${_k:-nada}' y se levantó '$DESEADO'."
    revertir; latir error "pod $_p desfasado tras desplegar $DESEADO — revertido a $ANTERIOR"; exit 1
  fi
  di "pod $_p sirve $_k"
done

codigo=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 \
  -X POST http://127.0.0.1:30080/api/auth-mt/login \
  -H 'Content-Type: application/json' -d '{"username":"zz_humo_auto","password":"zz"}' 2>/dev/null || echo 000)
case "$codigo" in
  401|403) di "humo del login: $codigo — la puerta contesta." ;;
  429)     di "humo del login: 429 (throttler) — NO se pudo medir. No se revierte por no haber medido." ;;
  *)
    di "FALLO: el login respondió $codigo. El binario es el correcto pero la aplicación NO sirve."
    revertir; latir error "humo del login $codigo en $DESEADO — revertido a $ANTERIOR"; exit 1 ;;
esac

di "DESPLEGADO $DESEADO (venía de $ANTERIOR)"
latir ok "desplegado $DESEADO desde $ANTERIOR · servicios: $SERVICIOS$AVISO_CI$AVISO_CONTEO"

# `[OPS.ING.1]` Recién con la API verificada (pods, /api/health y humo del login): la ingesta del mismo commit.
desplegar_ingesta
# `[OPS.ING.2]` Y los guiones de este host, del mismo commit (no-op si ninguno cambió).
instalar_guiones

# `[OPS.OFF.7]` Los secretos de k3s, a `~/secrets/k8s/secretos.yaml` (700/600), para que el respaldo de
# la 01:30 los suba cifrados junto con `~/secrets`: sin ellos md no se reconstruye. Por EVENTO (cada
# despliegue), no por reloj. Nunca hace fallar el despliegue.
_dsec="$HOME/secrets/k8s"
if mkdir -p "$_dsec" && chmod 700 "$_dsec" \
   && ( umask 077; k3s kubectl get secrets -A --field-selector type!=kubernetes.io/service-account-token -o yaml > "$_dsec/secretos.yaml.tmp" ) \
   && [ -s "$_dsec/secretos.yaml.tmp" ] && mv "$_dsec/secretos.yaml.tmp" "$_dsec/secretos.yaml"; then
  di "secretos de k3s exportados: $(grep -c '^  kind: Secret' "$_dsec/secretos.yaml") en ~/secrets/k8s"
else
  rm -f "$_dsec/secretos.yaml.tmp"
  di "aviso: no se pudieron exportar los secretos de k3s (el despliegue NO se toca; el respaldo lo dirá)"
fi

# ── [VL.20.5] LA PODA, DESPUÉS DE DESPLEGAR ─────────────────────────────────────────────────
# ⛔ Acá estaba el agujero: `podar_imagenes()` existía en `deploy.sh` y funcionaba, pero el
# camino que despliega **7 veces al día** es ÉSTE, y nunca la llamaba. Medido el 2026-09-24:
# **12 etiquetas** de `api` y 12 de `worker` con `RETENER_IMG=5`, y **80.23 GB** de caché de
# construcción sin ningún tope. La política existía; el carril que la necesita no la conocía.
#
# Va DESPUÉS del latido de éxito y nunca hace fallar el despliegue: una tarea de limpieza que
# tumba lo que acaba de salir bien es peor que no tenerla (mismo criterio que la bitácora).
# Si el script todavía no está en `md` (lo sube `deploy.sh subir_compose`), se dice y se sigue.
if [ -x "$HOME/ops/prod/podar-disco.sh" ] || [ -f "$HOME/ops/prod/podar-disco.sh" ]; then
  sh "$HOME/ops/prod/podar-disco.sh" 2>&1 | sed 's/^/      /' || di "aviso: la poda falló (el despliegue NO se toca)"
else
  di "aviso: falta ~/ops/prod/podar-disco.sh — no se podó (corré ops/prod/deploy.sh --verificar para subirlo)"
fi
