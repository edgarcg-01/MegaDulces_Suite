/**
 * `[MCP.68]` La vista previa de «Cobrar en Kepler» dice ANTES de confirmar qué producto haría rechazar el ticket por su costo.
 * Antes decía «Listo para cobrar» y el rechazo salía después. La consulta corre contra Postgres (`TP_IT_DB` LOCAL, transacción
 * revertida); lo que hace el servicio con ella, sin base.
 */
import { Client, type PoolClient } from 'pg';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

import { KeplerTicketPreventaSinkAdapter } from './kepler-ticket-preventa-sink.adapter';
import { TicketKeplerService } from './ticket-kepler.service';

const { medir, URL } = baseRealDisponible('la consulta del costo para la vista previa no corre', '[MCP.68]');
const PROD_SYSTEM_ID = '7688376744939610156';
const suite = medir ? describe : describe.skip;

describe('[MCP.68] la vista previa adelanta el rechazo por costo', () => {
  const armar = (motivos: string[], sinCosto: () => Promise<{ sku: string; motivo: string }[]>) => {
    const preguntas: string[][] = [];
    const svc = new TicketKeplerService({ run: async (fn: (t: unknown) => unknown) => fn({}) } as never, {} as never, {} as never,
      { productosSinCosto: async (_s: string, skus: string[]) => { preguntas.push(skus); return sinCosto(); } } as never);
    const interno = svc as unknown as Record<string, unknown>;
    interno['reunir'] = async () => ({
      fila: { id: 'o-1', code: 'PD-2026-00138' }, sucursal: '01', caja: 4, ligado: null,
      lineas: [{ id: 'l1', sku: '91100', descripcion: 'PAPA', cantidad: 2, presentacion: 'PZA', factor: 1, importe: 20 }],
    });
    interno['evaluar'] = async () => ({ motivos: [...motivos], apertura: null, marcaEnKepler: null, ajenos: [] });
    return { svc, preguntas };
  };
  const enCero = async () => [{ sku: '91100', motivo: '91100: sin existencia en Kepler (0) no se sabe a qué costo sale' }];

  it('⭐ un producto en 0: no dice «listo», lo nombra y dice qué hacer', async () => {
    const v = await armar([], enCero).svc.vistaPrevia('o-1', {});
    expect(v.can_write).toBe(false);
    expect(v.reasons).toEqual(['«PAPA» 91100: sin existencia en Kepler (0) no se sabe a qué costo sale. Cobra este pedido en Kepler y lígalo en Pedidos › Preventa']);
  });

  it('NEGATIVO: con costo, sigue lista', async () => {
    expect(await armar([], async () => []).svc.vistaPrevia('o-1', {})).toMatchObject({ can_write: true, reasons: [] });
  });

  it('si el costo no se puede leer no frena: el escritor lo revisa antes de guardar', async () => {
    expect(await armar([], async () => { throw new Error('sin conexión'); }).svc.vistaPrevia('o-1', {})).toMatchObject({ can_write: true, reasons: [] });
  });

  it('con otro motivo ya dicho (sucursal apagada, ya cobrado) no se lee de más', async () => {
    const { svc, preguntas } = armar(['apagada'], enCero);
    expect((await svc.vistaPrevia('o-1', {})).reasons).toEqual(['apagada']);
    expect(preguntas).toHaveLength(0);
  });
});

/** Sólo abre `sinCosto`: la consulta es la del adaptador, sin copiarla. */
class Lector extends KeplerTicketPreventaSinkAdapter {
  leer(c: Client, skus: string[]) { return this.sinCosto(c as unknown as PoolClient, '05', skus); }
}

suite('[MCP.68] qué productos no traen costo (Postgres real, transacción revertida)', () => {
  let c: Client;
  beforeAll(async () => {
    c = new Client({ connectionString: URL });
    await c.connect();
    if ((await c.query('SELECT system_identifier::text AS id FROM pg_control_system()')).rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    await c.query('BEGIN');
    if ((await c.query(`SELECT to_regnamespace('md') IS NOT NULL AS ok`)).rows[0].ok) await c.query('ALTER SCHEMA md RENAME TO md_mcp68it');
    await c.query('CREATE SCHEMA md');
    // [MCP.68] D-68.1: `c16` (costo de la última entrada) existe en el kdik de Kepler y la consulta ya la lee; aquí va vacía,
    // así que lo que esta prueba comprueba no cambia (el 0 sin última entrada sigue frenando).
    await c.query('CREATE TABLE md.kdik (c1 text, c2 char(10), c4 numeric, c5 numeric, c6 numeric, c7 numeric, c8 numeric, c9 numeric, c16 numeric)');
    // sucursal, sku, inicial, entradas, salidas, y sus valores
    await c.query(`INSERT INTO md.kdik VALUES ('05','100',0,10,4,0,100,40), ('05','200',0,10,10,0,100,100), ('05','300',0,10,12,0,100,120),
      ('05','400',0,10,12,0,100,90), ('01','100',0,5,5,0,50,50)`);
  });
  afterAll(async () => { await c?.query('ROLLBACK').catch(() => undefined); await c?.end(); });

  it('⭐ sólo el que está en 0 y el de costo imposible; con existencia, o negativa con costo, no frena; y mira SU sucursal', async () => {
    const r = await new Lector().leer(c, ['100', '200', '300', '400', '100']);
    expect(r.map((x) => x.sku).sort()).toEqual(['200', '400']);
    expect(r.find((x) => x.sku === '200')?.motivo).toBe('200: sin existencia en Kepler (0) no se sabe a qué costo sale');
    expect(r.find((x) => x.sku === '400')?.motivo).toMatch(/400: el costo promedio de Kepler es «-5/);
  });
});
