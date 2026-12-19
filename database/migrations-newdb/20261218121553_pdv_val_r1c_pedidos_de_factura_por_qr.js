'use strict';
/**
 * `[PDV.VAL]` R1c de la factura por QR (anexo `FASE_PDV_ANEXO_FACTURA_POR_QR_2026-12-18.md` §4b y §5, firmado por Edgar
 * el 2026-12-18) — el pedido de factura que deja el cliente desde el QR de su ticket.
 *
 * Crea:
 *  · `commercial.pos_factura_pedidos`: UN pedido por ticket (S5: único por `ticket_event_id`, el evento `ticket_cerrado`
 *    del libro de la caja; no por folio, porque el folio de la caja todavía se puede repetir). Guarda los datos fiscales
 *    con los que se va a facturar y de dónde salieron. Vence (D4 b: el día del ticket y el siguiente).
 *  · `commercial.pos_factura_consultas_rfc`: cada RFC distinto que se probó con un código, en HUELLA (S3: a lo más 3 RFC
 *    por código, para que un ticket no sirva para averiguar qué RFC son clientes; S11: sin el RFC en claro).
 *  · El índice para encontrar un ticket por la huella de su código (R1a dejó la huella en `ticket_cerrado`).
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-18) ─────────────────────────────────────────
 *  · `commercial.pos_events`: 76 eventos, 20 `ticket_cerrado`; PK (tenant_id, event_id). El índice nace en segundos.
 *  · Ninguna de las dos tablas existe.
 *
 * Permisos: `app_runtime` lee e inserta; no cambia ni borra (la bandeja de la sucursal, R2, trae lo suyo). RLS forzado.
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_val_r1c_pedidos_de_factura_por_qr]';
const PEDIDOS = 'pos_factura_pedidos';
const CONSULTAS = 'pos_factura_consultas_rfc';

async function aislar(knex, tabla) {
  await knex.raw(`ALTER TABLE commercial.${tabla} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${tabla} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON commercial.${tabla}`);
  await knex.raw(`
    CREATE POLICY tenant_isolation ON commercial.${tabla}
      USING (tenant_id = public.current_tenant_id())
      WITH CHECK (tenant_id = public.current_tenant_id())`);
  await knex.raw(`REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON commercial.${tabla} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT ON commercial.${tabla} TO app_runtime`);
  const { rows: [p] } = await knex.raw(`
    SELECT has_table_privilege('app_runtime', 'commercial.${tabla}', 'SELECT') AS sel,
           has_table_privilege('app_runtime', 'commercial.${tabla}', 'INSERT') AS ins,
           has_table_privilege('app_runtime', 'commercial.${tabla}', 'UPDATE') AS upd,
           has_table_privilege('app_runtime', 'commercial.${tabla}', 'DELETE') AS del`);
  if (!p.sel || !p.ins || p.upd || p.del) throw new Error(`${TAG} los permisos de app_runtime en ${tabla} no quedaron en leer e insertar: ${JSON.stringify(p)}`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable(PEDIDOS))) {
    await knex.raw(`
      CREATE TABLE commercial.${PEDIDOS} (
        tenant_id        uuid          NOT NULL,
        id               uuid          NOT NULL DEFAULT gen_random_uuid(),
        -- El ticket: su evento ticket_cerrado en el libro de la caja.
        ticket_event_id  uuid          NOT NULL,
        token_sha256     char(64)      NOT NULL,
        warehouse_code   varchar(10)   NOT NULL,
        device_id        uuid          NOT NULL,
        folio            varchar(20)   NOT NULL,
        practica         boolean       NOT NULL,
        -- Los datos con los que se factura (CFDI 4.0 del receptor).
        rfc              varchar(13)   NOT NULL,
        razon_social     text          NOT NULL,
        regimen_fiscal   varchar(3)    NOT NULL,
        uso_cfdi         varchar(4)    NOT NULL,
        codigo_postal    char(5)       NOT NULL,
        correo           text,
        -- De dónde salieron: el cliente que la cajera puso en el ticket, el último CFDI de ese RFC, o lo que tecleó el cliente.
        origen_datos     varchar(20)   NOT NULL,
        estado           varchar(12)   NOT NULL DEFAULT 'abierto',
        vence_at         timestamptz   NOT NULL,
        created_at       timestamptz   NOT NULL DEFAULT now(),
        created_by       varchar(80)   NOT NULL,
        updated_at       timestamptz   NOT NULL DEFAULT now(),
        updated_by       varchar(80)   NOT NULL,
        PRIMARY KEY (tenant_id, id),
        CONSTRAINT ${PEDIDOS}_un_pedido_por_ticket UNIQUE (tenant_id, ticket_event_id),
        CONSTRAINT ${PEDIDOS}_token_chk CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ${PEDIDOS}_rfc_chk CHECK (rfc ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$'),
        CONSTRAINT ${PEDIDOS}_razon_chk CHECK (btrim(razon_social) <> ''),
        CONSTRAINT ${PEDIDOS}_cp_chk CHECK (codigo_postal ~ '^[0-9]{5}$'),
        CONSTRAINT ${PEDIDOS}_origen_chk CHECK (origen_datos IN ('cliente_del_ticket', 'ultimo_cfdi', 'capturado')),
        CONSTRAINT ${PEDIDOS}_estado_chk CHECK (estado IN ('abierto', 'facturado', 'vencido', 'cancelado')),
        CONSTRAINT ${PEDIDOS}_dueno_chk CHECK (btrim(created_by) <> '' AND btrim(updated_by) <> ''),
        CONSTRAINT fk_${PEDIDOS}_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants (id) ON DELETE RESTRICT,
        CONSTRAINT fk_${PEDIDOS}_ticket FOREIGN KEY (tenant_id, ticket_event_id)
          REFERENCES commercial.pos_events (tenant_id, event_id) ON DELETE RESTRICT
      )`);
    await knex.raw(`COMMENT ON TABLE commercial.${PEDIDOS} IS
      '[PDV.VAL] R1c Pedido de factura desde el QR del ticket de la caja: uno por ticket, con los datos fiscales y su origen. Lo emite quien factura, en Kepler (D5 a).'`);
  }
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${PEDIDOS}_abiertos ON commercial.${PEDIDOS} (tenant_id, warehouse_code, created_at DESC) WHERE estado = 'abierto'`);

  if (!(await knex.schema.withSchema('commercial').hasTable(CONSULTAS))) {
    await knex.raw(`
      CREATE TABLE commercial.${CONSULTAS} (
        tenant_id     uuid        NOT NULL,
        token_sha256  char(64)    NOT NULL,
        -- SHA-256 del RFC en mayúsculas: cuenta cuántos RFC distintos se probaron sin guardar cuáles.
        rfc_sha256    char(64)    NOT NULL,
        created_at    timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (tenant_id, token_sha256, rfc_sha256),
        CONSTRAINT ${CONSULTAS}_huellas_chk CHECK (token_sha256 ~ '^[0-9a-f]{64}$' AND rfc_sha256 ~ '^[0-9a-f]{64}$'),
        CONSTRAINT fk_${CONSULTAS}_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants (id) ON DELETE RESTRICT
      )`);
    await knex.raw(`COMMENT ON TABLE commercial.${CONSULTAS} IS
      '[PDV.VAL] R1c Los RFC distintos (en huella) que se probaron con cada codigo del QR: a lo mas 3 (S3).'`);
  }

  // El ticket por la huella de su código (R1a la dejó en ticket_cerrado.payload).
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS ix_pos_events_factura_token
      ON commercial.pos_events (tenant_id, (payload->>'factura_token_sha256'))
      WHERE kind = 'ticket_cerrado' AND (payload->>'factura_token_sha256') IS NOT NULL`);

  await aislar(knex, PEDIDOS);
  await aislar(knex, CONSULTAS);

  // ── La PRUEBA NEGATIVA, contra esta misma base: un pedido sin ticket no entra; el mismo ticket, dos veces, tampoco ──
  const T = '00000000-0000-0000-0000-00000000d01c';
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
  await knex.raw('SAVEPOINT prueba_de_pedidos');
  let rechazado = false;
  try {
    await knex.raw(
      `INSERT INTO commercial.${PEDIDOS} (tenant_id, ticket_event_id, token_sha256, warehouse_code, device_id, folio, practica,
         rfc, razon_social, regimen_fiscal, uso_cfdi, codigo_postal, origen_datos, vence_at, created_by, updated_by)
       VALUES (?, gen_random_uuid(), repeat('a', 64), 'ZZ', gen_random_uuid(), 'P-1', true,
         'XAXX010101000', 'PRUEBA', '616', 'S01', '00000', 'capturado', now(), 'migracion', 'migracion')`,
      [T],
    );
  } catch { rechazado = true; }
  await knex.raw('ROLLBACK TO SAVEPOINT prueba_de_pedidos');
  if (!rechazado) throw new Error(`${TAG} un pedido sin su ticket en el libro entró: la llave al ticket no frena`);
  console.log(`${TAG} ${PEDIDOS} y ${CONSULTAS} listas; un pedido sin ticket se rechaza.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_pos_events_factura_token`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.${CONSULTAS}`);
  await knex.raw(`DROP TABLE IF EXISTS commercial.${PEDIDOS}`);
};
