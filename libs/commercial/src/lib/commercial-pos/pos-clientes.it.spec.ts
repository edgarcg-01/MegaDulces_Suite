/**
 * `[PDV.CLI]` Prueba de INTEGRACIÓN de la lista de clientes de la caja. Contra Postgres real, como `app_runtime`, en una
 * transacción que se revierte.
 *
 * Los valores esperados son los que la prueba siembra, escritos a mano. Las claves son inventadas por corrida, y la
 * prueba sólo mira las suyas: la base puede traer otros clientes.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { clientesDeCaja } from './pos-clientes';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const P = randomBytes(2).toString('hex').toUpperCase();
const A = `A${P}`; const B = `B${P}`; const C = `C${P}`; const X = `X${P}`; const Y = `Y${P}`; const Z = `Z${P}`;
const MIAS = new Set([A, B, C, X, Y, Z]);

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[PDV.CLI] NO MEDIDO: sin TP_IT_DB la lista de clientes de la caja no corre contra la base.');

suite('[PDV.CLI] clientes de la caja contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let folio = Math.floor(9e8 + Math.random() * 9e7);

  const alta = (o: Record<string, unknown>) => trx('commercial.customer_onboarding_requests').insert({
    id: randomUUID(), tenant_id: M, folio_num: folio++, status: 'ligada', origin: 'manual', branch: '04', person_type: 'moral',
    rfc: 'AAA010101AA1', fiscal_name: 'CLIENTE DE PRUEBA', tax_regime: '601', fiscal_zip: '58000', kepler_sheet: '{}', ...o,
  });
  const ficha = (sucursal: string, c2: string, c10: string) => trx('kepler_ods.kdud').insert({ sucursal, c2, c3: 'X', c10 });
  const mias = async () => (await clientesDeCaja(trx, M)).filter((c) => MIAS.has(c.clave));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    // Las fichas de Kepler las escribe la ingesta, no la app: se siembran antes de tomar el rol de la app.
    await ficha('01', A, 'AAA010101AA1');
    await ficha('02', `${A}\r`, ' aaa-010101-aa1 ');   // retorno de carro y RFC con adornos: es la misma persona
    await ficha('03', A, 'ZZZ991231ZZ9');              // la misma clave, otra persona
    await ficha('05', B, 'BBB020202BB2');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    await alta({ erp_customer_code: A, rfc: 'AAA010101AA1', fiscal_name: 'ABARROTES LA PRUEBA SA DE CV', trade_name: 'La Prueba', linked_at: '2026-12-01T10:00:00-06:00' });
    await alta({ erp_customer_code: B, rfc: 'BBB020202BB2', fiscal_name: 'NOMBRE VIEJO', linked_at: '2026-12-01T10:00:00-06:00' });
    await alta({ erp_customer_code: B, rfc: 'BBB020202BB2', fiscal_name: 'BODEGA NUEVA', trade_name: '  ', linked_at: '2026-12-10T10:00:00-06:00' });
    await alta({ erp_customer_code: C, rfc: 'CCC030303CC3', fiscal_name: 'CLIENTE SIN FICHA' });
    await alta({ status: 'lista_para_kepler', erp_customer_code: null, fiscal_name: 'SIN CLAVE' });
    await alta({ status: 'cancelada', erp_customer_code: X, fiscal_name: 'CANCELADO' });
    await alta({ erp_customer_code: Y, fiscal_name: 'BORRADO', deleted_at: trx.raw('now()') });
  });

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('sólo los ligados, una vez por clave, ordenados por nombre, con lo que ve la cajera', async () => {
    expect(await mias()).toEqual([
      { clave: A, nombre: 'ABARROTES LA PRUEBA SA DE CV', nombre_comercial: 'La Prueba', rfc: 'AAA010101AA1', sucursales: ['01', '02'], otra_persona: ['03'] },
      { clave: B, nombre: 'BODEGA NUEVA', nombre_comercial: null, rfc: 'BBB020202BB2', sucursales: ['05'], otra_persona: [] },
      { clave: C, nombre: 'CLIENTE SIN FICHA', nombre_comercial: null, rfc: 'CCC030303CC3', sucursales: [], otra_persona: [] },
    ]);
  });

  it('NEGATIVA: con la sesión de otro tenant, la política de la tabla no deja ver ninguno', async () => {
    await trx.transaction(async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
      const ajenos = (await clientesDeCaja(sp, M)).filter((c) => MIAS.has(c.clave));
      expect(ajenos).toEqual([]);
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      expect((await clientesDeCaja(sp, M)).filter((c) => MIAS.has(c.clave)).length).toBe(3); // el control
    });
  });
});
