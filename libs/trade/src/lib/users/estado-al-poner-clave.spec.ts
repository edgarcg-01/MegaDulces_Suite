import { estadoAlPonerClave } from './estado-al-poner-clave';

/**
 * `[AU.46]` Medido en local: sin esta regla, una invitada con contraseña seguía `invited` / `activo=false` y el login
 * la rechazaba. La prueba contra base (`attendance-preregistro.db.spec`) la ejerce entera; ésta corre en el CI.
 */
describe('[AU.46] poner contraseña a una cuenta invitada', () => {
  it('invitada + contraseña → activa', () => {
    expect(estadoAlPonerClave({ password: 'abcd2345', status: undefined, activo: undefined, actual: 'invited' })).toBe('active');
  });

  it('sin contraseña no se toca el estado', () => {
    expect(estadoAlPonerClave({ password: undefined, status: undefined, activo: undefined, actual: 'invited' })).toBeUndefined();
    expect(estadoAlPonerClave({ password: '', status: undefined, activo: undefined, actual: 'invited' })).toBeUndefined();
  });

  it('⛔ una suspendida o dada de baja NO revive por resetearle la contraseña', () => {
    expect(estadoAlPonerClave({ password: 'x123456', status: undefined, activo: undefined, actual: 'suspended' })).toBeUndefined();
    expect(estadoAlPonerClave({ password: 'x123456', status: undefined, activo: undefined, actual: 'terminated' })).toBeUndefined();
    expect(estadoAlPonerClave({ password: 'x123456', status: undefined, activo: undefined, actual: 'active' })).toBeUndefined();
  });

  it('si el pedido dice algo del estado, manda el pedido', () => {
    expect(estadoAlPonerClave({ password: 'x123456', status: 'suspended', activo: undefined, actual: 'invited' })).toBeUndefined();
    expect(estadoAlPonerClave({ password: 'x123456', status: undefined, activo: false, actual: 'invited' })).toBeUndefined();
  });
});
