/**
 * `[ICR.8E.24]` `[ICR.8E.25]` La revisión del día anterior contra Postgres real, con el rol de la app, en una transacción
 * que se revierte.
 *
 *  1. El mapa: cuenta los anaqueles vivos, los de bodega, y NOMBRA el apagado que no entraría al folio.
 *  2. Un producto cuyo único lugar está apagado no tiene lugar; la lista trae primero al que más valor guarda.
 *  3. Un folio real abierto falta; uno de prueba sólo se revisa.
 *  4. ⛔ Si una lectura truena, su punto sale «no medido» y las demás siguen.
 *  5. Un almacén que no existe para esta empresa da 404.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { InventoryPreparationService } from './preparacion.controller';

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = baseRealDisponible('la revisión del día anterior no se ejerce contra base real', '[ICR.8E.24]').medir ? describe : describe.skip;

suite('[ICR.8E.24] la revisión del día anterior (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let wh = '';
  let suc = '';
  let anaquel = '';
  const sku: Record<string, string> = {};
  const k = Math.random().toString(36).slice(2, 7).toUpperCase();
  /** Corre como `app_runtime`, no como superusuario (ley 8). `antes` = un cambio que sólo vive en ese savepoint. */
  const servicio = (antes?: (t: Knex.Transaction) => Promise<unknown>) => new InventoryPreparationService({
    run: async <T>(fn: (t: Knex.Transaction) => Promise<T>) => {
      const sp = await trx.transaction();
      try {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        if (antes) await antes(sp);
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        return await fn(sp);
      } finally { await sp.rollback(); }
    },
  } as never);
  const punto = async (clave: string, antes?: (t: Knex.Transaction) => Promise<unknown>) => (await servicio(antes).revisar(wh)).puntos.find((p) => p.clave === clave);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await asegurarVistasDelCorte(trx);
    suc = `7${Math.floor(Math.random() * 10)}-${k}`;
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `8E24-${k}`, name: `Revisión ${k}`, kepler_code: suc }).returning('id');
    wh = w.id as string;
    const bin = async (rack: number, nivel: number, extra: Record<string, unknown> = {}) => {
      const [b] = await trx('commercial.warehouse_bins').insert({
        tenant_id: M, warehouse_id: wh, code: `TA0${rack}${nivel}-${k}`, zona: 'T', pasillo: 'A', rack, nivel, active: true, ...extra }).returning('id');
      return b.id as string;
    };
    const b11 = await bin(1, 1);
    anaquel = b11;
    await bin(1, 2);
    await bin(2, 1, { inventory_class: 'bodega' });
    const apagado = await bin(3, 1, { active: false, estado: 'baja', motivo_estado: 'prueba 8E.24' });
    const [m] = await trx('catalog.brands').insert({ tenant_id: M, nombre: `8E24 ${k}` }).returning('id');
    const producto = async (cual: string, piezas: number, lugar: string | null) => {
      sku[cual] = `8E${cual}${k}`.slice(0, 20);
      const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: m.id, nombre: `8E24 ${cual} ${k}`, sku: sku[cual] }).returning('id');
      await trx('kepler_ods.kdil').insert({ sucursal: suc, c1: suc, c2: 0, c3: sku[cual], c4: piezas, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
      await trx('kepler_ods.kdii').insert({ sucursal: suc, c1: sku[cual], c11: 'PZA', c83: 'CJA', c84: 24, c77: '10', c79: 240 });
      if (lugar) await trx('commercial.bin_assignments').insert({ tenant_id: M, warehouse_id: wh, product_id: p.id, bin_id: lugar, presentacion: 1, papel: 'exhibicion_tienda' });
    };
    await producto('A', 5, b11);
    await producto('B', 3, null);
    await producto('C', 90, apagado);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('1 · el mapa cuenta lo vivo, la bodega aparte, y nombra el anaquel apagado', async () => {
    expect(await punto('mapa')).toMatchObject({ estado: 'listo', detalle: '2 anaqueles y 3 niveles.' });
    expect(await punto('bodega')).toMatchObject({ estado: 'listo', detalle: '1 anaquel es de bodega.' });
    expect(await punto('apagados')).toMatchObject({ estado: 'revisar', detalle: '1 anaquel apagado: TA03.' });
  });

  it('2 · un lugar apagado no es lugar; la lista los trae a los dos y nunca un importe', async () => {
    expect(await punto('sin_lugar')).toMatchObject({ estado: 'revisar', detalle: expect.stringContaining('2 de 3 productos') });
    const l = await servicio().sinLugar(wh);
    expect(l.map((x) => x.sku).sort()).toEqual([sku.B, sku.C].sort());
    expect(Object.keys(l[0]).sort()).toEqual(['marca', 'nombre', 'product_id', 'sku']);
  });

  it('3 · un folio real abierto falta; uno de prueba sólo se revisa', async () => {
    const folio = (es_prueba: boolean) => (t: Knex.Transaction) =>
      t('commercial.inventory_counts').insert({
        tenant_id: M, warehouse_id: wh, folio: `INV-8E24-${k}`, type: 'full', status: 'counting', es_prueba, ...(es_prueba ? { test_aisle_ids: [anaquel] } : {}) });
    expect((await punto('folio'))?.estado).toBe('listo');
    expect(await punto('folio', folio(false))).toMatchObject({ estado: 'falta', detalle: expect.stringContaining(`INV-8E24-${k}`) });
    expect((await punto('folio', folio(true)))?.estado).toBe('revisar');
  });

  it('4 · ⛔ si una lectura truena, su punto sale «no medido» y las demás siguen', async () => {
    const r = await servicio((t) => t.raw(`ALTER VIEW analytics.v_kepler_unapplied_receipts RENAME TO v_kepler_unapplied_receipts_x`)).revisar(wh);
    const e = Object.fromEntries(r.puntos.map((p) => [p.clave, p.estado]));
    expect(e.entradas).toBe('no_medido');
    expect(e.mapa).toBe('listo');
    expect(e.traspasos).toBe('listo');
    expect(e.folio).toBe('listo');
    // CONTROL: con la vista en su sitio sí se mide.
    expect((await punto('entradas'))?.estado).toBe('listo');
  });

  it('5 · un almacén que no existe da 404, y un id que no es id da 400', async () => {
    const st = (p: Promise<unknown>) => p.then(() => null, (e: { getStatus?: () => number }) => e.getStatus?.());
    expect(await st(servicio().revisar('00000000-0000-4000-8000-00000000dead'))).toBe(404);
    expect(await st(servicio().revisar('no-es-id'))).toBe(400);
  });
});
