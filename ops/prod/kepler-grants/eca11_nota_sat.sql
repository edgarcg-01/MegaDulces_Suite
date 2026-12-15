-- [ECA.11] R0 — La Suite ESCRIBE en Kepler la nota de crédito del SAT como X-D-55 («Not»), con su póliza D (forma A) y
-- sus acumulados. Plan: docs/IMPLEMENTACION/FASES/FASE_ECA_ANEXO_NOTAS_SAT_SIN_KEPLER_2026-12-04.md §8.7 y §8.15.
-- Escritor: libs/finance/src/lib/creditor-statements/kepler-nota-sink.adapter.ts (nace apagado y sin quién lo llame).
--
-- Las escrituras (medidas en la 00 sobre las 380 X-D-55 capturadas a mano desde 2026-08-01 y sus pólizas):
--   1 INSERT kdm1   — la nota (clon de una X-D-55 capturada por una persona)
--   2 INSERT kdm5   — un renglón por factura                  3 INSERT kdxe — su renglón D de cuentas por pagar
--   4 INSERT kdxf   — una aplicación por factura              5 UPDATE kdxe.c20 — el saldo de cada factura, SÓLO esa columna
--   6 UPDATE sqliov.c4 — el contador KFXD5501.NN, y sólo esa columna
--   7 INSERT kdc2AAMM — la póliza D del mes de la captura (forma A)
--   8 UPDATE kdc126 — cargos y abonos del mes, por cuenta y su mayor (122-002 → 122)
--   9 UPDATE/INSERT kdxg — el abono del acreedor en el mes del documento; sube c4 y c6. La fila NACE con el primer
--     movimiento del acreedor en la sucursal ([PGP.172]): por eso INSERT, que ningún otro archivo de aquí da.
-- Más la lectura: el acreedor (kdxd).
--
-- Casi todo ya lo dan pgp106_pago_proveedor.sql (1–5, 7, 8 y kdxg UPDATE) y pgp1224_contador_sqliov.sql (6). Este
-- archivo los repite (un GRANT repetido no cambia nada) para que el ensayo local pruebe el escritor con ESTE archivo
-- solo, y agrega lo único nuevo: INSERT sobre kdxg.
--
-- ⛔ Dar el permiso NO enciende nada: la escritura sigue apagada por KEPLER_NOTA_ESCRITURA (≠ 'encendida') y por
--    KEPLER_NOTA_TEMPLATE_FOLIO_NN (sin default en ningún servidor), y el escritor no lo llama nadie hasta R1, que
--    Edgar condicionó a ver el ensayo con ROLLBACK (2026-12-10). El ensayo SÍ lo necesita para correr completo.
-- ⚠️ El GRANT es por tabla y columna, no por tipo de documento: INSERT en kdm1/kdm5/kdxe/kdxf sirve para cualquier
--    documento. Lo único que lo acota a la X-D-55 es el código (KeplerNotaSinkAdapter).
-- ⚠️ La póliza vive en UNA TABLA POR MES (kdc2AAMM): esto da el permiso sobre la del mes en curso y la del siguiente
--    si ya existen. Hay que volver a correrlo cada mes (o cuando Kepler cree la tabla nueva).
--
-- Correr con (00 primero: es donde Cuentas por pagar captura las notas; primero revisa y no cambia nada):
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/eca11_nota_sat.sql --servidores 00
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/eca11_nota_sat.sql --servidores 00 --aplicar
-- verificar: SELECT has_table_privilege('kepler_push', 'md.kdm1', 'INSERT') AND has_table_privilege('kepler_push', 'md.kdm5', 'INSERT') AND has_table_privilege('kepler_push', 'md.kdxe', 'INSERT') AND has_column_privilege('kepler_push', 'md.kdxe', 'c20', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdxf', 'INSERT') AND has_column_privilege('kepler_push', 'md.sqliov', 'c4', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdc126', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdxg', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdxg', 'INSERT') AND has_table_privilege('kepler_push', 'md.kdxd', 'SELECT')

GRANT SELECT, INSERT ON md.kdm1, md.kdm5, md.kdxe, md.kdxf TO kepler_push;   -- 1 2 3 4: la nota, sus renglones, su CxP y sus aplicaciones
GRANT UPDATE (c20) ON md.kdxe TO kepler_push;                               -- 5: el saldo de la factura, y sólo esa columna
GRANT SELECT ON md.sqliov TO kepler_push;                                   -- leer el contador
GRANT UPDATE (c4) ON md.sqliov TO kepler_push;                              -- 6: avanzarlo, y sólo esa columna
GRANT SELECT, UPDATE ON md.kdc126 TO kepler_push;                           -- 8: acumulados de la cuenta
GRANT SELECT, INSERT, UPDATE ON md.kdxg TO kepler_push;                     -- 9: acumulado del acreedor (nace con su primer movimiento)
GRANT SELECT ON md.kdxd TO kepler_push;                                     -- el acreedor

-- 7: la póliza del mes en curso y la del siguiente (kdc2AAMM), sólo si existen. La del mes ANTERIOR, sólo lectura: en
--    los primeros días del mes el escritor toma de ahí el renglón base de la forma A si el mes nuevo no tiene notas.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['kdc2' || to_char(now(), 'YYMM'), 'kdc2' || to_char(now() + interval '1 month', 'YYMM')] LOOP
    IF to_regclass('md.' || t) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT, INSERT ON md.%I TO kepler_push', t);
      RAISE NOTICE 'póliza: permiso sobre md.%', t;
    ELSE
      RAISE NOTICE 'póliza: md.% todavía no existe (se crea al primer movimiento del mes)', t;
    END IF;
  END LOOP;
  t := 'kdc2' || to_char(now() - interval '1 month', 'YYMM');
  IF to_regclass('md.' || t) IS NOT NULL THEN
    EXECUTE format('GRANT SELECT ON md.%I TO kepler_push', t);
    RAISE NOTICE 'póliza: lectura de md.% (el renglón base del mes anterior)', t;
  END IF;
END $$;
