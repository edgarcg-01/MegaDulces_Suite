#!/bin/sh
# ═══════════════════════════════════════════════════════════════════════════════════════════
# `[CD.10]` NODE EN `md` SIN INSTALAR NODE EN `md`
#
#   sh ~/ops/prod/node.sh <script.js> [args...]     # corre un script del repo clonado
#   sh ~/ops/prod/node.sh --version
#   sh ~/ops/prod/node.sh -e 'console.log(1)'
#
# ── El problema ────────────────────────────────────────────────────────────────────────────
# En el host de `md` NO hay node (medido el 2026-10-02: ni PATH, ni /usr/local/bin, ni nvm, ni
# snap). Eso dejaba una friccion real: `~/auto-deploy/repo` tiene el clon fresco de
# `origin/main`, pero para correr cualquier herramienta de `database/scripts/*.js` contra ese
# clon habia que entrar a un pod — que tiene una version YA CONSTRUIDA y distinta del codigo.
#
# ── Por que esto y no `apt install nodejs` ─────────────────────────────────────────────────
# Medido el 2026-10-02:
#   · apt de Ubuntu 26.04 ofrece node **22.22.1**; el pod de prod corre **v20.20.2**. Instalar
#     por apt abre deriva de versiones justo en las herramientas que tocan la base de prod.
#   · `sudo` pide contrasena en `md`, asi que no es automatizable.
#   · ADR-060 dice que el sustrato es Docker declarado en el repo, y el Dockerfile ya razona que
#     el runtime viaja CON la imagen (ahi es por la glibc). Un paquete en el host es lo
#     contrario de eso.
#
# Esta via usa la imagen de la PROPIA app, que se reconstruye en cada despliegue:
#   · **paridad exacta** con lo que corre en produccion (v20.20.2, verificado)
#   · sin sudo, sin paquete nuevo en el host, sin nada que mantener al dia a mano
#   · si el dia de manana la app sube a node 22, esto sube con ella sola
#
# ⚠️ El contenedor ve SOLO el directorio montado. Un script que lea rutas absolutas del host o
#    que necesite otra carpeta no va a encontrarlas: se monta el repo, no la maquina.
# ⚠️ Corre como root dentro del contenedor y escribe con ese owner en el volumen montado. Para
#    lectura y para los scripts de `database/scripts/` alcanza; si algo tiene que escribir en el
#    repo, revisar el owner despues.
#
# ── `[OPS.DOCK.4]` Ya no usa Docker (2026-12-12) ───────────────────────────────────────────
# Corria `docker run` sobre `trade-prod-worker:latest`, la imagen que Docker guardaba de cada
# despliegue. Desde `[OPS.DOCK.2]` el despliegue copia las imagenes con `crane` y esa etiqueta se
# quedo en la del 11-dic: node.sh corria el codigo de hoy con las dependencias de ese dia. Ahora
# corre en un pod de un solo uso con la imagen que el deployment `worker` sirve EN ESTE MOMENTO,
# que es la paridad que este guion prometia. (Medido ese dia: la app ya corre node v22.24.0, no
# la v20 que dice arriba.) `NODE_IMAGEN` sigue sirviendo para pedir otra imagen.
# ═══════════════════════════════════════════════════════════════════════════════════════════
set -eu

REPO="${AUTO_DEPLOY_REPO:-$HOME/auto-deploy/repo}"
IMAGEN="${NODE_IMAGEN:-@worker}"

if [ ! -d "$REPO" ]; then
  echo "⛔ no existe $REPO — ¿corrio alguna vez auto-deploy.sh?" >&2
  exit 1
fi

# `--red-host` para que los scripts que hablan con la base la alcancen igual que el host.
# `--entrypoint node` saltea el CMD de la imagen (que arrancaria el worker).
# Sin `-i`: con la entrada pegada, lo que un script imprime antes de que kubectl se pegue se
# pierde (medido). Un script que necesite su entrada se corre con `correr-pod.sh -i` directo.
exec sh "$HOME/ops/prod/correr-pod.sh" --red-host \
  -v "$REPO":/repo \
  -w /repo \
  --entrypoint node \
  "$IMAGEN" "$@"
