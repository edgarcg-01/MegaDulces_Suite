import { describe, expect, it } from 'vitest';
import type { Diferencias13, Estado13 } from '../components/trece-mas-trece.api';
import { avanceDelRecuento, laCalidadMasBaja, textoDeCerrarRecuento, textoDelAvance } from './reconteo-diferencias.logic';

/** `[ICR.RD.M8]` `[ICR.RD.M9]` `[ICR.RD.M10]` El avance del recuento de diferencias, su confirmación y la calidad más baja. */
type T = Pick<Estado13, 'tareas' | 'tomadas'>;
const estado = (pendiente: number, tomada: number, hecha: number, tomadas: string[] = []): T => ({
  tareas: [
    { tipo: 'dirigido', pendiente: 9, tomada: 9, hecha: 9, cancelada: 0 },
    { tipo: 'diferencia', pendiente, tomada, hecha, cancelada: 3 },
  ],
  tomadas: [
    { tarea_id: 'x', tipo: 'dirigido', user_id: 'u9', nombre: 'Otro', desde: null },
    ...tomadas.map((n, i) => ({ tarea_id: `t${i}`, tipo: 'diferencia', user_id: `u${i}`, nombre: n, desde: null })),
  ],
});
const dif = (calidad: [string, number, number][]): Diferencias13 => ({
  corte: null, puede_cortar: true, no_corta: null, prevencion: { total: 0, por_motivo: {} as never },
  calidad: calidad.map(([user_id, aciertos, revisados]) => ({ user_id, nombre: user_id, aciertos, revisados })),
});

describe('[ICR.RD.M9] avance del recuento, por ubicación', () => {
  it('cuenta sólo las tareas de diferencia; lo que alguien tiene en pantalla cuenta como por recontar', () => {
    const a = avanceDelRecuento(estado(13, 1, 41, ['Carla']));
    expect(a).toEqual({ recontadas: 41, faltan: 14, recontando: ['Carla'] });
    expect(textoDelAvance(a!)).toBe('41 recontadas · 14 por recontar · Carla está recontando una');
  });
  it('sin recuentos de diferencias no afirma nada', () => {
    expect(avanceDelRecuento(estado(0, 0, 0))).toBeNull();
    expect(avanceDelRecuento({ tareas: [], tomadas: [] })).toBeNull();
  });
  it('singular, y varias personas recontando', () => {
    expect(textoDelAvance({ recontadas: 1, faltan: 0, recontando: [] })).toBe('1 recontada · nada por recontar');
    expect(textoDelAvance({ recontadas: 2, faltan: 3, recontando: ['Ana', 'Beto', 'Carla'] })).toBe('2 recontadas · 3 por recontar · Ana, Beto y Carla están recontando');
  });
});

describe('[ICR.RD.M8] la confirmación de cerrar el recuento dice cuánto pasa a Prevención', () => {
  it('con la cifra y con quien está recontando', () => {
    expect(textoDeCerrarRecuento({ recontadas: 41, faltan: 14, recontando: ['Carla'] }))
      .toBe('14 ubicaciones sin recontar pasan a Prevención y se quedan como dice Kepler. Carla está recontando una ahora: también pasa. No se deshace.');
  });
  it('una sola, en singular', () => {
    expect(textoDeCerrarRecuento({ recontadas: 4, faltan: 1, recontando: [] }))
      .toBe('1 ubicación sin recontar pasa a Prevención y se queda como dice Kepler. No se deshace.');
  });
  it('nada por recontar no promete que algo pase a Prevención', () => {
    expect(textoDeCerrarRecuento({ recontadas: 4, faltan: 0, recontando: [] })).not.toContain('pasa');
  });
  it('sin avance medido conserva el texto general', () => {
    expect(textoDeCerrarRecuento(null)).toContain('Lo que falta recontar pasa a Prevención');
  });
});

describe('[ICR.RD.M10] la calidad más baja se señala', () => {
  it('la proporción más baja, no el número más bajo de aciertos', () => {
    // Beto 3 de 6 (50 %) es más bajo que Ana 4 de 5 (80 %), aunque Ana tenga... más aciertos no importa: manda la proporción.
    expect(laCalidadMasBaja(dif([['Ana', 4, 5], ['Beto', 3, 6], ['Carla', 2, 2]]))).toBe('Beto');
  });
  it('un empate, una sola persona o todos iguales no señalan a nadie', () => {
    expect(laCalidadMasBaja(dif([['Ana', 1, 2], ['Beto', 2, 4], ['Carla', 3, 3]]))).toBeNull();
    expect(laCalidadMasBaja(dif([['Ana', 1, 5]]))).toBeNull();
    expect(laCalidadMasBaja(dif([['Ana', 2, 2], ['Beto', 3, 3]]))).toBeNull();
  });
  it('quien no tiene recuentos no cuenta', () => {
    expect(laCalidadMasBaja(dif([['Ana', 0, 0], ['Beto', 1, 2], ['Carla', 2, 2]]))).toBe('Beto');
  });
});
