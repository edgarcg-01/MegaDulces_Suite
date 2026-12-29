import { ANY_PERMISSIONS_KEY, PERMISSIONS_KEY, Permission } from '@megadulces/platform-core';
import { diasDeRuta, embarquesPorRecibir, equipoDeRuta } from './pos-ruta';
import { PosRutaController, PosRutaService } from './pos-ruta.controller';

/** `[RD.CAJA.6]` `[RD.CAJA.8]` Quién lee cada cosa de la caja de ruta, y que el alcance se mira antes de leer. */
vi.mock('./pos-ruta', () => ({ rutasDeSucursal: vi.fn(), equipoDeRuta: vi.fn(), embarquesPorRecibir: vi.fn(), diasDeRuta: vi.fn() }));
const T = '00000000-0000-0000-0000-00000000d01c';
const servicio = (puede: boolean) => new PosRutaService(
  { run: async (_t: string, f: (trx: unknown) => unknown) => f({}) } as never, { requireTenantId: () => T } as never,
  { assertCanRead: async () => { if (!puede) throw new Error('fuera de tu alcance'); } } as never);
beforeEach(() => vi.clearAllMocks());

describe('[RD.CAJA] caja de ruta — llaves y alcance', () => {
  it('cada lectura con su llave; el día lleva la diferencia del corte, así que no la abre la llave de quien vende', () => {
    const p = PosRutaController.prototype as unknown as Record<string, object>;
    expect(['rutas', 'embarques', 'dias'].map((k) => Reflect.getMetadata(PERMISSIONS_KEY, p[k]))).toEqual([[Permission.STORE_POS_CAJA_REGISTRAR], [Permission.STORE_POS_LIBRO_SUBIR], [Permission.RECONCILIATION_VER]]);
    for (const k of ['rutas', 'embarques', 'dias']) expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, p[k])).toBeUndefined();
  });
  it('el embarque de otra sucursal no se lee', async () => {
    vi.mocked(equipoDeRuta).mockResolvedValue({ warehouse_code: '06', ruta: '501' });
    await expect(servicio(false).embarques('x')).rejects.toThrow('alcance'); expect(embarquesPorRecibir).not.toHaveBeenCalled();
  });
  it('una fecha que no existe se rechaza antes de tocar la base', async () => {
    for (const f of ['2026-02-30', '30/12/2026', 'x', ['2026-12-30', '2026-12-31']]) await expect(servicio(true).dias(f, null)).rejects.toThrow('AAAA-MM-DD');
    expect(diasDeRuta).not.toHaveBeenCalled(); vi.mocked(diasDeRuta).mockResolvedValue([]); expect((await servicio(true).dias('2026-12-30', ['01'])).fecha).toBe('2026-12-30');
  });
});
