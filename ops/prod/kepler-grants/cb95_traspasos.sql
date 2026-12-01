-- [CB.95] La Suite escribe el traspaso entre cuentas propias (N-A-26 «Transferencia bancaria») en Kepler, servidor 00.
-- Lo que deja un N-A-26 capturado en Kepler (medido en el ODS, anexo TR §1, 2026-12-01):
--   1 INSERT kdm1 (el documento) · 2 INSERT kdc2AAMM (la póliza E: abono y cargo a la 102)
--   3 UPDATE kdc126 (el acumulado de la 102: cargo y abono del mes, los dos juegos de columnas)
--   4 el contador del folio: SELECT … FOR UPDATE y UPDATE de sqliov.c4 (KFNA2601.00), como el pago y la solicitud
-- Más la lectura de la plantilla y de lo que ya existe (kdm1).
--
-- ⛔ Dar el permiso NO enciende nada: la escritura sigue apagada por KEPLER_TRASPASO_ESCRITURA (≠ 'encendida') y por
--    KEPLER_TRASPASO_TEMPLATE_FOLIO_00. Encender va DESPUÉS del ensayo verde (ops/prod/ensayo-traspaso-kepler).
-- ⚠️ La póliza vive en UNA TABLA POR MES. El barrido del historial escribe en los meses pasados de 2026, así que el
--    permiso va sobre las 12 tablas del año que existan, más la del mes siguiente. Volver a correrlo en enero.
--
-- Correr con:
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/cb95_traspasos.sql --servidores 00
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/cb95_traspasos.sql --servidores 00 --aplicar
-- verificar: SELECT has_table_privilege('kepler_push', 'md.kdm1', 'INSERT') AND has_column_privilege('kepler_push', 'md.kdc126', 'c38', 'UPDATE') AND has_column_privilege('kepler_push', 'md.sqliov', 'c4', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdc22605', 'INSERT')

GRANT SELECT, INSERT ON md.kdm1 TO kepler_push;          -- 1: el documento (y leer la plantilla y lo que ya existe)
GRANT SELECT, UPDATE ON md.kdc126 TO kepler_push;        -- 3: el acumulado de la cuenta 102
GRANT SELECT ON md.sqliov TO kepler_push;                -- 4: el contador del folio
GRANT UPDATE (c4) ON md.sqliov TO kepler_push;           --    y sólo su siguiente folio

-- 2: las pólizas de los 12 meses del año en curso y del mes siguiente, sólo las que existan.
DO $$
DECLARE t text; m int;
BEGIN
  FOR m IN 0..12 LOOP
    t := 'kdc2' || to_char(date_trunc('year', now()) + make_interval(months => m), 'YYMM');
    IF to_regclass('md.' || t) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT, INSERT ON md.%I TO kepler_push', t);
      RAISE NOTICE 'póliza: permiso sobre md.%', t;
    ELSE
      RAISE NOTICE 'póliza: md.% todavía no existe', t;
    END IF;
  END LOOP;
END $$;
