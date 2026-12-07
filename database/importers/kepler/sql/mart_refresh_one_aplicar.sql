-- `[OPS.IO.3]` Aplica `mart_refresh_one.sql` en el consolidado y lo deja SÓLO si se verifica contra
-- una sucursal real (`mart_refresh_one_verificar.sql`, en la misma transacción: si no cuadra, la
-- función anterior se queda). No pide credenciales: `_refresh_one` conecta por nombre de servidor
-- (`srv_cons_<db>`, [CANON.5.11]) y la credencial ya vive en su USER MAPPING.
--
-- ── CÓMO SE CORRE (en md; base `kepler_consolidado` del pod `pgvector-md`) ───────────────────
-- Desde la raíz del repo, en una máquina con llave a md. No hace falta esperar a que termine el
-- horario hábil: es una función y el refresco de una sucursal (segundos), no una escritura pesada.
--   for f in mart_refresh_one.sql mart_refresh_one_verificar.sql mart_refresh_one_aplicar.sql; do
--     ssh superoot@192.168.0.222 "export KUBECONFIG=/etc/rancher/k3s/k3s.yaml; k3s kubectl -n prod exec -i deploy/pgvector-md -- sh -c 'mkdir -p /tmp/opsio3 && cat > /tmp/opsio3/$f'" \
--       < database/importers/kepler/sql/$f
--   done
--   ssh superoot@192.168.0.222 "export KUBECONFIG=/etc/rancher/k3s/k3s.yaml; k3s kubectl -n prod exec deploy/pgvector-md -- sh -c 'cd /tmp/opsio3 && psql -U postgres -d kepler_consolidado -X -f mart_refresh_one_aplicar.sql'"
-- Debe terminar en COMMIT con «cuadra». El respaldo de la definición anterior queda en
-- /tmp/opsio3/refresh_one.antes.sql dentro del pod (no lleva contraseña: la versión anterior ya
-- conectaba por servidor); para revertir: psql … -f refresh_one.antes.sql.
--
-- ── CÓMO SE MIDE DESPUÉS (regla 15) ──────────────────────────────────────────────────────────
-- Antes (2026-12-07): `n_tup_ins` de `mart.ventas` subía ~39 M por día (275.8 M en 7 días) y el
-- latido `consolidado_refresh` reportaba ~55 mil filas por corrida. Después: la misma
-- `pg_stat_user_tables` a 24 h y el `rows` del latido; se espera del orden de las ventas del día de
-- las sucursales que cambiaron (cientos a pocos miles por corrida), y el WAL diario de `pgvector-md`
-- debe bajar en la misma proporción.

\set ON_ERROR_STOP on

\echo '== 0. respaldo de la definición actual -> refresh_one.antes.sql'
\pset tuples_only on
\pset format unaligned
\o refresh_one.antes.sql
SELECT pg_get_functiondef('mart._refresh_one(text,integer)'::regprocedure) || ';';
\o
\pset tuples_only off
\pset format aligned

BEGIN;
\echo '== 1. mart._refresh_one por día'
\ir mart_refresh_one.sql
\echo '== 2. verificación fila por fila contra una sucursal real (si no cuadra, ERROR y no se aplica)'
\ir mart_refresh_one_verificar.sql
COMMIT;
\echo '== listo: mart._refresh_one reescribe sólo los días que cambiaron'
