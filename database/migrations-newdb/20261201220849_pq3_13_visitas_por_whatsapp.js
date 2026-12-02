'use strict';
/**
 * `[PQ.3.13]` — Compras › Proveedores › Citas › **Visitas por WhatsApp** (anexo C §10.4 y §10.25; DC20, DC21, DC57–DC60).
 *
 * Cuatro tablas de dato propio (decisiones de personas: nada de esto vive en Kepler ni en un feed):
 *   · `commercial.supplier_visit_hours` — el horario de visitas de quien recibe (DC21): día ISO y horas de México. Guardar
 *     reemplaza el horario: lo anterior se quita con fecha (`removed_at`), no se borra.
 *   · `commercial.supplier_executives` — el ejecutivo del proveedor (DC58: UNO por proveedor), nombre y WhatsApp. Se
 *     corrige en su lugar y queda quién y cuándo.
 *   · `commercial.supplier_visit_offers` — cada oferta de horarios: quién la pidió (el proveedor, o Mega Dulces con
 *     motivo), quién recibe, a quién se le mandó (nombre y WhatsApp COMO SE MANDARON) y el mensaje. Espera → agendada
 *     (con su reunión de Citas) o cancelada (con nota). «Vencida» no se guarda: se deriva de que sus horarios pasaron.
 *   · `commercial.supplier_visit_offer_slots` — los tres horarios ofrecidos (DC60). Mientras la oferta espera, apartan
 *     el horario de quien recibe (DC57): la regla está en el dominio, que no los vuelve a ofrecer.
 *
 * ── Lo medido antes (sólo lectura, pg-prod 7688376744939610156, 2026-12-01) ───────────────────────────────────────
 *  · 9 reuniones en Citas (todas citas con ejecutivo, 1 organizador); 15 personas activas agendan Citas.
 *  · 0 horarios de visita, 0 ofertas: hoy ninguna visita se coordina desde la Suite.
 *  · Del ejecutivo no hay nada: `kdxd.c7` trae un teléfono en 146 de 1,044 claves del catálogo (forma de teléfono, sin
 *    probar que sea del ejecutivo); `finance.supplier_collection_contacts` (13) es de COBRANZA, otra persona.
 *
 * Tablas nuevas: `tenant_id` + auditoría + RLS forzado (regla 18). `app_runtime`: SELECT/INSERT/UPDATE; el DELETE que
 * dan los privilegios por omisión del esquema se REVOCA: aquí nada se borra. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TABLAS = ['supplier_visit_hours', 'supplier_executives', 'supplier_visit_offers', 'supplier_visit_offer_slots'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const hay = (await knex.raw(`SELECT to_regclass('commercial.supplier_meetings') IS NOT NULL AS m,
                                      to_regclass('commercial.supplier_agreements') IS NOT NULL AS a`)).rows[0];
  if (!hay.m || !hay.a) throw new Error('[PQ.3.13] Faltan commercial.supplier_meetings o supplier_agreements: aplica antes sus migraciones.');

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS commercial.supplier_visit_hours (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id   uuid NOT NULL,
      user_id     uuid NOT NULL,
      weekday     smallint NOT NULL,
      start_time  time NOT NULL,
      end_time    time NOT NULL,
      created_by  text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      removed_by  text,
      removed_at  timestamptz,
      CONSTRAINT supplier_visit_hours_weekday_chk CHECK (weekday BETWEEN 1 AND 7),
      CONSTRAINT supplier_visit_hours_rango_chk CHECK (end_time > start_time),
      CONSTRAINT supplier_visit_hours_quitado_chk CHECK ((removed_at IS NULL) = (removed_by IS NULL))
    )`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_supplier_visit_hours_persona ON commercial.supplier_visit_hours (tenant_id, user_id) WHERE removed_at IS NULL`);

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS commercial.supplier_executives (
      id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id      uuid NOT NULL,
      supplier_code  text NOT NULL,
      name           text NOT NULL,
      whatsapp       text,
      created_by     text NOT NULL,
      created_at     timestamptz NOT NULL DEFAULT now(),
      updated_by     text,
      updated_at     timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT supplier_executives_name_chk CHECK (btrim(name) <> '' AND char_length(name) <= 120),
      -- Normalizado: 52 + 10 dígitos (el mismo \`normalizarWhatsApp\` del aviso de pago).
      CONSTRAINT supplier_executives_whatsapp_chk CHECK (whatsapp IS NULL OR whatsapp ~ '^52[0-9]{10}$')
    )`);
  // DC58: uno por proveedor.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_supplier_executives_proveedor ON commercial.supplier_executives (tenant_id, supplier_code)`);

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS commercial.supplier_visit_offers (
      id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id           uuid NOT NULL,
      supplier_code       text NOT NULL,
      kind                text NOT NULL,
      work_plan_year      smallint,
      origin              text NOT NULL,
      reason              text,
      host_user_id        uuid NOT NULL,
      executive_name      text NOT NULL,
      executive_whatsapp  text,
      message             text NOT NULL,
      status              text NOT NULL DEFAULT 'waiting',
      meeting_id          uuid,
      agreement_id        uuid,
      closed_at           timestamptz,
      closed_by           text,
      closing_note        text,
      created_by          text NOT NULL,
      created_at          timestamptz NOT NULL DEFAULT now(),
      updated_by          text,
      updated_at          timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT supplier_visit_offers_tenant_id_key UNIQUE (tenant_id, id),
      CONSTRAINT fk_supplier_visit_offers_meeting FOREIGN KEY (tenant_id, meeting_id)
        REFERENCES commercial.supplier_meetings (tenant_id, id) ON DELETE RESTRICT,
      CONSTRAINT fk_supplier_visit_offers_agreement FOREIGN KEY (tenant_id, agreement_id)
        REFERENCES commercial.supplier_agreements (tenant_id, id) ON DELETE RESTRICT,
      CONSTRAINT supplier_visit_offers_kind_chk CHECK (kind IN ('executive', 'business_review', 'work_plan')),
      -- El plan de trabajo lleva su año (como en Citas, DC12); los demás tipos, no.
      CONSTRAINT supplier_visit_offers_plan_chk CHECK (COALESCE((kind = 'work_plan') = (work_plan_year IS NOT NULL), false)),
      CONSTRAINT supplier_visit_offers_origin_chk CHECK (origin IN ('supplier', 'mega_dulces')),
      -- ⚠️ Un CHECK que da NULL deja pasar la fila (la trampa de PQ.3.2): COALESCE(…, false) lo vuelve rechazo.
      CONSTRAINT supplier_visit_offers_reason_chk CHECK (COALESCE(
        (origin <> 'mega_dulces' OR btrim(coalesce(reason, '')) <> '') AND (reason IS NULL OR char_length(reason) <= 500), false)),
      CONSTRAINT supplier_visit_offers_executive_chk CHECK (btrim(executive_name) <> '' AND char_length(executive_name) <= 120),
      CONSTRAINT supplier_visit_offers_whatsapp_chk CHECK (executive_whatsapp IS NULL OR executive_whatsapp ~ '^52[0-9]{10}$'),
      CONSTRAINT supplier_visit_offers_status_chk CHECK (status IN ('waiting', 'scheduled', 'cancelled')),
      CONSTRAINT supplier_visit_offers_agendada_chk CHECK ((status = 'scheduled') = (meeting_id IS NOT NULL)),
      CONSTRAINT supplier_visit_offers_cerrada_chk CHECK (COALESCE(
        (status = 'waiting') = (closed_at IS NULL)
        AND (closed_at IS NULL) = (closed_by IS NULL)
        AND ((status = 'cancelled') = (closing_note IS NOT NULL))
        AND (closing_note IS NULL OR btrim(closing_note) <> ''),
        false))
    )`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_supplier_visit_offers_espera ON commercial.supplier_visit_offers (tenant_id, host_user_id) WHERE status = 'waiting'`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_supplier_visit_offers_cerradas ON commercial.supplier_visit_offers (tenant_id, closed_at DESC) WHERE status <> 'waiting'`);

  await knex.raw(`
    CREATE TABLE IF NOT EXISTS commercial.supplier_visit_offer_slots (
      id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id  uuid NOT NULL,
      offer_id   uuid NOT NULL,
      position   smallint NOT NULL,
      starts_at  timestamptz NOT NULL,
      ends_at    timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT fk_supplier_visit_offer_slots_offer FOREIGN KEY (tenant_id, offer_id)
        REFERENCES commercial.supplier_visit_offers (tenant_id, id) ON DELETE RESTRICT,
      CONSTRAINT supplier_visit_offer_slots_position_chk CHECK (position BETWEEN 1 AND 3),
      CONSTRAINT supplier_visit_offer_slots_rango_chk CHECK (ends_at > starts_at),
      CONSTRAINT supplier_visit_offer_slots_unico UNIQUE (offer_id, position)
    )`);
  // Lo apartado de quien recibe en una ventana de fechas (DC57).
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_supplier_visit_offer_slots_cuando ON commercial.supplier_visit_offer_slots (tenant_id, starts_at)`);

  for (const t of TABLAS) {
    await knex.raw(`ALTER TABLE commercial.${t} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE commercial.${t} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'commercial' AND tablename = '${t}' AND policyname = 'tenant_isolation') THEN
          CREATE POLICY tenant_isolation ON commercial.${t}
            USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
        END IF;
      END $$`);
    await knex.raw(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
          GRANT SELECT, INSERT, UPDATE ON commercial.${t} TO app_runtime;
          -- Los privilegios POR OMISIÓN del esquema commercial dan también DELETE (PQ.3.5): aquí nada se borra.
          REVOKE DELETE, TRUNCATE ON commercial.${t} FROM app_runtime;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro') THEN
          GRANT SELECT ON commercial.${t} TO dev_ro;
        END IF;
      END $$`);
  }
  await knex.raw(`COMMENT ON TABLE commercial.supplier_visit_hours IS '[PQ.3.13] Horario de visitas de quien recibe (DC21): dia ISO y horas de Mexico. Guardar reemplaza: lo anterior se quita con fecha.'`);
  await knex.raw(`COMMENT ON TABLE commercial.supplier_executives IS '[PQ.3.13] El ejecutivo del proveedor (DC58: uno por proveedor), nombre y WhatsApp. Dato propio; Kepler (kdxd.c7) trae un telefono sin probar que sea suyo.'`);
  await knex.raw(`COMMENT ON TABLE commercial.supplier_visit_offers IS '[PQ.3.13] Cada oferta de horarios por WhatsApp (DC20): quien la pidio, quien recibe, a quien se mando y el mensaje. Espera -> agendada (con su reunion) o cancelada (con nota). Vencida se deriva.'`);
  await knex.raw(`COMMENT ON TABLE commercial.supplier_visit_offer_slots IS '[PQ.3.13] Los tres horarios ofrecidos (DC60). Mientras la oferta espera, apartan el horario de quien recibe (DC57).'`);

  const n = (await knex.raw(`SELECT (SELECT count(*) FROM commercial.supplier_visit_hours)::int h, (SELECT count(*) FROM commercial.supplier_visit_offers)::int o`)).rows[0];
  console.log(`[PQ.3.13] horarios de visita: ${n.h} · ofertas: ${n.o}`);
};

/** Deshace lo que hizo el `up` sin borrar decisiones humanas (regla 5): con filas, las tablas se conservan y se dice. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  let filas = 0;
  for (const t of TABLAS) {
    if (await knex.schema.withSchema('commercial').hasTable(t)) filas += Number((await knex.raw(`SELECT count(*)::int n FROM commercial.${t}`)).rows[0].n);
  }
  if (filas > 0) {
      console.log(`[PQ.3.13] Las tablas de visitas tienen ${filas} fila(s) hechas por personas: se conservan (regla 5).`);
    return;
  }
  for (const t of [...TABLAS].reverse()) await knex.raw(`DROP TABLE IF EXISTS commercial.${t}`);
};
