import { describe, expect, it } from 'vitest';
import { avisoDelPulso, quienResponde } from './seguimiento.logic';
import type { FollowUpListSummary } from './seguimiento.api';

type Lista = Pick<FollowUpListSummary, 'owners' | 'pulse' | 'days_overdue' | 'captured'>;
const base: Lista = { owners: [], pulse: 'en_curso', days_overdue: null, captured: 0 };
const veronica = [{ user_id: 'u1', name: 'Veronica Magana Corona' }];

describe('quienResponde (DS22)', () => {
  it('con un encargado, lo nombra', () => {
    expect(quienResponde({ owners: veronica })).toBe('Responde Veronica Magana Corona.');
  });

  it('con dos, nombra a los dos: en prod la 01 y la 05 tienen dos encargadas', () => {
    expect(quienResponde({ owners: [{ user_id: 'a', name: 'Monica Mejia Sanchez' }, { user_id: 'b', name: 'Lopez Galvan Cynthia Judith' }] }))
      .toBe('Responden Monica Mejia Sanchez y Lopez Galvan Cynthia Judith.');
  });

  it('⛔ sin encargado anotado lo DECLARA: no inventa un responsable', () => {
    expect(quienResponde({ owners: [] })).toBe('Esta sucursal no tiene encargado anotado.');
    expect(quienResponde({ owners: [{ user_id: 'x', name: null }] })).toBe('Esta sucursal no tiene encargado anotado.');
  });
});

describe('avisoDelPulso (DS23)', () => {
  it('⛔ EL CASO DE LA PIEDAD: venció sin una sola captura, y el aviso lo dice en rojo', () => {
    const a = avisoDelPulso({ ...base, owners: veronica, pulse: 'vencida_sin_empezar', days_overdue: 3 }, 135);
    expect(a).not.toBeNull();
    expect(a!.tono).toBe('rojo');
    expect(a!.texto).toContain('Venció hace 3 días');
    expect(a!.texto).toContain('nadie ha contado un solo producto');
    expect(a!.texto).toContain('135');
    expect(a!.responde).toBe('Responde Veronica Magana Corona.');
  });

  it('vencida a medias: ámbar, y dice que lo contado se conserva', () => {
    const a = avisoDelPulso({ ...base, pulse: 'vencida_a_medias', days_overdue: 1, captured: 40 }, 80);
    expect(a!.tono).toBe('ambar');
    expect(a!.texto).toContain('Venció ayer');
    expect(a!.texto).toContain('80 sin contar');
    expect(a!.texto).toContain('se conserva');
  });

  it('todavía no vence y nadie empezó: avisa en ámbar, sin hablar de días', () => {
    const a = avisoDelPulso({ ...base, pulse: 'sin_empezar' }, 241);
    expect(a!.tono).toBe('ambar');
    expect(a!.texto).not.toContain('Venció');
  });

  it('en curso o terminada: sin aviso, no se inventa alarma', () => {
    expect(avisoDelPulso({ ...base, pulse: 'en_curso', captured: 9 }, 10)).toBeNull();
    expect(avisoDelPulso({ ...base, pulse: 'terminada' }, 0)).toBeNull();
  });

  it('venció hoy: dice «hoy», nunca «hace 0 días»', () => {
    const a = avisoDelPulso({ ...base, pulse: 'vencida_sin_empezar', days_overdue: 0 }, 5);
    expect(a!.texto).toContain('Venció hoy');
    expect(a!.texto).not.toContain('0 días');
  });

  it('sin fecha de vencimiento no publica un cero: dice «Ya venció»', () => {
    const a = avisoDelPulso({ ...base, pulse: 'vencida_sin_empezar', days_overdue: null }, 5);
    expect(a!.texto).toContain('Ya venció');
    expect(a!.texto).not.toContain('0 días');
  });
});
