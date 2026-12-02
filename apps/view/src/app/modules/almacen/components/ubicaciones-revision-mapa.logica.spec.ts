import { describe, expect, it } from 'vitest';
import type { MapReviewRack, MapReviewVerdict } from '@megadulces/contracts';
import { avance, errorAlTerminar, etiquetasPorImprimir, fraseDelResumen, siguientePendiente, textoVeredicto, zonaInicial } from './ubicaciones-revision-mapa.logica';

/** `[ICR.Z0.2]` La revisión del mapa: el avance, el siguiente, lo que se imprime y la frase final. */

const r = (code: string, v: MapReviewVerdict | null = null, sin: number[] = []): MapReviewRack => ({
  code, zona: code[0] as 'T' | 'B', pasillo: code[1], rack: Number(code.slice(2)),
  niveles: [1, 2, 3].map((n) => ({ bin_id: `${code}${n}`, code: `${code}${n}`, nivel: n })),
  veredicto: v ? { verdict: v, niveles_sin_etiqueta: sin, checked_by_name: 'Laura', checked_at: '2026-12-02T14:00:00Z', dado_de_baja: false } : null,
});

describe('[ICR.Z0.2] avance y siguiente', () => {
  const lista = [r('TA01', 'ok'), r('TA02'), r('TA03', 'faltan_etiquetas', [2, 3]), r('BA01')];
  it('cuenta revisados y pendientes por zona', () => {
    expect(avance(lista)).toEqual({ revisados: 2, total: 4, pendientesPorZona: { T: 1, B: 1 }, totalPorZona: { T: 3, B: 1 } });
  });
  it('el siguiente es el primer pendiente de la zona en orden de recorrido', () => {
    expect(siguientePendiente(lista, 'T')).toBe('TA02');
    expect(siguientePendiente(lista, 'B')).toBe('BA01');
    expect(siguientePendiente([r('TA01', 'ok')], 'T')).toBeNull();
  });
  it('abre en la zona que tiene pendientes', () => {
    expect(zonaInicial(avance([r('TA01', 'ok'), r('BA01')]))).toBe('B');
    expect(zonaInicial(avance([r('TA01'), r('BA01')]))).toBe('T');
  });
});

describe('[ICR.Z0.2] lo que se dice', () => {
  it('el veredicto en palabras, con los niveles', () => {
    expect(textoVeredicto('faltan_etiquetas', [2])).toBe('Falta la etiqueta del nivel 2');
    expect(textoVeredicto('faltan_etiquetas', [1, 2, 3])).toBe('Faltan las etiquetas de los niveles 1, 2 y 3');
    expect(textoVeredicto('no_existe')).toBe('No existe en el piso');
  });
  it('las etiquetas por imprimir son los códigos exactos de los niveles marcados', () => {
    expect(etiquetasPorImprimir([r('TA01', 'ok'), r('TA03', 'faltan_etiquetas', [2, 3])])).toEqual([{ rack: 'TA03', codigos: ['TA032', 'TA033'] }]);
  });
  it('la frase del resumen', () => {
    expect(fraseDelResumen({ racks_total: 56, racks_ok: 52, racks_faltan_etiquetas: 3, racks_no_existe: 1, racks_dados_de_baja: 1, fuera_del_mapa: 0, fuera_del_mapa_nota: null }))
      .toBe('Mapa revisado: 56 de 56 anaqueles, 3 con etiquetas por imprimir, 1 que no existe (1 dado de baja).');
  });
});

describe('[ICR.Z0.2] ⛔ terminar pide lo necesario', () => {
  it('sin número, negativo o con decimales no', () => {
    expect(errorAlTerminar(null, '')).toMatch(/0 si ninguno/);
    expect(errorAlTerminar(-1, '')).toMatch(/0 si ninguno/);
    expect(errorAlTerminar(1.5, 'x')).toMatch(/0 si ninguno/);
  });
  it('si hay anaqueles fuera del mapa, pide dónde', () => {
    expect(errorAlTerminar(2, '  ')).toMatch(/dónde/);
    expect(errorAlTerminar(2, 'junto a la caja 2')).toBeNull();
    expect(errorAlTerminar(0, '')).toBeNull();
  });
});
