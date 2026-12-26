/**
 * `[MCP.75.1]` D10 (Edgar, 2026-12-18): el renglón de un legado sin sku (el «fantasma» que el vendedor vio en su catálogo)
 * se cobra con el sku de su gemelo, la misma regla (VEX.3) con la que el catálogo y el motor del pedido le pusieron precio.
 * Antes la vista previa decía «sin clave de producto en Kepler» y frenaba el pedido entero (PD-2026-04341).
 *
 * Corre `reunir()` de verdad, con la base simulada por el texto de cada consulta; la regla del gemelo en SQL la ejerce
 * `ticket-kepler.gemelo.it.spec.ts` contra Postgres.
 */
import type { Knex } from 'knex';

import { TicketKeplerService } from './ticket-kepler.service';

type Renglon = { id: string; product_id: string | null; sku: string | null; descripcion: string; cantidad: number; presentacion: string | null; factor: number | null; importe: number };
type Reunir = (trx: Knex.Transaction, orderId: string, query: Record<string, unknown>) => Promise<{ lineas: Array<{ id: string; sku: string }> }>;

const renglon = (id: string, productId: string | null, sku: string | null): Renglon =>
  ({ id, product_id: productId, sku, descripcion: `PRODUCTO ${id}`, cantidad: 1, presentacion: 'PZA', factor: 1, importe: 10 });

function armar(renglones: Renglon[], gemelos: Record<string, string>) {
  const preguntas: string[][] = [];
  const trx = {
    raw: async (sql: string, b: unknown[] = []) => {
      if (sql.includes('FROM commercial.order_lines')) return { rows: renglones.map((r) => ({ ...r })) };
      if (sql.includes('COALESCE(p.sku, tw.sku)')) {
        const ids = b[0] as string[];
        preguntas.push(ids);
        return { rows: ids.filter((id) => gemelos[id]).map((id) => ({ id, sku: gemelos[id] })) };
      }
      if (sql.includes('kepler_push_switch')) return { rows: [] };
      if (sql.includes('order_kepler_documents')) return { rows: [{ n: 0 }] };
      return { rows: [{}] };
    },
  };
  const mesa = { pedidoParaCobrar: async () => ({ fila: { id: 'o-1', code: 'PD-2026-00001', branch: '03' }, bloqueo: null, ligado: null }) };
  const svc = new TicketKeplerService({} as never, { requireTenantId: () => 't-1' } as never, mesa as never, {} as never);
  const reunir = (svc as unknown as { reunir: Reunir }).reunir.bind(svc);
  return { reunir: () => reunir(trx as never, 'o-1', {}), preguntas };
}

describe('[MCP.75.1] el renglón del fantasma se cobra con el sku de su gemelo', () => {
  it('⭐ el fantasma toma el sku de su gemelo; el que ya trae sku no cambia y no se pregunta por él', async () => {
    const { reunir, preguntas } = armar([renglon('l1', 'p-bueno', '59412'), renglon('l2', 'p-fantasma', null)], { 'p-fantasma': '59412' });
    const { lineas } = await reunir();
    expect(lineas.map((l) => [l.id, l.sku])).toEqual([['l1', '59412'], ['l2', '59412']]);
    expect(preguntas).toEqual([['p-fantasma']]);
  });

  it('NEGATIVO: sin gemelo sigue sin clave (la vista previa lo nombra y no se cobra)', async () => {
    const { reunir } = armar([renglon('l1', 'p-huerfano', null)], {});
    expect((await reunir()).lineas[0].sku).toBe('');
  });

  it('un sku con espacios cuenta como sku: no se cambia por el del gemelo', async () => {
    const { reunir, preguntas } = armar([renglon('l1', 'p-1', ' 00278 ')], { 'p-1': '99999' });
    expect((await reunir()).lineas[0].sku).toBe('00278');
    expect(preguntas).toHaveLength(0);
  });

  it('un renglón sin producto (borrado) no se pregunta y queda sin clave', async () => {
    const { reunir, preguntas } = armar([renglon('l1', null, null)], {});
    expect((await reunir()).lineas[0].sku).toBe('');
    expect(preguntas).toHaveLength(0);
  });
});
