-- [ICR.K8] La Suite aplica el ajuste de inventario físico (N-A-45 acta · N-A-30 entrada · N-D-30 salida) en Kepler,
-- haciendo lo mismo que el PROGRAMA de Kepler al capturar (la base no tiene ni un disparador: medido 2026-12-03 en la 04).
-- Lo que deja la captura de un N-30, medido en el ODS sobre los inventarios de la 04 (mar, jun y sep 2026, 2,240 renglones):
--   1 INSERT kdm1/kdm2 (los documentos)                         -- ya otorgado (pq22)
--   2 INSERT kdij (una fila de kárdex por renglón, con la existencia de antes en c17)
--   3 UPDATE kdil (c8/c9 cantidades de entrada/salida · c6/c7 fecha de última entrada/salida)
--   4 UPDATE kdik (c5/c6 cantidades · c8/c9 importes a costo · c14/c15 fechas de entrada)
--   5 el contador del folio en sqliov                            -- ya otorgado (pgp1224)
-- No genera póliza (cero pólizas de N-30 en kdc2 de 3 meses de las 9 sucursales).
--
-- ⛔ Dar el permiso NO escribe nada. La escritura la hace ops/prod/ensayo-inventario-kepler, primero en ROLLBACK.
--
-- Correr con:
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/icrk8_inventario_fisico.sql --servidores 04
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/icrk8_inventario_fisico.sql --servidores 04 --aplicar
-- verificar: SELECT has_table_privilege('kepler_push', 'md.kdij', 'INSERT') AND has_table_privilege('kepler_push', 'md.kdil', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdik', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdil', 'SELECT') AND has_table_privilege('kepler_push', 'md.kdik', 'SELECT')

GRANT SELECT, INSERT ON md.kdij TO kepler_push;          -- 2: el kárdex
GRANT SELECT, UPDATE ON md.kdil TO kepler_push;          -- 3: la existencia
GRANT SELECT, UPDATE ON md.kdik TO kepler_push;          -- 4: la valuación
