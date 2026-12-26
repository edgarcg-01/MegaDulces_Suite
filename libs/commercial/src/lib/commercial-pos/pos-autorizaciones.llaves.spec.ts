import { generateKeyPairSync, sign } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import { Permission, PERMISSIONS_KEY, ANY_PERMISSIONS_KEY } from '@megadulces/platform-core';
import { PosAutorizacionesController, PosAutorizacionesService } from './pos-autorizaciones.controller';
import { autorizar, firmaBuena, huellaPin, pinFacil } from './pos-autorizaciones';

/**
 * `[PDV.QR]` Las llaves de cada puerta, el alcance, y las piezas que no tocan la base. Lo que hace con la base lo prueba
 * `pos-autorizaciones.it.spec.ts`.
 */
vi.mock('./pos-autorizaciones', async (real) => ({ ...(await real<typeof import('./pos-autorizaciones')>()), autorizar: vi.fn() }));

const T = '00000000-0000-0000-0000-00000000d01c';
const proto = PosAutorizacionesController.prototype;

describe('[PDV.QR] llaves y alcance de autorizar en la caja', () => {
  beforeEach(() => vi.clearAllMocks());

  it('registrar el teléfono y el PIN es de quien autoriza; pedir la autorización, de la caja', () => {
    for (const m of ['mia', 'telefono', 'quitarTelefono', 'pin'] as const) expect(Reflect.getMetadata(PERMISSIONS_KEY, proto[m] as object)).toEqual([Permission.STORE_POS_AUTORIZAR]);
    for (const m of ['llaves', 'autorizar'] as const) expect(Reflect.getMetadata(PERMISSIONS_KEY, proto[m] as object)).toEqual([Permission.STORE_POS_LIBRO_SUBIR]);
    for (const m of ['mia', 'telefono', 'quitarTelefono', 'pin', 'llaves', 'autorizar'] as const) expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, proto[m] as object)).toBeUndefined();
  });

  function servicio(o: { negar?: boolean; username?: string; permiso?: boolean; alcanza?: boolean } = {}) {
    const tk = { run: async (_t: string, f: (trx: unknown) => unknown) => f({}) };
    const ctx = { requireTenantId: () => T, get: () => ({ userId: 'u1', username: o.username ?? 'cajera' }) };
    const scope = {
      assertCanRead: async () => { if (o.negar) throw new ForbiddenException('fuera de alcance'); },
      forUser: async () => ({}), canRead: () => o.alcanza ?? true,
    };
    const permisos = { getPermissionsForUser: async () => ({ [Permission.STORE_POS_AUTORIZAR]: o.permiso ?? true }) };
    return new PosAutorizacionesService(tk as never, ctx as never, scope as never, permisos as never);
  }
  const PIDE = { id: 'x', warehouse_code: ' 04 ', device_id: null, acto: 'quitar' as const, pin: '1' };

  it('NEGATIVA: fuera del alcance, o sin saber quién pide, no se autoriza nada', async () => {
    await expect(servicio({ negar: true }).autorizar(PIDE)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(servicio({ username: ' ' }).autorizar(PIDE)).rejects.toBeInstanceOf(ForbiddenException);
    expect(autorizar).not.toHaveBeenCalled();
  });

  it('puede autorizar quien tiene la llave Y alcanza la sucursal; con una sola no', async () => {
    const puede = async (o: Parameters<typeof servicio>[0]) => {
      await servicio(o).autorizar(PIDE);
      return vi.mocked(autorizar).mock.lastCall![1].puede('u2', 'encargado_tienda');
    };
    expect(await puede({})).toBe(true);
    expect(await puede({ permiso: false })).toBe(false);
    expect(await puede({ alcanza: false })).toBe(false);
  });
});

describe('[PDV.QR] firma y PIN', () => {
  const par = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = par.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const pk = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64');
  const firma = sign('sha256', Buffer.from('MENSAJE'), { key: par.privateKey, dsaEncoding: 'ieee-p1363' });

  it('acepta la firma buena; NEGATIVA: otro mensaje, un bit cambiado u otra llave no pasan', () => {
    expect(firmaBuena(pk, 'MENSAJE', firma)).toBe(true);
    expect(firmaBuena(pk, 'MENSAJF', firma)).toBe(false);
    const rota = Uint8Array.from(firma); rota[5] ^= 1;
    expect(firmaBuena(pk, 'MENSAJE', rota)).toBe(false);
    expect(firmaBuena('AAAA', 'MENSAJE', firma)).toBe(false);
  });

  it('el PIN fácil se reconoce y la huella nunca lleva los números', async () => {
    expect(['111111', '123456', '654321'].map(pinFacil)).toEqual([true, true, true]);
    expect(['482915', '112233'].map(pinFacil)).toEqual([false, false]);
    const [a, b] = [await huellaPin('482915'), await huellaPin('482915')];
    expect(a).not.toContain('482915');
    expect(a).not.toBe(b); // cada una con su sal
    expect(a.length).toBeLessThanOrEqual(200);
  });
});
