'use strict';
/**
 * `[PDV.SEG]` G3 (Edgar, 2026-12-18: «haz G3») — el libro de la caja acepta el acto `gaveta_sensor`: el sensor de la gaveta
 * dejó de avisar (`estado: 'caido'`, con su causa) o volvió (`'restablecido'`). Hasta hoy «sensor caído» vivía sólo en la
 * pantalla de la cajera; la encargada no lo veía en las excepciones, y con el sensor caído abrir la gaveta con la llave no
 * deja rastro (hallazgos R7 y R8 de `gaveta-riesgos.spec.ts`).
 *
 * La lista de actos es CERRADA a propósito (`TIPOS_EVENTO_CAJA` en el contrato y este CHECK): un tipo nuevo es un cambio
 * de protocolo. Sólo se amplía; ningún acto existente cambia.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-18) ─────────────────────────────────────────
 *  · `commercial.pos_events`: 78 eventos (200 kB), todos de la caja de práctica. Reemplazar el CHECK los revisa en milisegundos.
 *  · La prueba negativa copia de un evento existente las columnas NOT NULL (Postgres revisa NOT NULL antes que el CHECK);
 *    la llave foránea y el único se revisan después, así que el primer rechazo es el del CHECK.
 *  · `commercial_pos_events_kind_chk` trae los 12 tipos de la migración del libro (20261212091902).
 *
 * Va ANTES que el código: con el CHECK viejo, el acto nuevo lo rechaza la base. El código viejo no manda este acto, así
 * que el CHECK nuevo no le cambia nada. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pdv_seg_g3_acto_sensor_de_gaveta]';
const ANTES = [
  'turno_abierto', 'turno_cerrado', 'renglon_agregado', 'renglon_cambiado', 'renglon_quitado', 'pago_aplicado',
  'ticket_cerrado', 'ticket_cancelado', 'retiro', 'corte', 'gaveta_abierta', 'autorizacion',
];
const AHORA = [...ANTES, 'gaveta_sensor'];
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
  if (d && d.includes("'gaveta_sensor'")) { console.log(`${TAG} el CHECK ya acepta gaveta_sensor; nada que hacer.`); return; }
  await poner(knex, AHORA);

  // Prueba negativa, dentro de la transacción: un tipo inventado se sigue rechazando (el CHECK no quedó abierto).
  await knex.raw('SAVEPOINT g3_negativa');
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
  await knex.raw('ROLLBACK TO SAVEPOINT g3_negativa');
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.pos_events`);
  if (!rechazado && rows[0].n > 0) throw new Error(`${TAG} un tipo inventado entró: el CHECK no quedó cerrado`);
  console.log(`${TAG} el CHECK acepta ${AHORA.length} tipos (nuevo: gaveta_sensor); ${rechazado ? 'un tipo inventado se rechaza' : 'sin eventos para la prueba negativa'}.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: vuelve a los 12 tipos, sólo si ningún evento es `gaveta_sensor`. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.pos_events WHERE kind = 'gaveta_sensor'`);
  if (rows[0].n > 0) throw new Error(`${TAG} hay ${rows[0].n} eventos gaveta_sensor: el libro no se borra (se queda el CHECK ampliado).`);
  await poner(knex, ANTES);
};
