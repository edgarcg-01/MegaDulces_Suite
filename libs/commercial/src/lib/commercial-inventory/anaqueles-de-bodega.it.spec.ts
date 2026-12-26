/**
 * `[ICR.FL.M5]` «Contar la bodega un día antes» sólo sirve si el mapa tiene anaqueles de bodega. La lista de anaqueles dice
 * cuáles lo son con la misma regla que reparte la cola en preconteo (`condicionDePreconteo`): TODOS sus niveles activos.
 *
 * El croquis: BA01 bodega pura, TA01 venta, TB01 mixto (nivel 1 venta, nivel 2 bodega). Todo en una transacción que se
 * revierte. Sin TP_IT_DB se declara NO MEDIDO; contra una base ajena, aborta.
 */
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { leerAnaquelesParaPrueba } from './folio-de-prueba.sql';
import { condicionDePreconteo } from './preconteo';

const URL = process.env.TP_IT_DB ?? '';
const M = '00000000-0000-0000-0000-00000000d01c';
const PROD_SYSTEM_ID = '7688376744939610156';

const suite = baseRealDisponible('qué anaqueles del mapa son sólo de bodega', '[ICR.FL.M5]').medir ? describe : describe.skip;

suite('[ICR.FL.M5] anaqueles de bodega del mapa (Postgres local, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let wh = '';
  const s = `${Date.now().toString(36)}`.toUpperCase();

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `AB-${s}`.slice(0, 20), name: `Bodega ${s}` }).returning('id');
    wh = w.id as string;
    const croquis: [string, string, string, number, number, string][] = [
      ['BA011', 'B', 'A', 1, 1, 'bodega'], ['BA012', 'B', 'A', 1, 2, 'bodega'],
      ['TA011', 'T', 'A', 1, 1, 'venta'], ['TB011', 'T', 'B', 1, 1, 'venta'], ['TB012', 'T', 'B', 1, 2, 'bodega'],
    ];
    for (const [code, zona, pasillo, rack, nivel, clase] of croquis) {
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: wh, code, familia: 'ubicacion', zona, pasillo, rack, nivel, estado: 'activa' }).returning('id');
      await trx('commercial.warehouse_bins').where({ id: b.id }).update({ inventory_class: clase });
    }
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('dice bodega sólo al que tiene TODOS sus niveles de bodega, igual que la cola del preconteo', async () => {
    const lista = await leerAnaquelesParaPrueba(trx, wh);
    expect(Object.fromEntries(lista.map((a) => [a.code, a.bodega]))).toEqual({ BA01: true, TA01: false, TB01: false });
    const c = condicionDePreconteo('rack', ['bodega']);
    const cola = await trx.raw(`SELECT DISTINCT rack.zona || rack.pasillo AS p FROM commercial.warehouse_bins rack WHERE rack.warehouse_id = ? AND ${c.sql}`, [wh, ...c.bindings]);
    expect(cola.rows.map((r: { p: string }) => r.p)).toEqual(['BA']);
  });
});
