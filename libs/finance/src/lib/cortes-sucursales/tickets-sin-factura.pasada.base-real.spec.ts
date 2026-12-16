import * as path from 'node:path';
import knexLib, { type Knex } from 'knex';

import type { ResultadoFacturaNoFiscal, EntregaFacturaNoFiscal } from './kepler-factura-no-fiscal-sink.adapter';
import { TicketsSinFacturaService } from './tickets-sin-factura.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/**
 * `[CSU.46]` C2 — **la pasada del servicio, de verdad, contra un Postgres real**: lee la cola con la columna nueva, el
 * interruptor y el tope de cada tipo, reclama, llama al escritor y guarda. Kepler es de mentira (el escritor se prueba en
 * `kepler-factura-no-fiscal-sink.con-nombre.spec.ts` y se ensaya contra el real); lo que se prueba aquí es el SQL del
 * servicio y que los tickets con nombre no gasten el tope de CONTADO ni al revés.
 *
 * Todo en UNA transacción que termina en ROLLBACK: aplica las migraciones de la cola (CSU.41, CSU.44 y CSU.46), siembra
 * el caso y corre la pasada con el rol de la app (`app_runtime`, con RLS, nunca como superusuario: ley 8) y los permisos
 * que tiene en prod (medidos el 2026-12-11: el interruptor SELECT/UPDATE; la cola SELECT/INSERT/UPDATE, sin DELETE).
 *
 * ⛔ Sólo corre con `CSU_TEST_DB_URL` (un superusuario de una base de PRUEBA que ya tenga `commercial.kepler_push_switch`) y
 * se niega a correr contra prod. Sin eso se salta: NO MEDIDO, no verde. En local, con la URL de la base local de prueba
 * (la `DATABASE_URL_NEW` del ejemplo de entorno de desarrollo; el usuario y la clave no se escriben aquí):
 *   CSU_TEST_DB_URL="$DATABASE_URL_NEW" npx vitest run --root libs/finance \
 *     src/lib/cortes-sucursales/tickets-sin-factura.pasada.base-real.spec.ts
 */
const URL_PRUEBA = process.env.CSU_TEST_DB_URL ?? '';
const PROD = '7688376744939610156';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const MIG = path.resolve(__dirname, '../../../../../database/migrations-newdb');
const ROLLBACK = new Error('rollback a propósito');

/* eslint-disable @typescript-eslint/no-require-imports */
const migracion = (archivo: string): { up: (k: Knex) => Promise<void> } => require(path.join(MIG, archivo));

const hoyEnMexico = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

const BASE_REAL = baseRealDisponible('la pasada con su interruptor y su tope no se ejerce contra base real', '[CSU.46]', { variable: 'CSU_TEST_DB_URL' });
describe.skipIf(!BASE_REAL.medir)('[CSU.46] la pasada contra un Postgres real: cada tipo con su interruptor y su tope (ROLLBACK)', () => {
  it('cada tipo cuenta sólo sus escritas de hoy: CONTADO (tope 3, una hecha) escribe dos; con nombre (tope 2, una hecha) escribe uno y se detiene', async () => {
    const knex = knexLib({ client: 'pg', connection: URL_PRUEBA });
    const llamadas: EntregaFacturaNoFiscal[] = [];
    let resultado: Awaited<ReturnType<TicketsSinFacturaService['pasada']>> | null = null;
    let filas: { ticket_folio: string; customer_code: string | null; status: string; kepler_folio: string | null }[] = [];
    try {
      const sid = (await knex.raw('SELECT system_identifier::text AS s FROM pg_control_system()')).rows[0].s as string;
      if (sid === PROD) throw new Error('CSU_TEST_DB_URL apunta a PROD: esta prueba no corre ahí');
      await knex.transaction(async (trx) => {
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
        // La cola y el interruptor, con sus migraciones reales.
        if (!(await trx.schema.withSchema('finance').hasTable('ticket_invoice_kepler_writes'))) {
          await migracion('20261201195541_csu41_bitacora_factura_no_fiscal.js').up(trx);
        }
        await migracion('20261205235340_csu44_corte_confirmado_ticket_no_fiscal.js').up(trx);
        await migracion('20261211021924_csu46_tickets_con_nombre_cola_e_interruptor.js').up(trx);
        // Los permisos de prod, por si la base de prueba no los trae.
        await trx.raw('GRANT SELECT, UPDATE ON commercial.kepler_push_switch TO app_runtime');
        await trx.raw('GRANT USAGE ON SCHEMA commercial, finance TO app_runtime');

        // El caso: la 08 con CONTADO encendido con tope 3 y el canario con nombre encendido con tope 2. Cada uno ya escribió
        // UNA hoy: si un tipo contara las del otro, CONTADO se detendría tras una y el con nombre no escribiría ninguna.
        await trx('commercial.kepler_push_switch').insert({ tenant_id: TENANT, sucursal: '08', tipo: 'factura_no_fiscal', encendida: true, tope_dia: 3 })
          .onConflict(['tenant_id', 'sucursal', 'tipo']).merge({ encendida: true, tope_dia: 3 });
        await trx('commercial.kepler_push_switch').where({ tenant_id: TENANT, sucursal: '08', tipo: 'factura_no_fiscal_con_nombre' })
          .update({ encendida: true, tope_dia: 2 });
        const base = { tenant_id: TENANT, sucursal: '08', caja: 4, ticket_date: '2026-12-09', amount: 116, cut_key: 'C4-0000123' };
        await trx('finance.ticket_invoice_kepler_writes').where({ tenant_id: TENANT, sucursal: '08', caja: 4 }).del();
        await trx('finance.ticket_invoice_kepler_writes').insert([
          // Una de cada tipo ya escrita hoy.
          { ...base, ticket_folio: '0011069', status: 'escrito', kepler_folio: '0000898', written_at: trx.fn.now(), customer_code: '20625' },
          { ...base, ticket_folio: '0011070', status: 'escrito', kepler_folio: '0000899', written_at: trx.fn.now() },
          { ...base, ticket_folio: '0011071', status: 'pendiente' },
          { ...base, ticket_folio: '0011072', status: 'pendiente' },
          { ...base, ticket_folio: '0011073', status: 'pendiente', customer_code: '20625' },
          { ...base, ticket_folio: '0011074', status: 'pendiente', customer_code: '30000' },
        ]);

        // Desde aquí, el rol de la app: con RLS, como en prod.
        await trx.raw('SET LOCAL ROLE app_runtime');
        let folio = 900;
        const kepler = {
          configuracion: () => ({ encendida: true, motivos: [] as string[] }),
          convertir: async (e: EntregaFacturaNoFiscal): Promise<ResultadoFacturaNoFiscal> => {
            llamadas.push(e);
            folio++;
            return { estado: 'escrito', kepler: { sucursal: e.sucursal, folio: `0000${folio}`, ticket: `${e.caja}-${e.folio}`, fecha: '2026-12-09', total: 116, tablaPoliza: 'kdc22612', poliza: folio } };
          },
          facturaDeLaSuite: async () => undefined,
        };
        const tk = { run: <T>(_t: string, fn: (k: Knex.Transaction) => Promise<T>) => fn(trx) };
        const servicio = new (TicketsSinFacturaService as unknown as new (...a: unknown[]) => TicketsSinFacturaService)(
          tk, { requireTenantId: () => TENANT }, {}, kepler, {});
        resultado = await servicio.pasada(hoyEnMexico());
        filas = await trx('finance.ticket_invoice_kepler_writes').where({ tenant_id: TENANT, sucursal: '08', caja: 4 })
          .orderBy('ticket_folio').select('ticket_folio', 'customer_code', 'status', 'kepler_folio');
        throw ROLLBACK;
      }).catch((e: unknown) => { if (e !== ROLLBACK) throw e; });
    } finally {
      await knex.destroy();
    }

    expect(llamadas).toEqual([
      { sucursal: '08', caja: 4, folio: '0011071', cutKey: 'C4-0000123' },
      { sucursal: '08', caja: 4, folio: '0011072', cutKey: 'C4-0000123' },
      { sucursal: '08', caja: 4, folio: '0011073', cutKey: 'C4-0000123', cliente: '20625' },
    ]);
    expect(resultado).toMatchObject({ candidatos: 4, escritos: 3, rechazados: 0 });
    expect(resultado!.detenidas).toEqual(['08 (con nombre): llegó a su tope de hoy (2); sigue mañana']);
    expect(filas.map((f) => [f.ticket_folio, f.customer_code, f.status])).toEqual([
      ['0011069', '20625', 'escrito'],
      ['0011070', null, 'escrito'],
      ['0011071', null, 'escrito'],
      ['0011072', null, 'escrito'],
      ['0011073', '20625', 'escrito'],
      ['0011074', '30000', 'pendiente'],
    ]);
  }, 60_000);
});
