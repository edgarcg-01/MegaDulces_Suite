import type { TraspasoDetectado } from '@megadulces/contracts';

import {
  MAX_INTENTOS, camposDelResultado, candidatosDeLaPasada, evidenciaCongelada, foliosConocidos, retomable,
  type FilaBitacoraTraspaso,
} from './traspasos-kepler.pasada';

/**
 * `[CB.96]` Las reglas de la pasada automática. Puro.
 * ⭐ CONTROL: un traspaso `falta_en_kepler` sin nada en la bitácora sale como candidato; uno `en_kepler`, no.
 */
const pierna = (id: string, clave: string) => ({ cuenta_id: id, etiqueta: clave, clave_kepler: clave, renglon_id: `r-${id}`, concepto: null, hora: null });
const t = (clave: string, fecha: string, estado: TraspasoDetectado['estado'], folio: string | null = null): TraspasoDetectado => ({
  clave, fecha, origen: pierna('a', '1604'), destino: pierna('b', '2169'), importe: 1000, dias: 0, evidencia: 2, llave: true,
  evidencias: ['entrada_nombra_cuenta', 'llave_compartida'], fuente: 'descarga', estado,
  kepler: folio ? { sucursal: '00', folio, fecha, capturado: fecha, dias_de_atraso: 0 } : null,
});
const AHORA = '2026-12-01T20:00:00.000Z';
const fila = (pair_key: string, status: FilaBitacoraTraspaso['status'], extra: Partial<FilaBitacoraTraspaso> = {}): FilaBitacoraTraspaso =>
  ({ pair_key, status, confirmed_by: null, confirmed_by_name: null, confirmed_at: null, attempts: 1, kepler_folio: null, updated_at: '2026-12-01T19:59:00.000Z', ...extra });

describe('la pasada automática (CB.96)', () => {
  it('CONTROL: lo que falta en Kepler se escribe solo; lo que Kepler tiene, no', () => {
    const c = candidatosDeLaPasada([t('x', '2026-11-23', 'falta_en_kepler'), t('y', '2026-11-19', 'en_kepler', '0001324')], new Map(), AHORA);
    expect(c.map((x) => [x.traspaso.clave, x.confirmadoPor])).toEqual([['x', null]]);
  });

  it('por confirmar: sólo con la confirmación de una persona', () => {
    const traspasos = [t('p', '2026-05-12', 'por_confirmar'), t('q', '2026-05-13', 'por_confirmar')];
    const b = new Map([['p', fila('p', 'confirmado', { confirmed_by_name: 'tesoreria.uno', confirmed_at: AHORA, attempts: 0 })]]);
    expect(candidatosDeLaPasada(traspasos, b, AHORA).map((x) => [x.traspaso.clave, x.confirmadoPor])).toEqual([['p', 'tesoreria.uno']]);
  });

  it('⛔ la confirmación cuenta aunque el usuario no traiga id (lo encontró el arnés local, 2026-12-01)', () => {
    const b = new Map([['p', fila('p', 'confirmado', { confirmed_by: null, confirmed_by_name: 'tesoreria.uno', confirmed_at: AHORA, attempts: 0 })]]);
    expect(candidatosDeLaPasada([t('p', '2026-05-12', 'por_confirmar')], b, AHORA)).toHaveLength(1);
    // y una confirmada que Kepler rechazó se reintenta sin perder la confirmación
    const r = new Map([['p', fila('p', 'rechazado', { confirmed_by_name: 'tesoreria.uno', confirmed_at: AHORA, attempts: 1 })]]);
    expect(candidatosDeLaPasada([t('p', '2026-05-12', 'por_confirmar')], r, AHORA).map((x) => x.confirmadoPor)).toEqual(['tesoreria.uno']);
  });

  it('⛔ nunca: Kepler con otra cuenta, cuenta sin Kepler', () => {
    expect(candidatosDeLaPasada([t('k', '2026-10-28', 'kepler_con_otra_cuenta'), t('s', '2026-10-28', 'cuenta_sin_kepler')], new Map(), AHORA)).toEqual([]);
  });

  it('el orden es del más viejo al más nuevo (el historial primero)', () => {
    const c = candidatosDeLaPasada([t('n', '2026-11-23', 'falta_en_kepler'), t('m', '2026-05-12', 'falta_en_kepler')], new Map(), AHORA);
    expect(c.map((x) => x.traspaso.clave)).toEqual(['m', 'n']);
  });

  it('qué se reintenta: escrito y ligado nunca; rechazado hasta el tope; escribiendo sólo si se quedó colgado', () => {
    expect(retomable(fila('a', 'escrito'), AHORA)).toBe(false);
    expect(retomable(fila('a', 'ligado'), AHORA)).toBe(false);
    expect(retomable(fila('a', 'rechazado', { attempts: MAX_INTENTOS - 1 }), AHORA)).toBe(true);
    expect(retomable(fila('a', 'rechazado', { attempts: MAX_INTENTOS }), AHORA)).toBe(false);
    expect(retomable(fila('a', 'escribiendo'), AHORA)).toBe(false);
    expect(retomable(fila('a', 'escribiendo', { updated_at: '2026-12-01T19:40:00.000Z' }), AHORA)).toBe(true);
    expect(retomable(fila('a', 'en_duda'), AHORA)).toBe(true);
    expect(retomable(fila('a', 'apagado'), AHORA)).toBe(true);
    expect(retomable(undefined, AHORA)).toBe(true);
  });

  it('los folios con dueño: los ligados por el detector y los escritos o ligados en la bitácora', () => {
    const s = foliosConocidos([t('y', '2026-11-19', 'en_kepler', '0001324')],
      [fila('a', 'escrito', { kepler_folio: '0001330' }), fila('b', 'ligado', { kepler_folio: '0001331' }), fila('c', 'rechazado', { kepler_folio: '0001332' })]);
    expect([...s].sort()).toEqual(['0001324', '0001330', '0001331']);
  });

  it('lo que queda en la bitácora con cada resultado', () => {
    expect(camposDelResultado({ estado: 'escrito', folio: '0001330', poliza: 497, tablaPoliza: 'kdc22611', marca: 'SUITE TR-ABCDEF01' }, null, AHORA))
      .toMatchObject({ status: 'escrito', kepler_folio: '0001330', kepler_poliza: 497, written_at: AHORA });
    expect(camposDelResultado({ estado: 'ya_estaba', folio: '0001330', como: 'marca' }, 'en_duda', AHORA)).toMatchObject({ status: 'escrito' });
    expect(camposDelResultado({ estado: 'ya_estaba', folio: '0001324', como: 'mismas_cuentas' }, null, AHORA)).toMatchObject({ status: 'ligado', kepler_folio: '0001324' });
    expect(camposDelResultado({ estado: 'apagado', motivo: 'x' }, 'confirmado', AHORA)).toMatchObject({ status: 'confirmado' });
    expect(camposDelResultado({ estado: 'apagado', motivo: 'x' }, null, AHORA)).toMatchObject({ status: 'apagado' });
    expect(camposDelResultado({ estado: 'en_duda', motivo: 'x' }, null, AHORA)).toMatchObject({ status: 'en_duda' });
    expect(camposDelResultado({ estado: 'rechazado', motivo: 'x' }, null, AHORA)).toMatchObject({ status: 'rechazado', note: 'x' });
  });

  it('la evidencia congelada lleva las dos piernas, la evidencia y la versión del detector', () => {
    const e = evidenciaCongelada(t('x', '2026-11-23', 'falta_en_kepler'), AHORA);
    expect(e).toMatchObject({ version: 'CB.99', clave: 'x', fecha: '2026-11-23', importe: 1000, evidencias: ['entrada_nombra_cuenta', 'llave_compartida'] });
    expect((e['origen'] as { etiqueta: string }).etiqueta).toBe('1604');
  });
});
