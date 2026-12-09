// Sin `import ... from 'vitest'`: la config usa `globals: true`.
import { Folio1313, type ConfiguracionFolio } from './modelo';
import { verificarReglas } from './invariantes';

/**
 * ⭐ `[ICR.PB.6]` (Edgar, 2026-12-08, opción B) Lo precapturado en bodega es la verdad: a quien precapturó no se le
 * sortea muestra (su garantía es el sello). Quien cuenta el día sigue con su muestra. El doble es el modelo real.
 */

function contarTodo(precontadores: string[]) {
  const f = new Folio1313({
    folio: 'T-pb6', semilla: 's-pb6',
    anaqueles: [{ id: 'A', niveles: ['1'] }, { id: 'B', niveles: ['1'] }],
    kepler: { X: 10, Y: 5 },
    contadores: ['bod', 'ana'], recontadores: ['rita'], supervisores: ['sup'], firmante: 'edgar',
    precontadores,
  } as ConfiguracionFolio);
  const a = f.pedirAnaquel('bod', 1) as string;
  const b = f.pedirAnaquel('ana', 1) as string;
  const sku = (an: string) => (an === 'A' ? 'X' : 'Y');
  const cant = (an: string) => (an === 'A' ? 10 : 5);
  f.enviar('bod', 'e1', { anaquel: a, nivel: '1', sku: sku(a), cantidad: cant(a) });
  f.recibir('e1');
  f.terminarNivel('bod', a, '1');
  f.cerrarAnaquel('bod', a, 0, 2);
  f.enviar('ana', 'e2', { anaquel: b, nivel: '1', sku: sku(b), cantidad: cant(b) });
  f.recibir('e2');
  f.terminarNivel('ana', b, '1');
  f.cerrarAnaquel('ana', b, 0, 3);
  return f;
}

describe('[ICR.PB.6] lo precapturado es la verdad: sin muestra para quien precapturó', () => {
  it('CONTROL — sin precontadores, los dos contadores tienen muestra', () => {
    const f = contarTodo([]);
    const de = (p: string) => f.pendientes().filter((t) => t.tipo === 'muestra' && t.de === p);
    expect(de('bod').length).toBeGreaterThan(0);
    expect(de('ana').length).toBeGreaterThan(0);
  });

  it('⭐ quien precapturó queda APROBADO sin muestra; quien contó el día conserva la suya', () => {
    const f = contarTodo(['bod']);
    expect(f.pendientes().filter((t) => t.tipo === 'muestra' && t.de === 'bod')).toEqual([]);
    expect(f.pendientes().filter((t) => t.tipo === 'muestra' && t.de === 'ana').length).toBeGreaterThan(0);
    expect(f.veredictos().find((v) => v.persona === 'bod')?.veredicto).toBe('aprobado');
  });

  it('la regla de veredictos del acta (4) no se queda esperando a quien precapturó', () => {
    const f = contarTodo(['bod']);
    const c4 = f.acta().condiciones.find((c) => c.numero === 4)!;
    expect(c4.detalle).not.toContain('bod');
    const fallas = verificarReglas(f.bitacora, { finales: f.finales(), exactitud_inferior: f.acta().exactitud.inferior });
    expect(Array.isArray(fallas)).toBe(true);
  });
});
