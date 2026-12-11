-- [ALC.2.7] / [ALC.7.18] La Suite da de alta un cliente en Kepler: la ficha en md.kdud, su dirección fiscal en
-- md.kdfedir, y el renglón de bitácora en md.kdlogmov, en cada una de las nueve sucursales.
--
-- Por qué nace este archivo (medido el 2026-12-11, leyendo el repo):
--   El adaptador `kepler-cliente-sink.adapter.ts` declara en su cabecera, desde [ALC.2.7], que necesita
--   `SELECT, INSERT` en `md.kdud` y `md.kdfedir` e `INSERT` en `md.kdlogmov`. **Ese GRANT nunca se escribió.**
--   De los 23 archivos de `ops/prod/kepler-grants/`, el único que toca `kdud` es `cxc48_telefono_cliente.sql`,
--   que da `SELECT` + `UPDATE (c7)` + `INSERT` en `kdlogmov` — y nada sobre `kdfedir` ni `INSERT` en `kdud`.
--   El propio cxc48 dejó escrito que al 2026-11-20 `kepler_push` **no tenía NINGÚN permiso sobre kdud ni
--   kdlogmov en las 9 bases, ni siquiera SELECT**. Y el tracker de [ALC.2.7] dice: «Ensayo contra Kepler NO
--   CORRIDO». O sea que la escritura del alta nunca se ejerció contra Kepler y, sin esto, el primer intento
--   del canario de la 08 muere con un error de permisos.
--
-- ⛔⛔ OJO, y acá este archivo NO se parece a cxc48: aquel avisaba que dar el permiso «no enciende nada»
--    porque el interruptor estaba apagado. **Acá sí enciende.** Medido el 2026-12-11 en `pg-prod`:
--    `commercial.kepler_push_switch` con `tipo='cliente'` está **encendida en las nueve** (tope 10/día), y la
--    llave `COMMERCIAL_ALTA_CLIENTES_KEPLER` se repartió el 2026-12-10 ([ALC.7.19], [ALC.7.20]). Este GRANT
--    es **lo último** que separa a la Suite de escribir fichas reales en el maestro de clientes de Kepler.
--    Antes de aplicarlo, decidir el tope del canario: hoy son 10 por sucursal por día, y para la primera
--    semana de la 08 conviene 1.
--
-- ⚠️ Alcance, a propósito estrecho: `INSERT`, no `UPDATE`. El CAMBIO de una ficha ya existente ([ALC.7.2])
--    necesita `UPDATE (<casillas>)` y va en su propio archivo cuando se decida qué casillas se pueden tocar.
--    Hoy la única columna de `kdud` que la Suite puede modificar sigue siendo `c7`, el teléfono (cxc48).
--
-- Correr con (primero revisa y no cambia nada, después aplica):
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/alc27_alta_cliente.sql
--   node ops/prod/kepler-sql-todos.js ops/prod/kepler-grants/alc27_alta_cliente.sql --aplicar
--
-- verificar: SELECT has_table_privilege('kepler_push', 'md.kdud', 'INSERT') AND has_table_privilege('kepler_push', 'md.kdfedir', 'INSERT') AND has_table_privilege('kepler_push', 'md.kdlogmov', 'INSERT') AND NOT has_column_privilege('kepler_push', 'md.kdud', 'c3', 'UPDATE')

GRANT SELECT, INSERT ON md.kdud     TO kepler_push;  -- la ficha: leer si la clave ya está, e insertarla
GRANT SELECT, INSERT ON md.kdfedir  TO kepler_push;  -- la dirección fiscal que acompaña a la ficha
GRANT INSERT         ON md.kdlogmov TO kepler_push;  -- el rastro en la bitácora de Kepler (ya lo dio cxc48)
