import type { HrRelojEstadoDto } from '@megadulces/contracts';
import {
  avisoFechaCorrida, chipEnVivo, desdeCuando, desfaseTexto, faltantesTexto, fechaCorridaTexto, motivoReloj, peorSemaforo, resumenRelojes,
} from './relojes-formato';

/**
 * `[RH.1.7b]` El formato de la franja de relojes, el mismo que RH ya leía en Mega Talento. Lo que se defiende: la
 * pantalla no parece al día cuando no lo está, y un reloj sin dato se dice como falta de DATO, no de la persona.
 */
const r = (o: Partial<HrRelojEstadoDto>): HrRelojEstadoDto => ({
  serie: 'S1', sucursalId: 'ph', alias: 'Entrada', modo: 'agente', ip: '', nota: '', ultimaSenal: null, ultimaChecada: null, ultimoBackfill: null,
  segundosSinSenal: 30, logsEnReloj: null, logsEnBase: null, desfaseRelojSeg: null, ultimoError: '', agenteVersion: '', agenteHost: '',
  semaforo: 'ok', ...o,
});

describe('[RH.1.7b] desdeCuando', () => {
  it('segundos, minutos y horas como en Mega Talento', () => {
    expect(desdeCuando(r({ segundosSinSenal: 40 }))).toBe('hace 40 s');
    expect(desdeCuando(r({ segundosSinSenal: 600 }))).toBe('hace 10 min');
    expect(desdeCuando(r({ segundosSinSenal: 3600 + 12 * 60 }))).toBe('hace 1 h 12 m');
    expect(desdeCuando(r({ segundosSinSenal: 7200 }))).toBe('hace 2 h');
  });
  it('más de un día: la fecha de la última señal, en hora de México', () => {
    expect(desdeCuando(r({ segundosSinSenal: 3 * 86400, ultimaSenal: '2026-07-17T20:00:00Z', semaforo: 'mudo' }))).toBe('sin señal desde el 17 jul');
    // 05:30 UTC del 18-jul es 23:30 del 17-jul en México.
    expect(desdeCuando(r({ segundosSinSenal: 3 * 86400, ultimaSenal: '2026-07-18T05:30:00Z', semaforo: 'mudo' }))).toBe('sin señal desde el 17 jul');
    expect(desdeCuando(r({ segundosSinSenal: 3 * 86400, ultimaSenal: null, semaforo: 'mudo' }))).toBe('hace 3 días');
  });
  it('⛔ NEGATIVA — un reloj que nunca habló no dice «hace 0 s»', () => {
    expect(desdeCuando(r({ segundosSinSenal: null, semaforo: 'mudo' }))).toBe('nunca ha reportado');
  });
  it('en pausa no se mide el tiempo: se dice que está en pausa', () => {
    expect(desdeCuando(r({ semaforo: 'pendiente', segundosSinSenal: 99999 }))).toBe('en pausa');
  });
});

describe('[RH.13.1] con error del lector se cuenta desde la última LECTURA buena', () => {
  const caido = { ultimoError: 'no responde en 192.0.2.10:4370', segundosSinSenal: 120, semaforo: 'mudo' as const };
  it('el caso de PH: el lector late cada pocos minutos, el reloj no entrega desde hace 4 h 30 m', () => {
    expect(desdeCuando(r({ ...caido, segundosSinLectura: 4.5 * 3600 }))).toBe('última lectura hace 4 h 30 m');
    expect(desdeCuando(r({ ...caido, segundosSinLectura: 3 * 86400, ultimaLectura: '2026-07-17T20:00:00Z' }))).toBe('sin lectura desde el 17 jul');
    expect(desdeCuando(r({ ...caido, segundosSinLectura: null }))).toBe('nunca se ha leído');
  });
  it('⛔ NEGATIVA — sin el campo (API anterior) o sin error, la regla de siempre', () => {
    expect(desdeCuando(r({ ...caido }))).toBe('hace 2 min');
    expect(desdeCuando(r({ segundosSinSenal: 120, segundosSinLectura: 9_999 }))).toBe('hace 2 min');
  });
});

describe('[RH.1.7b] hora corrida y faltantes', () => {
  it('la hora corrida se marca pasando 2 minutos, con su signo', () => {
    expect(desfaseTexto(r({ desfaseRelojSeg: 420 }))).toBe('hora corrida +7 min');
    expect(desfaseTexto(r({ desfaseRelojSeg: -300 }))).toBe('hora corrida −5 min');
  });
  it('⛔ NEGATIVA — hasta 2 minutos no es hora corrida, y sin medir no se dice nada', () => {
    expect(desfaseTexto(r({ desfaseRelojSeg: 120 }))).toBe('');
    expect(desfaseTexto(r({ desfaseRelojSeg: -35 }))).toBe('');
    expect(desfaseTexto(r({ desfaseRelojSeg: null }))).toBe('');
  });
  it('lo que falta en la base contra lo que el reloj dice tener', () => {
    expect(faltantesTexto(r({ logsEnReloj: 5000, logsEnBase: 3988 }))).toBe('faltan 1,012');
    expect(faltantesTexto(r({ logsEnReloj: 5000, logsEnBase: 5000 }))).toBe('completo');
    expect(faltantesTexto(r({ logsEnReloj: 5000, logsEnBase: null }))).toBe('');
  });
});

describe('[RH.1.7b] motivo, resumen y peor estado', () => {
  it('el motivo dice qué hacer; el error del lector manda sobre el genérico', () => {
    expect(motivoReloj(r({ semaforo: 'mudo', ultimoError: 'No responde el puerto 4370' }))).toBe('No responde el puerto 4370');
    expect(motivoReloj(r({ semaforo: 'mudo' }))).toContain('lector apagado');
    expect(motivoReloj(r({ semaforo: 'atrasado' }))).toContain('más lento');
    expect(motivoReloj(r({ semaforo: 'pendiente', nota: 'cambio de equipo' }))).toBe('en pausa — cambio de equipo. Sus checadas se guardan y se aplican al quitar la pausa');
  });
  it('⛔ NEGATIVA — un reloj al día no lleva motivo', () => {
    expect(motivoReloj(r({ semaforo: 'ok' }))).toBe('');
  });
  it('el resumen dice sólo lo que hay, con plurales', () => {
    expect(resumenRelojes([r({}), r({}), r({ semaforo: 'atrasado' }), r({ semaforo: 'mudo' }), r({ semaforo: 'pendiente' })]))
      .toBe('2 al día · 1 atrasado · 1 sin señal · 1 en pausa');
    expect(resumenRelojes([r({ semaforo: 'atrasado' }), r({ semaforo: 'atrasado' })])).toBe('2 atrasados');
    expect(resumenRelojes([])).toBe('sin relojes registrados');
  });
  it('el peor estado colorea: mudo > atrasado > en pausa > al día', () => {
    expect(peorSemaforo([r({}), r({ semaforo: 'pendiente' }), r({ semaforo: 'mudo' })])).toBe('mudo');
    expect(peorSemaforo([r({}), r({ semaforo: 'pendiente' }), r({ semaforo: 'atrasado' })])).toBe('atrasado');
    expect(peorSemaforo([r({}), r({ semaforo: 'pendiente' })])).toBe('pendiente');
    expect(peorSemaforo([])).toBe('vacio');
  });
  it('el chip de Asistencia: «En vivo» sólo si nada está sin señal ni atrasado', () => {
    expect(chipEnVivo('ok').texto).toBe('En vivo');
    expect(chipEnVivo('atrasado').texto).toBe('Con retraso');
    expect(chipEnVivo('mudo').texto).toBe('Sin señal');
    expect(chipEnVivo('vacio').texto).toBe('Sin reloj');
  });
});

describe('[RH.26.1] la fecha del reloj corrida', () => {
  // Zamora Catedral tal como la midió la API el 2026-12-04.
  const zamora = r({ alias: 'Zamora Catedral', fechaCorrida: { medido: true, periodos: [
    { dias: 1, desde: '2026-11-24', hasta: '2026-11-26', vigente: false },
    { dias: 2, desde: '2026-11-27', hasta: '2026-12-04', vigente: true },
  ] } });

  it('el chip de la franja dice el tramo que sigue vivo', () => {
    expect(fechaCorridaTexto(zamora)).toBe('fecha 2 días atrás desde el 27 nov');
  });
  it('ya corregido, dice los tramos que pasaron', () => {
    const corregido = r({ fechaCorrida: { medido: true, periodos: [{ dias: 1, desde: '2026-11-24', hasta: '2026-11-24', vigente: false }] } });
    expect(fechaCorridaTexto(corregido)).toBe('fecha corrida: 1 día atrás el 24 nov');
  });
  it('el día no se corre por zona horaria (no pasa por Date)', () => {
    const uno = r({ fechaCorrida: { medido: true, periodos: [{ dias: -1, desde: '2026-12-01', hasta: '2026-12-01', vigente: true }] } });
    expect(fechaCorridaTexto(uno)).toBe('fecha 1 día adelante desde el 1 dic');
  });
  it('el aviso de Asistencia nombra el reloj y los dos tramos, y pide corregirlo mientras siga', () => {
    const a = avisoFechaCorrida([r({ alias: 'Otro' }), zamora]);
    expect(a?.vigente).toBe(true);
    expect(a?.texto).toBe('La fecha del reloj está corrida — Zamora Catedral: 1 día atrás del 24 al 26 nov y 2 días atrás desde el 27 nov. '
      + 'Las checadas de esos días aparecen en otro día: no las califiques como ciertas y que corrijan la fecha en el reloj.');
  });
  it('⛔ NEGATIVA — sin tramos, o sin medir (API anterior), no hay aviso ni chip', () => {
    expect(avisoFechaCorrida([r({}), r({ fechaCorrida: { medido: true, periodos: [] } }), r({ fechaCorrida: { medido: false, periodos: [] } })])).toBeNull();
    expect(fechaCorridaTexto(r({}))).toBe('');
  });
});
