import { describe, expect, it } from 'vitest';
import type { CobroEscritoPorSuiteDto, CobrosEscritosPorSuiteDto } from '@megadulces/contracts';

import { escritaEnPalabras, ordenEscritas, quienEnPalabras, resumenEscritas } from './cartera-escritas-suite';

const AHORA = new Date('2026-12-16T18:00:00Z');
const x = (o: Partial<CobroEscritoPorSuiteDto>): CobroEscritoPorSuiteDto => ({
  renglon_banco: 'L', fecha_banco: '2026-12-16', sucursal: '06', cliente: 'C1', cliente_nombre: 'Abarrotes', factura: 'UD0801-0000001',
  importe: 100, forma_pago: '03', estado: 'escrito', folio: '0000010', timbrado: true, cancelado: false, origen: 'sola', quien: null,
  intentos: 1, registrado_en: '2026-12-16T15:00:00.000Z', nota: null, ...o,
});

describe('[CAU.1.8] escritas por la Suite, en palabras', () => {
  it('rechazado y en duda piden una mano', () => {
    expect(escritaEnPalabras(x({ estado: 'rechazado', folio: null, timbrado: null, nota: 'Sin saldo' }), AHORA, 48))
      .toMatchObject({ tono: 'mal', estado: 'No entró' });
    expect(escritaEnPalabras(x({ estado: 'rechazado', nota: 'Sin saldo' }), AHORA, 48).detalle).toContain('Sin saldo');
    expect(escritaEnPalabras(x({ estado: 'en_duda', folio: null }), AHORA, 48).tono).toBe('mal');
  });

  it('escrito sin timbre: espera antes del umbral y pide una mano después', () => {
    expect(escritaEnPalabras(x({ timbrado: false, registrado_en: '2026-12-16T15:00:00.000Z' }), AHORA, 48))
      .toMatchObject({ tono: 'espera', estado: 'Por timbrar' });
    expect(escritaEnPalabras(x({ timbrado: false, registrado_en: '2026-12-14T17:00:00.000Z' }), AHORA, 48))
      .toMatchObject({ tono: 'mal', estado: 'Sin timbre' });
  });

  it('timbrado y ya estaba quedaron; cancelado no pide nada', () => {
    expect(escritaEnPalabras(x({}), AHORA, 48)).toMatchObject({ tono: 'ok', estado: 'Timbrado' });
    expect(escritaEnPalabras(x({ estado: 'cedido' }), AHORA, 48)).toMatchObject({ tono: 'ok', estado: 'Ya estaba' });
    expect(escritaEnPalabras(x({ cancelado: true, timbrado: false }), AHORA, 48)).toMatchObject({ tono: 'info', estado: 'Cancelado' });
  });

  it('lo que pide una mano va primero; dentro, lo más nuevo arriba', () => {
    const xs = [
      x({ renglon_banco: 'ok-nuevo', registrado_en: '2026-12-16T17:00:00.000Z' }),
      x({ renglon_banco: 'mal-viejo', estado: 'en_duda', registrado_en: '2026-12-15T10:00:00.000Z' }),
      x({ renglon_banco: 'espera', timbrado: false, registrado_en: '2026-12-16T16:00:00.000Z' }),
      x({ renglon_banco: 'mal-nuevo', estado: 'rechazado', registrado_en: '2026-12-16T12:00:00.000Z' }),
    ];
    expect(ordenEscritas(xs, AHORA, 48).map((r) => r.renglon_banco)).toEqual(['mal-nuevo', 'mal-viejo', 'espera', 'ok-nuevo']);
  });

  it('el resumen cuenta los automáticos, los que piden revisión y dice el tope de hoy', () => {
    const d: CobrosEscritosPorSuiteDto = {
      desde: '2026-11-17', hasta: '2026-12-16', desde_horas: 48, hoy: { tope: 50, usados: 3 },
      cobros: [x({}), x({ origen: 'clic', quien: 'Perla' }), x({ estado: 'rechazado' })],
    };
    expect(resumenEscritas(d, AHORA)).toEqual({ total: 3, solos: 2, problemas: 1, tope: 'hoy 3 de 50 automáticos' });
    expect(resumenEscritas({ ...d, hoy: { tope: 0, usados: 0 } }, AHORA).tope).toBe('el registro automático está apagado');
  });

  it('quién: la Suite sola o la persona del botón', () => {
    expect(quienEnPalabras(x({}))).toBe('La Suite, sola');
    expect(quienEnPalabras(x({ origen: 'clic', quien: 'Perla' }))).toBe('Perla');
    expect(quienEnPalabras(x({ origen: 'clic', quien: null }))).toBe('Una persona');
  });
});
