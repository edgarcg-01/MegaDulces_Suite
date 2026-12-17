import { describe, expect, it } from 'vitest';
import type { HrLoteNomipaqDto, HrPersonaLoteDto } from '@megadulces/contracts';
import { filasDelLote, lecturaDelLote, listos, sinFolio, tiposSinEquivalente } from './lote-nomipaq-formato';

const resumen = (o: Partial<HrLoteNomipaqDto['resumen']>): HrLoteNomipaqDto['resumen'] => ({
  renglones: 0, listos: 0, detenidos: 0, porMotivo: { regla_propuesta: 0, falta_folio_imss: 0 }, sinEquivalente: 0,
  personas: { en_lote: 0, sin_puente: 0, sin_reloj: 0 }, personasDetenidas: 0, cierra: true, ...o,
});

const persona = (o: Partial<HrPersonaLoteDto>): HrPersonaLoteDto => ({
  codigo: '0001', nombre: 'Persona Uno', userId: 'u1', estado: 'en_lote', motivoSinPuente: null,
  renglones: [], sinEquivalente: [], diasSinMedir: 0, ...o,
});

describe('[NE.4.3] R3b · formato del lote para NomiPAQ', () => {
  it('la lectura dice cuánto sale listo y cuánto espera', () => {
    expect(lecturaDelLote(resumen({ renglones: 24, listos: 0, detenidos: 24 }))).toBe('De 24 renglones de la semana, ninguno sale listo; 24 esperan.');
    expect(lecturaDelLote(resumen({ renglones: 3, listos: 1, detenidos: 2 }))).toBe('De 3 renglones de la semana, 1 sale listo; 2 esperan.');
    expect(lecturaDelLote(resumen({ renglones: 1, listos: 1 }))).toBe('De 1 renglón de la semana, todos salen listos.');
    expect(lecturaDelLote(resumen({}))).toBe('La Suite no tiene incidencias que mandar a NomiPAQ esta semana.');
  });

  it('las filas llevan el nombre de su clave y de su tipo, y se parten por motivo', () => {
    const p = persona({
      renglones: [
        { fecha: '2026-12-08', clave: 'ENFG', desde: 'incapacidad', incidencias: ['i1'], folio: null, caso: null, sinFolio: { id: 'i1', sitio: 'MOR' }, motivos: ['falta_folio_imss'] },
        { fecha: '2026-12-07', clave: 'VAC', desde: 'vacaciones', incidencias: ['v1'], folio: null, caso: null, sinFolio: null, motivos: [] },
      ],
    });
    const f = filasDelLote([p], new Map([['ENFG', 'Enfermedad general']]), new Map([['incapacidad', 'Incapacidad'], ['vacaciones', 'Vacaciones']]));
    expect(f.map((x) => [x.fecha, x.nombreClave, x.tipo])).toEqual([['2026-12-07', 'VAC', 'Vacaciones'], ['2026-12-08', 'Enfermedad general', 'Incapacidad']]);
    expect(sinFolio(f).map((x) => x.sinFolio)).toEqual([{ id: 'i1', sitio: 'MOR' }]);
    expect(listos(f).map((x) => x.clave)).toEqual(['VAC']);
  });

  it('los tipos sin equivalente se cuentan por días, el que más primero', () => {
    const t = tiposSinEquivalente(
      [persona({ sinEquivalente: [{ fecha: '2026-12-07', tipo: 'comision' }] }), persona({ sinEquivalente: [{ fecha: '2026-12-08', tipo: 'comision' }, { fecha: '2026-12-08', tipo: 'curso' }] })],
      new Map([['comision', 'Comisión']]),
    );
    expect(t).toEqual([{ tipo: 'comision', nombre: 'Comisión', dias: 2 }, { tipo: 'curso', nombre: 'curso', dias: 1 }]);
  });

});
