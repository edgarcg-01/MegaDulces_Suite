import type { CierreHttp, RenglonDelCierreHttp, VistaDelCierreHttp } from '@megadulces/contracts';
import {
  accionDelRenglon, cuentaDelRendimiento, entregaEnPalabras, faltaParaAbrir, faltaParaRegreso, loQueSigue,
  rendimientoExplicado, renglonEnPalabras, saleDineroAlSocio,
} from './caja-de-ahorro-cierre-formato';

/**
 * `[CAH.1.5]` Cómo se dice el cierre del ciclo. Lo que puede estar mal sin verse: ofrecer «Autorizar» a
 * quien lo abrió o a un cierre que ya no es lo de hoy, «Entregar» a quien lo autorizó, una cuenta del
 * rendimiento que no suma, decir «saldado» donde falta, o dejar registrar un regreso que no es el esperado.
 *
 * El testigo, hecho a mano (centavos): A ahorró 1,000.00; B 400.00 con un préstamo que debe 412.80;
 * C 400.00. Banco 1,500.00 + retenido 400.00 − deuda del fondo 412.80 + cobrable min(412.80, 400.00) = 400.00
 * → el fondo tiene 1,887.20; menos lo ahorrado 1,800.00 → rindió 87.20. Por prorrata de mayor residuo:
 * A 48.444…, B 19.377…, C 19.377… → 48.44 / 19.38 / 19.38. B: paga 412.80 (de 419.38) y se le entregan 6.58. Se entrega 1,048.44 + 6.58 + 419.38 = 1,474.40;
 * el fondo regresa eso + 412.80 que debe − 400.00 retenido = 1,487.20.
 */
const renglon = (x: Partial<RenglonDelCierreHttp> = {}): RenglonDelCierreHttp => ({
  employeeCode: 'A1', nombre: 'Ana Uno', ahorroMinor: '100000', parteMinor: '4844', pendienteMinor: '0', prestamo: null,
  compensadoMinor: '0', aEntregarMinor: '104844', faltaMinor: '0', estado: 'por_entregar', noCobraPorBanco: false,
  medio: null, cuentaNombre: null, referencia: null, entregadoPor: null, entregadoEl: null, confirmadaEnElBanco: null, ...x,
});
const conPrestamo = renglon({
  employeeCode: 'B2', nombre: 'Beto Dos', ahorroMinor: '40000', parteMinor: '1938', pendienteMinor: '41280',
  prestamo: { folio: 'PCA-2026-0001', avalCodigo: 'C3', avalNombre: 'Ceci Tres' }, compensadoMinor: '41280', aEntregarMinor: '658',
});
const conFalta = renglon({
  employeeCode: 'D4', nombre: 'Dani Cuatro', ahorroMinor: '10000', parteMinor: '484', pendienteMinor: '41280',
  prestamo: { folio: 'PCA-2026-0002', avalCodigo: 'A1', avalNombre: 'Ana Uno' }, compensadoMinor: '10484', aEntregarMinor: '0', faltaMinor: '30796',
});

const cierre = (x: Partial<CierreHttp> = {}): CierreHttp => ({
  folio: 'CCA-2026-0001', estado: 'por_autorizar', anio: 2026, fechaDelEstadoDeCuenta: '2026-12-05', referenciaDelEstadoDeCuenta: 'BANCO 1234 NOV',
  rendimiento: {
    saldoDelBancoMinor: '150000', retenidoMinor: '40000', deudaDelFondoMinor: '41280', cobrableMinor: '40000', tieneMinor: '188720',
    ahorradoMinor: '180000', noRepartibleMinor: '0', rendimientoMinor: '8720', explicadoMinor: '4128', diferenciaMinor: '4592',
  },
  socios: 3, aEntregarMinor: '147440', compensadoMinor: '41280', regresoMinor: '148720', cambioDesdeQueSeAbrio: false,
  renglones: [renglon(), conPrestamo], porEntregar: 2,
  abiertoPor: 'tesoreria', abiertoEl: '2026-12-06T16:00:00Z', autorizadoPor: null, autorizadoEl: null,
  regresoCuentaNombre: null, regresoReferencia: null, regresoPor: null, regresoEl: null, terminadoEl: null,
  canceladoPor: null, canceladoEl: null, motivoDeCancelacion: null, puedoAutorizar: true, puedoEntregar: true, ...x,
});
const vista = (x: Partial<VistaDelCierreHttp> = {}): VistaDelCierreHttp => ({
  hoy: '2026-12-29', ciclo: { anio: 2026, ultimaSemana: '2026-11-28', pagoDeLaUltima: '2026-12-04' }, bloqueo: null,
  antesDelBanco: { socios: 3, ahorradoMinor: '180000', retenidoMinor: '40000', deudaDelFondoMinor: '41280', cobrableMinor: '40000', noRepartibleMinor: '0', explicadoMinor: '4128' },
  cierre: null, cancelados: [], cuentas: [], ...x,
});
const TODO = { entregar: true, autorizar: true };
const TESORERIA = { entregar: true, autorizar: false };
const FINANZAS = { entregar: false, autorizar: true };

describe('[CAH.1.5] lo que sigue en el cierre', () => {
  it('sin cierre y sin bloqueo: Tesorería abre; quien sólo autoriza no tiene botón', () => {
    expect(loQueSigue(vista(), TESORERIA)).toMatchObject({ estado: 'Listo para cerrar', accion: 'abrir', tono: 'ok' });
    expect(loQueSigue(vista(), FINANZAS)).toMatchObject({ accion: null, texto: 'Lo abre Tesorería con el saldo del estado de cuenta del fondo.' });
  });

  it('⛔ con bloqueo NO ofrece abrir y dice la razón del servidor', () => {
    const v = vista({ bloqueo: { motivo: 'semanas_sin_registrar', razon: 'Falta registrar la semana del 28 de noviembre.' } });
    expect(loQueSigue(v, TODO)).toEqual({
      estado: 'Todavía no se puede cerrar', texto: 'Falta registrar la semana del 28 de noviembre.', accion: null, tono: 'espera',
    });
  });

  it('sin ciclo registrado lo dice, sin botón', () => {
    expect(loQueSigue(vista({ ciclo: null }), TODO)).toMatchObject({ estado: 'Sin ciclo por cerrar', accion: null });
  });

  it('por autorizar: Finanzas autoriza; ⛔ quien lo abrió no, y se le dice por qué', () => {
    expect(loQueSigue(vista({ cierre: cierre() }), FINANZAS)).toMatchObject({ estado: 'CCA-2026-0001 por autorizar', accion: 'autorizar' });
    expect(loQueSigue(vista({ cierre: cierre({ puedoAutorizar: false }) }), TODO))
      .toMatchObject({ accion: null, texto: 'Tú lo abriste: lo autoriza otra persona de Finanzas.' });
    expect(loQueSigue(vista({ cierre: cierre() }), TESORERIA)).toMatchObject({ accion: null, texto: 'Lo autoriza Finanzas.' });
  });

  it('⛔ si cambió lo de hoy desde que se abrió, no ofrece autorizar: alarma y se cancela', () => {
    const s = loQueSigue(vista({ cierre: cierre({ cambioDesdeQueSeAbrio: true }) }), FINANZAS);
    expect(s.accion).toBeNull();
    expect(s.tono).toBe('alarma');
    expect(s.texto).toContain('Se cancela y se abre otro');
  });

  it('autorizado: espera el regreso exacto; sólo Tesorería lo registra', () => {
    const v = vista({ cierre: cierre({ estado: 'autorizado' }) });
    expect(loQueSigue(v, TESORERIA)).toMatchObject({ accion: 'regreso' });
    expect(loQueSigue(v, TESORERIA).texto).toBe('El fondo tiene que regresar $1,487.20 a la cuenta de la empresa. Cuando llegue, regístralo con su referencia.');
    expect(loQueSigue(v, FINANZAS).accion).toBeNull();
  });

  it('regresado: cuenta a los socios por entregar; ⛔ quien autorizó no entrega', () => {
    expect(loQueSigue(vista({ cierre: cierre({ estado: 'regresado', porEntregar: 1 }) }), TESORERIA))
      .toMatchObject({ estado: 'CCA-2026-0001: 1 socio por entregar', accion: 'entregar' });
    expect(loQueSigue(vista({ cierre: cierre({ estado: 'regresado', puedoEntregar: false }) }), TODO))
      .toMatchObject({ accion: null, texto: 'Tú autorizaste este cierre: la entrega la hace otra persona de Tesorería.' });
  });

  it('entregado y cancelado, sin botón', () => {
    expect(loQueSigue(vista({ cierre: cierre({ estado: 'entregado', terminadoEl: '2026-12-20' }) }), TODO))
      .toEqual({ estado: 'CCA-2026-0001 entregado', texto: 'Se entregó a todos los socios el 20 de diciembre de 2026.', accion: null, tono: 'ok' });
    expect(loQueSigue(vista({ cierre: cierre({ estado: 'cancelado', motivoDeCancelacion: 'Faltaba una semana' }) }), TODO))
      .toMatchObject({ estado: 'CCA-2026-0001 cancelado', texto: 'Faltaba una semana', accion: null });
  });
});

describe('[CAH.1.5] la cuenta del rendimiento', () => {
  /** Aplica los signos de la escalera: lo que dice «=» tiene que ser la suma de lo de arriba. */
  const cuadra = (pasos: ReturnType<typeof cuentaDelRendimiento>): boolean => {
    let acum = 0n;
    for (const p of pasos) {
      const n = BigInt(p.minor);
      if (p.signo === '=') { if (n !== acum) return false; continue; }
      acum = p.signo === '−' ? acum - n : acum + n;
    }
    return true;
  };

  it('con cierre: banco + retenido − deuda + cobrable = lo que tiene; − ahorrado = rendimiento, y cuadra', () => {
    const p = cuentaDelRendimiento(vista({ cierre: cierre() }));
    expect(p.map((x) => x.id)).toEqual(['banco', 'retenido', 'deuda', 'cobrable', 'tiene', 'ahorrado', 'rendimiento']);
    expect(p.map((x) => x.signo)).toEqual(['', '+', '−', '+', '=', '−', '=']);
    expect(p.at(-1)).toMatchObject({ minor: '8720', fuerte: true });
    expect(cuadra(p)).toBe(true);
  });

  it('⛔ la prueba de la escalera da rojo si el rendimiento no es lo que suma', () => {
    const malo = cierre();
    const p = cuentaDelRendimiento(vista({ cierre: { ...malo, rendimiento: { ...malo.rendimiento, rendimientoMinor: '8721' } } }));
    expect(cuadra(p)).toBe(false);
  });

  it('sin cierre: sólo lo que se sabe antes del banco, sin «=» que invente un total', () => {
    const p = cuentaDelRendimiento(vista());
    expect(p.map((x) => x.id)).toEqual(['retenido', 'deuda', 'cobrable', 'ahorrado']);
    expect(p.some((x) => x.signo === '=')).toBe(false);
  });
});

describe('[CAH.1.5] de dónde sale el rendimiento', () => {
  it('lo que explican los préstamos y lo que puso el banco', () => {
    expect(rendimientoExplicado(cierre())).toBe('Los préstamos del ciclo explican $41.28 (interés y cargos). El banco puso $45.92 más (sus intereses, menos comisiones).');
  });

  it('si falta, lo dice como faltante, no como negativo', () => {
    const c = cierre();
    expect(rendimientoExplicado({ ...c, rendimiento: { ...c.rendimiento, diferenciaMinor: '-1500' } }))
      .toContain('Faltan $15.00 que el banco cobró o que todavía no se cobran.');
  });

  it('lo que se debe más allá del ahorro no se reparte, y se dice', () => {
    const c = cierre();
    expect(rendimientoExplicado({ ...c, rendimiento: { ...c.rendimiento, diferenciaMinor: '0', noRepartibleMinor: '30796' } }))
      .toBe('Los préstamos del ciclo explican $41.28 (interés y cargos). El banco no puso ni cobró nada más. '
        + '$307.96 que los socios deben más allá de su ahorro no se reparten hasta cobrarse (finiquito y aval).');
  });
});

describe('[CAH.1.5] cada socio', () => {
  it('sin préstamo: lo ahorrado y su parte', () => {
    expect(renglonEnPalabras(renglon())).toBe('Ahorró $1,000.00 y le tocan $48.44.');
  });

  it('con préstamo cubierto: lo que paga, sin «falta»', () => {
    expect(renglonEnPalabras(conPrestamo)).toBe('Ahorró $400.00 y le tocan $19.38. Paga $412.80 de su préstamo PCA-2026-0001.');
  });

  it('⛔ si no alcanza, dice cuánto falta y nombra al aval con su número', () => {
    expect(renglonEnPalabras(conFalta)).toBe(
      'Ahorró $100.00 y le tocan $4.84. Paga $104.84 de su préstamo PCA-2026-0002. Faltan $307.96: Nóminas, y después su aval Ana Uno (A1).');
  });

  it('el botón dice lo que hace: «Entregar» con dinero, «Registrar» sin dinero', () => {
    expect(accionDelRenglon(conPrestamo)).toBe('Entregar');
    expect(saleDineroAlSocio(conFalta)).toBe(false);
    expect(accionDelRenglon(conFalta)).toBe('Registrar');
  });

  it('cómo se le entregó', () => {
    expect(entregaEnPalabras(renglon())).toBe('');
    expect(entregaEnPalabras(renglon({ estado: 'entregado', medio: 'transferencia', cuentaNombre: 'BANCO 1234', referencia: 'ABC123' })))
      .toBe('Transferencia desde BANCO 1234, referencia ABC123; falta confirmarla con el estado de cuenta, en Entregar préstamos');
    expect(entregaEnPalabras(renglon({ estado: 'entregado', medio: 'transferencia', cuentaNombre: 'BANCO 1234', referencia: 'ABC123',
      confirmadaEnElBanco: '2027-01-08' }))).toBe('Transferencia desde BANCO 1234, referencia ABC123; confirmada en el banco el 8 de enero de 2027');
    expect(entregaEnPalabras(renglon({ estado: 'entregado', medio: 'transferencia', cuentaNombre: null, referencia: 'X' })))
      .toBe('Transferencia desde una cuenta que ya no existe, referencia X; falta confirmarla con el estado de cuenta, en Entregar préstamos');
    expect(entregaEnPalabras({ ...conFalta, estado: 'entregado', medio: 'sin_dinero' }))
      .toBe('Sin dinero: su ahorro y su parte pagaron su préstamo');
  });
});

describe('[CAH.1.5] lo que falta para abrir', () => {
  const ok = ['1,500.00', '2026-12-05', 'BANCO 1234 NOV', '2026-11-28', '2026-12-29'] as const;
  it('con todo, nada falta', () => {
    expect(faltaParaAbrir(...ok)).toBeNull();
  });
  it('⛔ el saldo no se redondea: más de dos decimales es un error', () => {
    expect(faltaParaAbrir('1500.005', ok[1], ok[2], ok[3], ok[4])).toBe('Escribe el saldo del estado de cuenta, en pesos y centavos.');
  });
  it('⛔ la fecha no puede ser antes de la última semana del ciclo ni después de hoy', () => {
    expect(faltaParaAbrir(ok[0], '2026-11-21', ok[2], ok[3], ok[4])).toBe('La fecha tiene que ser después de la última semana del ciclo (28 de noviembre de 2026).');
    expect(faltaParaAbrir(ok[0], '2026-12-30', ok[2], ok[3], ok[4])).toBe('La fecha no puede ser después de hoy.');
    expect(faltaParaAbrir(ok[0], '', ok[2], ok[3], ok[4])).toBe('Escribe la fecha del estado de cuenta.');
  });
  it('pide de qué estado de cuenta sale', () => {
    expect(faltaParaAbrir(ok[0], ok[1], ' x ', ok[3], ok[4])).toBe('Escribe de qué estado de cuenta sale (banco, cuenta y periodo).');
  });
});

describe('[CAH.1.5] lo que falta para registrar el regreso', () => {
  it('⛔ sólo lo exacto: un centavo distinto no se registra', () => {
    expect(faltaParaRegreso('1,487.19', '148720', 'c1', 'ABC123')).toBe('Llegaron $1,487.19 y tenían que llegar $1,487.20: no se registra. Revisa con el fondo.');
    expect(faltaParaRegreso('1487.20', '148720', 'c1', 'ABC123')).toBeNull();
  });
  it('pide la cuenta y la referencia', () => {
    expect(faltaParaRegreso('1487.20', '148720', null, 'ABC123')).toBe('Escoge a qué cuenta de la empresa llegó.');
    expect(faltaParaRegreso('1487.20', '148720', 'c1', '')).toBe('Escribe la referencia que dio el banco al transferir.');
    expect(faltaParaRegreso('', '148720', 'c1', 'ABC123')).toBe('Escribe cuánto llegó a la cuenta de la empresa.');
  });
  it('si el fondo no regresa dinero, no pide nada', () => {
    expect(faltaParaRegreso('', '0', null, '')).toBeNull();
  });
});
