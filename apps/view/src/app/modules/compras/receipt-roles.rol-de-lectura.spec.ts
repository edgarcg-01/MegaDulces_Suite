import { describe, expect, it } from 'vitest';
import { ROLE_OPTS_KEPLER, ROLE_OPTS_WINCAJA, rolDeLectura } from './receipt-roles';

/**
 * `[RE.101]` D5 (validada el 2026-12-11): el tipo con que NACE la hoja sale de su lectura —«con UUID o factura nace
 * factura; con remisión o ticket nace eso»—, y el capturista lo cambia. El valor esperado sale de esa decisión.
 */
describe('[RE.101] rolDeLectura — el tipo con que nace la hoja', () => {
  it('con UUID leído nace factura, aunque el lector también vea una remisión', () => {
    expect(rolDeLectura(['remision'], 'A1B2C3D4-0000-4000-8000-000000000001')).toBe('factura');
  });

  it('con «factura» entre lo reconocido nace factura, también en un PDF combinado con nuestra hoja', () => {
    expect(rolDeLectura(['factura'])).toBe('factura');
    expect(rolDeLectura(['aplica_orden_entrada', 'factura'])).toBe('factura');
  });

  it('una remisión nace remisión; un ticket nace ticket', () => {
    expect(rolDeLectura(['remision'])).toBe('remision');
    expect(rolDeLectura(['ticket'])).toBe('ticket');
  });

  it('NEGATIVA: un «vale» del lector nunca nace como nuestra hoja interna (fingiría paquete_ok)', () => {
    expect(rolDeLectura(['vale'])).not.toBe('vale');
    expect(rolDeLectura(['vale'])).toBe('remision');
  });

  it('sin nada reconocido nace factura, como antes', () => {
    expect(rolDeLectura([])).toBe('factura');
    expect(rolDeLectura(null)).toBe('factura');
    expect(rolDeLectura(['otro'], '   ')).toBe('factura');
  });

  it('todo tipo con que puede nacer lo ofrecen las DOS listas (si no, el selector sale en blanco)', () => {
    const lecturas: Array<[string[], string | null]> = [
      [['factura'], null], [['remision'], null], [['vale'], null], [['ticket'], null], [[], null], [[], 'X'],
    ];
    for (const [tipos, uuid] of lecturas) {
      const rol = rolDeLectura(tipos, uuid);
      expect(ROLE_OPTS_KEPLER.map((o) => o.value)).toContain(rol);
      expect(ROLE_OPTS_WINCAJA.map((o) => o.value)).toContain(rol);
    }
  });

  it('NEGATIVA: ninguna opción guarda una factura como remisión con un rótulo de factura', () => {
    for (const o of [...ROLE_OPTS_KEPLER, ...ROLE_OPTS_WINCAJA]) {
      if (/factura/i.test(o.label)) expect(o.value).toBe('factura');
    }
  });
});
