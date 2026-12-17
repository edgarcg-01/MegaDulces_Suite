import type { AsistenciaPersonas } from './asistencia-persona';
import type { FilaEstancia } from './cruces';
import { conOtraPlaza } from './otra-plaza';

/** `[RH.30.8]` Quien terminó el día en otra plaza no «salió antes»: no se le propone usar horas extra por ese día. */
const U = '00000000-0000-0000-0000-000000000001';
const F = '2026-12-10';
const nombres = new Map([['sede-b', 'Sede B']]);
const fila = (site_code: string, primera: string, ultima: string, marcas: number): FilaEstancia => ({ user_id: U, site_code, codigo: '7', fecha: F, primera, ultima, marcas });
const base = () => ({ personas: [{ codigo: '7', userId: U, semanas: [{ dias: [{ fecha: F, faltoPorSalirMin: 180 }, { fecha: '2026-12-11', faltoPorSalirMin: 60 }] }] }] }) as unknown as AsistenciaPersonas;
const dias = (filas: FilaEstancia[]) => conOtraPlaza(base(), 'sede-a', filas, nombres).personas[0].semanas[0].dias;

describe('[RH.30.8] terminó en otra plaza', () => {
  it('⭐ su última checada fue en otra plaza («salida» o «ambas»): ese día ya no propone horas extra', () => {
    expect(dias([fila('sede-a', '08:00:00', '15:00:00', 4), fila('sede-b', '18:00:00', '18:00:00', 1)])[0].faltoPorSalirMin).toBeUndefined();
    expect(dias([fila('sede-a', '12:00:00', '13:00:00', 2), fila('sede-b', '08:00:00', '18:00:00', 2)])[0].faltoPorSalirMin).toBeUndefined();
  });
  it('⛔ NEGATIVA — pasó por otra plaza a media jornada o al entrar, pero salió aquí: se queda', () => {
    expect(dias([fila('sede-a', '08:00:00', '15:00:00', 4), fila('sede-b', '11:00:00', '11:00:00', 1)])[0].faltoPorSalirMin).toBe(180);
    expect(dias([fila('sede-a', '09:00:00', '15:00:00', 4), fila('sede-b', '07:00:00', '07:00:00', 1)])[0].faltoPorSalirMin).toBe(180);
  });
  it('⛔ NEGATIVA — otro día de la misma semana no se toca', () => {
    expect(dias([fila('sede-a', '08:00:00', '15:00:00', 4), fila('sede-b', '18:00:00', '18:00:00', 1)])[1].faltoPorSalirMin).toBe(60);
  });
});
