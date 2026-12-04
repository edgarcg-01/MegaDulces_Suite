import { explicarGlobal } from './mkt-vistas';

/** `[MKT.71]` El renglón del objetivo global dice con qué se mide la promoción y cuánto suman sus renglones. */
describe('[MKT.71] explicarGlobal', () => {
  it('sin global: manda la suma de los renglones (o se dice que no hay)', () => {
    expect(explicarGlobal({ objetivo_global_semanal: null, objetivo_renglones: 189 }, false)).toBe('Sin global: el avance se mide contra la suma de los renglones (189)');
    expect(explicarGlobal({ objetivo_global_semanal: null, objetivo_renglones: null }, false)).toBe('Sin global y sin objetivos en los renglones');
  });
  it('con global y sin filtros: manda el global, y se ve la suma', () => {
    expect(explicarGlobal({ objetivo_global_semanal: 300, objetivo_renglones: 1189.6 }, false)).toBe('Manda el global · los renglones suman 1,190');
  });
  it('con filtros el global no se reparte: lo dice', () => {
    expect(explicarGlobal({ objetivo_global_semanal: 300, objetivo_renglones: 40 }, true)).toBe('Con filtros el global no se reparte: manda la suma de los renglones (40)');
  });
  it('API anterior (sin los campos): no afirma un global, y la suma es el objetivo que trae', () => {
    expect(explicarGlobal({}, false)).toBe('Sin global y sin objetivos en los renglones');
    expect(explicarGlobal({ objetivo: 125 }, false)).toBe('Sin global: el avance se mide contra la suma de los renglones (125)');
  });
});
