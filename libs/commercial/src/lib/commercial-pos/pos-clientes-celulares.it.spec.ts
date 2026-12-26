/**
 * F5 por celular — las huellas contra Postgres real, como `app_runtime`, en una transacción que se revierte. Claves y
 * celulares inventados por corrida; la prueba sólo mira los suyos.
 *
 * Lo esperado, a mano:
 *   clave K con dos altas ligadas (vieja con el celular 1 en el teléfono 1; nueva con el celular 2 en el teléfono 2, y la
 *   clave con retorno de carro) → las dos huellas van al alta NUEVA, que es la que la caja tiene en su lista.
 *   un alta que espera su clave con el celular 3 → su huella va a esa alta.
 *   un alta cancelada con el celular 4 → no se manda.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { celularesDeCaja, clientesDeCaja } from './pos-clientes';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const K = `K${randomBytes(2).toString('hex').toUpperCase()}`;
const cel = () => `35${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const [C1, C2, C3, C4] = [cel(), cel(), cel(), cel()];
const ID = { vieja: randomUUID(), nueva: randomUUID(), espera: randomUUID(), cancelada: randomUUID() };
const MIAS = new Set<string>(Object.values(ID));
const h = (c: string) => createHash('sha256').update(`celular-v1:${c}`, 'utf8').digest('hex');

const suite = baseRealDisponible('las huellas de celular de la caja no corren contra la base', '[PDV.VAL]').medir ? describe : describe.skip;

suite('F5 por celular: huellas contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const ficha = (t: Record<string, string>) => JSON.stringify({ telefono_1: '', telefono_2: '', telefono_3: '', ...t });
  const alta = (o: Record<string, unknown>) => trx('commercial.customer_onboarding_requests').insert({
    tenant_id: M, status: 'ligada', origin: 'manual', branch: '04', person_type: 'moral',
    rfc: 'AAA010101AA1', fiscal_name: 'CLIENTE DE PRUEBA', tax_regime: '601', fiscal_zip: '58000', kepler_sheet: '{}', ...o,
  });

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    await alta({ id: ID.vieja, erp_customer_code: K, kepler_sheet: ficha({ telefono_1: C1 }), linked_at: '2026-12-01T10:00:00-06:00' });
    await alta({ id: ID.nueva, erp_customer_code: `${K}\r`, kepler_sheet: ficha({ telefono_2: `+52 ${C2}` }), linked_at: '2026-12-10T10:00:00-06:00' });
    await alta({ id: ID.espera, status: 'lista_para_kepler', erp_customer_code: null, kepler_sheet: ficha({ telefono_1: C3 }) });
    await alta({ id: ID.cancelada, status: 'cancelada', erp_customer_code: null, kepler_sheet: ficha({ telefono_1: C4 }) });
  }, 120_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('las huellas van al cliente que la caja tiene en su lista, y la cancelada no se manda', async () => {
    const lista = await clientesDeCaja(trx, M);
    const r = (await celularesDeCaja(trx, M, lista)).filter((x) => MIAS.has(x.id));
    expect(r.sort((a, b) => a.huella.localeCompare(b.huella))).toEqual(
      [{ huella: h(C1), id: ID.nueva }, { huella: h(C2), id: ID.nueva }, { huella: h(C3), id: ID.espera }].sort((a, b) => a.huella.localeCompare(b.huella)),
    );
    expect(JSON.stringify(r)).not.toContain(C1);
  });
});
