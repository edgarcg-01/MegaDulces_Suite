import * as path from 'node:path';
import knexLib, { type Knex } from 'knex';

import { TicketsSinFacturaService } from './tickets-sin-factura.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/**
 * `[CSU.47]` C2 — **La baja en Kepler se ve en la Suite, contra un Postgres real** (anexo TF §8j; ley 6: con el rol de la
 * app y con RLS, nunca como superusuario). Lo que se prueba es la consulta de verdad (`SQL_ESTADO_EN_KEPLER`: el `unnest`
 * con su posición, el `LATERAL` con `LIMIT 1` y la llave completa) y lo que el servicio hace con la respuesta en «Pólizas
 * escritas» y en los días. La réplica de Kepler es una `kepler_ods.kdm1` de prueba con sólo las columnas que se leen (si
 * la base ya trae una, se usa ésa); todo lo demás es el servicio real.
 *
 * Los casos, con la forma de la 01 del 11-dic (caja 3): la `UD1201-0004139` que Contabilidad dio de baja (`C`), una viva,
 * una que la réplica todavía no trae (y que en la serie 2 SÍ existe: no se confunde), una cuyo folio es de otro ticket, y
 * una de noviembre dada de baja (el mes queda con 0 pólizas y 1 de baja).
 *
 * ⛔ Sólo corre con `CSU_TEST_DB_URL` (un superusuario de una base de PRUEBA con `finance.ticket_invoice_kepler_writes` y
 * `commercial.kepler_push_switch`) y se niega a correr contra prod. Sin eso se salta: NO MEDIDO, no verde. En local:
 *   CSU_TEST_DB_URL=postgresql://postgres:postgres@127.0.0.1:5432/csu41_ensayo npx vitest run --root libs/finance \
 *     src/lib/cortes-sucursales/tickets-sin-factura.en-kepler.base-real.spec.ts
 */
const URL_PRUEBA = process.env.CSU_TEST_DB_URL ?? '';
const PROD = '7688376744939610156';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const MIG = path.resolve(__dirname, '../../../../../database/migrations-newdb');
const ROLLBACK = new Error('rollback a propósito');

const migracion = (archivo: string): { up: (k: Knex) => Promise<void> } => require(path.join(MIG, archivo));

type Polizas = Awaited<ReturnType<TicketsSinFacturaService['polizas']>>;
type Estado = Awaited<ReturnType<TicketsSinFacturaService['estado']>>;

const ESCRITA = '2026-12-12T03:05:41.000Z';
/** Lo que la Suite escribió: ticket, fecha, importe y el folio de su UD1201. */
const BITACORA = [
  { ticket_folio: '0027658', ticket_date: '2026-12-11', amount: 13.98, kepler_folio: '0004139' },
  { ticket_folio: '0027659', ticket_date: '2026-12-11', amount: 244.61, kepler_folio: '0004140' },
  { ticket_folio: '0027660', ticket_date: '2026-12-11', amount: 100, kepler_folio: '0004141' },
  { ticket_folio: '0027661', ticket_date: '2026-12-11', amount: 50, kepler_folio: '0004142' },
  { ticket_folio: '0027001', ticket_date: '2026-11-30', amount: 75, kepler_folio: '0004100' },
];
/** Lo que trae la réplica de Kepler: `c5` serie, `c6` folio, `c39` el ticket al que apunta, `c43` el estado. */
const KDM1 = [
  { c5: 1, c6: '0004139', c39: '0027658', c43: 'C' },
  { c5: 1, c6: '0004140', c39: '0027659', c43: 'N' },
  { c5: 2, c6: '0004141', c39: '0027660', c43: 'N' }, // otra serie: la 0004141 de la serie 1 todavía no llega
  { c5: 1, c6: '0004142', c39: '0099999', c43: 'N' }, // el folio es de otro ticket
  { c5: 1, c6: '0004100', c39: '0027001', c43: 'C' },
];

async function enLa01(): Promise<{ polizas: Polizas | null; estado: Estado | null }> {
  const knex = knexLib({ client: 'pg', connection: URL_PRUEBA });
  let polizas: Polizas | null = null;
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
      await trx.raw('GRANT SELECT, UPDATE ON commercial.kepler_push_switch TO app_runtime');
      await trx.raw('GRANT SELECT, INSERT, UPDATE ON finance.ticket_invoice_kepler_writes TO app_runtime');
      await trx.raw('GRANT USAGE ON SCHEMA commercial, finance TO app_runtime');

      // La réplica de Kepler: sólo las columnas que se leen, con sus tipos de prod (numeric donde Kepler guarda número).
      await trx.raw('CREATE SCHEMA IF NOT EXISTS kepler_ods');
      await trx.raw(`CREATE TABLE IF NOT EXISTS kepler_ods.kdm1 (sucursal text, c1 text, c2 text, c3 text, c4 numeric, c5 numeric, c6 text,
        c36 text, c37 numeric, c38 numeric, c39 text, c43 text)`);
      await trx.raw('GRANT USAGE ON SCHEMA kepler_ods TO app_runtime');
      await trx.raw('GRANT SELECT ON kepler_ods.kdm1 TO app_runtime');
      await trx('kepler_ods.kdm1').where({ sucursal: '01', c4: 12 }).del();
      await trx('kepler_ods.kdm1').insert(KDM1.map((k) => ({
        sucursal: '01', c1: '01', c2: 'U', c3: 'D', c4: 12, c5: k.c5, c6: k.c6, c36: 'D', c37: 10, c38: 3, c39: k.c39, c43: k.c43,
      })));

      await trx('finance.ticket_invoice_kepler_writes').where({ tenant_id: TENANT }).del();
      await trx('finance.ticket_invoice_kepler_writes').insert([
        ...BITACORA.map((b) => ({
          tenant_id: TENANT, sucursal: '01', caja: 3, ticket_folio: b.ticket_folio, ticket_date: b.ticket_date, amount: b.amount,
          status: 'escrito', attempts: 1, kepler_folio: b.kepler_folio, kepler_poliza: 6934, kepler_poliza_table: 'kdc22612',
          written_at: ESCRITA, confirmed_by_name: 'superuser', confirmed_at: ESCRITA, note: 'escrita',
        })),
        // En cola, sin folio: no se le pregunta a Kepler.
        { tenant_id: TENANT, sucursal: '01', caja: 3, ticket_folio: '0027662', ticket_date: '2026-12-11', amount: 20, status: 'pendiente', attempts: 0 },
      ]);

      // Desde aquí, el rol de la app: con RLS, como en prod.
      await trx.raw('SET LOCAL ROLE app_runtime');
      const tk = { run: <T>(_t: string, fn: (k: Knex.Transaction) => Promise<T>) => fn(trx) };
      const cortes = { alcance: async () => ({ todas: true, sucursales: [] }) };
      const kepler = { configuracion: () => ({ encendida: true, motivos: [] as string[] }) };
      const scope = { assertCanWrite: async () => undefined };
      const servicio = new (TicketsSinFacturaService as unknown as new (...a: unknown[]) => TicketsSinFacturaService)(
        tk, { requireTenantId: () => TENANT }, cortes, kepler, scope);
      // Los tickets sin factura del ODS no entran en esta prueba: lo que se mira es la bitácora y la réplica de la UD1201.
      (servicio as unknown as Record<string, unknown>)['leerTickets'] = async () => ({ crudos: [], tickets: [] });

      polizas = await servicio.polizas({ mes: '2026-12' });
      estado = await servicio.estado({ sucursal: '01' });
      throw ROLLBACK;
    }).catch((e) => { if (e !== ROLLBACK) throw e; });
  } finally {
    await knex.destroy();
  }
  return { polizas, estado };
}

const BASE_REAL = baseRealDisponible('la baja en Kepler vista desde la Suite no se ejerce contra base real', '[CSU.47]', { variable: 'CSU_TEST_DB_URL' });
describe.skipIf(!BASE_REAL.medir)('[CSU.47] la baja en Kepler se ve en la Suite, contra un Postgres real (ROLLBACK)', () => {
  it('«Pólizas escritas»: las cinco se ven con lo que dice Kepler; el total y los meses cuentan sólo las vivas y las que no se ven todavía', async () => {
    const { polizas } = await enLa01();
    expect(polizas?.polizas.map((p) => [p.documento, p.en_kepler])).toEqual([
      ['UD1201-0004139', 'de_baja'], ['UD1201-0004140', 'viva'], ['UD1201-0004141', 'sin_ver'], ['UD1201-0004142', 'liga_rota'],
    ]);
    expect(polizas?.total).toBe(344.61);
    expect(polizas?.fuera).toEqual({ de_baja: 1, liga_rota: 1, total: 63.98 });
    expect(polizas?.meses).toEqual([
      { mes: '2026-11', polizas: 0, total: 0, de_mes_pasado: 0, de_baja: 1 },
      { mes: '2026-12', polizas: 2, total: 344.61, de_mes_pasado: 0, de_baja: 1 },
    ]);
  }, 60_000);

  it('los días: la bitácora sigue diciendo lo que hizo la Suite, y aparte lo que dice Kepler de cada escrita', async () => {
    const { estado } = await enLa01();
    expect(estado?.dias.map((d) => [d.fecha, d.conversion, d.en_kepler])).toEqual([
      ['2026-11-30', { escrito: 1 }, { de_baja: 1 }],
      ['2026-12-11', { escrito: 4, pendiente: 1 }, { de_baja: 1, viva: 1, sin_ver: 1, liga_rota: 1 }],
    ]);
  }, 60_000);
});
