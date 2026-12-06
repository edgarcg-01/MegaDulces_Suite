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

/**
 * ⛔ `[GZ.3b]` — Lo mismo para la pantalla de Gastos (`/finanzas/gastos-tablero`), que sale de
 * `CommercialAnalyticsController`. Acá el riesgo es mayor: es un controlador con 5 dependencias
 * previas y ~70 endpoints, así que una 6ª mal puesta no tira una pantalla, tira el módulo.
 */
describe('[GZ.3b] CommercialAnalyticsController: el alcance de Gastos arranca', () => {
  // El barrel de `@megadulces/commercial` es grande: se importa UNA vez, con holgura. Sin esto
  // la prueba falla por el reloj y se lee como un defecto del alcance, que es lo contrario.
  let mod: Record<string, unknown>;
  beforeAll(async () => { mod = (await import('@megadulces/commercial')) as Record<string, unknown>; }, 120_000);

  it('ScopeService es la 6ª dependencia, por su CLASE y al final', () => {
    // El barrel exporta el MÓDULO, no el controlador: se toma de `controllers`, que es
    // exactamente la lista de la que Nest instancia — no una copia que pueda divergir.
    const ctrls = (Reflect.getMetadata('controllers', mod['CommercialAnalyticsModule'] as object) ?? []) as Clase[];
    const ctrl = ctrls.find((c) => c?.name === 'CommercialAnalyticsController');
    expect(ctrl, 'el módulo ya no declara CommercialAnalyticsController').toBeTruthy();
    const tipos = Reflect.getMetadata('design:paramtypes', ctrl as object) as Clase[] | undefined;
    expect(Array.isArray(tipos) && tipos.length === 6, `sin design:paramtypes esta prueba no mide nada (${tipos?.length})`).toBe(true);
    expect(tipos?.[5]?.name).toBe('ScopeService');
  });

  it('su módulo importa ScopeModule', () => {
    const imports = ((Reflect.getMetadata('imports', mod['CommercialAnalyticsModule'] as object) ?? []) as Clase[]).map((m) => m?.name);
    expect(imports).toContain('ScopeModule');
  });
});
