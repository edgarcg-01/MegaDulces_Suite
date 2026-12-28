import { RafagaDelLector } from './rafaga-del-lector';

/** El lector escribe donde esté el foco: su código no es una cantidad ni una fecha (auditoría, 2026-12-24). */
const teclas = (texto: string, cadaMs: number, valor = '') => {
  const r = new RafagaDelLector();
  let t = 1000;
  let v = valor;
  for (const n of texto) { r.entra(n, v, t); v += n; t += cadaMs; }
  return { r, fin: t - cadaMs };
};

describe('RafagaDelLector', () => {
  it('⭐ el código del lector se reconoce, y dice qué había antes en el campo', () => {
    const { r, fin } = teclas('83403', 8, '12');
    expect(r.enter(fin + 10)).toEqual({ codigo: '83403', antes: '12' });
  });

  it('⛔ lo que teclea una persona no es un código, aunque sea largo y termine con Enter', () => {
    const { r, fin } = teclas('112896', 110);
    expect(r.enter(fin + 120)).toBeNull();
  });

  it('⛔ una cantidad corta, o Enter mucho después, tampoco', () => {
    const corta = teclas('240', 8);
    expect(corta.r.enter(corta.fin + 10)).toBeNull();
    const tarde = teclas('83403', 8);
    expect(tarde.r.enter(tarde.fin + 900)).toBeNull();
  });

  it('el lector que escribe el código de un golpe también se reconoce, y el siguiente empieza limpio', () => {
    const r = new RafagaDelLector();
    r.entra('7501234567890', '', 0);
    expect(r.enter(20)?.codigo).toBe('7501234567890');
    expect(r.enter(30)).toBeNull();
  });
});
