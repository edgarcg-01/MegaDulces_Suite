import { describe, expect, it } from 'vitest';
import { motivoDeFalla } from './motivo-de-falla';

describe('[PGP.122.24] motivoDeFalla — por qué no se pudo, sin el «permiso de inventario» de bodega', () => {
  it('el 403 de la regla se dice tal cual lo explicó el servidor', () => {
    const e = { status: 403, error: { message: 'Esta solicitud ya se escribió en Kepler: no se corrige.' } };
    expect(motivoDeFalla(e, 'corregir el proyecto')).toBe('Esta solicitud ya se escribió en Kepler: no se corrige.');
  });

  it('el 403 del candado de permisos se dice en llano, con la acción', () => {
    // El texto literal de `roles.guard` (libs/platform-core).
    const e = { status: 403, error: { message: 'No tienes los permisos dinámicos necesarios.' } };
    expect(motivoDeFalla(e, 'corregir el proyecto'))
      .toBe('Tu usuario no tiene permiso para corregir el proyecto. Pídeselo a un administrador.');
  });

  it('un 403 con cuerpo HTML (el proxy) no escupe la página', () => {
    const e = { status: 403, error: '<!DOCTYPE html><html>Forbidden</html>' };
    const t = motivoDeFalla(e, 'leer la solicitud');
    expect(t).toBe('Tu usuario no tiene permiso para leer la solicitud. Pídeselo a un administrador.');
    expect(t).not.toMatch(/inventario/);
  });

  it('lo que no es 403 lo dice motivoHttp (sin respuesta: la conexión)', () => {
    expect(motivoDeFalla({ status: 0 }, 'corregir el proyecto')).toMatch(/^No hubo respuesta del servidor al corregir el proyecto/);
  });
});
