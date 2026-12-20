-- [MCP.71] La Suite abre en Kepler la caja de la ruta vecinal: UN renglón en kdpv_folio_caja (anexo TK de MCP, §19).
-- Lee los turnos de esa caja, bloquea el último (FOR UPDATE pide UPDATE sobre alguna columna: c49, la misma que ya da
-- mcp40_ticket_preventa.sql) e inserta el siguiente. No cambia ni borra ninguno.
-- ⛔ Dar el permiso NO enciende nada: sigue apagada por KEPLER_APERTURA_CAJA_ESCRITURA (≠ 'encendida'), por el renglón
--    'apertura_caja_ruta' de commercial.kepler_push_switch (nace apagado) y por la clave PREVENTA_ABRIR_CAJA_KEPLER (sin repartir).
-- Idempotente. Lo corre el PM, sucursal por sucursal, después de mcp40_ticket_preventa.sql:
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/mcp71_apertura_caja.sql --servidores 01
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/mcp71_apertura_caja.sql --servidores 01 --aplicar
-- verificar: SELECT has_table_privilege('kepler_push', 'md.kdpv_folio_caja', 'INSERT') AND has_table_privilege('kepler_push', 'md.kdpv_folio_caja', 'SELECT') AND has_column_privilege('kepler_push', 'md.kdpv_folio_caja', 'c49', 'UPDATE')

GRANT SELECT, INSERT, UPDATE (c49) ON md.kdpv_folio_caja TO kepler_push;
