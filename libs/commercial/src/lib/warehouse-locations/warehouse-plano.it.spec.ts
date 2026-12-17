/**
 * ⭐ `[UB.PL.26]` R2 — Prueba de INTEGRACIÓN del **plano libre en cuadros**, con el código real del servicio,
 * contra Postgres de verdad y **con el rol de la app** (`app_runtime`, el que usa la API en prod y que no salta
 * RLS). Regla 13: un endpoint que ESCRIBE no está probado hasta que se ejerció contra base real con lo que manda
 * la pantalla.
 *
 * El plano de fondo tiene la forma del único croquis acomodado a mano que hay en prod (2026-12-17), ya pasado a
 * cuadros: tres pasillos, C arriba, y dos anaqueles espalda con espalda en medio.
 *
 * Lo que se ejerce:
 *  1. Una cabecera se suelta EN MEDIO de un corredor, que en la rejilla no se podía.
 *  2. Un pasillo partido se recorre entero en un solo gesto aunque el primer cuadro de un tramo caiga donde
 *     estaba el del otro (las dos pasadas de `escribirLugares`).
 *  3. ⛔ Un choque se niega con 409 y no mueve NADA; una cara de otro almacén es 404; sin escritura, 403.
 *  4. Partir deja dos tramos en la base, con su slot y en los cuadros donde ya estaban; ⛔ en el primer rack no.
 *  5. Unir los deja como estaban y RETIRA la otra (quién y cuándo); ⛔ si juntos ya no caben, no se unen.
 *  6. Una cara de nones puede guardar su tramo desde la configuración.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod. Todo en una transacción que se
 * revierte.
 */
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { WarehouseFixturesService } from './warehouse-fixtures.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const USER = '00000000-0000-0000-0000-00000000b326';
const SUC = '93';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const MIGS_CROQUIS = [
  MIG('20261126091514_ub_pl1_warehouse_fixtures_croquis.js'),
  MIG('20261126162615_ub_pl11_caras_del_croquis.js'),
  MIG('20261126171303_ub_pl12_la_cara_se_configura.js'),
  MIG('20261127093312_ub_pl14_cara_legado_nullable.js'),
];
const MIG_PLANO = MIG('20261217083041_ub_pl26_plano_libre_en_cuadros.js');

async function migUp(rel: string, trx: Knex.Transaction): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(trx);
}

const suite = baseRealDisponible('el plano en cuadros no se ejerce contra base real', '[UB.PL.26]').medir ? describe : describe.skip;

suite('[UB.PL.26] el plano en cuadros, contra Postgres real con el rol de la app (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: WarehouseFixturesService;
  const id: Record<string, string> = {};

  const cara = (cid: string) =>
    trx('commercial.warehouse_fixture_faces').where({ id: cid }).first('slot', 'racks_modo', 'rack_desde', 'rack_hasta', 'fila', 'columna', 'mira', 'deleted_at', 'deleted_by');
  const lugar = async (cid: string) => {
    const c = await cara(cid);
    return [c.fila == null ? null : Number(c.fila), c.columna == null ? null : Number(c.columna), c.mira];
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await trx.schema.withSchema('commercial').hasTable('warehouse_fixtures'))) {
      for (const m of MIGS_CROQUIS) await migUp(m, trx);
    }
    // La base de prueba puede venir de antes de la migración del plano: se le aplica (es idempotente).
    const { rows: tope } = await trx.raw(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'ck_faces_slot'`);
    if (!/16/.test(String(tope[0]?.d ?? ''))) await migUp(MIG_PLANO, trx);

    const [w] = await trx('commercial.warehouses')
      .insert({ id: randomUUID(), tenant_id: M, code: `PL26-${SUC}`, name: 'PL26 sucursal prueba', kepler_code: SUC, wincaja_source_branch: SUC })
      .returning('id');
    const [otro] = await trx('commercial.warehouses').insert({ id: randomUUID(), tenant_id: M, code: 'PL26-92', name: 'PL26 Otra sucursal', kepler_code: '92' }).returning('id');
    id['w'] = w.id;
    id['otro'] = otro.id;

    const pieza = async (clave: string, warehouse: string, tipo: string, pasillo: string, racks: number) => {
      const [p] = await trx('commercial.warehouse_fixtures')
        .insert({ tenant_id: M, warehouse_id: warehouse, zona: 'T', tipo, pasillo, racks, niveles: 4, created_by: USER, updated_by: USER })
        .returning('id');
      id[clave] = p.id;
    };
    await pieza('A', id['w'], 'anaquel', 'A', 22);
    await pieza('B', id['w'], 'anaquel', 'B', 22);
    await pieza('C', id['w'], 'anaquel', 'C', 18);
    await pieza('D', id['w'], 'cabecera', 'D', 3);
    await pieza('X', id['otro'], 'anaquel', 'A', 10);

    const ponerCara = async (clave: string, pieza: string, warehouse: string, slot: number, modo: string, l: [number, number, string] | null) => {
      const [c] = await trx('commercial.warehouse_fixture_faces')
        .insert({
          tenant_id: M, fixture_id: id[pieza], warehouse_id: warehouse, zona: 'T', slot, racks_modo: modo,
          fila: l ? l[0] : null, columna: l ? l[1] : null, mira: l ? l[2] : null, created_by: USER, updated_by: USER,
        })
        .returning('id');
      id[clave] = c.id;
    };
    // El plano de la tienda, ya en cuadros: un rack, un cuadro; corredores de un cuadro.
    await ponerCara('Cn', 'C', id['w'], 1, 'nones', [1, 1, 'abajo']);
    await ponerCara('Bn', 'B', id['w'], 1, 'nones', [3, 1, 'abajo']);
    await ponerCara('Cp', 'C', id['w'], 2, 'pares', [3, 1, 'arriba']);
    await ponerCara('Bp', 'B', id['w'], 2, 'pares', [5, 1, 'arriba']);
    await ponerCara('An', 'A', id['w'], 1, 'nones', [5, 1, 'abajo']);
    await ponerCara('Ap', 'A', id['w'], 2, 'pares', [7, 1, 'arriba']);
    await ponerCara('D', 'D', id['w'], 1, 'todos', null);
    await ponerCara('X', 'X', id['otro'], 1, 'todos', [1, 1, 'abajo']);

    // ⭐ De aquí en adelante, todo como la API en prod: sin superusuario, con RLS.
    await trx.raw('SET LOCAL ROLE app_runtime');

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: USER }) };
    const scope = {
      warehouseIds: async () => null,
      current: async () => ({}),
      canWrite: (_r: unknown, _dim: string, valor: string) => valor === SUC,
    };
    svc = new WarehouseFixturesService(tk as never, tenantCtx as never, scope as never);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('corre con el rol de la app, no como superusuario', async () => {
    const { rows } = await trx.raw('SELECT current_user AS u, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS salta');
    expect(rows[0]).toEqual({ u: 'app_runtime', salta: false });
  });

  it('una cabecera se suelta EN MEDIO del corredor, y queda escrita', async () => {
    const r = await svc.acomodoEnElPlano({ warehouse_id: id['w'], zona: 'T', gestos: [{ id: id['D'], fila: 2, columna: 12, mira: 'derecha' }] });
    expect(r.movidas).toBe(1);
    expect(await lugar(id['D'])).toEqual([2, 12, 'derecha']);
    expect(r.caras.find((c) => c.id === id['D'])).toMatchObject({ fila: 2, columna: 12, mira: 'derecha' });
  });

  it('⛔ un choque se niega con 409 y NO mueve nada, ni las caras que sí cabían', async () => {
    await expect(
      svc.acomodoEnElPlano({
        warehouse_id: id['w'],
        zona: 'T',
        gestos: [
          { id: id['Ap'], fila: 9, columna: 1, mira: 'arriba' },
          // La cabecera mide 3: desde la columna 9 su primer cuadro es el último de los nones de C.
          { id: id['D'], fila: 1, columna: 9, mira: 'abajo' },
        ],
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await lugar(id['Ap'])).toEqual([7, 1, 'arriba']);
    expect(await lugar(id['D'])).toEqual([2, 12, 'derecha']);
  });

  it('⛔ una cara de OTRO almacén en el gesto es 404, y no se mueve nada', async () => {
    await expect(
      svc.acomodoEnElPlano({ warehouse_id: id['w'], zona: 'T', gestos: [{ id: id['X'], fila: 20, columna: 20, mira: 'abajo' }] }),
    ).rejects.toMatchObject({ status: 404 });
    expect(await lugar(id['X'])).toEqual([1, 1, 'abajo']);
  });

  it('⛔ sin escritura en esa sucursal, 403 con su nombre', async () => {
    await expect(
      svc.acomodoEnElPlano({ warehouse_id: id['otro'], zona: 'T', gestos: [{ id: id['X'], fila: 20, columna: 20, mira: 'abajo' }] }),
    ).rejects.toMatchObject({ status: 403, message: expect.stringMatching(/PL26 Otra sucursal/) });
  });

  it('partir los nones de B en el rack 13 deja dos tramos en la base, y el nuevo donde ya estaban esos racks', async () => {
    const r = await svc.partirCaraEnElPlano(id['Bn'], { en_rack: 13 });
    const nueva = r.caras.find((c) => c.fixture_id === id['B'] && c.id !== id['Bn'] && c.id !== id['Bp']);
    expect(nueva).toBeDefined();
    id['Bn2'] = nueva!.id;
    expect(await cara(id['Bn'])).toMatchObject({ racks_modo: 'nones', rack_desde: 1, rack_hasta: 11, fila: 3, columna: 1, mira: 'abajo' });
    expect(await cara(id['Bn2'])).toMatchObject({ slot: 3, racks_modo: 'nones', rack_desde: 13, rack_hasta: 21, fila: 3, columna: 7, mira: 'abajo' });
  });

  it('⛔ partir en el primer rack de la cara se niega y no escribe nada', async () => {
    await expect(svc.partirCaraEnElPlano(id['Bn2'], { en_rack: 13 })).rejects.toMatchObject({ status: 409 });
    expect(await cara(id['Bn2'])).toMatchObject({ rack_desde: 13, rack_hasta: 21 });
    const { rows } = await trx.raw(`SELECT count(*)::int AS n FROM commercial.warehouse_fixture_faces WHERE fixture_id = ? AND deleted_at IS NULL`, [id['B']]);
    expect(rows[0].n).toBe(3);
  });

  it('el pasillo partido se recorre entero en UN gesto, aunque un tramo caiga donde estaba el otro', async () => {
    // Bn ocupa las columnas 1–6 y Bn2 las 7–11. Correr los dos 6 a la derecha pone el primer cuadro de Bn
    // exactamente donde estaba el de Bn2: en una sola pasada, el índice lo vería como choque.
    const r = await svc.acomodoEnElPlano({
      warehouse_id: id['w'],
      zona: 'T',
      gestos: [
        { id: id['Bn'], fila: 3, columna: 7, mira: 'abajo' },
        { id: id['Bn2'], fila: 3, columna: 13, mira: 'abajo' },
      ],
    });
    expect(r.movidas).toBe(2);
    expect(await lugar(id['Bn'])).toEqual([3, 7, 'abajo']);
    expect(await lugar(id['Bn2'])).toEqual([3, 13, 'abajo']);
  });

  it('⛔ si juntos ya no caben donde está el primero, no se unen y nada cambia', async () => {
    // El segundo tramo se lleva lejos y la cabecera se pone en la fila 3 mirando abajo, justo después del
    // primero: unir haría crecer a Bn encima de ella.
    await svc.acomodoEnElPlano({
      warehouse_id: id['w'],
      zona: 'T',
      gestos: [
        { id: id['Bn2'], fila: 11, columna: 1, mira: 'abajo' },
        { id: id['D'], fila: 3, columna: 13, mira: 'abajo' },
      ],
    });
    await expect(svc.unirCarasEnElPlano({ cara_a: id['Bn'], cara_b: id['Bn2'] })).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/ya no caben/),
    });
    expect((await cara(id['Bn2'])).deleted_at).toBeNull();
    expect(await cara(id['Bn'])).toMatchObject({ rack_desde: 1, rack_hasta: 11 });
  });

  it('unir los dos tramos los deja como la corrida entera, y RETIRA el otro con quién y cuándo', async () => {
    await svc.acomodoEnElPlano({ warehouse_id: id['w'], zona: 'T', gestos: [{ id: id['D'], fila: 2, columna: 30, mira: 'derecha' }] });
    const r = await svc.unirCarasEnElPlano({ cara_a: id['Bn2'], cara_b: id['Bn'] });
    expect(r.caras.some((c) => c.id === id['Bn2'])).toBe(false);
    expect(await cara(id['Bn'])).toMatchObject({ racks_modo: 'nones', rack_desde: null, rack_hasta: null, fila: 3, columna: 7 });
    const retirada = await cara(id['Bn2']);
    expect(retirada.deleted_at).not.toBeNull();
    expect(retirada.deleted_by).toBe(USER);
  });

  it('⛔ no se unen tramos de dos muebles distintos', async () => {
    await expect(svc.unirCarasEnElPlano({ cara_a: id['An'], cara_b: id['Bn'] })).rejects.toMatchObject({ status: 409 });
  });

  it('una cara de nones guarda su tramo desde la configuración, y sin extremos vuelve a la corrida entera', async () => {
    await svc.cambiarCara(id['Cn'], { fixture_id: id['C'], racks_modo: 'nones', rack_desde: 1, rack_hasta: 9 });
    expect(await cara(id['Cn'])).toMatchObject({ racks_modo: 'nones', rack_desde: 1, rack_hasta: 9 });
    await svc.cambiarCara(id['Cn'], { fixture_id: id['C'], racks_modo: 'nones', rack_desde: null, rack_hasta: null });
    expect(await cara(id['Cn'])).toMatchObject({ racks_modo: 'nones', rack_desde: null, rack_hasta: null });
  });
});
