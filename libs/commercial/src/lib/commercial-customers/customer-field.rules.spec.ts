import {
  revisarCambioFicha,
  normalizarCasilla,
  limpiarValor,
  bloqueaCambio,
  avisaCambio,
} from './customer-field.rules';
import { ROTULO_CASILLA } from '@megadulces/contracts';
const CASILLAS_IDENTIDAD = new Set(Object.keys(ROTULO_CASILLA));

/**
 * `[ALC.7.2]` — las reglas de corregir una ficha. El valor esperado sale de lo medido en prod el
 * 2026-12-11, no de lo que el código hace: 128 RFC pasan de 13 **ya limpios** del retorno de carro,
 * 98 códigos postales no son cinco dígitos, 9 CURP traen 19 caracteres, y el valor más largo que
 * convive en cada casilla es nombre 72 · direcciones 40 · estado 31 · correo 42.
 */

const P = CASILLAS_IDENTIDAD;
const motivo = 'el cliente cambió de domicilio';
const unos = (n: number) => 'a'.repeat(n);

describe('[ALC.7.2] las reglas del cambio de ficha', () => {
  it('normaliza en un solo lugar: teléfono a dígitos, RFC y CURP a mayúsculas, correo a minúsculas', () => {
    expect(normalizarCasilla('c7', ' (352) 521-33-44 ')).toBe('3525213344');
    expect(normalizarCasilla('c10', ' xaxx010101000 ')).toBe('XAXX010101000');
    expect(normalizarCasilla('c30', 'gohe800101hmnrrd09')).toBe('GOHE800101HMNRRD09');
    expect(normalizarCasilla('c11', ' Ventas@MegaDulces.COM ')).toBe('ventas@megadulces.com');
    expect(normalizarCasilla('c27', ' 59-600 ')).toBe('59600');
  });

  it('limpia el retorno de carro, que btrim() de Postgres NO quita', () => {
    expect(limpiarValor('XAXX010101000\r')).toBe('XAXX010101000');
    expect(limpiarValor('\r\n  ABARROTES LA ESQUINA \t')).toBe('ABARROTES LA ESQUINA');
    // Y por eso el RFC con \r pegado pasa la revisión: son 13 de verdad.
    const { hallazgos } = revisarCambioFicha([{ campo: 'c10', valor: 'XAXX010101000\r' }], motivo, P);
    expect(bloqueaCambio(hallazgos)).toBe(false);
  });

  it('⛔ D27: una casilla fuera de identidad se rechaza, aunque Kepler la acepte', () => {
    for (const fuera of ['c12', 'c13', 'c14', 'c15', 'c16', 'c17']) {
      const { hallazgos, limpios } = revisarCambioFicha(
        [{ campo: fuera as never, valor: '5000' }], motivo, P);
      expect(bloqueaCambio(hallazgos)).toBe(true);
      expect(limpios).toHaveLength(0);
    }
  });

  it('⛔ la clave (c2) no se corrige: cambiarla sería otro cliente', () => {
    const { hallazgos } = revisarCambioFicha([{ campo: 'c2' as never, valor: 'LP-0001' }], motivo, P);
    expect(bloqueaCambio(hallazgos)).toBe(true);
  });

  it('un motivo vacío o de menos de 3 caracteres bloquea', () => {
    for (const m of ['', '  ', 'ab', '\r\n']) {
      const { hallazgos } = revisarCambioFicha([{ campo: 'c3', valor: 'LA ESQUINA' }], m, P);
      expect(bloqueaCambio(hallazgos)).toBe(true);
    }
  });

  it('un acto sin casillas no se asienta', () => {
    const { hallazgos } = revisarCambioFicha([], motivo, P);
    expect(bloqueaCambio(hallazgos)).toBe(true);
  });

  it('el RFC se juzga por FORMATO, no por largo', () => {
    expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c10', valor: 'XAXX010101000' }], motivo, P).hallazgos)).toBe(false);
    expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c10', valor: 'MDU950301AB1' }], motivo, P).hallazgos)).toBe(false);
    for (const malo of ['XAXX01010100', 'XA010101000', 'XAXX0101010000', '12345', 'XAXX01010100Ñ0']) {
      expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c10', valor: malo }], motivo, P).hallazgos)).toBe(true);
    }
  });

  it('la CURP exige 18 y su forma; el código postal, cinco dígitos', () => {
    expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c30', valor: 'GOHE800101HMNRRD09' }], motivo, P).hallazgos)).toBe(false);
    // 19 caracteres: los 9 que hay en prod
    expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c30', valor: 'GOHE800101HMNRRD099' }], motivo, P).hallazgos)).toBe(true);
    expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c27', valor: '59600' }], motivo, P).hallazgos)).toBe(false);
    for (const malo of ['5960', '596000', 'abcde']) {
      expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c27', valor: malo }], motivo, P).hallazgos)).toBe(true);
    }
  });

  it('el teléfono son 10 dígitos después de normalizar', () => {
    expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c7', valor: '(352) 521-3344' }], motivo, P).hallazgos)).toBe(false);
    expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c8', valor: '521-3344' }], motivo, P).hallazgos)).toBe(true);
    expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c9', valor: '13525213344' }], motivo, P).hallazgos)).toBe(true);
  });

  it('vaciar un teléfono es legítimo; vaciar el nombre no', () => {
    expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c7', valor: '   ' }], motivo, P).hallazgos)).toBe(false);
    expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c3', valor: '  \r\n ' }], motivo, P).hallazgos)).toBe(true);
  });

  it('⭐ lo que la normalización vacía NO es vaciar: es un valor que no se entiende', () => {
    // Si "abcde" en un código postal pasara como vaciado, borraría el dato bueno de Kepler.
    for (const [campo, basura] of [['c27', 'abcde'], ['c7', 'sin tel'], ['c8', '----']] as const) {
      const { hallazgos } = revisarCambioFicha([{ campo, valor: basura }], motivo, P);
      expect(bloqueaCambio(hallazgos)).toBe(true);
      expect(hallazgos.some((h) => h.mensaje.includes(basura))).toBe(true);
    }
    // Y vaciar de verdad sigue siendo legítimo.
    expect(bloqueaCambio(revisarCambioFicha([{ campo: 'c7', valor: '' }], motivo, P).hallazgos)).toBe(false);
  });

  it('⭐ el largo AVISA y no bloquea: el tope real vive en Kepler y no se midió', () => {
    const { hallazgos } = revisarCambioFicha([{ campo: 'c3', valor: unos(90) }], motivo, P);
    expect(avisaCambio(hallazgos)).toBe(true);
    expect(bloqueaCambio(hallazgos)).toBe(false);
    expect(hallazgos.some((h) => h.mensaje.includes('72'))).toBe(true);
    // Y justo en el piso conocido no dice nada.
    expect(revisarCambioFicha([{ campo: 'c3', valor: unos(72) }], motivo, P).hallazgos).toHaveLength(0);
    // Las direcciones, a 40.
    expect(avisaCambio(revisarCambioFicha([{ campo: 'c4', valor: unos(41) }], motivo, P).hallazgos)).toBe(true);
    expect(revisarCambioFicha([{ campo: 'c5', valor: unos(40) }], motivo, P).hallazgos).toHaveLength(0);
  });

  it('la misma casilla dos veces se rechaza en vez de quedarse con la última', () => {
    const { hallazgos } = revisarCambioFicha(
      [{ campo: 'c3', valor: 'UNO' }, { campo: 'c3', valor: 'DOS' }], motivo, P);
    expect(bloqueaCambio(hallazgos)).toBe(true);
  });

  it('un acto de varias casillas devuelve todas normalizadas', () => {
    const { hallazgos, limpios } = revisarCambioFicha([
      { campo: 'c3', valor: ' LA ESQUINA \r' },
      { campo: 'c7', valor: '(352) 521-3344' },
      { campo: 'c27', valor: '59600' },
    ], motivo, P);
    expect(hallazgos).toHaveLength(0);
    expect(limpios).toEqual([
      { campo: 'c3', valor: 'LA ESQUINA' },
      { campo: 'c7', valor: '3525213344' },
      { campo: 'c27', valor: '59600' },
    ]);
  });

  it('⭐ la lista permitida es la MISMA del primitivo que escribe en Kepler', () => {
    expect([...P].sort()).toEqual(['c10', 'c11', 'c27', 'c3', 'c30', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9'].sort());
  });
});
