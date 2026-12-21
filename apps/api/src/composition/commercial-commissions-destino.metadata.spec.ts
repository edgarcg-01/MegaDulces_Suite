import 'reflect-metadata';
import { CommercialCommissionsModule } from '@megadulces/commercial';
import { Permission } from '@megadulces/platform-core';

/**
 * `[RD.C2.6]` El destino de las solicitudes agrega un servicio al constructor del controlador de
 * comisiones y tres rutas. Leer y el catálogo piden VER; decidir pide la llave de imputar, y NO la
 * de explicar diferencias ni la de calcular (ley 8: una llave por acto).
 */
type Clase = { name: string };

describe('[RD.C2.6] destino de las solicitudes: el controlador arranca y cada ruta pide su llave', () => {
  const controllers = (Reflect.getMetadata('controllers', CommercialCommissionsModule) ?? []) as Clase[];
  const providers = (Reflect.getMetadata('providers', CommercialCommissionsModule) ?? []) as Clase[];
  const ctrl = controllers.find((c) => c?.name === 'CommercialCommissionsController');
  const metodo = (n: string) => (ctrl as unknown as { prototype: Record<string, unknown> }).prototype[n] as object;

  it('el servicio está registrado y el controlador lo recibe por su clase', () => {
    const svc = providers.find((p) => p?.name === 'CommissionDestinoService');
    expect(svc, 'falta registrar CommissionDestinoService').toBeDefined();
    const tipos = Reflect.getMetadata('design:paramtypes', ctrl!) as Clase[] | undefined;
    expect(Array.isArray(tipos) && tipos.length > 0, 'sin design:paramtypes esta prueba no mide nada').toBe(true);
    expect(tipos).toContain(svc);
  });

  it.each([
    ['destinos', 'periods/:id/destinos', Permission.COMMERCIAL_COMMISSIONS_VER],
    ['destinosCatalogo', 'periods/:id/destinos/catalogo', Permission.COMMERCIAL_COMMISSIONS_VER],
    ['guardarDestino', 'periods/:id/destinos', Permission.COMMERCIAL_COMMISSIONS_IMPUTAR],
  ])('%s → %s pide %s, y sólo ésa', (nombre, ruta, llave) => {
    expect(typeof metodo(nombre), `falta el método ${nombre}`).toBe('function');
    expect(Reflect.getMetadata('path', metodo(nombre))).toBe(ruta);
    expect(Reflect.getMetadata('permissions', metodo(nombre))).toEqual([llave]);
  });
});
