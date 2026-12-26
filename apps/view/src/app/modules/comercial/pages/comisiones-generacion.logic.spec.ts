import { describe, expect, it } from 'vitest';
import { estadoGenerada, hayQueReintentar, resumenGeneracion, rotuloGrupo, type GeneracionRD, type SolicitudGeneradaRD } from './comisiones-generacion.logic';

/** `[RD.C3.15]` Cómo se lee lo que generó la autorización. */
const s = (p: Partial<SolicitudGeneradaRD>): SolicitudGeneradaRD => ({
  id: 'x', group_key: 'Padre Hidalgo|ruta_directa', sucursal: '04', project_code: null, department_code: null, total: 100,
  renglones: 2, status: 'creada', motivo: null, expense_proof_id: 'v', folio_solicitud: null, kepler_request_status: 'pending',
  attempts: 1, updated_at: '2026-12-30T10:00:00', hace_min: 0, ...p,
});
const g = (...xs: SolicitudGeneradaRD[]): GeneracionRD => ({ run_id: 'r', genera: true, solicitudes: xs });

describe('[RD.C3.15] lo que generó la autorización', () => {
  it('el grupo se nombra por zona y tipo, nunca por su clave', () => {
    expect(rotuloGrupo('Padre Hidalgo|vecinal')).toBe('Padre Hidalgo · vecinal');
    expect(rotuloGrupo('Canindo|ruta_directa')).toBe('Canindo · ruta directa');
  });

  it('una pedida dice cómo va en Kepler, con su folio cuando ya lo tiene', () => {
    expect(estadoGenerada(s({ kepler_request_status: 'written', folio_solicitud: '4521' }))).toEqual({ texto: 'En Kepler, folio 4521', tono: 'success' });
    expect(estadoGenerada(s({ kepler_request_status: 'pending' })).texto).toBe('Firmada, escribiéndose en Kepler');
    expect(estadoGenerada(s({ kepler_request_status: 'rejected_by_kepler' })).tono).toBe('danger');
  });

  it('la no generada dice que la teclea Prevención; la que se quedó a medias no se pinta como «pidiéndose»', () => {
    expect(estadoGenerada(s({ status: 'no_generada' })).texto).toMatch(/la teclea Prevención/);
    expect(estadoGenerada(s({ status: 'procesando', hace_min: 2 })).texto).toBe('Pidiéndose');
    expect(estadoGenerada(s({ status: 'procesando', hace_min: 30 })).texto).toBe('Se quedó a medias');
  });

  it('se ofrece reintentar sólo si algo falló o se quedó a medias', () => {
    expect(hayQueReintentar(g(s({}), s({ status: 'no_generada' })))).toBe(false);
    expect(hayQueReintentar(g(s({ status: 'fallo' })))).toBe(true);
    expect(hayQueReintentar(g(s({ status: 'procesando', hace_min: 30 })))).toBe(true);
    expect(hayQueReintentar(null)).toBe(false);
  });

  it('el resumen cuenta cada estado una vez y la suma da el total', () => {
    const x = g(s({}), s({}), s({ status: 'no_generada' }), s({ status: 'fallo' }), s({ status: 'pendiente' }));
    expect(resumenGeneracion(x)).toBe('2 pedidas · 1 por pedir · 1 sin generar · 1 falló');
  });
});
