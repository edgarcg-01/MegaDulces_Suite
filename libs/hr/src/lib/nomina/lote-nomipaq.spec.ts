import type { HrEstadoDia } from '@megadulces/contracts';
import { loteDePersona, resumenDelLote, type IncidenciaDelDia, type ReglaDelLote } from './lote-nomipaq';
import type { DiaDeLaSuite } from './prenomina';

const dia = (fecha: string, estado: HrEstadoDia, incidencias: string[] = []): DiaDeLaSuite => ({ fecha, estado, incidencias });
const regla = (suiteKind: string, nomipaqCode: string | null, estado: 'propuesto' | 'confirmado' = 'confirmado'): ReglaDelLote =>
  ({ suiteKind, nomipaqCode, estado, validFrom: '2026-01-01', validTo: null });

const MAPA: ReglaDelLote[] = [
  regla('falta_reloj', 'FINJ'),
  regla('vacaciones', 'VAC'),
  regla('incapacidad', 'ENFG'),
  regla('permiso_sin_goce', 'PSS', 'propuesto'),
  regla('descanso', null),
];
const SEMANA = { desde: '2026-12-05', hasta: '2026-12-11' };

function incidencias(tabla: Record<string, IncidenciaDelDia[]>) {
  return (fecha: string, tipo: string) => tabla[`${fecha}|${tipo}`] ?? [];
}

describe('[NE.4.3] R3b · el lote de la semana para NomiPAQ', () => {
  it('con regla confirmada y sin folio que pedir, el renglón sale listo', () => {
    const l = loteDePersona({
      ...SEMANA, mapa: MAPA,
      dias: [dia('2026-12-07', 'falta'), dia('2026-12-08', 'justificado', ['vacaciones'])],
      incidenciasDe: incidencias({ '2026-12-08|vacaciones': [{ id: 'v1', folio: null, caso: null }] }),
    });
    expect(l.renglones.map((r) => [r.fecha, r.clave, r.desde, r.motivos, r.incidencias])).toEqual([
      ['2026-12-07', 'FINJ', 'falta_reloj', [], []],
      ['2026-12-08', 'VAC', 'vacaciones', [], ['v1']],
    ]);
  });

  it('una regla que RH no ha confirmado detiene el renglón', () => {
    const l = loteDePersona({
      ...SEMANA, mapa: MAPA, dias: [dia('2026-12-09', 'justificado', ['permiso_sin_goce'])],
      incidenciasDe: incidencias({ '2026-12-09|permiso_sin_goce': [{ id: 'p1', folio: null, caso: null }] }),
    });
    expect(l.renglones.map((r) => r.motivos)).toEqual([['regla_propuesta']]);
  });

  it('una incapacidad sin folio del IMSS se detiene; con folio sale lista y lo lleva', () => {
    const l = loteDePersona({
      ...SEMANA, mapa: MAPA,
      dias: [dia('2026-12-07', 'justificado', ['incapacidad']), dia('2026-12-08', 'justificado', ['incapacidad'])],
      incidenciasDe: incidencias({
        '2026-12-07|incapacidad': [{ id: 'i1', folio: null, caso: null, sitio: 'MOR' }],
        '2026-12-08|incapacidad': [{ id: 'i2', folio: 'AB123456', caso: 'inicial' }],
      }),
    });
    expect(l.renglones.map((r) => [r.fecha, r.motivos, r.folio, r.caso, r.sinFolio])).toEqual([
      ['2026-12-07', ['falta_folio_imss'], null, null, { id: 'i1', sitio: 'MOR' }],
      ['2026-12-08', [], 'AB123456', 'inicial', null],
    ]);
  });

  it('si dos incapacidades tocan el mismo día y una no tiene folio, se detiene', () => {
    const l = loteDePersona({
      ...SEMANA, mapa: MAPA, dias: [dia('2026-12-07', 'justificado', ['incapacidad'])],
      incidenciasDe: incidencias({
        '2026-12-07|incapacidad': [{ id: 'i1', folio: 'AB123456', caso: 'inicial' }, { id: 'i2', folio: null, caso: null }],
      }),
    });
    expect(l.renglones[0].motivos).toEqual(['falta_folio_imss']);
  });

  it('con regla propuesta Y sin folio, el renglón dice los dos motivos', () => {
    const l = loteDePersona({
      ...SEMANA, mapa: [regla('incapacidad', 'ENFG', 'propuesto')], dias: [dia('2026-12-07', 'justificado', ['incapacidad'])],
      incidenciasDe: incidencias({ '2026-12-07|incapacidad': [{ id: 'i1', folio: null, caso: null }] }),
    });
    expect(l.renglones[0].motivos).toEqual(['regla_propuesta', 'falta_folio_imss']);
    const r = resumenDelLote([{ estado: 'en_lote', lote: l }], 1);
    expect([r.detenidos, r.porMotivo, r.cierra]).toEqual([1, { regla_propuesta: 1, falta_folio_imss: 1 }, true]);
  });

  it('un tipo sin equivalente y los días sin medir se declaran, no se mandan', () => {
    const l = loteDePersona({
      ...SEMANA, mapa: MAPA,
      dias: [dia('2026-12-07', 'justificado', ['comision']), dia('2026-12-08', 'sin_dato', ['vacaciones'])],
      incidenciasDe: incidencias({}),
    });
    expect(l.renglones).toEqual([]);
    expect(l.sinEquivalente).toEqual([{ fecha: '2026-12-07', suiteKind: 'comision' }]);
    expect(l.diasSinMedir).toHaveLength(6);
  });

  it('el resumen cuenta listos, detenidos por motivo y personas fuera, y cierra (ley 4)', () => {
    const l = loteDePersona({
      ...SEMANA, mapa: MAPA,
      dias: [dia('2026-12-07', 'falta'), dia('2026-12-08', 'justificado', ['incapacidad']), dia('2026-12-09', 'justificado', ['permiso_sin_goce'])],
      incidenciasDe: incidencias({ '2026-12-08|incapacidad': [{ id: 'i1', folio: null, caso: null }] }),
    });
    const r = resumenDelLote([{ estado: 'en_lote', lote: l }, { estado: 'sin_puente', lote: null }, { estado: 'sin_reloj', lote: null }], 3);
    expect(r).toEqual({
      renglones: 3, listos: 1, detenidos: 2, porMotivo: { regla_propuesta: 1, falta_folio_imss: 1 }, sinEquivalente: 0,
      personas: { en_lote: 1, sin_puente: 1, sin_reloj: 1 }, personasDetenidas: 1, cierra: true,
    });
    expect(resumenDelLote([{ estado: 'en_lote', lote: l }], 4).cierra).toBe(false);
  });
});
