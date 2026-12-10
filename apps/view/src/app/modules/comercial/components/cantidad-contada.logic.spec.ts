import { botonesDeLaPieza, equivalencia, presentacionDeLaUnidad, unidadParaEnviar } from './cantidad-contada.logic';

/** ⭐ `[ICR.R2a]` La pieza «cantidad contada»: qué ofrece, qué equivalente dice y qué unidad viaja. */
describe('[ICR.R2a] cantidad contada — reglas', () => {
  const unidades = [
    { unidad: 'PZA', factor: 1 },
    { unidad: 'CJA', factor: 24 },
  ];

  it('con una sola unidad no hay botones; con dos, el mismo rótulo que Contar', () => {
    expect(botonesDeLaPieza([{ unidad: 'PZA', factor: 1 }])).toEqual([]);
    const b = botonesDeLaPieza(unidades);
    expect(b.map((x) => x.unit)).toEqual(['PZA', 'CJA']);
    expect(b.map((x) => x.completa)).toEqual(['Pza', 'Cja de 24 pza']);
  });

  it('el equivalente se dice en la nativa, con el factor de la lista: 2 cajas de 24 = 48 pza', () => {
    expect(equivalencia(2, 'CJA', unidades)).toBe('= 48 pza');
  });

  it('⛔ sin número, en la nativa, o con una unidad que la lista no trae: ningún equivalente (nunca inventado)', () => {
    expect(equivalencia(null, 'CJA', unidades)).toBeNull();
    expect(equivalencia(5, 'PZA', unidades)).toBeNull();
    expect(equivalencia(5, 'PAQ', unidades)).toBeNull();
    expect(equivalencia(5, 'CJA', [{ unidad: 'PZA', factor: 1 }])).toBeNull();
  });

  it('miles con separador, y antes de teclear lo que trae la unidad («1 cja = 24 pza»); en la nativa, nada', () => {
    expect(equivalencia(120, 'CJA', unidades)).toBe('= 2,880 pza');
    expect(presentacionDeLaUnidad('CJA', unidades)).toBe('1 cja = 24 pza');
    expect(presentacionDeLaUnidad('PZA', unidades)).toBeNull();
    expect(presentacionDeLaUnidad(null, unidades)).toBeNull();
  });

  it('la unidad viaja sólo si no es la nativa y está en la lista', () => {
    expect(unidadParaEnviar(null, unidades)).toBeUndefined();
    expect(unidadParaEnviar('PZA', unidades)).toBeUndefined();
    expect(unidadParaEnviar('CJA', unidades)).toBe('CJA');
    expect(unidadParaEnviar('PAQ', unidades)).toBeUndefined();
  });
});
