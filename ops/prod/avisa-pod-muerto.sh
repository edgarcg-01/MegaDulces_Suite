#!/bin/sh
# ═══ AVISA CUANDO UN POD MUERE POR FALTA DE MEMORIA ═══  [OPS.CD.4]
#
# ⛔ POR QUÉ EXISTE. El 28-dic-2026 los dos pods de `api` murieron OOMKilled cinco veces
# en una mañana. Cada muerte corta las peticiones en vuelo de las tiendas que están
# cobrando. *El sistema no avisó a nadie: se enteró Edgar porque alguien se lo dijo, y
# para entonces llevaba horas pasando.* Un `restartCount` que sube en silencio es un
# incidente que corre sin dueño.
#
# ⭐ Avisa UNA vez por muerte, no cada vez que corre. Sin esa memoria, un pod muerto
# mandaría un correo cada 5 minutos y la siguiente persona filtraría la carpeta entera
# — que es la forma lenta de volver al silencio de hoy.
#
# ⛔ NO FRENA NADA. Sale 0 siempre, incluso cuando no pudo medir: su trabajo es avisar,
# y un aviso que detiene despliegues se apaga el primer día que estorba.
#
# Uso:
#   sh avisa-pod-muerto.sh            # mide y, si hay novedad, manda el correo
#   sh avisa-pod-muerto.sh --seco     # dice qué mandaría, sin mandarlo
#
# Lo prueba `test-avisa-pod-muerto.sh`, que le inyecta un `kubectl` de mentira.

set -u

SECO='no'
[ "${1:-}" = '--seco' ] && SECO='si'

KUBECTL="${AVISA_KUBECTL:-kubectl}"
ESTADO="${AVISA_ESTADO:-$HOME/ops/prod/.pod-muerto-avisado}"
PARA="${RES_ALERTA_PARA:-sistemas@megadulces.com.mx}"
ENV_FILE="${ENV_FILE:-/home/superoot/secrets/prod.env}"

# ── 1. ¿Quién murió por memoria? ────────────────────────────────────────────────
# `lastState.terminated.reason` es lo que el kubelet escribe cuando el kernel mata al
# contenedor por pasarse de `limits.memory`. El `exitCode` 137 es su firma (128+9).
PLANTILLA='{range .items[*]}{.metadata.namespace}/{.metadata.name}{"\t"}{range .status.containerStatuses[*]}{.lastState.terminated.reason}{"\t"}{.lastState.terminated.finishedAt}{"\t"}{.restartCount}{end}{"\n"}{end}'

CRUDO=$("$KUBECTL" get pods -A -o jsonpath="$PLANTILLA" 2>&1)
RC=$?
if [ "$RC" -ne 0 ]; then
  # ⚠️ Se DECLARA en vez de callar: un instrumento que no pudo medir y no lo dice se
  # lee exactamente igual que uno que midió y no encontró nada (ADR-056).
  echo "NO MEDIDO: no pude preguntarle a kubectl (rc=$RC) — $(echo "$CRUDO" | head -1 | cut -c1-80)"
  exit 0
fi

MUERTOS=$(echo "$CRUDO" | awk -F'\t' '$2 == "OOMKilled" && $4 + 0 > 0 { print $1 "\t" $3 "\t" $4 }')

if [ -z "$MUERTOS" ]; then
  echo "SIN_MUERTES: ningún pod terminado por falta de memoria"
  exit 0
fi

# ── 2. ¿Es novedad, o ya avisamos por ésta? ─────────────────────────────────────
# La firma lleva la hora de la muerte Y el contador: así un pod que vuelve a morir
# avisa de nuevo, y uno que murió hace rato y sigue ahí, no.
FIRMAS=$(echo "$MUERTOS" | awk -F'\t' '{ print $1 "@" $2 "#" $3 }' | sort)
[ -f "$ESTADO" ] || : > "$ESTADO"

# ⛔ Acá vivía el defecto que encontró la prueba: esto era
#     NUEVAS=$(... | grep -vxF -f "$ESTADO" || echo "$FIRMAS")
# y `grep -v` sale 1 justo cuando TODAS las líneas coinciden — o sea exactamente en
# «ya avisé por ésta». El `||` lo leía como «no pude filtrar» y reponía la lista
# entera: habría mandado el mismo correo cada 5 minutos, para siempre, hasta que
# alguien filtrara la carpeta — que es la forma lenta de volver al silencio de hoy.
# El archivo vacío y el filtro sin novedades son DOS casos, y se distinguen.
if [ -s "$ESTADO" ]; then
  NUEVAS=$(echo "$FIRMAS" | grep -vxF -f "$ESTADO")
else
  NUEVAS="$FIRMAS"
fi

if [ -z "$NUEVAS" ]; then
  echo "YA_AVISADO: $(echo "$FIRMAS" | wc -l | tr -d ' ') muerte(s), ninguna nueva"
  exit 0
fi

CUANTAS=$(echo "$NUEVAS" | wc -l | tr -d ' ')
DETALLE=$(echo "$MUERTOS" | awk -F'\t' '{ printf "  %s — murió %s (reinicio nº %s)\n", $1, $2, $3 }')

echo "MUERTES_NUEVAS: $CUANTAS"
echo "$DETALLE"

CUERPO="Un pod de producción murió por falta de memoria (OOMKilled).

$DETALLE
Qué significa: el contenedor se pasó de su límite de memoria y el kernel lo mató.
Las peticiones que tenía en vuelo se cortaron a la mitad — si alguien estaba
cobrando, contando o cerrando una caja en ese momento, perdió el paso.

Dónde mirar:
  kubectl describe pod -n <namespace> <pod>   (sección Last State)
  kubectl top pods -A                          (quién está cerca de su techo)

Si se repite, el techo no es la respuesta: medir QUÉ crece antes de subir números.
Lo mandó ops/prod/avisa-pod-muerto.sh desde md."

if [ "$SECO" = 'si' ]; then
  echo "--- SECO: no mando nada. El correo diría, a $PARA: ---"
  echo "$CUERPO" | sed 's/^/    /'
  exit 0
fi

# ── 3. Avisar ───────────────────────────────────────────────────────────────────
# Mismo camino que `probar-correo.sh`: nodemailer dentro de un pod de un solo uso con
# la imagen del `worker` que ya sirve, para no bajar una versión distinta cada vez.
leer() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2- || true; }
HOST=$(leer SMTP_HOST); PORT=$(leer SMTP_PORT); USER=$(leer SMTP_USER)
PASS=$(leer SMTP_PASS); FROM=$(leer SMTP_FROM); [ -n "$FROM" ] || FROM="$USER"

if [ -z "$HOST" ] || [ -z "$USER" ] || [ -z "$PASS" ]; then
  echo "NO MEDIDO: falta SMTP en $ENV_FILE — hay $CUANTAS muerte(s) y NADIE se va a enterar"
  exit 0
fi
if [ ! -f "$HOME/ops/prod/correr-pod.sh" ]; then
  echo "NO MEDIDO: falta correr-pod.sh — hay $CUANTAS muerte(s) y NADIE se va a enterar"
  exit 0
fi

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
    const r = await t.sendMail({
      from: c.from, to: c.para,
      subject: "[prod] " + c.cuantas + " pod(s) muertos por falta de memoria",
      text: c.cuerpo,
    });
    console.log("  aviso: SALIO (" + (r.accepted || []).length + " aceptado(s))");
  } catch (e) {
    console.log("  aviso: FALLO -> " + e.message);
    process.exit(1);
  }
});
'

SALIDA=$(printf '%s' "$(JSON_CUERPO="$CUERPO" JSON_PARA="$PARA" JSON_CUANTAS="$CUANTAS" \
  JSON_HOST="$HOST" JSON_PORT="${PORT:-465}" JSON_USER="$USER" JSON_PASS="$PASS" JSON_FROM="$FROM" \
  node -e 'process.stdout.write(JSON.stringify({
    host: process.env.JSON_HOST, port: Number(process.env.JSON_PORT), user: process.env.JSON_USER,
    pass: process.env.JSON_PASS, from: process.env.JSON_FROM, para: process.env.JSON_PARA,
    cuantas: process.env.JSON_CUANTAS, cuerpo: process.env.JSON_CUERPO }))' 2>/dev/null)" \
  | sh "$HOME/ops/prod/correr-pod.sh" -i --red-host -w /app --entrypoint node @worker -e "$CODIGO" 2>&1)
echo "$SALIDA" | tail -3

# ⭐ El estado se guarda SOLO si el correo salió. Si falló, la próxima pasada reintenta:
# marcar como avisado algo que nadie recibió es la forma silenciosa de perder el aviso.
case "$SALIDA" in
  *SALIO*) echo "$FIRMAS" > "$ESTADO"; echo "  (anotado: no vuelvo a avisar por estas $CUANTAS)" ;;
  *)       echo "  ⚠️ no se anotó: el correo no salió, la próxima pasada reintenta" ;;
esac

exit 0
