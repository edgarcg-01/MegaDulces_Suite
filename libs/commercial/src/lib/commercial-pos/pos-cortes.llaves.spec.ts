import { Permission, PERMISSIONS_KEY, ANY_PERMISSIONS_KEY } from '@megadulces/platform-core';
import { PosCortesController, PosCortesService } from './pos-cortes.controller';
import { cortesDeCaja, cortesPorCajera } from './pos-cortes';

/**
 * `[PDV.AUT]` AUT.2 R2 — Los cortes de la caja los ve quien supervisa los arqueos (`RECONCILIATION_VER`), nunca la
 * cajera: su corte es ciego. Lo que la consulta hace con la base lo prueba `pos-cortes.it.spec.ts`.
 */
vi.mock('./pos-cortes', () => ({ cortesPorCajera: vi.fn(), cortesDeCaja: vi.fn() }));

const T = '00000000-0000-0000-0000-00000000d01c';

describe('[PDV.AUT] cortes de la caja — llave y lectura', () => {
  it('pide sólo RECONCILIATION_VER, no la llave de la caja', () => {
    const m = PosCortesController.prototype.listar as object;
    expect(Reflect.getMetadata(PERMISSIONS_KEY, m)).toEqual([Permission.RECONCILIATION_VER]);
    expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, m)).toBeUndefined();
  });

  it('lee con el tenant de la sesión y el tope; sin cortes, la edad es desconocida, no fresca', async () => {
    const usados: string[] = [];
    const tk = { run: async (t: string, f: (trx: unknown) => unknown) => { usados.push(t); return f({}); } };
    vi.mocked(cortesPorCajera).mockResolvedValue({ cajeras: [], ultimo_recibido: null });
    vi.mocked(cortesDeCaja).mockResolvedValue({ cortes: [], completos: true });
    const r = await new PosCortesService(tk as never, { requireTenantId: () => T } as never).listar({ desde: '2026-12-15', hasta: '2026-12-15' }, ['04']);
    expect(usados).toEqual([T]);
    expect(vi.mocked(cortesPorCajera).mock.calls[0][2]).toEqual({ desde: '2026-12-15', hasta: '2026-12-15', warehouse_codes: ['04'] });
    expect(vi.mocked(cortesDeCaja).mock.calls[0][3]).toBe(500);
    expect(r.cortes_completos).toBe(true);
    expect(r.freshness.status).toBe('unknown');
  });
});
