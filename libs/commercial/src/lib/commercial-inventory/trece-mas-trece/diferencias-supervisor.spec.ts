// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga).
/**
 * `[ICR.RD3b]` Lo que el supervisor ve del reconteo de diferencias: si puede dar la hora de corte. La pantalla ofrece el
 * botón con `porQueNoCorta`; la acción rechaza con `cortarReconteo`. Las dos tienen que decir lo mismo en cada caso,
 * o la pantalla ofrecería un botón que el servidor rechaza (o escondería uno que el servidor acepta).
 */
import { Folio1313, Rechazo, type ConfiguracionFolio, type Evento, type Sku } from './modelo';
import { verificarReglas } from './invariantes';
import { PARAMETROS_13_13, PARAMETROS_DIFERENCIAS } from './reglas';

const NIVELES: Record<string, string[]> = { A: ['1'], B: ['1'] };
const cfg = (kepler: Record<Sku, number>, parametros = PARAMETROS_DIFERENCIAS): ConfiguracionFolio => ({
  folio: 'RD3B',
  semilla: 'rd3b',
  anaqueles: Object.entries(NIVELES).map(([id, niveles]) => ({ id, niveles })),
  kepler,
  contadores: ['ana', 'beto'],
  recontadores: ['rita'],
  supervisores: ['sup'],
  firmante: 'edgar',
  capitan: 'cap',
  parametros,
});

let envio = 0;
function contar(f: Folio1313, persona: string, en: number, capturas: [Sku, number][]) {
  const a = f.pedirAnaquel(persona, en)!;
  if (!capturas.length) f.declararVacio(persona, a, '1', true);
  else {
    for (const [sku, cantidad] of capturas) {
      const e = `e${++envio}`;
      f.enviar(persona, e, { anaquel: a, nivel: '1', sku, cantidad });
      expect(f.recibir(e)).toEqual({ aceptado: true });
    }
    f.terminarNivel(persona, a, '1');
  }
  f.cerrarAnaquel(persona, a, 0, en);
}

/** Lo que la acción hace con esa persona: el código del rechazo, o `null` si cortó (entonces el folio queda cortado). */
function loQueHaceLaAccion(f: Folio1313, por: string): string | null {
  try {
    f.cortarReconteo(por, 99);
  } catch (e) {
    expect(e).toBeInstanceOf(Rechazo);
    return (e as Rechazo).codigo;
  }
  return null;
}

const GENTE = ['ana', 'beto', 'rita', 'sup', 'cap', 'edgar', 'nadie'];

describe('[ICR.RD3b] porQueNoCorta dice lo mismo que cortarReconteo', () => {
  it('el 13+13 de La Piedad: nadie corta, y no es del flujo', () => {
    const f = new Folio1313(cfg({ X: 10 }, PARAMETROS_13_13));
    expect(f.esDeDiferencias()).toBe(false);
    for (const p of GENTE) {
      expect(f.porQueNoCorta(p)).toBe('NO_ES_FLUJO_DE_DIFERENCIAS');
      expect(loQueHaceLaAccion(f, p)).toBe('NO_ES_FLUJO_DE_DIFERENCIAS');
    }
  });

  it('con anaqueles abiertos: el supervisor y el capitán esperan; los demás no pueden', () => {
    const f = new Folio1313(cfg({ X: 10 }));
    expect(f.esDeDiferencias()).toBe(true);
    contar(f, 'ana', 1, [['X', 14]]);
    for (const p of GENTE) {
      const esperado = p === 'sup' || p === 'cap' ? 'ANAQUELES_ABIERTOS' : 'NO_PUEDE_CORTAR';
      expect(f.porQueNoCorta(p)).toBe(esperado);
      expect(loQueHaceLaAccion(f, p)).toBe(esperado);
    }
  });

  it('con todo contado puede el supervisor o el capitán; cortado, ya nadie', () => {
    const f = new Folio1313(cfg({ X: 10 }));
    contar(f, 'ana', 1, [['X', 14]]);
    contar(f, 'beto', 2, []);
    for (const p of GENTE.filter((x) => x !== 'sup' && x !== 'cap')) {
      expect(f.porQueNoCorta(p)).toBe('NO_PUEDE_CORTAR');
      expect(loQueHaceLaAccion(f, p)).toBe('NO_PUEDE_CORTAR');
    }
    expect(f.porQueNoCorta('sup')).toBeNull();
    expect(f.porQueNoCorta('cap')).toBeNull();
    expect(loQueHaceLaAccion(f, 'cap')).toBeNull(); // corta de verdad
    expect(f.porQueNoCorta('sup')).toBe('YA_SE_CORTO');
    expect(loQueHaceLaAccion(f, 'sup')).toBe('YA_SE_CORTO');
    expect(f.enPrevencion().map((p) => p.motivo)).toEqual(['corte']);
  });
});

describe('[ICR.RD3b] sin croquis no hay hora de corte (la cola de anaqueles se siembra al pedir el primero)', () => {
  it('un folio sin anaqueles: ni el capitán corta; cortar ahí mandaría a Prevención lo que nadie contó', () => {
    const f = new Folio1313({ ...cfg({ X: 10 }), anaqueles: [] });
    expect(f.porQueNoCorta('cap')).toBe('ANAQUELES_ABIERTOS');
    expect(loQueHaceLaAccion(f, 'cap')).toBe('ANAQUELES_ABIERTOS');
  });

  it('⛔ la reconstrucción independiente (regla 3) ve una hora de corte con anaqueles abiertos o con el croquis vacío', () => {
    const f = new Folio1313(cfg({ X: 10 }));
    contar(f, 'ana', 1, [['X', 14]]);
    contar(f, 'beto', 2, []);
    f.cortarReconteo('sup', 3);
    const corte = (b: readonly Evento[]) => verificarReglas(b).filter((v) => v.detalle.includes('hora de corte'));
    expect(corte(f.bitacora)).toEqual([]);
    const cierres = f.bitacora.filter((e) => e.e === 'cerrar_anaquel');
    const sinUnCierre = f.bitacora.filter((e) => e !== cierres[1]);
    expect(corte(sinUnCierre)).toEqual([{ regla: 3, detalle: expect.stringContaining('anaqueles abiertos: B') }]);
    const sinCroquis = f.bitacora.map((e) => (e.e === 'abrir' ? { ...e, anaqueles: [] } : e));
    expect(corte(sinCroquis)).toEqual([{ regla: 3, detalle: expect.stringContaining('el croquis vacío') }]);
  });
});
