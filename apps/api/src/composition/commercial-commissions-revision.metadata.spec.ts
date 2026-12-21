import 'reflect-metadata';
import { CommercialCommissionsModule } from '@megadulces/commercial';
import { Permission } from '@megadulces/platform-core';

/**
 * `[RD.C2.7]` La revisión de Prevención agrega un servicio al constructor del controlador de
 * comisiones y dos rutas. Leer pide VER; revisar pide la llave de revisar, y NO la de aprobar (ley 8:
 * quien autoriza no revisa su propia autorización) ni la de calcular.
 */
type Clase = { name: string };

describe('[RD.C2.7] revisión de Prevención: el controlador arranca y cada ruta pide su llave', () => {
  const controllers = (Reflect.getMetadata('controllers', CommercialCommissionsModule) ?? []) as Clase[];
  const providers = (Reflect.getMetadata('providers', CommercialCommissionsModule) ?? []) as Clase[];
  const ctrl = controllers.find((c) => c?.name === 'CommercialCommissionsController');
  const metodo = (n: string) => (ctrl as unknown as { prototype: Record<string, unknown> }).prototype[n] as object;

  it('el servicio está registrado y el controlador lo recibe por su clase', () => {
    const svc = providers.find((p) => p?.name === 'CommissionRevisionService');
    expect(svc, 'falta registrar CommissionRevisionService').toBeDefined();
    const tipos = Reflect.getMetadata('design:paramtypes', ctrl!) as Clase[] | undefined;
    expect(Array.isArray(tipos) && tipos.length > 0, 'sin design:paramtypes esta prueba no mide nada').toBe(true);
    expect(tipos).toContain(svc);
  });

  it.each([
    ['revision', 'runs/:id/revision', Permission.COMMERCIAL_COMMISSIONS_VER],
    ['revisar', 'runs/:id/revision', Permission.COMMERCIAL_COMMISSIONS_REVISAR],
  ])('%s → %s pide %s, y sólo ésa', (nombre, ruta, llave) => {
    expect(typeof metodo(nombre), `falta el método ${nombre}`).toBe('function');
    expect(Reflect.getMetadata('path', metodo(nombre))).toBe(ruta);
    expect(Reflect.getMetadata('permissions', metodo(nombre))).toEqual([llave]);
  });

  it('aprobar sigue pidiendo la llave de aprobar, no la de revisar', () => {
    expect(Reflect.getMetadata('permissions', metodo('approve'))).toEqual([Permission.COMMERCIAL_COMMISSIONS_APROBAR]);
  });
});
