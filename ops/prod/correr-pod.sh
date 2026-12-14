#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────────────────────
# `[OPS.DOCK.4]` UN POD DE UN SOLO USO EN K3S — lo que hacía `docker run`, sin Docker.
#
#   sh ~/ops/prod/correr-pod.sh [opciones] <imagen> [comando args...]
#
#     -v <host>:<pod>    monta una carpeta del host (hostPath); se repite
#     -e <N>=<valor>     una variable de entorno; se repite
#     -w <dir>           directorio de trabajo
#     -u <uid>           usuario NUMÉRICO (k3s no traduce nombres: postgres = 999)
#     -i                 pasa la entrada estándar al pod. ⚠️ SÓLO para un proceso que LEE su
#                        entrada antes de imprimir: con -i kubectl se pega al pod, y lo que el
#                        pod imprima antes de que se pegue se pierde (ver abajo)
#     --red-host         la red del host (hostNetwork), como `docker run --network host`
#     --sin-apparmor     el pod corre sin perfil de AppArmor, como `pg-prod`. ⛔ Hace falta para
#                        Postgres y pgBackRest: con el kernel -44 de `md` AppArmor niega las
#                        señales entre procesos y cuelga a `gosu` (GOTCHAS §99). Medido el
#                        2026-12-12: un Postgres temporal se quedó colgado en `gosu` sin un solo
#                        renglón de registro. Con Postgres, además, `-u 999` para no pasar por `gosu`.
#     --entrypoint <c>   reemplaza el ENTRYPOINT de la imagen; lo demás van de argumentos
#     --nombre <n>       nombre del pod (por omisión, uno-<segundos>-<pid>)
#     --fondo            lo deja corriendo, como `docker run -d`; se borra con
#                        `k3s kubectl -n prod delete pod <n>`
#
#   <imagen>  tal cual (`localhost:5000/...`, `alpine:3`), o `@<deployment>`: la imagen que ese
#             deployment de `prod` corre AHORA. Es lo que se quiere casi siempre: la misma versión
#             que sirve, no la que quedó en Docker el día que se construyó por última vez.
#
# ── Por qué existe ─────────────────────────────────────────────────────────────────────────
# Desde `[OPS.DOCK.2]` (2026-12-11) el despliegue copia las imágenes con `crane` y Docker dejó de
# recibir versiones nuevas: `trade-prod-worker:latest` se quedó en la del 11-dic. Cuatro guiones
# del host seguían corriendo contenedores con `docker run` sobre esas imágenes viejas, y eran lo
# último que impedía desinstalar Docker. Esto es la pieza común para los cuatro, en vez de que
# cada uno arme su propio `kubectl run`.
#
# Medido en `md` el 2026-12-12 antes de escribirlo: `kubectl run --rm -i` pasa la entrada, devuelve
# la salida y el CÓDIGO DE SALIDA del contenedor (un `exit 3` dio `rc=3`) y borra el pod al terminar.
#
# ⚠️ Los pods nacen en el namespace `prod`. La regla de red `pg-prod-quien-entra` ([OPS.NET.1]) NO
#    deja que un pod suelto de `prod` hable con `pg-prod`; con `--red-host` sale con la IP del nodo,
#    que sí está permitida. Un guion que necesite la base usa `--red-host`, o `pgprod.sh` desde el host.
# ─────────────────────────────────────────────────────────────────────────────────────────────
set -eu

export KUBECONFIG="${KUBECONFIG:-/etc/rancher/k3s/k3s.yaml}"
k() { k3s kubectl -n prod "$@"; }

NOMBRE="uno-$(date +%s)-$$"
RED_HOST=false; STDIN=false; FONDO=false; SIN_AA=false
TRABAJO=''; USUARIO=''; ENTRY=''
MONTAJES='[]'; VOLUMENES='[]'; ENTORNO='[]'; nv=0

while [ $# -gt 0 ]; do
  case "$1" in
    -v)
      _h="${2%%:*}"; _p="${2#*:}"
      [ -n "$_h" ] && [ -n "$_p" ] && [ "$_h" != "$2" ] || { echo "correr-pod: -v pide <host>:<pod>, llegó «$2»" >&2; exit 2; }
      nv=$((nv+1))
      VOLUMENES=$(printf '%s' "$VOLUMENES" | jq -c --arg n "v$nv" --arg h "$_h" '. + [{name:$n, hostPath:{path:$h}}]')
      MONTAJES=$(printf '%s' "$MONTAJES" | jq -c --arg n "v$nv" --arg p "$_p" '. + [{name:$n, mountPath:$p}]')
      shift 2 ;;
    -e)
      case "$2" in *=*) ;; *) echo "correr-pod: -e pide <NOMBRE>=<valor>, llegó «$2»" >&2; exit 2 ;; esac
      ENTORNO=$(printf '%s' "$ENTORNO" | jq -c --arg k "${2%%=*}" --arg v "${2#*=}" '. + [{name:$k, value:$v}]')
      shift 2 ;;
    -w) TRABAJO="$2"; shift 2 ;;
    -u) USUARIO="$2"; shift 2
        case "$USUARIO" in *[!0-9]*|'') echo "correr-pod: -u pide un número (postgres = 999), llegó «$USUARIO»" >&2; exit 2 ;; esac ;;
    -i) STDIN=true; shift ;;
    --red-host) RED_HOST=true; shift ;;
    --sin-apparmor) SIN_AA=true; shift ;;
    --entrypoint) ENTRY="$2"; shift 2 ;;
    --nombre) NOMBRE="$2"; shift 2 ;;
    --fondo) FONDO=true; shift ;;
    --) shift; break ;;
    -*) echo "correr-pod: opción que no conozco: $1" >&2; exit 2 ;;
    *) break ;;
  esac
done

[ $# -gt 0 ] || { echo "correr-pod: falta la imagen" >&2; exit 2; }
IMG="$1"; shift
case "$IMG" in
  @*)
    _d="${IMG#@}"
    IMG=$(k get deploy "$_d" -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || true)
    [ -n "$IMG" ] || { echo "correr-pod: no hallé el deployment «$_d» en prod" >&2; exit 1; } ;;
esac

ARGS='[]'
for a in "$@"; do ARGS=$(printf '%s' "$ARGS" | jq -c --arg a "$a" '. + [$a]'); done

# El contenedor se arma entero aquí: `--overrides` REEMPLAZA la lista de contenedores que genera
# `kubectl run`, así que nombre e imagen tienen que venir también en el JSON.
OV=$(jq -nc \
  --arg n "$NOMBRE" --arg i "$IMG" --arg w "$TRABAJO" --arg u "$USUARIO" --arg e "$ENTRY" \
  --argjson a "$ARGS" --argjson m "$MONTAJES" --argjson v "$VOLUMENES" --argjson env "$ENTORNO" \
  --argjson red "$RED_HOST" --argjson stdin "$STDIN" --argjson sinaa "$SIN_AA" '
  {spec: ({
     restartPolicy: "Never",
     hostNetwork: $red,
     volumes: $v,
     containers: [({
       name: $n, image: $i, imagePullPolicy: "IfNotPresent",
       stdin: $stdin, stdinOnce: $stdin,
       volumeMounts: $m
     }
     + (if $e != "" then {command: [$e]} else {} end)
     + (if ($a | length) > 0 then {args: $a} else {} end)
     + (if ($env | length) > 0 then {env: $env} else {} end)
     + (if $w != "" then {workingDir: $w} else {} end)
     + (if $u != "" then {securityContext: {runAsUser: ($u | tonumber)}} else {} end))]
   } + (if $red then {dnsPolicy: "ClusterFirstWithHostNet"} else {} end)
     + (if $sinaa then {securityContext: {appArmorProfile: {type: "Unconfined"}}} else {} end))}')

if [ "$FONDO" = true ]; then
  k run "$NOMBRE" --image="$IMG" --restart=Never --overrides="$OV" >/dev/null
  echo "$NOMBRE"
  exit 0
fi

# Con -i, `kubectl run --rm -i` se pega al pod. Sólo es seguro si el proceso lee su entrada
# antes de imprimir (ver -i arriba).
if [ "$STDIN" = true ]; then
  exec k3s kubectl -n prod run "$NOMBRE" --image="$IMG" --restart=Never --rm -i --quiet \
    --pod-running-timeout=5m --overrides="$OV"
fi

# ⛔ Sin -i NO se usa `kubectl run --rm -i`: medido el 2026-12-12, un `node -e "console.log(11)"`
#    terminó antes de que kubectl se pegara y su salida se PERDIÓ, con código 0 — un comando que
#    calla lo que imprimió y dice que salió bien. Aquí el pod se crea, se leen sus registros
#    COMPLETOS con `logs -f` (que también sirve con un pod ya terminado), se toma el código de
#    salida del estado del contenedor y se borra.
k run "$NOMBRE" --image="$IMG" --restart=Never --overrides="$OV" >/dev/null
trap 'k delete pod "$NOMBRE" --wait=false >/dev/null 2>&1 || true' EXIT
trap 'exit 130' INT TERM

i=0
while :; do
  fase=$(k get pod "$NOMBRE" -o jsonpath='{.status.phase}' 2>/dev/null || true)
  case "$fase" in Running|Succeeded|Failed) break ;; esac
  motivo=$(k get pod "$NOMBRE" -o jsonpath='{.status.containerStatuses[0].state.waiting.reason}' 2>/dev/null || true)
  case "$motivo" in
    ErrImagePull|ImagePullBackOff|InvalidImageName|CreateContainerConfigError|CreateContainerError)
      echo "correr-pod: el pod no pudo arrancar: $motivo ($IMG)" >&2; exit 1 ;;
  esac
  i=$((i+1))
  [ "$i" -lt 150 ] || { echo "correr-pod: el pod no arrancó en 5 min (fase «$fase»)" >&2; exit 1; }
  sleep 2
done

k logs -f "$NOMBRE" 2>&1 || true

i=0
while :; do
  rc=$(k get pod "$NOMBRE" -o jsonpath='{.status.containerStatuses[0].state.terminated.exitCode}' 2>/dev/null || true)
  [ -n "$rc" ] && break
  i=$((i+1))
  [ "$i" -lt 60 ] || { echo "correr-pod: no pude leer el código de salida del pod" >&2; exit 1; }
  sleep 1
done
exit "$rc"
