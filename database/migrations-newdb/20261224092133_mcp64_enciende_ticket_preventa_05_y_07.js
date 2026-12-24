'use strict';
/**
 * `[MCP.64]` — Enciende «Cobrar en Kepler» (`ticket_preventa`) en **Zamora Centro (05)** y **Morelia Madero (07)**, las dos
 * con **tope 100 tickets al día**. Orden de Edgar del 2026-12-24, con el alcance que él mismo acotó: pidió «todas las
 * sucursales» y se le midió que sólo seis tienen caja de ruta; eligió estas dos.
 *
 * ── Lo medido en PROD antes de escribirla (sólo lectura, 2026-12-24) ────────────────────────
 *  · La caja de la ruta, del 1-nov al 24-dic (la consulta de §16.1, que el plan exigía correr ANTES de encender):
 *    05 → vendedor `3V001`, caja **2**: 665 tickets en 45 días, ninguno en otra caja.
 *    07 → vendedores `2V001` y `2V003`, caja **4**: 2,583 tickets en 45 días; 3 sueltos en otras cajas en dos meses.
 *    Las dos confirman el registro de §16.1, que estaba medido sólo hasta el 9-oct en una copia local.
 *  · El tope: la 01, que es la que más mueve, lleva 300 tickets escritos por la Suite y su día pico fueron **43**.
 *    100 deja más del doble de holgura. La 07 teclea hoy unos 57 diarios en Kepler: también le entra.
 *  · La veda del inventario (regla 10): se cuenta 8 Esquinas (03) el 26, Hidalgo (01) el 27 y Morelia Abastos (08) el 28.
 *    **Ni la 05 ni la 07 están en esa lista**, así que ninguna de las dos entra en la veda.
 *
 * ⛔ No toca la 01: sigue encendida y sin tope, como estaba.
 * ⛔ No enciende una sucursal cuya caja no sea la medida: el `WHERE` exige `caja = 2` en la 05 y `caja = 4` en la 07. Si
 *    alguien la cambió, esa fila no se enciende y el renglón que imprime lo deja ver.
 *
 * ⚠️ **NO MEDIDO, y hay que mirarlo con el primer ticket real de cada una:**
 *  · El `GRANT` de `kepler_push` sobre las tablas del ticket en los Kepler de la 05 y la 07 (paso 3 de §16.2, se hace
 *    desde `md` con `--usuario sa`). El canal existe —la Suite ya escribe ahí por `cliente`, `compra` y `comprobacion_gasto`—
 *    pero el permiso sobre `kdm1`, `kdil`, `kdik`, `kdpv_folio_caja` y la póliza no se comprobó.
 *  · **En la 07 nadie tiene la llave `PREVENTA_COBRAR_EN_KEPLER`**: encenderla no abre el cobro a ninguna persona hasta que
 *    se reparta. En la 05 la tienen tres (la encargada, el auxiliar y la vendedora vecinal).
 *  · D-64.2: en Zamora Centro la caja 2 **mezcla** la venta de la ruta con otras ventas del mostrador, así que su corte deja
 *    de ser sólo de la ruta. La encargada tiene que saberlo antes del primer ticket.
 *
 * ⚠️ Sólo hace UPDATE: la compuerta del despliegue la clasifica NO_MEDIDO y frena al equipo. Se aplica a mano enseguida.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TIPO = 'ticket_preventa';
const TOPE = 100;
/** Sucursal y la caja que la medición de prod confirmó. Encender exige que el renglón siga teniendo ESA caja. */
const ENCIENDE = [['05', 2], ['07', 4]];
const NOTA = '[MCP.64] Encendida el 2026-12-24 por orden de Edgar, con tope 100/dia. Caja confirmada en prod (1-nov a 24-dic).';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

  for (const [sucursal, caja] of ENCIENDE) {
    const r = await knex.raw(
      `UPDATE commercial.kepler_push_switch
          SET encendida = true, tope_dia = ?, nota = ?, updated_at = now()
        WHERE tenant_id = ? AND tipo = ? AND sucursal = ? AND caja = ?`,
      [TOPE, NOTA, TENANT, TIPO, sucursal, caja]);
    if (r.rowCount !== 1) {
      console.log(`[MCP.64] ⚠️ la ${sucursal} NO se encendió: no hay un renglón de ${TIPO} con caja ${caja} (${r.rowCount} filas)`);
    }
  }

  const { rows } = await knex.raw(
    `SELECT sucursal, caja, encendida, tope_dia FROM commercial.kepler_push_switch
      WHERE tenant_id = ? AND tipo = ? ORDER BY sucursal`, [TENANT, TIPO]);
  for (const x of rows) {
    console.log(`[MCP.64] ${x.sucursal}: caja ${x.caja ?? 'sin registrar'} · ${x.encendida ? 'ENCENDIDA' : 'apagada'} · tope ${x.tope_dia ?? 'sin tope'}`);
  }
  console.log('[MCP.64] ⚠️ los permisos viajan en el JWT: quien tenga la llave tiene que volver a entrar.');
};

/** Devuelve la 05 y la 07 a apagadas con tope 1, como nacieron en `20261216090312`. ⛔ No toca la 01. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex.raw(
    `UPDATE commercial.kepler_push_switch
        SET encendida = false, tope_dia = 1, updated_at = now()
      WHERE tenant_id = ? AND tipo = ? AND sucursal = ANY(?::text[])`,
    [TENANT, TIPO, ENCIENDE.map(([s]) => s)]);
};
