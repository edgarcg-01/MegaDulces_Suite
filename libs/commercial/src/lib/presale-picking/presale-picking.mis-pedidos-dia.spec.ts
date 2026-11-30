/**
 * `[MCP.37]` «Mis pedidos» de un día: el día viaja a la consulta (`creadoEl`), ANTES del tope de filas.
 * Medido en prod el 2026-11-30: un vendedor con 554 pedidos abiertos veía vacío su día, porque el tope de 500
 * se llenaba con los más viejos y el día se filtraba después. La prueba contra Postgres real del tope vive en
 * `presale-control.creado-el.it.spec.ts`.
 */
import { PresalePickingService } from './presale-picking.service';

const T = '00000000-0000-0000-0000-00000000d01c';
const YO = '00000000-0000-0000-0000-0000000a0037';

function armar() {
  // Una cadena de knex que acepta cualquier método y se resuelve vacía (la de «reportes sin ver»).
  const cadena = (): unknown => {
    const q: Record<string, unknown> = {};
    for (const k of ['join', 'leftJoin', 'where', 'whereIn', 'whereNull', 'whereNotNull', 'distinct', 'select', 'orderBy']) q[k] = () => q;
    q['then'] = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve([]).then(ok, ko);
    return q;
  };
  const trx = Object.assign(() => cadena(), { raw: (sql: string) => sql });
  const tk = { run: async <R>(fn: (t: unknown) => Promise<R>) => fn(trx) };
  const tenantCtx = { get: () => ({ tenantId: T, userId: YO }), requireTenantId: () => T };
  const presale = { pedidosParaGuias: vi.fn(async () => []) };
  const svc = new PresalePickingService(tk as never, tenantCtx as never, {} as never, {} as never, presale as never, {} as never, {} as never);
  return { svc, presale };
}

describe('[MCP.37] Mis pedidos de un día: el día filtra en la consulta, antes del tope', () => {
  it('⭐ con día, lo pide a la consulta como `creadoEl` y sólo los del autor', async () => {
    const { svc, presale } = armar();
    await svc.sellerStatus('2026-11-28');
    expect(presale.pedidosParaGuias).toHaveBeenCalledTimes(1);
    expect((presale.pedidosParaGuias.mock.calls[0] as unknown[])[1]).toEqual({ almacenes: null, autorId: YO, creadoEl: '2026-11-28' });
  });

  it('sin día (apps de antes), no inventa uno: la consulta va sin `creadoEl`', async () => {
    const { svc, presale } = armar();
    await svc.sellerStatus(undefined);
    expect((presale.pedidosParaGuias.mock.calls[0] as unknown[])[1]).toEqual({ almacenes: null, autorId: YO });
  });

  it('NEGATIVA: un día mal escrito o futuro no llega a la consulta', async () => {
    const { svc, presale } = armar();
    await expect(svc.sellerStatus('28/11/2026')).rejects.toThrow('AAAA-MM-DD');
    await expect(svc.sellerStatus('2999-01-01')).rejects.toThrow('todavía no llega');
    expect(presale.pedidosParaGuias).not.toHaveBeenCalled();
  });
});
