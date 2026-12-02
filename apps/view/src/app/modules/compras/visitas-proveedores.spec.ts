import { describe, it, expect } from 'vitest';
import type { OfertaVisita } from '@megadulces/contracts';
import { faltaParaOfrecer, horarioCorto, horarioEnPalabras, pedidoDeEnlace, respuestaVisitas } from './visitas-proveedores';

/** `[PQ.3.13]` Visitas por WhatsApp · C3 — lo que la pantalla dice, sin Angular. Cada regla con su control y su negativa. */

const oferta = (situacion: OfertaVisita['situacion']) => ({ situacion }) as OfertaVisita;

describe('[PQ.3.13] la respuesta de arriba', () => {
  it('ninguna, las que esperan y las vencidas (en palabras, sin cero dibujado)', () => {
    expect(respuestaVisitas({ esperando: [] })).toBe('Ninguna visita espera respuesta del proveedor.');
    expect(respuestaVisitas({ esperando: [oferta('esperando')] })).toBe('1 visita espera respuesta del proveedor.');
    expect(respuestaVisitas({ esperando: [oferta('esperando'), oferta('esperando'), oferta('vencida')] }))
      .toBe('2 visitas esperan respuesta del proveedor; 1 se venció: sus horarios pasaron sin respuesta.');
    expect(respuestaVisitas({ esperando: [oferta('vencida'), oferta('vencida')] })).toBe('2 se vencieron: sus horarios pasaron sin respuesta.');
  });
});

describe('[PQ.3.13] el horario de visitas en una línea', () => {
  it('junta los días con las mismas horas, en el orden de la semana', () => {
    expect(horarioEnPalabras([
      { weekday: 5, start_time: '09:00', end_time: '12:00' },
      { weekday: 4, start_time: '10:00', end_time: '14:00' },
      { weekday: 1, start_time: '10:00', end_time: '14:00' },
      { weekday: 2, start_time: '10:00', end_time: '14:00' },
    ])).toBe('lunes, martes y jueves de 10:00 a 14:00 · viernes de 09:00 a 12:00');
  });

  it('sin rangos, null (la pantalla dice que falta)', () => {
    expect(horarioEnPalabras([])).toBeNull();
  });
});

describe('[PQ.3.13] un horario ofrecido y el enlace', () => {
  it('corto: día abreviado y horas', () => {
    expect(horarioCorto({ date: '2026-12-08', start_time: '10:00', end_time: '11:00' })).toBe('mar 8 dic · 10:00 a 11:00');
  });

  it('el enlace de Revisión o de un acuerdo: pedir (Mega Dulces) u ofrecer (proveedor); un tipo raro no se toma', () => {
    const p = pedidoDeEnlace((k) => ({ visita: 'pedir', proveedor: 'PRV01', nombre: 'Dulcería', tipo: 'business_review', acuerdo: 'a1', motivo: ' Revisar ' } as Record<string, string>)[k] ?? null);
    expect(p).toEqual({ origin: 'mega_dulces', proveedor: { code: 'PRV01', name: 'Dulcería' }, tipo: 'business_review', acuerdo: 'a1', motivo: 'Revisar' });
    expect(pedidoDeEnlace((k) => ({ visita: 'ofrecer', tipo: 'otra' } as Record<string, string>)[k] ?? null))
      .toEqual({ origin: 'supplier', proveedor: null, tipo: null, acuerdo: null, motivo: null });
    expect(pedidoDeEnlace(() => null)).toBeNull();
    expect(pedidoDeEnlace((k) => (k === 'visita' ? 'otra' : null))).toBeNull();
  });
});

describe('[PQ.3.13] lo que falta para ofrecer', () => {
  const ok = { proveedor: 'PRV01', ejecutivo: 'Luis', origin: 'supplier' as const, motivo: '', tipo: 'executive' as const, anio: null, huecos: 3, faltaHuecos: null };

  it('completo: nada falta', () => {
    expect(faltaParaOfrecer(ok)).toBeNull();
  });

  it('en orden: proveedor, año del plan, ejecutivo, motivo de Mega Dulces, huecos (cargando o sin ninguno, con su porqué)', () => {
    expect(faltaParaOfrecer({ ...ok, proveedor: null })).toBe('Elige el proveedor.');
    expect(faltaParaOfrecer({ ...ok, tipo: 'work_plan' })).toBe('Elige el año del plan de trabajo.');
    expect(faltaParaOfrecer({ ...ok, ejecutivo: '  ' })).toMatch(/nombre del ejecutivo/);
    expect(faltaParaOfrecer({ ...ok, origin: 'mega_dulces' })).toMatch(/Escribe el motivo/);
    expect(faltaParaOfrecer({ ...ok, huecos: null })).toBe('Buscando los horarios libres…');
    expect(faltaParaOfrecer({ ...ok, huecos: 0, faltaHuecos: 'Ana no tiene horario de visitas declarado.' })).toBe('Ana no tiene horario de visitas declarado.');
  });
});
