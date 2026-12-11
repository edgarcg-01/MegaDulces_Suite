'use strict';
/**
 * `[ALC.7.13]` — **El libro de la baja de un cliente.** Plan:
 * `docs/IMPLEMENTACION/FASES/FASE_ALC_ANEXO_CONCENTRADOR_2026-12-03.md` §7.12 (D25, opción **a**,
 * firmada por Edgar el 2026-12-11) y §7.4 (el acto **D**).
 *
 * ── Por qué una pieza nueva, habiendo buscado antes (ley 9) ──────────────────────────────────
 * Se revisaron las tres candidatas y ninguna sirve:
 *   · `commercial.customers.active` / `deleted_at` — **dos** marcas para lo mismo, que ya discrepan
 *     en 1 fila, y la tabla cubre **1,542 de 3,176** claves del maestro (48.6 %). Dar de baja ahí
 *     deja fuera a la mitad de los clientes y no sale de la Suite.
 *   · `commercial.customer_kepler_attempts` — su `request_id` es **NOT NULL** y apunta a la
 *     solicitud de alta; sólo **103** de las 3,176 claves nacieron de una.
 *   · `md.kdud` — **no tiene casilla de estatus**: medido el 2026-12-11, `c20`…`c23` están vacías en
 *     las 24,888 filas y ni `c12` (vendedor) ni `c13` (lista de precio) traen un centinela.
 *
 * ── Qué es, entonces ─────────────────────────────────────────────────────────────────────────
 * El **libro del acto**, no una copia del maestro: una fila por baja o reactivación, con su motivo
 * y quién, llaveada por la **clave de Kepler** (`kdud.c2`) y no por el `id` de la Suite, para que
 * alcance a las 3,176 claves y no al 48.6 %. Las claves sin ningún evento están **activas**: no se
 * siembra una fila por cliente (eso sería copiar la tabla, ⛔ regla 2).
 *
 * ── Ley 3: es una máquina de estados, y lo asentado no se edita ──────────────────────────────
 * Una baja no se borra ni se corrige: se **revierte** con una reactivación, que es otra fila. Por
 * eso la tabla **no tiene `deleted_at`** y el `UPDATE` que se concede es únicamente para asentar el
 * resultado de Kepler (`kepler_*`), que llega después del acto. El estado vigente **se deriva**
 * (ley 2): es el último evento por clave, en `v_customer_status`; no se materializa en ningún lado,
 * así que no hay dos lugares que puedan discrepar.
 *
 * ── Lo que esta migración NO hace, y hay que decirlo ─────────────────────────────────────────
 * ⚠️ **No apaga nada en Kepler.** La opción (a) de D25 pide que la baja apague el efecto —límite en
 * 0 y vendedor vacío— por `UPDATE` casilla por casilla. Eso necesita un GRANT que **no existe**
 * (`ops/prod/kepler-grants/` no tiene ninguno que conceda `UPDATE` sobre `md.kdud` fuera de `c7`) y
 * va en la rebanada siguiente. Por eso `kepler_status` nace en `'pendiente'` para toda fila: el
 * libro dice la verdad —el cliente sigue pudiendo comprar en Kepler— en vez de pintarlo de verde.
 * ⚠️ Y el único camino de `UPDATE` a Kepler que existe, el del teléfono (`[CXC.48]`), **nunca se
 * ejerció**: `finance.customer_phone_changes` tiene **0 filas** con su interruptor encendido en las
 * nueve. O sea que la mecánica de (a) no tiene todavía una sola prueba de vida en prod.
 */

const TABLA = 'customer_status_changes';
const VISTA = 'v_customer_status';
const ACCIONES = ['baja', 'reactivacion'];
const ESTADOS_KEPLER = ['pendiente', 'aplicado', 'parcial', 'omitido', 'rechazado'];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) {
    await knex.schema.withSchema('commercial').createTable(TABLA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      // La llave del maestro, no la de la Suite: alcanza a las 3,176 claves.
      t.text('erp_customer_code').notNullable();
      // Liga opcional a la fila de la Suite, cuando esa clave tiene una (1,542 de 3,176 hoy).
      t.uuid('customer_id').references('id').inTable('commercial.customers');
      t.text('action').notNullable();
      t.text('reason').notNullable();              // ley 3: cada cambio dice por qué
      t.text('kepler_status').notNullable().defaultTo('pendiente');
      t.text('kepler_mark');                       // SUITE CB-<8>, la marca idempotente de la rebanada 2
      t.timestamp('kepler_applied_at', { useTz: true });
      t.text('kepler_note');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by').notNullable();          // ley 3: y quién
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
    });
  }

  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_action_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_action_ck
                    CHECK (action IN (${lista(ACCIONES)}))`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_kepler_status_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_kepler_status_ck
                    CHECK (kepler_status IN (${lista(ESTADOS_KEPLER)}))`);
  // Un motivo vacío no es un motivo.
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_reason_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_reason_ck
                    CHECK (length(btrim(reason)) >= 3)`);

  // Repetir el acto no duplica: la marca es única por tenant (invariante I4).
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${TABLA}_marca
                    ON commercial.${TABLA} (tenant_id, kepler_mark) WHERE kepler_mark IS NOT NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${TABLA}_clave
                    ON commercial.${TABLA} (tenant_id, erp_customer_code, created_at DESC)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${TABLA}_kepler_pendiente
                    ON commercial.${TABLA} (tenant_id, created_at)
                    WHERE kepler_status IN ('pendiente', 'parcial')`);

  // Ley 8: el aislamiento por tenant se prueba, no se supone.
  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON commercial.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON commercial.${TABLA}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  // Sin DELETE a propósito (ley 3): una baja se revierte con otra fila, no se borra.
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON commercial.${TABLA} TO app_runtime`);

  // ── El estado vigente se DERIVA del último evento (ley 2) ──────────────────────────────────
  // Sólo aparecen las claves que tienen al menos un evento. Una clave sin fila está ACTIVA: ésa es
  // la lectura correcta y evita sembrar 3,176 filas, que sería copiar el maestro.
  await knex.raw(`
    CREATE OR REPLACE VIEW commercial.${VISTA}
    WITH (security_invoker = true) AS
    SELECT DISTINCT ON (e.tenant_id, e.erp_customer_code)
           e.tenant_id,
           e.erp_customer_code,
           e.customer_id,
           CASE WHEN e.action = 'baja' THEN 'baja' ELSE 'activo' END AS status,
           e.action        AS last_action,
           e.reason        AS last_reason,
           e.created_at    AS since,
           e.created_by    AS by_user,
           e.kepler_status,
           e.kepler_applied_at,
           e.kepler_note,
           e.id            AS last_event_id
      FROM commercial.${TABLA} e
     ORDER BY e.tenant_id, e.erp_customer_code, e.created_at DESC, e.id DESC
  `);
  await knex.raw(`GRANT SELECT ON commercial.${VISTA} TO app_runtime`);

  // ── Lo que quedó, dicho en voz alta ────────────────────────────────────────────────────────
  const n = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${TABLA}`);
  const v = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${VISTA}`);
  console.log(`[ALC.7.13] libro de bajas: ${n.rows[0].n} eventos · ${v.rows[0].n} claves con estado`);
  console.log('[ALC.7.13] ⚠️ el efecto en Kepler NO se aplica todavía: toda fila nace kepler_status=pendiente');
};

exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS commercial.${VISTA}`);
  await knex.schema.withSchema('commercial').dropTableIfExists(TABLA);
};
