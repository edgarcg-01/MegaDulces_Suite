// Sin `import ... from 'vitest'`: la config de platform-core usa `globals: true` (con el import el spec no carga).
import { intervaloWilson } from './intervalo-wilson';
import { generadorConSemilla, sortearConSemilla } from './sorteo-con-semilla';

describe('[ICR.13+13.Q3] intervalo de Wilson', () => {
  it('reproduce la tabla del plan: 95 % de acierto con 100, 200, 300 y 400 revisados', () => {
    const casos: Array<[number, number, string, string]> = [
      [95, 100, '88.8', '97.8'],
      [190, 200, '91.0', '97.3'],
      [285, 300, '91.9', '96.9'],
      [380, 400, '92.4', '96.7'],
    ];
    for (const [a, n, inf, sup] of casos) {
      const r = intervaloWilson(a, n);
      if (!r.medido) throw new Error('debía medirse');
      expect((r.inferior * 100).toFixed(1)).toBe(inf);
      expect((r.superior * 100).toFixed(1)).toBe(sup);
    }
  });

  it('5 de 5 bien no es «100 %»: el límite inferior queda en ~57 % (hallazgo H14)', () => {
    const r = intervaloWilson(5, 5);
    if (!r.medido) throw new Error('debía medirse');
    expect(r.inferior).toBeGreaterThan(0.56);
    expect(r.inferior).toBeLessThan(0.57);
    expect(r.superior).toBe(1);
  });

  it('⛔ sin revisados NO hay número: se declara no medido, nunca 0 ni 100', () => {
    expect(intervaloWilson(0, 0)).toEqual({ medido: false, motivo: expect.stringContaining('vacía') });
  });

  it('⛔ entradas imposibles se rechazan (más aciertos que revisados, negativos, fracciones)', () => {
    expect(intervaloWilson(6, 5).medido).toBe(false);
    expect(intervaloWilson(-1, 5).medido).toBe(false);
    expect(intervaloWilson(1.5, 5).medido).toBe(false);
    expect(intervaloWilson(1, 5, 0.42).medido).toBe(false);
  });
});

describe('[ICR.13+13.Q3] sorteo con semilla', () => {
  const poblacion = Array.from({ length: 60 }, (_, i) => ({ id: `R${String(i).padStart(3, '0')}` }));
  const llave = (x: { id: string }) => x.id;

  it('la misma semilla da la misma muestra, aunque la población llegue en otro orden', () => {
    const a = sortearConSemilla(poblacion, 13, 'folio-1|ana|1', llave).map(llave);
    const b = sortearConSemilla([...poblacion].reverse(), 13, 'folio-1|ana|1', llave).map(llave);
    expect(a).toHaveLength(13);
    expect(b).toEqual(a);
  });

  it('otra semilla da otra muestra (el sorteo no es una constante)', () => {
    const a = sortearConSemilla(poblacion, 13, 'folio-1|ana|1', llave).map(llave);
    const b = sortearConSemilla(poblacion, 13, 'folio-1|ana|2', llave).map(llave);
    expect(b).not.toEqual(a);
  });

  it('sin reemplazo, y con menos de los pedidos devuelve todos', () => {
    const a = sortearConSemilla(poblacion, 13, 's', llave).map(llave);
    expect(new Set(a).size).toBe(13);
    expect(sortearConSemilla(poblacion.slice(0, 5), 13, 's', llave)).toHaveLength(5);
  });

  it('⛔ una llave repetida es un error del llamador, no se sortea a ciegas', () => {
    expect(() => sortearConSemilla([{ id: 'A' }, { id: 'A' }], 1, 's', llave)).toThrow(/repetida/);
  });

  it('el generador es el mismo que usaba la compuerta (control: primeros valores fijos)', () => {
    const g = generadorConSemilla('control');
    const v = [g(), g(), g()].map((x) => x.toFixed(6));
    // Fijados al escribir el primitivo; si cambian, cambió el sorteo de todo lo que ya se sorteó.
    expect(v).toEqual(GENERADOR_CONTROL);
  });

  it('cada elemento sale con frecuencia parecida (no hay sesgo grueso)', () => {
    const veces = new Map<string, number>();
    for (let s = 0; s < 3000; s++) for (const x of sortearConSemilla(poblacion, 6, `s${s}`, llave)) veces.set(x.id, (veces.get(x.id) ?? 0) + 1);
    const esperado = (3000 * 6) / 60;
    for (const [, n] of veces) expect(Math.abs(n - esperado) / esperado).toBeLessThan(0.25);
  });
});

/** Sacados de `semilla()` de `compuerta.service.ts`, ejecutando SU código (no esta copia), el 2026-12-04. */
const GENERADOR_CONTROL = ['0.362046', '0.246149', '0.482449'];
