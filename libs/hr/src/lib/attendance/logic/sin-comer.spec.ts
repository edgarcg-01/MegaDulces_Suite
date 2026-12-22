/**
 * `[RH.34.1]` Trabajó sin comer y nadie lo ha confirmado (opción B, «sí» de Edgar 2026-12-22): el cálculo del día lo PROPONE
 * con las horas extra que le daría confirmarlo, pero no las cuenta solo. Las cuenta `[RH.19.1]` cuando RH captura «Comida
 * distinta» en 0 y otra persona la califica. Horario 08:00–18:00 con 60 min de comida, lunes a sábado; el 20-jul es lunes.
 */
import { calcularAsistencia, type EntradaAsistencia, type FilaDia, type IncidenciaVigente } from './asistencia-persona';
import { CONFIG_DEFAULT } from './config-reglas';
import { rangoFechas } from './fechas';

const asignados = new Map([['15', { entrada: '08:00', salida: '18:00', comidaMin: 60, horarios: [{ entrada: '08:00', salida: '18:00', comidaMin: 60 }], sabado: true, sabadoEntrada: null, sabadoSalida: null }]]);

function escenario(cambia: (f: string) => string[] | undefined, over: Partial<EntradaAsistencia> = {}): EntradaAsistencia {
  const filas: FilaDia[] = [];
  for (const f of rangoFechas('2026-07-02', '2026-07-22')) {
    if (new Date(`${f}T12:00:00Z`).getUTCDay() === 0) continue;
    filas.push({ codigo: '15', nombreReloj: 'Ana R', fecha: f, horas: cambia(f) ?? ['08:00', '13:00', '14:00', '18:00'] });
  }
  return {
    siteCode: 'cedis', desde: '2026-07-16', hasta: '2026-07-22', soloPromotoras: false,
    cfg: CONFIG_DEFAULT, filas,
    silencio: new Map([['15', 0]]), unaMarca: new Map([['15', { dias: filas.length, conUna: 0 }]]),
    padron: new Map([['15', {
      userId: 'u-15', registrado: true, nombre: 'Ana', nombreCompleto: 'PRUEBA UNO', departamento: 'ALMACEN',
      puesto: 'Auxiliar', fotoUrl: null, activo: true,
    }]]),
    turnosConfirmados: new Map(), asignados, revisiones: new Map(), incidencias: [],
    ...over,
  } as EntradaAsistencia;
}
const dia = (e: EntradaAsistencia, f: string) =>
  calcularAsistencia(e).personas.find((p) => p.codigo === '15')?.semanas.flatMap((s) => s.dias).find((d) => d.fecha === f);
const ganadas = (e: EntradaAsistencia) => calcularAsistencia(e).personas.find((p) => p.codigo === '15')?.horasExtraGanadasMin;
const inc = (tipo: string, desde: string, minutos: number | null = null): IncidenciaVigente =>
  ({ id: `i-${tipo}-${desde}`, personCode: '15', tipo, desde, hasta: desde, nota: 'prueba', minutos });
const el = (marcas: string[]) => (f: string) => (f === '2026-07-20' ? marcas : undefined);

describe('[RH.34.1] trabajó sin comer: se propone, no se cuenta solo', () => {
  it('⭐ checó 08:00 y 18:00 sin salir a comer: se propone con 1 h extra, y no cuenta todavía', () => {
    const e = escenario(el(['08:00', '18:00']));
    expect(dia(e, '2026-07-20')).toMatchObject({ sinComerMin: 60, extraSinComerMin: 60, extraMin: 0 });
    expect(ganadas(e)).toBe(0);
  });

  it('se quedó hasta 18:45: hoy gana 30; si se confirma, 1 h 30', () => {
    const e = escenario(el(['08:00', '18:45']));
    expect(dia(e, '2026-07-20')).toMatchObject({ sinComerMin: 60, extraSinComerMin: 90, extraMin: 30 });
  });

  it('confirmado con «Comida distinta» en 0: ya no se propone, y cuenta la hora (la regla de [RH.19.1], igual)', () => {
    const e = escenario(el(['08:00', '18:00']), { incidencias: [inc('comida_distinta', '2026-07-20', 0)] });
    const d = dia(e, '2026-07-20');
    expect(d?.sinComerMin).toBeUndefined();
    expect(d?.extraMin).toBe(60);
  });

  it('⛔ NEGATIVA — sí checó su comida: no se propone', () => {
    expect(dia(escenario(el(['08:00', '13:00', '14:00', '18:00'])), '2026-07-20')?.sinComerMin).toBeUndefined();
  });

  it('⛔ NEGATIVA — salió a las 17:00: confirmarlo no le da horas extra, no se propone', () => {
    expect(dia(escenario(el(['08:00', '17:00'])), '2026-07-20')?.sinComerMin).toBeUndefined();
  });

  it('⛔ NEGATIVA — sin horario asignado no se sabe cuánto dura su comida: no se propone', () => {
    expect(dia(escenario(el(['08:00', '18:00']), { asignados: new Map() }), '2026-07-20')?.sinComerMin).toBeUndefined();
  });

  it('⛔ NEGATIVA — el sábado su comida es 0: no se propone', () => {
    const e = escenario((f) => (f === '2026-07-18' ? ['08:00', '18:00'] : undefined));
    expect(dia(e, '2026-07-18')?.sinComerMin).toBeUndefined();
  });

  it('⛔ NEGATIVA — con «Horario distinto» ese día ya manda el que capturó RH: no se propone', () => {
    const e = escenario(el(['08:00', '18:00']), { incidencias: [inc('horario_distinto', '2026-07-20')] });
    expect(dia(e, '2026-07-20')?.sinComerMin).toBeUndefined();
  });

  it('⛔ NEGATIVA — una sola checada (o tres) no es «sin comer»: no se sabe qué pasó', () => {
    expect(dia(escenario(el(['08:00'])), '2026-07-20')?.sinComerMin).toBeUndefined();
    expect(dia(escenario(el(['08:00', '13:00', '18:00'])), '2026-07-20')?.sinComerMin).toBeUndefined();
  });
});
