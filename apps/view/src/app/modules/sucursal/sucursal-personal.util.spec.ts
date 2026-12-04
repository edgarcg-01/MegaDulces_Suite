import { describe, expect, it } from 'vitest';
import { FORM_VACIO, cuerpoDelRegistro, destinoDeSucursal, haceCuanto, type FormRegistro } from './sucursal-personal.util';

const ok: FormRegistro = { ...FORM_VACIO, nombre: 'Juan Pérez Ruiz', puesto: 'cajero', seccion: 'PISO DE VENTA', entrada: '08:00', salida: '17:00' };

describe('[AU.46] Completar registro en la sucursal', () => {
  it('alguien nuevo: nombre, puesto, sección y horario', () => {
    expect(cuerpoDelRegistro(ok)).toEqual({ body: {
      nombre: 'Juan Pérez Ruiz', puesto_code: 'cajero', seccion: 'PISO DE VENTA',
      horario: { starts_at: '08:00', ends_at: '17:00', lunch_minutes: 60, works_saturday: false },
    } });
  });

  it('alguien que ya existe: no manda nombre ni puesto (no se crea otra persona)', () => {
    const r = cuerpoDelRegistro({ ...ok, quien: 'u-1', nombre: '', puesto: null });
    expect(r).toEqual({ body: { user_id: 'u-1', seccion: 'PISO DE VENTA', horario: expect.any(Object) } });
  });

  it('sábado: sólo si trabaja, y con sus horas', () => {
    const r = cuerpoDelRegistro({ ...ok, sabado: true, sabEntrada: '09:00', sabSalida: '14:00' });
    expect('body' in r && r.body.horario).toMatchObject({ works_saturday: true, saturday_starts_at: '09:00', saturday_ends_at: '14:00' });
    expect(cuerpoDelRegistro({ ...ok, sabado: true })).toEqual({ error: expect.stringMatching(/sábado/) });
  });

  it('⛔ lo que rebotaría en el servidor no se manda', () => {
    expect(cuerpoDelRegistro({ ...ok, nombre: 'Juan' })).toEqual({ error: expect.stringMatching(/nombre completo/) });
    expect(cuerpoDelRegistro({ ...ok, puesto: null })).toEqual({ error: expect.stringMatching(/puesto/) });
    expect(cuerpoDelRegistro({ ...ok, seccion: '  ' })).toEqual({ error: expect.stringMatching(/departamento/) });
    expect(cuerpoDelRegistro({ ...ok, entrada: '' })).toEqual({ error: expect.stringMatching(/entrada/) });
    expect(cuerpoDelRegistro({ ...ok, entrada: '17:00', salida: '08:00' })).toEqual({ error: expect.stringMatching(/después/) });
    expect(cuerpoDelRegistro({ ...ok, comida: -5 })).toEqual({ error: expect.stringMatching(/minutos/) });
    expect(cuerpoDelRegistro({ ...ok, comida: 30.5 })).toEqual({ error: expect.stringMatching(/minutos/) });
  });

  it('hace cuánto checó', () => {
    const ahora = new Date('2026-12-03T18:00:00Z');
    expect(haceCuanto(null, ahora)).toBe('sin checadas');
    expect(haceCuanto('2026-12-03T17:30:00Z', ahora)).toBe('hace 30 min');
    expect(haceCuanto('2026-12-03T13:00:00Z', ahora)).toBe('hace 5 h');
    expect(haceCuanto('2026-12-02T16:00:00Z', ahora)).toBe('ayer');
    expect(haceCuanto('2026-11-29T18:00:00Z', ahora)).toBe('hace 4 días');
  });
});

describe('[AU.47] /sucursal abre lo que la persona puede abrir', () => {
  const con = (...k: string[]) => (llave: string) => k.includes(llave);
  it('con Pendientes (las encargadas en prod) abre Pendientes', () => {
    expect(destinoDeSucursal(con('SUCURSAL_PENDIENTES_VER', 'HR_PREREGISTRO_CAPTURAR'))).toBe('pendientes');
    expect(destinoDeSucursal(con('SUCURSAL_PENDIENTES_VER'))).toBe('pendientes');
  });
  it('⛔ sólo con la llave del pre-registro NO rebota en Pendientes: abre Personal', () => {
    expect(destinoDeSucursal(con('HR_PREREGISTRO_CAPTURAR'))).toBe('personal');
  });
  it('sin ninguna, Pendientes (y su guard decide)', () => {
    expect(destinoDeSucursal(con())).toBe('pendientes');
  });
});
