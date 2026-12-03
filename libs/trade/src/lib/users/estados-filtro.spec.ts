import { describe, expect, it } from 'vitest';
import { estadosDelFiltro } from './estados-filtro';

describe('[AU.40] estadosDelFiltro', () => {
  it('un estado, como antes', () => {
    expect(estadosDelFiltro('active')).toEqual(['active']);
  });

  it('varios separados por coma: las vigentes', () => {
    expect(estadosDelFiltro('active,invited')).toEqual(['active', 'invited']);
  });

  it('tolera espacios, mayúsculas y repetidos', () => {
    expect(estadosDelFiltro(' Active , invited,active ')).toEqual(['active', 'invited']);
  });

  it('descarta lo que no es un estado', () => {
    expect(estadosDelFiltro('active,borrado,1=1')).toEqual(['active']);
  });

  it('vacío, nulo o puro basura: no filtra', () => {
    expect(estadosDelFiltro('')).toEqual([]);
    expect(estadosDelFiltro(undefined)).toEqual([]);
    expect(estadosDelFiltro(null)).toEqual([]);
    expect(estadosDelFiltro('x,y')).toEqual([]);
  });
});
