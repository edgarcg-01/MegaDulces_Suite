#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────
# [OPS.OFF.3] Lo que comparten los carriles que suben a R2 (`backup-prod.sh`, `offsite-sync.sh`):
# cargar la credencial, armar los remotos de rclone y subir un archivo VERIFICADO.
# Se incluye con `. /usr/local/bin/r2.sh`; no hace nada por sí solo.
#
# Dos remotos, armados sólo por variables de entorno (no hay rclone.conf en la imagen):
#   · `r2:`    el bucket en crudo (S3 de Cloudflare).
#   · `fuera:` `rclone crypt` sobre la raíz del bucket: contenido y NOMBRES de archivo cifrados,
#              nombres de carpeta en claro (las reglas de ciclo de vida de R2 filtran por prefijo).
#
# ⛔⛔ `[VL.6.6]` 2026-12-06 — NO_HEAD=true, o NADA sube a R2 (movido aquí desde offsite-sync.sh). Medido pidiéndole a rclone el
#    intercambio HTTP de UN archivo de 16 bytes, dentro del pod:
#        HEAD  /<bucket>/<clave>                 -> 404  (no está, hay que subirlo)
#        PUT   /<bucket>/<clave>                 -> 200  ⭐ el objeto SUBE BIEN
#        HEAD  /<bucket>/<clave>?versionId=…    -> 501 Not Implemented
#    R2 devuelve `x-amz-version-id` en el PUT pero NO implementa el versionado, y el rclone de
#    Debian 13 (v1.60.1-DEV, sin fijar) relee el objeto recién subido POR ESA VERSIóN. O sea que
#    el dato queda arriba y rclone igual declara el archivo fallido, aborta el `sync` y el guión
#    `morir` sin llegar al volcado ni a pgvector.
#    *Cifra: 13,545 errores `NotImplemented` en una sola corrida, y en R2 `volcados/` tenía CERO
#    objetos y `congelado/` no existía — el volcado diario y `wincaja` (la única copia de lo que
#    las sucursales vendieron en Wincaja) NUNCA llegaron a salir de `md` desde el 2026-10-31.
#    Lo único que sí subía era `pgbackrest/` (171 GiB), a pedazos, porque cada noche reintentaba.*
#    ⭐ Prueba negativa corrida el mismo día: sin esta línea, 501; con ella, `Copied (new)` y el
#    archivo se lee de vuelta descifrado.
#    ⚠️ Lo que se pierde: rclone ya no reverifica por HEAD el objeto recién subido (se queda con
#    el 200 y el ETag del PUT). Lo repone `r2_subir`: `cryptcheck` cifra la copia local y compara
#    su suma contra la del objeto en R2 antes de dejar que se borre nada del disco.
# ⛔ DIRECTORY_NAME_ENCRYPTION=false: rclone crypt cifra por defecto también los NOMBRES DE CARPETA,
#    y las reglas de ciclo de vida de R2 filtran por PREFIJO (`borrados/`, `volcados/`): con las
#    carpetas cifradas no coincidiría ninguna y lo borrado se acumularía para siempre. Contenido y
#    nombres de ARCHIVO siguen cifrados; lo que queda en claro es la estructura (pgbackrest/, …).
# ─────────────────────────────────────────────────────────────────────────────

R2_ERROR=""
R2_OPC="--transfers 4 --checkers 8 --retries 3 --low-level-retries 10 --stats 0"

# r2_cargar → 0 si R2 contesta con la credencial; si no, deja el motivo en R2_ERROR.
r2_cargar() {
  _cred="${OFFSITE_ENV:-/secrets-fuera/offsite.env}"
  [ -r "$_cred" ] || { R2_ERROR="NO MEDIDO: falta la credencial de R2 ($_cred)"; return 1; }
  set -a; . "$_cred"; set +a
  for _v in R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET OFFSITE_CRYPT_PASSWORD OFFSITE_CRYPT_SALT; do
    eval "_x=\${$_v:-}"; [ -n "$_x" ] || { R2_ERROR="NO MEDIDO: falta $_v en $_cred"; return 1; }
  done
  command -v rclone >/dev/null 2>&1 || { R2_ERROR="rclone no está en la imagen (Dockerfile.backup)"; return 1; }
  export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare \
         RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" \
         RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
         RCLONE_CONFIG_R2_ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com" \
         RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true \
         RCLONE_CONFIG_R2_NO_HEAD=true
  export RCLONE_CONFIG_FUERA_TYPE=crypt RCLONE_CONFIG_FUERA_REMOTE="r2:${R2_BUCKET}" \
         RCLONE_CONFIG_FUERA_PASSWORD="$OFFSITE_CRYPT_PASSWORD" \
         RCLONE_CONFIG_FUERA_PASSWORD2="$OFFSITE_CRYPT_SALT" \
         RCLONE_CONFIG_FUERA_DIRECTORY_NAME_ENCRYPTION=false
  # Tope de subida en horario hábil: el enlace es el mismo de las réplicas y del túnel de la Suite.
  export RCLONE_BWLIMIT="${OFFSITE_BWLIMIT:-07:00,4M 21:00,off}"
  rclone lsf "r2:${R2_BUCKET}" --max-depth 1 >/dev/null 2>&1 \
    || { R2_ERROR="R2 no contesta o la credencial no sirve (bucket ${R2_BUCKET})"; return 1; }
  return 0
}

# r2_subir <archivo-local> <carpeta-en-fuera> → 0 sólo si quedó en R2 y cryptcheck lo encontró
# IDÉNTICO. ⛔ `cryptcheck --include` con un filtro que no coincide con nada sale 0 sin comparar
# NADA; por eso se exige que reporte exactamente "1 matching files" (un control que no puede dar
# otro resultado no es un control).
r2_subir() {
  _f="$1"; _dst="$2"; _d=$(dirname "$_f"); _n=$(basename "$_f")
  [ -s "$_f" ] || { R2_ERROR="no existe o está vacío: $_f"; return 1; }
  rclone copy "$_f" "fuera:$_dst" $R2_OPC || { R2_ERROR="falló la subida de $_n"; return 1; }
  _cc=$(rclone cryptcheck "$_d" "fuera:$_dst" --include "/$_n" --one-way 2>&1)
  _rc=$?
  if [ "$_rc" != 0 ] || ! printf '%s\n' "$_cc" | grep -q ' 1 matching files'; then
    R2_ERROR="cryptcheck de $_n no confirmó la copia (rc=$_rc): $(printf '%s' "$_cc" | grep -E 'ERROR|differences|matching' | head -2 | tr '\n' ' ')"
    return 1
  fi
  return 0
}

# r2_edad_horas <carpeta-en-fuera> <patrón grep -E del nombre> → horas desde el archivo más
# nuevo que coincide (por la hora en que llegó a R2), o vacío si no hay ninguno.
r2_edad_horas() {
  _ult=$(rclone lsf "fuera:$1" --files-only --use-server-modtime --format "tp" --separator "|" 2>/dev/null \
         | grep -E "\|$2\$" | sort | tail -1 | cut -d'|' -f1)
  [ -n "$_ult" ] || return 0
  echo $(( ( $(date +%s) - $(date -d "$_ult" +%s) ) / 3600 ))
}
