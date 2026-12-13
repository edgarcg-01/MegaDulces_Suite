import { TenantCacheService } from './tenant-cache.service';

/**
 * `[CPAG.3]` `set` guarda un valor ya calculado (recalcular a pedido o por detrás) con las mismas garantías que
 * `getOrSet`: la llave prefijada por tenant y nunca deja colgado ni tumba a quien lo llama.
 */
const nunca = () => new Promise<never>(() => undefined);
function cache(set: () => Promise<unknown> = async () => undefined) {
  return { get: vi.fn(async () => undefined), set: vi.fn(set), del: vi.fn(async () => undefined) };
}
const servicio = (c: ReturnType<typeof cache>, tenantId?: string) =>
  new TenantCacheService(c as never, (tenantId ? { get: () => ({ tenantId }) } : undefined) as never);

describe('[CPAG.3] TenantCacheService.set', () => {
  it('⭐ guarda con su TTL y la llave del tenant del contexto (control: sin contexto, la de no-tenant)', async () => {
    const c = cache();
    await servicio(c, 'T1').set('cpag:x', 60_000, { a: 1 });
    expect(c.set).toHaveBeenCalledWith('t:T1:cpag:x', { a: 1 }, 60_000);
    const sin = cache();
    await servicio(sin).set('cpag:x', 60_000, 1);
    expect(sin.set).toHaveBeenCalledWith('t:no-tenant:cpag:x', 1, 60_000);
  });

  it('⛔ Redis TRABADO: vuelve dentro del tope, sin lanzar', async () => {
    const t0 = Date.now();
    await expect(servicio(cache(nunca)).set('k', 60_000, 1)).resolves.toBeUndefined();
    expect(Date.now() - t0).toBeLessThan(TenantCacheService.TOPE_MS * 3);
  });

  it('⛔ Redis que FALLA: no lanza', async () => {
    await expect(servicio(cache(async () => { throw new Error('ECONNREFUSED'); })).set('k', 60_000, 1)).resolves.toBeUndefined();
  });
});
