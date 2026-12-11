import { importeDelPeriodo, proximoCargo } from './contratos-de-cargo.contract';

/**
 * `[PGP.214]` Lo que la pantalla de contratos lee de cada contrato: cuánto cobra en el periodo (para ordenar las propuestas
 * por dinero y decir «al mes») y el día de su próximo cargo (para abrir el Calendario ahí).
 */
const r = (o: Partial<{ regla_importe: 'fijo' | 'tabla' | 'estimado'; importe_fijo: number | null; cargos_por_periodo: number; series_key: string | null; tabla: { fecha: string; importe: number }[] }>) => ({
  regla_importe: 'fijo' as const, importe_fijo: null, cargos_por_periodo: 1, series_key: null, tabla: [], ...o,
});

describe('[PGP.214] importeDelPeriodo', () => {
  it('fijo × cargos del periodo (la arrendadora que cobra dos veces el mismo importe)', () => {
    expect(importeDelPeriodo({ renglones: [r({ importe_fijo: 21291, cargos_por_periodo: 2 })], evidencia: [] }, '2026-12'))
      .toEqual({ importe: 42582, estimado: false, sin_dato: 0 });
  });

  it('por tabla: sólo las filas de ESE mes', () => {
    const tabla = [{ fecha: '2026-11-06', importe: 100 }, { fecha: '2026-12-06', importe: 90.5 }];
    expect(importeDelPeriodo({ renglones: [r({ regla_importe: 'tabla', tabla })], evidencia: [] }, '2026-12'))
      .toEqual({ importe: 90.5, estimado: false, sin_dato: 0 });
  });

  it('estimado: lo último que cobró el banco por su serie, y se dice que es estimado', () => {
    const c = { renglones: [r({ importe_fijo: 1000 }), r({ regla_importe: 'estimado', series_key: 's1' })], evidencia: [{ series_key: 's1', ultimo_importe: 250.25 }] };
    expect(importeDelPeriodo(c, '2026-12')).toEqual({ importe: 1250.25, estimado: true, sin_dato: 0 });
  });

  it('⛔ lo que no tiene con qué calcularse NO suma cero: se cuenta como sin dato', () => {
    const c = {
      renglones: [r({ regla_importe: 'tabla', tabla: [{ fecha: '2026-11-06', importe: 100 }] }), r({ regla_importe: 'estimado', series_key: 'sin-evidencia' }), r({ importe_fijo: 0 })],
      evidencia: [],
    };
    expect(importeDelPeriodo(c, '2026-12')).toEqual({ importe: 0, estimado: false, sin_dato: 3 });
  });
});

describe('[PGP.214] proximoCargo', () => {
  const m = { cadencia: 'mensual' as const, dia_desde: 12, dia_hasta: 14, inicio: null, fin: null };
  it('antes de la ventana: el de este mes', () => expect(proximoCargo(m, '2026-11-10')).toBe('2026-11-12'));
  it('dentro de la ventana: sigue siendo el de este mes (el banco cobra hasta el último día)', () => expect(proximoCargo(m, '2026-11-14')).toBe('2026-11-12'));
  it('pasada la ventana: el del mes siguiente', () => expect(proximoCargo(m, '2026-11-27')).toBe('2026-12-12'));
  it('cruza el año', () => expect(proximoCargo(m, '2026-12-20')).toBe('2027-01-12'));
  it('el día 31 en un mes de 30 cae el 30', () => expect(proximoCargo({ ...m, dia_desde: 31, dia_hasta: 31 }, '2026-11-02')).toBe('2026-11-30'));
  it('un contrato que empieza después: su primer mes', () => expect(proximoCargo({ ...m, inicio: '2027-02-01' }, '2026-11-27')).toBe('2027-02-12'));
  it('un contrato que ya terminó para el próximo cargo: ninguno', () => expect(proximoCargo({ ...m, fin: '2026-12-01' }, '2026-11-27')).toBeNull());
  // `[PGP.215]` Antes «no aplica»: la nómina semanal ya tiene su provisión de cada viernes.
  it('semanal: el viernes de esta semana (el viernes 27 es hoy)', () => expect(proximoCargo({ ...m, cadencia: 'semanal', dia_desde: 5, dia_hasta: 5 }, '2026-11-27')).toBe('2026-11-27'));
});
