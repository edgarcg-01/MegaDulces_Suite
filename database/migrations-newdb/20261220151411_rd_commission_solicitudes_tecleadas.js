'use strict';
/**
 * `[RD.C2.4]` — **Las solicitudes de gasto de comisiones que se teclearon, por catorcena.**
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────
 * La comisión no se paga desde la corrida: Prevención teclea en la Suite una solicitud de gasto
 * por sucursal y tipo (concepto Kepler 110, «COMISIONES DE VENTAS», cuenta 611-002), con un
 * renglón por persona copiado del Excel de Comercial, y al firmarse viaja a Kepler. La pantalla
 * de ensayo (`/comercial/comisiones/solicitudes`) pone al lado lo que la Suite habría generado
 * con la corrida, para que cada diferencia se explique antes de dejar de teclear.
 *
 * Comercial no importa Finanzas (límites de Nx, ADR-028): la lectura cruza por `analytics`,
 * como `v_rd_commission_contrast`.
 *
 * ── Lo medido antes (sólo lectura, 2026-12-20) ───────────────────────────────────────────────
 *  · Las solicitudes de comisiones las captura Prevención 2 o 3 días después del cierre de la
 *    catorcena (el día que se paga). Ninguna se capturó más de 14 días después del cierre.
 *  · El renglón tecleado NO dice a quién se paga (no hay columna de persona), y el proyecto y el
 *    departamento NO son estables por sucursal y tipo: la misma ruta directa se cargó a dos
 *    proyectos distintos en catorcenas seguidas. Por eso esta vista NO empareja nada: sólo
 *    entrega lo tecleado de la catorcena, y quien compara elige la pareja en la pantalla.
 *
 * ── La regla de la catorcena, declarada ─────────────────────────────────────────────────────
 * Una solicitud pertenece a la catorcena cuyo cierre es el ÚLTIMO anterior al día en que se
 * capturó (zona de México): `date_to < día_captura <= date_to + 14`. Los cierres van cada 14
 * días, así que cada solicitud cae en una sola catorcena. Una capturada con más de 14 días de
 * retraso caería en la siguiente: la pantalla la mostraría ahí, a la vista, no la escondería.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const VIEW = 'analytics.v_rd_commission_solicitudes_tecleadas';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`
    CREATE OR REPLACE VIEW ${VIEW} AS
    SELECT e.tenant_id,
           p.id                    AS period_id,
           e.id                    AS proof_id,
           e.folio_solicitud,
           e.sucursal,
           e.status,
           e.created_at,
           e.comentarios,
           e.importe,
           e.kepler_expense_folio,
           e.kepler_expense_status,
           l.line_no,
           l.amount,
           l.project_code,
           l.department_code
      FROM finance.expense_proofs e
      JOIN finance.expense_proof_lines l
        ON l.proof_id = e.id AND l.tenant_id = e.tenant_id
      JOIN commercial.commission_periods p
        ON p.tenant_id = e.tenant_id
       AND p.deleted_at IS NULL
       AND (e.created_at AT TIME ZONE 'America/Mexico_City')::date >  p.date_to
       AND (e.created_at AT TIME ZONE 'America/Mexico_City')::date <= p.date_to + 14
     -- 110 es la clave del concepto «COMISIONES DE VENTAS» en el catálogo de Kepler: identifica
     -- el concepto, no es una regla de negocio. Trae también telemarketing (mismo concepto), que
     -- este motor no calcula: la pantalla lo deja «sin pareja», a la vista.
     WHERE l.concept_code = '110'`);
  await knex.raw(`ALTER VIEW ${VIEW} SET (security_invoker = true)`);
  await knex.raw(`GRANT SELECT ON ${VIEW} TO app_runtime`);
  await knex.raw(`COMMENT ON VIEW ${VIEW} IS
    'RD.C2.4 - los renglones de las solicitudes de gasto de comisiones (concepto Kepler 110) que se teclearon, asignados a la catorcena cuyo cierre es el ultimo anterior al dia de captura. No empareja con la corrida: el renglon tecleado no dice a quien se paga.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS ${VIEW}`);
};
