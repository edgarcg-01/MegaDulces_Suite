U=$(kubectl -n prod get secret kepler-push -o jsonpath='{.data.KEPLER_PUSH_URL_01}' | base64 -d)
[ -n "$U" ] || { echo "sin URL"; exit 3; }
VALE="c1='01' AND c2='X' AND c3='A' AND c4=37 AND c5=1 AND c6='0001208'"
FOTO() {
  PGCONNECT_TIMEOUT=8 psql "$U" -At -F'|' \
    -c "SELECT 'sqliov', c4 FROM md.sqliov WHERE c1='KFXA4001.01' AND c2=0 AND c3=0" \
    -c "SELECT 'vale', c43, c42 FROM md.kdm1 WHERE $VALE" \
    -c "SELECT 'kdil', c3, c4, c8, c9, c6::date FROM md.kdil WHERE c3 IN (SELECT c8 FROM md.kdm2 WHERE $VALE) ORDER BY c3" \
    -c "SELECT 'kdik', c2, c5, c8, round(c16::numeric,4), c14::date FROM md.kdik WHERE c2 IN (SELECT c8 FROM md.kdm2 WHERE $VALE) ORDER BY c2"
}
echo "== ANTES"; FOTO
echo "== ENSAYO"; PGCONNECT_TIMEOUT=8 psql "$U" -At -f /tmp/ensayo-xa40.sql 2>&1 | sed 's/^psql:[^:]*:[0-9]*: //'
echo "== CONTROL (otra conexión: tiene que ser igual a ANTES)"; FOTO
PGCONNECT_TIMEOUT=8 psql "$U" -At -F'|' \
  -c "SELECT 'ordenes con liga al vale', count(*) FROM md.kdm1 WHERE c1='01' AND c2='X' AND c3='A' AND c4=40 AND c39='0001208'" \
  -c "SELECT 'kdij con liga al vale', count(*) FROM md.kdij WHERE c4='X' AND c5='A' AND c6=40 AND c40='0001208'"
rm -f /tmp/ensayo-xa40.sql
