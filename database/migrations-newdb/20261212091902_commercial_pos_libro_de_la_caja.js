'use strict';
/**
 * `[PDV.R0]` — El libro de la caja de mostrador: los dispositivos (`commercial.pos_devices`) y sus eventos
 * (`commercial.pos_events`), donde la central guarda lo que cada caja vendió, cobró, quitó, retiró y cortó.
 *
 * ── Por qué tablas y no una vista del ODS ───────────────────────────────────────────────────
 * Es la excepción que nombra la ley 1 —dato propio que nace fuera de Kepler— y es justo lo que se firmó:
 * **DA (Edgar, 2026-12-12): la caja y la central son el libro del ticket; Kepler recibe una copia después.**
 * El ticket nace en la caja, sin red, y Kepler no lo ve hasta que el traductor de R4 se lo manda. No hay de
 * dónde derivarlo. `FASE_PDV_PUNTO_DE_VENTA.md` §0.
 *
 * ── Por qué no se generaliza `commercial.pos_line_voids` (PDV.13 decía hacerlo) ────────────────
 * Aquélla registra UN acto (quitar un renglón) capturado a mano por el supervisor, con su propio grano, sus
 * CHECK y su valoración; tiene 0 filas desde el 2026-09-28 y no se borra (regla ⛔5). Esta es el libro
 * completo del protocolo —todo acto, encadenado y numerado por dispositivo—. Cuando la caja de la Suite
 * cobre en real, quitar un renglón será un evento `renglon_quitado` aquí y `pos_line_voids` queda para la
 * caja de Kepler, que no deja rastro. Deuda con nombre: `[PDV.13]` decide si se retira cuando la última
 * caja de Kepler se apague.
 *
 * ── Lo que la base garantiza, y no el código ────────────────────────────────────────────────
 *  · Un evento no se edita ni se borra: lo impide un disparador que corre aunque quien escriba sea el dueño
 *    de la tabla (ley 3), y a `app_runtime` ni siquiera se le da UPDATE ni DELETE.
 *  · Repetir un evento no duplica: llave primaria `(tenant_id, event_id)`.
 *  · Dos eventos no pueden reclamar el mismo consecutivo de un dispositivo: único `(tenant_id, device_id, seq)`.
 *  · El primero no lleva huella anterior y los demás sí (CHECK).
 *
 * ── Lo medido antes ─────────────────────────────────────────────────────────────────────────
 *  · Tablas nuevas, vacías: no reescriben nada ni toman candados de tablas que se usan. Escritura ligera.
 *  · Volumen esperado (plan PDV §1): ~3,230 tickets de mostrador al día en la red, ~5 renglones cada uno →
 *    del orden de 30 mil eventos al día con las 8 sucursales. NO MEDIDO todavía con la caja real.
 *
 * Aditiva e idempotente. RLS forzado. `app_runtime`: SELECT e INSERT en eventos; en dispositivos, además,
 * UPDATE sólo de las columnas de baja.
 *
 * @param { import("knex").Knex } knex
 */

const TIPOS = [
  'turno_abierto', 'turno_cerrado', 'renglon_agregado', 'renglon_cambiado', 'renglon_quitado', 'pago_aplicado',
  'ticket_cerrado', 'ticket_cancelado', 'retiro', 'corte', 'gaveta_abierta', 'autorizacion',
];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable('pos_devices'))) {
    await knex.raw(`
      CREATE TABLE commercial.pos_devices (
        tenant_id        uuid         NOT NULL,
        -- Lo genera la caja la primera vez que arranca; la central sólo lo acepta.
        id               uuid         NOT NULL,
        -- Sucursal en código de Kepler ('01'…'09'), como viaja en todo el carril de arqueo.
        warehouse_code   varchar(10)  NOT NULL,
        label            varchar(80)  NOT NULL,
        registered_by    varchar(80)  NOT NULL,
        registered_at    timestamptz  NOT NULL DEFAULT now(),
        -- Se da de baja, no se borra: sus eventos lo siguen nombrando.
        retired_at       timestamptz,
        retired_by       varchar(80),
        retired_reason   text,
        created_at       timestamptz  NOT NULL DEFAULT now(),
        PRIMARY KEY (tenant_id, id),
        CONSTRAINT commercial_pos_devices_warehouse_chk CHECK (btrim(warehouse_code) <> ''),
        CONSTRAINT commercial_pos_devices_label_chk CHECK (btrim(label) <> ''),
        -- Una baja dice quién y por qué, o no es baja.
        CONSTRAINT commercial_pos_devices_baja_chk CHECK (
          (retired_at IS NULL AND retired_by IS NULL AND retired_reason IS NULL)
          OR (retired_at IS NOT NULL AND btrim(coalesce(retired_by, '')) <> '' AND btrim(coalesce(retired_reason, '')) <> '')),
        CONSTRAINT fk_commercial_pos_devices_tenant
          FOREIGN KEY (tenant_id) REFERENCES identity.tenants (id) ON DELETE RESTRICT
      )`);
    await knex.raw(`CREATE INDEX ix_pos_devices_sucursal ON commercial.pos_devices (tenant_id, warehouse_code)`);
    await knex.raw(`
      COMMENT ON TABLE commercial.pos_devices IS
        '[PDV.R0] Las cajas de mostrador de la Suite. El id lo genera la caja; la central lo registra. Se dan de baja, no se borran.'`);
  }

  if (!(await knex.schema.withSchema('commercial').hasTable('pos_events'))) {
    await knex.raw(`
      CREATE TABLE commercial.pos_events (
        tenant_id         uuid         NOT NULL,
        event_id          uuid         NOT NULL,
        device_id         uuid         NOT NULL,
        seq               bigint       NOT NULL,
        kind              varchar(24)  NOT NULL,
        -- Reloj de la caja (con zona) y reloj de la central: la distancia entre los dos es información.
        occurred_at       timestamptz  NOT NULL,
        received_at       timestamptz  NOT NULL DEFAULT now(),
        warehouse_code    varchar(10)  NOT NULL,
        actor             varchar(80)  NOT NULL,
        authorized_by     varchar(80),
        payload           jsonb        NOT NULL,
        -- El texto EXACTO sobre el que se calculó la huella. Las columnas de arriba son para consultar, pero no
        -- reproducen la huella: timestamptz pierde la zona con que se escribió la hora y jsonb reordena las
        -- llaves. Con esto cualquiera recalcula sha256(canonical) = hash y recorre la cadena sin el código.
        canonical         text         NOT NULL,
        prev_hash         char(64),
        hash              char(64)     NOT NULL,
        protocol_version  smallint     NOT NULL,
        -- Quién lo subió (la cajera, o el nodo de la sucursal en R2): no siempre es quien hizo el acto.
        submitted_by      varchar(80)  NOT NULL,
        created_at        timestamptz  NOT NULL DEFAULT now(),
        PRIMARY KEY (tenant_id, event_id),
        CONSTRAINT ux_pos_events_device_seq UNIQUE (tenant_id, device_id, seq),
        CONSTRAINT commercial_pos_events_seq_chk CHECK (seq >= 1),
        CONSTRAINT commercial_pos_events_kind_chk CHECK (kind IN (${TIPOS.map((t) => `'${t}'`).join(', ')})),
        CONSTRAINT commercial_pos_events_hash_chk CHECK (hash ~ '^[0-9a-f]{64}$'),
        -- ⚠️ El IS NOT NULL no sobra: sin él, un NULL con seq > 1 da (false OR NULL) = NULL, y un CHECK con NULL
        -- PASA (hallazgo de la revisión del 2026-12-12).
        CONSTRAINT commercial_pos_events_prev_chk CHECK (
          (seq = 1 AND prev_hash IS NULL) OR (seq > 1 AND prev_hash IS NOT NULL AND prev_hash ~ '^[0-9a-f]{64}$')),
        CONSTRAINT commercial_pos_events_payload_chk CHECK (jsonb_typeof(payload) = 'object'),
        CONSTRAINT fk_commercial_pos_events_tenant
          FOREIGN KEY (tenant_id) REFERENCES identity.tenants (id) ON DELETE RESTRICT,
        CONSTRAINT fk_commercial_pos_events_device
          FOREIGN KEY (tenant_id, device_id) REFERENCES commercial.pos_devices (tenant_id, id) ON DELETE RESTRICT
      )`);
    await knex.raw(`CREATE INDEX ix_pos_events_sucursal ON commercial.pos_events (tenant_id, warehouse_code, occurred_at DESC)`);
    await knex.raw(`
      COMMENT ON TABLE commercial.pos_events IS
        '[PDV.R0] El libro de la caja de mostrador: un evento por acto, numerado por dispositivo (seq) y encadenado '
        '(prev_hash = hash del anterior). No se edita ni se borra: lo impide un disparador. Idempotente por event_id.'`);
    await knex.raw(`
      COMMENT ON COLUMN commercial.pos_events.hash IS
        'SHA-256 del texto canonico del evento sin este campo (libs/contracts/src/pos/protocolo-caja.ts, textoParaHuella).'`);
  }

  // Ley 3: lo asentado no se edita ni se borra. El disparador corre también para el dueño de la tabla; el
  // GRANT de abajo ya se lo niega a app_runtime, esto es la segunda capa.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.pos_events_inmutable() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'pos_events_inmutable: un evento de caja no se % (se registra otro evento que lo cancele)', lower(TG_OP)
        USING ERRCODE = 'check_violation';
    END $$`);
  await knex.raw(`DROP TRIGGER IF EXISTS trg_pos_events_inmutable ON commercial.pos_events`);
  await knex.raw(`
    CREATE TRIGGER trg_pos_events_inmutable BEFORE UPDATE OR DELETE ON commercial.pos_events
      FOR EACH ROW EXECUTE FUNCTION commercial.pos_events_inmutable()`);
  await knex.raw(`DROP TRIGGER IF EXISTS trg_pos_events_sin_truncate ON commercial.pos_events`);
  await knex.raw(`
    CREATE TRIGGER trg_pos_events_sin_truncate BEFORE TRUNCATE ON commercial.pos_events
      FOR EACH STATEMENT EXECUTE FUNCTION commercial.pos_events_inmutable()`);

  for (const t of ['pos_devices', 'pos_events']) {
    await knex.raw(`ALTER TABLE commercial.${t} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE commercial.${t} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON commercial.${t}`);
    await knex.raw(`
      CREATE POLICY tenant_isolation ON commercial.${t}
        USING (tenant_id = public.current_tenant_id())
        WITH CHECK (tenant_id = public.current_tenant_id())`);
  }
  await knex.raw(`GRANT SELECT, INSERT ON commercial.pos_devices TO app_runtime`);
  await knex.raw(`GRANT UPDATE (retired_at, retired_by, retired_reason) ON commercial.pos_devices TO app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT ON commercial.pos_events TO app_runtime`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`. ⛔ En prod, con eventos dentro, no se corre (regla ⛔5). */
exports.down = async function down(knex) {
  await knex.raw(`DROP TABLE IF EXISTS commercial.pos_events`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.pos_events_inmutable()`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.pos_devices`);
};
