import type { BajaHttp, BandejaDeBajasHttp } from '@megadulces/contracts';
import {
  accionDeLaBaja, aEntregar, bajaEnPalabras, cifrasDeBajas, desenlaceDeLaBaja, liquidacionEnPalabras, porQueNoSeEntregaLaBaja, saleDinero,
} from './caja-de-ahorro-bajas-formato';

/**
 * `[CAH.1.1c]` Cómo se dice la liquidación de una baja. Lo que puede estar mal sin verse: «Entregar» en
 * una liquidación que no saca dinero, decir «saldado» cuando todavía falta, esconder al aval, o contar
 * como lista la que registró quien mira.
 */
const baja = (x: Partial<BajaHttp> = {}): BajaHttp => ({
  folio: 'BCA-2026-0001', employeeCode: 'S1', nombre: 'Sara Uno', leftOn: '2022-11-26', motivoDeLaBaja: 'Renuncia',
  estado: 'por_entregar', semanaDeLaBaja: '2022-11-19',
  prestamo: { folio: 'PCA-2026-0003', avalCodigo: 'AV', avalNombre: 'Ana Aval' },
  liquidacion: { ahorroMinor: '100000', pendienteMinor: '41280', compensadoMinor: '41280', aEntregarMinor: '58720', faltaMinor: '0' },
  bloqueo: null, ahorroRegistradoHasta: '2022-11-19', abiertaPor: 'servicios', abiertaEl: '2022-11-26T18:00:00Z',
  entregadaPor: null, entregadaEl: null, medio: null, cuentaNombre: null, referencia: null,
  canceladaPor: null, canceladaEl: null, motivoDeCancelacion: null, puedoEntregar: true, confirmadaEnElBanco: null, ...x,
});
const conDeuda = baja({
  folio: 'BCA-2026-0002', nombre: 'Saúl Dos', employeeCode: 'S2',
  liquidacion: { ahorroMinor: '10000', pendienteMinor: '41280', compensadoMinor: '10000', aEntregarMinor: '0', faltaMinor: '31280' },
});
const sinPrestamo = baja({
  folio: 'BCA-2026-0003', prestamo: null,
  liquidacion: { ahorroMinor: '35000', pendienteMinor: '0', compensadoMinor: '0', aEntregarMinor: '35000', faltaMinor: '0' },
});
const bloqueada = baja({
  folio: 'BCA-2026-0004', liquidacion: null,
  bloqueo: { motivo: 'nomina_sin_su_ultima_semana', razon: 'La nómina de su última semana todavía no llega.' },
});

describe('[CAH.1.1c] la liquidación de una baja, en palabras', () => {
  it('paga su préstamo, queda saldado y se le transfiere el resto', () => {
    expect(liquidacionEnPalabras(baja())).toBe(
      'Ahorró $1,000.00, sin intereses. De ahí se cobran $412.80 de su préstamo PCA-2026-0003, que queda saldado. '
      + 'Se le transfieren $587.20 a su cuenta de nómina.');
  });

  it('⛔ si su ahorro no alcanza NO dice «saldado», dice cuánto falta y nombra al aval con su número', () => {
    const t = liquidacionEnPalabras(conDeuda);
    expect(t).not.toContain('saldado');
    expect(t).toContain('No se le transfiere nada.');
    expect(t).toContain('Faltan $312.80: los descuenta Nóminas de su finiquito y, si no alcanza, al aval, Ana Aval (AV).');
  });

  it('sin préstamo no habla de préstamo ni de aval', () => {
    const t = liquidacionEnPalabras(sinPrestamo);
    expect(t).toBe('Ahorró $350.00, sin intereses. Se le transfieren $350.00 a su cuenta de nómina.');
  });

  it('sin liquidación dice por qué', () => {
    expect(liquidacionEnPalabras(bloqueada)).toBe('Todavía no se puede calcular: La nómina de su última semana todavía no llega.');
  });

  it('bajaEnPalabras', () => {
    expect(bajaEnPalabras(baja())).toBe('Baja del 26 de noviembre de 2022');
  });
});

describe('[CAH.1.1c] qué hace el botón y cuándo se apaga', () => {
  it('⛔ sin dinero que salga, el botón dice lo que pasa: «Registrar liquidación», y no pide cuenta', () => {
    expect([saleDinero(baja()), accionDeLaBaja(baja())]).toEqual([true, 'Entregar']);
    expect([saleDinero(conDeuda), accionDeLaBaja(conDeuda)]).toEqual([false, 'Registrar liquidación']);
    expect(saleDinero(bloqueada)).toBe(false);
    expect(aEntregar(bloqueada)).toBeNull();
    expect(aEntregar(baja())).toBe('58720');
  });

  it('⛔ la razón: bloqueo, sin liquidación, o la registró quien mira', () => {
    expect(porQueNoSeEntregaLaBaja(baja())).toBeNull();
    expect(porQueNoSeEntregaLaBaja(bloqueada)).toBe('La nómina de su última semana todavía no llega.');
    expect(porQueNoSeEntregaLaBaja(baja({ liquidacion: null }))).toBe('Todavía no se puede calcular su liquidación.');
    expect(porQueNoSeEntregaLaBaja(baja({ puedoEntregar: false }))).toBe('Tú registraste esta baja: la entrega otra persona de Tesorería.');
  });
});

describe('[CAH.1.1c] cómo quedó', () => {
  it('transferida, sin dinero y cancelada', () => {
    expect(desenlaceDeLaBaja(baja({ estado: 'entregado', medio: 'transferencia', cuentaNombre: 'BBVA 4885', referencia: 'SPEI 1' })))
      .toBe('Transferida desde BBVA 4885, referencia SPEI 1. Falta confirmarla con el estado de cuenta, en Entregar préstamos.');
    expect(desenlaceDeLaBaja(baja({ estado: 'entregado', medio: 'transferencia', cuentaNombre: 'BBVA 4885', referencia: 'SPEI 1',
      confirmadaEnElBanco: '2022-11-28' }))).toBe('Transferida desde BBVA 4885, referencia SPEI 1. Confirmada en el banco el 28 de noviembre de 2022.');
    expect(desenlaceDeLaBaja(conDeuda)).toBe('No salió dinero: su ahorro pagó su préstamo.');
    expect(desenlaceDeLaBaja(baja({ estado: 'cancelado', canceladaPor: 'tesoreria', motivoDeCancelacion: 'Se reincorporó' })))
      .toBe('Cancelada por tesoreria: Se reincorporó. No salió dinero.');
  });
});

describe('[CAH.1.1c] la tira de cifras', () => {
  const b = (porEntregar: BajaHttp[]): BandejaDeBajasHttp => ({
    hoy: '2022-11-28', ultimaSemanaConDato: '2022-11-19', porEntregar, recientes: [], cuentas: [], diasDeRecientes: 30,
  });

  it('cuenta cuántas, cuánto se transfiere y cuántas dejan deuda', () => {
    const c = cifrasDeBajas(b([baja(), conDeuda, sinPrestamo, bloqueada]));
    expect(c.map((x) => [x.label, x.value, x.tone ?? 'default'])).toEqual([
      ['Por entregar', 4, 'default'], ['Se les transfiere', '$937.20', 'default'], ['Con deuda que su ahorro no cubre', 1, 'warn'],
    ]);
    expect(c[0].sub).toBe('3 listas · 1 espera');
  });

  it('⭐ la que registró quien mira cuenta como lista (la entrega otra persona), no como «espera»', () => {
    expect(cifrasDeBajas(b([baja({ puedoEntregar: false })]))[0].sub).toBe('1 lista · 0 esperan');
  });

  it('vacía no inventa: sin bandeja no hay cifras', () => {
    expect(cifrasDeBajas(null)).toEqual([]);
    expect(cifrasDeBajas(b([])).map((x) => x.value)).toEqual([0, '$0.00', 0]);
  });
});
