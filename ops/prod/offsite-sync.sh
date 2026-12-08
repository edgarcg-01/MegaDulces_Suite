#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────
# `[OPS.OFF.1]` LA COPIA FUERA DE `md` — Cloudflare R2, cifrada en el cliente.
# `[OPS.OFF.4]` 2026-12-07: desde que todo vive SÓLO en R2, este carril ya no copia el
# repositorio: lo VIGILA desde fuera, y sube lo único que todavía nace en el disco.
#
# ── Por qué existe (medido 2026-10-31) ───────────────────────────────────────
# La base de prod, el repositorio de pgBackRest, los volcados diarios y `pgvector-md` vivían en
# el MISMO NVMe, sin UPS, en una máquina que ya se apagó en seco dos veces (SEG.2). Si muere el
# disco se pierden prod y sus respaldos JUNTOS. Y `pgvector-md` no tenía NINGÚN respaldo: adentro
# está `wincaja` («la única copia» de lo que las sucursales vendieron en Wincaja, ops/README
# §3.1.1) y `kepler_consolidado`, donde escriben las vans de ruta.
#
# ── Qué cambió el 2026-12-07 (Edgar: «la copia debe vivir ahora sólo en R2») ──
# Hasta hoy: `rclone sync` del repositorio local de pgBackRest a R2 una vez al día + copia del
# último volcado. Lo que se perdía con el disco eran hasta 24 h. Ahora:
#   · pgBackRest escribe DIRECTO a R2 (`pgbackrest.conf`, [OPS.OFF.2]): el WAL sale a los minutos.
#   · `backup-prod.sh` sube su volcado a R2 y lo borra del disco al verificarlo ([OPS.OFF.3]).
#   · Este carril (01:30):
#       1. VIGILA desde fuera que R2 tenga lo que debe — un control puesto DENTRO del acto que
#          vigila es ciego (el archivado asíncrono reporta su falla tarde; un volcado que no subió
#          ya lo dice su propio latido, pero un carril que dejó de correr no dice nada):
#            · el último respaldo de pgBackRest en R2 tiene menos de 30 h;
#            · el último WAL en R2 está a menos de 128 segmentos (2 GB) del que escribe la base
#              (si el archivado se atora, o si el tope de cola descartó WAL, aquí se ve);
#            · el último volcado de prod en R2 tiene menos de 30 h.
#       2. `pgvector-md`: `wincaja` UNA vez (congelada desde el corte de Wincaja, 2026-10-01) y
#          `kepler_consolidado` los domingos; se borran del disco al verificarse en R2.
#   ⛔ Ya NO sube `/var/lib/pgbackrest`: ese repositorio local quedó congelado al pasar a R2 y se
#      borra cuando una restauración desde R2 haya funcionado (OPS.OFF.5). La copia `rclone` vieja
#      (`fuera:pgbackrest`, `borrados/`) se queda en R2 hasta entonces.
#
# ── La credencial ────────────────────────────────────────────────────────────
# `/secrets-fuera/offsite.env` (hostPath `~/secrets/fuera/`, un DIRECTORIO y no un archivo: el
# bind de un archivo se ata al INODO y no ve una reescritura — VL.13). La crea una persona; este
# script no la inventa. Sin ella el latido queda en ROJO con «NO MEDIDO», nunca en verde:
#   R2_ACCOUNT_ID  R2_ACCESS_KEY_ID  R2_SECRET_ACCESS_KEY  R2_BUCKET
#   OFFSITE_CRYPT_PASSWORD  OFFSITE_CRYPT_SALT      (los dos en forma `rclone obscure`)
# ⛔ SIN LA CONTRASEÑA DE CIFRADO LA COPIA NO SE PUEDE LEER, y desde [OPS.OFF.2] es también la
#    clave del repositorio de pgBackRest. Guardarla también FUERA de `md`; si sólo vive en `md`,
#    la copia muere con el disco que viene a proteger.
# Los remotos de rclone y la subida verificada viven en `r2.sh`.
#
#   a mano (dentro del pod):  sh /usr/local/bin/offsite-sync.sh
#   tablero:                  Salud BD → job_key = 'respaldo_fuera'
# ─────────────────────────────────────────────────────────────────────────────
set -u

TENANT="${CRON_TENANT_ID:-00000000-0000-0000-0000-00000000d01c}"
JOB="respaldo_fuera"
YO="md-backup"
DUMPS="${OFFSITE_DUMPS_DIR:-/backups}"
PISO_GB="${OFFSITE_MIN_FREE_GB:-20}"     # wincaja comprimida mide ~5.6 GB; sin disco no se vuelca
MAX_HORAS="${OFFSITE_MAX_HORAS:-30}"     # edad máxima del último respaldo/volcado en R2
MAX_SEGS="${OFFSITE_MAX_SEGS_WAL:-128}"  # rezago máximo del WAL en R2 (128 × 16 MB = 2 GB)

di() { echo "[$(date '+%F %T %Z')] $*"; }

URLK=""
if [ -r /secrets/ingest.env ]; then
  set -a; . /secrets/ingest.env; set +a
  case "${ODS_HB_URL:-}" in *\?*) SEP='&';; *) SEP='?';; esac
  [ -n "${ODS_HB_URL:-}" ] && URLK="${ODS_HB_URL}${SEP}connect_timeout=15"
fi

# ── Latido: mismo contrato que backup-prod.sh (SQL por stdin: psql no interpola en `-c`) ──
latido_ini() {
  [ -n "$URLK" ] || { di "aviso: sin ODS_HB_URL, el latido no se escribe"; return 0; }
  psql "$URLK" -q -v t="$TENANT" -v j="$JOB" -v h="$YO" -f - <<'SQL' >/dev/null 2>&1 || di "aviso: el latido de inicio no se pudo escribir"
INSERT INTO analytics.cron_runs (tenant_id, job_key, label, last_start, status, host, updated_at)
VALUES (:'t', :'j', 'Copia fuera de md (R2, cifrada)', now(), 'running', :'h', now())
ON CONFLICT (tenant_id, job_key) DO UPDATE
  SET label = EXCLUDED.label, last_start = now(), status = 'running', host = EXCLUDED.host, updated_at = now();
SQL
}
latido_fin() { # latido_fin <ok|error> <texto>
  [ -n "$URLK" ] || return 0
  if [ "$1" = ok ]; then _n="$2"; _e=''; else _n=''; _e="$2"; fi
  psql "$URLK" -q -v t="$TENANT" -v j="$JOB" -v s="$1" -v n="$_n" -v e="$_e" -f - <<'SQL' >/dev/null 2>&1 || di "aviso: el latido de fin no se pudo escribir"
UPDATE analytics.cron_runs
   SET last_finish = now(), status = :'s', note = NULLIF(:'n',''), error = NULLIF(:'e',''),
       duration_ms = CASE WHEN last_start IS NOT NULL
                          THEN (EXTRACT(EPOCH FROM (now() - last_start))*1000)::bigint END,
       updated_at = now()
 WHERE tenant_id = :'t' AND job_key = :'j';
SQL
}
morir() { di "FALLO: $*"; latido_fin error "$*"; exit 1; }

di "── copia fuera de md ──"
latido_ini

# ── Compuerta: la credencial y R2 contestan. Sin eso no hay copia, y se dice. ──
. /usr/local/bin/r2.sh
r2_cargar || morir "$R2_ERROR"
HOY=$(date +%F)
PROBLEMAS=""
problema() { di "PROBLEMA: $*"; PROBLEMAS="${PROBLEMAS}${PROBLEMAS:+ · }$*"; }

# ── 1a. pgBackRest en R2: el último respaldo ──
info=$(su -s /bin/sh postgres -c "pgbackrest --stanza=prod info --output=json" 2>&1)
fin_ult=$(printf '%s' "$info" | grep -oE '"timestamp":\{"start":[0-9]+,"stop":[0-9]+\}' \
          | grep -oE '[0-9]+\}$' | tr -d '}' | sort -n | tail -1)
if [ -z "$fin_ult" ]; then
  problema "pgBackRest: sin ningún respaldo legible en R2 ($(printf '%s' "$info" | grep -m1 -oE 'ERROR[^"]{0,160}' || echo 'info vacío'))"
  h_resp="?"
else
  h_resp=$(( ($(date +%s) - fin_ult) / 3600 ))
  [ "$h_resp" -le "$MAX_HORAS" ] || problema "pgBackRest: el último respaldo en R2 tiene ${h_resp} h (máximo ${MAX_HORAS})"
fi

# ── 1b. pgBackRest en R2: el WAL, contra el que escribe la base ──
# Nombre de segmento = TTTTTTTT LLLLLLLL SSSSSSSS; con segmentos de 16 MB el número es L·256+S.
seg_num() { echo $(( 0x$(echo "$1" | cut -c9-16) * 256 + 0x$(echo "$1" | cut -c17-24) )); }
wal_r2=$(printf '%s' "$info" | grep -oE '"max":"[0-9A-F]{24}"' | cut -d'"' -f4 | sort | tail -1)
wal_db=""
[ -n "$URLK" ] && wal_db=$(psql "$URLK" -At -q -f - 2>/dev/null <<'SQL'
SELECT pg_walfile_name(pg_current_wal_lsn());
SQL
)
arch=$( [ -n "$URLK" ] && psql "$URLK" -At -q -F ' ' -f - 2>/dev/null <<'SQL'
SELECT failed_count, coalesce(to_char(last_failed_time,'YYYY-MM-DD HH24:MI'),'-') FROM pg_stat_archiver;
SQL
)
if [ -z "$wal_r2" ] || [ -z "$wal_db" ]; then
  problema "WAL: NO MEDIDO (en R2: ${wal_r2:-?}, en la base: ${wal_db:-?})"
  rezago="?"
else
  rezago=$(( $(seg_num "$wal_db") - $(seg_num "$wal_r2") ))
  [ "$rezago" -le "$MAX_SEGS" ] || problema "WAL: R2 va $rezago segmentos atrás de la base (máximo $MAX_SEGS) — el archivado está atorado o descartó WAL"
fi

# ── 1c. El volcado de prod en R2 ──
h_volc=$(r2_edad_horas volcados/prod 'trade_marketing_[0-9_-]+\.dump')
if [ -z "$h_volc" ]; then
  problema "volcado: no hay ninguno en R2 (volcados/prod)"
elif [ "$h_volc" -gt "$MAX_HORAS" ]; then
  problema "volcado: el último en R2 tiene ${h_volc} h (máximo ${MAX_HORAS})"
fi

# ── 2. pgvector-md: wincaja una vez, kepler_consolidado los domingos ──
# ⛔ El host: `ODS_SOURCE_BASE` dice `pg-ods`, que sólo existe en el namespace `ingesta`
#    (ExternalName → pgvector-md.prod.svc). Este pod vive en `prod`, donde el nombre es
#    `pgvector-md`, mismo puerto. Medido el 2026-12-07: la corrida de las 01:30 murió con
#    «could not translate host name "pg-ods"» y wincaja nunca había subido.
fuente=$(printf '%s' "${ODS_SOURCE_BASE:-}" | sed 's#@pg-ods:#@pgvector-md:#')
fuente="${fuente%/*}"                      # sin la base: se elige abajo
mkdir -p "$DUMPS/pgvector-md"
libre_gb() { df -BG --output=avail "$DUMPS" 2>/dev/null | tail -1 | tr -dc '0-9'; }
volcar() { # volcar <base> <archivo> → 0 si quedó un volcado con datos
  [ "$(libre_gb)" -ge "$PISO_GB" ] || { problema "$1: hacen falta $PISO_GB GB libres y hay $(libre_gb)"; return 1; }
  pg_dump --dbname="$fuente/$1?connect_timeout=15&keepalives=1" --format=custom --compress=6 \
          --no-owner --file="$2.parcial" && mv "$2.parcial" "$2" \
    || { rm -f "$2.parcial"; problema "$1: falló el pg_dump (pgvector-md)"; return 1; }
  [ "$(pg_restore --list "$2" 2>/dev/null | grep -c 'TABLE DATA')" -gt 0 ] \
    || { rm -f "$2"; problema "$1: el volcado no trae ninguna tabla con datos"; return 1; }
}
w_estado="ya estaba en R2"
if [ -z "$fuente" ]; then
  problema "pgvector-md: NO MEDIDO — ODS_SOURCE_BASE vacía"
  w_estado="?"; c_estado="?"
else
  R2_ERROR=""
  if [ ! -f "$DUMPS/pgvector-md/wincaja.subida" ]; then
    f="$DUMPS/pgvector-md/wincaja.dump"
    if { [ -s "$f" ] || volcar wincaja "$f"; } && r2_subir "$f" congelado/wincaja; then
      w_estado="subida hoy ($(du -sh "$f" | cut -f1)), verificada"
      date '+%F %T' > "$DUMPS/pgvector-md/wincaja.subida"; rm -f "$f"
    else
      [ -n "$R2_ERROR" ] && problema "wincaja: $R2_ERROR"; w_estado="NO subida"
    fi
  fi
  c_estado="no toca (sólo domingos)"
  R2_ERROR=""
  if [ "$(date +%u)" = 7 ]; then
    f="$DUMPS/pgvector-md/kepler_consolidado_$HOY.dump"
    if volcar kepler_consolidado "$f" && r2_subir "$f" volcados/consolidado; then
      c_estado="subido ($(du -sh "$f" | cut -f1)), verificado"; rm -f "$f"
      # En R2 se quedan los 4 domingos más nuevos.
      rclone lsf fuera:volcados/consolidado --files-only 2>/dev/null \
        | grep -E '^kepler_consolidado_[0-9-]{10}\.dump$' | sort -r | tail -n +5 \
        | while read -r n; do rclone deletefile "fuera:volcados/consolidado/$n" 2>/dev/null; done
    else
      [ -n "$R2_ERROR" ] && problema "kepler_consolidado: $R2_ERROR"; c_estado="NO subido"
    fi
  fi
fi

nota="pgBackRest: último respaldo hace ${h_resp} h, WAL ${rezago} segmentos atrás (archivador: fallos ${arch:-?}) · volcado: hace ${h_volc:-?} h · wincaja: $w_estado · consolidado: $c_estado"
di "$nota"
if [ -n "$PROBLEMAS" ]; then
  latido_fin error "$PROBLEMAS — $nota"
  exit 1
fi
latido_fin ok "$nota"
exit 0
