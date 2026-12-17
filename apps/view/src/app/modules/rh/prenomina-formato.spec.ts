import type { HrPersonaPrenominaDto, HrPrenominaSombraDto } from '@megadulces/contracts';
import {
  conteoDePersona, cuentaPorVista, diasDePersona, esVista, estadoEnPalabras, filasDeClave, filasDePersonas, filtrarFilas,
  lecturaDeLaSemana, mapaDe, motivoSinPuenteEnPalabras, ordenarFilas, semanaEnPalabras, totalDeClaves,
} from './prenomina-formato';

const r = (fecha: string, clave: string, resultado: 'coincide' | 'solo_suite' | 'solo_nomipaq', desde: string | null = null, sinMedir = false) =>
  ({ fecha, clave, resultado, desde, sinMedir });

const persona = (codigo: string, estado: HrPersonaPrenominaDto['estado'], renglones: HrPersonaPrenominaDto['renglones'] = [], plazas: string[] = []): HrPersonaPrenominaDto => ({
  codigo, nombre: `PERSONA ${codigo}`, liga: estado === 'sin_puente' ? null : 'nombre', motivoSinPuente: estado === 'sin_puente' ? 'ambiguo' : null,
  userId: estado === 'sin_puente' ? null : `u${codigo}`, plazas, estado, renglones, sinMapa: [], diasSinMedir: 0,
});

const resumen = (o: Partial<HrPrenominaSombraDto['resumen']>): HrPrenominaSombraDto['resumen'] => ({
  personas: 0, cuadran: 0, difieren: 0, sinPuente: 0, sinReloj: 0, testigo: 0, coincide: 0, soloSuite: 0, soloNomipaq: 0,
  soloNomipaqSinMedir: 0, cierra: true, porClave: [], sinMapa: [], plazas: 0, ...o,
});

describe('[NE.4.2] prenómina contra NomiPAQ — formato', () => {
  it('cuenta cada renglón de una persona en su lado, y lo no medido dentro de «sólo NomiPAQ»', () => {
    const p = persona('1', 'difiere', [
      r('2026-12-07', 'FINJ', 'coincide'), r('2026-12-08', 'VAC', 'solo_suite', 'vacaciones'),
      r('2026-12-09', 'FINJ', 'solo_nomipaq', null, true), r('2026-12-10', 'SRDN', 'solo_nomipaq'),
    ]);
    expect(conteoDePersona(p)).toEqual({ coincide: 1, soloSuite: 1, soloNomipaq: 2, sinMedir: 1 });
  });

  it('filtra por vista y por clave, y «todas» no esconde a nadie', () => {
    const filas = filasDePersonas([
      persona('1', 'difiere', [r('2026-12-07', 'FINJ', 'solo_suite', 'falta_reloj')], ['sucursal-ph']),
      persona('2', 'cuadra'),
      persona('3', 'sin_reloj', [r('2026-12-08', 'VAC', 'solo_nomipaq', null, true)]),
      persona('4', 'sin_puente'),
    ], new Map([['sucursal-ph', 'Sucursal PH']]));
    expect(filas[0].plazas).toBe('Sucursal PH');
    expect(filtrarFilas(filas, 'difieren', null).map((f) => f.codigo)).toEqual(['1']);
    expect(filtrarFilas(filas, 'todas', null)).toHaveLength(4);
    expect(filtrarFilas(filas, 'todas', 'VAC').map((f) => f.codigo)).toEqual(['3']);
    // ⛔ negativa: una clave que nadie tiene no deja pasar a nadie
    expect(filtrarFilas(filas, 'todas', 'MAT')).toEqual([]);
    expect(cuentaPorVista(filas.map((f) => f.persona))).toEqual({ difieren: 1, sin_reloj: 1, sin_puente: 1, cuadran: 1, todas: 4 });
  });

  it('primero quien más se contradice; un día sin medir pesa después que uno medido', () => {
    const filas = filasDePersonas([
      persona('A', 'difiere', [r('2026-12-07', 'FINJ', 'solo_nomipaq', null, true), r('2026-12-08', 'FINJ', 'solo_nomipaq', null, true)]),
      persona('B', 'difiere', [r('2026-12-07', 'FINJ', 'solo_suite', 'falta_reloj')]),
      persona('C', 'cuadra'),
    ], new Map());
    expect(ordenarFilas(filas).map((f) => f.codigo)).toEqual(['B', 'A', 'C']);
  });

  it('la lectura dice cuánto coincide de lo tecleado y cuánto es un día sin medir', () => {
    expect(lecturaDeLaSemana(resumen({ testigo: 76, coincide: 5, soloNomipaq: 71, soloNomipaqSinMedir: 51 })))
      .toBe('De 76 incidencias tecleadas en NomiPAQ, la Suite coincide en 5. De las 71 que sólo tiene NomiPAQ, 51 caen en días que la Suite no midió.');
    expect(lecturaDeLaSemana(resumen({ testigo: 1, coincide: 1 }))).toBe('De 1 incidencia tecleada en NomiPAQ, la Suite coincide en 1.');
    expect(lecturaDeLaSemana(resumen({}))).toBe('No se tecleó ninguna incidencia en NomiPAQ esta semana.');
  });

  it('el cruce por tipo pone primero la de más desacuerdo y suma todo en el total', () => {
    const filas = filasDeClave(resumen({ porClave: [
      { clave: 'FINJ', coincide: 4, soloSuite: 8, soloNomipaq: 56 },
      { clave: 'VAC', coincide: 1, soloSuite: 8, soloNomipaq: 1 },
      { clave: 'ZZZ', coincide: 0, soloSuite: 0, soloNomipaq: 1 },
    ] }), mapaDe([{ clave: 'FINJ', nombre: 'Faltas injustificadas' }], 'clave', 'nombre'));
    expect(filas.map((f) => f.clave)).toEqual(['FINJ', 'VAC', 'ZZZ']);
    expect(filas[0].nombre).toBe('Faltas injustificadas');
    expect(filas[1].nombre).toBe('VAC'); // sin nombre de NomiPAQ se queda su clave: no se inventa
    expect(totalDeClaves(filas)).toEqual({ coincide: 5, soloSuite: 16, soloNomipaq: 58 });
  });

  it('los días de una persona salen en orden, con lo que dice cada lado', () => {
    const dias = diasDePersona(persona('1', 'difiere', [
      r('2026-12-09', 'FINJ', 'solo_nomipaq', null, true),
      r('2026-12-07', 'FINJ', 'solo_suite', 'falta_reloj'),
      r('2026-12-07', 'VAC', 'coincide', 'algo_nuevo'),
    ]), new Map([['FINJ', 'Faltas injustificadas']]), new Map([['falta_reloj', 'Día sin checar']]));
    expect(dias.map((d) => d.fecha)).toEqual(['2026-12-07', '2026-12-09']);
    expect(dias[0].etiqueta).toBe('lunes 7 de diciembre');
    expect(dias[0].renglones[0]).toMatchObject({ incidencia: 'Faltas injustificadas', lado: 'Sólo en la Suite', enLaSuite: 'Día sin checar' });
    expect(dias[0].renglones[1]).toMatchObject({ lado: 'En las dos', enLaSuite: 'Otra incidencia' });
    expect(dias[1].renglones[0]).toMatchObject({ lado: 'Sólo en NomiPAQ', enLaSuite: null, sinMedir: true });
  });

  it('las palabras de estado, motivo, semana y vista', () => {
    expect(estadoEnPalabras('sin_reloj')).toBe('Sin checador');
    expect(estadoEnPalabras('sin_puente')).toBe('Sin persona en la Suite');
    expect(motivoSinPuenteEnPalabras('sin-candidato')).toBe('Nadie se llama así en la Suite');
    expect(motivoSinPuenteEnPalabras(undefined)).toBe('Sin persona en la Suite');
    expect(semanaEnPalabras({ desde: '2026-12-05', hasta: '2026-12-11' })).toBe('Del sábado 5 de diciembre al viernes 11 de diciembre');
    expect(semanaEnPalabras(null)).toBe('—');
    expect(esVista('sin_reloj')).toBe(true);
    expect(esVista('otra')).toBe(false);
  });
});
