import { describe, expect, it } from 'vitest';
import type { CobroEscritoPorSuiteDto } from '@megadulces/contracts';

import { aLaVista, detalleDuplicado, escritaEnPalabras, ordenEscritas } from './cartera-escritas-suite';

/**
 * `[CAU.1.9]` Medido el 2026-12-22: la banda escondía los cobros que la Suite ya había timbrado y Crédito tecleó otra vez
 * en Kepler el depósito del 0000780 (Morelia Abastos): un solo depósito en el banco, dos CFDI de pago.
 */
const AHORA = new Date('2026-12-22T18:00:00Z');
const x = (o: Partial<CobroEscritoPorSuiteDto>): CobroEscritoPorSuiteDto => ({
  renglon_banco: 'L', fecha_banco: '2026-12-19', sucursal: '08', cliente: 'C2061', cliente_nombre: 'Laura Valentina',
  factura: 'UD0801-0000293, UD0801-0001004', importe: 13948, forma_pago: '01', estado: 'escrito', folio: '0000780',
  timbrado: true, cancelado: false, origen: 'sola', quien: null, intentos: 1, registrado_en: '2026-12-21T16:21:00.000Z',
  nota: null, ...o,
});
const DUP = { folio: '0000816', cliente: 'C2061', cliente_nombre: 'Laura Valentina', total: 13948, fecha: '2026-12-19', capturado: '2026-12-22' };

describe('[CAU.1.9] cobros de la Suite: el duplicado en Kepler', () => {
  it('un cobro timbrado con otro cobro vivo por el mismo depósito pide una mano, aunque esté timbrado', () => {
    const p = escritaEnPalabras(x({ duplicados: [DUP] }), AHORA, 48);
    expect(p).toMatchObject({ tono: 'mal', estado: 'Duplicado en Kepler' });
    expect(p.detalle).toContain('0000780');
    expect(p.detalle).toContain('0000816');
    expect(p.detalle).toContain('capturado el 22 dic');
    expect(p.detalle).toContain('cancela en Kepler');
  });

  it('sin duplicados (vacío o sin el campo) sigue siendo «Timbrado» y dice que no se capture otra vez', () => {
    expect(escritaEnPalabras(x({ duplicados: [] }), AHORA, 48)).toMatchObject({ tono: 'ok', estado: 'Timbrado' });
    const p = escritaEnPalabras(x({}), AHORA, 48);
    expect(p.tono).toBe('ok');
    expect(p.detalle).toContain('no lo captures otra vez');
  });

  it('cancelado gana: si la Suite canceló el suyo, ya no es un duplicado que atender', () => {
    expect(escritaEnPalabras(x({ cancelado: true, duplicados: [DUP] }), AHORA, 48).estado).toBe('Cancelado');
  });

  it('el duplicado de otro cliente lo nombra; dos duplicados se cuentan', () => {
    const otro = { ...DUP, folio: '0000817', cliente: 'C9999', cliente_nombre: 'Abarrotes Lupita' };
    const d = detalleDuplicado(x({ duplicados: [DUP, otro] }));
    expect(d).toContain('otros 2 cobros');
    expect(d).toContain('0000817 de Abarrotes Lupita');
    expect(d).not.toContain('0000816 de');
  });

  it('el duplicado va arriba de todo, con lo que pide una mano', () => {
    const xs = [x({ renglon_banco: 'ok' }), x({ renglon_banco: 'dup', duplicados: [DUP], registrado_en: '2026-12-16T10:00:00.000Z' })];
    expect(ordenEscritas(xs, AHORA, 48).map((r) => r.renglon_banco)).toEqual(['dup', 'ok']);
  });
});

describe('[CAU.1.9] lo que se ve sin abrir nada', () => {
  it('lo timbrado de los últimos 7 días se ve: es lo que nadie debe teclear otra vez', () => {
    expect(aLaVista(x({}), AHORA, 48)).toBe(true);
    expect(aLaVista(x({ registrado_en: '2026-12-15T19:00:00.000Z' }), AHORA, 48)).toBe(true);
  });

  it('lo timbrado de hace más de 7 días queda a un clic; lo que pide una mano se ve aunque sea viejo', () => {
    expect(aLaVista(x({ registrado_en: '2026-12-10T10:00:00.000Z' }), AHORA, 48)).toBe(false);
    expect(aLaVista(x({ registrado_en: '2026-12-10T10:00:00.000Z', duplicados: [DUP] }), AHORA, 48)).toBe(true);
    expect(aLaVista(x({ estado: 'rechazado', folio: null, timbrado: null, registrado_en: '2026-11-30T10:00:00.000Z' }), AHORA, 48)).toBe(true);
  });

  it('lo cancelado no ocupa lugar', () => {
    expect(aLaVista(x({ cancelado: true }), AHORA, 48)).toBe(false);
  });
});
