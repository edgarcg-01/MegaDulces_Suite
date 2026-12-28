#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────
# Prueba de `compuerta-conteo.sh` — corre EL MISMO archivo que corre en prod.
#
#   sh ops/prod/test-compuerta-conteo.sh
#
# ⛔ No duplica la lógica de la compuerta: le inyecta un `pgprod.sh` de mentira por
# `CONTEO_PSQL` y verifica la SALIDA. Un test que reimplementa lo que prueba se pone verde
# con la lógica equivocada — por eso la compuerta vive en su propio archivo (igual que
# `compuerta-ci.sh` / `test-compuerta-ci.sh`).
#
# El caso que más importa es el 4: la compuerta NO puede heredar el «NO MEDIDO → seguí»
# de la compuerta de CI. Si alguien lo copia por simetría, este caso se pone rojo.
# ─────────────────────────────────────────────────────────────────────────────
set -u
AQUI=$(dirname "$0")
COMPUERTA="$AQUI/compuerta-conteo.sh"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
FALLAS=0

# Fabrica un pgprod.sh de mentira: imprime $1 y sale con $2.
fingir() {
  printf '#!/bin/sh\ncat <<"EOF2"\n%s\nEOF2\nexit %s\n' "$1" "$2" > "$TMP/psql.sh"
  chmod +x "$TMP/psql.sh"
}

caso() { # caso <nombre> <esperado> <salida-real> <texto>
  if [ "$2" = "$3" ]; then
    printf '  ✔ %-54s -> %s\n' "$1" "$3"
  else
    printf '  ✘ %-54s -> esperaba %s, dio %s\n' "$1" "$2" "$3"
    printf '      salida: %s\n' "$(echo "$4" | head -2 | tr '\n' ' ')"
    FALLAS=$((FALLAS+1))
  fi
}

echo "— la compuerta ve el rojo —"

fingir "INV-2026-00032 | 05 Morelia Abastos | counting | 2.3 h" 0
S=$(CONTEO_PSQL="$TMP/psql.sh" sh "$COMPUERTA" 2>&1); caso "hay un folio en counting" 20 $? "$S"
echo "$S" | grep -q "Morelia Abastos" \
  && echo "    y NOMBRA la sucursal y el folio" \
  || { echo "    ✘ no dice cuál folio frena"; FALLAS=$((FALLAS+1)); }

fingir "INV-1 | 01 PH | open | 0.2 h
INV-2 | 03 8E | review | 5.0 h" 0
S=$(CONTEO_PSQL="$TMP/psql.sh" sh "$COMPUERTA" 2>&1); caso "open y review tambien frenan" 20 $? "$S"

echo "— y el verde, sin inventarlo —"

fingir "" 0
S=$(CONTEO_PSQL="$TMP/psql.sh" sh "$COMPUERTA" 2>&1); caso "sin folios abiertos, deja pasar" 0 $? "$S"

echo "— ⭐ lo que NO puede heredar de la compuerta de CI —"

fingir "FATAL: no se pudo conectar" 2
S=$(CONTEO_PSQL="$TMP/psql.sh" sh "$COMPUERTA" 2>&1); caso "consulta que FALLA frena (no 'segui')" 20 $? "$S"

S=$(CONTEO_PSQL="$TMP/no-existe-este-archivo" sh "$COMPUERTA" 2>&1); caso "sin psql instalado, frena" 20 $? "$S"

echo "— el corte de estados es el medido, no otro —"

for E in ready_to_reconcile reconciled cancelled; do
  grep -q "'$E'" "$COMPUERTA" && { echo "  ✘ $E NO debe frenar y está en la lista"; FALLAS=$((FALLAS+1)); }
done
for E in open counting review; do
  grep -q "'$E'" "$COMPUERTA" || { echo "  ✘ $E DEBE frenar y no está en la lista"; FALLAS=$((FALLAS+1)); }
done
[ "$FALLAS" -eq 0 ] && echo "  ✔ frenan open/counting/review; no frenan los tres de escritorio"

echo ""
if [ "$FALLAS" -eq 0 ]; then
  echo "✔ la compuerta frena con gente contando, deja pasar sin ella, y NO sigue cuando no pudo medir"
  exit 0
fi
echo "✘ $FALLAS caso(s) en rojo"
exit 1
