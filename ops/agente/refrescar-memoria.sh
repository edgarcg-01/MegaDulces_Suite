#!/usr/bin/env bash
# `[PAS.4.1]` Copia la memoria de Claude Code (las notas de esta máquina) a `md`, donde el pod `agente` la lee
# en `/memoria` (ADR-137, D4). Se corre desde la máquina que tiene la memoria, cuando se quiera refrescar:
#
#   bash ops/agente/refrescar-memoria.sh            # copia y verifica
#   bash ops/agente/refrescar-memoria.sh --ensayo   # sólo tacha y verifica aquí; no copia nada
#
# ⛔ La memoria NUNCA va al repo (es público): vive en `md:/home/superoot/agente-memoria`, 700, del usuario
#    1000 (el mismo del pod). El pod la monta de sólo lectura.
# ⛔ Antes de salir de esta máquina se TACHAN las credenciales: URIs con contraseña (`proto://usuario:***@`) y
#    asignaciones `password=`, `PGPASSWORD=`, `secret=`, `api_key=`. Literales sueltos que el patrón no ve (una
#    contraseña escrita sola) van, uno por renglón, en `~/.config/suite-agente/tachar.txt`, fuera del repo.
#    Si después de tachar queda algo con forma de credencial, FRENA y no copia nada.
# El pod lee la carpeta en vivo: no hace falta reiniciarlo.
set -euo pipefail

ORIGEN="${MEMORIA_ORIGEN:-$HOME/.claude/projects/c--Users-Sistemas-CascadeProjects-Trade-marketing/memory}"
DESTINO_HOST="superoot@192.168.0.222"
DESTINO_DIR="/home/superoot/agente-memoria"
TACHAR="$HOME/.config/suite-agente/tachar.txt"
ENSAYO="${1:-}"

[ -f "$ORIGEN/MEMORY.md" ] || { echo "✖ No encuentro la memoria en $ORIGEN (falta MEMORY.md)." >&2; exit 1; }

TRABAJO="$(mktemp -d)"
trap 'rm -rf -- "$TRABAJO"' EXIT
mkdir "$TRABAJO/m"

cp -- "$ORIGEN"/*.md "$TRABAJO/m/"
n="$(ls -1 "$TRABAJO"/m/*.md | wc -l)"
# Una sola pasada de sed sobre todas las notas (una por nota tardaba ~5 min en Windows).
sed -i -E \
  -e 's#([a-zA-Z][a-zA-Z0-9+.-]*://[^:/@[:space:]]+:)[^@/[:space:]]+@#\1***@#g' \
  -e 's#((password|passwd|pgpassword|contrase(ñ|n)a|secret|api[_-]?key|token)[[:space:]]*[:=][[:space:]]*)("[^"]*"|'"'"'[^'"'"']*'"'"'|[^[:space:],;`"]+)#\1***#Ig' \
  "$TRABAJO"/m/*.md
if [ -f "$TACHAR" ]; then
  while IFS= read -r lit || [ -n "$lit" ]; do
    [ -z "$lit" ] && continue
    esc="$(printf '%s' "$lit" | sed -e 's/[]\/$*.^[]/\\&/g')"
    sed -i -e "s/$esc/***/g" "$TRABAJO"/m/*.md
  done < "$TACHAR"
fi

# 2. Verificar: nada con forma de credencial debe quedar. (`***` es lo tachado.)
restos="$(grep -rnoiE '[a-z][a-z0-9+.-]*://[^:/@[:space:]]+:[^*@/[:space:]][^@/[:space:]]*@|(password|passwd|pgpassword|contrase(ñ|n)a|secret|api[_-]?key)[[:space:]]*[:=][[:space:]]*[^*[:space:]$:"`][^[:space:]]{3,}|sk-ant-|ghp_[A-Za-z0-9]{20}|BEGIN (RSA|OPENSSH) PRIVATE' "$TRABAJO/m" || true)"
if [ -n "$restos" ]; then
  echo "✖ Después de tachar quedan $(printf '%s\n' "$restos" | wc -l) renglón(es) con forma de credencial. No se copia nada." >&2
  printf '%s\n' "$restos" | sed -E 's#^.*/m/##' | cut -c1-60 >&2
  exit 1
fi
echo "✓ $n notas tachadas y verificadas"

[ "$ENSAYO" = "--ensayo" ] && { echo "(ensayo: no se copió nada)"; exit 0; }

# 3. Copiar. Se extrae ENCIMA de la carpeta montada (el pod ve el cambio) y después se quitan las notas que ya no
#    existen en el origen. Sin borrar la carpeta: el montaje del pod apunta a ella.
REMOTO="set -e
mkdir -p '$DESTINO_DIR'
tar -xz -C '$DESTINO_DIR'
cd '$DESTINO_DIR'
for f in *.md; do grep -qxF -- \"\$f\" .lista || rm -f -- \"\$f\"; done
chmod 600 -- *.md .lista
chmod 700 '$DESTINO_DIR'   # después del tar: el tar reescribe los permisos de la carpeta
echo \"✓ en md: \$(ls -1 *.md | wc -l) notas en $DESTINO_DIR\""
( cd "$TRABAJO/m" && ls -1 *.md > .lista && tar -cz . ) | ssh "$DESTINO_HOST" "$REMOTO"
