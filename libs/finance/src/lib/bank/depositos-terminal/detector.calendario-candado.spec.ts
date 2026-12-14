import { llaveDeTerminal } from '../comisiones-kepler/comisiones-kepler.armador';
import { entradaDelDetector, type HechosDepositosTerminal } from './depositos-terminal.query';
import {
  depositosConDiaProbado, diaDeDeposito, referenciaDeCorte,
  type CalendarioBancario, type CorteKepler, type DepositoTerminal, type EntradaDepositosTerminal, type TurnoArqueo,
} from './detector';

/**
 * `[CB.102.4]` El candado de la regla de calendario: la terminal tuvo que depositar el día anterior. Sin ese depósito,
 * el de hoy junta más de un día de venta (medido en la 06: el miércoles sin depósito el martes traía el lunes). Pura.
 * ⛔ Cuentas, terminales e importes: de MENTIRA (el repo es público). Noviembre de 2026; el 16 es feriado bancario.
 */
const terminales = new Map([[llaveDeTerminal('9001', '1111111'), { sucursal: '01' }]]);
let n = 0;
const dep = (fecha: string, importe: number, clase = 'CREDITO', terminal = '1111111'): DepositoTerminal =>
  ({ id: `k${String(++n).padStart(3, '0')}`, cuenta: '9001', terminal, clase, fecha, importe });
const turno = (dia: string, caja: number, folio: number, tarjeta: number): TurnoArqueo =>
  ({ sucursal: '01', dia, caja: String(caja), folio: String(folio), tarjeta, cerrado: true });
const corte = (caja: number, folio: number, saldo: number): CorteKepler =>
  ({ sucursal: '01', folio: `F${caja}-${folio}`, referencia: referenciaDeCorte(caja, folio), saldo, conTarjeta: false });
const CAL: CalendarioBancario = { desde: '2026-10-11', hasta: '2026-12-31', inhabiles: new Set(['2026-11-16']), fuente: 'prueba' };
const entrada = (depositos: DepositoTerminal[], dias: Iterable<DepositoTerminal>): EntradaDepositosTerminal => ({
  depositos, terminales, cobrados: new Set(), descargaHasta: new Map([['9001', '2026-11-30']]),
  // Miércoles 11: el POS dice 1,000 de tarjeta del martes 10; el banco abonó 950 + 70. Ninguna combinación iguala.
  turnos: [turno('2026-11-10', 1, 50, 600), turno('2026-11-10', 2, 51, 400)],
  cortes: [corte(1, 50, 3000), corte(2, 51, 2000)],
  calendario: { bancario: CAL, sucursales: new Set(['01']), diasConDeposito: new Set([...dias].map((d) => diaDeDeposito(d.cuenta, d.terminal, d.fecha))) },
});

describe('[CB.102.4] el calendario exige que la terminal haya depositado el día anterior', () => {
  const a = dep('2026-11-11', 950), b = dep('2026-11-11', 70, 'DEBITO');

  it('CONTROL: la terminal depositó el martes → el miércoles es del martes, por calendario', () => {
    const martes = dep('2026-11-10', 500);
    const r = depositosConDiaProbado(entrada([a, b], [a, b, martes]));
    expect(r.cobros.map((c) => [c.deposito.id, c.diaVenta, c.prueba])).toEqual([[a.id, '2026-11-10', 'calendario'], [b.id, '2026-11-10', 'calendario']]);
  });

  it('⛔ NEGATIVO: sin depósito el martes, el miércoles puede traer el lunes → no se decide por calendario', () => {
    const r = depositosConDiaProbado(entrada([a, b], [a, b]));
    expect(r.cobros).toEqual([]);
    expect(r.detenidos.map((d) => d.motivo)).toEqual(['sin_combinacion']);
  });

  it('⛔ el depósito del martes tiene que ser de ESA terminal: el de otra no cuenta', () => {
    const otraTerminal = dep('2026-11-10', 500, 'CREDITO', '2222222');
    const r = depositosConDiaProbado(entrada([a, b], [a, b, otraTerminal]));
    expect(r.cobros).toEqual([]);
  });

  it('entradaDelDetector le pasa al detector los días en que depositó cada terminal, de lo leído', () => {
    const martes = dep('2026-11-10', 500);
    const h = {
      depositos: [a, b, martes], terminales, turnos: [], cortes: [], cobros: [], claveDe: new Map(), descargaHasta: new Map(), calendario: CAL,
    } as unknown as HechosDepositosTerminal;
    const e = entradaDelDetector(h, { folios: new Set() }, new Set(['01']));
    expect(e.calendario?.diasConDeposito && [...e.calendario.diasConDeposito].sort()).toEqual(
      [diaDeDeposito('9001', '1111111', '2026-11-10'), diaDeDeposito('9001', '1111111', '2026-11-11')],
    );
  });
});
