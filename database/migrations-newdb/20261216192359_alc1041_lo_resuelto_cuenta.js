'use strict';
/**
 * `[ALC.10.4.1]` + `[ALC.10.4.2]` — **Lo que decide una persona sobre un cliente repetido cuenta, y el
 * avance se mide contra la meta** (D-g, Francisco 2026-12-16; validada por Edgar el mismo día).
 * Anexo: `docs/IMPLEMENTACION/FASES/FASE_ALC_ANEXO_IDENTIDAD_2026-12-07.md` §3.3.
 *
 * ── El hueco ────────────────────────────────────────────────────────────────────────────────
 * `analytics.v_customer_identity` (`[ALC.10.1]`) decide «limpio» leyendo sólo Kepler. La bandeja de
 * repetidos (`[ALC.6.2]`) guarda la decisión de la persona, pero nada la leía: medido el 2026-12-15,
 * 120 clientes activos no podían salir nunca de la lista aunque alguien los resolviera.
 *
 * ── Las dos reglas de D-g ───────────────────────────────────────────────────────────────────
 *  · «No es duplicado» → las claves del grupo cuentan de inmediato.
 *  · «Es el mismo» → cuenta la clave que se queda; la retirada sólo cuando **deja de vender**.
 *  · Si después otra clave entra al mismo RFC, el grupo vuelve a pendiente (`reopened`).
 *  · Decidir no arregla la ficha: quien además no coincide entre sucursales sigue pendiente.
 *
 * ⛔ **Un solo grupo para todos.** La bandeja agrupaba leyendo una base (el concentrador) y
 * normalizaba el RFC sin `&` ni `Ñ`; la identidad agrupa las nueve y los conserva. Con las dos
 * reglas vivas, un grupo decidido con dos claves que en las nueve bases tiene tres nacía reabierto, y
 * un RFC con `Ñ` no encontraba su decisión. Por eso los grupos salen de AQUÍ también para la bandeja.
 *
 * ── Lo que NO se calla ──────────────────────────────────────────────────────────────────────
 * La vista es `security_invoker` y las decisiones tienen RLS forzada: sin tenant no se ven, y «no
 * las veo» se leería como «nadie decidió». En ese caso `decision`, `resolution` y `pending_reason`
 * salen NULL (no medido). `dev_ro` no la puede leer: no tiene permiso sobre las decisiones, y no se
 * le da aquí.
 *
 * ── La meta es un dato (ley 5) ──────────────────────────────────────────────────────────────
 * `commercial.customer_identity_goals`: qué porcentaje, para cuándo y de qué área, con su vigencia.
 * Las dos filas que nacen aquí son la D-e, validada por Edgar el 2026-12-14. Cambiar la meta es
 * cerrar la vigente (`valid_to`) e insertar otra: no se pierde contra qué se midió antes.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const VISTA = 'commercial.v_customer_identity_resolution';
const METAS = 'commercial.customer_identity_goals';

/** Ventana de «activo»: la misma con la que se midió la línea base del 2026-12-08 y del 2026-12-15. */
const DIAS_ACTIVO = 90;

const SQL = `
WITH activas AS MATERIALIZED (
  -- Venta U-D (remisión, factura, ticket, telemarketing) no cancelada, por fecha de captura.
  SELECT DISTINCT btrim(m.c10) AS kepler_code
    FROM kepler_ods.kdm1 m
   WHERE m.c2 = 'U' AND m.c3 = 'D' AND m.c4 IN (5, 8, 10, 12, 13, 40, 41)
     AND m.c68 >= now() - interval '${DIAS_ACTIVO} days'
     AND coalesce(btrim(m.c43), '') <> 'C' AND btrim(coalesce(m.c10, '')) <> ''
),
claves AS MATERIALIZED (
  SELECT v.kepler_code, v.name, v.rfc, v.branch_count, v.is_internal, v.divergent_fields,
         v.divergent_labels, v.own_rfc_count, v.identity_status,
         (a.kepler_code IS NOT NULL) AS is_active
    FROM analytics.v_customer_identity v
    LEFT JOIN activas a ON a.kepler_code = v.kepler_code
   WHERE v.origin = 'kepler'
),
grupos AS (
  SELECT rfc, array_agg(kepler_code ORDER BY kepler_code) AS codes,
         count(*) FILTER (WHERE is_active)::int AS active_codes
    FROM claves WHERE rfc IS NOT NULL
   GROUP BY rfc HAVING count(*) > 1
),
-- Lo que ve QUIEN PREGUNTA: sin tenant las decisiones no se ven, y eso no es «sin decidir».
vis AS (SELECT public.current_tenant_id() IS NOT NULL AS decisions_visible),
decididos AS (
  SELECT g.rfc, g.codes, g.active_codes,
         CASE WHEN NOT v.decisions_visible                       THEN NULL
              WHEN r.estado IS NULL OR r.estado = 'pendiente'    THEN 'pending'
              -- El grupo al decidir = la que se queda + las que se retiran («no es duplicado» guarda todas).
              WHEN NOT (g.codes <@ array_append(r.claves_retirar, r.clave_conservar)) THEN 'reopened'
              WHEN r.estado = 'no_es_duplicado'                  THEN 'distinct'
              ELSE 'same' END                                    AS decision,
         r.clave_conservar AS kept_code
    FROM grupos g
   CROSS JOIN vis v
    LEFT JOIN commercial.customer_duplicate_reviews r
           ON r.rfc_norm = g.rfc AND r.tenant_id = public.current_tenant_id()
),
motivo AS (
  SELECT c.*, d.codes AS group_codes, d.active_codes AS group_active_codes, d.decision, d.kept_code,
         v.decisions_visible,
         CASE WHEN c.identity_status IN ('internal', 'clean')     THEN NULL
              WHEN c.identity_status = 'disputed_key'             THEN 'two_rfc'
              WHEN c.identity_status = 'shared_rfc' AND d.decision = 'reopened' THEN 'reopened'
              WHEN c.identity_status = 'shared_rfc' AND d.decision = 'pending'  THEN 'undecided'
              WHEN c.identity_status = 'shared_rfc' AND d.decision = 'same' AND c.kepler_code <> d.kept_code
                                                                  THEN CASE WHEN c.is_active THEN 'retired_still_selling' END
              WHEN c.divergent_fields > 0                         THEN 'divergent'
              END                                                 AS motivo
    FROM claves c
   CROSS JOIN vis v
    LEFT JOIN decididos d ON d.rfc = c.rfc
)
SELECT kepler_code,
       CASE WHEN kepler_code ~ '^[Cc]' THEN 'C' WHEN kepler_code ~ '^[0-9]+$' THEN 'numeric' ELSE 'other' END AS key_group,
       name, rfc, branch_count, is_internal, is_active, identity_status, own_rfc_count,
       divergent_fields, divergent_labels,
       group_codes, group_active_codes, decision, kept_code,
       CASE WHEN NOT decisions_visible AND identity_status = 'shared_rfc' THEN NULL
            WHEN is_internal                       THEN 'excluded'
            WHEN motivo IS NOT NULL                THEN 'pending'
            WHEN identity_status = 'clean'         THEN 'kepler'
            ELSE 'person' END                      AS resolution,
       CASE WHEN NOT decisions_visible AND identity_status = 'shared_rfc' THEN NULL ELSE motivo END AS pending_reason
  FROM motivo`;

const COMENTARIO = '[ALC.10.4.1] Por clave de Kepler, si su identidad esta resuelta y quien la resolvio: '
  + 'kepler (la ficha ya lo dice) | person (una persona decidio el grupo repetido) | pending (con su '
  + 'pending_reason) | excluded (cuenta interna). Agrupa en las nueve bases. Derivada: no guarda nada. '
  + 'Sin tenant las decisiones no se ven: decision, resolution y pending_reason salen NULL = no medido.';

/** Lo que la vista necesita. En una base sin la ingesta de Kepler no se crea, y se DICE. */
const DEPENDE_DE = ['analytics.v_customer_identity', 'kepler_ods.kdm1', 'commercial.customer_duplicate_reviews'];

/** D-e, validada por Edgar el 2026-12-14. El área responde; la persona vive en el anexo, no en la base. */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const METAS_D_E = [
  { key_group: 'C', target_pct: 100, due_date: '2026-12-24' },
  { key_group: 'numeric', target_pct: 96, due_date: '2026-12-24' },
];

exports.SQL = SQL;
exports.VISTA = VISTA;
exports.DEPENDE_DE = DEPENDE_DE;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── La meta ───────────────────────────────────────────────────────────────────────────────
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${METAS} (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id   uuid NOT NULL REFERENCES identity.tenants(id),
      key_group   text NOT NULL,
      target_pct  numeric(5,2) NOT NULL,
      due_date    date NOT NULL,
      owner_area  text NOT NULL,
      decision    text NOT NULL,
      valid_from  date NOT NULL,
      valid_to    date,
      created_at  timestamptz NOT NULL DEFAULT now(),
      created_by  uuid REFERENCES identity.users(id),
      updated_at  timestamptz NOT NULL DEFAULT now(),
      updated_by  uuid REFERENCES identity.users(id),
      CONSTRAINT customer_identity_goals_group_chk CHECK (key_group IN ('C', 'numeric')),
      CONSTRAINT customer_identity_goals_pct_chk   CHECK (target_pct > 0 AND target_pct <= 100),
      CONSTRAINT customer_identity_goals_dates_chk CHECK (valid_to IS NULL OR valid_to >= valid_from)
    )`);
  // Una meta vigente por grupo: dos a la vez no dicen contra cuál se mide.
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS ux_customer_identity_goals_vigente
      ON ${METAS} (tenant_id, key_group) WHERE valid_to IS NULL`);
  await knex.raw(`ALTER TABLE ${METAS} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${METAS} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${METAS}`);
  await knex.raw(`
    CREATE POLICY tenant_isolation ON ${METAS}
      USING (tenant_id = public.current_tenant_id())
      WITH CHECK (tenant_id = public.current_tenant_id())`);
  // Sólo lectura. El REVOKE hace falta: los privilegios por omisión de `commercial` le dan escritura a la
  // app sobre toda tabla nueva (lo encontró la prueba: el UPDATE pasaba).
  await knex.raw(`REVOKE ALL ON ${METAS} FROM app_runtime`);
  await knex.raw(`GRANT SELECT ON ${METAS} TO app_runtime`);

  const { rows: [t] } = await knex.raw('SELECT 1 AS hay FROM identity.tenants WHERE id = ?', [TENANT]);
  if (t) {
    await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]); // RLS forzada: sin esto no entra ni la dueña.
    for (const m of METAS_D_E) {
      await knex.raw(`
        INSERT INTO ${METAS} (tenant_id, key_group, target_pct, due_date, owner_area, decision, valid_from)
        SELECT ?, ?, ?, ?, 'Crédito y Cobranza', 'ALC.10 D-e, validada el 2026-12-14', '2026-12-14'
         WHERE NOT EXISTS (SELECT 1 FROM ${METAS} WHERE tenant_id = ? AND key_group = ?)`,
      [TENANT, m.key_group, m.target_pct, m.due_date, TENANT, m.key_group]);
    }
  }

  // ── La vista ──────────────────────────────────────────────────────────────────────────────
  const faltan = [];
  for (const rel of DEPENDE_DE) {
    const { rows: [r] } = await knex.raw('SELECT to_regclass(?) AS t', [rel]);
    if (!r.t) faltan.push(rel);
  }
  if (faltan.length) {
    console.log(`  [ALC.10.4.1] ${VISTA} NO se crea: faltan ${faltan.join(', ')}`);
    return;
  }
  await knex.raw(`CREATE OR REPLACE VIEW ${VISTA} WITH (security_invoker = true) AS ${SQL}`);
  await knex.raw(`COMMENT ON VIEW ${VISTA} IS '${COMENTARIO.replace(/'/g, "''")}'`);
  await knex.raw(`GRANT SELECT ON ${VISTA} TO app_runtime`);

  // Lo que la vista encontró al aplicarse: se DICE. Los activos por grupo no deben moverse con esta migración.
  const { rows } = await knex.raw(`
    SELECT key_group || ' ' || coalesce(resolution, 'no medido') AS que, count(*)::int AS n
      FROM ${VISTA} WHERE is_active GROUP BY 1 ORDER BY 1`);
  console.log(`  [ALC.10.4.1] activos: ${rows.map((r) => `${r.que} ${r.n}`).join(' · ') || 'ninguno'}`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS ${VISTA}`);
  await knex.raw(`DROP TABLE IF EXISTS ${METAS}`);
};
