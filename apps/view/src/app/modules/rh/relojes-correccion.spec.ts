import type { HrRelojCorreccionFecha, HrRelojEstadoDto } from '@megadulces/contracts';
import { avisoFechaCorrida, correccionFechaTexto, fechaCorridaTexto, tramoCorregidoTexto } from './relojes-formato';

/**
 * `[RH.26.4]` La corrección de fecha encendida en un reloj: sus checadas con días corridos cuentan en su día real. Lo
 * que se defiende: con la corrección encendida, la pantalla ya no le pide a RH desconfiar de esos días; sin ella (o con
 * una API que no la manda), todo dice exactamente lo de antes.
 */
const r = (o: Partial<HrRelojEstadoDto>): HrRelojEstadoDto => ({
  serie: 'S1', sucursalId: 'zc', alias: 'Zamora Catedral', modo: 'agente', ip: '', nota: '', ultimaSenal: null, ultimaChecada: null,
  ultimoBackfill: null, segundosSinSenal: 30, logsEnReloj: null, logsEnBase: null, desfaseRelojSeg: null, ultimoError: '', agenteVersion: '',
  agenteHost: '', semaforo: 'ok', ...o,
});
const periodos = (vigente: boolean) => ({ medido: true, periodos: [
  { dias: 1, desde: '2026-11-24', hasta: '2026-11-26', vigente: false },
  { dias: 2, desde: '2026-11-27', hasta: '2026-12-08', vigente },
] });
const fix = (o: Partial<HrRelojCorreccionFecha>): HrRelojCorreccionFecha => ({
  id: 'f1', activa: true, motivo: 'Decisión de dirección', por: 'RH', creada: '2026-12-10T18:00:00.000Z',
  tramos: [{ dias: 1, checadas: 94, desde: '2026-11-23', hasta: '2026-11-25' }, { dias: 2, checadas: 365, desde: '2026-11-25', hasta: '2026-12-08' }],
  ...o,
});

describe('[RH.26.4] la corrección de fecha de un reloj', () => {
  it('el chip dice cuántas checadas cuentan en su día real', () => {
    expect(correccionFechaTexto(r({ correccionFecha: fix({}) }))).toBe('fecha corregida: 459 checadas');
    expect(correccionFechaTexto(r({ correccionFecha: fix({ tramos: [] }) }))).toBe('fecha corregida');
  });

  it('⛔ NEGATIVA — anulada, nunca encendida o API anterior: sin chip', () => {
    expect(correccionFechaTexto(r({ correccionFecha: fix({ activa: false, tramos: [] }) }))).toBe('');
    expect(correccionFechaTexto(r({ correccionFecha: null }))).toBe('');
    expect(correccionFechaTexto(r({}))).toBe('');
  });

  it('un tramo corregido, con su signo y sin correrse de día por la zona horaria', () => {
    expect(tramoCorregidoTexto({ dias: 2, checadas: 365, desde: '2026-11-25', hasta: '2026-12-08' })).toBe('+2 días · 365 checadas del 25 nov al 8 dic');
    expect(tramoCorregidoTexto({ dias: -1, checadas: 1, desde: '2026-12-01', hasta: '2026-12-01' })).toBe('−1 día · 1 checada el 1 dic');
  });

  it('⭐ el aviso de Asistencia: corregida y el reloj al día → ya no pide desconfiar ni arreglar nada', () => {
    const a = avisoFechaCorrida([r({ fechaCorrida: periodos(false), correccionFecha: fix({}) })]);
    expect(a).toEqual({
      texto: 'La fecha del reloj estuvo corrida — Zamora Catedral: 1 día atrás del 24 al 26 nov y 2 días atrás del 27 nov al 8 dic. Sus checadas ya cuentan en su día real.',
      vigente: false, corregida: true,
    });
  });

  it('corregida pero el reloj sigue con la fecha mal → pide arreglar el equipo, no desconfiar de los días', () => {
    const a = avisoFechaCorrida([r({ fechaCorrida: periodos(true), correccionFecha: fix({}) })]);
    expect(a?.texto).toContain('Sus checadas ya cuentan en su día real. Que corrijan la fecha en el reloj.');
    expect(a?.texto).not.toContain('no las califiques');
    expect(a).toMatchObject({ vigente: true, corregida: true });
  });

  it('⛔ NEGATIVA — si un reloj del aviso NO tiene la corrección, el aviso sigue pidiendo no calificar esos días', () => {
    const a = avisoFechaCorrida([
      r({ fechaCorrida: periodos(false), correccionFecha: fix({}) }),
      r({ serie: 'S2', alias: 'Otro', fechaCorrida: periodos(false), correccionFecha: fix({ activa: false, tramos: [] }) }),
    ]);
    expect(a?.texto).toContain('no las califiques como ciertas');
    expect(a?.corregida).toBeUndefined();
  });

  it('el chip de la fecha corrida sigue igual con la corrección encendida (el tramo del equipo no cambia)', () => {
    expect(fechaCorridaTexto(r({ fechaCorrida: periodos(true), correccionFecha: fix({}) }))).toBe('fecha 2 días atrás desde el 27 nov');
  });
});
