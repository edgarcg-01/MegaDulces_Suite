/**
 * `[RH.33.1]` Reinicio del banco de horas extra (Edgar, 18-dic-2026): todos arrancan en cero. El saldo no se guarda, así
 * que reiniciar es mover la fecha de arranque; lo que hay que defender es que NADA de antes siga sumando — tampoco
 * los ajustes de RH («saldo que traía»), que hasta hoy contaban sin importar su fecha.
 */
import type { HrPersonaAsistencia } from '@megadulces/contracts';
import { bancoHorasExtra } from './banco-horas-extra';
import type { AsistenciaPersonas } from './asistencia-persona';

const CORTE = '2026-12-18';
const persona = (o: Partial<HrPersonaAsistencia>): HrPersonaAsistencia => ({
  codigo: '15', nombreCompleto: 'PRUEBA UNO', departamento: 'ALMACEN', salida: '18:00', registrado: true,
  horasExtraSegun: 'deducido', incidencias: [], semanas: [{ dias: [] }],
  ...o,
} as unknown as HrPersonaAsistencia);
const asistencia = (personas: HrPersonaAsistencia[]): AsistenciaPersonas => ({ personas } as unknown as AsistenciaPersonas);
const ajuste = (fecha: string, minutos: number) => ({ id: `a-${fecha}`, personCode: '15', fecha, minutos, motivo: 'saldo que traía', creadoPor: 'rh', creadoEn: '' });

describe('[RH.33.1] reinicio del banco de horas extra', () => {
  it('⛔ un ajuste de antes del arranque ya no cuenta: arranca en cero', () => {
    const b = bancoHorasExtra({ siteCode: 'cedis', desde: CORTE, hasta: CORTE, asistencia: asistencia([persona({})]), ajustes: [ajuste('2026-09-24', 330)] });
    expect(b.personas[0]).toMatchObject({ ajustesMin: 0, saldoMin: 0 });
  });

  it('⛔ el uso y el pago de antes del arranque tampoco', () => {
    const p = persona({ incidencias: [
      { id: 'u', tipo: 'horas_extra', codigo: 'HE', etiqueta: 'Uso', nota: '', minutos: 60, desde: '2026-12-10', hasta: '2026-12-17' },
      { id: 'p', tipo: 'pago_horas_extra', codigo: 'PHE', etiqueta: 'Pago', nota: 'x', minutos: 120, desde: '2026-12-17', hasta: '2026-12-17' },
    ] as unknown as HrPersonaAsistencia['incidencias'] });
    const b = bancoHorasExtra({ siteCode: 'cedis', desde: CORTE, hasta: CORTE, asistencia: asistencia([p]), ajustes: [] });
    expect(b.personas[0]).toMatchObject({ usadasMin: 0, pagadasMin: 0, saldoMin: 0 });
  });

  it('lo del día del arranque en adelante sí cuenta', () => {
    const p = persona({ semanas: [{ dias: [{ fecha: '2026-12-19', estado: 'a_tiempo', extraMin: 30 }] }] as unknown as HrPersonaAsistencia['semanas'] });
    const b = bancoHorasExtra({ siteCode: 'cedis', desde: CORTE, hasta: '2026-12-21', asistencia: asistencia([p]), ajustes: [ajuste(CORTE, 60)] });
    expect(b.personas[0]).toMatchObject({ ganadasMin: 30, ajustesMin: 60, saldoMin: 90 });
  });
});
