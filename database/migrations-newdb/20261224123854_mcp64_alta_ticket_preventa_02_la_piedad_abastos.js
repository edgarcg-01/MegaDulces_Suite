/**
 * [MCP.64] «Cobrar en Kepler» se enciende en La Piedad Abastos (02), caja 2, con tope 100/dia.
 *
 * Orden de Edgar del 2026-12-24: la gente de la 02 ya tiene repartida la llave
 * PREVENTA_COBRAR_EN_KEPLER (42dmar, claudia_pimentel) y al intentar cobrar recibia
 * «La escritura de tickets esta apagada en la 02»: la tabla no tenia renglon para esa
 * sucursal. Esto es un ALTA, no un encendido -- la 01, la 05 y la 07 ya lo tenian.
 *
 * La caja NO es arbitraria: la Suite copia la plantilla del ultimo ticket de ruta vivo
 * de esa caja (U-D-10, cajero NVNNN, no cancelado). Medido en prod el 2026-12-24 sobre
 * analytics.erp_sale_tickets: la caja 2 de la 02 lleva 1,164 tickets de ruta desde el
 * 1-oct (cajeros 1V003 y 1V004), con 15 a 23 por dia habil hasta el 23-dic. La segunda
 * caja de la 02 con tickets de ruta es la 4, con 43, todos de octubre.
 *
 * Tope 100/dia contra 16-23 diarios medidos: entre 4 y 6 veces el uso real.
 *
 * ⛔ Fuera de alcance: 8 Esquinas (03). Su unico ticket de ruta en oct-dic es uno solo
 * (caja 3, 15-dic), que no alcanza para fijar la caja, y su inventario es el 26-dic.
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const SUCURSAL = '02';
const TIPO = 'ticket_preventa';
const CAJA = 2;
const TOPE = 100;
const NOTA = '[MCP.64] Alta el 2026-12-24 por orden de Edgar, con tope 100/dia. Caja 2 confirmada en prod: 1,164 tickets de ruta desde el 1-oct (1V003, 1V004), 15-23 por dia habil hasta el 23-dic.';

exports.up = async function up(knex) {
  const r = await knex.raw(
    `INSERT INTO commercial.kepler_push_switch
       (tenant_id, sucursal, tipo, encendida, tope_dia, caja, nota,
        genera_orden, reinicia_acumulados, created_at, updated_at)
     VALUES (?, ?, ?, true, ?, ?, ?, false, true, now(), now())
     ON CONFLICT (tenant_id, sucursal, tipo) DO UPDATE
        SET encendida = true, tope_dia = EXCLUDED.tope_dia,
            caja = EXCLUDED.caja, nota = EXCLUDED.nota, updated_at = now()`,
    [TENANT, SUCURSAL, TIPO, TOPE, CAJA, NOTA]);

  if (r.rowCount !== 1) {
    throw new Error(`[MCP.64] esperaba mover 1 renglon de la ${SUCURSAL} y movio ${r.rowCount}`);
  }

  // Lo que quedo, leido de vuelta: la migracion dice lo que movio, no lo que queria mover.
  const v = await knex.raw(
    `SELECT sucursal, caja, encendida, tope_dia
       FROM commercial.kepler_push_switch
      WHERE tenant_id = ? AND tipo = ? ORDER BY sucursal`, [TENANT, TIPO]);
  for (const f of v.rows) {
    console.log(`[MCP.64] ${f.sucursal}: caja ${f.caja} · ${f.encendida ? 'ENCENDIDA' : 'apagada'} · tope ${f.tope_dia ?? 'sin tope'}`);
  }
  const mia = v.rows.find((f) => f.sucursal === SUCURSAL);
  if (!mia || !mia.encendida || Number(mia.caja) !== CAJA || Number(mia.tope_dia) !== TOPE) {
    throw new Error(`[MCP.64] la ${SUCURSAL} no quedo como se pidio: ${JSON.stringify(mia)}`);
  }
};

exports.down = async function down(knex) {
  // El renglon de la 02 no existia antes de esta migracion: se retira entero.
  // ⛔ No toca la 01, la 05 ni la 07.
  const r = await knex.raw(
    `DELETE FROM commercial.kepler_push_switch
      WHERE tenant_id = ? AND sucursal = ? AND tipo = ?`, [TENANT, SUCURSAL, TIPO]);
  console.log(`[MCP.64] retirado el renglon de la ${SUCURSAL}: ${r.rowCount} fila(s)`);
};
