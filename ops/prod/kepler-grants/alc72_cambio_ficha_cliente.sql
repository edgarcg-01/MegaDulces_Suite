-- [ALC.7.2] La Suite CAMBIA la ficha de un cliente que ya existe en Kepler: las casillas de IDENTIDAD de
-- md.kdud, en cada sucursal donde está su clave, dejando el renglón de kdlogmov con la columna, el nuevo
-- y el anterior, igual que la forma de clientes. Lo escribe el primitivo único de [ALC.7.1]
-- (libs/platform-core/src/lib/kepler/ficha-cliente.sink.ts), el mismo que ya usa el teléfono de [CXC.48].
--
-- Por qué sólo estas casillas (medido en el ODS el 2026-12-11 sobre las 2,802 claves que viven en 2+ bases):
--   divergen hoy  · c12 vendedor 351 · c10 RFC 244 · c15 límite 222 · c3 nombre 202
--                 · c4 dirección 178 · c16 plazo 134 · c7 tel 101 · c11 email 47
--   Entran las de IDENTIDAD (nombre, dirección, CP, teléfonos, RFC, CURP, email): decir mal quién es el
--   cliente no tiene más consecuencia que estar mal, y es lo que D10 quiso cerrar.
--   ⛔ NO entran c12 vendedor, c13 grupo, c14 zona, c15 límite de crédito, c16 plazo ni c17 descuento:
--      mueven dinero o la relación comercial, y además su "divergencia" puede ser legítima (un cliente lo
--      atiende otro vendedor en otra sucursal). Si se decide abrirlas, van en su propio archivo y con su
--      propio permiso, no colgadas de éste.
--
-- ⛔ Dar el permiso NO enciende nada: la escritura sigue detrás de commercial.kepler_push_switch con su
--    tope diario, y de la llave del acto en la Suite.
-- ⛔ No se concede UPDATE sobre c1 ni c2: c2 es la CLAVE, y cambiarla no es editar un cliente, es inventar
--    otro. El primitivo tampoco la acepta (lista blanca CASILLAS_ESCRIBIBLES).
--
-- Correr con (primero revisar, luego aplicar):
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/alc72_cambio_ficha_cliente.sql
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/alc72_cambio_ficha_cliente.sql --aplicar
-- verificar: SELECT has_table_privilege('kepler_push', 'md.kdud', 'SELECT') AND has_column_privilege('kepler_push', 'md.kdud', 'c3', 'UPDATE') AND has_column_privilege('kepler_push', 'md.kdud', 'c10', 'UPDATE') AND NOT has_column_privilege('kepler_push', 'md.kdud', 'c2', 'UPDATE') AND NOT has_column_privilege('kepler_push', 'md.kdud', 'c15', 'UPDATE') AND has_table_privilege('kepler_push', 'md.kdlogmov', 'INSERT')

GRANT SELECT ON md.kdud TO kepler_push;   -- leer la ficha y bloquear la fila al cambiarla

-- Identidad: quién es el cliente y cómo se le encuentra. Nada de esto mueve un peso.
GRANT UPDATE (c3)  ON md.kdud TO kepler_push;   -- Nombre
GRANT UPDATE (c4)  ON md.kdud TO kepler_push;   -- Dirección (renglón 1)
GRANT UPDATE (c5)  ON md.kdud TO kepler_push;   -- Dirección (renglón 2)
GRANT UPDATE (c6)  ON md.kdud TO kepler_push;   -- Estado
GRANT UPDATE (c7)  ON md.kdud TO kepler_push;   -- Tel. 1  (ya concedido por [CXC.48]; repetirlo no daña)
GRANT UPDATE (c8)  ON md.kdud TO kepler_push;   -- Tel. 2
GRANT UPDATE (c9)  ON md.kdud TO kepler_push;   -- Tel. 3
GRANT UPDATE (c10) ON md.kdud TO kepler_push;   -- RFC
GRANT UPDATE (c11) ON md.kdud TO kepler_push;   -- Email
GRANT UPDATE (c27) ON md.kdud TO kepler_push;   -- Código postal
GRANT UPDATE (c30) ON md.kdud TO kepler_push;   -- CURP

GRANT INSERT ON md.kdlogmov TO kepler_push;     -- el rastro en la bitácora de Kepler
