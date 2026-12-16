U=$(kubectl -n prod get secret kepler-push -o jsonpath='{.data.KEPLER_PUSH_URL_01}' | base64 -d)
[ -n "$U" ] || { echo "sin URL"; exit 3; }
echo "== ANTES"; PGCONNECT_TIMEOUT=8 psql "$U" -At -F'|' -c "SELECT 'sqliov', c4 FROM md.sqliov WHERE c1='KFXA4001.01' AND c2=0 AND c3=0" -c "SELECT 'vale', c43, c42 FROM md.kdm1 WHERE c1='01' AND c2='X' AND c3='A' AND c4=37 AND c5=1 AND c6='0001208'"
echo "== ENSAYO"; PGCONNECT_TIMEOUT=8 psql "$U" -At -f /tmp/ensayo-xa40.sql 2>&1 | sed 's/^psql:[^:]*:[0-9]*: //'
F=$(PGCONNECT_TIMEOUT=8 psql "$U" -At -c "SELECT lpad((coalesce(max(c6::int),0)+1)::text,7,'0') FROM md.kdm1 WHERE c1='01' AND c2='X' AND c3='A' AND c4=40 AND c5=1 AND c6 ~ '^[0-9]+\$'")
echo "== CONTROL (otra conexión)"; PGCONNECT_TIMEOUT=8 psql "$U" -At -F'|' -c "SELECT 'sqliov', c4 FROM md.sqliov WHERE c1='KFXA4001.01' AND c2=0 AND c3=0" -c "SELECT 'vale', c43, c42 FROM md.kdm1 WHERE c1='01' AND c2='X' AND c3='A' AND c4=37 AND c5=1 AND c6='0001208'" -c "SELECT 'ordenes con liga al vale 0001208', count(*) FROM md.kdm1 WHERE c1='01' AND c2='X' AND c3='A' AND c4=40 AND c39='0001208'" -c "SELECT 'kdij con liga al vale 0001208', count(*) FROM md.kdij WHERE c4='X' AND c5='A' AND c6=40 AND c40='0001208'"
rm -f /tmp/ensayo-xa40.sql
