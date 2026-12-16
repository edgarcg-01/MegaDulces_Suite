import { sucursalDeEntrada } from './sucursal-para-recibir';

const PH = { codigo: '01', nombre: 'Padre Hidalgo' };
const CEDIS = { codigo: '00', nombre: 'CEDIS' };
const MADERO = { codigo: '07', nombre: 'Morelia Madero' };

describe('[PQ.112.13] sucursalDeEntrada', () => {
  it('mientras no llega la lista, no abre ninguna (ni la propia)', () => {
    expect(sucursalDeEntrada(null, '01', null)).toBeNull();
  });

  it('con una sola sucursal permitida entra directo, aunque no tenga sucursal asignada', () => {
    expect(sucursalDeEntrada([PH], null, null)).toBe('01');
  });

  it('la propia sólo cuenta si está entre las permitidas', () => {
    expect(sucursalDeEntrada([PH, CEDIS], '00', null)).toBe('00');
    expect(sucursalDeEntrada([PH, CEDIS], '07', null)).toBeNull();
    expect(sucursalDeEntrada([PH], '07', null)).toBe('01');
  });

  it('lo escogido gana, pero sólo si está permitido', () => {
    expect(sucursalDeEntrada([PH, CEDIS, MADERO], '00', '07')).toBe('07');
    expect(sucursalDeEntrada([PH, CEDIS], '00', '07')).toBe('00');
  });

  it('sin ninguna permitida, ninguna', () => {
    expect(sucursalDeEntrada([], '01', '01')).toBeNull();
  });

  it('tolera espacios en la clave guardada', () => {
    expect(sucursalDeEntrada([PH, CEDIS], ' 01 ', null)).toBe('01');
  });
});
