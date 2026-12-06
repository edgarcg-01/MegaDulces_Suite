-- [MCP.40] La Suite escribe en Kepler el ticket de caja (U-D-10) del pedido de preventa ya revisado y su factura no fiscal
-- (UD1201), en UNA transacción (anexo TK de MCP, ADR-132). La huella, medida en la prueba en vivo del 2026-12-05 en la caja 4
-- de la 01 (FASE_MCP_ANEXO_TK_TICKET_EN_KEPLER_2026-12-05.md §3.1b):
--   1 sqliov.c4 (el folio del ticket y el de la factura) · 2 INSERT kdm1 (el ticket y la factura) · 3 INSERT kdm2 × renglón
--   4 INSERT kdij × renglón (el kárdex) · 5 INSERT kdue (la cartera del ticket) · 6 UPDATE kdil (c9, c7) y kdik (c6, c9) × producto
--   7 UPDATE kdpv_folio_caja.c49 (la venta acumulada de la apertura) · 8 UPDATE kdm1 (c42, c43) y kdm2.c24 (la factura cierra el ticket)
--   9 INSERT kdc2AAMM (la póliza de diario del mes) · 10 UPDATE kdc126 (acumulados de la cuenta por mes)
-- Más lo que el escritor LEE: el catálogo (kdmm), el cliente (kdud), las fichas (kdii) y las pólizas de los dos meses
-- anteriores (la cuenta de ventas del cliente sale de sus facturas previas, D11).
--
-- ⛔ Dar el permiso NO enciende nada: la escritura sigue apagada por KEPLER_TICKET_PREVENTA_ESCRITURA (≠ 'encendida'), por el
--    renglón 'ticket_preventa' de commercial.kepler_push_switch (nace apagado, tope 1 por día) y por la clave de permiso
--    PREVENTA_COBRAR_EN_KEPLER (nace sin repartir).
-- Las columnas de UPDATE van una por una (lo mínimo): el bloqueo FOR UPDATE de kdil, kdik y kdpv_folio_caja sólo pide UPDATE
-- sobre alguna columna. Repite a propósito permisos que otros archivos ya dan (icrk8: kárdex y saldo; pgp1224: el contador;
-- gp120e: kdm1; csu39: la factura) para que este escritor no dependa de otro archivo.
-- ⚠️ Las pólizas viven en UNA TABLA POR MES (kdc2AAMM): esto da INSERT sobre la del mes en curso y la del siguiente si ya
--    existen, y SELECT sobre las dos anteriores. Hay que volver a correrlo cada mes (o cuando Kepler cree la tabla nueva).
-- Idempotente: un GRANT repetido no cambia nada. Lo corre el PM (pide la contraseña de superusuario). Sólo en la 01 (la v1: la
-- caja 4 de la ruta vecinal):
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/mcp40_ticket_preventa.sql --servidores 01
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/mcp40_ticket_preventa.sql --servidores 01 --aplicar
-- Después, el ensayo con ROLLBACK (ops/prod/ensayo-ticket-preventa/README.md) tiene que salir con `fallas: []` y todos sus
-- permisos en true. Probado el 2026-12-05 en una base local con la estructura de la 01 y un rol kepler_push que SÓLO tenía
-- estos permisos (database/scripts/mcp40-ensayo-local.js): el ensayo sale limpio, y sin el INSERT de kdue lo nombra.
-- verificar: SELECT has_table_privilege('kepler_push', 'md.kdm1', 'INSERT') AND has_table_privilege('kepler_push', 'md.kdm2', 'INSERT') AND has_table_privilege('kepler_push', 'md.kdij', 'INSERT') AND has_table_privilege('kepler_push', 'md.kdue', 'INSERT') AND has_column_privilege('kepler_push', 'md.kdm1', 'c43', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdm2', 'c24', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdil', 'c9', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdik', 'c9', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdpv_folio_caja', 'c49', 'UPDATE') AND has_column_privilege('kepler_push', 'md.sqliov', 'c4', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdc126', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdud', 'SELECT') AND has_table_privilege('kepler_push', 'md.kdii', 'SELECT') AND has_table_privilege('kepler_push', 'md.kdmm', 'SELECT') AND (to_regclass('md.kdc2' || to_char(now(), 'YYMM')) IS NULL OR has_table_privilege('kepler_push', 'md.kdc2' || to_char(now(), 'YYMM'), 'INSERT'))

GRANT SELECT, INSERT ON md.kdm1, md.kdm2, md.kdij, md.kdue TO kepler_push;   -- 2 3 4 5: ticket, factura, renglones, kárdex, cartera
GRANT UPDATE (c42, c43) ON md.kdm1 TO kepler_push;                             -- 8: la factura deja el ticket en F con saldo 0
GRANT UPDATE (c24) ON md.kdm2 TO kepler_push;                                  -- 8: lo pendiente de facturar del renglón, y sólo eso
GRANT SELECT, UPDATE (c9, c7) ON md.kdil TO kepler_push;                       -- 6: la existencia (salidas y fecha del último movimiento)
GRANT SELECT, UPDATE (c6, c9) ON md.kdik TO kepler_push;                       -- 6: la valuación (unidades y costo que salen)
GRANT SELECT, UPDATE (c49) ON md.kdpv_folio_caja TO kepler_push;               -- 7: la venta acumulada de la apertura abierta
GRANT SELECT, UPDATE (c4) ON md.sqliov TO kepler_push;                         -- 1: el contador, y sólo esa columna
GRANT SELECT, UPDATE ON md.kdc126 TO kepler_push;                              -- 10: acumulados de la cuenta (las columnas del mes)
GRANT SELECT ON md.kdmm, md.kdud, md.kdii TO kepler_push;                      -- catálogo de la UD1201, cliente, fichas

-- 9: la póliza del mes en curso y la del siguiente (INSERT), y las dos anteriores (SELECT), sólo si existen.
DO $$
DECLARE t text; m int;
BEGIN
  FOR m IN -2..1 LOOP
    t := 'kdc2' || to_char(now() + make_interval(months => m), 'YYMM');
    IF to_regclass('md.' || t) IS NULL THEN
      RAISE NOTICE 'póliza: md.% todavía no existe (se crea al primer movimiento del mes)', t;
    ELSIF m < 0 THEN
      EXECUTE format('GRANT SELECT ON md.%I TO kepler_push', t);
      RAISE NOTICE 'póliza: lectura de md.% (la cuenta de ventas del cliente)', t;
    ELSE
      EXECUTE format('GRANT SELECT, INSERT ON md.%I TO kepler_push', t);
      RAISE NOTICE 'póliza: escritura en md.%', t;
    END IF;
  END LOOP;
END $$;
