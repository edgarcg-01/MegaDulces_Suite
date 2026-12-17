import {
  motivoParaNoRegistrarEnvio, proponerEnvios, type SalidaDelBanco, type SemanaParaEnviar,
} from './envio-al-fondo';

/**
 * `[CAH.1.1b]` R1 — qué salida del banco corresponde a cada semana. Los casos salen de lo medido
 * en prod el 2026-12-16: el envío es el ahorro exacto de la semana, llega del día del pago a cinco
 * días después, y desde noviembre es un cheque que sólo el importe identifica.
 */
const semana = (x: Partial<SemanaParaEnviar> = {}): SemanaParaEnviar => ({
  sabado: '2026-10-31', pagadoEl: '2026-11-06', ahorroMinor: 4244000n, prestamoMinor: 1998499n, envio: null, ...x,
});
const salida = (x: Partial<SalidaDelBanco> = {}): SalidaDelBanco => ({
  id: 'm-1', fecha: '2026-11-11', concepto: 'PAGO CHEQUE EFECTIVO', centavos: 4244000n, unidaA: null, ...x,
});

describe('[CAH.1.1b] proponer el envío de cada semana', () => {
  it('una sola salida del importe exacto en la ventana: se propone', () => {
    const [e] = proponerEnvios([semana()], [salida()]);
    expect(e.estado).toBe('propuesto');
    expect(e.candidatos.map((c) => c.id)).toEqual(['m-1']);
  });

  it('⛔ un centavo de diferencia no se propone: es igualdad exacta', () => {
    expect(proponerEnvios([semana()], [salida({ centavos: 4244001n })])[0].estado).toBe('sin_envio');
  });

  it('⛔ lo del préstamo NO se suma al importe que se busca (D1 abierta)', () => {
    const conPrestamo = salida({ centavos: 4244000n + 1998499n });
    expect(proponerEnvios([semana()], [conPrestamo])[0].estado).toBe('sin_envio');
  });

  it('la salida del mismo día del pago sí cuenta; la de antes, no', () => {
    expect(proponerEnvios([semana()], [salida({ fecha: '2026-11-06' })])[0].estado).toBe('propuesto');
    expect(proponerEnvios([semana()], [salida({ fecha: '2026-11-05' })])[0].estado).toBe('sin_envio');
  });

  it('fuera de la ventana no se propone', () => {
    expect(proponerEnvios([semana()], [salida({ fecha: '2026-11-17' })])[0].estado).toBe('sin_envio');
    expect(proponerEnvios([semana()], [salida({ fecha: '2026-11-16' })])[0].estado).toBe('propuesto');
  });

  it('⛔⛔ dos salidas del mismo importe: no elige, las ofrece las dos (D2)', () => {
    const [e] = proponerEnvios([semana()], [salida(), salida({ id: 'm-2', fecha: '2026-11-13' })]);
    expect(e.estado).toBe('varios_candidatos');
    expect(e.candidatos.map((c) => c.id)).toEqual(['m-1', 'm-2']);
  });

  it('⛔ una salida ya unida a otra semana no es candidata de nadie', () => {
    expect(proponerEnvios([semana()], [salida({ unidaA: '2026-10-24' })])[0].estado).toBe('sin_envio');
  });

  it('⛔⛔ una salida que cabe en DOS semanas no se propone sola en ninguna', () => {
    const s1 = semana({ sabado: '2026-10-31', pagadoEl: '2026-11-06' });
    const s2 = semana({ sabado: '2026-11-07', pagadoEl: '2026-11-13' });
    const r = proponerEnvios([s1, s2], [salida({ fecha: '2026-11-14' })]);
    expect(r.map((e) => e.estado)).toEqual(['varios_candidatos', 'varios_candidatos']);
  });

  it('tres semanas seguidas del mismo importe, cada una con su cheque: cada una el suyo', () => {
    const ss = [
      semana({ sabado: '2026-10-31', pagadoEl: '2026-11-06' }),
      semana({ sabado: '2026-11-07', pagadoEl: '2026-11-13' }),
      semana({ sabado: '2026-11-14', pagadoEl: '2026-11-20' }),
    ];
    const xs = [salida({ id: 'a', fecha: '2026-11-11' }), salida({ id: 'b', fecha: '2026-11-18' }), salida({ id: 'c', fecha: '2026-11-24' })];
    const r = proponerEnvios(ss, xs);
    expect(r.map((e) => [e.estado, e.candidatos.map((c) => c.id).join()])).toEqual([
      ['propuesto', 'a'], ['propuesto', 'b'], ['propuesto', 'c'],
    ]);
  });

  it('la semana con envío dice «registrado»; sin ahorro, «nada que enviar»; sin fecha de pago, nada se propone', () => {
    expect(proponerEnvios([semana({ envio: { movimientoId: 'm-1', centavos: 4244000n } })], [salida()])[0].estado).toBe('registrado');
    expect(proponerEnvios([semana({ ahorroMinor: 0n })], [salida()])[0].estado).toBe('nada_que_enviar');
    expect(proponerEnvios([semana({ pagadoEl: null })], [salida()])[0].estado).toBe('sin_envio');
  });
});

describe('[CAH.1.1b] por qué no se puede registrar un envío', () => {
  const x = (o: Partial<{ id: string; fecha: string; centavosSalida: bigint; centavosEntrada: bigint; unidaA: string | null }> = {}) => ({
    id: 'm-1', fecha: '2026-11-11', centavosSalida: 4244000n, centavosEntrada: 0n, unidaA: null, ...o,
  });

  it('el envío correcto pasa', () => {
    expect(motivoParaNoRegistrarEnvio(semana(), x())).toBeNull();
  });

  it('⛔ cada rechazo dice el suyo', () => {
    expect(motivoParaNoRegistrarEnvio(semana({ ahorroMinor: 0n }), x())).toBe('semana_sin_ahorro_registrado');
    expect(motivoParaNoRegistrarEnvio(semana(), x({ centavosSalida: 0n, centavosEntrada: 4244000n }))).toBe('movimiento_no_es_salida');
    expect(motivoParaNoRegistrarEnvio(semana(), x({ unidaA: '2026-10-24' }))).toBe('movimiento_ya_usado');
    expect(motivoParaNoRegistrarEnvio(semana(), x({ centavosSalida: 4244100n }))).toBe('importe_distinto');
    expect(motivoParaNoRegistrarEnvio(semana(), x({ fecha: '2026-11-05' }))).toBe('antes_del_pago');
  });

  it('⛔ la semana que ya tiene su envío no acepta OTRO movimiento', () => {
    const s = semana({ envio: { movimientoId: 'm-1', centavos: 4244000n } });
    expect(motivoParaNoRegistrarEnvio(s, x({ id: 'm-2' }))).toBe('semana_ya_enviada');
  });

  it('pero repetir el MISMO no es un rechazo: el libro no duplica', () => {
    const s = semana({ envio: { movimientoId: 'm-1', centavos: 4244000n } });
    expect(motivoParaNoRegistrarEnvio(s, x({ unidaA: '2026-10-31' }))).toBeNull();
  });

  it('registrar no exige la ventana de la propuesta: un envío tardío sí se puede unir', () => {
    expect(motivoParaNoRegistrarEnvio(semana(), x({ fecha: '2026-12-20' }))).toBeNull();
  });
});
