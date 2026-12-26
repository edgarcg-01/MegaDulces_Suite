-- [PGP.265] R1 — La Suite cancela en Kepler el gasto X-A-10 que ella escribió (G.7), y después su solicitud, en UNA
-- transacción e IGUAL que Kepler (medido en R0 por Edgar, 2026-12-22: anexo de cancelación de gasto §3, puntos 9 y 10).
-- Las 9 escrituras (KeplerGastoCancelacionAdapter, libs/finance/.../kepler-gasto-cancelacion.adapter.ts):
--   1 UPDATE kdm1 (el gasto): c43 C, c16 y c42 en 0, c67/c68/c69 quién y cuándo
--   2 DELETE kdm6 (sus renglones)
--   3 UPDATE kdxe (su cuenta por pagar): c11, c17 y c20 en 0            ← c11 y c17 son NUEVOS
--   4 UPDATE kdc2AAMM (su póliza D): c5 y c9 en 0, c6 'BAJA - …', c19 '' ← NUEVO
--   5 UPDATE kdc126 · 6 UPDATE kdcn26 · 7 UPDATE kdxg (restan lo que el gasto sumó)
--   8 UPDATE kdm1 (la solicitud revive, F → A) · 9 la F3: UPDATE kdm1 (la solicitud en C) y DELETE kdm6
--
-- El archivo se basta solo: repite (GRANT es idempotente, repetirlo no daña) lo que ya dan pq110, pgp106, pgp123 y
-- pgp1228, para que un servidor quede listo con UN archivo. Lo que AGREGA de verdad:
--   GRANT UPDATE (c11, c17) ON md.kdxe                       — el cargo y su copia, en 0
--   GRANT SELECT, UPDATE (c5, c6, c9, c19) ON md.kdc2AAMM     — la póliza del gasto en BAJA (y el FOR UPDATE que la lee)
--
-- ⛔ Esto deja a kepler_push poner en 0 el cargo de una cuenta por pagar y cambiar los renglones de una póliza. Lo acota el
--    adaptador: sólo un X-A-10 de la sucursal que escribió la Suite (c67 SUITE) y que guarda el vale, vivo, del mes en
--    curso, sin pagos de ninguna clase (el cargo entero y sin aplicaciones en kdxf), con su póliza cuadrada; todo leído con
--    candado y repetido en cada WHERE; si una sentencia no toca exactamente sus filas, deshace todo.
-- ⛔ Dar el permiso NO enciende nada: sigue apagado por KEPLER_GASTO_CANCELACION (≠ 'encendida') y por el renglón
--    'cancelacion_gasto' de commercial.kepler_push_switch (lo siembra apagado el C2 de la Suite). Encender va DESPUÉS del ensayo con ROLLBACK
--    (ops/prod/ensayo-cancelar-gasto/, README «R1») en ese servidor.
-- ⚠️ La póliza vive en UNA TABLA POR MES: se da sobre la del mes en curso y la del siguiente, sólo si existen, y hay que
--    volver a correrlo cada mes, junto con pgp123 (la tabla nace con el primer movimiento del mes). Sin él, el adaptador
--    no toma ninguna fila: contesta «apagado» y nombra el permiso que falta.
--
-- Correr (runbook KEPLER_PUSH_DESPLIEGUE.md §14: desde md como `postgres`; la contraseña la teclea una persona):
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/pgp265_cancelar_gasto.sql             ← revisa los 9, no cambia nada
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/pgp265_cancelar_gasto.sql --aplicar   ← lo corre (--servidores 05 para uno)
-- verificar: SELECT has_column_privilege('kepler_push', 'md.kdxe', 'c11', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdxe', 'c17', 'UPDATE')
--              AND NOT has_column_privilege('kepler_push', 'md.kdxe', 'c13', 'UPDATE')

-- Lo que ya dan otros archivos (pq110, pgp106, pgp123, pgp1228), repetido para que éste se baste solo.
GRANT SELECT ON md.kdm1, md.kdxe, md.kdxf, md.kdc3 TO kepler_push;           -- leer el gasto, su cargo, sus pagos y los departamentos
GRANT SELECT ON md.sqliov TO kepler_push;                                    -- el ensayo comprueba que el contador no se movió (pgp123)
GRANT UPDATE (c14, c16, c42, c43, c67, c68, c69) ON md.kdm1 TO kepler_push;  -- 1 8 9: el gasto y la solicitud (pq110 da c13–c16, c42, c43, c67–c69)
GRANT SELECT, DELETE ON md.kdm6 TO kepler_push;                              -- 2 9: contar y borrar sus renglones (pgp1228)
GRANT UPDATE (c20) ON md.kdxe TO kepler_push;                                -- 3: el saldo del cargo (pgp106)
GRANT SELECT, UPDATE ON md.kdc126, md.kdcn26, md.kdxg TO kepler_push;        -- 5 6 7: los acumulados (pgp123)

-- Lo nuevo. 3: el cargo y su copia, y SÓLO esas dos columnas.
GRANT UPDATE (c11, c17) ON md.kdxe TO kepler_push;

-- 4: la póliza del mes en curso y la del siguiente (kdc2AAMM), sólo si existen, y SÓLO lo que Kepler cambia al cancelar.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['kdc2' || to_char(now(), 'YYMM'), 'kdc2' || to_char(now() + interval '1 month', 'YYMM')] LOOP
    IF to_regclass('md.' || t) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT, UPDATE (c5, c6, c9, c19) ON md.%I TO kepler_push', t);
      RAISE NOTICE 'póliza: permiso de dejar en BAJA sobre md.%', t;
    ELSE
      RAISE NOTICE 'póliza: md.% todavía no existe (se crea al primer movimiento del mes)', t;
    END IF;
  END LOOP;
END $$;
