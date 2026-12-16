/**
 * `[PDV.CLI]` Prueba de INTEGRACIÓN de la lista de clientes de la caja. Contra Postgres real, como `app_runtime`, en una
 * transacción que se revierte.
 *
 * Los valores esperados son los que la prueba siembra, escritos a mano. Las claves son inventadas por corrida, y la
 * prueba sólo mira las suyas: la base puede traer otros clientes.
 *
 * `[PDV.AUT]` AUT.4 (D1 y D2 de Edgar, 2026-12-16): la lista sale sólo de Alta de clientes. Se siguen sembrando fichas de
 * Kepler que contradicen el alta para probar que ya no cambian nada.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { clientesDeCaja, type ClienteDeCaja } from './pos-clientes';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const P = randomBytes(2).toString('hex').toUpperCase();
const A = `A${P}`; const B = `B${P}`; const C = `C${P}`; const X = `X${P}`; const Y = `Y${P}`;
const ID = { A: randomUUID(), Bviejo: randomUUID(), Bnuevo: randomUUID(), C: randomUUID(), espera: randomUUID(), espera2: randomUUID(), X: randomUUID(), Y: randomUUID() };
const MIAS = new Set<string>(Object.values(ID));

const suite = baseRealDisponible('la lista de clientes de la caja no corre contra la base', '[PDV.CLI]').medir ? describe : describe.skip;

suite('[PDV.CLI] clientes de la caja contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;

  const alta = (o: Record<string, unknown>) => trx('commercial.customer_onboarding_requests').insert({
    tenant_id: M, status: 'ligada', origin: 'manual', branch: '04', person_type: 'moral',
    rfc: 'AAA010101AA1', fiscal_name: 'CLIENTE DE PRUEBA', tax_regime: '601', fiscal_zip: '58000', kepler_sheet: '{}', ...o,
  });
  const ficha = (sucursal: string, c2: string, c10: string) => trx('kepler_ods.kdud').insert({ sucursal, c2, c3: 'X', c10 });
  const mias = async (t: Knex | Knex.Transaction = trx) => (await clientesDeCaja(t, M)).filter((c) => MIAS.has(c.id));
  // AUT.4 R2: el cliente ya no trae nada de Kepler; `toEqual` da rojo si la respuesta trae una llave de más.
  const sinKepler = (o: ClienteDeCaja): ClienteDeCaja => o;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    // Fichas de Kepler que contradicen el alta (las escribe la ingesta, no la app): la lista no debe enterarse.
    await ficha('03', A, 'ZZZ991231ZZ9');   // en la 03 la clave A es de otra persona
    await ficha('05', C, 'CCC030303CC3');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    await alta({ id: ID.A, erp_customer_code: `${A}\r`, rfc: 'aaa-010101aa1', fiscal_name: 'ABARROTES LA PRUEBA SA DE CV', trade_name: 'La Prueba', linked_at: '2026-12-01T10:00:00-06:00' });
    await alta({ id: ID.Bviejo, erp_customer_code: B, rfc: 'BBB020202BB2', fiscal_name: 'NOMBRE VIEJO', linked_at: '2026-12-01T10:00:00-06:00' });
    await alta({ id: ID.Bnuevo, erp_customer_code: B, rfc: 'BBB020202BB2', fiscal_name: 'BODEGA NUEVA', trade_name: '  ', linked_at: '2026-12-10T10:00:00-06:00' });
    await alta({ id: ID.C, erp_customer_code: C, rfc: 'CCC030303CC3', fiscal_name: 'CLIENTE SIN FICHA' });
    // Dos que esperan su clave con el RFC genérico: son dos clientes, no uno.
    await alta({ id: ID.espera, status: 'lista_para_kepler', erp_customer_code: null, rfc: 'XAXX010101000', fiscal_name: 'ESPERA SU CLAVE' });
    await alta({ id: ID.espera2, status: 'lista_para_kepler', erp_customer_code: null, rfc: 'XAXX010101000', fiscal_name: 'ESPERA TAMBIEN' });
    await alta({ id: ID.X, status: 'cancelada', erp_customer_code: X, fiscal_name: 'CANCELADO' });
    await alta({ id: ID.Y, erp_customer_code: Y, fiscal_name: 'BORRADO', deleted_at: trx.raw('now()') });
  });

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('los ligados una vez por clave y los que esperan su clave una vez por alta, ordenados por nombre', async () => {
    expect(await mias()).toEqual([
      sinKepler({ id: ID.A, clave: A, nombre: 'ABARROTES LA PRUEBA SA DE CV', nombre_comercial: 'La Prueba', rfc: 'AAA010101AA1' }),
      sinKepler({ id: ID.Bnuevo, clave: B, nombre: 'BODEGA NUEVA', nombre_comercial: null, rfc: 'BBB020202BB2' }),
      sinKepler({ id: ID.C, clave: C, nombre: 'CLIENTE SIN FICHA', nombre_comercial: null, rfc: 'CCC030303CC3' }),
      sinKepler({ id: ID.espera, clave: null, nombre: 'ESPERA SU CLAVE', nombre_comercial: null, rfc: 'XAXX010101000' }),
      sinKepler({ id: ID.espera2, clave: null, nombre: 'ESPERA TAMBIEN', nombre_comercial: null, rfc: 'XAXX010101000' }),
    ]);
  });

  it('NEGATIVA: la lista no lee Kepler -- sin la tabla de fichas, sale igual', async () => {
    const antes = await mias();
    // Siempre se revierte: el savepoint se tira aunque f salga bien, así que el nombre de la tabla vuelve.
    const REVERTIR = new Error('revertir');
    const sinFichas = async <R>(f: (sp: Knex.Transaction) => Promise<R>): Promise<R> => {
      let r: R | undefined;
      await trx.transaction(async (sp) => {
        await sp.raw('RESET ROLE');   // renombrar es del dueño, no de la app
        await sp.raw('ALTER TABLE kepler_ods.kdud RENAME TO kdud_fuera_aut4');
        await sp.raw('SET LOCAL ROLE app_runtime');
        r = await f(sp);
        throw REVERTIR;
      }).catch((e) => { if (e !== REVERTIR) throw e; });
      return r as R;
    };
    // El control: una consulta que sí lee las fichas truena sin la tabla.
    await expect(sinFichas((sp) => sp.raw('SELECT count(*) FROM kepler_ods.kdud'))).rejects.toThrow(/kdud/);
    expect(await sinFichas((sp) => mias(sp))).toEqual(antes);
    expect(antes.length).toBe(5);
    expect((await trx.raw(`SELECT to_regclass('kepler_ods.kdud') IS NOT NULL AS hay`)).rows[0].hay).toBe(true);
  });

  it('NEGATIVA: con la sesión de otro tenant, la política de la tabla no deja ver ninguno', async () => {
    await trx.transaction(async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
      expect(await mias(sp)).toEqual([]);
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      expect((await mias(sp)).length).toBe(5); // el control
    });
  });
});
