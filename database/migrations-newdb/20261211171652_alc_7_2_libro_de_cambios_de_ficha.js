'use strict';
/**
 * `[ALC.7.2]` — **El libro del CAMBIO de una ficha de cliente** (la U del ciclo). Plan:
 * `docs/IMPLEMENTACION/FASES/FASE_ALC_ANEXO_CONCENTRADOR_2026-12-03.md` §7.4 (el acto **U**) y D27,
 * firmada por Edgar el 2026-12-11: **sólo identidad**.
 *
 * ── Qué se puede cambiar, y qué NO (D27) ─────────────────────────────────────────────────────
 * Sólo las casillas de **identidad** de `md.kdud`: nombre, dirección, CP, los tres teléfonos, RFC,
 * CURP y email. **Quedan fuera** vendedor, grupo, zona, límite de crédito, plazo y descuento,
 * aunque el vendedor sea el que más diverge entre bases (351 de las 2,802 claves que viven en dos o
 * más, medido el 2026-12-11). Dos razones: mueven dinero o la relación comercial, y su divergencia
 * **puede ser legítima** —a un cliente lo puede atender otro vendedor en Morelia que en La Piedad—,
 * así que igualarlas desde la Suite cambiaría a quién le toca la comisión.
 * La lista vive en UN lugar, `CASILLAS_IDENTIDAD` de `libs/platform-core/.../ficha-cliente.sink.ts`,
 * y una prueba la cruza letra por letra contra el archivo del GRANT.
 *
 * ── Por qué una pieza nueva, habiendo buscado antes (ley 9) ──────────────────────────────────
 *   · `commercial.customer_status_changes` (el libro de la baja, `[ALC.7.13]`) — es el libro de
 *     **otro acto**: su `action` es `baja`/`reactivacion` y **no tiene dónde guardar qué casilla
 *     cambió, qué decía antes y qué dice ahora**. Meter el cambio ahí sería ensanchar una máquina
 *     de estados con un evento que no es suyo.
 *   · `commercial.customers` — cubre **1,542 de 3,176** claves del maestro (48.6 %) y es la ficha
 *     de la Suite, no el libro del acto. Guardar ahí el cambio pierde el valor anterior.
 *   · `finance.customer_phone_changes` (`[CXC.48]`) — **sí resolvió esta forma**: una fila **por
 *     sucursal**, con el valor anterior y el nuevo. De ahí se toma la forma; ver abajo por qué no
 *     se extiende esa tabla.
 *
 * ── Una fila por (casilla × sucursal), no por acto ───────────────────────────────────────────
 * El valor anterior **no es uno**: es el de cada base. Medido el 2026-12-11 sobre las 2,802 claves
 * que viven en dos o más bases, difieren el nombre en 202, la dirección en 178, el RFC en 244 y el
 * teléfono en 101. Un libro con un solo `old_value` tendría que elegir una base y mentir sobre las
 * otras ocho. Las filas de un mismo acto se agrupan por `request_id`.
 *
 * ── Lo que esta migración NO hace ────────────────────────────────────────────────────────────
 * ⚠️ **No escribe en Kepler.** El GRANT de `UPDATE` sobre las once casillas de identidad
 * (`ops/prod/kepler-grants/alc72_cambio_ficha_cliente.sql`) **no se ha corrido**. Por eso toda fila
 * nace `kepler_status = 'pendiente'`: el libro dice la verdad —en Kepler la ficha sigue diciendo lo
 * de antes— en vez de pintarlo de verde (ley 12).
 *
 * ── La deuda que se declara, y cómo no deja un hueco ─────────────────────────────────────────
 * ⚠️ El teléfono (`c7`) queda cubierto por **dos** libros: éste y `finance.customer_phone_changes`,
 * que tiene **0 filas** y nunca se ejerció en prod. No se funden hoy porque `finance` y `commercial`
 * no se importan entre sí (límites de Nx, ley 7) y porque `[CXC.48]` tiene nueve pruebas sobre el
 * suyo. Para que no haya dos verdades al LEER, la vista `v_customer_field_changes` une los dos:
 * una sola lectura aunque haya dos escrituras. Fundirlos es deuda con nombre (ley 9).
 */

const TABLA = 'customer_field_changes';
const VISTA = 'v_customer_field_changes';
const VIGENTE = 'v_customer_field_last';

// ⛔ La misma lista que `CASILLAS_IDENTIDAD` en libs/platform-core/src/lib/kepler/ficha-cliente.sink.ts
// y que el archivo del GRANT. Si cambia una, cae la prueba que las cruza.
const CASILLAS = ['c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11', 'c27', 'c30'];
const ESTADOS_KEPLER = ['pendiente', 'aplicado', 'ya_estaba', 'no_esta', 'omitido', 'rechazado'];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) {
    await knex.schema.withSchema('commercial').createTable(TABLA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      // Agrupa las casillas y las bases de UN mismo acto.
      t.uuid('request_id').notNullable();
      // La llave del maestro, no la de la Suite: alcanza a las 3,176 claves.
      t.text('erp_customer_code').notNullable();
      t.uuid('customer_id').references('id').inTable('commercial.customers');
      // El código de dos dígitos de la sucursal, el mismo de commercial.kepler_push_switch.
      t.text('branch').notNullable();
      t.text('field').notNullable();
      // Lo que decía ESA base. NULL = no se pudo leer; '' = estaba vacía. No se dibuja un cero.
      t.text('old_value');
      t.text('new_value').notNullable();
      t.text('reason').notNullable();              // ley 3: cada cambio dice por qué
      t.text('kepler_status').notNullable().defaultTo('pendiente');
      t.text('kepler_mark');                       // la marca idempotente de la rebanada 2
      t.timestamp('kepler_applied_at', { useTz: true });
      t.text('kepler_note');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by').notNullable();          // ley 3: y quién
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
    });
  }

  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_field_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_field_ck
                    CHECK (field IN (${lista(CASILLAS)}))`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_kepler_status_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_kepler_status_ck
                    CHECK (kepler_status IN (${lista(ESTADOS_KEPLER)}))`);
  // Un motivo vacío no es un motivo.
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_reason_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_reason_ck
                    CHECK (length(btrim(reason)) >= 3)`);
  // Un cambio que no cambia nada no se asienta.
  await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_cambia_ck`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${TABLA}_cambia_ck
                    CHECK (old_value IS NULL OR old_value IS DISTINCT FROM new_value)`);

  // Ley 6: repetir el acto no duplica. Una casilla, una base, un acto.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${TABLA}_acto
                    ON commercial.${TABLA} (tenant_id, request_id, branch, field)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${TABLA}_marca
                    ON commercial.${TABLA} (tenant_id, kepler_mark) WHERE kepler_mark IS NOT NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${TABLA}_clave
                    ON commercial.${TABLA} (tenant_id, erp_customer_code, created_at DESC)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${TABLA}_kepler_pendiente
                    ON commercial.${TABLA} (tenant_id, created_at)
                    WHERE kepler_status = 'pendiente'`);

  // Ley 8: el aislamiento por tenant se prueba, no se supone.
  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON commercial.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON commercial.${TABLA}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  // Ley 3: lo asentado no se edita ni se borra. El UPDATE es sólo para asentar el resultado de
  // Kepler, que llega después del acto.
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON commercial.${TABLA} TO app_runtime`);
  // ⛔ No conceder NO es quitar: el esquema da arwd por omisión (lección de [ALC.7.13b]).
  await knex.raw(`REVOKE DELETE, TRUNCATE ON commercial.${TABLA} FROM app_runtime`);

  // ── Una sola lectura, aunque haya dos libros ───────────────────────────────────────────────
  // El del teléfono (`[CXC.48]`, 0 filas) se mapea a esta forma. Fundirlos es deuda declarada.
  await knex.raw(`
    CREATE OR REPLACE VIEW commercial.${VISTA}
    WITH (security_invoker = true) AS
    SELECT f.tenant_id, f.erp_customer_code, f.branch, f.field,
           f.old_value, f.new_value, f.reason,
           f.kepler_status, f.kepler_applied_at,
           f.created_at, f.created_by::text AS created_by, 'ficha'::text AS origen
      FROM commercial.${TABLA} f
     UNION ALL
    SELECT p.tenant_id, p.cliente_code, p.sucursal, 'c7'::text,
           p.telefono_anterior, p.telefono_nuevo, NULL::text,
           CASE WHEN p.estado = 'aplicado' THEN 'aplicado' ELSE 'pendiente' END,
           NULL::timestamptz,
           p.created_at, p.created_by, 'telefono'::text
      FROM finance.customer_phone_changes p
  `);
  await knex.raw(`GRANT SELECT ON commercial.${VISTA} TO app_runtime`);

  // ── Lo que dice HOY cada casilla, según el último acto asentado ───────────────────────────
  // Una casilla sin fila nunca se cambió desde la Suite: su verdad es la del ODS.
  await knex.raw(`
    CREATE OR REPLACE VIEW commercial.${VIGENTE}
    WITH (security_invoker = true) AS
    SELECT DISTINCT ON (c.tenant_id, c.erp_customer_code, c.branch, c.field)
           c.tenant_id, c.erp_customer_code, c.branch, c.field,
           c.new_value AS value, c.old_value AS previous_value,
           c.kepler_status, c.created_at AS since, c.created_by, c.origen
      FROM commercial.${VISTA} c
     ORDER BY c.tenant_id, c.erp_customer_code, c.branch, c.field, c.created_at DESC
  `);
  await knex.raw(`GRANT SELECT ON commercial.${VIGENTE} TO app_runtime`);

  // ── Lo que quedó, dicho en voz alta ───────────────────────────────────────────────────────
  const n = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${TABLA}`);
  const u = await knex.raw(`SELECT count(*)::int AS n FROM commercial.${VISTA}`);
  const d = await knex.raw(
    `SELECT count(*)::int AS n FROM information_schema.role_table_grants
      WHERE table_schema = 'commercial' AND table_name = '${TABLA}'
        AND grantee = 'app_runtime' AND privilege_type = 'DELETE'`,
  );
  if (d.rows[0].n !== 0) throw new Error(`[ALC.7.2] app_runtime conserva DELETE sobre ${TABLA}: el libro se podria borrar`);
  console.log(`[ALC.7.2] libro de cambios de ficha: ${n.rows[0].n} filas propias · ${u.rows[0].n} con el libro del telefono`);
  console.log('[ALC.7.2] casillas permitidas (D27, solo identidad): ' + CASILLAS.join(', '));
  console.log('[ALC.7.2] ⚠️ NO escribe en Kepler todavia: toda fila nace kepler_status=pendiente (falta el GRANT alc72)');
};

exports.down = async function down(knex) {
  await knex.raw(`DROP VIEW IF EXISTS commercial.${VIGENTE}`);
  await knex.raw(`DROP VIEW IF EXISTS commercial.${VISTA}`);
  await knex.schema.withSchema('commercial').dropTableIfExists(TABLA);
};
