/**
 * `[RH.34.1]` La lista «Sin comer» y lo que manda «Confirmar». La regla (qué día es «sin comer») la decide el servidor
 * (`libs/hr/.../logic/sin-comer.spec.ts`); aquí se prueba qué se lista y qué viaja al guardar.
 */
import type { HrAsistenciaResponse, HrDiaAsistencia, HrPersonaAsistencia } from '@megadulces/contracts';
import { sinComerSinConfirmar } from './reporte-formato';
import { confirmarSinComer, cuerpoCaptura, formNuevo, MOTIVO_SIN_COMER } from './incidencia-captura';

const dia = (fecha: string, extra: Partial<HrDiaAsistencia> = {}): HrDiaAsistencia =>
  ({ fecha, estado: 'a_tiempo', entrada: '08:00', salida: '18:00', marcas: 2, ...extra } as HrDiaAsistencia);
const persona = (codigo: string, nombre: string, dias: HrDiaAsistencia[]): HrPersonaAsistencia =>
  ({ codigo, nombre, nombreCompleto: nombre, semanas: [{ dias }] } as unknown as HrPersonaAsistencia);
const datos = (...personas: HrPersonaAsistencia[]) => ({ personas } as unknown as HrAsistenciaResponse);

describe('[RH.34.1] sinComerSinConfirmar', () => {
  const sc = { sinComerMin: 60, extraSinComerMin: 60 };

  it('lista los días que el servidor marcó, primero el que más horas extra daría', () => {
    const d = datos(
      persona('1', 'ANA', [dia('2026-12-15', sc)]),
      persona('2', 'BETO', [dia('2026-12-16', { sinComerMin: 60, extraSinComerMin: 90 })]),
    );
    expect(sinComerSinConfirmar(d, '2026-12-22', []).map((s) => [s.persona.codigo, s.dia.fecha, s.extraMin])).toEqual([['2', '2026-12-16', 90], ['1', '2026-12-15', 60]]);
  });

  it('⛔ NEGATIVA — sin la marca del servidor no se lista (no se adivina aquí)', () => {
    expect(sinComerSinConfirmar(datos(persona('1', 'ANA', [dia('2026-12-15')])), '2026-12-22', [])).toEqual([]);
  });

  it('⛔ NEGATIVA — hoy no ha terminado: no se lista', () => {
    expect(sinComerSinConfirmar(datos(persona('1', 'ANA', [dia('2026-12-22', sc)])), '2026-12-22', [])).toEqual([]);
  });

  it('⛔ NEGATIVA — ya tiene algo capturado que espera calificación ese día: no se vuelve a pedir', () => {
    const pend = [{ person_code: '1', date_from: '2026-12-15', date_to: null as unknown as string, incident_type: 'comida_distinta', minutes: 0 }];
    expect(sinComerSinConfirmar(datos(persona('1', 'ANA', [dia('2026-12-15', sc)])), '2026-12-22', pend)).toEqual([]);
  });

  it('sin datos todavía: lista vacía, sin tronar', () => {
    expect(sinComerSinConfirmar(null, '2026-12-22', [])).toEqual([]);
  });
});

describe('[RH.34.1] «Confirmar» manda una «Comida distinta» en 0', () => {
  it('⭐ viaja como comida_distinta con 0 minutos y el motivo; quién autorizó lo pone RH', () => {
    const f = { ...formNuevo('15', '2026-12-15'), ...confirmarSinComer(), authorized_by_name: 'Gerente' };
    const body = cuerpoCaptura(f, 'cedis') as unknown as Record<string, unknown>;
    expect(body).toMatchObject({ incident_type: 'comida_distinta', minutes: 0, reason: MOTIVO_SIN_COMER });
  });
});
