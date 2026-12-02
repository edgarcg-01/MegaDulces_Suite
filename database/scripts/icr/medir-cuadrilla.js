'use strict';

/**
 * [ICR.Z.A2] Cuánta gente hace falta para un inventario — medido de un conteo REAL.
 *
 * Pensado para el conteo de Yurécuaro del 2026-12-02 (30 personas): de sus capturas sale el ritmo
 * propio, el tiempo por ubicación, la utilización de la cuadrilla y la carga de los supervisores, y
 * con eso la cuadrilla ideal para los siguientes inventarios.
 *
 * ⛔ [ICR.Z.A3] UNA sola fuente: las consultas (C1–C7) viven en
 * libs/commercial/src/lib/commercial-inventory/indicadores/indicadores.consultas.ts y las usa
 * también el endpoint GET commercial/inventory/counts/:id/indicators (la pantalla «Indicadores del
 * inventario»). Se cargan con jiti (TypeScript sin compilar). Este script sólo resuelve el folio y
 * escribe el informe: si una cifra cambia, se cambia allá.
 *
 * SÓLO LECTURA contra PROD_DB_URL (transacción READ ONLY; imprime host y system_identifier).
 * Uso:  node database/scripts/icr/medir-cuadrilla.js <FOLIO> [salida.md]
 *
 * ⚠️ Límite conocido: el servidor guarda la hora en que la captura SUBE (`applied_at`), no la hora en
 * que se hizo. Con el teléfono en línea son casi iguales; sin red, el ritmo sale distorsionado. El
 * script DECLARA cuántas capturas subieron en ráfaga (varias en el mismo segundo de una persona), que
 * es la firma de una cola que se vació al volver la señal.
 * Un hueco de más de 10 minutos entre dos capturas de la misma persona no cuenta como tiempo activo.
 */
const path = require('path');
const fs = require('fs');
const R = path.join(__dirname, '..', '..', '..');
require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
const url = process.env.PROD_DB_URL;
const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 1 } });
const SID_PROD = '7688376744939610156';
const FOLIO = process.argv[2];
if (!FOLIO) { console.error('Uso: node medir-cuadrilla.js <FOLIO> [salida.md]'); process.exit(1); }

const { createJiti } = require(path.join(R, 'node_modules/jiti'));
const { CONSULTAS_CUADRILLA: Q } = createJiti(__filename)(
  path.join(R, 'libs/commercial/src/lib/commercial-inventory/indicadores/indicadores.consultas.ts'),
);

const fmt = (v) => (v instanceof Date ? v.toISOString().slice(0, 16).replace('T', ' ') + 'Z' : v == null ? '—' : String(v));

(async () => {
  const out = [`# Cuadrilla medida — folio ${FOLIO} (generado ${new Date().toISOString().slice(0, 16)}Z)`, ''];
  await knex.transaction(async (trx) => {
    await trx.raw('SET TRANSACTION READ ONLY');
    await trx.raw("SET LOCAL statement_timeout = '120s'");
    const { rows } = await trx.raw('SELECT system_identifier::text AS s FROM pg_control_system()');
    out.push(`system_identifier: \`${rows[0].s}\` ${rows[0].s === SID_PROD ? '(prod viva)' : '⛔ NO es prod viva'}`, '');
    const { rows: folios } = await trx.raw('SELECT id::text AS id FROM commercial.inventory_counts WHERE folio = ?', [FOLIO]);
    if (!folios.length) { out.push(`⛔ **NO MEDIDO**: el folio ${FOLIO} no existe en esta base.`, ''); return; }
    const countId = folios[0].id;
    for (const q of Q) {
      out.push(`## ${q.id} · ${q.titulo}`, '');
      if (q.nota) out.push(`> ${q.nota}`, '');
      try {
        await trx.raw('SAVEPOINT q');
        const { rows: rs } = await trx.raw(q.sql, { count_id: countId });
        if (!rs.length) { out.push('_Sin filas._', ''); continue; }
        const cols = Object.keys(rs[0]);
        out.push(`| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`);
        for (const r of rs) out.push(`| ${cols.map((c) => fmt(r[c])).join(' | ')} |`);
        out.push('');
      } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT q');
        out.push(`⛔ **NO MEDIDO**: ${e.message.slice(0, 200)}`, '');
      }
    }
  });
  await knex.destroy();
  const txt = out.join('\n');
  if (process.argv[3]) { fs.writeFileSync(process.argv[3], txt, 'utf8'); console.log('escrito', process.argv[3]); } else console.log(txt);
})().catch(async (e) => { console.error('ERR', e.message); await knex.destroy(); process.exit(1); });
