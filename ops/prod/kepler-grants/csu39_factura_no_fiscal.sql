-- [CSU.39] La Suite convierte en Kepler el ticket de contado que ninguna factura cubrió: la factura no fiscal UD1201,
-- clonada del ticket, con la fecha del ticket y su póliza (ADR-129, anexo TF de CSU). La huella medida con fotos
-- antes/después de 3 conversiones y 1 baja hechas en Kepler (FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md §3):
--   1 sqliov.c4 (el folio, ya dado por pgp1224_contador_sqliov.sql) · 2 INSERT kdm1 (la factura) · 3 INSERT kdm2 × N
--   4 UPDATE kdm1 (c42, c43) del ticket — ya dado por gp120e_estatus_pedido.sql · 5 UPDATE kdm2.c24 del ticket
--   6 INSERT kdc2AAMM (la póliza de diario del MES DEL TICKET, que puede ser un mes pasado del año) · 7 UPDATE kdc126
-- Más la lectura que necesita el escritor: catálogo (kdmm), cliente (kdud), costo estándar del producto (kdii.c77, CSU.36:
-- es lo que Kepler escribe en kdm2.c50). kdii ya lo da pq22_orden_compra.sql, pero en la 03 se midió «permiso denegado a
-- la tabla kdii» (RQ-2026-02443): se repite aquí para que este escritor no dependa de otro archivo.
--
-- ⛔ Dar el permiso NO enciende nada: la escritura sigue apagada por KEPLER_FACTURA_NO_FISCAL_ESCRITURA (≠ 'encendida'),
--    por el renglón 'factura_no_fiscal' de commercial.kepler_push_switch y por la clave de permiso de la pantalla (D7).
-- ⚠️ Las pólizas: a diferencia del pago (mes en curso y siguiente), una conversión escribe en el mes del ticket. Se da
--    el permiso sobre los 12 meses del AÑO EN CURSO que existan (kdc126 es el acumulado del año: el escritor rechaza
--    tickets de otro año).
-- Idempotente: un GRANT repetido no cambia nada. Lo corre el PM (pide la contraseña de superusuario).
-- Primero en la 03 (la v1: 2,317 de los 2,332 convertibles; sus pólizas usan 401-001 en 80 de 80):
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/csu39_factura_no_fiscal.sql --servidores 03
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/csu39_factura_no_fiscal.sql --servidores 03 --aplicar
-- ⛔ [CSU.40] La comprobación mide lo que ESTE archivo cambia: la apertura del corte (kdpv_folio_caja, CSU.44) y la póliza de
--    CADA mes del año que exista. Hasta el 2026-12-06 sólo preguntaba por permisos que otros carriles ya habían dado: en la 03
--    daba «ya estaba, no se toca» con kdpv_folio_caja sin permiso y 10 de 12 tablas de pólizas sin INSERT, y --aplicar no aplicaba nada.
-- verificar: SELECT has_table_privilege('kepler_push', 'md.kdm1', 'INSERT') AND has_table_privilege('kepler_push', 'md.kdm2', 'INSERT') AND has_column_privilege('kepler_push', 'md.kdm1', 'c43', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdm2', 'c24', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdc126', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdii', 'SELECT') AND has_table_privilege('kepler_push', 'md.kdud', 'SELECT') AND has_column_privilege('kepler_push', 'md.kdm2', 'c13', 'UPDATE') = false AND has_column_privilege('kepler_push', 'md.kdpv_folio_caja', 'c10', 'SELECT') AND has_column_privilege('kepler_push', 'md.kdue', 'c29', 'SELECT') AND NOT EXISTS (SELECT 1 FROM generate_series(1, 12) m WHERE has_table_privilege('kepler_push', to_regclass('md.kdc2' || to_char(now(), 'YY') || lpad(m::text, 2, '0'))::oid, 'INSERT') IS FALSE)

GRANT SELECT, INSERT ON md.kdm1, md.kdm2 TO kepler_push;                   -- 2 3: la factura y sus renglones
GRANT UPDATE (c42, c43) ON md.kdm1 TO kepler_push;                         -- 4: cerrar el ticket (saldo y estado)
GRANT UPDATE (c24) ON md.kdm2 TO kepler_push;                              -- 5: lo pendiente de facturar, y sólo esa columna
GRANT SELECT, UPDATE ON md.kdc126 TO kepler_push;                          -- 7: acumulados de la cuenta por mes
GRANT SELECT ON md.kdmm, md.kdud, md.kdii TO kepler_push;                  -- catálogo, cliente CONTADO, costo estándar (c77)
-- [CSU.44] El escritor sólo lee la apertura cerrada y la referencia del corte.
GRANT SELECT (c1, c2, c3, c4, c5, c10) ON md.kdpv_folio_caja TO kepler_push;
GRANT SELECT (c1, c2, c4, c5, c6, c7, c16, c29) ON md.kdue TO kepler_push;
GRANT SELECT ON md.sqliov TO kepler_push;                                  -- 1: el contador (su UPDATE (c4) lo da pgp1224)
GRANT UPDATE (c4) ON md.sqliov TO kepler_push;

-- 6: la póliza de cada mes del año en curso (kdc2AAMM), sólo si existe.
DO $$
DECLARE t text; m int;
BEGIN
  FOR m IN 1..12 LOOP
    t := 'kdc2' || to_char(now(), 'YY') || lpad(m::text, 2, '0');
    IF to_regclass('md.' || t) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT, INSERT ON md.%I TO kepler_push', t);
      RAISE NOTICE 'póliza: permiso sobre md.%', t;
    ELSE
      RAISE NOTICE 'póliza: md.% no existe (se crea al primer movimiento del mes)', t;
    END IF;
  END LOOP;
END $$;
