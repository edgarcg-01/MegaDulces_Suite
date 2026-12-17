import 'reflect-metadata';

/**
 * `[CAU.1.8]` El latido del registro sin clic dice dónde corrió. La pasada sólo vive en el worker (el oyente no se
 * monta en la api); sin `host`, `latirCron` escribía «api» y el tablero de latidos contaba otra cosa de lo que pasa.
 */
const { latirCron } = vi.hoisted(() => ({ latirCron: vi.fn(async () => undefined) }));
vi.mock('@megadulces/platform-core', async (orig) => ({ ...(await orig<Record<string, unknown>>()), latirCron }));

import { CobrosClientesSinClicAvisoService } from './cobros-clientes-sin-clic.aviso.service';

describe('[CAU.1.8] latido del registro sin clic', () => {
  it('se declara del worker', async () => {
    const knex = Object.assign(() => ({ where: () => ({ pluck: async () => ['t1'] }) }), {});
    const tenantCtx = { run: (_c: unknown, fn: () => unknown) => fn() };
    const cobros = { pasadaSinClic: async () => ({ apagado: false, candidatos: 0, cuenta: {} }) };
    const svc = new CobrosClientesSinClicAvisoService(knex as never, tenantCtx as never, cobros as never, {} as never);
    await svc.correr();
    expect(latirCron).toHaveBeenCalledTimes(1);
    expect(latirCron).toHaveBeenCalledWith(knex, expect.objectContaining({ jobKey: 'cobros_clientes_sin_clic', tenantId: 't1', host: 'worker' }));
  });
});
