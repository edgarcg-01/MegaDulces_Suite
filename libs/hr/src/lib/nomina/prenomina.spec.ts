import type { HrPersonaPrenominaDto } from '@megadulces/contracts';
import {
  FALTA_DEL_RELOJ, claveVigente, diasDelPeriodo, esperadasDeLaSuite, fundeDias, prenominaDePersona, resumenDeSombra,
  type DiaDeLaSuite, type MapaDeIncidencia,
} from './prenomina';

// El mapa de la prueba es un DATO de la prueba, no el de prod: la clave la decide RH.
const MAPA: MapaDeIncidencia[] = [
  { suiteKind: FALTA_DEL_RELOJ, nomipaqCode: 'FINJ', validFrom: '2026-01-01', validTo: null },
  { suiteKind: 'falta_injustificada', nomipaqCode: 'FINJ', validFrom: '2026-01-01', validTo: null },
  { suiteKind: 'vacaciones', nomipaqCode: 'VAC', validFrom: '2026-01-01', validTo: null },
  { suiteKind: 'descanso', nomipaqCode: null, validFrom: '2026-01-01', validTo: null },
];

const dia = (fecha: string, estado: DiaDeLaSuite['estado'], incidencias: string[] = []): DiaDeLaSuite => ({ fecha, estado, incidencias });

describe('[NE.4.2] prenómina en sombra', () => {
  it('el periodo es sábado a viernes, inclusivo', () => {
    expect(diasDelPeriodo('2026-12-05', '2026-12-11')).toEqual([
      '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11',
    ]);
    expect(diasDelPeriodo('2026-12-11', '2026-12-05')).toEqual([]);
  });

  it('la clave sale del mapa con su vigencia; un tipo que el mapa no conoce es undefined, no se adivina', () => {
    const m: MapaDeIncidencia[] = [
      { suiteKind: 'vacaciones', nomipaqCode: 'VAC', validFrom: '2026-01-01', validTo: '2026-06-30' },
      { suiteKind: 'vacaciones', nomipaqCode: 'VAC2', validFrom: '2026-07-01', validTo: null },
    ];
    expect(claveVigente(m, 'vacaciones', '2026-03-01')).toBe('VAC');
    expect(claveVigente(m, 'vacaciones', '2026-08-01')).toBe('VAC2');
    expect(claveVigente(m, 'incapacidad', '2026-08-01')).toBeUndefined();
    expect(claveVigente(MAPA, 'descanso', '2026-08-01')).toBeNull();
  });

  it('una falta con su incidencia de falta injustificada es UNA clave, no dos', () => {
    const { esperadas } = esperadasDeLaSuite([dia('2026-12-07', 'falta', ['falta_injustificada'])], MAPA);
    expect(esperadas).toEqual([{ fecha: '2026-12-07', clave: 'FINJ', desde: 'falta_injustificada' }]);
  });

  it('el día laboral sin checada es falta_reloj; un descanso no va a NomiPAQ', () => {
    const { esperadas, sinMapa } = esperadasDeLaSuite([dia('2026-12-07', 'falta'), dia('2026-12-06', 'descanso', ['descanso'])], MAPA);
    expect(esperadas).toEqual([{ fecha: '2026-12-07', clave: 'FINJ', desde: FALTA_DEL_RELOJ }]);
    expect(sinMapa).toEqual([]);
  });

  it('un tipo sin renglón en el mapa se declara sin_mapa y la persona no cuadra', () => {
    const r = prenominaDePersona({
      desde: '2026-12-05', hasta: '2026-12-11', mapa: MAPA, testigo: [],
      dias: [dia('2026-12-08', 'justificado', ['incapacidad'])],
    });
    expect(r.sinMapa).toEqual([{ fecha: '2026-12-08', suiteKind: 'incapacidad' }]);
    expect(r.cuadra).toBe(false);
  });

  it('coincide, sólo la Suite y sólo NomiPAQ — cada renglón en un solo lugar', () => {
    const r = prenominaDePersona({
      desde: '2026-12-05', hasta: '2026-12-11', mapa: MAPA,
      dias: diasDelPeriodo('2026-12-05', '2026-12-11').map((f) =>
        f === '2026-12-07' ? dia(f, 'falta') : f === '2026-12-09' ? dia(f, 'justificado', ['vacaciones']) : dia(f, 'a_tiempo')),
      testigo: [{ fecha: '2026-12-07', clave: 'FINJ' }, { fecha: '2026-12-10', clave: 'FINJ' }],
    });
    expect(r.renglones.map((x) => [x.fecha, x.clave, x.resultado, x.sinMedir])).toEqual([
      ['2026-12-07', 'FINJ', 'coincide', false],
      ['2026-12-09', 'VAC', 'solo_suite', false],
      ['2026-12-10', 'FINJ', 'solo_nomipaq', false],
    ]);
    expect(r.cuadra).toBe(false);
    expect(r.diasSinMedir).toEqual([]);
  });

  it('lo que NomiPAQ trae en un día que la Suite no midió es un hueco (sinMedir), no una contradicción', () => {
    const r = prenominaDePersona({
      desde: '2026-12-05', hasta: '2026-12-11', mapa: MAPA, dias: null,
      testigo: [{ fecha: '2026-12-07', clave: 'VAC' }],
    });
    expect(r.renglones).toEqual([{ fecha: '2026-12-07', clave: 'VAC', desde: null, resultado: 'solo_nomipaq', sinMedir: true }]);
    expect(r.diasSinMedir).toHaveLength(7);
  });

  it('sin nada de los dos lados, la persona cuadra', () => {
    const r = prenominaDePersona({
      desde: '2026-12-05', hasta: '2026-12-11', mapa: MAPA, testigo: [],
      dias: diasDelPeriodo('2026-12-05', '2026-12-11').map((f) => dia(f, 'a_tiempo')),
    });
    expect(r.cuadra).toBe(true);
    expect(r.renglones).toEqual([]);
  });

  it('fuera del periodo no cuenta, ni de un lado ni del otro', () => {
    const r = prenominaDePersona({
      desde: '2026-12-05', hasta: '2026-12-11', mapa: MAPA,
      dias: [dia('2026-12-04', 'falta'), dia('2026-12-05', 'a_tiempo')],
      testigo: [{ fecha: '2026-12-12', clave: 'FINJ' }],
    });
    expect(r.renglones).toEqual([]);
  });

  it('dos plazas: si trabajó en una, la falta de la otra no cuenta; las incidencias se suman', () => {
    const f = fundeDias([
      [dia('2026-12-07', 'falta'), dia('2026-12-08', 'falta')],
      [dia('2026-12-07', 'retardo'), dia('2026-12-08', 'justificado', ['vacaciones'])],
    ]);
    expect(f).toEqual([dia('2026-12-07', 'retardo'), dia('2026-12-08', 'justificado', ['vacaciones'])]);
    expect(esperadasDeLaSuite(f, MAPA).esperadas).toEqual([{ fecha: '2026-12-08', clave: 'VAC', desde: 'vacaciones' }]);
  });
});

describe('[NE.4.2] el resumen de la semana', () => {
  const persona = (estado: HrPersonaPrenominaDto['estado'], renglones: HrPersonaPrenominaDto['renglones']): HrPersonaPrenominaDto => ({
    codigo: 'X', nombre: 'X', liga: 'nombre', motivoSinPuente: null, userId: 'u', plazas: [], estado, renglones, sinMapa: [], diasSinMedir: 0,
  });
  const r = (clave: string, resultado: 'coincide' | 'solo_suite' | 'solo_nomipaq', sinMedir = false) =>
    ({ fecha: '2026-12-07', clave, resultado, desde: null, sinMedir });

  it('cierra cuando cada renglón del testigo está en coincide o solo_nomipaq', () => {
    const s = resumenDeSombra([
      persona('difiere', [r('FINJ', 'coincide'), r('VAC', 'solo_suite'), r('FINJ', 'solo_nomipaq', true)]),
      persona('cuadra', []),
    ], 2, 11);
    expect(s).toMatchObject({ personas: 2, cuadran: 1, difieren: 1, coincide: 1, soloSuite: 1, soloNomipaq: 1, soloNomipaqSinMedir: 1, cierra: true, plazas: 11 });
    expect(s.porClave).toEqual([
      { clave: 'FINJ', coincide: 1, soloSuite: 0, soloNomipaq: 1 },
      { clave: 'VAC', coincide: 0, soloSuite: 1, soloNomipaq: 0 },
    ]);
  });

  it('NO cierra si se perdió un renglón del testigo (prueba negativa de la ley 4)', () => {
    expect(resumenDeSombra([persona('difiere', [r('FINJ', 'coincide')])], 2, 1).cierra).toBe(false);
  });
});
