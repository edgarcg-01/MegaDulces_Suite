import { describe, expect, it } from 'vitest';
import { diasDe, lecturaDeEstado } from './persona-asistencia.component';

describe('[AU.41] Asistencia en la ficha de Personas', () => {
  it('lee los estados con las mismas palabras que RH › Incidencias', () => {
    expect(lecturaDeEstado('capturada')).toEqual({ label: 'Por calificar', tono: 'warn' });
    expect(lecturaDeEstado('calificada').label).toBe('Cuenta');
    expect(lecturaDeEstado('cerrada').label).toBe('Cuenta');
    expect(lecturaDeEstado('auditada').label).toBe('Cuenta');
    expect(lecturaDeEstado('rechazada')).toEqual({ label: 'Rechazada', tono: 'bad' });
  });

  it('un estado desconocido se muestra tal cual, sin inventarle una lectura', () => {
    expect(lecturaDeEstado('anulada')).toEqual({ label: 'anulada', tono: 'mut' });
  });

  it('cuenta los días que cubre, inclusive', () => {
    expect(diasDe({ date_from: '2026-11-17', date_to: '2026-11-21' })).toBe(5);
    expect(diasDe({ date_from: '2026-12-03', date_to: '2026-12-03' })).toBe(1);
    // cruza de mes
    expect(diasDe({ date_from: '2026-10-30', date_to: '2026-11-02' })).toBe(4);
  });

  it('fechas rotas o al revés cuentan 1, no negativos ni NaN', () => {
    expect(diasDe({ date_from: '2026-12-05', date_to: '2026-12-01' })).toBe(1);
    expect(diasDe({ date_from: 'x', date_to: '2026-12-01' })).toBe(1);
  });
});
