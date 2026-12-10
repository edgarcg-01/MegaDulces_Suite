-- [CB.103.7] La Suite corrige en Kepler el corte cobrado de más: mueve lo que sobra de una aplicación del cobro de la
-- tienda (U-A-5) a otra aplicación del MISMO cobro, la de la caja del mismo día que quedó debiendo. Va en las
-- sucursales con terminal (01–08). Lo que toca, y nada más (medido en el ODS el 2026-12-09 sobre los cobros 0000553 y
-- 0000560 de la 06: cada aplicación de kdm5 tiene su abono 115 en la póliza, renglón c10 = kdm5.c7, mismo importe):
--   1 UPDATE kdm5: c12 y c13 de las dos aplicaciones (−X en el corte de más, +X en la caja destino)
--   2 UPDATE kdc2AAMM: c5 y c9 de sus dos abonos 115 (−X y +X)
-- El total del cobro (kdm1), su cartera (kdue), el cargo a la 102 y kdc126 NO se mueven: los dos abonos son de la 115.
--
-- Lo que el carril YA tiene (cb1035, aplicado el 2026-12-09 en 01, 03, 05, 06, 07 y 08): SELECT y DELETE sobre kdm5 y
-- sobre la póliza del mes en curso y el anterior; UPDATE de kdm1 en sus columnas. Lo que le FALTA, y agrega este archivo:
--   GRANT UPDATE (c12, c13) ON md.kdm5     — y sólo esas dos columnas; el FOR UPDATE del adaptador lo pide también
--   GRANT UPDATE (c5, c9) ON md.kdc2AAMM   — y sólo esas dos columnas
--
-- ⛔ Esto deja a kepler_push CAMBIAR el importe de una aplicación que tecleó una persona. Lo acota el adaptador
--    (KeplerCobroSinkAdapter.reasignarCorteDeMas): un U-A-5 de la tienda, vivo, con candado; las dos aplicaciones
--    tienen que ser exactamente las planeadas; la póliza tiene que cuadrar antes y después; si un saldo se mueve
--    distinto de lo esperado, deshace todo. Lo decide Edgar.
-- ⛔ Dar el permiso NO enciende nada: sigue apagado por KEPLER_COBRO_TERMINAL_REASIGNAR_<NN> (≠ 'encendida').
--    Encender va DESPUÉS del ensayo con ROLLBACK (ops/prod/ensayo-cobro-terminal-kepler, ensayo-reasignar.ts).
-- ⚠️ La póliza vive en UNA TABLA POR MES: se da sobre la del mes en curso y la del anterior, sólo si existen, y hay que
--    volver a correrlo cada mes, igual que cb1035.
--
-- Correr (runbook KEPLER_PUSH_DESPLIEGUE.md §14: desde md como `postgres`; la contraseña la teclea una persona):
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/cb1037_reasignar_corte_de_mas.sql --servidores 01,02,03,05,06,07,08
--   … --aplicar
-- verificar: SELECT has_column_privilege('kepler_push', 'md.kdm5', 'c12', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdm5', 'c13', 'UPDATE') AND NOT has_column_privilege('kepler_push', 'md.kdm5', 'c11', 'UPDATE')

-- 1: las aplicaciones a los cortes, y SÓLO el importe.
GRANT UPDATE (c12, c13) ON md.kdm5 TO kepler_push;

-- 2: los abonos de la póliza del mes en curso y la del anterior (kdc2AAMM), sólo si existen, y SÓLO el importe.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['kdc2' || to_char(now(), 'YYMM'), 'kdc2' || to_char(now() - interval '1 month', 'YYMM')] LOOP
    IF to_regclass('md.' || t) IS NOT NULL THEN
      EXECUTE format('GRANT UPDATE (c5, c9) ON md.%I TO kepler_push', t);
      RAISE NOTICE 'póliza: permiso de cambiar el importe sobre md.%', t;
    ELSE
      RAISE NOTICE 'póliza: md.% no existe', t;
    END IF;
  END LOOP;
END $$;
