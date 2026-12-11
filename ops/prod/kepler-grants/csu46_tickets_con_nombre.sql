-- [CSU.46] C2 — La Suite convierte también el ticket de un cliente CON NOMBRE que ninguna factura cubrió (anexo TF §8f de
-- FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md, ficha firmada por Edgar el 2026-12-11). El escritor es el mismo de
-- CSU.39, así que escribe exactamente lo que ya da csu39_factura_no_fiscal.sql: este archivo sólo agrega la LECTURA que
-- falta para un cliente con nombre:
--   · kduj, el catálogo de grupos de clientes: de ahí sale la cuenta de ventas de la póliza (kduj.c3 del grupo kdud.c13; D4,
--     5,592 de 5,596 conversiones hechas a mano). Ningún archivo de kepler-grants la daba (medido en el repo el 2026-12-11).
--   · kdud (la ficha del cliente: nombre, RFC, dirección y grupo) ya la da csu39 para leer a CONTADO; se repite aquí para que
--     este escritor no dependa de otro archivo, como csu39 repite kdii.
--
-- ⛔ Dar el permiso NO enciende nada: la escritura de tickets con nombre sigue apagada por el renglón
--    'factura_no_fiscal_con_nombre' de commercial.kepler_push_switch (sólo la 08, apagado, tope 1: D3). Lo que la pestaña
--    ponga en cola a nombre de un cliente (C3) espera ahí, sin escribirse, hasta que Edgar encienda ese renglón.
-- Idempotente: un GRANT repetido no cambia nada. Lo corre el PM (pide la contraseña de superusuario). Primero en la 08, el
-- canario (D3):
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/csu46_tickets_con_nombre.sql --servidores 08
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/csu46_tickets_con_nombre.sql --servidores 08 --aplicar
-- verificar: SELECT has_table_privilege('kepler_push', 'md.kduj', 'SELECT') AND has_table_privilege('kepler_push', 'md.kdud', 'SELECT')

GRANT SELECT ON md.kduj, md.kdud TO kepler_push;                           -- la cuenta de ventas del grupo y la ficha del cliente
