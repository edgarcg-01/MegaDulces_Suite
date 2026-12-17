/**
 * `[MCP.68]` D-68.1/D-68.2 contra Postgres real (`TP_IT_DB` LOCAL, transacción revertida): la consulta de la vista previa lee
 * `kdik.c16` y deja pasar lo que está en 0 con costo de última entrada, también si esa entrada vale 0; sin ella, sigue frenando.
 */
import { Client, type PoolClient } from 'pg';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

import { KeplerTicketPreventaSinkAdapter } from './kepler-ticket-preventa-sink.adapter';

const { medir, URL } = baseRealDisponible('la consulta del costo con la última entrada no corre', '[MCP.68]');
const PROD_SYSTEM_ID = '7688376744939610156';
const suite = medir ? describe : describe.skip;

/** Sólo abre `sinCosto`: la consulta es la del adaptador, sin copiarla. */
class Lector extends KeplerTicketPreventaSinkAdapter {
  leer(c: Client, skus: string[]) { return this.sinCosto(c as unknown as PoolClient, '05', skus); }
}

suite('[MCP.68] existencia 0 con costo de última entrada (Postgres real, transacción revertida)', () => {
  let c: Client;
  beforeAll(async () => {
    c = new Client({ connectionString: URL });
    await c.connect();
    if ((await c.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    await c.query('BEGIN');
    if ((await c.query(`SELECT to_regnamespace('md') IS NOT NULL AS ok`)).rows[0].ok) await c.query('ALTER SCHEMA md RENAME TO md_mcp68c16');
    await c.query('CREATE SCHEMA md');
    await c.query('CREATE TABLE md.kdik (c1 text, c2 char(10), c4 numeric, c5 numeric, c6 numeric, c7 numeric, c8 numeric, c9 numeric, c16 numeric)');
    // Todos en existencia 0 (10 entran, 10 salen). 500: última entrada $2.75 · 600: en 0 · 700: sin dato · 800: negativa.
    await c.query(`INSERT INTO md.kdik VALUES ('05','500',0,10,10,0,100,100,2.75), ('05','600',0,10,10,0,100,100,0),
      ('05','700',0,10,10,0,100,100,NULL), ('05','800',0,10,10,0,100,100,-1)`);
  });
  afterAll(async () => { await c?.query('ROLLBACK').catch(() => undefined); await c?.end(); });

  it('⭐ con última entrada (aunque valga 0) no frena; sin ella o imposible, sí, con el mismo motivo de antes', async () => {
    const r = await new Lector().leer(c, ['500', '600', '700', '800']);
    expect(r.map((x) => x.sku).sort()).toEqual(['700', '800']);
    for (const x of r) expect(x.motivo).toBe(`${x.sku}: sin existencia en Kepler (0) no se sabe a qué costo sale`);
  });
});
