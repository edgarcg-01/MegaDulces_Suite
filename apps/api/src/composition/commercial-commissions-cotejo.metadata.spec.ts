import 'reflect-metadata';
import { CommercialCommissionsModule } from '@megadulces/commercial';
import { Permission } from '@megadulces/platform-core';

/**
 * `[RD.C2.5]` El cotejo agrega un servicio al constructor del controlador de comisiones y tres
 * rutas. Se prueba por la metadata que Nest lee al arrancar: leer pide VER; guardar pide la llave
 * de explicar diferencias, y NO la de ver ni la de calcular (ley 8: una llave por acto).
 */
type Clase = { name: string };

describe('[RD.C2.5] cotejo de solicitudes: el controlador arranca y cada ruta pide su llave', () => {
  const controllers = (Reflect.getMetadata('controllers', CommercialCommissionsModule) ?? []) as Clase[];
  const providers = (Reflect.getMetadata('providers', CommercialCommissionsModule) ?? []) as Clase[];
  const ctrl = controllers.find((c) => c?.name === 'CommercialCommissionsController');
  const metodo = (n: string) => (ctrl as unknown as { prototype: Record<string, unknown> }).prototype[n] as object;

  it('el servicio está registrado y el controlador lo recibe por su clase', () => {
    const svc = providers.find((p) => p?.name === 'CommissionCotejoService');
    expect(svc, 'falta registrar CommissionCotejoService').toBeDefined();
    const tipos = Reflect.getMetadata('design:paramtypes', ctrl!) as Clase[] | undefined;
    expect(Array.isArray(tipos) && tipos.length > 0, 'sin design:paramtypes esta prueba no mide nada').toBe(true);
    expect(tipos).toContain(svc);
  });

  it.each([
    ['cotejo', 'periods/:id/cotejo', Permission.COMMERCIAL_COMMISSIONS_VER],
    ['cotejoPareja', 'periods/:id/cotejo/pairings', Permission.COMMERCIAL_COMMISSIONS_CONCILIAR],
    ['cotejoExplicacion', 'periods/:id/cotejo/explanations', Permission.COMMERCIAL_COMMISSIONS_CONCILIAR],
  ])('%s → %s pide %s, y sólo ésa', (nombre, ruta, llave) => {
    expect(typeof metodo(nombre), `falta el método ${nombre}`).toBe('function');
    expect(Reflect.getMetadata('path', metodo(nombre))).toBe(ruta);
    expect(Reflect.getMetadata('permissions', metodo(nombre))).toEqual([llave]);
  });
});
