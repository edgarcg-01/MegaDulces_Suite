import 'reflect-metadata';
import { FinanceExpenseComprobacionesModule, ExpenseComprobacionesService } from '@megadulces/finance';

/**
 * ⛔ `[GZ.3]` — **Lo que se rompe al tocar un constructor de Nest es el ARRANQUE**, y eso no lo
 * ven `nx build`, ni vitest, ni el CI (#414 tiró la API en prod con el CI en verde). El alcance
 * por sucursal le agregó a `ExpenseComprobacionesService` su 6ª dependencia, `ScopeService`, y
 * **antes del `@Optional()` del gateway**: una dependencia nueva puesta después de un parámetro
 * opcional arranca con `undefined` y falla en la primera consulta, no al arrancar.
 *
 * Se prueba por `design:paramtypes`, que es lo que Nest lee al instanciar.
 */
type Clase = { name: string };

describe('[GZ.3] FinanceExpenseComprobacionesModule: el alcance por sucursal arranca', () => {
  it('el servicio recibe ScopeService por su CLASE, y el gateway opcional queda al final', () => {
    const tipos = Reflect.getMetadata('design:paramtypes', ExpenseComprobacionesService) as Clase[] | undefined;
    // Sin `emitDecoratorMetadata` esto vendría vacío y la prueba no mediría nada: se dice.
    expect(Array.isArray(tipos) && tipos.length === 7, `sin design:paramtypes esta prueba no mide nada (${tipos?.length})`).toBe(true);
    expect(tipos?.map((t) => t?.name)).toEqual([
      'TenantKnexService', 'TenantContextService', 'CloudinaryService', 'ObjectStorageService',
      'LlmExtractorService', 'ScopeService', 'ComprobacionGastosGateway',
    ]);
  });

  it('el módulo importa ScopeModule, para que un spec que lo monte solo tenga el proveedor', () => {
    const imports = ((Reflect.getMetadata('imports', FinanceExpenseComprobacionesModule) ?? []) as Clase[])
      .map((m) => m?.name);
    expect(imports).toContain('ScopeModule');
  });
});
