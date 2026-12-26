import { avisoDeLaCantidad, botonesDeLaPieza, cuentaDeLaPieza, nativaDe, numeroDeLaCantidad, presentacionDeLaUnidad, unidadParaEnviar } from './cantidad-contada.logic';
import { cuentaDeConversion } from '../pages/conteo-cuenta-de-conversion';

/** ⭐ `[ICR.R2a]`/`[ICR.R2b]` La pieza «cantidad contada»: qué ofrece, cómo lee el número, qué cuenta escribe y qué unidad viaja. */
describe('[ICR.R2a] cantidad contada — reglas', () => {
  const unidades = [
    { unidad: 'PZA', factor: 1 },
    { unidad: 'CJA', factor: 24 },
  ];

  it('con una sola unidad no hay botones; con dos, el mismo rótulo que Contar', () => {
    expect(botonesDeLaPieza([{ unidad: 'PZA', factor: 1 }])).toEqual([]);
    const b = botonesDeLaPieza(unidades);
    expect(b.map((x) => x.unit)).toEqual(['PZA', 'CJA']);
    expect(b.map((x) => x.completa)).toEqual(['Pieza', 'Caja de 24 piezas']);
  });

  it('⭐ D22: la cuenta en la forma del contrato, con el factor suelto y la pregunta para cotejar la caja', () => {
    expect(cuentaDeLaPieza(2, 'CJA', unidades)).toEqual({ operacion: '2 cajas × 24 =', total: '48 piezas', pregunta: '¿La caja trae 24? Si no, toca otra unidad.' });
    expect(cuentaDeLaPieza(120, 'CJA', unidades)?.total).toBe('2,880 piezas');
  });

  it('⛔ sin número, en la nativa, o con una unidad que la lista no trae: ninguna cuenta (nunca inventada)', () => {
    expect(cuentaDeLaPieza(null, 'CJA', unidades)).toBeNull();
    expect(cuentaDeLaPieza(5, 'PZA', unidades)).toBeNull();
    expect(cuentaDeLaPieza(5, 'PAQ', unidades)).toBeNull();
    expect(cuentaDeLaPieza(5, 'CJA', [{ unidad: 'PZA', factor: 1 }])).toBeNull();
  });

  it('antes de teclear, lo que trae la unidad («1 caja = 24 piezas»); en la nativa, nada', () => {
    expect(presentacionDeLaUnidad('CJA', unidades)).toBe('1 caja = 24 piezas');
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

describe('[ICR.R2b] cantidad contada — lo que trae Contar', () => {
  // Contar marca la nativa, y puede no estar primero; una unidad puede venir sin factor conocido.
  const contar = [
    { unidad: 'CJA', factor: 24, nativa: false },
    { unidad: 'PZA', factor: 1, nativa: true },
    { unidad: 'PAQ', factor: null, nativa: false },
  ];

  it('la nativa es la marcada; con marcas y ninguna nativa, ninguna (no se adivina); sin marcas, la primera', () => {
    expect(nativaDe(contar)?.unidad).toBe('PZA');
    expect(nativaDe([{ unidad: 'CJA', factor: 24, nativa: false }])).toBeNull();
    expect(nativaDe([{ unidad: 'PZA', factor: 1 }, { unidad: 'CJA', factor: 24 }])?.unidad).toBe('PZA');
  });

  it('la cuenta es la de Contar (la misma cuentaDeConversion), aunque la nativa no vaya primero', () => {
    expect(cuentaDeLaPieza(3, 'CJA', contar)?.total).toBe('72 piezas');
    expect(cuentaDeConversion(3, 'CJA', [{ unit: 'CJA', factor: 24, es_nativa: false }, { unit: 'PZA', factor: 1, es_nativa: true }])?.total).toBe(72);
  });

  it('⛔ factor desconocido: ni cuenta ni presentación, pero sí se ofrece el botón («no sé cuánto trae»)', () => {
    expect(cuentaDeLaPieza(3, 'PAQ', contar)).toBeNull();
    expect(presentacionDeLaUnidad('PAQ', contar)).toBeNull();
    expect(botonesDeLaPieza(contar).find((b) => b.unit === 'PAQ')?.completa).toBe('Paquete (no sé cuánto trae)');
  });

  it('⛔ sin nativa conocida no hay cuenta ni presentación (15 % de los artículos no tienen código primario)', () => {
    const sinNativa = [{ unidad: 'CJA', factor: 24, nativa: false }, { unidad: 'PAQ', factor: 6, nativa: false }];
    expect(cuentaDeLaPieza(3, 'CJA', sinNativa)).toBeNull();
    expect(presentacionDeLaUnidad('CJA', sinNativa)).toBeNull();
  });

  it('las usadas antes con el producto van primero, y con «Otra» al lado sale el botón aunque haya una sola unidad', () => {
    expect(botonesDeLaPieza(contar, ['CJA', 'CJA']).map((b) => b.unit)[0]).toBe('CJA');
    expect(botonesDeLaPieza([{ unidad: 'PZA', factor: 1, nativa: true }], [], true).map((b) => b.unit)).toEqual(['PZA']);
  });

  it('el número: liberal con la forma, estricto con el significado; decimales sólo si la unidad los admite', () => {
    expect(numeroDeLaCantidad('1,250', false)).toBe(1250);
    expect(numeroDeLaCantidad(' 12 ', false)).toBe(12);
    expect(numeroDeLaCantidad('2.5', false)).toBeNull();
    expect(numeroDeLaCantidad('2.5', true)).toBe(2.5);
    expect(numeroDeLaCantidad('3.', true)).toBe(3);
    expect(numeroDeLaCantidad('0.1234', true)).toBeNull();
    expect(numeroDeLaCantidad('-3', false)).toBeNull();
    expect(numeroDeLaCantidad('abc', true)).toBeNull();
    expect(numeroDeLaCantidad('', false)).toBeNull();
  });

  it('⛔ (auditoría) en kilos la coma no se adivina: «2,500» puede ser 2.5 o 2,500; se pide el punto', () => {
    expect(numeroDeLaCantidad('2,500', true)).toBeNull();
    expect(numeroDeLaCantidad('0,5', true)).toBeNull();
    expect(avisoDeLaCantidad('2,500', true)).toBe('Usa punto para los decimales.');
    expect(avisoDeLaCantidad('2.5', false)).toBe('Teclea un número entero.');
    expect(avisoDeLaCantidad('0.1234', true)).toBe('Teclea un número con hasta tres decimales.');
    expect(avisoDeLaCantidad('12', false)).toBeNull();
    expect(avisoDeLaCantidad('', false)).toBeNull();
  });
});
