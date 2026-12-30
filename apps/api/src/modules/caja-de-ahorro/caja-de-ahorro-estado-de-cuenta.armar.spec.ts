import type { LibroDelAhorradorHttp, MovimientoEnElLibroHttp } from '@megadulces/contracts';
import type { FilaPrestamo } from './caja-de-ahorro-prestamo.comun';
import { comoAval, movimientosDelEstadoDeCuenta, prestamoEnCobro, prestamoSinCobro } from './caja-de-ahorro-estado-de-cuenta.armar';

/** `[CAH.1.6]` Lo que el estado de cuenta puede afirmar mal sin que se vea. */
const mov = (x: Partial<MovimientoEnElLibroHttp>): MovimientoEnElLibroHttp => ({
  entryId: 'a', seq: '1', tipo: 'semana', semana: '2026-12-05', concepto: '056', cuenta: 'ahorro', centavos: '20000',
  acumuladoMinor: '20000', registradoEl: '2026-12-08', deshechoPor: null, deshaceA: null, motivo: null, recibos: ['9'], ...x,
});
const libro = (m: MovimientoEnElLibroHttp[]): LibroDelAhorradorHttp => ({
  employeeCode: 'A1', nombre: 'Ana', tieneCuentas: true, ahorradoMinor: '0', abonadoAlPrestamoMinor: '0', movimientos: m, adeudoDePrestamoMedido: false,
});
const fila = (x: Partial<FilaPrestamo> = {}): FilaPrestamo => ({
  folio: 'PCA-1', status: 'entregado', employee_code: 'A1', employee_name: 'Ana', applicant_kind: 'socio',
  guarantor_employee_code: 'B2', guarantor_name: 'Beto', weeks: 10, term_rate_ppm: '0', principal_minor: '100000',
  interest_minor: '2000', fee_minor: '1003', total_minor: '103003', first_payment_on: '2026-12-12', last_payment_on: '2027-02-13',
  requested_at: '2026-12-01T00:00:00Z', requested_by: 'u', cancel_reason: null, authorized_at: null, authorization_expires_at: null,
  requested_by_name: 'tania', authorized_by_name: 'finanzas', authorized_by: null, delivered_at: '2026-12-05T18:00:00Z',
  delivery_method: 'transferencia', transfer_account_id: null, transfer_reference: null, transfer_account_name: null,
  bank_movement_id: null, bank_linked_at: null, delivered_by_name: 'tesoreria', bank_linked_by_name: null,
  settled_at: null, settled_week: null, settled_by_name: null, cash_reason: null, cash_witness_name: null, ...x,
} as FilaPrestamo);
const cobro = { estado: { abonadoMinor: 20600n, pendienteMinor: 82403n, atrasoMinor: 10300n, abonosRestantes: 8 }, proximoAbono: { n: 3, sabado: '2026-12-26', importeMinor: 10300n } };

describe('[CAH.1.6] los movimientos de su ahorro', () => {
  it('del más nuevo al más viejo, sin los de la cuenta del préstamo', () => {
    const r = movimientosDelEstadoDeCuenta(libro([
      mov({ entryId: 'a', semana: '2026-12-05' }),
      mov({ entryId: 'p', cuenta: 'prestamo', concepto: '057', centavos: '10300', acumuladoMinor: '10300' }),
      mov({ entryId: 'b', semana: '2026-12-12', acumuladoMinor: '40000' }),
    ]));
    expect(r.movimientos.map((m) => m.semana)).toEqual(['2026-12-12', '2026-12-05']);
    expect(r.registradoHasta).toBe('2026-12-12');
  });

  it('⛔ la semana deshecha dice que se corrigió, la corrección dice por qué, y no cuenta como «registrado hasta»', () => {
    const r = movimientosDelEstadoDeCuenta(libro([
      mov({ entryId: 'a', semana: '2026-12-05' }),
      mov({ entryId: 'b', semana: '2026-12-12', deshechoPor: 'r', acumuladoMinor: '40000' }),
      mov({ entryId: 'r', tipo: 'reversa', semana: '2026-12-12', centavos: '-20000', acumuladoMinor: '20000', deshaceA: 'b', motivo: 'se capturó dos veces' }),
    ]));
    expect(r.movimientos.map((m) => [m.tipo, m.corregido, m.motivo])).toEqual([
      ['correccion', false, 'se capturó dos veces'], ['ahorro', true, null], ['ahorro', false, null],
    ]);
    expect(r.registradoHasta).toBe('2026-12-05');
  });

  it('el reparto y la entrega del cierre llevan su folio', () => {
    const r = movimientosDelEstadoDeCuenta(libro([
      mov({ tipo: 'reparto', semana: null, concepto: null, folioDeCierre: 'CCA-1', recibos: [] }),
      mov({ entryId: 'e', tipo: 'cierre', semana: null, concepto: null, folioDeCierre: 'CCA-1', centavos: '-40000', recibos: [] }),
    ]));
    expect(r.movimientos.map((m) => [m.tipo, m.folio])).toEqual([['cierre', 'CCA-1'], ['reparto', 'CCA-1']]);
    expect(r.registradoHasta).toBeNull();
  });
});

describe('[CAH.1.6] sus préstamos y de quién es aval', () => {
  it('en cobro: lo pagado, lo que falta, el atraso y el siguiente abono', () => {
    const p = prestamoEnCobro({ f: fila(), c: cobro } as never);
    expect([p.estado, p.pagadoMinor, p.faltaMinor, p.atrasoMinor, p.abonosRestantes, p.abonoMinor]).toEqual(['pagando', '20600', '82403', '10300', 8, '10300']);
    expect(p.proximoAbono).toEqual({ sabado: '2026-12-26', importeMinor: '10300' });
    expect(p.aval).toEqual({ codigo: 'B2', nombre: 'Beto' });
  });

  it('⛔ uno por autorizar no tiene «pagado» ni «falta»: todavía no debe nada (null, no cero)', () => {
    const p = prestamoSinCobro(fila({ status: 'por_autorizar', delivered_at: null }));
    expect([p.estado, p.pagadoMinor, p.faltaMinor, p.atrasoMinor, p.entregadoEl]).toEqual(['por_autorizar', null, null, null, null]);
  });

  it('uno saldado: pagado todo, falta cero', () => {
    const p = prestamoSinCobro(fila({ status: 'saldado', settled_at: '2026-12-20T00:00:00Z' }));
    expect([p.pagadoMinor, p.faltaMinor, p.saldadoEl]).toEqual(['103003', '0', '2026-12-20T00:00:00.000Z']);
  });

  it('⛔ uno cancelado o vencido no entra', () => {
    expect(() => prestamoSinCobro(fila({ status: 'cancelado' }))).toThrow();
    expect(() => prestamoSinCobro(fila({ status: 'entregado' }))).toThrow();
  });

  it('como aval: de quién, cuánto le falta y su atraso', () => {
    expect(comoAval({ f: fila(), c: cobro } as never)).toEqual({ folio: 'PCA-1', deudorCodigo: 'A1', deudorNombre: 'Ana', totalMinor: '103003', faltaMinor: '82403', atrasoMinor: '10300' });
  });
});
