import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  JOB_ESCRIBIR, JOB_TERMINAR, SIN_LATIDO, latidoDeFila, leerMotor,
} from './comisiones-kepler.motor';

/**
 * `[CB.62.41]` El latido del motor que escribe las comisiones solo.
 *
 * ⛔ Lo que se prueba acá no es que lea una tabla: es que **no confunda los dos ceros**. Desde que la
 * pantalla no tiene botones, lo único que le dice a alguien si el trabajo se está haciendo es este
 * latido — y «corrió y no escribió» (normal) contra «nunca corrió» (nadie está escribiendo nada) son
 * los dos casos que más fácil se dibujan iguales.
 */
describe('[CB.62.41] latidoDeFila', () => {
  const fila = { last_start: '2026-12-07T16:01:42.339Z', status: 'ok', rows_affected: 0, note: '0/13 escritos', error: null };

  it('⭐ una corrida buena se lee entera, con su nota', () => {
    const l = latidoDeFila({ ...fila, rows_affected: 3 });
    expect(l).toEqual({ medido: true, ultima: '2026-12-07T16:01:42.339Z', ok: true, escritos: 3, nota: '0/13 escritos', error: null });
  });

  it('⛔⛔ sin renglón NO se inventa una corrida en cero: eso haría ver «nunca corrió» como «corrió y no escribió»', () => {
    for (const sin of [null, undefined, {}, { last_start: null }]) {
      expect(latidoDeFila(sin)).toEqual(SIN_LATIDO);
      expect(latidoDeFila(sin).medido).toBe(false);
    }
  });

  it('⭐ y los dos casos NO son iguales: cero escritos CON latido sigue siendo medido', () => {
    const cero = latidoDeFila(fila);
    expect(cero.medido).toBe(true);
    expect(cero.escritos).toBe(0);
    expect(cero).not.toEqual(SIN_LATIDO);
  });

  it('una corrida que falló no se reporta como buena', () => {
    const l = latidoDeFila({ ...fila, status: 'error', error: 'se cayó el Kepler de la 05' });
    expect(l.ok).toBe(false);
    expect(l.error).toContain('05');
  });

  it('⛔ la fecha puede llegar como Date (columna timestamptz) y se normaliza, no se pierde', () => {
    const l = latidoDeFila({ ...fila, last_start: new Date('2026-12-07T16:01:42.339Z') });
    expect(l.medido).toBe(true);
    expect(l.ultima).toBe('2026-12-07T16:01:42.339Z');
  });

  it('⛔ `rows_affected` llega como texto desde un bigint: no se convierte en NaN', () => {
    expect(latidoDeFila({ ...fila, rows_affected: '7' }).escritos).toBe(7);
    expect(latidoDeFila({ ...fila, rows_affected: 'x' }).escritos).toBe(0);
  });
});

describe('[CB.62.41] leerMotor', () => {
  const trx = (rows: unknown[]) => ({ raw: async () => ({ rows }) });

  it('⭐ reparte cada renglón a SU trabajo, por su job_key', async () => {
    const m = await leerMotor(trx([
      { job_key: JOB_TERMINAR, last_start: '2026-12-07T16:01:43Z', status: 'ok', rows_affected: 2, note: 'b', error: null },
      { job_key: JOB_ESCRIBIR, last_start: '2026-12-07T16:01:42Z', status: 'ok', rows_affected: 5, note: 'a', error: null },
    ]), 't');
    expect(m.escribir.escritos).toBe(5);
    expect(m.terminar.escritos).toBe(2);
  });

  it('⛔ si falta UNO, ese queda NO MEDIDO y el otro no se contagia', async () => {
    const m = await leerMotor(trx([
      { job_key: JOB_ESCRIBIR, last_start: '2026-12-07T16:01:42Z', status: 'ok', rows_affected: 5, note: 'a', error: null },
    ]), 't');
    expect(m.escribir.medido).toBe(true);
    expect(m.terminar.medido).toBe(false);
  });

  it('⛔⛔ una consulta que revienta NO tumba la propuesta: la procedencia no puede matar al reporte', async () => {
    const roto = { raw: async () => { throw new Error('permission denied for table cron_runs'); } };
    const m = await leerMotor(roto, 't');
    expect(m.escribir).toEqual(SIN_LATIDO);
    expect(m.terminar).toEqual(SIN_LATIDO);
  });
});

/**
 * ⛔⛔ Las dos claves son literales de ESTE archivo y de `bank-recon-aviso.service.ts`, que es quien las
 * escribe. Dos literales iguales en dos archivos es una liga que nadie mantiene: si allá alguien renombra
 * el job, acá el latido pasaría a ser `medido: false` **para siempre** y la pantalla diría «el motor no ha
 * corrido» de un motor que corre cada minuto. Esta prueba es la que lo impide.
 */
describe('[CB.62.41] las claves de los dos trabajos son las que el oyente escribe', () => {
  const fuente = readFileSync(join(__dirname, '..', 'bank-recon-aviso.service.ts'), 'utf8');

  it('⭐ `comisiones_kepler_auto` sigue siendo la clave del que escribe los días', () => {
    expect(fuente).toContain(`jobKey: '${JOB_ESCRIBIR}'`);
  });

  it('⭐ `comisiones_terminar_finanzas_auto` sigue siendo la del que termina los gastos de Finanzas', () => {
    expect(fuente).toContain(`jobKey: '${JOB_TERMINAR}'`);
  });
});
