'use strict';
/**
 * `[PGP.265]` R1 C2b — **El interruptor por sucursal de «cancelar desde la Suite el gasto `X-A-10` que escribió la Suite»**
 * (ley 15: lo nuevo se apaga por sucursal). Anexo de cancelación de gasto §5, «El plan de R1»
 * (`docs/IMPLEMENTACION/FASES/FASE_PGP_ANEXO_CANCELACION_DE_GASTO.md`).
 *
 * Agrega el tipo `cancelacion_gasto` al `CHECK` de `commercial.kepler_push_switch` (leído de la propia restricción: no se
 * reescribe la lista de memoria) y siembra un renglón por cada una de las 9 sucursales, **APAGADO** y con tope de **1 por día**
 * (C4: «una por día y por sucursal»). Lo enciende Edgar en una sucursal cuando estén los cuatro candados: D8 en el escritor
 * del gasto, los permisos de `ops/prod/kepler-grants/pgp265_cancelar_gasto.sql`, el ensayo `ROLLBACK` en verde
 * (`ops/prod/ensayo-cancelar-gasto/`, README «R1») y `KEPLER_GASTO_CANCELACION=encendida`.
 *
 * ── Lo medido antes (sólo lectura, en el código) ────────────────────────────────────────────────────────────────
 *  · Sin este renglón el servicio dice «apagado» y responde lo mismo que hoy («cancela primero el gasto en Kepler»): el
 *    código que lo lee puede llegar antes o después que esta migración sin cambiar nada en prod.
 *  · Los otros carriles de Kepler siembran igual (`pgp123_comprobacion_gasto_x_a_10`, `pq199_caja_en_la_carga_de_traspaso`).
 *
 * ⚠️ No crea ningún objeto de esquema: la compuerta del despliegue la clasifica NO_MEDIDO y frena hasta que se aplica.
 *    Se aplica en cuanto esté en `origin/main`, una por una (skill `entrega` §5).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TAG = '[pgp265_interruptor_cancelacion_gasto]';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TIPO = 'cancelacion_gasto';
const SUCURSALES = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];

/** Los tipos que hoy acepta el CHECK del interruptor, leídos de la propia restricción. `null` = no existe. */
async function tiposActuales(knex) {
  const { rows } = await knex.raw(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = 'commercial.kepler_push_switch'::regclass AND conname = 'kepler_push_switch_tipo_ck'`);
  if (!rows.length) return null;
  return [...rows[0].def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);
}

async function rehacerCheck(knex, tipos) {
  const l = tipos.map((t) => `'${t.replace(/[^a-z_]/g, '')}'`).join(',');
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT IF EXISTS kepler_push_switch_tipo_ck`);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck CHECK (tipo IN (${l}))`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const tipos = await tiposActuales(knex);
  if (!tipos) throw new Error(`${TAG} commercial.kepler_push_switch no tiene kepler_push_switch_tipo_ck: ¿falta la migración de PQ.20?`);
  if (!tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch')
    .insert(SUCURSALES.map((s) => ({
      tenant_id: TENANT, sucursal: s, tipo: TIPO, encendida: false, tope_dia: 1,
      nota: '[PGP.265] Autorizar una cancelación pedida cancela en Kepler el gasto X-A-10 que escribió la Suite y su solicitud, en una transacción. Nace apagado: se enciende con D8, los GRANT de pgp265, el ensayo ROLLBACK y KEPLER_GASTO_CANCELACION; 1 por día.',
    })))
    .onConflict(['tenant_id', 'sucursal', 'tipo']).ignore();
  const { rows: [sw] } = await knex.raw(
    `SELECT count(*)::int n, count(*) FILTER (WHERE encendida)::int encendidas FROM commercial.kepler_push_switch WHERE tipo = ?`, [TIPO]);
  console.log(`  ${TAG} interruptor '${TIPO}': ${sw.n} renglón(es), ${sw.encendidas} encendido(s)`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: quita los renglones del tipo y el tipo del CHECK. Apagar es seguro (falla cerrado). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex('commercial.kepler_push_switch').where({ tenant_id: TENANT, tipo: TIPO }).del();
  const tipos = await tiposActuales(knex);
  if (tipos && tipos.includes(TIPO)) await rehacerCheck(knex, tipos.filter((t) => t !== TIPO));
};
