-- [PGP.267] El año nuevo de Kepler — los permisos de la Suite sobre las tablas que Kepler estrena cada enero.
--
-- Kepler guarda los acumulados en una tabla POR AÑO (kdc1AA por cuenta, kdcnAA por centro de costo) y las pólizas en una
-- POR MES (kdc2AAMM). Medido el 2026-12-30 en los Kepler vivos (sólo lectura, 8 de 9; la 04 no respondió): ninguna de 2027
-- existía todavía, y kepler_push NO recibe permisos por omisión en las tablas nuevas. Sin este archivo, desde el 1 de enero
-- la Suite contesta «no tiene permiso en el periodo nuevo» y no escribe nada.
--
-- Da EXACTAMENTE lo que kepler_push ya tenía en las de 2026 para escribir:
--   kdc1AA   SELECT, UPDATE           (pagos, gastos, notas, traspasos, cobros, facturas no fiscales, tickets de preventa)
--   kdcnAA   SELECT, INSERT, UPDATE   (gastos: la celda nueva se inserta)
--   kdc2AAMM SELECT, INSERT           (la póliza de cada mes del año que ya exista)
-- Lo que piden las cancelaciones (DELETE y UPDATE de columnas en la póliza) lo siguen dando cada mes cb1035, cb1037 y
-- pgp265: ésos ya sacan el mes del reloj. Que nombren kdc126 o kdcn26 no estorba: repiten el permiso del año viejo.
--
-- ⛔⛔ ORDEN, y no es negociable: PRIMERO el código de [PGP.267] sirviendo en prod (/api/health), DESPUÉS este archivo. Con el
--    código anterior, que llevaba kdc126 y kdcn26 fijos, dar permiso sobre la póliza de enero hace que la Suite sume enero
--    de 2027 en los acumulados de 2026, SIN ERROR. Sin el permiso, Kepler sólo la rechaza.
--    Vale igual para cb62, cb95, csu39, eca11, mcp40, pgp106, pgp123 y pgp265: también abren la póliza de enero.
-- ⚠️ La tabla del año la crea KEPLER, no nosotros. Si kdc1AA no existe, el archivo falla y no deja nada: se vuelve a correr
--    cuando Kepler abra el año. Cuándo la crea (al cambiar la fecha o con el primer movimiento) NO ESTÁ MEDIDO.
-- ⚠️ El año sale del reloj MÁS un mes, para poder correrlo también en diciembre si Kepler abre el año antes.
--
-- Correr (runbook KEPLER_PUSH_DESPLIEGUE.md §14: desde md como `postgres`; la contraseña la teclea una persona):
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/pgp267_periodo_nuevo.sql             ← revisa los 9, no cambia nada
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/pgp267_periodo_nuevo.sql --aplicar   ← lo corre (--servidores 05 para uno)
-- verificar: SELECT coalesce(has_table_privilege('kepler_push', to_regclass('md.kdc1' || to_char(now() + interval '1 month', 'YY'))::oid, 'UPDATE'), false) AND coalesce(has_table_privilege('kepler_push', to_regclass('md.kdcn' || to_char(now() + interval '1 month', 'YY'))::oid, 'INSERT'), true)

DO $$
DECLARE aa text := to_char(now() + interval '1 month', 'YY'); t text; m int;
BEGIN
  IF to_regclass('md.kdc1' || aa) IS NULL THEN
    RAISE EXCEPTION 'Kepler todavía no abre el año: no existe md.kdc1%. No se dio ningún permiso; vuelve a correrlo cuando exista.', aa;
  END IF;
  EXECUTE format('GRANT SELECT, UPDATE ON md.%I TO kepler_push', 'kdc1' || aa);
  RAISE NOTICE 'acumulado por cuenta: permiso sobre md.kdc1%', aa;

  IF to_regclass('md.kdcn' || aa) IS NOT NULL THEN
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON md.%I TO kepler_push', 'kdcn' || aa);
    RAISE NOTICE 'centros de costo: permiso sobre md.kdcn%', aa;
  ELSE
    RAISE WARNING 'centros de costo: md.kdcn% todavía no existe. Los gastos siguen sin escribirse: vuelve a correr este archivo cuando exista.', aa;
  END IF;

  FOR m IN 1..12 LOOP
    t := 'kdc2' || aa || lpad(m::text, 2, '0');
    IF to_regclass('md.' || t) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT, INSERT ON md.%I TO kepler_push', t);
      RAISE NOTICE 'póliza: permiso sobre md.%', t;
    END IF;
  END LOOP;
END $$;
