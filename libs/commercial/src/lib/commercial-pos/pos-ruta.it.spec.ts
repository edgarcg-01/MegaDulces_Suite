/**
 * `[RD.CAJA.6]` `[RD.CAJA.8]` Prueba de INTEGRACIÓN de la caja de ruta. Contra Postgres real, como `app_runtime`, en una
 * transacción que se revierte. Los actos entran por la misma puerta que los sube el equipo (`ingerirLoteCaja`): si la
 * migración `rd_caja_carga_y_regreso_del_camion` no está, la base los rechaza y esto se pone rojo.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { PROTOCOLO_CAJA_VERSION, textoParaHuella, type EventoCaja, type EventoSinHuella, type TipoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { huellaDe, ingerirLoteCaja, registrarDispositivo } from './pos-libro';
import { diasDeRuta, embarquesPorRecibir, equipoDeRuta, rutasDeSucursal } from './pos-ruta';

const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = `IT${randomBytes(3).toString('hex')}`;
const suite = baseRealDisponible('la caja de ruta no corre contra la base', '[RD.CAJA]').medir ? describe : describe.skip;
type ActoIt = { kind: TipoEventoCaja; at: string; payload: Record<string, unknown>; quien?: string };

suite('[RD.CAJA] caja de ruta contra Postgres real (transacción revertida)', () => {
  let knex: Knex, trx: Knex.Transaction;
  const equipo = randomUUID(), caja = randomUUID();

  async function subir(id: string, label: string, actos: ActoIt[]) {
    await registrarDispositivo(trx, { tenantId: M, deviceId: id, warehouseCode: SUC, label, registradoPor: 'ENCARGADA' });
    const eventos: EventoCaja[] = [];
    let prev: string | null = null;
    for (const [i, a] of actos.entries()) {
      const e: EventoSinHuella = { v: PROTOCOLO_CAJA_VERSION, event_id: randomUUID(), device_id: id, seq: i + 1, kind: a.kind, occurred_at: a.at, warehouse_code: SUC, actor: 'VENDE', authorized_by: a.quien ?? null, payload: a.payload, prev_hash: prev };
      prev = huellaDe(textoParaHuella(e));
      eventos.push({ ...e, hash: prev });
    }
    const r = await ingerirLoteCaja(trx, { tenantId: M, deviceId: id, eventos, subidoPor: 'IT' });
    expect(r.resultados.map((x) => x.estado)).toEqual(actos.map(() => 'nuevo'));
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: process.env.TP_IT_DB ?? '', pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    await subir(equipo, 'Ruta 9921', [
      { kind: 'turno_abierto', at: '2026-12-15T07:00:00-06:00', payload: { practica: true } },
      { kind: 'carga_recibida', at: '2026-12-15T07:30:00-06:00', payload: { practica: true, ruta: '9921', serie: '', folio: 'F1', renglones: [{ sku: 'A', producto: 'P', unidad: 'CJA', embarque: 7, subio: 5 }] }, quien: 'SUPER1' },
      { kind: 'mercancia_regresada', at: '2026-12-15T23:30:00-06:00', payload: { practica: true, ruta: '9921', renglones: [{ sku: 'A', producto: 'P', unidad: 'CJA', cantidad: 2, motivo: 'No se vendió' }] } },
      // Ya es 16 en México: no es del 15.
      { kind: 'mercancia_regresada', at: '2026-12-16T00:30:00-06:00', payload: { practica: true, ruta: '9921', renglones: [{ sku: 'A', producto: 'P', unidad: 'CJA', cantidad: 9, motivo: 'Dañado' }] } },
    ]);
    // Una caja de tienda de la misma sucursal no es una ruta.
    await subir(caja, 'Caja 1', [{ kind: 'turno_abierto', at: '2026-12-15T08:00:00-06:00', payload: { practica: true } }]);
  }, 120_000);

  afterAll(async () => { if (trx && !trx.isCompleted()) await trx.rollback(); if (knex) await knex.destroy(); });

  it('el día sale sólo de los equipos de ruta y de esa fecha en México', async () => {
    const dias = await diasDeRuta(trx, M, '2026-12-15', [SUC]);
    expect(dias.map((d) => d.ruta)).toEqual(['9921']);
    expect(dias[0].productos).toEqual([{ sku: 'A', producto: 'P', unidad: 'CJA', embarque: 7, subio: 5, vendio: 0, regreso: 2, cambio: 3 }]);
    expect(dias[0].por_revisar).toEqual(['1 producto no coincide con el embarque F1', 'Nadie recibió la mercancía que regresó']);
    expect(await diasDeRuta(trx, M, '2026-12-15', [])).toEqual([]);
    expect(await diasDeRuta(trx, M, '2026-12-15', ['no'])).toEqual([]);
  });

  it('la ruta sale del equipo registrado; una caja de tienda no tiene', async () => {
    expect(await equipoDeRuta(trx, M, equipo)).toEqual({ warehouse_code: SUC, ruta: '9921' });
    await expect(equipoDeRuta(trx, M, caja)).rejects.toThrow('no es de una ruta');
    await expect(equipoDeRuta(trx, M, randomUUID())).rejects.toThrow('no está registrado');
  });

  it('las lecturas del embarque y de las rutas corren con el rol de la app', async () => {
    expect(await embarquesPorRecibir(trx, M, { warehouse_code: SUC, ruta: '9921' }, '2026-12-15')).toEqual([]);
    expect(await rutasDeSucursal(trx, M, SUC)).toEqual([]);
  });

  it('la base acepta firmar la carga y el regreso, y sigue rechazando un acto inventado', async () => {
    const { rows } = await trx.raw(`SELECT conname, pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname IN ('commercial_pos_events_kind_chk', 'pos_approvals_act_chk') ORDER BY 1`);
    expect(rows).toHaveLength(2);
    for (const v of ['carga_recibida', 'mercancia_regresada']) expect(rows[0].d).toContain(`'${v}'`);
    for (const v of ['carga', 'regreso', 'corte']) expect(rows[1].d).toContain(`'${v}'`);
  });
});
