import { describe, expect, it } from 'vitest';
import type { CobroSinTimbreDto } from '@megadulces/contracts';

import { SIN_TIMBRE_QUE_HACER, sinTimbreEnPalabras } from './bancos-cobros-clientes';

/** `[CAU.1.6]` Bancos › Cobros de clientes › «Registrados sin timbre»: la línea de cada cobro. */
const cobro = (o: Partial<CobroSinTimbreDto>): CobroSinTimbreDto => ({
  renglon_banco: 'L1', fecha_banco: '2026-12-10', sucursal: '06', folio: '0001080', cliente: 'C1001', cliente_nombre: 'ABARROTES LUPITA',
  factura: 'UD0801-0000951', importe: 1500, forma_pago: '03', registrado_en: '2026-12-11T17:00:00.000Z', horas: 76, ...o,
});

describe('[CAU.1.6] Registrados sin timbre — la línea', () => {
  it('⭐ dice el día en que se registró (hora de México) y hace cuántos días', () => {
    expect(sinTimbreEnPalabras(cobro({}))).toBe('Registrado el 11 dic, hace 3 días, y Kepler no lo timbró');
  });

  it('el día es el de México, no el de UTC: las 01:30 UTC del 12 son las 19:30 del 11', () => {
    expect(sinTimbreEnPalabras(cobro({ registrado_en: '2026-12-12T01:30:00.000Z' }))).toContain('el 11 dic');
  });

  it('con menos de dos días se dice en horas (el aviso empieza a las 48)', () => {
    expect(sinTimbreEnPalabras(cobro({ horas: 47 }))).toContain('hace 47 horas');
    expect(sinTimbreEnPalabras(cobro({ horas: 48 }))).toContain('hace 2 días');
  });

  it('lo que se hace con él no promete que Kepler lo timbre después', () => {
    expect(SIN_TIMBRE_QUE_HACER).toMatch(/cancélalo en Kepler/);
    expect(SIN_TIMBRE_QUE_HACER).toMatch(/no lo vuelve a timbrar/);
  });
});
