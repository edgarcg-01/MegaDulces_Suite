import { describe, expect, it } from 'vitest';
import { generarClave, hayDesvio, problemaDarUsuario, sugerirUsuario, type FormDarUsuario } from './dar-usuario';

const ok: FormDarUsuario = { perfil: 'cajero', usuario: 'carmen.rios', clave: 'abcd2345', motivo: '' };

describe('[AU.49] Darle usuario', () => {
  it('sugiere nombre.apellido sin acentos ni partículas', () => {
    expect(sugerirUsuario('Carmen Rios Vega Prueba')).toBe('carmen.vega');
    expect(sugerirUsuario('Carmen Rios Vega')).toBe('carmen.rios');
    expect(sugerirUsuario('María José de la Rosa Pérez')).toBe('maria.rosa');
    expect(sugerirUsuario('Ñoño Ávila')).toBe('nono.avila');
    expect(sugerirUsuario('')).toBe('');
    expect(sugerirUsuario(null)).toBe('');
  });

  it('la contraseña inicial: 8 caracteres legibles (sin 0, O, 1, l, I)', () => {
    const c = generarClave();
    expect(c).toMatch(/^[a-z]{4}[2-9]{4}$/);
    expect(c).not.toMatch(/[01olI]/);
    expect(generarClave(() => 0)).toBe('aaaa2222');
  });

  it('listo cuando tiene perfil, usuario válido y contraseña', () => {
    expect(problemaDarUsuario(ok, 'cajero')).toBeNull();
  });

  it('⛔ no deja mandar lo que el servidor rechazaría', () => {
    expect(problemaDarUsuario({ ...ok, perfil: null }, 'cajero')).toMatch(/perfil/);
    expect(problemaDarUsuario({ ...ok, perfil: 'sin_acceso' }, 'cajero')).toMatch(/perfil/);
    expect(problemaDarUsuario({ ...ok, usuario: 'ab' }, 'cajero')).toMatch(/3 a 64/);
    expect(problemaDarUsuario({ ...ok, usuario: 'carmen rios' }, 'cajero')).toMatch(/sin espacios/);
    expect(problemaDarUsuario({ ...ok, clave: '12345' }, 'cajero')).toMatch(/6 caracteres/);
  });

  it('apartarse del perfil del puesto pide motivo (como el servidor)', () => {
    expect(hayDesvio('supervisor_ventas', 'cajero')).toBe(true);
    expect(hayDesvio('cajero', 'cajero')).toBe(false);
    expect(hayDesvio('cajero', null)).toBe(false);
    expect(problemaDarUsuario({ ...ok, perfil: 'supervisor_ventas' }, 'cajero')).toMatch(/propone «cajero»/);
    expect(problemaDarUsuario({ ...ok, perfil: 'supervisor_ventas', motivo: 'cubre la caja y la ruta' }, 'cajero')).toBeNull();
  });
});
