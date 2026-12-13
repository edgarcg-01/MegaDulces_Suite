-- [PQ.189] La Suite DESCUENTA lo recibido de un traspaso en el embarque U-D-41 del servidor que lo mandó (el ORIGEN),
-- como lo hace hoy la pantalla «Recepción Traspaso Suc» de Kepler al guardar (anexo T.5 §10.2, DT12 y DT15):
--   · por renglón, md.kdm2.c24 (el pendiente, en unidad base) baja por lo recibido;
--   · en el encabezado, md.kdm1.c42/c43 quedan 1/R si algo sigue pendiente, 0/F si no.
-- Lo escribe libs/commercial/src/lib/commercial-receiving/kepler-descuento-embarque.ts (aplicarDescuento), que antes
-- comprueba que el embarque siga en N o R y que su c10 sea el TI del destino según md.pv_suc_ip.
--
-- ⛔ Dar el permiso NO enciende nada: la escritura sale por la bandeja commercial.transfer_receipt_kepler_writes, detrás
--    de commercial.kepler_push_switch (tipo recepcion_traspaso, por sucursal destino, nace apagado y con tope 1), y sólo
--    después de que la recepción U-A-50 ya quedó escrita en el destino.
-- ⛔ Sólo esas tres columnas: ni c9 (lo embarcado), ni la llave, ni importes. El FOR UPDATE de la lectura lo cubre el
--    mismo UPDATE por columna.
--
-- Piloto DT14: la 08 embarca y la 07 recibe, así que va SÓLO en la 08. Otra sucursal origen, con su propio encendido.
-- Correr con (primero revisar, luego aplicar):
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/pq189_descuento_embarque.sql --servidores 08
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/pq189_descuento_embarque.sql --servidores 08 --aplicar
-- Después, el ensayo con ROLLBACK: ops/prod/ensayo-descuento-embarque-kepler/README.md
-- verificar: SELECT has_table_privilege('kepler_push', 'md.kdm1', 'SELECT') AND has_table_privilege('kepler_push', 'md.kdm2', 'SELECT') AND has_table_privilege('kepler_push', 'md.pv_suc_ip', 'SELECT') AND has_column_privilege('kepler_push', 'md.kdm2', 'c24', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdm1', 'c42', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdm1', 'c43', 'UPDATE')

GRANT SELECT ON md.kdm1 TO kepler_push;        -- el encabezado del embarque (ya lo tiene el traspaso de PQ.134; repetirlo no daña)
GRANT SELECT ON md.kdm2 TO kepler_push;        -- sus renglones
GRANT SELECT ON md.pv_suc_ip TO kepler_push;   -- sucursal → TI###, para comprobar a quién va el embarque

GRANT UPDATE (c24) ON md.kdm2 TO kepler_push;        -- el pendiente del renglón
GRANT UPDATE (c42, c43) ON md.kdm1 TO kepler_push;   -- el estado del embarque: 1/R o 0/F
