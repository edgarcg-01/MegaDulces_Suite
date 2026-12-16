import { describe, expect, it } from 'vitest';
import type { PagoPendienteDeClienteDto } from '@megadulces/contracts';

import { pendienteEnPalabras } from './cartera-pagos-banco';

/** `[CAU.4.5]` La línea de pendientes de Crédito dice cuántos depósitos esperan que se repartan entre facturas. */
describe('[CAU.4.5] la línea de pendientes cuenta lo que hay por repartir', () => {
  const p = (depositos: number, revisar: number, por_repartir: number): PagoPendienteDeClienteDto => (
    { sucursal: '08', cliente: 'C1001', cliente_nombre: null, depositos, importe: 1, revisar, registrables: 0, por_repartir });

  it('todos por repartir, algunos, y junto con lo que Kepler dice distinto', () => {
    expect(pendienteEnPalabras(p(1, 0, 1))).toBe('1 depósito, por repartir');
    expect(pendienteEnPalabras(p(3, 0, 2))).toBe('3 depósitos, 2 por repartir');
    expect(pendienteEnPalabras(p(3, 1, 2))).toBe('3 depósitos, en 1 Kepler dice otra cosa, 2 por repartir');
  });

  it('sin el campo (servidor anterior) dice lo mismo que antes', () => {
    expect(pendienteEnPalabras({ ...p(2, 0, 0), por_repartir: undefined })).toBe('2 depósitos');
  });
});
