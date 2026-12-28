/**
 * `[ICR.8E.26]` Los códigos sin producto contra Postgres real, con el rol de la app, en una transacción que se revierte.
 *
 *  1. Salen los que el catálogo no conoce, de todas las sucursales, primero los de ésta; uno repetido sale una vez.
 *  2. ⛔ No salen los que ya se dieron de alta (exactos o con ceros a la izquierda), los descartados, los de un folio de
 *     prueba ni lo tecleado a medias.
 *  3. El que un supervisor ya dijo qué es trae su producto. 4. El punto y la lista cuentan lo mismo.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { InventoryPreparationService } from './preparacion.controller';

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = baseRealDisponible('los códigos sin producto no se ejercen contra base real', '[ICR.8E.26]').medir ? describe : describe.skip;

suite('[ICR.8E.26] códigos leídos que el catálogo no conoce (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let aqui = '';
  let otra = '';
  const k = Math.random().toString(36).slice(2, 7).toUpperCase();
  const base = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
  const cod = (n: number) => `99${n}${base}`;
  const servicio = () => new InventoryPreparationService({
    run: async <T>(fn: (t: Knex.Transaction) => Promise<T>) => {
      const sp = await trx.transaction();
      try {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        return await fn(sp);
      } finally { await sp.rollback(); }
    },
  } as never);
  const mios = async () => (await servicio().codigosSinProducto(aqui)).filter((x) => x.codigo.includes(base) || x.codigo === `M${k}`);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await asegurarVistasDelCorte(trx);
    // Una base local sin la migración de 8E.1 no tiene el descarte; en el CI ya está.
    await trx.raw('ALTER TABLE commercial.inventory_count_unidentified_scans ADD COLUMN IF NOT EXISTS discarded_at timestamptz, ADD COLUMN IF NOT EXISTS discarded_by uuid, ADD COLUMN IF NOT EXISTS discard_reason varchar(300)');
    const almacen = async (n: string) => (await trx('commercial.warehouses').insert({ tenant_id: M, code: `8E26${n}-${k}`, name: `Códigos ${n} ${k}` }).returning('id'))[0].id as string;
    aqui = await almacen('A');
    otra = await almacen('B');
    const folio = async (w: string, es_prueba: boolean) => {
      const [b] = await trx('commercial.warehouse_bins').insert({ tenant_id: M, warehouse_id: w, code: `T${randomUUID().slice(0, 6)}`, zona: 'T', pasillo: 'A', rack: 1, nivel: 1, active: true }).returning('id');
      const [c] = await trx('commercial.inventory_counts').insert({
        tenant_id: M, warehouse_id: w, folio: `INV-26-${randomUUID().slice(0, 8)}`, type: 'full', status: 'counting', es_prueba, ...(es_prueba ? { test_aisle_ids: [b.id] } : {}) }).returning('id');
      return { id: c.id as string, bin: b.id as string };
    };
    const [fa, fb, fp] = [await folio(aqui, false), await folio(otra, false), await folio(await almacen('P'), true)];
    const [m] = await trx('catalog.brands').insert({ tenant_id: M, nombre: `8E26 ${k}` }).returning('id');
    const producto = async (n: string) => (await trx('catalog.products').insert({ tenant_id: M, brand_id: m.id, nombre: `8E26 ${n} ${k}`, sku: `8E26${n}${k}` }).returning('id'))[0].id as string;
    const [p1, p2] = [await producto('1'), await producto('2')];
    await trx('catalog.product_barcodes').insert([{ tenant_id: M, product_id: p1, sku: `8E261${k}`, barcode: cod(3), unit: 'PZA', source: 'prueba' }, { tenant_id: M, product_id: p1, sku: `8E261${k}`, barcode: `0${cod(4)}`, unit: 'PZA', source: 'prueba' }]);
    const leer = (f: { id: string; bin: string }, barcode: string, extra: Record<string, unknown> = {}) =>
      trx('commercial.inventory_count_unidentified_scans').insert({ tenant_id: M, count_id: f.id, scan_uuid: randomUUID(), barcode, quantity: 1, bin_id: f.bin, counted_by: randomUUID(), ...extra });
    await leer(fb, cod(1));
    await leer(fb, cod(1));
    await leer(fa, cod(1));
    await leer(fb, cod(2), { resolved_product_id: p2, resolved_at: trx.fn.now() });
    await leer(fa, cod(3));
    await leer(fa, cod(4));
    await leer(fa, cod(5), { discarded_at: trx.fn.now(), discarded_by: randomUUID(), discard_reason: 'Era una etiqueta de precio' });
    await leer(fp, cod(6));
    await leer(fa, `M${k}`.slice(0, 5));
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('1–3 · sólo los que nadie conoce, una vez cada uno, primero los de aquí', async () => {
    const l = await mios();
    expect(l.map((x) => x.codigo)).toEqual([cod(1), cod(2)]);
    expect(l[0]).toMatchObject({ sucursal: `Códigos A ${k}`, sucursales: 2, producto: null, lugar: expect.stringMatching(/^T/) });
    expect(l[1]).toMatchObject({ sucursal: `Códigos B ${k}`, sucursales: 1, producto: `8E26 2 ${k}`, sku: `8E262${k}` });
    expect(Number.isNaN(Date.parse(l[0].visto_en))).toBe(false);
  });

  it('4 · el punto cuenta lo mismo que la lista', async () => {
    const todos = await servicio().codigosSinProducto(aqui);
    const p = (await servicio().revisar(aqui)).puntos.find((x) => x.clave === 'codigos');
    expect(p?.estado).toBe('revisar');
    expect(p?.detalle).toContain(`${todos.length.toLocaleString('es-MX')} códigos`);
    expect(p?.detalle).toContain('De esta sucursal: 1.');
  });
});
