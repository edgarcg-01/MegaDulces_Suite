import { palabrasDelNombre, parecidosDeEsteAnaquel } from './conteo-parecido';

/** `[ICR.8E.16]` «Aquí suele estar el chico.» Sin `import` de vitest: el runner inyecta los globales. */
const p = (product_id: string, product_name: string, location: string | null, brand_name = 'Marca A') => ({ product_id, product_name, brand_name, location });

const CHICO = p('chico', 'CHICHARRON DE CERDO 90GR/ GUADALUPE', 'TC061 · BA053');
const GRANDE = p('grande', 'CHICHARRON DE CERDO 190GR/ GUADALUPE', 'TA022');

describe('[ICR.8E.16] el producto que se confunde con el de pantalla', () => {
  it('el grande en el anaquel del chico: dice que ahí suele estar el chico', () => {
    expect(parecidosDeEsteAnaquel(GRANDE, [CHICO, GRANDE], 'TC06')).toEqual(['CHICHARRON DE CERDO 90GR/ GUADALUPE']);
  });

  it('también si el mapa no sabe dónde va el de pantalla', () => {
    expect(parecidosDeEsteAnaquel({ ...GRANDE, location: null }, [CHICO], 'TC06')).toHaveLength(1);
  });

  it('CONTROL: calla si el de pantalla es de aquí, si el parecido no es de aquí, o si es de otra marca', () => {
    expect(parecidosDeEsteAnaquel({ ...GRANDE, location: 'TA022 · TC064' }, [CHICO], 'TC06')).toEqual([]);
    expect(parecidosDeEsteAnaquel(GRANDE, [CHICO], 'TC07')).toEqual([]);
    expect(parecidosDeEsteAnaquel(GRANDE, [{ ...CHICO, brand_name: 'Marca B' }], 'TC06')).toEqual([]);
  });

  it('sin mapa, sin anaquel o sin saber qué producto es, no afirma nada', () => {
    expect(parecidosDeEsteAnaquel(GRANDE, [{ ...CHICO, location: null }], 'TC06')).toEqual([]);
    expect(parecidosDeEsteAnaquel(GRANDE, [CHICO], null)).toEqual([]);
    expect(parecidosDeEsteAnaquel(null, [CHICO], 'TC06')).toEqual([]);
  });

  it('una palabra distinta (el sabor) se parece; dos, ya no', () => {
    const fresa = p('f', 'GUMMY FRUTITAS PELABLES FRESA 100GR', 'TC062');
    expect(parecidosDeEsteAnaquel(p('m', 'GUMMY FRUTITAS PELABLES MANGO 100GR', null), [fresa], 'TC06')).toHaveLength(1);
    expect(parecidosDeEsteAnaquel(p('m', 'GUMMY FRUTITAS ACIDAS MANGO 100GR', null), [fresa], 'TC06')).toEqual([]);
  });

  it('a lo más dos, y primero el que sólo cambia de tamaño', () => {
    const otros = [p('1', 'BOLSA BAJA NEGRA 1KG', 'TC061'), p('2', 'BOLSA BAJA ROJA 1KG', 'TC061'), p('3', 'BOLSA BAJA AZUL 5KG', 'TC062')];
    expect(parecidosDeEsteAnaquel(p('x', 'BOLSA BAJA AZUL 1KG', null), otros, 'TC06')).toEqual(['BOLSA BAJA AZUL 5KG', 'BOLSA BAJA NEGRA 1KG']);
  });

  it('las medidas y los números no son parte del nombre', () => {
    expect(palabrasDelNombre('PIÑA PELÁDA 85G / 12 PZAS')).toEqual(['PINA', 'PELADA']);
  });
});
