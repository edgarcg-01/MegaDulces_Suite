'use strict';
/**
 * `[PAM.1.1]` R1.2 — El acuerdo nace en el calendario: de dónde nace, qué activación es, qué mueve
 * y con qué medios se anuncia (ficha R1.2 de `FASE_PAM_PLAN_ANUAL_MERCADOTECNIA.md`, firmada por
 * Edgar el 2026-12-23; D8, D24, D25, D30 y D33–D36).
 *
 * ── Lo medido antes (sólo lectura, prod md) ─────────────────────────────────────────────────
 *  · `budget.campaigns`: 0 filas (2026-12-20). Sólo las da de alta quien tiene
 *    `PRESUPUESTOS_GESTIONAR` (D33: Dirección); pueden no tener fechas. Su servicio no borra filas,
 *    así que la llave hacia la campaña puede ser `RESTRICT` sin romper nada de Presupuesto.
 *  · No hay una tabla genérica de catálogos: `platform.business_definitions` es de preguntas y
 *    respuestas, no de listas. Cada lista va en su tabla para que una referencia no apunte a la
 *    lista equivocada.
 *
 * ── Qué crea, y por qué cada pieza ───────────────────────────────────────────────────────────
 *  1. Tres listas cortas con dueño (la jefatura de Mercadotecnia): activaciones con su «mueve» de
 *     origen, medios y motivos de oportunidad. Se siembran con lo firmado. Hasta PAM.1.3 se
 *     cambian con migración: la app sólo las lee.
 *  2. En el acuerdo, columnas NULL (lo de antes de R1.2 queda «sin clasificar», nunca inventado):
 *     de dónde nace, la campaña, el motivo y su nota, la activación, el «mueve», «sin medios» y
 *     quién clasificó y cuándo. Los CHECK hacen que la clasificación esté completa o no esté.
 *  3. Los medios de cada acuerdo, en su tabla (uno o varios).
 *  4. `budget.v_campaign_options`: lo que Presupuesto publica de sus campañas para otros módulos
 *     (ley 7), con `security_invoker` y sin el presupuesto.
 *
 * La temporada NO se guarda: sale de las fechas del acuerdo (R1.1 ya lee las temporadas).
 * La vista `commercial.v_promo_agreement_sellout` no lee ninguna columna nueva: no se recrea.
 *
 * Idempotente paso por paso: re-correrla deja lo mismo.
 *
 * @param { import("knex").Knex } knex
 */

const A = 'commercial.promo_agreements';
const MEDIOS_DEL_ACUERDO = 'commercial.promo_agreement_media';
const MUEVE = `('push','pull','piso','push_y_pull')`;
const TENANT_MD = '00000000-0000-0000-0000-00000000d01c';

const AUDITORIA = `
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid,
  deleted_at  timestamptz,
  deleted_by  uuid`;

/** D8, D24 y D25: la activación con el «mueve» que trae de origen. */
const ACTIVACIONES = [
  ['sembrado_rd_detalle', 'Sembrado en RD Detalle', 'push'],
  ['concurso_fuerza_ventas', 'Concurso de fuerza de ventas', 'push'],
  ['platica_coffee_break', 'Plática Coffee Break', 'push'],
  ['combo_changarrero', 'Combo changarrero', 'push'],
  ['combo_mayoreo', 'Combo de mayoreo', 'push'],
  ['top_52', 'TOP 52', 'pull'],
  ['folleto', 'Folleto', 'pull'],
  ['reel_patrocinado', 'Reel patrocinado', 'pull'],
  ['rifa', 'Rifa', 'pull'],
  ['remate', 'Remate', 'pull'],
  ['eventos_magistrales', 'Eventos magistrales', 'pull'],
  ['eventos_temporalidad', 'Eventos de temporalidad', 'pull'],
  ['degustacion', 'Degustación', 'pull'],
  ['precio_bajo_sin_apoyo', 'Precio bajo sin apoyo', 'pull'],
  ['capitania_marca', 'Capitanía de marca', 'piso'],
  ['cabecera', 'Cabecera', 'piso'],
  ['roba_espacios', 'Roba espacios', 'piso'],
  ['exhibicion_adicional', 'Exhibición adicional', 'piso'],
  ['combo_punto_venta', 'Combo en punto de venta', 'piso'],
  ['introduccion_producto_nuevo', 'Introducción de producto nuevo', 'push_y_pull'],
];

/** D35: los medios con los que arranca. */
const MEDIOS = [
  ['flyer_top', 'Flyer del TOP'],
  ['folleto', 'Folleto'],
  ['reel', 'Reel'],
  ['whatsapp', 'WhatsApp'],
  ['punto_venta', 'Punto de venta'],
];

/** D30 y D34: por qué nace una oportunidad. */
const MOTIVOS = [
  ['sobrexistencia', 'Sobrexistencia'],
  ['caducidad', 'Caducidad'],
  ['producto_nuevo', 'Producto nuevo'],
  ['baja_rotacion', 'Baja rotación'],
];

async function addColumn(knex, tabla, columna, ddl) {
  const [schema, table] = tabla.split('.');
  if (!(await knex.schema.withSchema(schema).hasColumn(table, columna))) {
    await knex.raw(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${ddl}`);
  }
}

async function dropColumn(knex, tabla, columna) {
  const [schema, table] = tabla.split('.');
  if (await knex.schema.withSchema(schema).hasColumn(table, columna)) {
    await knex.raw(`ALTER TABLE ${tabla} DROP COLUMN ${columna}`);
  }
}

/** Reemplaza un CHECK por nombre (DROP IF EXISTS + ADD): re-correrla deja lo mismo. */
async function ponerCheck(knex, tabla, nombre, expr) {
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

/** Agrega una llave foránea sólo si no existe (no se re-valida en cada corrida). */
async function ponerFk(knex, tabla, nombre, ddl) {
  const { rows } = await knex.raw(
    `SELECT 1 FROM pg_constraint WHERE conname = ? AND conrelid = ?::regclass`,
    [nombre, tabla],
  );
  if (!rows.length) await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} ${ddl}`);
}

async function rlsPorTenant(knex, tabla, grant) {
  await knex.raw(`ALTER TABLE ${tabla} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${tabla} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${tabla}`);
  await knex.raw(`
    CREATE POLICY tenant_isolation ON ${tabla}
      USING (tenant_id = public.current_tenant_id())
      WITH CHECK (tenant_id = public.current_tenant_id())`);
  await knex.raw(`GRANT ${grant} ON ${tabla} TO app_runtime`);
}

/** Una lista corta: código estable, nombre que ve la persona, orden y si sigue activa. */
async function crearLista(knex, tabla, extra = '') {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${tabla} (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id   uuid NOT NULL REFERENCES identity.tenants (id),
      code        varchar(40) NOT NULL,
      label       varchar(80) NOT NULL,${extra}
      sort_order  integer NOT NULL DEFAULT 0,
      active      boolean NOT NULL DEFAULT true,${AUDITORIA},
      CONSTRAINT ${tabla.split('.')[1]}_tenant_id_uk UNIQUE (tenant_id, id),
      CONSTRAINT ${tabla.split('.')[1]}_code_uk UNIQUE (tenant_id, code),
      CONSTRAINT ${tabla.split('.')[1]}_texto_chk CHECK (btrim(code) <> '' AND btrim(label) <> '')
    )`);
  // Sólo lectura para la app: la lista la cambia una migración hasta que exista su llave (PAM.1.3).
  await rlsPorTenant(knex, tabla, 'SELECT');
}

/** Siembra para el tenant de Mega Dulces, si existe en esta base. No pisa lo que ya esté. */
async function sembrar(knex, tabla, filas, conMueve) {
  for (const [i, f] of filas.entries()) {
    const [code, label, mueve] = f;
    const cols = conMueve ? 'tenant_id, code, label, moves_default, sort_order' : 'tenant_id, code, label, sort_order';
    const vals = conMueve ? '?, ?, ?, ?' : '?, ?, ?';
    const params = conMueve ? [code, label, mueve, (i + 1) * 10, TENANT_MD] : [code, label, (i + 1) * 10, TENANT_MD];
    await knex.raw(
      `INSERT INTO ${tabla} (${cols})
       SELECT t.id, ${vals} FROM identity.tenants t WHERE t.id = ?
       ON CONFLICT (tenant_id, code) DO NOTHING`,
      params,
    );
  }
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  // La siembra corre con el tenant puesto: la política de las listas exige `current_tenant_id()`.
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT_MD]);

  // 1 · Las tres listas.
  await crearLista(knex, 'commercial.mkt_activities', `
      moves_default varchar(12) CHECK (moves_default IS NULL OR moves_default IN ${MUEVE}),`);
  await crearLista(knex, 'commercial.mkt_media');
  await crearLista(knex, 'commercial.mkt_opportunity_reasons');
  await sembrar(knex, 'commercial.mkt_activities', ACTIVACIONES, true);
  await sembrar(knex, 'commercial.mkt_media', MEDIOS, false);
  await sembrar(knex, 'commercial.mkt_opportunity_reasons', MOTIVOS, false);

  // 2 · Lo que publica Presupuesto de sus campañas (ley 7): sin presupuesto, con RLS del que lee.
  await knex.raw(`
    CREATE OR REPLACE VIEW budget.v_campaign_options WITH (security_invoker = true) AS
    SELECT c.id, c.tenant_id, c.name, c.campaign_type, c.start_date, c.end_date, c.status
      FROM budget.campaigns c`);
  await knex.raw(`COMMENT ON VIEW budget.v_campaign_options IS
    '[PAM.1.1] Las campañas que otros módulos pueden elegir (Mercadotecnia). Sin el presupuesto.'`);
  await knex.raw(`GRANT SELECT ON budget.v_campaign_options TO app_runtime`);

  // 3 · La clasificación en el acuerdo. Todo NULL: lo de antes queda «sin clasificar».
  await addColumn(knex, A, 'origin', 'varchar(16)');
  await addColumn(knex, A, 'campaign_id', 'uuid');
  await addColumn(knex, A, 'opportunity_reason_id', 'uuid');
  await addColumn(knex, A, 'opportunity_note', 'varchar(300)');
  await addColumn(knex, A, 'activity_id', 'uuid');
  await addColumn(knex, A, 'moves', 'varchar(12)');
  await addColumn(knex, A, 'media_none', 'boolean NOT NULL DEFAULT false');
  await addColumn(knex, A, 'classified_by', 'uuid');
  await addColumn(knex, A, 'classified_by_username', 'varchar(80)');
  await addColumn(knex, A, 'classified_at', 'timestamptz');

  await ponerCheck(knex, A, 'promo_agreements_origin_chk',
    `origin IS NULL OR origin IN ('plan_proveedor','campana','oportunidad')`);
  await ponerCheck(knex, A, 'promo_agreements_moves_chk', `moves IS NULL OR moves IN ${MUEVE}`);
  // Completa o ausente: nunca una clasificación a medias.
  await ponerCheck(knex, A, 'promo_agreements_clasificacion_chk', `
    (origin IS NULL AND activity_id IS NULL AND moves IS NULL AND classified_at IS NULL
       AND campaign_id IS NULL AND opportunity_reason_id IS NULL AND opportunity_note IS NULL
       AND media_none = false)
    OR
    (origin IS NOT NULL AND activity_id IS NOT NULL AND moves IS NOT NULL AND classified_at IS NOT NULL)`);
  // Campaña ⇒ su campaña; oportunidad ⇒ su motivo y sin campaña; el motivo sólo en oportunidad.
  await ponerCheck(knex, A, 'promo_agreements_origen_chk', `
    (origin IS DISTINCT FROM 'campana' OR campaign_id IS NOT NULL)
    AND (origin IS DISTINCT FROM 'oportunidad' OR (opportunity_reason_id IS NOT NULL AND campaign_id IS NULL))
    AND (opportunity_reason_id IS NULL OR origin = 'oportunidad')
    AND (opportunity_note IS NULL OR origin = 'oportunidad')`);

  await ponerFk(knex, A, 'promo_agreements_activity_fk',
    `FOREIGN KEY (tenant_id, activity_id) REFERENCES commercial.mkt_activities (tenant_id, id)`);
  await ponerFk(knex, A, 'promo_agreements_opportunity_reason_fk',
    `FOREIGN KEY (tenant_id, opportunity_reason_id) REFERENCES commercial.mkt_opportunity_reasons (tenant_id, id)`);
  // RESTRICT, no SET NULL: en una llave compuesta, SET NULL vaciaría también `tenant_id`.
  await ponerFk(knex, A, 'promo_agreements_campaign_fk',
    `FOREIGN KEY (tenant_id, campaign_id) REFERENCES budget.campaigns (tenant_id, id) ON DELETE RESTRICT`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_promo_agreements_campaign
                    ON ${A} (tenant_id, campaign_id) WHERE campaign_id IS NOT NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_promo_agreements_activity
                    ON ${A} (tenant_id, activity_id) WHERE activity_id IS NOT NULL`);

  // 4 · Los medios de cada acuerdo.
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${MEDIOS_DEL_ACUERDO} (
      id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id     uuid NOT NULL,
      agreement_id  uuid NOT NULL,
      medium_id     uuid NOT NULL,
      created_at    timestamptz NOT NULL DEFAULT now(),
      created_by    uuid,
      CONSTRAINT promo_agreement_media_uk UNIQUE (tenant_id, agreement_id, medium_id),
      CONSTRAINT promo_agreement_media_agreement_fk FOREIGN KEY (tenant_id, agreement_id)
        REFERENCES ${A} (tenant_id, id) ON DELETE CASCADE,
      CONSTRAINT promo_agreement_media_medium_fk FOREIGN KEY (tenant_id, medium_id)
        REFERENCES commercial.mkt_media (tenant_id, id)
    )`);
  // Se reemplazan juntos mientras el acuerdo es borrador: por eso DELETE.
  await rlsPorTenant(knex, MEDIOS_DEL_ACUERDO, 'SELECT, INSERT, DELETE');
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP TABLE IF EXISTS ${MEDIOS_DEL_ACUERDO}`);
  for (const c of ['promo_agreements_campaign_fk', 'promo_agreements_opportunity_reason_fk', 'promo_agreements_activity_fk',
    'promo_agreements_origen_chk', 'promo_agreements_clasificacion_chk', 'promo_agreements_moves_chk', 'promo_agreements_origin_chk']) {
    await knex.raw(`ALTER TABLE ${A} DROP CONSTRAINT IF EXISTS ${c}`);
  }
  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_promo_agreements_campaign`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_promo_agreements_activity`);
  for (const col of ['classified_at', 'classified_by_username', 'classified_by', 'media_none', 'moves', 'activity_id',
    'opportunity_note', 'opportunity_reason_id', 'campaign_id', 'origin']) {
    await dropColumn(knex, A, col);
  }
  await knex.raw(`DROP VIEW IF EXISTS budget.v_campaign_options`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.mkt_opportunity_reasons`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.mkt_media`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.mkt_activities`);
};
