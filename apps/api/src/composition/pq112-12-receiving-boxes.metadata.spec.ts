import 'reflect-metadata';
import { CommercialReceivingModule } from '@megadulces/commercial';
import { Permission } from '@megadulces/platform-core';

/**
 * ⛔ `[PQ.112.12]` Regla 30 del protocolo de PR: controlador y servicio NUEVOS dentro de un módulo que ya existía. Se
 * prueba por `design:paramtypes` —lo que Nest lee al arrancar—, no por un regex sobre el texto. Vive en `apps/api`
 * porque aquí se compila con `decoratorMetadata`.
 */
type Clase = { name: string };
const PERMISSIONS_KEY = 'permissions';
const PATH_KEY = 'path';

describe('[PQ.112.12] CommercialReceivingModule arranca con las cajas con número', () => {
  const controllers = (Reflect.getMetadata('controllers', CommercialReceivingModule) ?? []) as Clase[];
  const providers = (Reflect.getMetadata('providers', CommercialReceivingModule) ?? []) as Clase[];
  const por = (lista: Clase[], nombre: string) => lista.find((c) => c?.name === nombre);
  const ctrl = () => por(controllers, 'ReceivingBoxesController') as unknown as { prototype: Record<string, unknown> };

  it('registra su controlador y su servicio, sin perder los que ya estaban', () => {
    expect(por(controllers, 'ReceivingBoxesController'), 'falta el controlador').toBeDefined();
    expect(por(providers, 'ReceivingBoxesService'), 'falta el servicio').toBeDefined();
    for (const c of ['ReceivingAuditorController', 'ReceivingSessionController', 'ReceivingClaimsController', 'BoxLabelsController']) {
      expect(por(controllers, c), `se perdió ${c}`).toBeDefined();
    }
  });

  it('el controlador recibe el servicio por su CLASE', () => {
    const tipos = Reflect.getMetadata('design:paramtypes', ctrl()) as Clase[] | undefined;
    expect(Array.isArray(tipos) && tipos.length === 1, 'sin design:paramtypes esta prueba no mide nada').toBe(true);
    expect(tipos![0]).toBe(por(providers, 'ReceivingBoxesService'));
  });

  it('el servicio pide TenantKnexService, TenantContextService y ScopeService por clase (módulos @Global)', () => {
    const tipos = Reflect.getMetadata('design:paramtypes', por(providers, 'ReceivingBoxesService')!) as Clase[] | undefined;
    expect(tipos?.map((t) => t?.name)).toEqual(['TenantKnexService', 'TenantContextService', 'ScopeService']);
  });

  it('las ocho rutas piden la clave de etiquetar cajas, que ya está repartida', () => {
    const llave = (m: string) => Reflect.getMetadata(PERMISSIONS_KEY, ctrl().prototype[m] as object) as string[] | undefined;
    for (const m of ['registrar', 'delDia', 'productos', 'rollo', 'caja', 'reimprimir', 'corregirCaducidad', 'anular']) {
      expect(llave(m), m).toEqual([Permission.ALMACEN_ETIQUETAS_CAJA]);
    }
  });

  it('«roll» y «products» se declaran antes que «:numero»: si no, Nest mandaría /roll a buscar la caja «roll»', () => {
    const metodos = Object.getOwnPropertyNames(ctrl().prototype).filter((m) => m !== 'constructor');
    const rutas = metodos.map((m) => Reflect.getMetadata(PATH_KEY, ctrl().prototype[m] as object) as string);
    expect(rutas.indexOf('roll')).toBeGreaterThanOrEqual(0);
    expect(rutas.indexOf('roll')).toBeLessThan(rutas.indexOf(':numero'));
    expect(rutas.indexOf('products')).toBeGreaterThanOrEqual(0);
    expect(rutas.indexOf('products')).toBeLessThan(rutas.indexOf(':numero'));
  });
});
