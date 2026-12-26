/**
 * `[SDB.5]` Lo que queda en bodega, dicho en palabras: la pantalla lo pinta tal cual, así que el texto es contrato.
 */
import { cajasEnPalabras, fechaDeCaja } from './salidas-de-bodega.contract';

describe('[SDB.5] lo que queda en bodega, en palabras', () => {
  it('la más vieja primero, con su fecha; «sin fecha» al final; singular y plural', () => {
    expect(cajasEnPalabras([
      { caducidad: '2027-02-28', cajas: 1 },
      { caducidad: '2027-03-31', cajas: 4 },
      { caducidad: null, cajas: 2 },
    ])).toBe('1 caja caduca el 28/02/2027 · 4 cajas caducan el 31/03/2027 · 2 cajas sin fecha');
  });

  it('sin cajas no dice nada (la pantalla declara aparte lo que no tiene etiqueta)', () => {
    expect(cajasEnPalabras([])).toBe('');
    expect(cajasEnPalabras([{ caducidad: '2027-02-28', cajas: 0 }])).toBe('');
  });

  it('la fecha de la caja va día/mes/año; lo que no es fecha se deja como vino', () => {
    expect(fechaDeCaja('2027-02-28')).toBe('28/02/2027');
    expect(fechaDeCaja('febrero')).toBe('febrero');
  });
});
