/**
 * `[RH.30.8]` Cuándo NO hay «salida temprana» que proponer cubrir con horas extra, aunque la última marca sea temprano.
 * Horario 08:00–18:00 con 60 min de comida = 9 h netas.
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


describe('[RH.30.8] no es salida temprana', () => {
  it('⛔ NEGATIVA — checadas nones (no se leyó la salida, o salió después de medianoche): la última marca no es su salida', () => {
    expect(falto(['08:00', '13:00', '14:00'])).toBeUndefined();
    expect(falto(['08:00'])).toBeUndefined();
  });
  it('⛔ NEGATIVA — ese día descansaba («Cambio de descanso» o «Descanso»): una visita corta no le debe horas', () => {
    expect(falto(['08:00', '12:00'], [inc('cambio_descanso')])).toBeUndefined();
    expect(falto(['08:00', '12:00'], [inc('descanso')])).toBeUndefined();
  });
  it('⭐ control — el mismo día, completo y laborable, sí lo propone', () => {
    expect(falto(['08:00', '12:00'])).toBe(300);
    expect(falto(['08:00', '13:00', '14:00', '15:00'])).toBe(180);
  });
});
