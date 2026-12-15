import { NotFoundException } from '@nestjs/common';
import { Permission, PERMISSIONS_KEY, ANY_PERMISSIONS_KEY } from '@megadulces/platform-core';
import { PosLimitesController, PosLimitesService } from './pos-limites.controller';
import { sucursalDeCaja } from './pos-libro';
import { limiteVigente } from './pos-limites';

/**
 * `[PDV.AUT]` AUT.3 R1 — El límite de gaveta lo baja la caja con las llaves que ya leen el estado de una caja. Antes de
 * leer se verifica el alcance sobre la sucursal del EQUIPO registrado. Lo que la consulta hace con la base lo prueba
 * `pos-limites.it.spec.ts`.
 */
vi.mock('./pos-libro', () => ({ sucursalDeCaja: vi.fn() }));
vi.mock('./pos-limites', () => ({ limiteVigente: vi.fn() }));

const T = '00000000-0000-0000-0000-00000000d01c';
const CAJA = '7b0e4a52-1c3d-4e5f-8a9b-0c1d2e3f4a5b';

function servicio() {
  const usados: string[] = [];
  const alcance: Array<[string, string]> = [];
  const tk = { run: async (t: string, f: (trx: unknown) => unknown) => { usados.push(t); return f({}); } };
  const scope = { assertCanRead: async (dim: string, v: string) => { alcance.push([dim, v]); } };
  const s = new PosLimitesService(tk as never, { requireTenantId: () => T } as never, scope as never);
  return { s, usados, alcance };
}

describe('[PDV.AUT] límite de gaveta — llave y lectura', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lo lee quien opera la caja o quien la registra, no una llave nueva', () => {
    const m = PosLimitesController.prototype.vigente as object;
    expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, m)).toEqual([Permission.STORE_POS_LIBRO_SUBIR, Permission.STORE_POS_CAJA_REGISTRAR]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, m)).toBeUndefined();
  });

  it('el alcance se verifica sobre la sucursal del equipo, con el tenant de la sesión, antes de leer la regla', async () => {
    const { s, usados, alcance } = servicio();
    vi.mocked(sucursalDeCaja).mockResolvedValue('04');
    vi.mocked(limiteVigente).mockResolvedValue({ warehouse_code: '04', limite: null });
    const r = await s.vigente(CAJA);
    expect(alcance).toEqual([['warehouse', '04']]);
    expect(usados).toEqual([T, T]);
    expect(vi.mocked(limiteVigente).mock.calls[0][2]).toBe(CAJA);
    expect(vi.mocked(limiteVigente).mock.calls[0][3]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r).toMatchObject({ device_id: CAJA, warehouse_code: '04', limite: null });
  });

  it('NEGATIVA: una caja no registrada da 404 y no se lee ninguna regla', async () => {
    const { s, alcance } = servicio();
    vi.mocked(sucursalDeCaja).mockResolvedValue(null);
    await expect(s.vigente(CAJA)).rejects.toBeInstanceOf(NotFoundException);
    expect(alcance).toEqual([]);
    expect(limiteVigente).not.toHaveBeenCalled();
  });
});
