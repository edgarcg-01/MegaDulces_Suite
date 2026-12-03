import { evidenciaDeCapturas, ordenarSugerencias, prefijoDeFabricante, textoTambien } from './sin-nombre';

/** `[ICR.Z1.31]` Automatizar «Ponerle nombre»: evidencia, sugerencias y el texto de los iguales. */
describe('[ICR.Z1.31] lo que el folio ya sabe de un código', () => {
  const fila = (product_id: string, quien: string) => ({ product_id, sku: 'S' + product_id, product_name: 'Prod ' + product_id, quien });

  it('un solo producto ⇒ evidencia, con las personas distintas que lo identificaron', () => {
    expect(evidenciaDeCapturas([fila('p1', 'Ana'), fila('p1', 'Luis'), fila('p1', 'Ana')])).toEqual({
      product_id: 'p1', sku: 'Sp1', product_name: 'Prod p1', identificado_por: ['Ana', 'Luis'],
    });
  });

  it('⛔ NEGATIVA: el mismo código elegido como dos productos distintos no es evidencia', () => {
    expect(evidenciaDeCapturas([fila('p1', 'Ana'), fila('p2', 'Luis')])).toBeNull();
  });

  it('⛔ NEGATIVA: sin capturas no hay evidencia', () => {
    expect(evidenciaDeCapturas([])).toBeNull();
  });
});

describe('[ICR.Z1.31] sugerencias para «Ponerle nombre»', () => {
  it('prefijo GS1 sólo en códigos EAN/UPC de 12 a 14 dígitos', () => {
    expect(prefijoDeFabricante('7501024514946')).toBe('7501024');
    // ⛔ NEGATIVA: etiquetas internas cortas y textos no dan marca.
    expect(prefijoDeFabricante('11271680')).toBeNull();
    expect(prefijoDeFabricante('abc')).toBeNull();
    expect(prefijoDeFabricante(null)).toBeNull();
  });

  it('las dos razones primero, luego nivel, luego marca; máximo 5', () => {
    const c = (id: string, por: ('nivel' | 'marca')[]) => ({ product_id: id, sku: null, product_name: id, por });
    const r = ordenarSugerencias([c('m1', ['marca']), c('n1', ['nivel']), c('am', ['nivel', 'marca']), c('m2', ['marca']), c('n2', ['nivel']), c('m3', ['marca'])]);
    expect(r.map((x) => x.product_id)).toEqual(['am', 'n1', 'n2', 'm1', 'm2']);
  });

  it('el texto de los iguales', () => {
    expect(textoTambien(0)).toBe('');
    expect(textoTambien(1)).toBe(' Y 1 más con el mismo código.');
    expect(textoTambien(3)).toBe(' Y 3 más con el mismo código.');
  });
});
