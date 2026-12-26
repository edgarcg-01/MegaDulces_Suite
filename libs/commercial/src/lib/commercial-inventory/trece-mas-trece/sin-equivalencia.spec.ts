// Sin `import ... from 'vitest'`: la config usa `globals: true` (con el import el spec no carga).
/**
 * ⭐ `[ICR.RD13]` El reconteo de diferencias en una unidad sin equivalencia (Edgar, 2026-12-21: «siempre debemos ofrecer
 * todas las unidades de medida» y «que pase a Prevención»). Quien recuenta «2 paquetes» de un producto cuya equivalencia
 * no se conoce no deja un número que comparar: la tarea queda hecha, el producto pasa a Prevención con lo de Kepler, sus
 * otros reconteos se cancelan con su motivo, y nada lo saca de ahí (ni otra captura). Lo repite la base igual.
 */
import { Folio1313, Rechazo, type ConfiguracionFolio, type Sku } from './modelo';
import { entradasDeLaBitacora, repetir, tareasPorLlave } from './repeticion';
import { verificarReglas } from './invariantes';
import { PARAMETROS_13_13, PARAMETROS_DIFERENCIAS } from './reglas';

const NIVELES: Record<string, string[]> = { A: ['1', '2'], B: ['1', '2'] };
const KEPLER = { X: 10, Y: 5, W: 20 };

function cfg(parametros = PARAMETROS_DIFERENCIAS): ConfiguracionFolio {
  return {
    folio: 'RD13-1',
    semilla: 'rd13',
    anaqueles: Object.entries(NIVELES).map(([id, niveles]) => ({ id, niveles })),
    kepler: { ...KEPLER },
    contadores: ['ana', 'beto'],
    recontadores: ['rita', 'raul'],
    supervisores: ['sup'],
    firmante: 'edgar',
    capitan: 'cap',
    parametros,
  };
}

let envio = 0;
function contarAnaquel(f: Folio1313, persona: string, en: number, capturas: Record<string, [Sku, number][]>): string {
  const a = f.pedirAnaquel(persona, en)!;
  for (const nivel of NIVELES[a]) {
    const cs = capturas[nivel] ?? [];
    if (!cs.length) {
      f.declararVacio(persona, a, nivel, true);
      continue;
    }
    for (const [sku, cantidad] of cs) {
      const e = `e${++envio}`;
      f.enviar(persona, e, { anaquel: a, nivel, sku, cantidad });
      expect(f.recibir(e)).toEqual({ aceptado: true });
    }
    f.terminarNivel(persona, a, nivel);
  }
  f.cerrarAnaquel(persona, a, 0, en);
  return a;
}

const rechaza = (fn: () => unknown, codigo: string) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(Rechazo);
    expect((e as Rechazo).codigo).toBe(codigo);
    return;
  }
  throw new Error(`se esperaba el rechazo ${codigo} y pasó`);
};

const diferencias = (f: Folio1313) => f.pendientes().filter((t) => t.tipo === 'diferencia');
const tareaDe = (f: Folio1313, renglon: string) => {
  const t = diferencias(f).find((x) => x.renglon === renglon);
  expect(t, `tarea de ${renglon}`).toBeDefined();
  return t!;
};
const sinViolaciones = (f: Folio1313) => expect(verificarReglas(f.bitacora, { finales: f.finales(), exactitud_inferior: f.acta().exactitud.inferior })).toEqual([]);

/** Kepler X 10. ana anota X 8 en A-1, beto X 6 en B-1: X no cuadra y nace un reconteo por ubicación. W y Y cuadran. */
function folioContado(parametros = PARAMETROS_DIFERENCIAS) {
  const f = new Folio1313(cfg(parametros));
  expect(contarAnaquel(f, 'ana', 1, { '1': [['X', 8], ['W', 20]], '2': [['Y', 5]] })).toBe('A');
  expect(contarAnaquel(f, 'beto', 2, { '1': [['X', 6]] })).toBe('B');
  f.terminarTrabajo('ana', 3);
  f.terminarTrabajo('beto', 3);
  return f;
}

describe('[ICR.RD13] reconteo de diferencias en una unidad sin equivalencia', () => {
  it('el producto pasa a Prevención con lo de Kepler, sus otros reconteos se cancelan con motivo y no cuenta para la calidad', () => {
    const f = folioContado();
    const t = tareaDe(f, 'A|1|X');
    const otra = tareaDe(f, 'B|1|X');
    f.tomar('rita', t.id);
    f.recontarSinEquivalencia('rita', t.id, 'PAQ', 4);

    expect(f.enPrevencion()).toEqual([{ sku: 'X', motivo: 'sin_equivalencia', contado: 14, recontado: null, kepler: 10 }]);
    expect(f.final('X')).toBe(10);
    expect(diferencias(f)).toEqual([]);
    expect(f.todas().find((x) => x.id === otra.id)?.estado).toBe('cancelada');
    expect(f.bitacora.some((e) => e.e === 'cancelar_tarea' && e.tarea === otra.id && /sin equivalencia/.test(e.motivo))).toBe(true);
    // D32: sin número no se puede decir si coincidió; nadie gana ni pierde calidad.
    expect(f.calidadPorContador().every((c) => c.revisados === 0)).toBe(true);
    sinViolaciones(f);
  });

  it('una captura de X que se sube DESPUÉS del reconteo se rechaza con motivo y X sigue en Prevención', () => {
    // ⚠️ Lo que esta prueba NO cubre: la guarda del modelo que deja X en Prevención si otra captura entrara. En el flujo
    // de diferencias no hay camino para eso (el reconteo nace con todo cerrado y un anaquel cerrado rechaza): la guarda
    // es defensa, y quitarla no pone esta prueba en rojo (medido el 2026-12-21).
    const f = folioContado();
    const t = tareaDe(f, 'A|1|X');
    f.tomar('rita', t.id);
    f.recontarSinEquivalencia('rita', t.id, 'PAQ', 4);
    const e = `e${++envio}`;
    f.enviar('beto', e, { anaquel: 'B', nivel: '2', sku: 'X', cantidad: 3 });
    expect(f.recibir(e)).toEqual({ aceptado: false, motivo: 'el anaquel B ya está cerrado' });
    expect(f.enPrevencion().map((p) => [p.sku, p.motivo])).toEqual([['X', 'sin_equivalencia']]);
    expect(diferencias(f)).toEqual([]);
    expect(f.final('X')).toBe(10);
    sinViolaciones(f);
  });

  it('la base lo repite igual: las mismas tareas, los mismos finales y la misma Prevención', () => {
    const f = folioContado();
    const t = tareaDe(f, 'B|1|X');
    f.tomar('raul', t.id);
    f.recontarSinEquivalencia('raul', t.id, 'CJA', 4);
    const r = repetir(cfg(), entradasDeLaBitacora(f.bitacora));
    expect(r.inconsistencias).toEqual([]);
    expect(tareasPorLlave(r.folio.todas())).toEqual(tareasPorLlave(f.todas()));
    expect(r.folio.finales()).toEqual(f.finales());
    expect(r.folio.enPrevencion()).toEqual(f.enPrevencion());
  });

  it('las reglas de siempre: sólo un recontador, la tarea tiene que ser suya y dice su unidad', () => {
    const f = folioContado();
    const t = tareaDe(f, 'A|1|X');
    rechaza(() => f.recontarSinEquivalencia('rita', t.id, 'PAQ', 4), 'TAREA_NO_ES_TUYA');
    rechaza(() => f.tomar('ana', t.id), 'NO_ES_RECONTADOR');
    f.tomar('rita', t.id);
    rechaza(() => f.recontarSinEquivalencia('rita', t.id, '  ', 4), 'UNIDAD_REQUERIDA');
  });

  it('el 13+13 de La Piedad no tiene Prevención: ahí no se acepta', () => {
    const f = new Folio1313(cfg(PARAMETROS_13_13));
    rechaza(() => f.recontarSinEquivalencia('rita', 'T1', 'PAQ', 4), 'NO_APLICA_AL_FLUJO');
  });
});
