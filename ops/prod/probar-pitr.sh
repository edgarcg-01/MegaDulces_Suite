#!/bin/sh
# ─────────────────────────────────────────────────────────────────────────────
# [VL.9.11] EL ENSAYO DE RECUPERACIÓN — porque un respaldo que nunca se restauró
# es una hipótesis.
#
#   sh ~/ops/prod/probar-pitr.sh
#
# Prueba que pgBackRest puede devolver la base a UN MOMENTO ELEGIDO, no sólo que
# `pgbackrest info` diga `status: ok`. Ese `ok` sólo afirma que el repositorio es
# coherente consigo mismo; no dice nada sobre si de ahí sale una base que arranca.
#
# ── CÓMO PRUEBA DE VERDAD ───────────────────────────────────────────────────
# No alcanza con restaurar y ver que Postgres levante: eso lo lograría un respaldo
# que se quedó a mitad. El ensayo escribe DOS marcas con un instante en medio:
#
#     marca A  ──►  T_objetivo  ──►  marca B
#
# y restaura a `T_objetivo`. La recuperación es correcta **sólo si A está y B NO**.
# Si aparecen las dos, el punto en el tiempo no se respetó; si no aparece ninguna,
# no se recuperó nada. Un solo resultado de los tres pasa.
#
# ⛔ NO TOCA `pg-prod`. Restaura a un directorio aparte y levanta un Postgres
# temporal en el puerto 5436. La copia que sirve a la app sigue intacta.
#
# ⚠️ El clúster temporal arranca con `archive_mode=off`. Sin eso empujaría WAL de
# una línea de tiempo nueva al MISMO repositorio y lo ensuciaría — el ensayo
# contaminaría justo lo que vino a verificar.
#
# `[OPS.DOCK.4]` (2026-12-12): ya no usa Docker. Cada `docker run` es un pod de un
# solo uso (`correr-pod.sh`) y el Postgres temporal es un pod en `prod` que se
# consulta con `kubectl exec`, sin puerto publicado. Y usa las imágenes que
# `backup` y `pg-prod` corren AHORA, no `trade-prod-backup:latest` ni
# `trade-prod-pg:latest`, que eran las que Docker guardó la última vez que construyó.
# ─────────────────────────────────────────────────────────────────────────────
set -u

export KUBECONFIG="${KUBECONFIG:-/etc/rancher/k3s/k3s.yaml}"
k()   { k3s kubectl -n prod "$@"; }
POD="$HOME/ops/prod/correr-pod.sh"

DESTINO=/home/superoot/pitr-test
CONT=pitr-test
MARCA=analytics.pitr_probe
fallas=0

di()  { echo "[$(date '+%F %T %Z')] $*"; }
mal() { echo "   ✗ $*"; fallas=$((fallas+1)); }
ok()  { echo "   ✓ $*"; }

# ⛔ AL FALLAR NO SE BORRA NADA. La primera corrida de este ensayo se llevo por delante el
# directorio restaurado y el log de pgbackrest justo cuando habia algo que mirar -- un
# ensayo que destruye su propia evidencia obliga a repetir el fallo para poder verlo.
conservar() {
  di "la evidencia queda para diagnosticar:"
  echo "     directorio restaurado : $DESTINO"
  echo "     log del pod           : k3s kubectl -n prod logs $CONT"
  echo "     log de pgbackrest     : /home/superoot/pgbackrest-log/"
  echo "     para limpiar a mano   : k3s kubectl -n prod delete pod $CONT && sh $POD -u 0 -v /home/superoot:/h --entrypoint sh @backup -c 'rm -rf /h/$(basename $DESTINO)'"
  sh "$HOME/ops/prod/pgprod.sh" -q -c "DROP TABLE IF EXISTS $MARCA" >/dev/null 2>&1
}

limpiar() {
  k delete pod "$CONT" --ignore-not-found --wait=true >/dev/null 2>&1
  sh "$POD" -u 0 -v /home/superoot:/h --entrypoint sh @backup -c "rm -rf /h/$(basename $DESTINO)" >/dev/null 2>&1
  sh "$HOME/ops/prod/pgprod.sh" -q -c "DROP TABLE IF EXISTS $MARCA" >/dev/null 2>&1
}
trap 'di "interrumpido — limpiando"; limpiar; exit 130' INT TERM

di "── 0. espacio (la base son ~20 GB) ──"
libres=$(df -BG / | awk 'NR==2{gsub("G","",$4); print $4}')
echo "   $libres GB libres"
[ "$libres" -ge 40 ] || { di "FALLO: hacen falta 40 GB y hay $libres"; exit 1; }

limpiar

di "── 1. marca A, instante objetivo, marca B ──"
sh "$HOME/ops/prod/pgprod.sh" -q -c \
  "CREATE TABLE IF NOT EXISTS $MARCA (marca text primary key, cuando timestamptz default now())" || {
    di "FALLO: no se pudo crear la tabla de marcas"; exit 1; }
sh "$HOME/ops/prod/pgprod.sh" -q -c "INSERT INTO $MARCA (marca) VALUES ('A')"
# El objetivo se toma del RELOJ DE LA BASE, no del host: si difieren, la recuperación
# apuntaría a un instante que no existe en su línea de tiempo.
OBJ=$(sh "$HOME/ops/prod/pgprod.sh" -At -c "SELECT now()")
sleep 2
sh "$HOME/ops/prod/pgprod.sh" -q -c "INSERT INTO $MARCA (marca) VALUES ('B')"
# ⚠️ Forzar el cambio de segmento: con `archive_timeout=300` el WAL que contiene estas
# marcas puede tardar hasta 5 minutos en archivarse, y lo que no se archivó no se recupera.
sh "$HOME/ops/prod/pgprod.sh" -q -c "SELECT pg_switch_wal()" >/dev/null
echo "   objetivo: $OBJ   (A antes, B después)"
sleep 3

# ⛔ LA RUTA DE LA RESTAURACIÓN TIENE QUE SER LA MISMA QUE LA DE ARRANQUE. pgBackRest
# escribe el `--pg1-path` que se le pasa acá DENTRO del `restore_command` que deja en
# `postgresql.auto.conf`. Medido el 2026-09-22: restaurando en `/restore` y arrancando en
# `/var/lib/postgresql/18/docker`, la recuperación moría con
#     archive-get ERROR [073]: unable to chdir() to '/restore'
# y Postgres lo reportaba como «could not locate required checkpoint record» — un mensaje
# que no nombra ni la ruta ni pgBackRest. Un clúster restaurado en una ruta temporal NO
# puede recuperar en ninguna otra.
di "── 2. restaurando a ese instante, en $DESTINO ──"
mkdir -p "$DESTINO"
sh "$POD" -u 0 -v "$DESTINO":/d --entrypoint sh @backup -c 'chown 999:1000 /d && chmod 0700 /d'
t0=$(date +%s)
sh "$POD" -u 999 --sin-apparmor \
  -v /home/superoot/pgbackrest:/var/lib/pgbackrest \
  -v /home/superoot/pgbackrest-log:/var/log/pgbackrest \
  -v "$DESTINO":/var/lib/postgresql/18/docker \
  --entrypoint pgbackrest @backup \
    --stanza=prod --pg1-path=/var/lib/postgresql/18/docker --type=time --target="$OBJ" \
    --target-action=promote --log-level-console=warn restore
rc=$?
di "   pg_restore de pgBackRest: código $rc en $(( $(date +%s) - t0 ))s"
[ "$rc" = 0 ] || { mal "la restauración falló"; conservar; exit 1; }

di "── 3. levantando un Postgres temporal (pod $CONT) ──"
# ⛔ CON LOS MISMOS PARÁMETROS DE RECURSOS QUE EL ORIGINAL, Y SE LEEN DE `pg-prod` EN VEZ DE
# ESCRIBIRLOS A MANO. Postgres se NIEGA a recuperar si el clúster restaurado declara menos
# recursos que el primario: medido el 2026-09-22,
#     FATAL: recovery aborted because of insufficient parameter settings
#     DETAIL: max_connections = 100 is a lower setting than on the primary server (200)
# Son cinco parámetros y basta que UNO quede corto. Copiarlos a mano acá los dejaría
# desincronizados el día que alguien cambie el compose — por eso se consultan.
# ⚠️ Esto no es una rareza del ensayo: es lo que va a pasar en una recuperación DE VERDAD si
# se restaura sobre una máquina configurada más chica.
PARAMS=""
for p in max_connections max_worker_processes max_wal_senders max_prepared_transactions max_locks_per_transaction; do
  v=$(sh "$HOME/ops/prod/pgprod.sh" -At -c "SELECT setting FROM pg_settings WHERE name = '$p'" 2>/dev/null)
  [ -n "$v" ] && PARAMS="$PARAMS -c $p=$v"
done
echo "   parámetros heredados de pg-prod:$PARAMS"

# shellcheck disable=SC2086
# ⛔ `-u 999 --sin-apparmor`, igual que `pg-prod`: con el kernel de `md`, AppArmor cuelga a `gosu`
# (GOTCHAS §99) y el Postgres temporal se quedaría mudo hasta vencer la espera.
sh "$POD" --fondo --nombre "$CONT" -u 999 --sin-apparmor \
  -v "$DESTINO":/var/lib/postgresql/18/docker \
  -v /home/superoot/pgbackrest:/var/lib/pgbackrest \
  -v /home/superoot/pgbackrest-log:/var/log/pgbackrest \
  -e PGDATA=/var/lib/postgresql/18/docker \
  @pg-prod \
  postgres -c archive_mode=off -c hot_standby=on $PARAMS >/dev/null || { mal "no arrancó el pod"; conservar; exit 1; }

# Esperar a que termine la recuperación. Se consulta al propio Postgres en vez de dormir
# un tiempo fijo: cuánto tarda depende de cuánto WAL haya que reproducir.
listo=0
i=0
while [ "$i" -lt 60 ]; do
  if k exec "$CONT" -- pg_isready -U postgres -q 2>/dev/null; then listo=1; break; fi
  i=$((i+1)); sleep 5
done
[ "$listo" = 1 ] || { mal "el clúster restaurado no llegó a aceptar conexiones en 5 min"; k logs "$CONT" 2>&1 | tail -20; conservar; exit 1; }
ok "el clúster restaurado acepta conexiones"

di "── 4. EL VEREDICTO: ¿A sí y B no? ──"
hayA=$(k exec "$CONT" -- psql -U postgres -d railway -At -c "SELECT count(*) FROM $MARCA WHERE marca='A'" 2>/dev/null)
hayB=$(k exec "$CONT" -- psql -U postgres -d railway -At -c "SELECT count(*) FROM $MARCA WHERE marca='B'" 2>/dev/null)
echo "   marca A: ${hayA:-?}   ·   marca B: ${hayB:-?}"
if [ "${hayA:-0}" = 1 ] && [ "${hayB:-0}" = 0 ]; then
  ok "recuperación a un punto en el tiempo CORRECTA: quedó lo de antes del objetivo y nada de después"
else
  mal "el punto en el tiempo NO se respetó (A=${hayA:-?}, B=${hayB:-?}) — con A=1 y B=1 recuperó de más; con A=0 no recuperó nada"
fi

# Y que la base restaurada sea una base de verdad, no un esqueleto que arranca.
t=$(k exec "$CONT" -- psql -U postgres -d railway -At -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='kepler_ods' AND c.relkind IN ('r','p')" 2>/dev/null)
[ "${t:-0}" -ge 200 ] && ok "y trae datos: $t tablas en kepler_ods" || mal "sólo ${t:-?} tablas en kepler_ods — restauró algo incompleto"

di "── 5. limpiando ──"
limpiar
sh "$HOME/ops/prod/pgprod.sh" -At -c "SELECT 'pg-prod sigue sirviendo: '||count(*)||' tablas en kepler_ods' FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='kepler_ods' AND c.relkind IN ('r','p')" 2>/dev/null | sed 's/^/   /'

echo
if [ "$fallas" = 0 ]; then
  echo "   ✅ ENSAYO SUPERADO — el respaldo deja de ser una hipótesis."
  exit 0
fi
echo "   ❌ $fallas falla(s) — el respaldo NO está probado."
exit 1
