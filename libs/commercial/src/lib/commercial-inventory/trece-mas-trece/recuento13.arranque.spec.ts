import 'reflect-metadata';
import { CommercialInventoryModule } from '../commercial-inventory.module';
import { InventoryCountService } from '../inventory-count.service';
import { Recuento13Controller } from './recuento13.controller';
import { Recuento13Service } from './recuento13.service';

/**
 * `[ICR.13+13.O6.C3]` **Que compile no es que arranque** (`#414`). C3 le agregó a `Recuento13Service` una tercera
 * dependencia (el servicio del conteo, para la UNIDAD de la tarea). vitest no emite `design:paramtypes`, así que el
 * grafo se lee de los decoradores: el token va explícito con `@Inject` y es opcional, y los dos servicios están en el
 * mismo módulo que el controlador.
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];

describe('[ICR.13+13.O6.C3] el grafo del recuento 13+13', () => {
  it('el módulo del inventario registra el controlador y los dos servicios', () => {
    expect(meta<unknown>('controllers', CommercialInventoryModule)).toContain(Recuento13Controller);
    const provs = meta<unknown>('providers', CommercialInventoryModule);
    expect(provs).toContain(Recuento13Service);
    expect(provs).toContain(InventoryCountService);
  });

  it('el servicio toma 3 dependencias; la tercera es InventoryCountService por token explícito, y OPCIONAL', () => {
    expect(Recuento13Service.length).toBe(3);
    const inject = meta<{ index: number; param: unknown }>('self:paramtypes', Recuento13Service);
    expect(inject.find((x) => x.index === 2)?.param).toBe(InventoryCountService);
    expect(meta<number>('optional:paramtypes', Recuento13Service)).toContain(2);
  });

  it('PRUEBA NEGATIVA: una clase sin el @Inject no tiene el token (la lectura de arriba sí distingue)', () => {
    class SinToken {
      constructor(readonly a?: unknown) {}
    }
    expect(meta<{ index: number; param: unknown }>('self:paramtypes', SinToken).find((x) => x.index === 0)).toBeUndefined();
  });
});
