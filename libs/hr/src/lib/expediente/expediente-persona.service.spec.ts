import { describe, expect, it } from 'vitest';
import { faltantesDePersona } from './expediente-persona.service';

describe('[AU.45] lo que le falta al expediente de una persona', () => {
  it('sin nada, le faltan los 9 obligatorios (no los 3 opcionales)', () => {
    const f = faltantesDePersona([]);
    expect(f).toHaveLength(9);
    expect(f).not.toContain('licencia');
    expect(f).not.toContain('midot');
    expect(f).not.toContain('contrato');
  });

  it('lo que ya tiene no falta, aunque esté repetido', () => {
    const f = faltantesDePersona(['ine', 'ine', 'curp', 'otro']);
    expect(f).not.toContain('ine');
    expect(f).not.toContain('curp');
    expect(f).toHaveLength(7);
  });

  it('con los 9 obligatorios no le falta nada', () => {
    expect(faltantesDePersona(['cv', 'ine', 'curp', 'rfc', 'nss', 'comprobante', 'acta', 'banco', 'avisoPrivacidad'])).toEqual([]);
  });
});
