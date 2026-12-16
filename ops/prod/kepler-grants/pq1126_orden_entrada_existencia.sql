-- [PQ.112.6] La orden de entrada X-A-40 mete la mercancía: existencia y costo en `kdil` y `kdik`.
-- ⛔ SIN FIRMA de Edgar este archivo NO se corre. Abre la puerta a que la Suite suba existencia y costo en Kepler
--    (D37, «la Suite escribe documentos que MUEVEN inventario»), así que es decisión suya, no de quien lo escribió.
--
-- Por qué (medido el 2026-12-16 en la 01, ensayo con ROLLBACK, ops/prod/ensayo-orden-entrada-kepler/):
--   `kepler_push` ya inserta la orden (kdm1, kdm2), su kardex (kdij) y cierra el vale; lo que no puede es
--   subir la existencia ni el costo: los controles negativos sobre `kdil.c8` y `kdik.c16` rebotaron por permiso.
--   Sin esto, una X-A-40 escrita por la Suite cerraría el vale y no metería la mercancía.
--
-- Qué columnas, y de dónde salen (anexo R §3g, 142 SKUs limpios de 00, 06 y 08; control 0 de 600 sin movimiento):
--   kdil.c8              entradas acumuladas: suben la cantidad de la orden, cruda           (126 de 142)
--   kdil.c6              fecha de la última entrada
--   kdik.c5              cantidad de entradas acumuladas, cruda                               (126 de 142)
--   kdik.c8              valor de las entradas acumuladas                                     (126 de 142)
--   kdik.c16             costo unitario de la última entrada (importe a costo ÷ cantidad)     (142 de 142)
--   kdik.c14             fecha de la última entrada (en el 83006 de la 01: 16-dic, la de su orden 0001068)
--   ⛔ kdik.c15 NO va: el anexo R §3g la daba como fecha de la última entrada, y en el 83006 de la 01 dice
--      15-sep con una entrada del 16-dic (medido el 2026-12-16). Qué guarda, NO MEDIDO.
--   `kepler_push` ya tiene, por la venta y la salida: kdil.c7, kdil.c9, kdik.c6, kdik.c9 (no se repiten aquí).
--
-- ⛔ Lo que NO se da, a propósito:
--   - Las columnas del REINICIO por periodo (kdik.c60, c61, c65, c66 y lo que cambie en kdil al reiniciar): en 12 de
--     142 SKUs los acumulados se reiniciaron con el primer movimiento del periodo y la regla NO está medida (foto del
--     31-dic, comparación el 2-ene). El escritor, donde le toque un reinicio, se frena y lo declara.
--   - INSERT en kdil/kdik: una entrada de un SKU sin renglón en ese almacén NO está medida.
--   - DELETE en nada.
--
-- ⛔ Dar el permiso NO enciende nada: hoy no existe el escritor de la orden de entrada (E4). Cuando exista, nacerá
--    apagado, con interruptor por sucursal y tope diario, y se enciende aparte.
-- Idempotente: un GRANT repetido no cambia nada. Se revierte con el REVOKE de abajo, comentado.
--
-- Correr DESDE md con `sa`, dentro del pod `api` (runbook KEPLER_PUSH_DESPLIEGUE §14.2, «Desde md»), primero
-- sólo en la 01 (Padre Hidalgo), que es donde corrió el ensayo:
--   node /tmp/k.js /tmp/g.sql --usuario sa --servidores 01              (revisa)
--   node /tmp/k.js /tmp/g.sql --usuario sa --servidores 01 --aplicar    (aplica y comprueba)
-- Después, el ensayo otra vez: los dos controles negativos tienen que dejar de rebotar (y el ensayo se amplía para
-- escribir existencia y costo, siempre con ROLLBACK).
-- verificar: SELECT has_column_privilege('kepler_push', 'md.kdil', 'c8', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdil', 'c6', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdik', 'c5', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdik', 'c8', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdik', 'c14', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdik', 'c16', 'UPDATE')

GRANT USAGE ON SCHEMA md TO kepler_push;
GRANT SELECT ON md.kdil, md.kdik TO kepler_push;
GRANT UPDATE (c6, c8) ON md.kdil TO kepler_push;
GRANT UPDATE (c5, c8, c14, c16) ON md.kdik TO kepler_push;

-- Para revertir:
-- REVOKE UPDATE (c6, c8) ON md.kdil FROM kepler_push;
-- REVOKE UPDATE (c5, c8, c14, c16) ON md.kdik FROM kepler_push;
