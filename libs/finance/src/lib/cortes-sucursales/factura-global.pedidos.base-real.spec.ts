import * as path from 'node:path';
import knexLib, { type Knex } from 'knex';

import type { ConclusionFacturaGlobal, GlobalEnKepler, PeticionFacturaGlobal } from './factura-global.escritor';
import { FacturaGlobalPedidosService } from './factura-global.pedidos.service';
import type { TicketPorFacturar } from './factura-global-docnew.armador';
import { TicketsSinFacturaService } from './tickets-sin-factura.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/**
 * `[CSU.GL.3.2]` — **Pedir la global y la pasada que la manda, contra un Postgres real** (ley 6), con el rol de la app
 * (`app_runtime`, con RLS) y con conexiones distintas donde importa: dos personas a la vez son dos transacciones.
 *
 * De mentira sólo lo que esa base no tiene: los tickets y el encabezado del ODS (se prueban en `factura-global.spec.ts` y contra
 * prod con `csugl1-factura-global-prod.js`) y Kepler (el escritor se prueba en `factura-global.escritor.spec.ts`).
 *
 * ⛔ Sólo corre con `CSU_TEST_DB_URL` (un superusuario de una base de PRUEBA que ya tenga `commercial.kepler_push_switch`, la
 * función `current_tenant_id()` y el rol `app_runtime`) y se niega a correr contra prod. Sin eso se salta: NO MEDIDO, no verde.
 * Escribe y borra en un tenant de mentira.
 * ⚠️ En una base vacía crea y GUARDA `finance.ticket_invoice_kepler_writes`, que las tres `tickets-sin-factura.*.base-real` también crean:
 * a la vez chocan y ésas salen rojas sin serlo. La primera vez, con `--no-file-parallelism`.
 */
const URL_PRUEBA = process.env.CSU_TEST_DB_URL ?? '';
const PROD = '7688376744939610156';
const TENANT = '00000000-0000-0000-0000-0000000c5061';
const OTRO = '00000000-0000-0000-0000-0000000c5062';
const MIG = path.resolve(__dirname, '../../../../../database/migrations-newdb');
const TABLA = 'finance.global_invoice_kepler_writes';

const migracion = (archivo: string): { up: (k: Knex) => Promise<void> } => require(path.join(MIG, archivo));

const enMexico = (ms: number): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date(ms));
const AYER = enMexico(Date.now() - 86_400_000);
/** El primer día del mes la venta de ayer es de otro mes, y el servicio se niega a propósito. */
const OTRO_MES = AYER.slice(0, 7) !== enMexico(Date.now()).slice(0, 7);

const TICKETS: TicketPorFacturar[] = [{ caja: '1', folio: '0000001', importe: 10.1 }, { caja: '3', folio: '0000002', importe: 0.2 }];
const VIO = { sucursal: '04', fecha: AYER, tickets: 2, total: 10.3 };
const ANA = { id: '00000000-0000-0000-0000-0000000000a1', nombre: 'contabilidad.ana' };

const BASE_REAL = baseRealDisponible('pedir la factura global no se ejerce contra base real', '[CSU.GL.3.2]', { variable: 'CSU_TEST_DB_URL' });
describe.skipIf(!BASE_REAL.medir || OTRO_MES)('[CSU.GL.3.2] pedir la global contra un Postgres real', () => {
  let admin: Knex;
  let hay: TicketPorFacturar[];
  let enKepler: GlobalEnKepler[] | null;
  let responde: (p: PeticionFacturaGlobal) => Promise<ConclusionFacturaGlobal>;
  let mandadas: PeticionFacturaGlobal[];

  /** Como `TenantKnexService.run`: una transacción con el tenant y el rol de la app. */
  const tk = {
    run: <T>(t: string, fn: (k: Knex.Transaction) => Promise<T>): Promise<T> => admin.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    }),
  };
  const servicio = (o: { alcance?: string[]; tenant?: string; escribe?: string[]; falta?: string[] } = {}): FacturaGlobalPedidosService => {
    const global = {
      diaPermitido: async (sucursal: string, fecha: string) => ({ sucursal, fecha }),
      sucursalesVisibles: async () => o.alcance ?? ['04'],
      periodo: (q: { from?: string; to?: string }) => ({ from: q.from ?? AYER, to: q.to ?? AYER }),
    };
    const kepler = {
      motivos: () => o.falta ?? [],
      globales: async () => enKepler,
      pedir: async (p: PeticionFacturaGlobal) => { mandadas.push(p); return responde(p); },
    };
    const s = new (FacturaGlobalPedidosService as unknown as new (...a: unknown[]) => FacturaGlobalPedidosService)(
      tk, { requireTenantId: () => o.tenant ?? TENANT }, global, kepler,
      { assertCanWrite: async () => undefined, current: async () => ({}), canWrite: (_s: unknown, _d: string, suc: string) => (o.escribe ?? ['04']).includes(suc) });
    Object.assign(s, {
      tickets: async () => ({ ok: true, tickets: hay, fuera: [] }),
      encabezado: async () => ({ ok: true, valor: { nombreSucursal: 'X' } }),
    });
    return s;
  };
  const filas = () => admin(TABLA).where({ tenant_id: TENANT }).orderBy('requested_at')
    .select('status', 'note', 'attempts', 'kepler_folio', 'requested_by_name', admin.raw(`jsonb_path_query_array(history, '$[*].status') AS pasos`));
  const escrita = async (): Promise<ConclusionFacturaGlobal> => ({ estado: 'escrita', folio: '0000313', uuid: 'U', poliza: '197', total: 10.3, avisos: [] });
  const encender = (encendida: boolean, tope_dia: number | null = 1) => admin('commercial.kepler_push_switch')
    .insert({ tenant_id: TENANT, sucursal: '04', tipo: 'factura_global', encendida, tope_dia }).onConflict(['tenant_id', 'sucursal', 'tipo']).merge();
  const pasan = (minutos: number) => admin(TABLA).where({ tenant_id: TENANT, status: 'en_duda' }).update({ updated_at: admin.raw(`now() - ? * interval '1 minute'`, [minutos]) });

  beforeAll(async () => {
    admin = knexLib({ client: 'pg', connection: URL_PRUEBA, pool: { min: 0, max: 6 } });
    const sid = (await admin.raw('SELECT system_identifier::text AS s FROM pg_control_system()')).rows[0].s as string;
    if (sid === PROD) throw new Error('CSU_TEST_DB_URL apunta a PROD: esta prueba no corre ahí');
    for (const m of [
      ...((await admin.schema.withSchema('finance').hasTable('ticket_invoice_kepler_writes')) ? [] : ['20261201195541_csu41_bitacora_factura_no_fiscal.js']),
      '20261205235340_csu44_corte_confirmado_ticket_no_fiscal.js', '20261211021924_csu46_tickets_con_nombre_cola_e_interruptor.js',
      '20261215194457_csugl32_bitacora_e_interruptor_factura_global.js', '20261215194457_csugl32_bitacora_e_interruptor_factura_global.js', '20261229155824_csugl62_pedido_por_periodo.js',
    ]) await admin.transaction((trx) => migracion(m).up(trx));
    await admin.raw('GRANT USAGE ON SCHEMA commercial, finance TO app_runtime');
    await admin.raw('GRANT SELECT ON commercial.kepler_push_switch TO app_runtime');
  }, 60_000);
  const limpiar = async (): Promise<void> => {
    for (const t of [TABLA, 'finance.ticket_invoice_kepler_writes', 'commercial.kepler_push_switch']) await admin(t).whereIn('tenant_id', [TENANT, OTRO]).del();
  };
  beforeEach(async () => {
    await limpiar();
    await encender(true);
    hay = TICKETS; enKepler = []; responde = escrita; mandadas = [];
  });
  afterAll(async () => { await limpiar(); await admin.destroy(); });

  it('la pide una persona, la manda el worker y queda escrita, con cada paso anotado', async () => {
    const s = servicio();
    await expect(s.pedir(VIO, ANA)).resolves.toMatchObject({ ok: true, tickets: 2, total: 10.3 });
    expect(await filas()).toMatchObject([{ status: 'pendiente', requested_by_name: ANA.nombre, attempts: 0 }]);
    await expect(s.pasada()).resolves.toMatchObject({ pedidos: 1, escritas: 1, en_duda: 0 });
    expect(mandadas).toEqual([{ sucursal: '04', dia: AYER, tickets: TICKETS, fuera: [] }]);
    expect(await filas()).toMatchObject([{ status: 'escrito', kepler_folio: '0000313', attempts: 1, pasos: ['pendiente', 'escribiendo', 'escrito'] }]);
    // Otra vuelta no la manda otra vez.
    await s.pasada();
    expect(mandadas).toHaveLength(1);
  }, 30_000);

  it('⛔ dos personas (o un doble clic) a la vez: sale una', async () => {
    await encender(true, 9); // con tope 1 lo frenaría el tope, no el índice
    const r = await Promise.all([1, 2, 3, 4].map(() => servicio().pedir(VIO, ANA)));
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(await filas()).toHaveLength(1);
    // Y dos workers a la vez tampoco la mandan dos veces.
    await Promise.all([servicio().pasada(), servicio().pasada()]);
    expect(mandadas).toHaveLength(1);
  }, 30_000);

  it('⛔ el índice decide, aunque el código no pregunte: un segundo pedido vivo del mismo día no entra', async () => {
    await servicio().pedir(VIO, ANA);
    await expect(tk.run(TENANT, (trx) => trx(TABLA).insert({ tenant_id: TENANT, sucursal: '04', sale_date: AYER, status: 'escribiendo', tickets: 1, amount: 1, request: '[{}]' })))
      .rejects.toMatchObject({ code: '23505' });
  }, 30_000);

  it('apagada, sin renglón o con el tope del día lleno: no se guarda nada', async () => {
    await encender(false);
    await expect(servicio().pedir(VIO, ANA)).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/apagada/) });
    await admin('commercial.kepler_push_switch').where({ tenant_id: TENANT }).del();
    await expect(servicio().pedir(VIO, ANA)).resolves.toMatchObject({ ok: false });
    expect(await filas()).toEqual([]);
    // El tope es por sucursal y día en que se pide, no por día de venta: la de otro día también cuenta.
    await encender(true, 1);
    await admin(TABLA).insert({ tenant_id: TENANT, sucursal: '04', sale_date: '2026-01-05', status: 'escrito', tickets: 1, amount: 1, request: '[{}]', kepler_folio: '0000300', written_at: new Date() });
    await expect(servicio().pedir(VIO, ANA)).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/tope de hoy/) });
  }, 30_000);

  it('se apaga la sucursal entre pedirla y mandarla: no se manda', async () => {
    await servicio().pedir(VIO, ANA);
    await encender(false);
    await servicio().pasada();
    expect(mandadas).toEqual([]);
    expect(await filas()).toMatchObject([{ status: 'rechazado', note: expect.stringMatching(/No se mandó: .*apagada/) }]);
  }, 30_000);

  it('el día cambió: antes de pedirla se le dice el nuevo total; después de pedirla, no se manda', async () => {
    await expect(servicio().pedir({ ...VIO, total: 10.31 }, ANA)).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/El día cambió/) });
    await servicio().pedir(VIO, ANA);
    hay = [TICKETS[0]];
    await servicio().pasada();
    expect(mandadas).toEqual([]);
    expect(await filas()).toMatchObject([{ status: 'rechazado', note: expect.stringMatching(/cambiaron desde que se pidió/) }]);
  }, 30_000);

  it('⛔ sin respuesta queda en duda: no se repite, bloquea pedir otra, y se resuelve sola cuando Kepler la enseña', async () => {
    responde = async () => ({ estado: 'en_duda', motivo: 'no contestó' });
    await servicio().pedir(VIO, ANA);
    await servicio().pasada();
    await servicio().pasada();
    expect(mandadas).toHaveLength(1);
    await expect(servicio().pedir(VIO, ANA)).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/hay que buscarla/) });
    enKepler = [{ folio: '0000313', total: '10.30', tickets: 2, llaves: ['1|0000001', '3|0000002'] }];
    await servicio().pasada();
    expect(await filas()).toMatchObject([{ status: 'escrito', kepler_folio: '0000313', pasos: ['pendiente', 'escribiendo', 'en_duda', 'escrito'] }]);
    expect(mandadas).toHaveLength(1);
  }, 30_000);

  it('una en duda la descarta una persona, con su porqué, sólo si Kepler dice que no la tiene; luego se puede pedir otra', async () => {
    responde = async () => ({ estado: 'en_duda', motivo: 'no contestó' });
    await encender(true, 5);
    const r = await servicio().pedir(VIO, ANA);
    const id = r.ok ? r.id : '';
    await servicio().pasada();
    enKepler = null;
    await expect(servicio().descartar(id, 'no está en el SAT', ANA)).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/no contesta/) });
    enKepler = [];
    // ⛔ Recién quedó en duda: Kepler puede seguir haciéndola.
    await expect(servicio().descartar(id, 'no está en el SAT', ANA)).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/puede seguir haciéndola/) });
    await pasan(16);
    await expect(servicio({ alcance: ['08'] }).descartar(id, 'no está en el SAT', ANA)).rejects.toThrow(/alcance/);
    await expect(servicio().descartar(id, ' ', ANA)).rejects.toThrow(/por qué/);
    await expect(servicio().descartar(id, 'no está en el SAT', ANA)).resolves.toEqual({ ok: true });
    await expect(servicio().pedir(VIO, ANA)).resolves.toMatchObject({ ok: true });
    expect((await filas()).map((f) => f.status)).toEqual(['descartado', 'pendiente']);
  }, 30_000);

  it('[CSU.GL.4] buscarla: si Kepler la tiene queda hecha; si no, dice si todavía hay que esperar o ya se puede descartar', async () => {
    responde = async () => ({ estado: 'en_duda', motivo: 'no contestó' });
    const r = await servicio().pedir(VIO, ANA);
    const id = r.ok ? r.id : '';
    await expect(servicio().buscar(id, ANA)).resolves.toMatchObject({ encontrada: false, descartable: false, motivo: expect.stringMatching(/Ya no está por confirmar/) });
    await servicio().pasada();
    enKepler = null;
    await expect(servicio().buscar(id, ANA)).resolves.toMatchObject({ encontrada: false, descartable: false, motivo: expect.stringMatching(/no contesta/) });
    enKepler = [];
    await expect(servicio().buscar(id, ANA)).resolves.toMatchObject({ encontrada: false, descartable: false, motivo: expect.stringMatching(/Vuelve a buscarla a las \d\d:\d\d/) });
    await pasan(16);
    await expect(servicio().buscar(id, ANA)).resolves.toEqual({ encontrada: false, descartable: true, motivo: 'Kepler no tiene ninguna global de ese día' });
    enKepler = [{ folio: '0000400', total: '9', tickets: 7, llaves: [1, 2, 3, 4, 5, 6, 7].map((n) => `9|${String(n).padStart(7, '0')}`) }];
    await expect(servicio().buscar(id, ANA)).resolves.toMatchObject({ encontrada: false, descartable: true, motivo: expect.stringMatching(/0000400.*con otros tickets/) });
    expect(await filas()).toMatchObject([{ status: 'en_duda' }]);
    enKepler = [{ folio: '0000313', total: '10.30', tickets: 2, llaves: ['1|0000001', '3|0000002'] }];
    await expect(servicio({ alcance: ['08'] }).buscar(id, ANA)).rejects.toThrow(/alcance/);
    await expect(servicio().buscar(id, ANA)).resolves.toMatchObject({ encontrada: true, descartable: false });
    expect(await filas()).toMatchObject([{ status: 'escrito', kepler_folio: '0000313' }]);
    expect(mandadas).toHaveLength(1);
  }, 30_000);

  it('[CSU.GL.4] descartarla con otra global de ese día en Kepler: se puede, y queda dicho cuál había; lo técnico sólo en la historia', async () => {
    responde = async () => ({ estado: 'en_duda', motivo: 'se cortó', detalle: 'ECONNRESET' });
    const r = await servicio().pedir(VIO, ANA);
    await servicio().pasada();
    await pasan(16);
    enKepler = [{ folio: '0000400', total: '9', tickets: 7, llaves: [1, 2, 3, 4, 5, 6, 7].map((n) => `9|${String(n).padStart(7, '0')}`) }];
    await expect(servicio().descartar(r.ok ? r.id : '', 'la hicieron allá', ANA)).resolves.toEqual({ ok: true });
    const [f] = await admin(TABLA).where({ tenant_id: TENANT }).select('note', 'history');
    expect(f.note).toBe('la hicieron allá (Kepler tenía la global 0000400, con otros tickets)');
    expect((f.history as { status: string; note: string; by: string; detail?: string }[]).slice(2)).toEqual([
      expect.objectContaining({ status: 'en_duda', note: 'se cortó', detail: 'ECONNRESET' }), expect.objectContaining({ status: 'descartado', by: ANA.nombre }),
    ]);
  }, 30_000);

  it('[CSU.GL.4] la pantalla sabe dónde se puede pedir y cómo va; con la sucursal apagada, lo pedido se sigue viendo', async () => {
    await expect(servicio().lista({})).resolves.toMatchObject({ sucursales: [{ codigo: '04', puede: true, tope_lleno: false }], pedidos: [] });
    await servicio().pedir(VIO, ANA);
    const l = await servicio().lista({});
    expect(l.sucursales).toEqual([{ codigo: '04', puede: true, tope_lleno: true }]);
    expect(l.pedidos).toMatchObject([{ sucursal: '04', fecha: AYER, estado: 'pendiente', tickets: 2, importe: 10.3, pidio: ANA.nombre, folio: null }]);
    expect(l.pedidos[0].pedida).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    await expect(servicio({ escribe: [] }).lista({})).resolves.toMatchObject({ sucursales: [{ codigo: '04', puede: false }] });
    await expect(servicio({ alcance: ['08'] }).lista({})).resolves.toMatchObject({ sucursales: [], pedidos: [] });
    await expect(servicio({ falta: ['sin secreto'] }).lista({})).resolves.toMatchObject({ sucursales: [], pedidos: [{ estado: 'pendiente' }] });
    await encender(false);
    await expect(servicio().lista({})).resolves.toMatchObject({ sucursales: [], pedidos: [{ estado: 'pendiente' }] });
    // Quien no ve ninguna sucursal no ve ningún pedido.
    await expect(servicio({ alcance: [] }).lista({})).resolves.toMatchObject({ sucursales: [], pedidos: [] });
    // Con el código puesto antes que su migración, la pestaña sigue abriendo.
    await admin.raw(`ALTER TABLE ${TABLA} RENAME TO global_sin_migrar`);
    try { await expect(servicio().lista({})).resolves.toMatchObject({ sucursales: [], pedidos: [] }); } finally { await admin.raw('ALTER TABLE finance.global_sin_migrar RENAME TO global_invoice_kepler_writes'); }
    // Fuera del periodo que se mira no aparece.
    await expect(servicio().lista({ from: '2026-01-01', to: '2026-01-02' })).resolves.toMatchObject({ pedidos: [] });
  }, 30_000);

  it('el proceso murió a la mitad: pasa a duda, nunca se vuelve a mandar', async () => {
    await servicio().pedir(VIO, ANA);
    await admin(TABLA).where({ tenant_id: TENANT }).update({ status: 'escribiendo', attempts: 1, updated_at: admin.raw(`now() - interval '1 hour'`) });
    await servicio().pasada();
    await servicio().pasada();
    expect(mandadas).toEqual([]);
    expect(await filas()).toMatchObject([{ status: 'en_duda' }]);
  }, 30_000);

  it('la que ya está hecha no se repite; si en Kepler la cancelaron, el día se puede volver a pedir', async () => {
    await encender(true, 5);
    await servicio().pedir(VIO, ANA);
    await servicio().pasada();
    enKepler = [{ folio: '0000313', total: '10.30', tickets: 2, llaves: ['1|0000001', '3|0000002'] }];
    await expect(servicio().pedir(VIO, ANA)).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/Ya está hecha en Kepler con el folio 0000313/) });
    enKepler = null;
    await expect(servicio().pedir(VIO, ANA)).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/no contesta/) });
    enKepler = [];
    await expect(servicio().pedir(VIO, ANA)).resolves.toMatchObject({ ok: true });
    expect((await filas()).map((f) => f.status)).toEqual(['de_baja', 'pendiente']);
  }, 30_000);

  describe('con la conversión de tickets a factura no fiscal', () => {
    const enCola = (status: string, customer_code: string | null = null) => admin('finance.ticket_invoice_kepler_writes').insert({
      tenant_id: TENANT, sucursal: '04', caja: 1, ticket_folio: '0000001', ticket_date: AYER, amount: 10.1, status, customer_code,
      ...(status === 'escrito' ? { kepler_folio: '0000001', written_at: new Date() } : {}),
    });
    const conversion = () => {
      const s = new (TicketsSinFacturaService as unknown as new (...a: unknown[]) => TicketsSinFacturaService)(
        tk, { requireTenantId: () => TENANT }, { alcance: async () => ({ todas: true, sucursales: [] }) },
        { configuracion: () => ({ encendida: true, motivos: [] as string[] }) }, { assertCanWrite: async () => undefined });
      Object.assign(s, { leerDia: async () => ({ delDia: [], filas: [], porLlave: new Map() }) });
      return s.confirmar({ sucursal: '04', fecha: AYER, corte: `corte:1:${AYER}:78:0000347`, tickets: [{ caja: 1, folio: '0000001' }] }, ANA);
    };
    it('⛔ con tickets de ese día en la cola de conversión, no se pide la global; los ya convertidos o de un cliente con nombre no estorban', async () => {
      await enCola('pendiente');
      await expect(servicio().pedir(VIO, ANA)).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/1 ticket de ese día está en la cola/) });
      await admin('finance.ticket_invoice_kepler_writes').where({ tenant_id: TENANT }).del();
      await enCola('pendiente', '20625');
      await expect(servicio().pedir(VIO, ANA)).resolves.toMatchObject({ ok: true });
    }, 30_000);
    it('⛔ con la global en proceso, no se confirma una conversión de ese día; cuando termina, sí', async () => {
      await servicio().pedir(VIO, ANA);
      await expect(conversion()).resolves.toMatchObject({ ok: false, motivo: expect.stringMatching(/factura global de ese día está en proceso/) });
      await servicio().pasada();
      const r = await conversion();
      expect(r).toMatchObject({ ok: false });
      expect((r as { motivo: string }).motivo).not.toMatch(/en proceso/);
    }, 30_000);
  });

  it('⛔ otro tenant ni la ve ni la mueve, y la app no puede borrarla', async () => {
    await servicio().pedir(VIO, ANA);
    await servicio({ tenant: OTRO }).pasada();
    expect(mandadas).toEqual([]);
    // Sin filtrar por tenant: lo que separa es la RLS, no el `where` del código.
    await expect(tk.run(OTRO, (trx) => trx(TABLA).select('id'))).resolves.toEqual([]);
    await expect(tk.run(OTRO, (trx) => trx(TABLA).insert({ tenant_id: TENANT, sucursal: '05', sale_date: AYER, status: 'pendiente', tickets: 1, amount: 1, request: '[{}]' })))
      .rejects.toMatchObject({ code: '42501' });
    await expect(tk.run(TENANT, (trx) => trx(TABLA).del())).rejects.toMatchObject({ code: '42501' });
  }, 30_000);
});
