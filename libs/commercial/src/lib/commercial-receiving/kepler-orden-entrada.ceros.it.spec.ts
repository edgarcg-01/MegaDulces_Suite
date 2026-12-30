/**
 * `[PQ.112.6]` El escritor de la orden de entrada contra las tablas `md.*` de Kepler en un Postgres REAL, con un vale que
 * trae renglones en cero. El testigo es Kepler: en la 01, 41 vales de octubre a diciembre de 2026 traen 50 renglones en
 * cero; sus órdenes no traen ninguno y numeran los demás de corrido (vale 0001296: el renglón 5 es el 4 de la orden).
 *
 * Lo que un doble no ve: que el `INSERT … SELECT` renumere, que el kardex se ligue al renglón de la orden y que el costo
 * del producto en cero no quede vacío (`importe / cantidad`).
 *
 * `TP_IT_DB` LOCAL y todo dentro de una transacción que se deshace; las tablas `md` se arman ahí con la forma del ODS (en la
 * base de prueba `md` son vistas). Sin la variable se SALTA y lo dice. El Kepler vivo no se toca.
 */
import { Client } from 'pg';
import type { ConsultaKepler } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { escribirOrdenEntrada } from './kepler-orden-entrada';

const { medir, URL } = baseRealDisponible('el escritor de la orden de entrada con renglones en cero no se ejerce', '[PQ.112.6]');
const PROD_SYSTEM_ID = '7688376744939610156';
const suite = medir ? describe : describe.skip;
const SUC = '88';
const VALE = '9000296';
const FECHA = '2026-12-29';

suite('[PQ.112.6] La orden de entrada de un vale con renglones en cero', { timeout: 60_000 }, () => {
  let c: Client;
  const filas = async (sql: string): Promise<Record<string, unknown>[]> => (await c.query(sql)).rows;
  const escribir = (recibido: Array<{ renglon: number; cantidad: number }>) =>
    escribirOrdenEntrada(c as unknown as ConsultaKepler, { sucursal: SUC, serie: 1, folio: VALE }, recibido);

  beforeAll(async () => {
    c = new Client({ connectionString: URL });
    await c.connect();
    if ((await c.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    await c.query('BEGIN');
    if ((await c.query(`SELECT to_regnamespace('md') IS NOT NULL AS ok`)).rows[0].ok) await c.query('ALTER SCHEMA md RENAME TO md_pq1126ceros');
    await c.query('CREATE SCHEMA md');
    for (const t of ['kdm1', 'kdm2', 'kdij', 'kdil', 'kdik', 'sqliov']) {
      await c.query(`CREATE TABLE md.${t} (LIKE kepler_ods.${t})`);
      await c.query(`ALTER TABLE md.${t} ALTER COLUMN sucursal DROP NOT NULL`);
    }
    await c.query(`INSERT INTO md.sqliov (c1, c2, c3, c4) VALUES ('KFXA4001.${SUC}', 0, 0, '1151')`);
    await c.query(`INSERT INTO md.kdm1 (c1,c2,c3,c4,c5,c6,c9,c16,c42,c43) VALUES ('${SUC}','X','A',37,1,'${VALE}','${FECHA}',300,300,'N')`);
    // Un cero en medio (B, con producto) y otro al final sin producto, como los del vale 0001296.
    for (const [c7, sku, cantidad, importe] of [[1, 'A', 16, 160], [2, 'B', 0, 0], [3, 'C', 7, 140], [4, '', 0, 0]] as const) {
      await c.query(
        `INSERT INTO md.kdm2 (c1,c2,c3,c4,c5,c6,c7,c8,c9,c11,c13,c24,c26,c29) VALUES ('${SUC}','X','A',37,1,'${VALE}',$1,$2,$3,$4,$5,$6,$7,1)`,
        [c7, sku, cantidad, sku ? 'PZA' : '', importe, cantidad, importe]);
    }
    for (const sku of ['A', 'B', 'C']) {
      await c.query(`INSERT INTO md.kdil (c1,c2,c3,c4,c6,c7,c8,c9) VALUES ('${SUC}',1,'${sku}',100,'${FECHA}','${FECHA}',0,0)`);
      await c.query(`INSERT INTO md.kdik (c1,c2,c5,c8,c14,c16) VALUES ('${SUC}','${sku}',0,0,'${FECHA}',9)`);
    }
  }, 60_000);
  beforeEach(async () => { await c.query('SAVEPOINT caso'); });
  afterEach(async () => { await c.query('ROLLBACK TO SAVEPOINT caso'); });
  afterAll(async () => { await c?.query('ROLLBACK').catch(() => undefined); await c?.end(); });

  it('escribe sólo lo que trae cantidad, numerado de corrido y ligado al renglón del vale', async () => {
    expect(await escribir([{ renglon: 1, cantidad: 16 }, { renglon: 3, cantidad: 7 }])).toMatchObject({ ok: true, folio: '0001151', yaExistia: false });
    const orden = await filas(`SELECT c7::int, btrim(c8) AS c8, c9::float8, c23::int FROM md.kdm2 WHERE c4 = 40 ORDER BY c7`);
    expect(orden).toEqual([{ c7: 1, c8: 'A', c9: 16, c23: 1 }, { c7: 2, c8: 'C', c9: 7, c23: 3 }]);
    const kardex = await filas(`SELECT btrim(c3) AS c3, c9::int, c11::float8 FROM md.kdij WHERE c6 = 40 ORDER BY c9`);
    expect(kardex).toEqual([{ c3: 'A', c9: 1, c11: 16 }, { c3: 'C', c9: 2, c11: 7 }]);
  });

  it('el producto en cero no cambia ni su existencia ni su último costo; el vale queda saldado con todos sus renglones', async () => {
    await escribir([{ renglon: 1, cantidad: 16 }, { renglon: 3, cantidad: 7 }]);
    expect(await filas(`SELECT btrim(c2) AS sku, c16::float8 AS costo FROM md.kdik ORDER BY 1`))
      .toEqual([{ sku: 'A', costo: 10 }, { sku: 'B', costo: 9 }, { sku: 'C', costo: 20 }]);
    expect(await filas(`SELECT btrim(c3) AS sku, c8::float8 AS entro FROM md.kdil ORDER BY 1`))
      .toEqual([{ sku: 'A', entro: 16 }, { sku: 'B', entro: 0 }, { sku: 'C', entro: 7 }]);
    expect(await filas(`SELECT btrim(c43) AS estado FROM md.kdm1 WHERE c4 = 37`)).toEqual([{ estado: 'F' }]);
    expect((await filas(`SELECT c24::float8 AS pendiente FROM md.kdm2 WHERE c4 = 37`)).map((x) => x['pendiente'])).toEqual([0, 0, 0, 0]);
  });

  it('si sí llegó algo del producto en cero, no se escribe: lo recibido no es lo del vale', async () => {
    const r = await escribir([{ renglon: 1, cantidad: 16 }, { renglon: 2, cantidad: 5 }, { renglon: 3, cantidad: 7 }]);
    expect(r).toMatchObject({ ok: false, reintentable: false });
    if (!r.ok) expect(r.motivo).toContain('B: el vale trae 0 PZA y se recibieron 5');
    expect(await filas(`SELECT 1 FROM md.kdm2 WHERE c4 = 40`)).toHaveLength(0);
  });
});
