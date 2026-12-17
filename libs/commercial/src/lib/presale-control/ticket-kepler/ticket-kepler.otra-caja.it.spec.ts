/**
 * `[MCP.64.1]` D-64.6: el ticket de la ruta tecleado a mano en OTRA caja también frena «Cobrar en Kepler» (en la 05, 2 de 92).
 * La consulta real del adaptador contra Postgres, con una `md.kdm1` propia dentro de una transacción que se revierte.
 * Sólo con `TP_IT_DB` LOCAL que no sea prod; sin base se salta y lo dice.
 */
import { Client, type PoolClient } from 'pg';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

import { KeplerTicketPreventaSinkAdapter } from './kepler-ticket-preventa-sink.adapter';
import { motivoTicketAMano, type TicketAMano } from './ticket-kepler.compuerta';

const { medir, URL } = baseRealDisponible('la búsqueda del ticket a mano en otra caja no corre', '[MCP.64.1]');
const PROD_SYSTEM_ID = '7688376744939610156';
const suite = medir ? describe : describe.skip;

/** Sólo abre `ticketsAMano`: la consulta es la del escritor, sin copiarla. */
class Lector extends KeplerTicketPreventaSinkAdapter {
  leer(c: Client, sucursal: string, caja: number): Promise<TicketAMano[]> {
    return this.ticketsAMano(c as unknown as PoolClient, sucursal, caja, '10449', '2026-12-13');
  }
}

describe('[MCP.64.1] el aviso dice en qué caja está el ticket', () => {
  it('de otra caja: la nombra y no afirma que está en la de la ruta', () => {
    const m = motivoTicketAMano([{ folioDigital: '05UD1005-0000009', fecha: '2026-12-16', total: 50, otraCaja: 5 }]) ?? '';
    expect(m).toContain('05UD1005-0000009 del 2026-12-16 por $50.00 (caja 5)');
    expect(m).toContain('en la sucursal, capturado a mano');
    expect(m).not.toContain('en la caja de la ruta');
  });
});

suite('[MCP.64.1] tickets a mano en todas las cajas (Postgres real, transacción revertida)', () => {
  let c: Client;
  const fila = (suc: string, caja: number, folio: string, vendedor: string | null, mas: { cliente?: string; fecha?: string; marca?: string; estado?: string } = {}) =>
    c.query(`INSERT INTO md.kdm1 VALUES ($1, 'U', 'D', 10, $2, $3, $4::date, $5, $6, 50, $7, $8)`,
      [suc, caja, folio, mas.fecha ?? '2026-12-16', mas.cliente ?? '10449', vendedor, mas.marca ?? null, mas.estado ?? 'N']);

  beforeAll(async () => {
    c = new Client({ connectionString: URL });
    await c.connect();
    if ((await c.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    await c.query('BEGIN');
    if ((await c.query(`SELECT to_regnamespace('md') IS NOT NULL AS ok`)).rows[0].ok) await c.query('ALTER SCHEMA md RENAME TO md_mcp641it');
    await c.query('CREATE SCHEMA md');
    // Con relleno de espacios, como Kepler.
    await c.query(`CREATE TABLE md.kdm1 (c1 text, c2 text, c3 text, c4 numeric, c5 numeric, c6 text, c9 timestamp, c10 char(10), c12 char(10),
      c16 numeric, c24 char(30), c43 char(2))`);
    for (const suc of ['01', '05']) {
      await fila(suc, suc === '01' ? 4 : 2, '0000001', null);               // la caja de la ruta: cuenta sin ver el vendedor
      await fila(suc, 5, '0000009', '3V001');                               // la ruta, tecleada en otra caja
      await fila(suc, 5, '0000010', '20005');                               // mostrador del mismo cliente
      await fila(suc, 5, '0000011', null);                                  // mostrador sin vendedor
      await fila(suc, 5, '0000012', '3V001', { cliente: '20001' });         // otro cliente
      await fila(suc, 5, '0000013', '3V001', { fecha: '2026-12-10' });      // de antes de la revisión
      await fila(suc, 5, '0000014', '3V001', { marca: 'PD-2026-94101' });   // lo escribió la Suite
      await fila(suc, 5, '0000015', '3V001', { estado: 'C' });              // cancelado
    }
  });
  afterAll(async () => { await c?.query('ROLLBACK').catch(() => undefined); await c?.end(); });

  it('⭐ la 05 encuentra el de la ruta en otra caja, con SU folio, y no frena por el mostrador', async () => {
    expect(await new Lector().leer(c, '05', 2)).toEqual([
      { folioDigital: '05UD1005-0000009', fecha: '2026-12-16', total: 50, otraCaja: 5 },
      { folioDigital: '05UD1002-0000001', fecha: '2026-12-16', total: 50 },
    ]);
  });

  it('NEGATIVO: la 01 no cambia, sólo mira su caja', async () => {
    expect(await new Lector().leer(c, '01', 4)).toEqual([{ folioDigital: '01UD1004-0000001', fecha: '2026-12-16', total: 50 }]);
  });
});
