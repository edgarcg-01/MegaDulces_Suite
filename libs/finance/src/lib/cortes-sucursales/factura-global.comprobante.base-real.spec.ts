import * as path from 'node:path';
import knexLib, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

import { moverPedido, insertarPedido, leerPedidos } from './factura-global.bitacora';
import type { ConclusionFacturaGlobal, GlobalEnKepler } from './factura-global.escritor';
import type { FilaPedidoGlobal } from './factura-global.pedido';
import { FacturaGlobalPedidosService } from './factura-global.pedidos.service';
import { SQL_XML_DEL_PEDIDO } from './factura-global.sql';
import type { TicketPorFacturar } from './factura-global-docnew.armador';

/**
 * `[CSU.GL.5.2]` R5b — **El XML de la global se guarda en su pedido al pasar a `escrito`, contra un Postgres real** (ley 6), con el rol
 * de la app (`app_runtime`, con RLS) y con conexiones distintas donde importa: dos procesos con el mismo pedido son dos
 * transacciones.
 *
 * De mentira: los tickets, el encabezado y Kepler (lo prueban `factura-global.comprobante.spec.ts` y `factura-global.escritor.spec.ts`).
 * El XML es un texto cualquiera: aquí se prueba dónde y cuándo se guarda, no si su sello valida.
 *
 * ⛔ Sólo corre con `CSU_TEST_DB_URL` (un superusuario de una base de PRUEBA local que ya tenga `commercial.kepler_push_switch`, la
 * función `current_tenant_id()` y el rol `app_runtime`) y se niega a correr contra prod. Sin eso se salta: NO MEDIDO, no verde.
 * Escribe y borra en un tenant de mentira. ⚠️ Con las otras `factura-global.*.base-real`, con `--no-file-parallelism`.
 */
const URL_PRUEBA = process.env.CSU_TEST_DB_URL ?? '';
const PROD = '7688376744939610156';
const TENANT = '00000000-0000-0000-0000-0000000c5071';
const OTRO = '00000000-0000-0000-0000-0000000c5072';
const MIG = path.resolve(__dirname, '../../../../../database/migrations-newdb');
const TABLA = 'finance.global_invoice_kepler_writes';
const migracion = (archivo: string): { up: (k: Knex) => Promise<void> } => require(path.join(MIG, archivo));

const enMexico = (ms: number): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date(ms));
const AYER = enMexico(Date.now() - 86_400_000);
const OTRO_MES = AYER.slice(0, 7) !== enMexico(Date.now()).slice(0, 7);
const TICKETS: TicketPorFacturar[] = [{ caja: '1', folio: '0000001', importe: 10.1 }, { caja: '3', folio: '0000002', importe: 0.2 }];
const VIO = { sucursal: '04', fecha: AYER, tickets: 2, total: 10.3 };
const ANA = { id: '00000000-0000-0000-0000-0000000000a1', nombre: 'contabilidad.ana' };
const UUID = '1C170000-0000-4000-8000-000000000314';
const XML = (quien: string): string => `<?xml version="1.0" encoding="UTF-8"?><cfdi:Comprobante Folio="0000314" Quien="${quien}"/>`;

const BASE_REAL = baseRealDisponible('guardar el XML de la global en su pedido no se ejerce contra base real', '[CSU.GL.5.2]', { variable: 'CSU_TEST_DB_URL' });
describe.skipIf(!BASE_REAL.medir || OTRO_MES)('[CSU.GL.5.2] el XML de la global en su pedido, contra un Postgres real', () => {
  let admin: Knex;
  let responde: () => Promise<ConclusionFacturaGlobal>;

  const tk = {
    run: <T>(t: string, fn: (k: Knex.Transaction) => Promise<T>): Promise<T> => admin.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      await trx.raw('SET LOCAL ROLE app_runtime');
      return fn(trx);
    }),
  };
  const servicio = (): FacturaGlobalPedidosService => {
    const global = {
      diaPermitido: async (sucursal: string, fecha: string) => ({ sucursal, fecha }),
      sucursalesVisibles: async () => ['04'],
      periodo: () => ({ from: AYER, to: AYER }),
    };
    const kepler = { motivos: () => [], globales: async (): Promise<GlobalEnKepler[]> => [], pedir: async (): Promise<ConclusionFacturaGlobal> => responde() };
    const s = new (FacturaGlobalPedidosService as unknown as new (...a: unknown[]) => FacturaGlobalPedidosService)(
      tk, { requireTenantId: () => TENANT }, global, kepler,
      { assertCanWrite: async () => undefined, current: async () => ({}), canWrite: () => true });
    Object.assign(s, {
      tickets: async () => ({ ok: true, tickets: TICKETS, fuera: [] }),
      encabezado: async () => ({ ok: true, valor: { nombreSucursal: 'X' } }),
    });
    return s;
  };
  const fila = async () => admin(TABLA).where({ tenant_id: TENANT }).first('status', 'kepler_uuid', 'kepler_cfdi_xml',
    admin.raw(`history -> -1 ->> 'detail' AS detalle`));
  const limpiar = async (): Promise<void> => {
    for (const t of [TABLA, 'commercial.kepler_push_switch']) await admin(t).whereIn('tenant_id', [TENANT, OTRO]).del();
  };

  beforeAll(async () => {
    admin = knexLib({ client: 'pg', connection: URL_PRUEBA, pool: { min: 0, max: 6 } });
    const sid = (await admin.raw('SELECT system_identifier::text AS s FROM pg_control_system()')).rows[0].s as string;
    if (sid === PROD) throw new Error('CSU_TEST_DB_URL apunta a PROD: esta prueba no corre ahí');
    for (const m of [
      ...((await admin.schema.withSchema('finance').hasTable('ticket_invoice_kepler_writes')) ? [] : ['20261201195541_csu41_bitacora_factura_no_fiscal.js']),
      '20261205235340_csu44_corte_confirmado_ticket_no_fiscal.js', '20261211021924_csu46_tickets_con_nombre_cola_e_interruptor.js',
      '20261215194457_csugl32_bitacora_e_interruptor_factura_global.js',
      // Dos veces: es idempotente.
      '20261217224940_csugl52_xml_de_la_global_en_su_pedido.js', '20261217224940_csugl52_xml_de_la_global_en_su_pedido.js', '20261229155824_csugl62_pedido_por_periodo.js',
    ]) await admin.transaction((trx) => migracion(m).up(trx));
    await admin.raw('GRANT USAGE ON SCHEMA commercial, finance TO app_runtime');
    await admin.raw('GRANT SELECT ON commercial.kepler_push_switch TO app_runtime');
  }, 60_000);
  beforeEach(async () => {
    await limpiar();
    await admin('commercial.kepler_push_switch').insert({ tenant_id: TENANT, sucursal: '04', tipo: 'factura_global', encendida: true, tope_dia: 1 })
      .onConflict(['tenant_id', 'sucursal', 'tipo']).merge();
  });
  afterAll(async () => { await limpiar(); await admin.destroy(); });

  it('la pasada la escribe con su XML, en la misma escritura; y se lee por su folio fiscal sólo en su tenant', async () => {
    responde = async () => ({ estado: 'escrita', folio: '0000314', uuid: UUID, poliza: '197', total: 10.3, avisos: [], xml: XML('la pasada') });
    const s = servicio();
    await expect(s.pedir(VIO, ANA)).resolves.toMatchObject({ ok: true });
    await expect(s.pasada()).resolves.toMatchObject({ escritas: 1 });
    expect(await fila()).toMatchObject({ status: 'escrito', kepler_uuid: UUID, kepler_cfdi_xml: XML('la pasada') });
    const leer = (t: string) => tk.run(t, async (trx) => (await trx.raw(SQL_XML_DEL_PEDIDO, [UUID])).rows);
    expect(await leer(TENANT)).toEqual([{ sucursal: '04', serie: '04UD0601', folio: '0000314', xml: XML('la pasada') }]);
    expect(await leer(OTRO)).toEqual([]);
  }, 30_000);

  it('⛔ guardar con el XML falla → queda escrita igual, sin XML, y la historia dice el código', async () => {
    // Un XML sin UUID no cabe en la restricción de la migración: es la forma de hacer fallar la escritura con la base real.
    responde = async () => ({ estado: 'escrita', folio: '0000314', uuid: null, poliza: '197', total: 10.3, avisos: [], xml: XML('sin uuid') });
    const s = servicio();
    await s.pedir(VIO, ANA);
    await expect(s.pasada()).resolves.toMatchObject({ escritas: 1 });
    expect(await fila()).toMatchObject({ status: 'escrito', kepler_uuid: null, kepler_cfdi_xml: null, detalle: 'Su XML no se pudo guardar (23514): llega después por ContPAQi' });
  }, 30_000);

  it('⛔ dos procesos con el mismo pedido: lo pasa a escrito uno solo, y el XML guardado es el suyo', async () => {
    const s = servicio();
    await s.pedir(VIO, ANA);
    const [f] = await tk.run(TENANT, (trx) => leerPedidos(trx, TENANT, {}));
    const reclamado: FilaPedidoGlobal = { ...f, status: 'escribiendo', attempts: f.attempts + 1 };
    expect(await tk.run(TENANT, (trx) => moverPedido(trx, TENANT, f, { status: 'escribiendo', note: 'Se está pidiendo a Kepler' }, ANA, { reclamar: true }))).toBe(true);
    const escribir = (quien: string) => tk.run(TENANT, (trx) => moverPedido(trx, TENANT, reclamado, {
      status: 'escrito', note: 'Quedó en Kepler con el folio 0000314', kepler_folio: '0000314', kepler_uuid: UUID, written_at: new Date().toISOString(), kepler_cfdi_xml: XML(quien),
    }, ANA));
    const r = await Promise.all(['uno', 'dos', 'tres'].map(escribir));
    expect(r.filter(Boolean)).toHaveLength(1);
    const ganador = ['uno', 'dos', 'tres'][r.indexOf(true)];
    expect(await fila()).toMatchObject({ status: 'escrito', kepler_cfdi_xml: XML(ganador) });
  }, 30_000);

  it('⛔ la restricción: no hay XML en un pedido que no está escrito, ni sin su UUID', async () => {
    const id = await tk.run(TENANT, (trx) => insertarPedido(trx, TENANT, { sucursal: '04', periodo: { desde: AYER, hasta: AYER, periodicidad: 'diaria' }, tickets: 2, amount: 10.3, request: TICKETS }, ANA));
    await expect(admin(TABLA).where({ id }).update({ kepler_cfdi_xml: XML('pendiente') })).rejects.toMatchObject({ code: '23514' });
    await expect(admin(TABLA).where({ id }).update({ status: 'escrito', kepler_folio: '0000314', written_at: admin.fn.now(), kepler_cfdi_xml: XML('sin uuid') }))
      .rejects.toMatchObject({ code: '23514' });
    await admin(TABLA).where({ id }).update({ status: 'escrito', kepler_folio: '0000314', written_at: admin.fn.now(), kepler_uuid: UUID, kepler_cfdi_xml: XML('bien') });
    // Si la cancelan en Kepler, el pedido pasa a de_baja y su XML se queda con él.
    await admin(TABLA).where({ id }).update({ status: 'de_baja' });
    expect(await fila()).toMatchObject({ status: 'de_baja', kepler_cfdi_xml: XML('bien') });
  }, 30_000);
});
