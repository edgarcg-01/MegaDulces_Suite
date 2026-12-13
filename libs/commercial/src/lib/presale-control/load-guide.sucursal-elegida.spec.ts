/**
 * `[MCP.40.4.7]` La sucursal que elige en «Llevar pedidos» quien reparte para varias (el CEDIS).
 *
 * La regla (Francisco, 2026-12-13): el repartidor lleva los pedidos de todos los vendedores de su sucursal; el del
 * CEDIS elige primero la sucursal a la que da servicio y ve los de ésa; el vendedor que reparte, sólo los suyos.
 * El servidor ya recortaba al repartidor por su alcance y aceptaba `warehouse_codes`; al god, en cambio, le
 * ignoraba la sucursal: el selector habría dicho una y la lista habría traído las de todas.
 *
 * Aquí se prueba qué filtro le llega a la lectura de pedidos. Cómo cruza `readParam` lo pedido con el alcance es
 * de `ScopeService` y se prueba allá.
 */
import { LoadGuideService, type QuienPide } from './load-guide.service';

describe('[MCP.40.4.7] Llevar pedidos: la sucursal elegida', () => {
  function montar() {
    const pedidosParaGuias = vi.fn(async () => []);
    const readParam = vi.fn(async (q: Record<string, unknown> | undefined) => (q?.['warehouse_codes'] ? [String(q['warehouse_codes'])] : ['01', '02']));
    const svc = new LoadGuideService(
      { run: (fn: (trx: unknown) => unknown) => fn({}) } as never,
      { get: () => ({ userId: 'u-1', tenantId: 't-1' }), requireTenantId: () => 't-1' } as never,
      { readParam } as never,
      { pedidosParaGuias } as never,
      {} as never,
    );
    // «Mis guías» no depende de la sucursal elegida: se aparta para mirar sólo la lista para llevar.
    vi.spyOn(svc as unknown as { guias: () => Promise<unknown[]> }, 'guias').mockResolvedValue([]);
    const filtro = () => (pedidosParaGuias.mock.calls.at(-1) as unknown as [unknown, { almacenes: string[] | null; autorId?: string }])[1];
    return { svc, readParam, pedidosParaGuias, filtro };
  }
  const god: QuienPide = { god: true, repartidor: true };
  const repartidor: QuienPide = { god: false, repartidor: true };
  const vendedor: QuienPide = { god: false, repartidor: false };

  it('god que eligió una sucursal: la lista es de ésa', async () => {
    const t = montar();
    await t.svc.campo({ warehouse_codes: '07' }, god);
    expect(t.readParam).toHaveBeenCalledWith({ warehouse_codes: '07' }, 'warehouse', 'field/presale');
    expect(t.filtro().almacenes).toEqual(['07']);
  });

  it('god sin elegir: todas, sin preguntar al alcance (su rol principal podría recortarlo)', async () => {
    const t = montar();
    await t.svc.campo({}, god);
    expect(t.readParam).not.toHaveBeenCalled();
    expect(t.filtro().almacenes).toBeNull();
  });

  it('repartidor: lo elegido pasa por su alcance, con y sin sucursal', async () => {
    const t = montar();
    await t.svc.campo({ warehouse_codes: '02' }, repartidor);
    expect(t.filtro().almacenes).toEqual(['02']);
    await t.svc.campo({}, repartidor);
    expect(t.filtro().almacenes).toEqual(['01', '02']);
  });

  it('vendedor que reparte: sólo lo suyo, aunque mande una sucursal', async () => {
    const t = montar();
    await t.svc.campo({ warehouse_codes: '02' }, vendedor);
    expect(t.readParam).not.toHaveBeenCalled();
    expect(t.filtro()).toMatchObject({ almacenes: null, autorId: 'u-1' });
  });

  it('cargar recorta con la misma sucursal: no se carga un pedido de otra', async () => {
    const t = montar();
    await expect(t.svc.cargar(['00000000-0000-4000-8000-000000000001'], { warehouse_codes: '07' }, god)).rejects.toThrow(/no están disponibles para ti/);
    const [, f] = t.pedidosParaGuias.mock.calls[0] as unknown as [unknown, { almacenes: string[] | null }];
    expect(f.almacenes).toEqual(['07']);
  });
});
