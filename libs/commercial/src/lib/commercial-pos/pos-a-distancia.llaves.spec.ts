import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ANY_PERMISSIONS_KEY, Permission, PERMISSIONS_KEY } from '@megadulces/platform-core';
import { MAX_RENGLONES_SOLICITUD } from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { PosADistanciaController, PosADistanciaService } from './pos-a-distancia.controller';
import { lesLlego, miSolicitud, pedirADistancia, revisarDetalle } from './pos-a-distancia';

/** `[PDV.DIS]` Las llaves de cada puerta, el alcance y lo que no toca la base. Lo demás: `pos-a-distancia.it.spec.ts`. */
vi.mock('./pos-a-distancia', async (real) => ({ ...(await real<typeof import('./pos-a-distancia')>()), pedirADistancia: vi.fn(async () => ({ ok: true })), miSolicitud: vi.fn(async () => null) }));

const proto = PosADistanciaController.prototype;

describe('[PDV.DIS] llaves y alcance', () => {
  beforeEach(() => vi.clearAllMocks());

  it('pedir es de la caja; ver y contestar, de quien autoriza; prender y apagar, de quien fija las reglas de la gaveta', () => {
    const llaves = { pedir: 'STORE_POS_LIBRO_SUBIR', mia: 'STORE_POS_LIBRO_SUBIR', anular: 'STORE_POS_LIBRO_SUBIR', bandeja: 'STORE_POS_AUTORIZAR', contestar: 'STORE_POS_AUTORIZAR', sucursales: 'STORE_POS_LIMITE_FIJAR', cambiar: 'STORE_POS_LIMITE_FIJAR', reporte: 'RECONCILIATION_VER' } as const;
    // Un método nuevo sin su renglón aquí pone esto en rojo.
    expect(Object.getOwnPropertyNames(proto).filter((m) => m !== 'constructor').sort()).toEqual(Object.keys(llaves).sort());
    for (const [m, k] of Object.entries(llaves)) {
      expect(Reflect.getMetadata(PERMISSIONS_KEY, proto[m as keyof typeof llaves] as object)).toEqual([Permission[k]]);
      expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, proto[m as keyof typeof llaves] as object)).toBeUndefined();
    }
  });

  const servicio = (negar = false) => new PosADistanciaService(
    { run: async (_t: string, f: (trx: unknown) => unknown) => f({}) } as never, {} as never,
    { assertCanRead: async () => { if (negar) throw new ForbiddenException('fuera de alcance'); } } as never,
    { yo: () => ({ tenantId: 't', userId: 'u1', username: 'ANA' }), puedeEn: () => async () => true } as never,
    { toca: () => false } as never);
  const PIDE = { id: 'x', warehouse_code: ' 04 ', device_id: '', acto: 'quitar' as const, detalle: { monto: 1, motivo: null, folio: null, renglones: [], de_espera: false } };

  it('NEGATIVA: fuera del alcance no se pide ni se prende nada; una solicitud ajena es «no existe»', async () => {
    await expect(servicio(true).pedir(PIDE as never)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(servicio(true).cambiar({ warehouse_code: '04', enabled: true, motivo: 'porque sí' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(pedirADistancia).not.toHaveBeenCalled();
    await expect(servicio().mia('x')).rejects.toBeInstanceOf(NotFoundException);
    expect(miSolicitud).toHaveBeenCalled();
  });

  it('la sucursal llega limpia y quien pide sale de la sesión', async () => {
    await servicio().pedir({ ...PIDE, username: 'OTRA' } as never);
    expect(vi.mocked(pedirADistancia).mock.lastCall![1]).toMatchObject({ username: 'ANA', userId: 'u1', p: { warehouse_code: '04', device_id: null } });
  });
});

describe('[PDV.DIS] lo que se pide y a quién le llega', () => {
  const D = { monto: 10, motivo: null, folio: null, renglones: [] as string[], de_espera: false };

  it('NEGATIVA: sin un importe que sea número no se pide', () => {
    for (const monto of ['10', null, NaN, -1, Infinity]) expect(() => revisarDetalle({ ...D, monto } as never)).toThrow();
    expect(() => revisarDetalle(undefined)).toThrow();
    expect(revisarDetalle({ ...D, monto: 0 }).monto).toBe(0); // un fondo de cero se puede pedir
  });

  it('los renglones que no caben se cuentan, no se esconden', () => {
    const r = revisarDetalle({ ...D, renglones: Array.from({ length: MAX_RENGLONES_SOLICITUD + 7 }, (_, i) => 'producto ' + i) });
    expect([r.renglones.length, r.renglones_de_mas]).toEqual([MAX_RENGLONES_SOLICITUD, 7]);
  });

  it('Dirección, a los 60 segundos o desde el principio si no hay jefe de zona', () => {
    const z = { id: '1', username: 'Z', nombre: null, via: 'zona' as const }, d = { id: '2', username: 'D', nombre: null, via: 'direccion' as const };
    expect(lesLlego([z, d], 59.9)).toEqual([z]);
    expect(lesLlego([z, d], 60)).toEqual([z, d]);
    expect(lesLlego([d], 0)).toEqual([d]);
  });
});
