import { describe, expect, it } from 'vitest';
import type { BandejaDeEntregaHttp, PrestamoEntregadoHttp, PrestamoHttp } from '@megadulces/contracts';
import {
  cifrasDeEntrega, cuentaPropuesta, faltaEnLaReferencia, ligaEnPalabras, normalizarReferencia, porQueNoSeEntrega, sinConfirmarEnOrden,
} from './caja-de-ahorro-entregar-formato';

/** `[CAH.1.4b]` Lo que la pantalla de entrega calcula sin red. Fechas sacadas a mano. */
const AHORA = new Date('2027-02-04T17:00:00Z');
const prestamo = (x: Partial<PrestamoHttp> = {}): PrestamoHttp => ({
  folio: 'PCA-2027-0001', estado: 'autorizado', employeeCode: 'E1', nombre: 'Ana Pérez', condicion: 'socio',
  avalCode: 'A1', avalNombre: 'Beto Ruiz', semanas: 10, tasaDelPlazoPct: '4', importeMinor: '500000', interesMinor: '20000',
  cargoMinor: '0', totalMinor: '520000', abonoMinor: '52000', abonosConCentavo: 0,
  primerAbono: '2027-02-13', ultimoAbono: '2027-04-17', pedidoEl: '2027-02-03T18:00:00Z', pedidoPorMi: false, autorizadoPorMi: false,
  motivoDeCancelacion: null, pedidoPor: 'tesoreria', autorizadoEl: '2027-02-03T19:00:00Z',
  autorizacionVence: '2027-02-10T19:00:00Z', autorizadoPor: 'finanzas', ...x,
});
const entregado = (x: Partial<PrestamoEntregadoHttp> = {}): PrestamoEntregadoHttp => ({
  ...prestamo({ estado: 'entregado' }), entregadoEl: '2027-02-04T17:00:00Z', entregadoPor: 'tesoreria2', medio: 'transferencia',
  cuentaId: 'c1', cuentaNombre: 'BBVA 4885', referencia: 'SPEI 123', liga: 'esperando_estado_de_cuenta',
  ventana: { desde: '2027-02-03', hasta: '2027-02-09' }, estadoDeCuentaHasta: '2027-02-02', movimiento: null,
  ligadoPor: null, ligadoEl: null, candidatos: [], ...x,
});
const mov = { movimientoId: 'm1', fecha: '2027-02-04', concepto: 'SPEI ENVIADO', centavos: '500000' };

describe('la referencia', () => {
  it('se normaliza como en el servidor', () => {
    expect(normalizarReferencia('  spei   12ab ')).toBe('SPEI 12AB');
  });
  it('dice qué le falta: corta, larga o nada', () => {
    expect(faltaEnLaReferencia(' abc ')).toBe('Escribe la referencia que dio el banco al transferir.');
    expect(faltaEnLaReferencia('abcd')).toBeNull();
    expect(faltaEnLaReferencia('x'.repeat(40))).toBeNull();
    expect(faltaEnLaReferencia('x'.repeat(41))).toContain('Tiene 41 caracteres');
  });
});

describe('porQueNoSeEntrega', () => {
  it('se puede entregar si vale la autorización y no la pidió ni autorizó quien mira', () => {
    expect(porQueNoSeEntrega(prestamo(), AHORA)).toBeNull();
  });
  it('vencida, o sin fecha de vencimiento, no', () => {
    expect(porQueNoSeEntrega(prestamo(), new Date('2027-02-10T19:00:00.001Z'))).toContain('ya venció');
    expect(porQueNoSeEntrega(prestamo({ autorizacionVence: null }), AHORA)).toContain('ya venció');
  });
  it('quien pidió o autorizó no entrega', () => {
    expect(porQueNoSeEntrega(prestamo({ pedidoPorMi: true }), AHORA)).toBe('Lo pediste tú: lo entrega otra persona.');
    expect(porQueNoSeEntrega(prestamo({ autorizadoPorMi: true }), AHORA)).toBe('Lo autorizaste tú: lo entrega otra persona.');
  });
});

describe('ligaEnPalabras', () => {
  it('ligada dice con qué movimiento', () => {
    expect(ligaEnPalabras(entregado({ liga: 'ligada', movimiento: mov }))).toEqual({ texto: 'Confirmada con el movimiento del 4 de febrero de 2027.', tono: 'ok' });
  });
  it('por ligar con uno pide confirmarla; con varios, escoger', () => {
    expect(ligaEnPalabras(entregado({ liga: 'por_ligar', candidatos: [mov] })).tono).toBe('accion');
    expect(ligaEnPalabras(entregado({ liga: 'por_ligar', candidatos: [mov, { ...mov, movimientoId: 'm2' }] })).texto)
      .toBe('Hay 2 movimientos que pueden ser: escoge el que es.');
  });
  it('esperando dice hasta dónde llega el estado de cuenta y hasta cuándo puede aparecer', () => {
    expect(ligaEnPalabras(entregado()).texto)
      .toBe('El estado de cuenta llega al 2 de febrero de 2027; la transferencia puede aparecer hasta el 9 de febrero de 2027.');
    expect(ligaEnPalabras(entregado({ estadoDeCuentaHasta: null })).texto).toContain('no tiene estado de cuenta cargado');
  });
  it('⛔ no aparece es una alarma, con el importe y las fechas donde se buscó', () => {
    const r = ligaEnPalabras(entregado({ liga: 'no_aparece', estadoDeCuentaHasta: '2027-02-12' }));
    expect(r.tono).toBe('alarma');
    expect(r.texto).toBe('No aparece: el estado de cuenta ya llega al 12 de febrero de 2027 y no hay una salida de $5,000.00 '
      + 'de esa cuenta entre el 3 de febrero de 2027 y el 9 de febrero de 2027. Revísalo con el banco.');
  });
});

describe('sinConfirmarEnOrden', () => {
  it('primero lo que no aparece, luego lo que se puede confirmar, luego lo que espera; y dentro, la más vieja', () => {
    const l = [
      entregado({ folio: 'esp', liga: 'esperando_estado_de_cuenta' }),
      entregado({ folio: 'por', liga: 'por_ligar' }),
      entregado({ folio: 'no2', liga: 'no_aparece', entregadoEl: '2027-02-05T10:00:00Z' }),
      entregado({ folio: 'no1', liga: 'no_aparece', entregadoEl: '2027-02-01T10:00:00Z' }),
    ];
    expect(sinConfirmarEnOrden(l).map((e) => e.folio)).toEqual(['no1', 'no2', 'por', 'esp']);
  });
});

describe('cifrasDeEntrega', () => {
  const bandeja = (x: Partial<BandejaDeEntregaHttp> = {}): BandejaDeEntregaHttp => ({
    hoy: '2027-02-04', porEntregar: [], vencidos: [], sinConfirmar: [], confirmados: [], diasDeRecientes: 30, cuentas: [], diasParaHallar: 5,
    liquidacionesSinConfirmar: [], liquidacionesConfirmadas: [], ...x,
  });
  it('sin bandeja, nada', () => {
    expect(cifrasDeEntrega(null)).toEqual([]);
  });
  it('dice cuándo vence el primero, en hora de México', () => {
    const [por] = cifrasDeEntrega(bandeja({ porEntregar: [prestamo({ autorizacionVence: '2027-02-11T05:30:00Z' })] }));
    // 05:30 UTC del 11 es el 10 en México: el día no se corta en UTC.
    expect([por.value, por.sub]).toEqual([1, 'el primero vence el 10 feb 2027, 23:30']);
  });
  it('⛔ si algo no aparece en el banco, la cifra va en rojo y lo dice', () => {
    const [, sin] = cifrasDeEntrega(bandeja({ sinConfirmar: [entregado({ liga: 'no_aparece' }), entregado({ liga: 'por_ligar' })] }));
    expect([sin.value, sin.tone, sin.sub]).toEqual([2, 'bad', '1 no aparece en el estado de cuenta']);
  });
  it('lo que se puede confirmar va en ámbar; lo que espera, normal', () => {
    expect(cifrasDeEntrega(bandeja({ sinConfirmar: [entregado({ liga: 'por_ligar' })] }))[1].tone).toBe('warn');
    expect(cifrasDeEntrega(bandeja({ sinConfirmar: [entregado()] }))[1]).toMatchObject({ tone: 'default', sub: 'esperando el estado de cuenta' });
  });
  it('los vencidos piden marcarse', () => {
    const [, , v] = cifrasDeEntrega(bandeja({ vencidos: [prestamo()] }));
    expect([v.value, v.tone, v.sub]).toEqual([1, 'warn', 'marcarlos libera el fondo']);
  });
});

describe('cuentaPropuesta', () => {
  const cuentas = [{ id: 'a', nombre: 'A', estadoDeCuentaHasta: null }, { id: 'b', nombre: 'B', estadoDeCuentaHasta: null }];
  it('con una sola cuenta, ésa; con varias, la última que se usó si sigue activa; si no, ninguna', () => {
    expect(cuentaPropuesta([cuentas[0]], null)).toBe('a');
    expect(cuentaPropuesta(cuentas, 'b')).toBe('b');
    expect(cuentaPropuesta(cuentas, 'z')).toBeNull();
    expect(cuentaPropuesta(cuentas, null)).toBeNull();
  });
});
