'use strict';
/**
 * `[MCP.72]` — Devoluciones de preventa desde la Suite (anexo DV). No escribe en Kepler.
 *
 *  1. `commercial.presale_returns`: una devolución de un ticket de Kepler ya cobrado. Nace `solicitada` y de ahí sólo avanza.
 *  2. `commercial.presale_return_lines`: qué renglón DEL TICKET, cuánto y a dónde va. No se edita: para cambiarla se cancela y
 *     se registra otra; por eso el código de autorización, atado a la devolución, vale para ese importe y esos productos.
 *  3. `commercial.authorization_codes` + `_attempts`: el código de un solo uso con que autoriza la encargada. Se guarda su
 *     huella, nunca los números. `purpose` deja la pieza lista para otros actos (DH de PDV, ley 9).
 *
 * El importe va en MXN con impuestos, como en el ticket. La cantidad, en la unidad del renglón del ticket (la base).
 *
 * ⛔ No reparte permisos: PREVENTA_DEVOLUCION_REGISTRAR y PREVENTA_DEVOLUCION_AUTORIZAR nacen sin dueño, y con eso apagado.
 * Va ANTES de soltar el código. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const R = 'commercial.presale_returns';
const L = 'commercial.presale_return_lines';
const C = 'commercial.authorization_codes';
const A = 'commercial.authorization_code_attempts';

const TABLAS = [
  [R, `
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    number bigint GENERATED ALWAYS AS IDENTITY,
    tenant_id uuid NOT NULL,
    /** uuid de la confirmación en la pantalla: repetirla no registra otra. */
    request_id uuid NOT NULL,
    order_id uuid NOT NULL,
    sucursal text NOT NULL,
    ticket_folio text NOT NULL,
    ticket_total numeric(12,2) NOT NULL,
    amount numeric(12,2) NOT NULL,
    reason_code text NOT NULL,
    reason_note text,
    /** Cómo se cobró, según la guía: de ahí sale si hay dinero que regresar. */
    collected text NOT NULL,
    /** Lo cobrado según la guía. NULL = no hay registro (nunca 0 inventado). */
    collected_amount numeric(12,2),
    status text NOT NULL DEFAULT 'solicitada',
    requested_at timestamptz NOT NULL DEFAULT now(),
    requested_by uuid NOT NULL,
    decided_at timestamptz,
    decided_by uuid,
    /** Quién tecleó el código (la autoriza quien lo generó). */
    entered_by uuid,
    ended_reason text,
    note_folio text,
    note_amount numeric(12,2),
    note_date date,
    /** 'kepler' = la encontró la Suite por el ticket; 'manual' = capturaron el folio. */
    note_source text,
    /** Por qué se capturó la nota a mano, es por menos o se cierra otro día. */
    note_reason text,
    refund_method text,
    refund_amount numeric(12,2),
    closed_at timestamptz,
    closed_by uuid,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid`],
  [L, `
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL,
    return_id uuid NOT NULL REFERENCES ${R}(id),
    ticket_line int NOT NULL,
    sku text NOT NULL,
    description text,
    quantity numeric(14,4) NOT NULL,
    unit text,
    destination text NOT NULL,
    amount numeric(12,2) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL`],
  [C, `
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL,
    purpose text NOT NULL,
    subject_id uuid NOT NULL,
    code_hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid NOT NULL,
    used_at timestamptz,
    used_by uuid,
    voided_at timestamptz,
    voided_reason text`],
  [A, `
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id uuid NOT NULL,
    purpose text NOT NULL,
    subject_id uuid NOT NULL,
    code_id uuid,
    ok boolean NOT NULL,
    tried_at timestamptz NOT NULL DEFAULT now(),
    tried_by uuid NOT NULL`],
];

const CHECKS = [
  [R, 'status_ck', `status IN ('solicitada','autorizada','rechazada','cancelada','cerrada')`],
  [R, 'montos_ck', `amount > 0 AND amount <= ticket_total`],
  [R, 'collected_ck', `collected IN ('efectivo','transferencia','mixto','sin_cobrar','sin_dato')`],
  [R, 'decidida_ck', `(status IN ('autorizada','rechazada','cerrada')) <= (decided_at IS NOT NULL AND decided_by IS NOT NULL)`],
  [R, 'no_se_autoriza_sola_ck', `status NOT IN ('autorizada','cerrada') OR decided_by <> requested_by`],
  [R, 'motivo_ck', `status NOT IN ('rechazada','cancelada') OR length(btrim(ended_reason)) >= 5`],
  [R, 'cerrada_ck', `(status = 'cerrada') = (closed_at IS NOT NULL AND closed_by IS NOT NULL AND note_folio IS NOT NULL AND note_amount IS NOT NULL AND note_date IS NOT NULL AND note_source IS NOT NULL AND refund_method IS NOT NULL AND refund_amount IS NOT NULL)`],
  [R, 'nota_ck', `note_source IS NULL OR note_source IN ('kepler','manual')`],
  [R, 'medio_ck', `refund_method IS NULL OR refund_method IN ('efectivo','transferencia','sin_dinero')`],
  [R, 'refund_ck', `refund_method IS NULL OR ((refund_method = 'sin_dinero') = (refund_amount = 0) AND refund_amount BETWEEN 0 AND note_amount AND note_amount <= amount + 0.50)`],
  [L, 'cantidad_ck', `quantity > 0 AND amount >= 0`],
  [L, 'destino_ck', `destination IN ('venta','merma')`],
  [C, 'uso_ck', `(used_at IS NULL) = (used_by IS NULL) AND (used_at IS NULL OR voided_at IS NULL)`],
];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const [t, cols] of TABLAS) await knex.raw(`CREATE TABLE IF NOT EXISTS ${t} (${cols.replace(/\/\*\*[^*]*\*\//g, '')})`);
  for (const [t, n, expr] of CHECKS) {
    const nombre = `${t.split('.')[1]}_${n}`;
    await knex.raw(`ALTER TABLE ${t} DROP CONSTRAINT IF EXISTS ${nombre}`);
    await knex.raw(`ALTER TABLE ${t} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
  }
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS presale_returns_request_uq ON ${R} (tenant_id, request_id)`);
  // Una nota de Kepler cierra UNA devolución: dos parciales del mismo ticket no se cierran con la misma.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS presale_returns_nota_uq ON ${R} (tenant_id, sucursal, note_folio) WHERE note_folio IS NOT NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS presale_returns_ticket_idx ON ${R} (tenant_id, ticket_folio)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS presale_returns_bandeja_idx ON ${R} (tenant_id, sucursal, status, requested_at)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS presale_return_lines_uq ON ${L} (tenant_id, return_id, ticket_line, destination)`);
  // Un solo código vivo por asunto: generar otro anula el anterior.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS authorization_codes_vivo_uq ON ${C} (tenant_id, purpose, subject_id) WHERE used_at IS NULL AND voided_at IS NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS authorization_code_attempts_idx ON ${A} (tenant_id, tried_by, tried_at)`);

  const permisos = { [R]: 'SELECT, INSERT, UPDATE', [L]: 'SELECT, INSERT', [C]: 'SELECT, INSERT, UPDATE', [A]: 'SELECT, INSERT' };
  for (const [t] of TABLAS) {
    const p = `${t.split('.')[1]}_tenant`;
    await knex.raw(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE ${t} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS ${p} ON ${t}`);
    await knex.raw(`CREATE POLICY ${p} ON ${t} USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
    // Nada se borra: una tabla nueva puede nacer con DELETE por los privilegios por defecto.
    await knex.raw(`REVOKE ALL ON ${t} FROM app_runtime`);
    await knex.raw(`GRANT ${permisos[t]} ON ${t} TO app_runtime`);
  }

  // Lo que ya terminó no cambia, y lo registrado (ticket, importe, quién) tampoco.
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.presale_returns_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF OLD.status IN ('rechazada','cancelada','cerrada') THEN
        RAISE EXCEPTION 'La devolución % ya está %: no se modifica', OLD.number, OLD.status USING ERRCODE = 'check_violation';
      END IF;
      IF (NEW.order_id, NEW.ticket_folio, NEW.sucursal, NEW.amount, NEW.ticket_total, NEW.requested_by, NEW.requested_at, NEW.request_id)
         IS DISTINCT FROM (OLD.order_id, OLD.ticket_folio, OLD.sucursal, OLD.amount, OLD.ticket_total, OLD.requested_by, OLD.requested_at, OLD.request_id) THEN
        RAISE EXCEPTION 'Lo registrado en la devolución % no se edita: se cancela y se registra otra', OLD.number USING ERRCODE = 'check_violation';
      END IF;
      IF NOT ((OLD.status = 'solicitada' AND NEW.status IN ('autorizada','rechazada','cancelada'))
           OR (OLD.status = 'autorizada' AND NEW.status IN ('cerrada','cancelada'))) THEN
        RAISE EXCEPTION 'La devolución % no puede pasar de % a %', OLD.number, OLD.status, NEW.status USING ERRCODE = 'check_violation';
      END IF;
      RETURN NEW;
    END $$`);
  await knex.raw(`DROP TRIGGER IF EXISTS presale_returns_guard ON ${R}`);
  await knex.raw(`CREATE TRIGGER presale_returns_guard BEFORE UPDATE ON ${R} FOR EACH ROW EXECUTE FUNCTION commercial.presale_returns_guard()`);

  await knex.raw(`COMMENT ON TABLE ${R} IS '[MCP.72] Devolución de un ticket de preventa ya cobrado: quién la pidió, quién la autorizó y con qué nota de Kepler cerró. MXN con impuestos.'`);
  await knex.raw(`COMMENT ON TABLE ${C} IS '[MCP.72] Código de un solo uso con que una persona autoriza UN asunto. Guarda la huella, nunca los números.'`);
};

/** Se niega con devoluciones registradas: son el único rastro de quién autorizó regresar dinero. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows } = await knex.raw(`SELECT to_regclass('${R}') IS NOT NULL AS hay`);
  if (rows[0].hay) {
    await knex.raw(`ALTER TABLE ${R} NO FORCE ROW LEVEL SECURITY`);
    const n = (await knex.raw(`SELECT count(*)::int AS n FROM ${R}`)).rows[0].n;
    if (n) throw new Error(`[MCP.72] ${R} tiene ${n} devolución(es): no se borra`);
  }
  for (const t of [A, C, L, R]) await knex.raw(`DROP TABLE IF EXISTS ${t}`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.presale_returns_guard()`);
};
