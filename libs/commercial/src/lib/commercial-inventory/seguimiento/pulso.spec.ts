import { describe, expect, it } from 'vitest';
import { diasVencida, pulsoDeLaLista } from './seguimiento';

/**
 * DS23 (Edgar, 2026-12-27): vencer NO borra el trabajo pendiente; deja la lista en rojo y a la vista.
 * El caso que lo pidió: La Piedad venció con 135 productos y CERO capturas, y la lista desapareció.
 */
describe('pulsoDeLaLista', () => {
  it('sin plazo cumplido y sin nadie trabajando: sin_empezar', () => {
    expect(pulsoDeLaLista({ terminada: false, vencio: false, capturas: 0 })).toBe('sin_empezar');
  });

  it('alguien ya tomó o contó algo, dentro del plazo: en_curso', () => {
    expect(pulsoDeLaLista({ terminada: false, vencio: false, capturas: 1 })).toBe('en_curso');
  });

  it('⛔ EL CASO DE LA PIEDAD: venció y nadie tocó nada', () => {
    expect(pulsoDeLaLista({ terminada: false, vencio: true, capturas: 0 })).toBe('vencida_sin_empezar');
  });

  it('venció con trabajo a medias: vencida_a_medias, no se pierde', () => {
    expect(pulsoDeLaLista({ terminada: false, vencio: true, capturas: 40 })).toBe('vencida_a_medias');
  });

  it('terminada gana sobre todo lo demás', () => {
    expect(pulsoDeLaLista({ terminada: true, vencio: true, capturas: 0 })).toBe('terminada');
    expect(pulsoDeLaLista({ terminada: true, vencio: false, capturas: 7 })).toBe('terminada');
  });
});

describe('diasVencida', () => {
  const ahora = new Date('2026-12-28T10:00:00Z');

  it('todavía no vence: null, nunca un número negativo', () => {
    expect(diasVencida('2026-12-31T10:00:00Z', ahora)).toBeNull();
  });

  it('venció hace un instante: 0 días, no null', () => {
    expect(diasVencida('2026-12-28T09:59:00Z', ahora)).toBe(0);
  });

  it('cuenta días cumplidos', () => {
    expect(diasVencida('2026-12-25T10:00:00Z', ahora)).toBe(3);
    expect(diasVencida('2026-12-25T11:00:00Z', ahora)).toBe(2); // faltó una hora para el tercero
  });

  it('sin fecha o con basura: null, nunca cero', () => {
    expect(diasVencida(null, ahora)).toBeNull();
    expect(diasVencida(undefined, ahora)).toBeNull();
    expect(diasVencida('no es fecha', ahora)).toBeNull();
  });

  it('acepta Date además de texto', () => {
    expect(diasVencida(new Date('2026-12-26T10:00:00Z'), ahora)).toBe(2);
  });
});

/**
 * ⛔ CONTROL medido en prod el 2026-12-28: en La Piedad 134 de las 135 tareas tienen `taken_at`
 * (se las designó) y NINGUNA tiene captura. Si el pulso se midiera por la designación, la lista
 * saldría «en curso» y el caso que esta señal existe para encontrar sería invisible.
 */
describe('⛔ designar NO es trabajar (el control de La Piedad)', () => {
  it('134 designadas, 0 capturas, vencida → vencida_sin_empezar', () => {
    expect(pulsoDeLaLista({ terminada: false, vencio: true, capturas: 0 })).toBe('vencida_sin_empezar');
  });

  it('una sola captura ya la mueve a vencida_a_medias', () => {
    expect(pulsoDeLaLista({ terminada: false, vencio: true, capturas: 1 })).toBe('vencida_a_medias');
  });
});
