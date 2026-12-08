#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────
# [OPS.OFF.2] Arma el Secret `pgbackrest-r2` (namespace prod) que da a pgBackRest el bucket,
# el endpoint, las llaves de R2 y su clave de cifrado. Corre EN `md`, como superoot:
#
#   sh ~/ops/prod/pgbackrest-r2-secreto.sh
#
# Lee `~/secrets/fuera/offsite.env` (las mismas 6 variables de la copia fuera de md) y
# escribe el Secret con UNA llave, `r2.conf`, que `52-pg-prod` y `53-prod-backup` montan en
# `/etc/pgbackrest/conf.d/`. pgBackRest la incluye sola.
#
# ⛔ No imprime ningún valor. El archivo intermedio nace con umask 077 y se borra al salir.
# ⛔ La clave de cifrado del repositorio ES `OFFSITE_CRYPT_PASSWORD`: una sola clave que guardar
#    FUERA de md para las dos copias (rclone crypt y pgBackRest). Si se pierde, R2 no sirve:
#    el contenido está cifrado y no hay otra forma de leerlo. Y no se puede cambiar después de
#    `stanza-create`: el repositorio queda atado a ella.
# Idempotente: `apply` sobre lo que haya. Un pod que ya lo monta ve el cambio en ~1 min.
# ─────────────────────────────────────────────────────────────────────────────
set -eu
CRED="${OFFSITE_ENV:-$HOME/secrets/fuera/offsite.env}"
[ -r "$CRED" ] || { echo "FALLO: no se puede leer $CRED"; exit 1; }
set -a; . "$CRED"; set +a
for v in R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET OFFSITE_CRYPT_PASSWORD; do
  eval "_x=\${$v:-}"; [ -n "$_x" ] || { echo "FALLO: falta $v en $CRED"; exit 1; }
done
export KUBECONFIG="${KUBECONFIG:-/etc/rancher/k3s/k3s.yaml}"
umask 077
t=$(mktemp)
trap 'rm -f "$t"' EXIT
cat > "$t" <<EOF
# Generado por ops/prod/pgbackrest-r2-secreto.sh — no editar a mano.
[global]
repo1-s3-bucket=$R2_BUCKET
repo1-s3-endpoint=$R2_ACCOUNT_ID.r2.cloudflarestorage.com
repo1-s3-key=$R2_ACCESS_KEY_ID
repo1-s3-key-secret=$R2_SECRET_ACCESS_KEY
repo1-cipher-pass=$OFFSITE_CRYPT_PASSWORD
EOF
k3s kubectl -n prod create secret generic pgbackrest-r2 --from-file=r2.conf="$t" \
  --dry-run=client -o yaml | k3s kubectl apply -f - >/dev/null
echo "OK: Secret prod/pgbackrest-r2 con $(grep -c '^repo1-' "$t") opciones (valores no impresos)"
