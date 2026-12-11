import { dia, persona } from '../../../testing/rh.fixture';
import { filasExportacion, latin1 } from './rh-exportar';
import { columnasDelRango, porDepartamento } from './reporte-formato';

/**
 * `[RH.1.7c]` Lo que sale en el PDF y el Excel. Regla de RH: lo que se ve es lo que sale. Lo que se defiende: sale lo
 * filtrado, el subtotal es del departamento COMPLETO (igual que en pantalla) y el texto cabe en las fuentes del PDF.
 */
const ctx = { plaza: 'Padre Hidalgo', periodo: 'jue 1 – mié 7', parcial: '', columnas: columnasDelRango('2026-10-05', '2026-10-06', '2026-10-08'), hoy: '2026-10-08', mideRetardo: true };

describe('[RH.1.7c] filasExportacion', () => {
  const a = persona({
    codigo: '1', nombreCompleto: 'Alfa', departamento: 'Sistemas · s', minutosTrabajados: 600, atrasoBrutoMin: 7,
    semanas: [{ ...persona().semanas[0], dias: [dia({ fecha: '2026-10-05', entrada: '07:56', salida: '17:04', comida: '14:01 – 15:00', comidaMin: 59 })] }],
  });
  const b = persona({ codigo: '2', nombreCompleto: 'Beta', departamento: 'Sistemas · s', minutosTrabajados: 300, atrasoBrutoMin: 3, semanas: [] });

  it('un renglón de departamento, uno por persona y el subtotal del departamento COMPLETO', () => {
    const { encabezado, filas } = filasExportacion(porDepartamento([a, b], [a]), [a, b], ctx, true);
    expect(encabezado).toEqual(['Clv', 'Nombre', 'Horario', 'Lun 5', 'Mar 6', 'Horas', 'HE ganó', 'HE usó', 'HE saldo', 'Min. retardo']);
    expect(filas.map((f) => f.tipo)).toEqual(['depto', 'persona', 'subtotal']);
    expect(filas[0].titulo).toBe('SISTEMAS (1 de 2)');
    expect(filas[1].celdas.slice(0, 4)).toEqual(['1', 'Alfa', 'Deducido · 8:00 am', '07:56 - 17:04\n14:01–15:00\nC 59']);
    // 600 + 300 minutos: Beta no se ve, pero el subtotal es del departamento entero.
    expect(filas[2].celdas.slice(-5)).toEqual(['15h 00m', '', '', '-', '10']);
  });

  it('[RH.1.10] las horas extra salen en el día, en la persona y en el subtotal', () => {
    const c = persona({
      codigo: '3', nombreCompleto: 'Gama', departamento: 'Sistemas · s', minutosTrabajados: 600, horasExtraGanadasMin: 30,
      semanas: [{ ...persona().semanas[0], dias: [dia({ fecha: '2026-10-05', entrada: '08:00', salida: '18:45', comida: null, extraMin: 30, salidaEsperada: '18:00' })] }],
    });
    const { filas } = filasExportacion(porDepartamento([c], [c]), [c], ctx, true);
    expect(filas[1].celdas[3]).toBe('08:00 - 18:45\n+0h 30m extra');
    expect(filas[1].celdas[6]).toBe('0h 30m');
    expect(filas[2].celdas.slice(-5)).toEqual(['10h 00m', '0h 30m', '', '-', '0']);
  });

  it('[RH.6.4] usadas en el día y en la persona; saldo por persona y del departamento completo', () => {
    const u = persona({
      codigo: '4', nombreCompleto: 'Delta', departamento: 'Sistemas · s', minutosTrabajados: 600, horasExtraUsadasMin: 120,
      semanas: [{ ...persona().semanas[0], dias: [dia({ fecha: '2026-10-05', entrada: '08:00', salida: '16:00', comida: null, horasExtraUsadasMin: 120 })] }],
    });
    const v = persona({ codigo: '5', nombreCompleto: 'Épsilon', departamento: 'Sistemas · s', minutosTrabajados: 0, semanas: [] });
    const { filas } = filasExportacion(porDepartamento([u, v], [u]), [u, v], { ...ctx, saldos: new Map([['4', -60], ['5', 150]]) }, true);
    expect(filas[1].celdas[3]).toBe('08:00 - 16:00\n-2h 00m usadas');
    expect(filas[1].celdas.slice(6, 9)).toEqual(['', '2h 00m', '−1h 00m']);
    expect(filas[2].celdas[8]).toBe('1h 30m');
  });

  it('⛔ con búsqueda puesta no hay subtotales', () => {
    expect(filasExportacion(porDepartamento([a, b], [a]), [a, b], ctx, false).filas.map((f) => f.tipo)).toEqual(['depto', 'persona']);
  });

  it('[RH.29.1] con «Ocultar horario», el PDF tampoco lleva la columna Horario (encabezado, persona y subtotal)', () => {
    const { encabezado, filas } = filasExportacion(porDepartamento([a, b], [a]), [a, b], { ...ctx, conHorario: false }, true);
    expect(encabezado).toEqual(['Clv', 'Nombre', 'Lun 5', 'Mar 6', 'Horas', 'HE ganó', 'HE usó', 'HE saldo', 'Min. retardo']);
    expect(filas[1].celdas.slice(0, 3)).toEqual(['1', 'Alfa', '07:56 - 17:04\n14:01–15:00\nC 59']);
    expect(filas[1].celdas).not.toContain('Deducido · 8:00 am');
    // Cada renglón mide lo mismo que el encabezado: sin eso, el PDF corre las columnas.
    for (const f of filas.filter((x) => x.tipo !== 'depto')) expect(f.celdas.length).toBe(encabezado.length);
    // A la vista (o sin dato), sale como siempre.
    expect(filasExportacion(porDepartamento([a, b], [a]), [a, b], { ...ctx, conHorario: true }, true).encabezado[2]).toBe('Horario');
  });

  it('el PDF sólo lleva Latin-1: guiones largos, puntos suspensivos y comillas se reemplazan', () => {
    expect(latin1('08:01 - … · 14:01–15:00 «hoy» −5')).toBe('08:01 - ... · 14:01-15:00 "hoy" -5');
  });
});
