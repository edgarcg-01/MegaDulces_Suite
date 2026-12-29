import 'reflect-metadata';

import { FinanceBankModule } from '../finance-bank.module';
import { EfectivoTiendaController } from './efectivo-tienda.controller';
import { EfectivoTiendaService } from './efectivo-tienda.service';

/**
 * `[CB.132.1]` La pestaña sólo existe si su controlador y su servicio están en el módulo: olvidarlo compila y da 404.
 * El servicio pide dos globales (la transacción del tenant y su contexto), nada de Kepler.
 */
describe('[CB.132.1] efectivo de tienda en FinanceBankModule', () => {
  const meta = (k: string): unknown[] => Reflect.getMetadata(k, FinanceBankModule) ?? [];
  it('declara el controlador y el servicio', () => {
    expect(meta('controllers')).toContain(EfectivoTiendaController);
    expect(meta('providers')).toContain(EfectivoTiendaService);
  });
  it('el servicio pide dos dependencias y el controlador dos', () => {
    expect(EfectivoTiendaService.length).toBe(2);
    // `[CB.132.3]` La segunda del controlador es `ScopeService`: sin él, `/referencias` le enseñaría a una
    // tienda el efectivo de las otras ocho. El número sube porque la dependencia es nueva, no porque se afloje.
    expect(EfectivoTiendaController.length).toBe(2);
  });
  it('el rango se valida antes de tocar la base', async () => {
    const svc = new EfectivoTiendaService({ run: () => { throw new Error('no debía leer'); } } as never, { requireTenantId: () => 't' } as never);
    await expect(svc.estado('2026-12-10', '2026-12-01')).rejects.toThrow('en orden');
    await expect(svc.estado('2026-01-01', '2026-12-01')).rejects.toThrow('62 días');
  });
});
