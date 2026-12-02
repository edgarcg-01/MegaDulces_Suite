import { describe, expect, it } from 'vitest';
import { PERIODO_ARRANQUE, PERIODO_POR_DEFECTO_REVISION, esPeriodoRapido, periodoEnUrl, periodoInicial } from './periodo-revision';

/** `[RE.91]` El periodo con que abre Revisión de facturas. */
const q = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });

describe('[RE.91] periodoInicial', () => {
  it('la puerta de Revisión, sin nada en la URL, abre en los últimos 7 días', () => {
    expect(periodoInicial(q({}), true)).toEqual({ modo: 'rapido', clave: PERIODO_POR_DEFECTO_REVISION });
    expect(PERIODO_POR_DEFECTO_REVISION).toBe('d7');
  });

  it('CONTROL: el Listado de Control (otra puerta) sigue abriendo desde el arranque', () => {
    expect(periodoInicial(q({}), false)).toEqual({ modo: 'arranque' });
  });

  it('«desde el arranque» elegido a mano se respeta (viaja en la URL)', () => {
    expect(periodoInicial(q({ periodo: PERIODO_ARRANQUE }), true)).toEqual({ modo: 'arranque' });
  });

  it('un rango rápido de la URL se recalcula (viaja la clave, no las fechas)', () => {
    expect(periodoInicial(q({ periodo: 'mes', from: '2026-01-01', to: '2026-01-31' }), true)).toEqual({ modo: 'rapido', clave: 'mes' });
  });

  it('un rango a mano manda sobre el default', () => {
    expect(periodoInicial(q({ bandeja: 'revisar', from: '2026-11-25', to: '2026-12-01' }), true))
      .toEqual({ modo: 'rango', from: '2026-11-25', to: '2026-12-01' });
  });

  it('los links que cuentan toda la historia NO se recortan a 7 días', () => {
    // La campana: «N facturas devueltas» es de toda la historia.
    expect(periodoInicial(q({ bandeja: 'devueltas' }), true)).toEqual({ modo: 'arranque' });
    expect(periodoInicial(q({ bandeja: 'devueltas', suc: '03' }), true)).toEqual({ modo: 'arranque' });
    // El «ver todo» de una sucursal y los links viejos por estado.
    expect(periodoInicial(q({ suc: '03' }), true)).toEqual({ modo: 'arranque' });
    expect(periodoInicial(q({ estado: 'validado' }), true)).toEqual({ modo: 'arranque' });
  });

  it('una bandeja de trabajo sin periodo (link viejo) abre en 7 días', () => {
    expect(periodoInicial(q({ bandeja: 'revisar' }), true)).toEqual({ modo: 'rapido', clave: 'd7' });
  });

  it('basura en la URL se ignora: ni un periodo inventado ni una fecha que no es fecha', () => {
    expect(periodoInicial(q({ periodo: 'rango' }), true)).toEqual({ modo: 'rapido', clave: 'd7' });
    expect(periodoInicial(q({ periodo: 'rezago' }), false)).toEqual({ modo: 'arranque' });
    expect(periodoInicial(q({ from: 'ayer' }), true)).toEqual({ modo: 'rapido', clave: 'd7' });
  });
});

describe('[RE.91] periodoEnUrl', () => {
  it('un rango rápido viaja como clave, sin fechas', () => {
    expect(periodoEnUrl({ preset: 'd7', from: '2026-11-25', to: '2026-12-01', rezago: false, puertaRevision: true }))
      .toEqual({ periodo: 'd7', from: null, to: null });
  });
  it('un rango a mano viaja con sus fechas', () => {
    expect(periodoEnUrl({ preset: '', from: '2026-11-01', to: undefined, rezago: false, puertaRevision: true }))
      .toEqual({ periodo: null, from: '2026-11-01', to: null });
  });
  it('«desde el arranque» se escribe en la puerta de Revisión (no es su default) y no en el Listado', () => {
    expect(periodoEnUrl({ preset: '', rezago: false, puertaRevision: true })).toEqual({ periodo: 'arranque', from: null, to: null });
    expect(periodoEnUrl({ preset: '', rezago: false, puertaRevision: false })).toEqual({ periodo: null, from: null, to: null });
  });
  it('el rezago no lleva periodo', () => {
    expect(periodoEnUrl({ preset: '', rezago: true, puertaRevision: true })).toEqual({ periodo: null, from: null, to: null });
  });
  it('ida y vuelta: lo que se escribe es lo que se lee', () => {
    for (const s of [
      { preset: 'd30', rezago: false, puertaRevision: true },
      { preset: '', from: '2026-10-01', to: '2026-10-31', rezago: false, puertaRevision: true },
      { preset: '', rezago: false, puertaRevision: true },
    ]) {
      const u = periodoEnUrl(s);
      const leido = periodoInicial(q(Object.fromEntries(Object.entries(u).filter(([, v]) => v != null)) as Record<string, string>), true);
      if (s.preset) expect(leido).toEqual({ modo: 'rapido', clave: s.preset });
      else if (s.from) expect(leido).toEqual({ modo: 'rango', from: s.from, to: s.to });
      else expect(leido).toEqual({ modo: 'arranque' });
    }
  });
  it('esPeriodoRapido sólo acepta las opciones del menú', () => {
    expect(esPeriodoRapido('d7')).toBe(true);
    expect(esPeriodoRapido('rango')).toBe(false);
    expect(esPeriodoRapido('arranque')).toBe(false);
    expect(esPeriodoRapido(null)).toBe(false);
  });
});
