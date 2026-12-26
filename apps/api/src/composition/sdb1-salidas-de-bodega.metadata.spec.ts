import 'reflect-metadata';
import { CommercialBodegaExitsModule, CommercialReceivingModule } from '@megadulces/commercial';
import { Permission } from '@megadulces/platform-core';

/**
 * `[SDB.1]` Salidas de bodega es un submódulo propio de Almacén, no una parte de la recepción ni del inventario. Se
 * prueba por la metadata que Nest lee al arrancar (`design:paramtypes`, llaves por método), no por un regex sobre el
 * texto. Vive en `apps/api` porque aquí se compila con `decoratorMetadata`.
 */
type Clase = { name: string };
const PERMISSIONS_KEY = 'permissions';
const ANY_PERMISSIONS_KEY = 'any_permissions';

const de = (modulo: object, clave: string) => (Reflect.getMetadata(clave, modulo) ?? []) as Clase[];
const por = (lista: Clase[], nombre: string) => lista.find((c) => c?.name === nombre);

describe('[SDB.1] Salidas de bodega arranca como submódulo propio', () => {
  const controllers = de(CommercialBodegaExitsModule, 'controllers');
  const providers = de(CommercialBodegaExitsModule, 'providers');
  const ctrl = () => por(controllers, 'SalidasDeBodegaController') as unknown as { prototype: Record<string, unknown> };

  it('su controlador y su servicio viven en su módulo, no en el de la recepción', () => {
    expect(por(controllers, 'SalidasDeBodegaController'), 'falta el controlador').toBeDefined();
    expect(por(providers, 'SalidasDeBodegaService'), 'falta el servicio').toBeDefined();
    expect(por(de(CommercialReceivingModule, 'controllers'), 'SalidasDeBodegaController')).toBeUndefined();
    expect(por(de(CommercialReceivingModule, 'providers'), 'SalidasDeBodegaService')).toBeUndefined();
  });

  it('publica su servicio, para que el inventario y las caducidades lo lean después', () => {
    expect(por(de(CommercialBodegaExitsModule, 'exports'), 'SalidasDeBodegaService')).toBeDefined();
  });

  it('la búsqueda del producto es la de la recepción, que ese módulo publica (una sola pieza, ley 9)', () => {
    expect(por(de(CommercialBodegaExitsModule, 'imports'), 'CommercialReceivingModule')).toBeDefined();
    expect(por(de(CommercialReceivingModule, 'exports'), 'ReceivingBoxesService')).toBeDefined();
    const tipos = Reflect.getMetadata('design:paramtypes', por(providers, 'SalidasDeBodegaService')!) as Clase[] | undefined;
    expect(tipos?.map((t) => t?.name)).toEqual(['TenantKnexService', 'TenantContextService', 'ScopeService', 'ReceivingBoxesService']);
  });

  it('el controlador recibe el servicio por su CLASE', () => {
    const tipos = Reflect.getMetadata('design:paramtypes', ctrl()) as Clase[] | undefined;
    expect(Array.isArray(tipos) && tipos.length === 1, 'sin design:paramtypes esta prueba no mide nada').toBe(true);
    expect(tipos![0]).toBe(por(providers, 'SalidasDeBodegaService'));
  });

  it('escribir pide la llave de registrar; leer, cualquiera de las dos', () => {
    const llave = (clave: string, m: string) => Reflect.getMetadata(clave, ctrl().prototype[m] as object) as string[] | undefined;
    for (const m of ['productos', 'registrar', 'cancelar']) {
      expect(llave(PERMISSIONS_KEY, m), m).toEqual([Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR]);
    }
    for (const m of ['sucursales', 'delDia']) {
      expect(llave(ANY_PERMISSIONS_KEY, m), m).toEqual([Permission.ALMACEN_SALIDAS_BODEGA_REGISTRAR, Permission.ALMACEN_SALIDAS_BODEGA_VER]);
    }
  });
});
