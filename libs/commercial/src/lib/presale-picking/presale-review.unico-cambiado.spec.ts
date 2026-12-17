import type { PresaleReviewFinishRequest } from '@megadulces/contracts';
import { PresaleReviewService } from './presale-review.service';

/**
 * `[MCP.67]` Lo único del pedido faltó y la cajera puso otro producto (o el mismo en otra unidad): se cobra lo puesto. Antes el
 * servidor contestaba «El pedido quedaría vacío» porque contaba los renglones sin mirar el cambio.
 *
 * El doble de pedidos LLEVA LA CUENTA de los renglones y rechaza quedarse sin ninguno, como `ajustarTrasRevision`: así la
 * prueba también cae si se quita el faltante antes de poner el otro.
 */
const PEDIDO = '33333333-3333-3333-3333-333333333333';
const OTRO = '44444444-4444-4444-4444-444444444444';

interface Doble { where: () => Doble; forUpdate: () => Doble; whereIn: () => Doble; first: () => Promise<unknown>; select: () => Promise<unknown[]>; update: (o: Record<string, unknown>) => Promise<number> }

function armar() {
  const guardado: Record<string, unknown>[] = [];
  const pasos: string[] = [];
  let renglones = 1;
  const q: Doble = {
    where: () => q, forUpdate: () => q, whereIn: () => q,
    first: async () => ({ id: 'pk-1', finished_at: '2026-12-16T15:00:00Z', reviewed_at: null, report: null }),
    select: async () => [{ id: OTRO, nombre: 'PALETA NUEVA', sku: '222' }],
    update: async (o) => { guardado.push(o); return 1; },
  };
  const trx = Object.assign(() => q, { fn: { now: () => 'now()' } });
  const orders = {
    agregarSustitutos: async (_t: unknown, _o: string, xs: unknown[]) => { pasos.push('poner'); renglones += xs.length; return xs.map(() => ({ line_id: 'n', product_id: OTRO, line_total: 45 })); },
    ajustarTrasRevision: async (_t: unknown, _o: string, plan: { quitar: string[] }) => {
      pasos.push('quitar');
      if (renglones - plan.quitar.length <= 0) throw new Error('El pedido quedaría sin renglones.');
      renglones -= plan.quitar.length;
      return { total_before: 30, total_after: 45 };
    },
    recalcularTotalEnTrx: async () => 45,
  };
  const svc = new PresaleReviewService(
    { run: async (fn: (t: unknown) => unknown) => fn(trx) } as never, { warehouseIds: async () => ['wh-01'] } as never, orders as never,
    { quien: async () => ({ userId: 'caj-1', nombre: 'Cajera' }), avisarVendedora: () => undefined } as never,
  );
  const interno = svc as unknown as Record<string, unknown>;
  interno['leer'] = async () => [{ id: PEDIDO, code: 'PD-2026-00138', total: 30, warehouse_id: 'wh-01' }];
  interno['vivos'] = async () => [{ line_id: 'l-a', product_id: 'p-a', product_name: 'CHICLE', quantity: 3, qty_unit: 'PAQ', qty_factor: 1 }];
  interno['unidadesDeSustitutos'] = async (_t: unknown, _w: string, xs: unknown[]) => xs.map(() => ({ unit: 'PAQ', factor: 1 }));
  return { svc, pasos, guardado, quedan: () => renglones };
}
const cierre = (substitutes?: Record<string, unknown>[]): PresaleReviewFinishRequest => ({
  lines: [{ key: 'l-a', final: 0, counted: 0, identified_by: 'no_vino', reason: 'no_venia' }],
  ...(substitutes ? { substitutes } : {}),
}) as unknown as PresaleReviewFinishRequest;
const puesto = { for_key: 'l-a', product_id: OTRO, quantity: 3, qty_unit: 'PAQ', qty_factor: 1, identified_by: 'codigo' };

describe('[MCP.67] lo único del pedido faltó y se cambió por otro producto', () => {
  it('⭐ termina la revisión: queda el puesto, sale el que faltó y se cobra lo nuevo', async () => {
    const { svc, pasos, guardado, quedan } = armar();
    const r = await svc.finish(PEDIDO, cierre([puesto]));
    expect(pasos).toEqual(['poner', 'quitar']);
    expect(quedan()).toBe(1);
    expect(r.review).toMatchObject({ total_before: 30, total_after: 45, substitutes: [{ product_id: OTRO, quantity: 3 }] });
    expect(guardado).toHaveLength(1);
  });

  it.each([['sin cambio', undefined], ['con la lista de cambios vacía', []]])('NEGATIVO: %s, sigue siendo un pedido vacío y no se escribe nada', async (_n, s) => {
    const { svc, pasos, guardado } = armar();
    await expect(svc.finish(PEDIDO, cierre(s as Record<string, unknown>[] | undefined))).rejects.toThrow(/quedaría vacío/);
    expect([pasos, guardado]).toEqual([[], []]);
  });

  it.each([['en cantidad 0', { ...puesto, quantity: 0 }], ['sin identificarlo', { ...puesto, identified_by: undefined }]])(
    'NEGATIVO: un cambio %s no abre la puerta', async (_n, s) => {
      const { svc, pasos, guardado } = armar();
      await expect(svc.finish(PEDIDO, cierre([s]))).rejects.toThrow(/en lugar de/);
      expect([pasos, guardado]).toEqual([[], []]);
    });
});
