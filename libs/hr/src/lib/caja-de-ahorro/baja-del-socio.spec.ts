import { liquidarBaja, motivoParaNoLiquidar, ultimaSemanaComoSocio, type SituacionDeLaBaja } from './baja-del-socio';
import { cobroDelPrestamo, type PrestamoEnCobro } from './abonos-de-prestamo';

describe('[CAH.1.1c] liquidarBaja: ahorro, préstamo, finiquito y aval', () => {
  it('sin préstamo se le entrega todo su ahorro', () => {
    expect(liquidarBaja(500_00n, 0n)).toEqual({ ahorroMinor: 500_00n, pendienteMinor: 0n, compensadoMinor: 0n, aEntregarMinor: 500_00n, faltaMinor: 0n });
  });
  it('el préstamo se cobra primero de su ahorro y se le entrega el resto', () => {
    const l = liquidarBaja(500_00n, 200_00n);
    expect([l.compensadoMinor, l.aEntregarMinor, l.faltaMinor]).toEqual([200_00n, 300_00n, 0n]);
  });
  it('si el ahorro no alcanza, no se le entrega nada y lo que falta va al finiquito y al aval', () => {
    const l = liquidarBaja(150_00n, 400_00n);
    expect([l.compensadoMinor, l.aEntregarMinor, l.faltaMinor]).toEqual([150_00n, 0n, 250_00n]);
  });
  it('ahorro exacto a la deuda: salda y no se entrega nada', () => {
    const l = liquidarBaja(400_00n, 400_00n);
    expect([l.compensadoMinor, l.aEntregarMinor, l.faltaMinor]).toEqual([400_00n, 0n, 0n]);
  });
  it('siempre suma: compensado + entregado = ahorro, compensado + falta = deuda', () => {
    for (const [a, d] of [[0n, 0n], [1n, 0n], [0n, 1n], [999n, 1000n], [1000n, 999n]] as const) {
      const l = liquidarBaja(a, d);
      expect(l.compensadoMinor + l.aEntregarMinor).toBe(a);
      expect(l.compensadoMinor + l.faltaMinor).toBe(d);
    }
  });
  it('una cuenta en negativo no se liquida', () => {
    expect(() => liquidarBaja(-1n, 0n)).toThrow(/negativo/);
    expect(() => liquidarBaja(0n, -1n)).toThrow(/negativo/);
  });
});

describe('[CAH.1.1c] motivoParaNoLiquidar', () => {
  const ok: SituacionDeLaBaja = {
    estado: 'por_entregar', semanaDeLaBaja: '2027-03-06', ultimaSemanaConDato: '2027-03-06',
    semanasSinRegistrar: [], prestamosPorEntregar: [], prestamosVivos: ['CAH-P-1'], prestamoConConflicto: false,
  };
  it('con todo listo, se puede', () => expect(motivoParaNoLiquidar(ok)).toBeNull());
  it('frena si la nómina de su última semana no llega', () => {
    expect(motivoParaNoLiquidar({ ...ok, ultimaSemanaConDato: '2027-02-27' })?.motivo).toBe('nomina_sin_su_ultima_semana');
    expect(motivoParaNoLiquidar({ ...ok, ultimaSemanaConDato: null })?.motivo).toBe('nomina_sin_su_ultima_semana');
  });
  it('frena con semanas sin registrar y las nombra', () => {
    const m = motivoParaNoLiquidar({ ...ok, semanasSinRegistrar: ['2027-03-06', '2027-02-27'] });
    expect(m?.motivo).toBe('semanas_sin_registrar');
    expect(m?.razon).toContain('2027-02-27, del 2027-03-06');
  });
  it('frena con un préstamo autorizado sin entregar', () => {
    expect(motivoParaNoLiquidar({ ...ok, prestamosPorEntregar: ['CAH-P-2'] })?.motivo).toBe('prestamo_por_entregar');
  });
  it('frena con dos préstamos vivos', () => {
    expect(motivoParaNoLiquidar({ ...ok, prestamosVivos: ['A', 'B'] })?.motivo).toBe('varios_prestamos_vivos');
  });
  it('frena si su préstamo tiene semanas por aclarar', () => {
    expect(motivoParaNoLiquidar({ ...ok, prestamoConConflicto: true })?.motivo).toBe('prestamo_con_conflicto');
  });
  it('lo ya entregado no se vuelve a liquidar', () => {
    expect(motivoParaNoLiquidar({ ...ok, estado: 'entregado' })?.motivo).toBe('no_esta_por_entregar');
  });
});

describe('[CAH.1.1c] cobroDelPrestamo cuenta lo cobrado del ahorro en la baja', () => {
  const p: PrestamoEnCobro = { folio: 'CAH-P-1', estado: 'entregado', totalMinor: 400_00n, weeks: 4, primerAbono: '2027-01-02' };
  const recibo = [{ sabado: '2027-01-02', cobradoMinor: 100_00n, conflicto: null }];
  it('sin compensación, debe lo que el recibo no cobró', () => {
    const c = cobroDelPrestamo(p, recibo, '2027-01-02');
    expect(c.estado.pendienteMinor).toBe(300_00n);
    expect(c.compensadoConAhorro).toBeNull();
  });
  it('lo compensado baja lo pendiente', () => {
    const c = cobroDelPrestamo({ ...p, compensado: { sabado: '2027-01-09', importeMinor: 120_00n } }, recibo, '2027-01-09');
    expect(c.estado.pendienteMinor).toBe(180_00n);
    expect(c.saldadoEnLaSemana).toBeNull();
    expect(c.compensadoConAhorro).toEqual({ sabado: '2027-01-09', importeMinor: 120_00n });
  });
  it('si cubre lo que falta, el préstamo queda saldado en la semana de la baja', () => {
    const c = cobroDelPrestamo({ ...p, compensado: { sabado: '2027-01-09', importeMinor: 300_00n } }, recibo, '2027-01-09');
    expect(c.estado.saldado).toBe(true);
    expect(c.saldadoEnLaSemana).toBe('2027-01-09');
  });
  it('una baja antes del primer abono también salda', () => {
    const c = cobroDelPrestamo({ ...p, compensado: { sabado: '2026-12-26', importeMinor: 400_00n } }, [], '2026-12-26');
    expect(c.estado.saldado).toBe(true);
    expect(c.saldadoEnLaSemana).toBe('2026-12-26');
  });
});

describe('[CAH.1.1c] ultimaSemanaComoSocio: la semana se paga el viernes y sólo cuenta si ese día era socio', () => {
  it('baja en sábado: su última semana es la que se pagó el viernes anterior', () => {
    expect(ultimaSemanaComoSocio('2022-11-26')).toBe('2022-11-19');
  });
  it('baja el viernes de pago: esa semana todavía cuenta', () => {
    expect(ultimaSemanaComoSocio('2022-11-25')).toBe('2022-11-19');
  });
  it('baja el jueves: la semana en curso se paga ya fuera del fondo', () => {
    expect(ultimaSemanaComoSocio('2022-11-24')).toBe('2022-11-12');
  });
});
