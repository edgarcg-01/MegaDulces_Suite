'use strict';
/**
 * `[ALC.7.4b]` — **La divergencia del maestro de clientes se PUBLICA** (Edgar, 2026-12-03:
 * «ahora nosotros seremos el concentrador» → «aprobado, hazlo»).
 *
 * ⛔ **Vista derivada del ODS, sin tabla nueva y sin `cron`** (regla 1 y regla 2). No se copia el
 * catálogo: Kepler sigue siendo donde el dato vive y esto sólo dice, por clave y por casilla, en
 * qué bases dice otra cosa. Es lo que convierte una cifra de un documento en una cola de trabajo.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-03) ────────────────────────────────────────
 *  · El universo son **3,091 claves** en **24,118 filas** (clave × base), 9 bases en el ODS.
 *  · De las **2,476 claves que viven en las nueve**: **104** tienen nombre distinto y **147** RFC
 *    distinto según la base. El alta propaga (145 de 151 claves nuevas llegan a las nueve); lo que
 *    NO propaga es editar una ficha en la base de una sucursal.
 *  · **74 de 1,116** claves con RFC propio son **dos clientes diferentes** según dónde se mire.
 *    Control del instrumento: la misma consulta con un valor fijo da 0 colisiones.
 *
 * ── Qué se compara, y qué NO ────────────────────────────────────────────────────────────────
 * Sólo las casillas donde una diferencia **cambia a quién se le factura o a quién se le cobra**.
 * Quedan fuera a propósito las de cartera (vendedor, grupo, zona), que legítimamente difieren por
 * sucursal: marcarlas haría que el 100 % del padrón «divergiera» y la cola no serviría de nada.
 *
 * ⛔ El vacío NO es una diferencia. Una base sin teléfono y otra con teléfono es un dato que falta,
 * no dos verdades en disputa: se cuentan sólo los valores **con contenido**, y aparte se dice en
 * cuántas bases la casilla está vacía (`bases_vacias`), para que esa carencia tampoco se calle.
 *
 * ⛔ Nada se unifica en automático: elegir cuál de dos nombres es el bueno es un dictamen, y entre
 * dos RFC es un dictamen fiscal.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'commercial.v_cliente_divergencia_kepler';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  await knex.raw(`
    CREATE OR REPLACE VIEW ${VISTA} AS
    WITH casillas AS (
      SELECT btrim(k.c2) AS clave, k.sucursal, v.casilla, v.rotulo,
             -- ⛔ El retorno de carro NO lo quita btrim(): 21 fichas traen el RFC genérico con un
             -- \\r pegado y se comportarían como un valor propio distinto. Se limpia aquí.
             upper(btrim(regexp_replace(coalesce(v.valor, ''), '[[:cntrl:]]', '', 'g'))) AS valor
        FROM kepler_ods.kdud k
        CROSS JOIN LATERAL (VALUES
          ('c3',  'Nombre',               k.c3),
          ('c10', 'RFC',                  k.c10),
          ('c30', 'CURP',                 k.c30),
          ('c4',  'Dirección (renglón 1)', k.c4),
          ('c5',  'Dirección (renglón 2)', k.c5),
          ('c6',  'Estado',               k.c6),
          ('c27', 'Código postal',        k.c27),
          ('c7',  'Teléfono',             k.c7),
          ('c11', 'Email',                k.c11)
        ) AS v(casilla, rotulo, valor)
       WHERE btrim(coalesce(k.c2, '')) <> ''
    ),
    por_valor AS (
      SELECT clave, casilla, rotulo, valor,
             count(*) AS bases,
             string_agg(sucursal, ', ' ORDER BY sucursal) AS sucursales
        FROM casillas
       GROUP BY 1, 2, 3, 4
    )
    SELECT clave,
           casilla,
           rotulo,
           count(*) FILTER (WHERE valor <> '')                       AS valores_distintos,
           sum(bases) FILTER (WHERE valor <> '')::int                AS bases_con_dato,
           coalesce(sum(bases) FILTER (WHERE valor = ''), 0)::int    AS bases_vacias,
           jsonb_agg(jsonb_build_object('valor', valor, 'bases', bases, 'sucursales', sucursales)
                     ORDER BY bases DESC, valor)
             FILTER (WHERE valor <> '')                              AS valores
      FROM por_valor
     GROUP BY 1, 2, 3
    HAVING count(*) FILTER (WHERE valor <> '') > 1
  `);

  await knex.raw(`
    COMMENT ON VIEW ${VISTA} IS
      '[ALC.7.4b] Por clave y casilla, en qué bases de Kepler la ficha dice otra cosa. Derivada del ODS (sin copia, sin cron). El vacío no cuenta como diferencia: va aparte en bases_vacias.'
  `);

  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);
  await knex.raw(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
    EXECUTE 'GRANT SELECT ON ${VISTA} TO dev_ro'; END IF; END $$`);

  // Lo que la vista encontró al aplicarse: se DICE, no se adivina después.
  const { rows: [m] } = await knex.raw(`
    SELECT count(*)::int AS renglones,
           count(DISTINCT clave)::int AS claves,
           count(*) FILTER (WHERE casilla = 'c3')::int AS nombre,
           count(*) FILTER (WHERE casilla = 'c10')::int AS rfc
      FROM ${VISTA}`);
  console.log(`[ALC.7.4b] ${VISTA}: ${m.renglones} renglones en ${m.claves} claves (nombre ${m.nombre}, RFC ${m.rfc}).`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
};
