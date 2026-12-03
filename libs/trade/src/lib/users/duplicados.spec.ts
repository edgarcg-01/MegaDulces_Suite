import { describe, expect, it } from 'vitest';
import { agruparDuplicados, mismoNombre, palabrasDe } from './duplicados';

const c = (id: string, nombre: string | null, entro = false) => ({ id, nombre, last_login_at: entro ? '2026-12-01T10:00:00Z' : null });

describe('[AU.42] la misma persona con más de una cuenta', () => {
  it('normaliza acentos, mayúsculas, signos y nexos', () => {
    expect(palabrasDe('  José  de la LUZ-Pérez ')).toEqual(['jose', 'luz', 'perez']);
  });

  it('mismo nombre en otro orden', () => {
    expect(mismoNombre(['ana', 'lopez'], ['lopez', 'ana'])).toBe('orden');
  });

  it('un nombre contenido en el otro', () => {
    expect(mismoNombre(['jorge', 'ruiz'], ['jorge', 'ruiz', 'saldana'])).toBe('contenido');
  });

  it('un nombre de pila solo NO junta a nadie', () => {
    expect(mismoNombre(['juan'], ['juan', 'perez'])).toBeNull();
    expect(agruparDuplicados([c('1', 'Juan'), c('2', 'Juan Pérez', true)])).toEqual([]);
  });

  it('nombres distintos no se juntan', () => {
    expect(mismoNombre(['mario', 'lopez'], ['maria', 'lopez'])).toBeNull();
  });

  it('una sola entró a la Suite: esa se sugiere', () => {
    const [g] = agruparDuplicados([c('a', 'Ana López Pérez', true), c('b', 'López Pérez Ana')]);
    expect(g.tipo).toBe('una_entro');
    expect(g.sugerida).toBe('a');
    expect(g.motivo).toBe('orden');
  });

  it('varias entraron: no se sugiere ninguna y va primero', () => {
    const gs = agruparDuplicados([
      c('a', 'Ana López', true), c('b', 'López Ana'),
      c('x', 'Laura Méndez', true), c('y', 'Laura Méndez Ortiz', true),
    ]);
    expect(gs.map((g) => g.tipo)).toEqual(['varias_entraron', 'una_entro']);
    expect(gs[0].sugerida).toBeNull();
    expect(gs[0].motivo).toBe('contenido');
  });

  it('ninguna entró: se reporta, sin sugerencia', () => {
    const [g] = agruparDuplicados([c('a', 'Pedro Gil'), c('b', 'Gil Pedro')]);
    expect(g.tipo).toBe('ninguna_entro');
    expect(g.sugerida).toBeNull();
  });

  it('une de forma transitiva (A~B, B~C)', () => {
    const [g] = agruparDuplicados([c('a', 'Jorge Ruiz', true), c('b', 'Jorge Ruiz Saldaña'), c('c', 'Saldaña Ruiz Jorge')]);
    expect(g.cuentas.map((x) => x.id).sort()).toEqual(['a', 'b', 'c']);
    expect(g.nombre).toBe('Jorge Ruiz Saldaña');
  });

  it('sin nombre o vacío no truena ni agrupa', () => {
    expect(agruparDuplicados([c('a', null), c('b', ''), c('c', '   ')])).toEqual([]);
  });
});
