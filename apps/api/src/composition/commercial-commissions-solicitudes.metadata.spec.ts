import 'reflect-metadata';
import { CommercialCommissionsModule } from '@megadulces/commercial';
import { Permission } from '@megadulces/platform-core';

/**
 * `[RD.C2.4]` El ensayo de solicitudes agrega un servicio al constructor del controlador de
 * comisiones y una ruta nueva. Se prueba por la metadata que Nest lee al arrancar, no por el texto.
 */
type Clase = { name: string };

describe('[RD.C2.4] solicitudes tecleadas: el controlador arranca y la ruta pide VER', () => {
  const controllers = (Reflect.getMetadata('controllers', CommercialCommissionsModule) ?? []) as Clase[];
  const providers = (Reflect.getMetadata('providers', CommercialCommissionsModule) ?? []) as Clase[];
  const ctrl = controllers.find((c) => c?.name === 'CommercialCommissionsController');

  it('el servicio está registrado y el controlador lo recibe por su clase', () => {
    const svc = providers.find((p) => p?.name === 'CommissionSolicitudesService');
    expect(svc, 'falta registrar CommissionSolicitudesService').toBeDefined();
    const tipos = Reflect.getMetadata('design:paramtypes', ctrl!) as Clase[] | undefined;
    expect(Array.isArray(tipos) && tipos.length > 0, 'sin design:paramtypes esta prueba no mide nada').toBe(true);
    expect(tipos).toContain(svc);
  });

  it('GET periods/:id/solicitudes-tecleadas pide la llave de ver comisiones, y sólo ésa', () => {
    const metodo = (ctrl as unknown as { prototype: Record<string, unknown> }).prototype['solicitudesTecleadas'];
    expect(typeof metodo, 'falta el método').toBe('function');
    expect(Reflect.getMetadata('path', metodo as object)).toBe('periods/:id/solicitudes-tecleadas');
    expect(Reflect.getMetadata('permissions', metodo as object)).toEqual([Permission.COMMERCIAL_COMMISSIONS_VER]);
  });
});
