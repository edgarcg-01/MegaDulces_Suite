#!/bin/sh
# ────────────────────────────────────────────────────────────────────────────────────────────
# `[OPS.MIG]` EL LEDGER QUE NO SE LEYÓ — la prueba de `aplicar-migracion.sh`, con su negativa.
#
#   sh ops/prod/test-aplicar-migracion.sh
#
# Corre `aplicar-migracion.sh` —EL MISMO archivo que se usa contra producción— con un `ssh` FALSO
# que va primero en el PATH y simula cada forma de no poder leer el ledger. Nunca sale de la
# máquina: además, `MIG_MD` apunta a una dirección que no existe.
#
# ⛔ El caso que la creó (2026-12-11): desde una PC sin la llave de `md`, `--pendientes` listó las
#    1,732 migraciones de main como pendientes —desde las de mayo— y salió con 0. Contra el script
#    de antes, los casos 1–4, 6 y 7 salen en ✗: así se sabe que la prueba mide algo.
#
# ⚠️ Necesita `origin/main` (de ahí salen los nombres) y el script que prueba hace `git fetch`.
# ────────────────────────────────────────────────────────────────────────────────────────────
set -u

AQUI=$(cd "$(dirname "$0")" && pwd)
SCRIPT="$AQUI/aplicar-migracion.sh"
[ -f "$SCRIPT" ] || { echo "FALLO: no encuentro $SCRIPT"; exit 1; }
cd "$AQUI/../.." || exit 1
DIR=database/migrations-newdb

BASE=$(mktemp -d 2>/dev/null || echo "/tmp/test-aplicar-migracion.$$")
mkdir -p "$BASE/bin"
OK=0; MAL=0
limpiar() { rm -rf "${BASE:?}" 2>/dev/null; }
trap limpiar EXIT

git ls-tree -r --name-only origin/main "$DIR/" 2>/dev/null | sed 's|.*/||' | LC_ALL=C sort > "$BASE/nombres.txt"
[ -s "$BASE/nombres.txt" ] || { echo "NO MEDIDO: no hay origin/main con $DIR"; exit 1; }
# Prod «sano» = main sin sus dos últimas; ésas son las pendientes que se esperan.
sed '$d' "$BASE/nombres.txt" | sed '$d' > "$BASE/prod.txt"
tail -2 "$BASE/nombres.txt" > "$BASE/esperadas.txt"

cat > "$BASE/bin/ssh" <<'FALSO'
#!/bin/sh
# ssh FALSO: el último argumento es el comando remoto; el modo, $SSH_MODO.
for a in "$@"; do cmd=$a; done
printf '%s\n' "$cmd" >> "$SSH_BITACORA"
crlf() { awk '{ printf "%s\r\n", $0 }'; }   # el ssh real trae \r: el script tiene que quitarlo
case "$SSH_MODO" in
  cae)    echo "superoot@192.168.0.222: Permission denied (publickey,password)." >&2; exit 255 ;;
  remoto) echo 'error: unable to upgrade connection: container not found ("pg-prod")' >&2; exit 1 ;;
  vacio)  exit 0 ;;
  corto)  case "$cmd" in *knex_migrations*) head -10 "$PROD" | crlf ;; esac; exit 0 ;;
  ok)     case "$cmd" in
            *knex_migrations*) crlf < "$PROD" ;;
            *"ls /app"*) cat "$NOMBRES" ;;
          esac; exit 0 ;;
esac
exit 99
FALSO
chmod +x "$BASE/bin/ssh"

export PATH="$BASE/bin:$PATH" MIG_MD='nadie@127.0.0.9' NOMBRES="$BASE/nombres.txt" PROD="$BASE/prod.txt" SSH_BITACORA="$BASE/bitacora.txt"
probar() { if [ "$1" = ok ]; then echo "  ✓ $2"; OK=$((OK + 1)); else echo "  ✗ $2"; MAL=$((MAL + 1)); fi; }
correr() { : > "$SSH_BITACORA"; SSH_MODO=$1 sh "$SCRIPT" "$2" > "$BASE/out.txt" 2> "$BASE/err.txt"; RC=$?; }
listadas() { grep -cE '^  [0-9]{14}_' "$BASE/out.txt"; }

# 1–4. --pendientes sin poder leer el ledger: sale con error y NO lista nada.
for m in cae remoto vacio corto; do
  correr "$m" --pendientes; n=$(listadas)
  [ "$RC" -ne 0 ] && [ "$n" -eq 0 ] && r=ok || r=mal
  probar "$r" "--pendientes con ssh '$m': sale con error y no lista nada (rc=$RC, listadas=$n)"
done

# 5. --pendientes sano, con \r: lista justo las dos que faltan y ninguna huérfana.
correr ok --pendientes
sed -n 's/^  \([0-9]\{14\}_[^ ]*\).*/\1/p' "$BASE/out.txt" > "$BASE/listadas.txt"
h=$(sed -n '/huérfanas/,$p' "$BASE/out.txt" | grep -cE '^  [0-9]{14}_')
[ "$RC" -eq 0 ] && cmp -s "$BASE/listadas.txt" "$BASE/esperadas.txt" && [ "$h" -eq 0 ] && r=ok || r=mal
probar "$r" "--pendientes sano: rc=$RC, pendientes = las 2 que faltan ($(wc -l < "$BASE/listadas.txt" | tr -d ' ')), huérfanas=$h"

# 6–7. Aplicar sin poder leer el ledger: se detiene ANTES de copiar nada al pod.
A=$(tail -1 "$NOMBRES")
for m in cae remoto; do
  correr "$m" "$A"; c=$(grep -c 'base64 -d' "$SSH_BITACORA")
  [ "$RC" -ne 0 ] && [ "$c" -eq 0 ] && r=ok || r=mal
  probar "$r" "aplicar con ssh '$m': se detiene antes de copiar al pod (rc=$RC, copias intentadas=$c)"
done

# 8. Aplicar con el ledger sano NO se frena en falso: llega a copiar al pod (ahí para, porque el
#    ssh falso no copia; eso es lo esperado).
correr ok "$A"; c=$(grep -c 'base64 -d' "$SSH_BITACORA")
[ "$c" -ge 1 ] && r=ok || r=mal
probar "$r" "aplicar con el ledger sano llega a copiar al pod (copias intentadas=$c)"

echo
echo "   $OK ✓   $MAL ✗"
[ "$MAL" = 0 ] || exit 1
echo "✅ sin ledger no se lista ni se aplica nada; con ledger, sí."
