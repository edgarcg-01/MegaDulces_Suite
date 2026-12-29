import { describe, expect, it } from 'vitest';
import {
  diasDelRangoSalidas,
  revisaRangoDeSalidas,
  SALIDAS_MAX_DIAS_RANGO,
} from './salidas-tope-del-rango.contract';

/**
 * [SAL] El tope del rango de «Salidas».
 *
 * Lo que estas pruebas tienen que poder encontrar: un tope que deje pasar un año (el defecto que
 * tumbó la API dos veces el 29-dic), uno que corra el borde, y un mensaje que no diga qué hacer.
 */
describe('tope del rango de Salidas [SAL]', () => {
  describe('diasDelRangoSalidas cuenta los dos extremos', () => {
    it('el mismo día es 1, no 0', () => {
      expect(diasDelRangoSalidas('2026-12-29', '2026-12-29')).toBe(1);
    });

    it('cuenta los presets de la pantalla tal como ella los arma', () => {
      // La pantalla hace `from.setDate(to.getDate() - n)`, así que «7 días» abarca 8 fechas.
      expect(diasDelRangoSalidas('2026-12-22', '2026-12-29')).toBe(8);
      expect(diasDelRangoSalidas('2026-12-08', '2026-12-29')).toBe(22);
    });

    it('no se descuadra al cruzar el cambio de horario', () => {
      // En México el horario de verano terminó el 2026-10-25. Si se usara hora local en vez de
      // UTC, este rango daría 31.04 días y el redondeo escondería el defecto en otros rangos.
      expect(diasDelRangoSalidas('2026-10-10', '2026-11-09')).toBe(31);
    });
  });

  describe('qué deja pasar', () => {
    it('deja pasar los tres presets de la pantalla (7, 15 y 21 días)', () => {
      expect(revisaRangoDeSalidas('2026-12-22', '2026-12-29')).toBeNull();
      expect(revisaRangoDeSalidas('2026-12-14', '2026-12-29')).toBeNull();
      expect(revisaRangoDeSalidas('2026-12-08', '2026-12-29')).toBeNull();
    });

    it('deja pasar un trimestre exacto: el borde es INCLUSIVO', () => {
      const from = '2026-09-28';
      const to = '2026-12-29';
      expect(diasDelRangoSalidas(from, to)).toBe(SALIDAS_MAX_DIAS_RANGO);
      expect(revisaRangoDeSalidas(from, to)).toBeNull();
    });
  });

  describe('qué frena — sin esto la API vuelve a morir', () => {
    it('frena un día más que el tope', () => {
      const from = '2026-09-27';
      const to = '2026-12-29';
      expect(diasDelRangoSalidas(from, to)).toBe(SALIDAS_MAX_DIAS_RANGO + 1);
      expect(revisaRangoDeSalidas(from, to)).not.toBeNull();
    });

    it('frena el año entero, que es el caso medido que tumbó la API', () => {
      expect(revisaRangoDeSalidas('2026-01-01', '2026-12-31')).not.toBeNull();
    });

    it('frena varios años', () => {
      expect(revisaRangoDeSalidas('2020-01-01', '2026-12-31')).not.toBeNull();
    });
  });

  describe('el mensaje le sirve a quien lo lee', () => {
    const mensaje = revisaRangoDeSalidas('2026-01-01', '2026-12-31') as string;

    it('dice CUÁNTOS días pidió', () => {
      expect(mensaje).toContain('365');
    });

    it('dice cuántos CABEN', () => {
      expect(mensaje).toContain(String(SALIDAS_MAX_DIAS_RANGO));
    });

    it('dice QUÉ HACER: ofrece la salida que sí cubre períodos largos', () => {
      expect(mensaje).toContain('Año');
    });
  });
});
