-- [ICR.K8b] Llevar el ajuste de inventario físico a la FECHA DEL CORTE cuando se aplicó un día después.
-- Caso: INV-2026-00023 (Yurécuaro) se aplicó el 2026-12-03 con fecha de ese día; el inventario es del cierre
-- del 2026-12-02. El cambio de fecha toca SÓLO columnas de fecha y la existencia previa del kárdex:
--   kdm1.c9 / c18 / c68 (fecha del documento) · c69 (hora)        -- c68 y c69 ya otorgadas
--   kdm2.c32  (fecha del renglón)
--   kdij.c10  (fecha del movimiento) · kdij.c17 (existencia ANTES, que cambia de orden respecto a las ventas)
-- kdil y kdik ya tienen UPDATE (icrk8_inventario_fisico.sql).
-- Permiso POR COLUMNA, no de tabla: ninguna cantidad ni importe de un documento se puede tocar con esto.
--
-- Correr con:
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/icrk8b_refechar_inventario.sql --servidores 04 --usuario sa
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/icrk8b_refechar_inventario.sql --servidores 04 --usuario sa --aplicar
-- verificar: SELECT has_column_privilege('kepler_push', 'md.kdm1', 'c9', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdm1', 'c18', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdm2', 'c32', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdij', 'c10', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdij', 'c17', 'UPDATE')

GRANT UPDATE (c9, c18) ON md.kdm1 TO kepler_push;
GRANT UPDATE (c32) ON md.kdm2 TO kepler_push;
GRANT UPDATE (c10, c17) ON md.kdij TO kepler_push;
