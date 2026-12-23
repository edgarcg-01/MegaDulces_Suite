'use strict';
/**
 * `[MCP.79]` — La liquidación de la ruta vecinal cuenta TODOS los medios una sola vez y los cuadra
 * contra los tickets de Kepler (decisión de David, «cuenta una sola vez en la liquidación»; sí de
 * Edgar transmitido por David el 2026-12-23).
 *
 * Hasta hoy `commercial.load_guide_liquidations` sólo sabe de efectivo y transferencia, y cuadra el
 * efectivo contado contra el que el vendedor DECLARÓ. Una tarjeta, un cheque o una venta a crédito
 * no tienen dónde ir, y un error de captura del vendedor se lee como faltante.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-22) ─────────────────────────────────────────
 *  · 10 liquidaciones en toda la historia; ninguna fila nueva choca con los CHECK de abajo porque
 *    las columnas nuevas nacen NULL (modo anterior) y el CHECK de la nota conserva su forma vieja
 *    para ese modo.
 *  · Una liquidación con el efectivo completo se cerró con miles de pesos de «faltante» por un error
 *    de lo declarado: el cuadre nuevo es contra Kepler, no contra lo declarado.
 *
 * ── Qué hace ────────────────────────────────────────────────────────────────────────────────
 *  1. `commercial.presale_liquidation_settings` — la regla como dato (ley 5): tolerancia (D2, $1),
 *     tope arriba del cual autoriza la encargada (D3, $100) y los medios que se reciben (los del
 *     arqueo, mientras Ventas confirma). Un renglón por tenant, RLS forzado, sembrado.
 *  2. Columnas NULLABLE en la liquidación, sin default (no reescribe la tabla):
 *     `counted_media`, `kepler_difference`, `incident_type`, `authorized_by`, `rules`.
 *  3. CHECKs: los dos modos (todo NULL = modo anterior; todo lleno = modo nuevo, con `rules` que
 *     guarda la regla aplicada y si se midió y cuadró), la incidencia de la lista del arqueo y con
 *     nota, la autorización arriba del tope, y la nota del modo anterior SIN cambio.
 *
 * Idempotente: `hasTable`/`hasColumn`, y cada CHECK se quita antes de ponerse.
 *
 * @param { import("knex").Knex } knex
 */

const MEGA = '00000000-0000-0000-0000-00000000d01c';
const T = 'commercial.load_guide_liquidations';
const INCIDENCIAS = ['faltante_justificado', 'billete_falso', 'robo', 'error_cobro', 'otro'];
const MEDIOS = ['tarjeta', 'transferencia', 'creditos', 'cheques', 'retiros'];

const NOTA_ANTERIOR = `(cash_difference = 0 AND unexplained_difference = 0) OR NULLIF(btrim(notes), '') IS NOT NULL`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable('presale_liquidation_settings'))) {
    await knex.raw(`
      CREATE TABLE commercial.presale_liquidation_settings (
        tenant_id          uuid PRIMARY KEY,
        cash_tolerance     numeric(14,2) NOT NULL DEFAULT 1.00,
        authorization_cap  numeric(14,2) NOT NULL DEFAULT 100.00,
        media              jsonb NOT NULL DEFAULT '${JSON.stringify(MEDIOS)}'::jsonb,
        updated_at         timestamptz NOT NULL DEFAULT now(),
        updated_by         uuid,
        CONSTRAINT presale_liquidation_settings_topes_ck CHECK (cash_tolerance >= 0 AND authorization_cap >= cash_tolerance),
        CONSTRAINT presale_liquidation_settings_media_ck CHECK (jsonb_typeof(media) = 'array')
      )`);
    await knex.raw(`ALTER TABLE commercial.presale_liquidation_settings ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE commercial.presale_liquidation_settings FORCE ROW LEVEL SECURITY`);
    await knex.raw(`CREATE POLICY presale_liquidation_settings_tenant ON commercial.presale_liquidation_settings
      USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id())`);
    await knex.raw(`GRANT SELECT ON commercial.presale_liquidation_settings TO app_runtime`);
    await knex.raw(`COMMENT ON TABLE commercial.presale_liquidation_settings IS
      'MCP.79 — reglas del cuadre de la liquidación de ruta por tenant: tolerancia, tope de autorización y medios que se reciben.'`);
    await knex.raw(`COMMENT ON COLUMN commercial.presale_liquidation_settings.cash_tolerance IS
      'Pesos de diferencia contra los tickets de Kepler que se aceptan sin incidencia (redondeo).'`);
    await knex.raw(`COMMENT ON COLUMN commercial.presale_liquidation_settings.authorization_cap IS
      'Arriba de esta diferencia absoluta la liquidación la cierra quien autoriza en preventa (la encargada), no la cajera.'`);
  }
  await knex.raw(`INSERT INTO commercial.presale_liquidation_settings (tenant_id) VALUES (?) ON CONFLICT (tenant_id) DO NOTHING`, [MEGA]);

  const S = () => knex.schema.withSchema('commercial');
  const columnas = [
    ['counted_media', (t) => t.jsonb('counted_media')],
    ['kepler_difference', (t) => t.decimal('kepler_difference', 14, 2)],
    ['incident_type', (t) => t.string('incident_type', 32)],
    ['authorized_by', (t) => t.uuid('authorized_by')],
    ['rules', (t) => t.jsonb('rules')],
  ];
  for (const [nombre, def] of columnas) {
    if (!(await S().hasColumn('load_guide_liquidations', nombre))) {
      await S().alterTable('load_guide_liquidations', (t) => def(t));
    }
  }

  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${nombre}`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
  };
  // Los dos modos no se mezclan: o todo lo nuevo es NULL (liquidación anterior) o todo viene.
  await ck('load_guide_liquidations_modo_ck',
    `(counted_media IS NULL AND kepler_difference IS NULL AND rules IS NULL AND incident_type IS NULL)
     OR COALESCE(counted_media IS NOT NULL AND kepler_difference IS NOT NULL AND rules IS NOT NULL
         AND jsonb_typeof(counted_media) = 'object'
         AND rules->>'tolerance' IS NOT NULL AND rules->>'authorization_cap' IS NOT NULL
         AND jsonb_typeof(rules->'measured') = 'boolean' AND jsonb_typeof(rules->'balanced') = 'boolean', false)`);
  await ck('load_guide_liquidations_incidencia_ck',
    `incident_type IS NULL OR (incident_type IN (${INCIDENCIAS.map((i) => `'${i}'`).join(', ')}) AND NULLIF(btrim(notes), '') IS NOT NULL)`);
  // La nota: el modo anterior, igual que MCP.7. El nuevo: sin incidencia sólo si se MIDIÓ y cuadró dentro de la
  // tolerancia (con tickets sin total no se puede afirmar que cuadra, ADR-056).
  await ck('load_guide_liquidations_nota_ck',
    `(kepler_difference IS NULL AND (${NOTA_ANTERIOR}))
     OR (kepler_difference IS NOT NULL
         AND (incident_type IS NOT NULL
              OR COALESCE((rules->>'measured')::boolean AND (rules->>'balanced')::boolean
                  AND abs(kepler_difference) <= (rules->>'tolerance')::numeric, false)))`);
  await ck('load_guide_liquidations_autoriza_ck',
    `kepler_difference IS NULL OR authorized_by IS NOT NULL OR COALESCE(abs(kepler_difference) <= (rules->>'authorization_cap')::numeric, false)`);
  // En el modo anterior también hay tope (MCP.79): la columna guarda quién lo cerró arriba de él.
  await knex.raw(`COMMENT ON COLUMN ${T}.authorized_by IS
    'MCP.79 — quien cerró una diferencia arriba del tope (trae PREVENTA_DEVOLUCION_AUTORIZAR). NULL = no hizo falta.'`);

  await knex.raw(`COMMENT ON COLUMN ${T}.counted_media IS
    'MCP.79 — lo que la cajera recibió además del efectivo, por medio (tarjeta, transferencia, creditos, cheques, retiros). NULL = liquidación anterior.'`);
  await knex.raw(`COMMENT ON COLUMN ${T}.kepler_difference IS
    'MCP.79 — (efectivo contado + medios) − tickets de Kepler entregados. Negativo = faltó.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`; se niega si ya hay liquidaciones con medios. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (await knex.schema.withSchema('commercial').hasColumn('load_guide_liquidations', 'counted_media')) {
    const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${T} WHERE counted_media IS NOT NULL OR incident_type IS NOT NULL OR authorized_by IS NOT NULL`);
    if (rows[0].n > 0) throw new Error(`MCP.79 down: ${rows[0].n} liquidación(es) ya guardan medios; bajar las borraría.`);
  }
  for (const c of ['load_guide_liquidations_modo_ck', 'load_guide_liquidations_incidencia_ck', 'load_guide_liquidations_autoriza_ck', 'load_guide_liquidations_nota_ck']) {
    await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${c}`);
  }
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT load_guide_liquidations_nota_ck CHECK (${NOTA_ANTERIOR})`);
  for (const c of ['counted_media', 'kepler_difference', 'incident_type', 'authorized_by', 'rules']) {
    await knex.raw(`ALTER TABLE ${T} DROP COLUMN IF EXISTS ${c}`);
  }
  await knex.raw(`DROP TABLE IF EXISTS commercial.presale_liquidation_settings`);
};
