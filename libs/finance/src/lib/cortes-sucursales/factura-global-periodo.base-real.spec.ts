import * as path from 'node:path';
import knexLib, { type Knex } from 'knex';

import { candadoDelDia, leerVigencias, periodicidadDelDia } from './factura-global.bitacora';
import { periodicidadEn } from './factura-global';
import type { ConclusionFacturaGlobal, GlobalEnKepler, PeticionFacturaGlobal } from './factura-global.escritor';
import { FacturaGlobalPedidosService } from './factura-global.pedidos.service';
import type { TicketPorFacturar } from './factura-global-docnew.armador';
import { MINUTOS_PARA_DESCARTAR } from './factura-global.pedido';
import { TicketsSinFacturaService } from './tickets-sin-factura.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/**
 * `[CSU.GL.6.2]` — **El pedido por periodo contra un Postgres real** (ley 6): la migración `csugl62`, la restricción por rango, los
 * candados de la semana, la periodicidad con vigencia y la global reconocida por sus tickets, con el rol de la app (`app_runtime`,
 * con RLS). Las pruebas que pide la ficha de R6 (anexo TF §8i, «Pruebas»), las que tocan la base.
 *
 * El reloj: la semana del piloto (del 4 al 10 de enero de 2027) se pide el lunes 11, así que \`pedir\` corre con la fecha de ese día
 * (\`vi.setSystemTime\`, sólo \`Date\`); la pasada del worker, con el reloj real.
 *
 * De mentira sólo lo que esa base no tiene: los tickets y el encabezado del ODS, y Kepler (el escritor se prueba en
 * `factura-global-periodo.spec.ts` y `factura-global.escritor.spec.ts`).
 *
 * ⛔ Sólo corre con `CSU_TEST_DB_URL` (un superusuario de una base de PRUEBA con `commercial.kepler_push_switch`, la función
 * `current_tenant_id()` y el rol `app_runtime`) y se niega a correr contra prod. Sin eso se salta: NO MEDIDO, no verde.
 * Escribe y borra en dos tenants de mentira. ⚠️ Comparte tablas con `factura-global.pedidos.base-real.spec.ts`: con `--no-file-parallelism`.
 */
const URL_PRUEBA = process.env.CSU_TEST_DB_URL ?? '';
const PROD = '7688376744939610156';
const TENANT = '00000000-0000-0000-0000-0000000c5063';
const OTRO = '00000000-0000-0000-0000-0000000c5064';
const MIG = path.resolve(__dirname, '../../../../../database/migrations-newdb');
const TABLA = 'finance.global_invoice_kepler_writes';
const PERIODICIDAD = 'finance.global_invoice_periodicity';
const CSUGL62 = '20261229155824_csugl62_pedido_por_periodo.js';

const migracion = (archivo: string): { up: (k: Knex) => Promise<void> } => require(path.join(MIG, archivo));

/** El lunes 11 de enero de 2027, a las 11:00 de México. */
const LUNES_11 = new Date('2027-01-11T17:00:00.000Z');
const TICKETS: TicketPorFacturar[] = [{ caja: '1', folio: '0000001', importe: 10 }, { caja: '3', folio: '0000002', importe: 5 }];
const NUESTRAS = ['1|0000001', '3|0000002'];
const SEMANA = { sucursal: '04', fecha: '2027-01-10', tickets: 2, total: 15 };
const ANA = { id: '00000000-0000-0000-0000-0000000000a1', nombre: 'finanzas.ana' };
const g = (folio: string, llaves: string[]): GlobalEnKepler => ({ folio, total: '15.00', tickets: llaves.length, llaves });

const BASE_REAL = baseRealDisponible('el pedido de la global por periodo no se ejerce contra base real', '[CSU.GL.6.2]', { variable: 'CSU_TEST_DB_URL' });
describe.skipIf(!BASE_REAL.medir)('[CSU.GL.6.2] el pedido por periodo contra un Postgres real', () => {
  let admin: Knex;
  let hay: TicketPorFacturar[];
  let enKepler: GlobalEnKepler[] | null;
  let preguntas: unknown[][];
  let responde: (p: PeticionFacturaGlobal) => Promise<ConclusionFacturaGlobal>;
  let mandadas: PeticionFacturaGlobal[];

  const tk = {
    run: <T>(t: string, fn: (k: Knex.Transaction) => Promise<T>): Promise<T> => admin.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    }),
  };
  const servicio = (o: { tenant?: string } = {}): FacturaGlobalPedidosService => {
    const global = {
      diaPermitido: async (sucursal: string, fecha: string) => ({ sucursal, fecha }),
      sucursalesVisibles: async () => ['04'],
      periodo: (q: { from?: string; to?: string }) => ({ from: q.from ?? '2027-01-04', to: q.to ?? '2027-01-10' }),
    };
    const kepler = {
      motivos: () => [],
      globales: async (...a: unknown[]) => { preguntas.push(a); return enKepler; },
      pedir: async (p: PeticionFacturaGlobal) => { mandadas.push(p); return responde(p); },
    };
    const s = new (FacturaGlobalPedidosService as unknown as new (...a: unknown[]) => FacturaGlobalPedidosService)(
      tk, { requireTenantId: () => o.tenant ?? TENANT }, global, kepler,
      { assertCanWrite: async () => undefined, current: async () => ({}), canWrite: () => true });
    Object.assign(s, {
      tickets: async () => ({ ok: true, tickets: hay, fuera: [] }),
      encabezado: async () => ({ ok: true, valor: { nombreSucursal: 'X' } }),
    });
    return s;
  };
  /** Lo que hace la persona el lunes 11: con la fecha de ese día. */
  const elLunes = async <T>(fn: () => Promise<T>): Promise<T> => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(LUNES_11);
    try { return await fn(); } finally { vi.useRealTimers(); }
  };
  const filas = () => admin(TABLA).where({ tenant_id: TENANT }).orderBy('requested_at')
    .select('status', 'note', 'periodicity', 'kepler_folio', admin.raw(`to_char(period_start, 'YYYY-MM-DD') AS desde`), admin.raw(`to_char(sale_date, 'YYYY-MM-DD') AS hasta`));
  const escrita = async (): Promise<ConclusionFacturaGlobal> => ({ estado: 'escrita', folio: '0000313', uuid: 'U', poliza: '197', total: 15, avisos: [] });
  const encender = (tope_dia: number | null = 9) => admin('commercial.kepler_push_switch')
    .insert({ tenant_id: TENANT, sucursal: '04', tipo: 'factura_global', encendida: true, tope_dia }).onConflict(['tenant_id', 'sucursal', 'tipo']).merge();
  const semanal = (tenant = TENANT) => admin(PERIODICIDAD).insert({
    tenant_id: tenant, sucursal: '04', periodicity: 'semanal', valid_from: '2027-01-04', reason: 'piloto de prueba', created_by_name: 'prueba',
  });
  const pasan = (minutos: number) => admin(TABLA).where({ tenant_id: TENANT, status: 'en_duda' }).update({ updated_at: admin.raw(`now() - ? * interval '1 minute'`, [minutos]) });
  /** Un renglón como lo escribiría cualquier camino, con el rol de la app. */
  const insertar = (o: Record<string, unknown>) => tk.run(TENANT, (trx) => trx(TABLA).insert({
    tenant_id: TENANT, sucursal: '04', status: 'pendiente', tickets: 1, amount: 1, request: '[{}]', ...o,
  }));

  beforeAll(async () => {
    admin = knexLib({ client: 'pg', connection: URL_PRUEBA, pool: { min: 0, max: 6 } });
    const sid = (await admin.raw('SELECT system_identifier::text AS s FROM pg_control_system()')).rows[0].s as string;
    if (sid === PROD) throw new Error('CSU_TEST_DB_URL apunta a PROD: esta prueba no corre ahí');
    for (const m of [
      ...((await admin.schema.withSchema('finance').hasTable('ticket_invoice_kepler_writes')) ? [] : ['20261201195541_csu41_bitacora_factura_no_fiscal.js']),
      '20261205235340_csu44_corte_confirmado_ticket_no_fiscal.js', '20261211021924_csu46_tickets_con_nombre_cola_e_interruptor.js',
      '20261215194457_csugl32_bitacora_e_interruptor_factura_global.js', CSUGL62,
      // Dos veces: es idempotente.
      CSUGL62,
    ]) await admin.transaction((trx) => migracion(m).up(trx));
    await admin.raw('GRANT USAGE ON SCHEMA commercial, finance TO app_runtime');
    await admin.raw('GRANT SELECT ON commercial.kepler_push_switch TO app_runtime');
  }, 60_000);
  const limpiar = async (): Promise<void> => {
    for (const t of [TABLA, 'finance.ticket_invoice_kepler_writes', 'commercial.kepler_push_switch', PERIODICIDAD]) await admin(t).whereIn('tenant_id', [TENANT, OTRO]).del();
  };
  beforeEach(async () => {
    await limpiar();
    await encender();
    await semanal();
    hay = TICKETS; enKepler = []; preguntas = []; responde = escrita; mandadas = [];
  });
  afterAll(async () => { await limpiar(); await admin.destroy(); });

  it('la migración deja el piloto de D20: Yurécuaro, semanal desde el lunes 4 de enero de 2027', async () => {
    const r = await admin(PERIODICIDAD).where({ tenant_id: '00000000-0000-0000-0000-00000000d01c' })
      .select('sucursal', 'periodicity', admin.raw(`to_char(valid_from, 'YYYY-MM-DD') AS desde`));
    expect(r).toEqual([{ sucursal: '04', periodicity: 'semanal', desde: '2027-01-04' }]);
  }, 30_000);

  it('la semana se pide con su último día, y el worker la manda con su primer día', async () => {
    await expect(elLunes(() => servicio().pedir(SEMANA, ANA))).resolves.toMatchObject({ ok: true, tickets: 2, total: 15 });
    expect(await filas()).toEqual([expect.objectContaining({ status: 'pendiente', periodicity: 'semanal', desde: '2027-01-04', hasta: '2027-01-10' })]);
    await servicio().pasada();
    expect(mandadas).toEqual([{ sucursal: '04', dia: '2027-01-10', semanaDesde: '2027-01-04', tickets: TICKETS, fuera: [] }]);
    expect(await filas()).toMatchObject([{ status: 'escrito', kepler_folio: '0000313' }]);
  }, 30_000);

  it('⛔ en una sucursal semanal un día suelto no se pide; antes del lunes de su vigencia, sí (ley 5)', async () => {
    await expect(elLunes(() => servicio().pedir({ ...SEMANA, fecha: '2027-01-09' }, ANA)))
      .resolves.toEqual({ ok: false, motivo: 'No se puede timbrar: Yurécuaro pide su global por semana: la venta del 2027-01-09 va en la del 2027-01-04 al 2027-01-10' });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-04T17:00:00.000Z'));
    try {
      await expect(servicio().pedir({ ...SEMANA, fecha: '2027-01-03' }, ANA)).resolves.toMatchObject({ ok: true });
    } finally { vi.useRealTimers(); }
    expect(await filas()).toEqual([expect.objectContaining({ periodicity: 'diaria', desde: '2027-01-03', hasta: '2027-01-03' })]);
  }, 30_000);

  it('⛔ la base niega un pedido vivo que se traslape: un día de la semana, u otra semana encima', async () => {
    await elLunes(() => servicio().pedir(SEMANA, ANA));
    await expect(insertar({ sale_date: '2027-01-06', period_start: '2027-01-06', periodicity: 'diaria' })).rejects.toMatchObject({ code: '23P01' });
    // El día de antes que se pidió sin periodo (el código de antes) también ocupa: es su día.
    await expect(insertar({ sale_date: '2027-01-04' })).rejects.toMatchObject({ code: '23P01' });
    // La semana siguiente no se traslapa; uno que ya terminó tampoco estorba.
    await expect(insertar({ sale_date: '2027-01-17', period_start: '2027-01-11', periodicity: 'semanal' })).resolves.toBeDefined();
    await expect(insertar({ sale_date: '2027-01-06', period_start: '2027-01-06', periodicity: 'diaria', status: 'rechazado' })).resolves.toBeDefined();
  }, 30_000);

  it('⛔ la base dice qué es un periodo: la semana empieza en lunes o en día 1 y acaba en domingo o fin de mes; la diaria es un día', async () => {
    for (const malo of [
      { sale_date: '2027-01-10', period_start: '2027-01-05', periodicity: 'semanal' },
      { sale_date: '2027-01-09', period_start: '2027-01-04', periodicity: 'semanal' },
      { sale_date: '2027-01-10', period_start: '2027-01-10', periodicity: 'semanal', status: 'rechazado' }, // tampoco un pedazo inventado
      { sale_date: '2027-01-10', period_start: '2027-01-09', periodicity: 'diaria' },
      { sale_date: '2027-01-10', periodicity: 'semanal' },
      { sale_date: '2027-01-10', period_start: '2027-01-04', periodicity: 'quincenal' },
    ]) await expect(insertar(malo)).rejects.toMatchObject({ code: '23514' });
    // Los pedazos de la semana partida por el fin de mes, y el de un solo día.
    for (const bueno of [
      { sale_date: '2027-03-31', period_start: '2027-03-29', periodicity: 'semanal' },
      { sale_date: '2027-04-04', period_start: '2027-04-01', periodicity: 'semanal' },
      { sale_date: '2027-05-31', period_start: '2027-05-31', periodicity: 'semanal' },
    ]) await expect(insertar(bueno)).resolves.toBeDefined();
  }, 30_000);

  it('el código de antes sigue pidiendo un día libre mientras se despliega el nuevo; uno dentro de una semana viva, no', async () => {
    const antes = (dia: string) => tk.run(TENANT, (trx) => trx.raw(
      `INSERT INTO ${TABLA} (tenant_id, sucursal, sale_date, status, tickets, amount, request)
       VALUES (?, '04', ?::date, 'pendiente', 1, 1, '[{}]'::jsonb)
       ON CONFLICT (tenant_id, sucursal, sale_date) WHERE status IN ('pendiente','escribiendo','en_duda','escrito') DO NOTHING RETURNING id`, [TENANT, dia]));
    await expect(antes('2027-01-12')).resolves.toMatchObject({ rowCount: 1 });
    await expect(antes('2027-01-12')).resolves.toMatchObject({ rowCount: 0 });
    await elLunes(() => servicio().pedir(SEMANA, ANA));
    await expect(antes('2027-01-06')).rejects.toMatchObject({ code: '23P01' });
    expect((await filas()).map((f) => [f.periodicity, f.desde, f.hasta])).toEqual([['diaria', null, '2027-01-12'], ['semanal', '2027-01-04', '2027-01-10']]);
  }, 30_000);

  it('⛔ dos personas (o un doble clic) piden la semana a la vez: un solo pedido vivo', async () => {
    const r = await elLunes(() => Promise.all([1, 2, 3, 4].map(() => servicio().pedir(SEMANA, ANA))));
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(r.filter((x) => !x.ok).map((x) => (x as { motivo: string }).motivo)).toEqual(Array(3).fill(expect.stringMatching(/esa semana|ya la pidió/)));
    expect(await filas()).toHaveLength(1);
  }, 30_000);

  describe('con la conversión de tickets a factura no fiscal', () => {
    const enCola = (fecha: string) => admin('finance.ticket_invoice_kepler_writes').insert({
      tenant_id: TENANT, sucursal: '04', caja: 1, ticket_folio: '0000001', ticket_date: fecha, amount: 10, status: 'pendiente', customer_code: null,
    });
    const conversion = (fecha: string) => {
      const s = new (TicketsSinFacturaService as unknown as new (...a: unknown[]) => TicketsSinFacturaService)(
        tk, { requireTenantId: () => TENANT }, { alcance: async () => ({ todas: true, sucursales: [] }) },
        { configuracion: () => ({ encendida: true, motivos: [] as string[] }) }, { assertCanWrite: async () => undefined });
      Object.assign(s, { leerDia: async () => ({ delDia: [], filas: [], porLlave: new Map() }) });
      return s.confirmar({ sucursal: '04', fecha, corte: `corte:1:${fecha}:78:0000347`, tickets: [{ caja: 1, folio: '0000001' }] }, ANA);
    };
    it('⛔ con un ticket del miércoles en la cola de conversión, no se pide la semana', async () => {
      await enCola('2027-01-06');
      await expect(elLunes(() => servicio().pedir(SEMANA, ANA))).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/1 ticket de esa semana está en la cola/) });
      expect(await filas()).toEqual([]);
    }, 30_000);
    it('⛔ una conversión del miércoles a medio confirmar: la semana espera el candado de ese día y, al soltarlo, ve su ticket', async () => {
      const conv = await admin.transaction();
      try {
        await candadoDelDia(conv, TENANT, '04', '2027-01-06');
        await conv('finance.ticket_invoice_kepler_writes').insert({
          tenant_id: TENANT, sucursal: '04', caja: 1, ticket_folio: '0000001', ticket_date: '2027-01-06', amount: 10, status: 'pendiente', customer_code: null,
        });
        let termino = false;
        const pide = elLunes(() => servicio().pedir(SEMANA, ANA)).finally(() => { termino = true; });
        await new Promise((r) => setTimeout(r, 500));
        expect(termino).toBe(false);
        await conv.commit();
        await expect(pide).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/1 ticket de esa semana está en la cola/) });
      } finally {
        if (!conv.isCompleted()) await conv.rollback();
      }
      expect(await filas()).toEqual([]);
    }, 30_000);
    it('⛔ con la semana pedida, no se confirma la conversión de ninguno de sus días; con la de la semana siguiente, sí se llega a revisar', async () => {
      await elLunes(() => servicio().pedir(SEMANA, ANA));
      for (const dia of ['2027-01-04', '2027-01-06', '2027-01-10']) {
        await expect(elLunes(() => conversion(dia))).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/factura global de ese día está en proceso/) });
      }
      const fuera = await elLunes(() => conversion('2027-01-11'));
      expect((fuera as { motivo?: string }).motivo ?? '').not.toMatch(/en proceso/);
    }, 30_000);
  });

  it('⛔ la respuesta del alta se pierde: otra global con la misma cantidad de tickets no se le adjudica; la suya, por sus tickets, sí', async () => {
    responde = async () => ({ estado: 'en_duda', motivo: 'La conexión con Kepler se cortó mientras se pedía' });
    await elLunes(() => servicio().pedir(SEMANA, ANA));
    await servicio().pasada();
    expect(await filas()).toMatchObject([{ status: 'en_duda' }]);
    const [id] = await admin(TABLA).where({ tenant_id: TENANT }).pluck('id');

    enKepler = [g('0000401', ['1|0000001', '3|0000009'])];
    await servicio().pasada();
    expect(await filas()).toMatchObject([{ status: 'en_duda' }]);
    // Kepler se pregunta por el periodo de la semana y por sus tickets.
    expect(preguntas.at(-1)).toEqual(['04', '2027-01-10', '2027-01-04', TICKETS]);
    await expect(servicio().buscar(id, ANA)).resolves.toMatchObject({ encontrada: false, descartable: false, motivo: expect.stringMatching(/puede seguir haciéndola/) });

    enKepler = [g('0000401', ['1|0000001', '3|0000009']), g('0000402', NUESTRAS)];
    await servicio().pasada();
    expect(await filas()).toMatchObject([{ status: 'escrito', kepler_folio: '0000402' }]);
  }, 30_000);

  it('⛔ el alta pudo seguir corriendo tras una desconexión: la semana en duda no se libera ni se descarta antes de tiempo', async () => {
    responde = async () => ({ estado: 'en_duda', motivo: 'se cortó' });
    await elLunes(() => servicio().pedir(SEMANA, ANA));
    await servicio().pasada();
    const [id] = await admin(TABLA).where({ tenant_id: TENANT }).pluck('id');
    await expect(elLunes(() => servicio().pedir(SEMANA, ANA))).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/No se sabe si la global/) });
    await expect(servicio().descartar(id, 'no aparece en Kepler', ANA)).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/puede seguir haciéndola/) });
    await pasan(MINUTOS_PARA_DESCARTAR + 1);
    await expect(servicio().descartar(id, 'no aparece en Kepler', ANA)).resolves.toEqual({ ok: true });
    await expect(elLunes(() => servicio().pedir(SEMANA, ANA))).resolves.toMatchObject({ ok: true });
  }, 30_000);

  it('⛔ la cancelación se comprueba por el folio guardado: otra global en el periodo no libera la semana', async () => {
    await elLunes(() => servicio().pedir(SEMANA, ANA));
    await servicio().pasada();
    enKepler = [g('0000313', NUESTRAS)];
    await expect(elLunes(() => servicio().pedir(SEMANA, ANA))).resolves.toMatchObject({ ok: false, motivo: 'Ya está hecha en Kepler con el folio 0000313' });
    enKepler = [g('0000999', ['1|0000001'])];
    await expect(elLunes(() => servicio().pedir(SEMANA, ANA)))
      .resolves.toMatchObject({ ok: false, motivo: 'Kepler ya no tiene la global 0000313, pero tiene la 0000999: no se pide otra' });
    enKepler = [];
    await expect(elLunes(() => servicio().pedir(SEMANA, ANA))).resolves.toMatchObject({ ok: true });
    expect((await filas()).map((f) => f.status)).toEqual(['de_baja', 'pendiente']);
  }, 30_000);

  it('⛔ la periodicidad de un tenant no la ve otro, y la app no la edita ni la borra: un cambio es otro renglón', async () => {
    await semanal(OTRO);
    await expect(tk.run(OTRO, (trx) => trx(PERIODICIDAD).select('tenant_id'))).resolves.toEqual([{ tenant_id: OTRO }]);
    await expect(tk.run(TENANT, (trx) => trx(PERIODICIDAD).update({ periodicity: 'diaria' }))).rejects.toMatchObject({ code: '42501' });
    await expect(tk.run(TENANT, (trx) => trx(PERIODICIDAD).del())).rejects.toMatchObject({ code: '42501' });
    await expect(tk.run(TENANT, (trx) => trx(PERIODICIDAD).insert({
      tenant_id: TENANT, sucursal: '04', periodicity: 'diaria', valid_from: '2027-02-01', reason: 'regresa a diaria', created_by_name: 'prueba',
    }))).resolves.toBeDefined();
    // Un cambio vale desde un lunes, y con su porqué.
    for (const malo of [{ valid_from: '2027-02-02' }, { valid_from: '2027-02-08', reason: 'x' }]) {
      await expect(tk.run(TENANT, (trx) => trx(PERIODICIDAD).insert({
        tenant_id: TENANT, sucursal: '04', periodicity: 'diaria', reason: 'regresa a diaria', created_by_name: 'prueba', ...malo,
      }))).rejects.toMatchObject({ code: '23514' });
    }
  }, 30_000);

  it('[CSU.GL.6.3] la pestaña lee las vigencias de su tenant, y decide cada día igual que la base', async () => {
    await semanal(OTRO);
    await tk.run(TENANT, (trx) => trx(PERIODICIDAD).insert({
      tenant_id: TENANT, sucursal: '04', periodicity: 'diaria', valid_from: '2027-02-01', reason: 'regresa a diaria', created_by_name: 'prueba',
    }));
    const v = await tk.run(TENANT, (trx) => leerVigencias(trx, ['01', '04']));
    expect(v).toEqual([
      { sucursal: '04', valid_from: '2027-01-04', periodicity: 'semanal' }, { sucursal: '04', valid_from: '2027-02-01', periodicity: 'diaria' },
    ]);
    for (const dia of ['2027-01-03', '2027-01-04', '2027-01-10', '2027-01-31', '2027-02-01', '2027-02-07']) {
      expect([dia, periodicidadEn(v, '04', dia)]).toEqual([dia, await tk.run(TENANT, (trx) => periodicidadDelDia(trx, TENANT, '04', dia))]);
    }
    await expect(tk.run(TENANT, (trx) => leerVigencias(trx, []))).resolves.toEqual([]);
  }, 30_000);
});
