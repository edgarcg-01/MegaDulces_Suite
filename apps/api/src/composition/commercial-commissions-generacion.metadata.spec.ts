import 'reflect-metadata';
import { CommercialCommissionsModule } from '@megadulces/commercial';
import { COMMISSION_EXPENSE_REQUEST_PORT } from '@megadulces/contracts';
import { CommissionExpenseRequestAdapter } from '@megadulces/finance';
import { Permission } from '@megadulces/platform-core';
import { CommissionExpenseRequestBindingModule } from './commission-expense-request.binding.module';

/**
 * `[RD.C2.8]` Autorizar genera las solicitudes: el controlador recibe el servicio nuevo, sus dos rutas piden su llave
 * (ver para leer, aprobar para reintentar) y la puerta de Finanzas está ligada en la composición.
 */
type Clase = { name: string };

describe('[RD.C2.8] la generación de solicitudes: el controlador arranca y la puerta está ligada', () => {
  const controllers = (Reflect.getMetadata('controllers', CommercialCommissionsModule) ?? []) as Clase[];
  const providers = (Reflect.getMetadata('providers', CommercialCommissionsModule) ?? []) as Clase[];
  const ctrl = controllers.find((c) => c?.name === 'CommercialCommissionsController');
  const metodo = (n: string) => (ctrl as unknown as { prototype: Record<string, unknown> }).prototype[n] as object;

  it('el servicio está registrado y el controlador lo recibe por su clase', () => {
    const svc = providers.find((p) => p?.name === 'CommissionGeneracionService');
    expect(svc, 'falta registrar CommissionGeneracionService').toBeDefined();
    const tipos = Reflect.getMetadata('design:paramtypes', ctrl!) as Clase[] | undefined;
    expect(Array.isArray(tipos) && tipos.length > 0, 'sin design:paramtypes esta prueba no mide nada').toBe(true);
    expect(tipos).toContain(svc);
  });

  it.each([
    ['solicitudesGeneradas', 'runs/:id/solicitudes-generadas', Permission.COMMERCIAL_COMMISSIONS_VER],
    ['reintentarSolicitudes', 'runs/:id/solicitudes-generadas/reintentar', Permission.COMMERCIAL_COMMISSIONS_APROBAR],
    ['approve', 'runs/:id/approve', Permission.COMMERCIAL_COMMISSIONS_APROBAR],
  ])('%s → %s pide %s, y sólo ésa', (nombre, ruta, llave) => {
    expect(typeof metodo(nombre), `falta el método ${nombre}`).toBe('function');
    expect(Reflect.getMetadata('path', metodo(nombre))).toBe(ruta);
    expect(Reflect.getMetadata('permissions', metodo(nombre))).toEqual([llave]);
  });

  it('la composición liga el puerto con el adaptador de Finanzas y lo exporta global', () => {
    const p = (Reflect.getMetadata('providers', CommissionExpenseRequestBindingModule) ?? []) as Array<{ provide?: unknown; useExisting?: unknown }>;
    expect(p).toContainEqual({ provide: COMMISSION_EXPENSE_REQUEST_PORT, useExisting: CommissionExpenseRequestAdapter });
    expect(Reflect.getMetadata('exports', CommissionExpenseRequestBindingModule)).toContain(COMMISSION_EXPENSE_REQUEST_PORT);
    expect(Reflect.getMetadata('__module:global__', CommissionExpenseRequestBindingModule)).toBe(true);
  });
});
