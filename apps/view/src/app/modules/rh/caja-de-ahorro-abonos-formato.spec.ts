import { describe, expect, it } from 'vitest';
import type { BandejaDeAbonosHttp, PrestamoEnCobroHttp, SemanaDeAbonoHttp } from '@megadulces/contracts';
import {
  cifrasDeAbonos, cobroEnPalabras, hastaDondeLlegaElRecibo, semanaEnPalabras, semanaMas, sumaDe, sumaDeDescuentos,
} from './caja-de-ahorro-abonos-formato';

/** `[CAH.1.4d]` Lo que la pantalla de cobro calcula sin red. Fechas e importes sacados a mano. */
const enCobro = (x: Partial<PrestamoEnCobroHttp> = {}): PrestamoEnCobroHttp => ({
  folio: 'PCA-2027-0001', estado: 'entregado', employeeCode: 'E1', nombre: 'Ana Pérez', condicion: 'socio',
  avalCode: 'A1', avalNombre: 'Beto Ruiz', semanas: 4, tasaDelPlazoPct: '3.2', importeMinor: '40000', interesMinor: '1280',
  cargoMinor: '0', totalMinor: '41280', abonoMinor: '10320', abonosConCentavo: 0,
  primerAbono: '2027-01-02', ultimoAbono: '2027-01-23', pedidoEl: '2026-12-28T18:00:00Z', pedidoPorMi: false, autorizadoPorMi: false,
  motivoDeCancelacion: null, pedidoPor: 'tesoreria', autorizadoEl: '2026-12-28T19:00:00Z', autorizacionVence: null, autorizadoPor: 'finanzas',
  entregadoEl: '2026-12-29T17:00:00Z', abonadoMinor: '10320', pendienteMinor: '30960', sobrepagoMinor: '0', esperadoMinor: '10320',
  atrasoMinor: '0', abonosRestantes: 3, saldadoEnLaSemana: null,
  proximoAbono: { n: 2, sabado: '2027-01-09', importeMinor: '10320' },
  cobroPorSemana: [], antesDelPrimerAbono: [], semanasConConflicto: 0, saldadoEl: null, saldadoPor: null, semanaSaldada: null, ...x,
});
const semana = (x: Partial<SemanaDeAbonoHttp>): SemanaDeAbonoHttp =>
  ({ sabado: '2027-01-02', n: 1, esperadoMinor: '10320', cobradoMinor: '10320', senal: 'completo', conflicto: null, ...x });
const bandeja = (x: Partial<BandejaDeAbonosHttp> = {}): BandejaDeAbonosHttp => ({
  hoy: '2027-01-11', semana: '2027-01-16', ultimaSemanaConDato: '2027-01-09', datoRecibidoEl: '2027-01-11 10:00:00',
  descuentos: [
    { folio: 'PCA-2027-0001', employeeCode: 'E1', nombre: 'Ana Pérez', n: 3, de: 4, importeMinor: '10320' },
    { folio: 'PCA-2027-0002', employeeCode: 'E2', nombre: 'Beto Ruiz', n: 2, de: 10, importeMinor: '5401' },
  ],
  enCobro: [], saldados: [], diasDeRecientes: 30, ...x,
});

describe('las semanas vecinas', () => {
  it('se cuentan de siete en siete días, cruzando mes y año', () => {
    expect(semanaMas('2027-01-02', -1)).toBe('2026-12-26');
    expect(semanaMas('2027-01-30', 1)).toBe('2027-02-06');
    expect(semanaMas('2027-01-02', 0)).toBe('2027-01-02');
  });
});

describe('en qué va un préstamo', () => {
  it('lo que el recibo ya cubrió se puede saldar, y dice con qué semana', () => {
    expect(cobroEnPalabras(enCobro({ saldadoEnLaSemana: '2027-01-23', pendienteMinor: '0' }))).toEqual({
      texto: 'El recibo de la semana del 23 de enero de 2027 completó el total.', tono: 'saldar', puedeSaldar: true,
    });
  });
  it('lo cobrado de más se dice en la misma frase, con qué hacer', () => {
    expect(cobroEnPalabras(enCobro({ saldadoEnLaSemana: '2027-01-23', pendienteMinor: '0', sobrepagoMinor: '10320' })).texto)
      .toBe('El recibo de la semana del 23 de enero de 2027 completó el total. Cobró $103.20 de más: avisa a Nóminas que deje de descontar.');
  });
  it('una semana con dos importes se dice antes que el atraso', () => {
    expect(cobroEnPalabras(enCobro({ semanasConConflicto: 1, atrasoMinor: '10320' })).tono).toBe('conflicto');
    expect(cobroEnPalabras(enCobro({ semanasConConflicto: 2 })).texto).toBe('2 semanas del recibo traen dos importes distintos: no se cuenta hasta que Nóminas lo aclare.');
  });
  it('lo que el recibo dejó de cobrar se dice en pesos', () => {
    expect(cobroEnPalabras(enCobro({ atrasoMinor: '25960' }))).toEqual({
      texto: 'El recibo dejó de cobrar $259.60 de lo que el calendario esperaba. Revísalo con Nóminas.', tono: 'atraso', puedeSaldar: false,
    });
  });
  it('al corriente dice el abono que sigue', () => {
    expect(cobroEnPalabras(enCobro()).texto).toBe('Al corriente. Sigue el abono 2 de 4, la semana del 9 de enero de 2027.');
    expect(cobroEnPalabras(enCobro({ proximoAbono: null })).texto).toBe('Al corriente.');
  });
});

describe('cada semana del recibo', () => {
  it('dice qué cobró contra lo que esperaba el calendario', () => {
    expect(semanaEnPalabras(semana({}))).toBe('Cobrado completo');
    expect(semanaEnPalabras(semana({ cobradoMinor: '0', senal: 'no_cobrado' }))).toBe('El recibo no lo cobró');
    expect(semanaEnPalabras(semana({ cobradoMinor: '5000', senal: 'de_menos' }))).toBe('Cobró $50.00 de $103.20');
    expect(semanaEnPalabras(semana({ cobradoMinor: '20000', senal: 'de_mas' }))).toBe('Cobró $200.00, más de los $103.20 del calendario');
    expect(semanaEnPalabras(semana({ n: null, esperadoMinor: '0', cobradoMinor: '8000', senal: 'fuera_de_calendario' }))).toBe('Cobró $80.00 en una semana sin abono');
    expect(semanaEnPalabras(semana({ cobradoMinor: null, senal: 'sin_dato' }))).toBe('El recibo todavía no llega');
    expect(semanaEnPalabras(semana({ cobradoMinor: null, senal: 'conflicto', conflicto: '103.20 y 50.00' }))).toBe('El recibo trae dos importes: 103.20 y 50.00');
  });
});

describe('las sumas', () => {
  it('se hacen en centavos, sin pasar por number', () => {
    expect(sumaDeDescuentos(bandeja().descuentos)).toBe('15721');
    expect(sumaDe([enCobro(), enCobro({ atrasoMinor: '25960' })], 'atrasoMinor')).toBe('25960');
    expect(sumaDe([enCobro({ totalMinor: '9007199254740993' }), enCobro({ totalMinor: '1' })], 'totalMinor')).toBe('9007199254740994');
  });
});

describe('la tira de cifras', () => {
  it('cuenta con el mismo criterio que la frase de cada fila: el conflicto no es atraso', () => {
    const b = bandeja({ enCobro: [
      enCobro({ saldadoEnLaSemana: '2027-01-09', atrasoMinor: '0', sobrepagoMinor: '500' }),
      enCobro({ folio: 'B', atrasoMinor: '10320' }),
      enCobro({ folio: 'C', atrasoMinor: '5000' }),
      enCobro({ folio: 'E', atrasoMinor: '10320', semanasConConflicto: 1 }),
      enCobro({ folio: 'D' }),
    ], saldados: [enCobro({ folio: 'S', estado: 'saldado', sobrepagoMinor: '10320' })] });
    expect(cifrasDeAbonos(b).map((c) => [c.label, c.value, c.sub, c.tone ?? 'default'])).toEqual([
      ['Se pueden dar por saldados', 1, 'el recibo ya cubrió su total', 'default'],
      ['Atrasados', 2, '$153.20 sin cobrar', 'bad'],
      ['Por aclarar con Nóminas', 1, 'el recibo trae dos importes', 'warn'],
      ['Cobrado de más', 2, '$108.20 cobrados de más', 'warn'],
    ]);
  });
  it('sin nada que hacer, lo dice y no pinta alarmas; y no depende de la semana que se mira', () => {
    expect(cifrasDeAbonos(bandeja({ descuentos: [] })).map((c) => [c.value, c.sub, c.tone ?? 'default'])).toEqual([
      [0, 'ninguno todavía', 'default'], [0, 'todos al corriente', 'default'], [0, 'ninguno', 'default'], [0, 'ninguno', 'default'],
    ]);
    expect(cifrasDeAbonos(bandeja({ semana: '2027-02-27' }))).toEqual(cifrasDeAbonos(bandeja()));
    expect(cifrasDeAbonos(null)).toEqual([]);
  });
});

describe('hasta dónde llega el recibo', () => {
  it('lo dice con su semana, o que no ha llegado ninguno', () => {
    expect(hastaDondeLlegaElRecibo(bandeja())).toBe('El recibo de nómina llega hasta la semana del 9 de enero de 2027.');
    expect(hastaDondeLlegaElRecibo(bandeja({ ultimaSemanaConDato: null }))).toBe('Todavía no llega ningún recibo de nómina con caja de ahorro.');
  });
});
