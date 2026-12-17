/**
 * `[RH.30.6]` Lo que le FALTÓ por trabajar a quien se salió antes: es lo que podría cubrir con horas extra. No es lo que se
 * adelantó, y lo que ya está justificado no se vuelve a pedir. Horario 08:00–18:00 con 60 min de comida = 9 h netas.
 */
import { calcularAsistencia, type EntradaAsistencia, type FilaDia, type HorarioAsignado, type IncidenciaVigente } from './asistencia-persona';
import { CONFIG_DEFAULT } from './config-reglas';
import { rangoFechas } from './fechas';

const LUNES = '2026-07-20';
const turno = { entrada: '08:00', salida: '18:00', comidaMin: 60 };
const ASIGNADO: HorarioAsignado = { ...turno, horarios: [turno], sabado: true, sabadoEntrada: null, sabadoSalida: null, asignadoPor: null, actualizadoEn: null };

function falto(horas: string[], incidencias: IncidenciaVigente[] = [], asignado = true): number | undefined {
  const filas: FilaDia[] = [];
  for (const f of rangoFechas('2026-07-02', '2026-07-22')) {
    if (new Date(`${f}T12:00:00Z`).getUTCDay() === 0) continue;
    filas.push({ codigo: '15', nombreReloj: 'Ana R', fecha: f, horas: f === LUNES ? horas : ['08:00', '13:00', '14:00', '18:00'] });
  }
  const e: EntradaAsistencia = {
    siteCode: 'cedis', desde: '2026-07-16', hasta: '2026-07-22', soloPromotoras: false, cfg: CONFIG_DEFAULT, filas,
    silencio: new Map([['15', 0]]), unaMarca: new Map([['15', { dias: filas.length, conUna: 0 }]]),
    padron: new Map([['15', { userId: 'u-15', registrado: true, nombre: 'Ana', nombreCompleto: 'PRUEBA UNO', departamento: 'ALMACEN', puesto: 'Auxiliar', fotoUrl: null, activo: true }]]),
    turnosConfirmados: new Map(), asignados: asignado ? new Map([['15', ASIGNADO]]) : new Map(), revisiones: new Map(), incidencias,
  };
  return calcularAsistencia(e).personas[0].semanas.flatMap((s) => s.dias).find((d) => d.fecha === LUNES)?.faltoPorSalirMin;
}
const inc = (tipo: string, minutos: number | null = null): IncidenciaVigente => ({ id: `i-${tipo}`, personCode: '15', tipo, desde: LUNES, hasta: LUNES, nota: 'prueba', minutos });

describe('[RH.30.6] lo que le faltó por salirse antes', () => {
  it('⭐ comió y salió 3 h antes: le faltaron 3 h', () => {
    expect(falto(['08:00', '13:00', '14:00', '15:00'])).toBe(180);
  });
  it('⭐ se fue a las 12:00 sin comer: se adelantó 6 h pero le faltaron 5 (no debe su hora de comida)', () => {
    expect(falto(['08:00', '12:00'])).toBe(300);
  });
  it('llegó 1 h tarde y salió 1 h antes: sólo la hora de la salida, no el retardo', () => {
    expect(falto(['09:00', '13:00', '14:00', '17:00'])).toBe(60);
  });
  it('⛔ NEGATIVA — menos de 30 min, jornada cumplida sin comer, o a su hora: nada', () => {
    expect(falto(['08:00', '13:00', '14:00', '17:40'])).toBeUndefined();
    expect(falto(['08:00', '17:00'])).toBeUndefined();
    expect(falto(['08:00', '13:00', '14:00', '18:00'])).toBeUndefined();
  });
  it('⛔ NEGATIVA — ya usó horas extra o tiene permiso ese día: no se vuelve a pedir', () => {
    expect(falto(['08:00', '13:00', '14:00', '15:00'], [inc('horas_extra', 180)])).toBeUndefined();
    expect(falto(['08:00', '13:00', '14:00', '15:00'], [inc('permiso_sin_goce')])).toBeUndefined();
  });
  it('⛔ NEGATIVA — sin horario asignado no se sabe a qué hora debía salir', () => {
    expect(falto(['08:00', '13:00', '14:00', '15:00'], [], false)).toBeUndefined();
  });
});
