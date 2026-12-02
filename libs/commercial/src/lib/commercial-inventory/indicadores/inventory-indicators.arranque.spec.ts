import 'reflect-metadata';
import { PATH_METADATA } from '@nestjs/common/constants';
import { CommercialInventoryModule } from '../commercial-inventory.module';
import { NoContadorDelFolioGuard } from '../no-contador-del-folio.guard';
import { InventoryIndicatorsController } from './inventory-indicators.controller';

/**
 * `[ICR.Z.A3]` Que compile no es que arranque (`#414`). vitest no emite `design:paramtypes`, así que
 * el cableado se lee de los decoradores: el controlador está en el módulo, toma UNA dependencia
 * (`TenantKnexService`, global de platform-core) y sus rutas son las del contrato.
 * ⚠️ La inyección por tipo NO se ejerce aquí: «arranque no verificado» hasta el CI/boot-api.
 */
const meta = <T>(clave: string, objetivo: object): T | undefined => Reflect.getMetadata(clave, objetivo) as T | undefined;

describe('[ICR.Z.A3] el controlador de indicadores está cableado', () => {
  it('está entre los controladores del módulo', () => {
    expect(meta<unknown[]>('controllers', CommercialInventoryModule) ?? []).toContain(InventoryIndicatorsController);
  });
  it('el guardia de «quien cuenta no ve el teórico» está entre los providers', () => {
    expect(meta<unknown[]>('providers', CommercialInventoryModule) ?? []).toContain(NoContadorDelFolioGuard);
  });
  it('el constructor toma 1 dependencia (si cambia, revisar el arranque)', () => {
    expect(InventoryIndicatorsController.length).toBe(1);
  });
  it('rutas: counts/:id/indicators y counts/:id/items/:itemId/trail', () => {
    expect(meta<string>(PATH_METADATA, InventoryIndicatorsController)).toBe('commercial/inventory/counts');
    const p = InventoryIndicatorsController.prototype;
    expect(meta<string>(PATH_METADATA, p.indicators)).toBe(':id/indicators');
    expect(meta<string>(PATH_METADATA, p.trail)).toBe(':id/items/:itemId/trail');
  });
});
