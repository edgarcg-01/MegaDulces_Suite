import type { AsistenciaPersonas } from './asistencia-persona';
import type { FilaEstancia } from './cruces';
import { conOtraPlaza } from './otra-plaza';

/** `[RH.30.4]` El aviso «marcó en otra plaza», visto desde la plaza que se consulta. */
const U = '00000000-0000-0000-0000-000000000001';
const nombres = new Map([['sede-b', 'Sede B'], ['sede-a', 'Sede A']]);
const fila = (site_code: string, primera: string, ultima: string, marcas: number, fecha = '2026-12-10'): FilaEstancia => ({ user_id: U, site_code, codigo: '7', fecha, primera, ultima, marcas });
const base = { personas: [{ codigo: '7', userId: U, semanas: [] }, { codigo: '8', userId: null, semanas: [] }] } as unknown as AsistenciaPersonas;
const ver = (filas: FilaEstancia[], desde = 'sede-a') => conOtraPlaza(base, desde, filas, nombres).personas[0].otraPlaza;

describe('[RH.30.4] marcó en otra plaza', () => {
  it('⭐ entra aquí y sale en otra: «salida», con plaza y hora', () => {
    expect(ver([fila('sede-a', '08:06:10', '08:06:10', 1), fila('sede-b', '16:09:40', '16:09:40', 1)]))
      .toEqual({ '2026-12-10': [{ site_code: 'sede-b', plaza: 'Sede B', primera: '16:09', ultima: '16:09', marcas: 1, momento: 'salida' }] });
  });
  it('visto desde la otra plaza, el mismo día es «entrada»', () => {
    expect(ver([fila('sede-a', '08:06:10', '08:06:10', 1), fila('sede-b', '16:09:40', '16:09:40', 1)], 'sede-b')?.['2026-12-10'][0]).toMatchObject({ plaza: 'Sede A', momento: 'entrada' });
  });
  it('a media jornada = «durante»; por fuera de los dos lados = «ambas»; sin checar aquí = «todo»', () => {
    const m = (f: FilaEstancia[]) => ver(f)?.['2026-12-10'][0].momento;
    expect(m([fila('sede-a', '08:00:00', '17:00:00', 2), fila('sede-b', '12:00:00', '12:00:00', 1)])).toBe('durante');
    expect(m([fila('sede-a', '12:00:00', '13:00:00', 2), fila('sede-b', '08:00:00', '17:00:00', 2)])).toBe('ambas');
    expect(m([fila('sede-b', '08:00:00', '17:00:00', 2)])).toBe('todo');
  });
  it('⛔ NEGATIVA — los relojes de una misma sede no son otra plaza, y otro día no se mezcla', () => {
    expect(ver([fila('corporativo', '08:00:00', '17:00:00', 2), fila('corporativo-comida', '14:00:00', '15:00:00', 2)], 'corporativo')).toBeUndefined();
    expect(ver([fila('sede-a', '08:00:00', '17:00:00', 2, '2026-12-11'), fila('sede-b', '08:00:00', '17:00:00', 2)])?.['2026-12-11']).toBeUndefined();
  });
  it('⛔ NEGATIVA — quien no tiene cuenta ligada no recibe aviso, y el resto del reporte no cambia', () => {
    const r = conOtraPlaza(base, 'sede-a', [fila('sede-b', '16:00:00', '16:00:00', 1)], nombres);
    expect(r.personas[1]).toBe(base.personas[1]);
    expect(r.personas[0].semanas).toBe(base.personas[0].semanas);
  });
});
