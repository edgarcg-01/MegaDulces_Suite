#!/bin/sh
# Prueba de `avisa-pod-muerto.sh` — corre EL MISMO archivo que corre en producción,
# con un `kubectl` de mentira inyectado por `AVISA_KUBECTL`.
#
# ⛔ Incluye sus casos NEGATIVOS: un aviso que no puede quedarse callado cuando debe
# es tan inútil como uno que no suena cuando hace falta. Los dos modos se prueban.

set -u
GUION="$(dirname "$0")/avisa-pod-muerto.sh"
TMP="/tmp/t-avisa-$$"
mkdir -p "$TMP"
FALLOS=0

# ⛔ El falso escribe su salida a un archivo y la recita, en vez de llevarla adentro
# escapada: `printf %b` convierte los `\t` en tabuladores DE VERDAD, que es lo único
# que el `awk -F'\t'` del guion sabe partir. Con la secuencia literal, el guion no
# encontraría nunca una muerte y la prueba pasaría en verde midiendo nada.
kubectl_falso() {   # $1 = lo que debe imprimir; $2 = con qué código salir
  printf '%b\n' "$1" > "$TMP/salida"
  printf '%s\n' '#!/bin/sh' "cat '$TMP/salida'" "exit ${2:-0}" > "$TMP/kubectl"
  chmod +x "$TMP/kubectl"
}

probar() {          # $1 = nombre; $2 = lo que se espera en la salida; $3... = entorno
  _n="$1"; _esp="$2"; shift 2
  _out=$(env AVISA_KUBECTL="$TMP/kubectl" AVISA_ESTADO="$TMP/estado" "$@" sh "$GUION" --seco 2>&1)
  if echo "$_out" | grep -q "$_esp"; then
    echo "  ✓ $_n"
  else
    echo "  ✗ $_n — esperaba «$_esp» y dijo: $(echo "$_out" | head -2 | tr '\n' ' ')"
    FALLOS=$((FALLOS + 1))
  fi
}

echo "== avisa-pod-muerto.sh =="
: > "$TMP/estado"

# ── A. Nadie murió ──────────────────────────────────────────────────────────────
kubectl_falso 'prod/api-aaa\tRunning\t\t0'
probar "con todos sanos, NO avisa" "SIN_MUERTES"

# ── B. Un pod murió por memoria ─────────────────────────────────────────────────
kubectl_falso 'prod/api-bbb\tOOMKilled\t2026-12-28T16:58:18Z\t1'
probar "con un OOMKilled, SI avisa" "MUERTES_NUEVAS: 1"
probar "y nombra al pod en el correo" "prod/api-bbb"

# ── C. Antirebote: la misma muerte no se avisa dos veces ────────────────────────
# (el modo --seco no anota, así que se anota a mano lo que el guion anotaría)
printf 'prod/api-bbb@2026-12-28T16:58:18Z#1\n' > "$TMP/estado"
probar "la MISMA muerte no se repite" "YA_AVISADO"

# ── D. Pero si vuelve a morir, es muerte nueva ──────────────────────────────────
kubectl_falso 'prod/api-bbb\tOOMKilled\t2026-12-28T17:30:00Z\t2'
probar "si vuelve a morir, avisa otra vez" "MUERTES_NUEVAS: 1"

# ── E. Murió por otra cosa: no es asunto de este aviso ──────────────────────────
: > "$TMP/estado"
kubectl_falso 'prod/api-ccc\tError\t2026-12-28T17:00:00Z\t3'
probar "un Error que NO es de memoria, no avisa" "SIN_MUERTES"

# ── F. OOMKilled sin reinicios: no pasó de verdad ───────────────────────────────
kubectl_falso 'prod/api-ddd\tOOMKilled\t2026-12-28T17:00:00Z\t0'
probar "OOMKilled con 0 reinicios, no avisa" "SIN_MUERTES"

# ── G. No se pudo medir: lo DICE, no lo calla ───────────────────────────────────
kubectl_falso 'error: connection refused' 1
probar "si kubectl falla, lo DECLARA" "NO MEDIDO"

# ── H. Y pase lo que pase, no frena el despliegue ───────────────────────────────
kubectl_falso 'prod/api-eee\tOOMKilled\t2026-12-28T18:00:00Z\t9'
env AVISA_KUBECTL="$TMP/kubectl" AVISA_ESTADO="$TMP/estado" sh "$GUION" --seco >/dev/null 2>&1
if [ $? -eq 0 ]; then
  echo "  ✓ sale 0 aunque haya muertes (no frena el despliegue)"
else
  echo "  ✗ salió distinto de 0 — frenaría el despliegue"
  FALLOS=$((FALLOS + 1))
fi

rm -rf "$TMP"
echo
if [ "$FALLOS" -eq 0 ]; then
  echo "== 8 de 8 =="
  exit 0
fi
echo "== $FALLOS fallo(s) =="
exit 1
