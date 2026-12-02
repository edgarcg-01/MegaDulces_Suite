import 'reflect-metadata';
import { KEPLER_INVENTORY_ADJUSTMENT_SINK_PORT } from '@megadulces/contracts';
import { CommercialInventoryModule } from '../commercial-inventory.module';
import { KeplerInventarioSinkAdapter } from '../kepler-inventario-sink.adapter';
import { NoContadorDelFolioGuard } from '../no-contador-del-folio.guard';
import { AjusteKeplerController } from './ajuste-kepler.controller';
import { InventoryAjusteKeplerModule } from './ajuste-kepler.module';
import { AjusteKeplerService } from './ajuste-kepler.service';

/**
 * `[ICR.Z7]` **Que compile no es que arranque** (`#414`): vitest no emite `design:paramtypes`, así que
 * el grafo se lee de los decoradores. Lo que se cuida: el módulo está importado por el de inventario,
 * el escritor queda registrado bajo su puerto (y con `@Optional`, para que su ausencia no tire la API),
 * y el guard de la ceguera está al alcance del controlador.
 */
const meta = <T>(clave: string, objetivo: unknown): T[] => (Reflect.getMetadata(clave, objetivo as object) as T[] | undefined) ?? [];
interface Prov { provide?: unknown; useClass?: unknown }

describe('[ICR.Z7] el grafo de InventoryAjusteKeplerModule', () => {
  it('CommercialInventoryModule lo importa (si no, las rutas no existen)', () => {
    expect(meta<unknown>('imports', CommercialInventoryModule)).toContain(InventoryAjusteKeplerModule);
  });
  it('registra controlador, servicio, guard y el escritor bajo su puerto', () => {
    expect(meta<unknown>('controllers', InventoryAjusteKeplerModule)).toEqual([AjusteKeplerController]);
    const provs = meta<Prov | unknown>('providers', InventoryAjusteKeplerModule);
    expect(provs).toContain(AjusteKeplerService);
    expect(provs).toContain(NoContadorDelFolioGuard);
    expect(provs.some((p) => (p as Prov).provide === KEPLER_INVENTORY_ADJUSTMENT_SINK_PORT && (p as Prov).useClass === KeplerInventarioSinkAdapter)).toBe(true);
  });
  it('el servicio toma 3 dependencias y la tercera es el puerto, OPCIONAL', () => {
    expect(AjusteKeplerService.length).toBe(3);
    const inject = meta<{ index: number; param: unknown }>('self:paramtypes', AjusteKeplerService);
    expect(inject.find((x) => x.index === 2)?.param).toBe(KEPLER_INVENTORY_ADJUSTMENT_SINK_PORT);
    expect(meta<number>('optional:paramtypes', AjusteKeplerService)).toContain(2);
  });
  it('PRUEBA NEGATIVA: un módulo sin el puerto no lo tiene', () => {
    class SinPuerto {}
    Reflect.defineMetadata('providers', [AjusteKeplerService], SinPuerto);
    expect(meta<Prov | unknown>('providers', SinPuerto).some((p) => (p as Prov).provide === KEPLER_INVENTORY_ADJUSTMENT_SINK_PORT)).toBe(false);
  });
});
