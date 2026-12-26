import 'reflect-metadata';
import { BadRequestException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Permission, PERMISSIONS_KEY, RolesGuard } from '@megadulces/platform-core';

import { FinanceCortesSucursalesModule } from './finance-cortes-sucursales.module';
import { FinanceFacturaGlobalModule } from './factura-global.module';
import { GlobalDeMasController } from './global-de-mas.controller';
import { FinanceGlobalDeMasModule } from './global-de-mas.module';
import { GlobalDeMasService } from './global-de-mas.service';

/**
 * `[NCC.R1]` C2 — Que compile no es que arranque (#414): vitest no emite `design:paramtypes`, así que el grafo se lee del módulo
 * y de la aridad. Y lo que no necesita base: la llave, el alcance y qué periodo se rechaza antes de leer nada.
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];

const servicio = (sucursales: string[], raw = vi.fn(async () => ({ rows: [] }))) => ({
  raw,
  s: new GlobalDeMasService(
    { run: (_t: string, f: (trx: unknown) => unknown) => f({ raw }) } as never,
    { requireTenantId: () => 't' } as never,
    { alcance: async () => ({ todas: false, sucursales: sucursales.map((codigo) => ({ codigo, nombre: codigo })) }) } as never,
    { sucursalesVisibles: async () => sucursales } as never,
  ),
});

describe('[NCC.R1] la API de lo que la global facturó de más', () => {
  it('una sola ruta GET con la llave de la pestaña Factura global, y el módulo importa el alcance en vez de proveerlo', () => {
    expect(Reflect.getMetadata(PATH_METADATA, GlobalDeMasController)).toBe('finance/cortes-sucursales/global-de-mas');
    expect(meta('__guards__', GlobalDeMasController)).toEqual([RolesGuard]);
    const proto = GlobalDeMasController.prototype as unknown as Record<string, object>;
    expect(Object.getOwnPropertyNames(proto).filter((m) => m !== 'constructor')).toEqual(['lista']);
    expect(Reflect.getMetadata(METHOD_METADATA, proto['lista'])).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, proto['lista'])).toEqual([Permission.FINANCE_CORTES_VER]);
    expect(meta('controllers', FinanceGlobalDeMasModule)).toEqual([GlobalDeMasController]);
    expect(meta('providers', FinanceGlobalDeMasModule)).toEqual([GlobalDeMasService]);
    expect(meta('imports', FinanceGlobalDeMasModule)).toEqual([FinanceCortesSucursalesModule, FinanceFacturaGlobalModule]);
    expect(GlobalDeMasService.length).toBe(4);
  });

  describe('el periodo son días de la global', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-18T18:00:00Z')); // mediodía del 18 de diciembre en México
    });
    afterEach(() => vi.useRealTimers());

    it('sin rango: los tres meses de calendario hasta hoy, para que octubre no se esconda en diciembre; en enero, desde noviembre', () => {
      const { s } = servicio(['04']);
      expect(s.periodo({})).toEqual({ from: '2026-10-01', to: '2026-12-18' });
      vi.setSystemTime(new Date('2027-01-05T18:00:00Z'));
      expect(s.periodo({})).toEqual({ from: '2026-11-01', to: '2027-01-05' });
    });

    it('los tres meses más largos del año caben en un periodo (91 días)', () => {
      const { s } = servicio(['04']);
      for (const [hoy, desde] of [['2026-12-31', '2026-10-01'], ['2027-08-31', '2027-06-01'], ['2027-07-31', '2027-05-01'], ['2027-03-31', '2027-01-01']]) {
        vi.setSystemTime(new Date(`${hoy}T18:00:00Z`));
        expect(s.periodo({})).toEqual({ from: desde, to: hoy });
      }
    });

    it('un trimestre cabe (octubre a diciembre) y uno más largo no', () => {
      const { s } = servicio(['04']);
      expect(s.periodo({ from: '2026-10-01', to: '2026-12-18' })).toEqual({ from: '2026-10-01', to: '2026-12-18' });
      expect(() => s.periodo({ from: '2026-09-01', to: '2026-12-18' })).toThrow(BadRequestException);
    });

    it('rechaza la fecha que no existe, el rango al revés y el día de mañana', () => {
      const { s } = servicio(['04']);
      for (const q of [{ from: '2026-02-30', to: '2026-03-02' }, { from: '2026-13-01' }, { from: '2026-12-10', to: '2026-12-01' }, { to: '2026-12-19' }]) {
        expect(() => s.periodo(q)).toThrow(BadRequestException);
      }
    });
  });

  it('sin sucursales en su alcance no lee nada; con ellas, lee sólo las suyas', async () => {
    const nada = servicio([]);
    await expect(nada.s.lista({ from: '2026-11-01', to: '2026-11-30' })).resolves.toMatchObject({ sucursales: [], meses: [], globales: [], tickets: [] });
    expect(nada.raw).not.toHaveBeenCalled();
    const la04 = servicio(['04']);
    await la04.s.lista({ from: '2026-11-01', to: '2026-11-30' });
    // Sin tickets devueltos no hay globales que buscar en fiscal.cfdis: los tickets y hasta cuándo llegaron los comprobantes.
    expect(la04.raw).toHaveBeenCalledTimes(2);
    expect((la04.raw.mock.calls[0] as unknown[])[1]).toEqual([['04'], '2026-11-01', '2026-11-30', 15, 15]);
  });

  it('dice hasta cuándo llegaron los comprobantes emitidos, en ISO; sin dato, null y no un cero', async () => {
    const al = vi.fn(async (sql: string) => ({ rows: sql.includes('max(c.fecha)') ? [{ al: new Date('2026-12-16T23:59:59Z') }] : [] }));
    await expect(servicio(['04'], al as never).s.lista({ from: '2026-11-01', to: '2026-11-30' })).resolves.toMatchObject({ sucursales: ['04'], comprobantes_al: '2026-12-16T23:59:59.000Z' });
    const sin = vi.fn(async (sql: string) => ({ rows: sql.includes('max(c.fecha)') ? [{ al: null }] : [] }));
    await expect(servicio(['04'], sin as never).s.lista({ from: '2026-11-01', to: '2026-11-30' })).resolves.toMatchObject({ comprobantes_al: null });
  });
});
