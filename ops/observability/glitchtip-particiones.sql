-- ═══ GlitchTip: las particiones diarias que faltan  [OPS.AA.3] (2026-12-08) ═══
--
-- GlitchTip parte por DÍA (rango de UUIDv7) `issue_events_issueevent`, `logs_logevent` y
-- `performance_spanstaging`, y crea las particiones con su mantenimiento nocturno (05:00 UTC,
-- `glitchtip.tasks.perform_maintenance` → `maintain_partitions`), que corre por la cola de Valkey.
-- Si GlitchTip estuvo caído más días de los que deja hechos por adelantado, el evento de hoy no tiene
-- partición y se PIERDE: el worker dice `no partition of relation "issue_events_issueevent" found for row`
-- y la API recibió un 200. Pasó el 2026-12-08, tras 8 días caído.
--
-- Este archivo hace lo mismo que `glitchtip/partition_manager.py`: `CREATE TABLE IF NOT EXISTS`, nombre
-- `<tabla>_YYYYMMDD`, límites UUIDv7 de la medianoche UTC con los bits aleatorios en cero, y la
-- sub-partición HASH con la misma llave y módulo que la última que existe. Es idempotente, y el
-- mantenimiento de GlitchTip encuentra hechas las que cree (mismo nombre, mismos límites).
-- ⛔ No es `./manage.py maintain_partitions` porque en este repo no se invoca Python (regla 4).
--
-- Uso (desde md):
--   k3s kubectl -n obs exec -i deploy/gt-postgres -- psql -U glitchtip -d glitchtip < ops/observability/glitchtip-particiones.sql
\set ON_ERROR_STOP 1
SET lock_timeout = '10s';
BEGIN;
DO $$
DECLARE
  t text; ultima text; d date; nombre text; desde text; hasta text; llave text; modulo int; i int;
  ms text; creadas int := 0;
BEGIN
  FOREACH t IN ARRAY ARRAY['issue_events_issueevent', 'logs_logevent', 'performance_spanstaging'] LOOP
    SELECT c.relname INTO ultima
      FROM pg_inherits h JOIN pg_class c ON c.oid = h.inhrelid
     WHERE h.inhparent = t::regclass AND c.relname ~ ('^' || t || '_[0-9]{8}$')
     ORDER BY c.relname DESC LIMIT 1;
    IF ultima IS NULL THEN RAISE EXCEPTION '%: no tiene ninguna partición diaria de la cual copiar', t; END IF;
    llave := pg_get_partkeydef(ultima::regclass);                       -- p.ej. HASH (organization_id)
    SELECT count(*) INTO modulo FROM pg_inherits WHERE inhparent = ultima::regclass;
    IF llave !~ '^HASH \(' OR modulo < 1 THEN
      RAISE EXCEPTION '%: llave «%» con % hijas, no es lo que este archivo sabe copiar', ultima, llave, modulo;
    END IF;
    FOR d IN SELECT generate_series(to_date(right(ultima, 8), 'YYYYMMDD') + 1, current_date + 7, interval '1 day')::date LOOP
      nombre := t || '_' || to_char(d, 'YYYYMMDD');
      ms := lpad(to_hex((extract(epoch FROM d::timestamp AT TIME ZONE 'UTC') * 1000)::bigint), 12, '0');
      desde := substr(ms, 1, 8) || '-' || substr(ms, 9, 4) || '-7000-8000-000000000000';
      ms := lpad(to_hex((extract(epoch FROM (d + 1)::timestamp AT TIME ZONE 'UTC') * 1000)::bigint), 12, '0');
      hasta := substr(ms, 1, 8) || '-' || substr(ms, 9, 4) || '-7000-8000-000000000000';
      EXECUTE format('CREATE TABLE IF NOT EXISTS %I PARTITION OF %I FOR VALUES FROM (%L) TO (%L) PARTITION BY %s',
                     nombre, t, desde, hasta, llave);
      FOR i IN 0 .. modulo - 1 LOOP
        EXECUTE format('CREATE TABLE IF NOT EXISTS %I PARTITION OF %I FOR VALUES WITH (MODULUS %s, REMAINDER %s)',
                       nombre || '_h' || i, nombre, modulo, i);
      END LOOP;
      creadas := creadas + 1;
    END LOOP;
    RAISE NOTICE '%: copiada de %, % días nuevos hasta %', t, ultima, creadas, current_date + 7;
    creadas := 0;
  END LOOP;
END $$;
COMMIT;
-- Control: ¿hoy tiene dónde caer?
SELECT t AS tabla, EXISTS (SELECT 1 FROM pg_class WHERE relname = t || '_' || to_char(current_date, 'YYYYMMDD')) AS hoy_tiene_particion
  FROM unnest(ARRAY['issue_events_issueevent', 'logs_logevent', 'performance_spanstaging']) AS t;
