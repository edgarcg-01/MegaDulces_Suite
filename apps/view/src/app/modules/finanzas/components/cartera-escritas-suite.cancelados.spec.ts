import { describe, expect, it } from 'vitest';
import type { CobroEscritoPorSuiteDto } from '@megadulces/contracts';

import { aLaVista, canceladoReciente, escritaEnPalabras } from './cartera-escritas-suite';

/**
 * `[CAU.1.9]` Medido el 2026-12-22: Crédito canceló en Kepler los dos repartos que la Suite hizo en Canindo (0001126 y
 * 0001127) y no los volvió a capturar; la banda los escondía porque «cancelado no pide nada».
 */
const AHORA = new Date('2026-12-22T23:00:00Z');
const x = (o: Partial<CobroEscritoPorSuiteDto>): CobroEscritoPorSuiteDto => ({
  renglon_banco: 'L', fecha_banco: '2026-12-18', sucursal: '06', cliente: 'C3033', cliente_nombre: 'Ana Laura Valadez',
  factura: 'UD0801-0000187, UD0801-0000282', importe: 63118, forma_pago: '01', estado: 'escrito', folio: '0001127',
  timbrado: true, cancelado: true, origen: 'sola', quien: null, intentos: 1, registrado_en: '2026-12-21T15:18:00.000Z',
  nota: null, ...o,
});

describe('[CAU.1.9] cobros de la Suite cancelados en Kepler', () => {
  it('lo cancelado en los últimos 7 días se ve, aunque no pida una mano', () => {
    expect(aLaVista(x({}), AHORA, 48)).toBe(false);
    expect(canceladoReciente(x({}), AHORA)).toBe(true);
  });

  it('lo cancelado hace más de 7 días, lo que no está cancelado y lo que no se escribió no cuentan', () => {
    expect(canceladoReciente(x({ registrado_en: '2026-12-10T10:00:00.000Z' }), AHORA)).toBe(false);
    expect(canceladoReciente(x({ cancelado: false }), AHORA)).toBe(false);
    expect(canceladoReciente(x({ estado: 'rechazado', folio: null }), AHORA)).toBe(false);
  });

  it('dice que el depósito quedó sin ese cobro y qué revisar', () => {
    const p = escritaEnPalabras(x({}), AHORA, 48);
    expect(p).toMatchObject({ tono: 'info', estado: 'Cancelado' });
    expect(p.detalle).toContain('0001127');
    expect(p.detalle).toContain('vuelven a quedar por pagar');
  });
});
