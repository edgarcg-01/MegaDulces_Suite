/**
 * ⭐ `[UB.PL.20]` R6a — Prueba de INTEGRACIÓN de **agregar y retirar un mueble** desde el editor, con el
 * código real del servicio, contra Postgres de verdad y **con el rol de la app** (`app_runtime`, sin
 * saltarse RLS). Ley 6: un endpoint que escribe no está probado hasta que corrió contra base real, con el
 * rol de la app y con lo que manda la pantalla.
 *
 * Las decisiones que ejerce (firmadas por Edgar el 2026-12-21, anexo del planograma §R6):
 *  - D-R6.1: agregar un mueble crea sus códigos en el mismo paso; los que ya existen sólo se cuelgan, sin
 *    cambiarles nada. Una caja o un mostrador no crean ninguno.
 *  - D-R6.2: retirar un mueble sólo si ninguna de sus ubicaciones tiene producto asignado ni existencia. Se
 *    retira, no se borra: sus códigos se quedan, sin mueble, y vuelven a salir en «Recoger las que faltan».
 *
 * Lo que se ejerce:
 *  1. La simulación dice cuántos códigos son nuevos y cuántos ya existían, y no escribe nada.
 *  2. El alta, con el cuerpo de la pantalla: crea los que faltan, cuelga los que ya existían SIN tocarlos,
 *     guarda la letra en mayúscula y hace nacer al mueble con sus caras SIN lugar en el plano.
 *  3. ⛔ El segundo clic (la misma llave) devuelve el mismo mueble y no crea nada.
 *  4. ⛔ Una letra que ya es de otro mueble se niega con 409 que lo dice, y no escribe nada.
 *  5. Una caja no lleva códigos; con letra, se niega.
 *  6. ⛔ Retirar un mueble con producto asignado, o con existencia, se niega con 409 que nombra la
 *     ubicación, y no toca nada.
 *  7. Sin producto, se retira: mueble y caras con quién y cuándo, sus códigos intactos y sin mueble, y
 *     «Recoger las que faltan» lo vuelve a armar.
 *  8. ⛔ Retirarlo dos veces es 404; sin escritura en esa sucursal, 403.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod. Todo en una transacción que se
 * revierte.
 */
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { WarehouseFixturesService } from './warehouse-fixtures.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import type { CrearPiezaBody } from '@megadulces/contracts';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const USER = '00000000-0000-0000-0000-00000000b320';
const SUC = '94';

const suite = baseRealDisponible('agregar y retirar un mueble no se ejerce contra base real', '[UB.PL.20]').medir ? describe : describe.skip;

suite('[UB.PL.20] agregar y retirar un mueble, contra Postgres real con el rol de la app (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: WarehouseFixturesService;
  const id: Record<string, string> = {};

  /** Lo que manda la ventana «Agregar mueble»: sin fila ni columna, con la llave que genera al abrirse. */
  const cuerpo = (over: Partial<CrearPiezaBody>): CrearPiezaBody => ({
    id: randomUUID(),
    warehouse_id: id['w'],
    zona: 'T',
    tipo: 'cabecera',
    pasillo: 'E',
    racks: 2,
    niveles: 3,
    label: null,
    ...over,
  });
  const cuantos = async (tabla: string, where: Record<string, unknown>, vivas = false) => {
    const q = trx(tabla).where(where);
    if (vivas) q.whereNull('deleted_at');
    const [{ n }] = await q.count<{ n: string }[]>('* as n');
    return Number(n);
  };
  const ubicacion = (code: string) =>
    trx('commercial.warehouse_bins').where({ warehouse_id: id['w'], code }).first('id', 'code', 'label', 'fixture_id', 'created_by', 'active', 'tipo');
  /** Un error del servicio como lo ve la pantalla: su estado HTTP y su texto. */
  const falla = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      const x = e as { getStatus?: () => number; message?: string };
      return { status: x.getStatus?.() ?? 500, mensaje: String(x.message ?? '') };
    }
    return { status: 200, mensaje: '' };
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    const [w] = await trx('commercial.warehouses')
      .insert({ id: randomUUID(), tenant_id: M, code: `PL20-${SUC}`, name: 'PL20 sucursal prueba', kepler_code: SUC, wincaja_source_branch: SUC })
      .returning('id');
    const [otro] = await trx('commercial.warehouses').insert({ id: randomUUID(), tenant_id: M, code: 'PL20-91', name: 'PL20 Otra sucursal', kepler_code: '91' }).returning('id');
    id['w'] = w.id;
    id['otro'] = otro.id;

    // Un anaquel que ya está, con la letra A: la que no se puede repetir.
    const [a] = await trx('commercial.warehouse_fixtures')
      .insert({ tenant_id: M, warehouse_id: w.id, zona: 'T', tipo: 'anaquel', pasillo: 'A', racks: 4, niveles: 2, created_by: USER, updated_by: USER })
      .returning('id');
    id['A'] = a.id;
    // Un mueble de OTRA sucursal, para el alcance.
    const [x] = await trx('commercial.warehouse_fixtures')
      .insert({ tenant_id: M, warehouse_id: otro.id, zona: 'T', tipo: 'isla', pasillo: 'X', racks: 1, niveles: 1, created_by: USER, updated_by: USER })
      .returning('id');
    id['X'] = x.id;

    // Dos códigos de la letra E que ya existen SIN mueble, como los deja «Captura masiva»: uno con nombre
    // propio. Agregar la cabecera E los tiene que colgar sin cambiarles nada más.
    for (const [code, rack, nivel, label] of [['TE011', 1, 1, 'Exhibición de temporada'], ['TE012', 1, 2, null]] as const) {
      await trx('commercial.warehouse_bins').insert({
        tenant_id: M, warehouse_id: w.id, code, label, familia: 'ubicacion', zona: 'T', pasillo: 'E', rack, nivel, tipo: 'tienda_cabecera', created_by: USER, updated_by: USER,
      });
    }

    const [marca] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'PL20 MARCA' }).returning('id');
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca.id, nombre: 'PL20 MAZAPAN', sku: 'PL20-MZ' }).returning('id');
    id['producto'] = p.id;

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

  it('la simulación dice 4 nuevas y 2 que ya existían, y no escribe nada', async () => {
    const antes = [await cuantos('commercial.warehouse_fixtures', { warehouse_id: id['w'] }), await cuantos('commercial.warehouse_bins', { warehouse_id: id['w'] })];
    const r = await svc.simularAlta(cuerpo({ pasillo: 'e' }));
    expect(r).toEqual({ ok: true, motivo: null, total: 6, nuevas: 4, ya_existian: 2, de_baja: 0, quedan_fuera: 0 });
    expect([await cuantos('commercial.warehouse_fixtures', { warehouse_id: id['w'] }), await cuantos('commercial.warehouse_bins', { warehouse_id: id['w'] })]).toEqual(antes);
  });

  it('la simulación dice cuántas de esa letra se quedarían fuera del mueble, y cuántas de las que existen están de baja', async () => {
    // Con un solo rack y un solo nivel, TE011 entra y TE012 se queda sin mueble.
    const chico = await svc.simularAlta(cuerpo({ racks: 1, niveles: 1 }));
    expect([chico.total, chico.ya_existian, chico.quedan_fuera, chico.de_baja]).toEqual([1, 1, 1, 0]);
    // Un código dado de baja que ya existe se cuenta aparte: se suma al mueble y sigue de baja.
    await trx('commercial.warehouse_bins').insert({
      tenant_id: M, warehouse_id: id['w'], code: 'TF011', familia: 'ubicacion', zona: 'T', pasillo: 'F', rack: 1, nivel: 1, tipo: 'tienda_cabecera', active: false, estado: 'baja', motivo_estado: 'prueba', created_by: USER, updated_by: USER,
    });
    const f = await svc.simularAlta(cuerpo({ tipo: 'isla', pasillo: 'F', racks: 1, niveles: 1 }));
    expect([f.total, f.nuevas, f.ya_existian, f.de_baja, f.quedan_fuera]).toEqual([1, 0, 1, 1, 0]);
  });

  it('agregar la cabecera crea las 4 que faltan, cuelga las 2 que había SIN tocarlas y nace sin lugar en el plano', async () => {
    const antes = await ubicacion('TE011');
    const llave = randomUUID();
    id['llaveE'] = llave;
    // La letra llega en minúscula, como la puede teclear alguien: se guarda en mayúscula.
    const r = await svc.crear(cuerpo({ id: llave, pasillo: 'e' }));
    id['E'] = r.id;
    expect(r.id).toBe(llave);
    expect([r.pasillo, r.tipo, r.racks, r.niveles]).toEqual(['E', 'cabecera', 2, 3]);
    expect([r.ubicaciones_nuevas, r.ubicaciones_que_ya_existian, r.repetida]).toEqual([4, 2, false]);

    const despues = await ubicacion('TE011');
    expect(despues).toEqual({ ...antes, fixture_id: llave });
    expect(await cuantos('commercial.warehouse_bins', { warehouse_id: id['w'], fixture_id: llave })).toBe(6);
    const nueva = await ubicacion('TE023');
    expect([nueva?.fixture_id, nueva?.tipo, nueva?.created_by]).toEqual([llave, 'tienda_cabecera', USER]);

    const caras = await trx('commercial.warehouse_fixture_faces').where({ fixture_id: llave }).whereNull('deleted_at').select('fila', 'columna', 'mira');
    expect(caras.length).toBeGreaterThan(0);
    expect(caras.every((c) => c.fila === null && c.columna === null && c.mira === null)).toBe(true);
  });

  it('⛔ el segundo clic (la misma llave) devuelve el mismo mueble y no crea nada', async () => {
    const antes = [await cuantos('commercial.warehouse_fixtures', { warehouse_id: id['w'] }), await cuantos('commercial.warehouse_bins', { warehouse_id: id['w'] }), await cuantos('commercial.warehouse_fixture_faces', { fixture_id: id['E'] })];
    const r = await svc.crear(cuerpo({ id: id['llaveE'], pasillo: 'e' }));
    expect([r.id, r.repetida, r.ubicaciones_nuevas]).toEqual([id['E'], true, 0]);
    expect([await cuantos('commercial.warehouse_fixtures', { warehouse_id: id['w'] }), await cuantos('commercial.warehouse_bins', { warehouse_id: id['w'] }), await cuantos('commercial.warehouse_fixture_faces', { fixture_id: id['E'] })]).toEqual(antes);
  });

  it('⛔ PRUEBA NEGATIVA: la misma llave con OTRO mueble (cambió los racks) se niega con 409 que dice cuál quedó, y no crea nada', async () => {
    const antes = [await cuantos('commercial.warehouse_fixtures', { warehouse_id: id['w'] }), await cuantos('commercial.warehouse_bins', { warehouse_id: id['w'] })];
    const f = await falla(svc.crear(cuerpo({ id: id['llaveE'], pasillo: 'E', racks: 3 })));
    expect(f.status).toBe(409);
    expect(f.mensaje).toMatch(/Ese mueble ya se agregó como Cabecera E/);
    expect([await cuantos('commercial.warehouse_fixtures', { warehouse_id: id['w'] }), await cuantos('commercial.warehouse_bins', { warehouse_id: id['w'] })]).toEqual(antes);
  });

  it('⛔ PRUEBA NEGATIVA: una letra que ya es de otro mueble se niega con 409 que lo dice, y no escribe nada', async () => {
    const antes = await cuantos('commercial.warehouse_fixtures', { warehouse_id: id['w'] });
    const f = await falla(svc.crear(cuerpo({ tipo: 'isla', pasillo: 'A', racks: 1, niveles: 1 })));
    expect(f.status).toBe(409);
    expect(f.mensaje).toMatch(/La letra A ya es de Anaquel de pasillo A/);
    expect(await cuantos('commercial.warehouse_fixtures', { warehouse_id: id['w'] })).toBe(antes);
    // Y la simulación lo dice antes de guardar, con el mismo texto.
    const s = await svc.simularAlta(cuerpo({ tipo: 'isla', pasillo: 'a', racks: 1, niveles: 1 }));
    expect([s.ok, s.motivo]).toEqual([false, expect.stringMatching(/La letra A ya es de/)]);
  });

  it('una caja no lleva códigos; con letra se niega', async () => {
    const antes = await cuantos('commercial.warehouse_bins', { warehouse_id: id['w'] });
    const r = await svc.crear(cuerpo({ tipo: 'caja', pasillo: null, racks: undefined as never, niveles: undefined as never, label: 'Caja 1' }));
    id['caja'] = r.id;
    expect([r.tipo, r.pasillo, r.racks, r.niveles, r.ubicaciones_nuevas, r.label]).toEqual(['caja', null, 1, 1, 0, 'Caja 1']);
    expect(await cuantos('commercial.warehouse_bins', { warehouse_id: id['w'] })).toBe(antes);
    expect((await falla(svc.crear(cuerpo({ tipo: 'mostrador', pasillo: 'M' })))).status).toBe(400);
  });

  it('⛔ PRUEBA NEGATIVA: con producto ASIGNADO no se retira; 409 que nombra la ubicación, y no toca nada', async () => {
    const b = await ubicacion('TE012');
    const [asig] = await trx('commercial.bin_assignments')
      .insert({ tenant_id: M, warehouse_id: id['w'], product_id: id['producto'], bin_id: b!.id, presentacion: 1, papel: 'exhibicion_tienda' })
      .returning('id');
    const f = await falla(svc.retirar(id['E']));
    expect(f.status).toBe(409);
    expect(f.mensaje).toMatch(/Cabecera E no se puede retirar: 1 de sus ubicaciones tiene producto asignado o existencia \(TE012\)/);
    expect(await cuantos('commercial.warehouse_fixtures', { id: id['E'] }, true)).toBe(1);
    expect(await cuantos('commercial.warehouse_fixture_faces', { fixture_id: id['E'] }, true)).toBeGreaterThan(0);
    expect(await cuantos('commercial.warehouse_bins', { fixture_id: id['E'] })).toBe(6);
    // Quitada la asignación (como la quita la pantalla: se retira, no se borra), deja de estorbar.
    await trx('commercial.bin_assignments').where({ id: asig.id }).update({ deleted_at: trx.fn.now(), deleted_by: USER });
  });

  it('⛔ PRUEBA NEGATIVA: con EXISTENCIA no se retira; con la cantidad en cero, ya no estorba', async () => {
    const b = await ubicacion('TE023');
    const [lote] = await trx('commercial.stock_lot_locations')
      .insert({ tenant_id: M, warehouse_id: id['w'], product_id: id['producto'], bin_id: b!.id, quantity: 12 })
      .returning('id');
    const f = await falla(svc.retirar(id['E']));
    expect([f.status, /\(TE023\)/.test(f.mensaje)]).toEqual([409, true]);
    expect(await cuantos('commercial.warehouse_fixtures', { id: id['E'] }, true)).toBe(1);
    await trx('commercial.stock_lot_locations').where({ id: lote.id }).update({ quantity: 0 });
  });

  it('sin producto se retira: mueble y caras con quién y cuándo, sus códigos intactos y sin mueble', async () => {
    const antes = await ubicacion('TE011');
    const caras = await cuantos('commercial.warehouse_fixture_faces', { fixture_id: id['E'] }, true);
    const r = await svc.retirar(id['E']);
    expect(r).toEqual({ id: id['E'], nombre: 'Cabecera E', caras, ubicaciones_de_baja: 0, ubicaciones_sin_mueble: 6 });

    const m = await trx('commercial.warehouse_fixtures').where({ id: id['E'] }).first('deleted_at', 'deleted_by');
    expect([m.deleted_at !== null, m.deleted_by]).toEqual([true, USER]);
    expect(await cuantos('commercial.warehouse_fixture_faces', { fixture_id: id['E'] }, true)).toBe(0);
    expect(await cuantos('commercial.warehouse_bins', { fixture_id: id['E'] })).toBe(0);
    expect(await ubicacion('TE011')).toEqual({ ...antes, fixture_id: null });
    expect(await cuantos('commercial.warehouse_bins', { warehouse_id: id['w'], pasillo: 'E' })).toBe(6);
  });

  it('«Recoger las que faltan» vuelve a armar el mueble con esos códigos', async () => {
    await svc.derivar(id['w']);
    const e = await trx('commercial.warehouse_fixtures').where({ warehouse_id: id['w'], zona: 'T', pasillo: 'E' }).whereNull('deleted_at').first('id');
    expect(e?.id).toBeTruthy();
    expect(e.id).not.toBe(id['E']);
    expect(await cuantos('commercial.warehouse_bins', { fixture_id: e.id })).toBe(6);
  });

  it('⛔ retirarlo dos veces es 404; un id que no es uuid, también', async () => {
    expect((await falla(svc.retirar(id['E']))).status).toBe(404);
    expect((await falla(svc.retirar('caras'))).status).toBe(404);
  });

  it('⛔ PRUEBA NEGATIVA del alcance: sin escritura en esa sucursal, 403 al agregar y al retirar, y nada cambia', async () => {
    expect((await falla(svc.retirar(id['X']))).status).toBe(403);
    expect(await cuantos('commercial.warehouse_fixtures', { id: id['X'] }, true)).toBe(1);
    const antes = await cuantos('commercial.warehouse_fixtures', { warehouse_id: id['otro'] });
    expect((await falla(svc.crear(cuerpo({ warehouse_id: id['otro'], pasillo: 'Q' })))).status).toBe(403);
    expect(await cuantos('commercial.warehouse_fixtures', { warehouse_id: id['otro'] })).toBe(antes);
  });

  it('una caja sin códigos también se retira, y no deja nada sin mueble', async () => {
    const r = await svc.retirar(id['caja']);
    expect([r.nombre, r.ubicaciones_sin_mueble, r.ubicaciones_de_baja]).toEqual(['Caja 1', 0, 0]);
  });
});
