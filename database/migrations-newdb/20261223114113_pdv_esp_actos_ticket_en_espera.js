'use strict';
/**
 * `[PDV.ESP]` Tickets en espera (Edgar, 2026-12-23). El libro de la caja acepta dos actos nuevos:
 *  · `ticket_en_espera` — el ticket se deja a un lado, sin cobrar, mientras se atiende a otro cliente.
 *  · `ticket_retomado` — vuelve a la pantalla para cobrarse (`payload.minutos`: cuánto esperó).
 *
 * La lista de actos es CERRADA a propósito (`TIPOS_EVENTO_CAJA` en el contrato y este CHECK): un tipo nuevo es un cambio
 * de protocolo. Sólo se amplía; ningún acto existente cambia.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-23) ─────────────────────────────────────────
 *  · `commercial.pos_events`: 87 eventos (272 kB), todos de práctica. Reemplazar el CHECK los revisa en milisegundos.
 *  · `commercial_pos_events_kind_chk` trae los 15 tipos de D9 (20261220222555).
 *
 * Va ANTES que el código: con el CHECK viejo, la base rechaza el acto nuevo. El código viejo no manda estos actos, así
 * que el CHECK nuevo no le cambia nada. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_esp_actos_ticket_en_espera]';
const ANTES = [
  'turno_abierto', 'turno_cerrado', 'renglon_agregado', 'renglon_cambiado', 'renglon_quitado', 'pago_aplicado',
  'ticket_cerrado', 'ticket_cancelado', 'retiro', 'corte', 'gaveta_abierta', 'autorizacion', 'gaveta_sensor',
  'ticket_devuelto', 'ticket_impreso',
];
const NUEVOS = ['ticket_en_espera', 'ticket_retomado'];
const AHORA = [...ANTES, ...NUEVOS];
const lista = (t) => t.map((x) => `'${x}'`).join(', ');

async function definicion(knex) {
  const { rows } = await knex.raw(
    `SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint
      WHERE conrelid = 'commercial.pos_events'::regclass AND conname = 'commercial_pos_events_kind_chk'`,
  );
  return rows[0]?.d ?? null;
}

async function poner(knex, tipos) {
  await knex.raw(`ALTER TABLE commercial.pos_events DROP CONSTRAINT IF EXISTS commercial_pos_events_kind_chk`);
  await knex.raw(`ALTER TABLE commercial.pos_events ADD CONSTRAINT commercial_pos_events_kind_chk CHECK (kind IN (${lista(tipos)}))`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const d = await definicion(knex);
  if (d && NUEVOS.every((k) => d.includes(`'${k}'`))) { console.log(`${TAG} el CHECK ya acepta ${NUEVOS.join(' y ')}; nada que hacer.`); return; }
  await poner(knex, AHORA);

  // Prueba negativa, dentro de la transacción: un tipo inventado se sigue rechazando (el CHECK no quedó abierto).
  await knex.raw('SAVEPOINT esp_negativa');
  let rechazado = false;
  try {
    await knex.raw(
      `INSERT INTO commercial.pos_events (tenant_id, event_id, device_id, seq, kind, occurred_at, received_at, warehouse_code, actor, payload, canonical, prev_hash, hash, protocol_version, submitted_by)
       SELECT tenant_id, gen_random_uuid(), device_id, 999999999, 'tipo_inventado', now(), now(), warehouse_code, actor, '{}'::jsonb, canonical, repeat('0', 64), repeat('0', 64), protocol_version, submitted_by
         FROM commercial.pos_events LIMIT 1`,
    );
  } catch (e) {
    rechazado = /commercial_pos_events_kind_chk/.test(String(e && e.message));
  }
  await knex.raw('ROLLBACK TO SAVEPOINT esp_negativa');
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.pos_events`);
  if (!rechazado && rows[0].n > 0) throw new Error(`${TAG} un tipo inventado entró: el CHECK no quedó cerrado`);
  console.log(`${TAG} el CHECK acepta ${AHORA.length} tipos (nuevos: ${NUEVOS.join(', ')}); ${rechazado ? 'un tipo inventado se rechaza' : 'sin eventos para la prueba negativa'}.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: vuelve a los 15 tipos, sólo si ningún evento usa los nuevos. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.pos_events WHERE kind = ANY(?::text[])`, [NUEVOS]);
  if (rows[0].n > 0) throw new Error(`${TAG} hay ${rows[0].n} eventos ${NUEVOS.join(' o ')}: el libro no se borra (se queda el CHECK ampliado).`);
  await poner(knex, ANTES);
};
