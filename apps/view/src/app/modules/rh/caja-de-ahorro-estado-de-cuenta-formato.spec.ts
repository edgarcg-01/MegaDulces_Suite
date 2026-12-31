import type { EstadoDeCuentaHttp, PrestamoDelEstadoDeCuentaHttp } from '@megadulces/contracts';
import {
  avalEnPalabras, diaDe, prestamoEnPalabras, renglonDelEstadoDeCuenta, resumenDelAhorro,
} from './caja-de-ahorro-estado-de-cuenta-formato';

/** `[CAH.1.6]` Lo que el estado de cuenta le dice a quien ahorra. */
const estado = (x: Partial<EstadoDeCuentaHttp> = {}): EstadoDeCuentaHttp => ({
  hoy: '2026-12-29', employeeCode: 'A1', nombre: 'Ana', socio: { numero: 12, desde: '2026-01-03', bajaEl: null, cuotaMinor: '25000' },
  ahorradoMinor: '1250000', registradoHasta: '2026-12-19', reciboHasta: '2026-12-19', movimientos: [], prestamos: [], avalDe: [], ...x,
});
const prestamo = (x: Partial<PrestamoDelEstadoDeCuentaHttp> = {}): PrestamoDelEstadoDeCuentaHttp => ({
  folio: 'PCA-2026-0007', estado: 'pagando', prestadoMinor: '400000', totalMinor: '412800', pagadoMinor: '103200', faltaMinor: '309600',
  semanas: 4, abonoMinor: '103200', abonosRestantes: 3, proximoAbono: { sabado: '2026-12-26', importeMinor: '103200' }, atrasoMinor: '0',
  aval: { codigo: 'B2', nombre: 'Beto' }, entregadoEl: '2026-12-05T18:00:00.000Z', saldadoEl: null, ...x,
});

describe('[CAH.1.6] la cabeza del estado de cuenta', () => {
  it('cuánto lleva, hasta qué semana, y su número de socio con su cuota', () => {
    const r = resumenDelAhorro(estado());
    expect(r).toEqual({
      ahorrado: '$12,500.00', hasta: 'Registrado hasta la semana del 19 al 25 de diciembre', pendiente: null,
      socio: 'Socio 12 desde el 3 de enero de 2026 · ahorra $250.00 por semana',
    });
  });
  it('⛔ si la nómina ya trae una semana que no se ha registrado, lo dice', () => {
    expect(resumenDelAhorro(estado({ reciboHasta: '2026-12-26' })).pendiente)
      .toBe('La nómina de la semana del 26 de diciembre de 2026 al 1 de enero de 2027 ya se pagó, pero su ahorro todavía no se registra aquí.');
    expect(resumenDelAhorro(estado({ registradoHasta: null })).hasta).toBe('Todavía no hay semanas registradas');
  });
  it('dado de baja: lo dice en vez de la cuota; sin inscripción, también', () => {
    expect(resumenDelAhorro(estado({ socio: { numero: 3, desde: '2026-01-03', bajaEl: '2026-11-28', cuotaMinor: null } })).socio)
      .toBe('Socio 3 desde el 3 de enero de 2026 · dado de baja el 28 de noviembre de 2026');
    expect(resumenDelAhorro(estado({ socio: null })).socio).toBe('No está inscrito en la caja de ahorro');
  });
});

describe('[CAH.1.6] sus movimientos', () => {
  const m = { semana: '2026-12-19', folio: null, registradoEl: '2026-12-22', centavos: '25000', acumuladoMinor: '1250000', corregido: false, motivo: null };
  it('una semana: qué, cuándo, cuánto y cómo quedó', () => {
    expect(renglonDelEstadoDeCuenta({ ...m, tipo: 'ahorro' })).toMatchObject({
      que: 'Ahorro de la semana', cuando: 'Del 19 al 25 de diciembre', importe: '$250.00', queda: '$12,500.00', nota: null, resta: false,
    });
  });
  it('⛔ una semana corregida se marca, y la corrección dice por qué y resta', () => {
    expect(renglonDelEstadoDeCuenta({ ...m, tipo: 'ahorro', corregido: true })).toMatchObject({ corregido: true, nota: 'Se corrigió después' });
    expect(renglonDelEstadoDeCuenta({ ...m, tipo: 'correccion', centavos: '-25000', motivo: 'se capturó dos veces' }))
      .toMatchObject({ que: 'Corrección', nota: 'Se corrigió: se capturó dos veces', resta: true, importe: '-$250.00' });
  });
  it('el cierre del año, por su día y su folio', () => {
    expect(renglonDelEstadoDeCuenta({ ...m, tipo: 'reparto', semana: null, folio: 'CCA-2026-0001', centavos: '4844' }))
      .toMatchObject({ que: 'Su parte del rendimiento del año', cuando: '22 de diciembre de 2026', nota: 'Folio CCA-2026-0001' });
  });
});

describe('[CAH.1.6] sus préstamos', () => {
  it('pagando: lo que le falta primero, lo pagado, el total, el siguiente descuento y su aval', () => {
    const p = prestamoEnPalabras(prestamo());
    expect(p.estado).toBe('Pagando · te lo entregaron el 5 de diciembre de 2026');
    expect(p.cifras.map((c) => c.etiqueta)).toEqual(['Te falta pagar', 'Llevas pagado', 'Te prestaron', 'Pagas en total', 'Siguiente descuento', 'Tu aval']);
    expect(p.cifras[0].valor).toBe('$3,096.00');
    expect(p.cifras[4].valor).toBe('$1,032.00, del 26 de diciembre de 2026 al 1 de enero de 2027');
    expect([p.aviso, p.avisoGrave]).toEqual([null, false]);
  });
  it('⛔ atrasado: lo dice, y que lo no descontado se le descuenta a su aval', () => {
    const p = prestamoEnPalabras(prestamo({ atrasoMinor: '103200' }));
    expect(p.aviso).toBe('Vas atrasado $1,032.00: lo que no se te descuente se le descuenta a tu aval.');
    expect(p.avisoGrave).toBe(true);
  });
  it('⛔ por autorizar: ni «pagado» ni «falta», y que no se le descuenta nada todavía', () => {
    const p = prestamoEnPalabras(prestamo({ estado: 'por_autorizar', pagadoMinor: null, faltaMinor: null, atrasoMinor: null, proximoAbono: null, entregadoEl: null }));
    expect(p.estado).toBe('Espera autorización');
    expect(p.cifras.map((c) => c.etiqueta)).toEqual(['Te prestaron', 'Pagas en total', 'Tu aval']);
    expect(p.aviso).toContain('no se te descuenta nada');
  });
  it('pagado: con su día', () => {
    expect(prestamoEnPalabras(prestamo({ estado: 'saldado', saldadoEl: '2026-12-20T06:30:00.000Z' })).estado).toBe('Pagado el 20 de diciembre de 2026');
  });
});

describe('[CAH.1.6] de quién es aval', () => {
  it('de quién, cuánto le falta y, si va atrasado, que se le descontaría a quien lee', () => {
    const a = { folio: 'PCA-1', deudorCodigo: 'C3', deudorNombre: 'Carla', totalMinor: '412800', faltaMinor: '309600', atrasoMinor: '0' };
    expect(avalEnPalabras(a)).toEqual({ texto: 'Eres aval de Carla (C3), préstamo PCA-1: le faltan $3,096.00 de $4,128.00.', aviso: null });
    expect(avalEnPalabras({ ...a, atrasoMinor: '103200' }).aviso).toBe('Va atrasado $1,032.00. Si no lo paga, se te descuenta a ti.');
  });
});

describe('[CAH.1.6] el día de una fecha del servidor', () => {
  it('se lee en hora de México (las 00:30 UTC del 6 todavía son el 5)', () => {
    expect(diaDe('2026-12-06T00:30:00.000Z')).toBe('5 de diciembre de 2026');
    expect(diaDe(null)).toBe('—');
    expect(diaDe('basura')).toBe('—');
  });
});
