'use strict';
/**
 * `[PDV.SEG]` Devoluciones y reimpresión con registro (Edgar, 2026-12-20: «arranca con devoluciones y la reimpresión con
 * registro»). El libro de la caja acepta dos actos nuevos:
 *  · `ticket_devuelto` — la devolución del ticket entero, del turno abierto y antes del corte, con supervisor (D9 del plan
 *    PDV). El dinero regresa en la misma forma en que entró; el efectivo que sale de la gaveta baja lo esperado del corte.
 *  · `ticket_impreso` — cada impresión del ticket, con su número de copia (PDV.25: «toda reimpresión queda en bitácora»).
 *
 * La lista de actos es CERRADA a propósito (`TIPOS_EVENTO_CAJA` en el contrato y este CHECK): un tipo nuevo es un cambio
 * de protocolo. Sólo se amplía; ningún acto existente cambia.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-20) ─────────────────────────────────────────
 *  · `commercial.pos_events`: 83 eventos (216 kB), todos de la caja de práctica. Reemplazar el CHECK los revisa en milisegundos.
 *  · `commercial_pos_events_kind_chk` trae los 13 tipos de G3 (20261218135543).
 *
 * Va ANTES que el código: con el CHECK viejo, la base rechaza el acto nuevo. El código viejo no manda estos actos, así
 * que el CHECK nuevo no le cambia nada. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_seg_d9_actos_devolucion_y_reimpresion]';
const ANTES = [
  'turno_abierto', 'turno_cerrado', 'renglon_agregado', 'renglon_cambiado', 'renglon_quitado', 'pago_aplicado',
  'ticket_cerrado', 'ticket_cancelado', 'retiro', 'corte', 'gaveta_abierta', 'autorizacion', 'gaveta_sensor',
];
const NUEVOS = ['ticket_devuelto', 'ticket_impreso'];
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
  await knex.raw('SAVEPOINT d9_negativa');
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
  await knex.raw('ROLLBACK TO SAVEPOINT d9_negativa');
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.pos_events`);
  if (!rechazado && rows[0].n > 0) throw new Error(`${TAG} un tipo inventado entró: el CHECK no quedó cerrado`);
  console.log(`${TAG} el CHECK acepta ${AHORA.length} tipos (nuevos: ${NUEVOS.join(', ')}); ${rechazado ? 'un tipo inventado se rechaza' : 'sin eventos para la prueba negativa'}.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: vuelve a los 13 tipos, sólo si ningún evento usa los nuevos. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.pos_events WHERE kind = ANY(?::text[])`, [NUEVOS]);
  if (rows[0].n > 0) throw new Error(`${TAG} hay ${rows[0].n} eventos ${NUEVOS.join(' o ')}: el libro no se borra (se queda el CHECK ampliado).`);
  await poner(knex, ANTES);
};
