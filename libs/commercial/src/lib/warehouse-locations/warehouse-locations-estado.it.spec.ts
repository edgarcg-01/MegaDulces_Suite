/**
 * ⭐⭐ `[UB.VN.3]` `[UB.VN.4]` Prueba de INTEGRACIÓN del ciclo completo de una ubicación —baja,
 * bloqueo y alta de nuevo— contra Postgres real, con el código real del servicio.
 *
 * Va contra base real y no con dobles **porque el defecto vive en la base**: el 2026-12-12 esta
 * misma escritura, hecha a mano por SQL, falló DOS veces seguidas contra constraints que ningún
 * doble conoce — `ck_bin_assignments_deleted` (quitar una asignación exige decir quién) y
 * `ck_wh_bins_estado_active` (la bandera `active` y el estado se mueven juntos). Una prueba con
 * mocks habría pasado en verde las dos veces.
 *
 *  1. Dar de baja un PASILLO entero, un rack entero y niveles sueltos; lo que ya estaba así no se re-firma.
 *  2. ⛔ NEGATIVAS: sin confirmar · sin motivo · motivo corto · sin elegir nada · rack inválido ·
 *     rack que no existe · estado desconocido.
 *  3. ⛔⛔ NUNCA se da de baja si un producto asignado ahí tiene existencia, ni si la existencia
 *     no se pudo leer — y nada cambia en ninguno de los dos casos.
 *  4. Con existencia 0 sí: las asignaciones salen con borrado suave FIRMADO (nunca `DELETE`).
 *  5. ⛔ Dar de alta devuelve el LUGAR, no el CONTENIDO: las asignaciones NO vuelven.
 *  6. Bloquear exige motivo y deja `active = true` (existe en el piso, hoy no se usa).
 *  7. ⛔ Los tres CHECK de la base, rotos a propósito, para que se vea que frenan de verdad.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod. Transacción revertida.
 */
import knexFactory, { type Knex } from 'knex';
import { WarehouseLocationsEstadoService } from './warehouse-locations-estado.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[UB.VN.3] NO MEDIDO: sin TP_IT_DB el ciclo de la ubicación no se ejerce contra base real.');

/** El servicio real, con la existencia controlada por la prueba (el resto es Postgres de verdad). */
class ServicioDePrueba extends WarehouseLocationsEstadoService {
  existenciaFija: Map<string, number> | 'falla' = new Map();
  protected override async existencia(trx: Knex, wh: string, ids: string[]): Promise<Map<string, number>> {
    if (this.existenciaFija === 'falla') throw new Error('vista caída');
    return this.existenciaFija;
  }
}

suite('[UB.VN.3] el ciclo completo de una ubicación, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: ServicioDePrueba;
  const ids: Record<string, string> = {};

  const estadoDe = async (code: string) =>
    (await trx('commercial.warehouse_bins')
      .where({ id: ids[code] })
      .first('estado', 'active', 'motivo_estado', 'updated_by')) as {
      estado: string; active: boolean; motivo_estado: string | null; updated_by: string | null;
    };

  const asignacionesVivas = async () =>
    Number((await trx('commercial.bin_assignments').where({ warehouse_id: ids['w'] }).whereNull('deleted_at').count('* as n'))[0].n);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    const rol = (await trx('identity.users').first('role_name')) as { role_name: string } | undefined;
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `uvn3-${Date.now()}`, role_name: rol?.role_name ?? 'supervisor', nombre: 'Viviana Encargada', status: 'invited' })
      .returning('id');
    ids['u'] = u.id;

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: ids['u'] }) };
    const scope = { warehouseIds: async () => null, current: async () => ({}), canWrite: () => true };
    svc = new ServicioDePrueba(tk as never, tenantCtx as never, scope as never);

    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'UV03', name: 'UB.VN.3 prueba', kepler_code: '93' }).returning('id');
    ids['w'] = w.id;
    const bin = (code: string, seq: number) => ({
      tenant_id: M, warehouse_id: w.id, code, familia: 'ubicacion', zona: code[0], pasillo: code[1],
      rack: Number(code.slice(2, 4)), nivel: Number(code[4]), estado: 'activa', active: true, pick_sequence: seq,
    });
    const b = (await trx('commercial.warehouse_bins')
      .insert([bin('TA011', 11), bin('TA012', 12), bin('TA021', 21), bin('TA031', 31), bin('TA041', 41), bin('TA051', 51), bin('TB011', 111), bin('TB021', 121)])
      .returning(['id', 'code'])) as Array<{ id: string; code: string }>;
    for (const x of b) ids[x.code] = x.id;

    const [marca] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'UV03 MARCA' }).returning('id');
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca.id, nombre: 'UV03 PALETA DE PRUEBA', sku: `UV03${Date.now()}`.slice(0, 20) }).returning('id');
    ids['p'] = p.id;
    // Un producto asignado en TA03 (el rack que vamos a intentar dar de baja con existencia).
    const [a] = await trx('commercial.bin_assignments')
      .insert({ tenant_id: M, warehouse_id: w.id, product_id: p.id, bin_id: ids['TA031'], presentacion: 1, papel: 'exhibicion_tienda' })
      .returning('id');
    ids['asig'] = a.id;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('da de baja un RACK entero: los dos niveles de TA01 quedan en baja, con active=false, motivo y firma', async () => {
    const r = await svc.setEstado({ warehouse_id: ids['w'], estado: 'baja', motivo: 'No existe en el piso: se tiró el anaquel', racks: ['ta01'], confirmo: true });
    expect(r).toMatchObject({ estado: 'baja', cambiadas: 2, ya_estaban: 0, asignaciones_quitadas: 0 });
    for (const code of ['TA011', 'TA012']) {
      expect(await estadoDe(code)).toMatchObject({
        estado: 'baja', active: false, motivo_estado: 'No existe en el piso: se tiró el anaquel', updated_by: ids['u'],
      });
    }
  });

  it('repetirla no duplica: las dos «ya estaban» y no se re-firman', async () => {
    const r = await svc.setEstado({ warehouse_id: ids['w'], estado: 'baja', motivo: 'otro motivo distinto', racks: ['TA01'], confirmo: true });
    expect(r).toMatchObject({ cambiadas: 0, ya_estaban: 2 });
    // El motivo NO se pisó: lo que ya estaba así no se toca.
    expect((await estadoDe('TA011')).motivo_estado).toBe('No existe en el piso: se tiró el anaquel');
  });

  it('⛔ NEGATIVAS: sin confirmar · sin motivo · motivo corto · sin elegir nada · rack inválido · rack que no existe · estado desconocido', async () => {
    const base = { warehouse_id: ids['w'], estado: 'baja' as const, motivo: 'no existe en el piso', racks: ['TA02'] };
    await expect(svc.setEstado({ ...base })).rejects.toMatchObject({ status: 400, response: { code: 'CONFIRMACION_REQUERIDA' } });
    await expect(svc.setEstado({ ...base, motivo: null, confirmo: true })).rejects.toMatchObject({ status: 400 });
    await expect(svc.setEstado({ ...base, motivo: 'corto', confirmo: true })).rejects.toMatchObject({ status: 400 });
    await expect(svc.setEstado({ ...base, racks: [], bin_ids: [], confirmo: true })).rejects.toMatchObject({ status: 400 });
    await expect(svc.setEstado({ ...base, racks: ['TA0'], confirmo: true })).rejects.toMatchObject({ status: 400 });
    await expect(svc.setEstado({ ...base, racks: ['TZ99'], confirmo: true })).rejects.toMatchObject({ status: 404 });
    await expect(svc.setEstado({ ...base, estado: 'quizas' as never, confirmo: true })).rejects.toMatchObject({ status: 400 });
    // Nada de eso tocó TA02.
    expect(await estadoDe('TA021')).toMatchObject({ estado: 'activa', active: true });
  });

  it('⛔⛔ NUNCA se da de baja con existencia, ni si la existencia no se pudo leer; nada cambia en ninguno de los dos', async () => {
    const pedido = { warehouse_id: ids['w'], estado: 'baja' as const, motivo: 'el anaquel no existe en el piso', racks: ['TA03'], confirmo: true };
    const antes = await asignacionesVivas();

    svc.existenciaFija = new Map([[ids['p'], 7]]);
    await expect(svc.setEstado(pedido)).rejects.toMatchObject({ status: 409, response: { code: 'UBICACION_CON_EXISTENCIA' } });
    expect(await estadoDe('TA031')).toMatchObject({ estado: 'activa', active: true });
    expect(await asignacionesVivas()).toBe(antes);

    svc.existenciaFija = 'falla';
    await expect(svc.setEstado(pedido)).rejects.toMatchObject({ status: 409, response: { code: 'EXISTENCIA_NO_MEDIDA' } });
    expect(await estadoDe('TA031')).toMatchObject({ estado: 'activa', active: true });
    expect(await asignacionesVivas()).toBe(antes);

    svc.existenciaFija = new Map();
  });

  it('con existencia 0 sí: TA03 baja y su asignación sale con borrado suave FIRMADO, nunca borrada', async () => {
    const r = await svc.setEstado({ warehouse_id: ids['w'], estado: 'baja', motivo: 'el anaquel no existe en el piso', racks: ['TA03'], confirmo: true });
    expect(r).toMatchObject({ cambiadas: 1, asignaciones_quitadas: 1 });
    expect(await estadoDe('TA031')).toMatchObject({ estado: 'baja', active: false });
    const a = (await trx('commercial.bin_assignments').where({ id: ids['asig'] }).first('deleted_at', 'deleted_by')) as { deleted_at: Date | null; deleted_by: string | null };
    expect(a.deleted_at).not.toBeNull();
    expect(a.deleted_by).toBe(ids['u']);
    expect(await asignacionesVivas()).toBe(0);
  });

  it('⛔ dar de alta devuelve el LUGAR, no el CONTENIDO: TA03 vuelve a activa con motivo nulo y la asignación NO regresa', async () => {
    const r = await svc.setEstado({ warehouse_id: ids['w'], estado: 'activa', racks: ['TA03'] });
    expect(r).toMatchObject({ estado: 'activa', cambiadas: 1, asignaciones_quitadas: 0 });
    expect(await estadoDe('TA031')).toMatchObject({ estado: 'activa', active: true, motivo_estado: null });
    expect(await asignacionesVivas()).toBe(0);
  });

  it('[UB.VN.4] un PASILLO entero: TB alcanza sus dos racks de una, y un pasillo que no existe da 404', async () => {
    await expect(svc.setEstado({ warehouse_id: ids['w'], estado: 'bloqueada', motivo: 'Pasillo en obra', pasillos: ['TZ'] }))
      .rejects.toMatchObject({ status: 404 });
    await expect(svc.setEstado({ warehouse_id: ids['w'], estado: 'bloqueada', motivo: 'Pasillo en obra', pasillos: ['TB01'] }))
      .rejects.toMatchObject({ status: 400 });
    const r = await svc.setEstado({ warehouse_id: ids['w'], estado: 'bloqueada', motivo: 'Pasillo en obra hasta el lunes', pasillos: ['tb'] });
    expect(r).toMatchObject({ estado: 'bloqueada', cambiadas: 2 });
    for (const code of ['TB011', 'TB021']) {
      expect(await estadoDe(code)).toMatchObject({ estado: 'bloqueada', active: true, motivo_estado: 'Pasillo en obra hasta el lunes' });
    }
    // El pasillo TA, que no se pidió, no se tocó.
    expect(await estadoDe('TA021')).toMatchObject({ estado: 'activa' });
  });

  it('bloquear: exige motivo y deja active=true (existe en el piso, hoy no se usa); por bin_ids sueltos', async () => {
    await expect(svc.setEstado({ warehouse_id: ids['w'], estado: 'bloqueada', bin_ids: [ids['TA041']] })).rejects.toMatchObject({ status: 400 });
    const r = await svc.setEstado({ warehouse_id: ids['w'], estado: 'bloqueada', motivo: 'En obra hasta el viernes', bin_ids: [ids['TA041'], ids['TA051']] });
    expect(r).toMatchObject({ estado: 'bloqueada', cambiadas: 2 });
    expect(await estadoDe('TA041')).toMatchObject({ estado: 'bloqueada', active: true, motivo_estado: 'En obra hasta el viernes' });
  });

  it('⛔ los tres CHECK de la base frenan de verdad: estado sin su bandera · baja sin motivo · asignación borrada sin decir quién', async () => {
    // ck_wh_bins_estado_active: `active = (estado <> 'baja')`
    await expect(trx.transaction((sp) => sp('commercial.warehouse_bins').where({ id: ids['TA021'] }).update({ estado: 'baja', motivo_estado: 'x' })))
      .rejects.toMatchObject({ code: '23514' });
    // ck_wh_bins_motivo: todo lo que no es `activa` lleva motivo
    await expect(trx.transaction((sp) => sp('commercial.warehouse_bins').where({ id: ids['TA021'] }).update({ estado: 'baja', active: false, motivo_estado: null })))
      .rejects.toMatchObject({ code: '23514' });
    // ck_bin_assignments_deleted: `(deleted_at IS NULL) = (deleted_by IS NULL)`
    await expect(trx.transaction((sp) => sp('commercial.bin_assignments').where({ id: ids['asig'] }).update({ deleted_at: null })))
      .rejects.toMatchObject({ code: '23514' });
    // Y TA02 sigue intacto después de los tres intentos.
    expect(await estadoDe('TA021')).toMatchObject({ estado: 'activa', active: true });
  });
});
