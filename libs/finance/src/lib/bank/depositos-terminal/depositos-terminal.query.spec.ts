import { CAPTURISTA_SUITE } from '../../customer-ledger/cobro.armador';
import { llaveDeTerminal } from '../comisiones-kepler/comisiones-kepler.armador';
import {
  entradaDelDetector, type AplicacionLeida, type CobroLeido, type CorteLeido, type DepositoLeido, type HechosDepositosTerminal,
} from './depositos-terminal.query';

/**
 * `[CB.103.1]` `entradaDelDetector`: los hechos leídos → la entrada del detector de `[CB.102]`, **apartando lo que
 * escribió la Suite**. Pura. ⛔ Cuentas, claves, folios e importes: de MENTIRA (el repo es público).
 *
 * ⭐ Por qué importa: sin apartar lo de la Suite, el cobro que la pasada escribe hoy detendría mañana a los demás
 * depósitos de su día como «la tienda ya lo tecleó», y el saldo del corte saldría sin lo que la Suite le aplicó.
 * Cada caso de la Suite lleva al lado su CONTROL: el mismo hecho capturado por la tienda SÍ cuenta.
 */
const SUC = '05';
const dep = (id: string, importe: number, fecha = '2026-11-30', cuenta = '9001'): DepositoLeido =>
  ({ id, cuenta, terminal: '1111111', clase: 'CREDITO', fecha, importe, movimiento: null });
const apl = (doc: string, folio: string, clave: string, aplicado: number, capturista = 'CAJERA'): AplicacionLeida =>
  ({ doc, folio, clave, capturista, aplicado });
const corte = (folio: string, importe: number, aplicaciones: AplicacionLeida[], estatus = ''): CorteLeido =>
  ({ sucursal: SUC, folio, referencia: `Caja 1-${Number(folio)}`, importe, estatus, aplicaciones });
const ua5 = (folio: string, clave: string, importe: number, capturista = 'CAJERA', fecha = '2026-11-30'): CobroLeido =>
  ({ sucursal: SUC, folio, clave, importe, fecha, capturista });

/** Dos cuentas de terminal (9001, 9002) con su clave de Kepler; la de efectivo (EFEC01) NO es de terminal. */
const hechos = (p: Partial<HechosDepositosTerminal>): HechosDepositosTerminal => ({
  desde: '2026-11-15', hasta: '2026-11-30', depositos: [],
  terminales: new Map([[llaveDeTerminal('9001', '1111111'), { sucursal: SUC }]]),
  turnos: [], cortes: [], cobros: [], descargaHasta: new Map([['9001', '2026-12-05']]),
  claveDe: new Map([['9001', 'BCO9001'], ['9002', 'BCO9002']]),
  ...p,
});
const sinSuite = { folios: new Set<string>() };

describe('[CB.103.1] entradaDelDetector: lo de la Suite no es un hecho de la tienda', () => {
  it('CONTROL: lo que capturó la tienda cuenta en los tres lugares (saldo, corte con tarjeta, depósito cobrado)', () => {
    const e = entradaDelDetector(hechos({
      depositos: [dep('L1', 300)],
      cortes: [corte('0000101', 1000, [apl('U-A-5', '0000201', 'BCO9001', 300)])],
      cobros: [ua5('0000201', 'BCO9001', 300)],
    }), sinSuite);
    expect(e.cortes).toEqual([{ sucursal: SUC, folio: '0000101', referencia: 'Caja 1-101', saldo: 700, conTarjeta: true }]);
    expect([...e.cobrados]).toEqual(['L1']);
    // lo demás pasa tal cual
    expect(e.depositos.map((d) => d.id)).toEqual(['L1']);
  });

  it('el U-A-5 firmado por la Suite (kdm1.c67) se aparta: el saldo es el de antes de la Suite, el corte no queda «con tarjeta», el depósito no queda cobrado', () => {
    const e = entradaDelDetector(hechos({
      depositos: [dep('L1', 300)],
      cortes: [corte('0000101', 1000, [apl('U-A-5', '0000201', 'BCO9001', 300, CAPTURISTA_SUITE)])],
      cobros: [ua5('0000201', 'BCO9001', 300, CAPTURISTA_SUITE)],
    }), sinSuite);
    expect(e.cortes[0]).toMatchObject({ saldo: 1000, conTarjeta: false });
    expect(e.cobrados.size).toBe(0);
  });

  it('el folio que la bitácora tiene escrito se aparta aunque el capturista diga otra cosa (alguien lo reeditó en Kepler)', () => {
    const e = entradaDelDetector(hechos({
      depositos: [dep('L1', 300)],
      cortes: [corte('0000101', 1000, [apl('U-A-5', '0000201', 'BCO9001', 300, 'OTRA')])],
      cobros: [ua5('0000201', 'BCO9001', 300, 'OTRA')],
    }), { folios: new Set([`${SUC}|0000201`]) });
    expect(e.cortes[0]).toMatchObject({ saldo: 1000, conTarjeta: false });
    expect(e.cobrados.size).toBe(0);
  });

  it('NEGATIVA: el mismo folio en OTRA sucursal no es de la Suite (los folios son por sucursal)', () => {
    const e = entradaDelDetector(hechos({
      depositos: [dep('L1', 300)],
      cortes: [corte('0000101', 1000, [apl('U-A-5', '0000201', 'BCO9001', 300)])],
      cobros: [ua5('0000201', 'BCO9001', 300)],
    }), { folios: new Set(['07|0000201']) });
    expect(e.cortes[0]).toMatchObject({ saldo: 700, conTarjeta: true });
    expect([...e.cobrados]).toEqual(['L1']);
  });

  it('el efectivo de la tienda baja el saldo pero NO marca el corte con tarjeta, y su U-A-5 no cobra ningún depósito', () => {
    const e = entradaDelDetector(hechos({
      depositos: [dep('L1', 300)],
      cortes: [corte('0000101', 1000, [apl('U-A-5', '0000301', 'EFEC01', 400)])],
      cobros: [ua5('0000301', 'EFEC01', 300)],
    }), sinSuite);
    expect(e.cortes[0]).toMatchObject({ saldo: 600, conTarjeta: false });
    expect(e.cobrados.size).toBe(0);
  });

  it('sólo un U-A-5 puede ser de la Suite: otro documento con capturista SUITE baja el saldo y no marca tarjeta', () => {
    const e = entradaDelDetector(hechos({
      cortes: [corte('0000101', 1000, [apl('U-A-7', '0000401', 'BCO9001', 250, CAPTURISTA_SUITE)])],
    }), sinSuite);
    expect(e.cortes[0]).toMatchObject({ saldo: 750, conTarjeta: false });
  });

  it('un corte cancelado (estatus C) no entra; la Suite y la tienda en el mismo corte se separan al centavo', () => {
    const e = entradaDelDetector(hechos({
      cortes: [
        corte('0000101', 1000.1, [apl('U-A-5', '0000201', 'BCO9001', 300.05, CAPTURISTA_SUITE), apl('U-A-5', '0000202', 'EFEC01', 200.02)]),
        corte('0000102', 500, [], 'C'),
      ],
    }), sinSuite);
    expect(e.cortes).toEqual([{ sucursal: SUC, folio: '0000101', referencia: 'Caja 1-101', saldo: 800.08, conTarjeta: false }]);
  });

  it('el cobro de la tienda se lleva a la etiqueta de su cuenta (clave → account_label) para el candado', () => {
    const e = entradaDelDetector(hechos({
      depositos: [dep('L1', 300, '2026-11-30', '9002'), dep('L2', 300, '2026-11-30', '9001')],
      cobros: [ua5('0000201', 'BCO9002', 300)],
    }), sinSuite);
    expect([...e.cobrados]).toEqual(['L1']);
  });
});
