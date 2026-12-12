import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Permission, PERMISSIONS_KEY, ANY_PERMISSIONS_KEY } from '@megadulces/platform-core';
import { PosCajaController } from './pos-caja.controller';
import { PosCajaService } from './pos-caja.service';
import { darDeBajaDispositivo, estadoDeCaja, ingerirLoteCaja, listarDispositivos, registrarDispositivo, sucursalDeCaja } from './pos-libro';

/**
 * `[PDV.R0b]` — Quién puede cada acto del libro de la caja, y que el alcance se verifique ANTES de tocar el libro.
 *
 * El doble no ejecuta SQL: las funciones del libro se reemplazan y se cuenta si se llamaron. Lo que el libro hace con la
 * base lo prueba `pos-libro.it.spec.ts` y `pos-caja.it.spec.ts` contra Postgres real.
 */
vi.mock('./pos-libro', async (importOriginal) => {
  const real = await importOriginal<typeof import('./pos-libro')>();
  return {
    ...real,
    registrarDispositivo: vi.fn(), listarDispositivos: vi.fn(), darDeBajaDispositivo: vi.fn(),
    estadoDeCaja: vi.fn(), ingerirLoteCaja: vi.fn(), sucursalDeCaja: vi.fn(),
  };
});

const DEV = '0b7c2f1e-3a4d-4c5e-8f60-123456789abc';
const T = '00000000-0000-0000-0000-00000000d01c';

function servicio(o: { alcance?: string[]; usuario?: string | null; sucursalDeLaCaja?: string | null } = {}) {
  const alcance = o.alcance ?? ['04'];
  const llamadas: string[] = [];
  const scope = {
    assertCanWrite: vi.fn(async (_d: string, v: string) => { llamadas.push(`write:${v}`); if (!alcance.includes(v)) throw new ForbiddenException('fuera'); }),
    assertCanRead: vi.fn(async (_d: string, v: string) => { llamadas.push(`read:${v}`); if (!alcance.includes(v)) throw new ForbiddenException('fuera'); }),
  };
  const tk = { run: async (a: unknown, b?: unknown) => (typeof a === 'function' ? (a as (t: unknown) => unknown)({}) : (b as (t: unknown) => unknown)({})) };
  const ctx = { get: () => (o.usuario === null ? {} : { username: o.usuario ?? 'ENCARGADA4' }), requireTenantId: () => T };
  vi.mocked(sucursalDeCaja).mockReset().mockResolvedValue(o.sucursalDeLaCaja === undefined ? '04' : o.sucursalDeLaCaja);
  for (const f of [registrarDispositivo, listarDispositivos, darDeBajaDispositivo, estadoDeCaja, ingerirLoteCaja]) {
    vi.mocked(f).mockReset().mockImplementation((async () => { llamadas.push('libro'); return {}; }) as never);
  }
  vi.mocked(estadoDeCaja).mockImplementation((async () => { llamadas.push('libro'); return { marca: 3, max: 3, huecos: [] }; }) as never);
  return { svc: new PosCajaService(tk as never, ctx as never, scope as never), llamadas };
}

describe('[PDV.R0b] cada acto pide su llave', () => {
  const llave = (m: keyof PosCajaController, k = PERMISSIONS_KEY) => Reflect.getMetadata(k, PosCajaController.prototype[m] as object);

  it('registrar y dar de baja: sólo CAJA_REGISTRAR (la encargada, no la cajera)', () => {
    expect(llave('registrar')).toEqual([Permission.STORE_POS_CAJA_REGISTRAR]);
    expect(llave('darDeBaja')).toEqual([Permission.STORE_POS_CAJA_REGISTRAR]);
  });
  it('subir el libro: sólo LIBRO_SUBIR', () => {
    expect(llave('subir')).toEqual([Permission.STORE_POS_LIBRO_SUBIR]);
  });
  it('listar y leer el estado: cualquiera de las dos', () => {
    expect(new Set(llave('listar', ANY_PERMISSIONS_KEY))).toEqual(new Set([Permission.STORE_POS_CAJA_REGISTRAR, Permission.STORE_POS_LIBRO_SUBIR]));
    expect(new Set(llave('estado', ANY_PERMISSIONS_KEY))).toEqual(new Set([Permission.STORE_POS_CAJA_REGISTRAR, Permission.STORE_POS_LIBRO_SUBIR]));
  });
  it('control: ningún acto queda sin llave', () => {
    for (const m of ['registrar', 'listar', 'darDeBaja', 'estado', 'subir'] as const) {
      expect(llave(m) ?? llave(m, ANY_PERMISSIONS_KEY)).toBeTruthy();
    }
  });
});

describe('[PDV.R0b] el alcance se verifica antes de tocar el libro', () => {
  it('registrar en una sucursal fuera del alcance: 403 y el libro no se toca', async () => {
    const { svc, llamadas } = servicio({ alcance: ['04'] });
    await expect(svc.registrar({ device_id: DEV, warehouse_code: '05', label: 'Caja 1' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(llamadas).toEqual(['write:05']);
  });
  it('control: dentro del alcance registra, y quien registra sale de la sesión', async () => {
    const { svc, llamadas } = servicio({ alcance: ['04'] });
    await svc.registrar({ device_id: DEV, warehouse_code: ' 04 ', label: 'Caja 1' });
    expect(llamadas).toEqual(['write:04', 'libro']);
    expect(vi.mocked(registrarDispositivo).mock.calls[0][1]).toMatchObject({ warehouseCode: '04', registradoPor: 'ENCARGADA4', tenantId: T });
  });
  it('subir a una caja de OTRA sucursal: 403 por la sucursal guardada de la caja, no por lo que dice el cuerpo', async () => {
    const { svc, llamadas } = servicio({ alcance: ['04'], sucursalDeLaCaja: '05' });
    await expect(svc.subir(DEV, [{ warehouse_code: '04' }])).rejects.toBeInstanceOf(ForbiddenException);
    expect(llamadas).toEqual(['write:05']);
  });
  it('subir a una caja no registrada: no hay sucursal que verificar y el libro rechaza cada evento (no 404)', async () => {
    const { svc, llamadas } = servicio({ sucursalDeLaCaja: null });
    await svc.subir(DEV, [{}]);
    expect(llamadas).toEqual(['libro']);
  });
  it('subir sin quién en la sesión: 403 y el libro no se toca', async () => {
    const { svc, llamadas } = servicio({ usuario: null });
    await expect(svc.subir(DEV, [{}])).rejects.toBeInstanceOf(ForbiddenException);
    expect(llamadas).toEqual(['write:04']);
  });
  it('dar de baja o leer el estado de una caja que no existe: 404 antes de mirar el alcance', async () => {
    const { svc, llamadas } = servicio({ sucursalDeLaCaja: null });
    await expect(svc.darDeBaja(DEV, 'se quemó')).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.estado(DEV)).rejects.toBeInstanceOf(NotFoundException);
    expect(llamadas).toEqual([]);
  });
  it('dar de baja fuera del alcance: 403; leer el estado fuera del alcance: 403', async () => {
    const { svc, llamadas } = servicio({ alcance: ['04'], sucursalDeLaCaja: '05' });
    await expect(svc.darDeBaja(DEV, 'se quemó')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.estado(DEV)).rejects.toBeInstanceOf(ForbiddenException);
    expect(llamadas).toEqual(['write:05', 'read:05']);
  });
  it('listar otra sucursal: 403 de lectura', async () => {
    const { svc, llamadas } = servicio({ alcance: ['04'] });
    await expect(svc.listar('05')).rejects.toBeInstanceOf(ForbiddenException);
    expect(llamadas).toEqual(['read:05']);
  });
  it('el estado devuelve la caja que se pidió con su marca', async () => {
    const { svc } = servicio();
    await expect(svc.estado(DEV)).resolves.toEqual({ device_id: DEV, marca: 3, max: 3, huecos: [] });
  });
});
