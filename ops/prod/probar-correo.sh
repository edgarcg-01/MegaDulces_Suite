#!/bin/sh
# probar-correo.sh — ¿el correo de la Suite SALE? Se corre EN `md`.
#
# ⛔ Por qué existe: el correo estuvo 2 meses rechazado por Gmail y nadie lo supo, porque el
#    único testigo era una columna `error` dentro de una tabla que nadie abre. Medido el
#    2026-12-03: 155 intentos, 155 fallas, CERO envíos desde que existe el canal; el error era
#    siempre el mismo (`534-5.7.9 Application-specific password required`) y la contraseña
#    guardada tenía 11 caracteres — una contraseña de aplicación de Google son 16.
#
# ⛔⛔ EL CORREO VIVE EN DOS LUGARES, y poner la contraseña en uno solo deja al otro mudo:
#
#      1. el secreto `prod-env` de k3s  -> lo leen `api` y `worker` (invitaciones de Citas,
#         Mesa de Servicio, las alarmas de Salud BD);
#      2. este archivo del host         -> lo lee el servicio systemd `verificar-arranque`
#         (el correo de «la máquina se reinició»).
#
#    `ops/prod/README.md` decía «ponerla en los dos servicios»: eso era de la época de Docker
#    Compose y ya no describe lo que corre. Este script compara los DOS lugares.
#
# ⛔ NUNCA imprime una credencial. Del lado del secreto compara una huella (sha256), no el valor,
#    y el valor viaja al contenedor por STDIN, nunca en la línea de comandos (`ps` la vería).
#
# Uso:
#   sh ~/ops/prod/probar-correo.sh --seco              # mide y compara, NO manda nada
#   sh ~/ops/prod/probar-correo.sh --para alguien@...  # manda un correo de prueba de verdad
#
set -eu

ENV_FILE="${ENV_FILE:-/home/superoot/secrets/prod.env}"
PARA="${RES_ALERTA_PARA:-sistemas@megadulces.com.mx}"
SECO='no'

while [ $# -gt 0 ]; do
  case "$1" in
    --seco) SECO='si' ;;
    --para) PARA="${2:?--para necesita una dirección}"; shift ;;
    --env-file) ENV_FILE="${2:?--env-file necesita una ruta}"; shift ;;
    *) echo "argumento que no conozco: $1" >&2; exit 2 ;;
  esac
  shift
done

leer() { grep -E "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2- || true; }

[ -r "$ENV_FILE" ] || { echo "NO MEDIDO: no puedo leer $ENV_FILE"; exit 1; }

HOST=$(leer SMTP_HOST); PORT=$(leer SMTP_PORT); USER=$(leer SMTP_USER); PASS=$(leer SMTP_PASS)
FROM=$(leer SMTP_FROM); [ -n "$FROM" ] || FROM="$USER"

APAGADO='no'

echo "== 1. El archivo del host ($ENV_FILE) =="
# ⛔ 2026-12-03: acá había un `exit 1`, y con eso **el bloque 2 nunca se medía**. El primer uso
#    real cayó justo en ese hueco: el host quedó sin contraseña y el script se calló sobre el
#    secreto de k3s, que es el que usan `api` y `worker` — o sea el lado que importa. Medir uno y
#    callar el otro es peor que no medir: deja creer que se revisó el correo entero.
for v in SMTP_HOST:"$HOST" SMTP_USER:"$USER" SMTP_PASS:"$PASS"; do
  case "$v" in
    *:) echo "   ⚠️ ${v%:*} está VACIO o no existe — con eso el correo de este lado es no-op"
        APAGADO='si' ;;
  esac
done
echo "   servidor : ${HOST:-(vacío)}:${PORT:-465}"
echo "   cuenta   : ${USER:-(vacío)}"
# ⚠️ El largo NO es la prueba, es el primer síntoma: una contraseña de aplicación de Google son
#    16 caracteres (Google las muestra en 4 grupos de 4). Si acá dice otra cosa, ya sabés el final.
LARGO=$(printf '%s' "$PASS" | wc -c | tr -d ' ')
if [ "$LARGO" -eq 16 ]; then
  echo "   contraseña: 16 caracteres — tiene forma de contraseña de aplicación"
elif [ "$LARGO" -eq 0 ]; then
  # ⚠️ Pasó de verdad el 2026-12-03: un `sed` corrió con la variable vacía (el `read -s` y el
  #    `sed` quedaron en sesiones distintas) y dejó `SMTP_PASS=`. El correo pasó de «falla» a
  #    «apagado», que se ve MENOS que un error.
  echo "   contraseña: VACIA — alguien la escribió con la variable sin valor"
elif [ "$LARGO" -eq 19 ]; then
  echo "   contraseña: 19 caracteres — ⚠️ son los 16 CON los 3 espacios de Google: pegala sin ellos"
else
  echo "   contraseña: $LARGO caracteres — ⚠️ NO tiene forma de contraseña de aplicación (son 16)"
fi

echo "== 2. El secreto de k3s (lo que usan api y worker) =="
# Se comparan HUELLAS, nunca valores. Si difieren, uno de los dos manda y el otro no, y el
# síntoma es el peor posible: «a veces el correo sale».
# ⛔ 2026-12-03: «no pude preguntar» NO es «no está». La primera versión de esto imprimía
#    «el secreto NO trae SMTP_PASS» en una máquina que ni siquiera tenía kubectl: dibujaba una
#    falta de medición como una ausencia medida, que es la forma de mentir que este repo persigue
#    (ADR-056). Ahora se pregunta primero si la pregunta se pudo hacer.
KC="${KUBECONFIG:-/etc/rancher/k3s/k3s.yaml}"
if ! command -v k3s >/dev/null 2>&1 && ! command -v kubectl >/dev/null 2>&1; then
  echo "   NO MEDIDO: no hay k3s ni kubectl en esta máquina. Corré esto EN \`md\`."
elif ! KUBECONFIG="$KC" k3s kubectl -n prod get secret prod-env -o name >/dev/null 2>&1; then
  echo "   NO MEDIDO: kubectl no pudo leer el secreto prod-env (¿permisos? ¿KUBECONFIG?)."
  echo "              No sé si la llave está: NO es lo mismo que no estar."
else
  SEC=$(KUBECONFIG="$KC" k3s kubectl -n prod get secret prod-env \
          -o "jsonpath={.data.SMTP_PASS}" 2>/dev/null | base64 -d 2>/dev/null || true)
  if [ -z "$SEC" ]; then
    echo "   ⚠️ el secreto prod-env NO trae SMTP_PASS (o está vacía) — api y worker, APAGADOS"
  else
    H1=$(printf '%s' "$PASS" | sha256sum | cut -c1-12)
    H2=$(printf '%s' "$SEC"  | sha256sum | cut -c1-12)
    SU=$(KUBECONFIG="$KC" k3s kubectl -n prod get secret prod-env \
           -o "jsonpath={.data.SMTP_USER}" 2>/dev/null | base64 -d 2>/dev/null || true)
    echo "   cuenta   : ${SU:-(sin SMTP_USER)}"
    if [ "$H1" = "$H2" ]; then
      echo "   contraseña: la MISMA que la del host (huella $H1)"
    else
      echo "   contraseña: ⚠️ DISTINTA a la del host ($H1 contra $H2) — uno de los dos no manda"
    fi
    [ "${SU:-}" = "$USER" ] || echo "   ⚠️ la cuenta del secreto y la del host NO son la misma"
  fi
fi

if [ "$SECO" = 'si' ]; then
  echo "== seco: no se mandó nada =="
  [ "$APAGADO" = 'si' ] && exit 1
  exit 0
fi

if [ "$APAGADO" = 'si' ]; then
  echo "== 3. El envío: NO SE INTENTA, este lado está apagado =="
  exit 1
fi

echo "== 3. El envío de verdad, a $PARA =="
# nodemailer en un contenedor efímero: el mismo cliente que usa el API, para que lo que acá
# pase sea lo que va a pasar en la Suite. Las credenciales entran por STDIN.
CODIGO='
const nm = require("nodemailer");
let bruto = "";
process.stdin.on("data", (d) => (bruto += d));
process.stdin.on("end", async () => {
  const c = JSON.parse(bruto);
  const t = nm.createTransport({
    host: c.host, port: c.port, secure: c.port === 465,
    auth: { user: c.user, pass: c.pass },
  });
  try {
    await t.verify();
    console.log("   login: ACEPTADO por el servidor");
  } catch (e) {
    console.log("   login: RECHAZADO -> " + e.message);
    process.exit(1);
  }
  try {
    const r = await t.sendMail({
      from: c.from, to: c.para,
      subject: "[prueba] el correo de la Suite sale",
      text: "Si leés esto, el correo saliente de la Suite funciona.\n\n"
          + "Lo mandó ops/prod/probar-correo.sh. No hay nada que hacer con este mensaje.",
    });
    console.log("   envío: SALIO (" + (r.accepted || []).length + " aceptado(s))");
  } catch (e) {
    console.log("   envío: FALLO -> " + e.message);
    process.exit(1);
  }
});
'

if ! command -v docker >/dev/null 2>&1; then
  echo "   NO MEDIDO: no hay docker en esta máquina para correr la prueba"
  exit 1
fi

printf '%s' "{\"host\":\"$HOST\",\"port\":${PORT:-465},\"user\":\"$USER\",\"pass\":\"$PASS\",\"from\":\"$FROM\",\"para\":\"$PARA\"}" \
| docker run --rm -i --network host node:22-alpine sh -c \
    "mkdir -p /app && cd /app && npm i --silent --no-fund --no-audit nodemailer@6 || { echo '   NO MEDIDO: npm no pudo instalar nodemailer en el contenedor (ver arriba)'; exit 1; }; node -e '$CODIGO'"
# ⛔ 2026-12-03, las dos en el mismo renglón:
#  · `npm i` SIN `cd` corre en `/`, y ahí truena con `Tracker "idealTree" already exists`;
#  · su salida iba a `/dev/null`, así que el script salía en rojo **sin decir por qué** — el
#    mismo pecado que este archivo arregló hace una hora en el bloque 2. Un instrumento que
#    calla su propia falla se lee como «el correo no sale», y manda a buscar donde no es.

echo "== listo: si dice SALIO, revisá la bandeja de $PARA =="
