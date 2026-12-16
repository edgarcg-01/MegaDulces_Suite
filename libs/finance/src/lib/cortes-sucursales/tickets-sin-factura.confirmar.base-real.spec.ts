import * as path from 'node:path';
import knexLib, { type Knex } from 'knex';

import { CATALOGO_UD12_MEDIDO } from './factura-no-fiscal.armador';
import { armarTicketsConNombre, type TicketConNombreCrudo } from './tickets-con-nombre';
import { armarTicketsSinFactura, type TicketSinFacturaCrudo } from './tickets-sin-factura';
import { TicketsSinFacturaService } from './tickets-sin-factura.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/**
 * `[CSU.46]` C3 — **«Convertir» de la pestaña, de verdad, contra un Postgres real** (ley 6: un endpoint que escribe no está
 * probado hasta que corrió contra base real, con el rol de la app y con lo que manda la pantalla). Lo que se prueba es lo
 * que C3 agregó al escribir: la cola guarda la clave del cliente de cada ticket con nombre (`customer_code`), NULL en los de
 * CONTADO, y un ticket que se vuelve a confirmar se lleva el cliente de HOY. Con eso la pasada elige su interruptor (C2).
 *
 * La lectura del ODS (`kepler_ods`) es de mentira: la base de prueba no la trae, y la clasificación se prueba en
 * `tickets-con-nombre.spec.ts`. Todo lo demás es el servicio real: el alcance de escritura, los dos interruptores, la
 * bitácora, el INSERT, el UPDATE del reencolado y el aviso. Una transacción que termina en ROLLBACK, con el rol de la app
 * (`app_runtime`, con RLS, nunca como superusuario: ley 8).
 *
 * ⛔ Sólo corre con `CSU_TEST_DB_URL` (un superusuario de una base de PRUEBA que ya tenga `commercial.kepler_push_switch`) y
 * se niega a correr contra prod. Sin eso se salta: NO MEDIDO, no verde. En local, con la URL de la base local de prueba
 * (la `DATABASE_URL_NEW` del ejemplo de entorno de desarrollo; el usuario y la clave no se escriben aquí):
 *   CSU_TEST_DB_URL="$DATABASE_URL_NEW" npx vitest run --root libs/finance \
 *     src/lib/cortes-sucursales/tickets-sin-factura.confirmar.base-real.spec.ts
 */
const URL_PRUEBA = process.env.CSU_TEST_DB_URL ?? '';
const PROD = '7688376744939610156';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const MIG = path.resolve(__dirname, '../../../../../database/migrations-newdb');
const ROLLBACK = new Error('rollback a propósito');

/* eslint-disable @typescript-eslint/no-require-imports */
const migracion = (archivo: string): { up: (k: Knex) => Promise<void> } => require(path.join(MIG, archivo));

const hoyEnMexico = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

type Fila = { ticket_folio: string; customer_code: string | null; status: string; attempts: number; cut_key: string | null };
type Resultado = Awaited<ReturnType<TicketsSinFacturaService['confirmar']>>;
type Estado = Awaited<ReturnType<TicketsSinFacturaService['estado']>>;

const HOY = hoyEnMexico();
const CORTE = `corte:4:${HOY}:78:0000347`;
const contado = (folio: string): TicketSinFacturaCrudo => ({
  sucursal: '08', caja: '4', folio, fecha: HOY, estado: 'A', total: '116.00', saldo: '116.00', iva: '0', ieps: '0',
  renglones: [{ r: 1, q: 1, p: 1, i: '116.00', s: '90001', k: '10.5' }],
  medios: ['116.00', '0', '0', '', '0', '0'], cierres: [{ fecha: HOY, apertura: '78', folios: 1, folio: '0000347' }],
});
const conNombre = (folio: string, cliente: string): TicketConNombreCrudo => ({
  ...contado(folio), estado: 'N', cliente, nombre: `CLIENTE ${cliente}`,
  clientes: [{ clave: cliente, nombre: `FICHA ${cliente}`, rfc: 'XAXX010101000', grupo: '8VP01', cuentas: ['401-004'] }],
});
/** El día de la 08 en el ODS: un ticket de CONTADO y dos con nombre. */
const CRUDOS_CONTADO = [contado('0000301')];
const CRUDOS_NOMBRE = [conNombre('0000302', '20625'), conNombre('0000303', '20876')];

/**
 * La 08 como en prod (CONTADO encendida; el canario con nombre como nace: apagado, tope 1), con `0000303` ya rechazada por
 * Kepler a nombre de OTRO cliente (el ticket cambió de cliente después), y «Convertir» con los folios que marcó la persona.
 */
async function convertirEnLa08(folios: string[]): Promise<{ resultado: Resultado | null; filas: Fila[]; estado: Estado | null }> {
  const knex = knexLib({ client: 'pg', connection: URL_PRUEBA });
  let resultado: Resultado | null = null;
  let filas: Fila[] = [];
  let estado: Estado | null = null;
  try {
    const sid = (await knex.raw('SELECT system_identifier::text AS s FROM pg_control_system()')).rows[0].s as string;
    if (sid === PROD) throw new Error('CSU_TEST_DB_URL apunta a PROD: esta prueba no corre ahí');
    await knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      if (!(await trx.schema.withSchema('finance').hasTable('ticket_invoice_kepler_writes'))) {
        await migracion('20261201195541_csu41_bitacora_factura_no_fiscal.js').up(trx);
      }
      await migracion('20261205235340_csu44_corte_confirmado_ticket_no_fiscal.js').up(trx);
      await migracion('20261211021924_csu46_tickets_con_nombre_cola_e_interruptor.js').up(trx);
      // Los permisos de prod (medidos el 2026-12-11), por si la base de prueba no los trae.
      await trx.raw('GRANT SELECT, UPDATE ON commercial.kepler_push_switch TO app_runtime');
      await trx.raw('GRANT SELECT, INSERT, UPDATE ON finance.ticket_invoice_kepler_writes TO app_runtime');
      await trx.raw('GRANT USAGE ON SCHEMA commercial, finance TO app_runtime');

      await trx('commercial.kepler_push_switch').insert({ tenant_id: TENANT, sucursal: '08', tipo: 'factura_no_fiscal', encendida: true, tope_dia: null })
        .onConflict(['tenant_id', 'sucursal', 'tipo']).merge({ encendida: true, tope_dia: null });
      await trx('commercial.kepler_push_switch').where({ tenant_id: TENANT, sucursal: '08', tipo: 'factura_no_fiscal_con_nombre' })
        .update({ encendida: false, tope_dia: 1 });
      await trx('finance.ticket_invoice_kepler_writes').where({ tenant_id: TENANT, sucursal: '08', caja: 4 }).del();
      await trx('finance.ticket_invoice_kepler_writes').insert({
        tenant_id: TENANT, sucursal: '08', caja: 4, ticket_folio: '0000303', ticket_date: HOY, amount: 116, status: 'rechazado',
        attempts: 2, note: 'rechazado antes', customer_code: '99999', cut_key: CORTE,
      });

      // Desde aquí, el rol de la app: con RLS, como en prod.
      await trx.raw('SET LOCAL ROLE app_runtime');
      const tk = { run: <T>(_t: string, fn: (k: Knex.Transaction) => Promise<T>) => fn(trx) };
      const cortes = { alcance: async () => ({ todas: true, sucursales: [] }) };
      const kepler = { configuracion: () => ({ encendida: true, motivos: [] as string[] }) };
      const scope = { assertCanWrite: async () => undefined };
      const servicio = new (TicketsSinFacturaService as unknown as new (...a: unknown[]) => TicketsSinFacturaService)(
        tk, { requireTenantId: () => TENANT }, cortes, kepler, scope);
      // El ODS, de mentira: la consulta de CONTADO y la de nombre ya leídas, y el catálogo medido de la UD1201.
      const s = servicio as unknown as Record<string, unknown>;
      s['leerTickets'] = async (_trx: unknown, _suc: string, hoy: string, habilitada: boolean) => {
        if (!habilitada) throw new Error('la 08 tiene su interruptor de tickets con nombre: debió leerlos');
        return {
          crudos: [...CRUDOS_CONTADO, ...CRUDOS_NOMBRE],
          tickets: [...armarTicketsSinFactura(CRUDOS_CONTADO, [], hoy), ...armarTicketsConNombre(CRUDOS_NOMBRE, [], hoy)],
        };
      };
      s['catalogo'] = async () => ({ ...CATALOGO_UD12_MEDIDO });

      resultado = await servicio.confirmar(
        { sucursal: '08', fecha: HOY, corte: CORTE, tickets: folios.map((folio) => ({ caja: 4, folio })) },
        { id: null, nombre: 'finanzas.prueba' },
      );
      filas = await trx('finance.ticket_invoice_kepler_writes').where({ tenant_id: TENANT, sucursal: '08', caja: 4 })
        .orderBy('ticket_folio').select('ticket_folio', 'customer_code', 'status', 'attempts', 'cut_key');
      // Y la lista de días, como la pide la pestaña justo después de convertir.
      estado = await servicio.estado({ sucursal: '08' });
      throw ROLLBACK;
    }).catch((e) => { if (e !== ROLLBACK) throw e; });
  } finally {
    await knex.destroy();
  }
  return { resultado, filas, estado };
}

const EN_COLA_CON_NOMBRE = 'Los de cliente con nombre quedan en cola hasta que se habilite su escritura en Kepler';

const BASE_REAL = baseRealDisponible('«Convertir» no se ejerce contra base real: la cola no se prueba', '[CSU.46]', { variable: 'CSU_TEST_DB_URL' });
describe.skipIf(!BASE_REAL.medir)('[CSU.46] «Convertir» contra un Postgres real: la cola guarda el cliente de cada ticket (ROLLBACK)', () => {
  it('CONTADO entra sin cliente, el de nombre con su clave, y el que se vuelve a confirmar se lleva el cliente de hoy', async () => {
    const { resultado, filas } = await convertirEnLa08(['0000301', '0000302', '0000303']);
    expect(resultado).toMatchObject({ ok: true, encolados: 3, importe: 348, no_encolados: [] });
    expect((resultado as unknown as { aviso: string }).aviso)
      .toBe(`La Suite los escribe en Kepler uno por uno: el avance se ve en este día. ${EN_COLA_CON_NOMBRE}`);
    expect(filas).toEqual([
      { ticket_folio: '0000301', customer_code: null, status: 'pendiente', attempts: 0, cut_key: CORTE },
      { ticket_folio: '0000302', customer_code: '20625', status: 'pendiente', attempts: 0, cut_key: CORTE },
      { ticket_folio: '0000303', customer_code: '20876', status: 'pendiente', attempts: 0, cut_key: CORTE },
    ]);
  }, 60_000);

  it('sólo un ticket con nombre, nuevo: el aviso habla sólo de su escritura, y lo no marcado no se toca', async () => {
    const { resultado, filas } = await convertirEnLa08(['0000302']);
    expect(resultado).toMatchObject({ ok: true, encolados: 1, importe: 116 });
    expect((resultado as unknown as { aviso: string }).aviso).toBe(EN_COLA_CON_NOMBRE);
    expect(filas).toEqual([
      { ticket_folio: '0000302', customer_code: '20625', status: 'pendiente', attempts: 0, cut_key: CORTE },
      { ticket_folio: '0000303', customer_code: '99999', status: 'rechazado', attempts: 2, cut_key: CORTE },
    ]);
  }, 60_000);

  it('revisión de diseño de C3: la lista de días ya no cuenta como «por convertir» lo que acaba de entrar a la cola', async () => {
    // 0000301 (CONTADO) y 0000302 (nombre) entran a la cola; 0000303 sigue rechazado: ése sí se puede volver a mandar.
    const { estado } = await convertirEnLa08(['0000301', '0000302']);
    expect(estado?.por_clase.convertible).toEqual({ tickets: 1, importe: 116 });
    const dia = estado?.dias.find((d) => d.fecha === HOY);
    expect(dia).toMatchObject({ por_clase: { convertible: { tickets: 1, importe: 116 } }, conversion: { pendiente: 2, rechazado: 1 } });
    expect(dia?.con_nombre).toEqual({ tickets: 1, importe: 116 });
  }, 60_000);
});
