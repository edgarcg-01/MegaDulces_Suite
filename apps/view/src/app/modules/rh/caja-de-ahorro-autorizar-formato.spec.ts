import { describe, expect, it } from 'vitest';
import type { BandejaDePrestamosHttp, FondoParaPrestarHttp, PrestamoHttp } from '@megadulces/contracts';
import {
  cifrasDeLaBandeja, esperaEnPalabras, fondoEnUnaFrase, porQueNoSeAutoriza, sumaDeImportes, venceEnPalabras,
} from './caja-de-ahorro-autorizar-formato';

/** `[CAH.1.4a]` Lo que la bandeja de autorizar calcula sin red. Cifras sacadas a mano. */
const FONDO: FondoParaPrestarHttp = { ahorradoMinor: '300000', abonadoMinor: '2000', prestadoMinor: '200000', disponibleMinor: '102000', desde: null };
const prestamo = (x: Partial<PrestamoHttp> = {}): PrestamoHttp => ({
  folio: 'PCA-2027-0007', estado: 'por_autorizar', employeeCode: 'D1', nombre: 'Daniela Pérez', condicion: 'socio',
  avalCode: 'A1', avalNombre: 'Alberto Ruiz', semanas: 10, tasaDelPlazoPct: '4.0000', importeMinor: '100000',
  interesMinor: '4000', cargoMinor: '0', totalMinor: '104000', abonoMinor: '10400', abonosConCentavo: 0,
  primerAbono: '2027-02-13', ultimoAbono: '2027-04-17', pedidoEl: '2027-02-03T18:00:00Z', pedidoPorMi: false, autorizadoPorMi: false,
  motivoDeCancelacion: null, pedidoPor: 'tesoreria', autorizadoEl: null, autorizacionVence: null, autorizadoPor: null, ...x,
});
const HOY = '2027-02-05';

describe('porQueNoSeAutoriza', () => {
  it('se puede: lo pidió otra persona, el abono no ha pasado y cabe', () => {
    expect(porQueNoSeAutoriza(prestamo(), FONDO, HOY)).toBeNull();
  });
  it('cabe exactamente lo que hay, y un centavo más no', () => {
    expect(porQueNoSeAutoriza(prestamo({ importeMinor: '102000' }), FONDO, HOY)).toBeNull();
    expect(porQueNoSeAutoriza(prestamo({ importeMinor: '102001' }), FONDO, HOY)).toBe('No cabe en el fondo: hay $1,020.00.');
  });
  it('con el fondo en cero no dice «hay $0.00»', () => {
    expect(porQueNoSeAutoriza(prestamo(), { ...FONDO, disponibleMinor: '0' }, HOY)).toBe('No cabe: el fondo no tiene dinero disponible.');
  });
  it('quien pidió no autoriza, aunque quepa', () => {
    expect(porQueNoSeAutoriza(prestamo({ pedidoPorMi: true }), FONDO, HOY)).toBe('Lo pediste tú: lo autoriza otra persona.');
  });
  it('el primer abono de hoy ya cuenta como pasado', () => {
    expect(porQueNoSeAutoriza(prestamo({ primerAbono: HOY }), FONDO, HOY)).toMatch(/^El primer abono ya pasó/);
    expect(porQueNoSeAutoriza(prestamo({ primerAbono: '2027-02-06' }), FONDO, HOY)).toBeNull();
  });
  it('un importe ilegible no se autoriza a ciegas', () => {
    expect(porQueNoSeAutoriza(prestamo({ importeMinor: 'x' }), FONDO, HOY)).toMatch(/^No se pudo leer/);
  });
});

describe('fondoEnUnaFrase', () => {
  it('dice las tres partes y de dónde sale', () => {
    expect(fondoEnUnaFrase(FONDO)).toBe('Ahorrado $3,000.00, más lo abonado a préstamos $20.00, menos lo prestado o autorizado ' +
      '$2,000.00. Sale del libro de la Suite, no del estado de cuenta del banco.');
  });
  it('con inicio de ciclo, dice desde cuándo cuenta lo abonado', () => {
    expect(fondoEnUnaFrase({ ...FONDO, desde: '2026-12-12' })).toContain('abonado a préstamos desde el 12 de diciembre de 2026 $20.00');
  });
});

describe('esperaEnPalabras', () => {
  it('cuenta días de México, no de Greenwich', () => {
    // 2027-02-05 02:30 UTC es todavía el 4 en México.
    expect(esperaEnPalabras('2027-02-05T02:30:00Z', HOY)).toBe('ayer');
    expect(esperaEnPalabras('2027-02-05T18:00:00Z', HOY)).toBe('hoy');
    expect(esperaEnPalabras('2027-02-02T18:00:00Z', HOY)).toBe('hace 3 días');
    expect(esperaEnPalabras('', HOY)).toBe('—');
  });
});

describe('venceEnPalabras', () => {
  it('antes y después del vencimiento', () => {
    const ahora = new Date('2027-02-05T18:00:00Z');
    expect(venceEnPalabras('2027-02-10T18:00:00Z', ahora)).toMatch(/^Vence el 10 feb 2027, 12:00$/);
    expect(venceEnPalabras('2027-02-05T17:00:00Z', ahora)).toMatch(/^Venció el /);
    expect(venceEnPalabras(null, ahora)).toBe('—');
  });
});

describe('sumaDeImportes', () => {
  it('suma en centavos y cuenta aparte lo ilegible', () => {
    expect(sumaDeImportes([prestamo(), prestamo({ importeMinor: '250050' }), prestamo({ importeMinor: '?' })]))
      .toEqual({ minor: '350050', ilegibles: 1 });
  });
});

describe('cifrasDeLaBandeja', () => {
  const b = (x: Partial<BandejaDePrestamosHttp> = {}): BandejaDePrestamosHttp =>
    ({ hoy: HOY, fondo: FONDO, porAutorizar: [prestamo({ pedidoEl: '2027-02-02T18:00:00Z' }), prestamo()], autorizados: [], vigenciaDias: 7, ...x });
  it('cuántos esperan y desde cuándo el más viejo, y cuánto hay', () => {
    expect(cifrasDeLaBandeja(b())).toEqual([
      { label: 'Por autorizar', value: 2, format: 'number', sub: 'el más viejo, pedido hace 3 días' },
      { label: 'Autorizados sin entregar', value: 0, format: 'number', sub: 'valen 7 días' },
      { label: 'Hay para prestar', value: '$1,020.00', tone: 'default', sub: 'según el libro de la Suite' },
    ]);
  });
  it('vacía dice «nada pendiente», y el fondo en cero se pinta en rojo', () => {
    const c = cifrasDeLaBandeja(b({ porAutorizar: [], fondo: { ...FONDO, disponibleMinor: '0' } }));
    expect(c[0].sub).toBe('nada pendiente');
    expect(c[2].tone).toBe('bad');
  });
  it('sin datos, nada', () => {
    expect(cifrasDeLaBandeja(null)).toEqual([]);
  });
});
