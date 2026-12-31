import type { LibroDelAhorradorHttp, MovimientoEnElLibroHttp } from '@megadulces/contracts';
import { movimientosPorCuenta } from './caja-de-ahorro-libro-formato';

/**
 * `[CAH.1.6]` El cierre del ciclo en la cuenta de un socio. ⛔ Antes, el reparto `cah:cierre:<folio>`
 * llegaba como «semana» con semana = el folio, y el renglón decía «Ahorro de la semana» de una fecha
 * que no existe.
 */
const mov = (x: Partial<MovimientoEnElLibroHttp> = {}): MovimientoEnElLibroHttp => ({
  entryId: 'a1', seq: '1', tipo: 'semana', semana: '2023-03-04', concepto: '056', cuenta: 'ahorro',
  centavos: '50000', acumuladoMinor: '50000', registradoEl: '2026-12-16', deshechoPor: null,
  deshaceA: null, motivo: null, recibos: ['1234'], ...x,
});
const libro = (movimientos: MovimientoEnElLibroHttp[]): LibroDelAhorradorHttp => ({
  employeeCode: 'E100', nombre: 'Ana Ruiz', tieneCuentas: true, ahorradoMinor: '0',
  abonadoAlPrestamoMinor: '0', movimientos, adeudoDePrestamoMedido: false,
});

describe('[CAH.1.6] el cierre del ciclo en la cuenta de un socio', () => {
  it('su parte del rendimiento y lo que se le entregó dicen su folio, no una semana', () => {
    const r = movimientosPorCuenta(libro([
      mov({ entryId: 'p', tipo: 'reparto', semana: null, concepto: null, folioDeCierre: 'CCA-2026-0001', centavos: '4844', acumuladoMinor: '104844', recibos: [] }),
      mov({ entryId: 'e', tipo: 'cierre', semana: null, concepto: null, folioDeCierre: 'CCA-2026-0001', centavos: '-104844', acumuladoMinor: '0', recibos: [] }),
    ])).ahorro;
    expect(r.map((x) => [x.que, x.semana, x.nota, x.importe])).toEqual([
      ['Su parte del rendimiento del ciclo', '—', 'Folio CCA-2026-0001', '$48.44'],
      ['Entregado en el cierre del ciclo', '—', 'Folio CCA-2026-0001', '-$1,048.44'],
    ]);
  });

  it('lo cobrado para su préstamo en el cierre, en la cuenta del préstamo', () => {
    const r = movimientosPorCuenta(libro([
      mov({ entryId: 'c', tipo: 'cierre', cuenta: 'prestamo', semana: null, concepto: null, folioDeCierre: 'CCA-2026-0001', centavos: '41280', acumuladoMinor: '41280', recibos: [] }),
    ])).prestamo;
    expect(r[0].que).toBe('Cobrado de su ahorro en el cierre');
  });

  it('⛔ un asiento sin forma conocida no se lee como semana', () => {
    const r = movimientosPorCuenta(libro([mov({ tipo: 'otro', semana: null, concepto: null, recibos: [] })])).ahorro[0];
    expect(r.que).toBe('Movimiento sin tipo conocido');
    expect(r.semana).toBe('—');
  });
});
