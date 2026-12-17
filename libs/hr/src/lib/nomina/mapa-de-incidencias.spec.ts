import { decidirRegla, diaAnterior, mapaDeLaSemana, ReglaRechazada, type ReglaVigente } from './mapa-de-incidencias';

const HOY = '2026-12-17';
const INICIO = '2026-01-01';
const propuesta: ReglaVigente = { id: 'p1', nomipaqCode: 'ENFG', estado: 'propuesto', validFrom: INICIO };
const firmada: ReglaVigente = { id: 'c1', nomipaqCode: 'ENFG', estado: 'confirmado', validFrom: INICIO };
const decide = (vigente: ReglaVigente | null, clave: string | null, nota = '') =>
  decidirRegla({ vigente, clave, nota, hoy: HOY, inicioDelMapa: INICIO });

describe('[NE.4.2] decidirRegla — cómo se decide una equivalencia con NomiPAQ', () => {
  it('confirmar una propuesta con su misma clave la firma, sin pedir motivo', () => {
    expect(decide(propuesta, 'ENFG')).toEqual({ accion: 'confirmar', id: 'p1' });
  });

  it('confirmar «no va a NomiPAQ» cuando eso es lo propuesto', () => {
    expect(decide({ ...propuesta, nomipaqCode: null }, null)).toEqual({ accion: 'confirmar', id: 'p1' });
  });

  it('repetir lo que ya está firmado no cambia nada (ley 6)', () => {
    expect(decide(firmada, 'ENFG')).toEqual({ accion: 'sin_cambio' });
  });

  it('corregir una propuesta la retira y la firmada empieza en la MISMA fecha', () => {
    expect(decide(propuesta, 'ATRB', 'En la Suite incapacidad es accidente')).toEqual({ accion: 'corregir_propuesta', retira: 'p1', desde: INICIO });
  });

  it('cambiar una firmada cierra su vigencia ayer y la nueva empieza hoy', () => {
    expect(decide(firmada, null, 'Ya no se teclea en NomiPAQ')).toEqual({ accion: 'cambiar_confirmada', cierra: 'c1', hasta: '2026-12-16', desde: HOY });
  });

  it('un tipo sin regla se da de alta firmado desde el inicio del mapa', () => {
    expect(decide(null, 'CAST', 'La amonestación se teclea como castigo')).toEqual({ accion: 'alta', desde: INICIO });
  });

  it('⛔ cambiar la clave sin motivo se rechaza, en los tres caminos que cambian', () => {
    expect(() => decide(propuesta, 'ATRB', 'ok')).toThrow(ReglaRechazada);
    expect(() => decide(firmada, 'ATRB', '')).toThrow(/motivo/);
    expect(() => decide(null, 'CAST', ' . ')).toThrow(/motivo/);
  });

  it('⛔ una clave que no tiene la forma de NomiPAQ se rechaza', () => {
    expect(() => decide(propuesta, 'finj ', 'motivo largo')).toThrow(/no es una clave/);
  });

  it('⛔ una firmada que empezó hoy no se puede cerrar ayer', () => {
    expect(() => decide({ ...firmada, validFrom: HOY }, 'VAC', 'motivo largo')).toThrow(/mañana/);
  });

  it('diaAnterior cruza meses y años', () => {
    expect(diaAnterior('2027-01-01')).toBe('2026-12-31');
    expect(diaAnterior('2026-03-01')).toBe('2026-02-28');
  });
});

describe('[NE.4.2] mapaDeLaSemana — con qué mapa se calculó la semana', () => {
  const fila = (suite_kind: string, source: string, valid_from: string, valid_to: string | null = null) =>
    ({ suite_kind, source, valid_from, valid_to });

  it('cuenta lo que tocó la semana, no lo vigente hoy: la regla firmada hoy no firma la semana pasada', () => {
    const filas = [
      fila('vacaciones', 'confirmado', '2026-01-01', '2026-12-16'), // la de antes, cerrada ayer
      fila('vacaciones', 'confirmado', '2026-12-17'),                // la nueva, desde hoy
      fila('falta', 'propuesto', '2026-01-01'),
    ];
    expect(mapaDeLaSemana(filas, '2026-12-05', '2026-12-11')).toEqual({ propuestos: 1, confirmados: 1 });
  });

  it('un tipo que pasó de propuesto a firmado a mitad de semana cuenta como propuesto, una sola vez', () => {
    const filas = [fila('falta', 'propuesto', '2026-01-01', '2026-12-08'), fila('falta', 'confirmado', '2026-12-09')];
    expect(mapaDeLaSemana(filas, '2026-12-05', '2026-12-11')).toEqual({ propuestos: 1, confirmados: 0 });
  });

  it('una regla que empieza después de la semana no cuenta', () => {
    expect(mapaDeLaSemana([fila('falta', 'confirmado', '2026-12-12')], '2026-12-05', '2026-12-11'))
      .toEqual({ propuestos: 0, confirmados: 0 });
  });
});
