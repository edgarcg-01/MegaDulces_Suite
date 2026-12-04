import { describe, expect, it } from 'vitest';
import { coincideMultiToken, normalizarBusqueda, tokensDeBusqueda } from './busqueda-multitoken.util';

describe('[BU.6] coincideMultiToken', () => {
  it('⭐ varias palabras, en cualquier orden: es lo que un `.includes()` no hace', () => {
    expect(coincideMultiToken('396 · DELICIAS · BBVA 4176', 'delicias 396')).toBe(true);
    expect(coincideMultiToken('396 · DELICIAS · BBVA 4176', '396 delicias')).toBe(true);
  });

  it('⛔ prueba negativa: si falta UNA palabra, no coincide', () => {
    expect(coincideMultiToken('396 · DELICIAS · BBVA 4176', 'delicias 397')).toBe(false);
    expect(coincideMultiToken('BBVA 4176', 'bbva santander')).toBe(false);
  });

  it('los acentos no separan: «Yurécuaro» se encuentra tecleando «yurecuaro», y al revés', () => {
    expect(coincideMultiToken('Yurécuaro', 'yurecuaro')).toBe(true);
    expect(coincideMultiToken('Yurecuaro', 'yurécuaro')).toBe(true);
  });

  it('un monto se busca como se lee: con comas y con signo de pesos', () => {
    expect(coincideMultiToken('$1,031.72', '1031.72')).toBe(true);
    expect(coincideMultiToken('1031.72', '$1,031.72')).toBe(true);
  });

  it('⭐ consulta vacía coincide con todo: «sin filtro» no es un caso especial para quien llama', () => {
    expect(coincideMultiToken('lo que sea', '')).toBe(true);
    expect(coincideMultiToken('lo que sea', '   ')).toBe(true);
  });

  it('normalizar y tokenizar: lo que se promete arriba, medido', () => {
    expect(normalizarBusqueda('  Morelia   MADERO ')).toBe('morelia madero');
    expect(tokensDeBusqueda(' BBVA  4176 ')).toEqual(['bbva', '4176']);
    expect(tokensDeBusqueda('   ')).toEqual([]);
  });
});
