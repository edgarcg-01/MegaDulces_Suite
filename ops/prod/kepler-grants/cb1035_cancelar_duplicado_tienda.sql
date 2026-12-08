-- [CB.103.5] La Suite cancela en Kepler el cobro de terminal (U-A-5) que la tienda tecleó de un depósito que la Suite
-- ya cobró, IGUAL que lo cancela el programa de Kepler. Va en las sucursales con terminal (01–08; la 00 no cobra
-- terminal). Lo que hace Kepler al cancelar un U-A-5 (medido en el ODS el 2026-12-08, cancelado contra vigente):
--   1 UPDATE kdm1: c43 = 'C', c16 = 0, c42 = 0, c11 = '' y c67/c68/c69 = quién, fecha y hora
--   2 UPDATE kdue: c11 = 0, c17 = 0, c16 = ''
--   3 DELETE kdm5: su aplicación a los cortes (el saldo del corte se deriva de kdm1.c16 − Σ kdm5)
--   4 DELETE kdc2AAMM: los renglones de su póliza de ingresos (102 cargo, 115 abono)
--   5 UPDATE kdc126: resta el cargo de la 102 y el abono de la 115 del mes, en los dos juegos de columnas
--
-- Lo que el carril YA tiene (medido en la 01, 02 y 07 el 2026-12-08): UPDATE de kdm1 en c11 c13 c14 c15 c16 c42 c43 c67
-- c68 c69 y UPDATE de kdc126. Lo que le FALTA, y agrega este archivo:
--   GRANT UPDATE (c11, c16, c17) ON md.kdue — y sólo esas tres columnas
--   GRANT DELETE ON md.kdm5                 — el DELETE no se acota por columna ni por fila en Kepler: lo acota el
--   GRANT DELETE ON md.kdc2AAMM                adaptador (KeplerCobroSinkAdapter.cancelarDuplicadoDeTienda: un U-A-5
--                                              de la tienda, con candado, y exactamente los renglones leídos; si borra
--                                              uno más o uno menos, deshace todo)
--
-- ⛔ Esto ABRE una puerta que el carril no tenía a propósito: hasta hoy kepler_push podía CREAR y no deshacer
--    (cc29/cc34: «el carril no tiene DELETE ni UPDATE sobre estas tablas, que es como debe ser»). Lo decide Edgar.
-- ⛔ Dar el permiso NO enciende nada: la cancelación sigue apagada por KEPLER_COBRO_TERMINAL_CANCELAR_<NN> (≠ 'encendida').
--    Encender va DESPUÉS del ensayo con ROLLBACK (ops/prod/ensayo-cobro-terminal-kepler, ensayo-cancelar.ts).
-- ⚠️ Sin este permiso la cancelación FALLA entera (el UPDATE de kdue revienta y la transacción se deshace): no deja
--    medio cobro cancelado.
-- ⚠️ La póliza vive en UNA TABLA POR MES: se da sobre la del mes en curso y la del anterior (un duplicado de fin de mes
--    se cancela en los primeros días del siguiente), sólo si existen, y hay que volver a correrlo cada mes, igual que
--    cb62. En enero la del mes anterior es del año pasado: el adaptador no la toca (kdc126 es del año en curso).
--
-- Correr (runbook KEPLER_PUSH_DESPLIEGUE.md §14: desde md como `postgres`; la contraseña la teclea una persona):
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/cb1035_cancelar_duplicado_tienda.sql --servidores 01,02,03,05,06,07,08
--   … --aplicar
-- verificar: SELECT has_column_privilege('kepler_push', 'md.kdue', 'c11', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdue', 'c16', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdue', 'c17', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdm5', 'DELETE') AND has_column_privilege('kepler_push', 'md.kdm1', 'c43', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdc126', 'c38', 'UPDATE')

-- 1: el documento. Ya lo tiene; se repite para que el archivo diga la lista completa (GRANT es idempotente).
GRANT UPDATE (c11, c16, c42, c43, c67, c68, c69) ON md.kdm1 TO kepler_push;
-- 2: la cartera, y SÓLO esas tres columnas.
GRANT UPDATE (c11, c16, c17) ON md.kdue TO kepler_push;
-- 3: la aplicación a los cortes.
GRANT SELECT, DELETE ON md.kdm5 TO kepler_push;
-- 5: el acumulado. Ya lo tiene; se repite por la misma razón.
GRANT SELECT, UPDATE ON md.kdc126 TO kepler_push;

-- 4: la póliza del mes en curso y la del anterior (kdc2AAMM), sólo si existen.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['kdc2' || to_char(now(), 'YYMM'), 'kdc2' || to_char(now() - interval '1 month', 'YYMM')] LOOP
    IF to_regclass('md.' || t) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT, DELETE ON md.%I TO kepler_push', t);
      RAISE NOTICE 'póliza: permiso de borrar sobre md.%', t;
    ELSE
      RAISE NOTICE 'póliza: md.% no existe', t;
    END IF;
  END LOOP;
END $$;
