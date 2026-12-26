// `[PDV.MOS]` Lo que salió de las pruebas en sucursal del 2026-12-22. Los importes esperados están hechos a mano.
import { comoGramos, conMayoreo, importeRenglon, leerPeso, pesoDudoso, precioRenglon, totalesCaja, type LineaCaja } from './caja-motor';

const linea = (o: Partial<LineaCaja>): LineaCaja => ({
  codigo: '1', nombre: 'X', unidad: 'PZA', lista: 10, escalera: [{ desde: 3, precio: 9 }], ivaPct: 0, iepsPct: 0,
  granel: false, cantidad: 1, quitado: null, presentaciones: [], ...o,
});

describe('[PDV.MOS] el mayoreo suma los renglones del mismo producto', () => {
  it('2 + 1 piezas en dos renglones pagan mayoreo: 3 × $9 = $27, no $30', () => {
    expect(totalesCaja([linea({ cantidad: 2 }), linea({ cantidad: 1 })]).total).toBe(30); // sin sumar: el defecto
    expect(totalesCaja(conMayoreo([linea({ cantidad: 2 }), linea({ cantidad: 1 })])).total).toBe(27);
  });

  it('dos pesadas de 0.500 kg llegan al escalón de 1 kg: 2 × $40 = $80, no $90', () => {
    const kg = (cantidad: number) => linea({ unidad: 'KG', granel: true, lista: 90, escalera: [{ desde: 1, precio: 80 }], cantidad });
    const ls = conMayoreo([kg(0.5), kg(0.5)]);
    expect(ls.map(importeRenglon)).toEqual([40, 40]);
    expect(ls).toHaveLength(2);
  });

  it('CONTROL: otra presentación u otro producto no suman', () => {
    const ls = conMayoreo([linea({ cantidad: 2 }), linea({ cantidad: 1, unidad: 'PAQ' }), linea({ cantidad: 1, codigo: '2' })]);
    expect(totalesCaja(ls).total).toBe(40);
  });

  it('CONTROL: lo quitado no suma, y al quitar un renglón el otro vuelve a su precio', () => {
    const antes = conMayoreo([linea({ cantidad: 2 }), linea({ cantidad: 1 })]);
    const ls = conMayoreo([antes[0], { ...antes[1], quitado: { motivo: 'm', quien: 'q' } }]);
    expect(ls[0].cantidadPrecio).toBeUndefined();
    expect(totalesCaja(ls).total).toBe(20);
  });

  it('el siguiente escalón también se cuenta con la suma', () => {
    const [a] = conMayoreo([linea({ cantidad: 1 }), linea({ cantidad: 1 })]);
    expect(precioRenglon(a).siguiente).toEqual({ desde: 3, precio: 9 });
    expect(a.cantidadPrecio).toBe(2);
  });

  it('sumar kilos no deja basura de decimales', () => {
    const ls = conMayoreo([linea({ cantidad: 0.1, granel: true }), linea({ cantidad: 0.2, granel: true })]);
    expect(ls[0].cantidadPrecio).toBe(0.3);
  });
});

describe('[PDV.MOS] pesos', () => {
  it('500 se pregunta y se sugiere en gramos; 1.884 y 25 kg entran directo', () => {
    expect([500, 50, 49.999, 25, 1.884].map(pesoDudoso)).toEqual([true, true, false, false, false]);
    expect([500, 250, 1884].map(comoGramos)).toEqual(['.500', '.250', '1.884']);
  });

  it('lee el peso solo, con punto, coma o sin el cero; lo demás no es un peso', () => {
    expect(['.250', '0,5', '1.884', '2'].map(leerPeso)).toEqual([0.25, 0.5, 1.884, 2]);
    expect(['', '0', '-1', 'abc', '1.2.3', '5*123'].map(leerPeso)).toEqual([null, null, null, null, null, null]);
  });
});
