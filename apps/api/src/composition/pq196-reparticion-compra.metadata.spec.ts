import 'reflect-metadata';
import { CommercialReplenishmentModule } from '@megadulces/commercial';
import { Permission } from '@megadulces/platform-core';

/**
 * ⛔ `[PQ.196]` Regla 30 del protocolo de PR: controlador y servicio NUEVOS dentro de un módulo que ya existía. Se
 * prueba por `design:paramtypes` —lo que Nest lee al arrancar—, no por un regex sobre el texto. Vive en `apps/api`
 * porque aquí se compila con `decoratorMetadata`.
 */
type Clase = { name: string };
const PERMISSIONS_KEY = 'permissions';
const PATH_KEY = 'path';

describe('[PQ.196] CommercialReplenishmentModule arranca con la repartición de la compra', () => {
  const controllers = (Reflect.getMetadata('controllers', CommercialReplenishmentModule) ?? []) as Clase[];
  const providers = (Reflect.getMetadata('providers', CommercialReplenishmentModule) ?? []) as Clase[];
  const por = (lista: Clase[], nombre: string) => lista.find((c) => c?.name === nombre);
  const ctrl = () => por(controllers, 'ReparticionCompraController') as unknown as { prototype: Record<string, unknown> };

  it('registra su controlador y su servicio, sin perder los que ya estaban', () => {
    expect(por(controllers, 'ReparticionCompraController'), 'falta el controlador').toBeDefined();
    expect(por(providers, 'ReparticionCompraService'), 'falta el servicio').toBeDefined();
    for (const c of ['CommercialReplenishmentController', 'OcCancelacionController', 'SucursalPendientesController']) {
      expect(por(controllers, c), `se perdió ${c}`).toBeDefined();
    }
  });

  it('el controlador recibe el servicio por su CLASE', () => {
    const tipos = Reflect.getMetadata('design:paramtypes', ctrl()) as Clase[] | undefined;
    expect(Array.isArray(tipos) && tipos.length === 1, 'sin design:paramtypes esta prueba no mide nada').toBe(true);
    expect(tipos![0]).toBe(por(providers, 'ReparticionCompraService'));
  });

  it('el servicio pide TenantKnexService, TenantContextService y ScopeService por clase (módulos @Global)', () => {
    const tipos = Reflect.getMetadata('design:paramtypes', por(providers, 'ReparticionCompraService')!) as Clase[] | undefined;
    expect(tipos?.map((t) => t?.name)).toEqual(['TenantKnexService', 'TenantContextService', 'ScopeService']);
  });

  it('cada ruta pide el permiso con que Compras ya ve la requisición y la orden (plan §22.3)', () => {
    const meta = (m: string, k: string) => Reflect.getMetadata(k, ctrl().prototype[m] as object) as unknown;
    expect(meta('porRequisicion', PATH_KEY)).toBe('requisitions/:id/allocation');
    expect(meta('porRequisicion', PERMISSIONS_KEY)).toEqual([Permission.COMPRAS_REQUISICIONES_VER]);
    expect(meta('porOrden', PATH_KEY)).toBe('open-purchase-orders/:sucursal/:folio/allocation');
    expect(meta('porOrden', PERMISSIONS_KEY)).toEqual([Permission.COMPRAS_PEDIDO_VER]);
  });
});
