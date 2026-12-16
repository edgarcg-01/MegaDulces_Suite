import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Permission, PERMISSIONS_KEY, ANY_PERMISSIONS_KEY } from '@megadulces/platform-core';
import { PosLimitesController, PosLimitesService } from './pos-limites.controller';
import { fijarLimite, quitarLimite, reglasDeSucursales, sucursalDeRegla } from './pos-limites';

/**
 * `[PDV.AUT]` AUT.3 R2 — Fijar, quitar y ver las reglas del límite de gaveta piden la llave de quien supervisa (DL2), y
 * el alcance se verifica sobre la sucursal ANTES de tocar la base. Lo que cada función hace con la base lo prueba
 * `pos-limites-fijar.it.spec.ts`.
 */
vi.mock('./pos-libro', () => ({ sucursalDeCaja: vi.fn() }));
vi.mock('./pos-limites', () => ({
  limiteVigente: vi.fn(), fijarLimite: vi.fn(), quitarLimite: vi.fn(), reglasDeSucursales: vi.fn(), sucursalDeRegla: vi.fn(),
}));

const T = '00000000-0000-0000-0000-00000000d01c';
const REGLA = '9b0e4a52-1c3d-4e5f-8a9b-0c1d2e3f4a5b';

function servicio(opts: { negar?: string; username?: string | null } = {}) {
  const usados: string[] = [];
  const alcance: Array<[string, string]> = [];
  const tk = { run: async (t: string, f: (trx: unknown) => unknown) => { usados.push(t); return f({}); } };
  const scope = {
    assertCanRead: async (dim: string, v: string) => {
      alcance.push([dim, v]);
      if (v === opts.negar) throw new ForbiddenException('fuera de alcance');
    },
    assertCanWrite: async () => { throw new Error('no se pide escritura: Dirección no tiene ninguna (ID.17)'); },
    current: async () => ({ tenantId: T }),
    optionsFor: async () => [{ value: '01', label: 'Padre Hidalgo' }],
  };
  const ctx = { requireTenantId: () => T, get: () => ({ username: opts.username === undefined ? 'claudia' : opts.username }) };
  const s = new PosLimitesService(tk as never, ctx as never, scope as never);
  return { s, usados, alcance };
}

const ENVIO = { id: REGLA, warehouse_code: ' 04 ', device_id: null, aviso: 1000, maximo: 1500, motivo: 'm' };

describe('[PDV.AUT] AUT.3 R2 — llave y alcance de fijar el límite de gaveta', () => {
  beforeEach(() => vi.clearAllMocks());

  it('ver, fijar y quitar piden STORE_POS_LIMITE_FIJAR, y sólo esa', () => {
    for (const m of ['listar', 'fijar', 'quitar'] as const) {
      const f = PosLimitesController.prototype[m] as object;
      expect(Reflect.getMetadata(PERMISSIONS_KEY, f)).toEqual([Permission.STORE_POS_LIMITE_FIJAR]);
      expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, f)).toBeUndefined();
    }
  });

  it('la caja sigue bajando su límite con sus llaves de siempre, no con la de supervisión', () => {
    const f = PosLimitesController.prototype.vigente as object;
    expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, f)).toEqual([Permission.STORE_POS_LIBRO_SUBIR, Permission.STORE_POS_CAJA_REGISTRAR]);
  });

  it('fijar verifica el alcance de la sucursal del envío y firma con la sesión, con la fecha de México', async () => {
    const { s, alcance, usados } = servicio();
    vi.mocked(fijarLimite).mockResolvedValue({ regla: null, reemplazo: null, nuevo: true });
    await s.fijar(ENVIO);
    expect(alcance).toEqual([['warehouse', '04']]);
    expect(usados).toEqual([T]);
    const p = vi.mocked(fijarLimite).mock.calls[0][1];
    expect(p).toMatchObject({ tenantId: T, id: REGLA, warehouseCode: '04', deviceId: null, aviso: 1000, maximo: 1500, motivo: 'm', quien: 'claudia' });
    expect(p.hoy).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('NEGATIVA: fuera del alcance no se toca la base', async () => {
    const { s } = servicio({ negar: '04' });
    await expect(s.fijar(ENVIO)).rejects.toBeInstanceOf(ForbiddenException);
    expect(fijarLimite).not.toHaveBeenCalled();
  });

  it('NEGATIVA: una sesión que no dice quién es no fija nada', async () => {
    const { s } = servicio({ username: '  ' });
    await expect(s.fijar(ENVIO)).rejects.toBeInstanceOf(ForbiddenException);
    expect(fijarLimite).not.toHaveBeenCalled();
  });

  it('quitar busca la sucursal de la regla en la base y verifica el alcance sobre ELLA', async () => {
    const { s, alcance } = servicio();
    vi.mocked(sucursalDeRegla).mockResolvedValue('07');
    vi.mocked(quitarLimite).mockResolvedValue({ regla: null, reemplazo: { id: REGLA, estado: 'termino' }, nuevo: true });
    await s.quitar(REGLA, 'ya no');
    expect(alcance).toEqual([['warehouse', '07']]);
    expect(vi.mocked(quitarLimite).mock.calls[0][1]).toMatchObject({ tenantId: T, id: REGLA, motivo: 'ya no', quien: 'claudia' });
  });

  it('NEGATIVA: quitar una regla que no existe da 404 sin verificar alcance ni escribir', async () => {
    const { s, alcance } = servicio();
    vi.mocked(sucursalDeRegla).mockResolvedValue(null);
    await expect(s.quitar(REGLA, 'x')).rejects.toBeInstanceOf(NotFoundException);
    expect(alcance).toEqual([]);
    expect(quitarLimite).not.toHaveBeenCalled();
  });

  it('la lista es de las sucursales que la persona alcanza (su alcance, con nombre)', async () => {
    const { s } = servicio();
    vi.mocked(reglasDeSucursales).mockResolvedValue({ fecha: '2026-12-15', sucursales: [] });
    await s.listar();
    expect(vi.mocked(reglasDeSucursales).mock.calls[0][2]).toEqual([{ value: '01', label: 'Padre Hidalgo' }]);
  });
});
