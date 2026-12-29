import 'reflect-metadata';
import { BadRequestException, ForbiddenException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ANY_PERMISSIONS_KEY, PERMISSIONS_KEY, Permission } from '@megadulces/platform-core';

import { FinanceCortesSucursalesModule } from './finance-cortes-sucursales.module';
import { CortesSucursalesController } from './cortes-sucursales.controller';
import { CortesSucursalesService } from './cortes-sucursales.service';
import { KeplerFacturaNoFiscalSinkAdapter } from './kepler-factura-no-fiscal-sink.adapter';
import { TicketsSinFacturaAvisoService } from './tickets-sin-factura.aviso.service';
import { TicketsSinFacturaController } from './tickets-sin-factura.controller';
import { TicketsSinFacturaService } from './tickets-sin-factura.service';
import { CajaRealtimeModule } from '../caja/caja-realtime.module';

/**
 * `[CSU.41]` El controlador nuevo entra sin mover el de Cortes. Que compile no es que arranque (#414): vitest no emite
 * `design:paramtypes`, así que el grafo se lee del módulo y de la aridad, y cada ruta por la metadata que lee
 * `RolesGuard`. Y lo que el servicio rechaza ANTES de leer o escribir nada: la sucursal ajena (403), la mal formada (400),
 * fuera de la v1.
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];
const proto = TicketsSinFacturaController.prototype as unknown as Record<string, object>;
const metodos = Object.getOwnPropertyNames(TicketsSinFacturaController.prototype).filter((m) => m !== 'constructor' && typeof proto[m] === 'function');
const llaves = (m: string): string[] => Reflect.getMetadata(PERMISSIONS_KEY, proto[m]) ?? [];

describe('[CSU.41] el módulo arranca con el controlador, el escritor, el servicio y el oyente', () => {
  it('controlador con 1 dependencia; servicio con 5 (el alcance de escritura); oyente con 4; el de Cortes igual que antes (3)', () => {
    expect(TicketsSinFacturaController.length).toBe(1);
    expect(TicketsSinFacturaService.length).toBe(5);
    expect(TicketsSinFacturaAvisoService.length).toBe(4);
    expect(KeplerFacturaNoFiscalSinkAdapter.length).toBe(0);
    expect(CortesSucursalesController.length).toBe(1);
    expect(CortesSucursalesService.length).toBe(3);
  });
  it('el módulo los declara, e IMPORTA CajaRealtimeModule por PgListenService (no lo provee: sería otra conexión LISTEN)', () => {
    expect(meta('controllers', FinanceCortesSucursalesModule)).toEqual([CortesSucursalesController, TicketsSinFacturaController]);
    expect(meta('providers', FinanceCortesSucursalesModule)).toEqual(
      expect.arrayContaining([CortesSucursalesService, KeplerFacturaNoFiscalSinkAdapter, TicketsSinFacturaService, TicketsSinFacturaAvisoService]));
    expect(meta('imports', FinanceCortesSucursalesModule)).toContain(CajaRealtimeModule);
    expect(meta<{ name?: string }>('providers', FinanceCortesSucursalesModule).map((p) => p?.name)).not.toContain('PgListenService');
  });
  it('el oyente recibe el knex por su token (@Inject), no por tipo', () => {
    const inyectados = Reflect.getMetadata('self:paramtypes', TicketsSinFacturaAvisoService) as { index: number }[] | undefined;
    expect(inyectados?.map((x) => x.index)).toEqual([0]);
  });
});

describe('[CSU.41] las rutas y sus llaves', () => {
  it('seis rutas bajo finance/cortes-sucursales/tickets-sin-factura ([CSU.43] validar, [CSU.35b] dias)', () => {
    expect(Reflect.getMetadata(PATH_METADATA, TicketsSinFacturaController)).toBe('finance/cortes-sucursales/tickets-sin-factura');
    expect(metodos.sort()).toEqual(['confirmar', 'dia', 'dias', 'estado', 'polizas', 'validar']);
    expect(Reflect.getMetadata(PATH_METADATA, proto.estado)).toBe('/');
    expect(Reflect.getMetadata(PATH_METADATA, proto.dia)).toBe('dia');
    expect(Reflect.getMetadata(PATH_METADATA, proto.dias)).toBe('dias');
    expect(Reflect.getMetadata(PATH_METADATA, proto.polizas)).toBe('polizas');
    expect(Reflect.getMetadata(PATH_METADATA, proto.confirmar)).toBe('confirmar');
    expect(Reflect.getMetadata(PATH_METADATA, proto.validar)).toBe('validar');
    for (const m of ['estado', 'dia', 'dias', 'polizas']) expect(Reflect.getMetadata(METHOD_METADATA, proto[m])).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(METHOD_METADATA, proto.confirmar)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(METHOD_METADATA, proto.validar)).toBe(RequestMethod.POST);
  });
  it('ver pide FINANCE_CORTES_VER; confirmar y validar ([CSU.43]) piden FINANCE_CORTES_CONVERTIR, y nada más', () => {
    for (const m of ['estado', 'dia', 'polizas']) expect(llaves(m)).toEqual([Permission.FINANCE_CORTES_VER]);
    for (const m of ['confirmar', 'validar']) expect(llaves(m)).toEqual([Permission.FINANCE_CORTES_CONVERTIR]);
    for (const m of metodos) expect(Reflect.getMetadata(ANY_PERMISSIONS_KEY, proto[m])).toBeUndefined();
  });
  it('❌ sin la llave nueva no se confirma, aunque se vea (lo que hace RolesGuard: todas las llaves de la ruta)', () => {
    const entra = (m: string, tiene: string[]) => llaves(m).every((k) => tiene.includes(k));
    expect(metodos.filter((m) => entra(m, [])).sort()).toEqual([]);
    expect(metodos.filter((m) => entra(m, [Permission.FINANCE_CORTES_VER])).sort()).toEqual(['dia', 'dias', 'estado', 'polizas']);
    expect(entra('confirmar', [Permission.FINANCE_CORTES_VER, Permission.FINANCE_CORTES_CONVERTIR])).toBe(true);
    expect(entra('validar', [Permission.FINANCE_CORTES_VER, Permission.FINANCE_CORTES_CONVERTIR])).toBe(true);
  });
  it('[CSU.43] validar recibe sólo el cuerpo (una dependencia por ruta, sin @Req: no necesita saber quién valida)', () => {
    expect(TicketsSinFacturaController.prototype.validar.length).toBe(1);
  });
});

describe('[CSU.41] lo que se rechaza antes de tocar la base', () => {
  // Una tienda de Morelia Abastos (alcance «own» = 08). Sin base: si algo la tocara, `run` lanzaría.
  const armar = (sucursales: string[] | null, escribe = true) => {
    const run = vi.fn(async () => { throw new Error('no debía tocar la base'); });
    const scope = { assertCanWrite: vi.fn(async () => { if (!escribe) throw new ForbiddenException('Tu alcance no incluye la sucursal "03" para escritura.'); }) };
    const cortes = { alcance: async () => (sucursales === null ? { todas: true, sucursales: [] } : { todas: false, sucursales: sucursales.map((codigo) => ({ codigo, nombre: codigo })) }) };
    const svc = new TicketsSinFacturaService({ run } as never, { requireTenantId: () => 'T' } as never, cortes as never, {} as never, scope as never);
    return { svc, run, scope };
  };
  it('❌ una tienda que pide otra sucursal → 403, en las cuatro rutas', async () => {
    const { svc, run } = armar(['08']);
    await expect(svc.estado({ sucursal: '03' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.dia({ sucursal: '03', fecha: '2026-03-13' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.confirmar({ sucursal: '03', fecha: '2026-03-13' }, { id: null, nombre: 'x' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(run).not.toHaveBeenCalled();
  });
  it('❌ una sucursal que no es un código de dos dígitos → 400', async () => {
    const { svc } = armar(null);
    await expect(svc.estado({ sucursal: "03' OR 1=1" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.dia({ fecha: '2026-03-13' })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('[CSU.42] sin sucursal y sin ninguna en el alcance → 403 sin tocar la base (la elección está en sucursalPorDefecto)', async () => {
    const { svc, run } = armar([]);
    await expect(svc.estado({})).rejects.toBeInstanceOf(ForbiddenException);
    expect(run).not.toHaveBeenCalled();
  });
  it('❌ [revisión] ver la sucursal no basta para confirmar: sin alcance de ESCRITURA (mode_write) → 403, sin tocar la base', async () => {
    const { svc, run, scope } = armar(null, false);
    await expect(svc.confirmar({ sucursal: '03', fecha: '2026-04-26' }, { id: null, nombre: 'direccion' })).rejects.toBeInstanceOf(ForbiddenException);
    expect(scope.assertCanWrite).toHaveBeenCalledWith('warehouse', '03', 'finanzas');
    expect(run).not.toHaveBeenCalled();
  });
  it('❌ [revisión] una fecha que no existe (31 de febrero) → 400, no un 500 de Postgres', async () => {
    const { svc, run } = armar(null);
    await expect(svc.dia({ sucursal: '03', fecha: '2026-02-31' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.confirmar({ sucursal: '03', fecha: '2026-02-31' }, { id: null, nombre: 'x' })).rejects.toBeInstanceOf(BadRequestException);
    expect(run).not.toHaveBeenCalled();
  });
  it('❌ una fecha mal formada → 400; un mes mal formado → 400', async () => {
    const { svc } = armar(null);
    await expect(svc.dia({ sucursal: '03', fecha: '13/03/2026' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.confirmar({ sucursal: '03', fecha: '2026-13-01' }, { id: null, nombre: 'x' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.polizas({ mes: '2026-3' })).rejects.toBeInstanceOf(BadRequestException);
  });
  it('❌ confirmar fuera de la v1 o de otro año → ok:false con su motivo, sin escribir', async () => {
    const { svc, run } = armar(null);
    const anio = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date()).slice(0, 4);
    await expect(svc.confirmar({ sucursal: '03', fecha: `${Number(anio) - 1}-12-15` }, { id: null, nombre: 'x' }))
      .resolves.toEqual({ ok: false, motivo: expect.stringMatching(/se convierten a mano/) });
    await expect(svc.confirmar({ sucursal: '00', fecha: `${anio}-01-15` }, { id: null, nombre: 'x' }))
      .resolves.toEqual({ ok: false, motivo: expect.stringMatching(/La v1 sólo convierte 03/) });
    expect(run).not.toHaveBeenCalled();
  });
  const T1 = [{ caja: 1, folio: '0020448' }];
  it('❌ [CSU.43] validar sin alcance de la sucursal → 403, y sin alcance de ESCRITURA → 403, sin tocar la base', async () => {
    const ajena = armar(['08']);
    await expect(ajena.svc.validar({ sucursal: '03', fecha: '2026-04-26', tickets: T1 })).rejects.toBeInstanceOf(ForbiddenException);
    const mira = armar(null, false);
    await expect(mira.svc.validar({ sucursal: '03', fecha: '2026-04-26', tickets: T1 })).rejects.toBeInstanceOf(ForbiddenException);
    expect(ajena.run).not.toHaveBeenCalled();
    expect(mira.run).not.toHaveBeenCalled();
  });
  it('❌ validar o confirmar sin tickets válidos o sin corte → 400', async () => {
    const { svc, run } = armar(null);
    await expect(svc.validar({ sucursal: '03', fecha: '2026-04-26' } as never)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.validar({ sucursal: '03', fecha: '2026-04-26', tickets: [] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.validar({ sucursal: '03', fecha: '2026-04-26', tickets: [{ caja: 1, folio: "1' OR 1=1" }] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.confirmar({ sucursal: '03', fecha: '2026-04-26', tickets: [] }, { id: null, nombre: 'x' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.confirmar({ sucursal: '03', fecha: '2026-04-26' }, { id: null, nombre: 'x' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.confirmar({ sucursal: '03', fecha: '2026-04-26', tickets: T1 }, { id: null, nombre: 'x' })).rejects.toBeInstanceOf(BadRequestException);
    expect(run).not.toHaveBeenCalled();
  });
  it('❌ [CSU.43] validar fuera de la v1 o de otro año → ok:false con su motivo (lo mismo que diría convertir), sin tocar la base', async () => {
    const { svc, run } = armar(null);
    const anio = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date()).slice(0, 4);
    await expect(svc.validar({ sucursal: '03', fecha: `${Number(anio) - 1}-12-15`, tickets: T1 }))
      .resolves.toEqual({ ok: false, motivo: expect.stringMatching(/se convierten a mano/) });
    await expect(svc.validar({ sucursal: '00', fecha: `${anio}-01-15`, tickets: T1 }))
      .resolves.toEqual({ ok: false, motivo: expect.stringMatching(/La v1 sólo convierte 03/) });
    expect(run).not.toHaveBeenCalled();
  });
});
