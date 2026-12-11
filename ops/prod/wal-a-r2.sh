#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────
# `[OPS.OFF.9]` EL WAL SUBE A R2 EN CUANTO SE ARCHIVA — no una vez por noche.
#
# ── Por qué (medido 2026-12-10) ──────────────────────────────────────────────
# `offsite-sync.sh` sube el repositorio de pgBackRest a R2 a la 01:30. Hasta entonces, el WAL de
# todo el día vive SÓLO en el NVMe de `md`: si el disco muere a las 18:00, la copia de R2 restaura
# la base de ANOCHE y se pierde el día (ventas, pagos, conteos). Es lo que bloquea el servidor tibio
# en la nube: arrancaría con datos de ayer.
# Ritmo medido el mismo día: 46 a 175 segmentos por hora, de 5 a 8 MB ya comprimidos (zst).
#
# ── Qué hace ─────────────────────────────────────────────────────────────────
# Espera el EVENTO del sistema de archivos (`inotifywait`), no un reloj: cuando pgBackRest termina de
# escribir un segmento en `archive/`, lo sube cifrado a la MISMA ruta de R2 donde lo deja la copia de
# la noche (`fuera:pgbackrest/archive/...`). La noche sigue corriendo igual: compara tamaño y fecha,
# ve el archivo ya arriba y no lo vuelve a subir — y repone el que este carril no haya podido subir.
# Pérdida máxima ante la muerte de `md`: `archive_timeout` (300 s, `52-pg-prod`) + la subida (~5 s).
#
# ── Por qué así y NO como `repo2` de pgBackRest ni tocando `pg-prod` ─────────
# El intento de `archive-push` directo a R2 (OPS.OFF.2) tumbó `pg-prod` 8 min el 2026-12-07. Este
# carril NO toca `pg-prod`: lee el repositorio en SÓLO LECTURA desde el pod `backup`. Si R2 se cae,
# prod no se entera: el archivado local sigue, este latido se pone rojo y la noche repone.
#
# ── Lo que NO cubre, y se declara ────────────────────────────────────────────
# · Los respaldos completos e incrementales (`backup/`) siguen subiendo de noche: pesan GB y el WAL
#   solo no alcanza sin su completo, que ya está arriba desde la noche anterior.
# · ⛔ Deuda con nombre (ley 9): la preparación de rclone (credencial + remotos) está duplicada con
#   `offsite-sync.sh`. Se une en una sola pieza cuando se toque `offsite-sync.sh`, no en este paso,
#   para no cambiar la copia de la noche en la misma entrega.
#
#   ensayo (a otra ruta, sin latido):  WAL_R2_DEST=fuera:ensayo-wal WAL_R2_LATIDO=0 sh wal-a-r2.sh
#   tablero:                           Salud BD → job_key = 'wal_a_r2'
# ─────────────────────────────────────────────────────────────────────────────
set -u
TENANT="${CRON_TENANT_ID:-00000000-0000-0000-0000-00000000d01c}"
JOB="wal_a_r2"
YO="md-backup"
CRED="${OFFSITE_ENV:-/secrets-fuera/offsite.env}"
REPO="${OFFSITE_REPO_DIR:-/var/lib/pgbackrest}"
ARCH="$REPO/archive"
DEST="${WAL_R2_DEST:-fuera:pgbackrest}"
LATIDO="${WAL_R2_LATIDO:-1}"
CADA_LATIDO_S="${WAL_R2_CADA_LATIDO_S:-60}"
AL_DIA="${WAL_R2_AL_DIA:-26h}"   # ventana de la puesta al día (el ensayo usa menos)

di() { echo "[$(date '+%F %T %Z')] $*"; }

# ── Latido: mismo contrato que offsite-sync.sh ──
URLK=""
if [ "$LATIDO" = 1 ] && [ -r /secrets/ingest.env ]; then
  set -a; . /secrets/ingest.env; set +a
  case "${ODS_HB_URL:-}" in *\?*) SEP='&';; *) SEP='?';; esac
  [ -n "${ODS_HB_URL:-}" ] && URLK="${ODS_HB_URL}${SEP}connect_timeout=15"
fi
latido() { # latido <ok|error|running> <texto>
  [ -n "$URLK" ] || return 0
  if [ "$1" = error ]; then _n=''; _e="$2"; else _n="$2"; _e=''; fi
  psql "$URLK" -q -v t="$TENANT" -v j="$JOB" -v h="$YO" -v s="$1" -v n="$_n" -v e="$_e" -f - <<'SQL' >/dev/null 2>&1 || di "aviso: el latido no se pudo escribir"
INSERT INTO analytics.cron_runs (tenant_id, job_key, label, last_start, last_finish, status, note, error, host, updated_at)
VALUES (:'t', :'j', 'WAL a R2 al momento (cifrado)', now(), now(), :'s', NULLIF(:'n',''), NULLIF(:'e',''), :'h', now())
ON CONFLICT (tenant_id, job_key) DO UPDATE
  SET label = EXCLUDED.label, last_finish = now(), status = EXCLUDED.status,
      note = EXCLUDED.note, error = EXCLUDED.error, host = EXCLUDED.host, updated_at = now();
SQL
}
morir() { di "FALLO: $*"; latido error "$*"; exit 1; }

di "── WAL a R2 al momento → $DEST ──"

# ── Compuertas: sin credencial, sin herramienta o sin repositorio NO hay copia, y se dice ──
[ -r "$CRED" ] || morir "NO MEDIDO: falta la credencial ($CRED) — el WAL NO sube a R2"
set -a; . "$CRED"; set +a
for v in R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET OFFSITE_CRYPT_PASSWORD OFFSITE_CRYPT_SALT; do
  eval "_x=\${$v:-}"; [ -n "$_x" ] || morir "NO MEDIDO: falta $v en $CRED"
done
command -v rclone >/dev/null 2>&1 || morir "rclone no está en la imagen (Dockerfile.backup)"
command -v inotifywait >/dev/null 2>&1 || morir "inotifywait no está en la imagen (Dockerfile.backup: inotify-tools)"
[ -d "$ARCH" ] || morir "NO MEDIDO: no veo $ARCH — ¿se montó el repositorio de pgBackRest?"

# Los mismos remotos que offsite-sync.sh (por entorno, sin archivo de configuración).
# ⛔ NO_HEAD=true o NADA sube (VL.6.6): R2 no implementa ?versionId y rclone aborta con 501.
# ⛔ DIRECTORY_NAME_ENCRYPTION=false: misma estructura de carpetas que la copia de la noche.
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
# Mismo tope de horario hábil que la noche: el enlace de oficinas es el de las 8 réplicas.
# El WAL pico medido (~1.2 GB/h ≈ 0.35 MB/s) cabe holgado en 4 MB/s.
export RCLONE_BWLIMIT="${OFFSITE_BWLIMIT:-07:00,4M 21:00,off}"
OPC="--retries 3 --low-level-retries 10 --stats 0"

rclone lsf "r2:${R2_BUCKET}" --max-depth 1 >/dev/null 2>&1 \
  || morir "R2 no contesta o la credencial no sirve (bucket ${R2_BUCKET})"

# ── Poner al día: lo que se archivó mientras este carril no corría (arranque, reinicio del pod) ──
# 26 h cubre el hueco hasta la copia de la noche anterior; lo más viejo ya lo subió la noche.
ponerse_al_dia() { # ponerse_al_dia [ventana]
  rclone copy "$ARCH" "$DEST/archive" --max-age "${1:-$AL_DIA}" $OPC
}

# ── Por evento ──
# ⛔ El ORDEN importa, medido en el ensayo del 2026-12-10: con «ponerse al día → después vigilar»,
# el segmento `…41` se archivó a las 16:50:51, DURANTE la puesta al día (16:50:16–16:51:00) y antes de
# que `inotifywait` armara su vigilancia: no subió. Por eso `inotifywait` arranca PRIMERO (sus eventos
# esperan en el pipe), la puesta al día corre dentro del consumidor, y una SEGUNDA pasada corta
# (15 min) atrapa lo que cayó durante la primera, cuando la vigilancia ya está armada seguro.
# Subir dos veces el mismo segmento no daña: `copy` ve tamaño y fecha iguales y no lo repite.
# `close_write`: pgBackRest escribió el archivo · `moved_to`: lo renombró desde su temporal ·
# `create` de una carpeta: pgBackRest abre una carpeta nueva cada 256 segmentos (~4 GB de WAL);
# entre crearla y que `inotifywait -r` la vigile puede caer un segmento, así que la carpeta nueva
# se copia entera. Si `inotifywait` muere, el pipe termina, el guion sale con error y k3s lo
# reinicia: el arranque vuelve a ponerse al día.
pendiente=0
ultimo_latido=0
subidos=0
inotifywait -m -r -q -e close_write -e moved_to -e create --format '%e|%w%f' "$ARCH" | {
ponerse_al_dia || morir "no pude poner al día el WAL de las últimas $AL_DIA"
ponerse_al_dia 15m || morir "no pude repasar el WAL de los últimos 15 min"
di "al día; espero el siguiente segmento"
latido ok "al día al arrancar · esperando segmentos"
while IFS='|' read -r ev f; do
  case "$ev" in
    *ISDIR*)
      di "carpeta nueva: $f"
      rclone copy "$f" "$DEST/${f#"$REPO"/}" $OPC || pendiente=1
      continue ;;
    CREATE) continue ;;   # el archivo apenas nació: se sube al cerrarse o al renombrarse
  esac
  case "$f" in
    *.tmp|*.pgbackrest.tmp) continue ;;
    *.zst|*.gz|*/archive.info|*/archive.info.copy|*.history|*.backup*) ;;
    *) continue ;;
  esac
  if [ "$pendiente" = 1 ]; then
    di "reintento: pongo al día lo que no subió"
    ponerse_al_dia && pendiente=0
  fi
  if rclone copyto "$f" "$DEST/${f#"$REPO"/}" $OPC; then
    subidos=$((subidos + 1))
  else
    pendiente=1
    di "FALLO al subir $(basename "$f") — queda pendiente; la noche también lo repone"
    latido error "no subió $(basename "$f"); reintenta en el siguiente segmento"
    continue
  fi
  ahora=$(date +%s)
  if [ $((ahora - ultimo_latido)) -ge "$CADA_LATIDO_S" ]; then
    edad=$((ahora - $(stat -c %Y "$f" 2>/dev/null || echo "$ahora")))
    latido ok "último $(basename "$f" | cut -c1-24) subido a ${edad}s de archivarse · $subidos subidos desde el arranque"
    ultimo_latido=$ahora
  fi
done
}
morir "inotifywait terminó — el carril se reinicia y se pone al día"
