/**
 * `[RH.34.2]` La checada en otra plaza cuenta, y en UNA sola plaza: la de su primera checada del día. Si contara en las dos,
 * la hora extra se pagaría dos veces (el banco es por plaza).
 */
import { calcularAsistencia, type EntradaAsistencia, type FilaDia } from './asistencia-persona';
import { CONFIG_DEFAULT } from './config-reglas';
import { rangoFechas } from './fechas';
import { justificacionOtraPlaza, repartirOtraPlaza, type AltaPlaza, type ChecadasOtraPlaza } from './otra-plaza-cuenta';

const altas: AltaPlaza[] = [
  { user_id: 'u-1', site_code: 'sucursal-ph', codigo: '87' },
  { user_id: 'u-1', site_code: 'yurecuaro-centro', codigo: '12' },
];
const nombres = new Map([['sucursal-ph', 'Sucursal PH'], ['yurecuaro-centro', 'Yurécuaro Centro']]);
const fila = (codigo: string, fecha: string, horas: string[]): FilaDia => ({ codigo, nombreReloj: 'X', fecha, horas });
const de = (site: string, fecha: string, horas: string[]): ChecadasOtraPlaza => ({ user_id: 'u-1', site_code: site, fecha, horas });

describe('[RH.34.2] repartirOtraPlaza', () => {
  // Entró 08:00 en PH y salió 17:00 en Yurécuaro.
  const otrasDeCadaLado = [de('sucursal-ph', '2026-12-16', ['08:00:00']), de('yurecuaro-centro', '2026-12-16', ['17:00:00'])];

  it('⭐ entró aquí y salió en otra plaza: el día se queda aquí con las dos checadas', () => {
    const r = repartirOtraPlaza('sucursal-ph', [fila('87', '2026-12-16', ['08:00:00'])], altas, otrasDeCadaLado, nombres);
    expect(r.filas).toEqual([fila('87', '2026-12-16', ['08:00:00', '17:00:00'])]);
    expect(r.contoEn.size).toBe(0);
  });

  it('⭐ ⛔ NEGATIVA — en la plaza donde sólo salió, el día NO cuenta (sale del cálculo y se dice dónde contó): no se paga doble', () => {
    const r = repartirOtraPlaza('yurecuaro-centro', [fila('12', '2026-12-16', ['17:00:00'])], altas, otrasDeCadaLado, nombres);
    expect(r.filas).toEqual([]);
    expect(r.contoEn.get('12')?.get('2026-12-16')).toBe('Sucursal PH');
  });

  it('trabajó el día completo en la otra plaza: aquí no tenía fila y queda justificado', () => {
    const r = repartirOtraPlaza('sucursal-ph', [], altas, [de('yurecuaro-centro', '2026-12-17', ['08:00:00', '17:00:00'])], nombres);
    expect(r.filas).toEqual([]);
    expect(r.contoEn.get('87')?.get('2026-12-17')).toBe('Yurécuaro Centro');
  });

  it('empate exacto en la primera checada: las dos plazas deciden lo mismo (gana el código de plaza menor)', () => {
    const otras = [de('sucursal-ph', '2026-12-16', ['08:00:00']), de('yurecuaro-centro', '2026-12-16', ['08:00:00', '17:00:00'])];
    const ph = repartirOtraPlaza('sucursal-ph', [fila('87', '2026-12-16', ['08:00:00'])], altas, otras, nombres);
    const yu = repartirOtraPlaza('yurecuaro-centro', [fila('12', '2026-12-16', ['08:00:00', '17:00:00'])], altas, otras, nombres);
    expect([ph.filas.length, yu.filas.length]).toEqual([1, 0]);
  });

  it('los días sin checadas en otra plaza y las demás personas quedan igual', () => {
    const base = [fila('87', '2026-12-15', ['08:00:00', '17:00:00']), fila('99', '2026-12-16', ['09:00:00'])];
    const r = repartirOtraPlaza('sucursal-ph', base, altas, otrasDeCadaLado, nombres);
    expect(r.filas).toEqual(expect.arrayContaining(base));
  });

  it('⛔ NEGATIVA — un reloj de la misma sede no es otra plaza (Oficinas tiene varios)', () => {
    const a: AltaPlaza[] = [{ user_id: 'u-2', site_code: 'corporativo', codigo: '5' }, { user_id: 'u-2', site_code: 'reloj-196', codigo: '8' }];
    const r = repartirOtraPlaza('corporativo', [fila('5', '2026-12-16', ['09:00:00'])], a, [{ user_id: 'u-2', site_code: 'reloj-196', fecha: '2026-12-16', horas: ['07:00:00'] }], nombres);
    expect(r.filas).toEqual([fila('5', '2026-12-16', ['09:00:00'])]);
    expect(r.contoEn.size).toBe(0);
  });
});

describe('[RH.34.2] en el cálculo: el día que contó en otra plaza no es falta aquí', () => {
  it('un día laboral sin checadas aquí, que contó en otra plaza, queda justificado con el nombre de la plaza', () => {
    const filas: FilaDia[] = rangoFechas('2026-07-02', '2026-07-22')
      .filter((f) => new Date(`${f}T12:00:00Z`).getUTCDay() !== 0 && f !== '2026-07-16')
      .map((f) => fila('15', f, ['08:00', '13:00', '14:00', '18:00']));
    const e = {
      siteCode: 'cedis', desde: '2026-07-16', hasta: '2026-07-22', soloPromotoras: false, cfg: CONFIG_DEFAULT, filas,
      silencio: new Map([['15', 0]]), unaMarca: new Map([['15', { dias: filas.length, conUna: 0 }]]),
      padron: new Map([['15', { userId: 'u-15', registrado: true, nombre: 'Ana', nombreCompleto: 'PRUEBA UNO', departamento: 'ALMACEN', puesto: 'Aux', fotoUrl: null, activo: true }]]),
      turnosConfirmados: new Map(), revisiones: new Map(), incidencias: [],
      asignados: new Map([['15', { entrada: '08:00', salida: '18:00', comidaMin: 60, horarios: [{ entrada: '08:00', salida: '18:00', comidaMin: 60 }], sabado: true, sabadoEntrada: null, sabadoSalida: null }]]),
    } as unknown as EntradaAsistencia;
    const dia = (x: EntradaAsistencia) => calcularAsistencia(x).personas.find((p) => p.codigo === '15')?.semanas.flatMap((s) => s.dias).find((d) => d.fecha === '2026-07-16');
    expect(dia(e)?.estado).toBe('falta');
    const conOtra = { ...e, contoEnOtraPlaza: new Map([['15', new Map([['2026-07-16', 'Sucursal PH']])]]) } as EntradaAsistencia;
    expect(dia(conOtra)).toMatchObject({ estado: 'justificado', justificacion: justificacionOtraPlaza('Sucursal PH') });
  });
});
